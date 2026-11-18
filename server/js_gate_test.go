// Tests for the JS gate (server/js_gate.go): which paths wait in which queue, that no more than the cap run at once,
// that a request waiting too long gets a 429 with its turn, and that a player who leaves while waiting takes no slot.
// Run: cd server && go test -run Gate .  (bash tools/test.sh server runs it too). The memory it saves is measured by
// tools/test/load-sync.py against a running server.
package main

import (
	"context"
	"errors"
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
		"/api/ddb/900000003": ddbSlots, "/api/ddb/spells/1/3": ddbSlots,
		"/api/collections/characters/records/abc": jsSlots, "/api/collections/play/records": jsSlots, "/api/tables/x": jsSlots,
	} {
		if got := gateFor(path); got != want {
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
