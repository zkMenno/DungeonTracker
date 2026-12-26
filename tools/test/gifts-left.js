// Unit test of the one count of given items (#801, server/pb_hooks/gifts_utils.js giftsLeft) and its pure checks,
// without a server. Why: the server refuses a gift past what is left and the sheet subtracts what was given with the
// same function, so a mistake here gives items away twice or hides items a player still has.
//   • 5 arrows, 2 then 2 given, 3 removed on D&D Beyond → the gifts show 0 and 1, and 1 is left to give
//   • a pending take request for 3 leaves 5 to give until it is Given
//   • a removal counts once (#872): the issue's potion case, a count that rose between gifts, a decline; and a property
//     test over 12,000 random histories of the routes' steps (never more given than the giver has, and four more)
//   • the server's copy and the copy built the way tools/build.js puts a shared helper in the engine agree
//   • the request checks, finding an item (D&D Beyond, custom, added, a full container, a drop) and the copied item (D6)
//   • #942: a gift whose sheet entry (as giftsSettle makes it, at its largest) is exactly 1400 passes, one more is
//     refused, and that entry passes the engine's own addBody (1500), read from src/engine/02-boot.js; an item past the
//     item column's 4096 bytes (as PocketBase stores it) is refused, one at it passes; an é-heavy one counts characters
//   • an item's properties: texts only, on every way in and on the sheet (26 Dec 2026)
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
const was = G.giftsLeft([a1, b1], 3), st1 = G.settle([a1, b1], 3, 'b1'), now1 = G.giftsLeft([Object.assign({}, a1, { fromBase: st1.a1 ?? a1.fromBase })], 3);
check('a newer gift at 0 removed: the older gift keeps what it had (2 of 3), nothing worth more than the giver has', was.rows.a1 === 2 && was.rows.b1 === 0 && now1.rows.a1 === 2, [was, now1, st1]);
const b2 = Object.assign({}, b1, { qty: 5 });   // 5 of the 5 left at 10
sk = G.shrinkTo([a1, b2], 'b1', 3);
const aft2 = G.giftsLeft([Object.assign({}, a1, { fromBase: sk.bases.a1 ?? a1.fromBase }), Object.assign({}, b2, { qty: sk.qty, fromBase: sk.bases.b1 })], 3);
check('…the newer one accepted shrunk: the older still 2, the newer what is left (1), 0 left to give', sk.qty === 1 && aft2.rows.a1 === 2 && aft2.rows.b1 === 1 && aft2.left === 0, [sk, aft2]);
check('…a whole or an empty gift isn\'t shrunk', G.shrinkTo([p1], 'p1', 2) === null && G.shrinkTo([p1], 'p1', 0) === null);

// ── a removal counts once (#872) ──
const apply = (rows, bases, gone) => rows.filter(x => x.id !== gone).map(x => Object.assign({}, x, x.id in bases ? { fromBase: bases[x.id] } : {}));
const p9 = { id: 'p9', qty: 3, fromBase: 9, state: 'accepted', created: 'a' }, p6 = { id: 'p6', qty: 6, fromBase: 6, state: 'pending', created: 'b' };
r = G.giftsLeft([p9, p6], 3);
check('#872 9 potions, 3 given and accepted, recorded on D&D Beyond (6), the other 6 given, 3 drunk: the pending gift shows 3, not 6, and nothing is left',
  r.rows.p6 === 3 && r.rows.p9 === 0 && r.left === 0, r);
sk = G.shrinkTo([p9, p6], 'p6', 3) || { qty: p6.qty, bases: {} }; const pa = apply([p9, p6], sk.bases).map(x => x.id === 'p6' ? Object.assign(x, { qty: sk.qty, state: 'accepted' }) : x);
r = G.giftsLeft(pa, 3);
check('…its Accept hands over 3, which still count whole afterwards, and the recorded gift stays at 0', sk.qty === 3 && r.rows.p6 === 3 && r.rows.p9 === 0 && r.left === 0, [sk, r]);
const u7 = { id: 'u7', qty: 3, fromBase: 7, state: 'pending', created: 'a' }, u13 = { id: 'u13', qty: 8, fromBase: 13, state: 'pending', created: 'b' };
r = G.giftsLeft([u7, u13], 4);
check('#872 7 arrows, 3 given; a sync to 13, 8 given; down to 4: the gifts show 0 and 2, never more than the 4 there are', r.rows.u7 === 0 && r.rows.u13 === 2 && r.left === 2, r);
const d1 = { id: 'd1', qty: 4, fromBase: 10, state: 'pending', created: 'a' }, d2 = { id: 'd2', qty: 4, fromBase: 10, state: 'accepted', created: 'b' };
r = G.giftsLeft([d1, d2], 7); const r2 = G.giftsLeft(apply([d1, d2], G.settle([d1, d2], 7, 'd1'), 'd1'), 7);
check('#872 10 potions, 4 given (pending) and 4 given (accepted), 3 drunk: declining the first keeps the accepted gift at 4 (3 left to give, not 6)',
  r.rows.d1 === 1 && r.rows.d2 === 4 && r2.rows.d2 === 4 && r2.left === 3, [r, r2]);

const ls = { id: 'ls', qty: 5, fromBase: 5, state: 'pending', created: 'a' };
check('#872 attack: 5 added potions all given, 3 drunk on a phone that hadn\'t seen the gift (spent 3): Accept hands over 2, not 5',
  G.handOver([ls], 'ls', 5, 3) === 2 && G.shrinkTo([ls], 'ls', 5, 3).qty === 2 && G.handOver([ls], 'ls', 5, 5) === 0 && G.shrinkTo([ls], 'ls', 5, 0) === null);

const lb = { id: 'lb', qty: 2, fromBase: 10, state: 'accepted', created: 'a' }, lb7 = Object.assign({}, lb, { fromBase: Math.min(10, 10 - 3) });
check('#872 attack: 10 potions, 2 given, 3 dropped on the Gear tab, then Accept (base stored at 10 − 3): recording the drop on D&D Beyond (7) leaves the gift whole, 5 to give, not 7',
  G.giftsLeft([lb7], 7).rows.lb === 2 && G.giftsLeft([lb7], 7).left === 5 && G.giftsLeft([lb], 7).left === 7);

// ── the property test (#872): random histories through the routes' steps, five things that must always hold ──
// Steps as gifts.pb.js takes them: give (POST /api/gifts: qty ≤ left − dropped), ask (/take), Give (accept of an ask:
// qty ≤ what is left, fromBase now), accept (a gift at 0: dropUsedUp; partly used: shrinkTo), decline or take back
// (dropRow: settle, delete; also a side that left the campaign), the list read (GET: dropAllUsedUp), a drop on the Gear
// tab or an added item's spent uses (lost, sometimes from a phone that hadn't seen the gifts), the drops recorded on
// D&D Beyond, D&D Beyond down or up (a sync; drops reset). (A drop after an Accept, then recorded, still comes off that
// gift: telling it from "recorded the gift" needs a stored field, Menno's call on #872.) Before #872 about 1 in 7 of these broke "never more given than the count".
function sim(seeds, steps) {
  const bad = {};
  for (let seed = 1; seed <= seeds; seed++) {
    let s32 = seed * 7919; const rnd = n => { s32 = (s32 * 1103515245 + 12345) & 0x7fffffff; return Math.floor(s32 / 0x80000000 * n); };
    let now = 1 + rnd(12), lost = 0, rows = [], t = 0;
    const gl = () => G.giftsLeft(rows, now), no = (k, d) => { if (!bad[k]) bad[k] = { seed, d }; };
    const settleOut = x => { const pre = gl().rows, b = G.settle(rows, now, x.id); rows = rows.filter(y => y !== x); rows.forEach(y => { if (y.id in b) y.fromBase = b[y.id]; });
      const post = gl().rows; for (const k in post) if (post[k] !== pre[k]) no('a settle changes another gift', [k, pre[k], post[k]]); };
    const add = (qty, ask) => rows.push({ id: 'r' + (++t), qty, fromBase: ask ? now : now - lost, state: 'pending', ask, created: String(t).padStart(5, '0') });
    for (let i = 0; i < steps; i++) {
      const was = gl(), pend = rows.filter(x => x.state === 'pending'), op = rnd(10); let down = false, got = null, dropRec = false;
      if (op <= 1) { const l = was.left - lost; if (l >= 1) add(1 + rnd(l), false); }
      else if (op === 2) add(1 + rnd(5), true);
      else if (op === 3 && pend.length) {
        const x = pend[rnd(pend.length)];
        if (x.ask) { const l = was.left - lost; if (l <= 0) rows = rows.filter(y => y !== x); else { x.qty = Math.min(x.qty, l); x.fromBase = now - lost; x.late = false; x.state = 'accepted'; got = [x, l]; } }
        else if (!(G.handOver(rows, x.id, now, lost) > 0)) settleOut(x);
        else {
          const cap = Math.min(was.rows[x.id], was.rows[x.id] + was.left - lost), sh = G.shrinkTo(rows, x.id, now, lost);
          if (sh) { x.qty = sh.qty; rows.forEach(y => { if (y.id in sh.bases) y.fromBase = sh.bases[y.id]; }); }
          const mid = gl().rows; for (const k in mid) if (k !== x.id && mid[k] !== was.rows[k]) no('a shrunk Accept changes another gift', k);
          if (lost) x.fromBase = Math.min(x.fromBase, now - lost);
          x.late = false;   // (its base is now below the drops)
          x.state = 'accepted'; got = [x, cap];
        }
      } else if (op === 4 && pend.length) { const x = pend[rnd(pend.length)]; if (x.ask) rows = rows.filter(y => y !== x); else settleOut(x); }
      else if (op === 5) pend.forEach(x => { if (!x.ask && rows.includes(x) && !(gl().rows[x.id] > 0)) settleOut(x); });
      else if (op === 6) { const l = rnd(4) ? was.left - lost : now - lost; if (l > 0) { lost += 1 + rnd(l); rows.forEach(x => { x.late = true; }); } }   // 1 in 4 from a phone that hadn't seen the gifts
      else if (op === 7 && lost && lost <= was.left) { now -= lost; lost = 0; down = true; dropRec = true; }   // the drops recorded on D&D Beyond
      else if (op <= 8) { if (now) { now -= 1 + rnd(now); lost = 0; down = true; } }
      else { now += 1 + rnd(6); lost = 0; }
      const aft = gl(), given = Object.values(aft.rows).reduce((a, b) => a + b, 0);
      if (given > now) no('more given than the giver has', [given, now]);
      if (got && got[0].qty > got[1]) no('an Accept hands over more than was left (after drops)', [got[0].qty, got[1]]);
      if (got && aft.rows[got[0].id] !== got[0].qty) no('a just-accepted gift doesn\'t count whole', got[0].qty);
      if (dropRec) rows.forEach(x => { if (!(x.ask && x.state === 'pending') && !x.late && x.id in was.rows && aft.rows[x.id] < was.rows[x.id]) no('recording drops made before a give or an Accept takes them off that gift', x.id); });
      if (!down) rows.forEach(x => { if (x.state === 'accepted' && (!got || x !== got[0]) && x.id in was.rows && aft.rows[x.id] < was.rows[x.id]) no('an accepted gift shrinks without a D&D Beyond removal', x.id); });
    }
  }
  return bad;
}
const ps = sim(10000, 14), pl = sim(2000, 100);
check('#872 property test, 10,000 random histories of 14 steps: never more given than the count, an Accept never hands over more than was left, '
  + 'an accepted gift counts whole and shrinks only with a D&D Beyond removal, a settle or a shrink changes no other gift', !Object.keys(ps).length, ps);
check('…and 2,000 histories of 100 steps', !Object.keys(pl).length, pl);

// ── the engine's copy (tools/build.js shared(): the file inside a function with its own module object) ──
const src = fs.readFileSync(path.join(__dirname, '../../server/pb_hooks/gifts_utils.js'), 'utf8');
const E = new Function('const module = { exports: {} };\n' + src.trim() + '\nreturn module.exports;')();
const cases = [[[g1, g2], 5], [[g1, g2], 2], [[ask, g1], 4], [[g2], 1], [[p9, p6], 3], [[u7, u13], 4], [[d1, d2], 7]];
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

// ── how big a gift may be (#942): the entry the receiver's sheet makes of it must fit the engine's addBody ──
const boot = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'engine', '02-boot.js'), 'utf8');
const { addBody } = new Function(boot.slice(boot.indexOf('const ADD_MAX'), boot.indexOf('// a value\'s own change time')) + '; return { addBody };')();
// the entry giftsSettle (engine §11) makes of a gift, at its largest: qty 99, an 80-character giver all '"' (JSON's
// worst escape), its flags and times, props [] as addBody sets it
const settled = g => ({ inv: Object.assign({}, g, { id: 'add-g' + 'a'.repeat(15), qty: 99, from: '"'.repeat(80), equipped: false, attuned: false, added: true,
  props: Array.isArray(g.props) ? g.props : [] }), had: 9999, at: 9999999999999 });
const units = g => JSON.stringify(settled(g)).length;
// bytes as PocketBase stores the item column: UTF-8, with & < > U+2028 U+2029 written as 6-byte \u escapes
const stored = g => Buffer.byteLength(JSON.stringify(g)) + 5 * (JSON.stringify(g).match(/[&<>\u2028\u2029]/g) || []).length;
// a sword padded in its properties (strings of 100) with k characters c
const sword = (k, c) => { const p = []; for (let r = k; r > 0; r -= 100) p.push((c || 'p').repeat(Math.min(100, r))); return { id: 31, name: 'Padded Sword', filter: 'Weapon', damage: '1d6', props: ['Light'].concat(p) }; };
const at = (k, c) => G.giftItem(sword(k, c), 1);
let k = 0; while (k < 3000 && at(k) && units(at(k)) < 1400) k++;
const g1400 = at(k), g1401 = at(k + 1);
check('#942 an item whose sheet entry is exactly 1400 passes giftItem', !!g1400 && units(g1400) === 1400 && k % 100 !== 0, [k, g1400 && units(g1400)]);
check('#942 …one character more: null (staging stored it, and the sheet dropped it after Accept)', g1401 === null, g1401 && units(g1401));
check('#942 …the server measures it the same way (size)', typeof G.size === 'function' && !!g1400 && G.size(g1400) === 1400);
if (g1400) {
  const v = Object.assign(settled(g1400), { at: Date.now(), t: Date.now(), spent: 999, entered: true });
  check('#942 …that entry, with t, spent 999 and entered, passes the engine\'s own addBody (1500)', !!addBody(v, v.inv.id), JSON.stringify(v).length);
}
let n = 0; while (n < 3000 && at(n, '&') && stored(at(n, '&')) <= 4096) n++;
check('#942 an &-padded item at the item column\'s 4096 bytes passes; one & more: null (6 bytes each, under 1400 characters)',
  n > 0 && !!at(n - 1, '&') && stored(at(n - 1, '&')) > 4090 && at(n, '&') === null && units(sword(n, '&')) < 1400, [n, at(n - 1, '&') && stored(at(n - 1, '&'))]);
const e1 = at(900, 'é');
check('#942 an é-heavy item under 1400 characters passes (counted as the sheet counts, not in bytes)', !!e1 && units(e1) < 1400 && Buffer.byteLength(JSON.stringify(e1)) > 1400, e1 && units(e1));

// ── an item's properties are texts only (26 Dec 2026): anything else stopped the receiver's sheet at its start ──
const ODD = [['numbers, null and a list among texts', [1, 'Finesse', null, { a: 1 }, ['x'], 'Light <b>'], ['Finesse', 'Light ‹b>']], ['numbers only', [1], []], ['a text', 'Finesse', []], ['an object', { a: 'b' }, []]];
ODD.forEach(([what, props, want]) => {
  const inv = { id: 'add-odd1', name: 'Odd Blade', filter: 'Weapon', damage: '1d6', props }, eq = v => JSON.stringify(v) === JSON.stringify(want);
  const H = require('../../server/pb_hooks/homebrew_utils.js'), hb = H.entry({ name: 'Odd', filter: 'Weapon', sheet: { props } }, {}), got = [G.giftItem(inv, 1).props, G.plain({ props }, 1).props, hb.props,
    H.checkItem({ name: 'Odd', sheet: { props } }).sheet.props, addBody({ inv, had: 0, at: 1 }, 'add-odd1').inv.props];
  check('props as ' + what + ': a gift, a chest item, a homebrew gift, a saved homebrew item and the sheet keep the texts only', got.every(eq), got);
});
const BOOBY = { toString: 1, valueOf: 1 }, textOk = o => { try { return Object.values(o).every(v => Array.isArray(v) || typeof String(v) === 'string'); } catch (_) { return false; } };
{ const f = { damage: BOOBY, dmgType: BOOBY, uses: { max: BOOBY } }, inv = Object.assign({ id: 'add-odd1', name: 'Odd Blade', filter: 'Weapon', type: BOOBY, props: [] }, f), H = require('../../server/pb_hooks/homebrew_utils.js');
  check('fields that can\'t be turned into text (stored keys toString, valueOf): cleaned on every way in and on the sheet', [G.giftItem(inv, 1), H.entry({ name: 'Odd', filter: 'Weapon', sheet: f }, {}), H.checkItem({ name: 'Odd', sheet: f }).sheet,
    addBody({ inv, had: 0, at: 1 }, 'add-odd1').inv].every(textOk) && !textOk(inv)); }
check('extra damage dice on an added item (none ever has them): the sheet drops them', !('xdmg' in addBody({ inv: { name: 'Odd', props: [], xdmg: 5 }, had: 0, at: 1 }, 'add-odd1').inv));

process.exit(failed ? 1 : 0);
