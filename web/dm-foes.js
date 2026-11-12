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
// Richer fights (phase 4, 11 Nov; device only like the rest):
//   Conditions on a copy (the players' 14): shown on its row, and they change its rolls as the sheet's condFx does
//   (Poisoned, Frightened, Blinded, Prone or Restrained: disadvantage on attacks; Invisible: advantage; Restrained:
//   disadvantage on Dex saves; Paralyzed, Petrified, Stunned or Unconscious: Str and Dex saves fail). Advantage and
//   disadvantage together make a normal roll, the DM's own switch counting as one more.
//   Legendary actions: a count a round per type (la); each copy's used ones (lu) go back to 0 at the start of its turn.
//   Recharge: an action with rc 4–6 is "spent" once used (sp); at the start of its turn (dm.js calls turnStart for the
//   row that comes up) a d6 per spent action is rolled through /api/roll, and rc or more brings it back. An action
//   with no to-hit (hit: null) has no attack roll: a breath weapon, its button rolls the damage straight away.
//   Lair: a switch adds a "Lair" row to the turn order at initiative 20 that loses ties (lairRows, read by turnOrder).
//   Group save: pick copies, an ability and a DC; one roll per kind of enemy (n d20, two each with advantage or
//   disadvantage, at most 20 dice a roll as the server takes) and each copy's bonus added here; pass or fail per row.
//   Ability scores (ab) and saves (sv) are optional on a type; a save without its own bonus uses the score's modifier.
//   The switches Behind the screen, Roll each and Roll their hit points are remembered on this device (dm-foes-prefs).
// The dice: attacks, damage and initiative use the existing POST /api/roll
// (the server makes every roll, hidden behind the screen by default). Enemy HP goes only to this DM's own records
// (readable by nobody else); the players get a bare "bloodied" yes/no on the turn order. HP rolled
// for a copy is the one roll made on this device (crypto random): it is private bookkeeping, not a roll at the table.
// Rate limit to keep in mind: the server shares 15 rolls a minute per player at a table; initiative is therefore one
// roll per type by default, and "Each" is limited to 12 copies at a time (more falls back to one per type).
// Saved on this device (wrapped, cleaned when read: shape, numbers clamped, text cut, "<" replaced):
//   dm-foes-lib          the list of enemy types (60 at most; a monster from the book keeps its stat block text)
//   dm-foes-fight-<id>   the fight at table <id>: types (copied when deployed, so editing the list mid-fight changes
//                        nothing), copies (40 at most; each with its conditions, legendary actions used and spent
//                        actions), numbering, which copies each initiative row stands for, and the lair switch
//   dm-foes-prefs        {hid, each, rollHp}: the three switches
// On the account too (phase 3): the list and each table's fight are sent to the server and follow the DM between
// devices (see "On the account" below; dm-foes-sync keeps what is still to send).
// dm.js hands over what this needs in init({api, pb, err, esc, store, secH, table, repaint, order}); every value that is
// drawn goes through esc(). No inline script, no outside source.
(() => {
  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const ASSET_V = /*__ASSET_V__*/{};   // path → content hash of the monster files, filled in by tools/build.js (as in web/sheet-boot.js)
  const withV = p => ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p;
  const MAX_LIB = 60, MAX_COPIES = 40, MAX_DEPLOY = 12, MAX_ATK = 6;
  let H = null;
  const S = { lib: [], fight: null, tid: '', form: null, open: '', amt: '', deploy: {}, mode: {}, last: {},
    hid: true, rollHp: false, each: false, busy: false, msg: '', info: '', ask: '', stat: '', bookOpen: false, cond: '',
    gs: { open: false, pick: {}, ab: 'dex', dc: '', res: {}, err: '' },   // the group save: who, which ability, the DC, results by copy id
    book: { ed: '2024', q: '', cr: '', n: 1, shown: 40, data: {}, load: '', err: '', msg: '' } };
  // The players' conditions (engine §3 CONDS) and the six abilities
  const CONDS = [['Blinded', '🙈'], ['Charmed', '💞'], ['Deafened', '🙉'], ['Frightened', '😱'], ['Grappled', '🤼'], ['Incapacitated', '💫'], ['Invisible', '👻'],
    ['Paralyzed', '🧊'], ['Petrified', '🗿'], ['Poisoned', '🤢'], ['Prone', '🛌'], ['Restrained', '⛓️'], ['Stunned', '😵'], ['Unconscious', '💤']];
  const CEMO = Object.fromEntries(CONDS);
  const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const AB_SHORT = ['{{plain:home.dm.foes.abStr}}', '{{plain:home.dm.foes.abDex}}', '{{plain:home.dm.foes.abCon}}', '{{plain:home.dm.foes.abInt}}', '{{plain:home.dm.foes.abWis}}', '{{plain:home.dm.foes.abCha}}'];
  const AB_LONG = ['{{plain:home.dm.foes.abStrL}}', '{{plain:home.dm.foes.abDexL}}', '{{plain:home.dm.foes.abConL}}', '{{plain:home.dm.foes.abIntL}}', '{{plain:home.dm.foes.abWisL}}', '{{plain:home.dm.foes.abChaL}}'];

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
  // an optional number: null when blank or not a number, else clamped
  const opt = (v, lo, hi) => v === null || v === undefined || String(v).trim() === '' || !isFinite(+String(v).replace(/[−–]/g, '-')) ? null : num(String(v).replace(/[−–]/g, '-'), lo, hi, null);
  const rcOf = v => [4, 5, 6].includes(+v) ? +v : 0;
  const six = (a, lo, hi) => ABS.map((_, i) => opt(Array.isArray(a) ? a[i] : null, lo, hi));
  function cleanType(o){
    if (!o || typeof o !== 'object') return null;
    // hit: the to-hit bonus, or null for an action with no attack roll; rc: recharges on a d6 roll of rc or more
    const atk = (Array.isArray(o.atk) ? o.atk : []).slice(0, MAX_ATK).map(a => ({ n: txt(a && a.n, 40), hit: opt(a && a.hit, -20, 40), dmg: a && parseDmg(a.dmg) ? txt(a.dmg, 40) : '', rc: rcOf(a && a.rc) })).filter(a => a.n);
    return { id: goodId(o.id) ? o.id : newId(), name: txt(o.name, 60) || '?', ac: num(o.ac, 0, 40, 10), hp: num(o.hp, 1, 9999, 1),
      hpf: parseDmg(o.hpf, true) ? txt(o.hpf, 20) : '', ib: num(o.ib, -10, 30, 0), atk, notes: txt(o.notes, 400),
      la: num(o.la, 0, 5, 0), ab: six(o.ab, 1, 30), sv: six(o.sv, -10, 20),
      x: longTxt(o.x, 2600), src: txt(o.src, 50), cr: txt(o.cr, 6), kind: txt(o.kind, 60), u: num(o.u, 0, 9e15, 0) };   // u: when it was last changed (ms), so the newer copy wins between devices
  }
  // a save's bonus: its own, else the score's modifier, else +0
  const saveBonus = (ty, i) => ty.sv[i] !== null ? ty.sv[i] : ty.ab[i] !== null ? Math.floor((ty.ab[i] - 10) / 2) : 0;
  function cleanFight(o){
    const f = { types: Object.create(null), copies: [], num: Object.create(null), init: Object.create(null), lair: false };   // no inherited keys: a monster named "constructor" must not find one
    if (!o || typeof o !== 'object') return f;
    f.lair = o.lair === true;
    for (const k of Object.keys(o.types || {}).slice(0, MAX_LIB)) { const t = cleanType(Object.assign({}, o.types[k], { id: k })); if (t && goodId(k)) f.types[k] = t; }
    for (const c of (Array.isArray(o.copies) ? o.copies : []).slice(0, MAX_COPIES)) {
      if (!c || !goodId(c.id) || !f.types[c.t]) continue;
      const max = num(c.max, 1, 9999, 1), ty = f.types[c.t];
      f.copies.push({ id: c.id, t: c.t, name: txt(c.name, 60) || '?', max, hp: num(c.hp, 0, max, max),
        cond: CONDS.map(x => x[0]).filter(n => Array.isArray(c.cond) && c.cond.includes(n)),   // known names only, each once, in the list's order
        lu: num(c.lu, 0, ty.la, 0), sp: ty.atk.map((a, i) => i).filter(i => ty.atk[i].rc && Array.isArray(c.sp) && c.sp.includes(i)) });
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
    S.gs = { open: false, pick: {}, ab: S.gs.ab, dc: S.gs.dc, res: {}, err: '' }; S.cond = ''; S.info = '';
    if (!S.libRead) {
      S.libRead = true; const l = getJ('dm-foes-lib'); S.lib = (Array.isArray(l) ? l : []).slice(0, MAX_LIB * 2).map(cleanType).filter(Boolean);   // up to 120: types that didn't fit on a full account list stay here
      const p = getJ('dm-foes-prefs') || {};   // the switches, as the DM left them (Behind the screen on unless switched off)
      S.hid = p.hid !== false; S.each = p.each === true; S.rollHp = p.rollHp === true;
    }
    S.fight = cleanFight(tid ? getJ(fightKey()) : null);
    if (tid) SY.fightOpen(tid);
  }
  const savePrefs = () => H.store.set('dm-foes-prefs', JSON.stringify({ hid: S.hid, each: S.each, rollHp: S.rollHp }));
  const saveLib = () => { SY.stamp(); H.store.set('dm-foes-lib', JSON.stringify(S.lib)); SY.libSoon(); };
  const saveFight = () => { if (!S.tid) return; H.store.set(fightKey(), JSON.stringify(S.fight)); SY.fightChanged(S.tid); };

  // ── On the account (phase 3, 11 Nov; server: server/pb_hooks/foes.pb.js) ──────────────────────────────────────
  // The device copy stays the one the screen works on (it still works offline, and nothing is lost if the server is
  // away). Each change is also sent: a changed type alone (POST /api/foes/types), the whole fight (POST
  // /api/foes/fight). The DM's other devices hear of it live (they listen to the two collections, which only this DM
  // may read) and take the change unless they have unsent changes of their own. A send that fails (offline, the
  // server busy) is tried again after 5, 10, 20… s, at most a minute apart, and as soon as the connection is back.
  // Saved on this device as dm-foes-sync:
  //   moved  the device list has been sent to the account once (the first load merges it: nothing is overwritten,
  //          the newer copy of a type wins by u, and a type only here is added)
  //   h      id → a short hash of each type as last saved here (to see which changed); on: ids the server has
  //   pend   ids changed here and not yet confirmed; del: ids deleted here, not yet confirmed
  //   f      table id → {v: the server's save count we have, dirty: unsent changes, on: sent at least once}
  // Who wins: a type, the newer by u (the device clocks; a minute off doesn't matter for one DM); the fight, the last
  // save that reaches the server (one DM at one table: two devices tapping in the same second is the rare case).
  let SY = null;   // made in init (it reads this device's storage, which dm.js hands over)
  const makeSync = () => {
    const st = Object.assign({ moved: false, h: {}, on: {}, pend: {}, del: [], f: {} }, (() => { const o = getJ('dm-foes-sync'); return o && typeof o === 'object' ? o : {}; })());
    for (const k of ['h', 'on', 'pend', 'f']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
    if (!Array.isArray(st.del)) st.del = [];
    const keep = () => H.store.set('dm-foes-sync', JSON.stringify(st));
    // whose copies these are: another account signed in on this device (a shared laptop) starts from nothing here,
    // and the last account's list and fights are wiped from the device (theirs are on their own account; unsent
    // changes were warned about at sign-out). Copies from before phase 3 (no account noted) are moved by whoever opens
    // the DM screen first, which is the DM whose device it is.
    const me = H.pb && H.pb.authStore && H.pb.authStore.record ? H.pb.authStore.record.id : '';
    if (me && st.acct && st.acct !== me) {
      try { for (const k of Object.keys(localStorage)) if (/^dm-foes-(lib$|fight-)/.test(k)) H.store.set(k, ''); } catch (_) {}
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, { moved: false, h: {}, on: {}, pend: {}, del: [], f: {} });
    }
    if (me) st.acct = me;
    const hash = t => { const j = JSON.stringify(Object.assign({}, t, { u: 0 })); let x = 2166136261; for (let i = 0; i < j.length; i++) { x ^= j.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); };
    const T = { lib: null, fight: {} }, wait = { lib: 0, fight: {} }, busy = { lib: false, fight: {} };
    let started = false, subLib = false; const subFight = {};
    const later = (k, tid, fn) => {
      const w = tid ? (wait.fight[tid] = Math.min(60000, (wait.fight[tid] || 2500) * 2)) : (wait.lib = Math.min(60000, (wait.lib || 2500) * 2));
      clearTimeout(tid ? T.fight[tid] : T.lib); const t = setTimeout(fn, w); if (tid) T.fight[tid] = t; else T.lib = t;
    };
    const gone = e => e && (e.status === 400 || e.status === 403 || e.status === 404);   // refused: trying again won't help
    // stamps every type that changed since it was last saved here (u = now), and notes deletions
    function stamp(){
      const now = Date.now(), ids = new Set();
      for (const t of S.lib) { ids.add(t.id); const h = hash(t); if (st.h[t.id] !== h) { if (st.h[t.id] !== undefined || !t.u) t.u = now; st.h[t.id] = h; st.pend[t.id] = 1; } }
      for (const id of Object.keys(st.h)) if (!ids.has(id)) { delete st.h[id]; delete st.pend[id]; if (st.on[id] && !st.del.includes(id)) st.del.push(id); }
      keep();
    }
    // the account's list, laid over this device's: a type only there is added, a newer one replaces ours unless ours
    // has unsent changes, and one the account no longer has (deleted on another device) goes here too, once we know
    // the account had it
    function takeLib(list){
      const got = new Map(list.map(cleanType).filter(Boolean).map(t => [t.id, t])); let changed = false;
      for (const [id, t] of got) {
        if (st.del.includes(id)) continue;
        const i = S.lib.findIndex(x => x.id === id);
        if (i < 0) { S.lib.push(t); changed = true; }
        else if (!st.pend[id] && t.u > S.lib[i].u) { S.lib[i] = t; changed = true; }
        st.on[id] = 1;
      }
      const before = S.lib.length;
      S.lib = S.lib.filter(t => got.has(t.id) || !st.on[t.id] || st.pend[t.id]);
      for (const id of Object.keys(st.on)) if (!got.has(id)) delete st.on[id];
      if (S.lib.length !== before) changed = true;
      for (const t of S.lib) st.h[t.id] = hash(t);
      H.store.set('dm-foes-lib', JSON.stringify(S.lib)); keep();
      if (changed) H.repaint();
    }
    async function libSend(){
      if (busy.lib || !started) return;
      if (!st.moved) for (const t of S.lib) st.pend[t.id] = 1;   // the first time: the whole device list goes (merged, never overwriting)
      const put = S.lib.filter(t => st.pend[t.id]).slice(0, MAX_LIB), del = st.del.slice(0, 200);
      if (!put.length && !del.length && st.moved) return;
      busy.lib = true; const sent = new Map(put.map(t => [t.id, t.u]));
      try {
        const r = await H.api('/api/foes/types', { put, del });
        wait.lib = 0; st.moved = true;
        for (const t of S.lib) if (sent.has(t.id) && sent.get(t.id) === t.u) delete st.pend[t.id];   // changed again while sending: still pending
        st.del = st.del.filter(id => !del.includes(id));
        const full = Array.isArray(r.full) ? r.full : [];
        for (const id of full) delete st.pend[id];   // stays on this device only: the account's list is full
        const refused = (Array.isArray(r.bad) ? r.bad : []).filter(Boolean);
        for (const id of refused) delete st.pend[id];   // too big for the account (12 KB): stays on this device until changed
        if (full.length) S.info = '{{plain:home.dm.foes.syncFull n=' + full.length + '}}';
        else if (refused.length) S.info = '{{plain:home.dm.foes.syncBig n=' + refused.length + '}}';
        sends++; takeLib(r.types || []);
      } catch (e) { if (!gone(e)) later('lib', '', libSend); }
      busy.lib = false;
      if (Object.keys(st.pend).some(id => S.lib.some(t => t.id === id && t.u !== sent.get(id))) || st.del.length) libSoon();
    }
    function libSoon(){ if (!started) return; clearTimeout(T.lib); T.lib = setTimeout(libSend, 600); }
    let sends = 0;   // counts finished sends: a list fetched before one finished is older than what it answered
    async function libPull(){ const n = sends; try { const r = await H.api('/api/foes/types'); if (n === sends && !busy.lib) takeLib(r.types || []); } catch (_) {} }

    // ── the fight ──
    const F = tid => st.f[tid] || (st.f[tid] = { v: 0, dirty: false, on: false });
    // the fight from the account becomes this device's (and the screen's, if this table is open)
    function takeFight(tid, fight, v){
      const f = cleanFight(fight); H.store.set('dm-foes-fight-' + tid, JSON.stringify(f));
      const x = F(tid); x.v = v; x.dirty = false; x.on = true; keep();
      if (S.tid === tid) { S.fight = f; if (S.open && !f.copies.some(c => c.id === S.open)) S.open = ''; H.repaint(); H.order(); }
    }
    // the first time a table's fight meets the account: both lists of copies (and their types) together, nothing lost
    function mergeFights(a, b){
      const A = cleanFight(a), B = cleanFight(b);
      for (const k of Object.keys(B.types)) if (!A.types[k]) A.types[k] = B.types[k];
      for (const c of B.copies) if (A.copies.length < MAX_COPIES && !A.copies.some(x => x.id === c.id)) A.copies.push(c);
      for (const k of Object.keys(B.num)) A.num[k] = Math.max(A.num[k] || 0, B.num[k]);
      for (const k of Object.keys(B.init)) if (!A.init[k]) A.init[k] = B.init[k];
      A.lair = A.lair || B.lair;
      return A;
    }
    function listen(tid, id){
      if (!id || subFight[tid] === id || !H.pb) return;
      subFight[tid] = id;
      H.pb.collection('foe_fights').subscribe(id, e => {
        if (!e.record || e.action === 'delete') return;
        const x = F(tid); if (x.dirty || busy.fight[tid] || +e.record.v <= x.v) return;
        takeFight(tid, e.record.data, +e.record.v);
      }).catch(() => { subFight[tid] = ''; });
    }
    async function fightOpen(tid){
      if (!started) return;
      let r; try { r = await H.api('/api/foes/fight?table=' + encodeURIComponent(tid)); } catch (e) { if (!gone(e)) later('fight', tid, () => fightOpen(tid)); return; }
      const x = F(tid), mine = getJ('dm-foes-fight-' + tid);
      if (r.id) listen(tid, r.id);
      if (!x.on && mine && r.fight) { const m = mergeFights(r.fight, mine); H.store.set('dm-foes-fight-' + tid, JSON.stringify(m)); if (S.tid === tid) { S.fight = m; H.repaint(); H.order(); } x.dirty = true; keep(); return fightSend(tid); }
      if (x.dirty || (!r.fight && mine && cleanFight(mine).copies.length)) { x.dirty = true; keep(); return fightSend(tid); }
      if (r.fight && r.v !== x.v) takeFight(tid, r.fight, r.v);
    }
    function fightChanged(tid){ const x = F(tid); x.dirty = true; x.gen = (x.gen || 0) + 1; keep(); if (!started) return; clearTimeout(T.fight[tid]); T.fight[tid] = setTimeout(() => fightSend(tid), 400); }
    async function fightSend(tid){
      if (!started || busy.fight[tid]) return;
      const x = F(tid); if (!x.dirty) return;
      const gen = x.gen || 0, fight = cleanFight(getJ('dm-foes-fight-' + tid));
      for (const k of Object.keys(fight.types)) if (!fight.copies.some(c => c.t === k)) { delete fight.types[k]; delete fight.num[k]; }   // types no copy uses don't travel (keeps the fight small)
      busy.fight[tid] = true;
      try {
        const r = await H.api('/api/foes/fight', { table: tid, fight: fight || {} });
        wait.fight[tid] = 0; x.v = r.v; x.on = true; x.stuck = false; if ((x.gen || 0) === gen) x.dirty = false; keep(); listen(tid, r.id);
      } catch (e) {
        if (!gone(e)) later('fight', tid, () => fightSend(tid));
        // refused (too big, or not your table any more): it stays unsent here, so no other device's save replaces it;
        // tried again on the next change
        else { x.stuck = true; keep(); if (e.status === 400 && S.tid === tid) { S.info = '{{plain:home.dm.foes.syncFightBig}}'; H.repaint(); } busy.fight[tid] = false; return; }
      }
      busy.fight[tid] = false;
      if (x.dirty) fightChanged(tid);
    }
    function start(){
      if (started) return;
      ensure();   // this device's list is read first: an answer from the server is laid over it, never in its place
      started = true;
      libSend(); libPull();
      // live: the server pings this account's own topic when its bestiary changes on another device (server/live_pings.go, #110)
      if (H.pb && !subLib) { subLib = true; let t = 0; H.pb.realtime.subscribe('dt/foes/' + ((H.pb.authStore.record || {}).id || '-'), () => { clearTimeout(t); t = setTimeout(() => { if (!busy.lib && !Object.keys(st.pend).length) libPull(); }, 300); }).catch(() => { subLib = false; }); }
      if (S.tid) fightOpen(S.tid);
      addEventListener('online', () => { wait.lib = 0; libSend(); for (const tid of Object.keys(st.f)) if (st.f[tid].dirty) { wait.fight[tid] = 0; fightSend(tid); } });
    }
    return { stamp, libSoon, fightOpen, fightChanged, start, st };
  };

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
  const failMsg = e => navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}';
  // What a copy's conditions do to a roll of kind 'attack' or 'save' (ab: 'dex'…), as the sheet's condFx (engine §12b)
  // without exhaustion: {adv: [names], dis: [names], fail: the condition that makes the save fail, or null}
  function condFx(c, kind, ab){
    const on = n => c.cond.includes(n), adv = [], dis = [];
    if (kind === 'attack') { ['Poisoned', 'Frightened', 'Blinded', 'Prone', 'Restrained'].forEach(n => on(n) && dis.push(n)); if (on('Invisible')) adv.push('Invisible'); }
    if (kind === 'save' && ab === 'dex' && on('Restrained')) dis.push('Restrained');
    const fail = kind === 'save' && (ab === 'str' || ab === 'dex') ? ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].find(on) || null : null;
    return { adv, dis, fail };
  }
  // the roll's mode: the DM's pick counts as one more source; advantage and disadvantage together cancel out
  const mixMode = (pick, f) => { const a = f.adv.length + (pick === 'adv' ? 1 : 0), d = f.dis.length + (pick === 'dis' ? 1 : 0); return a && d ? '' : a ? 'adv' : d ? 'dis' : ''; };
  const spend = (c, i) => { const a = S.fight.types[c.t].atk[i]; if (a && a.rc && !c.sp.includes(i)) { c.sp.push(i); c.sp.sort((x, y) => x - y); } };
  async function attack(c, i){
    const ty = S.fight.types[c.t], a = ty && ty.atk[i]; if (!a || S.busy || c.sp.includes(i)) return;
    if (a.hit === null) {   // no attack roll (a breath weapon): it's used, and its damage rolls at once
      spend(c, i); saveFight();
      S.last[c.id] = { i, name: a.n, hit: null, dmg: null };
      return parseDmg(a.dmg) ? damage(c) : H.repaint();
    }
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      const m = mixMode(S.mode[c.id] || '', condFx(c, 'attack'));
      const r = await roll(tid, [{ n: 1, s: 20 }], a.hit, c.name + ': ' + a.n, 'other', S.hid, m);
      if (S.tid !== tid) return;
      const p = d20Pick(r);
      S.last[c.id] = { i, name: a.n, hit: { total: +r.total, pick: p, mode: m, vals: r.d20 ? r.d20.dice.map(Number) : [p] }, dmg: null };
      S.mode[c.id] = ''; spend(c, i); saveFight();
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  // A d6 for each spent action of a copy: rc or more brings it back. Says what happened on the fight card (S.info).
  async function recharge(c){
    const ty = S.fight.types[c.t]; if (!ty || !c.sp.length || S.busy) return;
    const tid = S.tid, which = c.sp.slice(); S.busy = true; S.msg = ''; H.repaint();
    try {
      const r = await roll(tid, [{ n: which.length, s: 6 }], 0, c.name + ': ' + '{{plain:home.dm.foes.rechargeWord}}', 'other', S.hid);
      if (S.tid !== tid) return;
      const v = ((r.vals || [])[0] || []).map(Number), said = [];
      which.forEach((i, k) => { const a = ty.atk[i], got = v[k] >= a.rc; if (got) c.sp = c.sp.filter(x => x !== i);
        said.push(got ? '{{plain:home.dm.foes.rechargeBack name=' + a.n + ' n=' + v[k] + '}}' : '{{plain:home.dm.foes.rechargeNot name=' + a.n + ' n=' + v[k] + '}}'); });
      S.info = c.name + ': ' + said.join(' '); saveFight();
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  // The start of a turn-order row's turn (dm.js, on Next turn): its copies get their legendary actions back and roll
  // to recharge what they spent
  async function turnStart(key){
    ensure(); const ids = S.fight.init[key]; if (!Array.isArray(ids)) return;
    const list = ids.map(copyOf).filter(c => c && alive(c));
    let changed = false;
    list.forEach(c => { if (c.lu) { c.lu = 0; changed = true; } });
    if (changed) { saveFight(); H.repaint(); }
    for (const c of list) if (c.sp.length) { while (S.busy) await new Promise(r => setTimeout(r, 50)); await recharge(c); }
  }
  // Group save: the picked copies that are still up, one roll per kind of enemy and mode
  async function groupSave(){
    const G = S.gs, f = S.fight, ai = ABS.indexOf(G.ab), dc = opt(G.dc, 1, 40);
    const who = f.copies.filter(c => G.pick[c.id] && alive(c));
    if (!who.length) { G.err = '{{plain:home.dm.foes.gsNobody}}'; return H.repaint(); }
    if (dc === null) { G.err = '{{plain:home.dm.foes.gsNoDc}}'; return H.repaint(); }
    if (S.busy) return;
    G.err = ''; G.res = {}; G.done = { ab: ai, dc }; S.msg = '';   // (set before anything is drawn: an auto-fail shows at once)
    const groups = [];
    for (const c of who) {
      const fx = condFx(c, 'save', G.ab), ty = f.types[c.t], bonus = saveBonus(ty, ai);
      if (fx.fail) { G.res[c.id] = { fail: fx.fail, ok: false, bonus }; continue; }
      const mode = mixMode('', fx), per = mode ? 2 : 1;
      let g = groups.find(x => x.t === c.t && x.mode === mode && (x.list.length + 1) * per <= 20);   // the server takes 20 dice of a kind
      if (!g) groups.push(g = { t: c.t, mode, list: [] });
      g.list.push(c);
    }
    const tid = S.tid; S.busy = true; H.repaint();
    try {
      for (const g of groups) {
        if (S.tid !== tid || S.fight !== f) break;
        const per = g.mode ? 2 : 1, ty = f.types[g.t], name = g.list.length > 1 ? ty.name + ' ×' + g.list.length : g.list[0].name;
        const r = await roll(tid, [{ n: g.list.length * per, s: 20 }], 0, '{{plain:home.dm.foes.gsLabel ab=' + AB_SHORT[ai] + ' dc=' + dc + '}}' + ' ' + name, 'other', S.hid);
        const v = ((r.vals || [])[0] || []).map(Number);
        g.list.forEach((c, k) => {
          const d = v.slice(k * per, k * per + per), pick = g.mode === 'adv' ? Math.max(...d) : g.mode === 'dis' ? Math.min(...d) : d[0], bonus = saveBonus(ty, ai);
          G.res[c.id] = { dice: d, pick, mode: g.mode, bonus, total: pick + bonus, ok: pick + bonus >= dc };
        });
      }
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  async function damage(c){
    const L = S.last[c.id], ty = S.fight.types[c.t], a = ty && L && ty.atk[L.i], p = a && parseDmg(a.dmg); if (!p || S.busy) return;
    const crit = !!L.hit && L.hit.pick === 20;   // a natural 20 doubles the damage dice (not the modifier)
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
      f.copies.push({ id: newId(), t: tid, name: txt(ty.name + ' ' + f.num[tid], 60), max: num(max, 1, 9999, 1), hp: num(max, 1, 9999, 1), cond: [], lu: 0, sp: [] });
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
  // a book entry as a type: attacks [name, to-hit (null: no attack roll), damage, recharge], the six scores, the
  // proficient saves ({dex: 6}; the rest use the scores) and the legendary actions a round
  const typeFromBook = (m, ed) => cleanType({ name: m.n, ac: m.ac, hp: m.hp, hpf: m.hf || '', ib: m.ib, atk: m.a.map(a => ({ n: a[0], hit: a[1], dmg: a[2], rc: a[3] })),
    la: m.la, ab: m.ab, sv: ABS.map(k => m.sv && typeof m.sv === 'object' && Object.prototype.hasOwnProperty.call(m.sv, k) ? m.sv[k] : null),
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
    c.hp = num(c.hp + delta, 0, c.max, c.hp); saveFight();
    H.repaint(); H.order();   // the turn order may change: Down leaves it, and "bloodied" goes to the players' strip (dm.js sends only on a change)
  }
  function removeCopy(id){
    const f = S.fight, c = copyOf(id), was = c && alive(c);
    f.copies = f.copies.filter(x => x.id !== id);
    for (const k of Object.keys(f.init)) { f.init[k] = f.init[k].filter(i => i !== id); if (!f.init[k].length) delete f.init[k]; }
    delete S.gs.pick[id]; delete S.gs.res[id];
    S.open = ''; S.last = {}; saveFight(); H.repaint(); if (was) H.order();
  }
  function toggleCond(c, name){
    if (!CEMO[name]) return;
    c.cond = c.cond.includes(name) ? c.cond.filter(n => n !== name) : CONDS.map(x => x[0]).filter(n => n === name || c.cond.includes(n));
    saveFight(); H.repaint();
  }

  // ── The form for one enemy type ────────────────────────────────────────────────────────
  const noAtk = () => ({ n: '', hit: '', dmg: '', rc: '' });
  const str = v => v === null ? '' : String(v);
  const blank = () => ({ keep: {}, id: '', name: '', ac: '', hp: '', hpf: '', ib: '', la: '', notes: '', atk: [noAtk()], ab: ABS.map(() => ''), sv: ABS.map(() => ''), abOpen: false, err: '' });
  const formFrom = t => ({ keep: { x: t.x, src: t.src, cr: t.cr, kind: t.kind }, id: t.id, name: t.name, ac: String(t.ac), hp: String(t.hp), hpf: t.hpf, ib: String(t.ib), la: t.la ? String(t.la) : '', notes: t.notes,
    atk: t.atk.map(a => ({ n: a.n, hit: str(a.hit), dmg: a.dmg, rc: a.rc ? String(a.rc) : '' })).concat(t.atk.length ? [] : [noAtk()]),
    ab: t.ab.map(str), sv: t.sv.map(str), abOpen: t.ab.concat(t.sv).some(v => v !== null), err: '' });
  function readForm(box){
    const F = S.form; if (!F) return;
    const el = id => box.querySelector('#' + id), v = id => { const e = el(id); return e ? e.value : ''; };
    F.name = v('foename'); F.ac = v('foeac'); F.hp = v('foehp'); F.hpf = v('foehpf'); F.ib = v('foeib'); F.la = v('foela'); F.notes = v('foenotes');
    F.atk = F.atk.map((a, i) => ({ n: v('foean' + i), hit: v('foeah' + i), dmg: v('foead' + i), rc: v('foear' + i) }));
    if (el('foeab0')) { F.ab = ABS.map((_, i) => v('foeab' + i)); F.sv = ABS.map((_, i) => v('foesv' + i)); }   // only while shown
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
    const t = cleanType({ x: F.keep.x, src: F.keep.src, cr: F.keep.cr, kind: F.keep.kind, id: F.id || newId(), name: F.name, ac: F.ac, hp: F.hp, hpf: F.hpf, ib: F.ib, la: F.la, notes: F.notes, atk: F.atk, ab: F.ab, sv: F.sv });
    if (isNew) S.lib.push(t); else S.lib = S.lib.map(x => x.id === t.id ? t : x);
    saveLib(); S.form = null;
  }

  // ── Drawing ────────────────────────────────────────────────────────────────────────────
  const esc = s => H.esc(s);
  // the d20s of a roll with advantage or disadvantage: the one kept in bold, the other struck out (by place, so two
  // equal dice still show which one counted)
  const keptDice = (vals, mode, pick) => { let kept = false; return vals.map(v => { const k = !mode || (!kept && v === pick); if (k && mode) kept = true; return k ? '<b>' + (+v) + '</b>' : '<s>' + (+v) + '</s>'; }).join(' '); };
  const modeWord = m => m === 'adv' ? '{{home.dm.adv}}' : m === 'dis' ? '{{home.dm.dis}}' : '{{home.dm.normal}}';
  const sw = (id, on, title, help) => '<button type="button" class="dmhid" id="' + id + '" role="switch" aria-checked="' + on + '"><span class="dmsw" aria-hidden="true"><span></span></span><span><b>' + title + '</b><span class="small muted">' + help + '</span></span></button>';
  const ask = (id, text, noId, yesAttr, yesText) => '<div class="dmask" role="group" aria-labelledby="' + id + '"><p class="small" id="' + id + '">' + text + '</p><div class="row saverow"><button type="button" class="btn" id="' + noId + '">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" ' + yesAttr + '>' + yesText + '</button></div></div>';

  function resultHtml(c, ty){
    const L = S.last[c.id], a = ty.atk[L.i], hit = L.hit, p = a && parseDmg(a.dmg);
    const pick = hit ? hit.pick : 0, top = hit ? '<span class="foeresd muted small">' + keptDice(hit.vals, hit.mode, hit.pick) + ' ' + sgn(a ? a.hit || 0 : 0)
      + (pick === 20 ? ' {{home.dm.foes.nat20}}' : pick === 1 ? ' {{home.dm.foes.nat1}}' : '') + '</span><b class="foetot">' + (+hit.total) + '</b>' : '<span class="foeresd muted small">{{home.dm.foes.noAtkRoll}}</span>';
    return '<div class="foeres' + (pick === 20 ? ' nat20' : pick === 1 ? ' nat1' : '') + '" role="status"><span class="foeresn">' + esc(L.name) + '</span>' + top
      + (p ? '<button type="button" class="btn primary" data-foedmg="' + c.id + '"' + (S.busy ? ' disabled' : '') + '>' + (L.dmg ? '{{home.dm.foes.again}}' : '{{home.dm.foes.damage}}') + ' ' + esc(a.dmg) + '</button>' : '')
      + (L.dmg ? '<span class="foedmg"><b>' + (+L.dmg.total) + '</b> {{home.dm.foes.dmgWord}}' + (L.dmg.crit ? ' ({{home.dm.foes.crit}})' : '') + '</span>' : '') + '</div>';
  }
  // the line under a copy's name: its conditions, legendary actions left, the last group save
  function tagLine(c, ty){
    const parts = c.cond.map(n => CEMO[n] + ' ' + n);
    if (ty.la) parts.push('{{plain:home.dm.foes.legLeft n=' + (ty.la - c.lu) + ' of=' + ty.la + '}}');
    const r = S.gs.res[c.id], D = S.gs.done;
    if (r && D) parts.push((r.ok ? '✓ ' : '✕ ') + (r.fail ? '{{plain:home.dm.foes.gsAutoFail ab=' + AB_SHORT[D.ab] + '}}' : '{{plain:home.dm.foes.gsTag ab=' + AB_SHORT[D.ab] + ' n=' + r.total + '}}') + ', ' + (r.ok ? '{{plain:home.dm.foes.gsPass}}' : '{{plain:home.dm.foes.gsFail}}'));
    return parts.length ? '<span class="foetags small">' + esc(parts.join(', ')) + '</span>' : '';
  }
  // what the conditions do to its attacks, said under the attack buttons
  function condHint(c){
    const f = condFx(c, 'attack'); if (!f.adv.length && !f.dis.length) return '';
    const parts = f.adv.map(n => CEMO[n] + ' ' + n + ': {{plain:home.dm.foes.condAdv}}').concat(f.dis.map(n => CEMO[n] + ' ' + n + ': {{plain:home.dm.foes.condDis}}'));
    if (f.adv.length && f.dis.length) parts.push('{{plain:home.dm.foes.condCancel}}');
    return '<p class="small foecondfx">' + parts.map(esc).join('<br>') + '</p>';
  }
  const atkLabel = a => esc(a.n) + (a.hit !== null ? ' ' + sgn(a.hit) : '') + (a.rc ? ' <span class="foerc">(' + (a.rc === 6 ? '{{home.dm.foes.rc6}}' : '{{home.dm.foes.rc lo=' + a.rc + '}}') + ')</span>' : '');
  function rowHtml(c){
    const ty = S.fight.types[c.t], open = S.open === c.id, down = !alive(c), tags = tagLine(c, ty);
    let h = '<li class="foerow' + (down ? ' down' : '') + (open ? ' open' : '') + '"><button type="button" class="foehead' + (tags ? ' hastags' : '') + '" data-foe="' + c.id + '" aria-expanded="' + open + '">'
      + '<span class="foename">' + esc(c.name) + '</span><span class="foeac">{{home.dm.foes.acShort ac=' + (+ty.ac) + '}}</span>'
      + '<span class="foehp">' + (down ? '<b>{{home.dm.foes.down}}</b>' : '<b>' + (+c.hp) + '</b> / ' + (+c.max)) + '</span>' + tags
      + '<span class="foebar" aria-hidden="true"><span style="transform:scaleX(' + (c.hp / c.max).toFixed(3) + ')"></span></span></button>';
    if (open) {
      h += '<div class="foebody"><div class="foehpedit"><label class="small muted" for="foeamt">{{home.dm.foes.amount}}</label>'
        + '<input id="foeamt" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" value="' + esc(S.amt) + '" placeholder="0">'
        + '<button type="button" class="btn" data-foeheal="' + c.id + '">{{home.dm.foes.heal}}</button>'
        + '<button type="button" class="btn danger solid" data-foehurt="' + c.id + '">{{home.dm.foes.hurt}}</button></div>';
      const acts = ty.atk.map((a, i) => [a, i]).filter(([a]) => a.hit !== null || a.dmg || a.rc);
      if (acts.length) h += '<div class="foeatks">' + acts.map(([a, i]) => { const spent = c.sp.includes(i);
          return '<button type="button" class="btn' + (spent ? ' spent' : '') + '" data-foeatk="' + c.id + ':' + i + '"' + (S.busy || spent ? ' disabled' : '') + '>' + atkLabel(a) + (spent ? ' <span class="foerc">{{home.dm.foes.spent}}</span>' : '') + '</button>'; }).join('')
        + (c.sp.length ? '<button type="button" class="btn" data-foerch="' + c.id + '"' + (S.busy ? ' disabled' : '') + '>🎲 {{home.dm.foes.rechargeRoll}}</button>' : '')
        + '<button type="button" class="btn quiet" data-foemode="' + c.id + '">' + modeWord(S.mode[c.id] || '') + '</button></div>' + condHint(c);
      if (S.last[c.id]) h += resultHtml(c, ty);
      if (ty.la) h += '<div class="foeleg"><span class="small muted">{{home.dm.foes.legTitle}}</span><b>{{home.dm.foes.legLeft n=' + (ty.la - c.lu) + ' of=' + ty.la + '}}</b>'
        + '<button type="button" class="btn small" data-foelegr="' + c.id + '"' + (c.lu ? '' : ' disabled') + '>{{home.dm.foes.legReset}}</button>'
        + '<button type="button" class="btn small" data-foeleg="' + c.id + '"' + (c.lu < ty.la ? '' : ' disabled') + '>{{home.dm.foes.legUse}}</button></div>';
      h += '<div class="row saverow"><button type="button" class="btn" data-foecond="' + c.id + '" aria-expanded="' + (S.cond === c.id) + '">⚠️ {{home.dm.foes.condTitle}}' + (c.cond.length ? ' (' + c.cond.length + ')' : '') + '</button></div>';
      if (S.cond === c.id) h += '<div class="foeconds" role="group" aria-label="{{attr:home.dm.foes.condTitle}}">' + CONDS.map(([n, e]) => '<button type="button" class="btn small foecond' + (c.cond.includes(n) ? ' on' : '') + '" data-foect="' + c.id + '" data-n="' + n + '" aria-pressed="' + c.cond.includes(n) + '"><span aria-hidden="true">' + e + '</span> ' + n + '</button>').join('') + '</div>';
      if (ty.notes) h += '<p class="small muted foenotes">' + esc(ty.notes) + '</p>';
      if (ty.x) h += '<div class="row saverow"><button type="button" class="btn quiet" data-foestat="' + c.id + '" aria-expanded="' + (S.stat === c.id) + '">'
        + (S.stat === c.id ? '{{home.dm.foes.statHide}}' : '{{home.dm.foes.statShow}}') + '</button></div>' + (S.stat === c.id ? '<pre class="foestat small">' + esc(ty.x) + '</pre>' : '');
      h += S.ask === c.id ? ask('foeask', '{{home.dm.foes.removeSure name=' + esc(c.name) + '}}', 'foeaskno', 'data-foeaskyes="' + c.id + '"', '{{home.dm.foes.remove}}')
        : '<div class="row saverow"><button type="button" class="btn quiet" data-foeremove="' + c.id + '">{{home.dm.foes.remove}}</button></div>';
      h += '</div>';
    }
    return h + '</li>';
  }
  // the group save: who saves (every copy still up is picked to start with), the ability, the DC, and the results
  function saveHtml(){
    const G = S.gs, f = S.fight, up = f.copies.filter(alive), D = G.done;
    const res = up.filter(c => G.res[c.id]).map(c => { const r = G.res[c.id];
      return '<li class="foesvr' + (r.ok ? ' ok' : ' no') + '"><span class="foename">' + esc(c.name) + '</span><span class="small muted">'
        + (r.fail ? esc(CEMO[r.fail] + ' ' + r.fail) : keptDice(r.dice, r.mode, r.pick) + ' ' + sgn(r.bonus)) + '</span>'
        + '<b class="foetot">' + (r.fail ? '–' : r.total) + '</b><b class="foesvw">' + (r.ok ? '✓ {{home.dm.foes.gsPass}}' : '✕ {{home.dm.foes.gsFail}}') + '</b></li>'; }).join('');
    return '<div class="foegs" role="group" aria-label="{{attr:home.dm.foes.gsTitle}}"><p class="small muted">{{home.dm.foes.gsWho}}</p>'
      + '<div class="foepick">' + up.map(c => '<button type="button" class="btn small foecond' + (G.pick[c.id] ? ' on' : '') + '" data-foegp="' + c.id + '" aria-pressed="' + !!G.pick[c.id] + '">' + esc(c.name) + '</button>').join('') + '</div>'
      + '<div class="foerow3"><label class="dmfield"><span class="small muted">{{home.dm.foes.gsAb}}</span><select id="foegsab">' + ABS.map((k, i) => '<option value="' + k + '"' + (G.ab === k ? ' selected' : '') + '>' + AB_LONG[i] + '</option>').join('') + '</select></label>'
      + fld('foegsdc', '{{home.dm.foes.gsDc}}', G.dc, 'type="number" inputmode="numeric" placeholder="13" min="1" max="40"') + '</div>'
      + (G.err ? '<p class="small dmmsg bad" role="alert">' + esc(G.err) + '</p>' : '')
      + (res && D ? '<p class="small muted" role="status">{{home.dm.foes.gsResult ab=' + AB_LONG[D.ab] + ' dc=' + D.dc + '}}</p><ul class="foelist foesvl">' + res + '</ul>' : '')
      + '<div class="row saverow"><button type="button" class="btn" id="foegsclose">{{home.dm.foes.bookClose}}</button><button type="button" class="btn primary" id="foegsgo"' + (S.busy ? ' disabled' : '') + '>🎲 {{home.dm.foes.gsRoll}}</button></div></div>';
  }
  function fightCard(){
    const f = S.fight, todo = f.copies.filter(c => !Object.values(f.init).some(ids => ids.includes(c.id)));
    return '<section class="card dmfoe" id="dmfight2">' + H.secH('👹', '{{home.dm.foes.fightTitle}}')
      + (f.copies.length ? '<ul class="foelist">' + f.copies.map(rowHtml).join('') + '</ul>' : '<p class="muted">{{home.dm.foes.fightEmpty}}</p>')
      + (S.msg ? '<p class="small dmmsg bad" role="status">' + esc(S.msg) + '</p>' : '')
      + (S.info ? '<p class="small dmmsg" role="status">' + esc(S.info) + '</p>' : '')
      + (f.copies.length ? (S.gs.open ? saveHtml() : '<div class="row saverow"><button type="button" class="btn" id="foegs"' + (f.copies.some(alive) ? '' : ' disabled') + '>🛡️ {{home.dm.foes.gsTitle}}</button></div>')
        + sw('foehid', S.hid, '{{home.dm.foes.hidTitle}}', '{{home.dm.foes.hidHelp}}') + sw('foeeach', S.each, '{{home.dm.foes.eachTitle}}', '{{home.dm.foes.eachHelp}}')
        + sw('foelair', f.lair, '{{home.dm.foes.lairTitle}}', '{{home.dm.foes.lairHelp}}')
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
      + '<p class="small muted foeatkh">{{home.dm.foes.fAtksHelp}}</p>'
      + F.atk.map((a, i) => '<div class="foeatkrow">' + fld('foean' + i, '{{home.dm.foes.fAtkName}}', a.n, 'maxlength="40"') + n('foeah' + i, '{{home.dm.foes.fAtkHit}}', a.hit, '+4') + fld('foead' + i, '{{home.dm.foes.fAtkDmg}}', a.dmg, 'maxlength="40" placeholder="1d6+2"')
        + '<label class="dmfield"><span class="small muted">{{home.dm.foes.fAtkRc}}</span><select id="foear' + i + '">' + [['', '{{home.dm.foes.rcNone}}']].concat([6, 5, 4].map(lo => [String(lo), lo === 6 ? '{{home.dm.foes.rc6}}' : '{{home.dm.foes.rc lo=' + lo + '}}']))
          .map(o => '<option value="' + o[0] + '"' + (String(a.rc) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>').join('')
      + (F.atk.length < MAX_ATK ? '<div class="row saverow"><button type="button" class="btn small" id="foeaddatk">{{home.dm.foes.addAtk}}</button></div>' : '')
      + n('foela', '{{home.dm.foes.fLa}}', F.la, '3')
      + (F.abOpen ? '<div class="foeabs" role="group" aria-label="{{attr:home.dm.foes.fAbs}}"><p class="small muted">{{home.dm.foes.fAbsHelp}}</p><div class="foeabg">'
          + ABS.map((k, i) => '<div class="foeabc"><b class="small">' + AB_SHORT[i] + '</b>'
            + '<input id="foeab' + i + '" type="number" inputmode="numeric" autocomplete="off" placeholder="10" value="' + esc(F.ab[i]) + '" aria-label="' + esc(AB_LONG[i]) + ' {{attr:home.dm.foes.fScore}}">'
            + '<input id="foesv' + i + '" type="number" inputmode="numeric" autocomplete="off" placeholder="' + esc(sgn(opt(F.ab[i], 1, 30) === null ? 0 : Math.floor((opt(F.ab[i], 1, 30) - 10) / 2))) + '" value="' + esc(F.sv[i]) + '" aria-label="' + esc(AB_LONG[i]) + ' {{attr:home.dm.foes.fSave}}"></div>').join('')
          + '</div></div>'
        : '<div class="row saverow"><button type="button" class="btn small" id="foeabopen">{{home.dm.foes.fAbsOpen}}</button></div>')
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
  // "Bloodied" for a turn-order row (phase 3; Menno, 11 Nov: a group row shows it as soon as any standing copy is at
  // half its HP or below). The players' strip gets only this yes/no, never HP or AC (dm.js turnsPublic).
  const bloodRow = key => { ensure(); const ids = S.fight.init[key]; return Array.isArray(ids) && ids.map(copyOf).filter(Boolean).some(c => alive(c) && c.hp * 2 <= c.max); };
  // the Lair row for the turn order (dm.js turnOrder): initiative 20, losing ties; none when the switch is off
  const lairRows = () => { ensure(); return S.fight.lair ? [{ name: '{{plain:home.dm.foes.lairRow}}', t: 20, pc: false, c: '', hid: false, lair: true }] : []; };

  // ── Taps ───────────────────────────────────────────────────────────────────────────────
  function bind(box){
    const amt = () => { const el = box.querySelector('#foeamt'); return el ? num(String(el.value).replace(/\D/g, ''), 0, 9999, 0) : 0; };
    const focus = sel => { const el = box.querySelector(sel); if (el) el.focus(); };
    const redrawRes = () => { const el = box.querySelector('#foebres'); if (el && S.book.data[S.book.ed]) el.innerHTML = bookRows(); };
    box.addEventListener('input', e => {
      if (e.target.id === 'foeamt') S.amt = e.target.value;
      if (e.target.id === 'foebq') { S.book.q = txt(e.target.value, 40); S.book.shown = 40; S.book.msg = ''; redrawRes(); }
      if (e.target.id === 'foegsdc') S.gs.dc = String(e.target.value).slice(0, 3);
    });
    box.addEventListener('change', e => { if (e.target.id === 'foegsab') { S.gs.ab = ABS.includes(e.target.value) ? e.target.value : 'dex'; return; } if (e.target.id === 'foebcr') { S.book.cr = BANDS[e.target.value] ? e.target.value : ''; S.book.shown = 40; S.book.msg = ''; H.repaint(); focus('#foebcr'); } });
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'foeamt') { e.preventDefault(); const c = copyOf(S.open); if (c && amt()) { setHp(c, -amt()); S.amt = ''; H.repaint(); } } });
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled || !b.closest('#dmfoes')) return;
      ensure(); const d = b.dataset;
      if (S.form && b.closest('#dmlib')) readForm(box);
      if (d.foe) { S.open = S.open === d.foe ? '' : d.foe; S.amt = ''; S.ask = ''; return H.repaint(); }
      if (d.foehurt || d.foeheal) { const c = copyOf(d.foehurt || d.foeheal), a = amt(); if (!c || !a) return; S.amt = ''; return setHp(c, d.foehurt ? -a : a); }
      if (d.foeatk) { const [id, i] = d.foeatk.split(':'), c = copyOf(id); if (c) attack(c, +i); return; }
      if (d.foedmg) { const c = copyOf(d.foedmg); if (c) damage(c); return; }
      if (d.foerch) { const c = copyOf(d.foerch); if (c) recharge(c); return; }
      if (d.foeleg || d.foelegr) { const c = copyOf(d.foeleg || d.foelegr), ty = c && S.fight.types[c.t]; if (!ty) return;
        c.lu = d.foeleg ? Math.min(ty.la, c.lu + 1) : 0; saveFight(); H.repaint(); return focus('[data-' + (d.foeleg ? 'foeleg' : 'foelegr') + '="' + c.id + '"]:not([disabled]), [data-foeleg="' + c.id + '"]'); }
      if (d.foecond) { S.cond = S.cond === d.foecond ? '' : d.foecond; H.repaint(); return focus('[data-foecond="' + d.foecond + '"]'); }
      if (d.foect) { const c = copyOf(d.foect); if (c) { toggleCond(c, d.n); focus('[data-foect="' + c.id + '"][data-n="' + d.n + '"]'); } return; }
      if (d.foegp) { S.gs.pick[d.foegp] = !S.gs.pick[d.foegp]; H.repaint(); return focus('[data-foegp="' + d.foegp + '"]'); }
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
        case 'foehid': S.hid = !S.hid; savePrefs(); H.repaint(); return focus('#foehid');
        case 'foeeach': S.each = !S.each; savePrefs(); H.repaint(); return focus('#foeeach');
        case 'foerollhp': S.rollHp = !S.rollHp; savePrefs(); H.repaint(); return focus('#foerollhp');
        case 'foelair': S.fight.lair = !S.fight.lair; saveFight(); H.repaint(); H.order(); return focus('#foelair');
        // the group save opens with every copy that is still up picked
        case 'foegs': S.gs.open = true; S.gs.err = ''; S.gs.pick = {}; S.fight.copies.filter(alive).forEach(c => { S.gs.pick[c.id] = true; }); H.repaint(); return focus('#foegsdc');
        case 'foegsclose': S.gs.open = false; S.gs.err = ''; H.repaint(); return focus('#foegs');
        case 'foegsgo': return groupSave();
        case 'foeabopen': S.form.abOpen = true; H.repaint(); return focus('#foeab0');
        case 'foeinit': return rollInitiative();
        case 'foeclear': if (S.busy) return; S.ask = 'clear'; H.repaint(); return focus('#foeaskno');
        case 'foeclearyes': S.fight = cleanFight(null); S.open = ''; S.ask = ''; S.last = {}; S.info = ''; S.gs = { open: false, pick: {}, ab: S.gs.ab, dc: S.gs.dc, res: {}, err: '' }; saveFight(); H.repaint(); return H.order();
        case 'foeaskno': S.ask = ''; return H.repaint();
        case 'foebook': S.bookOpen = true; H.repaint(); loadBook(S.book.ed); return focus('#foebq');
        case 'foebclose': S.bookOpen = false; S.book.msg = ''; H.repaint(); return focus('#foebook');
        case 'foebmore': S.book.shown += 40; return H.repaint();
        case 'foenew': S.form = blank(); H.repaint(); return focus('#foename');
        case 'foeaddatk': S.form.atk.push(noAtk()); H.repaint(); return focus('#foean' + (S.form.atk.length - 1));
        case 'foecancel': S.form = null; S.ask = ''; return H.repaint();
        case 'foesave': saveForm(); return H.repaint();
        case 'foedel': S.ask = 'del'; H.repaint(); return focus('#foeaskno');
        case 'foedelyes': S.lib = S.lib.filter(t => t.id !== S.form.id); saveLib(); S.form = null; S.ask = ''; return H.repaint();
      }
    });
  }

  // a new fight: the enemies stay, but none has rolled initiative yet (dm.js calls this when New fight starts)
  const newFight = () => { ensure(); S.fight.init = Object.create(null); saveFight(); H.repaint(); };
  window.DMFoes = { init: hooks => { H = hooks; SY = makeSync(); bind(H.root); SY.start(); return { card, alive: aliveRow, bloodied: bloodRow, newFight, lair: lairRows, turnStart }; } };
})();
