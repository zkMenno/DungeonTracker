// A DM's homebrew gift on the sheet (#766; spec: project doc claude/homebrew-items-spec.md rev 3, "On screen"; engine
// §11 gearGift / gearMenu / gearPanel / itemPicKey / itemPicMay / giftCards / giftAct / giftParty / giftMore). Like
// gift-merge.js, the server's rows come from a stand-in for window.SHEET.gifts (web/sheet-boot.js's giftsApi joins the
// DM's offers into `in`, marked dm) plus one for window.SHEET.dmGiftText (Read more). The server side is tested on its
// own (tools/test/web/homebrewtest.py, homebrewstriptest.py); the real page in e2e-homebrew.js. Checks:
//   • the card: "The DM of <table> offers you …"; Accept → an added item add-g<id> with "From the DM" and the
//     "… from the DM of <table> is yours." toast;
//   • it counts: its weight in what you carry, attuned it counts toward the 3, its charges show and stay after a reload;
//   • Read more: the button while the text is short, the whole text folded open after; a text gone says so;
//   • Edit → Show to party / Hide from party sets and clears inv.party; its picture key is h<id>, and no Hang a picture;
//   • two phones that each accepted one DM gift merge to both, Show to party kept.
// Invented characters and items only (the rogue-fighter fixture). Run: node tools/test/homebrew-merge.js (after node
// tools/build.js), or bash tools/verify.sh homebrew-merge. Screenshots: $OUT/homebrew-merge-*.png (390 px, dark, light).
const fs = require('fs'), path = require('path');
const { check, withBrowser, fixtureSheet, offlineExternal, serverUp, url, OUT, viaMenu, still, covPage } = require('./lib');
fs.mkdirSync(OUT, { recursive: true });
const ME = 'pipcharacter001', RING = 'gdmring00000001', WAND = 'gdmwand00000001', GONE = 'gdmgone00000001', PIC = 'hring00000000001';
const F = fixtureSheet('rogue-fighter', d => { d.syncedAt = '2026-12-01T10:00:00Z'; }, 'homebrew-merge');
const now = () => new Date().toISOString().replace('T', ' ');
// a DM's gift row as giftsApi gives it (src '', dm, all of it left while pending); it: the snapshot (homebrew_utils.js)
const row = (id, it) => ({ id, dm: true, src: '', ask: false, state: 'pending', qty: 1, left: 1, fromName: 'Sewer run', created: now(),
  item: Object.assign({ filter: 'Wondrous item', inPack: true, props: [], equipped: false, isContainer: false, magic: true, rarity: 'Rare', dm: true, tbl: 'tblsewerrun0001', pic: '', more: false }, it) });
const LONG = 'A ring of green copper that hums near the sea. '.repeat(20);

// the stand-in: rows in localStorage 'hb-test' ({list, offline}); accept and decline as the /api/dmgifts routes do
const stub = () => {
  const G = () => JSON.parse(localStorage.getItem('hb-test') || 'null'), put = g => localStorage.setItem('hb-test', JSON.stringify(g));
  if (!G()) return;
  const net = () => { if (G().offline) { const e = new Error('Failed to fetch'); e.status = 0; throw e; } };
  window.SHEET = { trial: true, mine: true, partyLog: false, character: { id: 'pipcharacter001' }, async pull() { throw new Error('test sheet: no sync'); },
    async dmGiftText(id) { net(); if (id === 'gdmgone00000001') { const e = new Error('gone'); e.status = 404; throw e; } return 'A ring of green copper that hums near the sea. '.repeat(20); },
    gifts: { list: G().list, people: {}, as: [], canGive: false, calls: [],
      async load() { net(); return G().list; },
      async accept(id) { net(); this.calls.push(['accept', id]); const g = G(), r = g.list.in.find(x => x.id === id); r.state = 'accepted'; r.left = 0; put(g); return { gift: { id, qty: r.qty, state: 'accepted' } }; },
      async decline(id) { net(); this.calls.push(['decline', id]); const g = G(); g.list.in = g.list.in.filter(x => x.id !== id); put(g); return { ok: true }; } } };
};

withBrowser(async browser => {
  await serverUp;
  const go = async (p) => { await p.goto(url(F)); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn') && typeof GIFTS !== 'undefined');
    await p.evaluate(() => giftsLoad()); await p.evaluate(() => showTab('gear')); await still(p); };
  const phone = async (g) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' }); await offlineExternal(ctx);
    await ctx.addInitScript(g => { if (!localStorage.getItem('hb-test')) localStorage.setItem('hb-test', JSON.stringify(g)); }, g);
    await ctx.addInitScript(stub);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000); await covPage(p);
    await go(p); return p;
  };
  const toast = p => p.waitForSelector('.toast.geartoast').then(() => p.evaluate(() => document.querySelector('.toast.geartoast').textContent));
  const rowOf = (p, id) => p.evaluate(k => { const r = document.querySelector('[data-panel="gear"] .item.gr[data-gk="a' + k + '"]'); return r ? r.textContent.replace(/\s+/g, ' ') : ''; }, 'add-g' + id);
  const shots = async (p, name) => { for (const s of ['dark', 'light']) { await p.emulateMedia({ colorScheme: s }); await still(p); await p.screenshot({ path: path.join(OUT, 'homebrew-merge-' + name + '-' + s + '.png') }); } await p.emulateMedia({ colorScheme: 'dark' }); };

  const list = () => ({ in: [
    row(RING, { name: 'Ring of the Deep Tide', filter: 'Ring', attune: true, weight: 0.5, pic: PIC, more: true, text: LONG.slice(0, 260) }),
    row(WAND, { name: 'Stormcaller Wand', filter: 'Wand', weight: 2, uses: { max: 3, used: 0 }, text: 'Three charges of lightning.' }),
    row(GONE, { name: 'Lost Lantern', filter: 'Other Gear', weight: 1, magic: false, rarity: 'Common', more: true, text: 'A lantern.' })], out: [], asks: [] });

  // ── One phone: the cards, Accept, what the gift counts for, Read more, Show to party ──
  const g = { list: list() };
  const p = await phone(g);
  const cards = await p.evaluate(() => [...document.querySelectorAll('.giftcard .giftrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  check('the card: "The DM of Sewer run offers you …" for each of the 3 gifts', cards.length === 3 && cards.every(t => /^The DM of Sewer run offers you/.test(t)), cards);
  await shots(p, 'offers-390');
  const lb0 = await p.evaluate(() => carriedLb()), at0 = await p.evaluate(() => attuneCount());
  await p.click('[data-g="accept"][data-id="' + RING + '"]');
  const t1 = await toast(p);
  check('Accept: the toast names the DM\'s table', /Ring of the Deep Tide from the DM of Sewer run is yours/.test(t1), t1);
  await p.click('[data-g="accept"][data-id="' + WAND + '"]'); await p.waitForFunction(() => DATA.inventory.some(i => i.name === 'Stormcaller Wand'));
  await p.click('[data-g="accept"][data-id="' + GONE + '"]'); await p.waitForFunction(() => DATA.inventory.some(i => i.name === 'Lost Lantern'));
  const a = await p.evaluate(() => ({ addm: Object.keys(S.addm).filter(k => /^add-g/.test(k)).sort(), from: [...document.querySelectorAll('[data-panel="gear"] .chip.gfrom')].map(x => x.textContent),
    gift: [...document.querySelectorAll('[data-panel="gear"] .iname.gift')].map(x => x.textContent), dm: DATA.inventory.filter(i => i.dm).map(i => i.tbl) }));
  check('accepted: three added items add-g<id>, each "From the DM" (also in Key items), in the gift colour, dm and tbl kept', JSON.stringify(a.addm) === JSON.stringify(['add-g' + GONE, 'add-g' + RING, 'add-g' + WAND])
    && a.from.length >= 3 && a.from.every(t => t === 'From the DM') && ['Ring of the Deep Tide', 'Stormcaller Wand', 'Lost Lantern'].every(n => a.gift.some(t => t.includes(n))) && a.dm.length === 3 && a.dm.every(t => t === 'tblsewerrun0001'), a);
  check('they count toward what you carry (0.5 + 2 + 1 lb)', Math.abs(await p.evaluate(() => carriedLb()) - lb0 - 3.5) < 0.01, { lb0, lb: await p.evaluate(() => carriedLb()) });
  check('the wand\'s 3 charges show on its row', /3/.test(await rowOf(p, WAND)) && await p.evaluate(() => itemHasUses(DATA.inventory.find(i => i.name === 'Stormcaller Wand'))), await rowOf(p, WAND));
  // attuned (as the added item's own Edit stores it), the ring counts toward the 3
  await p.evaluate(id => { const x = ADDED.find(e => e.inv.id === id); addSet({ [id]: Object.assign({}, x, { inv: Object.assign({}, x.inv, { attuned: true }) }) }); save(); addedChanged(); }, 'add-g' + RING);
  check('attuned, the ring counts toward attunement', await p.evaluate(() => attuneCount()) === at0 + 1, { at0, at: await p.evaluate(() => attuneCount()) });
  check('its picture key is h<id> from the DM\'s library; no Hang a picture on it', await p.evaluate(([id, pic]) => { const i = DATA.inventory.find(x => x.id === id); IPIC = { at: Date.now(), by: {}, dm: true };
    const r = itemPicKey(i) === pic && !itemPicMay(i); IPIC = null; return r; }, ['add-g' + RING, PIC]));
  // Read more: the button while only 260 characters are kept; after it, the whole text folded open
  check('Read more on the ring and the lantern (more), not on the wand', await p.evaluate(ids => ids.map(id => !!document.querySelector('.gmore [data-g="more"][data-id="add-g' + id + '"]')).join(), [RING, GONE, WAND]) === 'true,true,false');
  await p.click('.gmore [data-g="more"][data-id="add-g' + RING + '"]'); await p.waitForFunction(id => !document.querySelector('.gmore [data-id="' + id + '"]'), 'add-g' + RING);
  check('…the whole description, open, the button gone', await p.evaluate(id => { const d = document.querySelector('[data-panel="gear"] .item.gr[data-gk="a' + id + '"] details.use'); return !!d && d.open && d.textContent.length > 900; }, 'add-g' + RING));
  await p.click('.gmore [data-g="more"][data-id="add-g' + GONE + '"]');
  const t2 = await toast(p);
  check('a text the DM took away: "That text isn’t there any more.", the button stays', /isn’t there any more/.test(t2) && await p.evaluate(id => !!document.querySelector('.gmore [data-id="' + id + '"]'), 'add-g' + GONE), t2);
  // Edit → Show to party, then Hide from party
  const party = () => p.evaluate(id => !!ADDED.find(e => e.inv.id === id).inv.party, 'add-g' + WAND);
  const sel = '.gmenu [data-g="party"][data-id="add-g' + WAND + '"]';
  check('Edit has Show to party on a DM gift (off at first)', await p.evaluate(s => (document.querySelector(s) || {}).textContent, sel) === 'Show to party' && !(await party()));
  await viaMenu(p, sel); const t3 = await toast(p);
  check('Show to party: inv.party set, the toast says so, the menu now says Hide from party', await party() && /now shows to your party/.test(t3) && await p.evaluate(s => document.querySelector(s).textContent, sel) === 'Hide from party', t3);
  await shots(p, 'accepted-390');
  // a reload: the device copy keeps the gifts, the charges and Show to party
  await go(p);
  check('after a reload: the 3 DM gifts, "From the DM", the wand\'s charges and Show to party kept', await p.evaluate(() => DATA.inventory.filter(i => i.dm).length) === 3
    && /From the DM/.test(await rowOf(p, WAND)) && await party() && await p.evaluate(() => DATA.inventory.find(i => i.name === 'Stormcaller Wand').uses.max) === 3);
  await viaMenu(p, sel); const t4 = await toast(p);
  check('Hide from party: inv.party gone again', !(await party()) && /hidden from your party again/.test(t4), t4);
  check('no page errors', !p.errs.length, p.errs);
  await p.covDone(); await p.context().close();

  // ── Two phones: each accepted one DM gift (one shown to the party); their trackers merge to both ──
  {
    const g2 = { list: list() };
    const x = await phone(g2), y = await phone(g2);
    await x.click('[data-g="accept"][data-id="' + RING + '"]'); await x.waitForFunction(() => DATA.inventory.some(i => i.name === 'Ring of the Deep Tide'));
    await y.click('[data-g="accept"][data-id="' + WAND + '"]'); await y.waitForFunction(() => DATA.inventory.some(i => i.name === 'Stormcaller Wand'));
    await viaMenu(y, '.gmenu [data-g="party"][data-id="add-g' + WAND + '"]'); await toast(y);
    const sx = await x.evaluate(() => JSON.parse(JSON.stringify(S))), sy = await y.evaluate(() => JSON.parse(JSON.stringify(S)));
    const m = await x.evaluate(([a, b]) => { const s = mergeState(a, b).addm; return Object.keys(s).filter(k => /^add-g/.test(k)).sort().map(k => k + ':' + !!s[k].inv.dm + ':' + !!s[k].inv.party); }, [sx, sy]);
    check('two phones merge: both DM gifts kept, dm on both, Show to party on the wand', JSON.stringify(m) === JSON.stringify(['add-g' + RING + ':true:false', 'add-g' + WAND + ':true:true']), m);
    check('no page errors (two phones)', !x.errs.length && !y.errs.length, x.errs.concat(y.errs));
    await x.covDone(); await y.covDone(); await x.context().close(); await y.context().close();
  }
});
