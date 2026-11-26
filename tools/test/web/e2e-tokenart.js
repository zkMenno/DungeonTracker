// Enemy token looks on the map board (#278 job 1; web/board.js paintToken, web/token-icons.svg, the server's
// board_utils.js lookOf/foesSummary, the DM's enemy form in web/dm-foes-bestiary.js). Why: at the table an enemy
// token has to read as "a goblin", "a skeleton", "a dragon" at a glance on a phone, at every token size, and the
// players' boards may learn only the icon, never the creature type (decision 1, 18 Nov): a renamed enemy the DM
// set to "initial only" must not give itself away.
// The DM (laptop) makes a code table; Pip's player (a phone, 390 × 844) joins with the code. The DM's fight holds a
// goblin (Small humanoid), a skeleton (Medium undead), a dragon (Huge dragon) and a "Hooded stranger" (undead, look
// "none"). The DM places them at sizes 1, 2, 3 and 1, and a second goblin at size 4. Pip's board: the goblins show the
// humanoid icon, the skeleton the undead one, the dragon the dragon one, each with its badge (G1, G2, S1, D1); the
// stranger shows only its "H" and the board record carries no look and no creature type for it. Then the DM's
// enemy form: a new "Wolf" with the look Beast is saved and reopens with Beast chosen.
// Screenshots: Pip's board at 390 × 844 light and dark, the DM's board at 1280 × 800 (tokenart-*.png in $OUT).
// Run: node tools/test/web/e2e-tokenart.js [server URL], or through bash tools/verify.sh e2e-tokenart.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('tka' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('tkd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Token night'); await d.click('#dmmakego');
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
  const ty = (id, name, kind, look) => Object.assign({ id, name, ac: 12, hp: 10, kind, atk: [] }, look ? { look } : {});
  const cp = (id, tt, name) => ({ id, t: tt, name, max: 10, hp: 10, cond: [] });
  const fight = { types: { gob1: ty('gob1', 'Goblin', 'Small humanoid (goblinoid)'), ske1: ty('ske1', 'Skeleton', 'Medium undead'),
      drg1: ty('drg1', 'Young red dragon', 'Large dragon'), hood: ty('hood', 'Hooded stranger', 'Medium undead', 'none') },
    copies: [cp('gobc1', 'gob1', 'Goblin 1'), cp('gobc2', 'gob1', 'Goblin 2'), cp('skec1', 'ske1', 'Skeleton 1'), cp('drgc1', 'drg1', 'Young red dragon 1'), cp('hooc1', 'hood', 'Hooded stranger')],
    num: { gob1: 2, ske1: 1, drg1: 1, hood: 1 } };
  ok('the DM\'s fight is saved', (await call(d, '/api/foes/fight', { table: tid, fight })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  ok('the DM places Pip and the five enemies', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 0, y: 0 },
    { k: 'f', id: 'gobc1', x: 2, y: 0, sz: 1 }, { k: 'f', id: 'skec1', x: 0, y: 2, sz: 2 }, { k: 'f', id: 'drgc1', x: 2, y: 2, sz: 3 },
    { k: 'f', id: 'hooc1', x: 3, y: 0, sz: 1 }, { k: 'f', id: 'gobc2', x: 5, y: 0, sz: 4 }] })).s === 200);

  // what the server tells the players: only the look's key, never the creature type
  const rec = (await call(a, '/api/board/open', { table: tid })).j;
  const foes = rec && rec.board ? rec.board.foes : null;
  const looks = foes ? Object.fromEntries(foes.map(f => [f.id, f.ic || ''])) : null;
  ok('the board record carries each enemy\'s look', !!looks && looks.gobc1 === 'humanoid' && looks.skec1 === 'undead' && looks.drgc1 === 'dragon' && looks.gobc2 === 'humanoid', looks);
  ok('the stranger set to "initial only" gets no look', !!looks && looks.hooc1 === '', looks);
  ok('nothing else about the type reaches the players (name, bloodied, down, conditions, look only)', !!foes && foes.every(f => Object.keys(f).every(k => ['id', 'n', 'b', 'd', 'cond', 'ic'].includes(k))), foes);

  // Pip's phone board
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.waitForFunction(() => document.querySelectorAll('.btok.foe').length === 5, null, { timeout: 10000 }).catch(() => {});
  const seen = () => a.evaluate(() => Object.fromEntries([...document.querySelectorAll('.btok.foe')].map(el => {
    const lk = el.querySelector('.blook'), bd = el.querySelector('.bbadge'), on = !!lk && !lk.hasAttribute('hidden'), r = on ? lk.getBoundingClientRect() : null;
    return [el.dataset.id, { look: on ? (lk.firstElementChild.getAttribute('href') || '').replace(/^.*#t-/, '') : '', badge: bd && !bd.hidden ? bd.textContent : '',
      ini: (el.querySelector('.bini') || {}).textContent || '', w: r ? Math.round(r.width) : 0, drawn: r ? (() => { const u = lk.firstElementChild; try { return u.getBBox().width > 0; } catch (_) { return false; } })() : false }];
  })));
  // fit the board to all tokens, the way a phone first sees it
  await a.evaluate(() => { const b = document.querySelector('[data-act="fit"],#bfit'); if (b) b.click(); });
  await a.waitForTimeout(400);   // (the fit glides 250 ms; a screenshot moment, not a state to wait on)
  const s = await seen();
  ok('the goblins show the humanoid icon', s.gobc1 && s.gobc1.look === 'humanoid' && s.gobc2 && s.gobc2.look === 'humanoid', s);
  ok('the skeleton shows the undead icon', s.skec1 && s.skec1.look === 'undead', s.skec1);
  ok('the dragon shows the dragon icon', s.drgc1 && s.drgc1.look === 'dragon', s.drgc1);
  ok('each icon is drawn from the sprite', ['gobc1', 'skec1', 'drgc1', 'gobc2'].every(id => s[id] && s[id].drawn), s);
  ok('badges tell copies apart (G1, G2, S1, Y1)', s.gobc1.badge === 'G1' && s.gobc2.badge === 'G2' && s.skec1.badge === 'S1' && s.drgc1.badge === 'Y1', s);
  ok('icons grow with the token size (1 < 2 < 3 < 4 squares)', s.gobc1.w < s.skec1.w && s.skec1.w < s.drgc1.w && s.drgc1.w < s.gobc2.w, [s.gobc1.w, s.skec1.w, s.drgc1.w, s.gobc2.w]);
  ok('the smallest icon is readable on a phone (≥ 14 px)', s.gobc1.w >= 14, s.gobc1.w);
  ok('the stranger shows only its initial', s.hooc1 && !s.hooc1.look && !s.hooc1.badge && s.hooc1.ini === 'H', s.hooc1);
  const bw = await a.evaluate(() => Math.round(document.querySelector('.btok[data-id="gobc1"] .bbadge').getBoundingClientRect().height));
  ok('the copy badge is readable on a phone (≥ 9 px high)', bw >= 9, bw);
  await a.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });   // ("no map yet" sits over the tokens; screenshot only)
  await a.screenshot({ path: OUT + '/tokenart-phone-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/tokenart-phone-dark.png' });

  // the DM's board shows the same
  await d.goto(B + '/board/' + tid); await d.waitForSelector('#bbar'); await d.waitForFunction(() => document.body.classList.contains('ready'));
  await d.waitForFunction(() => document.querySelectorAll('.btok.foe .blook:not([hidden])').length === 4, null, { timeout: 10000 }).catch(() => {});
  ok('the DM\'s board shows the four icons', await d.evaluate(() => document.querySelectorAll('.btok.foe .blook:not([hidden])').length) === 4);
  await d.screenshot({ path: OUT + '/tokenart-dm-laptop.png' });

  // the DM's enemy form: a Wolf with the look Beast
  await d.goto(B + '/dm.html#combat'); await d.waitForSelector('#dmlib');
  await d.click('#foenew'); await d.waitForSelector('#foelook');
  await d.fill('#foename', 'Wolf'); await d.fill('#foehp', '11'); await d.selectOption('#foelook', 'beast'); await d.click('#foesave');
  await d.waitForFunction(() => [...document.querySelectorAll('.foetype b')].some(x => x.textContent === 'Wolf'));
  const wid = await d.evaluate(() => { const li = [...document.querySelectorAll('.foetype')].find(x => x.querySelector('b').textContent === 'Wolf'); return li.querySelector('[data-foeedit]').dataset.foeedit; });
  await d.click('[data-foeedit="' + wid + '"]'); await d.waitForSelector('#foelook');
  ok('the Wolf reopens with the look Beast', await d.$eval('#foelook', el => el.value) === 'beast');
  ok('a type without a creature type offers "its initial"', await d.$eval('#foelook option[value=""]', el => /initial/i.test(el.textContent)));

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
