// Giant's Might (Rune Knight) on the damage step (Menno, 25 Nov: "My Giant's Might doesn't translate into dmg rolls.
// No option to add a d6"). On the invented rogue-fighter fixture synced to Rune Knight, with D&D Beyond's Giant's Might
// action (3 uses):
//   • its tracker has a 🗿 Grow button; off, a weapon's damage step offers no Giant's Might;
//   • Grow spends one use and switches it on; a weapon attack's damage step then offers "+1d6 Giant's Might" (once per
//     turn, not automatic), a crit doubles it, a spell attack gets none, and the Giant's Might combo's own 1d6 isn't
//     offered twice;
//   • a Strength check shows the advantage reminder; Shrink back switches it off and the rider goes;
//   • a screenshot of the damage card with the rider added, 390 px dark, as giants-might-390-dark.png in $OUT.
// Run: node tools/test/giants-might.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');

const BASE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'rogue-fighter.json'), 'utf8'));
const PACK_SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'packs', 'henry.js'), 'utf8');
const SRC = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8');
const action = (name, extra) => Object.assign({ src:'class', name, max:null, used:0, reset:null, act:1, statUses:null, pbUses:false, pbOp:null, text:'' }, extra);
function sheet(){
  const d = JSON.parse(JSON.stringify(BASE));
  d.classes.forEach(k => { if (k.name === 'Fighter') k.sub = 'Rune Knight (TCoE)'; });
  d.actions = d.actions.filter(a => !/^Superiority Dice|^Maneuver:/.test(a.name)).concat([action('Giant’s Might', { max:3, reset:2, act:3 })]);
  d.maneuvers = [];
  const f = path.join(OUT, 'fixture-giants-might.html');
  fs.writeFileSync(f, SRC.replace(/<script id="trial-brute-data" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="henry-data" type="application/json">' + JSON.stringify(d) + '</script>')
    .replace(/<script id="pack">[\s\S]*?<\/script>/, () => '<script id="pack">' + PACK_SRC + '</script>'));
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
  check('on: a weapon’s damage offers +1d6 once per turn, not automatic', !!s.rider && s.rider.dice === '1d6' && s.rider.once === 'turn' && !s.rider.auto, s.rider);
  check('on: spell attacks get none', !s.spell, s.spell);
  check('on: the Giant’s Might combo’s own 1d6 isn’t offered twice', !s.combo, s.combo);
  // a real attack: roll it, hit, roll damage, tap the rider; a crit doubles its dice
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
    btn.click(); for (let i = 0; i < 20 && !(cur.dmg.rid.giant && cur.dmg.rid.giant.vals.length); i++) await new Promise(r => setTimeout(r, 150));
    const g = cur.dmg.rid.giant; return { vals: g && g.vals, mult: cur.dmg.mult, btn: btn.outerHTML.slice(0, 200), rid: Object.keys(cur.dmg.rid) };
  }, s.w);
  check('damage step: tapping Giant’s Might rolls its d6 (two on a crit)', got.vals && got.vals.length === got.mult && got.vals.every(v => v >= 1 && v <= 6), got);
  await p.screenshot({ path: path.join(OUT, 'giants-might-390-dark.png') });
  await p.evaluate(() => { if (cur || checkRoll) closeRoll(); });
  const row = await p.evaluate(() => MODS.flatMap(m => m.checkRows ? m.checkRows({ label:'Athletics' }) || [] : []).join(' '));
  check('a Strength check shows the advantage reminder', /Giant’s Might/.test(row), row.slice(0, 200));
  await p.evaluate(k => { const b = document.querySelector('[data-act="resoff"][data-k="' + k + '"]'); b.click(); }, s.key); await p.waitForTimeout(300);
  s = await st();
  check('Shrink back: off again, no rider', !s.on && !s.rider, s);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
