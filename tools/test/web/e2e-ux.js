// The UX review's fixes (8 Nov 2026), so they stay fixed: small phones (320 px) without sideways scrolling or a
// squeezed character row, 44 px header buttons that never wrap, the ✓ of a theme's OK button never alone on a line,
// the front page's try-out link in the hero, its question for DMs, the DM feature card and the "need a D&D Beyond
// character" question, My characters first on the home page, Menno named in the footer and nowhere else (#686), and the DM
// screen asking before it takes a player off, makes a new table code or clears a running fight's turn order.
// Run: node tools/test/web/e2e-ux.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), errs = [];
  const ctxAt = async w => { const ctx = await b.newContext({ viewport: { width: w, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); } catch (_) {} });
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort()); const p = await ctx.newPage(); p.setDefaultTimeout(30000); watch(p, errs); return p; };
  const noSideways = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // ── Front page at 320 px ──
  const f = await ctxAt(320);
  await f.goto(B + '/', { waitUntil: 'networkidle' });
  ok('front page at 320 px: no sideways scroll', await noSideways(f), await f.evaluate(() => document.documentElement.scrollWidth));
  const top = await f.evaluate(() => { const r = document.querySelector('#who .toplogin').getBoundingClientRect(); return { h: r.height, lh: parseFloat(getComputedStyle(document.querySelector('#who .toplogin')).lineHeight) || 20 }; });
  ok('…the header’s “Roll in →” is a 44 px target on one line', top.h >= 44 && top.h < 44 + top.lh, top);
  ok('the hero has a try-out link under the big button', await f.evaluate(() => !!document.querySelector('.hero .herotry a[href="#try"]')));
  await f.click('.hero .herotry a'); await f.waitForSelector('#try[open]', { timeout: 5000 }).catch(() => {});
  ok('…and it opens the sample characters', await f.evaluate(() => document.querySelector('#try').open));
  await f.keyboard.press('Escape');
  ok('the questions include one for DMs, linking to the DM help', await f.evaluate(() => [...document.querySelectorAll('.faqlist summary')].some(s => /DM/.test(s.textContent)) && !!document.querySelector('.faqlist a[href="/help#dm"]')));
  ok('…and the FAQ structured data has it too', await f.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].some(s => /I’m the DM/.test(s.textContent))));
  // (8 Nov, Menno: the DM card replaced "Your sheet", still six cards; and a question saying you need a D&D Beyond character)
  const feats = await f.evaluate(() => [...document.querySelectorAll('.features li h3')].filter(h => !h.closest('.dmtools')).map(h => h.textContent.trim()));
  ok('six feature cards, one for the DM (rolls and turn order), none called “Your sheet”', feats.length === 6 && feats.some(x => /Run the table/.test(x)) && !feats.some(x => /Your sheet/.test(x)), feats);
  ok('a question says you need a D&D Beyond character, with the sample characters as the way to look first', await f.evaluate(() => [...document.querySelectorAll('.faqlist details')].some(d => /need a D&D\sBeyond\scharacter/.test(d.querySelector('summary').textContent) && !!d.querySelector('a[href="#try"]'))));
  ok('…and the FAQ structured data has it too', await f.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].some(s => /need a D&D\sBeyond\scharacter/.test(s.textContent))));
  ok('How it works, step II says where the link comes from', /address from the browser/.test(await f.textContent('.how .steps')));
  // #686 (Menno, 8 Dec): the footer's "Made with 🎲 by Menno" and its links name him; no other place does.
  const nameOutsideFooter = p => p.evaluate(() => { const c = document.body.cloneNode(true);
    // the footer's band, and on /support the same Made with line in the page's card (Menno, 11 Dec), may name him
    c.querySelectorAll('footer, .supportmain .foot-who, script, style, noscript, template').forEach(x => x.remove());
    return [c.textContent, document.title, ...[...document.querySelectorAll('head meta[content]')].map(m => m.content), ...[...document.querySelectorAll('body [aria-label], body [title], body img[alt]')]
      .filter(x => !x.closest('footer, .supportmain .foot-who')).map(x => [x.getAttribute('aria-label'), x.title, x.alt].join(' '))].join(' ').match(/.{0,40}menno.{0,40}/gi); });
  ok('the footer says “Made with 🎲 by Menno”', /Made with\s.{0,4}\s?by Menno/.test(await f.textContent('footer')), await f.textContent('footer'));
  for (const path of ['/', '/help', '/legal', '/support']) {
    if (path !== '/') await f.goto(B + path, { waitUntil: 'networkidle' });
    const hit = await nameOutsideFooter(f);
    ok('no place but the footer (and the Support card\'s Made with line) names Menno (' + path + ')', !hit, hit);
  }

  // ── Try-out sheet at 320 px: the HP drawer's OK keeps its ✓ on the same line ──
  await f.goto(B + '/try.html?c=brute', { waitUntil: 'networkidle' }); await f.waitForSelector('#vitals');
  await f.click('.hptile'); await f.waitForSelector('.hpfoot .done');
  const tick = await f.evaluate(() => { const b = document.querySelector('.hpfoot .done'), m = b.querySelector('.okmk'); if (!m) return { none: true };
    const r = document.createRange(); r.selectNodeContents(b.firstChild); const w = r.getClientRects(), last = w[w.length - 1], mk = m.getBoundingClientRect();
    return { word: last.top, tick: mk.top, h: last.height }; });
  ok('HP drawer at 320 px: the OK button’s ✓ sits on the line of its word', tick.none || Math.abs(tick.word - tick.tick) < tick.h / 2, tick);

  // ── Home at 320 px with a character ──
  const signUp = async (email, w, link) => {
    const p = await ctxAt(w); await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add');
    if (link) { await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForSelector('#vitals'); await p.waitForTimeout(800); }
    return p;
  };
  const k = await signUp('uxk' + t + '@example.test', 320, 'https://www.dndbeyond.com/characters/900000003');   // Kestra: the longest class line
  await k.goto(B + '/'); await k.waitForSelector('#mine .ch');
  const row = await k.evaluate(() => { const ch = document.querySelector('#mine .ch'), r = s => { const e = ch.querySelector(s); return e ? e.getBoundingClientRect() : null; };
    return { name: r('.open').width, sel: r('.vismenu summary').width, selH: r('.vismenu summary').height, selOneLine: r('.vismenu summary').height < 52,   /* #548: the sharing menu's button, was a <select> */ cont: !!ch.querySelector('.contbtn') }; });
  ok('home at 320 px: the character row keeps the name wide and the sharing button readable, 44 px tall', row.name >= 170 && row.sel >= 90 && row.selH >= 44 && row.selOneLine, row);
  ok('…with Continue → on the row (this sheet was the last one opened)', row.cont, row);
  ok('…and no sideways scroll', await noSideways(k));
  // (Menno, 8 Nov: My characters first, then Add a character; #874: the player-xxxxx username is a one-line nudge
  // at the foot of Add a character, leading to Settings, instead of a card of its own)
  const order = await k.evaluate(() => [...document.querySelectorAll('.htab[data-tab=chars] > .card')].map(c => c.classList.contains('mycard') ? 'mine' : c.classList.contains('addcard') ? 'add' : c.id === 'uname' ? 'name' : 'other'));
  ok('Characters tab: My characters first, then Add a character with the username nudge (still player-xxxxx), no username card', order.slice(0, 2).join() === 'mine,add' && !order.includes('name') && !!await k.$('.htab[data-tab=chars] .addcard .unnudge') && !await k.$('.htab[data-tab=chars] #uname'), order);
  const menu = await k.evaluate(() => { const r = document.querySelector('#tmbtn').getBoundingClientRect(); return [r.width, r.height]; });
  ok('the ☰ menu button is a 44 px target', menu[0] >= 44 && menu[1] >= 44, menu);

  // ── DM screen: a code table, Kestra joins; taking her off, a new code and New fight each ask first ──
  const d = await signUp('uxd' + t + '@example.test', 390);
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  const gap = await d.evaluate(() => { const a = document.querySelector('.dmintro').getBoundingClientRect(), c = document.querySelector('#dm .card').getBoundingClientRect(); return Math.round(c.top - a.bottom); });
  ok('DM screen: the intro doesn’t touch the first card', gap >= 8, gap);
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'UX table'); await d.click('#dmmakego');
  await d.waitForSelector('.dmtable .dmcode code', { state: 'attached' }); const code = await d.textContent('.dmtable .dmcode code');
  await k.evaluate(() => { const a = document.querySelector('#mine .ch .open'); if (a) a.click(); }); await k.waitForSelector('#vitals');
  await k.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await k.waitForSelector('#srcode'); await k.fill('#srcode', code); await k.click('[data-act=srtjoin]');
  await k.waitForFunction(() => SR.table && SR.table.name === 'UX table', null, { timeout: 10000 }).catch(() => {});
  await d.reload(); await d.waitForSelector('[data-kick]', { state: 'attached' }); await dmTab(d, 'settings');
  ok('the ✕ buttons have a visible “Take off the table” label', /Take off the table/.test(await d.textContent('.dmkick')));
  await d.click('[data-kick]'); await d.waitForSelector('.dmask');
  ok('✕ asks first, naming the player, with Cancel focused (a second Enter doesn’t confirm)', /Kestra/.test(await d.textContent('.dmask')) && await d.evaluate(() => document.activeElement && document.activeElement.id === 'dmaskno'));
  await d.click('#dmaskno');
  ok('…Cancel leaves her at the table', !await d.$('.dmask') && /Kestra/.test(await d.textContent('.dmtable')));
  await d.click('#dmnewcode'); await d.waitForSelector('.dmask');
  ok('New code asks first too', /new table code/i.test(await d.textContent('.dmask')));
  await d.click('#dmaskyes'); await d.waitForFunction(old => { const c = document.querySelector('.dmtable .dmcode code'); return c && c.textContent !== old; }, code, { timeout: 10000 }).catch(() => {});
  ok('…and Make a new code makes one', (await d.textContent('.dmtable .dmcode code')) !== code);
  // a fight with Kestra's Initiative in it: New fight asks before clearing it
  await dmTab(d, 'combat');
  await d.click('#dmfight'); await d.waitForTimeout(300);
  ok('New fight with nothing in it starts at once', !await d.$('.dmask'));
  await k.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await k.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {}); await k.waitForTimeout(500); await k.evaluate(() => closeRoll());
  await d.waitForFunction(() => document.querySelectorAll('.dmturnl li').length > 0, null, { timeout: 10000 }).catch(() => {});
  ok('after New code, the DM screen still gets the players’ rolls live (no reload)', await d.evaluate(() => document.querySelectorAll('.dmturnl li').length > 0));
  await d.click('#dmfight'); await d.waitForSelector('#dmturns .dmask', { timeout: 3000 }).catch(() => {});
  ok('…but with Initiative rolls in it, it asks first', !!await d.$('#dmturns .dmask'));
  await d.click('#dmaskno');
  ok('…Cancel keeps the order', await d.evaluate(() => document.querySelectorAll('.dmturnl li').length > 0));
  await dmTab(d, 'settings'); await d.click('[data-kick]'); await d.click('#dmaskyes'); await d.waitForFunction(() => !document.querySelector('[data-kick]'), null, { timeout: 10000 }).catch(() => {});
  ok('✕ then Take off: she is off the table', !await d.$('[data-kick]'));
  ok('the DM screen fits 320 px', await (async () => { await d.setViewportSize({ width: 320, height: 800 }); await d.waitForTimeout(200); return noSideways(d); })());

  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
