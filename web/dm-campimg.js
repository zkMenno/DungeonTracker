// ── DM screen: the table's campaign picture (#536, Menno 1 Dec 2026; server: server/campaign_image.go, data model:
// server/pb_migrations/1765080000_table_pics.js) ─────────────────────────────────────────────────────────────────
// The DM or co-DM of the table showing puts up one picture for it. It shows as a banner at the top of the DM screen's
// header (banner()) and on the campaign card of everyone at the table (web/index.js drawCampaigns). The Settings tab's
// card (card()) has Hang a picture / Hang a new one and Remove (which asks first, in place). A big photo is made small
// here before it's sent (at most 1600 px on its long side, as the server keeps it): a 12 MP phone photo would be over
// the server's 8 MP limit otherwise. The server makes it again from scratch with no metadata.
// Loaded before dm.js (like dm-journal.js): window.DMCampImg.init(o) → {banner(), card(), load()}, o: {pb, esc, secH,
// failText, table() (the table showing), root, repaint()}. Texts: src/text/home.json "dm.campimg".
(() => {
  window.DMCampImg = { init(o) {
    const S = { tid: '', rec: null, at: 0, renew: false, big: '', small: '', busy: false, ask: false, msg: '', bad: false };
    const TOKEN_AGE = 120000;   // a file token lasts about 3 minutes: older than this, a new one before the picture is drawn again (as board.js fileTokenAt)
    const MAX = 10 * 1024 * 1024, EDGE = 1600;
    // the picture of the table showing (the records API: table_pics' rule lets its DM and the seated co-DM read it)
    async function load(){
      const t = o.table(); S.tid = t ? t.id : ''; S.rec = null; S.big = S.small = ''; S.ask = false; S.msg = '';
      if (!t) return o.repaint();
      try {
        const l = await o.pb.collection('table_pics').getList(1, 1, { filter: o.pb.filter('table = {:t}', { t: t.id }), fields: 'id,collectionId,collectionName,file,small', requestKey: null });
        const r = l.items[0]; if (S.tid !== t.id) return;
        S.rec = r || null; if (r) await urls();
      } catch (_) { /* no banner: the rest of the screen still works */ }
      o.repaint();
    }
    // the two addresses with a new file token
    async function urls(){
      const r = S.rec, tok = await o.pb.files.getToken({ requestKey: null });
      if (r !== S.rec) return;
      S.big = o.pb.files.getURL(r, r.file, { token: tok }); S.small = o.pb.files.getURL(r, r.small, { token: tok }); S.at = Date.now();
    }
    // drawn again with a token that is getting old (a picture no longer in the browser's cache would fail): a new one,
    // then drawn once more
    function keepFresh(){
      if (!S.rec || S.renew || Date.now() - S.at < TOKEN_AGE) return;
      S.renew = true; setTimeout(() => urls().then(o.repaint, () => {}).finally(() => { S.renew = false; }));
    }
    // a big photo made small (JPEG at most EDGE px), upright as the browser shows it; the file as it is when it can't be
    async function shrink(file){
      try {
        const bmp = await createImageBitmap(file), k = Math.min(1, EDGE / Math.max(bmp.width, bmp.height));
        if (k === 1 && file.size <= MAX && /^image\/(jpeg|png|webp)$/.test(file.type)) { bmp.close(); return file; }
        const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
        return (await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9))) || file;
      } catch (_) { return file; }
    }
    async function call(method, body){
      const t = o.table(); if (!t || S.busy) return;
      S.busy = true; S.msg = ''; S.bad = false; S.ask = false; o.repaint();
      try { await o.pb.send('/api/board/map/campimg/' + encodeURIComponent(t.id), { method, body, requestKey: null });
        S.busy = false; await load(); S.msg = method === 'DELETE' ? '{{plain:home.dm.campimg.removed}}' : '{{plain:home.dm.campimg.done}}'; return o.repaint(); }
      catch (e) { S.msg = o.failText(e); S.bad = true; }
      S.busy = false; o.repaint();
    }
    async function upload(file){
      if (!file) return;
      const blob = await shrink(file);
      if (blob.size > MAX) { S.msg = '{{plain:home.dm.campimg.tooBig}}'; S.bad = true; return o.repaint(); }
      const fd = new FormData(); fd.append('file', blob, 'campaign.jpg');
      return call('POST', fd);
    }
    // the banner on the header: decorative (the table's name is right under it)
    const banner = () => (keepFresh(), S.big && S.tid === (o.table() || {}).id) ? '<div class="campban dmban"><img src="' + o.esc(S.big) + '" alt="" decoding="async"></div>' : '';
    function card(){
      const has = !!S.big, b = S.busy ? ' disabled aria-busy="true"' : '';
      const acts = S.ask
        ? '<p class="small" id="dmcampq">{{home.dm.campimg.removeSure}}</p><div class="row saverow" role="group" aria-labelledby="dmcampq"><button type="button" class="btn" id="dmcampno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmcampyes"' + b + '>{{home.dm.campimg.remove}}</button></div>'
        : '<div class="row saverow">' + (has ? '<button type="button" class="btn quiet" id="dmcampdel"' + b + '>{{home.dm.campimg.remove}}</button>' : '')
          + '<button type="button" class="btn primary" id="dmcampup"' + b + '>' + (has ? '{{home.dm.campimg.replace}}' : '{{home.dm.campimg.upload}}') + '</button></div>';
      return '<section class="card dmcampimg" id="dmcampimg">' + o.secH('🖼️', '{{home.dm.campimg.title}}') + '<p class="small muted">{{home.dm.campimg.text}}</p>'
        + (has ? '<div class="campban dmcampprev"><img src="' + o.esc(S.small) + '" alt="{{attr:home.dm.campimg.preview}}" decoding="async"></div>' : '')
        + '<input type="file" id="dmcampfile" accept="image/jpeg,image/png,image/webp" hidden>' + acts
        + (S.msg ? '<p class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + o.esc(S.msg) + '</p>' : '') + '</section>';
    }
    o.root.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.id === 'dmcampup') { const f = document.getElementById('dmcampfile'); if (f) { f.value = ''; f.click(); } }
      else if (b.id === 'dmcampdel') { S.ask = true; S.msg = ''; o.repaint(); const n = document.getElementById('dmcampno'); if (n) n.focus(); }
      else if (b.id === 'dmcampno') { S.ask = false; o.repaint(); const n = document.getElementById('dmcampdel'); if (n) n.focus(); }
      else if (b.id === 'dmcampyes') call('DELETE');
    });
    o.root.addEventListener('change', e => { if (e.target.id === 'dmcampfile') upload(e.target.files && e.target.files[0]); });
    return { banner, card, load };
  } };
})();
