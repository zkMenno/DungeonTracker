// Edge cases from the break-it hunt of 1 Nov 2026 (odd D&D Beyond data, odd saved trackers, odd typing), so they stay
// fixed: each was a blank sheet, a wrong number or a hidden value before.
//   • a Fighter with class options but no Superiority Dice (a Fighter/Warlock): the sheet draws, no "Maneuvers"
//   • one panel that can't be drawn shows a note; the rest of the sheet still works (§13 panelSafe)
//   • a saved tracker with impossible values (−50 HP, 9 failed death saves, exhaustion 99, hp "abc") is put back
//     within the rules; an added item without its props list doesn't blank the page
//   • a character without a name; a homebrew ranged weapon without a range ("–", not "NaN/NaN m")
//   • the Speed drawer shows the speed after exhaustion, like the tile
//   • coins: 2.5 gp is refused with a message (not "spent 2 gp"); 1 gp can be paid with 3 electrum
//   • HP: "1e3" damage is 1,000 (not 1); damage totals never go below 0
//   • temp HP on a 3-digit HP tile is visible on a phone (a badge on the tile's corner)
//   • added items stored one by one (§2 S.addm, 10 Nov): a tracker from before addm migrates with real times, ids
//     missing or used twice get stable made-up ones, junk in addm is dropped or cleaned (no markup), the caps hold,
//     tombstones go after 30 days, and an older page can't bring back an item whose tombstone has gone
// Run: node tools/test/edge-cases.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, fixtureSheet, shot } = require('./lib');

withBrowser(async browser => {
  // ── 1. Fighter/Warlock: class options (invocations) but no Superiority Dice ──
  { const f = fixtureSheet('sorc-warlock-bard', d => {
      d.classes.push({ name: 'Fighter', level: 1, starting: false, cid: 990077, spellAbility: null, hitDie: 10, used: 0, sub: null, coreId: null, ed: 2024, features: [] }); }, 'edge-fighter-warlock');
    const p = await openSheet(browser, f, 390);
    check('a Fighter/Warlock with invocations but no Superiority Dice: the sheet draws, no page errors', !p.errs.length && await p.evaluate(() => !!document.querySelector('#vitals')), p.errs);
    await p.evaluate(() => showTab('traits')); await p.waitForTimeout(200);
    check('…and its traits list no "Maneuvers" (invocations aren\'t maneuvers)', await p.evaluate(() => !/Maneuvers/.test((document.querySelector('[data-panel="traits"]') || {}).innerText || '')));
    await p.close2(); }

  // ── 2. a panel that throws: a note in its place, the rest of the page works ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => { const was = CORE_PANELS.gear; CORE_PANELS.gear = () => { throw new Error('test'); };
      try { render(); } finally { CORE_PANELS.gear = was; }
      return { note: /couldn’t be drawn/.test((document.querySelector('[data-panel="gear"]') || {}).innerText || ''), vitals: !!document.querySelector('#vitals .hptile') }; });
    check('a panel that fails to draw shows a short note, and the rest of the sheet is there', r.note && r.vitals, r);
    await p.evaluate(() => render()); await p.close2(); }

  // ── 3. impossible saved values, and an added item without props ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => { const a = normalizeState(Object.assign({}, S, { hp: -50, dsF: 9, dsS: -2, exh: 99, temp: -4 })), b = normalizeState(Object.assign({}, S, { hp: 'abc' }));
      return { hp: a.hp, dsF: a.dsF, dsS: a.dsS, exh: a.exh, temp: a.temp, hpBad: b.hp, max: D.hpMax,
        added: keepAdded([{ inv: { name: 'Odd Thing', qty: 1 }, had: 0 }]).map(x => Array.isArray(x.inv.props)) }; });
    check('a saved tracker is put back within the rules: HP 0 (not −50), death saves 0–3, exhaustion ≤ 6, temp ≥ 0', r.hp === 0 && r.dsF === 3 && r.dsS === 0 && r.exh === 6 && r.temp === 0, r);
    check('…an unreadable HP means full health (not 0, which is death saves)', r.hpBad === r.max, r);
    check('…and an added item without its props list gets an empty one (it blanked the sheet)', r.added.length === 1 && r.added[0] === true, r);
    await p.close2(); }

  // ── 3b. added items stored one by one (§2 S.addm): odd stored trackers ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => {
      const L = (id, n, at) => ({ inv: Object.assign({ name: n, qty: 1, filter: 'Other Gear', inPack: true, props: [], added: true, text: n + ' text' }, id ? { id } : {}), had: 0, at });
      // migration: a tracker from before addm (S.added only), one entry without an id and one whose id is used twice
      const old = JSON.parse(JSON.stringify(S)); delete old.addm; Object.keys(old.at).forEach(k => { if (/^addm\./.test(k)) delete old.at[k]; });
      old.added = [L('add-mig0001abcd', 'Odd Lamp', 1000), L(null, 'Odd Cup', 2000), L('add-mig0001abcd', 'Odd Spoon', 3000)];
      const m1 = normalizeState(JSON.parse(JSON.stringify(old))), m2 = normalizeState(JSON.parse(JSON.stringify(old)));
      const ids = Object.keys(m1.addm), lamp = m1.addm['add-mig0001abcd'];
      const mig = { n: ids.length, lampT: lamp && lamp.t, lampAt: m1.at['addm.add-mig0001abcd'], made: ids.filter(i => /^add-h/.test(i)).length,
        same: JSON.stringify(Object.keys(m2.addm).sort()) === JSON.stringify(ids.sort()), mirror: m1.added.map(a => a.inv.name).join(), mirrorText: m1.added.some(a => 'text' in a.inv),
        times: ids.map(i => m1.at['addm.' + i]).sort().join() };
      // junk in addm
      const j = JSON.parse(JSON.stringify(S)); j.added = []; j.addm = { 'bad id': L('bad id', 'Bad'), 'add-j1': 'text', 'add-j2': { inv: { name: '<b>Bold</b> thing', props: 'no' }, had: 'a', at: 5 },
        'add-j3': { gone: 'abc' }, 'add-j4': { gone: -5 }, 'add-j5': [1, 2], 'add-j6': { inv: { name: '  ' } },
        'add-j7': { inv: { name: 'Long', text: 'x'.repeat(1000), deep: { a: { b: { c: { d: 1 } } } }, 'on<b>': 1 }, find: '<i>it</i>', pick: 7, entered: 'yes' } };
      let jn = null, err = ''; try { jn = normalizeState(j); } catch (e) { err = e.message; }
      const junk = jn && { keys: Object.keys(jn.addm).sort().join(), name: (jn.addm['add-j2'] || { inv: {} }).inv.name, props: Array.isArray((jn.addm['add-j2'] || { inv: {} }).inv.props),
        text: ((jn.addm['add-j7'] || { inv: {} }).inv.text || '').length, deep: JSON.stringify((jn.addm['add-j7'] || { inv: {} }).inv.deep), find: (jn.addm['add-j7'] || {}).find,
        entered: 'entered' in (jn.addm['add-j7'] || {}), markup: /</.test(JSON.stringify(jn.addm) + JSON.stringify(jn.added)) };
      // caps: 70 live entries, 250 tombstones
      const c = JSON.parse(JSON.stringify(S)); c.added = []; c.addm = {}; const now = Date.now();
      for (let i = 0; i < 70; i++) c.addm['add-cap' + String(i).padStart(3, '0')] = L(null, 'Cap ' + i, 1000 + i);
      for (let i = 0; i < 250; i++) c.addm['add-gone' + String(i).padStart(3, '0')] = { gone: now - 1000 * i };
      const cn = normalizeState(c), live = Object.keys(cn.addm).filter(k => cn.addm[k].inv), gone = Object.keys(cn.addm).filter(k => !cn.addm[k].inv);
      const caps = { live: live.length, first: live.includes('add-cap000') && live.includes('add-cap059') && !live.includes('add-cap060'), gone: gone.length, newest: gone.includes('add-gone000') && !gone.includes('add-gone100') };
      // tombstones go after 30 days; an older page's mirror can't bring back an item whose tombstone has gone (the
      // time in its id is older than the cutoff), while a new item it added (a recent id) comes in
      const day = 864e5, oldId = 'add-' + (now - 40 * day).toString(36) + 'abcd', newId = 'add-' + (now - 1000).toString(36) + 'wxyz';
      const t = JSON.parse(JSON.stringify(S)); t.addm = { 'add-old31': { gone: now - 31 * day }, 'add-old29': { gone: now - 29 * day } }; t.added = [];
      const tn = normalizeState(t);
      t.added = [L(oldId, 'Revived Rope', now - 40 * day), L(newId, 'New Lantern', now - 1000)]; t.at = Object.assign({}, t.at, { added: now });
      const tm = normalizeState(t);
      const purge = { old31: 'add-old31' in tn.addm, old29: 'add-old29' in tn.addm, revived: oldId in tm.addm, fresh: !!(tm.addm[newId] && tm.addm[newId].inv), freshT: (tm.addm[newId] || {}).t === now };
      return { mig, junk, err, caps, purge };
    });
    check('added items: a tracker from before addm migrates, each entry with its own time (not 0), ids missing or used twice made up the same way twice, the mirror without descriptions',
      r.mig.n === 3 && r.mig.lampT === 1000 && r.mig.lampAt === 1000 && r.mig.made === 2 && r.mig.same && r.mig.mirror === 'Odd Lamp,Odd Cup,Odd Spoon' && !r.mig.mirrorText && r.mig.times === '1000,2000,3000', r.mig);
    check('…junk in addm: bad ids, non-entries, nameless items and bad tombstones dropped; markup cleaned, text cut to 260, nesting cut, no "<" anywhere',
      !r.err && r.junk && r.junk.keys === 'add-j2,add-j7' && r.junk.name === '‹b>Bold‹/b> thing' && r.junk.props && r.junk.text === 260 && r.junk.deep === '{}' && r.junk.find === '‹i>it‹/i>' && !r.junk.entered && !r.junk.markup, r);
    check('…caps: 60 live entries stored (the first added; ➕ Add item stops at 50), 100 tombstones (the newest)', r.caps.live === 60 && r.caps.first && r.caps.gone === 100 && r.caps.newest, r.caps);
    check('…a tombstone goes after 30 days (31 days: gone, 29: kept); an older page can\'t bring back an item whose id is older than that, but its new item comes in at its time',
      !r.purge.old31 && r.purge.old29 && !r.purge.revived && r.purge.fresh && r.purge.freshT, r.purge);
    check('…no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // ── 4. no name; a ranged weapon without a range ──
  { const f = fixtureSheet('rogue-fighter', d => { d.name = null;
      d.inventory.push({ name: 'Odd Sling', qty: 1, equipped: true, weight: 0, type: 'Weapon', range: null, longRange: null, attackType: 2, category: 1, props: ['Ammunition'], damage: { diceString: '1d4' }, dmgType: 'Bludgeoning', bonus: 0, xdmg: [], uses: null, text: '' }); }, 'edge-noname');
    const p = await openSheet(browser, f, 390);
    check('a character without a name opens (no page errors)', !p.errs.length && await p.evaluate(() => !!document.querySelector('#vitals')), p.errs);
    const t = await p.evaluate(() => document.body.innerText);
    check('…and nothing on the page says NaN', !/NaN/.test(t), (t.match(/.{0,30}NaN.{0,30}/g) || []).slice(0, 3));
    await p.close2(); }

  // ── 5. Speed drawer after exhaustion; coins; HP amount; damage never below 0; temp HP badge ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    await p.evaluate(() => { S.exh = 3; save(); paintVitals(); });
    await p.click('[data-term="Speed"]'); await p.waitForTimeout(300);
    const sp = await p.evaluate(() => ({ drawer: (document.querySelector('.dhead .dval') || {}).textContent, eff: effSpeed() + ' m', base: D.speedM + ' m' }));
    check('the Speed drawer shows the speed after exhaustion, like the tile', sp.drawer === sp.eff && sp.eff !== sp.base, sp);
    await p.keyboard.press('Escape'); await p.evaluate(() => { S.exh = 0; save(); paintVitals(); });
    // coins
    await p.evaluate(() => showTab('gear')); await p.waitForTimeout(200);
    await p.evaluate(() => { S.coins = { pp: 0, gp: 5, ep: 3, sp: 0, cp: 0 }; save(); paintCoins(); });
    await p.fill('#coin-amt', '2.5'); await p.evaluate(() => { const b = [...document.querySelectorAll('#coinbox button, [data-act]')].find(x => /spend/i.test(x.dataset.act || '') ); if (b) b.click(); });
    await p.waitForTimeout(200);
    const c1 = await p.evaluate(() => ({ gp: S.coins.gp, msg: document.body.innerText.includes('Coins come whole') }));
    check('coins: 2.5 gp isn\'t quietly paid as 2: it says coins come whole, and nothing is spent', c1.gp === 5 && c1.msg, c1);
    const c2 = await p.evaluate(() => { S.coins = { pp: 0, gp: 0, ep: 3, sp: 0, cp: 0 }; save(); quickCoin('gp', -1); return { coins: S.coins, value: coinValue(S.coins) }; });
    check('coins: −1 gp with only 3 electrum pays from the purse (5 sp change), not "no coins left"', c2.value === 50 && c2.coins.ep === 0, c2);
    // coins in use (Menno, 8 Nov): gold/silver/copper by default; platinum switched on shows it; a held coin can't be
    // switched off; the choice survives a reload (this device, per character)
    const cu = await p.evaluate(() => { S.coins = { pp: 0, gp: 5, ep: 0, sp: 0, cp: 0 }; save(); delete (ui.coinUse || {})[DATA.id]; saveUi(); paintCoins();
      const shown = () => [...document.querySelectorAll('#coinbox .coin')].map(c => c.dataset.pick).join();
      const d0 = shown(); toggleCoinUse('pp'); const d1 = shown(); toggleCoinUse('cp'); const d2 = shown();
      const gpBtn = document.querySelector('#coinbox [data-act="coinuse"][data-c="gp"]');
      return { d0, d1, d2, gpLocked: gpBtn && gpBtn.disabled && gpBtn.getAttribute('aria-pressed') === 'true', saved: JSON.stringify(ui.coinUse[DATA.id]) }; });
    check('coins in use: gp,sp,cp by default; + platinum; − copper; a held coin stays on', cu.d0 === 'gp,sp,cp' && cu.d1 === 'pp,gp,sp,cp' && cu.d2 === 'pp,gp,sp' && cu.gpLocked && cu.saved === '["pp","gp","sp"]', cu);
    const cu2 = await p.evaluate(() => { S.coins = { pp: 0, gp: 5, ep: 0, sp: 0, cp: 7 }; save(); paintCoins(); return [...document.querySelectorAll('#coinbox .coin')].map(c => c.dataset.pick).join(); });
    check('coins in use: copper switched off still shows while the character holds some', cu2 === 'pp,gp,sp,cp', cu2);
    await p.evaluate(() => { delete ui.coinUse[DATA.id]; saveUi(); S.coins = { pp: 0, gp: 5, ep: 3, sp: 0, cp: 0 }; save(); paintCoins(); });
    // HP amount "1e3" and a damage total that would be negative
    await p.evaluate(() => { S.hp = D.hpMax; S.temp = 0; save(); paintVitals(); });
    await p.click('.hptile'); await p.waitForTimeout(250); await p.fill('#hpamt', '1e3'); await p.click('[data-act="dmg"]'); await p.waitForTimeout(300);
    check('HP: damage "1e3" is 1,000 (not 1)', await p.evaluate(() => S.hp <= 0), await p.evaluate(() => S.hp));
    await p.evaluate(() => { S.hp = D.hpMax; S.dsF = 0; S.dsS = 0; save(); paintVitals(); });
    const dmg = await p.evaluate(() => { const was = cur; cur = { dmg: { wd: [1], flat: -5, rid: {} } }; const v = curDmg(); cur = was; return v; });
    check('damage totals never go below 0 (1 − 5 → 0)', dmg === 0, dmg);
    // temp HP badge on a 3-digit HP tile
    await p.evaluate(() => { D.hpMax = 154; S.hp = 154; S.temp = 12; save(); paintVitals(); });
    const b = await p.evaluate(() => { const t = document.querySelector('.hptile'), m = document.querySelector('.hptile .tmp'); if (!t || !m) return null;
      const r = t.getBoundingClientRect(), q = m.getBoundingClientRect(), hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      return { inX: q.left >= r.left - 8 && q.right <= r.right + 8, seen: !!hit && (hit === m || m.contains(hit)), text: m.textContent }; });
    check('temp HP on a 3-digit HP tile is visible on a phone (390 px)', b && b.inX && b.seen && b.text === '+12', b);
    await shot(p, 'edge-hp-temp-390');
    check('no page errors', !p.errs.length, p.errs);
    await p.close2(); }

  // ── anonymous settings stats (§98, Menno 8 Nov): at most weekly, '/sheet' as the address, nothing personal, off switch ──
  { const p = await openSheet(browser, 'rogue-fighter', 390);
    const r = await p.evaluate(() => { const sent = []; window.umami = { track: f => sent.push(typeof f === 'function' ? f({ url: location.href, title: document.title }) : f) };
      localStorage.removeItem('dt-prefstats-at'); localStorage.setItem('umami.disabled', '1'); sendPrefStats(); const off = sent.length;
      localStorage.removeItem('umami.disabled'); sendPrefStats(); sendPrefStats();
      const e = sent[0] || {}, js = JSON.stringify(e);
      return { off, n: sent.length, name: e.name, url: e.url, title: e.title, keys: Object.keys(e.data || {}).length, leaks: [DATA.name, location.pathname].filter(x => x && x.length > 3 && js.includes(x)), look: (e.data || {}).look }; });
    check('settings stats: none with "Count my visits" off; one event "settings" a week, sent as /sheet with no name or link in it', r.off === 0 && r.n === 1 && r.name === 'settings' && r.url === '/sheet' && r.title === '/sheet' && r.keys >= 10 && !r.leaks.length && !!r.look, r);
    // #84: the top card goes as a fixed key, never its title (on Traits that carries the species or background name),
    // and units say what the sheet really uses
    const t = await p.evaluate(() => { const card = document.querySelector('main .panel section.card[data-src="species"]'); if (!card) return null;
      const tab = card.closest('.panel').dataset.panel, title = secBlocks(card.closest('.panel')).find(b => b.els.includes(card) || b.els.some(e => e.contains(card))).t;
      const keep = ui.secOrder; ui.secOrder = Object.assign({}, ui.secOrder, { [tab]: [title] });
      const snapA = prefSnapshot();
      ui.secOrder = keep; return { tab, title, top: snapA['top_' + tab], units: snapA.units, race: DATA.race && DATA.race.name }; });
    check('settings stats: the top card is a fixed key ("species"), not its title with the species name', t && t.top === 'species' && !String(t.top).includes(t.race), t);
    const cl = await p.evaluate(() => { const card = [...document.querySelectorAll('main .panel section.card.trsec')].find(c => !['species', 'feats', 'background'].includes(c.dataset.src)); if (!card) return null;
      const panel = card.closest('.panel'), tab = panel.dataset.panel, title = secBlocks(panel).find(b => b.els.includes(card) || b.els.some(e => e.contains(card))).t;
      const keep = ui.secOrder; ui.secOrder = Object.assign({}, ui.secOrder, { [tab]: [title] }); const top = prefSnapshot()['top_' + tab]; ui.secOrder = keep;
      return { top, src: card.dataset.src }; });
    check('settings stats: a class card on top goes as just "class", never the class name (homebrew possible)', cl && cl.top === 'class' && cl.top !== cl.src, cl);
    check('settings stats: units are "metric" or "imperial", what the sheet uses', t && ['metric', 'imperial'].includes(t.units), t);
    check('settings stats: no page errors', !p.errs.length, p.errs);
    await p.close2(); }
});
