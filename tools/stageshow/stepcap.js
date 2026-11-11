// Deterministic capture: hosts ?embed=<name> in an iframe, pauses its virtual clock, steps it frame by frame (30 fps)
// and screenshots each frame; logs act.mark() changes by frame. usage: node stepcap.js <name> <H544> <seconds> <outdir>
const { chromium } = require('/home/claude/dungeontracker/node_modules/playwright');
const fs = require('fs');
const [clip, H, secs, out] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]];
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const p = await (await b.newContext({ viewport: { width: 544, height: H }, deviceScaleFactor: 1 })).newPage();
  await p.goto('http://127.0.0.1:5173/');
  await p.evaluate(([clip, H]) => {
    document.open(); document.write(`<style>html,body{margin:0;background:#0C141C;overflow:hidden}iframe{border:0;width:390px;height:${Math.ceil(H / 1.39487)}px;zoom:1.39487;display:block}</style><iframe id="f" src="/?embed=${clip}"></iframe>`); document.close();
    window.__st = null; window.addEventListener('message', e => { if (e.data && e.data.type === 'stageshow:status') window.__st = e.data; });
  }, [clip, H]);
  await p.waitForFunction(() => window.__st && window.__st.ready !== false && document.getElementById('f').contentDocument?.querySelector('.ss-stage'), null, { timeout: 30000 });
  const post = d => p.evaluate(d => document.getElementById('f').contentWindow.postMessage({ type: 'stageshow:control', ...d }, location.origin), d);
  await post({ playing: false, visible: true }); await p.waitForTimeout(300);
  const fps = await p.evaluate(() => 60);
  const per = Math.round(fps / 30), marks = []; let last = '';
  const frame = () => p.evaluate(() => window.__st && window.__st.frame);
  for (let i = 0; i < secs * 30; i++) {
    for (let k = 0; k < per; k++) { const f0 = await frame(); await post({ step: true }); await p.waitForFunction(f0 => window.__st && window.__st.frame !== f0, f0, { timeout: 10000 }); }
    await p.waitForTimeout(5);
    const m = await p.evaluate(() => document.getElementById('f').contentDocument.querySelector('[data-mark]')?.dataset.mark || '');
    if (m !== last) { marks.push([m, i]); last = m; }
    await p.screenshot({ path: `${out}/${String(i).padStart(4, '0')}.png` });
  }
  fs.writeFileSync(out + '.json', JSON.stringify(marks)); console.log(JSON.stringify(marks));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
