// Records one landing clip (#567; re-shot 9 Dec at the iPhone's 9:19.5) from the local server: node rec.js crit|spell.
// Screencast frames (JPEG, device pixels, 603 × 1311) with their times go to /tmp/sheet-clips/rec-<clip>/; cut.py turns
// them into a 30 fps MP4 and a poster. crit: Corwin's dagger crits, thrown in the Sunken Topaz set. spell: Pip, on his
// Spells tab, takes 5 damage, then casts Eldritch Blast (one beam: hit, damage).
const L = require('./lib.js'), fs = require('fs');
const clip = process.argv[2];
if (!['crit', 'spell'].includes(clip)) { console.error('usage: node rec.js crit|spell'); process.exit(1); }
const dir = '/tmp/sheet-clips/rec-' + clip + '/'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
(async () => {
  const urls = await L.setup(), b = await L.browser(), c = await L.ctx(b), p = await c.newPage();
  await L.open(p, clip === 'crit' ? urls.corwin : urls.pip);
  if (clip === 'crit') {   // off camera: this character's dice set is Sunken Topaz (☰ → Dice Sets does the same), then a fresh load
    await p.evaluate(() => pickDiceSet('topaz')); await L.open(p, urls.corwin);
    console.log('dice set:', await p.evaluate(() => diceSet().name));
    await p.click('#tabs [data-tab=combat]');
  }
  await p.addStyleTag({ content: '.tapdot{position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.35);box-shadow:0 0 0 2px rgba(255,255,255,.55);pointer-events:none;animation:tapdot .55s cubic-bezier(.2,.8,.2,1) forwards}@keyframes tapdot{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.25);opacity:0}}' });
  if (clip === 'spell') {   // off camera: back to the character's own 34/45 (each take saves its damage to the account): Full, then −5 −5 −1
    await p.click('.hptile'); await p.waitForSelector('[data-act=hpfull]', { state: 'visible' }); await p.click('[data-act=hpfull]'); await p.waitForTimeout(300);
    for (const n of ['-5', '-5', '-1']) { await p.click(`[data-act=hpadj][data-n="${n}"]`); await p.waitForTimeout(250); }
    await p.getByRole('button', { name: /Aye/ }).first().click(); await p.waitForTimeout(800);
    console.log('HP before the take:', (await p.locator('.hptile').textContent()).trim());
    await p.click('#tabs [data-tab=spells]'); await p.evaluate(() => scrollTo(0, 0));
  }
  await p.waitForTimeout(1500);
  const tap = async loc => { const bx = await loc.boundingBox(); await p.evaluate(([x, y]) => { const d = document.createElement('div'); d.className = 'tapdot'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 700); }, [bx.x + bx.width / 2, bx.y + bx.height / 2]); await p.waitForTimeout(120); await loc.click(); };
  const wait = ms => p.waitForTimeout(ms);
  // the screencast
  const s = await c.newCDPSession(p), frames = []; let n = 0;
  s.on('Page.screencastFrame', async f => { const name = String(n++).padStart(5, '0') + '.jpg'; fs.writeFileSync(dir + name, Buffer.from(f.data, 'base64')); frames.push([name, f.metadata.timestamp]); try { await s.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (_) {} });
  await s.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1, maxWidth: Math.round(L.W * L.DSF), maxHeight: Math.round(L.H * L.DSF) });
  const marks = {}, mark = k => { marks[k] = Date.now() / 1000; };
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
    await tap(p.getByRole('button', { name: /Aye/ }).first()); await wait(1100);
    const eb = p.locator('.spbtn[data-spell="Eldritch Blast"]');   // a smooth scroll down to the cantrips, as a thumb would
    await p.evaluate(y => scrollTo({ top: y, behavior: 'smooth' }), await eb.evaluate(e => e.getBoundingClientRect().top + scrollY - 330)); await wait(1300);
    await p.evaluate(() => { window.__r = Math.random; Math.random = () => 0.8; });   // the beam's d20 lands high enough to hit
    await tap(eb); await wait(1100);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(2600);
    await p.evaluate(() => { Math.random = window.__r; }); await wait(1300);
    await tap(p.getByRole('button', { name: /Roll damage/ })); await wait(1000);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(2600); await wait(2000);
    await tap(p.locator('.rollsheet button:visible, #dock button:visible').filter({ hasText: '×' }).first()); await wait(800);
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await wait(1300);   // back to the top, where the loop starts
  }
  mark('end'); await wait(400);
  await s.send('Page.stopScreencast');
  fs.writeFileSync(dir + 'frames.json', JSON.stringify({ frames, marks }));
  console.log(clip, frames.length, 'frames', (marks.end - marks.start).toFixed(1), 's');
  await b.close();
})();
