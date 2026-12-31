// The update nudge and "what changed" (src/engine/21-sync.js): a sheet whose D&D Beyond version is newer than its last
// sync gets a card asking to update; Not now hides it until D&D Beyond changes again; Update syncs with that reading
// and, after the reload, a card lists what changed. The test makes Pip's stored sheet older (an earlier sync time, a
// lower HP base and one spell fewer) through the superuser, so D&D Beyond's saved answer (fixtures) is "newer".
// Also: a subclass's always-prepared spells (web/sheet-boot.js withExtras): a failing read leaves Pip's sheet as it is,
// and the invented Life Domain Cleric Odessa (900000040) gets her domain spells, kept through a sync, also through one
// whose spells read fails (review M1).
// Two phones in the same second (#29, the tracker's version check): crossing saves, and crossing first saves, lose nothing.
// Run: node tools/test/web/e2e-sync.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch'), { pkNone, pkAll, pkTick } = require('../pick');
const B = watch.B;
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  await p.clock.install();   // page time (#374): the 30 s reload window below passes on Playwright's clock, not in real time
  const errs = []; watch(p, errs);
  const EMAIL = 'sync'+Date.now()+'@example.test';
  // The update check (engine §21 syncCheck: 2.5 s after the sheet starts, it asks D&D Beyond through SHEET.peek and
  // shows the card if there is news). watchPeek(pg) right after the sheet shows marks when that answer has been
  // handled (window.__peeked); peeked(pg) waits for it. The signal for "no card" checks, instead of a long sleep.
  const watchPeek = pg => pg.evaluate(() => { const f = window.SHEET.peek; window.__peeked = 0;
    window.SHEET.peek = async (...a) => { try { return await f(...a); } finally { setTimeout(() => { window.__peeked++; }); } }; });
  const peeked = pg => pg.waitForFunction(() => window.__peeked > 0, null, { timeout: 15000 }).catch(() => {});
  // the always-prepared spells read (GET /api/ddb/spells/…, web/sheet-boot.js withExtras): its answers, by path
  const extraReads = {}; p.on('response', r => { const m = /\/api\/ddb\/spells\/(\d+\/\d+)$/.exec(r.url()); if (m) extraReads[m[1]] = r.status(); });
  await watch.signUp(p, B, EMAIL);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  await watchPeek(p); await peeked(p); const SHEET = p.url();
  // #372: a new character is stored empty (data {}) and the sheet's first open saves the full one; window.SHEET.saved
  // settles once that save is stored (web/sheet-boot.js). Under load it could still be on its way when the test reads
  // the stored record further down (data.spells undefined: "reading 'find'"), so wait for it here.
  await watch.until(p, () => !!(window.SHEET && window.SHEET.saved)); await p.evaluate(() => window.SHEET.saved);
  ok('a freshly added sheet: no update card', await p.evaluate(() => !document.querySelector('#syncnudge')));
  // Pip's patron has no saved always-prepared answer (fixtures/ddb/always-prepared), so that read fails: the sheet
  // still opens with D&D Beyond's spells (its patron spells come in the character answer)
  ok('a failing always-prepared read: the sheet still syncs, with its own spells', extraReads['2190995/6'] === 400
    && await p.evaluate(() => DATA.spells.length > 5 && DATA.spells.some(s => s.name === 'Hunger of Hadar')), extraReads);

  // ── Always-prepared domain spells: the invented Odessa Brightscale (Cleric 3, Life Domain; 900000040) ──
  // D&D Beyond's character answer leaves the domain spells out; the saved answer for the Life Domain at level 3
  // (fixtures/ddb/always-prepared/1103-3.json) adds Aid, Bless and Lesser Restoration as always prepared.
  {
    const cx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}), r = await cx.newPage(); r.setDefaultTimeout(30000);
    const errsL = []; watch(r, errsL); const reads = {};
    r.on('response', x => { const m = /\/api\/ddb\/spells\/(\d+\/\d+)$/.exec(x.url()); if (m) reads[m[1]] = x.status(); });
    await watch.signUp(r, B, 'life'+Date.now()+'@example.test');
    await r.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000040'); await r.click('#add button'); await watch.onboard(r); await r.waitForURL(/\/[a-z0-9-]+\/\d+$/); await r.waitForSelector('#vitals');
    await watch.until(r, () => DATA.spells.some(s => s.always && s.name === 'Aid'));
    const L = await r.evaluate(() => ({ sp: DATA.spells.filter(s => s.always).map(s => [s.name, s.from]), dc: ['Aid', 'Bless', 'Lesser Restoration'].map(n => spellStats(spellBy(n)).dc),
      cleric: (SPELL.casters.find(c => c.cls === 'Cleric') || {}).dc }));
    ok('Life Domain: the three missing domain spells come in as always prepared, from the Cleric (Cure Wounds was there already)', reads['1103/3'] === 200
      && JSON.stringify(L.sp) === JSON.stringify([['Aid', 'Cleric'], ['Bless', 'Cleric'], ['Lesser Restoration', 'Cleric']]), { L, reads });
    ok('Life Domain: cast with the Cleric\'s save DC', !!L.cleric && L.dc.every(x => x === L.cleric), L);
    // this run's own Odessa, by her record id: other tests (foestest.py) and earlier runs on the same server leave more
    // records with ddb_id 900000040, so a filter on it can find someone else's (#429: a second run patched the first run's)
    const cidL = await r.evaluate(() => window.SHEET.character.id), recUrl = '/api/collections/characters/records/' + cidL;
    const srvL = (await api(recUrl, { headers: { Authorization: su } })).data;
    ok('Life Domain: saved on the server with the character', ['Aid', 'Bless', 'Lesser Restoration'].every(n => srvL.spells.some(s => s.name === n && s.always)));
    await r.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); closeTip(); showTab('spells'); }); await r.waitForSelector('[data-panel="spells"] .spell .spn .term');
    const names = await r.evaluate(() => [...document.querySelectorAll('[data-panel="spells"] .spell .spn .term')].map(x => x.textContent));
    ok('Life Domain: listed on the Spells tab', ['Aid', 'Bless', 'Lesser Restoration'].every(n => names.includes(n)), names);
    await r.screenshot({ path: watch.shot('sync-always-prepared-390-dark.png'), fullPage: true });
    const left = await r.evaluate(async () => syncRows(syncStored(), compact(await window.SHEET.read())).length);
    ok('Life Domain: a sync reads them again, so no false differences', left === 0, left);
    // review M1: the spells read fails at the next sync (here: the network refuses it). The stored domain spells are
    // kept, so the Sync window doesn't offer to remove them, and bringing in the rest keeps them.
    const recL = await api(recUrl, { headers: { Authorization: su } }), dL = recL.data;
    dL.hp.base -= 5; await api('/api/collections/characters/records/' + recL.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: dL }) });
    await r.route(/\/api\/ddb\/spells\//, rt => rt.abort());
    await r.reload(); await r.waitForSelector('#vitals'); await r.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    await r.evaluate(() => { syncWindow(); }); await r.waitForSelector('.syncwin'); await r.click('.mbtns [data-m="1"]'); await r.waitForSelector('.pkbox');
    const rowsL = await r.evaluate(() => [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk));
    ok('Life Domain, spells read failing: the Sync window offers the HP change only, no spell change', rowsL.join() === 'level', rowsL);
    await r.click('.pkbox [data-m="1"]');
    await r.waitForSelector('.modal h3', { timeout: 3000 }).then(() => r.click('.modal [data-m="1"]')).catch(() => {});   // "Replace 1 value?" (the tracker's HP)
    await r.waitForNavigation({ timeout: 15000 }).catch(() => {}); await r.waitForSelector('#vitals');
    const keptL = (await api('/api/collections/characters/records/' + recL.id, { headers: { Authorization: su } })).data;
    ok('…and after the sync the domain spells are still there, always prepared', keptL.hp.base === dL.hp.base + 5
      && ['Aid', 'Bless', 'Lesser Restoration'].every(n => keptL.spells.some(s => s.name === n && s.always && s.from === 'Cleric')), { hp: [keptL.hp.base, dL.hp.base], always: keptL.spells.filter(s => s.always).map(s => s.name), modal: await r.evaluate(() => (document.querySelector('.modal') || {}).textContent || '') });
    await r.unroute(/\/api\/ddb\/spells\//);
    ok('Life Domain: no page errors', !errsL.length, errsL); await cx.close();
  }

  // make the stored sheet older than D&D Beyond's (fixture dateModified: 20 Oct 2026)
  const cid = await p.evaluate(() => window.SHEET.character.id);
  const rec = await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } });
  ok('Pip\'s first save is on the server (with his spells)', !!(rec.data && Array.isArray(rec.data.spells) && rec.data.spells.length), Object.keys(rec.data || {}));
  if (!(rec.data && Array.isArray(rec.data.spells) && rec.data.spells.length)) throw new Error('Pip\'s first save never reached the server');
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
  await p.reload(); await p.waitForSelector('#vitals'); await watchPeek(p); await peeked(p);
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
  ok('…and the sheet now has D&D Beyond\'s version', await p.evaluate(n => DATA.spells.some(s => s.name === n) && DATA.fullAt > '2026-10-21', gone.name));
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
  await p.evaluate(() => { S.hp -= 3; save(); }); await watch.saved(p);
  const was = await p.evaluate(() => ({ hpMax: D.hpMax, gp: S.coins.gp, spells: DATA.spells.length, hp: S.hp }));
  await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]');   // ⬇️ Sync now
  await p.waitForSelector('.pkbox');
  const rows = await p.evaluate(() => [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk));
  // (#270, H4-12: an item new on D&D Beyond comes first in Items, so the new bottle is above the changed map)
  ok('the pick window, by section (#95): level/HP and spells, then the bottle and the map on their own lines, then coins', rows.join() === ['level', 'spells', 'i:' + BOTTLE, 'i:' + MAP, 'coins'].join(), rows);
  await pkNone(p); await pkTick(p, 'i:' + BOTTLE + ''); await watch.until(p, () => document.querySelector('.pkbox [data-m="1"]').textContent.trim() === 'Bring in 1 of 5');
  ok('only the bottle ticked: "Bring in 1 of 5" on the right, and what\'s left out', await p.evaluate(() => document.querySelector('.pkbox [data-m="1"]').textContent.trim() === 'Bring in 1 of 5'
    && /^Left out: Skills, features and actions, Old Map, Usage and counters/.test(document.querySelector('.pknote').textContent)));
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
  ok('after: the card names the new item and what was left out', /Eversmoking Bottle/.test(got.card) && /Left out: Old Map, Level, classes and hit points, Spells, Coins/.test(got.card), got.card);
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
  ok('…its pick window lists only what was left out', rows2.join() === ['level', 'spells', 'i:' + MAP, 'coins'].join(), rows2);
  ok('…as it opens: Skills off (switched off and confirmed last time, remembered for this character), Usage off: "Bring in 1 of 4"', (await p.textContent('.pkbox [data-m="1"]')).trim() === 'Bring in 1 of 4');
  await pkAll(p);   // Bring in all
  ok('Bring in all with the damage played here: the window names HP, now and after (#1235)', /^Hit points/.test(await p.textContent('.pkto')));
  await p.click('.pkbox [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  const all = await p.evaluate(([m, g]) => ({ map: DATA.inventory.some(i => String(i.id) === m), bottle: DATA.inventory.some(i => i.name === 'Eversmoking Bottle'), spell: DATA.spells.some(s => s.name === g),
    gp: S.coins.gp, hp: S.hp, cur: D.hpCur, last: syncLast() === DATA.partAt, at: DATA.syncedAt }), [MAP, gone2.name]);
  ok('Bring in all: everything matches D&D Beyond (map gone, spell back, 45 gp, HP); the sync time is kept, "Last synced" is now', !all.map && all.bottle && all.spell && all.gp === 45 && all.hp === all.cur && all.last && all.at === d2.syncedAt, all);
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
  await pkNone(p); await pkTick(p, 'level'); await p.click('.pkbox [data-m="1"]');
  await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals');
  const pa = await p.evaluate(() => ({ max: D.hpMax, hp: S.hp, cur: D.hpCur, part: DATA.partAt }));
  ok('device A: the level group came in (HP max +10, HP as D&D Beyond has it)', pa.max === qb.max + 10 && pa.hp === pa.cur && !!pa.part, { pa, qb });
  await q.waitForFunction(pt => typeof DATA === 'object' && DATA.partAt === pt && !!document.querySelector('#vitals'), pa.part, { timeout: 20000 }).catch(() => {});
  await q.waitForFunction(h => typeof S === 'object' && S.hp === h, pa.hp, { timeout: 8000 }).catch(() => {});   // the stored tracker comes in after the reload
  const qa = await q.evaluate(() => ({ max: D.hpMax, hp: S.hp, part: DATA.partAt || '', hpAt: (S.at || {}).hp || 0, hpBy: (S.by || {}).hp || '', me: DEVICE, dirty: dirtyAt() }));   // (who last set HP, for a failure)
  ok('device B, open meanwhile, reloaded by itself and has the new HP max', qa.part === pa.part && qa.max === pa.max && qa.hp === pa.hp, { qa, pa });
  await watch.saved(q).catch(() => {}); await q.evaluate(() => { S.hp -= 3; save(); }); await watch.saved(q); await watch.until(p, h => S.hp === h, pa.hp - 3);
  const both = [await p.evaluate(() => S.hp), await q.evaluate(() => S.hp)];
  ok('3 damage on B: both devices show 3 less, on the new HP', both[0] === pa.hp - 3 && both[1] === pa.hp - 3, { both, hp: pa.hp });
  // ── #1235: "Bring in all" on two devices ── D&D Beyond is 10 HP ahead; here 8 damage and 12 gp from the DM
  const recNow = async () => (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
  const patch = d => api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d }) });
  const noCard = pg => pg.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const behind = async () => { const d = await recNow(); d.hp.base -= 10; d.currency.gp = 45; await patch(d); };   // (the stored copy, same sync time)
  const pickAll = async pg => { await noCard(pg); await pg.evaluate(() => { syncWindow(); }); await pg.waitForSelector('.syncwin'); await pg.click('.mbtns [data-m="1"]'); await pg.waitForSelector('.pkbox'); await pkAll(pg); await pg.click('.pkbox [data-m="1"]'); };
  const both2 = async () => [await p.evaluate(() => ({ hp: S.hp, gp: S.coins.gp, max: D.hpMax })), await q.evaluate(() => ({ hp: S.hp, gp: S.coins.gp, max: D.hpMax }))];
  await behind(); for (const pg of [p, q]) { await pg.reload(); await pg.waitForSelector('#vitals'); await pg.waitForTimeout(1500); }
  await p.evaluate(() => { S.hp -= 8; S.coins.gp += 12; save(); }); await watch.saved(p);
  const t0 = await p.evaluate(() => ({ hp: S.hp, gp: S.coins.gp })); await watch.until(q, h => S.hp === h, t0.hp);
  // the tab is closed right after the save, before its reload: the reset waits in this device's note
  await p.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => ms === 600 || ms === 1400 ? 0 : st(f, ms, ...a); });
  const url = p.url(); await pickAll(p); await p.waitForSelector('.syncfx.done', { timeout: 15000 }); const s5 = await recNow(); await p.goto('about:blank');
  await q.waitForFunction(pt => typeof DATA === 'object' && DATA.partAt === pt && !!document.querySelector('#vitals'), s5.partAt, { timeout: 25000 }).catch(() => {});
  await q.waitForTimeout(2000); await q.evaluate(() => { S.hp -= 3; save(); }); await watch.saved(q);   // the other phone plays on
  await p.goto(url); await p.waitForSelector('#vitals'); await p.waitForTimeout(3000); await watch.saved(p);
  const cur5 = await p.evaluate(() => D.hpCur); await watch.until(q, h => S.hp === h, cur5 - 3).catch(() => {});
  const c5 = await both2();
  ok('every line, the tab closed before its reload, 3 damage on the other phone meanwhile: both have D&D Beyond\'s HP less those 3, and the 12 gp', c5.every(x => x.hp === cur5 - 3 && x.gp === t0.gp && x.max === c5[0].max), { c5, cur5, t0 });
  // the other phone is offline with play of its own while everything comes in here
  await behind(); for (const pg of [p, q]) { await pg.reload(); await pg.waitForSelector('#vitals'); await pg.waitForTimeout(1500); }
  await ctx2.setOffline(true); await q.evaluate(() => { S.hp -= 1; S.coins.gp -= 2; save(); });
  await pickAll(p); await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals'); await p.waitForTimeout(2500); await watch.saved(p);
  const gp6 = await p.evaluate(() => S.coins.gp), cur6 = await p.evaluate(() => D.hpCur);
  ok('every line while the other phone is offline: D&D Beyond\'s HP here, the gold kept', gp6 === t0.gp && await p.evaluate(() => S.hp === D.hpCur), { gp6, t0 });
  await ctx2.setOffline(false); await q.reload().catch(() => {}); await q.waitForSelector('#vitals'); await q.waitForTimeout(3000); await watch.saved(q); await watch.until(p, g => S.coins.gp === g, gp6 - 2).catch(() => {});
  const c6 = await both2();
  ok('…back online: its 2 gp spent and 1 damage count once, on both', c6.every(x => x.gp === gp6 - 2 && x.hp === cur6 - 1), { c6, cur6, gp6 });
  // (5 gp behind D&D Beyond again, so Coins has a line)
  const d7 = await recNow(); d7.currency.gp -= 5; await patch(d7); await q.reload(); await q.waitForSelector('#vitals'); await q.waitForTimeout(1500);
  // a stale page (review H1): another device synced since (here the stored copy is changed under it) → the save is refused
  const d4 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
  d4.partAt = new Date(Date.now() + 1000).toISOString();
  await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d4 }) });
  await q.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); syncWindow(); }); await q.waitForSelector('.syncwin'); await q.click('.mbtns [data-m="1"]'); await q.waitForSelector('.pkbox');
  await pkNone(q); await pkTick(q, 'coins'); await q.click('.pkbox [data-m="1"]');
  await q.waitForSelector('.modal h3'); await watch.until(q, () => /Couldn.t sync/.test(document.querySelector('.modal').textContent));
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
  // a stored tracker claiming a sync of some parts the server never got (changed under the page)
  let loads = 0; p.on('load', () => { loads++; });
  await p.evaluate(() => { try { sessionStorage.removeItem('synced-reload'); } catch (_) {} });
  await p.waitForTimeout(2000);
  const play = (await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: { Authorization: su } })).items[0];
  await api('/api/collections/play/records/' + play.id, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ state: Object.assign({}, play.state, { part: FAR }) }) });
  // until the reload comes (it was a fixed 8 s; #364), at most those 8 s
  for (const end = Date.now() + 8000; loads < 1 && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
  await p.waitForSelector('#vitals');
  ok('a false newer part: the page reloads once to look', loads === 1, loads);
  await watch.saved(p); await p.evaluate(() => { S.hp -= 2; save(); }); await watch.saved(p);
  const mineHp = await p.evaluate(() => ({ hp: S.hp, part: DATA.partAt || '' }));
  const stored = (await api('/api/collections/play/records/' + play.id, { headers: { Authorization: su } })).state;
  ok('…then settles: the change reaches the server and the false part is gone there', stored.hp === mineHp.hp && stored.part === mineHp.part, { stored: [stored.hp, stored.part], mineHp });
  // 32 s of page time at once (its timers fire at their own time). A reload one of them asks for notes itself at once
  // (beforeunload, in sessionStorage, which the reloaded page keeps), though its 'load' comes later in real time.
  await p.evaluate(() => { sessionStorage.removeItem('dt-test-left'); addEventListener('beforeunload', () => sessionStorage.setItem('dt-test-left', '1')); });
  await p.clock.runFor(32000);
  const leftAt = await p.evaluate(() => sessionStorage.getItem('dt-test-left')).catch(() => 'navigating');
  ok('…and no more reloads (after 30 s more)', loads === 1 && !leftAt, { loads, leftAt });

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
    await pkNone(p); await pkTick(p, 'level'); await p.click('.pkbox [data-m="1"]');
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

  // ── Stuck on the old copy past the reload cap (review low, 5 Nov) ──
  // As above, B's reload for A's newer part lands on its offline copy, but this tab has already reloaded 3 times for
  // that server version (copy-reload at its cap, as on a flapping connection), so B stays on the old copy and holds
  // its writes (PART_HOLD). That used to be silent. Now: a bar says so with Reload, it stays, no reload loop, and the
  // held HP reaches the server after the reload. Round 2 also can't refresh the copy (a full device, faked with
  // nocopy): coming back online reloads once by itself, lands on the old copy again, and never reloads again.
  const stuck = async (nocopy, label) => {
    const d6 = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data;
    d6.syncedAt = new Date().toISOString(); d6.ddbModified = '2026-10-04T08:00:00.000Z'; delete d6.partAt; d6.hp.base -= 15;
    await api('/api/collections/characters/records/'+cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ data: d6 }) });
    await p.goto(p.url()); await p.waitForSelector('#vitals'); await p.waitForTimeout(2000); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    const cx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}), r = await cx.newPage(); r.setDefaultTimeout(30000);
    const errs3 = []; watch(r, errs3);
    // nocopy: the device's copy of a sheet can't be written (as when localStorage is full), once the test says so
    await cx.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) {
      if (/^sheet-cache-(?!lru)/.test(k) && sessionStorage.getItem('test-nocopy')) throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, k, v); }; });
    await r.goto(B+'/#signin'); await r.fill('input[name=email]', EMAIL); await r.evaluate(() => { document.querySelector('.pwbox').open = true; }); await r.fill('input[name=password]', 'Passw0rd-x1'); await r.click('button[value=in]');
    await r.waitForSelector('#mine .ch'); await r.goto(p.url()); await r.waitForSelector('#vitals'); await r.waitForTimeout(2500);
    await r.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
    let loads = 0; r.on('load', () => { loads++; });   // (the reload for A's part can come while "offline": the realtime link may stay up)
    // (B may be reloading when the test asks something: ask again once its sheet is back)
    const rev = async (f, a) => { try { return await r.evaluate(f, a); } catch (_) { await r.waitForTimeout(1500); await r.waitForSelector('#vitals'); return r.evaluate(f, a); } };
    await cx.setOffline(true); await rev(() => { S.hp -= 3; save(); }); await r.waitForTimeout(500);
    await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]'); await p.waitForSelector('.pkbox');
    await pkNone(p); await pkTick(p, 'level'); await p.click('.pkbox [data-m="1"]');
    await p.waitForNavigation({ timeout: 15000 }).catch(() => {}); await p.waitForSelector('#vitals'); await p.waitForTimeout(2500);
    const A = await p.evaluate(() => ({ hp: S.hp, max: D.hpMax, part: DATA.partAt }));
    const sv = (await api('/api/collections/characters/records/'+cid, { headers: { Authorization: su } })).data, v = sv.syncedAt + '|' + (sv.partAt || '');
    await rev(([v, nc]) => { sessionStorage.setItem('copy-reload', v + '#3'); if (nc) sessionStorage.setItem('test-nocopy', '1'); }, [v, nocopy]);   // 3 reloads already for this version
    let left = 1; await r.route(u => /\/api\/collections\/characters\/records\?/.test(u.href), rt => { if (left > 0 && rt.request().method() === 'GET') { left--; return rt.abort(); } return rt.continue(); });
    const stored = async () => (await api('/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: { Authorization: su } })).items[0].state;
    await cx.setOffline(false); await rev(() => dispatchEvent(new Event('online')));
    await r.waitForSelector('.offline.stale', { timeout: 20000 }).catch(() => {});
    await r.waitForTimeout(1000); await rev(() => { S.hp -= 2; save(); }); await r.waitForTimeout(9000);
    const Bs = await rev(() => { const n = document.querySelector('.offline.stale'), btn = n && n.querySelector('button'), rc = n && n.getBoundingClientRect(), br = btn && btn.getBoundingClientRect();
      return { text: n && !n.hidden ? n.textContent : '', btn: btn ? btn.textContent : '', bw: br ? Math.round(br.width) : 0, bh: br ? Math.round(br.height) : 0, right: br && rc ? Math.round(rc.right - br.right) : 99,
        bottom: rc ? rc.bottom : 999, hold: PART_HOLD, fromCopy: !!window.SHEET.fromCopy, part: DATA.partAt || '', hp: S.hp, dirty: !!dirtyAt() }; });
    const st1 = await stored();
    ok(label + ': B stuck on the old copy: "out of date and isn\'t saving" with Reload on the right (44 px), near the top', /out of date and isn.t saving\. Reload to keep saving\./.test(Bs.text) && Bs.btn === 'Reload' && Bs.bw >= 44 && Bs.bh >= 44 && Bs.right < 16 && Bs.bottom < 300, Bs);
    ok(label + ': …it stays (10 s), the page reloaded only once (for A\'s part), no loop', !!Bs.text && loads === 1, { loads });
    ok(label + ': …and B\'s HP change is held: kept on the device, not on the server', !!Bs.hold && Bs.fromCopy && Bs.dirty && st1.hp === A.hp && Bs.part !== A.part, { Bs, stored: st1.hp, A });
    if (!nocopy) {
      await r.screenshot({ path: watch.shot('stale-notice-390-dark.png') });
      if (process.env.PSYNC_SHOTS) await r.screenshot({ path: require('path').join(process.env.PSYNC_SHOTS, 'stale-notice-390-dark.png') });
      await r.emulateMedia({ colorScheme: 'light' }); await r.waitForTimeout(400);
      await r.screenshot({ path: watch.shot('stale-notice-390-light.png') });
      if (process.env.PSYNC_SHOTS) await r.screenshot({ path: require('path').join(process.env.PSYNC_SHOTS, 'stale-notice-390-light.png') });
      await r.emulateMedia({ colorScheme: 'dark' });
    } else {
      // back online: one reload by itself; it lands on the old copy again (the copy couldn't be refreshed), and stays
      left = 1; await cx.setOffline(true); await r.waitForTimeout(300); await cx.setOffline(false); await rev(() => dispatchEvent(new Event('online')));
      await r.waitForTimeout(3000); await r.waitForSelector('.offline.stale', { timeout: 20000 }).catch(() => {});
      await cx.setOffline(true); await r.waitForTimeout(300); await cx.setOffline(false); await rev(() => dispatchEvent(new Event('online'))).catch(() => {});
      await r.waitForTimeout(6000);
      const Br = await rev(() => ({ stale: !!document.querySelector('.offline.stale'), hold: PART_HOLD, hp: S.hp }));
      ok(label + ': back online, B reloads once by itself, lands on the old copy again: the bar is back, and no second reload', loads === 2 && Br.stale && !!Br.hold && Br.hp === Bs.hp, { loads, Br });
    }
    // Reload (the server answers now): B on A's version, with A's HP − 3 − 2, on the server too; the bar is gone
    await r.click('.offline.stale .offre');
    await r.waitForFunction(([pt, h]) => typeof DATA === 'object' && DATA.partAt === pt && typeof S === 'object' && S.hp === h, [A.part, A.hp - 5], { timeout: 30000 }).catch(() => {});
    await r.waitForTimeout(3000);
    const Ba = await rev(() => ({ hp: S.hp, part: DATA.partAt || '', stale: !!document.querySelector('.offline.stale'), dirty: !!dirtyAt() })), st2 = await stored(), Aa = await p.evaluate(() => S.hp);
    ok(label + ': Reload: the held HP change reaches the server (A\'s HP − 3 − 2 on both), and the bar is gone', Ba.part === A.part && Ba.hp === A.hp - 5 && st2.hp === A.hp - 5 && Aa === A.hp - 5 && !Ba.stale && !Ba.dirty,
      { Ba, stored: st2.hp, Aa, A, abortsLeft: left });
    ok(label + ': B no page errors', !errs3.length, errs3); await cx.close();
  };
  await stuck(false, 'stuck B');
  await stuck(true, 'stuck B, copy can\'t be refreshed');

  // ── Two phones in the same second (#29): the server's version check (play.rev) ──
  // Both pages read the tracker on the same version and save on it. A's save gets in first; B's (held on the way here,
  // so they really cross) is refused (409), and B reads A's, merges and sends again: no change is lost, and HP adds up.
  const playRec = async c => ((await api('/api/collections/play/records?filter=' + encodeURIComponent(`character='${c}'`), { headers: { Authorization: su } })).items || [])[0];
  const PLAY_URL = /\/api\/collections\/play\/records(\/[a-z0-9]+)?(\?|$)/;
  const second = async () => { const c = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}), pg = await c.newPage(); pg.setDefaultTimeout(30000);
    const e = []; watch(pg, e);
    await pg.goto(B+'/#signin'); await pg.fill('input[name=email]', EMAIL); await pg.evaluate(() => { document.querySelector('.pwbox').open = true; }); await pg.fill('input[name=password]', 'Passw0rd-x1'); await pg.click('button[value=in]');
    await pg.waitForSelector('#mine .ch'); return { c, pg, e }; };
  // hold the first request of one kind (PATCH or POST on play) until release(); every answer's status is kept
  const holdFirst = async (pg, method) => { let release, n = 0; const held = new Promise(r => { release = r; }), answers = [];
    pg.on('response', r => { if (r.request().method() === method && PLAY_URL.test(r.url())) answers.push(r.status()); });
    await pg.route(u => PLAY_URL.test(u.href), async rt => { if (rt.request().method() === method && n++ === 0) await held; await rt.continue(); });
    return { release: () => release(), answers }; };
  await p.goto(SHEET); await p.waitForSelector('#vitals'); await p.evaluate(() => { const n = document.querySelector('#syncnudge'); if (n) n.remove(); });
  const two = await second(); await two.pg.goto(SHEET); await two.pg.waitForSelector('#vitals'); await two.pg.waitForTimeout(2500);
  await p.waitForTimeout(1500);
  const before = await playRec(cid), hp0 = before.state.hp;
  const bHold = await holdFirst(two.pg, 'PATCH');
  await two.pg.evaluate(() => { S.hp -= 2; save(); }); await two.pg.waitForTimeout(1500);   // B: read on rev N, its save waits on the way
  await p.evaluate(() => { S.hp -= 3; save(); }); await p.waitForTimeout(2000);              // A: read on rev N too, saved first
  const mid = await playRec(cid);
  ok('A saved first on the same version: stored, rev + 1', mid.rev === before.rev + 1 && mid.state.hp === hp0 - 3, { before: before.rev, mid: mid.rev, hp0, hp: mid.state.hp });
  bHold.release();
  await two.pg.waitForFunction(() => dirtyAt() === 0, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(2500);
  const end = await playRec(cid), hpA = await p.evaluate(() => S.hp), hpB = await two.pg.evaluate(() => S.hp);
  ok('B\'s save on the old version was refused (409), then sent again and stored', bHold.answers[0] === 409 && bHold.answers.includes(200), bHold.answers);
  ok('…and no change is lost: 3 + 2 damage on the server and both phones', end.state.hp === hp0 - 5 && hpA === hp0 - 5 && hpB === hp0 - 5, { hp0, server: end.state.hp, hpA, hpB });
  ok('…B has nothing left unsent', await two.pg.evaluate(() => dirtyAt() === 0));
  ok('two phones: no page errors or CSP blocks', !two.e.length, two.e); await two.c.close();

  // Refused every time (a busy table, or a stale page that can't catch up): 3 tries, then the change stays unsent, as
  // offline, and goes with the next save
  let refusals = 0; const always = async rt => { if (rt.request().method() !== 'PATCH') return rt.continue(); refusals++; await rt.fulfill({ status: 409, contentType: 'application/json', body: '{"status":409,"message":"Play_stale.","data":{}}' }); };
  const onPlay = u => PLAY_URL.test(u.href); await p.route(onPlay, always);
  const hp2 = await p.evaluate(() => { S.hp -= 1; save(); return S.hp; }); await p.waitForTimeout(4000);
  ok('refused every time: 3 tries, then the change stays on the phone, marked unsent', refusals === 3 && await p.evaluate(() => dirtyAt() > 0) && (await playRec(cid)).state.hp === hp2 + 1, { refusals, server: (await playRec(cid)).state.hp, hp2 });
  await p.unroute(onPlay, always);
  await p.evaluate(() => save()); await p.waitForFunction(() => dirtyAt() === 0, null, { timeout: 15000 }).catch(() => {});
  ok('…and the next save sends it', (await playRec(cid)).state.hp === hp2 && await p.evaluate(() => dirtyAt() === 0), (await playRec(cid)).state.hp);

  // Two first-ever saves (#29): a new character opened on two phones at once; both create its tracker, the server keeps
  // one (one per character). The other finds it and goes on as an update: A's HP change and B's temp HP both stay.
  await p.goto(B + '/'); await p.waitForSelector('#add');
  const aHold = await holdFirst(p, 'POST');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/900000001$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(1500);   // A's first save waits on the way
  const cid2 = await p.evaluate(() => window.SHEET.character.id);
  const three = await second(); await three.pg.goto(p.url()); await three.pg.waitForSelector('#vitals'); await three.pg.waitForTimeout(2500);   // B creates it
  const made = await playRec(cid2);
  await three.pg.evaluate(() => { S.temp = 7; save(); }); await three.pg.waitForTimeout(2000);
  const hp1 = await p.evaluate(() => { S.hp -= 2; save(); return S.hp; });
  aHold.release();
  await p.waitForFunction(() => dirtyAt() === 0, null, { timeout: 15000 }).catch(() => {}); await three.pg.waitForTimeout(2500);
  const fin = await playRec(cid2);
  ok('B created the tracker first; A\'s create was refused', !!made && aHold.answers[0] === 400, { made: !!made, answers: aHold.answers });
  ok('…A found it and saved as an update: A\'s HP change and B\'s temp HP are both on the server', fin && fin.state.hp === hp1 && fin.state.temp === 7 && fin.rev >= 2, fin && { hp: fin.state.hp, hp1, temp: fin.state.temp, rev: fin.rev });
  ok('…and on both phones', await three.pg.evaluate(h => S.hp === h && S.temp === 7, hp1) && await p.evaluate(() => S.temp === 7 && dirtyAt() === 0));
  ok('first saves: no page errors or CSP blocks', !three.e.length, three.e); await three.c.close();
  await p.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  // ── The try-out sheet (review M1): Sync says it's a sample character, no code error ──
  await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals');
  await p.evaluate(() => { syncWindow(); }); await p.waitForSelector('.syncwin'); await p.click('.mbtns [data-m="1"]'); await p.waitForSelector('.modal h3');
  await watch.until(p, () => /This is a sample character/.test(document.querySelector('.modal').textContent));
  const tryMsg = await p.evaluate(() => document.querySelector('.modal').textContent);
  ok('try-out sheet: Sync says "This is a sample character…"', /This is a sample character/.test(tryMsg) && !/is not a function/.test(tryMsg), tryMsg);
  ok('no page errors or CSP blocks', !errs.length, errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
