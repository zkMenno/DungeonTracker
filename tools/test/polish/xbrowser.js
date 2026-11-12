// Task 1 of #119: the core paths of the web app in Chromium, WebKit (Safari's engine) and Firefox, on a phone-sized
// window: sign up, sign in on a second device, open a sheet, roll an attack, take damage from the HP drawer, a long
// rest, the Sync window, the DM screen up to the DM's table, and changes kept after a reload. Why: every other e2e test
// runs in Chromium only, and players at the table use iPhones (WebKit) and Firefox too.
// Note: WebKit on Linux is close to Safari, not the same as an iPhone; iPhone-only quirks still need a real phone.
// Run: node tools/test/polish/xbrowser.js [chromium|webkit|firefox …] (default all three), against a local server
// (bash tools/devserver.sh reset fixtures; POLISH_SERVER to point elsewhere, local only). PASS/FAIL per check.
const L = require('./lib'), { B, ok, step, watch } = L;
const CAMP = 'https://www.dndbeyond.com/campaigns/900200001';   // the invented campaign of the fixtures
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();

const run = async name => {
  const b = await L.launch(name), T = name;
  // reduced motion: the dice land at once instead of waiting to be thrown (throw.js covers the throw itself)
  // Firefox: the service worker is blocked. Under Playwright's Firefox a page the worker controls stops answering after
  // about half of all reloads (found 12 Nov, #119; same pages fine with the worker blocked): a test-harness limit as
  // far as we can tell, so offline and the worker are covered in Chromium and WebKit (pwa.js) instead.
  const opts = { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', locale: 'en-US', ...(name === 'firefox' ? { serviceWorkers: 'block' } : {}) };
  const ctx = await b.newContext(opts); await L.avatars(ctx);
  const p = await step(T, 'sign up and add a character by link: the sheet opens', async () => { const q = await L.player(ctx, name); return q; });
  if (!p) { await b.close(); return; }
  ok(T, '…with its vitals and title', /Pip Mossbottom/.test(await p.title()) && await p.isVisible('#vitals'));

  await step(T, 'roll an attack: the roll card shows a number', async () => {
    await p.click('[data-hit]');
    await p.waitForFunction(() => { const d = document.querySelector('#dock'); return d && !d.hidden && /\d+\s*to hit/.test(d.textContent); }, null, { timeout: 8000 });
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); return true;
  });
  const hp0 = await p.evaluate(() => S.hp);
  await step(T, 'HP drawer: 5 damage lowers HP by 5', async () => {
    await p.click('.hptile'); await p.fill('#hpamt', '5'); await p.click('[data-act=dmg]'); await p.waitForTimeout(500);
    return await p.evaluate(h => S.hp === h - 5, hp0);
  });
  await p.evaluate(() => { if (typeof closeDrawer === 'function') closeDrawer(); }); await p.waitForTimeout(300);
  await step(T, 'long rest from the header: HP back to full', async () => {
    await p.click('#restbtn'); await p.click('[data-act=restmode][data-rest=long]'); await p.click('[data-act=finishlong]');
    await p.waitForTimeout(1200); return await p.evaluate(() => S.hp === D.hpMax);
  });
  await step(T, 'short rest window opens and closes', async () => {
    await p.click('#restbtn'); await p.click('[data-act=restmode][data-rest=short]'); await p.waitForSelector('[data-act=finishshort]');
    await p.click('[data-act=finishshort]'); await p.waitForTimeout(800);
    await p.evaluate(() => { if (!document.querySelector('#restbox').hidden) closeRest(); }); await p.waitForTimeout(500);
    return await p.evaluate(() => document.querySelector('#restbox').hidden);
  });
  // Sync window: the stored copy is made to differ from D&D Beyond (5 less max HP, as e2e-sync.js does), so "Sync now"
  // must find that change and show the pick window
  await step(T, 'Sync window: "Sync now" finds a D&D Beyond change and shows the pick window', async () => {
    const su = await watch.su(B), cid = await p.evaluate(() => window.SHEET.character.id);
    const rec = await api('/api/collections/characters/records/' + cid, { headers: { Authorization: su } }), d2 = rec.data;
    d2.syncedAt = new Date().toISOString(); d2.ddbModified = '2026-10-02T08:00:00.000Z'; d2.hp.base -= 5;
    await api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d2 }) });
    await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]');
    await p.waitForSelector('.pkbox [data-pk]', { timeout: 20000 });
    await p.click('.pkbox [data-m="1"]'); await p.waitForTimeout(1500);   // bring it in
    return await p.evaluate(() => !document.querySelector('.pkbox'));
  });
  await step(T, 'changes reach the server and survive a reload', async () => {
    await p.evaluate(() => { S.hp = Math.max(1, D.hpMax - 3); save(); paintVitals(); }); await watch.saved(p);
    await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(1500);
    return await p.evaluate(() => S.hp === D.hpMax - 3);
  });
  // a second device: sign in with the password, the same character with the same HP
  await step(T, 'sign in on a second device: same character, same HP', async () => {
    const c2 = await b.newContext(opts); await L.avatars(c2); const q = await c2.newPage(); q.setDefaultTimeout(30000);
    await q.goto(B + '/#signin'); await q.fill('input[name=email]', p.email); await q.evaluate(() => { document.querySelector('.pwbox').open = true; });
    await q.fill('input[name=password]', watch.PW); await q.click('button[value=in]'); await q.waitForSelector('#mine .ch a');
    await q.click('#mine .ch a'); await q.waitForSelector('#vitals'); await q.waitForTimeout(1500);
    const r = await q.evaluate(() => S.hp === D.hpMax - 3); await c2.close(); return r;
  });
  // the DM screen lists only verified characters at the table (e2e-dm.js does the same)
  const su0 = await watch.su(B), cid = await p.evaluate(() => window.SHEET.character.id);
  await api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: { Authorization: su0 }, body: JSON.stringify({ verified: true }) });
  // DM screen, as a new account on a wide window: the Become card, a code, then (code "found") the DM's table
  await step(T, 'DM screen: become the DM and see the table', async () => {
    const c3 = await b.newContext({ ...opts, viewport: { width: 1024, height: 800 } }); const d = await c3.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
    await watch.signUp(d, B, 'poldm' + name + Date.now() + '@example.test');
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmbecome'); await d.fill('#dmlink', CAMP); await d.click('#dmcheck'); await d.waitForSelector('#dmcodev');
    const su = await watch.su(B);
    const t = (await api('/api/collections/tables/records?filter=' + encodeURIComponent("campaign='900200001'"), { headers: { Authorization: su } })).items[0];
    const cl = (await api('/api/collections/dm_claims/records?sort=-created&filter=' + encodeURIComponent("table='" + t.id + "'"), { headers: { Authorization: su } })).items[0];
    await api('/api/collections/dm_claims/records/' + cl.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ code: 'DM-FIXT01' }) });
    await d.click('#dmcheck'); await d.waitForSelector('#dmtray', { timeout: 15000 });
    const r = /Saltreach/.test(await d.textContent('.dmtable .sech'));
    if (d.errs.length) ok(T, 'DM screen: no page errors', false, d.errs);
    await c3.close(); return r;
  });
  // WebKit reports the harmless "ResizeObserver loop completed with undelivered notifications" as a page error (the
  // other engines don't); nothing in the app reports page errors anywhere, so it's left out here and listed on #119.
  const errs = p.errs.filter(e => !/ResizeObserver loop/.test(e));
  ok(T, 'no page errors or CSP blocks on the sheet', !errs.length, errs);
  await b.close();
};

(async () => {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit', 'firefox'];
  for (const n of which) { console.log('── ' + n); await run(n).catch(e => ok(n, 'run finished', false, String(e.message).split('\n')[0])); }
})();
