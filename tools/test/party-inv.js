// The Gear tab's Party side (#1241: the campaign's shared items on D&D Beyond; engine §11 partyRead / partyRow / partyPanel /
// partyLoad). The server's answers come from a stand-in for window.SHEET (web/sheet-boot.js); the real server's side (who
// gets the answer at all): tools/test/web/partystashtest.py and e2e-partyinv.js. Checks: a campaign member sees Character / Party on their
// own sheet and on a party member's; Party lists the shared items by name, read-only, with counts, coins, "Equipped by", the
// description in a fold and a container's things under it; one whose container is gone stands on its own; markup in names and
// texts stays text; empty, offline, a server's refusal and a busy D&D Beyond say so; pressing Party asks again; no switch for
// an outsider, a spectator, a board tablet or a signed-out visitor.
// Invented characters only. Run: node tools/test/party-inv.js (after node tools/build.js), or bash tools/verify.sh party-inv.
// Screenshots: $OUT/party-inv-*.png (320, 390 and 1280 px, dark and light).
const fs = require('fs'), path = require('path');
const { check, withBrowser, fixtureSheet, offlineExternal, serverUp, url, OUT, still, covPage } = require('./lib');
fs.mkdirSync(OUT, { recursive: true });
const CORWIN = 'corwincharact01', F = fixtureSheet('rogue-fighter', () => {}, 'party-inv');
const it = (id, name, o = {}, d = {}) => Object.assign({ id, quantity: 1, equipped: false, isAttuned: false, containerEntityId: 777 }, o, { definition: Object.assign({ id: id + 1, name, type: 'Potion', filterType: 'Potion', rarity: 'Common', description: '' }, d) });
const LONG = 'Benachrichtigungseinstellungen des ehrwürdigen Kapitäns von Saltreach';
const FULL = { coins: { cp: 0, sp: 7, ep: 0, gp: 120, pp: 0 }, by: { 40: 'Pip <i>Marrowby</i>' }, items: [
  it(10, 'Potion of Healing', { quantity: 8 }, { description: '<p>You regain <b>2d4 + 2</b> Hit Points.</p><p>Bitter.</p>' }),
  it(20, 'Bag of Holding', {}, { type: 'Wondrous item', filterType: 'Wondrous item', rarity: 'Uncommon', isContainer: true, description: '<p>Roomy.</p>' }),
  it(30, 'Tidebound Lantern', { containerEntityId: 20 }, { rarity: 'Rare' }), it(35, 'Lost Whistle', { containerEntityId: 999 }),
  it(40, 'Cloak of the Salt Road', { equipped: true }, { rarity: 'Rare' }), it(45, 'Old Boots', { equipped: true }),
  it(50, '<img src=x onerror=window.pwn=1>Axe', {}, { description: '<script>window.pwn=1</script>&lt;img src=x onerror=window.pwn=1&gt; sharp' }), it(60, LONG, { quantity: 9999 })] };

// The stand-in for window.SHEET: who (localStorage 'party-test': {mine, canGive, as, none}) and what the server answers (window.partyNext)
const stub = full => {
  const who = JSON.parse(localStorage.getItem('party-test') || 'null'); if (!who) return;
  window.partyCalls = []; window.partyNext = { r: full };
  const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
  const pb = { authStore: { record: null }, filter: f => f, collection: () => ({ async getFullList() { return []; }, async getOne() { return fail(404, '404'); } }),
    async send(p) { window.partyCalls.push(p); const n = window.partyNext; if (n.off) fail(0, 'Failed to fetch'); if (n.bad) fail(n.bad, n.msg); if (n.busy) { n.busy--; fail(429, 'Busy. Your turn in 1 s.'); } return n.r; } };
  window.SHEET = { trial: true, mine: who.mine, partyLog: false, character: { id: who.char, campaign: who.none ? '' : '777' }, pb, async pull() { throw new Error('test sheet: no sync'); },
    gifts: who.none ? null : { list: { in: [], out: [], asks: [] }, people: {}, as: who.as || [], canGive: !!who.canGive,
      async load() { return { in: [], out: [], asks: [] }; }, give() {}, take() {}, accept() {}, decline() {}, cancel() {} } };
};

withBrowser(async browser => {
  await serverUp;
  const phone = async (who, width = 390, scheme = 'dark') => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme }); await offlineExternal(ctx);
    await ctx.addInitScript(w => { if (!localStorage.getItem('party-test')) localStorage.setItem('party-test', JSON.stringify(Object.assign({ char: 'pipcharacter001' }, w))); }, who);
    await ctx.addInitScript(stub, FULL);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000); await covPage(p);
    await p.goto(url(F)); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn') && typeof GIFTS !== 'undefined');
    await p.evaluate(() => giftsLoad()); await p.evaluate(() => showTab('gear')); await still(p); return p;
  };
  const seg = p => p.evaluate(() => !!document.querySelector('[data-panel="gear"] .gearside'));
  const party = async (p, sel = '.partycard') => { await p.click('.gearside [data-id="party"]'); await p.waitForSelector(sel); await still(p); };
  const rows = p => p.evaluate(() => [...document.querySelectorAll('.partycard > .items > .partyrow')].map(r => ({ t: r.querySelector('.n').textContent.replace(/\s+/g, ' ').trim(), rar: r.querySelector('.pci').className,
    fold: (r.querySelector(':scope > .use > .foldbd') || {}).textContent || '', kids: [...r.querySelectorAll('.partyin .partyrow .n')].map(x => x.textContent.replace(/\s+/g, ' ').trim()) })));
  const shots = async (p, name) => { for (const s of ['dark', 'light']) { await p.emulateMedia({ colorScheme: s }); await still(p); await p.screenshot({ path: path.join(OUT, 'party-inv-' + name + '-' + s + '.png'), fullPage: true }); } };

  // ── A member on their own sheet ──
  {
    const p = await phone({ mine: true, canGive: true });
    check('a campaign member\'s own sheet: Character / Party at the top of Gear, Character pressed', await seg(p) && await p.evaluate(() => document.querySelector('.gearside [data-id="char"]').getAttribute('aria-pressed') === 'true'));
    await party(p); const r = await rows(p), find = re => r.find(x => re.test(x.t)) || { t: '', kids: [] };
    check('Party: one card, the shared items by name', await p.evaluate(() => document.querySelectorAll('.partycard').length) === 1 && r.length === 7 && r.map(x => x.t).join() === r.map(x => x.t).sort((a, b) => a.localeCompare(b)).join(), r.map(x => x.t));
    check('…with the count, the rarity colour and the description in the fold', /Healing ×8/.test(find(/Healing/).t) && /rar-uncommon/.test(find(/Bag of/).rar) && /2d4 \+ 2/.test(find(/Healing/).fold) && !/\*/.test(find(/Healing/).fold) && /Bitter/.test(find(/Healing/).fold), find(/Healing/));
    check('…the lantern under the Bag of Holding, once; one whose container is gone on its own', find(/Bag of/).kids.join() === 'Tidebound Lantern' && !r.some(x => /Lantern/.test(x.t)) && !!find(/Lost Whistle/).t, r);
    check('…who has one equipped, or only that someone has', /Equipped by Pip/.test(find(/Cloak/).t) && /Equipped$/.test(find(/Old Boots/).t), [find(/Cloak/).t, find(/Old Boots/).t]);
    check('…the shared coins', await p.evaluate(() => /120 gp/.test(document.querySelector('.partycoins').textContent.replace(/\s+/g, ' ')) && /7 sp/.test(document.querySelector('.partycoins').textContent.replace(/\s+/g, ' ')) && !/pp|cp/.test(document.querySelector('.partycoins').textContent)));
    check('markup in names and texts stays text', await p.evaluate(() => !window.pwn && !document.querySelector('.partycard img[src="x"], .partycard i, .partycard script')) && /Axe/.test(find(/Axe/).t), find(/Axe/));
    check('read-only: no buttons on the card', await p.evaluate(() => !document.querySelector('.partycard button')));
    check('one ask, for this character', await p.evaluate(() => window.partyCalls.join() === '/api/ddb/party/pipcharacter001'), await p.evaluate(() => window.partyCalls));
    check('focus stays on Party', await p.evaluate(() => document.activeElement && document.activeElement.dataset.id === 'party'));
    await shots(p, 'member-390');
    await p.click('.gearside [data-id="char"]'); await still(p);
    check('Character: the own gear is back, none of the party\'s in it', await p.evaluate(() => !document.querySelector('.partycard') && !!document.querySelector('#coinbox') && !/Salt Road/.test(document.querySelector('[data-panel="gear"]').textContent)));
    for (const w of [320, 1280]) { await p.setViewportSize({ width: w, height: 900 }); await party(p);
      check('…at ' + w + ' px nothing runs off the screen', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.partycard .pci')].every(x => x.getBoundingClientRect().right <= document.querySelector('.partycard').getBoundingClientRect().right)), w); await shots(p, 'member-' + w); await p.click('.gearside [data-id="char"]'); }
    const says = async (next, re, what) => { await p.evaluate(n => { window.partyNext = n; }, next); await p.click('.gearside [data-id="party"]'); await p.waitForFunction(x => new RegExp(x).test((document.querySelector('[data-panel="gear"]') || {}).textContent || ''), re, { timeout: 8000 }).catch(() => {});
      check(what, await p.evaluate(x => new RegExp(x).test(document.querySelector('[data-panel="gear"]').textContent), re)); };
    await says({ r: { items: [], coins: {}, by: {} } }, 'shares nothing yet.*Party Inventory', 'nothing shared: says so, and where to add items');
    await says({ off: true }, 'needs a connection', 'offline: Party says it needs a connection');
    await says({ bad: 400, msg: 'D&D Beyond didn\u2019t <b>answer</b>' }, 'didn\u2019t <b>answer', 'a refusal: the server\'s own sentence, as text');
    await says({ r: null }, 'shares nothing yet', 'an odd answer: nothing shared, no crash');
    await says({ busy: 1, r: FULL }, 'Tidebound Lantern', 'D&D Beyond busy: it waits its turn and then shows');
    { const n = { r: { items: FULL.items.filter(x => [20, 30].includes(x.id)).concat(it(70, 'Pouch', { containerEntityId: 20 }, { isContainer: true })), coins: {}, by: {} } };
      await says(n, 'Pouch', 'a pouch in the bag shows'); check('…once, on its own', await p.evaluate(() => [...document.querySelectorAll('.partycard .pci')].filter(x => x.textContent === 'Pouch').length === 1)); }
    check('no page errors', !p.errs.length, p.errs);
    { await p.covDone(); await p.context().close(); }
  }
  // ── A member on a party member's sheet (read-only) ──
  {
    const p = await phone({ mine: false, as: [{ id: CORWIN, name: 'Corwin' }] });
    check('a member on a party member\'s sheet: the switch shows too', await seg(p));
    await party(p); check('…and Party lists the shared items', (await rows(p)).length === 7);
    { await p.covDone(); await p.context().close(); }
  }
  // ── No switch for anyone else ──
  for (const [who, w] of [['an outsider, a spectator or a board tablet (no character of theirs in the campaign)', { mine: false, as: [] }], ['a signed-out visitor of a public sheet', { mine: false, none: true }]]) {
    const p = await phone(w);
    check('no Character / Party switch for ' + who, !(await seg(p)) && !(await p.$('.partycard')) && !(await p.evaluate(() => window.partyCalls.length)));
    { await p.covDone(); await p.context().close(); }
  }
});
