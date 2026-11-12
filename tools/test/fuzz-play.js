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
//     The two devices change most counters by different sizes (B by 3 or 100 where A by 1), because two changes that
//     leave the same value on both sides count once; hit dice don't: they have their own ledger (§3 S.hdl), so both
//     devices spend one die at a time on the same classes
//   • hit dice by hand: one each offline counts twice, a long rest on one phone beats the other's older spend, records
//     from before the ledger load and merge (and, with OLD_DIST set to an older build's dist/claude, the older engine
//     itself takes a tracker with the ledger and its spend comes through)
//   • merging two offline copies gives the same tracker on either device (mergeState in both orders), times aside
//   • added items (§2 S.addm, 10 Nov): add, ×, equip and Clear on both phones; an item added survives unless it was
//     removed, one removed never comes back unless the other phone changed it (newest change wins), nothing appears
//     that nobody added; Move replaces the added items (what it doesn't bring gets a tombstone); and a third actor,
//     an older page (it knows only S.added: the whole list, newest wins; addm carried as one plain field, its entries'
//     change times dropped): everything settles with no write loop, no new page's item is lost (the older page's ×
//     isn't taken over, so its removals may come back: counted), nothing removed on a new page comes back
//   • normalizeState on random junk never throws and always gives counters that are finite numbers
// FUZZ_N=<n> scenarios (default 80). Run: node tools/test/fuzz-play.js (after the build), or bash tools/test.sh sheets.
const { check, withBrowser, offlineExternal, SHEETS } = require('./lib');
const N = +process.env.FUZZ_N || 80, ONE = process.env.FUZZ_SEED != null ? +process.env.FUZZ_SEED : null;
// mulberry32, the same generator as fuzz-mutate.js
const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// ── in the page ──
// Starts a scenario: a fresh tracker with HP in the middle, nothing stored; the clock skewed by skew ms. stock: how many
// of every item and coin the invented sheet holds (default 1e6; null: the fixture's own). Since #85 a merged count stops
// at what the sheet has (coins at 0, uses at the item's quantity, resources at their max), so the random scenarios,
// whose second phone spends in hundreds to tell the two phones apart, get a stock they can't run through.
function pageStart([skew, hp, stock = 1e6]) {
  const real = Date.__real || (Date.__real = Date.now.bind(Date)); Date.now = () => real() + skew;
  CLOCK = 0; BASE = null; try { localStorage.removeItem(BASE_KEY); } catch (_) {}
  const st = window.__stock || (window.__stock = { inv: DDB_INV.map(i => i.qty), cur: Object.assign({}, DATA.currency || {}) });
  DDB_INV.forEach((i, x) => { i.qty = stock == null ? st.inv[x] : Math.max(st.inv[x] || 0, stock); });
  DATA.currency = stock == null ? Object.assign({}, st.cur) : Object.fromEntries(COINS.map(([k]) => [k, stock]));
  GEAR = gearEff({}); ADDED = []; mergeAdded(); Object.assign(D, derive(DATA));   // no drops or added items left from the last scenario
  S = freshState(); S.addm = {}; S.added = []; S.hp = hp; S = normalizeState(S); PREV = JSON.parse(JSON.stringify(S)); save();
  return { device: DEVICE, items: DATA.inventory.filter(i => !i.added && i.qty >= 4).map(i => [String(i.id), i.name, i.qty]), names: [...new Set(DATA.inventory.map(i => i.name))].slice(0, 4), cls: D.hitDice.map(h => h.cls), dice: D.hitDice.map(h => h.total), max: D.hpMax };
}
// One edit, as a tap would make it (then save(), which stamps it). Returns the added items' ids it touched.
function pageEdit(e) {
  if (e.k === 'gear') { gearDrop(e.id); return []; }
  // added items, as ➕ Add item, the equip toggle, × and Clear make them (§11 stowItem / addSet, §20)
  if (e.k === 'add') { stowItem({ n: e.n, k: 'gear' }, null, 1, false); save(); addedChanged(); return ADDED.filter(a => a.inv.name === e.n).map(a => a.inv.id); }
  if (e.k === 'del' || e.k === 'eq') { const x = ADDED[e.i % Math.max(1, ADDED.length)]; if (!x) return [];
    addSet({ [x.inv.id]: e.k === 'del' ? null : Object.assign({}, x, { inv: Object.assign({}, x.inv, { equipped: !x.inv.equipped }) }) }); save(); addedChanged(); return [x.inv.id]; }
  if (e.k === 'clear') { S.base = snapshotBase(); S.baseAt = Date.now(); const ch = {}; ADDED.forEach(x => { if (!x.entered) ch[x.inv.id] = Object.assign({}, x, { entered: true }); });
    addSet(ch); ADDED = addRows(S.addm); save(); return Object.keys(ch); }
  if (e.k === 'hp') S.hp += e.d; else if (e.k === 'spent') S.spent[e.n] = (S.spent[e.n] || 0) + e.d;
  else if (e.k === 'coins') S.coins[e.c] = (S.coins[e.c] || 0) + e.d; else if (e.k === 'hd') hdTo(e.c, (S.hd[e.c] || 0) + e.d);   // as spendHitDie (§18)
  else if (e.k === 'res') S[e.key] = (S[e.key] || 0) + e.d;   // a resource use (Rage, Second Wind…), as the pips do
  else if (e.k === 'rest') hdRest(hdLongBack());   // a long rest's hit dice, as finishLongRest (§18)
  else if (e.k === 'cond') { S.cond = Object.assign({}, S.cond); if (e.v) S.cond[e.n] = true; else delete S.cond[e.n]; }
  else S[e.k] = e.v;
  save(); return [];
}
// 📥 Bring over (§22 moveIn without its windows): the stored copy taken in first, then the tracker st replaces this one
function pageMove([server, st]) {
  if (server && server.stamp === S.stamp) takeRemote(server);
  st = JSON.parse(JSON.stringify(st)); st.stamp = S.stamp; moveReplace(st); save(); addedChanged(); return JSON.parse(JSON.stringify(S));
}
// the live added items' ids of a tracker, and whether its mirror S.added is what its addm says
const pageLive = s => ({ ids: Object.keys(s.addm || {}).filter(id => s.addm[id] && s.addm[id].inv).sort(), mirror: canon(addRows(addClean(s.addm), true)) === canon(s.added) });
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

  const fails = [], symFails = [], churn = [], addStats = { n: 0, del: 0 };
  const seeds = ONE != null ? [ONE] : Array.from({ length: N }, (_, i) => 500 + i);
  for (const seed of seeds) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    const skew = Math.round((r() * 2 - 1) * 600000);
    const info = await A.evaluate(pageStart, [0, 0]);
    const hp0 = Math.floor(info.max / 2);
    await A.evaluate(pageStart, [0, hp0]); await B.evaluate(pageStart, [skew, hp0]);
    // the common start: A stores it, B takes it in
    let server = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, server); await B.evaluate(pagePush, server);
    const sum = { hp: 0, spent: {}, coins: {}, hd: {} }, drops = [{}, {}], used = [{ hp: 0 }, { hp: 0 }], hd0 = await A.evaluate(() => freshState().hd);
    const steps = 6 + Math.floor(r() * 24), log = [], added = {}, removed = {}, touched = {};
    for (let s = 0; s < steps; s++) {
      const who = r() < .5 ? 0 : 1, pg = who ? B : A, w = r();
      if (w < .55) {
        // an edit (HP kept off its limits, so no clamp hides a lost change)
        const kinds = ['hp', 'spent', 'coins', 'hd', 'temp', 'cond', 'exh', 'insp', 'add', 'add', 'del', 'eq', 'clear'].concat(info.items.length ? ['gear'] : []);
        const k = pick(kinds); let e;
        if (k === 'hp') { const d = (who ? 3 : 1) * pick([-1, 1]); if (Math.abs(used[who].hp + d) > (who ? 6 : 2)) continue; used[who].hp += d; sum.hp += d; e = { k, d }; }
        else if (k === 'spent') { const n = pick(info.names), d = (who ? 100 : 1) * pick([1, 1, 2, -1]); sum.spent[n] = (sum.spent[n] || 0) + d; e = { k, n, d }; }
        else if (k === 'coins') { const c = pick(['gp', 'sp', 'cp']), d = (who ? 100 : 1) * pick([-3, -1, 1, 5]); sum.coins[c] = (sum.coins[c] || 0) + d; e = { k, c, d }; }
        // (hit dice: both devices on the same classes, one die at a time, the same change on both sides included: the
        // ledger, §3 hdl; kept under the class's dice so no clamp hides a lost spend)
        else if (k === 'hd') { const j = Math.floor(r() * info.cls.length), c = info.cls[j], d = 1; if ((hd0[c] || 0) + (sum.hd[c] || 0) + d > info.dice[j]) continue; sum.hd[c] = (sum.hd[c] || 0) + d; e = { k, c, d }; }
        else if (k === 'gear') { const it = pick(info.items); if ((drops[who][it[0]] || 0) + 1 >= it[2] / 2) continue; drops[who][it[0]] = (drops[who][it[0]] || 0) + 1; e = { k, id: it[0] }; }
        else if (k === 'temp') e = { k, v: pick([0, 3, 7]) }; else if (k === 'cond') e = { k, n: pick(['Poisoned', 'Prone', 'Blinded']), v: r() < .6 };
        else if (k === 'exh') e = { k, v: pick([0, 1, 2]) };
        else if (k === 'add') e = { k, n: 'Fuzz Thing ' + seed + '-' + s };
        else if (k === 'del' || k === 'eq') e = { k, i: Math.floor(r() * 40) }; else if (k === 'clear') e = { k }; else e = { k, v: r() < .5 };
        log.push((who ? 'B' : 'A') + ' edit ' + JSON.stringify(e));
        const ids = await pg.evaluate(pageEdit, e);
        if (k === 'add') ids.forEach(id => { added[id] = who; });
        else if (k === 'del') ids.forEach(id => { removed[id] = who; });
        else ids.forEach(id => { (touched[id] = touched[id] || new Set()).add(who); });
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
    Object.entries(sum.hd).forEach(([c, d]) => { if (sa.hd[c] !== (hd0[c] || 0) + d) probs.push('hit dice ' + c + ' ' + sa.hd[c] + ', expected ' + ((hd0[c] || 0) + d)); });
    new Set(Object.keys(drops[0]).concat(Object.keys(drops[1]))).forEach(gid => { const lost = sa.gear[gid + ':lost'] || 0, a = drops[0][gid] || 0, b = drops[1][gid] || 0;
      if (lost < Math.max(a, b) || lost > a + b) probs.push('item ' + gid + ' lost ' + lost + ', dropped ' + a + ' + ' + b); });
    // added items: kept unless removed; removed stays removed unless the other phone changed it (newest change wins)
    const live = await A.evaluate(pageLive, sa), liveSet = new Set(live.ids);
    Object.keys(added).forEach(id => { if (!(id in removed) && !liveSet.has(id)) probs.push('added item ' + id + ' lost'); });
    Object.keys(removed).forEach(id => { const t = touched[id]; if (liveSet.has(id) && !(t && [...t].some(w => w !== removed[id]))) probs.push('removed item ' + id + ' came back'); });
    live.ids.forEach(id => { if (!(id in added)) probs.push('item ' + id + ' nobody added'); });
    if (!live.mirror) probs.push('S.added isn\'t the mirror of S.addm');
    addStats.n += Object.keys(added).length; addStats.del += Object.keys(removed).length;
    if (probs.length) fails.push(id + ': ' + probs.join('; ') + (ONE != null ? '\n     ' + log.join('\n     ') : ''));
  }
  check('two devices, ' + seeds.length + ' random scenarios of edits, pushes and deliveries (clock skew ±10 min): one tracker in the end, nothing lost', !fails.length, fails.length + ' scenarios');
  fails.slice(0, 8).forEach(f => console.log('   ' + f));
  check('…and they settle: no tracker sent back and forth for ever', !churn.length, churn.slice(0, 5));
  console.log('   (added items in those scenarios: ' + addStats.n + ' added, ' + addStats.del + ' removed)');

  // ── both orders: two offline copies from one start merge to the same tracker on either device ──
  for (const seed of (ONE != null ? [ONE] : Array.from({ length: 40 }, (_, i) => 900 + i))) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    const info = await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [Math.round((r() * 2 - 1) * 600000), 20]);
    const base = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, base); await B.evaluate(pagePush, base);
    for (let s = 0; s < 8; s++) { const pg = r() < .5 ? A : B, k = pick(['hp', 'spent', 'coins', 'temp', 'insp', 'exh', 'add', 'del', 'eq']);
      await pg.evaluate(pageEdit, k === 'hp' ? { k, d: pick([-1, 1]) } : k === 'spent' ? { k, n: info.names[0], d: 1 } : k === 'coins' ? { k, c: 'gp', d: pick([-1, 2]) }
        : k === 'add' ? { k, n: 'Both Ways ' + seed + '-' + s } : k === 'del' || k === 'eq' ? { k, i: s } : { k, v: k === 'insp' ? r() < .5 : pick([0, 1, 2]) }); }
    const [sa, sb] = [await A.evaluate(pageState), await B.evaluate(pageState)];
    const ma = await A.evaluate(([a, b]) => mergeState(a, b, BASE), [sa, sb]), mb = await B.evaluate(([b, a]) => mergeState(b, a, BASE), [sb, sa]);
    const strip = s => { const o = Object.assign({}, s); delete o.at; delete o.by; return o; };
    if (!await A.evaluate(pageSame, [strip(ma), strip(mb)])) symFails.push('seed ' + seed);
  }
  check('mergeState in both orders (A merging B, B merging A) gives the same tracker', !symFails.length, symFails.slice(0, 6));

  // ── Hit dice: the ledger (§3 S.hdl, 8 Nov) ──
  // Until 8 Nov the same change on both phones counted once: each spent one hit die offline, both copies held 1, and
  // the merge kept 1. Now each device counts its own spends since the last long rest. Then a long rest on one phone
  // meets the other phone's older spend; records without the ledger (older pages) load and merge.
  { const info = await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [0, 20]);
    const c = info.cls[0], c2 = info.cls[1 % info.cls.length], hd0 = await A.evaluate(() => freshState().hd);
    let sv = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, sv); await B.evaluate(pagePush, sv);
    // settle: both send, then deliveries until nobody sends back; returns [A's, B's, the db's]
    const settle = async () => { sv = await A.evaluate(pagePush, sv); sv = await B.evaluate(pagePush, sv);
      for (let i = 0; i < 6; i++) { let sent = false; for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, sv)) { sv = await pg.evaluate(pagePush, sv); sent = true; } if (!sent) break; }
      return [await A.evaluate(pageState), await B.evaluate(pageState), sv]; };
    const hdOf = s => s.hd[c] - (hd0[c] || 0);
    // 1. each device spends one die of the same class offline: both count
    const e = { k: 'hd', c, d: 1 }; await A.evaluate(pageEdit, e); await B.evaluate(pageEdit, e);
    let [sa, sb, db] = await settle();
    check('hit dice: each phone spends one ' + c + ' die offline → 2 spent on both phones and in the db', hdOf(sa) === 2 && hdOf(sb) === 2 && hdOf(db) === 2, [hdOf(sa), hdOf(sb), hdOf(db)]);
    // …and one undo on B takes one off (the ledger counts net)
    await B.evaluate(pageEdit, { k: 'hd', c, d: -1 }); [sa, sb, db] = await settle();
    check('hit dice: an undo on the other phone takes one off → 1', hdOf(sa) === 1 && hdOf(sb) === 1, [hdOf(sa), hdOf(sb)]);
    // 2. B spends one more offline; later A takes a long rest (also offline). The rest happened after B's spend: it wins
    await B.evaluate(pageEdit, e); if (c2 !== c) await B.evaluate(pageEdit, { k: 'hd', c: c2, d: 1 });
    await A.evaluate(() => new Promise(r => setTimeout(r, 5)));
    await A.evaluate(pageEdit, { k: 'rest' }); const afterRest = (await A.evaluate(pageState)).hd;
    [sa, sb, db] = await settle();
    check('hit dice: a long rest on A after B\'s older offline spend → A\'s rest stands on both phones (' + JSON.stringify(afterRest) + ')',
      JSON.stringify(sa.hd) === JSON.stringify(afterRest) && JSON.stringify(sb.hd) === JSON.stringify(afterRest) && JSON.stringify(db.hd) === JSON.stringify(afterRest), { a: sa.hd, b: sb.hd, rest: afterRest });
    // …and B, having seen the rest, spends one: counted on top of the rest (B's older entry starts over)
    await B.evaluate(pageEdit, e); [sa, sb] = await settle();
    check('hit dice: B spends one after it got the rest → the rest\'s count + 1', sa.hd[c] === afterRest[c] + 1 && sb.hd[c] === afterRest[c] + 1, [sa.hd[c], afterRest[c]]);
    // …and A and B again each spend one offline after the rest: both count
    await A.evaluate(pageEdit, e); await B.evaluate(pageEdit, e); [sa, sb] = await settle();
    check('hit dice: after the rest, one each offline again → both count', sa.hd[c] === afterRest[c] + 3 && sb.hd[c] === afterRest[c] + 3, [sa.hd[c], afterRest[c] + 3]);
    // 3. a rest on both, then a spend on B made before B saw A's later rest: A's rest (the later) wins (documented)
    await B.evaluate(pageEdit, { k: 'rest' }); await B.evaluate(pageEdit, e); await A.evaluate(() => new Promise(r => setTimeout(r, 5)));
    await A.evaluate(pageEdit, { k: 'rest' }); const rest2 = (await A.evaluate(pageState)).hd; [sa, sb] = await settle();
    check('hit dice: two rests on two phones → the later one wins, B\'s spend before it stays gone', JSON.stringify(sa.hd) === JSON.stringify(rest2) && JSON.stringify(sb.hd) === JSON.stringify(rest2), { a: sa.hd, b: sb.hd, rest2 });
    // 4. Older records. A tracker stored before the ledger (no hdl), with 2 dice spent and a change time: loads with 2
    // spent, and a spend on it makes 3
    const old = await A.evaluate(([c]) => { const s = JSON.parse(JSON.stringify(S)); delete s.hdl; Object.keys(s.at).forEach(k => { if (/^hdl\./.test(k)) delete s.at[k]; });
      s.hd[c] = 2; s.at['hd.' + c] = tick(); const n = normalizeState(JSON.parse(JSON.stringify(s)));
      // and a very old one: no change times at all
      const s2 = JSON.parse(JSON.stringify(s)); s2.at = {}; s2.hd[c] = 1; const n2 = normalizeState(s2);
      const got = { hd: n.hd[c], count: hdlCount(n, c), veryOld: n2.hd[c], veryOldCount: hdlCount(n2, c) };
      const keep = S; S = n; hdTo(c, S.hd[c] + 1); got.after = S.hd[c]; S = keep;
      return got; }, [c]);
    check('hit dice: a tracker stored before the ledger keeps its spent dice (2; 1 with no change times) and a spend on it makes 3',
      old.hd === 2 && old.count === 2 && old.veryOld === 1 && old.veryOldCount === 1 && old.after === 3, old);
    // An older page's write (what its merge stores: hdl as one plain field, the entries' change times dropped, and its
    // own later S.hd change): A takes the older page's value, as "newest change wins", and both phones settle on it
    [sa] = await settle(); const want = Math.min(sa.hd[c] + 1, info.dice[0]);
    sv = await A.evaluate(([s, c, want]) => { const o = JSON.parse(JSON.stringify(s)); Object.keys(o.at).forEach(k => { if (/^hdl\./.test(k)) delete o.at[k]; });
      o.hd[c] = want; o.at['hd.' + c] = tick() + 1000; o.by = Object.assign({}, o.by, { ['hd.' + c]: 'olderpage01' }); return o; }, [sa, c, want]);
    await A.evaluate(pageDeliver, sv); [sa, sb, db] = await settle();
    check('hit dice: an older page\'s spend (no ledger) comes through on both phones', sa.hd[c] === want && sb.hd[c] === want && db.hd[c] === want, [sa.hd[c], sb.hd[c], want]);
    // …and the same older page's copy with nothing changed (only the ledger's times dropped) changes nothing
    const before = sa.hd; sv = await A.evaluate(s => { const o = JSON.parse(JSON.stringify(s)); Object.keys(o.at).forEach(k => { if (/^hdl\./.test(k)) delete o.at[k]; }); return o; }, sa);
    await A.evaluate(pageDeliver, sv); [sa, sb] = await settle();
    check('hit dice: an older page\'s copy with the ledger\'s change times dropped changes nothing', JSON.stringify(sa.hd) === JSON.stringify(before) && JSON.stringify(sb.hd) === JSON.stringify(before), { a: sa.hd, before });
    // 5. The older engine itself (OLD_DIST=<a dist/claude built from an older commit: 66e1a80, before the ledger, or
    // e30612d, before S.addm>): it takes a tracker with the ledger in
    // without errors, shows its hit dice, keeps the ledger, and its own spend reaches this page
    if (process.env.OLD_DIST) {
      const fs = require('fs'), path = require('path'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
      const data = fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'rogue-fighter.json'), 'utf8').trim(), f = path.join(require('./lib').OUT, 'fixture-rogue-fighter-old.html');
      fs.writeFileSync(f, fs.readFileSync(path.join(process.env.OLD_DIST, 'trial-brute.html'), 'utf8').replace(re, (m, a, b) => a + data + b));
      const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
      await ctx.addInitScript(() => { try { localStorage.setItem('dt-device', JSON.stringify('deviceold0003')); } catch (_) {} });
      const O = await ctx.newPage(); O.errs = []; O.on('pageerror', x => O.errs.push(x.message)); await O.goto('file://' + f); await O.waitForTimeout(900);
      [sa] = await settle();
      const o = await O.evaluate(([s, c]) => { const had = typeof hdTo === 'function'; S = normalizeState(JSON.parse(JSON.stringify(s))); PREV = JSON.parse(JSON.stringify(S)); BASE = null;
        const r = JSON.parse(JSON.stringify(s)); takeRemote(r); const shown = S.hd[c];
        S.hd[c] = Math.max(0, S.hd[c] - 1); save();   // the older page's undo of a die (unspendHitDie then)
        return { had, shown, kept: canon(S.hdl) === canon(s.hdl), out: JSON.parse(JSON.stringify(S)) }; }, [sa, c]);
      // (o.had: that engine has the ledger itself, as from 8 Nov on; either way this must hold)
      check('older engine (OLD_DIST): takes a tracker with the ledger without errors, shows its hit dice, keeps the ledger', o.shown === sa.hd[c] && o.kept && !O.errs.length, { had: o.had, shown: o.shown, want: sa.hd[c], kept: o.kept, errs: O.errs });
      sv = o.out; await A.evaluate(pageDeliver, sv); [sa, sb] = await settle();
      check('older engine (OLD_DIST): its undo reaches both new phones', sa.hd[c] === o.shown - 1 && sb.hd[c] === o.shown - 1, [sa.hd[c], sb.hd[c], o.shown - 1]);
      // added items (§2 S.addm) with the older engine in play: it shows the new phones' items from the mirror, keeps
      // addm, and an item it adds (its own way: S.added) reaches both new phones, description included; its × of a new
      // phone's item isn't taken over (the item stays: review of 10 Nov)
      const [ix] = await A.evaluate(pageEdit, { k: 'add', n: 'Olden X' }); [sa] = await settle();
      const oa = await O.evaluate(([s, ix]) => { BASE = null; takeRemote(JSON.parse(JSON.stringify(s)));
        const shown = ADDED.some(a => a.inv.id === ix), kept = canon(S.addm) === canon(s.addm), hasAddm = typeof addSet === 'function';
        stowItem({ n: 'Olden Y', k: 'gear', d: 'An invented text from the older page.' }, null, 1, false); setAdded(S.added);
        const y = ADDED.find(a => a.inv.name === 'Olden Y').inv.id;
        setAdded(ADDED.filter(a => a.inv.id !== ix));   // its × of A's item
        return { shown, kept, hasAddm, y, out: JSON.parse(JSON.stringify(S)) }; }, [sa, ix]);
      sv = oa.out; await A.evaluate(pageDeliver, sv); [sa, sb] = await settle();
      const ya = sa.addm[oa.y], yb = sb.addm[oa.y];
      check('older engine (OLD_DIST, before S.addm): shows the new phones\' added items, keeps addm; its own added item reaches both new phones with its description; its × of a new phone\'s item doesn\'t remove it there',
        !oa.hasAddm && oa.shown && oa.kept && !!(ya && ya.inv && yb && yb.inv) && /older page/.test((ya || { inv: {} }).inv.text || '') && !!(sa.addm[ix] && sa.addm[ix].inv) && !O.errs.length,
        { shown: oa.shown, kept: oa.kept, hasAddm: oa.hasAddm, y: !!ya, yText: ya && ya.inv.text, x: sa.addm[ix], errs: O.errs });
      await ctx.close();
    } else console.log('SKIP older engine check (set OLD_DIST to a dist/claude built from an older commit)');
  }

  // ── The last one, spent on both phones (#85) ──
  // Two left of a resource (Second Wind, Rage…), of an item and of gold pieces. Offline, phone A spends both and phone B
  // one. Different counts add up on a merge (two-device test, 3 Nov), so until #85 this gave 3 used of 2 ("−1/2" on the
  // pip row, and the change list said to enter 3 uses in D&D Beyond) and −1 gp. Now each stops at what the sheet has.
  // (The same count on both phones is one change, not two: that never added up.)
  { await A.evaluate(pageStart, [0, 20, null]); await B.evaluate(pageStart, [0, 20, null]);
    const pick = await A.evaluate(() => { const r = RES.find(x => Number.isFinite(x.max) && x.max >= 2);
      const n = [...new Set(DATA.inventory.filter(i => i.qty >= 2 && i.name !== 'Ball Bearings').map(i => i.name))][0];
      return { key: r && r.key, max: r && r.max, n, qty: n ? invQty(n) : 0 }; });
    // the common start: two uses, two of the item and two gold pieces left, stored and seen by both phones
    await A.evaluate(([p]) => { S[p.key] = p.max - 2; S.spent = Object.assign({}, S.spent, { [p.n]: p.qty - 2 }); S.coins = Object.assign({}, S.coins, { gp: 2 }); save(); }, [pick]);
    let sv = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, sv); sv = await B.evaluate(pagePush, sv);
    for (const [pg, d] of [[A, 2], [B, 1]]) { await pg.evaluate(pageEdit, { k: 'res', key: pick.key, d }); await pg.evaluate(pageEdit, { k: 'spent', n: pick.n, d }); await pg.evaluate(pageEdit, { k: 'coins', c: 'gp', d: -d }); }
    sv = await A.evaluate(pagePush, sv); sv = await B.evaluate(pagePush, sv);
    for (let i = 0; i < 6; i++) { let sent = false; for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, sv)) { sv = await pg.evaluate(pagePush, sv); sent = true; } if (!sent) break; }
    const [sa, sb] = [await A.evaluate(pageState), await B.evaluate(pageState)];
    const got = s => ({ res: s[pick.key], spent: s.spent[pick.n], gp: s.coins.gp });
    check('the last uses, spent on both phones offline (2 on A, 1 on B) → ' + pick.key + ' stops at ' + pick.max + ' of ' + pick.max + ' on both phones and in the db',
      [sa, sb, sv].every(s => s[pick.key] === pick.max), [got(sa), got(sb), got(sv)]);
    check('the last ' + pick.n + ', used on both phones offline → ' + pick.qty + ' used of ' + pick.qty + ', not more',
      [sa, sb, sv].every(s => s.spent[pick.n] === pick.qty), [got(sa), got(sb), got(sv)]);
    check('the last gold pieces, spent on both phones offline → 0 gp, not −1', [sa, sb, sv].every(s => s.coins.gp === 0), [got(sa), got(sb), got(sv)]);
    // a count one phone brings in above what this phone's inventory lists (an item it added and used there) is kept
    const keep = await A.evaluate(([p]) => { const t = JSON.parse(JSON.stringify(S)), base = JSON.parse(JSON.stringify(S));
      t.spent[p.n] = p.qty + 3; t.at['spent.' + p.n] = tick(); t.by['spent.' + p.n] = 'deviceotherx9';
      return mergeState(S, t, base).spent[p.n]; }, [pick]);
    check('…while a higher count only the other phone made (its own added ones) still comes through', keep === pick.qty + 3, keep);
    const settle = async () => { sv = await A.evaluate(pagePush, sv); sv = await B.evaluate(pagePush, sv);
      for (let i = 0; i < 6; i++) { let sent = false; for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, sv)) { sv = await pg.evaluate(pagePush, sv); sent = true; } if (!sent) break; }
      return [await A.evaluate(pageState), await B.evaluate(pageState), sv]; };
    const cp = c => (c.pp || 0) * 1000 + (c.gp || 0) * 100 + (c.ep || 0) * 50 + (c.sp || 0) * 10 + (c.cp || 0);
    // paying with change (independent review, 12 Nov): 3 gp. Offline, A spends all 3; B breaks one to pay 1 sp and finds
    // 20 sp (gp 2, sp 29). The join is −1 gp and 29 sp, which is 190 cp: the merge keeps 190 cp with no coin below 0,
    // where a plain floor at 0 would have made a gold piece out of nothing
    await A.evaluate(() => { S.coins = Object.assign({}, S.coins, { pp: 0, gp: 3, ep: 0, sp: 0, cp: 0 }); save(); });
    let [ca, cb, cd] = await settle();
    await A.evaluate(() => { S.coins = Object.assign({}, S.coins, { gp: 0 }); coinLog('−3 gp'); save(); });
    await B.evaluate(() => { S.coins = Object.assign({}, S.coins, { gp: 2, sp: 29 }); coinLog('−1 sp'); coinLog('+20 sp'); save(); });
    [ca, cb, cd] = await settle();
    check('paying with change on one phone while the other spends the gold → 190 cp in all, no coin below 0, the same on both',
      [ca, cb, cd].every(s => cp(s.coins) === 190 && Object.values(s.coins).every(v => v >= 0)) && JSON.stringify(ca.coins) === JSON.stringify(cb.coins), [ca.coins, cb.coins, cd.coins]);
    // an item added on one phone counts for the cap on both (independent review, 12 Nov): none used; A adds one more
    // (A holds qty + 1) and uses qty, B uses 1: qty + 1 used on both phones, where B's own inventory (qty) cut it to qty
    await A.evaluate(([p]) => { S.spent = Object.assign({}, S.spent, { [p.n]: 0 }); save(); }, [pick]); await settle();
    await A.evaluate(([p]) => { stowItem({ n: p.n, k: 'gear' }, null, 1, false); save(); addedChanged(); }, [pick]);
    await A.evaluate(pageEdit, { k: 'spent', n: pick.n, d: pick.qty }); await B.evaluate(pageEdit, { k: 'spent', n: pick.n, d: 1 });
    [ca, cb, cd] = await settle();
    check('an item added on one phone: ' + (pick.qty + 1) + ' used of ' + (pick.qty + 1) + ' on both phones and in the db',
      [ca, cb, cd].every(s => s.spent[pick.n] === pick.qty + 1), [ca.spent[pick.n], cb.spent[pick.n], cd.spent[pick.n]]);
  }

  // ── Added items: Move replaces them (§22 moveReplace) ──
  // A and B both have X and Y (stored in the db); B adds Z offline. On A, 📥 Bring over takes a tracker with only W:
  // X and Y get tombstones (they'd come back from B otherwise), W comes in, and Z, which nothing replaced, stays.
  { await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [0, 20]);
    let sv = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, sv);
    const [x] = await A.evaluate(pageEdit, { k: 'add', n: 'Move X' }), [y] = await A.evaluate(pageEdit, { k: 'add', n: 'Move Y' });
    sv = await A.evaluate(pagePush, sv); await B.evaluate(pageDeliver, sv); sv = await B.evaluate(pagePush, sv);
    const [z] = await B.evaluate(pageEdit, { k: 'add', n: 'Move Z' });
    // the tracker brought over: this one with its added items swapped for W (as another sheet would have it)
    const st = await A.evaluate(() => { const o = JSON.parse(JSON.stringify(S)), w = invFrom({ n: 'Move W', k: 'gear' }, null, 1, false); w.id = 'add-movew0001';
      o.addm = { [w.id]: { inv: w, had: 0, at: Date.now(), t: Date.now() } }; o.added = []; Object.keys(o.at).forEach(k => { if (/^addm\./.test(k)) delete o.at[k]; }); return o; });
    sv = await A.evaluate(pageMove, [sv, st]); sv = await B.evaluate(pagePush, sv);
    for (let i = 0; i < 6; i++) { let sent = false; for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, sv)) { sv = await pg.evaluate(pagePush, sv); sent = true; } if (!sent) break; }
    const [la, lb] = [await A.evaluate(pageLive, await A.evaluate(pageState)), await B.evaluate(pageLive, await B.evaluate(pageState))], want = ['add-movew0001', z].sort().join();
    check('Move: the added items brought over replace this tracker\'s (X, Y gone on both phones, W in), and B\'s offline Z, which nothing replaced, stays',
      la.ids.join() === want && lb.ids.join() === want && !la.ids.includes(x) && !la.ids.includes(y), { a: la.ids, b: lb.ids, want }); }

  // ── Added items with an older page in play (§2 addSettle; spec §4) ──
  // The older page is played here in Node, as its engine merges: it knows S.added only, a top-level field (the newer
  // change wins, a tie goes to the larger as JSON); addm is a plain field to it too (no time: the larger as JSON), and
  // the entries' change times "addm.<id>" are dropped. It changes the list only (add, ×, equip), stamping "added".
  const oldMerge = (mine, theirs) => {
    const o = JSON.parse(JSON.stringify(theirs)), am = mine.at || {}, at = theirs.at || {};
    const win = (f, tm, tt) => (tm !== tt ? tm > tt : JSON.stringify(mine[f] === undefined ? null : mine[f]) >= JSON.stringify(theirs[f] === undefined ? null : theirs[f]));
    o.at = Object.assign({}, at); o.by = Object.assign({}, theirs.by);
    if (win('added', am.added || 0, at.added || 0)) { o.added = JSON.parse(JSON.stringify(mine.added || [])); if (am.added) o.at.added = Math.max(am.added, at.added || 0); }
    if (win('addm', am.addm || 0, at.addm || 0)) o.addm = JSON.parse(JSON.stringify(mine.addm || {}));
    Object.keys(o.at).forEach(k => { if (/^addm\./.test(k)) delete o.at[k]; }); Object.keys(o.by).forEach(k => { if (/^addm\./.test(k)) delete o.by[k]; });
    return o;
  };
  const same = (x, y) => A.evaluate(pageSame, [x, y]);
  const oldStats = { lostNew: 0, lostOld: 0, back: 0, runs: 0, new: 0, old: 0 }, oldFails = [], oldChurn = [];
  for (const calm of [false, true]) for (const seed of (ONE != null ? [ONE] : Array.from({ length: calm ? 15 : 30 }, (_, i) => 1300 + i))) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    await A.evaluate(pageStart, [0, 20]); await B.evaluate(pageStart, [Math.round((r() * 2 - 1) * 600000), 20]);
    let sv = await A.evaluate(pagePush, null); await B.evaluate(pageDeliver, sv); sv = await B.evaluate(pagePush, sv);
    let O = JSON.parse(JSON.stringify(sv)), clock = Date.now();
    // (its tick() is past every time it has seen, the entries' times in the db's copies included: seeTimes)
    const oTick = () => (clock = Math.max(Date.now(), clock + 1, ...Object.values(O.at || {}).concat(Object.values(sv.at || {})).filter(Number.isFinite).map(t => t + 1)));
    const added = {}, removed = {}, touched = {}, log = [];
    const oGet = async () => { const m = oldMerge(O, sv); const back = !(await same(m, sv)); O = m; if (back) sv = JSON.parse(JSON.stringify(O)); return back; };
    for (let s = 0, n = 8 + Math.floor(r() * 20); s < n; s++) {
      const who = pick([0, 1, 2]), w = r();
      if (who === 2) {
        if (calm || w < .5) {   // the older page changes its list (calm: right after taking the db, and sends right away)
          if (calm) await oGet();
          const k = pick(['add', 'add', 'del', 'eq']), list = O.added = (O.added || []).slice();
          if (k === 'add') { const id = 'add-' + oTick().toString(36) + 'o' + String(s).padStart(3, '0'); list.push({ inv: { id, name: 'Old Thing ' + seed + '-' + s, qty: 1, props: [], added: true, filter: 'Other Gear', inPack: true, text: 'Old text.' }, had: 0, at: Date.now() }); added[id] = 2; }
          else if (!list.length) continue;
          else { const i = Math.floor(r() * list.length), x = list[i]; if (k === 'del') { list.splice(i, 1); removed[x.inv.id] = 2; }
            else { list[i] = Object.assign({}, x, { inv: Object.assign({}, x.inv, { equipped: !x.inv.equipped }) }); (touched[x.inv.id] = touched[x.inv.id] || new Set()).add(2); } }
          O.at = Object.assign({}, O.at, { added: oTick() }); O.by = Object.assign({}, O.by, { added: 'olderpage01' }); log.push('O ' + k);
          if (calm) { O = oldMerge(O, sv); sv = JSON.parse(JSON.stringify(O)); log.push('O push'); }
        } else if (w < .75) { O = oldMerge(O, sv); sv = JSON.parse(JSON.stringify(O)); log.push('O push'); }
        else { log.push('O gets the db'); await oGet(); }
        continue;
      }
      const pg = who ? B : A;
      if (w < .5) { const k = pick(['add', 'add', 'del', 'eq']), e = k === 'add' ? { k, n: 'New Thing ' + seed + '-' + s } : { k, i: Math.floor(r() * 40) };
        const ids = await pg.evaluate(pageEdit, e); log.push((who ? 'B ' : 'A ') + JSON.stringify(e));
        if (k === 'add') ids.forEach(id => { added[id] = who; }); else if (k === 'del') ids.forEach(id => { removed[id] = who; }); else ids.forEach(id => { (touched[id] = touched[id] || new Set()).add(who); }); }
      else if (w < .75) { sv = await pg.evaluate(pagePush, sv); log.push((who ? 'B' : 'A') + ' push'); }
      else { log.push((who ? 'B' : 'A') + ' gets the db'); if (await pg.evaluate(pageDeliver, sv)) sv = await pg.evaluate(pagePush, sv); }
    }
    // settle: everyone sends, then deliveries (the older page's too) until nobody sends back
    O = oldMerge(O, sv); sv = JSON.parse(JSON.stringify(O)); sv = await A.evaluate(pagePush, sv); sv = await B.evaluate(pagePush, sv);
    let rounds = 0;
    for (; rounds < 10; rounds++) { let sent = false;
      for (const pg of [A, B]) if (await pg.evaluate(pageDeliver, sv)) { sv = await pg.evaluate(pagePush, sv); sent = true; }
      if (await oGet()) sent = true;
      if (!sent) break; }
    const id = (calm ? 'calm ' : '') + 'seed ' + seed, probs = [];
    if (rounds >= 10) oldChurn.push(id);
    const [sa, sb] = [await A.evaluate(pageState), await B.evaluate(pageState)];
    // (the db holds the older page's last write, without the entries' change times: compared as a new page reads it)
    const svn = await A.evaluate(x => normalizeState(JSON.parse(JSON.stringify(x))), sv);
    if (!(await same(sa, svn)) || !(await same(sb, svn))) probs.push('A, B and the db differ');
    if (JSON.stringify(O.added) !== JSON.stringify(sv.added)) probs.push('the older page shows another list');
    const live = await A.evaluate(pageLive, sa), liveSet = new Set(live.ids);
    // (a removal on a new page never comes back; one on the older page can, when a new page changed the list later
    // without having seen it: one list wins there, as before 10 Nov; counted)
    Object.keys(removed).forEach(i => { const t = touched[i]; if (liveSet.has(i) && !(t && [...t].some(w => w !== removed[i]))) { if (removed[i] === 2) oldStats.back++; else probs.push('removed ' + i + ' came back'); } });
    live.ids.forEach(i => { if (!(i in added)) probs.push('item ' + i + ' nobody added'); });
    if (!live.mirror) probs.push('S.added isn\'t the mirror of S.addm');
    Object.keys(added).forEach(i => { if (added[i] === 2) oldStats.old++; else oldStats.new++;
      if (!(i in removed) && !liveSet.has(i)) { if (added[i] === 2) oldStats.lostOld++; else { oldStats.lostNew++; probs.push('new page\'s item ' + i + ' lost'); } } });
    oldStats.runs++;
    if (probs.length) oldFails.push(id + ': ' + probs.join('; ') + (ONE != null ? '\n     ' + log.join('\n     ') : ''));
  }
  console.log('   older page: ' + oldStats.runs + ' scenarios; items lost: ' + oldStats.lostNew + ' of ' + oldStats.new + ' added on the new pages, ' + oldStats.lostOld + ' of ' + oldStats.old + ' added on the older page (one list wins there, as before 10 Nov); '
    + oldStats.back + ' removed on the older page came back (an older page\'s removal is never taken over: review of 10 Nov)');
  check('older page in play: one tracker in the end (and the older page shows its list), no new page\'s item lost, nothing removed on a new page comes back, nothing invented', !oldFails.length, oldFails.slice(0, 6));
  check('…and no write loop between the older page and the new ones', !oldChurn.length, oldChurn);

  // ── normalizeState on junk ──
  const junk = await A.evaluate(() => {
    const VALS = [null, undefined, 0, -1, 1e308, -1e308, 'abc', '', '12', [], {}, [1, 2], { a: 1 }, true, '<b>x</b>', '🐉'], bad = [], val = () => JSON.parse(JSON.stringify(VALS[Math.floor(Math.random() * VALS.length)]) ?? null);
    const f = freshState(), pick2 = a => a[Math.floor(Math.random() * a.length)];
    for (let i = 0; i < 400; i++) {
      const s = JSON.parse(JSON.stringify(f));
      Object.keys(s).concat(['base', 'pet', 'gear', 'plan', 'at', 'by', 'arrows', 'potions', 'addm', 'added']).forEach(k => { if (Math.random() < .3) s[k] = val(); });
      // the added items' entries (§2 S.addm): junk values and ids
      if (Math.random() < .5) { s.addm = s.addm && typeof s.addm === 'object' ? s.addm : {}; s.addm[pick2(['add-ok1', 'bad', 'add-', '__proto__'])] = pick2([val(), { inv: val() }, { gone: val() }, { inv: { name: val(), props: val() }, had: val(), at: val(), t: val() }]); }
      ['spent', 'hd', 'coins'].forEach(k => { if (s[k] && typeof s[k] === 'object' && Math.random() < .5) s[k].x = val(); });
      // the hit dice ledger's entries: junk values, odd keys, epochs and counts (§3 hdlSettle)
      if (s.hdl && typeof s.hdl === 'object') { const k0 = Object.keys(s.hdl)[0] || 'Rogue|@';
        if (Math.random() < .5) s.hdl[k0] = val(); if (Math.random() < .5) s.hdl[k0.replace(/\|@$/, '|') + pick2(['abc12345', '@', '', 'Bad Id', 'x|y'])] = { e: val(), n: val() };
        if (Math.random() < .3) s.hdl['|@'] = { e: 1, n: 5 }; }
      let n; try { n = normalizeState(s); } catch (e) { bad.push('threw: ' + e.message); continue; }
      const nums = [n.hp, n.temp, n.dsS, n.dsF, n.exh, n.fired].concat(Object.values(n.spent), Object.values(n.hd), Object.values(n.coins), RES.map(r => n[r.key]));
      if (nums.some(v => typeof v !== 'number' || !Number.isFinite(v))) bad.push('not a finite number in ' + JSON.stringify(s).slice(0, 120));
      // S.hd agrees with the ledger, within 0..the class's dice
      D.hitDice.forEach(h => { if (n.hd[h.cls] !== hdlCount(n, h.cls) || n.hd[h.cls] < 0 || n.hd[h.cls] > h.total) bad.push('hit dice ' + h.cls + ' ' + n.hd[h.cls] + ' vs ledger ' + hdlCount(n, h.cls)); });
      try { mergeState(n, normalizeState(JSON.parse(JSON.stringify(s))), n); } catch (e) { bad.push('merge threw: ' + e.message); }
    }
    return bad;
  });
  check('normalizeState on 400 junk trackers: never throws, counters are finite numbers, and they merge', !junk.length, junk.slice(0, 4));
  check('no page errors on either device', !A.errs.length && !B.errs.length, A.errs.concat(B.errs).slice(0, 4));
});
