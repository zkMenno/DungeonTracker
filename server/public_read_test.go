// Tests for which requests the signed-out read limit counts (server/public_read.go, #548). The 429 itself, with the
// limits on, is in tools/test/web/limits.py. Run: cd server && go test -run PublicRead .
package main

import (
	"strings"
	"testing"
	"time"
)

func TestPublicReadCounted(t *testing.T) {
	// what FindCachedCollectionByNameOrId gives: a name in any case, or an id
	find := func(s string) string {
		switch strings.ToLower(s) {
		case "characters", "pbc_chars":
			return "characters"
		case "play", "notes", "tables":
			return strings.ToLower(s)
		case "pbc_tables":
			return "tables"
		}
		return ""
	}
	for _, c := range []struct {
		method, path   string
		signedIn, want bool
	}{
		{"GET", "/api/collections/characters/records", false, true},
		{"GET", "/api/collections/characters/records/abc123", false, true},
		{"GET", "/api/collections/play/records", false, true},
		{"GET", "/api/collections/notes/records/x", false, true},
		{"GET", "/api/collections/characters/records", true, false}, // signed in: PocketBase's limits only
		{"PATCH", "/api/collections/characters/records/abc", false, false},
		{"GET", "/api/collections/tables/records", false, false},
		{"GET", "/api/collections/characters/recordsx", false, false},
		{"GET", "/api/health", false, false},
		{"GET", "/api/collections/CHARACTERS/records", false, true},  // PocketBase takes any case (#548 review)
		{"GET", "/api/collections/pbc_chars/records/x", false, true}, // …or the collection's id
		{"GET", "/api/collections/pbc_tables/records", false, false},
	} {
		if got := publicReadCounted(c.method, c.path, c.signedIn, find); got != c.want {
			t.Errorf("%s %s signedIn=%v: %v, want %v", c.method, c.path, c.signedIn, got, c.want)
		}
	}
}

// An IPv6 /64 is one address for the limit: the 31st read from anywhere in it is refused.
func TestPublicReadSixtyFour(t *testing.T) {
	l, now := newLimiter(time.Minute), time.Now()
	for i := 0; i < publicReadsPerMin; i++ {
		ip := "2001:db8:1:2::" + string(rune('a'+i%6))
		if !l.ok(now, []string{lineKeys("", ip)[1]}, []int{publicReadsPerMin}) {
			t.Fatalf("read %d refused", i+1)
		}
	}
	if l.ok(now, []string{lineKeys("", "2001:db8:1:2:ffff::1")[1]}, []int{publicReadsPerMin}) {
		t.Error("read 31 from the same /64 was let through")
	}
	if !l.ok(now, []string{lineKeys("", "2001:db8:1:3::1")[1]}, []int{publicReadsPerMin}) {
		t.Error("another /64 was refused")
	}
}
