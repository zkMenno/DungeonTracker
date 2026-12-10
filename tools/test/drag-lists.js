// Drag to reorder (#681, Menno 8 Dec: "Like items, add the move / drag and reorder icon on the left to weapons and
// spells, etc"; 9 Dec: "the grip icons eat up too much space. lets just remove them everywhere … and just have click +
// drag / long tap + drag everywhere", with a switch in the Reorder menu to show them). Engine §11 dragGrip / listSort /
// gearReorder, §10 bindListDrags, §14 the switch, §18c bindDragList.
// At 390 px, four lists: the Combat tab's attacks (ui.wOrder; rogue-fighter), its other actions (custom actions and
// Breath Weapon of the invented raw fixture tools/test/fixtures/raw/sage-trio.json, Odessa Brightscale), a spell level
// (sorc-warlock-bard) and a Traits card (Odessa); the last three are more lists in ui.gearOrd ('act', 'sp:<level>',
// 'tr:<card>'). Each: no grips by default; a mouse drag on the last row's name moves it to the top and saves the order
// (a Traits row's summary doesn't open); a reload keeps it; ↕ Sections → ↕ Reorder → Show drag handles shows a 44 px
// grip on every row, and ↓ on the first row's grip moves it one place at once, focus kept; a hidden (filtered) row
// keeps its place when the visible ones are reordered. Then, grips on: at 390 px
// they push no one-line name onto two; at 320 px no name runs under its button or past the screen. No page errors.
// Screenshots: $OUT/drag-lists-*.png.
// Run: node tools/test/drag-lists.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, still, OUT, DIST } = require('./lib');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const F = (() => { const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-drag-lists.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(RAW).replace(/<\//g, '<\\/') + b)); return f; })();

// [what, sheet, tab, list selector, the saved order (run in the page, given the list's data-gl)]
const LISTS = [
  ['attacks', 'rogue-fighter', 'combat', '[data-gl="atk"]', () => ui.wOrder],
  ['other actions', F, 'combat', '[data-gl="act"]', () => (ui.gearOrd || {}).act],
  ['a spell level', 'sorc-warlock-bard', 'spells', '[data-gl^="sp:"]', gl => (ui.gearOrd || {})[gl]],
  ['a Traits card', F, 'traits', '[data-gl^="tr:"]', gl => (ui.gearOrd || {})[gl]],
];
// the first list of that kind with 2+ rows (its data-gl), its keys, and the grips shown
const look = (p, tab, sel) => p.evaluate(([tab, sel]) => { closeTip('now'); showTab(tab);
  const l = [...document.querySelectorAll(sel)].find(x => [...x.children].filter(r => r.matches('.dgr')).length >= 2); if (!l) return null;
  const rows = [...l.children].filter(r => r.matches('.dgr')), g = rows[0].querySelector('.ghandle'), r = g.getBoundingClientRect();
  return { gl: l.dataset.gl, keys: rows.map(x => x.dataset.gk), grips: rows.filter(x => { const h = x.querySelector('.ghandle'); return h && h.getClientRects().length; }).length,
    w: r.width, h: r.height, label: g.getAttribute('aria-label'), indent: parseFloat(getComputedStyle(rows[0]).marginLeft) || 0 }; }, [tab, sel]);
const keysOf = (p, gl) => p.evaluate(gl => [...document.querySelector('[data-gl="' + CSS.escape(gl) + '"]').children].filter(r => r.matches('.dgr')).map(r => r.dataset.gk), gl);
// the middle of row i's name (i < 0: from the end), scrolled into view
const nameAt = (p, gl, i) => p.evaluate(([gl, i]) => { const l = document.querySelector('[data-gl="' + CSS.escape(gl) + '"]'), rows = [...l.children].filter(r => r.matches('.dgr'));
  const g = rows[i < 0 ? rows.length + i : i].querySelector('.atk .t, .spnm > .term, .trn'); g.scrollIntoView({ block: 'center' }); const r = g.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 30), y: r.top + r.height / 2 }; }, [gl, i]);

withBrowser(async browser => {
  for (const [what, sheet, tab, sel, saved] of LISTS) {
    const p = await openSheet(browser, sheet, 390, 'light');
    const a = await look(p, tab, sel); await still(p);
    check(what + ': a list with 2+ rows; no grips by default and the rows sit at the card\'s edge', a && a.grips === 0 && a.indent === 0, a);
    if (!a) { await p.context().close(); continue; }
    const want = a.keys.slice(-1).concat(a.keys.slice(0, -1));
    // the mouse on the last row's name, up past the first row
    await nameAt(p, a.gl, -1); await still(p);
    const g = await nameAt(p, a.gl, -1), top = await p.evaluate(gl => document.querySelector('[data-gl="' + CSS.escape(gl) + '"]').getBoundingClientRect().top, a.gl);
    await p.mouse.move(g.x, g.y); await p.mouse.down();
    for (let k = 1; k <= 14; k++) await p.mouse.move(g.x, g.y + (top - 40 - g.y) * k / 14);
    if (tab === 'spells') await p.screenshot({ path: path.join(OUT, 'drag-lists-spells-drag-390.png') });
    await p.mouse.up(); await still(p);
    const after = await keysOf(p, a.gl), stored = await p.evaluate(([f, gl]) => eval(f)(gl), [saved.toString(), a.gl]);
    const opened = await p.evaluate(() => ({ tip: !!document.querySelector('.tip.on, .tipbox:not([hidden])'), open: [...document.querySelectorAll('details.tr[open]')].length }));
    check(what + ': a mouse drag on the last row moves it to the top and saves the order; the drop opens nothing', after.join('|') === want.join('|') && Array.isArray(stored) && stored.join('|') === want.join('|') && !opened.open, { after, want, stored, opened });
    await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
    await p.evaluate(tab => { closeTip('now'); showTab(tab); }, tab); await still(p);
    check(what + ': a reload keeps the order', (await keysOf(p, a.gl)).join('|') === want.join('|'), await keysOf(p, a.gl));
    // ↕ Sections → ↕ Reorder → Show drag handles: the grips show, 44 px, and say what they do
    await p.evaluate(() => scrollTo(0, 0)); await still(p);
    await p.click('#jumpbtn'); await p.click('#jumpmenu [data-act="jumpedit"]'); await p.click('#jumpmenu [data-act="gripsw"]');
    const sw = await p.evaluate(() => document.querySelector('#jumpmenu [data-act="gripsw"]').getAttribute('aria-checked'));
    await p.click('#jumpmenu [data-act="jumpedit"]'); await p.evaluate(() => closeJump()); await still(p);
    const b = await look(p, tab, sel);
    check(what + ': ↕ Reorder\'s switch shows a 44 px grip on every row, saying what it does', sw === 'true' && b.grips === b.keys.length && b.indent > 0 && b.w >= 44 && b.h >= 44 && /^Move .+: drag it, or press/.test(b.label), { sw, b });
    // the keyboard: ↓ on the first row's grip
    await p.evaluate(gl => { const l = document.querySelector('[data-gl="' + CSS.escape(gl) + '"]'), g = [...l.children].find(r => r.matches('.dgr')).querySelector('.ghandle'); g.scrollIntoView({ block: 'center' }); g.focus(); }, a.gl);
    await p.keyboard.press('ArrowDown');
    const kb = await p.evaluate(() => ({ f: document.activeElement && document.activeElement.dataset.gmove }));
    const w2 = [want[1], want[0]].concat(want.slice(2));
    check(what + ': ↓ on the first row\'s grip moves it one place at once, focus stays on its grip', (await keysOf(p, a.gl)).join('|') === w2.join('|') && kb.f === want[0], { kb, now: await keysOf(p, a.gl), w2 });
    await p.screenshot({ path: path.join(OUT, 'drag-lists-' + tab + '-' + what.replace(/\W+/g, '-') + '-390.png') });
    // a row a search or filter hides keeps its place when the visible ones are reordered (review of #681)
    const hid = await p.evaluate(gl => { const l = document.querySelector('[data-gl="' + CSS.escape(gl) + '"]'), rows = [...l.children].filter(r => r.matches('.dgr'));
      rows[0].hidden = true; const keys = rows.map(r => r.dataset.gk); gearReorder(keys.slice(1).reverse(), l); return keys; }, a.gl);
    const want3 = [hid[0]].concat(hid.slice(1).reverse());
    check(what + ': reordering the visible rows keeps a hidden row where it was', (await keysOf(p, a.gl)).join('|') === want3.join('|'), { now: await keysOf(p, a.gl), want3 });
    check(what + ': no page errors', !p.errs.length, p.errs);
    await p.context().close();
  }
  // With the grips switched on: at 390 px they push no one-line name onto two (each name's line count with and without
  // the grips); at 320 px a long name may take two lines (it wraps beside its star), but never runs under its button or
  // past the screen. Light and dark.
  for (const [width, theme, sheet] of [[390, 'light', F], [390, 'dark', 'sorc-warlock-bard'], [390, 'light', 'rogue-fighter'], [320, 'light', F], [320, 'dark', 'sorc-warlock-bard'], [320, 'dark', 'rogue-fighter']]) {
    const q = await openSheet(browser, sheet, width, theme), at = width + ' px ' + theme + ' ' + path.basename(sheet, '.html') + ', grips on';
    await q.evaluate(() => { localStorage.setItem('dt-grips', '1'); render(); });
    await still(q);   // the header fits its name a frame after render(): measured before that, it was up to 390 px wide (#796 run)
    for (const tab of ['combat', 'spells', 'traits']) {
      const lines = await q.evaluate(tab => { closeTip('now'); showTab(tab);
        const rows = [...document.querySelectorAll('[data-panel="' + tab + '"] [data-gl] > .dgr')].filter(r => r.getClientRects().length);
        const names = rows.map(r => r.querySelector('.atk .t, .spnm > .term, .trn')), btns = rows.map(r => r.querySelector('.atkbtn, .atkgo, .spbtn.rollbtn'));
        const n = el => { if (!el) return 0; const lh = parseFloat(getComputedStyle(el).lineHeight) || el.getBoundingClientRect().height; return Math.round(el.getBoundingClientRect().height / lh); };
        const withG = names.map(n), s = document.createElement('style'); s.textContent = '[data-gl] > .dgr{margin-left:0 !important} [data-gl] > .dgr .ghandle{display:none !important}'; document.head.appendChild(s);
        const without = names.map(n); s.remove();
        const hit = (a, b) => { if (!a || !b) return false; const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return x.right > y.left + 1 && x.left < y.right - 1 && x.bottom > y.top + 1 && x.top < y.bottom - 1; };
        return { rows: rows.length, wrapped: names.map((el, i) => withG[i] > without[i] && without[i] === 1 ? (el ? el.textContent.slice(0, 40) : '?') : '').filter(Boolean),
          under: names.map((el, i) => hit(el, btns[i]) ? el.textContent.slice(0, 40) : '').filter(Boolean), over: document.documentElement.scrollWidth > innerWidth }; }, tab);
      const ok = (lines.rows > 0 || tab === 'spells') && !lines.under.length && !lines.over && (width === 320 || !lines.wrapped.length);
      check(at + ', ' + tab + (width === 320 ? ': no name under its button, nothing wider than the screen' : ': the grip pushes no one-line name onto two, nothing wider than the screen'), ok, lines);
      await q.evaluate(sel => { const l = document.querySelector(sel); if (l) { l.scrollIntoView({ block: 'start' }); scrollBy(0, -60); } }, '[data-panel="' + tab + '"] [data-gl]'); await still(q);
      await q.screenshot({ path: path.join(OUT, 'drag-lists-' + tab + '-' + at.replace(/\W+/g, '-') + '.png') });
    }
    check('no page errors (' + at + ')', !q.errs.length, q.errs);
    await q.context().close();
  }
});
