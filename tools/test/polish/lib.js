// Shared helpers for the polish-phase tests (#119 and its siblings): pick a Playwright engine by name, print PASS /
// FAIL lines, and make an invented player with an invented character on a LOCAL server (tools/devserver.sh reset
// fixtures). Why a separate file: tools/test/web/*.js is shared by many parked branches, so these tests import its
// helpers (watch.js) and never edit them.
const pw = require('playwright'), watch = require('../web/watch');

const B = process.env.POLISH_SERVER || 'http://127.0.0.1:8090';
// Only Chromium has a fixed path here (watch.CHROMIUM); WebKit and Firefox come from `npx playwright install`.
const launch = name => name === 'chromium' ? pw.chromium.launch({ executablePath: watch.CHROMIUM }) : pw[name].launch();
// Firefox has no isMobile; WebKit and Chromium get a phone profile when asked.
const phone = name => name === 'firefox' ? { viewport: { width: 390, height: 844 }, hasTouch: true }
  : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

// One result line; marks the run failed on a FAIL. `tag` is the browser or task, so a combined log stays readable.
const results = [];
const ok = (tag, name, cond, detail) => {
  results.push({ tag, name, pass: !!cond, detail });
  if (!cond) process.exitCode = 1;
  console.log((cond ? 'PASS ' : 'FAIL ') + '[' + tag + '] ' + name + (cond || detail === undefined ? '' : '  → ' + JSON.stringify(detail).slice(0, 300)));
};
// Runs fn and turns a thrown error (a timeout, a missing element) into one FAIL line instead of ending the run.
const step = async (tag, name, fn) => {
  try { const r = await fn(); if (r !== undefined) ok(tag, name, r); return r; }
  catch (e) { ok(tag, name, false, String(e.message || e).split('\n')[0]); return undefined; }
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
// D&D Beyond portraits answered locally (no network in CI or here).
const avatars = ctx => ctx.route('https://www.dndbeyond.com/avatars/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

// player(ctx, tag, id) → the page with a fresh invented player's sheet open (Pip by default). Signs up through the
// front page's password form, adds the character by link, keeps the suggested username.
const player = async (ctx, tag, id = '900000002') => {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
  p.email = 'pol' + tag + Date.now() + Math.floor(Math.random() * 1e4) + '@example.test';
  await watch.signUp(p, B, p.email);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id); await p.click('#add button');
  await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
  return p;
};

module.exports = { B, launch, phone, ok, step, results, avatars, player, watch, PNG };
