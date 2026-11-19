// An item's bonus to ability checks (Feedback hub H4-11, Menno 18 Nov: Harkon's Bite's "+1 to ability checks and saving
// throws: does it apply to my digital rolls? … make a note at ability / saving / stats sections for physical die
// rolls"). D&D Beyond sends it as a bonus modifier with subType "ability-checks" (or "<ability>-ability-checks"); derive()
// used to add only the saving-throw half. On an invented character: tools/test/fixtures/raw/thistledown.json, with an
// invented "+1 ability checks" modifier on its attuned Ring of Protection and a "+2 Strength checks" one on its Brooch
// of Quiet Steps (not attuned, so it must not count). Never a real player's sheet.
// What it pins:
//   every skill, every plain ability check (Quick roll, the ability tiles' roll) and initiative go up by 1; saves stay
//   as they were (the ring's own save bonus was already in);
//   an item not in use (not attuned) adds nothing;
//   the Stats tab says it under the abilities ("+1 to ability checks from Ring of Protection …") for people rolling
//   their own dice, and the saves card says which items its numbers already include.
// Run: node tools/test/item-checks.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'thistledown.json'), 'utf8'));

// a copy of the built trial-brute.html with the raw answer (edited) as its data (as in edges.js)
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b));
  return f;
}
const bonus = (sub, comp, n) => ({ type: 'bonus', subType: sub, fixedValue: n, value: n, componentId: comp, friendlySubtypeName: 'Ability Checks', isGranted: true });
const withItems = d => { d.modifiers.item.push(bonus('ability-checks', 900302, 1), bonus('strength-ability-checks', 900304, 2)); };
const snap = p => p.evaluate(() => ({ skills: D.skills.map(s => [s.name, s.bonus]), checks: Object.assign({}, D.checkBonus), init: D.initiative, saves: D.saves.map(s => s.bonus) }));

withBrowser(async browser => {
  const a = await openSheet(browser, rawSheet('item-checks-base'), 390, 'dark');
  const base = await snap(a); await a.close();
  const p = await openSheet(browser, rawSheet('item-checks', withItems), 390, 'dark');
  const got = await snap(p);
  check('every skill is 1 higher (Ring of Protection: +1 ability checks)', got.skills.every((s, i) => s[1] === base.skills[i][1] + 1), { base: base.skills, got: got.skills });
  check('every plain ability check is 1 higher, Strength too (the unattuned Brooch adds nothing)', Object.keys(base.checks).every(k => got.checks[k] === base.checks[k] + 1), { base: base.checks, got: got.checks });
  check('initiative is 1 higher (a Dexterity check)', got.init === base.init + 1, { base: base.init, got: got.init });
  check('saves unchanged', JSON.stringify(got.saves) === JSON.stringify(base.saves), { base: base.saves, got: got.saves });

  // the Stats tab: the note for own dice under the abilities, and what the saves already include
  const txt = await p.evaluate(() => { const b = [...document.querySelectorAll('.tabbtn, [data-tab]')].find(x => /stats/i.test(x.dataset.tab || x.textContent)); if (b) b.click();
    return document.body.innerText; });
  check('Stats tab: "+1 to ability checks from Ring of Protection" with a word for own dice', /\+1 to ability checks from Ring of Protection/.test(txt) && /own dice/i.test(txt), txt.slice(0, 1500));
  check('Stats tab: the saves say they include Cloak and Ring of Protection', /include[^\n]*Cloak of Protection[^\n]*Ring of Protection|include[^\n]*Ring of Protection[^\n]*Cloak of Protection/.test(txt), txt.slice(0, 2500));
  check('the unattuned Brooch is named nowhere', !/Brooch of Quiet Steps[^\n]*check|Strength checks from Brooch/.test(txt));
  await p.screenshot({ path: path.join(OUT, 'item-checks-stats.png'), fullPage: true });
});
