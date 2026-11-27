// Tests for server/rules_text.go (#32): what a shared sheet's viewer gets of its rules text. Uses the real
// pb_hooks/srd_names.json, so a rebuilt name list that loses an SRD name (or gains a paid one) fails here.
// Fields covered (each compact() text field, src/engine/01-model.js): classes[].features[].text and .opts[].t,
// classes[].next[].t, actions[].text, spells[].text, inventory[].desc and .text, maneuvers[].text,
// race.traits[].text, background.ftext, feats[].text and .opts[].t, creatures[].traits/actions/bonus/reactions.
// Run: cd server && go test -run Rules
package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

const note = "Rules text shows only to the sheet’s owner."

func loadTestSRD(t *testing.T) {
	t.Helper()
	b, err := os.ReadFile("pb_hooks/srd_names.json")
	if err != nil {
		t.Fatal(err)
	}
	n, err := parseSRDNames(b)
	if err != nil {
		t.Fatal(err)
	}
	old := srd
	srd = n
	t.Cleanup(func() { srd = old })
}

// an invented sheet with one SRD and one paid entry of every kind
const sheet = `{"id":900000001,"name":"Testa","big":12345678901234567890,
 "classes":[
  {"name":"Fighter","ed":2024,"level":5,"sub":"Battle Master","features":[
    {"name":"Second Wind","text":"SRD-SECOND-WIND"},
    {"name":"Combat Superiority","text":"PAID-COMBAT-SUPERIORITY","opts":[{"n":"Precision Attack","t":"PAID-OPT"}]},
    {"name":"Fighting Style","text":"SRD-STYLE","opts":[{"n":"Defense","t":"SRD-OPT"}]}],
   "next":[{"n":"Indomitable","l":9,"t":"SRD-NEXT"},{"n":"Know Your Enemy","l":7,"s":1,"t":"PAID-NEXT"}]},
  {"name":"Wizard","ed":2014,"level":2,"sub":"School of Evocation","features":[
    {"name":"Sculpt Spells","text":"SRD-SCULPT"},{"name":"Arcane Recovery","text":"SRD-RECOVERY"}],
   "next":[{"n":"Potent Cantrip","l":6,"s":1,"t":"SRD-SUBNEXT"}]},
  {"name":"Rogue","ed":2024,"level":3,"sub":"Arcane Trickster","features":[
    {"name":"Spellcasting","text":"PAID-AT-SPELLCASTING"},{"name":"Sneak Attack","text":"SRD-SNEAK"}]}],
 "actions":[{"name":"Second Wind","text":"SRD-ACTION"},{"name":"Hidden Step","text":"PAID-ACTION"}],
 "customActions":[{"name":"My trick","text":"OWN-ACTION"}],
 "spells":[{"name":"Fireball","text":"SRD-FIREBALL"},{"name":"Booming Blade","text":"PAID-BOOMING"},{"name":"Toll the Dead","text":""}],
 "inventory":[{"name":"Potion of Healing","desc":"SRD-POTION","text":""},{"name":"Harkon's Bite","desc":"PAID-HARKON","text":"PAID-HARKON-SHORT"},
  {"name":"Mystery Bauble","desc":"","text":"PAID-SHORT-ONLY"},{"name":"Grandpa's pipe","custom":true,"desc":"OWN-ITEM"}],
 "maneuvers":[{"name":"Trip Attack","text":"PAID-MANEUVER"}],
 "race":{"name":"Dwarf","traits":[{"name":"Darkvision","text":"SRD-DARKVISION"},{"name":"Gift of the Svirfneblin","text":"PAID-TRAIT"}]},
 "background":{"name":"Haunted One","feat":"Heart of Darkness","ftext":"PAID-BACKGROUND"},
 "feats":[{"name":"Alert","text":"SRD-ALERT"},{"name":"Sharpshooter","text":"PAID-SHARPSHOOTER","opts":[{"n":"Dexterity","t":"PAID-FEAT-OPT"}]}],
 "creatures":[{"name":"Fang","kind":"Wolf","traits":"SRD-WOLF","actions":"SRD-BITE"},{"name":"Steel Defender","kind":"","traits":"PAID-DEFENDER","actions":"PAID-DEFENDER-ACT","bonus":"","reactions":"PAID-DEFLECT"}]}`

func TestRulesTextViewer(t *testing.T) {
	loadTestSRD(t)
	out, keep := rulesForViewer([]byte(sheet), note)
	if keep || out == nil {
		t.Fatal("a sheet with paid text came back unchanged")
	}
	s := string(out)
	for _, w := range strings.Fields("SRD-SECOND-WIND SRD-STYLE SRD-OPT SRD-NEXT SRD-SCULPT SRD-RECOVERY SRD-SUBNEXT SRD-SNEAK SRD-ACTION OWN-ACTION SRD-FIREBALL SRD-POTION OWN-ITEM SRD-DARKVISION SRD-ALERT SRD-WOLF SRD-BITE") {
		if !strings.Contains(s, w) {
			t.Errorf("SRD or own text %s was taken out", w)
		}
	}
	for _, w := range strings.Fields("PAID-") {
		if strings.Contains(s, w) {
			t.Errorf("paid text reached the viewer: %s", s)
		}
	}
	var d map[string]any
	if err := json.Unmarshal(out, &d); err != nil {
		t.Fatal(err)
	}
	if d["rulesHidden"] != true {
		t.Error("rulesHidden isn't set")
	}
	if !strings.Contains(s, `"big":12345678901234567890`) {
		t.Error("a big number didn't come back exactly as stored")
	}
	// the note stands where the text was; a second text of the same entry, and empty ones, stay empty
	inv := d["inventory"].([]any)
	if h := inv[1].(map[string]any); h["desc"] != note || h["text"] != "" {
		t.Errorf("Harkon's Bite: %v", h)
	}
	if h := inv[2].(map[string]any); h["text"] != note {
		t.Errorf("an item with only a short text: %v", h)
	}
	if sp := d["spells"].([]any)[2].(map[string]any); sp["text"] != "" {
		t.Errorf("an empty spell text got the note: %v", sp)
	}
	if c := d["creatures"].([]any)[1].(map[string]any); c["traits"] != note || c["reactions"] != "" {
		t.Errorf("a paid companion: %v", c)
	}
	if !strings.Contains(s, `"name":"Booming Blade","text":"`+note+`"`) {
		t.Error("the paid spell doesn't carry the note")
	}
}

// An all-SRD sheet goes out exactly as stored (no re-encoding).
func TestRulesTextAllSRD(t *testing.T) {
	loadTestSRD(t)
	raw := `{"spells":[{"name":"Fireball","text":"x"}],"inventory":[{"name":"Rope, Hempen (50 feet)","desc":"y"}]}`
	if out, keep := rulesForViewer([]byte(raw), note); !keep || out != nil {
		t.Errorf("an SRD-only sheet was changed: %s", out)
	}
}

// Without the name list nothing counts as SRD; odd data never goes out as stored.
func TestRulesTextFailsClosed(t *testing.T) {
	old := srd
	srd = &srdNames{}
	t.Cleanup(func() { srd = old })
	out, _ := rulesForViewer([]byte(sheet), note)
	for _, w := range []string{"SRD-FIREBALL", "SRD-SECOND-WIND", "SRD-POTION", "SRD-WOLF"} {
		if strings.Contains(string(out), w) {
			t.Errorf("without srd_names.json, %s still reached the viewer", w)
		}
	}
	if !strings.Contains(string(out), "OWN-ITEM") || !strings.Contains(string(out), "OWN-ACTION") {
		t.Error("the player's own texts went too")
	}
	for _, bad := range []string{`{"spells":[`, `[1,2]`, `"text"`} {
		if out, keep := rulesForViewer([]byte(bad), note); keep || string(out) != "{}" {
			t.Errorf("odd data %q: got %q keep=%v", bad, out, keep)
		}
	}
	for _, empty := range []string{"", "null", "{}"} {
		if _, keep := rulesForViewer([]byte(empty), note); !keep {
			t.Errorf("an empty sheet %q was changed", empty)
		}
	}
}

func TestRulesTextNames(t *testing.T) {
	for in, want := range map[string]string{"Action Surge (2 uses)": "action surge", "  Harkon’s   Bite ": "harkon's bite", "Potion of Healing (Greater)": "potion of healing"} {
		if got := normName(in); got != want {
			t.Errorf("normName(%q) = %q, want %q", in, got, want)
		}
	}
}

// The independent review's cases: a paid species' traits and race actions, a paid feat's SRD-sounding option, a paid
// subclass's spell list filed as a class feature, a paid spell's extra-beam details.
func TestRulesTextReviewCases(t *testing.T) {
	loadTestSRD(t)
	raw := `{"race":{"name":"Astral Elf","traits":[{"name":"Fey Ancestry","text":"PAID-FEY"},{"name":"Darkvision","text":"PAID-DARK"}]},
	 "actions":[{"src":"race","name":"Breath Weapon","text":"PAID-BREATH"},{"src":"class","name":"Second Wind","text":"SRD-WIND"}],
	 "feats":[{"name":"Elemental Adept","text":"PAID-ADEPT","opts":[{"n":"Fire","t":"PAID-FIRE"}]}],
	 "classes":[{"name":"Cleric","ed":2014,"level":1,"sub":"Tempest Domain","features":[{"name":"Domain Spells","text":"PAID-TEMPEST-LIST"},{"name":"Spellcasting","text":"SRD-CASTING"}]},
	  {"name":"Paladin","ed":2014,"level":3,"sub":"Oath of Devotion","features":[{"name":"Oath Spells","text":"SRD-DEVOTION-LIST"}]}],
	 "spells":[{"name":"Booming Blade","text":"PAID-BB","extra":[[5,2,"PAID-BEAMS"]]},{"name":"Scorching Ray","text":"SRD-RAY","extra":[[3,1,"SRD-RAYS"]]}]}`
	out, keep := rulesForViewer([]byte(raw), note)
	if keep {
		t.Fatal("unchanged")
	}
	s := string(out)
	if strings.Contains(s, "PAID-") {
		t.Errorf("paid text reached the viewer: %s", s)
	}
	for _, w := range []string{"SRD-WIND", "SRD-CASTING", "SRD-DEVOTION-LIST", "SRD-RAY", "SRD-RAYS"} {
		if !strings.Contains(s, w) {
			t.Errorf("SRD text %s was taken out: %s", w, s)
		}
	}
	// the same traits on an SRD species stay
	if out, keep := rulesForViewer([]byte(`{"race":{"name":"High Elf","traits":[{"name":"Fey Ancestry","text":"SRD-FEY"}]}}`), note); !keep {
		t.Errorf("an SRD species' trait was changed: %s", out)
	}
}
