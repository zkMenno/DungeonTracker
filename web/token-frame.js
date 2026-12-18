// ── Frame a token picture (#694, Menno 8 Dec) ────────────────────────────────────────────────────────────────────
// What it does: after Remove background (web/bg-remove.js), shows the picture inside a round token preview; the DM
// drags it to move it (one finger or the mouse, 1:1), pinches or uses the zoom slider to scale it, or uses the keys
// (arrows move, + and - zoom), then "Use this" makes a square PNG (at most 512 px, see-through kept) of just the framed
// area, the circle's square. Nothing new is stored: only that PNG is uploaded, by the caller.
// Why: a wide or tall picture otherwise goes up whole and the token shows a sliver of it; the DM picks the face.
// Used by the enemy-type picture (web/dm-foes-bestiary.js) and the NPC picture (web/dm-npcs.js), through
// DMFoes.framedPic, which loads this file with bg-remove.js on first use. Styles: web/bg-remove.css (.tf*).
// API: window.TokenFrame.frame(blob) → Promise<Blob|null>: the framed PNG, the original blob when the browser can't
// read it, null on Cancel. Texts: src/text/board.json "frame".
(function () {
  'use strict';
  const OUT = 512, VIEW = 480;   // the PNG's longest side; the preview canvas's pixels (shown at up to 240 CSS px)
  const MIN = 1, MAX = 8;        // zoom: 1 = the whole picture fits the square
  function frame(blob) {
    return new Promise(async done => {
      let bmp; try { bmp = await createImageBitmap(blob); } catch (_) { done(blob); return; }
      const w = bmp.width, h = bmp.height, fit = Math.max(w, h);
      // the framing: (cx, cy) the picture's point at the token's centre, z the zoom; it opens filling the circle
      let cx = w / 2, cy = h / 2, z = Math.min(MAX, fit / Math.max(1, Math.min(w, h)));
      const dlg = document.createElement('dialog'); dlg.className = 'bgdlg tfdlg';
      dlg.innerHTML = '<h2 class="bgh">{{board.frame.title}}</h2>'
        + '<div class="tfview" tabindex="0" role="img" aria-label="{{attr:board.frame.label}}" aria-describedby="tfhint"><canvas width="' + VIEW + '" height="' + VIEW + '"></canvas></div>'
        + '<p class="small muted bgnote" id="tfhint">{{board.frame.hint}}</p>'
        + '<label class="bgtol"><span class="small">{{board.frame.zoom}}</span><input type="range" min="' + MIN + '" max="' + MAX + '" step="0.01"></label>'
        + '<div class="bgbtns"><div class="bgact"><button type="button" class="btn" data-tf="cancel">{{board.frame.cancel}}</button>'
        + '<button type="button" class="btn primary" data-tf="use">{{board.frame.use}}</button></div></div>';
      document.body.appendChild(dlg);
      const view = dlg.querySelector('.tfview'), c = dlg.querySelector('canvas'), g = c.getContext('2d'), zoom = dlg.querySelector('input');
      const k = () => z / fit;   // square widths per picture pixel
      const clamp = () => { z = Math.max(MIN, Math.min(MAX, z)); cx = Math.max(0, Math.min(w, cx)); cy = Math.max(0, Math.min(h, cy)); };
      // draws the square of side n: the picture placed so (cx, cy) sits in its middle
      const draw = (ctx, n) => { const s = k() * n; ctx.clearRect(0, 0, n, n); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, n / 2 - cx * s, n / 2 - cy * s, w * s, h * s); };
      const paint = () => { clamp(); zoom.value = String(z); draw(g, VIEW); };
      // a move of the finger, in screen pixels, moves the picture as far (the preview's shown size decides the scale)
      const by = (dx, dy) => { const px = view.getBoundingClientRect().width || 1; cx -= dx / px / k(); cy -= dy / px / k(); paint(); };
      const pts = new Map(); let pinch = 0;
      const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
      view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) pinch = gap(); });
      view.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p) return;
        if (pts.size === 1) by(e.clientX - p.x, e.clientY - p.y);   // only one finger drives a drag (DESIGN.md §5)
        p.x = e.clientX; p.y = e.clientY;
        if (pts.size === 2) { const d = gap(); z *= d / pinch; pinch = d; paint(); }
      });
      const up = e => { pts.delete(e.pointerId); pinch = pts.size === 2 ? gap() : 0; };
      view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
      view.addEventListener('wheel', e => { e.preventDefault(); z *= Math.exp(-e.deltaY / 500); paint(); }, { passive: false });
      // keys act at once (DESIGN.md §3): arrows move a tenth of the token, + and - zoom
      view.addEventListener('keydown', e => {
        const step = fit / z / 10, mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (mv) { cx += mv[0] * step; cy += mv[1] * step; }
        else if (e.key === '+' || e.key === '=') z *= 1.1;
        else if (e.key === '-' || e.key === '_') z /= 1.1;
        else return;
        e.preventDefault(); paint();
      });
      zoom.addEventListener('input', () => { z = +zoom.value; paint(); });
      const close = v => { dlg.close(); dlg.remove(); if (bmp.close) bmp.close(); done(v); };
      dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
      dlg.addEventListener('click', e => { const b = e.target.closest('[data-tf]'); if (!b) return;
        if (b.dataset.tf === 'cancel') return close(null);
        // the square's side: the picture's own pixels across it, at most 512 (a small picture isn't blown up)
        const n = Math.max(16, Math.min(OUT, Math.round(fit / z))), o = document.createElement('canvas'); o.width = o.height = n;
        draw(o.getContext('2d'), n); o.toBlob(p => close(p || blob), 'image/png');
      });
      paint(); dlg.showModal(); view.focus();
    });
  }
  window.TokenFrame = { frame };
})();
