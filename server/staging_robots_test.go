// Tests for staging's robots.txt (server/pocketbase-main.go, stagingSite; #433): only an APP_URL or ORIGIN on
// staging. turns on the disallow-all answer, live and local keep web/robots.txt. Run: cd server && go test -run StagingRobots .
package main

import (
	"strings"
	"testing"
)

func TestStagingRobots(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want bool
	}{
		{"staging by APP_URL", map[string]string{"APP_URL": "https://staging.dungeontracker.com"}, true},
		{"staging by ORIGIN (what AppInfra passes)", map[string]string{"ORIGIN": "https://staging.dungeontracker.com"}, true},
		{"live", map[string]string{"ORIGIN": "https://dungeontracker.com"}, false},
		{"APP_URL wins over ORIGIN", map[string]string{"APP_URL": "https://dungeontracker.com", "ORIGIN": "https://staging.dungeontracker.com"}, false},
		{"a local test server", map[string]string{"ORIGIN": "http://127.0.0.1:8090"}, false},
		{"nothing set", map[string]string{}, false},
		{"staging only as a later part of the name", map[string]string{"ORIGIN": "https://notstaging.dungeontracker.com"}, false},
	}
	for _, c := range cases {
		if got := stagingSite(func(k string) string { return c.env[k] }); got != c.want {
			t.Errorf("%s: stagingSite = %v, want %v", c.name, got, c.want)
		}
	}
	if !strings.Contains(stagingRobots, "User-agent: *\nDisallow: /\n") {
		t.Errorf("staging robots.txt must disallow everything: %q", stagingRobots)
	}
}
