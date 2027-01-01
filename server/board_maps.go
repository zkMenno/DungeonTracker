// Map pictures for the map-mode board (phase 1 job 1, 18 Nov 2026; spec: the project doc claude/map-mode-spec.md;
// data model: pb_migrations/1764100000_board.js). The DM uploads a battle map; every board at the table shows it.
//
//	POST   /api/board/map/{table}   multipart, one file "file" (JPEG, PNG or WebP, at most 10 MB): a new map, the table's DM only;
//	                                 a "vtt" part before it: a Universal VTT file's walls, doors and lights (#482, board_vtt.go)
//	                                 a "name" part before it: the map's name (#1039; none: the board says "Map n")
//	                                 a "once" part before them all: the press's key, so it counts once (#1207, once_id.go)
//	                                 "lib" in place of "file": the id of a painted map of ours (web/art/maps/<id>.webp), so the
//	                                 DM's device needn't download it and send the same bytes back; every other check is the same
//	DELETE /api/board/map/{id}      the DM removes one (PocketBase deletes both files)
//
// Built on the own-portrait route (server/portrait.go) and its hardening (#83, #111, #170, #216), so a map can't do
// what a portrait can't:
//   - the same line and the same single working slot: only one picture (portrait or map) is decoded at a time on the
//     whole server, at most 1+portraitQueue wait, one per account and one per address (an IPv6 /64 as one), and the
//     body is read before the slot, with bigReadBy (45 s) for it to arrive (a portrait gets 20 s);
//   - at most portraitPerMin uploads a minute per address (counted apart from portraits), and 10 a minute per address in
//     the migration's rate limit;
//   - the pixel size is read from the header first: more than mapMaxMem once decoded (8 MP at 4 bytes a pixel), a side
//     over mapMaxEdge, or a JPEG with more scans than a real one (tooManyScans) is refused before decoding;
//   - decoded once, turned upright by its orientation tag, laid on the parchment colour (transparent parts), scaled
//     down to at most 4096 px on its long side ("file", the boards on a tablet or PC) and from that to 2048 px
//     ("small", phones: a 4096² picture is ~64 MB in a phone's graphics memory; spike, 18 Nov), each saved as a brand-new
//     JPEG. Nothing of the original survives: Go's JPEG writer writes no metadata (no location, camera or date).
//     Peak memory for one map: the decoded upload (≤ 96 MB) plus the 4096 px copy (≤ 64 MB), one at a time.
//
// Who sees it: both files are protected. PocketBase serves them only to the table's DM and co-DM (boardMapsFileGate);
// everyone else at the table reads a fogged copy through GET /api/board/mapimg/… (#398, server/board_mapmask.go),
// checked against board_maps' view rule (a hidden map: the DM-like only). At most mapMax a board.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	mapMaxBytes = 10 << 20 // largest upload
	mapMaxMem   = 32 << 20 // largest decoded picture: 8 MP at 4 bytes a pixel (review, 18 Nov: 96 MB let one map take ~313 MB; the board page shrinks bigger maps before sending)
	mapMaxEdge  = 12000    // and no side longer than this
	mapBig      = 4096     // "file": long side, px
	mapSmall    = 2048     // "small": long side, px (phones)
	mapQuality  = 82
	mapNameMax  = 60 // characters (pb_migrations/1765720000_map_name.js)
	mapMax      = 12 // maps a board (Menno's proposal of 18 Nov, decided with the spec; 5 → 12 for a whole session on one map, #698, Menno 8 Dec)
)

var errMapFull = errors.New("full")

// libMapId: a painted map's id, as the page takes it from art/maps/index.json (web/board.js mapLib): no dot or slash, so
// it names a file in that one folder and nothing else
var libMapId = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,59}$`)

// mapNameOf (#1039): a map's name as board_maps keeps it, as pb_hooks/scenes_utils.js plain(s, 60) cleans it for a scene
func mapNameOf(s string) string {
	s = strings.ReplaceAll(plainText(s, false), "<", "‹")
	s = strings.Join(strings.FieldsFunc(s, func(r rune) bool { return strings.ContainsRune(jsSpace, r) }), " ")
	if r := []rune(s); len(r) > mapNameMax {
		return string(r[:mapNameMax])
	}
	return s
}

// mapCost: the bytes a map of cfg takes while it's decoded and worked on. At least 4 bytes a pixel whatever it decodes
// to: makeSized keeps up to mapBig px, so the resize's first pass is a 4-byte copy at the picture's full height and the
// parchment another one. Counting a greyscale map's 1 byte let a 30 MP one through the 32 MB check, and it peaked at
// 211 MB against 62 MB for a colour map at the cap (Gemini review 26 Nov, #387; measured with Go's heap stats). The
// portrait, screenshot and art paths shrink to 2,000 px or less first, so decodeUpload keeps counting bytes: a 48 MP
// greyscale portrait peaked at 61 MB there.
func mapCost(cfg image.Config, src []byte, format string) int64 {
	return int64(cfg.Width) * int64(cfg.Height) * int64(max(bytesPerPixel(cfg.ColorModel), 4)+jpegWorkPerPixel(src, format))
}

// decodeMap: decodeUpload's checks with the map's larger limits, counted in pixels (mapCost). Also enemy pictures
// (foe_pics.go) and handout pictures (board_handouts.go).
func decodeMap(src []byte) (image.Image, string, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil || (format != "jpeg" && format != "png" && format != "webp") {
		return nil, "", errPortraitType
	}
	if cfg.Width < 1 || cfg.Height < 1 || cfg.Width > mapMaxEdge || cfg.Height > mapMaxEdge ||
		mapCost(cfg, src, format) > mapMaxMem ||
		(format == "jpeg" && tooManyScans(src)) {
		return nil, "", errPortraitBig
	}
	img, _, err := image.Decode(bytes.NewReader(src))
	if err != nil {
		return nil, "", errPortraitType
	}
	return img, format, nil
}

// makeMap turns an upload into the two stored JPEGs and the big one's size.
func makeMap(src []byte) (big, small []byte, w, h int, err error) {
	return makeSized(src, mapBig, mapSmall, mapFileMax, mapSmallMax)
}

// The largest file each record field takes (pb_migrations/1764100000_board.js board_maps, 1764700200_handouts_journal.js
// board_handouts): makeSized keeps under them, or the save would fail with a 500 (#393).
const (
	mapFileMax, mapSmallMax         = 8 << 20, 3 << 20
	handoutFileMax, handoutSmallMax = 4 << 20, 2 << 20
)

// encUnder: m as a JPEG of at most max bytes, at mapQuality when it fits (nearly every picture), else at the first
// lower quality that does (a big, noisy photo); errPortraitBig when even the lowest doesn't.
func encUnder(m image.Image, max int) ([]byte, error) {
	for _, q := range []int{mapQuality, 70, 58, 45} {
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, m, &jpeg.Options{Quality: q}); err != nil {
			return nil, err
		}
		if buf.Len() <= max {
			return buf.Bytes(), nil
		}
	}
	return nil, errPortraitBig
}

// makeSized: makeMap with other long sides and limits (a handout, server/board_handouts.go: 2048 and 1024 px).
func makeSized(src []byte, bigEdge, smallEdge, bigMax, smallMax int) (big, small []byte, w, h int, err error) {
	img, format, err := decodeMap(src)
	if err != nil {
		return nil, nil, 0, 0, err
	}
	// Copies kept to a minimum (review, 18 Nov): a picture that fits is drawn straight onto the parchment, with no
	// resized clone in between; only a bigger one is scaled first, and the decoded upload is let go before turning it.
	var src2 image.Image = img
	if b := img.Bounds(); b.Dx() > bigEdge || b.Dy() > bigEdge {
		src2 = imaging.Fit(img, bigEdge, bigEdge, imaging.Lanczos)
	}
	img = nil
	flat := image.NewNRGBA(image.Rect(0, 0, src2.Bounds().Dx(), src2.Bounds().Dy()))
	draw.Draw(flat, flat.Bounds(), &image.Uniform{parchment}, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), src2, src2.Bounds().Min, draw.Over)
	src2 = nil
	var turned image.Image = flat
	if format == "jpeg" {
		if o := jpegOrientation(src); o > 1 {
			turned = upright(flat, o)
			flat = nil
		}
	}
	if big, err = encUnder(turned, bigMax); err != nil {
		return nil, nil, 0, 0, err
	}
	if small, err = encUnder(imaging.Fit(turned, smallEdge, smallEdge, imaging.Lanczos), smallMax); err != nil {
		return nil, nil, 0, 0, err
	}
	return big, small, turned.Bounds().Dx(), turned.Bounds().Dy(), nil
}

// dmLike (#292, map mode roles): uid is the table's DM, or its co-DM (tables.codm) while the table has a DM and the
// co-DM is seated at it, as pb_hooks/board_hooks.js dmLike and access. The co-DM uploads, moves and deletes maps like
// the DM; handouts stay the DM's.
func dmLike(app core.App, t *core.Record, uid string) bool {
	dm := t.GetString("dm")
	if uid == "" || dm == "" {
		return false
	}
	if dm == uid {
		return true
	}
	if t.GetString("codm") != uid {
		return false
	}
	_, err := app.FindFirstRecordByFilter("memberships", "table = {:t} && user = {:u}", map[string]any{"t": t.Id, "u": uid})
	return err == nil
}

// mapTable: dmTable for the board's maps, letting the co-DM in too (#292).
func mapTable(e *core.RequestEvent, id string) (*core.Record, error) {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return nil, e.UnauthorizedError("", nil)
	}
	t, err := e.App.FindRecordById("tables", id)
	if err != nil || !dmLike(e.App, t, e.Auth.Id) {
		return nil, e.NotFoundError("", nil)
	}
	return t, nil
}

// dmTable: the table in the path, if the signed-in player is its DM; else the same 404 as a table that isn't there.
func dmTable(e *core.RequestEvent, id string) (*core.Record, error) {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return nil, e.UnauthorizedError("", nil)
	}
	t, err := e.App.FindRecordById("tables", id)
	if err != nil || t.GetString("dm") != e.Auth.Id {
		return nil, e.NotFoundError("", nil)
	}
	return t, nil
}

// readMapUpload reads the "file" part, at most mapMaxBytes (+1 to tell when it's more).
func readMapUpload(r *http.Request) ([]byte, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, err
	}
	for {
		p, err := mr.NextPart()
		if err != nil {
			return nil, err
		}
		if p.FormName() == "file" {
			b, err := io.ReadAll(io.LimitReader(p, mapMaxBytes+1))
			p.Close()
			return b, err
		}
		p.Close()
	}
}

// addMap stores a new map on the table's board (made if there's none yet), in a transaction that checks the DM again. id:
// the press's (once_id.go): the map it already made is the answer.
func addMap(e *core.RequestEvent, id, tableId string, big, small []byte, w, h int, vtt *vttOut, name string) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		t, err := tx.FindRecordById("tables", tableId)
		if err != nil || !dmLike(tx, t, e.Auth.Id) {
			return errNotYours
		}
		if out = onceMade(tx, "board_maps", id); out != nil {
			return nil
		}
		board, err := tx.FindFirstRecordByFilter("boards", "table = {:t}", map[string]any{"t": tableId})
		if err != nil {
			col, err := tx.FindCollectionByNameOrId("boards")
			if err != nil {
				return err
			}
			board = core.NewRecord(col)
			board.Set("table", tableId)
			board.Set("grid", map[string]any{"sq": 100, "ox": 0, "oy": 0, "show": true})
			board.Set("tokens", []any{})
			board.Set("foes", []any{})
			board.Set("undo", []any{})
			board.Set("redo", []any{})
			board.Set("turn", map[string]any{})
			if err := tx.Save(board); err != nil {
				return err
			}
		}
		n, err := tx.CountRecords("board_maps", dbx.HashExp{"board": board.Id})
		if err != nil {
			return err
		}
		if n >= mapMax {
			return errMapFull
		}
		// every map counts toward its uploader's 200 MB with their other uploads (#369, Menno 26 Nov; handoutBytes)
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if used+int64(len(big)+len(small)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		col, err := tx.FindCollectionByNameOrId("board_maps")
		if err != nil {
			return err
		}
		fb, err := filesystem.NewFileFromBytes(big, "map.jpg")
		if err != nil {
			return err
		}
		fs, err := filesystem.NewFileFromBytes(small, "map-small.jpg")
		if err != nil {
			return err
		}
		m := core.NewRecord(col)
		m.Set("id", id)
		m.Set("board", board.Id)
		m.Set("file", fb)
		m.Set("small", fs)
		m.Set("w", w)
		m.Set("h", h)
		m.Set("x", 0)
		m.Set("y", 0)
		m.Set("scale", 1)
		m.Set("order", int(n))
		m.Set("hidden", false)
		m.Set("bytes", len(big)+len(small))
		m.Set("by", e.Auth.Id)
		m.Set("name", name)
		if vtt != nil { // a Universal VTT file's walls, doors and lights (#482, board_vtt.go)
			m.Set("walls", vtt.Walls)
			m.Set("lights", vtt.Lights)
		}
		if err := tx.Save(m); err != nil {
			return err
		}
		out = m
		return nil
	})
	return out, err
}

// uploadMap: POST /api/board/map/{table}
func uploadMap(e *core.RequestEvent) error {
	tableId := e.Request.PathValue("table")
	if _, err := mapTable(e, tableId); err != nil {
		return err
	}
	// already full: say so before the upload is read in (the transaction checks again with the map's own size)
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
	id, err := onceForm(e, "file", "map", tableId) // the press's key (#1207, once_id.go)
	if err != nil {
		return err
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(bigReadBy))
	vttSrc, src, name, err := readMapUploadVtt(e.Request, previewPublic) // a map file's walls come as "vtt" before the picture (#482)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.Is(err, errVttBig):
		return e.BadRequestError(serverTexts["vttBig"], nil)
	case errors.As(err, &tooBig) || len(src) > mapMaxBytes:
		err = errUploadTooBig
	case err != nil || len(src) == 0:
		err = errNoUpload
	}
	var big, small []byte
	var w, h int
	var vtt *vttOut
	if err == nil && vttSrc != nil && !vttShapeOK(vttSrc) { // counted before anything is built (#482 review: 2 MB of "[]" took 140 MB)
		return e.BadRequestError(serverTexts["vttBig"], nil)
	}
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
			b, s, w, h, err := makeMap(src)
			if err == nil && vttSrc != nil { // the map file's data is read in the same single slot as the picture
				vtt, err = parseVtt(vttSrc, w, h)
			}
			return b, s, w, h, err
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
	case errors.Is(err, errVttBig):
		return e.BadRequestError(serverTexts["vttBig"], nil)
	case errors.Is(err, errVttBad):
		return e.BadRequestError(serverTexts["vttBad"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	m, err := addMap(e, id, tableId, big, small, w, h, vtt, name)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil)
	case errors.Is(err, errMapFull):
		return e.BadRequestError(serverTexts["mapFull"], nil)
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	out := map[string]any{"id": m.Id, "w": w, "h": h, "order": m.GetInt("order")}
	if vtt != nil {
		out["vtt"] = vtt
	}
	return e.JSON(http.StatusOK, out)
}

// dropMap: DELETE /api/board/map/{id}. The DM of the map's table only; anyone else gets 404.
func dropMap(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	id := e.Request.PathValue("id")
	err := e.App.RunInTransaction(func(tx core.App) error {
		m, err := tx.FindRecordById("board_maps", id)
		if err != nil {
			return errNotYours
		}
		b, err := tx.FindRecordById("boards", m.GetString("board"))
		if err != nil {
			return errNotYours
		}
		t, err := tx.FindRecordById("tables", b.GetString("table"))
		if err != nil || !dmLike(tx, t, e.Auth.Id) {
			return errNotYours
		}
		return tx.Delete(m)
	})
	if errors.Is(err, errNotYours) {
		return e.NotFoundError("", nil)
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// mapCache: like portraitCache, the map files may stay in the viewer's own browser 10 minutes, no shared cache.
func mapCache(e *core.FileDownloadRequestEvent) error {
	e.Response.Header().Set("Cache-Control", "private, max-age=600")
	return e.Next()
}

func registerBoardMaps(app core.App) {
	app.OnFileDownloadRequest("board_maps").BindFunc(boardMapsFileGate) // the DM-like only; players get the masked copy (#398, board_mapmask.go)
	app.OnFileDownloadRequest("board_maps").BindFunc(mapCache)
	app.OnRecordEnrich("boards").BindFunc(enrichBoard)
	app.OnRecordEnrich("board_maps").BindFunc(enrichMap)
}

// enrichMap (#1039): board_maps.name is a hidden field, so nobody can filter or sort on it (that would tell a hidden
// map's name). An answer or live update gets here only after the map's view rule let its reader see the map.
func enrichMap(e *core.RecordEnrichEvent) error {
	e.Record.Unhide("name")
	return e.Next()
}

// spectatorQueryOK (#770): a spectator's record reads may carry only the queries the board page itself sends (an
// allow-list, Menno 9 Dec): a filter on the board or the table by id, a plain sort, plain fields, paging. enrichBoard
// keeps boards.doors out of every answer, but any filter or sort naming it (directly, through a relation or
// @collection) would still tell, one question at a time, where the doors are and which are open: three reviews found
// three spellings of that, so nothing but these shapes gets through. No expand.
var (
	specFilter = regexp.MustCompile(`^(board|table|character) ?= ?("[a-z0-9]{15}"|'[a-z0-9]{15}')( && audience = "table")?$`)
	specPlain  = regexp.MustCompile(`^[a-zA-Z_,-]*$`)
)

func spectatorQueryOK(q url.Values) bool {
	for k, vs := range q {
		for _, v := range vs {
			switch k {
			case "page", "perPage", "skipTotal":
			case "filter":
				if !specFilter.MatchString(v) {
					return false
				}
			case "sort", "fields":
				if !specPlain.MatchString(v) || strings.Contains(strings.ToLower(v), "doors") {
					return false
				}
			default:
				return false
			}
		}
	}
	return true
}

// spectatorTopicOK (#770): a spectator's live subscription may carry options with nothing but plain fields (and
// headers, which no rule here reads). The topic is read exactly as PocketBase reads it (url.Parse, as
// tools/subscriptions/client.go), so a "#…" tail or an escape can't make the two disagree (review round 3).
func spectatorTopicOK(t string) bool {
	if !strings.Contains(t, "?") {
		return true
	}
	u, err := url.Parse(t)
	if err != nil {
		return false
	}
	raw := u.Query().Get("options")
	if raw == "" {
		return true
	}
	var o struct {
		Query   map[string]any `json:"query"`
		Headers map[string]any `json:"headers"`
	}
	d := json.NewDecoder(strings.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&o) != nil {
		return false
	}
	for k, v := range o.Query {
		f, ok := v.(string)
		if k != "fields" || !ok || !specPlain.MatchString(f) || strings.Contains(strings.ToLower(f), "doors") {
			return false
		}
	}
	return true
}

// enrichBoard (#770): a spectator board link (a stream) sees no door marks, so boards.doors leaves every record answer
// and live update it reads (PocketBase runs this per subscriber, with that subscriber's session). Its only route, POST
// /api/board/open, drops the field itself (pb_hooks/board.pb.js). Everyone else who may read the board reads it.
func enrichBoard(e *core.RecordEnrichEvent) error {
	if a := e.RequestInfo; a != nil && a.Auth != nil && a.Auth.Collection().Name == "board_guests" && a.Auth.GetString("kind") == "spectator" {
		e.Record.Hide("doors")
	}
	return e.Next()
}

// tabletGate (#240, the board link): a tablet session (collection board_guests, made by POST /api/board/join) reaches
// only what a board needs: the board routes it may use, the read API of the six collections a board reads, live
// updates and files. Every other route answers 403 for it, whatever that route's own check says (a few routes take any
// signed-in session). Reads still go through each collection's rules (pb_migrations/1764200040_board_links.js): this
// is the second lock, and keeps routes added later closed to tablets. Handouts (#339): the list (board_handouts) and
// an art-library handout's picture (GET /api/art/…, approved pictures only); the handout routes stay closed to it. Live drawing and pings (#389: POST /api/board/live and its GET; board_live.go's liveAccess checks the tablet's
// table, link and Allow itself, as for phones). Doors (#481: POST /api/board/door; the route checks the screen's table). A chest on the map (#944: POST /api/board/chest, a read; /api/chests stays closed to it). It runs right after PocketBase reads the
// session and before the rate limiter, so a refused call costs nothing.
var tabletOK = regexp.MustCompile(`^(POST /api/board/(open|move|undo|redo|cover|name|fx|layout|foehp|live|door|chest)|GET /api/board/(pic/[a-z0-9]{15}/[a-z0-9]{15}|foe/[a-z0-9]{15}/[a-z0-9]{4,12}|live/[a-z0-9]{15}|mapimg/[a-z0-9]{15}/[a-z0-9]{15}|card/[a-z0-9]{15}/[a-z0-9]{15})|GET /api/art/[a-z0-9][a-z0-9-]{0,29}/[a-z0-9][a-z0-9-]{0,59}|GET /api/collections/(boards|board_maps|board_handouts|board_cards|tables|memberships|roll_feeds|play)/records(/[a-z0-9]{15})?|(GET|POST) /api/realtime|POST /api/files/token|GET /api/files/.+)$`)

// spectatorOK (#292): a spectator board (a board link of kind "spectator", for a stream) reads and never writes: the
// board's own open, a shown chest (#944), its pictures, the read API, live updates and files. No move, draw, ping, cover or anything else.
var spectatorOK = regexp.MustCompile(`^(POST /api/board/(open|chest)|GET /api/board/(pic/[a-z0-9]{15}/[a-z0-9]{15}|foe/[a-z0-9]{15}/[a-z0-9]{4,12}|live/[a-z0-9]{15}|mapimg/[a-z0-9]{15}/[a-z0-9]{15}|card/[a-z0-9]{15}/[a-z0-9]{15})|GET /api/art/[a-z0-9][a-z0-9-]{0,29}/[a-z0-9][a-z0-9-]{0,59}|GET /api/collections/(boards|board_maps|board_handouts|board_cards|tables|memberships|roll_feeds|play)/records(/[a-z0-9]{15})?|(GET|POST) /api/realtime|POST /api/files/token|GET /api/files/.+)$`)

func tabletGate(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "board_guests" {
		return e.Next()
	}
	ok := tabletOK
	if e.Auth.GetString("kind") == "spectator" {
		ok = spectatorOK
		if strings.HasPrefix(e.Request.URL.Path, "/api/collections/") && !spectatorQueryOK(e.Request.URL.Query()) { // (#770)
			return e.ForbiddenError("A board link only opens the board.", nil)
		}
	}
	if ok.MatchString(e.Request.Method + " " + e.Request.URL.Path) {
		return e.Next()
	}
	return e.ForbiddenError("A board link only opens the board.", nil)
}

func boardMapRoutes(r *router.Router[*core.RequestEvent]) {
	r.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtTabletGate", Func: tabletGate, Priority: apis.DefaultRateLimitMiddlewarePriority - 10})
	r.POST("/api/board/map/{table}", uploadMap).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/board/map/{id}", dropMap).Bind(apis.RequireAuth("users"))
}

// boardMapPath: requests that get the larger body limit mapBody (main's dtBodyLimit)
func boardMapPath(method, p string) bool {
	return method == http.MethodPost && (strings.HasPrefix(p, "/api/board/map/") || strings.HasPrefix(p, "/api/board/handout-pic/"))
}

const mapBody int64 = mapMaxBytes + 64<<10

// bigReadBy: how long a 10 MB upload (a board map, an enemy picture, an art candidate) has to arrive. A full 10 MB at
// 3 Mbit/s (a weak phone line) takes about 28 s, so the portraits' 20 s cut it off (#311); 45 s covers 2 Mbit/s. A
// slow sender holds only its own place in the upload line meanwhile (one per account and per address), never the
// decoding slot or a JS gate slot. A variable only for the tests.
var bigReadBy = 45 * time.Second
