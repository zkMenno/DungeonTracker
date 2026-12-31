// Aiming late and a wrong target on the sheet (#1216; src/engine/08-roll-flow.js aim…). e2e-aim.js pins the plain way; the
// server's rules are in wrongtargettest.py. Here, with motion on (its faults hid behind reduced motion):
//   • damage lands also when the next attack starts while a rider's dice still move, or while a Savage Attacker or a Heroic
//     Inspiration reroll is on its way; a reroll the table never got isn't landed, the rest is
//   • a landing without an answer (an error, a dead line) is tried again and counts once
//   • "Wrong target?": shows the other enemies, moves the attack once, is gone after that and after damage landed; Cancel
//     keeps the target; a MISS changed into a HIT lands the damage that was rolled already
// Screenshots: wrong-*.png in the shots folder. Run: bash tools/verify.sh e2e-wrongtarget (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const t = Date.now(), J = { 'content-type': 'application/json' };
  const api = async (path, body, tok, method) => { const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({}, J, tok ? { Authorization: tok } : {}), body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  // the DM: an account made by the superuser (R11), a code table they run, and a fight with one goblin boss (AC 1: any
  // roll but a natural 1 hits, so the test doesn't hang on luck)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const dmMail = 'wrongdm' + t + '@example.test';
  const dctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' }), d = await dctx.newPage(); d.setDefaultTimeout(30000);
  d.errs = []; watch(d, d.errs); await watch.signUp(d, B, dmMail);
  const dm = (await api('/api/collections/users/auth-with-password', { identity: dmMail, password: watch.PW })).token;
  const tb = await api('/api/tables', { name: 'Wrong target', dm: true }, dm), T = tb.table.id;
  const gob = { id: 'gob1', name: 'Goblin', ac: 1, hp: 30, ib: 2, atk: [], u: 1000 };
  await api('/api/foes/fight', { table: T, fight: { types: { gob1: gob }, copies: [{ id: 'cp01', t: 'gob1', name: 'Goblin boss', max: 30, hp: 30 }], num: {}, init: {} } }, dm);
  const player = async (email, link) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'no-preference' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    await p.evaluate(code => window.SHEET.tableDo('join', { code }), tb.code);
    await p.evaluate(id => srBoot(id), T); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); });
    return p;
  };
  const three = []; for (let i = 0; i < 3; i++) three.push(await player('wrong' + i + t + '@example.test', 'https://www.dndbeyond.com/characters/90000000' + (i % 2 + 1)));
  // (three players in turn: the table takes 15 shared rolls a minute from each)
  let turn = 0; const next = () => three[turn++ % 3];
  const soft = { id: 'soft', name: 'Goblin', ac: 1, hp: 500, ib: 0, atk: [], u: 1000 }, hard = Object.assign({}, soft, { id: 'hard', name: 'Knight', ac: 99 });
  const fight = list => api('/api/foes/fight', { table: T, fight: { types: { soft, hard }, copies: list.map(([id, ty, name]) => ({ id, t: ty, name, max: 500, hp: 500 })), num: {}, init: {} } }, dm);
  const lost = async () => Object.fromEntries((await api('/api/foes/fight?table=' + T, null, dm)).fight.copies.map(c => [c.id, 500 - c.hp]));
  await fight([['cp01', 'soft', 'Goblin 1'], ['cp02', 'hard', 'Knight of the Long and Winding Road'], ['cp03', 'soft', 'Goblin 3']]);
  const attack = async p => { for (let i = 0; i < 5; i++) {   // (not a natural 1 or 20: those miss and hit whatever the AC)
      await p.evaluate(() => { closeRoll(); document.querySelector('[data-hit]').click(); });
      await p.waitForFunction(() => cur && !cur.veil && !fxBusy && document.querySelector('#dock [data-act="rolldmg"]') && document.querySelector('#dock [data-act="aim"]'), null, { timeout: 15000 });
      const n = await p.evaluate(() => cur.t.pick); if (n > 1 && n < 20) return; } };
  const damage = async p => { await p.evaluate(() => { window.card = cur; document.querySelector('#dock [data-act="rolldmg"]').click(); }); await p.waitForFunction(() => cur && cur.dmg && !cur.veil && !fxBusy, null, { timeout: 15000 }); };
  const total = p => p.evaluate(() => { const d = card.dmg; return sum(d.wd) + d.flat + riderSum(d.rid); });
  const tap = (p, q) => p.evaluate(q => { const x = document.querySelector('#dock ' + q); if (x) x.click(); return !!x; }, q);
  const aim = async (p, id) => { await tap(p, '[data-act="aim"][data-id="' + id + '"]'); await p.waitForFunction(() => cur && cur.aim && !cur.aim.busy, null, { timeout: 12000 }); };
  const landed = async (p, n0, ms) => { await p.waitForTimeout(ms || 5000); const now = await lost(); return Object.fromEntries(Object.keys(now).map(k => [k, now[k] - n0[k]])); };
  const only = (got, id, n) => Object.entries(got).every(([k, v]) => v === (k === id ? n : 0));

  // ── Damage on its way when the next attack starts ──
  for (const [name, act] of [
    ['a rider whose dice still move', p => p.evaluate(() => { applyRider({ key: 'r1', label: 'Test rider', dice: '3d6' }, false, 'dmg'); setTimeout(() => document.querySelector('[data-hit]').click(), 700); })],
    ['a Savage Attacker reroll', p => p.evaluate(() => { card.dmg.wd = card.dmg.wd.map(() => 1); card.dmg.tv = card.dmg.wd.slice(); savageReroll(); document.querySelector('[data-hit]').click(); })],
    ['a Heroic Inspiration reroll', p => p.evaluate(() => { S.insp = true; inspDmg(); document.querySelector('[data-hit]').click(); })]]) {
    const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost();
    await p.route('**/api/roll', async r => { await new Promise(z => setTimeout(z, 400)); await r.continue(); });
    await damage(p); await act(p); const got = await landed(p, n0, 7000); await p.unroute('**/api/roll');
    ok(name + ', and the next attack starts: all of it lands, once', only(got, 'cp01', await total(p)), { got, total: await total(p) }); }
  { const p = next(); await attack(p); await damage(p); const n0 = await lost(), low = await p.evaluate(() => { card.dmg.wd[0] = card.dmg.tv[0] = 1; paintCur([]); return card.dmg.wd.reduce((a, b) => a + b, 0) + card.dmg.flat; });
    await p.route('**/api/roll', r => r.abort()); await p.evaluate(() => { S.insp = true; inspDmg(); }); await p.waitForTimeout(3000); await p.unroute('**/api/roll');
    await aim(p, 'cp01'); const got = await landed(p, n0); ok('a reroll the table never got: what was rolled at the table lands', only(got, 'cp01', low), { got, low, total: await total(p) }); }
  { const p = next(); await attack(p); await damage(p); const n0 = await lost(), base = await total(p);   // both the rider and the reroll of its die stay on the device
    await p.route('**/api/roll', r => r.abort()); await p.evaluate(() => applyRider({ key: 'r2', label: 'Lost rider', dice: '1d4' }, false, 'dmg')); await p.waitForTimeout(1500);
    await p.evaluate(() => { card.dmg.rid.r2.vals[0] = 0; S.insp = true; inspDmg(); }); await p.waitForTimeout(3000); await p.unroute('**/api/roll');
    await aim(p, 'cp01'); const got = await landed(p, n0); ok('a rider and the reroll of it that the table never got: the rest lands whole', only(got, 'cp01', base), { got, base }); }
  // ── A landing without an answer ──
  for (const [name, how] of [['an error', r => r.fulfill({ status: 503, body: '{}' })], ['a landing that arrived, but its answer didn\'t', async r => { await r.fetch().catch(() => {}); await r.abort(); }]]) {
    const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost(); let n = 0;
    await p.route('**/api/roll/*/land', r => n++ ? r.continue() : how(r)); await damage(p); const got = await landed(p, n0, 6000); await p.unroute('**/api/roll/*/land');
    ok(name + ': tried again, and it counts once', only(got, 'cp01', await total(p)) && n === 2 && await p.evaluate(() => !cur.aim.lerr && /lands on Goblin/.test(document.querySelector('#dock').innerText)), { got, n }); }

  { const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost(); let n = 0;   // the first landing hangs 13 s, the second (with a rider) overtakes it
    await p.route('**/api/roll/*/land', async r => { if (!n++) await new Promise(z => setTimeout(z, 13000)); await r.continue().catch(() => {}); });
    await damage(p); await p.waitForTimeout(500); await p.evaluate(() => applyRider({ key: 'r3', label: 'Rider', dice: '1d6' }, false, 'dmg'));
    const got = await landed(p, n0, 17000); await p.unroute('**/api/roll/*/land'); ok('a landing that comes in after a newer one undoes nothing', n >= 2 && only(got, 'cp01', await total(p)), { got, n, total: await total(p) }); }

  // ── Wrong target? ──
  { const p = next(); await attack(p); await aim(p, 'cp01'); await p.waitForTimeout(600); await p.screenshot({ path: watch.shot('wrong-hit-390.png') });
    ok('aimed: HIT, with "Wrong target?" beside it', /Goblin 1: HIT\s*Wrong target\?/.test(await p.evaluate(() => document.querySelector('#dock .aimres').innerText.replace(/\u00a0/g, ' '))));
    await tap(p, '[data-act="aimpick"]'); await p.waitForSelector('#dock [data-act="aimkeep"]'); await p.waitForTimeout(450); await p.waitForTimeout(400); await p.screenshot({ path: watch.shot('wrong-pick-390.png') });
    await p.setViewportSize({ width: 320, height: 700 }); await p.waitForTimeout(500); await p.screenshot({ path: watch.shot('wrong-pick-320.png') });
    const box = await p.evaluate(() => ({ ids: [...document.querySelectorAll('#dock [data-act="aim"]')].map(x => x.dataset.id).join(), small: [...document.querySelectorAll('#dock .aimbtns button')].filter(x => { const r = x.getBoundingClientRect(); return r.height < 44 || r.right > innerWidth; }).length }));
    ok('it shows the other enemies, each 44 px high and inside a 320 px screen', box.ids === 'cp02,cp03' && !box.small, box);
    await p.setViewportSize({ width: 390, height: 844 }); await tap(p, '[data-act="aimkeep"]'); ok('Cancel keeps Goblin 1, and the choice stays open', await p.evaluate(() => /Goblin.1: HIT/.test(document.querySelector('#dock .aimres').innerText) && !!document.querySelector('#dock [data-act="aimpick"]')));
    await tap(p, '[data-act="aimpick"]'); await p.waitForSelector('#dock [data-act="aimkeep"]'); await p.waitForTimeout(450); await aim(p, 'cp03');
    ok('changed to Goblin 3: HIT, and no second change', await p.evaluate(() => /Goblin.3: HIT/.test(document.querySelector('#dock .aimres').innerText) && !document.querySelector('#dock [data-act="aimpick"]')));
    const n0 = await lost(); await damage(p); const got = await landed(p, n0); ok('…the damage lands on Goblin 3 only', only(got, 'cp03', await total(p)), got);
    const other = three[turn % 3]; ok('…and the others read what it was first aimed at', await other.waitForFunction(() => /first aimed at Goblin 1: HIT/.test((SR.feed.find(e => /first aimed/.test(e.l)) || {}).l || ''), null, { timeout: 8000 }).then(() => true, () => false)); }
  { const p = next(); await attack(p); await damage(p); await aim(p, 'cp02'); await p.waitForTimeout(600); await p.screenshot({ path: watch.shot('wrong-miss-390.png') });
    ok('damage rolled, then a MISS: the damage card offers the change', await p.evaluate(() => /MISS/.test(document.querySelector('#dock .dmgl .aimres').innerText) && !!document.querySelector('#dock .dmgl [data-act="aimpick"]')));
    const n0 = await lost(); await tap(p, '[data-act="aimpick"]'); await p.waitForSelector('#dock [data-act="aimkeep"]'); await p.waitForTimeout(450); await aim(p, 'cp01'); const got = await landed(p, n0);
    ok('…changed to Goblin 1: a HIT, and the damage rolled before lands there', only(got, 'cp01', await total(p)) && await p.evaluate(() => /lands on Goblin 1/.test(document.querySelector('#dock .dmgl').innerText.replace(/\u00a0/g, ' ')) && !document.querySelector('#dock [data-act="aimpick"]')), got);
    await p.screenshot({ path: watch.shot('wrong-landed-390.png') }); }
  { const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost(); let n = 0;   // the change arrives, both its answers get lost
    await tap(p, '[data-act="aimpick"]'); await p.waitForSelector('#dock [data-act="aimkeep"]'); await p.waitForTimeout(450);
    await p.route('**/api/roll/*/target', async r => { n++; await r.fetch().catch(() => {}); await r.abort(); }); await aim(p, 'cp03'); await p.unroute('**/api/roll/*/target');
    await damage(p); const got = await landed(p, n0); ok('a change whose answer got lost: asked twice, and the card names the enemy that took the damage', n === 2 && only(got, 'cp03', await total(p)) && await p.evaluate(() => /lands on Goblin 3/.test(document.querySelector('#dock').innerText.replace(/\u00a0/g, ' '))), { n, got }); }
  for (const [from, to, hit] of [['cp02', 'cp01', true], ['cp01', 'cp02', false]]) { const p = next(); await attack(p); await aim(p, from);   // a boost's answer comes in after the change
    await p.route('**/api/roll', async r => { const x = await r.fetch(); await new Promise(z => setTimeout(z, 2500)); await r.fulfill({ response: x }); });
    await p.evaluate(() => { withRoll({ dice: [{ n: 1, s: 4 }], label: 'Bless', kind: 'attack', of: cur.srv.id, again: 'add' }, null, () => {}); }); await p.waitForTimeout(600);
    await tap(p, '[data-act="aimpick"]'); await p.waitForSelector('#dock [data-act="aimkeep"]'); await p.waitForTimeout(450); await aim(p, to); await p.waitForTimeout(3000); await p.unroute('**/api/roll');
    ok('a boost answered after the change to ' + to + ': the card keeps ' + (hit ? 'HIT' : 'MISS'), await p.evaluate(h => cur.aim.hit === h && cur.aim.moved, hit)); }
  { const p = next(); await attack(p); let n = 0;   // the first aim's answer (MISS) comes in after the boost that made it a HIT: here the boost's answer says so
    await p.route('**/api/roll/*/target', async r => { const x = await r.fetch(); await new Promise(z => setTimeout(z, 2500)); await r.fulfill({ response: x }); });
    await p.route('**/api/roll', async r => { if (n++) return r.continue(); const x = await r.fetch(), j = await x.json(); await r.fulfill({ json: Object.assign(j, { hit: true }) }); });
    await tap(p, '[data-act="aim"][data-id="cp02"]'); await p.waitForTimeout(600); await p.evaluate(() => { withRoll({ dice: [{ n: 1, s: 4 }], label: 'Bless', kind: 'attack', of: cur.srv.id, again: 'add' }, null, () => {}); });
    await p.waitForFunction(() => cur.aim.tn, null, { timeout: 8000 }); await p.unroute('**/api/roll'); await p.unroute('**/api/roll/*/target');
    ok('a boost answered before the first aim it came after: its HIT counts', await p.evaluate(() => cur.aim.hit === true)); }
  { const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost(); await p.route('**/api/roll/*/land', async r => { await new Promise(z => setTimeout(z, 2500)); await r.continue(); }); await damage(p); const n = await total(p);
    await p.evaluate(() => { showRoll('<div class="head"><span class="title">Second Wind</span></div>'); }); const got = await landed(p, n0, 5000); await p.unroute('**/api/roll/*/land');
    ok('another card on screen when the damage lands: it stays', only(got, 'cp01', n) && await p.evaluate(() => /Second Wind/.test(document.querySelector('#dock .roll').innerText)), got); }
  { const p = next(); await attack(p); await aim(p, 'cp01'); const n0 = await lost(); await p.route('**/api/roll/*/land', r => r.abort()); await damage(p); const n = await total(p); await p.waitForTimeout(800);
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(800); await p.unroute('**/api/roll/*/land'); const got = await landed(p, n0, 6000);
    ok('a dead line, the card closed, the line back: the damage lands and the card stays closed', only(got, 'cp01', n) && await p.evaluate(() => document.querySelector('#dock').hidden), got); }
  { const p = next(); await fight([['cp01', 'soft', 'Goblin 1']]); await attack(p); await aim(p, 'cp01'); await tap(p, '[data-act="aimpick"]'); await p.waitForTimeout(1500);
    ok('nobody else in the fight: it says so, the target stays', await p.evaluate(() => /nobody else/.test(document.querySelector('#dock').innerText) && /Goblin.1: HIT/.test(document.querySelector('#dock .aimres').innerText))); }
  { const errs = three.flatMap(p => p.errs).filter(e => !/Failed to load resource|Failed to fetch|net::|503/.test(e)); ok('no page errors' + (errs.length ? ': ' + JSON.stringify(errs) : ''), !errs.length); }
  await b.close();
})();
