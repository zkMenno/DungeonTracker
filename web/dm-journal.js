// ── DM screen: the DM journal and the party log (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The
// four gaps"; server: server/pb_hooks/handouts.pb.js, handouts_utils.js) ──────────────────────────────────────────
// One card, "📓 DM journal", for the table showing (web/dm.js draws it with the others):
//   • the journal: the DM's own notes for this table, pinned first, then the newest. Add (Inscribe), Pin or Unpin,
//     Edit, Delete (asks first, in place). Only POST /api/journal reads or writes them, and only for the table's DM
//     now: no player, tablet or other account ever receives one (dm_journal has no records-API rule at all).
//   • the party log (a D&D Beyond campaign table only): the campaign's party log as its players see it, read through
//     the notes rule that lets the proven DM read it (#38), pinned first. The DM pins an entry or corrects it
//     (POST /api/journal/party); the players see the pin and "Edited by the DM" on their sheets (engine §17).
// Loaded by dm.js at the Party tab's first open (lazy(), #787): window.DMJournal.init(o) → {card(), load()}, o: {api, pb, esc, secH, failText,
// table() (the table showing), campaignOf(t) (its campaign id, read once: dm.js), repaint()}. Texts: src/text/home.json "dm.journal".
(() => {
  window.DMJournal = { init(o) {
    const S = { tid: '', items: [], party: [], busy: '', msg: '', bad: false, edit: '', editP: '', ask: '', loading: false, failed: false, failedP: false, drafts: {}, editText: null, editPText: null };
    const when = s => { const d = new Date(String(s || '').replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
    const pinBtn = (k, id, on) => '<button type="button" class="btn small" data-' + k + 'pin="' + o.esc(id) + '" aria-pressed="' + on + '">' + (on ? '{{home.dm.journal.unpin}}' : '{{home.dm.journal.pin}}') + '</button>';

    async function load(){
      const t = o.table(), again = t && S.tid === t.id;   // Try again on the same table keeps the notes and an open edit with its text (#1077)
      S.tid = t ? t.id : ''; S.msg = ''; if (!again) { S.items = []; S.party = []; S.edit = S.editP = S.ask = ''; S.editText = S.editPText = null; }
      if (!t) return;
      S.loading = true; S.failed = S.failedP = false; o.repaint();
      try { const r = await o.api('/api/journal', { table: t.id, op: 'list' }); if (S.tid === t.id) S.items = r.items || []; } catch (_) { if (S.tid === t.id) S.failed = true; }
      if (t.kind === 'campaign') {
        try {
          const camp = await o.campaignOf(t);
          const list = camp ? await o.pb.collection('notes').getList(1, 100, { filter: o.pb.filter('scope = "party" && campaign = {:c}', { c: camp }), sort: '-pinned,-created', fields: 'id,text,by,pinned,dm_edit,created,at', requestKey: null }) : { items: [] };
          if (S.tid === t.id) S.party = list.items || [];
        } catch (_) { if (S.tid === t.id) S.failedP = true; }   // (the journal still works)
      }
      if (S.tid === t.id) { S.loading = false; o.repaint(); }
    }
    // a new note without an answer (sw-register.js onceSend): the notes again, whatever is being typed stays
    addEventListener('dt-recheck', () => { const t = o.table(); if (t && S.tid === t.id) o.api('/api/journal', { table: t.id, op: 'list' }).then(r => { if (S.tid === t.id) { S.items = r.items || []; S.failed = false; o.repaint(); } }, () => {}); });
    async function call(path, body, done){
      const t = o.table(); if (!t || S.busy === t.id) return;
      S.busy = t.id; S.msg = ''; S.bad = false; o.repaint();
      const b = Object.assign({ table: t.id }, body), here = () => S.tid === t.id; let ok = false;   // (a slow answer never touches the campaign opened meanwhile, #1264)
      try { const r = await (body.op === 'add' ? window.onceSend(o.pb, path, b) : o.api(path, b)); ok = true; if (body.op === 'add' && S.drafts[t.id] === body.text) delete S.drafts[t.id]; if (done && here()) done(r); }
      catch (e) { if (here()) { S.msg = o.failText(e); S.bad = true; } }
      if (S.busy === t.id) S.busy = ''; o.repaint(); return ok && here();
    }
    const journal = (body, msg) => call('/api/journal', body, r => { S.items = r.items || []; S.failed = false; S.edit = ''; S.ask = ''; S.editText = null; if (msg) S.msg = msg; });

    function entry(x){
      const E = o.esc;
      if (S.edit === x.id) return '<li class="dmjrow"><textarea id="dmjedit" class="dmjtext" maxlength="4000" rows="4" aria-label="{{attr:home.dm.journal.editLabel}}">' + E(S.editText !== null ? S.editText : x.text) + '</textarea>'
        + '<div class="row saverow"><button type="button" class="btn small" data-jcancel="1">{{home.dm.journal.cancel}}</button><button type="button" class="btn small primary" data-jsave="' + E(x.id) + '">{{home.dm.journal.save}}</button></div></li>';
      return '<li class="dmjrow' + (x.pinned ? ' pinned' : '') + '"><p class="dmjbody">' + E(x.text) + '</p><div class="dmjmeta"><span class="small muted">' + (x.pinned ? '📌 ' : '') + when(x.created) + '</span><span class="dmjacts">'
        + pinBtn('j', x.id, !!x.pinned) + '<button type="button" class="btn small" data-jedit="' + E(x.id) + '">{{home.dm.journal.edit}}</button>'
        + (S.ask === x.id ? '<button type="button" class="btn small danger" id="dmjdelyes" data-jdel="' + E(x.id) + '">{{home.dm.journal.deleteSure}}</button>' : '<button type="button" class="btn small" data-jask="' + E(x.id) + '">{{home.dm.journal.delete}}</button>')
        + '</span></div></li>';
    }
    function partyEntry(n){
      const E = o.esc;
      if (S.editP === n.id) return '<li class="dmjrow"><textarea id="dmpedit" class="dmjtext" maxlength="10000" rows="4" aria-label="{{attr:home.dm.journal.correctLabel}}">' + E(S.editPText !== null ? S.editPText : n.text) + '</textarea>'
        + '<div class="row saverow"><button type="button" class="btn small" data-jcancel="1">{{home.dm.journal.cancel}}</button><button type="button" class="btn small primary" data-psave="' + E(n.id) + '">{{home.dm.journal.save}}</button></div></li>';
      return '<li class="dmjrow' + (n.pinned ? ' pinned' : '') + '"><p class="dmjbody">' + E(n.text) + '</p><div class="dmjmeta"><span class="small muted">' + (n.pinned ? '📌 ' : '') + E(n.by || '') + (n.by ? ', ' : '') + when(n.created)
        + (n.dm_edit ? ' {{home.dm.journal.edited}}' : '') + '</span><span class="dmjacts">' + pinBtn('p', n.id, !!n.pinned) + '<button type="button" class="btn small" data-pedit="' + E(n.id) + '">{{home.dm.journal.correct}}</button></span></div></li>';
    }
    function card(){
      const t = o.table(); if (!t) return '';
      const list = S.items.length ? '<ul class="dmjlist">' + S.items.map(entry).join('') + '</ul>' : S.loading ? '<p class="muted" role="status">{{home.dm.journal.loading}}</p>' : S.failed ? o.failed('{{home.dm.journal.loadFailed}}') : '<p class="small muted">{{home.dm.journal.empty}}</p>';
      const party = t.kind !== 'campaign' ? '' : '<h3 class="dmjh"><span class="emo" aria-hidden="true">🍻</span>{{home.dm.journal.partyTitle}}</h3><p class="small muted">{{home.dm.journal.partyText}}</p>'
        + (S.party.length ? '<ul class="dmjlist">' + S.party.map(partyEntry).join('') + '</ul>' : S.failedP ? o.failed('{{home.dm.journal.partyFailed}}') : '<p class="small muted">' + (S.loading ? '{{home.dm.journal.loading}}' : '{{home.dm.journal.partyEmpty}}') + '</p>');
      return '<section class="card dmjournal" id="dmjournal">' + o.secH('📓', '{{home.dm.journal.title}}') + '<p class="small muted">{{home.dm.journal.private}}</p>'
        + '<label class="dmfield"><span class="dmlab">{{home.dm.journal.newLabel}}</span><textarea id="dmjnew" class="dmjtext" maxlength="4000" rows="3">' + o.esc(S.drafts[t.id] || '') + '</textarea></label>'
        + '<div class="row saverow"><button type="button" class="btn primary" id="dmjadd"' + (S.busy === t.id ? ' disabled' : '') + '>{{home.dm.journal.add}}</button></div>'
        + '<p class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + o.esc(S.msg) + '</p>'
        + list + party + '</section>';
    }
    // taps inside the card (dm.js's own listener ignores these buttons: none has an id or data it knows)
    o.root.addEventListener('click', e => {
      const b = e.target.closest('#dmjournal button'); if (!b || b.disabled) return;
      const d = b.dataset;
      if (b.id === 'dmjadd') { const v = (document.getElementById('dmjnew') || {}).value || ''; if (!v.trim()) { S.msg = '{{plain:home.dm.journal.writeFirst}}'; S.bad = true; o.repaint(); return; }
        return journal({ op: 'add', text: v }, '{{plain:home.dm.journal.added}}').then(ok => { const n = ok && document.getElementById('dmjnew'); if (n) n.focus(); }); }
      if (d.jpin) { const x = S.items.find(i => i.id === d.jpin); return journal({ op: 'pin', id: d.jpin, pinned: !(x && x.pinned) }); }
      if (d.jedit) { S.edit = d.jedit; S.editP = ''; S.editText = S.editPText = null; S.ask = ''; o.repaint(); const n = document.getElementById('dmjedit'); if (n) n.focus(); return; }
      if (d.jsave) return journal({ op: 'edit', id: d.jsave, text: (document.getElementById('dmjedit') || {}).value || '' });
      if (d.jask) { S.ask = d.jask; o.repaint(); const n = document.getElementById('dmjdelyes'); if (n) n.focus(); return; }
      if (d.jdel) return journal({ op: 'remove', id: d.jdel });
      if (d.jcancel) { S.edit = S.editP = S.ask = ''; S.editText = S.editPText = null; o.repaint(); return; }
      if (d.ppin || d.psave) {
        const id = d.ppin || d.psave, n = S.party.find(x => x.id === id);
        const body = d.ppin ? { op: 'pin', id, pinned: !(n && n.pinned) } : { op: 'edit', id, text: (document.getElementById('dmpedit') || {}).value || '' };
        return call('/api/journal/party', body, r => { if (n && r.note) Object.assign(n, r.note); S.editP = ''; S.editPText = null;
          S.party.sort((a, b) => (!!b.pinned - !!a.pinned) || String(b.created).localeCompare(String(a.created))); });
      }
      if (d.pedit) { S.editP = d.pedit; S.edit = ''; S.editText = S.editPText = null; S.ask = ''; o.repaint(); const n = document.getElementById('dmpedit'); if (n) n.focus(); }
    });
    // what's typed lives here, not only in the box: the DM screen redraws its cards on live updates (every 3 s while a
    // screen waits to be let in), and a redraw must never take back an edit (#394)
    o.root.addEventListener('input', e => { const id = e.target.id;
      if (id === 'dmjnew') S.drafts[o.table().id] = e.target.value;   // per campaign (#1264)
      else if (id === 'dmjedit') S.editText = e.target.value; else if (id === 'dmpedit') S.editPText = e.target.value; });
    // Escape: an edit or a Delete question closes, focus back on its button
    addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !(S.edit || S.editP || S.ask)) return;
      const a = document.activeElement; if (!a || !a.closest || !a.closest('#dmjournal')) return;
      const back = S.edit ? '[data-jedit="' + S.edit + '"]' : S.editP ? '[data-pedit="' + S.editP + '"]' : '[data-jask="' + S.ask + '"]';
      S.edit = S.editP = S.ask = ''; S.editText = S.editPText = null; e.preventDefault(); e.stopImmediatePropagation(); o.repaint(); const n = document.querySelector(back); if (n) n.focus();
    }, true);
    return { card, load, dirty: () => Object.keys(S.drafts).some(id => S.drafts[id].trim() && o.mine(id)) };
  } };
})();
