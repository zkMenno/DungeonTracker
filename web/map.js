// ── Joining a table: /map, /map?code=<code> (the Join QR) and /map/<code> (typed) ─────────────────────────────────
// #287 (Menno, 19 Nov; decisions in comments on #266): a player scans the Join QR on the board or the DM screen, or
// types the table code, and lands on that table's board (/board/<table>) with the right character, in seconds.
//   1. Signed out: off to the app's own sign-in (/?next=, every option it offers: Google, Apple, Discord, the email
//      code, the password), which comes back here with the code. The code never signs anyone in by itself.
//   2. POST /api/tables/join {code} finds the table (server/pb_hooks/table.pb.js): already at it (a character seated,
//      or its DM) → straight to the board. Otherwise the characters that may sit there: a code table takes any of
//      yours, a campaign table only those in its D&D Beyond campaign. Exactly one → it sits down at once; several →
//      pick one (at a campaign table, one not verified on D&D Beyond yet says so); none → a plain message with a
//      way to add one.
//   3. POST /api/tables/join {code, character} seats it, then on to the board.
// The code: a code table's ("TBL-7KQ3MX2A", typed any way) or a campaign table's id (their QR carries it: campaign
// tables have no code). A shared tablet signed in with a board link (#240) is told to use a player's own phone.
// Texts: src/text/server.json → join.* (and boardLink.offline). Page: tools/build.js (map.html).
(() => {
  'use strict';
  const pb = new PocketBase(location.origin);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const box = $('#join');
  // a campaign table's id as it is (lower case, 15 letters and digits); anything else read as a table code
  const tidy = s => { s = String(s || '').trim(); if (/^[a-z0-9]{15}$/.test(s)) return s;
    const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^TBL/, ''); return /^[A-Z0-9]{8}$/.test(c) ? 'TBL-' + c : ''; };
  let fromAddr = new URLSearchParams(location.search).get('code') || '';
  if (!fromAddr) { const m = location.pathname.match(/^\/map\/([A-Za-z0-9-]{1,20})\/?$/); if (m) fromAddr = m[1]; }
  const st = { phase: 'box', code: tidy(fromAddr) || String(fromAddr).slice(0, 20), msg: '', table: null, pick: [] };
  const signIn = code => { location.href = '/?next=' + encodeURIComponent('/map' + (code ? '?code=' + encodeURIComponent(code) : '')); };
  const errText = e => (e && e.status === 0) || !navigator.onLine ? '{{plain:server.boardLink.offline}}'
    : (e && e.response && e.response.message) || '{{plain:server.boardLink.offline}}';

  function paint() {
    const card = inner => '<section class="card">' + inner + '</section>';
    const msg = st.msg ? '<p class="small dmmsg bad" id="jmsg" role="alert">' + esc(st.msg) + '</p>' : '';
    if (st.phase === 'guest') { box.innerHTML = card('<p>{{server.join.guest}}</p>'); return; }
    if (st.phase === 'finding' || st.phase === 'joining') {
      box.innerHTML = card('<p class="muted" role="status">' + (st.phase === 'finding' ? '{{server.join.finding}}' : '{{server.join.joining}}') + '</p>'); return; }
    const again = '<button type="button" class="btn" id="jother">{{server.join.other}}</button>';
    if (st.phase === 'none') {
      box.innerHTML = card('<p>' + (st.table && st.table.kind === 'campaign' ? '{{server.join.noneCampaign}}' : '{{server.join.noneCode}}') + '</p>'
        + '<div class="row saverow">' + again + '<a class="btn primary" href="/">{{server.join.add}}</a></div>'); return; }
    if (st.phase === 'pick') {
      const name = st.table && st.table.name;
      box.innerHTML = card('<h2 class="sech">' + (name ? esc('{{plain:server.join.pickTitle name=' + name + '}}') : '{{server.join.pickTitleNoName}}') + '</h2>'
        + '<p class="small muted">{{server.join.pickText}}</p>' + msg
        + '<div class="jpick">' + st.pick.map(c => '<button type="button" class="btn jchar" data-ch="' + esc(c.id) + '"><span class="jname">' + esc(c.name || '?') + '</span>'
          + (c.verified || !st.table || st.table.kind !== 'campaign' ? '' : '<span class="small muted">{{server.join.notVerified}}</span>') + '</button>').join('') + '</div>'
        + '<div class="row saverow">' + again + '</div>');
      return;
    }
    const ok = !!tidy(st.code);
    box.innerHTML = card('<p class="small muted">{{server.join.text}}</p>'
      + '<label class="dmfield"><span class="small muted">{{server.join.codeLabel}}</span>'
      + '<input id="jcode" class="codein" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="go" maxlength="20" value="' + esc(st.code) + '" aria-describedby="jmsg"></label>'
      + msg + '<div class="row saverow"><button type="button" class="btn primary" id="jgo"' + (ok ? '' : ' disabled') + '>{{server.join.go}}</button></div>');
  }
  const go = id => { location.replace('/board/' + encodeURIComponent(id)); };
  const failed = (e, back) => {
    if (e && e.status === 401) { pb.authStore.clear(); signIn(st.code); return; }
    st.msg = errText(e); st.phase = back; paint();
    const f = back === 'box' ? $('#jcode') : $('.jchar'); if (f) f.focus();
  };

  async function find() {
    const code = tidy(st.code); if (!code) return;
    if (!pb.authStore.isValid) { signIn(code); return; }
    st.code = code; st.msg = ''; st.phase = 'finding'; paint();
    let r; try { r = await pb.send('/api/tables/join', { method: 'POST', body: { code }, requestKey: null }); }
    catch (e) { failed(e, 'box'); return; }
    st.table = r.table || null; st.pick = Array.isArray(r.pick) ? r.pick : [];
    if (r.seated && st.table) { go(st.table.id); return; }
    if (!st.pick.length) { st.phase = 'none'; paint(); return; }
    if (st.pick.length === 1) { sit(st.pick[0].id); return; }
    st.phase = 'pick'; paint(); const f = $('.jchar'); if (f) f.focus();
  }
  async function sit(character) {
    const one = st.pick.length === 1;
    st.msg = ''; st.phase = 'joining'; paint();
    try { const r = await pb.send('/api/tables/join', { method: 'POST', body: { code: st.code, character }, requestKey: null }); go(r.table.id); }
    catch (e) { failed(e, one ? 'box' : 'pick'); }
  }

  box.addEventListener('input', e => { if (e.target.id !== 'jcode') return;
    st.code = e.target.value; st.msg = ''; const m = $('#jmsg'); if (m) m.remove(); const b = $('#jgo'); if (b) b.disabled = !tidy(st.code); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'jcode') { e.preventDefault(); find(); } });
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.id === 'jgo') find();
    else if (b.id === 'jother') { st.phase = 'box'; st.msg = ''; st.code = ''; paint(); const i = $('#jcode'); if (i) i.focus(); }
    else if (b.dataset.ch) sit(b.dataset.ch);
  });

  const rec = pb.authStore.record;
  if (pb.authStore.isValid && rec && rec.collectionName === 'board_guests') { st.phase = 'guest'; paint(); return; }
  if (tidy(st.code)) { find(); return; }   // from the QR or /map/<code>: straight on (sign-in first when signed out)
  paint(); const i = $('#jcode'); if (i) i.focus();
})();
