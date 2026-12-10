// What a phone keeps, and what Sign out asks about (#86):
//   • Remove takes the character's tracker copies off this device too (<pack>-play-<id> with -base and -dirty, -ui-,
//     -notes-cache-, -notes-<id>-moved), and pruning old offline copies does the same, except for a character with
//     changes not sent yet; since #146 also -part, -syncsec, -surge-, the sync card's dt-sync-…-<id> marks and, on
//     Remove, the character's queued and refused notes (#780: also when it has no D&D Beyond id); only the 50 most recent characters keep their look choices (dt-look-)
//   • Sign out counts unsent changes by the same rule the wipe keeps them by (window.unsentChanges, web/sw-register.js)
//   • a login change in another tab sends only pages with player data home: Help stays, a sheet goes
//   • a sheet whose pack can't be fetched (offline, never saved) says so instead of hanging on "Opening your sheet…"
// Run: node tools/test/web/e2e-device.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Invented account device@example.test, deleted at the end.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  const api = async (method, path) => { const r = await fetch(B + path, { method, headers: { Authorization: su } }); try { return await r.json(); } catch (_) { return {}; } };
  const old = ((await api('GET', '/api/collections/users/records?filter=' + encodeURIComponent("email='device@example.test'"))).items || [])[0];
  if (old) await api('DELETE', '/api/collections/users/records/' + old.id);

  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 } });
  const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  await p.goto(B + '/');
  await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'device@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-device');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');   // the account is made by the test superuser: no password sign-up since #45
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  const sheetUrl = p.url();
  // a few more engine keys this character would get in play (notes cache, the notes-moved mark, an unsent mark)
  const ddb = '900000002', engine = re => p.evaluate(r => Object.keys(localStorage).filter(k => new RegExp(r).test(k)).sort(), re);
  await p.evaluate(d => { const pk = Object.keys(localStorage).find(k => k.endsWith('-play-' + d)).slice(0, -('-play-' + d).length);
    localStorage.setItem(pk + '-play-' + d + '-base', '{}'); localStorage.setItem(pk + '-notes-cache-' + d, '[]'); localStorage.setItem(pk + '-notes-' + d + '-moved', '1');
    localStorage.setItem(pk + '-ui-' + d, '{}'); localStorage.setItem(pk + '-play-' + d + '-view-someone', '{}'); localStorage.setItem(pk + '-notes-' + d, '[]');
    ['copy-x-ui-' + d, 'copy-bob-play-' + d, 'copy-ann-notes-cache-' + d].forEach(k => localStorage.setItem(k, '{}')); }, ddb);   // copies of other players' sheets, handles with -ui/-play
  const mineRe = '^(?!copy-)[a-z0-9-]+-(play-' + ddb + '(-base|-dirty)?|ui-' + ddb + '|notes-cache-' + ddb + '|notes-' + ddb + '(-moved)?)$';
  ok('set-up: the sheet left its tracker copies on this device', (await engine(mineRe)).length >= 4, await engine(mineRe));
  // #146: the keys that stayed until sign-out: the tracker's -part and -syncsec, the -surge- table, the sync card's
  // dt-sync-…-<id> marks, and the character's queued and refused notes (note-queue-, note-failed-<record id>)
  const cid = await p.evaluate(() => window.SHEET.character.id);
  await p.evaluate(([d, c]) => { const pk = Object.keys(localStorage).find(k => k.endsWith('-play-' + d) && !k.startsWith('copy-')).slice(0, -('-play-' + d).length);
    for (const k of [pk + '-play-' + d + '-part', pk + '-play-' + d + '-syncsec', pk + '-surge-' + d, 'dt-sync-checked-' + d, 'dt-sync-snoozed-' + d]) localStorage.setItem(k, '1');
    localStorage.setItem('note-queue-' + c, JSON.stringify([{ op: 'create', data: { id: 'x' } }])); localStorage.setItem('note-failed-' + c, '[]');
    localStorage.setItem('dt-sync-checked-1' + d, '1'); localStorage.setItem('note-queue-other', '[]'); }, [ddb, cid]);   // another character's, left alone
  const moreRe = '^((?!copy-)[a-z0-9-]+-(play-' + ddb + '-(part|syncsec)|surge-' + ddb + ')|dt-sync-[a-z]+-' + ddb + '|note-(queue|failed)-' + cid + ')$';
  ok('set-up (#146): its -part, -syncsec, -surge-, dt-sync- and note-queue keys', (await engine(moreRe)).length === 7, await engine(moreRe));

  // ── A sheet whose pack can't be fetched says so (a tab where /packs/ fails outright, as offline with it never saved) ──
  // (its own context: same sign-in and storage, no service worker, so the blocked request really fails)
  { const ctx2 = await b.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block', storageState: await ctx.storageState() });
    const q = await ctx2.newPage(); await q.route('**/packs/**', r => r.abort('internetdisconnected'));
    const t0 = Date.now(); await q.goto(sheetUrl.replace(/\?.*$/, '')).catch(() => {});
    const card = await q.waitForFunction(() => /Couldn.t open the sheet/.test((document.querySelector('.boot') || {}).textContent || ''), null, { timeout: 10000 }).then(() => true, () => false);
    ok('a sheet whose pack can’t load shows “Couldn’t open the sheet” within 10 s, not “Opening your sheet…”', card, { ms: Date.now() - t0, text: await q.evaluate(() => document.body.textContent.replace(/\s+/g, ' ').slice(0, 160)) });
    await ctx2.close(); }

  // ── Remove: the character's copies go with it ──
  await p.goto(B + '/'); await p.waitForSelector('[data-rm]', { state: 'attached' });
  await p.evaluate(() => { document.querySelector('.ch .chmore').open = true; }); await p.click('[data-rm]'); await p.click('[data-rmgo]');
  await p.waitForFunction(() => !document.querySelector('[data-rm]'), null, { timeout: 15000 }).catch(() => {});
  ok('Remove takes the character’s tracker copies off this device', (await engine(mineRe)).length === 0, await engine(mineRe));
  ok('…but not a shared sheet’s keys with the same D&D Beyond id', (await engine('-play-' + ddb + '-view-someone$')).length === 1);
  ok('…nor “Play a copy” snapshots of other players’ sheets whose handle holds -ui or -play', (await engine('^copy-.*-' + ddb + '$')).length === 3, await engine('^copy-'));
  ok('#146: …and the keys that used to stay until sign-out (-part, -syncsec, -surge-, dt-sync-, its queued and refused notes)', (await engine(moreRe)).length === 0, await engine(moreRe));
  ok('#146: …but not another character\'s that only look alike', (await engine('^(dt-sync-checked-1' + ddb + '|note-queue-other)$')).length === 2, await engine('^(dt-sync-|note-queue-)'));
  // #780: a character with no D&D Beyond id (and no saved copy to read one from): Remove still takes its queued and
  // refused notes; pruning (keepUnsent) never does
  await p.evaluate(() => { for (const c of ['noddb1', 'noddb2']) { localStorage.setItem('note-queue-' + c, '[{}]'); localStorage.setItem('note-failed-' + c, '[]'); }
    window.sheetCache.drop('noddb1', ''); window.sheetCache.drop('noddb2', null, true); });
  ok('#780: Remove of a character with no D&D Beyond id takes its queued and refused notes', (await engine('^note-(queue|failed)-noddb1$')).length === 0, await engine('^note-(queue|failed)-noddb1$'));
  ok('#780: …pruning keeps them', (await engine('^note-(queue|failed)-noddb2$')).length === 2, await engine('^note-(queue|failed)-noddb2$'));

  // ── Pruning old offline copies: engine keys go, unless the character has unsent changes ──
  const pr = await p.evaluate(() => {
    const mk = (id, ddb, at, dirty) => { localStorage.setItem('sheet-cache-' + id, JSON.stringify({ id, ddb_id: ddb, owner: 'x' }));
      const l = JSON.parse(localStorage.getItem('sheet-cache-lru') || '{}'); l[id] = at; localStorage.setItem('sheet-cache-lru', JSON.stringify(l));
      localStorage.setItem('bare-play-' + ddb, '{}'); localStorage.setItem('bare-play-' + ddb + '-base', '{}'); localStorage.setItem('bare-ui-' + ddb, '{}');
      localStorage.setItem('bare-notes-' + ddb, '[]'); localStorage.setItem('bare-notes-' + ddb + '-moved', '1');
      if (dirty) localStorage.setItem('bare-play-' + ddb + '-dirty', String(Date.now())); };
    mk('recnew', 1111, 3000); mk('recold', 2222, 2000); mk('recdirty', 3333, 1000, true);
    window.sheetCache.prune(1);
    const has = d => Object.keys(localStorage).filter(k => k.startsWith('bare-') && k.includes('-' + d)).length;
    return { new: has(1111), old: has(2222), dirty: has(3333), oldNotes: ['bare-notes-2222', 'bare-notes-2222-moved'].filter(k => localStorage.getItem(k) !== null).length, copies: Object.keys(localStorage).filter(k => /^sheet-cache-rec/.test(k)) };
  });
  ok('pruning drops old offline copies and their tracker copies, but keeps old local notes with their moved mark', pr.copies.join() === 'sheet-cache-recnew' && pr.new === 5 && pr.old === 2 && pr.oldNotes === 2, pr);
  ok('…and a character with unsent changes keeps its tracker copy', pr.dirty === 6, pr);
  // #146: pruning drops the same newer keys for an old copy with nothing unsent; one with unsent changes keeps them
  const pr2 = await p.evaluate(() => {
    const mk = (id, ddb, at, dirty) => { localStorage.setItem('sheet-cache-' + id, JSON.stringify({ id, ddb_id: ddb, owner: 'x' }));
      const l = JSON.parse(localStorage.getItem('sheet-cache-lru') || '{}'); l[id] = at; localStorage.setItem('sheet-cache-lru', JSON.stringify(l));
      for (const k of ['bare-play-' + ddb, 'bare-play-' + ddb + '-part', 'bare-play-' + ddb + '-syncsec', 'bare-surge-' + ddb, 'dt-sync-checked-' + ddb]) localStorage.setItem(k, '1');
      localStorage.setItem('note-queue-' + id, JSON.stringify([{ op: 'create', data: { id: 'y' } }]));
      if (dirty) localStorage.setItem('bare-play-' + ddb + '-dirty', String(Date.now())); };
    Object.keys(localStorage).filter(k => /^sheet-cache-/.test(k)).forEach(k => localStorage.removeItem(k));
    mk('qnew', 4441, 3000); mk('qold', 4442, 2000); mk('qdirty', 4443, 1000, true);
    window.sheetCache.prune(1);
    const has = d => Object.keys(localStorage).filter(k => /^(bare-|dt-sync-)/.test(k) && k.endsWith('-' + d) || k.includes('-' + d + '-')).length;
    return { new: has(4441), old: has(4442), oldSurge: !!localStorage.getItem('bare-surge-4442'), dirty: has(4443), queues: ['qnew', 'qold', 'qdirty'].filter(i => localStorage.getItem('note-queue-' + i) !== null) };
  });
  ok('#146: pruning drops an old copy\'s -part, -syncsec and dt-sync- keys too, keeps its -surge- table (only a sync brings it back) and the newest\'s keys', pr2.old === 1 && pr2.oldSurge && pr2.new === 5, pr2);
  ok('#146: …a character with unsent changes keeps them all, and pruning never drops a queued note', pr2.dirty === 6 && pr2.queues.length === 3, pr2);
  // #624: a copy whose sheet is open in another tab is never pruned (that tab works from it); once that tab is gone,
  // it prunes as usual
  const tab2 = await p.context().newPage(); await tab2.goto(B + '/help'); await tab2.evaluate(() => window.sheetCache.hold('tabheld'));
  const mkTabs = () => p.evaluate(() => {
    const mk = (id, at) => { localStorage.setItem('sheet-cache-' + id, JSON.stringify({ id, ddb_id: 0, owner: 'x' }));
      const l = JSON.parse(localStorage.getItem('sheet-cache-lru') || '{}'); l[id] = at; localStorage.setItem('sheet-cache-lru', JSON.stringify(l)); };
    Object.keys(localStorage).filter(k => /^sheet-cache-/.test(k)).forEach(k => localStorage.removeItem(k));
    mk('tabnew', 3000); mk('tabheld', 1000); mk('tabother', 2000);
  });
  const pruned = () => p.evaluate(() => { window.sheetCache.prune(1); return Object.keys(localStorage).filter(k => /^sheet-cache-tab/.test(k)).map(k => k.slice(12)).sort().join(); });
  await mkTabs(); await watch.until(p, () => window.sheetCache.held('tabheld'), null, 10000);   // (the other tab's "open" arrives over BroadcastChannel)
  const withTab = await pruned();
  await tab2.goto('about:blank'); await watch.until(p, () => !window.sheetCache.held('tabheld'), null, 10000); await tab2.close();   // pagehide: "closed"
  await mkTabs(); const afterTab = await pruned();
  ok('#624: pruning keeps the copy of a sheet open in another tab (and the newest), drops the rest', withTab === 'tabheld,tabnew', withTab);
  ok('#624: …once that tab is gone, its copy prunes as usual', afterTab === 'tabnew', afterTab);
  // back from the bfcache, a tab forgets the holders it heard before: a tab that closed meanwhile said "closed" while this
  // one was frozen; the open ones answer the new ask (Gemini, 3 Dec)
  await p.evaluate(() => new BroadcastChannel('sheet-open').postMessage({ open: 'ghost' }));
  const heard = await watch.until(p, () => window.sheetCache.held('ghost'), null, 5000);
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  const forgot = await watch.until(p, () => !window.sheetCache.held('ghost'), null, 3000);
  ok('#624: back from the bfcache, a sheet whose tab closed meanwhile is no longer held', heard && forgot, { heard, forgot });

  // ── Looks: only the 50 most recent characters ──
  await p.evaluate(() => { for (let i = 0; i < 60; i++) localStorage.setItem('dt-look-' + (5000 + i), JSON.stringify({ mode: 'dark', at: 1000 + i })); });
  await p.evaluate(() => localStorage.setItem('dt-look-900000002', JSON.stringify({ mode: 'light' })));
  await p.goto(B + '/900000002'); await p.waitForTimeout(800);
  const lk = await p.evaluate(() => { const k = Object.keys(localStorage).filter(x => x.startsWith('dt-look-')); return { n: k.length, open: k.includes('dt-look-900000002'), oldest: k.includes('dt-look-5000'), newest: k.includes('dt-look-5059') }; });
  ok('looks: at most 50 characters keep their choices, the one just opened and the newest among them', lk.n === 50 && lk.open && lk.newest && !lk.oldest, lk);

  // ── Sign out counts by the wipe's rule ──
  await p.goto(B + '/'); await p.waitForSelector('#add');
  const seed = await p.evaluate(() => {
    Object.keys(localStorage).filter(k => /-dirty$|^note-queue-|^dm-foes-sync$/.test(k)).forEach(k => localStorage.removeItem(k));
    localStorage.setItem('note-queue-abc', JSON.stringify([{ t: 'one' }, { t: 'two' }]));              // 2 notes
    localStorage.setItem('bare-play-4444', '{}'); localStorage.setItem('bare-play-4444-dirty', '1');    // 1 tracker
    localStorage.setItem('trial-brute-play-900000011-dirty', '1');                                      // a try-out: never
    localStorage.setItem('bare-play-5555-copy-rec1-dirty', '1');                                        // a copy: never
    localStorage.setItem('dm-foes-sync', JSON.stringify({ pend: { a: 1 }, del: ['b'], f: { c: { dirty: true } } }));   // 3 foes
    const u = window.unsentChanges(); return { count: u.count, keys: [...u.keys].sort() };
  });
  ok('unsent changes: 2 notes, 1 tracker and 3 DM foes count; try-outs and copies don’t', seed.count === 6, seed);
  const kept = await p.evaluate(() => { window.wipeLocal(true); return Object.keys(localStorage).filter(k => /^note-queue-|-play-|^dm-foes-sync$/.test(k)).sort(); });
  ok('…and the wipe keeps exactly the keys counted', JSON.stringify(kept) === JSON.stringify(seed.keys), { kept, counted: seed.keys });
  await p.evaluate(() => { localStorage.setItem('bare-play-4444-dirty', '1'); });
  await p.reload(); await p.waitForSelector('#add');
  await p.evaluate(() => { document.querySelector('#out').click(); });
  await p.waitForSelector('.askpop'); const asked = await p.textContent('.askpop');
  ok('Sign out asks with the same count (6 changes)', /\b6 changes\b/.test(asked), asked);
  await p.click('.askpop [data-a="0"]');

  // ── Another tab signs out: Help stays, a sheet goes home ──
  const help = await ctx.newPage(), sheet = await ctx.newPage(); watch(help, errs); watch(sheet, errs);
  await help.goto(B + '/help.html'); await sheet.goto(sheetUrl.replace(/\?.*$/, '')); await sheet.waitForTimeout(1500);
  await p.evaluate(() => { localStorage.removeItem('pocketbase_auth'); });
  await help.waitForTimeout(1500);
  ok('a sign-out in another tab leaves Help where it is', new URL(help.url()).pathname === '/help', help.url());
  ok('…and sends a sheet tab home', new URL(sheet.url()).pathname === '/', sheet.url());
  await help.close(); await sheet.close();

  ok('no page errors', !errs.length, errs);
  const me = ((await api('GET', '/api/collections/users/records?filter=' + encodeURIComponent("email='device@example.test'"))).items || [])[0];
  if (me) await api('DELETE', '/api/collections/users/records/' + me.id);
  await b.close();
})().catch(e => { console.log('FAIL e2e-device crashed: ' + e.message); process.exit(1); });
