// The DM's own picture for an enemy type (#278 job 2, 19 Nov 2026; data model: pb_migrations/1764300000_foe_pics.js).
// The DM uploads it on the enemy form; every map board where a copy of that enemy stands shows it on the token.
//
//	POST   /api/foe-pic/{eid}   multipart, one file "file" (JPEG, PNG or WebP, at most 10 MB, as a map): sets the
//	                             picture of the caller's own enemy type eid (one per type: a new one replaces it)
//	DELETE /api/foe-pic/{eid}   removes it (the board shows the type's icon again)
//
// Built on the map upload (server/board_maps.go) and so on the own portrait's hardening (#83, #111, #170, #216): the
// same single working slot for every picture on the server, the same per-account and per-address line, the body read
// before the slot with bigReadBy (45 s) for it to arrive, the same header checks before decoding (decodeMap: at most 8 MP once
// decoded, no side over 12,000 px, no JPEG with more scans than a real one).
// Unlike a map it keeps what is see-through (a token is round, a cut-out monster should stand on the board, not on a
// white square; job 3's Remove background makes such cut-outs): decoded once, turned upright by its orientation tag,
// scaled down to at most foePicEdge px on its long side and saved as a brand-new PNG. Nothing of the original
// survives: Go's PNG writer writes no metadata (no location, camera or date).
//
// Who sees it: the file is protected and only the owner may read the record (the form's preview). Players get it only
// through GET /api/board/foe/{table}/{copy} (board_hooks.js foePic), while that enemy stands on their board.
package main

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/draw"
	"image/png"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const foePicEdge = 512 // long side, px: a token is at most 4 squares wide, and a board square is drawn at ~100 px

var foeEid = regexp.MustCompile(`^[a-z0-9]{4,12}$`) // as foe_types.eid

// makeFoePic turns an upload into the stored PNG: upright, at most foePicEdge px, transparency kept.
func makeFoePic(src []byte) ([]byte, error) {
	img, format, err := decodeMap(src)
	if err != nil {
		return nil, err
	}
	var small image.Image = img
	if b := img.Bounds(); b.Dx() > foePicEdge || b.Dy() > foePicEdge {
		small = imaging.Fit(img, foePicEdge, foePicEdge, imaging.Lanczos)
	}
	img = nil
	out := image.NewNRGBA(image.Rect(0, 0, small.Bounds().Dx(), small.Bounds().Dy()))
	draw.Draw(out, out.Bounds(), small, small.Bounds().Min, draw.Src)
	small = nil
	var turned image.Image = out
	if format == "jpeg" {
		if o := jpegOrientation(src); o > 1 {
			turned = upright(out, o)
		}
	}
	var buf bytes.Buffer
	if err := (&png.Encoder{CompressionLevel: png.BestCompression}).Encode(&buf, turned); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ownType: the caller's own enemy type eid exists (foe_types), so a picture never waits for a type that isn't there
// and there are never more pictures than types (at most 60 a DM, foes_utils.js MAX_LIB).
func ownType(app core.App, owner, eid string) bool {
	_, err := app.FindFirstRecordByFilter("foe_types", "owner = {:o} && eid = {:e}", map[string]any{"o": owner, "e": eid})
	return err == nil
}

// setFoePic stores the picture, replacing the type's old one (PocketBase deletes the replaced file), in a transaction
// that checks the type again.
func setFoePic(e *core.RequestEvent, eid string, pic []byte) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		if !ownType(tx, e.Auth.Id, eid) {
			return errNotYours
		}
		r, err := tx.FindFirstRecordByFilter("foe_pics", "owner = {:o} && eid = {:e}", map[string]any{"o": e.Auth.Id, "e": eid})
		if err != nil {
			col, err := tx.FindCollectionByNameOrId("foe_pics")
			if err != nil {
				return err
			}
			r = core.NewRecord(col)
			r.Set("owner", e.Auth.Id)
			r.Set("eid", eid)
		}
		// it counts toward the DM's 200 MB with their other uploads (#369; the picture it replaces stops counting)
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if used-int64(r.GetInt("bytes"))+int64(len(pic)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		f, err := filesystem.NewFileFromBytes(pic, "token.png")
		if err != nil {
			return err
		}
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

// uploadFoePic: POST /api/foe-pic/{eid}
func uploadFoePic(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	eid := e.Request.PathValue("eid")
	if !foeEid.MatchString(eid) || !ownType(e.App, e.Auth.Id, eid) {
		return e.NotFoundError("", nil)
	}
	if !rateOK("foepic:"+lineKeys(e.Auth.Id, e.RealIP())[1], time.Now()) {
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
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy)) // 10 MB on a slow line (board_maps.go)
	src, err := readMapUpload(e.Request)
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
	r, err := setFoePic(e, eid, pic)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil)
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": r.Id, "file": r.GetString("file"), "collectionId": r.Collection().Id, "updated": r.GetString("updated")})
}

// dropFoePic: DELETE /api/foe-pic/{eid}. The owner only; no picture (or someone else's type): 404.
func dropFoePic(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	eid := e.Request.PathValue("eid")
	if !foeEid.MatchString(eid) {
		return e.NotFoundError("", nil)
	}
	r, err := e.App.FindFirstRecordByFilter("foe_pics", "owner = {:o} && eid = {:e}", map[string]any{"o": e.Auth.Id, "e": eid})
	if err != nil {
		return e.NotFoundError("", nil)
	}
	if err := e.App.Delete(r); err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

func foePicRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/foe-pic/{eid}", uploadFoePic).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/foe-pic/{eid}", dropFoePic).Bind(apis.RequireAuth("users"))
}

// foePicPath: requests that get the map's body limit (main's dtBodyLimit)
func foePicPath(method, p string) bool {
	return method == http.MethodPost && strings.HasPrefix(p, "/api/foe-pic/")
}
