// The DM changes a player's HP from the map board (#252; POST /api/board/hp, server/pb_hooks/board_hooks.js dmHp;
// web/board.js dmChange). Why: the change is only worth having if the player's own open sheet shows it at once (the
// table looks at it) and never loses it: the next save from that sheet must merge it, not put the old HP back. That
// is the sheet's field-time merge (src/engine/03-play-state.js), so this runs the real sheet in a browser.
// The DM (laptop) makes a code table; Pip's player (a phone) joins with the code and keeps the sheet open. The DM
// places Pip on the board and, from the board page, deals 7 damage: Pip's sheet shows HP 7 lower within a second.
// Pip's player then spends a gold piece on the sheet (a save of their own): the server still holds the DM's HP, and so
// does the sheet. Then a Poisoned from the DM shows on the sheet the same way.
// Run: node tools/test/web/e2e-boardhp.js [server URL], or through bash tools/verify.sh e2e-boardhp.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bhp1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('bhpd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'HP night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000 });
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);
  await watch.saved(a);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  ok('the DM places Pip on the board', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 3, y: 2 }] })).s === 200);
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  const serverHp = async () => (await call(a, '/api/collections/play/records?filter=' + encodeURIComponent('character="' + a.cid + '"'))).j.items[0].state;

  // ── 7 damage from the DM's board ──
  const hp0 = await a.evaluate(() => S.hp);
  const t0 = Date.now();
  const r = await d.evaluate(async ([tid, cid]) => { try { return { ok: true, r: await (new PocketBase(location.origin)).send('/api/board/hp', { method: 'POST', body: { table: tid, character: cid, delta: -7 } }) }; } catch (e) { return { ok: false, s: e.status }; } }, [tid, a.cid]);
  ok('the DM\'s board deals Pip 7 damage (the server answers with the new HP)', r.ok && r.r.hp === hp0 - 7, { hp0, r });
  const seen = await a.waitForFunction(h => S.hp === h, hp0 - 7, { timeout: 3000 }).then(() => Date.now() - t0).catch(() => -1);
  ok('Pip\'s open sheet shows it within a second (' + seen + ' ms)', seen >= 0 && seen <= 1000, { ms: seen, hp: await a.evaluate(() => S.hp) });
  const shown = await a.evaluate(() => document.querySelector('#vitals').textContent);
  ok('…on the sheet\'s HP tile too', shown.includes(String(hp0 - 7)), shown.slice(0, 120));

  // ── Pip's own next save keeps it ──
  await a.evaluate(() => { S.coins.gp = (+S.coins.gp || 0) + 1; save(); }); await watch.saved(a);
  const st = await serverHp();
  ok('after Pip\'s own next save the server still holds the DM\'s HP', st.hp === hp0 - 7 && st.coins && st.coins.gp >= 1, { hp: st.hp });
  ok('…and so does the sheet', await a.evaluate(h => S.hp === h, hp0 - 7));

  // ── A condition the same way ──
  const t1 = Date.now();
  await d.evaluate(async ([tid, cid]) => (new PocketBase(location.origin)).send('/api/board/hp', { method: 'POST', body: { table: tid, character: cid, cond: { n: 'Poisoned', on: true } } }), [tid, a.cid]);
  const seenC = await a.waitForFunction(() => !!(S.cond && S.cond.Poisoned), null, { timeout: 3000 }).then(() => Date.now() - t1).catch(() => -1);
  ok('the DM\'s Poisoned shows on Pip\'s sheet within a second (' + seenC + ' ms)', seenC >= 0 && seenC <= 1000, seenC);
  await a.screenshot({ path: watch.shot('boardhp-sheet-after-dm.png') });

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
