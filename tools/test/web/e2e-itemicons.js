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
  // the rows of the Gear tab: name, the icon's drawing and mark, its accent and ring, whether it drew; or its painting
  // (#621: art, loaded) and whether that's a button; the name's colour
  const rows = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item')].map(r => {
    const n = r.querySelector('.iname'), ic = r.querySelector('.itic svg'), u = ic ? ic.querySelector('use') : null, m = ic ? ic.querySelectorAll('use')[1] : null;
    let drawn = false; try { drawn = !!u && u.getBBox().width > 0; } catch (_) {}
    const im = r.querySelector('.itic img'), box = ic ? ic.parentElement : im ? im.parentElement : null;
    return { name: n ? n.textContent : '', fav: !!r.closest('.gearfavs'), href: u ? u.getAttribute('href') : '', mark: m ? m.getAttribute('href') : '',
      ring: box ? box.style.getPropertyValue('--ir').toUpperCase() : '', drawn, art: im ? im.getAttribute('src') : '', zoom: !!(box && box.matches('button[data-zoom]')),
      broken: !!im && im.complete && im.naturalWidth === 0, col: n ? getComputedStyle(n).color : '', rar: n ? (/rar-([a-z-]+)/.exec(n.className) || [, ''])[1] : '' };
  }));
  // every painting in the Gear tab has loaded (they are lazy: scroll each into view once)
  const artIn = p => p.evaluate(async () => { for (const im of document.querySelectorAll('[data-panel="gear"] .itic img')) { im.scrollIntoView({ block: 'center' }); if (!im.complete) await new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 4000); }); } });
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
  await a.waitForFunction(() => document.querySelectorAll('[data-panel="gear"] .itic svg, [data-panel="gear"] .itic img').length > 10, null, { timeout: 10000 }).catch(() => {});
  await a.waitForFunction(() => [...document.querySelectorAll('[data-panel="gear"] .itic svg use:first-child')].every(u => { try { return u.getBBox().width > 0; } catch (_) { return false; } }), null, { timeout: 10000 }).catch(() => {});
  await artIn(a);
  const r = await rows(a), by = n => r.find(x => x.name === n) || {};
  // (its own painting, or its family's drawing when it has none; #621)
  const fam = (n, f) => new RegExp('^/item-art/[a-z0-9-]+\\.webp\\?v=[0-9a-f]{10}$').test(by(n).art) && by(n).zoom && !by(n).broken
    || new RegExp('^/item-icons/' + f + '\\.svg\\?v=[0-9a-f]+#m$').test(by(n).href) && by(n).drawn;
  for (const [n, f] of [['Dagger', 'dagger'], ['Spear', 'spear'], ['Shortbow', 'bow'], ['Shortsword', 'sword'], ['Rope', 'rope'], ['Crowbar', 'crowbar'], ['Potion of Healing', 'potion'], ['Backpack', 'backpack']])
    ok('Corwin\'s ' + n + ' shows its painting or the ' + f + ' drawing', fam(n, f), by(n));
  for (const n of ['Leather', 'Hooded Lantern', 'Traveler\'s Clothes', 'Ball Bearings'])
    ok('"' + n + '" (D&D Beyond\'s name) finds its picture', (!!by(n).href && by(n).drawn) || (!!by(n).art && !by(n).broken), by(n));
  ok('most of Corwin\'s rows show a painting (#621)', r.filter(x => x.art && !x.broken).length >= 10, r.filter(x => x.art).length);
  ok('a painting is a button that opens it big; a drawing isn\'t', r.every(x => x.zoom === !!x.art));
  ok('a plain Dagger keeps the ink colour (no rarity class)', !by('Dagger').rar, by('Dagger'));
  ok('the Potion of Healing has its rarity ring', !!by('Potion of Healing').ring, by('Potion of Healing'));
  ok('a plain Dagger has no ring', !by('Dagger').ring, by('Dagger'));
  const famsA = [...new Set(r.filter(x => x.href).map(x => '/item-icons/' + /\/item-icons\/([a-z0-9-]+)\.svg/.exec(x.href)[1] + '.svg'))];
  const wantA = famsA.concat(['/item-icons/index.json']).concat(r.some(x => x.mark) ? ['/item-icons/marks.svg'] : []).sort();
  ok('Corwin\'s phone fetched only his own items\' drawings (one per family) and the index', JSON.stringify(Object.keys(a.got).sort()) === JSON.stringify(wantA), Object.keys(a.got).sort());
  console.log('NOTE Corwin\'s Gear tab loads ' + Object.keys(a.got).length + ' icon files, ' + Object.values(a.got).reduce((s, v) => s + v, 0) + ' bytes, and ' + a.art.size + ' paintings');
  const ownArt = new Set(r.filter(x => x.art).map(x => x.art.split('?')[0]));
  ok('Corwin\'s phone fetched only his own rows\' paintings', [...a.art].every(u => ownArt.has(u)), [...a.art].filter(u => !ownArt.has(u)));

  // the big picture: tap the Dagger's painting (or the first one), Escape closes it, focus back on the button
  const zn = by('Dagger').zoom ? 'Dagger' : (r.find(x => x.zoom) || {}).name;
  await a.locator('[data-panel="gear"] button[data-zoom="' + zn + '"]').first().click();
  await a.waitForSelector('.modal.artzoom img'); await a.waitForFunction(() => !document.querySelector('.modal.artzoom .mbox').getAnimations().some(x => x.playState === 'running'));   // (after its pop-in)
  const z = await a.evaluate(() => { const m = document.querySelector('.modal.artzoom'), im = m.querySelector('img');
    return { w: im.getBoundingClientRect().width, src: im.getAttribute('src'), cap: m.querySelector('figcaption').textContent, focus: document.activeElement && document.activeElement.dataset.i, modal: m.getAttribute('aria-modal') }; });
  ok('the big picture shows the same painting at 256 px with its name, focus on ✕', z.w >= 250 && z.src === by(zn).art && z.cap === zn && z.focus === 'close' && z.modal === 'true', z);
  await a.screenshot({ path: OUT + '/itemicons-zoom.png' });
  await a.keyboard.press('Escape');
  const back = await a.evaluate(() => ({ gone: !document.querySelector('.modal.artzoom'), on: document.activeElement && document.activeElement.dataset.zoom }));
  ok('Escape closes it and focus goes back to the painting\'s button', back.gone && back.on === zn, back);
  await a.locator('[data-panel="gear"] button[data-zoom="' + zn + '"]').first().click(); await a.waitForSelector('.modal.artzoom');
  await a.mouse.click(10, 10); ok('a tap outside closes it too', await a.evaluate(() => !document.querySelector('.modal.artzoom')));
  // the Combat tab's weapons show theirs
  await a.evaluate(() => showTab('combat'));
  await a.waitForFunction(() => document.querySelector('[data-panel="combat"] .atk .itic img, [data-panel="combat"] .atk .itic svg'), null, { timeout: 10000 }).catch(() => {});
  const cw = await a.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atk')].map(c => { const n = (c.querySelector('.atkhead .iname') || {}).textContent || '';
    return { n, item: DATA.inventory.some(i => i.name === n), pic: !!c.querySelector('.itic img, .itic svg') }; }));
  ok('every weapon on the Combat tab that is an item shows its picture (Unarmed Strike: none)', cw.some(x => x.item) && cw.every(x => x.pic === x.item), cw);
  await a.evaluate(() => window.scrollTo(0, document.querySelector('[data-panel="combat"] .atk').getBoundingClientRect().top + scrollY - 120));
  await a.screenshot({ path: OUT + '/itemicons-combat.png' });
  // the ➕ Add item list: paintings, and the names in their rarity's colour
  await a.evaluate(() => showTab('gear'));
  await a.click('[data-act="additem"]'); await a.waitForSelector('.ilist .irow');
  await a.fill('#itq', 'bag of'); await a.waitForFunction(() => document.querySelector('.ilist .irow .itic img'), null, { timeout: 10000 }).catch(() => {});
  const pk = await a.evaluate(() => [...document.querySelectorAll('.ilist .irow')].slice(0, 8).map(b => ({ n: b.querySelector('.irn b').textContent, art: !!b.querySelector('.itic img'), rar: b.querySelector('.irn b').className, nested: !!b.querySelector('button') })));
  ok('the Add item list shows paintings, a Bag of Holding\'s name in its rarity colour, no button inside a row', pk.some(x => x.art) && pk.some(x => x.n === 'Bag of Holding' && x.rar === 'rar-uncommon') && !pk.some(x => x.nested), pk);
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
  await p.waitForFunction(() => document.querySelector('.gearfavs .itic svg, .gearfavs .itic img'), null, { timeout: 10000 }).catch(() => {});
  await p.waitForFunction(() => [...document.querySelectorAll('.gearfavs .itic svg use:first-child')].every(u => { try { return u.getBBox().width > 0; } catch (_) { return false; } }), null, { timeout: 10000 }).catch(() => {});
  await artIn(p);
  const q = await rows(p), fav = q.filter(x => x.fav), rod = fav.find(x => x.name === 'Rod of the Pact Keeper') || {}, bot = fav.find(x => x.name === 'Eversmoking Bottle') || {};
  // (#637, Menno 3 Dec: a custom item with no picture of its own shows the default one for its kind; D&D Beyond gives a
  // custom item no kind, so a bag. Before #637 it had none.)
  ok('Pip\'s custom Rod of the Pact Keeper is in Favourites and gifts with the default picture (a bag), none broken', !!rod.name && /\/item-art\/bag\.webp/.test(rod.art) && rod.zoom && !rod.broken, rod);
  ok('the pinned Eversmoking Bottle is there with its picture and D&D Beyond\'s uncommon ring', (/\/item-icons\/bottle\.svg/.test(bot.href) && bot.drawn || !!bot.art && !bot.broken) && bot.ring === 'VAR(--RR-UNCOMMON)', bot);
  const green = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rr-uncommon').trim());
  ok('its name is in the uncommon colour (green, mixed for the page)', bot.rar === 'uncommon' && /^rgb|color/.test(bot.col) && bot.col !== q.find(x => x.name === 'Rod of the Pact Keeper').col && green.toUpperCase() === '#1FC219', { bot, green });
  ok('no row anywhere shows a broken image', !r.concat(q).some(x => x.broken));
  await p.evaluate(() => window.scrollTo(0, document.querySelector('.gearfavs').getBoundingClientRect().top + scrollY - 250));
  await p.screenshot({ path: OUT + '/itemicons-pip-favs.png' });
  ok('no page errors', !a.errs.length && !p.errs.length, a.errs.concat(p.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
