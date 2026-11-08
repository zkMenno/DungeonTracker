// Edge cases of the device and the character, on the claude.ai sheets (the same engine as the web app's sheet). Why:
// players open their sheet on tiny or zoomed screens, in private windows, on full phones and with only a keyboard,
// and some characters have no weapons, no spells or are level 1 or 20; none of that may break the sheet.
//   • storage that throws on every read and write (private mode, blocked site data): the sheet opens, HP and a roll work
//   • storage full (quota exceeded on writes): one "nothing is kept on this device" note, the change still holds
//   • 320 px wide, a laptop at 200 % zoom (640 px), a phone in landscape (844 × 390): no sideways scroll on any tab,
//     and the roll sheet fits the screen (or scrolls inside itself) with its close button on screen
//   • keyboard only: Tab to an attack, Enter (focus moves to the roll sheet's options), roll with advantage, roll
//     damage, Tab to close: every step reachable (lines starting KNOWN: focus and Escape issues reported, not fixed)
//   • a sheet with no weapons, one with no spells, a level 1 and a level 20 character: every tab draws, no NaN
// Run: node tools/test/edge-screens.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, offlineExternal, fixtureSheet, wait, shot, SHEETS } = require('./lib');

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
    await p.goto('file://' + SHEETS['rogue-fighter']); await p.waitForTimeout(900);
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
    await p.goto('file://' + SHEETS['rogue-fighter']); await p.waitForTimeout(900);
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

  // ── keyboard only: attack → advantage → damage → Escape ──
  { const p = await openSheet(browser, 'rogue-fighter', 1280);
    await p.evaluate(() => showTab('combat'));
    const tabTo = async (sel, max) => { for (let i = 0; i < max; i++) { await p.keyboard.press('Tab');
        if (await p.evaluate(s => !!(document.activeElement && document.activeElement.matches(s)), sel)) return i + 1; } return 0; };
    const n1 = await tabTo('[data-hit]', 250);
    check('keyboard: an attack button is reached with Tab', n1 > 0, n1);
    await p.keyboard.press('Enter'); await p.waitForTimeout(600);
    const inDock = await p.evaluate(() => !!document.activeElement.closest('#dock'));
    const n2 = inDock && await p.evaluate(() => document.activeElement.matches('.atkopt')) ? 1 : await tabTo('#dock .atkopt.adv', 30);
    check('keyboard: Enter opens the roll sheet and its options are next (focus moved into it, or a few Tabs away)', n2 > 0, { inDock, n2 });
    if (!await p.evaluate(() => document.activeElement.matches('#dock .atkopt.adv'))) await tabTo('#dock .atkopt.adv', 10);
    await p.keyboard.press('Enter'); await wait(p);
    const n3 = await tabTo('#dock [data-act="rolldmg"]', 40);
    check('keyboard: the hit is rolled and "roll damage" is reached with Tab', n3 > 0 && await p.evaluate(() => !!cur), n3);
    await p.keyboard.press('Enter'); await wait(p);
    const dmg = await p.evaluate(() => ({ ok: !!(cur && cur.dmg), lost: document.activeElement === document.body }));
    // KNOWN (reported 8 Nov, not fixed here: the roll card is the combat code's): each roll step redraws the card, so
    // focus falls back to the page body and the next Tab starts from the top; and Escape doesn't close the card
    if (dmg.lost) console.log('KNOWN keyboard: after a roll step focus falls back to the page body (the roll card is redrawn)');
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    if (await p.evaluate(() => !document.querySelector('#dock').hidden)) console.log('KNOWN keyboard: Escape doesn\'t close the roll card');
    const n4 = await tabTo('#dock [data-act="close"]', 60); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    const after = await p.evaluate(() => ({ open: !document.querySelector('#dock').hidden, body: document.activeElement === document.body || !document.activeElement }));
    if (after.body) console.log('KNOWN keyboard: after closing the roll card focus is on the page body, not back on the Attack button');
    check('keyboard: damage rolled; the card\'s close button is reached with Tab and closes it', dmg.ok && n4 > 0 && !after.open, { dmg, n4, after });
    check('keyboard: no page errors', !p.errs.length, p.errs);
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
