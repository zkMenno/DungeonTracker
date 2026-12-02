// Tests for reading an upload's body before it takes a place in the upload line (server/portrait.go bodyFirst, #227
// from the #216 pentest): every route that queues in portraitLine reads its body first, so slow senders hold no place;
// the route still reads the whole body afterwards; a body over the limit or too slow fails the route's own way; the
// bytes waiting are capped (uploadBudget) and given back.
// Run: cd server && go test -run BodyFirst .  (bash tools/test.sh server runs it too).
package main

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// Every upload route reads its body (bodyFirst) before asking for its place in portraitLine.
func TestBodyFirstEveryRoute(t *testing.T) {
	files, _ := regexp.Compile(`portraitLine <- struct\{\}\{\}`)
	n := 0
	for _, f := range []string{"portrait.go", "feedback_shots.go", "board_maps.go", "board_handouts.go", "board_stickers.go", "campaign_image.go", "foe_pics.go"} {
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		place := files.FindIndex(src)
		first := bytes.Index(src, []byte("bodyFirst(e, "))
		if place == nil || first < 0 || first > place[0] {
			t.Errorf("%s: takes a place in portraitLine before reading the body (bodyFirst)", f)
		}
		n++
	}
	all, _ := os.ReadDir(".")
	m := 0
	for _, f := range all {
		if b, err := os.ReadFile(f.Name()); err == nil && !bytes.HasSuffix([]byte(f.Name()), []byte("_test.go")) && bytes.HasSuffix([]byte(f.Name()), []byte(".go")) && files.Match(b) {
			m++
		}
	}
	if m != n {
		t.Errorf("%d files take a place in portraitLine, %d checked here: add the new one to this list", m, n)
	}
}

// bodyServer runs do after bodyFirst, with the body wrapped as the real server does (dtBodyLimit: a size limit,
// rereadable).
func bodyServer(limit int64, by time.Duration, do func(*core.RequestEvent) error) (*httptest.Server, chan error) {
	got := make(chan error, 8)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = &router.RereadableReadCloser{ReadCloser: http.MaxBytesReader(w, r.Body, limit)}
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		done, err := bodyFirst(e, by)
		defer done()
		if err == nil {
			err = do(e)
		}
		got <- err
		w.WriteHeader(http.StatusNoContent)
	}))
	return srv, got
}

func TestBodyFirstReadsAllThenHandsOn(t *testing.T) {
	want := bytes.Repeat([]byte("x"), 5000)
	var read []byte
	srv, got := bodyServer(10000, 3*time.Second, func(e *core.RequestEvent) error { b, err := io.ReadAll(e.Request.Body); read = b; return err })
	defer srv.Close()
	resp, err := http.Post(srv.URL, "image/png", bytes.NewReader(want))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if err := <-got; err != nil || !bytes.Equal(read, want) {
		t.Fatalf("route read %d bytes (err %v), want %d", len(read), err, len(want))
	}
	if n := uploadBytes.Load(); n != 0 {
		t.Fatalf("%d bytes still counted after the request", n)
	}
	// over the route's limit: the route's own read still sees the size error
	small, got2 := bodyServer(100, 3*time.Second, func(e *core.RequestEvent) error { _, err := io.ReadAll(e.Request.Body); return err })
	defer small.Close()
	resp, err = http.Post(small.URL, "image/png", bytes.NewReader(want))
	if err == nil {
		resp.Body.Close()
	}
	var tooBig *http.MaxBytesError
	if err := <-got2; !errors.As(err, &tooBig) {
		t.Fatalf("too big: the route's read got %v, want a size error", err)
	}
}

// A stalled sender: bodyFirst gives up after by, and the route's read fails at once with the timeout.
func TestBodyFirstSlowSender(t *testing.T) {
	srv, got := bodyServer(10000, 300*time.Millisecond, func(e *core.RequestEvent) error {
		start := time.Now()
		_, err := io.ReadAll(e.Request.Body)
		if time.Since(start) > 100*time.Millisecond {
			t.Errorf("the route's read waited %v on a body bodyFirst had given up on", time.Since(start))
		}
		return err
	})
	defer srv.Close()
	pr, pw := io.Pipe()
	defer pw.Close()
	go pw.Write([]byte("x"))
	req, _ := http.NewRequest(http.MethodPost, srv.URL, pr)
	req.ContentLength = 100
	go http.DefaultClient.Do(req)
	select {
	case err := <-got:
		if !readTimedOut(err) {
			t.Fatalf("the route's read got %v, want the read timeout", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("bodyFirst never gave up on a stalled body")
	}
}

// Past uploadBudget: "busy" at once, and the bytes are given back.
func TestBodyFirstBudget(t *testing.T) {
	old := uploadBudget
	uploadBudget = 1000
	defer func() { uploadBudget = old }()
	called := false
	srv, got := bodyServer(10000, 3*time.Second, func(e *core.RequestEvent) error { called = true; return nil })
	defer srv.Close()
	resp, err := http.Post(srv.URL, "image/png", bytes.NewReader(bytes.Repeat([]byte("x"), 5000)))
	if err == nil {
		resp.Body.Close()
	}
	var ae *router.ApiError
	if err := <-got; !errors.As(err, &ae) || ae.Status != http.StatusServiceUnavailable || called {
		t.Fatalf("over the budget: %v (route ran: %v), want busy before the route", err, called)
	}
	if n := uploadBytes.Load(); n != 0 {
		t.Fatalf("%d bytes still counted after the request", n)
	}
}
