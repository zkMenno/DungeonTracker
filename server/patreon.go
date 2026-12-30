// Patreon supporters (#647, Menno 3 Dec 2026): a player links a Patreon account to their Dungeon Tracker account.
// Active patrons get extra upload storage and a supporter badge; when a membership ends the perks end, nothing is
// deleted (uploads stay, only new uploads stop while over the free amount). Perks are storage, a badge and patron art
// packs only, never a feature (project doc claude/referral-spec.md "Never a reward").
// Moves into the private supporters module once #651's loader lands: keep it self-contained (this file, its test,
// pb_migrations/1765120000_patreon_links.js and the two quota lines that call patronQuota).
//
//	POST   /api/patreon/start     signed in: {url} to send the browser to Patreon (state made for this account, 15 min)
//	GET    /api/patreon/callback  Patreon sends the browser back here; it passes code and state on to the Account card
//	POST   /api/patreon/finish    signed in, {code, state}: the state must be this account's; the code is swapped for a
//	                              token that reads the player's membership of our campaign once, then it's dropped.
//	                              The same state again gets the first one's result; Patreon isn't asked twice (#1207)
//	GET    /api/patreon/me        signed in: your own link, storage and badge (nobody reads another player's, R5)
//	POST   /api/patreon/unlink    signed in: your link goes (perks end; uploads stay)
//	POST   /api/patreon/webhook   Patreon: a pledge started, changed or ended (signed with PATREON_WEBHOOK_SECRET)
//	daily 04:17 UTC               every link checked against the campaign's member list (catches a missed webhook;
//	                              changes nothing when Patreon can't be read, so an outage never takes perks away)
//
// Config (env, set by AppInfra; the routes answer 404 while PATREON_CLIENT_ID is empty):
//
//	PATREON_CLIENT_ID, PATREON_CLIENT_SECRET   the OAuth client Menno registers
//	PATREON_CREATOR_TOKEN, PATREON_CAMPAIGN_ID the creator's token and campaign, for the daily check
//	PATREON_WEBHOOK_SECRET                     the webhook's secret
//	PATREON_TIERS   tier → storage, "tierID:plusMB:capMB,…" (Menno 3 Dec: €1.99 +500 MB to 1 GB, €3.99 +1,500 MB
//	                to 2 GB). A tier not listed gives no perks. A change applies at the next webhook or daily check.
//	ORIGIN or APP_URL  the site address; the redirect is <that>/api/patreon/callback
//
// Quota (patronQuota): base = users.storage_mb when staff set it, else 200 MB; an active patron gets
// max(base, min(base + plus, cap)), so nobody's existing space shrinks.
package main

import (
	"crypto/hmac"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/pocketbase/tools/types"
)

const patreonColl = "patreon_links"

// Patreon's addresses; tests point them at a local fake.
var (
	patreonWWW  = "https://www.patreon.com"
	patreonAPI  = "https://www.patreon.com/api/oauth2"
	patreonGet  = os.Getenv
	patreonHTTP = &http.Client{Timeout: 10 * time.Second}
)

type patreonTier struct{ plus, cap int }

// patreonTiers reads PATREON_TIERS; a malformed entry is skipped and logged (it never gives perks by mistake).
func patreonTiers() map[string]patreonTier {
	out := map[string]patreonTier{}
	for _, e := range strings.Split(patreonGet("PATREON_TIERS"), ",") {
		if e = strings.TrimSpace(e); e == "" {
			continue
		}
		p := strings.Split(e, ":")
		if len(p) != 3 {
			log.Printf("PATREON_TIERS: skipped %q (want tierID:plusMB:capMB)", e)
			continue
		}
		plus, err1 := strconv.Atoi(p[1])
		cp, err2 := strconv.Atoi(p[2])
		if err1 != nil || err2 != nil || plus < 0 || cp < 0 || cp > 100000 || !digits(p[0]) {
			log.Printf("PATREON_TIERS: skipped %q (want tierID:plusMB:capMB)", e)
			continue
		}
		out[p[0]] = patreonTier{plus, cp}
	}
	return out
}

func digits(s string) bool {
	if s == "" || len(s) > 32 {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func patreonOn() bool { return patreonGet("PATREON_CLIENT_ID") != "" }

func patreonRedirect() string {
	base := patreonGet("ORIGIN")
	if base == "" {
		base = patreonGet("APP_URL")
	}
	return strings.TrimRight(base, "/") + "/api/patreon/callback"
}

// patronQuota: the quota for an account whose base (storage_mb or 200 MB) is base bytes. One query; a missing or
// inactive link leaves base. Go's quotaFor and pb_hooks/scenes_utils.js quotaOf apply the same rule.
func patronQuota(app core.App, uid string, base int64) int64 {
	r, err := app.FindFirstRecordByFilter(patreonColl, "user = {:u} && active = true", dbx.Params{"u": uid})
	if err != nil {
		return base
	}
	plus, cp := int64(r.GetInt("plus_mb"))<<20, int64(r.GetInt("cap_mb"))<<20
	return max(base, min(base+plus, cp))
}

// ── Membership: what Patreon says → what we keep ──────────────────────────────────────────────────────────────

type jRef struct {
	ID   string `json:"id"`
	Type string `json:"type"`
}
type jMember struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Attributes struct {
		PatronStatus *string `json:"patron_status"`
	} `json:"attributes"`
	Relationships struct {
		Campaign struct{ Data *jRef }  `json:"campaign"`
		User     struct{ Data *jRef }  `json:"user"`
		Tiers    struct{ Data []jRef } `json:"currently_entitled_tiers"`
	} `json:"relationships"`
}

type membership struct {
	tier   string
	active bool
	t      patreonTier
}

// judge: an active patron of a listed tier gets that tier's perks (the biggest, if several); anything else none.
func judge(m *jMember, tiers map[string]patreonTier) membership {
	var out membership
	if m == nil {
		return out
	}
	for _, t := range m.Relationships.Tiers.Data {
		if c, ok := tiers[t.ID]; ok && (out.tier == "" || c.plus > out.t.plus) {
			out.tier, out.t = t.ID, c
		}
	}
	out.active = out.tier != "" && m.Attributes.PatronStatus != nil && *m.Attributes.PatronStatus == "active_patron"
	if !out.active {
		out.t = patreonTier{}
	}
	return out
}

// keep writes m onto the link row r (not saved).
func keep(r *core.Record, m membership) {
	r.Set("tier", m.tier)
	r.Set("active", m.active)
	r.Set("plus_mb", m.t.plus)
	r.Set("cap_mb", m.t.cap)
	r.Set("checked", types.NowDateTime())
}

// ── Linking ───────────────────────────────────────────────────────────────────────────────────────────────────

const patreonStateTTL = 15 * time.Minute

// state: "<uid>.<expiry unix>.<nonce>.<mac>". The link finishes in the signed-in page (POST /api/patreon/finish with
// the player's own sign-in), which must be the account the state was made for: a link someone else started can't
// land on your account, and no cookie is needed (the privacy page says the app uses none).
func patreonMAC(s string) string {
	h := hmac.New(sha256.New, []byte("dt-patreon-state:"+patreonGet("PATREON_CLIENT_SECRET")))
	h.Write([]byte(s))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}

func makeState(uid string, now time.Time) string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	s := uid + "." + strconv.FormatInt(now.Add(patreonStateTTL).Unix(), 10) + "." + base64.RawURLEncoding.EncodeToString(b)
	return s + "." + patreonMAC(s)
}

// stateOK: the state is ours, unexpired, and was made for account uid.
func stateOK(state, uid string, now time.Time) bool {
	p := strings.Split(state, ".")
	if len(p) != 4 || uid == "" {
		return false
	}
	exp, err := strconv.ParseInt(p[1], 10, 64)
	return err == nil && now.Unix() <= exp && hmac.Equal([]byte(p[3]), []byte(patreonMAC(strings.Join(p[:3], ".")))) &&
		hmac.Equal([]byte(p[0]), []byte(uid))
}

func patreonStart(e *core.RequestEvent) error {
	q := url.Values{"response_type": {"code"}, "client_id": {patreonGet("PATREON_CLIENT_ID")}, "redirect_uri": {patreonRedirect()},
		"scope": {"identity identity.memberships"}, "state": {makeState(e.Auth.Id, time.Now())}}
	return e.JSON(http.StatusOK, map[string]string{"url": patreonWWW + "/oauth2/authorize?" + q.Encode()})
}

// patreonCallback: Patreon sends the browser here; it only passes code and state on to the Account card, which
// finishes the link with the player's sign-in (a cancel arrives as error=…).
func patreonCallback(e *core.RequestEvent) error {
	q := e.Request.URL.Query()
	back := url.Values{"patreon": {"back"}}
	if q.Get("error") != "" || q.Get("code") == "" {
		back = url.Values{"patreon": {"cancelled"}}
	} else {
		back.Set("code", q.Get("code"))
		back.Set("state", q.Get("state"))
	}
	return e.Redirect(http.StatusSeeOther, "/?"+back.Encode()+"#account")
}

// patreonFinish: POST {code, state}, signed in. → {result}: linked, taken (that Patreon account is linked to another
// account), expired (an old or someone else's link), failed (Patreon refused or didn't answer).
// A state works once (#1207): a page that sends this again, or two at the same moment, must not hear "failed" about a link
// that worked, and Patreon takes a code only once. The first stores "started" in once_keys (once_id.go) before it asks
// Patreon, and its result after; one with the same state that finds "started" waits for that result.
func patreonFinish(e *core.RequestEvent) error {
	var in struct{ Code, State string }
	if err := e.BindBody(&in); err != nil || in.Code == "" || len(in.Code) > 512 {
		return e.BadRequestError("", nil)
	}
	res := func(r string) error { return e.JSON(http.StatusOK, map[string]string{"result": r}) }
	uid := e.Auth.Id
	if !stateOK(in.State, uid, time.Now()) {
		return res("expired")
	}
	key := func(what string) string { return onceHash("users", uid, "patreon", in.State, what) }
	again := false
	if err := e.App.RunInTransaction(func(tx core.App) (err error) {
		if again, err = onceHas(tx, key("started")); err != nil || again {
			return err
		}
		return onceKeep(tx, key("started"))
	}); err != nil {
		e.App.Logger().Error("patreon link start", "err", err.Error())
		return res("failed")
	}
	if again {
		return res(patreonResult(e, key))
	}
	failed := func() error {
		if err := onceKeep(e.App, key("failed")); err != nil { // (a repeat then says failed after its wait)
			e.App.Logger().Error("patreon link result", "err", err.Error())
		}
		return res("failed")
	}
	pid, m, err := patreonIdentity(in.Code)
	if err != nil {
		e.App.Logger().Warn("patreon link", "err", err.Error())
		return failed()
	}
	out := "linked"
	err = e.App.RunInTransaction(func(tx core.App) error {
		if other, err := tx.FindFirstRecordByFilter(patreonColl, "patreon_id = {:p}", dbx.Params{"p": pid}); err == nil && other.GetString("user") != uid {
			out = "taken"
			return onceKeep(tx, key(out))
		}
		r, err := tx.FindFirstRecordByFilter(patreonColl, "user = {:u}", dbx.Params{"u": uid})
		if err != nil {
			col, err := tx.FindCollectionByNameOrId(patreonColl)
			if err != nil {
				return err
			}
			r = core.NewRecord(col)
			r.Set("user", uid)
		}
		r.Set("patreon_id", pid)
		keep(r, judge(m, patreonTiers()))
		if err := tx.Save(r); err != nil {
			return err
		}
		return onceKeep(tx, key(out)) // with the link itself: never one without the other
	})
	if err != nil {
		e.App.Logger().Error("patreon link save", "err", err.Error())
		return failed()
	}
	return res(out)
}

// patreonWait: how long a repeat waits for the first one's result: longer than Patreon's two calls take at most
// (patreonHTTP, 10 s each). A variable only for the tests.
var patreonWait = 25 * time.Second

// patreonResult: what the first finish with this state came to. None in time (a server restart in between): failed, and a
// new press starts with a new state.
func patreonResult(e *core.RequestEvent, key func(string) string) string {
	for end := time.Now().Add(patreonWait); ; {
		for _, r := range []string{"linked", "taken", "failed"} {
			if ok, _ := onceHas(e.App, key(r)); ok {
				return r
			}
		}
		if time.Now().After(end) {
			return "failed"
		}
		select {
		case <-e.Request.Context().Done(): // nobody waits for the answer any more
			return "failed"
		case <-time.After(200 * time.Millisecond):
		}
	}
}

// patreonIdentity swaps the code for a token and reads, once, who the player is on Patreon and their membership of
// our campaign (nil when not a member). The token is dropped after.
func patreonIdentity(code string) (string, *jMember, error) {
	form := url.Values{"grant_type": {"authorization_code"}, "code": {code}, "client_id": {patreonGet("PATREON_CLIENT_ID")},
		"client_secret": {patreonGet("PATREON_CLIENT_SECRET")}, "redirect_uri": {patreonRedirect()}}
	res, err := patreonHTTP.PostForm(patreonAPI+"/token", form)
	if err != nil {
		return "", nil, err
	}
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	err = readJSON(res, &tok)
	if err != nil || tok.AccessToken == "" {
		return "", nil, fmt.Errorf("token: %v", err)
	}
	var id struct {
		Data     jRef      `json:"data"`
		Included []jMember `json:"included"`
	}
	if err := patreonRead(patreonAPI+"/v2/identity?include=memberships.campaign,memberships.currently_entitled_tiers&fields%5Bmember%5D=patron_status",
		tok.AccessToken, &id); err != nil {
		return "", nil, err
	}
	if !digits(id.Data.ID) {
		return "", nil, errors.New("identity: no user id")
	}
	camp := patreonGet("PATREON_CAMPAIGN_ID")
	for i := range id.Included {
		m := &id.Included[i]
		if m.Type == "member" && m.Relationships.Campaign.Data != nil && m.Relationships.Campaign.Data.ID == camp {
			return id.Data.ID, m, nil
		}
	}
	return id.Data.ID, nil, nil
}

func patreonRead(u, token string, v any) error {
	req, err := http.NewRequest(http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", "DungeonTracker (dungeontracker.com)")
	res, err := patreonHTTP.Do(req)
	if err != nil {
		return err
	}
	return readJSON(res, v)
}

func readJSON(res *http.Response, v any) error {
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("patreon %d", res.StatusCode)
	}
	return json.Unmarshal(b, v)
}

// ── Your own link ─────────────────────────────────────────────────────────────────────────────────────────────

func patreonMe(e *core.RequestEvent) error {
	base := baseQuota(e.App, e.Auth.Id)
	used, _ := handoutBytes(e.App, e.Auth.Id)
	out := map[string]any{"linked": false, "active": false, "usedBytes": used, "quotaBytes": base}
	if r, err := e.App.FindFirstRecordByFilter(patreonColl, "user = {:u}", dbx.Params{"u": e.Auth.Id}); err == nil {
		out["linked"], out["active"] = true, r.GetBool("active")
		out["patreonId"], out["tier"], out["checked"] = r.GetString("patreon_id"), r.GetString("tier"), r.GetString("checked") // your own, for Download my data
		out["quotaBytes"] = patronQuota(e.App, e.Auth.Id, base)
	}
	return e.JSON(http.StatusOK, out)
}

func patreonUnlink(e *core.RequestEvent) error {
	if r, err := e.App.FindFirstRecordByFilter(patreonColl, "user = {:u}", dbx.Params{"u": e.Auth.Id}); err == nil {
		if err := e.App.Delete(r); err != nil {
			return e.InternalServerError("", err)
		}
	}
	return e.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// ── Patreon tells us ──────────────────────────────────────────────────────────────────────────────────────────

func patreonWebhook(e *core.RequestEvent) error {
	secret := patreonGet("PATREON_WEBHOOK_SECRET")
	body, err := io.ReadAll(e.Request.Body)
	if err != nil || secret == "" {
		return e.BadRequestError("", nil)
	}
	h := hmac.New(md5.New, []byte(secret)) // Patreon signs with HMAC-MD5 (their webhook docs)
	h.Write(body)
	if !hmac.Equal([]byte(strings.ToLower(e.Request.Header.Get("X-Patreon-Signature"))), []byte(hex.EncodeToString(h.Sum(nil)))) {
		return e.UnauthorizedError("", nil)
	}
	var doc struct {
		Data jMember `json:"data"`
	}
	if json.Unmarshal(body, &doc) != nil || doc.Data.Relationships.User.Data == nil {
		return e.BadRequestError("", nil)
	}
	if c := doc.Data.Relationships.Campaign.Data; c != nil && c.ID != patreonGet("PATREON_CAMPAIGN_ID") {
		return e.NoContent(http.StatusNoContent)
	}
	// every event, :delete included, is judged by its patron_status: a cancelled pledge stays active_patron until the
	// paid month ends (Menno, 3 Dec: perks end when Patreon ends the membership), and the daily check catches the end
	m := judge(&doc.Data, patreonTiers())
	r, err := e.App.FindFirstRecordByFilter(patreonColl, "patreon_id = {:p}", dbx.Params{"p": doc.Data.Relationships.User.Data.ID})
	if err != nil {
		return e.NoContent(http.StatusNoContent) // not linked (yet): the link reads the membership itself
	}
	keep(r, m)
	if err := e.App.Save(r); err != nil {
		return e.InternalServerError("", err)
	}
	return e.NoContent(http.StatusNoContent)
}

// patreonDaily: every link against the campaign's member list. Any read error → nothing changes.
func patreonDaily(app core.App) {
	camp, tok := patreonGet("PATREON_CAMPAIGN_ID"), patreonGet("PATREON_CREATOR_TOKEN")
	if !patreonOn() || camp == "" || tok == "" {
		return
	}
	members := map[string]*jMember{}
	next := patreonAPI + "/v2/campaigns/" + url.PathEscape(camp) + "/members?include=user,currently_entitled_tiers&fields%5Bmember%5D=patron_status&page%5Bcount%5D=500"
	for pages := 0; next != "" && pages < 200; pages++ { // shortcut: 200 pages of 500 = 100,000 patrons; past it the check stops changing anything (logged), page in parts then
		var page struct {
			Data  []jMember `json:"data"`
			Links struct {
				Next string `json:"next"`
			} `json:"links"`
		}
		if err := patreonRead(next, tok, &page); err != nil {
			app.Logger().Warn("patreon daily check: nothing changed", "err", err.Error())
			return
		}
		for i := range page.Data {
			if u := page.Data[i].Relationships.User.Data; u != nil {
				members[u.ID] = &page.Data[i]
			}
		}
		next = page.Links.Next
	}
	if next != "" {
		app.Logger().Warn("patreon daily check: too many pages, nothing changed")
		return
	}
	links, err := app.FindAllRecords(patreonColl)
	if err != nil {
		return
	}
	if len(members) == 0 {
		for _, r := range links {
			if r.GetBool("active") { // an empty list while patrons are active is more likely a glitch than everyone leaving at once
				app.Logger().Warn("patreon daily check: Patreon listed no members, nothing changed")
				return
			}
		}
	}
	tiers := patreonTiers()
	for _, r := range links {
		keep(r, judge(members[r.GetString("patreon_id")], tiers))
		if err := app.Save(r); err != nil {
			app.Logger().Error("patreon daily check", "err", err.Error())
		}
	}
}

// ── Wiring ────────────────────────────────────────────────────────────────────────────────────────────────────

// patreonPath: Go routes that may wait on Patreon (up to 10 s), so they skip the JS gate (server/js_gate.go).
func patreonPath(method, p string) bool { return strings.HasPrefix(p, "/api/patreon/") }

func patreonRoutes(r *router.Router[*core.RequestEvent]) {
	on := func(f func(*core.RequestEvent) error) func(*core.RequestEvent) error {
		return func(e *core.RequestEvent) error {
			if !patreonOn() {
				return e.NotFoundError("", nil)
			}
			return f(e)
		}
	}
	r.POST("/api/patreon/start", on(patreonStart)).Bind(apis.RequireAuth("users"))
	r.GET("/api/patreon/callback", on(patreonCallback))
	r.POST("/api/patreon/finish", on(patreonFinish)).Bind(apis.RequireAuth("users"))
	r.GET("/api/patreon/me", on(patreonMe)).Bind(apis.RequireAuth("users"))
	r.POST("/api/patreon/unlink", on(patreonUnlink)).Bind(apis.RequireAuth("users"))
	r.POST("/api/patreon/webhook", on(patreonWebhook))
}

func registerPatreon(app core.App) {
	app.Cron().MustAdd("patreonDaily", "17 4 * * *", func() { patreonDaily(app) })
}
