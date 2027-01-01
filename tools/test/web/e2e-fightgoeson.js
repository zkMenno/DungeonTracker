// A fight goes on after a break (#1234 part 2, Menno 1 Jan 2027: a button, never by itself; web/dm.js goOn and keptRows,
// server/pb_hooks/table_utils.js pausedOf). After 6 quiet hours the server clears a fight, and after 24 hours its rolls
// are gone too, so next week's session used to start without order, round or turn. A DM, the co-DM (Corwin's player) on
// their own DM screen, Pip's phone and the map:
//   • a fight in round 3 with a typed number a later roll replaced, an open and a Hidden enemy, one that is down and one
//     that rolled behind the screen; then a week's break (the dates moved back, the clean-up run, the rolls taken away);
//   • a laptop that was closed all that time, the old fight still on it, brings nothing back and shows the button;
//   • Go on with the last fight: the same order, round and turn on every screen, also after a reload; who is down, taken
//     out or left stays out; a new roll counts; 31 rolls later it is still whole; End fight and Undo; a second break;
//   • New fight wins over Go on, also from a screen that never saw the old fight.
// Run: node tools/test/web/e2e-fightgoeson.js [server URL], or through bash tools/verify.sh e2e-fightgoeson.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), small = { width: 390, height: 844 }, calm = { reducedMotion: 'reduce' };
  const p = await watch.make(b, 'gop' + t + '@example.test', small, true, calm); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
  const c = await watch.make(b, 'goc' + t + '@example.test', small, true, calm); await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000001');
  const q = await watch.make(b, 'goq' + t + '@example.test', small, true, calm); await watch.addChar(q, 'https://www.dndbeyond.com/characters/900000003');
  const d = await watch.make(b, 'god' + t + '@example.test', { width: 1280, height: 900 }, false, calm), [pip, left] = await Promise.all([p, q].map(x => x.evaluate(() => DATA.name)));
  const code = await watch.codeTable(d, 'The long siege'), tid = await watch.joinCode(p, code); await watch.joinCode(c, code); await watch.joinCode(q, code);
  const foe = (id, name, o) => Object.assign({ id, t: id + 't', name, max: 40, hp: 40, cond: [], lu: 0, sp: [] }, o), ty = (id, name) => ({ id: id + 't', name, ac: 13, hp: 40, ib: 0, atk: [], u: 1000 });
  const F = [['ogre1', 'Ogre'], ['assa1', 'Assassin', { vis: 'h' }], ['wolf1', 'Wolf'], ['rat01', 'Rat']];
  ok('set-up: three players, Corwin\'s player co-DM, four enemies, the assassin Hidden', (await call(d, '/api/tables/codm', { table: tid, character: c.cid })).s === 200
    && (await call(d, '/api/foes/fight', { table: tid, fight: { types: Object.fromEntries(F.map(([i, n]) => [i + 't', ty(i, n)])), num: Object.fromEntries(F.map(([i]) => [i + 't', 1])), init: {}, lair: false, copies: F.map(x => foe(...x)) } })).s === 200);
  const all = [d, c, p, q], open = async x => { await x.goto(B + '/dm.html?table=' + tid + '#combat'); await x.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(x, 'combat'); await x.waitForSelector('.foerow'); };
  const page = async (state, size) => { const x = await (await b.newContext(Object.assign({ storageState: state, viewport: size, reducedMotion: 'reduce' }))).newPage(); x.errs = []; watch(x, x.errs); all.push(x); return x; };
  const look = () => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim() + (li.classList.contains('down') ? '-' : '') + (li.classList.contains('on') ? '*' : ''));
  const rows = x => x.evaluate(look), sees = (x, want) => watch.poll(x, async w => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtnn').textContent.trim() + (li.classList.contains('down') ? '-' : '') + (li.classList.contains('on') ? '*' : '')).join() === w, want.join());
  const num = (x, n) => x.evaluate(n => { const li = [...document.querySelectorAll('#dmturns .dmturnl li')].find(l => l.querySelector('.dmtnn').textContent.trim() === n); return li ? li.querySelector('.dmtt').textContent.trim() : ''; }, n);
  const round = x => x.evaluate(() => (document.querySelector('#dmturns .dmround') || {}).textContent || '');
  const su = await watch.su(B), admin = async (path, body, method) => (await fetch(B + path, { method: method || (body ? 'PATCH' : 'GET'), headers: { 'content-type': 'application/json', Authorization: su }, ...(body ? { body: JSON.stringify(body) } : {}) })).json().catch(() => null);
  const turns = async () => (await admin('/api/collections/tables/records/' + tid)).turns, fight = async () => (await admin('/api/collections/foe_fights/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items[0];
  const settled = async f => { for (let i = 0; i < 100; i++) { if (await f()) return true; await d.waitForTimeout(100); } return false; };
  // a week goes by: every time moved back, the rolls gone, the clean-up run
  const week = async () => {
    // (each open DM screen has followed the fight first: a real break comes 6 quiet hours after the last press)
    for (const x of all) if (await x.$('#dmturns')) await until(x, () => !!document.querySelector('#dmend'));
    const w = Date.now() - 7 * 86400000, v = await turns(), f = await fight();
    await admin('/api/collections/tables/records/' + tid, { turns: Object.assign({}, v, { at: w }) }); await admin('/api/collections/foe_fights/records/' + f.id, { turns_dm: Object.assign({}, f.turns_dm, { at: w }) });
    for (const r of (await admin('/api/collections/roll_feeds/records?filter=' + encodeURIComponent('table="' + tid + '"'))).items) await admin('/api/collections/roll_feeds/records/' + r.id, { rolls: [], oldest: 0 });
    await admin('/api/crons/roll-cleanup', {}, 'POST'); return settled(async () => !await turns());
  };
  const init = (x, mod) => call(x, '/api/roll', { table: tid, character: x.cid, dice: [{ n: 1, s: 20 }], mod, label: 'Initiative', kind: 'init', to: 'table' });

  // ── the fight, as far as round 3 ──
  await open(d); await d.click('#dmfight'); await dmTab.sw(d, '#foeeach'); await d.click('#foeinit'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4);
  await d.fill('#dmi-' + p.cid, '2'); await d.press('#dmi-' + p.cid, 'Enter'); await sees(d, await rows(d));
  const pr = (await init(p, 20)).j.total; await init(c, 30); await init(q, 50); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 7);
  ok('(Pip\'s roll replaced the 2 that the DM typed)', await settled(async () => await num(d, pip) === String(pr)), await num(d, pip));
  // the rat's number was rolled behind the screen (as the server has it then: s, no number); the wolf goes down
  const f0 = await fight(), dead = JSON.parse(JSON.stringify(f0.data)); dead.copies.find(x => x.id === 'wolf1').hp = 0;
  await call(d, '/api/foes/fight', { table: tid, fight: dead, v: f0.v }); await d.reload(); await d.waitForSelector('.foerow'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li.down').length === 1);
  for (let i = 0; i < 30; i++) { if (/3/.test(await round(d)) && (await rows(d)).includes('Ogre*')) break; await d.click('#dmnext'); }
  const before = await rows(d); ok('round 3, the ogre\'s turn, the wolf is down', /Round 3/.test(await round(d)) && before.includes('Ogre*') && before.includes('Wolf-') && before.length === 7, before);
  await settled(async () => { const o = (await fight()).turns_dm; return o && o.round === 3 && o.list[o.cur].n === 'Ogre'; });
  const o0 = (await fight()), od = o0.turns_dm; od.list.forEach(x => { if (x.n === 'Rat') { x.t = null; x.s = true; } }); await admin('/api/collections/foe_fights/records/' + o0.id, { turns_dm: od });

  // ── a week's break: the DM's laptop was closed in the middle of the fight, the other screens too ──
  const laptop = await d.context().storageState(); await d.goto('about:blank');
  ok('a week later the clean-up has ended the fight for the players', await week());
  await call(q, '/api/tables/leave', { table: tid, character: q.cid }); const gone = await settled(async () => !JSON.stringify((await fight()).turns_dm).includes(q.cid));
  ok('a player left the table during the break: out of the paused order too', gone, (await fight()).turns_dm);
  const l = await page(laptop, { width: 1280, height: 900 }); await open(l); const stale = await l.evaluate(t => JSON.parse(localStorage.getItem('dm-turns-' + t) || 'null'), tid);
  ok('the laptop opens: the button, and nothing came back by itself', await until(l, () => !!document.querySelector('#dmgoon') && !!document.querySelector('#dmfight') && !document.querySelector('#dmend')) && !await turns() && /stopped in round 3/.test(await l.textContent('#dmturns')) && await l.textContent('#dmgoon') === 'Go on with the last fight', [stale, await turns(), await l.textContent('#dmturns')]);
  await l.screenshot({ path: watch.shot('fightgoeson-button-1280.png') });
  for (const [w, scheme] of [[320, 'light'], [375, 'light'], [390, 'light'], [390, 'dark']]) { await l.setViewportSize({ width: w, height: 844 }); await l.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' }); await l.locator('#dmturns').scrollIntoViewIfNeeded();
    ok('…at ' + w + ' px ' + scheme + ': nothing sticks out, and the two buttons share a row or an edge', await l.evaluate(() => { const c = document.querySelector('#dmturns').getBoundingClientRect(); return [...document.querySelectorAll('#dmturns button')].every(n => { const r = n.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right && r.height >= 40 && n.scrollWidth <= n.clientWidth + 1; }) && document.documentElement.scrollWidth <= innerWidth; })
      && await l.evaluate(w => { const g = document.querySelector('#dmgoon').getBoundingClientRect(), n = document.querySelector('#dmfight').getBoundingClientRect(); return w < 375 ? Math.abs(g.right - n.right) < 1 : Math.abs(g.top - n.top) < 1; }, w));
    await l.locator('#dmturns').screenshot({ path: watch.shot('fightgoeson-button-' + w + '-' + scheme + '.png') }); }
  await l.setViewportSize({ width: 1280, height: 900 }); await l.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await open(c); ok('the co-DM has the button as well', await until(c, () => !!document.querySelector('#dmgoon')));
  ok('…Go on is the main button, on the right; New fight isn\'t', await l.evaluate(() => { const g = document.querySelector('#dmgoon'), n = document.querySelector('#dmfight'); return g.classList.contains('primary') && !n.classList.contains('primary') && g.getBoundingClientRect().right > n.getBoundingClientRect().right; }));
  // everybody down: that fight is done, so there is only New fight; one heals: the button is back
  const hp = async n => { const f = await fight(), x = JSON.parse(JSON.stringify(f.data)); x.copies.forEach(k => { if (k.id !== 'wolf1') k.hp = n; }); await call(c, '/api/foes/fight', { table: tid, fight: x, v: f.v }); };
  await hp(0); ok('all enemies down: no Go on, New fight is the main button', await until(l, () => !document.querySelector('#dmgoon') && document.querySelector('#dmfight').classList.contains('primary')));
  // a boss that the DM typed in by name has no row in the list of enemies, and still stands
  const boss = async on => { const f = await fight(), o = f.turns_dm; o.list = o.list.filter(x => x.k !== 'm:dragon').concat(on ? [{ k: 'm:dragon', n: 'Dragon', t: 1 }] : []); await admin('/api/collections/foe_fights/records/' + f.id, { turns_dm: o }); await open(l); };
  await boss(true); ok('…a boss typed in by name still stands: the button is there', await until(l, () => !!document.querySelector('#dmgoon'))); await boss(false);
  await hp(40); ok('…one is up again: the button is back', await until(l, () => !!document.querySelector('#dmgoon')));
  // an enemy taken out while the fight is paused
  await l.click('[data-foe="assa1"]'); await l.click('[data-foeremove="assa1"]'); await l.click('[data-foeaskyes="assa1"]'); await settled(async () => !(await fight()).data.copies.some(x => x.id === 'assa1'));

  // ── Go on ──
  const want = before.filter(x => !/^(Assassin|Wolf)/.test(x) && x !== left);   // (the order never holds who is down)
  await l.click('#dmgoon'); ok('Go on with the last fight: the same order, round and turn, without the assassin, the dead wolf and who left', await sees(l, want) && /Round 3/.test(await round(l)), [want, await rows(l), await round(l)]);
  ok('…Pip\'s number is the one that counted last, not the typed 2', await num(l, pip) === String(pr), [pr, await num(l, pip)]);
  ok('…the rat rolled behind the screen: its place, and no made-up number', /\?$/.test(await num(l, 'Rat')) && !/\d/.test(await num(l, 'Rat')), await num(l, 'Rat'));
  ok('the co-DM\'s screen: the same, by itself', await sees(c, want) && /Round 3/.test(await round(c)) && /\?$/.test(await num(c, 'Rat')) && await num(c, pip) === String(pr), [await rows(c), await round(c)]);
  ok('the players: round 3, the ogre\'s turn', await settled(async () => { const v = await turns(); return v && v.round === 3 && v.list[v.cur].n === 'Ogre'; }), await turns());
  await p.reload(); await p.waitForSelector('#turnstrip .turnbar'); await p.click('#turnstrip .turnbar');
  ok('Pip\'s sheet: the ogre\'s turn, and no word of the assassin', await until(p, () => /Ogre’s turn/.test(document.querySelector('#turnstrip').textContent)) && !/Assassin/.test(await p.evaluate(() => document.querySelector('#turnstrip').textContent + (document.querySelector('#turnlist') || {}).textContent)), await p.evaluate(() => (document.querySelector('#turnlist') || {}).textContent));
  const m = await page(laptop, { width: 1280, height: 900 }); await m.goto(B + '/board/' + tid); ok('the map: round 3, the ogre\'s turn', await until(m, () => /Round 3, Ogre’s turn/.test((document.querySelector('#bturnbar .btbround') || {}).textContent || ''), null, 20000));
  await l.screenshot({ path: watch.shot('fightgoeson-on-1280.png') }); await c.locator('#dmturns').screenshot({ path: watch.shot('fightgoeson-on-390.png') }); await p.screenshot({ path: watch.shot('fightgoeson-sheet-390.png') });
  for (const x of [l, c]) { await x.reload(); await x.waitForSelector('.foerow'); ok('…the same after a reload', await sees(x, want) && /Round 3/.test(await round(x)), [await rows(x), await round(x)]); }

  // ── the fight is a normal one again ──
  let shared = 0; const hit = async x => { const r = await call(x, '/api/roll', Object.assign({ table: tid, dice: [{ n: 1, s: 20 }], mod: 5, label: 'Longsword', kind: 'attack', to: 'table' }, x.cid ? { character: x.cid } : {})); if (r.j && r.j.shared) shared++; };
  for (let i = 0; i < 12; i++) await Promise.all([hit(p), hit(c), hit(l)]);
  ok('31 rolls later it is still whole', shared >= 31 && await sees(l, want) && await sees(c, want), [shared, await rows(l)]);
  const n2 = (await init(p, 50)).j.total; ok('Pip rolls again: the new number counts, first in the order', n2 > 50 && await settled(async () => await num(l, pip) === String(n2) && await num(c, pip) === String(n2) && (await rows(l))[0] === pip), [n2, await rows(l)]);
  await c.click('#dmnext'); ok('the co-DM presses Next turn: the DM\'s screen follows, every row still there', await settled(async () => { const [x, y] = [await rows(l), await rows(c)]; return x.join() === y.join() && x.length === want.length && !x.includes('Ogre*'); }), [await rows(l), await rows(c)]);
  const now = await rows(l); await l.click('#dmend'); await until(l, () => !!document.querySelector('#dmundo')); ok('End fight: no Go on beside it, here and on the co-DM\'s screen', !await l.$('#dmgoon') && await until(c, () => !document.querySelector('#dmend')) && !await c.$('#dmgoon'));
  await l.click('#dmundo'); ok('Undo: the whole order is back', await sees(l, now) && await sees(c, now), [now, await rows(l), await rows(c)]);

  // ── a second break ──
  await settled(async () => { const v = await turns(); return v && v.since; }); await week();
  ok('a second break, with DM Tools open: it ends here, and the button comes', await until(l, () => !!document.querySelector('#dmgoon') && !document.querySelector('#dmend')));
  await l.click('#dmgoon'); ok('…and a second press brings it back, with Pip\'s newest number', await sees(l, now) && await sees(c, now) && await num(l, pip) === String(n2), [now, await rows(l), await rows(c)]);

  // ── a Go on pressed without a connection, on a laptop that is then closed; the co-DM plays on; another break ──
  await settled(async () => await turns()); await week(); await until(l, () => !!document.querySelector('#dmgoon')); await l.route('**/api/tables/turns', r => r.abort()); await l.click('#dmgoon'); await until(l, () => !!document.querySelector('#dmend')); await l.goto('about:blank'); await l.unroute('**/api/tables/turns');
  await until(c, () => !!document.querySelector('#dmgoon')); await c.click('#dmgoon'); await settled(async () => await turns()); const r0 = (await turns()).round;
  for (let i = 0; i < 12 && (await turns()).round === r0; i++) { const a = (await turns()).at; await c.click('#dmnext'); await settled(async () => (await turns()).at !== a); }
  await week(); const kept = (await fight()).turns_dm; await open(l);
  ok('the laptop opens after that: its old press brings nothing back, and the newer order stays', await until(l, () => !!document.querySelector('#dmgoon') && !document.querySelector('#dmend')) && !await turns() && kept.round === r0 + 1 && JSON.stringify((await fight()).turns_dm) === JSON.stringify(kept), [r0, kept.round, await turns()]);
  await l.click('#dmgoon'); ok('…and a press now gives that order', await settled(async () => { const v = await turns(); return v && v.round === kept.round; }));
  // the same press, over an hour old, with nobody else at the table since
  await week(); await until(l, () => !!document.querySelector('#dmgoon')); await l.route('**/api/tables/turns', r => r.abort()); await l.click('#dmgoon'); await until(l, () => !!document.querySelector('#dmend'));
  await l.evaluate(t => { const k = 'dm-turns-' + t, o = JSON.parse(localStorage.getItem(k)); o.at -= 2 * 3600000; localStorage.setItem(k, JSON.stringify(o)); }, tid); await l.goto('about:blank'); await l.unroute('**/api/tables/turns'); await open(l);
  ok('a Go on that waited for over an hour: the button again', await until(l, () => !!document.querySelector('#dmgoon')) && !await turns(), await turns()); await l.click('#dmgoon'); await settled(async () => await turns());

  // ── the same old press, and since then a whole new fight of the co-DM that is paused now ──
  await week(); await until(l, () => !!document.querySelector('#dmgoon')); await l.route('**/api/tables/turns', r => r.abort()); await l.click('#dmgoon'); await until(l, () => !!document.querySelector('#dmend')); await l.goto('about:blank'); await l.unroute('**/api/tables/turns');
  await until(c, () => !!document.querySelector('#dmgoon')); await c.click('#dmfight'); await settled(async () => await turns()); await init(p, 5); await init(c, 5); await until(c, () => document.querySelectorAll('#dmturns .dmturnl li').length >= 2); await settled(async () => ((await fight()).turns_dm || { list: [] }).list.length >= 2);
  await week(); const newer = (await fight()).turns_dm; await open(l);
  ok('an old Go on, and since then another fight that is paused now: the old one doesn\'t come back, the newer one stays', await until(l, () => !!document.querySelector('#dmgoon') && !document.querySelector('#dmend')) && !await turns() && JSON.stringify((await fight()).turns_dm) === JSON.stringify(newer), [newer, await turns()]);
  await l.click('#dmgoon'); ok('…and the button gives the newer one', await settled(async () => { const v = await turns(); return v && v.since === newer.since; }), await turns());

  // ── New fight wins ──
  await week(); await until(c, () => !!document.querySelector('#dmgoon')); await c.goto('about:blank'); const fresh = await page({ cookies: [], origins: laptop.origins.map(o => Object.assign({}, o, { localStorage: o.localStorage.filter(x => !/^dm-/.test(x.name)) })) }, { width: 1280, height: 900 });
  await open(fresh); await until(fresh, () => !!document.querySelector('#dmgoon')); await until(l, () => !!document.querySelector('#dmgoon'));
  await fresh.route('**/api/tables/turns', r => r.abort()); await fresh.click('#dmfight'); await l.click('#dmgoon'); await settled(async () => await turns()); const old = (await turns()).since; await fresh.unroute('**/api/tables/turns'); await fresh.evaluate(() => dispatchEvent(new Event('online')));
  ok('New fight on a new device, pressed without a connection while the DM goes on: the new fight wins, and it is empty', await settled(async () => { const v = await turns(); return v && v.since !== old && !v.list.length; }) && await until(l, () => !document.querySelector('#dmturns .dmturnl li')), [old, await turns(), await rows(l)]);
  // a new device on a slow line: New fight is tapped before the paused fight has been read
  await c.goto(B + '/dm.html?table=' + tid + '#combat'); await init(p, 5); await settled(async () => ((await fight()).turns_dm || { list: [] }).list.length >= 1);
  await week(); const was = (await fight()).turns_dm.since; for (const x of [l, c, fresh]) await x.goto('about:blank');
  const slow = await page({ cookies: [], origins: laptop.origins.map(o => Object.assign({}, o, { localStorage: o.localStorage.filter(x => !/^dm-/.test(x.name)) })) }, { width: 1280, height: 900 }); let read = null; await slow.route('**/api/tables/turns/dm*', async r => { await new Promise(go => { read = go; }); await r.continue().catch(() => {}); });
  await open(slow); await settled(async () => read); const noBtn = !await slow.$('#dmgoon'); await slow.click('#dmfight');
  ok('New fight tapped before the paused fight is read: it is taken', noBtn && await settled(async () => { const v = await turns(); return v && v.since !== was; }), [noBtn, await turns()]);
  read(); await slow.waitForTimeout(800); ok('…and the late answer brings no button and changes nothing', !await slow.$('#dmgoon') && !!await slow.$('#dmend') && (await turns()).since !== was);
  ok('no errors on the pages', !all.some(x => x.errs.length), all.map(x => x.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
