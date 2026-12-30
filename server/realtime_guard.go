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
//	dt/handouts/<table id>, dt/cards/<board id>                the app's own pings (server/live_pings.go; handouts #339, cards #697)
//	dt/chests/<table id>                                       a table's treasure chests (live_pings.go, #297; not a board screen's)
//	dt/draw/<table id>                                         a board's pings and drawn lines (server/board_live.go, #343)
//	PB_CONNECT, @oauth2                                        PocketBase's own (connect, Google/Apple/Discord/Twitch sign-in; sign-in only from our own pages)
//
// A board screen (a board_guests session: the central screen or a spectator, #292) narrower still: only what a board
// page listens to, boards/<id>, roll_feeds/<id>, tables/<id>, dt/draw/<table>, dt/handouts/<table> and dt/cards/<board>. Never a sheet's
// tracker (play: since #381 a screen reads every seat from the board's party summary and opens no sheet, so #410
// took play/ off its list), the DM's fight, notes, the party log or a bestiary, whatever those records' rules would say.
//
// superusers (the dashboard) are left alone; a record topic only when signed in (every rule on those collections needs a player anyway), at most maxSubs topics
// in one request (a sheet uses about five), and one account may have at most perAccountTopic live connections on the
// same topic (a player with the same sheet open on a few phones and tabs; it caps how many rule checks one account can
// make a save cost). A topic may carry PocketBase's "?options=…" (the sheet sends the character as a query).
// Pinned by realtime_guard_test.go and tools/test/web/realtimeguardtest.py.
//
// How many live connections may be open (Gemini review 26 Nov, #387): the topics are capped above, the connections
// weren't, and each open one costs the server a little memory (about 50 KB, the 8 Nov speed review) and Caddy a
// connection. guardConnect refuses a new one past rtAll on the whole site or rtPerAddr from one address (an IPv6
// address as its /64, lineKeys in portrait.go), and tighter for connections no one has signed into yet: past
// rtAnonPerAddr of those from one address, and, once the site holds rtAnonAll of them, past rtAnonBusy from one address
// (an address of players has one or two at a time; a cap on the site alone would refuse everyone, as every connection
// opens anonymous). A connection opens signed out and is signed into by its first
// subscribe a moment later (the browser can't send the sign-in with it), so a page of ours is anonymous for about a
// second, a sign-in screen (@oauth2) a little longer; anything else holding an anonymous connection open isn't one of our
// pages. One account may sign into at most perAccountConns connections (guardSubscribe): without it, one free account
// signing in 600 connections from each of five addresses filled rtAll and shut everyone's live updates off
// (independent review, #387); a connection refused there stays bare, so the bare caps hold it. So a crowd on one
// convention Wi-Fi, signed in, fits (rtPerAddr), and one address opening hundreds of bare
// connections is refused at rtAnonPerAddr. A refused page gets the "busy" answer; the PocketBase SDK connects again by
// itself a moment later. realtime_guard_test.go pins it (TestRealtimeConnCaps).
package main

import (
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

const (
	maxSubs         = 20 // topics in one subscribe request
	perAccountTopic = 8  // live connections of one account on the same topic
	perAccountConns = 24 // live connections one account may sign into (a player's phones, tabs, board and DM screens)
)

// Live connections open at once (see the header). Variables only for the tests.
var (
	rtAll         = 3000 // on the whole site: about 150 MB at 50 KB each, inside the container's 1 GB with the JS gate's share
	rtPerAddr     = 600  // from one address: a convention Wi-Fi of ~350 players with a sheet and a board open
	rtAnonAll     = 500  // not signed into (yet), on the whole site
	rtAnonPerAddr = 64   // not signed into (yet), from one address: dozens of pages opening at the same second
	rtAnonBusy    = 4    // the same, once the site holds rtAnonAll of them
)

// rtOpen: the live connections open right now, by address key. rtAnon: admitted connections not yet signed in (O(1)
// site-wide count via len(rtAnon), avoiding an O(rtN) scan in rtAdmit). rtAcct: the connections each account has signed
// into (key acctKey; entries go when the connection closes, rtLeave), so a subscribe reads only that account's
// connections instead of copying every one on the site (#399: 0.3–0.45 ms and 167 KB per subscribe at 3,000 connections
// before). rtTopics: clients indexed by topicBase, so live_pings.go:subscribers looks up only the clients on that topic
// instead of copying every client on the site. An entry whose sign-in PocketBase later cleared (a password change, a
// deleted account) stays until it closes; the counting re-checks each one's sign-in. rtMu guards all of these.
var (
	rtMu       sync.Mutex
	rtOpen     = map[string]map[subscriptions.Client]struct{}{}
	rtN        int
	rtAnon     = map[subscriptions.Client]struct{}{}
	rtAcct     = map[string]map[subscriptions.Client]struct{}{}
	rtAcctOf   = map[subscriptions.Client]string{} // the other way round: which rtAcct entry a connection is in
	rtTopics   = map[string]map[subscriptions.Client]struct{}{}
	rtTopicsOf = map[subscriptions.Client][]string{} // the other way round: which rtTopics entries a connection is in
)

// acctKey: the key of account a in rtAcct.
func acctKey(a *core.Record) string { return a.Collection().Id + "/" + a.Id }

// rtSignIn notes that connection c is signed into account a (after a subscribe went through).
func rtSignIn(a *core.Record, c subscriptions.Client) {
	rtMu.Lock()
	defer rtMu.Unlock()
	if c.IsDiscarded() { // closed while its subscribe ran: rtLeave has already been (review, #399)
		return
	}
	delete(rtAnon, c)
	k := acctKey(a)
	if was, ok := rtAcctOf[c]; ok && was != k { // signed in again after PocketBase cleared its sign-in
		rtUnindex(c)
	}
	rtAcctOf[c] = k
	if rtAcct[k] == nil {
		rtAcct[k] = map[subscriptions.Client]struct{}{}
	}
	rtAcct[k][c] = struct{}{}
}

// rtSetTopics indexes c under each topicBase currently subscribed on c (replacing its previous topics).
// Reading c.Subscriptions() under rtMu ensures overlapping subscribes always converge to PocketBase's actual state.
func rtSetTopics(c subscriptions.Client) {
	rtMu.Lock()
	defer rtMu.Unlock()
	if c.IsDiscarded() { // closed while its subscribe ran: rtLeave has already been
		return
	}
	rtUnindexTopics(c)
	subs := c.Subscriptions()
	if len(subs) == 0 {
		return
	}
	bases := make([]string, 0, len(subs))
	for t := range subs {
		b := topicBase(t)
		set := rtTopics[b]
		if set == nil {
			set = map[subscriptions.Client]struct{}{}
			rtTopics[b] = set
		}
		if _, dup := set[c]; !dup {
			set[c] = struct{}{}
			bases = append(bases, b)
		}
	}
	rtTopicsOf[c] = bases
}

// rtTopicClients returns the non-discarded clients currently indexed on topic (by topicBase).
func rtTopicClients(topic string) []subscriptions.Client {
	rtMu.Lock()
	defer rtMu.Unlock()
	set := rtTopics[topic]
	if len(set) == 0 {
		return nil
	}
	out := make([]subscriptions.Client, 0, len(set))
	for c := range set {
		if !c.IsDiscarded() {
			out = append(out, c)
		}
	}
	return out
}

// rtAccountConns: account a's other live connections still signed into it (not c, not closed).
func rtAccountConns(a *core.Record, c subscriptions.Client) []subscriptions.Client {
	rtMu.Lock()
	defer rtMu.Unlock()
	var out []subscriptions.Client
	for o := range rtAcct[acctKey(a)] {
		if o == c || o.IsDiscarded() {
			continue
		}
		if b, _ := o.Get(apis.RealtimeClientAuthKey).(*core.Record); b != nil && b.Id == a.Id && b.Collection().Id == a.Collection().Id {
			out = append(out, o)
		}
	}
	return out
}

// signedIn: someone has signed into connection c (its subscribe carried a sign-in).
func signedIn(c subscriptions.Client) bool {
	a, _ := c.Get(apis.RealtimeClientAuthKey).(*core.Record)
	return a != nil
}

// rtAdmit counts c as open from key, or says no (nothing counted) when a cap above is reached.
func rtAdmit(key string, c subscriptions.Client) bool {
	rtMu.Lock()
	defer rtMu.Unlock()
	mine := rtOpen[key]
	if rtN >= rtAll || len(mine) >= rtPerAddr {
		return false
	}
	anon := 0
	for o := range mine {
		if !signedIn(o) {
			anon++
		}
	}
	if anon >= rtAnonPerAddr {
		return false
	}
	if anon >= rtAnonBusy && len(rtAnon) >= rtAnonAll {
		return false
	}
	if mine == nil {
		mine = map[subscriptions.Client]struct{}{}
		rtOpen[key] = mine
	}
	mine[c] = struct{}{}
	rtN++
	if !signedIn(c) {
		rtAnon[c] = struct{}{}
	}
	return true
}

// rtLeave: connection c from key has closed.
func rtLeave(key string, c subscriptions.Client) {
	rtMu.Lock()
	defer rtMu.Unlock()
	if mine := rtOpen[key]; mine != nil {
		if _, ok := mine[c]; ok {
			delete(mine, c)
			rtN--
		}
		if len(mine) == 0 {
			delete(rtOpen, key)
		}
	}
	delete(rtAnon, c)
	rtUnindex(c)
	rtUnindexTopics(c)
}

// rtUnindex takes connection c out of rtAcct. rtMu held.
func rtUnindex(c subscriptions.Client) {
	k, ok := rtAcctOf[c]
	if !ok {
		return
	}
	delete(rtAcctOf, c)
	if set := rtAcct[k]; set != nil {
		delete(set, c)
		if len(set) == 0 {
			delete(rtAcct, k)
		}
	}
}

// rtUnindexTopics takes connection c out of rtTopics. rtMu held.
func rtUnindexTopics(c subscriptions.Client) {
	bases, ok := rtTopicsOf[c]
	if !ok {
		return
	}
	delete(rtTopicsOf, c)
	for _, b := range bases {
		if set := rtTopics[b]; set != nil {
			delete(set, c)
			if len(set) == 0 {
				delete(rtTopics, b)
			}
		}
	}
}

// guardConnect: the OnRealtimeConnectRequest hook (see the header). It runs for as long as the connection stays open.
func guardConnect(e *core.RealtimeConnectRequestEvent) error {
	ip, _ := e.Client.Get(apis.RealtimeClientIPKey).(string) // PocketBase sets it from RealIP (the proxy's header)
	if ip == "" && e.Request != nil {
		ip = e.Request.RemoteAddr
		if h, _, err := net.SplitHostPort(ip); err == nil {
			ip = h
		}
	}
	key := lineKeys("", ip)[1]
	if !rtAdmit(key, e.Client) {
		return busyError()
	}
	defer rtLeave(key, e.Client)
	return e.Next()
}

var (
	recordTopic = regexp.MustCompile(`^(?:play|roll_feeds|tables|foe_fights|boards)/[a-z0-9]{15}$|^dt/(?:notes|foes|prefs|handouts|draw|cards|chests)/[a-z0-9]{15}$|^dt/party/[0-9]{1,20}$`)
	openTopics  = map[string]bool{"PB_CONNECT": true, oauth2Topic: true}
	guestTopic  = regexp.MustCompile(`^(?:boards|roll_feeds|tables)/[a-z0-9]{15}$|^dt/(?:handouts|draw|cards)/[a-z0-9]{15}$`)
)

// oauth2Topic: PocketBase's topic for social sign-in. Only our own pages may ask for it (sameOriginSubscribe).
const oauth2Topic = "@oauth2"

// sameOriginSubscribe: the subscribe request came from one of our own pages, going by what the browser says about it
// (Sec-Fetch-Site, else Origin; page script can set neither). It holds because PocketBase also refuses a subscribe
// (realtimeguardtest.py) and a redirect (oauthtest.py) from another address than the connection's.
func sameOriginSubscribe(r *http.Request) bool {
	if r == nil {
		return false
	}
	switch r.Header.Get("Sec-Fetch-Site") {
	case "same-origin", "none":
		return true // our own page's fetch ("none": the person themselves, never another site's script)
	case "":
		// an older browser: Origin against Host. Neither sent: refused; the email code and password still sign in.
		u, err := url.Parse(r.Header.Get("Origin"))
		return err == nil && u.Host != "" && u.Host == r.Host
	}
	return false // same-site (another subdomain) and cross-site
}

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
// that tab all its live updates until it reloads (independent review, #216). The @oauth2 sign-in topic is refused
// outright from a page that isn't ours (sameOriginSubscribe).
func guardSubscribe(e *core.RealtimeSubscribeRequestEvent) error {
	if e.HasSuperuserAuth() {
		if err := e.Next(); err != nil {
			return err
		}
		rtMu.Lock()
		delete(rtAnon, e.Client)
		rtMu.Unlock()
		rtSetTopics(e.Client)
		return nil // the dashboard (/_/, behind the server's own password) may watch what it likes
	}
	if len(e.Subscriptions) > maxSubs {
		return apis.NewApiError(http.StatusBadRequest, serverTexts["liveTooMany"], nil)
	}
	seen := map[string]bool{}
	for _, t := range e.Subscriptions {
		b := topicBase(t)
		// "play/<id>?x=1", "?x=2"…: each spelling would cost its own rule check on every save (review, #216)
		if !topicAllowed(t, true) || seen[b] {
			return apis.NewApiError(http.StatusForbidden, serverTexts["liveNotHere"], nil)
		}
		if b == oauth2Topic && !sameOriginSubscribe(e.Request) {
			return apis.NewApiError(http.StatusForbidden, serverTexts["liveNotHere"], nil)
		}
		seen[b] = true
	}
	var mine []subscriptions.Client // this account's other live connections, read once (from rtAcct, #399)
	if e.Auth != nil {
		mine = rtAccountConns(e.Auth, e.Client)
	}
	if e.Auth != nil && len(mine) >= perAccountConns {
		// this subscribe would sign one more connection into the account (one already signed in as it re-subscribes)
		if a, _ := e.Client.Get(apis.RealtimeClientAuthKey).(*core.Record); a == nil || a.Id != e.Auth.Id {
			return busyError()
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
		if guest && e.Auth.GetString("kind") == "spectator" && !spectatorTopicOK(t) {
			continue // a spectator's subscription with more than plain fields (#770, board_maps.go): dropped the same way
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
	if err := e.Next(); err != nil {
		return err
	}
	if e.Auth != nil {
		rtSignIn(e.Auth, e.Client)
	}
	rtSetTopics(e.Client)
	return nil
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
	app.OnRealtimeConnectRequest().BindFunc(guardConnect)
	app.OnRealtimeSubscribeRequest().BindFunc(guardSubscribe)
}
