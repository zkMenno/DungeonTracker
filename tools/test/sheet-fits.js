// The sheet's drawers, windows and roll card hold a narrow phone and a big text size (#1098), and three things that
// drifted from DESIGN.md §12 stay right. On test sheets in the web app (lib.js, no PocketBase):
//   - at 320 px, at 390 px, and at 390 and 320 px with the phone's text size at 200 % (and 390 px at 130 %): HP (full, at
//     0 with the death saves, with the free roll open), Conditions, Core stats, Speed, short and long rest, an item picked in Add item, the ☰
//     theme switch, its list of dice sets, Found something? and an attack's roll card: nothing sticks out of the page or its box, no word runs out of its
//     button or sits under another one, and no word is broken over two lines
//   - the picked tab shows whole, clear of the ‹ › arrows and the fade over the strip's ends, on every tab
//   - Core stats' Speed says the same as the Speed tile, in feet and in metres
//   - no "All combos" heading over nothing; the main button of a long rest and of an attack sits on the right
// The text size can't be set in a test, so the browser's default font size is raised (as e2e-textscale.js does).
// Run: node tools/test/sheet-fits.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot, wait } = require('./lib');
const SIZES = [[320, 1], [390, 1], [390, 1.3], [390, 2], [320, 2]];
const RF = 'rogue-fighter', SWB = 'sorc-warlock-bard';   // (three classes with 6, 6 and 8 hit dice: the longest short rest)
const diceList = async p => { await p.evaluate(() => localStorage.setItem('dt-dice-custom', JSON.stringify({ v: 1, sets: [{ id: 'abc123', name: 'Grandfather Thunderstone', cd: { col: ['#335577', '#112233', '#ffffff'], finish: 'matte', font: 'pirate', size: 1 } }] })));
  await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')); await still(p);
  await p.click('#menubtn'); await p.click('[data-act="menuview"][data-v="dice"]'); await p.waitForSelector('#menubox .dsedit'); };
const SCREENS = [
  ['HP', RF, '#hpedit', p => p.click('.hptile')],
  ['HP at 0', RF, '#hpedit', async p => { await p.evaluate(() => { S.hp = 0; save(); paintVitals(); }); await p.click('.hptile'); }],
  ['HP free roll', RF, '#hpedit', async p => { await p.click('.hptile'); await p.click('[data-act="hproll"]'); }],
  ['Conditions', RF, '#hpedit', p => p.click('#condbtn')],
  ['Core stats', RF, '#hpedit', p => p.click('[data-act="statsmenu"]')],
  ['Speed', RF, '#hpedit', p => p.click('#vitals .vt:nth-child(4)')],
  ['Short rest', SWB, '#restbox', p => p.evaluate(() => openRest('short'))],
  ['Long rest', SWB, '#restbox', p => p.evaluate(() => openRest('long'))],
  // (with the dice theme that has the longest word, Thunderstrike: a new sheet picks one at random, so this failed 1 run in 10, #1172)
  ['Theme', RF, '#menubox', async p => { await p.evaluate(() => { const word = k => Math.max(...DICE_SETS[k].name.split(/[\s-]/).map(w => w.length)); ui.dice = Object.keys(DICE_SETS).sort((a, b) => word(b) - word(a))[0]; }); await p.click('#menubtn'); await p.click('[data-act="menuview"][data-v="skin"]'); }],
  // the open list of dice sets, with one of your own in it (✎ and 🗑 beside its name), its 🗑 pressed once, and Reorder (#1184)
  ['Dice sets', RF, '#menubox .msub', diceList],
  ['Dice sets, delete asked', RF, '#menubox .msub', async p => { await diceList(p); await p.click('#menubox .dsdel'); }],
  ['Dice sets, reorder', RF, '#menubox .msub', async p => { await diceList(p); await p.click('[data-act="diceedit"]'); }],
  ['Found something', RF, '.lootbox', async p => { await p.evaluate(() => { showTab('gear'); openLoot(); }); await p.waitForSelector('#lootname'); }],
  ['Add item, one picked', RF, '.ibox', async p => { await p.evaluate(() => { showTab('gear'); openItemPicker(); }); await p.waitForSelector('.ibox [data-i="pick"]'); await p.evaluate(() => document.querySelector('.ibox [data-n="Potion of Healing"]').click()); }],
  // (the die fixed at 11, and at a natural 1: a miss has other buttons, #1335)
  ['Attack, one or two hands', 'stoutreed', '#dock .roll', async p => { await p.evaluate(() => { const R = Math.random; Math.random = () => 0.5; setTimeout(() => { Math.random = R; }, 0); startAttack(D.weapons.find(w => w.versatile), { mode: 'norm' }); }); await wait(p); }],
  ['Attack, a natural 1', 'stoutreed', '#dock .roll', async p => { await p.evaluate(() => { const R = Math.random; Math.random = () => 0; setTimeout(() => { Math.random = R; }, 0); startAttack(D.weapons.find(w => w.versatile), { mode: 'norm' }); }); await wait(p); }],
  ['Damage', RF, '#dock .roll', async p => { await p.evaluate(() => document.querySelector('[data-hit]').click()); await wait(p); await p.evaluate(() => document.querySelector('#dock [data-act="rolldmg"]').click()); await wait(p); }],
  ['Attack', RF, '#dock .roll', async p => { await p.evaluate(() => document.querySelector('[data-hit]').click()); await wait(p); }],
];
// their main buttons, which sit on the right
// (an attack: damage, or "Missed" on a natural 1, #1335)
const MAIN = { 'Long rest': '[data-act="finishlong"]', Attack: '#dock .nextrow .primary', 'Attack, one or two hands': '#dock .nextrow .primary[data-act="rolldmg"]', 'Attack, a natural 1': '#dock .nextrow .primary[data-act="close"]', 'Add item, one picked': '.ibox [data-i="add"]' };
// what sticks out of box (or the page), runs out of its button, is covered by one, or breaks inside a word
const look = (p, sel) => p.evaluate(sel => {
  const box = document.querySelector(sel), B = box.getBoundingClientRect(), out = [], split = [], spill = [], under = [], w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n;
  for (const e of box.querySelectorAll('button,input,select')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > B.right + 1 || r.left < B.left - 1)) out.push(e.textContent.trim() || e.id || e.className); }
  const ROW = '.srrow,.srfrow,.hpedit,.hpfoot,.redorow,.opt,.lootrow,.lootcoins,.condexh,.frline,.dsopt';   // rows with words and buttons side by side (.dsprev is a dice row's own ground: its buttons sit on it)
  const over = [...box.querySelectorAll('button:not(.term):not(.dsprev)')].filter(e => e.checkVisibility() && e.closest(ROW)).map(e => [e, e.getBoundingClientRect()]);
  while ((n = w.nextNode())) { const e = n.parentElement; if (!n.textContent.trim() || !e.getClientRects().length || e.closest('[hidden],[aria-hidden=true],.vh,select,option') || e.matches('.dsopt .dst > span')) continue;   // (a dice set's second line is cut with … on purpose)
    const btn = e.closest('button:not(.term)'), L = btn && btn.getBoundingClientRect();
    for (const m of n.textContent.matchAll(/[^\s\u00a0\-\/]+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const q = [...r.getClientRects()].filter(x => x.width > 1); if (!q.length) continue;
      if (q.some(x => x.right > B.right + 1)) out.push(m[0]);
      if (L && q.some(x => x.right > L.right + 1 || x.left < L.left - 1)) spill.push(m[0]);
      if (over.some(([o, r]) => !o.contains(e) && o.closest(ROW) === e.closest(ROW) && q.some(x => x.left < r.right - 2 && x.right > r.left + 2 && x.top < r.bottom - 4 && x.bottom > r.top + 4))) under.push(m[0]);
      if (new Set(q.map(x => Math.round(x.top / 4))).size > 1) split.push(m[0]); } }
  return { page: document.documentElement.scrollWidth - innerWidth, wide: box.scrollWidth - box.clientWidth, out, spill, under, split };
}, sel);
withBrowser(async b => {
  for (const [w, s] of SIZES) {
    const at = w + ' px' + (s > 1 ? ', ' + s * 100 + ' % text' : '');
    for (const [name, sheet, sel, open] of SCREENS) {
      const p = await openSheet(b, sheet, w, 'dark', null), lost = [];   // lost: font files that didn't come, and why
      p.on('requestfailed', r => /woff2/.test(r.url()) && lost.push(r.url() + ' ' + (r.failure() || {}).errorText)); p.on('response', r => /woff2/.test(r.url()) && r.status() >= 400 && lost.push(r.url() + ' ' + r.status()));
      if (s > 1) { const c = await p.context().newCDPSession(p); await c.send('Page.enable'); await c.send('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * s), fixed: Math.round(13 * s) } });
        await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')); await still(p); }
      await open(p); await still(p);
      const L = await look(p, sel);
      // a font that failed: the wider fallback breaks a long word, and document.fonts.status says "loaded" all the same (#1284)
      const fonts = await p.evaluate(() => [...document.fonts].filter(f => /error|loading/.test(f.status)).map(f => f.family + ' ' + f.weight + ' ' + f.status)); if (fonts.length || lost.length) Object.assign(L, { fonts, lost });
      check(name + ' at ' + at + ': nothing sticks out, no word leaves its button, is covered or breaks in two', L.page <= 0 && L.wide <= 1 && !L.out.length && !L.spill.length && !L.under.length && !L.split.length, L);
      await shot(p, 'sheet-fits-' + name.replace(/\W+/g, '-').toLowerCase() + '-' + w + '-' + s * 100);
      if (MAIN[name]) {
        const gap = await p.evaluate(([sel, main]) => { const x = document.querySelector(sel).getBoundingClientRect(), m = [...document.querySelectorAll(main)].pop().getBoundingClientRect(); return Math.round(x.right - m.right); }, [sel, MAIN[name]]);
        check(name + ' at ' + at + ': the main button sits on the right', gap >= 0 && gap <= 24, gap);
      }
      check(name + ' at ' + at + ': no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
  }
  // the picked tab, clear of the arrows (the strip's smooth scrolling off, so it is there at once)
  for (const w of [320, 390]) {
    const p = await openSheet(b, RF, w); await p.addStyleTag({ content: '#tabs{scroll-behavior:auto!important}' });
    for (const t of await p.evaluate(() => visTabs())) {
      await p.evaluate(t => showTab(t), t);
      await still(p);
      const r = await p.evaluate(() => { const t = document.querySelector('#tabs'), a = t.querySelector('[aria-selected="true"]').getBoundingClientRect(), hit = s => { const e = document.querySelector('.tabarrow.' + s), q = e.getBoundingClientRect(); return q.width && q.left < a.right && q.right > a.left; }, n = document.querySelector('#tabs').getBoundingClientRect();
        return { l: Math.round(a.left - n.left), r: Math.round(n.right - a.right), under: !!(hit('l') || hit('r')), ends: [t.scrollLeft < 1, t.scrollLeft > t.scrollWidth - t.clientWidth - 1] }; });
      check('tab ' + t + ' at ' + w + ' px: whole, clear of the arrows and their fade (44 px)', !r.under && (r.l >= 43 || r.ends[0]) && (r.r >= 43 || r.ends[1]) && r.l >= 0 && r.r >= 0, r);
    }
    await p.close2();
  }
  for (const [u, big, small] of [['imperial', '30', 'feet'], ['metric', '9', 'metres']]) {
    const p = await openSheet(b, RF, 390, 'dark', u); await p.click('[data-act="statsmenu"]'); await still(p);
    const r = await p.evaluate(() => { const t = document.querySelector('.sdcore [data-term="Speed"]'); return [t.querySelector('.m').firstChild.textContent, t.querySelector('small').textContent, t.getAttribute('aria-label'), document.querySelector('#vitals .vt:nth-child(4) .v').textContent.trim()]; });
    check('Core stats: Speed in ' + small + ', as the tile says', r[0] === big && r[1] === small && r[2] === 'Speed ' + big + (u === 'metric' ? ' m' : ' ft') && r[3].startsWith(big), r);
    await p.close2();
  }
  // a computer: going back to the hit roll, the lone "Damage roll" button keeps its place on the left (#1098 review: it floated in the middle)
  { const p = await openSheet(b, RF, 1280); await p.evaluate(() => document.querySelector('[data-hit]').click()); await wait(p); await p.click('#dock [data-act="rolldmg"]'); await wait(p); await p.click('#dock [data-act="rollview"][data-v="hit"]'); await still(p);
    const gap = await p.evaluate(() => { const b = document.querySelector('#dock .navrow [data-act="rollview"]'); return Math.round(b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left); });
    check('hit roll seen again on a computer: "Damage roll" sits on the left', gap >= 0 && gap <= 12, gap); await p.close2(); }
  const p = await openSheet(b, RF); await p.evaluate(() => showTab('combos')); await still(p);
  const heads = await p.evaluate(() => [combos().length, document.querySelectorAll('[data-panel="combos"] .sechead').length]);
  check('Combos: no "All combos" heading over nothing', heads[0] === 0 && heads[1] === 1, heads);
  await p.close2();
});
