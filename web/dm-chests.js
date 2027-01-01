// ── DM screen: 🧰 Chests, treasure chests on DM Tools › 🎁 Items (#297 slice 2; spec: the project doc
// claude/treasure-chests-spec.md rev 3, "The flow" steps 1, 2 and 5; server: server/pb_hooks/chests.pb.js) ──────────
// What it does: the Chests card under the homebrew library, for the DM and the seated co-DM. New chest opens a form in
// the card: a name ("Chest"), how the party shares it (One each, Party loot, or Choose N with N from 1 to 5), items
// with how many of each (found by name among the book's items, /items.json, and the DM's homebrew items used at this
// table), and coins. Inscribe saves a draft (players see nothing). A draft can be edited, placed or deleted; a placed
// chest waits for someone to open it (the DM may open it here; a player or the co-DM opens it on their sheet); an open
// one shows what is left and gets Hand out, which asks first while there is something left to pick: it says who hasn't
// chosen yet, since what stays behind can't be given later (#1074, #1236). After Hand out the card lists what stayed in the chest, the coins nobody
// got and why ("Pip hasn't opened their sheet"; "Someone who left" once the character has no seat). Delete asks first,
// in place; an open chest can't be deleted.
// Live: the page follows the ping dt/chests/<table> (server/live_pings.go) and reads the list again on each one.
// Why: Menno: "the DM fills a chest … players open it together … makes loot a shared table moment."
// A book item is stored the way ➕ Add item builds it (engine §11c invFrom, without a base item; generic magic items
// that need a base weapon or armour aren't offered). What is typed goes into S.F as it is typed, so a redraw (a live
// update, dm-items.js's own) and a failed save keep it.
// Served in front of web/dm-items.js, in the same file, when the Items tab first opens (tools/build.js, #1105).
// dm-items.js calls window.DMChests.init(o) → {card(), load(), dirty(), askLeave(go)}, with its own hooks plus lib() (the
// homebrew items it loaded). Every value from the server or the DM goes through esc().
// Texts: src/text/home.json "dm.chests".
(() => {
  window.DMChests = { init(o) {
    const E = o.esc, COINS = ['pp', 'gp', 'ep', 'sp', 'cp'];
    const S = { list: null, err: false, tid: '', F: null, msg: '', bad: false, busy: false, ask: '', leave: null, was: '', q: '', book: null, sub: null, t: 0 };
    const api = (path, method, body) => o.pb.send(path, { method, body, requestKey: null });
    const fail = e => e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status ? ((e.response && e.response.message) || '{{plain:home.dm.chests.failed}}') : '{{plain:home.dm.chests.offline}}';
    const isDm = () => { const t = o.table(); return !!t && !!t.dm; };
    const paint = () => o.repaint();
    const lib = () => (o.lib() || []).filter(x => x.on !== false);

    async function load(){
      const t = o.table(); if (!t) return;
      if (S.tid !== t.id) { S.tid = t.id; S.list = null; S.old = false; S.F = null; S.err = false; follow(t.id); }   // another table: its own chests and ping
      if (S.err) { S.err = false; paint(); }
      if (S.list === null && (S.list = o.last.get('chests-' + t.id))) { S.old = true; paint(); }   // what this tab showed last, until the answer
      try { const l = (await api('/api/chests?table=' + encodeURIComponent(t.id), 'GET')).chests || []; if (S.tid !== t.id) return; if (S.msg === '{{plain:home.dm.chests.saved}}' && S.list && l.some(c => c.state !== 'draft' && !S.list.some(x => x.id === c.id && x.state === c.state))) S.msg = '';   // placed or opened from the map: "Place it when…" is over (#1193)
        S.list = l; S.old = false; o.last.set('chests-' + t.id, l); S.err = false; }   // (a late answer of the table shown before: dropped, #1072)
      catch (e) { if (S.tid !== t.id) return; if (e && e.status === 429) { clearTimeout(S.t); S.t = setTimeout(load, 15000); }   // too many reads in this minute (#1331): again by itself
        if (S.old) { S.old = false; S.list = null; } if (S.list === null) S.err = true; }
      paint();
    }
    // the table's ping: read the list again (300 ms after the last one: Hand out sends one per write)
    function follow(tid){
      if (S.sub) S.sub.forEach(f => f()); S.sub = null;
      if (!window.liveSub) return;
      const s = window.liveSub(o.pb, () => o.pb.realtime.subscribe('dt/chests/' + tid, () => { clearTimeout(S.t); S.t = setTimeout(load, 300); }));
      S.sub = [s.stop, window.onReconnect(o.pb, load, s.ready)];   // a ping missed while away: read again on reconnect
    }
    function book(){
      if (S.book) return;
      S.book = [];
      fetch('/items.json').then(r => r.ok ? r.json() : null).then(j => { S.book = ((j && j.items) || []).filter(x => x && typeof x.n === 'string' && !(x.k === 'magic' && (x.gen === 'weapon' || x.gen === 'armor'))); paint(); }).catch(() => {});
    }
    // a book item as ➕ Add item stores it (engine §11c invFrom, no base item; the server keeps only its own keys)
    function srd(it){
      const w = it.k === 'weapon', ar = it.k === 'armor', max = Math.floor(+it.ch || 0);
      return { name: it.n, type: it.k, filter: w ? 'Weapon' : ar ? 'Armor' : it.k === 'potion' ? 'Potion' : 'Other Gear', sub: null, equipped: false, inPack: !(w || ar),
        isContainer: false, magic: it.k === 'magic' || !!it.magic, rarity: it.rar || null, weight: it.w || null, bundle: it.q > 1 ? it.q : 1,
        damage: w ? it.dmg : null, dmgType: w ? it.dt : null, props: w ? (it.p || []).slice() : [], range: w ? it.r : null, longRange: w ? it.lr : null,
        attackType: w ? it.at : null, category: w ? it.cat : null, ac: ar ? it.ac : null, armorType: ar ? it.arm : null, stealthDis: !!(ar && it.sd),
        uses: max >= 1 && max <= 50 ? Object.assign({ max, used: 0 }, typeof it.chb === 'string' && /^\d{1,2}(d\d{1,2}([+-]\d{1,2})?)?$/.test(it.chb) ? { back: it.chb } : {}) : null,
        text: String(it.d || '').slice(0, 260), bonus: it.b || 0 };
    }

    // ── The form ──
    // typing goes straight into S.F (the input listener below), so any redraw, dm-items.js's included, keeps it
    function typed(t){
      const F = S.F, id = t.id, v = t.value; if (!F) return false;
      if (id === 'chfind') S.q = v; else if (id === 'chname') F.name = v; else if (id === 'chmode') F.mode = v; else if (id === 'chn') F.n = v;
      else if (/^chc[a-z]{2}$/.test(id)) F.coins[id.slice(3)] = v; else if (/^chq\d+$/.test(id) && F.items[+id.slice(3)]) F.items[+id.slice(3)].qty = v;
      else return false;
      return true;
    }
    // what the form holds, to tell unsaved changes: Cancel, Edit on another chest,
    // Place on this one, another table or leaving DM Tools (dm.js) asks first (#1159)
    const snap = F => JSON.stringify([F.name, F.mode, F.mode === 'choose' ? String(F.n) : '', COINS.map(k => +F.coins[k] || 0), F.items.map(x => [x.k, x.id || x.name, String(x.qty)])]);
    const dirty = () => !!S.F && snap(S.F) !== S.was;
    // the question (dm.js leaveQ), then go(); low: it takes the place of the buttons under the form, where Cancel is
    const askLeave = (go, low) => { S.leave = { go, low }; S.ask = ''; paint(); focus('chleaveno'); };
    const open = c => { S.F = c ? { id: c.id, name: c.name, mode: c.mode, n: c.n, coins: Object.assign({}, c.coins),
        items: (c.items || []).map(x => ({ k: x.k, id: x.id, item: x.item, qty: x.qty, name: x.item ? x.item.name : '{{plain:home.dm.chests.gone}}' })) }
      : { id: '', name: '{{plain:home.dm.chests.defName}}', mode: 'each', n: 1, coins: {}, items: [] };
      S.was = snap(S.F); S.leave = null; S.msg = ''; S.bad = false; S.q = ''; S.ask = ''; book(); };
    // what the search finds: the homebrew items used here first, then the book's; 8 at most
    function found(){
      const q = S.q.trim().toLowerCase(); if (q.length < 2) return [];
      const hb = lib().filter(x => x.name.toLowerCase().includes(q)).map(x => ({ k: 'h', id: x.id, name: x.name }));
      const bk = (S.book || []).filter(x => x.n.toLowerCase().includes(q)).map(x => ({ k: 'srd', item: srd(x), name: x.n, rar: x.rar }));
      return hb.concat(bk).slice(0, 8);
    }
    function add(x){
      const F = S.F; if (!F) return;
      const had = F.items.find(y => y.k === x.k && (x.k === 'h' ? y.id === x.id : y.name === x.name));
      if (had) had.qty = Math.min(20, (Math.floor(+had.qty) || 0) + 1);
      else if (F.items.length >= 20) { S.msg = '{{plain:home.dm.chests.errMany}}'; S.bad = true; }
      else F.items.push(Object.assign({ qty: 1 }, x));
      S.q = '';
    }
    async function save(){
      const F = S.F, t = o.table(); if (!F || S.busy || !t) return;
      S.bad = true;
      if (!F.name.trim()) { S.msg = '{{plain:home.dm.chests.errName}}'; return o.repaint(); }
      const coins = {}; COINS.forEach(k => { const v = Math.floor(+F.coins[k]) || 0; if (v > 0) coins[k] = Math.min(100000, v); });
      const items = F.items.map(x => Object.assign(x.k === 'h' ? { k: 'h', id: x.id } : { k: 'srd', item: x.item }, { qty: Math.min(20, Math.max(1, Math.floor(+x.qty) || 1)) }));
      S.busy = true; S.msg = ''; S.leave = null; o.repaint();
      const body = { table: t.id, op: 'save', name: F.name, mode: F.mode, n: Math.min(5, Math.max(1, Math.floor(+F.n) || 1)), items, coins };
      try { const c = (await (F.id ? api('/api/chests', 'POST', Object.assign(body, { id: F.id })) : window.onceSend(o.pb, '/api/chests', body))).chest;
        if (S.tid !== t.id) { S.busy = false; return paint(); }
        put(c); S.F = null; S.msg = '{{plain:home.dm.chests.saved}}'; S.bad = false; }
      catch (e) { S.msg = fail(e); }
      S.busy = false; o.repaint();
    }
    const put = c => { S.list = (S.list || []).filter(x => x.id !== c.id).concat(c); };
    // place, open, hand out or delete one chest
    async function act(op, id){
      const t = o.table(); if (S.busy || !t) return;
      S.busy = true; S.ask = ''; S.msg = ''; S.bad = false; paint();
      try {
        const j = op === 'open' ? await api('/api/chests/' + encodeURIComponent(id) + '/open', 'POST', {}) : await api('/api/chests', 'POST', { table: t.id, op, id });
        if (S.tid !== t.id) { S.busy = false; return paint(); }
        if (S.F && S.F.id === id) S.F = null;   // placed or deleted: its open form could only be refused
        if (j.chest) put(j.chest); else S.list = (S.list || []).filter(x => x.id !== id);
      } catch (e) { S.msg = fail(e); S.bad = true; if (e && e.status === 404) S.list = (S.list || []).filter(x => x.id !== id); }
      S.busy = false; paint();
    }

    // ── Drawing ──
    const MODE = { each: '{{plain:home.dm.chests.mEach}}', party: '{{plain:home.dm.chests.mParty}}', choose: '{{plain:home.dm.chests.mChoose}}' };
    const coinText = c => COINS.filter(k => c && c[k] > 0).map(k => c[k] + ' ' + k).join(', ');
    const nameOf = x => x.item && !x.gone ? x.item.name : '{{plain:home.dm.chests.gone}}';
    function why(w){
      if (w.gone) return '{{plain:home.dm.chests.whyLeft}}';
      const name = w.who || '{{plain:home.dm.chests.aSeat}}';
      return w.k === 'private' ? '{{plain:home.dm.chests.whyPrivate name=' + name + '}}' : w.k === 'full' ? '{{plain:home.dm.chests.whyFull name=' + name + '}}' : '{{plain:home.dm.chests.whyNotOpened name=' + name + '}}';
    }
    // The question before Hand out, or '' when nobody has anything left to choose. Names come from the seats, matched to
    // the picks by name (a pick carries no character), and only for the DM: a co-DM isn't told a Hidden character's name.
    // A pick that fits no seat (renamed since): nobody is named.
    function unpicked(c){
      const seats = ((o.table() || {}).members || []).map(m => m.name || '{{plain:home.dm.chests.aSeat}}'), k = c.picks.length;
      if (!(c.items || []).some(x => !x.gone && x.left > 0) || c.mode === 'choose' && k >= c.n || c.mode === 'each' && k && k >= seats.length) return '';
      if (!k) return '{{plain:home.dm.chests.giveSure}}';
      if (c.mode === 'choose') return '{{plain:home.dm.chests.giveCount n=' + k + ' of=' + c.n + '}}';
      const who = c.picks.map(p => p.who), fit = (c.mode === 'each' ? who : [...new Set(who)]).every(w => { const i = seats.indexOf(w); if (i >= 0) seats.splice(i, 1); return i >= 0; });
      if (!isDm() || !fit || !seats.length) return '{{plain:home.dm.chests.giveLeft}}';
      return '{{plain:home.dm.chests.giveWait names=' + (seats.length > 4 ? '{{plain:home.dm.chests.giveMore names=' + seats.slice(0, 3).join(', ') + ' n=' + (seats.length - 3) + '}}' : seats.join(', ')) + '}}';
    }
    function stateLine(c){
      if (c.state === 'draft') return '{{plain:home.dm.chests.sDraft}}';
      if (c.state === 'placed') return '{{plain:home.dm.chests.sPlaced}}';
      if (c.state === 'open') return '{{plain:home.dm.chests.sOpen n=' + c.picks.length + '}}';
      return '{{plain:home.dm.chests.sDone}}';
    }
    // (a row's buttons are plain: the card's one filled button is New chest, or the answer to an open question; DESIGN.md §12)
    function row(c){
      const b = S.busy ? ' disabled' : '', id = E(c.id), items = c.items || [];
      let body = '';
      if (c.state === 'open') body = '<ul class="chitems">' + items.map(x => '<li>' + E('{{plain:home.dm.chests.leftOf name=' + nameOf(x) + ' left=' + x.left + ' of=' + x.qty + '}}') + '</li>').join('') + '</ul>';
      else if (c.state === 'done' && c.left) {
        const rest = items.filter(x => x.left > 0), cn = coinText(c.left.coins);
        body = (rest.length || cn || c.left.why.length ? '<p class="small chsub">{{home.dm.chests.leftTitle}}</p><ul class="chitems">'
          + rest.map(x => '<li>' + E(nameOf(x)) + (x.left > 1 ? ' <span class="muted">×' + E(x.left) + '</span>' : '') + '</li>').join('')
          + (cn ? '<li>' + E('{{plain:home.dm.chests.coinsLeft coins=' + cn + '}}') + '</li>' : '') + '</ul>'
          + (c.left.why.length ? '<ul class="chwhy small muted">' + [...new Set(c.left.why.map(why))].map(w => '<li>' + E(w) + '</li>').join('') + '</ul>' : '')
          : '<p class="small muted">{{home.dm.chests.allGiven}}</p>');
      }
      const btns = S.ask === 'give:' + c.id && c.state === 'open' && unpicked(c)
        ? '<div class="row saverow npcask" role="group" aria-labelledby="chask' + id + '"><span class="small" id="chask' + id + '">' + E(unpicked(c)) + '</span>'
          + '<button type="button" class="btn" data-chno="' + id + '">{{home.dm.chests.cancel}}</button><button type="button" class="btn primary" data-chgive="' + id + '"' + b + '>{{home.dm.chests.handOut}}</button></div>'
        : S.ask === c.id
        ? '<div class="row saverow npcask" role="group" aria-labelledby="chask' + id + '"><span class="small" id="chask' + id + '">' + E(c.state === 'draft' ? '{{plain:home.dm.chests.deleteDraft name=' + c.name + '}}' : '{{plain:home.dm.chests.deleteSure name=' + c.name + '}}') + '</span>'
          + '<button type="button" class="btn" data-chno="' + id + '">{{home.dm.chests.cancel}}</button><button type="button" class="btn danger solid" data-chdel="' + id + '"' + b + '>{{home.dm.chests.delete}}</button></div>'
        : '<div class="row saverow">' + (c.state !== 'open' ? '<button type="button" class="btn danger" data-chask="' + id + '"' + b + '>{{home.dm.chests.delete}}</button>' : '')
          + (c.state === 'draft' ? '<button type="button" class="btn" data-chedit="' + id + '"' + b + '>{{home.dm.chests.edit}}</button><button type="button" class="btn" data-chplace="' + id + '"' + b + '>{{home.dm.chests.place}}</button>'
            : c.state === 'placed' ? (isDm() ? '<button type="button" class="btn" data-chopen="' + id + '"' + b + '>{{home.dm.chests.open}}</button>' : '')
            : c.state === 'open' ? '<button type="button" class="btn" data-chgive="' + id + '"' + b + '><span aria-hidden="true">🎁</span> {{home.dm.chests.handOut}}</button>' : '') + '</div>';
      return '<li class="chrow" data-chest="' + id + '"><div class="chhead"><b class="chname">' + E(c.name) + '</b><span class="small muted">' + E(stateLine(c) + ' ' + (c.mode === 'choose' ? '{{plain:home.dm.chests.howN n=' + c.n + '}}' : c.mode === 'party' ? '{{plain:home.dm.chests.hParty}}' : '{{plain:home.dm.chests.hEach}}')) + '</span></div>'
        + body + (c.state === 'placed' && !isDm() ? '<p class="small muted">{{home.dm.chests.openOnSheet}}</p>' : '') + btns + '</li>';
    }
    function form(){
      const F = S.F, b = S.busy ? ' disabled' : '', hits = found();
      return '<div class="chform" id="chform" role="group" aria-label="{{attr:home.dm.chests.form}}">' + o.secH('🧰', F.id ? '{{home.dm.chests.form}}' : '{{home.dm.chests.new}}') + (S.leave && !S.leave.low ? o.leaveQ('ch') : '')
        + '<label class="dmfield"><span class="small muted">{{home.dm.chests.fName}}</span><input id="chname" autocomplete="off" maxlength="40" value="' + E(F.name) + '"></label>'
        + '<div class="foerow2"><label class="dmfield"><span class="small muted">{{home.dm.chests.fMode}}</span><select id="chmode">'
          + ['each', 'party', 'choose'].map(m => '<option value="' + m + '"' + (F.mode === m ? ' selected' : '') + '>' + E(MODE[m]) + '</option>').join('') + '</select></label>'
          + (F.mode === 'choose' ? '<label class="dmfield"><span class="small muted">{{home.dm.chests.fN}}</span><input id="chn" type="number" inputmode="numeric" min="1" max="5" step="1" value="' + E(F.n) + '"></label>' : '') + '</div>'
        + '<h3 class="hbsec">{{home.dm.chests.secItems}}</h3>'
        + (F.items.length ? '<ul class="chlines">' + F.items.map((x, j) => '<li class="chline"><span class="chln">' + E(x.name) + '</span>'
            + '<input id="chq' + j + '" type="number" inputmode="numeric" min="1" max="20" step="1" value="' + E(x.qty) + '" aria-label="' + E('{{plain:home.dm.chests.qtyOf name=' + x.name + '}}') + '">'
            + '<button type="button" class="btn small quiet" data-chout="' + j + '" aria-label="' + E('{{plain:home.dm.chests.takeOut name=' + x.name + '}}') + '">✕</button></li>').join('') + '</ul>'
          : '<p class="small muted">{{home.dm.chests.noItems}}</p>')
        + '<label class="dmfield"><span class="small muted">{{home.dm.chests.fFind}}</span><input id="chfind" type="search" autocomplete="off" enterkeyhint="search" value="' + E(S.q) + '"></label>'
        + (hits.length ? '<ul class="chfound">' + hits.map((x, j) => '<li><button type="button" class="npcrow chhit" data-chadd="' + j + '"><span class="npcrt"><b class="npcrn">' + E(x.name) + '</b><span class="small muted">'
            + (x.k === 'h' ? '{{home.dm.chests.kHomebrew}}' : '{{home.dm.chests.kBook}}') + '</span></span></button></li>').join('') + '</ul>'
          : S.q.trim().length > 1 ? '<p class="small muted" role="status">{{home.dm.chests.noHits}}</p>' : '')
        + '<h3 class="hbsec">{{home.dm.chests.secCoins}}</h3><div class="chcoins">'
          + COINS.map(k => '<label class="dmfield"><span class="small muted">' + k + '</span><input id="chc' + k + '" type="number" inputmode="numeric" min="0" max="100000" step="1" value="' + E(F.coins[k] || '') + '"></label>').join('') + '</div>'
        + (S.leave && S.leave.low ? o.leaveQ('ch') : '<div class="row saverow"><button type="button" class="btn" id="chclose">{{home.dm.chests.cancel}}</button><button type="button" class="btn primary" id="chsave"' + b + '>{{home.dm.chests.save}}</button></div>') + '</div>';
    }
    function card(){
      const all = S.list || [];
      return '<section class="card chests" id="dmchests">' + o.secH('🧰', '{{home.dm.chests.title}}') + '<p class="small muted hbq0">{{home.dm.chests.intro}}</p>'
        + (S.list === null ? (S.err ? o.failed('{{home.dm.chests.loadFailed}}') : '<p class="muted" role="status">{{home.dm.chests.loading}}</p>')
          : all.length ? '<ul class="chlist"' + (S.old ? ' inert' : '') + '>' + all.map(row).join('') + '</ul>' : !S.F ? '<div class="artspot as-items"><p class="muted">{{home.dm.chests.empty}}</p></div>' : '')
        + '<p class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + E(S.msg) + '</p>'
        + (S.F ? form() : S.err ? '' : '<div class="row saverow"><button type="button" class="btn' + (S.ask ? '' : ' primary') + '" id="chnew"' + (S.list === null || S.old ? ' disabled' : '') + '>{{home.dm.chests.new}}</button></div>')
        + '</section>';
    }
    const focus = id => { const n = document.getElementById(id); if (n) n.focus(); };

    // ── Taps and typing inside the card ──
    o.root.addEventListener('click', e => {
      const t = e.target.closest('#dmchests button'); if (!t || t.disabled || (S.old && t.closest('ul'))) return;   // (an old list can't be used, also in a browser without inert)
      const d = t.dataset;
      if (d.chadd) { add(found()[+d.chadd]); o.repaint(); return focus('chfind'); }
      if (d.chout) { S.F.items.splice(+d.chout, 1); o.repaint(); return focus('chfind'); }
      if (d.chedit) { const go = () => { open(S.list.find(x => x.id === d.chedit)); o.repaint(); focus('chname'); };
        if (!dirty()) return go(); return S.F.id === d.chedit ? focus('chname') : askLeave(go); }
      if (d.chask) { S.ask = d.chask; o.repaint(); const n = document.querySelector('[data-chno]'); if (n) n.focus(); return; }
      if (d.chno) { S.ask = ''; o.repaint(); return; }
      if (d.chdel) return act('remove', d.chdel);
      if (d.chplace) { const go = () => act('place', d.chplace); return dirty() && S.F.id === d.chplace ? askLeave(go) : go(); }   // (it places the chest as last inscribed)
      if (d.chopen) return act('open', d.chopen);
      if (d.chgive) { const c = S.list.find(x => x.id === d.chgive);   // something left to pick: asks first, since Hand out can't be undone (#1074)
        if (c && unpicked(c) && S.ask !== 'give:' + c.id) { S.ask = 'give:' + c.id; o.repaint(); const n = document.querySelector('[data-chno]'); if (n) n.focus(); return; }
        return act('handout', d.chgive); }
      if (t.id === 'chnew') { open(null); o.repaint(); focus('chname'); return document.getElementById('chname').select(); }   // (typing replaces "Chest")
      if (t.id === 'chclose') { const shut = () => { S.F = null; S.msg = ''; o.repaint(); focus('chnew'); }; return dirty() ? askLeave(shut, true) : shut(); }
      if (t.id === 'chleaveyes') { const L = S.leave; S.leave = S.F = null; o.repaint(); return L.go(); }
      if (t.id === 'chleaveno') { const n = S.leave.low ? 'chclose' : 'chname'; S.leave = null; o.repaint(); return focus(n); }
      if (t.id === 'chsave') return save();
    });
    // the search answers as you type; the share mode shows or hides how many picks
    o.root.addEventListener('input', e => { if (!typed(e.target) || e.target.id !== 'chfind') return; paint();
      const q = document.getElementById('chfind'), r = q && q.closest('label').nextElementSibling; if (S.q.trim().length > 1 && r) o.inSight(q, r.querySelector('li:nth-child(3), li:last-child') || r); });
    o.root.addEventListener('change', e => { if (typed(e.target) && e.target.id === 'chmode') paint(); });
    o.root.addEventListener('keydown', e => { if (e.target.id === 'chfind' && e.key === 'Enter') { e.preventDefault(); const h = found(); if (h.length) { add(h[0]); paint(); } } });
    return { card, load, dirty, askLeave };
  } };
})();
