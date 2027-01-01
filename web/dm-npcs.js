// ── DM screen: 🎭 NPCs, the DM's named NPCs (#694, for #689; spec: the project doc claude/canvas-npc-spec.md and the
// Job #694 amendments; server: server/pb_hooks/npcs.pb.js and server/npc_pics.go, #693) ─────────────────────────────
// What it does: the NPCs tab (the DM's only: dm.js keeps it off the co-DM's tab bar). A list with search and New, a
// row per NPC (picture, name, role); a row opens its profile: picture (an upload through the one uploader, web/uploader.js
// (#294: pick, drag, paste, camera; shrunk to 1024 px, PNG kept see-through), then Remove background and the framing
// step, DMFoes.framedPic; the role's drawing; or art library art; Remove picture; the DM's storage line), name, role, species and
// age, token size, the linked stat block (one of My enemies or a book monster), the public line and the DM's notes
// (4 KB, counted as typed). Inscribe saves through POST /api/npcs with the `updated` it read, so a save from another
// tab or device since gets the server's "changed" line instead of overwriting it; Delete asks first. Add to fight puts
// one copy of the linked stat block in this table's fight under the NPC's name (DMFoes.addNpc: the fight only, never
// My enemies). Show the table (#695; the DM's own table only, never the co-DM) sends its picture, name and public line
// as a handout to every seated phone and the tablet: an uploaded picture through POST /api/board/handout-npc
// (board_handouts.go), anything else through POST /api/board/handout op "npc" (handouts_utils.js); the server reads
// the saved NPC, never its notes. Why: a DM's recurring innkeeper or villain keeps its face, notes and stats between
// sessions and devices, and the table sees whom they meet.
// What was typed stays in S.F (readForm takes it from the page before every redraw), so a failed save keeps it.
// Loaded by dm.js at the NPCs tab's first open (lazy(), #787): window.DMNpcs.init(o) → {card(), load()}, o: {pb, esc, secH, root, table() (the table showing),
// repaint()}. Every value from the server or the DM goes through esc(). Texts: src/text/home.json "dm.npcs".
(() => {
  window.DMNpcs = { init(o) {
    const E = o.esc, F0 = { id: '', updated: '', name: '', role: '', sp: '', age: '', notes: '', shown: '', foe: '', sz: '', art: '', pic: '' };
    const S = { list: null, err: false, q: '', F: null, msg: '', bad: false, busy: false, ask: false, tok: '', tokAt: 0, roles: [], pick: false, pq: '', book: null, lib: null, libOpen: false, art: {}, use: '' };
    const SP = { human: '{{plain:home.dm.foes.species.human}}', aasimar: '{{plain:home.dm.foes.species.aasimar}}', dragonborn: '{{plain:home.dm.foes.species.dragonborn}}',
      dwarf: '{{plain:home.dm.foes.species.dwarf}}', elf: '{{plain:home.dm.foes.species.elf}}', gnome: '{{plain:home.dm.foes.species.gnome}}', goliath: '{{plain:home.dm.foes.species.goliath}}',
      halfling: '{{plain:home.dm.foes.species.halfling}}', orc: '{{plain:home.dm.foes.species.orc}}', tiefling: '{{plain:home.dm.foes.species.tiefling}}' };
    const AGE = { adult: '{{plain:home.dm.foes.age.adult}}', young: '{{plain:home.dm.foes.age.young}}', old: '{{plain:home.dm.foes.age.old}}' };
    // the token size: the board's own steps (board_utils.js checkSize: 1 is Tiny, Small or Medium); '' = from the stat block
    const SIZES = [['', '{{plain:home.dm.npcs.szBook}}'], ['t', '{{plain:home.dm.npcs.szTiny}}'], ['1', '{{plain:home.dm.npcs.szMedium}}'], ['2', '{{plain:home.dm.npcs.szLarge}}'],
      ['3', '{{plain:home.dm.npcs.szHuge}}'], ['4', '{{plain:home.dm.npcs.szGargantuan}}']];
    const szOf = n => n.sz === 1 && n.ti ? 't' : n.sz ? String(n.sz) : '';
    const bytes = s => new TextEncoder().encode(s).length;
    // the notes' counter speaks in characters, as the item form's does (#1159). The limit is in bytes, so a letter with an
    // accent, a curly quote or an emoji counts for two to four: said only when there is one
    const notesN = (n, s) => n === s.length ? '{{plain:home.dm.npcs.notesCount n=' + n + '}}' : '{{plain:home.dm.npcs.notesCountMore n=' + n + '}}';
    const nice = id => { const s = String(id || '').replace(/-/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
    const roleName = r => { const x = S.roles.find(e => e.i === r); return x ? x.n : nice(r); };
    // the upload zone is one element kept across redraws (its busy state and listeners live on it): each drawing has an
    // empty #npcupz it goes back into, at once after our own redraws (so a focus inside it stays), else after dm.js's
    let zone = null;
    const attach = () => { const p = zone && document.getElementById('npcupz'); if (p && zone.parentNode !== p) p.appendChild(zone); };
    new MutationObserver(attach).observe(o.root, { childList: true, subtree: true });
    let kept = null;   // the list as DM Tools last kept it (dm.js last; Find reads it too): after a save, a delete or a re-read as well
    const draw = () => { if (S.list && !S.old && S.list !== kept) o.last.set('npcs', kept = S.list);
      const f = zone && zone.contains(document.activeElement) && document.activeElement; o.repaint(); attach(); if (f && f.isConnected) f.focus({ preventScroll: true }); };
    const paint = () => { readForm(); draw(); };
    // the server's reason, else the offline words fitting what was tried (off); a 409 ("changed in another tab or device")
    // reloads the list, so the profile opened again shows the newer record (the open one keeps what was typed)
    const relist = () => api('/api/npcs', 'GET').then(j => { if (j && j.npcs) { S.list = j.npcs; paint(); } }).catch(() => {});
    const reread = e => { if (e && e.status === 409) relist(); };
    addEventListener('dt-recheck', () => { if (S.list) relist(); });   // a new NPC without an answer (sw-register.js onceSend)
    const fail = (e, off) => {
      reread(e);
      return e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status ? ((e.response && e.response.message) || e.message || '{{plain:home.dm.npcs.failed}}') : off || '{{plain:home.dm.npcs.offline}}';
    };
    const stamp = F => '?updated=' + encodeURIComponent(F.updated || '');   // a picture change carries the `updated` the profile read
    const api = (path, method, body) => o.pb.send(path, { method, body, requestKey: null });

    async function load(){
      if (!S.roles.length) fetch('/npc-roles.json').then(r => r.ok ? r.json() : null).then(j => { S.roles = (j && Array.isArray(j.r) ? j.r : []).filter(e => e && typeof e.i === 'string' && typeof e.n === 'string'); paint(); }).catch(() => {});
      if (S.err) { S.err = false; paint(); }
      if (S.list === null && (S.list = o.last.get('npcs'))) { S.old = true; paint(); }   // what this tab showed last, until the answer
      try { S.list = (await api('/api/npcs', 'GET')).npcs || []; S.old = false; S.err = false; await token(); } catch (_) { S.err = true; if (S.old) { S.old = false; S.list = null; } }
      paint(); usage();
    }
    // the DM's storage line under the picture ("Storage: 12 MB of 200 MB used"), read again after each picture change
    async function usage(){ const u = window.Uploader && await window.Uploader.usage(o.pb); S.use = u ? u.text : ''; paint(); }
    // the file token for the pictures (protected files; PocketBase's tokens run out after about 3 minutes)
    async function token(){
      if (!S.list || !S.list.some(n => n.pic) || Date.now() - S.tokAt < 90000) return;
      try { S.tok = await o.pb.files.getToken({ requestKey: null }); S.tokAt = Date.now(); } catch (_) {}
    }
    const picUrl = n => o.pb.files.getURL({ id: n.id, collectionName: 'npcs' }, n.pic, { token: S.tok }) + '&v=' + encodeURIComponent(n.updated || '');
    // an art library picture needs the sign-in header: fetched once and shown as a data: address (the CSP has no blob:)
    function libArt(key){
      if (S.art[key] !== undefined) return S.art[key];
      S.art[key] = '';
      fetch('/api/art/' + key.split('/').map(encodeURIComponent).join('/'), { headers: { Authorization: o.pb.authStore.token } }).then(r => r.ok ? r.blob() : null)
        .then(b => b && new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })).then(u => { if (u) { S.art[key] = u; paint(); } }).catch(() => {});
      return '';
    }
    // what stands for an NPC: its upload, else its chosen art, else its role's drawing, else its initial
    function face(n){
      const img = u => '<img class="npcface" alt="" src="' + E(u) + '">', D = window.DMFoes;
      if (n.pic && n.id) return img(picUrl(n));
      const a = /^(tok:(npcs|enemies)|lib:([a-z0-9-]+))\/([a-z0-9-]+)$/.exec(n.art || '');
      if (a && a[3]) { const u = libArt(a[3] + '/' + a[4]); if (u) return img(u); }
      const look = a && a[2] ? D.look(a[2] === 'npcs' ? { role: a[4], sp: n.sp, age: n.age } : { src: '2024:' + a[4] }) : n.role ? D.look({ role: n.role, sp: n.sp, age: n.age }) : '';
      return look ? '<span class="npcface">' + look + '</span>' : '<span class="npcface npcinit" aria-hidden="true">' + E(Array.from(n.name || '?')[0]) + '</span>';
    }
    // the linked stat block's name: one of My enemies, a book monster, or gone
    function foeName(k){
      if (!k) return '{{plain:home.dm.npcs.foeNone}}';
      const b = /^book:(\d+):(.+)$/.exec(k);
      if (b) { const m = S.book && S.book.ed === b[1] && S.book.list.find(x => x.i === b[2]); return '{{plain:home.dm.npcs.foeBook name=' + (m ? m.n : nice(b[2])) + ' ed=' + b[1] + '}}'; }
      const t = window.DMFoes.types().find(x => x.id === k); return t ? t.name : '{{plain:home.dm.npcs.foeGone}}';
    }

    // ── The form ──
    function readForm(){
      const F = S.F, el = id => document.getElementById(id); if (!F || !el('npcname')) return;
      F.name = el('npcname').value; F.role = el('npcrole').value; F.shown = el('npcshown').value; F.notes = el('npcnotes').value; F.sz = el('npcsz').value;
      if (el('npcsp')) { F.sp = el('npcsp').value; F.age = el('npcage').value; }
      if (el('npcfq')) S.pq = el('npcfq').value;
    }
    // what the form holds, as it would be stored, to tell unsaved changes: Close, New, another NPC or leaving DM Tools (dm.js)
    // asks first (#1109). Against the form as opened or inscribed, not the list, which another tab's save can change
    const snap = F => JSON.stringify(KEYS.map(k => val(F, k).replace(/\r\n?/g, '\n')));
    const dirty = () => { readForm(); return !!S.F && snap(S.F) !== S.was; };
    // the question (dm.js leaveQ), then go(); low: it takes the place of the buttons under the form, where Close is
    const askLeave = (go, low) => { S.leave = { go, low }; S.ask = false; paint(); const n = document.getElementById('npcleaveno'); if (n) n.focus(); };
    const open = n => { S.F = Object.assign({}, F0, n, { sz: n ? szOf(n) : '' }); S.was = snap(S.F); S.leave = null; S.ask = false; S.pick = false; S.libOpen = false; S.msg = ''; S.bad = false; if (n) usage(); };   // the storage line read fresh (another tab may have uploaded)
    async function save(){
      const F = S.F; if (!F || S.busy) return;
      S.bad = true;
      if (!F.name.trim()) { S.msg = '{{plain:home.dm.npcs.errName}}'; return paint(); }
      if (bytes(F.notes) > 4096) { S.msg = '{{plain:home.dm.npcs.errNotes}}'; return paint(); }   // refused here, before sending
      S.busy = true; S.msg = ''; S.leave = null; paint(); const sent = Object.assign({}, F);
      const body = { name: F.name, art: F.art, role: F.role, sp: F.role ? F.sp : '', age: F.role ? F.age : '', notes: F.notes, shown: F.shown, foe: F.foe,
        sz: F.sz === 't' ? 1 : +F.sz || 0, ti: F.sz === 't' };
      if (F.id) Object.assign(body, { id: F.id, updated: F.updated });
      try {
        const n = (await (F.id ? api('/api/npcs', 'POST', body) : window.onceSend(o.pb, '/api/npcs', body))).npc;
        S.list = S.list.filter(x => x.id !== n.id).concat(n).sort((a, b) => a.name.localeCompare(b.name));
        F.id = n.id; F.updated = n.updated; F.foe = sent.foe = n.foe; if (S.F === F) { S.was = snap(sent); if (!dirty()) S.leave = null; } S.msg = '{{plain:home.dm.npcs.saved}}'; S.bad = false;
      } catch (e) { S.msg = fail(e); }   // the typed form stays as it is
      S.busy = false; paint();
    }
    async function del(){
      const F = S.F; if (!F || S.busy) return;
      S.busy = true; paint();
      try { await api('/api/npcs/' + encodeURIComponent(F.id), 'DELETE'); S.list = S.list.filter(x => x.id !== F.id); S.F = null; S.msg = ''; }
      catch (e) { if (e && e.status === 404) { S.list = S.list.filter(x => x.id !== F.id); S.F = null; } else { S.msg = fail(e, '{{plain:home.dm.npcs.offlineDel}}'); S.bad = true; } }
      S.busy = false; S.ask = false; paint();
      if (!S.F) { const n = document.getElementById('npcnew'); if (n) n.focus(); }
    }
    // the picture: upload (Remove background, then framing), replacing the old one; its new `updated` is kept for the next save
    // (written to the profile only if it still shows that NPC; the list row either way)
    // the uploader's send: the shrunk picture through Remove background and framing, then up; Cancel, or another NPC
    // opened meanwhile, sends nothing. A failed request is thrown as it is (the uploader words it: offline, storage full,
    // or the server's own line, a 409's "changed" too, which also reloads the list)
    async function send(file){
      const id = S.F && S.F.id; if (!id) return null;
      const blob = await window.DMFoes.framedPic(file);
      if (!blob || !S.F || S.F.id !== id) return null;
      S.busy = true; paint();
      try {
        const fd = new FormData(); fd.append('file', blob, 'token');
        const r = await o.pb.send('/api/board/map/npcpic/' + encodeURIComponent(id) + stamp(S.F), { method: 'POST', body: fd, requestKey: null });
        S.list = S.list.map(x => x.id === id ? Object.assign({}, x, { pic: r.pic, updated: r.updated }) : x);
        if (S.F && S.F.id === id) { S.F.pic = r.pic; S.F.updated = r.updated; }
        S.tokAt = 0; await token();
        return r;
      } catch (e) { reread(e); throw e; }
      finally { S.busy = false; usage(); }
    }
    // its messages go to the profile's own line (one place for every message here)
    const say = (t, bad) => { if (!S.F) return; S.msg = t; S.bad = !!bad; paint(); };
    async function dropPic(){
      const F = S.F; if (!F) return;
      F.art = '';
      if (F.pic) {
        S.busy = true; paint();
        try { const r = await api('/api/board/map/npcpic/' + encodeURIComponent(F.id) + stamp(F), 'DELETE'); F.pic = ''; F.updated = r.updated; S.list = S.list.map(x => x.id === F.id ? Object.assign({}, x, { pic: '', updated: r.updated }) : x); usage(); }
        catch (e) { S.msg = fail(e, '{{plain:home.dm.npcs.offlinePic}}'); S.bad = true; }
        S.busy = false;
      }
      paint();
    }
    async function toFight(){
      const F = S.F; if (!F || !F.foe) return;
      const r = await window.DMFoes.addNpc({ name: F.name, role: F.role, sp: F.sp, age: F.age, foe: F.foe, sz: F.sz === 't' ? 1 : +F.sz || 0, ti: F.sz === 't' });
      S.msg = r.msg; S.bad = !r.n; paint();
    }
    // Show the table: busy (429 or 503) is tried once more after a second, quietly; the server's own lines otherwise. A press
    // without an answer goes again by itself (onceSend; 30 s, the server draws an uploaded picture anew), and is never pressed anew here
    const mineT = () => { const t = o.table(); return t && t.dm ? t : null; };
    // the form differs from the NPC as last inscribed: Show the table would send the saved card, not the one on screen
    const KEYS = ['name', 'art', 'role', 'sp', 'age', 'notes', 'shown', 'foe', 'sz'];
    // each value as the server stores it (npcs_utils.js text: "<" replaced, outer spaces trimmed), so "Grik " just inscribed
    // as "Grik" isn't a change (a phone keyboard's trailing space)
    const val = (o2, k) => (k === 'sp' || k === 'age') && !o2.role ? '' : String(o2[k] == null ? '' : o2[k]).replace(/</g, '‹').trim();
    function unsaved(){
      const F = S.F, n = F && S.list.find(x => x.id === F.id); if (!n) return true;
      const s = Object.assign({}, F0, n, { sz: szOf(n) }); return KEYS.some(k => val(F, k) !== val(s, k));
    }
    function showState(){   // typing doesn't repaint: the button and its line follow the form as it changes
      const sb = document.getElementById('npcshow'), h = document.getElementById('npcshowhint'); if (!sb) return;
      const off = S.busy || unsaved(); sb.disabled = off;
      if (h) h.textContent = off && !S.busy ? '{{plain:home.dm.npcs.showSaveFirst}}' : '{{plain:home.dm.npcs.showHint}}';
    }
    async function show(){
      const F = S.F, T = mineT(); if (!F || !F.id || !T || S.busy || unsaved()) return;
      S.busy = true; S.msg = ''; paint();
      const go = () => F.pic ? window.onceSend(o.pb, '/api/board/handout-npc', { table: T.id, npc: F.id }, 30000, true) : window.onceSend(o.pb, '/api/board/handout', { table: T.id, op: 'npc', npc: F.id }, 30000, true);
      try {
        try { await go(); } catch (e) { if (!e || e.unsure || (e.status !== 429 && e.status !== 503)) throw e; await new Promise(r => setTimeout(r, 1000)); await go(); }
        S.msg = '{{plain:home.dm.npcs.showDone}}'; S.bad = false;
      } catch (e) {   // a 404 without a line of ours (board_handouts.go: the table isn't the caller's own) gets this tab's
        S.msg = e && !e.unsure && e.status === 404 && !(e.response && e.response.message && e.response.message !== "The requested resource wasn't found.") ? '{{plain:home.dm.npcs.showGone}}' : fail(e); S.bad = true;
      }
      S.busy = false; paint();
    }
    // the stat block picker: My enemies first, then the book's monsters of the edition the book card shows, 8 at most
    function foeHits(){
      const q = S.pq.trim().toLowerCase(); if (!q) return [];
      const mine = window.DMFoes.types().filter(t => t.name.toLowerCase().includes(q)).map(t => [t.id, t.name + ' {{plain:home.dm.npcs.foeMine}}']);
      const book = S.book ? S.book.list.filter(m => m.n.toLowerCase().includes(q)).map(m => ['book:' + S.book.ed + ':' + m.i, '{{plain:home.dm.npcs.foeBook name=' + m.n + ' ed=' + S.book.ed + '}}']) : [];
      return mine.concat(book).slice(0, 8);
    }
    async function pickOpen(){
      S.pick = !S.pick; S.pq = ''; paint();
      if (S.pick) { const q = document.getElementById('npcfq'); if (q) q.focus(); if (!S.book) { const b = await window.DMFoes.book(); if (b.list) { S.book = b; paint(); } } }
    }
    async function libOpen(){
      S.libOpen = !S.libOpen; paint();
      if (S.libOpen && !S.lib) { try { S.lib = (await api('/api/art-library', 'GET')).items || []; } catch (_) { S.lib = []; } paint(); }
    }

    // ── Drawing ──
    function listCard(){
      const q = S.q.trim().toLowerCase(), all = S.list || [];
      const list = all.filter(n => !q || [n.name, roleName(n.role), n.shown].some(v => String(v || '').toLowerCase().includes(q)));
      const rows = list.map(n => '<li><button type="button" class="npcrow" data-npc="' + E(n.id) + '"' + (S.F && S.F.id === n.id ? ' aria-current="true"' : '') + '>' + face(n)
        + '<span class="npcrt"><b class="npcrn">' + E(n.name) + '</b>' + (n.role || n.shown ? '<span class="small muted">' + E(n.role ? roleName(n.role) : n.shown) + '</span>' : '') + '</span></button></li>').join('');
      return '<section class="card npclist">' + o.secH('🎭', '{{home.dm.npcs.title}}')
        + (all.length ? '<label class="dmfield"><span class="small muted">{{home.dm.npcs.search}}</span><input id="npcq" type="search" autocomplete="off" enterkeyhint="search" value="' + E(S.q) + '"></label>' : '')
        + (S.list === null ? (S.err ? o.failed('{{home.dm.npcs.loadFailed}}') : '<p class="muted" role="status">{{home.dm.npcs.loading}}</p>')
          : rows ? '<ul class="npcl"' + (S.old ? ' inert' : '') + '>' + rows + '</ul>' : all.length ? '<p class="muted">{{home.dm.npcs.noMatch}}</p>' : '<div class="artspot as-npcs"><p class="muted">{{home.dm.npcs.empty}}</p></div>')
        + (S.err && S.list === null ? '' : '<div class="row saverow"><button type="button" class="btn primary" id="npcnew"' + (S.list === null || S.old ? ' disabled' : '') + '>{{home.dm.npcs.new}}</button></div>') + '</section>';
    }
    const sel = (id, label, opts, cur) => '<label class="dmfield"><span class="small muted">' + label + '</span><select id="' + id + '">'
      + opts.map(([v, t]) => '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select></label>';
    function profile(){
      const F = S.F, b = S.busy ? ' disabled' : '', n = bytes(F.notes);
      const hits = S.pick ? foeHits() : [];
      if (F.id && !zone && window.Uploader) zone = window.Uploader.zone({ profile: 'npc', send, pb: o.pb, say });
      const pic = '<div class="dmfield npcpic" role="group" aria-labelledby="npcpiclab"><span class="small muted" id="npcpiclab">{{home.dm.npcs.fPic}}</span><div class="row npcpicrow">' + face(F)
        + '<div class="row npcpicbtns">' + (F.role ? '<button type="button" class="btn" id="npcpicrole"' + b + '>{{home.dm.npcs.picRole}}</button>' : '')
        + '<button type="button" class="btn" id="npcpiclib" aria-expanded="' + S.libOpen + '"' + b + '>{{home.dm.npcs.picLib}}</button>'
        + (F.pic || F.art ? '<button type="button" class="btn quiet" id="npcpicdel"' + b + '>{{home.dm.npcs.picRemove}}</button>' : '') + '</div></div>'
        + (F.id ? '<div id="npcupz"></div>' : '<span class="small muted">{{home.dm.npcs.picSaveFirst}}</span>')
        + (S.use ? '<span class="small muted npcuse">' + E(S.use) + '</span>' : '')
        + (S.libOpen ? (S.lib === null ? '<p class="small muted" role="status">{{home.dm.npcs.libLoading}}</p>' : S.lib.length
          ? sel('npcart', '{{home.dm.npcs.libPick}}', [['', '']].concat(S.lib.map(a => ['lib:' + a.pack + '/' + a.monster, nice(a.monster)])), F.art) : '<p class="small muted">{{home.dm.npcs.libEmpty}}</p>') : '')
        + '</div>';
      return '<section class="card npcprof" id="npcprof" aria-label="{{attr:home.dm.npcs.profile}}">' + o.secH('🎭', F.id ? '{{home.dm.npcs.profile}}' : '{{home.dm.npcs.new}}') + (S.leave && !S.leave.low ? o.leaveQ('npc') : '') + pic
        + '<label class="dmfield"><span class="small muted">{{home.dm.npcs.fName}}</span><input id="npcname" maxlength="56" autocomplete="off" value="' + E(F.name) + '"></label>'
        + sel('npcrole', '{{home.dm.npcs.fRole}}', [['', '{{plain:home.dm.npcs.roleNone}}']].concat(S.roles.map(r => [r.i, r.n]), F.role && !S.roles.some(r => r.i === F.role) ? [[F.role, nice(F.role)]] : []), F.role)
        + (F.role ? '<div class="foerow2">' + sel('npcsp', '{{home.dm.foes.fSpecies}}', Object.entries(SP).map(([k, v]) => [k === 'human' ? '' : k, v]), F.sp) + sel('npcage', '{{home.dm.foes.fAge}}', Object.entries(AGE).map(([k, v]) => [k === 'adult' ? '' : k, v]), F.age) + '</div>' : '')
        + sel('npcsz', '{{home.dm.npcs.fSize}}', SIZES, F.sz)
        + '<div class="dmfield" role="group" aria-labelledby="npcfoelab"><span class="small muted" id="npcfoelab">{{home.dm.npcs.fFoe}}</span><div class="row npcfoerow"><span class="npcfoen">' + E(foeName(F.foe)) + '</span>'
          + '<button type="button" class="btn small" id="npcfoe" aria-expanded="' + S.pick + '">{{home.dm.npcs.foeChange}}</button></div>'
          + (S.pick ? '<label class="dmfield"><span class="small muted">{{home.dm.npcs.foeSearch}}</span><input id="npcfq" type="search" autocomplete="off" value="' + E(S.pq) + '"></label>'
            + '<ul class="npcfres">' + hits.map(([k, t]) => '<li><button type="button" class="btn small" data-npcfoe="' + E(k) + '">' + E(t) + '</button></li>').join('')
            + (F.foe ? '<li><button type="button" class="btn small quiet" data-npcfoe="">{{home.dm.npcs.foeClear}}</button></li>' : '') + '</ul>' : '') + '</div>'
        + '<label class="dmfield"><span class="small muted">{{home.dm.npcs.fShown}}</span><input id="npcshown" maxlength="200" autocomplete="off" value="' + E(F.shown) + '"></label>'
        + '<label class="dmfield"><span class="small muted">{{home.dm.npcs.fNotes}}</span><textarea id="npcnotes" class="dmjtext" rows="4" aria-describedby="npcnotesn">' + E(F.notes) + '</textarea>'
          + '<span class="small muted' + (n > 4096 ? ' bad' : '') + '" id="npcnotesn">' + E(notesN(n, F.notes)) + '</span></label>'
        + '<p class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + E(S.msg) + '</p>'
        + (F.foe && o.table() || mineT() ? '<div class="row saverow">'
          + (mineT() ? '<button type="button" class="btn" id="npcshow" aria-describedby="npcshowhint"' + (F.id && !unsaved() ? b : ' disabled') + '><span aria-hidden="true">📜</span> {{home.dm.npcs.show}}</button>' : '')
          + (F.foe && o.table() ? '<button type="button" class="btn" id="npcfight"' + b + '><span aria-hidden="true">⚔️</span> {{home.dm.npcs.toFight}}</button>' : '') + '</div>'
          + (mineT() ? '<p class="small muted npcshowhint" id="npcshowhint">' + (F.id && !unsaved() ? '{{home.dm.npcs.showHint}}' : '{{home.dm.npcs.showSaveFirst}}') + '</p>' : '') : '')
        + (S.leave && S.leave.low ? o.leaveQ('npc') : S.ask ? '<div class="row saverow npcask" role="group" aria-label="{{attr:home.dm.npcs.deleteAsk}}"><span class="small">' + E('{{plain:home.dm.npcs.deleteSure name=' + F.name + '}}') + '</span>'
            + '<button type="button" class="btn" id="npcdelno">{{home.dm.npcs.cancel}}</button><button type="button" class="btn danger solid" id="npcdelyes"' + b + '>{{home.dm.npcs.delete}}</button></div>'
          : '<div class="row saverow">' + (F.id ? '<button type="button" class="btn danger" id="npcdel"' + b + '>{{home.dm.npcs.delete}}</button>' : '')
            + '<button type="button" class="btn" id="npcclose">{{home.dm.npcs.close}}</button><button type="button" class="btn primary" id="npcsave"' + b + '>{{home.dm.npcs.save}}</button></div>')
        + '</section>';
    }
    const card = () => '<div class="dmcols dmcols-npcs' + (S.F ? ' open' : '') + '" id="dmnpcs"><div class="dmcol">' + listCard() + '</div><div class="dmcol">' + (S.F ? profile() : (S.list || []).length ? '<p class="muted npchint">{{home.dm.npcs.pick}}</p>' : '') + '</div></div>';

    // ── Taps and typing inside the tab (dm.js's own listener knows none of these ids) ──
    o.root.addEventListener('click', e => {
      const t = e.target.closest('#dmnpcs button'); if (!t || t.disabled || (S.old && t.closest('ul'))) return;   // (an old list can't be used, also in a browser without inert)
      const id = t.id, F = S.F; readForm();
      const go = to => { open(to ? S.list.find(n => n.id === to) : null); draw(); if (to && Date.now() - S.tokAt >= 90000) token().then(paint); const n = document.getElementById('npcname'); if (n) n.focus(); };
      if (t.dataset.npc || id === 'npcnew') { const to = t.dataset.npc || '';
        if (!dirty()) return go(to); if (to && to === F.id) return; return askLeave(() => go(to)); }
      if (t.dataset.npcfoe !== undefined) { F.foe = t.dataset.npcfoe; S.pick = false; paint(); const b = document.getElementById('npcfoe'); if (b) b.focus(); return; }
      switch (id) {
        case 'npcleaveyes': { const L = S.leave; S.leave = S.F = null; draw(); return L.go(); }
        case 'npcleaveno': { const n = S.leave.low ? 'npcclose' : 'npcname'; S.leave = null; paint(); const f = document.getElementById(n); if (f) f.focus(); return; }
        case 'npcclose': { const shut = () => { S.F = null; draw(); }; return dirty() ? askLeave(shut, true) : shut(); }
        case 'npcsave': return save();
        case 'npcdel': S.ask = true; paint(); { const n = document.getElementById('npcdelno'); if (n) n.focus(); } return;
        case 'npcdelno': S.ask = false; paint(); return;
        case 'npcdelyes': return del();
        case 'npcfight': return toFight();
        case 'npcshow': return show();
        case 'npcfoe': return pickOpen();
        case 'npcpicrole': F.art = 'tok:npcs/' + F.role; return paint();
        case 'npcpiclib': return libOpen();
        case 'npcpicdel': return dropPic();
      }
    });
    o.root.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'npcq') { S.q = t.value; return paint(); }
      if (/^npc(name|shown|notes)$/.test(t.id)) { readForm(); showState(); }
      if (t.id === 'npcfq') { S.pq = t.value; return paint(); }
      if (t.id === 'npcnotes') { const n = bytes(t.value), c = document.getElementById('npcnotesn'); if (c) { c.textContent = notesN(n, t.value); c.classList.toggle('bad', n > 4096); } }
    });
    o.root.addEventListener('change', e => {
      const t = e.target; if (!S.F) return;
      if (/^npc(sz|sp|age)$/.test(t.id)) { readForm(); showState(); }
      if (t.id === 'npcart') { S.F.art = t.value; return paint(); }
      if (t.id === 'npcrole') return paint();   // species and age show with a role
    });
    return { card, load, dirty, askLeave };
  } };
})();
