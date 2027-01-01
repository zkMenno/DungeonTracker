// ── Map mode roles: co-DM, central screen, spectator (#292) ─────────────────────────────────────────────────────────
// The roles table is decided (the project doc claude/map-mode-parity.md, "Roles", Menno 19 Nov 16:47); the server
// holds every rule (server/pb_hooks/board_hooks.js dmLike and access, board.pb.js, table.pb.js /api/tables/codm,
// server/board_maps.go tabletGate, server/realtime_guard.go). This file is only the page's side, used by web/board.js
// and web/dm.js:
//   • watch(o): the "A screen wants to join" cards. A screen that typed a board link's code waits until someone taps
//     Allow (web/tablet.js), so the link's host, the DM and the co-DM get a card with Allow and Deny. It asks
//     POST /api/board/link/status every 3 s, and only while one of the asker's links made in the last 15 minutes has no
//     screen in yet, or a screen is waiting (a wait lasts 10 minutes), so an idle board asks nothing.
//   • kindHtml / linksHtml / codmHtml: the parts of the board's 📺 panel: which kind of link to open (the DM and co-DM:
//     a central screen or a spectator board for a stream), the asker's links with their screen, one End each (one
//     screen a link, ended one by one), and the DM's co-DM pick (a seated player, or nobody).
//   • The board link's shared parts (#525: they were copied in web/board.js and web/dm.js and drifted): linkState
//     (a status answer onto the page's link state), qrLib and qrSvg (web/qrcode.js fetched once), and hhmm, one
//     24-hour HH:MM for every time on both pages (Menno: no AM/PM, whatever the browser's language).
//   • spectator(): a spectator board (a board link of kind "spectator", opened by the DM or co-DM) has no controls at
//     all and a clean layout for OBS. Its background: ?bg=green, blue, magenta or transparent in the address (or the
//     B key, which steps through them); the board's own colour otherwise. The server gives it the players' view only.
(() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const hhmm = at => { const d = new Date(+at); return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const SPECTATOR = 'spectator';

  // ── The Allow cards ───────────────────────────────────────────────────────────────────────────────────────────
  // o: {api(path, body), table(): the table id, el: where the cards go, errText(e), toast(text, kind), onStatus(r)}
  function watch(o) {
    let r = null, timer = 0, busy = false, drawn = '';
    const own = () => (r && Array.isArray(r.links)) ? r.links : [];
    const waiting = () => own().reduce((a, l) => a.concat((l.waiting || []).map(w => ({ id: w.id, kind: l.kind }))), [])
      .concat((r && Array.isArray(r.waiting) ? r.waiting : []).map(w => ({ id: w.id, kind: w.kind })));
    // a link made in the last 15 minutes with no screen in yet (a link lasts 12 h: its making is 12 h before its end)
    const fresh = l => !l.tablets && Date.parse(l.expires) - 12 * 3600000 > Date.now() - 15 * 60000;
    const needs = () => own().some(fresh) || waiting().length > 0;
    function paint() {
      // drawn again only when who waits changes (#1326): every 3 s it blinked, and a press at that moment was lost
      const w = waiting(), who = JSON.stringify(w);
      if (who === drawn) { o.el.querySelectorAll('button').forEach(b => { b.disabled = busy; }); return; }
      drawn = who; o.el.hidden = !w.length;
      o.el.innerHTML = w.map(x => '<div class="brcard" role="alertdialog" aria-labelledby="brq' + esc(x.id) + '">'
        + '<p id="brq' + esc(x.id) + '"><b><span aria-hidden="true">' + (x.kind === SPECTATOR ? '🎥' : '📺') + '</span> '
        + (x.kind === SPECTATOR ? '{{board.roles.askSpectator}}' : '{{board.roles.askScreen}}') + '</b></p>'
        + '<p class="small">{{board.roles.askText}}</p>'
        + '<div class="brbtns"><button type="button" class="btn" data-brdeny="' + esc(x.id) + '"' + (busy ? ' disabled' : '') + '>{{board.roles.deny}}</button>'
        + '<button type="button" class="btn primary" data-brallow="' + esc(x.id) + '"' + (busy ? ' disabled' : '') + '>{{board.roles.allow}}</button></div></div>').join('');
    }
    async function tick() {
      clearTimeout(timer); timer = 0;
      const tid = o.table(); if (!tid) return;
      try { r = await o.api('/api/board/link/status', { table: tid }); } catch (_) { /* asked again below while it matters */ }
      paint();
      if (o.onStatus && r) o.onStatus(r);
      if (needs() && !document.hidden) timer = setTimeout(tick, 3000);
    }
    o.el.addEventListener('click', async e => {
      const b = e.target.closest('button[data-brallow],button[data-brdeny]'); if (!b || busy) return;
      const ok = !!b.dataset.brallow, id = b.dataset.brallow || b.dataset.brdeny;
      busy = true; paint();
      try { await o.api('/api/board/link/allow', { table: o.table(), screen: id, ok }); if (o.toast) o.toast(ok ? '{{plain:board.roles.allowed}}' : '{{plain:board.roles.denied}}'); }
      catch (err) { if (o.toast) o.toast(o.errText ? o.errText(err) : '{{plain:board.roles.gone}}', 'bad'); }
      busy = false; tick();
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && needs()) tick(); });
    return { kick: tick, status: () => r, stop: () => { clearTimeout(timer); timer = 0; } };
  }

  // ── The 📺 panel's parts ──────────────────────────────────────────────────────────────────────────────────────
  // which kind of link to open next: the DM and co-DM only (a player opens a central screen)
  const kindHtml = (dmLike, kind) => !dmLike ? '' : '<div class="brkind" role="radiogroup" aria-label="{{attr:board.roles.kindLabel}}">'
    + '<button type="button" class="btn' + (kind !== SPECTATOR ? ' on' : '') + '" role="radio" aria-checked="' + (kind !== SPECTATOR) + '" data-act="linkkind" data-kind="">📺 {{board.roles.kindScreen}}</button>'
    + '<button type="button" class="btn' + (kind === SPECTATOR ? ' on' : '') + '" role="radio" aria-checked="' + (kind === SPECTATOR) + '" data-act="linkkind" data-kind="spectator">🎥 {{board.roles.kindSpectator}}</button></div>'
    + '<p class="small muted bhow">' + (kind === SPECTATOR ? '{{board.roles.kindSpectatorText}}' : '{{board.roles.kindScreenText}}') + '</p>';
  // the asker's links that have their screen in (the newest one, whose code is up, is the panel's own)
  function linksHtml(r) {
    const in_ = (r && Array.isArray(r.links) ? r.links : []).filter(l => l.tablets > 0);
    if (!in_.length) return '';
    return '<h3 class="brh">{{board.roles.screensIn}}</h3><ul class="brlist">' + in_.map(l => '<li><span>'
      + esc((l.kind === SPECTATOR ? '{{plain:board.roles.oneSpectator}}' : '{{plain:board.roles.oneScreen}}') + ' ' + '{{plain:board.roles.until time=' + hhmm(Date.parse(l.expires)) + '}}')
      + '</span><button type="button" class="btn danger" data-act="linkendone" data-link="' + esc(l.id) + '">{{board.roles.endOne}}</button></li>').join('') + '</ul>';
  }
  // the DM's co-DM pick: members [{character, name, co}] (GET /api/tables); never shown to the co-DM itself
  function codmHtml(members, busy) {
    const list = (members || []).filter(m => m && m.character);
    if (!list.length) return '';
    const cur = list.find(m => m.co);
    return '<h3 class="brh">{{board.roles.codmTitle}}</h3><p class="small muted bhow">{{board.roles.codmText}}</p>'
      + '<label class="brpick"><span class="small">{{board.roles.codmLabel}}</span><select id="brcodm"' + (busy ? ' disabled' : '') + '><option value="">{{board.roles.codmNone}}</option>'
      + list.map(m => '<option value="' + esc(m.character) + '"' + (m.co ? ' selected' : '') + '>' + esc(m.name || '?') + '</option>').join('') + '</select></label>'
      + (cur ? '<p class="small">' + esc('{{plain:board.roles.codmNow who=' + (cur.name || '?') + '}}') + '</p>' : '');
  }

  // ── The board link's shared parts ─────────────────────────────────────────────────────────────────────────────
  // L: the page's link state {on, code, until, screens}; r: POST /api/board/link/status's answer. The code shown goes
  // once a screen is in or the link ended.
  function linkState(L, r) { L.on = !!r.active; L.until = r.expires || L.until; L.screens = +r.tablets || 0; if (!L.on || L.screens) L.code = ''; }
  let qrLoad = null;   // web/qrcode.js, fetched the first time a code is shown
  const qrLib = () => qrLoad || (qrLoad = new Promise((ok, no) => { if (window.qrcode) return ok(); const sc = document.createElement('script'); sc.src = '/qrcode.js'; sc.onload = ok; sc.onerror = () => { qrLoad = null; no(); }; document.head.appendChild(sc); }));
  // cell: 5 the board's tablet link, 6 the Join QR (#287) and the DM screen; fixed: drawn at its own size (the DM
  // screen), else it fills its box (the board's panels)
  const qrSvg = (text, cell, fixed) => { try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell || 5, margin: 2, scalable: !fixed }); } catch (_) { return ''; } };

  // ── The spectator board ───────────────────────────────────────────────────────────────────────────────────────
  const BGS = ['', 'green', 'blue', 'magenta', 'transparent'];
  function spectator() {
    const b = document.body;
    b.classList.add('bspec');
    let i = 0;
    try { const q = new URLSearchParams(location.search).get('bg'); i = Math.max(0, BGS.indexOf(String(q || '').toLowerCase())); } catch (_) {}
    const set = () => { BGS.forEach(x => x && b.classList.remove('bspec-' + x)); if (BGS[i]) b.classList.add('bspec-' + BGS[i]); };
    set();
    // B steps through the backgrounds (no button: a stream shows no controls); nothing else answers a key here
    document.addEventListener('keydown', e => {
      if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey) { i = (i + 1) % BGS.length; set(); }
    }, true);
  }
  const isSpectatorRec = rec => !!(rec && rec.collectionName === 'board_guests' && rec.kind === SPECTATOR);

  window.BoardRoles = { watch, kindHtml, linksHtml, codmHtml, spectator, isSpectatorRec, SPECTATOR, linkState, qrLib, qrSvg, hhmm };
})();
