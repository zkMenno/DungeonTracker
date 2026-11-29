// How fast "Reveal around heroes" is with walls, doors and light (#481), on goja: the script engine the server's hooks
// really run on. Why: the reveal runs inside every door tap, torch change and hero move on a walled map, inside the
// write, so the table's other saves queue behind it. On 29 Nov the merge chat measured 470–750 ms at a typical table
// and 2.2–4.6 s at the limits; node had looked fine (~0.1 s), because goja is many times slower than node.
// Targets (Menno, 29 Nov): under 0.2 s at a typical table, under 1 s at the limits. Each case also checks the reveal
// still does its job: the square under every hero that looks around is clear after the call (speed bought by
// revealing nothing doesn't count; the old code cleared nothing at the limits, its budget ran out on far cells).
// Scenes: testdata/reveal/scenes.js (invented boards, the same ones tools/test/board-reveal-speed.js uses in node).
// Run: cd server && go test -run RevealSpeed -v .
package main

import (
	"os"
	"path/filepath"
	"sort"
	"testing"
	"time"

	"github.com/dop251/goja"
)

// a goja runtime with a CommonJS require() and __hooks, as PocketBase's jsvm gives the hook files
func revealVM(t *testing.T) *goja.Runtime {
	t.Helper()
	vm := goja.New()
	hooks, _ := filepath.Abs("pb_hooks")
	cache := map[string]goja.Value{}
	var require func(goja.FunctionCall) goja.Value
	require = func(c goja.FunctionCall) goja.Value {
		p, _ := filepath.Abs(c.Argument(0).String())
		if v, ok := cache[p]; ok {
			return v
		}
		src, err := os.ReadFile(p)
		if err != nil {
			panic(vm.NewGoError(err))
		}
		fn, err := vm.RunScript(p, "(function(module, exports, require){"+string(src)+"\n})")
		if err != nil {
			panic(vm.NewGoError(err))
		}
		mod := vm.NewObject()
		exp := vm.NewObject()
		_ = mod.Set("exports", exp)
		call, _ := goja.AssertFunction(fn)
		if _, err := call(goja.Undefined(), mod, exp, vm.ToValue(require)); err != nil {
			panic(vm.NewGoError(err))
		}
		v := mod.Get("exports")
		cache[p] = v
		return v
	}
	_ = vm.Set("require", require)
	_ = vm.Set("__hooks", hooks)
	_ = vm.Set("__scenes", filepath.Join(filepath.Dir(hooks), "testdata", "reveal", "scenes.js"))
	if _, err := vm.RunString(`
		var FG = require(__hooks + "/board_fog.js"), W = require(__hooks + "/board_walls.js"), S = require(__scenes);
		// one call of the case, as board_hooks.js revealStep makes it: the sight from the board, then the reveal (what
		// is timed). check(): how many fogged cells the last call cleared, and how many of the looking heroes still
		// stand on fog after it (not timed)
		var last = null;
		function revealCase(name, label) {
			var sc = S.scene(name, FG), mv = sc.calls[label];
			if (!mv) throw new Error("no call " + label);
			last = { sc: sc, mv: mv };
			return function () {
				var sight = W.sightOf(sc.maps, sc.grid, sc.tokens, sc.tlights);
				last.r = FG.reveal(sc.fog, sc.maps, sc.grid, FG.keepReveal(sc.rv, sc.maps), mv, sight);
			};
		}
		function check() {
			var sc = last.sc, mv = last.mv, r = last.r;
			{
				var cleared = 0;
				for (var i = 0; i < sc.maps.length; i++) {
					var m = sc.maps[i], g = FG.cells(m), was = FG.decode(sc.fog[m.id], g.w * g.h);
					var now = typeof r.fog[m.id] === "string" ? FG.decode(r.fog[m.id], g.w * g.h) : null;
					for (var j = 0; j < was.length; j++) if (was[j] === 1 && (!now || now[j] === 0)) cleared++;
				}
				var idx = FG.index(r.fog, sc.maps), dark = 0;
				for (var k = 0; k < mv.length; k++) if (FG.under(idx, sc.grid, { x: mv[k].x1, y: mv[k].y1, sz: mv[k].sz })) dark++;
				return { cleared: cleared, dark: dark };
			}
		}`); err != nil {
		t.Fatal(err)
	}
	return vm
}

func TestRevealSpeed(t *testing.T) {
	vm := revealVM(t)
	mk, _ := goja.AssertFunction(vm.Get("revealCase"))
	check, _ := goja.AssertFunction(vm.Get("check"))
	cases := []struct {
		scene, call string
		max         time.Duration
	}{
		{"typical", "door tap (all 5 heroes)", 200 * time.Millisecond},
		{"typical", "a hero walks 6 squares", 200 * time.Millisecond},
		{"bright", "door tap (all 5 heroes)", time.Second},
		{"bright", "a hero walks 6 squares", time.Second},
		{"limits", "door tap (all 8 heroes)", time.Second},
		{"limits", "a hero walks 60 squares", time.Second},
		{"crafted", "door tap (all 8 heroes)", time.Second},
		{"crafted", "a hero walks 20 squares", time.Second},
		{"chain", "door tap (all 8 heroes)", time.Second},
		{"chain", "a hero walks 5 squares", time.Second},
	}
	for _, c := range cases {
		fnV, err := mk(goja.Undefined(), vm.ToValue(c.scene), vm.ToValue(c.call))
		if err != nil {
			t.Fatal(err)
		}
		fn, _ := goja.AssertFunction(fnV)
		var took []time.Duration
		var res *goja.Object
		for i := 0; i < 5; i++ {
			start := time.Now()
			_, err := fn(goja.Undefined())
			took = append(took, time.Since(start))
			if err != nil {
				t.Fatalf("%s, %s: %v", c.scene, c.call, err)
			}
		}
		v, err := check(goja.Undefined())
		if err != nil {
			t.Fatal(err)
		}
		res = v.ToObject(vm)
		sort.Slice(took, func(i, j int) bool { return took[i] < took[j] })
		med := took[len(took)/2]
		cleared, dark := res.Get("cleared").ToInteger(), res.Get("dark").ToInteger()
		t.Logf("%-8s %-26s median %4d ms (fastest %4d, slowest %4d); %5d cells cleared; %d heroes still on fog",
			c.scene, c.call, med.Milliseconds(), took[0].Milliseconds(), took[len(took)-1].Milliseconds(), cleared, dark)
		if med > c.max {
			t.Errorf("%s, %s: %d ms, over the %d ms target", c.scene, c.call, med.Milliseconds(), c.max.Milliseconds())
		}
		if cleared == 0 || dark > 0 {
			t.Errorf("%s, %s: the reveal didn't clear around the heroes (%d cells cleared, %d heroes still on fog)", c.scene, c.call, cleared, dark)
		}
	}
}
