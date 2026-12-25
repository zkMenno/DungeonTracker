// A second who-can-see choice while the first one is still saving (#1102; web/index.js visMenu, visSaving). The test holds
// the save back. Before, a tap on the old choice only closed the menu and the first choice was saved without a sign.
// Now the menu shows the choice on its way ("…", a "Saving" note) and no other can be tapped, also after the list is
// drawn again; when the save is back the ✓ and the server agree, and the next tap works. The same after a refusal.
// Phone (390, touch) and laptop (1280, mouse and keyboard). OUT=<dir> saves the menu while it saves.
// Run: node tools/test/web/e2e-visquick.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), path = require('path'), watch = require('./watch');
const B = watch.B, { ok } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const open = async (opts, state, scheme) => { const ctx = await b.newContext({ colorScheme: scheme, storageState: state, extraHTTPHeaders: watch.OWN, ...opts });
    await ctx.addInitScript(m => { try { localStorage.setItem('dt-mode', m); } catch (_) {} }, scheme);
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); watch(p, errs); return p; };
  const first = await open({ viewport: { width: 390, height: 844 } }, undefined, 'dark');
  await watch.signUp(first, B, 'visquick' + Date.now() + '@example.test');
  await first.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000003'); await first.click('#add button'); await watch.onboard(first); await first.waitForSelector('#vitals');
  const state = await first.context().storageState(); await first.context().close();

  for (const [name, opts, scheme] of [['390', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'light'], ['320', { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }, 'dark'], ['1280', { viewport: { width: 1280, height: 860 } }, 'dark'], ['1280', { viewport: { width: 1280, height: 860 } }, 'light']]) {
    const p = await open(opts, state, scheme), sent = [], T = name + ' ' + scheme + ': ';
    let go = null, refuse = false;   // go(): lets the save that is held back through
    await p.route(/characters\/records\/\w+(\?.*)?$/, async r => { if (r.request().method() !== 'PATCH') return r.continue();
      sent.push(r.request().postDataJSON().visibility); await new Promise(f => { go = f; });
      return refuse ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":400,"message":"Your DM hid this sheet.","data":{}}' }) : r.continue(); });
    const held = async () => { for (let i = 0; i < 100 && !go; i++) await p.waitForTimeout(50); };   // (the save has left the page)
    const let1 = async () => { go(); go = null; await p.waitForSelector('#mine .vismenu:not(.saving):not([open])'); };
    const menu = () => p.click('#mine .vismenu summary'), box = v => `#mine .vismenu [data-v=${v}]`;
    const server = () => p.evaluate(async () => { const a = JSON.parse(localStorage.getItem('pocketbase_auth')); return (await (await fetch('/api/collections/characters/records?filter=' + encodeURIComponent(`owner='${a.record.id}'`), { headers: { Authorization: a.token } })).json()).items[0].visibility; });
    const see = () => p.evaluate(() => { const m = document.querySelector('#mine .vismenu'), l = [...m.querySelectorAll('[data-v]')], dots = x => getComputedStyle(x.querySelector('.vischk'), '::after').content === '"…"' && getComputedStyle(x.querySelector('.vischk')).visibility === 'visible';
      return { open: m.open, on: l.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.v).join(), dots: l.filter(dots).map(x => x.dataset.v).join(), label: m.querySelector('.vislbl').textContent, note: document.querySelector('#msg').textContent }; });
    // a tap or click where that box is, whatever the page lets it do. The box goes to the middle of the screen first: only "in view"
    // can be under the tab bar pinned at the top, and a tap there is one outside the menu, which closes it (#1152)
    const poke = async v => { const at = await p.evaluate(s => { const x = document.querySelector(s); x.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = x.getBoundingClientRect(), X = r.x + 30, Y = r.y + 20;
      return { X, Y, on: !!document.elementFromPoint(X, Y)?.closest('#mine .vismenu') }; }, box(v));
      ok(T + 'the tap on ' + v + ' lands in the menu', at.on, at); await (opts.hasTouch ? p.touchscreen.tap(at.X, at.Y) : p.mouse.click(at.X, at.Y)); await p.waitForTimeout(200); };
    await p.goto(B + '/'); await p.waitForSelector('#shared[data-ready]', { state: 'attached' });
    if (await server() !== 'private') { await menu(); await p.click(box('private')); await held(); await let1(); sent.length = 0; }

    await menu(); await p.click(box('public')); await held(); let s = await see();
    ok(T + 'while Public saves, its box shows "…", the note says so and the ✓ stays on Private', s.open && s.dots === 'public' && s.on === 'private' && /^Saving: .+…$/.test(s.note), s);
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#mine .ch').scrollIntoView({ block: 'start', behavior: 'instant' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(process.env.OUT, `visquick-${name}-${scheme}.png`) }); }
    await poke('private'); await poke('hidden'); if (!opts.hasTouch) { await p.focus(box('private')); await p.keyboard.press('Enter'); await p.waitForTimeout(200); }
    s = await see(); ok(T + 'a second choice can\'t be made meanwhile: the menu stays as it was, nothing else is sent', s.open && s.dots === 'public' && s.on === 'private' && sent.join() === 'public', { s, sent });
    await p.evaluate(() => { document.querySelector('#mine .vismenu').old = true; return loadLists(); }); s = await see();
    ok(T + 'the list drawn again meanwhile still shows it', s.dots === 'public' && await p.evaluate(() => !document.querySelector('#mine .vismenu').old), s);
    await let1(); s = await see();
    ok(T + 'saved: the ✓, the note and the server say Public, no "…" left', s.on === 'public' && !s.dots && /^Saved: /.test(s.note) && await server() === 'public', s);
    await menu(); await p.click(box('private')); await held(); await let1();
    ok(T + 'the next tap works: Private again, on the server too', (await see()).on === 'private' && await server() === 'private' && sent.join() === 'public,private', sent);
    refuse = true; await menu(); await p.click(box('public')); await held(); await let1(); s = await see();
    ok(T + 'refused: Private stays, the reason shows, and no "…" is left', s.on === 'private' && !s.dots && /Your DM hid/.test(s.note), s);
    refuse = false; await menu(); await p.click(box('hidden')); await held(); await let1();
    ok(T + '…and a choice after a refusal saves', await server() === 'hidden'); await p.context().close();
  }
  ok('no page errors', !errs.length, errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error('FAIL crashed', e); process.exit(1); });
