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
    await d.click('#chnew'); await d.fill('#chname', 'Smugglers\' strongbox'); await d.click('#chsave'); await watch.until(d, () => /strongbox/.test((document.querySelector('.chlist') || {}).textContent || '') && Object.keys(sessionStorage).some(k => /^dm-last-.*chests/.test(k) && /strongbox/.test(sessionStorage[k])), null, 8000);
    const kept = await d.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('dm-last-')).map(k => sessionStorage[k]).join('\n'));
    ok('1 the last lists are kept, without the private notes', /Bram/.test(kept) && /Moon Lantern/.test(kept) && !/SECRET-NOTE/.test(kept), kept.slice(0, 300));

    // ── 1. a slow answer: the last list at once, not usable; then the real one ──
    let free; const gate = new Promise(r => { free = r; });
    await d.route(/\/api\/npcs$/, async r => { if (r.request().method() === 'GET') await gate; await r.continue().catch(() => {}); });
    await d.goto(url + '#npcs'); await d.reload();
    ok('1 with the server still busy the list shows', await watch.until(d, () => /Bram/.test((document.querySelector('#dmnpcs .npcl') || {}).textContent || ''), null, 8000));
    ok('…and can\'t be pressed yet, nor New NPC', await d.evaluate(() => document.querySelector('#dmnpcs .npcl').inert && document.querySelector('#npcnew').disabled));
    await d.evaluate(() => document.querySelector('#dmnpcs .npcrow').click()); ok('…nor in a browser that doesn\'t know inert', !(await d.$('#npcname')));
    free(); ok('…until the answer is there', await watch.until(d, () => { const u = document.querySelector('#dmnpcs .npcl'); return u && !u.inert && !document.querySelector('#npcnew').disabled; }, null, 8000));
    await d.unroute(/\/api\/npcs$/); await d.route(/\/api\/npcs$/, r => r.request().method() === 'GET' ? r.abort('connectionfailed') : r.continue()); await d.reload();
    ok('1 the answer fails: the old list goes, Try again comes', await watch.until(d, () => !!document.querySelector('#dmnpcs [data-dmagain]') && !document.querySelector('#dmnpcs .npcrow'), null, 8000));
    await d.unroute(/\/api\/npcs$/); await d.reload(); await d.waitForSelector('.npcl:not([inert]) .npcrow');

    // ── 2. Find ──
    const opts = () => d.$$eval('#dmfindl li', l => l.map(x => x.firstChild.textContent)), key = 'Control+k';
    ok('2 the header shows Find with its shortcut', /Find.*(Ctrl K|⌘K)/.test(await d.textContent('#dmfindbtn')) && await d.isVisible('#dmfindbtn'));
    await d.keyboard.press(key); await d.waitForSelector('#dmfindq'); let l = await opts();
    ok('Ctrl+K opens it on the box: tabs, NPC, item, the other campaign', await d.evaluate(() => document.activeElement.id === 'dmfindq') && ['Combat', '‹b>Bram‹/b> the Grey', 'Moon Lantern', 'Smugglers\' strongbox', 'Other table'].every(x => l.includes(x)) && !l.includes('Quick night'), l);
    for (const m of ['light', 'dark']) { await d.emulateMedia({ colorScheme: m }); await d.screenshot({ path: watch.shot('quickopen-find-' + m + '.png') }); }
  
    await d.fill('#dmfindq', 'moo'); l = await opts(); ok('three letters: the lantern first', l[0] === 'Moon Lantern', l);
    await d.keyboard.press('Enter'); ok('Enter opens it in its tab', await watch.until(d, () => (document.querySelector('#hbname') || {}).value === 'Moon Lantern', null, 8000) && !(await d.$('.dmfind')));
    await d.fill('#hbname', 'Sun Lantern'); await d.keyboard.press(key); await d.fill('#dmfindq', 'other'); await d.keyboard.press('Enter');
    ok('with unsaved text, going to another campaign asks first', await watch.until(d, () => !!document.querySelector('#hbleaveno'), null, 5000) && new URL(d.url()).searchParams.get('table') === tid);
    await d.click('#hbleaveno'); await d.fill('#hbname', 'Moon Lantern');
    await d.keyboard.press(key); await d.fill('#dmfindq', 'zzz'); ok('nothing found: it says so, Enter does nothing', await watch.until(d, () => /Nothing by that name/.test(document.querySelector('#dmfindno').textContent), null, 8000)); await d.keyboard.press('Enter'); ok('…', !!(await d.$('.dmfind')));
    await d.fill('#dmfindq', 'smu'); await d.keyboard.press('Enter'); ok('a chest: its row is in view on the Items tab, the focus on it', await watch.until(d, () => { const r = document.querySelector('[data-chest]'), b = r && r.getBoundingClientRect(); return b && b.top >= 0 && b.bottom <= innerHeight && document.activeElement === r; }, null, 8000));
    await d.keyboard.press('Enter'); await new Promise(f => setTimeout(f, 400)); ok('…and a second Enter places nothing', await d.evaluate(async () => !!document.querySelector('[data-chest] [data-chplace]')));
    // made on another device since the lists were read; then two Finds in a row on a slow line: the last one opens
    await call(d, '/api/npcs', { name: 'Aaron', role: '', notes: '', shown: '' }); await call(d, '/api/npcs', { name: 'Berta', role: '', notes: '', shown: '' });
    await d.keyboard.press(key); await d.fill('#dmfindq', 'aaron'); ok('an NPC made elsewhere is found', await watch.until(d, () => /Aaron/.test(document.querySelector('#dmfindl').textContent), null, 8000));
    await d.route(/\/api\/npcs$/, async r => { if (r.request().method() === 'GET') await new Promise(f => setTimeout(f, 2500)); await r.continue().catch(() => {}); });
    await d.keyboard.press('Enter'); await d.keyboard.press(key); await d.fill('#dmfindq', 'berta'); await d.keyboard.press('Enter');
    ok('two Finds on a slow line: the last one opens', await watch.until(d, () => (document.querySelector('#npcname') || {}).value === 'Berta', null, 12000)); await d.waitForTimeout(600); ok('…and stays', await d.evaluate(() => document.querySelector('#npcname').value === 'Berta')); await d.unroute(/\/api\/npcs$/);
    await d.keyboard.press(key); await d.keyboard.press('Escape'); ok('Escape closes it', !(await d.$('.dmfind')));
    await d.click('#dmfindbtn'); await d.waitForSelector('#dmfindq'); await d.keyboard.press('ArrowDown'); await d.keyboard.press('ArrowUp'); await d.keyboard.press(key);
    ok('a second Ctrl+K closes it, the focus back on the button', !(await d.$('.dmfind')) && await d.evaluate(() => document.activeElement.id === 'dmfindbtn'));
    await d.keyboard.press(key); await d.fill('#dmfindq', 'party'); await d.keyboard.press('Enter'); ok('a tab: Party shows', await d.evaluate(() => document.querySelector('#dmt-party').getAttribute('aria-selected') === 'true'));
    // a browser tab that never opened the NPCs or Items tab: Find reads the lists itself, and says so meanwhile (1 January)
    let go2; const g3 = new Promise(r => { go2 = r; });
    await d.route(/\/api\/(npcs|homebrew|chests)(\?|$)/, async r => { if (r.request().method() === 'GET') await g3; await r.continue().catch(() => {}); });
    await d.goto(url + '#combat'); await d.reload(); await d.waitForSelector('#dmfindbtn');
    await d.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('dm-last-')).forEach(k => sessionStorage.removeItem(k)));   // (only now: an answer to the Find before it, still on its way, filled them again; red once on GitHub)
    await d.keyboard.press(key); await d.waitForSelector('#dmfindq'); await d.fill('#dmfindq', 'bra');
    ok('2 lists not read yet: it says so', await watch.until(d, () => /Reading your NPCs/.test(document.querySelector('#dmfindno').textContent), null, 5000)); go2();
    ok('…then Bram is there by himself', await watch.until(d, () => /Bram/.test(document.querySelector('#dmfindl').textContent), null, 8000)); await d.unroute(/\/api\/(npcs|homebrew|chests)(\?|$)/);
    await d.keyboard.press('Enter'); ok('…and Enter opens him', await watch.until(d, () => /Bram/.test((document.querySelector('#npcname') || {}).value || ''), null, 8000));
    ok('…his private notes still not kept in the browser', await d.evaluate(() => !Object.values(sessionStorage).some(v => /SECRET-NOTE/.test(v))));
    // Find knows what was just inscribed or deleted, and the NPC list's own search can't hide the row (review, 31 Dec)
    await d.click('#dmt-npcs'); await d.click('#npcnew'); await d.fill('#npcname', 'Zelda'); await d.click('#npcsave'); await watch.until(d, () => [...document.querySelectorAll('.npcrow')].some(x => /Zelda/.test(x.textContent)));
    await d.keyboard.press(key); await d.fill('#dmfindq', 'zelda'); l = await opts(); ok('an NPC just inscribed is found', l[0] === 'Zelda', l); await d.keyboard.press('Escape');
    if (await d.$('#npcclose')) await d.click('#npcclose'); await d.fill('#npcq', 'bram'); await d.keyboard.press(key); await d.fill('#dmfindq', 'zelda'); await d.keyboard.press('Enter');
    ok('…and opens while the list is searched for another', await watch.until(d, () => (document.querySelector('#npcname') || {}).value === 'Zelda', null, 5000));
    await d.click('#npcdel'); await d.click('#npcdelyes'); await watch.until(d, () => ![...document.querySelectorAll('.npcrow')].some(x => /Zelda/.test(x.textContent)));
    await d.keyboard.press(key); await d.fill('#dmfindq', 'zelda'); ok('deleted: gone from Find too', !(await opts()).length, await opts()); await d.keyboard.press('Escape');
    await d.setViewportSize({ width: 390, height: 844 }); ok('no Find button on a phone', !(await d.isVisible('#dmfindbtn')));
    const errD = d.errs || [];

    // ── 3. the sheet, with a copy on the device and a server that doesn't answer ──
    const p = await watch.make(b, 'qp' + t + '@example.test', { width: 390, height: 844 });
    await p.goto(B + '/'); await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9_-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
    const LOOK = /\/api\/collections\/characters\/records(\?|$)/; let held = true;
    await p.route(LOOK, async r => { if (r.request().method() === 'GET') for (const e = Date.now() + 20000; held && Date.now() < e;) await new Promise(x => setTimeout(x, 100)); await r.continue().catch(() => {}); });
    const sheetUrl = p.url(), t0 = Date.now(); await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }); const ms = Date.now() - t0;
    ok('3 the server silent: the sheet opens from the device\'s copy in under 5 s (was 6 and more)', ms < 5000, ms);
    await p.evaluate(() => { S.hp = Math.max(1, S.hp - 1); save(); }); const hp = await p.evaluate(() => S.hp); held = false;
    ok('…a change made meanwhile is kept once the server answers', await watch.until(p, h => S.hp === h && window.SHEET.fromCopy === false, hp, 20000)); await p.unroute(LOOK);

    // the login refused while its check is slow and the lookup is not: to sign in, never "isn't here"
    const REF = /auth-refresh/; await p.route(REF, async r => { await new Promise(x => setTimeout(x, 3200)); await r.fulfill({ status: 401, contentType: 'application/json', body: '{"status":401,"message":"no"}' }).catch(() => {}); });
    await p.route(LOOK, r => r.request().method() === 'GET' ? r.fulfill({ status: 404, contentType: 'application/json', body: '{"status":404,"message":"no"}' }) : r.continue());
    const q = await p.context().newPage(), login = await p.evaluate(() => ({ a: localStorage.getItem('pocketbase_auth'), all: JSON.stringify(localStorage) })); await q.goto(B + '/privacy');
    await p.reload().catch(() => {}); ok('3 a refused login, its check slow: to sign in, not "isn\'t here"', await p.waitForURL(u => u.searchParams.has('next'), { timeout: 15000 }).then(() => true, () => false), p.url());
    // …but not with a text half typed: the bar says it
    await q.evaluate(a => { const o = JSON.parse(a); for (const k in o) localStorage.setItem(k, o[k]); }, login.all); await p.unroute(LOOK); let gone; const g4 = new Promise(r => { gone = r; });
    await p.route(LOOK, r => r.request().method() === 'GET' ? undefined : r.continue()); await p.unroute(REF); await p.route(REF, async r => { await g4; await r.fulfill({ status: 401, contentType: 'application/json', body: '{"status":401,"message":"no"}' }).catch(() => {}); });
    await p.goto(sheetUrl); await p.waitForSelector('#vitals'); await p.evaluate(() => { goTab('notes'); }); await p.fill('#note-text', 'The bridge is');
    await p.evaluate(() => { setNoteScope('rolls'); }); gone();   // (the box is gone: its text waits in memory)
    ok('3 a login ended elsewhere with a note half typed: the sheet stays and says "signed out", the note is there', await watch.until(p, () => /signed out/i.test((document.querySelector('.offline') || {}).textContent || '') && noteDrafts.own === 'The bridge is', null, 15000), p.url());
    await p.evaluate(() => { setNoteScope('own'); document.querySelector('#note-text').value = ''; }); await p.unroute(REF); await p.route(REF, async r => { await new Promise(x => setTimeout(x, 3200)); await r.fulfill({ status: 401, contentType: 'application/json', body: '{"status":401,"message":"no"}' }).catch(() => {}); });
    // the login refused, both answers slow: the copy opens, and goes as soon as the server says so ("Sign out everywhere else")
    await q.evaluate(a => { const o = JSON.parse(a); for (const k in o) localStorage.setItem(k, o[k]); }, login.all); await p.unroute(LOOK);
    await p.route(LOOK, async r => { await new Promise(x => setTimeout(x, 3200)); await r.fulfill({ status: 404, contentType: 'application/json', body: '{"status":404,"message":"no"}' }).catch(() => {}); });
    await p.goto(sheetUrl).catch(() => {}); ok('3 a login ended elsewhere, a slow line: the copy doesn\'t stay open', await p.waitForURL(u => u.searchParams.has('next'), { timeout: 20000 }).then(() => true, () => false), p.url());
    await p.unroute(REF); await p.unroute(LOOK); await q.evaluate(a => { const o = JSON.parse(a); for (const k in o) localStorage.setItem(k, o[k]); }, login.all); await q.close();
    await p.goto(sheetUrl); await p.waitForSelector('#vitals');

    // ── 4. a long log ──
    await p.evaluate(() => { goTab('notes'); }); await p.waitForSelector('#notelist');
    const far = await p.evaluate(() => { NOTES = Array.from({ length: 400 }, (_, i) => ({ id: 'n' + i, kind: 'story', text: 'Note ' + i, at: 1e12 + i })); notesReady = true; paintNotes();
      const n = document.querySelectorAll('#notelist .nt'); return { n: n.length, first: getComputedStyle(n[0]).contentVisibility, last: getComputedStyle(n[399]).contentVisibility, seen: n[399].querySelector('.ntext').checkVisibility({ contentVisibilityAuto: true }) }; });
    ok('4 400 notes: the far ones aren\'t laid out, the first ones are as before', far.n === 400 && far.first === 'visible' && far.last === 'auto' && !far.seen, far);
    await p.evaluate(() => document.querySelectorAll('#notelist .nt')[399].scrollIntoView()); ok('…scrolled to, the last one shows', await watch.until(p, () => document.querySelectorAll('#notelist .nt')[399].querySelector('.ntext').checkVisibility({ contentVisibilityAuto: true }), null, 5000));
    // a repaint (a save, a live note) and Edit leave the note being read where it is, with notes of all lengths (review, 31 Dec)
    await p.evaluate(() => { scrollTo(0, 0); NOTES = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + i, kind: 'story', text: ('Note ' + i + ' ').repeat(2 + (i % 7) * 9), at: 1e12 + i })); paintNotes(); });
    for (let i = 0; i < 30; i++) { await p.evaluate(() => scrollBy(0, 700)); await new Promise(r => setTimeout(r, 40)); }
    const spot = id => p.evaluate(id => { const n = id ? document.querySelector('.nt[data-n="' + id + '"]') : [...document.querySelectorAll('.nt')].find(x => x.getBoundingClientRect().top > 60); return [n.dataset.n, Math.round(n.getBoundingClientRect().top)]; }, id);
    const s0 = await spot(); await p.evaluate(() => paintNotes()); await new Promise(r => setTimeout(r, 500)); const s1 = await spot(s0[0]);
    await p.evaluate(() => paintNotes()); await new Promise(r => setTimeout(r, 500)); const s2 = await spot(s0[0]);
    ok('4 two repaints: the note being read stays where it is', Math.abs(s1[1] - s0[1]) < 6 && Math.abs(s2[1] - s0[1]) < 6, [s0, s1, s2]);
    ok('…and no note is wider than the list', await p.evaluate(() => [...document.querySelectorAll('.nt')].every(x => x.offsetWidth <= x.parentNode.offsetWidth)));

    // ── 5. another account in another tab: the last lists go, and a late answer isn't kept under the new one ──
    await d.setViewportSize({ width: 1280, height: 800 }); const two = await watch.make(b, 'qz' + t + '@example.test', { width: 1280, height: 800 }), a2 = await two.evaluate(() => localStorage.getItem('pocketbase_auth'));
    const tab = await d.context().newPage(); await tab.goto(B + '/privacy'); await d.goto(url + '#npcs'); await d.reload(); await d.waitForSelector('.npcl:not([inert]) .npcrow');
    const lists = () => d.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('dm-last-')));
    let let2; const g2 = new Promise(r => { let2 = r; }); let asked; const got = new Promise(r => { asked = r; });
    await d.route(/\/api\/npcs$/, async r => { const x = await r.fetch(); asked(); await g2; await r.fulfill({ response: x }).catch(() => {}); });
    await d.route(u => u.pathname === '/', async r => { await new Promise(x => setTimeout(x, 2000)); await r.continue().catch(() => {}); });   // (the page lives on a moment while it leaves)
    await d.reload({ waitUntil: 'domcontentloaded' }); await got; ok('5 set-up: a list is kept', (await lists()).length > 0);
    await tab.evaluate(a => localStorage.setItem('pocketbase_auth', a), a2); let2();
    await d.waitForURL(u => u.pathname === '/', { timeout: 15000 }).catch(() => {}); await new Promise(r => setTimeout(r, 500)); const left = await lists(); ok('5 another login in another tab: nothing kept, under neither account', !left.length, left);
    ok('no page errors', !errD.concat(p.errs || []).length, errD.concat(p.errs || []).slice(0, 5));
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
