// The DM's own sticker pictures for the map-mode board (#344, map mode gap 4; the project doc
// claude/map-mode-parity.md, "The four gaps"; data model: pb_migrations/1764800000_board_scenes.js). A sticker is a
// small prop (a cart, a signpost, a magic circle) the DM lays on the map; the drawn set needs no upload, these are the
// DM's own. Placing, moving and removing them, and serving the picture to the table: pb_hooks/scenes.pb.js.
//
//	POST /api/board/map/sticker   multipart: "name" (optional, up to 40 characters) and one file "file" (JPEG, PNG or
//	                              WebP, at most 10 MB): a new sticker picture in the signed-in DM's own list.
//	                              First of all "once", the press's key, so it counts once (#1207, once_id.go).
//
// The path sits under the map uploads' /api/board/map/ on purpose: the same body limit (main's dtBodyLimit), the same
// JS-gate exemption (js_gate.go gateFor) and the same Caddy upload rules (AppInfra's @upload), with nothing to change
// in AppInfra (REVIEW.md R14). It is more specific than POST /api/board/map/{table}, so the router sends it here.
// Built on the enemy picture (server/foe_pics.go: makeFoePic): the one picture slot, the per-account and per-address
// line, the header checks before decoding; kept see-through, at most foePicEdge px, a brand-new PNG with no metadata.
// Limits: stickerMax a DM, and their 200 MB (handoutBytes: every upload of theirs together, #369). A refused upload
// stores nothing.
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
	stickerMax  = 40 // a DM's own stickers (scenes_utils.js MAX_OWN: keep the two the same)
	stickerName = 40
)

var errStickerFull = errors.New("stickers full")

// readStickerUpload: the "name" part and the "file" part, in either order (board_handouts.go readFormUpload).
func readStickerUpload(r *http.Request) (name string, file []byte, err error) {
	return readFormUpload(r, "name", 4*stickerName+1)
}

// stickerNameOf: as a handout title (plain, trimmed), at most stickerName characters
func stickerNameOf(s string) string {
	s = handoutTitleOf(s)
	if r := []rune(s); len(r) > stickerName {
		s = string(r[:stickerName])
	}
	return s
}

// addSticker stores it in a transaction that checks the count and the quota again. id: the press's (once_id.go): the
// sticker it already made is the answer.
func addSticker(e *core.RequestEvent, id, name string, pic []byte) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		if out = onceMade(tx, "board_stickers", id); out != nil {
			return nil
		}
		n, err := tx.CountRecords("board_stickers", dbx.HashExp{"dm": e.Auth.Id})
		if err != nil {
			return err
		}
		if n >= stickerMax {
			return errStickerFull
		}
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if used+int64(len(pic)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		col, err := tx.FindCollectionByNameOrId("board_stickers")
		if err != nil {
			return err
		}
		f, err := filesystem.NewFileFromBytes(pic, "sticker.png")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		r.Set("id", id)
		r.Set("dm", e.Auth.Id)
		r.Set("name", name)
		r.Set("file", f)
		r.Set("bytes", len(pic))
		if err := tx.Save(r); err != nil {
			return err
		}
		out = r
		return nil
	})
	return out, err
}

// uploadSticker: POST /api/board/map/sticker
func uploadSticker(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	// full or over the quota already: said before the upload is read and decoded
	if n, err := e.App.CountRecords("board_stickers", dbx.HashExp{"dm": e.Auth.Id}); err == nil && n >= stickerMax {
		return e.BadRequestError(serverTexts["stickerFull"], nil)
	}
	if used, err := handoutBytes(e.App, e.Auth.Id); err == nil && used >= quotaFor(e.App, e.Auth.Id) {
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	}
	if !rateOK("map:"+lineKeys(e.Auth.Id, e.RealIP())[1], time.Now()) {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	leave, ok := joinLine(e.Auth.Id, e.RealIP())
	if !ok {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	defer leave()
	done, err := bodyFirst(e, bigReadBy) // the whole body before a place in the line (#227)
	defer done()
	if err != nil {
		return err
	}
	select {
	case portraitLine <- struct{}{}:
		defer func() { <-portraitLine }()
	default:
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	id, err := onceForm(e, "file", "sticker", "") // the press's key (#1207, once_id.go)
	if err != nil {
		return err
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy))
	name, src, err := readStickerUpload(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || len(src) > mapMaxBytes:
		err = errUploadTooBig
	case err != nil || len(src) == 0:
		err = errNoUpload
	}
	var pic []byte
	if err == nil {
		ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
		defer cancel()
		select {
		case portraitSlot <- struct{}{}:
		case <-ctx.Done():
			return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
		}
		pic, err = func() ([]byte, error) {
			defer func() { <-portraitSlot }()
			return makeFoePic(src)
		}()
		src = nil
	}
	switch {
	case errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["foePicTooBig"], nil)
	case errors.Is(err, errNoUpload):
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	case errors.Is(err, errPortraitType):
		return e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	r, err := addSticker(e, id, stickerNameOf(name), pic)
	switch {
	case errors.Is(err, errStickerFull):
		return e.BadRequestError(serverTexts["stickerFull"], nil)
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": r.Id, "name": r.GetString("name")})
}

func boardStickerRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/map/sticker", uploadSticker).Bind(apis.RequireAuth("users"))
}
