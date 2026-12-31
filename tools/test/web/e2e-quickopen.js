// Opens at once with what this device has, then refreshes; and Find in DM Tools (31 Dec, "feels fast"; web/dm.js last and
// findList, web/dm-find.js, web/sheet-boot.js hasCopy, src/app.css .nt). Why:
//   1. The NPCs, Items and Chests cards said "loading" at every open. Now the last list shows, can't be pressed until the
//      server answers, holds none of the DM's private notes, is another account's never, and goes when the answer fails.
//   2. Ctrl+K: letters, Enter, there. Only this DM's own places (the co-DM has no NPCs), and text stays text.
//   3. Your own sheet waited up to 6 s for a server that didn't answer, with a copy of it on the device.
//   4. A long notes log (up to 2,000) was laid out whole.
// Run: node tools/test/web/e2e-quickopen.js [server URL], or through bash tools/verify.sh e2e-quickopen. Screenshots: quickopen-*.png in $OUT.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok, call } = watch, b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now();
  try {
    const d = await watch.make(b, 'qo' + t + '@example.test', { width: 1280, height: 800 }); await watch.codeTable(d, 'Quick night');
    const tid = new URL(d.url()).searchParams.get('table') || await d.evaluate(() => localStorage.getItem('dm-table'));
    ok('set-up: an NPC with private notes, an item, a second campaign', (await call(d, '/api/npcs', { name: '<b>Bram</b> the Grey', role: '', notes: 'SECRET-NOTE', shown: '' })).s === 200
      && (await call(d, '/api/homebrew', { table: tid, name: 'Moon Lantern', filter: 'Other Gear', base: '', rarity: '', text: '', sheet: {}, attune: false, charges: 0, weight: 1, cost: 0 })).s === 200
      && (await call(d, '/api/tables', { name: 'Other table', dm: true })).s === 200);
    const url = B + '/dm?table=' + tid;
    await d.goto(url + '#npcs'); await d.waitForSelector('.npcl:not([inert]) .npcrow'); await d.click('#dmt-items'); await d.waitForSelector('.hblist .npcl:not([inert]) .npcrow');
    const kept = await d.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('dm-last-')).map(k => sessionStorage[k]).join('\n'));
    ok('1 the last lists are kept, without the private notes', /Bram/.test(kept) && /Moon Lantern/.test(kept) && !/SECRET-NOTE/.test(kept), kept.slice(0, 300));

    // ── 1. a slow answer: the last list at once, not usable; then the real one ──
    let free; const gate = new Promise(r => { free = r; });
    await d.route(/\/api\/npcs$/, async r => { if (r.request().method() === 'GET') await gate; await r.continue().catch(() => {}); });
    await d.goto(url + '#npcs'); await d.reload();
    ok('1 with the server still busy the list shows', await watch.until(d, () => /Bram/.test((document.querySelector('#dmnpcs .npcl') || {}).textContent || ''), null, 8000));
    ok('…and can\'t be pressed yet, nor New NPC', await d.evaluate(() => document.querySelector('#dmnpcs .npcl').inert && document.querySelector('#npcnew').disabled));
    free(); ok('…until the answer is there', await watch.until(d, () => { const u = document.querySelector('#dmnpcs .npcl'); return u && !u.inert && !document.querySelector('#npcnew').disabled; }, null, 8000));
    await d.unroute(/\/api\/npcs$/); await d.route(/\/api\/npcs$/, r => r.request().method() === 'GET' ? r.abort('connectionfailed') : r.continue()); await d.reload();
    ok('1 the answer fails: the old list goes, Try again comes', await watch.until(d, () => !!document.querySelector('#dmnpcs [data-dmagain]') && !document.querySelector('#dmnpcs .npcrow'), null, 8000));
    await d.unroute(/\/api\/npcs$/); await d.reload(); await d.waitForSelector('.npcl:not([inert]) .npcrow');

    // ── 2. Find ──
    const opts = () => d.$$eval('#dmfindl li', l => l.map(x => x.firstChild.textContent)), key = 'Control+k';
    ok('2 the header shows Find with its shortcut', /Find.*(Ctrl K|⌘K)/.test(await d.textContent('#dmfindbtn')) && await d.isVisible('#dmfindbtn'));
    await d.keyboard.press(key); await d.waitForSelector('#dmfindq'); let l = await opts();
    ok('Ctrl+K opens it on the box: tabs, NPC, item, the other campaign', await d.evaluate(() => document.activeElement.id === 'dmfindq') && ['Combat', '‹b>Bram‹/b> the Grey', 'Moon Lantern', 'Other table'].every(x => l.includes(x)) && !l.includes('Quick night'), l);
    for (const m of ['light', 'dark']) { await d.emulateMedia({ colorScheme: m }); await d.screenshot({ path: watch.shot('quickopen-find-' + m + '.png') }); }
  
    await d.fill('#dmfindq', 'moo'); l = await opts(); ok('three letters: the lantern first', l[0] === 'Moon Lantern', l);
    await d.keyboard.press('Enter'); ok('Enter opens it in its tab', await watch.until(d, () => (document.querySelector('#hbname') || {}).value === 'Moon Lantern', null, 8000) && !(await d.$('.dmfind')));
    await d.fill('#hbname', 'Sun Lantern'); await d.keyboard.press(key); await d.fill('#dmfindq', 'other'); await d.keyboard.press('Enter');
    ok('with unsaved text, going to another campaign asks first', await watch.until(d, () => !!document.querySelector('#hbleaveno'), null, 5000) && new URL(d.url()).searchParams.get('table') === tid);
    await d.click('#hbleaveno'); await d.fill('#hbname', 'Moon Lantern');
    await d.keyboard.press(key); await d.fill('#dmfindq', 'zzz'); ok('nothing found: it says so, Enter does nothing', /Nothing by that name/.test(await d.textContent('#dmfindno'))); await d.keyboard.press('Enter'); ok('…', !!(await d.$('.dmfind')));
    await d.keyboard.press('Escape'); ok('Escape closes it', !(await d.$('.dmfind')));
    await d.click('#dmfindbtn'); await d.waitForSelector('#dmfindq'); await d.keyboard.press('ArrowDown'); await d.keyboard.press('ArrowUp'); await d.keyboard.press(key);
    ok('a second Ctrl+K closes it, the focus back on the button', !(await d.$('.dmfind')) && await d.evaluate(() => document.activeElement.id === 'dmfindbtn'));
    await d.keyboard.press(key); await d.fill('#dmfindq', 'party'); await d.keyboard.press('Enter'); ok('a tab: Party shows', await d.evaluate(() => document.querySelector('#dmt-party').getAttribute('aria-selected') === 'true'));
    await d.setViewportSize({ width: 390, height: 844 }); ok('no Find button on a phone', !(await d.isVisible('#dmfindbtn')));
    const errD = d.errs || [];

    // ── 3. the sheet, with a copy on the device and a server that doesn't answer ──
    const p = await watch.make(b, 'qp' + t + '@example.test', { width: 390, height: 844 });
    await p.goto(B + '/'); await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
    const LOOK = /\/api\/collections\/characters\/records(\?|$)/; let held = true;
    await p.route(LOOK, async r => { if (r.request().method() === 'GET') for (const e = Date.now() + 20000; held && Date.now() < e;) await new Promise(x => setTimeout(x, 100)); await r.continue().catch(() => {}); });
    const t0 = Date.now(); await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }); const ms = Date.now() - t0;
    ok('3 the server silent: the sheet opens from the device\'s copy in under 5 s (was 6 and more)', ms < 5000, ms);
    await p.evaluate(() => { S.hp = Math.max(1, S.hp - 1); save(); }); const hp = await p.evaluate(() => S.hp); held = false;
    ok('…a change made meanwhile is kept once the server answers', await watch.until(p, h => S.hp === h && window.SHEET.fromCopy === false, hp, 20000)); await p.unroute(LOOK);

    // ── 4. a long log ──
    await p.evaluate(() => { goTab('notes'); }); await p.waitForSelector('#notelist');
    const far = await p.evaluate(() => { NOTES = Array.from({ length: 400 }, (_, i) => ({ id: 'n' + i, kind: 'story', text: 'Note ' + i, at: 1e12 + i })); notesReady = true; paintNotes();
      const n = document.querySelectorAll('#notelist .nt'); return { n: n.length, first: getComputedStyle(n[0]).contentVisibility, last: getComputedStyle(n[399]).contentVisibility, seen: n[399].querySelector('.ntext').checkVisibility({ contentVisibilityAuto: true }) }; });
    ok('4 400 notes: the far ones aren\'t laid out, the first ones are as before', far.n === 400 && far.first === 'visible' && far.last === 'auto' && !far.seen, far);
    await p.evaluate(() => document.querySelectorAll('#notelist .nt')[399].scrollIntoView()); ok('…scrolled to, the last one shows', await watch.until(p, () => document.querySelectorAll('#notelist .nt')[399].querySelector('.ntext').checkVisibility({ contentVisibilityAuto: true }), null, 5000));
    ok('no page errors', !errD.concat(p.errs || []).length, errD.concat(p.errs || []).slice(0, 5));
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
