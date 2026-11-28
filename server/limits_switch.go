// The test-only rate-limit switch (#365, claude/fast-tests-spec.md option C2): on a local test server the per-address
// limits can be turned off, so the test suite stops waiting out "a fresh minute" (every test sends from 127.0.0.1, so
// they all share one address's allowance). Turned off are PocketBase's own per-IP rules (the settings' rateLimits,
// middleware "pbRateLimit") and this server's per-address upload counter (rateOK in portrait.go: portraits, board
// maps, stickers, handouts, enemy pictures), and the support mail's per-server cap of 20 a day (#447).
// Per-account limits and the per-address lock-outs in the JS hooks (wrong
// board codes, staff sign-in) stay on: they are what the security tests check, with invented addresses.
//
// Why it can't reach staging or live: it is decided once, when the server starts, from its start command and
// environment only. No request, header, setting or database value is read, so nothing sent to a running server can
// turn it on. And it needs ALL of these, any one missing keeps every limit on:
//   - DT_TEST_NO_LIMITS=1 (the switch itself; tools/test.sh and tools/verify.sh set it);
//   - DDB_FIXTURES naming a folder: D&D Beyond answered from saved files, which only a test server does (a real server
//     with it set would have no real characters);
//   - the server listening on a loopback address only (127.0.0.1, ::1, localhost). Staging and live listen on
//     0.0.0.0:3000 inside their container (Dockerfile CMD), so this alone refuses there. It relies on that CMD: a
//     server started with no --http listens on 127.0.0.1:8090 and passes it, leaving the other guards (review, #365);
//   - ORIGIN and APP_URL unset or local. AppInfra passes ORIGIN=https://<site> to staging and live.
//
// Asked for but refused: a warning in the log saying why, and the server runs with every limit on. While it's off,
// every answer carries "X-Test-Limits: off", so a test can see which server it talks to (limits.py insists on its
// absence). tools/test/web/limitswitchtest.py proves each refusal against a real server; limits_switch_test.go the rules.
package main

import (
	"log"
	"net"
	"net/url"
	"os"
	"strings"
	"sync/atomic"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
)

// limitsOff: true only after limitSwitch allowed it at start (read by rateOK in portrait.go). Never set anywhere else.
var limitsOff atomic.Bool

// testLimitsOffKey: the app store key the JS hooks read to see the switch (true only when limitsOff is; no hook writes it)
const testLimitsOffKey = "dt:testLimitsOff"

// loopbackHost: "localhost" or a loopback IP (127.0.0.0/8, ::1). An empty host (":8090") listens everywhere: not loopback.
func loopbackHost(h string) bool {
	h = strings.Trim(h, "[]")
	if strings.EqualFold(h, "localhost") {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// localURL: an ORIGIN or APP_URL that points at this machine (or none at all).
func localURL(s string) bool {
	if s == "" {
		return true
	}
	u, err := url.Parse(s)
	return err == nil && u.Hostname() != "" && loopbackHost(u.Hostname())
}

// limitSwitch says whether the limits may be off for a server listening on addr, with getenv and isDir standing in
// for os.Getenv and a folder check (so limits_switch_test.go can try each case). asked: DT_TEST_NO_LIMITS=1 was set;
// why: the reason it was refused (empty when allowed or not asked).
func limitSwitch(addr string, getenv func(string) string, isDir func(string) bool) (off, asked bool, why string) {
	if getenv("DT_TEST_NO_LIMITS") != "1" {
		return false, false, ""
	}
	if f := getenv("DDB_FIXTURES"); f == "" || !isDir(f) {
		return false, true, "DDB_FIXTURES isn't set to a folder of saved D&D Beyond answers"
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil || !loopbackHost(host) {
		return false, true, "the server listens on " + addr + ", not on a loopback address only"
	}
	for _, k := range []string{"ORIGIN", "APP_URL"} {
		if !localURL(getenv(k)) {
			return false, true, k + " points at another machine (" + getenv(k) + ")"
		}
	}
	return true, true, ""
}

// applyLimitSwitch runs in main's OnServe, after PocketBase has added its routes: when allowed, it takes PocketBase's
// per-IP middleware off every route and marks every answer. Otherwise it changes nothing (and logs a refusal).
func applyLimitSwitch(se *core.ServeEvent) {
	isDir := func(p string) bool { st, err := os.Stat(p); return err == nil && st.IsDir() }
	off, asked, why := limitSwitch(se.Server.Addr, os.Getenv, isDir)
	if !off {
		if asked {
			log.Printf("DT_TEST_NO_LIMITS refused, every rate limit stays on: %s", why)
		}
		return
	}
	limitsOff.Store(true)
	// the support mail's 20-a-day cap (pb_hooks/feedback.pb.js) is per server, and the whole test suite runs against one
	// server, so earlier tests used it up before feedbacktest's mail (#447). Set here only, in memory, after the checks above.
	se.App.Store().Set(testLimitsOffKey, true)
	se.Router.Unbind(apis.DefaultRateLimitMiddlewareId)
	se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtTestLimits", Func: func(e *core.RequestEvent) error {
		e.Response.Header().Set("X-Test-Limits", "off")
		return e.Next()
	}})
	collectionLimitsOff(se.App)
	log.Printf("TEST SERVER: per-address rate limits are OFF (DT_TEST_NO_LIMITS, DDB_FIXTURES, %s)", se.Server.Addr)
}

// collectionLimitsOff: unbinding the middleware above only stops the limits PocketBase checks there. Its record routes
// (list, view, create, update, delete) and the code sign-in check the same rules again themselves
// (checkCollectionRateLimit in PocketBase's apis/), so "characters:create" (50 in 10 minutes), "*:requestOTP" (150)
// and "users:create" stayed on, and a full test run from 127.0.0.1 used them up after about 60 web tests (#377: "#add"
// timeouts, then hung tests). Those checks are skipped when the settings' rate limits are switched off, so on a test
// server that turned the limits off they are switched off in memory, and again after every settings reload.
// Never written to the database: a settings save (a test changing the mail settings) stores the value the database had,
// so the same database started again without the switch (limits.py, last) has every limit back. A test server
// only: a save there that asks for the limits off on purpose stores the database's value too.
func collectionLimitsOff(app core.App) {
	stored := app.Settings().RateLimits.Enabled
	app.Settings().RateLimits.Enabled = false
	app.OnSettingsReload().Bind(&hook.Handler[*core.SettingsReloadEvent]{Id: "dtTestLimitsReload", Func: func(e *core.SettingsReloadEvent) error {
		err := e.Next()
		if err == nil {
			stored = e.App.Settings().RateLimits.Enabled // only a reload that worked says what the database holds
		}
		e.App.Settings().RateLimits.Enabled = false
		return err
	}})
	keep := func(e *core.ModelEvent) error {
		st, ok := e.Model.(*core.Settings)
		if !ok {
			return e.Next()
		}
		was := st.RateLimits.Enabled
		if !was {
			st.RateLimits.Enabled = stored // the database keeps the value it had
		}
		err := e.Next()
		st.RateLimits.Enabled = was
		return err
	}
	app.OnModelCreateExecute().Bind(&hook.Handler[*core.ModelEvent]{Id: "dtTestLimitsKeepC", Func: keep})
	app.OnModelUpdateExecute().Bind(&hook.Handler[*core.ModelEvent]{Id: "dtTestLimitsKeepU", Func: keep})
}
