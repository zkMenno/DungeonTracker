// The Help page (/help.html): its sections and contents links, the pictures, the links to it (front page questions,
// footer, the home ☰ and the sheet's ☰), the sticky topic menu on a phone and a computer (#81), no unfilled {{placeholders}}, nothing loaded from other sites, and that it
// fits a phone (no sideways scroll at 390 px), reads on a computer, and works offline once opened.
// Run: node tools/test/web/e2e-help.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Needs no account: the page is public (the ☰ checks open the try-out sheet).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [], outside = new Set();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://stats.dungeontracker.com/**', r => r.abort());
  const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(20000);
  p.on('request', r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== B && u.origin !== 'https://stats.dungeontracker.com') outside.add(u.host); });

  await p.goto(B + '/help.html');
  const info = await p.evaluate(() => ({
    secs: [...document.querySelectorAll('.helpsec')].map(s => s.id),
    toc: [...document.querySelectorAll('.helptoc a')].map(a => a.getAttribute('href').slice(1)),
    imgs: [...document.querySelectorAll('.helpshot img')].map(i => ({ src: i.getAttribute('src'), alt: i.alt, w: i.width, h: i.height })),
    title: document.title, wide: document.documentElement.scrollWidth }));
  ok('the page has its sections (at least 10), each with its own address', info.secs.length >= 10 && info.secs.every(Boolean), info.secs);
  ok('…and the contents list links to every section, in order', JSON.stringify(info.toc) === JSON.stringify(info.secs), info.toc);
  ok('the title says Help', /^Help/.test(info.title), info.title);
  ok('every {{placeholder}} is filled in', !/\{\{/.test(await p.content()));
  ok('every picture has a description, a size and a file in /media/help/', info.imgs.length >= 6 && info.imgs.every(i => i.alt.length > 10 && i.w > 0 && i.h > 0 && /^\/media\/help\/[a-z-]+\.webp$/.test(i.src)), info.imgs);
  const loaded = await p.evaluate(async () => { const imgs = [...document.querySelectorAll('.helpshot img')];
    imgs.forEach(i => { i.loading = 'eager'; });
    await Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    return imgs.filter(i => !i.naturalWidth).map(i => i.getAttribute('src')); });
  ok('…and every picture loads', !loaded.length, loaded);
  ok('no sideways scroll on a phone (390 px)', info.wide <= 390, info.wide);
  // offline: a page you've opened once comes from the service worker's saved copy (the text; pictures you scrolled past too)
  await p.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready); await p.reload(); await p.waitForTimeout(800);
  await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(800);
  ok('opened once, the Help page works offline', await p.evaluate(() => document.querySelectorAll('.helpsec').length >= 10));
  await ctx.setOffline(false);
  // search: one word narrows the sections and the contents; nonsense shows the "nothing matches" line; empty shows all
  await p.fill('#helpq', 'verify'); await p.waitForTimeout(150);
  const sr = await p.evaluate(() => ({ shown: [...document.querySelectorAll('.helpsec')].filter(s => !s.hidden).map(s => s.id), toc: [...document.querySelectorAll('.helptoc li')].filter(l => !l.hidden).length, count: document.getElementById('helpcount').textContent }));
  ok('search "verify": only the sections that mention it, the contents narrowed too, and a count', sr.shown.length >= 1 && sr.shown.length < 13 && sr.shown.includes('sharing') && sr.toc === sr.shown.length && /^\d+ section/.test(sr.count), sr);
  await p.fill('#helpq', 'zzqx'); await p.waitForTimeout(150);
  ok('…a word nothing has: no sections, and the "nothing matches" line', await p.evaluate(() => ![...document.querySelectorAll('.helpsec')].some(s => !s.hidden) && !document.getElementById('helpnone').hidden));
  await p.fill('#helpq', ''); await p.waitForTimeout(150);
  ok('…empty: every section again', await p.evaluate(() => ![...document.querySelectorAll('.helpsec')].some(s => s.hidden)));
  // the sticky topic menu on a phone (#81): a bar that stays at the top naming the topic in view, a drop-down of every topic
  await p.goto(B + '/help.html'); await p.waitForTimeout(300);
  const menu = () => p.evaluate(() => { const n = document.querySelector('.helpnav'), b = n && n.querySelector('.helpnavbtn'), l = document.getElementById('helpnavlist');
    if (!n) return null; const r = b.getBoundingClientRect(), cur = l.querySelector('[aria-current]');
    return { barTop: Math.round(r.top), barShown: r.height > 40 && getComputedStyle(b).display !== 'none', now: n.querySelector('.helpnavnow').textContent, open: b.getAttribute('aria-expanded'),
      listShown: getComputedStyle(l).display !== 'none', topics: [...l.querySelectorAll(':scope > ol > li')].filter(x => !x.hidden).map(x => x.querySelector('a').getAttribute('href').slice(1)),
      current: cur && cur.getAttribute('href').slice(1), subsShown: [...l.querySelectorAll('.helpnavsub')].filter(x => getComputedStyle(x).display !== 'none').length,
      sideways: document.documentElement.scrollWidth > innerWidth }; });
  let m = await menu();
  ok('phone: the topic menu is a bar, closed, listing every section in order', m && m.barShown && m.open === 'false' && !m.listShown && m.topics.join() === info.secs.join(), m);
  await p.evaluate(() => { const h = document.getElementById('rolling'); scrollTo(0, h.getBoundingClientRect().top + scrollY - 60); }); await p.waitForTimeout(250);
  m = await menu();
  ok('…scrolled to Rolling: the bar stays at the top and names it, its line highlighted', m.barTop >= 0 && m.barTop <= 12 && m.now === await p.textContent('#rolling-h') && m.current === 'rolling', m);
  await p.evaluate(() => { const h = document.querySelectorAll('#rolling h3')[1]; scrollTo(0, h.getBoundingClientRect().top + scrollY - 100); }); await p.waitForTimeout(250);
  m = await menu();
  ok('…further down, the subheading in view is the highlighted line, under its topic', m.current === await p.evaluate(() => document.querySelectorAll('#rolling h3')[1].id) && /^rolling-/.test(m.current), m);
  await p.click('.helpnavbtn'); await p.waitForTimeout(300); m = await menu();
  ok('…tapping the bar opens the drop-down, with only the current topic\'s subheadings', m.open === 'true' && m.listShown && m.subsShown === 1 && !m.sideways, m);
  await p.click('#helpnavlist a[href="#dm"]'); await p.waitForTimeout(400); m = await menu();
  ok('…picking a topic closes it and lands there, the bar naming it', m.open === 'false' && !m.listShown && m.now === await p.textContent('#dm-h')
    && await p.evaluate(() => { const r = document.getElementById('dm').getBoundingClientRect(); return r.top >= 40 && r.top < 140; }), m);
  await p.click('.helpnavbtn'); await p.keyboard.press('Escape'); await p.waitForTimeout(100); m = await menu();
  ok('…Escape closes it again, back on the bar', m.open === 'false' && await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('helpnavbtn')), m);
  await p.click('.helpnavbtn'); await p.mouse.click(20, 820); await p.waitForTimeout(100); m = await menu();
  ok('…and so does a tap outside it', m.open === 'false', m);
  await p.evaluate(() => scrollTo(0, 0)); await p.fill('#helpq', 'verify'); await p.waitForTimeout(150); m = await menu();
  ok('…a search narrows the menu like the contents', m.topics.length === sr.shown.length && m.topics.includes('sharing'), m);
  await p.fill('#helpq', '');
  // a section link from somewhere else lands on that section
  await p.goto(B + '/help.html#sharing'); await p.waitForTimeout(400);
  ok('/help.html#sharing lands on the sharing section', await p.evaluate(() => { const r = document.getElementById('sharing').getBoundingClientRect(); return r.top >= 0 && r.top < 200; }));
  // the links to the page
  await p.goto(B + '/');
  ok('the front page questions end with a link to Help', await p.evaluate(() => !!document.querySelector('.faqmore a[href="/help.html"]')));
  ok('the footer links to Help', await p.evaluate(() => !!document.querySelector('.foot-links a[href="/help.html"]')));
  await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
  await p.click('[data-act="menu"]'); await p.waitForTimeout(300);
  ok('the sheet\'s ☰ → Help links to the page', await p.evaluate(() => !!document.querySelector('#menubox a[href="/help.html"]')));
  // first-time tips on a sheet (§99): part 1 shown once on a fresh device, four steps, each outlining its subject; Got it ends them
  { const q = await ctx.newPage(); watch(q, errs);
    await q.addInitScript(() => { try { sessionStorage.setItem('tips-test', '1'); if (!sessionStorage.getItem('tips-cleared')) { localStorage.removeItem('dt-tips'); sessionStorage.setItem('tips-cleared', '1'); } } catch (_) {} });
    await q.goto(B + '/try.html?c=brute'); await q.waitForSelector('#tips', { timeout: 8000 }).catch(() => {});
    const t1 = await q.evaluate(() => ({ card: !!document.getElementById('tips'), outlined: !!document.querySelector('#vitals.tiptarget') }));
    ok('first visit: the tips card shows, and the tiles are outlined', t1.card && t1.outlined, t1);
    // the spotlight (Menno, 8 Nov): the rest dims, the tip's target sits in the lit box, and taps still reach the sheet
    const spot = () => q.evaluate(sel => { const s = document.getElementById('tipspot'), d = document.getElementById('tipdim'), el = document.querySelector(sel); if (!s || !d || !el) return null;
      const a = s.getBoundingClientRect(), b = el.getBoundingClientRect(), cs = getComputedStyle(s);
      return { around: a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom, dim: /evenodd/.test(d.style.clipPath) && getComputedStyle(d).backgroundColor !== 'rgba(0, 0, 0, 0)', through: cs.pointerEvents === 'none' && getComputedStyle(d).pointerEvents === 'none' }; }, '.tiptarget');
    let sp = await spot(); ok('…the screen dims around the tiles, which stay lit, and the sheet stays usable', sp && sp.around && sp.dim && sp.through, sp);
    await q.click('#tips [data-tip="1"]'); await q.waitForTimeout(400);
    sp = await spot(); ok('…step 2 (#96) lights the Core stats tile and says what its drawer holds', sp && sp.around && await q.evaluate(() => !!document.querySelector('[data-act="statsmenu"].tiptarget') && /armour, initiative, speed/.test(document.querySelector('#tips p').textContent)), sp);
    if (process.env.TIPS_SHOTS) await q.screenshot({ path: process.env.TIPS_SHOTS + '/tips-step2.png' });
    await q.click('#tips [data-tip="2"]'); await q.waitForTimeout(400);
    sp = await spot(); ok('…step 3 moves the spotlight to its own target', sp && sp.around, sp);
    await q.click('#tips [data-tip="3"]'); await q.waitForTimeout(400);
    sp = await spot(); ok('…step 4 lights the ☰ button and tells of Sync\'s sections', sp && sp.around && await q.evaluate(() => !!document.querySelector('[data-act="menu"].tiptarget') && /section by section/.test(document.querySelector('#tips p').textContent)), sp);
    ok('…its Help link opens in a new tab', await q.evaluate(() => { const a = document.querySelector('#tips p a[href="/help.html"]'); return !!a && a.target === '_blank' && /noopener/.test(a.rel); }));
    if (process.env.TIPS_SHOTS) await q.screenshot({ path: process.env.TIPS_SHOTS + '/tips-step4.png' });
    ok('…four steps, the last one says Got it', /Got it/.test(await q.textContent('#tips .btn.primary')));
    await q.click('#tips [data-tip="4"]'); await q.waitForTimeout(200);
    ok('…which closes them for good on this device', await q.evaluate(() => !document.getElementById('tips') && localStorage.getItem('dt-tips') === '1' && !document.querySelector('.tiptarget') && !document.getElementById('tipspot') && !document.getElementById('tipdim')));
    await q.reload(); await q.waitForTimeout(2200);
    ok('…and they don\'t come back', await q.evaluate(() => !document.getElementById('tips')));
    // part 2 (#82, #96): the first change of tab brings "Arrange your sheet", four steps, the first lighting the tab bar
    const shot = async n => { if (process.env.TIPS_SHOTS) await q.screenshot({ path: process.env.TIPS_SHOTS + '/' + n + '.png' }); };
    await q.click('.tab[data-tab="stats"]'); await q.waitForSelector('#tips[data-part="2"]', { timeout: 4000 }).catch(() => {});
    const t2 = await q.evaluate(() => ({ card: !!document.querySelector('#tips[data-part="2"]'), n: (document.querySelector('#tips .tiphead .muted') || {}).textContent, lit: !!document.querySelector('#tabs.tiptarget') }));
    ok('part 2: the first change of tab shows "Arrange your sheet", 1 of 4, with the tab bar lit', t2.card && t2.n === '1 of 4' && t2.lit, t2); await shot('tips-p2-1');
    await q.click('#tips [data-tip="1"]'); await q.waitForTimeout(400); await shot('tips-p2-2');
    ok('…↕ Sections floats at the bottom, so for that step the card moves to the top, clear of it', await q.evaluate(() => { const j = document.getElementById('jumpbtn'), c = document.getElementById('tips');
      if (!j || j.hidden) return true; const a = j.getBoundingClientRect(), r = c.getBoundingClientRect(); return c.classList.contains('attop') && r.bottom < a.top; }));
    await q.click('#tips [data-tip="2"]'); await q.waitForTimeout(400); await shot('tips-p2-3');
    ok('…step 3 (#96) lights the skills sort on the Stats tab and names Quick roll too', await q.evaluate(() => !!document.querySelector('.sksort.tiptarget') && /Stats tab and the lists in Roll/.test(document.querySelector('#tips p').textContent)));
    await q.click('#tips [data-tip="3"]'); await q.waitForTimeout(400); await shot('tips-p2-4');
    ok('…its drag step, with the attack cards on another tab, shows on its own without a spotlight', await q.evaluate(() => /hold an attack card/.test(document.querySelector('#tips p').textContent) && !document.getElementById('tipspot')));
    await q.click('#tips [data-tip="end"]'); await q.waitForTimeout(200);
    ok('…Skip tips ends part 2 for good (seen: parts 1 and 2)', await q.evaluate(() => !document.getElementById('tips') && localStorage.getItem('dt-tips') === '12'));
    await q.click('.tab[data-tab="combat"]'); await q.waitForTimeout(1200);
    ok('…another change of tab brings nothing', await q.evaluate(() => !document.getElementById('tips')));
    // ☰ → Help → Tips: any part again, seen or not
    await q.click('[data-act="menu"]'); await q.waitForTimeout(300); await q.click('#menubox [data-v="tips"]'); await q.waitForTimeout(200);
    ok('☰ → Help → Tips lists the three parts', await q.evaluate(() => [...document.querySelectorAll('#menubox [data-act="tipsreplay"]')].map(b => b.textContent).join('|') === 'Your sheet|Arrange your sheet|At the table'));
    await shot('tips-menu');
    await q.click('#menubox [data-act="tipsreplay"][data-n="3"]'); await q.waitForSelector('#tips[data-part="3"]', { timeout: 3000 }).catch(() => {});
    ok('…a part closes the menu and plays from its first step', await q.evaluate(() => !!document.querySelector('#tips[data-part="3"]') && !menuOpen && /Rolling with your table/.test(document.querySelector('#tips b').textContent)));
    await shot('tips-p3-1'); await q.click('#tips [data-tip="1"]'); await q.waitForTimeout(400); await shot('tips-p3-2'); await q.click('#tips [data-tip="2"]'); await q.waitForTimeout(400); await shot('tips-p3-3');
    await q.click('#tips [data-tip="3"]'); await q.waitForTimeout(200);
    ok('…and Got it closes it', await q.evaluate(() => !document.getElementById('tips') && !document.getElementById('tipspot')));
    await q.close(); }
  // reduced motion and a 320 px phone: part 2 for a player who saw only the old tips ("1"); the ring jumps, no glide
  { const rc = await b.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' }); await rc.route('https://stats.dungeontracker.com/**', r => r.abort());
    const q = await rc.newPage(); watch(q, errs);
    await q.addInitScript(() => { try { sessionStorage.setItem('tips-test', '1'); if (!sessionStorage.getItem('tips-set')) { localStorage.setItem('dt-tips', '1'); sessionStorage.setItem('tips-set', '1'); } } catch (_) {} });
    await q.goto(B + '/try.html?c=brute'); await q.waitForSelector('#vitals'); await q.waitForTimeout(1800);
    ok('seen the old tips ("1"): part 1 doesn\'t show again', await q.evaluate(() => !document.getElementById('tips')));
    await q.evaluate(() => goTab('stats')); await q.waitForSelector('#tips[data-part="2"]', { timeout: 4000 }).catch(() => {});
    await q.evaluate(() => goTab('combat')); await q.waitForTimeout(600);
    await q.click('#tips [data-tip="1"]'); await q.waitForTimeout(50);
    const rm = await q.evaluate(() => { const s = document.getElementById('tipspot'), c = document.getElementById('tips').getBoundingClientRect();
      return { anim: s ? s.getAnimations().length : -1, inside: c.left >= 0 && c.right <= innerWidth, wide: document.documentElement.scrollWidth <= innerWidth }; });
    ok('…but part 2 does; with reduced motion the ring jumps to the next target (no glide)', rm.anim <= 0, rm);
    ok('…and at 320 px the card fits the screen', rm.inside && rm.wide, rm);
    if (process.env.TIPS_SHOTS) await q.screenshot({ path: process.env.TIPS_SHOTS + '/tips-320.png' });
    await rc.close(); }
  // a computer: pictures beside the text
  await p.setViewportSize({ width: 1280, height: 900 }); await p.goto(B + '/help.html#sheet'); await p.waitForTimeout(300);
  ok('on a computer the pictures sit beside the text', await p.evaluate(() => { const f = document.querySelector('.helpshot'); return !!f && getComputedStyle(f).float === 'right'; }));
  // the topic menu on a computer: a side list beside the sections that stays in view, the topic in view highlighted
  const side = await p.evaluate(async () => { const n = document.querySelector('.helpnav'), l = document.getElementById('helpnavlist'), sec = document.getElementById('sync');
    scrollTo(0, sec.getBoundingClientRect().top + scrollY - 40); await new Promise(r => setTimeout(r, 250));
    const a = l.getBoundingClientRect(), s = sec.getBoundingClientRect(), cur = l.querySelector('[aria-current]');
    return { bar: getComputedStyle(n.querySelector('.helpnavbtn')).display, beside: a.right <= s.left && a.width >= 200, top: Math.round(a.top), current: cur && cur.getAttribute('href').slice(1),
      subs: [...l.querySelectorAll('.helpnavsub')].filter(x => getComputedStyle(x).display !== 'none').length, sideways: document.documentElement.scrollWidth > innerWidth }; });
  ok('computer: the topic menu is a side list beside the sections, staying in view, Sync highlighted', side.bar === 'none' && side.beside && side.top >= 0 && side.top <= 24 && /^sync/.test(side.current) && side.subs === 1 && !side.sideways, side);
  ok('nothing loaded from other sites', !outside.size, [...outside]);
  ok('no page errors', !errs.length, errs);
  await b.close();
})();
