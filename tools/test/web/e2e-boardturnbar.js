// The DM's turn strip on the board (#863 slice 3; web/board.js paintTurnbar and tbStep, web/board.css .bturnbar; the
// server step is slice 1, server/pb_hooks/table.pb.js /api/tables/turns/step). Spec: the project doc
// claude/board-turns-spec.md, "The board (slice 3)" and checks 11, 14-18. Why: the DM and co-DM run turns from the map
// (Back and Next turn on their board, the round and who's up by the DM's own name for it) without DM Tools at every
// turn, while players, the board-link tablet and spectators see nothing new and no Hidden seat's name reaches them.
// A code table: the DM (laptop), Pip's player (phone), Corin's player (co-DM, 1024 laptop), Shade's player (seat
// Hidden), a board-link tablet; a 16-enemy fight with a 60-character name. The DM's whole order is sent as DM Tools does.
//   11. the DM's Next turn → Pip's board says "Your turn" within 2 s
//   14. a double tap steps once; a step another screen beat: "The turn moved on another screen" and the server's turn
//   15. the co-DM's board has the strip and it works; Pip's board and the tablet have none; a removed co-DM's strip goes
//   16. offline: both buttons off; an enemy's turn: the DM Tools line; a Hidden seat's turn: no line, the seat's name
//       to the DM, "A hidden figure" to Pip; Back on the first turn: the server's no, Back off
//   17. #bmode at 1024: plain text (no border, no background)
//   18. screenshots (boardturnbar-*.png in $OUT) at 320, 390, 844 × 390, 1024 × 768, 768 × 1024 and 1440, free and in
//       turns (the 60-character name up), light, and dark at 390 and 1440
//   #1334: nobody is called before the first Next turn; "Your turn!" says the move too; Next turn stays put when Build
//       opens; conditions clear of the AC; the DM Tools line only for an enemy that recharges or has legendary actions, also
//       when the step's answer beats the live record; 200 % text: the whole name of whose turn it is; the no-map note's gap
//   #1002: a reconnect's slow read of the table never puts an older turn back over a newer one
// Run: node tools/test/web/e2e-boardturnbar.js [server URL], or through bash tools/verify.sh e2e-boardturnbar.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, call } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'tbd' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    const code = await watch.codeTable(d, 'Fight night at Thornwall Keep');
    const seat = async (n, link, view, touch) => { const p = await watch.make(b, 'tb' + n + t + '@example.test', view, touch, opts); await watch.addChar(p, 'https://www.dndbeyond.com/characters/' + link); p.sheetUrl = p.url(); return p; };
    await d.context().addInitScript(() => { const add = EventSource.prototype.addEventListener;   // window.__deaf: the live table record doesn't arrive (#1334)
      EventSource.prototype.addEventListener = function (n, f, o) { return add.call(this, n, /^tables\//.test(n) ? e => { if (!window.__deaf) f.call(this, e); } : f, o); }; });
    const a = await seat('a', '900000002', { width: 390, height: 844 }, true);   // Pip, phone
    const c = await seat('c', '900000003', { width: 1024, height: 768 }, false);   // Corin, the co-DM
    const s = await seat('s', '900000001', { width: 390, height: 844 }, true);   // Shade, Hidden (#806)
    await s.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
      await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'hidden' }) }); }, s.cid);
    for (const p of [a, c, s]) await watch.joinCode(p, code);
    await s.context().close();
    const tid = await a.evaluate(() => SR.table && SR.table.id);
    ok('(set-up) three seats at the DM\'s table', !!tid, tid);
    ok('(set-up) the DM names Corin\'s player co-DM', (await call(d, '/api/tables/codm', { table: tid, character: c.cid })).s === 200);

    const LONG = 'Archpriest Malvoreth the Unending, Keeper of the Drowned Bells'.slice(0, 60);
    const ty = (id, name, hp) => ({ id, name, ac: 13, hp, kind: 'Medium humanoid', atk: [] });
    const types = { gobt: ty('gobt', 'Goblin', 7), skel: ty('skel', 'Skeleton', 13), ogre: ty('ogre', 'Ogre', 59), drag: ty('drag', 'Young Red Dragon', 178), arch: { ...ty('arch', LONG, 90), la: 3 } };
    const copies = [], init = {};
    const add = (id, tt, name, hp) => { copies.push({ id, t: tt, name, max: hp, hp, cond: [] }); init[name.toLowerCase()] = [id]; };
    for (let i = 1; i <= 8; i++) add('gobc' + i, 'gobt', 'Goblin ' + i, 7);
    for (let i = 1; i <= 5; i++) add('skel' + i, 'skel', 'Skeleton ' + i, 13);
    add('ogre1', 'ogre', 'Ogre', 59); add('drag1', 'drag', 'Young Red Dragon', 178); add('arch1', 'arch', LONG, 90);
    copies.find(x => x.id === 'skel1').cond = ['Prone', 'Poisoned', 'Stunned', 'Blinded']; copies.find(x => x.id === 'skel2').cond = ['Prone'];   // (#1334)
    ok('(set-up) the DM\'s 16-enemy fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, init, num: { gobt: 8, skel: 5, ogre: 1, drag: 1, arch: 1 }, lair: false } })).s === 200);
    await call(d, '/api/board/open', { table: tid });
    const place = [a.cid, c.cid].map((id, i) => ({ k: 'c', id, x: 3 + i * 2, y: 14, sp: 6 }))
      .concat(copies.map((x, i) => ({ k: 'f', id: x.id, x: 4 + (i % 8) * 3, y: 2 + Math.floor(i / 8) * 4, sz: /ogre|drag/.test(x.t) ? 2 : 1, sp: 6 })));
    { const r = await call(d, '/api/board/layout', { table: tid, place }); ok('(set-up) the DM places 18 (the Hidden seat stays off the map)', r.s === 200, r); }

    // the DM's whole order, as DM Tools sends it (#863 slice 2): Corin, Pip, Goblin 1, Shade (Hidden seat), the archpriest, the rest
    const ORDER = [{ k: 'c:' + c.cid, n: 'Corin', t: 20, c: c.cid }, { k: 'c:' + a.cid, n: 'Pip', t: 18, c: a.cid }, { k: 'm:goblin 1', n: 'Goblin 1', t: 16 },
      { k: 'c:' + s.cid, n: 'Shade', t: 15, c: s.cid }, { k: 'm:' + LONG.toLowerCase(), n: LONG, t: 14 }]
      .concat(copies.filter(x => x.id !== 'gobc1' && x.id !== 'arch1').map((x, i) => ({ k: 'm:' + x.name.toLowerCase(), n: x.name, t: 13 - i })));
    const sendOrder = (cur, since) => call(d, '/api/tables/turns', { table: tid,
      turns: { since, round: 1, cur: Math.min(cur, 2), list: ORDER.filter(x => x.n !== 'Shade').slice(0, 3).map(x => Object.assign({ n: x.n, t: x.t }, x.c ? { c: x.c } : {})) },
      dm: { since, round: 1, cur, list: ORDER } });
    const turnsNow = async () => ((await call(d, '/api/collections/tables/records/' + tid)).j || {}).turns || {};

    // ── the boards ────────────────────────────────────────────────────────────────────────────────────────────────
    const open = async p => { await p.goto(B + '/board/' + tid); await p.waitForSelector('#bbar'); await p.waitForFunction(() => document.body.classList.contains('ready')); };
    const pics = []; await a.context().route(u => /dndbeyond/.test(u.hostname) && /\.(png|jpe?g|webp)$/i.test(u.pathname), r => { pics.push(r.request().url()); r.abort(); });   // (#939: Pip's picture never loads)
    for (const p of [d, a, c]) await open(p);
    const link = await call(d, '/api/board/link', { table: tid });
    const tctx = await b.newContext({ ...opts, viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
    const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); const terrs = []; watch(tab, terrs);
    await tab.goto(B + '/tablet#' + link.j.code); await tab.waitForSelector('#tbback');
    for (let i = 0; i < 100; i++) { const r = (await call(d, '/api/board/link/status', { table: tid })).j || {};
      const w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []); if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await tab.waitForTimeout(200); }
    await tab.waitForURL(/\/board\//, { timeout: 20000 }); await tab.waitForFunction(() => document.body.classList.contains('ready'));

    const shown = (p, sel) => p.evaluate(x => { const e = document.querySelector(x); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && getComputedStyle(e).display !== 'none' && r.width > 0; }, sel);
    const text = (p, sel) => p.evaluate(x => (document.querySelector(x) || {}).textContent || '', sel);
    const until = (p, fn, arg, ms) => watch.until(p, fn, arg, ms || 8000);
    const stripSays = (p, re) => until(p, r => new RegExp(r).test((document.querySelector('#bturnbar .btbround') || {}).textContent || ''), re.source);
    const VIEWS = [['320', 320, 640], ['390', 390, 844], ['844x390', 844, 390], ['1024', 1024, 768], ['768x1024', 768, 1024], ['1440', 1440, 900]];
    const frames = () => d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the layout after a resize
    const shots = async tag => { for (const [n, w, h] of VIEWS) { await d.setViewportSize({ width: w, height: h }); await frames(); await d.screenshot({ path: watch.shot('boardturnbar-' + tag + '-' + n + '.png') }); }
      await d.emulateMedia({ colorScheme: 'dark' }); await d.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));   // the colours have faded over
      for (const [n, w, h] of [VIEWS[1], VIEWS[5]]) { await d.setViewportSize({ width: w, height: h }); await frames(); await d.screenshot({ path: watch.shot('boardturnbar-' + tag + '-' + n + '-dark.png') }); }
      await d.emulateMedia({ colorScheme: 'light' }); await d.setViewportSize({ width: 1280, height: 800 }); };

    // ── free movement: no strip; 17: #bmode plain text ──────────────────────────────────────────────────────────────
    ok('free: no strip on the DM\'s board', !(await shown(d, '#bturnbar')));
    await d.setViewportSize({ width: 1024, height: 768 });
    const plain = await d.evaluate(() => { const m = getComputedStyle(document.querySelector('#bmode')); return { bg: m.backgroundColor, sh: m.boxShadow, bd: m.borderStyle, txt: document.querySelector('#bmode').textContent }; });
    ok('17. #bmode at 1024: plain text, no border, no background', plain.bg === 'rgba(0, 0, 0, 0)' && plain.sh === 'none' && plain.bd === 'none' && /Free/.test(plain.txt), plain);
    await d.setViewportSize({ width: 1280, height: 800 });
    await shots('free');

    // ── New fight, nobody has rolled (#1111): what the sheet says, and no turn to step to ───────────────────────────
    const none = { since: Date.now() - 9000, round: 1, cur: 0, list: [] }, fresh = await call(d, '/api/tables/turns', { table: tid, turns: none, dm: none });   // (one time for both: #1285)
    ok('(set-up) a new fight with an empty order', fresh.s === 200, fresh);
    ok('#1111. before anyone rolls the strip says "Round 1: Roll Initiative!"', await stripSays(d, /^Round 1: Roll Initiative!$/), await text(d, '#bturnbar'));
    ok('#1111. …without Back or Next turn, and Pip sees no strip', !(await shown(d, '[data-act=turnback]')) && !(await shown(d, '[data-act=turnnext]')) && !(await shown(a, '#bturnbar')) && !(await shown(a, '#bround')));
    // #1123: tokens stand on the board and there is no map: on a phone the note is gone, and its button is in Build › Maps
    for (const w of [320, 390]) { await d.setViewportSize({ width: w, height: 844 }); await frames();
      ok('#1123. ' + w + ': no "Choose a map" note over the tokens', !(await shown(d, '#bempty')) && await d.evaluate(() => !document.querySelector('#bempty').hidden)); }
    await watch.tool(d, '#bmapsbtn'); ok('#1123. …the same button is in Build › Maps', await until(d, () => { const e = document.querySelector('#bpanel [data-act=pickmap]'); return !!e && e.getBoundingClientRect().height >= 36; }));
    await d.screenshot({ path: watch.shot('boardturnbar-maps-390.png') }); await d.keyboard.press('Escape'); await d.setViewportSize({ width: 1280, height: 800 }); await frames();
    ok('#1123. …on a laptop the note stays', await shown(d, '#bempty'));
    // …and the whole-board view keeps every token clear of the note, and on a phone of the tools
    for (const w of [320, 390, 1024, 1440]) { await d.setViewportSize({ width: w, height: w > 640 ? 800 : 700 }); await frames(); await watch.tool(d, '[data-act="fit"]'); await d.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));
      const hid = await d.evaluate(() => { const box = ['#bempty', '#bbar'].map(q => document.querySelector(q).getBoundingClientRect()).filter(r => r.height);
        return [...document.querySelectorAll('.btok')].filter(e => { const t = e.getBoundingClientRect(); return t.left < 0 || t.right > innerWidth || box.some(b => t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top); }).map(e => e.getAttribute('aria-label')); });
      ok('#1123. ' + w + ': at Fit no token is behind the note or the tools', !hid.length, hid); }
    await shots('unrolled');

    // ── turns on ───────────────────────────────────────────────────────────────────────────────────────────────────
    let since = Date.now() - 5000;
    // #1334: while everyone rolls the top of the order changes; nobody is called before the DM's first Next turn (as on the sheet, #1326)
    for (const p of [a, c]) await p.evaluate(() => { window.__called = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.id === 'turnalert') window.__called.push(n.className); }))).observe(document.body, { childList: true }); });
    for (let i = 0; i < 8; i++) { const top = i % 2 ? a : c, n = i % 2 ? 'Pip' : 'Corin', rest = { n: 'Goblin 1', t: 5 }, list = [{ n, t: 10 + i, c: top.cid }, rest];
      const dm = list.map(x => ({ k: x.c ? 'c:' + x.c : 'm:goblin 1', ...x })); await call(d, '/api/tables/turns', { table: tid, turns: { since, round: 1, cur: 0, list }, dm: { since, round: 1, cur: 0, list: dm } });
      for (const p of [a, c]) await until(p, n => document.querySelector('.btok.active') && new RegExp(n).test((document.querySelector('#bround') || {}).title || (document.querySelector('.btbround') || {}).title || ''), n); }
    { const got = [await a.evaluate(() => __called), await c.evaluate(() => __called)]; ok('#1334. 8 first throws, the top of the order changes each time: nobody is called', !got.flat().length, got); }
    ok('(set-up) the DM\'s whole order is sent at Corin\'s turn', (await sendOrder(0, since)).s === 200);
    ok('the DM\'s board: the strip, "Round 1, Corin’s turn"', await stripSays(d, /^Round 1, Corin’s turn$/), await text(d, '#bturnbar'));
    // #939 G4 (claude/vtt-gaps-spec.md): the turn's token ringed with a ▶, the next character dashed, on every board
    const cls = (p, id) => p.evaluate(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'); return e ? e.className : ''; }, id);
    const mark = (p, id) => p.evaluate(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'); return e ? getComputedStyle(e, '::before').content : ''; }, id);
    ok('G4. Corin\'s turn: his token rings with a ▶ on Pip\'s board', await until(a, id => /\bactive\b/.test((document.querySelector('.btok[data-id="' + id + '"]') || {}).className || ''), c.cid)
      && /▶/.test(await mark(a, c.cid)), await cls(a, c.cid));
    ok('G4. …Pip, next, gets the dashed ring on the DM\'s board and his own', /\bnext\b/.test(await cls(d, a.cid)) && /\bnext\b/.test(await cls(a, a.cid)) && !/\bactive\b/.test(await cls(a, a.cid)));
    // #939 (24 Dec): the turn in words, not only a ring; the next ring 2 px on screen at any zoom, never thicker than the turn's
    const lab = (p, sel) => p.evaluate(s => (document.querySelector(s) || { getAttribute() { return ''; } }).getAttribute('aria-label') || '', sel);
    ok('#939. a screen reader hears it: Corin "taking their turn", Pip "up next"', /, taking their turn$/.test(await lab(a, '.btok[data-id="' + c.cid + '"]')) && /, up next$/.test(await lab(a, '.btok[data-id="' + a.cid + '"]')),
      [await lab(a, '.btok[data-id="' + c.cid + '"]'), await lab(a, '.btok[data-id="' + a.cid + '"]')]);
    { const w = await d.evaluate(id => { const f = document.querySelector('.btok[data-id="' + id + '"] .bface'), z = 1 / parseFloat(getComputedStyle(f).getPropertyValue('--iz')); return { z, next: parseFloat(getComputedStyle(f).outlineWidth) * z, on: parseFloat(/0px 0px 0px ([\d.]+)px/.exec(getComputedStyle(document.querySelector('.btok.active .bface')).boxShadow)[1]) * z }; }, a.cid);
      ok('#939. the next ring: about 2 px on screen when the map is small, thinner than the turn\'s', w.z < 0.7 && w.next >= 1.6 && w.on > w.next, w); }
    { const r = await d.evaluate(id => { const f = document.querySelector('.btok[data-id="' + id + '"] .bface'), w = f.closest('#bworld'), was = w.style.getPropertyValue('--iz');
        const o = [0.25, 0.5, 1, 1.3, 1.5, 2.5, 4].map(z => { w.style.setProperty('--iz', String(1 / z)); return [z, parseFloat(getComputedStyle(f).outlineWidth) * z]; }); w.style.setProperty('--iz', was); return o; }, a.cid);
      ok('#939. …and stays thin zoomed in: 1.4 to 4 px on screen from 25 % to 400 %', r.every(x => x[1] >= 1.4 && x[1] <= 4), r); }
    { const r = await d.evaluate(([one, two]) => [one, two].map(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'), had = e.className; e.classList.add('active', 'sel');
        const b = getComputedStyle(e, '::before'), k = getComputedStyle(e, '::after'), f = getComputedStyle(e.querySelector('.bface')), z = 1 / parseFloat(f.getPropertyValue('--iz'));
        const o = { w: e.offsetWidth, over: e.offsetHeight - parseFloat(b.bottom), clear: parseFloat(b.marginBottom) + parseFloat(k.top), ring: parseFloat(/0px 0px 0px ([\d.]+)px/.exec(f.boxShadow)[1]) * z }; e.className = had; return o; }), [c.cid, 'ogre1']);
      ok('#939. the ▶ stands over its token, clear of a picked one\'s ✓, a 2 × 2 enemy too; the picked ring stays 3 px', r[1].w > r[0].w * 1.8 && r.every(x => Math.abs(x.over) < 1 && x.clear >= 0 && x.ring >= 2.9), r); }
    ok('…one round line: the title card\'s round and #bmode go', !(await shown(d, '#bround')) && !(await shown(d, '#bmode')));
    ok('15. the co-DM\'s board has the strip too', await stripSays(c, /Corin’s turn/));
    await until(a, () => !document.querySelector('#bround').hidden); await until(tab, () => !document.querySelector('#bround').hidden);
    ok('15. Pip\'s board and the tablet: no strip, their round line stays', !(await shown(a, '#bturnbar')) && !(await shown(tab, '#bturnbar')) && await shown(a, '#bround') && await shown(tab, '#bround'));
    { const sz = await d.evaluate(() => [...document.querySelectorAll('#bturnbar button')].map(x => { const r = x.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); }));
      ok('Back and Next turn: 44 px at least', sz.length === 2 && sz.every(x => x >= 44), sz); }
    { const pos = await d.evaluate(() => { const k = [...document.querySelector('#bcl').children].filter(x => !x.hidden && getComputedStyle(x).display !== 'none').map(x => x.id); return k; });
      ok('1280: the strip sits in the top cluster, before Saved', pos.indexOf('bturnbar') >= 0 && (pos.indexOf('bsave') < 0 || pos.indexOf('bturnbar') < pos.indexOf('bsave')), pos); }

    // 11: Next turn → Pip's board says "Your turn" within 2 s
    const t0 = Date.now(); await d.click('#bturnbar [data-act=turnnext]');
    const yours = await until(a, () => { const e = document.querySelector('#turnalert.mine'); return !!e && /Your turn/.test(e.textContent); }, null, 2000);
    ok('11. Next turn: Pip\'s board says "Your turn" within 2 s', yours, Date.now() - t0);
    ok('…the strip: "Round 1, Pip’s turn"', await stripSays(d, /^Round 1, Pip’s turn$/));
    ok('#1334. …and the banner says how far he may move, as the card under it does', await until(a, () => { const s = document.querySelector('#turnalert.mine .small'), m = document.querySelector('#bmove'); return !!s && /^Your move: 6 squares$/.test(s.textContent) && s.textContent === m.textContent; }), await text(a, '#turnalert'));
    await a.screenshot({ path: watch.shot('boardturnbar-yourturn-390.png') });
    const cardSeen = () => a.evaluate(() => getComputedStyle(document.querySelector('.btitle')).opacity);
    { const under = await cardSeen(); await a.click('#turnalert .x'); ok('#1334. the title card is out of sight under the banner and back when it closes', under === '0' && await cardSeen() === '1', under); }

    // 16: an enemy's turn: the DM Tools line; a Hidden seat's turn: none, the seat's name to the DM only
    await d.click('#bturnbar [data-act=turnnext]');
    ok('G4. Goblin 1\'s turn: its token rings on the DM\'s board, Goblin 2\'s doesn\'t', await until(d, () => /\bactive\b/.test((document.querySelector('.btok[data-id="gobc1"]') || {}).className || ''))
      && !/\bactive\b/.test(await cls(d, 'gobc2')), [await cls(d, 'gobc1'), await cls(d, 'gobc2')]);
    ok('#1334. a goblin has neither recharge nor legendary actions: no DM Tools line', !(await shown(d, '#bturnbar .btbfoe')));
    ok('G4. …and on the co-DM\'s', await until(c, () => /\bactive\b/.test((document.querySelector('.btok[data-id="gobc1"]') || {}).className || '')));
    ok('G4. …never on Pip\'s board or the tablet (no enemy ring off the DM side)', !(await a.$('.btok.active')) && !(await tab.$('.btok.active')),
      [await cls(a, 'gobc1'), await cls(tab, 'gobc1')]);
    await d.click('#bturnbar [data-act=turnnext]');
    ok('16. a Hidden seat\'s turn: the strip names Shade to the DM', await stripSays(d, /Shade’s turn/));
    ok('16. …no DM Tools line on it', !(await shown(d, '#bturnbar .btbfoe')));
    ok('16. …Pip\'s board reads "A hidden figure", never Shade', await until(a, () => /A hidden figure/.test(document.querySelector('#bround').textContent)) && !/Shade/.test(await a.evaluate(() => document.body.textContent)));
    await d.click('#bturnbar [data-act=turnback]');
    ok('Back: Goblin 1 again', await stripSays(d, /Goblin 1’s turn/));

    // 14: a double tap steps once
    let steps = 0; const count = r => { if (/\/api\/tables\/turns\/step$/.test(r.url())) steps++; }; d.on('request', count);
    const before = await turnsNow();
    await d.evaluate(() => { const n = document.querySelector('#bturnbar [data-act=turnnext]'); n.click(); n.click(); });
    await stripSays(d, /Shade’s turn/); await d.waitForFunction(() => !document.querySelector('#bturnbar [data-act=turnnext]').disabled); d.off('request', count);   // (the strip idle again: a second request would have gone with the first tap)
    const after = await turnsNow();
    ok('14. a double tap: one request, one step (Shade, not past)', steps === 1 && await stripSays(d, /Shade’s turn/) && after.at > before.at, { steps, before: before.cur, after: after.cur });

    // 14: the co-DM steps while the DM's step is on its way: the server says no, the strip shows the server's turn
    await d.route('**/api/tables/turns/step', async route => {
      const now = await turnsNow(); await call(c, '/api/tables/turns/step', { table: tid, dir: 1, at: now.at }); await route.continue(); }, { times: 1 });
    await d.click('#bturnbar [data-act=turnnext]');
    ok('14. a step another screen beat: "The turn moved on another screen"', await until(d, () => /The turn moved on another screen/.test(document.querySelector('#bturnbar .btbmsg').textContent)), await text(d, '#bturnbar'));
    ok('14. …and the strip shows the server\'s turn (the archpriest, the DM\'s own 60-character name)', await stripSays(d, /^Round 1, Archpriest Malvoreth/), await text(d, '#bturnbar .btbround'));
    ok('16. an enemy with legendary actions: "Recharge and legendary actions: DM Tools" under the strip', await until(d, () => !document.querySelector('#bturnbar .btbfoe').hidden)
      && /Recharge and legendary actions: DM Tools/.test(await text(d, '#bturnbar .btbfoe')));
    { const w = await d.evaluate(() => { const e = document.querySelector('#bturnbar .btbround'); return { title: e.title, over: e.scrollWidth > e.clientWidth }; });
      ok('…the whole name is its hover text', w.title.indexOf('Keeper of the Drowned') > 0, w); }
    await shots('turns');
    { await d.setViewportSize({ width: 320, height: 640 });
      const fit = await d.evaluate(() => { const r = e => e.getBoundingClientRect(), bar = r(document.querySelector('#bturnbar')), round = document.querySelector('#bturnbar .btbround .turnnm');   // (only the name in it is cut, #1030)
        const tops = [...document.querySelectorAll('.btop > *:not([hidden])')].map(r).filter(x => x.width).map(x => x.bottom);
        return { right: Math.round(bar.right), left: Math.round(bar.left), w: innerWidth, top: Math.round(bar.top), topBar: Math.round(Math.max(...tops)), cut: round.scrollWidth > round.clientWidth,
          ell: getComputedStyle(round).textOverflow, side: document.documentElement.scrollWidth <= innerWidth }; });
      ok('320: the strip under the top bar, inside the screen, the round line cut with an ellipsis', fit.right <= fit.w && fit.left >= 0 && fit.top >= fit.topBar && fit.cut && fit.ell === 'ellipsis' && fit.side, fit);
      await d.setViewportSize({ width: 1280, height: 800 }); }

    // 15: the co-DM's Next works, and the DM's strip follows a change it didn't make (GET /api/tables/turns/dm)
    await c.click('#bturnbar [data-act=turnnext]');
    ok('15. the co-DM\'s Next turn steps the table', await stripSays(c, /Goblin 2’s turn/));
    ok('…and the DM\'s strip follows it', await stripSays(d, /Goblin 2’s turn/));

    // ── #1334: small points on the map ──
    { const ring = (id, on) => until(d, ([id, on]) => /\bactive\b/.test((document.querySelector('.btok[data-id="' + id + '"]') || {}).className || '') && !document.querySelector('#bturnbar .btbfoe').hidden === on, [id, on]);
      await ring('gobc2', false); await d.evaluate(() => { window.__deaf = true; });
      await d.click('#bturnbar [data-act=turnback]'); ok('#1334. the answer before the live record: the archpriest rings, with the DM Tools line', await ring('arch1', true));
      await d.click('#bturnbar [data-act=turnnext]'); ok('#1334. …then Goblin 2, without it', await ring('gobc2', false));
      await d.evaluate(() => { window.__deaf = false; }); }
    for (const w of [1440, 1280, 1024, 920, 768]) { await d.setViewportSize({ width: w, height: 800 }); await frames(); const at = () => d.evaluate(() => { const r = document.querySelector('[data-act=turnnext]').getBoundingClientRect(); return [r.left, r.top, r.right]; });
      const was = await at(); await watch.tool(d, '#bcoverbtn'); await until(d, () => !document.querySelector('#bdone').hidden); await frames(); const now = await at();
      ok('#1334. ' + w + ': Next turn stays in place when Build opens, inside its strip', was.every((x, i) => Math.abs(x - now[i]) < 1) && await d.evaluate(() => document.querySelector('[data-act=turnnext]').getBoundingClientRect().right <= document.querySelector('#bturnbar').getBoundingClientRect().right), { was, now });
      if (w > 900) { const o = await d.evaluate(() => { const f = document.querySelector('.btbfoe'), was = f.hidden; f.hidden = false; const r = f.getBoundingClientRect(), p = document.querySelector('.bpanel:not([hidden])').getBoundingClientRect(); f.hidden = was; return { line: r.right, panel: p.left }; });
        ok('#1334. ' + w + ': …and the DM Tools line would end before the open panel', o.line <= o.panel, o); }
      ok('#1334. ' + w + ': …with the whole "Goblin 2", its number too', await d.evaluate(() => { const n = document.querySelector('.btbround .turnnm'); return n.textContent === 'Goblin 2' && n.scrollWidth <= n.clientWidth; }));
      await d.click('#bdone'); await until(d, () => document.querySelector('#bdone').hidden); }
    await d.setViewportSize({ width: 1280, height: 800 }); await frames();
    for (const z of [0.56, 1, 2]) { const r = await d.evaluate(z => { const s = BOARD.state().tokens.find(t => t.id === 'skel1'), c = BOARD.geom.sqToWorld(s.x, s.y); BOARD.view.set({ z, cx: c.x, cy: c.y, sx: 640, sy: 400 });
        return ['skel1', 'skel2', 'ogre1'].map(id => { const e = document.querySelector('.btok[data-id="' + id + '"]'), A = e.querySelector('.bac').getBoundingClientRect(), C = e.querySelector('.bconds').getBoundingClientRect(); return { ac: A.width > 0, conds: C.width > 0, over: A.width > 0 && C.width > 0 && A.right > C.left && A.bottom > C.top }; }); }, z);
      ok('#1334. zoom ' + z + ': four conditions stand clear (the AC gives way), one leaves the AC, and so does none', r[0].conds && !r[0].ac && r[1].conds && r[1].ac && !r[1].over && r[2].ac, r); }
    await d.screenshot({ path: watch.shot('boardturnbar-conditions.png') }); await watch.tool(d, '[data-act="fit"]');
    // the no-map note under the title card on a phone: the table screen, and Pip's with large text
    const gap = p => p.evaluate(() => { const c = document.querySelector('.btitle').getBoundingClientRect(), n = document.querySelector('#bempty').getBoundingClientRect(), m = document.querySelector('#bround .turnnm'); return { gap: Math.round(n.top - c.bottom), h: n.height, lines: document.querySelector('#bround').scrollHeight - document.querySelector('#bround').clientHeight, name: m.textContent, w: m.getBoundingClientRect().width }; });
    await d.click('#bturnbar [data-act=turnback]'); await stripSays(d, /Archpriest/); for (let i = 0; i < 4; i++) { const k = await text(d, '#bturnbar .btbround'); if (/Pip/.test(k)) break; await d.click('#bturnbar [data-act=turnback]'); await until(d, k => document.querySelector('.btbround').textContent !== k && !document.querySelector('[data-act=turnback]').disabled, k); }
    await until(tab, () => /Pip/.test(document.querySelector('#bround').textContent)); await tab.setViewportSize({ width: 390, height: 844 }); await tab.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    { const g = await gap(tab); ok('#1334. the table screen on a phone: 8 px at least between the title card (three lines) and the no-map note', g.h > 0 && g.gap >= 8 && await shown(tab, '#bmove'), g); }
    ok('#1334. …and its dots have no condition icons', await tab.evaluate(() => document.querySelector('#btokens').classList.contains('dots') && getComputedStyle(document.querySelector('.btok[data-id="skel1"] .bconds')).display === 'none'));
    await tab.screenshot({ path: watch.shot('boardturnbar-tablescreen-390.png') }); await tab.setViewportSize({ width: 1024, height: 768 });
    { const cdp = await a.context().newCDPSession(a); await cdp.send('Page.enable'); await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } }); await a.setViewportSize({ width: 320, height: 640 });
      await a.evaluate(() => { const e = document.querySelector('#turnalert'); if (e) e.remove(); }); await a.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const card = () => a.evaluate(() => { const c = document.querySelector('.btitle').getBoundingClientRect(), t = document.querySelector('.btok.mine').getBoundingClientRect(), m = document.querySelector('#bmove'), n = document.querySelector('#bround .turnnm'); return { free: !(t.left < c.right && t.right > c.left && t.top < c.bottom && t.bottom > c.top), move: m.hidden ? '' : m.textContent, cut: m.scrollHeight - m.clientHeight, name: n.textContent, w: n.getBoundingClientRect().width, note: document.querySelector('#bempty').getBoundingClientRect().height }; });
      const g = await card(); ok('#1334. 320 px with 200 % text, his own turn: the whole move line, his token in sight, no note over the map', g.move === 'Your move: 6 squares' && g.cut <= 1 && g.free && !g.note, g);
      await a.screenshot({ path: watch.shot('boardturnbar-320-200.png') });
      await d.click('#bturnbar [data-act=turnnext]'); await until(a, () => /Goblin 1/.test(document.querySelector('#bround').textContent)); { const g = await card(); ok('#1334. …an enemy\'s turn: its whole name', g.name === 'Goblin 1' && g.w > 60 && !g.move, g); }
      await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } }); await a.setViewportSize({ width: 390, height: 844 }); }
    for (let i = 0; i < 6 && !/Goblin 2/.test(await text(d, '#bturnbar .btbround')); i++) { const k = await text(d, '#bturnbar .btbround'); await d.click('#bturnbar [data-act=turnnext]'); await until(d, k => document.querySelector('.btbround').textContent !== k && !document.querySelector('[data-act=turnnext]').disabled, k); }

    // 16: offline, both buttons off
    await d.context().setOffline(true);
    ok('16. offline: Back and Next turn are off', await until(d, () => [...document.querySelectorAll('#bturnbar button')].every(x => x.disabled)));
    const back = d.waitForResponse(r => r.url().endsWith('/api/board/open'));
    await d.context().setOffline(false);
    ok('…and on again when back', await until(d, () => [...document.querySelectorAll('#bturnbar button')].every(x => !x.disabled), null, 20000));
    await (await back).finished();

    // #1002: a reconnect reads the table again; a new fight arrives live while that read is still on its way. The late
    // answer (the old order) must not come back over it, or the next Back is refused as "moved on another screen"
    let letGo, asked; const held = new Promise(r => { letGo = r; }), reading = new Promise(r => { asked = r; });
    // (offline first, then every read held: a read left over from the reconnect above took the one hold, and this one's
    // answer came before the test listened, #1266)
    await d.context().setOffline(true); await until(d, () => document.querySelector('#bturnbar [data-act=turnnext]').disabled);
    await d.route(u => u.pathname === '/api/tables', async route => { asked(); await held; await route.continue(); });
    const oldRead = d.waitForResponse(r => new URL(r.url()).pathname === '/api/collections/tables/records/' + tid);   // the old order, read before the new fight
    await d.context().setOffline(false);
    await reading; await (await oldRead).finished();

    // the first turn of a new fight: Back is the server's no, then off
    since = Date.now() - 1000; await sendOrder(0, since);
    await stripSays(d, /^Round 1, Corin’s turn$/);
    const boardRead = d.waitForResponse(r => r.url().endsWith('/api/board/open'));   // sent once the held read has been taken in
    letGo(); await (await boardRead).finished(); await frames();
    ok('#1002: a late read of the table doesn\'t bring the old turn back', await stripSays(d, /^Round 1, Corin’s turn$/), await text(d, '#bturnbar .btbround'));
    await d.waitForFunction(() => !document.querySelector('#bturnbar [data-act=turnback]').disabled);
    await d.click('#bturnbar [data-act=turnback]');
    ok('Back on the first turn: "This is the first turn of the fight", Back off', await until(d, () => /first turn of the fight/.test(document.querySelector('#bturnbar .btbmsg').textContent)
      && document.querySelector('#bturnbar [data-act=turnback]').disabled && !document.querySelector('#bturnbar [data-act=turnnext]').disabled), await text(d, '#bturnbar'));

    // 15: a removed co-DM's strip goes on its next step (404)
    await call(d, '/api/tables/codm', { table: tid, character: '' });
    await c.click('#bturnbar [data-act=turnnext]');
    ok('15. a removed co-DM: the strip goes', await until(c, () => document.querySelector('#bturnbar').hidden));
    ok('…and the turn didn\'t move', (await turnsNow()).cur === 0);

    // #939 G3 (claude/vtt-gaps-spec.md): the party row
    await d.setViewportSize({ width: 1280, height: 800 });
    const rib = p => p.evaluate(() => { const r = document.querySelector('#bribbon'); if (!r || r.hidden) return null; const b = r.getBoundingClientRect();
      return { ids: [...r.querySelectorAll('.bribi')].map(x => x.dataset.id), down: [...r.querySelectorAll('.bribi.down')].map(x => x.dataset.id), l: b.left, r: b.right, h: b.height, top: b.top }; });
    const both = [a.cid, c.cid].sort().join();
    ok('G3. the DM\'s board: no row until View › Party (it would cover tokens)', (await rib(d)) === null);
    await watch.tool(d, '#bribbtn');
    ok('G3. …then the party row with both placed characters', await until(d, () => !!document.querySelector('#bribbon:not([hidden]) .bribi')) && (await rib(d)).ids.slice().sort().join() === both, await rib(d));
    ok('G3. …the tablet: the row too', await until(tab, () => !!document.querySelector('#bribbon:not([hidden]) .bribi')), await rib(tab));
    ok('G3. Pip\'s phone: no row until he switches it on', (await rib(a)) === null);
    await watch.tool(a, '#bribbtn');
    const pr = await until(a, () => !!document.querySelector('#bribbon:not([hidden]) .bribi')) && await rib(a);
    ok('G3. …View › Party: both characters, Shade (Hidden) never (the server keeps a Hidden seat off every board, board.pb.js)', !!pr && pr.ids.slice().sort().join() === both, pr);
    // #939 (24 Dec): a portrait that won't load is the initial in the row too, as on its token (Pip's D&D Beyond picture is refused in this test)
    ok('#939. a portrait that won\'t load: the initial, no broken picture', pics.length > 0 && await until(a, id => { const e = document.querySelector('#bribbon .bribi[data-id="' + id + '"]'); return !!e && !e.querySelector('img') && e.querySelector('span').textContent === 'P'; }, a.cid), pics.length);
    { const on = await a.evaluate(id => { const e = document.querySelector('#bribbon .bribi[data-id="' + id + '"]'); return { say: e.getAttribute('aria-label'), mark: getComputedStyle(e, '::before').content }; }, c.cid);
      ok('#939. the row marks Corin\'s turn with a ▶ and in words, Pip next with the dashed ring', /▶/.test(on.mark) && /, taking their turn$/.test(on.say)
        && await a.evaluate(id => getComputedStyle(document.querySelector('#bribbon .bribi[data-id="' + id + '"] span')).outlineStyle, a.cid) === 'dashed', on); }
    { const sp = await a.context().newPage(); await sp.goto(a.sheetUrl); await sp.waitForSelector('#vitals'); await watch.saved(sp).catch(() => {});   // the play record the DM's HP change needs
      await sp.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;   // a Private sheet refuses the DM's HP change: Party
        await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); }, a.cid);
      await sp.close(); }
    { const r = await call(d, '/api/board/hp', { table: tid, character: a.cid, delta: -999 }); ok('(set-up) the DM takes Pip to 0 HP', r.s === 200, r); }
    ok('G3. Pip down: grey on the DM\'s row and his own', await until(d, id => !!document.querySelector('#bribbon .bribi.down[data-id="' + id + '"]'), a.cid)
      && await until(a, id => !!document.querySelector('#bribbon .bribi.down[data-id="' + id + '"]'), a.cid));
    await d.click('#bribbon .bribi[data-id="' + c.cid + '"]'); await d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const mid = await d.evaluate(id => { const r = document.querySelector('.btok[data-id="' + id + '"]').getBoundingClientRect(); return { dx: r.left + r.width / 2 - innerWidth / 2, dy: r.top + r.height / 2 - innerHeight / 2 }; }, c.cid);
    ok('G3. a tap on Corin: the DM\'s view centres on his token', Math.abs(mid.dx) < 4 && Math.abs(mid.dy) < 4, mid);
    await a.setViewportSize({ width: 320, height: 700 }); await a.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const r320 = await rib(a);
    const seen = await a.evaluate(() => { const r = document.querySelector('#bribbon').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && !!e.closest('#bribbon'); });
    ok('G3. 320 px: one line at the bottom, inside the screen, nothing over it', !!r320 && r320.h < 56 && r320.l >= 0 && r320.r <= 320 && r320.top > 350 && seen, [r320, seen]);
    await a.screenshot({ path: watch.shot('boardturnbar-ribbon-320.png') }); await d.screenshot({ path: watch.shot('boardturnbar-ribbon-1280.png') });
    // a player on their own turn holds the token (which a player can't pick while turns are on), then drags it: told once, not twice (the review of #1223)
    ok('(set-up) Pip\'s turn', (await sendOrder(1, Date.now() - 1000)).s === 200); await open(a); await watch.tool(a, '[data-act="fit"]'); await until(a, () => /Pip|Your/.test((document.querySelector('#bturnbar') || {}).textContent || ''));
    { const k = '.btok[data-id="' + a.cid + '"]', r = await a.$eval(k, e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; });
      await a.evaluate(() => { window.__t = []; new MutationObserver(l => l.forEach(x => x.addedNodes.forEach(n => __t.push(n.textContent)))).observe(document.querySelector('#btoasts'), { childList: true }); });
      await a.mouse.move(r.x, r.y); await a.mouse.down(); await a.waitForFunction(() => __t.length > 0); await a.mouse.move(r.x + r.w / 2, r.y, { steps: 4 }); await a.mouse.move(r.x + r.w, r.y, { steps: 4 }); await a.mouse.up(); await a.waitForTimeout(400);
      const said = await a.evaluate(() => __t.filter(x => /can.t move that token/i.test(x))); ok('a held, then dragged token on your own turn: the message shows once', said.length === 1, await a.evaluate(() => __t)); }

    ok('no page errors', !d.errs.length && !a.errs.length && !c.errs.length && !terrs.length, d.errs.concat(a.errs, c.errs, terrs));
  } catch (e) { ok('the run finished', false, String(e && e.stack || e)); }
  finally { await b.close(); }
})();
