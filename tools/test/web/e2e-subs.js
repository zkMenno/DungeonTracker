// #143 (from #70's review): live subscriptions close when you leave what they follow. A DM who flips between two tables
// all evening, or a player whose sheet rolls to one table and then another, must end up listening to the table showing
// only: a subscription left behind per switch keeps the server sending every change of every table ever opened, and
// each one runs its handler on the page. (#64's check in e2e-enemies covers the DM screen's fight subscription.)
// Every realtime change posts the page's full list of topics to /api/realtime, so the last post says what the page still
// listens to. A DM at two code tables, Pip's player seated at both:
//   1. the sheet switches the table it rolls to (Notes → Rolls, "Rolling to") 10 times: none of the other table's
//      topics (its feed, turn order, handouts) is left
//   2. the DM screen switches table 10 times (Settings → the picker): the same
// Run: bash tools/verify.sh e2e-subs (a fresh local server with the saved D&D Beyond answers).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now();
  const make = (email, view) => watch.make(b, email, view, false, { colorScheme: 'dark', reducedMotion: 'reduce' });
  const topicsOf = p => { p.topics = []; p.on('request', r => { if (r.method() === 'POST' && /\/api\/realtime$/.test(r.url())) { try { p.topics.push(JSON.parse(r.postData()).subscriptions || []); } catch (_) {} } }); };
  const last = p => p.topics[p.topics.length - 1] || [];
  // the last list holds every id in want and none in not (a state, not a pause: the SDK posts once the switch settles)
  const settled = async (p, want, not) => { for (let i = 0; i < 100; i++) { const l = last(p).join(' ');
    if (want.every(x => l.includes(x)) && !not.some(x => l.includes(x))) return true; await new Promise(f => setTimeout(f, 100)); } return false; };

  // ── the DM's two code tables ──
  const d = await make('subd' + t + '@example.test', { width: 1280, height: 900 }); topicsOf(d);
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  const table = async n => {
    if (await d.$('.dmtabs')) await dmTab(d, 'settings');
    if (await d.$('#dmanother')) { await d.click('#dmanother'); await d.waitForSelector('#dmmake'); }   // a second table: Run another campaign first (#322)
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', n); await d.click('#dmmakego');
    await d.waitForFunction(x => ((document.querySelector('.dmname') || {}).textContent || '').includes(x), n);
    return { n, code: await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent),
      id: await d.evaluate(() => document.querySelector('.dmhead a[href^="/board/"]').getAttribute('href').split('/').pop()) };
  };
  const A = await table('Subs A'), Bt = await table('Subs B');
  ok('setup: two code tables with codes', !!(A.code && Bt.code && A.id && Bt.id && A.id !== Bt.id), { A, Bt });

  // ── Pip's player joins both ──
  const p = await make('subp' + t + '@example.test', { width: 390, height: 844 }); topicsOf(p);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  for (const x of [A, Bt]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', x.code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(id => SR.tables.some(t => t.id === id), x.id, { timeout: 15000 }).catch(() => {});
  }
  const feeds = await p.evaluate(() => Object.fromEntries(SR.tables.map(t => [t.id, t.feed])));
  ok('setup: the sheet sits at both tables', !!(feeds[A.id] && feeds[Bt.id]), feeds);

  // What a leak looks like: a topic only table B has (its feed, turn order, handouts, board, fight) still there once the
  // page shows table A again. B's own topics are read while it shows (the ones A's list doesn't have).
  const onlyB = (bList, aList) => bList.filter(x => !aList.includes(x));

  // ── 1. the sheet switches the table it rolls to, 10 times ──
  const sheetTo = id => p.evaluate(id => srSetTable(id), id);
  await sheetTo(Bt.id); const sb = await settled(p, [feeds[Bt.id]], [feeds[A.id]]), onB = last(p);
  await sheetTo(A.id); const sa = await settled(p, [feeds[A.id]], [feeds[Bt.id]]), bOnly = onlyB(onB, last(p));
  ok('1. the sheet follows the table it shows: B\'s feed while on B, A\'s on A', sb && sa && bOnly.length > 0, { onB, onA: last(p) });
  for (let i = 0; i < 10; i++) await sheetTo(i % 2 ? A.id : Bt.id);   // ends on A
  const s10 = await settled(p, [feeds[A.id]], bOnly);
  ok('1. …after 10 more switches: none of table B\'s topics left (' + bOnly.join(', ') + ')', s10, last(p));

  // ── 2. the DM screen switches table, 10 times ──
  const dmTo = async x => { await dmTab(d, 'settings'); await d.selectOption('#dmpick', x.id);
    await d.waitForFunction(n => ((document.querySelector('.dmname') || {}).textContent || '').includes(n), x.n); };
  await dmTo(Bt); const db = await settled(d, [Bt.id], [A.id]), dOnB = last(d);
  await dmTo(A); const da = await settled(d, [A.id], [Bt.id]), dbOnly = onlyB(dOnB, last(d));
  ok('2. the DM screen follows the table it shows', db && da && dbOnly.length > 0, { onB: dOnB, onA: last(d) });
  for (let i = 0; i < 10; i++) await dmTo(i % 2 ? A : Bt);   // ends on A
  const d10 = await settled(d, [A.id], dbOnly);
  ok('2. …after 10 more switches: none of table B\'s topics left (' + dbOnly.length + ')', d10, last(d));

  for (const [n, x] of [['DM', d], ['Pip', p]]) ok(n + ': no page errors or CSP blocks', !x.errs.length, x.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
