// A custom or homebrew item's own picture (#637, #621 part 3; Menno 3 Dec 2026: "a DM uploads a picture for a custom
// or homebrew item"; data model: pb_migrations/1765120000_item_pics.js). Shown in the item's gear row and its
// big-picture window (src/engine/11-gear-and-traits.js); without one, the default picture for its kind.
//
//	POST   /api/board/map/itempic/{char}/{item}  multipart, one file "file" (JPEG, PNG or WebP, at most 10 MB, as the
//	                                              campaign picture): the item's picture, a new one replacing the old
//	DELETE /api/board/map/itempic/{char}/{item}  removes it (already none: fine)
//	POST   /api/board/map/itempic/hb/{id}         a DM's library item's picture (#766, D10a: everyone seated sees it), by
//	DELETE /api/board/map/itempic/hb/{id}         its owner or a seated co-DM where it is used (hbPic)
//	GET    /api/itempic/{char}                    {dm}: may the caller put up pictures for this character's homebrew
//	                                              items (the sheet shows the button only then)
//
// item is the engine's key for an item on the character's stored sheet (characters.data.inventory):
//   - "d<defId>": a homebrew item (hb). Who: the DM, or the seated co-DM, of a table the character sits at (dmLike).
//     Stored for that table (the one the character last rolled at, if more than one), so everyone there holding
//     the same item sees it (Menno: one upload by the DM).
//   - "custom-<n>": the player's own custom item. Who: the character's owner. Stored for that character only.
//
// Anyone else, an item the sheet doesn't hold (for an upload), or a key of another shape: the same 404 as a missing character, so the
// route tells nobody which characters or items exist.
// The path sits under the map uploads' /api/board/map/ on purpose, as the campaign picture's (campaign_image.go): the
// same body limit (main's dtBodyLimit), no JS-gate slot (js_gate.go gateFor), the same Caddy upload rules (AppInfra's
// @upload) and rate rule, nothing to change in AppInfra (REVIEW.md R14). Three segments after it, so it never meets
// /api/board/map/{table} or /{id}. The upload itself is takePicture (campaign_image.go): the same line, slot, checks
// before decoding and makeSized, at most itemImgBig px ("file", the big window) and itemImgSmall px ("small", the row),
// new JPEGs with no metadata, aspect kept (the page crops it to a circle). Counts toward the uploader's storage.
package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	itemImgBig, itemImgSmall        = 512, 128           // long side, px: the 256 px window at 2×, the 30 px row holder at 3×+
	itemImgFileMax, itemImgSmallMax = 1 << 20, 256 << 10 // the record's file fields (the migration)
)

var itemKeyRe = regexp.MustCompile(`^(d[0-9]{1,12}|custom-[0-9]{1,15})$`)

func makeItemImg(src []byte) (big, small []byte, err error) {
	big, small, _, _, err = makeSized(src, itemImgBig, itemImgSmall, itemImgFileMax, itemImgSmallMax)
	return big, small, err
}

// holdsItem: does the character's stored sheet list this item: a homebrew one with that definition id ("d…"), or its
// own custom item with that id ("custom-…")?
func holdsItem(c *core.Record, item string) bool {
	var d struct {
		Inventory []struct {
			Id     any  `json:"id"`
			DefId  any  `json:"defId"`
			Hb     bool `json:"hb"`
			Custom bool `json:"custom"`
		} `json:"inventory"`
	}
	raw, _ := json.Marshal(c.Get("data"))
	if json.Unmarshal(raw, &d) != nil {
		return false
	}
	str := func(v any) string { b, _ := json.Marshal(v); return strings.Trim(string(b), `"`) }
	for _, i := range d.Inventory {
		if strings.HasPrefix(item, "custom-") && i.Custom && str(i.Id) == item {
			return true
		}
		if strings.HasPrefix(item, "d") && i.Hb && "d"+str(i.DefId) == item {
			return true
		}
	}
	return false
}

// dmTableOf: the table, of those the character sits at, where uid is DM-like, the one rolled at last first; "" if none
func dmTableOf(app core.App, charId, uid string) string {
	seats, _ := app.FindRecordsByFilter("memberships", "character = {:c}", "-last", 50, 0, dbx.Params{"c": charId})
	for _, s := range seats {
		if t, err := app.FindRecordById("tables", s.GetString("table")); err == nil && dmLike(app, t, uid) {
			return t.Id
		}
	}
	return ""
}

// itemPicKey: where the picture of item on character charId is kept, for uid: (table, character), or ok false when
// uid may not change it, or (held) the sheet doesn't hold the item. Taking one down doesn't ask for the item (Menno,
// 3 Dec, review nit 3): a custom item removed on D&D Beyond must not leave a picture nobody can remove.
func itemPicKey(app core.App, charId, item, uid string, held bool) (table, char string, ok bool) {
	if !itemKeyRe.MatchString(item) {
		return "", "", false
	}
	c, err := app.FindRecordById("characters", charId)
	if err != nil || (held && !holdsItem(c, item)) {
		return "", "", false
	}
	if strings.HasPrefix(item, "custom-") {
		return "", c.Id, c.GetString("owner") == uid
	}
	t := dmTableOf(app, c.Id, uid)
	return t, "", t != ""
}

// picKey: where a picture is kept (table, character, homebrew item and item key), or ok false when the caller may not
// change it; read again inside setItemPic's transaction
type picKey func(tx core.App) (tbl, ch, hb, item string, ok bool)

// charPic: the key of item on character charId (itemPicKey)
func charPic(charId, item, uid string, held bool) picKey {
	return func(tx core.App) (string, string, string, string, bool) {
		t, c, ok := itemPicKey(tx, charId, item, uid, held)
		return t, c, "", item, ok
	}
}

// hbPic: the key of a DM's library item (#766, D10a; data model: pb_migrations/1765340000_homebrew.js): "h<id>", kept
// once for the item (no table, no character), shown wherever it is used or given. Who: its owner, or the seated co-DM
// of a table it is used at whose DM owns it (O3a: the co-DM edits it). Anyone else, or a missing item: ok false.
func hbPic(id, uid string) picKey {
	return func(tx core.App) (string, string, string, string, bool) {
		r, err := tx.FindRecordById("homebrew_items", id)
		if err != nil {
			return "", "", "", "", false
		}
		ok := r.GetString("owner") == uid
		for _, tid := range r.GetStringSlice("tables") {
			if ok {
				break
			}
			if t, err := tx.FindRecordById("tables", tid); err == nil && t.GetString("dm") == r.GetString("owner") {
				ok = dmLike(tx, t, uid)
			}
		}
		return "", "", r.Id, "h" + r.Id, ok
	}
}

// setItemPic stores (or, with big nil, removes) the picture, in a transaction that checks the rights again and the
// uploader's storage with the old picture's bytes taken off when it was theirs. PocketBase deletes replaced files.
func setItemPic(e *core.RequestEvent, key picKey, big, small []byte) error {
	return e.App.RunInTransaction(func(tx core.App) error {
		tbl, ch, hb, item, ok := key(tx)
		if !ok {
			return errNotYours
		}
		old, _ := tx.FindFirstRecordByFilter("item_pics", "table = {:t} && character = {:c} && item = {:i}", dbx.Params{"t": tbl, "c": ch, "i": item})
		if big == nil {
			if old != nil {
				return tx.Delete(old)
			}
			return nil
		}
		used, err := handoutBytes(tx, e.Auth.Id)
		if err != nil {
			return err
		}
		if old != nil && old.GetString("by") == e.Auth.Id {
			used -= int64(old.GetInt("bytes"))
		}
		if used+int64(len(big)+len(small)) > quotaFor(tx, e.Auth.Id) {
			return errHandoutQuota
		}
		r := old
		if r == nil {
			col, err := tx.FindCollectionByNameOrId("item_pics")
			if err != nil {
				return err
			}
			r = core.NewRecord(col)
			r.Set("table", tbl)
			r.Set("character", ch)
			r.Set("item", item)
			if hb != "" {
				r.Set("homebrew", hb)
			}
		}
		fb, err := filesystem.NewFileFromBytes(big, "item.jpg")
		if err != nil {
			return err
		}
		fs, err := filesystem.NewFileFromBytes(small, "item-small.jpg")
		if err != nil {
			return err
		}
		r.Set("file", fb)
		r.Set("small", fs)
		r.Set("bytes", len(big)+len(small))
		r.Set("by", e.Auth.Id)
		return tx.Save(r)
	})
}

// uploadItemPic: POST /api/board/map/itempic/{char}/{item}
func uploadItemPic(e *core.RequestEvent) error {
	return uploadPic(e, charPic(e.Request.PathValue("char"), e.Request.PathValue("item"), e.Auth.Id, true))
}

// uploadHbPic: POST /api/board/map/itempic/hb/{id} (#766)
func uploadHbPic(e *core.RequestEvent) error {
	return uploadPic(e, hbPic(e.Request.PathValue("id"), e.Auth.Id))
}

func uploadPic(e *core.RequestEvent, key picKey) error {
	if _, _, _, _, ok := key(e.App); !ok {
		return e.NotFoundError("", nil)
	}
	big, small, err := takePicture(e, makeItemImg)
	if err != nil {
		return err
	}
	switch err := setItemPic(e, key, big, small); {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil) // the rights went while it was being made
	case errors.Is(err, errHandoutQuota):
		return e.BadRequestError(serverTexts["handoutQuota"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// dropItemPic: DELETE /api/board/map/itempic/{char}/{item}
func dropItemPic(e *core.RequestEvent) error {
	return dropPic(e, charPic(e.Request.PathValue("char"), e.Request.PathValue("item"), e.Auth.Id, false))
}

// dropHbPic: DELETE /api/board/map/itempic/hb/{id} (#766)
func dropHbPic(e *core.RequestEvent) error {
	return dropPic(e, hbPic(e.Request.PathValue("id"), e.Auth.Id))
}

func dropPic(e *core.RequestEvent, key picKey) error {
	switch err := setItemPic(e, key, nil, nil); {
	case errors.Is(err, errNotYours):
		return e.NotFoundError("", nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// itemPicRights: GET /api/itempic/{char}. Says nothing about a character the caller can't see anyway: false for both
// a missing one and one at no table of theirs.
func itemPicRights(e *core.RequestEvent) error {
	return e.JSON(http.StatusOK, map[string]any{"dm": dmTableOf(e.App, e.Request.PathValue("char"), e.Auth.Id) != ""})
}

func registerItemPic(app core.App) {
	app.OnFileDownloadRequest("item_pics").BindFunc(mapCache) // private, 10 minutes in the viewer's own browser
}

func itemPicRoutes(r *router.Router[*core.RequestEvent]) {
	r.POST("/api/board/map/itempic/{char}/{item}", uploadItemPic).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/board/map/itempic/{char}/{item}", dropItemPic).Bind(apis.RequireAuth("users"))
	r.POST("/api/board/map/itempic/hb/{id}", uploadHbPic).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/board/map/itempic/hb/{id}", dropHbPic).Bind(apis.RequireAuth("users"))
	r.GET("/api/itempic/{char}", itemPicRights).Bind(apis.RequireAuth("users"))
}
