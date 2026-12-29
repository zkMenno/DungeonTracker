// How heavy the map-mode board page is on a device (#265; web/board.js, board-fx.js, board-anim.js, board*.css).
// Why: the board stays open for a whole fight on a phone or a tablet propped on the table, so a page that keeps the
// CPU or the graphics busy while nobody touches it drains batteries and heats phones, and one that drops frames while
// panning feels broken. This measures the worst normal board (spec: the project doc claude/map-mode-spec.md, Phase 2;
// numbers go to the project doc claude/scaling.md, "Map mode"):
//   a 4000 × 2000 px map, 12 tokens (4 characters, 5 enemies, 3 summons), 3 looping spell areas (Fog Cloud's puffs,
//   a fire area's flames, Spirit Guardians' motes), seen by the DM on a laptop or tablet (1280 × 800) and by a player
//   on a phone (390 × 844, touch, the 2048 px map copy), each at CPU ×4 and ×6 (Chrome's throttling; the GPU isn't
//   slowed, and headless Chrome draws in software).
// Per case: bytes loaded at first open (and how many files), time to the board's "ready", JS heap; a 4 s pan + zoom
// (mouse drag and wheel on the laptop, two-finger touch on the phone): frames per second and the slowest 5 % of
// frames; 5 s idle, then 5 s hidden (another tab in front): the browser's CPU (all its processes, from /proc),
// frames drawn, style recalcs and layouts, and the timers and animation frames the page asked for.
// Usage: node tools/test/web/board-perf.js [server URL] (default http://127.0.0.1:8090, a local server made by
// tools/devserver.sh or tools/verify.sh). Makes invented accounts there. Prints a table; JSON to $OUT/board-perf.json.
// GOBLINS=32 makes it 40 tokens (4 goblins, 12 tokens without it). WALLS=1 with FOG=1 REVEAL=1: 60 walls and 4 open doors, so heroes
// see by sight (#1200).
// CASES=laptop4,phone6 picks cases. FOG=1 puts the whole map under fog of war first (#338); with REVEAL=1 too, the
// fog lifts around heroes as they move (#358: SEL=1's drop then lifts fog on every board). DRAW=1 puts 40 drawn lines
// across the map before each case (#343: the most a table keeps; they live a minute, so they're drawn again per case). Not part of the test suite: it measures, it doesn't pass or fail.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify', ROOT = path.join(__dirname, '..', '..', '..');
const SU = { identity: 'admin@example.test', password: 'TestPass-12345' }, PW = 'Passw0rd-perf';
const api = async (method, p, body, tok, raw) => {
  const r = await fetch(B + p, { method, headers: raw ? { Authorization: tok, 'content-type': raw.type } : { 'content-type': 'application/json', ...(tok ? { Authorization: tok } : {}) }, body: raw ? raw.body : body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
  if (r.status >= 300) throw new Error(method + ' ' + p + ' → ' + r.status + ' ' + t.slice(0, 200));
  return j;
};
// a stored sheet the board can read (the sheet's own compact() of an invented character, as boardhptest.py)
const sheet = () => { const m = new Function('PACK', 'CLASS_MODULES', 'DATA_V', fs.readFileSync(ROOT + '/src/engine/01-model.js', 'utf8') + '\nreturn {compact};')({}, undefined, 0);
  const j = JSON.parse(fs.readFileSync(ROOT + '/tools/test/fixtures/ddb/900000001.json', 'utf8')); const c = m.compact(j.data || j); c.syncedAt = '2026-11-24T10:00:00.000Z'; return c; };
const mapJpeg = () => { const f = '/tmp/stress-map-4000.jpg';   // the same map as tools/test/stress-mix.py's board mix
  if (!fs.existsSync(f)) execFileSync('python3', ['-c', `import importlib.util,sys;s=importlib.util.spec_from_file_location('m','${ROOT}/tools/test/stress-mix.py');m=importlib.util.module_from_spec(s);sys.argv=['x'];s.loader.exec_module(m);m.map_jpeg()`]);
  return fs.readFileSync(f); };

async function setup() {
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', SU)).token, tag = Date.now().toString(36);
  const acct = async n => { const email = 'perf' + tag + n + '@example.test'; await api('POST', '/api/collections/users/records', { email, password: PW, passwordConfirm: PW }, su);
    return api('POST', '/api/collections/users/auth-with-password', { identity: email, password: PW }); };
  const dm = await acct('dm'), S = sheet(), players = [];
  for (let j = 0; j < 4; j++) {
    const a = await acct('p' + j), ddb = [900000001, 900000002, 900000003, 900000001][j];   // saved D&D Beyond answers (tools/devserver.sh fixtures)
    const c = await api('POST', '/api/collections/characters/records', { ddb_id: ddb, owner: a.record.id, data: Object.assign({}, S, { id: ddb, name: ['Kestra', 'Pip', 'Brann', 'Ilse'][j] }), visibility: 'private' }, a.token);
    await api('POST', '/api/collections/play/records', { character: c.id, state: { hp: 30, temp: 0, stamp: S.syncedAt } }, a.token);
    players.push({ a, c });
  }
  const t = await api('POST', '/api/tables', { name: 'Perf', dm: true }, dm.token), T = t.table.id;
  const goblin = { id: 'gob1', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [] }, ogre = { id: 'ogr1', name: 'Ogre', ac: 11, hp: 59, ib: -1, atk: [] };
  const NG = +process.env.GOBLINS || 4, copies = Array.from({ length: NG }, (_, i) => i + 1).map(i => ({ id: 'g' + i + 'aa', t: 'gob1', name: 'Goblin ' + i, max: 7, hp: i === 1 ? 2 : 7 })).concat([{ id: 'o1aaa', t: 'ogr1', name: 'Ogre', max: 59, hp: 59 }]);
  await api('POST', '/api/foes/fight', { table: T, fight: { types: { gob1: goblin, ogr1: ogre }, copies, num: { gob1: NG, ogr1: 1 }, init: {} } }, dm.token);
  for (const p of players) await api('POST', '/api/tables/join', { code: t.code, character: p.c.id }, p.a.token);
  await api('POST', '/api/board/open', { table: T }, dm.token);
  const k = '----perf' + tag, img = mapJpeg();
  const body = Buffer.concat([Buffer.from(`--${k}\r\nContent-Disposition: form-data; name="file"; filename="map.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), img, Buffer.from(`\r\n--${k}--\r\n`)]);
  await api('POST', '/api/board/map/' + T, null, dm.token, { type: 'multipart/form-data; boundary=' + k, body });
  const place = players.map((p, j) => ({ k: 'c', id: p.c.id, x: 8 + 3 * j, y: 6 })).concat(copies.map((c, j) => ({ k: 'f', id: c.id, x: j < 9 ? 9 + 3 * j : 3 + (j % 17) * 2, y: j < 9 ? 12 : 14 + Math.floor(j / 17) * 2 })));
  await api('POST', '/api/board/layout', { table: T, grid: { sq: 100, ox: 0, oy: 0 }, place }, dm.token);
  const fx = (f, summons) => api('POST', '/api/board/fx', Object.assign({ table: T, op: 'place', fx: f }, summons ? { summons } : {}), dm.token);
  await fx({ sp: 'Fog Cloud', by: 'dm', sh: 'sphere', a: 4, x: 12, y: 9, ob: true });
  await fx({ sp: 'Wall of Fire', by: 'dm', sh: 'line', a: 12, w: 1, x: 20, y: 4, d: 90, hue: 'fire' });
  await fx({ sp: 'Spirit Guardians', by: players[0].c.id, sh: 'emanation', a: 3, x: 8, y: 6, on: players[0].c.id, hue: 'radiant' },
    [{ n: 'Owl', ic: 'owl', x: 7, y: 7, hp: { now: 1, max: 1 } }, { n: 'Spiritual Weapon', x: 9, y: 7, hp: { max: 10 } }, { n: 'Wolf', ic: 'wolf', x: 10, y: 7, hp: { now: 11, max: 11 } }]);
  // FOG=1: the whole map under fog of war (#338's frame-rate check: a fully fogged 4000 px map, the enemies under it)
  if (process.env.FOG === '1') { const m = (await api('GET', '/api/collections/board_maps/records?perPage=5', null, dm.token)).items[0];
    await api('POST', '/api/board/fog', { table: T, fog: { [m.id]: '*' } }, dm.token);
    // REVEAL=1 too (#358): "Reveal around heroes" on (9 m, darkvision counts), so every hero's move lifts fog
    // WALLS=1 (with FOG=1 REVEAL=1): 60 walls and 4 doors too, so heroes see by sight (#481) and what they saw stays dim (#939)
    if (process.env.WALLS === '1') { const w = []; for (let i = 0; i < 60; i++) { const x = 2 + (i % 12) * 3, y = 2 + Math.floor(i / 12) * 3; w.push(i % 2 ? [x, y, x + 2, y] : [x, y, x, y + 2]); }
      await api('POST', '/api/board/walls', { table: T, map: m.id, walls: { add: w.map((a, i) => ({ i: 'w' + String(i).padStart(3, '0'), a: a.map(v => v * 100), k: i % 15 === 7 ? 'd' : 'w', ...(i % 15 === 7 ? { s: 'o' } : {}) })) } }, dm.token); }
    if (process.env.REVEAL === '1') await api('POST', '/api/board/fog', { table: T, reveal: { [m.id]: { m: 9, dv: true } } }, dm.token); }
  const b = (await api('POST', '/api/board/open', { table: T }, dm.token)).board;
  return { T, dm, player: players[1].a, senders: [dm.token].concat(players.map(p => p.a.token)), tokens: b.tokens.length, fx: b.fx.length };
}

// all of the browser's processes (main, renderer, GPU, utility): CPU seconds and resident memory, from /proc
function browserProcs(rootPid) {
  const kids = p => { try { return fs.readFileSync(`/proc/${p}/task/${p}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number); } catch (_) { return []; } };
  const all = [], q = [rootPid]; while (q.length) { const p = q.shift(); all.push(p); q.push(...kids(p)); }
  let cpu = 0, rss = 0; const tck = 100;
  for (const p of all) { try { const st = fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(')').pop().trim().split(/\s+/); cpu += (+st[11] + +st[12]) / tck;
    rss += +(fs.readFileSync(`/proc/${p}/status`, 'utf8').match(/VmRSS:\s+(\d+)/) || [0, 0])[1] / 1024; } catch (_) {} }
  return { cpu, rss };
}

async function measure(brow, rootPid, who, kind, rate) {
  const phone = kind === 'phone', view = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const ctx = await brow.newContext({ viewport: view, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB' });
  const auth = JSON.stringify({ token: who.token, record: who.record });
  await ctx.addInitScript(([a, still]) => { try { localStorage.setItem('pocketbase_auth', a); localStorage.setItem('dt-tips', '123'); if (still) localStorage.setItem('dt-board-fx', 'still'); } catch (_) {}
    // count what the page asks the browser to run later (timers and animation frames), for the idle and hidden numbers
    const c = window.__calls = { timeout: 0, interval: 0, raf: 0, store: 0 }, st = setTimeout, si = setInterval, ra = requestAnimationFrame;
    window.setTimeout = function (f, ms, ...r) { c.timeout++; return st.call(this, f, ms, ...r); };
    window.setInterval = function (f, ms, ...r) { c.interval++; return si.call(this, f, ms, ...r); };
    window.requestAnimationFrame = function (f) { c.raf++; return ra.call(this, f); };
    const si2 = Storage.prototype.setItem; Storage.prototype.setItem = function (...a) { c.store++; return si2.apply(this, a); };
  }, [auth, !!process.env.FXSTILL]);
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable'); await cdp.send('Performance.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  let bytes = 0, files = 0; const kinds = {}, types = {};
  cdp.on('Network.responseReceived', e => { types[e.requestId] = e.type; });
  cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; files++; const k = types[e.requestId] || 'Other'; kinds[k] = (kinds[k] || 0) + e.encodedDataLength; });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const t0 = Date.now(); await p.goto(B + '/board/' + who.T); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  const readyMs = Date.now() - t0;
  await p.waitForFunction(() => [...document.querySelectorAll('#bmaps img')].every(i => i.complete && i.naturalWidth), null, { timeout: 60000 }).catch(() => {});
  await p.waitForFunction(() => document.querySelectorAll('.bfxa').length >= 3, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(1500); await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  const first = { bytes, files, kinds: Object.assign({}, kinds) };
  const heap = async () => { const m = (await cdp.send('Performance.getMetrics')).metrics; const o = {}; for (const x of m) o[x.name] = x.value; return o; };
  // frames: every animation frame's gap, while a gesture runs
  const frames = async fn => {
    await p.evaluate(() => { window.__f = []; window.__go = true; let last = performance.now(); const f = t => { window.__f.push(t - last); last = t; if (window.__go) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await fn(); const f = await p.evaluate(() => { window.__go = false; return window.__f.slice(2); });
    const s = f.slice().sort((a, b) => a - b), sum = f.reduce((a, b) => a + b, 0);
    return { fps: f.length / (sum / 1000), p95: s[Math.floor(s.length * 0.95)] || 0, worst: s[s.length - 1] || 0, over33: f.filter(x => x > 33.4).length, n: f.length };
  };
  if (process.env.HIDE) await p.addStyleTag({ content: process.env.HIDE + '{display:none!important}' });   // HIDE='#bgrid': what a part costs
  if (process.env.CSS) await p.addStyleTag({ content: process.env.CSS });   // CSS='…': try a change without building
  // where the gesture starts: a point of the stage itself (the map or the grid), not a token, a handle or a bar
  const box = await p.$eval('#bstage', e => { const r = e.getBoundingClientRect();
    for (const [fx, fy] of [[.5, .5], [.3, .35], [.7, .35], [.3, .65], [.7, .65], [.15, .2], [.85, .2], [.5, .2]]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy, el = document.elementFromPoint(x, y);
      if (el && !el.closest('.btok,.bfxh,button,nav,section,.bcover')) return { x, y }; }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const gesture = async () => {
    const end = Date.now() + 4000; let i = 0;
    if (!phone) {
      await p.mouse.move(box.x, box.y); await p.mouse.down();
      while (Date.now() < end) { i++; await p.mouse.move(box.x + Math.sin(i / 8) * 250, box.y + Math.cos(i / 11) * 150); if (i % 6 === 0) await p.mouse.wheel(0, (i % 24 < 12 ? -1 : 1) * 60); }
      await p.mouse.up();
    } else {
      const pt = (dx, dy, s) => [{ x: box.x - 60 * s + dx, y: box.y + dy, id: 1 }, { x: box.x + 60 * s + dx, y: box.y + dy, id: 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0, 0, 1) });
      while (Date.now() < end) { i++; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(Math.sin(i / 8) * 120, Math.cos(i / 11) * 200, 1 + 0.6 * Math.sin(i / 15)) }); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  let tr = null;
  if (process.env.TRACEPAN) { tr = []; cdp.on('Tracing.dataCollected', d => tr.push(...d.value)); await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8.execute', transferMode: 'ReportEvents' }); }
  const s0 = await p.evaluate(() => window.__calls.store);
  const pan = await frames(gesture); await p.waitForTimeout(1500); pan.storeWrites = (await p.evaluate(() => window.__calls.store)) - s0;
  // SEL=1 (#347, multi-select): every token this board may move picked (Shift and a click each), then one of them
  // dragged around for 4 s with the rest following; frames as for the pan. The drop moves them all (one request).
  let sel = null;
  if (process.env.SEL === '1') {
    const ids = await p.$$eval('.btok', es => es.filter(e => !e.classList.contains('fixed')).map(e => e.dataset.id));
    for (const id of ids) { const r = await p.$eval('.btok[data-id="' + id + '"]', e => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await p.keyboard.down('Shift'); await p.mouse.click(r.x, r.y); await p.keyboard.up('Shift'); }   // (mouse.click has no modifiers option)
    const picked = await p.$$eval('.btok.sel', es => es.map(e => e.dataset.id));
    const at = picked.length ? await p.$eval('.btok[data-id="' + picked[0] + '"]', e => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }) : box;
    sel = await frames(async () => {
      const end = Date.now() + 4000; let i = 0;
      if (!phone) { await p.mouse.move(at.x, at.y); await p.mouse.down(); while (Date.now() < end) { i++; await p.mouse.move(at.x + Math.sin(i / 8) * 200, at.y + Math.cos(i / 11) * 120); } await p.mouse.move(at.x + 3, at.y + 3); await p.mouse.up(); }
      else { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
        while (Date.now() < end) { i++; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + Math.sin(i / 8) * 120, y: at.y + Math.cos(i / 11) * 160, id: 1 }] }); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    });
    sel.picked = picked.length;
    await p.waitForTimeout(1500);
  }
  if (tr) { const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done;
    const by = {}; for (const e of tr) if (e.ph === 'X' && e.dur && e.name !== 'RunTask' && e.name !== 'ThreadControllerImpl::RunTask') { const k = e.name + (e.args && e.args.data && e.args.data.functionName ? ':' + e.args.data.functionName : '') + (e.args && e.args.data && e.args.data.url ? ' ' + String(e.args.data.url).split('/').pop() : ''); by[k] = (by[k] || 0) + e.dur / 1000; }
    console.log('pan trace, ms in 4 s:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => k + ' ' + v.toFixed(0)).join(' | ')); }
  const still = async (ms, label) => {
    const m0 = await heap(), c0 = await p.evaluate(() => Object.assign({}, window.__calls)), pr0 = browserProcs(rootPid), w0 = Date.now();
    await new Promise(r => setTimeout(r, ms));
    const m1 = await heap(), c1 = await p.evaluate(() => Object.assign({}, window.__calls)), pr1 = browserProcs(rootPid), s = (Date.now() - w0) / 1000;
    return { label, cpu: (pr1.cpu - pr0.cpu) / s, task: (m1.TaskDuration - m0.TaskDuration) / s, styles: (m1.RecalcStyleCount - m0.RecalcStyleCount) / s, layouts: (m1.LayoutCount - m0.LayoutCount) / s,
      raf: (c1.raf - c0.raf) / s, timers: (c1.timeout + c1.interval - c0.timeout - c0.interval) / s, rss: pr1.rss };
  };
  await p.waitForTimeout(800);
  const idleFrames = await frames(() => new Promise(r => setTimeout(r, 2000)));   // frames the compositor still draws while idle
  await p.evaluate(() => { window.__go = false; });
  if (process.env.IDLEWAIT) await p.waitForTimeout(+process.env.IDLEWAIT);   // IDLEWAIT=32000: idle after the areas rest (30 s quiet)
  const idle = await still(5000, 'idle');
  if (process.env.TRACE) {   // TRACE=1: 3 s of idle traced, the busiest kinds of work printed (to find what an idle board runs)
    const ev = []; cdp.on('Tracing.dataCollected', d => ev.push(...d.value));
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,cc,viz,gpu,blink,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
    await p.waitForTimeout(3000); const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done;
    const by = {}; for (const e of ev) if (e.ph === 'X' && e.dur) by[e.name] = (by[e.name] || 0) + e.dur / 1000;
    const per = pid => { const out = {}; const kids = x => { try { return fs.readFileSync(`/proc/${x}/task/${x}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number); } catch (_) { return []; } };
      const q = [pid]; while (q.length) { const x = q.shift(); q.push(...kids(x)); try { const st = fs.readFileSync(`/proc/${x}/stat`, 'utf8').split(')').pop().trim().split(/\s+/);
        const ty = (fs.readFileSync(`/proc/${x}/cmdline`, 'utf8').match(/--type=([a-z-]+)/) || [0, 'browser'])[1]; out[x + ' ' + ty] = (+st[11] + +st[12]) / 100; } catch (_) {} } return out; };
    const threads = () => { const out = {}; for (const k of Object.keys(per(rootPid))) { const [pid, ty] = k.split(' '); if (ty !== 'renderer') continue;
      for (const t of fs.readdirSync(`/proc/${pid}/task`)) { try { const st = fs.readFileSync(`/proc/${pid}/task/${t}/stat`, 'utf8').split(')').pop().trim().split(/\s+/);
        out[pid + ':' + fs.readFileSync(`/proc/${pid}/task/${t}/comm`, 'utf8').trim()] = (out[pid + ':' + fs.readFileSync(`/proc/${pid}/task/${t}/comm`, 'utf8').trim()] || 0) + (+st[11] + +st[12]) / 100; } catch (_) {} } } return out; };
    const t0 = threads(); await p.waitForTimeout(3000); const t1 = threads();
    console.log('idle renderer threads, 3 s:', Object.keys(t1).filter(k => t1[k] - (t0[k] || 0) > 0.03).map(k => k + ' ' + ((t1[k] - (t0[k] || 0)) / 3 * 100).toFixed(0) + ' %').join(', '));
    const a0 = per(rootPid); await p.waitForTimeout(3000); const a1 = per(rootPid);
    console.log('idle CPU by process, 3 s:', Object.keys(a1).map(k => k + ' ' + ((a1[k] - (a0[k] || 0)) / 3 * 100).toFixed(0) + ' %').join(', '));
    console.log('idle trace, ms in 3 s:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', '));
  }
  // hidden: headless Chrome keeps every page visible and drawing, so the page is told it's hidden (visibilityState and
  // the event); a real browser also stops drawing and animating a hidden tab. What the page itself still runs:
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const hidden = await still(5000, 'hidden'); hidden.vis = 'told hidden';
  const m = await heap(), anims = await p.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  await ctx.close();
  return { kind, rate, readyMs, first, heapMB: m.JSHeapUsedSize / 1048576, nodes: m.Nodes, anims, pan, sel, idleFrames, idle, hidden };
}

(async () => {
  const s = await setup(); console.log(`board ${s.T}: ${s.tokens} tokens, ${s.fx} spell areas, a 4000 × 2000 map`);
  const brow = await chromium.launch({ executablePath: watch.CHROMIUM, args: ['--enable-gpu-rasterization'] });
  const rootPid = brow._initializer && brow._initializer.pid || +execFileSync('pgrep', ['-n', '-f', 'chromium.*--remote-debugging-pipe']).toString().trim();
  const want = (process.env.CASES || 'laptop4,laptop6,phone4,phone6').split(','), rows = [];
  for (const c of want) {
    const kind = c.replace(/\d+$/, ''), rate = +c.match(/\d+$/)[0], who = Object.assign({ T: s.T }, kind === 'phone' ? s.player : s.dm);
    if (process.env.DRAW === '1') {   // 40 freehand lines, 8 from each of 5 senders (each under its burst of 12)
      for (let i = 0; i < 40; i++) { const pts = []; for (let k = 0; k <= 40; k++) pts.push(200 + (i % 8) * 450 + k * 9, 200 + Math.floor(i / 8) * 330 + Math.sin(k / 4 + i) * 80);
        await api('POST', '/api/board/live', { table: s.T, k: 'line', pts, arrow: i % 5 === 0 }, s.senders[i % 5]); } }
    const r = await measure(brow, rootPid, who, kind, rate); rows.push(r);
    console.log(`${c}: ready ${r.readyMs} ms, ${(r.first.bytes / 1024).toFixed(0)} KB in ${r.first.files} files (${Object.entries(r.first.kinds).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ' ' + (v / 1024).toFixed(0)).join(', ')} KB); pan ${r.pan.fps.toFixed(0)} fps, p95 ${r.pan.p95.toFixed(1)} ms, ${r.pan.storeWrites} storage writes;`
      + ` idle CPU ${(r.idle.cpu * 100).toFixed(0)} %, idle frames ${r.idleFrames.fps.toFixed(0)}/s; hidden: rAF ${r.hidden.raf.toFixed(1)}/s, timers ${r.hidden.timers.toFixed(1)}/s; heap ${r.heapMB.toFixed(1)} MB; running animations ${r.anims}`);
  }
  await brow.close();
  if (process.env.SEL === '1') { console.log('\n| case | picked | drag fps | slowest 5 % | frames > 33 ms |\n|---|---|---|---|---|');
    for (const r of rows) if (r.sel) console.log(`| ${r.kind} CPU ×${r.rate} | ${r.sel.picked} | ${r.sel.fps.toFixed(0)} | ${r.sel.p95.toFixed(1)} ms | ${(r.sel.over33 / Math.max(1, r.sel.n) * 100).toFixed(0)} % |`); }
  console.log('\n| case | first open | ready | pan + zoom fps | slowest 5 % | frames > 33 ms | idle: browser CPU | idle: style recalcs/s | idle: rAF/s, timers/s | hidden, page itself: rAF/s, timers/s | JS heap | browser memory |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.kind} CPU ×${r.rate} | ${(r.first.bytes / 1024).toFixed(0)} KB, ${r.first.files} files (${Object.entries(r.first.kinds).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ' ' + (v / 1024).toFixed(0)).join(', ')} KB) | ${(r.readyMs / 1000).toFixed(1)} s | ${r.pan.fps.toFixed(0)} | ${r.pan.p95.toFixed(1)} ms | ${r.pan.over33} of ${r.pan.n} |`
    + ` ${(r.idle.cpu * 100).toFixed(0)} % of a core | ${r.idle.styles.toFixed(1)} | ${r.idle.raf.toFixed(1)}, ${r.idle.timers.toFixed(1)} | ${r.hidden.raf.toFixed(1)}, ${r.hidden.timers.toFixed(1)} | ${r.heapMB.toFixed(1)} MB | ${r.idle.rss.toFixed(0)} MB |`);
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(OUT + '/board-perf.json', JSON.stringify({ setup: s.T, rows }, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
