// The DM's board tools as a left rail (#538 job 1; spec: project doc claude/map-mode-rework-spec.md; code:
// web/board-bar.js, web/board.css "Left rail"). Before, 19 tools sat in one bottom bar that scrolled sideways at
// 1024–1440 px (#370) and panels opened left or right, two at once. Checks, as the DM:
// - at 390, 1024, 1280 and 1920 px every tool is reachable: each group's flyout opens beside the rail and every tool
//   in it lies fully inside the window, and nothing on the page scrolls sideways;
// - the groups: View, Mark, Build the map, Table; Undo, Redo, the save state and the movement mode are top right;
// - one flyout and one panel at a time (Stickers, then Maps, then Marks, then Handouts: only the last is open);
// - Escape closes the open flyout, then the open panel; a tap on the map closes the flyout;
// - after a change the save state says Saved; Lock reads "Lock tokens";
// - #866: at 1440, 1024 and 390 every tool's options (Maps, Grid, Walls, Cover, Fog, Stickers, Handouts, Scenes, Marks)
//   open in one place (on the right under the top bar, or a bottom sheet on a phone) with one ✕ and Escape; how-to text folds behind
//   "?" in every panel at once; at 320 every Marks tool fits (M9).
// - #1281: a tool picked with the keyboard puts the focus on its panel's ✕, with no movement; Escape, Enter on the ✕ and a tool
//   without a panel give it back to the group's button; with a mouse nothing takes the focus.
// Screenshots: the rail with a flyout open and with a panel open, at 390 and 1280, light and dark, and the Marks
// tools at 320 (boardbar-*.png).
// Run: node tools/test/web/e2e-boardbar.js [server URL], or through bash tools/verify.sh e2e-boardbar.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB' });
    const d = await ctx.newPage(); d.setDefaultTimeout(30000); const errs = []; watch(d, errs);
    await watch.signUp(d, B, 'bbar' + Date.now() + '@example.test');
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Bar night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
    const id = await d.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; return ((await (await fetch('/api/tables', { headers: { Authorization: tk } })).json()).tables || [])[0].id; });
    await d.goto(B + '/board/' + id); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
    await d.waitForFunction(() => document.body.classList.contains('dm') && document.querySelector('#bskbtn.bdmo') && document.querySelector('#bhobtn') && document.querySelector('.brg[data-g=mark] #bdrawbtn'));

    const groups = () => d.evaluate(() => [...document.querySelectorAll('#bbar > .brg')].filter(g => !g.hidden).map(g => g.dataset.g));
    ok('the rail\'s groups: View, Mark, Build the map, Table', JSON.stringify(await groups()) === '["view","mark","build","table"]', await groups());
    const where = await d.evaluate(() => ({ undo: !!document.querySelector('.btop #bcl #bundo'), redo: !!document.querySelector('.btop #bcl #bredo'), save: !!document.querySelector('.btop #bcl #bsave'),
      mode: (document.querySelector('.btop #bcl #bmode') || {}).textContent, lock: (document.querySelector('#bfly-table #block .blab') || {}).textContent,
      build: [...document.querySelectorAll('#bfly-build > .bb')].map(b => b.id), view: [...document.querySelectorAll('#bfly-view > .bb')].map(b => b.id || b.dataset.act) }));
    ok('Undo, Redo, the save state and the movement mode are top right ("Free movement")', where.undo && where.redo && where.save && where.mode === 'Free movement', where);
    ok('Build the map holds Maps, Grid, Walls, Cover, Fog and Stickers, in that order', where.build.join() === 'bmapsbtn,bgridbtn,bwallbtn,bcoverbtn,bfogbtn,bskbtn', where.build);
    // (Go to, #691: there, hidden until the board has 2 maps)
    ok('View holds Fit, Show all, Go to, Follow me and Minis mode; the lock reads "Lock tokens"', where.view.join() === 'fit,all,bgoto,bfollow,bminibtn' && where.lock === 'Lock tokens', where);

    // every tool reachable at four widths, nothing scrolls sideways
    const reach = () => d.evaluate(async () => {
      const out = { side: document.documentElement.scrollWidth > innerWidth + 1, bad: [], n: 0 };
      for (const g of document.querySelectorAll('#bbar > .brg:not([hidden])')) {
        const gb = g.querySelector('.brgb'), f = g.querySelector('.bfly');
        if (!f) { const r = gb.getBoundingClientRect(); out.n++; if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.bad.push(gb.id); continue; }
        gb.click(); await new Promise(r => requestAnimationFrame(r));
        for (const t of f.querySelectorAll('.bb')) { if (t.hidden || getComputedStyle(t).display === 'none') continue; out.n++;
          const r = t.getBoundingClientRect(); if (!r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.bad.push(t.id || t.dataset.act); }
        gb.click();
      }
      out.side = out.side || document.documentElement.scrollWidth > innerWidth + 1; return out; });
    for (const w of [390, 1024, 1280, 1920]) {
      await d.setViewportSize({ width: w, height: w === 390 ? 844 : 800 });
      const r = await reach();
      ok(w + ' px: every tool (' + r.n + ') opens fully inside the window, nothing scrolls sideways', !r.bad.length && !r.side && r.n >= 15, r);
    }
    await d.setViewportSize({ width: 1280, height: 800 });

    // one flyout at a time; a tap on the map and Escape close it
    const flys = () => d.evaluate(() => [...document.querySelectorAll('.bfly:not([hidden])')].map(f => f.id));
    await d.click('.brg[data-g=view] .brgb'); await d.click('.brg[data-g=build] .brgb');
    ok('one flyout at a time (View, then Build: only Build is open)', JSON.stringify(await flys()) === '["bfly-build"]', await flys());
    await d.keyboard.press('Escape');
    ok('Escape closes the open flyout', !(await flys()).length, await flys());
    await d.click('.brg[data-g=table] .brgb'); await d.mouse.click(700, 450);
    ok('a tap on the map closes it', !(await flys()).length, await flys());

    // one panel at a time; Escape closes it
    const panels = () => d.evaluate(() => [...document.querySelectorAll('#bpanel, .bpanel, #bdtools, #bwtools')].filter(p => !p.hidden && getComputedStyle(p).display !== 'none').map(p => p.id));
    await watch.tool(d, '#bskbtn'); await d.waitForSelector('#bskpanel:not([hidden])');
    ok('picking a tool closes its flyout', !(await flys()).length, await flys());
    await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel:not([hidden])');
    ok('Stickers, then Maps: only Maps is open', JSON.stringify(await panels()) === '["bpanel"]', await panels());
    await d.click('#bdrawbtn'); await d.waitForSelector('#bdtools:not([hidden])');
    ok('then Marks: only the marks row', JSON.stringify(await panels()) === '["bdtools"]', await panels());
    await watch.tool(d, '#bhobtn'); await d.waitForSelector('#bhopanel:not([hidden])');
    ok('then Handouts: only Handouts', JSON.stringify(await panels()) === '["bhopanel"]', await panels());
    await d.click('#bstage', { position: { x: 900, y: 500 } });
    ok('a tap on the map closes a list panel (Handouts)', !(await panels()).length, await panels());
    await watch.tool(d, '#bmapsbtn'); await d.waitForSelector('#bpanel:not([hidden])');
    for (const scheme of ['light', 'dark']) { await d.emulateMedia({ colorScheme: scheme }); await d.screenshot({ path: watch.shot('boardbar-1280-' + scheme + '-panel.png') }); }
    await d.keyboard.press('Escape');
    ok('Escape closes the open panel (Maps)', !(await panels()).length && (await d.getAttribute('#bmapsbtn', 'aria-pressed')) === 'false', await panels());
    await watch.tool(d, '#bskbtn'); await d.waitForSelector('#bskpanel:not([hidden])'); await d.keyboard.press('Escape');
    ok('…and Stickers', !(await panels()).length, await panels());

    // a change: the save state, the lock's words
    await watch.tool(d, '#block');
    await d.waitForFunction(() => document.querySelector('#block').getAttribute('aria-pressed') === 'true');
    await d.waitForFunction(() => !document.querySelector('#bsave').hidden && document.querySelector('#bsave').textContent === 'Saved', null, { timeout: 10000 }).catch(() => {});
    ok('after a change the save state says Saved', await d.evaluate(() => !document.querySelector('#bsave').hidden && document.querySelector('#bsave').textContent === 'Saved'));
    ok('the lock on reads "Tokens locked"', (await d.textContent('#block .blab')) === 'Tokens locked', await d.textContent('#block .blab'));
    await watch.tool(d, '#block'); await d.waitForFunction(() => document.querySelector('#block').getAttribute('aria-pressed') === 'false');

    // the keyboard: Enter on a group opens it and focuses its first tool
    await d.focus('.brg[data-g=view] .brgb'); await d.keyboard.press('Enter');
    ok('Enter on a group opens it with its first tool focused', await d.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'fit'));
    await d.keyboard.press('Escape');
    ok('Escape gives focus back to the group button', await d.evaluate(() => document.activeElement && document.activeElement.matches('.brg[data-g=view] .brgb')));

    // #1281: the focus follows the keyboard into a panel and back
    { const at = () => d.evaluate(() => { const a = document.activeElement, p = a && a.closest('.bpanel,.bdtools'), g = a && a.closest('.brg'); return p && a.matches('.bpx') ? 'x of ' + p.id : g && a.matches('.brgb') ? 'group ' + g.dataset.g : a ? a.tagName + (a.id ? '#' + a.id : '') : 'none'; });
      const bad = [], pick = async (g, id) => { await d.focus('.brg[data-g=' + g + '] .brgb'); await d.keyboard.press('Enter'); if (id) { await d.focus('#' + id); await d.keyboard.press('Enter'); } await d.waitForFunction(() => ![...document.querySelectorAll('.bpanel')].some(p => p.getClientRects().length && /Opening [^.]*…/.test(p.textContent))).catch(() => {}); await watch.still(d); };   // (a panel that paints itself again when its list arrives keeps the focus)
      await d.emulateMedia({ reducedMotion: 'no-preference' });
      for (const [g, id, box] of [['build', 'bmapsbtn', 'bpanel'], ['build', 'bgridbtn', 'bpanel'], ['build', 'bwallbtn', 'bwtools'], ['build', 'bfogbtn', 'bpanel'], ['build', 'bskbtn', 'bskpanel'], ['table', 'bhobtn', 'bhopanel' /* its title box takes the focus */], ['table', 'bscbtn', 'bscpanel'], ['mark', '', 'bdtools']]) {
        for (const how of id === 'bhobtn' ? ['Escape'] : ['Escape', 'Enter']) { await pick(g, id); const inn = await at(); await d.keyboard.press(how); await watch.still(d); const out = await at(); const open = (await panels()).join();
          if ((id === 'bhobtn' ? inn !== 'INPUT#bhotitle' : inn !== 'x of ' + box) || out !== 'group ' + g || open) bad.push({ id: id || g, how, inn, out, open }); } }
      ok('a tool picked with Enter: the focus goes to its panel\'s ✕; Escape and Enter there give it back to the group\'s button (#1281)', !bad.length, bad);
      await d.focus('.brg[data-g=build] .brgb'); await d.keyboard.press('Enter'); await d.focus('#bmapsbtn');
      const run = await d.evaluate(() => new Promise(r => { document.addEventListener('click', () => requestAnimationFrame(() => r(document.querySelector('#bpanel').getAnimations().length)), { once: true }); setTimeout(() => document.querySelector('#bmapsbtn').click(), 0); }));
      ok('…and the panel stands there at once, no movement', run === 0, run); await d.keyboard.press('Escape');
      await pick('view', ''); await d.keyboard.press('Enter'); await watch.still(d);
      ok('a tool without a panel (Fit): the focus goes back to its group', (await at()) === 'group view', await at());
      await watch.tool(d, '#bmapsbtn'); await watch.still(d); const mouse = await at();
      ok('with a mouse the ✕ takes no focus', !/^x of/.test(mouse), mouse); await d.keyboard.press('Escape'); await d.emulateMedia({ reducedMotion: 'reduce' }); }

    for (const [w, h] of [[1280, 800], [390, 844]]) {
      await d.setViewportSize({ width: w, height: h });
      for (const scheme of ['light', 'dark']) { await d.emulateMedia({ colorScheme: scheme });
        await d.click('.brg[data-g=build] .brgb'); await d.waitForFunction(() => getComputedStyle(document.querySelector('#bfly-build')).opacity === '1'); await d.screenshot({ path: watch.shot('boardbar-' + w + '-' + scheme + '-build.png') }); await d.keyboard.press('Escape'); }
    }
    // #866 (M8, M9): one pattern for every tool's options: a panel beside the rail (tablet and computer) or a bottom
    // sheet (phone), each with one ✕ and no "Close" or "Done" word; Escape closes it; how-to text folds behind "?"
    const TOOLS = ['bmapsbtn', 'bgridbtn', 'bwallbtn', 'bcoverbtn', 'bfogbtn', 'bskbtn', 'bhobtn', 'bscbtn', 'bdrawbtn'];
    const openOne = async id => { if (id === 'bdrawbtn') await d.click('#bdrawbtn'); else await watch.tool(d, '#' + id);
      await d.waitForFunction(() => [...document.querySelectorAll('#bpanel, .bpanel, #bdtools, #bwtools')].some(p => !p.hidden && getComputedStyle(p).display !== 'none')); };
    const shape = () => d.evaluate(() => { const ps = [...document.querySelectorAll('#bpanel, .bpanel, #bdtools, #bwtools')].filter(p => !p.hidden && getComputedStyle(p).display !== 'none');
      const p = ps[0], r = p.getBoundingClientRect(), rail = document.querySelector('#bbar').getBoundingClientRect(), btns = [...p.querySelectorAll('button')].filter(b => getComputedStyle(b).display !== 'none');
      return { n: ps.length, id: p.id, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), rail: Math.round(rail.right), H: innerHeight, W: innerWidth,
        x: btns.filter(b => b.textContent.trim() === '✕' && /close/i.test(b.getAttribute('aria-label') || '')).length, words: btns.filter(b => /^(close|done)$/i.test(b.textContent.trim())).map(b => b.textContent.trim()) }; });
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
      await d.setViewportSize({ width: w, height: h });
      const bad = [];
      for (const id of TOOLS) {
        await openOne(id); const s = await shape();
        const place = w > 640 ? s.right >= s.W - 24 && s.right <= s.W && s.top <= 80 : s.bottom >= s.H - 24 && s.left <= 12 && s.right >= s.W - 12;
        if (s.n !== 1 || !place || s.x !== 1 || s.words.length) bad.push(Object.assign({ tool: id }, s));
        await d.keyboard.press('Escape');
        if (await d.evaluate(() => [...document.querySelectorAll('#bpanel, .bpanel, #bdtools, #bwtools')].some(p => !p.hidden && getComputedStyle(p).display !== 'none'))) bad.push({ tool: id, escape: 'still open' });
      }
      ok(w + ' px: every tool\'s options open ' + (w > 640 ? 'on the right under the top bar' : 'as a bottom sheet') + ', one at a time, with one ✕ (no "Close" or "Done"), and Escape closes them', !bad.length, bad);
    }
    // the "?": the Fog panel's how-to text is folded until it's pressed, then shown in every panel (Walls' hint too)
    await d.setViewportSize({ width: 1280, height: 800 });
    const png = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, 600, 400); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
    await d.setInputFiles('#bfile', { name: 'room.png', mimeType: 'image/png', buffer: png });
    await d.waitForFunction(() => document.querySelector('#bempty') && document.querySelector('#bempty').hidden, null, { timeout: 20000 }); await d.keyboard.press('Escape');
    await watch.tool(d, '#bfogbtn'); await d.waitForSelector('#bpanel:not([hidden]) .bhelpbtn');
    const how = () => d.evaluate(() => [...document.querySelectorAll('#bpanel .bhow, #bwtools .bdhint')].filter(e => e.getClientRects().length).length);
    ok('Fog: no how-to paragraphs until "?" is pressed', (await how()) === 0, await how());
    await d.click('#bpanel .bhelpbtn');
    ok('…then they show, and the "?" reads as pressed', (await how()) > 0 && (await d.getAttribute('#bpanel .bhelpbtn', 'aria-expanded')) === 'true', await how());
    await watch.tool(d, '#bwallbtn'); await d.waitForSelector('#bwtools:not([hidden])');
    ok('…and stay shown in the next panel (Walls\' hint)', (await how()) > 0);
    await d.click('#bwtools .bhelpbtn'); await d.keyboard.press('Escape');
    // M9: the Marks tools all fit a 320 px phone
    await d.setViewportSize({ width: 320, height: 568 }); await d.click('#bdrawbtn'); await d.waitForSelector('#bdtools:not([hidden])');
    const cut = await d.evaluate(() => [...document.querySelectorAll('#bdtools button')].filter(b => getComputedStyle(b).display !== 'none').map(b => { const r = b.getBoundingClientRect(); return { b: (b.textContent || b.getAttribute('aria-label')).trim(), l: r.left, r: r.right, t: r.top, bt: r.bottom }; })
      .filter(r => r.l < 0 || r.r > innerWidth || r.t < 0 || r.bt > innerHeight));
    ok('320 px: every Marks tool (Arrow and Clear mine too) lies inside the window', !cut.length, cut);
    await d.screenshot({ path: watch.shot('boardbar-320-marks.png') }); await d.keyboard.press('Escape');
    ok('no page errors', !errs.length, errs);
  } finally { await b.close(); }
})();
