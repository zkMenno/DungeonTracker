// Counts the fixed sleeps a browser test spends (#364 job 2): every page.waitForTimeout (a test's own setTimeout
// pauses are not counted), so "why is this test slow" has a number instead of a guess. Loaded before a test:
//   NODE_OPTIONS="--require $PWD/tools/test/sleep-audit.js" node tools/test/<test>.js
// At exit it prints one line to stderr: "sleep-audit: <file> slept <s> s in <n> fixed waits (of <total> s)".
// Measurement only: it changes no timing and tools/test.sh never loads it.
'use strict';
const path = require('path'), Module = require('module'), t0 = Date.now();
let ms = 0, n = 0;
const patched = new WeakSet();
// The first page seen tells us the Page prototype, wherever playwright was loaded from.
function patchPage(p) {
  const P = p && Object.getPrototypeOf(p);
  if (!P || patched.has(P) || typeof P.waitForTimeout !== 'function') return p;
  const orig = P.waitForTimeout; patched.add(P);
  P.waitForTimeout = function (t) { ms += +t || 0; n++; return orig.call(this, t); };
  return p;
}
const wrapNewPage = o => { if (o && o.newPage && !o.__sa) { const f = o.newPage; o.newPage = async (...a) => patchPage(await f.apply(o, a)); o.__sa = 1; } return o; };
function wrapBrowser(b) {
  wrapNewPage(b);
  if (b && b.newContext) { const f = b.newContext; b.newContext = async (...a) => wrapNewPage(await f.apply(b, a)); }
  return b;
}
const load = Module._load;
Module._load = function (req, ...rest) {
  const m = load.call(this, req, ...rest);
  if ((req === 'playwright' || req === 'playwright-core') && m && m.chromium && !m.chromium.__sa) {
    const f = m.chromium.launch; m.chromium.launch = async (...a) => wrapBrowser(await f.apply(m.chromium, a)); m.chromium.__sa = 1;
  }
  return m;
};
process.on('exit', () => {
  const f = path.basename(process.argv[1] || '?');
  process.stderr.write(`sleep-audit: ${f} slept ${(ms / 1000).toFixed(1)} s in ${n} fixed waits (of ${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
});
