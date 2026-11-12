// Task 4 of #119: a picture of every screen at 320, 390 and 1280 px wide, light and dark, as a baseline that a later
// run is compared with (tools/visual-diff.js). Public pages, the try-out sheets with their drawers, and, signed in as
// an invented player with the invented Corwin Tidewell: the home page and its tabs and menu, every tab of the sheet,
// the HP drawer, rest, ☰ menu, Quick roll, Sync window, offline bar, the roll card, and the DM screen.
// Pictures are the visible window (not the whole page): steadier, and what a player sees first.
// The baseline lives on the orphan branch visual-baseline (pictures only, so normal clones stay small):
//   node tools/test/polish/visual.js /tmp/vis-new           # take a run (local server: bash tools/devserver.sh reset fixtures)
//   git fetch origin visual-baseline && git worktree add /tmp/vis-base origin/visual-baseline
//   node tools/visual-diff.js /tmp/vis-base /tmp/vis-new    # what changed, with diff pictures
// Kept steady between runs: dice come from a seeded random (the same rolls every run), and the invented player's
// email and name are written as player@example.test / player-fixed in the picture. Left: "synced … ago" and the clock,
// which visual-diff.js's threshold absorbs.
// Admin is left out (it needs the admin account, which the tests never create).
const L = require('./lib'), { B, watch } = L, fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '/tmp/vis-new';
const WIDTHS = [320, 390, 1280], MODES = ['light', 'dark'];

// [name, address ('SHEET' = the invented player's sheet), what to do first (optional), needs sign-in]
const SHOTS = [
  ['front', '/'], ['signin', '/#signin'], ['help', '/help.html'], ['legal', '/legal.html'], ['404', '/no-such-page'],
  ['signed-in', '/signed-in.html'], ['signin-failed', '/signed-in.html?failed=1'],
  ['try-brute', '/try.html?c=brute'], ['try-mage', '/try.html?c=mage'],
  ['try-hp', '/try.html?c=brute', p => p.click('.hptile')],
  ['try-conditions', '/try.html?c=mage', p => p.click('#condbtn')],
  ['try-menu', '/try.html?c=mage', p => p.evaluate(() => toggleMenu())],
  ['try-quickroll', '/try.html?c=mage', p => p.evaluate(() => openRollBox())],
  ['home', '/', null, 1], ['home-menu', '/', p => p.click('#tmbtn'), 1],
  ['home-party', '/', p => p.click('[data-hometab=party]'), 1],
  ['home-account', '/', p => p.evaluate(() => { const t = [...document.querySelectorAll('[data-hometab]')].find(x => /account/i.test(x.dataset.hometab + x.textContent)); if (t) t.click(); }), 1],
  ['sheet-TABS', 'SHEET', null, 1],   // expanded below into one picture per tab
  ['sheet-hp', 'SHEET', p => p.click('.hptile'), 1],
  ['sheet-rest', 'SHEET', async p => { await p.click('#restbtn'); }, 1],
  ['sheet-rest-long', 'SHEET', async p => { await p.click('#restbtn'); await p.click('[data-act=restmode][data-rest=long]'); }, 1],
  ['sheet-menu', 'SHEET', p => p.evaluate(() => toggleMenu()), 1],
  ['sheet-quickroll', 'SHEET', p => p.evaluate(() => openRollBox()), 1],
  ['sheet-sync', 'SHEET', p => { p.evaluate(() => { syncWindow(); }); return p.waitForSelector('.syncwin'); }, 1],
  ['sheet-roll', 'SHEET', p => p.evaluate(() => { showTab('combat'); document.querySelector('[data-panel="combat"] [data-hit]').click(); }), 1],
  ['sheet-offline', 'SHEET', async p => { await p.context().setOffline(true); await p.waitForTimeout(1500); }, 1],
  ['dm', '/dm.html', null, 1],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await L.launch('chromium'), log = [];
  // the invented player, once: a sign-in kept as storage state, and the sheet's address
  const c0 = await b.newContext({ viewport: { width: 390, height: 844 } }); await L.avatars(c0);
  const p0 = await L.player(c0, 'vis', '900000001'); const SHEET = new URL(p0.url()).pathname, HANDLE = SHEET.split('/')[1], EMAIL = p0.email;
  const tabs = await p0.evaluate(() => visTabs()); const state = await c0.storageState(); await c0.close();
  const shots = SHOTS.flatMap(s => s[0] === 'sheet-TABS' ? tabs.map(t => ['sheet-' + t, 'SHEET', p => p.evaluate(k => showTab(k), t), 1]) : [s]);
  for (const w of WIDTHS) for (const mode of MODES) {
    const ctx = await b.newContext({ viewport: { width: w, height: w > 900 ? 860 : 844 }, colorScheme: mode, reducedMotion: 'reduce', locale: 'en-US', storageState: state });
    await L.avatars(ctx);
    // the same dice every run: Math.random and crypto.getRandomValues from one seed (mulberry32)
    const seeded = () => { let a = 119; const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      Math.random = r; if (window.crypto) crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(r() * 2 ** (8 * (arr.BYTES_PER_ELEMENT || 1))); return arr; }; };
    await ctx.addInitScript(seeded);
    for (const [name, url, act, signed] of shots) {
      const anon = !signed ? await b.newContext({ viewport: { width: w, height: w > 900 ? 860 : 844 }, colorScheme: mode, reducedMotion: 'reduce', locale: 'en-US' }) : null;
      if (anon) await anon.addInitScript(seeded);
      const p = await (anon || ctx).newPage(); p.errs = []; watch(p, p.errs); p.setDefaultTimeout(15000);
      const file = `${name}-${w}-${mode}.png`;
      try {
        await p.goto(B + (url === 'SHEET' ? SHEET : url)); await p.waitForLoadState('load');
        if (url === 'SHEET' || /try\.html/.test(url)) await p.waitForSelector('#vitals');
        await p.waitForTimeout(700);
        if (act) { await act(p); await p.waitForTimeout(900); }
        await p.evaluate(() => document.fonts && document.fonts.ready);
        await p.evaluate(([e, h]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
          while ((n = w.nextNode())) if (n.nodeValue.includes(e) || n.nodeValue.includes(h)) n.nodeValue = n.nodeValue.split(e).join('player@example.test').split(h).join('player-fixed');
          document.querySelectorAll('input').forEach(i => { if (i.value.includes(e)) i.value = 'player@example.test'; }); }, [EMAIL, HANDLE]);
        await p.waitForTimeout(200);
        await p.screenshot({ path: path.join(OUT, file), animations: 'disabled', caret: 'hide' });
        log.push(file + (p.errs.filter(e => !/ResizeObserver loop/.test(e)).length ? '  page errors: ' + JSON.stringify(p.errs).slice(0, 200) : ''));
      } catch (e) { log.push(file + '  FAILED: ' + String(e.message).split('\n')[0]); }
      if (name === 'sheet-offline') await (anon || ctx).setOffline(false);
      await p.close(); if (anon) await anon.close();
    }
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'index.txt'), log.join('\n') + '\n');
  const bad = log.filter(l => /FAILED|page errors/.test(l));
  console.log(`${log.length - bad.length} pictures in ${OUT}` + (bad.length ? `, ${bad.length} with problems:\n  ` + bad.join('\n  ') : ''));
  if (bad.length) process.exitCode = 1;
  await b.close();
})();
