// The painted art on the account pages, DM Tools and the 404 page (#1215; web/home.css .artban, .artspot). Why: it is
// decoration, so it must never cost anything: no jump, no picture fetched for a tab nobody opened, none over a fight or
// a filled list, and every place really has its file (a CSS address with a typo shows nothing and says nothing).
// A new DM (no characters, a code table), and a player with a character in a D&D Beyond campaign.
// Screens (artplaces-*.png in $OUT) at 390 and 1280, light and dark. SHOTS=0 skips them.
// Run: bash tools/verify.sh e2e-artplaces (a fresh local server with the saved D&D Beyond answers).
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, SHOTS = process.env.SHOTS !== '0';
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' }, su = await watch.su(B);
  const api = async (p, body, tok) => (await fetch(B + p, { method: 'POST', headers: Object.assign({}, watch.OWN, J, tok ? { Authorization: tok } : {}), body: JSON.stringify(body) })).json();
  const account = async (n, ddbs) => { const email = 'ap' + n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW }), chars = [];
    for (const d of ddbs) chars.push(await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: { id: d }, visibility: 'private' }, a.token));
    return { tok: a.token, rec: a.record, chars }; };
  // a page signed in as acc; p.art: the paintings it fetched, p.bad: the ones that failed, p.cls: its layout shift so far
  const page = async (acc, vp, scheme) => { const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', locale: 'en-GB' });
    await ctx.addInitScript(([tok, rec]) => { try { if (tok) localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })); } catch (_) {}
      window.__cls = 0; new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true }); }, acc ? [acc.tok, acc.rec] : []);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs); p.art = new Set(); p.bad = [];
    p.on('response', r => { const m = /\/media\/places\/([\w-]+)\.webp/.exec(r.url()); if (m) { p.art.add(m[1]); if (r.status() !== 200) p.bad.push(m[1]); } });
    return p; };
  // every painting on show has arrived (a state: its address is in the page's list of loaded files)
  const arrived = p => p.waitForFunction(() => { const got = performance.getEntriesByType('resource').filter(e => e.responseEnd).map(e => e.name);
    return [...document.querySelectorAll('.artban,.artspot,.lostart,.artcard')].filter(n => n.offsetParent).every(n => { const c = getComputedStyle(n, n.matches('.lostart,.artcard') ? null : '::before').backgroundImage, u = /url\("?([^")]+)/.exec(c);
      return !u || got.some(x => x === u[1]); }); }, null, { timeout: 10000 }).catch(() => {});
  const shot = async (p, n) => { if (SHOTS) { await watch.still(p); await arrived(p); await p.screenshot({ path: watch.shot('artplaces-' + n + '.png'), fullPage: true }); } };
  const seen = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].some(n => n.offsetParent && n.getBoundingClientRect().height > 60), sel);
  const dm = await account('dm', []), pl = await account('pl', [900000001]), fresh = await account('new', []), arch = await account('ar', [900000002]);
  // a player whose only character is archived and in no campaign: both lists are empty
  await fetch(B + '/api/collections/characters/records/' + arch.chars[0].id, { method: 'PATCH', headers: Object.assign({ Authorization: su }, J), body: JSON.stringify({ archived: true, campaign: '' }) });
  const tid = (await api('/api/tables', { name: 'New Year one-shot', dm: true }, dm.tok)).table.id;
  // the player's character is verified, as after the code on D&D Beyond (the seat follows from the save)
  await fetch(B + '/api/collections/characters/records/' + pl.chars[0].id, { method: 'PATCH', headers: Object.assign({ Authorization: su }, J), body: JSON.stringify({ verified: true }) });
  const sizes = SHOTS ? [[390, 844, 'dark'], [390, 844, 'light'], [1280, 900, 'dark'], [1280, 900, 'light'], [820, 1180, 'dark'], [820, 1180, 'light'], [320, 700, 'dark'], [320, 700, 'light']] : [[390, 844, 'dark'], [1280, 900, 'light']];
  for (const [w, h, sch] of sizes) {
    const at = w + '-' + sch, wide = w >= 1100;
    let p = await page(dm, { width: w, height: h }, sch);
    await p.goto(B + '/dm'); await p.waitForSelector('.dmcban.ab-oneshot'); await arrived(p);
    ok(at + ' the campaign list: a card without a picture has its painting', await p.evaluate(() => { const n = document.querySelector('.dmcban.artcard'); return /banner-oneshot/.test(getComputedStyle(n).backgroundImage) && n.getBoundingClientRect().height > 60; }));
    await shot(p, 'dm-list-' + at);
    await p.goto(B + '/dm?table=' + tid); await p.waitForSelector('#dmhead');
    await p.evaluate(() => { window.__cls = 0; });   // (the first draw itself moves the footer, with or without paintings: 0.4 to 0.9 before #1215)
    await p.waitForSelector('#dmoparty .artspot'); await arrived(p);
    ok(at + ' DM Tools: only the open tab\'s pictures load', !['empty-npcs', 'empty-items'].some(x => p.art.has(x)) && p.art.has('empty-party') === w > 358 && ['empty-combat', 'empty-rolls'].every(x => p.art.has(x) === w >= 600), [...p.art]);
    if (w < 600) ok(at + ' Overview on a phone: at most one picture, a strip of 80 px at most', await p.evaluate(() => { const on = [...document.querySelectorAll('#dmp-overview .artspot')].map(n => getComputedStyle(n, '::before')).filter(b => b.display !== 'none'); return on.length <= 1 && on.every(b => parseFloat(b.height) <= 80); }));
    ok(at + ' DM Tools: a one-shot has its banner' + (w < 600 ? ', not on a phone' : ''), await seen(p, '.dmban.ab-oneshot') === (w >= 600));
    if (w >= 600) ok(at + ' Overview: each picture runs to its card\'s bottom edge', await p.evaluate(() => ['#dmoparty', '#dmoturns'].every(id => { const n = document.querySelector(id + ' .artspot:last-child'); if (!n) return true; const c = n.closest('.card'), b = getComputedStyle(n, '::before');
      const bottom = n.getBoundingClientRect().top + parseFloat(b.marginTop) + parseFloat(b.height), cb = c.getBoundingClientRect().bottom - parseFloat(getComputedStyle(c).borderBottomWidth); return Math.abs(bottom - cb) <= 1; })));
    const cls = await p.evaluate(() => window.__cls); ok(at + ' DM Tools: the pictures move nothing (CLS under 0.1)', cls < .1, cls);
    await shot(p, 'dm-overview-' + at);
    for (const k of ['party', 'combat', 'npcs', 'items', 'rolls']) { await dmTab(p, k); await p.waitForSelector('#dmp-' + k + ' .artspot');
      if (w >= 600) ok(at + ' ' + k + ': the picture is no taller than the text beside it (or 96 px)', await p.evaluate(k => { const n = document.querySelector('#dmp-' + k + ' .artspot'), t = n.firstElementChild, cp = parseFloat(getComputedStyle(n.closest('.card')).paddingBottom) || 16;
        return n.getBoundingClientRect().height <= Math.max(t.getBoundingClientRect().height, 96) + (n.matches(':last-child') ? cp : 0) + 1; }, k)); ok(at + ' ' + k + ': an empty place has its picture' + (w > 358 ? '' : ', not on a small phone'), await p.evaluate(k => getComputedStyle(document.querySelector('#dmp-' + k + ' .artspot'), '::before').display !== 'none', k) === w > 358);
      if (w <= 358) ok(at + ' the way back to the list keeps to one line, clear of the name', await p.evaluate(() => { const a = document.querySelector('#dmallh .muted') || document.querySelector('#dmallh'), n = document.querySelector('.dmname'); const r = document.createRange(); r.selectNodeContents(a); return r.getBoundingClientRect().bottom <= n.getBoundingClientRect().top + 1; })); 
      if (k === 'combat') ok(at + ' Combat: no banner beside the side menu', !wide || !await seen(p, '.dmban')); await shot(p, 'dm-' + k + '-' + at); }
    ok(at + ' DM Tools: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    ok(at + ' DM Tools: no errors, every picture there', !p.errs.length && !p.bad.length, [p.errs, p.bad]); await p.context().close();
    p = await page(pl, { width: w, height: h }, sch); await p.goto(B + '/'); await p.waitForSelector('[data-hometab=party]');
    for (const k of ['chars', 'party', 'account', 'data']) { await p.click('[data-hometab=' + k + ']'); await arrived(p);
      if (k === 'chars') ok(at + ' My characters with a character: no painting', !p.art.size, [...p.art]);
      if (k === 'party') ok(at + ' a campaign without a picture has a painting', await seen(p, '.campcard .artban[class*="ab-"]'));
      if (k === 'data') ok(at + ' data has its painting', await seen(p, '.htab:not([hidden]) .artspot'));
      if (k === 'account') ok(at + ' account: the Settings painting ' + (w >= 820 ? 'beside the fields' : 'stays off, the form comes first'), await p.evaluate(() => getComputedStyle(document.querySelector('.as-settings'), '::before').display !== 'none') === (w >= 820) && (w >= 820 || !p.art.has('account-settings')), [...p.art]);
      await shot(p, 'home-' + k + '-' + at); }
    ok(at + ' account: no sideways scroll, no errors', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !p.errs.length && !p.bad.length, [p.errs, p.bad]); await p.context().close();
    p = await page(arch, { width: w, height: h }, sch); await p.goto(B + '/');
    for (const k of ['chars', 'party']) { await p.waitForSelector('[data-hometab=' + k + ']'); await p.click('[data-hometab=' + k + ']'); await p.waitForSelector('.htab[data-tab=' + k + '] .artspot'); await arrived(p);
      ok(at + ' ' + k + ': the picture stays inside its card', await p.evaluate(k => { const n = document.querySelector('.htab[data-tab=' + k + '] .artspot'), c = n.closest('.card'); if (getComputedStyle(c).overflowY === 'clip' || /^inset\(0px? /.test(getComputedStyle(c).clipPath)) return true;
        const m = parseFloat(getComputedStyle(n, '::before').marginTop); return n.getBoundingClientRect().top + m >= c.getBoundingClientRect().top - .5; }, k));
      ok(at + ' an empty ' + k + ' list has its picture', await seen(p, '.htab[data-tab=' + k + '] .artspot'));
      if (w >= 600) ok(at + ' ' + k + ': the picture reaches its card\'s bottom edge', await p.evaluate(k => { const n = document.querySelector('.htab[data-tab=' + k + '] .artspot:last-child'); if (!n) return true; const c = n.closest('.card'), b = getComputedStyle(n, '::before');
        return Math.abs(n.getBoundingClientRect().top + parseFloat(b.marginTop) + parseFloat(b.height) - c.getBoundingClientRect().bottom + parseFloat(getComputedStyle(c).borderBottomWidth)) <= 1; }, k)); await shot(p, 'empty-' + k + '-' + at); }
    ok(at + ' empty lists: no errors, every picture there', !p.errs.length && !p.bad.length, [p.errs, p.bad]); await p.context().close();
    p = await page(fresh, { width: w, height: h }, sch); await p.goto(B + '/'); await p.waitForSelector('#add'); await shot(p, 'new-' + at); await p.context().close();
    p = await page(null, { width: w, height: h }, sch); await p.goto(B + '/no-such-page'); await p.waitForSelector('.lostart'); await arrived(p);
    ok(at + ' 404: the painting is there', [...p.art].some(x => /^lost/.test(x)) && !p.bad.length, [...p.art]); await shot(p, '404-' + at); await p.context().close();
  }
  // the tables can't be read (offline): the campaign cards stand without a banner, never with an empty strip
  { const p = await page(pl, { width: 390, height: 844 }, 'dark'); await p.route('**/api/tables', r => r.abort()); await p.goto(B + '/'); await p.waitForSelector('[data-hometab=party]'); await p.click('[data-hometab=party]');
    await p.waitForSelector('#shared[data-ready]'); ok('no answer about the tables: the campaign card has no empty strip', !!(await p.$('.campcard')) && !(await p.$('.campcard .campban')));
    await p.unroute('**/api/tables'); await p.context().close(); }
  // another campaign's painting never shows first over a DM's own picture: the strip waits for this campaign's answer
  { const p = await page(dm, { width: 1280, height: 900 }, 'dark'), two = (await api('/api/tables', { name: 'Second', dm: true }, dm.tok)).table.id; await p.goto(B + '/dm?table=' + tid); await p.waitForSelector('.dmban[class*="ab-"]');
    await p.click('#dmallm'); await p.waitForSelector('#dmgo-' + two); let go; const held = new Promise(r => { go = r; });
    await p.route('**/table_pics/records**', async r => { await held; await r.continue(); }); await p.click('#dmgo-' + two); await p.waitForSelector('.dmban');
    ok('opening another campaign: no painting before its own answer', !(await p.$('.dmban[class*="ab-"]'))); go(); ok('...then its painting', !!(await p.waitForSelector('.dmban.ab-oneshot'))); await p.context().close(); }
  // a fight on: the enemy list has no painting; the same campaign gets the same banner on both pages
  { const p = await page(dm, { width: 1280, height: 900 }, 'dark'); await p.goto(B + '/dm?table=' + tid); await p.waitForSelector('#dmoparty'); await dmTab(p, 'combat'); await p.waitForSelector('#dmfight'); await p.click('#dmfight'); await p.waitForSelector('#dmend');
    ok('a running fight has no painting on Combat', !await seen(p, '#dmp-combat .artspot'));
    ok('a campaign keeps one banner, whichever page asks', await p.evaluate(() => artBanner({ kind: 'campaign', campaign: '900200001', id: 'x' }) === artBanner({ campaign: '900200001' }))); await p.context().close(); }
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
