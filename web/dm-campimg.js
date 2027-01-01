// ── DM screen: the table's campaign picture (#536, Menno 1 Dec 2026; server: server/campaign_image.go, data model:
// server/pb_migrations/1765090000_table_pics.js) ─────────────────────────────────────────────────────────────────
// The DM or co-DM of the table showing puts up one picture for it. It shows as a banner at the top of the DM screen's
// header (banner()) and on the campaign card of everyone at the table (web/index.js drawCampaigns). The Settings tab's
// card (card()) has the one picture uploader (web/uploader.js, #294: pick, drag, paste, camera; it makes a big photo
// small first, the 'campaign' profile), Hang a picture / Hang a new one (opens its picker), Remove (asks first, in
// place) and the caller's own storage line (a co-DM's upload counts on the co-DM's storage). The server makes the
// picture again from scratch with no metadata.
// The card is drawn as text, again on every repaint; the uploader zone is one element kept here, put into the card's
// empty #dmcampzone right after each draw (so a pick on its way, its busy state and focus survive a repaint).
// Loaded before dm.js (like dm-foes.js), after uploader.js: window.DMCampImg.init(o) → {banner(), card(), load(), usage()},
// o: {pb, esc, secH, failText, table() (the table showing), root, repaint()}. Texts: src/text/home.json "dm.campimg".
(() => {
  window.DMCampImg = { init(o) {
    const S = { tid: '', known: false, rec: null, at: 0, renew: false, big: '', small: '', busy: false, ask: false, msg: '', bad: false, use: '', focus: null, reads: 0, asks: 0, early: null };
    const TOKEN_AGE = 120000;   // a file token lasts about 3 minutes: older than this, a new one before the picture is drawn again (as board.js fileTokenAt)
    const say = (t, bad) => { S.msg = t; S.bad = !!bad; o.repaint(); };
    // the upload itself: the server's error is thrown as it is (the uploader turns it into the player's message)
    async function send(blob){
      const t = o.table(); if (!t) return;
      const fd = new FormData(); fd.append('file', blob, 'campaign.jpg');
      S.busy = true; S.ask = false; o.repaint();
      try { return await o.pb.send('/api/board/map/campimg/' + encodeURIComponent(t.id), { method: 'POST', body: fd, requestKey: null }); }
      finally { S.busy = false; }
    }
    const zone = window.Uploader.zone({ profile: 'campaign', send, pb: o.pb, say, done: () => load().then(() => say('{{plain:home.dm.campimg.done}}')) });
    // after a draw: the zone back into the card, focus back where it was
    function mount(){
      const at = document.getElementById('dmcampzone'); if (!at || zone.parentNode === at) return;
      at.appendChild(zone);
      if (S.focus && zone.contains(S.focus)) S.focus.focus({ preventScroll: true });
      S.focus = null;
    }
    // the storage line: the caller's own numbers; also each time Settings shows (dm.js), since pictures are added in other
    // tabs too. Only the newest answer counts, and a failed read leaves the number (#1304)
    const usage = () => { const n = ++S.asks; return window.Uploader.usage(o.pb).then(u => { if (n !== S.asks || !u) return; S.use = u.text; o.repaint(); }); };
    const read = id => o.pb.collection('table_pics').getList(1, 1, { filter: o.pb.filter('table = {:t}', { t: id }), fields: 'id,collectionId,collectionName,file,small', requestKey: null }).then(l => l.items[0] || null);
    // #1327: asked beside the page's list of campaigns, so the first paint knows if there is a picture and keeps its room
    // (the cards dropped by 184 px when it came). load() goes on with this same read. A slow or failed one holds nothing up
    function peek(id){
      const p = read(id); S.early = { id, p };
      return Promise.race([p.then(r => { if (S.early && S.early.p === p) Object.assign(S, { tid: id, rec: r, known: !r }); }, () => {}), new Promise(go => setTimeout(go, 1000))]);
    }
    // the picture of the table showing (the records API: table_pics' rule lets its DM and the seated co-DM read it)
    async function load(){
      const t = o.table(), n = ++S.reads, e = t && S.early && S.early.id === t.id ? S.early.p : null; S.early = null;
      if (!e || S.tid !== t.id) { S.tid = t ? t.id : ''; S.known = false; S.rec = null; }
      S.big = S.small = ''; S.ask = false; S.msg = '';
      if (!t) return o.repaint();
      usage();
      try {
        const r = await (e || read(t.id)); if (n !== S.reads) return;   // only the newest read counts: a slow first one took a fresh upload's picture away again (#1213)
        S.rec = r || null; if (r) await urls();
      } catch (_) { /* the painting stays up: the rest of the screen still works */ }
      if (n === S.reads) S.known = true;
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
      if (!S.rec || !S.known || S.renew || Date.now() - S.at < TOKEN_AGE) return;
      S.renew = true; setTimeout(() => urls().then(o.repaint, () => {}).finally(() => { S.renew = false; }));
    }
    async function remove(){
      const t = o.table(); if (!t || S.busy) return;
      S.busy = true; S.msg = ''; S.bad = false; S.ask = false; o.repaint();
      try { await o.pb.send('/api/board/map/campimg/' + encodeURIComponent(t.id), { method: 'DELETE', requestKey: null });
        S.busy = false; await load(); S.msg = '{{plain:home.dm.campimg.removed}}'; return o.repaint(); }
      catch (e) { S.msg = o.failText(e); S.bad = true; }
      S.busy = false; o.repaint();
    }
    // the banner on the header: decorative (the table's name is right under it)
    // (a picture that is still on its way: its room, empty; o.had: the list of campaigns showed one, #1327)
    const mine = () => S.tid === (o.table() || {}).id;
    const banner = () => !(S.known && mine()) && !(S.big && mine()) && (mine() && S.rec || o.had((o.table() || {}).id)) ? '<div class="campban dmban"></div>' : (keepFresh(), S.big && mine()) ? '<div class="campban dmban"><img src="' + o.esc(S.big) + '" alt="" decoding="async"></div>'
      : '<div class="campban dmban artban' + (S.known && mine() ? ' ' + window.artBanner(o.table()) : '') + '"></div>';   // no picture of their own: a painting (#1215); an empty strip while that isn't known yet, so nothing jumps
    function card(){
      const has = !!S.big, b = S.busy ? ' disabled aria-busy="true"' : '';
      if (zone.contains(document.activeElement)) S.focus = document.activeElement;
      queueMicrotask(mount);   // right after this text is in the page
      const acts = S.ask
        ? '<p class="small" id="dmcampq">{{home.dm.campimg.removeSure}}</p><div class="row saverow" role="group" aria-labelledby="dmcampq"><button type="button" class="btn" id="dmcampno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmcampyes"' + b + '>{{home.dm.campimg.remove}}</button></div>'
        : '<div class="row saverow">' + (has ? '<button type="button" class="btn quiet" id="dmcampdel"' + b + '>{{home.dm.campimg.remove}}</button>' : '')
          + '<button type="button" class="btn primary" id="dmcampup"' + b + '>' + (has ? '{{home.dm.campimg.replace}}' : '{{home.dm.campimg.upload}}') + '</button></div>';
      return '<section class="card dmcampimg" id="dmcampimg">' + o.secH('🖼️', '{{home.dm.campimg.title}}') + '<p class="small muted">{{home.dm.campimg.text}}</p>'
        + (has ? '<div class="campban dmcampprev"><img src="' + o.esc(S.small) + '" alt="{{attr:home.dm.campimg.preview}}" decoding="async"></div>' : '')
        + '<div id="dmcampzone"></div>' + (S.use ? '<p class="small muted" id="dmcampuse">' + o.esc(S.use) + '</p>' : '') + acts
        + (S.msg ? '<p class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + o.esc(S.msg) + '</p>' : '') + '</section>';
    }
    o.root.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.id === 'dmcampup') zone.pick();
      else if (b.id === 'dmcampdel') { S.ask = true; S.msg = ''; o.repaint(); const n = document.getElementById('dmcampno'); if (n) n.focus(); }
      else if (b.id === 'dmcampno') { S.ask = false; o.repaint(); const n = document.getElementById('dmcampdel'); if (n) n.focus(); }
      else if (b.id === 'dmcampyes') remove();
    });
    return { banner, card, load, usage, peek };
  } };
})();
