// The sheet header and controls on phones (UX review of 8 Nov 2026), on try-out sheets in the web app (dist/web served
// here, no PocketBase), in three looks (pirate, Dragon Keep's wide Cinzel title, the spaced-out Space one), light and dark:
//   - the character's name is never cut: at 320, 390 and 768 px it shows whole (one or two lines; "Torg" before), with
//     a long name too (Seraphina Thistlewood-Vane), and the name row stays compact
//   - tile values always fit their tile: Speed 13.5 m ("13 ." at 390 px before), HP 111/111, 100/145 and 154/154 with
//     temp HP, at 320 / 390 / 768 px
//   - 44 px tap areas (a real tap at 21 px from the centre lands on the control) for the tabs, the header buttons, the
//     tab arrows, save and skill roll pills, use and hit-die pips, rule chips (on spells, action tags, Getting advantage) and the
//     ‹ › pager, while those keep their small look; and (sheet polish report, 8 Nov) Short / Long rest, the coins (amount,
//     ± steppers, amount box, Spend, Gain), Add item, the Notes tab's session − +, note type, Add note, filter chips,
//     ✓ box, Edit and Delete, the coin ± and session buttons keeping their small look
//   - the HP drawer: Enter in the amount box applies Damage; Enter in an empty box changes nothing; the last 3 amounts
//     used show as 44 px buttons under the box (newest first, this character on this device) and a tap only fills the
//     box; a tap outside the open drawer (HP, Armour, Conditions) closes it, a tap on the tiles still switches or
//     closes it, and a drag outside leaves it open (8 Nov)
//   - render() measures the page once, a frame after it (§4 batchLayout), with the same result as before
//   - the roll animations stand out (Menno, 8 Nov: a pale gold owl on cream): in every look's light mode, a check burst
//     paused at its peak shows its drawing fully opaque, at 4.5:1 or more against the bright disc behind it, and no
//     dark dim; in dark mode the dim and the lantern gold stay
//   - the lines on a roll card that say where the roll went (shared with the table, DM only, just you, own dice, not
//     shared) and the Bardic Inspiration die chips: 4.5:1 against the card in every look, light and dark (8 Nov)
// Screenshots (phone-fit-*): the header per look, mode and width with the long name.
// Run: node tools/test/phone-fit.js (after node tools/build.js), or via bash tools/test.sh sheets.
const http = require('http'), fs = require('fs'), path = require('path');
const { check, withBrowser, OUT } = require('./lib');
const WEB = path.join(__dirname, '..', '..', 'dist', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// A static server for dist/web on a free port (as tools/test/menu-scroll.js does). Resolves { server, base }.
function serve(){
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(WEB, u === '/' ? 'index.html' : u);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port })));
}
// A try-out sheet (c = brute: Torgan, Speed 13.5 m, HP 111; mage: Vexa) at width × 760 on a touch phone, in look / mode;
// name: another name for the character.
async function sheet(browser, base, c, width, look, mode, name){
  const ctx = await browser.newContext({ viewport: { width, height: 760 }, hasTouch: true, isMobile: width < 700, colorScheme: mode, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('dt-tips', '1'); } catch (_) {} });
  await ctx.route(/^https:\/\/stats\.dungeontracker\.com\//, r => r.abort());
  if (name) await ctx.route(/\/trial\/trial-[a-z]+\.json/, async r => { const res = await r.fetch(), d = await res.json(); d.name = name;
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  const ready = () => p.waitForFunction(() => !!window.Skin && !!document.querySelector('#menubtn') && typeof ui !== 'undefined', null, { timeout: 15000 });
  await p.goto(base + '/try.html?c=' + c); await ready();
  await p.evaluate(([k, m]) => { window.Skin.set(k, m); ui.dicePrompted = true; saveUi(); }, [look, mode]);
  await p.reload(); await ready(); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  p.close2 = () => ctx.close();
  return p;
}
// the name and the tiles as drawn: is the name whole, how tall is the name row, which tile values don't fit
const measure = p => p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
  const nm = document.querySelector('.namebtn .nm'), row = document.querySelector('.idrow');
  // cut: the two-line limit hides some of it (its full height, unclamped, is more than it shows), or a word runs past
  const shown = nm.clientHeight; nm.style.webkitLineClamp = 'unset'; nm.style.display = 'block'; const full = nm.scrollHeight; nm.style.webkitLineClamp = ''; nm.style.display = '';
  const cut = full > shown + 4 || nm.scrollWidth > nm.clientWidth + 2 || nm.getBoundingClientRect().right > innerWidth;
  const lh = parseFloat(getComputedStyle(nm).lineHeight) || parseFloat(getComputedStyle(nm).fontSize) * 1.05;
  const clipped = [...document.querySelectorAll('#vitals .vt .v')].filter(v => v.scrollWidth > v.clientWidth + 1).map(v => v.textContent.trim());
  const small = [...document.querySelectorAll('#vitals .vt .v')].map(v => parseFloat(getComputedStyle(v).fontSize)).filter(f => f < 10);
  done({ cut, lines: Math.round(nm.clientHeight / lh), row: Math.round(row.getBoundingClientRect().height), clipped, small, wide: document.documentElement.scrollWidth > innerWidth + 1 });
}))));
// true when a tap 21 px above, below, left and right of the control's centre lands on it (its tap area is 44 × 44 px)
const tap44 = (p, sel) => p.evaluate(sel => {
  const out = { n: 0, bad: [] };
  for (const e of document.querySelectorAll(sel)) {
    if (!e.offsetParent || e.closest('[hidden]')) continue;
    if (e.closest('#tabs')) { const r = e.getBoundingClientRect(); if (r.left < 36 || r.right > innerWidth - 36) continue; }   // tabs scrolled out of sight or under a ‹ › arrow
    if (!e.closest('header')) e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; out.n++;
    const miss = [[0, -21], [0, 21], [-21, 0], [21, 0]].filter(([dx, dy]) => { const h = document.elementFromPoint(cx + dx, cy + dy); return !(h && (h === e || e.contains(h))); });
    if (miss.length) out.bad.push((e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
  }
  return out;
}, sel);

withBrowser(async browser => {
  const { server, base } = await serve();
  try {
    // ── the name and the tiles, in three looks, light and dark ──
    for (const look of ['pirate', 'fantasy', 'space']) for (const mode of ['light', 'dark']) for (const w of [320, 390, 768]) {
      for (const [name, hp] of [[null, null], ['Seraphina Thistlewood-Vane', [100, 145, 0]], ['Bo', [154, 154, 12]]]) {
        const p = await sheet(browser, base, 'brute', w, look, mode, name);
        if (hp) await p.evaluate(([h, m, t]) => { D.hpMax = m; S.hp = h; S.temp = t; paintVitals(); }, hp);
        const m = await measure(p), who = (name || 'Torgan Ironvow') + (hp ? ', HP ' + hp[0] + '/' + hp[1] + (hp[2] ? ' +' + hp[2] : '') : ', Speed 13.5 m, HP 111/111');
        check(look + ' ' + mode + ' ' + w + ' px, ' + who + ': the name shows whole (' + m.lines + ' line' + (m.lines > 1 ? 's' : '') + '), the name row stays compact', !m.cut && m.lines <= 2 && m.row <= (w < 600 ? 120 : 100), m);
        check(look + ' ' + mode + ' ' + w + ' px, ' + who + ': every tile value fits its tile (no smaller than 10 px), no sideways scroll', !m.clipped.length && !m.small.length && !m.wide && !p.errs.length, { m, errs: p.errs });
        if (name === 'Seraphina Thistlewood-Vane' && w < 700) await p.screenshot({ path: path.join(OUT, 'phone-fit-' + look + '-' + mode + '-' + w + '.png'), clip: { x: 0, y: 0, width: w, height: 300 } });
        await p.close2();
      }
    }

    // ── 44 px tap areas at 390 px ──
    { const p = await sheet(browser, base, 'mage', 390, 'pirate', 'dark');
      const groups = [['combat', 'the tabs', '#tabs .tab'], ['combat', 'the header buttons (⚠, Rest, ☰)', '.hbtns .btn'], ['combat', 'the › tab arrow', '.tabarrow.r'],
        ['combat', 'use and hit-die pips', '.res .pip, .hdgrp .pip'], ['spells', 'rule chips on spells (concentration, ritual…)', '[data-panel="spells"] .chip.term'], ['combat', 'the "Getting advantage" rule link', '.term.modeinfo'], ['combat', 'action tags (Action, Bonus action…)', '.tag.term'],
        ['combat', 'the ‹ › pager buttons', '.pager .btn'], ['stats', 'save and skill roll pills', '[data-panel="stats"] .rollpill'],
        // the last small ones (sheet polish report, 8 Nov): 39, 43 × 34 and 32 px before
        ['combat', 'Short rest and Long rest in the resources card', '.rest .btn'],
        ['gear', 'the coins: their amounts (pick), the ± steppers, the amount box, Spend and Gain', '.coin .cpick, .cstep .iconbtn, .amtrow input, .amtrow .btn'],
        ['gear', 'Add item', '[data-act="additem"]'],
        ['notes', 'the session − +, the note type (Story / To do) and Add note', '.sess .iconbtn, #notekinds button, [data-act="addnote"]'],
        ['notes', 'with notes: the filter chips, a to-do\'s ✓ box, Edit and Delete', '#notefilters .chip, .nt .check, .nact .linkbtn', true]];
      for (const [tab, what, sel, notes] of groups) {
        await p.evaluate(t => { showTab(t); scrollTo(0, 0); }, tab); await p.waitForTimeout(250);
        if (notes) for (const [k, x] of [['story', 'We met a talking crab'], ['todo', 'Buy rope']]) {   // one note of each kind
          await p.click('[data-act="notekind"][data-k="' + k + '"]'); await p.fill('#note-text', x); await p.click('[data-act="addnote"]'); await p.waitForTimeout(250); }
        const r = await tap44(p, sel);
        check('44 px tap areas at 390 px: ' + what + ' (' + r.n + ')', r.n > 0 && !r.bad.length, r);
      }
      // the pills and pips keep their small look (the tap area is invisible)
      const look = await p.evaluate(() => { showTab('stats'); const pill = document.querySelector('[data-panel="stats"] .rollpill').getBoundingClientRect();
        showTab('combat'); const pip = document.querySelector('.res .pip').getBoundingClientRect(); return { pill: Math.round(pill.height), pip: Math.round(pip.height) }; });
      check('…while the roll pills and pips keep their size (under 36 px drawn)', look.pill < 36 && look.pip < 36, look);
      const look2 = await p.evaluate(() => { showTab('gear'); const st = document.querySelector('.cstep .iconbtn').getBoundingClientRect();
        showTab('notes'); const ss = document.querySelector('.sess .iconbtn').getBoundingClientRect(); return { coinStep: Math.round(st.height), session: Math.round(ss.height) }; });
      check('…and the coin ± and session − + buttons too (34 and 32 px drawn)', look2.coinStep < 36 && look2.session < 36, look2);
      await p.screenshot({ path: path.join(OUT, 'phone-fit-notes-390.png') });
      await p.close2(); }

    // ── HP drawer: Enter in the amount box applies Damage ──
    { const p = await sheet(browser, base, 'brute', 390, 'pirate', 'dark');
      await p.click('#vitals .hptile'); await p.waitForSelector('#hpamt');
      const before = await p.evaluate(() => S.hp);
      await p.fill('#hpamt', '7'); await p.press('#hpamt', 'Enter'); await p.waitForTimeout(300);
      const after = await p.evaluate(() => ({ hp: S.hp, box: document.querySelector('#hpamt') ? document.querySelector('#hpamt').value : null }));
      check('HP drawer: Enter in the amount box applies Damage (7 off HP, the box empties)', after.hp === before - 7 && after.box === '', { before, after });
      // the confirmation (Menno, 8 Nov): icons on the three buttons; Heal 3 makes "+3" float up and the HP number flash green
      const fx = await p.evaluate(() => { const icons = [...document.querySelectorAll('#hpedit .hpbtn')].filter(x => x.querySelector('svg, .ico, img') || /\p{Extended_Pictographic}/u.test(x.textContent)).length;
        document.querySelector('#hpamt').value = '3'; document.querySelector('#hpedit [data-act="heal"]').click();
        return { icons, float: [...document.querySelectorAll('.hpfloat.fx-heal')].map(f => f.textContent), flash: !!document.querySelector('#hpval.hpflash.fx-heal') }; });
      check('HP drawer: Damage, Heal and Temp HP have their icons; Heal 3 floats "+3" up and flashes the HP number', fx.icons === 3 && fx.float.includes('+3') && fx.flash, fx);
      await p.waitForTimeout(1100); check('…and the floating number is gone afterwards', await p.evaluate(() => !document.querySelector('.hpfloat')));
      // the restyle (Menno, 8 Nov): a health bar with the number under it and a divider; the quick buttons confirm too
      const q = await p.evaluate(() => { S.hp = Math.round(D.hpMax / 2); save(); paintVitals();
        const w0 = document.querySelector('#hpedit .hpfill').style.width; document.querySelector('#hpedit [data-act="hpadj"][data-n="5"]').click();
        const r = { w0, w1: document.querySelector('#hpedit .hpfill').style.width, div: !!document.querySelector('#hpedit .hpbarw + hr.ddiv'),
          num: document.querySelector('#hpedit .hpbarw #hpval').textContent, float: [...document.querySelectorAll('.hpfloat.fx-heal')].map(f => f.textContent),
          pop: document.querySelector('#hpedit [data-n="5"]').classList.contains('hpdone') };
        document.querySelector('#hpedit [data-act="hpadj"][data-n="-1"]').click(); r.dmg = [...document.querySelectorAll('.hpfloat.fx-dmg')].map(f => f.textContent); return r; });
      check('HP drawer: health bar with the number under it and a divider; +5 grows the bar, pops the button and floats "+5"; −1 floats "−1"',
        q.div && /\d+\/\d+/.test(q.num) && parseFloat(q.w1) > parseFloat(q.w0) && q.float.includes('+5') && q.pop && q.dmg.includes('−1'), q);
      await p.waitForTimeout(1100);
      await p.evaluate(h => { S.hp = h; save(); paintVitals(); }, after.hp + 3);   // back to where the next check expects it
      await p.evaluate(() => { S.hp -= 3; save(); paintVitals(); });
      await p.focus('#hpamt'); await p.press('#hpamt', 'Enter'); await p.waitForTimeout(300);
      const again = await p.evaluate(() => S.hp);
      check('HP drawer: Enter in an empty amount box changes nothing', again === after.hp, { again, was: after.hp });
      // the last amounts used (Damage 7, then Heal 3): newest first, 44 px, a tap fills the box and applies nothing
      const rc = () => p.evaluate(() => [...document.querySelectorAll('#hprecent [data-act="hpfill"]')].map(b => +b.textContent));
      const r1 = await rc(), rh = await p.evaluate(() => Math.min(...[...document.querySelectorAll('#hprecent .btn')].map(b => b.getBoundingClientRect().height)));
      check('HP drawer: the last amounts used show under the box, newest first, 44 px tall', JSON.stringify(r1) === '[3,7]' && rh >= 44, { r1, rh });
      const hp0 = await p.evaluate(() => S.hp);
      await p.tap('#hprecent [data-n="7"]').catch(() => p.click('#hprecent [data-n="7"]')); await p.waitForTimeout(150);
      check('HP drawer: tapping 7 fills the Amount box and changes no HP', await p.evaluate(h => document.querySelector('#hpamt').value === '7' && S.hp === h && !document.querySelector('#hpedit').hidden, hp0));
      await p.click('#hpedit [data-act="dmg"]'); await p.waitForTimeout(200);
      check('…then Damage applies it (7 off), and 7 moves to the front', await p.evaluate(h => S.hp === h - 7, hp0) && JSON.stringify(await rc()) === '[7,3]', await rc());
      for (const n of ['2', '9']) { await p.fill('#hpamt', n); await p.click('#hpedit [data-act="temp"]'); await p.waitForTimeout(150); }
      check('…only the last 3 are kept (9, 2, 7), saved for this character on this device', JSON.stringify(await rc()) === '[9,2,7]'
        && await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem(UI_KEY)).hpRecent[DATA.id]) === '[9,2,7]'), await rc());
      await p.screenshot({ path: path.join(OUT, 'phone-fit-hp-recent-390.png') });
      // a tap outside the drawer closes it (the tap lands on the tab's content); the tiles still switch and toggle it
      const outside = async () => { const r = await p.evaluate(() => { const b = document.querySelector('#hpedit').getBoundingClientRect(); return { x: 195, y: Math.min(innerHeight - 30, b.bottom + 60) }; }); await p.mouse.click(r.x, r.y); await p.waitForTimeout(400); };
      const open = () => p.evaluate(() => !document.querySelector('#hpedit').hidden && drawerKind);
      await outside();
      check('a tap outside the open HP drawer closes it', !(await open()), await open());
      await p.click('#vitals .hptile'); await p.waitForTimeout(350);
      check('…and the box remembers the amounts when it opens again', JSON.stringify(await rc()) === '[9,2,7]');
      await p.click('#vitals [data-term="Armour Class"]'); await p.waitForTimeout(350);
      check('a tap on another tile switches the drawer (Armour), it stays open', (await open()) === 'term:Armour Class', await open());
      // a drag outside (pointer moved 40 px) is a scroll, not a tap: the drawer stays
      await p.evaluate(() => window.scrollTo(0, 0));
      const dr = await p.evaluate(() => { const b = document.querySelector('#hpedit').getBoundingClientRect(); return { x: 195, y: Math.min(innerHeight - 80, b.bottom + 60) }; });
      await p.mouse.move(dr.x, dr.y); await p.mouse.down(); await p.mouse.move(dr.x, dr.y + 40, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(350);
      check('a drag outside leaves the drawer open', (await open()) === 'term:Armour Class', await open());
      await p.click('#vitals [data-term="Armour Class"]'); await p.waitForTimeout(350);
      check('a tap on its own tile still closes it', !(await open()));
      // (the Conditions drawer is taller than a 760 px screen: a taller one leaves room to tap under it)
      await p.setViewportSize({ width: 390, height: 1200 }); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('[data-act="condmenu"]').click()); await p.waitForTimeout(350);
      const wasCond = await open(); await outside();
      check('the Conditions drawer closes on a tap outside too', wasCond === 'cond' && !(await open()), wasCond);
      check('HP drawer: no page errors', !p.errs.length, p.errs);
      await p.close2(); }
    {
      // render() measures the fresh page once, in the next frame (8 Nov, the boot render's speed: §4 batchLayout): a
      // frame after it the tiles' fit, the tab strip's arrows and scroll, the header's bottom and ↕ Sections are as before
      const p = await sheet(browser, base, 'brute', 320, 'pirate', 'dark');
      const rb = await p.evaluate(async () => {
        const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));
        const look = () => { const w = document.querySelector('#tabwrap'), v = document.querySelector('#vitals');
          return { jump: !document.querySelector('#jumpbtn').hidden, l: w.classList.contains('can-l'), r: w.classList.contains('can-r'), scroll: document.querySelector('#tabs').scrollLeft,
            hdr: document.documentElement.style.getPropertyValue('--hdrB'), tight: v.classList.contains('tight'), fs: [...v.querySelectorAll('.vt .v')].map(x => x.style.fontSize).join() }; };
        showTab('gear'); await frame(); const before = look();
        render(); const now = look(); await frame(); return { before, now, after: look() }; });
      check('render(): straight after it nothing is measured yet (one frame later, together)', !rb.now.jump && !rb.now.r && !rb.now.tight, rb.now);
      check('render(): a frame later the ↕ Sections button, the tab arrows and scroll, the header\'s bottom and the tiles\' fit are as before', JSON.stringify(rb.after) === JSON.stringify(rb.before) && rb.after.jump && rb.after.r, rb);
      check('render(): no page errors', !p.errs.length, p.errs);
      await p.close2();
    }
    {
      // the roll animations (§05, --fx-* tokens in src/theme.css): a check burst paused at its peak (260 ms of 750); the
      // drawing's colour is the icon's (web/icons.js swaps the emoji for an <svg> in the web app)
      const peak = p => p.evaluate(() => new Promise(done => {
        // a computed colour (rgb(), rgba() or color(srgb …), which color-mix() gives) as [r, g, b] in 0–1
        const rgb = c => { const n = (c.match(/[\d.]+/g) || []).map(Number); return /^color\(/.test(c) ? n.slice(0, 3) : n.slice(0, 3).map(v => v / 255); };
        const lum = c => { const [r, g, b] = rgb(c).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
        showTab('gear'); chkEmoji = '🦉'; fxBusy = false; fx('chk');
        requestAnimationFrame(() => {
          const f = document.querySelector('.fx'); f.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = 260; });
          const e = f.querySelector('.e'), probe = document.createElement('i'); probe.style.color = 'var(--raised)'; f.appendChild(probe);
          const ink = getComputedStyle(e.querySelector('svg') || e).color, disc = getComputedStyle(probe).color, bg = getComputedStyle(f).backgroundImage;
          let op = 1; for (let x = e; x; x = x.parentElement) op *= parseFloat(getComputedStyle(x).opacity);
          f.getAnimations({ subtree: true }).forEach(a => a.finish()); fxBusy = false;
          done({ ink, disc, contrast: +ratio(ink, disc).toFixed(2), opacity: +op.toFixed(2), dim: /rgba\(8, 12, 18/.test(bg) });
        });
      }));
      for (const look of ['pirate', 'fantasy', 'space', 'woodland', 'gothic', 'underdark', 'icewind', 'avernus']) {
        const p = await sheet(browser, base, 'brute', 1280, look, 'light'), m = await peak(p);
        check('roll animation, ' + look + ' light: at its peak the drawing is opaque and 4.5:1 against the bright disc, no dark dim', m.opacity >= .95 && m.contrast >= 4.5 && !m.dim && !p.errs.length, { m, errs: p.errs });
        await p.close2();
      }
      const p = await sheet(browser, base, 'brute', 1280, 'pirate', 'dark'), m = await peak(p);
      check('roll animation, pirate dark: the dim behind it and an opaque lantern-gold drawing stay', m.dim && m.opacity >= .95 && m.contrast >= 4.5, m);
      await p.close2();
    }
    {
      // the "where the roll went" lines on a roll card (§23 srMark; Menno, 8 Nov: "🎲 Shared with The Bluff" was pale grey
      // on the cream card, 1.35:1): every kind, on a check's card, in every look, light and dark, is 4.5:1 or more
      // against the card (whose colours are the page's turned round), and the Bardic Inspiration die chips too
      const lines = p => p.evaluate(() => new Promise(done => {
        const rgb = c => { const n = (c.match(/[\d.]+/g) || []).map(Number); return /^color\(/.test(c) ? n.slice(0, 3) : n.slice(0, 3).map(v => v / 255); };
        const lum = c => { const [r, g, b] = rgb(c).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
        rollCheck('Wisdom check', 2);
        setTimeout(() => {
          const card = document.querySelector('#dock .roll'), bg = getComputedStyle(card).backgroundColor;
          card.insertAdjacentHTML('beforeend', '<div class="bd" id="pf-sr">' + [{ shared: true, table: 'The Bluff' }, { to: 'dm', shared: true }, { to: 'self' },
            { own: true, table: 'The Bluff' }, { local: true }, { many: true }, {}].map(srMark).join('')
            + '<div class="bardseg"><button data-act="x" aria-pressed="false">d6</button></div></div>');
          const out = [...card.querySelectorAll('#pf-sr .srmark, #pf-sr .bardseg button')].map(e => ({ t: e.textContent.trim().slice(0, 26), r: +ratio(getComputedStyle(e).color, bg).toFixed(2) }));
          done({ bg, out, worst: Math.min(...out.map(x => x.r)) });
        }, 400);
      }));
      for (const look of ['pirate', 'fantasy', 'space', 'woodland', 'gothic', 'underdark', 'icewind', 'avernus']) for (const mode of ['light', 'dark']) {
        const p = await sheet(browser, base, 'brute', 390, look, mode), m = await lines(p);
        check('roll card, ' + look + ' ' + mode + ': the shared / DM only / just you / own dice / not shared lines and the die chips are 4.5:1 or more (worst ' + m.worst + ')', m.out.length === 8 && m.worst >= 4.5 && !p.errs.length, { m, errs: p.errs });
        if (look === 'pirate') await p.screenshot({ path: path.join(OUT, 'phone-fit-shared-lines-' + mode + '.png') });
        await p.close2();
      }
    }
  } finally { server.close(); }
});
