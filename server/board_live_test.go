// Pins server/board_live.go's caps (#343): a line's points, the 40 lines a table keeps, fading after a minute and the
// per-sender buckets. The route itself (who may draw, the DM's clear and lock, live delivery) is in
// tools/test/web/e2e-boarddraw.js against a local server.
package main

import (
	"math"
	"testing"
	"time"
)

func TestLivePts(t *testing.T) {
	ok := livePts([]float64{0, 0, 10.04, -20.06})
	if len(ok) != 4 || ok[2] != 10 || ok[3] != -20.1 {
		t.Fatalf("rounded points: %v", ok)
	}
	long := make([]float64, 2*liveMaxPts+2)
	for name, raw := range map[string][]float64{
		"one point": {1, 2}, "odd": {1, 2, 3}, "too many": long,
		"far": {0, 0, liveCoord + 1, 0}, "NaN": {0, 0, math.NaN(), 0}, "Inf": {0, 0, math.Inf(1), 0},
	} {
		if livePts(raw) != nil {
			t.Errorf("%s: should be refused", name)
		}
	}
	if livePts(make([]float64, 2*liveMaxPts)) == nil {
		t.Error("the most points a line may have should pass")
	}
}

func TestLiveLinesCapAndFade(t *testing.T) {
	lt := &liveTable{}
	now := time.Now()
	for i := 0; i < liveMaxLines+5; i++ {
		lt.addLine(liveLine{ID: string(rune('a' + i%26)), At: now.UnixMilli() + int64(i)})
	}
	if len(lt.lines) != liveMaxLines || lt.lines[0].At != now.UnixMilli()+5 {
		t.Fatalf("keeps the newest %d: got %d, first %d", liveMaxLines, len(lt.lines), lt.lines[0].At-now.UnixMilli())
	}
	lt.prune(now.Add(liveTTL + time.Second))
	if len(lt.lines) != 0 {
		t.Fatalf("faded lines stay: %d", len(lt.lines))
	}
}

// k "mine" (#407): only the sender's own lines go; everyone else's stay.
func TestLiveDropBy(t *testing.T) {
	lt := &liveTable{}
	for i, by := range []string{"aaa", "bbb", "aaa", "dm", "aaa"} {
		lt.addLine(liveLine{ID: string(rune('a' + i)), By: by})
	}
	if n := lt.dropBy("aaa"); n != 3 || len(lt.lines) != 2 {
		t.Fatalf("dropBy(aaa): removed %d, left %d", n, len(lt.lines))
	}
	for _, l := range lt.lines {
		if l.By == "aaa" {
			t.Fatalf("a line of aaa stayed")
		}
	}
	if n := lt.dropBy("nobody"); n != 0 || len(lt.lines) != 2 {
		t.Fatalf("dropBy(nobody) changed something: %d", n)
	}
}

func TestLiveBucket(t *testing.T) {
	var b bucket
	now := time.Now()
	n := 0
	for i := 0; i < 20; i++ {
		if b.take(now, 5, 2) {
			n++
		}
	}
	if n != 5 {
		t.Fatalf("burst of 5, got %d", n)
	}
	if !b.take(now.Add(600*time.Millisecond), 5, 2) || b.take(now.Add(600*time.Millisecond), 5, 2) {
		t.Fatal("2 a second after the burst")
	}
}

func TestLiveSweep(t *testing.T) {
	now := time.Now()
	old, locked := liveOf("aaaaaaaaaaaaaa1"), liveOf("aaaaaaaaaaaaaa2")
	old.used = now.Add(-liveIdle - time.Minute)
	locked.used, locked.locked, locked.lockAt = old.used, true, now.Add(-time.Hour)
	liveSweep(now)
	if _, ok := liveTables.Load("aaaaaaaaaaaaaa1"); ok {
		t.Error("an idle table should go")
	}
	if _, ok := liveTables.Load("aaaaaaaaaaaaaa2"); !ok {
		t.Error("a table with drawing locked stays")
	}
	liveTables.Delete("aaaaaaaaaaaaaa2")
}
