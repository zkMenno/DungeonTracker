// Long tooltips get room (Menno, 26 Nov: "when the item, action or spell is in the middle of the screen the tooltip is
// very small … the screen Scrolls up to make the tooltip bigger"; src/engine/16-glossary.js toggleTip). A long
// tooltip on a word in the middle of a phone screen scrolls the page up, at most until the word sits under the sticky
// header, and then fills most of the screen below it, still under its word; a short tooltip in the same place opens
// without scrolling. Phone 390 × 800, on the invented trial-brute sheet.
// Also: every item tooltip on the Gear tab opens with its painted token (#506, below), and every tack and vehicle
// painting is some item's token, its small icon drawn or not (#667).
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
  // #805 (Menno, 9 Dec, Spells tab near the bottom: "At the end of the page, tooltips get smaller.. open them above it
  // so they can be bigger"): the same long tooltip on a word at the very end of the page gets the same big bubble
  // (a spacer under the page makes the room to scroll), and the spacer goes when it closes
  const E = await p.evaluate(async term => {
    closeTip('now'); showTab('combat'); const panel = document.querySelector('.panel.on');
    const w = document.createElement('button'); w.type = 'button'; w.className = 'term'; w.dataset.term = term; w.textContent = term; w.id = 'endword'; panel.appendChild(w);
    window.scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const h0 = document.documentElement.scrollHeight; toggleTip(w);
    const bb = document.querySelector('.bubble'); await Promise.all(bb.getAnimations().map(a => a.finished.catch(() => {}))); await new Promise(r => requestAnimationFrame(r));
    const br = bb.getBoundingClientRect(), wr = w.getBoundingClientRect(), hb = document.querySelector('.top').getBoundingClientRect().bottom;
    const out = { h: Math.round(br.height), below: br.top >= wr.bottom - 2, bottom: Math.round(br.bottom), wordTo: Math.round(wr.top), hdr: Math.round(hb), spacer: !!document.getElementById('tipspace') };
    closeTip('now'); await new Promise(r => requestAnimationFrame(r));
    out.gone = !document.getElementById('tipspace') && document.documentElement.scrollHeight === h0; w.remove(); return out;
  }, L.term);
  check('#805: the long tooltip on a word at the very end of the page gets the same big bubble under its word', E.below && E.h >= 380 && E.bottom <= 800 && E.wordTo >= E.hdr - 2, E);
  check('#805: the room made for it goes when the tooltip closes (page height as before)', E.spacer && E.gone, E);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // #506: an item's tooltip shows its painted token (src/engine/11-gear-and-traits.js itemArtOf, 16-glossary.js
  // toggleTip): on the Gear tab the bubble opens with the round 64 px painting from web/item-art/ beside the kind and
  // name, and stays on screen. A weapon gets its own painting (a greataxe, not the axe family). Dark and light.
  for (const look of ['dark', 'light']) {
    const p = await openSheet(browser, 'trial-brute', 390, look);
    await p.setViewportSize({ width: 390, height: 800 });
    const r = await p.evaluate(async () => {
      // (the test page has no sheet-boot.js: its withV, plain addresses, as the try-out page)
      if (typeof window.withV !== 'function') window.withV = p => p;
      // (the resize from setViewportSize lands first: it closes any open tooltip, §16. Since #621 the item index may
      // already be in when this starts, so the loop no longer waits long enough for it by chance)
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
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
  // #667: the 17 tack and vehicle paintings (data/art/dm-library.json, tier "tack") each show for an item that names
  // them (data/art/icons-items/index.json e[4]), the cart and saddle ones too though those small icons aren't drawn,
  // and each file is there
  { const fs = require('fs'), R = path.join(__dirname, '..', '..');
    const tack = JSON.parse(fs.readFileSync(path.join(R, 'data', 'art', 'dm-library.json'), 'utf8')).items.filter(b => b.tier === 'tack').map(b => b.id);
    const idx = JSON.parse(fs.readFileSync(path.join(R, 'data', 'art', 'icons-items', 'index.json'), 'utf8')).ids;
    const names = Object.keys(idx).filter(n => tack.includes(idx[n][4]));
    const p = await openSheet(browser, 'trial-brute', 390, 'dark');
    const got = await p.evaluate(async names => {
      if (typeof window.withV !== 'function') window.withV = p => p;
      loadItemIcons(); for (let i = 0; i < 50 && !ITIC; i++) await new Promise(r => setTimeout(r, 100));
      return Promise.all(names.map(async n => { const u = itemArtOf(n, true); return { n, u, st: u ? (await fetch(u)).status : 0 }; }));
    }, names);
    const shown = new Set(got.filter(x => x.st === 200).map(x => (/\/item-art\/([a-z0-9-]+)\.webp/.exec(x.u) || [])[1]));
    const missing = tack.filter(t => !shown.has(t));
    check('#667: every tack and vehicle painting shows for its items (' + tack.length + ' paintings, ' + names.length + ' items)', tack.length === 17 && !missing.length, { missing, got: got.filter(x => x.st !== 200) });
    await p.close2(); }
});
