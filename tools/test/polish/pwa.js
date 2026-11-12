// #119 task 2: installed-app and offline behaviour in each browser engine, with a real outage. The older offline tests
// cut the network with Playwright's setOffline(), which in Firefox switches the whole browser to "Work offline" (pages
// then never reach the service worker: a Firefox error page instead), so they can't say how Firefox behaves when the
// signal drops. Here the local server itself stops, as when a venue's wifi or the site goes away mid-session, which
// looks the same to all three engines. Checks, in order:
//   installable: the manifest (name, start page, standalone, icons) and a service worker in control after one visit;
//   install prompt: ☰ → Add to home screen opens the steps for this device;
//   offline open: with the server gone, the sheet reloads from the device's copy and says it can't reach the server;
//   offline save: HP changed during the outage is kept on the device, marked unsent;
//   arriving later: the server comes back and the change reaches it without a reload or a tap.
// Run: ENGINE=firefox node -r ./tools/test/polish/engine.js tools/test/polish/pwa.js [server URL]
// (tools/test/polish/browsers.sh runs it in each engine). Stops and restarts the local server through
// tools/devserver.sh (same PB_* settings), so never point it at staging or live. Prints PASS/FAIL; exits 1 on a failure.
const { chromium } = require('playwright'), watch = require('../web/watch'), { execFileSync } = require('child_process'), fs = require('fs');
const B = process.argv[2] || 'http://127.0.0.1:8090', ROOT = require('path').join(__dirname, '../../..');
const ENGINE = process.env.ENGINE || 'chromium';
const ok = (n, c, info) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || info === undefined ? '' : ' ' + JSON.stringify(info).slice(0, 400))); };
if (!/^http:\/\/127\.0\.0\.1:/.test(B)) { console.log('FAIL pwa.js only runs against a local server (it stops it)'); process.exit(1); }
const PID = process.env.PB_PID || '/tmp/pb.pid';
const stopServer = () => { try { process.kill(Number(fs.readFileSync(PID, 'utf8')), 'SIGTERM'); } catch (_) {} };
const startServer = () => execFileSync('bash', ['tools/devserver.sh', 'fixtures'], { cwd: ROOT, env: { ...process.env, PB_PORT: new URL(B).port }, stdio: 'ignore' });
const up = async () => { for (let i = 0; i < 40; i++) { try { if ((await fetch(B + '/api/health')).ok) return true; } catch (_) {} await new Promise(r => setTimeout(r, 250)); } return false; };
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'allow' });
  const p = await ctx.newPage(), errs = []; watch(p, errs); p.setDefaultTimeout(20000);
  // installable
  const man = await fetch(B + (await (await fetch(B + '/')).text()).match(/<link[^>]+rel="manifest"[^>]+href="([^"]+)"/)[1]).then(r => r.json()).catch(() => null);
  ok('installable: the manifest has a name, a start page, standalone and a 192 and 512 px icon', !!man && man.name && man.start_url && /standalone|fullscreen/.test(man.display)
    && ['192x192', '512x512'].every(s => (man.icons || []).some(i => (i.sizes || '').split(' ').includes(s))), man && { name: man.name, display: man.display, icons: (man.icons || []).map(i => i.sizes) });
  const email = 'pwa-' + ENGINE + Date.now() + '@example.test';
  await watch.signUp(p, B, email);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/NuPqJA'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals', { timeout: 30000 }); await watch.saved(p).catch(() => {}); await p.waitForTimeout(2500);
  // in control of this very page (clients.claim), without a reload: a reload here would make the "one visit" case below
  // a second visit
  const ctl = await watch.until(p, () => !!(navigator.serviceWorker && navigator.serviceWorker.controller), null, 15000);
  ok('installable: a service worker controls the sheet on the first visit (no reload)', ctl);
  // install prompt (the app's own row: no browser here fires beforeinstallprompt headless)
  // the browser's own install box (beforeinstallprompt, kept as window.installEvt) when it offered one, else our
  // dialog with the steps for this device (web/feedback.js openInstall)
  const native = await p.evaluate(() => !!window.installEvt);
  await p.locator('#menubtn').click(); await p.waitForSelector('[data-act=install]');
  await p.locator('[data-act=install]').click(); await p.waitForTimeout(800);
  const steps = await p.evaluate(() => { const d = document.querySelector('#inpop'); return d ? { kind: d.dataset.kind, steps: d.querySelectorAll('.insteps li').length } : null; });
  ok('install prompt: ☰ → Add to home screen opens ' + (native ? 'the browser\'s own install box' : 'the steps for this device (' + (steps && steps.kind) + ')'), native ? !window.installEvt : !!steps && steps.steps >= (steps.kind === 'desktopFirefox' ? 1 : 2), { native, steps });
  if (steps) await p.locator('#inpop .inok').click().catch(() => {});
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); if (await p.locator('#menubox:visible').count()) await p.locator('#menubox [data-act=menu]').first().click().catch(() => {});
  await p.waitForTimeout(300);
  // the outage: the server stops; the page reloads (a player's refresh) and must open from the device's copy
  // up: the sheet drawn in a NEW document (window.__before marks the old one, so a reload that never happened can't pass)
  const sheetUp = () => watch.until(p, () => !window.__before && typeof S === 'object' && !!document.querySelector('#vitals [data-act=hpmenu]'), null, 20000);
  const reload = async () => { await p.evaluate(() => { window.__before = 1; location.reload(); }).catch(() => {}); };
  const outage = async () => { stopServer(); await new Promise(r => setTimeout(r, 1500)); await reload(); return sheetUp(); };
  const what = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 140)).catch(e => e.message.slice(0, 80));
  // 1) a sheet opened only once (added, then straight to the table)
  let opened = await outage();
  ok('offline open after ONE visit: with the server gone, the sheet opens from the device\'s copy', opened, await what());
  await p.screenshot({ path: watch.shot('pwa-outage1-' + ENGINE + '.png') });
  startServer(); await up(); await reload(); await sheetUp(); await watch.saved(p).catch(() => {}); await p.waitForTimeout(2500);
  // 2) the same sheet after a second visit
  const hp0 = await p.evaluate(() => S.hp);
  opened = await outage();
  ok('offline open after two visits: the sheet opens from the device\'s copy', opened, await what());
  ok('…and says it is offline or can\'t reach the server', opened && await watch.until(p, () => { const o = document.querySelector('.offline'); return !!o && !o.hidden; }, null, 15000));
  await p.screenshot({ path: watch.shot('pwa-outage2-' + ENGINE + '.png') });
  // a change during the outage, by the HP box
  let kept = false;
  if (opened) {
    await p.locator('[data-act=hpmenu]').click(); await p.waitForSelector('.hpm [data-act=hpadj]');
    await p.locator('.hpm [data-act=hpadj]').locator('visible=true').first().click(); await p.locator('[data-act=hpclose]').locator('visible=true').first().click(); await p.waitForTimeout(1500);
    kept = await p.evaluate(h => S.hp === h - 5 && JSON.parse(localStorage.getItem(SKEY)).hp === h - 5, hp0);
  }
  ok('offline save: HP −5 during the outage is kept on the device', kept);
  ok('…marked as not yet sent', kept && await p.evaluate(() => !!dirtyAt()));
  // the server comes back: the change must arrive on its own (retry, online or focus), no reload and no tap
  startServer(); ok('(the local server is back)', await up());
  const arrived = await watch.saved(p, 60000).then(() => true, () => false);
  let onServer = null;
  // read it back from the server's API as the player (no second browser: the check shouldn't depend on an engine)
  if (arrived) try {
    const j = (u, o) => fetch(B + u, o).then(r => r.json());
    const auth = await j('/api/collections/users/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password: watch.PW }) });
    const H = { headers: { Authorization: auth.token } };
    const chId = (await j('/api/collections/characters/records?perPage=1&filter=' + encodeURIComponent('owner = "' + auth.record.id + '"'), H)).items[0].id;
    const play = (await j('/api/collections/play/records?perPage=1&c=' + chId + '&filter=' + encodeURIComponent('character = "' + chId + '"'), H)).items[0];
    const st = typeof play.state === 'string' ? JSON.parse(play.state) : play.state; onServer = st && st.hp;
  } catch (e) { onServer = 'read failed: ' + e.message; }
  ok('arriving later: once the server is back the change reaches it by itself (within 60 s)', arrived && onServer === hp0 - 5, { arrived, onServer, want: hp0 - 5 });
  const bad = errs.filter(e => !/Failed to fetch|NetworkError|ClientResponseError|net::|Load failed|NS_ERROR|network/i.test(e));
  ok('no page errors' + (bad.length ? ': ' + JSON.stringify(bad).slice(0, 300) : ''), !bad.length);
  await b.close();
})().catch(e => { console.log('FAIL stopped: ' + e.message.split('\n')[0]); startServer(); process.exit(1); });
