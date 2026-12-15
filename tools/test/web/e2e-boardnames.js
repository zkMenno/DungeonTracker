// Token names on the map-mode board (#291 job 2; Menno 19 Nov: a creature alone is just its name, two or more are
// numbered (Goblin 1, Goblin 2), a nickname is never renumbered; the DM renames any token, a player their own
// character and own summons). Code: web/dm-foes-fight.js deployType (the DM screen's enemy names), server/pb_hooks/
// board_fx.js numberSummons (summons), POST /api/board/name in board.pb.js, the token pop's ✎ in web/board.js.
// Why: at the table everyone calls an enemy by the name on the board, so the DM screen and every board must agree.
// The DM (laptop) makes a code table; Pip's player (a phone, touch) and Corwin's player (a laptop) join. The DM puts one
// goblin in the fight ("Goblin"), then two more: Goblin 1–3 on the DM screen. Pip casts Find Familiar (an owl: "Owl"),
// Corwin too: Owl 1 and Owl 2 on every board. The DM places the goblins and renames Goblin 2 "Grik" from its token pop:
// the DM screen and Pip's board say Grik. A fourth goblin takes the free number (Goblin 2). Pip renames their owl
// "Hoot" from the pop; Corwin gets no ✎ on it and the route refuses him. Pip names their own token "Pip the Bold" on the
// board (the sheet keeps its name), and clearing it puts the sheet's name back. Screenshots: phone 390 × 844 (the pop
// renaming) and laptop 1280 × 800, light and dark (boardnames-*.png in $OUT).
// Run: node tools/test/web/e2e-boardnames.js [server URL], or through bash tools/verify.sh e2e-boardnames.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  // the earlier board tests of a long run on one server use up most of 127.0.0.1's 240 /api/board/ calls a minute, and
  // the renames here then got 429s (#337): saving the rate limits unchanged resets PocketBase's per-address counters
  // (as boardhosttest, jointest and feedbacktest do)
  { const su = await watch.su(B), H = { 'content-type': 'application/json', Authorization: su };
    const cur = await (await fetch(B + '/api/settings', { headers: H })).json();
    await fetch(B + '/api/settings', { method: 'PATCH', headers: H, body: JSON.stringify({ rateLimits: cur.rateLimits }) }); }
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = (email, view, touch) => watch.make(b, email, view, touch, { extraHTTPHeaders: watch.OWN });
  const player = async (email, link, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.name = await p.evaluate(() => DATA.name); return p;
  };
  const a = await player('bn1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true);   // Pip, phone
  const h = await player('bn2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 });       // Corwin, laptop
  const d = await make('bnd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Name night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmfoes', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  }
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await h.evaluate(id => SR.table && SR.table.id === id, tid), tid);
  const { call } = watch;

  // ── The DM screen: one goblin, then two more ──
  await d.click('#foenew'); await d.waitForSelector('#foename');
  await d.fill('#foename', 'Goblin'); await d.fill('#foeac', '15'); await d.fill('#foehp', '7'); await d.fill('#foean0', 'Scimitar'); await d.fill('#foeah0', '4'); await d.fill('#foead0', '1d6+2');
  await d.click('#foesave'); await d.waitForSelector('[data-foeadd]');
  const names = () => d.evaluate(() => [...document.querySelectorAll('.foerow .foename')].map(x => x.textContent));
  await d.click('[data-foeadd]'); await d.waitForSelector('.foerow');
  ok('one goblin in the fight is just "Goblin"', JSON.stringify(await names()) === '["Goblin"]', await names());
  await d.click('[data-foeup]'); await d.click('[data-foeadd]');
  await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3);
  ok('two more: the first becomes Goblin 1, the new ones Goblin 2 and 3', JSON.stringify(await names()) === '["Goblin 1","Goblin 2","Goblin 3"]', await names());
  const fight = async () => (await call(d, '/api/foes/fight?table=' + tid)).j.fight;

  // the DM screen sends the fight to the server in the background: wait until it's there, by its state
  await watch.poll(d, async tid => { const r = await fetch('/api/foes/fight?table=' + tid, { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }); const j = await r.json().catch(() => ({})); return !!(j.fight && j.fight.copies && j.fight.copies.length === 3); }, tid);
  ok('the DM screen saved the fight to the server', ((await fight()) || { copies: [] }).copies.length === 3, await fight());

  // ── The board: the DM places the goblins; two familiars (owls) ──
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await ready(d);
  // since #864 the tray groups two or more copies of one type ("Goblin ×3"); its ▾ shows the members
  await d.waitForSelector('#btray .btitem.grp.foe', { timeout: 10000 }).catch(() => {});
  ok('the board\'s tray groups them as Goblin ×3', ((await d.$eval('#btray .btitem.grp.foe', e => e.textContent).catch(() => '')) || '').trim() === 'Goblin ×3', await d.textContent('#btray'));
  await d.click('#btray .btgrp [data-gopen^="t:"]');
  await d.waitForFunction(() => document.querySelectorAll('#btray .btitem.foe[data-place="f"]').length === 3, null, { timeout: 10000 }).catch(() => {});
  ok('the board\'s tray offers Goblin 1–3', JSON.stringify(await d.$$eval('#btray .btitem.foe[data-place="f"]', e => e.map(x => x.textContent).sort())) === '["Goblin 1","Goblin 2","Goblin 3"]', await d.textContent('#btray'));
  const copies = (await fight()).copies;
  ok('the DM places the three goblins side by side', (await call(d, '/api/board/layout', { table: tid, place: copies.map((c, i) => ({ k: 'f', id: c.id, x: 2 + i * 2, y: 4, sz: 1, sp: 6 })) })).s === 200);
  await d.waitForFunction(() => document.querySelectorAll('#btokens .btok').length === 3);
  for (const p of [a, h]) { await p.goto(B + '/board/' + tid); await p.waitForSelector('#bbar'); await ready(p); }
  const fx = (p, by, x) => call(p, '/api/board/fx', { table: tid, op: 'place', fx: { sp: 'Find Familiar', by, sh: 'sphere', a: 1, x, y: 1 }, summons: [{ n: 'Owl', ic: 'owl', x, y: 1 }] });
  ok('Pip casts Find Familiar: an owl on the board', (await fx(a, a.cid, 2)).s === 200);
  const tokNames = p => p.evaluate(() => BOARD.state().tokens.map(t => t.name).sort());
  await h.waitForFunction(() => BOARD.state().tokens.some(t => t.name === 'Owl'), null, { timeout: 3000 }).catch(() => {});
  ok('…alone, it\'s just "Owl" (on Corwin\'s board)', (await tokNames(h)).includes('Owl'), await tokNames(h));
  ok('Corwin casts it too', (await fx(h, h.cid, 4)).s === 200);
  await a.waitForFunction(() => BOARD.state().tokens.filter(t => /^Owl \d$/.test(t.name)).length === 2, null, { timeout: 3000 }).catch(() => {});
  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h]]) {
    const l = await tokNames(p);
    ok('every board: Goblin 1–3 and Owl 1–2 (' + n + ')', ['Goblin 1', 'Goblin 2', 'Goblin 3', 'Owl 1', 'Owl 2'].every(x => l.includes(x)) && !l.includes('Owl'), l);
  }

  // ── The DM renames Goblin 2 from its pop ──
  const tokenOf = (p, name) => p.evaluate(n => { const t = BOARD.state().tokens.find(x => x.name === n); return t && t.id; }, name);
  const g2 = await tokenOf(d, 'Goblin 2');
  await d.click('#btokens .btok[data-id="' + g2 + '"]'); await d.waitForSelector('#bpop:not([hidden]) [data-act="rename"]');
  await d.click('#bpop [data-act="rename"]'); await d.fill('#bpname', 'Grik'); await d.click('#bpop [data-act="namesave"]');
  await a.waitForFunction(() => BOARD.state().tokens.some(t => t.name === 'Grik'), null, { timeout: 3000 }).catch(() => {});
  ok('the DM renames Goblin 2 "Grik": Pip\'s board says Grik', (await tokNames(a)).includes('Grik') && !(await tokNames(a)).includes('Goblin 2'), await tokNames(a));
  ok('…and so does the DM\'s fight (the DM screen)', (await fight()).copies.some(c => c.id === g2 && c.name === 'Grik'));
  await d.click('#bpop [data-act="closepop"]');
  ok('a player can\'t rename an enemy (no board route for it)', (await call(a, '/api/board/name', { table: tid, id: g2, n: 'Bob' })).s === 400);
  // a fourth goblin from the DM screen: the free number
  await d.goto(B + '/dm.html#combat'); await d.waitForSelector('[data-foeadd]');
  await d.click('[data-foedn]'); await d.click('[data-foedn]'); await d.click('[data-foeadd]');
  await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 4);
  ok('a fourth goblin takes the free number, and Grik keeps his name', JSON.stringify((await names()).slice().sort()) === '["Goblin 1","Goblin 2","Goblin 3","Grik"]', await names());

  // ── Pip renames their owl; Corwin can't ──
  const pipOwl = await a.evaluate(cid => { const t = BOARD.state().tokens.find(x => x.k === 's' && x.of === cid); return t && t.id; }, a.cid);
  await a.click('#btokens .btok[data-id="' + pipOwl + '"]'); await a.waitForSelector('#bpop:not([hidden]) [data-act="rename"]');
  await a.click('#bpop [data-act="rename"]'); await a.fill('#bpname', 'Hoot');
  { const f2 = watch.shot('boardnames-phone-390-rename-light.png'); await a.screenshot({ path: f2 }); console.log('screenshot: ' + f2); }
  await a.press('#bpname', 'Enter');
  // #553: first the save (the server has the name), then the live update on Corwin's board, each waited for on its
  // own, so a slow save under load isn't read as a lost update (3 s for both had run out in a full suite)
  const saved = await watch.poll(a, ([tid, id]) => fetch('/api/board/open', { method: 'POST', headers: { 'content-type': 'application/json',
    Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token }, body: JSON.stringify({ table: tid }) }).then(r => r.json())
    .then(j => j.board.tokens.some(t => t.id === id && t.n === 'Hoot')), [tid, pipOwl]);   // stored as n (board.pb.js /api/board/name)
  const shown = await watch.until(h, () => BOARD.state().tokens.some(t => t.name === 'Hoot'), null, 5000);
  ok('Pip renames their own owl "Hoot" (Enter saves): Corwin\'s board says Hoot', saved && shown, { saved, shown, names: await tokNames(h) });
  await h.click('#btokens .btok[data-id="' + pipOwl + '"]'); await h.waitForSelector('#bpop:not([hidden])');
  ok('Corwin\'s pop on Pip\'s owl has no ✎', !(await h.$('#bpop [data-act="rename"]')));
  await h.click('#bpop [data-act="closepop"]');
  const r1 = await call(h, '/api/board/name', { table: tid, id: pipOwl, n: 'Dinner' });
  ok('…and the server refuses Corwin renaming it (400)', r1.s === 400 && /Only the DM/.test(r1.j.message), r1);
  ok('a summon\'s name can\'t be cleared', (await call(a, '/api/board/name', { table: tid, id: pipOwl, n: '  ' })).s === 400);

  // ── Pip's own character: placed by the DM, renamed on the board only ──
  await d.goto(B + '/board/' + tid); await ready(d);
  ok('the DM places Pip', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 6, y: 3, sz: 1, sp: 6 }] })).s === 200);
  ok('Corwin can\'t rename Pip (400)', (await call(h, '/api/board/name', { table: tid, id: a.cid, n: 'Pipsqueak' })).s === 400);
  ok('Pip names their token "Pip the Bold <b>"', (await call(a, '/api/board/name', { table: tid, id: a.cid, n: 'Pip the Bold <b>' })).s === 200);
  await d.waitForFunction(() => BOARD.state().tokens.some(t => /^Pip the Bold/.test(t.name)), null, { timeout: 3000 }).catch(() => {});
  ok('…the DM\'s board shows it, "<" made harmless', (await tokNames(d)).includes('Pip the Bold ‹b>'), await tokNames(d));
  ok('…a size change by the DM keeps it', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 6, y: 3, sz: 2, sp: 6 }] })).j.board.tokens.find(x => x.id === a.cid).n === 'Pip the Bold ‹b>');
  ok('…the sheet keeps its own name', (await call(a, '/api/collections/characters/records/' + a.cid)).j.name !== 'Pip the Bold ‹b>');
  ok('clearing it puts the sheet\'s name back', (await call(a, '/api/board/name', { table: tid, id: a.cid, n: '' })).j.board.tokens.find(x => x.id === a.cid).n === undefined);
  ok('the DM renames anyone: Corwin\'s owl', (await call(d, '/api/board/name', { table: tid, id: await a.evaluate(cid => BOARD.state().tokens.find(x => x.k === 's' && x.of !== cid).id, a.cid), n: 'Owlbert' })).s === 200);
  ok('an outsider gets 404', (await (async () => { const x = await make('bno' + t + '@example.test', { width: 800, height: 600 }); const r = await call(x, '/api/board/name', { table: tid, id: a.cid, n: 'x' }); await x.ctx.close(); return r.s; })()) === 404);

  // ── Screenshots: laptop and phone, light and dark ──
  const shots = [], settled = p => p.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'));
  for (const [p, name, size] of [[d, 'dm-1280', { width: 1280, height: 800 }], [a, 'phone-390', { width: 390, height: 844 }]]) {
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await ready(p); await settled(p);
      await watch.tool(p, '[data-act="all"]'); await settled(p);
      const f2 = watch.shot('boardnames-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f2 }); shots.push(f2);
    }
  }
  console.log('screenshots: ' + shots.join(' '));
  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
