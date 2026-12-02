// Everyday NPC icons on the board and the DM screen (#332; the role drawings from #331, tools/art/icon_art_npc.py
// through tools/art/icons.py, served as /npc-icons/; the server's board_utils.js npcOf; web/board.js and
// web/dm-foes.js npcIcon; the species and age pickers in web/dm-foes-bestiary.js). Why: an Innkeeper, a Blacksmith or
// a Shopkeeper the DM takes from the book borrows a Commoner's stat block, so before this its token showed the
// commoner's drawing; at the table the players should see "the innkeeper", and an old dwarf innkeeper should look it.
// The DM (laptop) makes a code table; Pip's player (a phone, 390 × 844) joins. In the monster book the DM saves the
// Innkeeper role to My enemies, opens it (the form offers Species and Age; a new enemy's form doesn't), makes it an old
// dwarf, adds it to the fight; then adds a Blacksmith role and a Guard (a plain book monster) from the book. Checks:
// the DM's fight rows show the innkeeper drawing with the dwarf and old marks, the blacksmith's without marks, the
// guard's own monster drawing; the board record carries nr/ns/na for the NPCs and mi for the guard; Pip's tokens
// show the same, and his phone fetched only those two role drawings, the marks and the index.
// Screenshots: npcicons-phone-light/dark.png, npcicons-dm-rows.png, npcicons-dm-form.png in $OUT.
// Run: node tools/test/web/e2e-npcicons.js [server URL], or through bash tools/verify.sh e2e-npcicons.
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
  const a = await make('npa' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('npd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Market day'); await d.click('#dmmakego');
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

  // ── the DM: a new enemy's form has no species; the Innkeeper role saved, made an old dwarf, added; then a Blacksmith and a Guard ──
  await d.click('#foenew'); await d.waitForSelector('#foename');
  ok('a new enemy\'s form has no species or age (only an NPC role has them)', await d.evaluate(() => !document.querySelector('#foesp') && !document.querySelector('#foeage')));
  await d.click('#foecancel');
  const book = async q => { if (!await d.$('.foebook')) await d.click('#foebook'); await d.fill('#foebq', q);
    await d.waitForFunction(q => [...document.querySelectorAll('#foebres .foetn b')].some(e => e.textContent.toLowerCase() === q), q, { timeout: 10000 }); };
  const row = q => d.evaluateHandle(q => [...document.querySelectorAll('#foebres .foetype')].find(e => e.querySelector('b').textContent.toLowerCase() === q), q);
  await book('innkeeper'); await (await row('innkeeper')).asElement().$('[data-foebsave]').then(e => e.click());
  await d.click('#foebclose');
  await d.locator('#dmlib .foetype', { hasText: 'Innkeeper' }).locator('[data-foeedit]').click(); await d.waitForSelector('#foesp');
  ok('the Innkeeper\'s form offers Species (Human) and Age (Adult), and the token look says "Its own role icon"', await d.evaluate(() =>
    document.querySelector('#foesp').value === 'human' && document.querySelector('#foeage').value === 'adult' && /Its own role icon/.test(document.querySelector('#foelook').textContent)));
  await d.selectOption('#foesp', 'dwarf'); await d.selectOption('#foeage', 'old');
  await d.evaluate(() => document.querySelector('#foesp').scrollIntoView({ block: 'center' }));
  await d.screenshot({ path: OUT + '/npcicons-dm-form.png' });
  await d.click('#foesave'); await d.waitForSelector('[data-foeadd]');
  await d.locator('#dmlib .foetype', { hasText: 'Innkeeper' }).locator('[data-foeedit]').click(); await d.waitForSelector('#foesp');
  ok('…saved: it reopens as an old dwarf', await d.evaluate(() => document.querySelector('#foesp').value === 'dwarf' && document.querySelector('#foeage').value === 'old'));
  await d.click('#foecancel');
  await d.locator('#dmlib .foetype', { hasText: 'Innkeeper' }).locator('[data-foeadd]').click();
  await book('blacksmith'); await (await row('blacksmith')).asElement().$('[data-foebadd]').then(e => e.click());
  await book('guard'); await (await row('guard')).asElement().$('[data-foebadd]').then(e => e.click());
  await d.click('#foebclose');
  await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3);
  await d.waitForFunction(() => [...document.querySelectorAll('.foerow .foeic.mon use:first-child')].filter(u => { try { return u.getBBox().width > 0; } catch (_) { return false; } }).length === 3, null, { timeout: 10000 }).catch(() => {});
  const rows = await d.evaluate(() => Object.fromEntries([...document.querySelectorAll('.foerow')].map(r => {
    const n = r.querySelector('.foename'), us = [...n.querySelectorAll('.foeic use')].map(u => u.getAttribute('href'));
    return [n.textContent.replace(/\s*\d+$/, '').trim(), us];
  })));
  const has = (us, rx) => (us || []).some(h => rx.test(h));
  ok('the DM\'s Innkeeper row: the innkeeper drawing with the dwarf and old marks', has(rows.Innkeeper, /^\/npc-icons\/innkeeper\.svg\?v=[0-9a-f]+#m$/) && has(rows.Innkeeper, /#k-sp-dwarf$/) && has(rows.Innkeeper, /#k-age-old$/), rows.Innkeeper);
  ok('…the Blacksmith row: its own drawing, no marks', has(rows.Blacksmith, /^\/npc-icons\/blacksmith\.svg/) && (rows.Blacksmith || []).length === 1, rows.Blacksmith);
  ok('…the Guard row: its monster drawing (a book monster, not a role)', has(rows.Guard, /^\/monster-icons\/soldier\.svg/), rows.Guard);
  await d.evaluate(() => document.querySelector('.foerow').scrollIntoView({ block: 'center' }));
  await d.screenshot({ path: OUT + '/npcicons-dm-rows.png' });

  // ── the board: the fight as the server holds it, the three placed ──
  let fight = null;
  for (let k = 0; k < 40 && !(fight && fight.copies && fight.copies.length === 3); k++) { fight = (await call(d, '/api/foes/fight?table=' + tid)).j; fight = fight && fight.fight; if (!(fight && fight.copies && fight.copies.length === 3)) await d.waitForTimeout(250); }
  ok('the fight reached the server with its three enemies', !!fight && fight.copies.length === 3, fight && fight.copies);
  const byName = n => fight.copies.find(c => c.name.startsWith(n)) || {};
  const inn = byName('Innkeeper'), smi = byName('Blacksmith'), grd = byName('Guard');
  ok('the Innkeeper type is stored with its role, species and age', !!fight.types[inn.t] && fight.types[inn.t].role === 'innkeeper' && fight.types[inn.t].sp === 'dwarf' && fight.types[inn.t].age === 'old', fight.types[inn.t]);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  const place = [{ k: 'c', id: a.cid, x: 0, y: 0 }, { k: 'f', id: inn.id, x: 2, y: 0, sz: 1 }, { k: 'f', id: smi.id, x: 4, y: 0, sz: 1 }, { k: 'f', id: grd.id, x: 2, y: 2, sz: 1 }];
  ok('the DM places Pip and the three', (await call(d, '/api/board/layout', { table: tid, place })).s === 200);
  const rec = (await call(a, '/api/board/open', { table: tid })).j, foes = rec && rec.board ? Object.fromEntries(rec.board.foes.map(f => [f.id, f])) : {};
  ok('the board record: the innkeeper\'s role, species and age; the blacksmith\'s role only; the guard\'s monster id', (foes[inn.id] || {}).nr === 'innkeeper' && foes[inn.id].ns === 'dwarf' && foes[inn.id].na === 'old' && !('mi' in foes[inn.id])
    && (foes[smi.id] || {}).nr === 'blacksmith' && !('ns' in foes[smi.id]) && (foes[grd.id] || {}).mi === 'guard' && !('nr' in foes[grd.id]), [foes[inn.id], foes[smi.id], foes[grd.id]]);

  const got = {};
  a.on('response', async r => { const u = new URL(r.url()); if (!/^\/(?:npc|monster)-icons\//.test(u.pathname)) return;
    try { got[u.pathname] = (await r.body()).length; } catch (_) { got[u.pathname] = -1; } });
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.evaluate(() => { const b = document.querySelector('[data-act="fit"],#bfit'); if (b) b.click(); });
  await a.waitForFunction(() => [...document.querySelectorAll('.btok.foe .blook.mon')].filter(s => { try { return s.firstElementChild.getBBox().width > 0; } catch (_) { return false; } }).length === 3, null, { timeout: 10000 }).catch(() => {});
  await a.waitForTimeout(400);   // (the fit glides 250 ms; a screenshot moment, not a state to wait on, as e2e-monstericons)
  const s = await a.evaluate(() => Object.fromEntries([...document.querySelectorAll('.btok.foe')].map(el => {
    const lk = el.querySelector('.blook'), on = !!lk && !lk.hasAttribute('hidden'), us = on ? [...lk.querySelectorAll('use')].map(u => u.getAttribute('href') || '') : [];
    let drawn = false; try { drawn = on && lk.firstElementChild.getBBox().width > 0; } catch (_) {}
    return [el.dataset.id, { us, mon: on && lk.classList.contains('mon'), acc: on ? lk.style.getPropertyValue('--ia').toUpperCase() : '', drawn, badge: (el.querySelector('.bbadge') || {}).textContent }];
  })));
  const x = s[inn.id] || {}, y = s[smi.id] || {}, z = s[grd.id] || {};
  ok('Pip\'s Innkeeper token: the innkeeper drawing in its colour, the dwarf and old marks, its badge', /^\/npc-icons\/innkeeper\.svg\?v=[0-9a-f]+#m$/.test(x.us && x.us[0]) && x.drawn && x.mon && has(x.us, /#k-sp-dwarf$/) && has(x.us, /#k-age-old$/) && x.acc === '#C08A4A' && /^I/.test(x.badge), x);
  ok('Pip\'s Blacksmith token: its drawing, no marks', /^\/npc-icons\/blacksmith\.svg/.test(y.us && y.us[0]) && y.drawn && y.us.slice(1).every(h => !h), y);
  ok('Pip\'s Guard token: its own monster drawing', /^\/monster-icons\/soldier\.svg/.test(z.us && z.us[0]) && z.drawn, z);
  const want = ['/monster-icons/index.json', '/monster-icons/soldier.svg', '/npc-icons/blacksmith.svg', '/npc-icons/index.json', '/npc-icons/innkeeper.svg', '/npc-icons/marks.svg'];
  ok('the phone fetched only these drawings, the NPC marks and the two indexes', JSON.stringify(Object.keys(got).sort()) === JSON.stringify(want), Object.keys(got).sort());
  await a.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });   // ("no map yet" sits over the tokens; screenshot only)
  await a.screenshot({ path: OUT + '/npcicons-phone-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/npcicons-phone-dark.png' });
  // closer, as a table plays it (the keyboard's zoom: four steps of 1.25 at the screen's middle), for the contact sheet
  for (let k = 0; k < 4; k++) await a.keyboard.press('+');
  await a.screenshot({ path: OUT + '/npcicons-phone-zoom-dark.png' });
  await a.emulateMedia({ colorScheme: 'light' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/npcicons-phone-zoom-light.png' });
  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
