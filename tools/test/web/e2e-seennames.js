// An enemy that rolled initiative while the players couldn't see it gets its name in their turn order once they do (#1188;
// server/pb_hooks/table_utils.js playersCopy and turnsAgain, board_utils.js shownAs). Why: in every fogged fight the map showed
// "Goblin 2" while the order said "A hidden figure" for it until the end. Played with DM Tools, the map and a player's
// phone: four goblins under fog and a Hidden assassin roll; the fog lifts from one goblin, then from all; the assassin is
// shown and hidden again; the last goblin in sight falls by a save while others lurk. Every answer and live message the phone gets on the way is
// read: no name, count or number of an enemy it can't see. DM Tools opened anew finds the same turn.
// Run: bash tools/verify.sh e2e-seennames.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, { ok, call, until } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now(), O = { extraHTTPHeaders: watch.OWN, reducedMotion: 'reduce' };
    const d = await watch.make(b, 'snd' + t + '@example.test', { width: 1280, height: 900 }, false, O), code = await watch.codeTable(d, 'In the dark');
    const p = await watch.make(b, 'snp' + t + '@example.test', { width: 390, height: 844 }, true, O); await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002'); const tid = await watch.joinCode(p, code);
    // everything the phone is told about this table's order
    await p.evaluate(tid => { window.told = []; window.SHEET.watchTable(tid, v => told.push(JSON.stringify(v))); }, tid);
    const told = async () => (await p.evaluate(() => told.splice(0).join('\n'))) + JSON.stringify((await call(p, '/api/tables')).j) + JSON.stringify((await call(p, '/api/collections/tables/records/' + tid)).j) + JSON.stringify((await call(p, '/api/board/open', { table: tid })).j);
    const m = await d.context().newPage(); m.setDefaultTimeout(30000); m.errs = []; watch(m, m.errs); await m.goto(B + '/board/' + tid); await m.waitForFunction(() => document.body.classList.contains('ready'));
    const png = Buffer.from(await m.evaluate(() => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1000; c.getContext('2d').fillRect(0, 0, 2000, 1000); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await m.setInputFiles('#bfile', { name: 'cave.png', mimeType: 'image/png', buffer: png }); await m.waitForSelector('#bmaps img', { state: 'attached' }); const map = await m.evaluate(() => document.querySelector('#bmaps img').dataset.id); await m.close();
    const ty = (id, name) => ({ id, name, ac: 13, hp: 7, ib: 0, atk: [], u: 1000 }), copy = (id, ty, name, vis) => Object.assign({ id, t: ty, name, max: 7, hp: 7, cond: [], lu: 0, sp: [] }, vis ? { vis } : {});
    await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1: ty('gob1', 'Goblin'), ass1: ty('ass1', 'Assassin') }, num: { gob1: 4, ass1: 1 }, init: {}, lair: false, copies: [1, 2, 3, 4].map(i => copy('gobc' + i, 'gob1', 'Goblin ' + i)).concat(copy('assc1', 'ass1', 'Assassin', 'h')) } });
    ok('(the goblins stand on the map)', (await call(d, '/api/board/layout', { table: tid, place: [1, 2, 3, 4].map(i => ({ k: 'f', id: 'gobc' + i, x: i * 4, y: 4, sz: 1, sp: 6 })) })).s === 200);
    const fog = v => call(d, '/api/board/fog', { table: tid, fog: { [map]: v } }); await fog('*');
    // the fog as cells: cleared left of column n of the map's own cells
    const part = async px => { const f = await d.evaluate(([px]) => { const W = 2000, H = 1000, c = Math.max(1, Math.ceil(W / window.CELLS)), w = Math.ceil(W / c), h = Math.ceil(H / c), k = Math.floor(px / c), runs = []; for (let y = 0; y < h; y++) runs.push(k, w - k); return runs.map(n => n.toString(36)).join('.'); }, [px]); return fog(f); };
    await d.addInitScript(n => { window.CELLS = n; }, +/FOG_CELLS = (\d+)/.exec(require('fs').readFileSync(require('path').join(__dirname, '../../../web/board.js'), 'utf8'))[1]);
    await d.goto(B + '/dm?table=' + tid); await d.waitForSelector('.dmtable', { state: 'attached' }); await dmTab(d, 'combat'); await d.click('#dmfight'); await d.waitForSelector('#foeinit'); await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm'));
    await d.click('#foeinit'); ok('(all rolled: Pip, the goblins, the assassin)', await until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, 20000), await d.innerText('#dmturns'));
    const saved = () => until(d, () => !Object.values((JSON.parse(localStorage.getItem('dm-foes-sync') || '{}')).f || {}).some(f => f.dirty)); await saved(); await watch.still(d);
    const list = async () => ((await call(p, '/api/collections/tables/records/' + tid)).j.turns || { list: [] }).list;
    const has = async (want, ms) => { for (const end = Date.now() + (ms || 2500); Date.now() < end; await p.waitForTimeout(100)) if ((await list()).some(x => x.n === want)) return true; return false; };
    const gone = async want => { for (const end = Date.now() + 2500; Date.now() < end; await p.waitForTimeout(100)) if (!(await list()).some(x => x.n === want)) return true; return false; };
    const strip = async re => { await p.evaluate(() => { if (!TR.open) trToggle(); }); return until(p, s => new RegExp(s).test((document.querySelector('#turnstrip') || {}).innerText || ''), re, 3000); };
    let said = await told(); ok('all unseen: the phone was told nothing of them', !/Goblin|Assassin/.test(said), (said.match(/.{60}(Goblin|Assassin).{40}/) || [])[0]);
    ok('(the fog lifts from one)', (await part(650)).s === 200); ok('one goblin in the light: its row has its name within 2 seconds', await has('Goblin 1') && await strip('Goblin 1'), await list());
    said = await told(); ok('…without a number, and nothing of the other three or the assassin', (await list()).find(x => x.n === 'Goblin 1').t === null && !/Goblin [234]|×|Hidden\)|Assassin/.test(said), (said.match(/.{60}(Goblin [234]|×|Assassin).{40}/) || [])[0]);
    // the one in sight falls (DM Tools' own save), the others lurk
    const fight = async f => { const r = (await call(d, '/api/foes/fight?table=' + tid)).j.fight; f(r); return call(d, '/api/foes/fight', { table: tid, fight: r }); };
    await d.goto('about:blank');   // DM Tools closed: from here on the server does it alone
    await d.goto(B + '/legal'); await fight(r => { r.copies[0].hp = 0; }); ok('the only one in sight falls while others lurk: no row tells of them', await gone('Goblin 1') && !(await list()).some(x => /Goblin/.test(x.n)), await list());
    await fight(r => { r.copies[0].hp = 7; }); await has('Goblin 1');   // up again; now it falls by a hit from the table (a table screen's: the same road as a player's)
    const J = (path, body, tk) => d.evaluate(async ([path, body, tk]) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json() }; }, [path, body, tk || '']);
    const w = (await J('/api/board/join', { code: (await call(d, '/api/board/link', { table: tid })).j.code })).j.wait, scr = (await call(d, '/api/board/link/status', { table: tid })).j.links[0].waiting[0].id; await call(d, '/api/board/link/allow', { table: tid, screen: scr, ok: true });
    const hit = await J('/api/board/foehp', { table: tid, id: 'gobc1', delta: 7 }, (await J('/api/board/join/wait', { wait: w })).j.token); ok('…the same when a hit from the table fells it', hit.s === 200 && !(await list()).some(x => /Goblin/.test(x.n)), [hit, await list()]);
    await fight(r => { r.copies[0].hp = 7; }); await fog(''); ok('all in the light: "Goblin", without how many', await has('Goblin'), await list());
    await fight(r => { delete r.copies[4].vis; }); ok('the assassin shown, DM Tools closed: its name', await has('Assassin'), await list());
    await fight(r => { r.copies[4].vis = 'h'; }); ok('…hidden again: gone in that save', !(await list()).some(x => x.n === 'Assassin'), await list());
    await fog('*'); ok('the fog back over all: no goblin in the order', !(await list()).some(x => /Goblin/.test(x.n)), await list()); await fog(''); await has('Goblin');
    // New fight empties the links before its order is in: nobody comes back
    const before = JSON.stringify(await list()); await fight(r => { r.init = {}; }); ok('the links gone, the order still the old one: no row comes back', (await list()).length <= JSON.parse(before).length && !(await list()).some(x => x.n === 'Assassin'), [before, await list()]);
    // DM Tools on another device takes the fight on: the same turn
    const cur = (await call(d, '/api/tables/turns/dm?table=' + tid)).j.key; const e = await (await b.newContext(Object.assign({ viewport: { width: 1024, height: 768 }, locale: 'en-GB', storageState: { cookies: [], origins: [{ origin: B, localStorage: [{ name: 'pocketbase_auth', value: await d.evaluate(() => localStorage.getItem('pocketbase_auth')) }] }] } }, O))).newPage(); e.errs = []; watch(e, e.errs);
    await e.goto(B + '/dm?table=' + tid); await e.waitForSelector('.dmtable', { state: 'attached' }); await dmTab(e, 'combat');
    ok('DM Tools on another device has all three rows and the same turn', await until(e, () => document.querySelectorAll('#dmturns .dmturnl li').length === 3 && !!document.querySelector('#dmturns li.on')) && (await call(d, '/api/tables/turns/dm?table=' + tid)).j.key === cur, await e.innerText('#dmturns'));
    for (const x of [d, p, e]) ok('no page errors', !x.errs.length, x.errs);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL the test stopped: ' + e.stack.split('\n').filter((l, i) => !i || /seennames/.test(l)).join(' ')); process.exit(1); });
