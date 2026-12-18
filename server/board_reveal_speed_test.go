// How long "Reveal around heroes" with walls and lights takes on goja, the engine the server's JS hooks run on (#481).
// Why: a door tap, a torch change and a hero's move run it inside the board's write transaction, so the table's other
// saves queue behind it; the 29 Nov review measured 470–750 ms a door tap at a typical table and 4.6 s at the limits.
// Target: under ~0.2 s at a typical table, the limits bounded. The cases: tools/test/board-reveal-cases.js.
// The test fails past 3× the target (a typical case over 0.6 s, a limits case over 1.5 s) so a slower machine doesn't
// flake it; -v also prints each case's time and how much of the full reveal it got done (the rest waits for the next
// move: the reveal stops at a fixed amount of work and at 150 ms). Run: cd server && go test -v -run RevealSpeed .
package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/dop251/goja"
)

// a goja runtime with a tiny require(): loads server/pb_hooks/*.js and tools/test/*.js as CommonJS modules
func revealRuntime(t *testing.T) *goja.Runtime {
	vm := goja.New()
	cache := map[string]goja.Value{}
	var require func(goja.FunctionCall) goja.Value
	require = func(c goja.FunctionCall) goja.Value {
		name := filepath.Base(c.Argument(0).String())
		if v, ok := cache[name]; ok {
			return v
		}
		path := filepath.Join("pb_hooks", name)
		if _, err := os.Stat(path); err != nil {
			path = filepath.Join("..", "tools", "test", name)
		}
		src, err := os.ReadFile(path)
		if err != nil {
			panic(vm.NewGoError(err))
		}
		fn, err := vm.RunScript(path, "(function(module, exports, require){"+string(src)+"\n})")
		if err != nil {
			panic(vm.NewGoError(err))
		}
		mod := vm.NewObject()
		exp := vm.NewObject()
		mod.Set("exports", exp)
		call, _ := goja.AssertFunction(fn)
		if _, err := call(goja.Undefined(), mod, exp, vm.ToValue(require)); err != nil {
			panic(vm.NewGoError(err))
		}
		v := mod.Get("exports")
		cache[name] = v
		return v
	}
	vm.Set("require", require)
	vm.Set("__hooks", "pb_hooks")
	return vm
}

func TestRevealSpeed(t *testing.T) {
	vm := revealRuntime(t)
	v, err := vm.RunString(`(function(){ const F = require("board_fog.js"), W = require("board_walls.js"); return require("board-reveal-cases.js")(F, W); })()`)
	if err != nil {
		t.Fatal(err)
	}
	fogged, _ := goja.AssertFunction(v.ToObject(vm).Get("fogged"))
	count := func(r goja.Value) int64 {
		n, err := fogged(goja.Undefined(), r.ToObject(vm).Get("fog"))
		if err != nil {
			t.Fatal(err)
		}
		return n.ToInteger()
	}
	var cases []map[string]goja.Value
	if err := vm.ExportTo(v, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		run, _ := goja.AssertFunction(c["run"])
		best := time.Hour
		var out goja.Value
		for i := 0; i < 3; i++ { // the best of three: the cost of the reveal, not of the machine's other work
			t0 := time.Now()
			r, err := run(goja.Undefined())
			if err != nil {
				t.Fatalf("%s: %v", c["name"], err)
			}
			if d := time.Since(t0); d < best {
				best, out = d, r
			}
		}
		limit := time.Duration(0)
		if c["typical"] != nil && c["typical"].ToBoolean() {
			limit = 600 * time.Millisecond
		} else if c["limits"] != nil && c["limits"].ToBoolean() {
			limit = 1500 * time.Millisecond
		}
		// Whether it reveals anything: when all three timed calls ran out of their 150 ms clock (a busy machine) they
		// reveal nothing, which says nothing about the reveal (#764), so ask once more with the clock lifted and the work
		// budget kept. That call is timed against the same limit: a reveal too slow to clear anything within its clock
		// still fails (review of #764), and the 3× margin is what allows for the busy machine. Typical cases only: the
		// limits cases are meant to be cut by the clock (the light bomb takes many seconds without it).
		typical := c["typical"] != nil && c["typical"].ToBoolean()
		changed := out.ToObject(vm).Get("changed").ToBoolean()
		if !changed && typical {
			noClock := vm.NewObject()
			noClock.Set("ms", 1e9)
			t0 := time.Now()
			r, err := run(goja.Undefined(), noClock)
			if err != nil {
				t.Fatalf("%s: %v", c["name"], err)
			}
			if d := time.Since(t0); d > limit {
				t.Errorf("%s: revealed nothing within its clock, and %v without it, over %v", c["name"], d, limit)
			}
			changed = r.ToObject(vm).Get("changed").ToBoolean()
		}
		if !changed {
			t.Errorf("%s: nothing revealed", c["name"])
		}
		if limit > 0 && best > limit {
			t.Errorf("%s: %v, over %v", c["name"], best, limit)
		}
		if !testing.Verbose() {
			continue
		}
		// with -v: the share of the full answer (no limits) this call cleared; under 100 % the clock or budget cut it
		lift := vm.NewObject()
		lift.Set("work", 1e12)
		lift.Set("ms", 1e9)
		full, err := run(goja.Undefined(), lift)
		if err != nil {
			t.Fatal(err)
		}
		start := c["run"].ToObject(vm).Get("start").ToInteger()
		share := 100.0
		if all := start - count(full); all > 0 {
			share = 100 * float64(start-count(out)) / float64(all)
		}
		t.Logf("%-74s %4d ms, %5.1f %% of the full reveal", c["name"].String(), best.Milliseconds(), share)
	}
}
