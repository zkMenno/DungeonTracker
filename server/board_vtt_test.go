// Universal VTT map files (#482; server/board_vtt.go). Why: a DM's Dungeondraft or Dungeon Alchemist export is the
// fastest way to a map with walls and doors, and what the server stores from it is what every board draws and the fog
// of war's sight uses, so the walls must land on the right pixels of the stored picture, the caps must hold, and a file
// that isn't one must be refused with a clear message, never half stored. Fixtures: testdata/vtt (README there).
// Run: cd server && go test -run Vtt .
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"
)

// the data part as the page sends it: the file without its picture
func vttData(t *testing.T, name string) []byte {
	t.Helper()
	raw, err := os.ReadFile("testdata/vtt/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	delete(m, "image")
	b, _ := json.Marshal(m)
	return b
}

func segs(o *vttOut, k string) [][]int {
	var out [][]int
	for _, w := range o.Walls {
		if w["k"] == k {
			out = append(out, w["a"].([]int))
		}
	}
	return out
}

func has(list [][]int, a []int) bool {
	for _, x := range list {
		if fmt.Sprint(x) == fmt.Sprint(a) {
			return true
		}
	}
	return false
}

func TestVttFormats(t *testing.T) {
	for _, c := range []struct {
		file          string
		walls, lights int
		door          string
	}{{"room.dd2vtt", 10, 2, "c"}, {"room.uvtt", 10, 2, "o"}, {"room.df2vtt", 6, 0, "c"}} {
		o, err := parseVtt(vttData(t, c.file), 500, 400)
		if err != nil {
			t.Fatalf("%s: %v", c.file, err)
		}
		if o.Sq != 50 {
			t.Errorf("%s: a square is %v px, want 50 (pixels_per_grid)", c.file, o.Sq)
		}
		if n := len(segs(o, "w")); n != c.walls || o.Doors != 1 || o.Kept != c.walls+1 || o.Of != c.walls+1 {
			t.Errorf("%s: %d walls, %d doors, kept %d of %d; want %d and 1", c.file, n, o.Doors, o.Kept, o.Of, c.walls)
		}
		// the dividing wall from square 5,0 to 5,3, in picture pixels; the door from 5,3 to 5,4 (map origin taken off)
		if !has(segs(o, "w"), []int{250, 0, 250, 150}) || !has(segs(o, "d"), []int{250, 150, 250, 200}) {
			t.Errorf("%s: walls not on the picture's pixels: %v", c.file, o.Walls)
		}
		for _, w := range o.Walls {
			if w["k"] == "d" && w["s"] != c.door {
				t.Errorf("%s: the door is %v, want %s (closed: false = open)", c.file, w["s"], c.door)
			}
		}
		if len(o.Lights) != c.lights {
			t.Errorf("%s: %d lights, want %d", c.file, len(o.Lights), c.lights)
		}
		if c.lights > 0 {
			l := o.Lights[0]
			if l["x"] != 100 || l["y"] != 100 || l["d"] != 6.0 || l["b"] != 3.0 {
				t.Errorf("%s: a light of range 4 squares at 2,2: %v, want 100,100, 6 m dim, 3 m bright", c.file, l)
			}
		}
	}
}

// the page shrank the picture: the walls shrink with it
func TestVttScaled(t *testing.T) {
	o, err := parseVtt(vttData(t, "room.dd2vtt"), 250, 200)
	if err != nil {
		t.Fatal(err)
	}
	if o.Sq != 25 || !has(segs(o, "w"), []int{125, 0, 125, 75}) {
		t.Errorf("half-size picture: square %v, walls %v", o.Sq, segs(o, "w"))
	}
}

// what the server stores is what pb_hooks/board_walls.js accepts: ids of 4 to 8 letters or digits, whole pixels on the picture
func TestVttStoredShape(t *testing.T) {
	o, _ := parseVtt(vttData(t, "many.dd2vtt"), 500, 400)
	seen := map[string]bool{}
	for _, w := range append(append([]map[string]any{}, o.Walls...), o.Lights...) {
		id := w["i"].(string)
		if len(id) < 4 || len(id) > 8 || strings.Trim(id, "abcdefghijklmnopqrstuvwxyz0123456789") != "" || seen[id] {
			t.Errorf("bad or double id %q", id)
		}
		seen[id] = true
	}
}

func TestVttCaps(t *testing.T) {
	o, err := parseVtt(vttData(t, "many.dd2vtt"), 500, 400)
	if err != nil {
		t.Fatal(err)
	}
	if o.Kept != 400 || o.Of != 606 || o.Doors != 1 {
		t.Errorf("605 walls (the pillar too) and a door: kept %d of %d (%d doors), want 400 of 606 with the door", o.Kept, o.Of, o.Doors)
	}
	if !has(segs(o, "w"), []int{0, 0, 500, 400}) {
		t.Error("the longest wall wasn't kept")
	}
	if len(o.Lights) != 40 || o.LOf != 50 {
		t.Errorf("50 lights: kept %d of %d, want 40", len(o.Lights), o.LOf)
	}
	// too many points: refused as too big, nothing kept
	var m map[string]any
	_ = json.Unmarshal(vttData(t, "room.dd2vtt"), &m)
	long := make([]map[string]float64, vttMaxPoints+1)
	for i := range long {
		long[i] = map[string]float64{"x": float64(i%10) + .1, "y": 1}
	}
	m["line_of_sight"] = []any{long}
	b, _ := json.Marshal(m)
	if len(b) <= vttMaxBytes {
		if _, err := parseVtt(b, 500, 400); !errors.Is(err, errVttBig) {
			t.Errorf("50,001 points: %v, want errVttBig", err)
		}
	}
	// counted before decoding (review, 28 Nov: 2 MB of empty lists took 140 MB to decode)
	empty := append(append([]byte(`{"line_of_sight":[`), bytes.Repeat([]byte("[],"), 600000)...), []byte("[]]}")...)
	if _, err := parseVtt(empty, 500, 400); !errors.Is(err, errVttBig) || vttShapeOK(empty) {
		t.Errorf("600,000 empty lines: %v, want refused before decoding", err)
	}
	for _, flood := range []string{`{"line_of_sight":[[` + strings.Repeat("0,", 600000) + `0]]}`, `{"portals":[` + strings.Repeat("null,", 300000) + `null]}`} {
		if vttShapeOK([]byte(flood)) {
			t.Errorf("a list of 2 MB of bare numbers or nulls: allowed before decoding")
		}
	}
	if vttShapeOK([]byte(strings.Repeat("[", 9) + strings.Repeat("]", 9))) {
		t.Error("nine levels deep: allowed")
	}
	if !vttShapeOK(vttData(t, "room.uvtt")) || !vttShapeOK([]byte(`{"a":"[[[[[[[[[[\"{"}`)) {
		t.Error("a real file, or brackets inside text, refused")
	}
	if _, err := parseVtt(bytes.Repeat([]byte(" "), vttMaxBytes+1), 500, 400); !errors.Is(err, errVttBad) {
		t.Errorf("over 2 MB of data: %v, want refused", err)
	}
}

func TestVttBadFiles(t *testing.T) {
	good := vttData(t, "room.dd2vtt")
	edit := func(f func(m map[string]any)) []byte {
		var m map[string]any
		_ = json.Unmarshal(good, &m)
		f(m)
		b, _ := json.Marshal(m)
		return b
	}
	res := func(m map[string]any) map[string]any { return m["resolution"].(map[string]any) }
	for name, src := range map[string][]byte{
		"not JSON":                   []byte("PNG\x89 not a map"),
		"an empty file":              {},
		"a list":                     []byte("[1,2,3]"),
		"no pixels_per_grid":         edit(func(m map[string]any) { delete(res(m), "pixels_per_grid") }),
		"a grid of 2 px":             edit(func(m map[string]any) { res(m)["pixels_per_grid"] = 2 }),
		"no map size":                edit(func(m map[string]any) { delete(res(m), "map_size") }),
		"a picture of another shape": edit(func(m map[string]any) { res(m)["map_size"] = map[string]any{"x": 10, "y": 20} }),
		"a wall point as text": edit(func(m map[string]any) {
			m["line_of_sight"] = []any{[]any{map[string]any{"x": "a", "y": 1}, map[string]any{"x": 2, "y": 2}}}
		}),
		"a wall point missing y": edit(func(m map[string]any) {
			m["line_of_sight"] = []any{[]any{map[string]any{"x": 1}, map[string]any{"x": 2, "y": 2}}}
		}),
	} {
		if _, err := parseVtt(src, 500, 400); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

// the upload's parts: the data before the picture; an upload without it is an ordinary map
func TestVttUploadParts(t *testing.T) {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	f, _ := mw.CreateFormField("vtt")
	_, _ = f.Write(vttData(t, "room.dd2vtt"))
	p, _ := mw.CreateFormFile("file", "map.webp")
	_, _ = p.Write([]byte("picture"))
	mw.Close()
	r := httptest.NewRequest("POST", "/api/board/map/x", &body)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	vtt, file, name, err := readMapUploadVtt(r, nil)
	if err != nil || string(file) != "picture" || len(vtt) == 0 || name != "" {
		t.Fatalf("parts: %v %q %d %q", err, file, len(vtt), name)
	}
	body.Reset()
	mw = multipart.NewWriter(&body)
	f, _ = mw.CreateFormField("vtt")
	_, _ = f.Write(bytes.Repeat([]byte("x"), vttMaxBytes+1))
	mw.Close()
	r = httptest.NewRequest("POST", "/api/board/map/x", &body)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	if _, _, _, err := readMapUploadVtt(r, nil); !errors.Is(err, errVttBig) {
		t.Errorf("a 2 MB data part: %v, want errVttBig", err)
	}
}

// the map's name (#1039): with and without map data, cleaned, cut at 60 characters, "" when there's none; a name after
// the picture isn't read (the reader stops at "file")
func TestMapUploadName(t *testing.T) {
	type part struct{ k, v string }
	for what, c := range map[string]struct {
		parts []part
		want  string
	}{
		"a name":                  {[]part{{"name", "Abandoned mine"}, {"file", "picture"}}, "Abandoned mine"},
		"a name and vtt":          {[]part{{"vtt", "{}"}, {"name", "Abandoned mine"}, {"file", "picture"}}, "Abandoned mine"},
		"a name before vtt":       {[]part{{"name", "Abandoned mine"}, {"vtt", "{}"}, {"file", "picture"}}, "Abandoned mine"},
		"none":                    {[]part{{"file", "picture"}}, ""},
		"only spaces":             {[]part{{"name", " \t\u00a0 "}, {"file", "picture"}}, ""},
		"markup and line breaks":  {[]part{{"name", " <b>a</b>\r\n b\x00c "}, {"file", "picture"}}, "‹b>a‹/b> b c"},
		"oversized":               {[]part{{"name", strings.Repeat("x", 1<<20)}, {"file", "picture"}}, strings.Repeat("x", 60)},
		"oversized, cut in emoji": {[]part{{"name", "Ab" + strings.Repeat(" ", 200) + strings.Repeat("🐉", 30)}, {"file", "picture"}}, "Ab " + strings.Repeat("🐉", 9)},
		"after the picture":       {[]part{{"file", "picture"}, {"name", "Late"}}, ""},
	} {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		hasVtt := false
		for _, p := range c.parts {
			f, _ := mw.CreateFormField(p.k)
			_, _ = f.Write([]byte(p.v))
			hasVtt = hasVtt || p.k == "vtt"
		}
		mw.Close()
		r := httptest.NewRequest("POST", "/api/board/map/x", &body)
		r.Header.Set("Content-Type", mw.FormDataContentType())
		vtt, file, name, err := readMapUploadVtt(r, nil)
		if err != nil || string(file) != "picture" || name != c.want || (vtt != nil) != hasVtt {
			t.Errorf("%s: name %q (want %q), file %q, vtt %v, %v", what, name, c.want, file, vtt != nil, err)
		}
	}
}

// a light off the picture is left out, not pulled to its edge (#482 review nit, 29 Nov): the room is 10 × 8 squares
func TestVttLightsOffPicture(t *testing.T) {
	var m map[string]any
	if err := json.Unmarshal(vttData(t, "room.dd2vtt"), &m); err != nil {
		t.Fatal(err)
	}
	at := func(x, y float64) map[string]any {
		return map[string]any{"position": map[string]any{"x": x, "y": y}, "range": 4}
	}
	m["lights"] = []any{at(2, 2), at(-3, 2), at(2, 11), at(10, 8), at(14, -1)}
	b, _ := json.Marshal(m)
	o, err := parseVtt(b, 500, 400)
	if err != nil {
		t.Fatal(err)
	}
	if len(o.Lights) != 2 || o.LOf != 5 || o.Lights[1]["x"] != 500 || o.Lights[1]["y"] != 400 {
		t.Errorf("lights at 2,2, off the picture three times and on its far corner: kept %v of %d, want the first and the corner", o.Lights, o.LOf)
	}
}

// A wall partly off the picture is cut at its edge and keeps its direction; one wholly off it is dropped (#776: each
// end used to be pulled to the edge on its own, which bent a slanted wall and stacked an outside one on the edge)
func TestVttWallsOffPicture(t *testing.T) {
	var m map[string]any
	if err := json.Unmarshal(vttData(t, "room.dd2vtt"), &m); err != nil {
		t.Fatal(err)
	}
	pt := func(x, y float64) map[string]any { return map[string]any{"x": x, "y": y} }
	m["line_of_sight"] = []any{[]any{pt(8, 2), pt(12, 6)}, []any{pt(11, 1), pt(13, 3)}} // 50 px a square, 500 × 400
	m["objects_line_of_sight"] = []any{}
	m["portals"] = []any{map[string]any{"bounds": []any{pt(-1, 4), pt(1, 4)}, "closed": true}}
	b, _ := json.Marshal(m)
	o, err := parseVtt(b, 500, 400)
	if err != nil {
		t.Fatal(err)
	}
	w, d := segs(o, "w"), segs(o, "d")
	if len(w) != 1 || !has(w, []int{400, 100, 500, 200}) {
		t.Errorf("the slanted wall from (8,2) out to (12,6): want it cut at the right edge, (400,100)–(500,200), and the one wholly outside dropped; got %v", w)
	}
	if len(d) != 1 || !has(d, []int{0, 200, 50, 200}) {
		t.Errorf("the door from (-1,4) to (1,4): want it cut at the left edge, (0,200)–(50,200); got %v", d)
	}
}

// a wall point far beyond any picture (1e308) is a broken file, not a wall to clip (#776 attack: the sums overflowed)
func TestVttWallHuge(t *testing.T) {
	var m map[string]any
	if err := json.Unmarshal(vttData(t, "room.dd2vtt"), &m); err != nil {
		t.Fatal(err)
	}
	m["line_of_sight"] = []any{[]any{map[string]any{"x": 1, "y": 1}, map[string]any{"x": 1e308, "y": 1}}}
	b, _ := json.Marshal(m)
	if _, err := parseVtt(b, 500, 400); err != errVttBad {
		t.Errorf("a wall to x = 1e308: want errVttBad, got %v", err)
	}
}

// A painted map is named, not sent (31 Dec): the id must find that map's file and nothing else on the server's disk.
func TestLibMapById(t *testing.T) {
	lib := fstest.MapFS{"art/maps/mine.webp": {Data: []byte("mine")}, "art/maps/thumbs/mine.webp": {Data: []byte("t")}, "secret.webp": {Data: []byte("s")}, "art/maps/index.json": {Data: []byte("{}")}}
	read := func(id string) ([]byte, string, error) {
		var body bytes.Buffer
		w := multipart.NewWriter(&body)
		w.WriteField("name", "Abandoned mine")
		w.WriteField("lib", id)
		w.Close()
		r := httptest.NewRequest("POST", "/api/board/map/x", &body)
		r.Header.Set("Content-Type", w.FormDataContentType())
		_, file, name, err := readMapUploadVtt(r, lib)
		return file, name, err
	}
	if b, name, err := read("mine"); err != nil || string(b) != "mine" || name != "Abandoned mine" {
		t.Fatalf("mine: %q %q %v", b, name, err)
	}
	for _, id := range []string{"", "nope", "../../secret", "thumbs/mine", "mine.webp", "Mine", "mine\n", "mine%00", "-mine", strings.Repeat("a", 61), strings.Repeat("a", 5000)} {
		if b, _, err := read(id); !errors.Is(err, errNoUpload) || b != nil {
			t.Fatalf("%.70q: %q %v", id, b, err)
		}
	}
}
