// Monster icons on the map board and the DM screen (#289 job 3: web/board.js paintToken + monsterIcon, the server's
// board_utils.js monsterOf/foesSummary, web/dm-foes.js lookSvg, /monster-icons/ from tools/art/icons.py). Why: a book
// enemy should look like itself at a glance on a phone (a goblin, a wolf, an adult red dragon), a homebrew enemy keeps
// its creature type's icon, a book monster whose family isn't drawn falls back to that too (none since #331: the homebrew enemy checks it), and a phone fetches only
// the drawings its board uses (never the whole set). Pick order: the DM's picture → its own icon → the type icon.
// The DM (laptop) makes a code table; Pip's player (a phone, 390 × 844) joins. The fight: a goblin (2024 book), a wolf
// (2014 book), an adult red dragon (2024 book), an aboleth (book, family not drawn in part 1) and a "Mire thing"
// (homebrew, Medium aberration). Checks the board record (mi only for drawn book monsters), Pip's tokens, which files the
// phone fetched, the DM's board and the DM screen's enemy rows.
// Screenshots: monicons-phone-light/dark.png, monicons-dm-board.png, monicons-dm-rows.png in $OUT.
// Run: node tools/test/web/e2e-monstericons.js [server URL], or through bash tools/verify.sh e2e-monstericons.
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
  const a = await make('mia' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('mid' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Icon night'); await d.click('#dmmakego');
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
  const ty = (id, name, kind, src) => Object.assign({ id, name, ac: 12, hp: 10, kind, atk: [] }, src ? { src } : {});
  const cp = (id, tt, name) => ({ id, t: tt, name, max: 10, hp: 10, cond: [] });
  const fight = { types: { gob1: ty('gob1', 'Goblin', 'Small humanoid (goblinoid)', '2024:goblin'), wlf1: ty('wlf1', 'Wolf', 'Medium beast', '2014:wolf'),
      drg1: ty('drg1', 'Adult red dragon', 'Huge dragon', '2024:adult-red-dragon'), abo1: ty('abo1', 'Aboleth', 'Large aberration', '2024:aboleth'),
      mire: ty('mire', 'Mire thing', 'Medium aberration') },
    copies: [cp('gobc1', 'gob1', 'Goblin 1'), cp('gobc2', 'gob1', 'Goblin 2'), cp('wlfc1', 'wlf1', 'Wolf 1'), cp('drgc1', 'drg1', 'Adult red dragon 1'),
      cp('aboc1', 'abo1', 'Aboleth 1'), cp('mirc1', 'mire', 'Mire thing 1')],
    num: { gob1: 2, wlf1: 1, drg1: 1, abo1: 1, mire: 1 } };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  ok('the DM places Pip and the six enemies', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 0, y: 0 },
    { k: 'f', id: 'gobc1', x: 2, y: 0, sz: 1 }, { k: 'f', id: 'gobc2', x: 3, y: 0, sz: 1 }, { k: 'f', id: 'wlfc1', x: 0, y: 2, sz: 1 },
    { k: 'f', id: 'drgc1', x: 2, y: 2, sz: 3 }, { k: 'f', id: 'aboc1', x: 5, y: 0, sz: 2 }, { k: 'f', id: 'mirc1', x: 0, y: 4, sz: 1 }] })).s === 200);

  // what the server tells the players: a book monster's id (mi) next to the type look, nothing for homebrew
  const rec = (await call(a, '/api/board/open', { table: tid })).j;
  const foes = rec && rec.board ? rec.board.foes : null, by = foes ? Object.fromEntries(foes.map(f => [f.id, f])) : {};
  ok('drawn book monsters carry their id', foes && by.gobc1.mi === 'goblin' && by.wlfc1.mi === 'wolf' && by.drgc1.mi === 'adult-red-dragon', foes);
  ok('the aboleth (part 4, drawn since #331) carries its id too', foes && by.aboc1.mi === 'aboleth' && by.aboc1.ic === 'aberration', by.aboc1);
  ok('the homebrew enemy carries no id, only its type look', foes && !('mi' in by.mirc1) && by.mirc1.ic === 'aberration', by.mirc1);
  ok('nothing else reaches the players (name, bloodied, down, conditions, look, monster id)', !!foes && foes.every(f => Object.keys(f).every(k => ['id', 'n', 'b', 'd', 'cond', 'ic', 'mi'].includes(k))), foes);

  // Pip's phone board, and the files it fetches
  const got = []; a.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/monster-icons/')) got.push(u.pathname); });
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.waitForFunction(() => document.querySelectorAll('.btok.foe .blook.mon').length === 5, null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => { const b = document.querySelector('[data-act="fit"],#bfit'); if (b) b.click(); });
  await a.waitForFunction(() => [...document.querySelectorAll('.btok.foe .blook.mon')].filter(s => { try { return s.firstElementChild.getBBox().width > 0; } catch (_) { return false; } }).length === 5, null, { timeout: 10000 }).catch(() => {});
  await a.waitForTimeout(400);   // (the fit glides 250 ms; a screenshot moment, not a state to wait on, as e2e-tokenart)
  const seen = () => a.evaluate(() => Object.fromEntries([...document.querySelectorAll('.btok.foe')].map(el => {
    const lk = el.querySelector('.blook'), on = !!lk && !lk.hasAttribute('hidden'), u = on ? lk.firstElementChild : null, m = on ? lk.lastElementChild : null;
    let drawn = false; try { drawn = !!u && u.getBBox().width > 0; } catch (_) {}
    return [el.dataset.id, { href: u ? u.getAttribute('href') || '' : '', mark: m ? m.getAttribute('href') || '' : '', mon: on && lk.classList.contains('mon'),
      acc: on ? lk.style.getPropertyValue('--ia') : '', badge: (el.querySelector('.bbadge:not([hidden])') || {}).textContent || '', drawn,
      w: on ? Math.round(lk.getBoundingClientRect().width) : 0 }];
  })));
  const s = await seen();
  ok('the goblins show the goblin drawing', /^\/monster-icons\/goblin\.svg\?v=[0-9a-f]+#m$/.test(s.gobc1.href) && s.gobc2.href === s.gobc1.href && s.gobc1.mon, s.gobc1);
  ok('the wolf shows the wolf drawing', /\/monster-icons\/wolf\.svg/.test(s.wlfc1.href), s.wlfc1);
  ok('the adult red dragon shows the dragon in red with the adult mark', /\/monster-icons\/dragon\.svg/.test(s.drgc1.href) && /marks\.svg\?v=[0-9a-f]+#k-age3$/.test(s.drgc1.mark) && s.drgc1.acc.toUpperCase() === '#C8452F', s.drgc1);
  ok('the aboleth shows its own drawing (every book monster is drawn since #331)', /\/monster-icons\/aboleth\.svg/.test(s.aboc1.href) && s.aboc1.mon && !s.aboc1.mark, s.aboc1);
  ok('the homebrew enemy shows its type icon', /#t-aberration$/.test(s.mirc1.href) && !s.mirc1.mon, s.mirc1);
  ok('every icon is drawn', Object.values(s).every(x => x.drawn), s);
  ok('badges still tell copies apart (G1, G2, W1)', s.gobc1.badge === 'G1' && s.gobc2.badge === 'G2' && s.wlfc1.badge === 'W1', s);
  ok('a one-square monster icon is readable on a phone (≥ 16 px)', s.gobc1.w >= 16, s.gobc1.w);
  const files = [...new Set(got)].sort();
  ok('the phone fetched only its own monsters\' drawings, the marks and the index', JSON.stringify(files) === JSON.stringify(['/monster-icons/aboleth.svg', '/monster-icons/dragon.svg', '/monster-icons/goblin.svg', '/monster-icons/index.json', '/monster-icons/marks.svg', '/monster-icons/wolf.svg']), files);
  await a.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });   // ("no map yet" sits over the tokens; screenshot only)
  await a.screenshot({ path: OUT + '/monicons-phone-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/monicons-phone-dark.png' });

  // the DM's board
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  await d.waitForFunction(() => document.querySelectorAll('.btok.foe .blook.mon').length === 5, null, { timeout: 10000 }).catch(() => {});
  ok('the DM\'s board shows the five drawings', await d.evaluate(() => document.querySelectorAll('.btok.foe .blook.mon:not([hidden])').length) === 5);
  await d.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });
  await d.screenshot({ path: OUT + '/monicons-dm-board.png' });

  // the DM screen's enemy rows: the same looks, small
  await d.goto(B + '/dm.html#combat'); await d.waitForSelector('#dmfoes .foerow');
  // each drawing is its own SVG file, loaded after the row is drawn: wait until all five have painted, not only until
  // they are there (#445: under the full suite the aboleth's file came last and measured 0 wide)
  await d.waitForFunction(() => { const l = [...document.querySelectorAll('.foerow .foeic.mon')];
    return l.length === 5 && l.every(ic => { try { return ic.firstElementChild.getBBox().width > 0; } catch (_) { return false; } }); }, null, { timeout: 10000 }).catch(() => {});
  const rows = await d.evaluate(() => [...document.querySelectorAll('.foerow')].map(li => { const ic = li.querySelector('.foeic'); let w = 0; try { w = ic ? ic.firstElementChild.getBBox().width : 0; } catch (_) {}
    return { n: li.querySelector('.foename').textContent, mon: !!ic && ic.classList.contains('mon'), href: ic ? ic.firstElementChild.getAttribute('href') : '', drawn: w > 0 }; }));
  const row = n => rows.find(r => r.n === n) || {};
  ok('the DM\'s rows show the goblin, wolf and dragon drawings', /goblin\.svg/.test(row('Goblin 1').href) && /wolf\.svg/.test(row('Wolf 1').href) && /dragon\.svg/.test(row('Adult red dragon 1').href) && rows.filter(r => r.mon).every(r => r.drawn), rows);
  ok('the aboleth row shows its drawing, the homebrew row the type icon', /aboleth\.svg/.test(row('Aboleth 1').href) && /#t-aberration$/.test(row('Mire thing 1').href), rows);
  await (await d.$('#dmfoes')).screenshot({ path: OUT + '/monicons-dm-rows.png' });

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
