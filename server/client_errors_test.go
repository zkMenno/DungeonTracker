// What a script-error report may keep (#459, server/client_errors.go): emails, web addresses and long numbers never
// reach the log, the page kind is one of a fixed list, the browser is only name, major version and system, and the
// per-address and overall limits hold.
package main

import (
	"strings"
	"testing"
	"time"
)

func TestClientErrScrub(t *testing.T) {
	got := scrubErr("Cannot read 'name' of pip.mossbottom@example.test at https://dungeontracker.com/pipm/123456789?x=1 \x00\n", 300)
	for _, bad := range []string{"@", "example.test", "pipm", "123456789", "https", "\x00", "\n"} {
		if strings.Contains(got, bad) {
			t.Errorf("scrubErr kept %q: %q", bad, got)
		}
	}
	if !strings.Contains(got, "[email]") || !strings.Contains(got, "[link]") {
		t.Errorf("scrubErr: %q", got)
	}
	got = scrubErr(`Unexpected token, "Henry Gibbs the pirate" is not valid JSON at /pipm/123456 or ‘Ann’ in dungeontracker.com/pipm`, 300)
	if g := scrubErr("Couldn't open 'Henry Gibbs'", 300); strings.Contains(g, "Henry") {
		t.Errorf("an apostrophe let a name through: %q", g)
	}
	for _, bad := range []string{"Henry", "Ann", "pipm"} {
		if strings.Contains(got, bad) {
			t.Errorf("scrubErr kept %q: %q", bad, got)
		}
	}
	if n := len([]rune(scrubErr(strings.Repeat("é", 500), 300))); n != 300 {
		t.Errorf("scrubErr cap: %d runes", n)
	}
	if w := scrubWhere("https://dungeontracker.com/sheet-boot.js?v=1234:212:9"); w != "sheet-boot.js:212:9" {
		t.Errorf("scrubWhere: %q", w)
	}
	if w := scrubWhere("/pipm/123456789:3:1"); strings.Contains(w, "pipm") || strings.Contains(w, "123456789") {
		t.Errorf("scrubWhere kept the sheet's address: %q", w)
	}
	// IP addresses and JWT-like tokens go too (#501 item 2, review of #459): a fetch error can name the server it
	// reached or carry a sign-in token
	jwt := "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6Ijk5OXF3ZXJ0eSIsInR5cGUiOiJhdXRoIn0.dGhpcy1pcy1ub3QtYS1yZWFsLXNpZw"
	got = scrubErr("Failed from 192.168.1.20 and 10.0.0.7:8090, v6 2001:db8:85a3::8a2e:370:7334 and fe80::1, token "+jwt+" (Bearer "+jwt[:60]+")", 300)
	for _, bad := range []string{"192.168", "10.0", "2001:db8", "8a2e", "fe80", "eyJ", "dGhpcy1p", "JIUzI1"} {
		if strings.Contains(got, bad) {
			t.Errorf("scrubErr kept %q: %q", bad, got)
		}
	}
	for _, keep := range []string{"[ip]", "[token]", "Failed from"} {
		if !strings.Contains(got, keep) {
			t.Errorf("scrubErr lost %q: %q", keep, got)
		}
	}
	// addresses side by side, and a short token after "=" (review of #501)
	got = scrubErr("fe80::1 fe80::2,2001:db8::7334 tok%3DeyJhbGciOi.eyJpZCI6.c2ln 1.2.3.4,5.6.7.8", 300)
	for _, bad := range []string{"fe80", "2001", "db8", "eyJ", "1.2.3", "5.6.7"} {
		if strings.Contains(got, bad) {
			t.Errorf("scrubErr kept %q: %q", bad, got)
		}
	}
	// ordinary error text stays readable: line numbers, a time, a short word with colons
	if g := scrubErr("TypeError at sheet-boot.js:212:9 after 12:30, Foo::bar", 300); g != "TypeError at sheet-boot.js:212:9 after 12:30, Foo::bar" {
		t.Errorf("scrubErr changed ordinary text: %q", g)
	}
}

func TestClientErrBrowser(t *testing.T) {
	for ua, want := range map[string]string{
		"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36":               "Chrome 131, Android",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1": "Safari 18, iOS",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0":                                                        "Firefox 133, Windows",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0":     "Edge 131, macOS",
		"curl/8.5": "other, other",
	} {
		if got := browserOf(ua); got != want {
			t.Errorf("browserOf(%q) = %q, want %q", ua, got, want)
		}
	}
}

func TestClientErrLimits(t *testing.T) {
	was := limitsOff.Load()
	limitsOff.Store(false)
	defer limitsOff.Store(was)
	clientErrRate.Lock()
	clientErrRate.at, clientErrRate.all = map[string][]time.Time{}, nil
	clientErrRate.Unlock()
	now := time.Now()
	for i := 0; i < clientErrPerAddr; i++ {
		if !clientErrOK("ip:192.0.2.1", now) {
			t.Fatalf("report %d refused", i+1)
		}
	}
	if clientErrOK("ip:192.0.2.1", now) {
		t.Error("an address past 10 a minute still reports")
	}
	if !clientErrOK("ip:192.0.2.2", now) {
		t.Error("another address is refused")
	}
	if !clientErrOK("ip:192.0.2.1", now.Add(61*time.Second)) {
		t.Error("a minute later the address may report again")
	}
	for i := 0; i < clientErrAll; i++ {
		clientErrOK("ip:198.51.100."+string(rune('a'+i%26))+string(rune('a'+i/26)), now.Add(62*time.Second))
	}
	if clientErrOK("ip:203.0.113.9", now.Add(62*time.Second)) {
		t.Error("past the overall cap a minute, a new address still reports")
	}
}

func TestClientErrSameLineOnce(t *testing.T) {
	now := time.Now()
	if !clientErrNew("/sheet|x.js:1|boom", now) || clientErrNew("/sheet|x.js:1|boom", now.Add(time.Minute)) {
		t.Error("the same line twice within 10 minutes")
	}
	if !clientErrNew("/sheet|x.js:1|boom", now.Add(11*time.Minute)) {
		t.Error("the same line again after 10 minutes is refused")
	}
}
