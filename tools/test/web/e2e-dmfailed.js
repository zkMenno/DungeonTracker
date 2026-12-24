// DM Tools when a list doesn't load (#1077; web/dm.js failed(), dm-journal.js, dm-npcs.js, dm-items.js, dm-chests.js).
// Why: the journal said "Something went wrong." and under it "No notes for this table yet", so a DM thought the notes were
// gone; the Items tab said "No gifts waiting" while nothing had been read; NPCs, items and chests had no way to try again.
// One DM at a code table with a note, an NPC and an item; the server's answers are swapped for a 500, then let through:
//   each list says what failed, none says "nothing here yet", Try again brings the list back and keeps the focus on the tab.
// The party log's own failure (the table made to look like a campaign's), with a note being edited: Try again keeps what was typed.
// Also the Items tab's places: on a laptop Chests sit beside the items, open or not; on a phone an open item hides them.
// Run: node tools/test/web/e2e-dmfailed.js [server URL], or through bash tools/verify.sh e2e-dmfailed. Screenshots in $OUT.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
(async () => {
  const { ok, call } = watch, b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const d = await watch.make(b, 'dmfail' + Date.now() + '@example.test', { width: 390, height: 844 }, true, { reducedMotion: 'reduce' });
    await watch.codeTable(d, 'Stormy night'); const tid = await d.evaluate(() => document.querySelector('.dmhead a[href^="/board/"]').getAttribute('href').split('/').pop());
    ok('(set-up: a note, an NPC and an item)', (await call(d, '/api/journal', { table: tid, op: 'add', text: 'The captain lies.' })).s === 200
      && (await call(d, '/api/npcs', { name: 'Bram' })).s === 200 && (await call(d, '/api/homebrew', { table: tid, name: 'Salt lantern', filter: 'Wondrous item', text: 'Glows.' })).s === 200);
    const broken = /\/api\/(journal|npcs|homebrew|chests)/, stop = r => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    await d.route(broken, stop); await d.reload(); await d.waitForSelector('.dmtabs');
    const errs = k => d.waitForFunction(k => document.querySelector('#dmp-' + k + ' [data-dmagain]'), k, { timeout: 15000 }).then(() => d.evaluate(k => { const p = document.querySelector('#dmp-' + k); return { text: p.innerText, alerts: p.querySelectorAll('[role=alert]').length, tall: [...p.querySelectorAll('[data-dmagain]')].every(x => x.getBoundingClientRect().height >= 44) }; }, k));
    const EMPTY = /No notes for this table yet|No NPCs yet|No homebrew items yet|No chests yet|No gifts waiting|Something went wrong/;
    for (const [k, n, says, back] of [['party', 1, /journal wouldn’t open/, 'The captain lies.'], ['npcs', 1, /NPCs wouldn’t load/, 'Bram'], ['items', 2, /items wouldn’t load[\s\S]*chests wouldn’t load/, 'Salt lantern']]) {
      await dmTab(d, k); const T = await errs(k);
      ok(k + ': it says what failed, with Try again, and never that there is nothing', says.test(T.text) && !EMPTY.test(T.text) && T.alerts === n && T.tall, T);
      await d.screenshot({ path: watch.shot('dmfailed-' + k + '-390.png') });
      await d.unroute(broken, stop); await d.click('#dmp-' + k + ' [data-dmagain]');
      ok(k + ': Try again brings the list back', await watch.until(d, ([k, w]) => { const p = document.querySelector('#dmp-' + k); return p.innerText.includes(w) && !p.querySelector('[data-dmagain]'); }, [k, back]));
      ok('…and the focus stays in the tab', await watch.until(d, k => !!document.activeElement.closest('#dmp-' + k), k, 3000), await d.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
      await d.route(broken, stop);
    }
    await d.unroute(broken, stop);
    // ── the party log fails, a note is being edited ──
    const camp = async r => { const a = await r.fetch(), t = (await a.text()).replace(/"kind":\s*"code"/g, '"kind":"campaign"'); await r.fulfill({ response: a, body: t }); }, log = /\/api\/collections\/(tables|notes)\/records/;
    await d.route(/\/api\/tables(\?|$)/, camp); await d.route(log, stop); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'party'); await d.waitForSelector('#dmjournal [data-dmagain]');
    const P = await d.evaluate(() => document.querySelector('#dmjournal').innerText); ok('party log: it says it wouldn\'t open, the notes are there', /party log wouldn’t open/.test(P) && !/Nobody has written/.test(P) && /The captain lies/.test(P), P);
    await d.click('[data-jedit]'); await d.fill('#dmjedit', 'The captain lies about the gold.'); await d.unroute(log, stop); await d.click('#dmjournal [data-dmagain]'); await watch.until(d, () => !document.querySelector('#dmjournal [data-dmagain]'));
    ok('…Try again keeps the note being edited', await d.evaluate(() => (document.querySelector('#dmjedit') || {}).value) === 'The captain lies about the gold.', await d.evaluate(() => document.querySelector('#dmjournal').innerText));
    await d.unroute(/\/api\/tables(\?|$)/, camp); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await d.waitForSelector('#dmitems .hbrow');
    const at = () => d.evaluate(() => { const r = s => { const e = document.querySelector(s); return e && e.getClientRects().length ? { x: Math.round(e.getBoundingClientRect().x), y: Math.round(e.getBoundingClientRect().y + scrollY) } : null; }; return { list: r('.hblist'), chests: r('#dmchests') }; });
    await d.click('#dmitems .hbrow'); await d.waitForSelector('#hbform'); let L = await at(); ok('phone: an open item takes the tab, the list and the chests step away', !L.list && !L.chests, L);
    await d.click('#hbclose'); await d.setViewportSize({ width: 1280, height: 800 }); L = await at(); ok('laptop: the chests sit beside the items', L.list && L.chests && L.chests.x > L.list.x + 300 && L.chests.y === L.list.y, L);
    await d.click('#dmitems .hbrow'); await d.waitForSelector('#hbform'); const M = await at(); ok('…and stay in that column under an open item, the list doesn\'t move', M.chests && M.chests.x === L.chests.x && M.list.x === L.list.x && M.list.y === L.list.y, { L, M });
    ok('no page errors', !d.errs.length, d.errs);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
