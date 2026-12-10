// keepStored: a save of a character keeps, for each field it doesn't mean to change, the value stored right now
// (#362). Why: every save writes the whole record, as it was loaded when the save started. A save that loaded the
// character, then waited (the data save reads D&D Beyond first), or a route that saved the record it had read with one
// field changed, put back everything else as it was when read. Seen: a new character's first data save and its
// "Verify to join" code request (web/sheet-boot.js sends both on the sheet's first open) crossed, and the record kept
// `data: {}` (the board's "1 of 1 HP", no AC), or the data save put the handed-out code back to empty.
// "Doesn't mean to change" = the value is the one the save loaded (Original). The read and the write run in one
// transaction, as keepPortrait does (portrait.go; PocketBase has a single writer, so no save lands in between).
// Pinned by tools/test/web/seatdatatest.py.
package main

import "github.com/pocketbase/pocketbase/core"

// the fields other saves write while one is under way: the sheet itself, and what the server's own routes set
// (the proof and its code, the proven D&D Beyond account, sharing and "Share my rolls", name, campaign and the
// re-check's clock), and who hid it and whether the owner chose a sharing level (#806: a DM's hide landing during a
// sync stays). The picture has keepPortrait.
var keptFields = []string{"data", "claim_code", "verified", "ddb_user", "visibility", "hide_rolls", "name", "campaign", "checked", "hidden_by", "vis_set"}

func keepStored(e *core.RecordEvent) error {
	o := e.Record.Original()
	if o == nil || e.Record.IsNew() {
		return e.Next()
	}
	same := []string{}
	for _, f := range keptFields {
		if e.Record.GetString(f) == o.GetString(f) {
			same = append(same, f)
		}
	}
	if len(same) == 0 {
		return e.Next()
	}
	return e.App.RunInTransaction(func(tx core.App) error {
		now, err := tx.FindRecordById("characters", e.Record.Id)
		if err == nil {
			for _, f := range same {
				if now.GetString(f) != o.GetString(f) {
					e.Record.Set(f, now.GetRaw(f))
				}
			}
		}
		// as in keepPortrait: the write (e.Next) runs inside this transaction, and the event gets its own app back for
		// what runs after the save (realtime, after-success hooks)
		orig := e.App
		e.App = tx
		defer func() { e.App = orig }()
		return e.Next()
	})
}

func registerKeepStored(app core.App) {
	app.OnRecordUpdate("characters").BindFunc(keepStored)
}
