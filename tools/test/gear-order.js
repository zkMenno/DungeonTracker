// Your own order on the Gear tab (#622, Menno 2 Dec: "let me long press and drag the order of items in backpack and
// inventory", "Click and drag on desktop", a visible grip on the left of each row, and "If I click favorite on an item
// or spell it should automatically move up"). Engine §11 gearSort / gearGrip / gearReorder, §18c bindDragList.
// On the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa Brightscale) with four more things in her
// Backpack, at 390 px: every row of a list with two or more rows has a grip (none in a one-row list); dragging the
// last Backpack item's grip with the mouse to the top moves it there, the order is kept on this device (ui.gearOrd)
// and survives a reload; a mouse drag on the row's name moves it too (#681); a finger's hold on a row, then a drag,
// does; past the top the row slows (rubber band, at most 40 px further); ↑ on a focused grip moves the item one place
// at once with focus kept on the grip; reordering the top level keeps each container's contents inside it; a pinned
// item is first in its list; a pinned spell is first in its level on the Spells tab. Screenshots: the Backpack mid-drag
// at 390 px (light and dark) and the Gear tab at 1280 px.
// Run: node tools/test/gear-order.js (after node tools/build.js).
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, still, OUT, DIST } = require('./lib');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const extra = [['Torch', 990001], ['Rations', 990002], ['Waterskin', 990003], ['Tinderbox', 990004]];
const sheet = name => { const raw = JSON.parse(JSON.stringify(RAW)), d = raw.data, rope = d.inventory.find(i => i.id === 880007);
  for (const [n, id] of extra) { const it = JSON.parse(JSON.stringify(rope)); it.id = id; it.definition = Object.assign({}, it.definition, { id: id + 1000, name: n }); d.inventory.push(it); }
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b)); return f; };
const F = sheet('gear-order');
const PACK = '[data-panel="gear"] [data-gl="p:880002"]';
const names = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel + ' > .item.gr .iname')].map(n => n.textContent), sel);
// (the grips shown: ↕ Sections → Reorder's switch, off by default since #681; drag-lists.js checks the default)
const gearTab = p => p.evaluate(() => { closeTip(); if (localStorage.getItem('dt-grips') !== '1') { localStorage.setItem('dt-grips', '1'); render(); } showTab('gear'); }).then(() => still(p));
// (the list scrolled to the middle of the screen first, so the pointer can reach it)
const toPack = p => p.evaluate(sel => { const r = document.querySelector(sel); window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 260); }, PACK).then(() => still(p));
const centre = (p, sel) => p.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
// a finger on the page (pointer events as a phone sends them): down, hold, move in steps, up
const finger = (p, sel, dy, hold) => p.evaluate(async ([sel, dy, hold]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (t, yy) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: yy, button: 0 }));
  const frame = () => new Promise(f => requestAnimationFrame(f));
  ev('pointerdown', y); await new Promise(f => setTimeout(f, hold));
  for (let k = 1; k <= 10; k++) { ev('pointermove', y + dy * k / 10); await frame(); }
  ev('pointerup', y + dy);
}, [sel, dy, hold]);

withBrowser(async browser => {
  for (const theme of ['light', 'dark']) {
    const p = await openSheet(browser, F, 390, theme); await gearTab(p);
    if (theme === 'light') {
      const grips = await p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] [data-gl]')].map(l => {
        const rows = [...l.children].filter(r => r.matches('.item.gr'));
        return { gl: l.dataset.gl, n: rows.length, shown: rows.filter(r => { const g = r.querySelector('.ghandle'); return g && g.getClientRects().length; }).length };
      }));
      check('every row of a list with 2 or more rows has a grip; a one-row list none', grips.length > 3 && grips.every(g => g.shown === (g.n > 1 ? g.n : 0)), grips);
      const tap = await p.evaluate(() => { const g = document.querySelector('[data-gl="p:880002"] .ghandle'), r = g.getBoundingClientRect();
        return { w: r.width, h: r.height, label: g.getAttribute('aria-label') }; });
      check('the grip is 44 px to tap and says what it does', tap.w >= 44 && tap.h >= 44 && /^Move Rope: drag it, or press/.test(tap.label), tap);
      const before = await names(p, PACK);
      check('the Backpack starts in D&D Beyond\'s order', before.slice(0, 5).join() === 'Rope,Torch,Rations,Waterskin,Tinderbox' && before.length === 6, before);
      const L = before.length, want = before.slice(-1).concat(before.slice(0, -1));   // (the last one, first)
      await toPack(p);

      // the mouse on the grip: the last item to the top
      const g = await centre(p, PACK + ' > .item.gr:last-of-type .ghandle'), top = await centre(p, PACK + ' > .item.gr:first-of-type .ghandle');
      await p.mouse.move(g.x, g.y); await p.mouse.down();
      for (let k = 1; k <= 12; k++) await p.mouse.move(g.x, g.y + (top.y - 30 - g.y) * k / 12);
      const mid = await p.evaluate(() => ({ drag: !!document.querySelector('.item.gr.dragging'), mode: document.querySelector('[data-panel="gear"]').classList.contains('dragmode') }));
      // past the top: the row lags, at most 40 px past the first place
      await p.mouse.move(g.x, top.y - 400);
      // (measured from where the first row sits in the layout: it has itself moved down to make room)
      const band = await p.evaluate(() => { const r = document.querySelector('.item.gr.dragging'), f = r.parentElement.querySelector('.item.gr'), ty = new DOMMatrix(getComputedStyle(r).transform).m42;
        return { over: f.offsetTop - (r.offsetTop + ty) }; });
      check('dragging lifts the row; past the top it slows and stops within 40 px (rubber band)', mid.drag && mid.mode && band.over > 0 && band.over <= 40, { mid, band });
      if (theme === 'light') await p.screenshot({ path: OUT + '/gear-order-drag-light.png' });
      await p.mouse.up(); await still(p);
      let after = await names(p, PACK); const saved = await p.evaluate(() => (ui.gearOrd || {})['p:880002']);
      check('a mouse drag on the grip moves the last item to the top and saves the order on this device', after.join() === want.join() && Array.isArray(saved) && saved.length === L, { after, saved });
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')); await gearTab(p);
      check('a reload keeps the order', (await names(p, PACK)).join() === after.join(), await names(p, PACK));

      // the mouse on the name (not the grip): nothing moves
      await toPack(p);
      const n = await centre(p, PACK + ' > .item.gr:last-of-type .iname');
      await p.mouse.move(n.x, n.y); await p.mouse.down(); for (let k = 1; k <= 8; k++) await p.mouse.move(n.x, n.y - 30 * k); await p.mouse.up(); await still(p);
      await p.evaluate(() => { closeTip('now'); }); await still(p);
      // (since #681 the row itself drags with the mouse too, Menno 9 Dec: "click + drag … everywhere")
      const moved = await names(p, PACK);
      check('a mouse drag on the name moves the item too', moved.join() !== after.join() && moved[moved.length - 1] !== after[after.length - 1], { after, moved });
      after = moved;

      // a finger: hold on the row, then drag Waterskin up one place
      // (past the middle of the row above it: rows differ in height since one-tap actions like Eat sit on a second line,
      // Menno 16 Dec, so the drag is sized from both rows, not from the dragged row alone)
      const rh = await p.evaluate(sel => { const r = document.querySelector(sel + ' > .item.gr:last-of-type'), a = r.previousElementSibling;
        return (r.getBoundingClientRect().height + a.getBoundingClientRect().height) / 2 / 1.3 + 20; }, PACK);
      const up1 = a => a.slice(0, -2).concat([a[a.length - 1], a[a.length - 2]]);   // (the last one up one place)
      await finger(p, PACK + ' > .item.gr:last-of-type .n', -rh * 1.3, 420); await still(p);
      await p.evaluate(() => closeTip('now'));
      const w2 = up1(after);
      check('a finger\'s hold on the row, then a drag, moves it up one place', (await names(p, PACK)).join() === w2.join(), await names(p, PACK));
      // a quick swipe (no hold) doesn't: the page scrolls instead
      await finger(p, PACK + ' > .item.gr:last-of-type .n', -rh * 1.3, 0); await still(p);
      await toPack(p);
      check('a quick swipe on a row doesn\'t move it', (await names(p, PACK)).join() === w2.join(), await names(p, PACK));

      // the keyboard: ↑ on the grip of the last row moves it one place up, focus stays on its grip, no animation
      await p.focus(PACK + ' > .item.gr:last-of-type .ghandle'); await p.keyboard.press('ArrowUp');
      const kb = await p.evaluate(() => ({ f: document.activeElement && document.activeElement.dataset.gmove, moving: [...document.querySelectorAll('[data-gl] > .item.gr')].filter(r => r.style.transform || r.getAnimations().length).length }));   // (no row slides: DESIGN.md §3)
      const w3 = up1(w2), mover = await p.evaluate(n => 'd' + DATA.inventory.find(i => i.name === n).id, w2[w2.length - 1]);
      check('↑ on a focused grip moves the item up one place at once, focus stays on its grip', (await names(p, PACK)).join() === w3.join() && kb.f === mover && !kb.moving, kb);

      // the top level (H13-6, Menno 8 Dec): each bag is a card of its own, holding its own contents; the cards move
      // with ↕ Sections like the others, so there is no top-level drag list any more
      const cards = await p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] section.packcard')].map(c => ({ t: c.querySelector('h2').textContent.trim(), lists: [...c.querySelectorAll('[data-gl^="p:"]')].map(l => l.dataset.gl) })));
      const inBag = await names(p, '[data-panel="gear"] [data-gl="p:880001"]');
      check('each bag is its own card with its contents inside it (no top-level list)', cards.length >= 2 && cards.every(c => c.lists.length >= 1) && inBag.includes('Potion of Healing') && !(await p.$('[data-panel="gear"] [data-gl="p"] > .item.gr .gcont')) && (await names(p, PACK)).length === L, { cards, inBag });

      // a pinned item is first in its list
      await p.evaluate(() => { ui.gearFav = ['d' + DATA.inventory.find(i => i.name === 'Waterskin').id]; saveUi(); render(); showTab('gear'); }); await still(p);
      check('a pinned item is first in its list (and in Favourites)', (await names(p, PACK))[0] === 'Waterskin' && (await names(p, '[data-panel="gear"] [data-gl="f"]')).join() === 'Waterskin', await names(p, PACK));

    } else {
      // dark: the same drag, for the screenshot
      await p.evaluate(() => { const r = document.querySelector('[data-gl="p:880002"]'); window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 200); }); await still(p);
      const g = await centre(p, PACK + ' > .item.gr:last-of-type .ghandle');
      await p.mouse.move(g.x, g.y); await p.mouse.down(); for (let k = 1; k <= 6; k++) await p.mouse.move(g.x, g.y - 20 * k);
      await p.screenshot({ path: OUT + '/gear-order-drag-dark.png' }); await p.mouse.up();
    }
    check('no page errors (' + theme + ')', !p.errs.length, p.errs);
    await p.close2();
  }
  // a pinned spell is first in its level on the Spells tab (the trial mage: a level with two or more spells)
  const m = await openSheet(browser, 'trial-mage', 390, 'light');
  const sp = await m.evaluate(() => { const lv = [1, 2, 3, 0].find(l => DATA.spells.filter(s => s.level === l).length > 1); if (lv == null) return null;
    const l = DATA.spells.filter(s => s.level === lv).map(s => s.name).sort((a, b) => a.localeCompare(b)), want = l[l.length - 1];
    ui.spFav = [want]; saveUi(); showTab('spells'); paintSpells(true);
    const lists = [...document.querySelectorAll('[data-panel="spells"] .splist:not(.spfavlist)')], li = lists.find(x => [...x.querySelectorAll('.spell')].some(r => r.textContent.includes(want)));
    return { want, first: li ? li.querySelector('.spell').textContent : '' }; });
  check('a pinned spell is first in its level (then A to Z)', !!sp && sp.first.includes(sp.want), sp);
  await m.close2();
  const w = await openSheet(browser, F, 1280, 'light'); await gearTab(w);
  await w.evaluate(() => { const r = document.querySelector('[data-gl="p:880002"]'); window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 300); }); await still(w);
  await w.screenshot({ path: OUT + '/gear-order-1280.png' });
  check('no page errors (1280 px)', !w.errs.length, w.errs);
  await w.close2();
});
