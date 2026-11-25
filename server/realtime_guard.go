// Which live topics a page may subscribe to (pentest #216, 18 Nov 2026). PocketBase's realtime lets any client
// subscribe to whole collections ("play/*", "characters/*", "notes/*"…), and on every save it checks each such
// subscriber against the collection's rules, one database query each. Nobody gets data they can't read, but 3,000
// such subscriptions from one account made each save cost about 1.5 s of CPU, and 1,400 from nobody signed in about
// half that: a cheap way to slow the whole site to a crawl. The app itself never asks for a whole collection.
//
// So a subscription may only name what the pages really use:
//
//	play/<id>, roll_feeds/<id>, tables/<id>, foe_fights/<id>   one record (web/sheet-boot.js, web/dm.js, web/dm-foes.js)
//	boards/<id>                                                one record: a table's map board (map mode, #243)
//	dt/notes/<id>, dt/party/<campaign>, dt/foes/<id>,
//	dt/handouts/<table id>                                     the app's own pings (server/live_pings.go; handouts #339)
//	dt/draw/<table id>                                         a board's pings and drawn lines (server/board_live.go, #343)
//	PB_CONNECT, @oauth2                                        PocketBase's own (connect, Google/Apple/Discord sign-in)
//
// A board screen (a board_guests session: the central screen or a spectator, #292) narrower still: only what a board
// page listens to, boards/<id>, roll_feeds/<id>, tables/<id>, play/<id> (a seated shared sheet's HP and conditions;
// its rule allows only those), dt/draw/<table> and dt/handouts/<table>. Never the DM's fight, notes, the party log or a
// bestiary, whatever those records' rules would say.
//
// superusers (the dashboard) are left alone; a record topic only when signed in (every rule on those collections needs a player anyway), at most maxSubs topics
// in one request (a sheet uses about five), and one account may have at most perAccountTopic live connections on the
// same topic (a player with the same sheet open on a few phones and tabs; it caps how many rule checks one account can
// make a save cost). A topic may carry PocketBase's "?options=…" (the sheet sends the character as a query).
// Pinned by realtime_guard_test.go and tools/test/web/realtimeguardtest.py.
package main

import (
	"net/http"
	"regexp"
	"strings"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

const (
	maxSubs         = 20 // topics in one subscribe request
	perAccountTopic = 8  // live connections of one account on the same topic
)

var (
	recordTopic = regexp.MustCompile(`^(?:play|roll_feeds|tables|foe_fights|boards)/[a-z0-9]{15}$|^dt/(?:notes|foes|handouts|draw)/[a-z0-9]{15}$|^dt/party/[0-9]{1,20}$`)
	openTopics  = map[string]bool{"PB_CONNECT": true, "@oauth2": true}
	guestTopic  = regexp.MustCompile(`^(?:boards|roll_feeds|tables|play)/[a-z0-9]{15}$|^dt/(?:handouts|draw)/[a-z0-9]{15}$`)
)

// topicBase: a topic without PocketBase's "?options=…".
func topicBase(t string) string {
	if i := strings.IndexByte(t, '?'); i >= 0 {
		return t[:i]
	}
	return t
}

// topicAllowed: whether a client signed in (or not) may subscribe to topic t.
func topicAllowed(t string, signedIn bool) bool {
	b := topicBase(t)
	return openTopics[b] || (signedIn && recordTopic.MatchString(b))
}

// guardSubscribe: the OnRealtimeSubscribeRequest hook (see the header). A topic no page ever asks for (a whole
// collection, another collection, an odd id, a topic named twice) refuses the request. A topic that is only out of reach
// right now (a record topic after the sign-in ran out, or one more connection past perAccountTopic) is dropped and the
// rest still subscribe: the PocketBase SDK sends every topic again with each later subscribe, so refusing would cost
// that tab all its live updates until it reloads (independent review, #216).
func guardSubscribe(e *core.RealtimeSubscribeRequestEvent) error {
	if e.HasSuperuserAuth() {
		return e.Next() // the dashboard (/_/, behind the server's own password) may watch what it likes
	}
	if len(e.Subscriptions) > maxSubs {
		return apis.NewApiError(http.StatusBadRequest, "Too many live topics.", nil)
	}
	seen := map[string]bool{}
	for _, t := range e.Subscriptions {
		b := topicBase(t)
		// "play/<id>?x=1", "?x=2"…: each spelling would cost its own rule check on every save (review, #216)
		if !topicAllowed(t, true) || seen[b] {
			return apis.NewApiError(http.StatusForbidden, "That live topic isn't available.", nil)
		}
		seen[b] = true
	}
	var mine []subscriptions.Client // this account's other live connections, read once
	if e.Auth != nil {
		for _, c := range e.App.SubscriptionsBroker().Clients() {
			if c == e.Client || c.IsDiscarded() {
				continue
			}
			if a, _ := c.Get(apis.RealtimeClientAuthKey).(*core.Record); a != nil && a.Id == e.Auth.Id && a.Collection().Id == e.Auth.Collection().Id {
				mine = append(mine, c)
			}
		}
	}
	guest := e.Auth != nil && e.Auth.Collection().Name == "board_guests"
	keep := e.Subscriptions[:0:0]
	for _, t := range e.Subscriptions {
		b := topicBase(t)
		if !topicAllowed(t, e.Auth != nil) {
			continue // signed out (an expired sign-in): nothing to read there anyway
		}
		if guest && !openTopics[b] && !guestTopic.MatchString(b) {
			continue // a board screen: only the board's own topics (#292); dropped, not refused, as an out-of-reach topic
		}
		if !openTopics[b] {
			n := 0
			for _, c := range mine {
				if hasTopic(c.Subscriptions(), b) {
					n++
				}
			}
			if n >= perAccountTopic {
				continue
			}
		}
		keep = append(keep, t)
	}
	e.Subscriptions = keep
	return e.Next()
}

// hasTopic: subs (a client's subscriptions, each maybe with "?options=…") holds topic base.
func hasTopic(subs map[string]subscriptions.SubscriptionOptions, base string) bool {
	for k := range subs {
		if topicBase(k) == base {
			return true
		}
	}
	return false
}

func registerRealtimeGuard(app core.App) {
	app.OnRealtimeSubscribeRequest().BindFunc(guardSubscribe)
}
