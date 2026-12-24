// Unit test of server/pb_hooks/board_utils.js (map mode, phase 1 job 1): the grid and token checks, who may move
// which token (decision 3 as changed 18 Nov 23:13: anyone, any token), turn-mode speed and Dash, the shared undo and
// redo, and what players may know of
// the DM's fight (bloodied, down and conditions; never HP or AC). Plain node, no server.
// Run: node tools/test/board-utils.js (part of bash tools/test.sh lint). Prints PASS/FAIL and exits non-zero on a failure.
const b = require('../../server/pb_hooks/board_utils.js'), fog = require('../../server/pb_hooks/board_fog.js');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };
const PIP = 'pippippippip001', COR = 'corcorcorcor002', OTHER = 'zzzzzzzzzzzz003';

// ── grid and tokens ──
check('a grid is cleaned', JSON.stringify(b.checkGrid({ sq: 70, ox: 5, oy: 69, show: false, x: 1 })) === '{"sq":70,"ox":5,"oy":69,"show":false}');
check('refused: squares under 20 or over 400 px, an offset past the square, not a number', throws(() => b.checkGrid({ sq: 19 })) && throws(() => b.checkGrid({ sq: 401 }))
  && throws(() => b.checkGrid({ sq: 50, ox: 50, oy: 0 })) && throws(() => b.checkGrid({ sq: '70<b>' })) && throws(() => b.checkGrid(null)));
check('a token is cleaned (sz and sp default to 1 and 6)', JSON.stringify(b.checkToken({ k: 'c', id: PIP, x: 3, y: -2, evil: 1 })) === `{"k":"c","id":"${PIP}","x":3,"y":-2,"sz":1,"sp":6}`);
check('refused: an unknown kind, an odd id, size 5, half squares, far off the map', throws(() => b.checkToken({ k: 'x', id: PIP, x: 0, y: 0 }))
  && throws(() => b.checkToken({ k: 'c', id: '../x', x: 0, y: 0 })) && throws(() => b.checkToken({ k: 'f', id: 'ab', x: 0, y: 0 }))
  && throws(() => b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, sz: 5 })) && throws(() => b.checkToken({ k: 'c', id: PIP, x: 0.5, y: 0 }))
  && throws(() => b.checkToken({ k: 'c', id: PIP, x: 501, y: 0 })));

// ── the DM's layout ──
let t = b.applyLayout([], { place: [{ k: 'c', id: PIP, x: 1, y: 1, sp: 6 }, { k: 'f', id: 'gob1', x: 5, y: 1, sz: 2 }] }, [PIP, COR], ['gob1']);
check('the DM places a seated character and a copy from the fight', t.length === 2 && t[1].sz === 2);
check('refused: a character not seated at this table, a copy not in the fight', throws(() => b.applyLayout([], { place: [{ k: 'c', id: OTHER, x: 0, y: 0 }] }, [PIP], []))
  && throws(() => b.applyLayout([], { place: [{ k: 'f', id: 'nope1', x: 0, y: 0 }] }, [PIP], ['gob1'])));
check('placing again moves it (one token per id); remove takes it off', b.applyLayout(t, { place: [{ k: 'c', id: PIP, x: 9, y: 9 }] }, [PIP], ['gob1']).filter(x => x.id === PIP).length === 1
  && b.applyLayout(t, { remove: ['gob1'] }, [PIP], []).length === 1);
check('at most 60 tokens', throws(() => b.applyLayout([], { place: Array.from({ length: 61 }, (_, i) => ({ k: 'f', id: 'g' + String(i).padStart(4, '0'), x: 0, y: 0 })) }, [], Array.from({ length: 61 }, (_, i) => 'g' + String(i).padStart(4, '0')))));
check('map placement is checked', b.checkMapPlace({ id: 'abcdefghij12345', x: 10, scale: 1.5, hidden: true }).scale === 1.5
  && throws(() => b.checkMapPlace({ id: 'x' })) && throws(() => b.checkMapPlace({ id: 'abcdefghij12345', scale: 0 })) && throws(() => b.checkMapPlace({ id: 'abcdefghij12345', x: 'Infinity' })));

// ── who may move (decision 3, 23:13: anyone at the table, any token) ──
const who = (me, isDm) => ({ me, isDm: !!isDm });
const pipT = t[0], gob = t[1], corT = { k: 'c', id: COR, x: 2, y: 2, sz: 1, sp: 6 };
const fight = { since: 1, round: 2, cur: 0, list: [{ n: 'Pip', t: 18, c: PIP }, { n: 'Goblin', t: 12 }, { n: 'Corwin', t: 9, c: COR }] };
check('free mode: a player moves any token, someone else\'s and enemies too', b.mayMove(pipT, who('uCor'), null, false) === null && b.mayMove(gob, who('uPip'), null, false) === null);
check('the lock stops everyone but the DM', b.mayMove(pipT, who('uPip'), null, true) === 'locked' && b.mayMove(pipT, who('uDm', true), null, true) === null);
check('turn mode: only the active token, by anyone at the table', b.mayMove(pipT, who('uCor'), fight, false) === null && b.mayMove(corT, who('uCor'), fight, false) === 'notYourTurn');
check('turn mode: on an enemy\'s turn only the DM moves', b.mayMove(gob, who('uPip'), Object.assign({}, fight, { cur: 1 }), false) === 'notYourTurn' && b.mayMove(gob, who('uDm', true), Object.assign({}, fight, { cur: 1 }), false) === null);
check('turn mode: the DM moves anyone', b.mayMove(corT, who('uDm', true), fight, false) === null);

// ── speed and Dash in turn mode ──
let r = b.applyMove(t, {}, [], { id: PIP, x: 5, y: 1 }, who('uCor'), fight);   // 4 squares, moved by Corwin's player for Pip
check('a move within speed goes, is counted for this turn, and clears redo', !r.err && r.tokens[0].x === 5 && r.turn.used[PIP] === 4 && r.redo.length === 0 && r.undo[0].by === 'uCor');
const r2 = b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 8, y: 1 }, who('uPip'), fight);
check('…past speed is refused (tooFar)', r2.err === 'tooFar');
const r3 = b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 8, y: 1, dash: true }, who('uPip'), fight);
check('…with Dash, up to twice the speed', !r3.err && r3.turn.used[PIP] === 7 && !('o' in r3.undo[r3.undo.length - 1]));
const r3o = b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 10, y: 1, over: true }, who('uPip'), fight);
check('…past speed with over (the player confirmed "Move anyway?"): it goes, counts, and says by how much', !r3o.err && r3o.turn.used[PIP] === 9 && r3o.undo[r3o.undo.length - 1].o === 3);
check('…over must be exactly true', b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 10, y: 1, over: 'yes' }, who('uPip'), fight).err === 'tooFar');
check('diagonals count one square each (the 5e default)', b.dist({ x: 0, y: 0 }, { x: 3, y: 3 }) === 3);
const nextTurn = Object.assign({}, fight, { cur: 2 });
const r4 = b.applyMove(r3.tokens.concat([corT]), r3.turn, r3.undo, { id: COR, x: 6, y: 2 }, who('uCor'), nextTurn);
check('a new turn starts a new count', !r4.err && r4.turn.key === b.turnKey(nextTurn) && r4.turn.used[COR] === 4 && !(PIP in r4.turn.used));
check('the DM is never limited by speed', !b.applyMove(t, {}, [], { id: gob.id, x: 60, y: 60 }, who('uDm', true), fight).err);
check('refused: half squares or far off the map', throws(() => b.applyMove(t, {}, [], { id: PIP, x: 1.5, y: 1 }, who('uDm', true), null)) && throws(() => b.applyMove(t, {}, [], { id: PIP, x: 999, y: 1 }, who('uDm', true), null)));

// ── undo and redo (one shared history) ──
const u1 = b.applyHistory('undo', r3.tokens, r3.turn, r3.undo, [], fight, false);
check('undo puts the last move back and gives its squares back this turn', u1.tokens[0].x === 5 && u1.turn.used[PIP] === 4 && u1.undo.length === 1 && u1.redo.length === 1);
const re = b.applyHistory('redo', u1.tokens, u1.turn, u1.undo, u1.redo, fight, false);
check('redo moves it again and counts the squares again', re.tokens[0].x === 8 && re.turn.used[PIP] === 7 && re.redo.length === 0 && re.undo.length === 2);
const mv = b.applyMove(u1.tokens, u1.turn, u1.undo, { id: PIP, x: 6, y: 1 }, who('uPip'), fight);
check('a new move clears redo', mv.redo.length === 0);
const later = b.applyHistory('undo', r.tokens, r.turn, r.undo, [], nextTurn, true);
check('the DM\'s undo in a later turn moves the token back but gives no squares to the new turn', later.tokens[0].x === 1 && !(PIP in later.turn.used));
// the review's sequence (18 Nov): undo in round 1, redo during someone else's turn, undo/redo again in round 2
check('in a fight a player can\'t step a move from another turn', b.applyHistory('undo', r.tokens, r.turn, r.undo, [], nextTurn, false).err === 'otherTurn'
  && b.applyHistory('redo', u1.tokens, u1.turn, u1.undo, u1.redo, nextTurn, false).err === 'otherTurn'
  && b.applyHistory('redo', u1.tokens, u1.turn, u1.undo, u1.redo, Object.assign({}, fight, { round: 3 }), false).err === 'otherTurn');
const dmMoveCor = b.applyMove(t.concat([corT]), {}, [], { id: COR, x: 9, y: 9 }, who('uDm', true), fight);
check('…nor the DM\'s move of a token whose turn it isn\'t', b.applyHistory('undo', dmMoveCor.tokens, dmMoveCor.turn, dmMoveCor.undo, [], fight, false).err === 'otherTurn');
check('undo skips a token that left the map; nothing to do gives null', b.applyHistory('undo', [], {}, [{ id: PIP, x: 1, y: 1, tx: 2, ty: 2 }], [], null, false) === null && b.applyHistory('redo', t, {}, [], [], null, false) === null);
let undo = []; for (let i = 0; i < 15; i++) undo = b.applyMove(t, {}, undo, { id: PIP, x: i, y: 0 }, who('uDm', true), null).undo;
check('the history keeps the last 10', undo.length === 10);

// ── what players may know of the fight (decision 1) ──
const f = { copies: [{ id: 'gob1', t: 'g', name: 'Goblin <b>boss</b>', max: 20, hp: 9, ac: 15, cond: ['Prone', 'Nope'], lu: 0, sp: [] },
  { id: 'gob2', name: 'Goblin', max: 7, hp: 0 }, { id: 'gob3', name: 'Goblin', max: 7, hp: 4 }] };
const s = b.foesSummary(f);
check('bloodied below half HP, down at 0, known conditions', s[0].b === true && s[0].d === false && s[1].d === true && s[1].b === false && s[2].b === false && JSON.stringify(s[0].cond) === '["Prone"]');
check('never HP, max HP, AC, attacks or the type', s.every(x => JSON.stringify(Object.keys(x).sort()) === '["b","cond","d","id","n"]'));
check('names cleaned ("<" made harmless)', s[0].n.indexOf('<') < 0);
check('no fight: no enemies', b.foesSummary(null).length === 0);
// bloodied at exactly half (#290 item 8): the board and the players' turn strip say the same, as the DM screen does
{ const half = { copies: [{ id: 'wolf1', t: 'w', name: 'Wolf', max: 8, hp: 4 }], init: { wolf: ['wolf1'] } };
  const tr = b.turnsSeen({ since: 1, round: 1, cur: 0, list: [{ n: 'Wolf', t: 12, b: true }] }, half, 'A hidden figure');
  check('an 8-HP enemy at 4 is bloodied on the board and on the turn strip alike', b.foesSummary(half)[0].b === true && tr.list[0].b === true); }
// "Bloodied" back once the fight is saved (#1041): the yes/no alone, on a row players already see, from the HP stored now
{ const ord = (over, rows) => Object.assign({ full: true, since: 1, round: 1, cur: 0, list: rows || [{ k: 'm:wolf', n: 'Wolf', t: 12, b: true }, { k: 'c:abc', n: 'Pip', t: 5, c: 'abc' }] }, over);
  const st = list => ({ since: 1, round: 1, cur: 0, at: 9, list: list || [{ n: 'Wolf', t: 12 }, { n: 'Pip', t: 5, c: 'abc' }] });
  const fi = (c, init) => ({ copies: [Object.assign({ id: 'w1', name: 'Wolf', max: 8, hp: 4 }, c), { id: 'w2', name: 'Wolf', max: 8, hp: 8 }], init: init || { wolf: ['w1', 'w2'] } });
  const on = (t, o, f) => b.marksBack(t, o, f).list.filter(x => x.b).map(x => x.n).join();
  check('marksBack: a shown copy at half HP marks its row, and nothing else changes', JSON.stringify(b.marksBack(st(), ord(), fi())) === JSON.stringify(st([{ n: 'Wolf', t: 12, b: true }, { n: 'Pip', t: 5, c: 'abc' }])));
  check('marksBack: under fog (beside a healthy one that shows), Hidden, Name only, switched off or down: no mark', on(st(), ord(), fog.fogHidden(fi(), ['w1'])) === '' && [{ vis: 'h' }, { vis: 'n' }, { hb: true }, { hp: 0 }, { hp: 5 }].every(c => on(st(), ord(), fi(c)) === '') && on(st(), ord(), Object.assign(fi(), { hb: true })) === '');
  check('marksBack: an order of another fight, too long, in the old shape or none: the strip as it was', [ord({ since: 2 }), { since: 1, long: true }, ord({ full: undefined }), null].every(o => on(st(), o, fi()) === ''));
  check('marksBack: a deleted group, a row behind the screen, a name on two rows, a character of that name: no mark', on(st(), ord(), fi({}, {})) === '' && on(st(), ord({}, [{ k: 'm:wolf', n: 'Wolf', t: 12, b: true, s: true }]), fi()) === ''
    && on(st(), ord({}, [{ k: 'm:wolf', n: 'Wolf', t: 12, b: true }, { k: 'm:wolf b', n: 'Wolf', t: 3 }]), fi()) === '' && on(st([{ n: 'Wolf', t: 5, c: 'abc' }]), ord(), fi()) === ''
    && on(st([{ n: 'Wolf', t: 12 }, { n: 'Wolf', t: 3 }]), ord(), fi()) === '' && on(st([{ n: 'Wolf', t: 12 }]), ord({}, [{ k: 'm:wolf', n: 'Wolf', t: 12, b: true, c: 'abc' }]), fi()) === '');
  check('marksBack: no mark in the DM\'s order, none here (the next step would take it off again)', on(st(), ord({}, [{ k: 'm:wolf', n: 'Wolf', t: 12 }]), fi()) === '');
  check('marksBack: a name with "<" is matched by its key as the fight keeps it', on(st([{ n: '‹b', t: 1 }]), ord({}, [{ k: 'm:<b', n: '‹b', t: 1, b: true }]), fi({}, { '‹b': ['w1'] })) === '‹b'); }
// an enemy token's look (#278): only the icon key, from whole words of the creature type, or the DM's choice
const L = (kind, look) => b.lookOf(Object.assign({ kind }, look === undefined ? {} : { look }));
check('looks from the creature type', L('Small humanoid (goblinoid)') === 'humanoid' && L('Medium undead') === 'undead' && L('Huge dragon') === 'dragon' && L('Swarm of Tiny Beasts') === 'swarm');
check('only whole words before "(": a dragonborn is a humanoid, no type gives no look', L('Small humanoid (dragonborn)') === 'humanoid' && L('Medium humanoid (beastfolk)') === 'humanoid' && L('Dragonish thing') === '' && L('') === '');
check('the DM\'s choice wins; "none" hides it; a crafted look is ignored', L('Medium undead', 'beast') === 'beast' && L('Medium undead', 'none') === '' && L('Medium undead', '__proto__') === 'undead' && L('Medium undead', ['beast']) === 'undead');
// a book monster's own icon (#289): its SRD id from src, only while the DM hasn't chosen a look
const M = (src, look) => b.monsterOf(Object.assign({ src, kind: 'Small humanoid' }, look === undefined ? {} : { look }));
check('a book monster gives its id', M('2024:goblin') === 'goblin' && M('2014:adult-red-dragon') === 'adult-red-dragon');
check('a chosen look hides the monster (a disguise stays a disguise)', M('2024:goblin', 'none') === '' && M('2024:goblin', 'beast') === '');
check('a part 4 monster gives its id (all drawn since #331); an id with no drawing gives nothing (its screen shows the type icon)', M('2024:aboleth') === 'aboleth' && M('2024:kraken') === 'kraken' && M('2024:constructor') === '');
check('homebrew and crafted sources give nothing', M('') === '' && M(undefined) === '' && M('2024:') === '' && M('2023:goblin') === '' && M('2024:Goblin') === ''
  && M('2024:../x') === '' && M('2024:a--b') === '' && M('2024:' + 'a'.repeat(41)) === '' && M(['2024:goblin']) === '' && b.monsterOf(null) === '');
{ const sum = b.foesSummary({ types: { g: { src: '2024:goblin', kind: 'Small humanoid' }, h: { src: '2024:doppelganger', kind: 'Medium monstrosity', look: 'none' } },
    copies: [{ id: 'gobc1', t: 'g', name: 'Goblin 1', hp: 7, max: 7 }, { id: 'hooc1', t: 'h', name: 'Hooded stranger', hp: 9, max: 9 }] });
  check('the summary carries mi for a book monster, none for a disguised one', sum[0].mi === 'goblin' && sum[0].ic === 'humanoid' && !('mi' in sum[1]) && !('ic' in sum[1]));
  check('the summary holds nothing else', sum.every(f => Object.keys(f).every(k => ['id', 'n', 'b', 'd', 'cond', 'ic', 'mi'].includes(k))), sum); }
const fl = b.foesSummary({ types: { g: { kind: 'Small humanoid', name: 'Goblin' }, h: { kind: 'Medium undead', look: 'none' } },
  copies: [{ id: 'gob1', t: 'g', name: 'Goblin 1', max: 7, hp: 7 }, { id: 'hoo1', t: 'h', name: 'Stranger', max: 7, hp: 7 }, { id: 'pro1', t: '__proto__', name: 'X', max: 7, hp: 7 }] });
check('the summary carries only the look key (ic), none when hidden or unknown', fl[0].ic === 'humanoid' && !('ic' in fl[1]) && !('ic' in fl[2]) && fl.every(x => Object.keys(x).every(k => ['id', 'n', 'b', 'd', 'cond', 'ic'].includes(k))), fl);

// #263 × #278 (merged in batch 2026-11-19-e): the icon tells the creature type, so a Name only copy never carries it;
// Bloodied/down and HP bar copies do, and a Hidden copy isn't in the summary at all.
const fv = b.foesSummary({ types: { g: { kind: 'Small humanoid', name: 'Goblin' } },
  copies: [{ id: 'gobn', t: 'g', name: 'Goblin N', max: 7, hp: 7, vis: 'n' }, { id: 'gobp', t: 'g', name: 'Goblin P', max: 7, hp: 7, vis: 'p' },
    { id: 'gobb', t: 'g', name: 'Goblin B', max: 7, hp: 7 }, { id: 'gobh', t: 'g', name: 'Goblin H', max: 7, hp: 7, vis: 'h' }] });
check('Name only: no icon; HP bar and Bloodied/down: the icon; Hidden: not there', fv.length === 3 && !('ic' in fv[0]) && fv[1].ic === 'humanoid' && fv[2].ic === 'humanoid', JSON.stringify(fv));

// #263 × #289 × #296 (merged in batch 2026-11-19-f): a Name only copy carries no monster id (mi) and no picture version
// (pv) either; the other levels carry both.
const fw = b.foesSummary({ types: { g: { kind: 'Small humanoid', name: 'Goblin', src: '2024:goblin' } },
  copies: [{ id: 'gobn', t: 'g', name: 'Goblin N', max: 7, hp: 7, vis: 'n' }, { id: 'gobp', t: 'g', name: 'Goblin P', max: 7, hp: 7, vis: 'p' },
    { id: 'gobb', t: 'g', name: 'Goblin B', max: 7, hp: 7 }] }, { g: 'v1' });
check('Name only: no mi, no pv; HP bar and Bloodied/down: both', fw.length === 3 && !('mi' in fw[0]) && !('pv' in fw[0]) && !('ic' in fw[0])
  && fw.slice(1).every(f => f.mi === 'goblin' && f.pv === 'v1'), JSON.stringify(fw));

// ── #329: "nothing changed" whatever the key order (stored JSON comes back with its keys sorted), and the history summary
check('sameJson: the same seats with their keys in another order are the same', b.sameJson([{ n: 'Pip', hp: 3, cond: ['Prone'] }], [{ cond: ['Prone'], hp: 3, n: 'Pip' }]));
check('…a changed number, an extra key or another order of seats is not', !b.sameJson([{ hp: 3 }], [{ hp: 4 }]) && !b.sameJson({ a: 1 }, { a: 1, b: 2 }) && !b.sameJson([1, 2], [2, 1]));
check('…a key that is null on one side and missing or undefined on the other is the same (#778: stored JSON drops undefined)', b.sameJson({ a: null }, {}) && b.sameJson({ a: undefined }, { a: null }) && b.sameJson({ p: { a: null, b: 1 } }, { p: { b: 1 } }));
check('…but 0, "" and false are values, and a null in a list still counts', !b.sameJson({ a: 0 }, {}) && !b.sameJson({ a: '' }, {}) && !b.sameJson({ a: false }, {}) && !b.sameJson([null], []));
check('…JSON.stringify alone would have called them different (the bug)', JSON.stringify({ n: 'Pip', hp: 3 }) !== JSON.stringify({ hp: 3, n: 'Pip' }));
const hs = b.histOf([{ id: 'a', by: 'u1' }, { id: 'b', by: 'u2' }], [{ id: 'c', by: 'u3' }]);
check('histOf: the lengths and the last entry of each list', hs.u === 2 && hs.r === 1 && hs.lu.id === 'b' && hs.lu.by === 'u2' && hs.lr.id === 'c', hs);
check('…empty or missing lists: 0 and null', JSON.stringify(b.histOf(null, [])) === '{"u":0,"r":0,"lu":null,"lr":null}');
// everyday NPCs (#332): a role from the book shows the role's icon with its species and age marks, never its stat
// block's monster icon; a chosen look still wins; Name only sends none of it; an undrawn role or a bad species sends nothing extra
const nf = b.foesSummary({ types: {
    inn: { src: '2024:commoner', role: 'innkeeper', sp: 'dwarf', age: 'old', name: 'Innkeeper' },
    smi: { src: '2024:commoner', role: 'blacksmith', name: 'Blacksmith' },
    dis: { src: '2024:commoner', role: 'innkeeper', sp: 'elf', look: 'none', name: 'Innkeeper' },
    odd: { src: '2024:commoner', role: 'dragon-tamer', sp: 'kobold', age: 'ancient', name: 'Tamer' } },
  copies: [{ id: 'inn1', t: 'inn', name: 'Innkeeper', max: 4, hp: 4 }, { id: 'smi1', t: 'smi', name: 'Blacksmith', max: 4, hp: 4 },
    { id: 'dis1', t: 'dis', name: 'Innkeeper', max: 4, hp: 4 }, { id: 'odd1', t: 'odd', name: 'Tamer', max: 4, hp: 4 },
    { id: 'inn2', t: 'inn', name: 'Innkeeper 2', max: 4, hp: 4, vis: 'n' }] });
const nby = Object.fromEntries(nf.map(f => [f.id, f]));
check('an NPC role: its role, species and age, no monster id', nby.inn1.nr === 'innkeeper' && nby.inn1.ns === 'dwarf' && nby.inn1.na === 'old' && !('mi' in nby.inn1), nby.inn1);
check('a human adult NPC: the role only, no marks', nby.smi1.nr === 'blacksmith' && !('ns' in nby.smi1) && !('na' in nby.smi1), nby.smi1);
check('a chosen look wins: no role sent', !('nr' in nby.dis1) && !('ns' in nby.dis1), nby.dis1);
check('an undrawn role falls back to the stat block\'s icon, an unknown species or age is never sent', !('nr' in nby.odd1) && !('ns' in nby.odd1) && !('na' in nby.odd1) && nby.odd1.mi === 'commoner', nby.odd1);
check('Name only: no role either', !('nr' in nby.inn2) && !('ns' in nby.inn2), nby.inn2);
const fu = require('../../server/pb_hooks/foes_utils.js');
const ct = fu.cleanType({ id: 'abcd1', name: 'Innkeeper', hp: 4, src: '2024:commoner', role: 'innkeeper', sp: 'gnome', age: 'young' });
const ch = fu.cleanType({ id: 'abcd2', name: 'Innkeeper', hp: 4, role: 'innkeeper', sp: 'human', age: 'adult' }), cb = fu.cleanType({ id: 'abcd3', name: 'X', hp: 4, role: 'Bad Role<', sp: 'gnome', age: 'young' });
check('the server keeps an NPC type\'s role, species and age; human and adult are the plain drawing; a bad role keeps none of it',
  ct.role === 'innkeeper' && ct.sp === 'gnome' && ct.age === 'young' && ch.role === 'innkeeper' && !('sp' in ch) && !('age' in ch) && !('role' in cb) && !('sp' in cb), [ct, ch, cb]);

// ── Map mode extras (#346): the concentration check and condition timers ──
{ const s = { hp: 20, conc: 'Bless' };
  check('ccAdd: 7 damage while concentrating asks DC 10', b.ccAdd(s, 7, 1) && s.cc.length === 1 && s.cc[0].dc === 10 && s.cc[0].sp === 'Bless');
  b.ccAdd(s, 24, 2); b.ccAdd(s, 99, 3);
  check('ccAdd: half the damage (24 → 12), at most 30 (99 → 30), newest last', s.cc[1].dc === 12 && s.cc[2].dc === 30, s.cc);
  for (let i = 0; i < 5; i++) b.ccAdd(s, 10, 10 + i);
  check('ccAdd: at most 4 open checks', s.cc.length === 4);
  check('ccAdd: nothing at 0 HP, without concentration, or for no damage', !b.ccAdd({ hp: 0, conc: 'Bless' }, 5, 1) && !b.ccAdd({ hp: 9 }, 5, 1) && !b.ccAdd({ hp: 9, conc: 'Bless' }, 0, 1));
  const t = { hp: 20, conc: 'Hex', cc: [{ dc: 10, sp: 'Bless', at: 1 }] }; b.ccAdd(t, 4, 2);
  check('ccAdd: a check for a spell no longer held goes', t.cc.length === 1 && t.cc[0].sp === 'Hex');
  const h = { hp: 10, conc: 'Bless', at: {}, by: {} }; const f = b.applyHp(h, 30, { delta: -8 }, 100);
  check('the DM\'s 8 damage adds a check (field cc)', f.includes('cc') && h.cc[0].dc === 10 && h.at.cc >= 100);
  const k = { hp: 5, conc: 'Bless', at: {}, by: {} }; const g = b.applyHp(k, 30, { delta: -8 }, 100);
  check('…but down to 0 HP ends concentration with no check', g.includes('conc') && !g.includes('cc') && k.conc === null && !k.cc);
}
{ const L = [{ n: 'Corwin', c: COR }, { n: 'Pip', c: PIP }, { n: 'Goblin 1' }], T = (cur, round) => ({ since: 500, round, cur, list: L });
  const u = b.tmNew(T(1, 3), 2);
  check('tmNew: 2 rounds from Pip\'s turn in round 3 end on Pip\'s row in round 5', u.s === 500 && u.r === 5 && u.k === 'c:' + PIP, u);
  check('tmLeft: 2 right away, still 2 before Pip\'s row next round, 1 after it, 0 on it two rounds on',
    b.tmLeft(u, T(1, 3)) === 2 && b.tmLeft(u, T(0, 4)) === 2 && b.tmLeft(u, T(1, 4)) === 1 && b.tmLeft(u, T(0, 5)) === 1 && b.tmLeft(u, T(1, 5)) === 0);
  check('tmLeft: a Hidden row showing up between doesn\'t move the end', b.tmLeft(u, { since: 500, round: 5, cur: 1, list: [L[0], { n: 'A hidden figure' }, L[1], L[2]] }) === 1
    && b.tmLeft(u, { since: 500, round: 5, cur: 2, list: [L[0], { n: 'A hidden figure' }, L[1], L[2]] }) === 0);
  check('tmLeft: another fight or none counts nothing', b.tmLeft(u, Object.assign(T(1, 9), { since: 600 })) === null && b.tmLeft(u, null) === null);
  // #535: an order with no cur counts from its first row, and the sheet counts with this same code (one source,
  // server/pb_hooks/cond_timers.js, built into the engine): before, the sheet's own copy showed one round less here
  const noCur = { since: 500, round: 4, list: L };
  check('#535 tmLeft: no cur counts as the first row (2 before Pip\'s row in round 4)', b.tmLeft(u, noCur) === 2, b.tmLeft(u, noCur));
  const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', '..');
  const own = fs.readdirSync(path.join(ROOT, 'src', 'engine')).filter(f => f.endsWith('.js') && /\bfunction tmLeft\b|\bconst tmKey\b/.test(fs.readFileSync(path.join(ROOT, 'src', 'engine', f), 'utf8')));
  check('#535: the sheet has no copy of its own of the timer arithmetic', !own.length, own);
  const eng = fs.existsSync(path.join(ROOT, 'dist', 'lint', 'engine.js')) ? fs.readFileSync(path.join(ROOT, 'dist', 'lint', 'engine.js'), 'utf8') : '';
  check('#535: the built engine carries server/pb_hooks/cond_timers.js', eng.includes(fs.readFileSync(path.join(ROOT, 'server', 'pb_hooks', 'cond_timers.js'), 'utf8').trim()));
  const s = { cond: { Poisoned: true, Prone: true }, ctm: { Poisoned: u, Prone: { s: 400, r: 2, k: 'n:Goblin 1' } }, at: {}, by: {} };
  check('timersUp: before the end, only the other fight\'s timer goes (its condition stays)', JSON.stringify(b.timersUp(s, T(0, 5), 1000)) === '["ctm.Prone"]' && s.cond.Prone && s.ctm.Poisoned && !s.ctm.Prone);
  const f = b.timersUp(s, T(1, 5), 1000);
  check('timersUp: on the end, the condition and its timer go, with field times', f.includes('cond.Poisoned') && f.includes('ctm.Poisoned') && !s.cond.Poisoned && !s.ctm.Poisoned && s.at['cond.Poisoned'] >= 1000 && s.by['cond.Poisoned'] === b.DM_DEVICE);
  const d = { cond: { Blinded: true }, at: {}, by: {} };
  check('the DM\'s timer: on a condition that\'s on, only in a fight', JSON.stringify(b.applyHp(d, 30, { tm: { n: 'Blinded', r: 1 } }, 5, T(0, 2))) === '["ctm.Blinded"]' && d.ctm.Blinded.r === 3
    && throws(() => b.applyHp(d, 30, { tm: { n: 'Prone', r: 1 } }, 5, T(0, 2))) && throws(() => b.applyHp(d, 30, { tm: { n: 'Blinded', r: 1 } }, 5, null)) && throws(() => b.applyHp(d, 30, { tm: { n: 'Blinded', r: 101 } }, 5, T(0, 2))));
  b.applyHp(d, 30, { cond: { n: 'Blinded', on: false } }, 6);
  check('taking the condition off takes its timer too', !d.cond.Blinded && !d.ctm.Blinded);
}

// ── Height tag (#479, spec W1-2): metres in 1.5 m steps, −30 to +300, kept through layout, scenes and undo ──
{
  check('a height is kept on the token (metres); 0 is no h', b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: 9 }).h === 9 && !('h' in b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: 0 }))
    && b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: -30 }).h === -30 && b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: 300 }).h === 300 && b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: '4.5' }).h === 4.5);
  check('refused: off the 1.5 m steps, under −30, over 300, not a number', throws(() => b.checkHeight(1)) && throws(() => b.checkHeight(-31.5)) && throws(() => b.checkHeight(301.5))
    && throws(() => b.checkHeight('up')) && throws(() => b.checkHeight(Infinity)) && throws(() => b.checkToken({ k: 'c', id: PIP, x: 0, y: 0, h: 2 })));
  const toks = [{ k: 'c', id: PIP, x: 1, y: 1, sz: 1, sp: 6 }, { k: 'c', id: COR, x: 4, y: 1, sz: 1, sp: 6 }];
  const r = b.applyHeight(toks, null, [], PIP, 9, { me: 'u1' }, null);
  check('a height change: the token, one history entry {hf, ht}', r.tokens[0].h === 9 && r.undo.length === 1 && r.undo[0].hf === 0 && r.undo[0].ht === 9 && r.undo[0].n === 0 && !('h' in toks[0]));
  check('the same height again: nothing', b.applyHeight(r.tokens, null, r.undo, PIP, 9, { me: 'u1' }, null).err === 'nothing');
  check('a bad height or token: refused', throws(() => b.applyHeight(toks, null, [], PIP, 2, { me: 'u1' }, null)) && throws(() => b.applyHeight(toks, null, [], OTHER, 3, { me: 'u1' }, null)));
  const u = b.applyHistory('undo', r.tokens, null, r.undo, [], null, false);
  check('undo takes the height back (no h left), redo puts it again', !('h' in u.tokens[0]) && u.tokens[0].x === 1 && b.applyHistory('redo', u.tokens, null, u.undo, u.redo, null, false).tokens[0].h === 9);
  const down = b.applyHeight(r.tokens, null, r.undo, PIP, -3, { me: 'u1' }, null), ud = b.applyHistory('undo', down.tokens, null, down.undo, [], null, false);
  check('undo of a second change goes back to the first height', ud.tokens[0].h === 9);
  const lay = b.applyLayout(r.tokens, { place: [{ k: 'c', id: PIP, x: 1, y: 1, sz: 2, sp: 6 }] }, [PIP, COR], []);
  check('a layout change (size) keeps the height; a layout that sets one changes it', lay[0].h === 9 && lay[0].sz === 2
    && b.applyLayout(r.tokens, { place: [{ k: 'c', id: PIP, x: 1, y: 1, h: 1.5 }] }, [PIP, COR], [])[0].h === 1.5);
  const turns = { since: 1, round: 1, cur: 0, list: [{ c: PIP }] };
  const ft = b.applyHeight(toks, null, [], PIP, 6, { me: 'u1' }, turns);
  check('in a fight a height costs no squares', ft.undo[0].n === 0 && JSON.stringify(ft.turn.used) === '{}');
  check('in a fight a player undoes another token\'s height only as the DM', b.applyHistory('undo', b.applyHeight(toks, null, [], COR, 3, { me: 'dm' }, turns).tokens, null,
    b.applyHeight(toks, null, [], COR, 3, { me: 'dm' }, turns).undo, [], turns, false).err === 'otherTurn');
}

// ── Grid types (#480, spec W1-3): hex and none on the grid, off-square places, the turn check in hexes and metres ──
{
  const G = require('../../server/pb_hooks/board_grid.js');
  check('a grid keeps its type (hex flat, hex pointy, none); squares carry none', b.checkGrid({ sq: 80, ox: 0, oy: 0, t: 'hp' }).t === 'hp' && b.checkGrid({ sq: 80, ox: 0, oy: 0, t: 'n' }).t === 'n'
    && !('t' in b.checkGrid({ sq: 80, ox: 0, oy: 0, t: 's' })) && !('t' in b.checkGrid({ sq: 80, ox: 0, oy: 0 })));
  check('refused: an unknown grid type', throws(() => b.checkGrid({ sq: 80, ox: 0, oy: 0, t: 'tri' })) && throws(() => b.checkGrid({ sq: 80, ox: 0, oy: 0, t: '<b>' })));
  check('off squares a token may stand between whole squares (two decimals kept); on squares still not', b.checkToken({ k: 'c', id: PIP, x: 2.456, y: -1.2 }, true).x === 2.46
    && throws(() => b.checkToken({ k: 'c', id: PIP, x: 2.5, y: 0 }, false)) && throws(() => b.checkToken({ k: 'c', id: PIP, x: NaN, y: 0 }, true)) && throws(() => b.checkToken({ k: 'c', id: PIP, x: 501, y: 0 }, true)));
  const HP = { sq: 100, ox: 0, oy: 0, t: 'hp' }, NO = { sq: 100, ox: 0, oy: 0, t: 'n' };
  const turns = { since: 1, round: 1, cur: 0, list: [{ c: PIP }] }, who = { me: 'u1' };
  const hx = (q, r) => Object.assign({ k: 'c', id: PIP, sz: 1, sp: 4 }, G.place(G.toPoint({ q, r }, 'hp'), 1, HP));
  const t0 = hx(0, 0), to4 = hx(4, 0), to5 = hx(3, 2);
  const m4 = b.applyMove([t0], null, [], { id: PIP, x: to4.x, y: to4.y }, who, turns, HP);
  check('hex: a 4-hex move fits a speed of 4 and counts 4', !m4.err && m4.turn.used[PIP] === 4 && m4.tokens[0].x === to4.x, m4.err || m4.turn);
  check('hex: 5 hexes is too far (Dash or Move anyway asks first)', b.applyMove([t0], null, [], { id: PIP, x: to5.x, y: to5.y }, who, turns, HP).err === 'tooFar'
    && !b.applyMove([t0], null, [], { id: PIP, x: to5.x, y: to5.y, dash: true }, who, turns, HP).err);
  const n0 = { k: 'c', id: PIP, x: 0, y: 0, sz: 1, sp: 4 };
  const n1 = b.applyMove([n0], null, [], { id: PIP, x: 2.4, y: 3.2 }, who, turns, NO);
  check('none: the straight line counts (2.4, 3.2 away = 4 squares)', !n1.err && n1.turn.used[PIP] === 4 && n1.tokens[0].x === 2.4, n1.err || n1.turn);
  check('none: a hair further is too far', b.applyMove([n0], null, [], { id: PIP, x: 2.45, y: 3.2 }, who, turns, NO).err === 'tooFar');
  check('squares unchanged: a half square is still refused', throws(() => b.applyMove([n0], null, [], { id: PIP, x: 1.5, y: 0 }, who, null, null)));
  const many = b.applyMoveMany([n0, Object.assign({}, n0, { id: COR })], null, [], [{ id: PIP, x: 1.25, y: 0 }, { id: COR, x: 2.5, y: 0.75 }], { me: 'dm', isDm: true }, null, NO);
  check('none: a group move lands off squares too', !many.err && many.tokens[1].y === 0.75);
  let tk = [Object.assign({}, n0, { sp: 40 })], tn = null;
  for (let i = 0; i < 100; i++) { const r = b.applyMove(tk, tn, [], { id: PIP, x: Math.round((tk[0].x + 0.01) * 100) / 100, y: Math.round((tk[0].y + 0.01) * 100) / 100 }, who, turns, NO); tk = r.tokens; tn = r.turn; }
  check('none: 100 tiny diagonal steps count at least the 1.41 squares they travelled (rounded up; review of #480)', tn.used[PIP] >= 1.41, tn.used);
  check('layout off squares: free places allowed', b.applyLayout([], { place: [{ k: 'c', id: PIP, x: 1.33, y: 2.5 }] }, [PIP], [], true)[0].x === 1.33);
}

// ── The map ruler's readout (web/board-draw.js rulerText; #479 heights, #480 hex and no grid, #493 heights on those
// too): on a hex or gridless map it showed the flat distance only, so a flying goblin 6 m up read as close as one on
// the ground. The readout is the text marker the build fills in. The page's own ruler: e2e-boardheight, e2e-boardhex.
{
  global.window = global.window || {};
  const { rulerText } = require('../../web/board-draw.js');
  const GR = require('../../server/pb_hooks/board_grid.js');
  const texts = require('../../src/text/board.json').draw;
  
  // the readout as players see it: the marker's text with its placeholders filled in
  const read = r => {
    const m = /^\{\{plain:board\.draw\.(\w+)((?: \w+=[^ }]+)*)\}\}$/.exec(r.text);
    if (!m || !texts[m[1]]) return 'no text for ' + r.text;
    const vals = {}; for (const p of m[2].trim().split(' ').filter(Boolean)) { const [k, v] = p.split('='); vals[k] = v; }
    return texts[m[1]].replace(/\{(\w+)\}/g, (_, k) => vals[k]).replace(/~/g, ' ');
  };
  const SQ = { sq: 100, ox: 0, oy: 0, show: true }, HEX = Object.assign({}, SQ, { t: 'hp' }), FREE = Object.assign({}, SQ, { t: 'n' });
  const at = (g, x, y, h) => { return { x: g.ox + (x + 0.5) * g.sq, y: g.oy + (y + 0.5) * g.sq, h }; };
  const mt = m => Math.round(m * 10) / 10 + '~m', ft = m => Math.round(m / 1.5 * 5) + '~ft';   // (~: read() splits on spaces)
  const ruler = (g, a, b, dist) => read(rulerText(g, GR, g.sq, a, b, dist || mt));
  check('grid types known to the shared maths', GR.type(SQ) === 's' && GR.hex(HEX) && GR.type(FREE) === 'n', [GR.type(SQ), GR.type(HEX), GR.type(FREE)]);
  
  // squares, as before (#479)
  check('squares: 2 across, 3 m up → "3 m (2 squares, 3 m up)"', ruler(SQ, at(SQ, 0, 0, 0), at(SQ, 2, 0, 3)) === '3 m (2 squares, 3 m up)', ruler(SQ, at(SQ, 0, 0, 0), at(SQ, 2, 0, 3)));
  check('squares: flat 6 → "9 m (6 squares)"', ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0)) === '9 m (6 squares)', ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0)));
  
  // hexes: height counts the same way (#493)
  const h0 = at(HEX, 0, 0, 0), flatHex = rulerText(HEX, GR, 100, h0, at(HEX, 3, 0, 0), mt).n;
  check('hexes: 3 along the row, on the ground → "4.5 m (3 hexes)"', ruler(HEX, h0, at(HEX, 3, 0, 0)) === '4.5 m (3 hexes)' && flatHex === 3, ruler(HEX, h0, at(HEX, 3, 0, 0)));
  check('hexes: 3 along, 3 m up → "4.5 m (3 hexes, 3 m up)"', ruler(HEX, h0, at(HEX, 3, 0, 3)) === '4.5 m (3 hexes, 3 m up)', ruler(HEX, h0, at(HEX, 3, 0, 3)));
  check('hexes: 3 along, 9 m up: the height counts, "9 m (6 hexes, 9 m up)"', ruler(HEX, h0, at(HEX, 3, 0, 9)) === '9 m (6 hexes, 9 m up)', ruler(HEX, h0, at(HEX, 3, 0, 9)));
  check('hexes: from 6 m up down to the ground → "… 6 m down"', ruler(HEX, at(HEX, 0, 0, 6), at(HEX, 3, 0, 0)) === '6 m (4 hexes, 6 m down)', ruler(HEX, at(HEX, 0, 0, 6), at(HEX, 3, 0, 0)));
  check('hexes: one hex, 1.5 m up → "1.5 m (1 hex, 1.5 m up)"', ruler(HEX, h0, at(HEX, 1, 0, 1.5)) === '1.5 m (1 hex, 1.5 m up)', ruler(HEX, h0, at(HEX, 1, 0, 1.5)));
  check('hexes: straight up, 4.5 m → "4.5 m (3 hexes, 4.5 m up)"', ruler(HEX, h0, at(HEX, 0, 0, 4.5)) === '4.5 m (3 hexes, 4.5 m up)', ruler(HEX, h0, at(HEX, 0, 0, 4.5)));
  
  // no grid: the straight line through the air (#493)
  const f0 = { x: 0, y: 0, h: 0 };
  check('no grid, on the ground: 5 squares\' worth → "7.5 m"', ruler(FREE, f0, { x: 500, y: 0, h: 0 }) === '7.5 m', ruler(FREE, f0, { x: 500, y: 0, h: 0 }));
  check('no grid: 6 m across (4 squares), 4.5 m up → the straight line, "7.5 m (4.5 m up)"', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }) === '7.5 m (4.5 m up)', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }));
  check('no grid: down → "7.5 m (4.5 m down)"', ruler(FREE, { x: 0, y: 0, h: 4.5 }, { x: 400, y: 0, h: 0 }) === '7.5 m (4.5 m down)', ruler(FREE, { x: 0, y: 0, h: 4.5 }, { x: 400, y: 0, h: 0 }));
  
  // in feet (#980): the counts stay, one square included, and a gridless line rounds from the exact distance
  check('feet: "30 ft (6 squares)", "5 ft (1 square)", "15 ft (3 hexes, 10 ft up)"', ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0), ft) === '30 ft (6 squares)' && ruler(SQ, at(SQ, 0, 0), at(SQ, 1, 0), ft) === '5 ft (1 square)' && ruler(HEX, h0, at(HEX, 3, 0, 3), ft) === '15 ft (3 hexes, 10 ft up)', [ruler(SQ, at(SQ, 0, 0), at(SQ, 6, 0), ft), ruler(SQ, at(SQ, 0, 0), at(SQ, 1, 0), ft), ruler(HEX, h0, at(HEX, 3, 0, 3), ft)]);
  check('feet, no grid: "25 ft (15 ft up)"', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }, ft) === '25 ft (15 ft up)', ruler(FREE, f0, { x: 400, y: 0, h: 4.5 }, ft));

  // every ruler text the code can show exists, with the placeholders it fills
  for (const k of ['measure', 'measureOne', 'measureUp', 'measureDown', 'measureOneUp', 'measureOneDown', 'measureHex', 'measureHexOne', 'measureHexUp', 'measureHexDown', 'measureHexOneUp', 'measureHexOneDown', 'measureFree', 'measureFreeUp', 'measureFreeDown'])
    check('text board.draw.' + k + ' is there', typeof texts[k] === 'string' && texts[k].length > 0);
}
if (failed) { console.log(failed + ' failed'); process.exit(1); }
