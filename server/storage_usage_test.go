// GET /api/storage (server/storage_usage.go, #294). Why: it reads stored sizes for the signed-in account, so this
// pins that it answers with the caller's own numbers only (an id in the address changes nothing), the same sum the
// upload routes check (handoutBytes, co-DM pictures included), and that an account over its quota gets used > quota,
// not an error (D5: old uploads are kept). Signed out and the real users and Patreon space: tools/test/web/storagetest.py.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

func storageAsk(t *testing.T, app core.App, uid, query string) map[string]int64 {
	t.Helper()
	rec := httptest.NewRecorder()
	who := core.NewRecord(core.NewBaseCollection("users"))
	who.Id = uid
	e := &core.RequestEvent{App: app, Auth: who, Event: router.Event{Request: httptest.NewRequest(http.MethodGet, "/api/storage"+query, nil), Response: rec}}
	if err := storageUsage(e); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("status %d, %v", rec.Code, err)
	}
	var out map[string]int64
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestStorageOwnNumbers(t *testing.T) {
	app := handoutBytesApp(t)
	defer app.Cleanup()
	want := seedHandoutBytes(t, app, "dm1", "other1") // co-DM table pictures and items count on dm1's own line
	got := storageAsk(t, app, "dm1", "?id=other1&uid=other1")
	if got["used"] != want || got["quota"] != handoutQuota {
		t.Fatalf("got %v, want used %d of %d", got, want, handoutQuota)
	}
	if o := storageAsk(t, app, "other1", ""); o["used"] == want {
		t.Fatalf("other1 got dm1's numbers: %v", o)
	}
	// over the quota (an admin lowered it, or a lapsed supporter): still answered, used > quota
	if _, err := app.DB().NewQuery("INSERT INTO board_maps (by, bytes) VALUES ('dm1', {:b})").Bind(map[string]any{"b": handoutQuota}).Execute(); err != nil {
		t.Fatal(err)
	}
	if o := storageAsk(t, app, "dm1", ""); o["used"] <= o["quota"] {
		t.Fatalf("over quota not shown: %v", o)
	}
}
