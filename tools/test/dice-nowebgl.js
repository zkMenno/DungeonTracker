// 3D dice without WebGL (#323, Menno's Firefox, 20 Nov: a blocked video driver). In a browser that can't draw WebGL,
// rolls show the flat result with no error, the web app never fetches three.js (a claude.ai sheet loads it at once, but
// never asks it for a context), and the ☰ menu's "Dice rolling" line says why
// (src/engine/06-3d-dice.js d3Can, 06b-throw-dice.js d3Off). Two browsers: one as usual (proves this machine has
// WebGL, so the second run means something) and one started with WebGL switched off.
// Run: node tools/test/dice-nowebgl.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { chromium } = require('playwright');
const { check, openSheet, wait, shot } = require('./lib');
const exe = process.env.CHROMIUM || '/opt/pw-browsers/chromium';

// A sheet with the web app's dice settings shown (claude.ai sheets have no "Dice rolling" row: FEATURES.throwDice
// is off there, as throw.js checks), console errors and three.js requests counted from the start
async function sheet(browser){
  const p = await openSheet(browser, 'trial-brute', 390);
  p.cerrs = []; p.on('console', m => { if (m.type() === 'error') p.cerrs.push(m.text()); });
  // the web app fetches three.js through window.d3Load at the first roll (a claude.ai sheet loads it at once): count calls
  await p.evaluate(() => { window.__loads = 0; const l = window.d3Load; window.d3Load = function(){ __loads++; return l && l.apply(this, arguments); }; });
  await p.evaluate(() => { FEATURES.throwDice = true; ui.dicePrompted = true; ui.rollSpeed = 'quick'; saveUi(); render(); });
  return p;
}
// one Strength check, rolled as a player would; resolves with what the roll card shows and whether 3D dice were drawn
async function rollOnce(p){
  await p.evaluate(() => { const n = document.querySelector('#dock .roll .n'); if (n) n.remove(); rollCheckMode('Strength', 3, 'norm'); });
  await wait(p);
  try { await p.waitForFunction(() => /^\d+/.test(((document.querySelector('#dock .roll .n') || {}).innerText || '').trim()), null, { timeout: 8000 }); } catch (_) {}
  return p.evaluate(() => ({ total: (((document.querySelector('#dock .roll .n') || {}).innerText || '').trim().match(/^\d+/) || [''])[0], three: !!window.THREE, renderer: !!D3.r,
    waiting: !!document.querySelector('.throwfx:not(.thrown)'), canvas: !!document.querySelector('canvas.dice3d') }));
}
// the "Dice rolling" row's line in the ☰ menu
async function rollingLine(p){
  await p.click('#menubtn'); await p.waitForTimeout(300);
  const t = await p.evaluate(() => { const b = document.querySelector('[data-act="menuview"][data-v="rolling"] .dst span'); return b ? b.textContent : null; });
  return t;
}

(async () => {
  let failed = 0; const ck = (...a) => { if (!check(...a)) failed++; };
  // ── As usual: WebGL is there ──
  { const b = await chromium.launch({ executablePath: exe });
    try {
      const p = await sheet(b);
      ck('as usual: this browser can draw WebGL (d3Can)', await p.evaluate(() => d3Can() === true));
      const line = await rollingLine(p);
      ck('as usual: the Dice rolling line says nothing about 3D being off', !!line && !/3D dice off/.test(line), line);
      await p.close2();
    } finally { await b.close(); }
  }
  // ── WebGL switched off ──
  { const b = await chromium.launch({ executablePath: exe, args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] });
    try {
      const p = await sheet(b);
      ck('no WebGL: d3Can says so', await p.evaluate(() => d3Can() === false));
      const r = await rollOnce(p);
      ck('no WebGL: the roll shows its result (a number on the roll card)', /^\d+$/.test(r.total), r);
      ck('no WebGL: no waiting dice, no 3D canvas, no renderer', !r.waiting && !r.canvas && !r.renderer, r);
      const r2 = await rollOnce(p);
      ck('no WebGL: a second roll shows its result too', /^\d+$/.test(r2.total), r2);
      ck('no WebGL: the rolls never ask for three.js (the web app\'s first-roll load, d3Load)', await p.evaluate(() => __loads === 0), await p.evaluate(() => __loads));
      ck('no WebGL: no page errors', !p.errs.length, p.errs);
      ck('no WebGL: no console errors (three.js never tried a context)', !p.cerrs.length, p.cerrs);
      const line = await rollingLine(p);
      ck('no WebGL: the Dice rolling line says 3D is off and why', /3D dice off/.test(line || '') && /WebGL/.test(line || ''), line);
      await shot(p, 'dice-nowebgl-menu-390');
      await p.close2();
    } finally { await b.close(); }
  }
  if (failed) { console.log(failed + ' failed'); process.exitCode = 1; }
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exitCode = 1; });
