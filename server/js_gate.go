// The JS gate: a cap on how many API requests run the JS hooks at once; the rest wait here, in Go, for a free slot.
// Why (#213, AppInfra #85): PocketBase runs each hook in a JS engine from a pool (HooksPoolSize in pocketbase-main.go)
// and builds a fresh, throw-away engine for every request beyond it. In a rush each request in flight held a few MB
// (the engine, the 90 KB sheet as JS text, D&D Beyond's 1 MB answer): 1,000 sheet saves at once took 5.7 GB and
// 1,000 D&D Beyond reads 3.3 GB, so 1,000 players pressing Sync in the same second took PocketBase past its 1 GB and
// the system killed it. A request waiting here holds only its connection, a few KB, so a rush now costs time instead
// of memory (tools/test/load-sync.py has the numbers before and after).
// Two queues, so a rush of D&D Beyond reads can't hold up saves and page loads:
//   - /api/ddb/…: ddbAtOnce at once. D&D Beyond's own limit (MAX_AT_ONCE = 48 in server/pb_hooks/ddb_utils.js) stays
//     below it, so the rest of the slots hand out its tickets ("Your turn in n s") and those still spread a rush out;
//   - every other API request (saves, lists, tables): jsAtOnce at once.
//
// The pool is sized to both plus room for what runs outside them, so a rush builds few fresh engines (a save whose hook
// fires another hook can use two, so a full gate can still go a little past the pool; memory stays bounded). A request
// that waits longer than jsWait is answered 429 with the same "Lots of players" text and a short turn, which the
// page retries by itself (busyRetry in web/sw-register.js; a save keeps the change and tries again).
// A slow upload mustn't hold a slot: a request's body is read in full BEFORE it waits for one, within jsReadBy (a
// 512 KB sheet on a slow phone line takes about 3 s), so a body that trickles in never holds a slot at all. Reading
// it inside the slot (as #213 first did) let anyone, without an account, stop every save and sign-in on the site with
// about 40 slow posts from one address, sent again every 15 s (pentest #216, 18 Nov 2026). Bodies waiting for a slot
// sit in memory: only the bytes that really arrived count, and past bodyBudget a request is answered "busy" at once
// (the page retries by itself), so a rush can't trade the engines' memory for the bodies' (tools/test/web/slowbodytest.py).
// Not gated: paths outside /api/ (AppInfra's health check, GET /health, and the pages), /api/health,
// /api/realtime (an open sheet's live connection lasts as long as the sheet is open and runs no hook per message),
// /api/backups (superusers, the dashboard) and the routes that run no JS: the social sign-in landing
// (/api/oauth2-redirect) and the Go upload routes, which run no hook while their body arrives (saving the picture
// afterwards may, one at a time behind the decoding slot) and have their own caps
// (one shared line and one decoding slot, server/portrait.go; rate limits per address): own portraits (POST
// /api/portrait/…), feedback screenshots (POST /api/feedback/shots), board maps (POST /api/board/map/…), enemy pictures
// (POST /api/foe-pic/…) and art library candidates (POST /api/admin/art/candidate). Gated, a 10 MB map on a slow phone
// line was cut off by jsReadBy's 15 s with a 400 (#311, review 20 Nov). A new Go upload route goes in gateFor, in
// main's dtBodyLimit and in AppInfra's Caddy upload paths (REVIEW.md R14).
package main

import (
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// Measured on 18 Nov 2026 (tools/test/load-sync.py): 32 and 64 kept 1,000 syncs at once under 520 MB with every
// player served in about 30 s, and 200 at once about as fast as before.
const (
	jsAtOnce  = 32 // saves, lists and every other API request running hooks at once
	ddbAtOnce = 64 // D&D Beyond reads (fetches and tickets) at once
)

// jsReadBy: how long a request has to finish sending its body, read before it waits for a slot (a variable only for
// js_gate_test.go).
var jsReadBy = 15 * time.Second

// jsWait: the longest a request waits for a slot before a 429 (a variable only so js_gate_test.go can shorten it).
var jsWait = 20 * time.Second

var jsSlots, ddbSlots = make(chan struct{}, jsAtOnce), make(chan struct{}, ddbAtOnce)

// bodyBudget: the request bodies held in memory by requests that are reading or waiting at the gate, all together.
// 1,000 syncs at once with 90 KB sheets is about 90 MB; past the budget a request gets the "busy" answer and retries,
// so the container's 1 GB holds the engines (about 520 MB in that rush, #213) plus this. A variable only for the tests.
var bodyBudget int64 = 128 << 20

// bodyBytes: the body bytes counted against bodyBudget right now.
var bodyBytes atomic.Int64

// bodyPerAddr: the share of bodyBudget one address (an IPv6 address as its /64, lineKeys in portrait.go) may hold, so
// one sender can't fill the budget with large uploads it never finishes (independent review, #216): it takes four.
// About 350 sheet saves at once from one convention Wi-Fi; past that the page gets "busy" and retries. A variable only
// for the tests.
var bodyPerAddr int64 = 32 << 20

// addrBytes: address key → *atomic.Int64, its bytes counted right now (removed again when they reach 0).
var addrBytes sync.Map

// errBodyBudget: reading a body stopped because the bodies waiting together passed bodyBudget.
var errBodyBudget = errors.New("body budget")

// budgetWriter counts the bytes of one body against bodyBudget and its address's bodyPerAddr as they arrive (n: this
// body's share, given back by giveBack when the request ends).
type budgetWriter struct {
	n    int64
	addr *atomic.Int64
}

func (w *budgetWriter) Write(p []byte) (int, error) {
	w.n += int64(len(p))
	all, mine := bodyBytes.Add(int64(len(p))), w.addr.Add(int64(len(p)))
	if all > bodyBudget || mine > bodyPerAddr {
		return 0, errBodyBudget
	}
	return len(p), nil
}

// addrCounter: the counter for ip's key (made when missing).
func addrCounter(ip string) (string, *atomic.Int64) {
	key := lineKeys("", ip)[1]
	c, _ := addrBytes.LoadOrStore(key, new(atomic.Int64))
	return key, c.(*atomic.Int64)
}

// giveBack returns n bytes to the budget and to the address's share; an address at 0 is forgotten (a new request from
// it makes a new counter, so a racing request at worst counts on a counter of its own for a moment).
func giveBack(key string, c *atomic.Int64, n int64) {
	if c == nil {
		return
	}
	if n != 0 {
		bodyBytes.Add(-n)
		c.Add(-n)
	}
	if c.Load() <= 0 {
		addrBytes.CompareAndDelete(key, c)
	}
}

// busyError: the "Lots of players" answer with a short turn, which the page retries by itself.
func busyError() error {
	return apis.NewApiError(http.StatusTooManyRequests, serverTexts["busy"]+" Your turn in 5 s.", nil)
}

// readBody reads e's body in full into memory (main's dtBodyLimit made it rereadable, so the hooks read it again
// from there; a body that isn't gets wrapped), within jsReadBy. It returns the sender's address key and counter and
// this body's bytes, to be given back once the request ends (giveBack), and an error answer: 413 over the route's limit, "busy" past bodyBudget, 400 too slow or broken.
func readBody(e *core.RequestEvent) (string, *atomic.Int64, int64, error) {
	r := e.Request
	if r.ContentLength == 0 || r.Body == nil || r.Body == http.NoBody {
		return "", nil, 0, nil
	}
	ip := r.RemoteAddr // the tests run without an app; the server always has one (RealIP: the proxy's header)
	if e.App != nil {
		ip = e.RealIP()
	} else if h, _, err := net.SplitHostPort(ip); err == nil {
		ip = h
	}
	key, c := addrCounter(ip)
	if _, ok := r.Body.(router.Rereader); !ok {
		r.Body = &router.RereadableReadCloser{ReadCloser: r.Body}
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(jsReadBy)) // best effort: a writer that can't set deadlines (tests) runs without
	w := &budgetWriter{addr: c}
	_, err := io.Copy(w, r.Body) // to EOF: the rereadable body keeps an in-memory copy
	if err == nil {
		_ = rc.SetReadDeadline(time.Time{})
		if rr, ok := r.Body.(router.Rereader); ok {
			rr.Reread() // rewind every layer (PocketBase's own body limit stays at "end of body" until told), so the hooks read it all
		}
		return key, c, w.n, nil
	}
	// a failed read keeps its deadline: closing the body later would otherwise wait for the rest of a slow one
	var tooBig *http.MaxBytesError
	switch {
	case errors.Is(err, errBodyBudget):
		return key, c, w.n, busyError()
	case errors.As(err, &tooBig), errors.Is(err, apis.ErrRequestEntityTooLarge):
		return key, c, w.n, apis.ErrRequestEntityTooLarge
	}
	return key, c, w.n, apis.NewBadRequestError("", nil)
}

// gateFor returns the queue a request waits in, or nil for the paths that aren't gated (above).
func gateFor(method, path string) chan struct{} {
	switch {
	case !strings.HasPrefix(path, "/api/"), path == "/api/health", strings.HasPrefix(path, "/api/realtime"), strings.HasPrefix(path, "/api/backups"),
		path == "/api/oauth2-redirect", portraitPath(method, path), feedbackShotsPath(method, path),
		boardMapPath(method, path), foePicPath(method, path), artPath(method, path):
		return nil
	case strings.HasPrefix(path, "/api/ddb/"):
		return ddbSlots
	}
	return jsSlots
}

// jsGate reads the body (readBody), then waits for a slot (in arrival order: a Go channel serves waiting senders first come, first served), runs
// the request and frees the slot. A player who gives up while waiting takes no slot.
func jsGate(e *core.RequestEvent) error {
	slots := gateFor(e.Request.Method, e.Request.URL.Path)
	if slots == nil {
		return e.Next()
	}
	key, c, n, err := readBody(e) // before the slot, so a slow sender never holds one
	defer giveBack(key, c, n)
	if err != nil {
		return err
	}
	t := time.NewTimer(jsWait)
	defer t.Stop()
	select {
	case slots <- struct{}{}:
	case <-t.C:
		return busyError()
	case <-e.Request.Context().Done():
		return e.Request.Context().Err()
	}
	defer func() { <-slots }()
	return e.Next()
}
