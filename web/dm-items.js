// ── DM screen: 🎁 Items, the DM's homebrew items (#766 slice A; spec: the project doc claude/homebrew-items-spec.md rev 3,
// "On screen"; server: server/pb_hooks/homebrew.pb.js) ─────────────────────────────────────────────────────────────
// What it does: the Items tab, for the DM and the seated co-DM (O3a: the co-DM edits, hands out and makes items). A list
// of the DM's library (the co-DM sees the items used at this table) with New item; a row opens the item's form in three
// parts so it doesn't overwhelm (D7): Item (name, kind, the weapon or armour it builds on, rarity), Description, and a
// folded More (attunement, charges, weight in the account's unit, cost). The DM's "Use at this table" decides where an
// item may be handed out. Inscribe saves with the `updated` it read (another tab or device saved since: the server's
// "changed" line, nothing overwritten); Delete asks first, in place. Hand out offers a saved item to the checked seated
// characters (a pending gift, #801 style: the player accepts it on their sheet, slice B). Waiting lists the table's
// gifts not yet answered, each with Take back. The note under the title says gifts never go back to D&D Beyond (Q0).
// A saved item's Picture (slice B; D10a: everyone seated at its tables sees it, on its gifts too): Hang a picture or Take
// it down (asks first, in place), through the item-picture route of #637 (server/item_image.go, POST|DELETE
// /api/board/map/itempic/hb/<id>: the server squares, shrinks and checks the file; this sends it as it is).
// Why: Menno, 18 Nov: "Can the dm add custom / homebrew items … and hand it out to the party and/or one or more party members?"
// A base item from the book (/items.json, fetched when the form first opens) gives a weapon its damage and properties,
// armour its AC: the sheet fields a gift carries (homebrew_utils.js SHEET_KEYS).
// What was typed stays in S.F (readForm takes it from the page before every redraw), so a failed save keeps it.
// Loaded by dm.js at the Items tab's first open (lazy(), #787): window.DMItems.init(o) → {card(), load()}, o: {pb, esc,
// secH, root, table() (the table showing), repaint()}. Every value from the server or the DM goes through esc().
// Texts: src/text/home.json "dm.items". The Chests card (#297) is web/dm-chests.js's, drawn under the library.
(() => {
  window.DMItems = { init(o) {
    const E = o.esc;
    // the stored values are D&D Beyond's (homebrew_utils.js FILTERS, RARITIES); the words shown are ours
    const FILTERS = [['Weapon', '{{plain:home.dm.items.kWeapon}}'], ['Armor', '{{plain:home.dm.items.kArmor}}'], ['Potion', '{{plain:home.dm.items.kPotion}}'], ['Ring', '{{plain:home.dm.items.kRing}}'],
      ['Rod', '{{plain:home.dm.items.kRod}}'], ['Scroll', '{{plain:home.dm.items.kScroll}}'], ['Staff', '{{plain:home.dm.items.kStaff}}'], ['Wand', '{{plain:home.dm.items.kWand}}'],
      ['Wondrous item', '{{plain:home.dm.items.kWondrous}}'], ['Other Gear', '{{plain:home.dm.items.kOther}}']];
    const RAR = [['Common', '{{plain:home.dm.items.rCommon}}'], ['Uncommon', '{{plain:home.dm.items.rUncommon}}'], ['Rare', '{{plain:home.dm.items.rRare}}'], ['Very Rare', '{{plain:home.dm.items.rVeryRare}}'],
      ['Legendary', '{{plain:home.dm.items.rLegendary}}'], ['Artifact', '{{plain:home.dm.items.rArtifact}}']];
    const F0 = { id: '', updated: '', name: '', filter: 'Other Gear', base: '', rarity: '', text: '', sheet: {}, attune: false, charges: 0, weight: 0, cost: 0, on: true };
    const S = { list: null, waiting: [], seats: [], err: false, F: null, msg: '', bad: false, busy: false, ask: false, more: false, pick: new Set(), qty: 1, gmsg: '', gbad: false, book: null, pic: null, pask: false, pmsg: '', pbad: false };
    const imp = () => { const r = o.pb.authStore.record; return !r || r.units !== 'metric'; };   // empty = imperial (#969)
    // the account's unit; stored in lb (D&D Beyond's), shown in kg at 0.45 kg a pound (engine §1 KG_PER_LB)
    const wShow = lb => !lb ? '' : String(Math.round(lb * (imp() ? 1 : 0.45) * 100) / 100);   // (two decimals: 0.1 lb read as 0 kg, #1112)
    const wRead = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? (imp() ? n : n / 0.45) : 0; };
    const isDm = () => { const t = o.table(); return !!t && !!t.dm; };
    const api = (path, method, body) => o.pb.send(path, { method, body, requestKey: null });
    const fail = (e, off) => e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status ? ((e.response && e.response.message) || '{{plain:home.dm.items.failed}}') : off || '{{plain:home.dm.items.offline}}';
    let kept = null;   // the list as DM Tools last kept it (as dm-npcs.js)
    const paint = () => { if (S.list && !S.old && S.list !== kept) o.last.set('items-' + S.tid, kept = S.list); readForm(); o.repaint(); };
    // 🧰 Chests under the library (#297, web/dm-chests.js): it shares this tab's hooks and the library loaded here
    const chests = window.DMChests ? window.DMChests.init(Object.assign({}, o, { lib: () => S.list, repaint: () => paint() })) : null;

    addEventListener('dt-recheck', () => load());   // a give, a new item or a new chest without an answer (sw-register.js onceSend)
    async function load(){
      const t = o.table(); if (!t) return;
      if (S.tid !== t.id) { S.tid = t.id; S.F = null; S.list = null; S.old = false; S.err = false; }   // another table: its own library and seats
      if (chests) chests.load();
      if (S.err) { S.err = false; paint(); }
      if (S.list === null && (S.list = o.last.get('items-' + t.id))) { S.old = true; paint(); }   // what this tab showed last, until the answer
      try { const j = await api('/api/homebrew?table=' + encodeURIComponent(t.id), 'GET'); if (S.tid !== t.id) return; S.list = j.items || []; S.old = false; S.waiting = j.waiting || []; S.seats = j.seats || []; S.err = false; }
      catch (_) { if (S.tid !== t.id) return; if (S.old) { S.old = false; S.list = null; } if (S.list === null) S.err = true; }   // (a late answer of the table shown before: dropped, #1072)
      paint();
    }
    // the book's weapons and armour, for "Based on" (the ➕ Add item list, /items.json)
    function book(){
      if (S.book) return;
      S.book = [];
      fetch('/items.json').then(r => r.ok ? r.json() : null).then(j => { S.book = ((j && j.items) || []).filter(x => x && (x.k === 'weapon' || x.k === 'armor') && typeof x.n === 'string'); paint(); }).catch(() => {});
    }
    // the sheet fields of the base item, as the engine's invFrom (§11) takes them; an unknown base keeps what was stored
    function sheetOf(F){
      const b = (S.book || []).find(x => x.n.toLowerCase() === F.base.trim().toLowerCase());
      if (!b) return F.base.trim() ? F.sheet || {} : {};
      return b.k === 'weapon' ? { damage: b.dmg || null, dmgType: b.dt || null, props: (b.p || []).slice(), range: b.r || null, longRange: b.lr || null, attackType: b.at || null, category: b.cat || null }
        : { ac: b.ac || null, armorType: b.arm || null, stealthDis: !!b.sd };
    }

    // ── The form ──
    function readForm(){
      const F = S.F, el = id => document.getElementById(id); if (!F || !el('hbname')) return;
      F.name = el('hbname').value; F.filter = el('hbkind').value; F.base = el('hbbase').value; F.rarity = el('hbrar').value; F.text = el('hbtext').value;
      F.attune = el('hbatt').checked; F.charges = el('hbch').value; F.weight = el('hbw').value; F.cost = el('hbcost').value;
      S.more = el('hbmore').open;
      if (el('hbon')) F.on = el('hbon').checked;
      if (el('hbqty')) S.qty = el('hbqty').value;
      document.querySelectorAll('[data-hbto]').forEach(c => { if (c.checked) S.pick.add(c.dataset.hbto); else S.pick.delete(c.dataset.hbto); });
    }
    // what the form holds, to tell unsaved changes (#1071, #1109): Hand out gives the saved item, and Close, New, another row
    // or leaving DM Tools (dm.js) asks first
    const snap = () => JSON.stringify(['name', 'filter', 'base', 'rarity', 'text', 'attune', 'charges', 'weight', 'cost', 'on'].map(k => String(S.F[k]).replace(/\r\n?/g, '\n')));
    const dirty = () => { readForm(); return !!S.F && snap() !== S.was; };
    // the question before unsaved changes go (dm.js leaveQ), then go(); low: it takes the place of the buttons under the form, where Close is
    const askLeave = (go, low) => { S.leave = { go, low }; S.ask = false; paint(); const n = document.getElementById('hbleaveno'); if (n) n.focus(); };
    const open = it => { S.leave = null; S.F = it ? Object.assign({}, F0, it, { weight: wShow(it.weight), charges: it.charges || '', cost: it.cost || '' }) : Object.assign({}, F0, { charges: '', weight: '', cost: '' });
      S.F.lb = it ? it.weight : 0; S.F.wAs = S.F.weight;   // the stored pounds, and how the field showed them: a field left alone sends them back whole (#1068: 1 lb came back as 1.11)
      S.was = snap();
      S.ask = false; S.more = false; S.msg = ''; S.bad = false; S.gmsg = ''; S.pick = new Set(); S.qty = 1; S.pic = null; S.pask = false; S.pmsg = ''; book(); if (it) loadPic(it.id); };
    // ── The item's picture (item_pics' row with homebrew = the item; its read rule lets the DM side in) ──
    async function loadPic(id){
      let url = '';
      try { const r = await o.pb.collection('item_pics').getList(1, 1, { filter: o.pb.filter('homebrew = {:h}', { h: id }), fields: 'id,collectionId,collectionName,small', requestKey: null });
        const x = r.items[0]; if (x && x.small) url = o.pb.files.getURL(x, x.small, { token: await o.pb.files.getToken({ requestKey: null }) }); } catch (_) {}
      if (S.F && S.F.id === id) { S.pic = { id, url }; paint(); }
    }
    async function setPic(file){
      const F = S.F; if (!F || !F.id || S.busy) return;
      S.busy = true; S.pask = false; S.pbad = false; S.pmsg = file ? '{{plain:home.dm.items.picBusy}}' : ''; paint();
      const path = '/api/board/map/itempic/hb/' + encodeURIComponent(F.id);
      try { if (file) { const body = new FormData(); body.append('file', file, 'item'); await api(path, 'POST', body); } else await api(path, 'DELETE');
        S.pmsg = file ? '{{plain:home.dm.items.picDone}}' : '{{plain:home.dm.items.picGone}}'; await loadPic(F.id); }
      catch (e) { S.pmsg = fail(e); S.pbad = true; }
      S.busy = false; paint();
    }
    async function save(){
      const F = S.F, t = o.table(); if (!F || S.busy || !t) return;
      S.bad = true;
      if (!F.name.trim()) { S.msg = '{{plain:home.dm.items.errName}}'; return paint(); }
      if (F.text.length > 2000) { S.msg = '{{plain:home.dm.items.errText}}'; return paint(); }
      if (F.weight !== F.wAs && F.weight && !(+F.weight >= 0 && +F.weight <= (imp() ? 2000 : 900))) {   // in the DM's own unit (the server speaks in lb), and never a quiet 0
        document.getElementById('hbmore').open = true; S.msg = imp() ? '{{plain:home.dm.items.errWeightLb}}' : '{{plain:home.dm.items.errWeightKg}}'; return paint(); }
      S.busy = true; S.msg = ''; S.gmsg = ''; S.leave = null; paint(); const sent = snap(), wSent = F.weight; let made = false;
      const body = { table: t.id, name: F.name, filter: F.filter, base: F.base, rarity: F.rarity, text: F.text, sheet: sheetOf(F), attune: F.attune,
        charges: Math.floor(+F.charges) || 0, weight: F.weight === F.wAs ? F.lb : wRead(F.weight), cost: +F.cost || 0 };
      if (F.id) Object.assign(body, { updated: F.updated }, isDm() ? { on: F.on } : {});
      try {
        const it = (await (F.id ? api('/api/homebrew/' + encodeURIComponent(F.id), 'PATCH', body) : window.onceSend(o.pb, '/api/homebrew', body))).item;
        if (S.tid !== t.id) { S.busy = false; return paint(); }
        S.list = S.list.filter(x => x.id !== it.id).concat(it).sort((a, b) => a.name.localeCompare(b.name));
        Object.assign(F, { id: it.id, updated: it.updated, sheet: it.sheet, on: it.on, lb: it.weight, wAs: wSent }); if (S.F === F) { S.was = sent; if (snap() === sent) S.leave = null; } S.bad = false;
        if (body.updated || !F.on) S.msg = '{{plain:home.dm.items.saved}}'; else { S.gmsg = '{{plain:home.dm.items.saved}}'; S.gbad = false; made = S.F === F; }   // a new one: said beside Hand out, which comes into view
      } catch (e) { S.msg = fail(e); }
      S.busy = false; paint();
      if (made && !(document.activeElement && document.activeElement.matches('#hbform input, #hbform textarea, #hbform select'))) toForm();   // (never away from a field someone went on typing in)
    }
    async function del(){
      const F = S.F; if (!F || S.busy) return;
      S.busy = true; paint();
      try { await api('/api/homebrew/' + encodeURIComponent(F.id), 'DELETE'); S.list = (S.list || []).filter(x => x.id !== F.id); S.F = null; S.msg = ''; S.waiting = S.waiting.filter(g => g.hb !== F.id); }
      catch (e) { if (e && e.status === 404) { S.list = (S.list || []).filter(x => x.id !== F.id); S.F = null; } else { S.msg = fail(e); S.bad = true; } }
      S.busy = false; S.ask = false; paint();
      if (!S.F) { const n = document.getElementById('hbnew'); if (n) n.focus(); }
    }
    async function give(){
      const F = S.F, t = o.table(); if (!F || !F.id || S.busy || !t) return;
      const to = S.seats.map(s => s.id).filter(id => S.pick.has(id));
      if (dirty()) { S.gmsg = '{{plain:home.dm.items.giveUnsaved}}'; S.gbad = true; return paint(); }
      if (!to.length) { S.gmsg = '{{plain:home.dm.items.givePick}}'; S.gbad = true; return paint(); }
      S.busy = true; S.gmsg = ''; paint();
      try { await window.onceSend(o.pb, '/api/homebrew/' + encodeURIComponent(F.id) + '/give', { table: t.id, to, qty: Math.min(99, Math.max(1, Math.floor(+S.qty) || 1)) });
        S.gmsg = '{{plain:home.dm.items.giveDone}}'; S.gbad = false; S.pick = new Set(); document.querySelectorAll('[data-hbto]').forEach(c => { c.checked = false; }); }   // (the boxes too: the redraw reads them, readForm, #1304)
      catch (e) { S.gmsg = fail(e); S.gbad = true; }
      S.busy = false; await load();
    }
    async function takeBack(id){
      if (S.busy) return;
      S.busy = true; paint();
      try { await api('/api/dmgifts/' + encodeURIComponent(id), 'DELETE'); S.waiting = S.waiting.filter(g => g.id !== id); }
      catch (e) { if (e && e.status === 404) S.waiting = S.waiting.filter(g => g.id !== id); }
      S.busy = false; paint();
    }

    // a saved item's form from its top, where Hand out is; the focus on the form, not on Name (a phone's keyboard hid it, #1216)
    const toForm = () => { const f = document.getElementById('hbform'); if (!f) return; f.focus({ preventScroll: true });
      const y = f.getBoundingClientRect().top; if (y < 60 || y > innerHeight * 0.4) f.scrollIntoView({ block: 'start' }); };

    // ── Drawing ──
    const kindOf = f => (FILTERS.find(x => x[0] === f) || FILTERS[9])[1], rarOf = r => (RAR.find(x => x[0] === r) || [0, ''])[1];
    function listCard(){
      const all = S.list || [];
      const rows = all.map(it => '<li><button type="button" class="npcrow hbrow" data-hb="' + E(it.id) + '"' + (S.F && S.F.id === it.id ? ' aria-current="true"' : '') + '>'
        + '<span class="npcrt"><b class="npcrn">' + E(it.name) + '</b><span class="small muted">' + E([rarOf(it.rarity), kindOf(it.filter)].filter(Boolean).join(', '))
        + (it.on ? '' : '. {{plain:home.dm.items.notHere}}') + '</span></span></button></li>').join('');
      return '<section class="card npclist hblist">' + o.secH('🎁', '{{home.dm.items.title}}') + '<p class="small muted hbq0">{{home.dm.items.q0}}</p>'
        + (S.list === null ? (S.err ? o.failed('{{home.dm.items.loadFailed}}') : '<p class="muted" role="status">{{home.dm.items.loading}}</p>')
          : rows ? '<ul class="npcl"' + (S.old ? ' inert' : '') + '>' + rows + '</ul>' : '<p class="muted">{{home.dm.items.empty}}</p>')
        + (S.err ? '' : '<div class="row saverow"><button type="button" class="btn primary" id="hbnew"' + (S.list === null || S.old ? ' disabled' : '') + '>{{home.dm.items.new}}</button></div>') + '</section>';
    }
    function waitCard(){
      if (S.list === null || S.old) return '';   // not read yet, or it failed: "No gifts waiting" would be a guess
      const rows = S.waiting.map(g => { const it = g.name || '?', who = g.toName || '?';
        return '<li class="hbwait"><span class="hbwn">' + E('{{plain:home.dm.items.waitRow item=' + it + ' name=' + who + '}}') + (g.qty > 1 ? ' <span class="muted">×' + E(g.qty) + '</span>' : '') + '</span>'
          + '<button type="button" class="btn small" data-hbback="' + E(g.id) + '" aria-label="' + E('{{plain:home.dm.items.takeBackName item=' + it + ' name=' + who + '}}') + '"' + (S.busy ? ' disabled' : '') + '>{{home.dm.items.takeBack}}</button></li>'; }).join('');
      return '<section class="card hbwaitc">' + o.secH('⏳', '{{home.dm.items.waitTitle}}') + (rows ? '<ul class="hbwaitl">' + rows + '</ul>' : '<p class="muted">{{home.dm.items.waitEmpty}}</p>') + '</section>';
    }
    const sel = (id, label, opts, cur) => '<label class="dmfield"><span class="small muted">' + label + '</span><select id="' + id + '">'
      + opts.map(([v, t]) => '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select></label>';
    const field = (id, label, val, attrs) => '<label class="dmfield"><span class="small muted">' + label + '</span><input id="' + id + '" autocomplete="off" value="' + E(val) + '"' + (attrs || '') + '></label>';
    function picPart(b){
      const has = !!(S.pic && S.pic.url);
      return '<h3 class="hbsec">{{home.dm.items.secPic}}</h3><div class="hbpic">'
        + (has ? '<img src="' + E(S.pic.url) + '" alt="' + E('{{plain:home.dm.items.picAlt name=' + S.F.name + '}}') + '" width="72" height="72">' : '')
        + '<p class="small muted">{{home.dm.items.picHelp}}</p></div>'
        + '<input type="file" id="hbpicf" accept="image/jpeg,image/png,image/webp" hidden aria-label="' + E('{{plain:home.dm.items.picChoose name=' + S.F.name + '}}') + '">'
        + (S.pask ? '<div class="row saverow npcask" role="group" aria-labelledby="hbpicq"><span class="small" id="hbpicq">{{home.dm.items.picRemoveSure}}</span>'
            + '<button type="button" class="btn" id="hbpicno">{{home.dm.items.cancel}}</button><button type="button" class="btn danger" id="hbpicyes"' + b + '>{{home.dm.items.picRemove}}</button></div>'
          : '<div class="row saverow">' + (has ? '<button type="button" class="btn quiet" id="hbpicdel"' + b + '>{{home.dm.items.picRemove}}</button>' : '')
            + '<button type="button" class="btn" id="hbpicup"' + b + '>' + (has ? '{{home.dm.items.picReplace}}' : '{{home.dm.items.picHang}}') + '</button></div>')
        + (S.pmsg ? '<p class="small dmmsg' + (S.pbad ? ' bad' : '') + '" role="status">' + E(S.pmsg) + '</p>' : '');
    }
    function form(){
      const F = S.F, b = S.busy ? ' disabled' : '', n = F.text.length;
      const names = (S.book || []).filter(x => F.filter === 'Armor' ? x.k === 'armor' : F.filter === 'Weapon' ? x.k === 'weapon' : true).map(x => x.n);
      const giveOk = F.id && F.on;
      return '<section class="card npcprof hbform" id="hbform" tabindex="-1" aria-label="{{attr:home.dm.items.form}}">'
        + o.secH('🎁', F.id ? '{{home.dm.items.form}}' : '{{home.dm.items.new}}') + (S.leave && !S.leave.low ? o.leaveQ('hb') : '')
        + (giveOk ? givePart(giveOk, b) + '<h3 class="hbsec">{{home.dm.items.secItem}}</h3>' : '')
        + field('hbname', '{{home.dm.items.fName}}', F.name, ' maxlength="60"')
        + '<div class="foerow2">' + sel('hbkind', '{{home.dm.items.fKind}}', FILTERS, F.filter)
          + sel('hbrar', '{{home.dm.items.fRarity}}', [['', '{{plain:home.dm.items.rarityNone}}']].concat(RAR), F.rarity) + '</div>'
        + field('hbbase', '{{home.dm.items.fBase}}', F.base, ' maxlength="60" list="hbbases"')
        + '<datalist id="hbbases">' + names.map(x => '<option value="' + E(x) + '">').join('') + '</datalist>'
        + '<h3 class="hbsec">{{home.dm.items.secText}}</h3>'
        + '<label class="dmfield"><span class="small muted">{{home.dm.items.fText}}</span><textarea id="hbtext" class="dmjtext" rows="5" aria-describedby="hbtextn">' + E(F.text) + '</textarea>'
          + '<span class="small muted' + (n > 2000 ? ' bad' : '') + '" id="hbtextn">' + E('{{plain:home.dm.items.textCount n=' + n + '}}') + '</span></label>'
        + (F.id ? picPart(b) : '')
        + '<details class="hbmore" id="hbmore"' + (S.more ? ' open' : '') + '><summary class="hbsec">{{home.dm.items.secMore}}</summary><div class="hbmoreb">'
          + '<label class="hbcheck"><input type="checkbox" id="hbatt"' + (F.attune ? ' checked' : '') + '> {{home.dm.items.fAttune}}</label>'
          + '<div class="foerow2">' + field('hbch', '{{home.dm.items.fCharges}}', F.charges, ' type="number" inputmode="numeric" min="0" max="50" step="1"')
          + field('hbw', imp() ? '{{home.dm.items.fWeightLb}}' : '{{home.dm.items.fWeightKg}}', F.weight, ' type="number" inputmode="decimal" min="0" step="any"') + '</div>'
          + field('hbcost', '{{home.dm.items.fCost}}', F.cost, ' type="number" inputmode="decimal" min="0" step="any"') + '</div></details>'
        + (F.id && isDm() ? '<label class="hbcheck"><input type="checkbox" id="hbon"' + (F.on ? ' checked' : '') + '> {{home.dm.items.fOn}}</label>' : '')
        + '<p id="hbmsg" class="small dmmsg' + (S.bad ? ' bad' : '') + '" role="status">' + E(S.msg) + '</p>'
        + (S.leave && S.leave.low ? o.leaveQ('hb') : S.ask ? '<div class="row saverow npcask" role="group" aria-label="{{attr:home.dm.items.delete}}"><span class="small">' + E('{{plain:home.dm.items.deleteSure name=' + F.name + '}}') + '</span>'
            + '<button type="button" class="btn" id="hbdelno">{{home.dm.items.cancel}}</button><button type="button" class="btn danger solid" id="hbdelyes"' + b + '>{{home.dm.items.delete}}</button></div>'
          : '<div class="row saverow">' + (F.id && isDm() ? '<button type="button" class="btn danger" id="hbdel"' + b + '>{{home.dm.items.delete}}</button>' : '')
            + '<button type="button" class="btn" id="hbclose">{{home.dm.items.close}}</button><button type="button" class="btn primary" id="hbsave"' + b + '>{{home.dm.items.save}}</button></div>')
        + (giveOk ? '' : givePart(giveOk, b))
        + '</section>';
    }
    // Hand out: first in a saved item's form (#1216: it was 1.7 screens down on a phone), last in a new one's
    function givePart(giveOk, b){
      const msg = '<p class="small dmmsg' + (S.gbad ? ' bad' : '') + '" role="status">' + E(S.gmsg) + '</p>';
      return '<h3 class="hbsec">{{home.dm.items.giveTitle}}</h3>'
        + (!giveOk ? '<p class="small muted">{{home.dm.items.giveSaveFirst}}</p>'
          : !S.seats.length ? msg + '<p class="small muted">{{home.dm.items.giveNobody}}</p>'
          : '<div class="dmfield" role="group" aria-labelledby="hbtolab"><span class="small muted" id="hbtolab">{{home.dm.items.giveWho}}</span><div class="hbto">'
            + S.seats.map(s => '<label class="hbcheck"><input type="checkbox" data-hbto="' + E(s.id) + '"' + (S.pick.has(s.id) ? ' checked' : '') + '> ' + E(s.name || '?') + '</label>').join('') + '</div></div>'
            + field('hbqty', '{{home.dm.items.giveQty}}', S.qty, ' type="number" inputmode="numeric" min="1" max="99" step="1"')
            + msg + '<div class="row saverow"><button type="button" class="btn primary" id="hbgive"' + b + '><span aria-hidden="true">🎁</span> {{home.dm.items.give}}</button></div>');
    }
    const card = () => '<div class="dmcols dmcols-npcs dmcols-items' + (S.F ? ' open' : '') + '" id="dmitems"><div class="dmcol">' + listCard() + '</div><div class="dmcol">' + (S.F ? form() : '') + (chests ? chests.card() : '') + waitCard() + '</div></div>';

    // ── Taps and typing inside the tab (dm.js's own listener knows none of these ids) ──
    o.root.addEventListener('click', e => {
      const t = e.target.closest('#dmitems button'); if (!t || t.disabled || (S.old && t.closest('ul'))) return;   // (an old list can't be used, also in a browser without inert)
      readForm();
      const go = id => { open(id ? S.list.find(x => x.id === id) : null); o.repaint(); if (id) return toForm(); const n = document.getElementById('hbname'); if (n) n.focus(); };
      // another item, a new one or Close, while this one has unsaved changes: asks first, in the form
      if (t.dataset.hb || t.id === 'hbnew') { const id = t.dataset.hb || '';
        if (!dirty()) return go(id); if (id && id === S.F.id) return; return askLeave(() => go(id)); }
      if (t.dataset.hbback) return takeBack(t.dataset.hbback);
      switch (t.id) {
        case 'hbleaveyes': { const L = S.leave; S.leave = S.F = null; o.repaint(); return L.go(); }
        case 'hbleaveno': { const n = S.leave.low ? 'hbclose' : 'hbname'; S.leave = null; paint(); const f = document.getElementById(n); if (f) f.focus(); return; }
        case 'hbclose': { const shut = () => { S.F = null; o.repaint(); }; return dirty() ? askLeave(shut, true) : shut(); }
        case 'hbsave': return save();
        case 'hbdel': S.ask = true; paint(); { const n = document.getElementById('hbdelno'); if (n) n.focus(); } return;
        case 'hbdelno': S.ask = false; paint(); return;
        case 'hbdelyes': return del();
        case 'hbgive': return give();
        case 'hbpicup': { const f = document.getElementById('hbpicf'); f.value = ''; f.click(); return; }
        case 'hbpicdel': S.pask = true; paint(); { const n = document.getElementById('hbpicno'); if (n) n.focus(); } return;
        case 'hbpicno': S.pask = false; paint(); { const n = document.getElementById('hbpicdel'); if (n) n.focus(); } return;
        case 'hbpicyes': return setPic(null);
      }
    });
    o.root.addEventListener('input', e => {
      const t = e.target; if (t.closest('#hbform')) readForm();   // kept as typed: a redraw of the whole page (🎲 Your dice) took it (#1109)
      if (t.id === 'hbtext') { const n = t.value.length, c = document.getElementById('hbtextn'); if (c) { c.textContent = '{{plain:home.dm.items.textCount n=' + n + '}}'; c.classList.toggle('bad', n > 2000); } }
    });
    o.root.addEventListener('change', e => { if (e.target.id === 'hbkind') paint();   // the base list follows the kind
      if (e.target.id === 'hbpicf' && e.target.files && e.target.files[0]) setPic(e.target.files[0]); });   // (a picture chosen: it goes up at once)
    // for dm.js: the item form's unsaved changes, else the chest's (#1159); with both, the one asks and then the other
    const chestDirty = () => !!chests && chests.dirty();
    return { card, load, dirty: () => dirty() || chestDirty(), askLeave: go => dirty() || !chestDirty() ? askLeave(go) : chests.askLeave(go),
      field: () => dirty() ? 'hbname' : 'chname' };   // where the unsaved text is, to go back to it
  } };
})();
