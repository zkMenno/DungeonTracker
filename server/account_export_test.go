// Account data export (#847 Part 2, server/account_export.go). Why: maps are exported by uploader (#771), so a co-DM
// who uploaded a map gets their own upload back, but walls and lights stay with the table's DM (Menno, 11 Dec): only
// while the exporter is still the table's DM or seated co-DM (dmLike) may walls and lights appear in Download my data.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// exportTestApp sets up the collections accountDmData queries, with one DM, one seated co-DM, a table, a board,
// and two maps carrying walls and lights (one uploaded by the DM, one by the co-DM).
func exportTestApp(t testing.TB) (*tests.TestApp, map[string]*core.Record, string, string, string) {
	t.Helper()
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	who := map[string]*core.Record{}
	for _, n := range []string{"dm", "codm", "other"} {
		u := core.NewRecord(users)
		u.Set("email", n+"@export.test")
		u.SetPassword("Passw0rd-x1")
		if err := app.Save(u); err != nil {
			t.Fatal(err)
		}
		who[n] = u
	}

	tables := core.NewBaseCollection("tables")
	tables.Fields.Add(&core.TextField{Name: "dm"}, &core.TextField{Name: "codm"})
	if err := app.Save(tables); err != nil {
		t.Fatal(err)
	}
	seats := core.NewBaseCollection("memberships")
	seats.Fields.Add(&core.TextField{Name: "table"}, &core.TextField{Name: "user"})
	if err := app.Save(seats); err != nil {
		t.Fatal(err)
	}
	boards := core.NewBaseCollection("boards")
	boards.Fields.Add(&core.TextField{Name: "table"})
	if err := app.Save(boards); err != nil {
		t.Fatal(err)
	}
	maps := core.NewBaseCollection("board_maps")
	maps.Fields.Add(
		&core.TextField{Name: "board"},
		&core.TextField{Name: "by"},
		&core.TextField{Name: "file"},
		&core.JSONField{Name: "walls", Hidden: true},
		&core.JSONField{Name: "lights", Hidden: true},
	)
	if err := app.Save(maps); err != nil {
		t.Fatal(err)
	}
	cards := core.NewBaseCollection("board_cards")
	cards.Fields.Add(&core.TextField{Name: "board"}, &core.TextField{Name: "text"})
	if err := app.Save(cards); err != nil {
		t.Fatal(err)
	}
	chars := core.NewBaseCollection("characters")
	chars.Fields.Add(&core.TextField{Name: "owner"})
	if err := app.Save(chars); err != nil {
		t.Fatal(err)
	}
	gifts := core.NewBaseCollection("item_gifts")
	gifts.Fields.Add(&core.TextField{Name: "to"}, &core.TextField{Name: "from"}, &core.TextField{Name: "by"}, &core.AutodateField{Name: "created", OnCreate: true})
	if err := app.Save(gifts); err != nil {
		t.Fatal(err)
	}
	// Empty collections queried by accountDmData.
	for _, spec := range []struct {
		name    string
		fields  []core.Field
		created bool
	}{
		{"dm_journal", []core.Field{&core.TextField{Name: "dm"}}, true},
		{"board_scenes", []core.Field{&core.TextField{Name: "dm"}, &core.TextField{Name: "kind"}}, true},
		{"board_stickers", []core.Field{&core.TextField{Name: "dm"}}, true},
		{"board_handouts", []core.Field{&core.TextField{Name: "dm"}}, true},
		{"table_pics", []core.Field{&core.TextField{Name: "by"}}, false},
		{"item_pics", []core.Field{&core.TextField{Name: "by"}}, false},
		{"npcs", []core.Field{&core.TextField{Name: "owner"}}, true},
		{"homebrew_items", []core.Field{&core.TextField{Name: "owner"}, &core.TextField{Name: "by"}, &core.TextField{Name: "name"}}, true},
		{"dm_gifts", []core.Field{&core.TextField{Name: "to"}, &core.TextField{Name: "by"}, &core.TextField{Name: "hb"}, &core.TextField{Name: "state"}}, true},
		{"table_chests", []core.Field{&core.TextField{Name: "table"}, &core.TextField{Name: "by"}, &core.TextField{Name: "name"}, &core.JSONField{Name: "items", Hidden: true}, &core.JSONField{Name: "left", Hidden: true}}, true},
	} {
		c := core.NewBaseCollection(spec.name)
		c.Fields.Add(spec.fields...)
		if spec.created {
			c.Fields.Add(&core.AutodateField{Name: "created", OnCreate: true})
		}
		if err := app.Save(c); err != nil {
			t.Fatal(err)
		}
	}

	tbl := core.NewRecord(tables)
	tbl.Set("dm", who["dm"].Id)
	tbl.Set("codm", who["codm"].Id)
	if err := app.Save(tbl); err != nil {
		t.Fatal(err)
	}
	seat := core.NewRecord(seats)
	seat.Set("table", tbl.Id)
	seat.Set("user", who["codm"].Id)
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	brd := core.NewRecord(boards)
	brd.Set("table", tbl.Id)
	if err := app.Save(brd); err != nil {
		t.Fatal(err)
	}

	addMap := func(by, fname string) string {
		r := core.NewRecord(maps)
		r.Set("board", brd.Id)
		r.Set("by", by)
		r.Set("file", fname)
		r.Set("walls", []map[string]any{{"i": "w1", "a": []int{10, 10, 90, 10}, "k": "w"}})
		r.Set("lights", []map[string]any{{"i": "l1", "x": 50, "y": 50, "b": 6, "d": 12}})
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	dmMap := addMap(who["dm"].Id, "dm.jpg")
	codmMap := addMap(who["codm"].Id, "codm.jpg")
	return app, who, tbl.Id, dmMap, codmMap
}

func callAccountDmData(t testing.TB, app core.App, auth *core.Record) map[string]any {
	t.Helper()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/account/dm-data", nil)
	ev := &core.RequestEvent{App: app}
	ev.Request = req
	ev.Response = rec
	ev.Auth = auth
	if err := accountDmData(ev); err != nil {
		t.Fatalf("accountDmData error: %v", err)
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	return out
}

func mapRowByID(t testing.TB, data map[string]any, id string) map[string]any {
	t.Helper()
	raw, ok := data["maps"].([]any)
	if !ok {
		t.Fatalf("maps missing or wrong type: %T", data["maps"])
	}
	for _, item := range raw {
		m, ok := item.(map[string]any)
		if ok && m["id"] == id {
			return m
		}
	}
	t.Fatalf("map %s not found in export (%d maps)", id, len(raw))
	return nil
}

func TestAccountExportWallsLightsGatedByMembership(t *testing.T) {
	app, who, tid, dmMap, codmMap := exportTestApp(t)
	defer app.Cleanup()

	hasWallsLights := func(row map[string]any) (bool, bool) {
		_, w := row["walls"]
		_, l := row["lights"]
		return w, l
	}

	// 1. DM gets walls and lights on their own uploaded map.
	dmRow := mapRowByID(t, callAccountDmData(t, app, who["dm"]), dmMap)
	if w, l := hasWallsLights(dmRow); !w || !l {
		t.Fatalf("DM should get walls and lights on own map; got walls=%v lights=%v", w, l)
	}

	// 2. Seated co-DM gets walls and lights on their own uploaded map while still co-DM.
	codmRow := mapRowByID(t, callAccountDmData(t, app, who["codm"]), codmMap)
	if w, l := hasWallsLights(codmRow); !w || !l {
		t.Fatalf("seated co-DM should get walls and lights; got walls=%v lights=%v", w, l)
	}

	// 3. Co-DM loses their seat (even if tables.codm wasn't cleared yet): no walls or lights.
	seat, err := app.FindFirstRecordByFilter("memberships", "table = {:t} && user = {:u}", map[string]any{"t": tid, "u": who["codm"].Id})
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Delete(seat); err != nil {
		t.Fatal(err)
	}
	unseatedRow := mapRowByID(t, callAccountDmData(t, app, who["codm"]), codmMap)
	if w, l := hasWallsLights(unseatedRow); w || l {
		t.Fatalf("unseated co-DM must NOT get walls or lights; got walls=%v lights=%v", w, l)
	}

	// 4. Co-DM also cleared from tables.codm (normal leave): still gets the map row, no walls or lights.
	tbl, err := app.FindRecordById("tables", tid)
	if err != nil {
		t.Fatal(err)
	}
	tbl.Set("codm", "")
	if err := app.Save(tbl); err != nil {
		t.Fatal(err)
	}
	leftRow := mapRowByID(t, callAccountDmData(t, app, who["codm"]), codmMap)
	if w, l := hasWallsLights(leftRow); w || l {
		t.Fatalf("left co-DM must NOT get walls or lights; got walls=%v lights=%v", w, l)
	}

	// 5. Demoted co-DM re-seated as a regular player (tables.codm empty): still no walls or lights.
	seatsCol, err := app.FindCollectionByNameOrId("memberships")
	if err != nil {
		t.Fatal(err)
	}
	reSeat := core.NewRecord(seatsCol)
	reSeat.Set("table", tid)
	reSeat.Set("user", who["codm"].Id)
	if err := app.Save(reSeat); err != nil {
		t.Fatal(err)
	}
	playerRow := mapRowByID(t, callAccountDmData(t, app, who["codm"]), codmMap)
	if w, l := hasWallsLights(playerRow); w || l {
		t.Fatalf("demoted co-DM seated as player must NOT get walls or lights; got walls=%v lights=%v", w, l)
	}

	// 6. Former DM who handed off the table to someone else: no walls or lights on their old map.
	tbl.Set("dm", who["other"].Id)
	if err := app.Save(tbl); err != nil {
		t.Fatal(err)
	}
	formerDmRow := mapRowByID(t, callAccountDmData(t, app, who["dm"]), dmMap)
	if w, l := hasWallsLights(formerDmRow); w || l {
		t.Fatalf("former DM must NOT get walls or lights; got walls=%v lights=%v", w, l)
	}
}

// DM homebrew items (#766 slice C): the library (made by the account, or by it as a co-DM in its DM's library), the
// gifts it handed out and the gifts its characters got, each without owner or by (another account's id).
func TestAccountExportHomebrew(t *testing.T) {
	app, who, _, _, _ := exportTestApp(t)
	defer app.Cleanup()
	add := func(col string, f map[string]any) string {
		c, err := app.FindCollectionByNameOrId(col)
		if err != nil {
			t.Fatal(err)
		}
		r := core.NewRecord(c)
		for k, v := range f {
			r.Set(k, v)
		}
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	dm, codm, other := who["dm"].Id, who["codm"].Id, who["other"].Id
	mine := add("homebrew_items", map[string]any{"owner": dm, "name": "Flame Tongue"})
	byCodm := add("homebrew_items", map[string]any{"owner": dm, "by": codm, "name": "Codm Cloak"})
	add("homebrew_items", map[string]any{"owner": other, "name": "Not yours"})
	pip := add("characters", map[string]any{"owner": other})
	given := add("dm_gifts", map[string]any{"to": pip, "by": dm, "hb": mine, "state": "accepted"})
	add("dm_gifts", map[string]any{"to": add("characters", map[string]any{"owner": codm}), "by": other, "state": "pending"})

	ids := func(data map[string]any, key string) []string {
		raw, ok := data[key].([]any)
		if !ok {
			t.Fatalf("%s missing or wrong type: %T", key, data[key])
		}
		out := []string{}
		for _, x := range raw {
			m := x.(map[string]any)
			if _, has := m["owner"]; has {
				t.Fatalf("%s row holds owner: %v", key, m)
			}
			if _, has := m["by"]; has {
				t.Fatalf("%s row holds by: %v", key, m)
			}
			out = append(out, m["id"].(string))
		}
		return out
	}
	d := callAccountDmData(t, app, who["dm"])
	if got := ids(d, "homebrew"); len(got) != 2 || !(got[0] == mine || got[1] == mine) || !(got[0] == byCodm || got[1] == byCodm) {
		t.Fatalf("DM's library = %v, want %s and %s", got, mine, byCodm)
	}
	if got := ids(d, "homebrewGiven"); len(got) != 1 || got[0] != given {
		t.Fatalf("DM's gifts given = %v, want [%s]", got, given)
	}
	if got := ids(d, "homebrewReceived"); len(got) != 0 {
		t.Fatalf("DM's gifts received = %v, want none", got)
	}
	c := callAccountDmData(t, app, who["codm"])
	if got := ids(c, "homebrew"); len(got) != 1 || got[0] != byCodm {
		t.Fatalf("co-DM's library = %v, want [%s]", got, byCodm)
	}
	if got := ids(c, "homebrewReceived"); len(got) != 1 {
		t.Fatalf("co-DM's gifts received = %v, want one", got)
	}
	o := callAccountDmData(t, app, who["other"])
	if got := ids(o, "homebrewReceived"); len(got) != 1 || got[0] != given {
		t.Fatalf("other's gifts received = %v, want [%s]", got, given)
	}
}

// Treasure chests (#297): the chests of the tables the account is the DM of, hidden contents included, without by
// (the account that made it: a co-DM's) and without character names in left; the co-DM and another account get none of them.
func TestAccountExportChests(t *testing.T) {
	app, who, tbl, _, _ := exportTestApp(t)
	defer app.Cleanup()
	col, err := app.FindCollectionByNameOrId("table_chests")
	if err != nil {
		t.Fatal(err)
	}
	add := func(table, by, name string) string {
		r := core.NewRecord(col)
		r.Set("table", table)
		r.Set("by", by)
		r.Set("name", name)
		r.Set("items", []map[string]any{{"k": "srd", "item": map[string]any{"name": "Rope"}, "qty": 2}})
		r.Set("left", map[string]any{"coins": map[string]any{"gp": 3}, "why": []map[string]any{{"c": "c1", "name": "Oldname", "hid": true, "k": "full"}}})
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	byDm, byCodm := add(tbl, who["dm"].Id, "Dragon hoard"), add(tbl, who["codm"].Id, "Codm chest")
	add("zzzzzzzzzzzzzzz", who["other"].Id, "Not this table")
	got := func(auth *core.Record) map[string]map[string]any {
		raw, ok := callAccountDmData(t, app, auth)["chests"].([]any)
		if !ok {
			t.Fatal("chests missing or wrong type")
		}
		out := map[string]map[string]any{}
		for _, x := range raw {
			m := x.(map[string]any)
			if _, has := m["by"]; has {
				t.Fatalf("a chest row holds by: %v", m)
			}
			out[m["id"].(string)] = m
		}
		return out
	}
	d := got(who["dm"])
	if len(d) != 2 || d[byDm] == nil || d[byCodm] == nil {
		t.Fatalf("DM's chests = %v, want %s and %s", d, byDm, byCodm)
	}
	if b, _ := json.Marshal(d[byDm]["items"]); string(b) == "null" || !json.Valid(b) || len(b) < 10 {
		t.Fatalf("DM's chest without its items: %s", b)
	}
	// what stayed is there, without the character names a chest from before 26 Dec 2026 holds
	if b, _ := json.Marshal(d[byDm]["left"]); string(b) != `{"coins":{"gp":3},"why":[{"c":"c1","k":"full"}]}` {
		t.Fatalf("DM's chest, what stayed: %s", b)
	}
	if c, o := got(who["codm"]), got(who["other"]); len(c) != 0 || len(o) != 0 {
		t.Fatalf("co-DM's chests = %v, other's = %v, want none", c, o)
	}
}
