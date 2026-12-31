// DM Tools starts with the campaign (#1213, web/dm.js): the list at /dm, the open campaign in the address, quick campaigns.
// A DM with quick campaigns (phone and laptop), Pip's player who is co-DM of one, and a new DM.
// Checked: /dm is the list, also with one campaign; order, words and buttons of the cards; one tap to a running fight, drawn
// within 300 ms; reload, Back, Forward and two tabs keep the right campaign and tab; the list follows nothing live, sends no
// turn order and gives the fight's lock back; a fight stays as it was while another campaign shows, a hit after coming back
// is saved, and one that ended meanwhile stays ended; unsaved NPCs and items ask (link and Back); a "Delete?" doesn't come
// along; links to a campaign that's gone; offline at the first load and later; the co-DM; a quick campaign with its code in
// view, made once by a double press; pictures: one request for all, nothing moves; long names, large text, keyboard;
// sign-in keeps the address.
// Screens (dmcampaigns-*.png in $OUT) at 320, 390 and 1280, light and dark.
// Run: bash tools/verify.sh e2e-dmcampaigns
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const { B, ok, call, until, poll } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN, reducedMotion: 'reduce' };
    const at = p => new URL(p.url()).searchParams.get('table') || '', tab = p => p.evaluate(() => (document.querySelector('[data-dmtab][aria-selected="true"]') || { dataset: {} }).dataset.dmtab || '');
    const list = p => p.waitForSelector('#dmlisth').then(() => true, () => false);
    const make = async (p, n) => { await p.fill('#dmname', n); await p.click('#dmmakego'); await until(p, n => ((document.querySelector('.dmname') || {}).textContent || '') === n, n); return at(p); };
    const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const d = await watch.make(b, 'dmc' + t + '@example.test', { width: 1280, height: 900 }, false, O);
    const srv = async id => ((await call(d, '/api/collections/tables/records/' + id)).j || {}).turns;

    // ── a new DM: no list yet; a quick campaign in 2 taps and a name ──
    await d.goto(B + '/dm'); await d.waitForSelector('#dmmake');
    ok('no campaigns: no list, both ways to start', !(await d.$('.dmcamps')) && !!(await d.$('#dmname')) && /Become the DM/.test(await d.textContent('#dmbecome')));
    await d.click('#dmmakego'); ok('Create without a name says so, the box in focus', /name first/.test(await d.textContent('#dmmake')) && await d.evaluate(() => document.activeElement.id === 'dmname'));
    ok('…it says that a quick campaign is deleted after 30 days, prepared or not', /30 days without a roll/.test(await d.textContent('#dmmake')) && /even if you have prepared it/.test(await d.textContent('#dmmake')));
    await d.fill('#dmname', 'New Year one-shot'); await d.dblclick('#dmmakego'); await d.waitForSelector('.dmtabs');
    const A = at(d), tables = async () => (await call(d, '/api/tables')).j.tables, codeA = (await tables())[0].code;
    ok('a double press on Create makes one campaign, and it is in the address', !!A && (await tables()).length === 1);
    ok('…it opens on its Overview with the code in view', await tab(d) === 'overview' && await d.evaluate(c => { const n = document.querySelector('#dmoparty .dmcode code'), r = n && n.getBoundingClientRect(); return !!n && n.textContent === c && r.top > 0 && r.bottom < innerHeight; }, codeA));

    // ── one campaign: still the list; the card, the button, the ways back ──
    await d.goto(B + '/dm'); ok('one campaign: /dm is the list, no tabs', await list(d) && !(await d.$('.dmtabs')) && (await d.$$('.dmcamp')).length === 1);
    const card = await d.textContent('.dmcamp');
    ok('its card: name, kind, who is there, 30 days, Open', ['New Year one-shot', 'Quick campaign', 'Nobody at the table yet', '30 days', 'Open'].every(x => card.includes(x)) && !/Continue|round/.test(card), card);
    await d.click('#dmgo-' + A); await d.waitForSelector('.dmtabs'); ok('Open: that campaign, in the address, focus on its tab', at(d) === A && await d.evaluate(() => document.activeElement.id === 'dmt-overview'));
    await dmTab(d, 'items'); await d.reload(); await d.waitForSelector('.dmtabs'); ok('a reload stays in the campaign, on its tab', at(d) === A && await tab(d) === 'items');
    await d.goBack(); ok('browser Back: the list, focus on the campaign left', await list(d) && !at(d) && await d.evaluate(id => document.activeElement.id === 'dmgo-' + id, A));
    await d.goForward(); await d.waitForSelector('.dmtabs'); ok('Forward: the campaign and its tab again', at(d) === A && await tab(d) === 'items');
    ok('from 1100 px the name stands at the top of the side menu', await d.evaluate(() => { const n = document.querySelector('#dmallm'), r = n.getBoundingClientRect(); return /New Year one-shot/.test(n.textContent) && r.height >= 44 && r.bottom <= document.querySelector('#dmt-overview').getBoundingClientRect().top + 1 && !document.querySelector('#dmallh').getClientRects().length && !n.closest('[role="tablist"]'); }));
    await d.setViewportSize({ width: 390, height: 844 }); ok('…on a phone the way back is in the header card, 44 px', await d.evaluate(() => { const r = document.querySelector('#dmallh').getBoundingClientRect(); return r.height >= 44 && r.bottom <= innerHeight && !document.querySelector('#dmallm').getClientRects().length; }));
    await d.setViewportSize({ width: 1280, height: 900 });

    // ── a running fight: first, Continue, one tap to its order ──
    await watch.toList(d); await list(d); const L = 'Benachrichtigungseinstellungenüberprüfungskommission of Saltreach'.slice(0, 60), C = await make(d, L);
    await watch.toList(d); await list(d); const F = await make(d, 'Saltreach Crossing');
    await dmTab(d, 'combat'); await d.click('#foenew'); await d.fill('#foename', 'Goblin'); await d.fill('#foehp', '20'); await d.click('#foesave'); await d.click('[data-foeadd]'); await d.waitForSelector('.foerow');
    await d.click('#dmfight'); await d.click('#foeinit'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 1); await d.click('#dmnext'); await until(d, () => /Round 2/.test(document.querySelector('#dmturns').textContent));
    for (let i = 0; i < 50 && ((await srv(F)) || {}).round !== 2; i++) await d.waitForTimeout(100);
    const topics = []; d.on('request', r => { if (r.method() === 'POST' && /\/api\/realtime$/.test(r.url())) { try { topics.push(JSON.parse(r.postData()).subscriptions || []); } catch (_) {} } });
    const sent = [], sends = []; d.on('request', r => { if (/\/api\/tables\/turns$/.test(r.url())) { sent.push(r.postDataJSON()); sends.push(r); } });
    // (an order goes out again once the fight is saved, #1041: one that left the page before the way back was tapped doesn't count)
    const before = await srv(F), left = await d.evaluate(() => { const t = Date.now(); [...document.querySelectorAll('.dmall')].find(a => a.getClientRects().length).click(); return t; }); await list(d); await d.waitForTimeout(1500);
    const onList = sends.filter(r => !(r.timing().startTime < left && r.timing().startTime > 0)).map(r => r.postDataJSON());
    ok('on the list nothing of a campaign is followed live, and no turn order goes out', topics.length > 0 && !(topics[topics.length - 1] || []).some(x => /^(roll_feeds|tables|boards|foe_fights)\//.test(x)) && !onList.length, [topics[topics.length - 1], onList]);
    const d2 = await d.context().newPage(); d2.errs = []; watch(d2, d2.errs); d2.setDefaultTimeout(20000); await watch.openTable(d2, 'combat', F);
    ok('…a second tab takes the fight without "Use here"', await until(d2, () => !!document.querySelector('.foerow')) && !(await d2.$('#foeuse')));
    await watch.openTable(d2, 'npcs', C); await d.click('#dmgo-' + F); await d.waitForSelector('.foerow'); await d2.reload(); await d2.waitForSelector('.dmtabs');
    ok('two tabs on two campaigns: each keeps its own over a reload', at(d) === F && at(d2) === C && await tab(d2) === 'npcs'); await d2.close();
    await watch.toList(d); await list(d); await d.click('#dmgo-' + A); await d.waitForSelector('.dmtabs'); await d.click('#dmallm'); await list(d);
    const cards = await d.evaluate(() => [...document.querySelectorAll('.dmcamp')].map(x => x.textContent));
    ok('the fight comes first with its round and Continue, then the one opened last, then by name', /Saltreach Crossing[\s\S]*Fight running, round 2[\s\S]*Continue/.test(cards[0]) && /New Year/.test(cards[1]) && cards[2].includes(L) && cards.slice(1).every(x => /Open/.test(x) && !/Continue/.test(x)), cards);
    for (const [w, scheme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark'], [320, 'light']]) { await d.setViewportSize({ width: w, height: 844 }); await d.emulateMedia({ colorScheme: scheme }); await watch.still(d);
      await d.screenshot({ path: watch.shot('dmcampaigns-list-' + w + '-' + scheme + '.png'), fullPage: true });
      ok('the list at ' + w + ' px, ' + scheme + ': nothing wider than the screen, buttons 44 px', await fits(d) && await d.evaluate(() => [...document.querySelectorAll('.dmcamp .btn, #dmmakego, #dmbecome summary')].every(n => n.getBoundingClientRect().height >= 44))); }
    const cdp = await d.context().newCDPSession(d), size = n => cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 * n, fixed: 13 * n } }); await cdp.send('Page.enable'); await size(2);   /* the phone's own text size (#967) */ await watch.still(d); await d.screenshot({ path: watch.shot('dmcampaigns-list-320-200.png'), fullPage: true });
    { const wide = await d.evaluate(() => [...document.querySelectorAll('.dmcamp :is(h3,p,.btn)')].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent + n.scrollWidth + '/' + n.clientWidth).join()); ok('…320 px with 200 % text too', await fits(d) && !wide, wide); } await size(1);
    await d.setViewportSize({ width: 390, height: 844 }); await d.emulateMedia({ colorScheme: 'light' });
    const ms = await d.evaluate(id => { const a = performance.now(); document.getElementById('dmgo-' + id).click(); return document.querySelector('#dmp-combat:not([hidden]) #dmturns') ? performance.now() - a : 9999; }, F);
    ok('one tap on it: its Combat tab, within 300 ms', ms < 300 && at(d) === F && await tab(d) === 'combat', ms);
    ok('…the same order, turn and round as before the other campaign, here and on the server; nothing was sent for it', await until(d, () => /Round 2/.test(document.querySelector('#dmturns').textContent) && document.querySelectorAll('#dmturns li.on').length === 1) && JSON.stringify(await srv(F)) === JSON.stringify(before) && !sent.some(x => x.table !== F), [before, await srv(F), sent]);
    await d.click('.foerow .foehead'); await d.fill('#foeamt', '7'); await d.click('[data-foehurt]');
    ok('…a hit after coming back is saved on the server', await poll(d, async id => { const r = await (await fetch('/api/foes/fight?table=' + id, { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } })).json(); return !!r.fight && r.fight.copies.some(c => c.hp === 13); }, F));

    // the fight ends elsewhere while the list shows: it doesn't come back
    await watch.toList(d); await list(d); const x = await srv(F); ok('(ended on another screen)', (await call(d, '/api/tables/turns', { table: F, turns: null, from: null, ends: x.since, id: Date.now() })).s === 200);
    await d.click('#dmgo-' + F); await d.waitForSelector('.dmtabs'); await d.waitForTimeout(1500);
    ok('a fight that ended while the list showed stays ended, here and on the server', !((await srv(F)) || {}).since && await until(d, () => !document.querySelector('#dmend')), await srv(F));

    // ── a question asked in one campaign doesn't come along to the next ──
    await dmTab(d, 'settings'); await d.click('#dmleave'); await d.waitForSelector('#dmdelyes'); await watch.toTable(d, A); await d.waitForSelector('.dmtabs');
    ok('"Delete?" asked in one campaign isn\'t open in the next', at(d) === A && !(await d.$('#dmdelyes')) && await tab(d) === 'overview');

    // ── unsaved text asks first: the link and the browser's Back ──
    await watch.toList(d); await list(d); await d.click('#dmgo-' + F); await d.waitForSelector('.dmtabs');
    for (const [k, add, box, stay, leave] of [['npcs', '#npcnew', '#npcname', '#npcleaveno', '#npcleaveyes'], ['items', '#hbnew', '#hbname', '#hbleaveno', '#hbleaveyes']]) {
      await dmTab(d, k); await d.click(add + ':not([disabled])'); await d.fill(box, 'Half typed'); await dmTab(d, 'combat');
      await watch.toList(d); await d.waitForSelector(stay); await d.click(stay);
      ok(k + ': All campaigns asks; Keep writing keeps the text and the address', at(d) === F && await d.inputValue(box) === 'Half typed');
      await d.goBack(); await d.waitForSelector(stay); ok(k + ': so does the browser\'s Back', at(d) === F && await d.inputValue(box) === 'Half typed'); await d.click(stay);
      await d.goBack(); await d.click(leave); ok(k + ': Leave goes to the list', await list(d) && !at(d));
      await d.click('#dmgo-' + F); await d.waitForSelector('.dmtabs'); await dmTab(d, k); await d.waitForSelector(add + ':not([disabled])'); ok(k + ': …and no form is open after that', !(await d.$(box)));
    }

    // ── gone, and offline ──
    await d.goto(B + '/dm?table=nosuchtable0000#combat'); await list(d);
    ok('a link to a campaign that\'s gone: the list says so, the address is /dm', /isn’t there any more/.test(await d.textContent('.dmlistmsg')) && !at(d) && (await d.$$('.dmcamp')).length === 3);
    await call(d, '/api/tables/delete', { table: C }); await d.click('#dmgo-' + C); await d.waitForSelector('.dmlistmsg'); ok('one deleted elsewhere while the list shows: back on the list with that message', await list(d) && !(await d.$('#dmgo-' + C)));
    await d.route('**/api/tables', r => r.abort()); await d.click('#dmgo-' + F); await d.waitForSelector('.dmtabs'); await watch.toList(d); ok('no server later on: the list that was read stays, and opens', await list(d) && (await d.$$('.dmcamp')).length === 2);
    await d.goto(B + '/dm?table=' + F + '#rolls'); await d.waitForSelector('#dmretry'); await d.screenshot({ path: watch.shot('dmcampaigns-offline-390.png') }); await d.unroute('**/api/tables'); await d.click('#dmretry'); await d.waitForSelector('.dmtabs');
    ok('no server at the first load: Try again opens the campaign of the address', at(d) === F && await tab(d) === 'rolls');

    // ── a player joins with the code; the co-DM's list ──
    const p = await watch.make(b, 'dmcp' + t + '@example.test', { width: 390, height: 844 }, true, O); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
    ok('(a player joins with the code)', await watch.joinCode(p, codeA) === A); await watch.openTable(d, 'overview', A);
    ok('…then the code stays on the Overview, in one row under the party, with where to type it (#1236)', await until(d, c => { const n = document.querySelector('#dmoparty .dmopl + .dmcode.sm'); return !!n && n.querySelector('code').textContent === c && n.textContent.includes('type it at ' + location.host + '/map') && n.querySelector('[data-copy]').dataset.copy === c; }, codeA));
    for (const [w, cs] of [[1280, 'light'], [390, 'dark'], [390, 'light'], [320, 'light']]) { await d.setViewportSize({ width: w, height: 844 }); await d.emulateMedia({ colorScheme: cs }); await watch.still(d); await d.locator('#dmoparty').scrollIntoViewIfNeeded(); await d.screenshot({ path: watch.shot('dmcode-' + w + '-' + cs + '.png') });
      ok('…at ' + w + ' px, ' + cs + ': Copy is 44 px high, nothing wider than the page', await d.evaluate(() => document.querySelector('#dmoparty .dmcode [data-copy]').getBoundingClientRect().height >= 44 && document.documentElement.scrollWidth <= innerWidth), await d.evaluate(() => document.querySelector('#dmoparty .dmcode [data-copy]').getBoundingClientRect().height)); }
    await d.emulateMedia({ colorScheme: 'light' });
    ok('…a code on that page: the player lands on the map', await (async () => { const q = await p.context().newPage(); await q.goto(B + '/map'); await q.fill('#jcode', codeA); await q.click('#jgo'); return q.waitForURL('**/board/' + A).then(() => true, () => false).finally(() => q.close()); })());
    await call(d, '/api/tables/codm', { table: A, character: p.cid }); await p.goto(B + '/dm'); await list(p); const co = await p.textContent('.dmcamp');
    ok('the co-DM\'s list: the campaign they help run', (await p.$$('.dmcamp')).length === 1 && /co-DM/.test(co) && /1 character/.test(co), co);
    await p.click('.dmcamp a'); await p.waitForSelector('.dmtabs'); ok('…opens without the DM\'s own parts', !(await p.$('[data-dmtab="npcs"], .dmcode, #dmleave')) && !!(await p.$('.dmall')));

    // ── pictures: one request for them all, and nothing moves ──
    const { execFileSync } = require('child_process'), png = watch.shot('dmcampaigns-pic.png'); execFileSync('python3', ['-c', 'from PIL import Image;import sys;Image.new("RGB",(900,300),(40,90,120)).save(sys.argv[1])', png]);
    await d.setViewportSize({ width: 390, height: 844 }); await watch.openTable(d, 'settings', F); await d.setInputFiles('#dmcampimg .upzone [data-in="pick"]', png); await d.waitForSelector('#dmcampdel', { timeout: 20000 });
    let pics = 0; d.on('request', r => { if (/\/collections\/table_pics\/records/.test(r.url())) pics++; });
    await d.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput && e.sources.some(s => s.node && (s.node.nodeType === 1 ? s.node : s.node.parentElement || document.body).closest('main,.foot'))) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true }); });
    await d.route('**/api/files/**', async r => { await new Promise(z => setTimeout(z, 700)); await r.continue(); });
    const tops = () => d.evaluate(() => [...document.querySelectorAll('.dmcamp, #dmmake')].map(n => Math.round(n.getBoundingClientRect().top)).join()); let t0 = '';
    // (the pictures' list waits until the cards stand still in their own fonts, so only what the pictures move is counted)
    await d.route('**/table_pics/records**', async r => { await list(d); await watch.still(d); t0 = await tops(); await d.evaluate(() => { window.__cls = 0; }); await r.continue(); }, { times: 1 });
    await d.goto(B + '/dm'); await d.waitForSelector('.dmcban img');
    await until(d, () => { const i = document.querySelector('.dmcban img'); return i && i.complete && i.naturalWidth > 0; });
    const cls = await d.evaluate(() => window.__cls); ok('pictures: one request, and nothing moves when they come in (under 0.1)', pics === 1 && !!t0 && t0 === await tops() && cls < 0.1, [pics, cls, t0, await tops()]); await d.screenshot({ path: watch.shot('dmcampaigns-pictures-390.png'), fullPage: true });
    await d.unroute('**/api/files/**'); await d.route('**/api/files/table_pics/**', r => r.abort()); await d.route('**/api/files/*/*/**', r => r.abort()); await d.reload(); await list(d); ok('…one that fails leaves the icon', await until(d, () => !document.querySelector('.dmcban img') && !!document.querySelector('.dmcban .emo')));
    await d.unrouteAll({ behavior: 'ignoreErrors' });

    // ── keyboard only ──
    const head = d.waitForResponse(r => /table_pics\/records/.test(r.url())); await d.focus('#dmgo-' + F); await d.keyboard.press('Enter'); await d.waitForSelector('.dmtabs'); await d.keyboard.press('Shift+Tab'); await (await head).finished(); await watch.still(d);   // (the header is drawn again when its picture has been read)
    ok('keyboard: Enter opens; Shift+Tab goes to Open map, and the focus stays there when the header is drawn again', await d.evaluate(() => document.activeElement.id === 'dmopenmap')); await d.keyboard.press('Shift+Tab'); ok('…once more: the way back', await d.evaluate(() => document.activeElement.id === 'dmallh'));
    await d.focus('#dmallh'); await d.keyboard.press('Enter'); await list(d); ok('…Enter there: the list, focus on that campaign', await d.evaluate(id => document.activeElement.id === 'dmgo-' + id, F));

    // ── signed out: the sign-in brings the DM back to the campaign and the tab ──
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 }, ...O })).newPage(); s.errs = []; watch(s, s.errs); s.setDefaultTimeout(20000);
    await s.goto(B + '/dm?table=' + F + '#rolls'); await s.waitForURL(/next=/); await s.goto(s.url().split('#')[0] + '#signin'); await s.fill('input[name=email]', 'dmc' + t + '@example.test'); await s.evaluate(() => { document.querySelector('.pwbox').open = true; }); await s.fill('input[name=password]', watch.PW); await s.click('#pwgo');
    await s.waitForSelector('.dmtabs'); ok('signed out on a campaign\'s address: after the sign-in that campaign and tab', at(s) === F && await tab(s) === 'rolls', s.url());

    // ── slow answers: they never touch the campaign opened meanwhile ──
    const G = (await call(d, '/api/tables', { name: 'Slow night', dm: true })).j.table.id; let let1; const g1 = new Promise(r => { let1 = r; });
    await watch.openTable(d, 'settings', G); await d.route('**/api/tables/delete', async r => { const a = await r.fetch(); await g1; await r.fulfill({ response: a }); }); await d.click('#dmleave'); await d.click('#dmdelyes');
    await watch.toList(d); await d.click('#dmgo-' + F); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await d.click('#hbnew:not([disabled])'); await d.fill('#hbname', 'Half typed');
    const seen = d.waitForResponse(r => /\/api\/tables$/.test(r.url())); let1(); await seen; await watch.still(d);
    ok('a slow Delete of one campaign leaves the one opened meanwhile, with its unsaved text', at(d) === F && await d.inputValue('#hbname') === 'Half typed'); await d.unroute('**/api/tables/delete');
    await d.click('#hbclose'); await d.click('#hbleaveyes'); await dmTab(d, 'settings');
    await d.route('**/api/tables**', r => r.abort()); await d.click('#dmnewcode'); await d.click('#dmaskyes'); await d.waitForSelector('#dmretry'); await d.goBack(); ok('an action without a connection, then Back: the list that was read, not the offline card', await list(d)); await d.goForward();
    ok('…and Forward: the campaign', await d.waitForSelector('.dmtabs').then(() => true, () => false) && at(d) === F); await d.unroute('**/api/tables**');

    // ── Delete: the list ──
    await watch.openTable(d, 'settings', F); await d.click('#dmleave'); await d.click('#dmdelyes'); ok('Delete: then the list, without it', await list(d) && !(await d.$('#dmgo-' + F)) && !at(d) && !(await d.$('.dmlistmsg')));
    ok('no page errors or CSP blocks', [d, d2, p, s].every(q => !q.errs.length), [d, d2, p, s].map(q => q.errs.slice(0, 3)));
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
