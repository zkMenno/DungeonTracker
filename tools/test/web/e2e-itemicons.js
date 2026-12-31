// Item icons in the sheet's Gear tab (#332; the drawings from #331, tools/art/icon_art_items.py through
// tools/art/icons.py, built to /item-icons/; the engine's §11 itemIcon / paintItemIcons). Why: at the table a player
// scans their gear for "the potion" or "the rope"; a small drawing in the item's colour, with a ring in its rarity's
// colour on magic items, finds it faster than reading every name. The Gear tab must open as fast as before, a phone
// must fetch only the drawings its own gear uses, and an item with no drawing (a custom item) shows nothing new.
// Corwin (900000001, 28 items) on a phone (390 × 844): times the Gear tab (opening it, and the whole sheet's redraw
// that writes it), then checks his rows: the dagger, spear, bow, rope, potion and others show their drawing; the
// names D&D Beyond writes differently ("Leather", "Hooded Lantern", "Traveler's Clothes", "Ball Bearings") find
// theirs; the Potion of Healing has its rarity ring. Pip (900000002) on a second phone: his custom "Rod of the Pact
// Keeper" (in Favourites and gifts) shows no icon and no broken one; pinning the Eversmoking Bottle puts it in that
// card with its drawing and its uncommon (green) ring. Each phone fetches only its own items' drawings.
// Paintings (#621, Menno 2 Dec: "Add these images to all items … let me click the image to see the higher resolution
// version", and D&D Beyond's rarity colours): an item with a painting (web/item-art/) shows it instead of the drawing,
// as a button that opens it big (Escape and a tap close it, focus back on the row); a name is in its rarity's colour
// (Pip's uncommon bottle green, a plain Dagger not); the Combat tab's weapons and the ➕ Add item list show theirs too.
// H13-1 / H13-3 (Menno, 8 Dec): no token in the Gear rows or on the Combat tab's weapons any more ("only show these art
// assets on the tooltip"): an item's painting is in its tooltip, as the button that opens the big one, and the rows'
// drawings aren't fetched; the ➕ Add item list keeps its pictures.
// Screenshots: itemicons-390-light.png, itemicons-390-dark.png, itemicons-pip-favs.png, itemicons-zoom.png,
// itemicons-combat.png, itemicons-picker.png in $OUT.
// Prints: "TIME gear tab open … ms, sheet redraw … ms" (medians) for the Ready issue's before and after.
// Run: node tools/test/web/e2e-itemicons.js [server URL], or through bash tools/verify.sh e2e-itemicons.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, ddb) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    p.got = {};
    p.art = new Set(); p.on('response', async r => { const u = new URL(r.url()); if (u.pathname.startsWith('/item-art/')) p.art.add(u.pathname); if (!u.pathname.startsWith('/item-icons/')) return;
      try { p.got[u.pathname] = (await r.body()).length; } catch (_) { p.got[u.pathname] = -1; } });
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + ddb); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    return p;
  };
  // the rows of the Gear tab: name, whether a token shows in it (none since H13-1, Menno 8 Dec: "only show these art
  // assets on the tooltip"), the name's colour and rarity class
  const rows = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item')].map(r => {
    const n = r.querySelector('.iname');
    return { name: n ? n.textContent : '', fav: !!r.closest('.gearfavs'), icon: !!r.querySelector('.itic'), col: n ? getComputedStyle(n).color : '', rar: n ? (/rar-([a-z-]+)/.exec(n.className) || [, ''])[1] : '' };
  }));
  // an item's tooltip token (by name, from its Gear row): its src, loaded or broken, and whether it's the zoom button
  const tipArt = (p, n) => p.evaluate(async n => { const x0 = document.querySelector('#bubble .bclose'); if (x0) { x0.click(); await new Promise(f => setTimeout(f, 250)); }
    const r = [...document.querySelectorAll('[data-panel="gear"] .item')].find(x => x.querySelector('.iname') && x.querySelector('.iname').textContent === n); if (!r) return null;
    r.scrollIntoView({ block: 'center' }); r.querySelector('.iname').click();
    for (let k = 0; k < 40 && !document.querySelector('#bubble'); k++) await new Promise(f => setTimeout(f, 100));
    const im = document.querySelector('#bubble img.btok'); if (im && !im.complete) await new Promise(f => { im.onload = im.onerror = f; setTimeout(f, 4000); });
    const out = im ? { art: im.getAttribute('src'), zoom: !!im.closest('button.bzoom[data-zoom]'), broken: im.complete && im.naturalWidth === 0 } : { art: '', zoom: false, broken: false };
    return out; }, n);
  const median = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

  const a = await make('iia' + t + '@example.test', '900000001');   // Corwin
  await a.evaluate(() => showTab('combat'));
  // timing: opening the tab (showTab and the layout it causes) and the redraw that writes every panel, 15 times each
  const time = await a.evaluate(() => {
    const open = [], draw = [];
    for (let k = 0; k < 15; k++) { showTab('combat'); document.body.offsetHeight; const s = performance.now(); showTab('gear'); document.body.offsetHeight; open.push(performance.now() - s); }
    for (let k = 0; k < 15; k++) { const s = performance.now(); renderPage(); document.body.offsetHeight; draw.push(performance.now() - s); }
    return { open, draw };
  });
  console.log('TIME gear tab open ' + median(time.open).toFixed(1) + ' ms, sheet redraw ' + median(time.draw).toFixed(1) + ' ms (medians of 15, Corwin, 28 items)');
  const r = await rows(a), by = n => r.find(x => x.name === n) || {};
  ok('no Gear row shows an item token (H13-1)', r.length > 10 && !r.some(x => x.icon), r.filter(x => x.icon));
  const tips = {};
  for (const n of ['Dagger', 'Spear', 'Shortbow', 'Shortsword', 'Rope', 'Crowbar', 'Potion of Healing', 'Backpack', 'Leather', 'Hooded Lantern'])
    if (by(n).name) tips[n] = await tipArt(a, n);
  await a.evaluate(() => (document.querySelector('#bubble .bclose') || { click() {} }).click());
  const painted = Object.entries(tips).filter(([, x]) => x && x.art && !x.broken);
  ok('most of Corwin\'s item tooltips show their painting (#506), each a button that opens it big (H13-3)', painted.length >= 6 && painted.every(([, x]) => x.zoom && /^\/item-art\/[a-z0-9-]+\.webp\?v=[0-9a-f]{10}$/.test(x.art)), tips);
  ok('no tooltip shows a broken picture', !Object.values(tips).some(x => x && x.broken), tips);
  ok('a plain Dagger keeps the ink colour (no rarity class)', !by('Dagger').rar, by('Dagger'));
  ok('Corwin\'s phone fetched no row drawings, only the index', Object.keys(a.got).every(u => u === '/item-icons/index.json'), Object.keys(a.got).sort());
  const ownArt = new Set(Object.values(tips).filter(x => x && x.art).map(x => x.art.split('?')[0]));
  ok('Corwin\'s phone fetched only the paintings of the tooltips he opened (no big ones yet)', [...a.art].every(u => ownArt.has(u)), [...a.art].filter(u => !ownArt.has(u)));
  console.log('NOTE Corwin\'s Gear tab loads ' + Object.keys(a.got).length + ' icon files and, with ' + Object.keys(tips).length + ' tooltips opened, ' + a.art.size + ' paintings');

  // the big picture: tap the Dagger's tooltip token (or the first painted one), Escape closes it
  const zn = tips.Dagger && tips.Dagger.zoom ? 'Dagger' : (painted[0] || [])[0];
  await tipArt(a, zn); await a.click('#bubble .bzoom');
  await a.waitForSelector('.modal.artzoom img'); await a.waitForFunction(() => !document.querySelector('.modal.artzoom .mbox').getAnimations().some(x => x.playState === 'running'));   // (after its pop-in)
  const z = await a.evaluate(() => { const m = document.querySelector('.modal.artzoom'), im = m.querySelector('img');
    return { w: im.getBoundingClientRect().width, src: im.getAttribute('src'), cap: m.querySelector('figcaption').textContent, focus: document.activeElement && document.activeElement.dataset.i, modal: m.getAttribute('aria-modal') }; });
  ok('the tooltip token opens the big picture at 256 px with its name, focus on ✕', z.w >= 250 && /^\/item-art\//.test(z.src) && z.cap === zn && z.focus === 'close' && z.modal === 'true', z);
  await a.screenshot({ path: OUT + '/itemicons-zoom.png' });
  await a.keyboard.press('Escape');
  ok('Escape closes it', await a.evaluate(() => !document.querySelector('.modal.artzoom')));
  await a.evaluate(() => (document.querySelector('#bubble .bclose') || { click() {} }).click());
  // the Combat tab's weapons: no token either
  await a.evaluate(() => showTab('combat')); await a.waitForTimeout(300);
  ok('no weapon on the Combat tab shows an item token (H13-1)', await a.evaluate(() => document.querySelectorAll('[data-panel="combat"] .atk').length > 0 && !document.querySelector('[data-panel="combat"] .atk .itic')));
  await a.evaluate(() => window.scrollTo(0, document.querySelector('[data-panel="combat"] .atk').getBoundingClientRect().top + scrollY - 120));
  await a.screenshot({ path: OUT + '/itemicons-combat.png' });
  // the ➕ Add item list: paintings, and the names in their rarity's colour
  await a.evaluate(() => showTab('gear'));
  await a.click('[data-act="additem"]'); await a.waitForSelector('.ilist .irow');
  await a.fill('#itq', 'bag of'); await a.waitForFunction(() => document.querySelector('.ilist .irow .itic img'), null, { timeout: 10000 }).catch(() => {});
  const pk = await a.evaluate(() => [...document.querySelectorAll('.ilist .irow')].slice(0, 8).map(b => ({ n: b.querySelector('.irn b').textContent, art: !!b.querySelector('.itic img'), rar: b.querySelector('.irn b').className, nested: !!b.querySelector('button button') || b.matches('button') })));
  ok('the Add item list shows paintings, a Bag of Holding\'s name in its rarity colour, no button inside a button', pk.some(x => x.art) && pk.some(x => x.n === 'Bag of Holding' && x.rar === 'rar-uncommon') && !pk.some(x => x.nested), pk);
  await a.waitForFunction(() => [...document.querySelectorAll('.ilist .itic img')].slice(0, 6).every(im => im.complete));
  await a.screenshot({ path: OUT + '/itemicons-picker.png' });
  await a.keyboard.press('Escape'); await a.keyboard.press('Escape');
  await a.evaluate(() => window.scrollTo(0, document.querySelector('[data-panel="gear"] .card:not(.carrycard):not(#coinbox)').getBoundingClientRect().top + scrollY - 60));
  await a.screenshot({ path: OUT + '/itemicons-390-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/itemicons-390-dark.png' });

  // Pip: the custom item in Favourites and gifts, then a pinned magic item
  const p = await make('iip' + t + '@example.test', '900000002');
  await p.evaluate(() => { ui.gearFav = [gearKey(DATA.inventory.find(i => i.name === 'Eversmoking Bottle'))]; saveUi(); render(); showTab('gear'); });
  const q = await rows(p), fav = q.filter(x => x.fav), bot = fav.find(x => x.name === 'Eversmoking Bottle') || {};
  const rod = await tipArt(p, 'Rod of the Pact Keeper') || {}; await p.evaluate(() => (document.querySelector('#bubble .bclose') || { click() {} }).click());
  // (#637, Menno 3 Dec: a custom item with no picture of its own shows the default one for its kind; D&D Beyond gives a
  // custom item no kind, so a bag. Before #637 it had none.)
  ok('Pip\'s custom Rod of the Pact Keeper: its tooltip shows the default picture (a bag) as the zoom button', /\/item-art\/bag\.webp/.test(rod.art || '') && rod.zoom && !rod.broken, rod);
  ok('the pinned Eversmoking Bottle is in Favourites, no token in its row', !!bot.name && !bot.icon, bot);
  const green = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rr-uncommon').trim());
  ok('its name is in the uncommon colour (green, mixed for the page)', bot.rar === 'uncommon' && /^rgb|color/.test(bot.col) && bot.col !== q.find(x => x.name === 'Rod of the Pact Keeper').col && green.toUpperCase() === '#1FC219', { bot, green });
    await p.evaluate(() => window.scrollTo(0, document.querySelector('.gearfavs').getBoundingClientRect().top + scrollY - 250));
  await p.screenshot({ path: OUT + '/itemicons-pip-favs.png' });
  ok('no page errors', !a.errs.length && !p.errs.length, a.errs.concat(p.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
