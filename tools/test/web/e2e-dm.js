// The DM (shared rolling 1c): the DM screen (/dm.html, web/dm.js) and "Roll to" on the sheet (src/engine/23), with
// three browsers: Pip's and Corwin's players (verified in the invented campaign Saltreach Crossing) and the DM. The DM
// becomes the DM with the code in the campaign description (the fixtures' description holds DM-FIXT01; the test
// gives the table that code, as if the DM had pasted theirs), sees a player's roll "to the DM only" in full while the
// other player sees "rolled to the DM", rolls in the open and behind the screen, and steps down again. Party sheets
// (#39): Party and Public sheets of the campaign listed for the DM and opening read-only; none on a code table.
// The ⚔️ Initiative switch puts a DM roll in the turn order with a plain label ("goblins"); roll times are 24-hour
// (HH:MM) even in an en-US browser. Also the mouse-hover descriptions (web/hovertip.js): with a mouse, the modifier − button shows "Modifier one lower";
// a touch phone never gets one; the site's pages load the script and the sheet pages don't (they have the engine's).
// Run: node tools/test/web/e2e-dm.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
const CAMP = 'https://www.dndbeyond.com/campaigns/900200001';
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const signUp = async (email, w = 390) => {
    const ctx = await b.newContext({viewport:{width:w,height:844}, colorScheme:'dark', reducedMotion: 'reduce', locale: 'en-US'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    return p;
  };
  const player = async (email, link) => {
    const p = await signUp(email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); return p;
  };
  const a = await player('dmp1'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('dmp2'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');  // Corwin
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});

  // the DM: the Party tab links to the DM screen
  const d = await signUp('dm'+t+'@example.test', 1024);
  ok('a new account without characters: the first step links to the DM screen', await d.evaluate(() => !!document.querySelector('.onbdm a[href="/dm"]')));
  { const q = await a.ctx.newPage(); await q.goto(B+'/'); await q.waitForSelector('[data-hometab=party]'); await q.click('[data-hometab=party]');
    ok('…and a player\'s Party tab has a card that opens it', await q.evaluate(() => { const l = document.querySelector('.dmlinkcard a[href="/dm"]'); return !!(l && l.offsetParent); })); await q.close(); }
  await d.click('.onbdm a'); await d.waitForURL(/\/dm$/); await d.waitForSelector('#dmbecome');
  ok('not a DM yet: only the Become card', await d.evaluate(() => !document.querySelector('#dmtray') && !!document.querySelector('#dmlink')));
  await d.fill('#dmlink', CAMP); await d.click('#dmcheck'); await d.waitForSelector('#dmcodev');
  const code = await d.textContent('#dmcodev');
  ok('Check without proof: a code to put in the campaign description, with the steps', /^DM-[A-Z0-9]{6}$/.test(code) && /description/.test(await d.textContent('.dmcode')), code);
  await d.screenshot({ path: watch.shot('dm-code-1024.png') });
  await d.click('#dmcheck'); await d.waitForSelector('.dmmsg.bad');
  ok('Check before the code is in the description: "isn\'t in the campaign description yet"', /isn’t in the campaign description/.test(await d.textContent('.dmmsg')));
  const T = (await api('/api/collections/tables/records?filter='+encodeURIComponent("campaign='900200001'"), { headers: { Authorization: su } })).items[0];
  const claim = (await api('/api/collections/dm_claims/records?sort=-created&filter='+encodeURIComponent("table='"+T.id+"'"), { headers: { Authorization: su } })).items[0];   // the DM's code, as if pasted in
  await api('/api/collections/dm_claims/records/'+claim.id, { method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({ code: 'DM-FIXT01' }) });
  await d.click('#dmcheck'); await d.waitForSelector('#dmtray', { timeout: 15000, state: 'attached' });
  ok('#357: no fight yet, so the DM screen opens on the Overview tab', await d.evaluate(() => document.querySelector('[data-dmtab=overview]').getAttribute('aria-selected') === 'true' && !document.querySelector('#dmp-overview').hidden && document.querySelector('#dmp-combat').hidden));
  await dmTab(d, 'party');
  const tbl = await d.evaluate(() => ({ name: document.querySelector('.dmname').textContent, at: (document.querySelector('#dmseated ul') || document.querySelector('#dmseated p')).textContent }));
  ok('code found: the DM screen shows the table (header) and who\'s at it (Party tab)', /Saltreach/.test(tbl.name) && /Pip/.test(tbl.at) && /Corwin/.test(tbl.at), tbl);
  await d.waitForTimeout(800);   // the feeds are live

  // 📚 Party sheets (#39): the campaign's shared sheets, Party or Public, each opening read-only in a new tab; a
  // Private one never shows. Both start Private: the card says how to share.
  // In the full suite earlier tests leave their own Corwins and Pips in this campaign, some shared: set every other
  // sheet Private first, so the card lists only this test's two players (merge chat, 12 Nov).
  { const all = await api('/api/collections/characters/records?perPage=500&fields=id', { headers:{Authorization: su} });
    for (const r of (all.items || [])) if (r.id !== a.cid && r.id !== h.cid) await api('/api/collections/characters/records/'+r.id, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({visibility:'private'})});
    await d.click('#dmpartyre'); }
  await d.waitForFunction(() => { const c = document.querySelector('#dmparty'); return c && !/Reading/.test(c.textContent); }, null, { timeout: 10000 }).catch(() => {});
  ok('QA 27 Nov: Party sheets\' subtitle says what the card is (not the old home-page promo)', await d.evaluate(() => { const t = document.querySelector('#dmparty .small.muted').textContent; return /shared sheets/.test(t) && !/Running a campaign/.test(t); }));
  ok('📚 Party sheets: both sheets private, the card says how to share one', await d.evaluate(() => !document.querySelector('#dmparty a') && /Campaign only/.test(document.querySelector('#dmparty').textContent)));
  await api('/api/collections/characters/records/'+a.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({visibility:'party'})});
  await d.click('#dmpartyre'); await d.waitForSelector('#dmparty a', { timeout: 10000 }).catch(() => {});
  const pl = await d.evaluate(() => [...document.querySelectorAll('#dmparty a')].map(x => ({ t: x.textContent, href: x.getAttribute('href'), tab: x.target })));
  ok('…Pip set to Party: listed (name, race and class, "Party"), Corwin (Private) not; a new tab', pl.length === 1 && /Pip/.test(pl[0].t) && /Party/.test(pl[0].t) && !/Corwin/.test(pl[0].t) && /^\/[a-z0-9-]+\/900000002$/.test(pl[0].href) && pl[0].tab === '_blank', pl);
  ok('…and Refresh keeps the focus', await d.evaluate(() => document.activeElement && document.activeElement.id === 'dmpartyre'));
  { const [pop] = await Promise.all([d.ctx.waitForEvent('page'), d.click('#dmparty a')]);
    await pop.waitForSelector('#vitals', { timeout: 20000 }).catch(() => {}); await pop.waitForTimeout(500);
    ok('…the link opens Pip\'s normal sheet, read-only, for the DM', await pop.evaluate(() => typeof VIEW !== 'undefined' && VIEW && /Pip/.test(DATA.name) && document.body.classList.contains('viewonly')).catch(() => false));
    await pop.close(); }
  // #357 B2 (Menno's 4a): on the Overview, Pip's row opens the same sheet in a new tab; Corwin's (Private) is a plain row.
  // (In the full suite earlier tests leave their own Pips and Corwins seated here, past the board's seat limit: their
  // seats go first, as the sheets above went Private, and the DM screen is opened again so the board's summary is fresh.)
  { const ms = await api('/api/collections/memberships/records?perPage=500&filter=' + encodeURIComponent("table='" + T.id + "'"), { headers: { Authorization: su } });
    for (const m of (ms.items || [])) if (m.character && m.character !== a.cid && m.character !== h.cid) await fetch(B + '/api/collections/memberships/records/' + m.id, { method: 'DELETE', headers: { Authorization: su } }); }
  await d.reload(); await d.waitForSelector('.dmtabs');
  await dmTab(d, 'overview');
  await d.waitForFunction(() => document.querySelectorAll('#dmoparty .dmoprow').length === 2 && !!document.querySelector('#dmoparty a.dmoprow'), null, { timeout: 10000 }).catch(() => {});
  { const ov = await d.evaluate(() => [...document.querySelectorAll('#dmoparty .dmoprow')].map(r => ({ n: r.querySelector('.dmopn').textContent, href: r.getAttribute('href'), tab: r.target || '', ac: /AC \d+/.test(r.textContent) })));
    const pip = ov.find(x => /Pip/.test(x.n)), cor = ov.find(x => /Corwin/.test(x.n));
    ok('QA 27 Nov: Overview row reads "… HP, AC n" (a comma between HP and AC)', await d.evaluate(() => [...document.querySelectorAll('#dmoparty .dmopnum')].some(x => /HP, AC \d+/.test(x.textContent))));
    ok('#357 Overview: both seated; Pip\'s row (Party) has AC and opens his sheet in a new tab, Corwin\'s (Private) is a plain row with only his name, no AC (#369)', pip && cor && pip.ac && !cor.ac && /^\/[a-z0-9-]+\/900000002$/.test(pip.href || '') && pip.tab === '_blank' && !cor.href, ov); }
  await dmTab(d, 'party');
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({visibility:'public'})});
  await d.click('#dmpartyre'); await d.waitForFunction(() => document.querySelectorAll('#dmparty a').length === 2, null, { timeout: 10000 }).catch(() => {});
  ok('…Corwin set to Public: listed too, by name, marked so', await d.evaluate(() => { const t = [...document.querySelectorAll('#dmparty a')].map(x => x.textContent); return t.length === 2 && /Corwin/.test(t[0]) && /Public/.test(t[0]) && /Pip/.test(t[1]); }));
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({visibility:'private'})});

  // the players reload: their table now has a DM, so "DM only" shows in Quick roll
  for (const p of [a, h]) { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SR && SR.table && SR.unsub, null, { timeout: 15000 }).catch(() => {}); }
  await h.waitForTimeout(800);
  await a.evaluate(() => openRollBox()); await a.waitForSelector('#srto');
  const opts = await a.evaluate(() => [...document.querySelectorAll('#srto .tobtn')].map(x => x.dataset.to));
  ok('Quick roll on a sheet: Roll to Table / DM only / Just me', JSON.stringify(opts) === '["table","dm","self"]', opts);
  await a.click('#srto [data-to=dm]');
  ok('…DM only picked: "for the next roll only"', await a.evaluate(() => SR.to === 'dm' && !!document.querySelector('.qrtonote')));
  await a.screenshot({ path: watch.shot('dm-rollto-390.png') });
  await a.evaluate(() => { ui.freeRoll = { d: { 20: 1 }, m: 3 }; freeRoll(); });
  await a.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 }).catch(() => {});
  const mark = await a.evaluate(() => (document.querySelector('#dock .srmark') || {}).textContent || '');
  const tot = await a.evaluate(() => parseInt(document.querySelector('#dock .roll .nums .n').textContent, 10));
  ok('the card says "To the DM and co-DM" (#449)', /To the DM and co-DM/.test(mark), mark);
  await dmTab(d, 'rolls');
  await d.waitForFunction(() => [...document.querySelectorAll('#dmfeed .rlrow.dmonly')].some(r => /Pip/.test(r.textContent)), null, { timeout: 6000 }).catch(() => {});
  const dmRow = await d.evaluate(() => { const r = [...document.querySelectorAll('#dmfeed .rlrow.dmonly')].find(x => /Pip/.test(x.textContent)); return r && { text: r.textContent, tot: +r.querySelector('.srtot').textContent }; });
  ok('the DM sees Pip\'s roll in full, marked "to you only", same total', dmRow && /to you only/.test(dmRow.text) && dmRow.tot === tot, { dmRow, tot });
  await h.waitForFunction(() => [...document.querySelectorAll('#srtoasts .srtoast')].some(e => /Pip/.test(e.textContent)), null, { timeout: 6000 }).catch(() => {});
  const other = await h.evaluate(() => { const e = [...document.querySelectorAll('#srtoasts .srtoast')].pop(); return e ? e.textContent : ''; });
  ok('the other player only sees "Pip rolled to the DM", no number', /Pip/.test(other) && /rolled to the DM/.test(other) && !new RegExp('\\b'+tot+'\\b').test(other), other);
  await a.evaluate(() => closeRoll()); await a.waitForTimeout(300);
  ok('the card closed: Roll to is back to Table', await a.evaluate(() => SR.to === 'table'));

  // Just me: rolled by the server, nothing shared
  await a.evaluate(() => { srToSet('self'); ui.freeRoll = { d: { 6: 1 }, m: 0 }; freeRoll(); });
  await a.waitForFunction(() => { const n = document.querySelector('#dock .roll .nums .n'); return n && !/\?/.test(n.textContent); }, null, { timeout: 15000 }).catch(() => {});
  const mark2 = await a.evaluate(() => (document.querySelector('#dock .srmark') || {}).textContent || ''), n0 = await h.evaluate(() => SR.feed.length);
  await h.waitForTimeout(1500);
  ok('Just me: "Just for you", nothing new at the table', /Just for you/.test(mark2) && await h.evaluate(n => SR.feed.length === n, n0), mark2);
  await a.evaluate(() => closeRoll());

  // the DM's dice: in the open (the players see it) and behind the screen (a stub), in the Rolls tab
  await dmTab(d, 'rolls');
  const dmRoll = async (hid, label) => {
    await d.click('#dmclear').catch(() => {}); await d.click('[data-die="20"]'); await d.click('[data-mod="1"]'); await d.fill('#dmlabel', label);
    const on = await d.evaluate(() => document.querySelector('#dmhid').getAttribute('aria-checked') === 'true'); if (on !== hid) await d.click('#dmhid');
    await d.click('#dmroll'); await d.waitForSelector('.dmres', { timeout: 15000 });
    return d.evaluate(() => +document.querySelector('.dmrt').firstChild.textContent);
  };
  const open = await dmRoll(false, 'Goblin attack');
  await h.waitForFunction(() => [...document.querySelectorAll('#srtoasts .srtoast')].some(e => /Goblin attack/.test(e.textContent)), null, { timeout: 6000 }).catch(() => {});
  const seen = await h.evaluate(() => { const e = [...document.querySelectorAll('#srtoasts .srtoast')].find(x => /Goblin attack/.test(x.textContent)); return e && { text: e.textContent, tot: +(e.querySelector('.srtot') || {}).textContent }; });
  ok('a DM roll in the open: the players see it, the same total', seen && /DM/.test(seen.text) && seen.tot === open, { seen, open });
  // hover descriptions: a mouse on an icon-only button shows its name after a moment; a button that says it already doesn't
  // (scrolled there first and two frames let go: the Rolls tab put the tray lower, and a scroll event landing just after
  // the mouse arrives hides a waiting description, as it should for a real scroll)
  await d.$eval('[data-mod="-1"]', el => el.scrollIntoView({ block: 'center' })); await d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await d.hover('[data-mod="-1"]');
  const tipOf = () => d.evaluate(() => { const x = document.querySelector('#hovertip'); return x && !x.hidden ? x.textContent : ''; });
  await d.waitForFunction(() => { const x = document.querySelector('#hovertip'); return x && !x.hidden; }, null, { timeout: 3000 }).catch(() => {});
  const tip = await tipOf();
  ok('hover descriptions: a mouse on the modifier − shows "Modifier one lower" (its aria-label)', tip === 'Modifier one lower', tip);
  await d.screenshot({ path: watch.shot('dm-hovertip-1024.png'), clip: { x: 0, y: Math.max(0, (await d.evaluate(() => document.querySelector('[data-mod="-1"]').getBoundingClientRect().top)) - 80), width: 1024, height: 160 } });
  await d.hover('#dmroll'); await d.waitForTimeout(800);
  ok('…and nothing on a button whose text already says it (Roll)', await tipOf() === '');
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const q = await ctx.newPage(); q.errs = []; watch(q, q.errs);
    await q.goto(B + '/help.html'); await q.waitForLoadState('load');
    await q.evaluate(() => { const x = document.createElement('button'); x.id = 'tiptest'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕'; document.querySelector('main, body').prepend(x); });
    await q.hover('#tiptest'); await q.waitForTimeout(900);
    ok('…a touch phone gets none (an icon-only ✕ hovered on the Help page)', await q.evaluate(() => { const x = document.querySelector('#hovertip'); return !x || x.hidden; }) && !q.errs.length, q.errs);
    await ctx.close(); }
  { const tags = {}; for (const u of ['/', '/dm.html', '/admin.html', '/help.html', '/legal.html', '/no-such-page', '/signed-in.html', '/sheet.html', '/try.html']) tags[u] = /<script src="\/hovertip\.js/.test(await (await fetch(B + u)).text());
    ok('…loaded on every page, the sheets too (#535: one source; the engine\'s own copy is gone)', Object.values(tags).every(v => v === true), tags); }
  const hidden = await dmRoll(true, 'Perception for the ogre');
  await d.screenshot({ path: watch.shot('dm-screen-1024.png'), fullPage: true });
  await h.waitForTimeout(2000);
  const st = await h.evaluate(() => ({ feed: SR.feed.slice(-1)[0], toast: [...document.querySelectorAll('#srtoasts .srtoast')].map(e => e.textContent).join(' | ') }));
  ok('a roll behind the screen: the players get "rolled behind the screen", no label, no dice', st.feed && st.feed.h === true && !st.feed.l && !st.feed.g && !/ogre/.test(st.toast) && /behind the screen/.test(st.toast), st);
  ok('…and the DM\'s own list shows it in full, the same total', await d.evaluate(n => [...document.querySelectorAll('#dmfeed .rlrow.dmonly')].some(r => /ogre/.test(r.textContent) && /behind the screen/.test(r.textContent) && +r.querySelector('.srtot').textContent === n), hidden));
  { const times = await d.evaluate(() => [...document.querySelectorAll('#dmfeed .srt')].map(x => x.textContent));
    ok('roll times are 24-hour HH:MM (no AM/PM, en-US browser)', times.length >= 2 && times.every(x => /^\d\d:\d\d$/.test(x)), times); }
  { // #525: a page that opens reads each record it follows once; the realtime's first connect reads nothing again (the
    // sheet read its feed twice), and the DM screen fetches the campaign id once (party sheets and journal shared it)
    const opened = async (p, url, sel) => {
      const q = await p.ctx.newPage(), n = {};
      q.on('request', r => { const m = r.method() === 'GET' && r.url().match(/\/api\/collections\/(roll_feeds|tables)\/records\/(\w+)/); if (m) n[m[1] + ' ' + m[2]] = (n[m[1] + ' ' + m[2]] || 0) + 1; });
      const connected = q.waitForResponse(r => /\/api\/realtime$/.test(r.url()) && r.request().method() === 'POST');
      await q.goto(url); await q.waitForSelector(sel, { state: 'attached' }); await connected;
      await q.waitForFunction(() => document.readyState === 'complete');
      await q.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the connect's listeners have run
      await q.close(); return n;
    };
    // on its Rolls tab: a hidden tab's card is drawn when it shows, and since #528 the feed's first read waits for the
    // live subscription, so it lands after the first paint (it used to race it)
    const dm = await opened(d, B + '/dm.html?table=' + new URL(d.url()).searchParams.get('table') + '#rolls', '#dmfeed .rlrow'), sheet = await opened(h, h.url(), '#vitals');
    const feeds = o => Object.keys(o).filter(k => /^roll_feeds/.test(k));
    ok('#525: the DM screen reads each roll feed once when it opens (table and DM feed)', feeds(dm).length === 2 && feeds(dm).every(k => dm[k] === 1), dm);
    ok('#525: …and the table record once (the campaign id fetched once)', Object.keys(dm).filter(k => /^tables/.test(k)).every(k => dm[k] === 1), dm);
    ok('#525: a seated player\'s sheet reads the table feed once when it opens', feeds(sheet).length === 1 && sheet[feeds(sheet)[0]] === 1, sheet); }
  ok('the DM screen fits a phone too (no sideways scroll at 390 px)', await (async () => { await d.setViewportSize({ width: 390, height: 844 }); await d.waitForTimeout(200); return d.evaluate(() => document.documentElement.scrollWidth <= 391); })());
  await d.screenshot({ path: watch.shot('dm-screen-390.png'), fullPage: true });
  ok('hidden is the DM\'s own: a player can\'t read the DM feed', (await api('/api/collections/roll_feeds/records?filter='+encodeURIComponent("audience='dm'"), { headers: { Authorization: await h.evaluate(() => window.SHEET.pb.authStore.token) } })).items.length === 0);

  // ⚔️ Turn order: a new fight, Pip rolls Initiative on the sheet, the DM rolls the goblins' with the ⚔️ Initiative
  // switch (label "goblins"); highest first, Next turn moves on and starts round 2 after the last. (Typing a label
  // that starts with "Initiative" still works: tools/test/web/e2e-turns.js rolls "Initiative boss" that way.)
  await d.setViewportSize({ width: 1024, height: 900 });
  await dmTab(d, 'combat');
  await d.click('#dmfight'); await d.waitForFunction(() => /line up here/.test(document.querySelector('#dmturns').textContent));
  ok('an empty turn order says the next step: add enemies, Roll initiative (#1024), not "the dice below"', await d.evaluate(() => { const t = document.querySelector('#dmturns').textContent; return /add enemies/.test(t) && /Roll initiative/.test(t) && !/dice below/.test(t); }));
  ok('⚔️ Turn order: a new fight starts empty', true);
  await a.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await a.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const pipInit = await a.evaluate(() => checkRoll.t.pick + D.initiative); await a.evaluate(() => closeRoll());
  await dmTab(d, 'rolls');
  await d.click('#dmclear'); await d.click('#dminit');
  ok('⚔️ Initiative switch: on, and with no dice picked it starts with a d20', await d.evaluate(() => document.querySelector('#dminit').getAttribute('aria-checked') === 'true' && document.querySelector('.frformula').textContent.trim() === '1d20'));
  if (await d.getAttribute('#dmhid', 'aria-checked') === 'true') await d.click('#dmhid');   // in the open this time
  await d.click('[data-mod="1"]'); await d.fill('#dmlabel', 'goblins'); await d.click('#dmroll'); await d.waitForSelector('.dmres', { timeout: 15000 });
  const gob = await d.evaluate(() => +document.querySelector('.dmrt').firstChild.textContent);
  await d.screenshot({ path: watch.shot('dm-initiative-1024.png'), fullPage: true });
  ok('…the roll reads "Initiative goblins" in the feed', await d.evaluate(() => [...document.querySelectorAll('#dmfeed .rlrow')].some(r => /Initiative goblins/.test(r.textContent))));
  const fd = (await api('/api/collections/roll_feeds/records?filter='+encodeURIComponent("table='"+T.id+"' && audience='table'"), { headers: { Authorization: su } })).items[0];
  const ge = fd && (fd.rolls || []).find(e => e.l === 'Initiative goblins');
  ok('…stored as before: label "Initiative goblins", kind init (a kind the sheets already send)', ge && ge.k === 'init' && !ge.c, ge || (fd ? fd.rolls.map(e => e.l + '|' + e.k) : 'no feed'));
  await dmTab(d, 'combat');
  await d.waitForFunction(() => document.querySelectorAll('#dmturns li').length === 2, null, { timeout: 8000 }).catch(() => {});
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns li')].map(li => ({ n: li.querySelector('.dmtn').textContent, t: +li.querySelector('.dmtt').textContent, on: li.classList.contains('on') })));
  const want = [{ n: 'Pip', t: pipInit }, { n: 'goblins', t: gob }].sort((x, y) => y.t - x.t || (x.n === 'Pip' ? -1 : 1));
  ok('…Pip\'s Initiative and the goblins\' (from the switch), highest first, the first one\'s turn', order.length === 2 && /Pip/.test(order[0].n) === /Pip/.test(want[0].n) && order[0].t === want[0].t && order[0].on, { order, want });
  await d.click('#dmnext'); await d.click('#dmnext');
  ok('…Next turn twice: back to the top, round 2', await d.evaluate(() => document.querySelector('#dmturns li').classList.contains('on') && /Round 2/.test(document.querySelector('#dmturns').textContent)));
  await d.screenshot({ path: watch.shot('dm-turns-1024.png') });

  // ── 3D dice (#52, web/dm-3d.js): the DM's rolls throw the sheet's dice. This browser has had reduced motion on all
  // along: nothing was thrown and the dice weren't even downloaded. Then motion on: a tap loads them, a roll in the
  // open and one behind the screen (on the DM's own screen only) each throw as many dice as were rolled, and go.
  ok('3D dice, reduced motion: no throw, and three.js and the dice never downloaded', await d.evaluate(() => !window.THREE && !window.DMDice
    && !performance.getEntriesByType('resource').some(e => /three\.min|dm-dice/.test(e.name))));
  await d.emulateMedia({ reducedMotion: 'no-preference' });
  await dmTab(d, 'rolls');
  await d.click('#dmlabel');   // a tap: the dice start downloading
  await d.waitForFunction(() => window.DMDice && window.DMDice.ready(), null, { timeout: 20000 }).catch(() => {});
  // every throw: how many dice were on the table, and whether the overlay went again
  await d.evaluate(() => { window.__throws = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    if (!n.classList || !n.classList.contains('fxdice')) return; const t = { dice: 0, gone: false }; window.__throws.push(t);
    requestAnimationFrame(() => { t.dice = window.DMDice.d3.scene.children.filter(c => c.type === 'Group' || c.type === 'Mesh').length; });
    new MutationObserver((_, o) => { if (!n.isConnected) { t.gone = true; o.disconnect(); } }).observe(document.body, { childList: true }); }))).observe(document.body, { childList: true }); });
  const throwRoll = async hid => {
    await d.evaluate(() => { const b = document.querySelector('#dmclear'); if (b && !b.disabled) b.click(); }); await d.click('[data-die="6"]'); await d.click('[data-die="6"]'); await d.click('[data-die="20"]');
    const on = await d.evaluate(() => document.querySelector('#dmhid').getAttribute('aria-checked') === 'true'); if (on !== hid) await d.click('#dmhid');
    const n0 = await d.evaluate(() => window.__throws.length);
    await d.click('#dmroll'); await d.waitForSelector('.dmres', { timeout: 15000 });
    await d.waitForFunction(n => window.__throws.length > n && window.__throws[n].gone, n0, { timeout: 8000 }).catch(() => {});
    return d.evaluate(n => window.__throws[n] || null, n0);
  };
  const t1 = await throwRoll(false);
  ok('3D dice: a roll in the open (2d6 + 1d20) throws three dice, which land and go', t1 && t1.dice === 3 && t1.gone, t1);
  const t2 = await throwRoll(true);
  ok('3D dice: a roll behind the screen throws on the DM\'s own screen too', t2 && t2.dice === 3 && t2.gone, t2);
  // the biggest throw (12 dice, the most that throw) on the narrowest phone: mid-throw, then the result
  await d.setViewportSize({ width: 320, height: 640 });
  await d.evaluate(() => { const b = document.querySelector('#dmclear'); if (b && !b.disabled) b.click(); const h = document.querySelector('#dmhid'); if (h.getAttribute('aria-checked') === 'true') h.click(); });
  for (let i = 0; i < 12; i++) await d.click('[data-die="6"]');
  { const n = await d.evaluate(() => window.__throws.length); await d.click('#dmroll');
    await d.waitForFunction(k => window.__throws.length > k, n, { timeout: 8000 }).catch(() => {}); await d.waitForTimeout(450);
    await d.screenshot({ path: watch.shot('dm-dice-320-throw.png') });
    await d.waitForFunction(k => window.__throws[k] && window.__throws[k].gone, n, { timeout: 8000 }).catch(() => {});
    const t = await d.evaluate(k => window.__throws[k] || null, n);
    ok('3D dice: 12d6 on a 320 px phone throws all twelve, which land and go', t && t.dice === 12 && t.gone, t);
    await d.screenshot({ path: watch.shot('dm-dice-320-after.png') }); }
  await d.setViewportSize({ width: 1024, height: 844 });
  await d.emulateMedia({ reducedMotion: 'reduce' });
  const n3 =await d.evaluate(() => window.__throws.length);
  await d.click('#dmroll'); await d.waitForTimeout(600);
  ok('3D dice: reduced motion turned on again: the number shows, no throw', await d.evaluate(n => window.__throws.length === n && !!document.querySelector('.dmres'), n3));

  // a table action the server refuses (sweep #70 for #64): a message, and the table is still there
  await dmTab(d, 'settings');
  await d.route('**/api/dm/leave', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 500, message: 'Something went wrong.', data: {} }) }));
  await d.click('#dmleave'); await d.click('#dmleaveyes'); await d.waitForSelector('.dmtable .dmmsg', { timeout: 10000 }).catch(() => {});
  ok('#64: Stop being the DM fails (500): a message says so, and the table is still there', await d.evaluate(() => !!document.querySelector('#dmtray') && /went wrong/.test((document.querySelector('.dmtable .dmmsg') || {}).textContent || '')));
  await d.unroute('**/api/dm/leave');
  // stepping down
  await d.click('#dmleave'); await d.click('#dmleaveyes'); await d.waitForFunction(() => !document.querySelector('#dmtray'), null, { timeout: 10000 }).catch(() => {});
  ok('Stop being the DM: back to the Become card', await d.evaluate(() => !document.querySelector('#dmtray') && !!document.querySelector('#dmlink')));
  // 📚 Party sheets on a code table: none (its DM isn't proven on D&D Beyond), and the card says so
  await d.evaluate(() => { const m = document.querySelector('#dmmake'); if (m) m.open = true; });
  await d.fill('#dmname', 'Side quest'); await d.click('#dmmakego');
  await d.waitForFunction(() => /Side quest/.test((document.querySelector('.dmname') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await dmTab(d, 'party');
  ok('📚 Party sheets on a code table: no sheets, "a quick campaign has none"', await d.evaluate(() => { const c = document.querySelector('#dmparty'); return !!c && !c.querySelector('a') && /quick campaign has no party sheets/.test(c.textContent); }));
  await dmTab(d, 'settings');
  await d.route('**/api/tables/delete', r => r.abort('failed'));   // no answer at all (the connection dropped)
  await d.click('#dmleave'); await d.click('#dmdelyes'); await d.waitForSelector('.dmtable .dmmsg', { timeout: 10000 }).catch(() => {});
  const delMsg = await d.evaluate(() => (document.querySelector('.dmtable .dmmsg') || {}).textContent || '');
  await d.unroute('**/api/tables/delete');
  ok('#64: Delete the table, no answer from the server: "didn’t go through", and the table is still there', /didn’t go through/.test(delMsg) && await d.evaluate(() => /Side quest/.test(document.querySelector('.dmname').textContent)), delMsg);

  for (const [n, p] of [['Pip', a], ['Corwin', h], ['DM', d]]) ok(n + ': no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
