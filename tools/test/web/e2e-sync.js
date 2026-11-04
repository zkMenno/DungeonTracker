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
  const EMAIL = 'sync'+Date.now()+'@example.test';
  await p.goto(B+'/#signin'); await p.fill('input[name=email]', EMAIL); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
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
  ok('D&D Beyond is newer: "Pip changed on D&D Beyond… Sync this sheet?"', /changed on D&D Beyond/.test(card) && /Sync this sheet/.test(card), card);
  await p.screenshot({ path: watch.shot('sync-nudge-390.png') });

  // Not now: hidden until D&D Beyond changes again (even after the hourly check comes round)
  await p.click('#syncnudge [data-sn=later]');
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^dt-sync-checked-/.test(k)) localStorage.removeItem(k); });
  await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(4000);
  ok('Not now: the same D&D Beyond version doesn\'t ask again', await p.evaluate(() => !document.querySelector('#syncnudge')));
  ok('…and a check isn\'t repeated within the hour', await p.evaluate(() => Object.keys(localStorage).some(k => /^dt-sync-checked-/.test(k))));

  // Update: the pick window (everything ticked), Bring in all: synced with that reading, then the "what changed" card
  await fresh(); await p.reload(); await p.waitForSelector('#vitals'); await p.waitForSelector('#syncnudge [data-sn=go]', { timeout: 10000 });
  await p.click('#syncnudge [data-sn=go]');
  await p.waitForSelector('.pkbox');
  ok('the update card\'s Sync opens the pick window: HP (level group) and spells, all ticked, "Bring in all"', await p.evaluate(() =>
    [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk + (x.checked ? '+' : '')).join() === 'level+,spells+' && document.querySelector('.pkbox [data-m="1"]').textContent.trim() === 'Bring in all'));
  await p.click('.pkbox [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  await p.waitForSelector('#syncnudge', { timeout: 6000 }).catch(() => {});
  const what = await p.evaluate(() => [...document.querySelectorAll('#syncnudge li')].map(l => l.textContent));
  ok('after the update: a card lists what changed (HP max up by 5, the spell back)', what.some(l => /^HP max \d+ → \d+$/.test(l)) && what.some(l => /^New spells: /.test(l) && l.indexOf(gone.name) > 0), { what, gone: gone.name });
  await p.screenshot({ path: watch.shot('sync-changed-390.png') });
  ok('…and the sheet now has D&D Beyond\'s version', await p.evaluate(n => DATA.spells.some(s => s.name === n) && DATA.syncedAt > '2026-10-21', gone.name));
  await p.click('#syncnudge [data-sn=ok]');
  ok('OK closes it; it doesn\'t come back on the next load', await (async () => { await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(3500); return p.evaluate(() => !document.querySelector('#syncnudge')); })());

  // ── Bring in only some of it (Menno, 3 Nov: "only import this item") ──
  // The stored sheet without D&D Beyond's Eversmoking Bottle (so it's new there), 5 HP fewer, a spell fewer, 10 gp
  // fewer, and an invented "Old Map" D&D Beyond doesn't list (removed there).
  const BOTTLE = '1011560843', MAP = '1099999901';
  const rec2 = await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } }), d2 = rec2.data, gone2 = d2.spells.find(s => s.level > 0) || d2.spells[0];
  // (a sync time later than the stored tracker's, as after a real sync, so no page takes this for an older version)
  d2.syncedAt = new Date().toISOString(); d2.ddbModified = '2026-10-02T08:00:00.000Z'; d2.hp.base -= 5; d2.spells = d2.spells.filter(s => s.name !== gone2.name); d2.currency.gp -= 10;
  d2.inventory = d2.inventory.filter(i => String(i.id) !== BOTTLE).concat([Object.assign({}, d2.inventory.find(i => i.name === 'Book'), { id: +MAP, defId: 1099999902, name: 'Old Map', qty: 1 })]);
  await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d2 }) });
  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  // a play change first: 3 damage at the table (Menno, 4 Nov: taking one D&D Beyond change must not cost it)
  await p.evaluate(() => { S.hp -= 3; save(); }); await p.waitForTimeout(1500);
  const was = await p.evaluate(() => ({ hpMax: D.hpMax, gp: S.coins.gp, spells: DATA.spells.length, hp: S.hp }));
  await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]');   // ⬇️ Sync now
  await p.waitForSelector('.pkbox');
  const rows = await p.evaluate(() => [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk));
  ok('the pick window: the bottle and the map on their own lines, then level/HP, spells, coins', rows.join() === ['i:' + MAP, 'i:' + BOTTLE, 'level', 'spells', 'coins'].join(), rows);
  await p.click('.pkbox [data-pa="0"]'); await p.click('.pkbox [data-pk="i:' + BOTTLE + '"]'); await p.waitForTimeout(400);
  ok('only the bottle ticked: "Bring in 1 of 5" on the right, and what\'s left out', await p.evaluate(() => document.querySelector('.pkbox [data-m="1"]').textContent.trim() === 'Bring in 1 of 5'
    && /^Left out: Old Map, Level, classes and hit points, Spells and spell slots, Coins/.test(document.querySelector('.pknote').textContent)));
  await p.screenshot({ path: watch.shot('sync-pick-web-390-dark.png') });
  if (process.env.PSYNC_SHOTS) await p.screenshot({ path: require('path').join(process.env.PSYNC_SHOTS, 'sync-pick-web-390-dark.png') });
  await p.emulateMedia({ colorScheme: 'light' }); await p.waitForTimeout(400);
  await p.screenshot({ path: watch.shot('sync-pick-web-390-light.png') });
  if (process.env.PSYNC_SHOTS) await p.screenshot({ path: require('path').join(process.env.PSYNC_SHOTS, 'sync-pick-web-390-light.png') });
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.click('.pkbox [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  await p.waitForSelector('#syncnudge', { timeout: 6000 }).catch(() => {});
  const got = await p.evaluate(m => ({ bottle: DATA.inventory.some(i => i.name === 'Eversmoking Bottle'), map: DATA.inventory.some(i => String(i.id) === m), hpMax: D.hpMax, gp: S.coins.gp, cur: DATA.currency.gp, hp: S.hp,
    spells: DATA.spells.length, at: DATA.syncedAt, part: !!DATA.partAt, card: (document.querySelector('#syncnudge') || {}).textContent || '' }), MAP);
  ok('after: the bottle is in, nothing else changed (HP max, spells, coins), the removed-there map is still here', got.bottle && got.map && got.hpMax === was.hpMax && got.gp === was.gp && got.cur === d2.currency.gp && got.spells === was.spells, { got, was });
  ok('after: same sync time (the tracker carried on), marked as a sync of some parts', got.at === d2.syncedAt && got.part, got);
  ok('after: the 3 damage played here stayed (no "will be lost" question on the way)', got.hp === was.hp, { got, was });
  ok('after: the card names the new item and what was left out', /Eversmoking Bottle/.test(got.card) && /Left out: Old Map, Level, classes and hit points, Spells and spell slots, Coins/.test(got.card), got.card);
  await p.screenshot({ path: watch.shot('sync-part-changed-390.png') });
  const srv = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
  ok('the server holds it: the bottle, the map, 5 HP fewer, the spell still missing', srv.inventory.some(i => String(i.id) === BOTTLE) && srv.inventory.some(i => String(i.id) === MAP) && srv.hp.base === d2.hp.base && !srv.spells.some(s => s.name === gone2.name) && !!srv.partAt);
  await p.click('#syncnudge [data-sn=ok]').catch(() => {});
  // the left-out differences are still there: the update card asks again, and its Sync shows just those
  await fresh(); await p.reload(); await p.waitForSelector('#vitals');
  await p.waitForSelector('#syncnudge [data-sn=go]', { timeout: 10000 }).catch(() => {});
  ok('the update card still asks (D&D Beyond is still different there)', await p.evaluate(() => !!document.querySelector('#syncnudge [data-sn=go]')));
  await p.click('#syncnudge [data-sn=go]'); await p.waitForSelector('.pkbox');
  const rows2 = await p.evaluate(() => [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk));
  ok('…its pick window lists only what was left out', rows2.join() === ['i:' + MAP, 'level', 'spells', 'coins'].join(), rows2);
  await p.click('.pkbox [data-m="1"]');   // Bring in all
  await p.waitForSelector('.modal h3'); await p.waitForTimeout(200);
  ok('Bring in all with the damage played here: "Replace 1 value?" first, as before', /Replace 1 value/.test(await p.textContent('.modal h3')));
  await p.click('.modal [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  const all = await p.evaluate(([m, g]) => ({ map: DATA.inventory.some(i => String(i.id) === m), bottle: DATA.inventory.some(i => i.name === 'Eversmoking Bottle'), spell: DATA.spells.some(s => s.name === g),
    gp: S.coins.gp, part: 'partAt' in DATA, at: DATA.syncedAt }), [MAP, gone2.name]);
  ok('Bring in all: everything matches D&D Beyond (map gone, spell back, 45 gp, a new sync time)', !all.map && all.bottle && all.spell && all.gp === 45 && !all.part && all.at > d2.syncedAt, all);
  const left = await p.evaluate(async () => syncRows(syncStored(), compact(await window.SHEET.read())).length);
  ok('…and no differences are left', left === 0, left);

  // ── Two devices (review H1): a sync of some parts on A reloads B, and their HP adds up after ──
  // D&D Beyond is ahead in three ways: 10 HP more (level group), 5 gp more, a spell more.
  const d3 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data, gone3 = d3.spells.find(s => s.level > 0) || d3.spells[0];
  // (a sync time later than the stored tracker's, as after a real sync: both pages then start from a fresh tracker)
  d3.syncedAt = new Date().toISOString(); d3.ddbModified = '2026-10-03T08:00:00.000Z'; d3.hp.base -= 10; d3.currency.gp -= 5; d3.spells = d3.spells.filter(s => s.name !== gone3.name);
  await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d3 }) });
  await fresh(); await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const ctx2 = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}), q = await ctx2.newPage(); q.setDefaultTimeout(30000);
  const errs2 = []; watch(q, errs2);
  await q.goto(B+'/#signin'); await q.fill('input[name=email]', EMAIL); await q.evaluate(() => { document.querySelector('.pwbox').open = true; }); await q.fill('input[name=password]', 'Passw0rd-x1'); await q.click('button[value=in]');
  await q.waitForSelector('#mine .ch'); await q.goto(p.url()); await q.waitForSelector('#vitals'); await q.waitForTimeout(2500);
  await q.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const qb = await q.evaluate(() => ({ max: D.hpMax, part: DATA.partAt || '' }));
  await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]'); await p.waitForSelector('.pkbox');
  await p.click('.pkbox [data-pa="0"]'); await p.click('.pkbox [data-pk="level"]'); await p.click('.pkbox [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  const pa = await p.evaluate(() => ({ max: D.hpMax, hp: S.hp, cur: D.hpCur, part: DATA.partAt }));
  ok('device A: the level group came in (HP max +10, HP as D&D Beyond has it)', pa.max === qb.max + 10 && pa.hp === pa.cur && !!pa.part, { pa, qb });
  await q.waitForFunction(pt => typeof DATA === 'object' && DATA.partAt === pt && !!document.querySelector('#vitals'), pa.part, { timeout: 20000 }).catch(() => {});
  await q.waitForFunction(h => typeof S === 'object' && S.hp === h, pa.hp, { timeout: 8000 }).catch(() => {});   // the stored tracker comes in after the reload
  const qa = await q.evaluate(() => ({ max: D.hpMax, hp: S.hp, part: DATA.partAt || '', hpAt: (S.at || {}).hp || 0, hpBy: (S.by || {}).hp || '', me: DEVICE, dirty: dirtyAt() }));   // (who last set HP, for a failure)
  ok('device B, open meanwhile, reloaded by itself and has the new HP max', qa.part === pa.part && qa.max === pa.max && qa.hp === pa.hp, { qa, pa });
  await q.waitForTimeout(1500); await q.evaluate(() => { S.hp -= 3; save(); }); await q.waitForTimeout(3000); await p.waitForTimeout(1500);
  const both = [await p.evaluate(() => S.hp), await q.evaluate(() => S.hp)];
  ok('3 damage on B: both devices show 3 less, on the new HP', both[0] === pa.hp - 3 && both[1] === pa.hp - 3, { both, hp: pa.hp });
  // a stale page (review H1): another device synced since (here the stored copy is changed under it) → the save is refused
  const d4 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
  d4.partAt = new Date(Date.now() + 1000).toISOString();
  await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d4 }) });
  await q.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); syncWindow(); }); await q.waitForSelector('.syncwin'); await q.click('.mbtns [data-m="1"]'); await q.waitForSelector('.pkbox');
  await q.click('.pkbox [data-pa="0"]'); await q.click('.pkbox [data-pk="coins"]'); await q.click('.pkbox [data-m="1"]');
  await q.waitForSelector('.modal h3'); await q.waitForTimeout(300);
  const refused = await q.evaluate(() => document.querySelector('.modal').textContent);
  ok('a page older than the stored copy: its save is refused ("changed on another device: reload, then sync again")', /Couldn.t sync/.test(refused) && /changed on another device\. Reload it, then sync again/.test(refused), refused);
  const after4 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
  ok('…and the stored copy is untouched', after4.partAt === d4.partAt && after4.currency.gp === d4.currency.gp);
  await q.click('.modal [data-m="1"]').catch(() => {});
  ok('device B: no page errors or CSP blocks', !errs2.length, errs2); await ctx2.close();

  // ── A false "newer part" (review H1-b): never a reload loop, and tracker changes still reach the server ──
  await p.reload(); await p.waitForSelector('#vitals'); await p.waitForTimeout(2500);
  await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const FAR = '2099-01-01T00:00:00.000Z';
  // a Move code from another sheet that did a sync of some parts: its part doesn't come along
  const mcode = await p.evaluate(far => { const st = JSON.parse(JSON.stringify(S)); st.part = far; return MOVE_TAG + JSON.stringify({ ddb: DATA.id, name: DATA.name, syncedAt: DATA.syncedAt, at: Date.now(), state: st, notes: [] }); }, FAR);
  await p.evaluate(() => { moveIn(); }); await p.waitForSelector('#movepaste'); await p.fill('#movepaste', mcode); await p.click('.mbtns [data-m="1"]');
  await p.waitForSelector('.modal h3'); await p.click('.mbtns [data-m="1"]'); await p.waitForTimeout(500);
  ok('a Move code with another sheet\'s part: the tracker keeps this sheet\'s own', await p.evaluate(() => S.part === (DATA.partAt || '')));
  // a stored tracker claiming a sync of some parts the server never got (changed under the page)
  let loads = 0; p.on('load', () => { loads++; });
  await p.evaluate(() => { try { sessionStorage.removeItem('synced-reload'); } catch (_) {} });
  await p.waitForTimeout(2000);
  const play = (await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: { Authorization: su } })).items[0];
  await api('/api/collections/play/records/' + play.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ state: Object.assign({}, play.state, { part: FAR }) }) });
  await p.waitForTimeout(8000); await p.waitForSelector('#vitals');
  ok('a false newer part: the page reloads once to look', loads === 1, loads);
  await p.waitForTimeout(1500); await p.evaluate(() => { S.hp -= 2; save(); }); await p.waitForTimeout(4000);
  const mineHp = await p.evaluate(() => ({ hp: S.hp, part: DATA.partAt || '' }));
  const stored = (await api('/api/collections/play/records/' + play.id, { headers: { Authorization: su } })).state;
  ok('…then settles: the change reaches the server and the false part is gone there', stored.hp === mineHp.hp && stored.part === mineHp.part, { stored: [stored.hp, stored.part], mineHp });
  await p.waitForTimeout(32000);
  ok('…and no more reloads (after 30 s more)', loads === 1, loads);

  // ── Offline during a sync of some parts, and the reload landing on the device's offline copy (review M3) ──
  // B takes 3 damage offline while A brings in Level/HP; back online, B reloads for the newer part, but the server
  // doesn't answer that boot in time (aborted here), so B opens its offline copy with the old character. B must wait
  // (no merge, nothing sent) until it is on the new version, then the HP adds up: A's new HP − 3 on both.
  const offline = async (fails, label) => {
    const d5 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
    d5.syncedAt = new Date().toISOString(); d5.ddbModified = '2026-10-04T08:00:00.000Z'; delete d5.partAt; d5.hp.base -= 15; d5.currency.gp -= 10;
    await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d5 }) });
    await p.goto(p.url()); await p.waitForSelector('#vitals'); await p.waitForTimeout(2000); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    const cx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}), r = await cx.newPage(); r.setDefaultTimeout(30000);
    const errs3 = []; watch(r, errs3);
    await r.goto(B+'/#signin'); await r.fill('input[name=email]', EMAIL); await r.evaluate(() => { document.querySelector('.pwbox').open = true; }); await r.fill('input[name=password]', 'Passw0rd-x1'); await r.click('button[value=in]');
    await r.waitForSelector('#mine .ch'); await r.goto(p.url()); await r.waitForSelector('#vitals'); await r.waitForTimeout(2500);
    await r.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    await cx.setOffline(true); await r.evaluate(() => { S.hp -= 3; save(); }); await r.waitForTimeout(500);
    await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]'); await p.waitForSelector('.pkbox');
    await p.click('.pkbox [data-pa="0"]'); await p.click('.pkbox [data-pk="level"]'); await p.click('.pkbox [data-m="1"]');
    await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals'); await p.waitForTimeout(2500);
    const A = await p.evaluate(() => ({ hp: S.hp, max: D.hpMax, part: DATA.partAt }));
    // the next `fails` reads of the character list fail, as on a connection that drops as the page opens
    let left = fails; await r.route(u => /\/api\/collections\/characters\/records\?/.test(u.href), rt => { if (left > 0 && rt.request().method() === 'GET') { left--; return rt.abort(); } return rt.continue(); });
    await cx.setOffline(false); await r.evaluate(() => dispatchEvent(new Event('online')));
    if (fails > 1) { await r.waitForTimeout(9000); await r.evaluate(() => dispatchEvent(new Event('online'))).catch(() => {}); }   // flapping: back online once more
    await r.waitForFunction(([pt, h]) => typeof DATA === 'object' && DATA.partAt === pt && typeof S === 'object' && S.hp === h, [A.part, A.hp - 3], { timeout: 30000 }).catch(() => {});
    await r.waitForTimeout(3000);
    const Bx = await r.evaluate(() => ({ hp: S.hp, max: D.hpMax, part: DATA.partAt || '', fromCopy: !!window.SHEET.fromCopy, hold: PART_HOLD, cap: PART_CAP,
      reloads: (() => { try { return sessionStorage.getItem('copy-reload'); } catch (_) { return null; } })() })), Ax = await p.evaluate(() => S.hp);
    const pl = (await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: { Authorization: su } })).items[0].state;
    ok(label + ': B ends on the new version with A\'s HP − 3, and so does A; the stored part stays A\'s', Bx.part === A.part && Bx.max === A.max && Bx.hp === A.hp - 3 && Ax === A.hp - 3 && pl.part === A.part && pl.hp === A.hp - 3,
      { A, Bx, Ax, stored: [pl.hp, pl.part], abortsLeft: left });
    ok(label + ': B no page errors', !errs3.length, errs3); await cx.close();
  };
  await offline(1, 'offline B, its reload lands on the copy');
  await offline(2, 'offline B, a flapping connection');

  // ── The try-out sheet (review M1): Sync says it's a sample character, no code error ──
  await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
  await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]'); await p.waitForSelector('.modal h3');
  await p.waitForTimeout(300);
  const tryMsg = await p.evaluate(() => document.querySelector('.modal').textContent);
  ok('try-out sheet: Sync says "This is a sample character…"', /This is a sample character/.test(tryMsg) && !/is not a function/.test(tryMsg), tryMsg);
  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
