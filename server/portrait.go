// Own portraits (#83, 12 Nov 2026): a player can upload a picture for a character instead of its D&D Beyond portrait,
// and switch back. Lives in Go, not in the JS hooks, because the picture has to be decoded and drawn again, and Go's
// image packages (plus disintegration/imaging, which PocketBase already uses for thumbnails) can do that without
// holding a JS engine or adding a library.
//
//	POST   /api/portrait/{id}   multipart, one file "file" (JPEG, PNG or WebP, at most 5 MB): the owner's new picture
//	DELETE /api/portrait/{id}   back to the D&D Beyond portrait (the uploaded picture is deleted)
//
// What happens to an upload: its pixel size is read from the header first, and anything over 25 megapixels (or wider
// or taller than 12,000 px) is refused before decoding, so a small file that unpacks into a huge image can't run the
// 512 MB container out of memory; one picture is processed at a time. Then it's decoded (phone photos turned upright
// by their orientation tag), laid on a plain parchment colour (transparent parts), cropped to a square from the middle,
// scaled to 512 × 512 px (smaller pictures keep their size) and saved as a brand-new JPEG. Nothing of the original file
// survives: Go's JPEG writer writes no metadata at all, so no location, camera, date or comments (tested).
// The browser shrinks big photos before sending them (web/sheet-boot.js), so normally the server gets well under 1 MB.
//
// Why it's safe to keep (the 3 Nov lesson, pb_migrations/1763200000_drop_user_avatar.js): only pictures a player
// uploads on purpose; the field is protected (PocketBase only serves the file with a short-lived file token, checking
// the character's own view rule, so exactly who can see the sheet sees the picture); and PocketBase deletes the file
// when the character goes, which includes deleting the account (characters.owner cascades). Tested on disk.
//
// The field (characters.portrait, pb_migrations/1763800000_own_portrait.js) can only be written here: guardPortrait
// refuses any create or update through the records API that touches it, so nobody can put an unprocessed file there.
// Superusers (the dashboard) may still clear it.
package main

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png" // decoders, registered for image.DecodeConfig and imaging.Decode
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
	_ "golang.org/x/image/webp"
)

const (
	portraitField    = "portrait"
	portraitSide     = 512     // stored size, px (Menno, 12 Nov)
	portraitMaxBytes = 5 << 20 // largest upload (Menno, 12 Nov)
	portraitMaxPix   = 25e6    // largest decoded size: 25 MP is about 100 MB while decoding
	portraitMaxEdge  = 12000   // and no side longer than this (a 1 × 25,000,000 strip)
	portraitQuality  = 82
)

// parchment: what transparent parts of a picture are laid on (JPEG has no transparency)
var parchment = color.NRGBA{0xEE, 0xE4, 0xCF, 0xFF}

// one picture at a time: decoding is the memory-hungry part
var portraitSlot = make(chan struct{}, 1)

var (
	errPortraitType = errors.New("type")
	errPortraitBig  = errors.New("big")
)

// makePortrait turns an upload into the stored JPEG. The format is read from the content, not the file name.
func makePortrait(src []byte) ([]byte, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil || (format != "jpeg" && format != "png" && format != "webp") {
		return nil, errPortraitType
	}
	if cfg.Width < 1 || cfg.Height < 1 || cfg.Width > portraitMaxEdge || cfg.Height > portraitMaxEdge ||
		float64(cfg.Width)*float64(cfg.Height) > portraitMaxPix {
		return nil, errPortraitBig
	}
	img, err := imaging.Decode(bytes.NewReader(src), imaging.AutoOrientation(true))
	if err != nil {
		return nil, errPortraitType
	}
	b := img.Bounds()
	flat := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(flat, flat.Bounds(), &image.Uniform{parchment}, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), img, b.Min, draw.Over)
	img = nil
	side := min(flat.Bounds().Dx(), flat.Bounds().Dy(), portraitSide)
	out := imaging.Fill(flat, side, side, imaging.Center, imaging.Lanczos)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, out, &jpeg.Options{Quality: portraitQuality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ownCharacter finds the character in the path and checks that the signed-in player owns it. Someone else's character
// and one that doesn't exist get the same 404, so the route can't be used to find out which ids exist.
func ownCharacter(e *core.RequestEvent) (*core.Record, error) {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return nil, e.UnauthorizedError("", nil)
	}
	rec, err := e.App.FindRecordById("characters", e.Request.PathValue("id"))
	if err != nil || rec.GetString("owner") != e.Auth.Id {
		return nil, e.NotFoundError("", nil)
	}
	return rec, nil
}

// uploadPortrait: POST /api/portrait/{id}
func uploadPortrait(e *core.RequestEvent) error {
	rec, err := ownCharacter(e)
	if err != nil {
		return err
	}
	f, _, err := e.Request.FormFile("file")
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return e.Error(http.StatusRequestEntityTooLarge, serverTexts["portraitTooBig"], nil)
		}
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	}
	src, err := io.ReadAll(io.LimitReader(f, portraitMaxBytes+1))
	f.Close()
	if err != nil || len(src) == 0 {
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	}
	if len(src) > portraitMaxBytes {
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["portraitTooBig"], nil)
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
	defer cancel()
	select {
	case portraitSlot <- struct{}{}:
	case <-ctx.Done():
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	out, err := makePortrait(src)
	<-portraitSlot
	src = nil
	switch {
	case errors.Is(err, errPortraitType):
		return e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	file, err := filesystem.NewFileFromBytes(out, "portrait.jpg")
	if err != nil {
		return e.InternalServerError("", err)
	}
	rec.Set(portraitField, file) // replaces the old picture; PocketBase deletes the old file once this is saved
	if err := e.App.Save(rec); err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"portrait": rec.GetString(portraitField)})
}

// dropPortrait: DELETE /api/portrait/{id}. Already none: fine (200), so a second tap or a retry does no harm.
func dropPortrait(e *core.RequestEvent) error {
	rec, err := ownCharacter(e)
	if err != nil {
		return err
	}
	if rec.GetString(portraitField) != "" {
		rec.Set(portraitField, "") // PocketBase deletes the file once this is saved
		if err := e.App.Save(rec); err != nil {
			return e.InternalServerError("", err)
		}
	}
	return e.JSON(http.StatusOK, map[string]any{"portrait": ""})
}

// guardPortrait refuses a create or update through the records API that sets, replaces or removes the picture
// (a file upload, "portrait-", or a changed name), so only the routes above write it. Sending the same name back
// unchanged (a client that posts the whole record) is fine. Superusers may clear it.
func guardPortrait(e *core.RecordRequestEvent) error {
	touched := len(e.Record.GetUnsavedFiles(portraitField)) > 0
	before := ""
	if o := e.Record.Original(); o != nil && !e.Record.IsNew() {
		before = o.GetString(portraitField)
	}
	if e.Record.GetString(portraitField) != before {
		touched = true
	}
	if touched && !(e.HasSuperuserAuth() && e.Record.GetString(portraitField) == "" && !e.Record.IsNew()) {
		return e.BadRequestError(serverTexts["portraitOnlyHere"], nil)
	}
	return e.Next()
}

// registerPortrait adds the guard (main, before the server starts); portraitRoutes adds the routes (main's OnServe).
func registerPortrait(app core.App) {
	app.OnRecordCreateRequest("characters").BindFunc(guardPortrait)
	app.OnRecordUpdateRequest("characters").BindFunc(guardPortrait)
}

func portraitRoutes(r *router.Router[*core.RequestEvent]) {
	// main's body limit gives these portraitBody instead of 2 MB (portraitPath)
	r.POST("/api/portrait/{id}", uploadPortrait).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/portrait/{id}", dropPortrait).Bind(apis.RequireAuth("users"))
}

// portraitPath: requests that get the larger body limit portraitBody (main's dtBodyLimit): the picture plus room for
// the multipart wrapping
func portraitPath(p string) bool { return strings.HasPrefix(p, "/api/portrait/") }

const portraitBody int64 = portraitMaxBytes + 64<<10
