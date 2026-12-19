// Tests for the JS gate (server/js_gate.go): which paths wait in which queue, that no more than the cap run at once,
// that a request waiting too long gets a 429 with its turn, that a player who leaves while waiting takes no slot,
// and that a body sent too slowly frees its slot instead of holding it.
// Run: cd server && go test -run Gate .  (bash tools/test.sh server runs it too). The memory it saves is measured by
// tools/test/load-sync.py against a running server.
package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
)

// through runs one request for path through jsGate, with do as the rest of the request.
func through(ctx context.Context, path string, do func() error) error {
	r := httptest.NewRequest(http.MethodGet, path, nil).WithContext(ctx)
	e := &core.RequestEvent{Event: router.Event{Request: r, Response: httptest.NewRecorder()}}
	h := &hook.Hook[*core.RequestEvent]{}
	h.BindFunc(jsGate)
	return h.Trigger(e, func(*core.RequestEvent) error { return do() })
}

func TestGatePaths(t *testing.T) {
	for path, want := range map[string]chan struct{}{
		"/api/health": nil, "/api/realtime": nil, "/api/backups/x.zip": nil, "/": nil, "/quillfeather/900000171": nil, "/sheet.html": nil,
		"/api/oauth2-redirect": nil, "/api/storage": nil, "/api/ddb/900000003": ddbSlots, "/api/ddb/spells/1/3": ddbSlots,
		"/api/collections/characters/records/abc": jsSlots, "/api/collections/play/records": jsSlots, "/api/tables/x": jsSlots,
	} {
		if got := gateFor(http.MethodGet, path); got != want {
			t.Errorf("%s: wrong queue", path)
		}
	}
}

// 200 requests at once: never more than jsAtOnce inside, and every one is served.
func TestGateCap(t *testing.T) {
	var in, most, done int32
	var wg sync.WaitGroup
	for i := 0; i < 200; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := through(context.Background(), "/api/collections/characters/records/x", func() error {
				n := atomic.AddInt32(&in, 1)
				for m := atomic.LoadInt32(&most); n > m && !atomic.CompareAndSwapInt32(&most, m, n); m = atomic.LoadInt32(&most) {
				}
				time.Sleep(5 * time.Millisecond)
				atomic.AddInt32(&in, -1)
				atomic.AddInt32(&done, 1)
				return nil
			})
			if err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if most > jsAtOnce || most < 2 || done != 200 {
		t.Fatalf("at most %d inside (cap %d), %d of 200 served", most, jsAtOnce, done)
	}
}

// All slots taken: a request gets a 429 with "Your turn in" after jsWait; one whose player left gives up at once;
// both leave the slots as they were.
func TestGateFullAndLeaving(t *testing.T) {
	old := jsWait
	jsWait = 50 * time.Millisecond
	defer func() { jsWait = old }()
	for i := 0; i < jsAtOnce; i++ {
		jsSlots <- struct{}{}
	}
	defer func() {
		for i := 0; i < jsAtOnce; i++ {
			<-jsSlots
		}
	}()
	ran := false
	err := through(context.Background(), "/api/collections/play/records/x", func() error { ran = true; return nil })
	if ran || err == nil || !strings.Contains(err.Error(), "Your turn in 5 s.") {
		t.Fatalf("full gate: ran %v, error %v", ran, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err = through(ctx, "/api/collections/play/records/x", func() error { ran = true; return nil })
	if ran || !errors.Is(err, context.Canceled) {
		t.Fatalf("player left: ran %v, error %v", ran, err)
	}
	if len(jsSlots) != jsAtOnce {
		t.Fatalf("slots changed: %d", len(jsSlots))
	}
	// the health check still answers while everything else waits
	if err := through(context.Background(), "/api/health", func() error { ran = true; return nil }); err != nil || !ran {
		t.Fatalf("health: ran %v, error %v", ran, err)
	}
}

// A body that trickles in: once in a slot, reading it fails after jsReadBy and the slot is free again.
func TestGateSlowBody(t *testing.T) {
	old := jsReadBy
	jsReadBy = 200 * time.Millisecond
	defer func() { jsReadBy = old }()
	got := make(chan error, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		h := &hook.Hook[*core.RequestEvent]{}
		h.BindFunc(jsGate)
		got <- h.Trigger(e, func(*core.RequestEvent) error { _, err := io.ReadAll(r.Body); return err })
	}))
	defer srv.Close()
	pr, pw := io.Pipe()
	defer pw.Close()
	go func() { pw.Write([]byte("{")); time.Sleep(2 * time.Second); pw.Write([]byte("}")) }()
	req, _ := http.NewRequest(http.MethodPatch, srv.URL+"/api/collections/characters/records/x", pr)
	req.ContentLength = 2
	go http.DefaultClient.Do(req)
	select {
	case err := <-got:
		if err == nil {
			t.Fatal("a body sent too slowly was read in full")
		}
	case <-time.After(1500 * time.Millisecond):
		t.Fatal("the slow body still holds its slot")
	}
	if len(jsSlots) != 0 {
		t.Fatalf("slot not freed: %d taken", len(jsSlots))
	}
}

// The Go upload routes aren't gated (#311): they run no hook while the body arrives and have their own line and slot.
// Only their POST: removing a map or a picture (DELETE) is a normal gated request.
func TestGateUploadPaths(t *testing.T) {
	for _, path := range []string{"/api/portrait/abc", "/api/feedback/shots", "/api/board/map/tbl123", "/api/board/map/npcpic/abc123def456ghi", "/api/foe-pic/gob1", "/api/admin/art/candidate"} {
		if gateFor(http.MethodPost, path) != nil {
			t.Errorf("POST %s waits at the JS gate", path)
		}
	}
	for _, path := range []string{"/api/board/map/m1", "/api/foe-pic/gob1"} {
		if gateFor(http.MethodDelete, path) != jsSlots {
			t.Errorf("DELETE %s isn't gated", path)
		}
	}
}

// A big upload on a slow line (#311): a board map, an enemy picture and an art candidate whose body takes longer than
// jsReadBy still arrive whole. Before the fix the gate read them first and cut them off with a 400 after jsReadBy.
func TestGateSlowUpload(t *testing.T) {
	old := jsReadBy
	jsReadBy = 200 * time.Millisecond
	defer func() { jsReadBy = old }()
	for _, path := range []string{"/api/board/map/tbl123", "/api/board/map/npcpic/abc123def456ghi", "/api/foe-pic/gob1", "/api/admin/art/candidate"} {
		got := make(chan error, 1)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
			h := &hook.Hook[*core.RequestEvent]{}
			h.BindFunc(jsGate)
			got <- h.Trigger(e, func(*core.RequestEvent) error {
				b, err := io.ReadAll(r.Body)
				if err == nil && len(b) != 3 {
					err = errors.New("body cut short")
				}
				return err
			})
		}))
		pr, pw := io.Pipe()
		go func() {
			pw.Write([]byte("a"))
			time.Sleep(300 * time.Millisecond)
			pw.Write([]byte("b"))
			time.Sleep(300 * time.Millisecond)
			pw.Write([]byte("c"))
			pw.Close()
		}()
		req, _ := http.NewRequest(http.MethodPost, srv.URL+path, pr)
		req.ContentLength = 3
		go http.DefaultClient.Do(req)
		select {
		case err := <-got:
			if err != nil {
				t.Errorf("POST %s sent slowly: %v", path, err)
			}
		case <-time.After(3 * time.Second):
			t.Errorf("POST %s: no answer", path)
		}
		srv.Close()
	}
}

// ── #387: the gate and realtime DoS (26 Nov Gemini review, folds #226) ─────────────────────────────────────────────

// The Go routes that send a file or the live board state run no hook while their answer goes out, so they don't wait
// at the gate: a slow reader of a big answer held a slot for as long as it took to read (#226). Writes stay gated.
func TestGateFileReads(t *testing.T) {
	for _, path := range []string{"/api/files/boards/abc123abc123abc/x1/map_big.jpg", "/api/art/goblins/goblin",
		"/api/admin/art/file/v1/goblin.jpg", "/api/admin/feedback/f1/shots/a.jpg", "/api/account/feedback/f1/shots/a.jpg",
		"/api/board/live/abc123abc123abc"} {
		for _, m := range []string{http.MethodGet, http.MethodHead} {
			if gateFor(m, path) != nil {
				t.Errorf("%s %s waits at the JS gate", m, path)
			}
		}
	}
	for _, path := range []string{"/api/files/token", "/api/board/live", "/api/board/pic/abc123abc123abc/abc123abc123abc"} {
		if gateFor(http.MethodPost, path) != jsSlots {
			t.Errorf("POST %s isn't gated", path)
		}
	}
	if gateFor(http.MethodGet, "/api/board/pic/abc123abc123abc/abc123abc123abc") != jsSlots {
		t.Error("GET /api/board/pic (served from a JS hook) isn't gated")
	}
}

// 32 players reading an 8 MB map very slowly (as many as there are slots) don't stop a 33rd player's save.
func TestGateSlowReaders(t *testing.T) {
	old := jsWait
	jsWait = time.Second
	defer func() { jsWait = old }()
	mapBytes := make([]byte, 8<<20)
	var reading int32
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		h := &hook.Hook[*core.RequestEvent]{}
		h.BindFunc(jsGate)
		_ = h.Trigger(e, func(*core.RequestEvent) error {
			if r.Method == http.MethodGet {
				atomic.AddInt32(&reading, 1)
				w.Write(mapBytes) // blocks while the reader doesn't read
				return nil
			}
			w.Write([]byte("saved"))
			return nil
		})
	}))
	srv.Config.ConnState = func(c net.Conn, s http.ConnState) {
		if tc, ok := c.(*net.TCPConn); ok && s == http.StateNew {
			tc.SetWriteBuffer(4096) // small buffers so the 8 MB can't hide in them
		}
	}
	srv.Start()
	defer srv.Close()
	addr := strings.TrimPrefix(srv.URL, "http://")
	var readers []net.Conn
	for i := 0; i < jsAtOnce; i++ {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		c.(*net.TCPConn).SetReadBuffer(4096)
		c.Write([]byte("GET /api/files/boards/abc123abc123abc/x1/map_big.jpg HTTP/1.1\r\nHost: x\r\n\r\n"))
		readers = append(readers, c) // never read
	}
	defer func() {
		for _, c := range readers {
			c.Close()
		}
	}()
	for i := 0; i < 400 && atomic.LoadInt32(&reading) < jsAtOnce; i++ { // every reader is inside its handler
		time.Sleep(5 * time.Millisecond)
	}
	req, _ := http.NewRequest(http.MethodPatch, srv.URL+"/api/collections/play/records/x", strings.NewReader("{}"))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if string(b) != "saved" {
		t.Fatalf("the 33rd player's save: %d %q", res.StatusCode, b)
	}
}

// Two requests from one address: the first ending (its count at 0) mustn't forget the address while the second still
// counts on it, or a third gets a fresh counter and the address passes its bodyPerAddr share.
func TestGateAddrShareRace(t *testing.T) {
	ip := "203.0.113.77"
	k1, c1 := addrCounter(ip) // request 1 starts
	k2, c2 := addrCounter(ip) // request 2 starts, same counter
	giveBack(k1, c1, 0)       // request 1 ends with nothing counted
	w2 := &budgetWriter{addr: c2}
	if _, err := w2.Write(make([]byte, 20<<20)); err != nil {
		t.Fatal(err)
	}
	k3, c3 := addrCounter(ip) // request 3
	w3 := &budgetWriter{addr: c3}
	_, err := w3.Write(make([]byte, 20<<20))
	giveBack(k2, c2, w2.n)
	giveBack(k3, c3, w3.n)
	if !errors.Is(err, errBodyBudget) {
		t.Fatalf("one address held %d MB of bodies (share %d MB)", (w2.n+w3.n)>>20, bodyPerAddr>>20)
	}
	if bodyBytes.Load() != 0 {
		t.Fatalf("budget not given back: %d", bodyBytes.Load())
	}
}

// grayPNG: just a PNG header claiming w×h greyscale pixels (enough for image.DecodeConfig; decoding it would fail).
func grayPNG(w, h int) []byte {
	var b bytes.Buffer
	b.WriteString("\x89PNG\r\n\x1a\n")
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], uint32(w))
	binary.BigEndian.PutUint32(ihdr[4:], uint32(h))
	ihdr[8], ihdr[9] = 8, 0 // 8-bit greyscale
	chunk := func(kind string, data []byte) {
		binary.Write(&b, binary.BigEndian, uint32(len(data)))
		b.WriteString(kind)
		b.Write(data)
		binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(append([]byte(kind), data...)))
	}
	chunk("IHDR", ihdr)
	chunk("IEND", nil)
	return b.Bytes()
}

// A 30 MP greyscale map is refused before it's decoded: it decodes at 1 byte a pixel, then the resize and the parchment
// work at 4 (211 MB measured, against 62 MB for a colour map at the cap), so the map's cap counts pixels. Enemy and
// handout pictures share decodeMap. Portraits don't need it (they shrink to 512 px first: 61 MB at 48 MP greyscale).
func TestGreyscalePixelCap(t *testing.T) {
	if _, _, err := decodeMap(grayPNG(6000, 5000)); !errors.Is(err, errPortraitBig) {
		t.Errorf("map: 30 MP greyscale not refused as too big (%v)", err)
	}
	// 8 MP greyscale is still fine (it fails later only because grayPNG has no pixels)
	if _, _, err := decodeMap(grayPNG(4000, 2000)); errors.Is(err, errPortraitBig) {
		t.Error("map: 8 MP greyscale refused")
	}
}

// No route a JS hook answers (routerAdd in pb_hooks) may sit under a path fileReadPath lets past the gate: its engine
// would be busy for as long as a slow reader takes (independent review, #387).
func TestGateFileReadsNoJSRoute(t *testing.T) {
	files, _ := filepath.Glob("pb_hooks/*.js")
	route := regexp.MustCompile(`routerAdd\("(GET|HEAD|\*)",\s*"([^"]+)"`)
	n := 0
	for _, f := range files {
		b, _ := os.ReadFile(f)
		for _, m := range route.FindAllStringSubmatch(string(b), -1) {
			n++
			p := regexp.MustCompile(`\{[^}]*\}`).ReplaceAllString(m[2], "abc123abc123abc")
			if fileReadPath(http.MethodGet, p) {
				t.Errorf("%s: JS route GET %s skips the gate", f, m[2])
			}
		}
	}
	if n < 10 {
		t.Fatalf("found only %d JS GET routes: the pattern no longer matches pb_hooks", n)
	}
}

// The routes that fetch from D&D Beyond inside a hook (#400): a character's create and update (ddbFacts), the Verify
// check and the DM check wait in the /api/ddb/ queue, not the general one, so a rush of syncs can't hold every slot
// that saves and page loads need for up to 8 s each. Reads and deletes of characters, and asking for a code, stay general.
func TestGateDdbReaders(t *testing.T) {
	charsCollId.Store("pbc_1234567890")
	t.Cleanup(func() { charsCollId.Store("") })
	for _, c := range []struct {
		method, path string
		want         chan struct{}
	}{
		{http.MethodPost, "/api/collections/characters/records", ddbSlots},
		{http.MethodPost, "/api/collections/characters/records/", ddbSlots},
		{http.MethodPatch, "/api/collections/characters/records/abc123abc123abc", ddbSlots},
		{http.MethodPatch, "/api/collections/pbc_1234567890/records/abc123abc123abc", ddbSlots},
		{http.MethodPost, "/api/collections/pbc_1234567890/records", ddbSlots},
		{http.MethodPatch, "/api/collections/Characters/records/abc123abc123abc", ddbSlots},
		{http.MethodPost, "/api/claim/abc123abc123abc/check", ddbSlots},
		{http.MethodPost, "/api/dm/check", ddbSlots},
		{http.MethodGet, "/api/collections/characters/records/abc123abc123abc", jsSlots},
		{http.MethodGet, "/api/collections/characters/records", jsSlots},
		{http.MethodDelete, "/api/collections/characters/records/abc123abc123abc", jsSlots},
		{http.MethodPost, "/api/claim/abc123abc123abc", jsSlots},
		{http.MethodPost, "/api/dm/claim", jsSlots},
		{http.MethodPatch, "/api/collections/play/records/abc123abc123abc", jsSlots},
		{http.MethodPatch, "/api/collections/characters_x/records/abc", jsSlots},
		{http.MethodPatch, "/api/collections/characters/records/abc/x", jsSlots},
	} {
		if got := gateFor(c.method, c.path); got != c.want {
			t.Errorf("%s %s: wrong queue", c.method, c.path)
		}
	}
}
