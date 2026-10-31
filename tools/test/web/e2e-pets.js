// Companions (src/engine/12c-companions.js): Pip's sheet has a Sphinx of Wonder in its D&D Beyond Extras (fixture
// 900000002). The 🐾 card on the Combat tab shows it with AC, speed in metres and HP; − / + and temp HP are kept in the
// play state; its Rend attack is read from the stat block (+5, 1d4+3 slashing plus 2d6 radiant) and rolls to hit and
// then damage; a check rolls with Advantage when picked, once.
// Run: node tools/test/web/e2e-pets.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const errs = []; watch(p, errs);
  // D&D Beyond's pictures never load here (the companion falls back to 🐾, checked below), also on a machine with internet
  await ctx.route(/dndbeyond\.com\/avatars\//, r => r.abort());
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'pets'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
  await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  await p.evaluate(() => goTab('combat')); await p.waitForSelector('#pets');
  const card = await p.evaluate(() => { const e = document.querySelector('#pets .pet'); return e && { name: e.querySelector('.petname b').textContent, ac: e.querySelector('.petst b').textContent, speed: e.querySelectorAll('.petst b')[1].textContent, hp: e.querySelector('.pethpv').textContent, atk: [...e.querySelectorAll('.petatkb')].map(x => x.textContent) }; });
  ok('the 🐾 card: Sphinx of Wonder, AC 13, speed in metres, HP 24/24', card && card.name === 'Sphinx of Wonder' && card.ac === '13' && /^6 m, fly 12 m$/.test(card.speed) && card.hp === '24/24', card);
  ok('…its Rend attack read from the stat block: +5 · 1d4+3 slashing + 2d6 radiant', card && card.atk.some(a => /Rend/.test(a) && /\+5/.test(a) && /1d4\+3 slashing/.test(a) && /2d6 radiant/.test(a)), card && card.atk);
  // (the 🐾 itself becomes the app's paw icon, so the span's class is what's checked)
  ok('…a picture that can\'t load shows the 🐾 placeholder, not an empty box', await p.waitForFunction(() => { const e = document.querySelector('#pets .pet .petimg');
    return e && e.tagName === 'SPAN' && e.classList.contains('petemo'); }, null, { timeout: 5000 }).then(() => true, () => false), await p.evaluate(() => { const e = document.querySelector('#pets .pet .petimg'); return e && [e.tagName, e.outerHTML.slice(0, 160), e.complete, e.naturalWidth]; }));
  await p.screenshot({ path: watch.shot('pets-card-390.png'), fullPage: true });

  // HP: −3 takes temp HP first; it's in the play state
  const id = await p.evaluate(() => DATA.creatures[0].id);
  await p.click('#pet-'+id+' [data-act=pettemp][data-d="1"]'); await p.click('#pet-'+id+' [data-act=pettemp][data-d="1"]');
  for (let i = 0; i < 3; i++) await p.click('#pet-'+id+' [data-act=pethp][data-d="-1"]');
  const st = await p.evaluate(i => S.pet[i], id);
  ok('− with 2 temp HP: temp first, then HP (23/24, temp 0), kept in the play state', st && st.hp === 23 && st.temp === 0, st);

  // the attack: to hit with +5, then damage with both parts
  await p.click('#pet-'+id+' [data-act=petatk]');
  await p.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 });
  const hit = await p.evaluate(() => ({ title: document.querySelector('#dock .roll .title').textContent, n: +document.querySelector('#dock .roll .nums .n').firstChild.textContent, d: +document.querySelector('#dock .roll .bd .die').textContent }));
  ok('Rend to hit: d20 + 5, titled with the companion', /Sphinx of Wonder · Rend/.test(hit.title) && hit.n === hit.d + 5, hit);
  await p.click('#dock [data-act=petdmg]');
  await p.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent) && /damage/.test(n.textContent); }, null, { timeout: 15000 });
  const dmg = await p.evaluate(() => { const ln = [...document.querySelectorAll('#dock .roll .bd .ln')]; return { n: +document.querySelector('#dock .roll .nums .n').firstChild.textContent, lines: ln.map(l => l.textContent), dice: ln.map(l => [...l.querySelectorAll('.die')].map(x => +x.textContent)) }; });
  const crit = /critical/.test(await p.textContent('#dock .roll .title'));
  const want = dmg.dice.flat().reduce((t, v) => t + v, 0) + 3;
  ok('damage: 1d4 + 3 slashing and 2d6 radiant (doubled dice on a 20), the total adds up', dmg.lines.length === 2 && dmg.dice[0].length === (crit ? 2 : 1) && dmg.dice[1].length === (crit ? 4 : 2) && dmg.n === want, dmg);
  await p.evaluate(() => closeRoll());

  // Advantage for the next roll only
  await p.click('#pet-'+id+' [data-act=petmode][data-m=adv]');
  await p.click('#pet-'+id+' [data-act=petroll]');
  await p.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 });
  const adv = await p.evaluate(() => document.querySelectorAll('#dock .roll .bd .ln')[0].textContent);
  ok('Advantage: two d20s, the higher counts', /Advantage/.test(adv) && (adv.match(/\d+/g) || []).length >= 3, adv);
  await p.evaluate(() => closeRoll());
  ok('…and the next roll is back to Normal', await p.evaluate(i => document.querySelector('#pet-'+i+' [data-act=petmode][data-m=""]').classList.contains('on'), id));
  // the stat-block reader on other phrasings: an alternative ("or …") and a saving-throw rider aren't added on
  const parsed = await p.evaluate(() => [
    petAttacks('Longsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.'),
    petAttacks('Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage, and the target must succeed on a DC 11 Constitution saving throw or take 7 (2d6) Poison damage.'),
    petAttacks('Claws. Melee Attack Roll: −1, reach 5 ft. Hit: 1 Slashing damage.'),
    petAttacks('Multiattack. The wolf makes two Bite attacks.')]);
  ok('2014 phrasing with "or two hands": only the one-handed damage', parsed[0].length === 1 && parsed[0][0].hit === 5 && JSON.stringify(parsed[0][0].dmg) === JSON.stringify([{ n: 1, s: 8, flat: 3, type: 'slashing' }]), parsed[0]);
  ok('a saving-throw rider isn\'t added to the hit\'s damage', parsed[1].length === 1 && parsed[1][0].dmg.length === 1 && parsed[1][0].dmg[0].s === 6, parsed[1]);
  ok('"−1" to hit, flat damage: an attack without dice; Multiattack isn\'t an attack', parsed[2].length === 1 && parsed[2][0].hit === -1 && !parsed[2][0].dmg.length && !parsed[3].length, parsed.slice(2));
  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
