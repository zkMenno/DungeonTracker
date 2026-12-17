// A player's handout window on the sheet (src/engine/23c-handouts.js hoMenuRow / hoList / hoOpen / hoShell, with
// #934's 🚩 Report on an uploaded picture). ☰ → 📜 Handouts lists the table's handouts; one opens over the sheet (a
// note as text, a picture through SHEET.handoutPic, "couldn't load" when that fails); All handouts goes back to the
// list; Report closes the window and opens the report with the handout's ref; the table's DM gets no Report; Escape
// closes. The table and its handouts are stand-ins (no server): e2e-handouts and e2e-report prove the live path; this
// test runs the engine code the coverage gate counts (#946).
// Run: node tools/test/handout-window.js (after the build).
const path = require('path');
const { check, withBrowser, DIST, url, covPage } = require('./lib');
const PIC_FAILED = require('../../src/text/sheet.json').handouts.picFailed;   // the text the sheet shows (src/text)

const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#c33"/></svg>');

withBrowser(async browser => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.addInitScript(pic => { window.SHEET = { character: { id: 'hotest' },
    handoutPic: async h => { if (h.id === 'h3') throw new Error('gone'); return pic; } }; }, PIC);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await covPage(p);
  await p.goto(url(path.join(DIST, 'apptester2.html')));
  await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
  await p.evaluate(() => { window.__fb = []; window.openFeedback = (k, o) => window.__fb.push([k, o]);
    HO.table = 'tbl000000000001';
    HO.items = [{ id: 'h1', kind: 'note', title: 'The letter', note: 'Meet me at the mill.\nCome alone.', shown: 3 },
      { id: 'h2', kind: 'image', title: 'Map of the mill', note: 'Drawn in a hurry', shown: 2 },
      { id: 'h3', kind: 'image', title: '', shown: 1 }]; });

  // ☰ → 📜 Handouts (3) → the list (the row sits in ☰'s table part, srMenuRow, which needs a live table: put it in by hand)
  const row = await p.evaluate(() => { if (!menuOpen) toggleMenu(); document.querySelector('#menubox').insertAdjacentHTML('beforeend', hoMenuRow());
    const b = document.querySelector('#homenu [data-ho="list"]'); return b ? b.textContent : ''; });
  check('☰ shows 📜 Handouts with the count', /3/.test(row), row);
  await p.click('#homenu [data-ho="list"]');
  const list = await p.evaluate(() => ({ menu: menuOpen, n: document.querySelectorAll('.homodal .holist [data-ho="open"]').length, focus: document.activeElement && document.activeElement.dataset.id }));
  check('…a tap closes ☰ and lists the three, the first one focused', !list.menu && list.n === 3 && list.focus === 'h1', list);

  // a note: its text, no Report (not an upload)
  await p.click('.homodal [data-ho="open"][data-id="h1"]');
  const note = await p.evaluate(() => ({ t: (document.querySelector('.homodal .hotext') || {}).textContent, rep: !!document.querySelector('.homodal [data-ho="report"]') }));
  check('a note opens as its text, with no Report', /Meet me at the mill/.test(note.t || '') && !note.rep, note);

  // back to the list, then a picture: shown, with its line and 🚩 Report
  await p.click('.homodal [data-ho="back"]');
  await p.click('.homodal [data-ho="open"][data-id="h2"]');
  await p.waitForFunction(pic => { const i = document.querySelector('#hoimg'); return i && i.src === pic; }, PIC);
  const pic = await p.evaluate(() => ({ line: (document.querySelector('.homodal .holine') || {}).textContent, rep: !!document.querySelector('.homodal [data-ho="report"][data-id="h2"]') }));
  check('All handouts goes back; a picture shows with its line and 🚩 Report', pic.line === 'Drawn in a hurry' && pic.rep, pic);
  await p.click('.homodal [data-ho="report"]');
  const fb = await p.evaluate(() => ({ fb: window.__fb, open: !!document.querySelector('.homodal') }));
  check('…Report closes the window and opens the report with the handout\'s ref and title',
    !fb.open && fb.fb.length === 1 && fb.fb[0][0] === 'report' && fb.fb[0][1].ref === 'handout:h2' && fb.fb[0][1].label === 'Map of the mill', fb);

  // a picture that can't load says so; Escape closes
  await p.evaluate(() => hoOpen('h3'));
  await p.waitForFunction(() => !document.querySelector('#hoimg'));
  const failed = await p.evaluate(() => document.querySelector('.homodal .hopic').textContent);
  check('a picture that can\'t load says so in its place', failed === PIC_FAILED, failed);
  await p.keyboard.press('Escape');
  check('…Escape closes the window', !(await p.$('.homodal')));

  // the table's DM: no Report on a picture (theirs to change)
  await p.evaluate(() => { SR.table = { id: 'tbl000000000001', dm: true }; hoOpen('h2'); });
  check('the table\'s DM: the picture opens, with no Report', !!(await p.$('.homodal #hoimg')) && !(await p.$('.homodal [data-ho="report"]')));
  await p.evaluate(() => { hoClose(); SR.table = null; });

  check('no page errors', !p.errs.length, p.errs);
  if (p.covDone) await p.covDone(); await ctx.close();
});
