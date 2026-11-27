// A character added and seated at once shows on the board with its real HP and AC (#362; server/char_keep.go keepStored,
// pb_hooks/ddb.pb.js claim routes, board_hooks.js seatOf).
// Why: once in a test run, Pip's record kept `data: {}` after the sheet had shown and saved, so the board and the DM
// screen's Overview showed "1 of 1 HP" with no AC until the sheet changed again. The sheet's first open sends its data
// save and the "Verify to join" card's code request together (Pip is in a D&D Beyond campaign, so the card shows), and
// the code request saved the record as it read it, data {}. This test does what a player does: Add on the home page,
// the sheet opens, and the player joins the DM's table straight away (no waiting for anything). Then:
//   • the DM's board (POST /api/board/open, the DM's party summary; the Overview reads the same) has Pip seated with
//     the sheet's own numbers: 34 of 45 HP, never 1 of 1, and the AC (13) from the sheet's model
//   • the stored record holds the sheet, and the code the card was given is still the stored one
// Expected numbers from the sheet's own model (dist/pb_hooks/sheet_model.js on compact() of the fixture).
// Run: node tools/test/web/e2e-seatdata.js [server URL], or bash tools/verify.sh e2e-seatdata.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), path = require('path');
const B = process.argv[2] || 'http://127.0.0.1:8090', ROOT = path.join(__dirname, '..', '..', '..');
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const M = new Function('PACK', 'CLASS_MODULES', 'DATA_V', fs.readFileSync(ROOT + '/src/engine/01-model.js', 'utf8') + '\nreturn {compact};')({}, undefined, 0);
  const j = JSON.parse(fs.readFileSync(ROOT + '/tools/test/fixtures/ddb/900000002.json', 'utf8'));
  const D = require(ROOT + '/dist/pb_hooks/sheet_model.js').derive(M.compact(j.data || j)), want = { max: +D.hpMax, hp: +D.hpCur, ac: +D.ac };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), su = await watch.su(B);
  const make = async (email, view) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-GB' });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const call = async (p, url, body) => p.evaluate(async ([url, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [url, body]);

  const d = await make('sdd' + t + '@example.test', { width: 1280, height: 900 });
  const tb = await call(d, '/api/tables', { name: 'Seat data night', dm: true });
  ok('the DM makes a table', tb.s === 200 && tb.j.code, tb);

  // the player: Add Pip on the home page, the sheet opens (its first save and the Verify card's code request go out),
  // and the player joins at once
  const p = await make('sdp' + t + '@example.test', { width: 390, height: 844 });
  const claims = []; p.on('response', r => { if (/\/api\/claim\/[a-z0-9]+$/.test(new URL(r.url()).pathname)) r.json().then(x => claims.push(x.code)).catch(() => {}); });
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
  const cid = await p.evaluate(() => window.SHEET.character.id);
  await p.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/collections/characters/records/' + window.SHEET.character.id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) }); });   // Party: a Private seat shows only its name on the board (#369, Menno 26 Nov)
  const jn = await call(p, '/api/tables/join', { code: tb.j.code, character: cid });
  ok('Pip joins the table straight after the sheet shows', jn.s === 200, jn);
  ok('…the "Verify to join" card shows (the request that crossed the first save)', await p.waitForSelector('#verifynudge', { timeout: 10000 }).then(() => true, () => false));
  await p.evaluate(() => window.SHEET.saved);

  // the DM's board: wait for Pip's seat with the sheet's numbers (a state), at most 15 s
  let seat = null, acs = {}, seen = [];
  for (let i = 0; i < 75; i++) {
    const r = await call(d, '/api/board/open', { table: tb.j.table.id });
    seat = ((r.j && r.j.board && r.j.board.party) || []).find(x => x.id === cid) || null; acs = (r.j && r.j.acs) || {};
    if (seat) seen.push(seat.hp + '/' + seat.max);
    if (seat && seat.max === want.max && acs[cid] === want.ac) break;
    await new Promise(f => setTimeout(f, 200));
  }
  ok('the DM\'s board has Pip with the sheet\'s HP: ' + want.hp + ' of ' + want.max, seat && seat.max === want.max && seat.hp === want.hp, seat);
  ok('…never "1 of 1" on the way', !seen.includes('1/1'), seen);
  ok('…and the sheet\'s AC (' + want.ac + ') for the DM', acs[cid] === want.ac, acs);
  const rec = await fetch(B + '/api/collections/characters/records/' + cid, { headers: { Authorization: su } }).then(x => x.json());
  ok('the stored record holds the sheet (name and stats), not {}', rec.data && rec.data.name === 'Pip Mossbottom', Object.keys(rec.data || {}).length);
  ok('…and the code the card was given is the stored one', claims.length > 0 && rec.claim_code === claims[claims.length - 1], [claims, rec.claim_code]);
  ok('no page errors', !p.errs.length && !d.errs.length, p.errs.concat(d.errs));
  await b.close();
})().catch(e => { console.log('FAIL ' + e.stack); process.exitCode = 1; });
