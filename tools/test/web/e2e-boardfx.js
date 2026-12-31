// Spell areas and summons on the map-mode board (map mode phase 2, #257 #258; web/board-fx.js, web/board.js's summon
// tokens, the sheet's 📍 Place on board in src/engine/08b-spells.js; server: server/pb_hooks/board.pb.js POST
// /api/board/fx, #256). Why: an area is only worth drawing if it's at real size where the caster aimed it, shows on
// every board within a second, marks who has to save, and goes everywhere the moment concentration ends on the sheet;
// and a board without any effect must not pay for any of it (spec: the project doc claude/map-mode-spec.md, Phase 2).
// Three browsers at one code table: the DM (laptop), Kestra's player (a phone, touch; Kestra has Fireball, Burning
// Hands and Find Familiar, no D&D Beyond companion) and Pip's player (a laptop; Find Familiar, and a Sphinx of Wonder
// among D&D Beyond's Extras). The DM seats both and a goblin. Before any effect no board loads board-fx.js. Kestra's
// player taps 📍 Place on board on Fireball's row: the board opens with the 6 m sphere, a tap on the goblin aims it
// there (the ghost sits 60 px above the thumb), the goblin reads "Dexterity save", Place, and the DM's and Pip's boards
// show it within a second. Burning Hands is turned from Kestra's token towards the goblin by dragging. Fog Cloud (no
// test character has it: Kestra's sheet is set to concentrate on it, then the same #place address the button makes)
// drifts on every board; ending concentration on Kestra's sheet fades it everywhere with "Fog Cloud ended
// (concentration)". Find Familiar puts an owl by Kestra (its HP on the board: Kestra's damage shows on the DM's board),
// Dismiss takes it off everywhere; Pip's familiar is his Sphinx, whose HP is his sheet's companion HP; Spiritual
// Weapon's token goes when concentration does. The DM removes an area from its handle's bar; a player can't once
// locked. Still (☰ → Board effects) stops the drifting. Screenshots 1280 × 800 and 390 × 844, light and dark
// (boardfx-*.png in $OUT), and a contact sheet of them.
// Run: node tools/test/web/e2e-boardfx.js [server URL], or through bash tools/verify.sh e2e-boardfx.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = (email, view, touch) => watch.make(b, email, view, touch, { extraHTTPHeaders: watch.OWN });
  const player = async (email, link, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.sheetUrl = p.url(); return p;
  };
  const k = await player('bfk' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000003', { width: 390, height: 844 }, true);   // Kestra, phone
  // #634 (aim bar never shown, twice in full parallel runs, never in loops; no cause found yet): if it happens again, the
  // test prints what Kestra's page held and its last requests, so the next round starts from evidence
  const kLog = []; k.on('response', r => { if (/\/api\/|board-fx|spell-areas/.test(r.url())) { kLog.push(r.status() + ' ' + r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 80)); if (kLog.length > 25) kLog.shift(); } });
  k.on('console', m => { kLog.push('console ' + m.type() + ' ' + m.text().slice(0, 120)); if (kLog.length > 25) kLog.shift(); });
  const aimbar = () => k.waitForSelector('#bfxaimbar').catch(async e => {
    const at = await k.evaluate(() => ({ url: location.pathname + location.hash.slice(0, 40), body: document.body.className, aim: !!document.querySelector('#bfxaim'), fx: !!window.BOARD_FX,
      toasts: [...document.querySelectorAll('.btoast')].map(x => x.textContent) })).catch(x => String(x));
    console.log('FAIL #634: no aim bar  → ' + JSON.stringify({ at, last: kLog })); throw e; });
  const pip = await player('bfp' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 1280, height: 800 });      // Pip, laptop
  const d = await make('bfd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Spell night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [k, pip]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  }
  const tid = await k.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await pip.evaluate(id => SR.table && SR.table.id === id, tid), tid);
  const tok = p => p.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
  const call = async (p, path, body) => p.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) { /* no body */ } return { s: r.status, j }; }, [path, body, await tok(p)]);
  const fight = { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [] } }, copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gob1: 1 }, init: {}, lair: false };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  await call(d, '/api/board/open', { table: tid });
  // a map on the table: without one the sheets offer no "Place on map" (#1240)
  { await k.reload(); await k.waitForSelector('#vitals'); await k.waitForFunction(() => SR.table); await k.evaluate(() => { spellAreas(); goTab('spells'); }); await k.waitForSelector('.spell [data-act="cast"]'); await k.waitForFunction(() => SR.table.map === false && SPELL_AREAS && document.querySelector('a#boardbtn'));
    ok('no map on the table yet: no Place on map, the map button stays', await k.evaluate(() => !document.querySelector('[data-act="boardplace"]') && !!document.querySelector('a#boardbtn')));
    const up = await d.evaluate(async ([t, tk]) => { const c = Object.assign(document.createElement('canvas'), { width: 1400, height: 1400 }); c.getContext('2d').fillRect(0, 0, 1400, 1400);
      const fd = new FormData(); fd.append('file', await new Promise(r => c.toBlob(r, 'image/jpeg', .5)), 'm.jpg'); return (await fetch('/api/board/map/' + t, { method: 'POST', headers: { Authorization: tk }, body: fd })).status; }, [tid, await tok(d)]);
    ok('(set-up: the DM adds a map)', up === 200, up);
    await k.evaluate(() => { srMapAt = 0; return srMapLook(); });
    ok('the sheet looks again: Place on map is there, without a reload', await k.waitForFunction(() => !!document.querySelector('.spell [data-act="boardplace"]'), null, { timeout: 5000 }).then(() => true, () => false)); }
  // Kestra at (4, 4), Pip at (4, 9), the goblin 6 squares east of Kestra (Fireball reaches it, Burning Hands' 3 squares don't)
  ok('the DM seats Kestra, Pip and the goblin', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: k.cid, x: 4, y: 4 }, { k: 'c', id: pip.cid, x: 4, y: 9 }, { k: 'f', id: 'gobc1', x: 10, y: 4 }] })).s === 200);
  const fxOf = async p => (await call(p, '/api/board/open', { table: tid })).j.board.fx || [];
  const ready = p => p.waitForFunction(() => document.body.classList.contains('ready'));
  // nothing moving but the effects' own loops (the view's glide to Show all, a token's slide, a bar coming in)
  const settled = p => p.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running' || x.effect.getTiming().iterations === Infinity));
  const fxLoaded = p => p.evaluate(() => !!window.BOARD_FX || performance.getEntriesByType('resource').some(e => /\/board-fx\.(js|css)/.test(e.name)));

  // ── No effect yet: nobody loads the effects layer ──
  await d.goto(B + '/board/' + tid); await ready(d);
  await pip.goto(B + '/board/' + tid); await ready(pip);
  ok('a board with no effect never loads board-fx.js or its styles (DM, Pip)', !(await fxLoaded(d)) && !(await fxLoaded(pip)));

  // ── Fireball from Kestra's phone ──
  await k.evaluate(() => goTab('spells'));
  const placeBtn = sp => '.spell [data-act="boardplace"][data-spell="' + sp + '"]';
  // the spell's details open like a gear row's (#1240); once open they stay open, so the later placings find it at once
  const unfold = async (sp, pg = k) => { const b = await pg.waitForSelector(placeBtn(sp), { state: 'attached', timeout: 10000 }); if (!await b.isVisible()) await pg.evaluate(x => document.querySelector(x).closest('details').querySelector('summary').click(), placeBtn(sp)); await pg.waitForSelector(placeBtn(sp)); };
  await unfold('Fireball');
  ok('Fireball\'s row has 📍 Place on map (Kestra sits at a table)', /Place on map/.test(await k.textContent(placeBtn('Fireball'))));
  { const plain = await k.evaluate(() => (DATA.spells || []).filter(x => !x.aoe && !boardPlaceable(x)).map(x => x.name)[0]);
    ok('…a spell with no area and no summon (' + plain + ') doesn\'t', !!plain && !(await k.$(placeBtn(plain))) && !!(await k.$('.spell [data-act="cast"][data-spell="' + plain + '"]'))); }
  await k.click(placeBtn('Fireball'));
  await k.waitForURL(/\/board\/[a-z0-9]{15}#place=/); await ready(k);
  await aimbar(); await settled(k);
  ok('the board opens on the aim screen: "Fireball, 20 ft radius", Cancel left and Place right', /Fireball, 20 ft radius/.test(await k.textContent('#bfxaimbar'))
    && await k.$$eval('#bfxaimbar .bfxbtns button', els => els.map(e => e.dataset.fxact).join()) === 'cancel,place');
  const centre = async (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const gob = '.btok[data-id="gobc1"]';
  { const g = await centre(k, gob); await k.touchscreen.tap(g.x, g.y + 60); }
  await k.waitForFunction(() => /1 inside/.test(document.querySelector('#bfxaimbar').textContent));
  ok('a tap 60 px under the goblin puts the sphere on it: "1 inside", the goblin reads "Dexterity save"', /Dexterity save/.test(await k.$$eval('#bfxtop .bfxlab', els => els.map(e => e.textContent).join('|'))));
  const t0 = Date.now();
  await k.click('#bfxaimbar [data-fxact="place"]');
  await d.waitForSelector('#bfx .bfxa[data-sp="Fireball"]', { timeout: 3000 }).catch(() => {});
  const ms = Date.now() - t0;
  ok('Place: the DM\'s board shows Fireball within a second (' + ms + ' ms)', !!(await d.$('#bfx .bfxa[data-sp="Fireball"]')) && ms < 1000, ms);
  await pip.waitForSelector('#bfx .bfxa[data-sp="Fireball"]', { timeout: 3000 }).catch(() => {});
  ok('…and Pip\'s board, which loaded the effects layer only now', !!(await pip.$('#bfx .bfxa[data-sp="Fireball"]')));
  ok('…the DM\'s goblin is marked "Dexterity save", and its button says so to screen readers', /Dexterity save/.test(await d.$$eval('#bfxtop .bfxlab', els => els.map(e => e.textContent).join('|')))
    && /Fireball: Dexterity save/.test(await d.$eval(gob, e => e.getAttribute('aria-description') || '')));
  { const f = (await fxOf(d)).find(x => x.sp === 'Fireball');
    ok('…stored as cast: a sphere of 4 squares (6 m), by Kestra, an aiming guide (instantaneous), centred on the goblin', !!f && f.sh === 'sphere' && f.a === 4 && f.by === k.cid && f.i === true && Math.abs(f.x - 10.5) <= 0.5 && Math.abs(f.y - 4.5) <= 0.5, f);
    await settled(d);
    const w = await d.$eval('#bfx .bfxa[data-sp="Fireball"]', e => e.getBoundingClientRect().width), sq = await d.evaluate(() => BOARD.geom.sq * BOARD.view.get().z);
    ok('…drawn at real size: 8 squares across on the DM\'s screen', Math.abs(w - 8 * sq) < 3, { w, sq }); }
  ok('Kestra gets "Fireball, 1 inside"', /Fireball, 1 inside/.test(await k.textContent('#btoasts')));
  ok('the address no longer holds the placement (a reload doesn\'t place it twice)', !/#place=/.test(k.url()));

  // ── The DM's nudge and Remove; the lock ──
  { const h = '#bfxtop .bfxh.move[aria-label="Move Fireball"]'; await d.waitForSelector(h);
    const c = await centre(d, h); await d.mouse.move(c.x, c.y); await d.mouse.down(); await d.mouse.move(c.x + 60, c.y + 10, { steps: 4 }); await d.mouse.move(c.x + 120, c.y, { steps: 4 }); await d.mouse.up();
    await d.waitForFunction(() => { const f = BOARD.state().fx.find(y => y.sp === 'Fireball'); return f && f.x !== 10.5; }, null, { timeout: 3000 }).catch(() => {});
    const f = (await fxOf(d)).find(x => x.sp === 'Fireball'); ok('the DM drags Fireball\'s handle: it moves on the server, in half squares', !!f && f.x !== 10.5 && f.x * 2 === Math.round(f.x * 2), f);
    await pip.waitForFunction(x => { const s = BOARD.state(); const f = s.fx.find(y => y.sp === 'Fireball'); return f && f.x === x; }, f.x, { timeout: 3000 }).catch(() => {});
    ok('…Pip\'s board follows within a second', await pip.evaluate(x => BOARD.state().fx.find(y => y.sp === 'Fireball').x === x, f.x)); }
  // ── Burning Hands: a cone turned from Kestra's token ──
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals'); await k.evaluate(() => goTab('spells'));
  await unfold('Burning Hands'); await k.click(placeBtn('Burning Hands'));
  await k.waitForURL(/#place=/); await ready(k); await aimbar(); await settled(k);
  ok('Burning Hands: "15 ft cone", turned by dragging', /Burning Hands, 15 ft cone/.test(await k.textContent('#bfxaimbar')) && /Drag to turn it/.test(await k.textContent('#bfxaimbar')));
  const kc = await centre(k, '.btok[data-id="' + k.cid + '"]');
  // drag straight down from Kestra (90°: south), then towards the goblin (east, 0°)
  await k.evaluate(([x, y]) => { const ov = document.querySelector('#bfxaim'), ev = (type, yy) => ov.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: yy, isPrimary: true }));
    ev('pointerdown', y + 200); ev('pointermove', y + 260); }, [kc.x, kc.y]);
  const dir = () => k.$eval('#bfx .bfxa.ghost', e => e.style.transform.match(/rotate\((-?\d+)deg\)/)[1]);
  ok('…the cone follows the finger: pointing down at 90°', await dir() === '90', await dir());
  { const g = await centre(k, gob);
    await k.evaluate(([x, y]) => { const ov = document.querySelector('#bfxaim'); for (const type of ['pointermove', 'pointerup']) ov.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true })); }, [g.x, g.y + 60]); }
  ok('…then at the goblin: 0°', await dir() === '0', await dir());
  await k.click('#bfxaimbar [data-fxact="place"]');
  await d.waitForSelector('#bfx .bfxa.sh-cone[data-sp="Burning Hands"]', { timeout: 3000 }).catch(() => {});
  { const f = (await fxOf(d)).find(x => x.sp === 'Burning Hands');
    ok('the DM\'s board shows the cone, 3 squares long, from Kestra\'s edge, pointing east', !!(await d.$('#bfx .bfxa.sh-cone[data-sp="Burning Hands"]')) && !!f && f.sh === 'cone' && f.a === 3 && f.d === 0 && f.x === 5 && f.y === 4.5, f); }
  ok('…the goblin, 5 squares out, isn\'t inside it', !/Burning Hands/.test(await d.$eval(gob, e => e.getAttribute('aria-description') || '')));

  { const h = '#bfxtop .bfxh.move[aria-label="Move Burning Hands"]';
    await pip.click(h); await pip.waitForSelector('#bfxsel');
    ok('Pip taps Burning Hands\' handle: its bar names it, Kestra cast it, no Remove for Pip', /Burning Hands, 15 ft cone/.test(await pip.textContent('#bfxsel')) && /Cast by Kestra/.test(await pip.textContent('#bfxsel')) && !(await pip.$('#bfxsel [data-fxact="remove"]')));
    await pip.click('#bfxsel [data-fxact="close"]');
    await call(d, '/api/board/layout', { table: tid, locked: true });
    await pip.waitForFunction(() => BOARD.state().locked);
    const before = (await fxOf(pip)).find(x => x.sp === 'Burning Hands');
    const r = await call(pip, '/api/board/fx', { table: tid, op: 'move', id: before.id, d: 90 });
    ok('locked: Pip can\'t turn it (the server says no)', r.s === 400, r);
    await call(d, '/api/board/layout', { table: tid, locked: false });
    await d.click(h); await d.waitForSelector('#bfxsel [data-fxact="remove"]'); await d.click('#bfxsel [data-fxact="remove"]');
    await pip.waitForFunction(() => !document.querySelector('#bfx .bfxa[data-sp="Burning Hands"]:not(.out)'), null, { timeout: 3000 }).catch(() => {});
    ok('the DM removes it from its bar: gone from Pip\'s board too', !(await pip.$('#bfx .bfxa[data-sp="Burning Hands"]:not(.out)'))); }

  // ── Fog Cloud, ended by concentration on the sheet ──
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals');
  await k.evaluate(async () => { S.conc = 'Fog Cloud'; save(); await pushPlay(); });
  const fog = { c: k.cid, sp: 'Fog Cloud', lvl: 1, base: 1, sh: 'sphere', ft: 20, origin: 'point', conc: true, save: '', dmg: '', pets: [] };
  await k.goto(B + '/board/' + tid + '#place=' + encodeURIComponent(JSON.stringify(fog))); await ready(k); await aimbar(); await settled(k);
  { const c = await centre(k, '.btok[data-id="' + pip.cid + '"]'); await k.touchscreen.tap(c.x, c.y + 60); }
  await k.waitForFunction(() => /1 inside/.test(document.querySelector('#bfxaimbar').textContent));
  await k.click('#bfxaimbar [data-fxact="place"]');
  for (const p of [d, pip]) await p.waitForSelector('#bfx .bfxa[data-sp="Fog Cloud"]', { timeout: 3000 }).catch(() => {});
  ok('Fog Cloud on every board, with drifting puffs; Pip reads "In the fog"', !!(await d.$('#bfx .bfxa[data-sp="Fog Cloud"] .puff')) && !!(await pip.$('#bfx .bfxa[data-sp="Fog Cloud"]'))
    && /In the fog/.test(await pip.$$eval('#bfxtop .bfxlab', els => els.map(e => e.textContent).join('|'))));
  ok('…the puffs move: transform keyframes, 6–8 s, linear, looping', await d.$eval('#bfx .bfxa[data-sp="Fog Cloud"] .puff', e => { const a = e.getAnimations()[0]; if (!a) return false;
    const tm = a.effect.getTiming(), kf = a.effect.getKeyframes(); return tm.iterations === Infinity && tm.duration >= 6000 && tm.duration <= 8000 && kf.every(f => Object.keys(f).every(x => ['offset', 'easing', 'composite', 'computedOffset', 'transform', 'opacity'].includes(x))); }));
  { const f = (await fxOf(d)).find(x => x.sp === 'Fog Cloud'); ok('…stored with concentration, heavily obscured, 10 rounds… none outside a fight', !!f && f.conc === true && f.ob === true && f.until === null, f); }
  // Still (☰ → Board effects) on the DM's laptop: no moving parts, the printed texture instead
  await d.evaluate(() => localStorage.setItem('dt-board-fx', 'still')); await d.reload(); await ready(d); await d.waitForSelector('#bfx .bfxa[data-sp="Fog Cloud"]');
  ok('Board effects: Still: the fog stays still on the DM\'s board', await d.$eval('#bfx', e => e.classList.contains('still')) && await d.$eval('#bfx .bfxa[data-sp="Fog Cloud"] .puff', e => getComputedStyle(e).display === 'none'));
  await d.evaluate(() => localStorage.removeItem('dt-board-fx')); await d.reload(); await ready(d); await d.waitForSelector('#bfx .bfxa[data-sp="Fog Cloud"]');
  // Kestra's player ends concentration on the sheet
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals'); await k.evaluate(() => goTab('spells'));
  await k.waitForSelector('[data-act="concend"]'); await k.click('[data-act="concend"]'); await k.evaluate(() => pushPlay());
  await d.waitForFunction(() => !document.querySelector('#bfx .bfxa[data-sp="Fog Cloud"]:not(.out)'), null, { timeout: 5000 }).catch(() => {});
  ok('ending concentration on the sheet fades Fog Cloud on the DM\'s board, with "Fog Cloud ended (concentration)"', !(await d.$('#bfx .bfxa[data-sp="Fog Cloud"]:not(.out)')) && /Fog Cloud ended \(concentration\)/.test(await d.textContent('#btoasts')));
  await pip.waitForFunction(() => !document.querySelector('#bfx .bfxa[data-sp="Fog Cloud"]:not(.out)'), null, { timeout: 5000 }).catch(() => {});
  ok('…and on Pip\'s', !(await pip.$('#bfx .bfxa[data-sp="Fog Cloud"]:not(.out)')));

  // ── Summons (#258): Kestra's owl (HP on the board), Pip's Sphinx (HP on his sheet), Spiritual Weapon (concentration) ──
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals'); await k.evaluate(() => goTab('spells'));
  await unfold('Find Familiar'); await k.click(placeBtn('Find Familiar'));
  await k.waitForURL(/#place=/); await ready(k); await k.waitForSelector('#bfxaimbar .bfxforms');
  ok('Find Familiar: the forms to pick from, the Owl picked', /Which form\?/.test(await k.textContent('#bfxaimbar')) && /Owl/.test(await k.textContent('#bfxaimbar .chip.on')));
  const owlReq = k.waitForRequest(r => /\/api\/board\/fx$/.test(r.url()) && r.postDataJSON().op === 'place');
  await k.click('#bfxaimbar [data-fxact="place"]');
  const owlBody = (await owlReq).postDataJSON();
  const owlSel = '.btok.summon[aria-label^="Owl"]';
  // a token's face: the emoji, or the app's own icon drawn for it (web/icons.js swaps known emoji for icons)
  const face = (p, sel) => p.$eval(sel, e => { const i = e.querySelector('.bini'), sv = i.querySelector('svg'); return sv ? sv.getAttribute('aria-label') : i.textContent; });
  await d.waitForSelector(owlSel, { timeout: 3000 }).catch(() => {});
  ok('…an owl token by Kestra on the DM\'s board, with Kestra\'s ring and an HP bar', !!(await d.$(owlSel)) && /🦉/.test(await face(d, owlSel)) && /Summoned by Kestra/.test(await d.$eval(owlSel, e => e.getAttribute('aria-label')))
    && await d.$eval(owlSel, e => !e.querySelector('.bhp').hidden));
  { const s = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.k === 's');
    ok('…the token sits right of Kestra, Tiny, its HP on the board (1 of 1)', !!s && s.x === 5 && s.y === 4 && s.sz === 1 && s.hp && s.hp.max === 1 && s.pet === null, s); }
  ok('…no circle drawn for Find Familiar itself', !(await d.$('#bfx .bfxa[data-sp="Find Familiar"]')));
  // (the keyboard: on a board with no map the "no map yet" note covers the middle tokens, a phase 1 matter of its own)
  await k.focus(owlSel); await k.keyboard.press('Enter'); await k.waitForSelector('#bpop:not([hidden]) #bpamt');
  await k.fill('#bpamt', '1'); await k.click('#bpop [data-act="hp"][data-d="-1"]');
  await d.waitForFunction(s => /0 of 1 HP/.test(document.querySelector(s).getAttribute('aria-label')), owlSel, { timeout: 3000 }).catch(() => {});
  ok('Kestra deals the owl 1 damage from her phone: the DM\'s board shows it at 0 and down', /0 of 1 HP/.test(await d.$eval(owlSel, e => e.getAttribute('aria-label'))) && await d.$eval(owlSel, e => e.classList.contains('down')));
  await k.waitForSelector('#bpop [data-act="dismiss"]'); await k.click('#bpop [data-act="dismiss"]');
  await d.waitForFunction(s => !document.querySelector(s), owlSel, { timeout: 3000 }).catch(() => {});
  ok('Dismiss takes the owl off every board', !(await d.$(owlSel)) && !(await pip.$(owlSel)));
  // quick −1 taps on a slow connection (#1076): each save counts from the one before it, so none is lost
  const slowTaps = async (p, url, n) => { await p.route(url, async r => { await new Promise(z => setTimeout(z, 300)); await r.continue(); });
    for (let i = 0; i < n; i++) await p.click('#bpop [data-n="1"][data-d="-1"]'); };
  { delete owlBody.once; owlBody.summons[0].hp = { max: 20 };   // (a press of its own: with the page's key it would be the first one again, #1207)
    const r = await call(k, '/api/board/fx', owlBody); ok('(set-up) an owl with 20 HP', r.s === 200, r);
    await k.waitForSelector(owlSel); await k.focus(owlSel); await k.keyboard.press('Enter'); await k.waitForSelector('#bpop:not([hidden]) #bpamt');
    await slowTaps(k, '**/api/board/fx', 5);
    ok('five quick taps on −1 with slow saves: the owl goes from 20 to 15', await watch.until(d, s => /15 of 20 HP/.test(document.querySelector(s).getAttribute('aria-label')), owlSel), await d.$eval(owlSel, e => e.getAttribute('aria-label')));
    await k.unroute('**/api/board/fx'); await k.click('#bpop [data-act="dismiss"]'); await d.waitForFunction(s => !document.querySelector(s), owlSel); }
  // Pip's familiar: his Sphinx of Wonder from D&D Beyond, HP on his sheet
  await pip.goto(pip.sheetUrl); await pip.waitForSelector('#vitals'); await pip.evaluate(() => goTab('spells'));
  await unfold('Find Familiar', pip); await pip.click(placeBtn('Find Familiar'));
  await pip.waitForURL(/#place=/); await ready(pip); await pip.waitForSelector('#bfxaimbar .bfxforms');
  ok('Pip\'s forms start with his own "Sphinx of Wonder (yours)", picked', /Sphinx of Wonder \(yours\)/.test(await pip.textContent('#bfxaimbar .chip.on')));
  await pip.click('#bfxaimbar [data-fxact="place"]');
  const sph = '.btok.summon[aria-label^="Sphinx of Wonder"]';
  await pip.waitForSelector(sph, { timeout: 3000 });
  { const s = (await call(d, '/api/board/open', { table: tid })).j.board.tokens.find(x => x.k === 's');
    ok('…a token linked to the D&D Beyond creature (no HP kept on the board)', !!s && s.pet === 24794419 && s.hp === null, s); }
  ok('…its HP read from Pip\'s sheet: 24 of 24', /24 of 24 HP/.test(await pip.$eval(sph, e => e.getAttribute('aria-label'))));
  const sheet2 = await pip.ctx.newPage(); sheet2.errs = []; watch(sheet2, sheet2.errs); await sheet2.goto(pip.sheetUrl); await sheet2.waitForSelector('#vitals');
  await sheet2.evaluate(async () => { const c = DATA.creatures[0]; petSet(c, { hp: 17, temp: 0 }); await pushPlay(); });
  await pip.waitForFunction(s => /17 of 24 HP/.test(document.querySelector(s).getAttribute('aria-label')), sph, { timeout: 3000 }).catch(() => {});
  ok('7 damage to the Sphinx on Pip\'s sheet shows on his board within a second: 17 of 24', /17 of 24 HP/.test(await pip.$eval(sph, e => e.getAttribute('aria-label'))));
  await pip.focus(sph); await pip.keyboard.press('Enter'); await pip.waitForSelector('#bpop:not([hidden]) #bpamt'); await pip.fill('#bpamt', '2'); await pip.click('#bpop [data-act="hp"][data-d="-1"]');
  // the board's change is a play save that goes out after a moment (web/board.js summonHp → playChange): wait for the
  // server to hold it before the reload (#593: under --parallel load the reload read the record before the save)
  await watch.poll(sheet2, async () => { const id = SHEET.character.id, c = DATA.creatures[0];
    const r = await (await fetch('/api/collections/play/records?filter=' + encodeURIComponent('character="' + id + '"'), { headers: { Authorization: SHEET.pb.authStore.token } })).json();
    const pet = r.items && r.items[0] && r.items[0].state.pet; return !!pet && !!pet[c.id] && pet[c.id].hp === 15; }, null, { timeout: 15000 });
  await sheet2.reload(); await sheet2.waitForSelector('#vitals');
  ok('…and 2 more from the board land on his sheet\'s companion (15)', await sheet2.evaluate(() => petState(DATA.creatures[0]).hp) === 15);
  await sheet2.close();
  await slowTaps(pip, '**/api/collections/play/records/**', 5);
  ok('five quick taps on −1 with slow saves: the Sphinx goes from 15 to 10', await watch.until(pip, s => /10 of 24 HP/.test(document.querySelector(s).getAttribute('aria-label')), sph), await pip.$eval(sph, e => e.getAttribute('aria-label')));
  await pip.unroute('**/api/collections/play/records/**'); await pip.click('#bpop [data-act="closepop"]');
  // Spiritual Weapon (Kestra hasn't got it: her sheet concentrates on it, the same address the button makes)
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals'); await k.evaluate(async () => { S.conc = 'Spiritual Weapon'; save(); await pushPlay(); });
  const sw = { c: k.cid, sp: 'Spiritual Weapon', lvl: 2, base: 2, sh: '', ft: 0, origin: 'ranged', conc: true, save: '', dmg: 'force', pets: [] };
  await k.goto(B + '/board/' + tid + '#place=' + encodeURIComponent(JSON.stringify(sw))); await ready(k); await aimbar(); await settled(k);
  await k.click('#bfxaimbar [data-fxact="place"]');
  const swSel = '.btok.summon[aria-label^="Spiritual Weapon"]';
  await d.waitForSelector(swSel, { timeout: 3000 }).catch(() => {});
  ok('Spiritual Weapon puts its token on the DM\'s board (🗡️, no HP)', !!(await d.$(swSel)) && /🗡/.test(await face(d, swSel)) && await d.$eval(swSel, e => e.querySelector('.bhp').hidden));
  await k.goto(k.sheetUrl); await k.waitForSelector('#vitals'); await k.evaluate(() => goTab('spells'));
  await k.waitForSelector('[data-act="concend"]'); await k.click('[data-act="concend"]'); await k.evaluate(() => pushPlay());
  await d.waitForFunction(s => !document.querySelector(s), swSel, { timeout: 5000 }).catch(() => {});
  ok('…losing concentration on the sheet removes it from every board', !(await d.$(swSel)) && !(await pip.$(swSel)));

  // ── Screenshots: the DM's laptop and Kestra's phone, light and dark, with three areas on the board ──
  await k.evaluate(async () => { S.conc = 'Fog Cloud'; save(); await pushPlay(); });
  await k.goto(B + '/board/' + tid + '#place=' + encodeURIComponent(JSON.stringify(fog))); await ready(k); await aimbar(); await settled(k);
  { const c = await centre(k, '.btok[data-id="' + pip.cid + '"]'); await k.touchscreen.tap(c.x, c.y + 60); } await k.click('#bfxaimbar [data-fxact="place"]');
  // #634: wait for Kestra's own aim bar to finish clearing ghost before firing hashchange for Fireball (d's SSE can arrive first)
  await k.waitForSelector('#bfxaimbar', { state: 'detached' });
  await d.waitForSelector('#bfx .bfxa[data-sp="Fog Cloud"]');
  const fire = { c: k.cid, sp: 'Fireball', lvl: 3, base: 3, sh: 'sphere', ft: 20, origin: 'point', conc: false, save: 'dex', dmg: 'fire', inst: true, pets: [] };
  await k.goto(B + '/board/' + tid + '#place=' + encodeURIComponent(JSON.stringify(fire))); await ready(k); await aimbar(); await settled(k);
  { const g = await centre(k, gob); await k.touchscreen.tap(g.x, g.y + 60); } await k.click('#bfxaimbar [data-fxact="place"]');
  await d.waitForSelector('#bfx .bfxa[data-sp="Fireball"]');
  const cone = { c: k.cid, sp: 'Burning Hands', lvl: 1, base: 1, sh: 'cone', ft: 15, origin: 'self', conc: false, save: 'dex', dmg: 'fire', pets: [] };
  const shots = [];
  for (const scheme of ['light', 'dark']) {
    await d.setViewportSize({ width: 1280, height: 800 }); await d.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await d.reload(); await ready(d); await d.waitForSelector('#bfx .bfxa'); await settled(d);
    { const f = watch.shot('boardfx-dm-1280-' + scheme + '.png'); await d.screenshot({ path: f }); shots.push(f); }
    await k.setViewportSize({ width: 390, height: 844 }); await k.evaluate(m => localStorage.setItem('dt-mode', m), scheme);
    await k.goto(B + '/board/' + tid + '#place=' + encodeURIComponent(JSON.stringify(cone))); await k.reload(); await ready(k); await aimbar(); await settled(k);
    { const g = await centre(k, gob); await k.touchscreen.tap(g.x, g.y + 60); } await settled(k);
    { const f = watch.shot('boardfx-phone-390-aim-' + scheme + '.png'); await k.screenshot({ path: f }); shots.push(f); }
    await k.click('#bfxaimbar [data-fxact="cancel"]');
  }
  console.log('screenshots: ' + shots.join(' '));
  ok('Cancel leaves the board as it was (no Burning Hands placed)', !(await fxOf(d)).some(x => x.sp === 'Burning Hands'));

  for (const [n, p] of [['DM', d], ['Kestra', k], ['Pip', pip]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
