// Unit test of walls, doors and light (#481; server/pb_hooks/board_walls.js, and board_fog.js reveal with sight),
// plain node, no server. Why: walls decide which fog a hero's move lifts, so a wall the server misreads either shows
// players the room behind it or keeps a lit room dark; and what the DM's board or a player sends must never break a
// map's walls (size, shape, a locked door). Who may do what on a server: tools/test/web/boardwallstest.py; the page:
// e2e-boardwalls.js. Run: node tools/test/board-walls.js (or bash tools/verify.sh board-walls).
const W = require('../../server/pb_hooks/board_walls.js'), F = require('../../server/pb_hooks/board_fog.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };
const M = { id: 'aaaaaaaaaaaaaaa', w: 2000, h: 1000, x: 0, y: 0, scale: 1 };

// segments
ok('a wall is kept on the picture and rounded', JSON.stringify(W.checkSeg({ i: 'w001', a: [-5, 10.4, 2500, 999.6] }, M)) === JSON.stringify({ i: 'w001', a: [0, 10, 2000, 1000], k: 'w' }), W.checkSeg({ i: 'w001', a: [-5, 10.4, 2500, 999.6] }, M));
ok('a door starts closed', W.checkSeg({ i: 'd001', a: [0, 0, 10, 0], k: 'd' }, M).s === 'c');
ok('a window has no state', W.checkSeg({ i: 'n001', a: [0, 0, 10, 0], k: 'n', s: 'o' }, M).s === undefined);
for (const [n, s] of [['no id', { a: [0, 0, 1, 1] }], ['a long id', { i: 'abcdefghi', a: [0, 0, 1, 1] }], ['an id with a <', { i: 'ab<d', a: [0, 0, 1, 1] }], ['three numbers', { i: 'w002', a: [0, 0, 1] }],
  ['text ends', { i: 'w002', a: ['0', 0, 1, 1] }], ['a point', { i: 'w002', a: [5, 5, 5, 5] }], ['a bad kind', { i: 'w002', a: [0, 0, 1, 1], k: 'x' }], ['a bad door', { i: 'w002', a: [0, 0, 1, 1], k: 'd', s: 'x' }], ['Infinity', { i: 'w002', a: [0, 0, Infinity, 1] }]])
  ok('refused as a wall: ' + n, throws(() => W.checkSeg(s, M)));
ok('a light: dim defaults to twice bright; radii to ½ m', JSON.stringify(W.checkLight({ i: 'l001', x: 5, y: 5, b: 6.2 }, M)) === JSON.stringify({ i: 'l001', x: 5, y: 5, b: 6, d: 12.5 }), W.checkLight({ i: 'l001', x: 5, y: 5, b: 6.2 }, M));
ok('a light over 60 m or dim under bright is refused', throws(() => W.checkLight({ i: 'l001', x: 1, y: 1, b: 6, d: 61 }, M)) && throws(() => W.checkLight({ i: 'l001', x: 1, y: 1, b: 9, d: 6 }, M)) && throws(() => W.checkLight({ i: 'l001', x: 1, y: 1, b: -1, d: 6 }, M)));

// edits
const seg = (i, k, s) => Object.assign({ i, a: [100, 0, 100, 1000], k: k || 'w' }, s ? { s } : {});
let e = W.applyEdit([], { add: [seg('w001'), seg('d001', 'd')] }, M, W.checkSeg, W.MAX_WALLS, 'wall');
ok('the DM adds two segments', e.list.length === 2 && e.put.length === 2 && e.took.length === 0);
e = W.applyEdit(e.list, { set: [seg('d001', 'd', 'l')], rm: ['w001'] }, M, W.checkSeg, W.MAX_WALLS, 'wall');
ok('…locks the door and removes the wall: took holds the old versions', e.list.length === 1 && e.list[0].s === 'l' && e.took.map(x => x.i + (x.s || '')).join() === 'w001,d001c', e);
ok('an id already there is refused on add', throws(() => W.applyEdit(e.list, { add: [seg('d001')] }, M, W.checkSeg, 400, 'wall')));
ok('an unknown id is refused on set and rm', throws(() => W.applyEdit(e.list, { rm: ['zzzz'] }, M, W.checkSeg, 400, 'wall')) && throws(() => W.applyEdit(e.list, { set: [seg('zzzz')] }, M, W.checkSeg, 400, 'wall')));
ok('nothing to change is refused', throws(() => W.applyEdit([], {}, M, W.checkSeg, 400, 'wall')) && throws(() => W.applyEdit([], [], M, W.checkSeg, 400, 'wall')));
const many = n => Array.from({ length: n }, (_, j) => seg('w' + String(j).padStart(3, '0')));
ok('400 walls fit, the 401st is refused ("full")', W.applyEdit([], { add: many(400) }, M, W.checkSeg, 400, 'wall').list.length === 400 &&
  /full$/.test((() => { try { W.applyEdit(many(400), { add: [seg('x999')] }, M, W.checkSeg, 400, 'wall'); } catch (er) { return er.message; } })()));
ok('more than 400 changes at once are refused', throws(() => W.applyEdit([], { add: many(401) }, M, W.checkSeg, 1000, 'wall')));
ok('40 lights fit, the 41st is refused', throws(() => W.applyEdit(W.lightsOf(Array.from({ length: 40 }, (_, j) => ({ i: 'l' + String(j).padStart(3, '0'), x: 1, y: 1, b: 1 })), M), { add: [{ i: 'l999', x: 1, y: 1, b: 1 }] }, M, W.checkLight, W.MAX_LIGHTS, 'light')));
ok('a stored list read back drops bad entries, doubles and anything past the cap', W.wallsOf([seg('w001'), { i: 'w001', a: [0, 0, 1, 1] }, 'x', null, { i: 'bad<', a: [0, 0, 1, 1] }].concat(many(450)), M).length === 400);

// doors
const ds = [seg('d001', 'd'), seg('d002', 'd', 'l'), seg('w001')];
ok('anyone at the table opens a closed door', W.tapDoor(ds, 'd001', 'o', 'table').list[0].s === 'o');
ok('…not a locked one ("Locked")', W.tapDoor(ds, 'd002', 'o', 'table').err === 'doorLocked');
ok('…and never locks one', W.tapDoor(ds, 'd001', 'l', 'table').err === 'doorLocked');
ok('the DM opens a locked door, and locks one', W.tapDoor(ds, 'd002', 'o', 'dm').list[1].s === 'o' && W.tapDoor(ds, 'd001', 'l', 'dm').list[0].s === 'l');
ok('a wall is not a door; an unknown id or state is refused', W.tapDoor(ds, 'w001', 'o', 'dm').err === 'noDoor' && W.tapDoor(ds, 'zzzz', 'o', 'dm').err === 'noDoor' && W.tapDoor(ds, 'd001', 'x', 'dm').err === 'noDoor');
ok('a tap that changes nothing says so (two taps at once)', W.tapDoor(ds, 'd001', 'c', 'table').err === 'same');

// history
const en = W.doorEntry(M.id, 'd001', 'c', 'o', 'u1', 7), opened = W.tapDoor(ds, 'd001', 'o', 'table').list;
ok('a door tap\'s Undo closes it again, its Redo opens it', W.stepEntry('undo', en, opened, false).list[0].s === 'c' && W.stepEntry('redo', en, ds, false).list[0].s === 'o');
ok('a tap someone changed since is skipped', W.stepEntry('undo', en, ds, false).skip === true);
ok('a door that went is skipped', W.stepEntry('undo', en, [seg('w001')], false).skip === true);
ok('a player can\'t step the DM locking a door', W.stepEntry('undo', W.doorEntry(M.id, 'd001', 'c', 'l', 'dm', 1), ds, false).err === 'wallDm');
const ed = W.editEntry(M.id, [seg('w009')], [seg('w001')], 'dm', 3);
ok('a wall edit\'s Undo takes the new segment out and puts the old one back (the DM only)', (() => { const r = W.stepEntry('undo', ed, [seg('w009'), seg('d001', 'd')], true); return r.list.map(x => x.i).sort().join() === 'd001,w001'; })() && W.stepEntry('undo', ed, [], false).err === 'wallDm');
ok('…its Redo does it again', W.stepEntry('redo', ed, [seg('w001')], true).list.map(x => x.i).join() === 'w009');
ok('an edit too big for the history isn\'t kept as an entry', W.editEntry(M.id, many(200), [], 'dm', 1) === null);

// token lights
const toks = [{ k: 'c', id: 'charaaaaaaaaaaa', x: 1, y: 1, sz: 1 }, { k: 'f', id: 'foe1', x: 5, y: 5, sz: 1 }];
let tl = W.setTLight({}, 'charaaaaaaaaaaa', { b: 6, d: 12 }, toks);
ok('a token gets a torch', tl.charaaaaaaaaaaa.b === 6 && tl.charaaaaaaaaaaa.d === 12);
ok('…a token not on the board is refused; a gone token\'s light goes', throws(() => W.setTLight(tl, 'nope', { b: 1 }, toks)) && !W.setTLight(Object.assign({ gone: { b: 1, d: 2 } }, tl), 'foe1', { b: 1, d: 2 }, toks).gone);
ok('…and puts it out with null', !W.setTLight(tl, 'charaaaaaaaaaaa', null, toks).charaaaaaaaaaaa);
ok('a player\'s torch is at most 24 m (what the page offers; the DM still up to 60 m; 29 Nov review)', throws(() => W.setTLight({}, 'charaaaaaaaaaaa', { b: 30, d: 60 }, toks, W.PLAYER_R)) && W.setTLight({}, 'charaaaaaaaaaaa', { b: 12, d: 24 }, toks, W.PLAYER_R).charaaaaaaaaaaa.d === 24 && W.setTLight({}, 'charaaaaaaaaaaa', { b: 30, d: 60 }, toks).charaaaaaaaaaaa.d === 60);
ok('an edit shows more only with a light added or changed, or a wall or closed door taken out', !W.showsMore([], { rm: ['l001'] }) && !W.showsMore([{ k: 'n' }, { k: 'd', s: 'o' }]) && W.showsMore([{ k: 'w' }]) && W.showsMore([{ k: 'd', s: 'l' }]) && W.showsMore([], { add: [{}] }) && W.showsMore([], { set: [{}] }));

// sight
const grid = { sq: 100, ox: 0, oy: 0 };
const withWalls = (ws, ls, hidden) => [Object.assign({}, M, { walls: ws, lights: ls || [], hidden: !!hidden })];
let sg = W.sightOf(withWalls([seg('w001'), seg('d001', 'd', 'o'), seg('d002', 'd'), seg('n001', 'n')]), grid, toks, tl);
ok('walls and closed doors stop sight; open doors and windows don\'t', sg.walls.length === 2, sg.walls);
ok('a token\'s torch is a light at its middle (12 m dim = 8 squares + half the token)', sg.lights.length === 1 && sg.lights[0].x === 150 && sg.lights[0].r === 850, sg.lights);
ok('a hidden map\'s walls do nothing', W.sightOf(withWalls([seg('w001')], [], true), grid, [], {}).walls.length === 0);
ok('a map moved and scaled moves its walls', JSON.stringify(W.sightOf([Object.assign({}, M, { x: 50, y: 20, scale: 2, walls: [seg('w001')] })], grid, [], {}).walls[0]) === '[250,20,250,2020]');
ok('a line through a wall is stopped; one ending on it or beside it isn\'t', W.blocked([[100, 0, 100, 1000]], 50, 50, 150, 50) && !W.blocked([[100, 0, 100, 1000]], 50, 50, 100, 50) && !W.blocked([[100, 0, 100, 500]], 50, 600, 150, 600));
ok('a line through the corner where two walls meet is stopped', W.blocked([[100, 0, 100, 100], [100, 100, 200, 100]], 50, 150, 150, 50));

// reveal with sight: a 2000 × 1000 map (16 px cells, 125 × 63), fogged all over, reveal on at 9 m
const cellsOf = F.cells(M), N = cellsOf.w * cellsOf.h, allFog = F.encode(new Array(N).fill(1));
const rv = { [M.id]: { m: 9, dv: true } };
const clearAt = (fog, px, py) => { const b = fog[M.id] ? F.decode(fog[M.id], N) : new Array(N).fill(0); return b[Math.floor(py / cellsOf.c) * cellsOf.w + Math.floor(px / cellsOf.c)] === 0; };
// a wall at x = 500 from top to bottom, with a door in it from y 400 to 600; the hero stands at square (3, 4): its middle 350, 450
const wallSegs = st => [{ i: 'w001', a: [500, 0, 500, 400], k: 'w' }, { i: 'd001', a: [500, 400, 500, 600], k: 'd', s: st }, { i: 'w002', a: [500, 600, 500, 1000], k: 'w' }];
const hero = [{ id: 'charaaaaaaaaaaa', x0: 3, y0: 4, x1: 3, y1: 4, sz: 1, dv: 0 }];
const run = (st, ls, tls, set) => { const maps = withWalls(wallSegs(st), ls); return F.reveal({ [M.id]: allFog }, maps, grid, set || rv, hero, W.sightOf(maps, grid, [{ k: 'c', id: 'charaaaaaaaaaaa', x: 3, y: 4, sz: 1 }], tls || {})).fog; };
let fg = run('c');
ok('a closed door: the hero\'s side clears, the far room (6 m away, inside 9 m) stays fogged', clearAt(fg, 350, 450) && clearAt(fg, 450, 450) && !clearAt(fg, 750, 450), [clearAt(fg, 350, 450), clearAt(fg, 750, 450)]);
fg = run('o');
ok('the door open: the far room clears through it', clearAt(fg, 750, 450) && !clearAt(fg, 750, 100), [clearAt(fg, 750, 450), clearAt(fg, 750, 100)]);
fg = run('n');
ok('without walls it clears the radius as before', (() => { const r = F.reveal({ [M.id]: allFog }, withWalls([]), grid, rv, hero, W.sightOf(withWalls([]), grid, [], {})).fog, o = F.reveal({ [M.id]: allFog }, withWalls([]), grid, rv, hero).fog; return r[M.id] === o[M.id]; })());
// a lit room behind the door, 25 m away: its light shows once the door opens
const far = [{ i: 'l001', x: 1700, y: 500, b: 3, d: 4.5 }];
fg = run('c', far);
ok('a light behind a closed door shows nothing', !clearAt(fg, 1700, 500));
fg = run('o', far);
ok('the door open: the lit spot 25 m away clears (the hero sees it through the door)', clearAt(fg, 1700, 500) && !clearAt(fg, 1300, 100), [clearAt(fg, 1700, 500)]);
fg = run('c', [], {}, { [M.id]: { m: 1.5, dv: true } });
ok('(a 1.5 m setting alone: 5 m away stays fogged)', !clearAt(fg, 350, 950));
fg = run('c', [], { charaaaaaaaaaaa: { b: 15, d: 15 } }, { [M.id]: { m: 1.5, dv: true } });
ok('a hero\'s own torch reaches further than the setting, but not through the wall', clearAt(fg, 350, 950) && !clearAt(fg, 750, 450), [clearAt(fg, 350, 950), clearAt(fg, 750, 450)]);
ok('a hidden map is never revealed', F.reveal({ [M.id]: allFog }, withWalls(wallSegs('o'), [], true), grid, rv, hero, { walls: [], lights: [{ x: 1, y: 1, r: 100 }] }).changed === false);

// the worst case stays bounded (independent review, 28 Nov: 40 lights at 60 m took 3 s per call): a 3000 px map fogged
// all over, 400 walls, 40 lights of 60 m, six heroes walking 20 squares with a 60 m radius
{
  const BM = { id: 'bbbbbbbbbbbbbbb', w: 3000, h: 3000, x: 0, y: 0, scale: 1 }, bg = F.cells(BM), BN = bg.w * bg.h;
  const ws = Array.from({ length: 400 }, (_, i) => ({ i: 'w' + String(i).padStart(3, '0'), a: [(i * 137) % 3000, (i * 251) % 3000, Math.min(3000, (i * 137) % 3000 + 120), Math.min(3000, (i * 251) % 3000 + 90)], k: 'w' }));
  const ls = Array.from({ length: 40 }, (_, i) => ({ i: 'l' + String(i).padStart(3, '0'), x: (i * 311) % 3000, y: (i * 577) % 3000, b: 30, d: 60 }));
  const maps = [Object.assign({}, BM, { walls: ws, lights: ls })], toks = [0, 1, 2, 3, 4, 5].map(i => ({ k: 'c', id: 'c' + i, x: 3 + i * 4, y: 5 + i * 3, sz: 1 }));
  const t0 = Date.now();
  const r = F.reveal({ [BM.id]: F.encode(new Array(BN).fill(1)) }, maps, grid, { [BM.id]: { m: 60, dv: true } }, toks.map(t => ({ id: t.id, x0: t.x, y0: t.y, x1: t.x + 20, y1: t.y + 2, sz: 1, dv: 0 })), W.sightOf(maps, grid, toks, {}));
  const ms = Date.now() - t0;
  ok('the worst case (400 walls, 40 lights of 60 m, six heroes) stays under a fixed budget: ' + ms + ' ms in node', r && ms < 400, ms);
}

// the fast sight (29 Nov: walls sorted into angle bins, shadows, lights cell by cell) gives exactly what the plain check
// gives: every viewpoint against every wall with W.blocked. 40 random boards; walls at odd pixels so no hero stands on one.
{
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const brute = (fog, m, set, moves, sg) => {
    const g = F.cells(m), N = g.w * g.h, b = F.decode(fog, N), k = g.c, sq = 100;
    const cellsIn = (px, py, r, f) => { for (let i = 0; i < N; i++) { if (b[i] !== 1) continue; const qx = (i % g.w + 0.5) * k, qy = (Math.floor(i / g.w) + 0.5) * k; if ((qx - px) ** 2 + (qy - py) ** 2 <= r * r) f(i, qx, qy); } };
    for (const mv of moves) {
      const own = sg.carry[mv.id] || 0, r = Math.max((Math.max(set.m, mv.dv) / 1.5 + mv.sz / 2) * sq, own ? own + mv.sz / 2 * sq : 0);
      const ax = (mv.x0 + mv.sz / 2) * sq, ay = (mv.y0 + mv.sz / 2) * sq, bx = (mv.x1 + mv.sz / 2) * sq, by = (mv.y1 + mv.sz / 2) * sq;
      const steps = Math.min(23, Math.ceil(Math.hypot(bx - ax, by - ay) / sq));
      for (let j = 0; j <= steps; j++) { const px = steps ? ax + (bx - ax) * j / steps : bx, py = steps ? ay + (by - ay) * j / steps : by; cellsIn(px, py, r, (i, qx, qy) => { if (!W.blocked(sg.walls, px, py, qx, qy)) b[i] = 0; }); }
      for (const L of sg.lights) cellsIn(L.x, L.y, L.r, (i, qx, qy) => { if (!W.blocked(sg.walls, L.x, L.y, qx, qy) && !W.blocked(sg.walls, bx, by, qx, qy)) b[i] = 0; });
    }
    return b;
  };
  let same = 0;
  for (let t = 0; t < 40; t++) {
    const w = 1500 + Math.floor(rnd() * 1500), h = 1000 + Math.floor(rnd() * 1000), odd = v => Math.floor(v) * 2 + 1;
    const ws = Array.from({ length: 5 + Math.floor(rnd() * 80) }, (_, i) => { const x = odd(rnd() * w / 2), y = odd(rnd() * h / 2), L = 100 + rnd() * 500, r = rnd(); return { i: 'w' + i.toString(36).padStart(3, '0'), a: r < 0.35 ? [x, y, x, y + L] : r < 0.7 ? [x, y, x + L, y] : [x, y, x + odd(rnd() * 150), y + odd(rnd() * 150)], k: rnd() < 0.15 ? 'd' : 'w', s: rnd() < 0.5 ? 'o' : 'c' }; });
    const ls = Array.from({ length: Math.floor(rnd() * 6) }, (_, i) => ({ i: 'l' + String(i).padStart(3, '0'), x: rnd() * w, y: rnd() * h, b: 3, d: 3 + rnd() * 20 }));
    const m = { id: 'mmmmmmmmmmmmmmm', w, h, x: 0, y: 0, scale: 1, walls: ws, lights: ls }, g = F.cells(m), N = g.w * g.h;
    const fog = F.encode(Array.from({ length: N }, () => rnd() < 0.9 ? 1 : 0));
    const toks = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => ({ k: 'c', id: 'c' + i, x: Math.floor(rnd() * w / 100), y: Math.floor(rnd() * h / 100), sz: rnd() < 0.2 ? 2 : 1 }));
    const tl = rnd() < 0.5 ? { c0: { b: 6, d: 12 } } : {}, set = { m: 1.5 + Math.floor(rnd() * 10) * 1.5, dv: true };
    const moves = toks.map(tk => ({ id: tk.id, x0: tk.x - Math.floor(rnd() * 8), y0: tk.y, x1: tk.x, y1: tk.y, sz: tk.sz, dv: rnd() < 0.5 ? 18 : 0 }));
    const sg = W.sightOf([m], grid, toks, tl), got = F.reveal({ [m.id]: fog }, [m], grid, { [m.id]: set }, moves, sg).fog[m.id];
    const want = brute(fog, m, set, moves, sg), have = got ? F.decode(got, N) : new Array(N).fill(0);
    if (want.every((v, i) => v === have[i])) same++;
  }
  ok('the fast sight clears exactly what checking every wall clears (40 random boards): ' + same + ' of 40', same === 40, same);
}
// a hero standing exactly on a wall sees the side it came from, not both (29 Nov review: a line starting on a wall's
// line was never stopped)
{
  const maps = withWalls([{ i: 'w001', a: [350, 0, 350, 1000], k: 'w' }]);
  const at = (x0) => F.reveal({ [M.id]: allFog }, maps, grid, rv, [{ id: 'charaaaaaaaaaaa', x0, y0: 4, x1: 3, y1: 4, sz: 1, dv: 0 }], W.sightOf(maps, grid, [], {})).fog;
  const fromLeft = at(0), fromRight = at(6);
  ok('a hero stopping on a wall sees only the side it came from', clearAt(fromLeft, 250, 450) && !clearAt(fromLeft, 450, 450) && clearAt(fromRight, 450, 450) && !clearAt(fromRight, 250, 450), [clearAt(fromLeft, 450, 450), clearAt(fromRight, 250, 450)]);
}
// a Large hero stopping in a room's corner (its middle on both walls) sees the room, not out of it (29 Nov review)
{
  const CM = { id: 'ccccccccccccccc', w: 1000, h: 1000, x: 0, y: 0, scale: 1, walls: [{ i: 'w001', a: [500, 0, 500, 500], k: 'w' }, { i: 'w002', a: [0, 500, 500, 500], k: 'w' }], lights: [] };
  const cg = F.cells(CM), CN = cg.w * cg.h;
  const out = F.reveal({ [CM.id]: F.encode(new Array(CN).fill(1)) }, [CM], grid, { [CM.id]: { m: 3, dv: false } }, [{ id: 'c0', x0: 2, y0: 2, x1: 4, y1: 4, sz: 2, dv: 0 }], W.sightOf([CM], grid, [], {})).fog[CM.id];
  const b = F.decode(out, CN), fogAt = (x, y) => b[Math.floor(y / cg.c) * cg.w + Math.floor(x / cg.c)] === 1;
  ok('a Large hero in a room corner sees the room, not past its walls', !fogAt(450, 450) && fogAt(450, 560) && fogAt(560, 450) && fogAt(560, 560), [fogAt(450, 560), fogAt(560, 450), fogAt(560, 560)]);
}
// The doors players may see (#770): boards.doors, from doorsSeen with the fog's point check (board_fog.js underAt)
{
  const g = F.cells(M), N = g.w * g.h, bits = new Array(N).fill(0);
  for (let i = 0; i < N; i++) if ((i % g.w) * g.c >= 1000) bits[i] = 1;   // the right half of the map under fog
  const segs = [{ i: 'd001', a: [400, 100, 500, 100], k: 'd', s: 'l' }, { i: 'd002', a: [1400, 100, 1500, 100], k: 'd' }, { i: 'w001', a: [0, 0, 900, 0], k: 'w' }, { i: 'n001', a: [10, 10, 90, 10], k: 'n' }];
  const maps = [Object.assign({}, M, { walls: segs })], fog = { [M.id]: F.encode(bits) };
  const seen = (ms, fg) => { const idx = F.index(fg, ms); return W.doorsSeen(ms, (x, y) => F.underAt(idx, x, y)); };
  ok('players see the door outside fog, locked state kept, no plain wall, no window', JSON.stringify(seen(maps, fog)) === JSON.stringify({ [M.id]: [{ i: 'd001', a: [400, 100, 500, 100], s: 'l' }] }), seen(maps, fog));
  ok('…and the fogged door once the fog lifts', (seen(maps, {})[M.id] || []).length === 2, seen(maps, {}));
  ok('a hidden map\'s doors: none', JSON.stringify(seen([Object.assign({}, maps[0], { hidden: true })], {})) === '{}');
  const top = { id: 'bbbbbbbbbbbbbbb', w: 2000, h: 1000, x: 0, y: 0, scale: 1, walls: [] }, tg = F.cells(top);
  ok('a door under another map\'s fog stays hidden (#398\'s rule)', !seen([Object.assign({}, maps[0]), top], { [top.id]: F.encode(new Array(tg.w * tg.h).fill(1)) })[M.id]);
  const moved = [Object.assign({}, maps[0], { x: 1000 })];
  ok('a moved map\'s doors follow it onto the fog of the map below', !(seen(moved.concat([top]), { [top.id]: F.encode(bits) })[M.id] || []).some(d => d.i === 'd001'));
  const many = Array.from({ length: 12 }, (_, k) => ({ id: 'm' + String(k).padStart(14, '0'), w: 4000, h: 4000, x: 0, y: 0, scale: 1,
    walls: Array.from({ length: 400 }, (_, j) => ({ i: 'd' + String(j).padStart(3, '0'), a: [j * 10, 5, j * 10 + 5, 5], k: 'd' })) }));
  const all = seen(many, {}), n = Object.values(all).reduce((t, l) => t + l.length, 0);
  ok('12 maps × 400 doors: at most 600, an equal share each, under 40,000 bytes', n <= W.MAX_DOORS && Object.values(all).every(l => l.length === 50) && JSON.stringify(all).length < 40000, [n, JSON.stringify(all).length]);
  const few = many.map((m, k) => Object.assign({}, m, { walls: k ? m.walls.slice(0, 5) : m.walls.slice(0, 60) })), fi = {}, fs = W.doorsSeen(few, null, fi);
  ok('…a share a map doesn\'t use goes to the others: 11 maps × 5 doors and one with 60, all 115 seen', Object.values(fs).reduce((t, l) => t + l.length, 0) === 115 && fi.cut === 0, fi);
  const ai = {}; W.doorsSeen(many, null, ai); ok('…and what the cap leaves out is counted (logged)', ai.cut === 4800 - 600, ai);
  ok('seenDoor: only a door in the stored list', W.seenDoor(seen(maps, fog), M.id, 'd001') && !W.seenDoor(seen(maps, fog), M.id, 'd002') && !W.seenDoor(null, M.id, 'd001'));
}
// the speed cases (server/board_reveal_speed_test.go times them on goja): each still reveals something in node
for (const c of require('./board-reveal-cases.js')(F, W)) ok('speed case reveals: ' + c.name, c.run().changed);

console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
