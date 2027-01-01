// Turn order on the players' sheets (engine §23b, web/dm.js turnsSend, POST /api/tables/turns): three browsers, a DM
// and two players. Why: the strip is only useful if it follows the DM within a second or two and names the right
// player, and it must never show a number the DM rolled behind the screen. The DM runs a code table (no D&D Beyond
// campaign needed); Pip's and Corwin's players join it with the code. New fight → both sheets show "Round 1 · Roll
// Initiative!"; Pip rolls Initiative in the open, Corwin to the DM only, the DM rolls "Initiative boss" behind the
// screen by typing the label (the route from before the ⚔️ Initiative switch, still working; the switch: e2e-dm.js);
// the Rolls list on a sheet shows 24-hour times in an en-US browser; Next turn → "Your turn!" on the right sheet (said to screen readers), "… 's turn" on the other, "you're next"
// when it applies; the open order shows "?" for the hidden numbers; End fight → the strip goes. Phone-width
// screenshots of the strip (light and dark) and of the DM screen go to $OUT (turns-*.png).
// Run: node tools/test/web/e2e-turns.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const signUp = async (email, w = 390) => {
    const ctx = await b.newContext({viewport:{width:w,height:844}, colorScheme:'dark', reducedMotion: 'reduce', locale: 'en-US'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await p.goto(B+'/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
    await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
    return p;
  };
  const player = async (email, link) => {
    const p = await signUp(email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.name = await p.evaluate(() => DATA.name); return p;
  };
  const a = await player('tu1'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('tu2'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');   // Corwin

  // the DM runs a table without a campaign, and the two players join it with its code
  const d = await signUp('tud'+t+'@example.test', 390);
  await d.goto(B+'/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Thursday fight club'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  for (const p of [a, h]) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0]));
  }
  ok('both players are at the DM\'s table', await a.evaluate(() => SR.table && SR.table.has_dm) && await h.evaluate(() => SR.table && SR.table.has_dm), code);
  await d.reload(); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat'); await d.waitForTimeout(800);   // the feeds are live
  ok('no fight yet: no strip on the sheets', await a.evaluate(() => !document.querySelector('#turnstrip .turnstrip')) && await h.evaluate(() => !document.querySelector('#turnstrip .turnstrip')));

  // New fight: the strip shows up on both sheets within a few seconds
  const strip = p => p.evaluate(() => { const s = document.querySelector('#turnstrip .turnbar'); return s ? s.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const waitStrip = (p, re, ms = 4000) => p.waitForFunction(src => { const s = document.querySelector('#turnstrip .turnbar'); return new RegExp(src).test(s ? s.textContent : ''); }, re.source, { timeout: ms }).then(() => true, () => false);
  // screenshots without the live roll cards over the tiles (they go by themselves after 6 s)
  const shot = async (p, name) => { await p.evaluate(() => document.querySelectorAll('#srtoasts .srtoast').forEach(e => e.remove())); await p.screenshot({ path: watch.shot(name) }); };
  let t0 = Date.now();
  await d.click('#dmfight');
  const seenA = await waitStrip(a, /Round 1.*Roll Initiative/), seenH = await waitStrip(h, /Round 1.*Roll Initiative/);
  ok('New fight: both sheets show "Round 1 · Roll Initiative!" within a few seconds', seenA && seenH, { a: await strip(a), h: await strip(h), ms: Date.now() - t0 });
  ok('…and the DM screen says the next step (#1024)', /add enemies/.test(await d.textContent('#dmturns')));

  // Initiative: Pip in the open, Corwin to the DM only, the DM's boss behind the screen
  const init = async (p, to) => {
    if (to) await p.evaluate(to => srToSet(to), to);
    await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
    const v = await p.evaluate(() => checkRoll.t.pick + D.initiative); await p.evaluate(() => closeRoll()); return v;
  };
  const pipInit = await init(a), corInit = await init(h, 'dm');
  await dmTab(d, 'rolls');
  await d.click('[data-die="20"]'); await d.fill('#dmlabel', 'Initiative boss'); await d.click('#dmhid'); await d.click('#dmroll'); await d.waitForSelector('.dmres', { timeout: 15000 });
  const bossInit = await d.evaluate(() => +document.querySelector('.dmrt').firstChild.textContent);
  await dmTab(d, 'combat');
  await d.waitForFunction(() => document.querySelectorAll('#dmturns li').length === 3, null, { timeout: 8000 }).catch(() => {});
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns li')].map(li => ({ n: li.querySelector('.dmtn').textContent, hid: !!li.querySelector('.dmthid') })));
  ok('the DM sees all three, Corwin\'s and the boss\'s marked 🙈 (the players get no number)', order.length === 3 && order.filter(x => x.hid).map(x => x.n).sort().join() === ['boss', h.name].sort().join(), order);

  // the players' open order: names, Pip's number, "?" for the two hidden ones
  await waitStrip(a, new RegExp(order[0].n === a.name ? 'Your turn' : '’s turn'));
  await a.click('#turnstrip .turnbar'); await a.waitForSelector('#turnlist');
  const rows = await a.evaluate(() => [...document.querySelectorAll('#turnlist li')].map(li => ({ n: li.querySelector('.turnn').textContent, t: li.querySelector('.turnt').textContent })));
  // the players' names: the DM's own roll behind the screen goes out as "A hidden figure", never its
  // label ("boss"); the players' own rows keep their names
  const LURK = 'A hidden figure', want = order.map(x => x.n), seen = order.map(x => x.hid && x.n === 'boss' ? LURK : x.n);
  ok('tap the strip: the whole order, as the DM has it, the DM\'s hidden row as "' + LURK + '"', JSON.stringify(rows.map(r => r.n.replace(' (you)', ''))) === JSON.stringify(seen), { rows, seen });
  ok('…the DM\'s screen still shows the real label ("boss") with its number', await d.evaluate(n => [...document.querySelectorAll('#dmturns li')].some(li => li.querySelector('.dmtn').textContent === 'boss' && li.querySelector('.dmtt').textContent.includes(String(n))), bossInit));
  ok('…Pip\'s number shows, the hidden ones are "?" (not Corwin\'s ' + corInit + ', not the boss\'s ' + bossInit + ')',
    rows.every(r => /Pip/.test(r.n) ? r.t === String(pipInit) : r.t === '?'), rows);
  const tableRec = await a.evaluate(async () => (await window.SHEET.pb.collection('tables').getOne(SR.table.id, { requestKey: null })).turns);
  ok('…and the table record a player can read holds no hidden number, and not the label "boss"', tableRec.list.filter(x => x.n !== a.name).every(x => x.t === null) && !/boss/.test(JSON.stringify(tableRec)) && tableRec.list.some(x => x.n === LURK), tableRec);
  { const times = await h.evaluate(() => { goTab('notes'); setNoteScope('rolls'); const t = [...document.querySelectorAll('.srlist .srt')].map(x => x.textContent); setNoteScope('own'); goTab(TABS[0][0]); return t; });
    ok('the Rolls list on a sheet shows 24-hour times (HH:MM, no AM/PM in an en-US browser)', times.length >= 2 && times.every(x => /^\d\d:\d\d$/.test(x)), times); }
  // a 60-character name in the strip (drawn on this sheet only, then the real order back): cut with …, the header stays put
  ok('…the strip is no wider than the phone, even with a 60-character name in it', await a.evaluate(rec => {
    trSet(Object.assign({}, rec, { cur: 0, list: [{ n: 'Bartholomew Quillfeather the Unreasonably Long-Named Wanderer', t: 9 }].concat(rec.list) }), true);
    const r = document.querySelector('#turnstrip .turnstrip').getBoundingClientRect(), m = document.querySelector('#menubtn').getBoundingClientRect(), w = document.querySelector('.turnwho .turnnm');   // (only the name is cut, #1030)
    const fits = r.right <= innerWidth && m.right <= innerWidth && w.scrollWidth > w.clientWidth;   // cut, not pushed out
    trSet(rec, true); return fits; }, tableRec));
  // a group's cut name ends at its "…": no empty strip before "group’s turn" (#1335)
  { const g = await a.evaluate(rec => { const me = window.SHEET.character.id; trSet(Object.assign({}, rec, { cur: 0, list: [{ n: 'Goblin Warrior ×4', t: 9 }].concat(rec.list.filter(x => x.c === me)) }), true);
      const x = document.querySelector('.turnwho .turnnm'), w = x.clientWidth, cut = x.scrollWidth > w; x.style.maxWidth = ''; const room = x.clientWidth;
      const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(x).font; const fits = [...x.textContent].map((_, i) => c.measureText(x.textContent.slice(0, i) + '…').width).filter(v => v <= room).pop();
      render(); const again = document.querySelector('.turnwho .turnnm').clientWidth; trSet(rec, true); return { cut, w, room, fits, again }; }, tableRec);
    ok('a group\'s cut name leaves no gap before "group’s turn", after a redraw of the sheet too', g.cut && g.w - g.fits <= 3 && g.again === g.w, g); }
  ok('the open order says whose turn it is (aria-current) and the strip says it\'s open', await a.evaluate(() => !!document.querySelector('#turnlist li.on[aria-current="true"]') && document.querySelector('.turnbar').getAttribute('aria-expanded') === 'true'));
  await shot(a, 'turns-strip-open-390-dark.png');
  await a.emulateMedia({ colorScheme: 'light' }); await a.waitForTimeout(200);
  await shot(a, 'turns-strip-open-390-light.png');
  await a.click('#turnstrip .turnbar'); await a.emulateMedia({ colorScheme: 'dark' });

  // Next turn until it's Pip's: "Your turn!" on Pip's sheet (and said), "Pip's turn" on Corwin's
  const pipAt = want.indexOf(a.name);
  ok('with rolls in it, the DM screen says the players see it', /see this order on their sheets/.test(await d.textContent('#dmturns')));
  for (let i = 0; i < pipAt; i++) { await d.click('#dmnext'); await d.waitForTimeout(150); }
  if (pipAt === 0) { for (let i = 0; i < 3; i++) { await d.click('#dmnext'); await d.waitForTimeout(150); } }   // round 2, Pip again
  t0 = Date.now();
  const mine = await waitStrip(a, /Your turn!/);
  ok('Next turn to Pip: Pip\'s sheet says "Your turn!" within a few seconds', mine, { a: await strip(a), ms: Date.now() - t0 });
  await a.waitForTimeout(200);
  ok('…said to screen readers ("Your turn! Round …")', /Your turn! Round \d/.test(await a.evaluate(() => (document.getElementById('srsay') || {}).textContent || '')));
  ok('…the strip has its gold "your turn" edge', await a.evaluate(() => document.querySelector('#turnstrip .turnstrip').classList.contains('mine')));
  const hs = await strip(h), afterPip = want[(pipAt + 1) % want.length];
  ok('…Corwin\'s sheet says "' + a.name + '’s turn"' + (afterPip === h.name ? ' [You’re next]' : ''), hs.includes(a.name + '’s turn') && (afterPip === h.name) === /You’re next/.test(hs), hs);
  await shot(a, 'turns-strip-yours-390-dark.png');
  await shot(h, 'turns-strip-theirs-390-dark.png');
  for (const p of [a, h]) await p.emulateMedia({ colorScheme: 'light' });
  await a.waitForTimeout(200);
  await shot(a, 'turns-strip-yours-390-light.png');
  await shot(h, 'turns-strip-theirs-390-light.png');
  ok('…one line for whose turn it is, never wrapped (no word left alone on a line)', await h.evaluate(() => { const w = document.querySelector('.turnwho'); return w && w.getClientRects().length === 1 && w.scrollHeight <= 30; }));
  ok('the strip fits a phone (no sideways scroll at 390 px)', await a.evaluate(() => document.documentElement.scrollWidth <= 391) && await h.evaluate(() => document.documentElement.scrollWidth <= 391));

  // the DM screen at phone width, dark and light
  await d.evaluate(() => document.querySelector('#dmturns').scrollIntoView());
  await d.screenshot({ path: watch.shot('turns-dm-390-dark.png') });
  await d.emulateMedia({ colorScheme: 'light' }); await d.waitForTimeout(200);
  await d.screenshot({ path: watch.shot('turns-dm-390-light.png') });
  ok('the DM screen fits a phone (no sideways scroll at 390 px)', await d.evaluate(() => document.documentElement.scrollWidth <= 391));

  // the next turn: Pip's strip says someone else's turn again, nothing new is said
  await d.click('#dmnext');
  ok('Next turn on: Pip\'s strip moves on', await waitStrip(a, /’s turn/), await strip(a));

  // Next turn until the turn just before Corwin's: his strip says someone else's turn with a "You're next" tag
  const ci = want.indexOf(h.name), before = (ci + want.length - 1) % want.length;
  for (let cur = (pipAt + 1) % want.length, i = 0; cur !== before && i < 3; cur = (cur + 1) % want.length, i++) { await d.click('#dmnext'); await d.waitForTimeout(150); }
  ok('the turn before Corwin\'s: his strip says "' + seen[before] + '’s turn" with a "You’re next" tag', await waitStrip(h, new RegExp('’s turn.*You’re next')), await strip(h));
  for (const [scheme, name] of [['dark', 'turns-strip-next-390-dark.png'], ['light', 'turns-strip-next-390-light.png']]) { await h.emulateMedia({ colorScheme: scheme }); await h.waitForTimeout(200); await shot(h, name); }

  // a sheet opened mid-fight shows the strip straight away (from the table list)
  await h.reload(); await h.waitForSelector('#vitals');
  ok('a sheet opened during the fight shows the strip', await waitStrip(h, /Round \d/, 8000), await strip(h));

  // End fight: the strip goes
  t0 = Date.now(); await d.click('#dmend');
  const gone = async p => p.waitForFunction(() => !document.querySelector('#turnstrip .turnstrip'), null, { timeout: 4000 }).then(() => true, () => false);
  ok('End fight: the strip leaves both sheets within a few seconds', await gone(a) && await gone(h), { ms: Date.now() - t0 });
  ok('…and the DM screen goes back to "New fight" only', await d.evaluate(() => !document.querySelector('#dmend') && !!document.querySelector('#dmfight')));

  for (const [n, p] of [['Pip', a], ['Corwin', h], ['DM', d]]) ok(n + ': no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
