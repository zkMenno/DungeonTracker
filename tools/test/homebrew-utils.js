// Unit test of a DM homebrew item's checks and the snapshot its gift carries (#766, server/pb_hooks/homebrew_utils.js;
// spec: project doc claude/homebrew-items-spec.md, "Acceptance checks"), without a server. Why: an accepted gift becomes
// an ordinary added item on the player's sheet, which the engine drops when its entry is over addBody's 1500 bytes; the
// server must refuse such an item at Give, not lose it on the sheet.
//   • entry() of an item padded to exactly 1400 bytes passes; one byte more: refused
//   • that entry, after giftsSettle's fields, equip, "Show to party" (party), t, entered and spent, passes the engine's
//     own addBody, read from src/engine/02-boot.js
//   • the description is cut to 260 characters (more: true), "<b>" is stored as "‹b>"
//   • a chest-style entry (no library item) still carries dm and tbl, and no picture key
//   • who is Hidden, for a gift and for a chest's seats, comes from a character's small columns, never its whole sheet (#1151)
//   • checkItem: a 61-character name, a 2,001-character text, a bad kind, sheet fields over 1 KB: refused
// Run: node tools/test/homebrew-utils.js (bash tools/test.sh lint). Prints PASS/FAIL per check, exits 1 on a failure.
const fs = require('fs'), path = require('path');
const H = require('../../server/pb_hooks/homebrew_utils.js');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };

// the engine's addBody, as the sheet runs it (its source, not a copy)
const boot = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'engine', '02-boot.js'), 'utf8');
const a = boot.indexOf('const ADD_MAX'), z = boot.indexOf('// a value\'s own change time');
const E = new Function(boot.slice(a, z) + '; return { addBody, ADD_MAX };')();

const T = 'tbl123456789abc', HB = 'hb0123456789abc';
const base = { name: 'Flame Tongue Shortsword (homebrew)', filter: 'Weapon', base: 'Shortsword', rarity: 'Rare', attune: true, charges: 50, weight: 2, cost: 5000,
  sheet: { damage: '1d6', dmgType: 'Piercing', props: ['Finesse', 'Light'], range: 5, attackType: 1, category: 1, bonus: 0 } };
// items padded in the weapon's properties (strings of at most 100 characters): k characters of padding. The text past
// 260 is cut, so it can't pad. One more character is one more byte (while it doesn't start a new string).
function padded(k) {
  const pad = []; for (let r = k; r > 0; r -= 100) pad.push('p'.repeat(Math.min(100, r)));
  return H.checkItem(Object.assign({}, base, { text: 'Burns. '.repeat(60), sheet: Object.assign({}, base.sheet, { props: base.sheet.props.concat(pad) }) }));
}
const sizeAt = k => { try { return H.size(H.entry(padded(k), { hb: HB, tbl: T })); } catch (_) { return Infinity; } };
let k0 = 0; while (k0 < 1500 && sizeAt(k0) < 1400) k0++;
const at1400 = padded(k0), at1401 = padded(k0 + 1);
check('(set-up) an item whose entry is exactly 1400 bytes, and one with a character more', sizeAt(k0) === 1400 && k0 % 100 !== 0, [k0, sizeAt(k0)]);
let e = null; try { e = H.entry(at1400, { hb: HB, tbl: T }); } catch (_) {}
check('entry() of an item at 1400 bytes passes', !!e && H.size(e) === 1400, e && H.size(e));
check('…one byte more: refused (the route answers 400)', throws(() => H.entry(at1401, { hb: HB, tbl: T })));
if (e) {
  // what giftsSettle adds (qty 99, an 80-character giver, flags, times), then equip, Show to party, a sync's spent, entered and t
  const id = 'add-g' + 'a'.repeat(15);
  const v = { inv: Object.assign({}, e, { id, qty: 99, from: 'F'.repeat(80), equipped: true, attuned: true, added: true, party: true }),
    had: 9999, at: Date.now(), t: Date.now(), entered: true, spent: 999 };
  const b = E.addBody(v, id);
  check('…that entry after giftsSettle, equip, party, t, entered and spent passes the engine\'s addBody (1500)', !!b && b.inv.party === true && b.inv.dm === true, b ? JSON.stringify(b).length : null);
  check('…it carries dm, tbl, the picture key and more', e.dm === true && e.tbl === T && e.pic === 'h' + HB && e.more === true, e);
  check('…the description cut to 260 characters', e.text.length === 260, e.text.length);
}
const tag = H.entry(H.checkItem({ name: '<b>Bold</b> blade', text: '<b>hot</b>' }), { hb: HB, tbl: T });
check('<b> is stored as ‹b> (name and text), a short text has more: false', tag.name === '‹b>Bold‹/b> blade' && tag.text === '‹b>hot‹/b>' && tag.more === false, tag);
const chest = H.entry(H.checkItem({ name: 'Potion of Healing', filter: 'Potion', text: 'You regain 2d4 + 2 Hit Points.' }), { tbl: T });
check('a chest-style entry (no library item) carries dm and tbl, and no picture key', chest.dm === true && chest.tbl === T && chest.pic === '', chest);
check('a potion goes in the pack, a weapon on the person', chest.inPack === true && e && e.inPack === false);

// ── checkItem ──
check('a 60-character name passes', !throws(() => H.checkItem({ name: 'n'.repeat(60) })));
check('a 61-character name: refused', throws(() => H.checkItem({ name: 'n'.repeat(61) })));
check('no name: refused', throws(() => H.checkItem({ name: '  ' })));
check('a 2,000-character text passes', !throws(() => H.checkItem({ name: 'x', text: 't'.repeat(2000) })));
check('a 2,001-character text: refused', throws(() => H.checkItem({ name: 'x', text: 't'.repeat(2001) })));
check('a kind not on the list: refused', throws(() => H.checkItem({ name: 'x', filter: 'Spaceship' })));
check('a rarity not on the list: refused', throws(() => H.checkItem({ name: 'x', rarity: 'Mythic' })));
check('charges 51 or 1.5: refused', throws(() => H.checkItem({ name: 'x', charges: 51 })) && throws(() => H.checkItem({ name: 'x', charges: 1.5 })));
check('weight over 2,000 lb: refused', throws(() => H.checkItem({ name: 'x', weight: 2001 })));
check('sheet fields over 1 KB: refused', throws(() => H.checkItem({ name: 'x', sheet: { props: Array(20).fill('p'.repeat(60)) } })));
const k = H.checkItem({ name: 'x', sheet: { damage: '1d8', owner: 'me', script: '<x>' } });
check('sheet keeps only the sheet fields', JSON.stringify(k.sheet) === '{"damage":"1d8"}', k.sheet);
check('weight is kept to 0.01 lb (2 kg typed as 4.444… lb)', H.checkItem({ name: 'x', weight: 2 / 0.45 }).weight === 4.44);
// ── checkGive ──
check('give: "all" or 1 to 12 character ids, qty 1 to 99', !throws(() => H.checkGive({ table: T, to: 'all', qty: 1 })) && throws(() => H.checkGive({ table: T, to: [], qty: 1 }))
  && throws(() => H.checkGive({ table: T, to: ['bad'], qty: 1 })) && throws(() => H.checkGive({ table: T, to: 'all', qty: 100 })));
// ── who is Hidden, without the sheet (#1151: a pick at a table of six loaded about 50 whole sheets) ──
// a stand-in for PocketBase: three characters' small columns; asking for a whole character is noted
const VIS = { aaaaaaaaaaaaaaa: 'hidden', bbbbbbbbbbbbbbb: 'party', ccccccccccccccc: '' }, whole = [];
global.DynamicModel = function (o) { Object.assign(this, o); };
const app = { findRecordById: (c, id) => { whole.push(c + '/' + id); if (!(id in VIS)) throw new Error('none'); return { getString: () => VIS[id] }; },
  db: () => ({ newQuery: () => ({ bind: p => ({ one: r => { if (!(p.id in VIS)) throw new Error('none'); r.id = p.id; r.visibility = VIS[p.id]; } }) }) }),
  findRecordsByFilter: () => Object.keys(VIS).concat('ddddddddddddddd').map(c => ({ getString: f => (f === 'character' ? c : f + ' ' + c[0]) })) };
check('Hidden, shared, no sharing saved, and a character that is gone (counts as Hidden)', JSON.stringify(Object.keys(VIS).concat('ddddddddddddddd').map(c => H.hiddenChar(app, c))) === '[true,false,false,true]');
const seats = require('../../server/pb_hooks/chests_utils.js').seatsOf(app, { id: T });
check('a chest\'s seats: each with its sharing, the character that is gone left out', JSON.stringify(Object.values(seats).map(x => [x.name, x.user, x.vis, x.hid])) === '[["name a","user a","hidden",true],["name b","user b","party",false],["name c","user c","",false]]', seats);
check('…and no whole character was read for either', !whole.length, whole);
process.exit(failed ? 1 : 0);
