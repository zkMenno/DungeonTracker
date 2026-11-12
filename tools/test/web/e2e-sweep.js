// Browser test of two gaps found by the overnight sweep (#70, 12 Nov 2026):
//   • a read-only viewer of someone else's sheet gets no note box, and the Ctrl+Enter shortcut writes nothing even
//     when a script fills the hidden box (src/engine/17-dialog-and-notes.js: the shortcut calls addNote() without
//     the VIEW check that guards every tap; the CSS hiding the box is the only guard today)
//   • a table name built to break out of an HTML attribute (" onmouseover=… ') shows as plain text on the DM
//     screen, and on the player's sheet at that table, and no element gets an on… attribute (e2e-security.js covers the sheet only)
// Why: the read-only promise and the escaping of other players' text are what keep one player's sheet and screen
// safe from another's. Invented accounts on the fresh test database; signs in by putting the session in
// localStorage, as tools/perf.js does.
// Lines marked KNOWN are known gaps with the Job issue that fixes them: they print but don't fail the run.
// Run: node tools/test/web/e2e-sweep.js [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (method, path, body, tok) => {
  const r = await fetch(B + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { Authorization: tok } : {}), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const ok = (n, c, d, known) => {
  if (!c && known) return console.log('KNOWN ' + n + ' (' + known + ')' + (d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 200)));
  if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 300)));
};
(async () => {
  const t = Date.now(), b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // a fresh account with one character from the saved D&D Beyond answers → {tok, id, cid, auth}
  const account = async (n, ddb) => {
    const email = n + t + '@example.test', password = 'Passw0rd-' + n;
    await api('POST', '/api/collections/users/records', { email, password, passwordConfirm: password }, await watch.su(B));   // the superuser: no sign-up by request since #45
    const a = (await api('POST', '/api/collections/users/auth-with-password', { identity: email, password })).d;
    const c = (await api('POST', '/api/collections/characters/records', { ddb_id: ddb, owner: a.record.id, data: {}, visibility: 'private' }, a.token)).d;
    return { tok: a.token, id: a.record.id, cid: c.id, auth: JSON.stringify({ token: a.token, record: a.record }) };
  };
  // a phone-sized page signed in as acc (the session goes in before the page's own scripts run, once)
  const page = async acc => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(a => { try { if (!sessionStorage.getItem('sw-in')) { localStorage.setItem('pocketbase_auth', a); sessionStorage.setItem('sw-in', '1'); } } catch (_) {} }, acc.auth);
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p;
  };
  try {
    const own = await account('swown', 900000001), view = await account('swview', 900000003);   // Corwin's owner; Kestra's
    // the owner opens Corwin once (the first open reads D&D Beyond and stores the sheet), then makes him public
    const po = await page(own); await po.goto(B + '/900000001'); await po.waitForSelector('#vitals'); await po.waitForTimeout(1500);
    const path = new URL(po.url()).pathname;
    await api('PATCH', '/api/collections/characters/records/' + own.cid, { visibility: 'public' }, own.tok);

    // ── A viewer and the note box ──
    const pv = await page(view); await pv.goto(B + path); await pv.waitForSelector('#vitals'); await pv.waitForTimeout(1500);
    ok('the stranger opens the public sheet read-only', await pv.evaluate(() => typeof VIEW !== 'undefined' && VIEW));
    await pv.evaluate(() => showTab('notes')); await pv.waitForTimeout(600);
    ok('a viewer sees no note box (hidden on read-only sheets)', !(await pv.isVisible('#note-text').catch(() => false)));
    // belt and braces: even a script that fills the hidden box and sends Ctrl+Enter must not write
    const posts = []; pv.on('request', r => { if (r.method() === 'POST' && /\/api\/collections\/notes\/records/.test(r.url())) posts.push(r.url()); });
    const before = await pv.evaluate(() => NOTES.length);
    await pv.evaluate(() => { const ta = document.querySelector('#note-text'); if (!ta) return; ta.value = 'a viewer typing in someone else\'s notes';
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); });
    await pv.waitForTimeout(1500);
    const after = await pv.evaluate(() => NOTES.length);
    ok('…and Ctrl+Enter in it sends nothing, even when a script fills it', posts.length === 0 && after === before, { posts: posts.length, before, after }, '#85');
    ok('…and leaves no unsent note on the viewer\'s device', await pv.evaluate(() => !Object.keys(localStorage).some(k => /^note-queue-/.test(k) && localStorage.getItem(k) && localStorage.getItem(k) !== '[]')),
      await pv.evaluate(() => Object.keys(localStorage).filter(k => /^note-queue-/.test(k))), '#85');

    // ── A table name built to break out of an attribute ──
    const evil = 'Sweep" onmouseover="window.__hit=1" x=\'';
    const tb = await api('POST', '/api/tables', { name: evil, dm: true }, own.tok);
    ok('setup: the owner makes a code table with a quote-breaking name, as its DM', tb.s === 200, tb.d);
    const j = await api('POST', '/api/tables/join', { code: tb.d && tb.d.code, character: view.cid }, view.tok);
    ok('setup: the other player joins it', j.s === 200, j.d);
    // shown: required where the screen always names the table (the DM screen); on the sheet the name sits in the
    // shared-rolls bar, so there the check is only that nothing in the page grew an on… attribute
    const clean = async (p, where, mustShow) => {
      const r = await p.evaluate(n => ({ on: [...document.querySelectorAll('*')].filter(e => [...e.attributes].some(a => /^on/i.test(a.name))).map(e => e.tagName), shown: document.body.textContent.includes(n), hit: !!window.__hit }), evil);
      ok(where + ': ' + (mustShow ? 'the name shows as text and ' : '') + 'no element has an on… attribute', r.on.length === 0 && !r.hit && (r.shown || !mustShow), r);
    };
    await pv.goto(B + '/900000003'); await pv.waitForSelector('#vitals'); await pv.waitForTimeout(2500);
    await clean(pv, 'the player\'s own sheet at that table', false);
    await po.goto(B + '/dm.html'); await po.waitForTimeout(3000);
    await clean(po, 'the DM screen', true);
    ok('no page errors or CSP blocks', !po.errs.length && !pv.errs.length, po.errs.concat(pv.errs));
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL e2e-sweep crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
