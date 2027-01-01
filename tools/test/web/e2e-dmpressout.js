// What a DM pressed goes out, also after "← All campaigns" (#1262, #1264, #1265; web/dm.js turnsLeave, web/dm-journal.js,
// web/dm-foes-fight.js). A DM on a laptop with two quick campaigns and Pip's phone at the first one's table:
//   • End fight that the server didn't take, then the list: the phone's fight goes, and the card says so;
//   • Next turn twice on a slow line, then the list or the other campaign: both count, in the campaign they were pressed in;
//   • a turn moved elsewhere meanwhile stays; nothing pressed: nothing goes out; a second tab's Undo or New fight stays;
//   • a look back while presses are on their way never turns the turn back; a press kept for hours revives no cleared fight;
//   • a server that is away for longer, with a look back in the campaign meanwhile;
//   • a half-written journal note stays in its campaign, also when Inscribe answers late; a reload asks;
//   • "Roll each" left halfway: every enemy still rolls once, a Hidden one too.
// Run: bash tools/verify.sh e2e-dmpressout
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), calm = { reducedMotion: 'reduce' };
  try {
    const p = await watch.make(b, 'pop' + t + '@example.test', { width: 390, height: 844 }, true, calm); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
    const d = await watch.make(b, 'pod' + t + '@example.test', { width: 1280, height: 900 }, false, calm);
    const code = await watch.codeTable(d, 'The salt road'), A = await watch.joinCode(p, code), Z = (await call(d, '/api/tables', { name: 'The other table', dm: true })).j.table.id;
    const srv = async id => (await call(d, '/api/collections/tables/records/' + id)).j.turns || {};
    const list = () => d.waitForSelector('#dmlisth'), home = async () => { await watch.toList(d); await list(); };
    const open = async (id, tab = 'combat') => { await d.click('#dmgo-' + id); await d.waitForSelector('.dmtabs'); await dmTab(d, tab); };
    const onServer = async (id, test, ms = 15000) => { const end = Date.now() + ms; let v; do { v = await srv(id); if (test(v)) return true; await d.waitForTimeout(300); } while (Date.now() < end); return false; };
    const poll = async f => { for (let i = 0; i < 30; i++) { if (await f()) return true; await d.waitForTimeout(300); } return false; };
    const sent = []; d.on('request', r => { if (r.method() === 'POST' && /\/api\/tables\/turns$/.test(r.url())) sent.push(r.postDataJSON()); });
    const rest = async () => { await until(d, () => !/Not sent yet/.test(document.querySelector('#dmturns').textContent)); await d.waitForTimeout(1500); };   // (the enemies' save and the order after it are out)

    // ── a fight in the first campaign: three goblins, each its own row ──
    await watch.openTable(d, 'combat', A); await d.click('#foenew'); await d.fill('#foename', 'Goblin'); await d.fill('#foehp', '20'); await d.click('#foesave');
    for (let i = 0; i < 3; i++) await d.click('[data-foeadd]');
    await until(d, () => document.querySelectorAll('.foerow').length === 3); await d.click('#dmfight');
    if (await d.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(d, '#foeeach');

    // ── Roll initiative, left during the second roll ──
    let rolls = []; d.on('request', r => { if (r.method() === 'POST' && /\/api\/roll$/.test(r.url())) rolls.push(r.postDataJSON().label); });
    await d.route('**/api/roll', async r => { await new Promise(z => setTimeout(z, 600)); await r.continue(); });
    await d.click('#foeinit'); for (let i = 0; i < 100 && rolls.length < 2; i++) await d.waitForTimeout(20);
    await home(); await d.waitForTimeout(2500); ok('Roll initiative left during the second roll: the third doesn\'t roll from the list', rolls.length === 2, rolls);
    await d.unroute('**/api/roll'); await open(A); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 2); await d.click('#foeinit');
    ok('…back in the campaign the third rolls, and nobody twice', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3) && rolls.length === 3 && new Set(rolls).size === 3, rolls); await rest();
    const names = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmtnn')].map(n => n.textContent.trim())); ok('…three rows, each with its own enemy', new Set(names).size === 3 && !(await d.$('#foeinit:not([disabled])')), names);

    // ── nothing pressed: nothing goes out from the list ──
    let n = sent.length; await home(); await d.waitForTimeout(2000); ok('nothing pressed: no order goes out from the list', sent.length === n, sent.slice(n)); await open(A); await rest();

    // ── Next turn twice on a slow line, then the list ──
    const slow = () => d.route('**/api/tables/turns', async r => { await new Promise(z => setTimeout(z, 1500)); await r.continue(); });
    const steps = v => (v.round - 1) * 3 + v.cur; let was = steps(await srv(A));
    await slow(); await d.click('#dmnext'); await d.click('#dmnext'); await home();
    ok('Next turn twice on a slow line, then the list: the server is two turns on', await onServer(A, v => steps(v) === was + 2), [was, await srv(A)]);
    await d.waitForTimeout(3500); ok('…two, and not more', steps(await srv(A)) === was + 2, await srv(A));

    // ── the same, then the other campaign ──
    await open(A); await rest(); was = steps(await srv(A)); n = sent.length; await d.click('#dmnext'); await d.click('#dmnext'); await watch.toTable(d, Z); await d.waitForSelector('.dmtabs');
    ok('…then the other campaign: both count in the first one', await onServer(A, v => steps(v) === was + 2), [was, await srv(A)]);
    ok('…and nothing lands in the other one', !(await srv(Z)).since && sent.slice(n).every(x => x.table === A), sent.slice(n).map(x => x.table)); await d.unroute('**/api/tables/turns');
    await home(); await open(A); await rest(); ok('…back in it: the same turn on the DM\'s screen', steps(await srv(A)) === was + 2 && await until(d, ([i, r]) => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(l => l.classList.contains('on')) === i && document.querySelector('#dmturns').textContent.includes('Round ' + r), [(was + 2) % 3, Math.floor((was + 2) / 3) + 1]));

    // ── a look back in the campaign while the presses are on their way: the turn never jumps back ──
    // (the server names a seat's fields in any order: turned round at every other read here)
    let flip = 0; await d.route('**/api/tables', async r => { const a = await r.fetch(), j = await a.json(); if (flip++ % 2) j.tables.forEach(x => { x.members = (x.members || []).map(m => Object.fromEntries(Object.entries(m).reverse())); }); await r.fulfill({ response: a, json: j }); });
    for (const [ms, back] of [[1500, 1700], [1500, 2300], [4000, 4700]]) {
      was = steps(await srv(A)); await d.route('**/api/tables/turns', async r => { await new Promise(z => setTimeout(z, ms)); await r.continue(); });
      await d.click('#dmnext'); await d.click('#dmnext'); await home(); await d.waitForTimeout(back); await open(A); await d.waitForTimeout(ms * 3 + 2000); const end = steps(await srv(A)), lit = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(l => l.classList.contains('on')));
      ok('Next turn twice, the list, and back after ' + back + ' ms (' + ms + ' ms an answer): two turns on, on the server and here', end === was + 2 && lit === (was + 2) % 3, [was, end, lit]); await d.unroute('**/api/tables/turns'); await rest();
    }

    await d.unroute('**/api/tables');

    // ── a press in the second campaign while the first one's is still on its way ──
    was = steps(await srv(A)); await d.route('**/api/tables/turns', async r => { if (r.request().postDataJSON().table === A) await new Promise(z => setTimeout(z, 7000)); await r.continue(); });
    await d.click('#dmnext'); await watch.toTable(d, Z); await d.waitForSelector('.dmtabs'); await dmTab(d, 'combat'); await d.waitForTimeout(1500); await d.click('#dmfight'); await home();
    ok('New fight in the second campaign while the first one\'s turn is still on its way, then the list: both go out', await onServer(Z, v => v.since > 0) && await onServer(A, v => steps(v) === was + 1), [await srv(Z), was, await srv(A)]); await d.unroute('**/api/tables/turns');
    await open(A); await rest();

    // ── the same with Next turn, the second campaign (its fight running) not opened yet since the page was loaded ──
    await call(d, '/api/roll', { table: Z, dice: [{ n: 1, s: 20 }], mod: 0, label: 'Initiative Ogre', to: 'table' }); await call(d, '/api/roll', { table: Z, dice: [{ n: 1, s: 20 }], mod: 0, label: 'Initiative Boss', to: 'table' });
    await home(); await open(Z); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 2); await rest(); await home(); await open(A); await rest(); await d.reload(); await d.waitForSelector('.dmtabs'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3); await rest();
    was = steps(await srv(A)); const wasZ = await srv(Z), two = v => (v.round - 1) * 2 + v.cur; await d.route('**/api/tables/turns', async r => { if (r.request().postDataJSON().table === A) await new Promise(z => setTimeout(z, 7000)); await r.continue(); });
    await d.click('#dmnext'); await watch.toTable(d, Z); await d.waitForSelector('.dmtabs'); await dmTab(d, 'combat'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 2); await d.waitForTimeout(1000); await d.click('#dmnext'); await d.waitForTimeout(300); await home();
    ok('Next turn in both: both go out', await onServer(Z, v => two(v) === two(wasZ) + 1) && await onServer(A, v => steps(v) === was + 1), [wasZ, await srv(Z), was, await srv(A)]); await d.unroute('**/api/tables/turns');
    await open(Z); await rest(); ok('…and the second one still shows it', two(await srv(Z)) === two(wasZ) + 1 && await until(d, i => [...document.querySelectorAll('#dmturns .dmturnl li')].findIndex(l => l.classList.contains('on')) === i, (two(wasZ) + 1) % 2)); await home(); await open(A); await rest();

    // ── a laptop that slept on the list: the fight the server cleared meanwhile doesn't come back ──
    await d.route('**/api/tables/turns', r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"busy"}' })); await d.click('#dmnext'); await until(d, () => /Not sent yet/.test(document.querySelector('#dmturns').textContent)); await home();
    await d.evaluate(() => { const now = Date.now; window.__now = now; Date.now = () => now() + 7 * 3600000; }); const T0 = await srv(A);
    await fetch(watch.B + '/api/collections/tables/records/' + A, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: await watch.su(watch.B) }, body: JSON.stringify({ turns: null }) });
    await d.unroute('**/api/tables/turns'); await d.waitForTimeout(12000); ok('a press kept for hours doesn\'t bring back a fight that the server cleared', !!T0.since && !(await srv(A)).since, await srv(A)); await d.evaluate(() => { Date.now = window.__now; });
    await open(A); await until(d, () => !!document.querySelector('#dmfight,#dmend')); if (await d.$('#dmend')) { await d.click('#dmend'); await rest(); } await d.click('#dmfight'); await rest(); await d.click('#foeinit'); await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3); await rest();

    // ── the server is busy, and the turn is moved elsewhere meanwhile ──
    const busy = () => d.route('**/api/tables/turns', r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"busy"}' }));
    await busy(); await d.click('#dmnext'); await until(d, () => /Not sent yet/.test(document.querySelector('#dmturns').textContent)); await home();
    const v0 = await srv(A), s1 = await call(d, '/api/tables/turns/step', { table: A, dir: 1, at: v0.at, since: v0.since, base: v0.at }), v1 = await srv(A); await d.unroute('**/api/tables/turns');
    if (steps(v1) !== steps(v0)) { await d.waitForTimeout(12000); ok('the turn moved on another screen meanwhile: that one stays', JSON.stringify(await srv(A)) === JSON.stringify(v1), [v1, await srv(A)]); } else ok('(the turn moves on the map)', false, s1);

    // ── End fight that didn't go out, then the list ──
    await open(A); await rest(); await p.reload(); await p.waitForSelector('#turnstrip .turnbar');
    await busy(); await d.click('#dmend'); await until(d, () => /Not sent yet/.test(document.querySelector('#dmturns').textContent)); await home();
    ok('(the card still says the fight runs)', /Fight running/.test(await d.textContent('.dmcamp:has(#dmgo-' + A + ')')));
    await d.waitForTimeout(22000); await d.evaluate(id => { document.getElementById('dmgo-' + id).click(); [...document.querySelectorAll('.dmall')].find(a => a.getClientRects().length).click(); }, A); await list();   // (busy for a while, and a look back in the campaign, shorter than its read)
    await d.unroute('**/api/tables/turns');
    ok('End fight that wasn\'t taken, then the list: the phone\'s fight goes within 15 seconds', await until(p, () => !document.querySelector('#turnstrip .turnbar'), null, 15000) && !(await srv(A)).since, await srv(A));
    ok('…and the card says so', await until(d, id => !/Fight running/.test(document.getElementById('dmgo-' + id).closest('.dmcamp').textContent), A));
    await open(A); await d.waitForTimeout(1500); ok('…opened again: no fight', !(await d.$('#dmend')) && !(await srv(A)).since);

    // ── two tabs: an End fight kept on the first one's list never ends the fight brought back on the second ──
    await d.click('#dmfight'); await onServer(A, v => v.since > 0); await rest(); const since = (await srv(A)).since;
    await busy(); await d.click('#dmend'); await until(d, () => /Not sent yet/.test(document.querySelector('#dmturns').textContent)); await home();
    const d2 = await d.context().newPage(); d2.errs = []; watch(d2, d2.errs); d2.setDefaultTimeout(20000); await watch.openTable(d2, 'combat', A);
    ok('the second tab sends the End fight itself', await onServer(A, v => !v.since)); const u = await d2.$('#dmundo');
    if (u) { await u.click(); ok('(Undo there)', await onServer(A, v => v.since === since)); } else { await d2.click('#dmfight'); ok('(a new fight there)', await onServer(A, v => v.since > since)); }
    const kept = (await srv(A)).since; await d.unroute('**/api/tables/turns'); await d.waitForTimeout(12000); ok('…and the first tab\'s, sent later, ends nothing', (await srv(A)).since === kept, await srv(A)); await d2.close();
    await open(A); await until(d, () => !!document.querySelector('#dmend')); await rest();

    // ── a second tab hits an enemy while the first one's roll is on its way: the hit counts once ──
    await d.click('#dmend'); await rest(); await d.click('#dmfight'); await rest(); rolls = []; let let2; const held = new Promise(z => { let2 = z; }), hp = async () => (await call(d, '/api/foes/fight?table=' + A)).j.fight.copies.map(c => c.hp).join();
    await d.route('**/api/roll', async r => { await held; await r.continue(); }); await d.click('#foeinit'); for (let i = 0; i < 250 && !rolls.length; i++) await d.waitForTimeout(20); await home();
    const d3 = await d.context().newPage(); d3.errs = []; watch(d3, d3.errs); d3.setDefaultTimeout(20000); await watch.openTable(d3, 'combat', A); await d3.click('.foerow .foehead'); await d3.fill('#foeamt', '5'); await d3.click('[data-foehurt]');
    ok('(a second tab hits one goblin for 5)', await poll(async () => await hp() === '15,20,20'), await hp()); await d3.close(); let2(); await d.waitForTimeout(4000); await d.unroute('**/api/roll');
    ok('…the first tab\'s late roll doesn\'t count it again', await hp() === '15,20,20', await hp()); await open(A); await until(d, () => document.querySelectorAll('.foerow').length === 3); await rest();

    // ── a Hidden enemy: linked to its row before its die is rolled, so a roll that never came must let go of it ──
    await d.click('#dmend'); await rest(); await d.click('#dmfight'); await rest();
    const foes = () => call(d, '/api/foes/fight?table=' + A).then(r => r.j), F0 = await foes(); await home();
    F0.fight.copies = F0.fight.copies.slice(0, 1).map(c => Object.assign(c, { vis: 'h' })); F0.fight.init = {}; ok('(one Hidden goblin)', (await call(d, '/api/foes/fight', { table: A, fight: F0.fight, v: F0.v })).s === 200);
    await open(A); await until(d, () => document.querySelectorAll('.foerow').length === 1); await rest(); rolls = [];
    await d.route('**/api/roll', async r => { await new Promise(z => setTimeout(z, 800)); await r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"busy"}' }); });
    await d.click('#foeinit'); for (let i = 0; i < 250 && !rolls.length; i++) await d.waitForTimeout(20); await home(); await d.waitForTimeout(2500); await d.unroute('**/api/roll');
    await open(A); ok('a Hidden enemy whose roll failed after the DM left can still roll', await until(d, () => !!document.querySelector('#foeinit:not([disabled])'))); await d.click('#foeinit');
    ok('…and does', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 1) && rolls.length === 2, rolls); await rest();

    // ── the journal ──
    await dmTab(d, 'party'); await d.waitForSelector('#dmjnew'); await d.fill('#dmjnew', 'The mayor lies'); await home(); await open(Z, 'party'); await d.waitForSelector('#dmjnew');
    ok('a half-written note doesn\'t come along to the other campaign', await d.inputValue('#dmjnew') === ''); await d.fill('#dmjnew', 'A note for here'); await home(); await open(A, 'party');
    ok('…it waits in its own', await d.inputValue('#dmjnew') === 'The mayor lies');
    let let1; const gate = new Promise(r => { let1 = r; }); await d.route('**/api/journal', async r => { if (r.request().postDataJSON().op !== 'add') return r.continue(); const a = await r.fetch(); await gate; await r.fulfill({ response: a }); });
    await d.click('#dmjadd'); await home(); await open(Z, 'party'); await d.waitForSelector('#dmjnew'); const got = d.waitForResponse(r => /\/api\/journal$/.test(r.url()) && r.request().postDataJSON().op === 'add'); let1(); await got; await d.waitForTimeout(300);
    ok('Inscribe that answers late: the other campaign\'s journal and text stay as they are', await d.inputValue('#dmjnew') === 'A note for here' && !/The mayor lies|Inscribed/.test(await d.textContent('#dmjournal')), await d.textContent('#dmjournal')); await d.unroute('**/api/journal');
    await home(); await open(A, 'party'); ok('…the note is in its own, the box empty', await until(d, () => /The mayor lies/.test((document.querySelector('#dmjournal .dmjlist') || {}).textContent || '')) && await d.inputValue('#dmjnew') === '');
    let adds = 0; await d.route('**/api/journal', async r => { if (r.request().postDataJSON().op === 'add' && r.request().postDataJSON().table === A) { adds++; await new Promise(z => setTimeout(z, 3000)); } await r.continue(); });
    await d.fill('#dmjnew', '\nOnly once'); await home(); await open(A, 'party'); await d.click('#dmjadd'); await home(); await open(Z, 'party'); await d.waitForSelector('#dmjnew'); await d.click('#dmjadd'); await until(d, () => /A note for here/.test((document.querySelector('#dmjournal .dmjlist') || {}).textContent || '')); await d.fill('#dmjnew', 'A note for here'); await home(); await open(A, 'party');
    ok('Inscribe is on its way in both campaigns: back in the first one it can\'t go twice', await d.$eval('#dmjadd', x => x.disabled) && adds === 1); await d.waitForTimeout(3500);
    ok('…a note that starts with an empty line: inscribed, the box empty', await d.inputValue('#dmjnew') === '' && (await call(d, '/api/journal', { table: A, op: 'list' })).j.items.filter(x => /Only once/.test(x.text)).length === 1); await d.unroute('**/api/journal');
    let asked = 0; d.on('dialog', x => { if (x.type() === 'beforeunload') asked++; x.accept().catch(() => {}); });
    await d.reload(); ok('a reload with a half-written note asks', asked === 1, asked); await d.waitForSelector('.dmtabs'); await d.reload(); await d.waitForSelector('.dmtabs'); ok('…and without one it doesn\'t', asked === 1, asked);

    ok('no errors on the pages', !d.errs.filter(x => !/503/.test(x)).length && !p.errs.length, [d.errs, p.errs]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
