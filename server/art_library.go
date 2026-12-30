// The art library's pictures (#279, 19 Nov 2026; spec: the project doc claude/art-library.md): candidate token art
// per monster and pack, uploaded by admins in the Site admin's 🎨 Art tab (web/admin.js), approved there, and shown to
// signed-in players once approved in a live pack. The JSON side (packs, prompts, approve, reject) is
// pb_hooks/art.pb.js; the collections and their closed rules are pb_migrations/1764200000_art_library.js.
//
//	POST /api/admin/art/candidate                 multipart: pack (its id), monster (its id) and one file "file"
//	                                              (JPEG, PNG or WebP, at most 10 MB): adds a candidate → {id, name,
//	                                              status, count}. Admins only (staff with role admin and the
//	                                              authenticator app set up); anyone else gets 404. 8 a monster at most.
//	GET  /api/admin/art/file/{variant}/{name}      one candidate, for those admins; never cached
//	GET  /api/art/{pack}/{monster}                 the approved picture of a monster in a live pack (pack by slug),
//	                                              for signed-in players, staff and board tablets (#339); 404 for
//	                                              anything else, signed out too
//
// What happens to an upload: the checks of an own portrait (format by content, pixel size and JPEG scans read before
// decoding: decodeUpload in server/portrait.go, which refuses decompression bombs), then scaled down to at most
// artEdge px on its longest side (never up), turned upright by its orientation tag, and saved as a brand-new PNG that
// keeps its transparency. Go's PNG writer writes no metadata. Decoding takes the same single working slot as
// portraits, feedback screenshots and maps, so pictures never decode two at a time in the 512 MB container, and one
// upload at a time per account and address (joinLine). guardArt keeps the dashboard from adding unprocessed files.
package main

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/draw"
	"image/png"
	"io"
	"net/http"
	"regexp"
	"slices"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	artField    = "candidates"
	artMax      = 8        // candidates for one monster in one pack
	artEdge     = 1024     // longest side kept, px (the token shows at 40–120 px; room for a later crop)
	artMaxBytes = 10 << 20 // largest upload (as a board map)
	artStored   = 6 << 20  // one stored candidate at most (the field's maxSize)
)

var (
	artMonster   = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,59}$`)
	artId        = regexp.MustCompile(`^[a-z0-9]{15}$`)
	errArtFull   = errors.New("full")
	errArtNoPack = errors.New("no pack")
)

// signedInAdmin: staff with role admin who finished setting up the authenticator app, re-read from the database (the
// same test as requireStaff(e, "admin") in pb_hooks/admin_utils.js, an ended session included). Returns the staff record or nil.
func signedInAdmin(e *core.RequestEvent) *core.Record {
	if e.Auth == nil || e.Auth.Collection().Name != "staff" {
		return nil
	}
	s, err := e.App.FindRecordById("staff", e.Auth.Id)
	if err != nil || s.TokenKey() != e.Auth.TokenKey() || s.GetString("totp_secret") == "" || s.GetString("role") != "admin" {
		return nil
	}
	return s
}

// makeArt turns one upload into the stored PNG (see the header). The format is read from the content.
func makeArt(src []byte) ([]byte, error) {
	img, format, err := decodeUpload(src)
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if long := max(w, h); long > artEdge {
		w, h = max(1, w*artEdge/long), max(1, h*artEdge/long)
	}
	var small image.Image = imaging.Resize(img, w, h, imaging.Lanczos) // always a new picture, even at the same size
	img = nil
	if o := jpegOrientation(src); format == "jpeg" && o > 1 {
		small = upright(small, o)
	}
	out := image.NewNRGBA(small.Bounds())
	draw.Draw(out, out.Bounds(), small, small.Bounds().Min, draw.Src) // keeps the alpha channel
	var buf bytes.Buffer
	if err := (&png.Encoder{CompressionLevel: png.BestCompression}).Encode(&buf, out); err != nil {
		return nil, err
	}
	if buf.Len() > artStored {
		return nil, errUploadTooBig
	}
	return buf.Bytes(), nil
}

// readArtForm reads pack, monster (at most 64 bytes each) and the "file" part (at most artMaxBytes). Streamed.
func readArtForm(r *http.Request) (pack, monster string, file []byte, err error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return "", "", nil, errNoUpload
	}
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			return pack, monster, file, nil
		} else if err != nil {
			return "", "", nil, err
		}
		switch p.FormName() {
		case "file":
			b, err := io.ReadAll(io.LimitReader(p, artMaxBytes+1))
			p.Close()
			if err != nil {
				return "", "", nil, err
			}
			if len(b) > artMaxBytes {
				return "", "", nil, errUploadTooBig
			}
			file = b
		case "pack", "monster":
			b, err := io.ReadAll(io.LimitReader(p, 65))
			p.Close()
			if err != nil {
				return "", "", nil, err
			}
			if p.FormName() == "pack" {
				pack = string(b)
			} else {
				monster = string(b)
			}
		default:
			p.Close()
		}
	}
}

// uploadArt: POST /api/admin/art/candidate (see the header)
func uploadArt(e *core.RequestEvent) error {
	me := signedInAdmin(e)
	if me == nil {
		return e.NotFoundError("", nil)
	}
	leave, ok := joinLine(me.Id, e.RealIP())
	if !ok {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	defer leave()
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy)) // 10 MB on a slow line (board_maps.go)
	packId, monster, src, err := readArtForm(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["artTooBig"], nil)
	case err != nil || len(src) == 0:
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	case !artId.MatchString(packId) || !artMonster.MatchString(monster):
		return e.BadRequestError("", nil)
	case signedInAdmin(e) == nil: // logged out while the picture came in (#1207)
		return e.NotFoundError("", nil)
	}
	pack, err := e.App.FindRecordById("art_packs", packId)
	if err != nil {
		return e.NotFoundError("", nil)
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
	select {
	case portraitSlot <- struct{}{}:
	case <-ctx.Done():
		cancel()
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	cancel()
	out, err := func() ([]byte, error) {
		defer func() { <-portraitSlot }() // freed even if a decoder panics (PocketBase recovers the panic)
		return makeArt(src)
	}()
	src = nil
	switch {
	case errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["artTooBig"], nil)
	case errors.Is(err, errPortraitType):
		return e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	f, err := filesystem.NewFileFromBytes(out, monster+".png")
	if err != nil {
		return e.InternalServerError("", err)
	}
	var rec *core.Record
	err = e.App.RunInTransaction(func(tx core.App) error {
		if _, err := tx.FindRecordById("art_packs", packId); err != nil {
			return errArtNoPack
		}
		r, err := tx.FindFirstRecordByFilter("art_variants", "pack = {:p} && monster = {:m}", dbx.Params{"p": packId, "m": monster})
		if err != nil {
			col, cerr := tx.FindCachedCollectionByNameOrId("art_variants")
			if cerr != nil {
				return cerr
			}
			r = core.NewRecord(col)
			r.Set("pack", packId)
			r.Set("monster", monster)
		}
		if len(r.GetStringSlice(artField)) >= artMax {
			return errArtFull
		}
		r.Set(artField+"+", f)
		if r.GetString("approved") == "" {
			r.Set("status", "candidates")
		}
		r.Set("updated_by", staffName(me))
		if err := tx.Save(r); err != nil {
			return err
		}
		rec = r
		return nil
	})
	switch {
	case errors.Is(err, errArtFull):
		return e.BadRequestError(serverTexts["artFull"], nil)
	case errors.Is(err, errArtNoPack):
		return e.NotFoundError("", nil)
	case err != nil:
		return e.BadRequestError("", err)
	}
	names := rec.GetStringSlice(artField)
	artLog(e.App, me, "art-upload", monster, pack.GetString("slug"))
	return e.JSON(http.StatusOK, map[string]any{"id": rec.Id, "name": names[len(names)-1], "status": rec.GetString("status"), "count": len(names)})
}

func staffName(s *core.Record) string {
	if n := s.GetString("name"); n != "" {
		return n
	}
	return s.Email()
}

// artLog writes one row to the staff log (as admin_utils.js log does); a failed row never undoes the upload
func artLog(app core.App, me *core.Record, action, target, detail string) {
	col, err := app.FindCachedCollectionByNameOrId("admin_log")
	if err != nil {
		return
	}
	r := core.NewRecord(col)
	r.Set("actor", staffName(me))
	r.Set("action", action)
	r.Set("target", target)
	r.Set("detail", detail)
	if err := app.Save(r); err != nil {
		app.Logger().Warn("admin_log write failed", "action", action, "error", err.Error())
	}
}

// serveArtFile: GET /api/admin/art/file/{variant}/{name}. Only names the variant really has; never cached.
func serveArtFile(e *core.RequestEvent) error {
	if signedInAdmin(e) == nil {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindRecordById("art_variants", e.Request.PathValue("variant"))
	name := e.Request.PathValue("name")
	if err != nil || !slices.Contains(rec.GetStringSlice(artField), name) {
		return e.NotFoundError("", nil)
	}
	return serveFile(e, rec, name, "private, no-store")
}

// serveApproved: GET /api/art/{pack}/{monster}, the approved picture for signed-in players and staff, and a board tablet
// (an art-library handout, #339: approved pictures of live packs are the site's own art, the same for everyone)
func serveApproved(e *core.RequestEvent) error {
	if e.Auth == nil || (e.Auth.Collection().Name != "users" && e.Auth.Collection().Name != "staff" && e.Auth.Collection().Name != "board_guests") {
		return e.NotFoundError("", nil)
	}
	slug, monster := e.Request.PathValue("pack"), e.Request.PathValue("monster")
	if !artMonster.MatchString(slug) || !artMonster.MatchString(monster) {
		return e.NotFoundError("", nil)
	}
	pack, err := e.App.FindFirstRecordByFilter("art_packs", "slug = {:s} && status = 'live'", dbx.Params{"s": slug})
	if err != nil {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindFirstRecordByFilter("art_variants", "pack = {:p} && monster = {:m}", dbx.Params{"p": pack.Id, "m": monster})
	if err != nil {
		return e.NotFoundError("", nil)
	}
	name := rec.GetString("approved")
	if name == "" || !slices.Contains(rec.GetStringSlice(artField), name) {
		return e.NotFoundError("", nil)
	}
	return serveFile(e, rec, name, "private, max-age=3600")
}

// serveFile: one stored file of rec, with its Cache-Control; 404 when it isn't there. The routes check who may read
// it first. One helper for the art, feedback screenshot and account export routes (#532).
func serveFile(e *core.RequestEvent, rec *core.Record, name, cache string) error {
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("", err)
	}
	defer fsys.Close()
	e.Response.Header().Set("Cache-Control", cache)
	if err := fsys.Serve(e.Response, e.Request, rec.BaseFilesPath()+"/"+name, name); err != nil {
		return e.NotFoundError("", nil)
	}
	return nil
}

// guardArt (records API create and update of art_variants): only superusers get this far (the rules are null), and
// they may change fields in the dashboard but not add unprocessed pictures
func guardArt(e *core.RecordRequestEvent) error {
	if len(e.Record.GetUnsavedFiles(artField)) > 0 {
		return e.BadRequestError(serverTexts["artOnlyHere"], nil)
	}
	return e.Next()
}

// artCache: PocketBase's own file route (superusers only here) keeps candidates out of every cache
func artCache(e *core.FileDownloadRequestEvent) error {
	e.Response.Header().Set("Cache-Control", "private, no-store")
	return e.Next()
}

func registerArt(app core.App) {
	app.OnRecordCreateRequest("art_variants").BindFunc(guardArt)
	app.OnRecordUpdateRequest("art_variants").BindFunc(guardArt)
	app.OnFileDownloadRequest("art_variants").BindFunc(artCache)
}

func artRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/admin/art/candidate", uploadArt)
	r.GET("/api/admin/art/file/{variant}/{name}", serveArtFile)
	r.GET("/api/art/{pack}/{monster}", serveApproved)
}

// artPath: the request that gets the larger body limit artBody (main's dtBodyLimit)
func artPath(method, p string) bool {
	return method == http.MethodPost && p == "/api/admin/art/candidate"
}

const artBody int64 = artMaxBytes + 64<<10
