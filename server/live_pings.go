// Live "something changed" pings per character, party log and DM (#110, from the architecture review #109, 12 Nov
// 2026). Before this, every open sheet subscribed to the whole notes collection (notes/*) and every DM screen to
// foe_types/*. PocketBase then checked each change against EVERY such subscriber's access rule, one database query
// each: about 0.6 ms of CPU per open sheet per note, growing with the square of the players (#109 measured 184 ms per
// note at 300 open sheets).
//
// Now a page subscribes to a topic of its own, and a change goes only to the few clients on that topic:
//
//	dt/notes/<character id>   the character's own log (notes with scope "own")
//	dt/party/<campaign>       the campaign's party log (notes with scope "party")
//	dt/foes/<account id>      a DM's bestiary (foe_types)
//	dt/handouts/<table id>    a table's handouts (board_handouts, #339): the boards, the tablet and the seated sheets
//	dt/cards/<board id>       a board's cards (board_cards, #697): the board pages
//	dt/prefs/<account id>     a player's settings on the account (user_prefs, #699): only that account's own pages
//	dt/chests/<table id>      a table's treasure chests (table_chests, #297): the DM screen and the seated sheets; also a
//	                          seat of that table that was deleted (memberships, #1265), so a turn order drops the character
//	                          and its own sheet stops saying "Your turn!"
//
// The ping carries no content: {"ping":"<topic>"}. The page then reloads its list through the normal list rule
// (web/sheet-boot.js liveNotes, web/dm-foes.js), so who can read which note is decided exactly where it was. A client
// on a topic gets the ping only if the collection's list rule lets it see the changed record, the same check
// PocketBase's own realtime does (CanAccessRecord), so a topic name alone (a campaign number is easy to guess)
// tells an outsider nothing, not even when something changed. A delete is checked just before the row goes, against
// the database outside the delete's transaction, the way PocketBase checks its own delete events.
//
// A card's update (#697) also reaches who could read it before: a Hide makes the stored row unreadable to the players
// who saw it, so checking only the new row would tell them nothing and the card would stay on their screens. Its
// targets are worked out before the save (the stored row is still the old one), kept as a delete's are, and the ping
// goes once to the old and the new readers after the save.
//
// Pinned by tools/test/web/livepingtest.py (who gets a ping, who doesn't) and tools/test/load-notes.py (CPU per note).
package main

import (
	"encoding/json"
	"sync"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/routine"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

// pingTarget: one client and the topic it gets a ping on.
type pingTarget struct {
	client subscriptions.Client
	topic  string
	name   string // the client's own subscription (the topic, or the topic with its ?options=: subscribedAs)
}

// subscribedAs: the subscriptions of c that are topic, with or without ?options= (#393: PocketBase's HasSubscription
// matches the whole string, so a client that subscribed with options got none of our own messages). PocketBase's own
// record events go out the same way (one message per matching subscription, named as the client subscribed).
func subscribedAs(c subscriptions.Client, topic string) []string {
	var out []string
	for s := range c.Subscriptions(topic + "?") {
		out = append(out, s)
	}
	return out
}

// pendingDeletes: the targets worked out before a delete, sent once it succeeded (key: collection/record id), and
// before a card's update (#697; key: u/collection/record id).
var pendingDeletes sync.Map

func registerLivePings(app core.App) {
	cols := []string{"notes", "foe_types", "board_handouts", "board_cards", "user_prefs", "table_chests"}
	send := func(e *core.RecordEvent) error {
		sendPings(pingTargets(e.App, e.Record))
		return e.Next()
	}
	app.OnRecordAfterCreateSuccess(cols...).BindFunc(send)
	app.OnRecordAfterUpdateSuccess(cols...).BindFunc(func(e *core.RecordEvent) error {
		t := pingTargets(e.App, e.Record)
		if old, ok := pendingDeletes.LoadAndDelete("u/" + e.Record.Collection().Name + "/" + e.Record.Id); ok {
			t = joinTargets(old.([]pingTarget), t)
		}
		sendPings(t)
		return e.Next()
	})
	// a card's readers before the update (#697, see the header): the row still holds the old values here
	app.OnRecordUpdate("board_cards").BindFunc(func(e *core.RecordEvent) error {
		if t := pingTargets(app, e.Record); len(t) > 0 {
			pendingDeletes.Store("u/"+e.Record.Collection().Name+"/"+e.Record.Id, t)
		}
		return e.Next()
	})
	app.OnRecordAfterUpdateError("board_cards").BindFunc(func(e *core.RecordErrorEvent) error {
		pendingDeletes.Delete("u/" + e.Record.Collection().Name + "/" + e.Record.Id)
		return e.Next()
	})
	gone := append([]string{"memberships"}, cols...) // a seat pings when it is deleted only: every shared roll saves its "last"
	app.OnRecordDelete(gone...).BindFunc(func(e *core.RecordEvent) error {
		// the row still exists here; checked with the app outside the transaction (read only), as PocketBase does
		if t := pingTargets(app, e.Record); len(t) > 0 {
			pendingDeletes.Store(e.Record.Collection().Name+"/"+e.Record.Id, t)
		}
		return e.Next()
	})
	app.OnRecordAfterDeleteSuccess(gone...).BindFunc(func(e *core.RecordEvent) error {
		if t, ok := pendingDeletes.LoadAndDelete(e.Record.Collection().Name + "/" + e.Record.Id); ok {
			sendPings(t.([]pingTarget))
		}
		return e.Next()
	})
	app.OnRecordAfterDeleteError(gone...).BindFunc(func(e *core.RecordErrorEvent) error {
		pendingDeletes.Delete(e.Record.Collection().Name + "/" + e.Record.Id)
		return e.Next()
	})
}

// pingTopic: the one topic a change to r goes to ("" for none).
func pingTopic(r *core.Record) string {
	switch r.Collection().Name {
	case "notes":
		if r.GetString("scope") == "party" {
			if c := r.GetString("campaign"); c != "" {
				return "dt/party/" + c
			}
			return ""
		}
		if c := r.GetString("character"); c != "" {
			return "dt/notes/" + c
		}
	case "foe_types":
		if o := r.GetString("owner"); o != "" {
			return "dt/foes/" + o
		}
	case "user_prefs":
		if o := r.GetString("owner"); o != "" {
			return "dt/prefs/" + o
		}
	case "board_handouts":
		if t := r.GetString("table"); t != "" {
			return "dt/handouts/" + t
		}
	case "board_cards":
		if b := r.GetString("board"); b != "" {
			return "dt/cards/" + b
		}
	case "table_chests", "memberships":
		if t := r.GetString("table"); t != "" {
			return "dt/chests/" + t
		}
	}
	return ""
}

// subscribers: the clients subscribed to topic, with every name each subscribed by (with or without ?options=, #393),
// that may get it (may decides; auth is nil for a client not signed in). One loop for the notes pings and the board's
// live drawing (board_live.go, #532). Looks up only the clients indexed on topic (rtTopicClients, realtime_guard.go).
func subscribers(_ core.App, topic string, may func(c subscriptions.Client, auth *core.Record) bool) []pingTarget {
	var out []pingTarget
	for _, c := range rtTopicClients(topic) {
		names := subscribedAs(c, topic)
		if c.IsDiscarded() || len(names) == 0 {
			continue
		}
		auth, _ := c.Get(apis.RealtimeClientAuthKey).(*core.Record)
		if may(c, auth) {
			for _, n := range names {
				out = append(out, pingTarget{c, topic, n})
			}
		}
	}
	return out
}

// sendAll: data to every target, as PocketBase's own broadcast: a slow client never holds the sender.
func sendAll(targets []pingTarget, data []byte) {
	for _, t := range targets {
		msg, c := subscriptions.Message{Name: t.name, Data: data}, t.client
		routine.FireAndForget(func() { c.Send(msg) })
	}
}

// pingTargets: the clients subscribed to r's topic whose auth may list r.
func pingTargets(app core.App, r *core.Record) []pingTarget {
	topic := pingTopic(r)
	if topic == "" {
		return nil
	}
	rule := r.Collection().ListRule
	return subscribers(app, topic, func(_ subscriptions.Client, auth *core.Record) bool {
		// query c: the character, as the sheet sends it with every notes read (web/sheet-boot.js Q): the rule for a
		// public sheet's own log asks for it (pb_migrations/1762000000_review_hardening.js C_PUB_LIST). It names the
		// note's own character, which the topic already does, so it opens nothing new.
		info := &core.RequestInfo{Context: core.RequestInfoContextRealtime, Method: "GET", Auth: auth,
			Query: map[string]string{"c": r.GetString("character")}}
		ok, _ := app.CanAccessRecord(r, info, rule)
		return ok
	})
}

// joinTargets: a and the targets of b not in it (the same client under the same subscription name gets one ping)
func joinTargets(a, b []pingTarget) []pingTarget {
	type key struct {
		c subscriptions.Client
		n string
	}
	seen := map[key]bool{}
	for _, t := range a {
		seen[key{t.client, t.name}] = true
	}
	for _, t := range b {
		if !seen[key{t.client, t.name}] {
			a = append(a, t)
		}
	}
	return a
}

func sendPings(targets []pingTarget) {
	if len(targets) > 0 { // one record's targets share its topic
		data, _ := json.Marshal(map[string]string{"ping": targets[0].topic})
		sendAll(targets, data)
	}
}
