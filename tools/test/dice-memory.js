// Dice memory and observers (#315, Gemini review J5), measured on a phone-sized sheet at 4× CPU throttle.
// 1. Textures: ROLLS (default 40) 3D throws in a row, half with the player's own set, half with another player's
//    custom set in a new colour each time (a table night: everyone's own dice arrive). The GPU texture count
//    (renderer.info.memory.textures) and the cache (D3.tex) must stay flat once the cache is full, instead of growing
//    with every new colour; evicted textures are disposed (the count on the GPU drops with them).
// 2. Observers: during a throw, the glossary observer (textObs, §16) and the units observer (unitObs, §3b, feet
//    chosen) run no pass on the dice overlay (.fx, the flat and 3D dice), counted by wrapping decorate and unitPass.
// Prints the numbers for the Ready issue. Run: node tools/test/dice-memory.js (after the build; 40 rolls, about a minute). ROLLS=200 for the full measurement.
const { check, withBrowser, openSheet } = require('./lib');
const ROLLS = +process.env.ROLLS || 40;   // the suite's quick run; ROLLS=200 for the Ready issue's numbers

withBrowser(async browser => {
  const p = await openSheet(browser, 'quillfeather.html', 390, 'dark');
  const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // feet, so the units observer is on; quick rolls
  await p.evaluate(() => { ui.rollSpeed = 'quick'; ui.unitsPick = 'imperial'; saveUi(); render(); unitWatch(); });
  // the observer counters: a pass whose root is in (or is) the dice overlay
  await p.evaluate(() => {
    window.__obs = { dec: 0, unit: 0, decFx: 0, unitFx: 0 };
    const inFx = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!(e && e.closest && e.closest('.fx, .fxdice, .dsw')); };
    const d0 = decorate, u0 = unitPass;
    decorate = function (root) { __obs.dec++; if (inFx(root)) __obs.decFx++; return d0.apply(this, arguments); };
    unitPass = function (root) { __obs.unit++; if (root && inFx(root)) __obs.unitFx++; return u0.apply(this, arguments); };
  });
  const throwOne = (i) => p.evaluate(i => new Promise(done => {
    const v = n => 1 + ((i * 7 + n) % 20);
    const hex = x => '#' + (x & 0xffffff).toString(16).padStart(6, '0');
    const fonts = Object.keys(CD_FONTS);
    // even: the player's own set; odd: another player's set, a new colour (and font) each time
    const set = i % 2 ? cdSet({ id: 'zz' + String(i).padStart(4, '0'), name: 'Theirs', cd: cdClean({ col: [hex(i * 2654435761), hex(i * 40503 + 99), hex(i * 69069 + 12345)], font: fonts[i % fonts.length], finish: 'glossy', size: 1 }) }) : undefined;
    const t = setTimeout(() => done('timeout'), 20000);
    dice3d([{ s: 20, v: v(1) }, { s: 6, v: 1 + (i % 6) }, { s: 8, v: 1 + (i % 8) }], () => { clearTimeout(t); done('ok'); }, set ? { set } : undefined);
  }), i);
  const measure = () => p.evaluate(() => ({ gpu: D3.r ? D3.r.info.memory.textures : -1, cache: Object.keys(D3.tex).length,
    px: Object.values(D3.tex).reduce((a, t) => a + [t, t && t.map, t && t.glow, t && t.ember].filter(x => x && x.image).reduce((b, x) => b + x.image.width * x.image.height, 0), 0) }));

  const t0 = Date.now(), at = [];
  let res = await throwOne(0);
  check('three.js started (3D dice)', await p.evaluate(() => !!D3.r), res);
  await p.evaluate(() => { __obs.dec = __obs.unit = __obs.decFx = __obs.unitFx = 0; });
  const obsAfterOne = async () => { const o = await p.evaluate(() => Object.assign({}, __obs)); return o; };
  let firstObs = null;
  for (let i = 1; i <= ROLLS; i++) {
    res = await throwOne(i); if (res !== 'ok') { check('throw ' + i + ' finished', false, res); break; }
    if (i === 1) firstObs = await obsAfterOne();
    if (i % Math.max(1, Math.round(ROLLS / 8)) === 0 || i === ROLLS) at.push(Object.assign({ roll: i }, await measure()));
  }
  const obs = await obsAfterOne();
  const mid = at[Math.floor(at.length / 2)], last = at[at.length - 1];
  console.log('NUMBERS rolls=' + ROLLS + ' throttle=4x time=' + Math.round((Date.now() - t0) / 1000) + 's');
  at.forEach(r => console.log('  after ' + r.roll + ' rolls: GPU textures ' + r.gpu + ', cached ' + r.cache + ', canvas ' + Math.round(r.px * 4 / 1048576 * 10) / 10 + ' MB'));
  console.log('  observer passes over ' + ROLLS + ' rolls: glossary ' + obs.dec + ' (on the dice overlay ' + obs.decFx + '), units ' + obs.unit + ' (on the dice overlay ' + obs.unitFx + '); first roll: ' + JSON.stringify(firstObs));
  check('GPU textures stay flat over the second half of the rolls', last.gpu <= mid.gpu, at);
  check('the texture cache is capped', last.cache <= 400, last);
  check('the glossary observer runs no pass on the dice overlay', obs.decFx === 0, obs);
  check('the units observer runs no pass on the dice overlay', obs.unitFx === 0, obs);
  check('no page errors', !p.errs.length, p.errs.slice(0, 3)); await p.close2();
});
