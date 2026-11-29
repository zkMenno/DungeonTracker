// Invented boards for timing and checking "Reveal around heroes" with walls, doors and light (#481). Why: the reveal
// runs inside every door tap, torch change and hero move on a walled map, inside the write, so its cost is what the
// whole table waits on. These scenes are the cases the merge chat's reviewer measured on 29 Nov (#481): a typical table,
// a bright one (60 m lights and sight), the limits (5 maps, 2,000 walls, 208 lights, 8 heroes), and the
// reviewer's crafted board (2,000 long walls just out of sight, so each line has hundreds of walls to pass by). Used by
// server/board_reveal_speed_test.go (on goja, the server's own engine) and tools/test/board-reveal-speed.js (node:
// the new reveal gives the same fog as the plain one-line-at-a-time check).
// Pure: no PocketBase globals. scene(name) → {maps, grid, tokens, tlights, rv, fog, calls: {label: moves}}.

const MAP_IDS = ["a", "b", "c", "d", "e"].map(c => "map" + c.repeat(12));   // 15 letters, as PocketBase ids

// a small seeded random, so every run times the same board
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const id = (p, n) => p + n.toString(36).padStart(4, "0");

// Rooms of `room` px over a w × h picture: every inner wall between two rooms has a door in its middle (some open),
// the outline is plain wall; pillars (short walls inside rooms) fill up to `walls`. Lights in room middles.
function roomsMap(n, w, h, room, walls, lights, lightM, rand) {
  const segs = [], out = [];
  const door = () => { const r = rand(); return r < 0.3 ? "o" : r < 0.9 ? "c" : "l"; };
  const add = (a, k, s) => { const e = { i: id("w", segs.length), a: a.map(Math.round), k }; if (k === "d") e.s = s; segs.push(e); };
  // the outline
  for (let x = 0; x < w; x += room) { add([x, 0, Math.min(w, x + room), 0], "w"); add([x, h, Math.min(w, x + room), h], "w"); }
  for (let y = 0; y < h; y += room) { add([0, y, 0, Math.min(h, y + room)], "w"); add([w, y, w, Math.min(h, y + room)], "w"); }
  // inner walls with a door each
  const d = Math.round(room * 0.2);
  for (let x = room; x < w; x += room) for (let y = 0; y < h; y += room) {
    const y1 = Math.min(h, y + room), mid = (y + y1) / 2;
    add([x, y, x, mid - d / 2], "w"); add([x, mid - d / 2, x, mid + d / 2], "d", door()); add([x, mid + d / 2, x, y1], "w");
  }
  for (let y = room; y < h; y += room) for (let x = 0; x < w; x += room) {
    const x1 = Math.min(w, x + room), mid = (x + x1) / 2;
    add([x, y, mid - d / 2, y], "w"); add([mid - d / 2, y, mid + d / 2, y], "d", door()); add([mid + d / 2, y, x1, y], "w");
  }
  segs.length = Math.min(segs.length, walls);
  while (segs.length < walls) {   // pillars and furniture
    const x = rand() * (w - 60) + 30, y = rand() * (h - 60) + 30, a = rand() * Math.PI, L = 20 + rand() * 60;
    const x2 = Math.min(w, Math.max(0, x + Math.cos(a) * L)), y2 = Math.min(h, Math.max(0, y + Math.sin(a) * L));
    if (Math.round(x2) !== Math.round(x) || Math.round(y2) !== Math.round(y)) add([x, y, x2, y2], rand() < 0.15 ? "n" : "w");
  }
  for (const s of segs) out.push(s);
  const ls = [];
  for (let j = 0; j < lights; j++) {
    const cx = Math.floor(rand() * Math.ceil(w / room)), cy = Math.floor(rand() * Math.ceil(h / room));
    ls.push({ i: id("l", j), x: Math.min(w, cx * room + room / 2), y: Math.min(h, cy * room + room / 2), b: lightM / 2, d: lightM });
  }
  return { id: MAP_IDS[n], w, h, x: 0, y: 0, scale: 1, hidden: false, walls: out, lights: ls };
}

function fogAll(FG, maps) {
  const fog = {};
  for (const m of maps) { const g = FG.cells(m); fog[m.id] = FG.encode(new Array(g.w * g.h).fill(1)); }
  return fog;
}

// heroes standing in room middles (squares of 100 px), with darkvision dv metres
function heroes(n, maps, room, dv, rand) {
  const out = [];
  for (let j = 0; j < n; j++) {
    const m = maps[j % maps.length], cx = Math.floor(rand() * Math.floor(m.w / room)), cy = Math.floor(rand() * Math.floor(m.h / room));
    out.push({ id: "hero" + j, k: "c", x: Math.floor((m.x + cx * room + room / 2) / 100), y: Math.floor((m.y + cy * room + room / 2) / 100), sz: 1, dv });
  }
  return out;
}
const standing = hs => hs.map(t => ({ id: t.id, x0: t.x, y0: t.y, x1: t.x, y1: t.y, sz: 1, dv: t.dv }));
const walk = (t, dx, dy) => [{ id: t.id, x0: t.x, y0: t.y, x1: t.x + dx, y1: t.y + dy, sz: 1, dv: t.dv }];

function scene(name, FG) {
  const rand = rng(481), grid = { sq: 100, ox: 0, oy: 0, show: true };
  let maps, hs, tl = {}, rvM, calls;
  if (name === "typical") {
    // 1 map, 150 walls, 10 map lights and 5 torches of 12 m, 5 heroes with 18 m darkvision, reveal 9 m
    maps = [roomsMap(0, 3000, 2000, 500, 150, 10, 12, rand)];
    hs = heroes(5, maps, 500, 18, rand); rvM = 9;
    for (const t of hs) tl[t.id] = { b: 6, d: 12 };
    calls = { "door tap (all 5 heroes)": standing(hs), "a hero walks 6 squares": walk(hs[0], 6, 0) };
  } else if (name === "bright") {
    // 1 map, 150 walls, 15 lights of 60 m, 5 heroes seeing 60 m
    maps = [roomsMap(0, 3000, 2000, 500, 150, 15, 60, rand)];
    hs = heroes(5, maps, 500, 60, rand); rvM = 60;
    calls = { "door tap (all 5 heroes)": standing(hs), "a hero walks 6 squares": walk(hs[0], 6, 0) };
  } else if (name === "limits") {
    // 5 maps side by side, 400 walls and 40 lights of 60 m each, 8 heroes seeing 60 m with 60 m torches
    maps = [0, 1, 2, 3, 4].map(n => Object.assign(roomsMap(n, 4096, 4096, 512, 400, 40, 60, rand), { x: n * 4096 }));
    hs = heroes(8, maps, 512, 60, rand); rvM = 60;
    for (const t of hs) tl[t.id] = { b: 30, d: 60 };
    calls = { "door tap (all 8 heroes)": standing(hs), "a hero walks 60 squares": walk(hs[0], 60, 0) };
  } else if (name === "crafted") {
    // the review's attack (29 Nov): 5 maps at scale 2 stacked, 400 long walls each just past 60 m around the middle, so
    // every cell's slice holds hundreds of walls further off than the cell; 8 heroes seeing 60 m in the open middle
    maps = MAP_IDS.map((mid, n) => {
      const walls = [];
      for (let k = 0; k < 400; k++) {
        const e = k % 4, o = Math.floor(k / 4) * 0.5 + n * 0.1;
        const a = e === 0 ? [0, o, 4096, o] : e === 1 ? [0, 4096 - o, 4096, 4096 - o] : e === 2 ? [o, 0, o, 4096] : [4096 - o, 0, 4096 - o, 4096];
        walls.push({ i: id("w", k), a, k: "w" });
      }
      return { id: mid, w: 4096, h: 4096, x: 0, y: 0, scale: 2, hidden: false, walls, lights: [] };
    });
    hs = []; for (let j = 0; j < 8; j++) hs.push({ id: "hero" + j, k: "c", x: 39 + j % 3, y: 39 + Math.floor(j / 3), sz: 1, dv: 60 });
    rvM = 60;
    calls = { "door tap (all 8 heroes)": standing(hs), "a hero walks 20 squares": walk(hs[0], 20, 0) };
  } else if (name === "chain") {
    // the review's second attack (29 Nov): 2,000 one-pixel walls on one line east of the heroes, one slice wide, so a
    // slice's "spanned without a gap" list would grow one wall a pass (2,000 passes of 2,000)
    const segs = []; for (let m = 0; m < 2000; m++) segs.push([3926 - m, 175, 3925 - m, 175]);
    maps = MAP_IDS.map((mid, n) => ({ id: mid, w: 4096, h: 4096, x: 0, y: 0, scale: 1, hidden: false, lights: [],
      walls: segs.slice(n * 400, (n + 1) * 400).map((a, k) => ({ i: id("w", k), a, k: "w" })) }));
    hs = []; for (let j = 0; j < 8; j++) hs.push({ id: "hero" + j, k: "c", x: 0, y: 0, sz: 1, dv: 60 });
    rvM = 60;
    calls = { "door tap (all 8 heroes)": standing(hs), "a hero walks 5 squares": [{ id: "hero0", x0: 0, y0: 5, x1: 0, y1: 0, sz: 1, dv: 60 }] };
  } else throw new Error("no scene " + name);
  const rv = {}; for (const m of maps) rv[m.id] = { m: rvM, dv: true };
  const tokens = hs.map(t => ({ id: t.id, k: "c", x: t.x, y: t.y, sz: 1 }));
  return { maps, grid, tokens, tlights: tl, rv, fog: fogAll(FG, maps), calls };
}

module.exports = { scene, roomsMap, rng, fogAll };
