// The smooth sheet (#1216, the walk of 30 Dec 2026): what a player waited for or scrolled for on a turn.
//   dice   Quick shows the number in about a second, as its menu line says (the tap that ends a throw: throw.js)
//   caster "Not concentrating" is a button in the title line, and says how it works once the list is open; in a fight a
//          starred spell's Cast button is in view on a phone without a scroll
//   fight  "Roll Initiative!" stays until this character is in the order, and one tap from it throws the die
//   aim    the "Aim at" buttons are 44 px high with 8 px between them
//   note   a note half written, or one being edited, and the cursor in it stay when the page is drawn again (a gift, a sync)
//   gift   an offer or an ask that comes in: a mark on Gear, a message once, no redraw of the page (e2e-gifts: two real players)
// Run: node tools/test/smooth-sheet.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, still, shot } = require('./lib');

const thrown = p => p.waitForSelector('.throwfx:not(.thrown)', { timeout: 10000 });
// Notes in the page itself, frame by frame, when the dice left the hand, and when the check's number showed (window.__t)
const clock = p => p.evaluate(() => { const t = window.__t = { fly: 0, shown: 0 };
  (function tick(){ const now = performance.now();
    if (!t.fly && document.querySelector('.throwfx.thrown')) t.fly = now;
    if (t.fly && !t.shown && checkRoll && !checkRoll.veil && !document.querySelector('.throwfx:not(.out)')) { t.shown = now; return; }
    requestAnimationFrame(tick); })(); });
const shown = p => p.waitForFunction(() => window.__t.shown, null, { timeout: 15000 });
const roll = async (p, speed) => { await p.evaluate(s => { ui.rollSpeed = s; saveUi(); rollCheckMode('Wisdom', 2, 'norm'); }, speed); await thrown(p); await clock(p); };
const shut = async p => { await p.evaluate(() => closeRoll()); await p.waitForFunction(() => document.querySelector('#dock').hidden && !fxBusy); };
const right = p => p.evaluate(() => parseInt(document.querySelector('#dock .roll .n').innerText, 10) === checkRoll.t.pick + 2);

withBrowser(async browser => {
  // ── Dice ──
  const p = await openSheet(browser, 'trial-brute', 390);
  // (a natural 20 or 1 plays its own burst before the number, at every speed: DESIGN.md §3; so those are rolled again here)
  await p.evaluate(() => { FEATURES.throwDice = true; ui.dicePrompted = true; saveUi();
    const real = d20; window.d20 = m => { let t; do t = real(m); while (t.pick === 20 || t.pick === 1); return t; }; });
  const took = {};
  for (const speed of ['quick', 'normal', 'slow']) {
    await roll(p, speed); await p.click('.throwskip'); await shown(p);
    took[speed] = Math.round(await p.evaluate(() => window.__t.shown - window.__t.fly));
    check(speed + ': the number is the one rolled', await right(p)); await shut(p);
  }
  check('Quick: the number shows in about a second (1.4 s at most here)', took.quick <= 1400, took);
  check('Normal rests shorter than Slow, Quick shorter than both', took.quick < took.normal && took.normal < took.slow, took);
  check('dice: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── A caster's turn ──
  for (const [width, scheme] of [[320, 'light'], [390, 'dark'], [1280, 'light']]) {
    const at = '@' + width + ' ', s = await openSheet(browser, 'trial-mage', width, scheme);
    await s.click('.tab[data-tab="spells"]'); await s.waitForFunction(() => ui.tab === 'spells' && !animating); await still(s);
    const box = await s.evaluate(() => { const b = document.querySelector('.concopen').getBoundingClientRect(), h = document.querySelector('.panel.on .cardhead h2').getBoundingClientRect();
      return { t: document.querySelector('.concopen').textContent.trim(), line: b.top < h.bottom && b.bottom > h.top, btn: Math.round(b.height), one: document.querySelector('.concopen').scrollHeight <= 46, inside: b.right <= innerWidth && b.left >= 0, box: !!document.querySelector('.concbox') }; });
    check(at + '"Not concentrating" sits in the title line, no box under it' + (width === 320 ? ' (320: on its own line)' : ''), /^Not concentrating/.test(box.t) && (box.line || width === 320) && box.one && box.inside && !box.box, box);
    check(at + '… and is 44 px high', box.btn >= 44, box);
    await shot(s, 'smooth-conc-' + width);
    await s.click('.concopen'); await s.waitForSelector('.concopt');
    check(at + 'open: it says how it works, over the spells to pick', await s.evaluate(() => /Casting a/.test(document.querySelector('.concbox p').textContent)));
    await shot(s, 'smooth-conc-open-' + width); await s.close2();
  }

  // ── Not in the order yet ──
  const fight = (p, list, cur = 0) => p.evaluate(([list, cur]) => { SR.table = { id: 'x', name: 'T' }; window.SHEET.trial = false; window.SHEET.watchTable = () => () => {}; window.SHEET.character = window.SHEET.character || { id: 'me' };
    TR.table = 'x'; trSet({ since: 5, round: 1, cur, at: Date.now(), list: list.map(([n, t, me]) => ({ n, t, c: me ? window.SHEET.character.id : '' })) }, true); }, [list, cur]);
  const bar = p => p.evaluate(() => { const t = q => { const e = document.querySelector('.turnstrip ' + q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, b = document.querySelector('.turnroll'), r = b && b.getBoundingClientRect(), s = document.querySelector('.turnstrip').getBoundingClientRect(), w = document.querySelector('.turnwho');
    return { small: t('.turnround'), who: t('.turnwho'), cut: (() => { const g = document.createRange(); g.selectNodeContents(w); return g.getBoundingClientRect().width > w.getBoundingClientRect().width + .5; })(), roll: !!b, size: r && [Math.round(r.width), Math.round(r.height)], inside: !r || r.right <= s.right && s.right <= innerWidth, say: document.querySelector('.turnbar').getAttribute('aria-label') }; });
  for (const [width, scheme] of [[320, 'dark'], [390, 'light'], [1280, 'light']]) {
    const at = '@' + width + ' ', s = await openSheet(browser, 'trial-brute', width, scheme);
    await fight(s, []); let r = await bar(s);
    check(at + 'a fight starts: "Roll Initiative!" with a Roll button', /^round 1$/i.test(r.small) && r.who === 'Roll Initiative!' && r.roll, r);
    await fight(s, [['Goblin Warrior ×11', 15], ['Bartholomew Longbottom the Third', 9]]); r = await bar(s);
    check(at + 'the first enemy rolled: it stays, whose turn it is stands above it', (width === 320 ? /^round 1$/i : /^round 1\s*, goblin warrior\s+group’s turn$/i).test(r.small) && r.who === 'Roll Initiative!' && r.roll && !r.cut, r);
    check(at + '… said to screen readers too, and Roll is a full target inside the bar', /Goblin Warrior group’s turn\. Roll Initiative!$/.test(r.say) && r.size[1] >= 44 && r.size[0] >= 44 && r.inside, r);
    await shot(s, 'smooth-rollinit-' + width);
    if (width === 390) { await s.evaluate(() => { FEATURES.throwDice = false; });
      // (the server: first out of reach, then it has the roll, 300 ms late)
      await s.evaluate(() => { window.sent = 0; window.SHEET.roll = () => { sent++; return Promise.reject(new Error('no net')); }; });
      await s.click('.turnroll'); await s.waitForFunction(() => checkRoll && !checkRoll.veil && !fxBusy); await shut(s); r = await bar(s); check(at + 'a roll that never reached the table: the bar still asks', r.roll && r.who === 'Roll Initiative!' && await s.evaluate(() => sent) === 1, r);
      await s.evaluate(() => { sent = 0; window.SHEET.roll = b => { sent++; return new Promise(z => setTimeout(() => z({ id: 'abcdefghjkmn', vals: [[12]], d20: null, total: 14, at: Date.now(), shared: true, to: 'table' }), 300)); }; });
      await s.evaluate(() => { const b = document.querySelector('.turnroll'); b.click(); b.click(); }); check(at + 'one tap rolls Initiative', await s.evaluate(() => checkRoll && checkRoll.label === 'Initiative' && !TR.open)); await s.waitForFunction(() => !checkRoll.veil); await shut(s); check(at + 'a double tap sends one roll', await s.evaluate(() => sent) === 1, await s.evaluate(() => sent));
      r = await bar(s); check(at + 'rolled, and not in the order (a Hidden character): the turn shows, Roll is gone for this fight', /Goblin Warrior\s+group’s turn/.test(r.who) && !r.roll && !/Roll Init/.test(r.say), r);
      await s.evaluate(() => { TR.turns.list = []; trPaint(); }); r = await bar(s); check(at + '… also while the order is still empty', r.who === 'Turn order' && !r.roll, r);
      await s.evaluate(() => { trSet(Object.assign({}, TR.turns, { since: 6, at: Date.now() }), true); }); r = await bar(s); check(at + '… and the next fight asks again', r.who === 'Roll Initiative!' && r.roll, r); }
    await fight(s, [['Goblin Warrior ×11', 15], ['Me', 12, true]]); r = await bar(s);
    check(at + 'in the order: the turn as before, no Roll button', r.small.toLowerCase() === 'round 1' && /Goblin Warrior\s+group’s turn/.test(r.who) && !r.roll && !/Roll Init/.test(r.say), r);
    await fight(s, [['Goblin', 15], ['Me', 12, true]], 1); r = await bar(s); check(at + '… and "Your turn!"', r.who === 'Your turn!' && !r.roll, r);
    check(at + 'fight: no page errors', !s.errs.length, s.errs); await s.close2();
  }

  // ── Aim at ──
  for (const width of [320, 390]) {
    const s = await openSheet(browser, 'trial-mage', width); await s.evaluate(() => { FEATURES.throwDice = false; ui.rollSpeed = 'quick'; document.querySelector('[data-hit]').click(); }); await s.waitForFunction(() => cur && cur.t && !cur.veil && !fxBusy);
    await s.evaluate(() => { cur.aim = { list: ['Goblin 1', 'Goblin 2', 'Goblin boss with a very long name indeed', 'Wolf', 'Bugbear'].map((n, i) => ({ id: 'c' + i, n })) }; paintCur([]); }); await still(s);
    const g = await s.evaluate(() => { const R = [...document.querySelectorAll('.aimbtns .btn')].map(b => b.getBoundingClientRect()); let gap = 99;
      R.forEach((a, i) => R.slice(i + 1).forEach(b => { gap = Math.min(gap, Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)); })); return { n: R.length, h: Math.min(...R.map(r => r.height)), gap: Math.round(gap * 10) / 10, right: Math.max(...R.map(r => r.right)) }; });
    check('@' + width + ' the enemies to aim at: 44 px high, 8 px apart, inside the screen', g.n === 5 && g.h >= 44 && g.gap >= 7.9 && g.right <= width, g);
    await shot(s, 'smooth-aim-' + width); await s.close2();
  }

  // ── A note half written ──
  { const s = await openSheet(browser, 'trial-brute', 390); await s.evaluate(() => { goTab('notes'); }); await s.waitForFunction(() => ui.tab === 'notes' && !animating && notesReady);
    await s.fill('#sesstitle', 'The mine'); await s.click('#note-text'); await s.keyboard.type('The baron lied'); await s.keyboard.press('ArrowLeft'); await s.keyboard.press('ArrowLeft');
    const at = () => s.evaluate(() => { const t = document.querySelector('#note-text'); return [t.value, document.activeElement === t, t.selectionStart, document.querySelector('#sesstitle').value]; }), n0 = await at();
    await s.evaluate(() => addedChanged()); check('the page drawn again: the note, its title and the cursor stay', JSON.stringify(await at()) === JSON.stringify(n0) && n0[0] === 'The baron lied' && n0[1], { n0, n1: await at() });
    await s.evaluate(() => { document.activeElement.blur(); goTab('gear'); }); await s.waitForFunction(() => !animating); await s.evaluate(() => { addedChanged(); goTab('notes'); }); await s.waitForFunction(() => !animating);
    check('… also when the player looked at Gear meanwhile, and nothing takes the focus there', (await at())[0] === 'The baron lied' && !(await at())[1], await at());
    await s.click('[data-act="addnote"]'); await s.waitForSelector('[data-act="noteedit"]'); await s.evaluate(() => addedChanged()); check('added: the box is empty and stays so', (await at())[0] === '');
    await s.click('[data-act="noteedit"]'); await s.fill('#note-edit', 'The baron told the truth'); await s.evaluate(() => addedChanged());
    check('a note being edited stays open with its new words', await s.evaluate(() => (document.querySelector('#note-edit') || {}).value) === 'The baron told the truth');
    // a title the app filled in isn't "typed": a newer session's title replaces it; a refused note comes back in the new box
    const title = await s.evaluate(() => { sessTitle = null; NOTES = [{ id: 'a', text: 'x', kind: 'story', at: 1, session: 4, stitle: 'Old crypt' }]; paintSession(); const was = document.querySelector('#sesstitle').value;
      NOTES.push({ id: 'b', text: 'y', kind: 'story', at: 2, session: 5, stitle: 'New keep' }); addedChanged(); return [was, document.querySelector('#sesstitle').value]; });
    check('a session title filled in by the app follows the newest session', title.join() === 'Old crypt,New keep', title);
    const back = await s.evaluate(async () => { const add = notesStore.add; notesStore.add = () => new Promise((_, r) => setTimeout(() => r(new Error('no')), 200));
      document.querySelector('#note-text').value = 'Refused'; const p = addNote(); addedChanged(); await p; notesStore.add = add; return document.querySelector('#note-text').value; });
    check('a note that could not be saved is back in the box, also after a redraw', back === 'Refused', back);
    const other = await s.evaluate(async () => { const add = notesStore.add; notesStore.add = () => new Promise((_, r) => setTimeout(() => r(new Error('no')), 200)); const box = () => document.querySelector('#note-text').value;
      document.querySelector('#note-text').value = 'My secret'; const p = addNote(); setNoteScope('party'); await p; const party = box(); notesStore.add = add; setNoteScope('own'); return [party, box()]; });
    check('… and a private one never lands in the party log\'s box: it waits in My notes', other[0] === '' && other[1] === 'My secret', other);
    // a half-written note waits in its own log while Rolls or the other log is open, and never shows in the other one's box (#1263)
    const drafts = await s.evaluate(() => { const box = () => document.querySelector('#note-text'), out = []; box().value = 'For my eyes'; setNoteScope('rolls'); out.push(!box()); addedChanged(); setNoteScope('own'); out.push(box().value);
      setNoteScope('party'); out.push(box().value); box().value = 'For all'; setNoteScope('rolls'); setNoteScope('own'); out.push(box().value); setNoteScope('party'); out.push(box().value); box().value = ''; setNoteScope('own'); setNoteScope('party'); out.push(box().value); setNoteScope('own'); return out; });
    check('a half-written note is still there after Rolls or the other log, each in its own box', JSON.stringify(drafts) === JSON.stringify([true, 'For my eyes', '', 'For my eyes', 'For all', '']), drafts);
    const two = await s.evaluate(async () => { const add = notesStore.add, box = () => document.querySelector('#note-text'); notesStore.add = () => new Promise((_, r) => setTimeout(() => r(new Error('no')), 200));
      box().value = 'First'; const p = addNote(); box().value = 'Second'; setNoteScope('rolls'); await p; notesStore.add = add; setNoteScope('own'); return box().value; });
    check('… and a refused note comes back above the one begun since: neither is lost', two === 'First\n\nSecond', two);
    check('notes: no page errors', !s.errs.length, s.errs); await s.close2(); }

  // in a fight on a 390 × 844 phone a starred spell's Cast button is in view without a scroll (it was 952 px down)
  { const f = await openSheet(browser, 'trial-mage', 390, 'light', null); await f.setViewportSize({ width: 390, height: 844 });
    await f.evaluate(() => { SR.table = { id: 'x', name: 'T' }; window.SHEET.trial = false; window.SHEET.watchTable = () => () => {}; TR.table = 'x';
      trSet({ since: Date.now(), round: 1, cur: 0, at: Date.now(), list: [{ n: 'Goblin', t: 15 }, { n: DATA.name, t: 9 }] }, true);
      ui.spFav = [DATA.spells.filter(x => spellReady(x))[0].name]; saveUi(); document.querySelector('.tab[data-tab="spells"]').click(); });
    await f.waitForFunction(() => ui.tab === 'spells' && !animating); await still(f);
    const c = await f.evaluate(() => ({ strip: !!document.querySelector('.turnstrip'), y: scrollY, b: Math.round(document.querySelector('.panel.on .spbtn').getBoundingClientRect().bottom) }));
    check('in a fight, a starred spell\'s Cast is in view at 390 × 844 without a scroll', c.strip && c.y === 0 && c.b <= 844, c);
    await shot(f, 'smooth-fight-390'); await f.close2(); }
});
