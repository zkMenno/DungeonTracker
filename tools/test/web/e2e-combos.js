// The player's own combos on a real server (#932; engine §9b, stored in play.state.cmb: §3 keepCmb, merged per combo;
// spec: project doc claude/custom-combos-spec.md, "Acceptance checks" 3). Pip (900000002, Public) sits at a DM's code
// table with Bree (900000003); Pip plays on two phones, A and B.
//   1. A makes a combo with ＋ New combo; B sees it live.
//   2. Both offline, each makes one; back online, both phones have all three.
//   3. Bree opens Pip's sheet: the cards, read-only (no New, no Edit); her own write to Pip's play record is refused.
//   4. A stored title with a tag in it is refused by the server (assertNoMarkup on play.state).
//   5. The DM gives Pip a homebrew weapon; Pip accepts and equips it; shown to the party, then hidden again, it is in
//      no picker, and its name is never in S.cmb or the stored play record.
// Screenshot: combos-e2e-390.png (Bree's read-only view).
// Run: node tools/test/web/e2e-combos.js [server URL], or bash tools/verify.sh e2e-combos. Needs DDB_FIXTURES.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok, until } = watch, OUT = process.env.OUT || '/tmp/verify';
const GIFT = 'Moonlit Combo Blade (homebrew)';
const api = async (path, opt = {}) => { const r = await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  const su = await watch.su(B);
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const d = await watch.make(b, 'cbd' + t + '@example.test', { width: 1280, height: 900 });
    const code = await watch.codeTable(d, 'Combo night');
    const a = await watch.make(b, 'cbp' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
    const br = await watch.make(b, 'cbb' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(br, 'https://www.dndbeyond.com/characters/900000003');
    const tid = await watch.joinCode(a, code), tid2 = await watch.joinCode(br, code);
    await api('/api/collections/characters/records/' + a.cid, { method: 'PATCH', headers: { Authorization: su }, body: JSON.stringify({ visibility: 'public' }) });
    const path = await a.evaluate(() => location.pathname), auth = await a.evaluate(() => localStorage.getItem('pocketbase_auth'));
    await a.goto(B + path); await a.waitForSelector('#vitals'); await watch.until(a, () => typeof DB !== 'undefined' && !!DB, null, 20000);
    const ctxB = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctxB.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/'); await p.evaluate(v => localStorage.setItem('pocketbase_auth', v), auth);
    await p.goto(B + path); await p.waitForSelector('#vitals'); await watch.until(p, () => typeof DB !== 'undefined' && !!DB, null, 20000);
    ok('(set-up: Pip (Public, phones A and B) and Bree sit at the DM\'s code table)', !!tid && tid === tid2, [tid, tid2]);
    const live = (pg, fn, arg, ms) => until(pg, fn, arg, ms || 20000);

    // ── 1. A makes one, B sees it ──
    await a.evaluate(() => { closeTip('now'); showTab('combos'); }); await watch.still(a);
    await a.click('[data-act="cbnew"]'); await a.waitForSelector('.cbmodal');
    const pk = await a.evaluate(() => { const c = cmbPicks(), v = x => x ? x[0] + '|' + x[1] : ''; return [v(c.a[0]), v(c.b[0]), v(c.r[0])]; });
    await a.evaluate(pk => { const box = document.querySelector('.cbmodal'); ['a', 'b', 'r'].forEach((s, i) => { const el = box.querySelector('select[data-s="' + s + '"]'); el.value = pk[i]; el.dispatchEvent(new Event('change', { bubbles: true })); });
      box.querySelector('#cbname').value = 'First light'; box.querySelector('[data-i="save"]').click(); }, pk);
    const id1 = await a.evaluate(() => Object.keys(S.cmb)[0]);
    ok('A: ＋ New combo makes "First light"', /^my-[a-z0-9]{6}$/.test(id1 || '') && await a.evaluate(id => S.cmb[id].t === 'First light' && !!document.querySelector('.mycombos .combo[data-cb="' + id + '"]'), id1), pk);
    await watch.saved(a);
    ok('B sees it live, as a card', await live(p, id => !!(S.cmb[id] && S.cmb[id].t === 'First light') && (showTab('combos'), paintCombos(), !!document.querySelector('.mycombos .combo[data-cb="' + id + '"]')), id1));

    // ── 2. both offline, each makes one ──
    await a.context().setOffline(true); await ctxB.setOffline(true);
    const mk = (pg, id, t) => pg.evaluate(([id, t, pk]) => { const v = s => { const i = s.indexOf('|'); return s ? [s.slice(0, i), s.slice(i + 1)] : null; };
      S.cmb = Object.assign({}, S.cmb, { [id]: { t, a: v(pk[0]), b: v(pk[1]), r: v(pk[2]), c: Date.now() } }); save(); paintCombos(); }, [id, t, pk]);
    await mk(a, 'my-offaaa', 'Made on A'); await mk(p, 'my-offbbb', 'Made on B');
    ok('(offline: each phone keeps its combo as unsent)', await live(a, () => !remoteTimer && !pushing && dirtyAt() > 0) && await live(p, () => !remoteTimer && !pushing && dirtyAt() > 0));
    await a.context().setOffline(false); await ctxB.setOffline(false);
    const all3 = ids => ids.every(k => S.cmb[k] && typeof S.cmb[k] === 'object');
    ok('back online: both phones have all three combos', await live(a, all3, [id1, 'my-offaaa', 'my-offbbb'], 30000) && await live(p, all3, [id1, 'my-offaaa', 'my-offbbb'], 30000),
      [await a.evaluate(() => Object.keys(S.cmb)), await p.evaluate(() => Object.keys(S.cmb))]);
    await watch.saved(a); await watch.saved(p);

    // ── 3. Bree on Pip's sheet ──
    await br.goto(B + path); await br.waitForSelector('#vitals');
    ok('Bree: the sheet is read-only (VIEW) and shows Pip\'s three combos', await live(br, () => VIEW && Object.values(S.cmb || {}).filter(e => e && typeof e === 'object').length === 3));
    await br.evaluate(() => { closeTip('now'); showTab('combos'); paintCombos(); }); await watch.still(br);
    const bv = await br.evaluate(() => ({ cards: document.querySelectorAll('.mycombos .combo').length, nw: !!document.querySelector('[data-act="cbnew"]'), edit: !!document.querySelector('[data-act="cbedit"]') }));
    ok('Bree: three cards, no ＋ New combo, no Edit', bv.cards === 3 && !bv.nw && !bv.edit, bv);
    await br.evaluate(() => document.querySelector('.mycombos').scrollIntoView()); await watch.still(br); await br.screenshot({ path: OUT + '/combos-e2e-390.png' });
    const atok = JSON.parse(auth).token, btok = await br.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    const rec = (await api('/api/collections/play/records?filter=' + encodeURIComponent("character='" + a.cid + "'"), { headers: { Authorization: atok } })).j.items[0];
    const st = Object.assign({}, rec.state, { cmb: Object.assign({}, rec.state.cmb, { 'my-breeee': { t: 'Bree was here', a: ['x', 'dash'], b: null, r: ['x', 'dodge'] /* (no c: also junk) */ } }) });
    const bw = await api('/api/collections/play/records/' + rec.id, { method: 'PATCH', headers: { Authorization: btok }, body: JSON.stringify({ state: st }) });
    ok('Bree\'s own write to Pip\'s play record is refused', bw.s >= 400, bw.s);

    // ── 4. a tag in a stored title ──
    const st2 = Object.assign({}, rec.state, { cmb: Object.assign({}, rec.state.cmb, { [id1]: Object.assign({}, rec.state.cmb[id1], { t: '<b>Bold</b> move' }) }) });
    const tw = await api('/api/collections/play/records/' + rec.id, { method: 'PATCH', headers: { Authorization: atok }, body: JSON.stringify({ state: st2 }) });
    ok('a stored title with a tag in it is refused by the server', tw.s >= 400, tw);

    // ── 5. a DM's gift weapon never reaches a picker or S.cmb ──
    const it = (await watch.call(d, '/api/homebrew', { table: tid, name: GIFT, filter: 'Weapon', base: 'Shortsword', rarity: 'Rare', text: 'An invented blade for the tests.', sheet: { damage: '1d6', dmgType: 'Piercing', props: ['Finesse', 'Light'] } })).j.item || {};
    const g = await watch.call(d, '/api/homebrew/' + it.id + '/give', { table: tid, to: [a.cid] });
    ok('(the DM gives Pip a homebrew weapon)', g.s === 200, g);
    await a.reload(); await a.waitForSelector('#vitals'); await a.evaluate(() => { showTab('gear'); return typeof giftsLoad === 'function' && giftsLoad(); }); await watch.still(a);
    await a.click('.giftcard [data-g="accept"]');
    ok('(Pip accepts it: "From the DM")', await live(a, n => DATA.inventory.some(i => i.name === n && i.dm), GIFT));
    const k = await a.evaluate(n => DATA.inventory.find(i => i.name === n).id, GIFT);
    await a.click('[data-act="itemeq"][data-id="' + k + '"]');
    ok('(…and equips it: a weapon on the sheet)', await live(a, n => DATA.inventory.find(i => i.name === n).equipped === true && D.weapons.some(w => w.name === n && w.equipped), GIFT));
    const none = pg => pg.evaluate(n => !JSON.stringify(cmbPicks()).includes(n) && !JSON.stringify(S.cmb).includes(n), GIFT);
    ok('private gift: in no picker, not in S.cmb', await none(a));
    const menu = async sel => { await a.evaluate(s => { const m = document.querySelector(s).closest('.gmenu'); if (m.hidden) document.querySelector('[aria-controls="' + m.id + '"]').click(); }, sel); await a.click(sel); };
    await menu('.gmenu [data-g="party"]'); await live(a, n => DATA.inventory.some(i => i.name === n && i.party), GIFT);
    ok('shown to the party: in no picker, not in S.cmb', await none(a));
    await menu('.gmenu [data-g="party"]'); await live(a, n => DATA.inventory.some(i => i.name === n && !i.party), GIFT);
    ok('hidden again: in no picker, not in S.cmb', await none(a));
    // the dialog itself, opened now, offers it nowhere
    await a.evaluate(() => { showTab('combos'); }); await watch.still(a); await a.click('[data-act="cbnew"]'); await a.waitForSelector('.cbmodal');
    ok('the open dialog offers it in no picker', await a.evaluate(n => ![...document.querySelectorAll('.cbmodal option')].some(o => o.textContent.includes(n)), GIFT));
    await a.click('.cbmodal [data-i="close"]'); await watch.saved(a);
    const rec2 = (await api('/api/collections/play/records/' + rec.id, { headers: { Authorization: atok } })).j;
    ok('the stored play record has the combos and no gift name in them', rec2.state && rec2.state.cmb && rec2.state.cmb[id1] && !JSON.stringify(rec2.state.cmb).includes(GIFT), rec2.state && rec2.state.cmb);
    ok('no page errors', !a.errs.length && !p.errs.length && !br.errs.length, [a.errs, p.errs, br.errs]);
  } catch (e) { ok('crashed: ' + e.message, false); console.error(e); }
  finally { await b.close(); }
})();
