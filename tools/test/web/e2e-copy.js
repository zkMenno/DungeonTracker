// "Play a copy" of a shared sheet (web/sheet-boot.js playCopy, ?copy=1): a viewer of a sheet shared with the party
// makes a private copy on their device, plays it (also offline), and nothing of it ever reaches the server or mixes
// with the owner's tracker or the viewer's own sheet of the same character. Recopy takes the original's newer data,
// Delete removes every key of it, at most 10 copies stay on a device, a full device says so, and a copy whose
// original is no longer shared is removed when it is opened online. Signing out clears the copies too (and the
// account menu says what signing out keeps and clears).
// Run: node tools/test/web/e2e-copy.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Uses fresh email addresses each run. Modelled on e2e-shared.js: Corwin (900000001) shared with the party, the
// viewer has Pip (900000002), both verified in Saltreach Crossing.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
// A JSON request to the server; returns the parsed answer.
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // A player in their own browser context: signs up and adds the character at link (as in e2e-shared.js).
  const player = async (email, link) => {
    const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForFunction(() => window.SHEET && window.SHEET.character && DB);
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.path = new URL(p.url()).pathname; return p;
  };
  const a = await player('copyviewer'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('copyowner'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');    // Corwin
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});
  const htok = await h.evaluate(() => window.SHEET.pb.authStore.token), atok = await a.evaluate(() => window.SHEET.pb.authStore.token);
  const aid = await a.evaluate(() => window.SHEET.pb.authStore.record.id);
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: htok}, body: JSON.stringify({visibility:'party'})});
  await h.evaluate(() => { S.hp = 30; save(); }); await watch.saved(h);   // the owner's tracker, on the server
  const handle = h.path.split('/')[1], snapKey = 'copy-' + handle + '-900000001';
  // every write the viewer's pages send to the trackers or notes (none may come from a copy)
  const writes = []; a.context().on('request', r => { let from = ''; try { from = r.frame().url(); } catch (_) {}
    if (r.method() !== 'GET' && /\/api\/collections\/(play|notes)\//.test(r.url()) && /[?&]copy=1/.test(from)) writes.push(r.method() + ' ' + r.url()); });
  const copyKeys = p => p.evaluate(() => Object.keys(localStorage).filter(k => k.includes('-copy-') || /^copy-/.test(k)));

  // 1. the shared sheet's banner has the link
  await a.goto(B+h.path); await a.waitForSelector('#vitals'); await a.waitForSelector('.viewbar a[href="?copy=1"]').catch(() => {});
  const link = await a.$('.viewbar a[href="?copy=1"]');
  ok('1. a viewer of the shared sheet sees "Play a copy"', !!link && /Play a copy/.test(await link.textContent()), link && await link.textContent());
  await a.screenshot({path: watch.shot('copy-link.png')});

  // 2. the copy opens: not read-only, no db, the copy banner, the address keeps ?copy=1
  await link.click(); await a.waitForSelector('.copybar'); await watch.until(a, () => typeof DB !== 'undefined' && DB === null && !VIEW);
  ok('2. ?copy=1 opens with !VIEW, DB === null and the copy banner', await a.evaluate(() => !VIEW && DB === null && !window.claude && !!document.querySelector('.copybar') && !document.querySelector('.viewbar') && !document.body.classList.contains('viewonly')));
  ok('2. …the address keeps ?copy=1', new URL(a.url()).search === '?copy=1', a.url());
  ok('2. …the banner names the owner', (await a.textContent('.copybar')).includes('@' + handle), await a.textContent('.copybar'));
  // #1131: a name that ends in "7m" isn't 7 metres (the sheet is in feet here, the default)
  const seven = await a.evaluate(async () => { const was = { ...COPY_OF }, feet = unitText('7m'); Object.assign(COPY_OF, { handle: 'player-7m', name: 'Rolf 7m' }); render();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const t = document.querySelector('.copybar').textContent; Object.assign(COPY_OF, was); render(); return { t, feet }; });
  ok('2. …and leaves names that end in "7m" as they are', seven.feet === '23 ft' && seven.t.includes('@player-7m,') && seven.t.includes('Rolf 7m'), seven);
  await a.evaluate(() => document.querySelector('#menubtn').click()); await watch.until(a, () => !!document.querySelector('.homelink'));
  ok('2. …the menu has no Sync row', await a.evaluate(() => !document.querySelector('[data-act="syncwin"]') && !!document.querySelector('.homelink')));
  await a.evaluate(() => document.querySelector('#menubtn').click());
  for (const c of ['light', 'dark']) { await a.emulateMedia({ colorScheme: c }); await a.waitForSelector('#menubox', { state: 'hidden' }); await watch.still(a); await a.screenshot({path: watch.shot('copy-banner-' + c + '.png')}); }

  // 3. spending HP is kept under a -copy- key (and a note stays on the device)
  await a.evaluate(() => { S.hp = 5; save(); });   // (a copy has no db: save() stores on the device at once)
  await a.evaluate(() => showTab('notes')); await a.waitForSelector('#note-text');
  await a.fill('#note-text', 'Copy note: only on this phone'); await a.click('[data-act="addnote"]'); await watch.until(a, () => (JSON.parse(localStorage.getItem(NKEY)) || []).some(n => /only on this phone/.test(n.text)));
  ok('3. spending HP is saved under a -copy- key', await a.evaluate(c => SKEY.endsWith('-copy-' + c) && JSON.parse(localStorage.getItem(SKEY)).hp === 5, h.cid));
  ok('3. …and a note under a -copy- notes key', await a.evaluate(c => NKEY.endsWith('-copy-' + c) && (JSON.parse(localStorage.getItem(NKEY)) || []).some(n => /only on this phone/.test(n.text)), h.cid));

  // offline: the copy opens again with no connection (service worker + snapshot), with its tracker
  await a.evaluate(() => navigator.serviceWorker.ready); await a.waitForFunction(() => !!navigator.serviceWorker.controller);
  await a.context().setOffline(true);
  await a.reload(); await a.waitForSelector('.copybar', { timeout: 15000 }).catch(() => {});
  ok('offline: the copy opens with no connection, with its tracker', await a.evaluate(() => typeof S === 'object' && S.hp === 5 && !!document.querySelector('.copybar') && location.search === '?copy=1').catch(() => false));
  await a.evaluate(() => { S.hp = 6; save(); }).catch(() => {});
  await a.context().setOffline(false); await a.waitForFunction(() => navigator.onLine);
  ok('offline: a change made there is kept', await a.evaluate(() => JSON.parse(localStorage.getItem(SKEY)).hp === 6));

  // 4. the owner's tracker and notes are untouched, and the copy sent nothing
  { const rec = await api('/api/collections/play/records?filter='+encodeURIComponent('character="'+h.cid+'"'), {headers:{Authorization: htok}});
    ok('4. the owner\'s play record is unchanged (30)', rec.items && rec.items[0] && rec.items[0].state.hp === 30, rec.items && rec.items[0] && rec.items[0].state.hp);
    const notes = await api('/api/collections/notes/records?filter='+encodeURIComponent('author="'+aid+'"'), {headers:{Authorization: atok}});
    ok('4. …and nothing is written to notes', (notes.items || []).length === 0 && !writes.length, { notes: (notes.items || []).length, writes }); }

  // 5. the viewer's own sheet of the same character keeps its own tracker
  await a.goto(B+'/900000001'); await a.waitForFunction(() => window.SHEET && window.SHEET.mine === true && typeof S === 'object', null, { timeout: 30000 }); await watch.saved(a);
  const own = await a.evaluate(() => ({ hp: S.hp, key: SKEY, copy: !!window.SHEET.copy, path: location.pathname }));
  await a.evaluate(() => { S.hp = 9; save(); }); await watch.saved(a);
  ok('5. the viewer\'s own sheet of Corwin has its own tracker', own.hp !== 6 && !own.copy && !own.key.includes('-copy-') && !own.path.startsWith('/' + handle + '/'), own);
  await a.goto(B+h.path+'?copy=1'); await a.waitForSelector('.copybar'); await a.waitForFunction(() => typeof S === 'object');
  ok('5. …and the copy keeps its tracker (6) after the own sheet changed (9)', await a.evaluate(() => S.hp) === 6, await a.evaluate(() => S.hp));

  // 6. after the owner syncs, the copy is unchanged; Recopy takes the new data and starts the tracker over
  const t0 = await a.evaluate(() => DATA.syncedAt);
  h.evaluate(() => { syncWindow(); }); for (let i = 0; i < 2; i++) { await h.waitForSelector('.mbtns [data-m="1"]'); await h.click('.mbtns [data-m="1"]'); await h.waitForTimeout(300); }
  for (let i = 0; i < 40; i++) { const r = await api('/api/collections/characters/records/'+h.cid, {headers:{Authorization: htok}}); if (r.data && r.data.syncedAt !== t0) break; await h.waitForTimeout(500); }
  await a.reload(); await a.waitForSelector('.copybar'); await a.waitForFunction(() => typeof S === 'object' && typeof DATA === 'object');
  ok('6. after the owner syncs, the copy is unchanged', await a.evaluate(t => DATA.syncedAt === t && S.hp === 6, t0), await a.evaluate(() => [DATA.syncedAt, S.hp]));
  await a.click('[data-act="copyagain"]'); await a.waitForSelector('.mbtns [data-m="1"]'); await a.click('.mbtns [data-m="1"]');
  await a.waitForFunction(t => typeof DATA === 'object' && DATA.syncedAt !== t && !!document.querySelector('.copybar'), t0, { timeout: 20000 }).catch(() => {});
  ok('6. …Recopy takes the new data and resets the tracker', await a.evaluate(t => DATA.syncedAt !== t && S.hp === D.hpCur && new URL(location.href).search === '?copy=1', t0), await a.evaluate(() => [DATA.syncedAt, S.hp, D.hpCur]));

  // the shared sheet now says "Play my copy"
  await a.goto(B+h.path); await a.waitForSelector('.viewbar'); await watch.until(a, () => /Play my copy/.test((document.querySelector('.viewbar a[href="?copy=1"]') || {}).textContent || ''));
  ok('the shared sheet says "Play my copy" once there is one', /Play my copy/.test(await a.textContent('.viewbar a[href="?copy=1"]')));

  // 7. Delete removes every -copy- key (and the snapshot), back on the original
  await a.goto(B+h.path+'?copy=1'); await a.waitForSelector('.copybar');
  await a.click('[data-act="copydelete"]'); await a.waitForSelector('.mbtns [data-m="1"]'); await a.click('.mbtns [data-m="1"]');
  await a.waitForURL(u => new URL(u).pathname === h.path && !new URL(u).search); await a.waitForSelector('.viewbar');
  ok('7. Delete copy removes every -copy- key and the snapshot', !(await copyKeys(a)).length, await copyKeys(a));

  // at most 10 copies: with 10 on the device, the 11th offers to delete the oldest
  await a.evaluate(() => { for (let i = 1; i <= 10; i++) localStorage.setItem('copy-player-fake-' + (1000 + i), JSON.stringify({ v: 1, of: 'fake' + String(i).padStart(11, '0'), handle: 'player-fake', ddb_id: 1000 + i, name: 'Fake ' + i, pack: 'bare', data: { id: 1000 + i }, copiedAt: i })); });
  await a.goto(B+h.path+'?copy=1'); await a.waitForSelector('.boot [data-go]');
  ok('limit: the 11th copy offers to delete the oldest', /Fake 1\)/.test(await a.textContent('.boot')), await a.textContent('.boot'));
  await a.click('.boot [data-go]'); await a.waitForSelector('.copybar');
  { const k = await a.evaluate(() => Object.keys(localStorage).filter(x => /^copy-/.test(x)));
    ok('limit: …the oldest goes, 10 copies stay', k.length === 10 && !k.includes('copy-player-fake-1001') && k.includes(snapKey), k); }
  await a.evaluate(() => Object.keys(localStorage).filter(x => /^copy-player-fake-/.test(x)).forEach(x => localStorage.removeItem(x)));

  // a full device: the copy can't be saved, and it says so
  { await a.evaluate(k => localStorage.removeItem(k), snapKey);
    const q = await a.context().newPage(); q.setDefaultTimeout(30000);
    await q.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/^copy-/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    await q.goto(B+h.path+'?copy=1'); await q.waitForSelector('.boot p');
    ok('full device: says the copy couldn\'t be saved', /device is full/.test(await q.textContent('.boot')), await q.textContent('.boot'));
    await q.close(); }

  // 8. the owner makes the sheet private: opening the copy online removes it
  await a.goto(B+h.path+'?copy=1'); await a.waitForSelector('.copybar');
  await a.evaluate(() => { S.hp = 3; save(); });
  ok('8. (a copy again, with a tracker)', (await copyKeys(a)).length >= 2, await copyKeys(a));
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: htok}, body: JSON.stringify({visibility:'private'})});
  // (the loading card is a .boot p too: wait for the answer, not the card; under load the server check takes longer)
  await a.reload(); await a.waitForFunction(() => /isn’t shared with you any more/.test((document.querySelector('.boot') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('8. once the original is private, opening the copy online removes it', /isn’t shared with you any more/.test(await a.textContent('.boot')) && !(await copyKeys(a)).length, [await a.textContent('.boot'), await copyKeys(a)]);

  // 9. signing out on a shared device: the line under Sign out says what stays (the characters, in the account) and
  //    what goes; the played copies go too (another account's view), without an "unsent changes" question for them
  //    (a copy never sends anything). Screenshots of the account menu at 390 and 1280, dark and light.
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: htok}, body: JSON.stringify({visibility:'party'})});
  await a.goto(B+h.path+'?copy=1'); await a.waitForSelector('.copybar');
  await a.evaluate(() => { S.hp = 4; save(); });
  ok('9. (a played copy with a tracker on the device again)', (await copyKeys(a)).length >= 2, await copyKeys(a));
  await a.goto(B+'/'); await a.waitForSelector('#tmbtn'); await a.click('#tmbtn'); await a.waitForSelector('#tmbox:not([hidden])');
  { const line = await a.textContent('#out .dst span');
    ok('9. Sign out: the line under it says the characters stay in the account', line === 'Characters stay in your account', line); }
  // 9b. (Menno, 2 Dec) no wall of text: the line under each menu row's title wraps to two lines at most, like the others.
  for (const w of [390, 1280]) {
    await a.setViewportSize({ width: w, height: 844 }); await a.waitForTimeout(150);
    if (await a.$('#tmbox[hidden]')) await a.click('#tmbtn');
    const tall = await a.evaluate(() => [...document.querySelectorAll('#tmbox .dst > span')].filter(s => s.offsetParent).map(s => ({ t: s.textContent.slice(0, 40), lines: (() => { const r = document.createRange(); r.selectNodeContents(s); return new Set([...r.getClientRects()].map(c => Math.round(c.top))).size; })() })).filter(x => x.lines > 2));
    ok('9b. at ' + w + ' px every account-menu row\'s line under the title is two lines at most (counted: ' + JSON.stringify(tall) + ')', !tall.length, tall); }
  await a.setViewportSize({ width: 390, height: 844 });
  for (const [w, hh, scheme] of [[390, 844, 'dark'], [390, 844, 'light'], [1280, 800, 'dark'], [1280, 800, 'light']]) {
    await a.setViewportSize({ width: w, height: hh }); await a.emulateMedia({ colorScheme: scheme }); await a.waitForTimeout(250);
    if (await a.$('#tmbox[hidden]')) await a.click('#tmbtn');
    await a.screenshot({ path: watch.shot('account-menu-' + w + '-' + scheme + '.png') });
  }
  await a.setViewportSize({ width: 390, height: 844 }); await a.emulateMedia({ colorScheme: 'dark' });
  if (await a.$('#tmbox[hidden]')) await a.click('#tmbtn');
  await a.click('#out'); await watch.until(a, () => !!document.querySelector('.askcard') || !Object.keys(localStorage).some(k => k.includes('-copy-') || /^copy-/.test(k)));
  ok('9. signing out asks nothing about a played copy\'s changes and clears its snapshot, tracker and notes', !(await a.$('.askcard')) && !(await copyKeys(a)).length, [!!(await a.$('.askcard')), await copyKeys(a)]);

  ok('no tracker or notes writes from a copy page at any point', !writes.length, writes);
  { const bad = [a.errs, h.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); } await b.close();
})();
