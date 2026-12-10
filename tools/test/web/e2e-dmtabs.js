// The DM screen's tabs (#357; spec: the project doc claude/dm-screen-spec.md, Menno's decisions 25 Nov): a header with
// the table's name and kind, six tabs (Overview, Party, Combat, NPCs (#694), Rolls, Settings) that switch at once, ← → Home End on
// the tab bar, the tab in the address (a reload keeps it), Overview first and Combat while a fight is on, the
// Overview's initiative with Next turn and its last 3 rolls, and Your dice from any tab (phone: a round 🎲 that opens
// them over the page; laptop: the header's button). Why: the DM screen was one long column where the turn order, the
// enemies and the dice sat five cards apart; this proves nothing went missing on the way into the tabs and the
// keyboard and phone paths work. Screens of the Overview and Combat at 320, 390 and 1280, light and dark, go to $OUT
// (dmtabs-*.png) for the contact sheet.
// Run: node tools/test/web/e2e-dmtabs.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' });
  const d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
  await d.goto(B + '/#signin'); await d.fill('input[name=email]', 'tabs' + t + '@example.test'); await d.evaluate(() => { document.querySelector('.pwbox').open = true; }); await d.fill('input[name=password]', 'Passw0rd-x1');
  await d.evaluate(watch.makeAccount); await d.click('#pwgo'); await d.waitForSelector('#add');
  // a worst-case table name: long, with an unbreakable word and an emoji (DESIGN.md §2)
  const NAME = 'Benachrichtigungseinstellungen of Saltreach 🐉 Crossing';   // (60 characters at most)
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', NAME); await d.click('#dmmakego');
  await d.waitForSelector('.dmtabs');
  // #787: the journal's and the NPCs' scripts (and their requests) wait for their tab's first open
  const got = f => d.evaluate(f => performance.getEntriesByType('resource').some(e => new URL(e.name).pathname === f), f);
  ok('first visit: dm-journal.js and dm-npcs.js not loaded yet (#787)', !(await got('/dm-journal.js')) && !(await got('/dm-npcs.js')));
  const sel = () => d.evaluate(() => ({ tab: (document.querySelector('[data-dmtab][aria-selected="true"]') || {}).dataset?.dmtab, shown: [...document.querySelectorAll('[data-dmpanel]')].filter(p => !p.hidden).map(p => p.dataset.dmpanel), hash: location.hash, focus: document.activeElement && document.activeElement.dataset && document.activeElement.dataset.dmtab }));

  // header and tabs
  const head = await d.evaluate(() => ({ name: document.querySelector('.dmname').textContent, kind: document.querySelector('.dmhead p').textContent, board: !!document.querySelector('.dmhead a[href^="/board/"]'), dice: !!document.querySelector('#dmdicebtn').offsetParent,
    tabs: [...document.querySelectorAll('[data-dmtab] .dmtl')].map(b => b.textContent.trim()) }));
  ok('header: the table\'s name, "Table with a code", Open board and (laptop) Your dice', head.name.replace(/\s+/g, ' ').trim().startsWith('Benachrichtigungseinstellungen of Saltreach') && /Table with a code/.test(head.kind) && head.board && head.dice, head);
  ok('six tabs: Overview, Party, Combat, NPCs, Rolls, Settings', JSON.stringify(head.tabs) === JSON.stringify(['Overview', 'Party', 'Combat', 'NPCs', 'Rolls', 'Settings']), head.tabs);
  let s = await sel();
  ok('no fight: it opens on the Overview, the only panel showing', s.tab === 'overview' && s.shown.join() === 'overview', s);
  ok('every card of the old screen is still on the page (in its tab)', await d.evaluate(() => ['#dmseated', '#dmparty', '#dmjournal', '#dmturns', '#dmfoes', '#dmtray', '#dmfeed', '.dmtable', '#dmboard', '#dmanother'].every(q => document.querySelector(q))));
  ok('cards sit in the plan\'s tabs', await d.evaluate(() => { const at = q => (document.querySelector(q).closest('[data-dmpanel]') || {}).dataset?.dmpanel;
    return at('#dmparty') === 'party' && at('#dmjournal') === 'party' && at('#dmturns') === 'combat' && at('#dmfoes') === 'combat' && at('#dmtray') === 'rolls' && at('#dmfeed') === 'rolls' && at('.dmtable') === 'settings' && at('#dmboard') === 'settings' && at('#dmanother') === 'settings'; }));
  const w = await d.evaluate(() => document.querySelector('main.dmmain').getBoundingClientRect().width);
  ok('laptop: the page widens to the unified site width (up to 1320 px)', w >= 1100 && w <= 1320, w);

  // keyboard path: Tab reaches the chosen tab, ← → (round the ends), Home, End; the address follows; focus moves
  await d.focus('[data-dmtab="overview"]');
  await d.keyboard.press('ArrowRight'); s = await sel();
  ok('→ from Overview: Party, at once, in the address, focus on it', s.tab === 'party' && s.shown.join() === 'party' && s.hash === '#party' && s.focus === 'party', s);
  await d.waitForSelector('#dmjnew');   // the journal's own card replaced its stand-in
  ok('Party opened: the journal loaded and drawn (#787)', await got('/dm-journal.js') && !(await got('/dm-npcs.js')));
  await d.keyboard.press('End'); s = await sel(); ok('End: Settings', s.tab === 'settings' && s.focus === 'settings', s);
  await d.keyboard.press('ArrowRight'); s = await sel(); ok('→ from Settings goes round to Overview', s.tab === 'overview', s);
  await d.keyboard.press('ArrowLeft'); s = await sel(); ok('← from Overview goes round to Settings', s.tab === 'settings', s);
  await d.keyboard.press('Home'); s = await sel(); ok('Home: Overview', s.tab === 'overview', s);
  ok('only the chosen tab is in the Tab order', await d.evaluate(() => [...document.querySelectorAll('[data-dmtab]')].map(b => b.tabIndex).join() === '0,-1,-1,-1,-1,-1'));
  await dmTab(d, 'settings'); await d.reload(); await d.waitForSelector('.dmtabs'); s = await sel();
  ok('a reload keeps the tab in the address (Settings)', s.tab === 'settings' && s.shown.join() === 'settings', s);

  // a fight: New fight in Combat, two initiatives from the tray; the Overview shows them with Next turn
  await dmTab(d, 'combat'); await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
  await dmTab(d, 'rolls');
  for (const [lab, m] of [['goblins', 5], ['Benachrichtigungseinstellungen the ogre 🪓', -2]]) {
    await d.evaluate(() => { const c = document.querySelector('#dmclear'); if (c && !c.disabled) c.click(); });
    if (await d.getAttribute('#dminit', 'aria-checked') !== 'true') await d.click('#dminit'); else await d.click('[data-die="20"]');
    for (let i = 0; i < Math.abs(m); i++) await d.click(m > 0 ? '[data-mod="1"]' : '[data-mod="-1"]');
    await d.fill('#dmlabel', lab); await d.click('#dmroll'); await d.waitForFunction(l => ((document.querySelector('.dmres .dmrl') || {}).textContent || '').startsWith('Initiative ' + l.split(' ')[0]), lab);   // (an emoji turns into a drawn icon: not in the text)
  }
  await dmTab(d, 'overview');
  await d.waitForFunction(() => document.querySelectorAll('#dmoturns li').length === 2, null, { timeout: 10000 }).catch(() => {});
  const ov = () => d.evaluate(() => [...document.querySelectorAll('#dmoturns li')].map(li => li.querySelector('.dmtn').textContent + (li.classList.contains('on') ? '*' : '')));
  const cb = () => d.evaluate(() => [...document.querySelectorAll('#dmturns li')].map(li => li.querySelector('.dmtn').textContent + (li.classList.contains('on') ? '*' : '')));
  const o1 = await ov();
  ok('Overview, initiative now: both rows, the first one\'s turn', o1.length === 2 && /\*$/.test(o1[0]), o1);
  ok('…and the last rolls: the two initiatives, newest first, at most 3', await d.evaluate(() => { const r = [...document.querySelectorAll('#dmolast .rlrow')]; return r.length === 2 && /ogre/.test(r[0].textContent) && /goblins/.test(r[1].textContent); }));
  await d.click('#dmonext'); const o2 = await ov();
  ok('Overview\'s Next turn moves the turn on', o2.length === 2 && /\*$/.test(o2[1]), o2);
  await dmTab(d, 'combat'); const c2 = await cb();
  ok('…and Combat\'s turn order shows the same turn', JSON.stringify(c2) === JSON.stringify(o2), { c2, o2 });
  ok('a long name wraps inside its row (nothing wider than the page)', await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await d.goto(B + '/dm.html'); await d.waitForSelector('.dmtabs'); s = await sel();
  ok('a fight is on: the screen opens on Combat (no tab in the address)', s.tab === 'combat' && s.shown.join() === 'combat', s);
  await dmTab(d, 'overview'); await d.click('#dmallrolls'); s = await sel();
  ok('Overview → All rolls: the Rolls tab, focus on its tab', s.tab === 'rolls' && s.focus === 'rolls', s);

  // laptop: the header's Your dice opens the tray over another tab; Esc closes it, focus back on the button
  await dmTab(d, 'combat'); await d.click('#dmdicebtn');
  ok('laptop: Your dice (header) opens the tray over Combat, focus on its first die', await d.evaluate(() => { const sh = document.querySelector('#dmsheet'); return !!sh && sh.getAttribute('role') === 'dialog' && !!sh.querySelector('#dmtray') && document.querySelectorAll('#dmtray').length === 1 && document.activeElement.dataset.die === '4'; }));
  await d.keyboard.press('Escape');
  ok('…Esc closes it, focus back on Your dice, Combat still showing', await d.evaluate(() => !document.querySelector('#dmsheet') && document.activeElement.id === 'dmdicebtn' && !document.querySelector('#dmp-combat').hidden));

  // screens: Overview and Combat at 1280, 390 and 320, light and dark
  const shots = async (wd, h) => { await d.setViewportSize({ width: wd, height: h });
    // (pages without a character are dark unless this device chose light: dt-mode, web/sw-register.js)
    for (const cs of ['dark', 'light']) { await d.emulateMedia({ colorScheme: cs }); await d.evaluate(m => localStorage.setItem('dt-mode', m), cs); await d.reload(); await d.waitForSelector('.dmtabs');
      for (const k of ['overview', 'combat']) { await dmTab(d, k); await d.evaluate(() => scrollTo(0, 0)); await d.screenshot({ path: watch.shot('dmtabs-' + k + '-' + wd + '-' + cs + '.png'), fullPage: wd !== 1280 }); } } };
  await shots(1280, 900);

  // phone: one row of six tabs, the round 🎲 instead of the header button; it opens the tray over the page
  await d.setViewportSize({ width: 390, height: 844 }); await d.emulateMedia({ colorScheme: 'dark' }); await d.evaluate(() => localStorage.setItem('dt-mode', 'dark')); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'overview');
  const ph = await d.evaluate(() => { const tops = [...document.querySelectorAll('[data-dmtab]')].map(b => Math.round(b.getBoundingClientRect().top)), hs = [...document.querySelectorAll('[data-dmtab]')].map(b => b.getBoundingClientRect().height);
    return { row: new Set(tops).size === 1, tall: hs.every(x => x >= 44), fab: document.querySelector('#dmfab').getClientRects().length > 0, head: document.querySelector('#dmdicebtn').getClientRects().length > 0, wide: document.documentElement.scrollWidth <= innerWidth }; });
  ok('390 px: the six tabs in one row, each 44 px tall or more; the round 🎲 shows, the header button doesn\'t; nothing sideways', ph.row && ph.tall && ph.fab && !ph.head && ph.wide, ph);
  await d.click('#dmfab');
  await d.waitForFunction(() => { const s = document.querySelector('#dmsheet'); return s && getComputedStyle(s).opacity === '1'; });   // (its fade done)
  await d.screenshot({ path: watch.shot('dmtabs-dice-390-dark.png') });
  ok('…🎲 opens Your dice over the Overview, focus on its first die', await d.evaluate(() => !!document.querySelector('#dmsheet #dmtray') && document.activeElement.dataset.die === '4' && !document.querySelector('#dmp-overview').hidden));
  await d.click('#dmsheet [data-die="6"]'); await d.click('#dmsheet #dmroll'); await d.waitForSelector('#dmsheet .dmres');
  ok('…a roll from there works (its result in the tray)', await d.evaluate(() => /1d6/.test(document.querySelector('#dmsheet .frformula').textContent)));
  await d.click('#dmdiceclose');
  ok('…Close: gone, focus back on the 🎲', await d.evaluate(() => !document.querySelector('#dmsheet') && document.activeElement.id === 'dmfab'));
  await d.click('#dmfab'); await d.click('#dmsheetbg', { position: { x: 20, y: 20 } });
  ok('…a tap beside it closes it too', await d.evaluate(() => !document.querySelector('#dmsheet')));
  await dmTab(d, 'rolls'); await d.click('#dmfab');
  ok('…in the Rolls tab the 🎲 goes to the tray there (nothing over the page)', await d.evaluate(() => !document.querySelector('#dmsheet') && document.activeElement.dataset.die === '4' && !!document.activeElement.closest('#dmp-rolls')));
  ok('…the last card keeps room under it for the 🎲', await d.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#dm')).paddingBottom) >= 72));
  await shots(390, 844);
  await shots(320, 640);
  ok('320 px: nothing sideways', await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  ok('no page errors or CSP blocks', !d.errs.length, d.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
