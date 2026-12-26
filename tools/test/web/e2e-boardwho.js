// Who is who on a phone's map (#1158, #1164; web/board.js signsNow, paintPop and popClear, web/board.css .sgn, web/board-bar.js).
// Why: at Fit on a phone a party's tokens were plain dots, so only colour told them apart; the token card lay over the tools;
// and a long press low on the map pressed an item of the menu that opened under the finger.
// A code table, a party of eight standing together (two K's, two P's, a 30-letter name, Æ) and ten enemies far off, by API;
// the DM's phone at 320 and 390 px, light and dark. Checks:
//   - at Fit every party token shows its sign, all different, at least 7.5 px high type, 4.5:1 on its tile, and no other token over it;
//   - the token card ends below the tools, or the tools go while it is open; the token stands clear of it; closing it puts the
//     view back, unless the map was moved meanwhile;
//   - a long press on a token in the lower half: the menu stays after the lift and the token is still there; a tap on an item works;
//   - Handouts, Scenes and Table screen fold their help behind "?".
//   - a phone opens on signs you can read, 28 px squares or more, upright and sideways, and again after a turn (#1171);
//   - in a fight the next one's dashes stand on a dark band and the active tile differs by its shape too (#1171);
//   - held sideways, the token card stands beside the tools and the whole party (#1171).
// Screenshots: boardwho-*.png in $OUT.
// Run: node tools/test/web/e2e-boardwho.js [server URL], or through bash tools/verify.sh e2e-boardwho.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), path = require('path');
const B = watch.B, { ok, call } = watch, ROOT = path.join(__dirname, '..', '..', '..');
const NAMES = ['Kestra', 'Kael', 'Pip', 'Pippa', 'Ægir', 'Benachrichtigungseinstellungen', 'Ilse of the Drowned Bells', 'Mo'];
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), su = await watch.su(B), PW = watch.PW;
    const post = async (p, body, tok) => { const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tok, ...watch.OWN }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + JSON.stringify(j)); return j; };
    const d = await watch.make(b, 'bwd' + t + '@example.test', { width: 390, height: 844 }, true, { extraHTTPHeaders: watch.OWN, colorScheme: 'light', reducedMotion: 'reduce' });
    const code = await watch.codeTable(d, 'Who is who'), tid = (await call(d, '/api/tables')).j.tables[0].id;
    const { compact } = new Function('PACK', 'CLASS_MODULES', 'DATA_V', fs.readFileSync(ROOT + '/src/engine/01-model.js', 'utf8') + '\nreturn {compact};')({}, undefined, 0);
    const heroes = [];
    for (const i of NAMES.keys()) {
      const email = 'bwp' + i + t + '@example.test', ddb = 900000001 + i % 3;
      await post('/api/collections/users/records', { email, password: PW, passwordConfirm: PW }, su);
      const a = await post('/api/collections/users/auth-with-password', { identity: email, password: PW }, ''), raw = JSON.parse(fs.readFileSync(ROOT + '/tools/test/fixtures/ddb/' + ddb + '.json', 'utf8'));
      const S = compact(raw.data || raw); S.syncedAt = '2026-11-24T10:00:00.000Z';
      const c = await post('/api/collections/characters/records', { ddb_id: ddb, owner: a.record.id, data: S, visibility: 'public' }, a.token);
      await post('/api/tables/join', { code, character: c.id }, a.token); heroes.push(c.id);
    }
    const copies = [...Array(10)].map((_, i) => ({ id: 'gobc' + i, t: 'gobt', name: 'Goblin ' + (i + 1), max: 7, hp: 7, cond: [] }));
    ok('(set-up) the fight', (await call(d, '/api/foes/fight', { table: tid, fight: { types: { gobt: { id: 'gobt', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [] } }, copies, num: { gobt: 10 } } })).s === 200);
    await call(d, '/api/board/open', { table: tid });
    const put = await call(d, '/api/board/layout', { table: tid, grid: { sq: 100, ox: 0, oy: 0, show: true }, place: heroes.map((id, j) => ({ k: 'c', id, x: 4 + j % 2, y: 4 + Math.floor(j / 2), sz: 1, sp: 6 }))
      .concat(copies.map((c, j) => ({ k: 'f', id: c.id, x: 24 + j % 5, y: 4 + Math.floor(j / 5) * 2, sz: 1, sp: 6 }))) });
    ok('(set-up) eight heroes and ten goblins stand on the map', put.s === 200, put);
    for (const [i, id] of heroes.entries()) await call(d, '/api/board/name', { table: tid, id, n: NAMES[i] });
    await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length === 18);
    const frames = () => d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const settled = () => d.waitForFunction(() => !document.getAnimations().some(x => x.playState === 'running'));
    const box = s => d.evaluate(q => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, x: r.left + r.width / 2, y: r.top + r.height / 2, seen: getComputedStyle(e).visibility !== 'hidden' && r.height > 0 }; }, s);
    const tok = id => '.btok[data-id="' + id + '"]';

    // ── What a phone opens on (#1171) ──
    const seenParty = () => d.evaluate(ids => { const q = ids.map(id => document.querySelector('.btok[data-id="' + id + '"] .bface').getBoundingClientRect()), z = new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a;
      return { sq: Math.round(100 * z), all: q.every(r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('.btok')) }; }, heroes);
    await d.addInitScript(k => { try { localStorage.removeItem(k); } catch (_) {} }, 'dt-board-view-' + tid);   // every visit here is a first one
    for (const [w, h] of [[320, 640], [390, 844], [844, 390]]) {
      await d.goto('about:blank'); await d.setViewportSize({ width: w, height: h });
      await d.goto(B + '/board/' + tid); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length === 18); await frames();
      const q = await seenParty(); ok('#1171. ' + w + ' × ' + h + ': a first visit opens on the whole party, on squares of 28 px or more', q.sq >= 28 && q.all, q);
    }
    await d.setViewportSize({ width: 390, height: 844 }); await frames();
    { const q = await seenParty(); ok('#1171. the phone turned upright: the party reads again', q.sq >= 28 && q.all, q); }

    // ── The signs ──
    for (const [w, h, dark] of [[320, 640, 0], [390, 844, 0], [320, 640, 1], [390, 844, 1]]) {
      const at = w + (dark ? ' dark' : ' light');
      await d.emulateMedia({ colorScheme: dark ? 'dark' : 'light' }); await d.setViewportSize({ width: w, height: h }); await frames(); await watch.tool(d, '[data-act="fit"]'); await settled();
      const q = await d.evaluate(ids => { const z = new DOMMatrix(getComputedStyle(document.querySelector('#bworld')).transform).a;
        const lum = c => { const v = c.map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
        return ids.map(id => { const f = document.querySelector('.btok[data-id="' + id + '"] .bface'), s = getComputedStyle(f, '::before'), bg = getComputedStyle(f).backgroundColor.match(/[\d.]+/g).map(Number).slice(0, 3), r = f.getBoundingClientRect();
          const c = /^color/.test(getComputedStyle(f).backgroundColor) ? bg : bg.map(x => x / 255);
          return { sign: s.content.replace(/"/g, ''), px: Math.round(parseFloat(s.fontSize) * z * 10) / 10, ratio: Math.round(1.05 / (lum(c) + .05) * 10) / 10,
            over: [[.5, .5], [.2, .5], [.8, .5]].some(([x, y]) => { const e = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); return !e || !e.closest('.btok[data-id="' + id + '"]'); }) }; }); }, heroes);
      ok('#1158. ' + at + ': at Fit every party token has a sign, all different', new Set(q.map(x => x.sign)).size === 8 && q.every(x => x.sign && x.sign !== 'none') && q[2].sign === 'Pi' && q[3].sign === 'Pp', q);
      ok('#1158. ' + at + ': …large enough, white on its colour at 4.5:1, nothing over it', q.every(x => x.px >= 7.5 && x.ratio >= 4.5 && !x.over), q);
      const foes = await d.evaluate(() => [...document.querySelectorAll('.btok.foe .bface')].map(f => getComputedStyle(f, '::before').content.replace(/"/g, '')));
      ok('#1158. ' + at + ': …and every goblin its letter and number', new Set(foes).size === 10 && foes.every(x => /^G\d+$/.test(x)), foes);
      await d.screenshot({ path: watch.shot('boardwho-fit-' + w + (dark ? '-dark' : '') + '.png') });
    }
    // in a fight: nothing that hangs off a token lies over the next one's letter, and the turn still shows
    { const list = heroes.map((c, i) => ({ n: NAMES[i], t: 20 - i, c })), since = Date.now() - 9000;
      const r = await call(d, '/api/tables/turns', { table: tid, turns: { since, round: 1, cur: 2, list }, dm: { since, round: 1, cur: 2, list: list.map(x => Object.assign({ k: 'c:' + x.c }, x)) } });
      ok('#1158. in a fight the active token is gold', r.s === 200 && await watch.until(d, i => { const e = document.querySelector('.btok[data-id="' + i + '"].active .bface'); return !!e && getComputedStyle(e).backgroundColor === 'rgb(242, 190, 75)'; }, heroes[2]), r);
      const seen = await d.evaluate(() => [...document.querySelectorAll('.sgn.tight')].map(e => ({ n: e.getAttribute('aria-label'), off: [...e.querySelectorAll('.bhp,.bconds,.bht')].filter(x => x.getClientRects().length).map(x => x.className) })).filter(x => x.off.length));
      ok('#1158. …and no bar, icon or arrow lies over a letter', !seen.length && await d.evaluate(i => getComputedStyle(document.querySelector('.btok[data-id="' + i + '"]'), '::before').display === 'none', heroes[2]), seen);
      { const look = i => d.evaluate(id => { const s = getComputedStyle(document.querySelector('.btok[data-id="' + id + '"] .bface')); return { r: s.borderTopLeftRadius, bg: s.backgroundImage, o: s.outlineStyle + ' ' + s.outlineColor, band: s.boxShadow }; }, i), now = await look(heroes[2]), next = await look(heroes[3]);
        ok('#1171. the active tile has another shape than its neighbours, not only another colour', now.r === '0px' && next.r !== '0px' && /gradient/.test(now.bg), { now, next });
        ok('#1171. the next one: white dashes on a dark band', next.o === 'dashed rgb(255, 255, 255)' && next.band.includes('rgb(27, 20, 9)'), next); }
      await d.screenshot({ path: watch.shot('boardwho-fight-390-dark.png') });
      // the open card in a fight: its token isn't under the turn strip either
      await d.touchscreen.tap(...Object.values(await box(tok(heroes[1]) + ' .bface')).slice(4, 6)); await d.waitForSelector('#bpop:not([hidden])'); await settled();
      { const strip = await box('#bturnbar'), k = await box(tok(heroes[1]) + ' .bface'), pop = await box('#bpop'); ok('#1158. …the open card\'s token stands between the turn strip and the card', k.top >= strip.bottom && k.bottom <= pop.top, { strip, k, pop }); }
      await d.click('#bpop [data-act="closepop"]'); await d.waitForSelector('#bpop', { state: 'hidden' });
      // at the size a phone opens on, whose turn it is and who is next stay in view beside the card (#1171)
      await d.reload(); await d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelectorAll('.btok').length === 18 && !document.querySelector('#bturnbar').hidden); await settled();
      { const p = await box(tok(heroes[1]) + ' .bface'); await d.touchscreen.tap(p.x, p.y); } await d.waitForSelector('#bpop:not([hidden])'); await settled();
      { const pop = await box('#bpop'), strip = await box('#bturnbar'), two = [await box(tok(heroes[2]) + ' .bface'), await box(tok(heroes[3]) + ' .bface')]; ok('#1171. …and the active and the next token stand clear of the open card', two.every(r => r.top >= strip.bottom && r.bottom <= pop.top), { pop, strip, two }); }
      // turned with the card open, and back: its token stands beside it, not under it
      for (const [w, h] of [[844, 390], [390, 844]]) { await d.setViewportSize({ width: w, height: h }); await frames(); await settled();
        const pop = await box('#bpop'), k = await box(tok(heroes[1]) + ' .bface'); ok('#1171. turned to ' + w + ' × ' + h + ' with the card open: its token shows', k.top >= 0 && k.left >= 0 && (k.bottom <= pop.top || k.right <= pop.left), { pop, k }); }
      await d.click('#bpop [data-act="closepop"]'); await d.waitForSelector('#bpop', { state: 'hidden' });
      // a row lower: in view beside the card too (it takes half a phone, not 70 %); and a tablet's card starts under the turn strip
      { const list2 = heroes.map((c, i) => ({ n: NAMES[i], t: 20 - i, c })), turns = { since, round: 1, cur: 4, list: list2 }; await call(d, '/api/tables/turns', { table: tid, turns, dm: { since, round: 1, cur: 4, list: list2.map(x => Object.assign({ k: 'c:' + x.c }, x)) } }); await watch.until(d, i => !!document.querySelector('.btok[data-id="' + i + '"].active'), heroes[4]); await settled();
        { const p = await box(tok(heroes[2]) + ' .bface'); await d.touchscreen.tap(p.x, p.y); } await d.waitForSelector('#bpop:not([hidden])'); await settled();
        const pop = await box('#bpop'), strip = await box('#bturnbar'), three = []; for (const i of [2, 4, 5]) three.push(await box(tok(heroes[i]) + ' .bface'));
        ok('#1171. …the active and the next one a row lower stand clear of the card too', three.every(r => r.top >= strip.bottom - 8 && r.bottom <= pop.top), { pop, strip, three });
        await d.setViewportSize({ width: 820, height: 1180 }); await frames(); await settled(); const pt = await box('#bpop'), sb = await box('#bturnbar');
        ok('#1171. on a tablet the card starts below the turn strip and ends on the screen', pt.top >= sb.bottom && pt.bottom <= 1180, { pt, sb });
        await d.setViewportSize({ width: 390, height: 844 }); await frames(); await settled(); }
      await d.click('#bpop [data-act="closepop"]'); await d.waitForSelector('#bpop', { state: 'hidden' });
      ok('(set-up) the fight ends', (await call(d, '/api/tables/turns', { table: tid, turns: {}, dm: {} })).s === 200 && await watch.until(d, () => document.querySelector('#bturnbar').hidden || !document.querySelector('.btok.active'))); }
    await d.emulateMedia({ colorScheme: 'light' });

    // the party strip shows the same signs, readable in both themes (its fill named a colour that doesn't exist: dark on dark in light)
    await watch.tool(d, '#bribbtn');
    for (const scheme of ['light', 'dark']) { await d.emulateMedia({ colorScheme: scheme }); await settled();
      const q = await d.evaluate(() => [...document.querySelectorAll('#bribbon .bribi span')].map(e => { const c = getComputedStyle(e), n = v => v.match(/[\d.]+/g).slice(0, 3).reduce((a, x) => a + +x, 0) / 3; return { t: e.textContent, gap: Math.round(Math.abs(n(c.color) - n(c.backgroundColor))) }; }));
      ok('#1158. ' + scheme + ': the party strip has the same eight signs, readable', q.length === 8 && new Set(q.map(x => x.t)).size === 8 && q.some(x => x.t === 'Pp') && q.every(x => x.gap > 120), q); }
    await d.emulateMedia({ colorScheme: 'light' }); await watch.tool(d, '#bribbtn');

    // ── The token card ──
    for (const [w, h] of [[320, 568], [320, 640], [390, 844], [844, 390]]) {
      await d.setViewportSize({ width: w, height: h }); await frames(); await watch.tool(d, '[data-act="fit"]'); await settled();
      const was = await box(tok(heroes[0]));
      await d.touchscreen.tap(was.x, was.y); await d.waitForSelector('#bpop:not([hidden])'); await settled(); await frames();
      const id = await d.evaluate(() => document.querySelector('.btok.open').dataset.id), pop = await box('#bpop'), rail = await box('#bbar'), tk = await box(tok(id));
      ok('#1158. ' + w + ' × ' + h + ': the open card and the tools don\'t overlap', !rail.seen || rail.bottom <= pop.top || rail.right <= pop.left, { pop, rail });
      if (h > 500) ok('#1158. ' + w + ' × ' + h + ': its token shows above the card, clear of the tools', tk.bottom <= pop.top && tk.top >= 0 && (!rail.seen || tk.left >= rail.right || tk.top >= rail.bottom), { tk, pop, rail });
      if (h < 500) { const party = await seenParty(); ok('#1171. ' + w + ' × ' + h + ': sideways, the tools and the whole party stay in view beside the card', rail.seen && party.all && tk.right <= pop.left && pop.bottom <= h, { party, rail, tk, pop }); }
      ok('#1158. ' + w + ' × ' + h + ': the tap that opened the card pressed nothing on it', await d.evaluate(i => { const k = BOARD.state().tokens.find(x => x.id === i); return k.sz === 1 && !k.ti; }, id));
      if (h > 500) ok('#1158. ' + w + ' × ' + h + ': the open token is white, inside its own tile', await d.evaluate(i => { const s = getComputedStyle(document.querySelector('.btok[data-id="' + i + '"] .bface')); return s.backgroundColor === 'rgb(255, 255, 255)' && document.querySelectorAll('.btok.open').length === 1; }, id));
      await d.screenshot({ path: watch.shot('boardwho-card-' + w + 'x' + h + '.png') });
      await d.click('#bpop [data-act="closepop"]'); await d.waitForSelector('#bpop', { state: 'hidden' });
      const now = await box(tok(heroes[0])); ok('#1158. ' + w + ' × ' + h + ': closed, the map is back where it was and the tools show', Math.abs(now.y - was.y) < 1 && Math.abs(now.x - was.x) < 1 && (await box('#bbar')).seen, { was, now });
    }
    await d.setViewportSize({ width: 390, height: 844 }); await frames(); await watch.tool(d, '[data-act="fit"]'); await settled();
    { const p = await box(tok(heroes[0])); await d.touchscreen.tap(p.x, p.y); await d.waitForSelector('#bpop:not([hidden])'); await settled();
      await watch.tool(d, '[data-act="fit"]'); await settled(); const mid = await box(tok(heroes[0]));
      await d.click('#bpop [data-act="closepop"]').catch(() => {}); await d.waitForSelector('#bpop', { state: 'hidden' }); const end = await box(tok(heroes[0]));
      ok('#1158. the map moved while the card was open: it stays where it was put', Math.abs(end.y - mid.y) < 1, { mid, end }); }

    // ── A long press low on the map (#1164) ──
    { const p = await box(tok(heroes[7])), cdp = await d.context().newCDPSession(d), touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(p.x), y: Math.round(y) }] });
      ok('(set-up) the held token stands in the lower half', p.y > 844 / 2, p);
      await touch('touchStart', p.y); await d.waitForSelector('#bctx', { timeout: 3000 }); const m = await box('#bctx'); await touch('touchEnd'); await frames();
      ok('#1164. the menu opens under the finger and stays when it lifts', m.top < p.y && !!(await d.$('#bctx')) && !(await d.$('.btok.sel')), { m, y: p.y });
      await d.tap('#bctx .bctxi >> nth=0'); ok('#1164. …and the next tap picks an item', await watch.until(d, () => !document.querySelector('#bctx') && !!document.querySelector('.btok.sel'))); await d.keyboard.press('Escape'); }

    // ── Help behind "?" (#1112) ──
    for (const [btn, panel] of [['#bhobtn', '#bhopanel'], ['#bscbtn', '#bscpanel'], ['#btabbtn', '#bpanel']]) {
      await watch.tool(d, btn); await d.waitForSelector(panel + ':not([hidden]) .bhelpbtn');
      await settled(); const vis = () => d.evaluate(s => [...document.querySelectorAll(s + ' .bhow')].map(e => e.getClientRects().length > 0), panel), before = await vis();
      await d.screenshot({ path: watch.shot('boardwho-help' + panel.replace('#', '-') + '.png') });
      const q0 = await box(panel + ' .bhelpbtn'); await d.click(panel + ' .bhelpbtn'); const after = await vis(), q1 = await box(panel + ' .bhelpbtn');
      ok('#1112. ' + panel + ': the "?" stays under the finger', Math.abs(q0.y - q1.y) < 1, { q0, q1 });
      ok('#1112. ' + panel + ': its help folds behind "?"', before.length > 0 && !before.includes(true) && !after.includes(false), { before, after });
      if (btn === '#btabbtn') { await d.click('#bpanel [data-act="linkmake"]'); await d.waitForSelector('#bpanel .blinkqr svg'); await settled();
        const s = await d.evaluate(() => { const p = document.querySelector('#bpanel'); return { h: p.offsetHeight, need: p.scrollHeight, most: Math.floor(innerHeight * .55), held: p.style.maxHeight }; });
        ok('#1112. with the help open, a new code gets the panel\'s full room', !s.held && s.h >= Math.min(s.need, s.most) - 2, s); }
      await d.click(panel + ' .bhelpbtn'); await d.click(panel + ' .bpx');
    }
    ok('no errors on the page', !d.errs.length, d.errs.slice(0, 5));
  } finally { await b.close(); }
})().catch(e => { console.error('FAIL', e); process.exit(1); });
