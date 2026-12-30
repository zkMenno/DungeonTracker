// Shared rolling 2a (src/engine/23-shared-rolls.js srTheirDice, §6 dice3d opt.remote, table_utils.js cleanCd): a
// roll at the table plays as the roller's 3D dice on the others' screens, in the roller's set, with their name, no
// dimming and no taps taken. A set of the player's own travels as its look (cd) and is drawn from that. Your own
// roll stops someone else's dice at once. ☰ → "Show the others' dice" off: nothing plays.
// Run: node tools/test/web/e2e-theirdice.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const t = Date.now(), J = { 'content-type': 'application/json' };
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // a player with a sheet (motion allowed: the dice are what's tested)
  const player = async (email, link, init) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    if (init) await ctx.addInitScript(init);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); return p;
  };
  // Pip's player has a set of their own ('my-abc123': gold on deep blue, metal, a mono numeral font) and uses it
  const mine = () => { try { localStorage.setItem('dt-dice-custom', JSON.stringify({ v: 1, sets: [{ id: 'abc123', name: 'Starry', cd: { col: ['#3355aa', '#112244', '#ffd700'], finish: 'metal', font: 'mono', size: 1.1 } }] })); } catch (_) {} };
  const a = await player('pipdice'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002', mine);
  const h = await player('corwindice'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');
  for (const p of [a, h]) await fetch(B+'/api/collections/characters/records/'+p.cid, { method: 'PATCH', headers: Object.assign({ Authorization: su }, J), body: JSON.stringify({ verified: true }) });
  for (const p of [a, h]) { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {}); }
  // both roll automatically (not "Throw it yourself"), so a roll plays without waiting for a flick
  for (const p of [a, h]) await p.evaluate(() => { FEATURES.throwDice = false; saveUi(); });
  await a.evaluate(() => { pickDiceSet('my-abc123'); }); await a.waitForTimeout(300);
  ok('Pip rolls with a set of their own', await a.evaluate(() => ui.dice === 'my-abc123'));
  await h.waitForTimeout(800);   // the live feed is connected

  // Pip rolls: Corwin's screen plays Pip's dice, in Pip's set, with Pip's name, no dimming, no taps taken
  const roll = p => p.evaluate(() => rollCheckMode('Stealth', 4, 'norm'));
  await roll(a);
  const seen = await h.waitForFunction(() => document.querySelector('.fx.fxremote .fxwho'), null, { timeout: 8000 }).then(() => true, () => false);
  const fxs = seen && await h.evaluate(() => { const w = document.querySelector('.fx.fxremote'), cs = getComputedStyle(w);
    return { who: w.querySelector('.fxwho').textContent, bg: cs.backgroundImage, pe: cs.pointerEvents }; });
  ok('Corwin sees Pip\'s dice over the screen, with Pip\'s name, no dimming, no taps taken', seen && /Pip/.test(fxs.who) && fxs.bg === 'none' && fxs.pe === 'none', fxs);
  const feed = await h.evaluate(() => SR.feed[SR.feed.length - 1]);
  ok('the roll carries Pip\'s own set (colours, finish, font), cleaned by the server', feed && feed.cd && feed.cd.finish === 'metal' && feed.cd.font === 'mono' && feed.cd.col[2] === '#ffd700' && !feed.set, feed && feed.cd);
  ok('…and Corwin draws that set from it', await h.evaluate(e => { const S = srTheirSet(e); return S.finish === 'metal' && S.ink === '#ffd700'; }, feed));
  await h.screenshot({ path: watch.shot('their-dice-390.png') });
  // Corwin rolls while Pip's dice still play: they make way at once
  await roll(h); await h.waitForFunction(() => document.querySelector('.fx.fxdice:not(.fxremote)'), null, { timeout: 8000 }).catch(() => {});
  ok('Corwin\'s own roll stops Pip\'s dice straight away', await h.evaluate(() => !document.querySelector('.fx.fxremote') && !!document.querySelector('.fx.fxdice')));
  await h.waitForFunction(() => !document.querySelector('.fx.fxdice') && !fxBusy, null, { timeout: 12000 }).catch(() => {});
  await h.evaluate(() => closeRoll()); await a.waitForFunction(() => !document.querySelector('.fx.fxdice') && !fxBusy, null, { timeout: 12000 }).catch(() => {}); await a.evaluate(() => closeRoll());

  // a set from the look: its key travels, and the other side draws the same set
  await a.evaluate(() => { pickDiceSet(Object.keys(DICE_SETS).find(k => !DICE_SETS[k].custom)); }); await a.waitForTimeout(300);
  const key = await a.evaluate(() => ui.dice);
  await roll(a); await h.waitForFunction(() => document.querySelector('.fx.fxremote'), null, { timeout: 8000 }).catch(() => {});
  const f2 = await h.evaluate(() => SR.feed[SR.feed.length - 1]);
  ok('a set from the look travels as its key', f2 && f2.set === key && !f2.cd, f2 && { set: f2.set, key });
  await h.waitForFunction(() => !document.querySelector('.fx.fxdice') && !fxBusy, null, { timeout: 12000 }).catch(() => {});
  await a.waitForFunction(() => !document.querySelector('.fx.fxdice') && !fxBusy, null, { timeout: 12000 }).catch(() => {}); await a.evaluate(() => closeRoll());

  // ☰ → Show the others' dice, off: the live card still comes, no dice
  await h.evaluate(() => toggleMenu()); await h.waitForSelector('[data-act=srothers]'); await h.click('[data-act=srothers]');
  ok('☰ menu: "Show the others\' dice" switches off', await h.evaluate(() => ui.othersDice === false && document.querySelector('[data-act=srothers]').getAttribute('aria-checked') === 'false'));
  await h.evaluate(() => toggleMenu());
  const before = await h.evaluate(() => document.querySelectorAll('#srtoasts .srtoast').length);
  await roll(a); await h.waitForFunction(n => document.querySelectorAll('#srtoasts .srtoast').length > n || document.querySelector('.fx.fxremote'), before, { timeout: 8000 }).catch(() => {});
  await h.waitForTimeout(400);
  ok('…then a roll brings only the live card', await h.evaluate(() => !document.querySelector('.fx.fxremote')));
  // Pip throws the dice and taps while they fly (#1216): the number shows at once, the same one that Corwin's screen has
  await a.waitForFunction(() => !document.querySelector('.fx.fxdice') && !fxBusy, null, { timeout: 12000 }).catch(() => {}); await a.evaluate(() => { closeRoll(); FEATURES.throwDice = true; ui.rollSpeed = 'slow'; ui.dicePrompted = true; saveUi(); });
  const n0 = await h.evaluate(() => SR.feed.length); await roll(a);
  await a.waitForSelector('.throwfx:not(.thrown)'); await a.mouse.click(195, 500); await a.waitForSelector('.throwfx.thrown'); await a.mouse.click(195, 700);
  await a.waitForFunction(() => checkRoll && checkRoll.veil === false, null, { timeout: 8000 });
  await h.waitForFunction(n => SR.feed.length > n, n0, { timeout: 8000 }).catch(() => {});
  const mineN = await a.evaluate(() => parseInt(document.querySelector('#dock .roll .n').innerText, 10)), theirsN = await h.evaluate(() => SR.feed[SR.feed.length - 1].t);
  ok('a throw cut short by a tap shows the same number on both screens', mineN === theirsN, { mineN, theirsN });
  ok('no page errors or CSP blocks', !a.errs.length && !h.errs.length, a.errs.concat(h.errs));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
