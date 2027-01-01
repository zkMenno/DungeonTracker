// The DM's whole turn order and the players' copy made from it (#863, board turns step; server/pb_hooks/table_utils.js
// playersCopy and checkDmOrder, board_utils.js turnsSeen matching on the row key).
// Why: the server now keeps the DM's whole order (foe_fights.turns_dm, Menno 11 Dec, D1) and builds what players read
// from it on every save. A slip here shows a Hidden seat, a Hidden or fogged enemy or a number rolled behind the screen
// to the whole table, or stores an order the step can't use. Each check fails without its rule.
// Run: node tools/test/turnspublic.js (plain node, no server).
const u = require('../../server/pb_hooks/table_utils.js');
let ok = true;
const check = (n, c, got) => { ok = ok && !!c; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || got === undefined ? '' : '  → ' + JSON.stringify(got))); };
const HIDDEN = '{{plain:home.dm.hiddenRow}}', NOW = Date.UTC(2026, 11, 11, 12), SINCE = NOW - 60000;
const CA = 'chrpip00000001', CB = 'chrshade000001', CC = 'chrcorin00001', CX = 'chrgone000001';
// a stand-in for the app: the table's seats (Shade's is Hidden)
const app = { findRecordsByFilter: (c, f, s, n, o, p) => c === 'memberships' && p.t === 'tbl1' ? [[CA, false], [CB, true], [CC, false]].map(([ch, h]) => ({ getString: k => k === 'character' ? ch : '', getBool: k => k === 'hidden' && h })) : [] };
const T = { id: 'tbl1' };
const LONG = 'a very long name for a hidden thing that lurks behind the screen tonight';   // 72 characters
const fight = { types: {}, init: { goblin: ['g1'], imp: ['i1'], lurker: ['l1'], [LONG]: ['x1'], 'imp ‹3 boss': ['y1'] }, copies: [
  { id: 'g1', name: 'Goblin', hp: 7, max: 7 }, { id: 'i1', name: 'Imp', hp: 5, max: 5, vis: 'h' }, { id: 'l1', name: 'Lurker', hp: 5, max: 5 },
  { id: 'x1', name: 'X', hp: 5, max: 5, vis: 'h' }, { id: 'y1', name: 'Y', hp: 5, max: 5, vis: 'h' }] };
const order = (cur, extra) => ({ since: SINCE, round: 1, cur, at: NOW, full: true, list: [
  { k: 'c:' + CA, n: 'Pip', t: 18, c: CA }, { k: 'm:goblin', n: 'Goblin', t: 16 }, { k: 'm:imp', n: 'Imp', t: 15 },
  { k: 'c:' + CB, n: 'Shade', t: 14, c: CB }, { k: 'm:lurker', n: 'Lurker', t: 13 }, { k: 'm:assassin', n: 'Assassin', t: null, s: true },
  { k: 'c:' + CC, n: 'Corin', t: null, c: CC, s: true }, { k: 'm:' + LONG, n: LONG.slice(0, 60), t: 9 }, { k: 'm:imp <3 boss', n: 'Imp ‹3 Boss', t: 8 },
  { k: 'c:' + CX, n: 'Gone', t: 7, c: CX }, { k: 'lair', n: 'Lair', t: 20, l: true }].concat(extra || []) });
const bad = ['Imp', 'Shade', CB, 'Lurker', 'Boss', 'lurks', 'Assassin', CX, 'k', 'l', 's'];

// ── playersCopy ─────────────────────────────────────────────────────────────────────────────────────────────
let p = u.playersCopy(app, T, order(0), fight, ['l1']);
const raw = JSON.stringify(p);
check('the players\' copy keeps the fight\'s since, round and time', p.since === SINCE && p.round === 1 && p.at === NOW, p);
check('Hidden seat, Hidden enemies (by key: a 72-character and a "<" name too) and a fogged enemy leave it', p.list.map(x => x.n).join(',') === 'Pip,Goblin,' + HIDDEN + ',Corin,Gone,Lair', p.list);
check('…nothing of them, nor a row key, lair flag or "behind the screen" flag, is in it', !bad.some(w => w.length > 2 ? raw.includes(w) : raw.includes('"' + w + '"')), raw);
check('an enemy behind the screen reads "A hidden figure", no number', JSON.stringify(p.list[2]) === JSON.stringify({ n: HIDDEN, t: null }), p.list[2]);
check('a character behind the screen keeps its name and id, no number', JSON.stringify(p.list[3]) === JSON.stringify({ n: 'Corin', t: null, c: CC }), p.list[3]);
check('a character no longer seated keeps its name, loses its id', JSON.stringify(p.list[4]) === JSON.stringify({ n: 'Gone', t: 7 }), p.list[4]);
for (const [i, what] of [[2, 'a Hidden enemy'], [3, 'a Hidden seat'], [4, 'a fogged enemy'], [7, 'a Hidden 72-character name'], [8, 'a Hidden "<" name']]) {
  p = u.playersCopy(app, T, order(i), fight, ['l1']);
  check(what + '\'s turn: the players read "A hidden figure", no number, and it\'s the current row', JSON.stringify(p.list[p.cur]) === JSON.stringify({ n: HIDDEN, t: null }) && !bad.some(w => w.length > 2 && JSON.stringify(p).includes(w)), p);
}
p = u.playersCopy(app, T, order(4), fight, []);
check('no fog: the lurker is back in its place, current', p.list[p.cur].n === 'Lurker' && p.list[p.cur - 1].n === 'Goblin', p.list);
// 35 rows, current 32: the window after hiding, so it holds the current row
const mobs = Array.from({ length: 24 }, (_, i) => ({ k: 'm:mob ' + i, n: 'Mob ' + i, t: 1 }));
const big = order(32, mobs);   // 11 + 24 = 35 rows; rows 2, 3, 4 (fog), 7, 8 hidden: 30 left, all fit
p = u.playersCopy(app, T, big, fight, ['l1']);
check('35 rows with 5 hidden: all 30 players\' rows, the current one Mob 21', p.list.length === 30 && p.list[p.cur].n === 'Mob 21', [p.list.length, p.list[p.cur]]);
p = u.playersCopy(app, T, big, fight, []);
check('35 rows with 4 hidden, current 32: a window of 30 holding Mob 21 as current', p.list.length === 30 && p.list[p.cur].n === 'Mob 21', [p.list.length, p.cur, p.list[p.cur]]);
const big2 = n => order(n, mobs.concat(Array.from({ length: 5 }, (_, i) => ({ k: 'm:more ' + i, n: 'More ' + i, t: 0 }))));
p = u.playersCopy(app, T, big2(15), fight, []);
check('40 rows, current 15: the window starts 10 rows before the current one', p.list.length === 30 && p.list[p.cur].n === 'Mob 4' && p.cur === 10, [p.cur, p.list[p.cur]]);
p = u.playersCopy(app, T, big2(34), fight, []);
check('…current 34: the last 30 rows, current kept', p.list.length === 30 && p.list[p.cur].n === 'Mob 23' && p.cur === 24 && p.list[29].n === 'More 4', [p.cur, p.list[p.cur]]);

// ── a row rolled behind the screen, once its enemy is in sight (#1188) ──
{ const HP = (id, name, vis, hp) => Object.assign({ id, name, hp: hp === undefined ? 7 : hp, max: 7 }, vis ? { vis } : {});
  const F = (copies, init) => ({ types: {}, init: init || { 'goblin ×4 (hidden)': ['a', 'b', 'c', 'd'], assassin: ['s'] }, copies });
  const all = v => ['a', 'b', 'c', 'd'].map((id, i) => HP(id, 'Goblin ' + (i + 1), v)).concat(HP('s', 'Assassin', 'h'));
  const O = (cur, rows) => ({ since: SINCE, round: 1, cur, at: NOW, full: true, list: [{ k: 'c:' + CA, n: 'Pip', t: 18, c: CA }].concat(rows || [{ k: 'm:goblin ×4 (hidden)', n: 'Goblin ×4 (Hidden)', t: null, s: true }, { k: 'm:assassin', n: 'Assassin', t: null, s: true }, { k: 'm:storm', n: 'Storm', t: null, s: true }]) });
  const names = (o, f, fog, had) => u.playersCopy(app, T, o, f, fog || [], had).list.map(x => x.n + (x.t === null ? '' : ' ' + x.t)).join(',');
  check('#1188 all four under fog, the assassin Hidden: neither is there; the DM\'s own dice stay a hidden figure', names(O(0), F(all()), ['a', 'b', 'c', 'd']) === 'Pip 18,' + HIDDEN, names(O(0), F(all()), ['a', 'b', 'c', 'd']));
  check('#1188 one goblin in the light: "Goblin 1", no number rolled, no count', names(O(0), F(all()), ['b', 'c', 'd']) === 'Pip 18,Goblin 1,' + HIDDEN, names(O(0), F(all()), ['b', 'c', 'd']));
  check('#1188 more of them: "Goblin", still no count', names(O(0), F(all()), ['d']) === 'Pip 18,Goblin,' + HIDDEN && names(O(0), F(all())) === 'Pip 18,Goblin,' + HIDDEN, names(O(0), F(all())));
  check('#1188 the assassin shown: its name; hidden again: gone', names(O(0), F([HP('s', 'Assassin')])) === 'Pip 18,Assassin,' + HIDDEN && names(O(0), F([HP('s', 'Assassin', 'h')])) === 'Pip 18,' + HIDDEN);
  check('#1188 the name is the map\'s, not the row\'s', names(O(0), F([HP('s', 'Beggar')])) === 'Pip 18,Beggar,' + HIDDEN);
  const dead = [HP('a', 'Goblin 1', '', 0), HP('b', 'Goblin 2', 'h'), HP('c', 'Goblin 3', 'h')];
  check('#1188 the only one they saw has fallen, others lurk: the row is gone, a hidden figure on its turn', names(O(0), F(dead)) === 'Pip 18,' + HIDDEN && u.playersCopy(app, T, O(1), F(dead), []).list.map(x => x.n).join() === ['Pip', HIDDEN, HIDDEN].join(), names(O(0), F(dead)));
  { const h2 = { cur: 0, list: [{ n: 'Pip', t: 18, c: CA }, { n: HIDDEN, t: null }] }; check('#1188 …nor do hidden figures: no more than there were', names(O(0), F(all(), {}), [], h2) === 'Pip 18,' + HIDDEN && names(O(0), F(all(), {}), [], { cur: 0, list: h2.list.slice(0, 1) }) === 'Pip 18', names(O(0), F(all(), {}), [], h2)); }
  // any fight, any turn, links lost or kept, saved over and over: the players' copy made again never holds more hidden figures
  // than it did (one for the turn aside), never the name of an enemy that is Hidden or fogged, and settles at once
  { let seed = 1188; const r = n => Math.floor((seed = seed * 48271 % 2147483647) / 2147483647 * n), wrong = [];
    for (let k = 0; k < 20000 && wrong.length < 3; k++) {
      const n = 1 + r(6), hid = i => ['', 'h'][r(2)], mk = () => Array.from({ length: n }, (_, i) => HP('e' + i, 'Foe' + i, hid(i), r(4) ? 7 : 0));
      const rows = Array.from({ length: n }, (_, i) => Object.assign({ k: 'm:row' + i, n: 'Row' + i, t: 9 - i }, r(3) ? { s: true, t: null } : {}));
      rows.splice(r(n + 1), 0, { k: 'c:' + CB, n: 'Shade', t: 5, c: CB });   // Shade's seat is Hidden
      const init = {}; for (let i = 0; i < n; i++) if (r(4)) init['row' + i] = r(4) ? ['e' + i] : ['e' + i, 'e' + r(n)];   // a few groups
      const o = O(r(n + 2), rows), hf = c => c.list.filter(x => x.n === HIDDEN).length; let h = u.playersCopy(app, T, o, F(mk(), init), []);
      let lostYet = false; for (let s = 0; s < 4; s++) { const cs = mk(), keep = !lostYet && r(2), left = {}; for (const q in init) if (keep || r(2)) left[q] = init[q]; if (!keep) lostYet = true;
        const c = u.playersCopy(app, T, o, F(cs, left), [], h), again = u.playersCopy(app, T, o, F(cs, left), [], c), at = c.list[c.cur];
        const unseen = cs.filter(e => e.vis === 'h').map(e => e.name), back = c.list.filter(x => /^Row/.test(x.n) && !h.list.some(y => y.n === x.n) && !left[x.n.toLowerCase()]);
        const max = Math.max(hf(h), at && at.n === HIDDEN ? hf(h) + (h.list[h.cur].n === HIDDEN ? 0 : 1) : 0);
        if (hf(c) > max || c.list.some(x => unseen.includes(x.n)) || back.length || c.list.some(x => x.n === 'Shade') || JSON.stringify(c) !== JSON.stringify(again) || (keep && JSON.stringify(c) !== JSON.stringify(u.playersCopy(app, T, o, F(cs, left), [])))) { wrong.push([o.cur, rows, left, cs, h.list, c.list, again.list]); break; }
        h = c; } }
    check('#1188 20,000 invented fights: nothing unseen is told, nobody comes back without a link; with all links nobody is missing', !wrong.length, wrong[0]); }
  { const mob = Array.from({ length: 32 }, (_, i) => ({ k: 'm:mob ' + i, n: 'Mob ' + i, t: 1 })), h30 = { cur: 0, list: [{ n: 'Pip', t: 18, c: CA }].concat(mob.slice(0, 29).map(x => ({ n: x.n, t: 1 }))) };
    check('#1188 …nor in an order of 30 rows and more', !/Boss/.test(names(O(0, [{ k: 'm:boss', n: 'Boss', t: 12 }].concat(mob)), F([HP('z', 'Boss', 'h')], {}), [], h30))); }
  const boss = [{ k: 'm:wolf', n: 'Wolf', t: 14 }, { k: 'm:boss', n: 'Boss', t: 12 }], had = { cur: 0, list: [{ n: 'Pip', t: 18, c: CA }, { n: 'Wolf', t: 14 }] };
  check('#1188 New fight emptied the links before its order came: a hidden Boss doesn\'t come back', names(O(0, boss), F([HP('w', 'Wolf'), HP('z', 'Boss', 'h')], {}), [], had) === 'Pip 18,Wolf 14', names(O(0, boss), F([], {}), [], had));
}

// ── checkDmOrder ────────────────────────────────────────────────────────────────────────────────────────────
const turns = { since: SINCE, round: 1, cur: 0, at: NOW, list: [{ n: 'Pip', t: 18 }] };
const dm = o => Object.assign({ since: SINCE, round: 1, cur: 0, list: order(0).list }, o);
const refused = (o, t) => { try { u.checkDmOrder(o, t || turns, NOW); return false; } catch (_) { return true; } };
const good = u.checkDmOrder(dm(), turns, NOW);
check('a whole order is stored as sent, marked full, with the server\'s time', good.full === true && good.at === NOW && good.list.length === 11 && good.list[3].c === CB && good.list[5].s === true && good.list[10].l === true, good);
check('no dm: null (old pages)', u.checkDmOrder(undefined, turns, NOW) === null && u.checkDmOrder(null, turns, NOW) === null);
check('no fight (turns null): null', u.checkDmOrder(dm(), null, NOW) === null);
check('{long: true}: kept as {since, long}', JSON.stringify(u.checkDmOrder({ long: true }, turns, NOW)) === JSON.stringify({ since: SINCE, long: true }));
// #1234: a fight that went on after a break
check('#1234: kept goes along, also with long', u.checkDmOrder(dm({ kept: NOW - 9 }), turns, NOW).kept === NOW - 9 && JSON.stringify(u.checkDmOrder({ long: true, kept: 5 }, turns, NOW)) === JSON.stringify({ since: SINCE, long: true, kept: 5 }) && !('kept' in good));
check('…refused when it is no time', [0, -1, 1.5, '5', null, true].every(kept => refused(dm({ kept })) && refused({ long: true, kept })));
{ const row = (k, c) => Object.assign({ k: c ? 'c:' + c : 'm:' + k, n: k, t: 1 }, c ? { c } : {}), O = cur => ({ since: 1, cur, list: [row('a', 'A'), row('orc'), row('b', 'B'), row('elf')] });
  const go = (cur, out) => { const o = u.seatedRows(O(cur), c => !out.includes(c)); return o.list.map((x, i) => x.n + (i === o.cur ? '*' : '')).join(); };
  check('#1234: who left goes from the order, the turn stays or passes to the next row', go(0, 'A') === 'orc*,b,elf' && go(1, 'A') === 'orc*,b,elf' && go(2, 'B') === 'a,orc,elf*' && go(3, 'AB') === 'orc,elf*', [go(0, 'A'), go(1, 'A'), go(2, 'B'), go(3, 'AB')]);
  const last = u.seatedRows({ cur: 1, list: [row('orc'), row('b', 'B')] }, () => false), none = u.seatedRows({ cur: 0, list: [row('b', 'B')] }, () => false), same = O(2);
  check('…the last row: back to the first; nobody left: empty; all here: the same', last.cur === 0 && last.list.length === 1 && none.cur === 0 && !none.list.length && u.seatedRows(same, () => true) === same); }
check('refused: 41 rows', refused(dm({ list: Array.from({ length: 41 }, (_, i) => ({ k: 'm:r' + i, n: 'R' + i, t: 1 })) })));
check('…40 rows fit', !refused(dm({ list: Array.from({ length: 40 }, (_, i) => ({ k: 'm:r' + i, n: 'R' + i, t: 1 })) })));
check('refused: past 3800 bytes', refused(dm({ list: Array.from({ length: 40 }, (_, i) => ({ k: 'm:' + 'é'.repeat(40) + i, n: 'R' + i, t: 1 })) })));
check('refused: cur out of range', refused(dm({ cur: 11 })) && refused(dm({ cur: -1 })));
check('refused: since or round not the players\' order\'s', refused(dm({ since: SINCE - 1 })) && refused(dm({ round: 2 })));
check('refused: a row without a key, a bad key, a tag in a name or key', refused(dm({ list: [{ n: 'A', t: 1 }] })) && refused(dm({ list: [{ k: 'x:1', n: 'A', t: 1 }] }))
  && refused(dm({ list: [{ k: 'm:a', n: '<img src=x>', t: 1 }] })) && refused(dm({ list: [{ k: 'm:<b>', n: 'A', t: 1 }] })) && refused(dm({ list: [{ k: 'm:' + 'x'.repeat(81), n: 'A', t: 1 }] })));
check('…an 80-character init key fits (m: + 80)', !refused(dm({ list: [{ k: 'm:' + 'x'.repeat(80), n: 'A', t: 1 }] })));
check('refused: s, l, b or d not true/false, a bad total or id', refused(dm({ list: [{ k: 'm:a', n: 'A', t: 1, s: 1 }] })) && refused(dm({ list: [{ k: 'm:a', n: 'A', t: 100 }] }))
  && refused(dm({ list: [{ k: 'c:x', n: 'A', t: 1, c: '../x' }] })) && refused(dm({ list: [{ k: 'lair', n: 'A', t: 1, l: 'yes' }] })));
// #1058: y, when the DM typed a character's number
const yOf = (y, k) => u.checkDmOrder(dm({ list: [Object.assign({ k: k || 'c:' + CA, n: 'Pip', t: 17, y }, k === 'm:goblin' ? {} : { c: CA })] }), turns, NOW).list[0].y;
check('y is kept on a character\'s row', yOf(NOW - 5) === NOW - 5 && yOf(NOW + 3600000) === NOW + 3600000);
check('…at most a day ahead of the server: a device with a wrong clock still shares its number', yOf(NOW + 5 * 86400000) === NOW + 86400000);
check('…left out, not refused, when it is no time, on an enemy\'s row or on another character\'s key', [0, -1, 1.5, '5', null, true, {}].every(y => yOf(y) === undefined) && yOf(NOW, 'm:goblin') === undefined && yOf(NOW, 'c:' + CB) === undefined);
check('…and never in the players\' copy', !JSON.stringify(u.playersCopy(app, T, Object.assign(order(0), { list: order(0).list.map(x => Object.assign({ y: NOW }, x)) }), fight, [])).includes('"y"'));
// ── turnStep ────────────────────────────────────────────────────────────────────────────────────────────────
const st = (cur, round, dir, f) => u.turnStep(Object.assign(order(cur), { round }), dir, f || fight);
const dead = Object.assign({}, fight, { copies: fight.copies.map(c => c.id === 'g1' ? Object.assign({}, c, { hp: 0 }) : c) });
check('Next: one row on; hidden rows are stepped onto', JSON.stringify(st(1, 1, 1)) === '{"cur":2,"round":1}' && JSON.stringify(st(2, 1, 1)) === '{"cur":3,"round":1}');
check('Next passes an enemy whose copies are all at 0 HP; Back too', JSON.stringify(st(0, 1, 1, dead)) === '{"cur":2,"round":1}' && JSON.stringify(st(2, 1, -1, dead)) === '{"cur":0,"round":1}');
const taken = Object.assign({}, fight, { copies: fight.copies.filter(c => c.id !== 'g1'), init: Object.assign({}, fight.init, { goblin: [] }) });
check('an enemy taken out of the fight (an empty entry) leaves the players\' copy too; on its own turn it reads as a hidden figure (#1127)', !JSON.stringify(u.playersCopy(app, T, order(0), taken, [])).includes('Goblin') && u.playersCopy(app, T, order(1), taken, []).list[1].n === HIDDEN);
check('…and one whose copies were taken out of the fight (an empty entry, #1127)', JSON.stringify(st(0, 1, 1, taken)) === '{"cur":2,"round":1}', st(0, 1, 1, taken));
check('the last row wraps to round + 1, the first back to round − 1', JSON.stringify(st(10, 3, 1)) === '{"cur":0,"round":4}' && JSON.stringify(st(0, 3, -1)) === '{"cur":10,"round":2}');
check('refused: back before round 1, on past round 999', st(0, 1, -1) === 'turnsFirst' && st(10, 999, 1) === 'turnsLast');
const downs = { since: SINCE, round: 1, cur: 1, list: [{ k: 'm:a', n: 'A', t: 1, d: true }, { k: 'c:' + CA, n: 'Pip', t: 1, c: CA }] };
check('a down row is passed; Back at round 1 past it: refused', JSON.stringify(u.turnStep(downs, 1, null)) === '{"cur":1,"round":2}' && u.turnStep(downs, -1, null) === 'turnsFirst');
check('row kinds: character, enemy, Lair', ['c:' + CA, 'm:goblin', 'lair'].map(k => u.rowKind({ k })).join() === 'pc,foe,lair');
console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
