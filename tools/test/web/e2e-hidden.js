// Hidden sharing on the screens (#806 slice 4; web/index.js visMenu and loadLists, web/dm.js seatedCard, loadSeats and
// seen; server: POST /api/tables/hide in server/pb_hooks/table.pb.js, the read rules in
// server/pb_migrations/1765260000_hidden_sharing.js). Spec: the project doc claude/ddb-campaign-join-spec.md (§7, D5,
// D6 A, D12 A). Why: Hidden keeps a character out of the party's sight, so every screen that lists a party has to
// leave it out, and the DM side needs a way to hide and unhide. Checks:
//   1. the owner's sharing menu offers Hidden with a line on what it means, and picking it saves Hidden (not Private)
//   2. the second player's Campaigns tab and home list lose the Hidden character
//   3. the DM's Party tab: each seat has a quiet Hide; tapping it hides the character (hidden_by "dm"), the seat and the
//      party sheets list mark it Hidden, and the second player's Campaigns tab loses it again
//   4. the DM's device never sends a Hidden seat's turn-order row (no name, no character id) to the players
//   5. the co-DM's Table tab has the same seats: Unhide and Hide work, but the Hidden sheet doesn't open for them
//   6. a Hide the server refuses (a Private sheet) shows the server's reason
// Screens (hidden-*.png in $OUT): the sharing menu with Hidden and the DM's Party tab with Hide, at 390 and 1280, light
// and dark. Its own invented D&D Beyond answers 900000056-58 in the invented campaign Duskmere (900200056), written
// here and removed at the end (.gitignore keeps them out of git). Accounts are made by the superuser (REVIEW.md R11).
// Run: bash tools/verify.sh e2e-hidden (a fresh local server with DDB_FIXTURES).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
const FIX = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb'), CAMP = '900200056', IDS = [900000056, 900000057, 900000058];
const NAMES = ['Nim Ashgrove', 'Bram Ostler', 'Cass Venn'];
const base = JSON.parse(fs.readFileSync(path.join(FIX, '900000001.json'), 'utf8'));
const answer = (id, name) => { const a = JSON.parse(JSON.stringify(base)), d = a.data; d.id = id; d.name = name; d.userId = 900100000 + id % 1000;
  d.campaign = Object.assign({}, d.campaign, { id: +CAMP, name: 'Duskmere', description: '', characters: [] });
  fs.writeFileSync(path.join(FIX, id + '.json'), JSON.stringify(a)); };
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign(tok ? { Authorization: tok } : {}, J), body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; };
  const account = async (n, ddbs) => {   // made by the superuser; every character Campaign only and verified
    const email = n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) { const c = (await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, data: { id: d }, visibility: 'party' }, a.token)).j;
      await api('/api/collections/characters/records/' + c.id, { verified: true }, su, 'PATCH'); chars.push(c); }
    return { email, tok: a.token, id: a.record.id, chars };
  };
  const rec = async c => (await api('/api/collections/characters/records/' + c.id, null, su)).j;
  const pages = [];
  const signedIn = async (email, vp, scheme) => { const ctx = await b.newContext({ viewport: vp || { width: 390, height: 844 }, colorScheme: scheme || 'light', locale: 'en-GB' });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); pages.push(p);
    await p.goto(B + '/#signin'); await p.waitForSelector('#login'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#add', { state: 'attached' }); return p; };
  const camps = async p => { await p.click('[data-hometab=party]'); await p.waitForSelector('#shared[data-ready]'); };
  const shot = (p, name) => p.screenshot({ path: watch.shot('hidden-' + name + '.png') });
  const listIds = p => p.evaluate(() => (JSON.parse(localStorage.getItem('sheet-list') || '[]')).map(c => c.id));

  try {
    IDS.forEach((id, i) => answer(id, NAMES[i]));
    const own = await account('hown', [IDS[0]]), mate = await account('hmate', [IDS[1]]), co = await account('hco', [IDS[2]]), dm = await account('hdm', []);
    const N = own.chars[0], M = mate.chars[0], C = co.chars[0];
    const tid = ((await api('/api/collections/tables/records?filter=' + encodeURIComponent("kind='campaign' && campaign='" + CAMP + "'"), null, su)).j.items[0] || {}).id;
    await api('/api/collections/tables/records/' + tid, { dm: dm.id }, su, 'PATCH');
    const cd = await api('/api/collections/tables/records/' + tid, { codm: co.id }, su, 'PATCH');
    ok('(set-up) Duskmere\'s table has a DM and a seated co-DM, three verified players', !!tid && cd.s === 200 && (await rec(N)).campaign === CAMP, [tid, cd.s]);

    // ── 1. the owner picks Hidden ─────────────────────────────────────────────────────────────────────────────
    const menu = async p => { await p.click('details.vismenu[data-vis="' + N.id + '"] summary'); await p.waitForSelector('details.vismenu[open] [data-v=hidden]'); };
    for (const [vp, scheme] of [[{ width: 390, height: 844 }, 'light'], [{ width: 390, height: 844 }, 'dark'], [{ width: 1280, height: 800 }, 'light'], [{ width: 1280, height: 800 }, 'dark']]) {
      const p = await signedIn(own.email, vp, scheme); await p.waitForSelector('details.vismenu[data-vis="' + N.id + '"]'); await menu(p);
      await shot(p, 'menu-' + vp.width + '-' + scheme);
      if (vp.width === 390 && scheme === 'light') {
        const opts = await p.$$eval('details.vismenu[open] [data-v]', l => l.map(x => x.dataset.v));
        ok('1. the sharing menu has Private, Hidden, Campaign only and Public', JSON.stringify(opts) === '["private","hidden","party","public"]', opts);
        const tip = await p.textContent('details.vismenu[open] [data-v=hidden] .vistip');
        ok('1. …Hidden with a line on what it means', /DM/.test(tip) && tip.length < 160, tip);
        await p.click('details.vismenu[open] [data-v=hidden]');
        await watch.until(p, () => /^Saved: Hidden/.test(document.querySelector('#msg').textContent));
        const r = await rec(N);
        ok('1. picking it saves Hidden, picked by its owner', r.visibility === 'hidden' && r.hidden_by === 'owner', [r.visibility, r.hidden_by]);
        ok('1. …and the menu\'s button says Hidden', /Hidden/.test(await p.textContent('details.vismenu[data-vis="' + N.id + '"] summary')));
      }
      await p.context().close();
    }

    // ── 2. the second player loses it ─────────────────────────────────────────────────────────────────────────
    const m = await signedIn(mate.email); await camps(m);
    const card = () => m.textContent('.campcard[data-camp="' + CAMP + '"]');
    ok('2. the second player\'s Campaigns card doesn\'t list the Hidden character', !/Nim Ashgrove/.test(await card()) && /Cass Venn/.test(await card()), await card());
    ok('2. …nor their home list', !(await listIds(m)).includes(N.id));

    // ── 3. the DM hides it ────────────────────────────────────────────────────────────────────────────────────
    await api('/api/collections/characters/records/' + N.id, { visibility: 'party' }, own.tok, 'PATCH');   // the owner shares it again
    const dmPage = async (vp, scheme) => { const p = await signedIn(dm.email, vp, scheme); await p.goto(B + '/dm.html'); await p.waitForSelector('.dmtabs'); await dmTab(p, 'party');
      await p.waitForSelector('#dmseated [data-hide="' + M.id + '"]'); return p; };
    const d = await dmPage({ width: 1280, height: 800 });
    const sent = []; d.on('request', r => { if (/\/api\/tables\/turns$/.test(r.url()) && r.method() === 'POST') sent.push(r.postData() || ''); });
    // every seat's Hide, not just the one dmPage waited for: under a full parallel run the second seat still draws (#920)
    ok('3. the DM\'s Party tab: a Hide on each seat', await watch.until(d, () => document.querySelectorAll('#dmseated [data-hide]').length === 3, null, 15000), await d.textContent('#dmseated'));
    await shot(d, 'dm-1280-light');
    await d.click('#dmseated [data-hide="' + N.id + '"]');
    await d.waitForSelector('#dmseated [data-hide="' + N.id + '"][data-h="0"]');
    { const r = await rec(N); ok('3. Hide: the character is Hidden by the DM', r.visibility === 'hidden' && r.hidden_by === 'dm', [r.visibility, r.hidden_by]); }
    ok('3. …the seat says Hidden and offers Unhide', await d.$eval('#dmseated [data-hide="' + N.id + '"]', x => /Unhide/.test(x.textContent) && /Hidden/.test(x.closest('li').textContent)));
    await watch.until(d, id => [...document.querySelectorAll('#dmparty li')].some(li => /Nim Ashgrove/.test(li.textContent) && /Hidden/.test(li.textContent)), N.id);
    ok('3. …and the party sheets list keeps it for the DM, marked Hidden', await d.evaluate(() => [...document.querySelectorAll('#dmparty li')].some(li => /Nim Ashgrove/.test(li.textContent) && /Hidden/.test(li.textContent))), await d.textContent('#dmparty'));
    await shot(d, 'dm-1280-hidden');
    await m.reload(); await m.waitForSelector('#add', { state: 'attached' }); await camps(m);
    ok('3. the second player\'s Campaigns card loses it again', !/Nim Ashgrove/.test(await card()), await card());
    for (const [vp, scheme] of [[{ width: 1280, height: 800 }, 'dark'], [{ width: 390, height: 844 }, 'light'], [{ width: 390, height: 844 }, 'dark']]) {
      const p = await dmPage(vp, scheme); await shot(p, 'dm-' + vp.width + '-' + scheme); await p.context().close(); }
    { const n = await dmPage({ width: 320, height: 700 });
      ok('3. 320 px: the Party tab doesn\'t scroll sideways', !(await n.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))); await n.context().close(); }

    // ── 4. the DM's device leaves the Hidden seat out of the players' turn order ───────────────────────────────
    await dmTab(d, 'combat'); await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
    // #863 added the DM-only `dm` field to /api/tables/turns POSTs; players only ever receive `turns`
    const pubOf = s => { try { return JSON.stringify((JSON.parse(s) || {}).turns || {}); } catch (_) { return s || ''; } };
    const withBram = d.waitForRequest(r => /\/api\/tables\/turns$/.test(r.url()) && /Bram Ostler/.test(pubOf(r.postData())), { timeout: 15000 }).then(() => true, () => false);
    for (const [who, c] of [[own, N], [mate, M]]) await api('/api/roll', { table: tid, character: c.id, dice: [{ n: 1, s: 20 }], mod: 1, kind: 'init', to: 'table', label: 'Initiative' }, who.tok);
    const both = await watch.until(d, () => /Nim Ashgrove/.test(document.querySelector('#dmturns').textContent) && /Bram Ostler/.test(document.querySelector('#dmturns').textContent), null, 15000);
    ok('4. the DM\'s own order lists the Hidden character', both, await d.textContent('#dmturns'));
    // the DM's own list paints first and the send follows (one at a time, dm.js turnsSend): read what was sent only
    // after the send with the second player went out, or the copy misses it (#920)
    const gotBram = await withBram, playerTurns = sent.map(pubOf);
    ok('4. the order sent to the players has the second player', gotBram && playerTurns.some(s => /Bram Ostler/.test(s)), playerTurns);
    ok('4. …and never the Hidden character\'s name or id', playerTurns.every(s => !/Nim Ashgrove/.test(s) && s.indexOf(N.id) < 0), playerTurns);

    // ── 5. the co-DM ──────────────────────────────────────────────────────────────────────────────────────────
    const c = await signedIn(co.email, { width: 390, height: 844 }, 'dark'); await c.goto(B + '/dm.html'); await c.waitForSelector('.dmtabs'); await dmTab(c, 'settings');
    await c.waitForSelector('#dmseated [data-hide="' + N.id + '"]');
    ok('5. the co-DM\'s Table tab: the seats, the Hidden one marked, none for their own character', /Hidden/.test(await c.textContent('#dmseated')) && !(await c.$('#dmseated [data-hide="' + C.id + '"]')), await c.textContent('#dmseated'));
    await shot(c, 'codm-390-dark');
    await c.click('#dmseated [data-hide="' + N.id + '"]'); await c.waitForSelector('#dmseated [data-hide="' + N.id + '"][data-h="1"]');
    ok('5. co-DM Unhide: back to Campaign only', (await rec(N)).visibility === 'party');
    await c.click('#dmseated [data-hide="' + N.id + '"]'); await c.waitForSelector('#dmseated [data-hide="' + N.id + '"][data-h="0"]');
    { const r = await rec(N); ok('5. co-DM Hide: Hidden by the DM side', r.visibility === 'hidden' && r.hidden_by === 'dm', [r.visibility, r.hidden_by]); }
    ok('5. …but the co-DM can\'t read the Hidden sheet', (await api('/api/collections/characters/records/' + N.id, null, co.tok)).s === 404);
    const sh = await rec(N); await c.goto(B + '/' + sh.handle + '/' + sh.ddb_id);
    await watch.until(c, () => /isn’t shared with you|isn’t here/.test(document.body.textContent), null, 15000);
    ok('5. …and the sheet doesn\'t open for them', !(await c.$('#vitals')) && /isn’t here, or isn’t shared with you/.test(await c.textContent('body')), (await c.textContent('body')).slice(0, 200));

    // ── 6. a refused Hide says why ────────────────────────────────────────────────────────────────────────────
    await api('/api/collections/characters/records/' + M.id, { visibility: 'private' }, mate.tok, 'PATCH');
    await dmTab(d, 'party'); await d.click('#dmseated [data-hide="' + M.id + '"]');
    await watch.until(d, () => /Private sheet can’t be hidden/.test(document.querySelector('#dmseated').textContent));
    ok('6. Hide on a Private sheet: the server\'s reason shows', /Private sheet can’t be hidden/.test(await d.textContent('#dmseated')) && (await rec(M)).visibility === 'private', await d.textContent('#dmseated'));

    for (const p of pages) if (!p.isClosed()) ok('no page errors or CSP blocks' + (p.errs.length ? ': ' + JSON.stringify(p.errs) : ''), !p.errs.length);
  } finally {
    for (const id of IDS) try { fs.unlinkSync(path.join(FIX, id + '.json')); } catch (_) {}
    await b.close();
  }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
