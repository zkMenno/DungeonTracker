// Map mode roles on the page (#292; web/board-roles.js + .css, the seams in web/board.js, web/tablet.js, web/dm.js).
// The rules themselves are pinned against the server by tools/test/web/boardrolestest.py; this checks what people at a
// table see and tap. Decided (Menno, 19 Nov 16:47, the roles table in the project doc claude/map-mode-parity.md): a
// central screen comes in by the code plus Allow on a phone at the table; one link a screen; the DM names a co-DM; a
// spectator board for a stream has no controls, nothing hidden, and a key-colour background for OBS.
// The DM (laptop, mouse) makes a code table with a goblin on the board; Pip's player (phone) and Corwin's (phone) join.
// Checked:
//   • Central screen: Pip's 📺 shows a code; a tablet typing it waits ("Waiting to be let in"); Pip's phone shows "A
//     screen wants to join the board" with Allow and Deny; Allow lets it in. The screen has the grid and cover tools,
//     not the maps panel, fog or lock; the goblin's pop on it has Damage and Heal and no HP numbers; Damage reaches the
//     DM's fight (its HP lower).
//   • Spectator: the DM picks Spectator in the 📺 panel; a laptop typing the code waits, the DM taps Allow; its board has
//     no bar, no Back, no panel and no pop, shows the tokens, and ?bg=green paints the stage key green. Looked at
//     1920 × 1080 and 390 × 844.
//   • Co-DM: the DM picks Corwin in the 📺 panel's Co-DM list; Corwin's board then has the DM's tools and the
//     Spectator choice, not the Co-DM list.
// Screenshots: boardroles-*.png in $OUT.
// Run: node tools/test/web/e2e-boardroles.js [server URL], or through bash tools/verify.sh e2e-boardroles.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const make = async (email, view, touch, scheme) => {
      const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: scheme || 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
      if (email) await watch.signUp(p, B, email);
      return p;
    };
    const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
    const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [path, body, await tok(p)]);
    const seat = async (p, ddb, code) => {
      await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + ddb); await p.click('#add button'); await watch.onboard(p);
      await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
      p.cid = await p.evaluate(() => window.SHEET.character.id);
      await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
      await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
      return p.evaluate(() => SR.table && SR.table.id);
    };

    // ── The table: the DM, Pip, Corwin; a goblin on the board ─────────────────────────────────────────────────
    const d = await make('rld' + t + '@example.test', { width: 1280, height: 800 });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Roles night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
    const a = await make('rla' + t + '@example.test', { width: 390, height: 844 }, true, 'dark');   // Pip
    const tid = await seat(a, 900000002, code);
    const c = await make('rlc' + t + '@example.test', { width: 390, height: 844 }, true);   // Corwin
    const tid2 = await seat(c, 900000001, code);
    ok('Pip and Corwin are at the DM\'s table', !!tid && tid === tid2, [tid, tid2]);
    const fight = { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [], u: 1000 } }, num: {}, lair: false,
      copies: [{ id: 'rlgob', t: 'gob1', name: 'Goblin 1', max: 20, hp: 20 }], init: {} };
    ok('the DM saves a fight with a goblin', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
    ok('…and places it, Pip and Corwin', (await call(d, '/api/board/layout', { table: tid, grid: { sq: 70, ox: 0, oy: 0, show: true },
      place: [{ k: 'f', id: 'rlgob', x: 4, y: 2, sz: 1, sp: 6 }, { k: 'c', id: a.cid, x: 2, y: 3 }, { k: 'c', id: c.cid, x: 3, y: 3 }] })).s === 200);
    await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await ready(d);

    // ── A central screen: Pip's code, the tablet waits, Pip taps Allow ─────────────────────────────────────────
    await a.goto(B + '/board/' + tid); await ready(a);
    await watch.tool(a, '#btabbtn'); await a.waitForSelector('#bpanel:not([hidden]) [data-act="linkmake"]');
    ok('a player\'s 📺 panel has no Spectator choice and no Co-DM list', !(await a.$('#bpanel [data-act="linkkind"]')) && !(await a.$('#brcodm')));
    await a.click('#bpanel [data-act="linkmake"]'); await a.waitForSelector('#bpanel .blinkcode code');
    const pipCode = (await a.textContent('#bpanel .blinkcode code')).replace(/\s/g, '');
    const tab = await make('', { width: 1024, height: 768 }, true);
    await tab.goto(B + '/tablet#' + pipCode);
    const waits = await tab.waitForSelector('#tbback', { timeout: 15000 }).then(() => true).catch(() => false);
    await tab.screenshot({ path: watch.shot('boardroles-tablet-waiting-1024.png') });
    ok('the tablet waits to be let in (the code alone isn\'t enough)', waits && /Waiting to be let in/.test(await tab.innerText('body')) && !/\/board\//.test(tab.url()), tab.url());
    const card = await a.waitForSelector('#brallow:not([hidden]) [data-brallow]', { timeout: 15000 }).then(() => true).catch(() => false);
    await a.screenshot({ path: watch.shot('boardroles-allow-card-390-dark.png') });
    ok('Pip\'s phone shows "A screen wants to join the board" with Deny and Allow, Allow on the right', card && /A screen wants to join/.test(await a.innerText('#brallow'))
      && await a.$eval('#brallow .brbtns', e => { const [x, y] = e.querySelectorAll('button'); return x.dataset.brdeny && y.dataset.brallow && x.getBoundingClientRect().right <= y.getBoundingClientRect().left; }));
    await a.click('#brallow [data-brallow]');
    const inside = await tab.waitForURL(new RegExp('/board/' + tid + '$'), { timeout: 15000 }).then(() => true).catch(() => false);
    if (inside) await ready(tab);
    ok('…Allow: the tablet opens the board', inside && await tab.isVisible('.btok[data-id="rlgob"]'), tab.url());
    ok('…and the card goes from Pip\'s phone', await watch.until(a, () => document.querySelector('#brallow').hidden, null, 6000));
    const vis = async (p, s) => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; }, s);
    ok('the screen has the grid and cover tools', await watch.toolShown(tab, '#bgridbtn') && await watch.toolShown(tab, '#bcoverbtn'));
    ok('…not the maps panel, fog or the lock', !(await watch.toolShown(tab, '#bmapsbtn')) && !(await watch.toolShown(tab, '#bfogbtn')) && !(await watch.toolShown(tab, '#block')));
    await tab.click('.btok[data-id="rlgob"]'); await tab.waitForSelector('#bpop:not([hidden]) [data-act="scrhp"]');
    await tab.screenshot({ path: watch.shot('boardroles-screen-goblin-1024.png') });
    ok('the goblin\'s pop on the screen has Damage and Heal, and no HP numbers', await tab.$$eval('#bpop [data-act="scrhp"]', l => l.length) === 2 && !(await tab.$('#bpop .bphp .num')));
    await tab.fill('#bpamt', '6'); await tab.click('#bpop [data-act="scrhp"][data-d="-1"]');
    let hp = 20; for (let i = 0; i < 30 && hp === 20; i++) { hp = (((await call(d, '/api/foes/fight?table=' + tid)).j || {}).fight || { copies: [{ hp: 20 }] }).copies[0].hp; if (hp === 20) await d.waitForTimeout(100); }
    ok('…Damage 6 lowers the goblin in the DM\'s fight (20 → 14)', hp === 14, hp);
    ok('…and the screen still shows no number', !/\b14\b/.test(await tab.innerText('#bpop')));
    await tab.press('body', 'Escape').catch(() => {});

    // ── Co-DM: the DM picks Corwin in the 📺 panel ───────────────────────────────────────────────────────────
    await watch.tool(d, '#btabbtn'); await d.waitForSelector('#bpanel:not([hidden]) #brcodm');
    await d.selectOption('#brcodm', c.cid);
    const named = await watch.until(d, cid => { const o = document.querySelector('#brcodm option[value="' + cid + '"]'); return !!o && o.selected && /co-DM/.test(document.querySelector('#bpanel').innerText); }, c.cid, 8000);
    await d.screenshot({ path: watch.shot('boardroles-dm-panel-1280.png') });
    ok('the DM names Corwin co-DM from the 📺 panel', named);
    await c.goto(B + '/board/' + tid); await ready(c);
    ok('Corwin\'s board now has the DM\'s tools', await c.evaluate(() => document.body.classList.contains('dm')) && await watch.toolShown(c, '#block'));
    await watch.tool(c, '#btabbtn'); await c.waitForSelector('#bpanel:not([hidden]) [data-act="linkmake"]');
    ok('…and the Spectator choice, not the Co-DM list', !!(await c.$('#bpanel [data-act="linkkind"][data-kind="spectator"]')) && !(await c.$('#brcodm')));
    await c.screenshot({ path: watch.shot('boardroles-codm-panel-390.png') });

    // ── Spectator: the DM picks Spectator; a laptop waits; the DM taps Allow ─────────────────────────────────────
    await d.click('#bpanel [data-act="linkkind"][data-kind="spectator"]');
    ok('the DM\'s panel explains the spectator board', /stream/.test(await d.innerText('#bpanel')));
    await d.click('#bpanel [data-act="linkmake"]'); await d.waitForSelector('#bpanel .blinkcode code');
    const spCode = (await d.textContent('#bpanel .blinkcode code')).replace(/\s/g, '');
    const sp = await make('', { width: 1920, height: 1080 });
    await sp.goto(B + '/tablet#' + spCode); await sp.waitForSelector('#tbback');
    const dcard = await d.waitForSelector('#brallow:not([hidden]) [data-brallow]', { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the DM gets "A spectator view wants to join"', dcard && /spectator view wants to join/i.test(await d.innerText('#brallow')));
    await d.click('#brallow [data-brallow]');
    await sp.waitForURL(new RegExp('/board/' + tid + '$')); await ready(sp);
    await sp.waitForSelector('.btok[data-id="rlgob"]');
    await sp.screenshot({ path: watch.shot('boardroles-spectator-1920.png') });
    ok('spectator: the tokens show', await sp.isVisible('.btok[data-id="rlgob"]') && await sp.isVisible('.btok[data-id="' + a.cid + '"]'));
    ok('spectator: no bar, no Back, no panel, no Allow cards', !(await vis(sp, '#bbar')) && !(await vis(sp, '.bback')) && !(await vis(sp, '#bpanel')) && !(await vis(sp, '#brallow')));
    await sp.click('.btok[data-id="rlgob"]').catch(() => {});
    ok('spectator: a click on a token opens nothing', !(await vis(sp, '#bpop')));
    await sp.goto(B + '/board/' + tid + '?bg=green'); await ready(sp); await sp.waitForSelector('.btok[data-id="rlgob"]');
    const bg = await sp.$eval('.bstage', e => getComputedStyle(e).backgroundColor);
    await sp.screenshot({ path: watch.shot('boardroles-spectator-green-1920.png') });
    ok('spectator: ?bg=green paints the stage key green for OBS', bg === 'rgb(0, 177, 64)', bg);
    await sp.setViewportSize({ width: 390, height: 844 }); await sp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await sp.screenshot({ path: watch.shot('boardroles-spectator-390.png') });
    ok('spectator at 390: still no controls', !(await vis(sp, '#bbar')) && !(await vis(sp, '.bback')));

    // ── One end time on both pages (#525): the DM's link read in en-US on the board's 📺 panel and on the DM screen ──
    const us = await b.newContext({ storageState: await d.ctx.storageState(), extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    const u = await us.newPage(); u.errs = []; watch(u, u.errs);
    const endTime = s => (String(s).match(/\d{1,2}:\d{2}(\s?[AP]M)?/i) || [''])[0];
    await u.goto(B + '/board/' + tid); await ready(u);
    await watch.tool(u, '#btabbtn'); await u.waitForSelector('#bpanel:not([hidden]) [data-act="linkend"]');
    const onBoard = endTime(await u.innerText('#bpanel'));
    await u.goto(B + '/dm.html'); await u.waitForSelector('#dmboard [id="dmblinkend"]', { state: 'attached', timeout: 15000 });
    const onDm = endTime(await u.textContent('#dmboard'));
    ok('the link\'s end time reads the same on the board and the DM screen, 24-hour in en-US too', !!onBoard && onBoard === onDm && !/[AP]M/i.test(onBoard), [onBoard, onDm]);
    await us.close();

    for (const [n, p] of [['the DM', d], ['Pip', a], ['Corwin', c], ['the screen', tab], ['the spectator', sp], ['the DM in en-US', u]]) ok('no errors on ' + n + '\'s pages', !p.errs.length, p.errs.slice(0, 5));
  } catch (e) { process.exitCode = 1; console.log('FAIL crashed: ' + (e && e.stack || e)); }
  finally { await b.close(); }
})();
