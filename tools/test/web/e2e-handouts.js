// Handouts and the DM journal in the browser (#339, map mode gap 3; web/board-handouts.js, the sheet's
// src/engine/23c-handouts.js, web/dm-journal.js; server: server/pb_hooks/handouts.pb.js, server/board_handouts.go).
// Why: a handout is only worth having if it reaches every seated phone and the table's tablet at once, stays in a list
// the players can reopen until the DM removes it, and the DM's journal never leaves the DM's screen.
// Four screens at one code table: the DM (laptop, on the board), Pip's player (a phone, on the sheet), Corwin's
// player (a laptop, on the board) and the table's tablet (the board link, no account).
//   • The DM shows a note: it opens on Pip's sheet, Corwin's board and the tablet within 1 s each.
//   • Pip closes it and reopens it from ☰ → 📜 Handouts; Corwin from the board's 📜 Handouts panel. Players see no
//     Show again or Remove.
//   • The DM uploads a picture with a long, unbreakable title: the tablet opens it with the picture loaded, the title
//     wrapping inside the window. Show again opens the note again everywhere.
//   • An art handout with a line (#695: the superuser writes one with a tag in it), shown again: Pip's sheet and the
//     tablet's board show the line under the picture, as text.
//   • The DM removes the note: it's gone from Pip's list and Corwin's panel, and Pip's open copy closes.
//   • The DM journal on the DM screen: Inscribe, Pin, Edit, Delete. Pip's and Corwin's pages never receive its text
//     (no answer to them carries it, and their pages never show it), and a player's own call to the journal gets 404.
// Screenshots ($OUT, ho-*.png): the DM's panel at 1280, Pip's board panel and the viewer at 390, Pip's sheet window at
// 390, the tablet's picture at 1024, the DM journal at 1280 and 390, light, plus the phone viewer dark.
// Run: node tools/test/web/e2e-handouts.js [server URL], or through bash tools/verify.sh e2e-handouts.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now(), SECRET = 'Mill-trap-' + t;
  // every answer a player's page gets is searched for the journal's text (it must never be there)
  const leaks = [];
  const make = async (email, view, touch, spy) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
    if (spy) p.on('response', async r => { try { const ct = r.headers()['content-type'] || ''; if (!/json|text|javascript/.test(ct) || /event-stream/.test(ct)) return;
      const body = await r.text(); if (body.includes(SECRET)) leaks.push(spy + ' ' + r.url()); } catch (_) {} });
    await watch.signUp(p, B, email); return p;
  };
  const player = async (email, link, view, touch, spy) => {
    const p = await make(email, view, touch, spy);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.sheet = p.url(); return p;
  };
  const a = await player('hoe1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true, 'pip');   // Pip, phone
  const h = await player('hoe2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 }, false, 'corwin');   // Corwin, laptop
  const d = await make('hoed' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Handout night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0]));
  }
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await h.evaluate(id => SR.table && SR.table.id === id, tid), tid);
  // #777: a seated player's sheet opens with one read of the handouts and one of its tables (each was read twice: the
  // handouts again on the first connect, the tables again by the Private-sheet card)
  { const url = a.url(), seen = []; const log = r => { const u = r.url(); if (/board_handouts\/records\?|\/api\/tables\?character=/.test(u)) seen.push(u.includes('board_handouts') ? 'ho' : 'tables'); };
    await a.goto('about:blank'); a.on('request', log); await a.goto(url); await a.waitForSelector('#vitals');
    await a.waitForFunction(() => window.SHEET.pb.realtime.isConnected, null, { timeout: 15000 });
    await a.waitForTimeout(600); a.off('request', log);   // live, then past the 120 ms re-read a first connect used to start
    const n = k => seen.filter(x => x === k).length;
    ok('a seated player\'s sheet open reads the handouts once and its tables once', n('ho') === 1 && n('tables') === 1, seen);
    const pv = await a.evaluate(() => window.SHEET.character.visibility || 'private');
    ok('…on a Private sheet, so the Private-at-a-table card asked too', pv === 'private' && await a.locator('#privnudge').count() === 1, pv); }
  const { call } = watch;
  // #292: a screen that typed the code waits for Allow; the DM taps it, through the route the Allow card uses
  const allowScreen = async (pg, tid) => { for (let i = 0; i < 100; i++) { const r = (await call(pg, '/api/board/link/status', { table: tid })).j || {};
    const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) return call(pg, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true });
    await pg.waitForTimeout(100); } return { s: 0 }; };
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready') && !!document.querySelector('#bhobtn'), null, { timeout: 20000 });

  // ── The boards: the DM, Corwin, and the tablet ──
  await d.goto(B + '/board/' + tid); await ready(d);
  await h.goto(B + '/board/' + tid); await ready(h);
  // #788: a player's board opens with one read of the handout list (the first connect used to read it again)
  { const seen = []; const log = r => { if (/board_handouts\/records\?/.test(r.url())) seen.push(1); };
    await h.goto('about:blank'); h.on('request', log);
    const live = h.waitForResponse(r => /\/api\/realtime$/.test(r.url()) && r.request().method() === 'POST', { timeout: 15000 });   // subscribed: connected
    await h.goto(B + '/board/' + tid); await ready(h); await live;
    await h.waitForTimeout(600); h.off('request', log);   // live, then past the 120 ms re-read a first connect used to start
    ok('a player\'s board open reads the handout list once', seen.length === 1, seen.length); }
  const link = await call(d, '/api/board/link', { table: tid });
  const tctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
  const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); tab.errs = []; watch(tab, tab.errs);
  await tab.goto(B + '/tablet#' + link.j.code); await allowScreen(d, tid); await tab.waitForURL(new RegExp('/board/' + tid + '$')); await ready(tab);
  ok('every board has the 📜 Handouts button, the tablet\'s too', await watch.toolShown(d, '#bhobtn') && await watch.toolShown(h, '#bhobtn') && await watch.toolShown(tab, '#bhobtn'));
  // Pip's sheet listens to the table's handouts (§23c)
  ok('Pip\'s sheet listens to the table\'s handouts', await watch.until(a, id => HO.table === id, tid), await a.evaluate(() => HO.table));

  // ── The DM shows a note ──
  await watch.tool(d, '#bhobtn'); await d.waitForSelector('#bhopanel:not([hidden]) #bhonote');
  ok('the DM\'s panel offers a note, an upload and the art library', await d.isVisible('[data-ho="note"]') && await d.isVisible('[data-ho="pick"]') && await d.isVisible('[data-ho="lib"]'));
  await d.fill('#bhotitle', 'The innkeeper’s letter'); await d.fill('#bhonote', 'Meet me at the old mill at midnight.\nCome alone.');
  const seen = (p, sel, txt) => p.waitForFunction(([sel, txt]) => { const v = document.querySelector(sel); return !!(v && !v.hidden && v.textContent.includes(txt)); }, [sel, txt], { timeout: 5000 }).then(() => Date.now(), () => 0);
  const t0 = Date.now();
  await d.click('[data-ho="note"]');
  const [ta_, th_, tt_] = await Promise.all([seen(a, '.homodal', 'old mill'), seen(h, '#bhoview', 'old mill'), seen(tab, '#bhoview', 'old mill')]);
  const ms = [ta_, th_, tt_].map(x => x ? x - t0 : null);
  ok('the note opens on Pip\'s sheet, Corwin\'s board and the tablet within 1 s each', ms.every(x => x !== null && x < 1000), { pip: ms[0], corwin: ms[1], tablet: ms[2] });
  ok('…with its line break kept (one paragraph, two lines)', /mill at midnight\.\nCome alone/.test(await a.evaluate(() => document.querySelector('.homodal .hotext').innerText)));
  ok('the DM\'s own board doesn\'t pop it open: a toast says it\'s shown, the panel stays', await watch.until(d, () => /Shown to the table/.test(document.querySelector('#btoasts').textContent))
    && await d.isHidden('#bhoview') && await d.isVisible('#bhopanel'));
  await a.screenshot({ path: watch.shot('ho-sheet-note-390.png') });
  await h.screenshot({ path: watch.shot('ho-board-note-1280.png') });
  await h.keyboard.press('Escape'); ok('Escape closes Corwin\'s copy', await watch.until(h, () => document.querySelector('#bhoview').hidden));

  // ── Reopening it ──
  const tabStays = async (p, sel) => { const n = await p.$$eval(sel + ' button, ' + sel + ' input, ' + sel + ' select, ' + sel + ' textarea, ' + sel + ' a[href]', l => l.length) + 2;   // round once, and past the ends
    for (const back of [false, true]) for (let i = 0; i < n; i++) { await p.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    if (!await p.evaluate(s => { const w = document.querySelector(s); return !!w && w.contains(document.activeElement); }, sel)) return false; } return true; };   // #525
  ok('#525: Tab and Shift+Tab stay inside the handout on Pip\'s sheet', await tabStays(a, '.homodal'));
  await a.click('.homodal [data-ho="close"]'); ok('Pip closes it', await watch.until(a, () => !document.querySelector('.homodal')));
  await a.evaluate(() => toggleMenu()); await a.waitForSelector('#menubox [data-ho="list"]');
  ok('☰ shows 📜 Handouts (1)', /Handouts \(1\)/.test(await a.textContent('#menubox [data-ho="list"]')));
  await a.click('#menubox [data-ho="list"]'); await a.waitForSelector('.homodal .hoopen');
  ok('…which lists the letter', /innkeeper/.test(await a.textContent('.homodal .holist')));
  await a.click('.homodal .hoopen'); ok('…and opens it again', await watch.until(a, () => /old mill/.test((document.querySelector('.homodal') || {}).textContent || '')));
  await a.click('.homodal [data-ho="close"]');
  await watch.tool(h, '#bhobtn'); await h.waitForSelector('#bhopanel:not([hidden]) [data-ho="open"]');
  ok('Corwin\'s board panel lists it, with no Show again or Remove for a player', (await h.$$('#bhopanel [data-ho="open"]')).length === 1 && !(await h.$('#bhopanel [data-ho="show"], #bhopanel [data-ho="ask"], #bhonote')));
  await h.click('#bhopanel [data-ho="open"]'); ok('…and reopens it', await watch.until(h, () => !document.querySelector('#bhoview').hidden && /old mill/.test(document.querySelector('#bhoview').textContent)));
  await h.click('#bhoview [data-ho="shut"]');
  await tab.click('#bhoview [data-ho="shut"]');

  // ── A picture with a long title ──
  const LONG = 'Benachrichtigungseinstellungen-der-verlorenen-Karte-von-Saltreach';
  await d.fill('#bhotitle', LONG);
  const pic = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
    x.fillStyle = '#e8d9b0'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#7a3b1e'; x.font = '64px serif'; x.fillText('A map of the mill', 120, 300); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  {   // over 10 MB and not a picture this device can open (#538 job 4: one it can open is shrunk): refused before sending, with "too big" (not the vague "didn't go through"; #457, break-it B finding 4)
    let sent = 0; const count = r => { if (/\/api\/board\/handout-pic\//.test(r.url())) sent++; }; d.on('request', count);
    await d.setInputFiles('#bhofile', { name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(11 * 1024 * 1024, 1) });
    const said = await watch.until(d, () => /couldn’t open that picture/.test(document.body.textContent)); d.off('request', count);
    ok('an 11 MB file this device can’t open as a picture: said so, and not sent', said && !sent, { said, sent });
  }
  const t1 = Date.now();
  await d.setInputFiles('#bhofile', { name: 'mill.png', mimeType: 'image/png', buffer: pic });
  const picOn = p => p.waitForFunction(() => { const i = document.querySelector('#bhoview img, .homodal img'); return !!(i && i.complete && i.naturalWidth > 0); }, null, { timeout: 10000 }).then(() => Date.now() - t1, () => null);
  const [pa, pt] = await Promise.all([picOn(a), picOn(tab)]);
  ok('the DM uploads a picture: it opens with the picture loaded on Pip\'s sheet and the tablet', pa !== null && pt !== null, { pip: pa, tablet: pt });
  const fit = await tab.evaluate(() => { const box = document.querySelector('#bhoview .bhobox').getBoundingClientRect(), ti = document.querySelector('#bhovt').getBoundingClientRect();
    return { inside: ti.right <= box.right + 0.5 && ti.left >= box.left - 0.5, onScreen: box.right <= innerWidth && box.bottom <= innerHeight }; });
  ok('…the long title wraps inside the window, which stays on screen', fit.inside && fit.onScreen, fit);
  ok('…the tablet got the big copy, the phone the small one', await tab.evaluate(() => document.querySelector('#bhoview img').naturalWidth) === 900 && await a.evaluate(() => document.querySelector('.homodal img').naturalWidth) === 900);
  await tab.screenshot({ path: watch.shot('ho-tablet-picture-1024.png') });
  await a.screenshot({ path: watch.shot('ho-sheet-picture-390.png') });
  await a.click('.homodal [data-ho="close"]'); await tab.click('#bhoview [data-ho="shut"]');
  await d.waitForSelector('#bhopanel [data-ho="show"]');
  await d.screenshot({ path: watch.shot('ho-board-dm-panel-1280.png') });

  // ── An art-library picture (approved in a live pack: made here by an admin, as arttest.py) ──
  {
    const SU0 = await watch.su(B), J = { 'content-type': 'application/json' };
    const st0 = await (await fetch(B + '/api/collections/staff/records', { method: 'POST', headers: Object.assign({ Authorization: SU0 }, J),
      body: JSON.stringify({ email: 'hoeart' + t + '@example.test', password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234', role: 'admin', name: 'hoeart', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }) })).json();
    const TA = (await (await fetch(B + '/api/collections/staff/impersonate/' + st0.id, { method: 'POST', headers: Object.assign({ Authorization: SU0 }, J), body: JSON.stringify({ duration: 3600 }) })).json()).token;
    const slug = 'e2e' + t.toString(36);
    const pk = (await (await fetch(B + '/api/admin/art/packs', { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ name: 'E2E pack', slug }) })).json()).item;
    const art = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
      x.fillStyle = '#3a7a2a'; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.fill(); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    const fd = new FormData(); fd.append('pack', pk.id); fd.append('monster', 'goblin'); fd.append('file', new Blob([art], { type: 'image/png' }), 'g.png');
    const cand = await (await fetch(B + '/api/admin/art/candidate', { method: 'POST', headers: { Authorization: TA }, body: fd })).json();
    await fetch(B + '/api/admin/art/variant/' + pk.id + '/goblin/approve', { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ name: cand.name }) });
    await fetch(B + '/api/admin/art/packs/' + pk.id, { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ status: 'live' }) });
    await d.fill('#bhotitle', 'What you see in the reeds');
    await d.click('#bhopanel [data-ho="lib"]');
    const thumb = await watch.until(d, sl => { const i = document.querySelector('#bhopanel img[data-art="' + sl + '/goblin"]'); return !!(i && i.complete && i.naturalWidth > 0); }, slug, 10000);
    ok('the DM\'s art library shows the approved picture (the page\'s CSP lets it through)', thumb);
    const t2 = Date.now();
    await d.click('#bhopanel [data-ho="art"][data-pack="' + slug + '"]');
    const [aa, at] = await Promise.all([picOn(a), picOn(tab)]);
    ok('the DM shows it: it opens with the picture on Pip\'s sheet and the tablet', aa !== null && at !== null && /reeds/.test(await a.textContent('.homodal')), { pip: aa, tablet: at, ms: Date.now() - t2 });
    await a.click('.homodal [data-ho="close"]'); await tab.click('#bhoview [data-ho="shut"]');
    // #695: a picture's line (an NPC's public line; no route sets one yet, so the superuser writes it), shown again:
    // both viewers show it under the picture, as text (R4: the tag stays letters, nothing runs)
    const L = '<img src=x onerror="window.__hox=1">The goblin grins.';
    const artH = ((await (await fetch(B + '/api/collections/board_handouts/records?filter=' + encodeURIComponent("table='" + tid + "' && kind='art'"), { headers: { Authorization: SU0 } })).json()).items || [])[0] || {};
    await fetch(B + '/api/collections/board_handouts/records/' + artH.id, { method: 'PATCH', headers: Object.assign({ Authorization: SU0 }, J), body: JSON.stringify({ note: L }) });
    await d.click('#bhopanel [data-ho="show"][data-id="' + artH.id + '"]');
    const line = (p, sel) => watch.until(p, ([sel, L]) => { const e = document.querySelector(sel); return !!e && e.textContent === L && !e.querySelector('img') && !window.__hox; }, [sel, L], 5000);
    ok('#695: the art\'s line shows under the picture as text on Pip\'s sheet and the tablet\'s board', await line(a, '.homodal .hopic + .holine') && await line(tab, '#bhoview .bhopic + .bholine'),
      await Promise.all([a.evaluate(() => (document.querySelector('.homodal') || {}).innerHTML), tab.evaluate(() => (document.querySelector('#bhoview') || {}).innerHTML)]));
    await picOn(a); await a.waitForFunction(() => document.querySelector('.homodal').getAnimations({ subtree: true }).every(x => x.playState !== 'running'));   // (the window's fade in: a screenshot moment)
    await a.screenshot({ path: watch.shot('ho-sheet-line-390.png') });
    await a.emulateMedia({ colorScheme: 'dark' }); await a.screenshot({ path: watch.shot('ho-sheet-line-390-dark.png') }); await a.emulateMedia({ colorScheme: 'light' });
    await a.click('.homodal [data-ho="close"]'); await tab.click('#bhoview [data-ho="shut"]');
    await fetch(B + '/api/collections/staff/records/' + st0.id, { method: 'DELETE', headers: { Authorization: SU0 } });   // admintest counts the staff list
  }

  // ── Show again ──
  const note = await d.evaluate(() => [...document.querySelectorAll('#bhopanel .bhorow')].map(r => ({ n: r.textContent, id: (r.querySelector('[data-ho="show"]') || {}).dataset.id })).find(x => /innkeeper/.test(x.n)).id);
  await d.click('#bhopanel [data-ho="show"][data-id="' + note + '"]');
  ok('Show again opens the note again on Pip\'s sheet and the tablet', (await seen(a, '.homodal', 'old mill')) > 0 && (await seen(tab, '#bhoview', 'old mill')) > 0);
  // Pip keeps it open while the DM removes it: it closes
  await d.click('#bhopanel [data-ho="ask"][data-id="' + note + '"]'); await d.click('#bhopanel [data-ho="remove"][data-id="' + note + '"]');
  ok('the DM removes the note: Pip\'s open copy closes', await watch.until(a, () => !document.querySelector('.homodal')));
  ok('…it\'s gone from Corwin\'s panel', await watch.until(h, () => !/innkeeper/.test(document.querySelector('#bhopanel').textContent)));
  await watch.tool(tab, '#bhobtn'); ok('…the tablet lists the picture and the art, not the note', await watch.until(tab, () => document.querySelectorAll('#bhopanel [data-ho="open"]').length === 2 && !/innkeeper/.test(document.querySelector('#bhopanel').textContent)));
  await a.evaluate(() => toggleMenu()); await a.waitForSelector('#menubox [data-ho="list"]');
  ok('…and Pip\'s ☰ says Handouts (2)', /Handouts \(2\)/.test(await a.textContent('#menubox [data-ho="list"]')));
  await a.evaluate(() => toggleMenu());

  // a note shown while Pip's sheet is offline reaches it once it's back (#777: the sheet reads again on every reconnect)
  await a.evaluate(() => window.SHEET.pb.realtime.disconnect());
  await d.fill('#bhotitle', 'While you were away'); await d.fill('#bhonote', 'The mill burned.'); await d.click('[data-ho="note"]');
  ok('(set-up) Corwin gets it live while Pip\'s sheet is offline and hasn\'t', !!(await seen(h, '#bhoview', 'mill burned')) && await a.evaluate(() => !HO.items.some(x => /While you were away/.test(x.title || ''))));
  await h.keyboard.press('Escape'); await a.evaluate(() => window.SHEET.pb.realtime.connect());
  ok('…back online, Pip\'s sheet has it (read again on the reconnect)', await watch.until(a, () => HO.items.some(x => /While you were away/.test(x.title || '')), null, 15000));

  // ── Pip's board on the phone: the panel and the viewer ──
  await a.goto(B + '/board/' + tid); await ready(a);
  await watch.tool(a, '#bhobtn'); await a.waitForSelector('#bhopanel:not([hidden]) [data-ho="open"]');
  await a.screenshot({ path: watch.shot('ho-board-panel-390.png') });
  await a.click('#bhopanel [data-ho="open"]'); await picOn(a);
  await a.screenshot({ path: watch.shot('ho-board-viewer-390.png') });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.screenshot({ path: watch.shot('ho-board-viewer-390-dark.png') }); await a.emulateMedia({ colorScheme: 'light' });

  // ── The DM journal ──
  await d.goto(B + '/dm.html#party'); await d.waitForSelector('#dmjournal #dmjnew');   // (#357: the journal is in the Party tab)
  ok('the DM screen has the 📓 DM journal card', /DM journal/.test(await d.textContent('#dmjournal h2')));
  await d.fill('#dmjnew', SECRET + ': the innkeeper leads the cult.'); await d.click('#dmjadd');
  ok('Inscribe adds the entry', await watch.until(d, s => [...document.querySelectorAll('#dmjournal .dmjbody')].some(x => x.textContent.includes(s)), SECRET));
  await d.fill('#dmjnew', 'Session 5: the old mill.'); await d.click('#dmjadd');
  await watch.until(d, () => document.querySelectorAll('#dmjournal .dmjrow').length === 2);
  ok('…the newest first', /Session 5/.test(await d.textContent('#dmjournal .dmjrow:first-child')));
  await d.click('#dmjournal .dmjrow:nth-child(2) [data-jpin]');
  ok('Pin puts the secret first, marked', await watch.until(d, s => { const r = document.querySelector('#dmjournal .dmjrow'); return r.classList.contains('pinned') && r.textContent.includes(s); }, SECRET));
  await d.click('#dmjournal .dmjrow:nth-child(2) [data-jedit]'); await d.fill('#dmjedit', 'Session 5: the old mill, and the ferry.'); await d.click('#dmjournal [data-jsave]');
  ok('Edit saves the change', await watch.until(d, () => /the ferry/.test(document.querySelector('#dmjournal').textContent)));
  await d.click('#dmjournal .dmjrow:nth-child(2) [data-jask]'); await d.click('#dmjdelyes');
  ok('Delete (asked first) removes it', await watch.until(d, () => document.querySelectorAll('#dmjournal .dmjrow').length === 1));
  await d.evaluate(() => document.querySelector('#dmjournal').scrollIntoView());
  await d.locator('#dmjournal').screenshot({ path: watch.shot('ho-dm-journal-1280.png') });
  await d.setViewportSize({ width: 390, height: 844 }); await d.evaluate(() => document.querySelector('#dmjournal').scrollIntoView());
  await d.locator('#dmjournal').screenshot({ path: watch.shot('ho-dm-journal-390.png') });
  // the players: a reload of their pages, then a direct call; nothing they get carries the journal's text
  await h.reload(); await ready(h); await watch.tool(h, '#bhobtn'); await h.waitForSelector('#bhopanel:not([hidden]) [data-ho="open"]');
  const own = await call(h, '/api/journal', { table: tid, op: 'list' });
  ok('a player\'s own call to the journal gets 404', own.s === 404, own);
  const rec = await call(a, '/api/collections/dm_journal/records');
  ok('…and the records API gives them none', rec.s === 403 || rec.s === 404 || !(rec.j && rec.j.items && rec.j.items.length), rec);
  ok('no answer to Pip\'s or Corwin\'s pages carried the journal\'s text, and their pages never showed it', !leaks.length
    && !(await a.evaluate(s => document.body.innerText.includes(s), SECRET)) && !(await h.evaluate(s => document.body.innerText.includes(s), SECRET)), leaks);

  // ── The party log on a campaign table: the DM pins and corrects, Pip's sheet shows both ──
  // A superuser stands in for the D&D Beyond proofs (as dmreadtest.py): Pip verified in Saltreach Crossing, the DM made
  // the DM of its table for this test (put back at the end).
  const SU = await watch.su(B), su = async (m, path, body) => (await fetch(B + path, { method: m, headers: { 'content-type': 'application/json', Authorization: SU }, body: body ? JSON.stringify(body) : undefined })).json();
  const pipRec = await su('PATCH', '/api/collections/characters/records/' + a.cid, { verified: true });
  const camp = pipRec.campaign, dmId = await d.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id);
  const found = await su('GET', '/api/collections/tables/records?filter=' + encodeURIComponent("kind='campaign' && campaign='" + camp + "'"));
  const CT = (found.items || [])[0] || await su('POST', '/api/collections/tables/records', { kind: 'campaign', campaign: camp, name: 'Saltreach Crossing' });
  const oldDm = CT.dm || ''; await su('PATCH', '/api/collections/tables/records/' + CT.id, { dm: dmId });
  const posted = await call(a, '/api/collections/notes/records', { character: a.cid, author: await a.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id), scope: 'party', campaign: camp, text: 'We met a goblim at the mill.', at: Date.now() });
  ok('Pip posts to the party log', posted.s === 200, posted);
  await d.evaluate(id => localStorage.setItem('dm-table', id), CT.id); await d.setViewportSize({ width: 1280, height: 800 }); await d.reload();
  ok('the DM screen shows the campaign\'s party log under the journal', await watch.until(d, () => /goblim/.test((document.querySelector('#dmjournal') || {}).textContent || ''), null, 15000));
  // this test's own entry (other tests' entries may share the campaign's log)
  const mineRow = () => d.locator('#dmjournal .dmjrow', { hasText: 'goblim at the mill' });
  const pid = await mineRow().locator('[data-ppin]').getAttribute('data-ppin');
  await mineRow().locator('[data-ppin]').click(); await watch.until(d, id => { const b = document.querySelector('#dmjournal [data-ppin="' + id + '"]'); return b && b.getAttribute('aria-pressed') === 'true'; }, pid);
  await d.click('#dmjournal [data-pedit="' + pid + '"]'); await d.fill('#dmpedit', 'We met a goblin at the mill.'); await d.click('#dmjournal [data-psave]');
  ok('the DM pins and corrects it', await watch.until(d, () => /goblin at the mill\.(?![\s\S]*goblim)/.test(document.querySelector('#dmjournal').textContent) && /edited by you/.test(document.querySelector('#dmjournal').textContent)));
  await d.locator('#dmjournal').screenshot({ path: watch.shot('ho-dm-partylog-1280.png') });
  await a.goto(a.sheet); await a.waitForSelector('#vitals'); await a.evaluate(() => { goTab('notes'); setNoteScope('party'); }); await watch.notesShown(a, 'party');
  ok('Pip\'s party log shows the correction, pinned by the DM and marked as edited', await watch.until(a, () => { const n = [...document.querySelectorAll('#notelist .nt')].find(x => /goblin at the mill/.test(x.textContent)); return !!n && !!n.querySelector('.npin') && !!n.querySelector('.ndmedit'); }, null, 10000));
  await a.locator('#notelist .nt', { hasText: 'goblin at the mill' }).first().screenshot({ path: watch.shot('ho-sheet-partylog-390.png') });
  await su('PATCH', '/api/collections/tables/records/' + CT.id, { dm: oldDm });

  const errs = [...a.errs, ...h.errs, ...d.errs, ...tab.errs];
  ok('no page errors', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
