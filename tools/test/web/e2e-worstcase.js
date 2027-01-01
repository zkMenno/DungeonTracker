// Worst-case data on the staff pages and the DM screen (UI craft rework, worst-case item): long names, long emails
// that never break, long feedback, 80-character roll labels and 3-digit totals, at 320 px (the narrowest phone).
// The enemy tracker (web/dm-foes.js; UI craft port, 11 Nov): 12 enemies with long and unbreakable names and 3-digit HP,
// an open row with a rolled attack and damage, the form, the monster book and a stat block, the turn order, and (phase 4)
// conditions on a row, a group save of every copy and the form's ability scores; then every
// control the Tab key reaches shows a focus ring, and the tracker's buttons answer a hover and a press.
// Every admin tab and the DM screen must not scroll sideways, and no element may run past the right edge of the
// screen. The admin Players list pages 25 at a time, so this tests the layout with long names, not 1,000+ rows.
// Run: node tools/test/web/e2e-worstcase.js [server URL], or as part of bash tools/test.sh web (needs the mail sink).
const { chromium } = require('playwright'), fs = require('fs'), { createHmac } = require('crypto'), watch = require('./watch'), dmTab = require('./dmtab'), { auditFocus } = require('../focus-rings');
const B = watch.B, MAIL = watch.MAIL;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const J = { 'content-type': 'application/json' }, t = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
  const api = async (path, opt = {}) => (await fetch(B+path, { ...opt, headers: { ...J, ...(opt.headers || {}) } })).json();
  const su = (await watch.su(B));
  const S = { Authorization: su };
  await fetch(B+'/api/settings', { method: 'PATCH', headers: { ...J, ...S }, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test', appURL: B }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  const mail = () => fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : '';
  const codeFor = async email => { for (let i = 0; i < 40; i++) { const p = mail().split('=== TO ').filter(x => x.startsWith(email) && /admin code/.test(x));
    const m = p.length && p[p.length-1].match(/admin code: (\d{6})/); if (m) return m[1]; await sleep(250); } return null; };
  const totp = key => { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
    for (const ch of key.replace(/\s/g, '')) bits += a.indexOf(ch).toString(2).padStart(5, '0');
    const k = Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2))), msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const h = createHmac('sha1', k).update(msg).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const page = async (w = 320) => { const ctx = await b.newContext({ viewport: { width: w, height: 700 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' }); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs); return p; };
  // sideways scroll, and the elements that run past the right edge (outside a scroller that is meant to scroll)
  const overflow = p => p.evaluate(() => {
    const W = document.documentElement.clientWidth, bad = [];
    const scrolls = el => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
    const wide = new Set();
    for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (!r.width || el.closest('[hidden]') || getComputedStyle(el).position === 'fixed') continue;
      if (r.right > W + 1 && !scrolls(el)) wide.add(el); }
    for (const el of wide) { if ([...el.children].some(c => wide.has(c))) continue; const r = el.getBoundingClientRect(); bad.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && el.className.baseVal === undefined ? '.' + String(el.className).split(' ')[0] : '')) + ' ' + Math.round(r.right) + (el.parentElement ? ' in ' + el.parentElement.tagName.toLowerCase() + '.' + String(el.parentElement.className).split(' ')[0] : '')); }
    const nm = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : ''));
    const inner = [...document.querySelectorAll('body *')].filter(el => !el.closest('[hidden]') && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== 'inline').slice(-6).map(el => nm(el) + ' sw' + el.scrollWidth + '/cw' + el.clientWidth);
    return { inner, wide: document.documentElement.scrollWidth > W + 1, W, sw: document.documentElement.scrollWidth, bad: bad.slice(0, 6) };
  });
  const EMAILPART = 'averyveryverylongemailaddresswithnobreaks'.repeat(3);

  // ── the staff pages ──
  for (let i = 0; i < 30; i++) await fetch(B+'/api/collections/users/records', { method: 'POST', headers: { ...J, ...S }, body: JSON.stringify({ email: EMAILPART.slice(0, 60) + i + t + '@example.test', username: 'w' + String(t).slice(-6) + 'x'.repeat(13), password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) }).catch(() => {});
  for (let i = 0; i < 4; i++) await fetch(B+'/api/collections/feedback/records', { method: 'POST', headers: { ...J, ...S }, body: JSON.stringify({ kind: 'idea', text: ('Supercalifragilistic' + 'x'.repeat(60) + ' ').repeat(8) + i, page: '/' + 'a'.repeat(90) }) });
  const boss = 'boss' + t + '@example.test';
  await fetch(B+'/api/collections/staff/records', { method: 'POST', headers: { ...J, ...S }, body: JSON.stringify({ email: boss, name: 'N'.repeat(40), role: 'admin', password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234' }) });
  const p = await page(320);
  await p.goto(B+'/admin.html'); await p.waitForSelector('#admlogin');
  await p.fill('#admlogin [name=email]', boss); await p.fill('#admlogin [name=pw]', 'Staff-Pass-1234'); await p.click('#admlogin button');
  await p.waitForSelector('#admsend'); await p.click('#admsend'); await p.waitForSelector('#admstep');
  await p.fill('#admstep [name=code]', await codeFor(boss)); await p.click('#admstep button');
  await p.waitForSelector('#admtotp'); const key = (await p.textContent('.admkey')).replace(/\s/g, '');
  { const o = await overflow(p); ok('admin: the app setup page fits 320 px', !o.wide && !o.bad.length, o); }
  await p.fill('#admtotp [name=code]', totp(key)); await p.click('#admtotp button'); await p.waitForSelector('.admcodes');
  { const o = await overflow(p); ok('admin: the recovery codes fit 320 px', !o.wide && !o.bad.length, o); }
  await p.click('#admsaved'); await p.waitForSelector('#admnums .admnum');
  const tabs = await p.$$eval('[data-admtab]', l => l.map(x => x.dataset.admtab));
  for (const tb of tabs) {
    await p.click('[data-admtab=' + tb + ']'); await p.waitForTimeout(500);
    if (tb === 'players') await p.waitForSelector('#admusers .admu').catch(() => {});
    if (tb === 'overview') await p.waitForSelector('#admcharts .admchart').catch(() => {});
    const o = await overflow(p); ok('admin ' + tb + ': fits 320 px with long names, emails and notes', !o.wide && !o.bad.length, o);
  }
  { await p.click('[data-admtab=players]'); await p.waitForSelector('#admusers .admu');
    const first = await p.$('#admusers .admu'); await first.click().catch(() => {}); await p.waitForTimeout(400);
    const o = await overflow(p); ok('admin players: an opened long-named player fits 320 px', !o.wide && !o.bad.length, o); }
  ok('admin: the role chip beside a 40-letter name stays on one line', await p.evaluate(() => { const c = document.querySelector('.admhead .chip'); return !!c && c.getBoundingClientRect().height < 40; }));
  // for the contact sheet: the Players tab with long names at 320 px, dark and light
  await p.click('[data-admtab=players]'); await p.waitForTimeout(300); await p.evaluate(() => window.scrollTo(0, 0));
  for (const scheme of ['dark', 'light']) { await p.emulateMedia({ colorScheme: scheme }); await p.evaluate(m => document.documentElement.setAttribute('data-theme', m), scheme); await p.waitForTimeout(250); await p.screenshot({ path: watch.shot('worstcase-admin-320-' + scheme + '.png') }); }
  ok('admin: no page errors', !p.errs.length, p.errs);
  await p.ctx.close();

  // ── the DM screen ──
  const signUp = async (email, w) => {
    const q = await page(w);
    await watch.signUp(q, B, email);
    return q;
  };
  const a = await signUp('wc1' + t + '@example.test', 390);
  await a.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await a.click('#add button'); await watch.onboard(a); await a.waitForURL(/\/[a-z0-9-]+\/\d+$/); await a.waitForSelector('#vitals');
  const cid = await a.evaluate(() => window.SHEET.character.id);
  await api('/api/collections/characters/records/' + cid, { method: 'PATCH', headers: S, body: JSON.stringify({ verified: true, name: 'Sir ' + 'Alexandrovich-Montgomery '.repeat(4) }) });
  const d = await signUp('wc2' + t + '@example.test', 320);
  await d.goto(B+'/dm.html'); await d.waitForSelector('#dmbecome');
  await d.fill('#dmlink', 'https://www.dndbeyond.com/campaigns/900200001'); await d.click('#dmcheck'); await d.waitForSelector('#dmcodev');
  const T = (await api('/api/collections/tables/records?filter=' + encodeURIComponent("campaign='900200001'"), { headers: S })).items[0];
  await api('/api/collections/tables/records/' + T.id, { method: 'PATCH', headers: S, body: JSON.stringify({ name: 'The Long Winter Campaign of the Hollow Crown and Many Names' }) });
  // the DM check reads two seats, the last used first. Another test on this server can leave seats without a saved D&D
  // Beyond answer, and unused seats come in any order: this test's own is the last used (#1298)
  const seat = (await api('/api/collections/memberships/records?filter=' + encodeURIComponent("table='" + T.id + "' && character='" + cid + "'"), { headers: S })).items[0];
  await api('/api/collections/memberships/records/' + seat.id, { method: 'PATCH', headers: S, body: JSON.stringify({ last: new Date().toISOString().replace('T', ' ') }) });
  const claim = (await api('/api/collections/dm_claims/records?sort=-created&filter=' + encodeURIComponent("table='" + T.id + "'"), { headers: S })).items[0];
  await api('/api/collections/dm_claims/records/' + claim.id, { method: 'PATCH', headers: S, body: JSON.stringify({ code: 'DM-FIXT01' }) });
  await d.click('#dmcheck'); const dm = await d.waitForSelector('#dmtray', { timeout: 15000, state: 'attached' }).then(() => true, () => false);
  if (!dm) { ok('(set-up) the DM check makes them the DM', false, await d.$$eval('.dmmsg', l => l.map(e => e.textContent))); return b.close(); }
  await d.waitForTimeout(800);
  { const o = await overflow(d); ok('DM screen: long table and character names fit 320 px (header and Overview)', !o.wide && !o.bad.length, o); }
  await dmTab(d, 'party');
  { const o = await overflow(d); ok('…and in the Party tab (#357)', !o.wide && !o.bad.length, o); }
  await dmTab(d, 'combat');
  await d.click('#dmfight').catch(() => {});
  await dmTab(d, 'rolls');
  for (let i = 0; i < 12; i++) {
    await d.click('#dmclear').catch(() => {}); await d.click('[data-die="100"]'); await d.click('[data-die="100"]'); await d.click('[data-die="100"]');
    for (let m = 0; m < 3; m++) await d.click('[data-mod="1"]');
    await d.fill('#dmlabel', ('Fireball at the goblin warren ' + i + ' ').padEnd(80, 'z').slice(0, 80));
    const on = await d.evaluate(() => document.querySelector('#dminit').getAttribute('aria-checked') === 'true'); if (!on) await d.click('#dminit');
    await d.click('#dmroll'); await d.waitForSelector('.dmres', { timeout: 15000 });
  }
  await d.waitForTimeout(500);
  { const o = await overflow(d); ok('DM screen: 12 long-labelled rolls with 3-digit totals fit 320 px', !o.wide && !o.bad.length, o); }
  await d.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await d.waitForTimeout(200);
  { const o = await overflow(d); ok('…and scrolled to the bottom (feed and turn order)', !o.wide && !o.bad.length, o); }

  // ── the enemy tracker at 320 px ──
  await dmTab(d, 'combat');
  const fits = async what => { const o = await overflow(d); ok('DM enemies: ' + what + ' fits 320 px', !o.wide && !o.bad.length, o); };
  const foeType = async (name, hp, atk) => {
    await d.click('#foenew'); await d.waitForSelector('#foename');
    await d.fill('#foename', name); await d.fill('#foeac', '19'); await d.fill('#foehp', String(hp)); await d.fill('#foeib', '3');
    await d.fill('#foean0', atk); await d.fill('#foeah0', '14'); await d.fill('#foead0', '4d10+9');
    await d.fill('#foenotes', ('Legendary Resistance (3/Day). Benachrichtigungseinstellungen ').repeat(6));
    await fits('the form, filled in with long names');
    await d.click('#foesave'); await d.waitForSelector('[data-foeadd]'); };
  await foeType('Ancient Shadow Dragon of the Hollow Crown and Many Names', 367, 'Shadow Breath of the Forgotten Winter King');
  await foeType('Benachrichtigungseinstellungendrachenkönigin', 999, 'Unbreakableattacknamewithnospaces');
  for (const i of [0, 1]) { for (let k = 0; k < 5; k++) await d.locator('[data-foeup]').nth(i).click(); await d.locator('[data-foeadd]').nth(i).click(); }
  const foes = await d.evaluate(() => [...document.querySelectorAll('.foerow')].map(r => r.querySelector('.foehp').textContent.replace(/\s+/g, '')));
  ok('DM enemies: 12 copies in the fight, with 3-digit HP', foes.length === 12 && foes.every(x => /^(367\/367|999\/999)$/.test(x)), foes);
  await fits('12 long-named enemies with 3-digit HP, and My enemies');
  // an open row: its HP box, attacks and a rolled attack and damage (the server's answers stubbed: this is about the layout,
  // and the 15-a-minute roll allowance is nearly spent by the 12 rolls above)
  await d.route('**/api/roll', r => { const body = JSON.parse(r.request().postData() || '{}'), atk = body.dice && body.dice[0] && body.dice[0].s === 20;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(atk ? { id: 'x', vals: [[17]], d20: null, total: 31, shared: false, to: 'dm' } : { id: 'y', vals: [[10, 10, 9, 10]], d20: null, total: 148, shared: false, to: 'dm' }) }); });
  await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[11].click());
  await d.click('.foerow.open [data-foeatk$=":0"]'); await d.waitForSelector('.foeres');
  await d.click('[data-foedmg]').catch(() => {}); await d.waitForSelector('.foedmg').catch(() => {});
  await d.unroute('**/api/roll');
  await fits('an open row with a rolled attack and 3-digit damage');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length >= 2, null, { timeout: 15000 }).catch(() => {});
  await fits('the turn order with both long-named enemy groups');
  await d.waitForSelector('[data-foebadd]');
  await fits('the monster book');
  await d.locator('[data-foebadd]').first().click(); await d.waitForTimeout(300);
  await d.evaluate(() => [...document.querySelectorAll('.foerow .foehead')].pop().click());
  await d.click('.foerow.open [data-foestat]'); await d.waitForSelector('.foestat');
  await fits('a monster\'s stat block');
  // phase 4 (11 Nov): the conditions on a long-named row, a group save of every copy (stubbed dice: many d20s), the
  // form with its ability scores and saves
  await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[0].click());
  await d.click('.foerow.open [data-foecond]'); for (const n of ['Poisoned', 'Restrained', 'Incapacitated', 'Unconscious']) await d.click('.foerow.open [data-foect][data-n="' + n + '"]');
  await fits('an open row with four conditions on');
  await d.route('**/api/roll', r => { const body = JSON.parse(r.request().postData() || '{}'), n = body.dice && body.dice[0] ? body.dice[0].n : 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'z', vals: [Array.from({ length: n }, (_, k) => 1 + (k * 7) % 20)], d20: null, total: 0, shared: false, to: 'dm' }) }); });
  await d.click('#foegs'); await d.fill('#foegsdc', '25'); await d.click('#foegsgo'); await d.waitForSelector('.foesvr').catch(() => {});
  await d.unroute('**/api/roll');
  await fits('a group save of every long-named copy, with results');
  await d.click('#foenew'); await d.click('#foeabopen'); await d.waitForSelector('#foeab5');
  await fits('the enemy form with ability scores and saves');
  await d.click('#foecancel');
  await d.click('#foeopts > summary');   // the four fight switches (#1077 D8): in the overflow, focus and hover checks below too
  await fits('Fight options open');
  await d.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await d.waitForTimeout(200);
  await fits('the whole page, scrolled to the bottom');
  // for the contact sheet: the enemy tracker (an open row with a rolled attack) at 320 px, dark and light
  await d.evaluate(() => { const r = document.querySelector('.foerow.open') || document.querySelector('#dmfoes'); r.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); });
  for (const scheme of ['dark', 'light']) { await d.emulateMedia({ colorScheme: scheme }); await d.evaluate(m => document.documentElement.setAttribute('data-theme', m), scheme); await d.waitForTimeout(250); await d.screenshot({ path: watch.shot('worstcase-dm-320-' + scheme + '.png') }); }
  await d.emulateMedia({ colorScheme: 'dark' }); await d.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // ── focus rings, hover and press on the DM screen with the enemy tracker open ──
  { const r = await auditFocus(d, 160); ok('DM screen with enemies: every control the Tab key reaches shows a focus ring (' + r.count + ' checked)', r.count > 30 && !r.bad.length, r.bad); }
  // each kind of control in the tracker, once: a hover changes how it looks (border, colour, background, underline, brightness or shadow) and a press scales it
  const kinds = await d.evaluate(() => { const seen = new Map();
    for (const el of document.querySelectorAll('#dmfoes button:not([disabled])')) { const k = el.className.trim().replace(/\s+/g, '.') || el.tagName; if (!seen.has(k) && el.offsetParent) { el.dataset.hp = k; seen.set(k, 1); } }
    return [...seen.keys()]; });
  const noHover = [], noPress = [];
  for (const k of kinds) {
    const loc = d.locator('[data-hp="' + k + '"]'); await loc.scrollIntoViewIfNeeded(); await d.mouse.move(0, 0); await d.waitForTimeout(150);
    const look = () => loc.evaluate(e => { const c = getComputedStyle(e); return [c.borderColor, c.color, c.backgroundColor, c.textDecorationLine, c.filter, c.boxShadow].join('|'); });
    const before = await look(); await loc.hover(); await d.waitForTimeout(200); if (await look() === before) noHover.push(k);
    const box = await loc.boundingBox(); await d.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await d.mouse.down();
    const tf = await loc.evaluate(e => getComputedStyle(e).transform); await d.mouse.move(0, 0); await d.mouse.up();
    if (!tf || tf === 'none') noPress.push(k);
  }
  ok('DM enemies: every kind of button answers a hover (' + kinds.join(', ') + ')', kinds.length >= 4 && !noHover.length, noHover);
  ok('DM enemies: …and a press', kinds.length >= 4 && !noPress.length, noPress);
  ok('DM screen: no page errors', !d.errs.length, d.errs);
  await b.close();
})();
