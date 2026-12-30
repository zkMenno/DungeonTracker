// Offline at the table: a sheet opened once opens again with no connection (service worker + saved copy), tracker
// changes and notes are kept, and they reach the server when the connection is back.
// Run: node tools/test/web/e2e-offline.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Uses a fresh email each run. Network errors while offline are expected and not counted as page errors.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport:{width:390, height:844} }); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.errs = []; watch(p, p.errs);
  // Online first: sign up, add Pip, open the home list and the sheet so the service worker saves both.
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'off'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1'); await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  const url = p.url(), cid = await p.evaluate(() => window.SHEET.character.id), path = new URL(url).pathname;
  // #163: a sheet opened only once (its first open reads D&D Beyond and saves the result) already opens offline
  await p.evaluate(() => window.SHEET.saved); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
  ok('after a first open, the device copy holds the sheet\'s data', await p.evaluate(id => { try { const c = JSON.parse(localStorage.getItem('sheet-cache-' + id)); return !!(c && c.data && c.data.id); } catch (_) { return false; } }, cid));
  await ctx.setOffline(true); await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }).catch(() => {});
  ok('…and the sheet opens offline after that one visit', await p.evaluate(() => typeof D === 'object' && !!document.querySelector('#vitals')));
  await ctx.setOffline(false);
  await p.goto(B+'/'); await p.waitForSelector('#mine .ch a.open');   // the home list, seen once online
  await p.goto(url); await p.waitForSelector('#vitals');   // opened twice online: the saved copy has the synced data
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
  ok('offline support is installed', await p.evaluate(() => !!navigator.serviceWorker.controller));

  // Offline: the sheet and the home list still open; an HP change is kept on the device.
  await ctx.setOffline(true);
  await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }).catch(() => {});
  ok('the sheet opens with no connection', await p.evaluate(() => typeof D === 'object' && !!document.querySelector('#vitals')));
  ok('…and says it is offline', await p.evaluate(() => { const o = document.querySelector('.offline'); return !!o && !o.hidden; }));
  // the offline bar (1 Nov): the header's width, fixed at the top, and the sticky header sits below it (nothing hidden under it)
  await p.waitForTimeout(800);
  const bar = await p.evaluate(() => { const o = document.querySelector('.offline').getBoundingClientRect(), t = document.querySelector('.top .wrap').getBoundingClientRect(),
    n = document.querySelector('.top h1, .top .name, .idrow').getBoundingClientRect(); return { below: n.top >= o.bottom - 1, left: Math.abs(o.left - t.left) < 24, right: Math.abs(o.right - t.right) < 24, o: [o.left, o.top, o.right, o.bottom], t: [t.left, t.right], n: n.top }; });
  ok('…as a bar the header\'s width, with the name and buttons below it, not under it', bar.below && bar.left && bar.right, bar);
  await p.screenshot({ path: watch.shot('offline-bar-390.png') });
  await p.evaluate(() => scrollTo(0, 800)); await p.waitForTimeout(300);
  // (#78: scrolled, the name's row slides up under the bar on purpose; the avatar and buttons stay pinned below it)
  ok('…and it stays at the top while scrolling, on the sticky header\'s background (nothing shows through), the avatar and buttons below it', await p.evaluate(() => {
    const o = document.querySelector('.offline').getBoundingClientRect(), h = document.querySelector('.top').getBoundingClientRect(), n = document.querySelector('.idrow > .crest').getBoundingClientRect();
    return o.top >= 0 && o.top < 30 && h.top <= 1 && n.top >= o.bottom - 1; }));
  await p.screenshot({ path: watch.shot('offline-bar-scrolled-390.png') }); await p.evaluate(() => scrollTo(0, 0));
  await p.goto(B+'/'); await p.waitForSelector('#mine .ch a.open', { timeout: 10000 }).catch(() => {});
  ok('the home page still lists the sheet offline (and keeps you signed in)', await p.evaluate(c => !!document.querySelector('#mine a.open[href="'+c+'"]'), path));
  await p.goto(url); await p.waitForSelector('#vitals', { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => { S.hp = 7; save(); }); await p.waitForTimeout(500);
  ok('a change made offline is kept on the device', await p.evaluate(() => JSON.parse(localStorage.getItem(SKEY)).hp === 7));

  // A note written offline stays in the list; back online, the note and the tracker reach the server.
  await p.evaluate(() => showTab('notes')); await p.waitForTimeout(300);
  await p.fill('#note-text', 'Offline note: the ferryman lied'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(800);
  ok('a note written offline stays in the list', /ferryman lied/.test(await p.textContent('#notelist')));
  await ctx.setOffline(false); await p.waitForTimeout(2500);
  const notes = await (await fetch(B+'/api/collections/notes/records?filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: await p.evaluate(() => window.SHEET.pb.authStore.token) } })).json();
  ok('…and reaches the server when back online', (notes.items||[]).some(n => /ferryman lied/.test(n.text)));
  const tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
  const res = await (await fetch(B+'/api/collections/play/records?filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: tok } })).json();
  ok('back online, it reaches the server', res.items && res.items[0] && res.items[0].state.hp === 7, res.items && res.items[0] && res.items[0].state.hp);
  ok('the offline note goes away', await p.evaluate(() => document.querySelector('.offline').hidden));

  // Back online with notes still queued: a note written while the queue is being sent waits its turn behind them
  // (sent straight away it could overtake them). The first queued note's upload is held for 2 s, so the queue is
  // still going when the second note is written.
  await ctx.setOffline(true);
  await p.fill('#note-text', 'Queue order: first'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(400);
  let held = false;
  await p.route('**/api/collections/notes/records*', async r => { if (!held && r.request().method() === 'POST') { held = true; await new Promise(z => setTimeout(z, 2000)); } r.continue(); });
  await ctx.setOffline(false); await p.waitForTimeout(300);
  await p.fill('#note-text', 'Queue order: second'); await p.click('[data-act="addnote"]'); await p.waitForTimeout(4000);
  await p.unroute('**/api/collections/notes/records*');
  { const list = await (await fetch(B+'/api/collections/notes/records?sort=created&perPage=200&filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: tok } })).json();
    const order = (list.items||[]).map(n => n.text).filter(t => /^Queue order/.test(t));
    ok('a note written while the queue is being sent arrives after the queued one', JSON.stringify(order) === JSON.stringify(['Queue order: first', 'Queue order: second']), order); }

  // Wifi that is connected but dead (#1216): the browser says "online" and nothing answers. After 10 s the sheet says it is
  // offline, from the requests it makes anyway; a slow D&D Beyond read alone doesn't count; the first answer takes it back.
  { const shown = () => p.evaluate(() => { const o = document.querySelector('.offline'); return o.hidden ? '' : o.textContent; });
    const wait = []; let asked = 0;
    await p.route('**/api/**', r => { asked++; wait.push(r); });
    await p.evaluate(() => { window.SHEET.peek().catch(() => {}); }); await p.waitForTimeout(11000);
    ok('a D&D Beyond read of over 10 s is not "offline"', (await shown()) === '' && asked === 1, { shown: await shown(), asked });
    await p.evaluate(() => { S.hp = 6; save(); }); await p.waitForTimeout(6000);
    ok('dead wifi: a change without an answer says nothing yet after 6 s', (await shown()) === '', await shown());
    const before = asked; await p.waitForTimeout(6000);
    ok('…after 10 s the sheet says it is off the map, while the browser says "online"', /wandered off the map/.test(await shown()) && await p.evaluate(() => navigator.onLine), await shown());
    ok('…without asking anything extra', before > 1 && asked === before, { before, asked });
    await p.screenshot({ path: watch.shot('offline-deadwifi-390.png') });
    await p.unroute('**/api/**'); for (const r of wait) await r.continue().catch(() => {});
    await p.waitForFunction(() => document.querySelector('.offline').hidden, null, { timeout: 15000 }).catch(() => {});
    ok('…and the first answer takes it away', (await shown()) === '', await shown());
    // requests that fail at once (a router without internet): first "isn't saving", then the same words
    await p.route('**/api/**', r => r.abort()); await p.evaluate(() => { S.hp = 5; save(); }); await p.waitForTimeout(13000);
    ok('…requests that fail at once end at the same words', /wandered off the map/.test(await shown()), await shown());
    await p.unroute('**/api/**'); await p.evaluate(() => { S.hp = 6; save(); });
    await p.waitForFunction(() => document.querySelector('.offline').hidden, null, { timeout: 70000 }).catch(() => {});
    ok('…which go with the next answer', (await shown()) === '', await shown()); }

  // Offline copies of sheets (window.sheetCache, web/sw-register.js): only the 10 most recently opened are kept (with
  // the addresses pointing at them); a full device makes room by dropping the oldest.
  { const r = await p.evaluate(() => {
      const C = window.sheetCache, keys = () => Object.keys(localStorage).filter(k => /^sheet-cache-(?!lru$)/.test(k));
      const fake = i => ({ id: 'fake' + String(i).padStart(11, '0'), handle: 'player-fake', ddb_id: 1000 + i, data: { pad: 'x'.repeat(2000) } });
      for (let i = 1; i <= 12; i++) { C.put(fake(i), ['/player-fake/' + (1000 + i)]); }
      // (only the fakes count: this tab's own sheet is held open, so pruning keeps its copy, #624)
      const after12 = keys().filter(k => /fake/.test(k)).length, oldestGone = !localStorage.getItem('sheet-cache-' + fake(1).id) && !localStorage.getItem('sheet-at-/player-fake/1001'),
        newestKept = !!C.get(fake(12).id) && localStorage.getItem('sheet-at-/player-fake/1012') === fake(12).id,
        ownKept = !!C.get(window.SHEET.character.id);
      C.drop(fake(12).id); const dropped = !C.get(fake(12).id) && !localStorage.getItem('sheet-at-/player-fake/1012');
      // a full device: refuse any write that would take localStorage past its current size + 30 KB, then save a
      // 40 KB copy: the oldest copies go until it fits
      const size = () => Object.keys(localStorage).reduce((n, k) => n + k.length + (localStorage.getItem(k) || '').length, 0), cap = size() + 30000;
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { const old = this.getItem(k); if (size() - (old ? old.length : 0) + k.length + String(v).length > cap) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
      let full; try { const big = fake(99); big.data.pad = 'y'.repeat(40000); full = C.put(big, ['/player-fake/1099']) && !!C.get(big.id) && keys().filter(k => /fake/.test(k)).length < 9; } finally { Storage.prototype.setItem = set; }
      keys().filter(k => /fake/.test(k)).forEach(k => C.drop(k.slice('sheet-cache-'.length)));
      C.put(window.SHEET.character, [location.pathname]);   // this sheet's own copy back
      return { after12, oldestGone, newestKept, ownKept, dropped, full };
    });
    ok('sheet copies: 12 saved, the newest 10 kept (plus the one open in this tab, #624)', r.after12 === 10, r);
    ok('…the oldest dropped with its address, the newest kept with its', r.oldestGone && r.newestKept, r);
    ok('…and this tab\'s own open sheet keeps its copy (#624)', r.ownKept, r);
    ok('…drop() forgets one and its address', r.dropped, r);
    ok('…a full device drops older copies to make room', r.full, r); }

  // A full device: the tracker can't be stored here, so a one-time toast says so, the unsent mark stays in memory and
  // the change still reaches the server.
  { const r = await p.evaluate(async () => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); };
      try { S.hp = 5; save(); const toast = [...document.querySelectorAll('.toast')].some(t => /device is full/i.test(t.textContent)), mem = DIRTY_MEM > 0;
        S.hp = 4; save(); const once = [...document.querySelectorAll('.toast')].filter(t => /device is full/i.test(t.textContent)).length === 1;
        await new Promise(z => setTimeout(z, 2500));
        return { toast, mem, once, cleared: DIRTY_MEM === 0 }; }
      finally { Storage.prototype.setItem = set; }
    });
    const st = await (await fetch(B+'/api/collections/play/records?filter='+encodeURIComponent('character="'+cid+'"'), { headers:{ Authorization: tok } })).json();
    ok('full device: a toast says changes can\'t be kept here (once)', r.toast && r.once, r);
    ok('…the unsent mark is kept in memory until the server has it', r.mem && r.cleared, r);
    ok('…and the change reaches the server', st.items && st.items[0] && st.items[0].state.hp === 4, st.items && st.items[0] && st.items[0].state.hp); }
  { const bad = [p.errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::/.test(e))].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); }
  await b.close();
})();
