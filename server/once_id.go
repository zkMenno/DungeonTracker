// A press counts once, for the routes written in Go (#1207, slice 2): the picture uploads (server/board_maps.go,
// board_handouts.go, board_stickers.go, feedback_shots.go), "Show the table" for an NPC (board_handouts.go showNpc) and
// the Patreon finish (patreon.go). Why: a phone that lost the answer sends the same request again, and that made a second
// map, handout, sticker or note, or said a Patreon link had failed when it had worked.
//
// The page sends a random key with each press, `once` (20 small letters and digits), the same one when it sends again. The
// new record's id is made from the press (onceId), so a repeat finds the record in the database, also hours later, and
// nothing extra is stored. This is pb_hooks/once_utils.js idOf in Go: the same sender, route, table and key give the same
// id in both (TestOnceIdLikeJS). The routes look it up (onceMade) in their save's transaction, after their checks on who
// may do this and before their limits; the primary key is the last guard. Without `once` the id is "": PocketBase makes one.
//
// In an upload `once` is the first form field (onceForm). A file before it is a 400: a key read too late must never
// end in a second record.
//
// onceHas and onceKeep: a row in once_keys (pb_migrations/1765750000_once_keys.js) for what makes no record of its own,
// as once_utils.js has and put. pb_hooks/once.pb.js takes the rows away after an hour.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"mime"
	"mime/multipart"
	"regexp"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

var onceShape = regexp.MustCompile(`^[a-z0-9]{20}$`)

// onceHash: once_utils.js hash
func onceHash(parts ...string) string {
	h := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(h[:])
}

// onceId: the id of the record this press makes, "" without a key (nil); any other shape is a 400.
func onceId(e *core.RequestEvent, route, table string, once any) (string, error) {
	if once == nil {
		return "", nil
	}
	k, _ := once.(string)
	if !onceShape.MatchString(k) {
		return "", e.BadRequestError("once: 20 small letters and digits", nil)
	}
	return onceHash(e.Auth.Collection().Name, e.Auth.Id, route, table, k)[:15], nil
}

// onceForm: onceId for an upload whose picture is in the form field file. It looks through the body and then puts it back
// for the route's own reader, so it runs after bodyFirst, when the body is in memory. A body it can't read has no key
// here: the route's reader meets the same error and answers it.
func onceForm(e *core.RequestEvent, file, route, table string) (string, error) {
	_, p, err := mime.ParseMediaType(e.Request.Header.Get("Content-Type"))
	if err != nil || p["boundary"] == "" {
		return "", nil
	}
	defer func() { // the whole body again for the next reader: read to its end first, or Reread keeps only what was read
		io.Copy(io.Discard, e.Request.Body)
		if b, ok := e.Request.Body.(router.Rereader); ok {
			b.Reread()
		}
	}()
	mr, late := multipart.NewReader(e.Request.Body, p["boundary"]), false
	for {
		part, err := mr.NextPart()
		if err != nil {
			return "", nil
		}
		switch part.FormName() {
		case file:
			late = true
		case "once":
			if late {
				return "", e.BadRequestError("once: before the file", nil)
			}
			b, _ := io.ReadAll(io.LimitReader(part, 21))
			return onceId(e, route, table, string(b))
		}
	}
}

// onceMade: the record an earlier arrival of this press made, or nil
func onceMade(tx core.App, collection, id string) *core.Record {
	if id == "" {
		return nil
	}
	r, err := tx.FindRecordById(collection, id)
	if err != nil {
		return nil
	}
	return r
}

func onceHas(app core.App, k string) (bool, error) {
	n, err := app.CountRecords("once_keys", dbx.HashExp{"k": k})
	return n > 0, err
}

func onceKeep(app core.App, k string) error {
	col, err := app.FindCollectionByNameOrId("once_keys")
	if err != nil {
		return err
	}
	r := core.NewRecord(col)
	r.Set("k", k)
	return app.Save(r)
}
