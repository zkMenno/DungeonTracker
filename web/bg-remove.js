// ── Remove background, simple (#278 job 3) ────────────────────────────────────────────────────────────────────────
// What it does: takes a picture someone is about to upload (an enemy or character token, #278 job 2) and, on one
// button, makes a flat white or one-colour background see-through, in the browser, with an undo. No AI model, nothing
// sent anywhere: a flood fill from the picture's edges through every pixel close enough to the background colour
// (a tolerance slider), and a soft edge so the outline isn't jagged. A photo without a flat background is left alone
// with a plain note. Loaded only when used (the upload dialogs add this script on first open; ~6 KB).
// Why: a token on a white square looks like a sticker on the map; most free creature art comes on white.
// API (window.BGRemove):
//   cut(img, tol) → { img, flat, removed }   img: {width, height, data: RGBA bytes} (an ImageData, or a plain object in
//     tests); tol 0–100 (default 30). flat: whether a background was found (≥ 55 % of the edge pixels within tol of one
//     colour); removed: the share of pixels made see-through. Never changes its input.
//   dialog(blob) → Promise<Blob|null>   a dialog with the picture on a checkerboard, "Remove background", a tolerance
//     slider, Undo and "Use this" (primary, right). Resolves to a PNG (see-through kept) or the original blob when
//     nothing was removed; null on Cancel.
// Texts: {{…}} keys in src/text/board.json "bg" (filled in by tools/build.js).
(function () {
  'use strict';
  const dist = (d, i, c) => Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2]));
  // the background colour: the most common colour (in steps of 16) among the opaque edge pixels, averaged
  function edgeColour(w, h, d) {
    const bins = new Map(), add = i => { if (d[i + 3] < 200) return; const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4;
      const b = bins.get(k) || [0, 0, 0, 0]; b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2]; bins.set(k, b); };
    for (let x = 0; x < w; x++) { add(x * 4); add(((h - 1) * w + x) * 4); }
    for (let y = 1; y < h - 1; y++) { add(y * w * 4); add((y * w + w - 1) * 4); }
    let best = null; for (const b of bins.values()) if (!best || b[0] > best[0]) best = b;
    return best ? [best[1] / best[0], best[2] / best[0], best[3] / best[0]] : null;
  }
  function cut(img, tol) {
    const w = img.width, h = img.height, src = img.data, d = new Uint8ClampedArray(src);
    const out = { img: { width: w, height: h, data: d }, flat: false, removed: 0 };
    if (!w || !h) return out;
    const t = Math.round(Math.max(0, Math.min(100, tol == null ? 30 : +tol)) * 1.28);   // 0–128 per channel
    const bg = edgeColour(w, h, src); if (!bg) return out;
    // flat: most of the edge is the background colour (a photo's edge is many colours)
    let edge = 0, near = 0; const look = i => { edge++; if (src[i + 3] >= 200 && dist(src, i, bg) <= Math.max(t, 24)) near++; };
    for (let x = 0; x < w; x++) { look(x * 4); look(((h - 1) * w + x) * 4); }
    for (let y = 1; y < h - 1; y++) { look(y * w * 4); look((y * w + w - 1) * 4); }
    if (near / edge < 0.55) return out;
    out.flat = true;
    // flood fill from every edge pixel near the background colour, 4 neighbours (doesn't leak through 1-px diagonals)
    const gone = new Uint8Array(w * h), q = new Int32Array(w * h); let qh = 0, qt = 0;
    const seed = p => { if (!gone[p] && dist(src, p * 4, bg) <= t) { gone[p] = 1; q[qt++] = p; } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 1; y < h - 1; y++) { seed(y * w); seed(y * w + w - 1); }
    while (qh < qt) { const p = q[qh++], x = p % w;
      if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (p >= w) seed(p - w); if (p < w * (h - 1)) seed(p + w); }
    let n = 0;
    for (let p = 0; p < w * h; p++) if (gone[p]) { d[p * 4 + 3] = 0; n++; }
    // a soft edge: a kept pixel touching the removed area and still close to the background (the anti-aliased rim)
    // gets part of its opacity and loses the background's tint, so a white fringe doesn't ring the creature
    const rim = Math.max(t * 2.5, 48);
    for (let p = 0; p < w * h; p++) {
      if (gone[p]) continue; const x = p % w;
      if (!((x > 0 && gone[p - 1]) || (x < w - 1 && gone[p + 1]) || (p >= w && gone[p - w]) || (p < w * (h - 1) && gone[p + w]))) continue;
      const i = p * 4, e = dist(src, i, bg); if (e >= rim) continue;
      const a = Math.max(0.15, (e - t) / (rim - t));   // 0 at the background, 1 at the rim's far side
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round((src[i + c] - bg[c] * (1 - a)) / a)));
      d[i + 3] = Math.round(src[i + 3] * a);
    }
    out.removed = n / (w * h);
    return out;
  }

  // ── The dialog ──
  const MAX = 1024;   // longest side worked on (the upload shrinks to 512 anyway): keeps the fill under ~50 ms on a phone
  async function load(blob) {
    const bmp = await createImageBitmap(blob), s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
    return { c, g, orig: g.getImageData(0, 0, c.width, c.height), shrunk: s < 1 };
  }
  function dialog(blob) {
    return new Promise(async done => {
      let L; try { L = await load(blob); } catch (_) { done(blob); return; }   // a picture the browser can't read: the upload says why
      const dlg = document.createElement('dialog'); dlg.className = 'bgdlg';
      dlg.innerHTML = '<h2 class="bgh">{{board.bg.title}}</h2><div class="bgchk"></div>'
        + '<label class="bgtol"><span class="small">{{board.bg.tolerance}}</span><input type="range" min="5" max="80" value="30" aria-describedby="bgnote"></label>'
        + '<p class="small muted bgnote" id="bgnote" role="status">{{board.bg.hint}}</p>'
        // two groups (Menno, 19 Nov): the picture tools on the left, the choice on the right (Cancel, then Use this)
        + '<div class="bgbtns"><div class="bgtools"><button type="button" class="btn" data-bg="cut">{{board.bg.remove}}</button>'
        + '<button type="button" class="btn" data-bg="undo" disabled>{{board.bg.undo}}</button></div>'
        + '<div class="bgact"><button type="button" class="btn" data-bg="cancel">{{board.bg.cancel}}</button>'
        + '<button type="button" class="btn primary" data-bg="use">{{board.bg.use}}</button></div></div>';
      dlg.querySelector('.bgchk').appendChild(L.c);
      document.body.appendChild(dlg);
      const note = dlg.querySelector('.bgnote'), tol = dlg.querySelector('input'), undo = dlg.querySelector('[data-bg=undo]');
      let cutDone = false;
      const run = () => { const r = cut(L.orig, +tol.value);
        if (!r.flat) { note.textContent = '{{plain:board.bg.notFlat}}'; return; }
        L.g.putImageData(new ImageData(r.img.data, r.img.width, r.img.height), 0, 0); cutDone = true; undo.disabled = false;
        note.textContent = '{{plain:board.bg.done}}'; };
      const close = v => { dlg.close(); dlg.remove(); done(v); };
      dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
      // the slider re-cuts what's shown, from the original: once a frame at most (#395: a drag sends dozens of input
      // events a second and each cut floods the whole picture, so a phone's main thread fell behind the finger)
      let reCut = 0;
      tol.addEventListener('input', () => { if (cutDone && !reCut) reCut = requestAnimationFrame(() => { reCut = 0; if (cutDone) run(); }); });
      dlg.addEventListener('click', e => { const b = e.target.closest('[data-bg]'); if (!b) return;
        if (b.dataset.bg === 'cancel') close(null);
        else if (b.dataset.bg === 'cut') run();
        else if (b.dataset.bg === 'undo') { L.g.putImageData(L.orig, 0, 0); cutDone = false; undo.disabled = true; note.textContent = '{{plain:board.bg.hint}}'; }
        else if (b.dataset.bg === 'use') {
          // as it came when small; a big one (over 10 MB, or past 1024 px: the server keeps 512) goes as this WebP (#538 job 4)
          if (!cutDone && !L.shrunk && blob.size <= 10 * 1024 * 1024) { close(blob); return; }
          if (!cutDone) { L.c.toBlob(p => close(p || blob), 'image/webp', 0.9); return; }
          L.c.toBlob(p => close(p || blob), 'image/png'); }
      });
      dlg.showModal();
    });
  }
  window.BGRemove = { cut, dialog };
})();
