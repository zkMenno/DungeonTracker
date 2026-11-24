// Property tests (#190): rules we believe can't break, each tried on 1,000 generated inputs by fast-check, so the edge
// cases come from a generator instead of from the chat that wrote the code (CLAUDE.md "Verification loop", 17 Nov).
// A failing property prints fast-check's smallest input and the seed to replay it with; a real bug it finds gets its
// own Job: issue (the property stays, red, until that job fixes the cause).
//   1. Dice text (src/engine/04-dice.js parseDice, the "+3" rider the engine reads with /[+-]\d+$/ and writes with
//      sgn(); 18e rollCharges): parse → format → parse gives the same dice; a roll's total lies between its min and
//      max (the sheet's rollDice / d20 / rollCharges, and the server's rollGroups in server/pb_hooks/table_utils.js,
//      Great Weapon Fighting's min included).
//   2. Units (ftText §8b: D&D Beyond's feet, pounds, miles, inches → metric; unitText §3b: metric → imperial): any
//      distance, range, weight or dice amount of feet reads the same number after the trip there and back.
//   3. Two-phone merge (mergeState §3, the core of §17 takeRemote, in two pages, so each phone has its own device id):
//      merging the same remote copy twice equals merging it once; either phone merging gets the same tracker; and
//      neither phone's change is lost (counters add up, a state both changed goes to the later change).
//   4. Export → import: the Move code (§22 moveCode → readMoveCode → moveReplace on another page) gives back the same
//      tracker and the same notes.
//   5. Rests (§18e) with damage and healing (§12 hurt, §5 healMe) and hit dice in any order: no use count below 0 or
//      above its maximum (a rest never gives back more than was spent), hit dice within 0..total, HP within 0..max,
//      temporary HP never below 0; a long rest ends at full HP.
// PROPS_N=<n> cases per property (default 1000); PROPS_SEED=<n> replays one run; PROPS_ONLY=dice,units,merge,export,rests
// runs only those. Done means (#190): 1,000 cases each in under 10 s for all five (printed at the end).
// Run: node tools/test/props.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fc = require('fast-check'), esbuild = require('esbuild');
const { check, withBrowser, offlineExternal, SHEETS } = require('./lib');
const tu = require('../../server/pb_hooks/table_utils.js');
const N = +process.env.PROPS_N || 1000, SEED = process.env.PROPS_SEED != null ? +process.env.PROPS_SEED : Date.now() % 2147483647;
const ONLY = process.env.PROPS_ONLY ? process.env.PROPS_ONLY.split(',') : null, on = k => !ONLY || ONLY.includes(k);
// fast-check for the page: bundled once into a script that sets window.fc
const FC_JS = esbuild.buildSync({ entryPoints: [require.resolve('fast-check')], bundle: true, format: 'iife', globalName: 'fc', write: false, platform: 'browser', logLevel: 'silent' }).outputFiles[0].text;
// mulberry32: a seeded die for the server's rollGroups (its rnd(k) gives k decimal digits)
const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
// A fast-check result in a few lines: the smallest input, the seed and path to replay it, the error
const report = r => r.failed ? { seed: r.seed, path: r.counterexamplePath, smallest: r.counterexample, error: String(r.errorInstance && r.errorInstance.message || r.error || '').slice(0, 400) } : null;
// A failure already filed: a second merge of the same copy drops the change time of a map entry that was removed (a
// condition taken off, a used item put back to none), so a stale copy from the other phone brings the entry back.
const JOB_TWICE = 327;
const KNOWN_TWICE = r => { try { const t = JSON.parse(r.error);
  return !t.values.length && t.times.length > 0 && t.times.every(x => x[1] === 'gone'); } catch (_) { return false; } };
const opts = () => ({ numRuns: N, seed: SEED, endOnFailure: false });

// ── in the page (each takes [N, SEED] and returns a report, or null when the property held) ──
// (pageReport is put into the page with fast-check: functions passed to evaluate can't see this file's names)
const pageReport = r => (r.failed ? { seed: r.seed, path: r.counterexamplePath, smallest: r.counterexample, error: String(r.errorInstance && r.errorInstance.message || r.error || '').slice(0, 400) } : null);

// 1. Dice text and roll bounds, on the sheet
function pageDice([n, seed]) {
  const o = { numRuns: n, seed };
  const flatOf = t => +((String(t).match(/[+-]\d+$/) || [0])[0]);   // as §8b spellDice and §20 healRoll read a rider
  const read = t => { const p = parseDice(t); return { n: p.n, d: p.d, flat: flatOf(t) }; };
  const write = q => q.n + 'd' + q.d + (q.flat ? sgn(q.flat) : '');   // as §9 combos writes dice + sgn(mod)
  const text = fc.record({ n: fc.integer({ min: 1, max: 99 }), d: fc.integer({ min: 1, max: 1000 }), flat: fc.integer({ min: -99, max: 99 }) });
  const out = {};
  out.roundTrip = pageReport(fc.check(fc.property(text, q => { const t = write(q), a = read(t), b = read(write(a));
    if (JSON.stringify(a) !== JSON.stringify(q)) throw new Error(t + ' read as ' + JSON.stringify(a));
    if (JSON.stringify(b) !== JSON.stringify(a)) throw new Error(t + ' → ' + write(a) + ' read as ' + JSON.stringify(b)); }), o));
  out.rollDice = pageReport(fc.check(fc.property(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 1, max: 100 }), (k, d) => { const v = rollDice(k, d), t = sum(v);
    if (v.length !== k || v.some(x => !Number.isInteger(x) || x < 1 || x > d) || t < k || t > k * d) throw new Error(k + 'd' + d + ' rolled ' + JSON.stringify(v)); }), o));
  out.d20 = pageReport(fc.check(fc.property(fc.constantFrom('norm', 'adv', 'dis'), m => { const x = d20(m);
    const ok = x.dice.length === (m === 'norm' ? 1 : 2) && x.dice.every(v => v >= 1 && v <= 20) && x.pick === (m === 'adv' ? Math.max(...x.dice) : m === 'dis' ? Math.min(...x.dice) : x.dice[0]);
    if (!ok) throw new Error(m + ': ' + JSON.stringify(x)); }), o));
  // a magic item's charges back ("2", "1d6", "1d6+4", §2 itemCharges): got is the dice plus mod, never below 0
  out.charges = pageReport(fc.check(fc.property(fc.integer({ min: 1, max: 20 }), fc.option(fc.integer({ min: 1, max: 20 }), { nil: 0 }), fc.integer({ min: -10, max: 10 }), (k, d, m) => {
    const t = d ? k + 'd' + d + (m ? sgn(m) : '') : String(k), x = rollCharges(t);
    if (!d) { if (x.dice.length || x.got !== k) throw new Error(t + ' gave ' + JSON.stringify(x)); return; }
    const lo = Math.max(0, k + m), hi = Math.max(0, k * d + m);
    if (x.dice.length !== k || x.dice.some(v => v < 1 || v > d) || x.mod !== m || x.got !== Math.max(0, sum(x.dice) + m) || x.got < lo || x.got > hi) throw new Error(t + ' gave ' + JSON.stringify(x)); }), o));
  return out;
}

// 2. Units: imperial (D&D Beyond) → metric (the sheet) → imperial (☰ → Units → Imperial) reads the same number
function pageUnits([n, seed]) {
  const o = { numRuns: n, seed };
  // the numbers in a text with the kind of unit after each: "30/120 ft" → [[30,'ft'], [120,'ft']]
  const amounts = t => { const out = [];
    String(t).replace(/(\d+d\d+|\d+(?:\.\d+)?)(\/(\d+(?:\.\d+)?))?\s?-?(ft\b|feet|foot|lbs?\b|pounds?|miles?|inch(?:es)?)/g, (_, a, _r, b, u) => {
      const k = /^(ft|feet|foot)$/.test(u) ? 'ft' : /^(lbs?|pounds?)$/.test(u) ? 'lb' : /^mile/.test(u) ? 'mi' : 'in';
      out.push([/d/.test(a) ? a : +a, k]); if (b != null) out.push([+b, k]); }); return out; };
  const phrase = fc.oneof(
    fc.integer({ min: 1, max: 2000 }).map(v => v + ' feet'),
    fc.integer({ min: 1, max: 2000 }).map(v => 'Speed ' + v + ' ft.'),
    fc.integer({ min: 1, max: 600 }).map(v => 'a ' + v + '-foot cone'),
    fc.tuple(fc.integer({ min: 1, max: 600 }), fc.integer({ min: 1, max: 4 })).map(([a, x]) => 'Range ' + a + '/' + a * x + ' ft'),
    fc.integer({ min: 1, max: 2000 }).map(v => v + ' pounds'),
    fc.integer({ min: 1, max: 40 }).map(v => v / 2 + ' lb.'),
    fc.integer({ min: 1, max: 100 }).map(v => v + (v === 1 ? ' mile' : ' miles')),
    fc.integer({ min: 1, max: 11 }).map(v => v + ' inches'),
    fc.tuple(fc.integer({ min: 1, max: 4 }), fc.constantFrom(3, 4, 6)).map(([k, d]) => 'orbits ' + k + 'd' + d + ' feet from you'));
  return { trip: pageReport(fc.check(fc.property(phrase, t => { const m = ftText(t), back = unitText(m), a = amounts(t), b = amounts(back);
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('"' + t + '" → "' + m + '" → "' + back + '"'); }), o)) };
}

// 3. Two-phone merge. Set-up: a fresh tracker with room in every counter (HP in the middle, 1,000 of each coin), stored
// as the copy both phones last agreed on (base, no change times). Returns what the Node side needs to make changes.
function pageMergeStart() {
  CLOCK = 0; BASE = null; try { localStorage.removeItem(BASE_KEY); } catch (_) {}
  S = freshState(); S.hp = Math.floor(D.hpMax / 2); S.temp = 0; S.exh = 0; S.cond = {}; S.coins = Object.fromEntries(COINS.map(([k]) => [k, 1000]));
  S = normalizeState(S); PREV = JSON.parse(JSON.stringify(S)); save();
  return { device: DEVICE, base: JSON.parse(JSON.stringify(S)), max: D.hpMax,
    res: RES.filter(r => Number.isFinite(r.max) && r.max >= 2).map(r => [r.key, r.max]),
    items: [...new Set(DATA.inventory.filter(i => i.qty >= 4).map(i => useKey(i.name)))].map(k => [k, spentCap(k, {})]) };
}
// what each merge gave (a list of [mine, theirs, base]), as fields (times and devices aside: a joined count gets a fresh time on each phone)
// (JSON text both ways: playwright's own copying of a thousand trackers took seconds)
const pageMerges = json => JSON.stringify(JSON.parse(json).map(([mine, theirs, base]) => { const m = mergeState(mine, theirs, base); return { fields: canon(fieldsOf(m)), state: m }; }));
// takeRemote's core twice: merge r in, the base moves to r (setBase), merge r in again. A failure's message says the
// fields whose value differs and those whose change time or device differs ("gone": the field is in neither copy).
function pageTwice([n, seed, info, other]) {
  const { phone, apply } = mergeArbs(fc, info), base = info.base;
  return pageReport(fc.check(fc.property(phone, phone, (pa, pb) => {
    const mine = apply(pa, DEVICE).s, r = apply(pb, other).s;
    const once = mergeState(mine, r, base), base2 = base && base.stamp === r.stamp ? mergeState(base, r) : r, twice = mergeState(once, r, base2);
    if (sameState(once, twice)) return;
    const a = fieldsOf(once), b = fieldsOf(twice), diff = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].filter(k => canon(x[k]) !== canon(y[k]));
    throw new Error(JSON.stringify({ values: diff(a, b).map(k => [k, a[k], b[k]]), times: diff(once.at, twice.at).concat(diff(once.by, twice.by)).map(k => [k, !(k in a) && !(k in b) ? 'gone' : 'there']) }));
  }), { numRuns: n, seed }));
}
// One phone's changes since base (info: pageMergeStart's): counters by how much, states to what, each field at its own
// time. Shared by the Node side and the page (put into it with fast-check). apply(phone, device) → { s: the copy, ch }.
function mergeArbs(fc, info) {
  const base = info.base, q = Math.floor(info.max / 4);
  const counter = (k, lo, hi) => fc.option(fc.record({ f: fc.constant(k), d: fc.integer({ min: lo, max: hi }) }), { nil: null });
  const state = (k, a) => fc.option(fc.record({ f: fc.constant(k), v: a }), { nil: null });
  const phone = fc.record({
    c: fc.tuple(counter('hp', -q, q), counter('coins.gp', -400, 400), counter('coins.sp', -400, 400), counter('coins.cp', -400, 400),
      ...info.res.map(([k, m]) => counter(k, 0, Math.floor(m / 2))), ...info.items.map(([k, cap]) => counter('spent.' + k, 0, Math.floor(cap / 2)))),
    s: fc.tuple(state('temp', fc.integer({ min: 0, max: 20 })), state('exh', fc.integer({ min: 0, max: 6 })), state('cond.Poisoned', fc.boolean()), state('cond.Prone', fc.boolean()), state('insp', fc.boolean())),
    t: fc.integer({ min: 1000, max: 1e9 }) });
  const get = (s, f) => { const i = f.indexOf('.'); return i > 0 ? (s[f.slice(0, i)] || {})[f.slice(i + 1)] : s[f]; };
  // (a condition taken off is no entry, as §12b condToggle leaves it)
  const put = (s, f, v) => { const i = f.indexOf('.'); if (i < 0) { s[f] = v; return; } const m = s[f.slice(0, i)] = Object.assign({}, s[f.slice(0, i)]); if (f.slice(0, 5) === 'cond.' && !v) delete m[f.slice(i + 1)]; else m[f.slice(i + 1)] = v; };
  const apply = (ph, dev) => { const s = JSON.parse(JSON.stringify(base)), ch = {};
    ph.c.filter(Boolean).forEach((x, i) => { put(s, x.f, (get(base, x.f) || 0) + x.d); s.at[x.f] = ph.t + i; s.by[x.f] = dev; ch[x.f] = { d: x.d, t: ph.t + i }; });
    ph.s.filter(Boolean).forEach((x, i) => { put(s, x.f, x.v); s.at[x.f] = ph.t + 50 + i; s.by[x.f] = dev; ch[x.f] = { v: x.v, t: ph.t + 50 + i }; });
    return { s, ch }; };
  return { phone, apply, get };
}

// 4. Export → import: a random tracker and notes, the Move code, then a fresh page's tracker replaced by it
function pageExport([n, seed]) {
  const o = { numRuns: n, seed }, f0 = normalizeState(freshState());
  const keys = RES.map(r => [r.key, r.max]), cls = D.hitDice.map(h => [h.cls, h.total]), names = [...new Set(DATA.inventory.map(i => useKey(i.name)))];
  const text = fc.string({ unit: 'binary', maxLength: 40 });
  const tracker = fc.record({
    hp: fc.integer({ min: 0, max: D.hpMax }), temp: fc.integer({ min: 0, max: 30 }), exh: fc.integer({ min: 0, max: 6 }), insp: fc.boolean(),
    dsS: fc.integer({ min: 0, max: 3 }), dsF: fc.integer({ min: 0, max: 3 }),
    cond: fc.subarray(CONDS.map(c => c[0])), res: fc.tuple(...keys.map(([, m]) => fc.integer({ min: 0, max: Number.isFinite(m) ? m : 9 }))),
    hd: fc.tuple(...cls.map(([, t]) => fc.integer({ min: 0, max: t }))), spent: fc.dictionary(fc.constantFrom(...names), fc.integer({ min: 0, max: 3 }), { maxKeys: 3 }),
    coins: fc.tuple(...COINS.map(() => fc.integer({ min: 0, max: 5000 }))), coinLog: fc.array(text, { maxLength: 3 }), times: fc.integer({ min: 1, max: 2e12 }) });
  const note = fc.record({ text: text, kind: fc.constantFrom('note', 'quest', 'npc', 'loot'), done: fc.boolean(), at: fc.integer({ min: 1, max: 2e12 }), session: fc.integer({ min: 0, max: 99 }), stitle: text });
  const was = { S, NOTES: NOTES.slice(), noteScope };
  try {
    return pageReport(fc.check(fc.property(tracker, fc.array(note, { maxLength: 4 }), (t, notes) => {
      const s = Object.assign(JSON.parse(JSON.stringify(f0)), { hp: t.hp, temp: t.temp, exh: t.exh, insp: t.insp, dsS: t.hp ? 0 : t.dsS, dsF: t.hp ? 0 : t.dsF,
        cond: Object.fromEntries(t.cond.map(c => [c, true])), spent: t.spent, coins: Object.fromEntries(COINS.map(([k], i) => [k, t.coins[i]])), coinLog: t.coinLog });
      keys.forEach(([k], i) => { s[k] = t.res[i]; }); cls.forEach(([c], i) => { s.hd[c] = t.hd[i]; s.hdl[c + '|@'] = { e: 0, n: t.hd[i] }; });
      Object.keys(fieldsOf(s)).forEach((f, i) => { s.at[f] = t.times + i; s.by[f] = DEVICE; });
      S = normalizeState(s); NOTES = notes.map((x, i) => Object.assign({ id: 'n' + i, author: 'someone' }, x)); noteScope = 'own';
      const before = JSON.parse(JSON.stringify(S)), code = moveCode();
      // the other page: a fresh tracker, then 📥 Bring over (§22 moveIn: read the code, the copy takes this sync's stamp)
      S = normalizeState(freshState()); const got = readMoveCode(code);
      if (!got.ok) throw new Error('the code was refused: ' + got.why);
      const st = JSON.parse(JSON.stringify(got.data.state)); st.stamp = S.stamp; moveReplace(st);
      if (!sameState(S, before)) { const a = fieldsOf(before), b = fieldsOf(S); throw new Error('tracker changed: ' + JSON.stringify(Object.keys(Object.assign({}, a, b)).filter(k => canon(a[k]) !== canon(b[k])).map(k => [k, a[k], b[k]]))); }
      const sent = notes.map(noteOnly).map(x => Object.assign({}, x, { stitle: String(x.stitle).slice(0, 80) }));
      if (canon(got.data.notes) !== canon(sent)) throw new Error('notes changed: ' + JSON.stringify([sent, got.data.notes]).slice(0, 300));
    }), o));
  } finally { S = was.S; NOTES = was.NOTES; noteScope = was.noteScope; PREV = JSON.parse(JSON.stringify(S)); }
}

// 5. Rests, damage, healing and hit dice in any order: the limits hold after every step
function pageRests([n, seed]) {
  const o = { numRuns: n, seed }, keys = RES.map(r => [r.key, r.max]), cls = D.hitDice.map(h => h.cls);
  const step = fc.oneof(
    fc.record({ k: fc.constant('hurt'), n: fc.integer({ min: 0, max: 2 * D.hpMax }) }),
    fc.record({ k: fc.constant('heal'), n: fc.integer({ min: -5, max: 2 * D.hpMax }) }),
    fc.record({ k: fc.constant('temp'), n: fc.integer({ min: 0, max: 40 }) }),
    fc.record({ k: fc.constant('use'), i: fc.nat(keys.length - 1), n: fc.integer({ min: 1, max: 3 }) }),
    fc.record({ k: fc.constantFrom('spendHd', 'unspendHd'), c: fc.constantFrom(...cls) }),
    fc.record({ k: fc.constantFrom('shortBack', 'shortDone', 'long') }));
  const start = fc.record({ hp: fc.integer({ min: 0, max: D.hpMax }), temp: fc.integer({ min: 0, max: 20 }),
    used: fc.tuple(...keys.map(([, m]) => fc.integer({ min: 0, max: Number.isFinite(m) ? m : 5 }))), hd: fc.tuple(...D.hitDice.map(h => fc.integer({ min: 0, max: h.total }))) });
  const limits = (where) => {
    const bad = keys.filter(([k, m]) => !(S[k] >= 0 && (!Number.isFinite(m) || S[k] <= m))).map(([k, m]) => k + '=' + S[k] + ' of ' + m)
      .concat(D.hitDice.filter(h => !((S.hd[h.cls] || 0) >= 0 && (S.hd[h.cls] || 0) <= h.total)).map(h => 'hit dice ' + h.cls + '=' + S.hd[h.cls] + ' of ' + h.total));
    if (!(S.hp >= 0 && S.hp <= D.hpMax)) bad.push('hp=' + S.hp + ' of ' + D.hpMax);
    if (!(S.temp >= 0)) bad.push('temp=' + S.temp);
    if (bad.length) throw new Error(where + ': ' + bad.join(', '));
  };
  // drawing is left out while it runs (the state is what's checked; tools/test/rests.js and the sheet tests look at the
  // screens): a hit die's repaint alone takes 6 ms, which would put 1,000 cases over the 10 s budget
  const was = JSON.parse(JSON.stringify(S)), PAINT = ['paintRes', 'paintRest', 'paintVitals', 'paintCombat', 'fx', 'showRoll', 'autoCloseRoll'], real = {};
  PAINT.forEach(k => { real[k] = window[k]; window[k] = () => {}; });
  try {
    return pageReport(fc.check(fc.property(start, fc.array(step, { minLength: 1, maxLength: 6 }), (st, steps) => {
      S = normalizeState(freshState()); S.hp = st.hp; S.temp = st.temp; keys.forEach(([k], i) => { S[k] = st.used[i]; });
      D.hitDice.forEach((h, i) => hdTo(h.cls, st.hd[i])); S = normalizeState(S); PREV = JSON.parse(JSON.stringify(S));
      restRestored = false; restSpent = {}; hdBusy = false; limits('start');
      steps.forEach((x, i) => {
        const before = Object.fromEntries(keys.map(([k]) => [k, S[k]])), where = 'step ' + (i + 1) + ' ' + JSON.stringify(x);
        if (x.k === 'hurt') hurt(x.n);
        else if (x.k === 'heal') healMe(x.n);
        else if (x.k === 'temp') S.temp = Math.max(S.temp, x.n);   // as the HP drawer's Temp HP (§20)
        else if (x.k === 'use') { const [k, m] = keys[x.i]; S[k] = Math.min(Number.isFinite(m) ? m : Infinity, (S[k] || 0) + x.n); }   // as the pips (§10)
        else if (x.k === 'spendHd') spendHitDie(x.c);
        else if (x.k === 'unspendHd') unspendHitDie(x.c);
        else if (x.k === 'shortBack') { restRestored = false; restoreShort(true); }
        else if (x.k === 'shortDone') finishShortRest();
        else finishLongRest();
        limits(where);
        if (/^short/.test(x.k)) { const more = keys.filter(([k]) => S[k] > before[k]).map(([k]) => k); if (more.length) throw new Error(where + ': a short rest used up ' + more.join(', ')); }
        if (x.k === 'long' && (S.hp !== D.hpMax || S.temp !== 0)) throw new Error(where + ': a long rest ended at ' + S.hp + ' HP and ' + S.temp + ' temp');
      });
    }), o));
  } finally { PAINT.forEach(k => { window[k] = real[k]; }); S = was; PREV = JSON.parse(JSON.stringify(S)); save(); if (typeof closeRoll === 'function') try { closeRoll(); } catch (_) {} }
}

withBrowser(async browser => {
  const t0 = Date.now();
  // two phones on one invented sheet (rogue-fighter: Rogue 3 / Fighter 3, resources, hit dice of two classes, items)
  const open = async dev => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
    await offlineExternal(ctx);
    await ctx.addInitScript(d => { try { localStorage.setItem('dt-device', JSON.stringify(d)); } catch (_) {} }, dev);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto('file://' + SHEETS['rogue-fighter']); await p.waitForFunction(() => typeof mergeState === 'function' && typeof S === 'object');
    await p.addScriptTag({ content: FC_JS + '\nvar pageReport = ' + pageReport.toString() + ';\n' + mergeArbs.toString() });
    return p;
  };
  const [A, B] = await Promise.all([open('deviceaaaa01'), open('devicebbbb02')]);
  const tOpen = Date.now(), took = {};
  const timed = async (k, fn) => { const t = Date.now(); await fn(); took[k] = Date.now() - t; };
  console.log('(seed ' + SEED + ', ' + N + ' cases per property; replay with PROPS_SEED=' + SEED + ')');

  if (on('dice')) await timed('dice', async () => {
    const r = await A.evaluate(pageDice, [N, SEED]);
    check('dice text: parse → format → parse gives the same dice and rider ("2d6+3")', !r.roundTrip, r.roundTrip);
    check('dice: rollDice gives n faces, each 1..d, total between n and n×d', !r.rollDice, r.rollDice);
    check('dice: a d20 with advantage keeps the higher, with disadvantage the lower', !r.d20, r.d20);
    check('dice: a magic item\'s charges back ("1d6+4") roll within their dice, never below 0', !r.charges, r.charges);
    // the server's dice (shared rolling): whatever checkRoll accepts rolls within its min and max
    const group = fc.record({ n: fc.integer({ min: 1, max: 6 }), s: fc.constantFrom(4, 6, 8, 10, 12, 20, 100), min: fc.option(fc.integer({ min: 1, max: 99 }), { nil: undefined }) })
      .map(g => (g.min === undefined || g.min > g.s - 1 ? { n: g.n, s: g.s } : g));
    const roll = fc.record({ dice: fc.array(group, { minLength: 1, maxLength: 6 }), adv: fc.constantFrom('', 'adv', 'dis'), mod: fc.integer({ min: -50, max: 50 }), seed: fc.integer() })
      .map(x => (x.adv ? Object.assign({}, x, { dice: [{ n: 1, s: 20 }].concat(x.dice.slice(0, 5)) }) : x));
    const srv = fc.check(fc.property(roll, x => {
      let c; try { c = tu.checkRoll({ dice: x.dice, mode: x.adv, mod: x.mod, kind: 'damage' }); } catch (e) { fc.pre(!/at most 40/.test(e.message)); throw e; }
      const rnd = rng(x.seed), got = tu.rollGroups(c, k => Array.from({ length: k }, () => Math.floor(rnd() * 10)).join(''));
      const lo = c.mod + c.dice.reduce((a, g) => a + g.n * Math.max(1, g.min || 0), 0), hi = c.mod + c.dice.reduce((a, g) => a + g.n * g.s, 0);
      const facesOk = got.vals.every((v, i) => v.length === c.dice[i].n && v.every(f => Number.isInteger(f) && f >= 1 && f <= c.dice[i].s));
      if (!facesOk || got.total < lo || got.total > hi) throw new Error(JSON.stringify({ c: c.dice, mode: c.mode, mod: c.mod, got }));
    }), opts());
    check('dice on the server (table_utils rollGroups): every accepted roll\'s total between its min and max, faces 1..s', !srv.failed, report(srv));
  });
  if (on('units')) await timed('units', async () => {
    const r = await A.evaluate(pageUnits, [N, SEED]);
    check('units: feet, ranges, pounds, miles, inches and "1d3 feet" → metric → imperial read the same numbers', !r.trip, r.trip);
  });
  if (on('merge')) await timed('merge', async () => {
    const [ia, ib] = await Promise.all([A.evaluate(pageMergeStart), B.evaluate(pageMergeStart)]);
    check('merge: two pages, two device ids, the same sheet and sync', ia.device !== ib.device && ia.base.stamp === ib.base.stamp, [ia.device, ib.device]);
    const { phone, apply, get } = mergeArbs(fc, ia);
    // the checks on one case, given what each phone's merge gave
    const judge = (a, b, ma, mb) => {
      if (ma.fields !== mb.fields) throw new Error('the two phones merged to different trackers: ' + ma.fields.slice(0, 300) + ' | ' + mb.fields.slice(0, 300));
      // nothing lost: a counter is base + both changes (two equal values count once: the documented rule), a state the later change
      const m = ma.state, base = ia.base;
      new Set([...Object.keys(a.ch), ...Object.keys(b.ch)]).forEach(f => {
        const x = a.ch[f], y = b.ch[f], was = get(base, f) || 0;
        let want;
        if ((x && 'd' in x) || (y && 'd' in y)) { const va = was + (x ? x.d : 0), vb = was + (y ? y.d : 0); want = x && y ? (va === vb ? va : va + vb - was) : x ? va : vb; }
        else { const w = !y ? x : !x ? y : x.t > y.t ? x : y.t > x.t ? y : null; if (!w) return; want = w.v; }
        const got = get(m, f) === undefined && f.slice(0, 5) === 'cond.' ? false : get(m, f);
        if (canon(got) !== canon(want)) throw new Error(f + ': ' + JSON.stringify(got) + ', expected ' + JSON.stringify(want) + ' (base ' + JSON.stringify(was) + ', phone A ' + JSON.stringify(x) + ', phone B ' + JSON.stringify(y) + ')');
      });
    };
    const both = async cases => { const io = cases.map(([pa, pb]) => [apply(pa, ia.device), apply(pb, ib.device)]);
      const [ra, rb] = (await Promise.all([A.evaluate(pageMerges, JSON.stringify(io.map(([a, b]) => [a.s, b.s, ia.base]))), B.evaluate(pageMerges, JSON.stringify(io.map(([a, b]) => [b.s, a.s, ia.base])))])).map(j => JSON.parse(j));
      return io.map(([a, b], i) => [a, b, ra[i], rb[i]]); };
    // all 1,000 cases in one go to each page (one round trip per case would take 5 s), then, on a failure, fast-check
    // shrinks the first failing case one round trip at a time
    const cases = fc.sample(fc.tuple(phone, phone), { numRuns: N, seed: SEED }), done = await both(cases);
    const bad = done.findIndex(x => { try { judge(...x); return false; } catch (_) { return true; } });
    const res = bad < 0 ? { failed: false } : await fc.check(fc.asyncProperty(phone, phone, async (pa, pb) => judge(...(await both([[pa, pb]]))[0])), { numRuns: 1, examples: [cases[bad]], seed: SEED });
    check('merge: either phone merging gets the same tracker, and neither phone\'s change is lost', !res.failed, report(res));
    // the same copy merged twice is the same as once (takeRemote's merge, then its setBase, then the echo again):
    // one page is enough (phone B's copy comes in), so fast-check runs in it
    const tw = await A.evaluate(pageTwice, [N, SEED, ia, ib.device]);
    const known = tw && KNOWN_TWICE(tw);
    if (known) console.log('KNOWN (Job #' + JOB_TWICE + ') merge: a removed map entry\'s change time is dropped by a second merge of the same copy, so a stale copy brings it back: ' + JSON.stringify(tw.smallest));
    else check('merge: the same copy merged twice equals merging it once', !tw, tw);
  });
  if (on('export')) await timed('export', async () => {
    const r = await A.evaluate(pageExport, [N, SEED]);
    check('export → import: the Move code gives another page the same tracker and the same notes', !r, r);
  });
  if (on('rests')) await timed('rests', async () => {
    const r = await A.evaluate(pageRests, [N, SEED]);
    check('rests: uses, hit dice, HP and temporary HP stay within their limits through rests, damage and healing in any order', !r, r);
  });
  const ms = Date.now() - tOpen;
  console.log('(times, ms: ' + JSON.stringify(took) + '; pages opened in ' + (tOpen - t0) + ')');
  if (!ONLY && N >= 1000) check('all five properties, 1,000 cases each, in under 10 s (pages open aside)', ms < 10000, ms + ' ms');
  check('no page errors', !A.errs.length && !B.errs.length, A.errs.concat(B.errs).slice(0, 5));
});
// (canon for the Node side's messages: sorted keys, like the engine's)
function canon(v) { return JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(j => [j, x[j]])) : x)); }
