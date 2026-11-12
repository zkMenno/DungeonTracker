// A long evening on one sheet and one DM screen, sped up: two hours of play (SIM_MIN=120 "minutes") squeezed into
// about 15 real minutes, to see whether either page keeps growing (a leak) the longer it stays open (#122, round 2).
// Every simulated minute:
//   • the player's sheet (Kestra, the level 20 test character, seated at a code table): a check roll (the card opened
//     and closed), a tab switch (Combat → Stats → Gear), the HP window opened and closed every 2nd minute
//   • what reaches the sheet live: 3 rolls from another player at the table, the player's HP changed on "another
//     device" (its play record), an own note from another device every 5th minute (the dt/notes ping, #110)
//   • the DM screen (same table, a fight of 4 goblins and an ogre): an enemy opened and closed, and live: the fight
//     saved from the DM's second device (an enemy's HP), the turn order every 2nd minute, and the players' rolls
//     arriving in the feed
// Every 10 simulated minutes, after a forced garbage collection, per page: the JS heap in use (MB), DOM nodes, event
// listeners (Chromium's own counters, Memory.getDOMCounters), the live subscriptions the page last asked the server
// for (its latest POST /api/realtime), localStorage size (KB). A page that holds steady after its first 10 minutes is
// fine; a column that climbs every sample is a leak.
//   bash tools/devserver.sh reset fixtures; node tools/test/polish/long-session.js http://127.0.0.1:8090
//   (SIM_MIN=120 by default; PERF_JSON=<file> also writes the samples.) Local servers only; accounts are made there by
//   its test superuser.
const { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(PB)) throw new Error('local servers only: never staging or live');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const SIM_MIN = +process.env.SIM_MIN || 120;

async function api(method, path, body, token) {
  const r = await fetch(PB + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
const fight = hp => {
  const types = { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }] }, ogr1: { id: 'ogr1', name: 'Ogre', ac: 11, hp: 59, ib: -1, atk: [{ n: 'Greatclub', hit: 6, dmg: '2d8+4' }] } };
  const copies = [1, 2, 3, 4].map(i => ({ id: 'g' + i + 'aa', t: 'gob1', name: 'Goblin ' + i, max: 7, hp: hp['g' + i + 'aa'] ?? 7 })).concat([{ id: 'o1aaa', t: 'ogr1', name: 'Ogre', max: 59, hp: hp.o1aaa ?? 59 }]);
  return { types, copies, num: { gob1: 4, ogr1: 1 }, init: {} };
};
async function setup() {
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
  const t = Date.now(), acct = async who => { const email = 'long' + who + t + '@example.test', pw = 'Long-pass-123';
    await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
    return api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw }); };
  const A = await acct('a'), Bp = await acct('b'), D = await acct('d');
  const ca = await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: A.record.id, data: {}, visibility: 'private' }, A.token);
  const cb = await api('POST', '/api/collections/characters/records', { ddb_id: 900000002, owner: Bp.record.id, data: { id: 900000002, name: 'Other player' }, visibility: 'private' }, Bp.token);
  const tb = await api('POST', '/api/tables', { name: 'Long night', dm: true }, D.token);
  await api('POST', '/api/tables/join', { code: tb.code, character: ca.id }, A.token);
  await api('POST', '/api/tables/join', { code: tb.code, character: cb.id }, Bp.token);
  await api('POST', '/api/foes/fight', { table: tb.table.id, fight: fight({}) }, D.token);
  return { A, Bp, D, ca, cb, table: tb.table.id };
}
async function page(browser, auth, url, ready) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await ctx.addInitScript(a => { try { localStorage.setItem('dt-tips', '123'); localStorage.setItem('pocketbase_auth', a); } catch (_) {} }, JSON.stringify({ token: auth.token, record: auth.record }));
  await ctx.route(u => !u.href.startsWith(PB), r => r.abort());
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.subs = 0; p.subPosts = 0;
  p.rolls = 0; p.noteLoads = 0;
  p.on('request', r => { if (r.method() === 'POST' && /\/api\/realtime$/.test(r.url())) { p.subPosts++; try { p.subs = JSON.parse(r.postData()).subscriptions.length; } catch (_) {} }
    if (r.method() === 'POST' && /\/api\/roll$/.test(r.url())) p.rolls++;
    if (r.method() === 'GET' && /\/api\/collections\/notes\/records/.test(r.url())) p.noteLoads++; });
  await p.goto(PB + url, { waitUntil: 'load', timeout: 120000 }); await p.waitForSelector(ready, { timeout: 120000 }); await p.waitForTimeout(2000);
  return { ctx, p, cdp };
}
async function sample(x) {
  await x.cdp.send('HeapProfiler.collectGarbage'); await x.p.waitForTimeout(300);
  const h = await x.cdp.send('Runtime.getHeapUsage'), d = await x.cdp.send('Memory.getDOMCounters');
  const ls = await x.p.evaluate(() => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; } return n; });
  return { heap: +(h.usedSize / 1048576).toFixed(1), nodes: d.nodes, listeners: d.jsEventListeners, subs: x.p.subs, subPosts: x.p.subPosts, rolls: x.p.rolls, noteLoads: x.p.noteLoads, lsKB: Math.round(ls * 2 / 1024) };
}
const click = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); if (e) { e.scrollIntoView({ block: 'center' }); e.click(); } return !!e; }, sel);

(async () => {
  const S = await setup();
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const sheet = await page(browser, S.A, '/900000003', '#vitals .tile, #vitals > *');
  const dm = await page(browser, S.D, '/dm.html', '.foerow');
  const rows = [], hp = {}, t0 = Date.now(), rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const push = async m => { const s = await sample(sheet), d = await sample(dm); rows.push({ m, sheet: s, dm: d }); console.log(`  ${m} min: sheet ${JSON.stringify(s)}  dm ${JSON.stringify(d)}`); };
  await push(0);
  const play = async () => (await api('GET', '/api/collections/play/records?filter=' + encodeURIComponent(`character='${S.ca.id}'`), null, S.A.token)).items[0];
  for (let m = 1; m <= SIM_MIN; m++) {
    // the sheet: a tab switch and a check roll (card opened, then closed), the HP window every 2nd minute
    await click(sheet.p, '[role=tab][data-tab="' + ['combat', 'stats', 'gear'][m % 3] + '"]'); await sheet.p.waitForTimeout(300);
    await click(sheet.p, '[role=tab][data-tab="stats"]'); await sheet.p.waitForTimeout(200);
    if (await click(sheet.p, '.rollpill[data-skill], .rollpill[data-save]')) { await sheet.p.waitForTimeout(1200); await sheet.p.keyboard.press('Escape'); await sheet.p.waitForTimeout(300); await sheet.p.keyboard.press('Escape'); }
    if (m % 2 === 0) { await click(sheet.p, '[role=tab][data-tab="combat"]'); await sheet.p.waitForTimeout(200);
      if (await click(sheet.p, '#vitals [data-act="hpmenu"]')) { await sheet.p.waitForTimeout(400); await sheet.p.keyboard.press('Escape'); } }
    // live, to both pages: the other player's rolls, the DM's second device saving the fight, the turn order
    for (let k = 0; k < 3; k++) await api('POST', '/api/roll', { dice: [{ n: 1, s: 20 }], mod: 3, kind: 'check', label: 'Long ' + m + '.' + k, table: S.table, character: S.cb.id, to: 'table' }, S.Bp.token).catch(() => {});
    const c = ['g1aa', 'g2aa', 'g3aa', 'g4aa', 'o1aaa'][m % 5]; hp[c] = rnd(0, c === 'o1aaa' ? 59 : 7);
    await api('POST', '/api/foes/fight', { table: S.table, fight: fight(hp) }, S.D.token).catch(e => console.log('fight save:', e.message));
    if (m % 2 === 0) await api('POST', '/api/tables/turns', { table: S.table, turns: { since: Date.now() - 60000, round: m, cur: m % 3, list: [{ n: 'Kestra', t: 18, c: S.ca.id }, { n: 'Other player', t: 12, c: S.cb.id }, { n: 'Goblins', t: 9 }] } }, S.D.token).catch(e => console.log('turns:', e.message));
    // the player's HP from another device, and an own note from another device every 5th minute
    const pl = await play().catch(() => null);
    if (pl) await api('PATCH', '/api/collections/play/records/' + pl.id, { state: Object.assign({}, pl.state, { hp: rnd(5, 120) }) }, S.A.token).catch(() => {});
    if (m % 5 === 0) await api('POST', '/api/collections/notes/records', { character: S.ca.id, author: S.A.record.id, scope: 'own', kind: 'story', text: 'Long night note ' + m, at: Date.now() }, S.A.token).catch(e => console.log('note:', e.message));
    // the DM screen: an enemy opened and closed
    if (await click(dm.p, '.foerow .foehead')) { await dm.p.waitForTimeout(300); await click(dm.p, '.foerow .foehead'); }
    await dm.p.waitForTimeout(300);
    if (m % 10 === 0) await push(m);
  }
  const errs = sheet.p.errs.map(e => 'sheet: ' + e).concat(dm.p.errs.map(e => 'dm: ' + e));
  await browser.close();
  console.log(`\n${SIM_MIN} simulated minutes in ${Math.round((Date.now() - t0) / 60000)} real minutes`);
  for (const who of ['sheet', 'dm']) {
    console.log(`\n${who === 'sheet' ? 'Sheet' : 'DM screen'}\n| minute | heap MB | DOM nodes | listeners | live subscriptions | subscribe calls | own rolls sent | note list loads | localStorage KB |\n|---|---|---|---|---|---|---|---|---|`);
    for (const r of rows) { const s = r[who]; console.log(`| ${r.m} | ${s.heap} | ${s.nodes} | ${s.listeners} | ${s.subs} | ${s.subPosts} | ${s.rolls} | ${s.noteLoads} | ${s.lsKB} |`); }
  }
  console.log('\npage errors:', errs.length ? errs.slice(0, 10) : 'none');
  if (process.env.PERF_JSON) require('fs').writeFileSync(process.env.PERF_JSON, JSON.stringify(rows, null, 1) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
