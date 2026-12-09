// An NPC's own picture (#693, the data for #689's NPC profiles; data model: pb_migrations/1765200000_npcs.js, the
// record's other fields: pb_hooks/npcs.pb.js). The DM uploads it on the NPC's card; it stands for the NPC on the DM
// screen, on a handout copy (#695) and on a canvas card (#697).
//
//	POST   /api/board/map/npcpic/{id}?updated=…   multipart, one file "file" (JPEG, PNG or WebP, at most 10 MB, as a
//	                                     map): the picture of the caller's own NPC id, a new one replacing the old
//	                                     → {id, pic, updated}
//	DELETE /api/board/map/npcpic/{id}?updated=…   removes it and its count toward storage (already none: fine)
//	                                     → {ok, updated}
//
// ?updated is the record's updated as the DM screen last read it; anything else means another tab or device saved since:
// 409, as a save (npcs.pb.js), so a picture change never carries a stale profile past that check (#694 review). The
// answer's updated is the record's new value: the DM screen keeps it for its next save. Another DM's NPC, or one that isn't there: the same 404, looked up before the upload is taken,
// so it costs neither a rate slot nor a decode; the transaction checks the owner again.
// The path sits under the map uploads' /api/board/map/ on purpose, as the campaign picture's (campaign_image.go): the
// same body limit (main's dtBodyLimit), no JS-gate slot (js_gate.go gateFor), the same Caddy upload rules (AppInfra's
// @upload) and rate rule ("POST /api/board/map/", 10 a minute per address), with nothing to change in AppInfra (REVIEW.md
// R14). Two segments after it, so it never meets /api/board/map/{table} or /{id}.
// The upload itself is takePicture (campaign_image.go): the uploader's storage, the line, the single working slot, the
// header checks before decoding (decodeMap). It is made like an enemy's picture (foe_pics.go makeFoePic, #278): upright,
// at most 512 px on its long side, see-through kept, a brand-new PNG with no metadata. It counts toward the DM's storage
// with their other uploads (handoutBytes). A refused upload stores nothing.
//
// Who sees it: the file is protected and only the owner may read the record (npcs' rules), which PocketBase checks for
// the file token too. Players never read it from here.
package main

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

var npcId = regexp.MustCompile(`^[a-z0-9]{15}$`) // a record id

var errNpcChanged = errors.New("npc changed since it was read")

// ownNpc: the caller's own NPC with that id, or nil
func ownNpc(app core.App, owner, id string) *core.Record {
	if !npcId.MatchString(id) {
		return nil
	}
	r, err := app.FindFirstRecordByFilter("npcs", "id = {:id} && owner = {:o}", map[string]any{"id": id, "o": owner})
	if err != nil {
		return nil
	}
	return r
}

// setNpcPic stores (or, with pic nil, removes) the NPC's picture, in a transaction that checks the owner again and the
// storage with the old picture's bytes taken off. PocketBase deletes the file it replaces once this is saved.
func setNpcPic(e *core.RequestEvent, id, seen string, pic []byte) (*core.Record, error) {
	var out *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		r := ownNpc(tx, e.Auth.Id, id)
		if r == nil {
			return errNotYours
		}
		if r.GetString("updated") != seen {
			return errNpcChanged
		}
		out = r
		if pic == nil {
			if r.GetString("pic") == "" {
				return nil
			}
			r.Set("pic", nil)
			r.Set("bytes", 0)
			return tx.Save(r)
		}
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if used-int64(r.GetInt("bytes"))+int64(len(pic)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		f, err := filesystem.NewFileFromBytes(pic, "npc.png")
		if err != nil {
			return err
		}
		r.Set("pic", f)
		r.Set("bytes", len(pic))
		return tx.Save(r)
	})
	return out, err
}

// uploadNpcPic: POST /api/board/map/npcpic/{id}
func uploadNpcPic(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	id, seen := e.Request.PathValue("id"), e.Request.URL.Query().Get("updated")
	r := ownNpc(e.App, e.Auth.Id, id)
	if r == nil {
		return e.NotFoundError("", nil)
	}
	if r.GetString("updated") != seen { // before the upload is taken: a stale tab costs no rate slot or decode
		return e.Error(http.StatusConflict, serverTexts["npcChanged"], nil)
	}
	pic, _, err := takePicture(e, func(b []byte) ([]byte, []byte, error) {
		p, err := makeFoePic(b)
		return p, nil, err
	})
	if err != nil {
		return err
	}
	r, err = setNpcPic(e, id, seen, pic)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil) // deleted while it was being made
	case errors.Is(err, errNpcChanged):
		return e.Error(http.StatusConflict, serverTexts["npcChanged"], nil)
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": r.Id, "pic": r.GetString("pic"), "updated": r.GetString("updated")})
}

// dropNpcPic: DELETE /api/board/map/npcpic/{id}
func dropNpcPic(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.UnauthorizedError("", nil)
	}
	r, err := setNpcPic(e, e.Request.PathValue("id"), e.Request.URL.Query().Get("updated"), nil)
	switch {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil)
	case errors.Is(err, errNpcChanged):
		return e.Error(http.StatusConflict, serverTexts["npcChanged"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true, "updated": r.GetString("updated")})
}

func npcPicRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/map/npcpic/{id}", uploadNpcPic).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/board/map/npcpic/{id}", dropNpcPic).Bind(apis.RequireAuth("users"))
}
