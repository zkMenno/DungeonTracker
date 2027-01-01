// Universal VTT map files on the map-mode board (#482; spec W1-5 in the project doc claude/board-best-spec.md; Menno,
// 28 Nov: people upload their big exports, and the map is processed down to an efficient picture). Dungeondraft's
// .dd2vtt, Arkenforge's .uvtt and DungeonFog's .df2vtt share one JSON format: the map picture in base64, its grid
// (resolution.pixels_per_grid, map_size in squares, map_origin), walls as polylines in squares (line_of_sight,
// objects_line_of_sight), doors (portals: two bounds, closed), and lights (position, range in squares).
//
// How it comes in: the board page (web/board-walls.js) opens the file itself, shrinks the picture to the map upload's
// limits (at most 4096 px a side, 8 megapixels; WebP, else JPEG) and sends it to the ordinary map upload, POST
// /api/board/map/{table} (board_maps.go), with the file's data minus its picture as a "vtt" part before the "file"
// part. So the upload keeps every check a map has (one decode at a time, the pixel and memory caps, the 200 MB a DM)
// and its body limit (mapBody); nothing else changes on the server or in AppInfra. Here the server reads that data:
//   - the walls in squares become segments in the stored picture's pixels (board_maps.walls, as pb_hooks/board_walls.js
//     stores them: ids, whole pixels on the picture, kind wall or door), doors closed unless closed is false;
//   - at most 400 segments: the doors first, then the longest walls (vttOut.Of says how many there were);
//   - lights: range in squares × 1.5 m as the dim radius (at most 60 m), half of it bright, at most 40; a light off
//     the picture is left out;
//   - the grid: one square in the stored picture's pixels (vttOut.Sq), so the page sets the board's grid or the map's
//     scale to match.
//
// A file that isn't one, or one with too much in it (vttMaxBytes, vttMaxPoints), is refused with a clear message.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"math"
	"mime/multipart"
	"net/http"
	"sort"
	"strconv"
)

const (
	vttMaxBytes  = 2 << 20 // the data part (the picture comes apart, in "file")
	vttMaxPoints = 50000   // wall points in all
	vttMaxWalls  = 400     // segments a map holds (pb_hooks/board_walls.js MAX_WALLS)
	vttMaxLights = 40      // lights a map holds (MAX_LIGHTS)
	vttMaxR      = 60.0    // metres
)

var errVttBad = errors.New("vtt: not a map file")

type vttXY struct {
	X *float64 `json:"x"`
	Y *float64 `json:"y"`
}

type vttFile struct {
	Format     *float64 `json:"format"`
	Resolution struct {
		MapOrigin     vttXY    `json:"map_origin"`
		MapSize       vttXY    `json:"map_size"`
		PixelsPerGrid *float64 `json:"pixels_per_grid"`
	} `json:"resolution"`
	LineOfSight        [][]vttXY `json:"line_of_sight"`
	ObjectsLineOfSight [][]vttXY `json:"objects_line_of_sight"`
	Portals            []struct {
		Bounds []vttXY `json:"bounds"`
		Closed *bool   `json:"closed"`
	} `json:"portals"`
	Lights []struct {
		Position vttXY    `json:"position"`
		Range    *float64 `json:"range"`
	} `json:"lights"`
}

// vttOut: what a map file gives the new map record and the page
type vttOut struct {
	Walls  []map[string]any `json:"-"`
	Lights []map[string]any `json:"-"`
	Sq     float64          `json:"sq"`     // one square in the stored picture's pixels
	Kept   int              `json:"walls"`  // segments kept
	Of     int              `json:"of"`     // segments in the file
	Doors  int              `json:"doors"`  // doors among those kept
	NLight int              `json:"lights"` // lights kept
	LOf    int              `json:"lightsOf"`
}

func finite(v *float64) (float64, bool) {
	if v == nil || math.IsNaN(*v) || math.IsInf(*v, 0) {
		return 0, false
	}
	return *v, true
}

// vttShapeOK: a cheap count before the data is decoded (independent review, 28 Nov: 2 MB of empty "[]" or "{}"
// took 104–140 MB to decode): at most 4 × vttMaxPoints objects, lists and list elements in all (a wall point is about
// three: its braces and two commas), and no deeper than 8 levels.
func vttShapeOK(src []byte) bool {
	n, depth, inStr, esc := 0, 0, false, false
	for _, c := range src {
		switch {
		case inStr:
			if esc {
				esc = false
			} else if c == '\\' {
				esc = true
			} else if c == '"' {
				inStr = false
			}
		case c == '"':
			inStr = true
		case c == ',': // every element of a list counts, not only objects (re-review: a list of 2 MB of numbers took 300 MB)
			n++
			if n > 4*vttMaxPoints {
				return false
			}
		case c == '{' || c == '[':
			n++
			depth++
			if n > 4*vttMaxPoints || depth > 8 {
				return false
			}
		case c == '}' || c == ']':
			depth--
		}
	}
	return true
}

// parseVtt reads the file's data (src, its picture left out) for a stored picture of w × h pixels.
func parseVtt(src []byte, w, h int) (*vttOut, error) {
	if len(src) == 0 || len(src) > vttMaxBytes || w < 1 || h < 1 {
		return nil, errVttBad
	}
	if !vttShapeOK(src) {
		return nil, errVttBig
	}
	var f vttFile
	if err := json.Unmarshal(src, &f); err != nil {
		return nil, errVttBad
	}
	ppg, ok1 := finite(f.Resolution.PixelsPerGrid)
	mw, ok2 := finite(f.Resolution.MapSize.X)
	mh, ok3 := finite(f.Resolution.MapSize.Y)
	ox, _ := finite(f.Resolution.MapOrigin.X)
	oy, _ := finite(f.Resolution.MapOrigin.Y)
	if !ok1 || !ok2 || !ok3 || ppg < 8 || ppg > 2048 || mw <= 0 || mh <= 0 || mw > 1000 || mh > 1000 || math.Abs(ox) > 1e5 || math.Abs(oy) > 1e5 {
		return nil, errVttBad
	}
	// the stored picture's pixels per square, across and down (the page shrank it evenly; allow rounding)
	kx, ky := float64(w)/mw, float64(h)/mh
	if math.Abs(kx-ky) > 0.03*math.Max(kx, ky) {
		return nil, errVttBad
	}
	out := &vttOut{Sq: math.Round((kx+ky)/2*1000) / 1000}
	px := func(p vttXY) (float64, float64, bool) {
		x, a := finite(p.X)
		y, b := finite(p.Y)
		if !a || !b {
			return 0, 0, false
		}
		return math.Round(math.Min(float64(w), math.Max(0, (x-ox)*kx))), math.Round(math.Min(float64(h), math.Max(0, (y-oy)*ky))), true
	}
	// a wall or door partly off the picture is cut at its edge, keeping its direction (#776: each end used to be pulled
	// to the edge on its own, which bent it); one wholly off the picture is dropped
	raw := func(p vttXY) (float64, float64, bool) {
		x, a := finite(p.X)
		y, b := finite(p.Y)
		x, y = (x-ox)*kx, (y-oy)*ky
		return x, y, a && b && math.Abs(x) < 1e9 && math.Abs(y) < 1e9 // a point a billion pixels out is a broken file, not a wall
	}
	clip := func(p, q vttXY) (x1, y1, x2, y2 float64, ok, in bool) {
		ax, ay, a := raw(p)
		bx, by, b := raw(q)
		if !a || !b {
			return 0, 0, 0, 0, false, false
		}
		t0, t1, dx, dy := 0.0, 1.0, bx-ax, by-ay
		for _, c := range [4][2]float64{{-dx, ax}, {dx, float64(w) - ax}, {-dy, ay}, {dy, float64(h) - ay}} { // Liang–Barsky
			if c[0] == 0 {
				if c[1] < 0 {
					return 0, 0, 0, 0, true, false
				}
				continue
			}
			r := c[1] / c[0]
			if c[0] < 0 {
				t0 = math.Max(t0, r)
			} else {
				t1 = math.Min(t1, r)
			}
		}
		if t0 > t1 {
			return 0, 0, 0, 0, true, false
		}
		cl := func(v, m float64) float64 { return math.Round(math.Min(m, math.Max(0, v))) }
		return cl(ax+t0*dx, float64(w)), cl(ay+t0*dy, float64(h)), cl(ax+t1*dx, float64(w)), cl(ay+t1*dy, float64(h)), true, true
	}
	onPic := func(p vttXY) bool { // whether a point lies on the picture (half a pixel of rounding either side)
		x, _ := finite(p.X)
		y, _ := finite(p.Y)
		x, y = (x-ox)*kx, (y-oy)*ky
		return x >= -0.5 && y >= -0.5 && x <= float64(w)+0.5 && y <= float64(h)+0.5
	}
	type seg struct {
		a       [4]float64
		door    bool
		open    bool
		length2 float64
	}
	var walls, doors []seg
	points := 0
	for _, list := range [][][]vttXY{f.LineOfSight, f.ObjectsLineOfSight} {
		for _, line := range list {
			points += len(line)
			if points > vttMaxPoints {
				return nil, errVttBig
			}
			for i := 1; i < len(line); i++ {
				x1, y1, x2, y2, ok, in := clip(line[i-1], line[i])
				if !ok {
					return nil, errVttBad
				}
				if !in || x1 == x2 && y1 == y2 {
					continue
				}
				walls = append(walls, seg{a: [4]float64{x1, y1, x2, y2}, length2: (x2-x1)*(x2-x1) + (y2-y1)*(y2-y1)})
			}
		}
	}
	if len(f.Portals) > vttMaxPoints {
		return nil, errVttBig
	}
	for _, p := range f.Portals {
		if len(p.Bounds) != 2 {
			continue
		}
		x1, y1, x2, y2, ok, in := clip(p.Bounds[0], p.Bounds[1])
		if !ok {
			return nil, errVttBad
		}
		if !in || x1 == x2 && y1 == y2 {
			continue
		}
		doors = append(doors, seg{a: [4]float64{x1, y1, x2, y2}, door: true, open: p.Closed != nil && !*p.Closed})
	}
	out.Of = len(walls) + len(doors)
	// the doors first, then the longest walls (spec: over 400, keep the 400 longest, and say so)
	sort.SliceStable(walls, func(i, j int) bool { return walls[i].length2 > walls[j].length2 })
	keep := append(doors, walls...)
	if len(keep) > vttMaxWalls {
		keep = keep[:vttMaxWalls]
	}
	for i, s := range keep {
		m := map[string]any{"i": "v" + pad36(i), "a": []int{int(s.a[0]), int(s.a[1]), int(s.a[2]), int(s.a[3])}, "k": "w"}
		if s.door {
			m["k"] = "d"
			m["s"] = "c"
			if s.open {
				m["s"] = "o"
			}
			out.Doors++
		}
		out.Walls = append(out.Walls, m)
	}
	out.Kept = len(out.Walls)
	out.LOf = len(f.Lights)
	for _, l := range f.Lights {
		if len(out.Lights) >= vttMaxLights {
			break
		}
		x, y, ok := px(l.Position)
		r, ok2 := finite(l.Range)
		if !ok || !ok2 || r <= 0 || !onPic(l.Position) { // a light off the picture is dropped, not pulled to its edge (#482 review nit)
			continue
		}
		d := math.Min(vttMaxR, math.Round(r*1.5*2)/2)
		if d <= 0 {
			continue
		}
		out.Lights = append(out.Lights, map[string]any{"i": "l" + pad36(len(out.Lights)), "x": int(x), "y": int(y), "b": math.Round(d) / 2, "d": d})
	}
	out.NLight = len(out.Lights)
	return out, nil
}

var errVttBig = errors.New("vtt: too much in it")

// pad36: i in base 36, at least 3 characters (ids of 4 characters with their letter)
func pad36(i int) string {
	s := strconv.FormatInt(int64(i), 36)
	for len(s) < 3 {
		s = "0" + s
	}
	return s
}

// readMapUploadVtt: the map upload's parts, the "vtt" data and the map's "name" (#1039; both optional, before the
// picture) and the "file" picture (as readMapUpload). vtt is nil when the upload has none, name "".
func readMapUploadVtt(r *http.Request, lib fs.FS) (vtt []byte, file []byte, name string, err error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, nil, "", err
	}
	for {
		var p *multipart.Part
		p, err = mr.NextPart()
		if err != nil {
			return vtt, nil, name, err
		}
		switch p.FormName() {
		case "vtt":
			var b bytes.Buffer
			n, e := io.Copy(&b, io.LimitReader(p, vttMaxBytes+1))
			p.Close()
			if e != nil {
				return nil, nil, "", e
			}
			if n > vttMaxBytes {
				return nil, nil, "", errVttBig
			}
			vtt = b.Bytes()
		case "name":
			b, e := io.ReadAll(io.LimitReader(p, mapNameMax*4+1)) // no more than 60 characters can take; a longer one is cut
			p.Close()
			if e != nil {
				return nil, nil, "", e
			}
			name = mapNameOf(string(b))
		case "lib": // a painted map of ours, by its id: the picture is read here, in place of a "file"
			b, _ := io.ReadAll(io.LimitReader(p, 61))
			p.Close()
			if !libMapId.Match(b) || lib == nil {
				return nil, nil, "", errNoUpload
			}
			if file, err = fs.ReadFile(lib, "art/maps/"+string(b)+".webp"); err != nil {
				return nil, nil, "", errNoUpload
			}
			return vtt, file, name, nil
		case "file":
			b, e := io.ReadAll(io.LimitReader(p, mapMaxBytes+1))
			p.Close()
			return vtt, b, name, e
		default:
			p.Close()
		}
	}
}
