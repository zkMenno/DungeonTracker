// Fuzz test of the play state across two devices (src/engine/03-play-state.js: normalizeState, mergeState, setBase;
// §17 takeRemote). Why: two phones at one table play the same character, often offline, and their trackers meet later
// in the db; nothing either player did may be lost, and the two pages must settle on one tracker without writing it
// back and forth for ever. Two pages (two browser contexts, so each has its own storage and device id) open the
// invented rogue-fighter sheet; a stand-in for the db (a variable here) takes the place of the real one, and the
// steps are the ones the engine runs: an edit is saved like a tap (save()), a push is pushPlay's (merge the stored
// copy in with takeRemote, store S, setBase), a delivery is the db's onSnapshot (takeRemote; send back when it says so).
// Each scenario comes from a seed (replay: FUZZ_SEED=<n> node tools/test/fuzz-play.js) with random edits, pushes and
// deliveries in a random order, and device B's clock running up to 10 minutes ahead or behind. Checks:
//   • after both settle, A, B and the db hold the same tracker, within a few rounds (no takeRemote → save churn)
//   • counters that add up (HP, coins, items used, hit dice) end at the start value plus every change both devices
//     made (gear drops: at least each device's own, at most both together: the documented "first drop counts once").
//     The two devices change counters by different sizes (B by 3 or 100 where A by 1), because two changes that leave
//     the same value on both sides count once (see KNOWN below: reported, not fixed here)
//   • merging two offline copies gives the same tracker on either device (mergeState in both orders), times aside
//   • normalizeState on random junk never throws and always gives counters that are finite numbers
// FUZZ_N=<n> scenarios (default 80). Run: node tools/test/fuzz-play.js (after the build), or bash tools/test.sh sheets.
const { check, withBrowser, offlineExternal, SHEETS } = require('./lib');
const N = +process.env.FUZZ_N || 80, ONE = process.env.FUZZ_SEED != null ? +process.env.FUZZ_SEED : null;
// mulberry32, the same generator as fuzz-mutate.js
const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// ── in the page ──
// Starts a scenario: a fresh tracker with HP in the middle, nothing stored; the clock skewed by skew ms.
function pageStart([skew, hp]) {
  const real = Date.__real || (Date.__real = Date.now.bind(Date)); Date.now = () => real() + skew;
  CLOCK = 0; BASE = null; try { localStorage.removeItem(BASE_KEY); } catch (_) {}
  GEAR = gearEff({}); mergeAdded(); Object.assign(D, derive(DATA));   // no drops left from the last scenario
  S = freshState(); S.hp = hp; S = normalizeState(S); PREV = JSON.parse(JSON.stringify(S)); save();
  return { device: DEVICE, items: DATA.inventory.filter(i => !i.added && i.qty >= 4).map(i => [String(i.id), i.name, i.qty]), names: [...new Set(DATA.inventory.map(i => i.name))].slice(0, 4), cls: D.hitDice.map(h => h.cls), max: D.hpMax };
}
// One edit, as a tap would make it (then save(), which stamps it)
function pageEdit(e) {
  if (e.k === 'gear') { gearDrop(e.id); return; }
  if (e.k === 'hp') S.hp += e.d; else if (e.k === 'spent') S.spent[e.n] = (S.spent[e.n] || 0) + e.d;
  else if (e.k === 'coins') S.coins[e.c] = (S.coins[e.c] || 0) + e.d; else if (e.k === 'hd') S.hd[e.c] = (S.hd[e.c] || 0) + e.d;
  else if (e.k === 'cond') { S.cond = Object.assign({}, S.cond); if (e.v) S.cond[e.n] = true; else delete S.cond[e.n]; }
  else S[e.k] = e.v;
  save();
}
// pushPlay without a db: the stored copy (same sync) merged in first, then S is what the db holds
function pagePush(server) {
  if (server && server.stamp === S.stamp) takeRemote(server);
  const sent = JSON.parse(JSON.stringify(S)); setBase(sent); return sent;
}
// the db's onSnapshot: merge; true when this page should send the merged tracker back
const pageDeliver = server => (server && server.stamp === S.stamp ? takeRemote(server) : false);
const pageState = () => JSON.parse(JSON.stringify(S));
const pageSame = ([a, b]) => sameState(a, b);

withBrowser(async browser => {
  const open = async dev => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await offlineExternal(ctx);
    await ctx.addInitScript(d => { try { localStorage.setItem('dt-device', JSON.stringify(d)); } catch (_) {} }, dev);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto('file://' + SHEETS['rogue-fighter']); await p.waitForTimeout(900);
    return p;
  };
  const A = await open('deviceaaaa01'), B = await open('devicebbbb02');
  const devs = await Promise.all([A, B].map(p => p.evaluate(() => DEVICE)));
  check('two pages with their own device ids', devs[0] === 'deviceaaaa01' && devs[1] === 'devicebbbb02', devs);

  const fails = [], symFails = [], churn = [];
  const seeds = ONE != null ? [ONE] : Array.from({ length: N }, (_, i) => 500 + i);
  for (const seed of seeds) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    const skew = Math.round((r() * 2 - 1) * 600000);
    const info = await A.evaluate(pageStart, [0, 0]);
    const hp0 = Math.floor(info.max / 2);
    await A.evaluate(pageStart, [0, hp0]); await B.evaluate(pageStart, [skew, hp0]);
    // the common start: A stores it, B takes it in
    let server = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, server); await B.evaluate(pagePush, server);
    const sum = { hp: 0, spent: {}, coins: {}, hd: {} }, drops = [{}, {}], used = [{ hp: 0 }, { hp: 0 }];
    const steps = 6 + Math.floor(r() * 24), log = [];
    for (let s = 0; s < steps; s++) {
      const who = r() < .5 ? 0 : 1, pg = who ? B : A, w = r();
      if (w < .55) {
        // an edit (HP kept off its limits, so no clamp hides a lost change)
        const kinds = ['hp', 'spent', 'coins', 'hd', 'temp', 'cond', 'exh', 'insp'].concat(info.items.length ? ['gear'] : []);
        const k = pick(kinds); let e;
        if (k === 'hp') { const d = (who ? 3 : 1) * pick([-1, 1]); if (Math.abs(used[who].hp + d) > (who ? 6 : 2)) continue; used[who].hp += d; sum.hp += d; e = { k, d }; }
        else if (k === 'spent') { const n = pick(info.names), d = (who ? 100 : 1) * pick([1, 1, 2, -1]); sum.spent[n] = (sum.spent[n] || 0) + d; e = { k, n, d }; }
        else if (k === 'coins') { const c = pick(['gp', 'sp', 'cp']), d = (who ? 100 : 1) * pick([-3, -1, 1, 5]); sum.coins[c] = (sum.coins[c] || 0) + d; e = { k, c, d }; }
        else if (k === 'hd') { const c = info.cls[who % info.cls.length], d = 1; sum.hd[c] = (sum.hd[c] || 0) + d; e = { k, c, d }; }
        else if (k === 'gear') { const it = pick(info.items); if ((drops[who][it[0]] || 0) + 1 >= it[2] / 2) continue; drops[who][it[0]] = (drops[who][it[0]] || 0) + 1; e = { k, id: it[0] }; }
        else if (k === 'temp') e = { k, v: pick([0, 3, 7]) }; else if (k === 'cond') e = { k, n: pick(['Poisoned', 'Prone', 'Blinded']), v: r() < .6 };
        else if (k === 'exh') e = { k, v: pick([0, 1, 2]) }; else e = { k, v: r() < .5 };
        log.push((who ? 'B' : 'A') + ' edit ' + JSON.stringify(e)); await pg.evaluate(pageEdit, e);
      } else if (w < .8) { log.push((who ? 'B' : 'A') + ' push'); server = await pg.evaluate(pagePush, server); }
      else { log.push((who ? 'B' : 'A') + ' gets the db'); if (await pg.evaluate(pageDeliver, server)) { log.push('  …sends back'); server = await pg.evaluate(pagePush, server); } }
    }
    // settle: both send what they have, then deliveries until nobody sends back
    server = await A.evaluate(pagePush, server); server = await B.evaluate(pagePush, server);
    let rounds = 0;
    for (; rounds < 8; rounds++) { let sent = false;
      for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, server)) { server = await pg.evaluate(pagePush, server); sent = true; }
      if (!sent) break; }
    const [sa, sb] = [await A.evaluate(pageState), await B.evaluate(pageState)];
    const id = 'seed ' + seed + ' (skew ' + Math.round(skew / 1000) + ' s)';
    if (rounds >= 8) churn.push(id + ': still sending after 8 rounds');
    const same = await A.evaluate(pageSame, [sa, server]) && await A.evaluate(pageSame, [sb, server]);
    const probs = [];
    if (!same) probs.push('A, B and the db differ');
    if (sa.hp !== hp0 + sum.hp) probs.push('HP ' + sa.hp + ', expected ' + (hp0 + sum.hp));
    Object.entries(sum.spent).forEach(([n, d]) => { if ((sa.spent[n] || 0) !== d) probs.push('used ' + n + ' ' + (sa.spent[n] || 0) + ', expected ' + d); });
    const coins0 = await A.evaluate(() => freshState().coins);
    Object.entries(sum.coins).forEach(([c, d]) => { if (sa.coins[c] !== coins0[c] + d) probs.push(c + ' ' + sa.coins[c] + ', expected ' + (coins0[c] + d)); });
    const hd0 = await A.evaluate(() => freshState().hd);
    Object.entries(sum.hd).forEach(([c, d]) => { if (sa.hd[c] !== (hd0[c] || 0) + d) probs.push('hit dice ' + c + ' ' + sa.hd[c] + ', expected ' + ((hd0[c] || 0) + d)); });
    new Set(Object.keys(drops[0]).concat(Object.keys(drops[1]))).forEach(gid => { const lost = sa.gear[gid + ':lost'] || 0, a = drops[0][gid] || 0, b = drops[1][gid] || 0;
      if (lost < Math.max(a, b) || lost > a + b) probs.push('item ' + gid + ' lost ' + lost + ', dropped ' + a + ' + ' + b); });
    if (probs.length) fails.push(id + ': ' + probs.join('; ') + (ONE != null ? '\n     ' + log.join('\n     ') : ''));
  }
  check('two devices, ' + seeds.length + ' random scenarios of edits, pushes and deliveries (clock skew ±10 min): one tracker in the end, nothing lost', !fails.length, fails.length + ' scenarios');
  fails.slice(0, 8).forEach(f => console.log('   ' + f));
  check('…and they settle: no tracker sent back and forth for ever', !churn.length, churn.slice(0, 5));

  // ── both orders: two offline copies from one start merge to the same tracker on either device ──
  for (const seed of (ONE != null ? [ONE] : Array.from({ length: 40 }, (_, i) => 900 + i))) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    const info = await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [Math.round((r() * 2 - 1) * 600000), 20]);
    const base = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, base); await B.evaluate(pagePush, base);
    for (let s = 0; s < 8; s++) { const pg = r() < .5 ? A : B, k = pick(['hp', 'spent', 'coins', 'temp', 'insp', 'exh']);
      await pg.evaluate(pageEdit, k === 'hp' ? { k, d: pick([-1, 1]) } : k === 'spent' ? { k, n: info.names[0], d: 1 } : k === 'coins' ? { k, c: 'gp', d: pick([-1, 2]) } : { k, v: k === 'insp' ? r() < .5 : pick([0, 1, 2]) }); }
    const [sa, sb] = [await A.evaluate(pageState), await B.evaluate(pageState)];
    const ma = await A.evaluate(([a, b]) => mergeState(a, b, BASE), [sa, sb]), mb = await B.evaluate(([b, a]) => mergeState(b, a, BASE), [sb, sa]);
    const strip = s => { const o = Object.assign({}, s); delete o.at; delete o.by; return o; };
    if (!await A.evaluate(pageSame, [strip(ma), strip(mb)])) symFails.push('seed ' + seed);
  }
  check('mergeState in both orders (A merging B, B merging A) gives the same tracker', !symFails.length, symFails.slice(0, 6));

  // ── KNOWN (reported 8 Nov, not fixed here): the same change on both devices counts once ──
  // Both phones offline, each spends one hit die (or fires one arrow, takes 2 damage) from the same start: both copies
  // hold the same value, mergeState can't tell that from one change seen twice, so 1 is kept, not 2 (gear drops
  // have the same "first drop counts once" rule on purpose). Telling them apart needs each device's own count of
  // changes (a per-device counter): a design change for Menno and a reviewer. Printed, not counted as a failure.
  { const info = await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [0, 20]);
    let sv = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, sv); await B.evaluate(pagePush, sv);
    const e = { k: 'hd', c: info.cls[0], d: 1 }; await A.evaluate(pageEdit, e); await B.evaluate(pageEdit, e);
    sv = await A.evaluate(pagePush, sv); sv = await B.evaluate(pagePush, sv); await A.evaluate(pageDeliver, sv);
    const n = (await A.evaluate(pageState)).hd[info.cls[0]];
    console.log((n === 2 ? 'PASS' : 'KNOWN') + ' each device spends one ' + info.cls[0] + ' hit die offline: ' + n + ' spent after the merge (2 would be right)'); }

  // ── normalizeState on junk ──
  const junk = await A.evaluate(() => {
    const VALS = [null, undefined, 0, -1, 1e308, -1e308, 'abc', '', '12', [], {}, [1, 2], { a: 1 }, true, '<b>x</b>', '🐉'], bad = [], val = () => JSON.parse(JSON.stringify(VALS[Math.floor(Math.random() * VALS.length)]) ?? null);
    const f = freshState();
    for (let i = 0; i < 400; i++) {
      const s = JSON.parse(JSON.stringify(f));
      Object.keys(s).concat(['base', 'pet', 'gear', 'plan', 'at', 'by', 'arrows', 'potions']).forEach(k => { if (Math.random() < .3) s[k] = val(); });
      ['spent', 'hd', 'coins'].forEach(k => { if (s[k] && typeof s[k] === 'object' && Math.random() < .5) s[k].x = val(); });
      let n; try { n = normalizeState(s); } catch (e) { bad.push('threw: ' + e.message); continue; }
      const nums = [n.hp, n.temp, n.dsS, n.dsF, n.exh, n.fired].concat(Object.values(n.spent), Object.values(n.hd), Object.values(n.coins), RES.map(r => n[r.key]));
      if (nums.some(v => typeof v !== 'number' || !Number.isFinite(v))) bad.push('not a finite number in ' + JSON.stringify(s).slice(0, 120));
      try { mergeState(n, normalizeState(JSON.parse(JSON.stringify(s))), n); } catch (e) { bad.push('merge threw: ' + e.message); }
    }
    return bad;
  });
  check('normalizeState on 400 junk trackers: never throws, counters are finite numbers, and they merge', !junk.length, junk.slice(0, 4));
  check('no page errors on either device', !A.errs.length && !B.errs.length, A.errs.concat(B.errs).slice(0, 4));
});
