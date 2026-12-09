// Shared set-up for the landing's sheet clips (#567; tools/stageshow/sheet-clips/README.md): one invented player on the
// local server with Corwin (900000001) and Pip (900000002), saved as a Playwright storage state; a phone at the clips'
// full iPhone screen, 9:19.5 (402 × 874 css px, the iPhone 17's, at device scale 2 forced on the browser: the screencast frames
// are 804 × 1748 device pixels, the sharpest that still films smoothly; cut.py makes the web sizes; Menno, 9 Dec).
const { chromium } = require('/home/claude/dungeontracker/node_modules/playwright');
const watch = require('/home/claude/dungeontracker/tools/test/web/watch.js');
const fs = require('fs');
const S = 'http://127.0.0.1:8090', ST = '/tmp/sheet-clips/state.json';
exports.S = S;
exports.W = 402; exports.H = 874; exports.DSF = +process.env.CLIPS_DSF || 2;   // 804 × 1748 frames; at 3 (the phone's own 1206 × 2622) headless Chromium drops to ~16 fps
exports.browser = () => chromium.launch({ executablePath: watch.CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-device-scale-factor=' + exports.DSF] });
exports.ctx = async b => {
  const o = { viewport: { width: exports.W, height: exports.H }, deviceScaleFactor: exports.DSF, colorScheme: 'dark', hasTouch: true, isMobile: true };
  if (fs.existsSync(ST)) o.storageState = ST;
  const c = await b.newContext(o);
  await c.addInitScript(() => { try { localStorage.setItem('umami.disabled', '1'); localStorage.setItem('dt-tips', '123'); } catch (_) {} });
  await c.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort());
  return c;
};
exports.setup = async () => {
  fs.mkdirSync('/tmp/sheet-clips', { recursive: true });
  if (fs.existsSync(ST)) return JSON.parse(fs.readFileSync(ST + '.urls'));
  const b = await exports.browser(), c = await exports.ctx(b), p = await c.newPage(), urls = {};
  await p.goto(S + '/#signin'); await p.fill('input[name=email]', 'clips' + Date.now() + '@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-clips');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');
  for (const [k, id] of [['corwin', 900000001], ['pip', 900000002]]) {
    await p.goto(S + '/'); await p.waitForSelector('#add'); await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id + '/x'); await p.click('#add button');
    await watch.onboard(p); await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1500); urls[k] = new URL(p.url()).pathname;
  }
  await c.storageState({ path: ST }); fs.writeFileSync(ST + '.urls', JSON.stringify(urls)); await b.close(); return urls;
};
// open a sheet, put away the Verify card (Later) and wait for the page to settle
exports.open = async (p, url) => {
  await p.goto(S + url); await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1200);
  await p.evaluate(() => { ui.dicePrompted = true; saveUi(); });   // no "want a different dice set?" note mid-clip
  const later = p.getByRole('button', { name: 'Later', exact: true }); if (await later.count()) { await later.first().click(); await p.waitForTimeout(500); }
};
