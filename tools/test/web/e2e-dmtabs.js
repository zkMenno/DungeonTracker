// The DM screen's tabs (#357; spec: the project doc claude/dm-screen-spec.md, Menno's decisions 25 Nov): a header with
// the table's name and kind, seven tabs (Overview, Party, Combat, NPCs (#694), Items (#766), Rolls, Settings) that switch at once, ← → Home End on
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
  ok('header: the table\'s name, "Quick campaign", Open board and (laptop) Your dice', head.name.replace(/\s+/g, ' ').trim().startsWith('Benachrichtigungseinstellungen of Saltreach') && /Quick campaign/.test(head.kind) && head.board && head.dice, head);
  ok('seven tabs: Overview, Party, Combat, NPCs, Items, Rolls, Settings', JSON.stringify(head.tabs) === JSON.stringify(['Overview', 'Party', 'Combat', 'NPCs', 'Items', 'Rolls', 'Settings']), head.tabs);
  let s = await sel();
  ok('no fight: it opens on the Overview, the only panel showing', s.tab === 'overview' && s.shown.join() === 'overview', s);
  ok('every card of the old screen is still on the page (in its tab)', await d.evaluate(() => ['#dmseated', '#dmparty', '#dmjournal', '#dmturns', '#dmfoes', '#dmtray', '#dmfeed', '.dmtable', '#dmboard'].every(q => document.querySelector(q))));
  ok('cards sit in the plan\'s tabs', await d.evaluate(() => { const at = q => (document.querySelector(q).closest('[data-dmpanel]') || {}).dataset?.dmpanel;
    return at('#dmparty') === 'party' && at('#dmjournal') === 'party' && at('#dmturns') === 'combat' && at('#dmfoes') === 'combat' && at('#dmtray') === 'rolls' && at('#dmfeed') === 'rolls' && at('.dmtable') === 'settings' && at('#dmboard') === 'settings'; }));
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
  // from 1100 px the tabs are the account page's side menu (Menno, 27 Dec): title, list at the left, table card and open tab at its right
  for (const w of [1100, 1280, 1440]) { await d.setViewportSize({ width: w, height: 900 });
    const m = await d.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), n = r('.dmtabs'), h = r('#dmhead'), p = r('#dmp-overview'), ys = [...document.querySelectorAll('[data-dmtab]')].map(b => b.getBoundingClientRect());
      return { title: document.querySelector('#dmallm').textContent, top: r('#dmallm').top >= n.top && r('#dmallm').bottom <= ys[0].top + 1 && r('#dmallm').height >= 44, list: ys.every((y, i) => y.height >= 44 && (!i || y.top >= ys[i - 1].bottom)), left: n.right <= h.left && n.right <= p.left, level: Math.abs(n.top - h.top) < 1, under: p.top >= h.bottom && p.left === h.left, h1: r('h1').height <= 1, wide: document.documentElement.scrollWidth <= innerWidth }; });
    ok(w + ' px: the tabs are a side menu under the campaign\'s name and the way back to all campaigns (#1213), level with the table card, the open tab under that card', m.title.includes(NAME) && /All campaigns/.test(m.title) && m.top && m.list && m.left && m.level && m.under && m.h1 && m.wide, m); }
  await d.setViewportSize({ width: 1099, height: 900 });
  ok('1099 px: the bar across the page, as before', await d.evaluate(() => new Set([...document.querySelectorAll('[data-dmtab]')].map(b => Math.round(b.getBoundingClientRect().top))).size === 1));
  await d.setViewportSize({ width: 1280, height: 900 });
  await d.keyboard.press('ArrowDown'); s = await sel(); ok('↓ in the side menu: Party', s.tab === 'party' && s.focus === 'party', s);
  await d.keyboard.press('ArrowUp'); s = await sel(); ok('↑: Overview again', s.tab === 'overview' && s.focus === 'overview', s);
  ok('only the chosen tab is in the Tab order', await d.evaluate(() => [...document.querySelectorAll('[data-dmtab]')].map(b => b.tabIndex).join() === '0,-1,-1,-1,-1,-1,-1'));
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
  await watch.openTable(d); await d.waitForSelector('.dmtabs'); s = await sel();
  ok('a fight is on: the screen opens on Combat (no tab in the address)', s.tab === 'combat' && s.shown.join() === 'combat', s);
  await dmTab(d, 'overview'); await d.click('#dmallrolls'); s = await sel();
  ok('Overview → All rolls: the Rolls tab, focus on its tab', s.tab === 'rolls' && s.focus === 'rolls', s);

  // laptop: the header's Your dice opens the tray over another tab; Esc closes it, focus back on the button
  await dmTab(d, 'combat'); await d.click('#dmdicebtn');
  ok('laptop: Your dice (header) opens the tray over Combat, focus on its first die', await d.evaluate(() => { const sh = document.querySelector('#dmsheet'); return !!sh && sh.getAttribute('role') === 'dialog' && !!sh.querySelector('#dmtray') && document.querySelectorAll('#dmtray').length === 1 && document.activeElement.dataset.die === '4'; }));
  ok('…its head (#1112): a brass "Your dice", a round ✕ of 44 px at the right that says Close, no second title', await d.evaluate(() => { const h = document.querySelector('.dmsheetbar h2'), x = document.querySelector('#dmdiceclose'), r = x.getBoundingClientRect(), s = document.querySelector('#dmsheet').getBoundingClientRect();
    return h.textContent === 'Your dice' && x.getAttribute('aria-label') === 'Close' && r.width >= 44 && Math.abs(r.width - r.height) < 1 && s.right - r.right < 24 && !document.querySelector('#dmsheet .sech'); }));
  await d.keyboard.press('Escape');
  ok('…Esc closes it, focus back on Your dice, Combat still showing', await d.evaluate(() => !document.querySelector('#dmsheet') && document.activeElement.id === 'dmdicebtn' && !document.querySelector('#dmp-combat').hidden));

  // screens: Overview and Combat at 1280, 390 and 320, light and dark
  const shots = async (wd, h) => { await d.setViewportSize({ width: wd, height: h });
    // (pages without a character are dark unless this device chose light: dt-mode, web/sw-register.js)
    for (const cs of ['dark', 'light']) { await d.emulateMedia({ colorScheme: cs }); await d.evaluate(m => localStorage.setItem('dt-mode', m), cs); await d.reload(); await d.waitForSelector('.dmtabs');
      for (const k of ['overview', 'combat']) { await dmTab(d, k); await d.evaluate(() => scrollTo(0, 0)); await d.screenshot({ path: watch.shot('dmtabs-' + k + '-' + wd + '-' + cs + '.png'), fullPage: wd !== 1280 }); } } };
  await shots(1280, 900);

  // phone: one row of seven tabs, the round 🎲 instead of the header button; it opens the tray over the page
  await d.setViewportSize({ width: 390, height: 844 }); await d.emulateMedia({ colorScheme: 'dark' }); await d.evaluate(() => localStorage.setItem('dt-mode', 'dark')); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'overview');
  const ph = await d.evaluate(() => { const tops = [...document.querySelectorAll('[data-dmtab]')].map(b => Math.round(b.getBoundingClientRect().top)), hs = [...document.querySelectorAll('[data-dmtab]')].map(b => b.getBoundingClientRect().height);
    return { row: new Set(tops).size === 1, tall: hs.every(x => x >= 44), fab: document.querySelector('#dmfab').getClientRects().length > 0, head: document.querySelector('#dmdicebtn').getClientRects().length > 0, wide: document.documentElement.scrollWidth <= innerWidth }; });
  ok('390 px: the seven tabs in one row, each 44 px tall or more; the round 🎲 shows, the header button doesn\'t; nothing sideways', ph.row && ph.tall && ph.fab && !ph.head && ph.wide, ph);
  // #1077: on a phone the table's name is the title, so the first card starts in the upper half (it started past it), also with a long name
  const top = await d.evaluate(() => { const h = document.querySelector('h1'), m = document.querySelector('.dmhead a[href^="/board/"]').getBoundingClientRect(), n = document.querySelector('.dmhead').getBoundingClientRect(); scrollTo(0, 0);
    return { h1: h.textContent.trim(), h1Tall: h.getBoundingClientRect().height, card: Math.round(document.querySelector('#dmoparty').getBoundingClientRect().top + scrollY), map: m.right <= n.right && m.bottom <= n.bottom }; });
  ok('390 px: the page title is for screen readers only, Open map sits inside the header, the first card starts above 380 px of 844', /^DM Tools$/.test(top.h1) && top.h1Tall <= 1 && top.map && top.card < 380, top);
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

  // #868 (UX audit D2–D4, D6): 16 enemies from the Monster book. A fight starts in one place (the buttons
  // together, at the top of the turn order), a long fight scrolls in its own box, Add enemies jumps to the
  // book, and the Overview says the enemies wait instead of "No fight yet"
  await dmTab(d, 'combat'); await d.waitForSelector('[data-foebadd]'); await d.fill('#foebq', 'goblin');
  for (let i = 0; i < 12 && await d.textContent('.foebn b') !== '8'; i++) await d.click('[data-foebn="1"]');   // 8 at a time (12 at most)
  for (const n of [8, 16]) { await d.locator('[data-foebadd]').first().click(); await d.waitForFunction(n => document.querySelectorAll('#dmfight2 .foerow').length === n, n); }
  const box = () => d.evaluate(() => { const l = document.querySelector('#dmfight2 .foelist'); return { rows: l.querySelectorAll('.foerow').length, h: l.clientHeight, sh: l.scrollHeight, y: l.scrollTop, vh: innerHeight }; });
  let f = await box();
  ok('16 goblins on a phone: all 16 rows, the list grows with the page (#1025: its own scroll box cut the open row off)', f.rows === 16 && f.sh <= f.h + 1, f);
  await d.setViewportSize({ width: 1280, height: 800 }); f = await box();
  ok('…on a laptop: a box of at most 60% of the screen that scrolls on its own (D2)', f.rows === 16 && f.h <= f.vh * 0.6 + 1 && f.sh > f.h, f);
  await d.evaluate(() => { document.querySelector('#dmfight2 .foelist').scrollTop = 900; }); await d.click('#dmfight2 .foerow:nth-child(14) .foehead'); f = await box();
  ok('…a tap on the 14th goblin opens it and the box keeps its place (no jump to the top on redraw)', f.y > 300 && await d.evaluate(() => document.querySelector('#dmfight2 .foerow:nth-child(14)').classList.contains('open')), f);
  await d.click('#dmfight2 .foerow:nth-child(14) .foehead'); await d.setViewportSize({ width: 390, height: 844 });
  ok('new enemies in a fight that is on: End fight and Roll initiative side by side at the top of the turn order (D3, #1023)', await d.evaluate(() => { const t = document.querySelector('#dmturns'), a = t.querySelector('#dmend'), r = t.querySelector('#foeinit'), l = t.querySelector('.dmturnl, .dmturnsays');
    return !!(a && r && l) && a.parentElement === r.parentElement && Math.abs(a.getBoundingClientRect().top - r.getBoundingClientRect().top) < 60 && a.getBoundingClientRect().top < l.getBoundingClientRect().top && !r.disabled && !document.querySelector('#dmfoes #foeinit'); }));
  await d.evaluate(() => { scrollTo(0, 0); const a = document.querySelector('#foeaddmore'); if (a) a.click(); });
  ok('Add enemies at the top of the fight: focus in the Monster book\'s search, on screen', await d.evaluate(() => { const q = document.activeElement, r = q.getBoundingClientRect(); return q.id === 'foebq' && r.top >= 0 && r.bottom <= innerHeight; }));
  ok('…and with a field focused on a phone, the 🎲 dock steps away (the keyboard is up)', await d.evaluate(() => { const k = document.querySelector('.dmdock'); return !!k && getComputedStyle(k).visibility === 'hidden'; }));
  await d.evaluate(() => document.activeElement.blur());
  if (await d.$('#dmend')) await d.click('#dmend'); await d.click('#dmfight');
  await dmTab(d, 'overview');
  ok('Overview with 16 enemies waiting: "16 enemies ready. Press New fight in the Combat tab to start." (D4)', await d.evaluate(() => /16 enemies ready\. Press New fight in the Combat tab to start\./.test(document.querySelector('#dmoturns').textContent)));
  await dmTab(d, 'combat'); await d.click('#foeinit', { timeout: 5000 }).catch(() => {});
  await d.waitForFunction(() => /goblin/i.test(document.querySelector('#dmturns .dmturnl')?.textContent || '') && !document.querySelector('#foeinit'), null, { timeout: 15000 }).catch(() => {});   // (the row can come live before the roll's own answer takes the button away)
  ok('…Roll initiative from the turn order rolls the goblins in', await d.evaluate(() => { const l = document.querySelector('#dmturns .dmturnl'), r = document.querySelector('#foeinit'); return !!l && /goblin/i.test(l.textContent) && !r; }));

  // #867 (D1): no field, switch or number sits under the 🎲 on any tab at 320 or 390, at any scroll position (the
  // part of the page above its dock; it used to float over initiative boxes, AC numbers and the Initiative switch)
  const covered = () => d.evaluate(async () => {
    const bad = [], fab = document.querySelector('#dmfab'), dock = document.querySelector('.dmdock');
    const tabs = [...document.querySelectorAll('[data-dmtab]')].map(b => b.dataset.dmtab);
    for (const k of tabs) { document.querySelector('[data-dmtab="' + k + '"]').click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const max = document.documentElement.scrollHeight - innerHeight;
      for (let y = 0; y <= max + 60; y += 60) { scrollTo(0, Math.min(y, max)); await new Promise(r => requestAnimationFrame(r));
        if (!fab || !fab.getClientRects().length) continue;
        const F = fab.getBoundingClientRect(), D = dock && dock.getClientRects().length ? dock.getBoundingClientRect().top : innerHeight;
        for (const el of document.querySelectorAll('#dm input:not([type=hidden]):not([type=file]), #dm select, #dm textarea, #dm .dmsw, #dm .foehp, #dm .foeac, #dm .dmtt, #dm .dmopnum, #dm .dmopac')) {
          const r = el.getBoundingClientRect(); if (!r.width || r.top < 0 || r.bottom > D) continue;
          if (r.left < F.right && r.right > F.left && r.top < F.bottom && r.bottom > F.top) bad.push(k + '@' + Math.min(y, max) + ':' + (el.id || el.className)); } } }
    scrollTo(0, 0); return [...new Set(bad)].slice(0, 8); });
  for (const [w, h] of [[390, 844], [320, 568]]) { await d.setViewportSize({ width: w, height: h }); await dmTab(d, 'combat');
    const c = await covered(); ok(w + ' px: nothing to type, flip or read sits under the 🎲 on any tab, at any scroll (D1)', !c.length, c);
    await dmTab(d, 'combat'); }

  // #868 (D6): at 1440 the turn order stays in view beside a long enemy list
  await d.setViewportSize({ width: 1440, height: 900 }); await dmTab(d, 'combat');
  await d.evaluate(() => scrollTo(0, document.querySelector('#dmbook').getBoundingClientRect().top + scrollY - 100));
  ok('1440: scrolled down to the Monster book, the turn order is still in view beside it', await d.evaluate(() => { const r = document.querySelector('#dmturns').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2 && r.bottom > 0; }),
    await d.evaluate(() => document.querySelector('#dmturns').getBoundingClientRect().top));
  await d.screenshot({ path: watch.shot('dmtabs-combat16-1440-dark.png') });
  ok('…and the side menu too, both 16 px from the top', await d.evaluate(() => ['.dmtabs', '.dmcols-combat > .dmcol'].every(q => Math.abs(document.querySelector(q).getBoundingClientRect().top - 16) < 1)));
  await d.click('[data-dmtab="settings"]');
  ok('…another tab from down there starts 16 px from the top (or the page is too short to scroll that far)', await d.evaluate(() => { const t = document.querySelector('#dmp-settings').getBoundingClientRect().top; return Math.abs(t - 16) < 2 || t > 16 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2; }));
  await dmTab(d, 'combat');
  await d.evaluate(() => scrollTo(0, 0));

  await shots(390, 844);
  await shots(320, 640);
  ok('320 px: nothing sideways', await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  ok('no page errors or CSP blocks', !d.errs.length, d.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
