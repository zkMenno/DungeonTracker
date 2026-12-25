// Phone speed and battery (#395), so they stay fixed. On the try-out sheet (try.html, no account needed):
//   • no touch or wheel listener of ours on the window can hold a scroll back while nothing is held (web/home-anim.js
//     used to keep a non-passive window touchmove for the background dice, so every touch scroll on a phone waited
//     for the main thread); a touch held on a background die still picks it up and drags it without scrolling the
//     page, and the listener goes again when the finger lifts
//   • the sound engine's AudioContext (src/engine/06d-sounds.js) naps when the tab is hidden and after 20 s with
//     nothing played, and a tap wakes it; uploaded sounds aren't decoded while sounds are off, and are once on
//   • after the WebGL context is lost (a phone backgrounding the page), the next roll draws 3D dice again
//     (src/engine/06-3d-dice.js) instead of nothing for the rest of the visit
//   • opening a drawer after a full render no longer adds window listeners each time (src/engine/18c-drawers.js)
//   • the Remove background slider (web/bg-remove.js) re-cuts the picture once a frame at most, not once per input
// Run: node tools/test/web/e2e-battery.js [server URL], or bash tools/verify.sh e2e-battery.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), errs = [];
  const open = async (init) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); watch(p, errs);
    await p.goto(B + '/try.html?c=brute'); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(p), urls = {};
    cdp.on('Debugger.scriptParsed', e => { urls[e.scriptId] = e.url; }); await cdp.send('Debugger.enable');
    // our listeners of the given types on the window: [{type, passive, file}]
    p.winListeners = async re => { const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      return listeners.filter(l => re.test(l.type)).map(l => ({ type: l.type, passive: l.passive, file: (urls[l.scriptId] || '').replace(/^.*\//, '').replace(/\?.*/, '') }))
        .filter(l => /\.js$/.test(l.file)); };
    p.cdp = cdp; return p;
  };

  // ── Background dice: no scroll-blocking listener at rest; a held die still drags ──
  {
    const p = await open();
    const block = l => /^(touchstart|touchmove|wheel|mousewheel)$/.test(l.type) && !l.passive;
    const rest = (await p.winListeners(/^(touch|wheel|mousewheel)/)).filter(block);
    ok('at rest no listener of ours on the window can hold a touch scroll back', !rest.length, rest);
    // a die that isn't under something you can use (home-anim.js picks up only there)
    // (#625) the dice stand still and the fonts are in before the die is measured: under a full run the gap between
    // measuring and the touch grew, and a tumbling die (or a late font reflow) left the finger beside it, so no hold
    await p.evaluate(async () => { document.querySelectorAll('.bgdice .bd').forEach(d => { d.style.animationPlayState = 'paused'; }); await document.fonts.ready; });
    // Read the busy selector from web/home-anim.js so it never drifts from the app (#811 hardening)
    const homeAnimSrc = require('fs').readFileSync(require('path').join(__dirname, '../../../web/home-anim.js'), 'utf8');
    const busySel = (homeAnimSrc.match(/const busy = '([^']+)'/) || [])[1];
    if (!busySel) throw new Error('e2e-battery: could not read busy selector from web/home-anim.js');
    const at = await p.evaluate(busy => {
      // the biggest first: the dice drift as they tumble, and a big one is still under the finger 220 ms later
      const all = [...document.querySelectorAll('.bgdice .bd')].sort((a, c) => c.getBoundingClientRect().width - a.getBoundingClientRect().width);
      // a spot on the die with nothing you can use within 12 px: a phone browser gives a touch to a button that close by
      // (Chromium's touch adjustment), so a finger in the 6 px gap between two tiles pressed the tile and held no die (#1054)
      const clear = (x, y) => { for (let i = -12; i <= 12; i += 4) for (let j = -12; j <= 12; j += 4) { const t = document.elementFromPoint(x + i, y + j); if (!t || t.closest(busy)) return false; } return true; };
      const order = [...document.querySelectorAll('.bgdice .bd')];
      const top = (x, y) => order.findLastIndex(d => { const r = d.getBoundingClientRect(); return r.width && x > r.left && x < r.right && y > r.top && y < r.bottom; });   // (home-anim.js takes the topmost die)
      for (const d of all) { const r = d.getBoundingClientRect(), n = order.indexOf(d); if (r.width < 40 || r.top < 80 || r.bottom > innerHeight - 80) continue;
        for (let x = r.left + r.width * .2; x <= r.left + r.width * .8; x += 4) for (let y = r.top + r.height * .2; y <= r.top + r.height * .8; y += 4) if (clear(x, y) && top(x, y) === n) return { x, y, i: n }; }
      return null; }, busySel);
    ok('there is a background die to hold on the sheet', !!at, at);
    if (at) {
      const touch = (type, x, y) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      const y0 = await p.evaluate(() => scrollY);
      // the pick-up itself (#576): a fixed 400 ms look missed it under --parallel load, where the 220 ms hold timer
      // (web/home-anim.js) fired later than that; the touch stays put, so it is still a still hold
      // #811 (failed once under a full run, not reproduced in 20 loaded runs): what the press landed on and anything that
      // ends a hold (pointercancel, pointermove, blur: web/home-anim.js drop), printed with a failure to name the cause
      await p.evaluate(() => { window.__hold = []; const nm = t => t && (t.className && String(t.className.baseVal ?? t.className) || t.tagName);
        for (const k of ['pointerdown', 'pointermove', 'pointercancel', 'pointerup', 'blur']) addEventListener(k, e => __hold.push(k + ' ' + (e.pointerType || '') + ' ' + nm(e.target) + ' ' + Math.round(performance.now())), true); });
      await touch('touchStart', at.x, at.y);
      const held = await watch.until(p, () => document.documentElement.classList.contains('grabbing-die'), null, 5000);
      if (!held) console.log('  (no pick-up: under the finger now ' + JSON.stringify(await p.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); return t && (t.className && String(t.className.baseVal ?? t.className) || t.tagName); }, [at.x, at.y])) + '; events ' + JSON.stringify(await p.evaluate(() => __hold)) + ')');
      ok('a 220 ms still touch on a die picks it up', held);
      const during = (await p.winListeners(/^touchmove$/)).filter(block);
      ok('…and only now a touchmove listener can stop the scroll (home-anim.js)', during.length === 1 && during[0].file === 'home-anim.js', during);
      for (let k = 1; k <= 8; k++) { await touch('touchMove', at.x - k * 6, at.y + k * 12); await p.waitForTimeout(16); }
      const moved = await p.evaluate(i => { const d = document.querySelectorAll('.bgdice .bd')[i]; return { top: d.style.top, y: scrollY }; }, at.i);
      ok('dragging the held die moves the die, not the page', moved.y === y0 && !!moved.top, { y0, moved });
      await touch('touchEnd'); await p.waitForTimeout(100);
      const after = (await p.winListeners(/^(touch|wheel|mousewheel)/)).filter(block);
      ok('…and once the finger lifts, no blocking listener is left', !after.length, after);
    }
    // a swipe that starts on a die but moves at once is a scroll, and leaves nothing behind either
    if (at) {
      const touch = (type, x, y) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', at.x, at.y); for (let k = 1; k <= 4; k++) { await touch('touchMove', at.x, at.y - k * 20); await p.waitForTimeout(16); } await touch('touchEnd');
      await p.waitForTimeout(100);
      const left = (await p.winListeners(/^touchmove$/)).filter(block);
      ok('a swipe over a die is a scroll and leaves no blocking listener', !left.length && !(await p.evaluate(() => document.documentElement.classList.contains('grabbing-die'))), left);
    }

    // ── Drawers: opening one after a full render adds no window listeners ──
    const count = async () => (await p.winListeners(/^(scroll|resize)$/)).filter(l => l.file === 'main.js').length;
    await p.evaluate(() => { toggleMenu(); toggleMenu(); }); await p.waitForTimeout(200);
    const n0 = await count();
    for (let i = 0; i < 5; i++) { await p.evaluate(() => { render(); toggleMenu(); }); await p.waitForTimeout(150); await p.evaluate(() => toggleMenu()); await p.waitForTimeout(100); }
    const n1 = await count();
    ok('five renders, each with the ☰ menu opened after: the window\'s scroll and resize listeners stay ' + n0 + ' (now ' + n1 + ')', n1 === n0, { n0, n1 });
    await p.evaluate(() => toggleMenu()); await p.waitForTimeout(300);
    ok('…and the open menu still fits its box (the strip check runs)', await p.evaluate(() => { const m = document.querySelector('#menubox'); return !!m && !m.hidden && typeof m._upd === 'function'; }));
    await p.evaluate(() => toggleMenu());
    await p.context().close();
  }

  // ── Sounds: the AudioContext naps when hidden and when idle; uploads decode only when they may play ──
  {
    const p = await open(() => { try { localStorage.setItem('dt-sound', JSON.stringify({ on: true, vol: 50 })); } catch (_) {} });
    await p.mouse.click(200, 400); await p.waitForTimeout(300);   // the first tap makes the context
    const st = () => p.evaluate(() => SND.ctx ? SND.ctx.state : 'none');
    ok('sounds on: the first tap starts the AudioContext', await st() === 'running', await st());
    const hide = h => p.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }, h);
    await hide(true); await p.waitForTimeout(500);
    ok('a hidden tab: the AudioContext is suspended (no silent audio keeping the phone awake)', await st() === 'suspended', await st());
    await hide(false); await p.mouse.click(200, 400); await p.waitForTimeout(300);
    ok('back, and a tap: it runs again', await st() === 'running', await st());
    ok('…and a sound plays', await p.evaluate(() => sndPreview('dice')) === true);
    await p.waitForTimeout(21000);
    ok('20 s with nothing played: it naps', await st() === 'suspended', await st());
    await p.evaluate(() => sndPreview('dice')); await p.waitForTimeout(300);
    ok('…and the next sound wakes it', await st() === 'running', await st());
    await p.context().close();
  }
  {
    // an uploaded sound kept from before (a tiny WAV in IndexedDB, as the menu's Upload keeps it), sounds off
    const seed = await open(() => { try { localStorage.setItem('dt-sound', JSON.stringify({ on: false, vol: 50 })); } catch (_) {} });
    await seed.evaluate(() => new Promise(done => {
      const n = 1600, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 4) * 8000), true);
      const q = indexedDB.open('dt-sounds', 1); q.onupgradeneeded = () => q.result.createObjectStore('slots');
      q.onsuccess = () => { const tx = q.result.transaction('slots', 'readwrite'); tx.objectStore('slots').put({ name: 'ding.wav', type: 'audio/wav', bytes: buf, dur: 0.2, at: Date.now() }, 'crit'); tx.oncomplete = () => done(); };
    }));
    await seed.addInitScript(() => { window.__dec = 0; for (const C of [window.OfflineAudioContext, window.AudioContext]) if (C) { const o = C.prototype.decodeAudioData;
      C.prototype.decodeAudioData = function(){ window.__dec++; return o.apply(this, arguments); }; } });
    await seed.reload(); await seed.waitForSelector('#vitals'); await seed.waitForTimeout(1500);
    // (Ponytail audit, 1 Dec 2026: before, every sheet open read the database and listed it, sounds off or not)
    const off = await seed.evaluate(() => ({ dec: __dec, db: !!SND.dbp, up: !!SND.up.crit, synth: typeof sndPlayType === 'function' }));
    ok('sounds off: a sheet open reads no sounds database, decodes nothing and fetches no synth', off.dec === 0 && !off.db && !off.up && !off.synth, off);
    // (pressed while the menu still folds open, a stall lets the row move from under the pointer: no click, and the section never opens; #1120, as #1093)
    await seed.evaluate(() => toggleMenu()); await watch.still(seed); await seed.click('#menubox [data-act="menuview"][data-v="sounds"]');
    // (its row shows the name once the database is read: under load that took over 800 ms, #1035; never there = the check below fails)
    await seed.waitForFunction(() => (document.querySelector('#menubox .sndpick') || {}).textContent?.includes('ding.wav'), null, { timeout: 15000 }).catch(() => {});
    const shown = await seed.evaluate(() => ({ up: SND.up.crit ? { name: SND.up.crit.name, dur: SND.up.crit.dur } : null, row: !!document.querySelector('#menubox .sndslot') && document.querySelector('#menubox .sndpick').textContent.includes('ding.wav') }));
    ok('…the Sounds section opened: the kept upload is listed (name, length)', shown.up && shown.up.name === 'ding.wav' && shown.up.dur > 0 && shown.row, shown);
    await seed.mouse.click(200, 400);
    await seed.evaluate(() => sndAct({ do: 'on' })); await seed.waitForFunction(() => !!(SND.up.crit && SND.up.crit.buf), null, { timeout: 15000 }).catch(() => {});
    const on = await seed.evaluate(() => ({ dec: __dec, buf: !!(SND.up.crit && SND.up.crit.buf) }));
    ok('…switched on: it is decoded, ready to play', on.dec >= 1 && on.buf, on);
    ok('…and it plays as the natural 20', await seed.evaluate(() => sndPreview('crit')) === true && await seed.evaluate(() => SND.log.slice(-1)[0].src === 'upload'));
    await seed.context().close();
  }

  // ── 3D dice after a lost WebGL context ──
  {
    const p = await open();
    const can = await p.evaluate(() => d3Can());
    ok('WebGL is there in this browser (else the 3D checks below mean nothing)', can);
    if (can) {
      await p.evaluate(() => window.d3Load && window.d3Load()); await p.waitForFunction(() => !!window.THREE, null, { timeout: 20000 });
      // What shows that a roll drew 3D dice, however few frames a busy machine gets (#1054: it counted frames, and a loaded
      // run got 9 of the 11 it wanted). The throw calls done() in the same task as its last render, so the picture can still
      // be read from the canvas: px, the pixels the landed dice cover. moved: each die was drawn somewhere else, or turned
      // another way, than in the first picture (any picture: two dice can knock each other back to where they came in).
      const roll = () => p.evaluate(() => new Promise(done => { const r0 = D3.r; let first = null, r, draw, dice, went = [false, false];
        dice3d([{ s: 20, v: 17 }, { s: 6, v: 4 }], () => {
          const out = { same: r0 === r, lost: true, on: false, px: 0, moved: false };
          if (r) { const gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); r.render = draw;
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); for (let i = 3; i < a.length; i += 4) if (a[i]) out.px++;
            out.lost = gl.isContextLost(); out.on = !!document.querySelector('.fxdice canvas.dice3d'); out.moved = went.every(Boolean); }
          done(out); }, { set: diceSet() });
        // (the renderer and the dice are there once dice3d returns; the first render comes two frames later)
        r = D3.r; if (!r) return; draw = r.render; dice = D3.scene.children.filter(c => c.isMesh).slice(-2);
        r.render = function () { draw.apply(this, arguments);
          if (!first) first = dice.map(d => ({ at: d.position.clone(), q: d.quaternion.clone() }));
          dice.forEach((d, i) => { if (d.position.distanceTo(first[i].at) > 1 || d.quaternion.angleTo(first[i].q) > .5) went[i] = true; }); }; }));
      const drawn = x => x.on && !x.lost && x.moved && x.px > 2000;
      const r1 = await roll();
      ok('a roll draws 3D dice that roll in and land', drawn(r1), r1);
      await p.evaluate(() => D3.r.getContext().getExtension('WEBGL_lose_context').loseContext()); await p.waitForFunction(() => D3.lost === D3.r, null, { timeout: 15000 }).catch(() => {});
      const r2 = await roll();
      ok('after the WebGL context is lost, the next roll draws 3D dice again on a new renderer', !r2.same && drawn(r2), r2);
      const r3 = await roll();
      ok('…and the one after uses that renderer again', r3.same && drawn(r3), r3);
    }
    await p.context().close();
  }

  // ── Remove background: the slider re-cuts once a frame ──
  {
    const p = await open();
    await p.addScriptTag({ url: '/bg-remove.js' });
    await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 400); g.fillStyle = '#b22'; g.beginPath(); g.arc(200, 200, 120, 0, 7); g.fill();
      const blob = await new Promise(ok => c.toBlob(ok, 'image/png')); window.BGRemove.dialog(blob).then(v => { window.__bgDone = v; }); });
    await p.waitForSelector('dialog.bgdlg [data-bg=cut]'); await p.click('dialog.bgdlg [data-bg=cut]'); await p.waitForTimeout(200);
    const n = await p.evaluate(() => new Promise(done => { let k = 0; const o = CanvasRenderingContext2D.prototype.putImageData;
      CanvasRenderingContext2D.prototype.putImageData = function(){ k++; return o.apply(this, arguments); };
      const r = document.querySelector('dialog.bgdlg input[type=range]');
      for (let i = 0; i < 12; i++) { r.value = String(20 + i * 3); r.dispatchEvent(new Event('input', { bubbles: true })); }
      requestAnimationFrame(() => requestAnimationFrame(() => { CanvasRenderingContext2D.prototype.putImageData = o; done(k); })); }));
    ok('twelve slider moves in one frame cut the picture once (' + n + ')', n === 1, n);
    await p.click('dialog.bgdlg [data-bg=cancel]');
    await p.context().close();
  }

  ok('no page errors', !errs.length, errs);
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
