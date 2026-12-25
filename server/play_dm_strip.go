// A DM's gift stays private to its sheet (#766 slice B, decision D2; spec: project doc claude/homebrew-items-spec.md
// rev 3, "The strip" and "Search guard"). Menno, 17 Dec: a gift is the receiver's by default; the player can show it to
// the party per item ("Show to party", O7a: then everyone who may see the sheet sees it).
//
// A gift the player accepted is an ordinary added item in their tracker (play.state.addm["add-g<gift id>"], engine
// §11 giftsSettle) whose inv carries dm: true and tbl (the table it came from). The play record's read rule lets the
// party and, on a Public sheet, anyone read the whole tracker, so enrichPlay takes each such entry without inv.party out
// of the record before it goes to anyone but the sheet's owner, the DM or seated co-DM of the entry's own table (tbl),
// or a superuser: the entry (its picture key with it), its row in the slim mirror S.added (engine §2 ADD_SLIM), its
// item effects (S.ifx, keyed by D&D Beyond's defId, which a gift has none of: only if one is there), its gear keys
// ("<id>:<fact>"), its uses keys (the charges counter "i_<slug of the name>" and S.spent[name], each only when no item
// that stays shows has the same one), and its change times and makers in S.at and S.by. PocketBase runs it for every
// way a record goes out: a view, a list, an expand and each live subscriber.
// The player's own settings (S.pref: orders, pins, favourites; engine §3) go out to nobody but the owner and a
// superuser: a shared sheet never reads them. blankPref empties them for every other reader, gift or no gift.
// Fast path: a tracker without the text "dm" as a key is never parsed (almost all of them; play_dm_strip_test.go);
// blankPref only scans the bytes.
// Nothing is written back: only the owner updates play (its updateRule, pb_migrations/1761000000_schema.js) and gets it
// whole, and the board routes read stored records, not enriched ones.
//
// The search guard: a stripped answer would still tell, one question at a time, what a private entry says if a filter
// or sort could name the tracker's text (play?filter=state~"Flame"), or reach it or the DM's library through a relation
// or @collection (characters?filter=@collection.play.state~…, play_via_character.state, dm_gifts_via_to.id,
// item_pics?filter=homebrew.name~…). As #770's spectatorQueryOK (board_maps.go), but the other way round: the app's
// own queries name none of these, so guardListQuery and guardSubQuery give anyone but a superuser 400 for a filter or
// sort that names play, state, dm_gifts or homebrew_items anywhere outside a quoted value, or goes through homebrew
// (item_pics.homebrew != ” stays: it only says a picture belongs to a library item, web/sheet-boot.js itemPics).
// The filter is read with PocketBase's own scanner (fexpr), so a quote or a comment can't make the two disagree.
package main

import (
	"bytes"
	"encoding/json"
	"net/url"
	"regexp"
	"strings"

	"github.com/ganigeorgiev/fexpr"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

var dmKey = []byte(`"dm"`)

// enrichPlay: OnRecordEnrich("play"), bound in record_hooks.go
func enrichPlay(e *core.RecordEnrichEvent) error {
	info := e.RequestInfo
	if info != nil && info.HasSuperuserAuth() {
		return e.Next()
	}
	raw, ok := e.Record.GetRaw("state").(types.JSONRaw)
	if !ok {
		return e.Next()
	}
	bare := blankPref(raw)
	if len(bare) == len(raw) && !bytes.Contains(raw, dmKey) {
		return e.Next()
	}
	me := ""
	if info != nil && info.Auth != nil && info.Auth.Collection().Name == "users" {
		me = info.Auth.Id
	}
	if me != "" {
		// (only the owner column: this runs for most reads, and a character's data is large)
		owner := ""
		if err := e.App.DB().Select("owner").From("characters").Where(dbx.HashExp{"id": e.Record.GetString("character")}).Row(&owner); err == nil && owner == me {
			return e.Next()
		}
	}
	if len(bare) != len(raw) {
		e.Record.Set("state", types.JSONRaw(bare))
		raw = bare
	}
	seen := map[string]bool{}
	may := func(tbl string) bool {
		if me == "" || tbl == "" {
			return false
		}
		if v, ok := seen[tbl]; ok {
			return v
		}
		t, err := e.App.FindRecordById("tables", tbl)
		v := err == nil && dmLike(e.App, t, me)
		seen[tbl] = v
		return v
	}
	if out, changed := stripDmGifts(raw, may); changed {
		e.Record.Set("state", types.JSONRaw(out))
	}
	return e.Next()
}

// blankPref(state) → the state with its top-level "pref" emptied to {}, everything else byte for byte; the same slice
// when there is none, it is empty already, or the state isn't a JSON object (stored JSON is valid: types.JSONRaw).
func blankPref(raw []byte) []byte {
	depth, inStr, start := 0, false, 0 // start: where the string being read began
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		if inStr {
			if c == '\\' {
				i++
			} else if c == '"' {
				inStr = false
				if depth != 1 || string(raw[start:i+1]) != `"pref"` {
					continue
				}
				j := i + 1
				for j < len(raw) && (raw[j] == ' ' || raw[j] == '\n' || raw[j] == '\t' || raw[j] == '\r') {
					j++
				}
				if j >= len(raw) || raw[j] != ':' {
					continue // a value, not the key
				}
				var v json.RawMessage
				if json.NewDecoder(bytes.NewReader(raw[j+1:])).Decode(&v) != nil {
					return raw
				}
				from := j + 1 + bytes.Index(raw[j+1:], v)
				if len(v) <= 2 {
					return raw
				}
				out := make([]byte, 0, len(raw)-len(v)+2)
				out = append(append(out, raw[:from]...), '{', '}')
				return append(out, raw[from+len(v):]...)
			}
			continue
		}
		switch c {
		case '"':
			inStr, start = true, i
		case '{', '[':
			depth++
		case '}', ']':
			depth--
		}
	}
	return raw
}

var slugCut = regexp.MustCompile(`[^a-z0-9]+`)

// the engine's slug (src/engine/01-model.js), for the charges counter's key i_<slug>
func playSlug(s string) string {
	s = strings.NewReplacer("’", "", "'", "").Replace(strings.ToLower(s))
	return strings.Trim(slugCut.ReplaceAllString(s, "-"), "-")
}

// stripDmGifts(state, may) → the state without the private DM gifts that may(tbl) doesn't open, and whether anything
// went. may is asked only when there is such a gift. A state that isn't a JSON object is left as it is.
func stripDmGifts(raw []byte, may func(tbl string) bool) ([]byte, bool) {
	if !bytes.Contains(raw, dmKey) {
		return raw, false
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	var s map[string]any
	if d.Decode(&s) != nil || s == nil {
		return raw, false
	}
	addm, _ := s["addm"].(map[string]any)
	hide := map[string]map[string]any{}
	for id, v := range addm {
		inv, _ := asMap(v)["inv"].(map[string]any)
		if inv == nil || inv["dm"] != true || inv["party"] == true {
			continue
		}
		if tbl, _ := inv["tbl"].(string); !may(tbl) {
			hide[id] = inv
		}
	}
	if len(hide) == 0 {
		return raw, false
	}
	// what the entries that stay use: a shared charges key or count stays with them
	keepName, keepSlug := map[string]bool{}, map[string]bool{}
	for id, v := range addm {
		if hide[id] != nil {
			continue
		}
		if n, ok := asMap(asMap(v)["inv"])["name"].(string); ok {
			keepName[n], keepSlug[playSlug(n)] = true, true
		}
	}
	at, by := asMap(s["at"]), asMap(s["by"])
	drop := func(m map[string]any, k, field string) {
		if m != nil {
			delete(m, k)
		}
		delete(at, field)
		delete(by, field)
	}
	gear, spent, ifx, base := asMap(s["gear"]), asMap(s["spent"]), asMap(s["ifx"]), asMap(s["base"])
	for id, inv := range hide {
		drop(addm, id, "addm."+id)
		if def, ok := inv["defId"].(json.Number); ok {
			drop(ifx, def.String(), "ifx."+def.String())
		}
		for k := range gear {
			if strings.HasPrefix(k, id+":") {
				drop(gear, k, "gear."+k)
			}
		}
		n, _ := inv["name"].(string)
		if n != "" && !keepSlug[playSlug(n)] {
			drop(s, "i_"+playSlug(n), "i_"+playSlug(n))
		}
		if n != "" && !keepName[n] {
			drop(spent, n, "spent."+n)
		}
		// the change list's snapshot ("Clear list", engine §10 snapshotBase) holds the same, its gear keys too
		for k := range asMap(base["gear"]) {
			if strings.HasPrefix(k, id+":") {
				delete(asMap(base["gear"]), k)
			}
		}
		if n != "" && !keepSlug[playSlug(n)] {
			delete(base, "i_"+playSlug(n))
		}
		if n != "" && !keepName[n] {
			delete(asMap(base["spent"]), n)
		}
	}
	if list, ok := s["added"].([]any); ok {
		out := list[:0:0]
		for _, row := range list {
			if id, _ := asMap(asMap(row)["inv"])["id"].(string); hide[id] == nil {
				out = append(out, row)
			}
		}
		s["added"] = out
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if enc.Encode(s) != nil {
		return []byte("{}"), true // (never seen: nothing of it goes out rather than all of it)
	}
	return bytes.TrimRight(b.Bytes(), "\n"), true
}

func asMap(v any) map[string]any { m, _ := v.(map[string]any); return m }

// ── The search guard ──

var privateNames = map[string]bool{"play": true, "state": true, "dm_gifts": true, "homebrew_items": true}

// namesPrivate: does a filter's or sort's field path (a.b.c, @collection.x:alias.y, x_via_y.z, f:modifier) name the
// tracker, its state, the gift rows or the DM's library, or go through homebrew?
func namesPrivate(path string) bool {
	segs := strings.Split(strings.ToLower(path), ".")
	for i, seg := range segs {
		if c := strings.IndexByte(seg, ':'); c >= 0 {
			seg = seg[:c]
		}
		if privateNames[seg] || (seg == "homebrew" && i < len(segs)-1) {
			return true
		}
		if v := strings.Index(seg, "_via_"); v > 0 && (privateNames[seg[:v]] || seg[:v] == "homebrew") {
			return true
		}
	}
	return false
}

// filterPrivate: does a filter name one (namesPrivate) outside a quoted value? One PocketBase can't read counts too.
func filterPrivate(f string) bool {
	s := fexpr.NewScanner([]byte(f))
	for {
		t, err := s.Scan()
		if err != nil {
			return true
		}
		if t.Type == fexpr.TokenEOF {
			return false
		}
		if tokenPrivate(t) {
			return true
		}
	}
}

func tokenPrivate(t fexpr.Token) bool {
	switch t.Type {
	case fexpr.TokenIdentifier:
		return namesPrivate(t.Literal)
	case fexpr.TokenGroup:
		return filterPrivate(t.Literal)
	case fexpr.TokenFunction:
		args, _ := t.Meta.([]fexpr.Token)
		for _, a := range args {
			if tokenPrivate(a) {
				return true
			}
		}
	}
	return false
}

func sortPrivate(v string) bool {
	for _, f := range strings.Split(v, ",") {
		if namesPrivate(strings.TrimLeft(strings.TrimSpace(f), "+-")) {
			return true
		}
	}
	return false
}

// queryPrivate: a request's query (a list request's, or a live subscription's options.query)
func queryPrivate(get func(string) []string) bool {
	for _, f := range get("filter") {
		if filterPrivate(f) {
			return true
		}
	}
	for _, v := range get("sort") {
		if sortPrivate(v) {
			return true
		}
	}
	return false
}

const searchRefused = "That search isn’t available."

// guardListQuery: OnRecordsListRequest, every collection
func guardListQuery(e *core.RecordsListRequestEvent) error {
	if !e.HasSuperuserAuth() && queryPrivate(func(k string) []string { return e.Request.URL.Query()[k] }) {
		return e.BadRequestError(searchRefused, nil)
	}
	return e.Next()
}

// guardSubQuery: OnRealtimeSubscribeRequest; a topic's "?options=" is read as PocketBase reads it (url.Parse, as
// spectatorTopicOK). Options that can't be read are refused too.
func guardSubQuery(e *core.RealtimeSubscribeRequestEvent) error {
	if e.HasSuperuserAuth() {
		return e.Next()
	}
	for _, t := range e.Subscriptions {
		if subPrivate(t) {
			return e.BadRequestError(searchRefused, nil)
		}
	}
	return e.Next()
}

func subPrivate(t string) bool {
	if !strings.Contains(t, "?") {
		return false
	}
	u, err := url.Parse(t)
	if err != nil {
		return true
	}
	raw := u.Query().Get("options")
	if raw == "" {
		return false
	}
	var o struct {
		Query map[string]any `json:"query"`
	}
	if json.Unmarshal([]byte(raw), &o) != nil {
		return true
	}
	return queryPrivate(func(k string) []string {
		switch v := o.Query[k].(type) {
		case nil:
			return nil
		case string:
			return []string{v}
		}
		return []string{"state"} // (not a string: refused)
	})
}
