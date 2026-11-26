// Unit test of "Reveal around heroes" (#358; server/pb_hooks/board_fog.js checkReveal, applyReveal, keepReveal, reveal),
// plain node, no server. Why: a hero's move lifts the fog players see, so the radius must be exactly what the DM set
// (or that hero's darkvision), the path must clear (not only its ends), a hidden map or one without the switch must
// never clear, and the fog must stay a size every board can load. The server side: tools/test/web/boardrevealtest.py.
// Run: node tools/test/board-reveal.js (or bash tools/verify.sh board-reveal).
const F = require('../../server/pb_hooks/board_fog.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };

// the settings
ok('a radius and darkvision', JSON.stringify(F.checkReveal({ m: 12, dv: false })) === '{"m":12,"dv":false}');
ok('the defaults: 9 m, darkvision counts', JSON.stringify(F.checkReveal({})) === '{"m":9,"dv":true}');
ok('rounded to half metres', F.checkReveal({ m: 7.3 }).m === 7.5);
ok('null switches it off', F.checkReveal(null) === null);
for (const v of [{ m: 0 }, { m: 1 }, { m: 61 }, { m: 'x' }, { m: 9, dv: 'yes' }, 'on', [9], 9]) ok('refused: ' + JSON.stringify(v), throws(() => F.checkReveal(v)));
const A = { id: 'aaaaaaaaaaaaaaa', w: 2000, h: 1000, x: 0, y: 0, scale: 1, order: 0 }, Bm = { id: 'bbbbbbbbbbbbbbb', w: 1000, h: 1000, x: 2000, y: 0, scale: 1, order: 1 };
let r = F.applyReveal({}, { [A.id]: { m: 9 } }, [A, Bm]);
ok('switched on: the map is in "on" (it lifts around every hero at once)', r.on.join() === A.id && r.reveal[A.id].m === 9, r);
r = F.applyReveal(r.reveal, { [A.id]: { m: 18 } }, [A, Bm]);
ok('a new radius on a map already on: not in "on"', r.on.length === 0 && r.reveal[A.id].m === 18, r);
ok('off takes the entry away', Object.keys(F.applyReveal(r.reveal, { [A.id]: null }, [A, Bm]).reveal).length === 0);
ok('another board\'s map, a bad id, no maps or six are refused', throws(() => F.applyReveal({}, { ccccccccccccccc: {} }, [A])) && throws(() => F.applyReveal({}, { 'x<y': {} }, [A]))
  && throws(() => F.applyReveal({}, {}, [A])) && throws(() => F.applyReveal({}, Object.fromEntries('abcdef'.split('').map(c => [c.repeat(15), {}])), [A])));
ok('a removed map\'s setting goes', Object.keys(F.keepReveal({ [A.id]: { m: 9, dv: true }, [Bm.id]: { m: 9, dv: true } }, [Bm])).join() === Bm.id);

// the lift: the 2000 × 1000 map has 16 px cells, a square is 100 px (1.5 m)
const g = F.cells(A), all = { [A.id]: F.checkFog('*', A) }, grid = { sq: 100, ox: 0, oy: 0 };
const at = (fog, sx, sy) => { const b = F.decode(fog[A.id] || String(g.w * g.h), g.w * g.h); return b[Math.floor((sy + 0.5) * 100 / g.c) * g.w + Math.floor((sx + 0.5) * 100 / g.c)] === 1; };
const ON = { [A.id]: { m: 9, dv: true } };
const step = (x0, y0, x1, y1, dv, fog = all, rv = ON, maps = [A]) => F.reveal(fog, maps, grid, rv, [{ x0, y0, x1, y1, sz: 1, dv }]);
r = step(2, 2, 2, 2, 0);
ok('a hero at 2,2 with no darkvision: the fog lifts there', r.changed && !at(r.fog, 2, 2));
ok('…6 squares away (9 m from the token\'s edge) clear, 7 still fogged', !at(r.fog, 8, 2) && at(r.fog, 9, 2) && !at(r.fog, 2, 8) && at(r.fog, 2, 9));
r = step(2, 2, 2, 2, 18);
ok('with darkvision 18 m: 12 squares clear, 13 fogged', !at(r.fog, 14, 2) && at(r.fog, 15, 2));
r = F.reveal(all, [A], grid, { [A.id]: { m: 9, dv: false } }, [{ x0: 2, y0: 2, x1: 2, y1: 2, sz: 1, dv: 18 }]);
ok('darkvision off for this map: the radius only', !at(r.fog, 8, 2) && at(r.fog, 9, 2));
r = F.reveal(all, [A], grid, ON, [{ x0: 2, y0: 2, x1: 2, y1: 2, sz: 2, dv: 0 }]);
ok('a Large hero sees from its edge: one more square on its far side', !at(r.fog, 9, 2) && at(r.fog, 10, 2));
r = step(0, 0, 19, 0, 0, all, { [A.id]: { m: 1.5, dv: false } });
ok('a walk along the top row clears the path between (10,0 and 15,0), not only its ends', !at(r.fog, 10, 0) && !at(r.fog, 15, 0) && at(r.fog, 10, 3));
const twice = step(15, 5, 15, 5, 0, step(2, 2, 2, 2, 0).fog);
ok('explored stays: a second hero\'s lift keeps the first one\'s clear', !at(twice.fog, 2, 2) && !at(twice.fog, 15, 5));
ok('no switch on this map: nothing lifts', !step(2, 2, 2, 2, 18, all, {}).changed && !step(2, 2, 2, 2, 18, all, { [Bm.id]: { m: 9, dv: true } }, [A, Bm]).changed);
ok('a hidden map never lifts (players don\'t see it)', !F.reveal(all, [Object.assign({}, A, { hidden: true })], grid, ON, [{ x0: 2, y0: 2, x1: 2, y1: 2, sz: 1 }]).changed);
ok('a map with no fog: nothing to lift', !step(2, 2, 2, 2, 18, {}).changed);
ok('a hero off the map: nothing lifts', !step(60, 60, 60, 60, 0).changed);
const moved = Object.assign({}, A, { x: 500, y: 0, scale: 2 }), mf = { [A.id]: F.checkFog('*', moved) };
r = F.reveal(mf, [moved], grid, ON, [{ x0: 7, y0: 2, x1: 7, y1: 2, sz: 1, dv: 0 }]);
const mg = F.cells(moved), mbits = F.decode(r.fog[A.id], mg.w * mg.h), cellAt = (bx, by) => mbits[Math.floor((by - 0) / 2 / mg.c) * mg.w + Math.floor((bx - 500) / 2 / mg.c)];
ok('a map moved and scaled ×2: the lift follows it (clear at the hero, fogged 7 squares off)', cellAt(750, 250) === 0 && cellAt(1450, 250) === 1);
r = F.reveal(all, [A], grid, ON, [{ x0: -50, y0: -50, x1: 100, y1: 100, sz: 1, dv: 300 }]);
ok('a lift that clears the whole map leaves no entry', r.changed && !r.fog[A.id]);
ok('nonsense numbers lift nothing and throw nothing', !step(NaN, 2, 'x', 2, 0).changed);

// stays loadable: four heroes wandering with a small radius, 600 steps
let fog = { [A.id]: F.checkFog('*', A) }, longest = 0, seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hs = [[1, 1], [18, 1], [1, 8], [18, 8]];
for (let i = 0; i < 600; i++) { const h = hs[i % 4], x0 = h[0], y0 = h[1]; h[0] = Math.max(0, Math.min(19, h[0] + Math.round((rnd() - 0.5) * 12))); h[1] = Math.max(0, Math.min(9, h[1] + Math.round((rnd() - 0.5) * 12)));
  fog = F.reveal(fog, [A], grid, { [A.id]: { m: 1.5, dv: false } }, [{ x0, y0, x1: h[0], y1: h[1], sz: 1, dv: 0 }]).fog; longest = Math.max(longest, (fog[A.id] || '').length); }
ok('600 wandering steps: the fog never grows past what a board loads (' + longest + ' of ' + F.MAX_RLE + ' characters)', longest <= F.MAX_RLE);
// a fog just under the cap (fine stripes down the left edge, fogged elsewhere), then a lift in the fogged part adds runs
let k = 0, fine = null;
const striped = (n, j) => F.encode(new Array(g.w * g.h).fill(0).map((_, i) => (i % g.w < (Math.floor(i / g.w) < j ? n + 2 : n) ? i % 2 : 1)));
for (let n = 4; n < g.w && !fine; n += 2) if (striped(n + 2, 0).length > F.MAX_RLE) for (let j = g.h; j >= 0 && !fine; j--) if (striped(n, j).length <= F.MAX_RLE) { fine = striped(n, j); k = n; }
r = F.reveal({ [A.id]: fine }, [A], grid, { [A.id]: { m: 3, dv: false } }, [{ x0: 12, y0: 5, x1: 12, y1: 5, sz: 1 }]);
ok('a lift whose fog would be too long to store keeps the map\'s fog as it was (' + fine.length + ' characters, stripes ' + k + ' cells wide)', !r.changed && r.fog[A.id] === fine);

console.log(fails ? '\n' + fails + ' REVEAL CHECKS FAILED' : '\nall reveal checks passed');
process.exit(fails ? 1 : 0);
