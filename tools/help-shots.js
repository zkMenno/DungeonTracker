// Takes the screenshots for the Help page (/help) from a local server with the invented test characters, so no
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
  // the sample character sits unverified in a campaign, so its "Verify to join" card would cover every sheet picture
  await p.addStyleTag({ content: '#verifynudge,#privnudge{display:none!important}' }).catch(() => {});
  await p.screenshot(y == null ? { path: png, clip: { x: 0, y: 0, width: 390, height: 760 } } : { path: png, fullPage: true, clip: { x: 0, y, width: 390, height: 760 } });
  execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nw=600\nim=im.resize((w,round(im.height*w/im.width)),Image.LANCZOS)\nim.save(sys.argv[2],"WEBP",quality=72,method=6)',
    png, path.join(OUT, name + '.webp')]);
  console.log('saved ' + name + '.webp');
}
const settle = (p, ms) => p.waitForTimeout(ms || 600);
// the page position just above an element (for a picture that starts there rather than at the top of the screen)
const yOf = (p, sel, pad) => p.evaluate(([s, d]) => { const e = document.querySelector(s); return e ? Math.max(0, Math.round(e.getBoundingClientRect().top + scrollY - d)) : 0; }, [sel, pad == null ? 12 : pad]);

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
  await p.evaluate(watch.makeAccount);
  await p.click('#pwgo'); await p.waitForSelector('#add');
  for (const link of ['https://www.dndbeyond.com/characters/900000003/x', 'https://www.dndbeyond.com/characters/900000002/x']) {
    await p.goto(B + '/'); await p.waitForSelector('#add'); await p.fill('#add input[name=url]', link); await p.click('#add button');
    await watch.onboard(p); await p.waitForSelector('#vitals', { timeout: 30000 }); await settle(p, 1200);
  }
  const pipUrl = p.url();   // (Pip was added last; the Table picture opens its sheet again)
  // the sheet: Pip, at full health, with the automatic throw (the same picture as "Throw it yourself" after the throw)
  await p.evaluate(() => { FEATURES.throwDice = false; S.hp = D.hpMax; save(); render(); }); await settle(p, 2500);
  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => { FEATURES.throwDice = false; }); await settle(p, 1500);   // a fresh header: after a redraw it keeps an empty strip when the page scrolls (#1051)
  await shot(p, 'sheet');
  // tap a rule: the Armour Class bubble
  await p.click('[data-term="Armour Class"]'); await settle(p); await shot(p, 'rule'); await p.keyboard.press('Escape'); await settle(p, 300);
  // HP: the drawer with damage, heal and temp HP
  await p.click('.hptile'); await settle(p); await shot(p, 'hp'); await p.evaluate(() => closeDrawer()); await settle(p, 300);
  // an attack: hit first, then damage (the first weapon on the Combat tab)
  await p.evaluate(() => showTab('combat')); await settle(p);
  // the d20 shows 10, so the picture is a plain roll every time (only the engine's r() is held, as in sheet-clips/rec.js)
  await p.evaluate(() => { const R = window.__R = Math.random; Math.random = () => /\bat r \(/.test(new Error().stack) ? .47 : R(); });
  await p.click('[data-hit]'); await settle(p, 900); await p.evaluate(() => { Math.random = window.__R; });
  await shot(p, 'attack');
  await p.evaluate(() => { try { closeRoll(); } catch (_) {} }); await settle(p, 300);
  // Quick roll and Free roll
  await p.evaluate(() => openRollBox()); await settle(p); await shot(p, 'quickroll'); await p.click('#rollbox [data-act="rollboxclose"]'); await settle(p, 300);
  // conditions
  await p.click('#condbtn'); await settle(p); await shot(p, 'conditions'); await p.evaluate(() => closeDrawer()); await settle(p, 300);
  // rest
  await p.click('[data-act="rest"]'); await settle(p); await shot(p, 'rest'); await p.click('#restbox [data-act="restclose"]'); await settle(p, 300);
  // Customise: the ☰ menu with Theme open (the eight looks, then Auto / Light / Dark), scrolled to it
  await p.click('[data-act="menu"]'); await settle(p);
  await p.click('[data-act="menuview"][data-v="skin"]'); await settle(p);
  await p.evaluate(() => { const t = document.querySelector('[data-act="menuview"][data-v="skin"]'); if (t) t.scrollIntoView({ block: 'start' }); }); await settle(p, 400);
  await p.mouse.move(0, 0); await settle(p, 300);   // no theme lit up under the pointer
  await shot(p, 'theme'); await p.evaluate(() => toggleMenu()); await settle(p, 300);
  // Notes: after taking 7 damage and spending coins, the list of what changed
  await p.evaluate(() => { S.hp = D.hpMax - 7; save(); paintVitals(); showTab('notes'); }); await settle(p, 900);
  await shot(p, 'notes');
  // Sync (#854): ☰ → Sync with D&D Beyond while the HP differs, so the window lists a difference
  await p.evaluate(() => showTab('combat')); await settle(p, 300);
  await p.click('[data-act="menu"]'); await settle(p); await p.click('[data-act="syncwin"]'); await settle(p, 1500);
  await shot(p, 'sync'); await p.keyboard.press('Escape'); await settle(p, 300);
  await p.evaluate(() => { try { closeDrawer(); } catch (_) {} try { if (document.querySelector('#menubox:not([hidden])')) toggleMenu(); } catch (_) {} }); await settle(p, 300);
  await p.evaluate(() => { S.hp = D.hpMax; save(); paintVitals(); });
  // Gear (#854): the 🎒 tab with one item's Edit menu open (Key items, Pin, emoji, Drop); the floating ↕ Sections hidden
  await p.addStyleTag({ content: '#jumpbtn{display:none!important}' });
  await p.evaluate(() => { showTab('gear'); scrollTo(0, 0); }); await settle(p, 700);
  await p.evaluate(() => { const b = document.querySelector('.panel.on [data-act="gearmenu"]'); if (b) { b.scrollIntoView({ block: 'center' }); b.click(); } }); await settle(p);
  await shot(p, 'gear', await yOf(p, '.panel.on .gmenu:not([hidden])', 300));
  await p.keyboard.press('Escape'); await p.evaluate(() => { showTab('combat'); scrollTo(0, 0); }); await settle(p, 300);
  // Offline (#854): the sheet with the "wandered off the map" bar
  await p.mouse.move(0, 0);   // no tab lit up under the pointer
  await ctx.setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))); await settle(p, 900);
  await shot(p, 'offline');
  await ctx.setOffline(false); await p.evaluate(() => dispatchEvent(new Event('online'))); await settle(p, 900);
  await settle(p, 2500);   // (the save reaches the server before the page changes: the DM screen shows Pip's HP)

  // ── Home page: the characters list, the account tab ──
  await p.goto(B + '/'); await p.waitForSelector('#add'); await settle(p, 900);
  // the sheet links show this machine's address; on the site they say dungeontracker.com, so the pictures do too
  const site = () => p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n.nodeValue.includes(location.host)) n.nodeValue = n.nodeValue.split(location.host).join('dungeontracker.com'); });
  // the characters list: from "Add a character" down, so both rows (with who can see them) are in the picture
  await site();
  const y = await p.evaluate(() => { const c = document.querySelector('.mycard') || document.querySelector('#add'); return Math.max(0, Math.round(c.getBoundingClientRect().top + scrollY - 12)); });
  await shot(p, 'home', y);
  // Sharing (#854): the first character's "who can see" menu, open (Private, Hidden, Campaign only, Public)
  await p.evaluate(() => { const d = document.querySelector('.vismenu'); if (d) d.open = true; }); await settle(p);
  await shot(p, 'sharing', await yOf(p, '.vismenu', 160));
  await p.evaluate(() => { const d = document.querySelector('.vismenu'); if (d) d.open = false; }); await settle(p, 300);
  const tab = async name => { await p.evaluate(n => { const t = [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim().startsWith(n)); if (t) t.click(); }, name); await settle(p, 700); };
  await tab('Settings'); await site(); await p.evaluate(() => window.scrollTo(0, 0)); await settle(p, 300); await shot(p, 'account');


  // ── Map mode (#309; 2 Dec): a code table with Pip seated, a drawn dungeon map, three goblins; the phone's view ──
  const call = (path, body, form) => p.evaluate(async ([path, body, form]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    let opt = { method: body || form ? 'POST' : 'GET', headers: { Authorization: tk } };
    if (form) { const fd = new FormData(); fd.append('file', new Blob([Uint8Array.from(atob(form), c => c.charCodeAt(0))], { type: 'image/png' }), 'map.png'); opt.body = fd; }
    else if (body) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(path, opt); let j = null; try { j = await r.json(); } catch (_) {} return j; }, [path, body || null, form || null]);
  const t = await call('/api/tables', { name: 'Saltreach Crossing', dm: true }), T = t.table.id;
  const pip = ((await call('/api/collections/characters/records?perPage=5&filter=' + encodeURIComponent('ddb_id=900000002'))).items || [])[0];
  await call('/api/tables/join', { code: t.code, character: pip.id });
  // shared with the table, so the DM screen's party card has Pip's numbers (an "Only me" sheet shows none there)
  await p.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'public' }) }); }, pip.id);
  // Table (#854): Pip's 📜 Notes → 🎲 Rolls, down to 🍻 Tables with the code table it sits at
  await p.goto(pipUrl); await p.waitForSelector('#vitals', { timeout: 30000 }).catch(() => {}); await settle(p, 1200);
  await p.evaluate(() => showTab('notes')); await settle(p);
  await p.click('[data-act="notescope"][data-k="rolls"]').catch(() => {}); await settle(p, 1200);
  // (the floating ↕ Sections button would sit on the table's Manage button here)
  await p.addStyleTag({ content: '#jumpbtn{display:none!important}' });
  await shot(p, 'table', await p.evaluate(() => Math.max(0, document.documentElement.scrollHeight - 760)));   // (the card ends the page: the picture ends there too)
  const gob = { id: 'hsgob', name: 'Goblin', ac: 15, hp: 7, ib: 2, atk: [{ n: 'Scimitar', hit: 4, dmg: '1d6+2' }] };
  await call('/api/foes/fight', { table: T, fight: { types: { hsgob: gob }, num: { hsgob: 3 }, init: {}, copies: [1, 2, 3].map(i => ({ id: 'hsg' + i + 'aa', t: 'hsgob', name: 'Goblin ' + i, max: 7, hp: i === 1 ? 3 : 7, cond: [], sp: [] })) } });
  await call('/api/board/open', { table: T });
  const png = path.join(TMP, 'map.png');
  execFileSync('python3', [path.join(__dirname, 'help-map.py'), png]);
  await call('/api/board/map/' + T, null, fs.readFileSync(png).toString('base64'));
  await call('/api/board/layout', { table: T, grid: { sq: 100, ox: 0, oy: 0 }, place: [{ k: 'c', id: pip.id, x: 2, y: 6, sz: 1 },
    { k: 'f', id: 'hsg1aa', x: 2, y: 2, sz: 1 }, { k: 'f', id: 'hsg2aa', x: 4, y: 1, sz: 1 }, { k: 'f', id: 'hsg3aa', x: 3, y: 3, sz: 1 }] });
  await p.goto(B + '/board/' + T); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 20000 });
  await settle(p, 2000); await shot(p, 'map');
  // ── The DM screen, running that table: its tabs, the dice tray and the feed ──
  await p.goto(B + '/dm?table=' + T); await settle(p, 2000); await shot(p, 'dm');
  await b.close();
  fs.rmSync(TMP, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
