// Fog masks the map on the server (#398; spec and Menno's yes of 27 Nov: the comments on issue #398). Until this job
// the fog and cover shapes hid tokens on the server, but every player downloaded the whole map picture, so DevTools
// showed the secret rooms. Now:
//
//	GET /api/board/mapimg/{table}/{map}?s=small&token=<file token>[&k=…]
//
// The DM and co-DM (dmLike) get the stored picture as it is. Everyone else who may read the board (a seated player, a
// tablet, a central screen, a spectator: the board record's view rule, as server/board_live.go liveAccess) gets a
// masked copy: every pixel under fog or under a cover painted black. A hidden map is the DM's only (board_maps' view
// rule, checked the same way). The old way in, /api/files/board_maps/…, answers 404 to anyone but the DM-like
// (boardMapsFileGate below), or DevTools would still find the whole map. k is the page's own cache buster (web/board.js
// mapKey); what is masked is always read here from the database, never from the request.
//
// What is masked: the fog of every shown map projected onto this one (every board draws every map's fog over every
// map: pb_hooks/board_fog.js, web/board.js #bfog, so a map's own fog alone would leave a lower map's secret visible
// under the fog of a map on top), and every cover (boards.covers, squares on the grid). A hidden map's fog doesn't
// count (players don't see it; board_hooks.syncFoes keeps it in the DM-only fight record since this job). Exact to
// the pixel: each pixel of the picture is turned into a board point and tested, so a cell edge or a cover's circle
// falls where the boards draw it.
//
// When it's built: on request, never ahead. Each copy is keyed by a hash of everything that shapes it (the picture's
// file, its map's size and place, the shown maps' fog and places, the covers, the grid); a reveal or a moved cover
// makes a new key. Built once however many phones ask at the same moment (one build per key at a time), in the one
// picture slot the whole server shares (portraitSlot: one decode at a time), and kept in memory only: an LRU of at
// most maskCacheBytes of JPEGs (no storage; a restart just builds again), with a budget of builds per board
// (maskBuildsPerMin). The boards ask again at most every 2 s, and only for a map a change lies over (its key holds only
// the fog and covers that reach it); the loads have their own rate rule (pb_migrations/1765040000_mapimg_limit.js).
// Cost, measured 27 Nov (the spec): a 4096 px copy 0.65 s and 34 MB while it's built, a 2048 px one 0.19 s and 8 MB.
// Answer headers: private, no-cache with an ETag of the key, so a repeat load is a cheap 304 and no shared cache
// keeps one. The page (web/board.js mapPic, #1328) signs in with the Authorization header at an address without a token,
// keeps the last picture on the device and shows it only after a 304 from here, so the access checks run before every
// 304, and the DM's whole picture has a tag of its own ("dm-<file>"), never equal to a masked copy's. Pinned by board_mapmask_test.go.
package main

import (
	"bytes"
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	maskCacheBytes = 64 << 20 // masked JPEGs kept in memory: 12 maps × both sizes (#698; was 24 MB, about 10 big copies)
	fogMaxCells    = 128      // as pb_hooks/board_fog.js MAX_CELLS
	fogMaxRLE      = 6000     // and MAX_RLE
	maskWait       = 20 * time.Second
)

// ── The inputs ───────────────────────────────────────────────────────────────────────────────

type maskMap struct {
	ID          string
	W, H        int
	X, Y, Scale float64
	Order       int
	Hidden      bool
	File, Small string
	fog         string
	g           fogGrid
	bits        []byte // nil: no fog (or one that doesn't decode)
}

type fogGrid struct{ c, w, h int }

type maskCover struct {
	Sh         string  `json:"sh"`
	X, Y, W, H float64 `json:"-"`
}

type maskGrid struct{ Sq, Ox, Oy float64 }

// fogCells: board_fog.js cells(): a cell's side c in picture pixels, and the grid's w × h cells
func fogCells(w, h int) fogGrid {
	W, H := max(1, w), max(1, h)
	c := max(1, int(math.Ceil(float64(max(W, H))/fogMaxCells)))
	return fogGrid{c, int(math.Ceil(float64(W) / float64(c))), int(math.Ceil(float64(H) / float64(c)))}
}

// fogDecode: board_fog.js decode(): "a.b.c" (base 36 run lengths, clear first) → n cells (0 clear, 1 fogged); nil when
// it isn't a fog of exactly n cells
func fogDecode(s string, n int) []byte {
	if s == "" || len(s) > fogMaxRLE {
		return nil
	}
	out, at, on := make([]byte, n), 0, byte(0)
	for _, part := range strings.Split(s, ".") {
		if part == "" {
			return nil
		}
		k, err := strconv.ParseInt(part, 36, 64)
		if err != nil || k < 0 || int64(at)+k > int64(n) {
			return nil
		}
		for i := 0; i < int(k); i++ {
			out[at+i] = on
		}
		at += int(k)
		on = 1 - on
	}
	if at != n {
		return nil
	}
	return out
}

// maskPlan: what one masked copy needs, read from the board and its maps
type maskPlan struct {
	target *maskMap   // the map whose picture is masked
	fogged []*maskMap // the shown maps with fog
	covers []maskCover
	grid   maskGrid
	file   string // the stored file: target.File or target.Small
}

// maskVersion is part of every key: RAISE IT whenever the masking itself changes (a shape, a rounding, a fix). Phones keep
// their copy across our updates (#1328), and with the same key they would go on showing the old masking's picture.
const maskVersion = 1

// key: a hash of everything that shapes the copy (never the request's own k)
func (p *maskPlan) key() string {
	h := sha256.New()
	w := func(v ...any) { b, _ := json.Marshal(v); h.Write(b); h.Write([]byte{0}) }
	t := p.target
	w(maskVersion, t.ID, p.file, t.W, t.H, t.X, t.Y, t.Scale)
	for _, m := range p.fogged {
		w(m.ID, m.W, m.H, m.X, m.Y, m.Scale, m.fog)
	}
	for _, c := range p.covers {
		w(c.Sh, c.X, c.Y, c.W, c.H)
	}
	w(p.grid.Sq, p.grid.Ox, p.grid.Oy)
	return hex.EncodeToString(h.Sum(nil))[:24]
}

func jsonNum(v any, def float64) float64 {
	switch n := v.(type) {
	case float64:
		if !math.IsNaN(n) && !math.IsInf(n, 0) {
			return n
		}
	case json.Number:
		if f, err := n.Float64(); err == nil {
			return f
		}
	}
	return def
}

// readMaskPlan: the board's maps (as board_hooks.mapsIn: by order, at most 12), its fog, covers and grid
func readMaskPlan(app core.App, board *core.Record, target string, small bool) (*maskPlan, error) {
	recs, err := app.FindRecordsByFilter("board_maps", "board = {:b}", "order", mapMax, 0, dbx.Params{"b": board.Id})
	if err != nil {
		return nil, err
	}
	var fog map[string]any
	_ = json.Unmarshal([]byte(board.GetString("fog")), &fog)
	p := &maskPlan{}
	for _, r := range recs {
		m := &maskMap{ID: r.Id, W: r.GetInt("w"), H: r.GetInt("h"), X: r.GetFloat("x"), Y: r.GetFloat("y"),
			Scale: r.GetFloat("scale"), Order: r.GetInt("order"), Hidden: r.GetBool("hidden"),
			File: r.GetString("file"), Small: r.GetString("small")}
		if m.Scale == 0 {
			m.Scale = 1 // as board_fog.js: Number(m.scale) || 1
		}
		if s, ok := fog[m.ID].(string); ok && !m.Hidden && m.W > 0 && m.H > 0 {
			m.g = fogCells(m.W, m.H)
			if m.bits = fogDecode(s, m.g.w*m.g.h); m.bits != nil {
				m.fog = s
				p.fogged = append(p.fogged, m)
			}
		}
		if m.ID == target {
			p.target = m
		}
	}
	if p.target == nil {
		return nil, errors.New("no map")
	}
	defer p.keepOverlapping() // only what lies over this map shapes its copy and its key (review of #398: a fog change
	// elsewhere must not reload every map on every phone)
	p.file = p.target.File
	if small && p.target.Small != "" {
		p.file = p.target.Small
	}
	var grid map[string]any
	_ = json.Unmarshal([]byte(board.GetString("grid")), &grid)
	p.grid = maskGrid{Sq: jsonNum(grid["sq"], 100), Ox: jsonNum(grid["ox"], 0), Oy: jsonNum(grid["oy"], 0)}
	if p.grid.Sq == 0 {
		p.grid.Sq = 100 // board_fog.js: Number(grid.sq) || 100
	}
	var covers []map[string]any
	_ = json.Unmarshal([]byte(board.GetString("covers")), &covers)
	for _, c := range covers {
		sh, _ := c["sh"].(string)
		cv := maskCover{Sh: sh, X: jsonNum(c["x"], 0), Y: jsonNum(c["y"], 0), W: jsonNum(c["w"], 0)}
		cv.H = cv.W
		if sh == "rect" {
			cv.H = jsonNum(c["h"], 0)
		}
		if cv.W > 0 && cv.H > 0 {
			p.covers = append(p.covers, cv)
		}
	}
	return p, nil
}

// keepOverlapping drops the fogged maps and covers that don't reach the target map
func (p *maskPlan) keepOverlapping() {
	t := p.target
	x0, y0, x1, y1 := t.X, t.Y, t.X+float64(t.W)*t.Scale, t.Y+float64(t.H)*t.Scale
	all := p.shapes()
	var fogged []*maskMap
	var covers []maskCover
	nf := len(p.fogged)
	for i, sh := range all {
		if sh.x1 <= x0 || sh.y1 <= y0 || sh.x0 >= x1 || sh.y0 >= y1 {
			continue
		}
		if i < nf {
			fogged = append(fogged, p.fogged[i])
		} else {
			covers = append(covers, p.covers[i-nf])
		}
	}
	p.fogged, p.covers = fogged, covers
}

// ── The mask ─────────────────────────────────────────────────────────────────────────────────

// a shape in board px: a fogged map's cells or a cover, with its bounds for a quick skip
type maskShape struct {
	x0, y0, x1, y1 float64
	m              *maskMap // a map's fog
	circle         bool     // a cover: rect (or square) or circle
}

func (s *maskShape) hit(bx, by float64) bool {
	if bx < s.x0 || by < s.y0 || bx >= s.x1 || by >= s.y1 {
		return false
	}
	if m := s.m; m != nil { // as board_fog.js under(): the point in a fogged cell of this map
		lx, ly := (bx-m.X)/m.Scale, (by-m.Y)/m.Scale
		// the whole last cell, as the boards draw it (web/board.js drawFog: g.w × g.c px wide), even where it reaches
		// past the map's edge over a lower map (review of #398; under() stops at the edge, so masking more is the safe side)
		if lx < 0 || ly < 0 || lx >= float64(m.g.w*m.g.c) || ly >= float64(m.g.h*m.g.c) {
			return false
		}
		cx, cy := min(m.g.w-1, int(lx)/m.g.c), min(m.g.h-1, int(ly)/m.g.c)
		return m.bits[cy*m.g.w+cx] == 1
	}
	if s.circle {
		r := (s.x1 - s.x0) / 2
		dx, dy := bx-(s.x0+r), by-(s.y0+r)
		return dx*dx+dy*dy <= r*r
	}
	return true
}

func (p *maskPlan) shapes() []maskShape {
	var out []maskShape
	for _, m := range p.fogged {
		out = append(out, maskShape{x0: m.X, y0: m.Y, x1: m.X + float64(m.g.w*m.g.c)*m.Scale, y1: m.Y + float64(m.g.h*m.g.c)*m.Scale, m: m})
	}
	sq := p.grid.Sq
	for _, c := range p.covers { // as web/board.js paintCover: top-left at the grid's origin plus x, y squares
		x0, y0 := p.grid.Ox+c.X*sq, p.grid.Oy+c.Y*sq
		out = append(out, maskShape{x0: x0, y0: y0, x1: x0 + c.W*sq, y1: y0 + c.H*sq, circle: c.Sh == "circle"})
	}
	return out
}

// maskPicture paints black every pixel of img (the stored picture of p.target, at its own size) that lies under fog
// or a cover. img is changed in place: a *image.YCbCr (what Go's JPEG decoder gives for the stored maps) without a copy,
// anything else through one NRGBA copy. → the picture to encode.
func maskPicture(img image.Image, p *maskPlan) image.Image {
	t, b := p.target, img.Bounds()
	if t.W < 1 || b.Dx() < 1 {
		return img
	}
	f := float64(t.W) / float64(b.Dx()) // a pixel of this file in the map's own pixels (the small copy: ~2)
	all := p.shapes()
	if len(all) == 0 {
		return img
	}
	yc, isYC := img.(*image.YCbCr)
	var rgba *image.NRGBA
	if !isYC {
		rgba = image.NewNRGBA(b)
		draw.Draw(rgba, b, img, b.Min, draw.Src)
	}
	row := make([]*maskShape, 0, len(all))
	for py := 0; py < b.Dy(); py++ {
		by := t.Y + (float64(py)+0.5)*f*t.Scale // the pixel's middle on the board
		row = row[:0]
		for i := range all {
			if by >= all[i].y0 && by < all[i].y1 {
				row = append(row, &all[i])
			}
		}
		if len(row) == 0 {
			continue
		}
		for px := 0; px < b.Dx(); px++ {
			bx := t.X + (float64(px)+0.5)*f*t.Scale
			hit := false
			for _, s := range row {
				if s.hit(bx, by) {
					hit = true
					break
				}
			}
			if !hit {
				continue
			}
			x, y := b.Min.X+px, b.Min.Y+py
			if isYC {
				yc.Y[yc.YOffset(x, y)] = 0
				o := yc.COffset(x, y) // the colour sample this pixel shares with its neighbours: neutral, so no hue survives
				yc.Cb[o], yc.Cr[o] = 128, 128
			} else {
				i := rgba.PixOffset(x, y)
				rgba.Pix[i], rgba.Pix[i+1], rgba.Pix[i+2], rgba.Pix[i+3] = 0, 0, 0, 255
			}
		}
	}
	if isYC {
		return yc
	}
	return rgba
}

// buildMasked: the stored JPEG src → the masked JPEG
func buildMasked(src []byte, p *maskPlan) ([]byte, error) {
	img, err := jpeg.Decode(bytes.NewReader(src))
	if err != nil {
		return nil, err
	}
	out := maskPicture(img, p)
	img = nil
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, out, &jpeg.Options{Quality: mapQuality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ── The cache: an LRU in memory, one build per key at a time ───────────────────────────────────

type maskEntry struct {
	key string
	b   []byte
}

var maskCache = struct {
	sync.Mutex
	ll       *list.List
	byKey    map[string]*list.Element
	bytes    int
	building map[string]chan struct{}
}{ll: list.New(), byKey: map[string]*list.Element{}, building: map[string]chan struct{}{}}

func maskGet(key string) []byte {
	maskCache.Lock()
	defer maskCache.Unlock()
	if el, ok := maskCache.byKey[key]; ok {
		maskCache.ll.MoveToFront(el)
		return el.Value.(*maskEntry).b
	}
	return nil
}

func maskPut(key string, b []byte) {
	maskCache.Lock()
	defer maskCache.Unlock()
	if _, ok := maskCache.byKey[key]; ok || len(b) > maskCacheBytes {
		return
	}
	maskCache.byKey[key] = maskCache.ll.PushFront(&maskEntry{key, b})
	maskCache.bytes += len(b)
	for maskCache.bytes > maskCacheBytes {
		el := maskCache.ll.Back()
		e := el.Value.(*maskEntry)
		maskCache.ll.Remove(el)
		delete(maskCache.byKey, e.key)
		maskCache.bytes -= len(e.b)
	}
}

var errMaskBusy = errors.New("busy")

// Builds per board: at most maskBuildsPerMin a minute (a bucket refilled evenly), so a player moving covers back and
// forth can't keep the one picture slot busy for everyone (review of #398). Past it: 503 with Retry-After, never an
// older copy. 30 a minute covers 5 of the 12 maps × 2 sizes changing every 20 s, and a reveal every 2 s on one map.
const maskBuildsPerMin = 30

var maskBudget = struct {
	sync.Mutex
	m map[string]*bucket
}{m: map[string]*bucket{}}

func maskMayBuild(board string, now time.Time) bool {
	maskBudget.Lock()
	defer maskBudget.Unlock()
	b, ok := maskBudget.m[board]
	if !ok {
		if len(maskBudget.m) > 5000 { // a bound on boards remembered: a forgotten one starts full again
			maskBudget.m = map[string]*bucket{}
		}
		b = &bucket{n: maskBuildsPerMin, last: now}
		maskBudget.m[board] = b
	}
	return b.take(now, maskBuildsPerMin, maskBuildsPerMin/60.0)
}

// maskedFor: the masked copy for p, from the cache or built now (read: the stored file's bytes). A second request for
// a key being built waits for that build.
func maskedFor(ctx context.Context, p *maskPlan, board string, read func() ([]byte, error)) ([]byte, string, error) {
	key := p.key()
	for {
		if b := maskGet(key); b != nil {
			return b, key, nil
		}
		maskCache.Lock()
		if ch, ok := maskCache.building[key]; ok {
			maskCache.Unlock()
			select {
			case <-ch:
				continue // built (or failed: then this request tries itself)
			case <-ctx.Done():
				return nil, key, errMaskBusy
			}
		}
		if board != "" && !maskMayBuild(board, time.Now()) {
			maskCache.Unlock()
			return nil, key, errMaskBusy
		}
		ch := make(chan struct{})
		maskCache.building[key] = ch
		maskCache.Unlock()
		b, err := func() ([]byte, error) {
			defer func() {
				maskCache.Lock()
				delete(maskCache.building, key)
				maskCache.Unlock()
				close(ch)
			}()
			select { // the one picture slot the whole server shares (server/portrait.go), before the file is read: a build
			// waiting for it holds no picture in memory (review of #398)
			case portraitSlot <- struct{}{}:
			case <-ctx.Done():
				return nil, errMaskBusy
			}
			defer func() { <-portraitSlot }() // freed even if the decoder panics
			src, err := read()
			if err != nil {
				return nil, err
			}
			out, err := buildMasked(src, p)
			if err == nil {
				maskPut(key, out)
			}
			return out, err
		}()
		return b, key, err
	}
}

// ── The routes ───────────────────────────────────────────────────────────────────────────────

// mapImg: GET /api/board/mapimg/{table}/{map}?s=small&token=…
func mapImg(e *core.RequestEvent) error {
	nope := apis.NewNotFoundError("That map isn't there.", nil)
	table, id := e.Request.PathValue("table"), e.Request.PathValue("map")
	if !tableID.MatchString(table) || !tableID.MatchString(id) {
		return nope
	}
	if tok := e.Request.URL.Query().Get("token"); tok != "" { // an <img> can't send a header: the file token, as for PocketBase's own files
		if who, err := e.App.FindAuthRecordByToken(tok, core.TokenTypeFile); err == nil {
			e.Auth = who
		}
	}
	w, err := liveAccess(e, table) // whoever may read the board (its view rule); isDm: the DM or co-DM
	if err != nil {
		return nope
	}
	m, err := e.App.FindRecordById("board_maps", id)
	if err != nil || m.GetString("board") != w.board.Id {
		return nope
	}
	info, err := e.RequestInfo()
	if err != nil {
		return nope
	}
	if ok, _ := e.App.CanAccessRecord(m, info, m.Collection().ViewRule); !ok { // a hidden map: the DM-like only
		return nope
	}
	small := e.Request.URL.Query().Get("s") == "small"
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return err
	}
	defer fsys.Close()
	if w.isDm {
		name := m.GetString("file")
		if small && m.GetString("small") != "" {
			name = m.GetString("small")
		}
		if unchanged(e, `"dm-`+name+`"`) { // a stored file never changes: a new upload has a new name
			return nil
		}
		return fsys.Serve(e.Response, e.Request, m.BaseFilesPath()+"/"+name, name)
	}
	p, err := readMaskPlan(e.App, w.board, id, small)
	if err != nil {
		return nope
	}
	return serveMask(e, p, w.board.Id, func() ([]byte, error) {
		r, err := fsys.GetReader(m.BaseFilesPath() + "/" + p.file)
		if err != nil {
			return nil, err
		}
		defer r.Close()
		return io.ReadAll(io.LimitReader(r, mapMaxBytes))
	})
}

// unchanged sets the headers of a map picture (private, always asked again, its tag) and answers 304 when the page
// already holds this very one. Called only after the access checks.
func unchanged(e *core.RequestEvent, tag string) bool {
	h := e.Response.Header()
	h.Set("Cache-Control", "private, no-cache")
	h.Set("ETag", tag)
	if e.Request.Header.Get("If-None-Match") != tag {
		return false
	}
	e.Response.WriteHeader(http.StatusNotModified)
	return true
}

// serveMask: the masked copy for p as a JPEG with its ETag. A request whose If-None-Match already holds this plan's key
// gets 304 before anything is read or built: the key is the plan's hash, so it's known without the picture (Ponytail
// #524: a 304 used to cost a full build whenever the 24 MB cache had dropped that copy).
func serveMask(e *core.RequestEvent, p *maskPlan, board string, read func() ([]byte, error)) error {
	tag := `"` + p.key() + `"`
	h := e.Response.Header()
	if unchanged(e, tag) {
		return nil
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), maskWait)
	defer cancel()
	out, _, err := maskedFor(ctx, p, board, read)
	if errors.Is(err, errMaskBusy) {
		h.Del("ETag")
		e.Response.Header().Set("Retry-After", "2")
		return e.Error(http.StatusServiceUnavailable, "The map is being prepared. Try again in a moment.", nil)
	}
	if err != nil {
		h.Del("ETag")
		e.App.Logger().Warn("board map mask", "map", p.target.ID, "error", err.Error())
		return apis.NewNotFoundError("That map isn't there.", nil)
	}
	h.Set("Content-Type", "image/jpeg")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Length", strconv.Itoa(len(out)))
	e.Response.WriteHeader(http.StatusOK)
	if e.Request.Method != http.MethodHead {
		_, _ = e.Response.Write(out)
	}
	return nil
}

// boardMapsFileGate: PocketBase's own file route for board_maps serves only the DM-like (the DM and co-DM). Everyone
// else reads a map through mapImg, which masks it. Same 404 as a file that isn't there. On purpose a superuser token
// gets the 404 too (the dashboard's preview of a map): a table's map is its DM's, and nobody else's eyes need it.
func boardMapsFileGate(e *core.FileDownloadRequestEvent) error {
	who, _ := e.App.FindAuthRecordByToken(e.Request.URL.Query().Get("token"), core.TokenTypeFile)
	if who == nil || who.Collection().Name != "users" {
		return apis.NewNotFoundError("", nil)
	}
	b, err := e.App.FindRecordById("boards", e.Record.GetString("board"))
	if err != nil {
		return apis.NewNotFoundError("", nil)
	}
	t, err := e.App.FindRecordById("tables", b.GetString("table"))
	if err != nil || !dmLike(e.App, t, who.Id) {
		return apis.NewNotFoundError("", nil)
	}
	return e.Next()
}

func boardMapMaskRoutes(r *router.Router[*core.RequestEvent]) {
	r.GET("/api/board/mapimg/{table}/{map}", mapImg)
}
