// Handout pictures for the map-mode board (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The four
// gaps"; data model: pb_migrations/1764700200_handouts_journal.js). The DM uploads a picture (a letter, a portrait, a
// place) and every seated phone, board and the table's tablet opens it at once (the ping, server/live_pings.go). Notes,
// art-library handouts, Show again and Remove are JSON routes (pb_hooks/handouts.pb.js).
//
//	POST /api/board/handout-pic/{table}   multipart: "title" (optional, up to 80 characters) and one file "file" (JPEG,
//	                                  PNG or WebP, at most 10 MB): a new handout, shown straight away. The table's DM only.
//
// The same line, slot and checks as a map upload (server/board_maps.go: decodeMap's pixel limits, one picture decoded
// at a time on the server, one upload at a time per account and address), stored as two brand-new JPEGs with no
// metadata: "file" at most handoutBig px on its long side (the tablet, a PC), "small" handoutSmall (phones).
// Limits: handoutMax a table (notes and art count too), and handoutQuota bytes of stored handout pictures per DM over
// all their tables (bytes, a hidden field: both files' sizes). A refused upload stores nothing.
package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	handoutBig   = 2048
	handoutSmall = 1024
	handoutMax   = 12        // handouts a table (handouts.pb.js MAX: keep the two the same)
	handoutQuota = 200 << 20 // everything a DM uploads, all tables, unless staff set the account another (quotaFor; handouts_utils.js QUOTA; Menno 26 Nov, #369)
	handoutTitle = 80
)

var errHandoutFull, errHandoutQuota = errors.New("full"), errors.New("quota")

// readHandoutUpload: the "title" part and the "file" part, at most mapMaxBytes (+1 to tell).
func readHandoutUpload(r *http.Request) (title string, file []byte, err error) {
	return readFormUpload(r, "title", 4*handoutTitle+1)
}

// readFormUpload: one short text part (text, at most textMax bytes) and the "file" part, in either order (#393: a title
// sent after the picture used to be lost). The text may end inside a letter where textMax cut it: the stored title's
// cleaner (handoutTitleOf) drops that broken end.
func readFormUpload(r *http.Request, text string, textMax int64) (txt string, file []byte, err error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return "", nil, err
	}
	got := false
	for {
		p, err := mr.NextPart()
		if err == io.EOF && got {
			return txt, file, nil
		}
		if err != nil {
			return txt, nil, err
		}
		switch p.FormName() {
		case text:
			b, _ := io.ReadAll(io.LimitReader(p, textMax))
			txt = string(b)
		case "file":
			if got { // a second file: not ours to take
				p.Close()
				return txt, nil, errNoUpload
			}
			b, err := io.ReadAll(io.LimitReader(p, mapMaxBytes+1))
			p.Close()
			if err != nil || len(b) > mapMaxBytes {
				return txt, b, err // (too big: the caller answers 413 without reading on)
			}
			file, got = b, true
			continue
		}
		p.Close()
	}
}

// handoutTitleOf: the title as stored: trimmed, plain (no control characters), at most handoutTitle characters
func handoutTitleOf(s string) string {
	s = strings.ToValidUTF8(s, "") // a title cut inside a letter (readFormUpload's limit) keeps what came before (#393)
	s = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return ' '
		}
		return r
	}, s)
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) > handoutTitle {
		s = string([]rune(s)[:handoutTitle])
	}
	return strings.TrimSpace(s)
}

// handoutBytes: what a DM stores now (all their tables): handout pictures, and since #344 saved scenes and sticker
// pictures too, and since #369 their board maps and enemy pictures (Menno 26 Nov: every upload counts, the built-in art never), one 200 MB a DM (pb_hooks/scenes_utils.js storedBytes counts the same; since #352 a scene load's Undo copy counts too, for the day it's kept)
func handoutBytes(app core.App, dm string) (int64, error) {
	var total int64
	cut := time.Now().UTC().Add(-24 * time.Hour).Format("2006-01-02 15:04:05.000Z") // an Undo copy counts for its day
	for _, q := range []string{
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM board_handouts WHERE dm = {:d}",
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM board_scenes WHERE dm = {:d} AND (kind = 'scene' OR updated > {:cut})",
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM board_stickers WHERE dm = {:d}",
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM board_maps WHERE by = {:d}",
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM foe_pics WHERE owner = {:d}",
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM table_pics WHERE by = {:d}", // campaign pictures (#536)
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM item_pics WHERE by = {:d}",  // item pictures (#637)
		"SELECT COALESCE(SUM(bytes), 0) AS n FROM npcs WHERE owner = {:d}",    // NPC pictures (#693)
	} {
		var row struct {
			N int64 `db:"n"`
		}
		if err := app.DB().NewQuery(q).Bind(dbx.Params{"d": dm, "cut": cut}).One(&row); err != nil {
			return 0, err
		}
		total += row.N
	}
	return total, nil
}

// quotaFor: how much account uid may store, all its uploads together (#369, Menno 26 Nov: 200 MB for everyone,
// more for friends): users.storage_mb when an admin set it (POST /api/admin/users/{id}/storage), else handoutQuota.
// An active Patreon supporter gets more on top (server/patreon.go patronQuota, #647). pb_hooks/scenes_utils.js quotaOf
// reads the same.
func quotaFor(app core.App, uid string) int64 {
	return patronQuota(app, uid, baseQuota(app, uid))
}

// baseQuota: the quota before any supporter storage.
func baseQuota(app core.App, uid string) int64 {
	if u, err := app.FindRecordById("users", uid); err == nil {
		if mb := u.GetInt("storage_mb"); mb > 0 {
			return int64(mb) << 20
		}
	}
	return handoutQuota
}

// addHandout stores the new handout in a transaction that checks the DM, the count and the quota again.
func addHandout(e *core.RequestEvent, tableId, title string, big, small []byte, w, h int) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		t, err := tx.FindRecordById("tables", tableId)
		if err != nil || t.GetString("dm") != e.Auth.Id {
			return errNotYours
		}
		n, err := tx.CountRecords("board_handouts", dbx.HashExp{"table": tableId})
		if err != nil {
			return err
		}
		if n >= handoutMax {
			return errHandoutFull
		}
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if used+int64(len(big)+len(small)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		col, err := tx.FindCollectionByNameOrId("board_handouts")
		if err != nil {
			return err
		}
		fb, err := filesystem.NewFileFromBytes(big, "handout.jpg")
		if err != nil {
			return err
		}
		fs, err := filesystem.NewFileFromBytes(small, "handout-small.jpg")
		if err != nil {
			return err
		}
		m := core.NewRecord(col)
		m.Set("table", tableId)
		m.Set("kind", "image")
		m.Set("title", title)
		m.Set("file", fb)
		m.Set("small", fs)
		m.Set("w", w)
		m.Set("h", h)
		m.Set("shown", time.Now().UnixMilli())
		m.Set("bytes", len(big)+len(small))
		m.Set("dm", e.Auth.Id)
		if err := tx.Save(m); err != nil {
			return err
		}
		out = m
		return nil
	})
	return out, err
}

// uploadHandout: POST /api/board/handout-pic/{table}
func uploadHandout(e *core.RequestEvent) error {
	tableId := e.Request.PathValue("table")
	if _, err := dmTable(e, tableId); err != nil {
		return err
	}
	// full or over the quota already: said before the upload is read and decoded
	if n, err := e.App.CountRecords("board_handouts", dbx.HashExp{"table": tableId}); err == nil && n >= handoutMax {
		return e.BadRequestError(serverTexts["handoutFull"], nil)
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
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy))
	title, src, err := readHandoutUpload(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || len(src) > mapMaxBytes:
		err = errUploadTooBig
	case err != nil || len(src) == 0:
		err = errNoUpload
	}
	var big, small []byte
	var w, h int
	if err == nil {
		ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
		defer cancel()
		select {
		case portraitSlot <- struct{}{}:
		case <-ctx.Done():
			return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
		}
		big, small, w, h, err = func() ([]byte, []byte, int, int, error) {
			defer func() { <-portraitSlot }()
			return makeSized(src, handoutBig, handoutSmall, handoutFileMax, handoutSmallMax)
		}()
		src = nil
	}
	switch {
	case errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["mapTooBig"], nil)
	case errors.Is(err, errNoUpload):
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	case errors.Is(err, errPortraitType):
		return e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	m, err := addHandout(e, tableId, handoutTitleOf(title), big, small, w, h)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil)
	case errors.Is(err, errHandoutFull):
		return e.BadRequestError(serverTexts["handoutFull"], nil)
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": m.Id, "w": w, "h": h})
}

// handoutCache: like the maps, a handout's files may stay in the viewer's own browser 10 minutes, no shared cache.
func registerBoardHandouts(app core.App) {
	app.OnFileDownloadRequest("board_handouts").BindFunc(mapCache)
}

func boardHandoutRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/handout-pic/{table}", uploadHandout).Bind(apis.RequireAuth("users"))
}
