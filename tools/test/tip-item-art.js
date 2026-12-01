// An item's tooltip shows its painted token (#506; src/engine/11-gear-and-traits.js itemArtOf, 16-glossary.js
// toggleTip): on the Gear tab the bubble opens with the round 64 px painting beside the kind and name, loaded from
// web/item-art/, and the bubble stays inside a 390 px phone screen. A weapon gets its own painting (a longsword, not the
// sword family), an item with no own brief its family's. Phone 390 × 800, the invented trial-brute sheet, dark and light.
// Run: node tools/test/tip-item-art.js (after the build), or via tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, OUT } = require('./lib');

withBrowser(async browser => {
  for (const look of ['dark', 'light']) {
    const p = await openSheet(browser, 'trial-brute', 390, look);
    await p.setViewportSize({ width: 390, height: 800 });
    const r = await p.evaluate(async () => {
      // (the test page has no sheet-boot.js: its withV, plain addresses, as the try-out page)
      if (typeof window.withV !== 'function') window.withV = p => p;
      showTab('gear'); loadItemIcons(); for (let i = 0; i < 50 && !ITIC; i++) await new Promise(r => setTimeout(r, 100));
      const out = [];
      for (const t of [...document.querySelectorAll('[data-panel="gear"] .term[data-item], [data-panel="gear"] .term.iname')].filter(e => e.offsetParent)) {
        t.scrollIntoView({ block: 'center' }); toggleTip(t);
        const b = document.querySelector('#bubble'), img = b && b.querySelector('img.btok');
        if (img) await img.decode().catch(() => {});
        await Promise.all(b.getAnimations().map(a => a.finished.catch(() => {}))); await new Promise(r => setTimeout(r, 250));   // (the grow-in: scaled until it ends)
        const br = b.getBoundingClientRect(), ir = img && img.getBoundingClientRect();
        out.push({ term: t.dataset.term, src: img ? img.getAttribute('src') : '', ok: !!(img && img.naturalWidth === 256), w: ir ? Math.round(ir.width) : 0,
          inside: br.left >= 0 && br.right <= innerWidth && (!ir || (ir.right <= br.right && ir.top >= br.top)) });
        closeTip('now');
      }
      return out;
    });
    const noArt = r.filter(x => !x.ok), bad = r.filter(x => x.w !== 64 || !x.inside);
    check(look + ': every Gear tab item tooltip shows its painted token (' + r.length + ' items)', r.length >= 3 && !noArt.length, noArt);
    check(look + ': the token is 64 px and the bubble stays on screen', !bad.length, bad);
    const sw = r.find(x => /longsword|greataxe|handaxe|javelin/i.test(x.term));
    check(look + ': a weapon gets its own painting, not its family\'s', !sw || /\/item-art\/(longsword|greataxe|handaxe|javelin)\.webp\?v=[0-9a-f]{10}$/.test(sw.src), sw || r.map(x => x.term));
    // a picture to look at: the first weapon's tooltip
    await p.evaluate(async () => { const t = [...document.querySelectorAll('[data-panel="gear"] .term.iname')].find(e => e.offsetParent); t.scrollIntoView({ block: 'center' }); toggleTip(t);
      const img = document.querySelector('#bubble img.btok'); if (img) await img.decode().catch(() => {}); await new Promise(r => setTimeout(r, 300)); });
    await p.screenshot({ path: path.join(OUT, 'tip-item-art-' + look + '.png') });
    check(look + ': no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
