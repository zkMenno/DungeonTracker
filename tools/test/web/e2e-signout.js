// Every sign-out wipes this device (#47, security audit Nov 2026, finding 5): the app's own sign-outs (a login the
// server refuses on the home page, the sheet or the DM screen; a login this browser knows has expired) wipe the
// character list, sheets, trackers and notes like the Sign out button, keeping only changes not sent yet (Menno,
// 11 Nov) until the same account is back; a different account signing in on the same browser never sees the last
// one's data, not even before the server answers; the same account offline still opens its sheet.
// Two invented accounts on one browser (one Playwright context = one device): A plays Pip, B plays Corwin.
// Run: node tools/test/web/e2e-signout.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
// Screenshots for the Ready issue (#875): 320, 390 and 1280 px wide, light and dark, of what sel shows (the page if
// no sel); back to 390 and this device's own light or dark after. Taken on every run (cheap); verify.sh's folder or tmp.
const shots875 = async (p, name, sel) => {
  for (const w of [320, 390, 1280]) for (const m of ['light', 'dark']) {
    await p.setViewportSize({ width: w, height: 844 }); await p.evaluate(m => document.documentElement.setAttribute('data-theme', m), m); await p.waitForTimeout(150);
    const el = sel && await p.$(sel); await (el || p).screenshot({ path: watch.shot(name + '-' + w + '-' + m + '.png') }).catch(() => {});
  }
  await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(() => { const k = localStorage.getItem('dt-mode'); if (k === 'light' || k === 'dark') document.documentElement.setAttribute('data-theme', k); else document.documentElement.removeAttribute('data-theme'); });
};
const B = watch.B;
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now(), PW = 'Passw0rd-x1', emA = 'wa' + t + '@example.test', emB = 'wb' + t + '@example.test';
  // Signs up with a password and adds the character with this D&D Beyond id; ends on its sheet.
  const signUp = async (p, em, ddb) => {
    await p.goto(B + '/#signin'); await p.fill('input[name=email]', em); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', PW); await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add');
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + ddb); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  };
  // Signs in with the password (an existing account); doesn't wait for what comes next.
  const signIn = async (p, em) => {
    await p.goto(B + '/#signin'); await p.fill('input[name=email]', em); await p.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await p.fill('input[name=password]', PW); await p.click('#pwgo');
  };
  // This device's player data, as the wipe sees it (settings and the app's own keys left out)
  const data = p => p.evaluate(() => Object.keys(localStorage).filter(k => /^(sheet-cache-|sheet-at-|note-queue-|sheet-list$|last-sheet$|note-failed-|dm-foes-)/.test(k)
    || /^copy-/.test(k) || /-play-|-notes-/.test(k)).sort());
  // Waits until the tracker save from opening the sheet is stored on the server (watch.saved). A forced sign-out
  // keeps unsent changes on purpose (web/sw-register.js wipeLocal(keepUnsent)), so on a busy machine a fixed wait
  // alone left the tracker and its -dirty mark behind and the wipe checks failed (#174). The fixed wait stays first.
  const saved = async (p, ms) => { await p.waitForTimeout(ms); await watch.saved(p, 20000).catch(() => {}); };
  const login = p => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('pocketbase_auth')); } catch (_) { return null; } });
  // A login that looks fine to this browser but the server refuses (signature wrong), or one already expired
  const forge = (p, expired) => p.evaluate(exp => {
    const a = JSON.parse(localStorage.getItem('pocketbase_auth')), b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const pay = JSON.parse(atob(a.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    pay.exp = exp ? Math.floor(Date.now() / 1000) - 3600 : Math.floor(Date.now() / 1000) + 86400;
    a.token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(pay) + '.' + 'x'.repeat(43); localStorage.setItem('pocketbase_auth', JSON.stringify(a));
  }, expired);

  // Account B first, on another device: it has Corwin.
  const other = await b.newContext({ viewport: { width: 390, height: 844 } }), po = await other.newPage(); po.setDefaultTimeout(30000);
  await signUp(po, emB, 900000001); await other.close();

  // The shared device: A signs up, adds Pip, sees the home list and opens the sheet (the offline copy is kept).
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);
  await signUp(p, emA, 900000002);
  const sheetUrl = p.url(), cid = await p.evaluate(() => window.SHEET.character.id), meA = (await login(p)).record.id;
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open'); await p.goto(sheetUrl); await p.waitForSelector('#vitals');
  await p.evaluate(() => navigator.serviceWorker.ready); await saved(p, 1200);
  const had = await data(p);
  ok('A\'s device holds the list, the last sheet and the offline copy of Pip', had.includes('sheet-list') && had.includes('last-sheet') && had.includes('sheet-cache-' + cid), had);
  ok('…and is marked as A\'s', await p.evaluate(() => localStorage.getItem('dt-account')) === meA);

  // 1. The server refuses A's login on the home page (a login that looks valid here): signed out, everything wiped
  // but a note A wrote offline and hasn't sent yet.
  await p.evaluate(c => localStorage.setItem('note-queue-' + c, JSON.stringify([{ op: 'create', body: 'unsent note of A' }])), cid);
  await forge(p, false); await p.goto(B + '/');
  await p.waitForFunction(() => !!document.querySelector('#login'), null, { timeout: 15000 }).catch(() => {});
  let left = await data(p);
  ok('a refused login on the home page signs out', !(await login(p)) || !(await login(p)).token);
  ok('…and wipes the list, the sheet copy, the tracker and notes', left.length === 1 && left[0] === 'note-queue-' + cid, left);
  ok('…keeping only the unsent note, still marked as A\'s', await p.evaluate(() => localStorage.getItem('dt-account')) === meA);

  // 2. A signs back in: the same account, so the unsent note is still there to send.
  await signIn(p, emA); await p.waitForSelector('#mine .ch a.open');
  ok('the same account back: its unsent note is still waiting', (await data(p)).includes('note-queue-' + cid));
  await p.evaluate(c => localStorage.removeItem('note-queue-' + c), cid);

  // 3. A login this browser knows has expired, on the sheet: off to sign in, and the home page wipes.
  await p.goto(sheetUrl); await p.waitForSelector('#vitals'); await saved(p, 800);
  await forge(p, true); await p.goto(sheetUrl);
  await p.waitForFunction(() => location.pathname === '/' && !!document.querySelector('#login'), null, { timeout: 15000 }).catch(() => {});
  left = await data(p);
  ok('an expired session on the sheet goes to sign in and leaves nothing cached', left.length === 0, left);
  ok('…only the account mark stays (an id, so a different account signing in later still wipes)', await p.evaluate(() => localStorage.getItem('dt-account')) === meA);

  // 4. A refused login on the sheet itself (the sheet page's own sign-out) wipes too.
  await signIn(p, emA); await p.waitForSelector('#mine .ch a.open'); await p.goto(sheetUrl); await p.waitForSelector('#vitals'); await saved(p, 800);
  await forge(p, false); await p.goto(sheetUrl);
  await p.waitForFunction(() => !!document.querySelector('#login'), null, { timeout: 15000 }).catch(() => {});
  left = await data(p);
  ok('a refused login on the sheet signs out and leaves nothing cached', left.length === 0 && !((await login(p)) || {}).token, left);

  // 5. The DM screen's sign-out wipes too.
  await signIn(p, emA); await p.waitForSelector('#mine .ch a.open'); await p.waitForTimeout(500);
  // (a fight's order, its kept rows and the typed numbers hold names, Hidden ones too: review of batch 2027-01-01-c)
  await p.evaluate(() => ['dm-turns-x1', 'dm-kept-x1', 'dm-inits-x1'].forEach(k => localStorage.setItem(k, '{"since":1,"list":{}}')));
  await forge(p, false); await p.goto(B + '/dm.html');
  await p.waitForFunction(() => location.pathname === '/', null, { timeout: 15000 }).catch(() => {});
  left = await data(p);
  ok('a refused login on the DM screen signs out and leaves nothing cached', left.length === 0, left);
  { const dm = await p.evaluate(() => Object.keys(localStorage).filter(k => /^dm-(turns|kept|inits)-/.test(k))); ok('…nor a fight of the DM: the order, the kept rows, the typed numbers', !dm.length, dm); }

  // 6. The same account offline still opens its sheet and its list (nothing wiped for being offline).
  await signIn(p, emA); await p.waitForSelector('#mine .ch a.open'); await p.goto(sheetUrl); await p.waitForSelector('#vitals');
  await p.evaluate(() => navigator.serviceWorker.ready); await saved(p, 1200);
  await ctx.setOffline(true);
  await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }).catch(() => {});
  ok('offline, the same account still opens its sheet', await p.evaluate(() => typeof D === 'object' && !!document.querySelector('#vitals')));
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open', { timeout: 10000 }).catch(() => {});
  ok('…and its list', await p.evaluate(() => !!document.querySelector('#mine .ch a.open')));
  ok('…with nothing wiped', (await data(p)).includes('sheet-cache-' + cid));
  const pipCopy = await p.evaluate(c => localStorage.getItem('sheet-cache-' + c), cid);

  // 6b. Offline with no saved list (a player who only ever opened the sheet by its link): the home page lists the
  // sheet from its offline copy and never shows the new-player steps (#875, A4). Another owner's copy that slipped
  // past the device mark isn't listed. With nothing kept at all it says the list comes back online. Then ☰ → Leave
  // the table with an unsent note: "Leave anyway" is red, Cancel is first and focused.
  const home6b = async () => { await p.goto(B + '/'); await p.waitForFunction(() => { const m = document.querySelector('#mine'); return m && !/Rolling for initiative/.test(m.textContent); }, null, { timeout: 15000 }).catch(() => {}); await p.waitForSelector('#shared[data-ready]', { timeout: 15000 }).catch(() => {}); };   // also after /api/tables has answered (the second draw)
  await p.evaluate(() => { localStorage.removeItem('sheet-list'); const c = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /^sheet-cache-(?!lru)/.test(k))));
    localStorage.setItem('sheet-cache-zzforeign', JSON.stringify(Object.assign({}, c, { id: 'zzforeign', owner: 'someoneelse0001', name: 'Mallory Stranger', campaign: c.campaign || 'zzcamp', visibility: 'party' }))); });
  await home6b();
  const v6 = await p.evaluate(() => ({ mine: document.querySelector('#mine').textContent, page: document.querySelector('#main').textContent, steps: !!document.querySelector('.newdnd') }));
  ok('6b offline with no saved list: the sheet kept on this device is listed', /Pip/.test(v6.mine), v6.mine.slice(0, 120));
  ok('…another owner\'s copy is not, anywhere (Campaigns cards included)', !/Mallory/.test(v6.page));
  ok('…and no new-player steps', !v6.steps);
  await p.evaluate(() => { localStorage.removeItem('sheet-list'); Object.keys(localStorage).filter(k => /^sheet-cache-/.test(k)).forEach(k => localStorage.removeItem(k)); });
  await home6b();
  const e6 = await p.evaluate(() => ({ mine: document.querySelector('#mine').textContent, steps: !!document.querySelector('.newdnd'), toast: (document.querySelector('#msg') || {}).textContent || '' }));
  ok('6b offline with nothing kept: "back online" in the list, no "None yet", no new-player steps', /back online/.test(e6.mine) && !/None yet/.test(e6.mine) && !e6.steps, e6);
  ok('…and no "Showing the sheets kept on this device" toast over an empty list', !/kept on this device/.test(e6.toast), e6.toast);
  await shots875(p, 'offline-home');
  await p.evaluate(() => localStorage.setItem('note-queue-6b', JSON.stringify([{ op: 'create', body: 'unsent' }])));
  await p.click('#tmbtn'); await p.click('#out'); await p.waitForSelector('.askpop', { timeout: 10000 }).catch(() => {});
  const lv = await p.evaluate(() => { const y = document.querySelector('.askpop [data-a="1"]'), n = document.querySelector('.askpop [data-a="0"]');
    return y ? { cls: y.className, focus: document.activeElement === n, cancelLeft: n.getBoundingClientRect().left < y.getBoundingClientRect().left } : null; });
  ok('6b Leave the table with unsent changes: "Leave anyway" is red (danger), not the main blue', !!lv && /\bdanger\b/.test(lv.cls) && /\bsolid\b/.test(lv.cls) && !/\bprimary\b/.test(lv.cls), lv);
  ok('…Cancel is first and focused', !!lv && lv.focus && lv.cancelLeft, lv);
  await shots875(p, 'leave-unsent');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.askpop')).catch(() => {});
  await p.evaluate(([c, copy]) => { localStorage.removeItem('note-queue-6b'); localStorage.setItem('sheet-cache-' + c, copy); }, [cid, pipCopy]);
  await ctx.setOffline(false);

  // 6c. Online, the server refusing the character list: "lost in the fog" once, in the list, and no new-player steps
  await p.evaluate(() => localStorage.removeItem('sheet-list'));
  await p.route(/\/api\/collections\/characters\/records/, r => r.fulfill({ status: 500, body: '{}' }));
  await p.evaluate(() => Object.keys(localStorage).filter(k => /^sheet-cache-/.test(k)).forEach(k => localStorage.setItem('_' + k, localStorage.getItem(k)) || localStorage.removeItem(k)));
  await home6b();
  const f6 = await p.evaluate(() => ({ mine: document.querySelector('#mine').textContent, steps: !!document.querySelector('.newdnd'), toast: (document.querySelector('#msg') || {}).textContent || '' }));
  ok('6c online but the list refused: "lost in the fog" in the list, no new-player steps', /lost in the fog/.test(f6.mine) && !f6.steps, f6);
  ok('…said once (no toast repeating it)', !/lost in the fog/.test(f6.toast), f6.toast);
  await p.unroute(/\/api\/collections\/characters\/records/);
  await p.evaluate(() => Object.keys(localStorage).filter(k => /^_sheet-cache-/.test(k)).forEach(k => { localStorage.setItem(k.slice(1), localStorage.getItem(k)); localStorage.removeItem(k); }));

  // 7. A's login goes without a wipe (as an older version or another tab could leave it), then B signs in on this
  // browser while the server is slow to send the lists: B never sees Pip, not even before the server answers.
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open');
  // (a second tab on A's sheet meanwhile: it leaves the sheet as soon as the login goes)
  const p2 = await ctx.newPage(); p2.errs = []; watch(p2, p2.errs); await p2.goto(sheetUrl); await p2.waitForSelector('#vitals'); await p2.waitForTimeout(800);
  await p.evaluate(() => localStorage.removeItem('pocketbase_auth'));
  await p2.waitForFunction(() => location.pathname === '/', null, { timeout: 10000 }).catch(() => {});
  ok('a second tab on A\'s sheet leaves it when the login goes in the other tab', new URL(p2.url()).pathname === '/');
  await p2.close();
  let slow = true;
  await p.route(/\/api\/collections\/characters\/records/, async r => { if (slow) await new Promise(res => setTimeout(res, 3000)); r.continue().catch(() => {}); });
  const seen = [];
  await signIn(p, emB);
  for (let i = 0; i < 40; i++) {   // ~4 s of looking, every 100 ms, from the click on
    const s = await p.evaluate(() => (document.querySelector('#mine') || {}).textContent || '').catch(() => ''); seen.push(s);
    await p.waitForTimeout(100);
  }
  slow = false;
  await p.waitForFunction(() => /Corwin/.test((document.querySelector('#mine') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('B signing in on A\'s browser never sees Pip, not even before the server answers', !seen.some(s => /Pip/.test(s)), seen.filter(s => /Pip/.test(s)).slice(0, 1));
  ok('…B\'s own Corwin shows once the server answers', await p.evaluate(() => /Corwin/.test(document.querySelector('#mine').textContent) && !/Pip/.test(document.body.textContent)));
  left = await data(p);
  ok('…and nothing of A\'s is left on the device (no copy of Pip, no tracker or notes of it)', !left.some(k => k.includes(cid)) && !left.some(k => /-play-|-notes-/.test(k) && k.includes('900000002')), left);
  const meB = (await login(p)).record.id;
  ok('…the device is now marked as B\'s', await p.evaluate(() => localStorage.getItem('dt-account')) === meB);
  await p.unroute(/\/api\/collections\/characters\/records/);

  // 8. A's unsent changes and a different account: the home page asks first (#405 item 7, Menno 27 Nov "Ask first").
  // Sign out keeps them for A (B's login goes, the device stays A's); Delete wipes them and B goes on. Before, they
  // were wiped without a word.
  const authB = await p.evaluate(() => localStorage.getItem('pocketbase_auth'));
  const plant = () => p.evaluate(m => { localStorage.setItem('dt-account', m); localStorage.setItem('note-queue-zzz', JSON.stringify([{ op: 'create', body: 'A' }])); }, meA);
  await plant(); await p.goto(B + '/'); await p.waitForSelector('.askpop', { timeout: 10000 }).catch(() => {});
  const ask = await p.evaluate(() => { const d = document.querySelector('.askpop'); return d ? { text: d.textContent, focus: document.activeElement && document.activeElement.textContent } : null; });
  ok('…its Delete is red (danger), not the main blue (#875)', await p.evaluate(() => { const y = document.querySelector('.askpop [data-a="1"]'); return !!y && /danger/.test(y.className) && !/primary/.test(y.className); }));
  ok('B signing in with A\'s unsent note on the device: asked first, naming 1 change, focus on Sign out', !!ask && /1 change from the last account/.test(ask.text) && /Sign out/.test(ask.focus || ''), ask);
  ok('…and nothing of it is wiped while the question is open', (await data(p)).includes('note-queue-zzz'));
  await p.click('.askpop [data-a="0"]'); await p.waitForSelector('#login', { timeout: 10000 }).catch(() => {});
  ok('Sign out: B\'s login goes, A\'s note stays, the device stays A\'s', !((await login(p)) || {}).token && (await data(p)).includes('note-queue-zzz')
    && await p.evaluate(() => localStorage.getItem('dt-account')) === meA, await data(p));
  await p.evaluate(a => localStorage.setItem('pocketbase_auth', a), authB);
  await p.goto(B + '/'); await p.waitForSelector('.askpop', { timeout: 10000 }).catch(() => {});
  await p.click('.askpop [data-a="1"]').catch(() => {}); await p.waitForSelector('#mine .ch a.open');
  ok('Delete: A\'s unsent note is wiped and B goes on, the device B\'s', !(await data(p)).includes('note-queue-zzz') && await p.evaluate(() => localStorage.getItem('dt-account')) === meB);
  await plant(); await p.goto(sheetUrl.replace(/\/[^/]+\/(\d+)$/, '/$1')).catch(() => {}); await p.waitForURL(u => new URL(u).pathname === '/', { timeout: 10000 }).catch(() => {});
  await p.waitForSelector('.askpop', { timeout: 10000 }).catch(() => {});
  ok('a sheet opened with A\'s note waiting goes to the home page, which asks', new URL(p.url()).pathname === '/' && !!(await p.$('.askpop')), p.url());
  await p.click('.askpop [data-a="1"]').catch(() => {}); await p.waitForSelector('#mine .ch a.open');

  // 8b. What else Sign out wipes (#396): the campaign names, a board's view, the sync card's reminders, the "later" notes,
  // the home tab and this tab's sessionStorage (all but Site admin's own staff sign-in); the device's settings stay
  // (Menno 27 Nov: "settings all stay"). And a forced sign-out keeps a tracker's -base with its unsent change.
  await p.evaluate(() => { for (const k of ['camp-names', 'dt-board-view-abc', 'dt-sync-checked-1', 'verify-later', 'private-seat-later', 'home-tab', 'dt-board-back']) localStorage.setItem(k, '{}');
    localStorage.setItem('dt-mode', 'dark'); localStorage.setItem('dt-look-123', '{}'); sessionStorage.setItem('copy-reload', 'x'); sessionStorage.setItem('dt-staff', 'keep'); });
  await p.evaluate(() => document.querySelector('#out').click());   // ☰ → Leave the table
  await p.waitForFunction(() => !localStorage.getItem('pocketbase_auth'), null, { timeout: 10000 }).catch(() => {});
  const after = await p.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
  ok('Sign out wipes the campaign names, board views, sync reminders, "later" notes and the home tab',
    !['camp-names', 'dt-board-view-abc', 'dt-sync-checked-1', 'verify-later', 'private-seat-later', 'home-tab', 'dt-board-back'].some(k => after.local.includes(k)), after.local);
  ok('…and this tab\'s sessionStorage, all but the staff sign-in', !after.session.includes('copy-reload') && after.session.includes('dt-staff'), after.session);
  ok('…keeping the device\'s settings (light or dark, a character\'s look)', after.local.includes('dt-mode') && after.local.includes('dt-look-123'), after.local);
  const kept = await p.evaluate(() => { for (const k of ['x-play-77', 'x-play-77-base', 'x-play-77-part']) localStorage.setItem(k, '{}'); localStorage.setItem('x-play-77-dirty', '1');
    window.wipeLocal(true); return ['x-play-77', 'x-play-77-base', 'x-play-77-part', 'x-play-77-dirty'].filter(k => localStorage.getItem(k) !== null); });
  ok('a forced sign-out keeps an unsent tracker with its -base and -part (the merge after signing back in needs them)', kept.length === 4, kept);
  await p.evaluate(() => { for (const k of ['x-play-77', 'x-play-77-base', 'x-play-77-part', 'x-play-77-dirty']) localStorage.removeItem(k); });
  await p.evaluate(a => localStorage.setItem('pocketbase_auth', a), authB);

  // 9. A device from before the mark (no dt-account), as left by the old forced sign-outs.
  const legacy = await p.evaluate(([m, a]) => {
    const auth = localStorage.getItem('pocketbase_auth');   // B stays signed in (the test's own clear() would drop it)
    const put = (list, cacheOwner) => { localStorage.clear(); localStorage.setItem('pocketbase_auth', auth); localStorage.setItem('sheet-list', JSON.stringify(list)); localStorage.setItem('x-play-1', '{}');
      if (cacheOwner) localStorage.setItem('sheet-cache-r1', JSON.stringify({ id: 'r1', owner: cacheOwner })); window.claimLocal(m);
      return { list: localStorage.getItem('sheet-list') !== null, play: localStorage.getItem('x-play-1') !== null, mark: localStorage.getItem('dt-account') === m }; };
    return {
      // A's list holding B's party sheet (a campaign-mate) and A's private one: A's, so all gone
      mate: put([{ id: 'a', owner: a, visibility: 'private' }, { id: 'b', owner: m, visibility: 'party' }]),
      // an offline copy of another owner's sheet (those are only ever the owner's own): all gone
      cache: put([{ id: 'b', owner: m, visibility: 'party' }], a),
      // nothing pointing elsewhere: only the list goes (the server sends it again), the rest stays
      own: put([{ id: 'b', owner: m, visibility: 'private' }, { id: 'c', owner: a, visibility: 'party' }], m),
    }; }, [meB, meA]);
  ok('a device without the mark: a list with another account\'s private sheet wipes everything', !legacy.mate.list && !legacy.mate.play && legacy.mate.mark, legacy.mate);
  ok('…so does an offline copy of another owner\'s sheet', !legacy.cache.list && !legacy.cache.play, legacy.cache);
  ok('…otherwise only the list goes and the rest stays', !legacy.own.list && legacy.own.play, legacy.own);

  // 10. The sheet page itself, offline: B signed in, A's offline copy of Pip still on the device (marked as A's):
  // the sheet doesn't open it.
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open');
  await p.evaluate(([m, c, copy, path]) => { localStorage.setItem('dt-account', m); localStorage.setItem('sheet-cache-' + c, copy); localStorage.setItem('sheet-at-' + path, c); },
    [meA, cid, pipCopy, new URL(sheetUrl).pathname]);
  await ctx.setOffline(true); await p.goto(sheetUrl).catch(() => {}); await p.waitForTimeout(2500);
  ok('offline, B opening Pip\'s address doesn\'t get A\'s saved copy', await p.evaluate(() => !/Pip/.test(document.body.textContent) && typeof D !== 'object'));
  ok('…and the copy is wiped', !(await data(p)).includes('sheet-cache-' + cid));
  await ctx.setOffline(false);

  ok('no page errors', p.errs.length === 0, p.errs.slice(0, 3));
  await b.close();
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
