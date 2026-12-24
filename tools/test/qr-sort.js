// The sort shared by Quick roll and the Stats tab's skills (src/engine/18d-quickroll.js sortSelect /
// sortRows / qrRows, src/engine/10-panels.js skillsCard; Menno, 3 Nov and 12 Nov, #79 #80): Sheet order, Name, Highest
// first, Lowest first, Custom order. Quick roll keeps its sections with no separate Favourites one: starred rolls sit on
// top of their section in brass, then the rest, each part sorted. The choice is remembered per character, the search
// text survives a change, rows drag only in Custom order, and a drag sticks after a reload. On the Stats tab the skills
// come right after the abilities, with the same choice.
// Run: node tools/test/qr-sort.js (after the build), or via tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot } = require('./lib');

// drags a row onto another one a little above it with the mouse (bindDragList: press, move past 6 px, release). The page is
// put with that other row in the middle first: after a reload the browser brings back an old scroll position, a different
// one on a busy machine, and with the row right under the pinned header the first 6 px up were already off the list, so
// the drag never started (#1081)
async function drag(p, from, to){
  await to.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await still(p); const a = await from.boundingBox(), b = await to.boundingBox();
  await p.mouse.move(a.x + 40, a.y + a.height / 2); await p.mouse.down();
  await p.mouse.move(a.x + 40, a.y + a.height / 2 - 10, { steps: 3 });
  await p.mouse.move(b.x + 40, b.y + 4, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(200);
}

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute');
  await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsort');
  // per section: [{l: label, b: bonus, fav}] in the order shown
  const secs = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.qrsec')].filter(s => s.querySelector('h3'))
    .map(s => [s.querySelector('h3').firstChild.textContent.replace(/[^A-Za-z ]/g, '').trim(),
      [...s.querySelectorAll('.qrrow')].map(r => ({ l: r.querySelector('.qrgo').dataset.l, b: +r.querySelector('.qrgo').dataset.b, fav: r.classList.contains('qrstar') }))])));
  const parts = rows => [rows.filter(r => r.fav), rows.filter(r => !r.fav)];
  const favsFirst = rows => { const i = rows.findIndex(r => !r.fav); return i < 0 || rows.slice(i).every(r => !r.fav); };
  const desc = a => a.every((v, i) => !i || a[i-1].b >= v.b), asc = a => a.every((v, i) => !i || a[i-1].b <= v.b);
  const byName = a => a.every((v, i) => !i || a[i-1].l.localeCompare(v.l) <= 0);
  const eachPart = (s, ok) => Object.values(s).every(rows => favsFirst(rows) && parts(rows).every(ok));

  const before = await secs();
  check('the sort sits next to the search, starts on Default order and offers all five choices', await p.evaluate(() => { const s = document.querySelector('#qrsort'), q = document.querySelector('#qrsearch');
    return s.value === 'sheet' && s.parentElement === q.parentElement && s.getBoundingClientRect().left > q.getBoundingClientRect().left
      && [...s.options].map(o => o.value).join() === 'sheet,name,high,low,custom'; }));
  check('no separate Favourites section: Skills, Saving throws, Ability checks and Tools', Object.keys(before).join() === 'Skills,Saving throws,Ability checks,Tools', Object.keys(before));
  check('starred rolls sit on top of their section, marked', Object.values(before).every(favsFirst) && before.Skills.some(r => r.fav)
    && await p.evaluate(() => getComputedStyle(document.querySelector('.qrrow.qrstar')).backgroundColor !== getComputedStyle(document.querySelector('.qrrow:not(.qrstar)')).backgroundColor));
  check('no drag hint outside Custom order', await p.evaluate(() => !document.querySelector('.qrdraghint') && !document.querySelector('.qrdrag')));

  await p.selectOption('#qrsort', 'name'); let s = await secs();
  check('Name: A to Z within favourites and within the rest', eachPart(s, byName), s.Skills);
  await p.selectOption('#qrsort', 'high'); s = await secs();
  check('Highest first: biggest bonus at the top of each part', eachPart(s, desc) && s.Skills.length === before.Skills.length, s.Skills);
  await shot(p, 'qr-sort-high-390-dark');
  await p.selectOption('#qrsort', 'low'); s = await secs();
  check('Lowest first: smallest bonus at the top of each part', eachPart(s, asc), s.Skills);

  // starring a roll moves it to the top part of its section
  const plain = s.Skills.find(r => !r.fav).l;
  await p.evaluate(l => toggleQrFav(l), plain); s = await secs();
  check('starring a roll lifts it into the favourites on top', s.Skills.find(r => r.l === plain).fav && favsFirst(s.Skills));
  await p.evaluate(l => toggleQrFav(l), plain);

  await p.fill('#qrsearch', 'st'); await p.dispatchEvent('#qrsearch', 'input'); await p.selectOption('#qrsort', 'high');
  check('a change keeps the search text and its filter', await p.evaluate(() => document.querySelector('#qrsearch').value === 'st'
    && [...document.querySelectorAll('.qrrow')].some(r => r.hidden)));
  await p.fill('#qrsearch', ''); await p.dispatchEvent('#qrsearch', 'input');

  // Custom order: the hint shows, a drag inside a section sticks
  await p.selectOption('#qrsort', 'custom');
  check('Custom order shows the drag hint on each section', await p.evaluate(() => document.querySelectorAll('.qrsec.qrdrag .qrdraghint').length >= 3));
  const rest = (await secs()).Skills.filter(r => !r.fav), last = rest[2].l, first = rest[0].l;
  await drag(p, p.locator('.qrsec.qrdrag .qrrow', { has: p.locator('.qrgo[data-l="'+last+'"]') }), p.locator('.qrsec.qrdrag .qrrow', { has: p.locator('.qrgo[data-l="'+first+'"]') }));
  s = await secs(); const after = s.Skills.filter(r => !r.fav).map(r => r.l);
  check('a drag moves a skill up in Custom order, favourites still on top', after[0] === last && favsFirst(s.Skills), after);
  check('…and the other sections keep their order', JSON.stringify(s['Saving throws']) === JSON.stringify(before['Saving throws']));

  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsort');
  check('the choice and the custom order are remembered for this character', await p.inputValue('#qrsort') === 'custom'
    && (await secs()).Skills.filter(r => !r.fav)[0].l === last);
  await p.selectOption('#qrsort', 'sheet'); s = await secs();
  check('Default order brings the D&D Beyond order back', JSON.stringify(s) === JSON.stringify(before));
  check('no sideways scroll at 390 px', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.evaluate(() => closeRollBox()); await p.waitForFunction(() => document.querySelector('#rollbox').hidden);   // (folded shut: the page under it moves up)

  // ── Stats tab skills (#79) ──
  await p.evaluate(() => { ui.tab = 'stats'; render(); }); await p.waitForTimeout(300);
  const card = '[data-panel="stats"] .skcard';
  check('Stats tab: skills come right after the abilities', await p.evaluate(() => { const c = [...document.querySelectorAll('[data-panel="stats"] > section.card')];
    return c.length > 2 && /Abilities/.test(c[0].querySelector('h2').textContent) && c[1].classList.contains('skcard'); }));
  const sk = () => p.evaluate(c => [...document.querySelectorAll(c+' .skrow')].map(r => ({ l: r.dataset.k, b: +r.querySelector('.rollpill span').textContent.replace('−', '-') })), card);
  const skBefore = await sk();
  check('skills start on Name, with no Default order (#198 item 11: the skills are alphabetical already)', await p.evaluate(c => { const s = document.querySelector(c+' select.sksort'); return s.value === 'name' && [...s.options].map(o => o.value).join() === 'name,high,low,custom'; }, card));
  check('skills, Name: the same as the D&D Beyond order', JSON.stringify(skBefore.map(r => r.l)) === JSON.stringify([...skBefore.map(r => r.l)].sort((a, b) => a.localeCompare(b))));
  await p.selectOption(card+' select.sksort', 'name');
  check('skills: Name, A to Z', byName(await sk()) && (await sk()).length === skBefore.length);
  await p.selectOption(card+' select.sksort', 'high');
  check('skills: Highest first', desc(await sk()));
  await p.selectOption(card+' select.sksort', 'low');
  check('skills: Lowest first', asc(await sk()));
  await p.selectOption(card+' select.sksort', 'custom');
  check('skills: Custom order shows the drag hint', await p.evaluate(c => !!document.querySelector(c+' .skhint'), card));
  const k0 = (await sk())[0].l, kN = (await sk())[2].l;
  await drag(p, p.locator(card+' .skrow[data-k="'+kN+'"]'), p.locator(card+' .skrow[data-k="'+k0+'"]'));
  check('skills: a drag moves a skill to the top', (await sk())[0].l === kN, (await sk()).map(r => r.l));
  check('the skills sort is its own choice (Quick roll stays on Default order)', await p.evaluate(() => ui.qrSort === 'sheet' && ui.skSort === 'custom'));
  await shot(p, 'stats-skills-custom-390-dark');
  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => { ui.tab = 'stats'; render(); }); await p.waitForTimeout(300);
  check('skills: sort and order remembered after a reload', await p.inputValue(card+' select.sksort') === 'custom' && (await sk())[0].l === kN);
  await p.selectOption(card+' select.sksort', 'name');
  check('skills: Name brings the D&D Beyond order back', JSON.stringify(await sk()) === JSON.stringify(skBefore));
  check('a saved "sheet" for the skills reads as Name', await p.evaluate(c => { ui.skSort = 'sheet'; render(); return document.querySelector(c+' select.sksort').value === 'name'; }, card));
  check('Stats tab: no sideways scroll at 390 px', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
