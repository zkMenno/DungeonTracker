// The page fixes of break-it pass 7 (#1182), each played as the evening that found it. Why: a whole table night found
// small things no test looked at, because each test plays one screen and stops.
//   #1190 the DM's campaign link: an empty box says so, and a link whose check fails stays in the box
//   #1191 a DM with a table and no character opens the home page on Campaigns, not on "Step 1 of 2"
//   #1187 a hero pressed in the tray while the middle of the map is under fog that lifts around heroes: the board asks
//         where; the next tap places it there, a drag only moves the map, Escape and ✕ stop it, the button (keyboard)
//         uses the middle; Undo fogs what the placing lifted; Place everyone puts the enemies down and asks for the party
//   #1192 the turn strip waits while your own die is still in your hand
//   #1193 a newcomer shows under "At the table" without a reload; an order older than 6 hours doesn't say "live"; a
//         character at 0 HP reads "Down"; "Inscribed…" goes once the chest is placed; a chest item says what it does;
//         drawing a wall says how
// Screenshots: breakit7-*.png in $OUT. Run: bash tools/verify.sh e2e-breakit7.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN }, shot = (p, n) => p.screenshot({ path: watch.shot('breakit7-' + n + '.png') });
    const d = await watch.make(b, 'b7d' + t + '@example.test', { width: 1280, height: 900 }, false, O);

    // ── #1190 ──
    await d.goto(B + '/dm'); await d.waitForSelector('#dmbecome');
    await d.evaluate(() => { const x = document.querySelector('#dmbecome details'); if (x) x.open = true; });
    const msg = () => d.evaluate(() => [...document.querySelectorAll('#dmbecome .dmmsg')].map(e => e.textContent).join(' ').trim());
    await d.click('#dmcheck'); ok('#1190 Check with an empty box says to paste the link', /Paste your campaign link first/.test(await msg()), await msg());
    const link = 'https://www.dndbeyond.com/campaigns/900299999'; await d.fill('#dmlink', link); await d.click('#dmcheck');
    await until(d, () => { const n = document.querySelector('#dmbecome .dmmsg'); return n && n.textContent.trim() && !/Paste your/.test(n.textContent) && !document.querySelector('#dmcheck').disabled; });
    ok('#1190 a failed check keeps the link in the box', await d.inputValue('#dmlink') === link, [await d.inputValue('#dmlink'), await msg()]);
    await shot(d, 'link');

    // ── #1191 ──
    const code = await watch.codeTable(d, 'Break-it night');
    await d.evaluate(() => { localStorage.removeItem('home-tab'); }); await d.goto(B + '/');
    await d.waitForSelector('.homelayout, .step', { timeout: 15000 }).catch(() => {});
    ok('#1191 a DM without a character lands on their Campaigns tab', await until(d, () => { const c = document.querySelector('[data-hometab=party]'); return !!c && c.getAttribute('aria-selected') === 'true' && !!document.querySelector('.htab[data-tab=party] a[href="/dm"]'); }), await d.evaluate(() => document.querySelector('#main').innerText.slice(0, 200)));
    await shot(d, 'home');

    // ── #1193.1: the DM's page is open, then a player joins ──
    await d.goto(B + '/dm'); await d.waitForSelector('.dmtable', { state: 'attached' }); await dmTab(d, 'party');
    const p = await watch.make(b, 'b7p' + t + '@example.test', { width: 390, height: 844 }, true, Object.assign({ reducedMotion: 'reduce' }, O)); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
    const tid = await watch.joinCode(p, code), name = await p.evaluate(() => window.SHEET.character.name);
    ok('#1193 a newcomer shows under "At the table" by itself', await until(d, n => { const s = document.querySelector('#dmseated'); return !!s && s.textContent.includes(n); }, name), await d.evaluate(() => (document.querySelector('#dmseated') || {}).innerText));

    // ── #1193.8: 0 HP on the Overview (the sheet shared, so the DM may see its HP) ──
    await p.evaluate(() => window.SHEET.pb.collection('characters').update(window.SHEET.character.id, { visibility: 'party' }));
    await p.evaluate(() => { S.hp = 0; save(); }); await watch.saved(p); await dmTab(d, 'overview');
    ok('#1193 at 0 HP the Overview says Down', await until(d, () => /\bDown\b/.test([...document.querySelectorAll('.dmopc')].map(e => e.textContent).join(' ')), null, 15000), await d.evaluate(() => (document.querySelector('#dmov, .dmov') || document.body).innerText.slice(0, 300)));
    await shot(d, 'down'); await p.evaluate(() => { S.hp = 20; save(); }); await watch.saved(p);

    // ── #1193.6 and #1192: the turn order ──
    const says = () => d.evaluate(() => (document.querySelector('.dmturnsays') || {}).textContent || '');
    await dmTab(d, 'combat'); await d.click('#dmfight'); await until(p, () => /Roll Initiative/.test((document.querySelector('#turnstrip') || {}).textContent || ''));
    await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); const card = await until(p, () => checkRoll && !checkRoll.veil, null, 20000); await p.evaluate(() => closeRoll());
    ok('#1193 a fresh order: the players see it live', card && await until(d, () => /live/.test((document.querySelector('.dmturnsays') || {}).textContent || '')), await says());
    await p.evaluate(() => { fxBusy = true; });   // the die is in the hand ("Flick to roll")
    await d.click('#dmnext'); await until(d, () => /Round 2/.test(document.querySelector('#dmturns').textContent));
    await p.waitForTimeout(1500);   // (a stretch in which nothing may come: no state to wait for)
    ok('#1192 the strip waits while your own die isn\'t thrown', await p.evaluate(() => /Round 1/.test(document.querySelector('#turnstrip').textContent)));
    await p.evaluate(() => { fxBusy = false; });
    ok('#1192 …and shows once it lies', await until(p, () => /Round 2/.test((document.querySelector('#turnstrip') || {}).textContent || ''), null, 5000));
    await d.addInitScript(() => { const n = Date.now; Date.now = () => n.call(Date) + 7 * 3600000; }); await d.reload(); await d.waitForSelector('.dmtable', { state: 'attached' }); await dmTab(d, 'combat');
    ok('#1193 seven hours later: it says that Next turn shows it again, not "live"', await until(d, () => /from an earlier session/.test((document.querySelector('.dmturnsays') || {}).textContent || '')), await says());

    // ── #1193.4 and .5: the chest ──
    const long = 'Rings by itself when a drowned creature comes within 60 feet.';
    const c = (await call(d, '/api/chests', { table: tid, op: 'save', name: 'Sea chest', mode: 'party', n: 1, coins: {}, items: [{ k: 'srd', qty: 1, item: { name: 'Lantern of Revealing', type: 'magic', filter: 'Other Gear', text: long } }, { k: 'srd', qty: 1, item: { name: 'Bagpipes', type: 'gear', filter: 'Other Gear' } }] })).j.chest;
    await call(d, '/api/chests', { table: tid, op: 'place', id: c.id }); await p.waitForSelector('#chestbox .chopen'); await p.click('#chestbox .chopen'); await p.waitForSelector('#chestbox .chitem'); await watch.still(p);
    ok('#1193 only the item with a text has "What is it?"', await p.evaluate(() => document.querySelectorAll('#chestbox .chlook').length) === 1);
    ok('#1193 …44 px to tap', await p.evaluate(() => document.querySelector('#chestbox .chlook').getBoundingClientRect().height >= 44));
    await p.focus('#chestbox .chlook'); await p.keyboard.press('Enter');
    ok('#1193 …it opens the text, takes nothing and keeps the focus', await p.evaluate(x => document.querySelector('#chestbox .chtext').textContent === x && !document.querySelector('#chestbox .chitem.mine') && document.activeElement.matches('.chlook[aria-expanded="true"]'), long));
    await shot(p, 'chest'); await p.click('#chestbox .chlook'); ok('#1193 …and a second tap folds it', !(await p.$('#chestbox .chtext')));

    // the DM inscribes one, and it is placed from another screen (the map)
    await dmTab(d, 'items'); await d.waitForSelector('#chnew:not([disabled])'); await d.click('#chnew'); await d.fill('#chname', 'Goblin sack'); await d.fill('#chccp', '4'); await d.click('#chsave');
    const box = () => d.evaluate(() => document.querySelector('#dmchests').textContent); await until(d, () => /Inscribed/.test(document.querySelector('#dmchests').textContent)); const had = /Inscribed/.test(await box());
    const sack = (await call(d, '/api/chests?table=' + tid)).j.chests.find(x => x.name === 'Goblin sack'); await call(d, '/api/chests', { table: tid, op: 'place', id: sack.id });
    ok('#1193 "Inscribed. Place it…" goes once the chest is placed elsewhere', had && await until(d, () => !/Inscribed/.test(document.querySelector('#dmchests').textContent)), await box());

    // ── #1187: the map, all under fog that lifts around heroes ──
    const m = await d.context().newPage(); m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs);
    const ready = () => m.waitForFunction(() => document.body.classList.contains('ready')); await m.goto(B + '/board/' + tid); await ready();
    const png = Buffer.from(await m.evaluate(() => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1400; const x = c.getContext('2d'); x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 2000, 1400); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await m.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png }); await m.waitForSelector('#bmaps img', { state: 'attached' });
    const map = await m.evaluate(() => document.querySelector('#bmaps img').dataset.id), read = async () => (await call(m, '/api/board/open', { table: tid })).j.board;
    const foe = { id: 'b7gob1', t: 'b7ty', name: 'Goblin', max: 7, hp: 7, cond: [] };
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { b7ty: { id: 'b7ty', name: 'Goblin', ac: 13, hp: 7, atk: [], u: 1000 } }, num: { b7ty: 1 }, init: {}, lair: false, copies: [foe] } });
    const dark = async () => { const l = (await read()).tokens.map(x => x.id); if (l.length) await call(m, '/api/board/layout', { table: tid, remove: l });
      await call(m, '/api/board/fog', { table: tid, reveal: { [map]: { m: 9, dv: false } } }); await call(m, '/api/board/fog', { table: tid, fog: { [map]: '*' } }); await m.reload(); await ready(); await m.waitForSelector('#btray [data-place=c]'); await m.waitForFunction(() => document.querySelector('#bmaps img').style.width); return (await read()).fog[map]; };
    const all = await dark(), asks = () => m.evaluate(() => /Tap the map where they start/.test(document.querySelector('#btoasts').textContent)), heroes = async () => (await read()).tokens.filter(x => x.k === 'c');
    const when = async fn => { for (const end = Date.now() + 6000; Date.now() < end; await m.waitForTimeout(150)) if (fn(await read())) return true; return false; };   // the server's board, asked until fn says yes
    const placed = n => when(x => x.tokens.filter(k => k.k === 'c').length === n);
    await m.click('#btray [data-place=c]');
    ok('#1187 a hero pressed in the tray: the board asks where', await asks()); await watch.still(m); await shot(m, 'where');
    ok('#1187 …no token yet, the fog whole', !(await heroes()).length && (await read()).fog[map] === all);
    await m.mouse.move(800, 300); await m.mouse.down(); await m.mouse.move(760, 330, { steps: 5 }); await m.mouse.up(); ok('#1187 a drag moves the map and still asks', await asks() && !(await heroes()).length);
    await m.keyboard.press('Escape'); ok('#1187 Escape stops it', !(await asks())); await m.mouse.click(700, 300); ok('#1187 …and a tap then places nobody', !(await heroes()).length);
    const at = { x: 420, y: 260 }, want = await m.evaluate(q => { const r = document.querySelector('#bmaps img').getBoundingClientRect(); return { x: (q.x - r.x) / r.width * 2000 / 100, y: (q.y - r.y) / r.height * 1400 / 100 }; }, at);
    await m.click('#btray [data-place=c]'); await m.mouse.click(at.x, at.y); await placed(1);
    const h = (await heroes())[0], g = (await read()).grid; const sq = (g.sq || 100) / 100;
    ok('#1187 the next tap places the hero there', h && Math.abs((h.x + 0.5) * sq + (g.ox || 0) / 100 - want.x) <= 1.5 && Math.abs((h.y + 0.5) * sq + (g.oy || 0) / 100 - want.y) <= 1.5, { h, want, g });
    const lit = (await read()).fog[map]; ok('#1187 …the fog lifts around it', lit !== all);
    await m.click('#btoasts .btoast button.small'); await placed(0);
    ok('#1187 Undo takes the hero back and fogs what it lifted', await when(x => x.fog[map] === all), (await read()).fog[map].length);
    await m.focus('#btray [data-place=c]'); await m.keyboard.press('Enter'); ok('#1187 by keyboard the focus goes to "Use the middle"', await until(m, () => /Use the middle/.test(document.activeElement.textContent), null, 3000));
    await m.keyboard.press('Enter'); ok('#1187 …which places the hero', await placed(1));
    await dark(); await m.click('[data-placeall]');
    ok('#1187 Place everyone: the enemy stands, the board asks for the party', await until(m, () => /Tap the map where they start/.test(document.querySelector('#btoasts').textContent)) && !(await heroes()).length);
    await m.click('#btoasts .btoast:has(.iconbtn) .iconbtn'); ok('#1187 ✕ stops it', !(await asks()));
    await call(m, '/api/board/fog', { table: tid, fog: { [map]: '' } }); await m.reload(); await ready(); await m.click('#btray [data-place=c]'); ok('#1187 without fog there: placed at once, as before', await placed(1) && !(await asks()));

    // ── #1193.3: walls ──
    await watch.tool(m, '#bwallbtn'); await m.waitForSelector('#bwtools [data-wact=tool][data-v=wall]');
    ok('#1193 drawing a wall says how, without opening the "?"', await m.evaluate(() => [...document.querySelectorAll('.bdhint.bstat')].some(e => e.offsetHeight > 0 && /Tap where the wall starts/.test(e.textContent))), await m.evaluate(() => (document.querySelector('#bwtools') || {}).innerText));
    await shot(m, 'walls');

    for (const x of [d, p, m]) ok('no page errors', !x.errs.length, x.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.stack.split('\n').filter((l, i) => !i || /breakit7/.test(l)).join(' ')); process.exit(1); });
