// The campaign picture (#536, server/campaign_image.go). Why: it is a new upload path and new stored data, so this pins
// what Menno decided and what every picture upload here must do:
//   - only the table's DM, or its co-DM while seated, may put one up, replace it or take it off; a seated player, an
//     unseated co-DM and someone from another table get the same 404 (and nothing is stored);
//   - fake files, pictures too big once decoded and JPEGs with too many scans are refused before they are decoded,
//     an upload over 10 MB with 413;
//   - the stored files carry nothing of the original (no EXIF, location or camera), stand upright and keep to their
//     sizes; a replaced picture's old files are gone.
//
// The read side (who may see it) is the migration's rule, tested against the real server in
// tools/test/web/e2e-campimg.js.
package main

import (
	"bytes"
	"mime/multipart"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestCampImgStripsAndSizes(t *testing.T) {
	big, small, err := makeCampImg(exifJPEG(t, 3200, 1200))
	if err != nil {
		t.Fatal(err)
	}
	for name, b := range map[string][]byte{"file": big, "small": small} {
		for _, bad := range [][]byte{[]byte("SECRET-TAG"), []byte("Exif"), []byte("GPS"), {0xFF, 0xE1}} {
			if bytes.Contains(b, bad) {
				t.Fatalf("%s still holds %q from the upload", name, bad)
			}
		}
	}
	bi, si := decode(t, big), decode(t, small)
	// orientation 6: a 3200 × 1200 photo stands up as 1200 × 3200, then fits 1600 and 800 px on its long side
	if b := bi.Bounds(); b.Dx() != 600 || b.Dy() != 1600 {
		t.Fatalf("file is %v, want 600 × 1600 (upright, long side 1600)", b.Size())
	}
	if b := si.Bounds(); b.Dx() != 300 || b.Dy() != 800 {
		t.Fatalf("small is %v, want 300 × 800", b.Size())
	}
	if len(big) > campImgFileMax || len(small) > campImgSmallMax {
		t.Fatalf("over the record's limits: %d, %d", len(big), len(small))
	}
}

func TestCampImgRefusesLikePortraits(t *testing.T) {
	cases := map[string]struct {
		src  []byte
		want error
	}{
		"fake type (text named .png)": {[]byte("this is not a picture at all, just words"), errPortraitType},
		"huge pixels (12 MP PNG)":     {pngOf(4000, 3000), errPortraitBig},
		"many scans":                  {scanBomb(400), errPortraitBig},
	}
	for name, c := range cases {
		if _, _, err := makeCampImg(c.src); err != c.want {
			t.Errorf("%s: got %v, want %v", name, err, c.want)
		}
	}
}

// campApp: a test app with the few collections the routes read (as the migrations make them, cut to the fields used)
// and four accounts: the DM, a seated co-DM, a seated player and an outsider who runs another table.
func campApp(t testing.TB) (*tests.TestApp, map[string]*core.Record, string) {
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	who := map[string]*core.Record{}
	for _, n := range []string{"dm", "codm", "player", "outsider"} {
		u := core.NewRecord(users)
		u.Set("email", n+"@campimg.test")
		u.SetPassword("Passw0rd-x1")
		if err := app.Save(u); err != nil {
			t.Fatal(err)
		}
		who[n] = u
	}
	tables := core.NewBaseCollection("tables")
	tables.Fields.Add(&core.TextField{Name: "name"}, &core.TextField{Name: "dm"}, &core.TextField{Name: "codm"})
	if err := app.Save(tables); err != nil {
		t.Fatal(err)
	}
	seats := core.NewBaseCollection("memberships")
	seats.Fields.Add(&core.TextField{Name: "table"}, &core.TextField{Name: "user"})
	if err := app.Save(seats); err != nil {
		t.Fatal(err)
	}
	pics := core.NewBaseCollection("table_pics")
	pics.Fields.Add(&core.RelationField{Name: "table", CollectionId: tables.Id, MaxSelect: 1, CascadeDelete: true},
		&core.FileField{Name: "file", MaxSelect: 1, MaxSize: campImgFileMax, Protected: true},
		&core.FileField{Name: "small", MaxSelect: 1, MaxSize: campImgSmallMax, Protected: true},
		&core.NumberField{Name: "bytes"}, &core.TextField{Name: "by"})
	if err := app.Save(pics); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"board_handouts (dm TEXT, bytes INT)", "board_scenes (dm TEXT, kind TEXT, updated TEXT, bytes INT)",
		"board_stickers (dm TEXT, bytes INT)", "board_maps (by TEXT, bytes INT)", "foe_pics (owner TEXT, bytes INT)",
		"item_pics (by TEXT, bytes INT, [[table]] TEXT)", "npcs (owner TEXT, bytes INT)"} {
		if _, err := app.DB().NewQuery("CREATE TABLE " + q).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	mk := func(dm, codm string) string {
		r := core.NewRecord(tables)
		r.Set("name", "Saltreach")
		r.Set("dm", dm)
		r.Set("codm", codm)
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	tid := mk(who["dm"].Id, who["codm"].Id)
	other := mk(who["outsider"].Id, "")
	seat := func(tbl, u string) {
		r := core.NewRecord(seats)
		r.Set("table", tbl)
		r.Set("user", u)
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
	}
	seat(tid, who["codm"].Id)
	seat(tid, who["player"].Id)
	seat(other, who["outsider"].Id)
	return app, who, tid
}

func multipartPic(t testing.TB, pic []byte) (*bytes.Buffer, string) {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	f, err := w.CreateFormFile("file", "campaign.png")
	if err != nil {
		t.Fatal(err)
	}
	f.Write(pic)
	w.Close()
	return &body, w.FormDataContentType()
}

// campStep: one request in TestCampImgWhoMayChangeIt, its status and how many pictures are stored after it
type campStep struct {
	name, method, user string
	body               []byte
	status, stored     int
}

func TestCampImgWhoMayChangeIt(t *testing.T) {
	app, who, tid := campApp(t)
	defer app.Cleanup()
	tok := func(n string) string {
		s, err := who[n].NewAuthToken()
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	pic := pngOf(900, 300)
	count := func() int { n, _ := app.CountRecords("table_pics"); return int(n) }
	// send: one request as user; the scenario fails the test when the status isn't want
	send := func(name, method, user string, body []byte, want int) {
		var rd *bytes.Buffer
		ct := ""
		if body != nil {
			rd, ct = multipartPic(t, body)
		} else {
			rd = &bytes.Buffer{}
		}
		(&tests.ApiScenario{
			Name: name, Method: method, URL: "/api/board/map/campimg/" + tid, Body: rd,
			Headers:               map[string]string{"Authorization": tok(user), "Content-Type": ct},
			TestAppFactory:        func(testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
			BeforeTestFunc: func(t testing.TB, a *tests.TestApp, e *core.ServeEvent) {
				campImgRoutes(e.Router)
			},
			ExpectedStatus:  want,
			ExpectedContent: []string{"{"},
		}).Test(t)
	}
	// each step: the status (checked by the scenario), then how many pictures are stored
	steps := []campStep{
		{"a seated player's upload", "POST", "player", pic, 404, 0},
		{"an outsider's upload", "POST", "outsider", pic, 404, 0},
		{"the DM's upload", "POST", "dm", pic, 200, 1},
		{"a seated player's remove", "DELETE", "player", nil, 404, 1},
		{"an outsider's remove", "DELETE", "outsider", nil, 404, 1},
	}
	run := func(steps ...campStep) {
		for _, x := range steps {
			send(x.name, x.method, x.user, x.body, x.status)
			if n := count(); n != x.stored {
				t.Fatalf("%s: %d stored, want %d", x.name, n, x.stored)
			}
		}
	}
	run(steps...)
	first, _ := app.FindFirstRecordByFilter("table_pics", "table = {:t}", map[string]any{"t": tid})
	send("the seated co-DM's replace", "POST", "codm", pngOf(600, 200), 200)
	now, _ := app.FindFirstRecordByFilter("table_pics", "table = {:t}", map[string]any{"t": tid})
	if count() != 1 || now.GetString("file") == first.GetString("file") || now.GetString("by") != who["codm"].Id {
		t.Fatalf("the replace: %d stored, file %s, by %s; want one, a new file, by the co-DM", count(), now.GetString("file"), now.GetString("by"))
	}
	fsys, err := app.NewFilesystem()
	if err != nil {
		t.Fatal(err)
	}
	defer fsys.Close()
	if ok, _ := fsys.Exists(first.BaseFilesPath() + "/" + first.GetString("file")); ok {
		t.Fatal("the replaced picture's file is still on disk")
	}
	send("a fake file", "POST", "dm", []byte("not a picture"), 400)
	send("over 10 MB", "POST", "dm", bytes.Repeat([]byte("x"), mapMaxBytes+10), 413)
	// the co-DM loses their seat: no rights left (dmLike)
	if seat, err := app.FindFirstRecordByFilter("memberships", "table = {:t} && user = {:u}", map[string]any{"t": tid, "u": who["codm"].Id}); err == nil {
		_ = app.Delete(seat)
	}
	run([]campStep{
		{"an unseated co-DM's upload", "POST", "codm", pic, 404, 1},
		{"an unseated co-DM's remove", "DELETE", "codm", nil, 404, 1},
		{"the DM's remove", "DELETE", "dm", nil, 200, 0},
		{"removing again", "DELETE", "dm", nil, 200, 0},
	}...)
}

// REVIEW.md R14: the upload rides on the map uploads' path, so it gets their body limit and no JS-gate slot
func TestCampImgUploadIsAMapUpload(t *testing.T) {
	p := "/api/board/map/campimg/abcdefghijklmno"
	if !boardMapPath("POST", p) || gateFor("POST", p) != nil {
		t.Fatal("POST " + p + " must get the map body limit (boardMapPath) and no JS gate slot (gateFor)")
	}
}

// #771 (Menno, 9 Dec: kept, not deleted): a campaign or item picture counts against its uploader only while they're
// still DM-like at its table. Stepping down, a takeover, the nightly re-check or a co-DM unset all leave tables.dm or
// codm without them, so the sum reads the table as it is now; a co-DM who becomes the DM counts it again.
func TestCampImgCountsOnlyWhileDmLike(t *testing.T) {
	app, who, tid := campApp(t)
	defer app.Cleanup()
	pics, _ := app.FindCollectionByNameOrId("table_pics")
	for _, p := range []struct {
		by string
		n  int
	}{{who["dm"].Id, 1000}, {who["codm"].Id, 500}} {
		r := core.NewRecord(pics)
		r.Set("table", tid)
		r.Set("by", p.by)
		r.Set("bytes", p.n)
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := app.DB().NewQuery("INSERT INTO item_pics (by, bytes, [[table]]) VALUES ({:d}, 300, {:t})").Bind(dbx.Params{"d": who["dm"].Id, "t": tid}).Execute(); err != nil {
		t.Fatal(err)
	}
	// and a custom item's picture of their own character (no table): theirs to remove, so it always counts (review of #771)
	if _, err := app.DB().NewQuery("INSERT INTO item_pics (by, bytes, [[table]]) VALUES ({:d}, 40, '')").Bind(dbx.Params{"d": who["dm"].Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	used := func(u string) int64 {
		n, err := handoutBytes(app, u)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	set := func(k, v string) {
		T, _ := app.FindRecordById("tables", tid)
		T.Set(k, v)
		if err := app.Save(T); err != nil {
			t.Fatal(err)
		}
	}
	if used(who["dm"].Id) != 1340 || used(who["codm"].Id) != 500 {
		t.Fatalf("while DM and co-DM: %d, %d; want 1340, 500", used(who["dm"].Id), used(who["codm"].Id))
	}
	set("dm", who["player"].Id) // the DM steps down or is taken over
	if n := used(who["dm"].Id); n != 40 {
		t.Fatalf("a DM who stepped down pays %d bytes; want 40 (only their own custom item's picture)", n)
	}
	set("codm", "") // the co-DM unset
	if n := used(who["codm"].Id); n != 0 {
		t.Fatalf("an unset co-DM still pays %d bytes", n)
	}
	set("dm", who["codm"].Id) // the old co-DM becomes the DM
	if n := used(who["codm"].Id); n != 500 {
		t.Fatalf("the new DM's own picture: %d bytes counted, want 500", n)
	}
	if n, _ := app.CountRecords("table_pics"); n != 2 {
		t.Fatalf("pictures kept: %d, want 2", n)
	}
}
