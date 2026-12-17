// A custom or homebrew item's own picture (#637, server/item_image.go). Why: a new upload path and new stored data, so
// this pins what Menno decided on 3 Dec:
//   - a homebrew item's picture: only the DM, or the seated co-DM, of a table the character sits at; stored once for
//     that table, so a second player there holding the same item shares it (a replace from their sheet keeps one);
//   - a custom item's picture: only the character's owner, for that character;
//   - another player, an outsider, an unseated co-DM, an item the sheet doesn't hold or a key of another shape: the
//     same 404, nothing stored;
//   - the stored files carry nothing of the original and keep to their sizes; the upload rides on the map uploads'
//     path (REVIEW.md R14).
//
// The read side (who may see a picture) is the migration's rule, tested against the real server in
// tools/test/web/e2e-itempics.js.
package main

import (
	"bytes"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/pocketbase/tools/types"
)

func TestItemImgStripsAndSizes(t *testing.T) {
	big, small, err := makeItemImg(exifJPEG(t, 3200, 1200))
	if err != nil {
		t.Fatal(err)
	}
	for name, b := range map[string][]byte{"file": big, "small": small} {
		for _, bad := range [][]byte{[]byte("SECRET-TAG"), []byte("Exif"), []byte("GPS")} {
			if bytes.Contains(b, bad) {
				t.Fatalf("%s still holds %q from the upload", name, bad)
			}
		}
	}
	// orientation 6: upright, then 512 and 128 px on the long side
	if b := decode(t, big).Bounds(); b.Dx() != 192 || b.Dy() != 512 {
		t.Fatalf("file is %v, want 192 × 512", b.Size())
	}
	if b := decode(t, small).Bounds(); b.Dx() != 48 || b.Dy() != 128 {
		t.Fatalf("small is %v, want 48 × 128", b.Size())
	}
	if _, _, err := makeItemImg([]byte("words, not a picture")); err != errPortraitType {
		t.Fatalf("a fake file: %v, want errPortraitType", err)
	}
}

// itemApp: a table run by "dm" with "codm" as its seated co-DM; Pip (owned by "owner") and Bree (owned by "pl2")
// seated at it, both holding the homebrew Harkon's Bite (defId 777), Pip also a custom item; an outsider running
// another table.
func itemApp(t testing.TB) (*tests.TestApp, map[string]*core.Record, map[string]string) {
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	users, _ := app.FindCollectionByNameOrId("users")
	who := map[string]*core.Record{}
	for _, n := range []string{"dm", "codm", "owner", "pl2", "outsider"} {
		u := core.NewRecord(users)
		u.Set("email", n+"@itempic.test")
		u.SetPassword("Passw0rd-x1")
		if err := app.Save(u); err != nil {
			t.Fatal(err)
		}
		who[n] = u
	}
	save := func(c *core.Collection) {
		if err := app.Save(c); err != nil {
			t.Fatal(err)
		}
	}
	tables := core.NewBaseCollection("tables")
	tables.Fields.Add(&core.TextField{Name: "dm"}, &core.TextField{Name: "codm"})
	save(tables)
	chars := core.NewBaseCollection("characters")
	chars.Fields.Add(&core.TextField{Name: "owner"}, &core.JSONField{Name: "data", MaxSize: 1 << 20})
	save(chars)
	seats := core.NewBaseCollection("memberships")
	seats.Fields.Add(&core.TextField{Name: "table"}, &core.TextField{Name: "user"}, &core.TextField{Name: "character"}, &core.DateField{Name: "last"})
	save(seats)
	pics := core.NewBaseCollection("item_pics")
	pics.Fields.Add(&core.RelationField{Name: "table", CollectionId: tables.Id, MaxSelect: 1, CascadeDelete: true},
		&core.RelationField{Name: "character", CollectionId: chars.Id, MaxSelect: 1, CascadeDelete: true},
		&core.TextField{Name: "item"},
		&core.FileField{Name: "file", MaxSelect: 1, MaxSize: itemImgFileMax, Protected: true},
		&core.FileField{Name: "small", MaxSelect: 1, MaxSize: itemImgSmallMax, Protected: true},
		&core.NumberField{Name: "bytes"}, &core.TextField{Name: "by"}, &core.TextField{Name: "homebrew"})
	save(pics)
	hbs := core.NewBaseCollection("homebrew_items")
	hbs.Fields.Add(&core.TextField{Name: "owner"}, &core.RelationField{Name: "tables", CollectionId: tables.Id, MaxSelect: 50})
	save(hbs)
	for _, q := range []string{"board_handouts (dm TEXT, bytes INT)", "board_scenes (dm TEXT, kind TEXT, updated TEXT, bytes INT)",
		"board_stickers (dm TEXT, bytes INT)", "board_maps (by TEXT, bytes INT)", "foe_pics (owner TEXT, bytes INT)", "table_pics (by TEXT, bytes INT, [[table]] TEXT)", "npcs (owner TEXT, bytes INT)"} {
		if _, err := app.DB().NewQuery("CREATE TABLE " + q).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	rec := func(c *core.Collection, kv map[string]any) string {
		r := core.NewRecord(c)
		for k, v := range kv {
			r.Set(k, v)
		}
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	hb := map[string]any{"id": 501, "defId": 777, "hb": true, "name": "Harkon's Bite"}
	id := map[string]string{
		"table": rec(tables, map[string]any{"dm": who["dm"].Id, "codm": who["codm"].Id}),
		"other": rec(tables, map[string]any{"dm": who["outsider"].Id}),
		"pip": rec(chars, map[string]any{"owner": who["owner"].Id, "data": map[string]any{"inventory": []any{hb,
			map[string]any{"id": "custom-36000194", "custom": true, "name": "Rod of the Pact Keeper"},
			map[string]any{"id": 502, "defId": 888, "name": "Rope"}}}}),
		"bree": rec(chars, map[string]any{"owner": who["pl2"].Id, "data": map[string]any{"inventory": []any{hb}}}),
	}
	now := types.NowDateTime()
	rec(seats, map[string]any{"table": id["table"], "user": who["owner"].Id, "character": id["pip"], "last": now})
	rec(seats, map[string]any{"table": id["table"], "user": who["pl2"].Id, "character": id["bree"], "last": now})
	rec(seats, map[string]any{"table": id["table"], "user": who["codm"].Id, "character": "", "last": now})
	return app, who, id
}

type itemStep struct {
	name, method, user, char, item string
	pic                            []byte
	status, stored                 int
}

func TestItemImgWhoMayChangeIt(t *testing.T) {
	app, who, id := itemApp(t)
	defer app.Cleanup()
	count := func() int { n, _ := app.CountRecords("item_pics"); return int(n) }
	send := func(name, method, url, user string, pic []byte, want int) {
		var rd = &bytes.Buffer{}
		ct := ""
		if pic != nil {
			rd, ct = multipartPic(t, pic)
		}
		tok, err := who[user].NewAuthToken()
		if err != nil {
			t.Fatal(err)
		}
		(&tests.ApiScenario{
			Name: name, Method: method, URL: url, Body: rd,
			Headers:               map[string]string{"Authorization": tok, "Content-Type": ct},
			TestAppFactory:        func(testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
			BeforeTestFunc:        func(t testing.TB, a *tests.TestApp, e *core.ServeEvent) { itemPicRoutes(e.Router) },
			ExpectedStatus:        want,
			ExpectedContent:       []string{"{"},
		}).Test(t)
	}
	run := func(steps ...itemStep) {
		for _, x := range steps {
			send(x.name, x.method, "/api/board/map/itempic/"+id[x.char]+"/"+x.item, x.user, x.pic, x.status)
			if n := count(); n != x.stored {
				t.Fatalf("%s: %d stored, want %d", x.name, n, x.stored)
			}
		}
	}
	pic := pngOf(400, 400)
	run(
		itemStep{"another player's upload for Pip's custom item", "POST", "pl2", "pip", "custom-36000194", pic, 404, 0},
		itemStep{"the DM's upload for Pip's custom item (owner only)", "POST", "dm", "pip", "custom-36000194", pic, 404, 0},
		itemStep{"the owner's upload for their homebrew item (DM only)", "POST", "owner", "pip", "d777", pic, 404, 0},
		itemStep{"an outsider's upload", "POST", "outsider", "pip", "d777", pic, 404, 0},
		itemStep{"the DM's upload for an item Pip doesn't hold", "POST", "dm", "pip", "d999", pic, 404, 0},
		itemStep{"the DM's upload for a book item (not homebrew)", "POST", "dm", "pip", "d888", pic, 404, 0},
		itemStep{"a key of another shape", "POST", "dm", "pip", "x777", pic, 404, 0},
		itemStep{"the owner's upload for their custom item", "POST", "owner", "pip", "custom-36000194", pic, 200, 1},
		itemStep{"the DM's upload for Pip's homebrew item", "POST", "dm", "pip", "d777", pic, 200, 2},
	)
	hb, err := app.FindFirstRecordByFilter("item_pics", "item = 'd777'")
	if err != nil || hb.GetString("table") != id["table"] || hb.GetString("character") != "" || hb.GetString("by") != who["dm"].Id {
		t.Fatalf("the homebrew picture should be the table's, by the DM: %v %v", hb, err)
	}
	cu, _ := app.FindFirstRecordByFilter("item_pics", "item = 'custom-36000194'")
	if cu == nil || cu.GetString("character") != id["pip"] || cu.GetString("table") != "" {
		t.Fatalf("the custom picture should be Pip's alone: %v", cu)
	}
	// the co-DM, from Bree's sheet: the same table's picture, replaced (one stored), the old file gone
	run(itemStep{"the seated co-DM's replace from Bree's sheet", "POST", "codm", "bree", "d777", pngOf(300, 200), 200, 2})
	now, _ := app.FindFirstRecordByFilter("item_pics", "item = 'd777'")
	if now.GetString("file") == hb.GetString("file") || now.GetString("by") != who["codm"].Id {
		t.Fatal("the co-DM's replace should give the table's picture a new file, by the co-DM")
	}
	fsys, err := app.NewFilesystem()
	if err != nil {
		t.Fatal(err)
	}
	defer fsys.Close()
	if ok, _ := fsys.Exists(hb.BaseFilesPath() + "/" + hb.GetString("file")); ok {
		t.Fatal("the replaced picture's file is still on disk")
	}
	send("a fake file", "POST", "/api/board/map/itempic/"+id["pip"]+"/custom-36000194", "owner", []byte("not a picture"), 400)
	send("over 10 MB", "POST", "/api/board/map/itempic/"+id["pip"]+"/custom-36000194", "owner", bytes.Repeat([]byte("x"), mapMaxBytes+10), 413)
	// who may ask: the DM and the seated co-DM, nobody else
	for _, c := range []struct {
		user, want string
	}{{"dm", `"dm":true`}, {"codm", `"dm":true`}, {"owner", `"dm":false`}, {"pl2", `"dm":false`}, {"outsider", `"dm":false`}} {
		tok, _ := who[c.user].NewAuthToken()
		(&tests.ApiScenario{
			Name: "rights for " + c.user, Method: "GET", URL: "/api/itempic/" + id["pip"],
			Headers:               map[string]string{"Authorization": tok},
			TestAppFactory:        func(testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
			BeforeTestFunc:        func(t testing.TB, a *tests.TestApp, e *core.ServeEvent) { itemPicRoutes(e.Router) },
			ExpectedStatus:        200, ExpectedContent: []string{c.want},
		}).Test(t)
	}
	// the co-DM loses their seat: no rights left (dmLike)
	if seat, err := app.FindFirstRecordByFilter("memberships", "user = {:u}", map[string]any{"u": who["codm"].Id}); err == nil {
		_ = app.Delete(seat)
	}
	run(
		itemStep{"an unseated co-DM's upload", "POST", "codm", "bree", "d777", pic, 404, 2},
		itemStep{"an unseated co-DM's remove", "DELETE", "codm", "bree", "d777", nil, 404, 2},
		itemStep{"another player's remove of Pip's custom picture", "DELETE", "pl2", "pip", "custom-36000194", nil, 404, 2},
	)
	// the custom item removed on D&D Beyond (Pip's sheet no longer lists it): its picture can still be taken down, by its
	// owner only (review nit 3); a new one can't go up
	pip, _ := app.FindRecordById("characters", id["pip"])
	pip.Set("data", map[string]any{"inventory": []any{map[string]any{"id": 501, "defId": 777, "hb": true, "name": "Harkon's Bite"}}})
	if err := app.Save(pip); err != nil {
		t.Fatal(err)
	}
	run(
		itemStep{"an upload for the removed custom item", "POST", "owner", "pip", "custom-36000194", pic, 404, 2},
		itemStep{"another player's remove of the removed item's picture", "DELETE", "pl2", "pip", "custom-36000194", nil, 404, 2},
		itemStep{"the owner's remove of the removed item's picture", "DELETE", "owner", "pip", "custom-36000194", nil, 200, 1},
		itemStep{"the DM's remove", "DELETE", "dm", "pip", "d777", nil, 200, 0},
		itemStep{"removing again", "DELETE", "dm", "pip", "d777", nil, 200, 0},
	)
}

// REVIEW.md R14: the uploads ride on the map uploads' path, so they get their body limit and no JS-gate slot (the
// homebrew library's too, #766)
func TestItemImgUploadIsAMapUpload(t *testing.T) {
	for _, p := range []string{"/api/board/map/itempic/abcdefghijklmno/d777", "/api/board/map/itempic/hb/abcdefghijklmno"} {
		if !boardMapPath("POST", p) || gateFor("POST", p) != nil {
			t.Fatal("POST " + p + " must get the map body limit (boardMapPath) and no JS gate slot (gateFor)")
		}
	}
}

// A DM's library item's picture (#766, D10a, O3a): its owner, or the seated co-DM of a table it is used at whose DM
// owns it; nobody else (another player, an outsider running another table, the co-DM once unseated or at a table the
// item isn't used at): the same 404. Stored once for the item: "h<id>", homebrew set, no table or character.
func TestItemImgHomebrew(t *testing.T) {
	app, who, id := itemApp(t)
	defer app.Cleanup()
	hbs, _ := app.FindCollectionByNameOrId("homebrew_items")
	mk := func(owner string, tables []string) string {
		r := core.NewRecord(hbs)
		r.Set("owner", owner)
		r.Set("tables", tables)
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	used, unused, others := mk(who["dm"].Id, []string{id["table"]}), mk(who["dm"].Id, nil), mk(who["outsider"].Id, []string{id["other"]})
	count := func() int { n, _ := app.CountRecords("item_pics"); return int(n) }
	send := func(name, method, hb, user string, pic []byte, want, stored int) {
		rd, ct := &bytes.Buffer{}, ""
		if pic != nil {
			rd, ct = multipartPic(t, pic)
		}
		tok, _ := who[user].NewAuthToken()
		(&tests.ApiScenario{
			Name: name, Method: method, URL: "/api/board/map/itempic/hb/" + hb, Body: rd,
			Headers:               map[string]string{"Authorization": tok, "Content-Type": ct},
			TestAppFactory:        func(testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
			BeforeTestFunc:        func(t testing.TB, a *tests.TestApp, e *core.ServeEvent) { itemPicRoutes(e.Router) },
			ExpectedStatus:        want, ExpectedContent: []string{"{"},
		}).Test(t)
		if n := count(); n != stored {
			t.Fatalf("%s: %d stored, want %d", name, n, stored)
		}
	}
	pic := pngOf(300, 300)
	send("a player's upload", "POST", used, "owner", pic, 404, 0)
	send("an outsider's upload", "POST", used, "outsider", pic, 404, 0)
	send("the outsider's upload for their own item", "POST", others, "outsider", pic, 200, 1)
	send("the co-DM's upload for an item not used at their table", "POST", unused, "codm", pic, 404, 1)
	send("a missing item", "POST", "abcdefghijklmno", "dm", pic, 404, 1)
	send("the DM's upload for their item not used anywhere", "POST", unused, "dm", pic, 200, 2)
	send("the seated co-DM's upload for an item used at the table", "POST", used, "codm", pic, 200, 3)
	r, err := app.FindFirstRecordByFilter("item_pics", "item = {:i}", map[string]any{"i": "h" + used})
	if err != nil || r.GetString("homebrew") != used || r.GetString("table") != "" || r.GetString("character") != "" || r.GetString("by") != who["codm"].Id {
		t.Fatalf("the library picture should be kept once for the item, by the co-DM: %v %v", r, err)
	}
	send("the DM's replace", "POST", used, "dm", pngOf(200, 100), 200, 3)
	if seat, err := app.FindFirstRecordByFilter("memberships", "user = {:u}", map[string]any{"u": who["codm"].Id}); err == nil {
		_ = app.Delete(seat)
	}
	send("an unseated co-DM's remove", "DELETE", used, "codm", nil, 404, 3)
	send("a player's remove", "DELETE", used, "pl2", nil, 404, 3)
	send("the DM's remove", "DELETE", used, "dm", nil, 200, 2)
}
