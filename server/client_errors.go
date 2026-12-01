// Script errors on players' devices, reported to our server log (#459, break-it B finding 3, Menno 28 Nov 2026).
// Before this a script error in a player's browser reached nobody: the sheet could hang on "Reading D&D Beyond…" with
// two errors in its console and we'd never know. web/error-report.js now sends each new error once.
//
// What one report may hold, and nothing else (the Privacy page says so, legal.json stored.errors*):
//   - the error's text, at most 300 characters, scrubbed again here: email addresses, web addresses, paths (/x/…),
//     quoted text (a browser quotes what it couldn't read: a name, a note), IP addresses, JWT-like tokens and runs of
//     32+ token characters (#501), and runs of 4 or more digits (a D&D Beyond
//     id) are taken out;
//   - which kind of page it was ("/sheet", "/dm", never which sheet: the same kinds web/stats.js sends);
//   - where in our scripts (file name and line, e.g. "sheet-boot.js:212"), scrubbed the same way;
//   - the browser and its major version and the system ("Chrome 131, Android"), read here from the User-Agent.
//
// No account, name, address or IP is written: the entry is a log line of its own (level warn, so the log keeps it:
// settings logs.minLevel 4), kept as long as the server logs (logs.maxDays 5). The request itself (204) is an info
// line the log doesn't keep.
//
// Limits: 10 reports a minute per address (an IPv6 /64 counts as one) and 120 a minute in all; past either the report
// is dropped silently (the page doesn't care). The same line (page, where, error) is written once per 10 minutes, so
// a thousand players hitting one bug, or one sender from many addresses, add one line, not thousands. The per-address count is off on a local test server like the other
// per-address limits (limitsOff, server/limits_switch.go); the overall one always holds. The page itself sends at most
// 5 a load. Pinned by client_errors_test.go (scrubbing, kinds, limits) and tools/test/web/errorreporttest.js.
package main

import (
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	clientErrPath    = "/api/client-error"
	clientErrMaxBody = 4 << 10 // a report is a few hundred bytes
	clientErrPerAddr = 10      // a minute
	clientErrAll     = 120     // a minute, every address together
	clientErrSame    = 10      // minutes the same line (page, where, error) is written once
)

// the page kinds a report may name (web/error-report.js kind(), as web/stats.js); clean addresses since #526, the old
// "/dm.html" kinds still taken from pages a device loaded before that update
var clientErrKinds = map[string]bool{"/": true, "/sheet": true, "/dm": true, "/board": true, "/tablet": true, "/try": true,
	"/help": true, "/legal": true, "/admin": true, "/404": true, "/other": true,
	"/dm.html": true, "/try.html": true, "/help.html": true, "/legal.html": true, "/admin.html": true, "/404.html": true}

var (
	reEmail  = regexp.MustCompile(`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`)
	reURL    = regexp.MustCompile(`(?i)\b(?:https?|wss?|blob|data):[^\s'"()<>]*`)
	reDigits = regexp.MustCompile(`\d{4,}`)
	// a JWT (PocketBase's sign-in and file tokens: "eyJ…" header, "." payload, "." signature), whole or cut short, and
	// any other unbroken run of 32+ token characters (a signature alone, a key)
	reToken = regexp.MustCompile(`eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?|\b[A-Za-z0-9_-]{32,}`)
	reIP4   = regexp.MustCompile(`\b(?:\d{1,3}\.){3}\d{1,3}\b`)
	// IPv6: eight groups, or any shorter form with "::"; it must stand alone (not inside a word like Foo::bar, and a time
	// such as 12:30 has neither eight groups nor "::")
	reIP6    = regexp.MustCompile(`(?i)(^|[^0-9a-z:.])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4}::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4})($|[^0-9a-z:])`)
	reQuoted = regexp.MustCompile("(^|[^\\pL])(?:\"[^\"]*\"|'[^']*'|“[^”]*”|‘[^’]*’|`[^`]*`)") // a ' after a letter is an apostrophe (Couldn't), not a quote
	rePath   = regexp.MustCompile(`(?:[A-Za-z0-9.-]*)?/[^\s'"()<>,;]+`)
	reCtl    = regexp.MustCompile(`[\x00-\x1f\x7f]+`)
	reWhere  = regexp.MustCompile(`[^A-Za-z0-9._:/-]`)
)

// scrubErr: the text with emails, web addresses, IP addresses, tokens and long numbers taken out, control characters made spaces, at most n
// characters (whole characters, never half of one).
func scrubErr(s string, n int) string {
	s = reEmail.ReplaceAllString(s, "[email]")
	s = reURL.ReplaceAllString(s, "[link]")
	s = reToken.ReplaceAllString(s, "[token]")    // a token in an error is a way in (#501 item 2)
	s = reIP4.ReplaceAllString(s, "[ip]")         // an address says where a player is (#501 item 2)
	s = reIP6.ReplaceAllString(s, "${1}[ip]${2}") // twice: each match takes the space or comma after it, so the
	s = reIP6.ReplaceAllString(s, "${1}[ip]${2}") // address right after ("fe80::1 fe80::2") is only seen the second time
	s = reQuoted.ReplaceAllString(s, `${1}"…"`)   // a browser quotes what it couldn't read: a name, a note (review of #459)
	s = rePath.ReplaceAllString(s, "[path]")      // an address without https:// still holds a username (/pipm/123456)
	s = reDigits.ReplaceAllString(s, "#")
	s = strings.TrimSpace(reCtl.ReplaceAllString(s, " "))
	if r := []rune(s); len(r) > n {
		s = string(r[:n])
	}
	return s
}

// scrubWhere: "file.js:12:5" with only the file's own name (no address, folder or query), then letters, digits and
// . _ : - kept.
var reLineCol = regexp.MustCompile(`(:\d{1,7}){1,2}$`)

func scrubWhere(s string) string {
	pos := reLineCol.FindString(s)
	file := strings.TrimSuffix(s, pos)
	if i := strings.IndexAny(file, "?#"); i >= 0 {
		file = file[:i]
	}
	if i := strings.LastIndex(file, "/"); i >= 0 {
		file = file[i+1:]
	}
	file = reDigits.ReplaceAllString(reWhere.ReplaceAllString(file, ""), "#")
	return scrubErr(file, 60) + pos
}

var (
	reFirefox = regexp.MustCompile(`Firefox/(\d+)`)
	reEdge    = regexp.MustCompile(`Edg(?:A|iOS)?/(\d+)`)
	reChrome  = regexp.MustCompile(`(?:Chrome|CriOS)/(\d+)`)
	reSafari  = regexp.MustCompile(`Version/(\d+)[.\d]* (?:Mobile/\S+ )?Safari/`)
)

// browserOf: "Chrome 131, Android" from a User-Agent: the browser's name and major version and the system, nothing
// finer (no device model or build).
func browserOf(ua string) string {
	name := "other"
	if m := reFirefox.FindStringSubmatch(ua); m != nil {
		name = "Firefox " + m[1]
	} else if m := reEdge.FindStringSubmatch(ua); m != nil {
		name = "Edge " + m[1]
	} else if m := reChrome.FindStringSubmatch(ua); m != nil {
		name = "Chrome " + m[1]
	} else if m := reSafari.FindStringSubmatch(ua); m != nil {
		name = "Safari " + m[1]
	}
	sys := "other"
	switch {
	case strings.Contains(ua, "Android"):
		sys = "Android"
	case strings.Contains(ua, "iPhone"), strings.Contains(ua, "iPad"):
		sys = "iOS"
	case strings.Contains(ua, "Windows"):
		sys = "Windows"
	case strings.Contains(ua, "Mac OS X"), strings.Contains(ua, "Macintosh"):
		sys = "macOS"
	case strings.Contains(ua, "CrOS"):
		sys = "ChromeOS"
	case strings.Contains(ua, "Linux"):
		sys = "Linux"
	}
	return name + ", " + sys
}

// the counters: reports per address in the last minute, and every report in the last minute
var clientErrRate = struct {
	sync.Mutex
	at    map[string][]time.Time
	all   []time.Time
	swept time.Time
}{at: map[string][]time.Time{}}

// clientErrOK: may this address send a report now? Counts it if so.
func clientErrOK(addr string, now time.Time) bool {
	clientErrRate.Lock()
	defer clientErrRate.Unlock()
	recent := func(ts []time.Time) []time.Time {
		keep := ts[:0]
		for _, t := range ts {
			if now.Sub(t) < time.Minute {
				keep = append(keep, t)
			}
		}
		return keep
	}
	clientErrRate.all = recent(clientErrRate.all)
	if len(clientErrRate.all) >= clientErrAll {
		return false
	}
	if now.Sub(clientErrRate.swept) > time.Minute { // forget idle addresses once a minute
		clientErrRate.swept = now
		for k, ts := range clientErrRate.at {
			if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= time.Minute {
				delete(clientErrRate.at, k)
			}
		}
	}
	if !limitsOff.Load() {
		mine := recent(clientErrRate.at[addr])
		if len(mine) >= clientErrPerAddr {
			clientErrRate.at[addr] = mine
			return false
		}
		clientErrRate.at[addr] = append(mine, now)
	}
	clientErrRate.all = append(clientErrRate.all, now)
	return true
}

// the lines written lately (page|where|error → when), to write each once per clientErrSame minutes; at most 1,000 kept
var clientErrSeen = struct {
	sync.Mutex
	at map[string]time.Time
}{at: map[string]time.Time{}}

// clientErrNew: true if this line wasn't written in the last clientErrSame minutes (and marks it written).
func clientErrNew(line string, now time.Time) bool {
	clientErrSeen.Lock()
	defer clientErrSeen.Unlock()
	if t, ok := clientErrSeen.at[line]; ok && now.Sub(t) < clientErrSame*time.Minute {
		return false
	}
	if len(clientErrSeen.at) >= 1000 {
		for k, t := range clientErrSeen.at {
			if now.Sub(t) >= clientErrSame*time.Minute {
				delete(clientErrSeen.at, k)
			}
		}
		if len(clientErrSeen.at) >= 1000 {
			clientErrSeen.at = map[string]time.Time{}
		}
	}
	clientErrSeen.at[line] = now
	return true
}

// clientErrorPath: the report route (js_gate.go gateFor: it needs no JS slot)
func clientErrorPath(method, path string) bool {
	return method == http.MethodPost && path == clientErrPath
}

func clientErrorRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST(clientErrPath, func(e *core.RequestEvent) error {
		var in struct {
			M string `json:"m"`
			K string `json:"k"`
			W string `json:"w"`
		}
		raw, err := io.ReadAll(http.MaxBytesReader(e.Response, e.Request.Body, clientErrMaxBody))
		if err != nil || json.Unmarshal(raw, &in) != nil {
			return e.NoContent(http.StatusBadRequest)
		}
		msg := scrubErr(in.M, 300)
		if msg == "" {
			return e.NoContent(http.StatusBadRequest)
		}
		if !clientErrOK(lineKeys("", e.RealIP())[1], time.Now()) {
			return e.NoContent(http.StatusNoContent) // over a limit: dropped without a word (and without a log line)
		}
		kind := in.K
		if !clientErrKinds[kind] {
			kind = "/other"
		}
		where, browser := scrubWhere(in.W), browserOf(e.Request.UserAgent())
		if !clientErrNew(kind+"|"+where+"|"+msg, time.Now()) {
			return e.NoContent(http.StatusNoContent)
		}
		e.App.Logger().Warn("client error", "page", kind, "where", where, "browser", browser, "error", msg)
		return e.NoContent(http.StatusNoContent)
	})
}
