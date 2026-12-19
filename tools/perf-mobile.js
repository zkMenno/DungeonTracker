// How quick the signed-in sheet feels on a phone once it is open: scrolling, taps, windows and drawers, tab switches
// and rolls, on a slowed-down phone. tools/perf.js times how fast pages open; this one times what the player does
// next, so a change that makes the sheet laggier (a heavy transition, a blur, a whole-panel redraw) shows as a number
// instead of a feeling (job #54, 11 Nov 2026). Opt-in, no budgets: it prints a table and can save JSON for a
// before/after comparison.
//   node tools/perf-mobile.js http://127.0.0.1:8090        (a running tools/devserver.sh with fixtures: see below)
//   PERF_JSON=/tmp/now.json PERF_RUNS=3 node tools/perf-mobile.js <url>
// The server: bash tools/devserver.sh reset fixtures (the saved D&D Beyond answers). Two characters on a fresh account:
//   • Jory Quillfeather (data/quillfeather.json, invented, Rogue 3 / Fighter 3): written over the saved answer 900000001, so the sheet opens
//     with his data and no D&D Beyond call
//   • the worst case: Kestra Galeborn (900000003, Sorcerer 8 / Warlock 6 / Bard 6, level 20, the most spells and gear)
// The phone, as in tools/perf.js: Chromium at 390 × 844 (touch), CPU slowed 4× (a mid-range Android), 1.6 Mb/s down,
// 750 kb/s up, 150 ms round trips. The service worker is blocked, so every build is measured the same way (first-load
// caching is perf.js's and the service worker's business).
// Per interaction:
//   inp      the slowest input-to-next-paint (Event Timing, as in INP), ms
//   lt       long tasks (over 50 ms) while it ran: how many and their total, ms
//   drop     frames dropped while it ran (gaps in requestAnimationFrame beyond one 60 Hz frame)
//   style, layout, paint   main-thread time in style recalculation, layout, and paint (+ pre-paint), from a trace, ms
// Interactions: first load (cold: empty cache; "ready" = the tiles drawn, then the blocked time), scrolling the Combat
// and Gear tabs (a smooth 2,400 px scroll down and back), opening and closing the HP, Armour and Initiative windows, the ☰
// menu, Quick roll and the rest drawer, switching tabs (Combat → Stats → Gear → Combat), an attack roll and a check
// roll on the Stats tab (the card closed again with Escape, untimed; Kestra has no weapon, so no attack roll). Each open or close is timed over 600 ms: the tap and its animation.
// PERF_ONLY=roll measures only the roll card (rollCard below: open, the boosts box, Inspiration, rerolls; #76).
// Numbers move ±10–15 % between runs on a shared machine: PERF_RUNS (default 1) takes the median of n runs.
const { chromium } = require('playwright');
const PB = (process.argv[2] || 'http://127.0.0.1:' + (process.env.PB_PORT || 8090)).replace(/\/$/, '');
const CHROMIUM = process.env.CHROMIUM || '/opt/pw-browsers/chromium';
const NET = { offline: false, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8, latency: 150 }, CPU = 4;
const TRACE = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel'].join(',');

// ── Setup: an account with Jory and Kestra ────────────────────────────────────────────────────────────────
async function api(method, path, body, token) {
  const r = await fetch(PB + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { Authorization: token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j)); return j;
}
async function account() {
  const email = 'perfm' + Date.now() + '@example.test', pw = 'Perf-pass-123';
  // made by the test superuser (tools/devserver.sh): the API refuses sign-up requests since #45
  const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: 'admin@example.test', password: 'TestPass-12345' })).token;
  await api('POST', '/api/collections/users/records', { email, password: pw, passwordConfirm: pw }, su);
  const a = await api('POST', '/api/collections/users/auth-with-password', { identity: email, password: pw });
  const h = await api('POST', '/api/collections/characters/records', { ddb_id: 900000001, owner: a.record.id, data: {}, visibility: 'private' }, a.token);
  const jory = Object.assign({}, require('../data/quillfeather.json'), { id: 900000001, syncedAt: new Date().toISOString() });
  await api('PATCH', '/api/collections/characters/records/' + h.id, { data: jory }, a.token);
  await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: a.record.id, data: {}, visibility: 'private' }, a.token);
  return JSON.stringify({ token: a.token, record: a.record });
}

// ── The phone ──────────────────────────────────────────────────────────────────────────────────────────────
async function phone(browser, auth) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(a => { try { localStorage.setItem('dt-tips', '123'); localStorage.setItem('pocketbase_auth', a); } catch (_) {} }, auth);
  await ctx.route(u => !u.href.startsWith(PB), r => r.abort());   // nothing outside the local server (avatars, statistics)
  // in every page: input-to-paint (Event Timing), long tasks and a frame log, read and reset by mark()/read() below
  await ctx.addInitScript(() => {
    const M = window.__pm = { inp: 0, lt: 0, ltms: 0, frames: [], on: false };
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (M.on) M.inp = Math.max(M.inp, e.duration); }).observe({ type: 'event', durationThreshold: 16 }); } catch (_) {}
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (M.on) { M.lt++; M.ltms += e.duration; } }).observe({ type: 'longtask' }); } catch (_) {}
    const tick = t => { if (M.on) M.frames.push(t); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', NET); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  return { ctx, p, cdp };
}

// A trace of the main thread while f runs: {style, layout, paint} ms.
async function traced(cdp, f) {
  const events = []; const on = d => events.push(...d.value);
  cdp.on('Tracing.dataCollected', on);
  await cdp.send('Tracing.start', { categories: TRACE, transferMode: 'ReportEvents' });
  try { await f(); } finally {
    const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; cdp.off('Tracing.dataCollected', on);
  }
  // the renderer's main thread: the CrRendererMain thread with the most work in this trace
  const names = {}; for (const e of events) if (e.name === 'thread_name' && e.args && e.args.name === 'CrRendererMain') names[e.pid + ':' + e.tid] = 1;
  const busy = {}; for (const e of events) { const k = e.pid + ':' + e.tid; if (names[k] && e.ph === 'X') busy[k] = (busy[k] || 0) + (e.dur || 0); }
  const main = Object.keys(busy).sort((a, b) => busy[b] - busy[a])[0];
  const sum = re => Math.round(events.filter(e => e.ph === 'X' && e.pid + ':' + e.tid === main && re.test(e.name)).reduce((s, e) => s + (e.dur || 0), 0) / 1000);
  return { style: sum(/^(UpdateLayoutTree|RecalculateStyles)$/), layout: sum(/^Layout$/), paint: sum(/^(Paint|PrePaint)$/) };
}
// One interaction: f() run with the page's counters on, the trace around it, and wait ms after it for the
// animation it starts. Returns {inp, lt, ltms, drop, style, layout, paint}.
// PERF_PROFILE=1 also prints the 12 functions with the most self time in each interaction (a JS CPU profile).
async function measure(p, cdp, f, wait = 600) {
  await p.evaluate(() => { const M = window.__pm; M.inp = 0; M.lt = 0; M.ltms = 0; M.frames = []; M.on = true; });
  const prof = !!process.env.PERF_PROFILE; if (prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  const t = await traced(cdp, async () => { await f(); await p.waitForTimeout(wait); });
  if (prof) { const { profile: pr } = await cdp.send('Profiler.stop'); const self = {}, dt = {};
    pr.samples.forEach((id, i) => { dt[id] = (dt[id] || 0) + (pr.timeDeltas[i] || 0); });
    for (const n of pr.nodes) { const c = n.callFrame, k = (c.functionName || '(anon)') + ' ' + (c.url || '').split('/').pop() + ':' + (c.lineNumber + 1); self[k] = (self[k] || 0) + (dt[n.id] || 0) / 1000; }
    console.log('   top: ' + Object.entries(self).filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => Math.round(v) + 'ms ' + k).join(' | ')); }
  const m = await p.evaluate(() => { const M = window.__pm; M.on = false;
    let drop = 0; for (let i = 1; i < M.frames.length; i++) { const g = M.frames[i] - M.frames[i - 1]; if (g > 25) drop += Math.round(g / 16.67) - 1; }
    return { inp: Math.round(M.inp), lt: M.lt, ltms: Math.round(M.ltms), drop }; });
  return Object.assign(m, t);
}
// The first visible match for sel, scrolled into view (untimed), as {tap()}: a real touch tap at its centre, found
// again at tap time (the sheet redraws its parts, so a saved element can be gone); null when there's none.
async function tapper(p, sel) {
  const find = s => { const e = [...document.querySelectorAll(s)].find(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'); return e || null; };
  const ok = await p.evaluate(([s, f]) => { const e = eval(f)(s); if (e) e.scrollIntoView({ block: 'center' }); return !!e; }, [sel, '(' + find + ')']);
  if (!ok) return null; await p.waitForTimeout(300);
  return { tap: async () => { const r = await p.evaluate(([s, f]) => { const e = eval(f)(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, [sel, '(' + find + ')']);
    if (r) await p.touchscreen.tap(r.x, r.y); } };
}
// Taps sel (timed), waits for its animation, then taps it again to close (timed). Missing: both null.
async function openClose(p, cdp, sel) {
  const el = await tapper(p, sel); if (!el) return [null, null];
  const open = await measure(p, cdp, () => el.tap());
  const close = await measure(p, cdp, () => el.tap());
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  return [open, close];
}
// A smooth scroll down 2,400 px and back up, on the page (a wheel-type gesture: Chromium's synthetic touch fling
// doesn't move the page in this headless browser). Checks that the page really moved.
async function scrollRun(p, cdp) {
  await p.evaluate(() => { scrollTo(0, 0); window.__pmMax = 0; addEventListener('scroll', () => { window.__pmMax = Math.max(window.__pmMax, scrollY); }, { passive: true }); }); await p.waitForTimeout(300);
  return measure(p, cdp, async () => {
    for (const y of [-2400, 2400]) await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 500, yDistance: y, speed: 2400, gestureSourceType: 'mouse', repeatCount: 1 });
  }, 300).then(async m => { m.moved = await p.evaluate(() => window.__pmMax || 0); return m; });
}
async function tab(p, name) {
  const el = await tapper(p, '[role=tab][data-tab="' + name + '"]');
  if (el) await el.tap(); else await p.evaluate(n => { const b = document.querySelector('[data-tab="' + n + '"]'); if (b) b.click(); }, name);
  await p.waitForTimeout(500); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
}

// ── One character ──────────────────────────────────────────────────────────────────────────────────────────
const tiles = () => !!document.querySelector('#vitals .tile, #vitals > *');
async function character(browser, auth, ddb) {
  const R = {};
  if (process.env.PERF_ONLY === 'roll') {   // only the roll card (#76): the sheet opened warm, then rollCard()
    const { ctx, p, cdp } = await phone(browser, auth);
    await p.goto(PB + '/' + ddb, { waitUntil: 'load', timeout: 120000 }); await p.waitForFunction(tiles, null, { timeout: 120000, polling: 100 });
    await p.waitForTimeout(3000); await rollCard(p, cdp, R); R.errors = p.errs.length; await ctx.close(); return R;
  }
  // first load, cold: empty cache, no service worker, throttled
  { const { ctx, p } = await phone(browser, auth);
    const t0 = Date.now(); await p.goto(PB + '/' + ddb, { waitUntil: 'load', timeout: 120000 });
    await p.waitForFunction(tiles, null, { timeout: 120000, polling: 50 }); const ready = Date.now() - t0;
    await p.waitForTimeout(2000);
    const tbt = await p.evaluate(() => new Promise(done => { let s = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) s += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true }); setTimeout(() => done(Math.round(s)), 200); }));
    R['load (ready ms / blocked ms)'] = { ready, tbt }; await ctx.close(); }
  // the rest in one open sheet (cache warm, so the opening doesn't crowd the numbers)
  const { ctx, p, cdp } = await phone(browser, auth);
  await p.goto(PB + '/' + ddb, { waitUntil: 'load', timeout: 120000 }); await p.waitForFunction(tiles, null, { timeout: 120000, polling: 100 });
  await p.waitForTimeout(3000);
  await tab(p, 'combat'); R['scroll Combat'] = await scrollRun(p, cdp);
  await tab(p, 'gear'); R['scroll Gear'] = await scrollRun(p, cdp);
  await tab(p, 'combat');
  for (const [name, sel] of [['HP window', '#vitals [data-act="hpmenu"]'], ['Armour window', '#vitals [data-term="Armour Class"]'],
    ['Initiative window', '#vitals [data-term="Initiative"]'], ['☰ menu', '[data-act="menu"]'], ['Quick roll', '#vitals [data-act="rollflow"]'], ['rest drawer', '[data-act="rest"]']]) {
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
    const [o, c] = await openClose(p, cdp, sel); R[name + ' open'] = o; R[name + ' close'] = c;
  }
  { const steps = ['stats', 'gear', 'combat'], out = [];
    for (const s of steps) { const el = await tapper(p, '[role=tab][data-tab="' + s + '"]'); if (el) out.push(await measure(p, cdp, () => el.tap())); }
    R['tab switch (worst of 3)'] = out.length ? worst(out) : null; }
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  for (const [name, sel, on] of [['attack roll', '.atkbtn[data-hit]', 'combat'], ['check roll', '.rollpill[data-skill], .rollpill[data-save]', 'stats']]) {
    await tab(p, on); const el = await tapper(p, sel); R[name] = el ? await measure(p, cdp, () => el.tap(), 1200) : null;
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  }
  await rollCard(p, cdp, R);
  R.errors = p.errs.length; await ctx.close();
  return R;
}
// The roll card itself (#76): opened by an attack (Combat) and a check (Stats), then on the open card the Inspiration
// & Blessings box opened and closed, Heroic Inspiration added (➕ Add, "from the DM") and spent (Reroll: the ⭐ fx and
// a die), and on the check card "Roll again with advantage". Each card is left to land (dice settled) before the
// taps on it; every tap is timed like the windows above (the reroll over 1,500 ms: its fx and dice).
// On a touch screen the dice wait to be flicked (§6b): skip() presses "Roll for me" as soon as it shows (part of the
// timed interaction, like a player would), so each measured roll lands the same way.
async function rollCard(p, cdp, R) {
  const dock = '#dock .roll ';
  const skip = async () => { try { const h = await p.waitForSelector('.throwskip', { state: 'visible', timeout: 6000 }); const b = await h.boundingBox(); if (b) await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } catch (_) { /* no throw prompt */ } };
  const landed = () => p.waitForFunction(() => !(typeof cur !== 'undefined' && cur && cur.veil) && !(typeof checkRoll !== 'undefined' && checkRoll && checkRoll.veil), null, { timeout: 15000 }).catch(() => {});
  for (const [name, sel, on] of [['attack', '.atkbtn[data-hit]', 'combat'], ['check', '.rollpill[data-skill], .rollpill[data-save]', 'stats']]) {
    await tab(p, on); const el = await tapper(p, sel); if (!el) continue;
    R[name + ' card open'] = await measure(p, cdp, async () => { await el.tap(); await skip(); }, 1200); await landed(); await p.waitForTimeout(800);
    const one = async (key, s, wait, dice) => { const b = await tapper(p, dock + s);
      R[name + ': ' + key] = b ? await measure(p, cdp, async () => { await b.tap(); if (dice) await skip(); }, wait) : null; if (dice) await landed(); await p.waitForTimeout(400); };
    R[name + ': idle 600 ms'] = await measure(p, cdp, async () => {}, 600);   // the card open, nothing tapped: the floor
    await one('boosts open', 'details.boosts > summary', 600);
    await one('boosts close', 'details.boosts > summary', 600);
    { const b = await tapper(p, dock + 'details.boosts > summary'); if (b) { await b.tap(); await p.waitForTimeout(600); } }
    await one('Inspiration add', '[data-act="inspgain"]', 600);
    await one('Inspiration reroll', '[data-act="inspre"]', 1500, true); await p.waitForTimeout(800);
    if (name === 'check') await one('roll again (adv)', '[data-act="chkagain"]', 1500, true);
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  }
}
// The worst of several measurements, number by number.
function worst(list) { const o = {}; for (const m of list) for (const k of Object.keys(m)) o[k] = Math.max(o[k] || 0, m[k]); return o; }
const median = xs => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : null; };

(async () => {
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const N = Math.max(1, +process.env.PERF_RUNS || 1), runs = [];
  try {
    const auth = await account();
    // each character opened once untimed: the first open stores the compact sheet (Kestra comes from the saved answer)
    for (const id of [900000001, 900000003]) { const { ctx, p } = await phone(browser, auth); await p.goto(PB + '/' + id); await p.waitForFunction(tiles, null, { timeout: 120000 }); await p.waitForTimeout(1500); await ctx.close(); }
    for (let i = 0; i < N; i++) runs.push({ Jory: await character(browser, auth, 900000001), Kestra: await character(browser, auth, 900000003) });
  } finally { await browser.close(); }
  // medians over the runs
  const R = {};
  for (const who of Object.keys(runs[0])) { R[who] = {}; for (const k of Object.keys(runs[0][who])) {
    const v = runs[0][who][k]; if (v == null || typeof v !== 'object') { R[who][k] = median(runs.map(r => r[who][k])); continue; }
    R[who][k] = {}; for (const c of Object.keys(v)) R[who][k][c] = median(runs.map(r => r[who][k] && r[who][k][c])); } }
  if (N > 1) console.log('(median of ' + N + ' runs)');
  const cols = ['inp', 'lt', 'ltms', 'drop', 'style', 'layout', 'paint'];
  for (const who of Object.keys(R)) {
    console.log('\n' + who + '   ' + 'interaction'.padEnd(26) + cols.map(c => c.padStart(7)).join('') + '   (ms; lt = long tasks; drop = frames)');
    for (const [k, v] of Object.entries(R[who])) {
      if (k === 'errors') { console.log('page errors: ' + v); continue; }
      if (!v) { console.log('         ' + k.padEnd(26) + '   (not on this build)'); continue; }
      if ('ready' in v) { console.log('         ' + k.padEnd(26) + String(v.ready).padStart(7) + String(v.tbt).padStart(7)); continue; }
      console.log('         ' + k.padEnd(26) + cols.map(c => String(v[c]).padStart(7)).join('') + (v.moved != null ? '   (scrolled ' + v.moved + ' px)' : ''));
    }
  }
  if (process.env.PERF_JSON) require('fs').writeFileSync(process.env.PERF_JSON, JSON.stringify(R, null, 1) + '\n');
})().catch(e => { console.log('FAIL perf-mobile crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
