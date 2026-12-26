// Tests for play_dm_strip.go (#766 slice B): a private DM gift leaves a tracker whole (its entry, mirror row, effects,
// gear, uses, times and makers) for anyone the table doesn't open, "Show to party" keeps it, and a tracker without a
// gift is never parsed (the fast path every play read takes). The search guard: the spellings that name the tracker,
// the gifts or the library are refused, and every filter and sort the app itself sends passes (the list below is
// copied from web/ and src/engine/; a new one that names state would be refused, the spec's known risk). A gift the player
// removed: its name is in no key that is left, unless an item that stays shows, or D&D Beyond lists, the same name.
package main

import (
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/pocketbase/pocketbase/tools/types"
)

func noSheet() []string { return nil }

const giftState = `{"stamp":1,"hp":12,"addm":{` +
	`"add-gaaaaaaaaaaaaaaa":{"inv":{"id":"add-gaaaaaaaaaaaaaaa","name":"Flame Tongue Shortsword","dm":true,"tbl":"tttttttttttttt1","pic":"hbbbbbbbbbbbbbbb","defId":77,"uses":{"max":3,"used":1}},"had":0,"at":1734000000000,"t":1734000000001},` +
	`"add-gccccccccccccccc":{"inv":{"id":"add-gccccccccccccccc","name":"Shown Ring","dm":true,"party":true,"tbl":"tttttttttttttt1"},"had":0,"at":1734000000002},` +
	`"add-xyz":{"inv":{"id":"add-xyz","name":"Rope & Hook"},"had":0,"at":1734000000003}},` +
	`"added":[{"inv":{"id":"add-gaaaaaaaaaaaaaaa","name":"Flame Tongue Shortsword"}},{"inv":{"id":"add-gccccccccccccccc","name":"Shown Ring"}},{"inv":{"id":"add-xyz","name":"Rope & Hook"}}],` +
	`"ifx":{"77":{"on":1},"12":{"on":1}},"gear":{"add-gaaaaaaaaaaaaaaa:eq":true,"5:q":2},"spent":{"Flame Tongue Shortsword":1,"Arrows":3},` +
	`"i_flame-tongue-shortsword":1,"base":{"gear":{"add-gaaaaaaaaaaaaaaa:eq":true},"i_flame-tongue-shortsword":1,"spent":{"Flame Tongue Shortsword":1}},` +
	`"at":{"addm.add-gaaaaaaaaaaaaaaa":1734000000001,"ifx.77":5,"i_flame-tongue-shortsword":6,"spent.Flame Tongue Shortsword":7,"gear.add-gaaaaaaaaaaaaaaa:eq":8,"hp":9},` +
	`"by":{"ifx.77":"d1","i_flame-tongue-shortsword":"d1","spent.Flame Tongue Shortsword":"d1","hp":"d1"}}`

func TestStripDmGiftsFastPath(t *testing.T) {
	raw := []byte(`{"hp":3,"addm":{"add-x":{"inv":{"name":"Rope","from":"Corwin"}}}}`)
	asked := false
	out, changed := stripDmGifts(raw, nil, func(string) bool { asked = true; return false }, noSheet)
	if changed || asked || &out[0] != &raw[0] {
		t.Fatalf("a tracker without a DM gift must come back as it is, unparsed (changed %v, asked %v)", changed, asked)
	}
}

func TestStripDmGifts(t *testing.T) {
	out, changed := stripDmGifts([]byte(giftState), nil, func(tbl string) bool { return false }, noSheet)
	if !changed {
		t.Fatal("a private gift was not stripped")
	}
	s := string(out)
	for _, gone := range []string{"Flame Tongue", "add-gaaaaaaaaaaaaaaa", "hbbbbbbbbbbbbbbb", `"77"`, "ifx.77", "i_flame"} {
		if strings.Contains(s, gone) {
			t.Errorf("%q is still in the stripped tracker: %s", gone, s)
		}
	}
	for _, kept := range []string{"Shown Ring", "Rope & Hook", `"12":{"on":1}`, `"5:q":2`, `"Arrows":3`, `"hp":9`, `"hp":12`, `1734000000003`} {
		if !strings.Contains(s, kept) {
			t.Errorf("%q went from the stripped tracker: %s", kept, s)
		}
	}
	var v map[string]any
	if json.Unmarshal(out, &v) != nil || len(v["added"].([]any)) != 2 {
		t.Errorf("the mirror should keep the two other rows: %s", s)
	}
	if _, changed := stripDmGifts([]byte(giftState), nil, func(tbl string) bool { return tbl == "tttttttttttttt1" }, noSheet); changed {
		t.Error("the table's DM side should get the tracker whole")
	}
}

func TestStripKeepsSharedUses(t *testing.T) {
	// a book item of the same name that stays: its count and charges are its own too, so they stay
	st := `{"addm":{"add-gaaaaaaaaaaaaaaa":{"inv":{"name":"Potion of Healing","dm":true,"tbl":"x"}},"add-b":{"inv":{"name":"Potion of Healing"}}},"spent":{"Potion of Healing":1},"i_potion-of-healing":1}`
	out, _ := stripDmGifts([]byte(st), nil, func(string) bool { return false }, noSheet)
	if !strings.Contains(string(out), `"spent":{"Potion of Healing":1}`) || !strings.Contains(string(out), `"i_potion-of-healing":1`) || strings.Contains(string(out), "add-gaaaa") {
		t.Errorf("shared keys should stay, the entry go: %s", out)
	}
}

// a tracker after × on a used gift: the entry holds only its time, the uses keys are still there
const removedState = `{"hp":12,"addm":{"add-gaaaaaaaaaaaaaaa":{"gone":1734000000009},"add-xyz":{"inv":{"id":"add-xyz","name":"Rope & Hook"}}},"added":[{"inv":{"id":"add-xyz","name":"Rope & Hook"}}],` +
	`"spent":{"Flame Tongue":1,"Arrows":3},"i_flame-tongue":2,"base":{"hp":9,"i_flame-tongue":1,"spent":{"Flame Tongue":1,"Arrows":1}},` +
	`"at":{"addm.add-gaaaaaaaaaaaaaaa":9,"i_flame-tongue":6,"spent.Flame Tongue":7,"spent.Arrows":5},"by":{"i_flame-tongue":"d1","spent.Flame Tongue":"d1","hp":"d1"}}`

func TestStripRemovedGift(t *testing.T) {
	no := func(string) bool { return false }
	flame := []dmGift{{"aaaaaaaaaaaaaaa", "Flame Tongue", "tttttttttttttt1"}}
	leak := regexp.MustCompile(`(?i)flame.tongue`)
	for what, st := range map[string]string{"removed": removedState, "its marker over 30 days old and gone": strings.Replace(removedState, `"add-gaaaaaaaaaaaaaaa":{"gone":1734000000009},`, "", 1)} {
		out, changed := stripDmGifts([]byte(st), flame, no, noSheet)
		if !changed || leak.Match(out) {
			t.Errorf("%s: its name is still there: %s", what, out)
		}
		for _, kept := range []string{`"Arrows":3`, `"Arrows":1`, `"spent.Arrows":5`, `"hp":"d1"`, "Rope & Hook"} {
			if !strings.Contains(string(out), kept) {
				t.Errorf("%s: %q went too: %s", what, kept, out)
			}
		}
	}
	same := func(what string, gifts []dmGift, may func(string) bool, onSheet func() []string) {
		if out, changed := stripDmGifts([]byte(removedState), gifts, may, onSheet); changed || string(out) != removedState {
			t.Errorf("%s: the tracker should come back as it is: %s", what, out)
		}
	}
	same("its table's DM side", flame, func(tbl string) bool { return tbl == "tttttttttttttt1" }, noSheet)
	same("D&D Beyond lists that name", flame, no, func() []string { return []string{"Flame Tongue"} })
	same("a removed gift that left no key", []dmGift{{"ddddddddddddddd", "Quiet Ring", "x"}}, no, func() []string { t.Error("the sheet was read for nothing"); return nil })
	same("no DM's gift", nil, func(string) bool { t.Error("asked"); return false }, noSheet)
	// the same name on an item that stays shows
	st := strings.Replace(removedState, "Rope & Hook", "Flame Tongue", 2)
	if out, _ := stripDmGifts([]byte(st), flame, no, noSheet); !strings.Contains(string(out), `"i_flame-tongue":2`) || !strings.Contains(string(out), `"spent":{"Arrows":3,"Flame Tongue":1}`) {
		// (nothing goes: the bytes are the tracker's own)
		if string(out) != st {
			t.Errorf("a shown item of that name keeps its uses: %s", out)
		}
	}
}

// the gifts can't be read: the tracker isn't sent, rather than sent with a name in it
func TestGiftsUnreadable(t *testing.T) {
	app, err := tests.NewTestApp() // (it has no dm_gifts)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	play := core.NewBaseCollection("play")
	play.Fields.Add(&core.TextField{Name: "character"}, &core.JSONField{Name: "state"})
	rec := core.NewRecord(play)
	rec.SetRaw("state", types.JSONRaw(removedState))
	e := &core.RecordEnrichEvent{App: app, RequestInfo: &core.RequestInfo{}}
	e.Record = rec
	if enrichPlay(app, e) == nil {
		t.Error("a tracker went out although the character's gifts couldn't be read")
	}
}

func TestStripShortNames(t *testing.T) {
	no := func(string) bool { return false }
	st := `{"addm":{},"spent":{"Oil":2,"Ball Bearings":1},"at":{"spent.Oil":4,"spent.Ball Bearings":5}}`
	out, _ := stripDmGifts([]byte(st), []dmGift{{"a", "Oil (flask)", "x"}, {"b", "Ball Bearings", "x"}}, no, func() []string { return []string{"Ball Bearings (bag of 1,000)"} })
	if strings.Contains(string(out), "Oil") || !strings.Contains(string(out), `"spent":{"Ball Bearings":1}`) || !strings.Contains(string(out), `"spent.Ball Bearings":5`) {
		t.Errorf("Oil (flask) counts as Oil and goes; the bag of ball bearings on D&D Beyond keeps its count: %s", out)
	}
	src, err := os.ReadFile("../src/engine/11-gear-and-traits.js")
	if err != nil {
		t.Fatal(err)
	}
	js := regexp.MustCompile(`(?s)const USE_ALIAS = \{(.*?)\};`).FindSubmatch(src)
	if js == nil {
		t.Fatal("USE_ALIAS isn't in the engine")
	}
	pairs := regexp.MustCompile(`(?:'([^']*)'|"([^"]*)"):(?:'([^']*)'|"([^"]*)")`).FindAllSubmatch(js[1], -1)
	for _, p := range pairs {
		if k, v := string(p[1])+string(p[2]), string(p[3])+string(p[4]); useAlias[k] != v {
			t.Errorf("the engine counts %q as %q, the server as %q", k, v, useAlias[k])
		}
	}
	if len(pairs) != len(useAlias) {
		t.Errorf("the engine has %d short names, the server %d", len(pairs), len(useAlias))
	}
}

func TestPlaySlug(t *testing.T) {
	// as the engine's slug() answers (run in node, 25 Dec)
	for n, want := range map[string]string{"İris’s Blade +1": "i-riss-blade-1", "Flame Tongue (Homebrew)": "flame-tongue-homebrew", "ÉCLAIR": "clair", "剣": ""} {
		if got := playSlug(n); got != want {
			t.Errorf("playSlug(%q) = %q, the engine says %q", n, got, want)
		}
	}
}

func TestSearchGuard(t *testing.T) {
	refused := []string{`state~"Flame"`, `@collection.play.state~"Flame"`, `play_via_character.state~"F"`, `dm_gifts_via_to.id!=""`,
		`homebrew.name~"F"`, `@collection.PLAY:p.state ~ "x"`, `(character = "a" || (state ~ 'x'))`, `@collection.homebrew_items.name ?~ "F"`,
		`character.play_via_character.state ~ "x"`, `strftime('%Y', state) = "x"`, `id = "a" // "` + "\n" + `|| state ~ 'x'`, `state:lower ~ "f"`, `id = "unclosed`}
	for _, f := range refused {
		if !filterPrivate(f) {
			t.Errorf("filter %q should be refused", f)
		}
	}
	// every filter the app sends (web/*.js, src/engine/*.js, with the placeholders as pb.filter fills them)
	app := []string{
		`character = "abcdefghijklmno" || table.memberships_via_table.character ?= "abcdefghijklmno" || homebrew != ''`,
		`campaign = "c" && verified = true && id != "abcdefghijklmno"`, `character.campaign = "c" && character.verified = true && character != "x"`,
		`owner = "m"`, `table = "t"`, `board = "b"`, `character = "c"`, `table = "t" && audience = "table"`, `scope = "party" && campaign = "c"`,
		`campaign = "c" && verified = true && (visibility = "party" || visibility = "public" || visibility = "hidden") && owner != "m"`,
		`recordRef = "r"`, `character.owner = "m"`, `author = "m"`, `user = "m"`, `dm = "m" || creator = "m"`, `handle = "h" && ddb_id = 5`,
		`owner = "o" && ddb_id = 5`, `character = "c" && scope = "own"`, `owner != "m" && (visibility = "party" || visibility = "public") && (campaign = "x")`,
		`recordRef = "r" && provider = "p"`, `name ~ "state of play"`,
	}
	for _, f := range app {
		if filterPrivate(f) {
			t.Errorf("the app's filter %q must pass", f)
		}
	}
	for _, s := range []string{"state", "-state", "name,+play.x", "dm_gifts_via_to.id"} {
		if !sortPrivate(s) {
			t.Errorf("sort %q should be refused", s)
		}
	}
	for _, s := range []string{"name", "-shown", "-created", "order", "-pinned,-created", "at", "-updated", "created"} {
		if sortPrivate(s) {
			t.Errorf("the app's sort %q must pass", s)
		}
	}
	if !subPrivate(`play/abcdefghijklmno?options=`+`{"query":{"filter":"state~'x'"}}`) || subPrivate(`play/abcdefghijklmno?options={"query":{"fields":"state"}}`) || subPrivate("play/abcdefghijklmno") {
		t.Error("a live subscription: a filter naming state refused, plain fields and a bare topic pass")
	}
}

// The player's settings go to nobody else: emptied in place, the rest byte for byte, also when the word stands
// elsewhere (a value, a nested key, an escaped quote).
func TestBlankPref(t *testing.T) {
	for in, want := range map[string]string{
		`{"hp":3,"pref":{"favs":["Dagger","Flame \"x\" }"],"gearFav":["aadd-g1"]},"at":{"pref.favs":5}}`: `{"hp":3,"pref":{},"at":{"pref.favs":5}}`,
		`{"pref": {"a":1} ,"hp":3}`:                                       `{"pref": {} ,"hp":3}`,
		`{"notes":"pref","x":{"pref":{"a":1}},"y":"\\","pref":{"b":[1]}}`: `{"notes":"pref","x":{"pref":{"a":1}},"y":"\\","pref":{}}`,
		`{"hp":3,"pref":{}}`:                                              `{"hp":3,"pref":{}}`,
		`{"hp":3}`:                                                        `{"hp":3}`,
		`null`:                                                            `null`,
	} {
		if got := string(blankPref([]byte(in))); got != want {
			t.Errorf("blankPref(%s) = %s, want %s", in, got, want)
		}
	}
}
