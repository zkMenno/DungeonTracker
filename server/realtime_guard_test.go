// Tests for the live-topic guard (server/realtime_guard.go, pentest #216): only single records and the app's own
// pings, record topics only when signed in, PocketBase's ?options= kept. The per-account cap is pinned against a
// running server by tools/test/web/realtimeguardtest.py.
// Run: cd server && go test -run Realtime .
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

func TestRealtimeTopics(t *testing.T) {
	id := "abcdefghij12345"
	for topic, want := range map[string][2]bool{ // {signed out, signed in}
		"PB_CONNECT": {true, true}, "@oauth2": {true, true},
		"play/" + id: {false, true}, "roll_feeds/" + id: {false, true}, "tables/" + id: {false, true}, "foe_fights/" + id: {false, true}, "boards/" + id: {false, true},
		"play/" + id + `?options={"query":{"c":"x"}}`: {false, true},
		"dt/notes/" + id: {false, true}, "dt/foes/" + id: {false, true}, "dt/draw/" + id: {false, true}, "dt/draw/*": {false, false}, "dt/draw/x": {false, false}, "dt/party/900200001": {false, true},
		// whole collections, other collections, odd ids: never
		"play/*": {false, false}, "characters/*": {false, false}, "notes/*": {false, false}, "memberships/*": {false, false},
		"tables/*": {false, false}, "roll_feeds/*": {false, false}, "play": {false, false}, "characters/" + id: {false, false},
		"notes/" + id: {false, false}, "users/" + id: {false, false}, "play/" + id + "x": {false, false}, "play/ABCDEFGHIJ12345": {false, false},
		"dt/party/x": {false, false}, "dt/notes/*": {false, false}, "play/*?options={}": {false, false}, "": {false, false},
		// handouts (#339): a table's ping topic, never the collections themselves
		"dt/handouts/" + id: {false, true}, "dt/handouts/*": {false, false}, "board_handouts/*": {false, false}, "dm_journal/*": {false, false},
		// cards (#697): a board's ping topic, never the collection itself
		"dt/cards/" + id: {false, true}, "dt/cards/*": {false, false}, "board_cards/*": {false, false},
		// a player's settings (#699): the account's own ping topic (the list rule then lets only the owner in), never the collection
		"dt/prefs/" + id: {false, true}, "dt/prefs/*": {false, false}, "dt/prefs/x": {false, false}, "user_prefs/*": {false, false}, "user_prefs/" + id: {false, false},
		// treasure chests (#297): a table's ping topic, never the collection itself
		"dt/chests/" + id: {false, true}, "dt/chests/*": {false, false}, "table_chests/*": {false, false}, "table_chests/" + id: {false, false},
	} {
		if got := [2]bool{topicAllowed(topic, false), topicAllowed(topic, true)}; got != want {
			t.Errorf("%q: allowed (signed out, signed in) = %v, want %v", topic, got, want)
		}
	}
}

func TestRealtimeHasTopic(t *testing.T) {
	subs := map[string]subscriptions.SubscriptionOptions{`play/abcdefghij12345?options={"query":{"c":"x"}}`: {}, "PB_CONNECT": {}}
	if !hasTopic(subs, "play/abcdefghij12345") || hasTopic(subs, "play/zzzzzzzzzzzzzzz") {
		t.Fatal("hasTopic: a topic with ?options= is the same topic; another record isn't")
	}
}

// sameOriginSubscribe decides whether a subscribe request may ask for the sign-in topic: only our own pages may.
func TestRealtimeSameOriginSubscribe(t *testing.T) {
	cases := []struct {
		name         string
		secFetchSite string
		origin       string
		host         string
		want         bool
	}{
		{"our page's fetch (Sec-Fetch-Site: same-origin)", "same-origin", "", "", true},
		{"a direct navigation or the service worker (none)", "none", "", "", true},
		{"a page on another site (cross-site)", "cross-site", "https://evil.example", "dungeontracker.com", false},
		{"another subdomain (same-site): staging vs live", "same-site", "https://staging.dungeontracker.com", "dungeontracker.com", false},
		{"cross-site beats a forged same-origin Origin header", "cross-site", "https://dungeontracker.com", "dungeontracker.com", false},
		{"old browser, no Sec-Fetch-Site, Origin matches Host", "", "https://dungeontracker.com", "dungeontracker.com", true},
		{"old browser, Origin is another site", "", "https://evil.example", "dungeontracker.com", false},
		{"old browser, no Sec-Fetch-Site and no Origin: can't confirm, refuse", "", "", "dungeontracker.com", false},
	}
	for _, c := range cases {
		r := httptest.NewRequest(http.MethodPost, "/api/realtime", nil)
		r.Host = c.host
		if c.secFetchSite != "" {
			r.Header.Set("Sec-Fetch-Site", c.secFetchSite)
		}
		if c.origin != "" {
			r.Header.Set("Origin", c.origin)
		}
		if got := sameOriginSubscribe(r); got != c.want {
			t.Errorf("%s: sameOriginSubscribe = %v, want %v", c.name, got, c.want)
		}
	}
	if sameOriginSubscribe(nil) {
		t.Error("a nil request must not count as same-origin")
	}
}

// A board screen (board_guests, #292) only listens to the board's own topics: never a sheet, the fight, notes or a bestiary.
func TestRealtimeGuestTopics(t *testing.T) {
	id := "abcdefghij12345"
	for topic, want := range map[string]bool{
		"boards/" + id: true, "roll_feeds/" + id: true, "tables/" + id: true, "dt/draw/" + id: true, "dt/handouts/" + id: true, "dt/cards/" + id: true,
		"play/" + id: false, "foe_fights/" + id: false, "dt/notes/" + id: false, "dt/foes/" + id: false, "dt/prefs/" + id: false, "dt/party/900200001": false, "boards/*": false, "dt/chests/" + id: false,
	} {
		if got := guestTopic.MatchString(topic); got != want {
			t.Errorf("%q: a board screen may listen = %v, want %v", topic, got, want)
		}
	}
}

// connectFrom opens one live connection from ip through guardConnect; it stays open until stop is called. It
// returns nil when the connection was refused.
func connectFrom(ip string, signIn bool) (stop func()) {
	c := subscriptions.NewDefaultClient()
	c.Set(apis.RealtimeClientIPKey, ip)
	e := &core.RealtimeConnectRequestEvent{Client: c}
	h := &hook.Hook[*core.RealtimeConnectRequestEvent]{}
	h.BindFunc(guardConnect)
	in, done := make(chan bool, 1), make(chan struct{})
	go func() {
		err := h.Trigger(e, func(*core.RealtimeConnectRequestEvent) error {
			if signIn { // its first subscribe carries a sign-in
				a := core.NewRecord(core.NewAuthCollection("users"))
				c.Set(apis.RealtimeClientAuthKey, a)
				rtSignIn(a, c)
			}
			in <- true
			<-done
			return nil
		})
		if err != nil {
			in <- false
		}
	}()
	if !<-in {
		return nil
	}
	return func() { close(done) }
}

// #387: a 200th anonymous connection from one address is refused while signed-in players still connect, from
// elsewhere and from a crowded Wi-Fi; closing connections frees their places.
func TestRealtimeConnCaps(t *testing.T) {
	var open []func()
	defer func() {
		for _, f := range open {
			f()
		}
	}()
	refused := 0
	for i := 0; i < 200; i++ {
		if f := connectFrom("198.51.100.9", false); f != nil {
			open = append(open, f)
		} else {
			refused++
		}
	}
	if len(open) != rtAnonPerAddr || refused != 200-rtAnonPerAddr {
		t.Fatalf("one address, 200 anonymous: %d open, %d refused (cap %d)", len(open), refused, rtAnonPerAddr)
	}
	// an IPv6 /64 is one address
	for i := 0; i < rtAnonPerAddr; i++ {
		if f := connectFrom(fmt.Sprintf("2001:db8:1:2::%x", i+1), false); f != nil {
			open = append(open, f)
		}
	}
	if connectFrom("2001:db8:1:2:ffff::1", false) != nil {
		t.Fatal("a fresh address in a full /64 got an anonymous connection")
	}
	// signed-in players still connect: 400 on one convention Wi-Fi, and one from elsewhere
	for i := 0; i < 400; i++ {
		f := connectFrom("192.0.2.50", true)
		if f == nil {
			t.Fatalf("signed-in player %d on the convention Wi-Fi refused", i+1)
		}
		open = append(open, f)
	}
	if f := connectFrom("192.0.2.200", true); f == nil {
		t.Fatal("a signed-in player elsewhere refused")
	} else {
		open = append(open, f)
	}
	// closing gives the places back
	for _, f := range open {
		f()
	}
	open = nil
	waitRT(t, 0)
	if f := connectFrom("198.51.100.9", false); f == nil {
		t.Fatal("the address stays refused after its connections closed")
	} else {
		open = append(open, f)
	}
}

// The site-wide caps: once rtAnonAll connections are anonymous, an address already holding rtAnonBusy of them gets no
// more, while a player from another address still connects; past rtAll no one does.
func TestRealtimeConnCapsSite(t *testing.T) {
	waitRT(t, 0)
	oldAll, oldAnon := rtAll, rtAnonAll
	rtAll, rtAnonAll = 40, 20
	defer func() { rtAll, rtAnonAll = oldAll, oldAnon }()
	var open []func()
	defer func() {
		for _, f := range open {
			f()
		}
	}()
	for i := 0; i < 20; i++ { // 5 bare connections from each of 4 addresses
		f := connectFrom(fmt.Sprintf("203.0.113.%d", i%4+1), false)
		if f == nil {
			t.Fatalf("anonymous connection %d refused", i+1)
		}
		open = append(open, f)
	}
	if connectFrom("203.0.113.1", false) != nil {
		t.Fatal("an address holding 5 bare connections got another past rtAnonAll")
	}
	for i := 0; i < 20; i++ {
		f := connectFrom(fmt.Sprintf("192.0.2.%d", i+1), true)
		if f == nil {
			t.Fatalf("signed-in player %d refused below rtAll", i+1)
		}
		open = append(open, f)
	}
	if connectFrom("192.0.2.99", true) != nil {
		t.Fatal("connection past rtAll")
	}
}

// waitRT waits until n connections are counted (closing runs in the connections' own goroutines).
func waitRT(t *testing.T, n int) {
	for i := 0; i < 200; i++ {
		rtMu.Lock()
		got := rtN
		rtMu.Unlock()
		if got == n {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("connections counted: want %d", n)
}
