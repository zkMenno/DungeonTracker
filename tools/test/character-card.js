// The "Your character" card at the top of the Traits tab and the class icons (#682, Menno 9 Dec: "a title 'Your
// Character', the overall level + class levels in a better designed table or per row, custom icons for all the
// classes"; "Same for Grow tab"). Checks, on the compact fixture sheets (invented characters):
//   • a multiclass (rogue-fighter), a single class (trial-mage) and three classes (sorc-warlock-bard): the card's
//     title, total level and proficiency bonus, one row per class with its own icon (web/icons.js → icons.svg
//     #i-cls-<class>), class and level, the subclass as text;
//   • the Grow tab: "The road ahead" shows the same rows, and each class heading its class icon;
//   • worst cases: a very long subclass name, a class with no subclass yet, a class without a drawing (the medal emoji
//     stays), at 320 px in dark and light: nothing sticks out of the card, the level never wraps, no page errors;
//   • screenshots character-card-*.png in $OUT.
// Run: node tools/test/character-card.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, OUT } = require('./lib');

// the card as the page shows it: title, summary, and per row its icon's sprite id, class, subclass, level, sizes
const card = p => p.evaluate(() => {
  const c = document.querySelector('[data-panel="traits"] .trwho'); if (!c) return null;
  const box = c.getBoundingClientRect();
  return { first: c === document.querySelector('[data-panel="traits"] .card'), title: c.querySelector('h2').textContent.trim(), sum: c.querySelector('.whosum').textContent,
    rows: [...c.querySelectorAll('.clsrows li')].map(li => { const lv = li.querySelector('.clslv'), r = li.getBoundingClientRect(), u = li.querySelector('.clsic use');
      return { ic: u ? u.getAttribute('href').replace(/^.*#/, '') : li.querySelector('.clsic').textContent, cls: li.querySelector('.clsn b').textContent,
        sub: (li.querySelector('.clssub') || {}).textContent || '', lv: lv.textContent, lvLines: Math.round(lv.getBoundingClientRect().height / parseFloat(getComputedStyle(lv).lineHeight || 20)),
        inside: r.left >= box.left - 1 && r.right <= box.right + 1 && li.scrollWidth <= li.clientWidth + 1 }; }),
    wide: document.documentElement.scrollWidth > innerWidth };
});
const traits = p => p.evaluate(() => { ui.trF = []; ui.trS = []; ui.tab = 'traits'; render(); }).then(() => p.waitForTimeout(150));
const grow = p => p.evaluate(() => document.querySelector('[data-tab="grow"]').click()).then(() => p.waitForTimeout(400));
const shot = (p, name) => p.screenshot({ path: path.join(OUT, 'character-card-' + name + '.png') });

withBrowser(async browser => {
  // ── a multiclass: Rogue 3 (Arcane Trickster) and Fighter 3 (Rune Knight) ──
  for (const [width, scheme] of [[390, 'dark'], [1280, 'light']]) {
    const at = width + ' px ' + scheme + ': ', p = await openSheet(browser, 'rogue-fighter', width, scheme);
    await traits(p);
    const c = await card(p), want = await p.evaluate(() => ({ L: D.totalLevel, pb: sgn(D.pb), cls: DATA.classes.map(k => [k.name, String(k.level), (k.sub || '').replace(/\s*\(.*\)/, '')]) }));
    check(at + 'Traits starts with the "Your character" card', c && c.first && c.title === 'Your character', c && c.title);
    check(at + 'the card says the total level and the proficiency bonus', c && c.sum === 'Level ' + want.L + ', proficiency bonus ' + want.pb, c && c.sum);
    check(at + 'one row per class: its own icon, class, subclass as text, level', c && c.rows.length === want.cls.length && c.rows.every((r, i) =>
      r.ic === 'i-cls-' + want.cls[i][0].toLowerCase() && r.cls === want.cls[i][0] && r.sub === want.cls[i][2] && r.lv === 'Level ' + want.cls[i][1]), { rows: c && c.rows, want });
    check(at + 'no sideways scroll', c && !c.wide);
    if (width === 390) await shot(p, 'traits-' + width);
    await grow(p);
    const g = await p.evaluate(() => { const top = document.querySelector('[data-panel="grow"] .growtop');
      return { rows: [...top.querySelectorAll('.clsrows li')].map(li => [(li.querySelector('.clsic use') || { getAttribute: () => '' }).getAttribute('href').replace(/^.*#/, ''), li.querySelector('.clsn').textContent]),
        now: top.querySelector('p').textContent,
        heads: [...document.querySelectorAll('[data-panel="grow"] .growcard h2')].filter(h => h.querySelector('.clsic')).map(h => [(h.querySelector('use') || { getAttribute: () => '' }).getAttribute('href').replace(/^.*#/, ''), h.textContent.trim()]) }; });
    check(at + 'Grow: "Level 6 now." and the class rows with their icons', g.now === 'Level ' + want.L + ' now.' && g.rows.length === 2 && g.rows.every((r, i) => r[0] === 'i-cls-' + want.cls[i][0].toLowerCase()), g);
    check(at + 'Grow: each class heading shows its class icon', g.heads.length === 2 && g.heads.every((h, i) => h[0] === 'i-cls-' + want.cls[i][0].toLowerCase() && h[1].startsWith(want.cls[i][0])), g.heads);
    if (width === 390) await shot(p, 'grow-' + width);
    check(at + 'no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── a single class (trial-mage) and three classes (sorc-warlock-bard) ──
  for (const name of ['trial-mage', 'sorc-warlock-bard']) {
    const p = await openSheet(browser, name, 390, 'light');
    await traits(p);
    const c = await card(p), want = await p.evaluate(() => DATA.classes.map(k => k.name));
    check(name + ': one row per class, each with its own icon and level', c && c.rows.length === want.length && c.rows.every((r, i) => r.ic === 'i-cls-' + want[i].toLowerCase() && /^Level \d+$/.test(r.lv)), c && c.rows);
    check(name + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }

  // ── worst cases at 320 px: a very long subclass, no subclass yet, a class without a drawing ──
  for (const scheme of ['dark', 'light']) {
    const p = await openSheet(browser, 'sorc-warlock-bard', 320, scheme);
    await p.evaluate(() => { DATA.classes[0].sub = 'Path of the Exceedingly Long Subclass Name Benachrichtigungseinstellungen'; DATA.classes[1].sub = ''; DATA.classes[2].name = 'Homebrewmancer'; });
    await traits(p);
    const c = await card(p);
    check('320 px ' + scheme + ': a long subclass wraps inside the card, every row fits', c && c.rows.every(r => r.inside) && !c.wide, c && c.rows);
    check('320 px ' + scheme + ': the level stays on one line', c && c.rows.every(r => r.lvLines === 1), c && c.rows.map(r => r.lvLines));
    check('320 px ' + scheme + ': no subclass yet: the row shows just the class', c && c.rows[1].sub === '' && c.rows[1].cls);
    check('320 px ' + scheme + ': a class without a drawing keeps the medal', c && c.rows[2].ic !== 'i-cls-homebrewmancer' && c.rows[2].ic === 'i-medal', c && c.rows[2]);
    await shot(p, 'worst-320-' + scheme);
    check('320 px ' + scheme + ': no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
