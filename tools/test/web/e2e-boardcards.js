// Cards on the map in the browser (#697, for #679 and #689; spec: project doc claude/canvas-cards-spec.md). Why each
// check: the DM puts notes, NPC portraits and handouts on the map, hidden until shown; a player must see a shown card
// within 2 s and never a hidden one, read it full screen on a phone, and never meet the card's text as HTML (R4).
// So: in Edit map the DM's menu on the empty map adds a note and an NPC card (hidden); Show (by keyboard and by mouse),
// Hide and Remove work from the card's menu, and ↶ brings a removed card back (shown again if it was); Pip's player on a
// 390 px phone sees a shown card within 2 s and never the hidden one; a tap opens the card, at 320 px the viewer fits,
// Escape closes it and focus is back on the map; a note with <img onerror> is refused and one holding &lt;img onerror&gt; shows as typed; a handout card opens
// the handout itself.
// Code: web/board-cards.js, web/board.js (the #bcards layer, menuFor's `also`, the mount), web/board-bar.js (an item's
// help line), web/board-handouts.js (open), web/board.css. Server: server/pb_hooks/board_cards.pb.js (boardcardstest).
// Screenshots: boardcards-*.png in $OUT (the DM at 1280, Pip at 390 and the viewer at 320, light and dark).
// Run: node tools/test/web/e2e-boardcards.js [server URL], or through bash tools/verify.sh e2e-boardcards.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok, call } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const opts = o => Object.assign({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' }, o);
  const make = async (email, o) => { const ctx = await b.newContext(opts(o)); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); await watch.signUp(p, B, email); return p; };
  const a = await make('bc1' + t + '@example.test', PHONE);   // Pip's player
  await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
  const d = await make('bcd' + t + '@example.test');
  const code = await watch.codeTable(d, 'Card night');
  const tid = await watch.joinCode(a, code);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);
  const SECRET = 'SECRET-697';
  const npc = ((await call(d, '/api/npcs', { name: 'Mara Ironfoot', shown: 'A stout dwarf behind the bar', notes: SECRET + ' knows where the map is', art: 'tok:npcs/innkeeper' })).j || {}).npc || {};
  ok('the DM has an NPC', !!npc.id, npc);
  const open = async (ctx, view) => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); if (view) await p.setViewportSize(view);
    await p.goto(B + '/board/' + tid); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 15000 }); return p; };
  const db = await open(d.context()), ap = await open(a.context());
  const shots = [];
  const shoot = async (p, name) => { await p.waitForFunction(() => [...document.querySelectorAll('.bhoview:not([hidden])')].every(v => getComputedStyle(v).opacity === '1'));   // (the viewer's fade-in done)
    for (const scheme of ['light', 'dark']) { await p.emulateMedia({ colorScheme: scheme }); const f = watch.shot('boardcards-' + name + '-' + scheme + '.png'); await p.screenshot({ path: f }); shots.push(f); } await p.emulateMedia({ colorScheme: 'light' }); };
  const until = (p, fn, arg, ms) => watch.until(p, fn, arg, ms || 8000);
  const centre = p => p.evaluate(() => window.BOARD.view.set({ cx: 0, cy: 0, sx: 420, sy: 380, z: 0.6 }));
  const scr = (p, wx, wy) => p.evaluate(([x, y]) => window.BOARD.geom.toScreen(x, y), [wx, wy]);
  const menu = p => p.evaluate(() => { const m = document.querySelector('#bctx'); return m ? { title: m.querySelector('.bctxh').textContent, items: [...m.querySelectorAll('.bctxi')].map(x => x.firstChild.textContent), help: [...m.querySelectorAll('.bctxsub')].map(x => x.textContent) } : null; });
  const right = async (p, at) => { await p.mouse.click(at.x, at.y, { button: 'right' }); await p.waitForSelector('#bctx', { timeout: 3000 }).catch(() => {}); return menu(p); };
  const pickItem = async (p, text) => { await p.click('#bctx .bctxi >> text="' + text + '"'); };
  const card = (p, kind) => p.evaluate(k => { const el = document.querySelector('#bcards .bcard.' + k); if (!el) return null; const r = el.getBoundingClientRect();
    return { id: el.dataset.id, hid: el.classList.contains('hid'), text: el.textContent, imgs: el.querySelectorAll('img').length, x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(40, r.height / 2) }; }, kind);
  const list = async () => ((await call(a, '/api/collections/board_cards/records?perPage=100')).j || {}).items || [];

  // ── The DM adds a note and an NPC card in Edit map: both hidden ──
  await centre(db);
  let m = await right(db, await scr(db, 0, 0));
  ok('outside Edit map the empty map\'s menu adds no card', !!m && !m.items.some(x => /^Add /.test(x)), m);
  await db.keyboard.press('Escape');
  await db.evaluate(() => { window.DT_EDIT_IDLE = 600000; });   // Edit map stays on for the whole test
  await watch.tool(db, '#bcoverbtn'); await until(db, () => document.body.classList.contains('editmap')); await centre(db);
  m = await right(db, await scr(db, 0, 0));
  ok('in Edit map the empty map\'s menu adds a note, an NPC or a handout', !!m && ['Add a note here', 'Add an NPC here', 'Add a handout here'].every(x => m.items.includes(x)), m);
  await pickItem(db, 'Add a note here'); await db.waitForSelector('#bcnote');
  // R4: the server refuses angle brackets (the box says why and keeps the note); markup written as entities and quotes
  // must then show exactly as typed, never decoded into a tag
  await db.fill('#bcnote', '<img src=x onerror="window.__bc=1">'); await db.click('[data-bc="place"]');
  ok('a note with <img onerror> is refused in the box, which stays open', await until(db, () => /angle brackets/.test(document.querySelector('#bcmsg').textContent) && !document.querySelector('#bcview').hidden && !document.querySelector('#bcards .bcard')));
  const NOTE = '&lt;img src=x onerror="window.__bc=1"&gt; The cellar door sticks';
  await db.fill('#bcnote', NOTE); await db.click('[data-bc="place"]');
  ok('the note card is placed, hidden', await until(db, () => { const c = document.querySelector('#bcards .bcard.note'); return !!c && c.classList.contains('hid'); }));
  let n = await card(db, 'note');
  ok('its &lt;img onerror&gt; shows as typed, never as a picture', !!n && n.text.includes(NOTE) && n.imgs === 0 && await db.evaluate(() => window.__bc === undefined), n);
  m = await right(db, await scr(db, 0, 400));
  await pickItem(db, 'Add an NPC here'); await until(db, () => /NPC/.test((document.querySelector('#bctx .bctxh') || {}).textContent || ''));
  await pickItem(db, 'Mara Ironfoot');
  ok('the NPC card is placed, hidden, with its name and line', await until(db, () => { const c = document.querySelector('#bcards .bcard.npc'); return !!c && c.classList.contains('hid') && /Mara Ironfoot/.test(c.textContent) && /stout dwarf/.test(c.textContent); }));
  ok('…and never its notes', !(await db.evaluate(s => document.querySelector('#bcards').textContent.includes(s), SECRET)));
  ok('Pip\'s player sees neither hidden card', !(await ap.$('#bcards .bcard')) && (await list()).length === 0);

  // ── Show by keyboard: the note's menu with Shift+F10, Enter on Show ──
  await db.focus('#bcards .bcard.note'); await db.keyboard.press('Shift+F10');
  await db.waitForSelector('#bctx', { timeout: 3000 }).catch(() => {});
  m = await menu(db);
  ok('Shift+F10 on a card opens its menu, Show first with its fog line', !!m && m.items[0] === 'Show to the table' && m.help[0] === 'Players see it even in fog.' && ['Size', 'Remove'].every(x => m.items.includes(x)), m);
  await db.keyboard.press('Enter');
  ok('Enter on Show shows the note', await until(db, () => { const c = document.querySelector('#bcards .bcard.note'); return !!c && !c.classList.contains('hid'); }));
  ok('a 390 px player sees the shown note within 2 s', await until(ap, () => !!document.querySelector('#bcards .bcard.note'), null, 2000));
  ok('…and still never the hidden NPC card', !(await ap.$('#bcards .bcard.npc')) && !(await list()).some(c => c.kind === 'npc'));
  ok('the player\'s note shows the markup as text too', await ap.evaluate(() => { const c = document.querySelector('#bcards .bcard.note'); return c.textContent.includes('&lt;img src=x onerror=') && !c.querySelector('img') && window.__bc === undefined; }));
  await shoot(db, 'laptop');

  // ── Size, then Show the NPC with the mouse ──
  n = await card(db, 'note'); const w0 = await db.evaluate(() => document.querySelector('#bcards .bcard.note').offsetWidth);
  await right(db, n); await pickItem(db, 'Size'); await until(db, () => /^Size$/.test((document.querySelector('#bctx .bctxh') || {}).textContent || '')); await pickItem(db, 'Large');
  ok('Size › Large makes the note wider', await until(db, w => document.querySelector('#bcards .bcard.note').offsetWidth > w, w0));
  m = await right(db, await card(db, 'npc')); await pickItem(db, 'Show to the table');
  ok('the player sees the NPC card within 2 s, name and line, never its notes', await until(ap, s => { const c = document.querySelector('#bcards .bcard.npc'); return !!c && /Mara Ironfoot/.test(c.textContent) && !document.body.textContent.includes(s); }, SECRET, 2000));
  ok('the player\'s card list never carries the NPC\'s notes', !JSON.stringify(await list()).includes(SECRET));

  // ── Pip taps the note: full screen; 320 px fits; Escape closes, focus back on the map ──
  await ap.evaluate(() => window.BOARD.view.set({ cx: 200, cy: 200, sx: 195, sy: 300, z: 0.5 }));
  await ap.tap('#bcards .bcard.note');
  ok('a tap opens the note full screen', await until(ap, () => { const v = document.querySelector('#bcview'); return !!v && !v.hidden && /cellar door/.test(v.textContent); }));
  ok('…with the markup as text', await ap.evaluate(() => document.querySelector('#bcview .bhotext').textContent.includes('&lt;img src=x onerror=') && !document.querySelector('#bcview img') && window.__bc === undefined));
  await shoot(ap, 'phone-note');
  await ap.setViewportSize({ width: 320, height: 640 });
  const fits = () => ap.evaluate(() => { const bx = document.querySelector('#bcview .bhobox').getBoundingClientRect(); return document.documentElement.scrollWidth <= 320 && bx.left >= 0 && bx.right <= 320 && bx.bottom <= innerHeight; });
  ok('at 320 px the viewer doesn\'t overflow', await fits());
  await shoot(ap, 'phone320-note');
  await ap.keyboard.press('Escape');
  ok('Escape closes it and focus is back on the map', await until(ap, () => document.querySelector('#bcview').hidden && !!document.activeElement.closest('#bstage')));
  await ap.tap('#bcards .bcard.npc');
  ok('a tap on the NPC card opens its name and line', await until(ap, () => { const v = document.querySelector('#bcview'); return !v.hidden && /Mara Ironfoot/.test(v.textContent) && /stout dwarf/.test(v.textContent); }));
  ok('…which fit at 320 px', await fits());
  await shoot(ap, 'phone320-npc');
  await ap.keyboard.press('Escape'); await ap.setViewportSize({ width: 390, height: 844 });

  // ── Hide, Remove and ↶ ──
  m = await right(db, await card(db, 'npc'));
  ok('a shown card\'s menu offers Hide from players', !!m && m.items[0] === 'Hide from players', m);
  await pickItem(db, 'Hide from players');
  ok('Hide takes the NPC card off the player\'s board within 2 s', await until(ap, () => !document.querySelector('#bcards .bcard.npc'), null, 2000));
  const note0 = (await card(db, 'note')).id;
  await right(db, await card(db, 'note')); await pickItem(db, 'Remove');
  ok('Remove takes the note away, here and on the player\'s board', await until(db, () => !document.querySelector('#bcards .bcard.note')) && await until(ap, () => !document.querySelector('#bcards .bcard.note'), null, 2000));
  await db.click('#bundo');
  ok('↶ brings the note back, shown again, for the player too', await until(db, id => { const c = document.querySelector('#bcards .bcard.note'); return !!c && c.dataset.id !== id && !c.classList.contains('hid'); }, note0)
    && await until(ap, () => !!document.querySelector('#bcards .bcard.note'), null, 2000));
  await right(db, await card(db, 'npc')); await pickItem(db, 'Remove');
  ok('Remove takes the NPC card away', await until(db, () => !document.querySelector('#bcards .bcard.npc')));
  await db.keyboard.press('Control+z');
  ok('Ctrl+Z brings the NPC card back, still hidden', await until(db, () => { const c = document.querySelector('#bcards .bcard.npc'); return !!c && c.classList.contains('hid'); })
    && !(await ap.$('#bcards .bcard.npc')));

  // ── A handout card opens the handout itself ──
  ok('the DM shows a handout', (await call(d, '/api/board/handout', { table: tid, op: 'note', title: 'The old map', note: 'X marks the cellar.' })).s === 200);
  await until(ap, () => !document.querySelector('#bhoview').hidden); await ap.keyboard.press('Escape');
  const ho = (((await call(d, '/api/collections/board_handouts/records?perPage=5')).j || {}).items || [])[0] || {};
  const hc = ((await call(d, '/api/board/cards', { table: tid, op: 'add', kind: 'handout', ref: ho.id, x: 600, y: 0, w: 300 })).j || {}).card || {};
  ok('…and puts it on the map as a card', (await call(d, '/api/board/cards', { table: tid, op: 'show', id: hc.id })).s === 200);
  await until(ap, () => !!document.querySelector('#bcards .bcard.handout'), null, 2000);
  await ap.tap('#bcards .bcard.handout');
  ok('a tap on the handout card opens the handout', await until(ap, () => { const v = document.querySelector('#bhoview'); return !v.hidden && /X marks the cellar/.test(v.textContent); }));
  await ap.keyboard.press('Escape');
  await shoot(ap, 'phone');

  console.log('screenshots: ' + shots.join(' '));
  const errs = [].concat(db.errs, ap.errs);
  ok('no page errors', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
