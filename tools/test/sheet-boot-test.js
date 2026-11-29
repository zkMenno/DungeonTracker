// The sheet tests' boot script (served at /sheet-boot-test.js by tools/test/lib.js, never built or deployed): the test
// stand-in for web/try-boot.js. lib.js writes each test sheet as the built try-out page (dist/web/try.html) with this
// script in place of try-boot.js and the character already in the page (<script id="<pack id>-data">), so a test runs
// the web app's own sheet: the same page frame, styles, engine, classes and themes players get.
// What it does, like try-boot.js: sets window.SHEET (trial: no account, no server, the tracker and notes stay in this
// browser), then loads themes → classes → the pack (data-pack on this tag) → main, in that order.
// Unlike try-boot.js: a window.SHEET a test set first (addInitScript) is kept, so is a pack a test wrote into the
// page's <script id="pack"> (lib.js leaves it empty), no try-out bar, the pack is any one in packs/ (lib.js serves the test-only ones too), and after
// the engine has started rolls go automatically (FEATURES.throwDice = false), as the sheet tests were written for
// (the ones about throwing switch it back on: FEATURES.throwDice = true), and three.js is fetched at once, so the
// first roll already has 3D dice (players get it at their first roll, #89; the sheet tests were written for dice that
// are there from the start). window.__sheetBooted is set once it ran.
(async () => {
  const me = document.currentScript, pack = me.dataset.pack, id = me.dataset.id;
  // the address with the build's ?v= the page already preloads (build.js ENGINE_PRELOAD), as try-boot.js does: without
  // it every test sheet fetched the engine twice (700 KB more per page through the one-thread test server) and its
  // load waited for both, which under a full run took roll-card's fixture past the 8 s goto (#233)
  window.withV = p => { const l = [...document.querySelectorAll('link[rel=preload][as=script]')].find(x => x.getAttribute('href').split('?')[0] === p);
    return l ? l.getAttribute('href') : p; };
  // a test may set its own window.SHEET first (an init script: a shared sheet, a copy…): that one stays
  if (!window.SHEET) window.SHEET = { trial: true, mine: true, partyLog: false, character: { id }, async pull() { throw new Error('test sheet: no sync'); } };
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok;
    s.onerror = () => no(new Error('load ' + src)); document.body.appendChild(s); });
  await load(withV('/engine/themes.js')); await load(withV('/engine/classes.js'));
  // the page's own <script id="pack"> (empty in lib.js's sheets) may hold another pack a test put there: it ran as the
  // page was read (a pack only defines PACK), so the pack file is loaded only when PACK isn't there yet
  if (typeof PACK === 'undefined') await load('/packs/' + pack + '.js');
  await load(withV('/engine/main.js'));
  if (typeof FEATURES === 'object') FEATURES.throwDice = false;
  if (window.d3Load) window.d3Load();   // three.js now, not at the first roll (see above)
  window.__sheetBooted = true;
})();
