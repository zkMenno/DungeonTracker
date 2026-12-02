// Records one landing clip (#567) from the local server: node rec.js crit|hp. Screencast frames (JPEG, device pixels,
// 544 px wide) with their times go to /tmp/sheet-clips/rec-<clip>/; cut.py turns them into a 30 fps MP4 and a poster.
const L = require('./lib.js'), fs = require('fs');
const clip = process.argv[2], H = clip === 'crit' ? 653 : 657;   // 652 × 1.395 = 910 (hero), 657 × 1.395 = 916
const dir = '/tmp/sheet-clips/rec-' + clip + '/'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
(async () => {
  const urls = await L.setup(), b = await L.browser(), c = await L.ctx(b, H), p = await c.newPage();
  await L.open(p, clip === 'crit' ? urls.corwin : urls.pip);
  if (clip === 'crit') await p.click('#tabs [data-tab=combat]');
  await p.addStyleTag({ content: '.tapdot{position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.35);box-shadow:0 0 0 2px rgba(255,255,255,.55);pointer-events:none;animation:tapdot .55s cubic-bezier(.2,.8,.2,1) forwards}@keyframes tapdot{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.25);opacity:0}}' });
  if (clip === 'hp') {   // off camera: back to the character's own 34/45 (each take saves its damage to the account): Full, then −5 −5 −1
    await p.click('.hptile'); await p.waitForSelector('[data-act=hpfull]', { state: 'visible' }); await p.click('[data-act=hpfull]'); await p.waitForTimeout(300);
    for (const n of ['-5', '-5', '-1']) { await p.click(`[data-act=hpadj][data-n="${n}"]`); await p.waitForTimeout(250); }
    await p.getByRole('button', { name: /Aye/ }).first().click(); await p.waitForTimeout(800);
    console.log('HP before the take:', (await p.locator('.hptile').textContent()).trim());
  }
  await p.waitForTimeout(1500);
  const tap = async loc => { const bx = await loc.boundingBox(); await p.evaluate(([x, y]) => { const d = document.createElement('div'); d.className = 'tapdot'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 700); }, [bx.x + bx.width / 2, bx.y + bx.height / 2]); await p.waitForTimeout(120); await loc.click(); };
  const wait = ms => p.waitForTimeout(ms);
  // the screencast
  const s = await c.newCDPSession(p), frames = []; let n = 0;
  s.on('Page.screencastFrame', async f => { const name = String(n++).padStart(5, '0') + '.jpg'; fs.writeFileSync(dir + name, Buffer.from(f.data, 'base64')); frames.push([name, f.metadata.timestamp]); try { await s.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (_) {} });
  await s.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1, maxWidth: 544, maxHeight: 920 });
  const marks = {}; const t0 = Date.now() / 1000, mark = k => { marks[k] = Date.now() / 1000; };
  await wait(400); mark('start'); await wait(1300);
  if (clip === 'crit') {
    await p.evaluate(() => { window.__r = Math.random; Math.random = () => 0.999; });   // the d20 lands on 20
    await tap(p.getByRole('button', { name: /Attack/ }).nth(1)); await wait(1100);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(2600);
    await p.evaluate(() => { Math.random = window.__r; }); await wait(1600);
    await tap(p.getByRole('button', { name: /Roll damage/ })); await wait(1000);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(2600); await wait(2600);
    await tap(p.getByRole('button', { name: /Aye/ }).last()); await wait(1600);
  } else {
    await tap(p.locator('.hptile')); await wait(1000);
    await tap(p.locator('[data-act=hpadj][data-n="-5"]')); await wait(900);
    await tap(p.getByRole('button', { name: /Aye/ }).first()); await wait(900);
    await tap(p.locator('#vitals button', { hasText: 'Init' }).first()); await wait(1100);
    await tap(p.getByRole('button', { name: /^.?Roll$/ }).last()); await wait(900);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(2600); await wait(2600);
    await tap(p.getByRole('button', { name: /Aye/ }).last()); await wait(1300);
  }
  mark('end'); await wait(400);
  await s.send('Page.stopScreencast');
  fs.writeFileSync(dir + 'frames.json', JSON.stringify({ frames, marks }));
  console.log(clip, frames.length, 'frames', (marks.end - marks.start).toFixed(1), 's');
  await b.close();
})();
