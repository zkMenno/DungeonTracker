// The DM screen's Overview party (#357 B2; web/dm.js loadOverview, ovPartyCard): every seated character's HP bar and
// numbers, temp HP, AC, conditions and concentration, from the board's party summary (server/pb_hooks/board_hooks.js
// partyToBoard) and, for the DM only, the seats' AC from POST /api/board/open (#347). Why: the Overview is the DM's
// glance mid-fight, so it has to follow a player's sheet live, and it must not open anything new to the players: a
// second player's account still gets no AC from the board and nothing the summary didn't hold before (REVIEW.md R5).
// The DM (laptop) makes a code table and opens the DM screen before any board exists: the board is made then. Pip's
// player (phone) and Corwin's player (laptop) join with the code. Pip's sheet takes 4 damage, 5 temp HP, Poisoned and
// concentrates on Bless: the DM's Overview shows each within a few seconds, without a reload. Screens of the Overview
// with the party at 390 and 1280 go to $OUT (dmoverview-*.png). Also: a code table's campaign picture on its players'
// sheets (#554, tablepic-*.png) and an Only me sheet's Overview row (#569).
// Run: node tools/test/web/e2e-dmoverview.js [server URL], or bash tools/verify.sh e2e-dmoverview.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = (email, view, touch) => watch.make(b, email, view, touch, { colorScheme: 'dark', reducedMotion: 'reduce' });
  const { call } = watch;
  const player = async (email, id, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); p.cid = await p.evaluate(() => window.SHEET.character.id);
    await p.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
    // the sheet's D&D Beyond data reaches the server record a moment after the sheet shows; the board's summary is
    // worked out from that record, so wait for it (a state; once it was still {} when the seat was taken: "1 of 1 HP")
    const su = await watch.su(B);
    for (let i = 0; i < 150; i++) { const r = await fetch(B + '/api/collections/characters/records/' + p.cid + '?fields=data.name', { headers: { Authorization: su } }).then(x => x.json()).catch(() => ({}));
      if (r.data && r.data.name) break; await new Promise(f => setTimeout(f, 100)); }
    return p;
  };
  const a = await player('dov1' + t + '@example.test', 900000002, { width: 390, height: 844 }, true);   // Pip
  const h = await player('dov2' + t + '@example.test', 900000001, { width: 1280, height: 800 });        // Corwin

  const d = await make('dovd' + t + '@example.test', { width: 1280, height: 900 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Overview night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmoparty');
  // loadOverview() creates the board via POST /api/board/open and then repaints #dmoparty from the loading placeholder;
  // wait for that state before checking the board and empty-table text (#515)
  await watch.until(d, () => !document.querySelector('#dmoparty p.muted[role="status"]'));
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  const tid = await d.evaluate(() => location.pathname && (document.querySelector('.dmhead a[href^="/board/"]').getAttribute('href').split('/').pop()));
  { const su = await watch.su(B), r = await fetch(B + '/api/collections/boards/records?filter=' + encodeURIComponent("table='" + tid + "'"), { headers: { Authorization: su } }).then(x => x.json());
    ok('opening the DM screen made the table\'s board (Menno\'s 1a)', (r.items || []).length === 1, r.items && r.items.length); }
  ok('no one seated yet: the Overview says so', await d.evaluate(() => /Nobody at the table yet/.test(document.querySelector('#dmoparty').textContent)), await d.evaluate(() => document.querySelector('#dmoparty').textContent));

  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0])); await watch.saved(p);
  }
  const rowOf = n => d.evaluate(n => { const r = [...document.querySelectorAll('#dmoparty .dmoprow')].find(x => x.querySelector('.dmopn').textContent.includes(n)); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; }, n);
  await d.waitForFunction(() => document.querySelectorAll('#dmoparty .dmoprow').length === 2, null, { timeout: 15000 }).catch(() => {});
  const pipAc = await a.evaluate(() => +D.ac), pipMax = await a.evaluate(() => +D.hpMax), hp0 = await a.evaluate(() => S.hp);
  const r1 = await rowOf('Pip');
  ok('…and the join code went to its one row, without a reload (#1236)', await d.evaluate(() => !!document.querySelector('#dmoparty .dmopl + .dmcode.sm')));
  ok('both players seated: a row each, without a reload', await d.evaluate(() => document.querySelectorAll('#dmoparty .dmoprow').length) === 2 && !!await rowOf('Corwin'));
  ok('Pip\'s row: HP of max and AC (the sheet\'s own numbers)', r1 && r1.includes(hp0 + ' of ' + pipMax + ' HP') && r1.includes('AC ' + pipAc), { r1, hp0, pipMax, pipAc });
  ok('a code table\'s rows are plain rows (no sheet the DM may open)', await d.evaluate(() => !document.querySelector('#dmoparty a')));

  // Pip's sheet changes: 4 damage, 5 temp HP, Poisoned, concentrating on Bless; the Overview follows live. The DM is
  // on the Combat tab meanwhile (a hidden tab's update waits), then comes back to the Overview
  await dmTab(d, 'combat');
  const t0 = Date.now();
  await a.evaluate(() => { S.hp = Math.max(0, S.hp - 4); S.temp = 5; S.cond = Object.assign({}, S.cond, { Poisoned: true }); S.conc = 'Bless'; save(); }); await watch.saved(a);
  await d.waitForFunction(() => document.querySelector('[data-dmtab=combat]').getAttribute('aria-selected') === 'true');
  { const su = await watch.su(B);   // the board's summary holds the change (a state, not a pause), while Combat shows
    for (let i = 0; i < 80; i++) { const r = await fetch(B + '/api/collections/boards/records?filter=' + encodeURIComponent("table='" + tid + "'"), { headers: { Authorization: su } }).then(x => x.json());
      if (((r.items || [])[0] || {}).party && r.items[0].party.some(x => x.id === a.cid && x.temp === 5)) break; await new Promise(f => setTimeout(f, 100)); } }
  await dmTab(d, 'overview');
  const seen = await d.waitForFunction(w => { const r = [...document.querySelectorAll('#dmoparty .dmoprow')].find(x => /Pip/.test(x.textContent)); const s = r ? r.textContent : '';
    return s.includes(w + ' of ') && /\+5 temp/.test(s) && /Poisoned/.test(s) && /Concentrating on Bless/.test(s); }, hp0 - 4, { timeout: 8000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('Pip\'s damage, temp HP, Poisoned and Bless show on the Overview, live (' + seen + ' ms)', seen >= 0, await rowOf('Pip'));
  ok('…the HP bar is shorter, not wider (scaleX under 1)', await d.evaluate(() => { const r = [...document.querySelectorAll('#dmoparty .dmoprow')].find(x => /Pip/.test(x.textContent)); const m = /scaleX\(([\d.]+)\)/.exec(r.querySelector('.dmopbar span').getAttribute('style')); return m && +m[1] < 1 && +m[1] > 0; }));
  await d.screenshot({ path: watch.shot('dmoverview-1280-dark.png') });
  await d.setViewportSize({ width: 390, height: 844 }); await d.evaluate(() => scrollTo(0, 0));
  await d.screenshot({ path: watch.shot('dmoverview-390-dark.png'), fullPage: true });
  ok('390 px: nothing sideways', await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await d.setViewportSize({ width: 1280, height: 900 });

  // R5: a second account (Corwin's player, seated here) gets nothing new: no AC from the board route, no AC in the
  // summary it can read; the DM's open does carry them
  const ho = await call(h, '/api/board/open', { table: tid });
  ok('R5: Corwin\'s player opens the board: no AC map in the answer', ho.s === 200 && !('acs' in (ho.j || {})), { s: ho.s, keys: Object.keys(ho.j || {}) });
  const seats = (ho.j && ho.j.board && ho.j.board.party) || [];
  ok('R5: …and the party summary he reads holds only what it held before (no AC, no sheet data)', seats.length === 2 && seats.every(x => Object.keys(x).every(k => ['id', 'n', 'pic', 'av', 'hp', 'max', 'temp', 'cond', 'conc', 'st', 'tm'].includes(k))), seats.map(x => Object.keys(x)));
  const dov = await call(d, '/api/board/open', { table: tid });
  ok('…while the DM\'s open answers with the seats\' AC', dov.s === 200 && dov.j.acs && dov.j.acs[a.cid] === pipAc, dov.j && dov.j.acs);
  const stranger = await make('dovx' + t + '@example.test', { width: 800, height: 600 });
  const so = await call(stranger, '/api/board/open', { table: tid });
  ok('R5: an account not at the table: the same 404 as before', so.s === 404, so.s);

  // #554: the DM hangs a campaign picture on this code table (POST /api/board/map/campimg, a canvas photo made on the DM's
  // page). Pip's and Corwin's players have no campaign card at a code table, so their sheet's Rolls card shows it as a
  // banner under the table's name (390 px dark on Pip's phone, 1280 px light on Corwin's laptop); the stranger, not at
  // the table, can't read it; when the DM removes it, the sheet drops it the next time the page shows
  const hang = await d.evaluate(async t => { const c = document.createElement('canvas'); c.width = 1200; c.height = 500; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 1200, 500); gr.addColorStop(0, '#2b4a3a'); gr.addColorStop(1, '#c9a45a'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 500);
    const f = new FormData(); f.append('file', await new Promise(r => c.toBlob(r, 'image/jpeg', .9)), 'camp.jpg');
    const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return (await fetch('/api/board/map/campimg/' + t, { method: 'POST', headers: { Authorization: tk }, body: f })).status; }, tid);
  ok('#554: the DM hangs a campaign picture on the code table', hang === 200, hang);
  const pic = p => p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); })
    .then(() => p.waitForFunction(() => { const i = document.querySelector('#srpanel .srpic'); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 })).then(() => true, () => false);
  for (const p of [a, h]) for (const s of ['#privnudge [data-pv=later]', '#verifynudge [data-vn=later]']) if (await p.$(s)) await p.click(s);   // the two cards would cover the shots (sharing first, then Verify: #1236)
  ok('#554: Pip\'s sheet (390 px) shows it under the table\'s name on the Rolls card', await pic(a));
  await a.locator('#srpanel').screenshot({ path: watch.shot('tablepic-sheet-390-dark.png') });
  await h.emulateMedia({ colorScheme: 'light' });
  ok('#554: …and Corwin\'s (1280 px)', await pic(h));
  ok('#554: …with a description naming the table', /campaign picture of Overview night/i.test(await h.getAttribute('#srpanel .srpic', 'alt') || ''));
  ok('#554: …nothing runs sideways on the phone', await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await h.locator('#srpanel').screenshot({ path: watch.shot('tablepic-sheet-1280-light.png') });
  await h.emulateMedia({ colorScheme: 'dark' }); await h.locator('#srpanel').screenshot({ path: watch.shot('tablepic-sheet-1280-dark.png') });
  await a.emulateMedia({ colorScheme: 'light' }); await a.locator('#srpanel').screenshot({ path: watch.shot('tablepic-sheet-390-light.png') }); await a.emulateMedia({ colorScheme: 'dark' });
  const sl = await call(stranger, '/api/collections/table_pics/records?filter=' + encodeURIComponent('table="' + tid + '"'));
  ok('#554: the stranger (not at the table) can\'t read it', !((sl.j && sl.j.items) || []).length, sl);
  const drop = await d.evaluate(async t => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return (await fetch('/api/board/map/campimg/' + t, { method: 'DELETE', headers: { Authorization: tk } })).status; }, tid);
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok('#554: the DM removes it: gone from Pip\'s sheet when it shows again', drop === 200 && await a.waitForFunction(() => !document.querySelector('#srpanel .srpic'), null, { timeout: 8000 }).then(() => true, () => false), drop);

  // a new join code reads the table again: the Overview must keep following the sheets after it (#1236)
  await dmTab(d, 'settings'); await d.click('#dmnewcode'); await d.click('#dmaskyes'); await watch.until(d, c => { const n = document.querySelector('.dmtable code'); return !!n && n.textContent !== c; }, code); await dmTab(d, 'overview');
  const hpC = await a.evaluate(() => { S.hp = Math.max(1, S.hp - 3); save(); return S.hp; }); await watch.saved(a);
  ok('after New code a player\'s HP still comes in live', await watch.until(d, h => [...document.querySelectorAll('#dmoparty .dmoprow')].some(x => /Pip/.test(x.textContent) && x.textContent.includes(h + ' of ')), hpC, 8000), await rowOf('Pip'));

  // the same after a look at the list of campaigns
  await watch.toList(d); await d.click('#dmgo-' + tid); await d.waitForSelector('#dmoparty .dmopl');
  const hpL = await a.evaluate(() => { S.hp = Math.max(1, S.hp - 3); save(); return S.hp; }); await watch.saved(a);
  ok('…and after All campaigns and back (#1297)', await watch.until(d, h => [...document.querySelectorAll('#dmoparty .dmoprow')].some(x => /Pip/.test(x.textContent) && x.textContent.includes(h + ' of ')), hpL, 8000), await rowOf('Pip'));

  // #569: Corwin's player sets his sheet to Only me. The board's seat then holds only his name (#369), so the Overview
  // says his sheet isn't shared instead of a made-up "0 of 1 HP" with an empty bar
  await h.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'private' }) }); });
  await d.waitForFunction(() => { const r = [...document.querySelectorAll('#dmoparty .dmoprow')].find(x => /Corwin/.test(x.textContent)); return r && /no HP here/.test(r.textContent); }, null, { timeout: 8000 }).catch(() => {});
  const rp = await rowOf('Corwin');
  ok('#569: an Only me sheet\'s row says so and what the player taps, with no HP numbers or bar', rp && /no HP here/.test(rp) && !/ of \d+ HP/.test(rp) && await d.evaluate(() => { const r = [...document.querySelectorAll('#dmoparty .dmoprow')].find(x => /Corwin/.test(x.textContent)); return !r.querySelector('.dmopbar'); }), rp);
  await d.screenshot({ path: watch.shot('dmoverview-private-1280-dark.png') });

  for (const [n, p] of [['Pip', a], ['Corwin', h], ['DM', d], ['stranger', stranger]]) ok(n + ': no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
