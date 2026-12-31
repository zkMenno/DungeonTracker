// Giant's Might (Rune Knight) on the damage step (Menno, 25 Nov: "My Giant's Might doesn't translate into dmg rolls.
// No option to add a d6"). On the invented rogue-fighter fixture synced to Rune Knight, with D&D Beyond's Giant's Might
// action (3 uses), on the public try-out pack (the engine's class module, src/classes.js; #984):
//   • its tracker has a 🗿 Grow button; off, a weapon's damage step offers no Giant's Might;
//   • Grow spends one use and switches it on; a weapon attack's damage then has "+1d6 Giant's Might" by itself (once per
//     turn; Menno, 31 Dec: "can't it just be automatically activated"), a crit doubles it, a spell attack gets none, and the Giant's Might combo's own 1d6 isn't
//     offered twice;
//   • a Strength check shows the advantage reminder; Shrink back switches it off and the rider goes;
//   • a screenshot of the damage card with the rider added, 390 px dark, as giants-might-390-dark.png in $OUT.
// Run: node tools/test/giants-might.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');

const BASE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'rogue-fighter.json'), 'utf8'));
const SRC = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8');
const action = (name, extra) => Object.assign({ src:'class', name, max:null, used:0, reset:null, act:1, statUses:null, pbUses:false, pbOp:null, text:'' }, extra);
function sheet(){
  const d = JSON.parse(JSON.stringify(BASE));
  d.classes.forEach(k => { if (k.name === 'Fighter') k.sub = 'Rune Knight (TCoE)'; });
  d.actions = d.actions.filter(a => !/^Superiority Dice|^Maneuver:/.test(a.name)).concat([action('Giant’s Might', { max:3, reset:2, act:3 })]);
  d.maneuvers = [];
  const f = path.join(OUT, 'fixture-giants-might.html');
  fs.writeFileSync(f, SRC.replace(/(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(d) + b));
  return f;
}

withBrowser(async browser => {
  const p = await openSheet(browser, sheet(), 390, 'dark');
  const st = () => p.evaluate(() => {
    const r = RES.find(x => /^Giant[’']s Might$/.test(x.name)), w = D.weapons.find(x => !x.spell);
    const giant = (ww, c) => ridersFor(ww, c || { o:{}, dmg:{ rid:{} }, hrid:{} }, 'dmg').find(x => x.key === 'giant');
    return { key: r && r.key, toggle: !!(r && r.toggle), used: r ? S[r.key] : null, on: !!(r && S.active[r.key]), w: w && w.name,
      rider: w ? giant(w) || null : null,
      spell: giant({ name:'Fire Bolt', spell:true }) || null,
      combo: w ? giant(Object.assign({}, w, { xdmg:[{ dice:'1d6', type:'Bludgeoning', src:'Giant’s Might' }] })) || null : null };
  });
  let s = await st();
  check('Giant’s Might is an on/off tracker', s.key && s.toggle, s);
  check('off: no Giant’s Might on damage', !s.on && !s.rider, s);
  await p.evaluate(k => document.querySelector('[data-act="reson"][data-k="' + k + '"]').click(), s.key); await p.waitForTimeout(300);
  s = await st();
  check('🗿 Grow spends a use and switches it on', s.on && s.used === 1, s);
  check('on: a weapon’s damage gets +1d6 once per turn, by itself', !!s.rider && s.rider.dice === '1d6' && s.rider.once === 'turn' && s.rider.auto, s.rider);
  check('on: spell attacks get none', !s.spell, s.spell);
  check('on: the Giant’s Might combo’s own 1d6 isn’t offered twice', !s.combo, s.combo);
  // a real attack: roll it, hit, roll damage: the rider is on it; a crit doubles its dice
  await p.evaluate(() => { if (cur || checkRoll) closeRoll(); });
  const got = await p.evaluate(async name => {
    attackGo(name);
    for (let i = 0; i < 40 && !(cur && cur.dmg); i++) { await new Promise(r => setTimeout(r, 150));
      const b = document.querySelector('#dock [data-act="rolldmg"], #dock [data-act="hitdmg"], #dock [data-act="dmg"]'); if (b) b.click(); }
    await new Promise(r => setTimeout(r, 900));
    if (!cur || !cur.dmg) return { err: 'no damage step', html: (document.querySelector('#dock') || {}).innerText };
    let btn = null;
    for (let i = 0; i < 40 && !btn; i++) { await new Promise(r => setTimeout(r, 150)); btn = document.querySelector('#dock [data-act="rider"][data-k="giant"]'); }
    if (!btn) return { err: 'no Giant’s Might button', html: document.querySelector('#dock').innerText.slice(0, 600) };
    for (let i = 0; i < 20 && !(cur.dmg.rid.giant && cur.dmg.rid.giant.vals.length); i++) await new Promise(r => setTimeout(r, 150));
    const g = cur.dmg.rid.giant; return { vals: g && g.vals, mult: cur.dmg.mult, btn: btn.outerHTML.slice(0, 200), rid: Object.keys(cur.dmg.rid) };
  }, s.w);
  check('damage step: Giant’s Might’s d6 is there without a tap (two on a crit)', /Remove/.test(got.btn || '') && got.vals && got.vals.length === got.mult && got.vals.every(v => v >= 1 && v <= 6), got);
  await p.screenshot({ path: path.join(OUT, 'giants-might-390-dark.png') });
  await p.evaluate(() => { if (cur || checkRoll) closeRoll(); });
  // once per turn, and the other effects that add themselves
  const more = await p.evaluate(() => {
    const w = D.weapons.find(x => !x.spell && (x.ranged || x.finesse)), out = {}, keys = () => Object.keys(cur.dmg.rid).join(), tr = TR.turns;
    const hit = (o, ww) => { startAttack(ww || w, Object.assign({ mode:'norm' }, o)); rollDamage(); return keys(); };
    out.combo1 = hit({ queue:[{ w, mode:'norm' }], n:2 }); nextAttack(); rollDamage(); out.combo2 = keys();
    out.next = hit(); toggleRider('giant', 'dmg'); out.removed = keys();
    out.adv = hit({ mode:'adv' }); out.dis = hit({ mode:'dis' });
    // a fight the DM runs: the turn is known, also over separate attacks, and somebody else's turn isn't yours
    const id = window.SHEET.character, me = (id && id.id) || 'me'; if (!id) window.SHEET.character = { id: me };
    const fight = (round, c) => { TR.turns = { since:1, round, cur:c, list:[{ n:'Me', t:9, c:me }, { n:'Goblin', t:5, c:'' }] }; };
    fight(1, 0); out.t1 = hit(); out.row = riderRows(cur.w, cur, 'dmg').includes('used this turn') ; out.t1b = hit(); out.rowb = riderRows(cur.w, cur, 'dmg').replace(/<[^>]+>/g, ' '); 
    fight(1, 1); out.foe = hit(); fight(2, 0); out.t2 = hit(); toggleRider('giant', 'dmg'); out.t2b = hit();
    TR.turns = tr; if (!id) window.SHEET.character = id;
    const c0 = S.conc, bolt = { name:'Fire Bolt', spell:true, dice:'1d10', dmgMod:0, dmgType:'Fire', hit:5, props:[], ranged:true };
    S.conc = 'Hex'; out.hex = hit(); out.hexSpell = hit({}, bolt); S.conc = 'Hunter’s Mark'; out.hm = hit(); out.hmSpell = hit({}, bolt);
    S.conc = 'Flame Arrows'; out.flame = !!w.ammoKind === hit().includes('flame'); S.conc = 'Bless'; out.other = hit(); S.conc = c0;
    const f = DATA.classes.find(k => k.name === 'Fighter'), l = f.level; out.die = [9, 10, 18].map(n => { f.level = n; return ridersFor(w, cur, 'dmg').find(x => x.key === 'giant').dice; }).join(); f.level = l;
    closeRoll(); return out; });
  const has = (k, r) => more[k].split(',').includes(r);
  check('two attacks of one combo: only the first gets Giant’s Might', has('combo1', 'giant') && !has('combo2', 'giant'), more);
  check('a new attack without a fight gets it again; ✕ Remove takes it off', has('next', 'giant') && !has('removed', 'giant'), more);
  check('Sneak Attack adds itself with advantage only', has('adv', 'sneak') && !has('next', 'sneak') && !has('dis', 'sneak'), more);
  check('in a fight: once on your turn, the second attack says so', has('t1', 'giant') && !more.row && !has('t1b', 'giant') && /used this turn/.test(more.rowb), more);
  check('in a fight: not on someone else’s turn, again on your next', !has('foe', 'giant') && has('t2', 'giant'), more);
  check('in a fight: removed from one attack, the next one gets it', has('t2b', 'giant'), more);
  check('Hex adds itself to weapon and spell attacks, Hunter’s Mark to weapons', has('hex', 'hex') && has('hexSpell', 'hex') && has('hm', 'hm') && !has('hmSpell', 'hm'), more);
  check('Flame Arrows only on a weapon with ammunition; other concentration adds nothing', more.flame && !/bless/i.test(more.other), more);
  check('Giant’s Might grows: d6, d8 from Fighter 10, d10 from 18', more.die === '1d6,1d8,1d10', more.die);
  const row = await p.evaluate(() => MODS.flatMap(m => m.checkRows ? m.checkRows({ label:'Athletics' }) || [] : []).join(' '));
  check('a Strength check shows the advantage reminder', /Giant’s Might/.test(row), row.slice(0, 200));
  await p.evaluate(k => { const b = document.querySelector('[data-act="resoff"][data-k="' + k + '"]'); b.click(); }, s.key); await p.waitForTimeout(300);
  s = await st();
  check('Shrink back: off again, no rider', !s.on && !s.rider, s);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
