// A Private sheet at a table (#369, Menno 26 Nov; web/sheet-boot.js privateSeatNudge). Why: the map board now shows
// the others only a Private character's name (server/pb_hooks/board_hooks.js seatOf), so its owner is told once, on
// the sheet, with the two ways to share it. Checks:
//   1. your own Private sheet that sits at no table: no card
//   2. seated at a table: the card says the others see only its name, with "Later", "Anyone" (signed in) and
//      "Party and DM" (primary, on the right)
//   3. "Party and DM" shares it (stored on the server) and the card says so; after a reload no card
//   4. "Later" hides the card for that sheet, also after a reload
// Accounts made by the superuser (REVIEW.md R11); the saved D&D Beyond answers. Run: bash tools/verify.sh e2e-privseat.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), t = Date.now(), J = { 'content-type': 'application/json' };
  const su = await watch.su(B);
  const api = async (p, body, tok, method) => { const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign(tok ? { Authorization: tok } : {}, J), body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) }; };
  const account = async (n, ddbs) => {
    const email = n + t + '@example.test';
    await api('/api/collections/users/records', { email, password: watch.PW, passwordConfirm: watch.PW }, su);
    const a = (await api('/api/collections/users/auth-with-password', { identity: email, password: watch.PW })).j;
    const chars = [];
    for (const d of ddbs) chars.push((await api('/api/collections/characters/records', { ddb_id: d, owner: a.record.id, pack: 'bare', data: {}, visibility: 'private' }, a.token)).j);
    return { email, tok: a.token, id: a.record.id, chars };
  };
  const rec = async c => (await api('/api/collections/characters/records/' + c.id, null, su)).j;
  const signedIn = async email => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'en-GB' });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/#signin'); await p.waitForSelector('#login'); await p.fill('input[name=email]', email);
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', watch.PW); await p.click('#pwgo'); await p.waitForSelector('#add'); return p; };
  const open = async (p, c) => { const r = await rec(c); await p.goto(B + '/' + r.handle + '/' + r.ddb_id); await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved); };
  const card = async p => { try { await p.waitForSelector('#privnudge', { timeout: 4000 }); return true; } catch (_) { return false; } };
  try {
    const pl = await account('pseat', [900000003, 900000040]), dm = await account('pseatdm', []);
    const p = await signedIn(pl.email);
    await open(p, pl.chars[0]);
    ok('1. a Private sheet at no table: no card', !(await card(p)));
    const tb = (await api('/api/tables', { name: 'Seat test ' + t, dm: true }, dm.tok)).j;
    for (const c of pl.chars) await api('/api/tables/join', { code: tb.code, character: c.id }, pl.tok);
    await open(p, pl.chars[0]);
    const has = await card(p), txt = has ? await p.textContent('#privnudge') : '';
    ok('2. seated at a table: the card says the others see only its name', has && /see only this character’s name/.test(txt), txt);
    const btns = has ? await p.$$eval('#privnudge .snrow button', bs => bs.map(x => [x.dataset.pv, x.classList.contains('primary')])) : [];
    ok('2. …with Later, Public and Campaign only (primary, last)', JSON.stringify(btns) === JSON.stringify([['later', false], ['public', false], ['party', true]]), btns);
    await p.evaluate(() => Promise.all(document.querySelector('#privnudge').getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))));   // the card's entrance done
    await p.screenshot({ path: watch.shot('privseat-card.png') });
    await p.click('#privnudge [data-pv=party]');
    await p.waitForFunction(() => /Shared/.test((document.querySelector('#privnudge') || {}).textContent || ''));
    ok('3. "Campaign only" shares it', (await rec(pl.chars[0])).visibility === 'party');
    await open(p, pl.chars[0]);
    ok('3. …and after a reload there\'s no card', !(await card(p)));
    await open(p, pl.chars[1]);
    ok('4. the other Private sheet at the table has the card', await card(p));
    await p.click('#privnudge [data-pv=later]');
    await open(p, pl.chars[1]);
    ok('4. "Later" hides it for that sheet, also after a reload', !(await card(p)) && (await rec(pl.chars[1])).visibility === 'private');
    // 5. (#1236) a character in a D&D Beyond campaign, not verified, at a quick campaign's table: sharing comes first, then Verify
    const v = await account('pseatv', [900000001]); await api('/api/tables/join', { code: tb.code, character: v.chars[0].id }, v.tok);
    const q = await signedIn(v.email); await open(q, v.chars[0]); const vis = () => q.evaluate(() => ['privnudge', 'verifynudge'].filter(i => { const n = document.getElementById(i); return !!n && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; }).join());
    const shows = w => watch.until(q, w => { const on = i => { const n = document.getElementById(i); return !!n && getComputedStyle(n).display !== 'none'; }; return document.getElementById('verifynudge') && on(w) && !on(w === 'privnudge' ? 'verifynudge' : 'privnudge'); }, w, 10000);
    ok('5. at a table the sharing card shows first, Verify waits', await shows('privnudge'), await vis()); await watch.still(q); await q.screenshot({ path: watch.shot('privseat-first.png') });
    await q.click('#privnudge [data-pv=party]'); await q.waitForFunction(() => /Shared/.test(document.querySelector('#privnudge').textContent)); ok('5. …one tap shares it', (await rec(v.chars[0])).visibility === 'party');
    await q.click('#privnudge button'); ok('5. …closed: then Verify comes', await shows('verifynudge'), await vis());
    // 6. made Public on the home page while the sheet was open, then seated from that sheet: no card that would share less
    const w = await account('pseatw', [900000002]), z = await signedIn(w.email); await open(z, w.chars[0]); await api('/api/collections/characters/records/' + w.chars[0].id, { visibility: 'public' }, w.tok, 'PATCH');
    await z.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await z.waitForSelector('#srcode'); await z.fill('#srcode', tb.code); await z.press('#srcode', 'Enter'); await z.waitForFunction(() => !!SR.table);
    ok('6. a sheet made Public meanwhile gets no sharing card when it sits down', !(await card(z)));
    ok('no page errors', !p.errs.length && !q.errs.length && !z.errs.length, [p.errs, q.errs]);
  } catch (e) { ok('ran without throwing', false, String(e && e.stack || e)); }
  await b.close();
})();
