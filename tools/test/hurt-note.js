// A player's hit and the DM's save in the same instant (#1181): server/pb_hooks/table_utils.js hurtFoe notes the hit for
// the DM's next save (keepHurts) before its transaction ends. Noted after it, a save in between found nothing and wrote
// the enemy's old HP back. A real server hits that gap a few times in a thousand, so here stand-ins hold it open:
//   • the note is there when the transaction is about to end, and a save on the older version then gets the hit
//   • a transaction that fails takes its own note out again and leaves another player's
//   • one that threw although the hit was stored (PocketBase does that when a step after the commit fails) keeps it
//   • the table screen's keys (#1202): refused and "again" change nothing and note nothing; the key is stored once
// Run: node tools/test/hurt-note.js (part of bash tools/test.sh lint). Prints PASS/FAIL, exits non-zero on a failure.
const path = require('path');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const HOOKS = path.join(__dirname, '../../server/pb_hooks'), T = 'tbl000000000001', mem = new Map();
let db, ids = 0;   // db: the stored fight {data, v}
const record = (id, o) => ({ id, get: k => o[k], getString: k => typeof o[k] === 'string' ? o[k] : JSON.stringify(o[k] === undefined ? '' : o[k]), getInt: k => Number(o[k]) || 0, set: (k, v) => { o[k] = v; }, o });
const reader = src => ({
  findRecordById: (c, id) => c === 'tables' ? record(T, { dm: 'usrdm0000000001' }) : id === 'fight0000000001' ? record(id, src()) : (() => { throw new Error('none'); })(),
  findFirstRecordByFilter: c => { if (c === 'foe_fights') return record('fight0000000001', src()); throw new Error('none'); },
  findRecordsByFilter: () => [], countRecords: () => 0,
});
let end = () => {}, fail = '';   // end: what happens just before the commit; fail: "rollback" or "after" (stored, then a throw)
global.__hooks = HOOKS;
global.$security = { randomString: () => 'note' + (++ids), randomStringWithAlphabet: () => 'x' + (++ids), sha256: s => s };
global.$app = Object.assign(reader(() => db), {
  store: () => ({ get: k => mem.get(k), set: (k, v) => mem.set(k, v), setFunc: (k, f) => mem.set(k, f(mem.get(k))), remove: k => mem.delete(k) }),
  runInTransaction: fn => {
    const mine = JSON.parse(JSON.stringify(db)), tx = Object.assign(reader(() => mine), { save: () => {} });
    fn(tx); end();
    if (fail === 'rollback') throw new Error('disk full');
    db = JSON.parse(JSON.stringify(mine));
    if (fail === 'after') throw new Error('a step after the commit');
  } });
const log = console.log; const U = require(path.join(HOOKS, 'table_utils.js'));
const quiet = fn => { console.log = () => {}; try { return fn(); } finally { console.log = log; } };   // (no board in the stand-ins: hurtFoe says so and goes on)
const fresh = () => { mem.clear(); end = () => {}; fail = ''; db = { data: { copies: [{ id: 'gobc1', max: 20, hp: 20, cond: [] }] }, v: 3 }; };
const notes = () => JSON.parse(mem.get('hurt:' + T) || '[]'), hp = () => db.data.copies[0].hp;
const hurt = (d, o) => quiet(() => { try { return U.hurtFoe(T, 'gobc1', d, o); } catch (e) { return 'threw'; } });

fresh(); let seen = null; end = () => { seen = notes(); };
check('a hit lands (20 → 15)', hurt(5) === true && hp() === 15 && db.v === 4, [db, notes()]);
check('its note is there before the transaction ends', seen && seen.length === 1 && seen[0].d === 5 && seen[0].v === 4, seen);
const old = { copies: [{ id: 'gobc1', max: 20, hp: 20, cond: [] }] };
check('a DM save on the older version gets the hit', U.keepHurts(T, old, 3) === true && old.copies[0].hp === 15, old);
fresh(); hurt(2); fail = 'rollback';
check('a hit whose transaction fails throws, and only its own note goes', hurt(5) === 'threw' && hp() === 18 && notes().length === 1 && notes()[0].d === 2, [db, notes()]);
fresh(); fail = 'after';
check('a throw after the hit was stored keeps its note', hurt(5) === 'threw' && hp() === 15 && notes().length === 1, [db, notes()]);
let kept = 0; const o = say => ({ before: () => say, after: () => { kept++; } });
fresh(); check('the table screen: a first press lands and stores its key', hurt(5, o('')) === true && hp() === 15 && kept === 1, [db, kept]);
check('…the same press again answers yes and changes nothing', hurt(5, o('again')) === true && hp() === 15 && kept === 1 && notes().length === 1, [db, kept]);
check('…a refused one answers no and changes nothing', hurt(5, o('no')) === false && hp() === 15 && kept === 1 && notes().length === 1, [db, kept]);
console.log(failed ? 'SOME FAILED' : 'ALL PASS'); process.exit(failed ? 1 : 0);
