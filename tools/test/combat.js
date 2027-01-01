// The hit → damage flow and its extras: Sneak Attack / Menacing / Precision (the Rogue / Fighter fixture), no to-hit
// riders for a character without them (Cleric / Wizard), Rage /
// Smite / Colossus Slayer / Frenzy, Flurry, Lay on Hands, no spells while raging, magic arrows (Dagny Stoutreed),
// damage-type tooltip over the roll sheet (the Sorcerer / Warlock / Bard fixture). Attack rolls at once (8 Nov): normal,
// or with the advantage / disadvantage the conditions or Reckless Attack already give, "Roll again with advantage /
// disadvantage" on the hit card (crits and fumbles follow the kept die, damage doubles), the second d20 linked to the
// same shared roll at a table (a stand-in server), and the old question when "Ask about advantage every time" is on.
// Run: node tools/test/combat.js (after node tools/build.js), or as part of bash tools/test.sh sheets. Uses the built
// test sheets (the web app's sheet) through lib.js; prints PASS/FAIL per check and exits non-zero on a failure.
// Each part runs at phone (390 px) and desktop (1400 px) width. Dice are random, so checks compare totals with
// what was rolled rather than fixed numbers.
const { check, withBrowser, openSheet, wait, still, shot } = require('./lib');
// after a rider tap: its burst and dice are over (fxBusy, §5) and the card has redrawn and settled. A fixed 1.5 s ran out
// under load, and the redraw at the dice's end then landed inside the next tap and lost it (#652: Smite 1st)
const settled = async p => { await p.waitForFunction(() => !fxBusy); await still(p); };
// Taps a button on the Resources card (#487). Scrolling #res to the top put its buttons under the sheet's sticky
// header, so Playwright scrolled again with the button at the bottom edge, where the ↕ Sections button (#jumpbtn,
// drawn a moment after a scroll) came in under the pointer between press and release under load: the tap missed.
// The middle of the screen is clear of both; still() lets the scroll settle first.
async function tapRes(p, sel){
  await p.evaluate(sel => document.querySelector('#res ' + sel).scrollIntoView({ block: 'center' }), sel); await still(p);
  await p.click('#res ' + sel);
}
// The rider keys (extra damage options) offered on the open roll sheet's damage step.
const riders = p => p.evaluate(() => [...document.querySelectorAll('#dock [data-act="rider"]')].map(b => b.dataset.k));
// Closes any open roll, then attacks with the named weapon in the given mode (adv / norm / dis) and rolls damage.
async function attack(p, weapon, mode){
  await p.evaluate(() => { if (typeof closeRoll === 'function' && cur) closeRoll(); }); await p.waitForTimeout(600);
  await p.evaluate(w => attackSetup(w), weapon); await p.waitForTimeout(400);
  await p.click('#dock .atkopt.'+mode); await wait(p);
  await p.click('#dock [data-act="rolldmg"]'); await wait(p);
}
withBrowser(async browser => {
  for (const width of [390, 1400]) {
    const at = '@'+width+' ';
    // ── Rogue / Fighter (fixture: Rogue 3, Battle Master 3): Rogue + Battle Master riders ──────────────────
    // Steady Aim is named in the advantage tooltip (When might you have advantage?); Sneak Attack adds itself with advantage (Menno, 31 Dec), Menacing is offered, the total
    // adds up, a superiority die is spent and comes back when Menacing is removed; no Sneak Attack with disadvantage.
    let p = await openSheet(browser, 'rogue-fighter', width);
    await p.evaluate(() => attackSetup('Shortbow')); await p.waitForTimeout(400);
    check(at+'Rogue/Fighter (Rogue 3): Steady Aim named in the advantage tooltip', /Steady Aim/.test(await p.evaluate(() => (G['When you have advantage'] || [])[1] + ' ' + (document.querySelector('#dock .atkwhen') || {}).innerText)));
    await p.click('#dock [data-act="close"]'); await p.waitForTimeout(500);
    await attack(p, 'Shortbow', 'adv');
    check(at+'Rogue/Fighter: Sneak Attack and Menacing offered with advantage', JSON.stringify(await riders(p)) === '["sneak","menacing"]', await riders(p));
    const sd0 = await p.evaluate(() => S.sd);
    check(at+'Rogue/Fighter: Sneak Attack is on by itself, Menacing (it costs a die) is not', await p.evaluate(() => Object.keys(cur.dmg.rid).join()) === 'sneak');
    await p.click('#dock [data-act="rider"][data-k="menacing"]'); await settled(p);
    const r = await p.evaluate(() => ({ tot: curDmg(), sum: sum(cur.dmg.wd) + cur.dmg.flat + Object.values(cur.dmg.rid).reduce((t,x) => t + sum(x.vals), 0), n: cur.dmg.rid.sneak.vals.length, sd: S.sd }));
    const crit = await p.evaluate(() => curCrit());
    check(at+'Rogue/Fighter: total adds up, 2d6 sneak (4d6 on a crit), one superiority die spent', r.tot === r.sum && r.n === (crit ? 4 : 2) && r.sd === sd0 + 1, r);
    await shot(p, 'rogue-fighter-damage-'+width);
    await p.click('#dock [data-act="rider"][data-k="menacing"]'); await settled(p);
    check(at+'Rogue/Fighter: removing Menacing gives the die back', await p.evaluate(() => S.sd) === sd0);
    await attack(p, 'Shortbow', 'dis');
    check(at+'Rogue/Fighter: no Sneak Attack with disadvantage', !(await riders(p)).includes('sneak'));
    // Precision Attack on the hit step: spends a die, adds it to the roll, and then Menacing isn't offered on that
    // attack (one maneuver per attack)
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(700);
    await p.evaluate(() => attackSetup('Shortbow')); await p.waitForTimeout(400);
    await p.click('#dock .atkopt.norm'); await wait(p);
    const hit0 = await p.evaluate(() => ({ hit: curHit(), sd: S.sd, opts: [...document.querySelectorAll('#dock [data-act="rider"][data-kind="hit"]')].map(b => b.dataset.k) }));
    check(at+'Rogue/Fighter: Precision Attack offered on the hit step', hit0.opts.includes('precision'), hit0);
    await p.click('#dock [data-act="rider"][data-k="precision"]'); await settled(p);
    const hit1 = await p.evaluate(() => ({ hit: curHit(), sd: S.sd, die: cur.hrid.precision.vals[0] }));
    check(at+'Rogue/Fighter: Precision adds its die and spends one', hit1.hit === hit0.hit + hit1.die && hit1.sd === hit0.sd + 1, { hit0, hit1 });
    await p.click('#dock [data-act="rolldmg"]'); await wait(p);
    check(at+'Rogue/Fighter: no Menacing on an attack that used Precision', !(await riders(p)).includes('menacing'));
    check(at+'Rogue/Fighter: no page errors', !p.errs.length, p.errs); await p.close2();

    // ── Dagny Stoutreed: Rage, Smite, Colossus Slayer, GWF, Frenzy ────────────────────────────────────────────
    // Rage spends a use and adds itself, and Frenzy on a reckless hit; Smite, Hunter's Mark and Colossus Slayer are offered; Great Weapon
    // Fighting counts 1s and 2s as 3s; Smite spends the right slot and gives it back when swapped; no spells while raging.
    p = await openSheet(browser, 'stoutreed', width);
    await tapRes(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(600);
    check(at+'Rage: switched on and one use spent', await p.evaluate(() => S.active.rage === true && S.rage === 3));
    await p.click('#dock [data-act="close"]'); await p.waitForTimeout(500);
    await attack(p, 'Glaive, +1', 'adv');
    const opts = await riders(p);
    check(at+'Rage and Frenzy add themselves; Smite (1st and 2nd), Hunter’s Mark, Colossus Slayer offered', await p.evaluate(() => Object.keys(cur.dmg.rid).filter(k => !/^item/.test(k)).join()) === 'rage,frenzy' && ['rage','frenzy','smite1','smite2','hm','colossus'].every(k => opts.includes(k)), opts);
    check(at+'Great Weapon Fighting on the two-handed Glaive', await p.evaluate(() => cur.dmg.gwf && cur.dmg.wd.every(v => v >= 3)));
    await p.click('#dock [data-act="rider"][data-k="smite2"]'); await settled(p);
    check(at+'Smite with a 2nd-level slot: 3d8, slot spent', await p.evaluate(() => cur.dmg.rid.smite2.vals.length === (curCrit() ? 6 : 3) && S.sl2 === 3));
    await p.click('#dock [data-act="rider"][data-k="smite1"]'); await settled(p);
    check(at+'Smite 1st replaces 2nd and the 2nd-level slot comes back', await p.evaluate(() => !cur.dmg.rid.smite2 && !!cur.dmg.rid.smite1 && S.sl2 === 2 && S.sl1 === 3));
    await shot(p, 'stoutreed-damage-'+width);
    await p.click('#dock [data-act="close"]'); await p.waitForTimeout(500);
    await p.evaluate(() => castSpell('Bless')); await p.waitForTimeout(400);
    check(at+'No spells while raging', /can’t cast spells while raging/.test(await p.evaluate(() => document.querySelector('#dock').innerText)));
    await p.click('#dock [data-act="resoff"]'); await p.waitForTimeout(500);
    check(at+'Rage ends', await p.evaluate(() => !S.active.rage));
    // Sacred Weapon (Channel Divinity button): +1 to hit with melee weapons, shown as an on state; Reckless Attack on
    // the setup
    await tapRes(p, '[data-act="resbtn"][data-k="cd"][data-i="0"]'); await p.waitForTimeout(500);
    check(at+'Sacred Weapon: a Channel Divinity use spent, switched on, strip on the Combat tab', await p.evaluate(() => S.active.sacred && S.cd === 2 && !!document.querySelector('.activebar')));
    await p.click('#dock [data-act="close"]'); await p.waitForTimeout(500);
    // (the Glaive's Advantage card above was 💢 Go reckless, Menno 8 Nov: it switched Reckless Attack on; end it)
    await p.evaluate(() => { const a = Object.assign({}, S.active); delete a.reckless; S.active = a; save(); paintCombat(); attackSetup('Glaive, +1'); }); await p.waitForTimeout(400);
    check(at+'Reckless Attack named in the advantage tooltip', /Reckless Attack/.test(await p.evaluate(() => (G['When you have advantage'] || [])[1] + ' ' + (document.querySelector('#dock .atkwhen') || {}).innerText)));
    // Steady Aim is a Rogue feature: never offered to a sheet without Rogue levels
    check(at+'no Steady Aim on a non-Rogue sheet', !/Steady Aim/.test(await p.evaluate(() => (G['When you have advantage'] || [])[1] + ' ' + (document.querySelector('#dock .atkwhen') || {}).innerText)));
    await p.click('#dock .atkopt.norm'); await wait(p);
    check(at+'Sacred Weapon adds +1 to the Glaive roll', await p.evaluate(() => curHit() === cur.t.pick + cur.w.hit + 1 && !!cur.hrid.sacred));
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(700);
    await p.evaluate(() => attackSetup('Longbow, +1')); await p.waitForTimeout(400); await p.click('#dock .atkopt.norm'); await wait(p);
    check(at+'…but not to the Longbow', await p.evaluate(() => !cur.hrid.sacred));
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(700);
    await p.click('.activebar [data-act="resoff"][data-k="sacred"]'); await p.waitForTimeout(300);
    check(at+'Sacred Weapon ends', await p.evaluate(() => !S.active.sacred));
    // Flurry: 1 Focus, two unarmed strikes, Stunning Strike and Open Hand offered
    await tapRes(p, '[data-act="resbtn"][data-k="focus"][data-i="0"]'); await wait(p);
    check(at+'Flurry spends 1 Focus and queues a second strike', await p.evaluate(() => S.focus === 4 && cur.o.queue.length === 1 && cur.w.name === 'Unarmed Strike'));
    await p.click('#dock [data-act="rolldmg"]'); await wait(p);
    const fo = await riders(p);
    check(at+'Flurry hit offers Stunning Strike and Open Hand', fo.includes('stun') && fo.includes('openhand'), fo);
    await p.click('#dock [data-act="close"]'); await p.waitForTimeout(500);
    // Lay on Hands pool: −5 takes 5 points and lands on the change list
    await p.click('[data-pool="loh"][data-d="-5"]'); await p.waitForTimeout(200);
    check(at+'Lay on Hands −5 → 7 points left, on the change list', await p.evaluate(() => S.loh === 13 && changes().some(c => /^Lay on Hands 12 → 7/.test(c.t))));
    // magic arrows: picking +2 arrows adds +2 to hit and damage and spends one of them, not a plain arrow
    const plain0 = await p.evaluate(() => arrowsLeft());
    await p.evaluate(() => attackSetup('Longbow, +1')); await p.waitForTimeout(400);
    await p.click('#dock [data-act="ammo"][data-n="Arrows, +2"]'); await p.waitForTimeout(300);
    await shot(p, 'stoutreed-ammo-'+width);
    await p.click('#dock .atkopt.norm'); await wait(p);
    check(at+'+2 arrows: +13 to hit, one used, plain arrows untouched', await p.evaluate(n => cur.w.hit === 13 && S.spent['Arrows, +2'] === 1 && arrowsLeft() === n && changes().some(c => c.t === 'Arrows, +2 4 → 3'), plain0));
    await p.click('#dock [data-act="rolldmg"]'); await wait(p);
    check(at+'+2 arrows: +7 damage', await p.evaluate(() => cur.dmg.flat === 7));
    check(at+'Dagny Stoutreed: no page errors', !p.errs.length, p.errs); await p.close2();

    // ── Kestra Galeborn: damage-type tooltip ──────────────────────────────────────────────────────────────────
    // The damage-type tooltip opens on top of the roll sheet, not behind it (a spell attack; Kestra is the
    // sorc-warlock-bard fixture sheet).
    p = await openSheet(browser, 'sorc-warlock-bard', width);
    await p.evaluate(() => { ui.mode = 'norm'; castSpell('Shocking Grasp'); }); await p.waitForTimeout(500); await wait(p);   // (rolls at once since 8 Nov)
    for (let i = 0; i < 4; i++) { const nx = await p.$('#dock [data-act="rolldmg"], #dock .atkopt.norm'); if (!nx) break; await nx.click(); await wait(p); }
    await p.click('#dock .term.dt'); await p.waitForTimeout(400);
    check(at+'Damage-type tooltip opens on top of the roll sheet', await p.evaluate(() => { const b = document.querySelector('#bubble'); if (!b) return false; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2); return !!(e && e.closest('#bubble')); }));
    check(at+'Kestra Galeborn: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── Small fixes (27 Oct 2026): view settings per character, unknown tab, roll dock timer, picker Escape, spell
  // flags, a failing 3D dice frame, a tracker from a newer sync ────────────────────────────────────────────────
  {
    const at = 'fixes @390: ';
    let p = await openSheet(browser, 'trial-mage', 390);
    // the old shared key ("<pack>-ui") is copied into this character's own key on first use; a tab the sheet doesn't
    // have falls back to the first one instead of leaving the sheet blank
    await p.evaluate(() => { localStorage.removeItem(UI_KEY); localStorage.setItem(PACK.id + '-ui', JSON.stringify({ tab: 'no-such-tab', rolling: 'auto', favs: ['x'] })); });
    await p.reload(); await p.waitForTimeout(900);
    check(at+'view settings live under a per-character key', await p.evaluate(() => UI_KEY === PACK.id + '-ui-' + DATA.id && !!localStorage.getItem(UI_KEY)));
    check(at+'old shared settings carried over: only the device ones (rolling style), not the character ones (favourites)', await p.evaluate(() => ui.rolling === 'auto' && !(ui.favs || []).includes('x')));
    check(at+'an unknown saved tab opens the first tab', await p.evaluate(() => ui.tab === TABS[0][0] && !!document.querySelector('.panel.on')));
    await p.evaluate(() => showTab('no-such-tab'));
    check(at+'showTab with an unknown tab shows a panel', await p.evaluate(() => visTabs().includes(ui.tab) && !!document.querySelector('.panel.on')));
    // a card that opens within closeRoll's 200 ms stays up
    await p.evaluate(() => { showRoll('<p>one</p>'); closeRoll(); showRoll('<p>two</p>'); }); await p.waitForTimeout(450);
    check(at+'a roll opened right after closing one stays on screen', await p.evaluate(() => !document.querySelector('#dock').hidden && /two/.test(document.querySelector('#dock').textContent)));
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
    // Escape while the item list is still loading: closes the picker, no error
    await p.evaluate(() => { openItemPicker(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await p.waitForTimeout(300);
    check(at+'Escape on a loading item picker closes it', await p.evaluate(() => !document.querySelector('.itemmodal')));
    // a damage type from stored data can't break out of data-f
    check(at+'spell flags keep only a-z and - from a damage type', await p.evaluate(() => spellFlags({ level: 1, slot: 1, dmg: [{ type: 'fire" onmouseover="x' }] }) === 'dmg el-fireonmouseoverx'));
    check(at+'no page errors', !p.errs.length, p.errs);
    // a 3D dice frame that throws: the dice go, the roll finishes, later animations still play
    const d3 = await p.evaluate(async () => {
      if (!d3Ready()) return 'no-webgl';
      FEATURES.throwDice = false; const r = D3.r.render; D3.r.render = () => { D3.r.render = r; throw new Error('test: broken frame'); };
      let ok = false; fx(null, () => { ok = true; }, [{ s: 20, v: 7 }]);
      await new Promise(f => setTimeout(f, 300));
      return ok && !fxBusy && !document.querySelector('.fxdice') ? 'ok' : 'stuck';
    });
    check(at+'a failing 3D dice frame clears the dice and finishes the roll ('+d3+')', d3 !== 'stuck');
    check(at+'…and the error is still reported', d3 === 'no-webgl' || p.errs.some(e => /broken frame/.test(e)), p.errs);
    // the stored tracker is from a newer sync: nothing written, a note, then a reload
    const pushed = await p.evaluate(async () => {
      let wrote = false;
      DB = { doc: () => ({ get: async () => ({ exists: true, data: () => ({ stamp: '9999-01-01T00:00:00.000Z' }) }), set: async () => { wrote = true; } }) };
      await pushPlay(); const t = document.querySelector('.toast');
      return { wrote, toast: t && t.textContent };
    });
    check(at+'a newer synced copy is not overwritten', !pushed.wrote && pushed.toast === 'Synced on another device. Reloading…', pushed);
    await p.close2();
  }

  // ── Attack rolls at once; "Roll again with advantage / disadvantage" (Menno, 8 Nov) ────────────────────────
  for (const width of [390, 1400]) {
    const at = 'roll again @'+width+': ';
    let p = await openSheet(browser, 'rogue-fighter', width), h;
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const go = async () => { await p.evaluate(() => { if (cur) closeRoll(); }); await p.waitForTimeout(250); await p.evaluate(() => document.querySelector('[data-hit="Shortsword"]').click()); await wait(p); };
    // the hit card's state
    const hc = () => p.evaluate(() => ({ step: !!document.querySelector('#dock .atkopt'), mode: cur && cur.mode, dice: cur && cur.t.dice.slice(), pick: cur && cur.t.pick, hit: cur && curHit(),
      again: document.querySelectorAll('#dock [data-act="atkagain"]').length, labels: [...document.querySelectorAll('#dock [data-act="atkagain"]')].map(b => b.getAttribute('aria-label')).join('|'), title: (document.querySelector('#dock .roll .title') || {}).textContent || '', txt: (document.querySelector('#dock .roll') || {}).innerText || '' }));
    await go();
    h = await hc();
    check(at+'Attack rolls at once: no question, one d20, normal', !h.step && h.mode === 'norm' && h.dice.length === 1, h);
    check(at+'…and the hit card offers Roll again with advantage / disadvantage', h.again === 2 && h.labels === 'Roll again with advantage|Roll again with disadvantage' && /Advantage or disadvantage\?/.test(h.txt), h);
    await shot(p, 'again-offer-'+width);
    // advantage: the second die is a 20 (Math.random held high for it): kept, a crit, and the damage dice double
    const hit1 = h.hit - h.pick;
    await p.evaluate(() => { const R = Math.random; Math.random = () => 0.999; setTimeout(() => { Math.random = R; }, 0); document.querySelector('#dock [data-act="atkagain"][data-m="adv"]').click(); }); await wait(p);
    h = await hc();
    check(at+'Roll again with advantage: two dice, the higher (20) kept, shown as advantage', h.mode === 'adv' && h.dice.length === 2 && h.dice[1] === 20 && h.pick === 20 && h.hit === 20 + hit1
      && /advantage/.test(h.title) && /Rolled again with advantage: kept the higher/.test(h.txt) && !h.again, h);
    check(at+'…the kept 20 is a crit', await p.evaluate(() => curCrit()) && /Natural 20/.test(h.txt), h);
    await shot(p, 'again-adv-crit-'+width);
    await p.click('#dock [data-act="rolldmg"]'); await wait(p);
    check(at+'…and its damage dice double', await p.evaluate(() => cur.dmg.mult === 2 && cur.dmg.wd.length === 2), await p.evaluate(() => cur.dmg));
    // disadvantage: the second die is a 1: kept, a miss
    await go();
    await p.evaluate(() => { const R = Math.random; Math.random = () => 0; setTimeout(() => { Math.random = R; }, 0); document.querySelector('#dock [data-act="atkagain"][data-m="dis"]').click(); }); await wait(p);
    h = await hc();
    check(at+'Roll again with disadvantage: the lower (1) kept, a natural 1', h.mode === 'dis' && h.dice.length === 2 && h.pick === 1 && /disadvantage/.test(h.title) && /Rolled again with disadvantage: kept the lower/.test(h.txt) && /Natural 1/.test(h.txt), h);
    // (#1335: no enemy is aimed at here, and the 1 misses all the same)
    const n1 = await p.evaluate(() => ({ txt: document.querySelector('#dock').innerText, main: [...document.querySelectorAll('#dock .navrow .primary')].map(x => x.dataset.act).join() }));
    check(at+'…a natural 1 is a miss: no "Did it hit?", and Missed is the main button', !/Did it hit/.test(n1.txt) && /It missed/.test(n1.txt) && !/Damage only if/.test(n1.txt) && n1.main === 'close', n1);
    // only once, and not after damage is rolled
    await p.evaluate(() => rollAgain('adv')); await p.waitForTimeout(200);
    check(at+'…a second Roll again does nothing', (await p.evaluate(() => cur.t.dice.length)) === 2);
    await go(); await p.click('#dock [data-act="rolldmg"]'); await wait(p);
    await p.evaluate(() => rollAgain('adv')); await p.waitForTimeout(200);
    check(at+'…nor once damage is rolled', (await p.evaluate(() => cur.t.dice.length)) === 1);
    // conditions the sheet knows: Poisoned rolls with disadvantage straight away and says why; Invisible too cancels it
    await p.evaluate(() => { S.cond = { Poisoned: true }; }); await go();
    h = await hc();
    check(at+'Poisoned: Attack rolls with disadvantage at once, says why, no Roll again', !h.step && h.mode === 'dis' && h.dice.length === 2 && h.pick === Math.min(...h.dice) && /Poisoned/.test(h.txt) && !h.again, h);
    await shot(p, 'again-poisoned-'+width);
    await p.evaluate(() => { S.cond = { Poisoned: true, Invisible: true }; }); await go();
    h = await hc();
    check(at+'Poisoned and Invisible cancel out: a normal roll (Roll again still offered)', h.mode === 'norm' && h.dice.length === 1 && h.again === 2, h);
    await p.evaluate(() => { S.cond = {}; });
    // "Ask about advantage every time" on: the old question comes back
    await p.evaluate(() => { ui.askAdv = true; }); await p.evaluate(() => { if (cur) closeRoll(); }); await p.waitForTimeout(250);
    await p.evaluate(() => document.querySelector('[data-hit="Shortsword"]').click()); await p.waitForTimeout(300);
    check(at+'Ask about advantage every time: Attack asks Advantage / Normal / Disadvantage first', await p.evaluate(() => document.querySelectorAll('#dock .atkopt').length === 3 && !cur));
    await p.evaluate(() => { ui.askAdv = false; closeRoll(); }); await p.waitForTimeout(250);
    // at a table (a stand-in server): the second d20 is part of the same shared roll (of: the attack's roll id)
    const sent = await p.evaluate(async () => {
      const bodies = [], was = window.SHEET;
      window.SHEET = { character: { id: 'c1' }, roll: async b => { bodies.push(b); return { id: 'roll' + bodies.length, shared: true, vals: b.dice.map(g => Array(g.n).fill(9)), d20: null }; } };
      SR.table = { id: 't1', name: 'Test table' };
      try {
        attackGo('Shortsword'); await new Promise(f => setTimeout(f, 900));
        rollAgain('adv'); await new Promise(f => setTimeout(f, 600));
        return { bodies, dice: cur.t.dice.slice(), pick: cur.t.pick, mark: (document.querySelector('#dock .srmark') || {}).textContent };
      } finally { window.SHEET = was; SR.table = null; }
    });
    const [b1, b2] = sent.bodies;
    check(at+'at a table: the attack and its second d20 go to the server, the second linked to the first', sent.bodies.length === 2 && b1.kind === 'attack' && !b1.mode && !b1.of
      && b2.of === 'roll1' && b2.kind === 'attack' && JSON.stringify(b2.dice) === '[{"n":1,"s":20}]' && b2.mod === b1.mod && /^Advantage: Shortsword$/.test(b2.label) && b2.table === 't1', sent);
    check(at+'…and the card uses the server\'s dice', JSON.stringify(sent.dice) === '[9,9]' && sent.pick === 9, sent);
    // a Barbarian who could still go reckless: the question stays (Reckless Attack is chosen before the roll); once
    // reckless, Attack rolls with advantage at once and says why
    await p.close2();
    p = await openSheet(browser, 'paladin-barb', width);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.evaluate(() => document.querySelector('[data-hit="Longsword"]').click()); await p.waitForTimeout(300);
    check(at+'Reckless Attack not yet on: the Longsword still asks first (💢 Go reckless is the Advantage card)', await p.evaluate(() => !!document.querySelector('#dock .atkopt.adv[data-reck="1"]')));
    await p.evaluate(() => { closeRoll(); S.active = Object.assign({}, S.active, { reckless: true }); }); await p.waitForTimeout(250);
    await p.evaluate(() => document.querySelector('[data-hit="Longsword"]').click()); await wait(p);
    h = await hc();
    check(at+'Reckless Attack on: the Longsword rolls with advantage at once and says why', !h.step && h.mode === 'adv' && h.dice.length === 2 && /Reckless Attack/.test(h.txt) && !h.again, h);
    await shot(p, 'again-reckless-'+width);
    check(at+'no page errors (roll again)', !p.errs.length, p.errs);
    await p.close2();
    // a character with none of the to-hit riders (Cleric / Wizard, #23): the Mace's hit step has nothing to add
    p = await openSheet(browser, 'cleric-wizard', width);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.evaluate(() => document.querySelector('[data-hit="Mace"]').click()); await wait(p);
    check(at+'Cleric / Wizard: no "Add to the roll" options on the Mace, the total is d20 + weapon', await p.evaluate(() => !!cur && !Object.keys(cur.hrid).length
      && !document.querySelector('#dock [data-act="rider"][data-kind="hit"]') && curHit() === cur.t.pick + cur.w.hit + (cur.exh || 0)));
    check(at+'Cleric / Wizard: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
  // H11-8 (Menno, 2 Dec): a weapon's name on the Combat tab opens the item's tooltip, as on the Gear tab
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    await p.evaluate(() => showTab('combat')); await p.waitForTimeout(300);
    const w = await p.evaluate(() => { const b = document.querySelector('[data-panel="combat"] .atk .t .iname'); if (!b) return null; b.scrollIntoView({ block: 'center' }); return b.textContent; });
    if (w) { await p.click('[data-panel="combat"] .atk .t .iname'); await p.waitForSelector('.bubble'); }
    const t = w && await p.evaluate(() => { const b = document.querySelector('.bubble'); return { title: (b.querySelector('h3,.btitle,b') || {}).textContent || '', have: /You have/.test(b.textContent), facts: /piercing|slashing|bludgeoning/.test(b.textContent) }; });
    check('Combat tab: a weapon\'s name opens its item tooltip (facts, "You have")', !!w && t.have && t.facts, { w, t });
    check('Combat tab tooltip: no page errors', !p.errs.length, p.errs); await p.close2(); }
});
