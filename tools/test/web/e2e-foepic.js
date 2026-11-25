// The DM's own enemy token picture, end to end (#278 job 2; the enemy form in web/dm-foes-bestiary.js and
// dm-foes-taps.js, the upload server/foe_pics.go, the board's web/board.js paintToken and GET /api/board/foe).
// Why: the DM picks a picture on the laptop and it has to show on every player's phone board on the goblins standing
// there, see-through edges and all, with the copy badges (G1, G2) still telling them apart. And Menno's ask for the
// players' own tokens (19 Nov): the character's own picture, round, with a coloured ring and a small HP bar.
// The DM (laptop) makes a code table; Pip's player (a phone, 390 × 844) joins. The DM's account holds a Goblin and an
// Ogre; the fight has two goblins on the board, the Ogre is only prepared. On the enemy form the DM adds a picture to
// the Goblin (a red disc on a see-through background); a new enemy says to save it first. Pip's board then shows the
// picture on both goblins with their badges, and the Ogre's picture is nowhere on it.
// Screenshots: the enemy form (1280 × 800), Pip's board at 390 × 844 light and dark (foepic-*.png in $OUT).
// Run: node tools/test/web/e2e-foepic.js [server URL], or through bash tools/verify.sh e2e-foepic.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), zlib = require('zlib'), fs = require('fs');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
// an RGBA PNG made here: a red disc on a see-through background (a cut-out monster)
function png(w, h, px) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const rows = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(rows, y * (w * 4 + 1) + 1 + x * 4);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const disc = OUT + '/foepic-disc.png'; fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(disc, png(300, 300, (x, y) => (x - 150) ** 2 + (y - 150) ** 2 < 120 ** 2 ? [200, 30, 30, 255] : [0, 0, 0, 0]));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const make = async (email, view, touch) => {
    const ctx = await b.newContext({ viewport: view, colorScheme: 'light', reducedMotion: 'no-preference', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email); return p;
  };
  const a = await make('fpa' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player, phone
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a);
  await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  a.cid = await a.evaluate(() => window.SHEET.character.id);
  const d = await make('fpd' + t + '@example.test', { width: 1280, height: 800 });
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Picture night'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  await a.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await a.waitForSelector('#srcode'); await a.fill('#srcode', code); await a.press('#srcode', 'Enter');
  await a.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  await a.evaluate(() => goTab(TABS[0][0]));
  const tid = await a.evaluate(() => SR.table && SR.table.id);
  ok('Pip\'s player is at the DM\'s table', !!tid, tid);

  const call = async (p, path, body) => p.evaluate(async ([path, body]) => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', Authorization: tk }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; }, [path, body]);
  const ty = (id, name, kind) => ({ id, name, ac: 12, hp: 10, kind, atk: [], u: Date.now() });
  const gob = ty('gob1', 'Goblin', 'Small humanoid (goblinoid)'), ogre = ty('ogre1', 'Ogre', 'Large giant');
  ok('the DM\'s account holds a Goblin and an Ogre', (await call(d, '/api/foes/types', { put: [gob, ogre] })).s === 200);
  const cp = (id, name) => ({ id, t: 'gob1', name, max: 10, hp: 10, cond: [] });
  ok('the fight has two goblins (the Ogre stays prepared)', (await call(d, '/api/foes/fight', { table: tid, fight: { types: { gob1: gob }, copies: [cp('gobc1', 'Goblin 1'), cp('gobc2', 'Goblin 2')], num: { gob1: 2 } } })).s === 200);
  ok('the board opens', (await call(d, '/api/board/open', { table: tid })).s === 200);
  ok('the DM places Pip and the goblins', (await call(d, '/api/board/layout', { table: tid, place: [{ k: 'c', id: a.cid, x: 0, y: 0 },
    { k: 'f', id: 'gobc1', x: 2, y: 0, sz: 1 }, { k: 'f', id: 'gobc2', x: 4, y: 0, sz: 2 }] })).s === 200);

  // the enemy form: a new enemy can't have a picture yet; the saved Goblin can
  await d.goto(B + '/dm.html#combat'); await d.waitForSelector('#dmlib');
  await d.waitForFunction(() => [...document.querySelectorAll('.foetype b')].some(x => x.textContent === 'Goblin'), null, { timeout: 15000 });
  await d.click('#foenew'); await d.waitForSelector('.foepic');
  ok('a new enemy says to save it first (no upload button)', await d.evaluate(() => !document.querySelector('#foepicup') && /save/i.test(document.querySelector('.foepic').textContent)));
  await d.click('#foecancel');
  const gid = await d.evaluate(() => { const li = [...document.querySelectorAll('.foetype')].find(x => x.querySelector('b').textContent === 'Goblin'); return li.querySelector('[data-foeedit]').dataset.foeedit; });
  await d.click('[data-foeedit="' + gid + '"]'); await d.waitForSelector('#foepicup');
  ok('the saved Goblin offers "Add a picture"', /add/i.test(await d.$eval('#foepicup', el => el.textContent)));
  await d.setInputFiles('#foepicfile', disc);
  // since job 3 the Remove background dialog comes in between: this picture is see-through already, so "Use this"
  await d.waitForSelector('dialog.bgdlg[open]', { timeout: 15000 }).then(() => d.click('[data-bg=use]')).catch(() => {});
  await d.waitForSelector('.foepicprev', { timeout: 15000 }).catch(() => {});
  const prev = await d.evaluate(() => { const i = document.querySelector('.foepicprev'); return i ? new Promise(r => { const f = () => r({ w: i.naturalWidth, src: i.getAttribute('src') }); i.complete ? f() : (i.onload = f, i.onerror = f); }) : null; });
  ok('after the upload the form shows the picture', !!prev && prev.w > 0, prev);
  ok('…and offers Change and Remove', await d.evaluate(() => /change/i.test(document.querySelector('#foepicup').textContent) && !!document.querySelector('#foepicdel')));
  await d.locator('.foepic').scrollIntoViewIfNeeded(); await d.locator('.foeform').screenshot({ path: OUT + '/foepic-form-laptop.png' });

  // Pip's phone board
  await a.goto(B + '/board/' + tid); await a.waitForSelector('#bbar'); await a.waitForFunction(() => document.body.classList.contains('ready'));
  await a.evaluate(() => { const b = document.querySelector('[data-act="fit"],#bfit'); if (b) b.click(); });
  const loaded = () => a.evaluate(() => [...document.querySelectorAll('.btok.foe')].every(el => { const i = el.querySelector('img'); return i && !i.hidden && i.complete && i.naturalWidth > 0; }) && document.querySelectorAll('.btok.foe').length === 2);
  await a.waitForFunction(() => [...document.querySelectorAll('.btok.foe')].length === 2 && [...document.querySelectorAll('.btok.foe img')].every(i => !i.hidden && i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
  ok('both goblins show the DM\'s picture on Pip\'s phone', await loaded());
  const s = await a.evaluate(() => Object.fromEntries([...document.querySelectorAll('.btok.foe')].map(el => [el.dataset.id, {
    src: (el.querySelector('img').getAttribute('src') || '').replace(/token=[^&]+/, 'token=…'), badge: el.querySelector('.bbadge').hidden ? '' : el.querySelector('.bbadge').textContent,
    icon: !el.querySelector('.blook').hasAttribute('hidden') }])));
  ok('…through the board\'s route, not the stored file', Object.values(s).every(x => x.src.startsWith('/api/board/foe/')), s);
  ok('…with the copy badges G1 and G2, and no icon underneath', s.gobc1 && s.gobc1.badge === 'G1' && s.gobc2.badge === 'G2' && !s.gobc1.icon && !s.gobc2.icon, s);
  const corner = await a.evaluate(() => { const i = document.querySelector('.btok[data-id="gobc2"] img'); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [g.getImageData(1, 1, 1, 1).data[3], g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]]; });
  ok('…see-through corners kept (the token shows the board, not a white square)', corner[0] === 0 && corner[1] === 255, corner);
  const html = await a.content();
  ok('the Ogre\'s picture and the type\'s id appear nowhere on Pip\'s board', !html.includes('ogre1') && !html.includes('gob1'));
  // Pip's own token (Menno, 19 Nov): the character's picture or initial, round, its ring, an HP bar
  const me = await a.evaluate(id => { const el = document.querySelector('.btok[data-id="' + id + '"]'); if (!el) return null; const f = el.querySelector('.bface'), cs = getComputedStyle(f), bar = el.querySelector('.bhp');
    return { round: parseFloat(cs.borderTopLeftRadius) >= f.getBoundingClientRect().width / 2 - 1, ring: getComputedStyle(el).getPropertyValue('--ring').trim(), bar: !!bar && !bar.hidden && bar.getBoundingClientRect().height > 0,
      face: (() => { const i = el.querySelector('img'), src = i.getAttribute('src') || '';
        // the test machine can't reach D&D Beyond, so its portrait stays loading there: the address is what counts
        return !i.hidden && /^https:\/\/www\.dndbeyond\.com\/avatars\/|^\/api\/board\/pic\//.test(src) ? 'picture' : !i.hidden && i.complete && i.naturalWidth > 0 ? 'picture' : (el.querySelector('.bini').textContent || ''); })() }; }, a.cid);
  ok('Pip\'s own token is round, with a ring colour and an HP bar', !!me && me.round && /^#/.test(me.ring) && me.bar, me);
  ok('…and shows the character\'s own picture (here D&D Beyond\'s portrait), or the initial when there is none', !!me && (me.face === 'picture' || me.face === 'P'), me);
  await a.evaluate(() => { const e = document.querySelector('#bempty'); if (e) e.style.visibility = 'hidden'; });   // ("no map yet" sits over the tokens; screenshot only)
  await a.screenshot({ path: OUT + '/foepic-phone-light.png' });
  await a.emulateMedia({ colorScheme: 'dark' }); await a.waitForTimeout(150);
  await a.screenshot({ path: OUT + '/foepic-phone-dark.png' });

  // the DM removes it: the board goes back to the icon
  await d.click('#foepicdel'); await d.waitForFunction(() => !document.querySelector('.foepicprev'), null, { timeout: 10000 }).catch(() => {});
  await a.waitForFunction(() => [...document.querySelectorAll('.btok.foe')].every(el => el.querySelector('img').hidden && !el.querySelector('.blook').hasAttribute('hidden')), null, { timeout: 15000 }).catch(() => {});
  ok('the DM removes the picture and Pip\'s board shows the humanoid icon again, live', await a.evaluate(() => [...document.querySelectorAll('.btok.foe')].every(el => el.querySelector('img').hidden && !el.querySelector('.blook').hasAttribute('hidden'))));

  ok('no page errors', !a.errs.length && !d.errs.length, a.errs.concat(d.errs).slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
