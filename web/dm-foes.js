// ── DM enemies (loaded by /dm before web/dm.js; spec: the D&D project doc claude/spec-dm-enemies.md) ──────────
// The enemy tracker on the DM screen. Two cards:
//   👹 Enemies in the fight: one row per enemy copy (name, AC, an HP bar); a long list scrolls in its own box (#868). Tap a row to open it: change its HP
//      (damage or heal), roll one of its attacks and then the damage, an advantage / disadvantage switch, its notes,
//      and Remove. At 0 HP a copy says "Down" and drops out of the turn order (dm.js asks alive() for each row).
//      "Roll initiative" (drawn in dm.js's turn order card, beside New fight, #868) rolls one d20 for each type of enemy not rolled yet (a group, like the 2024 optional rule),
//      or one per copy with the Each switch; the roll goes out as an ordinary DM roll labelled "Initiative <name>",
//      so the turn order (and the players' strip) picks it up like any other.
//   📖 My enemies: the DM's list of enemy types, saved on this device: name, AC, HP (a number, plus an optional dice
//      formula to roll each copy's HP), initiative bonus, up to 6 attacks (name, to-hit, damage like 1d6+2) and a notes
//      line. A form to make or change one; "Add to fight" puts 1–12 copies into the fight.
//   🐉 Monster book (always on the Combat tab, between the two, #537; Menno, 1 Dec: behind a button he didn't find it):
//      the SRD 5.2 (2024 rules) and 5.1 (2014 rules) monsters with their painted tokens, searched by name and narrowed
//      by creature type (chips), challenge rating and size; "Add to fight" puts copies straight into the fight, "Save
//      to my list" keeps one in My enemies. The two lists are static files (data/monsters-<year>.json, built by
//      tools/monsters.py, fetched when the Combat tab first draws and kept by the service worker); a monster brings
//      its attacks, hit point dice and the rest of its stat block as text (the row's "Stat block" button).
// The enemy tracker lives in five files (split along its sections, #64, 12 Nov 2026), joined into the one served
// dm-foes.js by tools/build.js: the four parts go in at the /*__PARTS__*/ mark near the end of this file, inside its
// function, so they share its names as before (one scope, one request, nothing added). The parts aren't scripts on
// their own: eslint checks the joined file (dist/lint/dm-foes.js), as for the packs.
//   dm-foes.js           this file: shared state, helpers, what's saved on the device and on the account, init
//   dm-foes-fight.js     👹 the fight: rolls, changes, its card
//   dm-foes-book.js      🐉 the monster book
//   dm-foes-bestiary.js  📖 My enemies: the list and the form
//   dm-foes-taps.js      the taps for all of them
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
//   dm-foes-prefs        {hid, each, rollHp}: the three switches, as last shown here (still written, so a rollback
//                        leaves each device its last values; read when the account has none yet)
// On the account too (phase 3): the list and each table's fight are sent to the server and follow the DM between
// devices (see "On the account" below; dm-foes-sync keeps what is still to send). The three switches are the account's
// settings foeHid, foeEach and foeRollHp since #699 (web/acct-prefs.js, its device copy dt-prefs): flipped on one
// device, they show on the DM's others without a reload.
// One DM tab per table (#504): a second tab on this device on the same table shows "open in another tab" and Use
// here; only the tab holding the table's lock edits and sends its fight (see "One DM tab per table" below).
// dm.js hands over what this needs in init({api, pb, err, esc, store, secH, table, repaint, order}); every value that is
// drawn goes through esc(). No inline script, no outside source.
(() => {
  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const ASSET_V = /*__ASSET_V__*/{};   // path → content hash of the monster files, filled in by tools/build.js (as in web/sheet-boot.js)
  const withV = p => ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p;
  const MAX_LIB = 60, MAX_COPIES = 40, MAX_DEPLOY = 12, MAX_ATK = 6;
  let H = null;
  const S = { lib: [], fight: null, tid: '', form: null, open: '', amt: '', deploy: {}, mode: {}, last: {},
    fogged: new Set(),   // the copies standing under the board's fog of war (#338; the server's foe_fights.fogged): hidden from players like Hidden ones
    hid: true, rollHp: false, each: false, busy: false, msg: '', stuck: '', info: '', ask: '', stat: '', cond: '',
    gs: { open: false, pick: {}, ab: 'dex', dc: '', res: {}, err: '' },   // the group save: who, which ability, the DC, results by copy id
    book: { ed: '2024', q: '', cr: '', ty: '', sz: '', n: 1, shown: 40, data: {}, load: '', err: '', msg: '' } };   // ty: a creature type (LOOKS), sz: a size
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
  // An enemy token's look on the map board (#278): "none" (initial only) or a creature type's icon (web/token-icons.svg).
  // Not chosen: the board follows the type's creature type (server/pb_hooks/board_utils.js lookOf, same list and order).
  const LOOKS = ['swarm', 'beast', 'undead', 'dragon', 'humanoid', 'monstrosity', 'fiend', 'elemental', 'giant', 'construct', 'plant', 'fey', 'celestial', 'aberration', 'ooze'];
  const lookFromKind = kind => { const w = String(kind || '').toLowerCase().split('(')[0].split(/[^a-z]+/); return LOOKS.find(l => w.includes(l)) || ''; };
  // The enemy pictures (monster icons #289, NPC role icons #332, painted tokens #537): web/foe-icons.js, shared with the
  // battle map (#535). An index that arrives draws the cards again. A painted token that fails to load goes in artBad
  // and its row draws the icon instead (the taps' error listener).
  const FI = window.FOE_ICONS(() => { if (H) artRedraw(); });
  const monsterIcon = FI.monsterIcon, npcIcon = ty => ty && ty.role ? FI.npcIcon(ty.role, ty.sp, ty.age) : null;
  const artBad = new Set();
  const foeArt = id => !id || artBad.has(id) ? '' : FI.monsterArt(id);
  const npcArt = r => !r || artBad.has('n:' + r) ? '' : FI.npcArt(r);
  // a repaint that keeps the cursor in the book's search box: there, only the results are drawn again
  let artTimer = 0;
  function artRedraw(){
    if (artTimer) return;
    artTimer = requestAnimationFrame(() => { artTimer = 0; const res = document.querySelector('#foebres');
      if (res && document.activeElement && document.activeElement.id === 'foebq') { if (S.book.data[S.book.ed]) res.innerHTML = bookRows(); } else H.repaint(); });
  }
  const bookId = ty => { const m = /^20(?:14|24):([a-z0-9]+(?:-[a-z0-9]+){0,7})$/.exec(ty && typeof ty.src === 'string' ? ty.src : ''); return m && m[1].length <= 40 ? m[1] : ''; };
  // what an enemy's token shows on the board (server/pb_hooks/board_utils.js lookOf, npcOf, monsterOf), small, for the DM's rows:
  // the DM's chosen look, else a painted NPC or monster token (#537), else its own SVG icon, else its creature type's;
  // '' for "initial only" or nothing known
  function lookSvg(ty){
    if (!ty || ty.look === 'none') return '';
    const nRole = !ty.look && ty.role ? ty.role : '', nArt = npcArt(nRole);
    if (nArt) return '<img class="foeic foeart" alt="" loading="lazy" decoding="async" data-art="n:' + esc(nRole) + '" src="' + esc(nArt) + '">';
    const id = ty.look || ty.role ? '' : bookId(ty), art = foeArt(id);
    if (art) return '<img class="foeic foeart" alt="" loading="lazy" decoding="async" data-art="' + esc(id) + '" src="' + esc(art) + '">';
    const mic = ty.look ? null : npcIcon(ty) || monsterIcon(bookId(ty)), k = ty.look || lookFromKind(ty.kind);   // an NPC's role icon first (#332)
    if (!mic && !k) return '';
    const href = mic ? mic.href : withV('/token-icons.svg') + '#t-' + k;
    return '<svg class="foeic' + (mic ? ' mon' : '') + '" aria-hidden="true"' + (mic ? ' style="--ia:' + esc(mic.acc) + '"' : '') + '><use href="' + esc(href) + '"></use>'
      + (mic && mic.mark2 ? '<use href="' + esc(mic.mark2) + '"></use>' : '') + (mic && mic.mark ? '<use href="' + esc(mic.mark) + '"></use>' : '') + '</svg>';
  }
  // An enemy type and a fight, cleaned by the server's own rules (server/pb_hooks/foes_utils.js, put in as FU by
  // tools/build.js; #535: this file's copy had drifted, keeping two copies under one id and the fight types' u)
  const cleanType = o => o && typeof o === 'object' ? FU.cleanType(o, goodId(o.id) ? o.id : newId()) : null;
  // a save's bonus: its own, else the score's modifier, else +0
  const saveBonus = (ty, i) => ty.sv[i] !== null ? ty.sv[i] : ty.ab[i] !== null ? Math.floor((ty.ab[i] - 10) / 2) : 0;
  // What players see of a copy (#263; the server's rule: server/pb_hooks/board_utils.js foesSummary): h Hidden, n Name
  // only, b Bloodied/down (the default, stored as no vis at all), p HP bar (tenths, never numbers)
  const VIS = ['h', 'n', 'b', 'p'];
  const visOf = c => c && VIS.includes(c.vis) ? c.vis : 'b';
  // the same as the DM picks it (#1025): d, Down only, is level b with its Bloodied mark hidden (#347: this copy's hb, or the switch for all)
  const levelOf = c => visOf(c) === 'b' && (c.hb || S.fight.hb) ? 'd' : visOf(c);
  // a copy players don't see at all: Hidden (#263), or standing under the board's fog of war (#338)
  const unseen = c => visOf(c) === 'h' || (!!c && S.fogged.has(c.id));
  // the server's list of enemies under fog for table tid (GET or POST /api/foes/fight, the live fight record): a change
  // redraws the card and sends the turn order again, so a row the fog gave back returns to the players' strip
  function takeFogged(tid, g){
    if (tid !== S.tid || !g || !Array.isArray(g.t)) return;
    const ids = new Set(g.t.map(t => t && t.id).filter(id => typeof id === 'string'));
    if (ids.size === S.fogged.size && [...ids].every(id => S.fogged.has(id))) return;
    S.fogged = ids; H.repaint(); H.order();
  }
  const cleanFight = o => FU.cleanFight(o);
  const getJ = k => { try { return JSON.parse(H.store.get(k) || 'null'); } catch (_) { return null; } };
  const fightKey = () => 'dm-foes-fight-' + S.tid;
  function ensure(){
    const tid = H.table() || '';
    if (S.fight && S.tid === tid) return;
    S.tid = tid; S.away = false; S.asked = false; S.busy = false; S.open = ''; S.form = null; S.last = {}; S.mode = {}; S.ask = ''; S.msg = S.stuck = '';
    S.gs = { open: false, pick: {}, ab: S.gs.ab, dc: S.gs.dc, res: {}, err: '' }; S.cond = ''; S.info = '';
    if (!S.libRead) {
      S.libRead = true; const l = getJ('dm-foes-lib'); S.lib = (Array.isArray(l) ? l : []).slice(0, MAX_LIB * 2).map(cleanType).filter(Boolean);   // up to 120: types that didn't fit on a full account list stay here
      prefsIn();
    }
    S.fight = cleanFight(tid ? getJ(fightKey()) : null);
    SY.unlisten(); if (tid) SY.fightOpen(tid); else SY.release();   // (no table shows, DM Tools' list: another tab may have this fight, #1213)
  }
  // ── The three switches (#699: on the account) ──
  // account key → this screen's name; S.pf: the values last taken in, so a tap sends only the switch it changed
  const PK = { foeHid: 'hid', foeEach: 'each', foeRollHp: 'rollHp' };
  let AP = null;   // made in init (window.AcctPrefs, web/acct-prefs.js)
  const keepPrefs = () => H.store.set('dm-foes-prefs', JSON.stringify({ hid: S.hid, each: S.each, rollHp: S.rollHp }));
  // the account's values (its device copy), else this device's own cache (Behind the screen on unless switched off).
  // Not written back here: a cache holding only the defaults would be offered to the account as if the DM chose them
  function prefsIn(){
    const a = AP.get(), c = getJ('dm-foes-prefs') || {}, v = k => typeof a[k] === 'boolean' ? a[k] : c[PK[k]];
    S.hid = v('foeHid') !== false; S.each = v('foeEach') === true; S.rollHp = v('foeRollHp') === true;
    S.pf = { foeHid: S.hid, foeEach: S.each, foeRollHp: S.rollHp };
  }
  const savePrefs = () => {
    const ch = {}; for (const k of Object.keys(PK)) if (S[PK[k]] !== S.pf[k]) ch[k] = S.pf[k] = S[PK[k]];
    keepPrefs(); AP.set(ch);
  };
  // this device's cache, offered to the account once (untimed: only fills switches the account doesn't have yet)
  const prefsSeed = () => { const c = getJ('dm-foes-prefs'), o = {}; if (c) for (const k of Object.keys(PK)) if (typeof c[PK[k]] === 'boolean') o[k] = c[PK[k]]; return o; };
  const saveLib = () => { SY.stamp(); H.store.set('dm-foes-lib', JSON.stringify(S.lib)); SY.libSoon(); };
  const saveFight = () => { if (!S.tid || S.away || !SY.holds(S.tid)) return;   // only the tab holding the table writes its fight (#504)
    H.store.set(fightKey(), JSON.stringify(S.fight)); SY.fightChanged(S.tid); };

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
    const blank = () => ({ moved: false, h: {}, on: {}, pend: {}, del: [], f: {} });
    const readSync = () => {
      const o = Object.assign(blank(), (() => { const x = getJ('dm-foes-sync'); return x && typeof x === 'object' ? x : {}; })());
      for (const k of ['h', 'on', 'pend', 'f']) if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
      if (!Array.isArray(o.del)) o.del = [];
      return o;
    };
    const st = readSync();
    // whose copies these are: another account signed in on this device (a shared laptop) starts from nothing here,
    // and the last account's list and fights are wiped from the device (theirs are on their own account; unsent
    // changes were warned about at sign-out). Copies from before phase 3 (no account noted) are moved by whoever opens
    // the DM screen first, which is the DM whose device it is.
    const me = H.pb && H.pb.authStore && H.pb.authStore.record ? H.pb.authStore.record.id : '';
    if (me && st.acct && st.acct !== me) {
      try { for (const k of Object.keys(localStorage)) if (/^dm-foes-(lib$|fight-)/.test(k)) H.store.set(k, ''); } catch (_) {}
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, blank(), { acct: me });
      H.store.set('dm-foes-sync', JSON.stringify(st));
    }
    if (me) st.acct = me;
    // Two DM tabs on one device share dm-foes-sync (#504): writing our whole in-memory copy wipes another tab's
    // unsent flag or version for its table. Read fresh and merge only what this call owns (library vs one table).
    const sameAcct = cur => !(me && cur.acct && cur.acct !== me);
    const keepLib = () => {
      const cur = readSync(); if (!sameAcct(cur)) return;
      cur.moved = st.moved; cur.h = st.h; cur.on = st.on; cur.pend = st.pend; cur.del = st.del;
      if (me) cur.acct = me;
      H.store.set('dm-foes-sync', JSON.stringify(cur));
    };
    const keepFight = tid => {
      if (!tid) return;
      const cur = readSync(); if (!sameAcct(cur)) return;
      cur.f[tid] = st.f[tid];
      if (me) cur.acct = me;
      H.store.set('dm-foes-sync', JSON.stringify(cur));
    };
    const hash = t => { const j = JSON.stringify(Object.assign({}, t, { u: 0 })); let x = 2166136261; for (let i = 0; i < j.length; i++) { x ^= j.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); };
    const T = { lib: null, fight: {} }, wait = { lib: 0, fight: {} }, busy = { lib: false, fight: {} };
    let started = false, subLib = false;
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
      keepLib();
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
      H.store.set('dm-foes-lib', JSON.stringify(S.lib)); keepLib();
      if (changed) H.repaint();
    }
    async function libSend(){
      if (busy.lib || !started) return;
      if (!st.moved) for (const t of S.lib) st.pend[t.id] = 1;   // the first time: the whole device list goes (merged, never overwriting)
      const put = S.lib.filter(t => st.pend[t.id]).slice(0, MAX_LIB), del = st.del.slice(0, 200);
      if (!put.length && !del.length && st.moved) return;
      busy.lib = true; const sent = new Map(put.map(t => [t.id, t.u])); let got = false;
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
        sends++; takeLib(r.types || []); got = true;
      } catch (e) { if (!gone(e)) later('lib', '', libSend); }
      busy.lib = false;
      if (Object.keys(st.pend).some(id => S.lib.some(t => t.id === id && t.u !== sent.get(id))) || st.del.length) libSoon();
      return got;   // the answer carried the account's list (start() then skips its own fetch, #787)
    }
    function libSoon(){ if (!started) return; clearTimeout(T.lib); T.lib = setTimeout(libSend, 600); }
    let sends = 0;   // counts finished sends: a list fetched before one finished is older than what it answered
    async function libPull(){ const n = sends; try { const r = await H.api('/api/foes/types'); if (n === sends && !busy.lib) takeLib(r.types || []); } catch (_) {} }

    // ── the fight ──
    // this tab's id on its fight saves: a save sent again after a lost answer never gets its own change laid twice by
    // the server's merge of older saves (#460, table_utils keepChanges). Kept in sessionStorage so a reload of the
    // same tab (which resends the unsent change on its old version) stays the same sender; a second tab gets its own
    // id, so its stale copy still takes the first tab's changes (batch w review). An entry's `s` is the id its unsent
    // change goes under: a tab taking over a closed tab's change keeps that tab's id, so two tabs taking it over at
    // once (or the old tab waking up) look like one resend to the server and the change lands once (#504, P2).
    const SRC = (() => { const mk = () => Math.random().toString(36).slice(2, 12).padEnd(6, '0');
      try { let s = sessionStorage.getItem('dm-foes-src'); if (!/^[a-z0-9]{4,16}$/.test(s || '')) { s = mk(); sessionStorage.setItem('dm-foes-src', s); } return s; } catch (_) { return mk(); } })();
    const F = tid => st.f[tid] || (st.f[tid] = { v: 0, dirty: false, on: false });
    // true only for this tab's own unsent edit (an entry from before #504 without `by` is claimed once, in start())
    const ownDirty = x => !!(x && x.dirty && x.by === SRC);
    // One DM tab per table (#504; Menno, 2 Dec): a browser lock per table. Only the tab holding it edits the fight,
    // sends it and listens to the server; another tab on the same table shows "open in another tab" with Use here and
    // follows this device's copy as the holder writes it (S.away). Two tabs each sending their own copy of one fight
    // counted hits twice or lost them (three reviews), so two never do. The holder closing hands the lock to the
    // waiting tab, which takes over any unsent change (under the closed tab's `s`). Use here asks the holder to finish
    // its save and let go (BroadcastChannel); a tab never lets go while its save is on the way (a late save under the
    // same sender id would undo the new holder's changes: review, 2 Dec), so a stuck tab is closed by hand. Browsers
    // without locks behave as before (every tab holds).
    const LOCKS = !!(typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request);
    const lockName = tid => 'dm-foes-table-' + tid;
    // Next turn pressed in a waiting tab (#1007): the row's turn starts in the tab that holds the fight, never here (its
    // rolls and changes couldn't be saved). owed: this tab's presses no holder has answered yet, sent again when another
    // tab takes the fight and done here when this one does. did: the ids done here, so a press sent twice counts once.
    // The holder answers before it rolls: a holder closed mid-roll costs that roll (Roll to recharge is there), never a
    // second one. since: the fight it was pressed in, so a tab that slept through End fight replays nothing.
    let owed = []; const did = new Set();
    const turnOwed = key => { const o = { turn: S.tid, key, since: H.fightSince(), id: newId() }; owed.push(o); if (bc) bc.postMessage(o); };
    const turnDo = o => { if (!did.has(o.id) && o.since === H.fightSince()) { did.add(o.id); turnStart(o.key); } };
    let own = '', ask = null;   // own: the table this tab holds; ask: this tab's claim (held or queued)
    const holds = tid => !LOCKS || own === tid;
    const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel('dm-foes-tabs') : null;
    function dropSub(tid){ if (sub.tid === tid) { if (sub.off) sub.off().catch(() => {}); sub = { tid: '', id: '', off: null }; } }
    // let go of a held lock once this tab's save for it isn't on the way any more
    const letGo = me => { const go = () => { if (busy.fight[me.tid]) return setTimeout(go, 100); me.stop(); }; go(); };
    // Use here names the tab that asked: another waiting tab the lock reaches first passes it on (the browser hands a
    // lock to the longest waiting tab, not the one that tapped)
    let wanted = null;   // {tid, to, at}
    const passOn = tid => !!(wanted && wanted.tid === tid && wanted.to !== SRC && Date.now() - wanted.at < 10000);
    function lost(me){   // this tab no longer holds me.tid (handed over, or taken): it watches again
      if (me !== ask) return;
      if (own === me.tid) own = '';
      ask = null; dropSub(me.tid); clearTimeout(T.fight[me.tid]);
      if (S.tid === me.tid) { S.away = true; S.open = ''; S.ask = ''; S.fight = cleanFight(getJ('dm-foes-fight-' + me.tid)); H.repaint(); claim(me.tid); }
    }
    // the lock is this tab's: it shows this device's copy of the fight and reads the account's (fightOpen)
    const gotFor = me => () => new Promise(async res => {
      me.rel = res; if (me !== ask) return res();
      if (passOn(me.tid)) {   // queued again behind the tab that asked, while a tab still waits for it (no lone ping-pong)
        let q = null; try { q = await navigator.locks.query(); } catch (_) {}
        if (me !== ask) return res();
        if (q && q.pending.some(l => l.name === lockName(me.tid))) { ask = null; res(); claim(me.tid); return; }
      }
      wanted = null; if (bc) bc.postMessage({ got: me.tid, by: SRC });
      // the shared entry, not this tab's memory: a tab that held this table before kept its old unsent flag, and
      // resending it under its old version counted the holder's hits since then twice (review, 2 Dec)
      { const d = diskEntry(me.tid); if (d) st.f[me.tid] = d; }
      own = me.tid; S.asked = false;
      if (S.tid === me.tid) { S.away = false; S.fight = cleanFight(getJ('dm-foes-fight-' + me.tid)); H.repaint();
        const mine = owed.filter(o => o.turn === me.tid); owed = owed.filter(o => o.turn !== me.tid); mine.forEach(turnDo);
        fightOpen(me.tid); }
    });
    function release(){ if (!ask) return; const old = ask; ask = null; if (own === old.tid) own = ''; dropSub(old.tid); letGo(old); }
    function claim(tid){
      if (!LOCKS || !tid || (ask && ask.tid === tid)) return;
      release();
      const ac = new AbortController(), me = ask = { tid, rel: null, stop(){ ac.abort(); if (me.rel) me.rel(); } }, got = gotFor(me);
      navigator.locks.request(lockName(tid), { ifAvailable: true }, l => {
        if (l) return got();
        if (me !== ask) return;
        if (S.tid === tid && !S.away) { S.away = true; H.repaint(); }
        navigator.locks.request(lockName(tid), { signal: ac.signal }, got).catch(() => lost(me));
      }).catch(() => lost(me));
    }
    // Use here: the holder finishes the save on its way, then lets go (never taken from it: see above)
    function take(){
      const tid = S.tid; if (!LOCKS || !bc || !tid || own === tid) return;
      wanted = { tid, to: SRC, at: Date.now() }; bc.postMessage({ give: tid, to: SRC });
      addEventListener('pagehide', () => { if (S.asked) bc.postMessage({ cancel: tid }); }, { once: true });   // the tab that asked closed
      S.asked = true; H.repaint();
    }
    if (bc) bc.onmessage = e => {
      const m = e.data || {};
      if (m.turn) { if (own === m.turn && S.tid === m.turn) { bc.postMessage({ did: m.id }); turnDo(m); } return; }
      if (m.did) { owed = owed.filter(o => o.id !== m.did); return; }
      if (m.got) owed.filter(o => o.turn === m.got).forEach(o => bc.postMessage(o));
      if (m.got || m.cancel) { const t = m.got || m.cancel; if (wanted && wanted.tid === t) wanted = null; if (m.got && S.asked && S.tid === t) { S.asked = false; H.repaint(); } return; }
      if (!m.give) return;
      wanted = { tid: m.give, to: m.to, at: Date.now() };
      if (own !== m.give || !ask) return;
      // a turn that is starting here (its recharge roll on the way), or any roll, is finished and saved first (#1007)
      // (10 s at most: a roll that hangs doesn't keep the fight here; this tab can't save its late result any more)
      const me = ask, till = Date.now() + 10000, go = () => { if ((S.starting || S.busy) && Date.now() < till) return setTimeout(go, 50); if (me === ask) { lost(me); letGo(me); } }; go();
    };
    // adopt another tab's stored entry for tid when this tab isn't busy or holding its own unsent edit for tid (#504)
    const syncF = tid => {
      if (!tid || busy.fight[tid] || ownDirty(st.f[tid])) return F(tid);
      const cur = readSync(); if (sameAcct(cur) && cur.f[tid]) st.f[tid] = cur.f[tid];
      return F(tid);
    };
    const diskEntry = tid => { const cur = readSync(); return sameAcct(cur) ? cur.f[tid] : null; };
    const diskDirty = tid => { const d = diskEntry(tid); return !!(d && d.dirty); };
    // the fight from the account becomes this device's (and the screen's, if this table is open)
    function takeFight(tid, fight, v){
      const f = cleanFight(fight); H.store.set('dm-foes-fight-' + tid, JSON.stringify(f));
      const x = F(tid); x.v = v; x.dirty = false; x.on = true; keepFight(tid);
      if (S.tid === tid) { S.fight = f; if (S.open && !f.copies.some(c => c.id === S.open)) S.open = ''; H.repaint(); H.order(); }
    }
    // Damage the server merged into a save (sent: the fight as sent, back: as stored): each copy's HP lost on the way,
    // taken off the same copy in this device's newer fight (and the open screen's), never below 0
    // …and (#460) each other field the server laid from another copy (the board's conditions, Hidden, a new name),
    // while this device's copy still holds what it sent
    function landMerged(tid, sent, back){
      const lost = {}, put = {}, J = v => JSON.stringify(v === undefined ? null : v);
      for (const c of (back && back.copies) || []) {
        const s = (sent.copies || []).find(x => x.id === c.id); if (!s) continue;
        if (+s.hp > +c.hp) lost[c.id] = +s.hp - +c.hp;
        for (const k of new Set(Object.keys(s).concat(Object.keys(c)))) if (k !== 'id' && k !== 'hp' && J(s[k]) !== J(c[k])) (put[c.id] = put[c.id] || {})[k] = [s[k], c[k]];
      }
      const links = FU.initDiff(sent.init, back && back.init);   // (and the other screen's links between rows and enemies)
      if (!Object.keys(lost).length && !Object.keys(put).length && !Object.keys(links).length) return;
      const hit = f => { for (const c of (f && f.copies) || []) {
        if (lost[c.id]) c.hp = Math.max(0, (+c.hp || 0) - lost[c.id]);
        for (const k of Object.keys(put[c.id] || {})) { const [was, now] = put[c.id][k]; if (J(c[k]) !== J(was)) continue; if (now === undefined) delete c[k]; else c[k] = now; }
      } FU.layInit(f, links); return f; };
      H.store.set('dm-foes-fight-' + tid, JSON.stringify(hit(cleanFight(getJ('dm-foes-fight-' + tid)))));
      if (S.tid === tid && S.fight) { hit(S.fight); H.repaint(); }
    }
    // the first time a table's fight meets the account: both lists of copies (and their types) together, nothing lost
    function mergeFights(a, b){
      const A = cleanFight(a), B = cleanFight(b);
      for (const k of Object.keys(B.types)) if (!A.types[k]) A.types[k] = B.types[k];
      for (const c of B.copies) if (A.copies.length < MAX_COPIES && !A.copies.some(x => x.id === c.id)) A.copies.push(c);
      for (const k of Object.keys(B.num)) A.num[k] = Math.max(A.num[k] || 0, B.num[k]);
      for (const k of Object.keys(B.init)) if (!(A.init[k] || []).length) A.init[k] = B.init[k];
      A.lair = A.lair || B.lair;
      return A;
    }
    // Live changes to the fight of the table showing only: one subscription, moved when the DM switches table (the
    // old one used to stay, one per table ever opened; #64). Another table's fight is read afresh when it's opened.
    // late: a change that came in while this screen's own save was under way or waiting. That save's answer can be older
    // than it (the other screen's save landed just after), so it is looked at again once this one is done (sendNow, #1212)
    let sub = { tid: '', id: '', off: null }, late = null;
    function listen(tid, id){
      if (!id || !H.pb || tid !== S.tid || sub.id === id) return;
      if (sub.off) sub.off().catch(() => {});
      const me = sub = { tid, id, off: null }; late = null;   // (another fight's news, also a new DM's at the same table, never lands on this one)
      // (a refused subscribe isn't tried again: it goes live with the next connect, keepLive, #663)
      const s = window.liveSub(H.pb, () => H.pb.collection('foe_fights').subscribe(id, e => {
        if (me !== sub || !e.record || e.action === 'delete') return;
        takeFogged(tid, e.record.fogged);   // the fog changes on the board without a new version of the fight
        late = { tid, v: +e.record.v, data: e.record.data }; follow(tid);
      }));
      me.off = () => { s.stop(); return Promise.resolve(); };
    }
    // takes the newest live change over, unless it is no news or this device still has something of its own to send
    function follow(tid){
      const x = F(tid); if (!late || late.tid !== tid || !holds(tid) || ownDirty(x) || diskDirty(tid) || busy.fight[tid]) return;
      const l = late; late = null; if (l.v > x.v) takeFight(tid, l.data, l.v);
    }
    // the DM switched to a table with no fight on the account yet: the old table's subscription goes now
    function unlisten(){ if (sub.tid && sub.tid !== S.tid) { if (sub.off) sub.off().catch(() => {}); sub = { tid: '', id: '', off: null }; } }
    // isRead(tid): settles once this tab has read the account's fight for the table (a device's own copy may be a day old):
    // before that no turn starts by itself (dm.js passedOn, #1161). A waiting tab follows the tab that reads
    const reads = {}, reading = tid => { const r = reads[tid]; if (r && !r.done) return r; const n = reads[tid] = { done: false }; n.p = new Promise(ok => { n.ok = () => { n.done = true; ok(); }; }); return n; };
    const isRead = tid => S.away ? Promise.resolve() : (reads[tid] || reading(tid)).p;
    async function fightOpen(tid){
      const rd = reading(tid); if (!started) return;
      claim(tid); if (!holds(tid)) return;   // another tab holds this table: it reads and sends; this one follows it
      let r; try { r = await H.api('/api/foes/fight?table=' + encodeURIComponent(tid)); } catch (e) { if (!gone(e)) later('fight', tid, () => { if (S.tid === tid) fightOpen(tid); }); return; }
      Promise.resolve().then(rd.ok);   // (once what follows, up to its own send, is done)
      const hadV = st.f[tid] ? st.f[tid].v : -1;   // before another tab's entry is adopted: this screen's fight goes with hadV
      const x = syncF(tid), mine = getJ('dm-foes-fight-' + tid);
      if (r.id) listen(tid, r.id); else unlisten();
      takeFogged(tid, r.fogged);
      // the merge starts from the account's fight, so it goes with that version (#460): a board change saved before it
      // lands is then laid on it by the server, not undone
      if (!x.on && mine && r.fight) { const m = mergeFights(r.fight, mine); H.store.set('dm-foes-fight-' + tid, JSON.stringify(m)); if (S.tid === tid) { S.fight = m; H.repaint(); H.order(); } x.v = r.v; x.on = true; x.dirty = true; x.by = SRC; x.s = SRC; keepFight(tid); return fightSend(tid); }
      if (x.dirty || (!r.fight && mine && cleanFight(mine).copies.length)) { x.s = x.dirty ? x.s || x.by || SRC : SRC; x.dirty = true; x.by = SRC; keepFight(tid); return fightSend(tid); }
      if (r.fight && (r.v !== x.v || r.v !== hadV)) takeFight(tid, r.fight, r.v);
    }
    // A fight someone else started (#419: the co-DM, on their own DM screen) has no record this screen listens to yet:
    // dm.js calls this when the table's board changes (a saved fight updates the board), and it reads the fight once
    // every 3 seconds at most, until there is one to follow
    let sought = 0, soon = 0;
    function seek(){
      if (!started || !S.tid || sub.id || busy.fight[S.tid]) return;
      const wait = sought + 3000 - Date.now();
      if (wait > 0) { if (!soon) soon = setTimeout(() => { soon = 0; seek(); }, wait); return; }   // the last change in a burst still counts
      sought = Date.now(); fightOpen(S.tid);
    }
    // an unsent change keeps the sender id it goes under, also when this tab took it over and edits it before its first
    // read answers (#507: a fresh id there laid the closed tab's landed save again). Only one tab holds a table, so
    // that id has no other sender left; without locks every tab edits, so another tab's entry gets this tab's own id
    // shortcut: without Web Locks (Safari before 15.4) an edit on another tab's unsent change still takes a fresh id, so
    // that case can count a landed hit twice as before #507; trigger to revisit: a player report from such a browser
    function fightChanged(tid){ const x = F(tid); if (!x.dirty || !x.s || (!LOCKS && x.by !== SRC)) x.s = SRC;
      x.dirty = true; x.gen = (x.gen || 0) + 1; x.by = SRC; keepFight(tid); if (!started) return; clearTimeout(T.fight[tid]); T.fight[tid] = setTimeout(() => fightSend(tid), 400); }
    // a table this tab no longer shows (a retry, back online): sent only while no other tab holds it (#504)
    function fightSend(tid){
      if (!started || busy.fight[tid]) return;
      if (holds(tid)) return sendNow(tid);
      navigator.locks.request(lockName(tid), { ifAvailable: true }, l => l ? sendNow(tid) : null).catch(() => {});
    }
    // Roll initiative was still rolling when the DM left campaign tid (#1265): that roll's row gets its enemies in the saved
    // fight, or (on: false, a Hidden enemy linked before a roll that never came) loses them. Under the campaign's lock, so never while another tab holds the fight (5 seconds at most to get it)
    function linkLeft(tid, key, ids, on, ok){
      const put = () => { if (!ok()) return; syncF(tid); const f = cleanFight(getJ('dm-foes-fight-' + tid)), was = f.init[key] || [];
        const now = on ? Array.from(new Set(was.concat(ids.filter(i => f.copies.some(c => c.id === i))))) : was.filter(i => !ids.includes(i)); if (now.length === was.length) return;
        f.init[key] = now; H.store.set('dm-foes-fight-' + tid, JSON.stringify(f)); fightChanged(tid); };
      if (!LOCKS) return put();
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
      navigator.locks.request(lockName(tid), { signal: ac.signal }, () => { clearTimeout(t); put(); }).catch(() => {});
    }
    async function sendNow(tid){
      if (busy.fight[tid]) return;
      const x = F(tid); if (!x.dirty) return;
      // the shared entry first: the tab that held this table since took this change over and sent it, or saved a newer
      // copy: this tab's flag goes, nothing is sent
      const d0 = diskEntry(tid);
      if (d0 && ((d0.dirty && d0.by !== SRC) || (!d0.dirty && +d0.v > +x.v))) { st.f[tid] = d0; return; }
      const gen = x.gen || 0, fight = cleanFight(getJ('dm-foes-fight-' + tid));
      for (const k of Object.keys(fight.types)) if (!fight.copies.some(c => c.t === k)) { delete fight.types[k]; delete fight.num[k]; }   // types no copy uses don't travel (keeps the fight small)
      busy.fight[tid] = true;
      try {
        // v: the version this device last had, so damage players landed meanwhile stays (map mode #248, foes.pb.js); not
        // before this device has met the account's fight (x.on), whose HP it then already holds (mergeFights)
        const r = await H.api('/api/foes/fight', Object.assign({ table: tid, fight: fight || {}, src: x.s || SRC }, x.on ? { v: x.v } : {}));
        wait.fight[tid] = 0; x.v = r.v; x.on = true; x.stuck = false; if ((x.gen || 0) === gen) x.dirty = false; listen(tid, r.id); takeFogged(tid, r.fogged);
        // another tab on this device changed this table while the save travelled (#504): its unsent flag and its newer
        // copy here stay, and it sends them itself
        const d = diskEntry(tid), other = !!(d && d.dirty && d.by && d.by !== SRC);
        if (r.merged && (x.gen || 0) === gen && !other) takeFight(tid, r.fight, r.v);   // the server laid players' damage on it: show that
        // …and when the DM changed the fight while this save travelled, lay that damage on the newer copy here, or the
        // next save (whose base is now r.v) would put the HP back and the player's hit would be lost (review, 19 Nov)
        else { if (!other && !(d && !d.dirty && +d.v > +x.v)) keepFight(tid); if (r.merged && r.fight) landMerged(tid, fight, r.fight); }
        if (S.tid === tid) H.order();   // an order that went out before this save goes again (dm.js st.early, #356, #1041)
      } catch (e) {
        // the server wasn't reached: tried again after the backoff (a change meanwhile used to restart it every 0.4 s)
        if (!gone(e)) { later('fight', tid, () => fightSend(tid)); busy.fight[tid] = false; return; }
        // refused (too big, or not your table any more): it stays unsent here, so no other device's save replaces it;
        // tried again on the next change
        else { x.stuck = true; const d = diskEntry(tid); if (!(d && (d.dirty ? d.by !== SRC : +d.v > +x.v))) keepFight(tid); if (e.status === 400 && S.tid === tid) { S.info = '{{plain:home.dm.foes.syncFightBig}}'; H.repaint(); } busy.fight[tid] = false; return; }
      }
      busy.fight[tid] = false;
      if (x.dirty) fightChanged(tid); else follow(tid);
    }
    function start(){
      if (started) return;
      // signed out: dm.js is on its way to the sign-in page, so no requests that can only answer 401 (QA 26 Nov, #7)
      if (!H.pb || !H.pb.authStore || !H.pb.authStore.isValid) return;
      ensure();   // this device's list is read first: an answer from the server is laid over it, never in its place
      started = true;
      libSend().then(got => { if (!got) libPull(); });   // the first send answers with the list: no second fetch (#787)
      // live: the server pings this account's own topic when its bestiary changes on another device (server/live_pings.go, #110)
      if (H.pb && !subLib) { subLib = true; let t = 0; window.liveSub(H.pb, () => H.pb.realtime.subscribe('dt/foes/' + ((H.pb.authStore.record || {}).id || '-'), () => { clearTimeout(t); t = setTimeout(() => { if (!busy.lib && !Object.keys(st.pend).length) libPull(); }, 300); })); }   // once: a refused one goes live later (keepLive, #663)
      // unsent tables saved before #504 have no owner: the first tab to start claims them, so one tab sends each (nit 4)
      const cur = readSync(); let claimed = false;
      if (sameAcct(cur)) for (const tid of Object.keys(cur.f)) { const e = cur.f[tid]; if (e && e.dirty && !e.by) { e.by = e.s = SRC; st.f[tid] = e; claimed = true; } }
      if (claimed) H.store.set('dm-foes-sync', JSON.stringify(cur));
      if (S.tid) fightOpen(S.tid);
      // only this tab's own unsent tables: another tab resending one on the same base would get its damage laid twice (#504)
      addEventListener('online', () => { wait.lib = 0; libSend(); for (const tid of Object.keys(st.f)) if (ownDirty(st.f[tid])) { wait.fight[tid] = 0; fightSend(tid); } });
      // another tab on this device saved the table showing here: its live event was skipped while that save was still
      // unsent on this device (listen), so the fight is read once now (#504)
      const asked = {};
      addEventListener('storage', e => {
        if (S.away && S.tid && e.key === 'dm-foes-fight-' + S.tid) { S.fight = cleanFight(getJ(e.key)); H.repaint(); return; }   // the holder's change, shown here
        if (e.key !== 'dm-foes-sync' || !S.tid || busy.fight[S.tid] || ownDirty(F(S.tid))) return;
        const d = diskEntry(S.tid);
        if (d && !d.dirty && +d.v > +F(S.tid).v && +d.v > (asked[S.tid] || 0)) { asked[S.tid] = +d.v; fightOpen(S.tid); }
      });
    }
    return { stamp, libSoon, fightOpen, fightChanged, start, unlisten, release, seek, take, holds, turnOwed, isRead, saveNow: () => { clearTimeout(T.fight[S.tid]); fightSend(S.tid); }, unsaved: tid => diskDirty(tid || S.tid), linkLeft, st };
  };

  const alive = c => c.hp > 0;
  const copyOf = id => S.fight.copies.find(c => c.id === id);

  // ── Drawing ────────────────────────────────────────────────────────────────────────────
  const esc = s => H.esc(s);
  // the d20s of a roll with advantage or disadvantage: the one kept in bold, the other struck out (by place, so two
  // equal dice still show which one counted)
  const keptDice = (vals, mode, pick) => { let kept = false; return vals.map(v => { const k = !mode || (!kept && v === pick); if (k && mode) kept = true; return k ? '<b>' + (+v) + '</b>' : '<s>' + (+v) + '</s>'; }).join(' '); };
  const modeWord = m => m === 'adv' ? '{{home.dm.adv}}' : m === 'dis' ? '{{home.dm.dis}}' : '{{home.dm.normal}}';
  const sw = (id, on, title, help) => '<button type="button" class="dmhid" id="' + id + '" role="switch" aria-checked="' + on + '"><span class="dmsw" aria-hidden="true"><span></span></span><span><b>' + title + '</b><span class="small muted">' + help + '</span></span></button>';
  const ask = (id, text, noId, yesAttr, yesText) => '<div class="dmask" role="group" aria-labelledby="' + id + '"><p class="small" id="' + id + '">' + text + '</p><div class="row saverow"><button type="button" class="btn" id="' + noId + '">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" ' + yesAttr + '>' + yesText + '</button></div></div>';
  const fld = (id, label, val, extra) => '<label class="dmfield"><span class="small muted">' + label + '</span><input id="' + id + '" autocomplete="off" value="' + esc(val) + '" ' + (extra || '') + '></label>';

  // Both cards. An open form's typed text is read from the page first: anything may redraw them mid-typing (a roll, a
  // change from the DM's other device), and the form draws from S.form (#64)
  // The book's list loads the first time the cards draw (after this paint; not again after a failure: its Try again does)
  const card = () => { ensure(); if (S.away) return awayCard(); if (S.form && H.root.querySelector('.foeform')) readForm(H.root);
    const B = S.book; if (!B.data[B.ed] && !B.err && B.load !== B.ed) Promise.resolve().then(() => loadBook(B.ed));
    return '<div id="dmfoes">' + fightCard() + bookCard() + libCard() + '</div>'; };
  // this table's enemies are open in another tab (#504): one tab edits a fight; Use here moves it to this one
  const awayCard = () => '<div id="dmfoes"><section class="card dmfoe" id="dmfight2">' + H.secH('👹', '{{home.dm.foes.fightTitle}}')
    + '<p class="small" role="status">{{home.dm.foes.away}}</p>' + (S.asked ? '<p class="small muted" role="status" id="foewait">{{home.dm.foes.useWait}}</p>'
      : '<div class="row saverow"><button type="button" class="btn primary" id="foeuse">{{home.dm.foes.useHere}}</button></div>') + '</section></div>';
  // dm.js asks for each monster row of the turn order (key = its name, lower case): false when everything it stands for is down or gone
  const aliveRow = key => { ensure(); const ids = S.fight.init[key]; return !Array.isArray(ids) || ids.map(copyOf).filter(Boolean).some(alive); };
  // A row whose enemies were all taken out of the fight (#1127): its entry in fight.init is there but names nobody any
  // more. No entry at all is a name the DM typed. dm.js leaves such a row out everywhere, also on the DM's own card.
  const goneRow = key => { ensure(); const ids = S.fight.init[key]; return Array.isArray(ids) && !ids.some(copyOf); };
  // the DM rolled initiative under that name in Your dice after all: the row is a typed one now. True when it was gone
  const typedRow = key => { if (!goneRow(key)) return false; delete S.fight.init[key]; saveFight(); return true; };
  // "Bloodied" for a turn-order row (phase 3; Menno, 11 Nov: a group row shows it as soon as any standing copy is at
  // half its HP or below). The players' strip gets only this yes/no, never HP or AC (dm.js turnsPublic).
  // Only copies the players see at "Bloodied" or "HP bar" count (#263): a Name only or Hidden copy never shows it.
  const bloodRow = key => { ensure(); const ids = S.fight.init[key]; return Array.isArray(ids) && ids.map(copyOf).filter(Boolean).some(c => alive(c) && c.hp * 2 <= c.max && !['h', 'n'].includes(visOf(c)) && !S.fight.hb && !c.hb); };   // (#347: the hide-bloodied switch)
  // A row whose copies are all down and all Name only (#290; Menno, 25 Nov): it stays in the turn order as Down (the
  // players' strip too), instead of leaving it, and Next goes past it. Other enemies at 0 HP leave the order as before.
  const downRow = key => { ensure(); const cs = (S.fight.init[key] || []).map(copyOf).filter(Boolean); return cs.length > 0 && cs.every(c => !alive(c) && visOf(c) === 'n'); };
  // A row whose copies are all Hidden from the players (#263): dm.js leaves it off their strip (the server checks it
  // again, board_utils turnsSeen, by the same match of row name to copies)
  const hiddenRow = key => { ensure(); const cs = (S.fight.init[key] || []).map(copyOf).filter(Boolean); return cs.length > 0 && cs.every(unseen); };
  // the Lair row for the turn order (dm.js turnOrder): initiative 20, losing ties; none when the switch is off
  const lairRows = () => { ensure(); return S.fight.lair ? [{ name: '{{plain:home.dm.foes.lairRow}}', t: 20, pc: false, c: '', hid: false, lair: true }] : []; };

  // a new fight: the enemies stay, but none has rolled initiative yet (dm.js calls this when New fight starts)
  const newFight = () => { ensure(); if (S.away) return; S.fight.init = Object.create(null); S.stuck = ''; saveFight(); H.repaint(); };
  // the fight is over (dm.js End fight): the enemies stay, every open row and box closes (#1024)
  const endFight = () => { ensure(); S.stuck = ''; S.open = ''; S.amt = ''; S.ask = ''; S.cond = ''; S.stat = ''; S.gs.open = false; H.repaint(); };
  /*__PARTS__*/   // tools/build.js puts the parts here (fight, book, bestiary, taps), inside this same function
  // for the NPC profile (web/dm-npcs.js, #694): the fight add, the picture's upload steps, a role's drawing, and the
  // stat blocks it may link (My enemies by id; the book's monsters of the edition the book card shows)
  const types = () => (ensure(), S.lib.map(t => ({ id: t.id, name: t.name })));
  const book = async () => { ensure(); const ed = S.book.ed; await loadBook(ed); const D = S.book.data[ed]; return { ed, list: D ? D.m.map(m => ({ i: m.i, n: m.n })) : null }; };
  window.DMFoes = { addNpc, framedPic, look: lookSvg, types, book, init: hooks => { H = hooks; AP = window.AcctPrefs({ pb: H.pb, seed: prefsSeed, on: () => { if (S.libRead) { prefsIn(); keepPrefs(); H.repaint(); } } }); SY = makeSync(); bind(H.root); H.root.addEventListener('click', e => { if (e.target.closest('#foeuse')) SY.take(); }); SY.start(); AP.start(); return { look: ensure, card, initBtn, toRoll, stuck, allDown, label, endFight, away: () => !!S.away, unsaved: () => SY.unsaved(), ready: readyCount, alive: aliveRow, gone: goneRow, typed: typedRow, down: downRow, bloodied: bloodRow, hidden: hiddenRow, newFight, lair: lairRows, turnStart, isRead: () => { ensure(); return SY.isRead(S.tid); }, seek: () => SY.seek(), escape: () => escapeKey() }; } };
})();
