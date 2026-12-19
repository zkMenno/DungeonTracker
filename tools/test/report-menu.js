// ☰ → Report a picture on someone else's sheet (#934, Menno 17 Dec: "reuse 🐞 Feedback"; src/engine/18-menu.js
// reportPics / reportRow, the 'report' action in 20-events.js). A viewer sees one row for the sheet's own uploads: one
// picture opens the report at once, more fold open with a button each. A homebrew item's picture names its table, and
// goes when this account is that table's DM (theirs to change). The owner and a signed-out visitor get no row.
// The web e2e test (e2e-report) proves the dialog and the server; this one runs the engine code the coverage gate counts.
// Run: node tools/test/report-menu.js (after the build).
const path = require('path');
const { check, withBrowser, DIST, url, covPage, openSheet } = require('./lib');

async function viewer(browser, extra) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.addInitScript(x => { window.SHEET = Object.assign({ mine: false, character: { id: 'viewtest' } }, x); }, extra);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await covPage(p);
  await p.goto(url(path.join(DIST, 'stoutreed.html')));
  await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
  // a stand-in for web/feedback.js's dialog: records what the sheet asks it to open
  await p.evaluate(() => { window.__fb = []; window.openFeedback = (k, o) => window.__fb.push([k, o]); });
  p.done = async () => { if (p.covDone) await p.covDone(); await ctx.close(); };
  return p;
}
const rows = p => p.evaluate(() => { if (!menuOpen) toggleMenu(); else paintMenu();
  return [...document.querySelectorAll('[data-act="report"], [data-act="menuview"][data-v="report"]')].map(b => ({ act: b.dataset.act, ref: b.dataset.ref || '', label: b.dataset.label || '', text: b.textContent })); });

withBrowser(async browser => {
  // a portrait only: one row that opens the report at once
  let p = await viewer(browser, { portrait: 'face.jpg' });
  let r = await rows(p);
  check('viewer, a portrait only: one Report row naming the portrait', r.length === 1 && r[0].act === 'report' && r[0].ref === 'portrait:viewtest', r);
  await p.click('[data-act="report"]');
  let fb = await p.evaluate(() => ({ fb: window.__fb, open: menuOpen }));
  check('…a tap opens the report with that ref and closes ☰', fb.fb.length === 1 && fb.fb[0][0] === 'report' && fb.fb[0][1].ref === 'portrait:viewtest' && !fb.open, fb);

  // a custom item's picture and a homebrew one (its table's): the row folds open with one button each
  await p.evaluate(() => { DATA.inventory.push({ id: 'custom-9', custom: true, name: 'Lucky coin' }, { id: 91, hb: true, defId: 7, name: 'Moon blade' });
    IPIC = { at: Date.now(), dm: false, by: new Map([['custom-9', { table: '' }], ['d7', { table: 'tbl000000000001' }]]) }; });
  r = await rows(p);
  check('viewer, three pictures: one folded Report row', r.length === 1 && r[0].act === 'menuview', r);
  await p.evaluate(() => { menuView = 'report'; paintMenu(); });
  r = (await rows(p)).filter(x => x.act === 'report').map(x => x.ref).sort();
  check('…open: a button for the portrait, the custom item and the homebrew item (named by its table)',
    JSON.stringify(r) === JSON.stringify(['itempic:tbl000000000001/d7', 'itempic:viewtest/custom-9', 'portrait:viewtest']), r);
  await p.click('[data-act="report"][data-ref="itempic:viewtest/custom-9"]');
  fb = await p.evaluate(() => window.__fb.slice(-1)[0]);
  check('…the item button reports that item with its name', fb && fb[1].ref === 'itempic:viewtest/custom-9' && fb[1].label === 'Lucky coin', fb);
  await p.evaluate(() => { IPIC.dm = true; });
  await p.evaluate(() => { menuView = 'report'; });
  r = (await rows(p)).filter(x => x.act === 'report').map(x => x.ref);
  check('the table\'s DM: no homebrew picture to report, the custom one stays', !r.some(x => x.indexOf('/d7') >= 0) && r.includes('itempic:viewtest/custom-9'), r);
  check('no page errors (viewer)', !p.errs.length, p.errs); await p.done();

  // a signed-out visitor sees no uploads (#548), and the owner has nothing to report
  p = await viewer(browser, { portrait: 'face.jpg', visitor: true });
  check('a signed-out visitor: no Report row', !(await rows(p)).length);
  await p.done();
  const o = await openSheet(browser, 'stoutreed', 390, 'light');
  await o.evaluate(() => { window.openFeedback = window.openFeedback || (() => {}); window.SHEET.portrait = 'face.jpg'; });
  check('the owner: no Report row', !(await rows(o)).length);
  await o.close2();
});
