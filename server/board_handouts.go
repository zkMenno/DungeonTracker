// Handout pictures for the map-mode board (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The four
// gaps"; data model: pb_migrations/1764700200_handouts_journal.js). The DM uploads a picture (a letter, a portrait, a
// place) and every seated phone, board and the table's tablet opens it at once (the ping, server/live_pings.go). Notes,
// art-library handouts, Show again and Remove are JSON routes (pb_hooks/handouts.pb.js).
//
//	POST /api/board/handout-pic/{table}   multipart: "title" (optional, up to 80 characters) and one file "file" (JPEG,
//	                                  PNG or WebP, at most 10 MB): a new handout, shown straight away. The table's DM only.
//	                                  First of all "once", the press's key, so it counts once (#1207, once_id.go);
//	                                  the NPC route below takes it too.
//	POST /api/board/handout-npc           JSON {table, npc} (#695, "Show the table"): a copy of the DM's own NPC with an
//	                                  uploaded picture, as a picture handout: its picture, its name as the title, its
//	                                  shown line as the note. Never its notes. NPCs without one go through the JS route
//	                                  (handouts_utils.js op "npc"). The table's DM and the NPC's owner only, else 404.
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
	"regexp"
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
	cut := time.Now().UTC().Add(-24 * time.Hour).Format("2006-01-02 15:04:05.000Z") // an Undo copy counts for its day
	// campaign pictures (#536) and item pictures (#637) count only on tables where they're still DM-like: one who
	// stepped down or stopped being co-DM can't remove them, so they stop counting (#771, Menno 9 Dec: kept, not
	// deleted); a player's own custom-item picture (no table) always counts. NPC pictures (#693) count by owner.
	const q = `SELECT
		(SELECT COALESCE(SUM(bytes), 0) FROM board_handouts WHERE dm = {:d}) +
		(SELECT COALESCE(SUM(bytes), 0) FROM board_scenes WHERE dm = {:d} AND (kind = 'scene' OR updated > {:cut})) +
		(SELECT COALESCE(SUM(bytes), 0) FROM board_stickers WHERE dm = {:d}) +
		(SELECT COALESCE(SUM(bytes), 0) FROM board_maps WHERE by = {:d}) +
		(SELECT COALESCE(SUM(bytes), 0) FROM foe_pics WHERE owner = {:d}) +
		(SELECT COALESCE(SUM(p.bytes), 0) FROM table_pics p JOIN tables t ON t.id = [[p.table]] WHERE p.by = {:d} AND (t.dm = {:d} OR t.codm = {:d})) +
		(SELECT COALESCE(SUM(p.bytes), 0) FROM item_pics p LEFT JOIN tables t ON t.id = [[p.table]] WHERE p.by = {:d} AND ([[p.table]] = '' OR t.dm = {:d} OR t.codm = {:d})) +
		(SELECT COALESCE(SUM(bytes), 0) FROM npcs WHERE owner = {:d}) AS n`
	var row struct {
		N int64 `db:"n"`
	}
	if err := app.DB().NewQuery(q).Bind(dbx.Params{"d": dm, "cut": cut}).One(&row); err != nil {
		return 0, err
	}
	return row.N, nil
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

// addHandout stores the new handout in a transaction that checks the DM, the count and the quota again. kind is
// "image", "art" or "note" (pb_migrations/1764700200_handouts_journal.js); big and small nil: no files. id: the press's
// (once_id.go): the handout it already made is the answer.
func addHandout(e *core.RequestEvent, id, tableId, kind, title, art, note string, big, small []byte, w, h int) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		t, err := tx.FindRecordById("tables", tableId)
		if err != nil || t.GetString("dm") != e.Auth.Id {
			return errNotYours
		}
		if out = onceMade(tx, "board_handouts", id); out != nil {
			return nil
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
		m := core.NewRecord(col)
		m.Set("id", id)
		if big != nil {
			fb, err := filesystem.NewFileFromBytes(big, "handout.jpg")
			if err != nil {
				return err
			}
			fs, err := filesystem.NewFileFromBytes(small, "handout-small.jpg")
			if err != nil {
				return err
			}
			m.Set("file", fb)
			m.Set("small", fs)
		}
		m.Set("table", tableId)
		m.Set("kind", kind)
		m.Set("title", title)
		m.Set("art", art)
		m.Set("note", note)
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
	id, err := onceForm(e, "file", "handout-pic", tableId) // the press's key (#1207, once_id.go)
	if err != nil {
		return err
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
	m, err := addHandout(e, id, tableId, "image", handoutTitleOf(title), "", "", big, small, w, h)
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

// jsSpace: what JavaScript's \s and trim() count as space (Go's \s is ASCII only), so the copies below match
// handouts_utils.js plain and guard_utils.js NOTE_TAG on the same text (TestNpcTextLikeJS runs both).
const jsSpace = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"

// noteTag: guard_utils.js NOTE_TAG, with JavaScript's \s spelled out
var noteTag = func() *regexp.Regexp {
	sp := `\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}`
	return regexp.MustCompile(`<\/?[a-zA-Z][^` + sp + `/>]*(?:>|[` + sp + `/][^<>]*?(?:>|[^` + sp + `/>=][` + sp + `]*=))`)
}()

// plainText: handouts_utils.js plain: control characters made spaces (keepLines keeps line breaks), then trimmed as JS trims
func plainText(s string, keepLines bool) string {
	s = strings.ToValidUTF8(s, "")
	s = strings.Map(func(r rune) rune {
		if (r < 32 && !(keepLines && r == '\n')) || r == 127 {
			return ' '
		}
		return r
	}, s)
	return strings.Trim(s, jsSpace)
}

// decodeTurnNow: a place in portraitLine and the decoding slot, or false at once. The NPC route runs inside a JS gate
// slot (it's JSON, gated like every other), so it never waits for portraitSlot: waiting there would hold a JS slot that
// saves and page loads need (#695 attack round 2). Its picture is the NPC's own 512 px PNG, decoded in milliseconds.
func decodeTurnNow() (release func(), ok bool) {
	select {
	case portraitLine <- struct{}{}:
	default:
		return nil, false
	}
	select {
	case portraitSlot <- struct{}{}:
	default:
		<-portraitLine
		return nil, false
	}
	return func() { <-portraitSlot; <-portraitLine }, true
}

// showNpc: POST /api/board/handout-npc {table, npc}
func showNpc(e *core.RequestEvent) error {
	var b struct {
		Table string `json:"table"`
		Npc   string `json:"npc"`
		Once  any    `json:"once"`
	}
	if err := e.BindBody(&b); err != nil {
		return e.BadRequestError("", nil)
	}
	if _, err := dmTable(e, b.Table); err != nil { // the DM's own table; its co-DM, anyone else: 404
		return err
	}
	id, err := onceId(e, "handout-npc", b.Table, b.Once)
	if err != nil {
		return err
	}
	n := ownNpc(e.App, e.Auth.Id, b.Npc)
	if n == nil || n.GetString("pic") == "" { // another DM's, gone, or without a picture (the JS route's): 404
		return e.NotFoundError(serverTexts["npcGone"], nil)
	}
	title, note := plainText(n.GetString("name"), false), plainText(n.GetString("shown"), true)
	if utf8.RuneCountInString(title) > handoutTitle {
		title = string([]rune(title)[:handoutTitle])
	}
	if noteTag.MatchString(title) || noteTag.MatchString(note) { // npcs.pb.js stores no "<"; a second lock
		return e.BadRequestError(serverTexts["noteTags"], nil)
	}
	if !rateOK("map:"+lineKeys(e.Auth.Id, e.RealIP())[1], time.Now()) {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	leave, ok := joinLine(e.Auth.Id, e.RealIP())
	if !ok {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	defer leave()
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("", err)
	}
	defer fsys.Close()
	rd, err := fsys.GetReader(n.BaseFilesPath() + "/" + n.GetString("pic"))
	if err != nil {
		return e.NotFoundError(serverTexts["npcGone"], nil) // removed since it was read
	}
	src, err := io.ReadAll(io.LimitReader(rd, mapMaxBytes))
	rd.Close()
	if err != nil {
		return e.InternalServerError("", err)
	}
	release, ok := decodeTurnNow()
	if !ok {
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	// see-through parts land on the parchment, as every handout picture (makeSized)
	big, small, w, h, err := makeSized(src, handoutBig, handoutSmall, handoutFileMax, handoutSmallMax)
	release()
	if err != nil {
		return e.InternalServerError("", err)
	}
	m, err := addHandout(e, id, b.Table, "image", title, "", note, big, small, w, h)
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
	r.POST("/api/board/handout-npc", showNpc).Bind(apis.RequireAuth("users"))
}
