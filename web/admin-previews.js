// Site admin › 🔗 Link previews (#546, Menno 1 Dec 2026): what a shared link to the site shows in chat apps and social
// media (Open Graph and Twitter card tags). Admins and moderators set a title, a description and a picture for each
// public page, or a site-wide default; the server uses them at once (server/link_previews.go, which also explains the
// fallbacks and the public sheets' own previews). Loaded by admin.html after admin.js, which calls
// DTPreviews.load(...) when the tab is first opened.
//
// The picture: any picture the browser can open, cropped here with a frame of the preview's own shape (1200 × 630,
// 1.91 : 1). Drag the frame to move it, drag its corner or pinch to resize it, or use the Zoom slider; on the keyboard
// the arrow keys move it and + and - resize it. A dashed square in the middle marks what apps that cut previews to a
// square keep. Only the cropped 1200 × 630 JPEG is sent (the server checks and re-saves it); the original never leaves
// this browser. The card beside it shows the result as a chat app would.
(() => {
  const W = 1200, H = 630, R = W / H;
  const S = {};   // api, token, esc, root, pages, cur (page key), crop {img, x, y, w}, noImage
  const $ = q => S.root.querySelector(q);
  const NAMES = { default: '{{admin.previews.pDefault}}', home: '{{admin.previews.pHome}}', help: '{{admin.previews.pHelp}}', dm: '{{admin.previews.pDm}}',
    legal: '{{admin.previews.pLegal}}', support: '{{admin.previews.pSupport}}', try: '{{admin.previews.pTry}}', map: '{{admin.previews.pMap}}', sheet: '{{admin.previews.pSheet}}' };

  const html = () => '<section class="card admprev"><h2 class="sech"><span class="emo" aria-hidden="true">🔗</span>{{admin.previews.title}}</h2>'
    + '<p class="small muted">{{admin.previews.intro}}</p>'
    + '<div id="admprevbody"><p class="muted">{{admin.panel.loading}}</p></div></section>';

  // the fallback a field shows when empty: the default's own value, else what the build wrote
  const fallback = (p, k) => { const d = S.pages.default; return (p.page !== 'default' && d && d[k]) || p.built[k] || ''; };
  const picOf = p => p.image || (p.page !== 'default' && S.pages.default.image) || p.built.image || '';

  const paint = () => {
    const p = S.pages[S.cur], esc = S.esc, mx = S.max;
    $('#admprevbody').innerHTML = '<div class="admprevgrid"><form class="admform admprevform" novalidate>'
      + '<label>{{admin.previews.page}} <select id="admprevpage">' + Object.keys(NAMES).map(k => '<option value="' + k + '"' + (k === S.cur ? ' selected' : '') + '>' + NAMES[k] + (S.pages[k].title || S.pages[k].description || S.pages[k].image ? ' ✓' : '') + '</option>').join('') + '</select></label>'
      + (S.cur === 'sheet' ? '<p class="small muted">{{admin.previews.sheetNote}}</p>' : S.cur === 'default' ? '<p class="small muted">{{admin.previews.defaultNote}}</p>' : '')
      + '<label>{{admin.previews.fTitle}} <input name="title" maxlength="' + (+mx.title) + '" value="' + esc(p.title) + '" placeholder="' + esc(fallback(p, 'title')) + '" autocomplete="off" enterkeyhint="next"><span class="small muted admprevn" data-n="title"></span></label>'
      + '<label>{{admin.previews.fDesc}} <textarea name="description" rows="3" maxlength="' + (+mx.description) + '" placeholder="' + esc(fallback(p, 'description')) + '">' + esc(p.description) + '</textarea><span class="small muted admprevn" data-n="description"></span></label>'
      + '<div class="admprevpic"><span class="lbl">{{admin.previews.fPic}}</span><div class="row">'
      + '<label class="btn small admprevfile">{{admin.previews.choose}}<input type="file" accept="image/*" class="sr-only" id="admprevfile"></label>'
      + (p.image ? '<button type="button" class="btn small" id="admprevnopic">{{admin.previews.removePic}}</button>' : '') + '</div>'
      + '<p class="small muted" id="admprevpicnote">' + (p.image ? '{{admin.previews.ownPic}}' : '{{admin.previews.fallbackPic}}') + '</p></div>'
      + '<div id="admprevcrop" hidden></div>'
      + '<label>{{admin.previews.fAlt}} <input name="alt" maxlength="' + (+mx.alt) + '" value="' + esc(p.alt) + '" placeholder="' + esc(fallback(p, 'alt')) + '" autocomplete="off"><span class="small muted admprevn" data-n="alt"></span></label>'
      + '<p class="admerr" role="alert"></p><p class="small admok" role="status"></p>'
      + '<div class="row admprevbtns">' + (p.title || p.description || p.alt || p.image ? '<button type="button" class="btn" id="admprevreset">{{admin.previews.reset}}</button>' : '')
      + '<button type="submit" class="btn primary">{{admin.previews.save}}</button></div></form>'
      + '<div class="admprevside"><p class="small muted">{{admin.previews.looksLike}}</p><div class="admprevcard" aria-hidden="true"><div class="admprevimg"></div>'
      + '<div class="admprevtxt"><span class="small muted admprevhost"></span><b class="admprevt"></b><span class="small admprevd"></span></div></div>'
      + '<p class="small muted">{{admin.previews.cacheNote}}</p></div></div>';
    S.crop = null; S.noImage = false;
    const f = $('.admprevform');
    $('#admprevpage').onchange = e => { S.cur = e.target.value; paint(); };
    f.oninput = () => { counts(); card(); };
    $('#admprevfile').onchange = e => { const file = e.target.files && e.target.files[0]; e.target.value = ''; if (file) openCrop(file); };
    const np = $('#admprevnopic'); if (np) np.onclick = () => { S.noImage = true; S.crop = null; $('#admprevcrop').hidden = true; np.remove(); $('#admprevpicnote').textContent = '{{plain:admin.previews.picGoes}}'; card(); };
    const rs = $('#admprevreset'); if (rs) rs.onclick = () => reset(rs);
    f.onsubmit = e => { e.preventDefault(); save(); };
    counts(); card();
  };

  const counts = () => S.root.querySelectorAll('.admprevn').forEach(n => { const i = $('[name="' + n.dataset.n + '"]'); n.textContent = i.value.length + ' / ' + i.maxLength; });

  // the mock card: the form's values, else the fallbacks, and the cropped picture when there is one
  let cardQ = 0;
  const card = () => { if (cardQ) return; cardQ = requestAnimationFrame(() => { cardQ = 0;
    const p = S.pages[S.cur], v = k => ($('[name="' + k + '"]').value.trim() || fallback(p, k));
    $('.admprevhost').textContent = location.host; $('.admprevt').textContent = v('title'); $('.admprevd').textContent = v('description');
    const box = $('.admprevimg'); box.textContent = '';
    if (S.crop) { const c = document.createElement('canvas'); c.width = 600; c.height = 315; draw(c); box.appendChild(c); return; }
    const src = S.noImage ? ((p.page !== 'default' && S.pages.default.image) || p.built.image) : picOf(p);
    if (src) { const i = new Image(); i.alt = ''; i.src = src; box.appendChild(i); }
  }); };

  // ── The cropper ──
  const draw = c => { const k = S.crop, g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high'; g.drawImage(k.img, k.x, k.y, k.w, k.w / R, 0, 0, c.width, c.height); };
  const limits = () => { const k = S.crop, nw = k.img.naturalWidth, nh = k.img.naturalHeight, max = Math.min(nw, nh * R); return { nw, nh, max, min: Math.max(max * 0.1, Math.min(max, 60)) }; };
  const fit = () => { const k = S.crop, l = limits(); k.w = Math.min(l.max, Math.max(l.min, k.w));
    k.x = Math.min(l.nw - k.w, Math.max(0, k.x)); k.y = Math.min(l.nh - k.w / R, Math.max(0, k.y)); };
  const place = () => { fit(); const k = S.crop, st = $('.admcropst'), s = st.clientWidth / k.img.naturalWidth, fr = $('.admcropfr');
    fr.style.left = k.x * s + 'px'; fr.style.top = k.y * s + 'px'; fr.style.width = k.w * s + 'px'; fr.style.height = k.w / R * s + 'px';
    const l = limits(); $('#admcropzoom').value = String(Math.round(100 * (l.max - k.w) / Math.max(1, l.max - l.min)));
    $('.admcropsoft').hidden = k.w >= W * 0.75;   // fewer than ~900 picture pixels across: it will look soft
    card(); };
  // resize around the frame's middle
  const sizeTo = w => { const k = S.crop, cx = k.x + k.w / 2, cy = k.y + k.w / R / 2; k.w = w; fit(); k.x = cx - k.w / 2; k.y = cy - k.w / R / 2; place(); };

  const openCrop = async file => {
    const err = $('.admerr'); err.textContent = '';
    // read as a data: address (the page's CSP allows data: pictures, not blob:)
    const url = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(''); r.readAsDataURL(file); });
    const img = new Image(); img.src = url;
    try { await img.decode(); } catch (_) { err.textContent = '{{plain:admin.previews.cantOpen}}'; return; }
    S.crop = { img, x: 0, y: 0, w: Infinity }; S.noImage = false;
    const box = $('#admprevcrop'); box.hidden = false;
    box.innerHTML = '<p class="small muted">{{admin.previews.cropHelp}}</p><div class="admcropst"><img alt="" draggable="false">'
      + '<div class="admcropfr" tabindex="0" role="group" aria-label="{{attr:admin.previews.frame}}"><span class="admcropsq" aria-hidden="true"></span><span class="admcroph" aria-hidden="true"></span></div></div>'
      + '<label class="admcropz">{{admin.previews.zoom}} <input type="range" id="admcropzoom" min="0" max="100" step="1"></label>'
      + '<p class="small admcropsoft" hidden>{{admin.previews.soft}}</p>';
    box.querySelector('img').src = url;
    const st = $('.admcropst'), fr = $('.admcropfr');
    $('#admcropzoom').oninput = e => { const l = limits(); sizeTo(l.max - (l.max - l.min) * (+e.target.value) / 100); };
    // drag: the frame moves (its corner resizes) 1:1 with one finger or the mouse; two fingers pinch
    const pts = new Map(); let drag = null;
    st.onpointerdown = e => { if (!e.isPrimary && pts.size !== 1) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.setPointerCapture(e.pointerId); const k = S.crop, s = st.clientWidth / k.img.naturalWidth;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; drag = { pinch: Math.hypot(a.x - b.x, a.y - b.y), w: k.w }; return; }
      drag = { x: e.clientX, y: e.clientY, kx: k.x, ky: k.y, w: k.w, s, corner: e.target.classList.contains('admcroph') };
      if (!e.target.closest('.admcropfr')) { k.x = (e.clientX - st.getBoundingClientRect().left) / s - k.w / 2; k.y = (e.clientY - st.getBoundingClientRect().top) / s - k.w / R / 2; drag.kx = k.x; drag.ky = k.y; place(); }
      e.preventDefault(); };
    st.onpointermove = e => { if (!drag || !pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const k = S.crop;
      if (drag.pinch) { const [a, b] = [...pts.values()]; sizeTo(drag.w * drag.pinch / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))); return; }
      const dx = (e.clientX - drag.x) / drag.s, dy = (e.clientY - drag.y) / drag.s;
      if (drag.corner) { k.w = Math.max(dx, dy * R) + drag.w; k.x = drag.kx; k.y = drag.ky; } else { k.x = drag.kx + dx; k.y = drag.ky + dy; }
      place(); };
    st.onpointerup = st.onpointercancel = e => { pts.delete(e.pointerId); if (!pts.size) drag = null; else if (drag && drag.pinch) drag = null; };
    fr.onkeydown = e => { const k = S.crop, step = (e.shiftKey ? 1 : 10) * k.img.naturalWidth / st.clientWidth, mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (mv) { k.x += mv[0] * step; k.y += mv[1] * step; place(); e.preventDefault(); }
      else if (e.key === '+' || e.key === '=') { sizeTo(k.w * 0.9); e.preventDefault(); } else if (e.key === '-') { sizeTo(k.w / 0.9); e.preventDefault(); } };
    new ResizeObserver(() => S.crop && S.crop.img === img && place()).observe(st);
    place(); $('#admprevpicnote').textContent = '{{plain:admin.previews.newPic}}';
  };

  // ── Saving ──
  const send = async (method, body) => {
    let r; try { r = await fetch('/api/admin/previews/' + S.cur, { method, body, headers: { Authorization: S.token() || '' }, credentials: 'omit' }); }
    catch (_) { throw { message: '{{plain:admin.panel.couldnTReach}}' }; }
    const d = await r.json().catch(() => null);
    if (!r.ok) throw { message: (d && d.message) || '{{plain:admin.players.thatDidnTWork}}' };
    return d;
  };
  const done = (d, msg) => { S.pages[d.page] = d; paint(); $('.admok').textContent = msg; };
  const save = async () => {
    const f = $('.admprevform'), btn = f.querySelector('[type=submit]'), err = $('.admerr'); err.textContent = ''; $('.admok').textContent = '';
    const fd = new FormData(); ['title', 'description', 'alt'].forEach(k => fd.append(k, f.elements[k].value));
    if (S.noImage) fd.append('noImage', '1');
    btn.disabled = true;
    try {
      if (S.crop) { const c = document.createElement('canvas'); c.width = W; c.height = H; draw(c);
        fd.append('image', await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no({ message: '{{plain:admin.previews.cantOpen}}' }), 'image/jpeg', 0.85)), 'preview.jpg'); }
      done(await send('POST', fd), '{{plain:admin.previews.saved}}');
    } catch (x) { err.textContent = x.message || '{{plain:admin.players.thatDidnTWork}}'; btn.disabled = false; }
  };
  const reset = async b => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '{{plain:admin.previews.resetSure}}'; return; }
    b.disabled = true;
    try { done(await send('DELETE'), '{{plain:admin.previews.resetDone}}'); } catch (x) { $('.admerr').textContent = x.message; b.disabled = false; }
  };

  // opened the first time the tab is shown
  const load = async (opt) => {
    Object.assign(S, opt);
    try { const d = await S.api('/api/admin/previews'); S.max = d.max; S.pages = {}; d.pages.forEach(p => { S.pages[p.page] = p; }); S.cur = S.cur || 'home'; paint(); }
    catch (x) { $('#admprevbody').innerHTML = '<p class="admerr" role="alert">' + S.esc(x.message) + '</p>'; }
  };
  window.DTPreviews = { html, load };
})();
