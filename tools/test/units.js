// Imperial or metric (src/engine/03b-units.js): a try-out sheet opens in feet and pounds (#969: imperial is the default,
// and an older device choice, ui.units, is dropped on load); ☰ → Customise → Units (folds open, Imperial first) turns the
// whole sheet into metres and back: the Speed tile, weapon ranges, the carrying line, drawers drawn later (the Speed
// rules bubble), aria-labels; typed notes are left alone. A try-out sheet has no account, so the choice is this
// device's (ui.unitsPick). The account default and the per-character record are covered by apitest.py and e2e-account.
// Run: node tools/test/units.js (after the build), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot } = require('./lib');

// opens ☰ › Units once the menu has finished folding open: pressed while it still moves, on a busy machine the row is no longer
// under the pointer at the release, and the browser then gives the row no click (#1093)
const openUnits = async p => { await p.evaluate(() => toggleMenu()); await still(p); await p.click('#menubox [data-act=menuview][data-v=units]'); await p.waitForSelector('#menubox .unitspick'); };

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390, 'dark', null);   // (the default units: imperial, #969)
  const text = () => p.evaluate(() => document.querySelector('#app').innerText);
  const tile = () => p.evaluate(() => document.querySelector('[data-term="Speed"] .num, [data-term="Speed"]').innerText.replace(/\s+/g, ''));
  const metric = await p.evaluate(() => ({ m: D.speedM, ft: D.speedFt }));
  check('#969 imperial by default: a try-out sheet opens with the Speed tile in feet', (await tile()).includes(metric.ft + 'ft'), await tile());
  // #969: a device's choice from before (ui.units = metric) is dropped on the next open
  await p.evaluate(() => { const v = ls.get(UI_KEY); v.units = 'metric'; ls.set(UI_KEY, v); });
  await p.reload(); await p.waitForSelector('[data-term="Speed"]');
  check('#969 …an old metric choice on this device is dropped: still feet after a reload, and ui.units is gone', (await tile()).includes(metric.ft + 'ft') && await p.evaluate(() => !('units' in ui)), await tile());
  await openUnits(p);
  check('☰ → Customise: Units is the last row and folds open, Imperial first and on', await p.evaluate(() => { const r = document.querySelector('#menubox .unitspick');
    // the last row of its group: no other row after it before the next group heading (Help) or the end
    const u = document.querySelector('#menubox .menulink[data-v=units]'); if (!u) return false;
    for (let e = u.nextElementSibling; e && !e.matches('h3.mgroup'); e = e.nextElementSibling) if (e.matches('.menulink') || e.querySelector('.menulink')) return false;
    const bs = [...r.querySelectorAll('[data-act=units][data-u]')].map(b => b.dataset.u);
    return bs[0] === 'imperial' && bs[1] === 'metric' && r.querySelector('[data-u=imperial]').getAttribute('aria-pressed') === 'true'; }));
  await p.click('#menubox [data-act=units][data-u=metric]'); await p.waitForFunction(m => (document.querySelector('[data-term="Speed"] .num, [data-term="Speed"]').innerText.replace(/\s+/g, '')).includes(m + 'm'), metric.m).catch(() => {});
  check('Metric: the Speed tile in metres, saved for this device', (await tile()).includes(metric.m + 'm') && await p.evaluate(() => ui.unitsPick === 'metric'), await tile());
  await p.click('#menubox [data-act=units][data-u=imperial]'); await p.waitForTimeout(300);
  check('Imperial: the Speed tile in feet', (await tile()).includes(metric.ft + 'ft'), { tile: await tile(), ft: metric.ft });
  check('…saved for this device (a try-out sheet has no account)', await p.evaluate(() => ui.unitsPick === 'imperial'));
  await p.evaluate(() => { if (menuOpen) toggleMenu(); showTab('combat'); }); await p.waitForTimeout(200);
  const t = await text();
  check('…weapon ranges in feet (both numbers of a range), no metres left on the page', /\d+ ft/.test(t) && !/\d m\b/.test(t) && /80\/320 ft|24\/96/.test(t) === /80\/320 ft/.test(t), (t.match(/.{0,20}\d m\b.{0,20}/g) || []).slice(0, 5));
  await p.evaluate(() => showTab('gear')); await p.waitForTimeout(200);
  const carry = await p.evaluate(() => (document.querySelector('[data-carry]') || {}).innerText || '');
  check('…carrying in pounds', /lb/.test(carry) && !/kg/.test(carry), carry);
  // (the Speed tile's accessible name is its own words since #108: "Speed 30ft, explain", so it follows the tile)
  check('…what a screen reader says too (the Speed tile reads feet)', await p.getByRole('button', { name: /^Speed\s*\d+\s*ft\s*,\s*explain$/ }).count() > 0,
    await p.evaluate(() => document.querySelector('[data-term="Speed"]').textContent));
  await p.click('[data-term="Speed"]'); await p.waitForTimeout(400);
  check('…and things drawn later (the Speed drawer)', await p.evaluate(() => { const t = document.body.innerText; return /\d+ (ft|feet)/.test(t) && !/\d m\b/.test(t); }));
  await shot(p, 'units-imperial-390-dark');
  await p.keyboard.press('Escape');
  await openUnits(p);
  await p.click('#menubox [data-act=units][data-u=metric]'); await p.waitForTimeout(300);
  check('Metric again: the page is back in metres', (await tile()).includes(metric.m + 'm') && await p.evaluate(() => ui.unitsPick === 'metric'), await tile());
  // the text conversion itself
  const cv = await p.evaluate(() => [unitText('Range 6/18 m'), unitText('9 m'), unitText('a 1.5-m reach'), unitText('20 metres'), unitText('103.5 kg'), unitText('0.2 kg'), unitText('1.5 km'), unitText('2 m² and 5 mm')]);
  check('conversions: 6/18 m → 20/60 ft, 9 m → 30 ft, 20 metres → 67 feet, 103.5 kg → 230 lb, 0.2 kg → 0.5 lb, 1.5 km → 1 mile; m² and mm untouched',
    cv[0] === 'Range 20/60 ft' && cv[1] === '30 ft' && cv[2] === 'a 5-ft reach' && cv[3] === '67 feet' && cv[4] === '230 lb' && cv[5] === '0.5 lb' && cv[6] === '1 mile' && cv[7] === '2 m² and 5 mm', cv);
  // #1131: what people wrote is never converted (a name that ends in "7m"), the app's own amounts still are
  const own = await openSheet(browser, 'trial-brute', 390, 'dark', null);
  const names = await own.evaluate(async () => {
    DATA.name = 'Rolf 7m'; render(); showTab('notes'); NOTES.push({ id: 'n1', text: 'The pit is 9 m deep', kind: 'story', at: Date.now(), session: 1, stitle: 'Shaft 12m' }); notesReady = true; paintNotes();
    window.SHEET.character = window.SHEET.character || { id: 'me' }; srToast({ by: 'Ann 7m', c: 'x', l: 'Longsword', t: 12, g: [{ n: 1, s: 20, v: [12] }] });
    viewNote(); HO.items = [{ id: 'h1', kind: 'note', title: 'Shaft 12m', note: 'It is 9 m deep' }]; hoOpen('h1');
    const app = document.createElement('p'); app.textContent = 'Reach 9 m'; document.body.appendChild(app);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const t = s => (document.querySelector(s) || {}).textContent || '';
    return { head: t('.who h1'), note: t('.ntext'), title: t('.nmeta'), roll: t('.srtoast .srwho'), locked: t('#viewnote'), hand: t('.homodal'), handSaid: document.querySelector('.homodal').getAttribute('aria-label'), app: app.textContent }; });
  check('#1131 names and notes keep "7m", "9 m" and "12m" as written (header, note, its title, a roll, the read-only note, a handout and its spoken name), the app\'s own 9 m is 30 ft',
    names.head.includes('Rolf 7m') && names.note === 'The pit is 9 m deep' && names.title.includes('Shaft 12m') && names.roll.includes('Ann 7m') && names.locked.includes('Rolf 7m') && names.hand.includes('Shaft 12m') && names.hand.includes('It is 9 m deep') && /Shaft 12m/.test(names.handSaid) && names.app === 'Reach 30 ft', names);
  // #1200: the skip list is a long selector, so only a text that would change is checked against it; checked for every
  // text on the sheet it made a full redraw three times slower on a phone
  const cost = await own.evaluate(() => { let n = 0, texts = 0; const was = Element.prototype.closest; Element.prototype.closest = function (q) { if (q === UNIT_SKIP) n++; return was.call(this, q); };
    try { unitPass(); } finally { Element.prototype.closest = was; }
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) texts++; return { n, texts }; });
  check('#1200 a pass over a sheet already in feet hardly touches the skip list', cost.texts > 500 && cost.n < 50, cost);
  // …also when only the text inside changes, with no new element (the pass then gets the text itself)
  const later = await own.evaluate(async () => { const note = document.querySelector('.ntext'), app = document.createElement('p'); app.textContent = 'x'; document.body.appendChild(app);
    const deep = n => { while (n.firstChild) n = n.firstChild; return n; }; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    deep(note).data = 'Now 9 m deep'; deep(app).data = 'Reach 9 m'; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return { note: note.textContent, app: app.textContent }; });
  check('#1200 a changed text: a note keeps "9 m", the app\'s own turns into 30 ft', later.note.includes('Now 9 m deep') && later.app === 'Reach 30 ft', later);
  check('#1131 no page errors', !own.errs.length, own.errs); await own.close2();
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
  // #285: ☰ shut and opened again before its close had finished (a phone's 170 ms fold, a laptop's fade) opened
  // straight into Units, so the next tap on Units shut it; on a laptop the fade's end then hid the reopened menu.
  for (const w of [390, 1280]) {
    const q = await openSheet(browser, 'trial-brute', w);
    await openUnits(q);
    await q.evaluate(() => { toggleMenu(); toggleMenu(); });   // shut, then open again at once
    const at = await q.evaluate(() => ({ view: menuView, pick: !!document.querySelector('#menubox .unitspick') }));
    await q.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#menubox')), null, { timeout: 3000 }).catch(() => {});
    const after = await q.evaluate(() => ({ open: menuOpen, hidden: document.querySelector('#menubox').hidden }));
    check(w + ' px: ☰ opened again while still closing starts at its main list, not in Units', at.view === 'main' && !at.pick, at);
    check(w + ' px: …and stays shown once the close would have ended', after.open && !after.hidden, after);
    await q.close2();
  }
});
