// Action resources fold their text like the Gear tab's items (Menno, 25 Nov: "Make the descriptions of these actions
// also collapsible, like item descriptions"; src/engine/10-panels.js resFold, the same details.use as #276): every
// resource with a text shows one line with a chevron, shut by default; a tap opens the whole text; open or shut is
// remembered on this device (a reload keeps it); a resource that is switched on still shows its "on" text unfolded.
// Phone 390 px, light and dark screenshots, on the invented trial-brute sheet.
// Run: node tools/test/res-fold.js (after the build), or via tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, OUT } = require('./lib');

withBrowser(async browser => {
  for (const scheme of ['dark', 'light']) {
    const p = await openSheet(browser, 'trial-brute', 390, scheme);
    await p.evaluate(() => { ui.tipOpen = {}; saveUi(); render(); showTab('combat'); document.querySelector('#res').scrollIntoView(); });
    const st = () => p.evaluate(() => { const rows = [...document.querySelectorAll('#res .resrow')].filter(r => RES.some(x => !x.spell && x.desc && r.querySelector('b').textContent === x.name && !(x.toggle && S.active[x.key])));
      return rows.map(r => { const d = r.querySelector('details.use'); return { n: r.querySelector('b').textContent, fold: !!d, open: !!(d && d.open), h: d ? Math.round(d.getBoundingClientRect().height) : 0 }; }); });
    let s = await st();
    if (scheme === 'dark') {
      check('every action resource with a text has a fold, shut, one line high', s.length >= 2 && s.every(x => x.fold && !x.open && x.h <= 48), s);
      const first = s[0].n;
      await p.evaluate(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n); r.querySelector('details.use > summary .chev').click(); }, first);
      await p.waitForFunction(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n); return r.querySelector('details.use').open; }, first);
      s = await st(); const one = s.find(x => x.n === first);
      check('a tap opens the whole text (' + first + ')', one.open && one.h > 48, one);
      await p.reload(); await p.waitForFunction(() => typeof showTab === 'function' && !!document.querySelector('#res .resrow')); await p.evaluate(() => { showTab('combat'); document.querySelector('#res').scrollIntoView(); });
      s = await st();
      check('a reload keeps it open, the others shut', s.find(x => x.n === first).open && s.filter(x => x.n !== first).every(x => !x.open), s);
      await p.evaluate(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n); r.querySelector('details.use > summary').click(); }, first);
      await p.waitForFunction(() => ![...document.querySelectorAll('#res details.use')].some(d => d.open));
      // a resource switched on (Rage) shows its "on" text, not a fold
      const on = await p.evaluate(() => { const x = RES.find(r => r.toggle && !r.spell); if (!x) return null; S.active[x.key] = true; render(); showTab('combat');
        const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === x.name); const out = { n: x.name, fold: !!r.querySelector('details.use'), txt: (r.querySelector('.small.muted') || {}).textContent || '' };
        S.active[x.key] = false; render(); showTab('combat'); return out; });
      check('a resource switched on shows its "on" text unfolded', !on || (!on.fold && on.txt.length > 0), on);
    }
    await p.evaluate(() => { const r = document.querySelector('#res details.use'); r.open = true; r.closest('.resrow').scrollIntoView({ block: 'center' }); });
    await p.screenshot({ path: path.join(OUT, 'res-fold-390-' + scheme + '.png') });
    check(scheme + ': no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
