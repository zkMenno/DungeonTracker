// Benchmarks for server hot paths: realtime subscriber lookup, anonymous connection burst check,
// SRD rules-text normalization/stripping, and board live POST body decoding.
// Run: cd server && go test -bench=. -benchmem -run=^$ ./
package main

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
	"github.com/pocketbase/pocketbase/tools/types"
)

func BenchmarkSubscribers3000(b *testing.B) {
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: b.TempDir()})
	users := core.NewAuthCollection("users")
	users.Id = "_pb_users_auth_"

	const total = 3000
	const targetTopic = "dt/notes/char00000000001"

	recs := make([]*core.Record, 600)
	for i := range recs {
		recs[i] = core.NewRecord(users)
		recs[i].Id = fmt.Sprintf("u%014d", i)
	}

	h := &hook.Hook[*core.RealtimeSubscribeRequestEvent]{}
	h.BindFunc(guardSubscribe)

	clients := make([]subscriptions.Client, total)
	for i := 0; i < total; i++ {
		c := subscriptions.NewDefaultClient()
		app.SubscriptionsBroker().Register(c)
		a := recs[i%len(recs)]
		topic := fmt.Sprintf("dt/notes/c%014d", i)
		if i < 6 {
			if i%2 == 0 {
				topic = targetTopic
			} else {
				topic = targetTopic + `?options={"query":{"c":"char00000000001"}}`
			}
		}
		e := new(core.RealtimeSubscribeRequestEvent)
		e.RequestEvent = &core.RequestEvent{App: app, Auth: a}
		e.Client = c
		e.Subscriptions = []string{topic}
		if err := h.Trigger(e, func(ev *core.RealtimeSubscribeRequestEvent) error {
			c.Set(apis.RealtimeClientAuthKey, a)
			c.Unsubscribe()
			c.Subscribe(ev.Subscriptions...)
			return nil
		}); err != nil {
			b.Fatal(err)
		}
		clients[i] = c
	}
	b.Cleanup(func() {
		for _, c := range clients {
			c.Discard()
			app.SubscriptionsBroker().Unregister(c.Id())
			rtLeave("", c)
		}
	})

	may := func(_ subscriptions.Client, auth *core.Record) bool { return auth != nil }
	if got := subscribers(app, targetTopic, may); len(got) != 6 {
		b.Fatalf("setup: got %d subscribers, want 6", len(got))
	}

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		got := subscribers(app, targetTopic, may)
		if len(got) != 6 {
			b.Fatalf("got %d subscribers, want 6", len(got))
		}
	}
}

func BenchmarkRtAdmitAnonBurst(b *testing.B) {
	users := core.NewAuthCollection("users")
	users.Id = "_pb_users_auth_"

	type conn struct {
		key string
		c   subscriptions.Client
	}
	var opened []conn
	b.Cleanup(func() {
		for _, o := range opened {
			o.c.Discard()
			rtLeave(o.key, o.c)
		}
	})

	// 2,000 signed-in connections across 200 IPs + 500 anonymous connections across 125 IPs (4 per IP)
	for i := 0; i < 2000; i++ {
		key := fmt.Sprintf("192.0.2.%d", i%200+1)
		c := subscriptions.NewDefaultClient()
		if !rtAdmit(key, c) {
			b.Fatalf("signed-in admit %d failed", i)
		}
		a := core.NewRecord(users)
		a.Id = fmt.Sprintf("u%014d", i%600)
		c.Set(apis.RealtimeClientAuthKey, a)
		rtSignIn(a, c)
		opened = append(opened, conn{key, c})
	}
	for i := 0; i < 500; i++ {
		key := fmt.Sprintf("198.51.100.%d", i%125+1)
		c := subscriptions.NewDefaultClient()
		if !rtAdmit(key, c) {
			b.Fatalf("anon admit %d failed", i)
		}
		opened = append(opened, conn{key, c})
	}

	probe := subscriptions.NewDefaultClient()
	burstKey := "198.51.100.1"
	if rtAdmit(burstKey, probe) {
		b.Fatal("expected burst IP with 4 anon conns to be refused when 500 anon conns exist")
	}

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if rtAdmit(burstKey, probe) {
			b.Fatal("expected refusal")
		}
	}
}

func BenchmarkNormName(b *testing.B) {
	names := []string{
		"Fireball",
		"Second Wind",
		"Action Surge (2 uses)",
		"  Harkon’s   Bite ",
		"Potion of Healing (Greater)",
		"Darkvision",
		"Combat Superiority",
		"Gift of the Svirfneblin",
		"Rope, Hempen (50 feet)",
		"Tasha‘s Hideous Laughter",
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = normName(names[i%len(names)])
	}
}

func BenchmarkStripRulesFor(b *testing.B) {
	rawSRD, err := os.ReadFile("pb_hooks/srd_names.json")
	if err != nil {
		b.Fatal(err)
	}
	parsed, err := parseSRDNames(rawSRD)
	if err != nil {
		b.Fatal(err)
	}
	oldSRD := srd
	srd = parsed
	b.Cleanup(func() { srd = oldSRD })

	col := core.NewBaseCollection("characters")
	col.Fields.Add(
		&core.TextField{Name: "owner"},
		&core.TextField{Name: "name"},
		&core.TextField{Name: "campaign"},
		&core.BoolField{Name: "verified"},
		&core.JSONField{Name: "data"},
	)

	makeRec := func(hidden bool) *core.Record {
		r := core.NewRecord(col)
		r.Set("owner", "owner0000000001")
		r.Set("name", "Testa")
		r.Set("campaign", "")
		r.Set("verified", false)
		r.Set("data", types.JSONRaw(sheet))
		if hidden {
			r.Hide("data")
		}
		return r
	}

	b.Run("Hidden", func(b *testing.B) {
		r := makeRec(true)
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			stripRulesFor(nil, "", r)
		}
	})

	b.Run("Shown", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			r := makeRec(false)
			stripRulesFor(nil, "", r)
		}
	})
}

func BenchmarkLivePostDecode(b *testing.B) {
	payload := []byte(`{"table":"bad","k":"line","pts":[10.1,20.2,30.3,40.4,50.5,60.6,70.7,80.8,90.9,100.1,110.2,120.3,130.4,140.5,150.6,160.7],"arrow":true}`)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/board/live", bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Body = &router.RereadableReadCloser{ReadCloser: req.Body}
		e := &core.RequestEvent{Event: router.Event{Request: req, Response: httptest.NewRecorder()}}
		_ = livePost(e)
	}
}

func TestRealtimeTopicIndex(t *testing.T) {
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	users := core.NewAuthCollection("users")
	users.Id = "_pb_users_auth_"
	a := core.NewRecord(users)
	a.Id = "u00000000000001"

	const t1 = "dt/notes/char00000000001"
	const t1Opt = t1 + `?options={"query":{"c":"char00000000001"}}`
	const t2 = "dt/notes/char00000000002"

	h := &hook.Hook[*core.RealtimeSubscribeRequestEvent]{}
	h.BindFunc(guardSubscribe)

	sub := func(c subscriptions.Client, topics ...string) {
		t.Helper()
		e := new(core.RealtimeSubscribeRequestEvent)
		e.RequestEvent = &core.RequestEvent{App: app, Auth: a}
		e.Client = c
		e.Subscriptions = topics
		if err := h.Trigger(e, func(ev *core.RealtimeSubscribeRequestEvent) error {
			c.Set(apis.RealtimeClientAuthKey, a)
			c.Unsubscribe()
			c.Subscribe(ev.Subscriptions...)
			return nil
		}); err != nil {
			t.Fatalf("guardSubscribe(%v): %v", topics, err)
		}
	}

	c1, c2, c3 := subscriptions.NewDefaultClient(), subscriptions.NewDefaultClient(), subscriptions.NewDefaultClient()
	t.Cleanup(func() {
		for _, c := range []subscriptions.Client{c1, c2, c3} {
			c.Discard()
			rtLeave("198.51.100.10", c)
		}
	})

	if !rtAdmit("198.51.100.10", c1) || !rtAdmit("198.51.100.10", c2) || !rtAdmit("198.51.100.10", c3) {
		t.Fatal("rtAdmit failed")
	}
	sub(c1, t1)
	sub(c2, t1Opt)
	sub(c3, t2)

	// signed-in connections are no longer counted as anonymous
	rtMu.Lock()
	_, a1 := rtAnon[c1]
	_, a2 := rtAnon[c2]
	rtMu.Unlock()
	if a1 || a2 {
		t.Fatal("signed-in clients still in rtAnon")
	}

	may := func(_ subscriptions.Client, auth *core.Record) bool { return auth != nil }
	got := subscribers(app, t1, may)
	if len(got) != 2 {
		t.Fatalf("subscribers(t1) = %d, want 2", len(got))
	}
	names := map[string]bool{}
	for _, g := range got {
		names[g.name] = true
	}
	if !names[t1] || !names[t1Opt] {
		t.Fatalf("subscribers(t1) names = %v, want %q and %q", names, t1, t1Opt)
	}

	// re-subscribing c1 to t2 removes it from t1 and adds it to t2
	sub(c1, t2)
	if got := subscribers(app, t1, may); len(got) != 1 || got[0].client != c2 {
		t.Fatalf("after c1 moved to t2: subscribers(t1) = %v, want only c2", got)
	}
	if got := subscribers(app, t2, may); len(got) != 2 {
		t.Fatalf("after c1 moved to t2: subscribers(t2) = %d, want 2", len(got))
	}

	// overlapping subscribe: even if an older subscribe resumes rtSetTopics after a newer one updated c1,
	// reading c1.Subscriptions() under rtMu keeps rtTopics converged to c1's actual subscriptions (t1 + t2).
	sub(c1, t1, t2)
	rtSetTopics(c1) // simulates older subscribe goroutine finishing after newer c1.Subscribe(t1, t2)
	if got := subscribers(app, t1, may); len(got) != 2 {
		t.Fatalf("after overlapping rtSetTopics: subscribers(t1) = %d, want 2", len(got))
	}
	if got := subscribers(app, t2, may); len(got) != 2 {
		t.Fatalf("after overlapping rtSetTopics: subscribers(t2) = %d, want 2", len(got))
	}
	sub(c1, t2)

	// disconnecting c2 cleans t1 completely
	c2.Discard()
	rtLeave("198.51.100.10", c2)
	if got := subscribers(app, t1, may); len(got) != 0 {
		t.Fatalf("after c2 left: subscribers(t1) = %d, want 0", len(got))
	}
	rtMu.Lock()
	_, leftover := rtTopics[t1]
	rtMu.Unlock()
	if leftover {
		t.Fatal("empty topic entry left in rtTopics")
	}
}

func TestDecodeLivePost(t *testing.T) {
	payload := `{"table":"aaaaaaaaaaaaaaa","k":"ping","x":12.5,"y":-4.25}`

	// 1. RereadableReadCloser: decodes once and rewinds for RequestInfo()
	req := httptest.NewRequest(http.MethodPost, "/api/board/live", bytes.NewReader([]byte(payload)))
	req.Header.Set("Content-Type", "application/json")
	req.Body = &router.RereadableReadCloser{ReadCloser: req.Body}
	e := &core.RequestEvent{Event: router.Event{Request: req, Response: httptest.NewRecorder()}}
	b, err := decodeLivePost(e)
	if err != nil || b.Table != "aaaaaaaaaaaaaaa" || b.K != "ping" || b.X != 12.5 || b.Y != -4.25 {
		t.Fatalf("decodeLivePost(rereadable) = %+v, err=%v", b, err)
	}
	if info, err := e.RequestInfo(); err != nil || info.Body["table"] != "aaaaaaaaaaaaaaa" {
		t.Fatalf("RequestInfo after decodeLivePost failed: %+v, err=%v", info, err)
	}

	// 2. Plain body (not Rereader): still rewinds for RequestInfo()
	req2 := httptest.NewRequest(http.MethodPost, "/api/board/live", bytes.NewReader([]byte(payload)))
	req2.Header.Set("Content-Type", "application/json")
	e2 := &core.RequestEvent{Event: router.Event{Request: req2, Response: httptest.NewRecorder()}}
	if _, err := decodeLivePost(e2); err != nil {
		t.Fatalf("decodeLivePost(plain): %v", err)
	}
	if info, err := e2.RequestInfo(); err != nil || info.Body["k"] != "ping" {
		t.Fatalf("RequestInfo after plain decodeLivePost failed: %+v, err=%v", info, err)
	}

	// 3. Oversized chunked body (ContentLength == -1) returns 413
	big := bytes.Repeat([]byte("a"), liveBody+10)
	req3 := httptest.NewRequest(http.MethodPost, "/api/board/live", bytes.NewReader(big))
	req3.ContentLength = -1
	e3 := &core.RequestEvent{Event: router.Event{Request: req3, Response: httptest.NewRecorder()}}
	if _, err := decodeLivePost(e3); err == nil {
		t.Fatal("oversized chunked body should be refused")
	} else if ae, ok := err.(*router.ApiError); !ok || ae.Status != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized chunked body: want 413, got %v", err)
	}

	// 4. Invalid JSON returns 400
	req4 := httptest.NewRequest(http.MethodPost, "/api/board/live", bytes.NewReader([]byte(`{bad`)))
	e4 := &core.RequestEvent{Event: router.Event{Request: req4, Response: httptest.NewRecorder()}}
	if _, err := decodeLivePost(e4); err == nil {
		t.Fatal("invalid JSON should be refused")
	} else if ae, ok := err.(*router.ApiError); !ok || ae.Status != http.StatusBadRequest {
		t.Fatalf("invalid JSON: want 400, got %v", err)
	}
}
