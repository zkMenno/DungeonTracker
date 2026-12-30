// The roll card after Menno's phone feedback of 11 Nov 2026 (#51), on the rogue-fighter fixture (Sneak Attack,
// Precision and Menacing Attack, Savage Attacker) and a few others:
//   - "Roll again with advantage / disadvantage" side by side on one row, 44 px tall, never sideways at 320 px; the
//     shorter words where the longer don't fit; screen readers hear the whole "Roll again with advantage";
//   - after the re-roll, the two d20s are one button whose tooltip says which counts (the note left the card; the dropped
//     die stays struck through; the line is still there for screen readers); it opens by tap and by keyboard and
//     closes on Escape;
//   - rider and reroll rows: the name is a tappable term whose tooltip holds the explanation, one short status line,
//     and the button still adds the die (a superiority die spent, the die on the roll);
//   - checks, saves and initiative roll at once (#51 item 6) and offer the re-roll; "Ask about advantage every time"
//     still brings the question back;
//   - the card is patched in place when a tap changes it (item 5): the same card element, the parts that didn't change
//     kept; no listener that blocks scrolling sits over the card; the 3D dice compile their shaders once, not every roll;
//   - roll speed (item 7): normal by default, slow and quick when picked, and the old switch's choice kept;
//   - the HP, Armour, Speed and Initiative windows (item 9) show no scroll bar or "scroll for more" while they open or
//     once open; a long Quick roll still shows the strip.
// Run: node tools/test/roll-card.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, wait, shot } = require('./lib');
const rnd = (p, v) => p.evaluate(v => { const R = Math.random; Math.random = () => v; setTimeout(() => { Math.random = R; }, 0); }, v);
const attack = async p => { await p.evaluate(() => { if (cur) closeRoll(); }); await p.waitForTimeout(250); await rnd(p, 0.5); await p.evaluate(() => document.querySelector('[data-hit="Shortsword"]').click()); await wait(p); };

withBrowser(async browser => {
  // ── The re-roll pair, side by side ───────────────────────────────────────────────────────────────────────
  for (const w of [320, 390, 1280]) {
    const p = await openSheet(browser, 'rogue-fighter', w, 'light'); await p.emulateMedia({ reducedMotion: 'reduce' });
    await attack(p);
    const r = await p.evaluate(() => { const bs = [...document.querySelectorAll('#dock [data-act="atkagain"]')], roll = document.querySelector('#dock .roll');
      return { n: bs.length, tops: bs.map(b => Math.round(b.getBoundingClientRect().top)), h: bs.map(b => Math.round(b.getBoundingClientRect().height)),
        txt: bs.map(b => b.innerText.replace(/\s+/g, ' ').trim()), aria: bs.map(b => b.getAttribute('aria-label')), cut: bs.some(b => b.scrollWidth > b.clientWidth + 1),
        side: roll.scrollWidth > roll.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth }; });
    check(w + ' px: the two re-roll buttons share one row, 44 px tall, nothing cut, nothing sideways', r.n === 2 && r.tops[0] === r.tops[1] && r.h.every(h => h >= 44) && !r.cut && !r.side, r);
    check(w + ' px: their words (' + r.txt.join(' / ') + '), and screen readers hear "Roll again with …"', (w >= 1040 ? /With advantage/.test(r.txt[0]) && /With disadvantage/.test(r.txt[1]) : /^(⬆️ )?Advantage$/.test(r.txt[0]) && /^(⬇️ )?Disadvantage$/.test(r.txt[1]))
      && r.aria[0] === 'Roll again with advantage' && r.aria[1] === 'Roll again with disadvantage', r);
    await p.close2();
  }

  // ── Dice tooltip, rider rows, repaint in place ───────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, 'rogue-fighter', 390, 'light'); await p.emulateMedia({ reducedMotion: 'reduce' });
    await attack(p);
    // rider row on the hit step: Precision Attack, a tappable name, a status line, the button on the right
    const row = await p.evaluate(() => { const o = [...document.querySelectorAll('#dock .opt.orow')].find(x => /Precision Attack/.test(x.textContent)); if (!o) return null;
      const nm = o.querySelector('.term'), b = o.querySelector('[data-act="rider"]'), st = o.querySelector('.ost');
      return { name: nm && nm.textContent, tip: nm && nm.dataset.tip, status: st && st.textContent, btnRight: b && b.getBoundingClientRect().left > nm.getBoundingClientRect().right, words: o.innerText.split(/\s+/).length }; });
    check('hit step: the Precision Attack row is a tappable name, one status line ("' + (row && row.status) + '") and the button on the right', !!row && row.name === 'Precision Attack' && !!row.tip && /left/.test(row.status) && row.btnRight && row.words <= 10, row);
    // the tooltip opens with the explanation; the card itself stays put
    await p.evaluate(() => { window.__roll = document.querySelector('#dock .roll'); window.__head = document.querySelector('#dock .roll .head'); return true; });
    await p.click('#dock .opt.orow .term[data-term="Precision Attack"]'); await p.waitForTimeout(300);
    const tip = await p.evaluate(() => { const b = document.getElementById('bubble'); return b && { title: b.querySelector('.bt').textContent, body: b.querySelector('.bx').textContent }; });
    check('the Precision Attack tooltip holds its explanation', !!tip && tip.title === 'Precision Attack' && /superiority die/.test(tip.body), tip);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    check('Escape closes it', await p.evaluate(() => !document.getElementById('bubble')));
    // the button still adds the die: one superiority die spent, a d8 on the roll
    const sd0 = await p.evaluate(() => S.sd);
    await p.evaluate(() => document.querySelector('#dock [data-act="rider"][data-k="precision"]').click()); await wait(p); await p.waitForTimeout(300);
    const pr = await p.evaluate(sd0 => ({ spent: S.sd - sd0, on: !!(cur.hrid && cur.hrid.precision), v: cur.hrid && cur.hrid.precision && cur.hrid.precision.vals[0],
      same: document.querySelector('#dock .roll') === window.__roll, head: document.querySelector('#dock .roll .head') === window.__head,
      btn: (document.querySelector('#dock [data-act="rider"][data-k="precision"]') || {}).textContent }), sd0);
    check('Precision\'s button still adds the die: one superiority die spent, a d8 on the roll, the button now ✕ Remove', pr.spent === 1 && pr.on && pr.v >= 1 && pr.v <= 8 && /Remove/.test(pr.btn), pr);
    check('the card was patched in place: the same card element and the same unchanged parts (no rebuild on a tap)', pr.same && pr.head, pr);
    await p.evaluate(() => document.querySelector('#dock [data-act="rider"][data-k="precision"]').click()); await p.waitForTimeout(300);
    // re-roll with advantage: the dice become one button with the tooltip; the note isn't on the card any more
    await rnd(p, 0.9); await p.evaluate(() => document.querySelector('#dock [data-act="atkagain"][data-m="adv"]').click()); await wait(p);
    const d = await p.evaluate(() => { const t = document.querySelector('#dock .dicetip'), vh = document.querySelector('#dock .hitl .vh');
      return t && { term: t.dataset.term, struck: !!t.querySelector('s.die.off'), kept: !!t.querySelector('.die:not(.off)'), vh: vh && vh.textContent, shown: (() => { const c = document.querySelector('#dock .hitl').cloneNode(true); c.querySelectorAll('.vh').forEach(x => x.remove()); return c.textContent; })(),
        r: (() => { const b = t.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2; return [[0, -21], [0, 21], [-21, 0], [21, 0]].every(([x, y]) => { const h = document.elementFromPoint(cx + x, cy + y); return h && (h === t || t.contains(h)); }); })() }; });
    check('after "Roll again with advantage": the two dice are one tappable button, the dropped die still struck through', !!d && d.term === 'Rolled again with advantage' && d.struck && d.kept, d);
    check('…the note is off the card but still there for screen readers', !!d && !/kept the higher/.test(d.shown) && /Rolled again with advantage: kept the higher die/.test(d.vh), d);
    check('…its tap area is 44 px', !!d && d.r, d);
    await p.click('#dock .dicetip'); await p.waitForTimeout(300);
    const dt = await p.evaluate(() => { const b = document.getElementById('bubble'); return b && { title: b.querySelector('.bt').textContent, body: b.querySelector('.bx').textContent }; });
    check('tapping the dice opens the tooltip: which die counts, and why', !!dt && dt.title === 'Rolled again with advantage' && /higher one counts/.test(dt.body), dt);
    await p.evaluate(() => closeTip('now'));
    await p.focus('#dock .dicetip'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    const kb = await p.evaluate(() => !!document.getElementById('bubble')); await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    check('…and by keyboard (Enter), closed by Escape', kb && await p.evaluate(() => !document.getElementById('bubble')));
    await shot(p, 'roll-card-adv-390');
    // damage step: Sneak Attack (advantage: it counts), Menacing Attack (the DC), Savage Attacker (once per turn)
    await p.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click()); await wait(p);
    const dm = await p.evaluate(() => [...document.querySelectorAll('#dock .opt.orow')].map(o => [o.querySelector('.term') && o.querySelector('.term').textContent, (o.querySelector('.ost') || {}).textContent || '', (o.querySelector('button.btn') || {}).textContent]));
    const get = n => dm.find(x => x[0] === n) || [];
    check('damage step: Sneak Attack "✓ advantage, it counts", Menacing Attack "DC … WIS", Savage Attacker "once per turn"', /advantage, it counts/.test(get('Sneak Attack')[1]) && /^DC \d+ WIS$/.test(get('Menacing Attack')[1]) && get('Savage Attacker')[1] === 'once per turn', dm);
    check('…every row says one short thing (a status line of 30 characters or less)', dm.length >= 3 && dm.every(x => x[1].length <= 30), dm);
    // (it added itself: ✕ Remove takes its dice off, the button puts them back)
    const tap = () => p.evaluate(() => { document.querySelector('#dock [data-act="rider"][data-k="sneak"]').click(); return curDmg(); });
    const withIt = await p.evaluate(() => curDmg()), sn = await tap(); check('✕ Remove takes Sneak Attack off the damage', sn < withIt && await p.evaluate(() => !cur.dmg.rid.sneak), { withIt, sn });
    await wait(p); await tap();
    await wait(p); await p.waitForTimeout(300);
    const sa = await p.evaluate(() => ({ on: !!cur.dmg.rid.sneak, n: (cur.dmg.rid.sneak || {}).vals && cur.dmg.rid.sneak.vals.length, total: curDmg() }));
    check('Sneak Attack\'s button still adds its dice to the damage', sa.on && sa.n >= 1 && sa.total > sn, { sa, sn });
    await shot(p, 'roll-card-dmg-390');
    check('roll card: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── Checks roll at once, and offer the re-roll ───────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, 'rogue-fighter', 390, 'dark'); await p.emulateMedia({ reducedMotion: 'reduce' });
    const roll = async l => { await p.evaluate(() => { if (checkRoll || cur) closeRoll(); }); await p.waitForTimeout(200); await rnd(p, 0.3);
      await p.evaluate(l => { const s = D.skills.find(x => x.name === l); rollCheck(l, s ? s.bonus : 2); }, l);
      await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(250); };
    for (const l of ['Stealth', 'Dexterity save', 'Initiative']) {
      await roll(l);
      const c = await p.evaluate(() => ({ step: !!document.querySelector('#dock .atkopt'), mode: checkRoll.mode, dice: checkRoll.t.dice.length, again: document.querySelectorAll('#dock [data-act="chkagain"]').length }));
      check(l + ': one tap rolls (no question), normal, one d20, and the card offers the re-roll', !c.step && c.mode === 'norm' && c.dice === 1 && c.again === 2, c);
    }
    await roll('Stealth');
    const k0 = await p.evaluate(() => ({ pick: checkRoll.t.pick, bonus: checkRoll.bonus }));
    await rnd(p, 0.95); await p.evaluate(() => document.querySelector('#dock [data-act="chkagain"][data-m="adv"]').click());
    await p.waitForFunction(() => checkRoll && checkRoll.t.dice.length === 2, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
    const k = await p.evaluate(() => ({ mode: checkRoll.mode, dice: checkRoll.t.dice.slice(), pick: checkRoll.t.pick, total: parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10),
      tip: (document.querySelector('#dock .dicetip') || {}).dataset, again: !!document.querySelector('#dock [data-act="chkagain"]') }));
    check('check: "Roll again with advantage" adds the second d20, keeps the higher, the total follows, the dice get the tooltip', k.mode === 'adv' && k.dice.length === 2 && k.pick === Math.max(...k.dice)
      && k.total === k.pick + k0.bonus && !!k.tip && k.tip.term === 'Rolled again with advantage' && !k.again, { k, k0 });
    await shot(p, 'roll-card-check-adv-390-dark');
    // the question still comes when this device asks for it
    await p.evaluate(() => { closeRoll(); ui.askAdv = true; }); await p.waitForTimeout(200);
    await p.evaluate(() => rollCheck('Stealth', 2)); await p.waitForTimeout(250);
    check('"Ask about advantage every time" on: a check asks first again', await p.evaluate(() => document.querySelectorAll('#dock .atkopt').length === 3));
    await p.evaluate(() => { closeRoll(); ui.askAdv = false; });
    check('checks: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── Scrolling the card never waits for a script; shaders are compiled once ──────────────────────────────
  {
    const p = await openSheet(browser, 'rogue-fighter', 390, 'light');
    await p.evaluate(() => { window.__sc = 0; for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (C) { const o = C.prototype.compileShader; C.prototype.compileShader = function(s){ __sc++; return o.call(this, s); }; } });
    const n = [];
    for (let i = 0; i < 3; i++) { const a = await p.evaluate(() => __sc); await p.evaluate(() => { if (cur) closeRoll(); document.querySelector('[data-hit="Shortsword"]').click(); }); await wait(p, 9000); n.push(await p.evaluate(() => __sc) - a); }
    const d3 = await p.evaluate(() => !!(typeof D3 !== 'undefined' && D3.r));
    check('3D dice: the shaders are compiled on the first roll only (' + n.join(', ') + ')', !d3 || (n[1] === 0 && n[2] === 0), { n, d3 });
    // every listener on the card and the elements around it that could hold a finger or wheel scroll back
    // (only the app's own listeners, any script the page loaded: the test tool adds one of its own on window for its clicks)
    const cdp = await p.context().newCDPSession(p), bad = [], urls = {};
    cdp.on('Debugger.scriptParsed', e => { urls[e.scriptId] = e.url; }); await cdp.send('Debugger.enable');
    // the page's own scripts (the engine, the pack, the web app's), except web/home-anim.js's window touchmove for a held
    // background die: on the sheet since before #397 (the claude.ai sheets had no background dice); handed to #395
    const ours = l => /^http:\/\/127\.0\.0\.1:\d+\//.test(urls[l.scriptId] || '') && !/\/home-anim\.js/.test(urls[l.scriptId] || '');
    for (const ex of ['window', 'document', 'document.documentElement', 'document.body', "document.getElementById('app')", "document.getElementById('dock')", "document.querySelector('#dock .wrap')", "document.querySelector('#dock .roll')"]) {
      const { result } = await cdp.send('Runtime.evaluate', { expression: ex }); if (!result.objectId) continue;
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      listeners.filter(l => /^(touchstart|touchmove|wheel|mousewheel)$/.test(l.type) && !l.passive && ours(l)).forEach(l => bad.push(ex + ' ' + l.type));
    }
    check('no touch or wheel listener that can block scrolling sits on the roll card or around it', !bad.length, bad);
    // ...while the boxes that need one (Quick roll) still have it, and the tab strip's swipe sits on the panels only
    const trap = await p.evaluate(() => { closeRoll(); openRollBox && openRollBox(); return true; }).catch(() => false); await p.waitForTimeout(300);
    const tb = [];
    for (const ex of ["document.getElementById('rollbox')", "document.getElementById('panes')"]) {
      const { result } = await cdp.send('Runtime.evaluate', { expression: ex }); if (!result.objectId) { tb.push(ex + ' missing'); continue; }
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      tb.push(ex.replace(/document\.getElementById\('|'\)/g, '') + ':' + (listeners.some(l => l.type === 'touchmove' && !l.passive && ours(l)) ? 'yes' : 'no'));
    }
    check('the boxes that stop the page scrolling behind them (Quick roll) and the tab swipe (#panes) still have their listener', trap && tb.join(' ') === 'rollbox:yes panes:yes', tb);
    check('listeners: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── Roll speed: normal by default; slow, quick; the old switch's choice kept ────────────────────────────
  {
    const p = await openSheet(browser, 'rogue-fighter', 390, 'light');
    // the burst's length (--d) and whether the dice wait for it, for one everyday burst (the check's) and one rare one (a crit)
    const burst = kind => p.evaluate(kind => new Promise(done => { let dice = 0; const t0 = performance.now();
      emojiFx(kind, true, () => { dice = Math.round(performance.now() - t0); }); const el = document.querySelector('.fx.fx-' + kind), d = el && el.style.getPropertyValue('--d');
      setTimeout(() => { document.querySelectorAll('.fx').forEach(e => e.remove()); done({ d, dice }); }, 1400); }), kind);
    const set = (v, legacy) => p.evaluate(([v, legacy]) => { delete ui.rollSpeed; delete ui.longRolls; if (v) ui.rollSpeed = v; if (legacy !== undefined) ui.longRolls = legacy; }, [v, legacy]);
    await set(null);
    const nrm = await burst('chk'), crit = await burst('crit');
    check('default: roll speed normal (' + (await p.evaluate(() => rollSpeed())) + '): the check burst lasts 650 ms and plays before the dice', await p.evaluate(() => rollSpeed() === 'normal') && nrm.d === '650ms' && nrm.dice >= 500, nrm);
    check('…a crit keeps its full length at every speed', crit.d === (await p.evaluate(() => FX.crit.d)) + 'ms', crit);
    await set('quick'); const q = await burst('chk');
    check('quick: the burst lasts 350 ms and plays over the dice (they start at once)', q.d === '350ms' && q.dice < 50, q);
    await set('slow'); const s = await burst('chk');
    check('slow: the burst plays its full length, then the dice', s.d === (await p.evaluate(() => FX.chk.d)) + 'ms' && s.dice >= 500, s);
    await set(null, true); check('a device that had "Long roll animations" on gets slow', await p.evaluate(() => rollSpeed() === 'slow'));
    await set(null, false); check('…one that switched it back off keeps quick', await p.evaluate(() => rollSpeed() === 'quick'));
    await set(null);
    // the ☰ row: Roll animations, three choices, Normal pressed; picking Quick saves it and drops the old switch
    await p.evaluate(() => { toggleMenu(); menuView = 'speed'; paintMenu(); }); await p.waitForTimeout(300);
    const m = await p.evaluate(() => ({ btns: [...document.querySelectorAll('#menubox [data-act="rollspeed"]')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')) }));
    check('☰ → Roll animations: Slow, Normal (picked) and Quick', m.btns.map(t => t.replace(/^[^A-Za-z]*/, '')).join('|') === 'Slow|Normal*|Quick', m);
    await p.evaluate(() => { ui.longRolls = false; document.querySelector('#menubox [data-act="rollspeed"][data-m="slow"]').click(); }); await p.waitForTimeout(200);
    check('…picking Slow saves it, turns on the slow number reveal and drops the old switch', await p.evaluate(() => ui.rollSpeed === 'slow' && !('longRolls' in ui) && document.body.classList.contains('longrolls')));
    await shot(p, 'roll-speed-menu-390');
    await p.evaluate(() => document.querySelector('#menubox [data-act="rollspeed"][data-m="normal"]').click());
    await p.emulateMedia({ reducedMotion: 'reduce' });
    check('reduced motion: nothing plays, at any speed', await p.evaluate(() => { let ran = false; fx('chk', () => { ran = true; }, [{ s: 20, v: 5 }]); return ran && !document.querySelector('.fx'); }));
    check('roll speed: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── The tile windows: no scroll bar or strip while they open or once open; a long Quick roll keeps its strip ──
  for (const [w, h] of [[390, 664], [390, 844], [1280, 800]]) {
    const p = await openSheet(browser, 'rogue-fighter', w, 'light'); await p.setViewportSize({ width: w, height: h });
    for (const k of ['hp', 'term:Armour Class', 'term:Speed', 'term:Initiative']) {
      const r = await p.evaluate(k => new Promise(done => { openDrawer(k); const box = document.querySelector('#hpedit'), seen = []; const t0 = performance.now();
        const f = () => { const cs = getComputedStyle(box), bar = box.offsetWidth - box.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
          if (bar > 0.5 || box.classList.contains('more')) seen.push(Math.round(performance.now() - t0) + (bar > 0.5 ? ' bar' : '') + (box.classList.contains('more') ? ' more' : ''));
          // watched for at least 900 ms and until it has settled (its opening done; at most 4 s): a fixed 900 ms ended
          // mid-opening on a busy machine, where the box rightly still hid its scroll bar (#233)
          const ms = performance.now() - t0;
          if (ms < 900 || (box.classList.contains('settling') && ms < 4000)) requestAnimationFrame(f); else done({ seen: seen.slice(0, 4), settling: box.classList.contains('settling'), over: box.scrollHeight - box.clientHeight }); };
        requestAnimationFrame(f); }), k);
      check(w + '×' + h + ', ' + k.replace('term:', '') + ' window: no scroll bar or "scroll for more" while it opens or once open', !r.seen.length && !r.settling && r.over <= 24, r);
      await p.evaluate(() => closeDrawer());   // then until its closing has played out (was a fixed 450 ms)
      await p.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.timeline === document.timeline
        && a.effect && a.effect.getTiming().iterations !== Infinity), null, { timeout: 4000, polling: 'raf' }).catch(() => {});
    }
    if (w < 1040) {   // a long Quick roll on a short phone still shows its strip once it stands still
      await p.evaluate(() => openRollBox()); await p.waitForTimeout(900);
      const q = await p.evaluate(() => { const b = document.getElementById('rollbox'); return { over: b.scrollHeight - b.clientHeight, more: b.classList.contains('more'), settling: b.classList.contains('settling') }; });
      check(w + '×' + h + ': Quick roll, longer than the screen, shows "scroll for more" once open', q.over > 24 ? q.more && !q.settling : !q.more, q);
      await p.evaluate(() => closeRollBox()); await p.waitForTimeout(300);
    }
    check(w + '×' + h + ' tile windows: no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
