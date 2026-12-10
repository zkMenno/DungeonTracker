// Custom items and Favourites on the Gear tab (Menno, 25 Nov: their own card, first; before that one card,
// Favourites and gifts; Menno, 18–19 Nov, feedback H4-10 and H4-14: "custom items should get
// different item title font color", "make the custom / dm gifted items more prominent … own section at the top", and
// pins: "favorite items, so a player can pin an item he or she want to use later. Or uses often"). Engine §1 (hb),
// §11 gearPanel, toggleGearFav. Checks, on the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa
// Brightscale) with its Staff of Healing turned homebrew (as a DM's changed copy is on D&D Beyond): the first item
// card lists the custom items and the homebrew item, their names in the gift colour, a book item's not; "☆ Pin" in an
// item's tooltip pins it (it joins the card first, the button says "★ Pinned"), a reload keeps the pin, tapping it
// again unpins it; a sheet with no gifts and no
// pins has no such card. Screenshots: the Gear tab at 390 px, light and dark.
// Then the Edit menu, Key items and emoji checks (menuChecks, below).
// Run: node tools/test/gear-favs.js (after node tools/build.js).
const fs = require('fs'), path = require('path');
const { viaMenu, url, check, withBrowser, openSheet, still, OUT, DIST } = require('./lib');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const sheet = (name, edit) => { const raw = JSON.parse(JSON.stringify(RAW)); edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b)); return f; };
const F = sheet('gear-favs', d => { d.inventory.find(i => i.id === 880004).definition.isHomebrew = true; });
const F0 = sheet('gear-favs-none', d => { d.customItems = []; });
// (sel: the Custom items card, .gearcustom, right under New gear since 2 Dec, H11-3 (first from 25 Nov); or Favourites, .gearpins)
const card = (p, sel = '.gearcustom') => p.evaluate(sel => { const c = document.querySelector('[data-panel="gear"] ' + sel);
  const prev = c && c.previousElementSibling;
  return c && { first: c === document.querySelector('[data-panel="gear"] section.card'), afterAdd: !!prev && prev.matches('section.addcard'), title: c.querySelector('h2').textContent,
    names: [...c.querySelectorAll('.item .iname')].map(n => n.textContent), gift: [...c.querySelectorAll('.iname.gift')].map(n => n.textContent) }; }, sel);
// open an item's tooltip from its row in its own card; tap its Pin button
const tipOf = async (p, n) => { const t = p.locator('[data-panel="gear"] .card:not(.gearfavs) .term[data-term="' + n + '"]').first(); await t.scrollIntoViewIfNeeded(); await t.click(); await p.waitForSelector('.bubble .gpin');
  };
// (the tap goes to the button itself, checked first to be the topmost thing at its centre: Playwright's own click
// waits for the bubble to stop moving, which it may not while the page settles from the scroll that brought it in)
const pin = async (p, n) => { await tipOf(p, n);
  const top = await p.evaluate(() => { const b = document.querySelector('.bubble .gpin'), r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
  check('the Pin button can be tapped (nothing on top of it)', top);
  await p.evaluate(() => document.querySelector('.bubble .gpin').click()); await p.waitForSelector('.bubble', { state: 'detached' }); };
const pinBtn = async (p, n) => { await tipOf(p, n); const r = await p.evaluate(() => { const b = document.querySelector('.bubble .gpin'); return { t: b.textContent, pressed: b.getAttribute('aria-pressed') }; }); await p.evaluate(() => closeTip('now')); return r; };
const gearTab = p => p.evaluate(() => { closeTip(); showTab('gear'); }).then(() => still(p));

withBrowser(async browser => {
  for (const theme of ['light', 'dark']) {
    const p = await openSheet(browser, F, 390, theme); await gearTab(p);
    if (theme === 'light') {
      const c = await card(p);
      // (#803, 10 Dec: Custom items became Key items, which also holds every item with charges, the wand; not potions)
      check('the card right under New gear, "Key items", lists the custom items, the homebrew item and the wand with charges, nothing else (no potions)', !!c && c.afterAdd && !c.first && /Key items/.test(c.title) && c.names.length === 4 && ['Lucky Sea Shell', 'Folded Reef Map', 'Staff of Healing', 'Wand of Magic Missiles'].every(n => c.names.includes(n)), c);
      check('the homebrew item carries a "homebrew" chip with the gift icon (🎁, Menno 9 Dec), the custom ones "custom"', await p.evaluate(() => { const chip = n => [...document.querySelectorAll('[data-panel="gear"] .gearcustom .item')].find(r => r.querySelector('.iname').textContent === n).querySelector('.chip.gift'), chips = n => chip(n).textContent.trim();
        return chips('Staff of Healing') === 'homebrew' && !!chip('Staff of Healing').querySelector('svg.ic-gift') && chips('Lucky Sea Shell') === 'custom' && !chip('Lucky Sea Shell').querySelector('svg'); }));
      check('no pins yet: no Favourites card', !(await card(p, '.gearpins')));
      check('their names are in the gift colour, everywhere on the tab; a book item\'s isn\'t', !!c && c.gift.length === 3 && await p.evaluate(() => {
        const all = [...document.querySelectorAll('[data-panel="gear"] .iname')], g = all.filter(n => n.classList.contains('gift')).map(n => n.textContent);
        return g.filter(n => n === 'Staff of Healing').length === 2 && !g.includes('Quarterstaff') && getComputedStyle(all.find(n => n.classList.contains('gift'))).color !== getComputedStyle(all.find(n => !n.classList.contains('gift'))).color; }), c);
      await pin(p, 'Quarterstaff');
      let c2 = await card(p, '.gearpins');
      const shown = await pinBtn(p, 'Quarterstaff');
      check('"☆ Pin" in the Quarterstaff\'s tooltip pins it: in Favourites, the tooltip then says "★ Pinned"', !!c2 && /Favourites/.test(c2.title) && c2.names[0] === 'Quarterstaff' && shown.pressed === 'true' && shown.t === '★ Pinned', [c2, shown]);
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')); await gearTab(p);   // the sheet has drawn again
      c2 = await card(p, '.gearpins');
      check('a reload keeps the pin', !!c2 && c2.names[0] === 'Quarterstaff', c2);
      await pin(p, 'Quarterstaff');
      check('★ again unpins it: no Favourites card, Key items stays', !(await card(p, '.gearpins')) && (await card(p)).names.includes('Staff of Healing'));
      // a tab reordered before Custom items existed (a saved order without it): the card stays under New gear, not last
      await p.evaluate(() => { ui.secOrder = Object.assign({}, ui.secOrder, { gear: [...document.querySelectorAll('[data-panel="gear"] > section.card:not(.gearfavs) h2')].map(h => h.textContent.trim()).reverse() }); saveUi(); render(); showTab('gear'); });   // (render is synchronous)
      check('with a saved card order that doesn\'t list it, Key items still sits right under New gear', (await card(p)).afterAdd);
      await p.evaluate(() => { delete ui.secOrder.gear; saveUi(); render(); showTab('gear'); });
      await pin(p, 'Quarterstaff');
    }
    await p.screenshot({ path: path.join(OUT, 'gear-favs-390-' + theme + '.png'), fullPage: false });
    check(theme + ': no page errors', !p.errs.length, p.errs); await p.close2();
  }
  const q = await openSheet(browser, F0, 390, 'light'); await gearTab(q);
  check('no custom items and no pins: Key items holds only the staff and the wand (charges), no Favourites card', JSON.stringify((((await card(q)) || {}).names || []).sort()) === '["Staff of Healing","Wand of Magic Missiles"]' && !(await card(q, '.gearpins')));
  check('no page errors (no gifts)', !q.errs.length, q.errs); await q.close2();
}).then(menuChecks);

// ── The Edit menu, Key items and emoji (#800 #799 #803 #802, 10 Dec; in this file to share its fixture and level) ──
// One Edit button per item on the Gear tab (#800, Menno 9 Dec: "instead of all the items having all the buttons. Let's
// just make an edit button to drop, attune, unattune, unequip, etc" … "Also reorder in this menu"), Key items (#803:
// custom and homebrew items plus every item with charges by default, the player adds or removes any item), the small
// Attune / End attunement link after the attuned chip (#799) and an emoji per item from its kind (#802).
// Engine §11 gearEdit / gearMenu / gearMenuOpen / gearMove / toggleGearKey / itemEmo, §20 the actions.
// On the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa Brightscale): rows carry their one-tap
// action and Edit only (no Drop or Equip on the row); the menu's entries in order; one menu open at a time; Escape
// closes it and gives focus back to Edit, a tap outside and any repaint close it; ArrowDown walks the entries; Equip
// and Drop work from the menu; Move up / Move down change the list the row is in, survive a reload and are off at
// the ends; Key items add and remove (kept per character in S.pref.gearOrd 'key+' / 'key-'), its defaults (no
// potions), an item in Key items and its own card moves in the list it was tapped in; an item added in this app gets
// Edit; a shared sheet has none; every row has an emoji. Screenshots: the open menu at 320, 390 and 1280 px, light
// and dark, inside the screen.
async function menuChecks(){
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
const raw = JSON.parse(JSON.stringify(RAW));
const F = path.join(OUT, 'fixture-gear-menu.html'); fs.writeFileSync(F, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b));
const QS = 'd880006', WAND = 'd880005', STAFF = 'd880004', POT = 'd880003';
const gearTab = p => p.evaluate(() => { closeTip(); showTab('gear'); }).then(() => still(p));
// (a real tap: the page sees pointerdown, so focus stays on Edit as on a phone)
const open = async (p, k, gl) => { await p.evaluate(([k, gl]) => { document.querySelectorAll('[data-probe]').forEach(x => x.removeAttribute('data-probe'));
  const b = [...document.querySelectorAll('.gedit')].find(x => x.dataset.gk === k && (!gl || x.closest('[data-gl]').dataset.gl === gl)); b.scrollIntoView({ block: 'center' }); b.dataset.probe = '1'; }, [k, gl]);
  await p.click('[data-probe]'); await p.waitForTimeout(120); };
const menu = p => p.evaluate(() => { const b = document.querySelector('.gedit[aria-expanded="true"]'), m = b && document.getElementById(b.getAttribute('aria-controls'));
  return m && { acts: [...m.querySelectorAll('.gmi')].filter(x => !x.hidden).map(x => x.dataset.act + (x.dataset.dir ? x.dataset.dir : '')), texts: [...m.querySelectorAll('.gmi')].filter(x => !x.hidden).map(x => x.textContent),
    focus: document.activeElement && document.activeElement.closest('.gmenu') === m, role: m.getAttribute('role'), disabled: [...m.querySelectorAll('.gmi:disabled')].map(x => x.dataset.act + (x.dataset.dir || '')) }; });
const keyNames = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .gearcustom .item .iname')].map(n => n.textContent));
const listKeys = (p, gl) => p.evaluate(gl => [...document.querySelectorAll('[data-panel="gear"] [data-gl="' + gl + '"] > .item.gr')].map(r => r.dataset.gk), gl);

  await withBrowser(async browser => {
  const p = await openSheet(browser, F, 390, 'light'); await gearTab(p);
  // ── the rows ──
  const rows = await p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item.gr')].filter(r => r.offsetParent).map(r => ({ k: r.dataset.gk,
    acts: [...r.querySelectorAll('.gearctl > button')].map(b => b.dataset.act || b.className), emo: (e => e ? (e.querySelector('svg') ? e.querySelector('svg').getAttribute('aria-label') : e.textContent) : '')(r.querySelector('.gtl > .iemo')) })));
  check('no Drop, Equip or Attune button on any row: each row ends with Edit, its one-tap action (if any) before it',
    rows.length > 5 && rows.every(r => !r.acts.some(a => /^gear(drop|eq|at)$/.test(a)) && r.acts[r.acts.length - 1] === 'gearmenu'), rows);
  // (the page draws known emoji with its own icon set, an svg carrying the emoji as its label)
  check('every row has an emoji in front of its name (#802): potion 🧪, wand 🪄, weapon ⚔️', rows.every(r => r.emo) && rows.find(r => r.k === POT).emo === '🧪' && rows.find(r => r.k === WAND).emo === '🪄' && rows.find(r => r.k === QS).emo === '⚔️', rows.map(r => r.k + r.emo));
  check('#799: Attune / End attunement is still the small link after the attuned chip on the Staff of Healing', await p.evaluate(() => !!document.querySelector('.item.gr[data-gk="d880004"] .chipline .gat.atlink')));
  // ── the menu ──
  await p.focus('[data-gl="w"] .gedit[data-gk="' + QS + '"]'); await p.keyboard.press('Enter'); let m = await menu(p);
  check('Edit on the Quarterstaff (alone in Weapons) opens its menu from the keyboard: Equip / Unequip, Key items, Pin, Pick emoji, Drop, in that order (no Move in a one-row list); focus on the first entry',
    !!m && m.role === 'menu' && m.acts.join() === 'geareq,gearkey,gearfav,gearemo,geardrop' && m.focus, m);
  await p.keyboard.press('ArrowDown');
  check('ArrowDown moves to the next entry', await p.evaluate(() => document.activeElement.dataset.act === 'gearkey'));
  await p.keyboard.press('Escape');
  check('Escape closes it and gives focus back to Edit', await p.evaluate(() => !document.querySelector('.gedit[aria-expanded="true"]') && document.activeElement.classList.contains('gedit') && document.activeElement.dataset.gk === 'd880006'));
  await open(p, STAFF, 'c'); m = await menu(p);
  check('the Staff of Healing in Key items: Equip, Attune / End attunement, Key items, Pin, Pick emoji, Move up, Move down, Drop', !!m && m.acts.join() === 'geareq,gearat,gearkey,gearfav,gearemo,gearmove-1,gearmove1,geardrop', m);
  check('a tap leaves focus on Edit (no focus ring in the menu on a phone)', await p.evaluate(() => document.activeElement.classList.contains('gedit')));
  // (the Wand's Edit sits under the Staff's open menu here: opened by script, as a keyboard would)
  await p.evaluate(() => document.querySelector('[data-gl="c"] .gedit[data-gk="d880005"]').click());
  check('one menu open at a time', await p.evaluate(() => document.querySelectorAll('.gedit[aria-expanded="true"]').length === 1 && document.querySelectorAll('.gmenu:not([hidden])').length === 1));
  await p.mouse.click(5, 300); await p.waitForTimeout(100);
  check('a tap outside closes it', !(await menu(p)));
  await open(p, WAND, 'c'); await p.evaluate(() => render());
  check('a repaint (a sync, a use) closes it', !(await menu(p)) && await p.evaluate(() => !document.querySelector('.gmenu:not([hidden])')));
  // ── actions from the menu ──
  await viaMenu(p, '[data-act="geareq"][data-k="880006"]'); await p.waitForTimeout(300);
  check('Equip / Unequip from the menu works and focus lands on that row\'s Edit', await p.evaluate(() => /stowed|equipped/i.test((document.querySelector('.toast.geartoast') || {}).textContent || '')
    && document.activeElement.classList.contains('gedit') && document.activeElement.dataset.gk === 'd880006'));
  // ── Key items ──
  const k0 = await keyNames(p);
  check('Key items by default: the staff and the wand (charges), not the Potion of Healing', k0.includes('Staff of Healing') && k0.includes('Wand of Magic Missiles') && !k0.includes('Potion of Healing') && !k0.includes('Quarterstaff'), k0);
  await open(p, QS, 'w'); m = await menu(p);
  check('a weapon says "Add to Key items"', m.texts.includes('Add to Key items'), m.texts);
  await viaMenu(p, '[data-act="gearkey"][data-k="' + QS + '"]'); await p.waitForTimeout(300);
  await open(p, WAND, 'c'); m = await menu(p);
  check('an item in by default says "Remove from Key items"', m.texts.includes('Remove from Key items'), m.texts);
  await viaMenu(p, '[data-act="gearkey"][data-k="' + WAND + '"]'); await p.waitForTimeout(300);
  const k1 = await keyNames(p), pref = await p.evaluate(() => JSON.stringify({ add: (ui.gearOrd || {})['key+'], out: (ui.gearOrd || {})['key-'], first: Object.keys(ui.gearOrd || {}).slice(0, 2), sp: ((S.pref || {}).gearOrd || {})['key+'] }));
  check('Add puts the Quarterstaff in Key items, Remove takes the wand out', k1.includes('Quarterstaff') && !k1.includes('Wand of Magic Missiles'), k1);
  check('kept per character (S.pref.gearOrd key+ / key-), written first in the map', pref === JSON.stringify({ add: [QS], out: [WAND], first: ['key+', 'key-'], sp: [QS] }), pref);
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  const k2 = await keyNames(p);
  check('a reload keeps both', k2.includes('Quarterstaff') && !k2.includes('Wand of Magic Missiles'), k2);
  await viaMenu(p, '[data-act="gearkey"][data-k="' + WAND + '"]'); await p.waitForTimeout(300);
  check('adding the wand back clears it from key- (each item in at most one list)', await p.evaluate(() => !(ui.gearOrd || {})['key-'] && ((ui.gearOrd || {})['key+'] || []).join() === 'd880006'));
  // ── Move up / Move down ──
  const c0 = await listKeys(p, 'c');
  await open(p, c0[0], 'c'); m = await menu(p);
  check('Move up is off on the first row of the list', m.disabled.includes('gearmove-1') && !m.disabled.includes('gearmove1'), m);
  await p.keyboard.press('Escape');
  const w0 = await listKeys(p, 'w');
  await p.evaluate(k => document.querySelector('[data-gl="c"] > [data-gk="' + k + '"] .gedit').click(), c0[0]);
  await p.click('[data-gl="c"] > [data-gk="' + c0[0] + '"] > .gmenu [data-act="gearmove"][data-dir="1"]');
  await p.waitForTimeout(300);
  const c1 = await listKeys(p, 'c'), w1 = await listKeys(p, 'w');
  check('Move down moves it one place in Key items, and only there (its own card keeps its order)', c1[1] === c0[0] && c1[0] === c0[1] && w1.join() === w0.join(), { c0, c1, w0, w1 });
  check('focus lands on the moved row\'s Edit in Key items', await p.evaluate(k => document.activeElement.classList.contains('gedit') && document.activeElement.dataset.gk === k && document.activeElement.closest('[data-gl]').dataset.gl === 'c', c0[0]));
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  check('a reload keeps the order', (await listKeys(p, 'c')).join() === c1.join());
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── screenshots: the open menu at 320, 390 and 1280 px, light and dark, inside the screen ──
  for (const w of [320, 390, 1280]) for (const scheme of ['light', 'dark']) {
    const q = await openSheet(browser, F, w, scheme); await gearTab(q);
    await open(q, WAND, 'c'); await q.waitForTimeout(250);
    const box = await q.evaluate(() => { const m = document.querySelector('.gmenu:not([hidden])').getBoundingClientRect(); return { l: m.left, r: m.right, t: m.top, b: m.bottom, vw: innerWidth, vh: innerHeight, sx: document.documentElement.scrollWidth }; });
    check(w + ' px ' + scheme + ': the menu is inside the screen, no sideways scroll', box.l >= 0 && box.r <= box.vw && box.t >= 0 && box.b <= box.vh && box.sx <= box.vw, box);
    await q.screenshot({ path: path.join(OUT, 'gear-menu-' + w + '-' + scheme + '.png') });
    check(w + ' px ' + scheme + ': no page errors', !q.errs.length, q.errs); await q.close2();
  }

  // ── Pick emoji (#802 slice 2, tier 2: ui.gearEmo through S.pref, only emoji from GEAR_EMO) ──
  {
    const q = await openSheet(browser, F, 390, 'light'); await gearTab(q);
    const emoOf = k => q.evaluate(k => { const e = document.querySelector('.item.gr[data-gk="' + k + '"] .gtl > .iemo'), v = e && e.querySelector('svg'); return v ? v.getAttribute('aria-label') : e ? e.textContent : ''; }, k);
    const pickBox = async (k, v) => { await viaMenu(q, '[data-act="gearemo"][data-k="' + k + '"]'); await q.waitForSelector('.emopick');
      const r = await q.evaluate(() => ({ auto: document.querySelector('.emopick input[value=""]').checked, n: document.querySelectorAll('.emopick input').length,
        svg: [...document.querySelectorAll('.emopick .emopt:not(:first-child) span')].every(x => x.querySelector('svg')) }));
      if (v != null) { await q.click('.emopick input[value="' + v + '"]', { force: true }); await q.click('.mbtns [data-m="1"]'); await q.waitForTimeout(300); } return r; };
    const b0 = await pickBox(WAND);
    check('Pick emoji opens a box: Automatic ticked, 40 emoji, each drawn with the page’s own icons', b0.auto && b0.n === 41 && b0.svg, b0);
    for (const scheme of ['light', 'dark']) { await q.emulateMedia({ colorScheme: scheme }); await q.setViewportSize({ width: 320, height: 700 }); await q.waitForTimeout(150);
      await q.screenshot({ path: path.join(OUT, 'gear-emoji-box-320-' + scheme + '.png') });
      check('320 px ' + scheme + ': the box fits, no sideways scroll', await q.evaluate(() => { const r = document.querySelector('.modal .emopick').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })); }
    await q.setViewportSize({ width: 390, height: 900 });
    await q.click('.emopick input[value="🔮"]', { force: true }); await q.click('.mbtns [data-m="1"]'); await q.waitForTimeout(300);
    check('picking 🔮 changes the wand’s row and is kept per character (S.pref.gearEmo)', await emoOf(WAND) === '🔮' && await q.evaluate(() => JSON.stringify(S.pref.gearEmo) === JSON.stringify({ d880005: '🔮' })));
    await q.reload(); await q.waitForTimeout(900); await gearTab(q);
    check('a reload keeps it, and the box then ticks it', await emoOf(WAND) === '🔮' && !(await pickBox(WAND)).auto && await q.evaluate(() => document.querySelector('.emopick input[value="🔮"]').checked));
    await q.click('.emopick input[value=""]', { force: true }); await q.click('.mbtns [data-m="1"]'); await q.waitForTimeout(300);
    check('Automatic clears it: the kind’s emoji is back and the stored map is empty (so the clearing syncs)', await emoOf(WAND) === '🪄' && await q.evaluate(() => JSON.stringify(S.pref.gearEmo) === '{}' && JSON.stringify(ui.gearEmo) === '{}'));
    check('a forged or old saved value is dropped: only emoji from the list, item keys up to 60 characters, no __ keys', await q.evaluate(() => JSON.stringify(keepPref({ gearEmo: { d1: '<img src=x>', d2: '🐉', d3: '🔮', d4: 'constructor', ['d'.repeat(61)]: '🔮', __proto__x: '🔮', d5: '🔮'.repeat(40) } }).gearEmo) === JSON.stringify({ d3: '🔮' })));
    // the 60 cap: 59 live picks plus one for an item no longer on the sheet; a new pick saves (the dead key pruned first);
    // at 60 a new item says no, a re-pick still saves
    await q.evaluate(() => { const o = {}; for (let n = 0; n < 59; n++) o['d9' + n] = '🔥'; o.d880006 = '⚔️'; ui.gearEmo = o; saveUi(); });
    await pickBox(POT, '🧭');
    check('at the cap, a pick for an item without one still saves once the dead keys go (they are pruned)', await emoOf(POT) === '🧭' && await q.evaluate(() => JSON.stringify(ui.gearEmo) === JSON.stringify({ d880006: '⚔️', d880003: '🧭' })));
    // (59 more items on the sheet, each with its own pick, plus the Quarterstaff's: 60)
    await q.evaluate(() => { const o = { d880006: '⚔️' }; for (let n = 0; n < 59; n++) { DATA.inventory.push({ id: 770000 + n, name: 'Pebble ' + n, qty: 1, filter: 'Other Gear' }); o['d' + (770000 + n)] = '🔥'; }
      ui.gearEmo = o; saveUi(); });
    const full = await q.evaluate(() => Object.keys(ui.gearEmo).filter(x => DATA.inventory.some(i => 'd' + i.id === x)).length);
    await q.evaluate(() => { gearPickEmo('d880005'); });
    await q.waitForSelector('.emopick'); await q.click('.emopick input[value="🔮"]', { force: true }); await q.click('.mbtns [data-m="1"]'); await q.waitForTimeout(300);
    check('with 60 items picked, a 61st saves nothing and says why', full === 60 && await q.evaluate(() => !ui.gearEmo.d880005 && /60 items/.test((document.querySelector('.toast.geartoast') || {}).textContent || '')), full);
    await q.evaluate(() => { gearPickEmo('d880006'); });
    await q.waitForSelector('.emopick'); await q.click('.emopick input[value="🪓"]', { force: true }); await q.click('.mbtns [data-m="1"]'); await q.waitForTimeout(300);
    check('…but a re-pick of an item that has one saves', await q.evaluate(() => ui.gearEmo.d880006 === '🪓'));
    check('emoji picks: no page errors', !q.errs.length, q.errs); await q.close2();
  }
  // ── an item added in this app: Edit with Key items, Pin and Move, no Drop or Equip ──
  {
    const q = await openSheet(browser, F, 390, 'light'); await gearTab(q);
    await q.click('[data-act="additem"]'); await q.waitForSelector('#itq'); await q.fill('#itq', 'Rope'); await q.click('.irow[data-n="Rope"]'); await q.click('[data-i="add"]'); await q.waitForTimeout(400);
    const k = await q.evaluate(() => { const r = [...document.querySelectorAll('.item.gr.added')][0]; return r && r.dataset.gk; });
    await open(q, k); const mm = await menu(q);
    check('an item added here gets Edit: Key items, Pin, Move, no Drop or Equip (its own × stays)', !!mm && mm.acts.includes('gearkey') && !mm.acts.some(a => /gear(drop|eq)$/.test(a)) && await q.evaluate(k => !!document.querySelector('.item.gr[data-gk="' + k + '"] .itemdel'), k), mm);
    await q.close2();
  }
  // ── a shared, read-only sheet: no Edit, no menu ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message));
    await v.goto(url(F)); await v.waitForTimeout(900); await v.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await v.waitForTimeout(300);
    const r = await v.evaluate(() => ({ view: VIEW, edit: document.querySelectorAll('.gedit, .gmenu').length, key: [...document.querySelectorAll('.gearcustom .iname')].map(n => n.textContent) }));
    check('shared sheet: no Edit and no menu; Key items shows the defaults', r.view && r.edit === 0 && r.key.includes('Wand of Magic Missiles'), r);
    // (this device's own picks never paint the owner's sheet: a viewer's ui isn't the owner's)
    check('shared sheet: an emoji picked on this device doesn\'t show, the kind\'s one does', await v.evaluate(async () => { ui.gearEmo = { d880005: '🔮' }; render(); showTab('gear'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const e = document.querySelector('.item.gr[data-gk="d880005"] .iemo'), g = e && e.querySelector('svg'); return (g ? g.getAttribute('aria-label') : e && e.textContent) === '🪄'; }),
      await v.evaluate(() => (document.querySelector('.item.gr[data-gk="d880005"] .iemo') || {}).outerHTML));
    check('shared sheet: no page errors', !v.errs.length, v.errs); await ctx.close();
  }
});
}
