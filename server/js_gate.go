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
// The pool is sized to both plus room for what runs outside them, so a rush never builds fresh engines. A request
// that waits longer than jsWait is answered 429 with the same "Lots of players" text and a short turn, which the
// page retries by itself (busyRetry in web/sw-register.js; a save keeps the change and tries again).
// Not gated: /api/health (AppInfra's health check must answer at once, or a busy server would be restarted),
// /api/realtime (an open sheet's live connection lasts as long as the sheet is open and runs no hook per message) and
// /api/backups (superusers, the dashboard).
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

// jsWait: the longest a request waits for a slot before a 429 (a variable only so js_gate_test.go can shorten it).
var jsWait = 20 * time.Second

var jsSlots, ddbSlots = make(chan struct{}, jsAtOnce), make(chan struct{}, ddbAtOnce)

// gateFor returns the queue a request waits in, or nil for the paths that aren't gated (above).
func gateFor(path string) chan struct{} {
	switch {
	case !strings.HasPrefix(path, "/api/"), path == "/api/health", strings.HasPrefix(path, "/api/realtime"), strings.HasPrefix(path, "/api/backups"):
		return nil
	case strings.HasPrefix(path, "/api/ddb/"):
		return ddbSlots
	}
	return jsSlots
}

// jsGate waits for a slot (in arrival order: a Go channel serves waiting senders first come, first served), runs
// the request and frees the slot. A player who gives up while waiting takes no slot.
func jsGate(e *core.RequestEvent) error {
	slots := gateFor(e.Request.URL.Path)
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
	return e.Next()
}
