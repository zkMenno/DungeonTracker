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
// Screenshots: itemicons-390-light.png, itemicons-390-dark.png, itemicons-pip-favs.png in $OUT.
// Prints: "TIME gear tab open … ms, sheet redraw … ms" (medians) for the Ready issue's before and after.
// Run: node tools/test/web/e2e-itemicons.js [server URL], or through bash tools/verify.sh e2e-itemicons.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, ddb) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    p.got = {};
    p.on('response', async r => { const u = new URL(r.url()); if (!u.pathname.startsWith('/item-icons/')) return;
      try { p.got[u.pathname] = (await r.body()).length; } catch (_) { p.got[u.pathname] = -1; } });
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + ddb); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    return p;
  };
  // the rows of the Gear tab: name, the icon's drawing and mark, its accent and ring, whether it drew
  const rows = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item')].map(r => {
    const n = r.querySelector('.iname'), ic = r.querySelector('.itic svg'), u = ic ? ic.querySelector('use') : null, m = ic ? ic.querySelectorAll('use')[1] : null;
    let drawn = false; try { drawn = !!u && u.getBBox().width > 0; } catch (_) {}
    const box = ic ? ic.parentElement : null;
    return { name: n ? n.textContent : '', fav: !!r.closest('.gearfavs'), href: u ? u.getAttribute('href') : '', mark: m ? m.getAttribute('href') : '',
      ring: box ? box.style.getPropertyValue('--ir').toUpperCase() : '', drawn, broken: !!r.querySelector('.itic img') };
  }));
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
  await a.waitForFunction(() => document.querySelectorAll('[data-panel="gear"] .itic svg').length > 10, null, { timeout: 10000 }).catch(() => {});
  await a.waitForFunction(() => [...document.querySelectorAll('[data-panel="gear"] .itic svg use:first-child')].every(u => { try { return u.getBBox().width > 0; } catch (_) { return false; } }), null, { timeout: 10000 }).catch(() => {});
  const r = await rows(a), by = n => r.find(x => x.name === n) || {};
  const fam = (n, f) => new RegExp('^/item-icons/' + f + '\\.svg\\?v=[0-9a-f]+#m$').test(by(n).href) && by(n).drawn;
  for (const [n, f] of [['Dagger', 'dagger'], ['Spear', 'spear'], ['Shortbow', 'bow'], ['Shortsword', 'sword'], ['Rope', 'rope'], ['Crowbar', 'crowbar'], ['Potion of Healing', 'potion'], ['Backpack', 'backpack']])
    ok('Corwin\'s ' + n + ' shows the ' + f + ' drawing', fam(n, f), by(n));
  for (const n of ['Leather', 'Hooded Lantern', 'Traveler\'s Clothes', 'Ball Bearings'])
    ok('"' + n + '" (D&D Beyond\'s name) finds its drawing', !!by(n).href && by(n).drawn, by(n));
  ok('the Potion of Healing has its rarity ring', !!by('Potion of Healing').ring, by('Potion of Healing'));
  ok('a plain Dagger has no ring', !by('Dagger').ring, by('Dagger'));
  const famsA = [...new Set(r.filter(x => x.href).map(x => '/item-icons/' + /\/item-icons\/([a-z0-9-]+)\.svg/.exec(x.href)[1] + '.svg'))];
  const wantA = famsA.concat(['/item-icons/index.json']).concat(r.some(x => x.mark) ? ['/item-icons/marks.svg'] : []).sort();
  ok('Corwin\'s phone fetched only his own items\' drawings (one per family) and the index', JSON.stringify(Object.keys(a.got).sort()) === JSON.stringify(wantA), Object.keys(a.got).sort());
  console.log('NOTE Corwin\'s Gear tab loads ' + Object.keys(a.got).length + ' icon files, ' + Object.values(a.got).reduce((s, v) => s + v, 0) + ' bytes');
  await a.evaluate(() => window.scrollTo(0, document.querySelector('[data-panel="gear"] .card:not(.carrycard):not(#coinbox)').getBoundingClientRect().top + scrollY - 60));
  await a.screenshot({ path: OUT + '/itemicons-390-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/itemicons-390-dark.png' });

  // Pip: the custom item in Favourites and gifts, then a pinned magic item
  const p = await make('iip' + t + '@example.test', '900000002');
  await p.evaluate(() => { ui.gearFav = [gearKey(DATA.inventory.find(i => i.name === 'Eversmoking Bottle'))]; saveUi(); render(); showTab('gear'); });
  await p.waitForFunction(() => document.querySelector('.gearfavs .itic svg'), null, { timeout: 10000 }).catch(() => {});
  await p.waitForFunction(() => [...document.querySelectorAll('.gearfavs .itic svg use:first-child')].every(u => { try { return u.getBBox().width > 0; } catch (_) { return false; } }), null, { timeout: 10000 }).catch(() => {});
  const q = await rows(p), fav = q.filter(x => x.fav), rod = fav.find(x => x.name === 'Rod of the Pact Keeper') || {}, bot = fav.find(x => x.name === 'Eversmoking Bottle') || {};
  ok('Pip\'s custom Rod of the Pact Keeper is in Favourites and gifts with no icon and no broken one', !!rod.name && !rod.href && !rod.broken, rod);
  ok('the pinned Eversmoking Bottle is there with its drawing and its uncommon ring', /\/item-icons\/bottle\.svg/.test(bot.href) && bot.drawn && bot.ring === '#4FA34A', bot);
  ok('no row anywhere shows a broken image', !r.concat(q).some(x => x.broken));
  await p.evaluate(() => window.scrollTo(0, document.querySelector('.gearfavs').getBoundingClientRect().top + scrollY - 250));
  await p.screenshot({ path: OUT + '/itemicons-pip-favs.png' });
  ok('no page errors', !a.errs.length && !p.errs.length, a.errs.concat(p.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
