// A DM's homebrew gift on the player's sheet, end to end (#766 slice B; engine §11 "A DM's gift on the sheet",
// web/sheet-boot.js giftsApi and itemPics, the picture in web/dm-items.js; server: pb_hooks/homebrew.pb.js and
// server/play_dm_strip.go; spec: project doc claude/homebrew-items-spec.md rev 3, "Acceptance checks"). Why: the gift
// must arrive like a party member's (#801), stay the player's own (private until "Show to party", D2 and O7a) and
// survive what a tracker goes through (a reload, a D&D Beyond sync, an older tab's save).
// The DM (laptop) runs a code table where Pip and Bree (phones) sit; Pip's sheet is Public, so Bree may open it.
//   1. The DM hangs a picture on a library item in DM Tools › Items and hands it to Pip twice.
//   2. Pip: the card says "The DM of Item night offers you …"; Accept: Gear lists it "From the DM", with its picture
//      and Read more (the whole 2,000 characters); after a reload and after a D&D Beyond sync it is still there.
//   3. Offline: the last card still shows and Accept says it needs a connection; online, Refuse clears the card.
//   4. Bree on Pip's sheet sees neither the item nor its picture; Pip's Edit → Show to party; then she sees both.
//   5. Equip and its charges counter work; R2: a save from a tab without the entry, the next load adds it back
//      (giftsSettle); D&D Beyond down: it stays; × drops it.
//   Screenshots (homebrew-*.png in $OUT): the offer card and the "From the DM" row at 390 px, light and dark; the
//   Items form with its picture at 1280.
// Run: node tools/test/web/e2e-homebrew.js [server URL], or bash tools/verify.sh e2e-homebrew. Needs DDB_FIXTURES.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, until } = watch, OUT = process.env.OUT || '/tmp/verify';
const NAME = 'Flame Tongue Shortsword (homebrew)', TEXT = ('While you hold this sword, flames burst from the blade. ' + 'Fire licks along its edge and lights the dark around you. '.repeat(40)).slice(0, 1999) + '.';
(async () => {
  const su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const d = await watch.make(b, 'hbsd' + t + '@example.test', { width: 1280, height: 900 });
    const code = await watch.codeTable(d, 'Item night');
    const pp = await watch.make(b, 'hbsp' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(pp, 'https://www.dndbeyond.com/characters/900000002');
    const br = await watch.make(b, 'hbsb' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(br, 'https://www.dndbeyond.com/characters/900000003');
    const tid = await watch.joinCode(pp, code), tid2 = await watch.joinCode(br, code);
    await fetch(B + '/api/collections/characters/records/' + pp.cid, { method: 'PATCH', headers: { Authorization: su, 'content-type': 'application/json' }, body: JSON.stringify({ visibility: 'public' }) });
    const pPath = await pp.evaluate(() => location.pathname);
    ok('(set-up: Pip (Public) and Bree sit at the DM\'s code table)', !!tid && tid === tid2, [tid, tid2]);
    // (a fade that the switch to dark cuts short rejects its `finished`: it's over too, #1196)
    const shots = async (p, name) => { for (const cs of ['light', 'dark']) { await p.emulateMedia({ colorScheme: cs }); await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))])); await p.screenshot({ path: OUT + '/homebrew-' + name + '-' + cs + '.png' }); } await p.emulateMedia({ colorScheme: 'light' }); };
    const gear = async (p, path) => { if (path) await p.goto(B + path); else await p.reload(); await p.waitForSelector('#vitals');
      await p.evaluate(() => showTab('gear')); await p.evaluate(() => typeof giftsLoad === 'function' && giftsLoad()); await watch.still(p); };
    const menu = async (p, sel) => { await p.evaluate(s => { const m = document.querySelector(s).closest('.gmenu'); if (m.hidden) document.querySelector('[aria-controls="' + m.id + '"]').click(); }, sel); await p.click(sel); };
    const has = (p, n = NAME) => p.evaluate(n => DATA.inventory.some(i => i.name === n), n);

    // ── 1. the DM's item, its picture, two gifts ──
    const it = (await watch.call(d, '/api/homebrew', { table: tid, name: NAME, filter: 'Weapon', base: 'Shortsword', rarity: 'Rare', charges: 3, text: TEXT, sheet: { damage: '1d6', dmgType: 'Piercing', props: ['Finesse', 'Light'] } })).j.item || {};
    await d.reload(); await dmTab(d, 'items'); await d.waitForSelector('#dmitems .hbrow'); await d.click('#dmitems .hbrow');
    await d.waitForSelector('#hbpicup');
    const jpg = await d.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#c0392b'; g.fillRect(0, 0, 600, 600); g.fillStyle = '#e8c46a'; g.fillRect(250, 40, 100, 520);
      const bl = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); return Array.from(new Uint8Array(await bl.arrayBuffer())); });
    await d.setInputFiles('#hbpicf', { name: 'flame.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg) });
    ok('the DM hangs a picture on the item (Items form)', await until(d, () => !!document.querySelector('.hbpic img') && /picture is up/.test(document.querySelector('#hbform').textContent), null, 20000));
    await d.screenshot({ path: OUT + '/homebrew-dmpic-1280.png', fullPage: true });
    const g1 = await watch.call(d, '/api/homebrew/' + it.id + '/give', { table: tid, to: [pp.cid] });
    const g2 = await watch.call(d, '/api/homebrew/' + it.id + '/give', { table: tid, to: [pp.cid] });
    ok('(two gifts of it to Pip)', g1.s === 200 && g2.s === 200, [g1, g2]);

    // ── 2. Pip accepts the first ──
    await gear(pp);
    const card = await pp.textContent('.giftcard').catch(() => '');
    ok('Pip\'s card: "The DM of Item night offers you …", Refuse and Accept', /The DM of Item night offers you Flame Tongue Shortsword \(homebrew\)/.test(card) && !!(await pp.$('.giftcard [data-g="decline"]')) && !!(await pp.$('.giftcard [data-g="accept"]')), card);
    await pp.evaluate(() => document.getElementById('verifynudge')?.remove());   // (the "Verify to join" card: not this test's)
    await shots(pp, 'offer-390');
    await pp.click('.giftcard [data-g="accept"]');
    ok('Accept: the item is Pip\'s, "From the DM"', await until(pp, n => DATA.inventory.some(i => i.name === n && i.dm) && [...document.querySelectorAll('.chip.gfrom')].some(x => x.textContent === 'From the DM'), NAME));
    ok('…with its picture (the library item\'s)', await until(pp, n => /\/api\/files\/.*\/item_small_/.test(itemArtOf(n) || ''), NAME, 15000), await pp.evaluate(n => itemArtOf(n), NAME));
    await pp.evaluate(n => { document.getElementById('verifynudge')?.remove(); const r = [...document.querySelectorAll('.item.gr')].find(x => x.textContent.includes(n)); r.scrollIntoView({ block: 'center' }); }, NAME);
    await watch.still(pp); await shots(pp, 'fromdm-390');
    await pp.click('[data-g="more"]');
    ok('…Read more shows the whole 2,000 characters', await until(pp, () => [...document.querySelectorAll('[data-panel="gear"] details.use[open] .foldbd')].some(x => x.textContent.trim().length === 2000)));
    await watch.saved(pp);
    await gear(pp);
    ok('after a reload: still there, "From the DM"', await has(pp) && [...await pp.$$eval('.chip.gfrom', x => x.map(e => e.textContent))].includes('From the DM'));
    await pp.evaluate(() => window.SHEET.pull(compact)); await gear(pp);
    ok('after a D&D Beyond sync: still there', await has(pp));

    // ── 3. offline, then Refuse ──
    await pp.context().setOffline(true); await pp.evaluate(() => giftsLoad());
    ok('offline: the last card still shows', /offers you/.test(await pp.textContent('.giftcard').catch(() => '')));
    await pp.click('.giftcard [data-g="accept"]');
    ok('…and Accept says it needs a connection', /need a connection/.test(await pp.waitForSelector('.toast.geartoast').then(x => x.textContent())));
    await pp.context().setOffline(false);
    await gear(pp); await pp.click('.giftcard [data-g="decline"]');
    ok('online: Refuse clears the card', await until(pp, () => !document.querySelector('.giftcard')));

    // ── 4. Bree, before and after Show to party ──
    await gear(br, pPath); await br.evaluate(() => loadItemPics()); await watch.still(br);
    ok('Bree on Pip\'s sheet: no item, no picture', !(await has(br)) && !(await br.evaluate(() => [...(IPIC ? IPIC.by.keys() : [])].length && DATA.inventory.some(i => itemPicOf(i.name)))));
    // (private: Give… says how to show it first; the gifts need one D&D Beyond campaign, set by the test superuser)
    ok('Pip: Edit → Give… while it is private: says to show it first, no box', await pp.evaluate(async n => { const g = window.SHEET.gifts, c = g.canGive; g.canGive = true; const i = DATA.inventory.find(x => x.name === n);
      const shown = /data-g="give"/.test(gearMenu(i, {})); await giftAsk('give', i.id); g.canGive = c; return shown && /still private/.test((document.querySelector('.toast.geartoast') || {}).textContent || '') && !document.querySelector('.giftbox'); }, NAME));
    await menu(pp, '.gmenu [data-g="party"]');
    ok('Pip: Edit → Show to party', /now shows to your party/.test(await pp.waitForSelector('.toast.geartoast').then(x => x.textContent())));
    await watch.saved(pp);
    await gear(br, pPath); await br.evaluate(() => loadItemPics());
    const bi = await has(br), bp = await until(br, n => /\/api\/files\/.*\/item_small_/.test(itemArtOf(n) || ''), NAME, 15000);
    ok('…now Bree sees the item and its picture', bi && bp, [bi, bp]);

    // ── 5. equip, charges, an older tab's save, D&D Beyond down, drop ──
    const k = await pp.evaluate(n => DATA.inventory.find(i => i.name === n).id, NAME);
    await pp.click('[data-act="itemeq"][data-id="' + k + '"]');
    ok('equip works', await until(pp, n => DATA.inventory.find(i => i.name === n).equipped === true, NAME));
    ok('its charges counter is there (3)', await pp.evaluate(() => RES.some(r => r.key === 'i_flame-tongue-shortsword-homebrew' && r.max === 3)));
    await watch.saved(pp);
    await pp.evaluate(async k => { const pb = window.SHEET.pb, r = await pb.collection('play').getFirstListItem(pb.filter('character = {:c}', { c: window.SHEET.character.id }));
      const st = r.state; delete st.addm[k]; st.added = (st.added || []).filter(x => x.inv.id !== k); delete (st.at || {})['addm.' + k];
      await pb.collection('play').update(r.id, { state: st }); localStorage.removeItem(SKEY); }, k);
    await gear(pp);
    ok('R2: a save from a tab without the entry: the next load adds it back', await until(pp, n => DATA.inventory.some(i => i.name === n), NAME));
    await pp.route('**/api/ddb/**', r => r.fulfill({ status: 503, body: '{}' })); await gear(pp);
    ok('D&D Beyond down: it stays', await has(pp)); await pp.unroute('**/api/ddb/**');
    await pp.click('[data-act="itemdel"][data-id="' + k + '"]'); await pp.click('.modal.confirm [data-m="1"]');
    ok('× drops it', await until(pp, n => !DATA.inventory.some(i => i.name === n), NAME));
    const bad = [d.errs, pp.errs, br.errs].flat(); ok('no page errors' + (bad.length ? ': ' + JSON.stringify(bad.slice(0, 3)) : ''), !bad.length);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
