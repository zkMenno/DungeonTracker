// Unit test of server/pb_hooks/board_fx.js (map mode phase 2, #256; spec: the project doc claude/map-mode-spec.md,
// part "Phase 2"): an effect cleaned as cast, who may place, move and remove (P2-2 a), the limits (12 a board, 4 a
// caster, summons inside the 60 tokens), summons with HP on the board or on the sheet (P2-3 a), how effects end
// (concentration, rounds in turn mode, aiming guides after a minute, the caster leaving), the shared undo history
// for effects, the worst-case sizes against the fields, and which tokens are inside an area.
// Plain node, no server. Run: node tools/test/board-fx.js (part of bash tools/test.sh lint).
const F = require('../../server/pb_hooks/board_fx.js');
const bu = require('../../server/pb_hooks/board_utils.js');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };
const PIP = 'pippippippip001', COR = 'corcorcorcor002', NOW = 1763550000000;
let n = 0; const id = p => p + String(++n).padStart(8, '0');
const fog = (o) => Object.assign({ sp: 'Fog Cloud', by: PIP, sh: 'sphere', a: 4, x: 10, y: 10, conc: true, ob: true }, o);

// ── an effect as cast ──
let f = F.checkFx(fog({ evil: 1, sp: '<b>Fog</b>\nCloud' }), id('e'), null, NOW);
check('an effect is cleaned and keeps only its fields', !('evil' in f) && f.sp === '‹b>Fog‹/b> Cloud' && f.id === 'e00000001' && f.at === NOW && f.until === null && f.ob === true && f.w === null, f);
check('sizes and origins in half squares (a sphere\'s centre on a corner)', F.checkFx(fog({ x: 10.5, a: 2.5 }), 'e1', null, NOW).x === 10.5);
check('refused: an unknown shape, size 0 or over 40, a third of a square, off the board, a caster that isn\'t an id, a turn of 360°',
  throws(() => F.checkFx(fog({ sh: 'blob' }), 'e1', null, NOW)) && throws(() => F.checkFx(fog({ a: 0 }), 'e1', null, NOW))
  && throws(() => F.checkFx(fog({ a: 41 }), 'e1', null, NOW)) && throws(() => F.checkFx(fog({ x: 10.3 }), 'e1', null, NOW))
  && throws(() => F.checkFx(fog({ y: 501 }), 'e1', null, NOW)) && throws(() => F.checkFx(fog({ by: '../x' }), 'e1', null, NOW))
  && throws(() => F.checkFx(fog({ sh: 'cone', d: 360 }), 'e1', null, NOW)) && throws(() => F.checkFx(null, 'e1', null, NOW)));
check('refused, as cover pieces are (#532): a size or place of true, null or "" (they read as 1 and 0)',
  [{ a: true }, { x: true }, { y: null }, { x: '' }, { sh: 'line', a: 4, w: true }].every(o => throws(() => F.checkFx(fog(o), 'e1', null, NOW)))
  && throws(() => F.move([F.checkFx(fog(), 'e1', null, NOW)], 'e1', { x: true }, PIP, NOW)));
check('a line has a width (1 square unless given), a sphere\'s direction is always 0',
  F.checkFx({ sp: 'Lightning Bolt', by: PIP, sh: 'line', a: 20, x: 0, y: 0, d: 90 }, 'e1', null, NOW).w === 1 && F.checkFx(fog({ d: 90 }), 'e1', null, NOW).d === 0);
check('a hue is a short word or nothing (never markup or a colour string to inject)', F.checkFx(fog({ hue: 'fire' }), 'e1', null, NOW).hue === 'fire' && F.checkFx(fog({ hue: 'red;x:1' }), 'e1', null, NOW).hue === null);
const TURNS = { since: NOW - 5000, round: 2, cur: 1, list: [{ n: 'Cor', c: COR }, { n: 'Pip', c: PIP }] };
f = F.checkFx(fog({ r: 10 }), 'e1', TURNS, NOW);
check('"1 minute" in a fight runs out 10 rounds later on the caster\'s turn', JSON.stringify(f.until) === JSON.stringify({ s: TURNS.since, r: 12, c: 1 }), f.until);
check('…outside a fight rounds don\'t time out (the DM\'s call)', F.checkFx(fog({ r: 10 }), 'e1', null, NOW).until === null);
check('refused: 0 or 601 rounds', throws(() => F.checkFx(fog({ r: 0 }), 'e1', TURNS, NOW)) && throws(() => F.checkFx(fog({ r: 601 }), 'e1', TURNS, NOW)));

// ── who may (P2-2 a) ──
const DM = { isDm: true, mine: [] }, PIPP = { isDm: false, mine: [PIP] }, CORP = { isDm: false, mine: [COR] };
const pf = { by: PIP };
check('the caster places, removes and changes their summon\'s HP; the DM any', F.mayFx('place', pf, PIPP) === null && F.mayFx('remove', pf, PIPP) === null && F.mayFx('hp', pf, PIPP) === null && F.mayFx('remove', pf, DM) === null && F.mayFx('place', { by: 'dm' }, DM) === null);
check('another player can\'t place for Pip, remove Pip\'s or place the DM\'s', F.mayFx('place', pf, CORP) === 'fxNotYours' && F.mayFx('remove', pf, CORP) === 'fxNotYours' && F.mayFx('hp', pf, CORP) === 'fxNotYours' && F.mayFx('place', { by: 'dm' }, CORP) === 'fxNotYours');
check('anyone at the table moves and aims any effect', F.mayFx('move', pf, CORP) === null && F.mayFx('move', { by: 'dm' }, CORP) === null);
check('the DM\'s lock stops everyone else, even the caster; never the DM', F.mayFx('move', pf, CORP, true) === 'locked' && F.mayFx('remove', pf, PIPP, true) === 'locked' && F.mayFx('place', pf, PIPP, true) === 'locked' && F.mayFx('remove', pf, DM, true) === null);

// ── limits ──
const mk = (by, i) => F.checkFx(fog({ by, x: i }), id('e'), null, NOW);
let fx = [];
for (let i = 0; i < 4; i++) fx = F.place(fx, [], mk(PIP, i), []).fx;
check('a caster has at most 4 effects on a board', F.place(fx, [], mk(PIP, 9), []).err === 'fxCaster' && F.place(fx, [], mk(COR, 9), []).fx.length === 5);
for (let i = 0; i < 8; i++) fx = F.place(fx, [], mk('dm', i), []).fx;
check('a board has at most 12 (the DM\'s own spells count only toward that)', fx.length === 12 && F.place(fx, [], mk('dm', 0), []).err === 'fxFull' && F.place(fx, [], mk(COR, 0), []).err === 'fxFull');
const tok = (i, k = 'c') => ({ k, id: k === 'c' ? 'c' + String(i).padStart(14, '0') : 'gob' + i, x: i, y: 0, sz: 1, sp: 6 });
const fifty9 = Array.from({ length: 59 }, (_, i) => tok(i));
const fam = F.checkFx({ sp: 'Conjure Animals', by: PIP, sh: 'emanation', a: 2, x: 0, y: 0, conc: true }, 'e9', null, NOW);
const two = F.checkSummons([{ n: 'Wolf', x: 1, y: 1, hp: { max: 11 } }, { n: 'Wolf', x: 2, y: 1, hp: { max: 11 } }], fam, () => id('s'));
check('summons count toward the 60 tokens (59 + 2 refused, 58 + 2 fine)', F.place([], fifty9, fam, two).err === 'tokensFull' && F.place([], fifty9.slice(1), fam, two).tokens.length === 60);
check('at most 8 summons a spell', throws(() => F.checkSummons(Array.from({ length: 9 }, () => ({ n: 'Wolf', x: 0, y: 0 })), fam, () => id('s'))));

// ── summons (P2-3 a) ──
const owl = F.checkSummons([{ n: 'Owl', ic: 'owl', x: 3, y: 4, sz: 1, pet: 12345, hp: { now: 1, max: 1 } }], fam, () => id('s'))[0];
check('a D&D Beyond creature (pet) keeps its HP on the sheet: the board stores none', owl.k === 's' && owl.pet === 12345 && owl.hp === null && owl.of === PIP && owl.fx === 'e9' && /^s\d{8}$/.test(owl.id), owl);
check('any other summon keeps its HP on the board (full when only max is given)', JSON.stringify(two[0].hp) === '{"now":11,"max":11}' && two[0].pet === null);
check('refused: HP over 999, now over max, an icon that isn\'t a word', throws(() => F.checkSummons([{ n: 'X', x: 0, y: 0, hp: { max: 1000 } }], fam, () => 's1'))
  && throws(() => F.checkSummons([{ n: 'X', x: 0, y: 0, hp: { now: 5, max: 4 } }], fam, () => 's1')) && F.checkSummons([{ n: 'X', x: 0, y: 0, ic: '<img>' }], fam, () => 's1')[0].ic === null);
check('board_utils accepts summon tokens for moves: one moves on its caster\'s turn, not on another\'s', bu.mayMove(owl, { me: 'u', isDm: false }, TURNS, false) === null
  && bu.mayMove(owl, { me: 'u', isDm: false }, Object.assign({}, TURNS, { cur: 0 }), false) === 'notYourTurn');
check('…the DM\'s layout still can\'t make a summon (only a spell does)', throws(() => bu.checkToken(owl)));

// ── how effects end ──
const pipFog = F.checkFx(fog(), 'ef', null, NOW), corWall = F.checkFx(fog({ by: COR, sp: 'Wall of Fire' }), 'ew', null, NOW);
const tks = [tok(1), Object.assign({}, owl, { fx: 'ef' })];
let r = F.concEnded([pipFog, corWall], tks, PIP, null);
check('Pip drops concentration: Pip\'s Fog Cloud and its summon go; Corwin\'s wall stays', r && r.fx.length === 1 && r.fx[0].id === 'ew' && r.tokens.length === 1 && r.ended[0] === 'ef', r);
check('…Pip now concentrating on another spell ends it the same way', F.concEnded([pipFog], [], PIP, 'Bless') !== null);
check('…still on Fog Cloud: nothing changes (no write)', F.concEnded([pipFog, corWall], tks, PIP, 'Fog Cloud') === null);
check('…a spell without concentration doesn\'t end with it', F.concEnded([F.checkFx(fog({ conc: false }), 'e1', null, NOW)], [], PIP, null) === null);
const timed = F.checkFx(fog({ r: 10 }), 'et', TURNS, NOW);
const at = (round, cur, since = TURNS.since) => Object.assign({}, TURNS, { round, cur, since });
check('rounds: still there one row before it ends, gone on the caster\'s turn 10 rounds on, and later',
  F.roundsUp([timed], [], at(12, 0)) === null && F.roundsUp([timed], [], at(12, 1)).fx.length === 0 && F.roundsUp([timed], [], at(13, 0)).fx.length === 0);
check('…a new fight (another since) or no fight never times it out', F.roundsUp([timed], [], at(99, 0, NOW)) === null && F.roundsUp([timed], [], null) === null);
const guide = F.checkFx({ sp: 'Fireball', by: PIP, sh: 'sphere', a: 4, x: 5, y: 5, i: true }, 'eg', null, NOW);
check('an aiming guide goes after a minute untouched, not before', F.aimedOut([guide], [], NOW + 59000) === null && F.aimedOut([guide], [], NOW + 60001).fx.length === 0);
check('…moving it starts the minute again', F.aimedOut(F.move([guide], 'eg', { x: 6 }, 'u', NOW + 50000).fx, [], NOW + 100000) === null);
check('prune: both rules at once, and nothing else', F.prune([guide, timed, pipFog], [], at(12, 1), NOW + 61000).fx.map(x => x.id).join() === 'ef');
check('the caster leaving takes all their effects and summons', F.casterGone([pipFog, corWall], tks, PIP).fx.length === 1 && F.casterGone([pipFog, corWall], tks, PIP).tokens.length === 1);

// ── moving and removing, and the shared history ──
const cone = F.checkFx({ sp: 'Burning Hands', by: PIP, sh: 'cone', a: 3, x: 2, y: 2, d: 0 }, 'ec', null, NOW);
let m = F.move([cone], 'ec', { x: 3, d: 90 }, 'userA', NOW + 1);
check('a move or aim changes x, y and d only, and gives a history entry', m.fx[0].x === 3 && m.fx[0].y === 2 && m.fx[0].d === 90 && m.fx[0].a === 3 && JSON.stringify(m.entry) === '{"f":"ec","x":2,"y":2,"d":0,"tx":3,"ty":2,"td":90,"by":"userA"}', m);
check('refused: a direction of 400, a gone effect', throws(() => F.move([cone], 'ec', { d: 400 }, 'u', NOW)) && F.move([cone], 'ex', {}, 'u', NOW).err === 'fxGone');
check('a sphere can\'t be turned (d stays 0)', F.move([pipFog], 'ef', { d: 45 }, 'u', NOW).fx[0].d === 0);
let h = bu.applyHistory('undo', [], {}, [m.entry], [], TURNS, false, m.fx);
check('Undo puts an aimed cone back, even for a player in a fight (effects aren\'t turn-bound)', h && h.fx[0].x === 2 && h.fx[0].d === 0 && h.redo.length === 1 && h.undo.length === 0, h);
h = bu.applyHistory('redo', [], {}, h.undo, h.redo, null, false, h.fx);
check('…and Redo turns it again', h.fx[0].x === 3 && h.fx[0].d === 90);
const rm = F.remove([pipFog], tks, 'ef');
const rmEntry = { f: 'ef', rm: rm.removed, sm: rm.summons, by: 'u' };
h = bu.applyHistory('undo', rm.tokens, {}, [rmEntry], [], null, false, rm.fx, () => false);
check('Undo of a removal puts the effect and its summon back', h && h.fx.length === 1 && h.tokens.some(t => t.k === 's' && t.fx === 'ef'), h);
h = bu.applyHistory('undo', rm.tokens, {}, [m.entry, rmEntry], [], null, false, rm.fx, () => true);
check('…not when its spell has ended since; that entry leaves the history so the next Undo isn\'t stuck on it', h.err === 'fxEnded' && h.undo.length === 1 && h.undo[0].f === 'ec' && h.redo.length === 0, h);
const pipOwl = Object.assign({}, owl, { x: 5 }), owlMove = { id: owl.id, x: 3, y: 4, tx: 5, ty: 4, k: bu.turnKey(TURNS), n: 2 };
check('in a fight Pip undoes his summon\'s move on his own turn (a summon\'s moves are its caster\'s)', ((bu.applyHistory('undo', [pipOwl], { key: bu.turnKey(TURNS), used: {} }, [owlMove], [], TURNS, false, []).tokens || [{}])[0].x === 3));
check('…an entry whose effect has gone (ended) is skipped, the move before it undone',
  bu.applyHistory('undo', [Object.assign(tok(1), { x: 9 })], {}, [{ id: tok(1).id, x: 1, y: 0, tx: 9, ty: 0, k: '', n: 0 }, m.entry], [], null, false, []).tokens[0].x === 1);

// ── worst cases against the field sizes (migration 1764200000_board_fx.js) ──
const EMO = '🐉'.repeat(60), worst = o => Object.assign({ sp: EMO, by: PIP, sh: 'line', a: 40, w: 40, x: -499.5, y: -499.5, d: 359, on: 'c00000000000001', conc: true, r: 600, hue: 'lightningxxx', dt: true, ob: true, i: true }, o);
const W = Array.from({ length: 12 }, (_, i) => F.checkFx(worst(), 'e' + String(i).padStart(8, '0'), Object.assign({}, TURNS, { round: 999, cur: 49 }), NOW));
check('12 worst-case effects fit fx (8000 bytes)', F.bytes(W) <= 8000, F.bytes(W));
const WS = Array.from({ length: 60 }, (_, i) => ({ k: 's', id: 's' + String(i).padStart(8, '0'), x: -500, y: -500, sz: 4, sp: 40, of: PIP, fx: 'e00000000', pet: null, hp: { now: 999, max: 999 }, n: EMO, ic: 'x'.repeat(24) }));
check('60 worst-case summon tokens fit tokens (30000 bytes)', F.bytes(WS) <= 30000, F.bytes(WS));
const bigRm = { f: 'e00000000', rm: W[0], sm: WS.slice(0, 8), by: 'abcdefghijklmno' };
const hist = F.fitHistory(Array.from({ length: 12 }, () => bigRm));
check('the history keeps at most 10 and drops the oldest to stay under 15000 bytes (undo, redo: 16000)', hist.length >= 1 && hist.length <= 10 && F.bytes(hist) <= 15000, [hist.length, F.bytes(hist)]);
check('…small entries keep all 10', F.fitHistory(Array.from({ length: 12 }, () => m.entry)).length === 10);

// ── who's inside (for the board's marks) ──
const T1 = (x, y, sz = 1) => ({ id: 't' + x + '_' + y, x, y, sz });
const ball = F.checkFx({ sp: 'Fireball', by: PIP, sh: 'sphere', a: 4, x: 10, y: 10 }, 'e1', null, NOW);
check('Fireball (6 m sphere): a token 3 squares off is in, 4 squares straight off is in (centre at 3.5), 5 off is out',
  F.inside(ball, [T1(12, 9)]).length === 1 && F.inside(ball, [T1(13, 9)]).length === 1 && F.inside(ball, [T1(14, 9)]).length === 0);
const bh = F.checkFx({ sp: 'Burning Hands', by: PIP, sh: 'cone', a: 3, x: 1, y: 1, d: 0 }, 'e1', null, NOW);
check('Burning Hands (4.5 m cone east): in front in, behind out, far side out', F.inside(bh, [T1(2, 0)]).length === 1 && F.inside(bh, [T1(0, 0)]).length === 0 && F.inside(bh, [T1(1, 3)]).length === 0);
const lb = F.checkFx({ sp: 'Lightning Bolt', by: PIP, sh: 'line', a: 20, w: 1, x: 0, y: 5, d: 0 }, 'e1', null, NOW);
check('Lightning Bolt (30 m × 1.5 m line): the row it runs along in, the next row out', F.inside(lb, [T1(15, 4)]).length === 1 && F.inside(lb, [T1(15, 6)]).length === 0);
const sg = F.checkFx({ sp: 'Spirit Guardians', by: PIP, sh: 'emanation', a: 3, x: 0, y: 0, on: 'tPip' }, 'e1', null, NOW);
const pipTok = { id: 'tPip', x: 20, y: 20, sz: 1 };
check('Spirit Guardians follows its caster\'s token, not its stored x/y, and doesn\'t count the caster',
  F.inside(sg, [pipTok, T1(23, 20), T1(1, 0)]).join() === 't23_20');
check('a Large token counts when any of its squares is inside', F.inside(ball, [T1(14, 9, 2)]).length === 0 && F.inside(ball, [T1(13, 10, 2)]).length === 1);

// review of #480: a summon on a hex or gridless map stands between whole squares (its caster does too), snapped to a hex
{ const G = require('../../server/pb_hooks/board_grid.js'), HP = { sq: 100, ox: 0, oy: 0, t: 'hp' };
  const s = F.checkSummons([{ n: 'Owl', x: 4.37, y: 2.12, sz: 1 }], fam, () => id('s'), HP)[0], m = G.mid(s), c = G.toPoint(G.hexAt(m, 'hp'), 'hp');
  check('hex: a summon beside a caster between whole squares is taken, on a hex\'s middle', Math.hypot(m.x - c.x, m.y - c.y) < 0.011, s);
  check('no grid: where the caster put it', F.checkSummons([{ n: 'Owl', x: 4.37, y: 2.12 }], fam, () => id('s'), { sq: 100, ox: 0, oy: 0, t: 'n' })[0].x === 4.37);
  check('squares: still whole squares only', throws(() => F.checkSummons([{ n: 'Owl', x: 4.37, y: 2 }], fam, () => id('s'), { sq: 100, ox: 0, oy: 0 }))); }

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
