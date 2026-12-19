// Optional private modules (#651, open core): finds them and puts their parts where the build and the server look.
// The public core has none, and then every step here does nothing: the public build and every test run as before.
// A module is a folder with a module.json ({"name": "supporters"}), from its own private repo, found through
// DT_MODULES (folders separated by ":"; set but empty means none) or, by default, every modules/*/ of this checkout
// (git-ignored). Its parts:
//   server/*.go   package main files, compiled in with Go's -overlay flag (`node tools/modules.js overlay <file>`
//                 writes the list; server/modules.go runs each module's dtModule setup). Nothing is copied into server/.
//   pb_hooks/*.js the server's JS hooks, copied to dist/pb_hooks as mod-<name>-<file> (build, from tools/build.js);
//                 a hook requires its own helpers by that name: require(`${__hooks}/mod-<name>-<file>`)
//   web/…         copied to dist/web/modules/<name>/, minified and stamped with the rest of the web app
//   packs/*.js    character packs (packs/bare.js's header says what one holds), copied to dist/web/packs/ as
//                 <name>-<random>.js, a new name every build, so only a sheet's own record leads to it; and
//   packs/ids.json { "<D&D Beyond character id>": "<pack name>" }: which characters get them. All modules' ids are
//                 joined into dist/pb_hooks/module_packs.js, which server/pb_hooks/ddb_utils.js reads (packFor). In the
//                 public build that file holds {}, so every character gets bare (#984: no real player in the core).
// dist/web/modules/index.json always lists the modules with a web/main.js (an empty list in the public build), for
// web/modules.js. usage: node tools/modules.js list | overlay <file> | gocopy <folder>; require('./modules.js').build({ out })
const fs = require('fs'), path = require('path'), { randomBytes } = require('crypto');
const ROOT = path.join(__dirname, '..');
const NAME = /^[a-z][a-z0-9-]{1,30}$/;

// The modules of this build: [{ name, dir }], in a fixed order (by name). A bad module.json stops the build.
function list() {
  const env = process.env.DT_MODULES;   // set but empty: no modules (the public build), not the modules/ folder
  const dirs = env !== undefined ? env.split(':').filter(Boolean).map(d => path.resolve(d))
    : fs.existsSync(path.join(ROOT, 'modules')) ? fs.readdirSync(path.join(ROOT, 'modules')).map(n => path.join(ROOT, 'modules', n)) : [];
  const mods = dirs.filter(d => fs.existsSync(path.join(d, 'module.json'))).map(dir => {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8'));
    if (!NAME.test(m.name || '')) throw new Error('module ' + dir + ': module.json needs a "name" of a-z, 0-9 and -');
    return { name: m.name, dir };
  }).sort((a, b) => a.name < b.name ? -1 : 1);
  mods.forEach((m, i) => { if (i && mods[i - 1].name === m.name) throw new Error('two modules called ' + m.name); });
  return mods;
}

const files = d => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(d, e.name)).map(f => e.name + '/' + f) : [e.name]) : [];

// Copies each module's hooks and web files into the build (out = dist). Called by tools/build.js before minifying.
function build({ out }) {
  const mods = list(), withMain = [], packs = {};
  for (const m of mods) {
    for (const f of files(path.join(m.dir, 'pb_hooks')).filter(f => !f.includes('/') && f.endsWith('.js')))
      fs.copyFileSync(path.join(m.dir, 'pb_hooks', f), path.join(out, 'pb_hooks', 'mod-' + m.name + '-' + f));
    const web = files(path.join(m.dir, 'web'));
    for (const f of web) {
      const to = path.join(out, 'web', 'modules', m.name, f);
      fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(m.dir, 'web', f), to);
    }
    if (web.includes('main.js')) withMain.push(m.name);
    // A module pack is served as packs/<name>-<16 random hex>.js, a new suffix every build: only the server's
    // module_packs.js knows it, and a sheet learns it from its own record (characters.pack), so nobody without a sheet
    // that uses it can guess the address (audit 19 Dec). The pack's own id: inside the file is unchanged (play state).
    const served = {};
    for (const f of files(path.join(m.dir, 'packs')).filter(f => /^[a-z0-9-]+\.js$/.test(f))) {
      if (f.length > 26) throw new Error('module ' + m.name + ': packs/' + f + ': a pack name has at most 23 characters (characters.pack holds 40 with the suffix)');
      served[f.slice(0, -3)] = f.slice(0, -3) + '-' + randomBytes(8).toString('hex');
      fs.copyFileSync(path.join(m.dir, 'packs', f), path.join(out, 'web', 'packs', served[f.slice(0, -3)] + '.js'));
    }
    const ids = path.join(m.dir, 'packs', 'ids.json');
    if (fs.existsSync(ids)) for (const [id, pack] of Object.entries(JSON.parse(fs.readFileSync(ids, 'utf8')))) {
      if (!/^\d+$/.test(id) || !NAME.test(pack) || !served[pack])
        throw new Error('module ' + m.name + ': packs/ids.json maps ' + id + ' to ' + pack + ', which needs a number and a packs/' + pack + '.js');
      if (packs[id] && packs[id] !== served[pack]) throw new Error('two modules give character ' + id + ' a pack');
      packs[id] = served[pack];
    }
  }
  fs.writeFileSync(path.join(out, 'pb_hooks', 'module_packs.js'), '// Written by tools/modules.js: D&D Beyond character id → its own pack, from the private modules ({} without them).\nmodule.exports = ' + JSON.stringify(packs) + ';\n');
  fs.mkdirSync(path.join(out, 'web', 'modules'), { recursive: true });
  fs.writeFileSync(path.join(out, 'web', 'modules', 'index.json'), JSON.stringify({ modules: withMain }) + '\n');
  if (mods.length) console.log('modules: ' + mods.map(m => m.name).join(', '));
  return mods;
}

// Each module's Go files (no tests), keyed by the name they take in the server package: mod_<name>_<file>.
function goFiles() {
  const out = {};
  for (const m of list()) for (const f of files(path.join(m.dir, 'server')).filter(f => !f.includes('/') && f.endsWith('.go') && !f.endsWith('_test.go')))
    out['mod_' + m.name.replace(/-/g, '_') + '_' + f] = path.join(m.dir, 'server', f);
  return out;
}

// Writes Go's -overlay file: each module's Go file appears in server/ under its mod_ name. Writes {"Replace":{}} when
// there are none, so `go build -overlay` works the same with or without modules.
function overlay(file) {
  const Replace = {};
  for (const [n, from] of Object.entries(goFiles())) Replace[path.join(ROOT, 'server', n)] = from;
  fs.writeFileSync(file, JSON.stringify({ Replace }, null, 1) + '\n');
  return Replace;
}

// Copies the module Go files into folder dir under their mod_ names (the Dockerfile's mods stage, which has no Go
// overlay to hand). The folder is made even when empty.
function gocopy(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, from] of Object.entries(goFiles())) fs.copyFileSync(from, path.join(dir, n));
}

module.exports = { list, build, overlay, gocopy };
if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'list') list().forEach(m => console.log(m.name + '\t' + m.dir));
    else if (cmd === 'overlay' && arg) overlay(path.resolve(arg));
    else if (cmd === 'gocopy' && arg) gocopy(path.resolve(arg));
    else { console.error('usage: node tools/modules.js list | overlay <file> | gocopy <folder>'); process.exit(2); }
  } catch (e) { console.error('❌ ' + e.message); process.exit(1); }
}
