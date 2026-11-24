// Tests for the JS gate (server/js_gate.go): which paths wait in which queue, that no more than the cap run at once,
// that a request waiting too long gets a 429 with its turn, that a player who leaves while waiting takes no slot,
// and that a body sent too slowly frees its slot instead of holding it.
// Run: cd server && go test -run Gate .  (bash tools/test.sh server runs it too). The memory it saves is measured by
// tools/test/load-sync.py against a running server.
package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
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
		"/api/health": nil, "/api/realtime": nil, "/api/backups/x.zip": nil, "/": nil, "/henry/170557047": nil, "/sheet.html": nil,
		"/api/oauth2-redirect": nil, "/api/ddb/900000003": ddbSlots, "/api/ddb/spells/1/3": ddbSlots,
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
	for _, path := range []string{"/api/portrait/abc", "/api/feedback/shots", "/api/board/map/tbl123", "/api/foe-pic/gob1", "/api/admin/art/candidate"} {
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
	for _, path := range []string{"/api/board/map/tbl123", "/api/foe-pic/gob1", "/api/admin/art/candidate"} {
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
