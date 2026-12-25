// The 📈 Grow tab (src/engine/11b-grow.js) and its plan (S.plan, src/engine/03-play-state.js), on invented characters
// only: the web tests' D&D Beyond answers (tools/test/fixtures/ddb, Corwin Tidewell, Pip Mossbottom, Kestra Galeborn),
// changed per case and compacted by the engine as the page loads (so the next levels' features, DATA.classes[].next,
// come from compact() as on a real sync), and the compact fixture sheet rogue-fighter for an older saved sheet.
//   • compact(): the next levels' features kept (name, level, short plain text), no markup, size well under the
//     server's 512 KB with the largest fixture and a level-1-in-three-classes worst case;
//   • a single-class caster (slots, cantrips, prepared spells change), a martial (ASI level, Extra Attack), a multiclass
//     (each class's line and the mix; slots by the multiclass caster level), the third casters (Eldritch Knight,
//     Arcane Trickster: cantrips and spells by their subclass table), the 2014 rules (spells known, or prepared by the
//     ability + level formula; the dip card's note; the dips' 2014 level 1, without Weapon Mastery), no subclass yet (the choice level), level
//     18 (capped at 20) and 20 (the top), multiclass prerequisites met / not met (and the current classes' own), an
//     older saved sheet without the next levels (says ☰ → Sync, still counts HP and ASI levels);
//   • a character's own pack (the test-only packs/quillfeather.js): the universal Grow tab once, after Traits (invented data);
//   • the plan: ★ / un-★ a pathway, marks per level (ASI or feat, the ASI's abilities (#22), feat, subclass, aims), kept over a reload and over a
//     D&D Beyond sync (a new syncedAt resets the tracker but not the plan), two devices' plans merged entry by entry,
//     junk and oversized input cleaned, escaping, a shared sheet (VIEW) shows the plan but can't change it
//     (and its intro doesn't invite a ★);
//   • screenshots at 390 px, dark and light, in two looks (the pirate look and the web app's Fantasy look), as grow-*.png in $OUT.
// Run: node tools/test/grow.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, offlineExternal, OUT, DIST, url, WEB } = require('./lib');
// a raw D&D Beyond fixture, changed by edit(d.data), as a sheet named name
const raw = (id, name, edit) => fixtureSheet('../ddb/' + id, d => { if (edit) edit(d.data); }, 'grow-' + name);
// a sheet page holding exactly this compact DATA (JSON text): its syncedAt stays the same over a reload
function compactPage(json, name){
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), f = path.join(OUT, 'fixture-grow-' + name + '.html');
  fs.writeFileSync(f, src.replace(/(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + json + b)); return f;
}
const lv = (d, name, level) => { const c = d.classes.find(x => x.definition.name === name); c.level = level; return c; };
const only = (d, ...names) => { d.classes = d.classes.filter(c => names.includes(c.definition.name)); if (!d.classes.some(c => c.isStartingClass)) d.classes[0].isStartingClass = true; };
const stat = (d, id, v) => { d.stats.find(s => s.id === id).value = v; };
const openGrow = async p => { await p.evaluate(() => document.querySelector('[data-tab="grow"]').click()); await p.waitForTimeout(500); };
const growText = p => p.evaluate(() => document.querySelector('[data-panel="grow"]').innerText);
// a path's steps, compactly: [{name, to, L, asi, pick, feats, slots, pact, cant, prep, spellKind, pb}]
const paths = (p, n) => p.evaluate(n => growPaths(n).map(x => ({ id: x.id, steps: x.steps.map(s => ({ name: s.name, to: s.to, L: s.L, asi: s.asi, pick: s.pick, key: s.key, feats: s.feats && s.feats.map(f => f.n),
  slots: s.slots, pact: s.pact, cant: s.cant, prep: s.prep, spellKind: s.spellKind, pb: s.pb })) })), n);
const TAG = /<\s*[a-zA-Z!/?]/;   // the server's markup check (server/pb_hooks/ddb_utils.js assertNoMarkup)

withBrowser(async browser => {
  // ── stored data: what compact() keeps, its size and no markup ──────────────────────────────────────────────
  {
    const p = await openSheet(browser, raw('900000003', 'kestra'));
    const big = await p.evaluate(() => ({ len: JSON.stringify(DATA).length, next: DATA.classes.map(k => k.next.length), errs: 0 }));
    check('stored data: Kestra (Sorcerer 8 / Warlock 6 / Bard 6, level 20, the largest fixture) keeps no next levels and stays far under 512 KB', big.next.every(n => n === 0) && big.len < 200000, big);
    await p.close2();
    const q = await openSheet(browser, raw('900000003', 'kestra-111', d => { d.classes.forEach(c => { c.level = 1; }); }));
    const low = await q.evaluate(() => { const j = JSON.stringify(DATA), nx = JSON.stringify(DATA.classes.map(k => k.next));
      return { len: j.length, nextLen: nx.length, n: DATA.classes.map(k => k.next.length), maxT: Math.max(...DATA.classes.flatMap(k => k.next.map(f => f.t.length))),
        levels: DATA.classes.map(k => [k.level, Math.min(...k.next.map(f => f.l)), Math.max(...k.next.map(f => f.l))]), json: j }; });
    check('stored data: a level 1 / 1 / 1 multiclass keeps 5 levels ahead per class, ≤ 16 entries, texts ≤ 242 characters', low.n.every(n => n > 0 && n <= 16) && low.maxT <= 242 && low.levels.every(([l, a, b]) => a === 2 && b <= 6), { n: low.n, maxT: low.maxT, levels: low.levels });
    check('stored data: the next levels add under 20 KB, the whole sheet well under 512 KB (' + low.len + ' bytes, next ' + low.nextLen + ')', low.nextLen < 20000 && low.len < 250000, { len: low.len, next: low.nextLen });
    check('stored data: no markup the server would refuse', !TAG.test(low.json) && !/\\u003c/i.test(low.json));
    check('stored data: no page errors', !q.errs.length, q.errs); await q.close2();
  }

  // ── a single-class caster: Kestra as a Sorcerer 8 ─────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, raw('900000003', 'sorc8', d => only(d, 'Sorcerer')));
    await openGrow(p);
    const [all] = await paths(p, 3), s = all.steps;
    check('caster: Sorcerer 9 gets a third 4th-level slot and a 5th-level slot (full caster 8 → 9: 4·3·3·2 → 4·3·3·3·1)', JSON.stringify(s[0].slots) === JSON.stringify([[4, 2, 3], [5, 0, 1]]), s[0]);
    check('caster: Sorcerer 10 gets a cantrip (5 → 6) and a prepared spell', JSON.stringify(s[1].cant) === JSON.stringify([5, 6]) && s[1].prep && s[1].prep[1] > s[1].prep[0], s[1]);
    check('caster: proficiency bonus +4 at level 9', JSON.stringify(s[0].pb) === JSON.stringify([3, 4]), s[0].pb);
    const t = await growText(p);
    check('caster: the tab says the slots, cantrips and prepared spells', /Spell slots: 4th level 2 → 3, 5th level 0 → 1/.test(t) && /Cantrips known 5 → 6/.test(t) && /Spells prepared/.test(t), t.slice(0, 800));
    check('caster: no Dip row for its own class, a dip row for Wizard', await p.evaluate(() => { const n = [...document.querySelectorAll('.growdip .trn')].map(x => x.textContent); return !n.some(x => /Sorcerer/.test(x)) && n.some(x => /Wizard/.test(x)); }));
    check('caster: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── third casters: Corwin as an Eldritch Knight 9 and an Arcane Trickster 3 (subclass names changed; 2024) ──
  {
    const p = await openSheet(browser, raw('900000001', 'ek9', d => { only(d, 'Fighter'); lv(d, 'Fighter', 9).subclassDefinition.name = 'Eldritch Knight'; }));
    await openGrow(p);
    const [all] = await paths(p, 3), s = all.steps;
    check('third caster: Eldritch Knight 10 gets a cantrip (2 → 3) and a prepared spell (6 → 7), on top of its slots', JSON.stringify(s[0].cant) === '[2,3]' && JSON.stringify(s[0].prep) === '[6,7]' && s[0].slots.length > 0, s[0]);
    check('third caster: Eldritch Knight 11 one more prepared spell (7 → 8), 12 none', JSON.stringify(s[1].prep) === '[7,8]' && !s[1].cant && !s[2].prep && !s[2].cant, s.slice(1));
    const t = await growText(p);
    check('third caster: the tab says "Cantrips known 2 → 3" and "Spells prepared 6 → 7" (2024 rules)', /Cantrips known 2 → 3/.test(t) && /Spells prepared 6 → 7/.test(t) && !/Spells known/.test(t), t.slice(0, 900));
    for (const scheme of ['dark', 'light']) {
      await p.emulateMedia({ colorScheme: scheme }); await p.waitForTimeout(150);
      await p.evaluate(() => { const st = document.querySelector('[data-panel="grow"] .growstep'); scrollTo(0, st.getBoundingClientRect().top + scrollY - document.querySelector('.top').offsetHeight - 8); }); await p.waitForTimeout(150);
      await p.screenshot({ path: path.join(OUT, 'grow-third-caster-' + scheme + '.png') });
    }
    check('third caster: no page errors', !p.errs.length, p.errs); await p.close2();
    const q = await openSheet(browser, raw('900000001', 'at3', d => { only(d, 'Rogue'); lv(d, 'Rogue', 3).subclassDefinition.name = 'Arcane Trickster'; }));
    await openGrow(q);
    const [at] = await paths(q, 3);
    check('third caster: Arcane Trickster 4 → one more prepared spell (3 → 4); 10 is where the cantrip comes', JSON.stringify(at.steps[0].prep) === '[3,4]' && !at.steps[0].cant, at.steps[0]);
    check('third caster: a Battle Master (no spells) still has none', await q.evaluate(() => { const k = { name: 'Fighter', level: 3, sub: 'Battle Master', ed: 2024 }; return growTable(k) === null; }));
    // the Artificer (not in the SRD; numbers from the class tables): 2024 prepares 2 at level 1, 9 at 9, 15 at 20, with
    // cantrips 2 → 3 at 10 → 4 at 14; 2014 prepares INT modifier + half its level (at least 1)
    const art = await q.evaluate(() => { const a = growTable({ name: 'Artificer', level: 1, ed: 2024 }), b = growTable({ name: 'Artificer', level: 1, ed: 2014 });
      return { a1: a && a.n(1), a9: a && a.n(9), a20: a && a.n(20), c9: a && growCant(a, 9), c10: a && growCant(a, 10), c14: a && growCant(a, 14), kindA: a && a.kind, b1: b && b.n(1), b8: b && b.n(8), kindB: b && b.kind }; });
    check('Artificer: 2024 prepared 2 / 9 / 15 at levels 1 / 9 / 20, cantrips 2 → 3 at 10 → 4 at 14; 2014 by INT + half the level', art.a1 === 2 && art.a9 === 9 && art.a20 === 15 && art.c9 === 2 && art.c10 === 3 && art.c14 === 4 && art.kindA === 'prep' && art.kindB === 'prep' && art.b1 >= 1 && art.b8 > art.b1, art);
    check('third caster (Arcane Trickster): no page errors', !q.errs.length, q.errs); await q.close2();
  }

  // ── the 2014 rules: Kestra as a 2014 Sorcerer 8 and a 2014 Wizard 8 (sources changed, no Epic Boon) ───────────
  {
    const to2014 = d => d.classes.forEach(c => { c.definition.sources = [{ sourceId: 1 }]; c.classFeatures = (c.classFeatures || []).filter(f => !(f.definition && f.definition.name === 'Epic Boon')); });
    const p = await openSheet(browser, raw('900000003', 'sorc8-2014', d => { only(d, 'Sorcerer'); to2014(d); }));
    await openGrow(p);
    const [all] = await paths(p, 3), s = all.steps;
    check('2014: the sheet’s class is on the 2014 rules', await p.evaluate(() => DATA.classes[0].ed === 2014));
    check('2014: Sorcerer 9 knows one more spell (9 → 10), Sorcerer 10 a cantrip (5 → 6) and a spell (10 → 11), 11 one more (11 → 12)',
      JSON.stringify(s[0].prep) === '[9,10]' && s[0].spellKind === 'known' && JSON.stringify(s[1].cant) === '[5,6]' && JSON.stringify(s[1].prep) === '[10,11]' && JSON.stringify(s[2].prep) === '[11,12]', s);
    const t = await growText(p);
    check('2014: the tab says "Spells known", not "Spells prepared"', /Spells known 9 → 10/.test(t) && /Cantrips known 5 → 6/.test(t) && !/Spells prepared/.test(t), t.slice(0, 900));
    check('2014: the dip card says these are the 2014 level 1 features and where the dip proficiencies are', /2014 rules’ level 1 features/.test(t) && /proficiencies a multiclass dip adds/.test(t));
    // (AppTester-04 report, 8 Nov: the 2014 dips named Weapon Mastery, a 2024 rule)
    const dip14 = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.growdip')].map(x => [x.querySelector('.trn').textContent.replace(/^\S*\s/, ''), x.querySelector('.trbody').textContent.replace(/\s+/g, ' ')])));
    check('2014: the dips’ level 1 is the 2014 one: no Weapon Mastery, a Fighting Style (not a feat), Divine Sense, Favored Enemy, a Divine Domain',
      !Object.values(dip14).some(x => /Weapon Mastery/.test(x)) && /A Fighting Style and Second Wind/.test(dip14.Fighter) && /Divine Sense/.test(dip14.Paladin)
      && /Favored Enemy and Natural Explorer/.test(dip14.Ranger) && /Divine Domain/.test(dip14.Cleric) && /Thieves’ Cant\./.test(dip14.Rogue) && /Bardic Inspiration/.test(dip14.Bard), dip14);
    check('2014 (Sorcerer): no page errors', !p.errs.length, p.errs); await p.close2();
    const q = await openSheet(browser, raw('900000003', 'wiz8-2014', d => { only(d, 'Sorcerer'); to2014(d); d.classes[0].definition.name = 'Wizard'; }));
    await openGrow(q);
    const [wz] = await paths(q, 3), m = await q.evaluate(() => D.mod.int);
    const want = l => Math.max(1, m + l);
    check('2014: a Wizard prepares INT modifier + level (' + (m >= 0 ? '+' : '') + m + '): 9 → ' + want(9) + ', 10 → ' + want(10),
      JSON.stringify(wz.steps[0].prep) === JSON.stringify([want(8), want(9)]) && JSON.stringify(wz.steps[1].prep) === JSON.stringify([want(9), want(10)]) && JSON.stringify(wz.steps[1].cant) === '[4,5]', wz.steps);
    check('2014: a Paladin prepares nothing at 1, then CHA + half its level (at least 1); a Ranger knows 2 spells at 2; a 2014 Eldritch Knight "knows" its spells', await q.evaluate(() => {
      const pal = growTable({ name: 'Paladin', ed: 2014 }), rng = growTable({ name: 'Ranger', ed: 2014 }), ek = growTable({ name: 'Fighter', sub: 'Eldritch Knight', ed: 2014 });
      return pal.n(1) === 0 && pal.n(2) === Math.max(1, D.mod.cha + 1) && pal.n(5) === Math.max(1, D.mod.cha + 2) && rng.n(1) === 0 && rng.n(2) === 2 && ek.kind === 'known' && ek.n(3) === 3 && ek.n(20) === 13; }));
    // the count uses today's modifier: the tab names the ability and the modifier, and that raising it adds more (Menno's go, 9 Nov)
    const wt = await growText(q);
    check('2014 (Wizard): "Spells prepared … with your Intelligence modifier of today (' + (m >= 0 ? '+' : '') + m + '). Raising Intelligence adds more."',
      new RegExp('Spells prepared ' + want(8) + ' → ' + want(9) + ', with your Intelligence modifier of today \\(' + (m >= 0 ? '\\+' : '') + m + '\\)\\. Raising Intelligence adds more').test(wt), wt.slice(0, 900));
    check('2014 (Wizard): no page errors', !q.errs.length, q.errs); await q.close2();
    // ── #22: My plan records which abilities an ASI raises; the 2014 prepared counts follow it ──
    // a 2014 Cleric 3 with Wisdom 14 (+2): +2 Wisdom at Cleric 4 makes it 16 (+3) from level 4 on
    const c = await openSheet(browser, raw('900000003', 'cle3-2014', d => { only(d, 'Sorcerer'); to2014(d); d.classes[0].definition.name = 'Cleric'; d.classes[0].level = 3; stat(d, 5, 14); }));
    await openGrow(c);
    const cw = await c.evaluate(() => D.mod.wis), [cl0] = await paths(c, 3), base = l => Math.max(1, cw + l);
    check('#22: before any pick, Cleric 5 prepares today’s WIS ' + (cw >= 0 ? '+' : '') + cw + ' + 5 = ' + base(5) + ', with the "of today" note',
      JSON.stringify(cl0.steps[1].prep) === JSON.stringify([base(4), base(5)]) && /with your Wisdom modifier of today/.test(await growText(c)), cl0.steps);
    // ★ the pathway and pick "Ability scores", then "+2 Wisdom" from the list, as a player would
    await c.evaluate(() => growStar('all:Cleric')); await c.waitForTimeout(200);
    await c.evaluate(() => { document.querySelector('details.growedit[data-gk="Cleric|4|"]').open = true; document.querySelector('[data-act="gmark"][data-k="Cleric|4|asi"][data-v="asi"]').click(); });
    await c.waitForTimeout(200);
    await c.evaluate(() => { const s = document.querySelector('select[data-gmark="Cleric|4|ab"]'); s.value = 'wis'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await c.waitForTimeout(300);
    const [cl1] = await paths(c, 3), ct = await growText(c), up = cw + 1;
    check('#22: the plan stores the pick as "Cleric|4|ab" = "wis", next to the ASI mark', await c.evaluate(() => S.plan['Cleric|4|asi'] === 'asi' && S.plan['Cleric|4|ab'] === 'wis'));
    check('#22: +2 WIS at Cleric 4 → level 4 counts ' + base(3) + ' → ' + Math.max(1, up + 4) + ', level 5 follows it (' + Math.max(1, up + 4) + ' → ' + Math.max(1, up + 5) + ')',
      JSON.stringify(cl1.steps[0].prep) === JSON.stringify([base(3), Math.max(1, up + 4)]) && JSON.stringify(cl1.steps[1].prep) === JSON.stringify([Math.max(1, up + 4), Math.max(1, up + 5)]), cl1.steps);
    check('#22: the level says "+2 Wisdom" in plain words, and the count says the plan’s modifier without the "of today" note',
      /(💪)?\s*\+2 Wisdom/.test(ct) && new RegExp('Spells prepared ' + Math.max(1, up + 4) + ' → ' + Math.max(1, up + 5) + ', with the Wisdom modifier your plan gives \\(\\+' + up + '\\)').test(ct) && !/modifier of today/.test(ct), ct.slice(0, 1400));
    // +1/+1 and the cap: +1 Wisdom and +1 Charisma leaves 15 (+2), so the counts are today's again; a score at 20 stays at 20
    const more = await c.evaluate(() => { growSet('Cleric|4|ab', 'cha+wis'); const a = growPaths(3)[0].steps[1].prep;
      const cap = growModAt('wis', { wis: 2 }), was = D.score.wis; D.score.wis = 20; const c20 = growModAt('wis', { wis: 2 }) === D.mod.wis; D.score.wis = 19; const c19 = growModAt('wis', { wis: 2 }) - D.mod.wis; D.score.wis = was;
      return { a, cap, c20, c19, txt: document.querySelector('[data-panel="grow"]').innerText }; });
    check('#22: +1 Wisdom and +1 Charisma: WIS 15 keeps today’s modifier for the count; shown as "+1 Wisdom and +1 Charisma"',
      JSON.stringify(more.a) === JSON.stringify([base(4), base(5)]) && /\+1 Wisdom and \+1 Charisma/.test(more.txt), more.a);
    check('#22: an ASI raises a score to 20 at most (14 → 16 is +1; 19 → 20 is +1 on today; 20 stays)', more.cap === cw + 1 && more.c20 && more.c19 === 1, more);
    // a feat at that level raises nothing here, even with an ability still stored
    const feat = await c.evaluate(() => { growSet('Cleric|4|ab', 'wis'); growSet('Cleric|4|asi', 'feat'); return growPaths(3)[0].steps[1].prep; });
    check('#22: a feat at Cleric 4 raises nothing (the stored ability is ignored)', JSON.stringify(feat) === JSON.stringify([base(4), base(5)]), feat);
    // old plans and bad values: a plan without the pick loads as before; anything not one or two abilities is dropped
    const old = await c.evaluate(() => {
      const plan = { path: 'all:Cleric', 'Cleric|4|asi': 'asi', 'Cleric|8|asi': 'asi', 'Cleric|8|ab': 'luck', 'Cleric|12|asi': 'asi', 'Cleric|12|ab': 'wis+wis', 'Cleric|16|asi': 'asi', 'Cleric|16|ab': 'str+dex+con',
        'Cleric|5|ab': 42, 'Cleric|6|ab': '<b>', 'Cleric|9|ab': 'CHA+WIS', 'Cleric|10|ab': '', 'Cleric|11|ab': 'Int' };
      const s = normalizeState(Object.assign(JSON.parse(JSON.stringify(S)), { plan })); return s.plan; });
    check('#22: an old plan without the pick still loads (path and ASI marks kept)', old.path === 'all:Cleric' && old['Cleric|4|asi'] === 'asi' && old['Cleric|8|asi'] === 'asi' && !('Cleric|4|ab' in old), old);
    check('#22: bad picks are dropped (unknown, the same ability twice, three, not text, markup); a mixed-case pair is stored in one form; a cleared pick stays',
      !['Cleric|8|ab', 'Cleric|12|ab', 'Cleric|16|ab', 'Cleric|5|ab', 'Cleric|6|ab'].some(k => k in old) && old['Cleric|9|ab'] === 'wis+cha' && old['Cleric|10|ab'] === '' && old['Cleric|11|ab'] === 'int', old);
    check('#22: no page errors', !c.errs.length, c.errs); await c.close2();
  }

  // ── a martial: Corwin as a Fighter 3 ─────────────────────────────────────────────────────────────────────
  {
    const p = await openSheet(browser, raw('900000001', 'fighter3', d => only(d, 'Fighter')));
    await openGrow(p);
    const [all] = await paths(p, 3), s = all.steps;
    check('martial: Fighter 4 is an ASI level (from D&D Beyond’s list), a key step', s[0].asi === 'asi' && s[0].key, s[0]);
    check('martial: Fighter 5 brings Extra Attack, a key step', s[1].feats.includes('Extra Attack') && s[1].key, s[1]);
    check('martial: Fighter 6 is another ASI level', s[2].asi === 'asi', s[2]);
    check('martial: no spell slots anywhere', s.every(x => !x.slots.length && !x.pact && !x.cant && !x.prep));
    const t = await growText(p);
    check('martial: hit points on average with the d10 and CON', /hit points on average \(d10 [+−-]\d+ CON\)/.test(t), t.slice(0, 600));
    // the feature text opens and has no template code left
    const txt = await p.evaluate(() => { const d = [...document.querySelectorAll('[data-panel="grow"] .growf')].find(x => /Extra Attack/.test(x.textContent)); d.open = true; return d.querySelector('.trbody').textContent; });
    check('martial: a feature’s short text from D&D Beyond, without {{…}}', txt.length > 20 && !/\{\{/.test(txt), txt);
    check('martial: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── a multiclass: Kestra as Sorcerer 3 / Warlock 1 / Bard 2 (casters together; Pact Magic apart) ─────────────
  {
    const p = await openSheet(browser, raw('900000003', 'multi', d => { lv(d, 'Sorcerer', 3); lv(d, 'Warlock', 1); lv(d, 'Bard', 2); }));
    await openGrow(p);
    const ps = await paths(p, 3), ids = ps.map(x => x.id);
    check('multiclass: a line per class and the mix', JSON.stringify(ids) === JSON.stringify(['all:Sorcerer', 'all:Warlock', 'all:Bard', 'mix']), ids);
    const sorc = ps[0].steps[0], bard = ps[2].steps[0], wl = ps[1].steps[0];
    check('multiclass: Sorcerer 4 makes caster level 6 (Sorcerer 3 + Bard 2 → 3 + 3): 3rd-level slots 2 → 3', JSON.stringify(sorc.slots) === JSON.stringify([[3, 2, 3]]), sorc);
    check('multiclass: Bard 3 counts the same way', JSON.stringify(bard.slots) === JSON.stringify([[3, 2, 3]]), bard);
    check('multiclass: Warlock 2 adds Pact Magic, not shared slots', !wl.slots.length && wl.pact && wl.pact[0].n === 1 && wl.pact[1].n === 2, wl);
    const mix = ps[3].steps;
    check('multiclass: the mix gives each new level to the lowest class (Warlock first)', mix[0].name === 'Warlock' && mix.every(s => ['Sorcerer', 'Warlock', 'Bard'].includes(s.name)), mix.map(s => s.name + ' ' + s.to));
    const lines = await p.evaluate(() => [...document.querySelectorAll('.growpath')].map(x => x.querySelectorAll('.growlines li').length));
    check('multiclass: four pathways shown, three lines each', JSON.stringify(lines) === '[3,3,3,3]', lines);
    // #1112: every heading on the tab has one of the app's own drawings (web/icons.js swaps the emoji that src/icons.json knows)
    const heads = await p.evaluate(() => [...document.querySelectorAll('[data-panel="grow"] .growcard h2 .emo')].map(x => x.querySelector('svg.ic') ? 'drawn' : x.textContent));
    check('every Grow heading has a drawn icon, no emoji', heads.length >= 3 && heads.every(h => h === 'drawn'), heads);
    check('multiclass: each class has its own card when there’s no plan', await p.evaluate(() => document.querySelectorAll('[data-panel="grow"] .growcard .plan').length === 3));
    check('multiclass: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── no subclass yet: Corwin as a Fighter 2 without a subclass ─────────────────────────────────────────────
  {
    const p = await openSheet(browser, raw('900000001', 'nosub', d => { only(d, 'Fighter'); const c = lv(d, 'Fighter', 2); c.subclassDefinition = null; c.subclassDefinitionId = null;
      c.classFeatures = c.classFeatures.filter(f => !f.definition.isSubClassFeature); }));
    await openGrow(p);
    const [all] = await paths(p, 3);
    check('no subclass: Fighter 3 is the subclass choice ("Fighter Subclass" in D&D Beyond’s list), a key step', all.steps[0].pick && all.steps[0].key && !all.steps[1].pick, all.steps.map(s => [s.to, s.pick]));
    const t = await growText(p);
    check('no subclass: "Choose your subclass … your book or D&D Beyond has the options"', /Choose your subclass/.test(t) && /has the options for Fighter/.test(t), t.slice(0, 900));
    check('no subclass: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── level 18 (capped at 20) and level 20 (the top) ───────────────────────────────────────────────────────
  {
    let p = await openSheet(browser, raw('900000001', 'lv18', d => { lv(d, 'Rogue', 10); lv(d, 'Fighter', 8); }));
    await openGrow(p);
    await p.evaluate(() => document.querySelector('[data-act="grown"][data-n="5"]').click()); await p.waitForTimeout(300);
    const ps = await paths(p, 5);
    check('level 18: 5 levels ahead stops at level 20 (two steps per path)', ps.every(x => x.steps.length === 2 && x.steps[1].L === 20), ps.map(x => x.steps.map(s => s.L)));
    check('level 18: the look-ahead 5 is pressed and kept for this device', await p.evaluate(() => ui.growN === 5 && document.querySelector('[data-act="grown"][data-n="5"]').getAttribute('aria-pressed') === 'true'));
    check('level 18: no page errors', !p.errs.length, p.errs); await p.close2();
    p = await openSheet(browser, raw('900000003', 'lv20'));
    await openGrow(p);
    const t = await growText(p);
    check('level 20: the top of the road, no pathways or dips', /Level 20: the top of the road/.test(t) && !/Pathways/.test(t) && !/Dip into/.test(t), t.slice(0, 400));
    check('level 20: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── multiclass prerequisites ─────────────────────────────────────────────────────────────────────────────
  {
    let p = await openSheet(browser, raw('900000001', 'prereq', d => { stat(d, 1, 15); stat(d, 2, 14); stat(d, 6, 8); stat(d, 5, 10); }));
    await openGrow(p);
    const r = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.growdip')].map(x => [x.querySelector('.trn').textContent.replace(/^\S*\s/, ''), x.querySelector('.chip').textContent])));
    const sc = await p.evaluate(() => D.score);
    check('dip: STR ' + sc.str + ' → Barbarian: you qualify; CHA ' + sc.cha + ' → Bard needs CHA 13; WIS ' + sc.wis + ' → Monk needs WIS 13 only',
      r.Barbarian === 'You qualify' && r.Bard === 'Needs CHA 13' && r.Monk === 'Needs WIS 13', { r, sc });
    check('dip: no warning about the current classes (Rogue DEX, Fighter STR or DEX met)', await p.evaluate(() => !document.querySelector('.growwarn')));
    // a Bard dip's level 1 adds a 1st-level caster: 2 slots of the 1st level (from none)
    const bard = await p.evaluate(() => { const d = [...document.querySelectorAll('.growdip')].find(x => /Bard/.test(x.textContent)); return d.querySelector('.trbody').textContent; });
    check('dip (2024): Barbarian’s and Fighter’s level 1 include Weapon Mastery', await p.evaluate(() => [...document.querySelectorAll('.growdip')].filter(x => /Barbarian|Fighter/.test(x.querySelector('.trn').textContent)).every(x => /Weapon Mastery/.test(x.textContent))));
    check('dip: Bard’s level 1 from the SRD, its hit die and the slots it would give', /Bardic Inspiration/.test(bard) && /Hit die d8/.test(bard) && /1st level 0 → 2/.test(bard), bard);
    check('dip: no page errors', !p.errs.length, p.errs); await p.close2();
    // DEX 10 (a Rogue's own prerequisite) and STR 10: nobody can multiclass, the card says why
    p = await openSheet(browser, raw('900000001', 'prereq-no', d => { stat(d, 1, 10); stat(d, 2, 10); stat(d, 6, 15); }));
    await openGrow(p);
    const no = await p.evaluate(() => ({ dex: D.score.dex, warn: (document.querySelector('.growwarn') || {}).textContent || '', ok: [...document.querySelectorAll('.growdip .chip')].filter(c => c.textContent === 'You qualify').length,
      bard: [...document.querySelectorAll('.growdip')].find(x => /Bard/.test(x.textContent)).querySelector('.chip').textContent }));
    check('dip: below DEX 13 the Rogue can’t leave: a warning, nobody qualifies, the chip names what’s missing',
      no.dex < 13 && /Rogue: DEX 13/.test(no.warn) && no.ok === 0 && /DEX 13/.test(no.bard), no);
    check('dip (not met): no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── an older saved sheet (no next levels): rogue-fighter ─────────────────────────────────────────────────
  {
    const p = await openSheet(browser, 'rogue-fighter');
    await openGrow(p);
    const t = await growText(p);
    check('old sheet: says ☰ → Sync once, still shows hit points and the ASI levels (Rogue 4, Fighter 4)', /☰ → Sync once/.test(t) && /hit points on average/.test(t) && (t.match(/Ability Score Improvement or a feat/g) || []).length >= 2, t.slice(0, 900));
    check('old sheet: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── a character's own pack (test-only quillfeather), on invented data ───────────────────────────────────────────────────────────────────────
  {
    const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), data = fs.readFileSync(path.join(__dirname, 'fixtures', 'sheets', 'rogue-fighter.json'), 'utf8').trim();
    const pack = fs.readFileSync(path.join(__dirname, '..', '..', 'packs', 'quillfeather.js'), 'utf8'), f = path.join(OUT, 'fixture-grow-own-pack.html');
    fs.writeFileSync(f, src.replace(/<script id="trial-brute-data" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="quillfeather-data" type="application/json">' + data + '</script>')
      .replace(/<script id="pack">[\s\S]*?<\/script>/, () => '<script id="pack">' + pack + '</script>'));
    const p = await openSheet(browser, f);
    const r = await p.evaluate(() => ({ id: PACK.id, tabs: [...document.querySelectorAll('[data-tab]')].map(t => t.dataset.tab), panels: Object.keys(PACK.panels || {}) }));
    check('own pack: no Brew tab, one Grow tab after Traits, no Grow or Brew panel of its own', r.id === 'quillfeather' && !r.tabs.includes('brew') && r.tabs.filter(t => t === 'grow').length === 1
      && r.tabs.indexOf('grow') === r.tabs.indexOf('traits') + 1 && !r.panels.includes('grow') && !r.panels.includes('brew'), r);
    await openGrow(p);
    check('own pack: the universal Grow tab (The road ahead, Pathways)', /The road ahead/.test(await growText(p)) && /Pathways/.test(await growText(p)));
    check('own pack: no page errors', !p.errs.length, p.errs); await p.close2();
  }

  // ── the plan ─────────────────────────────────────────────────────────────────────────────────────────────
  // a compact copy of Corwin (Rogue 3 / Fighter 3), so a reload keeps its syncedAt
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
  await offlineExternal(ctx);
  let p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(url(raw('900000001', 'plan-src'))); await p.waitForTimeout(900);
  const compactJson = await p.evaluate(() => { const d = JSON.parse(JSON.stringify(DATA)); delete d.vFrom; d.syncedAt = '2026-11-04T09:00:00.000Z'; return JSON.stringify(d); });
  const planFile = compactPage(compactJson, 'plan');
  await p.goto(url(planFile)); await p.waitForTimeout(900);
  await openGrow(p);
  await p.evaluate(() => document.querySelector('[data-act="gstar"][data-p="all:Rogue"]').click()); await p.waitForTimeout(300);
  const st1 = await p.evaluate(() => ({ path: S.plan.path, first: document.querySelector('.growpath').dataset.path, mine: document.querySelector('.growpath.mine') && document.querySelector('.growpath.mine').dataset.path,
    planCard: !!document.querySelector('.growplan'), classCards: document.querySelectorAll('[data-panel="grow"] .growcard .plan').length, next: (document.querySelector('.grownext') || {}).textContent || '' }));
  check('plan: ★ All in on Rogue makes it My plan, at the top of Pathways, highlighted; the level list follows it', st1.path === 'all:Rogue' && st1.first === 'all:Rogue' && st1.mine === 'all:Rogue' && st1.planCard && st1.classCards === 1, st1);
  check('plan: the top card says what’s next ("Next: Rogue 4:")', /Next: Rogue 4:/.test(st1.next), st1.next);
  await p.evaluate(() => document.querySelector('[data-act="gstar"][data-p="mix"]').click()); await p.waitForTimeout(300);
  check('plan: ★ another pathway replaces it', await p.evaluate(() => S.plan.path === 'mix' && document.querySelectorAll('.growpath.mine').length === 1));
  await p.evaluate(() => document.querySelector('[data-act="gstar"][data-p="mix"]').click()); await p.waitForTimeout(300);
  check('plan: ★ it again: no plan, the class cards are back', await p.evaluate(() => S.plan.path === '' && !document.querySelector('.growplan') && document.querySelectorAll('[data-panel="grow"] .growcard .plan').length === 2));
  // marks: Rogue 4 is an ASI level; pick a feat and name it, aim for something at Rogue 5
  await p.evaluate(() => document.querySelector('[data-act="gstar"][data-p="all:Rogue"]').click()); await p.waitForTimeout(300);
  const fill = (k, v) => p.evaluate(([k, v]) => { const i = document.querySelector('[data-gmark="' + k + '"]'); i.closest('details').open = true; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, [k, v]);
  await p.evaluate(() => document.querySelector('[data-act="gmark"][data-k="Rogue|4|asi"][data-v="feat"]').click()); await p.waitForTimeout(200);
  await fill('Rogue|4|feat', 'Sharpshooter'); await p.waitForTimeout(200);
  await fill('Rogue|5|aim', 'Cunning Strike: Trip'); await p.waitForTimeout(200);
  const marks = await p.evaluate(() => ({ plan: S.plan, chips: [...document.querySelectorAll('.growplan .growmark')].map(c => c.textContent), next: document.querySelector('.grownext').textContent,
    lineChips: [...document.querySelectorAll('.growpath.mine .growmark')].map(c => c.textContent), open: !!document.querySelector('.growedit[open]') }));
  check('plan: marks saved per level (feat, which feat, aim) and shown as chips on the level and the pathway line',
    marks.plan['Rogue|4|asi'] === 'feat' && marks.plan['Rogue|4|feat'] === 'Sharpshooter' && marks.plan['Rogue|5|aim'] === 'Cunning Strike: Trip'
    && marks.chips.some(c => /^(🏅)?\s*Sharpshooter$/.test(c)) && marks.chips.some(c => /^(🎯)?\s*Cunning Strike: Trip$/.test(c)) && marks.lineChips.some(c => /^(🏅)?\s*Sharpshooter$/.test(c)), marks);
  check('plan: the top line says "Next: Rogue 4: Sharpshooter"', /Next: Rogue 4: Sharpshooter/.test(marks.next), marks.next);
  check('plan: the level’s box stays open after a change', marks.open);
  check('plan: the aims field offers the sheet’s own spells and actions', await p.evaluate(() => document.querySelectorAll('#growaims option').length > 0));
  await p.evaluate(() => document.querySelector('[data-act="gmark"][data-k="Rogue|4|asi"][data-v="feat"]').click()); await p.waitForTimeout(200);
  check('plan: pressing the chosen ASI-or-feat again clears it (the feat’s name stays)', await p.evaluate(() => S.plan['Rogue|4|asi'] === '' && S.plan['Rogue|4|feat'] === 'Sharpshooter'));
  await p.evaluate(() => document.querySelector('[data-act="gmark"][data-k="Rogue|4|asi"][data-v="feat"]').click()); await p.waitForTimeout(200);
  // screenshots: a starred plan with marks, pirate look dark and light, Fantasy look dark and light
  const skins = fs.readFileSync(path.join(WEB, 'engine', 'skins.css'), 'utf8');
  const snap = async (look, scheme) => {
    await p.emulateMedia({ colorScheme: scheme });
    await p.evaluate(([css, look]) => { let s = document.getElementById('test-skins'); if (!s && look !== 'pirate') { s = document.createElement('style'); s.id = 'test-skins'; s.textContent = css; document.head.appendChild(s); }
      if (look === 'pirate') document.documentElement.removeAttribute('data-skin'); else document.documentElement.setAttribute('data-skin', look);
      document.querySelectorAll('.growedit').forEach(d => { d.open = d.dataset.gk === 'Rogue|4|'; }); }, [skins, look]);
    await p.waitForTimeout(250);
    const top = await p.evaluate(() => document.querySelector('[data-panel="grow"]').getBoundingClientRect().top + scrollY - document.querySelector(".top").offsetHeight - 8);
    await p.evaluate(y => scrollTo(0, y), top); await p.waitForTimeout(150);
    await p.screenshot({ path: path.join(OUT, 'grow-plan-' + look + '-' + scheme + '.png') });
    await p.screenshot({ path: path.join(OUT, 'grow-plan-' + look + '-' + scheme + '-full.png'), fullPage: true });
  };
  for (const look of ['pirate', 'fantasy']) for (const scheme of ['dark', 'light']) await snap(look, scheme);
  await p.emulateMedia({ colorScheme: 'dark' }); await p.evaluate(() => { const s = document.getElementById('test-skins'); if (s) s.remove(); document.documentElement.removeAttribute('data-skin'); });
  // 390 px: nothing wider than the screen on the tab
  check('390 px: nothing on the Grow tab is wider than the screen', await p.evaluate(() => [...document.querySelectorAll('[data-panel="grow"] *')].every(x => x.getBoundingClientRect().right <= innerWidth + 1) && document.documentElement.scrollWidth <= innerWidth));
  check('44 px: the look-ahead buttons, stars and fields are at least 44 px tall', await p.evaluate(() => [...document.querySelectorAll('[data-act="grown"],[data-act="gstar"],[data-gmark],.growedit > summary')].filter(x => x.offsetParent).every(x => x.getBoundingClientRect().height >= 43.5)));

  // kept over a reload
  await p.reload(); await p.waitForTimeout(900); await openGrow(p);
  check('plan: kept over a reload', await p.evaluate(() => S.plan.path === 'all:Rogue' && S.plan['Rogue|4|feat'] === 'Sharpshooter' && !!document.querySelector('.growplan')));
  // a D&D Beyond sync: a new syncedAt starts the tracker over (HP back to full), the plan stays (with its change times)
  await p.evaluate(() => { S.hp = Math.max(1, S.hp - 5); save(); });
  const before = await p.evaluate(() => ({ hp: S.hp, at: S.at['plan.Rogue|4|feat'] }));
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('"syncedAt":"2026-11-04T09:00:00.000Z"', '"syncedAt":"2026-11-04T10:00:00.000Z"'));
  await p.reload(); await p.waitForTimeout(900); await openGrow(p);
  const after = await p.evaluate(() => ({ stamp: S.stamp, hp: S.hp, ddb: D.hpCur, plan: S.plan, at: S.at['plan.Rogue|4|feat'] }));
  check('plan: survives a D&D Beyond sync (the tracker starts over at D&D Beyond’s HP, the plan and its change times stay)', after.stamp === '2026-11-04T10:00:00.000Z' && after.hp === after.ddb && before.hp < after.ddb
    && after.plan.path === 'all:Rogue' && after.plan['Rogue|4|feat'] === 'Sharpshooter' && after.at === before.at, { before, after });

  // two devices: each changed a different entry since the last common copy → both kept; the same entry → the later one
  const merged = await p.evaluate(() => {
    const base = JSON.parse(JSON.stringify(S)), a = JSON.parse(JSON.stringify(S)), b = JSON.parse(JSON.stringify(S));
    a.plan['Rogue|5|aim'] = 'Hide in plain sight'; a.at['plan.Rogue|5|aim'] = tick();
    b.plan['Rogue|6|aim'] = 'Expertise in Stealth'; b.at['plan.Rogue|6|aim'] = tick();
    a.plan['Rogue|4|feat'] = 'Alert'; a.at['plan.Rogue|4|feat'] = tick();
    b.plan['Rogue|4|feat'] = 'Lucky'; b.at['plan.Rogue|4|feat'] = tick();
    const m1 = mergeState(a, b, base), m2 = mergeState(b, a, base);
    return { m1: m1.plan, same: JSON.stringify(m1.plan) === JSON.stringify(m2.plan) };
  });
  check('two devices: the plans merge entry by entry, the same either way; one entry changed on both: the later wins',
    merged.m1['Rogue|5|aim'] === 'Hide in plain sight' && merged.m1['Rogue|6|aim'] === 'Expertise in Stealth' && merged.m1['Rogue|4|feat'] === 'Lucky' && merged.same, merged);
  // and through the stored tracker (takeRemote, as the db hands it over): another device's mark appears on the tab
  await p.evaluate(() => { const r = JSON.parse(JSON.stringify(S)); r.plan['Rogue|5|sub'] = ''; r.plan['Rogue|6|aim'] = 'From the phone'; r.at['plan.Rogue|6|aim'] = tick(); takeRemote(r); });
  await p.waitForTimeout(300);
  check('two devices: a mark from another device shows on the open tab', await p.evaluate(() => S.plan['Rogue|6|aim'] === 'From the phone' && [...document.querySelectorAll('.growmark')].some(c => /From the phone/.test(c.textContent))));

  // junk and oversized input
  const junk = await p.evaluate(() => {
    const plan = { path: { evil: 1 }, '<script>': 'x', 'Rogue|4|asi': 'everything', 'Rogue|4|feat': 'A'.repeat(500), 'Rogue|5|aim': 'B'.repeat(500), 'Rogue|99|aim': 'x', 'Rogue|5|xyz': 'x', 'Rogue|6|aim': 42, 'Rogue|7|sub': 'multi\nline\u0000text' };
    for (let i = 0; i < 300; i++) plan['Fighter|' + (i % 20 + 1) + '|aim' + (i >= 20 ? 'x' + i : '')] = 'n' + i;
    const s = normalizeState(Object.assign(JSON.parse(JSON.stringify(S)), { plan }));
    const big = {}; for (let i = 1; i <= 20; i++) ['asi', 'feat', 'sub', 'aim'].forEach(k => { big['Wizard|' + i + '|' + k] = k === 'asi' ? 'asi' : 'w' + i; });
    return { plan: s.plan, n: Object.keys(keepPlan(big)).length, arr: keepPlan(['a']), str: keepPlan('x'), path: keepPlan({ path: 'all:<b>' }) };
  });
  check('junk: unknown keys, bad values and a non-text path are dropped; texts cut to 60 / 140 characters, one line',
    !('path' in junk.plan) && !('<script>' in junk.plan) && !('Rogue|4|asi' in junk.plan) && junk.plan['Rogue|4|feat'].length === 60 && junk.plan['Rogue|5|aim'].length === 140
    && !('Rogue|99|aim' in junk.plan) && !('Rogue|5|xyz' in junk.plan) && !('Rogue|6|aim' in junk.plan) && junk.plan['Rogue|7|sub'] === 'multi line text', junk.plan);
  check('junk: at most 60 entries; arrays and strings give an empty plan; a path with markup is refused',
    Object.keys(junk.plan).length <= 60 && junk.n === 60 && !Object.keys(junk.arr).length && !Object.keys(junk.str).length && !('path' in junk.path), { n: junk.n, size: Object.keys(junk.plan).length });
  // escaping: markup typed into a field is stored without "<" and shown as text
  await fill('Rogue|5|aim', '<img src=x onerror="window.__pwned=1"> & "quotes"'); await p.waitForTimeout(300);
  const esc1 = await p.evaluate(() => ({ v: S.plan['Rogue|5|aim'], img: !!document.querySelector('[data-panel="grow"] img'), pwned: !!window.__pwned,
    chip: [...document.querySelectorAll('.growmark')].map(c => c.textContent).find(t => /onerror/.test(t)) || '', json: JSON.stringify(S) }));
  check('escaping: typed markup is stored without "<", shown as text, never as an element', !/</.test(esc1.v) && !esc1.img && !esc1.pwned && /‹img src=x/.test(esc1.chip) && /& "quotes"/.test(esc1.chip), esc1.chip);
  check('escaping: the stored tracker holds no markup the server would refuse', !TAG.test(esc1.json));
  check('plan: no page errors', !p.errs.length, p.errs);
  const planned = await p.evaluate(() => JSON.parse(JSON.stringify(S)));
  await ctx.close();

  // ── a shared sheet (VIEW): the owner's plan shows; nothing to change it with ────────────────────────────
  {
    const vctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'light' });
    await offlineExternal(vctx);
    await vctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'growview' } }; });
    const v = await vctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message));
    await v.goto(url(planFile)); await v.waitForTimeout(900);
    await openGrow(v);
    await v.evaluate(r => takeRemote(r), planned); await v.waitForTimeout(300);
    const r = await v.evaluate(() => ({ view: VIEW, plan: !!document.querySelector('.growplan'), chips: document.querySelectorAll('.growmark').length, stars: document.querySelectorAll('[data-act="gstar"]').length,
      inputs: document.querySelectorAll('[data-gmark],[data-act="gmark"],.growedit').length, text: document.querySelector('.growplan').innerText }));
    check('shared sheet: the owner’s plan and marks show; no stars, no fields', r.view && r.plan && r.chips > 0 && !r.stars && !r.inputs && /The player’s ★ pathway/.test(r.text), r);
    const intro = await v.evaluate(() => document.querySelector('.growtop .small.muted').textContent);
    check('shared sheet: the top card’s intro is the view-only one (no "★ a pathway to make it your plan")', /^What the next levels bring/.test(intro) && !/★/.test(intro) && !/your plan/.test(intro), intro);
    const tried = await v.evaluate(() => { const before = JSON.stringify(S.plan); growStar('mix'); growMark('Rogue|4|asi', 'asi');
      const b = document.createElement('button'); b.dataset.act = 'gstar'; b.dataset.p = 'mix'; document.querySelector('[data-panel="grow"]').appendChild(b); b.click();
      return { same: before === JSON.stringify(S.plan), note: !!document.querySelector('#viewnote:not([hidden])') }; });
    check('shared sheet: the plan can’t be changed (calls refused, a ★ press gets the read-only note)', tried.same && tried.note, tried);
    await v.evaluate(() => document.querySelector('[data-act="grown"][data-n="4"]').click()); await v.waitForTimeout(200);
    check('shared sheet: the look-ahead still works (a view preference)', await v.evaluate(() => ui.growN === 4));
    await v.evaluate(() => scrollTo(0, document.querySelector('[data-panel="grow"]').getBoundingClientRect().top + scrollY - document.querySelector(".top").offsetHeight - 8)); await v.waitForTimeout(150);
    await v.screenshot({ path: path.join(OUT, 'grow-shared-view-light.png') });
    check('shared sheet: no page errors', !v.errs.length, v.errs); await vctx.close();
  }

  // ── review of 4 Nov: a full plan, the same cut on every device, an older sync's stored plan, homebrew class names ──
  {
    const cx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await offlineExternal(cx);
    // a stand-in for the page db (window.claude.use('db'), web/sheet-boot.js's stand-in): the play doc's listener and what was stored
    await cx.addInitScript(() => {
      const docRef = () => ({ onSnapshot: cb => { window.__playCb = cb; return () => {}; },
        get: async () => ({ exists: !!window.__stored, data: () => JSON.parse(JSON.stringify(window.__stored)) }),
        set: async v => { window.__stored = JSON.parse(JSON.stringify(v)); window.__sets = (window.__sets || 0) + 1; } });
      const db = { doc: docRef, collection: () => ({ onSnapshot: cb => { cb({ docs: [] }); return () => {}; }, doc: () => ({ set: async () => {}, delete: async () => {} }) }) };
      window.claude = { use: async n => (n === 'db' ? db : null) };
    });
    const q = await cx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message)); q.setDefaultTimeout(8000);
    await q.goto(url(planFile)); await q.waitForTimeout(900);
    await openGrow(q);
    // 1. marks for levels already reached are dropped (with their change times); a full plan refuses a new mark with a note;
    //    cleared entries make room, the oldest going first
    const r1 = await q.evaluate(() => {
      const s0 = JSON.parse(JSON.stringify(S));
      const reached = normalizeState(Object.assign(JSON.parse(JSON.stringify(s0)), { plan: { 'Rogue|3|aim': 'done', 'Fighter|2|feat': 'done', 'Rogue|4|aim': 'ahead' },
        at: Object.assign({}, s0.at, { 'plan.Rogue|3|aim': 5, 'plan.Fighter|2|feat': 5, 'plan.Rogue|4|aim': 5 }) }));
      const keys = []; for (let l = 4; l <= 20; l++) ['aim', 'feat', 'sub'].forEach(k => { keys.push('Rogue|' + l + '|' + k); keys.push('Fighter|' + l + '|' + k); });
      const full = { path: 'all:Rogue' }; keys.slice(0, 59).forEach(k => { full[k] = 'x'; });
      const at = {}; keys.slice(59, 64).forEach((k, i) => { full[k] = ''; at['plan.' + k] = 100 + i; });
      const kept = keepPlan(full, at), cleared = Object.keys(kept).filter(k => kept[k] === '');
      // a full plan in the tracker: the next new mark is refused, with a note
      S.plan = keepPlan(full, at); save(); paintGrow();
      document.querySelectorAll('.toast').forEach(t => t.remove());
      growSet('Fighter|20|aim', 'one too many');
      const refused = !('Fighter|20|aim' in S.plan) || S.plan['Fighter|20|aim'] === '', note = [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ');
      // with one mark cleared there is room again: the new mark goes in, the oldest cleared entries go out
      growSet(keys[0], '');
      growSet('Fighter|20|aim', 'now it fits');
      const after = { fits: S.plan['Fighter|20|aim'] === 'now it fits', n: Object.keys(S.plan).length };
      return { reached: reached.plan, reachedAt: Object.keys(reached.at).filter(f => /^plan\./.test(f)), n: Object.keys(kept).length, cleared, refused, note, after };
    });
    check('review 1: marks for class levels already reached (Rogue 3, Fighter 2) are dropped, with their change times', JSON.stringify(r1.reached) === JSON.stringify({ 'Rogue|4|aim': 'ahead' })
      && !r1.reachedAt.includes('plan.Rogue|3|aim') && !r1.reachedAt.includes('plan.Fighter|2|feat'), r1);
    check('review 1: over the cap the oldest cleared entries go first (60 kept: path, 59 marks, none of the 5 cleared)', r1.n === 60 && !r1.cleared.length, r1);
    check('review 1: a full plan refuses a new mark and says so', r1.refused && /plan is full/.test(r1.note), { refused: r1.refused, note: r1.note });
    check('review 1: clearing a mark makes room for a new one', r1.after.fits && r1.after.n <= 60, r1.after);
    // 2. the cut doesn't depend on key order: the same plan and times in any order give the same result, and two
    //    devices' merges over the cap agree whichever does it
    const r2 = await q.evaluate(() => {
      const keys = []; for (let l = 4; l <= 20; l++) ['aim', 'feat', 'sub', 'asi'].forEach(k => keys.push('Rogue|' + l + '|' + k));
      const plan = { path: 'mix' }, at = {}; keys.forEach((k, i) => { plan[k] = /asi$/.test(k) ? (i % 3 ? 'asi' : '') : (i % 5 ? 'v' + i : ''); at['plan.' + k] = 1000 + (i * 7) % 13; });
      const rev = Object.fromEntries(Object.entries(plan).reverse());
      const a = keepPlan(plan, at), b = keepPlan(rev, at);
      const same = JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort()) && Object.keys(a).every(k => a[k] === b[k]);
      const base = JSON.parse(JSON.stringify(S)), x = JSON.parse(JSON.stringify(S)), y = JSON.parse(JSON.stringify(S));
      const t0 = tick() + 1000; x.plan = {}; y.plan = {}; keys.forEach((k, i) => { const f = 'plan.' + k; (i % 2 ? x : y).plan[k] = /asi$/.test(k) ? 'feat' : 'd' + i; (i % 2 ? x : y).at[f] = t0 + i; });
      const m1 = mergeState(x, y, base), m2 = mergeState(y, x, base);
      return { same, n: Object.keys(a).length, merged: sameState(m1, m2), mn: Object.keys(m1.plan).length };
    });
    check('review 2: the 60-entry cut is the same whatever order the keys come in', r2.same && r2.n === 60, r2);
    check('review 2: two devices over the cap merge to the same plan either way round (no endless rewrites)', r2.merged && r2.mn === 60, r2);
    // 3. the stored tracker is from an older sync: this page's tracker replaces it, but the stored plan's newer entries
    //    are merged in first (another device's edit isn't lost), this device's newer ones stay
    await q.evaluate(() => { S.plan = {}; save(); growSet('Rogue|5|aim', 'mine, older'); growSet('Rogue|6|aim', 'mine, newer'); });
    const r3 = await q.evaluate(async () => {
      const t5 = S.at['plan.Rogue|5|aim'], t6 = S.at['plan.Rogue|6|aim'];
      const r = { stamp: '2026-11-04T08:00:00.000Z', plan: { 'Rogue|5|aim': 'phone, newer', 'Rogue|6|aim': 'phone, older', 'Rogue|7|feat': 'phone only', path: 'mix' },
        at: { 'plan.Rogue|5|aim': t5 + 50, 'plan.Rogue|6|aim': t6 - 50, 'plan.Rogue|7|feat': t5, 'plan.path': 1 }, by: {} };
      window.__playCb({ exists: true, metadata: { hasPendingWrites: false }, data: () => r });
      await new Promise(ok => setTimeout(ok, 1600));
      return { plan: S.plan, stored: window.__stored && window.__stored.plan, stamp: window.__stored && window.__stored.stamp, now: DATA.syncedAt,
        chip: [...document.querySelectorAll('.growmark')].some(c => /phone, newer/.test(c.textContent)) };
    });
    check('review 3: an older sync’s stored copy is replaced, but its newer plan entries are kept (tracker and stored copy)',
      r3.stamp === r3.now && r3.plan['Rogue|5|aim'] === 'phone, newer' && r3.plan['Rogue|6|aim'] === 'mine, newer' && r3.plan['Rogue|7|feat'] === 'phone only'
      && r3.stored && r3.stored['Rogue|5|aim'] === 'phone, newer' && r3.stored['Rogue|7|feat'] === 'phone only' && r3.stored['Rogue|6|aim'] === 'mine, newer', r3);
    check('review 3: the merged-in mark shows on the open tab', r3.chip, r3);
    check('review 1–3: no page errors', !q.errs.length, q.errs); await cx.close();
    // 4. homebrew and accented class names get a plan too (anything but "|" and "<", 30 characters at most)
    const h = await openSheet(browser, raw('900000001', 'homebrew', d => { d.classes[0].definition.name = 'Rogue (UA)'; d.classes[1].definition.name = 'Écuyère'; }));
    await openGrow(h);
    const r4 = await h.evaluate(() => {
      document.querySelector('[data-act="gstar"][data-p="all:Rogue (UA)"]').click();
      const starred = S.plan.path;
      growSet('Rogue (UA)|4|aim', 'Hide'); growSet('Écuyère|4|feat', 'Alert');
      const kp = keepPlan({ 'Bad|Name|2|aim': 'z', 'x<y|2|aim': 'z', 'path2': 'z', ['L'.repeat(31) + '|2|aim']: 'z', [' Lead|2|aim']: 'z' });
      return { starred, plan: S.plan, junk: Object.keys(kp), chips: [...document.querySelectorAll('.growmark')].map(c => c.textContent) };
    });
    check('review 4: "Rogue (UA)" and "Écuyère" get a ★ plan and marks; "|", "<", over 30 characters and a leading space are still refused',
      r4.starred === 'all:Rogue (UA)' && r4.plan['Rogue (UA)|4|aim'] === 'Hide' && r4.plan['Écuyère|4|feat'] === 'Alert' && !r4.junk.length && r4.chips.includes('🎯 Hide'), r4);
    check('review 4: no page errors', !h.errs.length, h.errs); await h.close2();
  }
});
