// Twin requests: the same request twice from the same sender, by a double-click, a retry whose first answer got lost, or
// a browser sending a POST again (29 Dec 2026; tools/test/web/twicetest.py fires every write twice). Before this, two
// "make a table" in the same moment made two tables, two "sign out everywhere" left one page with a dead sign-in, and
// two "new code" showed the DM a code that had already stopped working.
// For the routes in twinRoutes the second one doesn't run: it waits for the first and gets the same answer. A first
// that fails counts for nothing: the second then runs as usual. "Again" routes also give the stored answer for twinFor
// after the first is done; the others (their answer signs someone in or is a new code, or they set something) only while the first
// still runs, so a one-time code stays one-time, no token is kept, and a press after the answer is always done.
// The same request means: the same account (signed out: the same address and browser), method, address and body, byte for byte. The
// stored answer goes as soon as that account sends any other write, or anyone's write names an id in it (the same table, or
// the thing just made): "add, someone deletes it, add again" adds again. And it is only for making something new: a body
// with an id changes a thing, so it is joined only while the first runs.
// A list, not every write: a write that sets something (a door open, closed, open; a token moved there and back) must run
// each time, a POST that reads must read anew, and each press of a roll, HP, Undo or a mirror tap counts.
// In memory, for this one server (one container, as the rate limits); a restart forgets at most a second of it.
// Called by jsGate (server/js_gate.go) once the body is read and before a slot is taken: a waiting twin holds none.
// (/api/patreon/finish, which skips the gate, calls it itself.)
// Picture uploads read their body themselves (portrait.go bodyFirst): two at once are already held to one by joinLine (the
// second gets "busy"), and twinUploads gives the stored answer to one sent again right after.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// twinFor: how long an answer is given again. A double-click is under half a second; pressing the same button twice on
// purpose, with the very same words, takes longer than this.
const twinFor = time.Second

// twinMax: an answer over this isn't kept (the largest, a full board, is a few hundred KB).
const twinMax = 2 << 20

type twinRoute struct {
	path  *regexp.Regexp // "POST /api/…"
	ops   string         // the body's op must be one of these ("add save"); "" = any body
	again bool           // also after the first is done, for twinFor
}

var twinRoutes = func() (out []twinRoute) {
	add := func(path, ops string, again bool) {
		out = append(out, twinRoute{regexp.MustCompile("^" + path + "$"), ops, again})
	}
	const id = "[a-z0-9]{15}"
	add("POST /api/(tables|npcs|gifts|gifts/take|homebrew|homebrew/"+id+"/give|board/handout-npc)", "", true)
	add("POST /api/journal", "add", true)
	add("POST /api/chests", "save", true)
	add("POST /api/board/(fx|cover)", "place", true)
	add("POST /api/board/cards", "add", true)
	add("POST /api/board/handout", "note art npc", true)
	add("POST /api/board/scene", "save", true)
	add("POST /api/board/sticker", "put", true)
	add("POST /api/patreon/finish", "", true)
	add("POST /api/collections/feedback/records", "", true)
	// only while the first runs: the answer carries a sign-in, or a new code (asked again later, it's meant: the older one ends)
	add("POST /api/account/(confirm|first-password|signout-all|remove-password)", "", false)
	add("POST /api/collections/users/(auth-with-otp|request-otp)", "", false)
	add("POST /api/(tables/code|board/link|board/join)", "", false)
	// …or it sets something someone else may have changed back meanwhile (staff unshare a sheet its owner just shared again):
	// each action once in the log. Not the sign-in, the app and recovery codes or staff changes (one app code each)
	add("(POST|DELETE) /api/admin/(feedback|users|characters|art|notify|previews)(/.*)?", "", false)
	return
}()

// twinUpload: the picture uploads that make something new each time (the others replace one picture).
var twinUpload = regexp.MustCompile(`^POST /api/(board/map/[a-z0-9]{15}|board/map/sticker|board/handout-pic/[a-z0-9]{15}|feedback/shots|admin/art/candidate)$`)

type twin struct {
	key    string
	done   chan struct{} // closed when the first has answered
	ok     bool          // it worked: status, ctype and body hold its answer
	status int
	ctype  string
	body   []byte
	sent   []byte   // the request's body
	ids    []string // every record id in what was sent and answered, for forgetTwins
}

var (
	twinMu   sync.Mutex
	twinRuns = map[string]*twin{} // running now, by key
	twinLast = map[string]*twin{} // each sender's last finished one, for twinFor
)

// twinWho: the account, or signed out the address and browser
func twinWho(e *core.RequestEvent) string {
	if e.Auth != nil {
		return e.Auth.Collection().Id + "/" + e.Auth.Id
	}
	ip := e.Request.RemoteAddr // (as readBody: the Go tests run without an app)
	if e.App != nil {
		ip = e.RealIP()
	} else if h, _, err := net.SplitHostPort(ip); err == nil {
		ip = h
	}
	return "-" + lineKeys("", ip)[1] + " " + e.Request.UserAgent()
}

func twinKey(e *core.RequestEvent, who string, sum []byte) string {
	return who + " " + e.Request.Method + " " + e.Request.URL.RequestURI() + " " + hex.EncodeToString(sum)
}

var recordId = regexp.MustCompile(`\b[a-z0-9]{15}\b`)

// forgetTwins: who sends a write, so their stored answer goes, and everyone's that names a table or thing this write names
func forgetTwins(e *core.RequestEvent, who string) {
	twinMu.Lock()
	delete(twinLast, who)
	none := len(twinLast) == 0
	twinMu.Unlock()
	if none {
		return
	}
	at := append(bodyOf(e), " "+e.Request.URL.RequestURI()...)
	twinMu.Lock()
	defer twinMu.Unlock()
	for w, t := range twinLast {
		for _, id := range t.ids {
			if bytes.Contains(at, []byte(id)) {
				delete(twinLast, w)
				break
			}
		}
	}
}

// bodyOf: the request's body, already in memory, rewound for the handler
func bodyOf(e *core.RequestEvent) (b []byte) {
	if rr, ok := e.Request.Body.(router.Rereader); ok {
		b, _ = io.ReadAll(e.Request.Body)
		rr.Reread()
	}
	return
}

// keepTwin: t worked; the same request gets its answer for twinFor (twinMu held)
func keepTwin(who string, t *twin) {
	t.ids = recordId.FindAllString(t.key+" "+string(t.sent)+" "+string(t.body), -1)
	twinLast[who] = t
	time.AfterFunc(twinFor, func() {
		twinMu.Lock()
		if twinLast[who] == t {
			delete(twinLast, who)
		}
		twinMu.Unlock()
	})
}

func (t *twin) answer(e *core.RequestEvent) error {
	if t.status == http.StatusNoContent {
		return e.NoContent(t.status)
	}
	return e.Blob(t.status, t.ctype, t.body)
}

// twinWriter keeps a copy of the answer as it goes out
type twinWriter struct {
	http.ResponseWriter
	status int
	buf    bytes.Buffer
	big    bool
}

func (w *twinWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *twinWriter) WriteHeader(s int) {
	if w.status == 0 {
		w.status = s
	}
	w.ResponseWriter.WriteHeader(s)
}
func (w *twinWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	if w.big = w.big || w.buf.Len()+len(b) > twinMax; !w.big {
		w.buf.Write(b)
	}
	return w.ResponseWriter.Write(b)
}

// runTwin runs the request and keeps its answer in t
func runTwin(e *core.RequestEvent, t *twin, next func() error) error {
	was, w := e.Response, &twinWriter{ResponseWriter: e.Response}
	e.Response = w
	err := next()
	e.Response = was
	if t.ok = err == nil && !w.big && w.status >= 200 && w.status < 300; t.ok {
		t.status, t.ctype, t.body = w.status, w.Header().Get("Content-Type"), w.buf.Bytes()
	}
	return err
}

// twinOf: the listed route this request is for (nil: none), whether its answer is given again after it's done, and the body.
func twinOf(e *core.RequestEvent) (r *twinRoute, again bool, body []byte) {
	at := e.Request.Method + " " + e.Request.URL.Path
	for i := range twinRoutes {
		r = &twinRoutes[i]
		if !r.path.MatchString(at) {
			continue
		}
		body = bodyOf(e)
		var b struct {
			Op string `json:"op"`
			Id any    `json:"id"`
			St struct {
				Id any `json:"id"`
			} `json:"st"` // a sticker's
		}
		bad := json.Unmarshal(body, &b) != nil
		if r.ops != "" && (bad || b.Op == "" || !strings.Contains(" "+r.ops+" ", " "+b.Op+" ")) {
			return nil, false, nil
		}
		made := !bad && (b.Id == nil || b.Id == "") && (b.St.Id == nil || b.St.Id == "") // no id: it makes something
		return r, r.again && made, body
	}
	return nil, false, nil
}

// twins runs a gated request through next, or gives a twin the first one's answer.
func twins(e *core.RequestEvent, next func() error) error {
	if e.Request.Method == http.MethodGet || e.Request.Method == http.MethodHead {
		return next()
	}
	who := twinWho(e)
	r, again, body := twinOf(e)
	if r == nil {
		forgetTwins(e, who)
		return next()
	}
	sum := sha256.Sum256(body)
	key := twinKey(e, who, sum[:])
	for {
		twinMu.Lock()
		if t := twinLast[who]; t != nil && t.key == key {
			twinMu.Unlock()
			return t.answer(e)
		}
		first := twinRuns[key]
		if first == nil {
			t := &twin{key: key, done: make(chan struct{}), sent: body}
			twinRuns[key] = t
			twinMu.Unlock()
			forgetTwins(e, who)
			defer func() { // also when the handler panics: nobody may wait for ever
				twinMu.Lock()
				delete(twinRuns, key)
				if t.ok && again {
					keepTwin(who, t)
				}
				twinMu.Unlock()
				close(t.done)
			}()
			return runTwin(e, t, next)
		}
		twinMu.Unlock()
		select {
		case <-first.done:
		case <-e.Request.Context().Done():
			return e.Request.Context().Err()
		}
		if first.ok {
			return first.answer(e)
		}
		// the first failed: this one runs (or waits for the next twin that does)
	}
}

// ── Picture uploads ──────────────────────────────────────────────────────────────────────────────────────────
const twinWhoKey, twinIsKey = "dtTwinWho", "dtTwinIs"

// errTwin: bodyFirst found the same picture sent a moment ago; twinUploads gives that answer
type errTwin struct{ t *twin }

func (errTwin) Error() string { return "a twin upload" }

func twinUploads(e *core.RequestEvent) error {
	if !twinUpload.MatchString(e.Request.Method + " " + e.Request.URL.Path) {
		return e.Next()
	}
	who, t := twinWho(e), &twin{}
	e.Set(twinWhoKey, who)
	err := runTwin(e, t, e.Next)
	if tw, ok := err.(errTwin); ok {
		return tw.t.answer(e)
	}
	if t.key, _ = e.Get(twinIsKey).(string); t.ok && t.key != "" {
		twinMu.Lock()
		keepTwin(who, t)
		twinMu.Unlock()
	}
	return err
}

// twinBody: the upload's body is in (sum: its hash). The browser makes up a new form boundary for each upload, so the same
// picture put up twice on purpose is never a twin; the same request sent again by the browser or the network is.
func twinBody(e *core.RequestEvent, sum []byte) error {
	who, ok := e.Get(twinWhoKey).(string)
	if !ok {
		return nil
	}
	key := twinKey(e, who, sum)
	twinMu.Lock()
	defer twinMu.Unlock()
	if t := twinLast[who]; t != nil && t.key == key {
		return errTwin{t}
	}
	delete(twinLast, who)
	e.Set(twinIsKey, key)
	return nil
}
