// The home page's Campaigns tab (#321; web/index.js drawCampaigns, server: GET /api/tables and POST /api/ddb/campaign/{id}
// in server/pb_hooks/ddb.pb.js). Why: Menno tested with two D&D Beyond accounts, both characters verified in one campaign,
// and the tab said "No party yet" (it only listed sheets others had shared). Now each campaign of yours is a card:
//   1. a verified character in a campaign shows that campaign, with the others at its table, even with every sheet private
//   2. the tab is called Campaigns (and the help says so)
//   3. a card lists your characters in it; an unverified one has "Verify to join" right there, and it gives the code
//   4. Refresh re-reads your sheets from D&D Beyond: a character that joined a campaign after it was added shows up
//      (also within the server's 5-minute memory of the old answer), and only your own characters can be refreshed
//   5. the join box takes a D&D Beyond campaign link, a D&D Beyond join link, or a Dungeon Tracker table code
//   6. a verified character is at its campaign's table with no second check (and the join box says so)
//   1h. a character its owner sets Hidden (#806): their row says Hidden, and the other player's card loses it
// Screens at 390 × 844 and 1280 × 800 (campaigns-*.png in $OUT). Uses the saved D&D Beyond answers plus one written here
// (900000098, removed again at the end; 900000097, for a moment). Run: bash tools/verify.sh e2e-campaigns (a fresh local server).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = watch.B;
const FIX = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb'), WREN = 900000098, CAMP = '900200001';
const wren = campaign => fs.writeFileSync(path.join(FIX, WREN + '.json'), JSON.stringify({ id: WREN, success: true, message: 'Character successfully received.',
  data: { id: WREN, name: 'Wren Ashdown', campaign: campaign ? { id: +campaign, name: 'Saltreach Crossing' } : null } }));
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign(tok ? { Authorization: tok } : {}, J), body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; };
  // an account made by the superuser (REVIEW.md R11) with characters from the saved answers, every sheet private
  const account = async (n, ddbs) => {
    const email = n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: { id: d }, visibility: 'private' }, a.tok || a.token)).j);
    return { email, tok: a.token, id: a.record.id, chars };
  };
  const verify = c => api('/api/collections/characters/records/' + c.id, { verified: true }, su, 'PATCH');
  // earlier tests on this server may have left a proof on Pip or Corwin: clear them (a newer proof elsewhere unseats a copy)
  for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('(ddb_id=900000001 || ddb_id=900000002) && verified=true'), null, su)).j || {}).items || [])
    await api('/api/collections/characters/records/' + c.id, { verified: false }, su, 'PATCH');
  const page = async (vp) => { const ctx = await b.newContext({ viewport: vp || { width: 390, height: 844 }, colorScheme: 'dark', locale: 'en-GB' });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const signedIn = async (email, vp) => { const p = await page(vp); await p.goto(B + '/#signin'); await p.waitForSelector('#login'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#add', { state: 'attached' }); return p; };
  // the Campaigns tab, once the server's answer is drawn (data-ready on the list)
  const camps = async p => { await p.click('[data-hometab=party]'); await p.waitForSelector('#shared[data-ready]'); };
  const card = (p, camp) => p.$('.campcard[data-camp="' + camp + '"]');
  const shot = (p, name) => p.screenshot({ path: watch.shot('campaigns-' + name + '.png'), fullPage: true });
  try { fs.unlinkSync(path.join(FIX, WREN + '.json')); } catch (_) {}

  try {
    // ── 1. two players in Saltreach Crossing, both verified, both sheets private (Menno's test, 20 Nov) ──
    const ann = await account('cann', [900000002]);   // Pip
    const hal = await account('chal', [900000001]);   // Corwin
    await verify(ann.chars[0]); await verify(hal.chars[0]);
    // a synced sheet carries race and classes (the bare one written above has neither): the card's second line shows them (#527)
    await api('/api/collections/characters/records/' + ann.chars[0].id, { data: { id: 900000002, race: { name: 'Halfling' }, classes: [{ name: 'Warlock', level: 5 }] } }, su, 'PATCH');
    const a = await signedIn(ann.email);
    ok('2. the tab is called Campaigns', /Campaigns/.test(await a.textContent('[data-hometab=party]')) && !/Party/.test(await a.textContent('[data-hometab=party]')));
    await camps(a);
    const txt = await a.textContent('#shared');
    ok('1. a verified character in a campaign: never "No party yet"', !/No party yet/.test(txt), txt.slice(0, 200));
    ok('1. …the campaign has its own card, named', !!(await card(a, CAMP)) && /Saltreach Crossing/.test(txt));
    ok('1. …with the other player at its table, though his sheet is private', /Corwin Tidewell/.test(await a.textContent('.campcard[data-camp="' + CAMP + '"]')));
    ok('3. …and your own character in it, shown as joined', await a.$eval('.campcard[data-camp="' + CAMP + '"]', el => /Pip Mossbottom/.test(el.textContent) && !!el.querySelector('.campme .joined')));
    // #408 (Menno, 26 Nov): your own character's row shows its face (picture or initials) like the list rows do
    ok('3b. …with its picture or initials, like the list', await a.$eval('.campcard[data-camp="' + CAMP + '"] .campme1', el => { const f = el.querySelector('.open > .chpic'); return !!f && (!!f.querySelector('img') || !!f.dataset.i); }));
    // #527 (Menno, 1 Dec): your own character stands out, shows race, classes and level on a second line like the party's
    // rows, and has an Open character button to its sheet
    { const r = await a.$eval('.campcard[data-camp="' + CAMP + '"] .campme1', el => ({ hi: getComputedStyle(el).borderColor !== getComputedStyle(el.closest('.campcard')).borderColor,
        info: (el.querySelector('.campmeinfo') || {}).textContent || '', open: (el.querySelector('a.campopen') || {}).href || '', link: el.querySelector('.open').href }));
      ok('3c. …your own character is highlighted', r.hi, r);
      ok('3c. …with its classes and level on a line under the name', /[A-Za-z]+ \d+/.test(r.info), r);
      ok('3c. …and an Open character button to its sheet', !!r.open && r.open === r.link, r); }
    ok('6. verified: at the table without a second check (no Verify on the card)', !(await a.$('.campcard[data-camp="' + CAMP + '"] [data-claim]')));
    { const r = await api('/api/tables', null, ann.tok); const tb = (r.j.tables || []).find(x => x.kind === 'campaign');
      ok('6. …and the server has seated it', !!tb && tb.members.some(m => m.character === ann.chars[0].id), r.j); }
    // #969 item 7: on a phone "At the table" starts on the row's left edge, Open character ends on its right
    ok('3. …"At the table" on the left edge, Open character on the right (390 px)', await a.evaluate(() => { const r = document.querySelector('.campme1').getBoundingClientRect(), j = document.querySelector('.campme1 .joined').getBoundingClientRect(), o = document.querySelector('.campme1 .campopen').getBoundingClientRect();
      return j.left - r.left <= 16 && r.right - o.right <= 16 && Math.abs((j.top + j.bottom) - (o.top + o.bottom)) <= 4; }));
    await shot(a, 'verified-390');
    // #806: Hal sets Corwin Hidden; his own row says so, and Ann's card no longer lists him at the table
    await api('/api/collections/characters/records/' + hal.chars[0].id, { visibility: 'hidden' }, hal.tok, 'PATCH');
    { const hp = await signedIn(hal.email);
      ok('1h. Hidden: the owner\'s row says Hidden', /Hidden/.test(await hp.textContent('details.vismenu[data-vis="' + hal.chars[0].id + '"] summary')));
      await hp.context().close(); }
    await a.reload(); await a.waitForSelector('#add', { state: 'attached' }); await camps(a);
    ok('1h. …and the other player\'s card no longer lists him', !/Corwin Tidewell/.test(await a.textContent('.campcard[data-camp="' + CAMP + '"]')));
    await api('/api/collections/characters/records/' + hal.chars[0].id, { visibility: 'private' }, hal.tok, 'PATCH');

    // ── 3. an unverified copy in the same campaign: "Verify to join" on the card, which gives the code there ──
    const una = await account('cuna', [900000001]);   // a second Corwin, not verified
    const u = await signedIn(una.email);
    await camps(u);
    ok('3. unverified: the campaign card is there with "Verify to join"', !!(await u.$('.campcard[data-camp="' + CAMP + '"] [data-claim]')) && /Verify to join/.test(await u.textContent('.campcard[data-camp="' + CAMP + '"]')));
    await u.click('.campcard[data-camp="' + CAMP + '"] [data-claim]');
    await u.waitForSelector('.campcard[data-camp="' + CAMP + '"] .claim code');
    ok('3. …tapping it shows the code in the card', /^SHEET-[A-Z2-9]{6}$/.test(await u.textContent('.campcard[data-camp="' + CAMP + '"] .claim code')));
    await shot(u, 'unverified-390');
    // (#1335) yours first: the campaign you play in, then DM Tools, then the ones you haven't joined
    const order = p => p.evaluate(() => [...document.querySelectorAll('#shared > .card')].map(x => x.classList.contains('dmcard') ? 'DM Tools' : x.dataset.camp || 'text'));
    ok('a campaign not joined yet stands under DM Tools', (await order(u)).join() === 'DM Tools,' + CAMP, await order(u));
    { const file = path.join(FIX, '900000097.json'), data = { id: 900000097, name: 'Ashlin Vane', campaign: { id: 900200000, name: 'Ashen Coast' } };
      fs.writeFileSync(file, JSON.stringify({ id: data.id, success: true, message: 'Character successfully received.', data }));
      const two = (await api('/api/collections/characters/records', { ddb_id: data.id, owner: ann.id, pack: 'bare', data, visibility: 'private' }, ann.tok)).j; fs.unlinkSync(file);
      await a.reload(); await camps(a); const o = await order(a);
      ok('the campaign you play in comes first, then DM Tools, then one you haven\'t joined (by name it would be first)', o.join() === CAMP + ',DM Tools,900200000' && await a.evaluate(() => document.querySelector('.camprest').nextElementSibling.dataset.camp) === '900200000', o);
      const top = await a.evaluate(c => { scrollTo(0, 0); const r = document.querySelector('.campcard[data-camp="' + c + '"] .campopen').getBoundingClientRect(); return Math.round(r.bottom); }, CAMP);
      ok('…its Open button is on the first screen of a phone (390 x 844; ends at ' + top + ' px)', top <= 844, top);
      await shot(a, 'yours-first-390'); await api('/api/collections/characters/records/' + two.id, null, su, 'DELETE'); await a.reload(); await camps(a); }

    // ── 4. Refresh: a character added before it joined a campaign ──
    wren(null);
    const ren = await account('cren', [WREN]);
    const r = await signedIn(ren.email);
    await camps(r);
    { await r.route('**/api/tables', x => x.abort()); await r.reload(); await r.waitForSelector('#add', { state: 'attached' }); await camps(r); ok('4. the campaigns can\'t be read: says so, not "No campaigns yet"', /wouldn’t load/.test(await r.textContent('#shared')) && !/No campaigns yet/.test(await r.textContent('#shared')), await r.textContent('#shared'));
      await r.unroute('**/api/tables'); await r.reload(); await r.waitForSelector('#add', { state: 'attached' }); await camps(r); await r.waitForSelector('.campempty'); }
    ok('4. no campaign yet: an empty state that says what to do (not "No party yet")', !(await r.$('.campcard')) && !/No party yet/.test(await r.textContent('#shared')));
    await shot(r, 'empty-390');
    wren(CAMP);   // Wren joins Saltreach Crossing on D&D Beyond (within the server's 5-minute memory of the old answer)
    await r.click('#camprefresh');
    await r.waitForSelector('.campcard[data-camp="' + CAMP + '"]', { timeout: 15000 }).catch(() => null);
    ok('4. Refresh: the campaign shows up', !!(await card(r, CAMP)));
    ok('4. …and the server has the new campaign', (await api('/api/collections/characters/records/' + ren.chars[0].id, null, ren.tok)).j.campaign === CAMP);
    ok('4. another player can\'t refresh your character', (await api('/api/ddb/campaign/' + ren.chars[0].id, {}, ann.tok)).s === 403);
    ok('4. …nor someone signed out', (await api('/api/ddb/campaign/' + ren.chars[0].id, {})).s === 401);

    // ── 5. the join box ──
    const join = async (p, v) => { await p.fill('#campjoin input', v); await p.click('#campjoin button'); await p.waitForSelector('#campjoinmsg:not(:empty)'); return p.textContent('#campjoinmsg'); };
    let m = await join(a, 'https://www.dndbeyond.com/campaigns/' + CAMP);
    ok('5. a D&D Beyond campaign link to your campaign: says you\'re in (no second check, 6.)', /already/i.test(m) && !(await a.$('#campjoinmsg [data-claim]')), m);
    m = await join(u, 'dndbeyond.com/campaigns/' + CAMP);
    ok('5. …the same for an unverified one: points at Verify to join', /verify/i.test(m), m);
    m = await join(a, 'https://www.dndbeyond.com/campaigns/join/' + CAMP + '1629732372');
    ok('5. a D&D Beyond join link whose code starts with your campaign\'s id: that campaign', /already/i.test(m), m);
    m = await join(a, 'https://www.dndbeyond.com/campaigns/join/55021462738505316');
    ok('5. a join link for a campaign none of yours is in: join on D&D Beyond, then Refresh', /D&D Beyond/.test(m) && /Refresh/.test(m) && !!(await a.$('#campjoinmsg a[href="https://www.dndbeyond.com/campaigns/join/55021462738505316"]')), m);
    m = await join(a, 'https://www.dndbeyond.com/campaigns/7777777');
    ok('5. a campaign link none of yours is in: the same', /Refresh/.test(m), m);
    // a DM's code table: the code typed any which way seats Pip (one character: no picker)
    const dm = await account('cdm', []);
    const T = (await api('/api/tables', { name: 'Thursday group', dm: true }, dm.tok)).j;
    m = await join(a, T.code.toLowerCase().replace(/-/g, ''));
    ok('5. a Dungeon Tracker table code: you sit down', /Thursday group/.test(m), m);
    { const s = (await api('/api/collections/memberships/records?perPage=50&filter=' + encodeURIComponent("table='" + T.table.id + "'"), null, su)).j.items.map(x => x.character);
      ok('5. …the server has the seat', s.includes(ann.chars[0].id), s); }
    // #1236: the way on from "sat down", one tap to the sheet or the map, and the quick campaign gets a card
    { const L = await a.$$eval('#campjoinmsg a', x => x.map(n => [n.textContent.trim(), n.getAttribute('href'), n.getBoundingClientRect().height >= 44, n.className.includes('primary')]));
      ok('5b. …with Open character and Open map, the map first in line on the right', L.length === 2 && /Open character/.test(L[0][0]) && /\/900000002$/.test(L[0][1]) && /Open map/.test(L[1][0]) && L[1][1] === '/board/' + T.table.id && L.every(x => x[2]) && L[1][3] && !L[0][3], L);
      for (const [w, cs] of [[390, 'dark'], [390, 'light'], [320, 'light'], [1280, 'light']]) { await a.setViewportSize({ width: w, height: 844 }); await a.emulateMedia({ colorScheme: cs }); await watch.still(a); await a.locator('#campjoinmsg').scrollIntoViewIfNeeded(); await a.screenshot({ path: watch.shot('campaigns-sat-' + w + '-' + cs + '.png') }); }
      await a.setViewportSize({ width: 390, height: 844 }); await a.emulateMedia({ colorScheme: 'dark' });
      const q = '.campcard[data-camp="' + T.table.id + '"]'; await a.waitForSelector(q);
      ok('5b. the quick campaign has a card: its name, Pip at the table, nothing to verify', await a.$eval(q, el => /Thursday group/.test(el.textContent) && /Pip Mossbottom/.test(el.textContent) && !!el.querySelector('.joined') && !!el.querySelector('.campopen') && !el.querySelector('[data-claim]') && !/D&D Beyond campaign/.test(el.textContent)));
      await a.reload(); await a.waitForSelector('#add', { state: 'attached' }); await camps(a); ok('5b. …also after a reload, beside the D&D Beyond campaign', !!(await a.$(q)) && !!(await card(a, CAMP)));
      await a.locator(q).scrollIntoViewIfNeeded(); for (const w of [390, 320, 1280]) { await a.setViewportSize({ width: w, height: 844 }); await watch.still(a); await a.locator(q).screenshot({ path: watch.shot('campaigns-quick-' + w + '.png') }); } await a.setViewportSize({ width: 390, height: 844 });
      const dp = await signedIn(dm.email); await camps(dp); ok('5b. …the DM\'s own Campaigns tab has it with Run as DM', await dp.$eval(q, el => el.querySelector('.campacts a').getAttribute('href')) === '/dm?table=' + T.table.id); await dp.context().close();
      const un = await signedIn(una.email); await camps(un); ok('5b. …nobody else sees it', !(await un.$(q))); await un.context().close();
      await a.evaluate(() => localStorage.removeItem('dt-board-back')); await join(a, T.code); ok('5b. sitting down alone leaves the map\'s ← as it was', await a.evaluate(() => !localStorage.getItem('dt-board-back'))); await a.click('#campjoinmsg a.primary'); await a.waitForURL('**/board/' + T.table.id);
      const back = await a.waitForFunction(() => [...document.querySelectorAll('a')].find(x => /\/900000002$/.test(x.getAttribute('href') || '')), null, { timeout: 15000 }).then(() => true, () => false); ok('5b. Open map: one tap to the map, whose ← goes to the sheet', back);
      await a.goto(B + '/'); await a.waitForSelector('#add', { state: 'attached' }); await camps(a); }
    m = await join(a, 'hello there');
    ok('5. anything else: says what it takes', /link|code/i.test(m), m);
    await shot(a, 'join-390');

    // ── the wide screen ──
    const w = await signedIn(ann.email, { width: 1280, height: 800 }); await camps(w); await shot(w, 'verified-1280');
    { const over = await w.evaluate(() => [...document.querySelectorAll('.campcard *')].filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.children.length === 0).length);
      ok('1280: nothing in a card runs over', over === 0, over); }

    // ── the narrowest phone (REVIEW.md R9: nothing cut off at 320 px) ──
    { const n = await signedIn(ann.email, { width: 320, height: 700 }); await camps(n); await shot(n, 'verified-320');
      const wide = await n.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      ok('320: the page doesn\'t scroll sideways', !wide); ok('no page errors (320)' + (n.errs.length ? ': ' + JSON.stringify(n.errs) : ''), !n.errs.length); }

    // ── 2. the help says Campaigns too ──
    const h = await page(); await h.goto(B + '/help.html'); await h.waitForLoadState('networkidle');
    const ht = await h.textContent('body');
    ok('2. the help names the Campaigns tab, not a Party tab', /Campaigns(<\/span>)?<\/b>|🏰 Campaigns/.test(await h.content()) && !/🍻 Party\b(?! log)/.test(ht));

    for (const p of [a, u, r, w, h]) ok('no page errors or CSP blocks' + (p.errs.length ? ': ' + JSON.stringify(p.errs) : ''), !p.errs.length);
  } finally {
    try { fs.unlinkSync(path.join(FIX, WREN + '.json')); } catch (_) {}
    await b.close();
  }
})();
