// Optional private modules (#651, open core): the public core runs and passes every test without any. A module's Go
// files are compiled into this package only when a build asks for it, through Go's -overlay flag with the list that
// `node tools/modules.js overlay` writes (no files are copied into server/, and the public build never sees them). Each
// module file registers itself from an init() with dtModule; main calls startModules once the core is set up, so a
// module adds routes, hooks and Go migrations (core/migrations.Register in its own init) on top of the core, never in
// its place. The module's JS hooks and web files are copied by tools/modules.js at build. Layout and rules: README
// "Open core".
package main

import (
	"log"

	"github.com/pocketbase/pocketbase"
)

type dtMod struct {
	name  string
	setup func(app *pocketbase.PocketBase)
}

var dtMods []dtMod

// dtModule registers a module's setup. Called from a module file's init(), before main runs.
func dtModule(name string, setup func(app *pocketbase.PocketBase)) {
	dtMods = append(dtMods, dtMod{name, setup})
}

// startModules runs every registered module's setup, in registration order, and logs which ones are in. Nothing
// happens in the public build: the list is empty.
func startModules(app *pocketbase.PocketBase) []string {
	names := make([]string, 0, len(dtMods))
	for _, m := range dtMods {
		m.setup(app)
		names = append(names, m.name)
	}
	if len(names) > 0 {
		log.Printf("modules: %v", names)
	}
	return names
}
