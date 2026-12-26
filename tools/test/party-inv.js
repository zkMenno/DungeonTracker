// The Gear tab's Party view (#801 slice D, D1b; spec: project doc claude/give-items-spec.md, "Party view", D16a, D17;
// engine §1 partyGear, §11 partySeg / partyPanel / partyLoad). The server's answers come from a stand-in for
// window.SHEET (web/sheet-boot.js): gifts (giftsApi: canGive, as) and pb, which answers the three reads the Party view
// makes (characters and play of the campaign, each member's gift rows), as the server's read rules would. The real
// server's side (who gets those reads at all): tools/test/web/e2e-partyinv.js. Checks, from the spec's acceptance list:
//   • a campaign member sees Character / Party at the top of Gear, on their own sheet and on a party member's;
//   • Party: read-only cards, one per character (this sheet first), counts as each sheet counts them: drops and gifts
//     given taken off, items added in the app on; a given Cloak (Pip → Bree) and a given Rope (Corwin → Bree) show once,
//     on Bree's card, "From …"; an item D&D Beyond lists at 0 stays; the reads ask for this campaign only;
//   • no switch for an outsider, a spectator or a board tablet (no character of theirs in the campaign: canGive false,
//     as empty) or a signed-out visitor (no gifts at all);
//   • the campaign's list carries no one else's sheet (as the server, #44): each is opened by itself;
//   • a member whose stored items can't be read is left out, everyone else shows (26 Dec 2026);
//   • offline: Party says it needs a connection; Character still works.
// Invented characters only (the rogue-fighter fixture, Pip Marrowby, plus Corwin and Bree made up here).
// Run: node tools/test/party-inv.js (after node tools/build.js), or bash tools/verify.sh party-inv.
// Screenshots: $OUT/party-inv-*.png (320, 390 and 1280 px, dark and light).
const fs = require('fs'), path = require('path');
const { check, withBrowser, fixtureSheet, offlineExternal, serverUp, url, OUT, still, covPage } = require('./lib');
fs.mkdirSync(OUT, { recursive: true });
const CLOAK = '900100021', ME = 'pipcharacter001', CORWIN = 'corwincharact01', BREE = 'breecharacter01';
const F = fixtureSheet('rogue-fighter', d => {
  d.inventory.push({ id: +CLOAK, defId: 900200021, name: 'Cloak of Protection', type: 'Wondrous item', filter: 'Wondrous item', qty: 1, equipped: true, attune: true, attuned: true, magic: true, props: [], inPack: false, isContainer: false, text: '' });
}, 'party-inv');
const now = '2026-12-10 10:00:00.000Z';
const row = (id, o) => Object.assign({ id, campaign: '777', ask: false, state: 'accepted', created: now }, o);
// what the "server" has: the other two characters of campaign 777 (a long name for the worst case), their trackers and gift rows
const PARTY = {
  chars: [
    { id: CORWIN, name: 'Corwin Ashby-Featherstonehaugh of the Long Road', data: { inventory: [
      { id: 501, name: 'Dagger', filter: 'Weapon', qty: 3 }, { id: 502, name: 'Rope, Hempen (50 feet)', filter: 'Other Gear', qty: 1 },
      { id: 503, name: 'Potion of Healing', filter: 'Potion', type: 'Potion', qty: 0 }] } },
    { id: BREE, name: 'Bree', data: { inventory: [{ id: 601, name: 'Lute', filter: 'Other Gear', qty: 1 }] } },
    // stored items that can't be read: left out, the others still show (26 Dec 2026)
    { id: 'oddcharacter001', name: 'Odd', data: { inventory: [{ id: 701, name: 'Odd Lute', type: { toString: 1, valueOf: 1 }, qty: 1 }] } }],
  plays: [
    { character: CORWIN, state: { gear: { '501:q': 3, '501:e': false, '501:lost': 1 }, addm: {
      'add-silk1': { inv: { id: 'add-silk1', name: 'Silk Rope', filter: 'Other Gear', qty: 3 }, spent: 2, had: 0, at: 3 },
      'add-chalk1': { inv: { id: 'add-chalk1', name: 'Chalk', filter: 'Other Gear', qty: 2 }, spent: 3, had: 0, at: 4 } } } },
    { character: BREE, state: { addm: {
      'add-gcloak00000000001': { inv: { id: 'add-gcloak00000000001', name: 'Cloak of Protection', filter: 'Wondrous item', qty: 1, from: 'Pip Marrowby' }, had: 0, at: 1 },
      'add-grope000000000001': { inv: { id: 'add-grope000000000001', name: 'Rope, Hempen (50 feet)', filter: 'Other Gear', qty: 1, from: 'Corwin Ashby-Featherstonehaugh of the Long Road' }, had: 0, at: 2 },
      'add-gone': { gone: Date.now() } } } }],
  outs: { [CORWIN]: [row('grope000000000001', { from: CORWIN, to: BREE, src: '502', qty: 1, fromBase: 1 }),
    row('gsilk000000000001', { from: CORWIN, to: BREE, src: 'add-silk1', qty: 2, fromBase: 5 }),
    row('gchalk00000000001', { from: CORWIN, to: BREE, src: 'add-chalk1', qty: 2, fromBase: 5 })], [BREE]: [] },
  // Pip's own rows: his Cloak, given to Bree and accepted
  mine: { in: [], out: [row('gcloak00000000001', { from: ME, to: BREE, src: CLOAK, qty: 1, fromBase: 1, left: 1, fromName: 'Pip', item: { name: 'Cloak of Protection' } })], asks: [] },
};

// The stand-in for window.SHEET: who (localStorage 'party-test': {mine, canGive, as, none, offline}) and the server above
const stub = P => {
  const who = JSON.parse(localStorage.getItem('party-test') || 'null'); if (!who) return;
  const net = () => { if (JSON.parse(localStorage.getItem('party-test')).offline) { const e = new Error('Failed to fetch'); e.status = 0; throw e; } };
  window.partyCalls = [];
  const pb = { authStore: { record: null }, filter: (f, v) => f.replace(/\{:(\w+)\}/g, (_, k) => JSON.stringify(v[k])),
    // (as the server: a list of more than one character carries no one else's sheet, server/pb_hooks/ddb.pb.js #44)
    collection: n => ({ async getFullList(o) { net(); window.partyCalls.push([n, o.filter, o.fields]); return n === 'characters' ? P.chars.map(c => ({ id: c.id, name: c.name })) : P.plays; },
      async getOne(id) { net(); window.partyCalls.push(['getOne', id]); const c = P.chars.find(x => x.id === id); if (!c) { const e = new Error('404'); e.status = 404; throw e; } return c; } }),
    async send(p) { net(); window.partyCalls.push(['send', p]); const id = decodeURIComponent(p.split('/').pop()); return { in: [], out: P.outs[id] || [], asks: [] }; } };
  window.SHEET = { trial: true, mine: who.mine, partyLog: false, character: { id: who.char, campaign: who.none ? '' : '777' }, pb, async pull() { throw new Error('test sheet: no sync'); },
    gifts: who.none ? null : { list: P.mine, people: {}, as: who.as || [], canGive: !!who.canGive,
      async load() { return P.mine; }, give() {}, take() {}, accept() {}, decline() {}, cancel() {} } };
};

withBrowser(async browser => {
  await serverUp;
  const phone = async (who, width = 390, scheme = 'dark') => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme }); await offlineExternal(ctx);
    await ctx.addInitScript(w => { if (!localStorage.getItem('party-test')) localStorage.setItem('party-test', JSON.stringify(Object.assign({ char: 'pipcharacter001' }, w))); }, who);
    await ctx.addInitScript(stub, PARTY);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000); await covPage(p);
    await p.goto(url(F)); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn') && typeof GIFTS !== 'undefined');
    await p.evaluate(() => giftsLoad()); await p.evaluate(() => showTab('gear')); await still(p); return p;
  };
  const seg = p => p.evaluate(() => !!document.querySelector('[data-panel="gear"] .gearside'));
  const party = async p => { await p.click('.gearside [data-id="party"]'); await p.waitForSelector('.partycard'); await still(p); };
  const cards = p => p.evaluate(() => [...document.querySelectorAll('.partycard')].map(c => ({ name: c.querySelector('h2').textContent,
    rows: [...c.querySelectorAll('.partyrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim()) })));
  const count = (cs, re) => cs.reduce((a, c) => a + c.rows.filter(r => re.test(r)).length, 0);
  const shots = async (p, name) => { for (const s of ['dark', 'light']) { await p.emulateMedia({ colorScheme: s }); await still(p); await p.screenshot({ path: path.join(OUT, 'party-inv-' + name + '-' + s + '.png'), fullPage: true }); } };

  // ── A member on their own sheet ──
  {
    const p = await phone({ mine: true, canGive: true });
    check('a campaign member\'s own sheet: Character / Party at the top of Gear, Character pressed', await seg(p) && await p.evaluate(() => document.querySelector('.gearside [data-id="char"]').getAttribute('aria-pressed') === 'true'));
    await party(p);
    const cs = await cards(p), calls = await p.evaluate(() => window.partyCalls);
    check('Party: one card per character, this sheet first, then by name', cs.map(c => c.name).join('|') === 'Pip Marrowby|Bree|Corwin Ashby-Featherstonehaugh of the Long Road', cs.map(c => c.name));
    check('a given Cloak shows once, on Bree\'s card, "From Pip Marrowby"', count(cs, /Cloak of Protection/) === 1 && cs[1].rows.some(r => /Cloak of Protection/.test(r) && /From Pip Marrowby/.test(r)), cs);
    check('…and Corwin\'s given Rope too (his gift rows from the server)', count(cs, /Rope, Hempen/) === 1 && cs[1].rows.some(r => /Rope, Hempen/.test(r)), cs);
    check('Corwin dropped 1 of 3 Daggers: ×2; his Potion D&D Beyond lists at 0 stays', cs[2].rows.some(r => /Dagger ×2/.test(r)) && cs[2].rows.some(r => /Potion of Healing ×0/.test(r)), cs[2]);
    check('Corwin\'s gifted added item with synced uses: 5 Silk Rope, 2 given, 2 used → 1 left; 5 Chalk, 2 given, 3 used → gone (#913)',
      cs[2].rows.some(r => /Silk Rope$/.test(r)) && !cs[2].rows.some(r => /Silk Rope ×/.test(r)) && !cs[2].rows.some(r => /Chalk/.test(r)), cs[2]);
    check('read-only: no buttons on the cards', await p.evaluate(() => !document.querySelector('.partycard button')));
    check('the reads ask for campaign 777 and verified characters only, then each member\'s sheet by itself and their gift rows', calls.filter(c => c[0] === 'characters' || c[0] === 'play').every(c => /campaign = "777"/.test(c[1]) && /verified = true/.test(c[1]))
      && calls.filter(c => c[0] === 'getOne').length === 3 && calls.filter(c => c[0] === 'send').length === 3, calls);
    check('focus stays on Party', await p.evaluate(() => document.activeElement && document.activeElement.dataset.id === 'party'));
    await shots(p, 'member-390');
    await p.click('.gearside [data-id="char"]'); await still(p);
    check('Character: the own gear is back', await p.evaluate(() => !document.querySelector('.partycard') && !!document.querySelector('#coinbox')));
    for (const w of [320, 1280]) { await p.setViewportSize({ width: w, height: 900 }); await party(p);
      check('…at ' + w + ' px nothing runs off the screen', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w); await shots(p, 'member-' + w); await p.click('.gearside [data-id="char"]'); }
    // offline
    await p.evaluate(() => { const w = JSON.parse(localStorage.getItem('party-test')); w.offline = true; localStorage.setItem('party-test', JSON.stringify(w)); });
    await p.click('.gearside [data-id="party"]'); await p.waitForFunction(() => /needs a connection/.test((document.querySelector('.partynote') || {}).textContent || ''));
    check('offline: Party says it needs a connection', !(await p.$('.partycard')));
    check('no page errors', !p.errs.length, p.errs);
    { await p.covDone(); await p.context().close(); }
  }
  // ── A member on a party member's sheet (read-only) ──
  {
    const p = await phone({ mine: false, as: [{ id: CORWIN, name: 'Corwin' }] });
    check('a member on a party member\'s sheet: the switch shows too', await seg(p));
    await party(p); const cs = await cards(p);
    check('…and Party lists the campaign\'s gear', cs.length === 3, cs.map(c => c.name));
    { await p.covDone(); await p.context().close(); }
  }
  // ── No switch for anyone else ──
  for (const [who, w] of [['an outsider, a spectator or a board tablet (no character of theirs in the campaign)', { mine: false, as: [] }], ['a signed-out visitor of a public sheet', { mine: false, none: true }]]) {
    const p = await phone(w);
    check('no Character / Party switch for ' + who, !(await seg(p)) && !(await p.$('.partycard')) && !(await p.evaluate(() => window.partyCalls.length)));
    { await p.covDone(); await p.context().close(); }
  }
});
