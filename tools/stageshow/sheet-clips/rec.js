// Records one landing clip (#567; re-shot 9 Dec at the iPhone's 9:19.5) from the local server: node rec.js crit|spell.
// Screencast frames (JPEG, device pixels, 603 × 1311) with their times go to /tmp/sheet-clips/rec-<clip>/; cut.py turns
// them into a 30 fps MP4 and a poster. crit: Corwin's shortbow crits, thrown in the Sunken Topaz set. spell: Pip, on his
// Spells tab, takes 5 damage, then casts Eldritch Blast (one beam: hit, damage) in Davy Jones' Pearl. A soft fingertip
// glides to each button and pauses like a player reading the card (Menno, 9 Dec: "more human", the crit under 20 s).
const L = require('./lib.js'), fs = require('fs');
const clip = process.argv[2];
if (!['crit', 'spell'].includes(clip)) { console.error('usage: node rec.js crit|spell'); process.exit(1); }
const dir = '/tmp/sheet-clips/rec-' + clip + '/'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
(async () => {
  const urls = await L.setup(), b = await L.browser(), c = await L.ctx(b), p = await c.newPage();
  await L.open(p, clip === 'crit' ? urls.corwin : urls.pip);
  // off camera: this character's dice set (☰ → Dice Sets does the same), then a fresh load
  const url = clip === 'crit' ? urls.corwin : urls.pip;
  await p.evaluate(k => pickDiceSet(k), clip === 'crit' ? 'topaz' : 'davyjones'); await L.open(p, url);
  console.log('dice set:', await p.evaluate(() => diceSet().name));
  if (clip === 'crit') await p.click('#tabs [data-tab=combat]');
  await p.addStyleTag({ content: '.tapdot{position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.35);box-shadow:0 0 0 2px rgba(255,255,255,.55);pointer-events:none;animation:tapdot .55s cubic-bezier(.2,.8,.2,1) forwards}@keyframes tapdot{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.25);opacity:0}}'
    + '.finger{position:fixed;left:0;top:0;z-index:99998;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.22);box-shadow:0 0 0 1.5px rgba(255,255,255,.4),0 6px 14px rgba(0,0,0,.35);pointer-events:none;opacity:0;transition:transform .55s cubic-bezier(.3,.7,.2,1),opacity .3s}' });
  if (clip === 'spell') {   // off camera: back to the character's own 34/45 (each take saves its damage to the account): Full, then −5 −5 −1
    await p.click('.hptile'); await p.waitForSelector('[data-act=hpfull]', { state: 'visible' }); await p.click('[data-act=hpfull]'); await p.waitForTimeout(300);
    for (const n of ['-5', '-5', '-1']) { await p.click(`[data-act=hpadj][data-n="${n}"]`); await p.waitForTimeout(250); }
    await p.getByRole('button', { name: /Aye/ }).first().click(); await p.waitForTimeout(800);
    console.log('HP before the take:', (await p.locator('.hptile').textContent()).trim());
    await p.click('#tabs [data-tab=spells]'); await p.evaluate(() => scrollTo(0, 0));
  }
  await p.waitForTimeout(1500);
  // the fingertip: glides to the button (.55 s), rests a beat, taps (a ripple), then lifts a little off it
  await p.evaluate(([w, h]) => { const f = document.createElement('div'); f.className = 'finger'; f.style.transform = `translate(${w * .78}px,${h * .9}px)`; document.body.appendChild(f); }, [L.W, L.H]);
  const finger = (x, y, o = 1) => p.evaluate(([x, y, o]) => { const f = document.querySelector('.finger'); f.style.transform = `translate(${x}px,${y}px)`; f.style.opacity = o; }, [x, y, o]);
  const tap = async loc => { const bx = await loc.boundingBox(), x = bx.x + bx.width / 2, y = bx.y + bx.height / 2;
    await finger(x, y); await p.waitForTimeout(650);
    await p.evaluate(([x, y]) => { const d = document.createElement('div'); d.className = 'tapdot'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 700); }, [x, y]);
    await p.waitForTimeout(90); await loc.click(); await p.waitForTimeout(160); await finger(x + 26, y + 34, .85); };
  // a fixed d20 for the next roll only (holding Math.random for the whole throw bent the die's spin and drew black
  // patches across its faces)
  // only the dice engine's die values (r(), src/engine/04-dice.js) get the fixed number, between pin and unpin;
  // every other random number (the throw's tumble) stays random
  const pin = v => p.evaluate(v => { window.__R = window.__R || Math.random; const R = window.__R; Math.random = () => (/\bat r \(/.test(new Error().stack) ? v : R()); }, v);
  const unpin = () => p.evaluate(() => { if (window.__R) Math.random = window.__R; });
  const wait = ms => p.waitForTimeout(ms);
  // the screencast
  const s = await c.newCDPSession(p), frames = []; let n = 0;
  s.on('Page.screencastFrame', async f => { const name = String(n++).padStart(5, '0') + '.jpg'; fs.writeFileSync(dir + name, Buffer.from(f.data, 'base64')); frames.push([name, f.metadata.timestamp]); try { await s.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (_) {} });
  await s.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1, maxWidth: Math.round(L.W * L.DSF), maxHeight: Math.round(L.H * L.DSF) });
  const marks = {}, mark = k => { marks[k] = Date.now() / 1000; };
  await wait(400); mark('start'); await wait(900);
  await finger(L.W * .7, L.H * .82, .85); await wait(250);
  if (clip === 'crit') {
    await pin(0.999);   // the d20 lands on 20
    await tap(p.getByRole('button', { name: /Attack/ }).first()); await wait(1500);   // the Shortbow
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(3900); await unpin();
    await tap(p.getByRole('button', { name: /Roll damage/ })); await wait(1300);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(4000);
    await tap(p.getByRole('button', { name: /Aye/ }).last()); await wait(900);
  } else {
    await tap(p.locator('.hptile')); await wait(900);
    await tap(p.locator('[data-act=hpadj][data-n="-5"]')); await wait(800);
    await tap(p.getByRole('button', { name: /Aye/ }).first()); await wait(1000);
    const eb = p.locator('.spbtn[data-spell="Eldritch Blast"]');   // a smooth scroll down to the cantrips, as a thumb would
    await finger(L.W * .55, L.H * .78, .85); await wait(300);
    await p.evaluate(y => scrollTo({ top: y, behavior: 'smooth' }), await eb.evaluate(e => e.getBoundingClientRect().top + scrollY - 330)); await wait(1400);
    await pin(0.8);   // the beam's d20: 17, a hit
    await tap(eb); await wait(1300);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(3400); await unpin();
    await tap(p.getByRole('button', { name: /Roll damage/ })); await wait(1200);
    await tap(p.getByRole('button', { name: 'Roll for me' })); await wait(3500);
    await tap(p.locator('.rollsheet button:visible, #dock button:visible').filter({ hasText: '×' }).first()); await wait(700);
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await wait(1300);   // back to the top, where the loop starts
  }
  await finger(L.W * .78, L.H * .9, 0); await wait(400);
  mark('end'); await wait(400);
  await s.send('Page.stopScreencast');
  fs.writeFileSync(dir + 'frames.json', JSON.stringify({ frames, marks }));
  console.log(clip, frames.length, 'frames', (marks.end - marks.start).toFixed(1), 's');
  await b.close();
})();
