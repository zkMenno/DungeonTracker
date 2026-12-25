// Gifts between party members on the sheet (#801; spec: project doc claude/give-items-spec.md, "Sheet"; engine §2
// GIFTS / giftLeft / applyGear / mergeAdded, §11 giftCards / giftsSettle / giftAct). The server's rows come from a
// stand-in for window.SHEET.gifts (web/sheet-boot.js's giftsApi): a test init script that keeps the rows in this
// browser's storage and answers Give, Accept, Refuse and Take back as the routes would (server/pb_hooks/gifts.pb.js,
// tested on its own by tools/test/web/giftstest.py). Checks, from the spec's acceptance list:
//   • the giver: a fully given Cloak of Protection leaves the list and stops protecting (AC and saves back down), part
//     of a stack counts less, an item D&D Beyond lists at 0 stays, a partial give of added rope and a decline (back);
//     "Given to Pip" under Lost or left behind, with Take back while it waits;
//   • the receiver: a gift card with Refuse and Accept; accepted, an ordinary added item with "From Corwin"; Pip
//     accepts 2 then 1 Potion of Climbing, adds 2 on D&D Beyond (a sync) → 3; a drunk gift stays drunk after a sync;
//     two phones that each accepted a gift merge to both; plain gifted arrows count and shoot; "From Corwin" offline;
//     a take request (Give and Refuse on the owner's card; Take back on the asker's);
//   • an offer of 26 days ago arrives when accepted; a gift removed or changed on one phone stays so when another phone
//     with an old copy adds it by itself later (#1135);
//   • Give on an ask for a DM's item waits until what Show to party says now is on the server; can't it, nothing is sent;
//   • offline (D12): Give and Accept say they need a connection; nothing changes.
// Invented characters only (the rogue-fighter fixture, Pip Marrowby, and a variant with a Cloak); no real players' data.
// Run: node tools/test/gift-merge.js (after node tools/build.js), or bash tools/verify.sh gift-merge.
// Screenshots: $OUT/gift-merge-*.png (390 and 320 px, dark and light).
const fs = require('fs'), path = require('path');
const { check, withBrowser, fixtureSheet, offlineExternal, serverUp, url, OUT, viaMenu, still, covPage } = require('./lib');
fs.mkdirSync(OUT, { recursive: true });
const ARROWS = '900100006', CLOAK = '900100021', TOOLS = '900100008', ME = 'pipcharacter001', CORWIN = 'corwincharact01', BREE = 'breecharacter01';
const base = { defId: null, attune: false, attuned: false, type: null, sub: null, inPack: false, isContainer: false, magic: false, rarity: null, bundle: 1, damage: null, dmgType: null, props: [],
  range: null, longRange: null, attackType: null, category: null, ac: null, armorType: null, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: '' };
// the variant: a Cloak of Protection (+1 AC and saves, attuned), Thieves' Tools listed at 0; sync: its D&D Beyond
// version (syncedAt), extra: more items D&D Beyond lists after a sync
const sheet = (as, sync, extra) => fixtureSheet('rogue-fighter', d => {
  d.syncedAt = sync || '2026-12-01T10:00:00Z';
  d.inventory.find(i => String(i.id) === TOOLS).qty = 0;
  d.inventory.push(Object.assign({}, base, { id: +CLOAK, defId: 900200021, name: 'Cloak of Protection', type: 'Wondrous item', filter: 'Wondrous item', qty: 1, equipped: true, attune: true, attuned: true, magic: true, rarity: 'Uncommon', weight: 1, text: '+1 to AC and saving throws.' }));
  (extra || []).forEach(x => d.inventory.push(Object.assign({}, base, x)));
  d.mods.push({ src: 'item', type: 'bonus', sub: 'armor-class', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Armor Class' },
    { src: 'item', type: 'bonus', sub: 'saving-throws', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Saving Throws' });
}, as);
const F = sheet('gift-merge'), SYNCED = (extra, n) => sheet('gift-merge-sync' + n, '2026-12-0' + (n + 1) + 'T10:00:00Z', extra);
const now = () => new Date().toISOString().replace('T', ' ');
const item = (name, more) => Object.assign({ name, filter: 'Other Gear', inPack: true, props: [], equipped: false, isContainer: false }, more || {});
// a gift row as GET /api/gifts/char/<id> gives it
const row = (id, o) => Object.assign({ id, campaign: '777', ask: false, state: 'pending', fromBase: 0, created: now(), left: o.qty }, o);

// The stand-in for window.SHEET.gifts: the rows live in localStorage 'gift-test' ({char, list, people, as, offline}),
// so a reload or a second page in the same browser sees the same "server"
const stub = () => {
  const G = () => JSON.parse(localStorage.getItem('gift-test') || 'null'), put = g => localStorage.setItem('gift-test', JSON.stringify(g));
  const g0 = G(); if (!g0) return;
  const net = () => { if (G().offline) { const e = new Error('Failed to fetch'); e.status = 0; throw e; } };
  const find = (g, id) => [].concat(g.list.in, g.list.out, g.list.asks).find(r => r.id === id);
  const drop = (g, id) => ['in', 'out', 'asks'].forEach(k => { g.list[k] = g.list[k].filter(r => r.id !== id); });
  window.SHEET = { trial: true, mine: g0.mine !== false, partyLog: false, character: { id: g0.char }, async pull() { throw new Error('test sheet: no sync'); },
    gifts: { list: g0.list, people: g0.people || {}, as: g0.as || [], canGive: g0.mine !== false, calls: [],
      async load() { net(); const g = G(); this.people = g.people || {}; return g.list; },
      async give(to, src, qty) { net(); this.calls.push(['give', to, src, qty]); const g = G(); const i = DDB_INV.find(x => String(x.id) === src);
        g.list.out.push({ id: 'g' + Date.now().toString(36).slice(-8) + 'aaaaaa', campaign: '777', from: g.char, to, fromName: 'Pip', ask: false, state: 'pending', src, qty, left: qty,
          fromBase: i ? i.qty : qty, created: new Date().toISOString().replace('T', ' '), item: { name: (DATA.inventory.find(x => String(x.id) === src) || {}).name } }); put(g); return { gift: {} }; },
      async take(by, src, qty) { net(); this.calls.push(['take', by, src, qty]); return { gift: {} }; },
      async accept(id) { net(); this.calls.push(['accept', id]); const g = G(), r = find(g, id); r.state = 'accepted'; if (g.lower && g.lower[id]) r.qty = r.left = g.lower[id];
        if (r.ask) { drop(g, id); r.left = r.qty; g.list.out.push(r); } put(g); return { gift: { id, qty: r.qty, state: 'accepted' } }; },
      async decline(id) { net(); this.calls.push(['decline', id]); const g = G(); drop(g, id); put(g); return { ok: true }; },
      async cancel(id) { net(); this.calls.push(['cancel', id]); const g = G(); drop(g, id); put(g); return { ok: true }; } } };
};

withBrowser(async browser => {
  await serverUp;
  // one "phone": a context whose storage holds the gift rows g, opened on file f
  const phone = async (g, f, width = 390, scheme = 'dark') => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme }); await offlineExternal(ctx);
    await ctx.addInitScript(g => { if (!localStorage.getItem('gift-test')) localStorage.setItem('gift-test', JSON.stringify(g)); }, g);
    await ctx.addInitScript(stub);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000); await covPage(p);
    await go(p, f); return p;
  };
  const go = async (p, f) => { await p.goto(url(f)); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn') && typeof GIFTS !== 'undefined');
    await p.evaluate(() => typeof giftsBusy !== 'undefined' && giftsBusy); await p.evaluate(() => new Promise(r => setTimeout(r, 0))).then(() => p.evaluate(() => giftsLoad()));
    await p.evaluate(() => showTab('gear')); await still(p); };
  const setG = (p, fn) => p.evaluate(fn);
  const look = p => p.evaluate(() => ({ ac: D.ac, dex: D.saves.find(s => s.a === 'dex').bonus, cloak: DATA.inventory.some(i => i.name === 'Cloak of Protection'),
    arrows: arrowsLeft(), tools: (DATA.inventory.find(i => i.name === "Thieves' Tools") || {}).qty, rope: DATA.inventory.filter(i => i.name === 'Rope').reduce((a, i) => a + i.qty, 0),
    climb: invQty('Potion of Climbing'), greater: itemLeft('Potion of Greater Healing'),
    cards: [...document.querySelectorAll('.giftcard .giftrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim()),
    lost: [...document.querySelectorAll('.lostcard .gifted')].map(r => r.textContent.replace(/\s+/g, ' ').trim()),
    from: [...document.querySelectorAll('[data-panel="gear"] .chip.gfrom')].map(x => x.textContent), addm: Object.keys(S.addm).filter(k => /^add-g/.test(k)),
    calls: window.SHEET.gifts.calls.map(c => c[0]) }));
  const shots = async (p, name) => { for (const s of ['dark', 'light']) { await p.emulateMedia({ colorScheme: s }); await still(p); await p.screenshot({ path: path.join(OUT, 'gift-merge-' + name + '-' + s + '.png') }); } await p.emulateMedia({ colorScheme: 'dark' }); };

  // ── The giver (Pip gives to Corwin) ──
  {
    const g = { char: ME, people: { [CORWIN]: 'Corwin Ashby', [BREE]: 'Bree' }, list: { in: [], out: [], asks: [] } };
    const p = await phone(g, F);
    const a = await look(p);
    check('start: the Cloak protects (AC and DEX save +1), 20 arrows, Thieves\' Tools listed at 0 stay', a.cloak && a.arrows === 20 && a.tools === 0, a);
    // the Edit menu has Give… on an item, not on Thieves' Tools at 0
    check('Edit → Give… on the Cloak; none on an item at 0', await p.evaluate(id => !!document.querySelector('.gmenu [data-act="gift"][data-g="give"][data-id="' + id + '"]') && !document.querySelector('.gmenu [data-g="give"][data-id="900100008"]'), CLOAK));
    await viaMenu(p, '.gmenu [data-g="give"][data-id="' + CLOAK + '"]'); await p.waitForSelector('.giftbox');
    check('the Give box: party members to pick, Give waits for a pick, primary on the right', await p.evaluate(() => { const b = document.querySelector('.giftbox'), ok = b.querySelector('[data-m="1"]'), no = b.querySelector('[data-m="0"]');
      return b.querySelectorAll('input[name="gto"]').length === 2 && ok.disabled && ok.classList.contains('primary') && ok.getBoundingClientRect().left > no.getBoundingClientRect().left; }));
    await shots(p, 'give-box-390');
    await p.click('.giftbox .atopt:first-child'); await p.click('.giftbox [data-m="1"]');
    await p.waitForFunction(() => !DATA.inventory.some(i => i.name === 'Cloak of Protection'));
    const b = await look(p);
    check('a fully given Cloak leaves the list and stops protecting (AC and DEX save 1 lower)', !b.cloak && b.ac === a.ac - 1 && b.dex === a.dex - 1, { a, b });
    check('…"Given to Pip" style line under Lost or left behind, waiting, with Take back', b.lost.length === 1 && /Cloak of Protection/.test(b.lost[0]) && /Corwin Ashby/.test(b.lost[0]) && /Take back/.test(b.lost[0]), b.lost);
    // part of a stack: 5 of 20 arrows
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.list.out.push({ id: 'garrows00000001', campaign: '777', from: g.char, to: 'breecharacter01', fromName: 'Pip', ask: false, state: 'accepted', src: '900100006', qty: 5, left: 5, fromBase: 20, created: '2026-12-09 10:00:00.000Z', item: { name: 'Arrows' } }); localStorage.setItem('gift-test', JSON.stringify(g)); return giftsLoad(); });
    const c = await look(p);
    check('5 of 20 arrows given: 15 left to shoot, "Given to Bree" (no Take back once accepted)', c.arrows === 15 && c.lost.some(t => /Arrows ×5/.test(t) && /Given to Bree/.test(t) && !/Take back/.test(t)), c);
    await p.evaluate(() => { const l = document.querySelector('.lostcard'); l.open = true; l.scrollIntoView(); });
    await shots(p, 'giver-lost-390');
    // Take back the cloak
    await p.click('.lostcard [data-g="cancel"]'); await p.waitForFunction(() => DATA.inventory.some(i => i.name === 'Cloak of Protection'));
    const d = await look(p);
    check('Take back: the Cloak is back and protects again', d.cloak && d.ac === a.ac && d.calls.includes('cancel'), d);
    // offline: Give says it needs a connection and sends nothing
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.offline = true; localStorage.setItem('gift-test', JSON.stringify(g)); });
    await p.context().setOffline(true);
    const n0 = (await look(p)).calls.length;
    await viaMenu(p, '.gmenu [data-g="give"][data-id="' + CLOAK + '"]');
    await p.waitForSelector('.toast.geartoast');
    check('offline: Give says it needs a connection, no box, nothing sent', await p.evaluate(() => /need a connection/.test(document.querySelector('.toast.geartoast').textContent) && !document.querySelector('.giftbox')) && (await look(p)).calls.length === n0);
    await p.context().setOffline(false);
    check('no page errors (giver)', !p.errs.length, p.errs);
    await p.covDone(); await p.close();
  }

  // ── Added rope: a partial give, then a decline ──
  {
    const g = { char: ME, people: { [CORWIN]: 'Corwin Ashby' }, list: { in: [], out: [], asks: [] } };
    const p = await phone(g, F);
    await p.evaluate(() => { addSet({ 'add-ropeextra01': { inv: { id: 'add-ropeextra01', name: 'Rope', filter: 'Other Gear', inPack: true, qty: 3, props: [], added: true }, had: 1, at: Date.now() } }); save(); addedChanged(); });
    const a = await look(p);
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.list.out.push({ id: 'grope000000001', campaign: '777', from: g.char, to: 'corwincharact01', fromName: 'Pip', ask: false, state: 'pending', src: 'add-ropeextra01', qty: 2, left: 2, fromBase: 3, created: '2026-12-09 10:00:00.000Z', item: { name: 'Rope' } }); localStorage.setItem('gift-test', JSON.stringify(g)); return giftsLoad(); });
    const b = await look(p);
    check('2 of 3 added ropes given: 2 fewer (D&D Beyond\'s one stays)', a.rope === 4 && b.rope === 2, { a: a.rope, b: b.rope });
    // Corwin declines: the row goes on the server; the next load gives them back
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.list.out = []; localStorage.setItem('gift-test', JSON.stringify(g)); return giftsLoad(); });
    check('declined: the ropes are back', (await look(p)).rope === 4);
    // a use in the app is play, not a removal: 5 added Silk Rope, 2 given (accepted) → 3; one used → 2, before and
    // after a sync (addSpend takes the use into the entry), and the gift row stays at 2
    await p.evaluate(() => { addSet({ 'add-silkrope0001': { inv: { id: 'add-silkrope0001', name: 'Silk Rope', filter: 'Other Gear', inPack: true, qty: 5, props: [], added: true }, had: 0, at: Date.now() } }); save(); addedChanged(); });
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.list.out = [{ id: 'gsilk000000001', campaign: '777', from: g.char, to: 'corwincharact01', fromName: 'Pip', ask: false, state: 'accepted', src: 'add-silkrope0001', qty: 2, left: 2, fromBase: 5, created: '2026-12-09 10:00:00.000Z', item: { name: 'Silk Rope' } }]; localStorage.setItem('gift-test', JSON.stringify(g)); return giftsLoad(); });
    const silk = () => p.evaluate(() => ({ left: itemLeft('Silk Rope'), row: GIFTS_U.giftsLeft(GIFTS.out, ADDED.find(a => a.inv.id === 'add-silkrope0001').inv.qty + (+ADDED.find(a => a.inv.id === 'add-silkrope0001').spent || 0)).rows.gsilk000000001 }));
    const s1 = await silk();
    await p.evaluate(() => { S.spent = Object.assign({}, S.spent, { 'Silk Rope': 1 }); save(); });
    const s2 = await silk();
    await go(p, SYNCED([], 3));
    const s3 = await silk();
    check('5 added Silk Rope, 2 given: 3; one used in the app: 2, also after a sync; the gift row stays at 2', s1.left === 3 && s2.left === 2 && s3.left === 2 && s1.row === 2 && s3.row === 2, { s1, s2, s3 });
    await p.covDone(); await p.close();
  }

  // ── The receiver (Corwin gives Pip potions and arrows) ──
  {
    const potion = item('Potion of Climbing', { filter: 'Potion', magic: true, rarity: 'Common' });
    const g = { char: ME, people: {}, lower: { gpotiona0000001: 2 }, list: { in: [
      row('gpotiona0000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '555', qty: 3, item: potion }),
      row('gpotionb0000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '555', qty: 1, item: potion }),
      row('ggreater0000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '556', qty: 2, item: item('Potion of Greater Healing', { filter: 'Potion', magic: true }) }),
      row('garrowsin000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '557', qty: 10, item: item('Arrows', { filter: 'Other Gear', type: 'Ammunition', inPack: false }) }),
      row('grefuse00000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '558', qty: 1, item: item('Spyglass') }),
    ], out: [], asks: [
      row('gask0000000001a', { ask: true, from: ME, to: BREE, fromName: 'Pip Marrowby', src: ARROWS, qty: 3, fromBase: 20, item: item('Arrows') }),
      row('gask0000000001b', { ask: true, from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '559', qty: 1, item: item('Lantern') }),
    ] } };
    g.people = { [BREE]: 'Bree' };
    const p = await phone(g, F);
    const a = await look(p);
    check('the cards at the top of Gear: 5 gifts with Refuse and Accept, Bree\'s ask, your own ask', a.cards.length === 7 && a.cards.some(t => /Corwin Ashby offers you Potion of Climbing ×3/.test(t))
      && a.cards.some(t => /Bree asks for your Arrows ×3/.test(t)) && a.cards.some(t => /You asked Corwin Ashby for Lantern/.test(t)), a.cards);
    check('the Gifts card is the first card on Gear', await p.evaluate(() => document.querySelector('[data-panel="gear"] .card').classList.contains('giftcard')));
    check('the primary button is the last (rightmost) in each row', await p.evaluate(() => [...document.querySelectorAll('.giftrow .gbtns')].every(g => { const b = [...g.querySelectorAll('.btn')]; return b.length === 1 || (b[b.length - 1].classList.contains('primary') && b[b.length - 1].getBoundingClientRect().left > b[0].getBoundingClientRect().left); })));
    check('390 px: no sideways scroll, buttons 44 px tall', await p.evaluate(() => document.documentElement.scrollWidth <= 390 && [...document.querySelectorAll('.giftrow .btn')].every(b => b.getBoundingClientRect().height >= 44)));
    await shots(p, 'cards-390');
    // Accept 2 then 1 Potion of Climbing (the first one lowered by the server to 2: read from its answer)
    await p.click('[data-g="accept"][data-id="gpotiona0000001"]'); await p.waitForFunction(() => invQty('Potion of Climbing') === 2);
    await p.click('[data-g="accept"][data-id="gpotionb0000001"]'); await p.waitForFunction(() => invQty('Potion of Climbing') === 3);
    await p.click('[data-g="accept"][data-id="ggreater0000001"]'); await p.waitForFunction(() => itemLeft('Potion of Greater Healing') === 2);
    await p.click('[data-g="accept"][data-id="garrowsin000001"]'); await p.waitForFunction(() => arrowsLeft() === 30);
    await p.click('[data-g="decline"][data-id="grefuse00000001"]'); await p.waitForFunction(() => !document.querySelector('[data-id="grefuse00000001"]'));
    const b = await look(p);
    check('accepted gifts are added items "From Corwin Ashby"; the refused Spyglass isn\'t', b.addm.length === 4 && b.from.length >= 3 && b.from.every(t => t === 'From Corwin Ashby') && !(await p.evaluate(() => DATA.inventory.some(i => i.name === 'Spyglass'))), b);
    check('plain gifted arrows count with D&D Beyond\'s (30)', b.arrows === 30);
    // shoot one with the ammo counter's −
    await p.evaluate(() => { S.spent = Object.assign({}, S.spent, { [ARROW_N]: (S.spent[ARROW_N] || 0) + 25 }); save(); paintRes(); });
    check('…and shoot: 25 fired, 5 left', (await look(p)).arrows === 5);
    // drink one Potion of Greater Healing (S.spent, as the Drink button counts it)
    await p.evaluate(() => { S.spent = Object.assign({}, S.spent, { 'Potion of Greater Healing': 1 }); save(); });
    // Bree's ask: Give; your own ask: Take back
    await p.click('[data-g="accept"][data-id="gask0000000001a"]'); await p.waitForFunction(() => arrowsLeft() === 2);
    await p.click('[data-g="cancel"][data-id="gask0000000001b"]'); await p.waitForFunction(() => !document.querySelector('[data-id="gask0000000001b"]'));
    const c = await look(p);
    check('Give on Bree\'s ask: 3 arrows off; Take back on your own ask: gone', c.arrows === 2 && c.calls.filter(x => x === 'cancel').length === 1 && !c.cards.length, c);
    // partial Give on a take request: server lowers 3 → 2; toast shows the 2 actually given, not 3
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.lower = Object.assign({}, g.lower, { gaskpart0000001: 2 });
      g.list.asks.push({ id: 'gaskpart0000001', campaign: '777', from: g.char, to: 'breecharacter01', fromName: 'Pip Marrowby', ask: true, state: 'pending', src: '900100022', qty: 3, fromBase: 20, created: '2026-12-09 10:00:00.000Z', item: { name: 'Arrows', filter: 'Other Gear', props: [] } });
      localStorage.setItem('gift-test', JSON.stringify(g)); });
    await p.evaluate(() => giftsLoad());
    await p.click('[data-g="accept"][data-id="gaskpart0000001"]'); await p.waitForSelector('.toast.geartoast');
    const giveToast = await p.evaluate(() => (document.querySelector('.toast.geartoast') || {}).textContent || '');
    check('partial Give on a take request: toast shows the lowered count (×2, not ×3)', /Arrows ×2/.test(giveToast) && !/Arrows ×3/.test(giveToast), giveToast);
    // a sync: D&D Beyond now lists 2 Potions of Climbing (Pip entered 2 of the 3); the drunk Greater Healing stays drunk
    const S2 = SYNCED([{ id: 900100030, name: 'Potion of Climbing', filter: 'Potion', qty: 2, magic: true, rarity: 'Common' }], 1);
    await go(p, S2);
    const d = await look(p);
    check('after a sync with 2 Potions of Climbing on D&D Beyond: 3 in all (the first gift is in D&D Beyond now)', d.climb === 3, d);
    await go(p, S2);
    check('…and stays 3 when the gift rows load again (the dropped gift isn\'t added back)', (await look(p)).climb === 3);
    check('a drunk gift stays drunk after the sync (1 of 2 Greater Healing left)', d.greater === 1, d);
    // offline: "From Corwin" still shows; Accept says it needs a connection
    await setG(p, () => { const g = JSON.parse(localStorage.getItem('gift-test')); g.offline = true; g.list.in.push({ id: 'goffline0000001', campaign: '777', from: 'corwincharact01', to: g.char, fromName: 'Corwin Ashby', ask: false, state: 'pending', src: '560', qty: 1, left: 1, fromBase: 1, created: '2026-12-09 10:00:00.000Z', item: { name: 'Lamp', filter: 'Other Gear', props: [] } });
      g.list.out = []; localStorage.setItem('gift-test', JSON.stringify(g)); });
    // (the server unreachable: the stand-in's load fails as fetch does; the page itself comes from the test server)
    await go(p, S2);
    await p.context().setOffline(true);
    const e = await look(p);
    check('offline: "From Corwin Ashby" still on the gifts', e.from.length >= 2 && e.from.every(t => t === 'From Corwin Ashby'), e.from);
    // (the device copy is the one from the last load: the Lamp offered after it isn't known, so add it the way a
    // load would have, then Accept)
    await p.evaluate(() => { GIFTS = giftsClean(JSON.parse(localStorage.getItem('gift-test')).list); addedChanged(); });
    const n0 = e.calls.length;
    await p.click('[data-g="accept"][data-id="goffline0000001"]'); await p.waitForSelector('.toast.geartoast');
    check('offline: Accept says it needs a connection, nothing sent, the card stays', await p.evaluate(() => /need a connection/.test(document.querySelector('.toast.geartoast').textContent) && !!document.querySelector('[data-id="goffline0000001"]')) && (await look(p)).calls.length === n0);
    await p.context().setOffline(false);
    check('no page errors (receiver)', !p.errs.length, p.errs);
    await p.covDone(); await p.close();
  }

  // ── Two phones: each accepted a gift; their trackers merge to both ──
  {
    const it = item('Spyglass');
    const g = { char: ME, people: {}, list: { in: [row('gphonea00000001', { from: CORWIN, to: ME, fromName: 'Corwin Ashby', src: '601', qty: 1, item: it }), row('gphoneb00000001', { from: BREE, to: ME, fromName: 'Bree', src: '602', qty: 1, item: item('Lamp') })], out: [], asks: [] } };
    const a = await phone(g, F), b = await phone(g, F);
    await a.click('[data-g="accept"][data-id="gphonea00000001"]'); await a.waitForFunction(() => DATA.inventory.some(i => i.name === 'Spyglass'));
    await b.click('[data-g="accept"][data-id="gphoneb00000001"]'); await b.waitForFunction(() => DATA.inventory.some(i => i.name === 'Lamp'));
    const sa = await a.evaluate(() => JSON.parse(JSON.stringify(S))), sb = await b.evaluate(() => JSON.parse(JSON.stringify(S)));
    const m = await a.evaluate(([x, y]) => Object.keys(mergeState(x, y).addm).filter(k => /^add-g/.test(k)).sort(), [sa, sb]);
    check('two phones merge: both accepted gifts kept', JSON.stringify(m) === JSON.stringify(['add-ggphonea00000001', 'add-ggphoneb00000001']), m);
    await a.close(); await b.close();
  }

  // ── An old offer, and a gift removed on one phone (#1135) ──
  {
    const old = new Date(Date.now() - 26 * 864e5).toISOString().replace('T', ' '), from = { from: CORWIN, to: ME, fromName: 'Corwin Ashby', qty: 1 };
    const g = { char: ME, people: {}, list: { in: [row('goldoffer000001', { ...from, src: '801', created: old, item: item('Spyglass') }), row('goldtaken000001', { ...from, src: '802', created: old, state: 'accepted', item: item('Lamp') }),
      row('gtoday000000001', { ...from, src: '803', state: 'accepted', item: item('Lantern') })], out: [], asks: [] } };
    const a = await phone(g, F), b = await phone(g, F), names = p => p.evaluate(() => ['Spyglass', 'Lamp', 'Lantern'].filter(n => DATA.inventory.some(i => i.name === n)).join());
    check('an accepted row of 26 days ago that this phone didn\'t accept isn\'t added; one of today is', await names(a) === 'Lantern', await names(a));
    // the list is fetched again while the Accept is on its way: the row on the card is no longer the one in GIFTS
    await a.evaluate(() => { const f = window.SHEET.gifts.accept; window.SHEET.gifts.accept = async function(id){ const x = await f.call(this, id); GIFTS = giftsClean(JSON.parse(JSON.stringify(GIFTS))); GIFTS.in.forEach(r => { if (r.id === id) r.state = 'pending'; }); return x; }; });
    await a.click('[data-g="accept"][data-id="goldoffer000001"]'); await a.waitForSelector('.toast.geartoast');
    check('an offer of 26 days ago, accepted, is added, also when the list came in again meanwhile', await names(a) === 'Spyglass,Lantern', await names(a));
    await go(a, F); check('…and is there after a reload', await names(a) === 'Spyglass,Lantern', await names(a));
    // phone a removes today's gift (offline: nobody hears of it) and only then a third phone, with an old copy, adds it by itself
    await a.evaluate(() => { addSet({ 'add-ggtoday000000001': null }); save(); addedChanged(); });
    // (phone b, which has the gift too, equips it, also before the third phone adds its own)
    await b.evaluate(() => { const x = ADDED.find(a => a.inv.id === 'add-ggtoday000000001'); addSet({ [x.inv.id]: Object.assign({}, x, { inv: Object.assign({}, x.inv, { equipped: true }) }) }); save(); addedChanged(); });
    const c = await phone(g, F); check('(a phone with an old copy adds today\'s gift by itself)', await names(c) === 'Lantern', await names(c));
    const S1 = p => p.evaluate(() => JSON.parse(JSON.stringify(S))), sa = await S1(a), sc = await S1(c);
    const m = await a.evaluate(([x, y]) => [mergeState(x, y), mergeState(y, x)].map(s => !!(s.addm['add-ggtoday000000001'] || {}).gone), [sa, sc]);
    check('the removal wins on both, though the other phone added the gift later', m.every(Boolean), m);
    // …also when phone a's clock is ten minutes slow (its × reads as from before the offer), and after Hand out, whose
    // sheet entry is stamped just before the gift row is made
    const slow = await a.evaluate(([x, y]) => { const id = 'add-ggtoday000000001', t = Date.parse(GIFTS.in.find(r => 'add-g' + r.id === id).created.replace(' ', 'T')) - 6e5;
      x.addm[id].gone = x.at['addm.' + id] = t; return [mergeState(x, y), mergeState(y, x)].map(s => !!(s.addm[id] || {}).gone); }, [sa, sc]);
    check('…also from a phone with a slow clock', slow.every(Boolean), slow);
    // D&D Beyond lists the gift after a sync: the entry goes, and the next load doesn't add it again
    const S3 = SYNCED([{ id: 900100031, name: 'Lantern', filter: 'Other Gear', qty: 1 }], 2); await go(c, S3); await go(c, S3);
    const once = await c.evaluate(() => [invQty('Lantern'), !!(S.addm['add-ggtoday000000001'] || {}).gone]);
    check('entered on D&D Beyond and synced: one Lantern, not two', once[0] === 1 && once[1], once);
    // the same for a change: b's Equip isn't undone by c's copy, added later
    const e = await b.evaluate(([x, y]) => [mergeState(x, y), mergeState(y, x)].map(s => s.addm['add-ggtoday000000001'].inv.equipped), [await S1(b), sc]);
    check('a change made on one phone stays too', e.every(Boolean), e);
    check('no page errors (an old offer)', ![a, b, c].some(p => p.errs.length), [a, b, c].map(p => p.errs));
    await a.covDone(); await a.close(); await b.close(); await c.close();
  }

  // ── Give on an ask for a DM's item: the server hears first what Show to party says now ──
  {
    const K = 'add-gwand0000000001', ASK = 'gaskwand0000001';
    const g = { char: ME, people: { [BREE]: 'Bree' }, list: { in: [], out: [], asks: [row(ASK, { ask: true, from: ME, to: BREE, fromName: 'Pip Marrowby', src: K, qty: 1, item: item('Wand') })] } };
    // on a fresh phone with the item shown and saved: do(), then Give; the stand-in db keeps what it was sent
    const give = async (mode, act) => {
      const p = await phone(g, F);
      const r = await p.evaluate(async ([K, ASK, mode, act]) => {
        const sent = [], srv = { mode: 'ok' };
        DB = { doc: () => ({ get: async () => ({ exists: false }), set: async s => { srv.began = true; if (srv.mode === 'fail') throw { status: 500 }; if (srv.mode === 'slow') await new Promise(r => setTimeout(r, 300)); const x = s.addm[K]; sent.push(!x || !x.inv ? 'gone' : x.inv.party ? 'shown' : 'hidden'); } }) };
        addSet({ [K]: { inv: { id: K, name: 'Wand', filter: 'Wondrous item', qty: 1, props: [], added: true, dm: true, tbl: 't', pic: 'x', party: true }, had: 0, at: Date.now() } }); save(); addedChanged(); await pushPlay(); if (pushing) await pushing;
        const start = !dirtyAt() && sent[sent.length - 1] === 'shown';
        srv.mode = mode;
        if (act === 'busy') { srv.began = false; S.hp = 3; save(); pushPlay(); while (!srv.began) await new Promise(r => setTimeout(r, 0)); }   // (a save on its way when the item is hidden)
        giftParty(K); if (act === 'remove') { addSet({ [K]: null }); save(); addedChanged(); }
        await giftAct('accept', ASK);
        return { start, last: sent[sent.length - 1], given: window.SHEET.gifts.calls.some(c => c[0] === 'accept'), busy: giftBusy, toast: (document.querySelector('.toast.geartoast') || {}).textContent };
      }, [K, ASK, mode, act]);
      check('no page errors (' + mode + ', ' + act + ')', !p.errs.length, p.errs); await p.covDone(); await p.close(); return r;
    };
    let r = await give('fail', 'hide'); check('hidden, and the save fails: Give sends nothing', r.start && !r.given && !r.busy, r);
    r = await give('fail', 'remove'); check('hidden and removed, and the save fails: Give sends nothing', r.start && !r.given && !r.busy, r);
    r = await give('ok', 'hide'); check('hidden, and the save works: the server knows before Give asks it', r.start && r.last === 'hidden' && r.given, r);
    r = await give('slow', 'busy'); check('hidden while another save is on its way: that one and the next land first', r.start && r.last === 'hidden' && r.given, r);
  }

  // ── 320 px, light: the cards fit ──
  {
    const g = { char: ME, people: {}, list: { in: [row('glong0000000001', { from: CORWIN, to: ME, fromName: 'Benachrichtigungseinstellungen the Unbreakable', src: '701', qty: 12, item: item('Bag of Benachrichtigungseinstellungen Holding') })], out: [], asks: [] } };
    const p = await phone(g, F, 320, 'light');
    check('320 px: no sideways scroll with a long unbreakable name; the buttons stay inside the card', await p.evaluate(() => { const c = document.querySelector('.giftcard').getBoundingClientRect();
      return document.documentElement.scrollWidth <= 320 && [...document.querySelectorAll('.giftrow .btn')].every(b => { const r = b.getBoundingClientRect(); return r.right <= c.right + 0.5 && r.height >= 44; }); }));
    await shots(p, 'cards-320');
    await p.covDone(); await p.close();
  }
});
