// The one filter bar on the Spells and Traits tabs (#198 items 15 and 16, Menno 17 Nov: ONE bar, one or two lines on
// a phone; filterBar, src/engine/08b-spells.js). Checks, at 320 / 390 px and on a laptop: the bar's height (2 lines at
// most), that a group chip opens its popover inside the screen and only one at a time, OR within a group and AND
// across groups, the count on the group chip, All clearing everything, Escape closing and giving focus back, a tap
// outside closing, keyboard focus staying on a ticked option, and that a saved "healing" element pick (before Healing
// became a Role) is dropped. Plus the short class line at the top (#198 item 10) and Traits' "Your character" card (#682).
// Run: node tools/test/filter-bar.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

const bar = p => p.evaluate(() => { const b = document.querySelector('.panel:not([hidden]) .fltbar') || document.querySelector('.fltbar'); const r = b.getBoundingClientRect(), ch = b.querySelector('.chip').getBoundingClientRect().height;
  return { h: Math.round(r.height), lines: Math.round((r.height + 6) / (ch + 6)), groups: [...b.querySelectorAll('.fltg')].map(x => x.dataset.g) }; });
const pop = p => p.evaluate(() => { const o = [...document.querySelectorAll('.fltpop')].filter(x => !x.hidden);
  return { open: o.length, inside: o.every(x => { const g = x.parentElement.getBoundingClientRect(), l = g.left + (parseFloat(x.style.left) || 0); return l >= 0 && l + x.offsetWidth <= document.documentElement.clientWidth; }) }; });
const shown = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="spells"] .spell[data-sk]')].filter(x => !x.hidden).map(x => x.dataset.f));

withBrowser(async browser => {
  for (const width of [320, 390, 1280]) {
    const at = '@'+width+' ';
    // ── Spells ──
    const p = await openSheet(browser, 'trial-mage', width, 'light');
    await p.evaluate(() => { ui.spE = ['heal', 'fire']; ui.tab = 'spells'; render(); });
    check(at+'spells: a saved "healing" element pick is dropped (Healing is a Role now)', await p.evaluate(() => !ui.spE.includes('heal') && ui.spE.includes('fire')));
    await p.click('[data-act="spall"]');
    const b = await bar(p);
    check(at+'spells: one bar, All plus the groups, on 2 lines at most', b.lines <= 2 && b.groups.join() === 'sprole,spland,spcast,spel', b);
    await p.click('[data-act="fbopen"][data-g="spel"]'); await p.waitForTimeout(250);
    let o = await pop(p);
    check(at+'spells: Element opens one popover, inside the screen', o.open === 1 && o.inside, o);
    await p.click('[data-act="fbopen"][data-g="sprole"]'); await p.waitForTimeout(250);
    o = await pop(p);
    check(at+'spells: opening Role closes Element (one at a time), still inside the screen', o.open === 1 && o.inside && await p.evaluate(() => fbOpen === 'sprole'), o);
    const all = (await shown(p)).length;
    await p.click('[data-act="spf"][data-f="dmg"]');
    const dmg = await shown(p);
    check(at+'spells: Role Damage shows only damage spells, the popover stays open, focus stays on the option', dmg.length && dmg.length < all && dmg.every(f => f.split(' ').includes('dmg'))
      && (await pop(p)).open === 1 && await p.evaluate(() => document.activeElement && document.activeElement.dataset.f === 'dmg'), dmg.length);
    const hasUtil = await p.evaluate(() => !!document.querySelector('[data-act="spf"][data-f="util"]'));
    if (hasUtil) { await p.click('[data-act="spf"][data-f="util"]');
      const du = await shown(p);
      check(at+'spells: two options in one group widen it (Damage or Utility)', du.length > dmg.length && du.every(f => /\b(dmg|util)\b/.test(f)), du.length); }
    check(at+'spells: the group chip says how many are ticked', /\((1|2)\)/.test(await p.evaluate(() => document.querySelector('.fltg[data-g="sprole"]').textContent)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    check(at+'spells: Escape closes the popover and gives focus back to its group chip', (await pop(p)).open === 0 && await p.evaluate(() => document.activeElement && document.activeElement.dataset.g === 'sprole'));
    await p.click('[data-act="fbopen"][data-g="spland"]'); await p.waitForTimeout(200);
    const save = await p.evaluate(() => !!document.querySelector('[data-act="spf"][data-f="save"]'));
    if (save) { await p.click('[data-act="spf"][data-f="save"]');
      const ds = await shown(p);
      check(at+'spells: across groups the filter narrows (Damage and Save)', ds.every(f => /\bsave\b/.test(f) && /\b(dmg|util)\b/.test(f)), ds.length); }
    await p.mouse.click(5, 5); await p.waitForTimeout(150);
    check(at+'spells: a tap outside closes the popover', (await pop(p)).open === 0);
    await p.click('[data-act="spall"]');
    check(at+'spells: All clears every group', (await shown(p)).length === all && await p.evaluate(() => !ui.spF.length && !ui.spE.length && document.querySelector('[data-act="spall"]').classList.contains('on')));
    check(at+'spells: no sideways scroll, no page errors', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !p.errs.length, p.errs);
    await p.close2();
    // ── The class line at the top and Traits' "Your character" card (a rogue-fighter) ──
    const t = await openSheet(browser, 'rogue-fighter', width, 'light');
    const lines = await t.evaluate(() => ({ top: (document.querySelector(innerWidth >= 1040 ? '.whodesk' : '.col-stats .wholine, [data-panel="stats"] .wholine') || {}).textContent, cls: DATA.classes.map(k => k.name + ' ' + k.level) }));
    check(at+'class line at the top: short, levels without subclasses ("Level 6 Halfling, Rogue 3 and Fighter 3")', /^Level \d+ .+, .+ and .+$/.test(lines.top || '') && lines.cls.every(c => lines.top.includes(c)) && !/\(|proficiency/.test(lines.top), lines);
    await t.evaluate(() => { ui.trF = []; ui.trS = []; ui.tab = 'traits'; render(); });
    check(at+'Traits: the "Your character" card shows the proficiency bonus (#682)', await t.evaluate(() => /proficiency bonus/.test((document.querySelector('[data-panel="traits"] .trwho') || {}).textContent || '')));
    const tb = await bar(t);
    check(at+'traits: one bar, All plus Timing and From, on 1 line', tb.lines === 1 && tb.groups.join() === 'trkind,trsrc', tb);
    const vis = () => t.evaluate(() => [...document.querySelectorAll('[data-panel="traits"] .tr')].filter(x => !x.hidden && !x.closest('.trsec[hidden]')).map(x => x.dataset.k + '|' + x.closest('.trsec').dataset.src));
    const n0 = (await vis()).length;
    await t.click('[data-act="fbopen"][data-g="trkind"]'); await t.click('[data-act="trf"][data-f="B"]');
    const bonus = await vis();
    check(at+'traits: Bonus shows only bonus-action traits, the popover stays open', bonus.length && bonus.length < n0 && bonus.every(x => x.split('|')[0].includes('B')) && (await pop(t)).open === 1, bonus.length);
    await t.keyboard.press('Escape'); await t.click('[data-act="fbopen"][data-g="trsrc"]'); await t.click('[data-act="trs"][data-f="Rogue"]');
    const br = await vis();
    check(at+'traits: across groups it narrows (Bonus and Rogue)', br.length && br.every(x => x.endsWith('|Rogue') && x.split('|')[0].includes('B')), br);
    check(at+'traits: the From chip counts (1); popover inside the screen', /\(1\)/.test(await t.evaluate(() => document.querySelector('.fltg[data-g="trsrc"]').textContent)) && (await pop(t)).inside);
    await t.click('[data-act="trclr"]');
    check(at+'traits: All clears both groups', (await vis()).length === n0 && await t.evaluate(() => !ui.trF.length && !ui.trS.length));
    check(at+'traits: no sideways scroll, no page errors', await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !t.errs.length, t.errs);
    await t.close2();
    // ── ➕ Add item: Rarity, Price and Attunement (Menno, 30 Dec) ──
    const a = await openSheet(browser, 'rogue-fighter', width, 'light');
    await a.evaluate(() => { goTab('gear'); openItemPicker(); }); await a.waitForSelector('.itemmodal .irow');
    const price = await a.evaluate(() => ['40000 gp', '1500 gp', '25 gp'].map(c => itemFacts({ n: 'x', k: 'gear', c })));
    check(at+'Add item: a price of a thousand or more has its comma', price.join('|') === '40,000 gp|1,500 gp|25 gp', price);
    const rows = () => a.evaluate(() => { const by = new Map(ITEMS.items.map(x => [x.n, x])); return [...document.querySelectorAll('.itemmodal .irow')].map(b => { const i = by.get(b.dataset.n); return { n: i.n, r: i.rar || '', gp: itGp(i), k: itCat(i), att: !!i.att }; }); });
    const groups = () => a.evaluate(() => [...document.querySelectorAll('.itflt .fltg')].map(x => x.dataset.g).join());
    const open = g => a.click('.itflt [data-g="'+g+'"]'), tick = (g, k) => a.click('.itflt [data-act="'+g+'"][data-k="'+k+'"]'), cat = k => a.click('.itemmodal [data-i="cat"][data-k="'+k+'"]');
    const full = (await rows()).length;
    check(at+'Add item: all items, three filters', full > 400 && await groups() === 'itrar,itgp,itatt', full);
    await open('itrar'); await tick('itrar', 'rare');
    const rare = await rows();
    check(at+'Add item: Rare shows only rare items, never Very Rare; the options stay open and inside the window', rare.length > 50 && rare.every(x => /^Rare\b/.test(x.r)) && (await pop(a)).open === 1 && await a.evaluate(() => { const o = document.querySelector('.itflt .fltpop:not([hidden])'), l = o.parentElement.getBoundingClientRect().left + (parseFloat(o.style.left) || 0), w = document.querySelector('.ibox').getBoundingClientRect(); return l >= w.left && l + o.offsetWidth <= w.right; }), rare.length);
    await tick('itrar', 'uncommon');
    check(at+'Add item: Rare and Uncommon together widen it', (await rows()).length > rare.length);
    await a.keyboard.press('Escape');
    check(at+'Add item: Escape shuts the options, not the window', (await pop(a)).open === 0 && await a.evaluate(() => !!document.querySelector('.itemmodal')));
    await open('itatt'); await tick('itatt', 'yes');
    const ra = await rows();
    check(at+'Add item: with Needs attunement it narrows', ra.length > 0 && ra.every(x => x.att && /^(Rare|Uncommon)\b/.test(x.r)), ra.length);
    await a.keyboard.press('Escape'); await a.click('.irow[data-n="'+ra[0].n+'"]'); await a.waitForSelector('.idet'); await a.click('.itemmodal [data-i="back"]');
    check(at+'Add item: back from an item keeps the filters', (await rows()).length === ra.length);
    await a.click('[data-act="itfall"]');
    check(at+'Add item: All clears them', (await rows()).length === full);
    await open('itgp'); await tick('itgp', '1');
    const cheap = await rows();
    check(at+'Add item: Up to 1 gp', cheap.length > 20 && cheap.every(x => x.gp !== null && x.gp <= 1), cheap.length);
    check(at+'Add item: a category with nothing that cheap hides', await a.evaluate(() => document.querySelector('.itemmodal [data-i="cat"][data-k="magic"]').hidden));
    await a.keyboard.press('Escape'); await a.fill('#itq', 'zzz');
    check(at+'Add item: nothing left says to clear a filter', /Clear a filter/.test(await a.textContent('.ilist')) && (await rows()).length === 0);
    await a.fill('#itq', ''); await a.click('[data-act="itfall"]'); await cat('potion');
    check(at+'Add item: potions by rarity and price, not by attunement', await groups() === 'itrar,itgp');
    await cat('magic'); await open('itkind'); await tick('itkind', 'Ring');
    const rings = await rows();
    check(at+'Add item: Magic has Kind; Ring shows the rings', await groups() === 'itkind,itrar,itatt' && rings.length > 10 && rings.every(x => x.k === 'magic') && rings.some(x => /^Ring of/.test(x.n)), rings.length);
    await a.keyboard.press('Escape'); await cat('magic'); await a.evaluate(() => { document.querySelector('.ilist').scrollTop = 0; });
    check(at+'Add item: Magic off again, Kind and its pick go too', (await rows()).length === full && !/itkind/.test(await groups()));
    // ── ＋ adds one at once, with Undo; your own item; full height on a phone (#1242) ──
    const has = n => a.evaluate(x => ADDED.filter(r => r.inv.name === x).map(r => r.inv.qty).join(), n), plus = n => a.click('.irow[data-n="'+n+'"] .iplus');
    await a.fill('#itq', 'rope'); await plus('Rope');
    check(at+'Add item: ＋ adds one and the window stays open', await has('Rope') === '1' && await a.evaluate(() => !!document.querySelector('.itemmodal .geartoast .gundo')));
    await plus('Rope');
    check(at+'Add item: ＋ again makes it 2, on one entry', await has('Rope') === '2', await has('Rope'));
    await a.click('.geartoast .gundo');
    check(at+'Add item: Undo takes the last one off', await has('Rope') === '1', await has('Rope'));
    await plus('Rope'); await a.click('.geartoast .gundo'); await a.fill('#itq', 'arrows'); await plus('Arrows');
    check(at+'Add item: Arrows come by 20', await a.evaluate(() => (ADDED.find(r => r.inv.name === 'Arrows') || { inv: {} }).inv.qty === 20 || (S.spent || {}).Arrows === -20));
    // the note never covers ×, also with the longest name; a magic shield keeps its AC; a full sheet says so
    await a.fill('#itq', 'decanter'); await plus('Decanter of Endless Water'); await a.waitForTimeout(250);
    const free = () => a.evaluate(() => { const t = document.querySelector('.geartoast'); if (!t) return 'no note'; const r = t.getBoundingClientRect(), w = document.querySelector('.ibox').getBoundingClientRect();
      const bad = [...document.querySelectorAll('.ibox button')].filter(b => !t.contains(b) && b.offsetParent).filter(b => { const q = b.getBoundingClientRect(), l = b.closest('.ilist,.idet'), c = l ? l.getBoundingClientRect() : w, top = Math.max(q.top, c.top), bot = Math.min(q.bottom, c.bottom); return bot > top && r.top < bot - 1 && r.bottom > top + 1 && r.left < q.right && r.right > q.left; });
      return bad.length ? bad.map(b => b.className + ' ' + b.textContent).join() : r.top >= w.top && r.bottom <= w.bottom && r.left >= w.left && r.right <= w.right; });
    check(at+'Add item: the note covers no button and stays in the window', await free() === true, await free()); await a.click('.geartoast .gundo');
    await a.fill('#itq', 'shield +1'); await plus('Shield +1');
    check(at+'Add item: ＋ on Shield +1 is a shield with its AC', await a.evaluate(() => ADDED.some(r => r.inv.name === 'Shield +1' && r.inv.filter === 'Armor' && r.inv.ac === 2)), await a.evaluate(() => ADDED.map(r => r.inv).filter(i => /Shield/.test(i.name)))); await a.click('.geartoast .gundo');
    check(at+'…and Undo takes it off', !(await has('Shield +1')));
    await a.fill('#itq', 'lute'); await a.click('.irow .irpick'); await a.waitForSelector('[data-i="add"]');
    await a.evaluate(() => { window.adMax = ADD_MAX.ui; ADD_MAX.ui = 0; }); await a.click('[data-i="add"]');
    check(at+'Add item: Add on a full sheet says so and keeps the window', await a.evaluate(() => { ADD_MAX.ui = window.adMax; return !!document.querySelector('.idet') && /already holds/.test(document.querySelector('.itemmodal .geartoast').textContent); }) && await free() === true, await free()); await a.click('.itemmodal [data-i="back"]');
    await a.fill('#itq', 'rope'); await plus('Rope'); await a.fill('#itq', 'weapon +1'); await plus('Weapon +1');
    check(at+'Add item: the details open without the last note: a tap on Add is Add', !(await a.$('.geartoast')) && await a.evaluate(() => { const r = document.querySelector('[data-i="add"]').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('[data-i="add"]')); }));
    check(at+'Add item: ＋ on an item with a choice opens its details', await a.evaluate(() => !!document.querySelector('#itbase')) && !(await has('Weapon +1'))); await a.click('.itemmodal [data-i="back"]');
    check(at+'Add item: a phone gets the whole height', width >= 600 || await a.evaluate(() => { const r = document.querySelector('.ibox').getBoundingClientRect(); return r.top === 16 && Math.round(innerHeight - r.bottom) === 16; }));
    await a.fill('#itq', 'Zorp <b>egg'); await a.click('[data-i="own"]'); await a.waitForSelector('#lootname');
    check(at+'Add item: your own item takes the typed name along, as text', await a.inputValue('#lootname') === 'Zorp ‹b>egg' && !(await a.$('.ibox')));
    await a.click('[data-l="stow"]'); check(at+'…and it is on the sheet', await has('Zorp ‹b>egg') === '1');
    await a.evaluate(() => openItemPicker()); await a.waitForSelector('.irow');
    check(at+'Add item: no sideways scroll, no page errors', await a.evaluate(() => { const l = document.querySelector('.itop'); return l.scrollWidth <= l.clientWidth && document.documentElement.scrollWidth <= innerWidth; }) && !a.errs.length, a.errs);
    await a.close2();
  }
});
