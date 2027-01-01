// Verify prompt, auto Party and the DM's way in (#322; web/sheet-boot.js verifyNudge, web/index.js, web/dm.js, server:
// POST /api/claim/{id}/check in server/pb_hooks/ddb.pb.js). Why (Menno, 20 Nov): verifying was easy to miss, a verified
// sheet still had to be shared by hand, the DM screen hid at the bottom of the Party tab, and "Another campaign" sat
// inside the screen of a table already running. Checks:
//   1. your own unverified sheet in a campaign shows "Verify to join <campaign>" with the code and Copy; "Check now"
//      without the code on D&D Beyond says it isn't there yet; coming back to the tab checks by itself and verifies
//   2. verifying switches a private sheet to "Campaign only" at once, says so, and Undo puts it back
//      (on the sheet and on the home page); the privacy page says verifying shares it
//   3. "Later" hides the card for that sheet (it stays hidden after a reload)
//   4. the DM screen has its own entry above the home tabs, not inside the Campaigns tab
//   5. a DM who plays in the same campaign gets one card with "Run as DM" (opens that table) and "Play as <name>"
//   6. the DM screen of a running table has no "become the DM of a campaign" card; "All campaigns" shows it,
//      "Back to your table" closes it
//   7. that DM's own sheet never shows a roll a player sent to the DM only (its table feed carries a stub)
//   8. a Hidden sheet in that campaign (#806) stays out of the DM's home list, though the DM may read it
// Uses the saved D&D Beyond answers plus one written here (900000097: Kestra's sheet, put in Saltreach Crossing, with
// the verify code in its Notes when the test says so; removed at the end). Run: bash tools/verify.sh e2e-verifyparty.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch'), dmTab = require('./dmtab'), { auditCovered } = require('../focus-rings');
const B = watch.B;
const FIX = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb'), VID = 900000097, CAMP = '900200001';
const base = JSON.parse(fs.readFileSync(path.join(FIX, '900000003.json'), 'utf8')), camp = JSON.parse(fs.readFileSync(path.join(FIX, '900000001.json'), 'utf8')).data.campaign;
// the test character on "D&D Beyond": in Saltreach Crossing, with `note` in its Notes
const vfix = note => { const j = JSON.parse(JSON.stringify(base)); j.data.id = VID; j.data.name = 'Vela Thornquist';
  j.data.campaign = camp;
  j.data.notes = Object.assign({}, j.data.notes, { otherNotes: note || '' }); fs.writeFileSync(path.join(FIX, VID + '.json'), JSON.stringify(j)); };
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign(tok ? { Authorization: tok } : {}, J), body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; };
  const account = async (n, ddbs) => {   // made by the superuser (REVIEW.md R11); every sheet private
    const email = n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: {}, visibility: 'private' }, a.token)).j);   // data {}: the sheet's first open reads D&D Beyond
    return { email, tok: a.token, id: a.record.id, chars };
  };
  const rec = async (c) => (await api('/api/collections/characters/records/' + c.id, null, su)).j;
  for (const c of ((await api('/api/collections/characters/records?perPage=50&filter=' + encodeURIComponent('(ddb_id=900000001 || ddb_id=900000002) && verified=true'), null, su)).j || {}).items || [])
    await api('/api/collections/characters/records/' + c.id, { verified: false }, su, 'PATCH');
  const page = async (vp) => { const ctx = await b.newContext({ viewport: vp || { width: 390, height: 844 }, colorScheme: 'dark', locale: 'en-GB' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B }).catch(() => {});
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); return p; };
  const signedIn = async (email, vp) => { const p = await page(vp); await p.goto(B + '/#signin'); await p.waitForSelector('#login'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#add'); return p; };
  const sheetOf = c => '/' + c.handle + '/' + c.ddb_id;
  const shot = (p, name) => p.screenshot({ path: watch.shot('verifyparty-' + name + '.png'), fullPage: false });
    const pages = [];

  try {
    // ── 1 and 2: the card on the sheet, Check now, coming back, auto Party, Undo ──
    vfix('');
    const vel = await account('vvel', [VID]);
    const v = await signedIn(vel.email); pages.push(v);
    await v.goto(B + sheetOf(await rec(vel.chars[0]))); await v.waitForSelector('#vitals'); await v.evaluate(() => window.SHEET.saved);
    await v.waitForSelector('#verifynudge');
    ok('1. the card: "Verify to join Saltreach Crossing"', /Verify to join Saltreach Crossing/.test(await v.textContent('#verifynudge')), await v.textContent('#verifynudge'));
    const code = (await v.textContent('#verifynudge code')).trim();
    ok('1. …with the code and Copy', /^SHEET-[A-Z2-9]{6}$/.test(code) && !!(await v.$('#verifynudge [data-vn=copy]')), code);
    // #1110: the card waits while a drawer is open (it lay over the HP buttons), and is back when the drawer closes
    { const was = v.viewportSize(), seen = () => v.evaluate(() => { const n = document.querySelector('#verifynudge'); return !!n && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility === 'visible'; });
      for (const [w, h] of [[320, 640], [390, 844], [1280, 860]]) { await v.setViewportSize({ width: w, height: h });
        for (const [n, sel, box] of [['Hit points', '.vitals .hptile', '#hpedit'], ['Core stats', '.vitals .vt.tile', '#hpedit'], ['Conditions', '#condbtn', '#hpedit'], ['Rest', '#restbtn', '#restbox'], ['Quick roll', '[data-act="rollflow"]', '#rollbox'], ['☰', '#menubtn', '#menubox']]) {
          const before = await seen(); await v.evaluate(s => document.querySelector(s).click(), sel); await v.waitForSelector(box + ':not([hidden])'); await watch.still(v); const open = await seen();
          if (n === 'Hit points' || n === 'Core stats') await shot(v, 'drawer-' + n.split(' ')[0].toLowerCase() + '-' + w);
          await v.keyboard.press('Escape'); await v.waitForFunction(b => !document.querySelector(b + ':not([hidden])'), box); await watch.still(v);
          ok('1. ' + w + ' px: the card waits under ' + n + ' and comes back after it', before && !open && await seen(), { before, open }); } }
      await v.setViewportSize(was); }
    // #1280: with the card open, Tab scrolls every control clear of it, the last one of the page too; with the tabs at the bottom as well
    { const was = v.viewportSize();
      for (const [w, h, bar] of [[390, 844], [320, 640], [1280, 860], [390, 844, 'bottom']]) { await v.setViewportSize({ width: w, height: h });
        if (bar) await v.evaluate(() => setTabBar('bottom'));
        const cov = await auditCovered(v, '#verifynudge'); ok('1. ' + w + ' px' + (bar ? ', tabs at the bottom' : '') + ': no control takes the focus under the card (' + cov.count + ' stops)', cov.count > 30 && !cov.under.length, cov);
        await v.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        const last = await v.evaluate(() => { const y = document.querySelector('#verifynudge').getBoundingClientRect().top, l = [...document.querySelectorAll('main .wrap button, main .wrap a, main .wrap summary')].filter(e => e.getClientRects().length); return y - Math.max(...l.map(e => e.getBoundingClientRect().bottom)); });
        ok('1. ' + w + ' px' + (bar ? ', tabs at the bottom' : '') + ': at the end of the page the last control stands clear of the card', last >= 0, last); }
      await v.evaluate(() => { setTabBar('top'); scrollTo(0, 0); }); await v.setViewportSize(was); }
    await v.click('#verifynudge [data-vn=copy]');
    ok('1. Copy puts the code on the clipboard', await v.evaluate(() => navigator.clipboard.readText()).catch(() => '') === code);
    await shot(v, 'card-390');
    // #1216: on a device that hasn't seen the tips, the card waits for them: it never shows first and then makes way under the
    // player's thumb. And a tip that comes up while a roll card is open waits until that has gone.
    { const f = await v.context().newPage(); f.setDefaultTimeout(20000); f.errs = []; watch(f, f.errs); pages.push(f);
      await f.addInitScript(() => { if (!sessionStorage.getItem('t0') || sessionStorage.getItem('dock')) { localStorage.removeItem('dt-tips'); sessionStorage.setItem('t0', '1'); }
        window.__seen = []; let held = sessionStorage.getItem('dock'); const look = () => { const dk = document.querySelector('#dock'); if (held && dk && typeof tipWaiting !== 'undefined') { dk.hidden = false; held = ''; } const on = s => { const e = document.querySelector(s); return !!e && e.checkVisibility({ visibilityProperty: true }); };
          const now = on('#verifynudge') ? 'verify' : on('#tips') ? 'tips' : ''; if (now && now !== __seen[__seen.length - 1]) __seen.push(now); requestAnimationFrame(look); }; requestAnimationFrame(look); });
      await f.goto(v.url()); await f.waitForSelector('#tips'); await f.waitForSelector('#verifynudge', { state: 'attached' });
      await f.click('#tips [data-tip=end]'); await f.waitForSelector('#verifynudge');
      ok('1. a new device: the tips first, then the card, never the other way round', JSON.stringify(await f.evaluate(() => __seen)) === '["tips","verify"]', await f.evaluate(() => __seen));
      // … also when a roll card is open as the tips are due: the join card doesn't slip in between
      await f.evaluate(() => sessionStorage.setItem('dock', '1')); await f.reload(); await f.waitForSelector('#verifynudge', { state: 'attached' });
      for (let i = 0; i < 40 && !await f.evaluate(() => typeof tipWaiting !== 'undefined' && tipWaiting.has(1)); i++) await f.waitForTimeout(250);
      ok('1. the tips wait while a roll card is open', await f.evaluate(() => tipWaiting.has(1) && !document.querySelector('#tips')), await f.evaluate(() => ({ w: [...tipWaiting], dock: $('#dock').hidden, seen: localStorage.getItem('dt-tips'), s: __seen })));
      await f.evaluate(() => closeRoll()); await f.waitForSelector('#tips');
      ok('1. … also with a roll card open when the tips are due', JSON.stringify(await f.evaluate(() => __seen)) === '["tips"]', await f.evaluate(() => __seen)); await f.click('#tips [data-tip=end]'); await f.waitForSelector('#verifynudge');
      await f.evaluate(() => { localStorage.setItem('dt-tips', '1'); ui.rolling = 'own'; $('#dock').hidden = false; tipsMeet(2); });   // (Skip tips above ended every part, #1326)
      ok('1. a tip met under an open roll card waits', await f.evaluate(() => !document.querySelector('#tips') && tipWaiting.has(2)));
      await f.evaluate(() => closeRoll()); await f.waitForSelector('#tips');
      ok('1. … and comes when the card has gone', await f.evaluate(() => document.querySelector('#tips').dataset.part === '2')); await f.evaluate(() => localStorage.setItem('dt-tips', '123')); }
    // the check's own answers, for the FAIL line: a bare timeout here once hid that the check said "ask for a code"
    // (#371: the sheet's first save put the handed-out code back to empty; fixed on the server by keepStored, #362)
    const checks = []; v.on('response', r => { if (/\/api\/claim\/[^/]+\/check$/.test(r.url())) checks.push(r.text().then(b => r.status() + ' ' + b, () => String(r.status()))); });
    await v.click('#verifynudge [data-vn=check]');
    const notYet = await watch.until(v, () => /isn’t on the sheet yet/.test((document.querySelector('#verifynudge .vnstate') || {}).textContent || ''), null, 20000);
    ok('1. Check now without the code: "isn\'t on the sheet yet"', notYet, notYet ? undefined
      : { card: await v.textContent('#verifynudge .vnstate').catch(() => '(no state line)'), checks: await Promise.all(checks) });
    vfix('My notes. ' + code);   // the player pastes it on D&D Beyond and comes back
    // (the card checks at most once per 10 s by itself: wait that out on the page's own clock, not a sleep here)
    await v.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return /Joined/.test((document.querySelector('#verifynudge') || {}).textContent || ''); }, null, { timeout: 20000, polling: 1000 });
    const joined = await v.textContent('#verifynudge');
    ok('1. coming back to the tab checks by itself: "Joined Saltreach Crossing."', /Joined Saltreach Crossing\./.test(joined), joined);
    ok('2. …and says the campaign and DM can now see it, with Undo', /campaign and DM can now see this sheet/.test(joined) && !!(await v.$('#verifynudge [data-vn=undo]')));
    { const r = await rec(vel.chars[0]); ok('2. the server: verified, and shared with the party', r.verified === true && r.visibility === 'party', [r.verified, r.visibility]); }
    await shot(v, 'joined-390');
    ok('2. …and this open sheet is at the campaign\'s table at once: shared rolls and the map button, no reload (#1185)', await watch.until(v, () => SR.table && SR.table.name === 'Saltreach Crossing' && !!SR.unsub));
    await v.click('#verifynudge [data-vn=undo]'); await v.waitForFunction(() => /Back to Private/.test((document.querySelector('#verifynudge') || {}).textContent || ''));
    ok('2. Undo: back to Private', (await rec(vel.chars[0])).visibility === 'private');
    await v.click('#verifynudge [data-vn=close]');
    await v.reload(); await v.waitForSelector('#vitals'); await v.evaluate(() => window.SHEET.saved);
    ok('1. a verified sheet: no card', !(await v.$('#verifynudge')));

    // ── 3. Later ──
    vfix('');
    const lat = await account('vlat', [VID]);
    const l = await signedIn(lat.email); pages.push(l);
    await l.goto(B + sheetOf(await rec(lat.chars[0]))); await l.waitForSelector('#vitals'); await l.evaluate(() => window.SHEET.saved); await l.waitForSelector('#verifynudge');
    await l.click('#verifynudge [data-vn=later]');
    ok('3. Later hides it', !(await l.$('#verifynudge')));
    await l.reload(); await l.waitForSelector('#vitals'); await l.evaluate(() => window.SHEET.saved);
    ok('3. …and it stays hidden for that sheet after a reload', !(await l.$('#verifynudge')));

    // ── 2 on the home page: Verify on the Campaigns card, auto Party, Undo there ──
    const hom = await account('vhom', [VID]);
    const h = await signedIn(hom.email); pages.push(h);
    await h.click('[data-hometab=party]'); await h.waitForSelector('#shared[data-ready]');
    await h.click('.campcard[data-camp="' + CAMP + '"] [data-claim]'); await h.waitForSelector('.campcard .claim code');
    vfix('Mine: ' + (await h.textContent('.campcard .claim code')).trim());
    await h.click('.campcard .claim [data-check]'); await h.waitForSelector('.campcard .claim [data-undo]');
    ok('2. home page: "Reading D&D Beyond…" is gone once it is verified (#1193)', !/Reading D&D Beyond/.test(await h.evaluate(() => document.body.innerText)));
    ok('2. home page: verified, "Your campaign and DM can now see this sheet", Undo', /can now see this sheet/.test(await h.textContent('.campcard .claim')) && (await rec(hom.chars[0])).visibility === 'party');
    await h.click('.campcard .claim [data-undo]'); await h.waitForFunction(() => !document.querySelector('.campcard .claim [data-undo]'));
    ok('2. …Undo there: back to Private', (await rec(hom.chars[0])).visibility === 'private');
    { const g = await page(); pages.push(g); await g.goto(B + '/legal.html'); await g.waitForLoadState('load');
      ok('2. the privacy page says a verified character in a campaign joins its table and is shared', /joins that campaign.s table here and is shared this way/.test(await g.textContent('body'))); }

    // ── 4. the DM screen's entry above the tabs ──
    ok('4. the DM screen button is above the tabs, on the Characters tab too', await h.evaluate(() => { document.querySelector('[data-hometab=chars]').click(); const a = document.querySelector('.dmentry a[href="/dm"]');
      return !!(a && a.offsetParent) && !a.closest('.htab'); }));
    // #969 item 6: the Campaigns tab has its own highlighted card (under your campaigns since #1335); the row above steps aside there, without moving the tabs
    const dmAt = k => h.evaluate(k => { document.querySelector(`[data-hometab=${k}]`).click(); const see = e => !!e && e.checkVisibility({ visibilityProperty: true });
      return { row: see(document.querySelector('.dmentry a')), card: see(document.querySelector('.htab[data-tab=party] .dmcard a[href="/dm"]')), tabs: Math.round(document.querySelector('.hometabs').getBoundingClientRect().top + scrollY) }; }, k);
    const onC = await dmAt('chars'), onP = await dmAt('party');
    ok('4. …the Campaigns tab has its own DM Tools card instead, and the tabs stay where they are', onC.row && !onC.card && !onP.row && onP.card && onC.tabs === onP.tabs, { onC, onP });

    // ── 5–7: a DM who plays Pip in the campaign they run ──
    const ann = await account('vann', [900000002]);   // Pip
    const hal = await account('vhal', [900000001]);   // Corwin
    for (const c of [ann.chars[0], hal.chars[0]]) await api('/api/collections/characters/records/' + c.id, { verified: true }, su, 'PATCH');
    const tb = ((await api('/api/tables', null, ann.tok)).j.tables || []).find(x => x.kind === 'campaign');
    await api('/api/collections/tables/records/' + tb.id, { dm: ann.id }, su, 'PATCH');
    const a = await signedIn(ann.email); pages.push(a);
    await a.click('[data-hometab=party]'); await a.waitForSelector('#shared[data-ready]');
    const cardTxt = await a.textContent('.campcard[data-camp="' + CAMP + '"]');
    ok('5. one card with "Run as DM" and "Play as Pip Mossbottom"', /Run as DM/.test(cardTxt) && /Play as Pip Mossbottom/.test(cardTxt) && (await a.$$('.campcard[data-camp="' + CAMP + '"]')).length === 1, cardTxt);
    await shot(a, 'dmcard-390');
    await a.click('.campcard[data-camp="' + CAMP + '"] a[href^="/dm?table="]'); await a.waitForSelector('.dmtable', { state: 'attached' });
    ok('5. Run as DM opens that campaign\'s table', /Saltreach Crossing/.test(await a.textContent('.dmname')));
    ok('6. the running table\'s screen has no "become the DM" or "make a table" card', !(await a.$('#dmbecome')) && !(await a.$('#dmmake')));
    {   // a Run as DM link to a table that's gone: a note, not a silent switch to another table (#455, break-it N3)
      await a.goto(B + '/dm.html?table=nosuchtable0000'); await a.waitForSelector('#dmlisth');
      await watch.until(a, () => [...document.querySelectorAll('.dmmsg')].some(e => /isn’t there/.test(e.textContent)));
      const note = await a.evaluate(() => [...document.querySelectorAll('.dmmsg')].map(e => e.textContent).join(' '));
      ok('5. a ?table= link to a table that isn’t there says so, over the list with the DM\'s own campaign', /isn’t there any more/.test(note || '') && /Saltreach Crossing/.test(await a.textContent('.dmcamps')) && new URL(a.url()).search === '', note);
      await a.goto(B + '/dm.html?table=' + tb.id); await a.waitForSelector('.dmtable', { state: 'attached' });
    }
    await watch.toList(a); await a.waitForSelector('#dmbecome');
    ok('6. "All campaigns" is the list, with "Missing a campaign?" folded under it (#1213)', /Missing a campaign/.test(await a.textContent('#dmbecome .sech')) && !(await a.$('#dmbecome[open]')) && !(await a.$('.dmtable')) && !!(await a.$('.dmcamp')));
    await shot(a, 'dmlist-390');
    await a.click('.dmcamp a'); await a.waitForSelector('.dmtable', { state: 'attached' });
    ok('6. Open: back in the campaign', !(await a.$('#dmbecome')));
    // 7. Ann opens Pip; Hal rolls to the DM only
    const s = await a.context().newPage(); s.errs = []; watch(s, s.errs); pages.push(s);
    await s.goto(B + sheetOf(await rec(ann.chars[0]))); await s.waitForSelector('#vitals'); await s.evaluate(() => window.SHEET.saved);
    await s.waitForFunction(() => typeof SR === 'object' && SR.table && SR.table.feed, null, { timeout: 20000 });
    const r = await api('/api/roll', { table: tb.id, character: hal.chars[0].id, dice: [{ n: 1, s: 20 }], mod: 2, kind: 'other', to: 'dm', label: 'Insight on the harbourmaster' }, hal.tok);
    ok('7. (Hal\'s roll to the DM only is made)', r.s === 200 && r.j && r.j.id, r);
    await s.waitForFunction(id => SR.feed.some(x => x.id === id), r.j.id, { timeout: 15000 });
    const got = await s.evaluate(id => SR.feed.find(x => x.id === id), r.j.id);
    ok('7. the DM\'s own sheet gets only "rolled to the DM": no dice, total or label', got.h === true && Object.keys(got).every(k => ['id', 'at', 'by', 'c', 'k', 'h'].includes(k)), got);
    ok('7. …and nothing of the label on the sheet', !/harbourmaster/.test(await s.textContent('body')));
    await a.bringToFront(); await dmTab(a, 'rolls'); await a.waitForFunction(() => /harbourmaster/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => {});
    ok('7. the DM screen does get it in full', /harbourmaster/.test(await a.textContent('body')));

    // ── 8. #806: Hal sets Corwin Hidden. Ann, the DM, may read it, but her home list (other players' sheets) never
    // carries it: a Hidden sheet is neither shared nor another account's data on her device (spec attack 6)
    await api('/api/collections/characters/records/' + hal.chars[0].id, { visibility: 'hidden' }, hal.tok, 'PATCH');
    ok('8. (the DM can read the Hidden sheet)', (await api('/api/collections/characters/records/' + hal.chars[0].id, null, ann.tok)).s === 200);
    { const hp = await signedIn(ann.email); pages.push(hp);
      await hp.waitForFunction(() => document.querySelector('#shared[data-ready]'));
      const ids = await hp.evaluate(() => JSON.parse(localStorage.getItem('sheet-list') || '[]').map(c => c.id));
      ok('8. the DM\'s home list leaves the Hidden sheet out', ids.includes(ann.chars[0].id) && !ids.includes(hal.chars[0].id), ids); }

    // ── the wide screen ──
    const w = await signedIn(ann.email, { width: 1280, height: 800 }); pages.push(w);
    await w.click('[data-hometab=party]'); await w.waitForSelector('#shared[data-ready]'); await w.screenshot({ path: watch.shot('verifyparty-dmcard-1280.png'), fullPage: true });

    for (const p of pages) ok('no page errors or CSP blocks' + (p.errs.length ? ': ' + JSON.stringify(p.errs) : ''), !p.errs.length);
  } finally {
    try { fs.unlinkSync(path.join(FIX, VID + '.json')); } catch (_) {}
    await b.close();
  }
})();
