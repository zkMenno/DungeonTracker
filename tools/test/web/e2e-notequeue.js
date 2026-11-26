// Two tabs, one offline note queue (#390): the sheet open in two tabs, three notes written offline in one, then back
// online. Both tabs hear `online` and flush the same queue (localStorage note-queue-<character>); before #390 both
// sent the first note and both took "the first one" off, so the second tab dropped a note nobody had sent. Now each
// queued write has its own id (only that one is taken off) and the flush runs under navigator.locks (one tab at a
// time). The server is slowed a little (300 ms a note write) so the two flushes overlap as they do on a phone.
// Run: node tools/test/web/e2e-notequeue.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check, exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', 'notequeue' + Date.now() + '@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  const url = p.url(), cid = await p.evaluate(() => window.SHEET.character.id), tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
  const p2 = await ctx.newPage(); p2.setDefaultTimeout(30000); p2.errs = []; watch(p2, p2.errs);
  await p2.goto(url); await p2.waitForSelector('#vitals');
  const own = async () => (await (await fetch(B + '/api/collections/notes/records?perPage=200&filter=' + encodeURIComponent('character="' + cid + '" && scope="own"'), { headers: { Authorization: tok } })).json()).items || [];
  const q = pg => pg.evaluate(c => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length, cid);
  const failed = pg => pg.evaluate(c => (JSON.parse(localStorage.getItem('note-failed-' + c)) || []).length, cid);

  // offline in both tabs: three notes in the first one wait in the shared queue
  await ctx.setOffline(true);
  await p.evaluate(() => showTab('notes')); await p.waitForSelector('#note-text');   // eslint-disable-line no-undef
  const texts = ['Queue note one: the ferry', 'Queue note two: the toll', 'Queue note three: the bell'];
  for (let i = 0; i < texts.length; i++) {
    await p.fill('#note-text', texts[i]); await p.click('[data-act="addnote"]');
    await p.waitForFunction(([c, n]) => (JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length === n, [cid, i + 1]);
  }
  ok('offline: three notes wait in the queue, seen by both tabs', await q(p) === 3 && await q(p2) === 3, [await q(p), await q(p2)]);
  ok('each queued write has its own id', await p.evaluate(c => { const x = JSON.parse(localStorage.getItem('note-queue-' + c)) || []; return x.every(o => o.qid) && new Set(x.map(o => o.qid)).size === x.length; }, cid));

  // back online in both at once. The answers are timed so the two flushes cross the way they can on a phone: tab A's
  // first note goes through at once; tab B sends the same first note too, slowly (800 ms; the server says it already
  // has it); tab A's second note is cut off after 1.5 s (a network drop). Before #390, tab B then took "the first
  // one" off the queue, which by then was the second note, and tab A's drop left it nowhere: lost.
  const sends = []; let cut = false;
  await ctx.route(/\/api\/collections\/notes\/records/, async r => {
    const m = r.request().method(), who = r.request().frame().page() === p ? 'A' : 'B', body = r.request().postData() || '';
    if (m === 'GET') return r.continue();
    sends.push(who + ' ' + m + ' ' + (body.match(/Queue note (\w+)/) || [])[1]);
    if (who === 'B' && /note one/.test(body)) await new Promise(res => setTimeout(res, 800));
    if (who === 'A' && /note two/.test(body) && !cut) { cut = true; await new Promise(res => setTimeout(res, 1500)); return r.abort('connectionfailed'); }
    return r.continue(); });
  await ctx.setOffline(false);
  await p.waitForTimeout(2500);   // the crossing above is over (a fixed wait for a timed fault, not for a state)
  // then the queue empties (tab A tries again 10 s after its drop, if anything is left)
  await p.waitForFunction(c => !(JSON.parse(localStorage.getItem('note-queue-' + c)) || []).length, cid, { timeout: 30000 }).catch(() => {});
  const got = (await own()).map(n => n.text).sort();
  ok('back online: all three notes are on the server', got.length === 3 && ['bell', 'ferry', 'toll'].every(w => got.some(t => t.includes(w))), { got, sends });
  ok('…the queue is empty and nothing went to note-failed', await q(p) === 0 && await failed(p) === 0, [await q(p), await failed(p)]);
  ok('no page errors', !p.errs.length && !p2.errs.length, p.errs.concat(p2.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
