// Folded tip boxes and the attack star (#209). On Jory's Combat tab, at phone (390 px) and computer (1280 px) width,
// light and dark: every tip box starts folded to one line with a chevron (a <details>, src/engine/10-panels.js
// foldTips); a tap opens it and shows the whole text; a reload keeps it open (ui.tipOpen, this device) and a second
// tap folds it again, also kept. Every attack card has its ☆ / ★ in the header before the name: never inside a tip,
// never over the card's text, never in the column of the floating ↕ Sections button; tapping it still stars the
// attack. Screenshots: tips-star-<width>-<scheme>.png (the Spear card, folded and open).
// Run: node tools/test/tips-star.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, settled, shot, OUT, DIST } = require('./lib');
// Jory's sheet with a pack that has weapon tips (the engine's PACK.weaponTip, §10): the test-only pack plus an invented
// tip on every versatile weapon, long enough to fold (the real pack with tips lives in a private module, #984)
const SHEET = path.join(OUT, 'tips-star-jory.html');
fs.writeFileSync(SHEET, fs.readFileSync(path.join(DIST, 'quillfeather.html'), 'utf8').replace('<script id="pack"></script>', () => '<script id="pack">'
  + fs.readFileSync(path.join(__dirname, '..', '..', 'packs', 'quillfeather.js'), 'utf8')
  + "PACK.weaponTip = w => w.versatile ? '<p class=\"tip\">Tip: with your bow in the other hand the ' + esc(w.name.toLowerCase()) + ' rolls ' + esc(w.dice)"
  + " + '. Put the bow on your back and hold it in both hands in melee to roll ' + esc(w.versatile) + ' instead, at the cost of the free hand you need for a potion.</p>' : '';"
  + '</script>'));
// boxes overlap (by more than half a pixel)?
const hit = (a, b) => a && b && a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
// what the Combat tab shows: each tip (open, line count, height) and each attack card's star and text boxes
const look = p => p.evaluate(() => {
  const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  const pane = document.querySelector('[data-panel="combat"]');
  const tips = [...pane.querySelectorAll('.tip')].map(t => { const tx = t.querySelector(t.open ? '.foldbd' : '.foldln'), lh = parseFloat(getComputedStyle(tx).lineHeight);
    return { k: t.dataset.tipk, details: t.tagName === 'DETAILS', open: t.open, chev: !!t.querySelector('summary .chev'),
      lines: Math.round(tx.getBoundingClientRect().height / lh), full: tx.textContent, box: box(t), tapH: t.querySelector('summary').getBoundingClientRect().height }; });
  const cards = [...pane.querySelectorAll('.atk')].map(c => { const s = c.querySelector('[data-act="fav"]'), name = c.querySelector('.t');
    // the card's text, word by word: any word box the star would cover (the star's own name text excluded)
    const words = []; const walk = n => { if (n.nodeType === 3 && n.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(n);
      [...r.getClientRects()].forEach(q => words.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom })); }
      else if (n.nodeType === 1 && n !== s) n.childNodes.forEach(walk); };
    walk(c);
    return { name: name && name.textContent.replace(/[☆★]/g, '').trim(), star: s && box(s), inHead: !!(s && s.closest('.t')), inTip: !!(s && s.closest('.tip')), words }; });
  const jb = document.querySelector('#jumpbtn'); const jump = jb && !jb.hidden && jb.getClientRects().length ? box(jb) : null;
  return { tips, cards, jump, W: innerWidth };
});
withBrowser(async browser => {
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) {
    const at = '@' + width + ' ' + scheme + ': ';
    const p = await openSheet(browser, SHEET, width, scheme);
    await p.evaluate(() => showTab('combat')); await p.waitForTimeout(300);
    let v = await look(p);
    const spear = () => v.tips.find(t => t.k === 'w:Spear');
    check(at + 'Jory has tip boxes on the Combat tab (Spear and the other two-handed-capable weapons)', v.tips.length >= 1 && !!spear(), v.tips.map(t => t.k));
    check(at + 'every tip starts folded to one line with a chevron', v.tips.every(t => t.details && !t.open && t.chev && t.lines === 1), v.tips);
    check(at + 'a folded tip is one tap target at least 44 px high', v.tips.every(t => t.tapH >= 44), v.tips.map(t => t.tapH));
    check(at + 'the folded line starts with the tip text', /^Tip: with your bow/.test(spear().full));
    // every attack card: star in the header before the name, not in a tip, not over text, not in the Sections column
    const bad = v.cards.filter(c => !c.star || !c.inHead || c.inTip || c.words.some(w => hit(c.star, w)) || v.tips.some(t => hit(c.star, t.box)));
    check(at + 'every attack card has its star in the header, clear of the text and the tips (' + v.cards.map(c => c.name).join(', ') + ')', v.cards.length >= 2 && !bad.length, bad.map(c => c.name));
    check(at + 'Unarmed Strike has its star in the header too', v.cards.some(c => /Unarmed/.test(c.name) && c.inHead));
    // (the floating button is a phone thing; on a computer the sections sit side by side)
    if (width === 390) check(at + 'no star sits in the column of the floating Sections button', !!v.jump && v.cards.every(c => c.star.right < v.jump.left), { jump: v.jump });
    if (width === 390) await p.evaluate(() => document.querySelector('[data-tipk="w:Spear"]').closest('.atk').scrollIntoView({ block: 'center' }));
    await shot(p, 'tips-star-' + width + '-' + scheme + '-folded');
    // tap → open, whole text; reload → still open; tap → folded, kept after a reload
    await p.click('[data-tipk="w:Spear"] > summary'); await p.waitForFunction(() => (ui.tipOpen || {})['w:Spear']); v = await look(p);
    check(at + 'a tap opens the tip and shows all of it', spear().open && (width > 400 || spear().lines > 1), spear());
    check(at + 'opening one tip leaves the others folded', v.tips.filter(t => t.k !== 'w:Spear').every(t => !t.open));
    if (width === 390) await p.evaluate(() => document.querySelector('[data-tipk="w:Spear"]').closest('.atk').scrollIntoView({ block: 'center' }));
    await settled(p, '[data-tipk="w:Spear"] .chev'); await shot(p, 'tips-star-' + width + '-' + scheme + '-open');
    await p.reload(); await p.waitForTimeout(900); await p.evaluate(() => showTab('combat')); await p.waitForTimeout(300); v = await look(p);
    check(at + 'after a reload the opened tip is still open', spear() && spear().open);
    // (the toggle event comes a moment after the tap: wait for the saved choice, not a fixed time)
    await p.click('[data-tipk="w:Spear"] > summary'); await p.waitForFunction(() => !(ui.tipOpen || {})['w:Spear']); await p.reload(); await p.waitForTimeout(900); await p.evaluate(() => showTab('combat')); await p.waitForTimeout(300); v = await look(p);
    check(at + 'folded again, it stays folded after a reload', spear() && !spear().open);
    // the star still stars: Dagger on, then off
    const fav = () => p.evaluate(() => { const b = [...document.querySelectorAll('[data-panel="combat"] [data-act="fav"]')].find(x => x.dataset.k === 'Dagger'); return b && b.getAttribute('aria-pressed'); });
    const was = await fav();
    await p.click('[data-panel="combat"] [data-act="fav"][data-k="Dagger"]'); const now = await fav();
    check(at + 'tapping the Dagger star stars or unstars it', was !== now && now !== null, { was, now });
    check(at + 'no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
