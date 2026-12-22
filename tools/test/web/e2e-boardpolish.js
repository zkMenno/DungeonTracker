// Map Mode polish from the 19 Dec audit, measured on screen (#1027 to #1030; web/board.js and board.css, the sheet's
// tips and turn strip in src/engine/99-start.js and 23b-turns.js; placing itself: e2e-boardplace.js). Why: each of these
// was a thing on top of another thing, or two things that looked the same, which only boxes and pixels can catch.
// A DM (laptop) at a table with 3 heroes and 11 enemies of one type with a very long name, two maps, one of them hidden:
// - #1027: 11 enemies, 11 different labels on the map and in the tray (what shows, not the whole text); no two AC labels
//   overlap at any zoom, the open token's shows whole; the long name takes two lines at most in the token's card, a tap
//   shows it all;
// - #1028: fogged and revealed parts of a map differ by the same contrast in light and dark, on a dark map and a pale
//   one; a hidden map has its frame and label; Clear all fog is last and in the danger colour; at 820, 659 and 390 the
//   Fog panel leaves at least 60 % of the screen's height free;
// - #1029: "n more" stands beside the tray's chips; the party ribbon lies under an open panel; the DM with a hero of their
//   own gets no "Your turn!"; with the Staging bar (staging.localhost, the same server) nothing of the top bar is
//   under it and Next turn takes a tap; on a player's sheet the tips wait while a fight runs and close under the menu;
// - #1030: a group's turn reads "… group’s turn" on the sheet and the board, and at 390 the end of the line shows; the
//   table's name isn't stacked letter by letter at 659; the button, panel and /tablet page all say Table screen.
// Screenshots: boardpolish-*.png in $OUT. Run: node tools/test/web/e2e-boardpolish.js [server URL].
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, SB = B.replace(/\/\/(127\.0\.0\.1|localhost)/, '//staging.localhost'), { ok, call } = watch;
const NAME = 'Bartholomew the Tremendously Verbose, Warden of the Gate';
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), opts = { extraHTTPHeaders: watch.OWN };
    const d = await watch.make(b, 'bod' + t + '@example.test', { width: 1280, height: 800 }, false, opts);
    await watch.addChar(d, 'https://www.dndbeyond.com/characters/900000003');   // the DM's own hero, seated too
    const sheet = d.url(), code = await watch.codeTable(d, 'Polishing night');
    await d.goto(sheet); await d.waitForSelector('#vitals'); await watch.joinCode(d, code);
    const p = await watch.make(b, 'bop' + t + '@example.test', { width: 390, height: 844 }, true, opts);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000001'); const tid = await watch.joinCode(p, code);
    const p2 = await watch.make(b, 'boq' + t + '@example.test', { width: 390, height: 844 }, true, opts);
    await watch.addChar(p2, 'https://www.dndbeyond.com/characters/900000002'); await watch.joinCode(p2, code); await p2.context().close();
    // no type icon ("Warden" kind unknown): the token shows letters only, the audit's "eleven F tokens"
    const types = { wrdn: { id: 'wrdn', name: NAME, ac: 12, hp: 20, kind: '', atk: [] } }, copies = [];
    for (let i = 1; i <= 11; i++) copies.push({ id: 'wrdn' + i, t: 'wrdn', name: NAME + ' ' + i, max: 20, hp: 20, cond: [] });
    ok('the fight of 11 is saved', (await call(d, '/api/foes/fight', { table: tid, fight: { types, copies, num: { wrdn: 11 } } })).s === 200);
    const ready = () => d.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('#btray .btitem'), null, { timeout: 20000 });
    const until = (fn, arg, ms = 8000) => d.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
    const theme = async x => { await d.evaluate(x => document.documentElement.setAttribute('data-theme', x), x); await d.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running')); };
    const size = async (width, height) => { await d.setViewportSize({ width, height }); await d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
    await d.goto(B + '/board/' + tid); await ready();
    // two flat maps, 1200 × 800 each: near black, and pale parchment
    const pic = c => d.evaluate(c => { const k = document.createElement('canvas'); k.width = 1200; k.height = 800; const x = k.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1200, 800); return k.toDataURL('image/png').split(',')[1]; }, c).then(s => Buffer.from(s, 'base64'));
    for (const [i, c] of ['#1c1a18', '#e3d6b4'].entries()) { await d.setInputFiles('#bfile', { name: 'm.png', mimeType: 'image/png', buffer: await pic(c) }); await until(n => { const l = [...document.querySelectorAll('#bmaps img')]; return l.length === n && l.every(e => e.complete && e.naturalWidth); }, i + 1, 20000); }

    // ── The tray (#1027, #1029) ──
    await d.click('#btray [data-gopen^="t:"]'); await d.waitForSelector('#btray [data-place=f]'); await size(1280, 800);
    ok('1280: the whole group fits, no "n more"', !(await d.$('#btray .btmore')));
    await size(820, 800); await d.waitForSelector('#btray .btmore');
    const tray = await d.evaluate(() => { const chips = [...document.querySelectorAll('#btray [data-place=f]')], m = document.querySelector('#btray .btmore').getBoundingClientRect(), box = document.querySelector('#btray .btrayin').getBoundingClientRect();
      return { seen: chips.map(c => { const n = c.querySelector('.nmn'), r = n && n.getBoundingClientRect(), o = c.getBoundingClientRect(); return n && r.right <= o.right && r.width > 0 ? n.textContent.trim() : ''; }), cues: document.querySelectorAll('.btmore').length, apart: m.left >= box.right - 1, m: [m.left, box.right] }; });
    ok('the tray\'s 11 chips each show their own number', new Set(tray.seen.filter(Boolean)).size === 11, tray.seen);
    ok('toasts stand above the tray, never on its chips', await d.evaluate(() => { const l = [...document.querySelectorAll('.btoast')]; return l.length > 0 && l.every(e => e.getBoundingClientRect().bottom <= document.querySelector('#btray').getBoundingClientRect().top); }));
    for (const w of [820, 390, 1280]) { await size(w, 800); for (let i = 0; i < 2; i++) await d.click('#btray [data-gopen^="t:"]');
    ok(w + ': opening the group shows its first member, its own chip and ▴', await until(() => { const o = document.querySelector('.btrayin').getBoundingClientRect(); return ['[data-place=f]', '[data-gopen^="t:"]', '.grp.foe'].every(s => { const r = document.querySelector('#btray ' + s).getBoundingClientRect(); return r.left >= o.left - 1 && r.right <= o.right + 1 && r.bottom <= o.bottom + 1 && r.top >= o.top - 1; }); }, null, 3000));
    if (w === 390) ok('390: at least 3 numbers of the open group stand whole', await until(() => { const o = document.querySelector('.btrayin').getBoundingClientRect(); return [...document.querySelectorAll('#btray [data-place=f]')].filter(c => { const r = c.getBoundingClientRect(); return r.left >= o.left - 1 && r.right <= o.right + 1 && r.bottom <= o.bottom + 1 && r.top >= o.top - 1; }).length >= 3; }, null, 3000)); }
    ok('one "n more", beside the chips', tray.cues === 1 && tray.apart, tray);
    await d.screenshot({ path: watch.shot('boardpolish-tray.png') });
    await d.click('[data-placeall]'); await until(() => document.querySelectorAll('.btok.foe').length === 11);

    // ── Tokens (#1027) ──
    const labels = await d.$$eval('.btok.foe', l => l.map(e => { const x = e.querySelector('.bbadge'); return x && !x.hidden ? x.textContent : e.querySelector('.bini').textContent; }));
    ok('11 enemies of one type show 11 different labels', new Set(labels).size === 11, labels);
    for (const z of [0.12, 0.3, 0.45, 0.6, 1]) {
      const r = await d.evaluate(z => { const s = BOARD.state().tokens.find(t => t.foe), g = BOARD.geom, c = g.sqToWorld(s.x, s.y); BOARD.view.set({ z, cx: c.x, cy: c.y, sx: 640, sy: 400 });
        const l = [...document.querySelectorAll('.btok .bac')].map(e => e.getBoundingClientRect()).filter(r => r.width); let hit = 0;
        const out = [...document.querySelectorAll('.btok .bac')].filter(e => { const b = e.getBoundingClientRect(), t = e.closest('.btok').getBoundingClientRect(); return b.width && (b.left < t.left - 1 || b.right > t.right + 1); }).length;
        l.forEach((a, i) => l.slice(i + 1).forEach(b => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hit++; })); return { shown: l.length, hit, out }; }, z);
      ok('zoom ' + z + ': an AC label keeps to its own token, off its neighbours', r.out === 0, r);
      ok('zoom ' + z + ': no two AC labels overlap', r.hit === 0 && (z < 0.56 ? r.shown === 0 : r.shown >= 11), r);
    }
    const tiny = await d.evaluate(() => { const s = BOARD.state().tokens.find(t => t.foe), c = BOARD.geom.sqToWorld(s.x, s.y); BOARD.view.set({ z: 0.2, cx: c.x, cy: c.y, sx: 640, sy: 400 });
      return [...document.querySelectorAll('.btok.foe')].map(e => { const b = e.querySelector('.bbadge:not([hidden])') || e.querySelector('.bini'), r = b.getBoundingClientRect(); return { t: b.innerText.trim(), x: r.x, y: r.y, r: r.right, b: r.bottom }; }); });
    ok('20 px squares: 11 labels, none over another', new Set(tiny.map(x => x.t)).size === 11 && !tiny.some((a, i) => tiny.slice(i + 1).some(b => a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1)), tiny);
    await d.evaluate(() => { const s = BOARD.state().tokens.find(t => t.foe), c = BOARD.geom.sqToWorld(s.x, s.y); BOARD.view.set({ z: 1, cx: c.x, cy: c.y, sx: 640, sy: 400 }); });
    await d.click('.btok.foe .bface'); await d.waitForSelector('#bpop:not([hidden]) .bpnm');
    const card = () => d.evaluate(() => { const e = document.querySelector('#bpop .bpnm'), lh = parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.3; return { lines: Math.round(e.getBoundingClientRect().height / lh), num: document.querySelector('#bpop .nmn').getBoundingClientRect().width > 0, cut: e.scrollHeight > e.clientHeight + 2 }; });
    ok('zoomed far out, the open token still shows its AC', await d.evaluate(() => { const v = BOARD.view.get(); BOARD.view.set({ z: 0.3, cx: 0, cy: 0, sx: 300, sy: 300 }); const r = document.querySelector('.btok.open .bac').getBoundingClientRect(), t = document.querySelector('.btok.open .bac').textContent; BOARD.view.set({ z: v.z, cx: 0, cy: 0, sx: v.x, sy: v.y }); return r.width > 0 && t === 'AC 12'; }));
    const c1 = await card(); ok('the token\'s card: the long name on two lines at most, its number showing', c1.lines <= 2 && c1.num, c1);
    await d.click('#bpop [data-act=popname]'); const c2 = await card(); ok('…a tap shows it whole', !c2.cut, c2);
    await d.click('#bpop [data-act=closepop]');

    // ── Fog (#1028) ──
    const ids = await d.$$eval('#bmaps img', l => l.map(e => e.dataset.id));
    await d.evaluate(() => { BOARD.view.set({ z: 0.28, cx: 1250, cy: 400, sx: 500, sy: 400 }); });
    // one map at a time in the test: the left half fogged ("0.k" runs are cells; drawn here with the panel's own rectangle)
    await watch.tool(d, '#bfogbtn'); await d.click('[data-act=fogtool][data-add="1"]'); await d.click('[data-act=fogshape][data-rect="1"]');
    const box = i => d.evaluate(i => { const r = document.querySelectorAll('#bmaps img')[i].getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, i);
    for (const i of [0, 1]) { const r = await box(i); await d.mouse.move(r.x + 2, r.y + 2); await d.mouse.down(); await d.mouse.move(r.x + r.w / 2, r.y + r.h - 2, { steps: 5 }); await d.mouse.up(); await until(n => document.querySelectorAll('#bfog canvas').length === n, i + 1); await d.waitForFunction(() => !document.querySelector('.bfogrect')); }
    // contrast between a patch of fog and the same map in the clear, from a screenshot (WCAG ratio of the brightest stripe or
    // the fog's average, whichever differs more)
    const contrast = async i => { const r = await box(i), png = (await d.screenshot()).toString('base64');
      return d.evaluate(async ([png, r]) => { const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode(); const k = document.createElement('canvas'); k.width = im.width; k.height = im.height; const x = k.getContext('2d'); x.drawImage(im, 0, 0);
        const lum = (fx) => { const D = x.getImageData(Math.round(r.x + r.w * fx), Math.round(r.y + r.h * 0.84), 40, 24).data, L = []; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          for (let i = 0; i < D.length; i += 4) L.push(0.2126 * f(D[i]) + 0.7152 * f(D[i + 1]) + 0.0722 * f(D[i + 2])); L.sort((a, b) => a - b); return { avg: L.reduce((a, b) => a + b) / L.length, top: L[Math.floor(L.length * 0.92)] }; };
        const R = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fog = lum(0.12), clear = lum(0.7); return Math.max(R(fog.avg, clear.avg), R(fog.top, clear.top)); }, [png, r]); };
    await d.evaluate(() => { const g = document.querySelector('#bgrid'); g.style.visibility = 'hidden'; });
    const seen = {}; for (const th of ['light', 'dark']) { await theme(th); seen[th] = [await contrast(0), await contrast(1)]; }
    await d.evaluate(() => { document.querySelector('#bgrid').style.visibility = ''; });
    ok('fogged against revealed: the same contrast in light and dark, on a dark and a pale map', [0, 1].every(i => Math.abs(seen.light[i] - seen.dark[i]) < 0.1 && seen.dark[i] >= 1.5), seen);
    const end = await d.evaluate(() => { const l = [...document.querySelectorAll('#bpanel button')], e = l[l.length - 1], c = [...document.querySelectorAll('[data-act=fogtool]')].pop(); return { last: e.dataset.act === 'fogall' && e.dataset.v === '', red: getComputedStyle(e).color !== getComputedStyle(c).color, gap: e.getBoundingClientRect().top - c.getBoundingClientRect().bottom }; });
    ok('Clear all fog comes last, in the danger colour, away from Clear fog', end.last && end.red && end.gap > 60, end);
    for (const [w, h] of [[820, 1180], [659, 900], [390, 844]]) { await size(w, h); const free = await d.evaluate(() => { const r = document.querySelector('#bpanel').getBoundingClientRect(); return { free: r.top / innerHeight, w: r.width / innerWidth, tools: [...document.querySelectorAll('.bfogtools .chip')].every(c => { const q = c.getBoundingClientRect(); return q.bottom <= r.bottom && q.top >= document.querySelector('#bpanel .bphead').getBoundingClientRect().bottom - 1; }) }; });
      ok(w + ': the Fog panel lies along the bottom, most of the screen free, its tools all in view', free.free >= 0.6 && free.w > 0.9 && free.tools, free); await d.screenshot({ path: watch.shot('boardpolish-fog-' + w + '.png') }); }
    await size(1280, 800); await d.click('[data-act=closepanel]');
    await watch.tool(d, '#bmapsbtn'); await d.click('[data-act=maphide][data-id="' + ids[1] + '"]');
    ok('a hidden map has a dashed frame and its label', await until(() => { const e = document.querySelector('.bmhid'), r = e && e.firstChild.getBoundingClientRect(); return !!e && /dashed/.test(getComputedStyle(e).outlineStyle) && /Hidden/.test(e.textContent) && r.height > 15 && r.height < 40; }));
    await d.click('[data-act=closepanel]');

    // ── The fight: names, the DM's alert, the ribbon, the Staging bar (#1029, #1030) ──
    const dmHero = d.cid, group = NAME.slice(0, 40) + ' ×11';
    const turns = (cur, extra) => call(d, '/api/tables/turns', Object.assign({ table: tid, turns: { since: t, round: 2, cur, list: [{ n: 'Corin', t: 18, c: '' }, { n: group, t: 12, c: '' }, { n: 'DM’s hero', t: 9, c: dmHero }] } }, extra));
    await p.evaluate(() => { localStorage.setItem('dt-tips', '12'); tipsMeet(3); });   // (the set-up marks every tip seen)
    ok('no fight: the "At the table" tips show on the player\'s sheet', await p.waitForSelector('#tips[data-part="3"]', { timeout: 9000 }).then(() => true, () => false));
    await p.evaluate(() => toggleMenu()); ok('…and step aside for the menu, as does a card like Verify to join', await p.evaluate(() => { const c = document.querySelector('.syncnudge'); return !document.querySelector('#tips') && (!c || getComputedStyle(c).visibility === 'hidden'); }));
    await p.evaluate(() => toggleMenu()); ok('…and come back after it', await p.waitForSelector('#tips[data-part="3"]', { timeout: 5000 }).then(() => true, () => false));
    const r0 = await turns(1); ok('the DM\'s hero is seated', await d.evaluate(id => BOARD.state().seated.includes(id), dmHero));
    ok('the DM\'s turn order is up', r0.s === 200, r0);
    ok('a fight starts: the tips go', await p.waitForFunction(() => TR.turns && !document.querySelector('#tips'), null, { timeout: 8000 }).then(() => true, () => false));
    const who = await p.evaluate(() => { const e = document.querySelector('.turnwho'), n = e.querySelector('.turnnm'), r = document.createRange(); r.selectNodeContents(e.lastChild); return { t: e.textContent, end: r.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1, cut: n.scrollWidth > n.clientWidth }; });
    ok('the player\'s strip at 390: "… group’s turn", only the name cut', / group’s turn$/.test(who.t) && !/×/.test(who.t) && who.end, who);
    await p.screenshot({ path: watch.shot('boardpolish-strip-390.png') });
    ok('the DM\'s board says the group\'s turn the same way', await until(() => { const e = document.querySelector('#bturnbar .btbround'); return e && /^Round 2, .* group’s turn$/.test(e.textContent); }), await d.textContent('#bturnbar').catch(() => ''));
    await turns(2); await until(() => /hero/.test(document.querySelector('#bturnbar .btbround').textContent));
    ok('the DM\'s own hero\'s turn: no "Your turn!" on the DM\'s board', !(await d.$('#turnalert')));
    await d.evaluate(() => { localStorage.setItem('dt-board-ribbon', 'true'); });
    await size(659, 900); await d.reload(); await ready().catch(() => {}); await d.waitForSelector('#bribbon:not([hidden])');
    await watch.tool(d, '#bcoverbtn'); await d.waitForSelector('#bpanel:not([hidden])');
    ok('659: the party ribbon stands beside an open panel and under it', await d.evaluate(() => { const r = document.querySelector('#bribbon'), q = document.querySelector('#bpanel'); return +getComputedStyle(r).zIndex < +getComputedStyle(q).zIndex && r.getBoundingClientRect().right <= q.getBoundingClientRect().left; }));
    ok('659: the table\'s name on one line', await d.evaluate(() => { const e = document.querySelector('#bname'); return e.getBoundingClientRect().height < 40; }));
    const key = await d.evaluate(() => localStorage.getItem('pocketbase_auth')), sp = await d.context().newPage(); watch(sp, d.errs); await sp.goto(SB + '/tablet').catch(() => {});
    await sp.evaluate(k => localStorage.setItem('pocketbase_auth', k), key);
    for (const [w, h] of [[1280, 800], [820, 1180], [659, 900], [390, 844]]) { await sp.setViewportSize({ width: w, height: h }); await sp.goto(SB + '/board/' + tid); await sp.waitForFunction(() => document.body.classList.contains('ready') && document.querySelector('#bturnbar:not([hidden])') && document.querySelector('.stagebar'));
      const under = await sp.evaluate(() => { const s = document.querySelector('.stagebar').getBoundingClientRect(); return [...document.querySelectorAll('.btop button, .btop a, #bbar .brgb, #bname')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; if (r.top < s.bottom) return true; const x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(x && (e.contains(x) || x.contains(e))); }).map(e => e.id || e.dataset.act || e.className).concat((() => {
        const l = [...document.querySelectorAll('.btop button, .btop a, #bname, .btbround, #bbar .brgb')].map(e => ({ n: e.id || e.dataset.act || e.className, r: e.getBoundingClientRect() })).filter(x => x.r.width), hit = [];
        l.forEach((a, i) => { if (a.r.right > innerWidth || a.r.left < 0) hit.push(a.n + ' off screen'); l.slice(i + 1).forEach(b => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) hit.push(a.n + ' on ' + b.n); }); });
        const n = document.querySelector('.btbround .turnnm'); if (n.scrollWidth > n.clientWidth + 1) hit.push('a short name cut'); return hit; })()); });
      ok(w + ' with the Staging bar: every control of the top bar and rail is clear of it and of each other', !under.length, under); await sp.screenshot({ path: watch.shot('boardpolish-staging-' + w + '.png') }); }
    ok('the rail\'s button and its panel say Table screen', await sp.evaluate(() => /Table screen/.test(document.querySelector('#btabbtn').textContent)));
    await watch.tool(sp, '#btabbtn'); ok('…the panel too', await sp.waitForFunction(() => /^Table screen$/.test((document.querySelector('#bpanel h2') || {}).textContent), null, { timeout: 5000 }).then(() => true, () => false));
    const g = await (await b.newContext(opts)).newPage(); await g.goto(B + '/tablet'); ok('…and the page the screen opens', await g.waitForFunction(() => /Table screen/.test((document.querySelector('h1') || {}).textContent) && /Table on the left/.test(document.body.textContent), null, { timeout: 8000 }).then(() => true, () => false));
    ok('no page errors', !d.errs.length && !p.errs.length, [d.errs, p.errs]);
  } catch (e) { ok('the run finished', false, String(e.message).slice(0, 400)); }
  finally { await b.close(); }
})();
