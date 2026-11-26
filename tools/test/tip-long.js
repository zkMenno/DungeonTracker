// Long tooltips get room (Menno, 26 Nov: "when the item, action or spell is in the middle of the screen the tooltip is
// very small … the screen Scrolls up to make the tooltip bigger"; src/engine/16-glossary.js toggleTip). A long
// tooltip on a word in the middle of a phone screen scrolls the page up, at most until the word sits under the sticky
// header, and then fills most of the screen below it, still under its word; a short tooltip in the same place opens
// without scrolling. Phone 390 × 800, on the invented trial-brute sheet.
// Run: node tools/test/tip-long.js (after the build), or via tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, OUT } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390, 'dark');
  await p.setViewportSize({ width: 390, height: 800 });
  // opens the tooltip of a page word whose text is longest (or shortest), with the word in the middle of the screen
  const open = kind => p.evaluate(async kind => {
    closeTip('now'); showTab(kind === 'long' ? 'combat' : 'stats'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const words = [...document.querySelectorAll('.panel.on .term[data-term]')].filter(e => e.offsetParent && !e.closest('.top, #dock, .modal'));
    let t = null, best = kind === 'long' ? 0 : 1e9;
    for (const e of words) { toggleTip(e); const b = document.querySelector('.bubble .bscroll'); const n = b ? b.scrollHeight : 0; closeTip('now');
      if (kind === 'long' ? n > best : (n > 0 && n < best)) { best = n; t = e; } }
    t.scrollIntoView({ block: 'center' }); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const y0 = scrollY, w0 = t.getBoundingClientRect().top; toggleTip(t);
    const bb = document.querySelector('.bubble'); await Promise.all(bb.getAnimations().map(a => a.finished.catch(() => {}))); await new Promise(r => requestAnimationFrame(r));
    const br = bb.getBoundingClientRect(), wr = t.getBoundingClientRect(), hb = document.querySelector('.top').getBoundingClientRect().bottom;
    return { term: t.dataset.term, textH: best, scrolled: Math.round(scrollY - y0), wordFrom: Math.round(w0), wordTo: Math.round(wr.top), hdr: Math.round(hb), h: Math.round(br.height), top: Math.round(br.top), bottom: Math.round(br.bottom), below: br.top >= wr.bottom - 1 };
  }, kind);
  const L = await open('long');
  check('a long tooltip (' + L.term + ') scrolls the page up, its word stays visible under the header', L.scrolled > 50 && L.wordTo >= L.hdr - 2 && L.wordTo < L.wordFrom, L);
  check('…and then fills most of the screen below its word', L.below && L.h >= 380 && L.bottom <= 800, L);
  await p.screenshot({ path: path.join(OUT, 'tip-long-390.png') });
  const S = await open('short');
  check('a short tooltip (' + S.term + ') opens without scrolling', S.scrolled === 0, S);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
