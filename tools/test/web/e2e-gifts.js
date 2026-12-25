// Giving and taking items end to end (#801; spec: project doc claude/give-items-spec.md, "Sheet" and the e2e-gifts
// acceptance check): two players in Saltreach Crossing (the invented D&D Beyond fixtures Corwin Tidewell and Pip
// Mossbottom), both verified by the test superuser, on the real server (server/pb_hooks/gifts.pb.js) and their own
// sheets (engine §11 gifts, web/sheet-boot.js giftsApi).
//   • Give and accept on two sheets: Corwin's Edit → Give… a Dagger to Pip; it leaves his list and waits under Lost or
//     left behind; Pip sees the gift on opening Gear, accepts, and has the Dagger "From Corwin Tidewell".
//   • A take request asked, given and refused: Pip on Corwin's sheet → Edit → Ask for it… (a Shortbow); Corwin's card,
//     Give; Pip's sheet adds it. A second ask, refused: gone on both.
//   • The DM's view: the campaign table's DM opens Corwin's sheet: "Given to Pip" without buttons.
//   • Offline: Give and Ask say they need a connection. D&D Beyond down: the gifts stay. Add item, then give.
//   • #1135: an offer from 26 days ago arrives when accepted; a removed gift stays away, also from a second phone with
//     an old copy that hears of the gift before it has read the stored tracker.
// Uses its own accounts (gift-*-<run>), so other tests on the same server don't meet it.
// Run: node tools/test/web/e2e-gifts.js [server URL], or bash tools/verify.sh e2e-gifts. Needs DDB_FIXTURES (devserver).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, until } = watch, R = String(Date.now()).slice(-6);
const api = async (path, opt = {}) => { const r = await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } }); return r.json().catch(() => ({})); };
const DAGGER = '1081762489', BOW = '1081762491', SWORD = '1081762490';
(async () => {
  const su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const player = async (name, link) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs); await watch.signUp(p, B, 'gift-' + name + '-' + R + '@example.test');
    if (link) { await watch.addChar(p, link); await p.evaluate(() => window.SHEET.saved); }
    p.uid = await p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id); return p;
  };
  // open a sheet's Gear tab (a reload: the server's rows load with the page)
  const gear = async (p, path) => { if (path) await p.goto(B + path); else await p.reload(); await p.waitForSelector('#vitals');
    await p.evaluate(() => showTab('gear')); await p.evaluate(() => giftsLoad()); await watch.still(p); };
  const menu = async (p, sel) => { await p.evaluate(s => { const m = document.querySelector(s).closest('.gmenu'); if (m.hidden) document.querySelector('[aria-controls="' + m.id + '"]').click(); }, sel); await p.click(sel); };
  // pick: the receiver's character id (#859: by name it took the first "Pip Mossbottom", often another test's on the same
  // server, so the gift went to someone else and never showed on this Pip's sheet)
  const box = async (p, pick) => { await p.waitForSelector('.giftbox'); if (pick) await p.click('.giftbox .atopt:has(input[name="gto"][value="' + pick + '"])'); await p.click('.giftbox [data-m="1"]'); };
  const has = (p, name) => p.evaluate(n => DATA.inventory.filter(i => i.name === n).reduce((a, i) => a + i.qty, 0), name);
  const toast = p => p.waitForSelector('.toast.geartoast').then(t => t.textContent());

  const c = await player('corwin', 'https://www.dndbeyond.com/characters/900000001');
  const pp = await player('pip', 'https://www.dndbeyond.com/characters/900000002');
  for (const p of [c, pp]) await api('/api/collections/characters/records/' + await p.evaluate(() => window.SHEET.character.id), { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ verified: true, visibility: 'party' }) });
  const cPath = await c.evaluate(() => location.pathname), pPath = await pp.evaluate(() => location.pathname), pId = await pp.evaluate(() => window.SHEET.character.id);
  await gear(c); await gear(pp);
  const d0 = await has(c, 'Dagger');
  ok('(set-up: both verified in Saltreach Crossing; Give… on Corwin\'s Dagger)', await c.evaluate(id => !!document.querySelector('.gmenu [data-g="give"][data-id="' + id + '"]'), DAGGER));

  // the first visit to a party member's sheet, with no gifts yet: Ask for it… came only after a reload (#1160)
  await gear(pp, cPath);
  ok('Pip opens Corwin\'s sheet for the first time: Ask for it… and Party are there without a reload', await until(pp, () => !!document.querySelector('.gmenu [data-g="ask"]') && !!document.querySelector('.gearside')));
  await gear(pp, pPath);

  // ── Give and accept ──
  await menu(c, '.gmenu [data-g="give"][data-id="' + DAGGER + '"]'); await box(c, pId);
  ok('Corwin gives Pip a Dagger: "Offered…"', /Offered Dagger to Pip Mossbottom/.test(await toast(c)));
  ok('…one Dagger fewer on his sheet', await until(c, n => DATA.inventory.filter(i => i.name === 'Dagger').reduce((a, i) => a + i.qty, 0) === n, d0 - 1));
  await c.evaluate(() => { document.querySelector('.lostcard').open = true; });
  ok('…waiting under Lost or left behind, with Take back', /Offered to Pip Mossbottom/.test(await c.textContent('.lostcard')) && !!(await c.$('.lostcard [data-g="cancel"]')));
  // Pip: already on Gear; another tab, then Gear again: the gift is there
  await pp.evaluate(() => showTab('stats')); await pp.evaluate(() => showTab('gear'));
  ok('Pip sees the new gift on opening Gear', await until(pp, () => /Corwin Tidewell offers you Dagger/.test((document.querySelector('.giftcard') || {}).textContent || '')));
  await pp.screenshot({ path: watch.shot('e2e-gifts-card-390.png') });
  const pd0 = await has(pp, 'Dagger');
  await pp.click('.giftcard [data-g="accept"]');
  ok('Pip accepts: the Dagger is his, "From Corwin Tidewell"', await until(pp, n => DATA.inventory.filter(i => i.name === 'Dagger').reduce((a, i) => a + i.qty, 0) === n + 1 && [...document.querySelectorAll('.chip.gfrom')].some(x => x.textContent === 'From Corwin Tidewell'), pd0));
  await gear(c); await c.evaluate(() => { document.querySelector('.lostcard').open = true; });
  ok('Corwin: "Given to Pip Mossbottom", no Take back once accepted', /Given to Pip Mossbottom/.test(await c.textContent('.lostcard')) && !(await c.$('.lostcard [data-g="cancel"]')));
  ok('Pip\'s Dagger is in his play record on the server (add-g…)', await until(pp, () => window.SHEET && Object.keys(S.addm).some(k => /^add-g/.test(k))));

  // ── A take request: asked, given; then one refused ──
  await gear(pp, cPath);
  ok('Pip on Corwin\'s sheet: Edit → Ask for it… on the Shortbow', !!(await pp.$('.gmenu [data-g="ask"][data-id="' + BOW + '"]')));
  await menu(pp, '.gmenu [data-g="ask"][data-id="' + BOW + '"]'); await box(pp);
  ok('…"Asked Corwin Tidewell for Shortbow"', /Asked Corwin Tidewell for Shortbow/.test(await toast(pp)));
  await gear(c);
  ok('Corwin\'s card: "Pip Mossbottom asks for your Shortbow" with Refuse and Give', /Pip Mossbottom asks for your Shortbow/.test(await c.textContent('.giftcard')) && !!(await c.$('.giftcard [data-g="decline"]')));
  await c.screenshot({ path: watch.shot('e2e-gifts-ask-390.png') });
  const bows = await has(c, 'Shortbow');
  await c.click('.giftcard [data-g="accept"]');
  ok('Corwin gives it: one Shortbow fewer', await until(c, n => DATA.inventory.filter(i => i.name === 'Shortbow').reduce((a, i) => a + i.qty, 0) === n - 1, bows));
  await gear(pp, pPath);
  ok('…and Pip\'s own sheet adds it', await until(pp, () => DATA.inventory.some(i => i.name === 'Shortbow' && i.from === 'Corwin Tidewell')));
  await gear(pp, cPath); await menu(pp, '.gmenu [data-g="ask"][data-id="' + SWORD + '"]'); await box(pp); await toast(pp);
  await gear(c); await c.click('.giftcard [data-g="decline"]');
  ok('a second ask (the Shortsword), refused: gone from Corwin\'s card', await until(c, () => !document.querySelector('.giftcard')));
  await gear(pp, pPath);
  ok('…and from Pip\'s, without a Shortsword', !(await pp.$('.giftcard')) && !(await has(pp, 'Shortsword')));

  // ── The DM's view ──
  const dm = await player('dm');
  const camp = await c.evaluate(() => window.SHEET.character.campaign);
  const T = ((await api('/api/collections/tables/records?filter=' + encodeURIComponent("kind='campaign' && campaign='" + camp + "'"), { headers: { Authorization: su } })).items || [])[0];
  if (T) await api('/api/collections/tables/records/' + T.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ dm: dm.uid }) });
  await gear(dm, cPath);
  await dm.evaluate(() => { const l = document.querySelector('.lostcard'); if (l) l.open = true; });
  ok('the DM on Corwin\'s sheet: "Given to Pip Mossbottom", no buttons', !!T && /Given to Pip Mossbottom/.test(await dm.textContent('.lostcard').catch(() => '')) && !(await dm.$('[data-act="gift"]')));
  await dm.screenshot({ path: watch.shot('e2e-gifts-dm-390.png') });

  // ── Offline ──
  await c.context().setOffline(true);
  await menu(c, '.gmenu [data-g="give"][data-id="' + SWORD + '"]');
  ok('offline: Give says it needs a connection', /need a connection/.test(await toast(c)) && !(await c.$('.giftbox')));
  await c.context().setOffline(false);
  await gear(pp, cPath); await pp.context().setOffline(true);
  await menu(pp, '.gmenu [data-g="ask"][data-id="' + SWORD + '"]');
  ok('offline: Ask says it needs a connection', /need a connection/.test(await toast(pp)) && !(await pp.$('.giftbox')));
  await pp.context().setOffline(false);

  // ── D&D Beyond down: the gifts stay ──
  await pp.route('**/api/ddb/**', r => r.fulfill({ status: 503, body: '{}' }));
  await gear(pp, pPath);
  ok('D&D Beyond down: Pip still has the Dagger and the Shortbow', await has(pp, 'Shortbow') === 1 && await has(pp, 'Dagger') === pd0 + 1);
  await pp.unroute('**/api/ddb/**');

  // ── Add item, then give ──
  await c.evaluate(() => { const r = stowItem({ n: 'Lantern, Hooded', k: 'gear', w: 2 }, null, 1, false); save(); addedChanged(); return r; });
  const lid = await c.evaluate(() => (DATA.inventory.find(i => i.added && i.name === 'Lantern, Hooded') || {}).id);
  // (the tracker must reach the server first: the route finds an added item in the play record)
  ok('(Corwin\'s added lantern reached his play record)', await watch.poll(c, async id => { const r = await window.SHEET.pb.collection('play').getFirstListItem('character = "' + window.SHEET.character.id + '"'); return !!(r.state.addm || {})[id]; }, lid));
  await menu(c, '.gmenu [data-g="give"][data-id="' + lid + '"]'); await box(c, pId); await toast(c);
  ok('Add item, then give: the lantern leaves Corwin\'s list', await until(c, () => !DATA.inventory.some(i => i.name === 'Lantern, Hooded')));
  await gear(pp, pPath); await pp.click('.giftcard [data-g="accept"]');
  ok('…and Pip accepts it', await until(pp, () => DATA.inventory.some(i => i.name === 'Lantern, Hooded' && i.from === 'Corwin Tidewell')));

  // ── An offer from 26 days ago, a removed gift, and a second phone with an old copy (#1135) ──
  // (the rows' age can't be set from here: the phone reads the server's answer with an older created)
  const SHORT = 'Shortsword', old = async p => p.route('**/api/gifts/char/**', async r => { const a = await r.fetch(), j = await a.json();
    ['in', 'out', 'asks'].forEach(k => (j[k] || []).forEach(x => { if (x.src === SWORD) x.created = new Date(Date.now() - 26 * 864e5).toISOString().replace('T', ' '); })); return r.fulfill({ response: a, json: j }); });
  const phone2 = async state => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', storageState: state }); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
  const drop = async (p, name) => { await p.evaluate(n => { addSet({ [DATA.inventory.find(i => i.added && i.name === n && i.from).id]: null }); save(); addedChanged(); }, name); await p.evaluate(() => pushPlay()); };
  const givenOf = name => pp.evaluate(n => (DATA.inventory.find(i => i.added && i.name === n && i.from) || {}).id, name);
  await gear(c); await menu(c, '.gmenu [data-g="give"][data-id="' + SWORD + '"]'); await box(c, pId); await toast(c);
  await old(pp); await gear(pp, pPath);
  const before = await pp.context().storageState();
  await pp.click('.giftcard [data-g="accept"]'); await toast(pp);
  ok('an offer from 26 days ago, accepted: the Shortsword is on Pip\'s sheet', await until(pp, n => DATA.inventory.some(i => i.name === n && i.from === 'Corwin Tidewell'), SHORT));
  const sid = await givenOf(SHORT); await gear(pp);
  ok('…also after a reload', !!sid && await has(pp, SHORT) === 1);
  if (sid) await drop(pp, SHORT); await gear(pp);
  ok('…removed with ×, it stays away after a reload', !(await has(pp, SHORT)));
  const p2 = await phone2(before); await old(p2); await gear(p2, pPath);
  ok('…and on a second phone that last saw it as an offer', !(await has(p2, SHORT)) && !(await p2.$('.giftcard')));
  // a gift of today, removed on this phone; the second phone hears of the gift before it has read the stored tracker
  const lan = await givenOf('Lantern, Hooded'); await drop(pp, 'Lantern, Hooded');
  await p2.close();
  const p3 = await phone2(before); await p3.addInitScript(id => { Object.keys(localStorage).forEach(k => { const v = localStorage.getItem(k); if (/-play-/.test(k) && v.includes(id)) { const s = JSON.parse(v); if (s.addm) delete s.addm[id]; if (s.added) s.added = s.added.filter(a => a.inv.id !== id); if (s.at) delete s.at['addm.' + id]; localStorage.setItem(k, JSON.stringify(s)); } }); }, lan);
  let free; const held = new Promise(r => { free = r; });
  await p3.route('**/api/collections/play/records**', async r => { if (r.request().method() === 'GET') await held; return r.continue(); });
  await p3.goto(B + pPath); await p3.waitForSelector('#vitals'); await p3.evaluate(() => showTab('gear'));
  const heard = await until(p3, id => typeof GIFTS !== 'undefined' && GIFTS.in.some(r => 'add-g' + r.id === id), lan);
  free(); await p3.evaluate(() => giftsBusy); await p3.evaluate(() => { save(); return pushPlay(); });
  const e3 = await p3.evaluate(id => S.addm[id], lan);
  ok('a gift removed on one phone doesn\'t come back from a second one with an old copy', heard && !!e3 && !!e3.gone && !(await has(p3, 'Lantern, Hooded')), [heard, e3]);
  await gear(pp); ok('…nor on the first phone', !(await has(pp, 'Lantern, Hooded')));

  const bad = [c.errs, pp.errs, dm.errs, p3.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length);
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
