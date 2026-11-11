// Renders the app's own automatic 3D throw (dice3d via web/home-dice.js) as transparent PNG frames at 30 fps.
// Needs a local server (bash tools/devserver.sh) for /three.min.js and /home-dice.js.
// usage: node dicecap.js '<dice json>' <outdir> [set]
const { chromium } = require('/home/claude/dungeontracker/node_modules/playwright');
const fs = require('fs');
const dice = JSON.parse(process.argv[2]), out = process.argv[3], set = process.argv[4] || '', VH = +(process.argv[5] || 657);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: VH }, deviceScaleFactor: 544 / 390 });
  const p = await ctx.newPage(); p.on('console', m => console.log('console:', m.text().slice(0, 200))); p.on('pageerror', e => console.log('err:', e.message));
  await p.clock.install({ time: 0 });
  await p.goto('http://127.0.0.1:8090/legal.html');
  await p.evaluate(() => { document.documentElement.innerHTML = '<head><style>html,body{margin:0;background:transparent!important}.fx{position:fixed;inset:0;pointer-events:none}.fx canvas{position:absolute;inset:0}</style></head><body></body>'; });
  for (const s of ['/three.min.js', '/home-dice.js']) await p.addScriptTag({ url: s });
  await p.evaluate(() => { window.quickRolls = () => false; window.tapToSkip = () => () => {}; window.dicePromptMaybe = () => {}; window.fxBusy = false; }); await p.clock.runFor(500);
  console.log(await p.evaluate(async (set) => { const H = window.HomeDice; if (set) H.use(set); await H.fonts(); return { ready: H.ready(), def: H.def, sets: Object.keys(H.sets).length }; }, set));
  await p.evaluate((d) => { window.__done = false; window.HomeDice.roll(d, () => { window.__done = true; }); }, dice);
  let i = 0;
  for (; i < 150; i++) {
    await p.screenshot({ path: `${out}/${String(i).padStart(3, '0')}.png`, omitBackground: true });
    await p.clock.runFor(1000 / 30);
    if (await p.evaluate(() => window.__done)) break;
  }
  console.log('frames', i + 1, 'done', await p.evaluate(() => window.__done));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
