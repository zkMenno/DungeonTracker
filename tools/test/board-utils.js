// Unit test of server/pb_hooks/board_utils.js (map mode, phase 1 job 1): the grid and token checks, who may move
// which token (Menno's decisions of 18 Nov), turn-mode speed and Dash, the DM's undo, and what players may know of
// the DM's fight (bloodied, down and conditions; never HP or AC). Plain node, no server.
// Run: node tools/test/board-utils.js (part of bash tools/test.sh lint). Prints PASS/FAIL and exits non-zero on a failure.
const b = require('../../server/pb_hooks/board_utils.js');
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

// ── who may move (decisions 2 and 3) ──
const owners = { [PIP]: 'uPip', [COR]: 'uCor' };
const who = (me, isDm) => ({ me, isDm: !!isDm, ownerOf: id => owners[id] || '' });
const pipT = t[0], gob = t[1], corT = { k: 'c', id: COR, x: 2, y: 2, sz: 1, sp: 6 };
const fight = { since: 1, round: 2, cur: 0, list: [{ n: 'Pip', t: 18, c: PIP }, { n: 'Goblin', t: 12 }, { n: 'Corwin', t: 9, c: COR }] };
check('free mode: a player moves their own token', b.mayMove(pipT, who('uPip'), null, false) === null);
check('free mode: not someone else\'s, not an enemy', b.mayMove(corT, who('uPip'), null, false) === 'notYours' && b.mayMove(gob, who('uPip'), null, false) === 'notYours');
check('the lock stops players, not the DM', b.mayMove(pipT, who('uPip'), null, true) === 'locked' && b.mayMove(pipT, who('uDm', true), null, true) === null);
check('turn mode: only the active token, by its owner', b.mayMove(pipT, who('uPip'), fight, false) === null && b.mayMove(corT, who('uCor'), fight, false) === 'notYourTurn');
check('turn mode: the DM moves anyone, enemies too', b.mayMove(corT, who('uDm', true), fight, false) === null && b.mayMove(gob, who('uDm', true), fight, false) === null);

// ── speed and Dash in turn mode ──
let r = b.applyMove(t, {}, [], { id: PIP, x: 5, y: 1 }, who('uPip'), fight);   // 4 squares
check('a move within speed goes, and is counted for this turn', !r.err && r.tokens[0].x === 5 && r.turn.used[PIP] === 4);
const r2 = b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 8, y: 1 }, who('uPip'), fight);   // 3 more: 7 of 6
check('…past speed is refused (tooFar)', r2.err === 'tooFar');
const r3 = b.applyMove(r.tokens, r.turn, r.undo, { id: PIP, x: 8, y: 1, dash: true }, who('uPip'), fight);
check('…with Dash, up to twice the speed', !r3.err && r3.turn.used[PIP] === 7);
check('diagonals count one square each (the 5e default)', b.dist({ x: 0, y: 0 }, { x: 3, y: 3 }) === 3);
const nextTurn = Object.assign({}, fight, { cur: 2 });
const r4 = b.applyMove(r3.tokens.concat([corT]), r3.turn, r3.undo, { id: COR, x: 6, y: 2 }, who('uCor'), nextTurn);
check('a new turn starts a new count', !r4.err && r4.turn.key === b.turnKey(nextTurn) && r4.turn.used[COR] === 4 && !(PIP in r4.turn.used));
check('the DM is never limited by speed', !b.applyMove(t, {}, [], { id: gob.id, x: 60, y: 60 }, who('uDm', true), fight).err);
check('refused: half squares or far off the map', throws(() => b.applyMove(t, {}, [], { id: PIP, x: 1.5, y: 1 }, who('uDm', true), null)) && throws(() => b.applyMove(t, {}, [], { id: PIP, x: 999, y: 1 }, who('uDm', true), null)));

// ── undo ──
const u1 = b.applyUndo(r3.tokens, r3.undo);
check('undo puts the last move back', u1.tokens[0].x === 5 && u1.undo.length === 1);
check('undo skips a token that left the map; nothing to undo gives null', b.applyUndo([], [{ id: PIP, x: 1, y: 1 }]) === null && b.applyUndo(t, []) === null);
let undo = []; for (let i = 0; i < 15; i++) undo = b.applyMove(t, {}, undo, { id: PIP, x: i, y: 0 }, who('uDm', true), null).undo;
check('the undo list keeps the last 10', undo.length === 10);

// ── what players may know of the fight (decision 1) ──
const f = { copies: [{ id: 'gob1', t: 'g', name: 'Goblin <b>boss</b>', max: 20, hp: 9, ac: 15, cond: ['Prone', 'Nope'], lu: 0, sp: [] },
  { id: 'gob2', name: 'Goblin', max: 7, hp: 0 }, { id: 'gob3', name: 'Goblin', max: 7, hp: 4 }] };
const s = b.foesSummary(f);
check('bloodied below half HP, down at 0, known conditions', s[0].b === true && s[0].d === false && s[1].d === true && s[1].b === false && s[2].b === false && JSON.stringify(s[0].cond) === '["Prone"]');
check('never HP, max HP, AC, attacks or the type', s.every(x => JSON.stringify(Object.keys(x).sort()) === '["b","cond","d","id","n"]'));
check('names cleaned ("<" made harmless)', s[0].n.indexOf('<') < 0);
check('no fight: no enemies', b.foesSummary(null).length === 0);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
