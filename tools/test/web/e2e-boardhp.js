// The DM changes a player's HP from the map board (#252; POST /api/board/hp, server/pb_hooks/board_hooks.js dmHp;
// web/board.js dmChange). Why: the change is only worth having if the player's own open sheet shows it at once (the
// table looks at it) and never loses it: the next save from that sheet must merge it, not put the old HP back. That
// is the sheet's field-time merge (src/engine/03-play-state.js), so this runs the real sheet in a browser.
// The DM (laptop) makes a code table; Pip's player (a phone) joins with the code and keeps the sheet open. The DM
// places Pip on the board and, from the board page, deals 7 damage: Pip's sheet shows HP 7 lower within a second.
// Pip's player then spends a gold piece on the sheet (a save of their own): the server still holds the DM's HP, and so
// does the sheet. Then a Poisoned from the DM shows on the sheet the same way.
// The party summary (#252 part 1; Menno 19 Nov: everyone at the table, the tablet too, sees every seat's HP and
// conditions): Corwin's player (a laptop) joins and opens the board. Pip's sheet is Private, yet Corwin's board shows
// Pip's HP bar and conditions. The DM taps Pip's token and deals 7 from the token pop:
// Pip's sheet and Corwin's board show it within a second. Pip's player heals on the sheet: Corwin's board follows
// within a second of the save. Screenshots: the DM's pop (laptop, light), Corwin's board (laptop, dark) and Pip's
// phone board (390 × 844, dark), boardhp-*.png in $OUT. Then a tablet with the DM's board link (no account) opens
// the board and sees the map, the tokens and Pip's HP from the same summary (#271; boardhptest checks its reads).
// Then (#266) Pip's player shows the board on a tablet from the board's Tablet panel (code and QR); the DM's Board
// card lists Pip's link and ends it.
// Run: node tools/test/web/e2e-boardhp.js [server URL], or through bash tools/verify.sh e2e-boardhp.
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
  const a = await make('bhp1' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  await a.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name and the DM can't change its HP (#369, Menno 26 Nov)
  const d = await make('bhpd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'HP night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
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
  // #292: a screen that typed the code waits for Allow; the DM taps it, through the route the Allow card uses
  const allowScreen = async (pg, tid) => { for (let i = 0; i < 100; i++) { const r = (await call(pg, '/api/board/link/status', { table: tid })).j || {};
    const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) return call(pg, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true });
    await pg.waitForTimeout(100); } return { s: 0 }; };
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


  // ── The party summary: Corwin's board and a tablet see Pip's (Private) HP; the DM uses the token pop ──
  const h = await make('bhp2' + t + '@example.test', { width: 1280, height: 800 });   // Corwin's player, laptop
  await h.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await h.click('#add button'); await watch.onboard(h);
  await h.waitForURL(/\/[a-z0-9-]+\/\d+$/); await h.waitForSelector('#vitals'); h.cid = await h.evaluate(() => window.SHEET.character.id);
  await h.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await h.waitForSelector('#srcode'); await h.fill('#srcode', code); await h.press('#srcode', 'Enter');
  await h.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  ok('Pip\'s sheet is shared with the party, not verified (a Private one shows only its name: #369)', (await call(a, '/api/collections/characters/records/' + a.cid)).j.visibility === 'party');
  ok('the DM places Corwin too', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: h.cid, x: 5, y: 2 }] })).s === 200);
  await h.emulateMedia({ colorScheme: 'dark' });
  await h.goto(B + '/board/' + tid); await h.waitForSelector('#bbar');  await h.waitForFunction(() => document.body.classList.contains('ready'));
  const lab = (p, id) => p.$eval('.btok[data-id="' + id + '"]', e => e.getAttribute('aria-label')).catch(() => '');
  const pipLabel = h0 => new RegExp('^Pip Mossbottom, ' + h0 + ' of 45 HP');
  const now = await a.evaluate(() => S.hp);
  ok('Corwin\'s board shows Pip\'s HP (Private sheet: from the party summary)', pipLabel(now).test(await lab(h, a.cid)), await lab(h, a.cid));
  ok('…and Pip\'s Poisoned', /Poisoned/.test(await lab(h, a.cid)), await lab(h, a.cid));
  ok('the DM\'s board shows Pip\'s HP', pipLabel(now).test(await lab(d, a.cid)), await lab(d, a.cid));
  // the DM's token pop on Pip: Damage 7
  const pipBox = await d.$eval('.btok[data-id="' + a.cid + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await d.mouse.click(pipBox.x, pipBox.y); await d.waitForSelector('#bpop:not([hidden]) #bpamt');
  ok('the DM\'s pop on Pip offers Damage and Heal', await d.isVisible('#bpop [data-act="hp"][data-d="-1"]') && await d.isVisible('#bpop [data-act="hp"][data-d="1"]'));
  await d.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));   // the pop's entrance has settled (REVIEW.md R13: a state, not a sleep)
  await d.screenshot({ path: watch.shot('boardhp-dm-pop-1280-light.png') });
  await d.fill('#bpamt', '7');
  const t2 = Date.now();
  await d.click('#bpop [data-act="hp"][data-d="-1"]');
  const within = (p, f, arg) => p.waitForFunction(f, arg, { timeout: 3000 }).then(() => Date.now() - t2).catch(() => -1);
  const sel = id => '.btok[data-id="' + id + '"]', want = '^Pip Mossbottom, ' + (now - 7) + ' of 45 HP';
  const [mSheet, mCorwin] = await Promise.all([
    within(a, hh => S.hp === hh, now - 7),
    within(h, ([s, w]) => new RegExp(w).test(document.querySelector(s).getAttribute('aria-label')), [sel(a.cid), want]),
  ]);
  ok('Damage 7 from the DM\'s pop: Pip\'s sheet shows it within a second (' + mSheet + ' ms)', mSheet >= 0 && mSheet <= 1000, mSheet);
  ok('…Corwin\'s board too (' + mCorwin + ' ms)', mCorwin >= 0 && mCorwin <= 1000, mCorwin);
  await d.click('#bpop [data-act="closepop"]');
  // Pip's player heals 4 on the sheet: the boards follow
  const saved = a.waitForResponse(r => /\/api\/collections\/play\/records\//.test(r.url()) && r.request().method() === 'PATCH');
  await a.evaluate(() => { S.hp += 4; save(); });
  await saved; const t3 = Date.now();   // from the moment the sheet's save is stored (the sheet saves 800 ms after a change)
  const want2 = '^Pip Mossbottom, ' + (now - 3) + ' of 45 HP';
  const [hC] = await Promise.all([h].map(p => p.waitForFunction(([s, w]) => new RegExp(w).test(document.querySelector(s).getAttribute('aria-label')), [sel(a.cid), want2], { timeout: 4000 }).then(() => Date.now() - t3).catch(() => -1)));
  ok('Pip heals 4 on the sheet: Corwin\'s board shows it within a second of the save (' + hC + ' ms)', hC >= 0 && hC <= 1000, hC);
  await h.screenshot({ path: watch.shot('boardhp-corwin-1280-dark.png') });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.goto(B + '/board/' + tid); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.screenshot({ path: watch.shot('boardhp-pip-phone-390-dark.png') });
  // ── A tablet with the board link opens the board (#271: it used to get "This board isn't yours to see") ──
  // The DM uploads a map and shows the link; a tablet with no account opens /tablet#CODE and lands on the board with
  // the map and every seat's token, HP from the party summary.
  const up = await d.evaluate(async t => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 800, 600); g.fillStyle = '#3a5a8a'; g.fillRect(100, 100, 300, 200);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'map.png');
    const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch('/api/board/map/' + t, { method: 'POST', headers: { Authorization: tk }, body: fd }); return r.status;
  }, tid);
  ok('the DM uploads a map', up === 200, up);
  const link = await call(d, '/api/board/link', { table: tid });
  ok('the DM shows the board link (8 letters, #320)', link.s === 200 && /^[A-Z]{8}$/.test(link.j && link.j.code || ''), link);
  const tctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
  const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); tab.errs = []; watch(tab, tab.errs);
  await tab.goto(B + '/tablet#' + link.j.code);
  await allowScreen(d, tid);
  await tab.waitForURL(new RegExp('/board/' + tid + '$'));
  const opened = await tab.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  ok('the tablet\'s board opens (not "isn\'t yours to see")', opened && !/isn.t yours to see/i.test(await tab.innerText('body')), (await tab.innerText('body')).slice(0, 200));
  ok('…with Pip\'s and Corwin\'s tokens', await tab.isVisible(sel(a.cid)) && await tab.isVisible(sel(h.cid)));
  ok('…Pip\'s HP from the party summary', pipLabel(now - 3).test(await lab(tab, a.cid)), await lab(tab, a.cid));
  const mapOk = await tab.waitForFunction(() => { const m = document.querySelector('img.bmap'); return !!(m && m.complete && m.naturalWidth > 0); }, null, { timeout: 10000 }).then(() => true).catch(() => false);
  ok('…and the DM\'s map', mapOk);
  // every token shows a face: its picture loaded, or its initial (a picture that can't load falls back to it)
  const faces = () => [...document.querySelectorAll('.btok')].every(t => { const i = t.querySelector('img'); return (i && !i.hidden && i.complete && i.naturalWidth > 0) || /\S/.test(t.innerText); });
  const faced = await tab.waitForFunction(faces, null, { timeout: 10000 }).then(() => true).catch(() => false);
  ok('…each token with a picture or an initial', faced, await tab.$$eval('.btok', ts => ts.map(t => { const i = t.querySelector('img'); return { txt: t.innerText, src: i && i.getAttribute('src'), hid: i && i.hidden, w: i && i.naturalWidth }; })));
  await tab.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
  await tab.screenshot({ path: watch.shot('boardhp-tablet-1024.png') });
  ok('no errors on the tablet', !tab.errs.length, tab.errs.slice(0, 5));

  // ── Any seated player hosts the board link (#266): Pip's phone shows a code; the DM's screen lists it and ends it ──
  await watch.tool(a, '#btabbtn'); await a.waitForSelector('#bpanel:not([hidden]) [data-act="linkmake"]');
  await a.click('#bpanel [data-act="linkmake"]'); await a.waitForSelector('#bpanel .blinkcode code');
  const pipCode = (await a.textContent('#bpanel .blinkcode code')).trim();
  ok('Pip\'s player shows the board on a tablet from the board: an 8-letter code as "ABCD EFGH" and a QR (#320)', /^[A-Z]{4}\u00a0[A-Z]{4}$/.test(pipCode) && await a.isVisible('#bpanel .blinkqr svg'), pipCode);
  // typed on a tablet as shown, with the space (#320)
  const tctx2 = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'dark', locale: 'en-GB', hasTouch: true, isMobile: true });
  const typ = await tctx2.newPage(); typ.errs = []; watch(typ, typ.errs);
  await typ.goto(B + '/tablet'); await typ.fill('#tbcode', pipCode.replace('\u00a0', ' ').toLowerCase());
  await typ.waitForSelector('#tbgo:not([disabled])'); await typ.screenshot({ path: watch.shot('boardhp-tablet-typed-1024-dark.png') }); await typ.click('#tbgo');
  // #292: the tablet waits; Pip's phone shows "A screen wants to join the board" and Pip taps Allow
  const card = await a.waitForSelector('#brallow:not([hidden]) [data-brallow]', { timeout: 15000 }).then(() => true).catch(() => false);
  ok('Pip\'s phone asks to Allow the screen that typed the code (#292)', card && await typ.isVisible('#tbback'));
  if (card) await a.click('#brallow [data-brallow]');
  const typed = await typ.waitForURL(new RegExp('/board/' + tid + '$'), { timeout: 15000 }).then(() => true).catch(() => false);
  ok('…typed on a tablet as shown, space and all, it opens the board', typed && !typ.errs.length, typ.url());
  await a.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));
  await a.screenshot({ path: watch.shot('boardhp-pip-tablet-panel-390-dark.png') });
  ok('…with End board link in view on the phone, no scrolling', await a.$eval('#bpanel [data-act="linkend"]', e => { const r = e.getBoundingClientRect(), p = e.closest('#bpanel').getBoundingClientRect(); return r.bottom <= p.bottom && r.top >= p.top; }));
  await d.goto(B + '/dm.html#settings'); await d.waitForSelector('#dmboard');
  await d.waitForSelector('#dmboard [data-endlink]', { timeout: 8000 }).catch(() => {});
  const line = await d.textContent('#dmboard .dmlinks').catch(() => '');
  ok('the DM\'s Map card lists Pip\'s link by name', /Pip Mossbottom’s map link/.test(line), line);
  await d.screenshot({ path: watch.shot('boardhp-dm-card-1280-light.png'), clip: await d.$eval('#dmboard', e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, width: r.width, height: r.height }; }), fullPage: true });
  await d.click('#dmboard [data-endlink]');
  await d.waitForFunction(() => !document.querySelector('#dmboard [data-endlink]'), null, { timeout: 5000 }).catch(() => {});
  ok('the DM ends it: gone from the card', !(await d.$('#dmboard [data-endlink]')));
  const pst = await call(a, '/api/board/link/status', { table: tid });
  ok('…and Pip\'s link is off', pst.s === 200 && pst.j.active === false, pst);
  ok('no errors on Corwin\'s board', !h.errs.length, h.errs.slice(0, 5));
  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
