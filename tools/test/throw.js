// "Throw it yourself" (src/engine/06b-throw-dice.js): the dice wait until the player flicks them, then land on the
// values the roll already uses. Checks the preview-host gate and the switch, the ☰ menu setting, a check
// that waits, a mouse drag that throws, a tap and Enter that throw, "Roll for me" and Escape (they throw the waiting
// dice from where they rest, no automatic overlay), the hint (what to do, the dice as the sheet writes them, the quick
// way), the room between several dice (six fit a 390 × 844 phone), the damage step with several dice, and that
// reduced motion never shows the waiting dice, and a device with the old "Automatic" choice stored (gone 15 Dec 2026,
// #924) throws its own dice.
// The test sheets start with the feature off (tools/test/sheet-boot-test.js: rolls go automatically there); the test
// checks that the switch hides it, then switches it on directly (FEATURES.throwDice = true), as the engine allows.
// Run: node tools/test/throw.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, wait, shot } = require('./lib');

// Starts recording, every frame, the face each 3D die shows to the camera: window.__faces = [{s, v}] in the order
// the dice were added; the last values stay after the dice go. A die at rest is tipped back a little so it reads as
// 3D (§6 d3Die: Euler -.32, .18), so that tilt is taken off first; then the face showing points straight at the camera.
const recordFaces = p => p.evaluate(() => {
  cancelAnimationFrame(window.__rec); window.__faces = []; const seen = new Map();
  const untilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.32, .18, 0)).invert();
  (function tick(){
    if (window.THREE && D3.scene) D3.scene.children.forEach(m => {
      if (!m.isMesh) return; const s = Object.keys(D3.geo).find(k => D3.geo[k].g === m.geometry); if (!s) return;
      let best = -2, v = 0; D3.geo[s].faces.forEach((f, k) => { const z = f.n.clone().applyQuaternion(untilt.clone().multiply(m.quaternion)).z; if (z > best) { best = z; v = k + 1; } });
      if (!seen.has(m.uuid)) { seen.set(m.uuid, window.__faces.length); window.__faces.push({ s: +s, v }); }
      else window.__faces[seen.get(m.uuid)].v = v;
    });
    window.__rec = requestAnimationFrame(tick);
  })();
});
// Where the first waiting die is on screen (CSS px), from its 3D position
const diePos = p => p.evaluate(() => {
  const m = D3.scene.children.find(c => c.isMesh); if (!m) return null;
  const v = m.position.clone().project(D3.cam);
  return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
});
// Every waiting die's centre on screen (CSS px), from its 3D position, and the closest two centres (Infinity for one)
const diceLayout = p => p.evaluate(() => {
  const at = D3.scene.children.filter(c => c.isMesh).map(m => { const v = m.position.clone().project(D3.cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; });
  let gap = Infinity; at.forEach((a, i) => at.slice(i + 1).forEach(b => { gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y)); }));
  return { at, gap, W: innerWidth, H: innerHeight, hintTop: document.querySelector('.throwhint').getBoundingClientRect().top };
});
// The hint as shown: the top line's words, the dice ("d20", "2d20", "+"), the line below, and the hint's lines/width
const readHint = p => p.evaluate(() => { const h = document.querySelector('.throwhint'), sm = h.querySelector('.throwtxt small'), lh = parseFloat(getComputedStyle(sm).lineHeight) || 16;
  return { top: h.querySelector('.throwtop b').textContent, dice: [...h.querySelectorAll('.throwwhat .dice')].map(e => e.textContent), plus: h.querySelectorAll('.throwwhat .tplus').length,
    icon: getComputedStyle(h.querySelector('.throwwhat .dice'), '::before').content !== 'none', small: sm.textContent, smallLines: Math.round(sm.getBoundingClientRect().height / lh),
    skip: !!h.querySelector('.throwskip'), inView: (r => r.left >= 0 && r.right <= innerWidth)(h.getBoundingClientRect()) }; });
// True if the automatic dice (dice3d's own overlay: .fxdice without .throwfx) show up at any point in the next ms
const everAuto = (p, ms) => p.evaluate(ms => new Promise(res => { const t0 = Date.now();
  (function poll(){ if (document.querySelector('.fxdice:not(.throwfx)')) return res(true); if (Date.now() - t0 > ms) return res(false); setTimeout(poll, 30); })(); }), ms);
// Waits up to ms for the waiting dice overlay; true if it showed (and hasn't been thrown yet)
const waitsForThrow = async (p, ms = 4000) => { try { await p.waitForSelector('.throwfx:not(.thrown)', { timeout: ms }); return true; } catch (_) { return false; } };
// True if the waiting dice overlay shows up at any point in the next ms
const everWaits = (p, ms) => p.evaluate(ms => new Promise(res => { const t0 = Date.now();
  (function poll(){ if (document.querySelector('.throwfx')) return res(true); if (Date.now() - t0 > ms) return res(false); setTimeout(poll, 30); })(); }), ms);
// Waits until the open check sheet has its roll written in (lib.js wait() follows attacks only)
const waitCheck = async (p, ms = 15000) => { try { await p.waitForFunction(() => checkRoll && checkRoll.veil === false, null, { timeout: ms }); } catch (_) {} await p.waitForTimeout(400); };
// Drags from the die upwards and lets go quickly: a flick
async function flick(p, dx = 40, dy = -260){
  const at = await diePos(p);
  await p.mouse.move(at.x, at.y); await p.mouse.down();
  await p.mouse.move(at.x + dx / 3, at.y + dy / 3, { steps: 3 }); await p.mouse.move(at.x + dx, at.y + dy, { steps: 4 }); await p.mouse.up();
}

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390);
  await p.evaluate(() => { ui.dicePrompted = true; saveUi(); });   // no "different dice?" note over the buttons
  // ── The gate ───────────────────────────────────────────────────────────────────────────────────────────
  check('switch: off on a test sheet', await p.evaluate(() => FEATURES.throwDice === false));
  await p.click('#menubtn'); await p.waitForTimeout(300);
  check('switch off: no Rolling setting in the ☰ menu', await p.evaluate(() => !document.querySelector('[data-act="rollstyle"]') && !!document.querySelector('#menubox:not([hidden])')));
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);
  // even with the setting stored, the feature being off means the automatic throw
  await p.evaluate(() => { ui.rolling = 'throw'; saveUi(); });
  await p.evaluate(() => rollCheckMode('Strength', 3, 'norm'));
  check('gate: a stored "throw" setting does nothing while the feature is off', !(await everWaits(p, 2500)));
  // a device that still has the old "Automatic" choice stored (gone 15 Dec 2026, #924)
  await waitCheck(p); await p.evaluate(() => { closeRoll(); ui.rolling = 'auto'; saveUi(); }); await p.waitForTimeout(500);

  // ── The setting ────────────────────────────────────────────────────────────────────────────────────────
  await p.evaluate(() => { FEATURES.throwDice = true; });
  await p.click('#menubtn'); await p.waitForTimeout(300); await p.click('[data-act="menuview"][data-v="rolling"]'); await p.waitForTimeout(200);
  check('menu: Rolling shows Throw it yourself (pressed: the old Automatic stored above reads as it), then My own dice; no Automatic', await p.evaluate(() => {
    const b = [...document.querySelectorAll('[data-act="rollstyle"]')]; return b.length === 2 && b[0].dataset.m === 'throw' && b[1].dataset.m === 'own' && b[0].getAttribute('aria-pressed') === 'true' && throwOn(); }));
  check('default: with no choice saved, the dice wait to be thrown', await p.evaluate(() => { const was = ui.rolling; delete ui.rolling; const on = throwOn(); ui.rolling = was; return on; }));
  await p.click('[data-act="rollstyle"][data-m="throw"]'); await p.waitForTimeout(200);
  check('menu: picking Throw it yourself is saved on this device', await p.evaluate(() => ui.rolling === 'throw' && JSON.parse(localStorage.getItem(UI_KEY)).rolling === 'throw'
    && document.querySelector('[data-act="rollstyle"][data-m="throw"]').getAttribute('aria-pressed') === 'true'));
  await shot(p, 'throw-menu-390');
  await p.click('#menubox [data-act="menu"]'); await p.waitForTimeout(300);

  // ── A check waits, a drag throws, the result is the die ────────────────────────────────────────────────
  await recordFaces(p);
  await p.evaluate(() => rollCheckMode('Strength', 3, 'norm'));
  check('check: the dice wait to be thrown', await waitsForThrow(p));
  await p.waitForTimeout(1500);
  check('check: still waiting a while later, sheet still veiled', await p.evaluate(() => !!document.querySelector('.throwfx:not(.thrown)') && checkRoll && checkRoll.veil === true));
  const h1 = await readHint(p);
  check('hint: "Drag and let go to roll" with the d20 as the sheet writes it (icon + "d20"), the quick way below on one line, Roll for me',
    h1.top === 'Drag and let go to roll' && JSON.stringify(h1.dice) === '["d20"]' && !h1.plus && h1.icon && h1.small === 'Click or press Enter for an automatic throw' && h1.smallLines <= 2 && h1.skip && h1.inView, h1);
  await shot(p, 'throw-waiting-390');
  await flick(p);
  check('check: the drag throws the die', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')));
  await p.waitForTimeout(350); await shot(p, 'throw-flying-390');
  await waitCheck(p);
  const r1 = await p.evaluate(() => ({ faces: window.__faces, pick: checkRoll.t.pick, total: document.querySelector('#dock .roll .n').innerText, veil: checkRoll.veil, gone: !document.querySelector('.throwfx') }));
  check('check: the die landed on the value used, and the sheet shows it', !r1.veil && r1.gone && r1.faces.length === 1 && r1.faces[0].v === r1.pick && parseInt(r1.total, 10) === r1.pick + 3, r1);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(500);

  // ── Advantage: two dice, thrown with Enter ─────────────────────────────────────────────────────────────
  await recordFaces(p);
  await p.evaluate(() => rollCheckMode('Dexterity', 1, 'adv'));
  check('advantage: two dice wait', await waitsForThrow(p) && (await p.evaluate(() => D3.scene.children.filter(c => c.isMesh).length)) === 2);
  const h2 = await readHint(p), l2 = await diceLayout(p);
  check('advantage: the hint says 2d20, as the sheet writes it', JSON.stringify(h2.dice) === '["2d20"]', h2);
  check('advantage: the two dice rest well apart (160 px or more between centres)', l2.gap >= 160, l2);
  await p.waitForTimeout(500); await shot(p, 'throw-hint-2d20-390');
  await p.keyboard.press('Enter');
  check('advantage: Enter throws', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')));
  await waitCheck(p);
  const r2 = await p.evaluate(() => ({ faces: window.__faces.map(f => f.v), dice: checkRoll.t.dice, pick: checkRoll.t.pick, veil: checkRoll.veil }));
  check('advantage: both dice landed on their rolled values', !r2.veil && JSON.stringify(r2.faces) === JSON.stringify(r2.dice), r2);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(500);

  // ── A tap (no drag) throws gently; "Roll for me" and Escape throw the waiting dice themselves ──────────
  await p.evaluate(() => rollCheckMode('Wisdom', 0, 'norm'));
  if (await waitsForThrow(p)) { const at = await diePos(p); await p.mouse.click(at.x, at.y); }
  check('tap: a tap without a drag throws', await p.evaluate(() => !!document.querySelector('.throwfx.thrown')));
  await waitCheck(p); await p.evaluate(() => closeRoll()); await p.waitForTimeout(500);
  for (const how of ['Roll for me', 'Escape']) {
    await recordFaces(p);
    await p.evaluate(() => rollCheckMode('Wisdom', 0, 'adv'));
    const ok = await waitsForThrow(p), from = ok && await diceLayout(p);
    // where the dice are the moment they are thrown (the overlay gets .thrown in the same step, before any frame)
    await p.evaluate(() => { window.__launch = null; const w = document.querySelector('.throwfx'); new MutationObserver((_, ob) => { if (!w.classList.contains('thrown')) return; ob.disconnect();
      window.__launch = D3.scene.children.filter(c => c.isMesh).map(x => { const v = x.position.clone().project(D3.cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; }); })
      .observe(w, { attributes: true, attributeFilter: ['class'] }); });
    if (how === 'Escape') await p.keyboard.press('Escape'); else if (ok) await p.click('.throwskip');
    const first = await p.evaluate(() => ({ thrown: !!document.querySelector('.throwfx.thrown'), at: window.__launch }));
    check(how + ': throws the waiting dice from where they rest', ok && first.thrown && first.at && first.at.length === 2 && first.at.every((a, i) => Math.hypot(a.x - from.at[i].x, a.y - from.at[i].y) < 25), { from, first });
    check(how + ': no automatic dice overlay', !(await everAuto(p, 1500)));
    await waitCheck(p);
    const rr = await p.evaluate(() => ({ faces: window.__faces.map(f => f.v), dice: checkRoll.t.dice, veil: checkRoll.veil, gone: !document.querySelector('.fx') }));
    check(how + ': the dice landed on the rolled values and the result is written in', !rr.veil && rr.gone && JSON.stringify(rr.faces) === JSON.stringify(rr.dice), rr);
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(500);
  }

  // ── Attack: hit, then damage with its dice, each thrown; the damage shown is the dice that landed ──────
  const weapon = await p.evaluate(() => (D.weapons.find(w => !w.spell) || D.weapons[0]).name);
  await p.evaluate(w => attackSetup(w), weapon); await p.waitForTimeout(400);
  await p.click('#dock .atkopt.norm');
  if (await waitsForThrow(p)) await flick(p, -80, -240);
  await wait(p);
  check('attack: the hit is written in after the throw', await p.evaluate(() => cur && !cur.veil && !!document.querySelector('#dock [data-act="rolldmg"]')));
  await recordFaces(p);
  await p.click('#dock [data-act="rolldmg"]');
  check('damage: the damage dice wait', await waitsForThrow(p));
  await flick(p, 120, -200);
  await wait(p);
  // with Great Weapon Fighting the dice show what they rolled (raw); 1s and 2s count as 3 in wd
  const r3 = await p.evaluate(() => ({ faces: window.__faces.map(f => f.v), wd: cur.dmg.gwf && cur.dmg.raw ? cur.dmg.raw : cur.dmg.wd, tot: curDmg(), shown: document.querySelector('#dock .roll .dmgn').innerText }));
  check('damage: the dice landed on the values used and the total shows', JSON.stringify(r3.faces) === JSON.stringify(r3.wd) && parseInt(r3.shown, 10) === r3.tot, r3);
  await shot(p, 'throw-damage-390');
  await p.evaluate(() => { closeRoll(); cancelAnimationFrame(window.__rec); }); await p.waitForTimeout(500);

  // ── Every die shape in one throw: one flick throws them all, each lands on its own value ───────────────
  await recordFaces(p);
  await p.evaluate(() => { window.__done = false; fx(null, () => { window.__done = true; }, [{s:4, v:3}, {s:6, v:5}, {s:8, v:7}, {s:10, v:9}, {s:12, v:11}]); });
  check('all shapes: five dice wait', await waitsForThrow(p) && (await p.evaluate(() => D3.scene.children.filter(c => c.isMesh).length)) === 5);
  const h5 = await readHint(p), l5 = await diceLayout(p);
  check('all shapes: the hint lists them biggest first with "+" between', JSON.stringify(h5.dice) === '["d12","d10","d8","d6","d4"]' && h5.plus === 4 && h5.inView, h5);
  check('all shapes: room between the dice (120 px or more between centres), all on screen above the hint', l5.gap >= 120 && l5.at.every(a => a.x >= 45 && a.x <= l5.W - 45 && a.y >= 45 && a.y <= l5.hintTop - 40), l5);
  await shot(p, 'throw-five-waiting-390');
  await flick(p, 30, -300);
  try { await p.waitForFunction(() => window.__done, null, { timeout: 15000 }); } catch (_) {}
  const r4 = await p.evaluate(() => ({ done: window.__done, faces: window.__faces.map(f => f.s+':'+f.v) }));
  check('all shapes: d4 d6 d8 d10 d12 each landed on its value', r4.done && JSON.stringify(r4.faces) === '["4:3","6:5","8:7","10:9","12:11"]', r4);
  await p.waitForTimeout(500);   // the overlay fades out after done()

  // ── Six dice on a 390 × 844 phone: two rows of three, room between them, all on screen; a tap throws them ────
  await p.setViewportSize({ width: 390, height: 844 });
  await recordFaces(p);
  const six = [{s:6, v:1}, {s:6, v:2}, {s:6, v:3}, {s:6, v:4}, {s:8, v:5}, {s:20, v:6}];
  await p.evaluate(six => { window.__done = false; fx(null, () => { window.__done = true; }, six); }, six);
  check('six dice: they wait', await waitsForThrow(p));
  const l6 = await diceLayout(p), h6 = await readHint(p);
  check('six dice: two rows, 120 px or more between centres, all on a 390 × 844 screen above the hint', l6.at.length === 6 && l6.at.map(a => a.y).sort((x, y) => x - y).filter((y, i, ys) => i && y - ys[i-1] > 40).length === 1 && l6.gap >= 120
    && l6.at.every(a => a.x >= 45 && a.x <= 345 && a.y >= 45 && a.y <= l6.hintTop - 40), l6);
  check('six dice: the hint says d20 + d8 + 4d6', JSON.stringify(h6.dice) === '["d20","d8","4d6"]' && h6.inView, h6);
  await p.waitForTimeout(500); await shot(p, 'throw-six-waiting-390x844');
  await p.keyboard.press('Enter');
  try { await p.waitForFunction(() => window.__done, null, { timeout: 15000 }); } catch (_) {}
  const r6 = await p.evaluate(() => ({ done: window.__done, faces: window.__faces.map(f => f.s+':'+f.v) }));
  check('six dice: each landed on its value', r6.done && JSON.stringify(r6.faces) === JSON.stringify(six.map(d => d.s+':'+d.v)), r6);
  await p.waitForTimeout(500); await p.setViewportSize({ width: 390, height: 900 });

  // ── Nothing waits for the die (#1216): thrown, a tap or Enter shows the result at once, and without one the pause after
  // landing follows ☰ → Roll animations. t: ms from the throw until the result is in
  const flight = async (how, speed) => {
    await p.evaluate(s => { ui.rollSpeed = s; window.__done = 0; fx(null, () => { window.__done = performance.now(); }, [{ s: 20, v: 14 }]); }, speed);
    await waitsForThrow(p); await recordFaces(p);
    await p.evaluate(() => { const w = document.querySelector('.throwfx'); window.__thrown = 0; let at = ''; (function still(){ const m = D3.scene.children.find(c => c.isMesh); if (!m) return; const now = m.position.toArray().map(x => x.toFixed(4)).join(); if (now !== at) { at = now; window.__moved = performance.now(); } requestAnimationFrame(still); })(); new MutationObserver(() => { window.__thrown = window.__thrown || performance.now(); }).observe(w, { attributes: true, attributeFilter: ['class'] }); });
    if (how === 'tap twice') { const at = await diePos(p); await p.mouse.click(at.x, at.y); const early = await p.evaluate(() => window.__done); await p.waitForTimeout(150); await p.mouse.click(200, 200); if (early) return { early }; }
    else { await p.keyboard.press('Enter'); if (how === 'Enter twice') { await p.waitForTimeout(150); await p.keyboard.press('Enter'); } }
    try { await p.waitForFunction(() => window.__done, null, { timeout: 15000 }); } catch (_) {}
    const r = await p.evaluate(() => ({ t: Math.round(window.__done - window.__thrown), pause: Math.round(window.__done - window.__moved), face: window.__faces[0] && window.__faces[0].v, dock: !document.querySelector('#dock').hidden }));
    await p.waitForTimeout(400); return r;
  };
  for (const how of ['tap twice', 'Enter twice']) { const r = await flight(how, 'normal');
    check(how + ': the first throws, the second shows the result at once, on its value', r.t > 100 && r.t < 700 && r.face === 14, r); }
  // the flight itself is random, so what counts is the pause: from the die's last move until the result is in
  const quick = await flight('Enter', 'quick'), normal = await flight('Enter', 'normal');
  check('without a tap the pause after landing follows the speed: about 0.3 s on Quick, 0.6 s on Normal (it was 1.2 s on both)', quick.pause >= 250 && quick.pause < 520 && normal.pause >= 550 && normal.pause < 900, { quick, normal });
  await p.evaluate(() => { delete ui.rollSpeed; });

  // ── Reduced motion and Automatic: never wait ───────────────────────────────────────────────────────────
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => rollCheckMode('Charisma', 2, 'norm'));
  check('reduced motion: no waiting dice, the result is in at once', !(await everWaits(p, 1200)) && await p.evaluate(() => checkRoll.veil === false));
  await p.evaluate(() => closeRoll()); await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.waitForTimeout(400);
  await p.evaluate(() => { ui.rolling = 'auto'; saveUi(); rollCheckMode('Charisma', 2, 'norm'); });
  check('old Automatic stored: the dice still wait to be thrown', await waitsForThrow(p));
  await p.evaluate(() => closeRoll()); await waitCheck(p);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
