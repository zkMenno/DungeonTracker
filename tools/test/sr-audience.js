// A secret roll's follow-ups stay secret, however slow the server (#312, Gemini review DTE-DATA-004).
// "Roll to: DM only" or "Just me" (§23 srTo) holds for the roll card it was chosen for, its damage and rerolls too. It
// used to reset to "Table" 1.5 s after the first roll whenever no roll card was showing yet, so a slow server answer
// (an immediate roll's card opens only when the answer is in) sent the card's follow-up rolls to the whole table.
// On invented fixture sheets with a stub server that answers after 2.5 s (under the sheet's 4 s wait), animations off:
//   • DM only: an attack, its damage and a reroll with advantage all go to: 'dm' (these cards open at once, so they
//     passed before the fix too: kept as a guard);
//   • Just me: Second Wind (an immediate roll, no card until the answer), then a free roll from that card: to: 'self';
//   • Just me with motion on and a quick server (300 ms): the card opens only after the Second Wind animation, and
//     the next roll still stays mine (independent review, 24 Nov);
//   • the choice still goes back to Table once the card closes (the next roll goes to: 'table');
//   • a roll that never opens a card still resets the choice once nothing is in flight.
// Run: node tools/test/sr-audience.js (after node tools/build.js), or bash tools/verify.sh sr-audience.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');
const fighter = fixtureSheet('rogue-fighter');
const SLOW = 2500;

async function atTable(browser, slow = SLOW, motion = false) {
  const p = await openSheet(browser, fighter, 390, 'dark'); await p.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
  await p.evaluate(slow => { FEATURES.throwDice = false; saveUi(); S.hp = 3; S.sw = 0; save(); window.__srv = [];
    window.SHEET = { roll: b => { window.__srv.push(b); const n = window.__srv.length;
        return new Promise(ok => setTimeout(ok, slow)).then(() => ({ id: 'r' + n + 'xxxxxxxxxxxx', vals: b.dice.map(g => Array(g.n).fill(4)), d20: null, total: 0, shared: true, to: b.to })); },
      unroll: () => Promise.resolve({ removed: true }), character: { id: 'c1' } };
    SR.table = { id: 't1', name: 'Test table', has_dm: true, members: [] }; paintRes(); goTab('combat'); }, slow);
  return p;
}
const sent = p => p.evaluate(() => window.__srv.map(b => b.kind + ':' + b.to));
const waitSent = (p, n) => p.waitForFunction(n => window.__srv.length >= n, n, { timeout: 8000 }).catch(() => {});
// the open card's numbers are in (the stub answered and the card painted)
const settled = p => p.waitForFunction(() => { const d = document.querySelector('#dock'); return d && !d.hidden && !document.querySelector('#dock .roll .still') && !document.querySelector('#dock .roll .die.q'); }, null, { timeout: 8000 }).catch(() => {});
const idle = ms => new Promise(ok => setTimeout(ok, ms));

withBrowser(async browser => {
  // ── DM only: an attack, then its damage and a reroll, each after a slow answer ──
  let p = await atTable(browser);
  await p.evaluate(() => srToSet('dm'));
  await p.evaluate(() => { const w = D.weapons[0]; startAttack(w, { w, mode: 'norm', label: w.name }); });
  await waitSent(p, 1); await settled(p); await idle(SLOW + 600);
  const hasDmg = await p.evaluate(() => !!document.querySelector('#dock [data-act="rolldmg"]:not(.mine)'));
  check('(fixture) the attack card offers damage', hasDmg);
  await p.evaluate(() => { const b = document.querySelector('#dock [data-act="rolldmg"]:not(.mine)'); if (b) b.click(); });
  await waitSent(p, 2); await settled(p); await idle(SLOW + 600);
  check('DM only: the attack and its damage both go to the DM only', JSON.stringify(await sent(p)) === '["attack:dm","damage:dm"]', await sent(p));
  await p.evaluate(() => closeRoll());
  await p.evaluate(() => { const w = D.weapons[0]; startAttack(w, { w, mode: 'norm', label: w.name }); });
  await waitSent(p, 3); await settled(p); await idle(SLOW + 600);
  check('…once the card closed, the next attack goes to the table again', (await sent(p))[2] === 'attack:table', await sent(p));
  await p.evaluate(() => closeRoll());

  // DM only, a reroll with advantage on a slow attack card
  await p.evaluate(() => srToSet('dm'));
  await p.evaluate(() => { const w = D.weapons[0]; startAttack(w, { w, mode: 'norm', label: w.name }); });
  await waitSent(p, 4); await settled(p); await idle(SLOW + 600);
  await p.evaluate(() => rollAgain('adv'));
  await waitSent(p, 5); await idle(SLOW + 600);
  check('DM only: a reroll with advantage stays DM only', JSON.stringify((await sent(p)).slice(3)) === '["attack:dm","attack:dm"]', await sent(p));
  await p.evaluate(() => closeRoll());
  check('no page errors (DM only)', !p.errs.length, p.errs);
  await p.close2();

  // ── Just me: Second Wind (its card opens only once the answer is in), then a roll from that card ──
  p = await atTable(browser);
  await p.evaluate(() => srToSet('self'));
  await p.evaluate(() => document.querySelector('button[data-act="secondwind"]:not(.mine)').click());
  await waitSent(p, 1); await settled(p); await idle(600);
  const cardOpen = await p.evaluate(() => !document.querySelector('#dock').hidden);
  check('(fixture) Second Wind opened its card after the slow answer', cardOpen);
  await p.evaluate(() => { ui.freeRoll = { d: { 6: 1 }, m: 0 }; freeRoll(); });
  await waitSent(p, 2); await settled(p); await idle(SLOW + 600);
  check('Just me: Second Wind and the next roll on its card stay mine', JSON.stringify((await sent(p)).map(s => s.split(':')[1])) === '["self","self"]', await sent(p));
  await p.evaluate(() => closeRoll());

  // ── Just me with motion on: the card waits for the Second Wind animation, the choice waits with it ──
  {
    const m = await atTable(browser, 300, true);
    const motion = await m.evaluate(() => !reduceMotion());
    check('(fixture) motion is on for this page', motion);
    await m.evaluate(() => srToSet('self'));
    await m.evaluate(() => document.querySelector('button[data-act="secondwind"]:not(.mine)').click());
    await waitSent(m, 1);
    await m.waitForFunction(() => { const d = document.querySelector('#dock'); return d && !d.hidden && !fxBusy; }, null, { timeout: 15000 }).catch(() => {});
    await m.evaluate(() => { ui.freeRoll = { d: { 6: 1 }, m: 0 }; freeRoll(); });
    await waitSent(m, 2);
    check('Just me, motion on: Second Wind and the next roll on its card stay mine', JSON.stringify((await sent(m)).map(s => s.split(':')[1])) === '["self","self"]', await sent(m));
    await m.evaluate(() => closeRoll());
    check('no page errors (motion on)', !m.errs.length, m.errs);
    await m.close2();
  }

  // a roll that never shows a card resets the choice once nothing is on its way any more
  await p.evaluate(() => { srToSet('self'); srTo(); });
  await idle(2200);
  check('a used choice with no card and nothing on its way goes back to Table', await p.evaluate(() => SR.to === 'table'));
  check('no page errors (Just me)', !p.errs.length, p.errs);
  await p.close2();
});
