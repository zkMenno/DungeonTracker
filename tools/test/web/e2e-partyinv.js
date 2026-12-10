// The Gear tab's Party view end to end (#801 slice D, D1b; spec: project doc claude/give-items-spec.md, "Party view",
// D16a, D17 and the e2e-partyinv acceptance check; engine §1 partyGear, §11 partyPanel / partyLoad). Real server, real
// read rules: the Party view adds no route, it reads characters, play and /api/gifts/char/<id> as the account may.
// Three players in Saltreach Crossing (the invented D&D Beyond fixtures Corwin Tidewell and Pip Mossbottom, and Odessa
// Brightscale, written into the campaign here as D&D Beyond character 900000870), verified by the test superuser; Corwin's sheet Public, so outsiders can open it.
// Cards are told apart by character id: other tests on the same database (e2e-gifts) leave their own Corwin and Pip
// verified in the campaign, and they show too.
//   • A campaign member sees Character / Party: Pip on his own sheet and on Corwin's; Party lists all three, read-only,
//     each with their own items (three or more: the campaign's list carries no one's sheet, #44, so each is opened
//     by itself).
//   • A given Dagger (Corwin → Pip, accepted) shows once: on Pip's card "From Corwin Tidewell", one fewer on Corwin's,
//     the party's total as before; the same from Corwin's side (Pip's tracker read from the server).
//   • No switch, and the reads give nothing, for an outsider, a member of another campaign (Kestra, verified in an
//     invented campaign), a spectator board and a board tablet (board_guests sessions on Corwin's table).
// Uses its own accounts (pinv-*-<run>), so other tests on the same server don't meet it.
// Run: node tools/test/web/e2e-partyinv.js [server URL], or bash tools/verify.sh e2e-partyinv. Needs DDB_FIXTURES.
const { chromium } = require('playwright'), { createHash } = require('crypto'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = watch.B, { ok } = watch, R = String(Date.now()).slice(-6), CAMP = '900200001';
const api = async (path, opt = {}) => { const r = await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } });
  return { s: r.status, j: await r.json().catch(() => ({})) }; };
const DAGGER = '1081762489', OID = 900000870;
// Odessa on "D&D Beyond": the 900000040 answer put in Saltreach Crossing (the campaign comes from D&D Beyond on every
// check, so it is written here; removed at the end)
const FIX = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb'), OFILE = path.join(FIX, OID + '.json');
{ const j = JSON.parse(fs.readFileSync(path.join(FIX, '900000040.json'), 'utf8')); j.data.id = OID;
  j.data.campaign = JSON.parse(fs.readFileSync(path.join(FIX, '900000001.json'), 'utf8')).data.campaign; fs.writeFileSync(OFILE, JSON.stringify(j)); }
(async () => {
  const su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const player = async (name, link) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs); await watch.signUp(p, B, 'pinv-' + name + '-' + R + '@example.test');
    if (link) { await watch.addChar(p, link); await p.evaluate(() => window.SHEET.saved); p.path = await p.evaluate(() => location.pathname); }
    p.tok = await p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token); return p;
  };
  const patch = (id, body) => api('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify(body) });
  // open a sheet's Gear tab with the gift rows loaded (they say who is a member: canGive, as)
  const gear = async (p, path) => { await p.goto(B + (path || p.path)); await p.waitForSelector('#vitals'); await p.evaluate(() => giftsLoad()); await p.evaluate(() => showTab('gear')); await watch.still(p); };
  const seg = p => p.evaluate(() => !!document.querySelector('[data-panel="gear"] .gearside'));
  const party = async p => { await p.click('.gearside [data-id="party"]'); await p.waitForSelector('.partycard'); await watch.still(p);
    return p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.partycard')].map(c => [c.dataset.ch,
      [...c.querySelectorAll('.partyrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim())]))); };
  // how many Daggers a card's rows hold ("Dagger ×2" or "Dagger")
  const daggers = rows => (rows || []).filter(r => /\bDagger\b/.test(r)).reduce((a, r) => a + (+((r.match(/Dagger ×(\d+)/) || [])[1]) || 1), 0);
  // what an account's own reads give for the campaign: characters, trackers, Corwin's gift rows and Odessa's sheet by itself
  const reads = async tok => {
    const h = { headers: tok ? { Authorization: tok } : {} };
    const c = await api('/api/collections/characters/records?filter=' + encodeURIComponent("campaign='" + CAMP + "'"), h);
    const pl = await api('/api/collections/play/records?filter=' + encodeURIComponent("character.campaign='" + CAMP + "'"), h);
    const g = await api('/api/gifts/char/' + cor.cid, h), one = await api('/api/collections/characters/records/' + ode.cid, h);
    return { chars: (c.j.items || []).length, plays: (pl.j.items || []).length, gifts: g.s, sheet: one.s };
  };

  const cor = await player('corwin', 'https://www.dndbeyond.com/characters/900000001');
  const pip = await player('pip', 'https://www.dndbeyond.com/characters/900000002');
  const ode = await player('odessa', 'https://www.dndbeyond.com/characters/' + OID);
  await patch(cor.cid, { verified: true, visibility: 'public' }); await patch(pip.cid, { verified: true, visibility: 'party' });
  await patch(ode.cid, { verified: true, visibility: 'party' });

  // ── A campaign member sees the Party view ──
  await gear(pip);
  ok('Pip (verified in Saltreach Crossing) on his own sheet: Character / Party at the top of Gear', await seg(pip));
  const before = await party(pip);
  ok('Party: Pip\'s card first, then Corwin\'s and Odessa\'s, read-only', (await pip.evaluate(() => document.querySelector('.partycard').dataset.ch)) === pip.cid
    && !!before[cor.cid] && !!before[ode.cid] && !(await pip.$('.partycard button')), Object.keys(before));
  ok('…each with their own items (Corwin\'s and Odessa\'s sheets opened one by one)', before[cor.cid].length > 5 && before[ode.cid].length > 0 && daggers(before[cor.cid]) > 0, { cor: before[cor.cid], ode: before[ode.cid] });
  const total = daggers(before[cor.cid]) + daggers(before[pip.cid]), c0 = daggers(before[cor.cid]);

  // ── A given Dagger shows once ──
  const g = await api('/api/gifts', { method: 'POST', headers: { Authorization: cor.tok }, body: JSON.stringify({ from: cor.cid, to: pip.cid, src: DAGGER, qty: 1 }) });
  const gid = ((g.j || {}).gift || {}).id;
  const a = gid ? await api('/api/gifts/' + gid + '/accept', { method: 'POST', headers: { Authorization: pip.tok } }) : { s: 0 };
  ok('(set-up: Corwin gives Pip a Dagger, Pip accepts)', g.s === 200 && a.s === 200, { g, a });
  await gear(pip);   // (his sheet adds the accepted gift, §11 giftsSettle, and saves it)
  const after = await party(pip);
  ok('a given Dagger shows once: on Pip\'s card "From Corwin Tidewell", one fewer on Corwin\'s, the same total',
    after[pip.cid].filter(r => /Dagger/.test(r) && /From Corwin Tidewell/.test(r)).length === 1 && daggers(after[cor.cid]) === c0 - 1
    && daggers(after[cor.cid]) + daggers(after[pip.cid]) === total, { before, after });
  await pip.screenshot({ path: watch.shot('e2e-partyinv-pip-390.png'), fullPage: true });
  ok('(Pip\'s gift reached his play record)', await watch.poll(pip, async () => { const r = await window.SHEET.pb.collection('play').getFirstListItem('character = "' + window.SHEET.character.id + '"'); return Object.keys(r.state.addm || {}).some(k => /^add-g/.test(k)); }));
  await gear(cor);
  const fromCor = await party(cor);
  ok('…and the same from Corwin\'s sheet (Pip\'s tracker from the server)', fromCor[pip.cid].filter(r => /Dagger/.test(r) && /From Corwin Tidewell/.test(r)).length === 1
    && daggers(fromCor[cor.cid]) === c0 - 1, fromCor);
  await gear(pip, cor.path);
  ok('Pip on Corwin\'s sheet: the switch shows too', await seg(pip));

  // ── Nobody else ──
  const out = await player('outsider');
  await gear(out, cor.path);
  ok('an outsider on Corwin\'s Public sheet: no switch', !(await seg(out)) && !(await out.evaluate(() => partyMay())));
  let r = await reads(out.tok); ok('…and the reads give the outsider nothing', r.chars === 0 && r.plays === 0 && r.gifts === 404 && r.sheet === 404, r);
  const kes = await player('kestra', 'https://www.dndbeyond.com/characters/900000003');
  await patch(kes.cid, { verified: true, campaign: '900299999', visibility: 'party' });
  await gear(kes, cor.path);
  ok('a member of another campaign on Corwin\'s sheet: no switch', !(await seg(kes)) && !(await kes.evaluate(() => partyMay())));
  r = await reads(kes.tok); ok('…and the reads give them nothing of Saltreach Crossing', r.chars === 0 && r.plays === 0 && r.gifts === 404 && r.sheet === 404, r);
  await kes.screenshot({ path: watch.shot('e2e-partyinv-other-390.png') });

  // a board tablet and a spectator board on Corwin's table (he runs it), let in as Allow would (screenjoin.py)
  const t = await api('/api/tables', { method: 'POST', headers: { Authorization: cor.tok }, body: JSON.stringify({ name: 'Party view ' + R, dm: true }) });
  const T = ((t.j || {}).table || {}).id;
  await api('/api/tables/join', { method: 'POST', headers: { Authorization: cor.tok }, body: JSON.stringify({ code: t.j.code, character: cor.cid }) });
  await api('/api/board/open', { method: 'POST', headers: { Authorization: cor.tok }, body: JSON.stringify({ table: T }) });
  const guest = async (kind, n) => {
    const l = await api('/api/board/link', { method: 'POST', headers: { Authorization: cor.tok }, body: JSON.stringify({ table: T, kind }) });
    const xff = { 'X-Forwarded-For': '10.251.' + R.slice(-2) + '.' + n };
    const j = await api('/api/board/join', { method: 'POST', headers: xff, body: JSON.stringify({ code: l.j.code }) });
    const h = createHash('sha256').update('board-wait:' + j.j.wait).digest('hex');
    const w = await api('/api/collections/board_guests/records?filter=' + encodeURIComponent('ticket="' + h + '"'), { headers: { Authorization: su } });
    await api('/api/collections/board_guests/records/' + w.j.items[0].id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ allowed: true }) });
    return (await api('/api/board/join/wait', { method: 'POST', headers: xff, body: JSON.stringify({ wait: j.j.wait }) })).j;
  };
  for (const [name, kind, n] of [['a board tablet', '', 7], ['a spectator board', 'spectator', 8]]) {
    const s = await guest(kind, n).catch(e => ({ err: String(e) }));
    ok('(set-up: ' + name + ' on Corwin\'s table)', !!(s && s.token), s);
    if (!s || !s.token) continue;
    r = await reads(s.token); ok(name + ': the reads give nothing (gifts 403)', r.chars === 0 && r.plays === 0 && r.gifts === 403 && r.sheet !== 200, r);
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    await ctx.addInitScript(a => localStorage.setItem('pocketbase_auth', JSON.stringify(a)), { token: s.token, record: s.record });
    await p.goto(B + cor.path); await p.waitForLoadState('networkidle');
    ok(name + ' opening Corwin\'s sheet: no Character / Party switch', !(await p.$('.gearside')) && !(await p.$('.partycard')));
    await ctx.close();
  }

  const bad = [cor.errs, pip.errs, ode.errs, out.errs, kes.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length);
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; }).finally(() => { try { fs.unlinkSync(OFILE); } catch (_) {} process.exit(); });
