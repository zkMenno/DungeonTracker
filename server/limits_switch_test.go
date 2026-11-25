// Tests for the test-only rate-limit switch (server/limits_switch.go, #365): it turns the limits off only when every
// guard holds, and any one missing (as on staging and live) keeps them on. Run: cd server && go test -run LimitSwitch .
package main

import (
	"testing"
	"time"
)

func TestLimitSwitch(t *testing.T) {
	local := map[string]string{"DT_TEST_NO_LIMITS": "1", "DDB_FIXTURES": "/fixtures"}
	with := func(k, v string) map[string]string {
		m := map[string]string{}
		for a, b := range local {
			m[a] = b
		}
		m[k] = v
		return m
	}
	isDir := func(p string) bool { return p == "/fixtures" }
	cases := []struct {
		name  string
		addr  string
		env   map[string]string
		off   bool
		asked bool
	}{
		{"a local test server with every guard: off", "127.0.0.1:8090", local, true, true},
		{"…on ::1 too", "[::1]:8090", local, true, true},
		{"…and on localhost with a local ORIGIN", "localhost:8090", with("ORIGIN", "http://127.0.0.1:8090"), true, true},
		{"not asked for: on, and nothing logged", "127.0.0.1:8090", with("DT_TEST_NO_LIMITS", ""), false, false},
		{"asked with another value than 1: on", "127.0.0.1:8090", with("DT_TEST_NO_LIMITS", "true"), false, false},
		{"no DDB_FIXTURES: on", "127.0.0.1:8090", with("DDB_FIXTURES", ""), false, true},
		{"DDB_FIXTURES not a folder: on", "127.0.0.1:8090", with("DDB_FIXTURES", "/nope"), false, true},
		{"staging and live (0.0.0.0:3000, Dockerfile): on", "0.0.0.0:3000", local, false, true},
		{"every address (:8090): on", ":8090", local, false, true},
		{"a public address: on", "203.0.113.5:8090", local, false, true},
		{"a host name: on", "dungeontracker.com:443", local, false, true},
		{"ORIGIN of staging: on", "127.0.0.1:8090", with("ORIGIN", "https://staging.dungeontracker.com"), false, true},
		{"APP_URL of live: on", "127.0.0.1:8090", with("APP_URL", "https://dungeontracker.com"), false, true},
		{"an ORIGIN that only starts like localhost: on", "127.0.0.1:8090", with("ORIGIN", "https://localhost.dungeontracker.com"), false, true},
		{"an ORIGIN that doesn't parse: on", "127.0.0.1:8090", with("ORIGIN", "::not a url"), false, true},
	}
	for _, c := range cases {
		off, asked, why := limitSwitch(c.addr, func(k string) string { return c.env[k] }, isDir)
		if off != c.off || asked != c.asked || (asked && !off && why == "") {
			t.Errorf("%s: off %v asked %v why %q; want off %v asked %v (and a reason when refused)", c.name, off, asked, why, c.off, c.asked)
		}
	}
}

// rateOK keeps counting unless the switch was allowed; with it, uploads are never refused for their address.
func TestLimitSwitchRateOK(t *testing.T) {
	now := time.Now()
	if limitsOff.Load() {
		t.Fatal("limits are off by default in go test")
	}
	k := lineKeys("ls1", "192.0.2.99")[1]
	for i := 0; i < portraitPerMin; i++ {
		rateOK(k, now)
	}
	if rateOK(k, now) {
		t.Error("limits on: the 21st upload in a minute from one address went through")
	}
	limitsOff.Store(true)
	defer limitsOff.Store(false)
	if !rateOK(k, now) {
		t.Error("limits off: an upload was refused for its address")
	}
}
