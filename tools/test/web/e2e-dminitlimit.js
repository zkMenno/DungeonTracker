// Roll initiative never leaves an enemy out without a word (#1108; web/dm-foes-fight.js rollInitiative, stuck). The server
// shares 15 rolls a minute per person at a table (table_utils allowShare); above that the die is rolled but no turn order
// gets it, and the enemy used to count as rolled. One DM, twelve invented enemies that each roll:
//   • 6 rolls first, the server's own limit: 9 rows, and the line under the button names the 3 left (phone and laptop);
//   • the next press rolls only those 3 (at a second table, the refusal played by the test: no minute to wait out);
//   • a removed enemy leaves the count; offline says so in the same place; a double tap rolls once; a lost answer gives
//     one row at the next press; two DM screens that roll together show one row per enemy;
//   • an initiative typed in Your dice over the limit says so too, on both DM screens (#1161); another roll doesn't.
// Run: node tools/test/web/e2e-dminitlimit.js [server URL], or through bash tools/verify.sh e2e-dminitlimit.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until, poll } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const errs = [], dm = async k => { const p = await watch.make(b, 'lim' + k + Date.now() + '@example.test', { width: 1280, height: 900 }); p.errs = errs; watch(p, errs); return p; };
  let d = await dm('a');   // (a new DM per part: the server takes 20 rolls in 10 s from one account)
  const NAMES = ['Ape', 'Bat', 'Cat', 'Dog', 'Elk', 'Fox', 'Goat', 'Hawk', 'Imp', 'Jackal', 'Kobold', 'Lion'];
  // a table with n enemies of the fight stored, open on page x's Combat tab with Roll each on and a fight started
  const table = async (name, n) => { const tid = (await call(d, '/api/tables', { name, dm: true })).j.table.id, ty = { id: 'limty1', name: 'Beast', ac: 12, hp: 9, ib: 1, atk: [], u: 1000 };
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { limty1: ty }, num: { limty1: n }, init: {}, lair: false, copies: NAMES.slice(0, n).map((name, i) => ({ id: 'limc' + String.fromCharCode(97 + i), t: 'limty1', name, max: 9, hp: 9, cond: [], lu: 0, sp: [] })) } });
    await show(d, tid, n); if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach'); await d.click('#dmfight'); return tid; };
  const show = async (x, tid, n) => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); await x.waitForFunction(n => document.querySelectorAll('.foerow').length === n, n); };
  const rows = x => x.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li .dmtnn')].map(n => n.textContent.trim()).sort());
  const has = (x, want) => until(x, w => [...document.querySelectorAll('#dmturns .dmturnl li .dmtnn')].map(n => n.textContent.trim()).sort().join() === w, want.slice().sort().join());
  const says = x => x.evaluate(() => (document.querySelector('.dmturnsays') || {}).textContent || ''), idle = x => until(x, () => { const n = document.querySelector('#foeinit'); return !n || !n.disabled; }, null, 30000);
  // the enemies of the stored fight without a turn row
  const unlinked = tid => d.evaluate(async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, f = (await (await fetch('/api/foes/fight?table=' + tid, { headers: { Authorization: tk } })).json()).fight;
    return f.copies.filter(c => !Object.values(f.init).some(l => l.includes(c.id))).map(c => c.name); }, tid);
  const saved = (x, tid) => until(x, t => !((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}').f || {})[t] || {}).dirty, tid);

  // ── the server's own limit: 6 rolls, then 12 enemies ──
  const T1 = await table('Busy minute', 12);
  for (let i = 0; i < 6; i++) await call(d, '/api/roll', { table: T1, dice: [{ n: 1, s: 6 }], mod: 0, kind: 'other', to: 'table', label: 'Damage' });
  await d.click('#foeinit'); await idle(d);
  ok('6 rolls first, then 12 enemies: 9 are in the turn order', await has(d, NAMES.slice(0, 9)), await rows(d));
  ok('…and the DM reads why, how many are left and what to do', /Too many rolls in one minute\. Enemies still to roll: 3\. Wait a minute, then press Roll initiative again\./.test(await says(d)), await says(d));
  ok('…Roll initiative is still there', await d.isEnabled('#foeinit')); await saved(d, T1);
  ok('…the stored fight has just those three without a row', (await unlinked(T1)).join() === 'Jackal,Kobold,Lion', await unlinked(T1));
  for (const [w, h, theme] of [[1280, 900, 'light'], [390, 844, 'dark'], [320, 700, 'light']]) { await d.setViewportSize({ width: w, height: h }); await d.evaluate(m => window.Skin.set('', m), theme); await d.evaluate(() => document.querySelector('#dmturns').scrollIntoView()); await d.evaluate(() => scrollBy(0, -80)); await watch.still(d);
    ok(w + ' px: nothing wider than the screen', await d.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)); await d.screenshot({ path: watch.shot('dminitlimit-' + w + '-' + theme + '.png') }); }
  await d.setViewportSize({ width: 1280, height: 900 });
  await d.click('[data-foe="limcl"]'); await d.click('[data-foeremove="limcl"]'); await d.click('[data-foeaskyes="limcl"]');
  ok('one of the three taken out: 2 still to roll', await until(d, () => /still to roll: 2\./.test(document.querySelector('.dmturnsays').textContent)), await says(d));

  for (const id of ['limcj', 'limck']) { await d.click('[data-foe="' + id + '"]'); await d.click('[data-foeremove="' + id + '"]'); await d.click('[data-foeaskyes="' + id + '"]'); }
  await d.waitForSelector('[data-foebadd]'); await d.locator('[data-foebadd]').first().click(); await d.waitForSelector('#foeinit');
  ok('all three gone, then a new enemy: no old warning', !/Too many/.test(await says(d)), await says(d));

  // ── the rest at the next press ──
  const sent = []; let refuse = 9; await d.ctx.close(); d = await dm('b');
  d.on('request', r => { if (/\/api\/roll$/.test(r.url())) sent.push((r.postDataJSON() || {}).label); });
  await table('The next minute', 12); sent.length = 0;
  await d.route('**/api/roll', async r => sent.length > refuse ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', vals: [[9]], d20: null, total: 10, at: Date.now(), shared: false, to: 'table' }) }) : r.continue());
  await d.click('#foeinit'); await idle(d); ok('refused after 9: it stops at the first refusal', sent.length === 10 && await has(d, NAMES.slice(0, 9)), [sent, await rows(d)]);
  refuse = 99; sent.length = 0; await d.dblclick('#foeinit').catch(() => {}); await until(d, () => !document.querySelector('#foeinit'), null, 30000);
  ok('the next press, tapped twice: just the three left, once each', sent.join() === 'Initiative Jackal,Initiative Kobold,Initiative Lion', sent);
  ok('…12 of 12, and the line is gone', await has(d, NAMES) && !/Too many/.test(await says(d)), [await rows(d), await says(d)]);
  await d.unroute('**/api/roll');

  // ── offline, and a lost answer ──
  await d.ctx.close(); d = await dm('c'); await table('Bad signal', 3); await d.ctx.setOffline(true); await d.click('#foeinit'); await idle(d);
  ok('offline: said under the button, not under the enemies', await until(d, () => !!document.querySelector('.dmturnsays .dmmsg.bad')) && !await d.$('#dmfight2 .dmmsg.bad') && /offline|connection/i.test(await says(d)), await says(d));
  await d.ctx.setOffline(false); let lost = true;
  await d.route('**/api/roll', async r => { if (!lost) return r.continue(); lost = false; await r.fetch(); await r.abort('connectionreset'); });
  await d.click('#foeinit'); await idle(d); ok('a lost answer: the first enemy has no row yet', (await rows(d)).length === 0 && await d.isEnabled('#foeinit'), await rows(d));
  await d.click('#foeinit'); await until(d, () => !document.querySelector('#foeinit'), null, 30000); ok('…the next press: one row for each', await has(d, NAMES.slice(0, 3)), await rows(d));
  await d.unroute('**/api/roll');

  // ── New fight pressed while a die from before it still rolls (#1127) ──
  const T3 = await table('Hasty', 1); await d.click('#dmend'); let free, at; const held = new Promise(r => { free = r; }), hit = new Promise(r => { at = r; });
  await d.route('**/api/roll', async r => { const a = await r.fetch(); at(); await held; await r.fulfill({ response: a }); });
  await d.click('#foeinit'); await hit; await d.click('#dmfight'); free(); await idle(d); await d.unroute('**/api/roll');
  ok('New fight while a die still rolls: that enemy rolls again', !!await d.$('#foeinit') && await has(d, []), await rows(d));
  await d.click('#foeinit'); ok('…and then has its row', await has(d, ['Ape']) && await until(d, () => !document.querySelector('#foeinit')), await rows(d));
  await saved(d, T3); ok('…linked in the stored fight', !(await unlinked(T3)).length);

  // ── two DM screens at once ──
  const T4 = await table('Two screens', 4), n = await (await b.newContext({ viewport: { width: 1024, height: 768 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } })).newPage();
  n.setDefaultTimeout(30000); n.errs = []; watch(n, n.errs); await show(n, T4, 4); await n.waitForSelector('#foeinit'); await until(n, () => !!document.querySelector('#dmend')); await dmTab.sw(n, '#foeeach').catch(() => {});
  if (await n.getAttribute('#foeeach', 'aria-checked') !== 'true') await n.click('#foeeach');
  await Promise.all([d.click('#foeinit'), n.click('#foeinit').catch(() => {})]);
  for (const x of [d, n]) await until(x, () => !document.querySelector('#foeinit'), null, 30000);
  ok('two DM screens roll together: one row per enemy on both', await has(d, NAMES.slice(0, 4)) && await has(n, NAMES.slice(0, 4)), [await rows(d), await rows(n)]);
  await saved(d, T4); await saved(n, T4); ok('…and all are linked in the stored fight', await poll(d, async tid => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token, f = (await (await fetch('/api/foes/fight?table=' + tid, { headers: { Authorization: tk } })).json()).fight; return f.copies.every(c => Object.values(f.init).some(l => l.includes(c.id))); }, T4), await unlinked(T4));

  // ── Your dice over the limit, on both screens (#1161) ──
  await d.ctx.close(); d = await dm('e'); const T5 = await table('Called out', 1);
  const n2 = await (await b.newContext({ viewport: { width: 320, height: 700 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } })).newPage();
  n2.setDefaultTimeout(30000); n2.errs = []; watch(n2, n2.errs); await show(n2, T5, 1);
  const tray = async (x, label) => { await x.click('#dmclear').catch(() => {}); await x.click('[data-die="20"]'); await x.fill('#dmlabel', label); const got = x.waitForResponse(r => /\/api\/roll$/.test(r.url())); await x.click('#dmroll'); await got; await x.waitForSelector('#dmroll:not([disabled])'); return (await x.$$eval('#dmtray .dmmsg.bad', l => l.map(n => n.textContent).join(' '))); };
  for (const x of [d, n2]) await dmTab(x, 'rolls');
  ok('an initiative with room left: no line', await tray(d, 'Initiative Boss') === '');
  for (let i = 0; i < 14; i++) await call(d, '/api/roll', { table: T5, dice: [{ n: 1, s: 6 }], mod: 0, kind: 'other', to: 'table', label: 'Damage' });
  for (const [x, w] of [[d, 'laptop'], [n2, 'phone']]) ok('over the limit, Your dice on the ' + w + ': an initiative says it isn\'t in the turn order', /Too many rolls in one minute\. This one isn’t in the turn order\. Wait a minute, then roll again\./.test(await tray(x, 'Initiative Ogre')));
  await n2.evaluate(() => document.querySelector('.dmrollbar').scrollIntoView({ block: 'center' })); await watch.still(n2); ok('320 px: nothing wider than the screen', await n2.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)); await n2.screenshot({ path: watch.shot('dminitlimit-dice-320.png') });
  await n2.evaluate(() => window.Skin.set('', 'dark')); await watch.still(n2); await n2.screenshot({ path: watch.shot('dminitlimit-dice-320-dark.png') }); await d.evaluate(() => document.querySelector('.dmrollbar').scrollIntoView({ block: 'center' })); await watch.still(d); await d.screenshot({ path: watch.shot('dminitlimit-dice-1280.png') });
  ok('…another roll doesn\'t, and the old line is gone', await tray(d, 'Goblin damage') === '');
  await dmTab(d, 'combat'); ok('…and the turn order has only the one that counted', await has(d, ['Boss']), await rows(d));

  ok('no errors on the pages', !errs.length && !n.errs.length && !n2.errs.length, [errs, n.errs, n2.errs]);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
