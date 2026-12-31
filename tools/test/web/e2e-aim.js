// Map mode's dice on the sheet (#248; src/engine/08-roll-flow.js aim…, 23-shared-rolls.js ownSend / srTags, web/dm.js
// row; server: table.pb.js). In a real browser against a local server, at a code table with a DM and a fight:
//   • the attack card offers "🎯 Aim at" with the fight's enemies by name; aiming answers HIT or MISS, no numbers
//   • after a hit, the damage card's total lands on the enemy in the DM's fight, and says so
//   • another player's Rolls feed and the DM screen's feed show the target with HIT or MISS; a roll typed from real dice shows 🎲 real dice there
// Screenshots: aim-hit-390.png, aim-damage-390.png, aim-feed-390.png, aim-dmfeed-1280.png in the shots folder.
// Run: node tools/test/web/e2e-aim.js [server URL], or bash tools/verify.sh e2e-aim (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const t = Date.now(), J = { 'content-type': 'application/json' };
  const api = async (path, body, tok, method) => { const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, J, tok ? { Authorization: tok } : {}), body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  // the DM: an account made by the superuser (R11), a code table they run, and a fight with one goblin boss (AC 1: any
  // roll but a natural 1 hits, so the test doesn't hang on luck)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const dmMail = 'aimdm' + t + '@example.test';
  const dctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' }), d = await dctx.newPage(); d.setDefaultTimeout(30000);
  d.errs = []; watch(d, d.errs); await watch.signUp(d, B, dmMail);
  const dm = (await api('/api/collections/users/auth-with-password', { identity: dmMail, password: watch.PW })).token;
  const tb = await api('/api/tables', { name: 'Aim test', dm: true }, dm), T = tb.table.id;
  const gob = { id: 'gob1', name: 'Goblin', ac: 1, hp: 30, ib: 2, atk: [], u: 1000 };
  await api('/api/foes/fight', { table: T, fight: { types: { gob1: gob }, copies: [{ id: 'cp01', t: 'gob1', name: 'Goblin boss', max: 30, hp: 30 }], num: {}, init: {} } }, dm);
  const player = async (email, link) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    await p.evaluate(code => window.SHEET.tableDo('join', { code }), tb.code);
    await p.evaluate(id => srBoot(id), T); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); });
    return p;
  };
  const a = await player('aimpip' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002');
  const h = await player('aimcor' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001');
  ok('both players sit at the DM\'s code table', await a.evaluate(T => SR.table && SR.table.id === T, T) && await h.evaluate(T => SR.table && SR.table.id === T, T));

  // Pip attacks with their first weapon: the card offers the goblin boss by name
  await a.evaluate(() => document.querySelector('[data-hit]').click());
  await a.waitForSelector('#dock .aimrow [data-act="aim"]', { timeout: 15000 }).catch(() => {});
  const row = await a.evaluate(() => { const r = document.querySelector('#dock .aimrow'); return r ? r.innerText : ''; });
  ok('the attack card offers "Aim at" with the goblin boss, no numbers', /Aim at/.test(row) && /Goblin boss/.test(row) && !/\d/.test(row.replace('🎯', '')), row);
  await a.evaluate(() => document.querySelector('#dock [data-act="aim"]').click());
  await a.waitForSelector('#dock .aimres', { timeout: 10000 }).catch(() => {});
  const res = await a.evaluate(() => ({ txt: (document.querySelector('#dock .aimres') || {}).innerText || '', pick: cur && cur.t && cur.t.pick }));
  const hit = res.pick !== 1;
  ok('aiming answers HIT (or MISS on a natural 1) against the goblin boss', new RegExp('Goblin boss: ' + (hit ? 'HIT' : 'MISS')).test(res.txt), res);
  await a.screenshot({ path: watch.shot('aim-hit-390.png') });
  if (hit) {
    await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
    await a.waitForSelector('#dock .aimres.hit', { timeout: 15000 }).catch(() => {});
    const land = await a.evaluate(() => ({ txt: (document.querySelector('#dock .dmgl, #dock .aimres.hit') && [...document.querySelectorAll('#dock .aimres.hit')].map(x => x.innerText).join(' ')) || '', dmg: cur && cur.dmg ? curDmg() : -1 }));
    ok('the damage card says the damage landed on the goblin boss', new RegExp(land.dmg + ' damage lands on Goblin boss').test(land.txt), land);
    const f = await api('/api/foes/fight?table=' + T, null, dm), boss = f.fight.copies.find(c => c.id === 'cp01');
    ok('…and the DM\'s fight shows it: the goblin boss lost exactly that much', boss.hp === Math.max(0, 30 - land.dmg), { hp: boss.hp, dmg: land.dmg });
    await a.screenshot({ path: watch.shot('aim-damage-390.png') });
  }
  await a.evaluate(() => closeRoll());

  // Damage first, then the aim (#1216): the damage card still offers the enemies, and the damage lands once
  { const hp = async () => (await api('/api/foes/fight?table=' + T, null, dm)).fight.copies.find(c => c.id === 'cp01').hp;
    await api('/api/foes/fight', { table: T, fight: { types: { gob1: gob }, copies: [{ id: 'cp01', t: 'gob1', name: 'Goblin boss', max: 300, hp: 300 }], num: {}, init: {} } }, dm);
    let pick = 1; for (let i = 0; i < 4 && pick === 1; i++) {   // (a natural 1 misses: roll again)
      await a.evaluate(() => { closeRoll(); document.querySelector('[data-hit]').click(); });
      await a.waitForSelector('#dock [data-act="rolldmg"]'); pick = await a.evaluate(() => cur.t.pick); }
    const was = await hp();
    await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
    await a.waitForSelector('#dock .dmgl .aimrow [data-act="aim"]', { timeout: 15000 }).catch(() => {});
    ok('damage rolled before aiming: the damage card offers "Aim at", and nothing has landed', await a.evaluate(() => !!document.querySelector('#dock .dmgl [data-act="aim"]')) && was === 300 && await hp() === was, { was });
    await a.screenshot({ path: watch.shot('aim-after-damage-390.png') });
    // (a rider rolled before the aim counts too, here still on its way when the enemy is tapped: Sneak Attack, a smite)
    await a.evaluate(() => { applyRider({ key: 'rid1', label: 'Test rider', dice: '2d6' }, false, 'dmg'); aimAt('cp01'); aimAt('cp01'); });   // (two taps count once)
    await a.waitForSelector('#dock .dmgl .aimres.hit', { timeout: 10000 }).catch(() => {}); await a.waitForTimeout(1500);
    const l = await a.evaluate(() => ({ txt: (document.querySelector('#dock .dmgl .aimres') || {}).innerText || '', dmg: curDmg() }));
    ok('…aimed now, it lands on the goblin boss, exactly once', l.txt.includes(l.dmg + ' damage lands on Goblin boss') && await hp() === was - l.dmg, { l, was, now: await hp() });
    await a.evaluate(() => { rollView('hit'); rollView('dmg'); }); await a.waitForTimeout(1200);
    ok('…also after a look back at the hit roll', await hp() === was - l.dmg, await hp());
    await a.evaluate(() => applyRider({ key: 'rid2', label: 'Second rider', dice: '1d8' }, false, 'dmg')); await a.waitForTimeout(3000);
    const l2 = await a.evaluate(() => ({ dmg: curDmg(), err: cur.aim.lerr || '' }));
    ok('…and a rider rolled after the aim adds only itself', l2.dmg > l.dmg && !l2.err && await hp() === was - l2.dmg, { l, l2, now: await hp() });
    await a.screenshot({ path: watch.shot('aim-after-damage-landed-390.png') });
    // Extra Attack on a slow phone: the next attack starts before the aim is answered; the damage still lands
    pick = 1; for (let i = 0; i < 4 && pick === 1; i++) {
      await a.evaluate(() => { closeRoll(); document.querySelector('[data-hit]').click(); });
      await a.waitForSelector('#dock [data-act="rolldmg"]'); pick = await a.evaluate(() => cur.t.pick); }
    await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
    await a.waitForSelector('#dock .dmgl [data-act="aim"]', { timeout: 15000 }).catch(() => {});
    const h0 = await hp(); await a.route('**/api/roll/*/target', async r => { await new Promise(z => setTimeout(z, 600)); await r.continue(); });
    const d1 = await a.evaluate(() => { const n = curDmg(); aimAt('cp01'); document.querySelector('[data-hit]').click(); return n; });
    await a.waitForTimeout(3000); await a.unroute('**/api/roll/*/target');
    ok('…the next attack started before the aim was answered: the damage lands, once', await hp() === h0 - d1, { h0, d1, now: await hp() });
    // a rider on a slow line around the landing: it adds what the table rolled, and never costs the rest
    const hitCard = async () => { let k = 1; for (let i = 0; i < 4 && k === 1; i++) { await a.evaluate(() => { closeRoll(); document.querySelector('[data-hit]').click(); });
      await a.waitForSelector('#dock [data-act="rolldmg"]'); k = await a.evaluate(() => cur.t.pick); }
      await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click()); await a.waitForSelector('#dock .dmgl [data-act="aim"]', { timeout: 15000 }).catch(() => {}); };
    const slow = (what, ms) => a.route(what, async r => { await new Promise(z => setTimeout(z, ms)); await r.continue(); });
    // (the table takes 15 shared rolls a minute from one player, allowShare: a new minute for these, and for the last two)
    const minute = () => a.waitForTimeout(61000); await minute();
    for (const [name, path, next] of [['the aim, then a rider', '**/api/roll', 0], ['the aim, a rider, the next attack', '**/api/roll', 1], ['a slow landing, a rider, the next attack', '**/api/roll/*/land', 1]]) {
      await hitCard(); const h1 = await hp(); await slow(path, 700);
      await a.evaluate(() => { window.card = cur; aimAt('cp01'); }); await a.waitForTimeout(300);
      await a.evaluate(n => { applyRider({ key: 'rid3', label: 'Slow rider', dice: '1d4' }, false, 'dmg'); if (n) document.querySelector('[data-hit]').click(); }, next);
      await a.waitForTimeout(4500); await a.unroute(path);
      const s1 = await a.evaluate(() => { const d = card.dmg; return sum(d.wd) + d.flat + riderSum(d.rid); }), h2 = await hp(); ok('…' + name + ': all of it lands, once', h2 === h1 - s1, { h1, s1, h2 }); }
    // a rider that never reached the table: the rest still lands, and the card says how much
    await minute();
    await hitCard(); { const h1 = await hp(), base = await a.evaluate(() => curDmg()); await a.route('**/api/roll', r => r.abort());
      await a.evaluate(() => applyRider({ key: 'rid4', label: 'Lost rider', dice: '1d4' }, false, 'dmg')); await a.waitForTimeout(1500); await a.unroute('**/api/roll');
      await a.evaluate(() => aimAt('cp01')); await a.waitForTimeout(2500); const h2 = await hp();
      ok('…a rider the table never got: the rest lands, and the card says that number', h2 === h1 - base && await a.evaluate(n => document.querySelector('#dock .dmgl').innerText.includes(n + ' damage lands'), base), { h1, base, h2 }); }
    // a miss, aimed after the damage: the damage card says MISS and nothing lands (AC 99, and not a natural 20)
    await api('/api/foes/fight', { table: T, fight: { types: { gob1: Object.assign({}, gob, { ac: 99, u: 2000 }) }, copies: [{ id: 'cp01', t: 'gob1', name: 'Goblin boss', max: 300, hp: 300 }], num: {}, init: {} } }, dm);
    pick = 20; for (let i = 0; i < 4 && pick === 20; i++) {
      await a.evaluate(() => { closeRoll(); document.querySelector('[data-hit]').click(); });
      await a.waitForSelector('#dock [data-act="rolldmg"]'); pick = await a.evaluate(() => cur.t.pick); }
    await a.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click());
    await a.waitForSelector('#dock .dmgl [data-act="aim"]', { timeout: 15000 }).catch(() => {});
    await a.evaluate(() => { const x = document.querySelector('#dock [data-act="aim"]'); if (x) x.click(); });
    await a.waitForSelector('#dock .dmgl .aimres.miss', { timeout: 10000 }).catch(() => {});
    const m = await a.evaluate(() => (document.querySelector('#dock .dmgl') || {}).innerText || '');
    ok('…a miss says MISS on the damage card, without the AC, and nothing lands', /Goblin boss: MISS/.test(m) && !/99/.test(m) && await hp() === 300, { m, now: await hp() });
    await a.evaluate(() => closeRoll()); }

  // Pip rolls a check from real dice: typed 17 goes to the table
  await a.evaluate(() => { ui.rolling = 'own'; rollCheckMode('Athletics', 2, 'norm'); });
  await a.waitForSelector('.ownask input'); await a.fill('.ownask input', '17'); await a.click('.ownask [data-own="ok"]');
  await a.waitForFunction(() => checkRoll && checkRoll.srv && checkRoll.srv.shared, null, { timeout: 8000 }).catch(() => {});
  ok('a typed 17 reaches the table and the card says so', /Your own dice, shared with Aim test/.test(await a.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '')));
  await a.evaluate(() => closeRoll());

  // Corwin's Rolls feed: the attack with its target and HIT/MISS, the typed roll with 🎲 real dice
  await h.waitForFunction(() => SR.feed.some(e => e.o) && SR.feed.some(e => e.tn), null, { timeout: 10000 }).catch(() => {});
  const html = await h.evaluate(() => srPanel());
  ok('Corwin\'s feed shows the attack aimed at the goblin boss with ' + (hit ? 'HIT' : 'MISS'), html.includes('>Goblin\u00a0boss:\u00a0' + (hit ? 'HIT' : 'MISS')), html.slice(0, 300));
  ok('…and the typed roll marked 🎲 real dice, total 19', html.includes('🎲 real dice') && /19/.test(html));
  ok('…with no AC or HP anywhere in it', !/"ac"|"hp"/.test(JSON.stringify(await h.evaluate(() => SR.feed))));
  await h.evaluate(() => { const s = document.getElementById('srtoasts'); if (s) s.remove(); const el = document.createElement('div'); el.id = 'aimfeed'; el.innerHTML = srPanel(); document.body.prepend(el); window.scrollTo(0, 0); });
  await (await h.$('#aimfeed')).screenshot({ path: watch.shot('aim-feed-390.png') });
  // the DM screen's feed: the same marks
  await watch.openTable(d, 'rolls');   // (#357: the feed sits in the Rolls tab)
  await d.waitForFunction(() => [...document.querySelectorAll('#dmfeed .srtags')].length >= 2, null, { timeout: 15000 }).catch(() => {});
  const dmTxt = await d.evaluate(() => (document.querySelector('#dmfeed') || {}).innerText || '');
  ok('the DM screen\'s feed shows 🎲 real dice and the attack on the goblin boss', /real dice/.test(dmTxt) && new RegExp('Goblin\\sboss:\\s' + (hit ? 'HIT' : 'MISS')).test(dmTxt), dmTxt.slice(0, 300));
  const fe = await d.$('#dmfeed'); if (fe) await fe.screenshot({ path: watch.shot('aim-dmfeed-1280.png') });
  ok('no page errors', !a.errs.length && !h.errs.length && !d.errs.length, a.errs.concat(h.errs, d.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
