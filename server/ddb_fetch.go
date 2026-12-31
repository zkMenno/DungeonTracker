// The D&D Beyond fetcher (#400, Gemini review 26 Nov): one GET to D&D Beyond's public character service, done in Go and
// handed to the JS hooks as $dtDdb.get (bound in main, jsvm OnInit). The guards around it (the pause after a 429, the
// count in flight and its tickets, the per-account allowance) stay in server/pb_hooks/ddb_utils.js ddbFetch; this file
// only makes the fetch itself safe. Why it left $http.send: that one reads the whole answer into memory before our 3 MB
// check could look at it (a 10 MB answer cost 10 MB per request in flight) and follows up to 10 redirects to anywhere.
// Here:
//   - the answer is read through a cap: an answer with a Content-Length over the cap isn't read at all, and any other
//     stops at cap + 1 bytes, so a large answer never sits in memory whole ("tooBig", which the hook turns into
//     "That character is too large");
//   - redirects are never followed: a 3xx comes back as its status, which the hook reports as "D&D Beyond didn't answer";
//   - read-only and anonymous: GET only, no cookie jar, no sign-in, only an accept and our user-agent header, and only
//     paths under /character/v5/ on character-service.dndbeyond.com (DDB_URL: load tests only, never set live);
//   - single-flight: two requests for the same path at the same moment make one fetch and share its answer (a table
//     syncing at once, or a double tap). Each caller parses its own copy of the JSON, so no hook can change another's.
//     A caller that must see D&D Beyond as it is from now on (fresh: the Verify check and the DM check, where the player
//     has just edited the sheet) never joins a fetch already under way; later callers join the fresh one.
//
// Test mode: with DDB_FIXTURES=<dir> set, D&D Beyond is never asked; <dir>/<fixture>.json stands in, read through the
// same cap (a missing file is a 404). fixture is checked here too: digits, <digits>-<digits>, optionally under
// always-prepared/, or party-<digits> (a campaign's shared items).
package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"
)

// ddbBase: where character fetches go (a variable only for ddb_fetch_test.go; DDB_URL overrides it in load tests).
var ddbBase = "https://character-service.dndbeyond.com"

// ddbTimeout: the longest one fetch may take, connect to last byte (as $http.send's 8 s before).
var ddbTimeout = 8 * time.Second

var (
	ddbPathOk    = regexp.MustCompile(`^/character/v5/[A-Za-z0-9/_-]+(\?[A-Za-z0-9=&_-]*)?$`)
	ddbFixtureOk = regexp.MustCompile(`^((always-prepared/)?\d{1,12}(-\d{1,2})?|party-\d{1,12})$`)
	ddbFlight    singleflight.Group
)

// ddbClient never follows a redirect and keeps no cookies.
var ddbClient = &http.Client{
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// ddbAnswer is what one fetch shares with everyone who joined it: the status and the bytes (nil when over the cap).
type ddbAnswer struct {
	status int
	body   []byte
	tooBig bool
}

var errDdbPath = errors.New("ddb: path not allowed")

// readCapped reads r to the end, or stops once it has more than max bytes (tooBig, nothing kept).
func readCapped(r io.Reader, max int64) ([]byte, bool, error) {
	b, err := io.ReadAll(io.LimitReader(r, max+1))
	if err != nil {
		return nil, false, err
	}
	if int64(len(b)) > max {
		return nil, true, nil
	}
	return b, false, nil
}

// ddbFetchOnce does the fetch (or reads the fixture) for path.
func ddbFetchOnce(path, fixture string, max int64) (*ddbAnswer, error) {
	if dir := os.Getenv("DDB_FIXTURES"); dir != "" {
		if !ddbFixtureOk.MatchString(fixture) {
			return nil, errDdbPath
		}
		f, err := os.Open(filepath.Join(dir, filepath.FromSlash(fixture)+".json"))
		if err != nil {
			return &ddbAnswer{status: http.StatusNotFound}, nil
		}
		defer f.Close()
		b, big, err := readCapped(f, max)
		if err != nil {
			return nil, err
		}
		return &ddbAnswer{status: http.StatusOK, body: b, tooBig: big}, nil
	}
	base := ddbBase
	if v := os.Getenv("DDB_URL"); v != "" { // load tests only (tools/test/load-sync.py)
		base = v
	}
	ctx, cancel := context.WithTimeout(context.Background(), ddbTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("accept", "application/json")
	req.Header.Set("user-agent", "DungeonTracker/1.0 (+https://dungeontracker.com)")
	res, err := ddbClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.ContentLength > max {
		return &ddbAnswer{status: res.StatusCode, tooBig: true}, nil
	}
	b, big, err := readCapped(res.Body, max)
	if err != nil {
		return nil, err
	}
	return &ddbAnswer{status: res.StatusCode, body: b, tooBig: big}, nil
}

// ddbGet is $dtDdb.get(path, fixture, maxBytes, fresh) → { statusCode, body, json, tooBig }, the shape the hooks read
// ($http.send's, plus tooBig). json is null when the body isn't JSON. A network failure or a refused path is an error
// (a thrown exception in the hook, which reports "D&D Beyond didn't answer").
func ddbGet(path, fixture string, max int64, fresh bool) (map[string]any, error) {
	if !ddbPathOk.MatchString(path) || strings.Contains(path, "..") || max <= 0 {
		return nil, errDdbPath
	}
	key := path + "|" + strconv.FormatInt(max, 10)
	if fresh {
		ddbFlight.Forget(key) // callers from now on join this fetch, not the older one
	}
	v, err, _ := ddbFlight.Do(key, func() (any, error) { return ddbFetchOnce(path, fixture, max) })
	if err != nil {
		return nil, err
	}
	a := v.(*ddbAnswer)
	// body: the same bytes for every joiner (no hook writes into it; a copy each would double a rush's memory)
	out := map[string]any{"statusCode": a.status, "body": a.body, "json": nil, "tooBig": a.tooBig}
	if a.body == nil {
		out["body"] = []byte{}
	}
	var j any
	if len(a.body) > 0 && json.Unmarshal(a.body, &j) == nil {
		out["json"] = j
	}
	return out, nil
}
