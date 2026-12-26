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
// A gift the player removed (×, or used up) leaves an entry without its name ({gone: time}), and none after 30 days,
// while its uses keys stay in the tracker until the next sync. The app can't take them out: two phones merge key by key,
// and a removed key needs its time, under that name. So the names come from the character's accepted gifts (dm_gifts),
// and one that is no live entry is taken out like a private one (25 Dec 2026). A name D&D Beyond's inventory lists is on
// the sheet already: its uses stay, so the party sees the right count.
// The player's own settings (S.pref: orders, pins, favourites; engine §3) go out to nobody but the owner and a
// superuser: a shared sheet never reads them. blankPref empties them for every other reader, gift or no gift.
// Fast path: the tracker of a character without a DM's gift is never parsed (almost all of them; play_dm_strip_test.go);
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

// enrichPlay: OnRecordEnrich("play"), bound in record_hooks.go. app: the app itself, not e.App, for the gifts: when a
// character is deleted, its gifts go before its tracker in the same transaction, and the tracker's live "deleted"
// message is made inside it.
func enrichPlay(app core.App, e *core.RecordEnrichEvent) error {
	info := e.RequestInfo
	if info != nil && info.HasSuperuserAuth() {
		return e.Next()
	}
	raw, ok := e.Record.GetRaw("state").(types.JSONRaw)
	if !ok {
		return e.Next()
	}
	bare := blankPref(raw)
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
	char := e.Record.GetString("character")
	gifts, err := giftNames(app, char)
	if err != nil {
		return err // (not sent rather than sent with a name in it)
	}
	if out, changed := stripDmGifts(raw, gifts, may, func() []string { return ddbNames(app, char) }); changed {
		e.Record.Set("state", types.JSONRaw(out))
	}
	return e.Next()
}

// dmGift: what a character's accepted gift was called and the table it came from (dm_gifts.item, the copy the sheet adds)
type dmGift struct {
	ID   string `db:"id"`
	Name string `db:"name"`
	Tbl  string `db:"tbl"`
}

func giftNames(app core.App, char string) (out []dmGift, err error) {
	err = app.DB().NewQuery("SELECT id, COALESCE(json_extract(item, '$.name'), '') name, COALESCE(json_extract(item, '$.tbl'), '') tbl" +
		" FROM dm_gifts WHERE [[to]] = {:c} AND state = 'accepted'").Bind(dbx.Params{"c": char}).All(&out)
	return out, err
}

// ddbNames: the item names in D&D Beyond's inventory on the stored sheet; none when it can't be read (then a doubtful
// key goes)
func ddbNames(app core.App, char string) (out []string) {
	if app.DB().NewQuery("SELECT COALESCE(json_extract(i.value, '$.name'), '') FROM characters c, json_each(c.data, '$.inventory') i"+
		" WHERE c.id = {:c}").Bind(dbx.Params{"c": char}).Column(&out) != nil {
		return nil
	}
	return out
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
// ("İ" in lower case is an i and a separate dot in JavaScript, one plain i in Go)
func playSlug(s string) string {
	s = strings.NewReplacer("’", "", "'", "").Replace(strings.ToLower(strings.ReplaceAll(s, "İ", "i̇")))
	return strings.Trim(slugCut.ReplaceAllString(s, "-"), "-")
}

// the short names S.spent counts older kit under (engine §11 USE_ALIAS; the test holds the two equal)
var useAlias = map[string]string{"Oil (flask)": "Oil", "Ball Bearings (bag of 1,000)": "Ball Bearings", "Rations (1 day)": "Rations",
	"Lantern, Hooded": "Hooded Lantern", "Rope, Hempen (50 feet)": "Rope", "Rope, Silk (50 feet)": "Rope", "Clothes, Traveler's": "Traveler's Clothes"}

func useKey(n string) string {
	if a, ok := useAlias[n]; ok {
		return a
	}
	return n
}

// stripDmGifts(state, gifts, may, onSheet) → the state without the private DM gifts that may(tbl) doesn't open, and
// whether anything went. gifts: the character's accepted ones; one without a live entry was removed, and what is left
// of it goes too. onSheet: the names in D&D Beyond's inventory, asked only when a uses key may go. may is asked only
// when there is such a gift. A state that isn't a JSON object is left as it is.
func stripDmGifts(raw []byte, gifts []dmGift, may func(tbl string) bool, onSheet func() []string) ([]byte, bool) {
	if len(gifts) == 0 && !bytes.Contains(raw, dmKey) {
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
	for _, g := range gifts {
		if id := "add-g" + g.ID; asMap(addm[id])["inv"] == nil && g.Name != "" && !may(g.Tbl) {
			hide[id] = map[string]any{"name": g.Name}
		}
	}
	if len(hide) == 0 {
		return raw, false
	}
	at, by := asMap(s["at"]), asMap(s["by"])
	went := false
	drop := func(m map[string]any, k, field string) {
		for _, x := range []struct {
			m map[string]any
			k string
		}{{m, k}, {at, field}, {by, field}} {
			if _, ok := x.m[x.k]; ok {
				delete(x.m, x.k)
				went = true
			}
		}
	}
	gear, spent, ifx, base := asMap(s["gear"]), asMap(s["spent"]), asMap(s["ifx"]), asMap(s["base"])
	baseSpent, baseGear := asMap(base["spent"]), asMap(base["gear"])
	// what the items that stay use: a shared charges key or count stays with them (D&D Beyond's names are read at the
	// first key that would go)
	keepName, keepSlug := map[string]bool{}, map[string]bool{}
	keep := func(n string) { keepName[n], keepName[useKey(n)], keepSlug[playSlug(n)] = true, true, true }
	for id, v := range addm {
		if hide[id] != nil {
			continue
		}
		if n, ok := asMap(asMap(v)["inv"])["name"].(string); ok {
			keep(n)
		}
	}
	asked := false
	goes := func(kept map[string]bool, k string) bool {
		if !kept[k] && !asked {
			asked = true
			for _, n := range onSheet() {
				keep(n)
			}
		}
		return !kept[k]
	}
	has := func(k, field string, ms ...map[string]any) bool {
		for _, m := range ms {
			if _, ok := m[k]; ok {
				return true
			}
		}
		_, a := at[field]
		_, b := by[field]
		return a || b
	}
	for id, inv := range hide {
		if asMap(addm[id])["inv"] != nil { // (what a removed one leaves here has no name in it)
			drop(addm, id, "addm."+id)
		}
		if def, ok := inv["defId"].(json.Number); ok {
			drop(ifx, def.String(), "ifx."+def.String())
		}
		for k := range gear {
			if strings.HasPrefix(k, id+":") {
				drop(gear, k, "gear."+k)
			}
		}
		// the change list's snapshot ("Clear list", engine §10 snapshotBase) holds the same, its gear keys too
		for k := range baseGear {
			if strings.HasPrefix(k, id+":") {
				drop(baseGear, k, "gear."+k)
			}
		}
		n, _ := inv["name"].(string)
		if n == "" {
			continue
		}
		if sl := playSlug(n); has("i_"+sl, "i_"+sl, s, base) && goes(keepSlug, sl) {
			drop(s, "i_"+sl, "i_"+sl)
			drop(base, "i_"+sl, "i_"+sl)
		}
		for _, k := range []string{n, useKey(n)} {
			if has(k, "spent."+k, spent, baseSpent) && goes(keepName, k) {
				drop(spent, k, "spent."+k)
				drop(baseSpent, k, "spent."+k)
			}
		}
	}
	if list, ok := s["added"].([]any); ok {
		out := list[:0:0]
		for _, row := range list {
			if id, _ := asMap(asMap(row)["inv"])["id"].(string); hide[id] == nil {
				out = append(out, row)
			}
		}
		if len(out) < len(list) {
			s["added"], went = out, true
		}
	}
	if !went {
		return raw, false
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
