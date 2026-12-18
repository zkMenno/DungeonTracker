// Owner-only rules text on shared sheets (#32; Menno's decisions of 17 Nov 2026 on the issue; claude/ddb-terms.md).
// A stored sheet (characters.data, made by src/engine/01-model.js compact from D&D Beyond's JSON) carries rules text
// from the books its owner bought: features, spells, items, species traits, feats, background features, companions.
// To the owner that is their own copy; to anyone else who opens a shared or public sheet it is closer to reposting,
// which the Fan Content Policy leaves out. So whenever a character record goes to someone who isn't its owner (the
// party, the DM, a public link, a live update, a copy made with ?copy=1), the server replaces each text that isn't SRD
// with "Rules text shows only to the sheet's owner." (src/text/server.json, server.ddb.rulesOwnerOnly). Names and
// numbers stay, so the sheet still reads and the dice still roll. SRD 5.1/5.2 text (CC-BY-4.0) stays, as does text
// the player wrote (custom items and custom actions). The owner and the superuser get the record as stored, and so
// does anyone in the sheet's D&D Beyond campaign: a verified character of their own in it, or its proven DM (Menno,
// 27 Nov: where the DM shares books through D&D Beyond's content sharing, the party reads them there anyway; we
// can't see whether sharing is on, so campaign membership is taken as enough; campaignPeer below), and that table's
// seated co-DM (#471, Menno 28 Nov).
//
// What counts as SRD: the name list in pb_hooks/srd_names.json (tools/srd-names.js), read once at start. Without
// it (a missing or broken file) nothing counts as SRD: every rules text is replaced, never shown. The stored sheet
// keeps no source book, so the check is by name: class features per class and rules edition (DATA.classes[].ed),
// subclass features only under the SRD's own subclass, species traits only on an SRD species, spells,
// items, feats and backgrounds by name 🟡. Not stripped (short, mechanical): an advantage's condition (mods[].rs).
//
// Runs from enrichCharacter (server/record_hooks.go), so every way PocketBase hands a record out goes through it:
// a view, a list, a live update and an expand. A record whose data is hidden already (a list of several,
// pb_hooks/ddb.pb.js; an expand of someone else's) is left alone. A new text field in compact() must be added to
// stripRules below, or it reaches viewers as it is: rulestext_test.go lists the fields this covers.
package main

import (
	"bytes"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

// srdNames: srd_names.json as sets of normalised names (normName).
type srdNames struct {
	spells, species, items, feats, traits, backgrounds, monsters, options, any map[string]bool
	classes                                                                    map[string]map[string]map[string]bool            // edition → class → features
	subclasses                                                                 map[string]map[string]map[string]map[string]bool // edition → class → subclass → features
}

// srd: loaded at start (loadSRDNames); the empty list until then, so nothing counts as SRD.
var srd = &srdNames{}

var trailingParens = regexp.MustCompile(`(\s*\([^()]*\))+$`)
var spaces = regexp.MustCompile(`\s+`)
var curlyQuoteReplacer = strings.NewReplacer("‘", "'", "’", "'")

// normName: the same rule as norm in tools/srd-names.js: lower case, curly apostrophes straight, spaces squeezed, a
// trailing "(…)" left out.
func normName(s string) string {
	s = strings.ToLower(s)
	if strings.ContainsAny(s, "‘’") {
		s = curlyQuoteReplacer.Replace(s)
	}
	s = strings.TrimSpace(s)
	if strings.ContainsAny(s, "\t\n\f\r") || strings.Contains(s, "  ") {
		s = spaces.ReplaceAllString(s, " ")
	}
	if len(s) > 0 && s[len(s)-1] == ')' {
		s = strings.TrimSpace(trailingParens.ReplaceAllString(s, ""))
	}
	return s
}

func setOf(list []string) map[string]bool {
	m := make(map[string]bool, len(list))
	for _, s := range list {
		m[s] = true
	}
	return m
}

// parseSRDNames reads srd_names.json's shape.
func parseSRDNames(b []byte) (*srdNames, error) {
	var raw struct {
		Spells, Species, Items, Feats, Traits, Backgrounds, Monsters, Options []string
		Classes                                                               map[string]map[string][]string
		Subclasses                                                            map[string]map[string]map[string][]string
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, err
	}
	n := &srdNames{spells: setOf(raw.Spells), species: setOf(raw.Species), items: setOf(raw.Items), feats: setOf(raw.Feats), traits: setOf(raw.Traits),
		backgrounds: setOf(raw.Backgrounds), monsters: setOf(raw.Monsters), options: setOf(raw.Options), any: map[string]bool{},
		classes: map[string]map[string]map[string]bool{}, subclasses: map[string]map[string]map[string]map[string]bool{}}
	for _, l := range [][]string{raw.Spells, raw.Feats, raw.Traits, raw.Options} {
		for _, s := range l {
			n.any[s] = true
		}
	}
	for ed, cls := range raw.Classes {
		n.classes[ed] = map[string]map[string]bool{}
		for c, l := range cls {
			n.classes[ed][c] = setOf(l)
			for _, s := range l {
				n.any[s] = true
			}
		}
	}
	for ed, cls := range raw.Subclasses {
		n.subclasses[ed] = map[string]map[string]map[string]bool{}
		for c, subs := range cls {
			n.subclasses[ed][c] = map[string]map[string]bool{}
			for s, l := range subs {
				n.subclasses[ed][c][s] = setOf(l)
				for _, f := range l {
					n.any[f] = true
				}
			}
		}
	}
	return n, nil
}

// loadSRDNames fills srd from <hooksDir>/srd_names.json. On any error srd stays empty (every text replaced).
func loadSRDNames(hooksDir string) {
	b, err := os.ReadFile(filepath.Join(hooksDir, "srd_names.json"))
	if err == nil {
		var n *srdNames
		if n, err = parseSRDNames(b); err == nil {
			srd = n
			return
		}
	}
	log.Printf("srd_names.json: %v (no rules text counts as SRD on shared sheets)", err)
}

// field helpers on decoded JSON (json.Number kept for numbers)
func strOf(m map[string]any, k string) string { s, _ := m[k].(string); return s }
func objs(v any) []map[string]any {
	a, _ := v.([]any)
	out := make([]map[string]any, 0, len(a))
	for _, x := range a {
		if m, ok := x.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

// stripRules replaces the non-SRD rules texts of one stored sheet (DATA, decoded) for a viewer, in place. Reports
// whether it changed anything.
func (n *srdNames) stripRules(d map[string]any, note string) bool {
	changed := false
	// put the note where a text was (an empty text stays empty), or clear a second text of the same entry
	hide := func(m map[string]any, k string) {
		if s, ok := m[k].(string); ok && s != "" {
			m[k] = note
			changed = true
		}
	}
	clear := func(m map[string]any, k string) {
		if s, ok := m[k].(string); ok && s != "" {
			m[k] = ""
			changed = true
		}
	}
	// a feature's or feat's picked options [{n, t}]: an option's text stays only when the feature or feat is SRD and
	// so is the option's name (a paid Elemental Adept's "Fire" stays hidden: independent review)
	opts := func(m map[string]any, parentSRD bool) {
		for _, o := range objs(m["opts"]) {
			if nn := normName(strOf(o, "n")); !parentSRD || (!n.options[nn] && !n.any[nn]) {
				clear(o, "t")
			}
		}
	}
	// a species' traits and actions: only on an SRD species (race.name is D&D Beyond's full name, "Hill Dwarf")
	speciesSRD := false
	if race, ok := d["race"].(map[string]any); ok {
		speciesSRD = n.species[normName(strOf(race, "name"))]
	}
	for _, k := range objs(d["classes"]) {
		cls, sub := strOf(k, "name"), strOf(k, "sub")
		eds := []string{"2014", "2024"}
		if ed, ok := k["ed"].(json.Number); ok && (ed.String() == "2014" || ed.String() == "2024") {
			eds = []string{ed.String()}
		}
		// is this a feature of the class, or of its subclass when that's the SRD's own?
		isSRD := func(name string, subOnly bool) bool {
			nn := normName(name)
			for _, ed := range eds {
				if !subOnly && n.classes[ed][cls][nn] {
					return true
				}
				if f, ok := n.subclasses[ed][cls][sub]; ok && sub != "" && f[nn] {
					return true
				}
			}
			return false
		}
		for _, f := range objs(k["features"]) {
			srdF := isSRD(strOf(f, "name"), false)
			if !srdF {
				hide(f, "text")
			}
			opts(f, srdF)
		}
		// the Grow tab's next levels {n, l, s, t}: s = 1 for a subclass feature
		for _, f := range objs(k["next"]) {
			if !isSRD(strOf(f, "n"), f["s"] != nil) {
				clear(f, "t")
			}
		}
	}
	for _, a := range objs(d["actions"]) {
		if !n.any[normName(strOf(a, "name"))] || (strOf(a, "src") == "race" && !speciesSRD) {
			hide(a, "text")
		}
	}
	for _, s := range objs(d["spells"]) {
		if !n.spells[normName(strOf(s, "name"))] {
			hide(s, "text")
			// extra beams and darts: [level, count, details], the details a short text of the spell's
			if ex, ok := s["extra"].([]any); ok {
				for _, e := range ex {
					if row, ok := e.([]any); ok && len(row) > 2 {
						if t, ok := row[2].(string); ok && t != "" {
							row[2] = ""
							changed = true
						}
					}
				}
			}
		}
	}
	for _, i := range objs(d["inventory"]) {
		if i["custom"] == true || n.items[normName(strOf(i, "name"))] {
			continue // the player's own item, or an SRD one
		}
		if strOf(i, "desc") != "" {
			hide(i, "desc")
			clear(i, "text")
		} else {
			hide(i, "text")
		}
	}
	for _, m := range objs(d["maneuvers"]) {
		if !n.any[normName(strOf(m, "name"))] {
			hide(m, "text")
		}
	}
	if race, ok := d["race"].(map[string]any); ok {
		for _, t := range objs(race["traits"]) {
			if nn := normName(strOf(t, "name")); !speciesSRD || (!n.traits[nn] && !n.any[nn]) {
				hide(t, "text")
			}
		}
	}
	if bg, ok := d["background"].(map[string]any); ok && !n.backgrounds[normName(strOf(bg, "name"))] {
		hide(bg, "ftext")
	}
	for _, f := range objs(d["feats"]) {
		srdF := n.feats[normName(strOf(f, "name"))]
		if !srdF {
			hide(f, "text")
		}
		opts(f, srdF)
	}
	// companions: kind is the creature's own name when the player gave it a nickname
	for _, c := range objs(d["creatures"]) {
		kind := strOf(c, "kind")
		if kind == "" {
			kind = strOf(c, "name")
		}
		if !n.monsters[normName(kind)] {
			hide(c, "traits")
			for _, k := range []string{"actions", "bonus", "reactions"} {
				clear(c, k)
			}
		}
	}
	if changed {
		d["rulesHidden"] = true
	}
	return changed
}

// rulesForViewer: the stored sheet (raw JSON) as a viewer gets it. keep = true: send it as it is (no rules text in
// it, or an empty sheet). Anything that can't be read or written back as a sheet goes out as {} (never as stored).
func rulesForViewer(raw []byte, note string) (out []byte, keep bool) {
	t := bytes.TrimSpace(raw)
	if len(t) == 0 || string(t) == "null" || string(t) == "{}" {
		return nil, true
	}
	dec := json.NewDecoder(bytes.NewReader(t))
	dec.UseNumber() // ids and numbers come back exactly as stored
	var d map[string]any
	if err := dec.Decode(&d); err != nil || d == nil {
		return []byte("{}"), false
	}
	if !srd.stripRules(d, note) {
		return nil, true
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(d); err != nil {
		return []byte("{}"), false
	}
	return bytes.TrimRight(buf.Bytes(), "\n"), false
}

// campaignPeer: may this signed-in account (me) see the full rules text of this sheet because they share its D&D
// Beyond campaign (Menno, 27 Nov 2026, #32 option 2: a DM who shares paid books through D&D Beyond's campaign content
// sharing shares them with the whole party there too)? Yes when the sheet is verified and has a campaign, and either
// me owns a verified character in that same campaign (D&D Beyond's campaign id, as the party rule reads it) or me is
// the proven DM of that campaign's table (a tables row of kind "campaign": its dm is only set by the D&D Beyond DM
// claim, as the DM read rule in pb_migrations/1763700000_dm_read.js), or that table's co-DM while seated at it and the
// table has a DM (#471). An unverified character proves nothing: anyone
// can add a public D&D Beyond sheet. Any database error counts as no.
func campaignPeer(app core.App, me string, r *core.Record) bool {
	camp := r.GetString("campaign")
	if me == "" || camp == "" || !r.GetBool("verified") {
		return false
	}
	var one string // (Select("1") would be quoted as a column name by dbx)
	if app.DB().Select("id").From("characters").AndWhere(dbx.HashExp{"owner": me, "verified": true, "campaign": camp}).Limit(1).Row(&one) == nil {
		return true
	}
	if app.DB().Select("id").From("tables").AndWhere(dbx.HashExp{"kind": "campaign", "campaign": camp, "dm": me}).Limit(1).Row(&one) == nil {
		return true
	}
	// The co-DM of that campaign's table (#471, Menno 28 Nov: "like the DM"): named by its DM, seated at it, and only
	// while the table has a DM (dmLike, board_maps.go, as every other co-DM check). Removing the role or leaving the
	// table takes the text away again.
	ts, err := app.FindRecordsByFilter("tables", "kind = 'campaign' && campaign = {:c} && codm = {:me}", "", 5, 0, dbx.Params{"c": camp, "me": me})
	if err != nil {
		return false
	}
	for _, t := range ts {
		if dmLike(app, t, me) {
			return true
		}
	}
	return false
}

// stripRulesFor: enrichCharacter's part for a record going to someone (me, "" when signed out) who isn't its owner.
// Left alone when its data is hidden from this answer anyway, or when me shares the sheet's campaign (campaignPeer).
func stripRulesFor(app core.App, me string, r *core.Record) {
	if _, shown := r.PublicExport()["data"]; !shown {
		return
	}
	if campaignPeer(app, me, r) {
		return
	}
	raw, ok := r.GetRaw("data").(types.JSONRaw)
	if !ok { // not stored as JSON (never seen): nothing of it goes out
		r.Set("data", types.JSONRaw("{}"))
		return
	}
	if out, keep := rulesForViewer(raw, serverTexts["rulesOwnerOnly"]); !keep {
		r.Set("data", types.JSONRaw(out))
	}
}
