// Tests for reading a request body before it gets a place at the JS gate (server/js_gate.go, pentest #216): bodies
// that trickle in hold no slot, so a few slow senders can't stop every save; the bytes waiting in memory are capped;
// the hooks still read the whole body afterwards; a body over the route's limit is still a 413.
// Run: cd server && go test -run Gate .  (bash tools/test.sh server runs it too).
package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
)

// gateServer: a test server that runs every request through jsGate, then do. limit > 0 wraps the body the way the
// real server does before the gate: main's dtBodyLimit (a size limit, rereadable), then PocketBase's own body limit
// middleware (apis.BodyLimit), whose reader stays at "end of body" after a full read until someone rewinds it.
func gateServer(limit int64, do func(*core.RequestEvent) error) (*httptest.Server, chan error) {
	got := make(chan error, 64)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if limit > 0 && r.Body != nil {
			r.Body = &router.RereadableReadCloser{ReadCloser: http.MaxBytesReader(w, r.Body, limit)}
		}
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		h := &hook.Hook[*core.RequestEvent]{}
		if limit > 0 {
			h.Bind(apis.BodyLimit(limit))
		}
		h.BindFunc(jsGate)
		err := h.Trigger(e, do)
		got <- err
		var ae *router.ApiError
		if errors.As(err, &ae) {
			w.WriteHeader(ae.Status)
		}
	}))
	return srv, got
}

// More slow senders than there are slots: a request without a body still gets through at once.
func TestGateSlowBodiesHoldNoSlot(t *testing.T) {
	old := jsReadBy
	jsReadBy = 3 * time.Second
	defer func() { jsReadBy = old }()
	srv, _ := gateServer(maxBody, func(e *core.RequestEvent) error { _, err := io.ReadAll(e.Request.Body); return err })
	defer srv.Close()
	var pws []*io.PipeWriter
	defer func() {
		for _, pw := range pws {
			pw.Close()
		}
	}()
	for i := 0; i < jsAtOnce+4; i++ {
		pr, pw := io.Pipe()
		pws = append(pws, pw)
		go pw.Write([]byte("{"))
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/admin/login", pr)
		req.ContentLength = 100
		go http.DefaultClient.Do(req)
	}
	waitFor(t, func() bool { return bodyBytes.Load() >= int64(jsAtOnce+4) }) // every slow sender's first byte is in
	start := time.Now()
	resp, err := http.Get(srv.URL + "/api/collections/characters/records")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if took := time.Since(start); took > time.Second || resp.StatusCode != http.StatusOK {
		t.Fatalf("a request without a body waited %v (status %d) behind %d slow senders", took, resp.StatusCode, jsAtOnce+4)
	}
	if n := len(jsSlots); n != 0 {
		t.Fatalf("slow senders hold %d slots", n)
	}
}

// Bodies waiting for a slot hold memory: past bodyBudget a request is answered "busy" at once instead of queueing,
// and every byte is given back when the requests end.
func TestGateBodyBudget(t *testing.T) {
	oldB, oldW := bodyBudget, jsWait
	bodyBudget, jsWait = 1000, 3*time.Second
	defer func() { bodyBudget, jsWait = oldB, oldW }()
	for i := 0; i < jsAtOnce; i++ { // every slot busy: bodies that are in wait in memory
		jsSlots <- struct{}{}
	}
	freed := false
	free := func() {
		if !freed {
			freed = true
			for i := 0; i < jsAtOnce; i++ {
				<-jsSlots
			}
		}
	}
	defer free()
	body := bytes.Repeat([]byte("a"), 800)
	read := make(chan []byte, 1)
	srv, got := gateServer(maxBody, func(e *core.RequestEvent) error { b, err := io.ReadAll(e.Request.Body); read <- b; return err })
	defer srv.Close()
	go http.Post(srv.URL+"/api/collections/play/records/x", "application/json", bytes.NewReader(body))
	waitFor(t, func() bool { return bodyBytes.Load() == int64(len(body)) }) // the first one is read and waits for a slot
	start := time.Now()
	resp, err := http.Post(srv.URL+"/api/collections/play/records/y", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if took := time.Since(start); resp.StatusCode != http.StatusTooManyRequests || took > time.Second {
		t.Fatalf("over the budget: status %d after %v, want a 429 at once", resp.StatusCode, took)
	}
	if err := <-got; err == nil || !strings.Contains(err.Error(), "Your turn in") {
		t.Fatalf("over the budget: %v", err)
	}
	free()
	select {
	case b := <-read:
		if !bytes.Equal(b, body) {
			t.Fatalf("the waiting request's hook read %d bytes, want %d", len(b), len(body))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the waiting request never ran")
	}
	<-got
	if n := bodyBytes.Load(); n != 0 {
		t.Fatalf("%d body bytes still counted after every request ended", n)
	}
	addrMu.Lock()
	left := len(addrBytes)
	addrMu.Unlock()
	if left != 0 {
		t.Fatalf("%d addresses still counted after every request ended", left)
	}
}

// One address can hold only its share of the budget: a sender that fills bodyPerAddr with uploads it never finishes
// leaves the rest of the budget to everyone else, and its next body is refused at once.
func TestGateBodyPerAddress(t *testing.T) {
	oldB, oldA := bodyBudget, bodyPerAddr
	bodyBudget, bodyPerAddr = 1<<20, 1000
	defer func() { bodyBudget, bodyPerAddr = oldB, oldA }()
	srv, got := gateServer(maxBody, func(e *core.RequestEvent) error { _, err := io.ReadAll(e.Request.Body); return err })
	defer srv.Close()
	pr, pw := io.Pipe()
	go pw.Write(bytes.Repeat([]byte("a"), 900)) // 900 of 2,000 bytes, then nothing
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/collections/notes/records", pr)
	req.ContentLength = 2000
	go http.DefaultClient.Do(req)
	waitFor(t, func() bool { return bodyBytes.Load() == 900 })
	start := time.Now()
	resp, err := http.Post(srv.URL+"/api/collections/play/records/x", "application/json", bytes.NewReader(bytes.Repeat([]byte("b"), 200)))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if took := time.Since(start); resp.StatusCode != http.StatusTooManyRequests || took > time.Second {
		t.Fatalf("over the address's share: status %d after %v, want a 429 at once", resp.StatusCode, took)
	}
	<-got
	pw.Close()
	<-got
	waitFor(t, func() bool { return bodyBytes.Load() == 0 })
}

// waitFor waits up to 3 s for cond (a state, never a fixed pause: REVIEW.md R13).
func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	for end := time.Now().Add(3 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
		if cond() {
			return
		}
	}
	t.Fatal("waited 3 s for a state that never came")
}

// The hooks read the same body after the gate (more than once, as PocketBase does), and a body over the route's
// limit is still refused as too large.
func TestGateBodyRereadAndLimit(t *testing.T) {
	want := []byte(`{"state":{"hp":7}}`)
	reads := make(chan string, 2)
	srv, got := gateServer(maxBody, func(e *core.RequestEvent) error {
		for i := 0; i < 2; i++ {
			b, err := io.ReadAll(e.Request.Body)
			if err != nil {
				return err
			}
			reads <- string(b)
			if rr, ok := e.Request.Body.(router.Rereader); ok {
				rr.Reread() // as PocketBase does after each read of a body (router.Event.BindBody)
			}
		}
		return nil
	})
	defer srv.Close()
	resp, err := http.Post(srv.URL+"/api/collections/play/records/x", "application/json", bytes.NewReader(want))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if err := <-got; err != nil {
		t.Fatal(err)
	}
	if a, b := <-reads, <-reads; a != string(want) || b != string(want) {
		t.Fatalf("hooks read %q then %q, want %q twice", a, b, want)
	}
	small, got2 := gateServer(10, func(e *core.RequestEvent) error { return nil })
	defer small.Close()
	resp, err = http.Post(small.URL+"/api/collections/play/records/x", "application/json", bytes.NewReader(want))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if err := <-got2; !errors.Is(err, apis.ErrRequestEntityTooLarge) && resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("too large: status %d, error %v", resp.StatusCode, err)
	}
	_ = context.Background
}
