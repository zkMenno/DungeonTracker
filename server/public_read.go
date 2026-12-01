// Signed-out reads of Public sheets (#548, Menno 1 Dec 2026: anyone with the link may look without signing in).
// Since migration 1765100000_public_without_signin.js a Public sheet and its tracker answer to a visitor who isn't
// signed in. Those visitors get their own, tighter per-address limit here: at most publicReadsPerMin record reads a
// minute from one address, an IPv6 address counted as its whole /64 (lineKeys in server/portrait.go; PocketBase's own
// per-IP rules count every IPv6 address on its own). Past it: 429, the sheet page shows its "very busy" message.
// One sheet opened costs 2 or 3 reads (the sheet, its tracker), so ~10 opens a minute from one Wi-Fi.
// Counted: GET on the record routes of characters, play and notes with no account behind the request (an expired or
// bad token counts as none). The collection in the address is looked up the way PocketBase itself does (its name in
// any case, or its id), so /api/collections/CHARACTERS/… or /api/collections/<id>/… count too (#548 review). Signed-in players and the superuser keep PocketBase's limits only. Signed-out visitors
// can't subscribe to live updates at all (server/realtime_guard.go), so a GET is all they can do.
// Pinned by tools/test/web/limits.py (the 429, with the limits on) and public_read_test.go (what counts).
package main

import (
	"net/http"
	"regexp"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
)

const publicReadsPerMin = 30

var (
	publicReadPath = regexp.MustCompile(`^/api/collections/([^/]+)/records(/|$)`)
	publicReadColl = map[string]bool{"characters": true, "play": true, "notes": true}
	publicReadRate = newLimiter(time.Minute)
)

// publicReadCounted: is this request a signed-out record read that the limit counts? find gives a collection's name
// from its name or id as written in the address ("" when there's none): app.FindCachedCollectionByNameOrId.
func publicReadCounted(method, path string, signedIn bool, find func(string) string) bool {
	if signedIn || method != http.MethodGet {
		return false
	}
	m := publicReadPath.FindStringSubmatch(path)
	return m != nil && publicReadColl[find(m[1])]
}

func registerPublicRead(se *core.ServeEvent) {
	se.Router.Bind(&hook.Handler[*core.RequestEvent]{
		Id:       "dtPublicRead",
		Priority: apis.DefaultLoadAuthTokenMiddlewarePriority + 1, // after the token is read: e.Auth is known
		Func: func(e *core.RequestEvent) error {
			find := func(nameOrId string) string {
				if c, err := e.App.FindCachedCollectionByNameOrId(nameOrId); err == nil {
					return c.Name
				}
				return ""
			}
			if limitsOff.Load() || !publicReadCounted(e.Request.Method, e.Request.URL.Path, e.Auth != nil, find) {
				return e.Next()
			}
			if !publicReadRate.ok(time.Now(), []string{lineKeys("", e.RealIP())[1]}, []int{publicReadsPerMin}) {
				return e.Error(http.StatusTooManyRequests, serverTexts["busy"], nil)
			}
			return e.Next()
		},
	})
}
