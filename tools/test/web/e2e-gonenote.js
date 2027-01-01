// A note deleted on another device while it is open in the editor here (#1333): the typed words used to go without a word.
// Now Save keeps the editor open, says that the note is gone, and its button makes a new note of the words, in the log they
// came from. Also: a refused edit whose editor can't open (another note or the other log is open) waits and comes back,
// and private words never stand in the party log.
// "Another device" is a second sign-in of the same player that deletes over the API, as the sheet does.
// Run: node tools/test/web/e2e-gonenote.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check, exits non-zero on a failure.
// SHOTS=1 also takes the editor's pictures (light and dark, 320 to 1280 px).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch, su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errs = []; watch(p, p.errs);
  await watch.signUp(p, B, 'gonenote' + Date.now() + '@example.test');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  const { cid, tok } = await p.evaluate(() => ({ cid: window.SHEET.character.id, tok: window.SHEET.pb.authStore.token }));
  const api = (path, method = 'GET', auth = tok, body) => fetch(B + '/api/collections/' + path, { method, headers: { Authorization: auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  await api('characters/records/' + cid, 'PATCH', su, { verified: true });   // (the superuser stands in for the D&D Beyond code check: the party log)
  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => showTab('notes')); await watch.notesShown(p, 'own');
  const stored = async scope => ((await (await api('notes/records?perPage=200&filter=' + encodeURIComponent('character="' + cid + '" && scope="' + scope + '"'))).json()).items || []);
  const has = async (scope, text) => (await stored(scope)).filter(n => n.text === text);
  const add = async text => { await p.fill('#note-text', text); await p.click('[data-act="addnote"]'); await watch.noteStored(p); return p.evaluate(t => NOTES.find(n => n.text === t).id, text); };
  const edit = async (id, text) => { await p.click('[data-act="noteedit"][data-id="' + id + '"]'); await p.fill('#note-edit', text); };
  const gone = id => api('notes/records/' + id, 'DELETE');
  const heard = id => watch.until(p, x => !NOTES.some(n => n.id === x), id);   // the live list knows
  const ed = () => p.evaluate(() => { const t = document.querySelector('#note-edit'), m = document.querySelector('#notelist .editmsg'), s = document.querySelector('[data-act="notesave"]');
    return { text: t && t.value, msg: m ? m.textContent : '', btn: s ? s.textContent.trim() : '' }; });
  const says = () => watch.until(p, () => /deleted meanwhile/.test((document.querySelector('#notelist .editmsg') || {}).textContent || ''));
  const save = () => p.click('[data-act="notesave"]');
  const later = () => watch.until(p, () => Date.now() - editAt >= 500);   // past the double tap's guard
  const scope = async k => { await p.click('[data-act="notescope"][data-k="' + k + '"]'); await watch.notesShown(p, k); };
  // holds the next note writes until go() is called
  const hold = async () => { let go; const wait = new Promise(r => { go = r; }); const re = /\/api\/collections\/notes\/records\//;
    await p.route(re, async r => { if (r.request().method() === 'PATCH') await wait; await r.continue(); }); return async () => { go(); await p.waitForFunction(() => !pendingIds.size); await p.unroute(re); }; };

  // A. the live list has heard of it, in an otherwise empty log; the filter and a redraw of the sheet keep the words
  let id = await add('The ferry leaves at dawn'); await edit(id, 'The ferry leaves at dusk'); await gone(id); await heard(id);
  await p.evaluate(() => addedChanged());
  ok('the sheet drawn again: the editor of the deleted note is still there, with the typed words', (await ed()).text === 'The ferry leaves at dusk', await ed());
  await save(); await says(); let e = await ed();
  ok('Save on a deleted note: the editor stays, with the words, and says so', e.text === 'The ferry leaves at dusk' && /deleted meanwhile/.test(e.msg) && /as new/.test(e.btn), e);
  ok('…without a tick box or Edit and Delete on it', await p.evaluate(() => !document.querySelector('#notelist .check, #notelist .nact')));
  if (process.env.SHOTS) await p.click('button:has-text("Later")', { timeout: 2000 }).catch(() => {});   // (the sharing card)
  if (process.env.SHOTS) for (const scheme of ['light', 'dark']) { await p.emulateMedia({ colorScheme: scheme });
    for (const [w, h] of [[320, 900], [390, 844], [412, 915], [1280, 900]]) { await p.setViewportSize({ width: w, height: h }); await p.evaluate(() => document.querySelector('#note-edit').scrollIntoView({ block: 'center' })); await watch.still(p);
      await p.screenshot({ path: watch.shot('gonenote-' + scheme + '-' + w + '.png') }); } await p.setViewportSize({ width: 390, height: 844 }); }
  ok('…its boxes and buttons fit at 320 px, each button 44 px high, on one line', await (async () => { await p.setViewportSize({ width: 320, height: 640 }); const r = await p.evaluate(() => [...document.querySelectorAll('#notelist .mode > *, #notelist .mode button')].every(x => { const q = x.getBoundingClientRect(), c = document.querySelector('#notelist').getBoundingClientRect(); return q.left >= c.left - 1 && q.right <= c.right + 1 && !(x.matches(".btn") && (x.offsetHeight < 44 || x.offsetHeight > 50)); })); await p.setViewportSize({ width: 390, height: 844 }); return r; })());
  await p.fill('#note-edit', 'The ferry leaves at midnight'); await p.click('[data-act="notefilter"][data-f="todo"]');
  ok('…another filter: still there, with what was typed since', (await ed()).text === 'The ferry leaves at midnight', await ed());
  await p.click('[data-act="notefilter"][data-f="all"]'); await later(); await save(); await watch.noteStored(p);
  ok('…its button makes one new note of the words', (await has('own', 'The ferry leaves at midnight')).length === 1 && !(await ed()).text, await ed());

  // B. the live list hasn't heard yet; a to-do keeps its kind, session and title; a double tap makes nothing
  await p.click('[data-act="notekind"][data-k="todo"]'); await p.fill('#sesstitle', 'The Harbour');
  id = await add('Buy rope'); await p.click('[data-act="notekind"][data-k="story"]'); await edit(id, 'Buy 50 feet of rope'); await p.fill('#note-sess', '7');
  await gone(id); await p.evaluate(x => { if (!NOTES.some(n => n.id === x)) NOTES = NOTES.concat(editNote); }, id);   // (as if the ping hadn't come)
  await save(); await says();
  await p.evaluate(() => { editAt = Date.now(); document.querySelector('[data-act="notesave"]').click(); });   // the second half of a double tap
  await p.waitForFunction(() => !pendingIds.size);
  ok('a double tap on Save never presses the new button', !(await has('own', 'Buy 50 feet of rope')).length && (await ed()).text === 'Buy 50 feet of rope', await ed());
  await later(); await save(); await watch.noteStored(p); let n = await has('own', 'Buy 50 feet of rope');
  ok('the new note keeps its kind, session and title', n.length === 1 && n[0].kind === 'todo' && n[0].session === 7 && n[0].stitle === 'The Harbour', n);

  // C. the new note is refused: the words stay
  id = await add('The bell rings'); await edit(id, 'The bell rings twice'); await gone(id); await save(); await says(); await later();
  const post = /\/api\/collections\/notes\/records(\?|$)/;
  await p.route(post, r => r.request().method() === 'POST' ? r.fulfill({ status: 400, json: { status: 400, message: 'no', data: {} } }) : r.continue());
  await save(); await watch.until(p, () => /Couldn.t save/.test((document.querySelector('#notelist .editmsg') || {}).textContent || '')); e = await ed();
  ok('the new note refused: the editor comes back with the words and says so', e.text === 'The bell rings twice' && /Couldn.t save/.test(e.msg) && /as new/.test(e.btn), e);
  await p.unroute(post); await later(); await save(); await watch.noteStored(p);
  ok('…and the next press saves it', (await has('own', 'The bell rings twice')).length === 1);

  // (a long log, the note far down: the editor stays where it was)
  { const all = await p.evaluate(() => NOTES.length); id = await add('The oldest note of all'); await api('notes/records/' + id, 'PATCH', su, { at: 1000 });
    await p.evaluate(x => { NOTES = NOTES.map(n => n.id === x ? Object.assign({}, n, { at: 1000 }) : n).concat(Array.from({ length: 40 }, (_, i) => ({ id: 'fill' + i, text: 'Filler ' + i, kind: 'story', done: false, at: 2000 + i, session: 1 }))); paintNotes(); }, id);
    await edit(id, 'The oldest note, with more words'); await gone(id); await save(); await says();
    const y = await p.evaluate(() => { const r = document.querySelector('#note-edit').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; });
    ok('a deleted note far down a long log: its editor is still on the screen', y[1] > 0 && y[0] < y[2], [y, all]); await p.click('[data-act="notecancel"]'); await watch.until(p, () => !NOTES.some(n => /^fill/.test(n.id))); }

  // D. another note is opened while the save is on its way: its own words stay, and the refused edit opens after it
  id = await add('The toll is 2 cp'); const other = await add('The guard is called Bren');
  await edit(id, 'The toll is 3 cp'); await gone(id); await heard(id); let go = await hold();
  await save(); await edit(other, 'The guard is called Brenna'); await go();
  ok('the answer comes while another note is open: its typed words stay', (await ed()).text === 'The guard is called Brenna', await ed());
  await p.click('[data-act="notecancel"]'); e = await ed();
  ok('…and the words of the deleted note open after it', e.text === 'The toll is 3 cp' && /deleted meanwhile/.test(e.msg), e);
  await p.click('[data-act="noteedit"][data-id="' + other + '"]'); await p.click('[data-act="notecancel"]');
  ok('…also when Edit on another note took its place', (await ed()).text === 'The toll is 3 cp', await ed());
  // Edit on a note that is gone too, still drawn because this editor is open: the words stay
  { await p.evaluate(x => { window.__keep = NOTES; NOTES = NOTES.filter(n => n.id !== x); }, other); await p.click('[data-act="noteedit"][data-id="' + other + '"]');
    ok('…and when Edit is pressed on another deleted note', (await ed()).text === 'The toll is 3 cp', await ed()); await p.evaluate(() => { NOTES = __keep; paintNotes(); }); }
  await p.click('[data-act="notecancel"]');
  ok('Cancel puts them away', !(await ed()).text && await p.evaluate(() => !lateEdits.length));

  // E. the party log opened while the save is on its way
  id = await add('Private: I do not trust Corwin'); await edit(id, 'Private: Corwin lied'); await gone(id); await heard(id); go = await hold();
  await save(); await scope('party'); await go();
  ok('private words never stand in the party log', !(await ed()).text && !/Corwin lied/.test(await p.textContent('#notelist')));
  await scope('own'); await watch.until(p, () => !!document.querySelector('#note-edit')); e = await ed();
  ok('…and wait in My notes', e.text === 'Private: Corwin lied' && /deleted meanwhile/.test(e.msg), e);
  await scope('party');
  // F. a party note goes back to the party log, once, and the private words still wait in theirs
  id = await add('Party: the baron owes us 20 gp'); await edit(id, 'Party: the baron owes us 30 gp'); await gone(id); await save(); await says(); await later();
  await save(); await watch.noteStored(p);
  ok('a party note comes back in the party log, once', (await has('party', 'Party: the baron owes us 30 gp')).length === 1 && !(await has('own', 'Party: the baron owes us 30 gp')).length);
  await scope('own'); await watch.until(p, () => !!document.querySelector('#note-edit')); await later(); await save(); await watch.noteStored(p);
  ok('the private words become a private note', (await has('own', 'Private: Corwin lied')).length === 1 && !(await has('party', 'Private: Corwin lied')).length);
  ok('no page errors', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
