// Edge cases of the device and the character, on the test sheets (the web app's sheet, tools/test/lib.js). Why:
// players open their sheet on tiny or zoomed screens, in private windows, on full phones and with only a keyboard,
// and some characters have no weapons, no spells or are level 1 or 20; none of that may break the sheet.
//   • storage that throws on every read and write (private mode, blocked site data): the sheet opens, HP and a roll work
//   • storage full (quota exceeded on writes): one "nothing is kept on this device" note, the change still holds
//   • 320 px wide, a laptop at 200 % zoom (640 px), a phone in landscape (844 × 390): no sideways scroll on any tab,
//     and the roll sheet fits the screen (or scrolls inside itself) with its close button on screen
//   • the 320 px and landscape screens again with the tabs at the bottom (☰ → Tabs, 8 Nov): the roll card stands on
//     the bar, every tab's pager clears it
//   • keyboard only: Tab to an attack, Enter (focus moves to the roll sheet's options), roll with advantage (focus on
//     "Roll damage"), roll damage, Escape closes the card (not while a dialog is on top) and focus is back on the attack;
//     the same for a save from the Stats list
//   • a sheet with no weapons, one with no spells, a level 1 and a level 20 character: every tab draws, no NaN
// Run: node tools/test/edge-screens.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, offlineExternal, fixtureSheet, wait, shot, SHEETS, url } = require('./lib');

// every tab shown in turn: → {wide: tabs with a sideways scroll, nan: a "NaN" seen, notDrawn}
const tabsCheck = p => p.evaluate(async () => {
  const out = { wide: [], nan: '', notDrawn: '' };
  for (const [t] of PACK.tabs) { showTab(t); await new Promise(r => setTimeout(r, 120));
    const w = document.documentElement.scrollWidth; if (w > innerWidth + 1) out.wide.push(t + ' ' + w + 'px');
    const txt = document.body.innerText, m = txt.match(/.{0,30}\bNaN\b.{0,30}/), d = txt.match(/couldn’t be drawn/);
    if (m && !out.nan) out.nan = t + ': ' + m[0]; if (d) out.notDrawn = t; }
  return out;
});
// the open roll sheet: inside the screen (or scrolling inside itself), its close button on screen
const dockFits = p => p.evaluate(() => {
  const d = document.querySelector('#dock .roll') || document.querySelector('#dock'); if (!d) return { none: true };
  const r = d.getBoundingClientRect(), x = d.querySelector('[data-act="close"]'), xr = x && x.getBoundingClientRect();
  const scrolls = d.scrollHeight > d.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(d).overflowY);
  return { fits: (r.bottom <= innerHeight + 1 && r.top >= -1) || scrolls, close: !!xr && xr.top >= 0 && xr.bottom <= innerHeight && xr.right <= innerWidth + 1, w: r.width, vw: innerWidth };
});

withBrowser(async browser => {
  // ── storage that throws (private mode) ──
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    await ctx.addInitScript(() => { const no = () => { throw new DOMException('blocked', 'SecurityError'); };
      Object.defineProperty(window, 'localStorage', { get: no }); Object.defineProperty(window, 'sessionStorage', { get: no }); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(url(SHEETS['rogue-fighter'])); await p.waitForTimeout(900);
    const r = await p.evaluate(async () => { const hp = S.hp; S.hp = Math.max(0, hp - 3); save(); paintVitals();
      attackSetup('Shortbow'); await new Promise(res => setTimeout(res, 400));
      return { app: !!document.querySelector('#vitals .hptile'), hp: S.hp, was: hp, dock: !!document.querySelector('#dock .atkopt') }; });
    check('storage blocked (private mode): the sheet opens, HP changes and an attack opens', r.app && r.hp === Math.max(0, r.was - 3) && r.dock && !errs.length, { r, errs });
    await ctx.close(); }

  // ── storage full ──
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    await ctx.addInitScript(() => { const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (window.__full) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(url(SHEETS['rogue-fighter'])); await p.waitForTimeout(900);
    const r = await p.evaluate(async () => { window.__full = true; const hp = S.hp; S.hp = Math.max(0, hp - 2); save(); S.temp = 4; save(); paintVitals();
      await new Promise(res => setTimeout(res, 300));
      return { toasts: [...document.querySelectorAll('.toast')].filter(t => t.getAttribute('role') === 'alert').length, mem: DIRTY_MEM > 0, hp: S.hp, want: Math.max(0, hp - 2), temp: S.temp }; });
    check('storage full: one note that nothing is kept on this device, the change still holds (and waits in memory to be sent)', r.toasts === 1 && r.mem && r.hp === r.want && r.temp === 4 && !errs.length, { r, errs });
    await ctx.close(); }

  // ── small, zoomed and landscape screens ──
  for (const [w, h, what] of [[320, 640, '320 px phone'], [640, 400, 'laptop at 200 % zoom (640 × 400)'], [844, 390, 'phone in landscape (844 × 390)']]) {
    for (const sheet of w === 320 ? ['sorc-warlock-bard', 'rogue-fighter'] : ['sorc-warlock-bard']) {
      const p = await openSheet(browser, sheet, w); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(200);
      const t = await tabsCheck(p);
      await p.evaluate(() => showTab('combat'));
      await p.evaluate(() => attackSetup(D.weapons[0].name)); await p.waitForTimeout(500);
      const d1 = await dockFits(p);
      await p.click('#dock .atkopt.adv').catch(() => {}); await wait(p);
      await p.click('#dock [data-act="rolldmg"]').catch(() => {}); await wait(p);
      const d2 = await dockFits(p);
      await shot(p, 'edge-' + sheet + '-' + w + 'x' + h);
      check(what + ', ' + sheet + ': no sideways scroll on any tab, nothing undrawn, no NaN', !t.wide.length && !t.notDrawn && !t.nan, t);
      check(what + ', ' + sheet + ': the roll sheet fits (or scrolls in itself) with its close button on screen, through hit and damage', !d1.none && d1.fits && d1.close && d2.fits && d2.close && d2.w <= d2.vw + 1, { d1, d2 });
      check(what + ', ' + sheet + ': no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
  }

  // ── the same small screens with the tabs at the bottom (☰ → Tabs: Bottom, §15; Menno, 8 Nov): the roll card stands
  // on the bar through hit and damage, whole or scrolling in itself, close button on screen; every tab clears the bar ──
  for (const [w, h, what] of [[320, 640, '320 px phone'], [844, 390, 'phone in landscape (844 × 390)']]) {
    const p = await openSheet(browser, 'sorc-warlock-bard', w); await p.setViewportSize({ width: w, height: h });
    await p.evaluate(() => setTabBar('bottom')); await p.waitForTimeout(300);
    const t = await tabsCheck(p);
    const ends = await p.evaluate(async () => { const out = [];
      for (const k of visTabs()) { showTab(k); await new Promise(r => setTimeout(r, 100)); scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 120));
        const top = document.querySelector('#tabbar').getBoundingClientRect().top, pg = [...document.querySelectorAll('#pager .btn')].map(x => x.getBoundingClientRect().bottom);
        if (!pg.length || Math.max(...pg) > top - 4) out.push({ k, pager: pg.map(Math.round), top: Math.round(top) }); }
      showTab('combat'); scrollTo(0, 0); return out; });
    await p.evaluate(() => attackSetup(D.weapons[0].name)); await p.waitForTimeout(500);
    const onBar = () => p.evaluate(() => { const d = document.querySelector('#dock .roll'), bar = document.querySelector('#tabbar').getBoundingClientRect(); if (!d) return { none: true };
      const r = d.getBoundingClientRect(), x = d.querySelector('[data-act="close"]'), xr = x && x.getBoundingClientRect();
      const scrolls = d.scrollHeight > d.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(d).overflowY);
      return { inBar: document.body.classList.contains('tabsbottom'), bottom: Math.round(r.bottom), top: Math.round(r.top), bar: Math.round(bar.top), scrolls, close: !!xr && xr.top >= 0 && xr.bottom <= bar.top }; });
    const d1 = await onBar();
    await p.click('#dock .atkopt.adv').catch(() => {}); await wait(p);
    await p.click('#dock [data-act="rolldmg"]').catch(() => {}); await wait(p);
    const d2 = await onBar();
    await shot(p, 'edge-tabbar-' + w + 'x' + h);
    const ok = d => !d.none && d.inBar && d.bottom <= d.bar + 1 && d.top >= -1 && d.close;
    check(what + ', tabs at the bottom: no sideways scroll on any tab; every tab\'s ‹ › pager shows above the bar', !t.wide.length && !t.nan && !ends.length, { t, ends });
    check(what + ', tabs at the bottom: the roll card stands on the bar (not under it), close button on screen, through hit and damage', ok(d1) && ok(d2), { d1, d2 });
    check(what + ', tabs at the bottom: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── keyboard only: attack → advantage → damage → Escape ──
  // (focus and Escape were KNOWN issues until 8 Nov 2026: each roll step redrew the card and focus fell back to the page,
  // Escape didn't close the card, and after closing focus was nowhere; §4 rollFocus / rollBack and its Escape now)
  { const p = await openSheet(browser, 'rogue-fighter', 1280);
    await p.evaluate(() => showTab('combat'));
    const tabTo = async (sel, max, key = 'Tab') => { for (let i = 0; i < max; i++) { await p.keyboard.press(key);
        if (await p.evaluate(s => !!(document.activeElement && document.activeElement.matches(s)), sel)) return i + 1; } return 0; };
    const focus = () => p.evaluate(() => { const a = document.activeElement; return { inCard: !!(a && a.closest('#dock > .wrap > .roll')), body: !a || a === document.body,
      act: a && a.dataset ? (a.dataset.act || '') : '', hit: a && a.dataset ? (a.dataset.hit || '') : '', cls: a ? a.className : '' }; });
    const open = () => p.evaluate(() => !document.querySelector('#dock').hidden);
    const n1 = await tabTo('[data-hit]', 250);
    check('keyboard: an attack button is reached with Tab', n1 > 0, n1);
    const opener = await p.evaluate(() => document.activeElement.dataset.hit);
    await p.keyboard.press('Enter'); await p.waitForTimeout(600);
    const f1 = await focus();
    // (since 8 Nov Attack rolls at once; the Advantage / Normal / Disadvantage question only comes when a choice has to
    // be made before the roll, e.g. 💢 Go reckless, or when this device asks for it)
    const asked = /atkopt/.test(f1.cls);
    check('keyboard: Enter rolls the attack (or asks first) and focus moves into the roll sheet', f1.inCard || (!f1.body && await open()), f1);
    if (asked) { if (!await p.evaluate(() => document.activeElement.matches('#dock .atkopt.adv'))) await tabTo('#dock .atkopt.adv', 10);
      await p.keyboard.press('Enter'); }
    await wait(p);
    const f2 = await focus();
    check('keyboard: after the hit is rolled, focus is on the card\'s next step ("Roll damage"), not the page', f2.inCard && f2.act === 'rolldmg' && await p.evaluate(() => !!cur), f2);
    await p.keyboard.press('Enter'); await wait(p);
    const dmg = await p.evaluate(() => !!(cur && cur.dmg)), f3 = await focus();
    check('keyboard: Enter on it rolls the damage, and focus stays on the card (its primary control)', dmg && f3.inCard && !f3.body, { dmg, f3 });
    await p.keyboard.press('Escape'); await p.waitForTimeout(700);
    const f4 = await focus();
    check('keyboard: Escape closes the roll card', !await open(), f4);
    check('keyboard: …and focus goes back to the attack button that opened it', f4.hit === opener, { f4, opener });
    // Escape with a dialog or a bubble on top closes that first, and the card stays
    await p.keyboard.press('Enter'); await wait(p);   // (the attack rolls at once since 8 Nov: let the dice land first)
    await p.evaluate(() => { confirmBox('Test', 'A dialog over the roll card', 'OK'); }); await p.waitForTimeout(200);
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    const dlg = await p.evaluate(() => ({ dialog: !!document.querySelector('.modal'), card: !document.querySelector('#dock').hidden }));
    check('keyboard: Escape with a dialog over the roll card closes the dialog only', !dlg.dialog && dlg.card, dlg);
    // the card's × by keyboard closes it too (it sits before the options: Shift+Tab), and focus goes back again
    const n4 = await tabTo('#dock [data-act="close"]', 10, 'Shift+Tab'); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    const f5 = await focus();
    check('keyboard: the card\'s close button is reached with Shift+Tab and closes it; focus back on the attack', n4 > 0 && !await open() && f5.hit === opener, { n4, f5 });
    check('keyboard: no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // ── keyboard: a save from the Stats list, its card closed with Escape: focus back on that save's roll button ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    await p.evaluate(() => showTab('stats'));
    const k = await p.evaluate(() => { const b = [...document.querySelectorAll('[data-panel="stats"] .rollpill[data-save]')].find(x => x.offsetParent); return b ? b.dataset.save : null; });
    // states, not fixed pauses (R13, #403): the card open with focus in it, then closed with focus back on the save
    const shut = () => p.waitForFunction(k => document.querySelector('#dock').hidden && document.activeElement.dataset.save === k, k, { timeout: 5000 }).catch(() => {});
    await p.focus('[data-panel="stats"] .rollpill[data-save="' + k + '"]'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => !document.querySelector('#dock').hidden && !!document.activeElement.closest('#dock'), null, { timeout: 5000 }).catch(() => {});
    const r1 = await p.evaluate(() => ({ open: !document.querySelector('#dock').hidden, inCard: !!document.activeElement.closest('#dock') }));
    await p.keyboard.press('Escape'); await shut();
    const r2 = await p.evaluate(() => ({ open: !document.querySelector('#dock').hidden, save: document.activeElement.dataset.save || '' }));
    check('keyboard: a save opened with Enter puts focus on its card; Escape closes it and focus is back on that save', k && r1.open && r1.inCard && !r2.open && r2.save === k, { k, r1, r2 });
    // #403: Escape a moment before the dice land. The landing repaints the card in place while it slides away (200 ms);
    // that used to cancel the close, so the card came back with focus on the page. Here the landing's own repaint
    // runs straight after Escape, in one go, so the timing can't miss the window.
    await p.focus('[data-panel="stats"] .rollpill[data-save="' + k + '"]'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => !document.querySelector('#dock').hidden && !!document.activeElement.closest('#dock'), null, { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (!document.querySelector('#dock').hidden) paintCheck(true, false); });
    await shut();
    const r3 = await p.evaluate(() => ({ open: !document.querySelector('#dock').hidden, save: document.activeElement.dataset.save || '' }));
    check('keyboard: Escape just before the dice land still closes the card, and focus is back on that save', !r3.open && r3.save === k, r3);
    await p.close2(); }

  // ── the open Inspiration & Blessings box (Menno, 8 Nov): bar and rows one panel, at 320 px and 1100 px ──
  // The list hangs from the bar (its top on the bar's bottom edge, the same left and right edges: the bar is the
  // summary's ::before, 8 px wider on each side), tinted with a border, the bar's bottom corners square; each row's
  // button on the panel's right (inside its 12 px padding) and centred on the row; "Roll d8" on one line.
  for (const [w, scheme] of [[320, 'dark'], [1100, 'light']]) {
    const p = await openSheet(browser, 'rogue-fighter', w, scheme);
    await p.evaluate(() => rollCheckMode('Wisdom save', D.saves.find(s => s.a === 'wis').bonus, 'norm')); await wait(p);
    await p.click('#dock details.boosts > summary'); await p.waitForTimeout(500);
    const b = await p.evaluate(() => {
      const d = document.querySelector('#dock details.boosts'), sum = d.querySelector('summary'), l = d.querySelector('.boostlist'), lr = l.getBoundingClientRect(), sr = sum.getBoundingClientRect();
      const cs = getComputedStyle(l), bar = getComputedStyle(sum, '::before'), z = parseFloat(getComputedStyle(d.closest('.roll')).zoom) || 1;   // (the card is zoomed 1.15 on a wide screen)
      const rows = [...l.querySelectorAll(':scope > .opt')].filter(o => o.querySelector('.btn')).map(o => { const r = o.getBoundingClientRect(), x = o.querySelector('.btn').getBoundingClientRect();
        return { right: Math.round((lr.right - x.right) / z), mid: Math.round(((x.top + x.bottom) / 2 - (r.top + r.bottom) / 2) / z) }; });
      const bd = l.querySelector('.bardrow > .btn');
      // H11-9 (Menno, 2 Dec): the die chips start where the Bardic Inspiration text does (after its bullet)
      const chip = l.querySelector('.bardseg button'), od = l.querySelector('.bardopt .od'), odPad = od ? parseFloat(getComputedStyle(od).paddingLeft) : 0;
      const chipAlign = chip && od ? Math.round((chip.getBoundingClientRect().left - od.getBoundingClientRect().left) / z - odPad) : null;
      return { open: d.open, top: Math.round((lr.top - sr.bottom) / z), left: Math.round((sr.left - lr.left) / z), right: Math.round((lr.right - sr.right) / z),
        tint: cs.backgroundColor !== 'rgba(0, 0, 0, 0)', border: cs.borderLeftStyle === 'solid' && parseFloat(cs.borderLeftWidth) > 0 && cs.borderTopStyle === 'none', square: bar.borderBottomLeftRadius === '0px' && bar.borderBottomRightRadius === '0px',
        rows, bardOneLine: !!bd && bd.getBoundingClientRect().height / z < 50, chipAlign };
    });
    check(w + ' px ' + scheme + ': the open Inspiration box\'s rows are inside the same panel as its bar (edges line up, tinted, bordered, bar\'s bottom corners square)',
      b.open && Math.abs(b.top - 5) <= 1 && Math.abs(b.left - 8) <= 1 && Math.abs(b.right - 8) <= 1 && b.tint && b.border && b.square, b);
    check(w + ' px ' + scheme + ': each row\'s button on the panel\'s right, centred on its row; Roll d8 on one line',
      b.rows.length >= 2 && b.rows.every(r => Math.abs(r.right - 13) <= 1 && Math.abs(r.mid) <= 1) && b.bardOneLine, b.rows);
    check(w + ' px ' + scheme + ': the Bardic Inspiration die chips line up with its text, not its bullet (H11-9)', b.chipAlign !== null && Math.abs(b.chipAlign) <= 1, b.chipAlign);
    await shot(p, 'edge-boosts-open-' + w + '-' + scheme);
    check(w + ' px ' + scheme + ' Inspiration box: no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // ── characters: no weapons, no spells, level 1, level 20 ──
  const variants = [
    ['no weapons', fixtureSheet('rogue-fighter', d => { d.inventory = d.inventory.filter(i => i.filter !== 'Weapon' && !i.damage); }, 'edge-noweapons')],
    ['no spells', fixtureSheet('sorc-warlock-bard', d => { d.spells = []; d.slotsUsed = []; d.pactUsed = []; }, 'edge-nospells')],
    ['level 1', fixtureSheet('rogue-fighter', d => { d.classes = [Object.assign(d.classes[0], { level: 1, used: 0, features: d.classes[0].features.filter(f => f.level <= 1) })]; }, 'edge-level1')],
    ['level 20', 'sorc-warlock-bard']];
  for (const [what, f] of variants) {
    const p = await openSheet(browser, f, 390);
    const t = await tabsCheck(p);
    const r = await p.evaluate(() => ({ lvl: D.totalLevel, weapons: D.weapons.length, unarmed: !!D.unarmed || D.weapons.some(w => w.unarmed), spells: (DATA.spells || []).length }));
    check('a sheet with ' + what + ' (level ' + r.lvl + ', ' + r.weapons + ' weapons, ' + r.spells + ' spells): every tab draws, no NaN, no page errors',
      !t.notDrawn && !t.nan && !t.wide.length && !p.errs.length && (what !== 'no weapons' || r.unarmed), { t, r, errs: p.errs });
    await p.close2();
  }
});
