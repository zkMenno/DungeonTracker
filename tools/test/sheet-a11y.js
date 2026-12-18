// Keyboard, tap areas and accessible names on the sheet (#108, from the UX sweep #67 items 10–13), on three try-out
// sheets (a warlock-sorcerer-bard with many spells and slots, a barbarian with D&D Beyond items, a level 13 warlock):
//   - axe (node_modules/axe-core) on every tab and with the ☰ menu, the rest window and the HP drawer open, at 390 px:
//     no "label-content-name-mismatch" (a control's accessible name starts with, or holds, its visible words, so a
//     voice-control player can say what they see: "Drop it: Backpack", "Armour 14, explain") and no "target-size".
//     Every other axe finding is counted and printed (the counts go in the Ready issue), not failed here.
//   - the 44 px audit, at 320 and 390 px: every control on every tab, found by real taps (elementFromPoint) from its
//     centre outwards. None may have a tap area under 24 px either way (the WCAG 2.2 minimum), and none may be under
//     44 px where the space beside it is empty (dead space a tap could have gone to). Packed controls (slot pips in a
//     row, stars beside spell names) meet their neighbours and pass. Inline words in a sentence are exempt (WCAG).
//     And no control's middle may sit under another control's tap area (a box grown too far steals the tap). Gear is
//     checked again with the "Coins in use" pop-up open (only what's in it: it sits over the coins).
//   - keyboard: → and ← on the tab bar move focus with the selected tab (before: focus stayed on Combat); Enter on Rest
//     and on ☰ moves focus into the window, Escape sends it back to the button.
// Run: node tools/test/sheet-a11y.js (after node tools/build.js), or via bash tools/verify.sh sheet-a11y.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet } = require('./lib');
const AXE = fs.readFileSync(path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const SHEETS = ['sorc-warlock-bard', 'stoutreed', 'warlock-high'];
const FAIL_RULES = ['label-content-name-mismatch', 'target-size', 'nested-interactive', 'aria-prohibited-attr'];   // (+2: QA report 26 Nov, #3 and #5)
// Known short of 44 px with dead space beside it, each looked at: the spell-slot column's "Pact Magic" heading at
// 320 px is 40 px tall (the slot chip under it is plain text).
const ALLOW = [/^\.term Pact Magic$/];

const tabsOf = p => p.$$eval('.tab', ts => ts.filter(t => t.offsetParent).map(t => t.dataset.tab));
const show = async (p, k) => { await p.evaluate(k => showTab(k), k); await p.waitForTimeout(250); };
const axeRun = p => p.evaluate(async () => (await axe.run(document, { rules: { 'label-content-name-mismatch': { enabled: true } } }))
  .violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')) })));

// The tap audit for what's on screen now: [{k (class or tag + text), W, H, dead, inline}] for each control under 44 px.
const tapAudit = (p, scope) => p.evaluate(scope => {
  const SEL = 'button,a[href],summary,input:not([type=hidden]),select,[role=button],[tabindex]:not([tabindex="-1"])', out = [];
  const clipped = e => { const r = e.getBoundingClientRect(); for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
    if (getComputedStyle(a).overflow === 'visible') continue; const q = a.getBoundingClientRect();
    if (r.right <= q.left || r.left >= q.right || r.bottom <= q.top || r.top >= q.bottom) return true; } return false; };
  const inView = (x, y) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  for (const e of (scope ? document.querySelector(scope) : document).querySelectorAll(SEL)) {
    if (!e.offsetParent || e.closest('[hidden],[inert],.panel:not(.on)') || e.disabled) continue;
    if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) continue;   // in a closed <details>
    if (clipped(e)) continue;   // inside a folded-shut box (overflow hidden, no room): not on screen
    if (!e.closest('header')) e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) continue;   // scrolled out of a strip
    if (e.closest('#tabs') && (r.left < 36 || r.right > innerWidth - 36)) continue;   // a tab under a ‹ › arrow
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const own = (x, y) => { if (!inView(x, y)) return true; const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); };
    if (!own(cx, cy)) { const h = document.elementFromPoint(cx, cy), o = h && h.closest(SEL);   // its middle is under something
      if (o && !o.contains(e)) out.push({ k: 'covered by ' + (o.className || o.tagName) + ': ' + (e.className || e.tagName) + ' ' + e.textContent.trim().slice(0, 20), W: 0, H: 0, dead: false, inline: false, covered: true });
      continue; }
    const reach = (sx, sy) => { let d = 0; while (d < 22 && own(cx + sx * (d + 1), cy + sy * (d + 1))) d++; return d; };
    const W = reach(-1, 0) + reach(1, 0) + 1, H = reach(0, -1) + reach(0, 1) + 1;
    if (W >= 44 && H >= 44) continue;
    const other = h => h && h !== e && !e.contains(h) && h.closest(SEL);
    const dead = [[0, -21], [0, 21], [-21, 0], [21, 0]].some(([dx, dy]) => { const x = cx + dx, y = cy + dy; if (!inView(x, y)) return false;
      const h = document.elementFromPoint(x, y); return !(h && (h === e || e.contains(h))) && !other(h); });
    const inline = [...e.parentElement.childNodes].some(n => n.nodeType === 3 && /[a-z]{2}/i.test(n.textContent));
    const cls = typeof e.className === 'string' && e.className ? '.' + e.className.split(' ').slice(0, 2).join('.') : e.tagName.toLowerCase();
    out.push({ k: cls + ' ' + (e.getAttribute('aria-label') || e.textContent).trim().replace(/\s+/g, ' ').slice(0, 30), W, H, dead, inline });
  }
  return out;
}, scope);

withBrowser(async b => {
  const counts = {}, taps = [];
  for (const s of SHEETS) {
    // ── axe at 390 px ──
    const p = await openSheet(b, s, 390); await p.addScriptTag({ content: AXE });
    const seen = new Set(), bad = {}, tally = id => (counts[id] = (counts[id] || 0) + 1);
    const take = (where, vs) => { for (const v of vs) for (const n of v.nodes) { if (seen.has(v.id + n)) continue; seen.add(v.id + n); tally(v.id);
      if (FAIL_RULES.includes(v.id)) (bad[v.id] = bad[v.id] || []).push(where + ': ' + n.slice(-60)); } };
    for (const t of await tabsOf(p)) { await show(p, t); take(t, await axeRun(p)); }
    await show(p, 'combat');
    for (const [name, open, shut] of [['menu', () => p.click('#menubtn'), () => p.keyboard.press('Escape')],
      ['rest', () => p.evaluate(() => openRest('choose')), () => p.keyboard.press('Escape')],
      ['hp drawer', () => p.click('.hptile'), () => p.keyboard.press('Escape')]]) {
      await open(); await p.waitForTimeout(450); take(name, await axeRun(p)); await shut(); await p.waitForTimeout(350);
    }
    for (const id of FAIL_RULES) check(s + ': axe finds no ' + id + ' on any tab or open window', !bad[id], bad[id] && bad[id].slice(0, 8));
    check(s + ': no page errors (axe run)', !p.errs.length, p.errs);
    await p.close2();

    // ── the 44 px audit at 320 and 390 px ──
    for (const w of [320, 390]) {
      const q = await openSheet(b, s, w), u24 = [], dead = [];
      for (const t of [...await tabsOf(q), 'gear+coins']) {
        if (t === 'gear+coins') { await show(q, 'gear'); if (!await q.evaluate(() => { const d = document.querySelector('.panel.on details.coinuse'); if (d) d.open = true; return !!d; })) continue; await q.waitForTimeout(250); }
        else await show(q, t);
        for (const x of await tapAudit(q, t === 'gear+coins' ? '.panel.on details.coinuse' : null)) {   // (the open pop-up: only what's in it; it sits over the coins)
          const line = t + ': ' + x.k + ' ' + x.W + '×' + x.H;
          if (x.covered) u24.push(t + ': ' + x.k);   // another control's tap area sits over its middle
          else if (Math.min(x.W, x.H) < 24 && !x.inline) u24.push(line);
          else if (x.dead && !x.inline && !ALLOW.some(re => re.test(x.k))) dead.push(line);
        } }
      check(s + ' at ' + w + ' px: no control with a tap area under 24 px or under another one\'s', !u24.length, [...new Set(u24)].slice(0, 10));
      check(s + ' at ' + w + ' px: no control under 44 px with empty space beside it', !dead.length, [...new Set(dead)].slice(0, 10));
      taps.push(s + ' ' + w + ': ' + new Set(u24).size + ' under 24, ' + new Set(dead).size + ' under 44 beside empty space');
      await q.close2();
    }
  }

  // ── keyboard paths (one sheet, 390 px) ──
  const p = await openSheet(b, 'sorc-warlock-bard', 390);
  const act = () => p.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.dataset.tab || a.className || a.tagName) : null; });
  await p.focus('#tabs .tab[aria-selected="true"]');
  const first = await p.$eval('#tabs .tab[aria-selected="true"]', t => t.dataset.tab);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
  const r1 = await p.evaluate(() => { const a = document.activeElement, sel = document.querySelector('#tabs .tab[aria-selected="true"]'); return { focus: a && a.dataset.tab, sel: sel && sel.dataset.tab }; });
  check('→ on the tab bar: focus moves to the newly selected tab', r1.focus && r1.focus === r1.sel && r1.sel !== first, { first, ...r1 });
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
  const r2 = await p.evaluate(() => { const a = document.activeElement, sel = document.querySelector('#tabs .tab[aria-selected="true"]'); return { focus: a && a.dataset.tab, sel: sel && sel.dataset.tab }; });
  check('a second → steps on from there, focus still with it', r2.focus === r2.sel && r2.sel !== r1.sel, r2);
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(150);
  const r3 = await p.evaluate(() => { const a = document.activeElement, sel = document.querySelector('#tabs .tab[aria-selected="true"]'); return { focus: a && a.dataset.tab, sel: sel && sel.dataset.tab }; });
  check('← goes back one, focus with it', r3.focus === r3.sel && r3.sel === r1.sel, r3);
  await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  check('Enter on the focused tab keeps that tab', await p.$eval('#tabs .tab[aria-selected="true"]', t => t.dataset.tab) === r1.sel);
  await p.evaluate(() => showTab('combat')); await p.waitForTimeout(200);
  for (const [name, btn, box] of [['☰ menu', '#menubtn', '#menubox'], ['Rest', '#restbtn', '#restbox']]) {
    if (!await p.$(btn + ':visible')) { check(name + ': its button is on the sheet', false); continue; }
    await p.focus(btn); await p.keyboard.press('Enter'); await p.waitForTimeout(450);
    const inside = await p.evaluate(box => { const a = document.activeElement, b = document.querySelector(box); return !!(b && !b.hidden && a && b.contains(a) && a !== b); }, box);
    check(name + ': Enter opens it with focus on its first control', inside, await act());
    await p.keyboard.press('Escape'); await p.waitForTimeout(450);
    check(name + ': Escape closes it and focus goes back to ' + btn, await p.evaluate(b => document.activeElement === document.querySelector(b), btn), await act());
  }
  await p.click('#menubtn'); await p.waitForTimeout(450);
  check('☰ opened by a tap leaves focus alone (no jump into the menu)', !await p.evaluate(() => document.querySelector('#menubox').contains(document.activeElement) && document.activeElement !== document.querySelector('#menubox')));
  check('no page errors (keyboard paths)', !p.errs.length, p.errs);
  await p.close2();
  console.log('tap audit: ' + taps.join('; '));
  console.log('axe findings, all rules, unique nodes over ' + SHEETS.join(', ') + ': ' + JSON.stringify(counts));
});
