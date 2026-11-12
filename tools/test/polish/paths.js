// #119 task 1: the core paths of the sheet done only by taps and clicks, the way a player does them, so the same
// test can run in Chromium, Firefox and WebKit (tools/test/polish/browsers.sh runs it through engine.js). The older
// e2e tests reach into the page's own functions (S.hp -= 7; save()); this one checks that the buttons themselves
// work in each engine: sign up, add a character, HP, a roll, a short and a long rest, the Sync window, every tab,
// and signing in again on a second device that sees the same HP.
// Run: node tools/test/polish/paths.js [server URL]   (default http://127.0.0.1:8090, tools/devserver.sh fixtures).
// Prints PASS/FAIL per check; exits 1 on a failure. Phone size with touch (hasTouch; isMobile where the engine has it).
const { chromium } = require('playwright'), watch = require('../web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const ok = (n, c, info) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || info === undefined ? '' : ' ' + JSON.stringify(info))); };
// tap where touch works, click where it doesn't: the check is that the button answers, not how the event came
const press = async (p, sel) => { const el = p.locator(sel).locator('visible=true').first(); await el.scrollIntoViewIfNeeded(); await el.tap().catch(() => el.click()); };
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const ctx = await b.newContext(phone), p = await ctx.newPage(), errs = []; watch(p, errs); p.setDefaultTimeout(20000);
  const email = 'paths' + Date.now() + '@example.test';
  await watch.signUp(p, B, email); ok('sign up with a password lands on the home page', true);
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/NuPqJA'); await press(p, '#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1500);
  ok('adding by link opens the sheet', /Pip Mossbottom/.test(await p.title()));

  // HP by the HP box: −5, then "Aye ✓"
  const hp0 = await p.evaluate(() => S.hp);
  await press(p, '[data-act=hpmenu]'); await p.waitForSelector('.hpm [data-act=hpadj]');
  await press(p, '.hpm [data-act=hpadj]'); /* the first: −5 */ await press(p, '[data-act=hpclose]'); await p.waitForTimeout(500);
  const hp1 = await p.evaluate(() => S.hp);
  ok('HP box: −5 then Aye takes 5 off', hp1 === hp0 - 5, { hp0, hp1 });
  ok('the HP button says the new number', new RegExp('Hit points ' + hp1 + ' of').test(await p.getAttribute('[data-act=hpmenu]', 'aria-label')));

  // a roll from Quick roll: the first skill; with "throw it yourself" the dice wait for "Roll for me"
  await press(p, '#rollbtn'); await p.waitForSelector('#rollbox [data-act=qroll]'); await press(p, '#rollbox [data-act=qroll]');
  await p.waitForTimeout(800);
  if (await p.locator('text=Roll for me').count()) await p.locator('text=Roll for me').first().click();
  const landed = await watch.until(p, () => !!document.querySelector('.landed'), null, 15000);
  ok('Quick roll: a skill roll lands and shows a total', landed && /\d/.test(await p.evaluate(() => (document.querySelector('#dock') || document.body).textContent)));
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  if (await p.locator('#dock [data-act=close]').count()) await press(p, '#dock [data-act=close]').catch(() => {});
  await p.waitForTimeout(400);

  // short rest: Rest → Short rest → Short rest done
  await press(p, '#restbtn'); await p.waitForSelector('[data-act=restmode][data-rest=short]');
  await press(p, '[data-act=restmode][data-rest=short]'); await p.waitForSelector('[data-act=finishshort]');
  await press(p, '[data-act=finishshort]'); await p.waitForTimeout(1200);
  ok('short rest: the rest window closes on "Short rest done"', !(await p.locator('[data-act=finishshort]:visible').count()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);

  // long rest: Rest → Long rest → its finish button; HP comes back to full
  await press(p, '#restbtn'); await p.waitForSelector('[data-act=restmode][data-rest=long]');
  await press(p, '[data-act=restmode][data-rest=long]'); await p.waitForTimeout(600);
  const fin = p.locator('#restbox [data-act^=finish]:visible'); await fin.first().waitFor();
  await press(p, '#restbox [data-act^=finish]:visible'); await p.waitForTimeout(1200);
  const full = await p.evaluate(() => ({ hp: S.hp, max: typeof maxHP === 'function' ? maxHP() : null, label: document.querySelector('[data-act=hpmenu]').getAttribute('aria-label') }));
  const m = /Hit points (\d+) of (\d+)/.exec(full.label) || [];
  ok('long rest: HP back to full', m[1] && m[1] === m[2] && Number(m[1]) > hp1, full);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);

  // every tab opens its panel
  const tabs = await p.$$eval('[role=tab]', ts => ts.map(t => t.textContent.trim()));
  let tabFails = [];
  for (const t of tabs) {
    // the strip glides to keep the open tab in view: wait for it to stand still before the next tap
    await p.waitForFunction(() => new Promise(r => { const s = document.querySelector('[role=tab]').parentElement, a = s.scrollLeft; setTimeout(() => r(s.scrollLeft === a), 150); }), null, { timeout: 5000 }).catch(() => {});
    await press(p, `[role=tab]:text-is("${t}")`); await p.waitForTimeout(350);
    const sel = await p.evaluate(n => { const x = [...document.querySelectorAll('[role=tab]')].find(e => e.textContent.trim() === n); return x && x.getAttribute('aria-selected'); }, t);
    if (sel !== 'true') tabFails.push(t);
  }
  ok(`every tab opens (${tabs.length})`, tabs.length >= 6 && !tabFails.length, tabFails);

  // the Sync window from ☰
  await press(p, '#menubtn'); await p.waitForSelector('[data-act=syncwin]'); await press(p, '[data-act=syncwin]'); await p.waitForTimeout(1200);
  const win = await watch.until(p, () => { const w = document.querySelector('.syncwin'); return !!w && !!w.offsetParent && !!w.querySelector('.synclast'); }, null, 15000);
  ok('☰ → Sync with D&D Beyond opens the Sync window (last synced, both parts)', win && (await p.locator('.syncwin .syncpart').count()) === 2);
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  if (await p.locator('.syncwin:visible').count()) await p.locator('.mbtns button').first().click().catch(() => {});
  await p.waitForTimeout(400); if (await p.locator('#menubox:visible').count()) await press(p, '#menubox [data-act=menu]').catch(() => {});

  // stored on the server: a second device signs in with the password and sees the same HP
  const hpNow = await p.evaluate(() => S.hp); const stored = await watch.saved(p).then(() => true, () => false);
  ok('the changes reach the server', stored);
  const c2 = await b.newContext(phone), q = await c2.newPage(), errs2 = []; watch(q, errs2); q.setDefaultTimeout(20000);
  await q.goto(B + '/#signin'); await q.fill('input[name=email]', email); await q.evaluate(() => { document.querySelector('.pwbox').open = true; });
  await q.fill('input[name=password]', watch.PW); await press(q, 'button[value=in]');
  await q.waitForSelector('#mine .ch'); ok('sign in with the password on a second device lists the character', /Pip/.test(await q.textContent('#mine')));
  await press(q, '#mine .ch a'); await q.waitForSelector('#vitals'); await q.waitForTimeout(2000);
  ok('the second device shows the same HP', await q.evaluate(h => S.hp === h, hpNow));
  await p.screenshot({ path: watch.shot('paths-' + (process.env.ENGINE || 'chromium') + '.png') });
  const bad = errs.concat(errs2); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad).slice(0, 400) : ''), !bad.length);
  await b.close();
})().catch(e => { console.log('FAIL stopped: ' + e.message.split('\n')[0]); process.exit(1); });
