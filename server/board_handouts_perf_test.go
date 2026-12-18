// Benchmarks and regression tests for handoutBytes (server/board_handouts.go).
// Why: handoutBytes sums storage across 8 tables on every upload and quota check; collapsing the 8 round-trips
// into one SQLite query must keep exact parity across every table, join condition, and empty-table edge case.
// Run: cd server && go test -run TestHandoutBytes . && go test -bench=BenchmarkHandoutBytes -benchmem -run=^$ .
package main

import (
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/tests"
)

// handoutBytesApp creates a real SQLite test app with all 8 quota tables and tables.
func handoutBytesApp(tb testing.TB) *tests.TestApp {
	tb.Helper()
	app, err := tests.NewTestApp()
	if err != nil {
		tb.Fatal(err)
	}
	for _, ddl := range []string{
		"CREATE TABLE tables (id TEXT PRIMARY KEY, dm TEXT, codm TEXT)",
		"CREATE TABLE board_handouts (dm TEXT, bytes INT)",
		"CREATE TABLE board_scenes (dm TEXT, kind TEXT, updated TEXT, bytes INT)",
		"CREATE TABLE board_stickers (dm TEXT, bytes INT)",
		"CREATE TABLE board_maps (by TEXT, bytes INT)",
		"CREATE TABLE foe_pics (owner TEXT, bytes INT)",
		"CREATE TABLE table_pics (by TEXT, bytes INT, [[table]] TEXT)",
		"CREATE TABLE item_pics (by TEXT, bytes INT, [[table]] TEXT)",
		"CREATE TABLE npcs (owner TEXT, bytes INT)",
	} {
		if _, err := app.DB().NewQuery(ddl).Execute(); err != nil {
			app.Cleanup()
			tb.Fatal(ddl, err)
		}
	}
	return app
}

func seedHandoutBytes(tb testing.TB, app *tests.TestApp, dm, other string) int64 {
	tb.Helper()
	recent := time.Now().UTC().Add(-1 * time.Hour).Format("2006-01-02 15:04:05.000Z")
	old := time.Now().UTC().Add(-48 * time.Hour).Format("2006-01-02 15:04:05.000Z")
	exec := func(q string, p dbx.Params) {
		if _, err := app.DB().NewQuery(q).Bind(p).Execute(); err != nil {
			tb.Fatal(q, err)
		}
	}
	// Tables: t1 (dm is DM), t2 (dm is co-DM), t3 (other is DM, dm stepped down)
	exec("INSERT INTO tables (id, dm, codm) VALUES ('tbl1', {:d}, ''), ('tbl2', {:o}, {:d}), ('tbl3', {:o}, '')", dbx.Params{"d": dm, "o": other})

	// 1. board_handouts: 100 + 200 = 300 (other: 999 ignored)
	exec("INSERT INTO board_handouts (dm, bytes) VALUES ({:d}, 100), ({:d}, 200), ({:o}, 999)", dbx.Params{"d": dm, "o": other})
	// 2. board_scenes: scene 400 (old updated still counts) + recent undo 50 = 450 (old undo 888 ignored, other 777 ignored)
	exec("INSERT INTO board_scenes (dm, kind, updated, bytes) VALUES ({:d}, 'scene', {:old}, 400), ({:d}, 'undo', {:rec}, 50), ({:d}, 'undo', {:old}, 888), ({:o}, 'scene', {:rec}, 777)",
		dbx.Params{"d": dm, "o": other, "rec": recent, "old": old})
	// 3. board_stickers: 60 (other: 666 ignored)
	exec("INSERT INTO board_stickers (dm, bytes) VALUES ({:d}, 60), ({:o}, 666)", dbx.Params{"d": dm, "o": other})
	// 4. board_maps: 700 (other: 555 ignored)
	exec("INSERT INTO board_maps (by, bytes) VALUES ({:d}, 700), ({:o}, 555)", dbx.Params{"d": dm, "o": other})
	// 5. foe_pics: 80 (other: 444 ignored)
	exec("INSERT INTO foe_pics (owner, bytes) VALUES ({:d}, 80), ({:o}, 444)", dbx.Params{"d": dm, "o": other})
	// 6. table_pics: tbl1 (DM) 90 + tbl2 (co-DM) 11 = 101 (tbl3 stepped down 333 ignored, other on tbl1 222 ignored)
	exec("INSERT INTO table_pics (by, bytes, [[table]]) VALUES ({:d}, 90, 'tbl1'), ({:d}, 11, 'tbl2'), ({:d}, 333, 'tbl3'), ({:o}, 222, 'tbl1')",
		dbx.Params{"d": dm, "o": other})
	// 7. item_pics: tbl1 (DM) 12 + tbl2 (co-DM) 13 + personal '' 14 = 39 (tbl3 stepped down 111 ignored, other 112 ignored)
	exec("INSERT INTO item_pics (by, bytes, [[table]]) VALUES ({:d}, 12, 'tbl1'), ({:d}, 13, 'tbl2'), ({:d}, 14, ''), ({:d}, 111, 'tbl3'), ({:o}, 112, '')",
		dbx.Params{"d": dm, "o": other})
	// 8. npcs: 15 (other: 113 ignored)
	exec("INSERT INTO npcs (owner, bytes) VALUES ({:d}, 15), ({:o}, 113)", dbx.Params{"d": dm, "o": other})

	// 300 + 450 + 60 + 700 + 80 + 101 + 39 + 15 = 1745
	return 1745
}

func TestHandoutBytesEquivalence(t *testing.T) {
	app := handoutBytesApp(t)
	defer app.Cleanup()

	// Empty tables: must return 0 without error.
	got, err := handoutBytes(app, "usrdm0000000001")
	if err != nil {
		t.Fatalf("empty tables: %v", err)
	}
	if got != 0 {
		t.Fatalf("empty tables: got %d, want 0", got)
	}

	// Populated across all 8 tables with edge cases.
	want := seedHandoutBytes(t, app, "usrdm0000000001", "usrot0000000002")
	got, err = handoutBytes(app, "usrdm0000000001")
	if err != nil {
		t.Fatalf("populated tables: %v", err)
	}
	if got != want {
		t.Fatalf("populated tables: got %d, want %d", got, want)
	}

	// Unknown user on populated tables: must return 0.
	got, err = handoutBytes(app, "usrno0000000003")
	if err != nil {
		t.Fatalf("unknown user: %v", err)
	}
	if got != 0 {
		t.Fatalf("unknown user: got %d, want 0", got)
	}
}

func BenchmarkHandoutBytes(b *testing.B) {
	app := handoutBytesApp(b)
	defer app.Cleanup()
	want := seedHandoutBytes(b, app, "usrdm0000000001", "usrot0000000002")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		got, err := handoutBytes(app, "usrdm0000000001")
		if err != nil || got != want {
			b.Fatalf("got %d (%v), want %d", got, err, want)
		}
	}
}
