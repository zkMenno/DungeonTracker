// The Hit points drawer's amount section (Menno, 18 Nov): Amount, its box, Damage / Heal / Temp HP and the "Last used"
// buttons sit together in one framed section, apart from the quick ±buttons; the amount box has a brass border so it
// stands out. Checked at phone (390 px) and desktop (1400 px), dark and light.
// Run: node tools/test/hp-amount.js (after the build).
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  for (const [w, scheme] of [[390, 'dark'], [390, 'light'], [1400, 'dark']]) {
    const p = await openSheet(browser, 'quillfeather.html', w, scheme), tag = w + ' px ' + scheme + ': ';
    const r = await p.evaluate(async () => { hpRemember(7); openDrawer('hp'); await new Promise(r => setTimeout(r, 600));
      const sec = document.querySelector('#hpedit .hpamtsec'), inp = document.querySelector('#hpamt');
      if (!sec) return { sec: false };
      const cs = getComputedStyle(sec), is = getComputedStyle(inp), brass = (() => { const d = document.createElement('i'); d.style.color = 'var(--brass)'; sec.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; })();
      return { sec: true, framed: parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== 'none' && parseFloat(cs.paddingTop) >= 8,
        holds: ['#hpamt', '[data-act="dmg"]', '[data-act="heal"]', '[data-act="temp"]', '#hprecent'].every(s => sec.querySelector(s)),
        quickOut: !sec.querySelector('[data-act="hpfull"]'), border: is.borderTopColor, brass, bw: parseFloat(is.borderTopWidth) }; });
    check(tag + 'Amount, its box, Damage / Heal / Temp HP and Last used are one framed section', r.sec && r.framed && r.holds && r.quickOut, r);
    check(tag + 'the amount box has a brass border, at least 2 px', r.sec && r.border === r.brass && r.bw >= 2, r);
    check(tag + 'no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
