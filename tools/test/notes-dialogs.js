// Notes and dialogs (#314, Gemini review J4): the five findings, each with a check that fails on the code before it.
// 1. Notes kept on this device (no db yet) move up once a db is there: a failed save is never marked "moved" early,
//    the failed ones are tried again on the next snapshot and the ones that made it are not sent twice.
// 2. Bringing a tracker over from claude.ai (moveIn) says how many notes couldn't be saved instead of "brought N".
// 3. A read-only shared sheet (VIEW) shows no Edit, Delete or done-tick buttons on notes.
// 4. The confirm dialog keeps Tab and Shift+Tab inside itself, and brings focus back in when it left.
// 5. A card tooltip's text is read without running anything in it (DOMParser, not a detached innerHTML).
// Run: node tools/test/notes-dialogs.js (after the build). No server needed.
const path = require('path');
const { check, withBrowser, openSheet, offlineExternal, DIST } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'henry.html', 390, 'dark');

  // ── 1. moveLocalNotes ──
  const mv = await p.evaluate(async () => {
    const tick = () => new Promise(r => setTimeout(r, 30));
    const saved = []; let failText = 'two';
    const db = { collection: () => ({ doc: () => ({ set: n => new Promise((ok, no) => setTimeout(() => {
      if (n.text === failText) no(Object.assign(new Error('refused'), { status: 400 })); else { saved.push(n.text); ok(); } }, 5)) }) }) };
    ls.set(NKEY, [{ text: 'one', kind: 'story', at: 1 }, { text: 'two', kind: 'story', at: 2 }, { text: 'three', kind: 'todo', at: 3 }]);
    try { localStorage.removeItem(NKEY + '-moved'); } catch (_) {}
    const r1 = moveLocalNotes(db); moveLocalNotes(db);   // twice at once (two snapshots in a row): one move only
    await r1; await tick(); await tick();
    const afterFail = { moved: !!ls.get(NKEY + '-moved'), left: (ls.get(NKEY) || []).map(n => n.text), saved: saved.slice() };
    failText = null;
    await moveLocalNotes(db); await tick(); await tick();
    const afterRetry = { moved: !!ls.get(NKEY + '-moved'), saved: saved.slice() };
    return { afterFail, afterRetry };
  });
  check('a failed note save is not marked moved', !mv.afterFail.moved, mv);
  check('the note that failed stays on this device, the saved ones go', mv.afterFail.left.join() === 'two', mv);
  check('two snapshots at once send each note once', mv.afterFail.saved.slice().sort().join() === 'one,three', mv);
  check('the retry moves the rest and marks it moved', mv.afterRetry.moved && mv.afterRetry.saved.slice().sort().join() === 'one,three,two', mv);

  // ── 2. moveIn ──
  const mi = await p.evaluate(async () => {
    const msgs = [], was = { setMsg, confirmBox, DB };
    const code = MOVE_TAG + JSON.stringify({ ddb: DATA.id, name: DATA.name, syncedAt: DATA.syncedAt, at: Date.now(), state: S,
      notes: [{ text: 'a', kind: 'story', at: 11 }, { text: 'b', kind: 'story', at: 12 }, { text: 'c', kind: 'story', at: 13 }] });
    setMsg = h => msgs.push(String(h || ''));
    confirmBox = async (t, b, o, d, read) => { if (read) read({ querySelector: () => ({ value: code }) }); return true; };
    DB = { doc: () => ({ set: async () => {} }),
      collection: () => ({ doc: () => ({ set: async n => { if (n.text === 'b') throw Object.assign(new Error('refused'), { status: 400 }); } }) }) };
    try { await moveIn(); } finally { setMsg = was.setMsg; confirmBox = was.confirmBox; DB = was.DB; }
    return msgs.pop() || '';
  });
  check('bringing over: one note refused says so', /1/.test(mi) && /couldn/i.test(mi) && !/3 notes/.test(mi), mi);

  // ── 4. the confirm dialog's focus trap ──
  const trap = [];
  await p.evaluate(() => { window.__cb = confirmBox('Trap test', '<p>Body</p>', 'OK'); });
  await p.waitForSelector('.modal.confirm');
  const inside = () => p.evaluate(() => { const w = document.querySelector('.modal.confirm'); return !!w && w.contains(document.activeElement); });
  for (let i = 0; i < 4; i++) { await p.keyboard.press('Tab'); trap.push(await inside()); }
  for (let i = 0; i < 4; i++) { await p.keyboard.press('Shift+Tab'); trap.push(await inside()); }
  await p.evaluate(() => { const b = document.querySelector('#dock button, .tabs button, button:not(.modal button)'); if (b) b.focus(); });
  await p.keyboard.press('Tab'); trap.push(await inside());
  check('Tab and Shift+Tab stay inside the confirm dialog, and bring focus back in', trap.every(Boolean), trap);
  await p.keyboard.press('Escape');
  check('Escape still closes it (false)', await p.evaluate(() => window.__cb) === false && !(await p.$('.modal.confirm')));

  // ── 5. cardTip ──
  const tip = await p.evaluate(async () => {
    window.__ran = 0;
    cardTip('t1', 'Test', 'x<img src="missing-' + Date.now() + '.png" onerror="window.__ran=1">');
    cardTip('t2', 'Test', 'Roll <b>twice</b><br>keep the higher');
    await new Promise(r => setTimeout(r, 400));
    return { ran: window.__ran, text: CARD_G.get('t2')[1] };
  });
  check('a tooltip body runs nothing while its text is read', tip.ran === 0, tip);
  check('the tooltip text keeps bold and line breaks', tip.text === 'Roll **twice**\nkeep the higher', tip);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── 3. a shared read-only sheet ──
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
  await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
  const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message)); v.setDefaultTimeout(8000);
  await v.goto('file://' + path.join(DIST, 'henry.html')); await v.waitForFunction(() => typeof paintNotes === 'function' && typeof showTab === 'function' && document.readyState === 'complete');
  const btns = await v.evaluate(() => { NOTES = [{ id: 'a', text: 'story', kind: 'story', at: 1 }, { id: 'b', text: 'todo', kind: 'todo', done: false, at: 2 }];
    notesReady = true; showTab('notes'); paintNotes();
    return { notes: document.querySelectorAll('#notelist article').length,
      tick: document.querySelectorAll('#notelist .check:disabled').length,
      edit: document.querySelectorAll('#notelist [data-act="noteedit"], #notelist [data-act="notedel"], #notelist [data-act="notesave"], #notelist [data-act="notedone"]').length }; });
  check('a shared sheet shows its notes', btns.notes === 2, btns);
  check('a shared sheet shows no Edit, Delete, Done or tick buttons on notes', btns.edit === 0, btns);
  check('its to-do still shows a (disabled) tick box', btns.tick === 1, btns);
  check('no page errors (shared sheet)', !v.errs.length, v.errs); await ctx.close();
});
