// Action resources fold their text like the Gear tab's items (Menno, 25 Nov: "Make the descriptions of these actions
// also collapsible, like item descriptions"; src/engine/10-panels.js resFold, the same details.use as #276): every
// resource with a text shows two lines with a chevron, shut by default; a tap opens the whole text over the row's full width (Menno, 31 Dec); open or shut is
// remembered on this device (a reload keeps it); a resource that is switched on still shows its "on" text unfolded.
// A long D&D Beyond text stops at the end of a sentence, or of a word, and has a Read more that opens all of it in the tooltip; what
// comes back when is a paragraph of its own (Menno, 31 Dec: "Cloud rune … breaks off mid sentence").
// Phone 390 px, light and dark screenshots, on the invented trial-brute sheet.
// Run: node tools/test/res-fold.js (after the build), or via tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, OUT } = require('./lib');

withBrowser(async browser => {
  for (const scheme of ['dark', 'light']) {
    const p = await openSheet(browser, 'trial-brute', 390, scheme);
    await p.evaluate(() => { ui.tipOpen = {}; saveUi(); render(); showTab('combat'); document.querySelector('#res').scrollIntoView(); });
    const st = () => p.evaluate(() => { const rows = [...document.querySelectorAll('#res .resrow')].filter(r => RES.some(x => !x.spell && x.desc && r.querySelector('b').textContent === x.name && !(x.toggle && S.active[x.key])));
      return rows.map(r => { const d = r.querySelector('details.use'); return { n: r.querySelector('b').textContent, fold: !!d, open: !!(d && d.open), h: d ? Math.round(d.getBoundingClientRect().height) : 0 }; }); });
    let s = await st();
    if (scheme === 'dark') {
      check('every action resource with a text has a fold, shut, two lines high at the most', s.length >= 2 && s.every(x => x.fold && !x.open && x.h <= 76), s);
      const first = s[0].n;
      await p.evaluate(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n); r.querySelector('details.use > summary .chev').click(); }, first);
      await p.waitForFunction(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n); return r.querySelector('details.use').open; }, first);
      s = await st(); const one = s.find(x => x.n === first);
      const g = await p.evaluate(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n), d = r.querySelector('details.use').getBoundingClientRect(), w = r.getBoundingClientRect(), c = r.querySelector('.rctl').getBoundingClientRect(); return { left: Math.round(d.left - w.left), right: Math.round(w.right - d.right), under: d.top >= c.bottom - 1 || r.classList.contains('wide') }; }, first);
      check('a tap opens the whole text (' + first + '), as wide as the row, under its buttons', one.open && g.left <= 1 && g.right <= 1 && g.under, { one, g });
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
  // ── A class's own counters: the rest line is its own paragraph too, and nothing is lost ──
  { const p = await openSheet(browser, fixtureSheet('paladin-barb', () => {}, 'res-fold-class'), 390, 'dark', 'imperial');
    const rows = await p.evaluate(() => { showTab('combat'); return RES.filter(r => /[.!?)] (All |One )?.*[Bb]ack on a [^.]*\.?$/.test(r.desc) && !/<p>/.test(r.desc)).map(r => { const d = document.createElement('div'); d.innerHTML = resFold(r); const ps = [...d.querySelectorAll('.foldbd > p')].map(x => x.textContent); return { name: r.name, ps, same: ps.join(' ') === Object.assign(document.createElement('div'), { innerHTML: r.desc }).textContent }; }); });
    check('a class counter\'s rest line is its own paragraph, and no word is lost', rows.length > 0 && rows.every(r => r.ps.length === 2 && r.same && /ack on a/.test(r.ps[1])), rows); await p.close2(); }
  // ── Long texts (invented) ──
  const LONG = 'When a creature you can see within 30 feet of you is hit, you can turn the blow to another creature near the rune. ' + 'The new target takes the hit with the same roll, whatever the range. '.repeat(4) + 'This is the very last sentence.';
  const F = fixtureSheet('rogue-fighter', d => { d.actions = (d.actions || []).concat([['Mist Rune', LONG], ['Fog Rune', 'mist '.repeat(90) + 'END'], ['Short Rune', 'A short <b>text</b>.']].map(([name, text]) => ({ name, text, max: 1, reset: 1, used: 0 }))); }, 'res-fold');
  for (const width of [320, 390, 1280]) {
    const p = await openSheet(browser, F, width, 'dark', 'imperial'), at = '@' + width + ' ';
    await p.evaluate(() => { ui.tipOpen = {}; render(); showTab('combat'); });
    const row = n => p.evaluate(n => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === n), d = r.querySelector('details.use'), ps = [...d.querySelectorAll('.foldbd > p')].map(x => x.textContent.trim()); return { ps, more: !!d.querySelector('.resmore'), line: d.querySelector('.foldln').textContent }; }, n);
    const l = await row('Mist Rune'), f = await row('Fog Rune'), sh = await row('Short Rune');
    check(at + 'a long text stops at the end of a sentence', /range\. …$/.test(l.ps[0]) && l.more, l);
    check(at + '…or of a word when it has none', /mist…$/.test(f.ps[0]) && f.more, f.ps[0].slice(-20));
    check(at + 'what comes back when is a paragraph of its own', [l, f, sh].every(x => /^Back on a short rest\.$/.test(x.ps[x.ps.length - 1])), [l.ps, sh.ps]);
    check(at + 'a short text has no Read more, and its markup stays text', !sh.more && sh.ps[0] === 'A short <b>text</b>.', sh);
    await p.evaluate(() => { const r = [...document.querySelectorAll('#res .resrow')].find(r => r.querySelector('b').textContent === 'Mist Rune'); r.querySelector('details.use').open = true; r.scrollIntoView({ block: 'center' }); });
    await p.click('.resmore:visible'); await p.waitForSelector('#bubble');
    check(at + 'Read more opens the whole text in the tooltip', await p.evaluate(() => /This is the very last sentence\./.test(document.querySelector('#bubble').textContent) && /Back on a short rest/.test(document.querySelector('#bubble').textContent)), await p.evaluate(() => document.querySelector('#bubble').textContent));
    check(at + 'no sideways scroll, no page errors', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !p.errs.length, p.errs); await p.close2();
  }
});
