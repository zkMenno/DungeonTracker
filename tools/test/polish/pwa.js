// Task 2 of #119: the installable-app and offline matrix, in Chromium and WebKit (Safari's engine), on a phone
// profile: the "Add to home screen" row and what it opens (Chromium: the browser's own install box; an iPhone: the
// Share → Add to Home Screen steps), a sheet and the home list opening with no connection, a change made offline
// reaching the server once the connection is back, and a new app version (a changed service worker) taking over on
// the next visit while the sheet still opens offline afterwards. Why: e2e-offline.js, e2e-sw.js and e2e-install.js
// cover these in Chromium only; iPhones run WebKit. Firefox is left out: under Playwright's Firefox a page the service
// worker controls stops answering after some reloads (see xbrowser.js).
// WebKit can't go "offline" under Playwright with the service worker in play: setOffline and a block-everything route
// stop pages before the worker sees them, and the worker's own requests bypass Playwright's routes. So in WebKit the
// connection really goes: the local server is stopped (its data kept) and started again (tools/devserver.sh
// fixtures). The device still believes it is online then (a dead zone with full bars, a restarting server), the
// harder of the two cases. Aeroplane mode on a real iPhone stays a hand check.
// A new version is a real one: dist/web/sw.js (and its .br copy) gets another VERSION for the test and is put back
// afterwards, as a deploy would change it.
// Run: node tools/test/polish/pwa.js [chromium|webkit …] (default both), against a local server (bash
// tools/devserver.sh reset fixtures). PASS/FAIL per check.
const L = require('./lib'), { B, ok, step } = L;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const api = async (path, opt = {}) => (await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } })).json();

// newVersion(true) gives the served service worker another VERSION (a deploy); newVersion(false) puts it back.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const SW = path.join(__dirname, '../../../dist/web/sw.js');
let swKept = null;
const newVersion = on => {
  if (on) { swKept = [fs.readFileSync(SW), fs.existsSync(SW + '.br') ? fs.readFileSync(SW + '.br') : null];
    const next = swKept[0].toString().replace(/const VERSION = '([^']*)'/, "const VERSION = '$1-next'");
    fs.writeFileSync(SW, next); if (swKept[1]) fs.writeFileSync(SW + '.br', zlib.brotliCompressSync(Buffer.from(next))); }
  else if (swKept) { fs.writeFileSync(SW, swKept[0]); if (swKept[1]) fs.writeFileSync(SW + '.br', swKept[1]); swKept = null; }
};
process.on('exit', () => newVersion(false));
// server(false) stops the local PocketBase (tools/devserver.sh keeps its pid in $PB_PID); server(true) starts it again
// with the data kept and waits until it answers.
const { execFileSync } = require('child_process');
const server = async on => {
  if (!on) { try { process.kill(+fs.readFileSync(process.env.PB_PID || '/tmp/pb.pid', 'utf8').trim()); } catch (_) {} await new Promise(r => setTimeout(r, 1500)); return; }
  execFileSync('bash', [path.join(__dirname, '../../devserver.sh'), 'fixtures'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { if ((await fetch(B + '/api/health')).ok) return; } catch (_) {} await new Promise(r => setTimeout(r, 500)); }
  throw new Error('the local server did not come back');
};

const run = async name => {
  const b = await L.launch(name), T = name;
  const ctx = await b.newContext({ ...L.phone(name), reducedMotion: 'reduce', locale: 'en-US', ...(name === 'webkit' ? { userAgent: IPHONE } : {}) });
  await L.avatars(ctx);
  const p = await step(T, 'sign up and open a sheet', () => L.player(ctx, 'pwa' + name));
  if (!p) { await b.close(); return; }

  // install
  await step(T, 'sheet ☰ → "Add to home screen" is offered', async () => {
    await p.evaluate(() => toggleMenu()); await p.waitForSelector('#menubox [data-act=install]'); return true;
  });
  if (name === 'chromium') {
    await step(T, '…with the browser\'s install box available, the row opens it', async () => {
      await p.evaluate(() => { window.__prompted = 0; window.installEvt = { prompt: async () => { window.__prompted++; return { outcome: 'dismissed' }; } }; });
      await p.click('#menubox [data-act=install]'); await p.waitForTimeout(400);
      return await p.evaluate(() => window.__prompted === 1 && !document.querySelector('#inpop'));
    });
  } else {
    await step(T, '…on an iPhone it opens the Share → Add to Home Screen steps, and Got it closes them', async () => {
      await p.click('#menubox [data-act=install]'); await p.waitForSelector('#inpop');
      const t = await p.textContent('#inpop'); await p.click('#inpop .inok'); await p.waitForTimeout(300);
      return /Share/.test(t) && /Add to Home Screen/.test(t) && await p.evaluate(() => !document.querySelector('#inpop'));
    });
  }
  await p.evaluate(() => { if (typeof menuOpen !== 'undefined' && menuOpen) toggleMenu(); });

  // offline copy: seen twice online (home list and sheet), then the connection goes
  const url = p.url(), cid = await p.evaluate(() => window.SHEET.character.id);
  await p.goto(B + '/'); await p.waitForSelector('#mine .ch a.open'); await p.goto(url); await p.waitForSelector('#vitals');
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
  ok(T, 'offline support is installed (a service worker controls the sheet)', await p.evaluate(() => !!navigator.serviceWorker.controller));
  const down = async () => name === 'webkit' ? server(false) : ctx.setOffline(true);
  const up = async () => name === 'webkit' ? server(true) : ctx.setOffline(false);
  const OFF = name === 'webkit' ? 'server gone' : 'offline';
  await down();
  await step(T, OFF + ': the sheet opens and says so', async () => {
    await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 });
    const st = await p.evaluate(() => { const o = document.querySelector('.offline'); return { D: typeof D === 'object', bar: !!o && !o.hidden, copy: !!(window.SHEET && window.SHEET.fromCopy), weak: !!document.querySelector('.offline.weak, [data-weak], .weak') , txt: o ? o.textContent.trim().slice(0, 80) : '' }; });
    if (!(st.D && (st.bar || st.copy))) ok(T, '(state)', false, st);
    return st.D && (st.bar || st.copy);
  });
  const hpOff = await p.evaluate(() => Math.max(1, D.hpMax - 6));
  await step(T, OFF + ': an HP change is kept on the device across a reload', async () => {
    await p.evaluate(h => { S.hp = h; save(); paintVitals(); }, hpOff); await p.waitForTimeout(1500);
    await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }); await p.waitForTimeout(800);
    return await p.evaluate(h => S.hp === h, hpOff);
  });
  await step(T, OFF + ': the home list opens', async () => {
    await p.goto(B + '/'); await p.waitForSelector('#mine .ch', { timeout: 15000 }); return true;
  });
  await step(T, 'back online: the offline change reaches the server', async () => {
    await p.goto(url).catch(() => {}); await p.waitForSelector('#vitals', { timeout: 15000 });
    await up(); await p.evaluate(() => dispatchEvent(new Event('online')));
    let got = null;
    for (let i = 0; i < 20 && got !== hpOff; i++) {
      await p.waitForTimeout(1000);
      const tok = await p.evaluate(() => window.SHEET.pb.authStore.token);
      const r = await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: { Authorization: tok } });
      got = r.items && r.items[0] && r.items[0].state.hp;
    }
    return got === hpOff;
  });

  // a new version: the next visits online install it, and the sheet still opens with it while the connection is gone
  await step(T, 'a new app version takes over within three visits', async () => {
    const before = await p.evaluate(async () => (await caches.keys()).filter(k => /^sheets-/.test(k)));
    newVersion(true);
    try {
      let after = [];
      for (let i = 0; i < 3 && !after.some(k => /-next$/.test(k)); i++) {
        await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(2500);
        after = await p.evaluate(async () => (await caches.keys()).filter(k => /^sheets-/.test(k)));
      }
      // (the old build's cache goes when the new worker activates, a moment after it installs. A plain loop, not
      // waitForFunction: in Chromium its in-page polling kept the new worker in "activating" for good)
      for (let j = 0; j < 15; j++) { await p.waitForTimeout(1000); const ks = await p.evaluate(async () => caches.keys()); if (!ks.some(k => before.includes(k))) break; }
      after = await p.evaluate(async () => (await caches.keys()).filter(k => /^sheets-/.test(k)));
      const ver = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? { active: r.active && r.active.state, waiting: r.waiting && r.waiting.state, installing: r.installing && r.installing.state } : null; });
      if (!after.some(k => /-next$/.test(k)) || after.some(k => before.includes(k))) ok(T, '(the caches)', false, { before, after, ver });
      return after.some(k => /-next$/.test(k)) && !after.some(k => before.includes(k));
    } finally { newVersion(false); }
  });
  await step(T, '…and with it the sheet still opens ' + (name === 'webkit' ? 'with the server gone' : 'offline'), async () => {
    await down(); await p.reload(); await p.waitForSelector('#vitals', { timeout: 15000 }); await up(); return true;
  });
  const errs = p.errs.filter(e => !/ResizeObserver loop/.test(e) && !/Failed to fetch|NetworkError|Load failed|network connection was lost|ClientResponseError/i.test(e));
  ok(T, 'no page errors or CSP blocks (network errors while offline aside)', !errs.length, errs);
  await b.close();
};

(async () => {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit'];
  for (const n of which) { console.log('── ' + n); await run(n).catch(e => ok(n, 'run finished', false, String(e.message).split('\n')[0])); }
})();
