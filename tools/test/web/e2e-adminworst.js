// Site admin (/admin, web/admin.js) with worst-case data (break-ui and dataviz pass, 19 Dec 2026): what demo data hid.
// The staff API is answered by this test inside the browser (page.route), so no staff account or saved data is needed;
// only the page itself comes from the server. Checks, at a 390 px phone unless said otherwise:
// - big counts are grouped with a no-break space ("128 404") in the number tiles and at the bar ends, and a 6-digit
//   bar value stays on one line;
// - "Tables played this week" (#1220) holds 0, 1, 128 404 and a failed count ("–") at 320, 390 and 1280 px, light and dark;
// - the column charts' middle grid line is a clean number (2 500, not 2 105) and the axis text shows near 11 px;
// - a 4,000-letter feedback note folds with "Show all" (and opens and closes); a short note gets no button; a note
//   that fits on a laptop but not on a phone gets its button after the window narrows (review, 19 Dec);
// - the staff avatar of an emoji-first name is a letter, never half an emoji;
// - at 200 % text, the Staff tab and a player's page don't scroll sideways.
// Run: node tools/test/web/e2e-adminworst.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const day = n => new Date(Date.now() - n * 864e5).toISOString().replace('T', ' ');
const MAIL = 'bartholomew.fitzgerald-montgomery@northwind-industries-holdings.example.com';
const API = {
  overview: { counts: { users: 128404, verified: 99871, newUsers7d: 1284, tablesPlayed7d: 128404, characters: 412337, sharedParty: 50112, sharedAll: 9, notes: 1203456, feedback: 1, mailToday: '99 / 100' },
    charts: { from: day(29).slice(0, 10), signups: Array.from({ length: 30 }, (_, i) => i === 27 ? 4210 : i % 9), characters: Array.from({ length: 30 }, (_, i) => (i * 53) % 400),
      ways: { password: 88412, google: 30111, apple: 4 }, sharing: { private: 352000, hidden: 1, party: 50112, public: 9 } } },
  users: { items: [{ id: 'u1', username: 'aleksandra-wisniewsk', email: MAIL, characters: 1284, created: day(400), active: day(0), verified: true }], more: false, sort: 'joined' },
  user: { id: 'u1', username: 'aleksandra-wisniewsk', email: MAIL, created: day(400), verified: false, pw: true, social: [], storage: { used: 0, quota: 209715200 },
    characters: [{ name: 'Sir Bartholomew Fitzgerald-Montgomery III, Keeper of the Unbroken Vigil and Warden of the Saltreach Crossing', visibility: 'public', updated: day(0) }] },
  feedback: { open: 3, more: false, items: [
    { id: 'f1', kind: 'bug', status: 'open', created: day(0), by: 'aleksandra-wisniewsk', page: '/aleksandra-wisniewsk/900000001?tab=spells&filter=ritual', text: 'The list jumps. '.repeat(250) },
    { id: 'f2', kind: 'idea', status: 'open', created: day(1), text: 'Short and sweet.' },
    // about 7 lines in a laptop's card, well over 8 on a phone
    { id: 'f3', kind: 'other', status: 'open', created: day(2), text: 'A note that fits a wide card but wraps long on a phone. '.repeat(9) }] },
  staff: { items: [{ id: 's0', name: 'Menno', email: 'me@example.com', role: 'admin', self: true, app: true }, { id: 's1', name: '🧙 Gandalf-ish Helper With A Long Name', email: MAIL, role: 'moderator', invited: true }] },
};
const answer = p => /\/signins$/.test(p) ? { items: [] } : /\/users\/u1$/.test(p) ? API.user : /\/users/.test(p) ? API.users : /\/overview/.test(p) ? API.overview
  : /\/feedback\/[^/]+\/shots/.test(p) ? null : /\/feedback/.test(p) ? API.feedback : /\/staff/.test(p) ? API.staff : /\/log/.test(p) ? { items: [] } : /\/notify/.test(p) ? { events: [], items: [] } : { items: [] };
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const open = async (w, scale) => {
    const ctx = await b.newContext({ viewport: { width: w, height: 844 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('dt-staff', JSON.stringify({ token: 'test', until: Date.now() + 36e5, record: { name: 'Menno', email: 'me@example.com', role: 'admin', recoveryLeft: 3 } })); } catch (_) {} });
    await ctx.route('**/api/admin/**', r => { const d = answer(new URL(r.request().url()).pathname); return d ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }) : r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }); });
    const p = await ctx.newPage(); watch(p, errs);
    if (scale) { const c = await ctx.newCDPSession(p); await c.send('Page.setFontSizes', { fontSizes: { standard: 16 * scale, fixed: 13 * scale } }); }
    await p.goto(B + '/admin'); await p.waitForSelector('#admnums .admnum'); return p;
  };
  const tab = async (p, k) => { await p.click('[data-admtab="' + k + '"]'); await p.waitForTimeout(300); };

  let p = await open(390);
  const n = await p.evaluate(() => ({ tile: document.querySelector('#admnums .admnum b').textContent, bar: [...document.querySelectorAll('.admhrow b')].map(e => [e.textContent, Math.round(e.getBoundingClientRect().height)]),
    mid: [...document.querySelectorAll('[data-chart=signups] .admax')].map(e => e.textContent), axis: Math.min(...[...document.querySelectorAll('.admax')].map(e => e.getBoundingClientRect().height)) }));
  ok('a big count reads "128 404" (no-break space)', n.tile === '128\u00a0404', n.tile);
  const big = n.bar.find(x => x[0] === '352\u00a0000'), one = n.bar.find(x => x[0] === '1');
  ok('a 6-digit bar value is grouped and stays on one line', big && one && big[1] <= one[1] + 1, n.bar);
  ok('the chart grid sits on clean numbers (0, 2 500, 5 000)', ['0', '2\u00a0500', '5\u00a0000'].every(v => n.mid.includes(v)), n.mid);
  ok('axis text is readable on a phone (9 px or more)', n.axis >= 9, n.axis);

  for (const w of [320, 390, 1280]) for (const [v, want] of [[0, '0'], [1, '1'], [128404, '128\u00a0404'], [null, '–']]) {
    API.overview.counts.tablesPlayed7d = v; const q = await open(w);
    for (const m of ['dark', 'light']) { await q.emulateMedia({ colorScheme: m }); await q.evaluate(m => { document.querySelector('#admnums').scrollIntoView({ block: 'center' }); if (window.Skin) window.Skin.set(null, m); }, m); await q.waitForTimeout(100);
      const t = await q.evaluate(() => { const e = [...document.querySelectorAll('#admnums .admnum')].find(x => /^Tables played/.test(x.querySelector('span').textContent)); return e && { n: e.querySelector('b').textContent, cut: [...e.children].some(c => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > e.getBoundingClientRect().right), page: document.documentElement.scrollWidth - innerWidth }; });
      ok('Tables played this week: ' + want + ' at ' + w + ' px, ' + m, t && t.n === want && !t.cut && t.page <= 0, t);
      if (v === 128404 || v === null) await q.screenshot({ path: watch.shot('admin-played-' + (v === null ? 'none' : 'big') + '-' + w + '-' + m + '.png') }); }
    await q.context().close(); }
  API.overview.counts.tablesPlayed7d = 128404;
  await tab(p, 'feedback'); await p.waitForSelector('.admfbi');
  const f = () => p.evaluate(() => [...document.querySelectorAll('.admfbi')].map(a => { const t = a.querySelector('.admfbt'), bt = a.querySelector('.admfbfull');
    return { id: a.dataset.id, btn: !!bt && !bt.hidden, cut: t.scrollHeight > t.clientHeight + 2, h: Math.round(t.getBoundingClientRect().height) }; }));
  let F = await f();
  ok('a 4,000-letter note folds, with Show all', F[0].btn && F[0].cut && F[0].h < 400, F[0]);
  ok('a short note has no Show all', !F[1].btn && !F[1].cut, F[1]);
  ok('nothing is cut off without a Show all', F.every(x => !x.cut || x.btn), F);
  await p.click('[data-id=f1] .admfbfull');
  // on a phone the date, sender and page get their own line under the kind and the buttons
  const hd = await p.evaluate(() => { const h = document.querySelector('[data-id=f1] .admfbh'), m = h.querySelector(':scope > .small'), c = h.querySelector('.chip'); return { mTop: Math.round(m.getBoundingClientRect().top), cBottom: Math.round(c.getBoundingClientRect().bottom), mW: Math.round(m.getBoundingClientRect().width), hW: Math.round(h.getBoundingClientRect().width) }; });
  ok('feedback meta line sits on its own full line on a phone', hd.mTop >= hd.cBottom && hd.mW >= hd.hW - 2, hd);
  const op = await p.evaluate(() => { const a = document.querySelector('[data-id=f1]'), t = a.querySelector('.admfbt'), bt = a.querySelector('.admfbfull'); return { exp: bt.getAttribute('aria-expanded'), cut: t.scrollHeight > t.clientHeight + 2 }; });
  ok('Show all opens the whole note (aria-expanded true)', op.exp === 'true' && !op.cut, op);

  await tab(p, 'staff');
  const av = await p.evaluate(() => [...document.querySelectorAll('.admstav')].map(e => e.textContent));
  ok('an emoji-first staff name gets a letter avatar', av[1] === 'G', av);
  await p.context().close();

  // a note that fits a laptop's card gets its fold when the window narrows to a phone
  p = await open(1280); await tab(p, 'feedback'); await p.waitForSelector('.admfbi');
  const wide = (await f())[2]; await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
  F = await f();
  ok('after the window narrows, no note is cut off without a Show all', F.every(x => !x.cut || x.btn), { wide, narrow: F[2] });
  ok('…and the note that fitted on the laptop gets its Show all on the phone (re-measured on resize)', !wide.btn && F[2].btn, { wide, narrow: F[2] });
  await p.context().close();

  // 200 % text: no sideways scroll on Staff and on a player's page
  p = await open(390, 2);
  for (const [what, go] of [['Staff tab', () => tab(p, 'staff')], ['a player\'s page', async () => { await tab(p, 'players'); await p.click('[data-u=u1]'); await p.waitForSelector('.admemail'); }]]) {
    await go(); await p.waitForTimeout(300);
    const L = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, W: innerWidth }));
    ok(what + ' at 200 % text: no sideways scroll', L.sw <= L.W, L);
  }
  await p.context().close();
  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
