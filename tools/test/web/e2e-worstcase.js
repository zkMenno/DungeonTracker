// Worst-case data on the staff pages and the DM screen (UI craft rework, worst-case item): long names, long emails
// that never break, long feedback, 80-character roll labels and 3-digit totals, at 320 px (the narrowest phone).
// Every admin tab and the DM screen must not scroll sideways, and no element may run past the right edge of the
// screen. The admin Players list pages 25 at a time, so this tests the layout with long names, not 1,000+ rows.
// Run: node tools/test/web/e2e-worstcase.js [server URL], or as part of bash tools/test.sh web (needs the mail sink).
const { chromium } = require('playwright'), fs = require('fs'), { createHmac } = require('crypto'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', MAIL = watch.MAIL;
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const J = { 'content-type': 'application/json' }, t = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
  const api = async (path, opt = {}) => (await fetch(B+path, { ...opt, headers: { ...J, ...(opt.headers || {}) } })).json();
  const su = (await api('/api/collections/_superusers/auth-with-password', { method: 'POST', body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).token;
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
  for (let i = 0; i < 30; i++) await fetch(B+'/api/collections/users/records', { method: 'POST', headers: J, body: JSON.stringify({ email: EMAILPART.slice(0, 60) + i + t + '@example.test', username: 'w' + String(t).slice(-6) + 'x'.repeat(13), password: 'Passw0rd-x1', passwordConfirm: 'Passw0rd-x1' }) }).catch(() => {});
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
  ok('admin: no page errors', !p.errs.length, p.errs);
  await p.ctx.close();

  // ── the DM screen ──
  const signUp = async (email, w) => {
    const q = await page(w);
    await q.goto(B+'/#signin'); await q.fill('input[name=email]', email); await q.evaluate(() => { document.querySelector('.pwbox').open = true; }); await q.fill('input[name=password]', 'Passw0rd-x1');
    await q.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await q.click('#pwgo'); await q.waitForSelector('#add');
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
  const claim = (await api('/api/collections/dm_claims/records?sort=-created&filter=' + encodeURIComponent("table='" + T.id + "'"), { headers: S })).items[0];
  await api('/api/collections/dm_claims/records/' + claim.id, { method: 'PATCH', headers: S, body: JSON.stringify({ code: 'DM-FIXT01' }) });
  await d.click('#dmcheck'); await d.waitForSelector('#dmtray', { timeout: 15000 }); await d.waitForTimeout(800);
  { const o = await overflow(d); ok('DM screen: long table and character names fit 320 px', !o.wide && !o.bad.length, o); }
  await d.click('#dmfight').catch(() => {});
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
  ok('DM screen: no page errors', !d.errs.length, d.errs);
  await b.close();
})();
