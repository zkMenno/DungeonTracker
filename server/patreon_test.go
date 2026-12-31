// Patreon supporters (#647, server/patreon.go). Why: payments-adjacent stored data and a sign-in-like flow, so this
// pins what Menno decided and what must never happen:
//   - tier → storage comes from config (PATREON_TIERS), never constants; €1.99 +500 MB to 1 GB, €3.99 +1,500 MB to
//     2 GB; staff-set storage never shrinks; an unlisted tier or a lapsed patron gets nothing extra;
//   - only the browser that started a link can finish it, and only before it expires; one Patreon account links to
//     one Dungeon Tracker account;
//   - nobody reads another player's link (REVIEW.md R5), not through /api/patreon/me nor the records API;
//   - webhooks count only with Patreon's signature; a lapsed or deleted pledge ends the perks, nothing is deleted;
//   - the daily check changes nothing when Patreon can't be read (an outage never takes perks away);
//   - every write twice at the same moment, and again later, counts once, and says what really happened (#1207);
//   - the routes skip the JS gate (they may wait on Patreon) and answer 404 until the client is configured.
package main

import (
	"crypto/hmac"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// invented values only: tier 111 is the €1.99 tier, 222 the €3.99 one, 333 a tier not in the config
var patreonEnv = map[string]string{
	"PATREON_CLIENT_ID": "test-client", "PATREON_CLIENT_SECRET": "test-secret", "PATREON_CREATOR_TOKEN": "test-creator",
	"PATREON_WEBHOOK_SECRET": "test-hook", "PATREON_CAMPAIGN_ID": "900", "PATREON_TIERS": "111:500:1024, 222:1500:2048",
	"ORIGIN": "https://staging.example.test",
}

func withPatreonEnv(t testing.TB, env map[string]string) {
	old := patreonGet
	patreonGet = func(k string) string { return env[k] }
	t.Cleanup(func() { patreonGet = old })
}

func str(s string) *string { return &s }

func member(status string, tiers ...string) *jMember {
	m := &jMember{Type: "member"}
	if status != "" {
		m.Attributes.PatronStatus = str(status)
	}
	for _, id := range tiers {
		m.Relationships.Tiers.Data = append(m.Relationships.Tiers.Data, jRef{ID: id, Type: "tier"})
	}
	return m
}

func TestPatreonTiersAreConfig(t *testing.T) {
	withPatreonEnv(t, map[string]string{"PATREON_TIERS": "111:500:1024,bad,222:1500:2048,333:x:1,abc:1:1,444:1:999999"})
	got := patreonTiers()
	want := map[string]patreonTier{"111": {500, 1024}, "222": {1500, 2048}}
	if len(got) != len(want) || got["111"] != want["111"] || got["222"] != want["222"] {
		t.Fatalf("tiers %v, want %v (malformed entries skipped)", got, want)
	}
}

func TestPatreonJudge(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	tiers := patreonTiers()
	cases := []struct {
		name string
		m    *jMember
		want membership
	}{
		{"not a member", nil, membership{}},
		{"€1.99 active", member("active_patron", "111"), membership{"111", true, patreonTier{500, 1024}}},
		{"€3.99 active", member("active_patron", "222"), membership{"222", true, patreonTier{1500, 2048}}},
		{"both: the bigger", member("active_patron", "111", "222"), membership{"222", true, patreonTier{1500, 2048}}},
		{"lapsed", member("former_patron", "111"), membership{"111", false, patreonTier{}}},
		{"declined payment", member("declined_patron", "222"), membership{"222", false, patreonTier{}}},
		{"follower, no status", member("", "222"), membership{"222", false, patreonTier{}}},
		{"unlisted tier", member("active_patron", "333"), membership{}},
	}
	for _, c := range cases {
		if got := judge(c.m, tiers); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestPatreonStateOnlyThisAccount(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	now := time.Now()
	s := makeState("abcdefghijklmno", now)
	if !stateOK(s, "abcdefghijklmno", now) {
		t.Fatal("a fresh state for this account must be accepted")
	}
	for name, ok := range map[string]bool{
		"another account finishing it": stateOK(s, "zzzzzzzzzzzzzzz", now),
		"signed out":                   stateOK(s, "", now),
		"expired":                      stateOK(s, "abcdefghijklmno", now.Add(patreonStateTTL+time.Minute)),
		"another account written in":   stateOK("zzzzzzzzzzzzzzz"+s[15:], "zzzzzzzzzzzzzzz", now),
		"garbage":                      stateOK("x.y", "abcdefghijklmno", now),
	} {
		if ok {
			t.Errorf("%s: accepted", name)
		}
	}
}

// patreonApp: a test app with the link collection as the migration makes it, storage_mb on users, the tables the
// quota counts, and three accounts.
func patreonApp(t testing.TB) (*tests.TestApp, map[string]*core.Record) {
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	users, _ := app.FindCollectionByNameOrId("users")
	users.Fields.Add(&core.NumberField{Name: "storage_mb", OnlyInt: true, Hidden: true})
	if err := app.Save(users); err != nil {
		t.Fatal(err)
	}
	links := core.NewBaseCollection(patreonColl) // every rule nil: superusers only, as in the migration
	links.Fields.Add(&core.RelationField{Name: "user", CollectionId: users.Id, MaxSelect: 1, CascadeDelete: true, Required: true},
		&core.TextField{Name: "patreon_id", Required: true}, &core.TextField{Name: "tier"}, &core.BoolField{Name: "active"},
		&core.NumberField{Name: "plus_mb"}, &core.NumberField{Name: "cap_mb"}, &core.DateField{Name: "checked"})
	links.AddIndex("idx_patreon_links_user", true, "user", "")
	links.AddIndex("idx_patreon_links_pid", true, "patreon_id", "")
	if err := app.Save(links); err != nil {
		t.Fatal(err)
	}
	keys := core.NewBaseCollection("once_keys") // as pb_migrations/1765750000_once_keys.js
	keys.Fields.Add(&core.TextField{Name: "k", Required: true, Min: 64, Max: 64, Hidden: true})
	keys.AddIndex("idx_once_keys_k", true, "k", "")
	if err := app.Save(keys); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"board_handouts (dm TEXT, bytes INT)", "board_scenes (dm TEXT, kind TEXT, updated TEXT, bytes INT)",
		"board_stickers (dm TEXT, bytes INT)", "board_maps (by TEXT, bytes INT)", "foe_pics (owner TEXT, bytes INT)", "npcs (owner TEXT, bytes INT)"} {
		if _, err := app.DB().NewQuery("CREATE TABLE " + q).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	who := map[string]*core.Record{}
	for _, n := range []string{"ana", "bo", "cy"} {
		u := core.NewRecord(users)
		u.Set("email", n+"@patreon.test")
		u.SetPassword("Passw0rd-x1")
		if err := app.Save(u); err != nil {
			t.Fatal(err)
		}
		who[n] = u
	}
	return app, who
}

func setLink(t testing.TB, app core.App, uid, pid string, m membership) *core.Record {
	col, _ := app.FindCollectionByNameOrId(patreonColl)
	r := core.NewRecord(col)
	r.Set("user", uid)
	r.Set("patreon_id", pid)
	keep(r, m)
	if err := app.Save(r); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestPatreonQuota(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	app, who := patreonApp(t)
	defer app.Cleanup()
	mb := func(uid string) int64 { return quotaFor(app, uid) >> 20 }
	if q := mb(who["ana"].Id); q != 200 {
		t.Fatalf("no link: %d MB, want the free 200", q)
	}
	tiers := patreonTiers()
	r := setLink(t, app, who["ana"].Id, "1", judge(member("active_patron", "111"), tiers))
	if q := mb(who["ana"].Id); q != 700 {
		t.Fatalf("€1.99: %d MB, want 200 + 500", q)
	}
	keep(r, judge(member("active_patron", "222"), tiers))
	_ = app.Save(r)
	if q := mb(who["ana"].Id); q != 1700 {
		t.Fatalf("€3.99: %d MB, want 200 + 1,500", q)
	}
	// referrals will raise the base later (up to 500 MB); the tier cap holds the total: 1 GB and 2 GB
	who["ana"].Set("storage_mb", 900)
	_ = app.Save(who["ana"])
	if q := mb(who["ana"].Id); q != 2048 {
		t.Fatalf("€3.99 on a 900 MB base: %d MB, want the 2 GB cap", q)
	}
	// a friend staff gave 5 GB keeps it
	who["ana"].Set("storage_mb", 5000)
	_ = app.Save(who["ana"])
	if q := mb(who["ana"].Id); q != 5000 {
		t.Fatalf("staff-set 5,000 MB with a tier: %d MB, nobody's space shrinks", q)
	}
	// lapsed: back to the base, the link (and every upload) stays
	who["ana"].Set("storage_mb", 0)
	_ = app.Save(who["ana"])
	keep(r, judge(member("former_patron", "222"), tiers))
	_ = app.Save(r)
	if q := mb(who["ana"].Id); q != 200 {
		t.Fatalf("lapsed: %d MB, want 200", q)
	}
}

// fakePatreon: Patreon's token, identity and members endpoints with invented data
type fakePatreon struct {
	srv     *httptest.Server
	who     string // the Patreon user the identity endpoint answers for
	status  string
	tier    string
	members string // the members page's JSON
	down    bool
	once    bool         // a code works once, as Patreon's do
	asked   atomic.Int32 // how often a code was handed in
	used    atomic.Bool
}

func newFakePatreon(t testing.TB) *fakePatreon {
	f := &fakePatreon{who: "5001", status: "active_patron", tier: "222"}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if f.down {
			http.Error(w, "down", 503)
			return
		}
		switch {
		case r.URL.Path == "/api/oauth2/token":
			_ = r.ParseForm()
			f.asked.Add(1)
			if r.Form.Get("code") != "good-code" || r.Form.Get("client_secret") != "test-secret" || r.Form.Get("redirect_uri") != "https://staging.example.test/api/patreon/callback" {
				http.Error(w, `{"error":"invalid_grant"}`, 400)
				return
			}
			if f.once && f.used.Swap(true) {
				http.Error(w, `{"error":"invalid_grant"}`, 400)
				return
			}
			fmt.Fprint(w, `{"access_token":"user-token","refresh_token":"never-kept"}`)
		case r.URL.Path == "/api/oauth2/v2/identity" && r.Header.Get("Authorization") == "Bearer user-token":
			fmt.Fprintf(w, `{"data":{"id":%q,"type":"user"},"included":[
				{"id":"m-other","type":"member","attributes":{"patron_status":"active_patron"},"relationships":{"campaign":{"data":{"id":"777","type":"campaign"}},"currently_entitled_tiers":{"data":[{"id":"222","type":"tier"}]}}},
				{"id":"m1","type":"member","attributes":{"patron_status":%q},"relationships":{"campaign":{"data":{"id":"900","type":"campaign"}},"currently_entitled_tiers":{"data":[{"id":%q,"type":"tier"}]}}}]}`, f.who, f.status, f.tier)
		case strings.HasPrefix(r.URL.Path, "/api/oauth2/v2/campaigns/900/members") && r.Header.Get("Authorization") == "Bearer test-creator":
			fmt.Fprint(w, f.members)
		default:
			http.Error(w, "no", 401)
		}
	}))
	oldW, oldA := patreonWWW, patreonAPI
	patreonWWW, patreonAPI = f.srv.URL, f.srv.URL+"/api/oauth2"
	t.Cleanup(func() { f.srv.Close(); patreonWWW, patreonAPI = oldW, oldA })
	return f
}

// call: one request against the app's router with the Patreon routes on; returns the recorder
func call(t testing.TB, app *tests.TestApp, method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r, err := apisNewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func tokOf(t testing.TB, u *core.Record) string {
	s, err := u.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// link: the whole round trip for account u (start, Patreon, the callback, the Account card's finish); returns the
// finish's result word
func link(t testing.TB, app *tests.TestApp, u *core.Record, code string) string {
	t.Helper()
	rec := call(t, app, "POST", "/api/patreon/start", "", map[string]string{"Authorization": tokOf(t, u)})
	if rec.Code != 200 || len(rec.Result().Cookies()) != 0 {
		t.Fatalf("start: %d %s (and no cookie: the privacy page says the app uses none)", rec.Code, rec.Body)
	}
	var out struct{ URL string }
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	au, _ := url.Parse(out.URL)
	back := call(t, app, "GET", "/api/patreon/callback?code="+code+"&state="+url.QueryEscape(au.Query().Get("state")), "", nil)
	bu, _ := url.Parse(back.Header().Get("Location"))
	if bu.Path != "/" || bu.Query().Get("patreon") != "back" || bu.Fragment != "account" {
		t.Fatalf("callback sent the browser to %q", back.Header().Get("Location"))
	}
	return finish(t, app, u, bu.Query().Get("code"), bu.Query().Get("state"))
}

func finish(t testing.TB, app *tests.TestApp, u *core.Record, code, state string) string {
	b, _ := json.Marshal(map[string]string{"code": code, "state": state})
	rec := call(t, app, "POST", "/api/patreon/finish", string(b), map[string]string{"Authorization": tokOf(t, u), "Content-Type": "application/json"})
	var r struct{ Result string }
	_ = json.Unmarshal(rec.Body.Bytes(), &r)
	return r.Result
}

func TestPatreonLinkFlowAndPrivacy(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	f := newFakePatreon(t)
	app, who := patreonApp(t)
	defer app.Cleanup()

	if got := link(t, app, who["ana"], "good-code"); got != "linked" {
		t.Fatalf("ana's link went to %q", got)
	}
	r, err := app.FindFirstRecordByFilter(patreonColl, "user = {:u}", map[string]any{"u": who["ana"].Id})
	if err != nil || r.GetString("patreon_id") != "5001" || !r.GetBool("active") || r.GetInt("plus_mb") != 1500 || r.GetString("tier") != "222" {
		t.Fatalf("ana's link: %v %v", r, err)
	}
	for _, f := range []string{"token", "refresh", "email", "name"} {
		if r.Collection().Fields.GetByName(f) != nil {
			t.Fatalf("the link must not keep %q", f)
		}
	}
	// the same Patreon account can't land on a second Dungeon Tracker account
	if got := link(t, app, who["bo"], "good-code"); got != "taken" {
		t.Fatalf("bo linking ana's Patreon: %q", got)
	}
	// a bad code or a cancel stores nothing
	f.who = "5002"
	if got := link(t, app, who["bo"], "bad-code"); got != "failed" {
		t.Fatalf("bad code: %q", got)
	}
	if n, _ := app.CountRecords(patreonColl); n != 1 {
		t.Fatalf("%d links after the refused ones, want 1", n)
	}
	// a link cy started can't be finished by bo (someone else's link landing on your account)
	if got := finish(t, app, who["bo"], "good-code", makeState(who["cy"].Id, time.Now())); got != "expired" {
		t.Fatalf("bo finishing cy's link: %q", got)
	}
	// a cancel on Patreon goes back to the Account card with nothing stored
	if loc := call(t, app, "GET", "/api/patreon/callback?error=access_denied&state=x", "", nil).Header().Get("Location"); loc != "/?patreon=cancelled#account" {
		t.Fatalf("cancel: %q", loc)
	}
	if n, _ := app.CountRecords(patreonColl); n != 1 {
		t.Fatalf("%d links, want 1", n)
	}
	if rec := call(t, app, "POST", "/api/patreon/finish", `{"code":"good-code","state":"x"}`, map[string]string{"Content-Type": "application/json"}); rec.Code != 401 {
		t.Fatalf("finish signed out: %d", rec.Code)
	}

	// R5: each player sees only their own link
	me := func(u *core.Record) string {
		return call(t, app, "GET", "/api/patreon/me", "", map[string]string{"Authorization": tokOf(t, u)}).Body.String()
	}
	if b := me(who["ana"]); !strings.Contains(b, `"active":true`) || !strings.Contains(b, `"quotaBytes":`+fmt.Sprint(int64(1700)<<20)) {
		t.Fatalf("ana's own: %s", b)
	}
	if b := me(who["bo"]); !strings.Contains(b, `"linked":false`) || strings.Contains(b, "5001") {
		t.Fatalf("bo sees: %s", b)
	}
	if rec := call(t, app, "GET", "/api/patreon/me", "", nil); rec.Code != 401 {
		t.Fatalf("signed out: %d", rec.Code)
	}
	for _, p := range []string{"/api/collections/patreon_links/records", "/api/collections/patreon_links/records/" + r.Id} {
		if b := call(t, app, "GET", p, "", map[string]string{"Authorization": tokOf(t, who["bo"])}).Body.String(); strings.Contains(b, "5001") {
			t.Fatalf("records API %s gave another player's link: %s", p, b)
		}
		if b := call(t, app, "GET", p, "", map[string]string{"Authorization": tokOf(t, who["ana"])}).Body.String(); strings.Contains(b, "5001") {
			t.Fatalf("records API %s: links are server-only, even your own: %s", p, b)
		}
	}

	// unlink: the link goes, the account and uploads don't
	if rec := call(t, app, "POST", "/api/patreon/unlink", "", map[string]string{"Authorization": tokOf(t, who["ana"])}); rec.Code != 200 {
		t.Fatalf("unlink: %d", rec.Code)
	}
	if n, _ := app.CountRecords(patreonColl); n != 0 {
		t.Fatal("the link is still there after unlink")
	}
	if quotaFor(app, who["ana"].Id)>>20 != 200 {
		t.Fatal("unlinked: quota must be back to 200 MB")
	}
}

func sign(body, secret string) string {
	h := hmac.New(md5.New, []byte(secret))
	h.Write([]byte(body))
	return hex.EncodeToString(h.Sum(nil))
}

func hookBody(pid, status, tier string) string {
	return fmt.Sprintf(`{"data":{"id":"m1","type":"member","attributes":{"patron_status":%q},"relationships":{"campaign":{"data":{"id":"900","type":"campaign"}},"user":{"data":{"id":%q,"type":"user"}},"currently_entitled_tiers":{"data":[{"id":%q,"type":"tier"}]}}}}`, status, pid, tier)
}

func TestPatreonWebhook(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	app, who := patreonApp(t)
	defer app.Cleanup()
	setLink(t, app, who["ana"].Id, "5001", judge(member("active_patron", "111"), patreonTiers()))
	send := func(event, body, sig string) int {
		return call(t, app, "POST", "/api/patreon/webhook", body, map[string]string{"X-Patreon-Event": event, "X-Patreon-Signature": sig}).Code
	}
	active := func() bool {
		r, _ := app.FindFirstRecordByFilter(patreonColl, "user = {:u}", map[string]any{"u": who["ana"].Id})
		return r != nil && r.GetBool("active")
	}
	b := hookBody("5001", "former_patron", "111")
	if c := send("members:pledge:update", b, sign(b, "wrong")); c != 401 || !active() {
		t.Fatalf("a forged webhook: %d, perks kept %v (want 401, kept)", c, active())
	}
	if c := send("members:pledge:update", b, ""); c != 401 || !active() {
		t.Fatalf("an unsigned webhook: %d", c)
	}
	up := hookBody("5001", "active_patron", "222")
	if c := send("members:pledge:update", up, sign(up, "test-hook")); c != 204 || quotaFor(app, who["ana"].Id)>>20 != 1700 {
		t.Fatalf("upgrade to €3.99: %d, quota %d MB", c, quotaFor(app, who["ana"].Id)>>20)
	}
	if c := send("members:pledge:update", b, sign(b, "test-hook")); c != 204 || active() {
		t.Fatalf("lapsed: %d, still active %v", c, active())
	}
	again := hookBody("5001", "active_patron", "111")
	_ = send("members:pledge:create", again, sign(again, "test-hook"))
	// a cancelled pledge: Patreon still says active_patron until the paid month ends, so the perks stay till then
	if c := send("members:pledge:delete", again, sign(again, "test-hook")); c != 204 || !active() {
		t.Fatalf("pledge cancelled, month still paid: %d, active %v (want kept)", c, active())
	}
	gone := hookBody("5001", "former_patron", "111")
	if c := send("members:pledge:delete", gone, sign(gone, "test-hook")); c != 204 || active() {
		t.Fatalf("pledge ended: %d, still active %v", c, active())
	}
	if n, _ := app.CountRecords(patreonColl); n != 1 {
		t.Fatal("a lapsed patron's link must stay (perks end, nothing is deleted)")
	}
	stranger := hookBody("9999", "active_patron", "222")
	if c := send("members:pledge:create", stranger, sign(stranger, "test-hook")); c != 204 {
		t.Fatalf("an unlinked patron: %d, want 204 and nothing stored", c)
	}
	if n, _ := app.CountRecords(patreonColl); n != 1 {
		t.Fatal("a webhook for an unlinked patron stored a link")
	}
}

func TestPatreonDailyCheck(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	f := newFakePatreon(t)
	app, who := patreonApp(t)
	defer app.Cleanup()
	tiers := patreonTiers()
	setLink(t, app, who["ana"].Id, "5001", judge(member("active_patron", "111"), tiers))
	setLink(t, app, who["bo"].Id, "5002", judge(member("active_patron", "222"), tiers))
	setLink(t, app, who["cy"].Id, "5003", judge(member("former_patron", "111"), tiers))
	state := func(uid string) string {
		r, _ := app.FindFirstRecordByFilter(patreonColl, "user = {:u}", map[string]any{"u": uid})
		return fmt.Sprintf("%v/%d", r.GetBool("active"), r.GetInt("plus_mb"))
	}
	f.down = true
	patreonDaily(app)
	if state(who["ana"].Id) != "true/500" || state(who["bo"].Id) != "true/1500" {
		t.Fatal("Patreon down: the daily check must change nothing")
	}
	f.down = false
	f.members = `{"data":[],"links":{}}`
	patreonDaily(app)
	if state(who["ana"].Id) != "true/500" || state(who["bo"].Id) != "true/1500" {
		t.Fatal("Patreon listed no members while patrons are active: the daily check must change nothing (a glitch, not everyone leaving)")
	}
	// ana moved up a tier (missed webhook), bo left the campaign, cy came back
	f.members = `{"data":[
		{"id":"a","type":"member","attributes":{"patron_status":"active_patron"},"relationships":{"user":{"data":{"id":"5001","type":"user"}},"currently_entitled_tiers":{"data":[{"id":"222","type":"tier"}]}}},
		{"id":"c","type":"member","attributes":{"patron_status":"active_patron"},"relationships":{"user":{"data":{"id":"5003","type":"user"}},"currently_entitled_tiers":{"data":[{"id":"111","type":"tier"}]}}}],"links":{}}`
	patreonDaily(app)
	for n, want := range map[string]string{"ana": "true/1500", "bo": "false/0", "cy": "true/500"} {
		if got := state(who[n].Id); got != want {
			t.Errorf("%s after the daily check: %s, want %s", n, got, want)
		}
	}
}

func TestPatreonOffUntilConfigured(t *testing.T) {
	withPatreonEnv(t, map[string]string{})
	app, who := patreonApp(t)
	defer app.Cleanup()
	for _, c := range [][2]string{{"POST", "/api/patreon/start"}, {"GET", "/api/patreon/me"}, {"POST", "/api/patreon/webhook"}, {"GET", "/api/patreon/callback"}, {"POST", "/api/patreon/finish"}} {
		if rec := call(t, app, c[0], c[1], "", map[string]string{"Authorization": tokOf(t, who["ana"])}); rec.Code != 404 {
			t.Errorf("%s %s with no client set: %d, want 404", c[0], c[1], rec.Code)
		}
	}
}

// A finish sent twice when the link does not work: every answer says what the first one came to (#1207).
func TestPatreonTwiceRefused(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	f := newFakePatreon(t)
	app, who := patreonApp(t)
	defer app.Cleanup()
	send := patreonSend(t, app)
	// finish: the answers to one state: two at once and one after (once: only one), how long that took, and how often Patreon was asked
	finish := func(u *core.Record, code, state string, once bool) (string, time.Duration, int32) {
		f.asked.Store(0)
		b, _ := json.Marshal(map[string]string{"code": code, "state": state})
		fin := func() *httptest.ResponseRecorder {
			return send("/api/patreon/finish", string(b), map[string]string{"Authorization": tokOf(t, u), "Content-Type": "application/json"})
		}
		start, rs := time.Now(), []*httptest.ResponseRecorder{}
		if once {
			rs = append(rs, fin())
		} else {
			rs = append(atOnce(fin, fin), fin())
		}
		took, said := time.Since(start), []string{}
		for _, x := range rs {
			var r struct{ Result string }
			_ = json.Unmarshal(x.Body.Bytes(), &r)
			said = append(said, r.Result)
		}
		return strings.Join(said, " "), took, f.asked.Load()
	}
	state := func(n string) string { return makeState(who[n].Id, time.Now()) }

	if got, _, n := finish(who["ana"], "bad-code", state("ana"), false); got != "failed failed failed" || n != 1 {
		t.Errorf("a code that fails: %q, Patreon asked %d times", got, n)
	}
	setLink(t, app, who["ana"].Id, "5001", judge(member("active_patron", "111"), patreonTiers()))
	if got, _, n := finish(who["ana"], "bad-code", state("ana"), false); got != "failed failed failed" || n != 1 {
		t.Errorf("a code that fails, for an account that was linked before: %q, Patreon asked %d times", got, n)
	}
	if got, _, n := finish(who["bo"], "good-code", state("bo"), false); got != "taken taken taken" || n != 1 {
		t.Errorf("another account's Patreon: %q, Patreon asked %d times", got, n)
	}
	if n, _ := app.CountRecords(patreonColl); n != 1 {
		t.Errorf("%d links, want ana's one", n)
	}

	if patreonWait != 25*time.Second || patreonWait <= 2*patreonHTTP.Timeout {
		t.Errorf("a repeat waits %v: want 25 s, longer than Patreon's two calls", patreonWait)
	}
	defer func(d time.Duration) { patreonWait = d }(patreonWait)
	patreonWait = 1500 * time.Millisecond
	// a single finish never waits
	if got, took, _ := finish(who["cy"], "bad-code", state("cy"), true); got != "failed" || took >= patreonWait {
		t.Errorf("one finish that fails: %q after %v", got, took)
	}
	// "started" and no result (the server restarted in between): failed after the wait, and a new state works
	s := state("cy")
	if err := onceKeep(app, onceHash("users", who["cy"].Id, "patreon", s, "started")); err != nil {
		t.Fatal(err)
	}
	if got, took, n := finish(who["cy"], "good-code", s, true); got != "failed" || took < patreonWait || n != 0 {
		t.Errorf("started without a result: %q after %v, Patreon asked %d times", got, took, n)
	}
	f.who = "5003"
	if got, _, _ := finish(who["cy"], "good-code", state("cy"), true); got != "linked" {
		t.Errorf("a new press after that: %q", got)
	}
}

// The routes may wait on Patreon for up to 10 s: they're Go and hold no JS engine, so no JS gate slot.
func TestPatreonSkipsTheJSGate(t *testing.T) {
	for _, p := range []string{"/api/patreon/start", "/api/patreon/callback", "/api/patreon/finish", "/api/patreon/webhook", "/api/patreon/me"} {
		if gateFor("POST", p) != nil || gateFor("GET", p) != nil {
			t.Errorf("%s waits in the JS gate", p)
		}
	}
}

// apisNewRouter: PocketBase's own routes (the records API included) plus the Patreon ones, as one handler
func apisNewRouter(app *tests.TestApp) (http.Handler, error) {
	r, err := apis.NewRouter(app)
	if err != nil {
		return nil, err
	}
	patreonRoutes(r)
	return r.BuildMux()
}

// patreonSend: a sender of POSTs to one router with the Patreon routes on
func patreonSend(t testing.TB, app *tests.TestApp) func(path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	r, err := apisNewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	return func(path, body string, hdr map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}
}

// atOnce runs every fs at the same moment
func atOnce(fs ...func() *httptest.ResponseRecorder) []*httptest.ResponseRecorder {
	out := make([]*httptest.ResponseRecorder, len(fs))
	var wg sync.WaitGroup
	gate := make(chan struct{})
	for i, fn := range fs {
		wg.Add(1)
		go func() { defer wg.Done(); <-gate; out[i] = fn() }()
	}
	close(gate)
	wg.Wait()
	return out
}

// Every Patreon write twice in the same moment, and once more after (tools/test/web/twicetest.py does the other routes):
// Patreon sends a webhook again when an answer was slow, and the page back from Patreon can finish twice.
func TestPatreonTwice(t *testing.T) {
	withPatreonEnv(t, patreonEnv)
	f := newFakePatreon(t)
	app, who := patreonApp(t)
	defer app.Cleanup()
	send, twice := patreonSend(t, app), atOnce
	links := func() int64 { n, _ := app.CountRecords(patreonColl); return n }
	ana := map[string]string{"Authorization": tokOf(t, who["ana"]), "Content-Type": "application/json"}
	f.once = true
	for round := range 10 {
		// the page back from Patreon finishes twice, and once more (the first time 3 seconds later): each says linked, one
		// link, and Patreon is asked once
		f.used.Store(false)
		f.asked.Store(0)
		b, _ := json.Marshal(map[string]string{"code": "good-code", "state": makeState(who["ana"].Id, time.Now())})
		fin := func() *httptest.ResponseRecorder { return send("/api/patreon/finish", string(b), ana) }
		res := twice(fin, fin)
		if round == 0 {
			time.Sleep(3 * time.Second)
		}
		res = append(res, fin())
		for i, x := range res {
			if x.Code != 200 || !strings.Contains(x.Body.String(), `"linked"`) {
				t.Fatalf("round %d: finish %d of 3 said %d %s, but the account is linked", round, i+1, x.Code, x.Body)
			}
		}
		if links() != 1 {
			t.Fatalf("round %d: %d links after two finishes", round, links())
		}
		if n := f.asked.Load(); n != 1 {
			t.Fatalf("round %d: Patreon was asked %d times for one state", round, n)
		}
		// a webhook delivered twice, then replayed
		up := hookBody("5001", "active_patron", "111")
		hook := func() *httptest.ResponseRecorder {
			return send("/api/patreon/webhook", up, map[string]string{"X-Patreon-Signature": sign(up, "test-hook")})
		}
		for _, x := range append(twice(hook, hook), hook()) {
			if x.Code != 204 {
				t.Fatalf("round %d: a webhook twice: %d %s", round, x.Code, x.Body)
			}
		}
		if q := quotaFor(app, who["ana"].Id) >> 20; q != 700 || links() != 1 {
			t.Fatalf("round %d: %d MB and %d links after the same webhook three times, want 700 and 1", round, q, links())
		}
		// the daily check twice at once
		f.members = `{"data":[` + strings.TrimSuffix(strings.TrimPrefix(up, `{"data":`), `}`) + `]}`
		daily := func() *httptest.ResponseRecorder { patreonDaily(app); return httptest.NewRecorder() }
		twice(daily, daily)
		if q := quotaFor(app, who["ana"].Id) >> 20; q != 700 || links() != 1 {
			t.Fatalf("round %d: %d MB and %d links after two daily checks", round, q, links())
		}
		// unlink twice while a webhook comes in: every answer clear, and the link stays gone
		un := func() *httptest.ResponseRecorder { return send("/api/patreon/unlink", "", ana) }
		for i, x := range twice(un, un, hook) {
			if x.Code >= 300 {
				t.Fatalf("round %d: unlink twice with a webhook: answer %d is %d %s", round, i+1, x.Code, x.Body)
			}
		}
		if links() != 0 {
			t.Fatalf("round %d: %d links after the unlink", round, links())
		}
	}
}
