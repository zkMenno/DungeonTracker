// #141 (from #70's review): every full render of the sheet must leave the same number of watchers behind. Before #89
// the header's watchTiles() made a new MutationObserver per render and never dropped the old one, so a phone that
// redrew the sheet all evening (syncs, tab switches, rests) piled them up, each running on every change. This counts
// the MutationObservers and ResizeObservers still watching (observe() minus disconnect(), on the prototypes, so the ones
// made at start-up count too) after two more renders and after 20 more, and that the skills card's drag is bound once
// on the sheet's grid (bindDragList's own mark), however often it redraws. Run: node tools/test/render-watchers.js
// (after the build), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'quillfeather.html', 390, 'dark');
  await p.evaluate(() => {
    const live = window.__watching = new Set();
    for (const C of [window.MutationObserver, window.ResizeObserver]) {
      if (!C) continue; const o = C.prototype.observe, d = C.prototype.disconnect;
      C.prototype.observe = function (...a) { live.add(this); return o.apply(this, a); };
      C.prototype.disconnect = function () { live.delete(this); return d.call(this); };
    }
  });
  const renders = n => p.evaluate(async n => { for (let i = 0; i < n; i++) { render(); await new Promise(r => requestAnimationFrame(r)); } return window.__watching.size; }, n);
  const one = await renders(2), twenty = await renders(20);   // (two first: the tab bar's scroll hint starts its one watcher on the second)
  check('after 20 more renders the sheet watches with as many observers as before (' + one + ')', twenty === one, { one, twenty });
  const drags = await p.evaluate(() => { const g = document.querySelector('main .grid'); return g && g._drags ? Object.keys(g._drags) : null; });
  check('the skills drag is bound once, on the sheet\'s grid', Array.isArray(drags) && drags.filter(k => k === 'sk').length === 1, drags);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
