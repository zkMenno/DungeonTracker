// ── DM enemies (loaded by /dm.html before web/dm.js; spec: the D&D project doc claude/spec-dm-enemies.md) ──────────
// The enemy tracker on the DM screen. Two cards:
//   👹 Enemies in the fight: one row per enemy copy (name, AC, an HP bar). Tap a row to open it: change its HP
//      (damage or heal), roll one of its attacks and then the damage, an advantage / disadvantage switch, its notes,
//      and Remove. At 0 HP a copy says "Down" and drops out of the turn order (dm.js asks alive() for each row).
//      "Roll initiative" rolls one d20 for each type of enemy not rolled yet (a group, like the 2024 optional rule),
//      or one per copy with the Each switch; the roll goes out as an ordinary DM roll labelled "Initiative <name>",
//      so the turn order (and the players' strip) picks it up like any other.
//   📖 My enemies: the DM's list of enemy types, saved on this device: name, AC, HP (a number, plus an optional dice
//      formula to roll each copy's HP), initiative bonus, up to 6 attacks (name, to-hit, damage like 1d6+2) and a notes
//      line. A form to make or change one; "Add to fight" puts 1–12 copies into the fight.
//   📖 Monster book (inside My enemies): the SRD 5.2 (2024 rules) and 5.1 (2014 rules) monsters, searched by name and
//      challenge rating; "Add to fight" puts copies straight into the fight, "Save to my list" keeps one in My enemies.
//      The two lists are static files (data/monsters-<year>.json, built by tools/monsters.py, fetched when the book
//      is opened and kept by the service worker); a monster brings its attacks, hit point dice and the rest of its
//      stat block as text (the row's "Stat block" button).
// Nothing here goes to the server except the dice: attacks, damage and initiative use the existing POST /api/roll
// (the server makes every roll, hidden behind the screen by default). Enemy HP is never sent to anyone. HP rolled
// for a copy is the one roll made on this device (crypto random): it is private bookkeeping, not a roll at the table.
// Rate limit to keep in mind: the server shares 15 rolls a minute per player at a table; initiative is therefore one
// roll per type by default, and "Each" is limited to 12 copies at a time (more falls back to one per type).
// Saved on this device (wrapped, cleaned when read: shape, numbers clamped, text cut, "<" replaced):
//   dm-foes-lib          the list of enemy types (60 at most; a monster from the book keeps its stat block text)
//   dm-foes-fight-<id>   the fight at table <id>: types (copied when deployed, so editing the list mid-fight changes
//                        nothing), copies (40 at most), numbering, and which copies each initiative row stands for
// dm.js hands over what this needs in init({api, err, esc, store, secH, table, repaint, order}); every value that is
// drawn goes through esc(). No inline script, no outside source.
(() => {
  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const ASSET_V = /*__ASSET_V__*/{};   // path → content hash of the monster files, filled in by tools/build.js (as in web/sheet-boot.js)
  const withV = p => ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p;
  const MAX_LIB = 60, MAX_COPIES = 40, MAX_DEPLOY = 12, MAX_ATK = 6;
  let H = null;
  const S = { lib: [], fight: null, tid: '', form: null, open: '', amt: '', deploy: {}, mode: {}, last: {},
    hid: true, rollHp: false, each: false, busy: false, msg: '', ask: '', stat: '', bookOpen: false,
    book: { ed: '2024', q: '', cr: '', n: 1, shown: 40, data: {}, load: '', err: '', msg: '' } };

  // ── Small helpers ──────────────────────────────────────────────────────────────────────
  const num = (v, lo, hi, d) => { v = Math.round(+v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  // text: no "<", no half emoji (a lone surrogate would make PocketBase refuse a whole request), cut by code point
  const txt = (s, n) => Array.from(String(s == null ? '' : s).replace(/</g, '‹').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/\s+/g, ' ').trim()).slice(0, n).join('');
  // text that keeps its line breaks (a monster's stat block): same cleaning as txt
  const longTxt = (s, n) => Array.from(String(s == null ? '' : s).replace(/</g, '‹').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()).slice(0, n).join('');
  const newId = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  const goodId = s => typeof s === 'string' && /^[a-z0-9]{4,12}$/.test(s);
  const sgn = n => (n < 0 ? '−' : '+') + Math.abs(n);
  const rnd = s => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % s);
  // "1d6+2", "2d8 + 1d4 − 1", "7": {dice:[{n,s}], mod}, or null when it can't be rolled (a side we have no die for,
  // too many dice, nothing in it). Damage goes to the server's dice (at most 20 of a kind, 40 in all, 6 kinds, a
  // modifier of ±50); hit point dice (hp) are rolled here (99 of a kind, 300 in all, 7 kinds, ±999).
  function parseDmg(str, hp){
    const L = hp ? { n: 99, all: 300, kinds: 7, mod: 999 } : { n: 20, all: 40, kinds: 6, mod: 50 };
    const s = String(str == null ? '' : str).replace(/[−–]/g, '-').replace(/\s+/g, '').toLowerCase();
    if (!s || s.length > 40 || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) return null;
    const by = {}; let mod = 0, total = 0;
    for (const m of s.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
      const neg = m[1] === '-';
      if (m[3]) { const n = m[2] === '' ? 1 : +m[2], sd = +m[3]; if (neg || !SIDES.includes(sd) || n < 1 || n > L.n) return null; by[sd] = (by[sd] || 0) + n; total += n; if (by[sd] > L.n || total > L.all) return null; }
      else mod += neg ? -m[4] : +m[4];
    }
    const dice = SIDES.filter(x => by[x]).map(x => ({ n: by[x], s: x }));
    if (dice.length > L.kinds || Math.abs(mod) > L.mod) return null;   // (the server's limits: table_utils.js)
    return dice.length || mod ? { dice, mod } : null;
  }

  // ── Saved state ────────────────────────────────────────────────────────────────────────
  function cleanType(o){
    if (!o || typeof o !== 'object') return null;
    const atk = (Array.isArray(o.atk) ? o.atk : []).slice(0, MAX_ATK).map(a => ({ n: txt(a && a.n, 40), hit: num(a && a.hit, -20, 40, 0), dmg: a && parseDmg(a.dmg) ? txt(a.dmg, 40) : '' })).filter(a => a.n);
    return { id: goodId(o.id) ? o.id : newId(), name: txt(o.name, 60) || '?', ac: num(o.ac, 0, 40, 10), hp: num(o.hp, 1, 9999, 1),
      hpf: parseDmg(o.hpf, true) ? txt(o.hpf, 20) : '', ib: num(o.ib, -10, 30, 0), atk, notes: txt(o.notes, 400),
      x: longTxt(o.x, 2600), src: txt(o.src, 50), cr: txt(o.cr, 6), kind: txt(o.kind, 60) };
  }
  function cleanFight(o){
    const f = { types: Object.create(null), copies: [], num: Object.create(null), init: Object.create(null) };   // no inherited keys: a monster named "constructor" must not find one
    if (!o || typeof o !== 'object') return f;
    for (const k of Object.keys(o.types || {}).slice(0, MAX_LIB)) { const t = cleanType(Object.assign({}, o.types[k], { id: k })); if (t && goodId(k)) f.types[k] = t; }
    for (const c of (Array.isArray(o.copies) ? o.copies : []).slice(0, MAX_COPIES)) {
      if (!c || !goodId(c.id) || !f.types[c.t]) continue;
      const max = num(c.max, 1, 9999, 1);
      f.copies.push({ id: c.id, t: c.t, name: txt(c.name, 60) || '?', max, hp: num(c.hp, 0, max, max) });
    }
    for (const k of Object.keys(o.num || {})) if (f.types[k]) f.num[k] = num(o.num[k], 0, 999, 0);
    for (const k of Object.keys(o.init || {}).slice(0, 60)) { const ids = (Array.isArray(o.init[k]) ? o.init[k] : []).filter(i => f.copies.some(c => c.id === i)); if (ids.length) f.init[txt(k, 80).toLowerCase()] = ids; }
    return f;
  }
  const getJ = k => { try { return JSON.parse(H.store.get(k) || 'null'); } catch (_) { return null; } };
  const fightKey = () => 'dm-foes-fight-' + S.tid;
  function ensure(){
    const tid = H.table() || '';
    if (S.fight && S.tid === tid) return;
    S.tid = tid; S.busy = false; S.open = ''; S.form = null; S.last = {}; S.mode = {}; S.ask = ''; S.msg = '';
    if (!S.libRead) { S.libRead = true; const l = getJ('dm-foes-lib'); S.lib = (Array.isArray(l) ? l : []).slice(0, MAX_LIB).map(cleanType).filter(Boolean); }
    S.fight = cleanFight(tid ? getJ(fightKey()) : null);
  }
  const saveLib = () => H.store.set('dm-foes-lib', JSON.stringify(S.lib));
  const saveFight = () => { if (S.tid) H.store.set(fightKey(), JSON.stringify(S.fight)); };

  // ── Rolling ────────────────────────────────────────────────────────────────────────────
  // one roll through the server; returns {vals, d20, total} (or throws). Labels are cut like the DM tray's.
  const roll = (tid, dice, mod, label, kind, hide, mode) => H.api('/api/roll', { table: tid, dice, mode: mode || '', mod, label: txt(label, 80), kind, to: hide ? 'dm' : 'table' });
  const d20Pick = r => r.d20 ? +r.d20.pick : +((r.vals || [])[0] || [])[0];
  const alive = c => c.hp > 0;
  const copyOf = id => S.fight.copies.find(c => c.id === id);

  async function rollInitiative(){
    const f = S.fight, todo = f.copies.filter(c => !Object.values(f.init).some(ids => ids.includes(c.id)));
    if (!todo.length || S.busy) return;
    const byType = {}; todo.forEach(c => (byType[c.t] = byType[c.t] || []).push(c));
    const jobs = [];
    for (const t of Object.keys(byType)) {
      const list = byType[t], ty = f.types[t];
      if (S.each && todo.length <= MAX_DEPLOY) list.forEach(c => jobs.push({ name: c.name, ids: [c.id], ib: ty.ib }));
      else jobs.push({ name: list.length > 1 ? ty.name + ' ×' + list.length : list[0].name, ids: list.map(c => c.id), ib: ty.ib });
    }
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      for (const j of jobs) {
        if (S.tid !== tid || S.fight !== f) break;   // the DM moved to another table, or cleared the fight
        await roll(tid, [{ n: 1, s: 20 }], j.ib, 'Initiative ' + j.name, 'init', false);
        const key = txt('Initiative ' + j.name, 80).replace(/^initiative\b[\s:·-]*/i, '').toLowerCase();
        f.init[key] = Array.from(new Set((f.init[key] || []).concat(j.ids)));
        saveFight();
      }
    } catch (e) { S.msg = navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}'; }
    S.busy = false; H.repaint(); H.order();
  }
  async function attack(c, i){
    const ty = S.fight.types[c.t], a = ty && ty.atk[i]; if (!a || S.busy) return;
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      const m = S.mode[c.id] || '';
      const r = await roll(tid, [{ n: 1, s: 20 }], a.hit, c.name + ': ' + a.n, 'other', S.hid, m);
      if (S.tid !== tid) return;
      const p = d20Pick(r);
      S.last[c.id] = { i, name: a.n, hit: { total: +r.total, pick: p, mode: m, vals: r.d20 ? r.d20.dice.map(Number) : [p] }, dmg: null };
      S.mode[c.id] = '';
    } catch (e) { S.msg = navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}'; }
    S.busy = false; H.repaint();
  }
  async function damage(c){
    const L = S.last[c.id], ty = S.fight.types[c.t], a = ty && L && ty.atk[L.i], p = a && parseDmg(a.dmg); if (!p || S.busy) return;
    const crit = L.hit.pick === 20;   // a natural 20 doubles the damage dice (not the modifier)
    let room = 40 - p.dice.reduce((t, d) => t + d.n, 0);   // the server takes 40 dice in all, so a crit doubles what fits
    const dice = p.dice.map(d => { const extra = crit ? Math.max(0, Math.min(d.n, 20 - d.n, room)) : 0; room -= extra; return { n: d.n + extra, s: d.s }; });
    if (!dice.length) { L.dmg = { total: p.mod, crit }; return H.repaint(); }   // a flat number ("1") needs no roll
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      const r = await roll(tid, dice, p.mod, c.name + ': ' + a.n + ' ' + '{{plain:home.dm.foes.dmgWord}}' + (crit ? ' (' + '{{plain:home.dm.foes.crit}}' + ')' : ''), 'other', S.hid);
      if (S.tid !== tid) return;
      L.dmg = { total: +r.total, crit };
    } catch (e) { S.msg = navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}'; }
    S.busy = false; H.repaint();
  }

  // ── Changing the fight ─────────────────────────────────────────────────────────────────
  // n copies of a type already in the fight's types; returns how many went in (0 when the fight is full)
  function deployType(tid, want){
    const f = S.fight, ty = f.types[tid]; if (!ty) return 0;
    const n = Math.min(num(want, 1, MAX_DEPLOY, 1), MAX_COPIES - f.copies.length);
    if (n < 1) { S.msg = '{{plain:home.dm.foes.full}}'; S.book.msg = S.msg; return 0; }
    const pf = ty.hpf && S.rollHp ? parseDmg(ty.hpf, true) : null;
    for (let k = 0; k < n; k++) {
      f.num[tid] = (f.num[tid] || 0) + 1;
      let max = ty.hp;
      if (pf) max = Math.max(1, pf.dice.reduce((t, d) => { let s = 0; for (let j = 0; j < d.n; j++) s += rnd(d.s); return t + s; }, pf.mod));
      f.copies.push({ id: newId(), t: tid, name: txt(ty.name + ' ' + f.num[tid], 60), max: num(max, 1, 9999, 1), hp: num(max, 1, 9999, 1) });
    }
    S.msg = ''; saveFight(); return n;
  }
  function deployTypes(tid){
    const ty = S.lib.find(t => t.id === tid); if (!ty) return;
    S.fight.types[tid] = Object.assign({}, ty);
    deployType(tid, S.deploy[tid]);
  }
  // ── The monster book ───────────────────────────────────────────────────────────────────
  const crNum = c => { const m = /^(\d+)\/(\d+)$/.exec(c); return m ? +m[1] / +m[2] : +c || 0; };
  const BANDS = { a: [0, 0.5], b: [1, 4], c: [5, 10], d: [11, 16], e: [17, 99] };
  async function loadBook(ed){
    const B = S.book; if (B.data[ed] || B.load === ed) return;
    B.load = ed; B.err = ''; H.repaint();
    try {
      const r = await fetch(withV('/monsters-' + ed + '.json')); if (!r.ok) throw new Error('status');
      const j = await r.json();
      B.data[ed] = { lic: txt(j && j.lic, 300), m: (Array.isArray(j && j.m) ? j.m : []).slice(0, 800).filter(e => e && typeof e.n === 'string' && typeof e.i === 'string' && Array.isArray(e.a) && e.a.every(Array.isArray)) };
    } catch (_) { B.err = '{{plain:home.dm.foes.bookFailed}}'; }
    B.load = '';
    const el = document.querySelector('#foebres');   // only the results: a full repaint would drop focus from the search box
    if (el && S.book.ed === ed) el.innerHTML = B.data[ed] ? bookRows() : '<p class="small dmmsg bad" role="alert">' + esc(B.err) + '</p>'; else H.repaint();
  }
  const found = () => {
    const B = S.book, D = B.data[B.ed]; if (!D) return [];
    const q = B.q.trim().toLowerCase(), band = BANDS[B.cr];
    return D.m.filter(m => (!q || m.n.toLowerCase().includes(q)) && (!band || (crNum(m.cr) >= band[0] && crNum(m.cr) <= band[1])));
  };
  const typeFromBook = (m, ed) => cleanType({ name: m.n, ac: m.ac, hp: m.hp, hpf: m.hf || '', ib: m.ib, atk: m.a.map(a => ({ n: a[0], hit: a[1], dmg: a[2] })),
    x: m.x, src: ed + ':' + m.i, cr: m.cr, kind: [m.s, m.t].filter(Boolean).join(' ') });
  function fromBook(key, toFight){
    const B = S.book, k = key.indexOf(':'), ed = key.slice(0, k), m = (B.data[ed] ? B.data[ed].m : []).find(e => e.i === key.slice(k + 1)); if (!m) return;
    const ty = typeFromBook(m, ed);
    if (!toFight) {
      if (S.lib.some(t => t.src === ty.src)) B.msg = '{{plain:home.dm.foes.bookHave name=' + ty.name + '}}';
      else if (S.lib.length >= MAX_LIB) B.msg = '{{plain:home.dm.foes.libFull}}';
      else { S.lib.push(ty); saveLib(); B.msg = '{{plain:home.dm.foes.bookSaved name=' + ty.name + '}}'; }
      return;
    }
    const f = S.fight; let tid = Object.keys(f.types).find(t => f.types[t].src === ty.src);
    if (!tid) { if (Object.keys(f.types).length >= MAX_LIB) { B.msg = '{{plain:home.dm.foes.full}}'; return; } tid = ty.id; f.types[tid] = ty; }
    const n = deployType(tid, B.n);
    if (n) B.msg = '{{plain:home.dm.foes.bookAdded n=' + n + ' name=' + ty.name + '}}';
  }
  function setHp(c, delta){
    const was = alive(c); c.hp = num(c.hp + delta, 0, c.max, c.hp); saveFight();
    if (was !== alive(c)) { H.repaint(); H.order(); } else H.repaint();
  }
  function removeCopy(id){
    const f = S.fight, c = copyOf(id), was = c && alive(c);
    f.copies = f.copies.filter(x => x.id !== id);
    for (const k of Object.keys(f.init)) { f.init[k] = f.init[k].filter(i => i !== id); if (!f.init[k].length) delete f.init[k]; }
    S.open = ''; S.last = {}; saveFight(); H.repaint(); if (was) H.order();
  }

  // ── The form for one enemy type ────────────────────────────────────────────────────────
  const blank = () => ({ keep: {}, id: '', name: '', ac: '', hp: '', hpf: '', ib: '', notes: '', atk: [{ n: '', hit: '', dmg: '' }], err: '' });
  const formFrom = t => ({ keep: { x: t.x, src: t.src, cr: t.cr, kind: t.kind }, id: t.id, name: t.name, ac: String(t.ac), hp: String(t.hp), hpf: t.hpf, ib: String(t.ib), notes: t.notes, atk: t.atk.map(a => ({ n: a.n, hit: String(a.hit), dmg: a.dmg })).concat(t.atk.length ? [] : [{ n: '', hit: '', dmg: '' }]), err: '' });
  function readForm(box){
    const F = S.form; if (!F) return;
    const v = id => { const el = box.querySelector('#' + id); return el ? el.value : ''; };
    F.name = v('foename'); F.ac = v('foeac'); F.hp = v('foehp'); F.hpf = v('foehpf'); F.ib = v('foeib'); F.notes = v('foenotes');
    F.atk = F.atk.map((a, i) => ({ n: v('foean' + i), hit: v('foeah' + i), dmg: v('foead' + i) }));
  }
  function saveForm(){
    const F = S.form; if (!F) return;
    if (!txt(F.name, 60)) { F.err = '{{plain:home.dm.foes.errName}}'; return; }
    if (!(+F.hp >= 1)) { F.err = '{{plain:home.dm.foes.errHp}}'; return; }
    if (F.hpf.trim() && !parseDmg(F.hpf, true)) { F.err = '{{plain:home.dm.foes.errDice}}'; return; }
    const bad = F.atk.find(a => a.n.trim() && a.dmg.trim() && !parseDmg(a.dmg));
    if (bad) { F.err = '{{plain:home.dm.foes.errDice}}'; return; }
    const isNew = !F.id;
    if (isNew && S.lib.length >= MAX_LIB) { F.err = '{{plain:home.dm.foes.libFull}}'; return; }
    const t = cleanType({ x: F.keep.x, src: F.keep.src, cr: F.keep.cr, kind: F.keep.kind, id: F.id || newId(), name: F.name, ac: F.ac, hp: F.hp, hpf: F.hpf, ib: F.ib, notes: F.notes, atk: F.atk });
    if (isNew) S.lib.push(t); else S.lib = S.lib.map(x => x.id === t.id ? t : x);
    saveLib(); S.form = null;
  }

  // ── Drawing ────────────────────────────────────────────────────────────────────────────
  const esc = s => H.esc(s);
  const modeWord = m => m === 'adv' ? '{{home.dm.adv}}' : m === 'dis' ? '{{home.dm.dis}}' : '{{home.dm.normal}}';
  const sw = (id, on, title, help) => '<button type="button" class="dmhid" id="' + id + '" role="switch" aria-checked="' + on + '"><span class="dmsw" aria-hidden="true"><span></span></span><span><b>' + title + '</b><span class="small muted">' + help + '</span></span></button>';
  const ask = (id, text, noId, yesAttr, yesText) => '<div class="dmask" role="group" aria-labelledby="' + id + '"><p class="small" id="' + id + '">' + text + '</p><div class="row saverow"><button type="button" class="btn" id="' + noId + '">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" ' + yesAttr + '>' + yesText + '</button></div></div>';

  function resultHtml(c, ty){
    const L = S.last[c.id], a = ty.atk[L.i], hit = L.hit, p = a && parseDmg(a.dmg);
    const dice = hit.vals.map(v => hit.mode && v !== hit.pick ? '<s>' + v + '</s>' : '<b>' + v + '</b>').join(' ');
    const tag = hit.pick === 20 ? ' {{home.dm.foes.nat20}}' : hit.pick === 1 ? ' {{home.dm.foes.nat1}}' : '';
    return '<div class="foeres' + (hit.pick === 20 ? ' nat20' : hit.pick === 1 ? ' nat1' : '') + '" role="status"><span class="foeresn">' + esc(L.name) + '</span>'
      + '<span class="foeresd muted small">' + dice + ' ' + sgn(a ? a.hit : 0) + tag + '</span><b class="foetot">' + (+hit.total) + '</b>'
      + (p ? '<button type="button" class="btn primary" data-foedmg="' + c.id + '"' + (S.busy ? ' disabled' : '') + '>' + (L.dmg ? '{{home.dm.foes.again}}' : '{{home.dm.foes.damage}}') + ' ' + esc(a.dmg) + '</button>' : '')
      + (L.dmg ? '<span class="foedmg"><b>' + (+L.dmg.total) + '</b> {{home.dm.foes.dmgWord}}' + (L.dmg.crit ? ' ({{home.dm.foes.crit}})' : '') + '</span>' : '') + '</div>';
  }
  function rowHtml(c){
    const ty = S.fight.types[c.t], open = S.open === c.id, down = !alive(c);
    let h = '<li class="foerow' + (down ? ' down' : '') + (open ? ' open' : '') + '"><button type="button" class="foehead" data-foe="' + c.id + '" aria-expanded="' + open + '">'
      + '<span class="foename">' + esc(c.name) + '</span><span class="foeac">{{home.dm.foes.acShort ac=' + (+ty.ac) + '}}</span>'
      + '<span class="foehp">' + (down ? '<b>{{home.dm.foes.down}}</b>' : '<b>' + (+c.hp) + '</b> / ' + (+c.max)) + '</span>'
      + '<span class="foebar" aria-hidden="true"><span style="transform:scaleX(' + (c.hp / c.max).toFixed(3) + ')"></span></span></button>';
    if (open) {
      h += '<div class="foebody"><div class="foehpedit"><label class="small muted" for="foeamt">{{home.dm.foes.amount}}</label>'
        + '<input id="foeamt" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" value="' + esc(S.amt) + '" placeholder="0">'
        + '<button type="button" class="btn" data-foeheal="' + c.id + '">{{home.dm.foes.heal}}</button>'
        + '<button type="button" class="btn danger solid" data-foehurt="' + c.id + '">{{home.dm.foes.hurt}}</button></div>';
      if (ty.atk.length) h += '<div class="foeatks">' + ty.atk.map((a, i) => '<button type="button" class="btn" data-foeatk="' + c.id + ':' + i + '"' + (S.busy ? ' disabled' : '') + '>' + esc(a.n) + ' ' + sgn(a.hit) + '</button>').join('')
        + '<button type="button" class="btn quiet" data-foemode="' + c.id + '">' + modeWord(S.mode[c.id] || '') + '</button></div>';
      if (S.last[c.id]) h += resultHtml(c, ty);
      if (ty.notes) h += '<p class="small muted foenotes">' + esc(ty.notes) + '</p>';
      if (ty.x) h += '<div class="row saverow"><button type="button" class="btn quiet" data-foestat="' + c.id + '" aria-expanded="' + (S.stat === c.id) + '">'
        + (S.stat === c.id ? '{{home.dm.foes.statHide}}' : '{{home.dm.foes.statShow}}') + '</button></div>' + (S.stat === c.id ? '<pre class="foestat small">' + esc(ty.x) + '</pre>' : '');
      h += S.ask === c.id ? ask('foeask', '{{home.dm.foes.removeSure name=' + esc(c.name) + '}}', 'foeaskno', 'data-foeaskyes="' + c.id + '"', '{{home.dm.foes.remove}}')
        : '<div class="row saverow"><button type="button" class="btn quiet" data-foeremove="' + c.id + '">{{home.dm.foes.remove}}</button></div>';
      h += '</div>';
    }
    return h + '</li>';
  }
  function fightCard(){
    const f = S.fight, todo = f.copies.filter(c => !Object.values(f.init).some(ids => ids.includes(c.id)));
    return '<section class="card dmfoe" id="dmfight2">' + H.secH('👹', '{{home.dm.foes.fightTitle}}')
      + (f.copies.length ? '<ul class="foelist">' + f.copies.map(rowHtml).join('') + '</ul>' : '<p class="muted">{{home.dm.foes.fightEmpty}}</p>')
      + (S.msg ? '<p class="small dmmsg bad" role="status">' + esc(S.msg) + '</p>' : '')
      + (f.copies.length ? sw('foehid', S.hid, '{{home.dm.foes.hidTitle}}', '{{home.dm.foes.hidHelp}}') + sw('foeeach', S.each, '{{home.dm.foes.eachTitle}}', '{{home.dm.foes.eachHelp}}')
        + '<p class="small muted">{{home.dm.foes.initHelp}}</p>'
        + (S.ask === 'clear' ? ask('foeaskc', '{{home.dm.foes.clearSure}}', 'foeaskno', 'id="foeclearyes"', '{{home.dm.foes.clear}}')
          : '<div class="row saverow"><button type="button" class="btn" id="foeclear">{{home.dm.foes.clear}}</button><button type="button" class="btn primary" id="foeinit"' + (todo.length && !S.busy ? '' : ' disabled') + '>🎲 {{home.dm.foes.rollInit}}</button></div>') : '')
      + '</section>';
  }
  const fld = (id, label, val, extra) => '<label class="dmfield"><span class="small muted">' + label + '</span><input id="' + id + '" autocomplete="off" value="' + esc(val) + '" ' + (extra || '') + '></label>';
  function formHtml(){
    const F = S.form, n = (id, label, val, ph) => fld(id, label, val, 'type="number" inputmode="numeric" placeholder="' + ph + '"');
    return '<div class="foeform" role="group" aria-label="{{attr:home.dm.foes.formTitle}}">'
      + fld('foename', '{{home.dm.foes.fName}}', F.name, 'maxlength="60"')
      + '<div class="foerow3">' + n('foeac', '{{home.dm.foes.fAc}}', F.ac, '12') + n('foehp', '{{home.dm.foes.fHp}}', F.hp, '7') + n('foeib', '{{home.dm.foes.fInit}}', F.ib, '+2') + '</div>'
      + fld('foehpf', '{{home.dm.foes.fHpf}}', F.hpf, 'maxlength="20" placeholder="2d6"')
      + '<p class="small muted foeatkh">{{home.dm.foes.fAtks}}</p>'
      + F.atk.map((a, i) => '<div class="foeatkrow">' + fld('foean' + i, '{{home.dm.foes.fAtkName}}', a.n, 'maxlength="40"') + n('foeah' + i, '{{home.dm.foes.fAtkHit}}', a.hit, '+4') + fld('foead' + i, '{{home.dm.foes.fAtkDmg}}', a.dmg, 'maxlength="40" placeholder="1d6+2"') + '</div>').join('')
      + (F.atk.length < MAX_ATK ? '<div class="row saverow"><button type="button" class="btn small" id="foeaddatk">{{home.dm.foes.addAtk}}</button></div>' : '')
      + fld('foenotes', '{{home.dm.foes.fNotes}}', F.notes, 'maxlength="400"')
      + (F.err ? '<p class="small dmmsg bad" role="alert">' + esc(F.err) + '</p>' : '')
      + (S.ask === 'del' ? ask('foeaskd', '{{home.dm.foes.deleteSure name=' + esc(F.name) + '}}', 'foeaskno', 'id="foedelyes"', '{{home.dm.foes.delete}}')
        : '<div class="row saverow">' + (F.id ? '<button type="button" class="btn quiet" id="foedel">{{home.dm.foes.delete}}</button>' : '') + '<button type="button" class="btn" id="foecancel">{{home.dm.cancel}}</button>'
          + '<button type="button" class="btn primary" id="foesave">{{home.dm.foes.inscribe}} <span class="okmk" aria-hidden="true">✓</span></button></div>')
      + '</div>';
  }
  const bookRows = () => {
    const B = S.book, all = found(), list = all.slice(0, B.shown), lic = B.data[B.ed] && B.data[B.ed].lic ? '<p class="small muted">' + esc(B.data[B.ed].lic) + '</p>' : '';
    if (!list.length) return '<p class="muted">{{home.dm.foes.bookNone}}</p>' + lic;
    return '<ul class="foelist">' + list.map(m => '<li class="foetype"><div class="foetn"><b>' + esc(m.n) + '</b><span class="small muted">{{home.dm.foes.bookMeta cr=' + esc(m.cr) + ' kind=' + esc([m.s, m.t].filter(Boolean).join(' ')) + ' ac=' + (+m.ac) + ' hp=' + (+m.hp) + '}}</span></div>'
      + '<div class="foetctl"><button type="button" class="btn small" data-foebsave="' + esc(B.ed + ':' + m.i) + '">{{home.dm.foes.bookSave}}</button>'
      + '<button type="button" class="btn primary" data-foebadd="' + esc(B.ed + ':' + m.i) + '">{{home.dm.foes.bookAdd}}</button></div></li>').join('') + '</ul>'
      + (all.length > list.length ? '<div class="row saverow"><button type="button" class="btn" id="foebmore">{{home.dm.foes.bookMore left=' + (all.length - list.length) + '}}</button></div>' : '') + lic;
  };
  function bookHtml(){
    const B = S.book, D = B.data[B.ed];
    return '<div class="foebook" role="group" aria-label="{{attr:home.dm.foes.bookTitle}}">'
      + '<div class="foeeds" role="group" aria-label="{{attr:home.dm.foes.bookEd}}">' + ['2024', '2014'].map(ed => '<button type="button" class="btn small' + (B.ed === ed ? ' primary' : '') + '" data-foeed="' + ed + '" aria-pressed="' + (B.ed === ed) + '">' + (ed === '2024' ? '{{home.dm.foes.ed2024}}' : '{{home.dm.foes.ed2014}}') + '</button>').join('') + '</div>'
      + '<div class="foerow3">' + fld('foebq', '{{home.dm.foes.bookSearch}}', B.q, 'type="search" maxlength="40" placeholder="{{attr:home.dm.foes.bookSearchPh}}"')
      + '<label class="dmfield"><span class="small muted">{{home.dm.foes.bookCr}}</span><select id="foebcr">' + [
        ['', '{{home.dm.foes.crAll}}'], ['a', '{{home.dm.foes.crA}}'], ['b', '{{home.dm.foes.crB}}'], ['c', '{{home.dm.foes.crC}}'], ['d', '{{home.dm.foes.crD}}'], ['e', '{{home.dm.foes.crE}}']
      ].map(o => '<option value="' + o[0] + '"' + (B.cr === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>'
      + '<div class="foebn"><span class="small muted">{{home.dm.foes.bookCount}}</span><span class="frmod"><button type="button" class="btn small" data-foebn="-1" aria-label="{{attr:home.dm.foes.fewer}}">−</button><b>' + B.n + '</b><button type="button" class="btn small" data-foebn="1" aria-label="{{attr:home.dm.foes.more}}">+</button></span></div>'
      + (B.msg ? '<p class="small dmmsg" role="status">' + esc(B.msg) + '</p>' : '')
      + '<div id="foebres">' + (D ? bookRows() : B.err ? '<p class="small dmmsg bad" role="alert">' + esc(B.err) + '</p>' : '<p class="muted" role="status">{{home.dm.foes.bookLoading}}</p>') + '</div>'
      + '<div class="row saverow"><button type="button" class="btn" id="foebclose">{{home.dm.foes.bookClose}}</button></div></div>';
  }
  function libCard(){
    const lib = S.lib;
    return '<section class="card dmlib" id="dmlib">' + H.secH('📖', '{{home.dm.foes.libTitle}}')
      + (S.form ? formHtml()
        : (lib.length ? '<ul class="foelist">' + lib.map(t => '<li class="foetype"><div class="foetn"><b>' + esc(t.name) + '</b><span class="small muted">{{home.dm.foes.stats ac=' + (+t.ac) + ' hp=' + (+t.hp) + '}}</span></div>'
            + '<div class="foetctl"><button type="button" class="btn small" data-foeedit="' + t.id + '">{{home.dm.foes.edit}}</button>'
            + '<span class="frmod"><button type="button" class="btn small" data-foedn="' + t.id + '" aria-label="{{attr:home.dm.foes.fewer}}">−</button><b>' + num(S.deploy[t.id], 1, MAX_DEPLOY, 1) + '</b><button type="button" class="btn small" data-foeup="' + t.id + '" aria-label="{{attr:home.dm.foes.more}}">+</button></span>'
            + '<button type="button" class="btn primary" data-foeadd="' + t.id + '">{{home.dm.foes.add}}</button></div></li>').join('') + '</ul>'
          + (lib.some(t => t.hpf) ? sw('foerollhp', S.rollHp, '{{home.dm.foes.rollHpTitle}}', '{{home.dm.foes.rollHpHelp}}') : '')
          : '<p class="muted">{{home.dm.foes.libEmpty}}</p>')
        + (S.bookOpen ? bookHtml() : '')
        + '<div class="row saverow">' + (S.bookOpen ? '' : '<button type="button" class="btn" id="foebook">{{home.dm.foes.bookOpen}}</button>') + '<button type="button" class="btn primary" id="foenew">{{home.dm.foes.new}}</button></div>')
      + '</section>';
  }
  const card = () => { ensure(); return '<div id="dmfoes">' + fightCard() + libCard() + '</div>'; };
  // dm.js asks for each monster row of the turn order (key = its name, lower case): false when everything it stands for is down or gone
  const aliveRow = key => { ensure(); const ids = S.fight.init[key]; return !Array.isArray(ids) || ids.map(copyOf).filter(Boolean).some(alive); };

  // ── Taps ───────────────────────────────────────────────────────────────────────────────
  function bind(box){
    const amt = () => { const el = box.querySelector('#foeamt'); return el ? num(String(el.value).replace(/\D/g, ''), 0, 9999, 0) : 0; };
    const focus = sel => { const el = box.querySelector(sel); if (el) el.focus(); };
    const redrawRes = () => { const el = box.querySelector('#foebres'); if (el && S.book.data[S.book.ed]) el.innerHTML = bookRows(); };
    box.addEventListener('input', e => {
      if (e.target.id === 'foeamt') S.amt = e.target.value;
      if (e.target.id === 'foebq') { S.book.q = txt(e.target.value, 40); S.book.shown = 40; S.book.msg = ''; redrawRes(); }
    });
    box.addEventListener('change', e => { if (e.target.id === 'foebcr') { S.book.cr = BANDS[e.target.value] ? e.target.value : ''; S.book.shown = 40; S.book.msg = ''; H.repaint(); focus('#foebcr'); } });
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'foeamt') { e.preventDefault(); const c = copyOf(S.open); if (c && amt()) { setHp(c, -amt()); S.amt = ''; H.repaint(); } } });
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled || !b.closest('#dmfoes')) return;
      ensure(); const d = b.dataset;
      if (S.form && b.closest('#dmlib')) readForm(box);
      if (d.foe) { S.open = S.open === d.foe ? '' : d.foe; S.amt = ''; S.ask = ''; return H.repaint(); }
      if (d.foehurt || d.foeheal) { const c = copyOf(d.foehurt || d.foeheal), a = amt(); if (!c || !a) return; S.amt = ''; return setHp(c, d.foehurt ? -a : a); }
      if (d.foeatk) { const [id, i] = d.foeatk.split(':'), c = copyOf(id); if (c) attack(c, +i); return; }
      if (d.foedmg) { const c = copyOf(d.foedmg); if (c) damage(c); return; }
      if (d.foemode) { const m = S.mode[d.foemode] || ''; S.mode[d.foemode] = m === '' ? 'adv' : m === 'adv' ? 'dis' : ''; return H.repaint(); }
      if (d.foeremove) { if (S.busy) return; S.ask = d.foeremove; H.repaint(); return focus('#foeaskno'); }
      if (d.foeaskyes) return removeCopy(d.foeaskyes);
      if (d.foeedit) { const t = S.lib.find(x => x.id === d.foeedit); if (t) { S.form = formFrom(t); S.ask = ''; H.repaint(); focus('#foename'); } return; }
      if (d.foedn || d.foeup) { const id = d.foedn || d.foeup; S.deploy[id] = num((S.deploy[id] || 1) + (d.foeup ? 1 : -1), 1, MAX_DEPLOY, 1); return H.repaint(); }
      if (d.foeadd) { deployTypes(d.foeadd); return H.repaint(); }
      if (d.foestat) { S.stat = S.stat === d.foestat ? '' : d.foestat; return H.repaint(); }
      if (d.foeed) { S.book.ed = d.foeed === '2014' ? '2014' : '2024'; S.book.shown = 40; S.book.msg = ''; H.repaint(); loadBook(S.book.ed); return focus('[data-foeed="' + S.book.ed + '"]'); }
      if (d.foebn) { S.book.n = num(S.book.n + (+d.foebn > 0 ? 1 : -1), 1, MAX_DEPLOY, 1); S.book.msg = ''; H.repaint(); return focus('[data-foebn="' + d.foebn + '"]'); }
      if (d.foebadd || d.foebsave) { S.book.msg = ''; fromBook(d.foebadd || d.foebsave, !!d.foebadd); H.repaint(); if (d.foebadd) H.order(); return focus('[data-' + (d.foebadd ? 'foebadd' : 'foebsave') + '="' + (d.foebadd || d.foebsave) + '"]'); }
      switch (b.id) {
        case 'foehid': S.hid = !S.hid; return H.repaint();
        case 'foeeach': S.each = !S.each; return H.repaint();
        case 'foerollhp': S.rollHp = !S.rollHp; return H.repaint();
        case 'foeinit': return rollInitiative();
        case 'foeclear': if (S.busy) return; S.ask = 'clear'; H.repaint(); return focus('#foeaskno');
        case 'foeclearyes': S.fight = cleanFight(null); S.open = ''; S.ask = ''; S.last = {}; saveFight(); H.repaint(); return H.order();
        case 'foeaskno': S.ask = ''; return H.repaint();
        case 'foebook': S.bookOpen = true; H.repaint(); loadBook(S.book.ed); return focus('#foebq');
        case 'foebclose': S.bookOpen = false; S.book.msg = ''; H.repaint(); return focus('#foebook');
        case 'foebmore': S.book.shown += 40; return H.repaint();
        case 'foenew': S.form = blank(); H.repaint(); return focus('#foename');
        case 'foeaddatk': S.form.atk.push({ n: '', hit: '', dmg: '' }); H.repaint(); return focus('#foean' + (S.form.atk.length - 1));
        case 'foecancel': S.form = null; S.ask = ''; return H.repaint();
        case 'foesave': saveForm(); return H.repaint();
        case 'foedel': S.ask = 'del'; H.repaint(); return focus('#foeaskno');
        case 'foedelyes': S.lib = S.lib.filter(t => t.id !== S.form.id); saveLib(); S.form = null; S.ask = ''; return H.repaint();
      }
    });
  }

  // a new fight: the enemies stay, but none has rolled initiative yet (dm.js calls this when New fight starts)
  const newFight = () => { ensure(); S.fight.init = Object.create(null); saveFight(); H.repaint(); };
  window.DMFoes = { init: hooks => { H = hooks; bind(H.root); return { card, alive: aliveRow, newFight }; } };
})();
