// The board's "Players see" row for an enemy offers what DM Tools does (#1034; web/board.js visRow, levelOf): Hidden,
// Name only, Down only, Bloodied, HP bar. Why: the board had no Down only, so an enemy set to it in DM Tools showed as
// Bloodied here, and a tap on Bloodied didn't bring the mark back (the copy's hb stayed).
//   The DM's board, a player's board, one goblin at 2 of 7 HP; the fight's own switch (hb for all) takes Bloodied off the row.
// Run: node tools/test/web/e2e-boardvis.js [server URL], or through bash tools/verify.sh e2e-boardvis.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'bvd' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    const code = await watch.codeTable(d, 'What players see');
    const p = await watch.make(b, 'bvp' + t + '@example.test', { width: 390, height: 844 }, true, opts);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(p, code);
    const fight = (copy, all) => Object.assign({ types: { gob1: { id: 'gob1', name: 'Goblin', ac: 13, hp: 7, kind: 'Small humanoid', atk: [] } }, copies: [Object.assign({ id: 'bvgob1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 2, cond: [] }, copy)], num: { gob1: 1 } }, all);
    const save = async f => { const v = (await d.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return (await fetch('/api/foes/fight?table=' + id, { headers: { Authorization: tk } })).json(); }, tid)).v; return (await call(d, '/api/foes/fight', { table: tid, fight: f, v })).s; };
    const copy = () => d.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, c = (await (await fetch('/api/foes/fight?table=' + id, { headers: { Authorization: tk } })).json()).fight.copies[0]; return { vis: c.vis || '', hb: !!c.hb }; }, tid);
    ok('(set-up) the goblin at 2 of 7 HP, Down only as DM Tools sets it (hb)', await save(fight({ hb: true })) === 200);
    await call(d, '/api/board/open', { table: tid });
    ok('(set-up) on the map', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'f', id: 'bvgob1', x: 5, y: 3, sz: 1, sp: 6 }] })).s === 200);
    for (const q of [d, p]) { await q.goto(B + '/board/' + tid); await q.waitForFunction(() => document.body.classList.contains('ready')); }
    const row = () => d.evaluate(() => [...document.querySelectorAll('#bpop [data-act="vis"]')].map(x => (x.getAttribute('aria-pressed') === 'true' ? '*' : '') + x.dataset.v).join(' '));
    const rowIs = (want, ms) => until(d, w => [...document.querySelectorAll('#bpop [data-act="vis"]')].map(x => (x.getAttribute('aria-pressed') === 'true' ? '*' : '') + x.dataset.v).join(' ') === w, want, ms || 5000);
    const blood = want => until(p, w => { const x = BOARD.state().tokens.find(x => x.id === 'bvgob1'); return !!x && x.bloodied === w; }, want, 5000);
    const tap = v => d.click('#bpop [data-act="vis"][data-v="' + v + '"]');
    await d.click('.btok[data-id="bvgob1"]'); await d.waitForSelector('#bpop [data-act="vis"]');
    ok('five choices, Down only picked', await rowIs('h n *d b p'), await row());
    ok('…it reads "Down only", as in DM Tools', (await d.textContent('#bpop [data-act="vis"][data-v="d"]')).trim() === 'Down only');
    ok('…and the player sees no Bloodied', await blood(false));
    await d.screenshot({ path: watch.shot('boardvis-1280.png') });
    await d.setViewportSize({ width: 320, height: 700 }); await d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    ok('320 px: every choice inside the card', await d.evaluate(() => { const c = document.querySelector('#bpop').getBoundingClientRect(); return [...document.querySelectorAll('#bpop [data-act="vis"]')].every(x => { const r = x.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right; }); }));
    await d.evaluate(() => document.querySelector('#bpop .bpvis').scrollIntoView({ block: 'center' })); await d.screenshot({ path: watch.shot('boardvis-320.png') });
    await d.emulateMedia({ colorScheme: 'dark' }); await d.setViewportSize({ width: 390, height: 844 }); await d.evaluate(() => document.querySelector('#bpop .bpvis').scrollIntoView({ block: 'center' })); await d.screenshot({ path: watch.shot('boardvis-390-dark.png') });
    await d.emulateMedia({ colorScheme: 'light' }); await d.setViewportSize({ width: 1280, height: 800 });
    await tap('b');
    ok('Bloodied: picked, the mark is back for the player', await rowIs('h n d *b p') && await blood(true), await row());
    ok('…stored without hb or vis', JSON.stringify(await copy()) === '{"vis":"","hb":false}', await copy());
    await tap('p'); ok('HP bar picked', await rowIs('h n d b *p'), await row());
    await tap('d');
    ok('Down only: picked, the mark gone again', await rowIs('h n *d b p') && await blood(false), await row());
    ok('…stored as DM Tools stores it (hb, no vis)', JSON.stringify(await copy()) === '{"vis":"","hb":true}', await copy());
    await tap('n'); ok('Name only ends it', await rowIs('h *n d b p') && JSON.stringify(await copy()) === '{"vis":"n","hb":false}', [await row(), await copy()]);
    ok('(set-up) "Hide Bloodied from players" on for the whole fight', await save(fight({}, { hb: true })) === 200);
    await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready')); await d.click('.btok[data-id="bvgob1"]'); await d.waitForSelector('#bpop [data-act="vis"]');
    ok('…Bloodied is off the row, Down only picked (as in DM Tools)', await rowIs('h n *d p'), await row());
    ok('no page errors', !d.errs.length && !p.errs.length, d.errs.concat(p.errs));
  } catch (e) { ok('the run finished', false, String(e && e.stack || e)); }
  finally { await b.close(); }
})();
