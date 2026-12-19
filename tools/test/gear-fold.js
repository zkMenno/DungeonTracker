// Folded "what it does" lines on the Gear tab (#276, feedback H4-8). On Jory's Gear tab, at phone (390 px) and computer
// (1280 px) width, light and dark: every item's "what it does" text (USES, src/engine/11-gear-and-traits.js useFold)
// starts folded to one line with a chevron, in a <details> whose whole line is a 44 px tap target; a tap opens it and
// shows the whole text; a reload keeps it open (ui.tipOpen "g:<item>", this device) and a second tap folds it again,
// also kept. Opening one leaves the others shut, tapping the item's name still opens its tooltip (not the fold), and
// a short name keeps its buttons beside it. Screenshots: gear-fold-<width>-<scheme>-folded / -open.
// Run: node tools/test/gear-fold.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, settled, shot } = require('./lib');
const ROPE = '[data-panel="gear"] details.use[data-tipk="g:Rope"]';
// what the Gear tab shows: each "what it does" line (folded or open, line count, tap height) and its row's layout
const look = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item .use')].map(d => {
  const tx = d.querySelector(d.open ? '.foldbd' : '.foldln') || d, s = d.querySelector('summary'), row = d.closest('.item'), n = row.querySelector('.iname'), c = row.querySelector('.gearctl');
  const lh = parseFloat(getComputedStyle(tx).lineHeight);
  return { k: d.dataset.tipk, details: d.tagName === 'DETAILS', open: !!d.open, chev: !!(s && s.querySelector('.chev')), lines: Math.round(tx.getBoundingClientRect().height / lh),
    tapH: s ? s.getBoundingClientRect().height : 0, name: n && n.textContent,
    beside: c && n ? c.getBoundingClientRect().top < n.getBoundingClientRect().bottom : null };
}));
// open the Gear tab and wait for its rows (no fixed pause)
const gear = async p => { await p.evaluate(() => showTab('gear')); await p.waitForSelector('[data-panel="gear"] .item .use', { state: 'attached' }); };
const center = p => p.evaluate(s => { const d = document.querySelector(s); if (d) d.scrollIntoView({ block: 'center' }); }, ROPE);
withBrowser(async browser => {
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) {
    const at = '@' + width + ' ' + scheme + ': ';
    const p = await openSheet(browser, 'quillfeather.html', width, scheme);
    await gear(p);
    let v = await look(p);
    const rope = () => v.find(t => t.k === 'g:Rope');
    check(at + 'Jory\'s Gear tab has "what it does" lines (Rope among them)', v.length >= 5 && !!rope(), v.map(t => t.k));
    check(at + 'every one starts folded to one line with a chevron', v.every(t => t.details && !t.open && t.chev && t.lines === 1), v.filter(t => !(t.details && !t.open && t.chev && t.lines === 1)));
    check(at + 'each folded line is one tap target at least 44 px high', v.every(t => t.tapH >= 44), v.map(t => t.tapH));
    check(at + 'short names keep their buttons beside them (Rope, Backpack; and Rations, two buttons, from 1280 px: at 390 px the item picture leaves them no room)', (width < 1000 ? ['Rope', 'Backpack'] : ['Rope', 'Rations', 'Backpack']).every(n => (v.find(t => t.name === n) || {}).beside), v.map(t => [t.name, t.beside]));
    await center(p); await settled(p, ROPE); await shot(p, 'gear-fold-' + width + '-' + scheme + '-folded');
    // tap → open, whole text; the others stay shut
    await p.click(ROPE + ' > summary'); await p.waitForFunction(() => (ui.tipOpen || {})['g:Rope']); v = await look(p);
    check(at + 'a tap opens it and shows all of it', rope().open && (width > 400 || rope().lines > 1), rope());
    check(at + 'opening one leaves the others folded', v.filter(t => t.k !== 'g:Rope').every(t => !t.open));
    await center(p); await settled(p, ROPE + ' .chev'); await shot(p, 'gear-fold-' + width + '-' + scheme + '-open');
    // reload → still open; tap → folded, kept after a reload
    await p.reload(); await gear(p); v = await look(p);
    check(at + 'after a reload the opened one is still open', rope() && rope().open);
    await p.click(ROPE + ' > summary'); await p.waitForFunction(() => !(ui.tipOpen || {})['g:Rope']);
    await p.reload(); await gear(p); v = await look(p);
    check(at + 'folded again, it stays folded after a reload', rope() && !rope().open);
    // the item's name still opens its tooltip and leaves the fold alone
    const nm = '[data-panel="gear"] .item:has(> .n ' + ROPE.replace('[data-panel="gear"] ', '') + ') .iname';
    if (await p.$(nm + '.term')) { await p.click(nm);
      const r = await p.evaluate(s => ({ bubble: !!document.querySelector('.gtip, .tipbox, [role="dialog"], [role="tooltip"]'), open: document.querySelector(s).open }), ROPE);
      check(at + 'tapping the name opens the tooltip, not the fold', r.bubble && !r.open, r); }
    check(at + 'no page errors', !p.errs.length, p.errs);
    await p.close2();
  }
});
