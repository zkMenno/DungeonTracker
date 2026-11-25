// Tests for the live-topic guard (server/realtime_guard.go, pentest #216): only single records and the app's own
// pings, record topics only when signed in, PocketBase's ?options= kept. The per-account cap is pinned against a
// running server by tools/test/web/realtimeguardtest.py.
// Run: cd server && go test -run Realtime .
package main

import (
	"testing"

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

// A board screen (board_guests, #292) only listens to the board's own topics: never a sheet, the fight, notes or a bestiary.
func TestRealtimeGuestTopics(t *testing.T) {
	id := "abcdefghij12345"
	for topic, want := range map[string]bool{
		"boards/" + id: true, "roll_feeds/" + id: true, "tables/" + id: true, "dt/draw/" + id: true, "dt/handouts/" + id: true,
		"play/" + id: false, "foe_fights/" + id: false, "dt/notes/" + id: false, "dt/foes/" + id: false, "dt/party/900200001": false, "boards/*": false,
	} {
		if got := guestTopic.MatchString(topic); got != want {
			t.Errorf("%q: a board screen may listen = %v, want %v", topic, got, want)
		}
	}
}
