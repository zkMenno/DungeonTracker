// Unit test of the pure parts of server/pb_hooks/table_utils.js (shared rolling): input checks, fair dice, the 24 h /
// 30-entry feed trim and the DM-only stub. Plain node, no server. Run: node tools/test/table-utils.js
// (part of bash tools/test.sh lint). Prints PASS/FAIL per check and exits non-zero on a failure.
const u = require('../../server/pb_hooks/table_utils.js'), { randomInt } = require('crypto');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = b => { try { u.checkRoll(b); return false; } catch (_) { return true; } };
const rnd = k => Array.from({ length: k }, () => randomInt(10)).join('');

// ── input checks ──
const ok = u.checkRoll({ table: 'abcdefghij12345', dice: [{ n: 1, s: 20 }, { n: 2, s: 6, min: 2 }], mode: 'adv', mod: 5, label: 'Longsword\nattack', kind: 'attack' });
check('a good roll passes, cleaned (label on one line, defaults filled)', ok.to === 'table' && ok.label === 'Longsword attack' && ok.dice[1].min === 2 && ok.character === '');
check('refused: no dice, 7 groups, more than 40 dice', throws({ dice: [] }) && throws({ dice: Array(7).fill({ n: 1, s: 6 }) }) && throws({ dice: [{ n: 20, s: 6 }, { n: 20, s: 6 }, { n: 1, s: 6 }] }));
check('refused: odd sides, n of 0 or 21, a min of 0 or s', throws({ dice: [{ n: 1, s: 7 }] }) && throws({ dice: [{ n: 0, s: 6 }] }) && throws({ dice: [{ n: 21, s: 6 }] })
  && throws({ dice: [{ n: 1, s: 6, min: 0 }] }) && throws({ dice: [{ n: 1, s: 6, min: 6 }] }));
check('refused: advantage without 1d20 first, a modifier past ±50 or not whole', throws({ dice: [{ n: 2, s: 6 }], mode: 'adv' }) && throws({ dice: [{ n: 1, s: 20 }], mod: 51 })
  && throws({ dice: [{ n: 1, s: 20 }], mod: 1.5 }) && throws({ dice: [{ n: 1, s: 20 }], mode: 'super' }));
check('refused: an HTML tag or 81 characters in the label, an unknown kind, to or key', throws({ dice: [{ n: 1, s: 6 }], label: 'x<img src=x>' }) && throws({ dice: [{ n: 1, s: 6 }], label: 'x'.repeat(81) })
  && throws({ dice: [{ n: 1, s: 6 }], label: '<img/src=x onerror=alert(1)>' }) && throws({ dice: [{ n: 1, s: 6 }], label: 'a</b>' }) && throws({ dice: [{ n: 1, s: 6 }], kind: 'evil' }) && throws({ dice: [{ n: 1, s: 6 }], to: 'everyone' }) && throws({ dice: [{ n: 1, s: 6 }], look: 'BAD KEY' }) && throws({ dice: [{ n: 1, s: 6 }], table: '../x' }));
check('a plain "<" in a label is fine', !throws({ dice: [{ n: 1, s: 6 }], label: 'HP < 10' }));

// ── campaign table names (audit 11 Nov, #46): from the server's D&D Beyond facts, cleaned ──
const facts = require('../../server/pb_hooks/ddb_utils.js').factsOf;
const fc = n => facts({ data: { name: 'Pip', campaign: { id: 9, name: n } } }).campaignName;
check('the campaign name comes with the facts, its id as a string', facts({ data: { campaign: { id: 9, name: 'Saltreach Crossing' } } }).campaign === '9' && fc('Saltreach Crossing') === 'Saltreach Crossing');
check('cleaned: control characters become spaces, cut to 60 characters (an emoji stays whole)', fc('A\nB') === 'A B' && Array.from(fc('🐉'.repeat(70))).length === 60 && fc('🐉'.repeat(70)).endsWith('🐉'));
check('a name that looks like markup is left out; no campaign means no name', fc('<img src=x>') === '' && facts({ data: { name: 'x' } }).campaignName === '' && facts(null).campaignName === '');

// ── re-check circuit breaker (#390): D&D Beyond answering in a new shape, or many losses at once, writes nothing ──
check('a sheet answer keeps its shape: its own id, campaign null, an object with an id, or left out (as D&D Beyond does for some)', u.factsShapeOk({ data: { id: 7, campaign: null } }, 7) && u.factsShapeOk({ data: { id: 7, campaign: { id: 9 } } }, 7) && u.factsShapeOk({ data: { id: 7, name: 'x' } }, 7));
check('…and is refused without data, without its id or with another one, or a campaign without an id', !u.factsShapeOk({}, 7) && !u.factsShapeOk(null, 7) && !u.factsShapeOk({ data: { name: 'x' } }, 7) && !u.factsShapeOk({ data: { id: 8 } }, 7) && !u.factsShapeOk({ data: { id: 7, campaign: { name: 'x' } } }, 7) && !u.factsShapeOk({ data: 'x' }, 7));
check('the repo\'s raw D&D Beyond answers all pass (sage-trio has no campaign key)', require('fs').readdirSync(__dirname + '/fixtures/raw').every(f => { const j = require('./fixtures/raw/' + f); return u.factsShapeOk(j, j.data.id); }));
check('a campaign answer needs dmUserId as a number (or digits)', u.campaignShapeOk({ id: 9, dmUserId: 123 }) && u.campaignShapeOk({ id: 9, dmUserId: '123' })
  && !u.campaignShapeOk({ id: 9 }) && !u.campaignShapeOk({ id: 9, dmUserId: null }) && !u.campaignShapeOk({ id: 9, dmUserId: 'abc' }) && !u.campaignShapeOk(null));
check('many losses at once hold (5 of 8), a few don\'t (4 of 4, 5 of 10)', u.recheckMass(5, 8) && !u.recheckMass(4, 4) && !u.recheckMass(5, 10));
check('…for DMs from 3 (3 of 4), not 2 of 2', u.recheckMass(3, 4, 3) && !u.recheckMass(2, 2, 3));

// ── playRevSave (#390): the event gets its own app back after the transaction, as server/char_keep.go does ──
{ const du = require('../../server/pb_hooks/ddb_utils.js'), app = { name: 'app' }, tx = { name: 'tx', findRecordById: () => ({ getInt: () => 4 }) };
  app.runInTransaction = fn => fn(tx);
  let inside = null, setRev = null;
  const e = { app, requestInfo: () => ({ body: { rev: 4 } }), record: { id: 'p1', set: (k, v) => { setRev = v; } }, next() { inside = this.app; } };
  du.playRevSave(e);
  check('the save runs inside the transaction, rev + 1', inside === tx && setRev === 5, [inside && inside.name, setRev]);
  check('…and the event has its own app back afterwards', e.app === app, e.app && e.app.name);
  const e2 = Object.assign({}, e, { app, next() { throw new Error('refused'); } });
  try { du.playRevSave(e2); } catch (_) {}
  check('…also when the save inside throws', e2.app === app, e2.app && e2.app.name); }

// ── access re-check timing (#43): due after 14 days, dropped when unreadable 28 days after the last good read ──
const D0 = 100 * u.DAY;
check('re-check: fresh under 14 days, due from 14, drop from 28; no date is due but never dropped',
  u.recheckState(D0 - 13 * u.DAY, D0) === 'fresh' && u.recheckState(D0 - 14 * u.DAY, D0) === 'due' && u.recheckState(D0 - 27 * u.DAY, D0) === 'due'
  && u.recheckState(D0 - 28 * u.DAY, D0) === 'drop' && u.recheckState(0, D0) === 'due' && u.recheckState(NaN, D0) === 'due');
check('re-check: 3+ failed reads and none good looks like D&D Beyond trouble; one good read or under 3 failures doesn\'t',
  u.recheckTrouble(0, 3) && !u.recheckTrouble(1, 10) && !u.recheckTrouble(0, 2));

// ── fair dice ──
const counts = Array(7).fill(0);
for (let i = 0; i < 60000; i++) counts[u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 6 }] }), rnd).vals[0][0]]++;
check('d6: only 1–6, each face close to a sixth (60,000 rolls)', counts[0] === 0 && counts.slice(1).every(c => Math.abs(c - 10000) < 600), counts.slice(1));
const big = u.rollGroups(u.checkRoll({ dice: [{ n: 20, s: 100 }] }), rnd).vals[0];
check('d100: values 1–100', big.every(v => v >= 1 && v <= 100));
let advOk = true, disOk = true;
for (let i = 0; i < 500; i++) {
  const a = u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 20 }], mode: 'adv', mod: 2 }), rnd);
  advOk = advOk && a.d20.dice.length === 2 && a.d20.pick === Math.max(...a.d20.dice) && a.total === a.d20.pick + 2;
  const d = u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 20 }], mode: 'dis' }), rnd);
  disOk = disOk && d.d20.pick === Math.min(...d.d20.dice) && d.total === d.d20.pick;
}
check('advantage keeps the higher d20, disadvantage the lower, total = pick + mod', advOk && disOk);
const fixed = u.rollGroups(u.checkRoll({ dice: [{ n: 4, s: 6, min: 3 }], mod: -1 }), () => '0000');   // every face 1
check('min counts low faces as min, the faces stay as thrown: 4×(1→3) − 1 = 11', fixed.total === 11 && fixed.vals[0].every(v => v === 1), fixed);

// ── feed trim and stub ──
const now = 10 * u.DAY, e = i => ({ id: 'r' + i, at: now - i * 1000 });
const old = [{ id: 'x', at: now - u.DAY - 1 }, ...Array.from({ length: 35 }, (_, i) => e(35 - i))];
const t = u.trimFeed(old, { id: 'new', at: now }, now);
check('trim: older than 24 h gone, the newest 30 kept, the new one last', t.length === u.KEEP && t[t.length - 1].id === 'new' && !t.some(x => x.id === 'x'));
check('trim without a new entry only drops old ones', u.trimFeed([{ at: now - u.DAY - 5 }, { at: now - 5 }], null, now).length === 1);
{ const big = Array.from({ length: 30 }, (_, k) => ({ id: 'b' + k, at: now - k, l: 'x'.repeat(1500) })), tb = u.trimFeed(big, { id: 'nb', at: now, l: 'y' }, now);
  check('trim keeps the feed under 25 000 bytes, dropping the oldest first', JSON.stringify(tb).length <= 25000 && tb[tb.length - 1].id === 'nb' && tb.length < 30); }
// #1234: while a fight runs, each creature's newest initiative roll stays beside the newest 30 others
{ const S = now - 9e6, T = i => S + i * 1000, I = (id, i, x) => Object.assign({ id, at: T(i), k: 'init' }, x), R = (n, from, l) => Array.from({ length: n }, (_, i) => ({ id: 'a' + i, at: T(from + i), k: 'attack', c: 'pip', l: l || 'Bow' })), ids = l => l.map(x => x.id).join();
  const inits = [I('old', -5, { c: 'pip' }), I('p1', 1, { c: 'pip' }), I('g', 2, { l: 'Initiative Goblin' }), { id: 'typed', at: T(3), k: 'check', l: 'initiative: Boss' }, I('p2', 4, { c: 'pip' }), I('stub', 5, { c: 'cor', h: true })];
  const add = (l, since, sits) => R(31, 200).reduce((a, x) => u.trimFeed(a, x, x.at, since, sits), l), kept = add(inits, S);
  check('#1234 a fight: 31 rolls later the newest initiative of each creature is there, in time order, with the newest 30 others', kept.length === 33 && ids(kept).startsWith('g,typed,p2,a1,') && kept.every((x, i) => !i || x.at >= kept[i - 1].at), ids(kept));
  check('…not one from before the fight, an older one of the same creature, or a stub', !/old|p1|stub/.test(ids(kept)));
  check('…the same after the clean-up job; without a fight, or in the next one, 30 as before', u.trimFeed(kept, null, T(240), S).length === 33 && add(inits, 0).length === 30 && u.trimFeed(kept, null, T(240), T(9)).length === 30);
  check('…never over 24 hours', u.trimFeed(kept, null, T(5) + u.DAY, S).every(x => x.at > T(5)));
  check('…a character who left the table goes with the 30, the others stay', ids(add(inits, S, c => c !== 'pip')).startsWith('g,typed,a1,'));
  const again = u.trimFeed(kept, I('p3', 240, { c: 'pip' }), T(240), S), back = again.filter(x => x.id !== 'p3');
  check('…a new roll that is taken back within two minutes leaves the one before it; after that only the newest stays', /p2/.test(ids(again)) && /p2/.test(ids(u.trimFeed(back, { id: 'z', at: T(250), k: 'attack' }, T(250), S))) && !/p2/.test(ids(u.trimFeed(again, { id: 'z', at: T(400), k: 'attack' }, T(400), S))));
  for (const [what, x] of [['', {}], [', with 40 dice each', { g: Array.from({ length: 6 }, () => ({ n: 7, s: 100, v: Array(7).fill(100) })) }]]) {
    let f = [I('g', 1, { l: 'Initiative Goblin' }), I('o', 2, { l: 'Initiative Ogre' }), I('z', 3, { c: 'zed' })];
    for (let i = 0; i < 90; i++) f = u.trimFeed(f, I('x' + i, 10 + 2 * i, Object.assign({ c: i % 2 ? 'pip' : 'cor' }, x)), T(10 + 2 * i), S);
    check('…two players who roll initiative again and again for three minutes push nobody out' + what, ids(f).startsWith('g,o,z,'), ids(f)); }
  const spares = Array.from({ length: 40 }, (_, i) => I('s' + i, 100 + i, { c: 'c' + (i % 20), l: 'q'.repeat(700) })), sp = u.trimFeed([I('only', 1, { l: 'Initiative Ogre' })].concat(spares), I('new', 150, { c: 'zed' }), T(150), S);
  check('…too big: a spare roll goes before a creature\'s only one', ids(sp).startsWith('only,') && new Set(sp.filter(x => /^s/.test(x.id)).map(x => x.c)).size === 20, ids(sp));
  const utf8 = l => Buffer.byteLength(JSON.stringify(l)), big = R(30, 200, 'x'.repeat(1500)), tb = u.trimFeed(inits.concat(big), I('new', 240, { c: 'zed' }), T(240), S);
  check('…long labels: the other rolls go first, all under 25 000 bytes', utf8(tb) <= 25000 && ids(tb).startsWith('g,typed,p2,a') && tb[tb.length - 1].id === 'new');
  const many = Array.from({ length: 90 }, (_, i) => I('m' + i, i, { l: 'Initiative foe ' + i })), tm = many.reduce((a, x) => u.trimFeed(a, x, x.at, S), []);
  check('…a DM who names 90 rows: at most 60 beside the 30', tm.length === 90 && u.trimFeed(tm, { id: 'n', at: T(95), k: 'attack' }, T(95), S).length <= 90);
  for (const [what, l] of [['ASCII', 'y'.repeat(500)], ['Chinese', '龍'.repeat(150)], ['emoji', '🐉'.repeat(80)]]) {
    const th = many.slice(0, 59).map(x => Object.assign({}, x, { l: x.l + l })).concat({ id: 'last', at: T(99), k: 'attack' }).reduce((a, x) => u.trimFeed(a, x, x.at, S), []);
    check('…names in ' + what + ': under 25 000 bytes as the database counts them, and the new roll is never the one that goes', utf8(th) <= 25000 && th.length > 10 && th[th.length - 1].id === 'last', [utf8(th), th.length]); }
  const rec = v => ({ getString: () => JSON.stringify(v) });
  check('…which fight: the one that runs; after End fight the last one, so Undo finds its rolls; none before the first', u.feedSince(rec({ since: S, list: [] })) === S && u.feedSince(rec({ since: 0, of: S, at: 1, id: 1 })) === S && u.feedSince(rec(null)) === 0); }
{ const c = u.cleanCd({ col: ['#AABBCC', '#112233', '#ffffff'], finish: 'nope', font: 'mono', size: 9, base: 'bone', extra: '<x>' });
  check('a dice set travelling with a roll is cleaned (lower-case hex, known finish, size clamped, nothing extra)', c && c.col[0] === '#aabbcc' && c.finish === 'glossy' && c.size === 1.3 && c.base === 'bone' && !('extra' in c));
  check('…and dropped when its colours aren\'t hex', u.cleanCd({ col: ['red', '#000000', '#ffffff'] }) === undefined && u.cleanCd({ col: ['#000000'] }) === undefined); }
const s = u.stub({ id: 'a', at: 1, by: 'Pip', c: 'c1', k: 'check', l: 'Stealth', g: [{ n: 1, s: 20, v: [17] }], t: 21, mod: 4 });
check('the DM-only stub has who and kind, no label, no numbers', s.h === true && s.by === 'Pip' && !('l' in s) && !('g' in s) && !('t' in s) && !('mod' in s));

// ── turn order (POST /api/tables/turns): checkTurns ──
{ const NOW = Date.UTC(2026, 10, 3), T = b => { try { return u.checkTurns(b, NOW); } catch (_) { return 'refused'; } };
  const good = T({ since: NOW - 60000, round: 2, cur: 1, extra: 'x', list: [{ n: ' Pip\nMossbottom ', t: 17, c: 'abcdefghij12345', z: 1 }, { n: 'Ogre', t: null }] });
  check('turns: a good order passes, cleaned (one-line name, only known keys, at = the server\'s time)', good !== 'refused' && good.list[0].n === 'Pip Mossbottom' && !('z' in good.list[0]) && !('extra' in good) && good.at === NOW && good.list[1].t === null && !('c' in good.list[1]), good);
  check('turns: null, {} or since 0 mean "no fight"', T(null) === null && T({}) === null && T({ since: 0 }) === null);
  check('turns: an empty list is fine (a fight before anyone rolled)', T({ since: NOW, round: 1, cur: 0, list: [] }) !== 'refused');
  const row = { n: 'A', t: 10 }, base = { since: NOW, round: 1, cur: 0, list: [row] };
  const refused = [ 'x', [], { since: 'soon', round: 1, cur: 0, list: [] }, { since: NOW + 2 * u.DAY, round: 1, cur: 0, list: [] }, Object.assign({}, base, { round: 0 }), Object.assign({}, base, { round: 1000 }),
    Object.assign({}, base, { cur: 1 }), Object.assign({}, base, { cur: -1 }), Object.assign({}, base, { list: 'x' }), Object.assign({}, base, { list: Array(31).fill(row) }),
    Object.assign({}, base, { list: [{ n: '', t: 1 }] }), Object.assign({}, base, { list: [{ n: 'x'.repeat(401), t: 1 }] }), Object.assign({}, base, { list: [{ n: '<img src=x onerror=alert(1)>', t: 1 }] }),
    Object.assign({}, base, { list: [{ n: 'A', t: 100 }] }), Object.assign({}, base, { list: [{ n: 'A', t: 1.5 }] }), Object.assign({}, base, { list: [{ n: 'A', t: 1, c: '../x' }] }), Object.assign({}, base, { list: [null] }) ];
  const which = refused.map(T).map((r, i) => r === 'refused' ? -1 : i).filter(i => i >= 0);
  check('turns: refused: not an object, a bad since, round 0 or 1000, cur off the list, 31 rows, an empty / 401-character / tagged name, a bad total or id', !which.length, which);
  // names (review 3 Nov 2026): cut by code points, half an emoji and format characters dropped, '?' if nothing's left
  const N = n => (T(Object.assign({}, base, { list: [{ n, t: 1 }] })) || { list: [{}] }).list[0].n;
  check('turns: a long name is cut to 60 characters, not refused', N('x'.repeat(61)) === 'x'.repeat(60));
  check('turns: 60 emoji stay 60 whole emoji (cut by code points, never in half)', N('🐉'.repeat(70)) === '🐉'.repeat(60));
  check('turns: half an emoji (a lone surrogate) and the broken-character sign are dropped', N('Ogre 🐉'.slice(0, -1)) === 'Ogre' && N('Ogre\ufffd') === 'Ogre' && N('\udc09Imp') === 'Imp');
  check('turns: zero-width and right-to-left characters are taken out', N('Gob\u200blin\u202e') === 'Goblin' && N('\ufeffBoss') === 'Boss');
  check('turns: a name of only zero-width characters becomes "?"', N('\u200b\u200c\u200d') === '?');
  // the clean-up's test (table_utils turnsStale, used by clearStaleTurns in the 15-minute cron)
  check('turns: the clean-up clears a fight untouched for 6 hours, or one without a time, and keeps a recent one',
    u.turnsStale({ since: 1, at: NOW - 6 * 3600000 - 1 }, NOW) && u.turnsStale({ since: 1 }, NOW) && u.turnsStale(null, NOW) && !u.turnsStale({ since: 1, at: NOW - 3600000 }, NOW));
  check('turns: 30 rows of the longest names still fit the field', T(Object.assign({}, base, { list: Array(30).fill({ n: 'x'.repeat(60), t: -50, c: 'abcdefghij12345' }) })) !== 'refused');
  check('…but not 30 rows of 60 emoji (past the field\'s 4,000 bytes): refused, not cut', T(Object.assign({}, base, { list: Array(30).fill({ n: '🐉'.repeat(30), t: 1 }) })) === 'refused'); }

// ── the rate limits (one shared limiter since 1 Nov 2026): the same numbers as before ──
// a stand-in for PocketBase's $app.store() (get / set / setFunc), so the limiter runs in plain node
{ const mem = new Map(); global.$app = { store: () => ({ get: k => mem.get(k), set: (k, v) => mem.set(k, v), setFunc: (k, f) => { const v = f(mem.get(k)); mem.set(k, v); return v; } }) };
  const runs = (f, n) => Array.from({ length: n }, () => f()).filter(Boolean).length;
  check('codes: 10 tries in 10 minutes per account, the 11th refused', runs(() => u.allowJoin('j1'), 11) === 10);
  check('code tables: 10 a day per account', runs(() => u.allowMake('m1'), 12) === 10);
  check('DM routes: 6 in 10 minutes per account', runs(() => u.allowDm('d1'), 8) === 6);
  check('turn order: 60 updates a minute per account', runs(() => u.allowTurns('tu1'), 65) === 60);
  check('rolls: 20 in 10 seconds per account (the hour\'s 600 not reached)', runs(() => u.allowRoll('r1'), 25) === 20);
  check('sharing: 15 a minute per player at a table', runs(() => u.allowShare('t1', 'p1'), 20) === 15);
  check('…and 60 a minute for the whole table, over all its players', runs(() => u.allowShare('t2', 'p' + Math.floor(Math.random() * 1e9)), 70) === 60);
  check('…a refused try isn\'t counted (the per-player list stays at 15)', String(mem.get('roll-tbl:t1:p1')).split(',').length === 15);
  delete global.$app; }

// ── the server's memory clean-up (#532): one table of key prefixes, the five crons' sweeps merged ──
{ const NOW = Date.UTC(2026, 11, 1, 12), H = 3600000, M = 60000, mem = new Map();
  const st = { getAll: () => Object.fromEntries(mem), get: k => mem.get(k), remove: k => mem.delete(k) };
  const old = { 'board-rl:a': String(NOW - 2 * H), 'board-pic:a': String(NOW - 2 * H), 'board-link-make:a': String(NOW - 2 * H),   // #313
    'seat-facts:c': JSON.stringify({ at: NOW - 7 * H }), 'blink-wait:a': String(NOW - 16 * M), 'board-ask:a': String(NOW - 16 * M),   // #389
    'codm-rl:a': String(NOW - 16 * M), 'journal-rl:a': String(NOW - 16 * M), 'make-rl:a': String(NOW - 25 * H),
    'otp-try:o': '2|' + (NOW - 16 * M), 'acct:u': JSON.stringify({ at: NOW - 11 * M }), 'acct-ask:u': String(NOW - 2 * M), 'link-ok:u': (NOW - 11 * M) + '|google|k', 'ddbap:x': (NOW - 1) + '|[]',
    'ddbf:x': (NOW - 6 * M) + '|{}', 'stafft:s': JSON.stringify({ exp: NOW - 1 }), 'stepfail:s': JSON.stringify({ at: NOW - 2 * H }),
    'atk:r': JSON.stringify({ at: NOW - 16 * M }), 'dof:r2': 'r', 'hurt:t': JSON.stringify([{ at: NOW - 16 * M }]),
    'fchg:t': JSON.stringify({ l: [{ at: NOW - 13 * H }] }), 'fbmail:2026-11-30': '3', 'fbmail:report:2026-11-30': '3', 'note-site': String(NOW - 2 * H), 'atk:bad': '{' };
  const fresh = { 'board-rl:b': String(NOW - 30 * M), 'seat-facts:d': JSON.stringify({ at: NOW - H }), 'blink:b': String(NOW - 5 * M),
    'make-rl:b': String(NOW - 23 * H), 'otp-try:p': '1|' + (NOW - M), 'acct:v': JSON.stringify({ at: NOW - M }), 'link-ok:v': (NOW - M) + '|google|k', 'ddbap:y': (NOW + H) + '|[]',
    'stafft:t': JSON.stringify({ exp: NOW + M, at: NOW - M }), 'atk:s': JSON.stringify({ at: NOW - M }), 'dof:s2': 's',
    'hurt:u': JSON.stringify([{ at: NOW - 20 * M }, { at: NOW - M }]), 'fbmail:2026-12-01': '3', 'fbmail:report:2026-12-01': '3', 'mail-day': String(NOW - 2 * H), 'other:x': 'kept' };
  for (const [k, v] of Object.entries(Object.assign({}, old, fresh))) mem.set(k, v);
  u.sweepStore(st, NOW);
  check('memory clean-up: every stale key goes, #313\'s and #389\'s board limits included', Object.keys(old).every(k => !mem.has(k)), Object.keys(old).filter(k => mem.has(k)));
  check('…and every key still in use stays (an unknown prefix and the self-trimming mail-day too)', Object.keys(fresh).every(k => mem.has(k)), Object.keys(fresh).filter(k => !mem.has(k)));
  // every rate limit a hook counts with recent() or room() has a row, so a new limit can't be left out again
  const fs = require('fs'), dir = __dirname + '/../../server/pb_hooks/', used = new Set();
  // a key straight in the call (recent("prefix:…", room("note-site", …), or one built into a name first in the same file
  // (const ip = "blink:" + …, all = "blink:all"; recent(ip, …): #778)
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) { const src = fs.readFileSync(dir + f, 'utf8'), named = {};
    for (const m of src.matchAll(/\b(\w+)\s*=\s*(["`])([a-z][a-z-]*)[:"`]/g)) named[m[1]] = m[3];
    for (const m of src.matchAll(/\b(?:recent|room)\((?:(["`])([a-z][a-z-]*)[:"`]|(\w+)\s*,)/g)) { const p = m[2] || named[m[3]]; if (p) used.add(p); } }
  check('…the guard sees keys built into a name first and keys with no colon (blink, note-site: #778)', used.has('blink') && used.has('note-site'), [...used]);
  const missed = [...used].filter(p => !u.STORE_SWEEP.some(r => r[0] === p + ':' || r[0] === p));   // a key with no colon (note-site) has its row as is
  check('every limiter prefix in the hooks (' + used.size + ') has a clean-up row', used.size > 20 && !missed.length, missed); }

// ── the permission to link a social login (link_utils.js, #1083): once, its own service, 10 minutes ──
{ const L = require('../../server/pb_hooks/link_utils.js'), T = Date.UTC(2026, 11, 25), M = 60000, mem = new Map(), st = { set: (k, v) => mem.set(k, v), setFunc: (k, f) => mem.set(k, f(mem.get(k))) };
  L.give(st, 'u', 'google', 'KEY', T);
  check('a link key: refused for another player, another service, a wrong or empty key', !L.take(st, 'v', 'google', 'KEY', T) && !L.take(st, 'u', 'apple', 'KEY', T) && !L.take(st, 'u', 'google', 'NO', T) && !L.take(st, 'u', 'google', '', T));
  const got = L.take(st, 'u', 'google', 'KEY', T + 9 * M);
  check('…then taken once', !!got && !L.take(st, 'u', 'google', 'KEY', T + 9 * M));
  L.putBack(st, 'u', got);
  check('…given back it works again, but its 10 minutes don\'t start over', !L.take(st, 'u', 'google', 'KEY', T + 11 * M) && !!L.take(st, 'u', 'google', 'KEY', T + 10 * M));
  L.give(st, 'u', 'google', 'NEWER', T + 9 * M); L.putBack(st, 'u', got);
  check('…and never replaces a newer one', !L.take(st, 'u', 'google', 'KEY', T + 9 * M) && !!L.take(st, 'u', 'google', 'NEWER', T + 9 * M)); }

// ── the DM's enemies on the account (foes_utils.js; DM tools phase 3) ──
{ // links between turn rows and enemies when two screens save at once (26 Dec 2026)
  const f = require('../../server/pb_hooks/foes_utils.js'), lay = (init, was, now) => { const x = { copies: [{ id: 'aaaa' }, { id: 'bbbb' }], init }; const any = f.layInit(x, f.initDiff(was, now)); return JSON.stringify([any, x.init]); };
  check('links: the other screen\'s row comes along, one with an enemy that is gone here without it', lay({ mine: ['aaaa'] }, {}, { spy: ['bbbb', 'gone'] }) === '[true,{"mine":["aaaa"],"spy":["bbbb"]}]');
  check('links: a row both gave enemies keeps both', lay({ spy: ['aaaa'] }, {}, { spy: ['bbbb'] }) === '[true,{"spy":["aaaa","bbbb"]}]');
  check('links: New fight on the other screen takes a row this one didn\'t touch, not one it changed', lay({ spy: ['aaaa'], own: ['bbbb'] }, { spy: ['aaaa'], own: ['aaaa'] }, {}) === '[true,{"own":["bbbb"]}]');
  check('links: nothing changed, nothing laid; a row named "constructor" is a row', lay({ spy: ['aaaa'] }, { spy: ['aaaa'] }, { spy: ['aaaa'] }) === '[false,{"spy":["aaaa"]}]' && lay({}, {}, { constructor: ['aaaa'] }) === '[true,{"constructor":["aaaa"]}]');
}
{ const f = require('../../server/pb_hooks/foes_utils.js'), NOW = Date.UTC(2026, 10, 11);
  const ref = b => { try { f.checkType(b); return false; } catch (_) { return true; } };
  const t = f.checkType({ id: 'gob1', name: 'Gob<lin\ud800', ac: 99, hp: -3, hpf: '2d6', ib: 2, atk: [{ n: 'Bite', hit: '+4', dmg: '1d6+2', rc: 5 }, { n: 'Bad', dmg: '1d7' }], la: 9, ab: [8, 50], u: 7, evil: 1 });
  check('foes: a type is cleaned like the DM screen does it ("<" replaced, half emoji gone, numbers clamped, unknown keys dropped)',
    t.name === 'Gob‹lin' && t.ac === 40 && t.hp === 1 && t.la === 5 && t.ab[1] === 30 && t.ab[2] === null && !('evil' in t) && t.u === 7, t);
  check('foes: attacks keep the phase 4 fields; a damage the dice can\'t roll is emptied', t.atk[0].hit === 4 && t.atk[0].rc === 5 && t.atk[1].dmg === '' && t.atk[1].hit === null, t.atk);
  check('foes: refused: no object, a bad id, over 12 KB', ref(null) && ref([]) && ref({ id: 'X y' }) && ref({ id: 'big1', x: '🐉'.repeat(2600), notes: '🐉'.repeat(400), kind: '🐉'.repeat(60), src: '🐉'.repeat(50) }));
  const F = f.checkFight({ types: { gob1: t, 'bad id': t, constructor: t }, lair: 'yes',
    copies: [{ id: 'cp01', t: 'gob1', max: 7, hp: 99, cond: ['Prone', 'Prone', 'Hacked'], lu: 9, sp: [0, 1] }, { id: 'cp01', t: 'gob1' }, { id: 'cp02', t: 'nope' }].concat(Array.from({ length: 50 }, (_, i) => ({ id: 'cq' + String(i).padStart(2, '0'), t: 'gob1' }))),
    init: { Goblins: ['cp01', 'zzzz'] }, num: { gob1: 3, nope: 4 } });
  check('foes: a fight keeps only its own types\' copies, each once, at most 40 (a type named "constructor" is just a name)', Object.keys(F.types).sort().join() === 'constructor,gob1' && F.copies.length <= 40 && F.copies[0].hp === 7 && F.copies.filter(c => c.id === 'cp01').length === 1, F.copies.length);
  check('foes: conditions known and once, legendary actions within the type\'s count, spent only recharging actions', F.copies[0].cond.join() === 'Prone' && F.copies[0].lu === 5 && F.copies[0].sp.join() === '0', F.copies[0]);
  check('foes: initiative rows point only at copies in the fight; the lair switch is true or false', F.init.goblins.join() === 'cp01' && F.lair === false && !F.num.nope, F.init);
  { const G = f.checkFight({ types: { gob1: t }, copies: [{ id: 'cp01', t: 'gob1', max: 7, hp: 7 }], init: Object.assign({ gone: ['cp09'], empty: [], odd: 'cp01' }, Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['old ' + i, []])), { Alive: ['cp01'] }) }).init;
    check('foes: a turn row whose enemies were taken out keeps an empty entry (#1127); at most 60, a row with enemies always among them', G.gone && !G.gone.length && G.empty && !G.odd && G.alive.join() === 'cp01' && Object.keys(G).length === 60, G); }
  let big = false; try { f.checkFight({ types: Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['ty' + String(i).padStart(2, '0'), Object.assign({}, t, { x: '🐉'.repeat(2600) })])) }); } catch (_) { big = true; }
  check('foes: a fight over 200 KB is refused', big);
  const T = b => { try { return u.checkTurns({ since: NOW - 1000, round: 1, cur: 0, list: [{ n: 'Goblins', t: null, b }] }, NOW).list[0]; } catch (_) { return 'refused'; } };
  check('turns: "bloodied" (b) is only true or false; false leaves it out; a number, text or object is refused',
    JSON.stringify(T(true)) === '{"n":"Goblins","t":null,"b":true}' && JSON.stringify(T(false)) === '{"n":"Goblins","t":null}' && T(3) === 'refused' && T('12/18') === 'refused' && T({ hp: 3 }) === 'refused'); }

// ── the DM re-check writes only over the proof it read (#147, #87 review) ──
{ const rec = (dm, d, at) => ({ getString: k => ({ dm, dm_checked: at })[k] || '', getInt: () => d });
  const read = rec('u1', 7, '2026-12-01 04:00:00.000Z');
  check('the re-check may end or renew a DM whose proof is as it read it', u.sameDmProof(rec('u1', 7, '2026-12-01 04:00:00.000Z'), read));
  check('…not one who proved again while D&D Beyond was being read (a newer dm_checked)', !u.sameDmProof(rec('u1', 7, '2026-12-02 03:59:00.000Z'), read));
  check('…nor a new DM or another D&D Beyond account', !u.sameDmProof(rec('u2', 7, '2026-12-01 04:00:00.000Z'), read) && !u.sameDmProof(rec('u1', 8, '2026-12-01 04:00:00.000Z'), read)); }

console.log(failed ? failed + ' failed' : 'all table-utils checks passed');
process.exit(failed ? 1 : 0);
