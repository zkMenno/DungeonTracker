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
// A slow upload mustn't hold a slot: once in, a request has jsReadBy to finish sending its body (a 512 KB sheet on a
// slow phone line takes about 3 s), after which reading it fails and the slot frees (review of #213: otherwise 32
// trickled posts could stop every save for minutes).
// Not gated: paths outside /api/ (AppInfra's health check, GET /health, and the pages), /api/health,
// /api/realtime (an open sheet's live connection lasts as long as the sheet is open and runs no hook per message),
// /api/backups (superusers, the dashboard) and the routes that run no JS: the social sign-in landing
// (/api/oauth2-redirect) and the Go upload routes for own portraits and feedback screenshots, which have their own caps.
package main

import (
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// Measured on 18 Nov 2026 (tools/test/load-sync.py): 32 and 64 kept 1,000 syncs at once under 520 MB with every
// player served in about 30 s, and 200 at once about as fast as before.
const (
	jsAtOnce  = 32 // saves, lists and every other API request running hooks at once
	ddbAtOnce = 64 // D&D Beyond reads (fetches and tickets) at once
)

// jsReadBy: how long a request in a slot has to finish sending its body (a variable only for js_gate_test.go).
var jsReadBy = 15 * time.Second

// jsWait: the longest a request waits for a slot before a 429 (a variable only so js_gate_test.go can shorten it).
var jsWait = 20 * time.Second

var jsSlots, ddbSlots = make(chan struct{}, jsAtOnce), make(chan struct{}, ddbAtOnce)

// gateFor returns the queue a request waits in, or nil for the paths that aren't gated (above).
func gateFor(method, path string) chan struct{} {
	switch {
	case !strings.HasPrefix(path, "/api/"), path == "/api/health", strings.HasPrefix(path, "/api/realtime"), strings.HasPrefix(path, "/api/backups"),
		path == "/api/oauth2-redirect", portraitPath(method, path), feedbackShotsPath(method, path):
		return nil
	case strings.HasPrefix(path, "/api/ddb/"):
		return ddbSlots
	}
	return jsSlots
}

// jsGate waits for a slot (in arrival order: a Go channel serves waiting senders first come, first served), runs
// the request and frees the slot. A player who gives up while waiting takes no slot.
func jsGate(e *core.RequestEvent) error {
	slots := gateFor(e.Request.Method, e.Request.URL.Path)
	if slots == nil {
		return e.Next()
	}
	t := time.NewTimer(jsWait)
	defer t.Stop()
	select {
	case slots <- struct{}{}:
	case <-t.C:
		return apis.NewApiError(http.StatusTooManyRequests, serverTexts["busy"]+" Your turn in 5 s.", nil)
	case <-e.Request.Context().Done():
		return e.Request.Context().Err()
	}
	defer func() { <-slots }()
	if e.Request.ContentLength != 0 && e.Request.Body != nil && e.Request.Body != http.NoBody {
		// best effort: a writer that can't set deadlines (tests) just runs without one
		_ = http.NewResponseController(e.Response).SetReadDeadline(time.Now().Add(jsReadBy))
	}
	return e.Next()
}
