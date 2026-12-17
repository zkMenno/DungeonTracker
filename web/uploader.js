// ── One uploader for pictures (#294) ──────────────────────────────────────────────────────────────────────────
// What it does: one drop zone every picture upload uses (Menno, 19 Nov: "drag, paste, pick, camera, and it shrinks
// pictures by itself"). Ways in: Choose a picture, drag and drop, paste (Ctrl/Cmd+V, only while focus is in the zone
// or its "Paste here" box, never in a text field), and "Take a photo" on touch devices. It refuses before anything is
// sent: not a picture, a picture this browser can't read (HEIC on most browsers), over 50 MB, or offline (nothing
// is queued). It shrinks the picture for its use, hands it to the caller's own send, and turns a failed request into
// a plain message (offline, or storage full with the player's own quota). One upload at a time per zone.
// Why: each upload dialog had its own picker and checks, and a 12 MP phone photo went up whole. Shrinking in the
// browser saves the player's data plan and the storage they pay with; the server still re-encodes every picture
// (which strips all metadata) and checks the quota in its own transaction (two tabs at once).
// API (window.Uploader):
//   zone({ profile, send, pb, say, done }) → the zone element (a div.upzone), to put in a dialog or card.
//     profile: 'portrait' (the middle square, 1024 px JPEG, by web/sheet-boot.js shrinkPortrait), 'campaign' (at most
//       1600 px, JPEG under 3 MB) or 'npc' (at most 1024 px, PNG kept see-through, for DMFoes.framedPic).
//     send(blob) → Promise: the caller's upload of the shrunk picture; throw its PocketBase error as it is.
//     pb: the page's PocketBase client (for the storage-full message). say(text, bad): where messages go (default:
//       the zone's own line; '' clears). done(result): after send resolves. el.pick() opens the file picker.
//   usage(pb) → Promise<{used, quota, text} | null>   GET /api/storage: "Storage: 12 MB of 200 MB used".
//   size(bytes) → "12 MB" (or "1.5 GB").   shrink(file, profile) → Promise<Blob> (throws an Error with the message).
// Loaded on first use (a dynamic file in tools/build.js). Styles: src/theme.css (.upzone). Texts: src/text/common.json
// "upload". Tests: tools/test/web/e2e-uploader.js (its own page), tools/test/web/storagetest.py (the route).
(function () {
  'use strict';
  const MAX = 50 << 20;   // a 48 MP photo decodes to ~190 MB: refuse bigger files before the browser tries (spec risk)
  const IMG = /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i, HEIC = /\.hei[cf]$/i;
  const upErr = text => Object.assign(new Error(text), { up: true });
  const size = b => b >= 1 << 30 ? (Math.round(b / (1 << 30) * 10) / 10) + ' GB' : Math.round(b / (1 << 20)) + ' MB';

  // what's wrong with this file before reading it ('' when nothing)
  function refuse(f) {
    if (!f) return '';
    const heic = /^image\/hei[cf]/.test(f.type) || HEIC.test(f.name || '');
    if (!heic && !/^image\//.test(f.type) && !(f.type === '' && IMG.test(f.name || ''))) return '{{plain:common.upload.notPicture}}';
    if (f.size > MAX) return '{{plain:common.upload.tooBig}}';
    if (!navigator.onLine) return '{{plain:common.upload.offline}}';
    return '';
  }

  const blobOf = (c, type, q) => new Promise(res => c.toBlob(res, type, q));
  // shortcut: decodes at full size (createImageBitmap can't resize before it knows the size); the 50 MB cap keeps
  // phones alive. Upgrade to resizeWidth/Height once a player's phone runs out of memory on a big photo.
  async function shrink(file, profile) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (_) { throw upErr('{{plain:common.upload.unreadable}}'); }
    const w = bmp.width, h = bmp.height;
    if (profile === 'portrait') { bmp.close(); return window.shrinkPortrait(file); }   // item pictures use it too (#637)
    const long = profile === 'npc' ? 1024 : 1600, k = Math.min(1, long / Math.max(w, h));
    if (profile === 'npc' && k === 1) { bmp.close(); return file; }   // small enough: as it is (framedPic makes the token)
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'), png = profile === 'npc' && /png|webp|gif/.test(file.type);
    if (!png) { g.fillStyle = '#eee4cf'; g.fillRect(0, 0, c.width, c.height); }   // the server's parchment under see-through parts
    g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    if (png) return await blobOf(c, 'image/png') || file;
    for (let q = .88; q > .3; q -= .15) { const b = await blobOf(c, 'image/jpeg', q); if (b && b.size < 3 << 20) return b; }
    throw upErr('{{plain:common.upload.tooBig}}');
  }

  // a failed send → the player's message: offline, storage full (their own quota), or the server's own words
  async function why(e, pb, bytes) {
    if (e && e.up) return e.message;
    const st = e && e.status;
    if (!st || !navigator.onLine) return '{{plain:common.upload.offline}}';   // a request that never arrived
    if (st === 400 && pb) { const u = await usage(pb); if (u && u.used + bytes > u.quota) return `{{plain:common.upload.full quota=${size(u.quota)}}}`; }
    return (e.response && e.response.message) || e.message || '{{plain:common.upload.failed}}';
  }

  async function usage(pb) {
    try {
      const s = await pb.send('/api/storage', { requestKey: null }), used = +s.used || 0, quota = +s.quota || 0;
      return { used, quota, text: `{{plain:common.upload.usage used=${size(used)} quota=${size(quota)}}}` };
    } catch (_) { return null; }
  }

  function zone(o) {
    const el = document.createElement('div'), touch = matchMedia('(pointer: coarse)').matches;
    el.className = 'upzone'; el.tabIndex = 0; el.setAttribute('aria-label', '{{attr:common.upload.zone}}');
    el.innerHTML = '<p class="small muted uphint">{{common.upload.drop}}</p><div class="row uprow">'
      + (touch ? '<button class="btn" type="button" data-up="photo">{{common.upload.photo}}</button>' : '')
      + '<button class="btn" type="button" data-up="pick">{{common.upload.choose}}</button></div>'
      + '<div class="uppaste" contenteditable="true" role="textbox" aria-label="{{attr:common.upload.pasteHere}}" data-ph="{{attr:common.upload.pasteHere}}"></div>'
      + '<p class="small upmsg" role="status" aria-live="polite"></p>'
      + '<input type="file" accept="image/*" hidden data-in="pick">' + (touch ? '<input type="file" accept="image/*" capture="environment" hidden data-in="photo">' : '');
    const line = el.querySelector('.upmsg'), box = el.querySelector('.uppaste');
    const say = o.say || ((t, bad) => { line.textContent = t; line.classList.toggle('bad', !!bad); });
    let busy = false;
    async function take(f) {
      if (busy || !f) return;   // one at a time: a second pick, drop or paste while one is on its way is ignored
      const no = refuse(f); if (no) { say(no, true); return; }
      busy = true; el.setAttribute('aria-busy', 'true'); el.querySelectorAll('button').forEach(b => { b.disabled = true; });
      let blob = null;
      try {
        say('{{plain:common.upload.working}}');
        blob = await shrink(f, o.profile);
        const r = await o.send(blob); say(''); if (o.done) o.done(r);
      } catch (e) { say(await why(e, o.pb, blob ? blob.size : f.size), true); }
      finally { busy = false; el.removeAttribute('aria-busy'); el.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
    }
    el.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => { if (!busy) el.querySelector('[data-in="' + b.dataset.up + '"]').click(); }; });
    el.querySelectorAll('input[type=file]').forEach(i => { i.onchange = () => { const f = i.files[0]; i.value = ''; take(f); }; });
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); take(e.dataTransfer && e.dataTransfer.files[0]); });
    // paste: only in the zone or its box (the listener is on the zone, so a text field elsewhere never reaches it)
    el.addEventListener('paste', e => {
      const f = [...((e.clipboardData && e.clipboardData.files) || [])].find(x => x.type.startsWith('image/'));
      if (f || e.target === box) e.preventDefault();   // text pasted into the box doesn't land there
      take(f);
    });
    box.addEventListener('input', () => { box.textContent = ''; });   // a phone's paste menu can drop markup in
    el.pick = () => { if (!busy) el.querySelector('[data-in="pick"]').click(); };
    return el;
  }

  window.Uploader = { zone, usage, size, shrink };
})();
