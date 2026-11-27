// Feedback screenshots (#188, 14 Nov 2026): a signed-in player can add up to 3 screenshots to a note from the 🐞
// Feedback box (web/feedback.js), and staff see them in the Site admin's 🐞 Feedback tab (web/admin.js). Lives in Go,
// next to own portraits (server/portrait.go), because each picture is decoded and drawn again, in the same single
// working slot and line as portraits, so pictures of either kind never decode two at a time in the 512 MB container.
//
//	POST /api/feedback/shots                   multipart: kind, text, contact, page, device and 1 to 3 files "shot"
//	                                           (JPEG, PNG or WebP, at most 5 MB each, 8 MB together): saves the note
//	                                           with its screenshots → {id, shots}. Signed-in players only (Menno, 14
//	                                           Nov): signed out gets 401. A note without screenshots still goes
//	                                           through the records API, as before (signed out too).
//	GET  /api/admin/feedback/{id}/shots/{name} one screenshot, for staff who finished setting up the authenticator app
//	                                           (as admin_utils.js requireStaff); anyone else gets 404
//	GET  /api/account/feedback/{id}/shots/{name} one of the signed-in player's OWN screenshots, for "Download my data"
//	                                           (#381, DT-PRIV-001, Menno 26 Nov; web/index.js exportData). Anyone
//	                                           else's note, or a name it doesn't have: 404
//
// What happens to a screenshot: the checks of an own portrait (format by content, pixel size and JPEG scans read before
// decoding: decodeUpload), then scaled down to at most shotEdge px on its longest side (never up), turned upright by
// its orientation tag, laid on white (transparent parts) and saved as a brand-new JPEG. Go's JPEG writer writes no
// metadata, so no location, camera, date or comments survive (tested: tools/test/web/feedbacktest.py).
// Limits: shotPerWindow tries at a note with screenshots per shotWindow per account and twice that per address (an
// IPv6 /64 as one), one
// upload at a time per account and address (joinLine, shared with portraits), and the body read within 2 minutes (shotReadBy) before
// the working slot, so a stalled sender only holds its own place in the line.
//
// The note is saved with app.Save here, so it gets the collection's field checks (kind, text length, email) and the
// mail hook (pb_hooks/feedback.pb.js, onRecordAfterCreateSuccess) like any other note, with the author always the
// signed-in player. guardFeedback makes sure nothing else writes the new fields: the records API can't upload
// screenshots or set status, staff note, issue or closed on create; superusers (the dashboard) may change them but
// not upload unprocessed pictures. The files are protected and the view rule is superuser-only, so PocketBase's own
// file route serves them to superusers only; feedbackCache keeps those out of any cache.
package main

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"io"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	shotField     = "shots"
	shotMax       = 3        // screenshots on one note (Menno, 14 Nov)
	shotEdge      = 2000     // longest side kept, px: phone and laptop text stays readable
	shotQuality   = 85       // a little above portraits: screenshots are mostly text
	shotTotal     = 8 << 20  // all screenshots of one note together (the browser shrinks them first: normally well under 1 MB)
	shotStored    = 2 << 20  // one stored screenshot at most (the field's maxSize, 1764000000_feedback_workbench.js)
	shotFieldMax  = 20 << 10 // one text part (the note is at most 4,000 characters)
	shotPerWindow = 10       // tries at a note with screenshots per account (twice as many per address: a home or an office shares one)…
	shotWindow    = 10 * time.Minute
)

// the parts of the form that become fields of the note; anything else (author, status…) is ignored
var shotFields = map[string]bool{"kind": true, "text": true, "contact": true, "page": true, "device": true}

// the fields only staff (through admin.pb.js) and superusers write
var staffFields = []string{"status", "staff_note", "closed"}

var (
	errTooManyShots = errors.New("too many")
	errShotField    = errors.New("field too long")
)

var shotRate = struct {
	sync.Mutex
	at    map[string][]time.Time
	swept time.Time
}{at: map[string][]time.Time{}}

// shotRateOK counts one note with screenshots for every key and says whether each is within its limit a shotWindow
// (limits[i] for keys[i]). Nothing is counted when one of them is over.
func shotRateOK(keys []string, limits []int, now time.Time) bool {
	shotRate.Lock()
	defer shotRate.Unlock()
	if len(shotRate.at) > 10000 && now.Sub(shotRate.swept) > 5*time.Second { // many senders: forget idle ones
		shotRate.swept = now
		for k, ts := range shotRate.at {
			if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= shotWindow {
				delete(shotRate.at, k)
			}
		}
	}
	kept := make([][]time.Time, len(keys))
	for i, k := range keys {
		for _, t := range shotRate.at[k] {
			if now.Sub(t) < shotWindow {
				kept[i] = append(kept[i], t)
			}
		}
		if len(kept[i]) >= limits[i] {
			return false
		}
	}
	for i, k := range keys {
		shotRate.at[k] = append(kept[i], now)
	}
	return true
}

// makeShot turns one upload into the stored JPEG (see the header). The format is read from the content.
func makeShot(src []byte) ([]byte, error) {
	img, format, err := decodeUpload(src)
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if long := max(w, h); long > shotEdge {
		w, h = max(1, w*shotEdge/long), max(1, h*shotEdge/long)
	}
	var small image.Image = imaging.Resize(img, w, h, imaging.Lanczos) // always a new picture, even at the same size
	img = nil
	if o := jpegOrientation(src); format == "jpeg" && o > 1 {
		small = upright(small, o) // a new picture already (only when it needs turning: review, #188)
	}
	flat := image.NewNRGBA(small.Bounds())
	draw.Draw(flat, flat.Bounds(), &image.Uniform{color.White}, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), small, small.Bounds().Min, draw.Over)
	// a busy screenshot (photos, noise) can come out over the field's 2 MB at quality 85: try lower qualities first
	// (independent review, #188), and only then refuse it as too big
	for _, q := range []int{shotQuality, 70, 55} {
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, flat, &jpeg.Options{Quality: q}); err != nil {
			return nil, err
		}
		if buf.Len() <= shotStored {
			return buf.Bytes(), nil
		}
	}
	return nil, errUploadTooBig
}

// readShotForm reads the multipart body: the note's text parts (at most shotFieldMax each) and up to shotMax "shot"
// files (at most portraitMaxBytes each, shotTotal together). Streamed: other parts are skipped unread.
func readShotForm(r *http.Request) (map[string]string, [][]byte, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, nil, errNoUpload
	}
	fields, shots, total := map[string]string{}, [][]byte{}, 0
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			return fields, shots, nil
		} else if err != nil {
			return nil, nil, err
		}
		name := p.FormName()
		switch {
		case name == "shot":
			if len(shots) == shotMax {
				p.Close()
				return nil, nil, errTooManyShots
			}
			b, err := io.ReadAll(io.LimitReader(p, portraitMaxBytes+1))
			p.Close()
			if err != nil {
				return nil, nil, err
			}
			if total += len(b); len(b) > portraitMaxBytes || total > shotTotal {
				return nil, nil, errUploadTooBig
			}
			if len(b) == 0 {
				return nil, nil, errNoUpload
			}
			shots = append(shots, b)
		case shotFields[name]:
			b, err := io.ReadAll(io.LimitReader(p, shotFieldMax+1))
			p.Close()
			if err != nil {
				return nil, nil, err
			}
			if len(b) > shotFieldMax {
				return nil, nil, errShotField
			}
			fields[name] = string(b)
		default:
			p.Close()
		}
	}
}

// shotReadBy: how long the screenshots have to arrive. Two minutes, as Caddy gives an upload on the live server: 8 MB
// on a 3 Mbit/s line takes about 22 s, past the 20 s this used to be, so the shots failed with a 400 (#396). A
// variable only for tests.
var shotReadBy = 2 * time.Minute

// readTimedOut: the body stopped coming before its read deadline (a 408, "try again", not the 400 of a broken form)
func readTimedOut(err error) bool {
	var ne net.Error
	return err != nil && (errors.Is(err, os.ErrDeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()))
}

// sendShots: POST /api/feedback/shots (see the header)
func sendShots(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	keys := lineKeys(e.Auth.Id, e.RealIP())
	if !shotRateOK([]string{"fb" + keys[0], "fb" + keys[1]}, []int{shotPerWindow, 2 * shotPerWindow}, time.Now()) {
		return e.Error(http.StatusTooManyRequests, serverTexts["shotRate"], nil)
	}
	leave, ok := joinLine(e.Auth.Id, e.RealIP())
	if !ok {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	released := false
	defer func() {
		if !released {
			leave()
		}
	}()
	select {
	case portraitLine <- struct{}{}:
		defer func() {
			if !released {
				<-portraitLine
			}
		}()
	default:
		leave()
		released = true
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(shotReadBy))
	fields, shots, err := readShotForm(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case readTimedOut(err):
		return e.Error(http.StatusRequestTimeout, serverTexts["shotSlow"], nil)
	case errors.As(err, &tooBig) || errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["shotTooBig"], nil)
	case errors.Is(err, errTooManyShots):
		return e.BadRequestError(serverTexts["shotMany"], nil)
	case errors.Is(err, errShotField):
		return e.BadRequestError("", nil)
	case err != nil || len(shots) == 0:
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	}
	files := make([]*filesystem.File, 0, len(shots))
	for i := range shots {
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
			return makeShot(shots[i])
		}()
		shots[i] = nil
		switch {
		case errors.Is(err, errUploadTooBig):
			return e.Error(http.StatusRequestEntityTooLarge, serverTexts["shotTooBig"], nil)
		case errors.Is(err, errPortraitType):
			return e.BadRequestError(serverTexts["portraitType"], nil)
		case errors.Is(err, errPortraitBig):
			return e.BadRequestError(serverTexts["portraitPixels"], nil)
		case err != nil:
			return e.InternalServerError("", err)
		}
		f, err := filesystem.NewFileFromBytes(out, "screenshot.jpg")
		if err != nil {
			return e.InternalServerError("", err)
		}
		files = append(files, f)
	}
	// the pictures are made: give back the place in the line before saving, because the save also sends the mail
	// (pb_hooks/feedback.pb.js), and a slow mail server must not hold a place portraits wait for (review, #188)
	leave()
	<-portraitLine
	released = true
	col, err := e.App.FindCachedCollectionByNameOrId("feedback")
	if err != nil {
		return e.InternalServerError("", err)
	}
	rec := core.NewRecord(col)
	for k := range shotFields {
		rec.Set(k, strings.TrimSpace(fields[k]))
	}
	rec.Set("author", e.Auth.Id)
	rec.Set("status", "new")
	rec.Set(shotField, files)
	if err := e.App.Save(rec); err != nil {
		return e.BadRequestError("", err) // the collection's own field checks (kind, text length, email)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": rec.Id, "shots": len(rec.GetStringSlice(shotField))})
}

// signedInStaff: the request is from a staff account that finished setting up the authenticator app, re-read from
// the database (the same test as requireStaff in pb_hooks/admin_utils.js: a removed or not yet set-up account fails)
func signedInStaff(e *core.RequestEvent) bool {
	if e.Auth == nil || e.Auth.Collection().Name != "staff" {
		return false
	}
	s, err := e.App.FindRecordById("staff", e.Auth.Id)
	return err == nil && s.GetString("totp_secret") != ""
}

// serveShot: GET /api/admin/feedback/{id}/shots/{name}. Only names the note really has; never cached.
func serveShot(e *core.RequestEvent) error {
	if !signedInStaff(e) {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindRecordById("feedback", e.Request.PathValue("id"))
	name := e.Request.PathValue("name")
	if err != nil || !slices.Contains(rec.GetStringSlice(shotField), name) {
		return e.NotFoundError("", nil)
	}
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("", err)
	}
	defer fsys.Close()
	e.Response.Header().Set("Cache-Control", "private, no-store")
	if err := fsys.Serve(e.Response, e.Request, rec.BaseFilesPath()+"/"+name, name); err != nil {
		return e.NotFoundError("", nil)
	}
	return nil
}

// serveOwnShot: GET /api/account/feedback/{id}/shots/{name}. The author's own note only (the same 404 for another
// player's note and for none, so the answer doesn't say which notes exist); never cached.
func serveOwnShot(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindRecordById("feedback", e.Request.PathValue("id"))
	name := e.Request.PathValue("name")
	if err != nil || rec.GetString("author") != e.Auth.Id || !slices.Contains(rec.GetStringSlice(shotField), name) {
		return e.NotFoundError("", nil)
	}
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("", err)
	}
	defer fsys.Close()
	e.Response.Header().Set("Cache-Control", "private, no-store")
	if err := fsys.Serve(e.Response, e.Request, rec.BaseFilesPath()+"/"+name, name); err != nil {
		return e.NotFoundError("", nil)
	}
	return nil
}

// guardFeedback (records API create and update of feedback): see the header
func guardFeedback(e *core.RecordRequestEvent) error {
	uploads := len(e.Record.GetUnsavedFiles(shotField)) > 0
	if e.HasSuperuserAuth() {
		if uploads {
			return e.BadRequestError(serverTexts["shotOnlyHere"], nil)
		}
		// a status set in the dashboard keeps `closed` right, so the 90-day clean-up still finds it (review, #188)
		st, was := e.Record.GetString("status"), ""
		if o := e.Record.Original(); o != nil && !e.Record.IsNew() {
			was = o.GetString("status")
		}
		closing := st == "done" || st == "wontdo"
		if !closing {
			e.Record.Set("closed", "")
		} else if e.Record.GetString("closed") == "" || (was != "done" && was != "wontdo" && st != was) {
			e.Record.Set("closed", time.Now().UTC())
		}
		return e.Next()
	}
	touched := uploads || len(e.Record.GetStringSlice(shotField)) > 0 || e.Record.GetInt("issue") != 0
	for _, f := range staffFields {
		if e.Record.GetString(f) != "" {
			touched = true
		}
	}
	if touched {
		return e.BadRequestError(serverTexts["shotOnlyHere"], nil)
	}
	return e.Next()
}

// feedbackCache: PocketBase's own file route (superusers only here) keeps screenshots out of every cache
func feedbackCache(e *core.FileDownloadRequestEvent) error {
	e.Response.Header().Set("Cache-Control", "private, no-store")
	return e.Next()
}

// registerFeedback adds the guard and the cache header (main, before the server starts); feedbackRoutes the routes.
func registerFeedback(app core.App) {
	app.OnRecordCreateRequest("feedback").BindFunc(guardFeedback)
	app.OnRecordUpdateRequest("feedback").BindFunc(guardFeedback)
	app.OnFileDownloadRequest("feedback").BindFunc(feedbackCache)
}

func feedbackRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/feedback/shots", sendShots).Bind(apis.RequireAuth("users"))
	r.GET("/api/admin/feedback/{id}/shots/{name}", serveShot)
	r.GET("/api/account/feedback/{id}/shots/{name}", serveOwnShot).Bind(apis.RequireAuth("users"))
}

// feedbackShotsPath: the request that gets the larger body limit shotBody (main's dtBodyLimit)
func feedbackShotsPath(method, p string) bool {
	return method == http.MethodPost && p == "/api/feedback/shots"
}

const shotBody int64 = shotTotal + 64<<10
