// Pins server/board_mapmask.go (#398): the masked copy players get has no pixel under fog or a cover that isn't
// black (checked against the mask, cell by cell and point by point), keeps the rest, counts the fog of a shown map lying
// over it and not a hidden one's, and stays inside staging's memory with the largest stored map (4096 px). The route's
// who-gets-what is tools/test/web/e2e-fogmask.js on a server.
package main

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// a bright, busy map picture (no pixel near black), w × h
func brightMap(w, h int) []byte {
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			im.Set(x, y, color.NRGBA{uint8(150 + (x*7)%100), uint8(140 + (y*5)%100), uint8(160 + ((x+y)*3)%90), 255})
		}
	}
	var b bytes.Buffer
	_ = jpeg.Encode(&b, im, &jpeg.Options{Quality: mapQuality})
	return b.Bytes()
}

// fogEncode: board_fog.js encode()
func fogEncode(bits []byte) string {
	var runs []string
	on, k := byte(0), 0
	for _, b := range bits {
		if b == on {
			k++
		} else {
			runs = append(runs, strconv.FormatInt(int64(k), 36))
			on, k = b, 1
		}
	}
	runs = append(runs, strconv.FormatInt(int64(k), 36))
	return strings.Join(runs, ".")
}

func luma(img image.Image, x, y int) float64 {
	r, g, b, _ := img.At(x, y).RGBA()
	return (0.299*float64(r) + 0.587*float64(g) + 0.114*float64(b)) / 257
}

func decodeJPEG(t *testing.T, b []byte) image.Image {
	t.Helper()
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	return img
}

// a plan for one 1024 × 768 map at (200, 100), scale 1, with a checkerboard of fogged cells in its top half
func testPlan(t *testing.T) (*maskPlan, []byte) {
	m := &maskMap{ID: "map000000000001", W: 1024, H: 768, X: 200, Y: 100, Scale: 1, File: "a.jpg"}
	m.g = fogCells(m.W, m.H) // 8 px cells, 128 × 96
	bits := make([]byte, m.g.w*m.g.h)
	for cy := 0; cy < m.g.h/2; cy++ {
		for cx := 0; cx < m.g.w; cx++ {
			if (cx/4+cy/4)%2 == 0 {
				bits[cy*m.g.w+cx] = 1
			}
		}
	}
	m.fog = fogEncode(bits)
	if m.bits = fogDecode(m.fog, len(bits)); m.bits == nil {
		t.Fatal("fog round trip")
	}
	return &maskPlan{target: m, fogged: []*maskMap{m}, grid: maskGrid{Sq: 100, Ox: 50, Oy: 50}, file: "a.jpg"}, brightMap(m.W, m.H)
}

func TestMaskFogCells(t *testing.T) {
	p, src := testPlan(t)
	out, err := buildMasked(src, p)
	if err != nil {
		t.Fatal(err)
	}
	img, m := decodeJPEG(t, out), p.target
	bad, kept, inner := 0, 0, 0
	for y := 0; y < m.H; y++ {
		for x := 0; x < m.W; x++ {
			cx, cy := x/m.g.c, y/m.g.c
			fogged := m.bits[cy*m.g.w+cx] == 1
			l := luma(img, x, y)
			if fogged && l > 24 { // black plus JPEG noise at most
				bad++
			}
			// a clear pixel at least 2 px from any fogged cell keeps its light (the colour sample is shared by 2 × 2)
			if !fogged && x%m.g.c >= 2 && x%m.g.c < m.g.c-2 && y%m.g.c >= 2 && y%m.g.c < m.g.c-2 {
				inner++
				if l > 120 {
					kept++
				}
			}
		}
	}
	if bad > 0 {
		t.Fatalf("%d pixels under fog show more than black", bad)
	}
	if inner == 0 || kept != inner {
		t.Fatalf("the clear part was painted over too: %d of %d bright", kept, inner)
	}
}

func TestMaskCoversAndOtherMaps(t *testing.T) {
	p, src := testPlan(t)
	p.fogged = nil
	// a circle cover of 2 squares at square (3, 6) and a rect of 1 × 0.5 at (8, 6): board px via the grid (ox, oy 50)
	p.covers = []maskCover{{Sh: "circle", X: 3, Y: 6, W: 2, H: 2}, {Sh: "rect", X: 8, Y: 6, W: 1, H: 0.5}}
	// a second, shown map lying over the right part, fully fogged (its fog counts on this map's picture)
	o := &maskMap{ID: "map000000000002", W: 256, H: 256, X: 1000, Y: 150, Scale: 0.5}
	o.g = fogCells(o.W, o.H)
	o.bits = bytes.Repeat([]byte{1}, o.g.w*o.g.h)
	o.fog = fogEncode(o.bits)
	p.fogged = []*maskMap{o}
	img := decodeJPEG(t, func() []byte {
		b, err := buildMasked(src, p)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}())
	toPx := func(bx, by float64) (int, int) { return int(bx - p.target.X), int(by - p.target.Y) }
	check := func(name string, bx, by float64, dark bool) {
		x, y := toPx(bx, by)
		if l := luma(img, x, y); (l < 30) != dark {
			t.Errorf("%s at board (%v, %v): luma %.0f, want dark=%v", name, bx, by, l, dark)
		}
	}
	// the circle: middle at (50 + 4 × 100, 50 + 7 × 100) = (450, 750), radius 100
	check("circle middle", 450, 750, true)
	check("circle edge inside", 450+95/math.Sqrt2, 750+95/math.Sqrt2, true)
	check("circle's box corner", 355, 655, false)
	check("rect", 900, 680, true)
	check("below the rect", 900, 720, false)
	check("other map's fog", 1050, 200, true)
	check("beside the other map", 990, 200, false)
	// a hidden map's fog doesn't count: readMaskPlan leaves it out of p.fogged (pinned through the route's e2e); and
	// with nothing to mask the picture comes back as it was
	p.fogged, p.covers = nil, nil
	if got := maskPicture(decodeJPEG(t, src), p); got.Bounds().Dx() != p.target.W {
		t.Fatal("unmasked size")
	}
}

func TestMaskSmallCopy(t *testing.T) {
	p, _ := testPlan(t)
	src := brightMap(512, 384) // the "small" file: half the map's size
	out, err := buildMasked(src, p)
	if err != nil {
		t.Fatal(err)
	}
	img, m := decodeJPEG(t, out), p.target
	for y := 0; y < 384; y++ {
		for x := 0; x < 512; x++ {
			cx, cy := (x*2)/m.g.c, (y*2)/m.g.c
			if m.bits[cy*m.g.w+cx] == 1 && luma(img, x, y) > 24 {
				t.Fatalf("small copy: pixel (%d, %d) under fog shows", x, y)
			}
		}
	}
}

func TestMaskKeyChanges(t *testing.T) {
	p, _ := testPlan(t)
	k0 := p.key()
	p.covers = []maskCover{{Sh: "rect", X: 1, Y: 1, W: 1, H: 1}}
	k1 := p.key()
	p.covers[0].X = 2
	k2 := p.key()
	p.file = "small.jpg"
	k3 := p.key()
	if k0 == k1 || k1 == k2 || k2 == k3 {
		t.Fatal("a change that shapes the mask must change its key")
	}
}

// The cache builds a key once however many ask at the same moment, and drops the oldest past its size.
func TestMaskCacheOnce(t *testing.T) {
	p, src := testPlan(t)
	p.target.ID = "mapcacheonce001"
	reads := 0
	read := func() ([]byte, error) { reads++; time.Sleep(50 * time.Millisecond); return src, nil }
	done := make(chan []byte, 4)
	for i := 0; i < 4; i++ {
		go func() { b, _, _ := maskedFor(context.Background(), p, "", read); done <- b }()
	}
	for i := 0; i < 4; i++ {
		if b := <-done; len(b) == 0 {
			t.Fatal("no copy")
		}
	}
	if reads != 1 {
		t.Fatalf("built %d times, want 1", reads)
	}
	for i := 0; i < maskCacheBytes>>20+16; i++ { // past the cache's size, whatever it is
		maskPut("filler"+strconv.Itoa(i), make([]byte, 1<<20))
	}
	maskCache.Lock()
	over := maskCache.bytes > maskCacheBytes
	maskCache.Unlock()
	if over || maskGet(p.key()) != nil {
		t.Fatal("the LRU kept more than its size, or never let the oldest go")
	}
	maskCacheEmpty() // the fillers would count in TestMaskMemory4096's heap
}

// maskCacheEmpty: drops every cached copy (a test's own, so the next test's heap and cache start clean)
func maskCacheEmpty() {
	maskCache.Lock()
	maskCache.ll.Init()
	clear(maskCache.byKey)
	maskCache.bytes = 0
	maskCache.Unlock()
}

// A player's "anything new?" with the current ETag gets 304 without a build, even when the cache has dropped that copy
// (#524); a stale ETag still gets the picture, built once.
func TestMask304NoBuild(t *testing.T) {
	p, src := testPlan(t)
	p.target.ID = "map304nobuild01"
	reads := 0
	read := func() ([]byte, error) { reads++; return src, nil }
	get := func(etag string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/board/mapimg/t/m", nil)
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		if err := serveMask(&core.RequestEvent{Event: router.Event{Response: rec, Request: req}}, p, "", read); err != nil {
			t.Fatal(err)
		}
		return rec
	}
	tag := `"` + p.key() + `"`
	if r := get(tag); r.Code != http.StatusNotModified || r.Header().Get("ETag") != tag || reads != 0 {
		t.Fatalf("matching If-None-Match: %d, ETag %q, built %d times; want 304, %s, 0", r.Code, r.Header().Get("ETag"), reads, tag)
	}
	if r := get(`"stale"`); r.Code != http.StatusOK || r.Header().Get("ETag") != tag || r.Body.Len() == 0 || reads != 1 {
		t.Fatalf("stale If-None-Match: %d, %d bytes, built %d times; want 200 with the picture, built once", r.Code, r.Body.Len(), reads)
	}
}

// Staging's container has 256 MB: a masked 4096 × 4096 build (the largest stored map: a bigger upload is shrunk to
// 4096 px, and an upload over 8 MP decoded is refused) must stay well inside it.
func TestMaskMemory4096(t *testing.T) {
	if testing.Short() {
		t.Skip("slow")
	}
	src := brightMap(4096, 4096)
	m := &maskMap{ID: "map000000004096", W: 4096, H: 4096, Scale: 1}
	m.g = fogCells(4096, 4096)
	m.bits = make([]byte, m.g.w*m.g.h)
	for i := range m.bits {
		m.bits[i] = byte(i % 2)
	}
	m.fog = fogEncode(m.bits)
	p := &maskPlan{target: m, fogged: []*maskMap{m}, grid: maskGrid{Sq: 100}, file: "x.jpg",
		covers: []maskCover{{Sh: "circle", X: 3, Y: 3, W: 10, H: 10}}}
	runtime.GC()
	var peak uint64
	stop := make(chan struct{})
	go func() {
		var ms runtime.MemStats
		for {
			select {
			case <-stop:
				return
			default:
			}
			runtime.ReadMemStats(&ms)
			if ms.HeapInuse > peak {
				peak = ms.HeapInuse
			}
			time.Sleep(2 * time.Millisecond)
		}
	}()
	t0 := time.Now()
	out, err := buildMasked(src, p)
	took := time.Since(t0)
	close(stop)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("4096 px: %v, peak heap %d MB, %d KB out", took.Round(time.Millisecond), peak>>20, len(out)>>10)
	if peak > 96<<20 { // the input picture and the test's own map are on the heap too
		t.Fatalf("peak heap %d MB", peak>>20)
	}
}

// Only what lies over a map shapes its copy: a cover or a fogged map elsewhere leaves its key alone (review of #398).
func TestMaskOverlapOnly(t *testing.T) {
	p, _ := testPlan(t) // the map spans board px 200–1224 × 100–868
	p.fogged = nil
	p.covers = []maskCover{{Sh: "rect", X: 50, Y: 50, W: 1, H: 1}} // at board px 5050: far away
	p.keepOverlapping()
	k0 := p.key()
	if len(p.covers) != 0 {
		t.Fatal("a far cover was kept")
	}
	p.covers = []maskCover{{Sh: "rect", X: 3, Y: 3, W: 1, H: 1}} // over the map
	p.keepOverlapping()
	if len(p.covers) != 1 || p.key() == k0 {
		t.Fatal("a cover over the map must count")
	}
}

// The per-board budget: past maskBuildsPerMin a minute, no more builds for that board (another board is unaffected).
func TestMaskBuildBudget(t *testing.T) {
	now := time.Now()
	n := 0
	for i := 0; i < maskBuildsPerMin+5; i++ {
		if maskMayBuild("budgetboard0001", now) {
			n++
		}
	}
	if n != maskBuildsPerMin || !maskMayBuild("budgetboard0002", now) || !maskMayBuild("budgetboard0001", now.Add(3*time.Second)) {
		t.Fatalf("budget: %d builds", n)
	}
}

// a busy map picture like a painted battlemap (texture over the gradient), w × h: its JPEG is about a stored map's size
func busyMap(w, h int) []byte {
	im := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			n := int(uint32(x*73856093^y*19349663) % 41) // texture: ±20 per pixel
			im.Set(x, y, color.NRGBA{uint8(150 + (x*7)%80 + n), uint8(140 + (y*5)%80 + n), uint8(160 + ((x+y)*3)%70 + n), 255})
		}
	}
	var b bytes.Buffer
	_ = jpeg.Encode(&b, im, &jpeg.Options{Quality: mapQuality})
	return b.Bytes()
}

// #698: a board holds 12 maps, each in two sizes (the 4096 px copy and the phone's 2048 px one). A reader loading all
// 12 twice must find every copy in the cache the second time (maskCacheBytes), so the second load builds nothing.
func TestMapMask12Maps(t *testing.T) {
	if testing.Short() {
		t.Skip("slow")
	}
	big, small := busyMap(mapBig, mapBig*2/3), busyMap(mapSmall, mapSmall*2/3)
	var plans []*maskPlan
	for i := 0; i < mapMax; i++ {
		for _, s := range []struct {
			file string
			w, h int
		}{{"big.jpg", mapBig, mapBig * 2 / 3}, {"small.jpg", mapSmall, mapSmall * 2 / 3}} {
			m := &maskMap{ID: "map12maps" + strconv.Itoa(100000+i), W: mapBig, H: mapBig * 2 / 3, X: float64(i * mapBig), Scale: 1, File: s.file}
			m.g = fogCells(m.W, m.H)
			m.bits = make([]byte, m.g.w*m.g.h)
			for c := range m.bits {
				m.bits[c] = byte(c / m.g.w % 2) // every other row of cells fogged
			}
			m.fog = fogEncode(m.bits)
			plans = append(plans, &maskPlan{target: m, fogged: []*maskMap{m}, grid: maskGrid{Sq: 100}, file: s.file})
		}
	}
	builds := 0
	load := func() int {
		n, total := builds, 0
		for _, p := range plans {
			src := big
			if p.file == "small.jpg" {
				src = small
			}
			b, _, err := maskedFor(context.Background(), p, "", func() ([]byte, error) { builds++; return src, nil })
			if err != nil {
				t.Fatal(err)
			}
			total += len(b)
		}
		t.Logf("%d maps × 2 sizes: %d MB of copies (pictures %d KB and %d KB), cache %d MB", mapMax, total>>20, len(big)>>10, len(small)>>10, maskCacheBytes>>20)
		return builds - n
	}
	if n := load(); n != 2*mapMax {
		t.Fatalf("first load built %d copies, want %d", n, 2*mapMax)
	}
	if n := load(); n != 0 {
		t.Fatalf("second load built %d copies, want 0: 12 maps × 2 sizes don't fit maskCacheBytes", n)
	}
	maskCacheEmpty()
}
