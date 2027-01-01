// Closing a roll before its dice are in (#127): no page error, and the closed roll's result never lands on the next.
// Why: an attack's "after the shared roll" step (src/engine/08-roll-flow.js, pickMode → startAttack → afterShared) used to read
// the open card's crit (curCrit, which reads cur.t) before checking the card was still its own, so closing the card,
// or opening another roll, in the moment before the dice arrived threw "Cannot read properties of null (reading 't')".
// On the web app that moment is the server round trip, hundreds of ms on a slow phone; on a built sheet it is the
// sheet's slide-in delay. This test closes every weapon attack and every spell at once (no pause), and starts a second
// attack right after a first, on the built sheets with weapons and spells (Kestra, the invented Sorcerer / Warlock / Bard fixture; Trial Brute; Trial Mage).
// Run: node tools/test/roll-close.js (after node tools/build.js); in bash tools/test.sh sheets (#792).
const { check, withBrowser, openSheet, still } = require('./lib');
const LIST = ['sorc-warlock-bard', 'trial-brute.html', 'trial-mage.html'];

withBrowser(async browser => {
  for (const sheet of LIST) {
    const p = await openSheet(browser, sheet, 390);
    const r = await p.evaluate(async () => {
      const pause = ms => new Promise(ok => setTimeout(ok, ms)), out = { weapons: 0, spells: 0, swap: null };
      for (const w of (D.weapons || [])) { pickMode('norm', w.name, ''); closeRoll(); out.weapons++; await pause(30); }
      for (const sp of (DATA.spells || []).slice(0, 25)) { castSpell(sp.name); closeRoll(); out.spells++; await pause(30); }
      await pause(1500);   // every closed roll's late step has run by now
      // a second attack started before the first one's dice are in: the open card stays the second one's
      const ws = D.weapons || [];
      if (ws.length) { const a = ws[0].name, b = (ws[1] || ws[0]).name;
        pickMode('norm', a, ''); pickMode('norm', b, ''); await pause(1500);
        out.swap = { want: b, got: cur && cur.w && cur.w.name, d20: !!(cur && cur.t) }; closeRoll(); }
      await pause(300);
      return out;
    });
    check(sheet + ': ' + r.weapons + ' attacks and ' + r.spells + ' spells closed at once, no page errors', !p.errs.length, p.errs.slice(0, 3));
    if (r.swap) check(sheet + ': a second attack started at once keeps its own card and d20', r.swap.got === r.swap.want && r.swap.d20, r.swap);
    // a spell cast while a closed attack's damage is still landing keeps its own card, at both roll speeds (#1311)
    for (const speed of sheet === LIST[0] ? ['quick', 'slow'] : []) {
      await p.evaluate(s => { ui.rollSpeed = s; startAttack(D.weapons[0], { mode: 'norm' }); }, speed);
      await p.waitForFunction(() => cur && !cur.veil && !fxBusy);
      await p.evaluate(() => { rollDamage('main'); closeRoll(); S.pact = 0; castAt('Hex', 5, 'pact'); });
      const shown = await p.waitForFunction(() => /^Hex/.test(document.querySelector('#dock:not([hidden]) .roll').textContent), null, { timeout: 5000 }).then(() => true, () => false);
      await p.waitForFunction(() => !cur.veil && !fxBusy); await still(p);   // the closed attack's damage is in
      const card = await p.evaluate(() => { const d = document.querySelector('#dock'), t = d.hidden ? '' : d.textContent.slice(0, 60); closeRoll(); return t; });
      check(sheet + ', ' + speed + ' rolls: Hex cast on a closed attack keeps its own card', shown && /^Hex/.test(card), { shown, card });
    }
    await p.close2();
  }
});
