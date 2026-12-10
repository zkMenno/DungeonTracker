// "Show the table" for an NPC with an uploaded picture (#695, server/board_handouts.go showNpc). Why: the route reads the
// owner-only npcs collection and runs inside a JS gate slot, so this pins
//   - it waits in the JS gate's normal queue (it's JSON), and never holds that slot waiting for the decoding slot: a
//     busy decoder answers "busy" at once (attack round 2: 32 waiting NPC shows would stop every save on the site);
//   - the copy: the picture re-made as the two handout JPEGs with its see-through parts on the parchment, the name as
//     the title, the shown line as the note, and never the NPC's notes;
//   - Go's copies of handouts_utils.js plain and guard_utils.js NOTE_TAG give what the JS gives on the same text.
//
// Who may show what (other DMs, co-DM, players, the tablet): tools/test/web/npchandouttest.py against a real server.
// Run: cd server && go test -run NpcShow .
package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/hook"
)

func TestNpcShowGateQueue(t *testing.T) {
	if gateFor(http.MethodPost, "/api/board/handout-npc") != jsSlots {
		t.Fatal("POST /api/board/handout-npc should wait in the JS gate's normal queue")
	}
}

// npcShowApp: a test app with the DM's table, their NPC (a 64 px PNG, its left half see-through) and what
// addHandout and handoutBytes read
func npcShowApp(t *testing.T) (*tests.TestApp, string, string, string) {
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	users, _ := app.FindCollectionByNameOrId("users")
	dm := core.NewRecord(users)
	dm.Set("email", "dm@npcshow.test")
	dm.SetPassword("Passw0rd-x1")
	tables := core.NewBaseCollection("tables")
	tables.Fields.Add(&core.TextField{Name: "dm"}, &core.TextField{Name: "codm"})
	npcs := core.NewBaseCollection("npcs")
	npcs.Fields.Add(&core.TextField{Name: "owner"}, &core.TextField{Name: "name"}, &core.TextField{Name: "shown"},
		&core.TextField{Name: "notes"}, &core.NumberField{Name: "bytes"},
		&core.FileField{Name: "pic", MaxSelect: 1, MaxSize: 2 << 20, Protected: true})
	ho := core.NewBaseCollection("board_handouts")
	ho.Fields.Add(&core.TextField{Name: "table"}, &core.TextField{Name: "kind"}, &core.TextField{Name: "title"},
		&core.TextField{Name: "note"}, &core.TextField{Name: "art"}, &core.NumberField{Name: "w"}, &core.NumberField{Name: "h"},
		&core.NumberField{Name: "shown"}, &core.NumberField{Name: "bytes"}, &core.TextField{Name: "dm"},
		&core.FileField{Name: "file", MaxSelect: 1, MaxSize: handoutFileMax}, &core.FileField{Name: "small", MaxSelect: 1, MaxSize: handoutSmallMax})
	for _, r := range []core.Model{dm, tables, npcs, ho} {
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range []string{"board_scenes (dm TEXT, kind TEXT, updated TEXT, bytes INT)", "board_stickers (dm TEXT, bytes INT)",
		"board_maps (by TEXT, bytes INT)", "foe_pics (owner TEXT, bytes INT)", "table_pics (by TEXT, bytes INT, [[table]] TEXT)", "item_pics (by TEXT, bytes INT, [[table]] TEXT)"} {
		if _, err := app.DB().NewQuery("CREATE TABLE " + q).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	tb := core.NewRecord(tables)
	tb.Set("dm", dm.Id)
	m := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for x := 32; x < 64; x++ {
		for y := 0; y < 64; y++ {
			m.Set(x, y, color.NRGBA{200, 30, 30, 255})
		}
	}
	var buf bytes.Buffer
	png.Encode(&buf, m)
	f, _ := filesystem.NewFileFromBytes(buf.Bytes(), "npc.png")
	n := core.NewRecord(npcs)
	n.Set("owner", dm.Id)
	n.Set("name", "Mara")
	n.Set("shown", "A stout dwarf")
	n.Set("notes", "SECRET-695")
	n.Set("pic", f)
	for _, r := range []*core.Record{tb, n} {
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
	}
	tok, _ := dm.NewAuthToken()
	return app, tok, tb.Id, n.Id
}

// npcShow: one POST /api/board/handout-npc through the JS gate, as the server runs it
func npcShow(t *testing.T, app *tests.TestApp, tok, table, npc string, want int) {
	body, _ := json.Marshal(map[string]string{"table": table, "npc": npc})
	(&tests.ApiScenario{
		Method: http.MethodPost, URL: "/api/board/handout-npc", Body: bytes.NewReader(body),
		Headers:               map[string]string{"Authorization": tok, "Content-Type": "application/json"},
		TestAppFactory:        func(testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
		BeforeTestFunc: func(t testing.TB, a *tests.TestApp, e *core.ServeEvent) {
			e.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtJsGate", Func: jsGate})
			boardHandoutRoutes(e.Router)
		},
		ExpectedStatus:  want,
		ExpectedContent: []string{"{"},
	}).Test(t)
}

// While another picture is being decoded, the NPC route answers busy at once instead of waiting in its JS slot. The
// decoder is let go after 3 s: a route that waited would then go on and answer 200.
func TestNpcShowNeverWaitsForTheSlot(t *testing.T) {
	app, tok, table, npc := npcShowApp(t)
	defer app.Cleanup()
	portraitSlot <- struct{}{}
	done := make(chan struct{})
	go func() { // let the decoder go after 3 s (a safety net for a route that waits), or once the answer came
		select {
		case <-time.After(3 * time.Second):
		case <-done:
		}
		<-portraitSlot
	}()
	t0 := time.Now()
	npcShow(t, app, tok, table, npc, http.StatusServiceUnavailable)
	close(done)
	if d := time.Since(t0); d > time.Second {
		t.Fatalf("took %v: the route waited for the decoding slot", d)
	}
	if len(jsSlots) != 0 || len(portraitLine) != 0 {
		t.Fatalf("left %d JS slots and %d line places taken", len(jsSlots), len(portraitLine))
	}
	for len(portraitSlot) != 0 {
		time.Sleep(10 * time.Millisecond)
	}
	if n, _ := app.CountRecords("board_handouts"); n != 0 {
		t.Fatalf("a busy answer stored %d handouts", n)
	}
}

func TestNpcShowCopy(t *testing.T) {
	app, tok, table, npc := npcShowApp(t)
	defer app.Cleanup()
	npcShow(t, app, tok, table, npc, http.StatusOK)
	h, err := app.FindFirstRecordByFilter("board_handouts", "table = {:t}", map[string]any{"t": table})
	if err != nil {
		t.Fatal(err)
	}
	if h.GetString("kind") != "image" || h.GetString("title") != "Mara" || h.GetString("note") != "A stout dwarf" || h.GetInt("bytes") == 0 {
		t.Fatalf("stored %v", h.FieldsData())
	}
	fsys, _ := app.NewFilesystem()
	defer fsys.Close()
	for _, f := range []string{"file", "small"} {
		b, err := fsys.GetReader(h.BaseFilesPath() + "/" + h.GetString(f))
		if err != nil {
			t.Fatal(f, err)
		}
		img, err := jpeg.Decode(b)
		b.Close()
		if err != nil {
			t.Fatal(f, err)
		}
		r, g, bl, _ := img.At(4, 4).RGBA() // the see-through half: the parchment
		if p := parchment; absDiff(r>>8, uint32(p.R)) > 12 || absDiff(g>>8, uint32(p.G)) > 12 || absDiff(bl>>8, uint32(p.B)) > 12 {
			t.Fatalf("%s: the see-through part is %d,%d,%d, not the parchment", f, r>>8, g>>8, bl>>8)
		}
	}
	if strings.Contains(string(mustJSON(h.FieldsData())), "SECRET-695") {
		t.Fatal("the NPC's notes reached the handout")
	}
}

func absDiff(a, b uint32) uint32 {
	if a > b {
		return a - b
	}
	return b - a
}

func mustJSON(v any) []byte { b, _ := json.Marshal(v); return b }

// The same inputs through Go's plainText and noteTag and through handouts_utils.js plain and guard_utils.js NOTE_TAG
// (plain node): what's stored and what's refused must match.
func TestNpcShowTextLikeJS(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node isn't installed")
	}
	in := []string{"A stout dwarf", "  padded 　", "\ufeffbom ", "line\none\ttab\r\n", "\x00nul\x7f", "if a < b > c",
		"<b>bold</b>", "<img src=x onerror=alert(1)>", "‹img src=x onerror=alert(1)>", "<svg/onload=x", "<img src=x onerror=y>",
		"<x.y onmouseover=z>", "goblins<orcs", "<3", "< b", "</i", "<a b=1"}
	js, _ := json.Marshal(in)
	out, err := exec.Command("node", "-e", `const p = require("./pb_hooks/handouts_utils.js").plain, T = require("./pb_hooks/guard_utils.js").NOTE_TAG;
console.log(JSON.stringify(JSON.parse(process.argv[1]).map(s => { const k = p(s, true); return [k, T.test(k), p(s)]; })))`, string(js)).Output()
	if err != nil {
		t.Fatal(err)
	}
	var want [][3]any
	if err := json.Unmarshal(out, &want); err != nil {
		t.Fatal(err, string(out))
	}
	for i, s := range in {
		k := plainText(s, true)
		if k != want[i][0] || noteTag.MatchString(k) != want[i][1] || plainText(s, false) != want[i][2] {
			t.Errorf("%q: Go %q %v %q, JS %v", s, k, noteTag.MatchString(k), plainText(s, false), want[i])
		}
	}
}
