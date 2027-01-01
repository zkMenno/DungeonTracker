// The map board in a fight (#239; web/board.js turn mode, web/board-anim.js the animations; spec: the project doc
// claude/map-mode-spec.md, Movement › Turn mode and Board animations). Why: at the table the board has to show where the
// active token can go, move it with one tap, ask before a move past its speed instead of refusing it (Menno 19 Nov: map
// mode is for fun and guidance, the DM and the players stay flexible), tell the table when someone went further, and
// make hits, damage, natural 20s and 1s and a new turn feel like something happened, without ever being in the way.
// Pip's player (a phone, touch), Corwin's player (a laptop) and the DM (a laptop) sit at a code table with a fight: one
// goblin (AC 15, 7 HP). The DM places the three tokens through the board's route and starts the turn order on Pip.
//   • Every board shows Pip's reach (walk 6 squares, then the red Dash band); Pip's phone says "Your move: 6 squares",
//     Corwin's "Pip can move 6 squares". Pip taps a square 4 away: the token goes there. A tap 4 further asks "Dash?";
//     Cancel moves nothing; Dash moves it. 3 past Dash asks "Move anyway?"; yes moves it, and every board says "Pip moved
//     2 squares past their speed" (the server marks it in the history).
//   • Pip attacks the goblin with a typed natural 20 (#248's own dice and target): the DM's and Corwin's boards draw the
//     line, HIT and the gold burst; the damage roll floats "−5" over the goblin. A tap ends the flourishes at once.
//   • Pip takes 3 from the token pop: "−3" floats and the HP bar drains (300 ms). The DM downs the goblin: it tilts in
//     300 ms. The turn moves to Corwin: his ring pulses twice.
//   • Reduced motion (Corwin's laptop switched to it): a natural 1 at the goblin shows MISS fading in place, no line, no
//     shake. Pip's Quick choice on his sheet makes his board's token slide 180 ms.
// Screenshots: laptop 1280 × 800 and phone 390 × 844, light and dark, with the reach, the Dash question and a HIT.
// Run: node tools/test/web/e2e-board-turns.js [server URL], or through bash tools/verify.sh e2e-board-turns.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // #525: what a table record's realtime events carry (the keys of e.record per message on a tables/<id> topic)
  const rtSpy = () => { window.__rt = []; const add = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function (topic, f, o) { if (/^tables\//.test(topic)) add.call(this, topic, e => { try { window.__rt.push(Object.keys(JSON.parse(e.data).record || {}).sort().join()); } catch (_) {} }, o); return add.call(this, topic, f, o); }; };
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    await ctx.addInitScript(rtSpy);
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx; p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const player = async (email, link, view, touch) => {
    const p = await make(email, view, touch);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.ddb = await p.evaluate(() => DATA.id); return p;
  };
  const a = await player('bt1' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000002', { width: 390, height: 844 }, true);   // Pip, phone
  const h = await player('bt2' + t + '@example.test', 'https://www.dndbeyond.com/characters/900000001', { width: 1280, height: 800 });       // Corwin, laptop
  const d = await make('btd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Fight night at Thornwall Keep'); await d.click('#dmmakego');   // a long name: #861's one-line check
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  }
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('both players are at the DM\'s table', !!tid && await h.evaluate(id => SR.table && SR.table.id === id, tid), tid);
  // Pip's sheet: Roll animations Quick (☰ → Roll animations keeps it in <pack>-ui-<id>); the board follows it
  await a.evaluate(() => { ui.rollSpeed = 'quick'; saveUi(); });

  const { call } = watch;
  const fight = { types: { gob1: { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, kind: 'Small humanoid (goblinoid)', atk: [] } }, copies: [{ id: 'gobc1', t: 'gob1', name: 'Goblin 1', max: 7, hp: 7, cond: [] }], num: { gob1: 1 } };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  ok('the DM places Pip, Corwin and the goblin', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 2, y: 2, sp: 6 }, { k: 'c', id: h.cid, x: 6, y: 2, sp: 6 }, { k: 'f', id: 'gobc1', x: 30, y: 2, sz: 1, sp: 6 }] })).s === 200);
  const since = Date.now() - 1000, turnsAt = (cur, round = 1) => ({ since, round, cur, list: [{ n: 'Pip', t: 18, c: a.cid }, { n: 'Corwin', t: 12, c: h.cid }, { n: 'Goblin 1', t: 9 }] });
  let turns = turnsAt(0);
  ok('the DM starts the turn order on Pip', (await call(d, '/api/tables/turns', { table: tid, turns })).s === 200);

  // every board records what its animations layer adds (it's gone again within a second) and what the board animates
  const record = p => p.evaluate(() => { window.__add = [];
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.className && __add.push({ c: String(n.className), t: n.textContent || '' })))).observe(document.querySelector('#bfxtop'), { childList: true });
    window.__anim = []; const o = Element.prototype.animate;
    Element.prototype.animate = function (k, opt) { __anim.push({ c: String(this.className || ''), id: this.dataset ? this.dataset.id || '' : '', props: Object.keys((Array.isArray(k) ? k[1] || k[0] : k) || {}).filter(x => x !== 'offset' && x !== 'easing') }); return o.call(this, k, opt); }; });
  const open = async p => { await p.goto(B + '/board/' + tid); await p.waitForSelector('#bbar'); await p.waitForFunction(() => document.body.classList.contains('ready')); await record(p); };
  for (const p of [a, h, d]) await open(p);
  const boardOf = async () => (await call(d, '/api/board/open', { table: tid })).j.board;
  const at = async id => (await boardOf()).tokens.find(x => x.id === id);
  // the board moves a token on screen before the server has it (#341/#351 run: the check read the server a moment too
  // soon): wait for the server's board, a state, not a fixed wait
  const onServer = (id, k, v) => watch.poll(d, async ([t, id, k, v]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch('/api/board/open', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ table: t }) });
    const x = ((await r.json()).board.tokens || []).find(z => z.id === id); return !!x && x[k] === v; }, [tid, id, k, v], { timeout: 5000, every: 250 });
  // a square's centre on a page's screen (the board's own geometry and view)
  const tapSq = async (p, x, y) => { const s = await p.evaluate(([x, y]) => { const w = BOARD.geom.sqToWorld(x + 0.5, y + 0.5), v = BOARD.view.get(); return { x: w.x * v.z + v.x, y: w.y * v.z + v.y }; }, [x, y]);
    await p.mouse.click(s.x, s.y); };
  // #861: which of `others` the box of `sel` overlaps on a page (none shown: skipped)
  const overlaps = (p, sel, others) => p.evaluate(([sel, others]) => { const box = s => { const e = document.querySelector(s); if (!e || e.hidden) return null; const q = e.getBoundingClientRect(); return q.width ? q : null; };
    const A = box(sel); if (!A) return ['(no ' + sel + ')']; return others.filter(s => { const o = box(s); return o && A.left < o.right && o.left < A.right && A.top < o.bottom && o.top < A.bottom; }); }, [sel, others]);
  // a drag of a token to a square: past the drawn reach a move takes a drag (a tap there is never a move).
  // The press starts on the token as drawn on screen (#434): its own box once nothing on it or the world is sliding
  // (.slide, .glide: a late board update or the follow view can still be moving it), not where the state says it
  // will end up, so the press can't land beside it and pan the map instead.
  const dragTo = async (p, id, x, y) => {
    await watch.until(p, id => { const el = document.querySelector('.btok[data-id="' + id + '"]'), w = document.querySelector('#bworld');
      return !!el && !el.classList.contains('slide') && !(w && w.classList.contains('glide'))
        && !document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target && (a.effect.target === el || a.effect.target === w)); }, id, 5000);
    const s = await p.evaluate(([id, x, y]) => { const t = BOARD.state().tokens.find(t => t.id === id), v = BOARD.view.get(), sq = BOARD.geom.sq * v.z,
      r = document.querySelector('.btok[data-id="' + id + '"]').getBoundingClientRect(), from = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      return { from, to: { x: from.x + (x - t.x) * sq, y: from.y + (y - t.y) * sq } }; }, [id, x, y]);
    await p.mouse.move(s.from.x, s.from.y); await p.mouse.down(); await p.mouse.move((s.from.x + s.to.x) / 2, (s.from.y + s.to.y) / 2, { steps: 5 }); await p.mouse.move(s.to.x, s.to.y, { steps: 5 }); await p.mouse.up(); };

  // ── The reach, on every board ──
  await a.waitForSelector('#bfx .breach:not([hidden]) .bwalk');
  const reach = await a.evaluate(() => { const w = document.querySelector('#bfx .bwalk'), dsh = document.querySelector('#bfx .bdash'); return { w: parseFloat(w.style.width), d: parseFloat(dsh.style.width), dHidden: dsh.hidden, sq: BOARD.geom.sq, label: dsh.textContent }; });
  ok('Pip\'s turn: his reach shows, 6 squares each way (13 across), the Dash band to 12 (25 across), labelled Dash', reach.w === 13 * reach.sq && reach.d === 25 * reach.sq && !reach.dHidden && /Dash/.test(reach.label), reach);
  ok('…Pip\'s phone says "Your move: 6 squares"', (await a.textContent('#bmove')) === 'Your move: 6 squares');
  await h.waitForSelector('#bfx .breach:not([hidden]) .bwalk');
  ok('…Corwin\'s board shows it too, and "Pip can move 6 squares"', /can move 6 squares/.test(await h.textContent('#bmove')), await h.textContent('#bmove'));
  ok('…and the DM\'s', await d.isVisible('#bfx .bwalk'));
  ok('the reach takes no taps (it lies in #bfx)', (await a.$eval('#bfx .breach', e => getComputedStyle(e).pointerEvents)) === 'none');

  // ── #860: while a build or mark tool, a flyout or the menu is open, a click on the map is for that, never a move ──
  // (the #857 audit: the DM drawing walls on Pip's turn moved Pip, twice). Every square here is inside Pip's walk.
  {
    const pipAt = () => d.evaluate(id => { const t = BOARD.state().tokens.find(t => t.id === id); return t.x + ',' + t.y; }, a.cid);
    await watch.tool(d, '#bwallbtn'); await d.waitForSelector('#bwtools [data-wact="tool"][data-v="wall"][aria-pressed="true"]');
    for (const [x, y] of [[3, 4], [5, 4], [5, 6]]) await tapSq(d, x, y);
    await d.keyboard.press('Enter'); await d.click('#bwtools [data-wact="finish"]').catch(() => {});
    ok('#860: Walls on, three clicks inside Pip\'s reach and Enter: Pip stays put', await pipAt() === '2,2', await pipAt());
    await tapSq(d, 4, 5);
    ok('…one more click with the Walls row still open: Pip stays', await pipAt() === '2,2', await pipAt());
    await d.click('#bwallbtn').catch(async () => { await watch.tool(d, '#bwallbtn'); });
    await d.waitForSelector('#bwtools', { state: 'hidden' });
    await watch.tool(d, '#bdrawbtn'); await d.waitForSelector('#bdtools:not([hidden])');
    await tapSq(d, 3, 3);
    ok('…the Marks row open (no tool picked): a click doesn\'t move Pip', await pipAt() === '2,2', await pipAt());
    await d.click('#bdtools [data-dact="done"]'); await d.waitForSelector('#bdtools', { state: 'hidden' });
    await d.click('.brg[data-g="view"] .brgb'); await d.waitForSelector('#bfly-view:not([hidden])');
    await tapSq(d, 3, 3);
    ok('…a click that closes the View flyout doesn\'t move Pip', await pipAt() === '2,2' && await d.isHidden('#bfly-view'), await pipAt());
    { const s = await d.evaluate(() => { const w = BOARD.geom.sqToWorld(8.5, 8.5), v = BOARD.view.get(); return { x: w.x * v.z + v.x, y: w.y * v.z + v.y }; });
      await d.mouse.click(s.x, s.y, { button: 'right' }); }
    await d.waitForSelector('#bctx');
    await tapSq(d, 3, 3);
    ok('…a click that closes the right-click menu doesn\'t move Pip', await pipAt() === '2,2' && !(await d.$('#bctx')), await pipAt());
    ok('…and the server still has Pip at (2, 2)', (await at(a.cid)).y === 2 && (await at(a.cid)).x === 2, await at(a.cid));
  }

  // ── Tap to move; past the walk: "Dash?"; past Dash: "Move anyway?" (down the phone's screen, zoomed out to see it) ──
  await watch.tool(a, '#bfollow'); for (let i = 0; i < 4; i++) await a.keyboard.press('-');
  await tapSq(a, 2, 6);
  await a.waitForFunction(id => BOARD.state().tokens.find(t => t.id === id).y === 6, a.cid, { timeout: 5000 }).catch(() => {}); await onServer(a.cid, 'y', 6);
  ok('a tap 4 squares away moves Pip there (server)', (await at(a.cid)).y === 6, await at(a.cid));
  await a.waitForFunction(() => /2 squares/.test(document.querySelector('#bmove').textContent), null, { timeout: 3000 }).catch(() => {});
  ok('…"Your move: 2 squares" left', (await a.textContent('#bmove')) === 'Your move: 2 squares');
  await tapSq(a, 2, 10);
  await a.waitForSelector('#bask:not([hidden])');
  ok('4 more is past his walk: the board asks "Dash?" first and moves nothing yet', /Dash to go up to twice/.test(await a.textContent('#basktext')) && (await a.textContent('#baskyes')) === 'Dash' && (await at(a.cid)).y === 6);
  ok('…the square it would go to is marked', await a.isVisible('#bfx .baskto'));
  await a.click('#bask [data-act="askno"]');
  ok('Cancel: the question goes and Pip stays', await a.isHidden('#bask') && (await at(a.cid)).y === 6 && await a.isHidden('#bfx .baskto'));
  await tapSq(a, 2, 10); await a.waitForSelector('#bask:not([hidden])');
  // a screenshot of the question (phone, this device's dark look), once it has faded in
  await a.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running') && getComputedStyle(document.querySelector('#bask')).opacity === '1');
  { const f = watch.shot('board-turns-ask-phone-390-dark.png'); await a.screenshot({ path: f }); }
  await a.click('#baskyes');
  await a.waitForFunction(id => BOARD.state().tokens.find(t => t.id === id).y === 10, a.cid, { timeout: 5000 }).catch(() => {}); await onServer(a.cid, 'y', 10);
  ok('Dash: Pip goes 4 further (8 of 12 squares)', (await at(a.cid)).y === 10 && (await boardOf()).turn.used[a.cid] === 8, (await boardOf()).turn);
  await a.waitForFunction(() => /dashing/.test(document.querySelector('#bmove').textContent), null, { timeout: 3000 }).catch(() => {});
  ok('…"Your move: 4 squares (dashing)"', (await a.textContent('#bmove')) === 'Your move: 4 squares (dashing)');
  await tapSq(a, 2, 16);
  ok('a tap outside the drawn reach asks nothing and moves nothing', await a.isHidden('#bask') && (await at(a.cid)).y === 10);
  await dragTo(a, a.cid, 2, 16); await a.waitForSelector('#bask:not([hidden])');
  ok('a drag 6 more is 2 past even Dash: "Move anyway?", saying the table will see it', /2 squares past Pip/.test(await a.textContent('#basktext')) && (await a.textContent('#baskyes')) === 'Move anyway');
  await a.click('#baskyes');
  await a.waitForFunction(id => BOARD.state().tokens.find(t => t.id === id).y === 16, a.cid, { timeout: 5000 }).catch(() => {}); await onServer(a.cid, 'y', 16);
  const bo = (await call(d, '/api/collections/boards/records/' + (await boardOf()).id)).j;   // the record: its history
  ok('…yes moves him, and the server\'s history says 2 squares past', (await at(a.cid)).y === 16 && (bo.hist && bo.hist.lu || {}).o === 2, bo.hist);   // the history's last entry (the lists stay on the server: #329)
  for (const [n, p] of [['Pip', a], ['Corwin', h], ['the DM', d]]) {
    await p.waitForFunction(() => /moved 2 squares past their speed/.test(document.querySelector('#btoasts').textContent), null, { timeout: 3000 }).catch(() => {});
    ok('…' + n + '\'s board says "Pip moved 2 squares past their speed"', /Pip[^"]* moved 2 squares past their speed/.test(await p.textContent('#btoasts')), await p.textContent('#btoasts'));
  }
  ok('the reach is gone once nothing is left', await a.evaluate(() => { const w = document.querySelector('#bfx .bwalk'); return parseFloat(w.style.width) === BOARD.geom.sq; }));

  // ── An attack aimed at the goblin: a typed natural 20 (#248) ──
  // the goblin next to Pip first (the DM moves anyone, however far)
  ok('the DM puts the goblin beside Pip', (await call(d, '/api/board/move', { table: tid, id: 'gobc1', x: 3, y: 16 })).s === 200);
  for (const p of [a, h, d]) await p.waitForFunction(() => BOARD.state().tokens.find(t => t.id === 'gobc1').y === 16, null, { timeout: 3000 }).catch(() => {});
  for (const p of [h, d]) await p.evaluate(() => { __add.length = 0; });
  const atk = await call(a, '/api/roll', { table: tid, character: a.cid, dice: [{ n: 1, s: 20 }], mod: 3, kind: 'attack', to: 'table', label: 'Shortsword', target: 'gobc1', own: { vals: [[20]] } });
  ok('Pip\'s attack goes to the table and hits (server)', atk.s === 200 && atk.j.hit === true, atk.j);
  for (const [n, p] of [['Corwin', h], ['the DM', d]]) {
    await p.waitForFunction(() => __add.some(x => /bfxword hit/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
    const add = await p.evaluate(() => __add);
    ok('…' + n + '\'s board draws the line, HIT and the gold burst of a natural 20', add.some(x => /bfxline/.test(x.c)) && add.some(x => /bfxword hit/.test(x.c) && x.t === 'HIT') && add.some(x => /bfxring gold/.test(x.c)), add);
  }
  // a picture of the HIT on the laptop (animations paused while it shows)
  { await h.click('#bstage', { position: { x: 5, y: 300 } });
    ok('a tap on the map far outside the reach moves nothing and asks nothing', await h.isHidden('#bask') && (await at(a.cid)).y === 16);
    await h.keyboard.press('0');   // Fit: everyone on screen
    await h.evaluate(() => { __add.length = 0; });
    const atk2 = await call(a, '/api/roll', { table: tid, character: a.cid, dice: [{ n: 1, s: 20 }], mod: 3, kind: 'attack', to: 'table', label: 'Shortsword', target: 'gobc1', own: { vals: [[14]] } });
    await h.waitForSelector('#bfxtop .bfxword.hit', { timeout: 4000 }).catch(() => {});
    await h.evaluate(() => document.getAnimations().forEach(x => { x.currentTime = Math.min(400, x.effect.getComputedTiming().endTime - 1); x.pause(); }));
    const f = watch.shot('board-turns-hit-1280-light.png'); await h.screenshot({ path: f });
    await h.mouse.click(5, 300);   // a tap finishes every flourish
    await h.waitForFunction(() => !document.querySelector('#bfxtop').children.length, null, { timeout: 2000 }).catch(() => {});
    ok('a tap ends every flourish at once (nothing waits for them)', (await h.evaluate(() => document.querySelector('#bfxtop').children.length)) === 0);
    ok('(the second attack, a 14 + 3, hit too)', atk2.j && atk2.j.hit === true, atk2.j); }
  for (const p of [h, d]) await p.evaluate(() => { __add.length = 0; });
  const dmg = await call(a, '/api/roll', { table: tid, character: a.cid, dice: [{ n: 1, s: 6 }], mod: 3, kind: 'damage', to: 'table', label: 'Shortsword', of: atk.j.id, own: { vals: [[2]] } });
  ok('the damage roll of that hit goes to the table', dmg.s === 200, dmg.j);
  await h.waitForFunction(() => __add.some(x => /bfxnum/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
  ok('…"−5" floats over the goblin on Corwin\'s board', (await h.evaluate(() => __add.filter(x => /bfxnum/.test(x.c)).map(x => x.t))).includes('−5'), await h.evaluate(() => __add));

  // ── HP: Pip takes 3 from his own pop: a float, and the bar drains in 300 ms ──
  await a.evaluate(() => { __add.length = 0; });
  ok('Pip\'s HP bar drains over 300 ms', (await a.$eval('.btok[data-id="' + a.cid + '"] .bhp i', e => getComputedStyle(e).transitionDuration)) === '0.3s');
  const pb = await a.$eval('.btok[data-id="' + a.cid + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await a.mouse.click(pb.x, pb.y); await a.waitForSelector('#bpop:not([hidden]) #bpamt');
  await a.fill('#bpamt', '3'); await a.click('#bpop [data-act="hp"][data-d="-1"]'); await a.click('#bpop [data-act="closepop"]');
  await a.waitForFunction(() => __add.some(x => /bfxnum/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
  ok('…"−3" floats over Pip', (await a.evaluate(() => __add.filter(x => /bfxnum/.test(x.c)).map(x => x.t))).includes('−3'), await a.evaluate(() => __add));

  // ── The DM downs the goblin: it tilts into it in 300 ms ──
  const gface = '.btok[data-id="gobc1"] .bface';
  ok('a token going down tilts over 300 ms', (await d.$eval(gface, e => getComputedStyle(e).transitionDuration)).startsWith('0.3s'));
  const fr = await call(d, '/api/foes/fight?table=' + tid);
  const f2 = JSON.parse(JSON.stringify(fight)); f2.copies[0].hp = 0;
  ok('the DM saves the goblin at 0 HP', (await call(d, '/api/foes/fight', { table: tid, fight: f2, v: fr.j && fr.j.v })).s === 200);
  await h.waitForFunction(() => document.querySelector('.btok[data-id="gobc1"]').classList.contains('down'), null, { timeout: 4000 }).catch(() => {});
  ok('…Corwin\'s board shows it down', await h.$eval('.btok[data-id="gobc1"]', e => e.classList.contains('down')));

  // ── The turn moves to Corwin: his ring pulses twice, Pip's reach goes ──
  for (const p of [a, h]) await p.evaluate(() => { __add.length = 0; __anim.length = 0; });
  turns = turnsAt(1); await call(d, '/api/tables/turns', { table: tid, turns });
  await a.waitForFunction(() => __add.some(x => /bfxring/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
  ok('Corwin\'s turn: his ring pulses (two runs of one animation)', (await a.evaluate(() => __add.some(x => x.c === 'bfxe bfxring'))), await a.evaluate(() => __add));
  ok('…and Corwin\'s reach shows ("Corwin can move 6 squares" on Pip\'s phone)', /Corwin.* can move 6 squares/.test(await a.textContent('#bmove')), await a.textContent('#bmove'));
  { const keys = [...new Set(await a.evaluate(() => window.__rt))];
    ok('#525: the turn change reaches Pip\'s board with only the table\'s id, name and turns', keys.length > 0 && keys.every(k => k === 'id,name,turns'), keys); }

  // ── Reduced motion (Corwin's laptop): a natural 1 shows MISS fading in place, no line, no shake ──
  await h.emulateMedia({ reducedMotion: 'reduce' });
  for (const p of [a, h]) await p.evaluate(() => { __add.length = 0; __anim.length = 0; });
  turns = turnsAt(0, 2); await call(d, '/api/tables/turns', { table: tid, turns });
  // #861: "Your turn!" on Pip's phone (390) leaves ← Home, Undo and Full screen free; the title card stays off them and the rail
  await a.waitForSelector('#turnalert', { timeout: 5000 }).catch(() => {});
  { const o = await overlaps(a, '#turnalert', ['.bback', '#bundo', '.bfs', '#bbar']);
    ok('#861: "Your turn!" on Pip\'s phone covers none of ← Home, Undo, Full screen or the rail', !o.length, o); }
  { const o = await overlaps(a, '.btitle', ['.bback', '#bundo', '#bredo', '.bfs', '#bbar']);
    ok('…and the title card with the turn line ("Your move") covers none of them either (390, in a fight)', !o.length && await a.isVisible('#bmove'), o); }
  await a.click('#turnalert .x').catch(() => {});
  const f3 = JSON.parse(JSON.stringify(fight)); f3.copies[0].hp = 7;
  const fr2 = await call(d, '/api/foes/fight?table=' + tid); await call(d, '/api/foes/fight', { table: tid, fight: f3, v: fr2.j && fr2.j.v });
  await h.waitForFunction(() => !document.querySelector('.btok[data-id="gobc1"]').classList.contains('down'), null, { timeout: 4000 }).catch(() => {});
  for (const p of [a, h]) await p.evaluate(() => { __add.length = 0; __anim.length = 0; });
  const miss = await call(a, '/api/roll', { table: tid, character: a.cid, dice: [{ n: 1, s: 20 }], mod: 3, kind: 'attack', to: 'table', label: 'Shortsword', target: 'gobc1', own: { vals: [[1]] } });
  ok('Pip\'s natural 1 at the goblin misses (server)', miss.s === 200 && miss.j.hit === false, miss.j);
  await h.waitForFunction(() => __add.some(x => /bfxword miss/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
  const rm = await h.evaluate(() => ({ add: __add, anim: __anim }));
  ok('reduced motion: MISS shows, with no line and no shake', rm.add.some(x => /bfxword miss/.test(x.c) && x.t === 'MISS') && !rm.add.some(x => /bfxline/.test(x.c)) && !rm.anim.some(x => /btok/.test(x.c)), rm);
  ok('…MISS only fades (opacity, no transform)', rm.anim.filter(x => /bfxword/.test(x.c)).every(x => x.props.length === 1 && x.props[0] === 'opacity'), rm.anim);
  await a.waitForFunction(() => __anim.some(x => /btok/.test(x.c)), null, { timeout: 4000 }).catch(() => {});
  ok('…while Pip\'s board (full motion) shakes his token with translate only', (await a.evaluate(() => __anim.filter(x => /btok/.test(x.c)).map(x => x.props.join())))[0] === 'translate', await a.evaluate(() => __anim));
  ok('Pip\'s Quick choice on his sheet: his board slides tokens in 180 ms', (await a.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--b-slide').trim())) === '180ms' && (await a.evaluate(() => BOARD.motion().speed)) === 'quick');
  ok('…Corwin kept Normal: 250 ms', (await h.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--b-slide').trim())) === '250ms');

  // ── The DM is never asked: a tap anywhere moves the active token ──
  await d.keyboard.press('0'); await tapSq(d, 12, 9);
  await d.waitForFunction(id => BOARD.state().tokens.find(t => t.id === id).x === 12, a.cid, { timeout: 5000 }).catch(() => {}); await onServer(a.cid, 'x', 12);
  ok('the DM taps a square past Pip\'s speed: no question, Pip goes there', await d.isHidden('#bask') && (await at(a.cid)).x === 12);

  // ── #861 (M5, M6): the phone's top bar at 320 × 568 and the rail behind a token's sheet (320, and 844 × 390) ──
  await a.setViewportSize({ width: 320, height: 568 }); await a.keyboard.press('0');
  { const n = await a.$eval('#bname', e => ({ h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight), w: e.getBoundingClientRect().width, cut: e.scrollWidth > e.clientWidth }));
    ok('#861: at 320 the long table name stays on one line, cut short (not one letter per line)', n.h < n.lh * 1.5 && n.w > 120 && n.cut, n); }
  { const o = await overlaps(a, '.btitle', ['.bback', '#bundo', '#bredo', '.bfs', '#bbar']);
    ok('…and its card covers none of ← Home, Undo, Redo, Full screen or the rail', !o.length, o); }
  // (the break-ui pass: offline, "Reconnecting…" joins the row; Full screen went off the right edge at 320)
  await a.context().setOffline(true); await a.waitForSelector('#bconn:not([hidden])', { timeout: 30000 }).catch(() => {});
  { const r = await a.evaluate(() => { const fs = document.querySelector('.bfs').getBoundingClientRect(), c = document.querySelector('#bconn').getBoundingClientRect(), h = document.querySelector('.bback').getBoundingClientRect();
      return { fsIn: fs.right <= innerWidth && fs.width >= 44, chip: c.width > 0 && c.right <= fs.left && c.left >= h.right, back: h.width > 60 }; });
    ok('…offline at 320: ← Home, "Reconnecting…" and Full screen all fit on the row (Undo and Redo, which can\'t work offline, step out)', r.fsIn && r.chip && r.back, r); }
  await a.context().setOffline(false); await a.waitForSelector('#bconn', { state: 'hidden', timeout: 30000 }).catch(() => {});
  const railOverSheet = async () => { await a.waitForFunction(() => getComputedStyle(document.querySelector('#bpop')).opacity === '1' && !document.getAnimations().some(x => x.playState === 'running'), null, { timeout: 3000 }).catch(() => {});
    return a.evaluate(() => { const r = document.querySelector('#bpop').getBoundingClientRect(), e = document.elementFromPoint(r.left + 30, r.top + 40); return e && e.closest('#bbar') ? 'the rail' : e && e.closest('#bpop') ? '' : String(e && e.className); }); };
  for (const [w, h2] of [[320, 568], [844, 390]]) {
    await a.setViewportSize({ width: w, height: h2 });
    // the turned phone's own view first (#1171), then the whole map; the tap below needs the map to stand still
    await a.waitForFunction(x => innerWidth === x, w); await a.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); await a.keyboard.press('0');
    // #955: the DM's move to x 12 reaches Pip's own board late under load (live, or in the re-read after he comes back
    // online) and slides his token there: the centre read mid-slide sent the click to the empty board. Read it once
    // his board has the move and the slide is over.
    await a.waitForFunction(id => { const t = BOARD.state().tokens.find(x => x.id === id), e = document.querySelector('.btok[data-id="' + id + '"]');
      if (!t || t.x !== 12 || !e || e.getAnimations().some(x => x instanceof CSSTransition)) return false;
      const r = e.getBoundingClientRect(), k = [r.left, r.top, r.width].join(), n = window.__still && window.__still.k === k ? window.__still.n + 1 : 0; window.__still = { k, n }; return n >= 10; }, a.cid);   // (the same place ten frames long)
    const pt = await a.$eval('.btok[data-id="' + a.cid + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await a.mouse.click(pt.x, pt.y); await a.waitForSelector(w > h2 ? '#bpop.side:not([hidden])' : '#bpop.sheet:not([hidden])');   // (held sideways the card stands on the right, #1171)
    const top = await railOverSheet();
    ok('#861: ' + w + ' × ' + h2 + ': Pip\'s sheet open, its name and HP are on top (the rail steps back)', top === '', top);
    await a.click('#bpop [data-act="closepop"]'); await a.waitForSelector('#bpop', { state: 'hidden' }).catch(() => {});
  }

  // ── Screenshots: the reach on laptop and phone, light and dark ──
  turns = turnsAt(1, 2); await call(d, '/api/tables/turns', { table: tid, turns });
  const shots = [];
  for (const [p, name, size] of [[h, '1280', { width: 1280, height: 800 }], [a, 'phone-390', { width: 390, height: 844 }]]) {
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    for (const scheme of ['light', 'dark']) {
      await p.setViewportSize(size); await p.evaluate(m => localStorage.setItem('dt-mode', m), scheme); await p.reload(); await p.waitForFunction(() => document.body.classList.contains('ready'));
      await p.waitForSelector('#bfx .breach:not([hidden]) .bwalk'); await p.keyboard.press('0');
      await p.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'));
      const f = watch.shot('board-turns-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f);
    }
  }
  console.log('screenshots: ' + shots.join(' '));

  for (const [n, p] of [['DM', d], ['Pip', a], ['Corwin', h]]) ok('no script errors or CSP blocks (' + n + ')', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; process.exit(1); });
