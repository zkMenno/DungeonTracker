// Builds everything in dist/ from src/, packs/, data/ and web/. Needs Node and the devDependency esbuild (npm ci):
// the web app's JavaScript is minified with it (minifyWeb, below).
//   dist/web/     the web app PocketBase serves: engine files, packs, items.json, and the built pages index.html,
//                 sheet.html, try.html, legal.html, help.html, support.html, faq.html, agents.html, dm.html, admin.html, 404.html, signed-in.html, home-dice.js, dm-dice.js, sw.js and cms-config.yml (the rest is copied
//                 from web/), and a brotli copy (<file>.br) of each text file of 1 KB or more (precompress, below)
//   dist/pb_hooks/ the server hooks PocketBase runs (server/pb_hooks with their texts filled in), plus go-texts.json
//                 (the texts server/pocketbase-main.go shows)
//   dist/brcache/  the brotli copies by content hash, so a build only compresses what changed (not served)
//   dist/text-used.json  which texts the build used, for tools/test/text-check.js (not served)
//   dist/lint/engine.js  themes + class modules + the web engine before minifying, for the lint step of tools/test.sh
//                        (not served)
// dist/web is emptied first except for static media/art/font folders synced incrementally (stale files removed), so a file removed from web/ (or no longer built) can't linger in the service worker's list.
// #699 slice B: the sheet engine (engine/main.js) now carries the account's settings client (web/acct-prefs.js) and its
// rules (server/pb_hooks/prefs_utils.js as PU), as the DM screen's /acct-prefs.js does (engine(), below).
// usage: node tools/build.js   (also run by tools/test.sh, the Dockerfile and tools/refresh.js)
//        node tools/build.js --stamp <dir>   only the last step (stamp(), below) on an already built web app in <dir>:
//                                            tools/test/web/e2e-sw.js uses it to make "the next build" with one change
// Texts: every user-facing text comes from src/text/*.json (and src/site.json) through tools/text.js, which puts each
// one where its {{key}} marker stands in the engine, web/*.js, the pages and the server hooks (dist/pb_hooks), and
// writes the text editor's settings (dist/web/cms-config.yml). A missing text, a bad tag or a changed placeholder stops
// the build.
// Order matters at the end: content-hash tags are added once every file is written, and sw.js comes last
// because its file list covers the finished pages. The looks (☰ → Theme) come from src/looks/ via tools/looks.js,
// which checks them first: the build stops if one is incomplete.
const fs = require('fs'), os = require('os'), path = require('path'), { createHash } = require('crypto'), { promisify } = require('util');
// Reads a repo file (path relative to the repo root) as text.
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
if (process.argv[2] === '--stamp') {
  const dir = path.resolve(process.argv[3]);
  stamp(dir);
  precompress(dir).then(() => process.exit(0), e => { console.error('❌ ' + e.message); process.exit(1); });
} else {
buildAll().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
}
async function buildAll() {
// The texts (tools/text.js). J fills the markers in a JavaScript source, H in an HTML template; file is only for the
// error message. USED collects which keys are used and how (the editor's hints say which markup a text takes).
const TEXT = require('./text.js');
const { texts: TEXTS, USED } = (() => { try { return { texts: TEXT.load(), USED: new Map() }; } catch (e) { console.error('❌ ' + e.message); process.exit(1); } })();
const textErr = f => { try { return f(); } catch (e) { console.error('❌ ' + e.message); process.exit(1); } };
const J = (src, file) => textErr(() => TEXT.fillJs(src, { texts: TEXTS, file, used: USED }));
const H = (src, file) => textErr(() => TEXT.fillHtml(src, { texts: TEXTS, file, used: USED }));
// A repo file (JavaScript or JSON) with its text markers filled. FILLED lists the JavaScript
// files, for tools/test/text-check.js (it checks the marker scanner against a real JavaScript parser on each).
const FILLED = new Set();
const RJ = p => (FILLED.add(p), J(R(p), p));
// The engine lives in src/engine/ as one file per section (00-header … 22-move). They are joined in name order into
// one script, engine/main.js.
const ENGINE_DIR = path.join(__dirname, '..', 'src', 'engine');
// A pure server helper used in the browser as it is (#535: one source for both): the file runs inside a function with
// its own module object and comes out as one const (name), so its own names stay out of the host's scope.
const shared = (p, name) => 'const ' + name + ' = (() => { const module = { exports: {} };\n' + R(p).trim() + '\nreturn module.exports; })();';
// The whole engine as one script (src/engine/*.js joined in name order), after the condition timers' arithmetic it
// shares with the server (server/pb_hooks/cond_timers.js as COND_TIMERS; #535), and the gift checks with their one count of
// what is left of a given item (server/pb_hooks/gifts_utils.js as GIFTS_U, its giftsLeft; #801), so the sheet and the
// server subtract a gift the same way (its server-only parts never run here; __hooks is PocketBase's, so the lint is told).
// (and the item effects players turn on themselves, src/effects/items.json as ITEM_FX; #627: data, so new items can ship
// through the fast lane)
// (#699 slice B: and the account's settings, web/acct-prefs.js with its rules, prefs_utils.js as PU, as the DM screen gets
// them; its lint note for PU goes, since PU is defined right above it here)
const engine = () => [shared('server/pb_hooks/cond_timers.js', 'COND_TIMERS'), shared('server/pb_hooks/prefs_utils.js', 'PU'), '/* global __hooks */', shared('server/pb_hooks/gifts_utils.js', 'GIFTS_U'), R('web/acct-prefs.js').replace('/* global PU */\n', ''), 'const ITEM_FX = ' + JSON.stringify(JSON.parse(R('src/effects/items.json'))) + ';'].concat(fs.readdirSync(ENGINE_DIR).filter(f => f.endsWith('.js')).sort().map(f => RJ('src/engine/' + f))).join('\n');
// the visit-statistics block of src/head.html (Umami + web/stats.js): left out on staff pages (opts.noStats, below)
const STATS = /<!-- visit statistics[\s\S]*?<script defer src="\/stats\.js"><\/script>\n/;
// The looks, checked (throws with a list of what's missing): skins.css, the picker list, words and dice for the web app.
const { build: buildLooks, inject } = require('./looks.js');
const LOOKS = (() => { try { return buildLooks(path.join(__dirname, '..')); } catch (e) { console.error('❌ ' + e.message); process.exit(1); } })();
const out = path.join(__dirname, '..', 'dist');
fs.rmSync(out+'/claude', { recursive: true, force: true });   // the retired claude.ai sheets (#397): an old checkout's copies go
// ── Web app: engine, packs and static files ────────────────────────────────────────────────────────────────
// Engine parts as files, plus packs; the shell pages live in web/ (sw.template.js is only the source of sw.js).
// The web engine gets the looks filled in: skins.css (built), each look's dice (themes.js) and words (main.js).
// Keep static media/art/font folders across builds and sync them incrementally (skipping unchanged files, removing
// stale ones); everything else in dist/web is emptied so a removed page/script/pack can't linger in sw.js.
const STATIC_DIRS = new Set(['art', 'item-art', 'media', 'fonts']);
if (fs.existsSync(out+'/web')) for (const e of fs.readdirSync(out+'/web')) if (!STATIC_DIRS.has(e)) fs.rmSync(path.join(out+'/web', e), { recursive: true, force: true });
fs.mkdirSync(out+'/web/engine', {recursive:true}); fs.mkdirSync(out+'/web/packs', {recursive:true});
for (const f of ['theme.css','app.css','classes.js']) fs.copyFileSync(path.join(__dirname,'..','src',f), out+'/web/engine/'+f);
fs.writeFileSync(out+'/web/engine/skins.css', LOOKS.css);
fs.writeFileSync(out+'/web/engine/themes.js', inject(R('src/themes.js'), 'SKIN_DICE', LOOKS.dice, 'src/themes.js'));
fs.writeFileSync(out+'/web/engine/main.js', inject(engine(), 'SKIN_WORDS', LOOKS.words, 'src/engine/02-boot.js'));
// The engine's on-demand files (src/engine/lazy/, not joined into main.js): code a sheet open mostly never runs, loaded
// by engineLoad (§6) the first time it's needed, into the same global scope (Ponytail audit, 1 Dec 2026). dice3d.js: the
// 3D drawing and the throw (with three.js, §6 d3Load); sounds.js: the synth (§6d sndLib); dice-maker.js: the window (§18b).
const LAZY = { 'dice3d.js': ['06-3d-draw.js', '06b-throw.js'], 'sounds.js': ['06d-synth.js'], 'dice-maker.js': ['18b-dice-maker.js'] };
for (const [f, parts] of Object.entries(LAZY)) fs.writeFileSync(out+'/web/engine/'+f, parts.map(x => RJ('src/engine/lazy/'+x)).join('\n'));
// linted before minifying, as the browser joins them (tools/test.sh; the packs are linted on their own, #523)
fs.rmSync(out+'/lint', { recursive: true, force: true }); fs.mkdirSync(out+'/lint');
fs.writeFileSync(out+'/lint/engine.js', R('src/themes.js') + R('src/classes.js') + ['main.js', ...Object.keys(LAZY)].map(f => fs.readFileSync(out+'/web/engine/'+f, 'utf8')).join('\n'));
fs.copyFileSync(path.join(__dirname,'..','data','items.json'), out+'/web/items.json');   // ➕ Add item list, fetched when opened
for (const y of ['2024', '2014']) fs.copyFileSync(path.join(__dirname,'..','data','monsters-'+y+'.json'), out+'/web/monsters-'+y+'.json');   // 📖 DM monster book (tools/monsters.py), fetched when opened
// Monster icons (tools/art/icons.py, #289): one SVG per drawn family, the marks and the id index; a board <use>s only its
// own monsters' files, so none is fetched until a token needs it
fs.mkdirSync(out+'/web/monster-icons', { recursive: true });
for (const f of fs.readdirSync(path.join(__dirname,'..','data','art','icons'))) fs.copyFileSync(path.join(__dirname,'..','data','art','icons',f), out+'/web/monster-icons/'+f);
// NPC roles (#331, data/art/icons-npc/: the board's and DM screen's NPC tokens, #332) and item families (data/art/icons-items/:
// the sheet's Gear tab, #332), the same way: each file fetched only once something on screen uses it
for (const [src, dst] of [['icons-npc', 'npc-icons'], ['icons-items', 'item-icons']]) { fs.mkdirSync(out+'/web/'+dst, { recursive: true });
  for (const f of fs.readdirSync(path.join(__dirname,'..','data','art',src))) fs.copyFileSync(path.join(__dirname,'..','data','art',src,f), out+'/web/'+dst+'/'+f); }
fs.writeFileSync(out+'/web/spell-areas.json', JSON.stringify(JSON.parse(R('src/spell-areas.json'))));   // map mode's spell areas and summons (tools/spell-areas.js, #255), fetched when a board needs them; minified here (#533), the source stays readable
fs.copyFileSync(path.join(__dirname,'..','data','art','base-prompts.json'), out+'/web/art-prompts.json');   // 🎨 the art library's base pack prompts (tools/art/prompts.py), fetched by the Site admin's Art tab only
{ const N = JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','art','npcs.json'),'utf8'));   // 📖 the DM's monster book finds the everyday NPC roles (#293, tools/art/npcs.py): name and borrowed stat block per book only
  fs.writeFileSync(out+'/web/npc-roles.json', JSON.stringify({ r: N.roles.map(r => ({ i: r.i, n: r.n, s: r.stats })) })); }
// Packs: only the ones the web app can load: bare (everyone) and the try-out characters' (web/try-boot.js). A character's
// own pack comes from a private module (tools/modules.js copies its packs/*.js here). The others (quillfeather, stoutreed)
// are for the tests only (tools/test/lib.js serves them).
{ const WEB_PACKS = ['bare', 'trial-brute', 'trial-mage'];
  for (const n of WEB_PACKS) { if (!fs.existsSync(path.join(__dirname,'..','packs',n+'.js'))) { console.error('❌ the web app needs packs/'+n+'.js'); process.exit(1); }
    fs.copyFileSync(path.join(__dirname,'..','packs',n+'.js'), out+'/web/packs/'+n+'.js'); } }
{ const webSrc = path.join(__dirname, '..', 'web');
  for (const e of fs.readdirSync(webSrc, { withFileTypes: true })) {
    if (e.name === 'sw.template.js') continue;
    const s = path.join(webSrc, e.name), d = path.join(out + '/web', e.name);
    if (STATIC_DIRS.has(e.name)) syncStatic(s, d);
    else fs.cpSync(s, d, { recursive: true });
  } }
// Style blocks two pages share (#533): a stylesheet line /*@include src/<file>.css*/ becomes that file's text, so the
// sheet and the front page (src/throw.css), the sheet and the board (src/turnalert.css) keep one source each.
{ const inc = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const f = path.join(d, e.name);
    if (e.isDirectory()) return inc(f); if (!e.name.endsWith('.css')) return;
    const t = fs.readFileSync(f, 'utf8'); if (t.includes('/*@include ')) fs.writeFileSync(f, t.replace(/\/\*@include (src\/[\w-]+\.css)\*\//g, (_, s) => R(s))); });
  inc(out+'/web'); }
// web/*.js and the manifest with their texts filled in (the two vendored libraries have none)
for (const f of fs.readdirSync(path.join(__dirname,'..','web'))) if (/\.js$|\.webmanifest$/.test(f) && !/^(?:pocketbase\.umd|three\.min|sw\.template)\.js$/.test(f))
  fs.writeFileSync(out+'/web/'+f, RJ('web/'+f));
// The DM screen's enemy tracker is written in five files (web/dm-foes.js and its parts, split along its sections, #64)
// and served as one: the parts go in at dm-foes.js's /*__PARTS__*/ mark, inside its function, so they share its names
// and the page makes one request as before, after server/pb_hooks/foes_utils.js (as FU). The joined file, before minifying, is also dist/lint/dm-foes.js: eslint
// checks that (tools/test.sh), since a part alone uses names it doesn't define.
{ const PARTS = ['dm-foes-fight.js', 'dm-foes-book.js', 'dm-foes-bestiary.js', 'dm-foes-taps.js'], MARK = '  /*__PARTS__*/';
  const core = fs.readFileSync(out+'/web/dm-foes.js', 'utf8');
  if (core.split(MARK).length !== 2) throw new Error('web/dm-foes.js: the /*__PARTS__*/ mark must be there once');
  // first the server's own enemy cleaner (server/pb_hooks/foes_utils.js as FU; #535: the screen's copy had drifted)
  const joined = core.replace(MARK, () => shared('server/pb_hooks/foes_utils.js', 'FU') + '\n' + PARTS.map(f => fs.readFileSync(out+'/web/'+f, 'utf8')).join('\n') + MARK);
  fs.writeFileSync(out+'/web/dm-foes.js', joined); for (const f of PARTS) fs.rmSync(out+'/web/'+f);
  fs.mkdirSync(out+'/lint', { recursive: true }); fs.writeFileSync(out+'/lint/dm-foes.js', joined);
  const left = fs.readdirSync(path.join(__dirname,'..','web')).filter(f => /^dm-foes-.*\.js$/.test(f) && !PARTS.includes(f));
  if (left.length) throw new Error('web/' + left.join(', ') + ': a dm-foes part tools/build.js doesn\'t join (add it to PARTS)'); }
// DM Tools' Chests card (web/dm-chests.js) goes in front of the Items tab's script, the only one that uses it, so it
// comes down when that tab first opens and not with every visit (#1105: the DM screen was over its weight budget, #787)
{ const f = out+'/web/dm-items.js', c = out+'/web/dm-chests.js';
  fs.writeFileSync(f, fs.readFileSync(c, 'utf8') + '\n' + fs.readFileSync(f, 'utf8')); fs.rmSync(c); }
// The home page's Account and Your data tabs (web/index-account.js, #145) are written in their own file and joined
// back into dist/web/index.js at /*__PARTS__*/ so the page still loads one script and shares index.js's helpers.
// The joined file, before minifying, is also dist/lint/index.js for eslint.
{ const PARTS = ['index-account.js'], MARK = '/*__PARTS__*/';
  const core = fs.readFileSync(out+'/web/index.js', 'utf8');
  if (core.split(MARK).length !== 2) throw new Error('web/index.js: the /*__PARTS__*/ mark must be there once');
  const joined = core.replace(MARK, () => PARTS.map(f => fs.readFileSync(out+'/web/'+f, 'utf8')).join('\n') + MARK);
  fs.writeFileSync(out+'/web/index.js', joined); for (const f of PARTS) fs.rmSync(out+'/web/'+f);
  fs.mkdirSync(out+'/lint', { recursive: true }); fs.writeFileSync(out+'/lint/index.js', joined);
  const left = fs.readdirSync(path.join(__dirname,'..','web')).filter(f => /^index-.*\.js$/.test(f) && !PARTS.includes(f));
  if (left.length) throw new Error('web/' + left.join(', ') + ': an index part tools/build.js doesn\'t join (add it to PARTS)'); }
// /acct-prefs.js (the account's settings, #699; the DM screen loads it): with the server's own rules (prefs_utils.js as
// PU) inside its own function, so PU stays out of the page's scope
fs.writeFileSync(out+'/web/acct-prefs.js', '(() => {\n' + shared('server/pb_hooks/prefs_utils.js', 'PU') + '\n' + fs.readFileSync(out+'/web/acct-prefs.js', 'utf8') + '\n})();\n');
// Icons (tools/gen-icons.py): the sprite next to the pages, and the emoji → icon map stamped into icons.js
fs.copyFileSync(path.join(__dirname,'..','src','icons.svg'), out+'/web/icons.svg');
fs.writeFileSync(out+'/web/icons.js', fs.readFileSync(out+'/web/icons.js','utf8').replace('/*__ICON_MAP__*/{}', fs.readFileSync(path.join(__dirname,'..','src','icons.json'),'utf8').trim()));
fs.writeFileSync(out+'/web/sw-register.js', inject(RJ('web/sw-register.js'), 'LOOKS', LOOKS.list, 'web/sw-register.js'));   // the theme picker's looks
// ── Web app: pages ─────────────────────────────────────────────────────────────────────────────────────────
// A web page's <head>: src/head.html (reset, fonts, visit statistics), then engine CSS by link. Every path is
// absolute: sheet.html is also served at /<username>/<D&D Beyond id> (server/pocketbase-main.go), where relative
// paths would miss. Fonts: the web app serves its own copies (web/fonts, GDPR: no visitor ever contacts Google, #381). Adds the manifest, icons, theme and skin CSS, and the offline script, and on every
// page the mouse-hover descriptions (web/hovertip.js; #535: the sheets too, the engine's copy is gone).
// Page titles: "<what this page is> - Dungeon Tracker", the same pattern as pageTitle() in web/sw-register.js.
// TX(key): a text for HTML from the build's own page parts (escaped, no tags); TITLE(what): the title pattern of
// common.titles.page, filled with what (HTML).
const TX = (key, vars) => textErr(() => TEXT.fillOne(TEXTS, key, 'attr', vars || {}, USED));
const TITLE = what => TX('common.titles.page', { what });
// Link previews (chat apps, social media): share(opts) is the Open Graph + Twitter card tags every page gets, put inside
// the real <head>, and some preview fetchers only read <head>. The
// picture is web/media/og-image.jpg (1200 × 630 baseline JPEG), stamped with ?v=<hash> so chat apps pick
// up updates; previews need absolute addresses, so they point at the live site (SITE) even on staging. opts.title: the
// preview title (default: the page's own title); opts.desc: the page's description (default: common.pages.description);
// opts.url: the page's address on the site, for og:url and the search engines' description (only the public pages with
// one fixed address have it); opts.canonical: true for public indexed pages to emit <link rel="canonical">.
const SITE = 'https://dungeontracker.com';
const SHARE_V = createHash('sha1').update(fs.readFileSync(path.join(__dirname, '..', 'web', 'media', 'og-image.jpg'))).digest('hex').slice(0, 10);
const share = (title, opts) => {
  const t = opts.title || title, d = opts.desc || TX('common.pages.description'), img = SITE + '/media/og-image.jpg?v=' + SHARE_V, alt = TX('common.pages.shareImageAlt');
  return [
    opts.canonical && opts.url ? '<link rel="canonical" href="' + SITE + opts.url + '">' : '',
    opts.url ? '<meta name="description" content="' + d + '">' : '',
    '<meta property="og:type" content="website">', '<meta property="og:site_name" content="' + TX('common.pages.brand') + '">',
    '<meta property="og:title" content="' + t + '">', '<meta property="og:description" content="' + d + '">',
    opts.url ? '<meta property="og:url" content="' + SITE + opts.url + '">' : '',
    '<meta property="og:image" content="' + img + '">', '<meta property="og:image:type" content="image/jpeg">',
    '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="' + alt + '">',
    '<meta name="twitter:card" content="summary_large_image">', '<meta name="twitter:title" content="' + t + '">',
    '<meta name="twitter:description" content="' + d + '">', '<meta name="twitter:image" content="' + img + '">',
    '<meta name="twitter:image:alt" content="' + alt + '">',
  ].filter(Boolean).join('');
};
// Everything below stays in <head>, and the page's own <body> tag ends it: a <body> any earlier pushed the title, the
// manifest link, the icons and theme-color into <body>, where Chrome ignores a manifest: "This app cannot be
// installed" and a generic letter icon (#98, 12 Nov; tools/test/install-ua.js checks every built page). The link
// previews go right after src/head.html's reset <style>.
// opts.noStats: no visit statistics (Umami's pulse.js and web/stats.js) on staff pages (Menno, 26 Nov: none on /admin, #391)
const head = (title, opts = {}) => R('src/head.html').replace(/<title>[^<]*<\/title>/, '<title>'+title+'</title>')
    .replace(opts.noStats ? STATS : /(?!)/, '')
    .replace('</style>\n', () => '</style>' + share(title, opts) + '\n')   // see above
  + '\n<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/favicon.png?v=7" type="image/png" sizes="96x96"><link rel="icon" href="/favicon.ico?v=7" sizes="16x16 32x32 48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=6">'
  + '<meta name="apple-mobile-web-app-title" content="' + TX('common.app.shortName') + '">'   // iPhone icon label (older iOS used the long page title)
  + '<meta name="theme-color" content="#0C141C"><link rel="stylesheet" href="/engine/theme.css"><link rel="stylesheet" href="/engine/skins.css">'
  + '<link rel="stylesheet" href="/icons.css"><script src="/sw-register.js"></script><script src="/icons.js" defer></script><script src="/feedback.js" defer></script>'   // offline (web/sw.template.js) · 🐞 feedback box; no inline scripts (CSP)
  + '<script src="/hovertip.js" defer></script>';   // mouse-hover descriptions, every page (#535: the sheets' own copy in the engine is gone)
// Sheet pages: the tumbling background dice (the same ones as the home page, throwable via home-anim.js) and a
// loading card with a gold bar while the character and the engine load. DICE_DEFS is the hidden <svg> of dice
// shapes (<symbol>s) taken from src/landing.html.
const DICE_DEFS = (R('src/landing.html').match(/<svg width="0" height="0"[\s\S]*?<\/svg>/) || [''])[0];
const BOOT = H('<div class="boot"><svg class="bootd20" aria-hidden="true" viewBox="0 0 100 100"><use href="#d20"/></svg><p>{{common.pages.opening}}</p><div class="bootbar" aria-hidden="true"><span></span></div></div>', 'tools/build.js (BOOT)');
// A sheet page around the given <script> tags (sheet.html, try.html).
// ENGINE_PRELOAD: the engine scripts the boot script loads one after the other once the character is known
// (startEngine in web/sheet-boot.js, web/try-boot.js). Asked for as the page arrives, so the ~190 KB download runs
// while the sign-in check and the character lookup are on their way, instead of after them: about a second sooner on
// a phone's first visit (speed review, 8 Nov 2026; tools/perf.js). stamp() gives them their ?v= like any tag, the same
// address the boot scripts ask for (withV), so the browser uses the preloaded copy. The pack is left out: which one is
// only known from the character (and it's tiny).
const ENGINE_PRELOAD = ['/engine/themes.js', '/engine/classes.js', '/engine/main.js'].map(s => '<link rel="preload" as="script" href="' + s + '">').join('');
const sheetFrame = (title, scripts) => head(title, { sheet: true }) + '<link rel="stylesheet" href="/engine/app.css"><link rel="stylesheet" href="/sheet.css">' + ENGINE_PRELOAD + '\n'
  + R('src/bgdice.html').replace('class="bgdice"', 'class="bgdice sheetdice"') + DICE_DEFS
  + '<div id="app">' + BOOT + '</div>\n' + scripts + '<script src="/home-anim.js" defer></script>\n</body></html>';
// Every page goes through H() as a whole, so the texts in its template parts (src/*.html and the strings here) are filled.
// Not indexed (Menno, 27 Nov): every sheet link (/<username>/<id>) gets this page, signed-out visitors (crawlers too)
// are sent to sign in, so a search engine could only list a username leading to the sign-in page.
fs.writeFileSync(out+'/web/sheet.html', H(sheetFrame(TITLE(TX('common.pages.sheet')), '<script src="/pocketbase.umd.js"></script>\n<script src="/sheet-boot.js"></script>\n').replace('<link rel="stylesheet" href="/engine/app.css">', '<meta name="robots" content="noindex"><link rel="stylesheet" href="/engine/app.css">'), 'sheet.html'));
// Try-out sheets (web/try-boot.js): two made-up characters anyone can open without an account. Not indexed.
fs.mkdirSync(out+'/web/trial', {recursive:true});
for (const t of ['trial-brute','trial-mage']) fs.copyFileSync(path.join(__dirname,'..','data',t+'.json'), out+'/web/trial/'+t+'.json');
fs.writeFileSync(out+'/web/try.html', H(sheetFrame(TITLE(TX('common.pages.trySheet')), '<script src="/try-boot.js"></script>\n').replace('<link rel="stylesheet" href="/engine/app.css">', '<meta name="robots" content="noindex"><link rel="stylesheet" href="/engine/app.css">'), 'try.html'));
// The site's footer, shared by the home page and Privacy & terms.
// Two tiers (Menno, 20 Nov, #323; replaces the one column of #198 item 4): a "personal" band on a raised background
// (made with + Menno's X, LinkedIn and GitHub icons (4 Dec), and the coffee with why), then the small print under a thin
// rule, quieter and smaller: the links (report a bug, Help, Support, Privacy & Terms), the beta line, and the Wizards of
// the Coast notice last and smallest (#31: the Fan Content Policy notice word for word, then "not affiliated"). As wide as
// the page's own content (web/home.css .foot).
// the order: GitHub, X, LinkedIn (H13-28, Menno 8 Dec)
const FOOT_SOCIAL = [
  ['githubUrl', 'githubLabel', '0 0 24 24', 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12'],
  ['xUrl', 'xLabel', '0 0 24 24', 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z'],
  ['linkedinUrl', 'linkedinLabel', '-1.5 -1.5 27 27', 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z'],
].map(([u, l, vb, d]) => '<a href="{{attr:common.footer.' + u + '}}" target="_blank" rel="noopener" aria-label="{{attr:common.footer.' + l + '}}"><svg viewBox="' + vb + '" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg></a>').join('');
const FOOT_WHO = '<div class="foot-who"><p class="foot-made">{{common.footer.madeBy}}</p><p class="foot-social">' + FOOT_SOCIAL + '</p></div>';
// the Support page says all of this in its own card, so its footer starts at the small links (noBand; Menno, 11 Dec)
const SITE_FOOT_BAND = '<div class="foot-band">'
  + FOOT_WHO
  + '<p class="foot-support"><span class="foot-why"><span>{{common.footer.supportFree}}</span> <span>{{common.footer.supportWhy}}</span></span> <a class="btn coffee" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener">{{common.footer.coffee}}</a></p></div>';
const SITE_FOOT_SMALL = ''
  + '<div class="foot-small"><p class="foot-links"><a href="#" role="button" data-feedback="bug">{{common.footer.report}}</a> <a href="/help" target="_blank" rel="noopener">{{common.footer.help}}</a> <a href="/support">{{common.footer.support}}</a> <a href="/legal">{{common.footer.legal}}</a> <a href="/agents">{{agents.page.plainLink}}</a></p>'
  + '<p class="foot-beta"><span class="betatag">{{common.beta.tag}}</span> {{common.beta.footer}}</p>'
  + '<p class="foot-wotc">{{common.footer.fcp}}<br class="fcpbr"> {{common.footer.fan}}</p></div>';
const SITE_FOOT = '<footer class="foot">' + SITE_FOOT_BAND + SITE_FOOT_SMALL + '</footer>\n';
// The top of the home page, Privacy & terms and the 404 page: a "Skip to content" link (the first thing Tab reaches,
// shown only when focused), the top bar as a <nav> (logo, then who: the page's own button), and #content, the skip
// link's target, right before the page's content. On the home page #content sits before both the front page and the
// signed-in #main, so it works whichever of the two is showing.
// The wordmark (Menno, 9 Nov; brand board "Dungeon Tracker brand"): the name's first word in Alegreya SC 700 (ink), the
// rest in Alegreya SC 500 italic in the logo colour (web/home.css .wm*). Split here so the text editor still edits one
// text, common.pages.brand. WORDMARK('wm-stack') stacks the two words, the second right-aligned under the first.
// The second word is drawn in DT Wordmark, a font cut down to its letters (web/fonts/fonts.css says how to make it
// again): the build reads the letters the font has (its cmap table) and stops if the brand needs one it lacks, so the
// logo never falls back to another font mid-word (#533).
function woff2Chars(file) {
  const b = fs.readFileSync(file), u32 = o => b.readUInt32BE(o), n = b.readUInt16BE(12); let o = 48, at = 0, cmap = null;
  const b128 = () => { let v = 0; for (;;) { const c = b[o++]; v = v * 128 + (c & 127); if (!(c & 128)) return v; } };
  for (let i = 0; i < n; i++) {
    const f = b[o++], tag = (f & 63) === 63 ? (o += 4, -1) : f & 63, ver = f >> 6, len = b128();
    const tr = tag === 10 || tag === 11 ? ver !== 3 : ver !== 0, size = tr ? b128() : len;   // 10 glyf, 11 loca
    if (tag === 0) cmap = at; at += size;
  }
  const d = require('zlib').brotliDecompressSync(b.subarray(o, o + u32(20))), r16 = x => d.readUInt16BE(x), chars = new Set();
  for (let i = 0; i < r16(cmap + 2); i++) {
    const t = cmap + d.readUInt32BE(cmap + 8 + i * 8), segs = r16(t + 6) / 2;
    if (r16(t) !== 4) continue;   // format 4: segments of (start, end) code points
    for (let k = 0; k < segs; k++) for (let c = r16(t + 14 + segs * 2 + 2 + k * 2); c <= r16(t + 14 + k * 2) && c < 0xFFFF; c++) chars.add(String.fromCodePoint(c));
  }
  return chars;
}
{ const has = woff2Chars(path.join(__dirname, '..', 'web/fonts/wordmark-italic-500.woff2'));
  const miss = [...new Set(TX('common.pages.brand').split(' ').slice(1).join(''))].filter(c => !has.has(c));
  if (miss.length) throw new Error('common.pages.brand: the wordmark font (web/fonts/wordmark-italic-500.woff2) has no ' + miss.join('') + ': make it again (web/fonts/fonts.css)'); }
const WORDMARK = extra => { const [a, ...b] = TX('common.pages.brand').split(' ');
  return '<span class="wm' + (extra ? ' ' + extra : '') + '"><span class="wm-a">' + a + '</span> <span class="wm-b">' + b.join(' ') + '</span></span>'; };
const TOPBAR = who => '<a class="skip" href="#content">{{common.pages.skip}}</a>\n' + R('src/bgdice.html')
  + '<header class="top"><nav class="topnav" aria-label="{{attr:common.pages.navLabel}}"><div class="brandrow"><a class="brand" href="/"><svg class="brand-d20" aria-hidden="true" viewBox="0 0 100 100"><defs><linearGradient id="foil-h" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" class="f-hi"/><stop offset=".42" class="f-mid"/><stop offset=".55" class="f-lo"/><stop offset=".72" class="f-mid"/><stop offset="1" class="f-hi"/></linearGradient></defs><g fill="none" stroke="url(#foil-h)" stroke-width="3.2" stroke-linejoin="round"><polygon points="50,4 91,27 91,73 50,96 9,73 9,27"/><polygon points="50,25 74,66 26,66"/><path d="M50 4 50 25M9 27 50 25 91 27M9 27 26 66M91 27 74 66M9 73 26 66M91 73 74 66M50 96 26 66M50 96 74 66"/></g></svg>' + WORDMARK() + '</a><button type="button" class="betatag" data-feedback="bug" title="{{attr:common.beta.title}}">{{common.beta.tag}}</button></div>'
  + '<span id="who">' + who + '</span></nav></header>\n<span id="content" tabindex="-1"></span>\n';
// The front page's questions and answers (landing.faq.*Q / *A, shown in src/landing.html) as schema.org FAQPage
// JSON-LD for search engines. A data block, not a script: browsers never run it, so the CSP (scripts from this server
// only) doesn't apply to it. The answers lose their tags (<b>, links) and entities; "<" is written as < so no
// text can close the block.
function faqData() {
  const plain = k => textErr(() => TEXT.fillOne(TEXTS, k, 'html', {}, USED)).replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const qs = Object.keys(TEXTS.landing.data.faq).filter(k => /Q$/.test(k)).map(k => k.slice(0, -1));
  if (!qs.length || qs.some(q => !R('src/landing.html').includes('{{landing.faq.' + q + 'Q}}')))
    throw new Error('faqData: every question in src/text/landing.json (faq.*Q) must be on the front page (src/landing.html)');
  const data = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qs.map(q => ({ '@type': 'Question', name: plain('landing.faq.' + q + 'Q'),
    acceptedAnswer: { '@type': 'Answer', text: plain('landing.faq.' + q + 'A') } })) };
  return '<script type="application/ld+json">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>\n';
}
// The site as schema.org data (SoftwareApplication and Organization) for the front page and /agents (#650), plus
// WebSite on the front page (#673): one app block, so search engines see one description. A data block, never run, so
// the CSP doesn't apply; "<" written as \u003c so no text can close it. A function so the front page, built above the
// plain-text pages, can use it.
function appLd(site) {
  const SITE_URL = 'https://dungeontracker.com', desc = TX('agents.page.description').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': [
    ...(site ? [{ '@type': 'WebSite', name: 'Dungeon Tracker', url: SITE_URL + '/' }] : []),
    { '@type': 'SoftwareApplication', name: 'Dungeon Tracker', url: SITE_URL + '/', applicationCategory: 'GameApplication', operatingSystem: 'Web browser',
      description: desc, isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      license: 'https://www.gnu.org/licenses/agpl-3.0.html', publisher: { '@id': SITE_URL + '/#org' } },
    { '@type': 'Organization', '@id': SITE_URL + '/#org', name: 'Dungeon Tracker', url: SITE_URL + '/', logo: SITE_URL + '/icon-512.png',
      email: 'privacy@dungeontracker.com', sameAs: ['https://github.com/zkMenno/DungeonTracker'] }] }).replace(/</g, '\\u003c') + '</script>\n';
}
// Home: the public front page (src/landing.html, signed out) and the app's own screens (#main, drawn by web/index.js),
// with the questions as structured data (faqData).
// The fonts of the first screen, asked for early (no jump when they come in, #911) but after the stylesheets: nothing shows
// before those, and on a slow phone they once shared the line with 119 KB of fonts and poster (#1208).
const HERO_FONTS = ['alegreya-sc-700-latin', 'alegreya-400-latin', 'alegreya-700-latin', 'wordmark-italic-500']
  .map(f => '<link rel="preload" as="font" type="font/woff2" href="/fonts/' + f + '.woff2" crossorigin>').join('');
fs.writeFileSync(out+'/web/index.html', H(head(TX('common.titles.home'), { title: TX('common.pages.shareTitle'), url: '/', canonical: true })
  + '<link rel="alternate" type="text/markdown" href="/index.md">'   // the plain-text version (#650)
  + '<link rel="stylesheet" href="/home.css"><link rel="stylesheet" href="/landing.css">' + HERO_FONTS + '\n'   // landing.css: the front page's own (#533)
  + TOPBAR('<a class="btn login toplogin" href="#signin" data-go="signin">{{home.top.logIn}} <span aria-hidden="true">→</span></a>')
  + R('src/landing.html').replace('<!--WORDMARK-->', WORDMARK('wm-stack')) + '\n<p id="msg" class="msg" role="status"></p><main id="main"></main>\n'
  + SITE_FOOT + faqData() + appLd(true)   // FAQPage first: tools/test/home-dice.js reads the first block
  + '<script src="/pocketbase.umd.js" defer></script>\n<script src="/index.js" defer></script>\n<script src="/home-anim.js" defer></script>\n</body></html>', 'index.html (src/landing.html, tools/build.js)'));
// ── Web app: front-page dice ───────────────────────────────────────────────────────────────────────────────
// Front page dice (web/home-anim.js) and the DM screen's dice (web/dm-3d.js): the sheet's own 3D dice
// (src/engine/06-3d-dice.js) with the theme's dice sets, each in one closure so its names don't meet the page's. three.js
// is loaded by the page when it's needed, so the line that loads it in the sheet is left out (the build stops if that
// line changes, rather than shipping two loaders). The few sheet names §6 and §6b read get small stand-ins from
// src/dice-standalone.js (ui, diceFx, reduceMotion, SPEEDS, SPD, tapToSkip, fxBusy).
// Front page: "Throw it yourself" (src/engine/06b-throw-dice.js) comes along for the tray's test rolls (it calls only
// throwDice()), then src/home-dice-api.js. DM screen (#52): only the automatic throw, then src/dm-dice-api.js; loaded
// by web/dm-3d.js at the first tap, so it isn't in any page's tags.
{ const d3 = RJ('src/engine/06-3d-dice.js'), loader = /^\(function\(\)\{ try \{ const s = document\.createElement\('script'\);.*\n/m;
  if (!loader.test(d3)) throw new Error('3D dice bundles: the three.js loader line in src/engine/06-3d-dice.js changed; update tools/build.js');
  const bundle = (file, parts) => fs.writeFileSync(out+'/web/'+file, '// Built by tools/build.js from src/themes.js + src/dice-standalone.js + ' + parts.join(' + ') + '. Do not edit.\n(function(){\n'
    + inject(R('src/themes.js'), 'SKIN_DICE', LOOKS.dice, 'src/themes.js')
    + '\nconst THEME = THEMES.pirate || THEMES[Object.keys(THEMES)[0]];\n' + RJ('src/dice-standalone.js') + '\n'
    + parts.map(f => f === 'src/engine/06-3d-dice.js' ? d3.replace(loader, '') : RJ(f)).join('\n') + '})();\n');
  bundle('home-dice.js', ['src/engine/06-3d-dice.js', 'src/engine/lazy/06-3d-draw.js', 'src/engine/06b-throw-dice.js', 'src/engine/lazy/06b-throw.js', 'src/home-dice-api.js']);
  bundle('dm-dice.js', ['src/engine/06-3d-dice.js', 'src/engine/lazy/06-3d-draw.js', 'src/dm-dice-api.js']); }
// framePage(file, o): the site's plain page frame, shared by Privacy & terms, Help, the DM screen, joining a table,
// Site admin, 404 and signed-in (#523: seven near-copies). <head> (o.head: head()'s options) with noindex unless
// o.index, home.css and o.css; the top bar with o.back (the Back link by default); o.src's page (its first comment
// dropped) or o.main, then o.tail; the footer, the dice shapes (<symbol>s), o.scripts, home-anim.js.
const BACK = '<a class="btn login toplogin" href="/"><span aria-hidden="true">←</span> {{common.pages.back}}</a>';
const framePage = (file, o) => fs.writeFileSync(out+'/web/'+file, H(head(TITLE(TX(o.title)), o.head)
  + (o.index ? '' : '<meta name="robots" content="noindex">') + ['home.css', ...(o.css || [])].map(c => '<link rel="stylesheet" href="/' + c + '">').join('') + '\n'
  + TOPBAR(o.back ?? BACK) + (o.src ? R(o.src).replace(/<!--[\s\S]*?-->\n?/, '') : o.main) + (o.tail ?? '\n') + (o.noBand ? '<footer class="foot">' + SITE_FOOT_SMALL + '</footer>\n' : SITE_FOOT) + DICE_DEFS
  + (o.scripts || '') + '<script src="/home-anim.js" defer></script>\n</body></html>', file + ' (' + (o.src ? o.src + ', ' : '') + 'tools/build.js)'));
// ── Web app: Privacy & terms ───────────────────────────────────────────────────────────────────────────────
// Privacy & terms: src/legal.html, its texts from src/text/legal.json and the operator details from src/site.json
// ({{site.operator}}…). Values still in [brackets] are placeholders: the build warns but carries on.
{ const site = JSON.parse(R('src/site.json'));
  for (const [k, v] of Object.entries(site)) if (/^\[.*\]$/.test(String(v))) console.warn('⚠️  src/site.json: "' + k + '" is still a placeholder (' + v + '): fill it in before inviting players');
  framePage('legal.html', { title: 'common.pages.legal', head: { url: '/legal', desc: TX('common.pages.legalDescription'), canonical: true }, index: true, src: 'src/legal.html',
    scripts: '<script src="/legal.js" defer></script>' }); }   // web/legal.js: the side menu (#565)
// ── Web app: Help ──────────────────────────────────────────────────────────────────────────────────────────
// /help: how every part of the app works, for players and DMs (src/help.html, texts in src/text/help.json, so the
// text editor can change them). The same frame as Privacy & terms; web/help.js folds the sections, adds the sticky bar and
// makes Back (#helpback) close the tab Help was opened in (every link to Help opens a new tab, #115). The pictures are phone
// screenshots in web/media/help/, taken from the invented test characters by tools/help-shots.js.
framePage('help.html', { title: 'common.pages.help', head: { url: '/help', desc: TX('common.pages.helpDescription'), canonical: true }, index: true, src: 'src/help.html',
  back: '<a class="btn login toplogin" id="helpback" href="/"><span aria-hidden="true">←</span> {{common.pages.back}}</a>', scripts: '<script src="/help.js" defer></script>' });
// ── Web app: the DM screen ─────────────────────────────────────────────────────────────────────────────────
// /dm (src/dm.html + web/dm.js, shared rolling 1c): the same frame as Privacy & terms. Signed-in only (dm.js
// sends anyone else to sign in); not indexed.
framePage('dm.html', { title: 'home.dm.title', head: { url: '/dm' }, css: ['dm.css', 'board-roles.css'], src: 'src/dm.html',
  scripts: '<script src="/pocketbase.umd.js"></script>\n<script src="/foe-icons.js"></script>\n<script src="/acct-prefs.js"></script>\n<script src="/dm-foes.js"></script>\n<script src="/uploader.js"></script>\n<script src="/dm-campimg.js"></script>\n<script src="/board-roles.js"></script>\n<script src="/dm.js"></script>\n<script src="/dm-3d.js" defer></script>\n' });
// ── Web app: joining a table by its Join QR or code (#287) ─────────────────────────────────────────────────
// /map, /map?code=<code> and /map/<code> (server/pocketbase-main.go serves this page there): one box for the table
// code, then the character picker (web/map.js; texts: src/text/server.json → join.*). Signed out it goes through the
// app's own sign-in (/?next=) and comes back. Paths are absolute: the page is also served under /map/. Not indexed.
framePage('map.html', { title: 'server.join.title', head: { url: '/map' },
  main: '<main class="legalmain dmmain"><h1 class="pagetitle">{{server.join.title}}</h1><div id="join" aria-live="polite"><section class="card"><p class="muted">{{server.join.finding}}</p></section></div></main>',
  scripts: '<script src="/pocketbase.umd.js"></script>\n<script src="/map.js"></script>\n' });
// ── Web app: the map-mode board (#238) ────────────────────────────────────────────────────────────────────
// /board/<table id> (server/pocketbase-main.go serves this page there; also /board?t=<table id>): the table's
// battle map (web/board.js + web/board.css, the bottom bar's ‹ › ends when it scrolls in web/board-bar.js (#370), its animations in web/board-anim.js, handouts in web/board-handouts.js + .css (#339), its ruler, pings and drawings in web/board-draw.js (#343), scenes and stickers in web/board-scenes.js + .css (#344), roles' cards and the spectator layout in web/board-roles.js + .css (#292); cards on the map in web/board-cards.js (#697); minis mode for a flat screen in web/board-minis.js + .css (#478); texts in src/text/board.json). Signed-in only, not indexed. Paths are
// absolute, as on sheet.html, since the page is served under /board/. The page shows HP with the sheet's own model:
// board-model.js is src/engine/01-model.js on its own (derive() turns a character's stored data into max HP and
// speed; it reads no page, no S and nothing of the sheet but PACK, given empty here), in one closure, as
// window.BOARD_MODEL = { derive }.
fs.writeFileSync(out+'/web/board-model.js', '// Built by tools/build.js from src/engine/01-model.js. Do not edit.\n(function(){\nconst PACK = {}, CLASS_MODULES = undefined, DATA_V = 0;\n'
  + RJ('src/engine/01-model.js') + '\nwindow.BOARD_MODEL = { derive };\n})();\n');
// /board-grid.js: the grid types' maths (#480), the server's own server/pb_hooks/board_grid.js as it is (window.BOARD_GRID
// there), so the board and the server's turn check count alike
fs.writeFileSync(out+'/web/board-grid.js', R('server/pb_hooks/board_grid.js'));
// /cond-timers.js: the condition timers' arithmetic (#535), the server's own server/pb_hooks/cond_timers.js as it is
// (window.COND_TIMERS there), so the board's ⏳ counts as the server ends timers
fs.writeFileSync(out+'/web/cond-timers.js', R('server/pb_hooks/cond_timers.js'));
// /board-art.js: the art stickers (#562), the server's own server/pb_hooks/board_art.js as it is (window.BOARD_ART there),
// so the Stickers panel offers exactly the keys the server takes; loaded when the DM opens the panel
fs.writeFileSync(out+'/web/board-art.js', R('server/pb_hooks/board_art.js'));
fs.writeFileSync(out+'/web/board.html', H(head(TITLE(TX('board.page.title')), { url: '/board' })+ '<meta name="robots" content="noindex"><link rel="stylesheet" href="/board.css"><link rel="stylesheet" href="/board-handouts.css"><link rel="stylesheet" href="/board-scenes.css"><link rel="stylesheet" href="/board-roles.css"><link rel="stylesheet" href="/board-minis.css">\n'
  + '</head><body class="boardbody">\n<div id="board" class="board"></div>\n'
  + '<script src="/pocketbase.umd.js"></script>\n<script src="/foe-icons.js"></script>\n<script src="/board-model.js"></script>\n<script src="/board-grid.js"></script>\n<script src="/cond-timers.js"></script>\n<script src="/board-handouts.js"></script>\n<script src="/board-scenes.js"></script>\n<script src="/board-roles.js"></script>\n<script src="/board-cards.js"></script>\n<script src="/board.js"></script>\n<script src="/board-anim.js"></script>\n<script src="/board-draw.js"></script>\n<script src="/board-minis.js"></script>\n<script src="/board-bar.js"></script>\n</body></html>', 'board.html (tools/build.js)'));
// ── Web app: Site admin ────────────────────────────────────────────────────────────────────────────────────
// /admin (src/admin.html + web/admin.js): the same frame as the DM screen. For staff (admins and moderators): web/admin.js
// shows its own staff sign-in to everyone; a player's login never opens it. Not indexed.
framePage('admin.html', { title: 'admin.panel.siteAdmin', head: { url: '/admin', noStats: true }, css: ['admin.css'], src: 'src/admin.html',
  scripts: '<script src="/qrcode.js"></script>\n<script src="/admin-previews.js"></script>\n<script src="/admin.js"></script>\n' });   // admin-previews.js: the 🔗 Link previews tab (#546)
// ── Web app: page not found ────────────────────────────────────────────────────────────────────────────────
// The front page's "Try a sample character" picker (<dialog id="try"> in src/landing.html), reused on the 404 page so
// its button opens the picker right there (web/home-anim.js opens it for any link to #try) instead of going to the
// front page first. Taken from landing.html, so the two never drift apart.
const TRY_DIALOG = (R('src/landing.html').match(/<dialog id="try"[\s\S]*?<\/dialog>/) || [''])[0] + '\n';
// 404.html (src/404.html): what server/pocketbase-main.go answers, with status 404, for an address that doesn't exist.
// The same frame as Privacy & terms (top bar, dice behind, footer); not indexed.
framePage('404.html', { title: 'common.pages.notFound', back: '', src: 'src/404.html', tail: TRY_DIALOG });
// /support (src/support.html, #647 point 1, #650): the pledge, then the coffee button and Patreon on the right (primary).
// While common.support.patreon is empty the Patreon button is a line saying its page opens soon.
{ const pat = /^https:\/\//.test(TX('common.support.patreon')), patLabel = TX('common.supportPage.patreon');   // read either way, so the text counts as used
  framePage('support.html', { title: 'common.pages.support', head: { url: '/support', desc: TX('common.pages.supportDescription'), canonical: true }, index: true, noBand: true,
    main: R('src/support.html').replace(/<!--[\s\S]*?-->\n?/, '').replace('<!--PATREON-->', (pat ? '' : '<p class="muted">{{common.supportPage.soon}}</p>\n    ')
      + '<div class="lostbtns"><a class="btn coffee" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener">{{common.footer.coffee}}</a>'
      + (pat ? ' <a class="btn primary" href="{{attr:common.support.patreon}}" target="_blank" rel="noopener">' + patLabel + '</a>' : '') + '</div>\n    ' + FOOT_WHO) }); }
// ── Web app: the plain-text pages (#650, project doc claude/agent-landing-spec.md) ──────────────────────────
// One source, src/text/agents.json (the text editor's "Plain-text pages"), makes: /agents (plain HTML, no scripts,
// under 30 KB), /agents.md and /index.md (the same text as markdown), /faq (the questions and how-tos in the site's
// own frame, with FAQPage data) and /llms.txt. A section's keys pick its shape: h the heading, p1… paragraphs, li1…
// a list, *Q/*A question and answer, phoneH/dmH a how-to and its numbered steps. The build stops if /agents says
// anything the source doesn't hold (the facts check below) or grows past 30 KB. Nothing here is addressed to an AI.
(() => {
  const t = TEXTS.agents.data, html = k => textErr(() => TEXT.fillOne(TEXTS, 'agents.' + k, 'html', {}, USED));
  const plain = k => html(k).replace(/<[^>]*>/g, '').replace(/ |&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const link = s => s.replace(/https:\/\/[^\s<]+[^\s<.,)]|[\w.+-]+@dungeontracker\.com/g, u => '<a href="' + (u.includes('@') ? 'mailto:' : '') + u + '">' + u + '</a>');
  const SITE_URL = 'https://dungeontracker.com', ORDER = ['what', 'who', 'notFit', 'today', 'start', 'compare', 'price', 'privacy', 'howto', 'faq', 'contact'];
  const STEPS = new Set(['start']);   // numbered lists
  const keys = (s, re) => Object.keys(t[s]).filter(k => re.test(k));
  const faqs = keys('faq', /Q$/).map(q => q.slice(0, -1));
  // each section as [kind, ...] blocks: ['h2', text], ['p', text], ['ul'|'ol', [texts]], ['h3', text]; text keys only
  const blocks = s => { const b = [['h2', s + '.h']];
    if (s === 'faq') faqs.forEach(q => b.push(['h3', s + '.' + q + 'Q'], ['p', s + '.' + q + 'A']));
    else if (s === 'howto') ['phone', 'dm'].forEach(w => b.push(['h3', s + '.' + w + 'H'], ['ol', keys(s, new RegExp('^' + w + '\\d$')).map(k => s + '.' + k)]));
    else { keys(s, /^p\d$/).forEach(k => b.push(['p', s + '.' + k])); const li = keys(s, /^li\d$/).map(k => s + '.' + k); if (li.length) b.push([STEPS.has(s) ? 'ol' : 'ul', li]); }
    return b; };
  const updated = t.page.updated;
  const faqLd = { '@type': 'FAQPage', mainEntity: faqs.map(q => ({ '@type': 'Question', name: plain('faq.' + q + 'Q'), acceptedAnswer: { '@type': 'Answer', text: plain('faq.' + q + 'A') } })) };
  // HTML of the given sections (h2/h3 levels shifted by lift: /faq drops the section heading)
  const body = (secs, skipH2) => secs.flatMap(blocks).filter(([k]) => !(skipH2 && k === 'h2')).map(([k, v]) => k === 'ul' || k === 'ol'
    ? '<' + k + '>' + v.map(x => '<li>' + link(html(x)) + '</li>').join('') + '</' + k + '>' : '<' + k + '>' + link(html(v)) + '</' + k + '>').join('\n');
  const md = '# ' + plain('page.title') + '\n\n_' + plain('page.updatedLabel') + ': ' + updated + '_\n\n' + ORDER.flatMap(blocks).map(([k, v]) =>
    k === 'h2' ? '## ' + plain(v) : k === 'h3' ? '### ' + plain(v) : k === 'p' ? plain(v)
      : v.map((x, i) => (k === 'ol' ? (i + 1) + '. ' : '- ') + plain(x)).join('\n')).join('\n\n') + '\n\n---\n\n' + H('{{common.footer.fcp}} {{common.footer.fan}}', 'agents.md (tools/build.js)').replace(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g, '[$2]($1)').replace(/\u00a0|&nbsp;/g, ' ').replace(/&amp;/g, '&') + '\n';
  const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="text-scale" content="scale">'
    + '<title>' + html('page.title') + '</title><meta name="description" content="' + TX('agents.page.description') + '">'
    + '<link rel="canonical" href="' + SITE_URL + '/agents"><link rel="alternate" type="text/markdown" href="/agents.md"><link rel="icon" href="/favicon.png?v=7" type="image/png">'
    + '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=6"><meta name="apple-mobile-web-app-title" content="' + TX('common.app.shortName') + '"><meta name="theme-color" content="#0C141C">'   // the same install tags as every page (install-ua)
    + '<link rel="stylesheet" href="/fonts/fonts.css">'   // every page with the shared head links it (ownfontstest); no font is drawn, so none downloads
    + '<style>body{max-width:44rem;margin:0 auto;padding:1.5rem 1rem 3rem;font:1.0625rem/1.55 system-ui,sans-serif;color:#1d1d1f;background:#fff}'
    + 'h1{font-size:1.6rem;line-height:1.25}h2{margin-top:2rem}h3{font-size:1.05rem;margin:1.25rem 0 .25rem}a{color:#0b57a4}footer{margin-top:2.5rem;font-size:.875rem;color:#555}'
    + '@media (prefers-color-scheme:dark){body{color:#e9e6e0;background:#111418}a{color:#8cc4ff}footer{color:#aaa}}</style>\n' + appLd() + '</head><body><main>\n'
    + '<h1>' + html('page.title') + '</h1>\n<p>' + html('page.updatedLabel') + ': <time datetime="' + updated + '">' + updated + '</time></p>\n' + body(ORDER)
    + '\n</main><footer><p>' + H('{{common.footer.fcp}} {{common.footer.fan}}', 'agents.html (tools/build.js)') + '</p></footer></body></html>\n';
  // the facts check: every piece of text on /agents is in the source (src/text/agents.json) or the footer notice
  const corpus = Object.keys(t).filter(s => s !== '_about').flatMap(s => Object.keys(t[s]).map(k => plain(s + '.' + k))).join('\n')
    + '\n' + plain('page.updatedLabel') + ': ' + updated + '\n' + H('{{common.footer.fcp}} {{common.footer.fan}}', 'agents check').replace(/<[^>]*>/g, '\n').replace(/\u00a0|&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const strays = page.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, '\n').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/ |&nbsp;/g, ' ')
    .split('\n').map(s => s.trim()).filter(s => s && !corpus.includes(s));
  if (strays.length) throw new Error('/agents says what src/text/agents.json doesn\'t hold: ' + JSON.stringify(strays.slice(0, 5)));
  if (Buffer.byteLength(page) > 30000) throw new Error('/agents is ' + Buffer.byteLength(page) + ' bytes: keep it under 30 KB');
  fs.writeFileSync(out + '/web/agents.html', page);
  fs.writeFileSync(out + '/web/agents.md', md); fs.writeFileSync(out + '/web/index.md', md);
  fs.writeFileSync(out + '/web/llms.txt', '# Dungeon Tracker (dungeontracker.com)\n\n> ' + plain('page.description') + '\n\n- [Facts in plain text](' + SITE_URL + '/agents.md)\n- ['
    + plain('page.faqTitle') + '](' + SITE_URL + '/faq)\n- [Help](' + SITE_URL + '/help)\n');
  framePage('faq.html', { title: 'agents.page.faqTitle', head: { url: '/faq', desc: TX('agents.page.faqDescription'), canonical: true }, index: true,
    main: '<main class="legalmain"><h1 class="pagetitle">{{agents.page.faqTitle}}</h1>\n' + body(['faq'], true).replace(/h3>/g, 'h2>') + '\n<h2>{{agents.howto.h}}</h2>\n' + body(['howto'], true) + '\n</main>',
    tail: '\n<script type="application/ld+json">' + JSON.stringify(Object.assign({ '@context': 'https://schema.org' }, faqLd)).replace(/</g, '\\u003c') + '</script>\n' });
})();
// ── Web app: after a Google / Apple / Discord / Twitch sign-in ──────────────────────────────────────────────────────
// signed-in.html (src/signed-in.html + web/signed-in.js): where the sign-in pop-up (a new tab on phones) lands, instead of
// PocketBase's dashboard page behind the password prompt (server/pocketbase-main.go). The 404 page's frame; not indexed.
framePage('signed-in.html', { title: 'common.pages.signedIn', back: '', src: 'src/signed-in.html', tail: '', scripts: '<script src="/signed-in.js"></script>\n' });
// ── Server hooks ───────────────────────────────────────────────────────────────────────────────────────────
// server/pb_hooks with their texts (emails, messages players see) filled in → dist/pb_hooks, which the Dockerfile and
// tools/devserver.sh give PocketBase. Only .js files have markers; anything else is copied as it is.
fs.rmSync(out+'/pb_hooks', { recursive: true, force: true }); fs.mkdirSync(out+'/pb_hooks', { recursive: true });
for (const f of fs.readdirSync(path.join(__dirname,'..','server','pb_hooks')))
  fs.writeFileSync(out+'/pb_hooks/'+f, f.endsWith('.js') ? RJ('server/pb_hooks/'+f) : R('server/pb_hooks/'+f));
// sheet_model.js: the same model as the board page's board-model.js (src/engine/01-model.js, PACK empty), as a module
// the hooks require(), so the server knows a character's max HP the way the sheet does (#252: the DM's HP route and
// the board's party summary, board_hooks.js). Not a hook file (no .pb.js).
fs.writeFileSync(out+'/pb_hooks/sheet_model.js', '// Built by tools/build.js from src/engine/01-model.js. Do not edit.\n(function(){\nconst PACK = {}, CLASS_MODULES = undefined, DATA_V = 0;\n'
  + RJ('src/engine/01-model.js') + '\nmodule.exports = { derive };\n})();\n');
// The texts the Go side shows (server/pocketbase-main.go: serverTexts, read at start from the hooks folder): the
// sign-in code tries moved there from account.pb.js (8 Nov 2026), the viewers' note in place of paid rules text (server/rules_text.go, #32), the own-portrait messages (server/portrait.go, #83), the feedback-screenshot ones (server/feedback_shots.go, #188), the map-mode map uploads (server/board_maps.go), the JS gate's busy answer (server/js_gate.go, #213) and the realtime guard's refusals (server/realtime_guard.go, #230). Plain text; a key here must be one Go knows.
{ const plain = k => textErr(() => TEXT.fillOne(TEXTS, k, 'plain', {}, USED));
  fs.writeFileSync(out+'/pb_hooks/go-texts.json', JSON.stringify({ codeGone: plain('server.account.codeGone'), tooManyWrongCodes: plain('server.account.tooManyWrongCodes'), busy: plain('server.ddb.lotsOfPlayersAre'), liveTooMany: plain('server.live.tooMany'), liveNotHere: plain('server.live.notHere'), rulesOwnerOnly: plain('server.ddb.rulesOwnerOnly'),
    ...Object.fromEntries(['tooBig', 'noFile', 'type', 'pixels', 'busy', 'onlyHere'].map(k => ['portrait' + k[0].toUpperCase() + k.slice(1), plain('server.portrait.' + k)])),
    ...Object.fromEntries(['tooBig', 'many', 'rate', 'onlyHere'].map(k => ['shot' + k[0].toUpperCase() + k.slice(1), plain('server.shots.' + k)])),
    ...Object.fromEntries(['tooBig', 'full', 'onlyHere'].map(k => ['art' + k[0].toUpperCase() + k.slice(1), plain('server.art.' + k)])),
    mapTooBig: plain('server.board.mapTooBig'), mapFull: plain('server.board.mapFull'), vttBad: plain('server.board.vttBad'), vttBig: plain('server.board.vttBig'), foePicTooBig: plain('server.board.foePicTooBig'),
    handoutFull: plain('server.board.handoutFull'), handoutQuota: plain('server.board.handoutQuota'), stickerFull: plain('server.board.stickerFull'), npcGone: plain('server.npc.gone'), noteTags: plain('server.ddb.notesCanTContain'), npcChanged: plain('server.npc.changed') }, null, 1) + '\n'); }
// ── The text editor's settings ─────────────────────────────────────────────────────────────────────────────
// dist/web/cms-config.yml: what the text editor (edit.dungeontracker.com) shows, from the text files and their labels
// (tools/text.js). Written after every source is filled, so USED knows which markup each text takes. A static file of
// the staging app; the service worker never keeps it (stamp leaves it out of FILES).
fs.writeFileSync(out+'/web/cms-config.yml', TEXT.cmsConfig(TEXTS, USED));
// dist/text-used.json (not served): which keys the build used and as what markup, and the JavaScript files it filled,
// for tools/test/text-check.js (a key no code uses fails there, so the editor never shows a text that does nothing).
fs.writeFileSync(out+'/text-used.json', JSON.stringify({ used: Object.fromEntries([...USED].map(([k, v]) => [k, [...v].sort()])), js: [...FILLED].sort() }, null, 1) + '\n');
require('./modules.js').build({ out });   // optional private modules (#651, tools/modules.js); none in the public build
await minifyWeb(out + '/web');
stamp(out + '/web');
await precompress(out + '/web');
console.log('built web');
}

// syncStatic(src, dst): mirrors a static asset folder (art/, item-art/, media/, fonts/) incrementally so warm builds
// skip unchanged files and cold builds hardlink immutable binaries instead of copying ~95 MB. Stale entries are removed.
function syncStatic(src, dst) {
  const IMMUTABLE_BIN = /\.(?:webp|png|jpe?g|gif|ico|woff2|mp4|webm)$/;
  fs.mkdirSync(dst, { recursive: true });
  const keep = new Set();
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    keep.add(e.name);
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) { try { if (!fs.statSync(d).isDirectory()) fs.rmSync(d, { force: true }); } catch (_) {} syncStatic(s, d); continue; }
    const ss = fs.statSync(s);
    let ds; try { ds = fs.statSync(d); } catch (_) {}
    // .css files are minified in place by minifyWeb, so always refresh them from source
    if (!e.name.endsWith('.css') && ds && !ds.isDirectory() && ((ds.dev === ss.dev && ds.ino === ss.ino) || (ds.size === ss.size && Math.trunc(ds.mtimeMs) === Math.trunc(ss.mtimeMs)))) continue;
    if (ds) fs.rmSync(d, { recursive: true, force: true });
    if (IMMUTABLE_BIN.test(e.name)) {
      try { fs.linkSync(s, d); continue; } catch (_) {}
    }
    fs.copyFileSync(s, d);
    fs.utimesSync(d, ss.atime, ss.mtime);
  }
  for (const e of fs.readdirSync(dst)) if (!keep.has(e)) fs.rmSync(path.join(dst, e), { recursive: true, force: true });
}

// walk(d): every file under folder d, for precompress and minifyWeb
function walk(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); }

// ── Brotli copies ──────────────────────────────────────────────────────────────────────────────────────────
// precompress(W): next to each text file of the built web app (scripts, styles, pages, JSON, SVG, the manifest) of
// 1 KB or more, <file>.br: the same bytes compressed with brotli at its best setting. server/pocketbase-main.go
// (serveBrotli) sends it to browsers that take brotli (every current one), and the live site's Caddy passes an answer
// that's already compressed through as it is. Brotli at its best is a fifth smaller than the zstd Caddy makes on the
// fly (engine 196 → 155 KB; a first visit to a sheet ~100 KB less: speed review, 8 Nov 2026), and costs the server
// nothing per request. Too slow to do per request, so it's done here, once per build. Runs last, after stamp() has
// written its tags and the service worker, so every copy matches its file; stale copies are removed first. A copy
// that isn't at least 5 % smaller isn't kept. Not in the service worker's list (stamp leaves out *.br).
// The best setting takes a few seconds for the whole app, so each result is kept in dist/brcache/ by the content's
// hash: a build only compresses what changed (the cache keeps only what this build used).
async function precompress(W) {
  const zlib = require('zlib'), brotli = promisify(zlib.brotliCompress);
  const TEXTY = /\.(?:js|css|html|json|svg|webmanifest|txt|xml)$/, CACHE = path.join(__dirname, '..', 'dist', 'brcache');
  const jobs = [];
  for (const f of walk(W)) {
    if (f.endsWith('.br')) fs.rmSync(f);
    else if (TEXTY.test(f)) jobs.push(f);
  }
  fs.mkdirSync(CACHE, { recursive: true });
  const used = new Set(), pending = [], inFlight = new Map();
  for (const f of jobs) {
    const b = fs.readFileSync(f); if (b.length < 1024) continue;
    const key = createHash('sha1').update(b).digest('hex') + '.br', c = path.join(CACHE, key); used.add(key);
    let z; try { z = fs.readFileSync(c); } catch (_) {}
    if (z) { if (z.length <= b.length * 0.95) fs.writeFileSync(f + '.br', z); }
    else pending.push({ f, b, key, c });
  }
  // Largest files first so one big file doesn't run alone at the tail end
  pending.sort((a, b) => b.b.length - a.b.length);
  let next = 0;
  const workers = Math.min(pending.length, Math.max(2, os.cpus().length));
  const compress = item => {
    let p = inFlight.get(item.key);
    if (!p) {
      p = brotli(item.b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: item.b.length, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT } })
        .then(z => (fs.writeFileSync(item.c, z), z));
      inFlight.set(item.key, p);
    }
    return p;
  };
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < pending.length) {
      const item = pending[next++];
      const z = await compress(item);
      if (z.length <= item.b.length * 0.95) fs.writeFileSync(item.f + '.br', z);
    }
  }));
  // only a full build tidies the cache (a --stamp run on a copy uses just part of it)
  if (path.resolve(W) === path.join(__dirname, '..', 'dist', 'web')) for (const k of fs.readdirSync(CACHE)) if (!used.has(k)) fs.rmSync(path.join(CACHE, k));
}

// ── Minifying ──────────────────────────────────────────────────────────────────────────────────────────────
// minifyWeb(W): every JavaScript and CSS file of the built web app, minified in place with esbuild (whitespace, comments,
// local names), so a phone downloads about a third of it. The sources stay as they are (readable, commented); the
// Left alone: the two vendored
// libraries that come minified (pocketbase.umd, three.min) and sw.js (written later by stamp, which minifies it). qrcode.js is minified
// here; legalComments 'inline' keeps its /*! MIT notice (its licence asks for it), and nothing else of ours has one. No source maps: the code is in the repository.
// Top-level names are kept (esbuild doesn't rename them in a plain script): the engine's files share one global scope
// (themes → classes → pack → main), and the tests read globals such as S and DATA by name.
// The ASSET_V markers (/*__ASSET_V__*/{…}, filled in by stamp, also on an already built copy: --stamp) are comments,
// which minifying would drop, so each is swapped for a placeholder name first and put back after.
async function minifyWeb(W) {
  let esbuild; try { esbuild = require('esbuild'); } catch (_) { console.error('❌ esbuild is missing: run npm ci (it minifies the web app)'); process.exit(1); }
  const MARK = /\/\*__ASSET_V__\*\/\{[^}]*\}/g, HOLD = '__ASSET_V_HOLD__';
  const js = [], css = [];
  for (const f of walk(W)) {
    if (f.endsWith('.js') && !/(?:^|\/)(?:pocketbase\.umd|three\.min|sw)\.js$/.test(f)) js.push(f);
    else if (f.endsWith('.css')) css.push(f);
  }
  // the style sheets too (1 Nov 2026: a third less to download after compression, ~25 KB on a first visit); the
  // hand-written sources stay readable in src/ and web/, and tools/css-check.js lints those, not these
  try {
    await Promise.all([
      ...js.map(async f => {
        const src = fs.readFileSync(f, 'utf8'), marks = src.match(MARK) || [];
        const res = await esbuild.transform(src.replace(MARK, HOLD), { loader: 'js', minify: true, legalComments: 'inline', charset: 'utf8' });
        let i = 0; const code = res.code.replace(new RegExp(HOLD, 'g'), () => marks[i++]);
        if (i !== marks.length) throw new Error('minify: ' + path.relative(W, f) + ' lost an ASSET_V marker');
        fs.writeFileSync(f, code);
      }),
      ...css.map(async f => {
        const res = await esbuild.transform(fs.readFileSync(f, 'utf8'), { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' });
        fs.writeFileSync(f, res.code);
      }),
    ]);
  } catch (e) { console.error('❌ ' + e.message); process.exit(1); }
}

// ── Content hashes and the service worker ──────────────────────────────────────────────────────────────────
// stamp(W): the last step of a build, on the web app in directory W (dist/web, or a copy of it: --stamp).
//   1. ASSET_V: the content hash of each file loaded by script (DYNAMIC) goes into the scripts that load them (sheet-boot.js,
//      try-boot.js, feedback.js), in place of the map after their __ASSET_V__ marker.
//   2. The pages' <script src>/<link href> get ?v=<content hash of that file>: a changed file gets a new address (the
//      browser and the service worker can't hand a page an older copy), an unchanged one keeps it from build to build.
//   3. sw.js (from web/sw.template.js) gets FILES, [path, hash] for every file it may cache plus a third element for
//      the app shell (SHELL: the group mask), and VERSION, a hash of that list. Not in FILES: sw.js itself, the videos
//      (media/*.mp4: streamed with range requests, never cached), cms-config.yml (the text editor's
//      settings: always fresh from the server) and the board's art (art/: ~25 MB of tokens, tiles, props and effects,
//      #562; the browser's own cache keeps what a board used). Pages are listed at their addresses (#526): index.html as "/", dm.html as
//      "/dm" (the server serves x.html at /x).
// Hash = the first 10 hex digits of the file's sha1; the service worker checks the same of what it saves.
// Every step re-runs cleanly on its own output (the map and the tags are replaced, not added).
function stamp(W) {
  // The app shell: what the service worker keeps ready, so the home page and a sheet open with no connection. Since #24
  // (11 Nov 2026) a first visit saves only the files its page used (fonts included only when drawn with) plus the
  // every-page group's other files; a deploy re-downloads a changed shell file only when this device held it
  // (pattern per group, paths relative to dist/web), in three groups (the mask in FILES, see web/sw.template.js):
  //   3 every page: the <head> files, the default look's fonts, and sheet.html with its boot script and styles, so
  //     any sheet address opens offline (and says so when this device has no copy of that sheet)
  //   1 the home page: its page, script, styles and the front page's dice tray (a phone that only opens shared sheet
  //     links never downloads it)
  //   2 a sheet: the engine and the bare pack (550 KB of engine a front-page visitor doesn't need); the other packs
  //     are saved the first time they're used.
  // Everything else is saved the first time it's used (three.js, the other looks' fonts, latin-ext fonts, items.json,
  // try-out data, icons, artwork) and kept across builds while unchanged.
  // Every script and stylesheet the home page and sheet.html load by tag must be in its page's groups: stamp() stops
  // otherwise.
  const ALL = 3, HOME = 1, SHEET = 2;
  const SHELL = [
    [ALL, /^sheet\.html$/],                                                // every sheet address
    [ALL, /^(?:sw-register|feedback|home-anim|icons|stats|error-report|hovertip)\.js$|^icons\.(?:css|svg)$|^engine\/(?:theme|skins)\.css$|^fonts\/fonts\.css$/],   // every page's <head> (+ the icon sprite)
    [ALL, /^pocketbase\.umd\.js$|^sheet-boot\.js$|^sheet\.css$/],          // sheet.html's own scripts (pocketbase: the home page's too)
    [HOME, /^index\.html$|^index\.js$|^(?:home|landing)\.css$/],   // the home page (home-dice.js: saved when the tray first loads it, #533)
    [SHEET, /^engine\/(?:app\.css|themes\.js|classes\.js|main\.js)$|^packs\/bare\.js$/],   // a sheet: engine, the pack everyone gets
    // the engine's on-demand parts (3D dice, sounds, dice maker): saved the first time they're used, like the rest, but
    // as shell files a device that used them gets the new build's copy with the update, so they keep working offline
    [SHEET, /^engine\/(?:dice3d|sounds|dice-maker)\.js$/],
    // the default (pirate) look's fonts, latin only (latin-ext loads only for letters outside it): Pirata One,
    // Alegreya SC 500/700 ("Tracker": DT Wordmark, its italic 500 cut to those letters), Alegreya 400/500/700 (+ italic 400/500), IBM Plex Mono 500/700 (--f-* in src/theme.css)
    [ALL, /^fonts\/wordmark-italic-500\.woff2$|^fonts\/(?:pirata-one-400|alegreya-sc-(?:500|700)|alegreya-(?:400|500|700)|alegreya-italic-(?:400|500)|ibm-plex-mono-(?:500|700))-latin\.woff2$/],
  ];
  const hashes = new Map();
  const hashOf = rel => { let h = hashes.get(rel); if (!h) hashes.set(rel, h = createHash('sha1').update(fs.readFileSync(path.join(W, rel))).digest('hex').slice(0, 10)); return h; };
  // Skip art/ early: none of DYNAMIC, SHELL, page tags, or sw.js FILES include it (#562)
  const files = [], walk = d => fs.readdirSync(path.join(W, d), { withFileTypes: true }).forEach(e => { const rel = d ? d + '/' + e.name : e.name;
    if (e.isDirectory()) { if (rel !== 'art') walk(rel); } else files.push(rel); });
  walk(''); files.sort();
  // 1. the map of script-loaded files (uploader.js: the one picture uploader the upload dialogs load, #294)
  const DYNAMIC = /^(?:engine\/[^/]+\.js|packs\/[^/]+\.js|trial\/[^/]+\.json|items\.json|monsters-20\d\d\.json|npc-roles\.json|spell-areas\.json|(?:monster|npc|item)-icons\/index\.json|board-fx\.(?:js|css)|board-art\.js|board-walls\.(?:js|css)|bg-remove\.(?:js|css)|token-frame\.js|token-icons\.svg|feedback\.css|icons\.svg|three\.min\.js|dm-dice\.js|home-dice\.js|uploader\.js)$/, MARK = /\/\*__ASSET_V__\*\/\{[^}]*\}/;
  const map = {}; files.filter(f => DYNAMIC.test(f)).forEach(f => { map['/' + f] = hashOf(f); });
  const stampV = (f, obj) => { const p = path.join(W, f), src = fs.readFileSync(p, 'utf8');
    if (!MARK.test(src)) throw new Error(f + ': the ASSET_V marker is missing (tools/build.js fills in the map after it)');
    fs.writeFileSync(p, src.replace(MARK, '/*__ASSET_V__*/' + JSON.stringify(obj))); hashes.delete(f); };
  for (const f of ['sheet-boot.js', 'try-boot.js', 'dm-foes.js', 'dm-3d.js', 'board.js', 'foe-icons.js']) stampV(f, map);
  // dm.js gets only the tab scripts it loads at the tab's first open (#787)
  stampV('dm.js', { '/dm-journal.js': hashOf('dm-journal.js'), '/dm-npcs.js': hashOf('dm-npcs.js'), '/dm-items.js': hashOf('dm-items.js'), '/dm-find.js': hashOf('dm-find.js') });
  // home-anim.js, icons.js and feedback.js run on every page, so each gets only the file(s) it loads (#533)
  stampV('home-anim.js', { '/three.min.js': map['/three.min.js'], '/home-dice.js': map['/home-dice.js'] });
  stampV('icons.js', { '/icons.svg': map['/icons.svg'] });
  stampV('feedback.js', { '/feedback.css': map['/feedback.css'] });
  // 2. fonts and media in CSS (before HTML hashes the CSS files), then the pages' tags (a missing file stops the build)
  const ASSET = /(["'(\s,])\/((?:fonts\/[^"'?#\s,)]+\.woff2|media\/[^"'?#\s,)]+\.(?:webp|webm|mp4|jpg|png|vtt)))(?:\?v=[^"'?#\s,)]*)?/g;
  const stampAssets = s => s.replace(ASSET, (m, pre, rel) => pre + '/' + rel + '?v=' + hashOf(rel));
  for (const css of ['fonts/fonts.css', 'home.css', 'landing.css']) { const f = path.join(W, css);
    if (fs.existsSync(f)) { fs.writeFileSync(f, stampAssets(fs.readFileSync(f, 'utf8'))); hashes.delete(css); } }
  const TAG = /(<(?:script|link)\b[^>]*?\b(?:src|href)=")\/([^"?#]+\.(?:js|css))(?:\?v=[0-9a-f]*)?"/g;
  for (const page of ['index.html', 'sheet.html', 'legal.html', 'help.html', 'support.html', 'faq.html', 'try.html', '404.html', 'signed-in.html', 'dm.html', 'admin.html', 'board.html', 'map.html', 'tablet.html']) { const f = path.join(W, page);
    let html = fs.readFileSync(f, 'utf8');
    if (page === 'index.html' || page === 'help.html') html = stampAssets(html);   // a picture taken again shows at once, not after a day
    fs.writeFileSync(f, html.replace(TAG, (m, a, rel) => a + '/' + rel + '?v=' + hashOf(rel) + '"')); hashes.delete(page); }
  // 3. the service worker's file list, after checking the shell is complete: each page's tags are in its groups
  const shell = f => (SHELL.find(([, re]) => re.test(f)) || [0])[0];
  for (const [, re] of SHELL) if (!files.some(f => re.test(f))) throw new Error('sw: no file matches ' + re + ' (SHELL in tools/build.js)');
  for (const [page, g] of [['index.html', HOME], ['sheet.html', SHEET]]) for (const m of fs.readFileSync(path.join(W, page), 'utf8').matchAll(TAG))
    if (!(shell(m[2]) & g)) throw new Error('sw: ' + page + ' loads /' + m[2] + ', which is not in its app shell groups (SHELL in tools/build.js)');
  const list = files.filter(f => f !== 'sw.js' && f !== 'cms-config.yml' && !/^media\/.*\.(?:webm|mp4)$/.test(f) && !f.endsWith('.map') && !f.endsWith('.br') && !f.startsWith('art/'))
    .map(f => [f === 'index.html' ? '/' : '/' + f.replace(/^([a-z0-9-]+)\.html$/, '$1'), hashOf(f)].concat(shell(f) ? [shell(f)] : []));
  const version = createHash('sha1').update(JSON.stringify(list)).digest('hex').slice(0, 12);
  // sw.js changes on every deploy, so every returning visitor downloads it again: minified like the rest (#786, about
  // -3 KB brotli). Its VERSION / FILES line stays exactly as written (e2e-sw.js and polish/sw-week.js read it by regex);
  // the comments above it go, the code below it is minified.
  const tpl = R('web/sw.template.js'), LINE = "const VERSION = '__VERSION__', FILES = /*__FILES__*/[];\n", at = tpl.indexOf(LINE);
  if (at < 0) throw new Error('web/sw.template.js: the VERSION / FILES line changed; update stamp() in tools/build.js');
  const body = require('esbuild').transformSync(tpl.slice(at + LINE.length), { loader: 'js', minify: true, legalComments: 'none', charset: 'utf8' }).code;   // (not textErr: --stamp runs before it's defined)
  fs.writeFileSync(path.join(W, 'sw.js'), LINE.replace('__VERSION__', version).replace('/*__FILES__*/[]', JSON.stringify(list)) + body);
}
