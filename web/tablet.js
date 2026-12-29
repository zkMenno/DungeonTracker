// ── The table's shared screen (/tablet; /screen redirects here) ─────────────────────────────────────
// Map mode job 4 (#240; spec: the project doc claude/map-mode-spec.md, decision 4). A tablet or PC on the table, with
// no account, opens one table's board: the DM's screen shows a QR (it opens /tablet#ABCDEFGH) and the 8-letter code
//   as "ABCD EFGH" (#320; typed with or without the space; an older 6-letter one still works until it runs out).
//   1. The code from the address (#…), or typed here. POST /api/board/join {code} → a tablet session for that table
//      (12 h at most; the DM can end it), kept as this device's sign-in, then on to /board/<table> (the board page).
//   2. Someone already signed in on this device as a player: the screen says so first, because the tablet session
//      takes the place of their sign-in here (their sheet stays on the server, and their own phone is untouched).
//   3. A tablet session that's still live: straight on to its board. One that ended or ran out comes back from the board
//      with ?ended (web/board.js screenOut, #1186) and is told so here.
//   4. Since #292 the right code alone isn't enough: the screen waits ("Waiting to be let in") and asks every 2 seconds
//      (POST /api/board/join/wait with the ticket the join gave it, kept only in this page) until whoever showed the
//      code, the DM or the co-DM taps Allow on their phone; then it gets its session. Denied, or 10 minutes gone: back
//      to the code, with the server's message. A spectator link (for a stream) opens the board as a spectator.
// Wrong codes: the server's message (slowed after 5 wrong tries, refused after 10 in 15 minutes per address). The code is
// taken out of the address as soon as it's read, so it isn't left in the history or a bookmark.
(() => {
  const pb = new PocketBase(location.origin);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const box = $('#tablet');
  const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const clean = s => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
  const whole = c => c.length === 8 || c.length === 6;   // 6: a link made before the 8-letter codes (#320)
  const st = { code: '', msg: '', busy: false, player: false, wait: '', waitAt: 0 };
  const rec = pb.authStore.record;
  const NOBODY = { Authorization: '' };   // asked as nobody: the server lets a live screen's session open only its board (server/board_maps.go tabletGate)
  // a live tablet session: back to its board, unless a new code was scanned: that goes first (#1186: the session may have
  // been ended by the DM, which only the board finds out; it comes back here with ?ended then, its session forgotten)
  const guest = !!(pb.authStore.isValid && rec && rec.collectionName === 'board_guests' && rec.table);
  if (guest && location.hash.length < 2) { location.replace('/board/' + encodeURIComponent(rec.table)); return; }
  st.player = !!(pb.authStore.isValid && rec && rec.collectionName === 'users');
  try { st.code = clean(decodeURIComponent(location.hash.slice(1))); } catch (_) { st.code = clean(location.hash.slice(1)); }   // a stray % in the address
  if (/[?&]ended\b/.test(location.search)) st.msg = '{{plain:server.boardLink.screenEnded}}';
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);

  function paint(){
    if (st.wait) {
      box.innerHTML = '<section class="card"><h1 class="sech"><span class="emo" aria-hidden="true">⏳</span>{{server.boardLink.waitTitle}}</h1>'
        + '<p class="small muted" role="status">{{server.boardLink.waitText}}</p><div class="row saverow"><button type="button" class="btn" id="tbback">{{server.boardLink.waitCancel}}</button></div></section>';
      return;
    }
    const ok = whole(st.code) && Array.from(st.code).every(c => ABC.indexOf(c) >= 0);
    box.innerHTML = '<section class="card"><h1 class="sech"><span class="emo" aria-hidden="true">🗺️</span>{{server.boardLink.tabletTitle}}</h1>'
      + '<p class="small muted">{{server.boardLink.tabletText}}</p>'
      + '<label class="dmfield"><span class="small muted">{{server.boardLink.codeLabel}}</span>'
      + '<input id="tbcode" class="codein" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="11" value="' + esc(st.code) + '" aria-describedby="tbmsg"></label>'
      + (st.player ? '<p class="small">{{server.boardLink.playerHere}}</p>' : '')
      + '<p class="small dmmsg' + (st.msg ? ' bad' : '') + '" id="tbmsg" role="status">' + esc(st.msg) + '</p>'
      + '<div class="row saverow"><a class="btn" href="/">{{server.boardLink.tabletHome}}</a><button type="button" class="btn primary" id="tbgo"' + (ok && !st.busy ? '' : ' disabled') + '>' + (st.busy ? '{{server.boardLink.opening}}' : '{{server.boardLink.open}}') + '</button></div></section>';
  }
  async function go(){
    if (st.busy || !whole(st.code)) return;
    st.busy = true; st.msg = ''; paint();
    try {
      const r = await pb.send('/api/board/join', { method: 'POST', body: { code: st.code }, requestKey: null, headers: NOBODY });
      if (r.token) { inside(r); return; }   // (a server from before #292)
      st.wait = String(r.wait || ''); st.waitAt = Date.now(); st.busy = false; paint(); poll();
      return;
    } catch (e) {
      // the code of the map it is on, scanned once more: used up, and the session is still good (an ended one comes back here)
      if (guest && e && e.response && e.response.message === '{{plain:server.boardLink.full}}') { location.replace('/board/' + encodeURIComponent(rec.table)); return; }
      st.msg = (navigator.onLine && e && e.response && e.response.message) || '{{plain:server.boardLink.offline}}';
    }
    st.busy = false; paint();
    const i = $('#tbcode'); if (i) { i.focus(); i.select(); }
  }
  function inside(r){
    if (window.knownAccounts) window.knownAccounts.forget();   // shared board tablet: forget any remembered player sign-ins (#876)
    pb.authStore.save(r.token, Object.assign({ collectionName: 'board_guests' }, r.record || {}, { table: r.table, kind: r.kind || '' }));
    location.replace('/board/' + encodeURIComponent(r.table));
  }
  // asks every 2 s while waiting for Allow; a network hiccup just asks again. Not while the page is hidden (it asks
  // again as it comes back), and not past the wait's 10 minutes (#394: it asked every 2 s for ever): then back to
  // the code with the server's own words for a wait that ran out
  const WAIT_MS = 10 * 60000 + 30000;
  async function poll(){
    const w = st.wait; if (!w) return;
    if (Date.now() - st.waitAt > WAIT_MS) { st.wait = ''; st.msg = '{{plain:server.boardLink.denied}}'; paint(); return; }
    if (document.hidden) { addEventListener('visibilitychange', function back(){ if (document.hidden) return; removeEventListener('visibilitychange', back); poll(); }); return; }
    try {
      const r = await pb.send('/api/board/join/wait', { method: 'POST', body: { wait: w }, requestKey: null, headers: NOBODY });
      if (st.wait !== w) return;
      if (r.token) { st.wait = ''; inside(r); return; }
    } catch (e) {
      if (st.wait !== w) return;
      if (e && e.status === 400) { st.wait = ''; st.msg = (e.response && e.response.message) || '{{plain:server.boardLink.denied}}'; paint(); return; }
    }
    setTimeout(poll, 2000);
  }
  box.addEventListener('input', e => { if (e.target.id !== 'tbcode') return;
    st.code = clean(e.target.value); st.msg = ''; const b = $('#tbgo'); if (b) b.disabled = !whole(st.code) || st.busy; });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'tbcode') { e.preventDefault(); go(); } });
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'tbgo' && !b.disabled) go();
    if (b.id === 'tbback') { st.wait = ''; paint(); const i = $('#tbcode'); if (i) i.focus(); } });
  paint();
  // from the QR, with nobody else signed in here: straight in
  if (whole(st.code) && !st.player) go(); else { const i = $('#tbcode'); if (i) i.focus(); }
})();
