// The update nudge and "what changed" (src/engine/21-sync.js): a sheet whose D&D Beyond version is newer than its last
// sync gets a card asking to update; Not now hides it until D&D Beyond changes again; Update syncs with that reading
// and, after the reload, a card lists what changed. The test makes Pip's stored sheet older (an earlier sync time, a
// lower HP base and one spell fewer) through the superuser, so D&D Beyond's saved answer (fixtures) is "newer".
// Run: node tools/test/web/e2e-sync.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const su = (await api('/api/collections/_superusers/auth-with-password', {method:'POST', body: JSON.stringify({identity:'admin@example.test', password:'TestPass-12345'})})).token;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  const errs = []; watch(p, errs);
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', 'sync'+Date.now()+'@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
  await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  await p.waitForTimeout(3500);
  ok('a freshly added sheet: no update card', await p.evaluate(() => !document.querySelector('#syncnudge')));

  // make the stored sheet older than D&D Beyond's (fixture dateModified: 20 Oct 2026)
  const cid = await p.evaluate(() => window.SHEET.character.id);
  const rec = await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } });
  const data = rec.data, gone = data.spells.find(s => s.level > 0) || data.spells[0];
  data.syncedAt = '2026-10-01T09:00:00.000Z'; data.ddbModified = '2026-10-01T08:00:00.000Z'; data.hp.base = data.hp.base - 5; data.spells = data.spells.filter(s => s !== gone);
  await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data }) });
  const fresh = () => p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^dt-sync-(checked|snoozed)-/.test(k)) localStorage.removeItem(k); });
  await fresh(); await p.reload(); await p.waitForSelector('#vitals');
  await p.waitForSelector('#syncnudge', { timeout: 10000 }).catch(() => {});
  const card = await p.evaluate(() => (document.querySelector('#syncnudge') || {}).textContent || '');
  ok('D&D Beyond is newer: "Pip changed on D&D Beyond… Update this sheet?"', /changed on D&D Beyond/.test(card) && /Update this sheet/.test(card), card);
  await p.screenshot({ path: watch.shot('sync-nudge-390.png') });

  // Not now: hidden until D&D Beyond changes again (even after the hourly check comes round)
  await p.click('#syncnudge [data-sn=later]');
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^dt-sync-checked-/.test(k)) localStorage.removeItem(k); });
  await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(4000);
  ok('Not now: the same D&D Beyond version doesn\'t ask again', await p.evaluate(() => !document.querySelector('#syncnudge')));
  ok('…and a check isn\'t repeated within the hour', await p.evaluate(() => Object.keys(localStorage).some(k => /^dt-sync-checked-/.test(k))));

  // Update: synced with that reading, then the "what changed" card
  await fresh(); await p.reload(); await p.waitForSelector('#vitals'); await p.waitForSelector('#syncnudge [data-sn=go]', { timeout: 10000 });
  await p.click('#syncnudge [data-sn=go]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  await p.waitForSelector('#syncnudge', { timeout: 6000 }).catch(() => {});
  const what = await p.evaluate(() => [...document.querySelectorAll('#syncnudge li')].map(l => l.textContent));
  ok('after the update: a card lists what changed (HP max up by 5, the spell back)', what.some(l => /^HP max \d+ → \d+$/.test(l)) && what.some(l => /^New spells: /.test(l) && l.indexOf(gone.name) > 0), { what, gone: gone.name });
  await p.screenshot({ path: watch.shot('sync-changed-390.png') });
  ok('…and the sheet now has D&D Beyond\'s version', await p.evaluate(n => DATA.spells.some(s => s.name === n) && DATA.syncedAt > '2026-10-21', gone.name));
  await p.click('#syncnudge [data-sn=ok]');
  ok('OK closes it; it doesn\'t come back on the next load', await (async () => { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(3500); return p.evaluate(() => !document.querySelector('#syncnudge')); })());
  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
