// The board readable from across the table, and a clean board-link tablet (#865, the #857 audit's M4 and M18; code:
// web/board.js growNow and tokOff, web/board.css --b12, web/board-roles.css body.btab). Before, at Fit a token was
// ~20 px on a 1024 tablet and its AC badge and condition icons ~7 px; the tablet showed "← Home" and Follow me, which
// it can't use. Checks, on a 20-token board (4 heroes, 8 goblins, 5 skeletons, an ogre, a dragon and an archpriest
// with 12 conditions):
// - the board-link tablet, 1024 × 768, zoomed out until a square is ~20 px (its Fit on a big map) on screen: every token is drawn at least
//   28 px (up to 1.5× its square, from its middle) and its badges and condition icons at least 12 px;
// - the archpriest shows 3 condition icons, then "+9";
// - the tablet has no "← Home" and no Follow me; the DM's laptop keeps "← DM Tools" (Follow me needs a hero of their own, #1076);
// - turned to 768 × 1024, the grid's lines are redrawn for the new zoom (about 1.2 screen px);
// - the DM's laptop at 1440 × 900: AC badges at least 12 px; a drag still lands a grown token on its own square; its size
//   handle dragged out a square draws it twice as wide during the drag (the growth kept);
// - the tablet reads distances in the units of who opened its link, here the DM (#1050): feet, and metres once the DM's account is metric.
// Screenshots: boardtablet-1024.png, boardtablet-768.png, boardtablet-1440.png in $OUT.
// Run: node tools/test/web/e2e-boardtablet.js [server URL], or through bash tools/verify.sh e2e-boardtablet.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'btd' + t + '@example.test', { width: 1440, height: 900 }, false, opts);
    const code = await watch.codeTable(d, 'Fight night at Thornwall Keep');
    const heroes = [];
    for (const [i, l] of ['900000001', '900000002', '900000003', '900000040'].entries()) {
      const p = await watch.make(b, 'btp' + i + t + '@example.test', { width: 390, height: 844 }, true, opts); await watch.addChar(p, 'https://www.dndbeyond.com/characters/' + l);
      await watch.joinCode(p, code); heroes.push(p.cid); await p.context().close(); }
    const tid = await d.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return ((await (await fetch('/api/tables', { headers: { Authorization: tk } })).json()).tables || [])[0].id; });
    const ty = (id, name, ac, hp, kind) => ({ id, name, ac, hp, kind, atk: [] });
    const types = { gobt: ty('gobt', 'Goblin', 15, 7, 'Small humanoid (goblinoid)'), skel: ty('skel', 'Skeleton', 13, 13, 'Medium undead'), ogre: ty('ogre', 'Ogre', 11, 59, 'Large giant'),
      drag: ty('drag', 'Young Red Dragon', 18, 178, 'Large dragon'), arch: ty('arch', 'Archpriest Malvoreth the Unending, Keeper of the Drowned Bells', 16, 90, 'Medium humanoid') };
    const copies = [];
    for (let i = 1; i <= 8; i++) copies.push({ id: 'gobc' + i, t: 'gobt', name: 'Goblin ' + i, max: 7, hp: 7, cond: i === 2 ? ['Poisoned'] : [] });
    for (let i = 1; i <= 5; i++) copies.push({ id: 'skel' + i, t: 'skel', name: 'Skeleton ' + i, max: 13, hp: i === 3 ? 0 : 13, cond: [] });
    copies.push({ id: 'ogre1', t: 'ogre', name: 'Ogre', max: 59, hp: 59, cond: [] }, { id: 'drag1', t: 'drag', name: 'Young Red Dragon', max: 178, hp: 178, cond: [] },
      { id: 'arch1', t: 'arch', name: types.arch.name, max: 90, hp: 90, cond: ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained'] });
    ok('the DM\'s 16-enemy fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, num: { gobt: 8, skel: 5, ogre: 1, drag: 1, arch: 1 } } })).s === 200);
    await call(d, '/api/board/open', { table: tid });
    const place = heroes.map((id, i) => ({ k: 'c', id, x: 3 + i * 2, y: 14, sp: 6 }))
      .concat(copies.map((c, i) => ({ k: 'f', id: c.id, x: 4 + (i % 8) * 3, y: 2 + Math.floor(i / 8) * 4, sz: /ogre|drag/.test(c.t) ? 2 : 1, sp: 6 })));
    ok('the DM places all 20', (await call(d, '/api/board/layout', { table: tid, place })).s === 200);

    // the tablet: a board link, Allow, the board
    const link = await call(d, '/api/board/link', { table: tid });
    const tctx = await b.newContext({ ...opts, viewport: { width: 1024, height: 768 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-GB', hasTouch: true, isMobile: true });
    const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); const terrs = []; watch(tab, terrs);
    await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
    for (let i = 0; i < 100; i++) { const r = (await call(d, '/api/board/link/status', { table: tid })).j || {};
      const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await tab.waitForTimeout(200); }
    await tab.waitForURL(/\/board\//, { timeout: 20000 }); await tab.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length === 20);

    const sizes = p => p.evaluate(() => {
      const z = new DOMMatrix(getComputedStyle(document.querySelector("#bworld")).transform).a;
      const fonts = [...document.querySelectorAll('.btok .bconds:not([hidden]), .btok .bac:not([hidden]), .btok .bbadge:not([hidden])')].map(e => parseFloat(getComputedStyle(e).fontSize) * z);
      const toks = [...document.querySelectorAll('.btok:not(.tiny)')].map(e => e.getBoundingClientRect().width);
      const arch = document.querySelector('.btok[data-id=arch1] .bconds');
      return { z, minFont: Math.round(Math.min(...fonts) * 10) / 10, nFonts: fonts.length, minTok: Math.round(Math.min(...toks)), arch: arch && { icons: arch.querySelectorAll('svg').length, text: arch.textContent.trim() } }; });
    const shown = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }, sel);
    // small steps: the grown token is 1.5 × its square at most, so 18 px squares (two big steps from another Fit) can't reach 28 px
    const zoomOut = async (p, target) => { for (let i = 0; i < 120; i++) {   // until a 1-square token's square is about target px on screen
      const s = await p.evaluate(() => { const g = document.querySelector('#bgrid'); return parseFloat(g.style.backgroundSize) * new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a; });
      if (s <= target) return s; await p.mouse.move(600, 400); await p.mouse.wheel(0, 30); await p.waitForTimeout(40); } return -1; };

    const sq = await zoomOut(tab, 20);
    await tab.waitForTimeout(300);
    const ts = await sizes(tab);
    ok('tablet 1024: zoomed out to ~' + Math.round(sq) + ' px squares, every token is drawn at least 28 px', ts.minTok >= 28 && sq > 0, ts);
    ok('…and its badges and condition icons at least 12 px (' + ts.nFonts + ' of them)', ts.minFont >= 11.9 && ts.nFonts >= 16, ts);
    ok('the archpriest shows 3 condition icons, then "+9"', ts.arch && ts.arch.icons === 3 && ts.arch.text === '+9', ts.arch);
    await tab.click('[data-act=fit]').catch(() => tab.evaluate(() => document.querySelector('[data-act=fit]').click()));
    await tab.waitForTimeout(300); await tab.screenshot({ path: watch.shot('boardtablet-1024.png') });
    // #1050: a screen without an account reads its link's host's units
    const high = want => watch.until(tab, w => (document.querySelector('.btok[data-id=drag1] .bht') || {}).textContent === w, want, 8000);
    await call(d, '/api/board/move', { table: tid, id: 'drag1', h: 9 });
    ok('the dragon 9 m up reads "↑ 30 ft" on the tablet', await high('↑ 30 ft'));
    await d.evaluate(async () => { const a = JSON.parse(localStorage.getItem('pocketbase_auth')); await fetch('/api/collections/users/records/' + (a.record || a.model).id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: a.token }, body: JSON.stringify({ units: 'metric' }) }); });
    await tctx.setOffline(true); await watch.until(tab, () => document.body.classList.contains('offline')); await tctx.setOffline(false);
    ok('…and "↑ 9 m" once the DM\'s account is metric (after a reconnect, no reload)', await high('↑ 9 m'), await tab.evaluate(() => (document.querySelector('.btok[data-id=drag1] .bht') || {}).textContent));
    await tab.screenshot({ path: watch.shot('boardtablet-metric-1024.png') });
    ok('the tablet has no "← Home" and no Follow me', !(await shown(tab, '.btop .bback')) && !(await shown(tab, '#bfollow')));
    // the tools stay where they are, whoever's turn it is: a hero's (a third line, how far they can move), an enemy's, no fight (#1304)
    const turn = (cur, on = true) => call(d, '/api/tables/turns', { table: tid, turns: on ? { since: t, round: 1, cur, list: [{ n: 'Corwin Tidewell', t: 15, c: heroes[0] }, { n: 'Goblin 1', t: 12 }] } : null });
    for (const [w, h] of [[1024, 768], [768, 1024], [1280, 800]]) { await tab.setViewportSize({ width: w, height: h }); const spots = [];
      for (const [cur, on] of [[0, false], [0, true], [1, true], [0, true]]) { const r = await turn(cur, on); await watch.until(tab, ([cur, on]) => document.querySelector('#bmove').hidden === !(on && !cur) && document.querySelector('#bround').hidden === !on, [cur, on], 8000);
        spots.push(await tab.evaluate(() => { const r = document.querySelector('#bbar').getBoundingClientRect(), c = document.querySelector('.btitle').getBoundingClientRect(); const at = s => { const q = document.querySelector(s).getBoundingClientRect(); return [q.top, q.bottom]; }, rb = at('#bribbon'); return { top: r.top, left: r.left, more: [at('.bcl .bfs'), rb].join(), under: rb[0] >= c.bottom && at('#bempty')[0] >= rb[1], move: !document.querySelector('#bmove').hidden, clear: r.top >= c.bottom || r.left >= c.right }; })); spots[spots.length - 1].s = r.s;
        if (w !== 1280) await tab.screenshot({ path: watch.shot('boardtablet-turn-' + w + '-' + spots.length + '.png') }); }
      ok('the table screen at ' + w + ' px: the tools don\'t move between turns, and the title card, the party ribbon and the no-map note never lie on each other', new Set(spots.map(s => [s.top, s.left, s.more].join())).size === 1 && spots.every(s => s.clear && s.under) && spots.map(s => s.move).join() === 'false,true,false,true', spots); }
    await turn(0, false);
    // turned: the grid's line width follows the new zoom (1.2 screen px, web/board.js gridMask)
    await tab.setViewportSize({ width: 768, height: 1024 }); await tab.waitForTimeout(600);
    const line = await tab.evaluate(() => { const m = /stroke-width%3D%22([\d.]+)%22/.exec(document.querySelector('#bgrid').style.maskImage) || [];
      return { w: +m[1], z: new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a }; });
    ok('turned to 768 × 1024: the grid\'s lines are redrawn for the new zoom (~1.2 px on screen)', Math.abs(line.w * line.z - 1.2) < 0.25 || (line.w === 1 && line.z >= 1.2), line);
    await tab.screenshot({ path: watch.shot('boardtablet-768.png') });

    // the DM's laptop
    await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length === 20);
    const ds = await sizes(d);
    ok('DM laptop 1440 at Fit: AC badges, copy badges and condition icons at least 12 px', ds.minFont >= 11.9, ds);
    ok('the DM keeps "← DM Tools"; no Follow me without a hero of their own (#1076)', await shown(d, '.btop .bback') && !(await shown(d, '#bfollow')));
    await d.screenshot({ path: watch.shot('boardtablet-1440.png') });
    // a grown token dragged one square right lands there
    await zoomOut(d, 18); await d.waitForTimeout(200);
    const r = await d.evaluate(() => { const e = document.querySelector('.btok[data-id=gobc1]').getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2, w: e.width }; });
    const step = await d.evaluate(() => parseFloat(document.querySelector('#bgrid').style.backgroundSize) * new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a);
    await d.mouse.move(r.x, r.y); await d.mouse.down(); await d.mouse.move(r.x + step * 0.5, r.y, { steps: 4 }); await d.mouse.move(r.x + step, r.y, { steps: 4 }); await d.mouse.up();
    const hit = await d.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e && (e.closest('.btok') || {}).dataset ? e.closest('.btok').dataset.id : e && e.className; }, [r.x, r.y]);
    await d.waitForTimeout(1500);
    const at = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.id === 'gobc1'); at.hit = hit;
    ok('a grown goblin (' + Math.round(r.w) + ' px on ' + Math.round(step) + ' px squares) dragged one square right lands on (5, 2)', at && at.x === 5 && at.y === 2, at);
    // #1223: a press held past the pick time (450 ms) and then dragged is a drag; the next tap opens the menu
    const g2 = await d.evaluate(() => { const e = document.querySelector('.btok[data-id=gobc2]').getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; });
    await d.mouse.move(g2.x, g2.y); await d.mouse.down(); await d.waitForSelector('.btok[data-id=gobc2].sel');
    await d.mouse.move(g2.x + step * 0.5, g2.y, { steps: 4 }); await d.mouse.move(g2.x + step, g2.y, { steps: 4 }); await d.mouse.up();
    ok('a token held still, then dragged, moves and isn\'t left picked', await watch.until(d, () => { const e = document.querySelector('.btok[data-id=gobc2]'); return !e.matches('.sel, .lift') && document.querySelector('#bsel').hidden; }));
    await d.click('.btok[data-id=gobc2]');
    ok('…and one tap opens its menu', await watch.until(d, () => { const p = document.querySelector('#bpop'); return !p.hidden && !p.classList.contains('shut'); }));
    await d.keyboard.press('Escape');
    // a grown token resized by its handle keeps its growth while the handle moves (#865's review nit: it drew at plain size until let go)
    await d.click('.btok[data-id=gobc1]'); await d.waitForSelector('#bpop:not([hidden])');
    const rh = await d.evaluate(() => { const t = document.querySelector('.btok[data-id=gobc1]'), h = t.querySelector('.bsz').getBoundingClientRect(); return { x: h.x + h.width / 2, y: h.y + h.height / 2, w: t.getBoundingClientRect().width }; });
    await d.mouse.move(rh.x, rh.y); await d.mouse.down(); await d.mouse.move(rh.x + step * 1.1, rh.y + step * 1.1, { steps: 6 });
    const mid = await d.evaluate(() => document.querySelector('.btok[data-id=gobc1]').getBoundingClientRect().width);
    await d.mouse.up();
    ok('…its size handle dragged out a square draws it twice as wide while the finger moves (' + Math.round(rh.w) + ' → ' + Math.round(mid) + ' px), not at its plain size', Math.abs(mid / rh.w - 2) < 0.15, { before: rh.w, mid, step });
    ok('the DM\'s AC badges have full-height figures (#1273)', /lining-nums/.test(await d.$eval('.btok .bac', e => getComputedStyle(e).fontVariantNumeric)));
    ok('no page errors', !d.errs.length && !terrs.length, d.errs.concat(terrs));
  } finally { await b.close(); }
})();
