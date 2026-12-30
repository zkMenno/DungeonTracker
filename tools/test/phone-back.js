// The phone's Back button inside the sheet (#1243, Menno 30 Dec; src/engine/24-back.js), with a touch screen: Back closes the
// top thing that is open, then goes back through the tabs you came from, then leaves the sheet. Checks Add item step by
// step (details, list, closed), the menu, a drawer, a roll card, an explanation, things closed by their own ×, no dead press
// and no trap, a reload, and that a computer's Back still leaves the sheet at once.
// Run: node tools/test/phone-back.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');
withBrowser(async browser => {
  const phone = { newContext: o => browser.newContext(Object.assign({}, o, { hasTouch: true, isMobile: true })) };
  // the sheet with a page before it, as from the home page
  const start = async (b = phone) => { const p = await openSheet(b, 'rogue-fighter', 390); const u = p.url();
    await p.goto(new URL('/engine/theme.css', u).href); await p.goto(u); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn') && !!document.querySelector('.panel.on'));
    await p.evaluate(() => { if (ui.tab !== 'combat') showTab('combat'); BACK.trail = []; BACK.tab = ui.tab; }); return p; };
  const on = p => /try\.html/.test(p.url());
  const back = async p => { await p.evaluate(() => { history.back(); }).catch(() => {}); await p.waitForTimeout(450); };
  const st = p => p.evaluate(() => ({ tab: ui.tab, open: backLayers(), at: BACK.at, trail: BACK.trail.join() }));
  const tab = async (p, k) => { await p.evaluate(x => document.querySelector('#tabs .tab[data-tab="'+x+'"]').click(), k); await p.waitForFunction(x => ui.tab === x && !animating, k); await p.waitForTimeout(60); };
  {
    const p = await start();
    await tab(p, 'gear'); await p.tap('[data-act="additem"]'); await p.waitForSelector('.irow'); await p.tap('.irow .irpick'); await p.waitForSelector('.idet');
    await back(p); check('Back in an item\'s details: the list again', await p.evaluate(() => !!document.querySelector('.itemmodal .irow') && !document.querySelector('.idet')));
    await p.evaluate(() => { const f = document.querySelector('.itflt [data-g="itrar"]'); f.click(); }); await p.waitForTimeout(80);
    await back(p); check('…with a filter open: only the filter shuts', await p.evaluate(() => !!document.querySelector('.itemmodal') && !document.querySelector('.itflt .fltpop:not([hidden])')));
    await back(p); check('…then the window closes, still on Gear', !(await p.$('.itemmodal')) && (await st(p)).tab === 'gear');
    await back(p); check('…then the tab before', on(p) && (await st(p)).tab === 'combat', await st(p));
    await back(p); check('…then out of the sheet', !on(p), p.url());
    await p.close2();
  }
  {
    const p = await start();
    for (const [name, open, gone] of [
      ['the ☰ menu', () => p.tap('#menubtn'), () => !menuOpen],
      ['the HP drawer', () => p.tap('[data-act="hpmenu"]'), () => !drawerKind],
      ['the rest box', () => p.evaluate(() => document.querySelector('#restbtn').click()), () => document.querySelector('#restbox').hidden],
      ['a roll card', () => p.evaluate(() => document.querySelector('.panel.on .atkbtn').click()), () => document.querySelector('#dock').hidden],
      ['an explanation', () => p.evaluate(() => document.querySelector('.panel.on .term').click()), () => !document.querySelector('#bubble')]]) {
      await open(); await p.waitForFunction(() => backLayers() > 0); await p.waitForTimeout(250);
      for (let i = 0; i < 3 && (await st(p)).open; i++) await back(p);
      check('Back closes ' + name + ', the sheet stays', on(p) && await p.evaluate(gone), await st(p)); }
    // closed by itself: no dead press afterwards
    await tab(p, 'gear');
    for (let i = 0; i < 4; i++) { await p.evaluate(() => document.querySelector('#menubtn').click()); await p.waitForTimeout(250); await p.evaluate(() => document.querySelector('#menubtn').click()); await p.waitForTimeout(250); }
    const s = await st(p); check('opened and closed four times: one entry is kept, not four', s.at <= 3, s);
    await back(p); check('…and the next Back goes to the tab before at once', (await st(p)).tab === 'combat', await st(p));
    await back(p); check('…and the one after that out', !on(p), p.url());
    await p.close2();
  }
  {
    const p = await start();
    for (const k of ['gear', 'stats', 'gear', 'combat', 'stats', 'gear', 'combat']) await tab(p, k);
    const s = await st(p); check('many tab changes: each tab at most once in the way back', s.trail === 'stats,gear', s);
    await back(p); check('…the last one first', (await st(p)).tab === 'gear'); await back(p); check('…then the one before it', (await st(p)).tab === 'stats');
    await back(p); check('…then out: never a trap', !on(p), p.url());
    await p.goForward(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('.panel.on')); await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('.panel.on')); await p.waitForTimeout(300);
    // two fast Backs, the second in the middle of the first one's slide: the tab in between doesn't come back
    await p.evaluate(() => { ui.tab !== 'combat' && showTab('combat'); }); for (const k of ['gear', 'stats']) await tab(p, k);
    await p.evaluate(() => new Promise(r => { history.back(); setTimeout(() => { history.back(); setTimeout(r, 800); }, 80); }));
    check('two fast Backs: two tabs back, nothing left in the trail', (await st(p)).tab === 'combat' && (await st(p)).trail === '', await st(p));
    let n = 0; while (on(p) && n < 4) { await back(p); n++; }
    check('after a reload Back gets out in one press', n === 1, n);
    check('no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  {
    const p = await start(browser);
    await tab(p, 'gear'); await back(p); check('on a computer Back leaves the sheet, as before', !on(p), p.url());
    await p.close2();
  }
});
