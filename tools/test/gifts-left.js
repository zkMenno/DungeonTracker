// Unit test of the one count of given items (#801, server/pb_hooks/gifts_utils.js giftsLeft) and its pure checks,
// without a server. Why: the server refuses a gift past what is left and the sheet subtracts what was given with the
// same function, so a mistake here gives items away twice or hides items a player still has.
//   • 5 arrows, 2 then 2 given, 3 removed on D&D Beyond → the gifts show 0 and 1, and 1 is left to give
//   • a pending take request for 3 leaves 5 to give until it is Given
//   • the server's copy and the copy built the way tools/build.js puts a shared helper in the engine agree
//   • the request checks, finding an item (D&D Beyond, custom, added, a full container, a drop) and the copied item (D6)
// Run: node tools/test/gifts-left.js (bash tools/test.sh lint). Prints PASS/FAIL per check, exits 1 on a failure.
const fs = require('fs'), path = require('path');
const G = require('../../server/pb_hooks/gifts_utils.js');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = (f, b) => { try { f(b); return false; } catch (_) { return true; } };

// ── the one count ──
const g1 = { id: 'g1', qty: 2, fromBase: 5, state: 'accepted', created: '2026-12-10 10:00:00' };
const g2 = { id: 'g2', qty: 2, fromBase: 5, state: 'pending', created: '2026-12-10 10:05:00' };
let r = G.giftsLeft([g2, g1], 5);
check('5 arrows, 2 then 2 given: both gifts whole, 1 left', r.left === 1 && r.rows.g1 === 2 && r.rows.g2 === 2, r);
r = G.giftsLeft([g1, g2], 2);
check('…then 3 removed on D&D Beyond: the gifts show 0 and 1 (oldest first), 1 left', r.left === 1 && r.rows.g1 === 0 && r.rows.g2 === 1, r);
const ask = { id: 'a1', qty: 3, fromBase: 5, state: 'pending', ask: true, created: '2026-12-10 10:01:00' };
r = G.giftsLeft([ask], 5);
check('a pending take request for 3 takes nothing off: 5 left to give', r.left === 5 && !('a1' in r.rows), r);
r = G.giftsLeft([Object.assign({}, ask, { state: 'accepted' })], 5);
check('…once Given it counts like a gift: 2 left', r.left === 2 && r.rows.a1 === 3, r);
r = G.giftsLeft([{ id: 'x', qty: 2, fromBase: 5, state: 'accepted', created: 'a' }, { id: 'y', qty: 1, fromBase: 8, state: 'accepted', created: 'b' }], 8);
check('3 more added on D&D Beyond after a gift: nothing is taken off (8 - 3 = 5 left)', r.left === 5 && r.rows.x === 2 && r.rows.y === 1, r);
r = G.giftsLeft([g1], 0);
check('the item gone from the sheet: the gift shows 0, nothing left', r.left === 0 && r.rows.g1 === 0, r);
check('no rows, odd counts: what the sheet has, never below 0', G.giftsLeft([], 4).left === 4 && G.giftsLeft(null, -2).left === 0 && G.giftsLeft(undefined, 'x').left === 0);

// ── a partly used-up gift accepted (shrinkTo) ──
const p1 = { id: 'p1', qty: 2, fromBase: 2, state: 'pending', created: 'a' };
let sk = G.shrinkTo([p1], 'p1', 1);
check('2 potions given, 1 drunk on D&D Beyond: accepted as 1, its fromBase follows (nothing left to give)', sk && sk.qty === 1 && sk.bases.p1 === 1
  && G.giftsLeft([Object.assign({}, p1, { qty: 1, fromBase: 1 })], 1).left === 0 && G.giftsLeft([Object.assign({}, p1, { qty: 1, fromBase: 1 })], 1).rows.p1 === 1, sk);
const q1 = { id: 'q1', qty: 2, fromBase: 6, state: 'accepted', created: 'a' }, q2 = { id: 'q2', qty: 3, fromBase: 6, state: 'pending', created: 'b' };
sk = G.shrinkTo([q1, q2], 'q2', 2);   // 4 removed: q1 at 0, q2 keeps 1
const after = G.giftsLeft([Object.assign({}, q1, { fromBase: sk.bases.q1 ?? q1.fromBase }), Object.assign({}, q2, { qty: sk.qty, fromBase: sk.bases.q2 })], 2);
check('…with an older gift already at 0: the counts stay the same after shrinking (0 and 1, 1 left)', sk.qty === 1 && after.rows.q1 === 0 && after.rows.q2 === 1 && after.left === 1, [sk, after]);
// the count rose between two gifts (a sync), then fell: removing or shrinking the newer one never raises the older
// (review of ec47de3: 6 arrows, 5 to Pip; a sync to 10, 2 to Bree; down to 3 → Pip 2, Bree 0; deleting Bree's gave Pip 4)
const a1 = { id: 'a1', qty: 5, fromBase: 6, state: 'pending', created: 'a' }, b1 = { id: 'b1', qty: 2, fromBase: 10, state: 'pending', created: 'b' };
const rb = G.rebase([a1, b1], 3, 2, 'b1'), was = G.giftsLeft([a1, b1], 3), now1 = G.giftsLeft([Object.assign({}, a1, { fromBase: rb.a1 ?? a1.fromBase })], 3);
check('a newer gift at 0 removed: the older gift keeps what it had (2 of 3), nothing worth more than the giver has', was.rows.a1 === 2 && was.rows.b1 === 0 && now1.rows.a1 === 2 && !('a1' in rb), [was, now1, rb]);
const b2 = Object.assign({}, b1, { qty: 5 });   // 5 of the 5 left at 10 sk = G.shrinkTo([a1, b2], 'b1', 3);
const aft2 = G.giftsLeft([Object.assign({}, a1, { fromBase: sk.bases.a1 ?? a1.fromBase }), Object.assign({}, b2, { qty: sk.qty, fromBase: sk.bases.b1 })], 3);
check('…the newer one accepted shrunk: the older still 2, the newer what is left (1), 0 left to give', sk.qty === 1 && aft2.rows.a1 === 2 && aft2.rows.b1 === 1 && aft2.left === 0, [sk, aft2]);
check('…a whole or an empty gift isn\'t shrunk', G.shrinkTo([p1], 'p1', 2) === null && G.shrinkTo([p1], 'p1', 0) === null);

// ── the engine's copy (tools/build.js shared(): the file inside a function with its own module object) ──
const src = fs.readFileSync(path.join(__dirname, '../../server/pb_hooks/gifts_utils.js'), 'utf8');
const E = new Function('const module = { exports: {} };\n' + src.trim() + '\nreturn module.exports;')();
const cases = [[[g1, g2], 5], [[g1, g2], 2], [[ask, g1], 4], [[g2], 1]];
check('the server and the engine copy agree on every case', cases.every(([rows, n]) => JSON.stringify(E.giftsLeft(rows, n)) === JSON.stringify(G.giftsLeft(rows, n))));
check('…and the file has no PocketBase globals at its top (loads in plain node and in a page)', typeof E.giftsLeft === 'function' && !/^\s*(\$app|routerAdd|new Record)/m.test(src));

// ── request checks ──
const C = 'abcdefghij12345', D = 'zyxwvutsrq54321';
const ok = G.checkGive({ from: C, to: D, src: '1081762489', qty: 2, campaign: '999' });
check('a give is read with only its four fields (a campaign in the body is ignored)', JSON.stringify(ok) === JSON.stringify({ from: C, to: D, src: '1081762489', qty: 2 }), ok);
check('refused: qty 0, 100 or 1.5, a bad id, a bad src, from = to', throws(G.checkGive, { from: C, to: D, src: '1', qty: 0 }) && throws(G.checkGive, { from: C, to: D, src: '1', qty: 100 })
  && throws(G.checkGive, { from: C, to: D, src: '1', qty: 1.5 }) && throws(G.checkGive, { from: 'x', to: D, src: '1', qty: 1 }) && throws(G.checkGive, { from: C, to: D, src: '../1', qty: 1 })
  && throws(G.checkGive, { from: C, to: C, src: '1', qty: 1 }) && throws(G.checkGive, null));
check('src: a D&D Beyond id, custom-<id> and add-<id> pass', ['123', 'custom-7', 'add-mabc1234wxyz', 'add-gabcdefghij12345'].every(s => !throws(G.checkGive, { from: C, to: D, src: s, qty: 1 })));
check('a take request: by, from, src, qty; by = from refused', G.checkTake({ by: D, from: C, src: '5', qty: 1 }).by === D && throws(G.checkTake, { by: C, from: C, src: '5', qty: 1 }));

// ── finding an item ──
const data = { inventory: [{ id: 11, name: 'Arrows', qty: 20 }, { id: 12, name: 'Backpack', qty: 1, isContainer: true }, { id: 13, name: 'Rope', qty: 1, cont: 12 },
  { id: 14, name: 'Pouch', qty: 1, isContainer: true }, { id: 'custom-3', name: 'Lucky coin', qty: 1, custom: true }] };
const state = { gear: { '11:q': 20, '11:lost': 3 }, addm: { 'add-mabc1234wxyz': { inv: { name: 'Goblin dagger', qty: 2, desc: 'long text' } }, 'add-old': { gone: 5 } } };
let it = G.itemOn(data, state, '11');
check('a D&D Beyond item: its count, and what was dropped on the Gear tab', it && it.qty === 20 && it.lost === 3 && !it.full, it);
it = G.itemOn(data, { gear: { '11:q': 18, '11:lost': 3 } }, '11');
check('…a drop from before D&D Beyond\'s count changed no longer counts', it && it.lost === 0, it);
check('a container holding items is full; an empty one isn\'t', G.itemOn(data, {}, '12').full && !G.itemOn(data, {}, '14').full);
check('a custom item and an added one are found; a removed (gone) one and a missing id aren\'t',
  G.itemOn(data, {}, 'custom-3').qty === 1 && G.itemOn(data, state, 'add-mabc1234wxyz').qty === 2 && !G.itemOn(data, state, 'add-old') && !G.itemOn(data, state, '99') && !G.itemOn(null, null, '11'));

// ── what a gift carries (D6, D7, D10) ──
const gi = G.giftItem({ id: 11, name: 'Flame <b>Tongue', qty: 1, equipped: true, attuned: true, attune: true, desc: 'A long description', text: 'x'.repeat(400), damage: '1d8', filter: 'Weapon' }, 1);
check('the copy: Add item\'s fields, unequipped, unattuned, no description or inventory id, markup made harmless, text ≤ 260',
  gi && gi.qty === 1 && gi.equipped === false && !('attuned' in gi) && gi.attune === true && !('desc' in gi) && !('id' in gi) && gi.name === 'Flame ‹b>Tongue' && gi.text.length === 260 && gi.damage === '1d8', gi);
check('…an item without a name isn\'t copied', G.giftItem({ name: '  ' }, 1) === null);

process.exit(failed ? 1 : 0);
