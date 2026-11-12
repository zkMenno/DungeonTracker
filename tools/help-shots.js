// Takes the screenshots for the Help page (/help.html) from a local server with the invented test characters, so no
// real player's data is ever in them. Each picture is a phone screen (390 px wide, dark, the default pirate look),
// saved as web/media/help/<name>.webp (600 px wide: sharp at the page's 300 px on a phone's double-density screen).
// Run (after the build, on a fresh local server with the saved D&D Beyond answers, never the real site):
//   bash tools/devserver.sh reset fixtures
//   node tools/help-shots.js http://127.0.0.1:8090
// Then look at every picture before committing: the page explains what they show, so a changed screen means a
// changed picture (and maybe changed words). Needs playwright + Chromium, and python3 with Pillow (WebP).
// Characters (tools/test/fixtures/ddb, all made up): Pip Mossbottom (900000002, in the campaign Saltreach Crossing)
// and Kestra Galeborn (900000003, Sorcerer / Warlock / Bard). The account helpshots@example.test is made here.
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const watch = require('./test/web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(B)) { console.error('help-shots: only against a local server (it makes an account)'); process.exit(1); }
const OUT = path.join(__dirname, '..', 'web', 'media', 'help'), TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'helpshots-'));
fs.mkdirSync(OUT, { recursive: true });

// Saves 760 px of the page as <name>.webp, from the top of the screen or from page position `y` (then the page may
// be longer than the screen): a PNG first, then Pillow makes the WebP.
async function shot(p, name, y) {
  const png = path.join(TMP, name + '.png');
  await p.screenshot(y == null ? { path: png, clip: { x: 0, y: 0, width: 390, height: 760 } } : { path: png, fullPage: true, clip: { x: 0, y, width: 390, height: 760 } });
  execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nw=600\nim=im.resize((w,round(im.height*w/im.width)),Image.LANCZOS)\nim.save(sys.argv[2],"WEBP",quality=72,method=6)',
    png, path.join(OUT, name + '.webp')]);
  console.log('saved ' + name + '.webp');
}
const settle = (p, ms) => p.waitForTimeout(ms || 600);

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  // reduced motion: rolls land at once as cards (no 3D throw to wait for), so every picture is the finished state
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' });
  // portraits don't load here (no network), so the crest shows the initials, as for any character without one
  await ctx.route('https://www.dndbeyond.com/**', r => r.abort());
  await ctx.route('https://stats.dungeontracker.com/**', r => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '123'); } catch (_) {} });   // no first-time tips in the pictures
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);

  // ── An account with two characters ──
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', 'helpshots@example.test');
  await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-helpshots');
  await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; });
  await p.click('#pwgo'); await p.waitForSelector('#add');
  for (const link of ['https://www.dndbeyond.com/characters/900000003/x', 'https://www.dndbeyond.com/characters/900000002/x']) {
    await p.goto(B + '/'); await p.waitForSelector('#add'); await p.fill('#add input[name=url]', link); await p.click('#add button');
    await watch.onboard(p); await p.waitForSelector('#vitals', { timeout: 30000 }); await settle(p, 1200);
  }
  // the sheet: Pip, at full health, rolling the automatic way (the same picture as "Throw it yourself" after the throw)
  await p.evaluate(() => { ui.rolling = 'auto'; saveUi(); S.hp = D.hpMax; save(); render(); }); await settle(p, 900);
  await shot(p, 'sheet');
  // tap a rule: the Armour Class bubble
  await p.click('[data-term="Armour Class"]'); await settle(p); await shot(p, 'rule'); await p.keyboard.press('Escape'); await settle(p, 300);
  // HP: the drawer with damage, heal and temp HP
  await p.click('.hptile'); await settle(p); await shot(p, 'hp'); await p.evaluate(() => closeDrawer()); await settle(p, 300);
  // an attack: hit first, then damage (the first weapon on the Combat tab)
  await p.evaluate(() => showTab('combat')); await settle(p);
  await p.click('[data-hit]'); await settle(p, 900);
  await shot(p, 'attack');
  await p.evaluate(() => { try { closeRoll(); } catch (_) {} }); await settle(p, 300);
  // Quick roll and Free roll
  await p.evaluate(() => openRollBox()); await settle(p); await shot(p, 'quickroll'); await p.click('#rollbox [data-act="rollboxclose"]'); await settle(p, 300);
  // conditions
  await p.click('#condbtn'); await settle(p); await shot(p, 'conditions'); await p.evaluate(() => closeDrawer()); await settle(p, 300);
  // rest
  await p.click('[data-act="rest"]'); await settle(p); await shot(p, 'rest'); await p.click('#restbox [data-act="restclose"]'); await settle(p, 300);
  // the ☰ menu
  await p.click('[data-act="menu"]'); await settle(p); await shot(p, 'menu'); await p.evaluate(() => toggleMenu()); await settle(p, 300);
  // Notes: after taking 7 damage and spending coins, the list of what changed
  await p.evaluate(() => { S.hp = D.hpMax - 7; save(); paintVitals(); showTab('notes'); }); await settle(p, 900);
  await shot(p, 'notes');
  await p.evaluate(() => { S.hp = D.hpMax; save(); paintVitals(); });

  // ── Home page: the characters list, the account tab ──
  await p.goto(B + '/'); await p.waitForSelector('#add'); await settle(p, 900);
  // the sheet links show this machine's address; on the site they say dungeontracker.com, so the pictures do too
  const site = () => p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n.nodeValue.includes(location.host)) n.nodeValue = n.nodeValue.split(location.host).join('dungeontracker.com'); });
  // the characters list: from "Add a character" down, so both rows (with who can see them) are in the picture
  await site();
  const y = await p.evaluate(() => { const c = document.querySelector('#add').closest('section, .card') || document.querySelector('#add'); return Math.max(0, Math.round(c.getBoundingClientRect().top + scrollY - 12)); });
  await shot(p, 'home', y);
  const tab = async name => { await p.evaluate(n => { const t = [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim().startsWith(n)); if (t) t.click(); }, name); await settle(p, 700); };
  await tab('Account'); await site(); await p.evaluate(() => window.scrollTo(0, 0)); await settle(p, 300); await shot(p, 'account');

  // ── The DM screen: a code table ──
  await p.goto(B + '/dm.html'); await settle(p, 1500); await shot(p, 'dm');
  await b.close();
  fs.rmSync(TMP, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
