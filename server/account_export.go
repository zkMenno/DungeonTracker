// account_export.go: the DM's own board data for "Download my data" (web/index.js exportData; #396).
//
// The export promises everything the account has (#84, the Privacy page and the Your data tab). Five collections were
// missing from it, because a player can't list them through the records API: the DM journal, saved scenes, stickers
// (superuser-only rules), and the table's handouts and board maps (readable, but only per table). Two routes:
//
//	GET /api/account/dm-data                       → {journal, scenes, stickers, handouts, maps, …, npcs}: the signed-in account's
//	                                                  own records (journal, scenes and stickers: dm = them; handouts: put up
//	                                                  by them; maps: on boards of tables they run), each with its file names
//	                                                  (and cards, #698: on the boards of tables they run, as maps;
//	                                                  itemGifts, #801: given, received and asked-for items of its characters;
//	                                                  homebrew, homebrewGiven, homebrewReceived, #766: its DM homebrew
//	                                                  library, the DM gifts it handed out and those its characters got;
//	                                                  chests, #297: the treasure chests of the tables it is the DM of)
//	GET /api/account/files/{col}/{id}/{name}       → one of those files, for the page to put into the file as a picture
//
// Only the account's own records; another account's, or none, is the same 404, so the answer doesn't say which exist.
// Undo snapshots (board_scenes kind "undo") are the board's own working copies, not something the DM saved: left out.
// Read-only: nothing is written. Never cached. The file route sits outside the JS gate (js_gate.go fileReadPath), as
// a map is up to 8 MB and a slow reader must not hold a slot.
package main

import (
	"net/http"
	"slices"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// exportFiles: the collections the file route serves, with their file fields
var exportFiles = map[string][]string{
	"board_scenes":   {"maps"},
	"board_stickers": {"file"},
	"board_handouts": {"file"},
	"board_maps":     {"file"},
	"table_pics":     {"file"},
	"item_pics":      {"file"},
	"npcs":           {"pic"},
}

// exportRowsMax: a ceiling on each list, far above what any account can make (12 maps a board, 40 stickers…)
const exportRowsMax = 2000

// ownsForExport: is rec the signed-in account's own? journal, scenes, stickers and handouts by their dm field (for a
// handout, whoever put it up); a campaign or item picture, or a map, by its uploader (by: #536, #637; maps since #771,
// as the list below, so a co-DM's map is in the co-DM's download, not the DM's); an NPC by its owner (#693)
func ownsForExport(app core.App, rec *core.Record, me string) bool {
	switch rec.Collection().Name {
	case "npcs":
		return rec.GetString("owner") == me
	case "table_pics", "item_pics", "board_maps":
		return rec.GetString("by") == me
	}
	return rec.GetString("dm") == me
}

// exportRow: a record as the file holds it: every field except the ones that are only the server's (bytes, ids of
// other collections stay, as the rest of the export keeps them)
func exportRow(rec *core.Record) map[string]any {
	out := map[string]any{"id": rec.Id}
	for _, f := range rec.Collection().Fields {
		n := f.GetName()
		if n == "id" || n == "bytes" || n == "dm" {
			continue
		}
		out[n] = rec.Get(n)
	}
	return out
}

func accountDmData(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	me := e.Auth.Id
	rowsOf := func(recs []*core.Record) []map[string]any {
		out := make([]map[string]any, 0, len(recs))
		for _, r := range recs {
			out = append(out, exportRow(r))
		}
		return out
	}
	data := map[string]any{}
	for _, c := range []struct {
		key, col string
		where    dbx.Expression
	}{
		{"journal", "dm_journal", dbx.HashExp{"dm": me}},
		{"scenes", "board_scenes", dbx.HashExp{"dm": me, "kind": "scene"}},
		{"stickers", "board_stickers", dbx.HashExp{"dm": me}},
		{"handouts", "board_handouts", dbx.HashExp{"dm": me}},
		{"campaignPics", "table_pics", dbx.HashExp{"by": me}}, // the campaign pictures this account put up (#536)
		{"itemPics", "item_pics", dbx.HashExp{"by": me}},      // the item pictures it put up (#637)
		{"npcs", "npcs", dbx.HashExp{"owner": me}},            // its NPCs, notes included (#693)
	} {
		recs := []*core.Record{}
		q := e.App.RecordQuery(c.col).AndWhere(c.where).Limit(exportRowsMax)
		if c.col != "table_pics" && c.col != "item_pics" { // no created field (they have updated)
			q = q.OrderBy("created ASC")
		}
		if err := q.All(&recs); err != nil {
			return e.InternalServerError("", err)
		}
		data[c.key] = rowsOf(recs)
	}
	// maps: the ones this account put on a board (its uploads and scene loads: board_maps.by, #771; a co-DM's map is
	// theirs, as with the pictures above). Walls and lights stay with the table's DM (#847, Menno 11 Dec): only while
	// this account is still the table's DM or seated co-DM (dmLike) do those fields go into the download.
	maps := []*core.Record{}
	err := e.App.RecordQuery("board_maps").AndWhere(dbx.HashExp{"by": me}).Limit(exportRowsMax).All(&maps)
	if err != nil {
		return e.InternalServerError("", err)
	}
	mapRows := rowsOf(maps)
	canSeeWalls := map[string]bool{}
	for i, m := range maps {
		bid := m.GetString("board")
		allow, ok := canSeeWalls[bid]
		if !ok {
			if b, err := e.App.FindRecordById("boards", bid); err == nil {
				if t, err := e.App.FindRecordById("tables", b.GetString("table")); err == nil {
					allow = dmLike(e.App, t, me)
				}
			}
			canSeeWalls[bid] = allow
		}
		if !allow {
			delete(mapRows[i], "walls")
			delete(mapRows[i], "lights")
		}
	}
	data["maps"] = mapRows
	// cards (#698): on the same boards, joined like the maps; a player's or a co-DM's export holds none of them
	cards := []*core.Record{}
	err = e.App.RecordQuery("board_cards").
		InnerJoin("boards", dbx.NewExp("[[boards.id]] = [[board_cards.board]]")).
		InnerJoin("tables", dbx.NewExp("[[tables.id]] = [[boards.table]]")).
		AndWhere(dbx.HashExp{"tables.dm": me}).Limit(exportRowsMax).All(&cards)
	if err != nil {
		return e.InternalServerError("", err)
	}
	data["cards"] = rowsOf(cards)
	// item gifts (#801): every row given to, given by or asked of one of this account's characters (in, out and asks),
	// without by (the account that made the row: another player's, for a gift received). A deleted character takes its
	// rows along (to and from cascade); what a receiver accepted lives on in their own play record.
	gifts := []*core.Record{}
	err = e.App.RecordQuery("item_gifts").
		AndWhere(dbx.NewExp("[[to]] IN (SELECT [[id]] FROM {{characters}} WHERE [[owner]] = {:me}) OR [[from]] IN (SELECT [[id]] FROM {{characters}} WHERE [[owner]] = {:me})", dbx.Params{"me": me})).
		OrderBy("created ASC").Limit(exportRowsMax).All(&gifts)
	if err != nil {
		return e.InternalServerError("", err)
	}
	data["itemGifts"] = rowsOf(gifts)
	for _, g := range data["itemGifts"].([]map[string]any) {
		delete(g, "by")
	}
	// DM homebrew items (#766): the library items this account owns or made as a co-DM (in its DM's library), the DM
	// gifts it handed out and those given to its characters; without owner and by (another account's id, as above)
	for _, c := range []struct {
		key, col, where string
	}{
		{"homebrew", "homebrew_items", "[[owner]] = {:me} OR [[by]] = {:me}"},
		{"homebrewGiven", "dm_gifts", "[[by]] = {:me}"},
		{"homebrewReceived", "dm_gifts", "[[to]] IN (SELECT [[id]] FROM {{characters}} WHERE [[owner]] = {:me})"},
	} {
		recs := []*core.Record{}
		err := e.App.RecordQuery(c.col).AndWhere(dbx.NewExp(c.where, dbx.Params{"me": me})).OrderBy("created ASC").Limit(exportRowsMax).All(&recs)
		if err != nil {
			return e.InternalServerError("", err)
		}
		rows := rowsOf(recs)
		for _, r := range rows {
			delete(r, "owner")
			delete(r, "by")
		}
		data[c.key] = rows
	}
	// treasure chests (#297): every chest of the tables this account is the DM of (tables.dm), contents, picks and what
	// was left included (character ids, as homebrewGiven's to); without by (the account that made it: a co-DM's)
	chests := []*core.Record{}
	err = e.App.RecordQuery("table_chests").
		InnerJoin("tables", dbx.NewExp("[[tables.id]] = [[table_chests.table]]")).
		AndWhere(dbx.HashExp{"tables.dm": me}).OrderBy("table_chests.created ASC").Limit(exportRowsMax).All(&chests)
	if err != nil {
		return e.InternalServerError("", err)
	}
	chestRows := rowsOf(chests)
	for i, r := range chestRows {
		delete(r, "by")
		// a chest handed out before 26 Dec 2026 holds character names in left.why, also of deleted characters: left out
		var left map[string]any
		if chests[i].UnmarshalJSONField("left", &left) == nil && left != nil {
			why, _ := left["why"].([]any)
			for _, w := range why {
				if m, ok := w.(map[string]any); ok {
					delete(m, "name")
					delete(m, "hid")
				}
			}
			r["left"] = left
		}
	}
	data["chests"] = chestRows
	e.Response.Header().Set("Cache-Control", "private, no-store")
	return e.JSON(http.StatusOK, data)
}

func accountFile(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.NotFoundError("", nil)
	}
	fields, ok := exportFiles[e.Request.PathValue("col")]
	if !ok {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindRecordById(e.Request.PathValue("col"), e.Request.PathValue("id"))
	name := e.Request.PathValue("name")
	if err != nil || name == "" || !ownsForExport(e.App, rec, e.Auth.Id) {
		return e.NotFoundError("", nil)
	}
	if rec.Collection().Name == "board_scenes" && rec.GetString("kind") != "scene" {
		return e.NotFoundError("", nil)
	}
	has := false
	for _, f := range fields {
		if slices.Contains(rec.GetStringSlice(f), name) {
			has = true
		}
	}
	if !has {
		return e.NotFoundError("", nil)
	}
	return serveFile(e, rec, name, "private, no-store")
}

func accountExportRoutes(r *router.Router[*core.RequestEvent]) {
	r.GET("/api/account/dm-data", accountDmData).Bind(apis.RequireAuth("users"))
	r.GET("/api/account/files/{col}/{id}/{name}", accountFile).Bind(apis.RequireAuth("users"))
}
