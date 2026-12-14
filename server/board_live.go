// Live marks on a map board: pings and drawn lines (map mode gap 2, #343; spec: the project doc
// claude/map-mode-parity.md, "The four gaps"). Decided (Menno, 24 Nov 21:10): everyone seated draws, lines fade after
// about a minute, the DM clears them all or locks drawing.
//
// Nothing here is stored: no record, no migration. A table's marks live in this process's memory for a minute and
// reach the other open boards over a realtime topic of their own, dt/draw/<table id> (server/realtime_guard.go allows
// it). A restart forgets the lines (they would have faded anyway) and the DM's drawing lock.
//
//	POST /api/board/live {table, k, …}   k "ping" {x, y}: a pulse at a world point (every seated player, the DM, a tablet)
//	                                     k "line" {pts: [x0, y0, x1, y1, …], arrow?}: a free line or an arrow
//	                                     k "clear": the DM wipes every line; k "lock" {on}: the DM stops (or lets) the
//	                                     others draw. Pings aren't drawing: a lock doesn't stop them.
//	                                     k "mine": anyone who may draw removes their own lines early (#407, Menno 26 Nov);
//	                                     "own" is the sender's "by" from their sign-in, never from the body.
//	                                     → {ok, id}. Each goes out at once as {k, id, by, …} on the topic.
//	GET  /api/board/live/{table}         → {locked, ttl, lines}: what a board opening (or coming back online) shows.
//
// Who: whoever may read the table's board (its view rule: the DM, a seated player, a live tablet of the table); everyone
// else gets the board's own 404. "by" is the mark's colour, never a name: "dm", "tablet" or the sender's seated
// character id (the board paints it in that character's ring colour, as on its token).
// Caps, per table in memory: 40 lines at once (the oldest goes first), 256 points a line, coordinates within ±200,000
// world px, an 8 KB body. Per sender and table: 5 pings at once then 2 a second; 12 lines at once then 3 a second.
// The /api/board/ rate limit (240 a minute per address, the board migration) sits in front of all of it.
// Sending: only to clients on the topic whose sign-in still reads the board (checked against the view rule, kept 15 s),
// as server/live_pings.go does for notes. Pinned by board_live_test.go and tools/test/web/e2e-boarddraw.js.
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"regexp"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/pocketbase/tools/security"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

const (
	liveTTL      = 60 * time.Second // a line fades away on the boards and is dropped here
	liveMaxLines = 40               // lines alive on one table's boards at once
	liveMaxPts   = 256              // points in one line
	liveCoord    = 200000.0         // world px either way
	liveBody     = 8 << 10          // bytes in one request
	liveAuthKeep = 15 * time.Second // how long a subscriber's "may read the board" stays known
	liveIdle     = 15 * time.Minute // an unused table's entry goes (one with drawing locked stays 12 h)
)

var tableID = regexp.MustCompile(`^[a-z0-9]{15}$`)

type liveLine struct {
	ID    string    `json:"id"`
	By    string    `json:"by"`
	Pts   []float64 `json:"pts"`
	Arrow bool      `json:"arrow,omitempty"`
	At    int64     `json:"at"` // ms since 1970, server clock
}

// bucket: n tokens, refilled at rate a second up to max.
type bucket struct {
	n    float64
	last time.Time
}

func (b *bucket) take(now time.Time, max, rate float64) bool {
	if b.last.IsZero() {
		b.n = max
	} else {
		b.n = math.Min(max, b.n+now.Sub(b.last).Seconds()*rate)
	}
	b.last = now
	if b.n < 1 {
		return false
	}
	b.n--
	return true
}

type liveTable struct {
	mu      sync.Mutex
	locked  bool
	lockAt  time.Time
	lines   []liveLine
	used    time.Time
	buckets map[string]*bucket   // sender + kind
	readers map[string]time.Time // client id → when it was last seen to read the board
	dead    bool                 // swept (liveSweep): a sender still holding it takes a fresh one (liveHeld, #393)
}

var liveTables sync.Map // table id → *liveTable

func liveOf(table string) *liveTable {
	v, _ := liveTables.LoadOrStore(table, &liveTable{buckets: map[string]*bucket{}, readers: map[string]time.Time{}})
	return v.(*liveTable)
}

// liveHeld: the table's live state, locked (the caller unlocks), never one the sweep has just dropped: before #393 a
// line sent between the look-up and the lock went into a table nobody read any more.
func liveHeld(table string) *liveTable {
	for {
		lt := liveOf(table)
		lt.mu.Lock()
		if !lt.dead {
			return lt
		}
		lt.mu.Unlock()
	}
}

// prune drops faded lines (lt.mu held).
func (lt *liveTable) prune(now time.Time) {
	cut := now.Add(-liveTTL).UnixMilli()
	keep := lt.lines[:0]
	for _, l := range lt.lines {
		if l.At > cut {
			keep = append(keep, l)
		}
	}
	lt.lines = keep
}

// addLine keeps at most liveMaxLines, the oldest going first (lt.mu held).
func (lt *liveTable) addLine(l liveLine) {
	lt.lines = append(lt.lines, l)
	if n := len(lt.lines) - liveMaxLines; n > 0 {
		lt.lines = append(lt.lines[:0:0], lt.lines[n:]...)
	}
}

// dropBy: removes every line drawn as by (k "mine", #407); how many went.
func (lt *liveTable) dropBy(by string) int {
	kept := lt.lines[:0:0]
	for _, l := range lt.lines {
		if l.By != by {
			kept = append(kept, l)
		}
	}
	n := len(lt.lines) - len(kept)
	lt.lines = kept
	return n
}

// livePts: a line's points, checked and rounded to a tenth of a pixel; nil when it isn't one.
func livePts(raw []float64) []float64 {
	if len(raw) < 4 || len(raw)%2 != 0 || len(raw) > 2*liveMaxPts {
		return nil
	}
	out := make([]float64, len(raw))
	for i, v := range raw {
		if math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > liveCoord {
			return nil
		}
		out[i] = math.Round(v*10) / 10
	}
	return out
}

func liveCoordOK(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && math.Abs(v) <= liveCoord
}

// liveID: a mark's id (the boards drop a second copy of one they already drew).
func liveID() string {
	return security.RandomStringWithAlphabet(10, "abcdefghijklmnopqrstuvwxyz0123456789")
}

type liveWho struct {
	board *core.Record
	isDm  bool
	by    string
}

// liveAccess: the table's board, if the signed-in caller may read it; the board's own 404 otherwise.
func liveAccess(e *core.RequestEvent, table string) (liveWho, error) {
	nope := apis.NewNotFoundError("That table isn't there, or you're not seated at it.", nil)
	if !tableID.MatchString(table) || e.Auth == nil {
		return liveWho{}, nope
	}
	board, err := e.App.FindFirstRecordByFilter("boards", "table = {:t}", dbx.Params{"t": table})
	if err != nil {
		return liveWho{}, nope
	}
	info, err := e.RequestInfo()
	if err != nil {
		return liveWho{}, nope
	}
	if ok, _ := e.App.CanAccessRecord(board, info, board.Collection().ViewRule); !ok {
		return liveWho{}, nope
	}
	w := liveWho{board: board}
	if e.Auth.Collection().Name == "board_guests" {
		w.by = "tablet"
		return w, nil
	}
	if t, err := e.App.FindRecordById("tables", table); err == nil && dmLike(e.App, t, e.Auth.Id) { // the DM or co-DM (#292)
		w.isDm, w.by = true, "dm"
		return w, nil
	}
	if m, err := e.App.FindFirstRecordByFilter("memberships", "table = {:t} && user = {:u}", dbx.Params{"t": table, "u": e.Auth.Id}); err == nil {
		w.by = m.GetString("character")
	}
	if !tableID.MatchString(w.by) {
		w.by = "tablet" // seated without a character can't happen; a neutral colour if it ever does
	}
	return w, nil
}

type livePostBody struct {
	Table string    `json:"table"`
	K     string    `json:"k"`
	X     float64   `json:"x"`
	Y     float64   `json:"y"`
	Pts   []float64 `json:"pts"`
	Arrow bool      `json:"arrow"`
	On    bool      `json:"on"`
}

func liveErr(status int, msg string) error { return apis.NewApiError(status, msg, nil) }

// decodeLivePost reads and decodes a /api/board/live JSON body once (capped at liveBody bytes)
// and rewinds the request body so downstream liveAccess (e.RequestInfo) can still inspect it.
func decodeLivePost(e *core.RequestEvent) (livePostBody, error) {
	if e.Request.ContentLength > liveBody {
		return livePostBody{}, liveErr(http.StatusRequestEntityTooLarge, "That drawing is too big.")
	}
	if e.Request.Body == nil {
		return livePostBody{}, apis.NewBadRequestError("board live: bad body", nil)
	}
	raw, err := io.ReadAll(io.LimitReader(e.Request.Body, liveBody+1))
	if err != nil {
		return livePostBody{}, apis.NewBadRequestError("board live: bad body", nil)
	}
	if len(raw) > liveBody {
		return livePostBody{}, liveErr(http.StatusRequestEntityTooLarge, "That drawing is too big.")
	}
	if rr, ok := e.Request.Body.(router.Rereader); ok {
		rr.Reread()
	} else {
		e.Request.Body = io.NopCloser(bytes.NewReader(raw))
	}
	var b livePostBody
	if json.Unmarshal(raw, &b) != nil {
		return livePostBody{}, apis.NewBadRequestError("board live: bad body", nil)
	}
	return b, nil
}

func livePost(e *core.RequestEvent) error {
	b, err := decodeLivePost(e)
	if err != nil {
		return err
	}
	w, err := liveAccess(e, b.Table)
	if err != nil {
		return err
	}
	now := time.Now()
	lt := liveHeld(b.Table)
	lt.used = now
	lt.prune(now)
	take := func(kind string, max, rate float64) bool {
		k := e.Auth.Collection().Name + "/" + e.Auth.Id + "/" + kind
		bk := lt.buckets[k]
		if bk == nil {
			bk = &bucket{}
			lt.buckets[k] = bk
		}
		return bk.take(now, max, rate)
	}
	var msg map[string]any
	id := liveID()
	switch b.K {
	case "ping":
		if !liveCoordOK(b.X) || !liveCoordOK(b.Y) {
			lt.mu.Unlock()
			return apis.NewBadRequestError("board live: bad point", nil)
		}
		if !take("ping", 5, 2) {
			lt.mu.Unlock()
			return liveErr(http.StatusTooManyRequests, "Easy there: one ping at a time.")
		}
		msg = map[string]any{"k": "ping", "id": id, "by": w.by, "x": math.Round(b.X*10) / 10, "y": math.Round(b.Y*10) / 10}
	case "line":
		pts := livePts(b.Pts)
		if pts == nil {
			lt.mu.Unlock()
			return apis.NewBadRequestError("board live: bad line", nil)
		}
		if lt.locked && !w.isDm {
			lt.mu.Unlock()
			return liveErr(http.StatusForbidden, "The DM has locked drawing.")
		}
		if !take("line", 12, 3) {
			lt.mu.Unlock()
			return liveErr(http.StatusTooManyRequests, "Easy there: that's a lot of lines at once.")
		}
		l := liveLine{ID: id, By: w.by, Pts: pts, Arrow: b.Arrow, At: now.UnixMilli()}
		lt.addLine(l)
		msg = map[string]any{"k": "line", "id": id, "line": l, "ttl": liveTTL.Milliseconds()}
	case "mine":
		if !take("mine", 10, 2) {
			lt.mu.Unlock()
			return liveErr(http.StatusTooManyRequests, "Easy there.")
		}
		lt.dropBy(w.by)
		msg = map[string]any{"k": "mine", "id": id, "by": w.by}
	case "clear", "lock":
		if !w.isDm {
			lt.mu.Unlock()
			return liveErr(http.StatusForbidden, "Only the DM can do that.")
		}
		if !take("dm", 10, 2) {
			lt.mu.Unlock()
			return liveErr(http.StatusTooManyRequests, "Easy there.")
		}
		if b.K == "clear" {
			lt.lines = nil
			msg = map[string]any{"k": "clear", "id": id, "by": w.by}
		} else {
			lt.locked, lt.lockAt = b.On, now
			msg = map[string]any{"k": "lock", "id": id, "on": b.On}
		}
	default:
		lt.mu.Unlock()
		return apis.NewBadRequestError("board live: bad k", nil)
	}
	lt.mu.Unlock()
	liveSend(e.App, lt, w.board, b.Table, msg)
	return e.JSON(http.StatusOK, map[string]any{"ok": true, "id": id})
}

func liveGet(e *core.RequestEvent) error {
	table := e.Request.PathValue("table")
	if _, err := liveAccess(e, table); err != nil {
		return err
	}
	lt := liveHeld(table)
	now := time.Now()
	lt.used = now
	lt.prune(now)
	lines := append([]liveLine{}, lt.lines...)
	locked := lt.locked
	lt.mu.Unlock()
	return e.JSON(http.StatusOK, map[string]any{"locked": locked, "ttl": liveTTL.Milliseconds(), "lines": lines, "now": now.UnixMilli()})
}

// liveSend: msg to every client on the table's topic that may still read its board.
func liveSend(app core.App, lt *liveTable, board *core.Record, table string, msg map[string]any) {
	topic := "dt/draw/" + table
	data, _ := json.Marshal(msg)
	lt.mu.Lock() // connections gone or not seen for a while leave the cache (a new id each reconnect)
	for id, at := range lt.readers {
		if now := time.Now(); now.Sub(at) > 4*liveAuthKeep {
			delete(lt.readers, id)
		}
	}
	lt.mu.Unlock()
	rule := board.Collection().ViewRule
	now := time.Now()
	sendAll(subscribers(app, topic, func(c subscriptions.Client, auth *core.Record) bool {
		// a connection whose sign-in went (a tablet's link ended, a sign-out) gets nothing, kept or not (review, #343)
		if auth == nil {
			return false
		}
		lt.mu.Lock()
		seen, known := lt.readers[c.Id()]
		lt.mu.Unlock()
		if !known || now.Sub(seen) > liveAuthKeep {
			info := &core.RequestInfo{Context: core.RequestInfoContextRealtime, Method: "GET", Auth: auth}
			if ok, _ := app.CanAccessRecord(board, info, rule); !ok {
				lt.mu.Lock()
				delete(lt.readers, c.Id())
				lt.mu.Unlock()
				return false
			}
			lt.mu.Lock()
			lt.readers[c.Id()] = now
			lt.mu.Unlock()
		}
		return true
	}), data)
}

// liveSweep: tables nobody has marked for a while go (a locked one after 12 h). The check and the removal happen
// under the table's lock, and the table is marked dead, so a sender that looked it up just before (liveHeld) sees it
// went and takes the fresh one (#393).
func liveSweep(now time.Time) {
	liveTables.Range(func(k, v any) bool {
		lt := v.(*liveTable)
		lt.mu.Lock()
		if now.Sub(lt.used) > liveIdle && (!lt.locked || now.Sub(lt.lockAt) > 12*time.Hour) {
			lt.dead = true
			liveTables.CompareAndDelete(k, lt)
		}
		lt.mu.Unlock()
		return true
	})
}

func boardLiveRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/live", livePost).Bind(apis.RequireAuth("users", "board_guests"))
	r.GET("/api/board/live/{table}", liveGet).Bind(apis.RequireAuth("users", "board_guests"))
}

func registerBoardLive(app core.App) {
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for now := range t.C {
			liveSweep(now)
		}
	}()
}
