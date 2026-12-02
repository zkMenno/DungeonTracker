// Monster icons, parts 2–3 on a full board (#319: tools/art/icon_art_2.py through tools/art/icons.py; the board's pick
// order from #289: the DM's picture → its own icon → the type icon). Why: the monsters a table meets most after part 1
// (hags, golems, devils, elementals, ghosts, big cats, hounds) should look like themselves at a glance on a phone, next
// to part 1's owlbear, mimic and fire giant, and a 12-token board must still fetch only the drawings it uses.
// The DM (laptop) makes a code table; Pip's player (a phone, 390 × 844) joins. The fight, all book monsters: an owlbear,
// a mimic, a green hag, a sea hag, a fire giant, an iron golem, a pit fiend, a fire elemental, a ghost, a tiger, a hell
// hound and a kraken (part 4, drawn since #331). Checks the board record (mi for all twelve), Pip's tokens (each its own drawing; the sea hag, fire giant, pit fiend and hell hound with their marks and
// colours), the files the phone fetched and their bytes (printed for the Ready issue), and the DM's board.
// Screenshots: monicons2-phone-light/dark.png, monicons2-dm-board.png in $OUT.
// Run: node tools/test/web/e2e-monstericons-2.js [server URL], or through bash tools/verify.sh e2e-monstericons-2.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    // the drawn icons a board falls back to with no painted token (#562: the monster art wins where it exists, e2e-boardart):
    // the art index never answers here, so every book monster takes its drawing
    await ctx.route('**/art/tokens/enemies/**', r => r.abort());
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('mi2a' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('mi2d' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Icon night 2'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  // [id stem (type id + 't', copy id + 'c'; ids are 4–12 characters), name, kind, monster id, family drawn, mark, accent]
  const M = [['owl', 'Owlbear', 'Large monstrosity', 'owlbear', 'owlbear'], ['mim', 'Mimic', 'Medium monstrosity', 'mimic', 'mimic'],
    ['ghg', 'Green hag', 'Medium fey', 'green-hag', 'hag'], ['shg', 'Sea hag', 'Medium fey', 'sea-hag', 'hag', 'wave', '#3D9AA8'],
    ['fgi', 'Fire giant', 'Huge giant', 'fire-giant', 'giant', 'flame'], ['igo', 'Iron golem', 'Large construct', 'iron-golem', 'golem', '', '#6B7A8A'],
    ['pfi', 'Pit fiend', 'Large fiend (devil)', 'pit-fiend', 'devil', 'crown'], ['fel', 'Fire elemental', 'Large elemental', 'fire-elemental', 'fire-elemental'],
    ['gho', 'Ghost', 'Medium undead', 'ghost', 'ghost'], ['tig', 'Tiger', 'Large beast', 'tiger', 'big-cat', '', '#E0703A'],
    ['hhd', 'Hell hound', 'Medium fiend', 'hell-hound', 'hound', 'flame', '#C8452F'], ['krk', 'Kraken', 'Gargantuan monstrosity (titan)', 'kraken', 'kraken']];
  const fight = { types: {}, copies: [], num: {} };
  for (const [id, name, kind, mi] of M) {
    fight.types[id + 't'] = { id: id + 't', name, ac: 12, hp: 10, kind, atk: [], src: '2024:' + mi };
    fight.copies.push({ id: id + 'c', t: id + 't', name: name + ' 1', max: 10, hp: 10, cond: [] }); fight.num[id + 't'] = 1;
  }
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  const place = [{ k: 'c', id: a.cid, x: 0, y: 0 }].concat(M.map(([id], n) => ({ k: 'f', id: id + 'c', x: 2 + (n % 4) * 2, y: Math.floor(n / 4) * 2, sz: 1 })));
  ok('the DM places Pip and the twelve enemies', (await call(d, '/api/board/layout', { table: tid, place })).s === 200);

  // the board record: every one carries its id (the kraken too since #331)
  const rec = (await call(a, '/api/board/open', { table: tid })).j;
  const foes = rec && rec.board ? rec.board.foes : null, by = foes ? Object.fromEntries(foes.map(f => [f.id, f])) : {};
  const noId = M.filter(([id, , , mi, fam]) => fam && (!by[id + 'c'] || by[id + 'c'].mi !== mi)).map(m => m[3]);
  ok('all twelve monsters carry their id (the kraken too: part 4, #331)', !!foes && !noId.length, noId);

  // Pip's phone board, and what it fetches
  const got = {};
  a.on('response', async r => { const u = new URL(r.url()); if (!u.pathname.startsWith('/monster-icons/')) return;
    try { got[u.pathname] = (await r.body()).length; } catch (_) { got[u.pathname] = -1; } });
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.waitForFunction(() => document.querySelectorAll('.btok.foe .blook.mon').length === 12, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => { const b = document.querySelector('[data-act="fit"],#bfit'); if (b) b.click(); });
  await a.waitForFunction(() => [...document.querySelectorAll('.btok.foe .blook.mon')].filter(s => { try { return s.firstElementChild.getBBox().width > 0; } catch (_) { return false; } }).length === 12, null, { timeout: 10000 }).catch(() => {});
  await a.waitForTimeout(400);   // (the fit glides 250 ms; a screenshot moment, not a state to wait on, as e2e-monstericons)
  const s = await a.evaluate(() => Object.fromEntries([...document.querySelectorAll('.btok.foe')].map(el => {
    const lk = el.querySelector('.blook'), on = !!lk && !lk.hasAttribute('hidden'), u = on ? lk.firstElementChild : null, m = on ? lk.lastElementChild : null;
    let drawn = false; try { drawn = !!u && u.getBBox().width > 0; } catch (_) {}
    return [el.dataset.id, { href: u ? u.getAttribute('href') || '' : '', mark: m && m !== u ? m.getAttribute('href') || '' : '', mon: on && lk.classList.contains('mon'),
      acc: on ? lk.style.getPropertyValue('--ia').toUpperCase() : '', drawn }];
  })));
  for (const [id, name, , , fam, mark, acc] of M) {
    const x = s[id + 'c'] || {};
    if (!fam) { ok('the kraken falls back to the monstrosity type icon', /#t-monstrosity$/.test(x.href) && !x.mon, x); continue; }
    ok('the ' + name.toLowerCase() + ' shows the ' + fam + ' drawing' + (mark ? ' with its ' + mark + ' mark' : '') + (acc ? ' in its own colour' : ''),
      new RegExp('^/monster-icons/' + fam + '\\.svg\\?v=[0-9a-f]+#m$').test(x.href) && x.mon && x.drawn && (!mark || new RegExp('#k-' + mark + '$').test(x.mark)) && (!acc || x.acc === acc), x);
  }
  const want = [...new Set(M.filter(m => m[4]).map(m => '/monster-icons/' + m[4] + '.svg'))].concat(['/monster-icons/index.json', '/monster-icons/marks.svg']).sort();
  const files = Object.keys(got).sort();
  ok('the phone fetched only its own monsters\' drawings (one per family), the marks and the index', JSON.stringify(files) === JSON.stringify(want), files);
  const bytes = Object.values(got).reduce((n, v) => n + v, 0);
  console.log('NOTE a 12-token board loads ' + files.length + ' icon files, ' + bytes + ' bytes: ' + files.map(f => f.replace('/monster-icons/', '') + ' ' + got[f]).join(', '));
  await a.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });   // ("no map yet" sits over the tokens; screenshot only)
  await a.screenshot({ path: OUT + '/monicons2-phone-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/monicons2-phone-dark.png' });

  // the DM's board
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  await d.waitForFunction(() => document.querySelectorAll('.btok.foe .blook.mon').length === 12, null, { timeout: 10000 }).catch(() => {});
  ok('the DM\'s board shows the twelve drawings', await d.evaluate(() => document.querySelectorAll('.btok.foe .blook.mon:not([hidden])').length) === 12);
  await d.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });
  await d.screenshot({ path: OUT + '/monicons2-dm-board.png' });

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
