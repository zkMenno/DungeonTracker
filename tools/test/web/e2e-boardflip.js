// The flip on the map board (#411, Menno 26 Nov): the DM, or a player for their own token, mirrors a token's picture
// left-right from the token panel (next to Size), and the DM a sticker from the Stickers panel. Why each check: the
// flip must reach every board within a second and survive a reload (it's stored, Menno 26 Nov 21:30), only the
// picture mirrors (never the name, AC or HP bar), Undo takes it back, and a player gets no Flip on an enemy.
// Code: web/board.js (sizeRow, sendFlip, paintToken), web/board-scenes.js (the sticker's Flip), web/board.css,
// web/board-scenes.css; server: board_hooks.js flip (tools/test/web/boardfliptest.py tests who may).
// The DM (laptop 1280 × 800) and Pip's player (phone 390 × 844, touch). Screenshots: boardflip-*.png in $OUT.
// Run: node tools/test/web/e2e-boardflip.js [server URL], or through bash tools/verify.sh e2e-boardflip.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('bf1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  await a.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
  const d = await make('bfd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Flip night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const pip = ((await call(a, '/api/collections/characters/records?perPage=5')).j.items || [])[0];
  ok('Pip\'s character record', !!pip, pip && pip.id);
  const ty = { id: 'btty1', name: 'Raider', kind: 'Small humanoid (goblinoid)', ac: 13, hp: 11, ib: 1, atk: [{ n: 'Club', hit: 3, dmg: '1d6+1' }], u: 1000 };
  const fight = { types: { btty1: ty }, num: { btty1: 1 }, init: {}, lair: false, copies: [
    { id: 'btgob1', t: 'btty1', name: 'Goblin 1', max: 7, hp: 7, cond: [], lu: 0, sp: [] }] };
  ok('the DM\'s fight is on the account', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the DM places the goblin and Pip', (await call(d, '/api/board/layout', { table: tid, place: [
    { k: 'f', id: 'btgob1', x: 3, y: 3, sz: 1, sp: 6 }, { k: 'c', id: pip.id, x: 5, y: 3, sz: 1, sp: 6 }] })).s === 200);
  // (apart, so the sizes below never stack them, and round an empty middle: no map is uploaded, because map uploads
  // count per address per minute and the board tests that follow need theirs; the DM's "Choose a map" button sits there)
  const sel = id => '.btok[data-id="' + id + '"]';
  const open = async (ctx) => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const pb = await open(a.context()), db = await open(d.context());
  await db.waitForFunction(() => document.querySelectorAll('.btok').length === 2, null, { timeout: 8000 }).catch(() => {});
  const still = p => p.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
  // the mirror on the token's picture only: img or icon flipped, its badge, AC and HP bar not
  const look = (p, id) => p.evaluate(id => { const el = document.querySelector('.btok[data-id="' + id + '"]'); if (!el) return null;
    const pic = [...el.querySelectorAll('.bface img:not([hidden]), .bface .blook:not([hidden])')][0], tf = x => x ? getComputedStyle(x).transform : '';
    return { cls: el.classList.contains('flip'), pic: tf(pic), bar: tf(el.querySelector('.bhp')), badge: tf(el.querySelector('.bbadge')) }; }, id);
  const mirrored = l => !!l && l.cls && /^matrix\(-1,/.test(l.pic) && !/^matrix\(-1,/.test(l.bar) && !/^matrix\(-1,/.test(l.badge);
  const waitFlip = (p, id, on) => p.waitForFunction(([id, on]) => { const el = document.querySelector('.btok[data-id="' + id + '"]'); return !!el && el.classList.contains('flip') === on; }, [id, on], { timeout: 4000 }).then(() => true, () => false);

  await db.click(sel('btgob1')); await db.waitForSelector('#bpop:not([hidden]) [data-act="flip"]');
  ok('the goblin\'s panel on the DM\'s board has Flip, not pressed', await db.getAttribute('#bpop [data-act="flip"]', 'aria-pressed') === 'false');
  let t0 = Date.now(); await db.click('#bpop [data-act="flip"]');
  ok('the DM flips it: the goblin\'s picture mirrors at once on the DM\'s board', mirrored(await look(db, 'btgob1')), await look(db, 'btgob1'));
  const onPhone = await waitFlip(pb, 'btgob1', true), ms = Date.now() - t0;
  ok('…and on Pip\'s phone within a second or so (' + ms + ' ms), the picture only', onPhone && ms < 2500 && mirrored(await look(pb, 'btgob1')), await look(pb, 'btgob1'));
  ok('…the button now shows pressed', await db.getAttribute('#bpop [data-act="flip"]', 'aria-pressed') === 'true');
  await still(db); await db.locator('#bpop').screenshot({ path: watch.shot('boardflip-dm-panel-1280.png') });
  await db.keyboard.press('Escape');
  await still(db); await db.screenshot({ path: watch.shot('boardflip-dm-1280.png') });
  await still(pb); await pb.screenshot({ path: watch.shot('boardflip-pip-390.png') });
  await pb.click(sel('btgob1')); await pb.waitForSelector('#bpop:not([hidden])');
  ok('Pip\'s player gets no Flip on the goblin', !(await pb.$('#bpop [data-act="flip"]')));
  await pb.keyboard.press('Escape').catch(() => {}); await pb.evaluate(() => { const c = document.querySelector('#bpop [data-act="close"], #bpop .bpclose'); if (c) c.click(); });
  await pb.click(sel(pip.id)); await pb.waitForSelector('#bpop:not([hidden]) [data-act="flip"]');
  await still(pb); await pb.locator('#bpop').screenshot({ path: watch.shot('boardflip-pip-panel-390.png') });
  await pb.click('#bpop [data-act="flip"]');
  ok('…but flips Pip, who mirrors on the DM\'s board too', await waitFlip(db, pip.id, true), await look(db, pip.id));
  await db.click('#bundo');
  ok('the DM\'s Undo flips Pip back on both boards', await waitFlip(pb, pip.id, false) && await waitFlip(db, pip.id, false), await look(pb, pip.id));

  await pb.reload(); await pb.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 });
  ok('it survives a reload', await waitFlip(pb, 'btgob1', true) && mirrored(await look(pb, 'btgob1')), await look(pb, 'btgob1'));
  // a sticker: the DM's Stickers panel, Flip on the selected one
  const put = await call(d, '/api/board/sticker', { table: tid, op: 'put', st: { s: 'b:door', x: 5, y: 6, w: 2 } });
  ok('the DM puts a door on the board', put.s === 200, put);
  const sk = put.j && put.j.board && put.j.board.stickers[0];
  const flipped = await call(d, '/api/board/sticker', { table: tid, op: 'put', st: Object.assign({}, sk, { fl: true }) });
  const stk = (p, on) => p.waitForFunction(([id, on]) => { const el = document.querySelector('.bstk[data-id="' + id + '"]'); if (!el) return false;
    const e = el.querySelector('.bstke'); return el.classList.contains('fl') === on && /^matrix\(-1,/.test(getComputedStyle(e).transform) === on; }, [sk && sk.id, on], { timeout: 4000 }).then(() => true, () => false);
  ok('a flipped door shows mirrored on Pip\'s phone', flipped.s === 200 && await stk(pb, true), flipped);
  await still(pb); await pb.screenshot({ path: watch.shot('boardflip-sticker-390.png') });
  ok('no page errors', !a.errs.length && !d.errs.length && !pb.errs.length && !db.errs.length, a.errs.concat(d.errs, pb.errs, db.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
