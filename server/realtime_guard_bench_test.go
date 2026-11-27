// Timing of a live-topic subscribe on a busy site (#399, the Gemini review's "realtime clients indexed"): 3,000 open
// connections from 600 accounts, then one more subscribe from an account that already has five. Before #399 each
// subscribe copied every connection on the site to find the account's own; now it reads only that account's.
// Run: go test -run '^$' -bench RealtimeSubscribe -benchmem .
// TestRealtimeAccountIndex pins that the per-account cap still counts right with the index (signed in, closed, re-used).
package main

import (
	"fmt"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

// rtBusySite registers n connections spread over accounts users (each through guardSubscribe, as a page would) and
// returns the app and the accounts.
func rtBusySite(tb testing.TB, n, accounts int) (core.App, []*core.Record) {
	tb.Helper()
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: tb.TempDir()})
	users := core.NewAuthCollection("users")
	users.Id = "_pb_users_auth_"
	recs := make([]*core.Record, accounts)
	for i := range recs {
		recs[i] = core.NewRecord(users)
		recs[i].Id = fmt.Sprintf("u%014d", i)
	}
	tb.Cleanup(func() { // the index is the package's own: leave it empty for the next test
		for _, c := range app.SubscriptionsBroker().Clients() {
			rtLeave("", c)
		}
	})
	for i := 0; i < n; i++ {
		c := subscriptions.NewDefaultClient()
		app.SubscriptionsBroker().Register(c)
		rtSubscribe(tb, app, c, recs[i%accounts])
	}
	return app, recs
}

// rtSubscribe: c subscribes to its sheet's topic signed in as a, the way PocketBase runs the hook (auth set after Next).
func rtSubscribe(tb testing.TB, app core.App, c subscriptions.Client, a *core.Record) error {
	e := new(core.RealtimeSubscribeRequestEvent)
	e.RequestEvent = &core.RequestEvent{App: app, Auth: a}
	e.Client = c
	e.Subscriptions = []string{"play/" + a.Id}
	err := guardSubscribe(e)
	if err == nil {
		c.Set(apis.RealtimeClientAuthKey, a)
		c.Unsubscribe()
		c.Subscribe(e.Subscriptions...)
	}
	return err
}

func BenchmarkRealtimeSubscribe(b *testing.B) {
	app, recs := rtBusySite(b, 3000, 600)
	c := subscriptions.NewDefaultClient()
	app.SubscriptionsBroker().Register(c)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if err := rtSubscribe(b, app, c, recs[7]); err != nil {
			b.Fatal(err)
		}
	}
}

// The per-account caps read the index: perAccountConns connections sign in, the next is refused, one that closes
// gives its place back, and a connection already signed in may re-subscribe.
func TestRealtimeAccountIndex(t *testing.T) {
	app, recs := rtBusySite(t, 0, 1)
	a := recs[0]
	var cs []subscriptions.Client
	for i := 0; i < perAccountConns; i++ {
		c := subscriptions.NewDefaultClient()
		app.SubscriptionsBroker().Register(c)
		if err := rtSubscribe(t, app, c, a); err != nil {
			t.Fatalf("connection %d refused: %v", i+1, err)
		}
		cs = append(cs, c)
	}
	extra := subscriptions.NewDefaultClient()
	app.SubscriptionsBroker().Register(extra)
	if rtSubscribe(t, app, extra, a) == nil {
		t.Fatal("one connection past perAccountConns signed in")
	}
	if err := rtSubscribe(t, app, cs[0], a); err != nil {
		t.Fatalf("a signed-in connection re-subscribing was refused: %v", err)
	}
	// one closes (the connect hook's rtLeave; PocketBase discards and unregisters it)
	cs[0].Discard()
	app.SubscriptionsBroker().Unregister(cs[0].Id())
	rtLeave("", cs[0])
	if err := rtSubscribe(t, app, extra, a); err != nil {
		t.Fatalf("a place freed by a closed connection stayed taken: %v", err)
	}
	// a client whose sign-in PocketBase cleared (a password change) no longer counts for the account
	cs[1].Unset(apis.RealtimeClientAuthKey)
	another := subscriptions.NewDefaultClient()
	app.SubscriptionsBroker().Register(another)
	if err := rtSubscribe(t, app, another, a); err != nil {
		t.Fatalf("a connection signed out by PocketBase still counted: %v", err)
	}
}
