// An edit of a note that waited on a phone never undoes a newer one (#1321, web/sheet-boot.js clash and settled).
// "Waited": made offline, or sent without an answer (the server stored it all the same). The laptop changes or deletes the
// note meanwhile, the phone comes back. Until #1321 the phone's old text went over the newer one, or the deleted note was
// back. Now the newer text stays and the phone's is a note of its own; no clock decides, so a phone a day off does the same.
// The laptop's changes are made on the server as its page would (the same player's login).
// Run: node tools/test/web/e2e-noteclash.js [server URL], or bash tools/verify.sh e2e-noteclash. Prints PASS/FAIL.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, rest = ms => new Promise(f => setTimeout(f, ms));
(async () => {
  const { ok } = watch, su = await watch.su(B), errs = [];
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const p = await ctx.newPage(); p.setDefaultTimeout(40000); watch(p, errs); await watch.signUp(p, B, 'noteclash' + Date.now() + '@example.test');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved); await watch.saved(p);
  const url = p.url(), cid = await p.evaluate(() => window.SHEET.character.id), tok = await p.evaluate(() => window.SHEET.pb.authStore.token), uid = await p.evaluate(() => window.SHEET.pb.authStore.record.id);
  const call = (path, method = 'GET', body, auth = tok) => fetch(B + '/api/collections/' + path, { method, headers: { Authorization: auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const all = async () => (await (await call('notes/records?perPage=200&sort=at&filter=' + encodeURIComponent(`character="${cid}"`), 'GET', undefined, su)).json()).items;
  const texts = async () => (await all()).map(n => n.text).sort();
  const laptop = { edit: (id, d) => call('notes/records/' + id, 'PATCH', d), del: id => call('notes/records/' + id, 'DELETE') };
  const toasts = []; await p.exposeFunction('__toast', t => toasts.push(t));
  await p.addInitScript(() => { addEventListener('DOMContentLoaded', () => new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('toast')) window.__toast(n.textContent); }))).observe(document.body, { childList: true })); });
  // the phone's line for note writes: 'ok', 'lost' (stored, no answer), 'dead' (never arrives)
  let line = 'ok'; await p.route(/\/api\/collections\/notes\/records/, async r => { const m = r.request().method(); if (line === 'ok' || m === 'GET' && line !== 'dead') return r.continue().catch(() => {});
    if (line === 'lost') { await r.fetch().catch(() => {}); line = 'dead'; } return r.abort('connectionfailed').catch(() => {}); });
  const open = async () => { await p.goto(url); await p.waitForSelector('#vitals'); await p.evaluate(() => showTab('notes')); };
  // a fresh log with one note "v1" on show; returns its id
  const start = async (more = {}) => { line = 'ok'; for (const n of await all()) await call('notes/records/' + n.id, 'DELETE', undefined, su);
    const n = await (await call('notes/records', 'POST', { character: cid, author: uid, scope: 'own', text: 'v1', kind: 'story', done: false, at: 1700000000000, session: 1, ...more }, su)).json();
    await open(); await watch.notesShown(p, 'own'); await p.waitForFunction(id => NOTES.length === 1 && NOTES[0].id === id, n.id); toasts.length = 0; return n.id; };
  // does Sign out count a returned text as not saved?
  const counted = () => p.evaluate(() => [...window.unsentChanges().keys].filter(k => k.startsWith('note-queue-back-')).length);
  // through the editor, as a player does
  const type = async (id, text) => { await p.click(`[data-act=noteedit][data-id="${id}"]`); await p.fill('#note-edit', text); await p.click('[data-act=notesave]'); };
  const waits = n => p.waitForFunction(([c, n]) => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length === n && !pendingIds.size, [cid, n]);
  const back = async () => { line = 'ok'; await p.goto('about:blank'); await open(); await p.waitForFunction(c => !(JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length, cid); await p.evaluate(() => new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)))); return texts(); };   // (the toasts are out before the queue is empty)
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y.slice().sort());

  let id = await start(); line = 'lost'; await type(id, 'v2 phone'); await waits(1);
  const stored = (await all())[0].text; await laptop.edit(id, { text: 'v3 laptop' });
  let t = await back(), n = (await all()).find(x => x.id === id);
  ok('an edit stored without an answer, then a newer one on the laptop: the note keeps the newer text', stored === 'v2 phone' && n && n.text === 'v3 laptop', { stored, t });
  ok('…the phone\'s text is a note of its own, once, on the same date, and the sheet says so once', same(t, ['v2 phone', 'v3 laptop']) && (await all()).every(x => x.at === 1700000000000) && toasts.filter(x => /newer text stays/.test(x)).length === 1, { t, toasts });

  id = await start(); line = 'lost'; await type(id, 'v2 phone'); await waits(1); await laptop.del(id); t = await back();
  ok('…deleted on the laptop instead: it stays deleted', same(t, []), t);
  ok('…the sheet says so, and the text is back in the box', toasts.filter(x => /deleted/.test(x)).length === 1 && await p.inputValue('#note-text') === 'v2 phone', [toasts, await p.inputValue('#note-text')]);

  await open(); const again = await p.inputValue('#note-text'); ok('…still there after a reload, and Sign out counts it', again === 'v2 phone' && await counted() === 1, again);
  await p.click('[data-act=addnote]'); await watch.noteStored(p); await open(); ok('…and gone from the box once it is added', same(await texts(), ['v2 phone']) && await p.inputValue('#note-text') === '', await texts());
  id = await start(); line = 'lost'; await type(id, 'v2'); await waits(1); await type(id, 'v3'); await waits(2); await laptop.del(id); t = await back();
  ok('two edits, the first sent without an answer, then deleted on the laptop: it stays deleted, the last text comes back once', same(t, []) && await p.inputValue('#note-text') === 'v3' && toasts.filter(x => /deleted/.test(x)).length === 1, [t, await p.inputValue('#note-text'), toasts]);
  await p.fill('#note-text', ''); await open(); ok('…emptying the box lets it go', await p.inputValue('#note-text') === '');

  id = await start(); line = 'dead'; await type(id, 'v2 phone'); await waits(1); t = await back();
  ok('an edit that never arrived goes through when nobody else touched the note', same(t, ['v2 phone']) && !toasts.length, { t, toasts });

  id = await start(); await ctx.setOffline(true); await type(id, 'v2'); await waits(1); await type(id, 'v3'); await waits(2); await ctx.setOffline(false); t = await back();
  ok('two offline edits in a row: the last one stands, no extra note', same(t, ['v3']) && !toasts.length, { t, toasts });
  id = await start(); await ctx.setOffline(true); await type(id, 'v2'); await waits(1); await type(id, 'v1'); await waits(2); await ctx.setOffline(false); t = await back();
  ok('…edited and typed back again', same(t, ['v1']) && !toasts.length, { t, toasts });

  for (const day of [0, -1, 1]) {
    id = await start(); if (day) await p.evaluate(d => { const now = Date.now; Date.now = () => now() + d * 864e5; }, day);
    await ctx.setOffline(true); await type(id, 'v2 phone'); await waits(1); await type(id, 'v2b phone'); await waits(2); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false); t = await back();
    ok('offline edits and a change on the laptop' + (day ? ', the phone\'s clock a day ' + (day < 0 ? 'behind' : 'ahead') : '') + ': both texts are there, two notes', same(t, ['v2b phone', 'v3 laptop']), t);
  }
  id = await start(); await ctx.setOffline(true); await type(id, 'v2 phone'); await waits(1); await laptop.del(id); await ctx.setOffline(false); t = await back();
  n = (await all())[0]; ok('an offline edit of a note that the laptop deleted: back with its text, date and session, as before', same(t, ['v2 phone']) && n.at === 1700000000000 && n.session === 1, n);

  const del = async id => { await p.click(`[data-act=notedel][data-id="${id}"]`); await p.click('.modal.confirm [data-m="1"]'); };
  id = await start(); await ctx.setOffline(true); await del(id); await waits(1); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false); t = await back();
  ok('an offline delete of a note that got a newer text: it stays, and the sheet says so', same(t, ['v3 laptop']) && toasts.filter(x => /still in the log/.test(x)).length === 1, { t, toasts });
  id = await start(); await ctx.setOffline(true); await type(id, 'v2'); await waits(1); await del(id); await waits(2); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false); t = await back();
  ok('…edited and then deleted offline: only the newer text, no copy of the phone\'s', same(t, ['v3 laptop']), t);
  id = await start(); await ctx.setOffline(true); await del(id); await waits(1); await ctx.setOffline(false); t = await back(); ok('an offline delete that nobody crossed goes through', same(t, []) && !toasts.length, { t, toasts });

  id = await start({ kind: 'todo' }); await ctx.setOffline(true); await p.click(`[data-act=notedone][data-id="${id}"]`); await waits(1); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false); await back();
  n = (await all())[0]; ok('a to-do ticked offline while its text changed: ticked, with the newer text', n.done && n.text === 'v3 laptop' && !toasts.length, n);

  // the list changed while the editor was open: the phone's text was made on the old one
  id = await start(); await p.click(`[data-act=noteedit][data-id="${id}"]`); await laptop.edit(id, { text: 'v3 laptop' }); await p.waitForFunction(() => NOTES[0].text === 'v3 laptop'); line = 'dead';
  await p.fill('#note-edit', 'v2 phone'); await p.click('[data-act=notesave]'); await waits(1); t = await back(); ok('typed in an editor that was open when the newer text came in: both are there', same(t, ['v2 phone', 'v3 laptop']), t);
  // only the session title changed: the old text doesn't go along
  id = await start(); await p.click(`[data-act=noteedit][data-id="${id}"]`); await laptop.edit(id, { text: 'v3 laptop' }); await p.fill('#note-stitle', 'The Crypt'); await p.click('[data-act=notesave]'); await watch.noteStored(p);
  n = (await all())[0]; ok('only the session title edited: the newer text stays', n.text === 'v3 laptop' && n.stitle === 'The Crypt', n);

  // a session renamed offline changes the title of every note in it: a note changed or deleted elsewhere isn't copied or brought back
  id = await start(); const two = []; for (const x of ['two', 'three']) two.push((await (await call('notes/records', 'POST', { character: cid, author: uid, scope: 'own', text: x, kind: 'story', done: false, at: 1700000000000, session: 1 }, su)).json()).id);
  await p.waitForFunction(() => NOTES.length === 3); await ctx.setOffline(true); await p.click(`[data-act=noteedit][data-id="${id}"]`); await p.fill('#note-stitle', 'The Crypt'); await p.click('[data-act=notesave]'); await waits(3);
  await laptop.edit(two[0], { text: 'two, laptop' }); await laptop.del(two[1]); await ctx.setOffline(false); t = await back();
  ok('a session renamed offline: the changed note gets the title and keeps its text, the deleted one stays away', same(t, ['two, laptop', 'v1']) && (await all()).every(x => x.stitle === 'The Crypt') && !toasts.length, [t, toasts]);
  id = await start(); line = 'lost'; await p.click(`[data-act=noteedit][data-id="${id}"]`); await p.fill('#note-stitle', 'B'); await p.click('[data-act=notesave]'); await waits(1); await laptop.edit(id, { stitle: 'C' }); await back();
  n = (await all())[0]; ok('a title stored without an answer, then a newer one on the laptop: the newer one stays', n.stitle === 'C' && n.text === 'v1', n);

  // the copy's own answer gets lost; and a log that refuses it
  id = await start(); await ctx.setOffline(true); await type(id, 'v2 phone'); await waits(1); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false); line = 'lost'; await p.evaluate(() => dispatchEvent(new Event('online')));
  await p.waitForFunction(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).some(x => x.tried), cid); for (let i = 0; i < 50 && (await all()).length < 2; i++) await rest(100);
  t = await back(); ok('the new note\'s own answer lost: still one', same(t, ['v2 phone', 'v3 laptop']), t);
  id = await start(); await ctx.setOffline(true); await type(id, 'v2'); await waits(1); await type(id, 'v2 phone'); await waits(2); await laptop.edit(id, { text: 'v3 laptop' }); await ctx.setOffline(false);
  await p.route(/notes\/records$/, r => r.request().method() === 'POST' ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"full","data":{}}' }) : r.fallback()); t = await back();
  ok('a log that is full refuses it (two edits): the last text is in the box, and the sheet says so', same(t, ['v3 laptop']) && await p.inputValue('#note-text') === 'v2 phone' && toasts.some(x => /couldn.t be added/.test(x)), [t, toasts, await p.inputValue('#note-text')]);
  await p.click('[data-act=addnote]'); await p.waitForFunction(() => document.querySelector('#note-text').value && !pendingIds.size); await open();
  ok('…added and refused again: still there after a reload', await p.inputValue('#note-text') === 'v2 phone', await p.inputValue('#note-text'));
  await ctx.setOffline(true); await p.click('[data-act=addnote]'); await waits(1); await ctx.setOffline(false); await back(); await open();
  ok('…added again offline, and refused once it is back online: in the box, also after a reload', await p.inputValue('#note-text') === 'v2 phone' && toasts.some(x => /Couldn.t save that note/.test(x)), [toasts, await p.inputValue('#note-text')]); await p.unroute(/notes\/records$/);
  {   // a second tab that never showed the text adds a note of its own
    const p2 = await ctx.newPage(); p2.setDefaultTimeout(40000); watch(p2, errs); await p.evaluate(() => { window.__l = localStorage.getItem(NBACK); localStorage.removeItem(NBACK); });
    await p2.goto(url); await p2.waitForSelector('#vitals'); await p2.evaluate(() => showTab('notes')); await p.evaluate(() => localStorage.setItem(NBACK, window.__l));
    await p2.fill('#note-text', 'another note'); await p2.click('[data-act=addnote]'); await p2.waitForFunction(() => NOTES.some(n => n.text === 'another note') && !pendingIds.size); await p2.close(); await open();
    ok('…and a note added in another tab doesn\'t throw it away', await p.inputValue('#note-text') === 'v2 phone', await p.inputValue('#note-text')); await p.fill('#note-text', '');
  }
  // the text comes back while another note is being added: its save starts the queue
  id = await start(); line = 'lost'; await type(id, 'v2 phone'); await waits(1); await laptop.del(id); line = 'ok';
  await p.fill('#note-text', 'another note'); await p.click('[data-act=addnote]'); await p.waitForFunction(() => /v2 phone/.test(document.querySelector('#note-text').value) && !pendingIds.size); await open();
  ok('a text that comes back while another note is saved: still there after a reload', same(await texts(), ['another note']) && await p.inputValue('#note-text') === 'v2 phone', [await texts(), await p.inputValue('#note-text')]);
  await p.focus('#note-text'); await p.keyboard.press('End'); await p.keyboard.type(' and more'); const mine = await counted(); await p.keyboard.press('Control+A'); await p.keyboard.press('Delete'); await open();
  ok('…typing after it keeps it, deleting it lets it go', mine === 1 && await p.inputValue('#note-text') === '' && await counted() === 0, [mine, await p.inputValue('#note-text')]);
  {   // a full device: the write that leaves the queue makes room for its text
    id = await start(); line = 'lost'; const long = 'long '.repeat(600).trim(); await type(id, long); await waits(1); await laptop.del(id); await p.goto(B + '/help');
    await p.evaluate(() => { let s = 'x'.repeat(1 << 20), n = 0; while (s.length) { try { localStorage.setItem('zz-fill-' + n++, s); } catch (_) { s = s.slice(0, s.length >> 1); } } });
    line = 'ok'; await open(); await p.waitForFunction(c => !(JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length, cid); await open(); const kept = await p.inputValue('#note-text');
    await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('zz-fill-')).forEach(k => localStorage.removeItem(k)));
    ok('a full device: a text of 3,000 characters that came back is there after a reload', kept === long, [kept.length, toasts]); await p.fill('#note-text', '');
  }
  // three edits wait, the first is refused (too long): the third isn't a clash
  id = await start(); await ctx.setOffline(true); await p.evaluate(id => { notesStore.update(id, { text: 'x'.repeat(10001) }); }, id); await waits(1); await type(id, 'second'); await waits(2); await type(id, 'third'); await waits(3); await ctx.setOffline(false); t = await back();
  ok('three edits, the first refused: the last one stands, no extra note', same(t, ['third']) && !toasts.length, [t.map(x => x.slice(0, 20)), toasts]);
  // online: an edit is refused while the next one of the same note waits behind it. Nobody else changed the note
  id = await start(); await p.route(/notes\/records\/\w+$/, async r => { if (r.request().method() !== 'PATCH' || !/refused/.test(r.request().postData())) return r.fallback(); await rest(1500); await r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"no","data":{}}' }); });
  await type(id, 'refused'); await p.evaluate(id => { notesStore.update(id, { text: 'v2b' }).catch(() => {}); }, id); await waits(0); for (let i = 0; i < 100 && (await texts())[0] !== 'v2b'; i++) await rest(100);
  ok('an edit refused online with the next one behind it: that one goes to the note itself', same(await texts(), ['v2b']) && !toasts.length, [await texts(), toasts]); await p.unroute(/notes\/records\/\w+$/);

  // an older version's queued edit (without the note as it was) goes as it did
  id = await start(); await p.goto(B + '/help'); await p.evaluate(([c, id]) => localStorage.setItem('note-queue-' + c, JSON.stringify([{ op: 'update', id, data: { text: 'old page' } }])), [cid, id]); await open(); await p.waitForFunction(c => !(JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length, cid);
  ok('a write queued by an older version still goes', same(await texts(), ['old page']), await texts());

  {   // the party log: the phone's text becomes a private note, never a second one in the log
    await call('characters/records/' + cid, 'PATCH', { verified: true, visibility: 'party' }, su);
    id = await start(); await laptop.del(id);
    const pn = await (await call('notes/records', 'POST', { character: cid, author: uid, scope: 'party', campaign: '900200001', text: 'party v1', kind: 'story', done: false, at: 1700000000000, session: 1 }, su)).json();
    await open(); await p.click('[data-act=notescope][data-k=party]'); await watch.notesShown(p, 'party'); await p.waitForFunction(id => NOTES.some(n => n.id === id), pn.id);
    await ctx.setOffline(true); await type(pn.id, 'my secret'); await waits(1); await call('notes/records/' + pn.id, 'PATCH', { text: 'corrected by the DM' }, su); await ctx.setOffline(false); await back();
    const l = await all(); ok('a party-log edit that met a correction: the log keeps one entry, the phone\'s text is a private note', l.length === 2 && l.filter(x => x.scope === 'party').map(x => x.text).join() === 'corrected by the DM' && l.find(x => x.scope === 'own').text === 'my secret', l.map(x => [x.scope, x.text]));
  }
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
