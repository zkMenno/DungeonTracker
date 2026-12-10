// Unit test of server/pb_hooks/prefs_utils.js (#699 Account prefs): which settings live on the account, how each is
// checked, the 8 KB and 32 KB caps, the UTF-8 byte count, the per-key merge and the change times. Plain node, no
// server. Why: the same file runs on the server (/api/prefs) and in both pages (as PU), so a wrong rule here would
// lose a player's setting everywhere at once, or let one device overwrite a newer change.
// Run: node tools/test/prefs-utils.js (part of bash tools/test.sh lint). Prints PASS/FAIL per check, exits non-zero on a failure.
const PU = require('../../server/pb_hooks/prefs_utils.js');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── The keys ──
check('the account keys: the look, sounds, dice, rolling, sorting and the DM\'s three switches (22)', same(PU.KEYS.slice().sort(), ['asked', 'askAdv', 'dice', 'diceAuto', 'diceBySkin',
  'diceGroupOrder', 'diceOrder', 'dicePrompted', 'foeEach', 'foeHid', 'foeRollHp', 'growN', 'lookDice', 'myDice', 'othersDice', 'qrSort', 'rollSpeed', 'rolling', 'skSort', 'skin', 'snd', 'theme'].sort()), PU.KEYS);

// ── A fixed table per key: [key, good values (as stored), refused values] ──
const big = n => Array.from({ length: n }, (_, i) => 'x'.repeat(150) + String(i).padStart(3, '0'));
const T = [
  ['skin', ['rv_stake', 'my-ab12cd'], ['Rv', '', 7, 'a'.repeat(42), '<b>']],
  ['theme', ['light', 'dark', 'auto'], ['dim', true, null]],
  ['lookDice', [{ rv: 'bone' }], [{}, [], 'x', { a: 'B' }, { '<a': 'x' }]],
  ['asked', [true, false], [1, 'true']],
  ['dice', ['bone'], ['Bone', 3]],
  ['diceAuto', [false], [0]], ['dicePrompted', [true], ['yes']],
  ['diceBySkin', [{ rv: 'bone' }], [{}, { rv: 3 }]],
  ['diceOrder', [[], ['a', 'b'], big(48)], ['a', ['a<b'], big(52)]],
  ['diceGroupOrder', [['g1']], [{ 0: 'g1' }]],
  ['rolling', ['auto', 'throw', 'own'], ['roll', '']],
  ['askAdv', [true], [null]], ['othersDice', [false], ['no']],
  ['rollSpeed', ['fast'], ['FAST', 'f'.repeat(13), 1]],
  ['growN', [1, 10], [0, 11, 1.5, '3']],
  ['qrSort', ['name'], ['a b']], ['skSort', ['abc'], ['ab1']],
  ['foeHid', [true, false], [1, 'x']], ['foeEach', [false], [{}]], ['foeRollHp', [true], [[]]],
];
for (const [k, good, badv] of T) {
  const okAll = good.every(v => { const r = PU.check({ [k]: v }); return r.bad.length === 0 && same(r.p[k], v); });
  const badAll = badv.every(v => { const r = PU.check({ [k]: v }); return same(r.bad, [k]) && !(k in r.p); });
  check(k + ': good values pass unchanged, wrong types, "<" and over 8 KB are refused', okAll && badAll, { okAll, badAll });
}
// snd and myDice: the shapes the engine cleans to
let r = PU.check({ snd: { on: true, vol: 140.4, x: 1 } });
check('snd: cleaned to {on, vol} (volume clamped to 0–100, extra keys dropped)', same(r.p.snd, { on: true, vol: 100 }) && !r.bad.length, r);
r = PU.check({ snd: { on: 'yes' } }); check('snd: no volume means 50, on only when true', same(r.p.snd, { on: false, vol: 50 }), r);
check('snd: not an object, or "<" inside, refused', same(PU.check({ snd: 5 }).bad, ['snd']) && same(PU.check({ snd: { on: true, vol: 50, n: '<x' } }).bad, ['snd']));
const set = id => ({ id, n: 'Bones', f: ['d20'] });
r = PU.check({ myDice: [set('abc123'), set('BAD'), set('def456')] });
check('myDice: sets with a bad id are left out, the rest kept; [] (all deleted) is kept', same(r.p.myDice, [set('abc123'), set('def456')]) && same(PU.check({ myDice: [] }).p.myDice, []), r);
check('myDice: not a list, or a set with "<" in it, refused', same(PU.check({ myDice: {} }).bad, ['myDice']) && same(PU.check({ myDice: [{ id: 'abc123', n: '<i>' }] }).bad, ['myDice']));
// unknown and odd keys, and one bad key leaves the rest
r = PU.check({ theme: 'dark', secOrder: {}, '<x': true, __proto__x: 1, foeHid: true });
check('unknown keys (also per-character ones like secOrder) and "<" in a key are refused, the good ones kept', same(r.p, { theme: 'dark', foeHid: true }) && same(r.bad.sort(), ['<x', '__proto__x', 'secOrder']), r);
check('not an object: nothing kept, nothing refused', same(PU.check(null), { p: {}, bad: [] }) && same(PU.check([1]), { p: {}, bad: [] }));

// ── Bytes: UTF-8 of the JSON, counted by hand ──
for (const v of ['abc', 'é', '€', '🐉', { a: ['ü🐉', 1] }, '\ud800x']) {
  const want = Buffer.byteLength(JSON.stringify(v), 'utf8');
  check('bytes(' + JSON.stringify(v) + ') = ' + want, PU.bytes(v) === want, PU.bytes(v));
}

// ── Merge: key by key ──
const N = 1e12;
let m = PU.merge({ p: { theme: 'dark' }, at: { theme: N } }, { p: { theme: 'light' }, at: { theme: N + 1 } }, N + 10);
check('a newer change wins', m.p.theme === 'light' && m.at.theme === N + 1, m);
m = PU.merge({ p: { theme: 'dark' }, at: { theme: N } }, { p: { theme: 'light' }, at: { theme: N - 1 } }, N + 10);
check('an older change loses', m.p.theme === 'dark' && m.at.theme === N, m);
m = PU.merge({ p: { theme: 'dark' }, at: { theme: N } }, { p: { theme: 'light' }, at: { theme: N } }, N + 10);
check('an equal time keeps the stored value', m.p.theme === 'dark', m);
m = PU.merge({ p: { theme: 'dark' }, at: {} }, { p: { theme: 'light', foeHid: true }, at: {} }, N);
check('untimed (a seed): fills only what isn\'t stored; the first seed stands; no time given', m.p.theme === 'dark' && m.p.foeHid === true && same(m.at, {}), m);
m = PU.merge({ p: { theme: 'dark' }, at: {} }, { p: { theme: 'light' }, at: { theme: 5 } }, N);
check('a timed change beats an untimed stored seed', m.p.theme === 'light' && m.at.theme === 5, m);
m = PU.merge({ p: {}, at: {} }, { p: { theme: 'light' }, at: { theme: N + 600000 } }, N);
check('a time over a minute ahead of the server is stored as now', m.at.theme === N, m);
m = PU.merge({ p: {}, at: {} }, { p: { theme: 'light' }, at: { theme: N + 30000 } }, N);
check('…within a minute it is kept as sent', m.at.theme === N + 30000, m);
m = PU.merge({ p: { theme: 'dark' }, at: { theme: N } }, { p: { foeHid: true }, at: { foeHid: N } }, N);
check('a key not sent stays as stored (never dropped)', m.p.theme === 'dark' && m.p.foeHid === true, m);
check('nothing stored, nothing sent: an empty map', same(PU.merge(null, null, N), { p: {}, at: {}, full: [] }));
// caps
const fat = { diceOrder: big(48), diceGroupOrder: big(48), lookDice: Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['k' + String(i).padStart(2, '0') + 'x'.repeat(50), 'r' + 'v'.repeat(40)])) };
fat.diceBySkin = Object.fromEntries(Object.keys(fat.lookDice).map(k => ['s' + k.slice(1), fat.lookDice[k]]));
fat.myDice = Array.from({ length: 10 }, (_, i) => ({ id: 'set' + String(i).padStart(3, '0'), n: 'y'.repeat(560) }));
m = PU.merge({ p: {}, at: {} }, { p: fat, at: {} }, N);
check('past 32 KB: the key that doesn\'t fit comes back in full, the others are stored', same(m.full, ['myDice']) && PU.bytes(m.p) <= PU.MAX.all && Object.keys(m.p).length === 4, { full: m.full, bytes: PU.bytes(m.p) });
const st = { p: Object.assign({}, m.p, { myDice: [] }), at: { myDice: N } };
m = PU.merge(st, { p: { myDice: fat.myDice, theme: 'dark' }, at: { myDice: N + 1, theme: N } }, N + 5);
check('…a bigger value for a stored key that would pass 32 KB is not taken, the stored one stays; a small key still fits', same(m.full, ['myDice']) && same(m.p.myDice, []) && m.at.myDice === N && m.p.theme === 'dark', { full: m.full });
m = PU.merge({ p: {}, at: {} }, { p: { diceOrder: big(52) }, at: { diceOrder: N } }, N);
check('an entry over 8 KB is never taken (full)', same(m.full, ['diceOrder']) && !('diceOrder' in m.p), m.full);

// ── Change times: the slow clock ──
const realNow = Date.now;
try {
  const later = realNow();            // another device changed the setting just now, by a right clock
  Date.now = () => later - 600000;    // this phone's clock runs 10 minutes behind
  const t = PU.stamp(later);
  check('stamp: a phone 10 minutes behind that has seen a newer time stamps after it', t === later + 1, t - later);
  m = PU.merge({ p: { theme: 'dark' }, at: { theme: later } }, { p: { theme: 'light' }, at: { theme: t } }, later + 5);
  check('…and its change wins on the server', m.p.theme === 'light', m);
  check('stamp: with nothing newer seen, it is the clock', PU.stamp(0) === later - 600000 && PU.stamp(undefined) === later - 600000);
} finally { Date.now = realNow; }

if (failed) { console.log(failed + ' FAILED'); process.exit(1); }
