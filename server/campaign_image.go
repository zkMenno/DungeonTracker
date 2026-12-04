// A table's campaign picture (#536, Menno 1 Dec 2026: "a DM should be able to upload a campaign image as well"; data
// model: pb_migrations/1765090000_table_pics.js). The DM or co-DM of any table (a D&D Beyond campaign's or one with a
// code) puts up one picture; it shows as a banner on the DM screen's header (web/dm-campimg.js) and on the campaign's
// card on the home page of everyone at the table (web/index.js drawCampaigns).
//
//	POST   /api/board/map/campimg/{table}   multipart, one file "file" (JPEG, PNG or WebP, at most 10 MB, as a map):
//	                                         the table's picture, a new one replacing the old (the table's DM, or its
//	                                         co-DM while seated, as for maps: dmLike)
//	DELETE /api/board/map/campimg/{table}   removes it (already none: fine)
//
// The path sits under the map uploads' /api/board/map/ on purpose, as the stickers' does (board_stickers.go): the same
// body limit (main's dtBodyLimit), no JS-gate slot (js_gate.go gateFor), the same Caddy upload rules (AppInfra's
// @upload) and the same rate rule ("POST /api/board/map/", 10 a minute per address), with nothing to change in
// AppInfra (REVIEW.md R14). Two path segments, so it never meets /api/board/map/{table} or /{id}.
// Built on the map upload: the same line, single working slot and per-address count, the same header checks before
// decoding (decodeMap: at most 8 MP once decoded, no side over 12,000 px, no JPEG with more scans than a real one), and
// makeSized: turned upright, laid on parchment, scaled to at most campImgBig px on its long side ("file", the DM
// screen) and campImgSmall px ("small", the home page's cards), each a brand-new JPEG with no metadata. Its aspect is
// kept (the page crops it to a banner with object-fit, so the DM's picture is never cut on the server). Counts toward
// the uploader's storage with their other uploads (handoutBytes). A refused upload stores nothing.
//
// Who sees it: both files are protected; table_pics' read rule lets in only the table's DM and the accounts seated at
// it (a board tablet or spectator link never), and PocketBase checks that rule for the file token too.
package main

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	campImgBig, campImgSmall        = 1600, 800        // long side, px: a laptop-wide banner at 1×, a phone card at 2×
	campImgFileMax, campImgSmallMax = 3 << 20, 1 << 20 // the record's file fields (the migration): makeSized keeps under them
)

// makeCampImg turns an upload into the two stored JPEGs.
func makeCampImg(src []byte) (big, small []byte, err error) {
	big, small, _, _, err = makeSized(src, campImgBig, campImgSmall, campImgFileMax, campImgSmallMax)
	return big, small, err
}

// setCampImg stores (or, with big nil, removes) the table's picture, in a transaction that checks the DM-like again
// and the uploader's storage with the old picture's bytes taken off when it was theirs. PocketBase deletes the files
// it replaces once this is saved.
func setCampImg(e *core.RequestEvent, tableId string, big, small []byte) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		t, err := tx.FindRecordById("tables", tableId)
		if err != nil || !dmLike(tx, t, e.Auth.Id) {
			return errNotYours
		}
		old, _ := tx.FindFirstRecordByFilter("table_pics", "table = {:t}", dbx.Params{"t": tableId})
		if big == nil {
			if old != nil {
				return tx.Delete(old)
			}
			return nil
		}
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if old != nil && old.GetString("by") == e.Auth.Id {
			used -= int64(old.GetInt("bytes"))
		}
		if used+int64(len(big)+len(small)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		r := old
		if r == nil {
			col, err := tx.FindCollectionByNameOrId("table_pics")
			if err != nil {
				return err
			}
			r = core.NewRecord(col)
			r.Set("table", tableId)
		}
		fb, err := filesystem.NewFileFromBytes(big, "campaign.jpg")
		if err != nil {
			return err
		}
		fs, err := filesystem.NewFileFromBytes(small, "campaign-small.jpg")
		if err != nil {
			return err
		}
		r.Set("file", fb)
		r.Set("small", fs)
		r.Set("bytes", len(big)+len(small))
		r.Set("by", e.Auth.Id)
		if err := tx.Save(r); err != nil {
			return err
		}
		out = r
		return nil
	})
	return out, err
}

// uploadCampImg: POST /api/board/map/campimg/{table}
func uploadCampImg(e *core.RequestEvent) error {
	tableId := e.Request.PathValue("table")
	if _, err := mapTable(e, tableId); err != nil {
		return err
	}
	big, small, err := takePicture(e, makeCampImg)
	if err != nil {
		return err
	}
	r, err := setCampImg(e, tableId, big, small)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil) // no longer the DM-like while it was being made
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": r.Id, "file": r.GetString("file"), "small": r.GetString("small")})
}

// takePicture: one picture upload, made into its two stored JPEGs by mk; a refusal is the error to return as it is.
// The uploader's storage, the per-address rate and line, the whole body before a working slot (#227), a read deadline
// for a slow line, then the single decoding slot. Shared by the campaign picture and the item pictures (item_image.go).
func takePicture(e *core.RequestEvent, mk func([]byte) ([]byte, []byte, error)) (big, small []byte, _ error) {
	if used, err := handoutBytes(e.App, e.Auth.Id); err == nil && used >= quotaFor(e.App, e.Auth.Id) {
		return nil, nil, e.BadRequestError(serverTexts["handoutQuota"], nil)
	}
	if !rateOK("map:"+lineKeys(e.Auth.Id, e.RealIP())[1], time.Now()) {
		return nil, nil, e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	leave, ok := joinLine(e.Auth.Id, e.RealIP())
	if !ok {
		return nil, nil, e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	defer leave()
	done, err := bodyFirst(e, bigReadBy) // the whole body before a place in the line (#227)
	defer done()
	if err != nil {
		return nil, nil, err
	}
	select {
	case portraitLine <- struct{}{}:
		defer func() { <-portraitLine }()
	default:
		return nil, nil, e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy))
	src, err := readMapUpload(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || len(src) > mapMaxBytes:
		err = errUploadTooBig
	case err != nil || len(src) == 0:
		err = errNoUpload
	}
	if err == nil {
		ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
		defer cancel()
		select {
		case portraitSlot <- struct{}{}:
		case <-ctx.Done():
			return nil, nil, e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
		}
		big, small, err = func() ([]byte, []byte, error) {
			defer func() { <-portraitSlot }()
			return mk(src)
		}()
		src = nil
	}
	switch {
	case errors.Is(err, errUploadTooBig):
		return nil, nil, e.Error(http.StatusRequestEntityTooLarge, serverTexts["foePicTooBig"], nil)
	case errors.Is(err, errNoUpload):
		return nil, nil, e.BadRequestError(serverTexts["portraitNoFile"], nil)
	case errors.Is(err, errPortraitType):
		return nil, nil, e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return nil, nil, e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return nil, nil, e.InternalServerError("", err)
	}
	return big, small, nil
}

// dropCampImg: DELETE /api/board/map/campimg/{table}. Anyone but the DM-like gets the same 404 as a missing table.
func dropCampImg(e *core.RequestEvent) error {
	tableId := e.Request.PathValue("table")
	if _, err := mapTable(e, tableId); err != nil {
		return err
	}
	if _, err := setCampImg(e, tableId, nil, nil); errors.Is(err, errNotYours) {
		return e.NotFoundError("", nil)
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

func registerCampImg(app core.App) {
	app.OnFileDownloadRequest("table_pics").BindFunc(mapCache) // private, 10 minutes in the viewer's own browser
}

func campImgRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/map/campimg/{table}", uploadCampImg).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/board/map/campimg/{table}", dropCampImg).Bind(apis.RequireAuth("users"))
}
