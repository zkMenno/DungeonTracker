// ── DM enemies (loaded by /dm before web/dm.js; spec: the D&D project doc claude/spec-dm-enemies.md) ──────────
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
// The enemy tracker lives in five files (split along its sections, #64, 12 Nov 2026), joined into the one served
// dm-foes.js by tools/build.js: the four parts go in at the /*__PARTS__*/ mark near the end of this file, inside its
// function, so they share its names as before (one scope, one request, nothing added). The parts aren't scripts on
// their own: eslint checks the joined file (dist/lint/dm-foes.js), as for the packs.
//   dm-foes.js           this file: shared state, helpers, what's saved on the device and on the account, init
//   dm-foes-fight.js     👹 the fight: rolls, changes, its card
//   dm-foes-book.js      📖 the monster book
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
//                        (+ _v and _h: the account's version it builds on and the saves it holds, #507)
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
    fogged: new Set(),   // the copies standing under the board's fog of war (#338; the server's foe_fights.fogged): hidden from players like Hidden ones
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
  // An enemy token's look on the map board (#278): "none" (initial only) or a creature type's icon (web/token-icons.svg).
  // Not chosen: the board follows the type's creature type (server/pb_hooks/board_utils.js lookOf, same list and order).
  const LOOKS = ['swarm', 'beast', 'undead', 'dragon', 'humanoid', 'monstrosity', 'fiend', 'elemental', 'giant', 'construct', 'plant', 'fey', 'celestial', 'aberration', 'ooze'];
  const LOOK_OK = ['none'].concat(LOOKS);
  const NPC_SP = ['human', 'aasimar', 'dragonborn', 'dwarf', 'elf', 'gnome', 'goliath', 'halfling', 'orc', 'tiefling'];   // the 2024 SRD species (data/art/npcs.json)
  const lookFromKind = kind => { const w = String(kind || '').toLowerCase().split('(')[0].split(/[^a-z]+/); return LOOKS.find(l => w.includes(l)) || ''; };
  // An enemy's own monster icon (#289): /monster-icons/index.json maps a book monster's id (src "2024:goblin") to
  // [family, accent, mark]; each drawn family is its own small SVG. Loads once, on the first enemy that has one, then
  // repaints. Same as web/board.js monsterIcon.
  let miIdx = null, miWait = null;
  function monsterIcon(id){
    if (!id) return null;
    if (!miIdx) {
      if (!miWait) miWait = fetch(withV('/monster-icons/index.json')).then(r => r.ok ? r.json() : null).catch(() => null)
        .then(j => { miIdx = j && j.ids && Array.isArray(j.drawn) ? j : { v: '', ids: {}, drawn: [] }; if (H) H.repaint(); });
      return null;
    }
    const e = Object.prototype.hasOwnProperty.call(miIdx.ids, id) ? miIdx.ids[id] : null;
    if (!e || !miIdx.drawn.includes(e[0])) return null;
    const q = '?v=' + miIdx.v;
    return { href: '/monster-icons/' + e[0] + '.svg' + q + '#m', acc: e[1], mark: e[2] ? '/monster-icons/marks.svg' + q + '#k-' + e[2] : '' };
  }
  // An everyday NPC's role icon (#332): /npc-icons/index.json maps a role (ty.role, "innkeeper") to [family, accent] and
  // a species (ty.sp) or age (ty.age) to its mark. Loads once, on the first NPC row, then repaints. Same as web/board.js
  // npcIcon; the server sends players the same (board_utils.js npcOf).
  let niIdx = null, niWait = null;
  function npcIcon(ty){
    if (!ty || typeof ty.role !== 'string' || !ty.role) return null;
    if (!niIdx) {
      if (!niWait) niWait = fetch(withV('/npc-icons/index.json')).then(r => r.ok ? r.json() : null).catch(() => null)
        .then(j => { niIdx = j && j.ids && Array.isArray(j.drawn) ? j : { v: '', ids: {}, drawn: [], species: {}, ages: {} }; if (H) H.repaint(); });
      return null;
    }
    const own = (o, k) => o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : '';
    const e = own(niIdx.ids, ty.role); if (!e || !niIdx.drawn.includes(e[0])) return null;
    const q = '?v=' + niIdx.v, mk = k => /^[a-z0-9-]{1,30}$/.test(k || '') ? '/npc-icons/marks.svg' + q + '#k-' + k : '';
    return { href: '/npc-icons/' + e[0] + '.svg' + q + '#m', acc: e[1], mark: mk(own(niIdx.species, ty.sp)), mark2: mk(own(niIdx.ages, ty.age)) };
  }
  const bookId = ty => { const m = /^20(?:14|24):([a-z0-9]+(?:-[a-z0-9]+){0,7})$/.exec(ty && typeof ty.src === 'string' ? ty.src : ''); return m && m[1].length <= 40 ? m[1] : ''; };
  // what an enemy's token shows on the board (server/pb_hooks/board_utils.js lookOf, npcOf, monsterOf), small, for the DM's rows:
  // the DM's chosen look, else an NPC's role icon, else its own icon, else its creature type's; '' for "initial only" or nothing known
  function lookSvg(ty){
    if (!ty || ty.look === 'none') return '';
    const mic = ty.look ? null : npcIcon(ty) || monsterIcon(bookId(ty)), k = ty.look || lookFromKind(ty.kind);   // an NPC's role icon first (#332)
    if (!mic && !k) return '';
    const href = mic ? mic.href : withV('/token-icons.svg') + '#t-' + k;
    return '<svg class="foeic' + (mic ? ' mon' : '') + '" aria-hidden="true"' + (mic ? ' style="--ia:' + esc(mic.acc) + '"' : '') + '><use href="' + esc(href) + '"></use>'
      + (mic && mic.mark2 ? '<use href="' + esc(mic.mark2) + '"></use>' : '') + (mic && mic.mark ? '<use href="' + esc(mic.mark) + '"></use>' : '') + '</svg>';
  }
  function cleanType(o){
    if (!o || typeof o !== 'object') return null;
    // hit: the to-hit bonus, or null for an action with no attack roll; rc: recharges on a d6 roll of rc or more
    const atk = (Array.isArray(o.atk) ? o.atk : []).slice(0, MAX_ATK).map(a => ({ n: txt(a && a.n, 40), hit: opt(a && a.hit, -20, 40), dmg: a && parseDmg(a.dmg) ? txt(a.dmg, 40) : '', rc: rcOf(a && a.rc) })).filter(a => a.n);
    const t = { id: goodId(o.id) ? o.id : newId(), name: txt(o.name, 60) || '?', ac: num(o.ac, 0, 40, 10), hp: num(o.hp, 1, 9999, 1),
      hpf: parseDmg(o.hpf, true) ? txt(o.hpf, 20) : '', ib: num(o.ib, -10, 30, 0), atk, notes: txt(o.notes, 400),
      la: num(o.la, 0, 5, 0), ab: six(o.ab, 1, 30), sv: six(o.sv, -10, 20),
      x: longTxt(o.x, 2600), src: txt(o.src, 50), cr: txt(o.cr, 6), kind: txt(o.kind, 60), u: num(o.u, 0, 9e15, 0) };   // u: when it was last changed (ms), so the newer copy wins between devices
    if (LOOK_OK.includes(o.look)) t.look = o.look;   // the token's look (#278), only when the DM chose one (as server/pb_hooks/foes_utils.js)
    // an everyday NPC role from the book (#293: Innkeeper…) and, for it only, its species and age (#332): the token's
    // role icon and marks. Human and adult are the plain drawing, so they aren't stored (as server/pb_hooks/foes_utils.js)
    if (typeof o.role === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+){0,5}$/.test(o.role) && o.role.length <= 40) {
      t.role = o.role; if (NPC_SP.includes(o.sp) && o.sp !== 'human') t.sp = o.sp; if (o.age === 'young' || o.age === 'old') t.age = o.age; }
    return t;
  }
  // a save's bonus: its own, else the score's modifier, else +0
  const saveBonus = (ty, i) => ty.sv[i] !== null ? ty.sv[i] : ty.ab[i] !== null ? Math.floor((ty.ab[i] - 10) / 2) : 0;
  // What players see of a copy (#263; the server's rule: server/pb_hooks/board_utils.js foesSummary): h Hidden, n Name
  // only, b Bloodied/down (the default, stored as no vis at all), p HP bar (tenths, never numbers)
  const VIS = ['h', 'n', 'b', 'p'];
  const visOf = c => c && VIS.includes(c.vis) ? c.vis : 'b';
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
  function cleanFight(o){
    const f = { types: Object.create(null), copies: [], num: Object.create(null), init: Object.create(null), lair: false };   // no inherited keys: a monster named "constructor" must not find one
    if (!o || typeof o !== 'object') return f;
    f.lair = o.lair === true;
    if (o.hb === true) f.hb = true;   // hide Bloodied from players at this table (#347; the server: board_utils hidesBloodied)
    for (const k of Object.keys(o.types || {}).slice(0, MAX_LIB)) { const t = cleanType(Object.assign({}, o.types[k], { id: k })); if (t && goodId(k)) f.types[k] = t; }
    for (const c of (Array.isArray(o.copies) ? o.copies : []).slice(0, MAX_COPIES)) {
      if (!c || !goodId(c.id) || !f.types[c.t]) continue;
      const max = num(c.max, 1, 9999, 1), ty = f.types[c.t];
      f.copies.push({ id: c.id, t: c.t, name: txt(c.name, 60) || '?', max, hp: num(c.hp, 0, max, max),
        cond: CONDS.map(x => x[0]).filter(n => Array.isArray(c.cond) && c.cond.includes(n)),   // known names only, each once, in the list's order
        lu: num(c.lu, 0, ty.la, 0), sp: ty.atk.map((a, i) => i).filter(i => ty.atk[i].rc && Array.isArray(c.sp) && c.sp.includes(i)) });
      if (VIS.includes(c.vis) && c.vis !== 'b') f.copies[f.copies.length - 1].vis = c.vis;   // what players see (#263); none = Bloodied/down
      if (c.hb === true) f.copies[f.copies.length - 1].hb = true;   // this enemy's Bloodied hidden from players (#347)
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
    seen = tid ? H.store.get(fightKey()) : null; S.fight = cleanFight(tid ? getJ(fightKey()) : null);
    SY.unlisten(); if (tid) SY.fightOpen(tid);
  }
  const savePrefs = () => H.store.set('dm-foes-prefs', JSON.stringify({ hid: S.hid, each: S.each, rollHp: S.rollHp }));
  const saveLib = () => { SY.stamp(); H.store.set('dm-foes-lib', JSON.stringify(S.lib)); SY.libSoon(); };
  const saveFight = () => {
    if (!S.tid) return;
    // another tab saved since this screen read it (or this tab slept): this change goes on that newer copy (#507)
    const d = SY.dev(S.tid), now = H.store.get(fightKey());
    if (now && seen !== null && now !== seen) S.fight = rebase(d.f, S.fight, seen);
    putFight(S.tid, S.fight, d.v, d.h); SY.fightChanged(S.tid);
  };
  // The device's copy of a table's fight, dm-foes-fight-<id>, written here only: the fight with _v, the account's
  // version it builds on, and _h, the ids of this device's saves whose changes it holds (#507), in one value. So even a
  // tab that reads an old copy (a phone tab just woken, before the other tabs' writes reach it) sends a fight, version
  // and list that agree, and the server lays on it exactly the changes it lacks. seen: the copy as this screen had it.
  let seen = null;
  const putFight = (tid, f, v, h) => { const j = JSON.stringify(Object.assign({}, f, { _v: v, _h: h })); H.store.set('dm-foes-fight-' + tid, j); if (S.tid === tid) { S.fight = f; seen = j; } return j; };
  // A change made on an older copy (was → mine), laid on the device's newer one (theirs): HP by the same amount, each
  // other field this screen changed, copies it added or took away; the rest stays theirs (as the server's keepChanges)
  function rebase(theirs, mine, was){
    const J = v => JSON.stringify(v === undefined ? null : v), b = cleanFight((() => { try { return JSON.parse(was); } catch (_) { return null; } })()), t = cleanFight(theirs);
    const bc = new Map(b.copies.map(c => [c.id, c])), mc = new Map(mine.copies.map(c => [c.id, c]));
    for (const k of ['types', 'num', 'init']) for (const id of new Set(Object.keys(b[k]).concat(Object.keys(mine[k])))) if (J(b[k][id]) !== J(mine[k][id])) { if (mine[k][id] === undefined) delete t[k][id]; else t[k][id] = mine[k][id]; }
    for (const k of ['lair', 'hb']) if (J(b[k]) !== J(mine[k])) { if (mine[k] === undefined) delete t[k]; else t[k] = mine[k]; }
    t.copies = t.copies.filter(c => !bc.has(c.id) || mc.has(c.id)).map(c => { const o = bc.get(c.id), m = mc.get(c.id); if (!o) return c;
      for (const k of new Set(Object.keys(o).concat(Object.keys(m)))) if (k !== 'id' && k !== 'hp' && J(o[k]) !== J(m[k])) { if (m[k] === undefined) delete c[k]; else c[k] = m[k]; }
      c.hp = Math.max(0, Math.min(c.max, c.hp - (o.hp - m.hp))); return c; });
    for (const c of mine.copies) if (!bc.has(c.id) && !t.copies.some(x => x.id === c.id)) t.copies.push(c);
    return cleanFight(t);
  }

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
  //   f      table id → {dirty: unsent changes, on: sent at least once} (the version the fight builds on is in its
  //          own copy since #507, putFight)
  // Every DM tab on the device reads and writes it (#504): f is read fresh and written one table at a time, the rest
  // whole by the tab that changed it, so no tab writes its old copy of a table's entry over another tab's.
  // Who wins: a type, the newer by u (the device clocks; a minute off doesn't matter for one DM); the fight, the last
  // save that reaches the server (one DM at one table: two devices tapping in the same second is the rare case).
  let SY = null;   // made in init (it reads this device's storage, which dm.js hands over)
  const makeSync = () => {
    const st = Object.assign({ moved: false, h: {}, on: {}, pend: {}, del: [], f: {} }, (() => { const o = getJ('dm-foes-sync'); return o && typeof o === 'object' ? o : {}; })());
    for (const k of ['h', 'on', 'pend']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
    if (!Array.isArray(st.del)) st.del = [];
    delete st.f;   // the fights' entries live in storage only (fx below)
    const fs = () => { const o = getJ('dm-foes-sync'), f = o && o.f; return f && typeof f === 'object' && !Array.isArray(f) ? f : {}; };
    const keep = (f = fs()) => H.store.set('dm-foes-sync', JSON.stringify(Object.assign({}, st, { f })));
    // whose copies these are: another account signed in on this device (a shared laptop) starts from nothing here,
    // and the last account's list and fights are wiped from the device (theirs are on their own account; unsent
    // changes were warned about at sign-out). Copies from before phase 3 (no account noted) are moved by whoever opens
    // the DM screen first, which is the DM whose device it is.
    const me = H.pb && H.pb.authStore && H.pb.authStore.record ? H.pb.authStore.record.id : '';
    if (me && st.acct && st.acct !== me) {
      try { for (const k of Object.keys(localStorage)) if (/^dm-foes-(lib$|fight-)/.test(k)) H.store.set(k, ''); } catch (_) {}
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, { moved: false, h: {}, on: {}, pend: {}, del: [] }); keep({});
    }
    if (me) st.acct = me;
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
    // a table's entry as stored now (another tab may have changed it), and fx(tid, fn): change it and store it at once
    const F = tid => { const x = fs()[tid]; return x && typeof x === 'object' ? x : { v: 0, dirty: false, on: false }; };
    const fx = (tid, fn) => { const f = fs(), x = F(tid); fn(x); f[tid] = x; keep(f); return x; };
    // the device's copy (putFight): the fight, its version (a copy from before #507 has it in the entry) and its list
    const sidOk = s => /^[a-z0-9]{4,16}$/.test(s || '');
    const dev = tid => { const o = getJ('dm-foes-fight-' + tid) || {};
      return { f: cleanFight(o), v: Number.isInteger(o._v) ? o._v : (+F(tid).v || 0), h: (Array.isArray(o._h) ? o._h : []).filter(sidOk).slice(-30) }; };
    // This tab's screen keeps the device's copy: another tab's save shows here at once (storage), and a change made on
    // an older copy (a tab woken before it heard) is laid on the newer one, never written over it (rebase).
    addEventListener('storage', e => {
      if (!S.tid || e.key !== 'dm-foes-fight-' + S.tid || e.newValue === seen) return;
      seen = e.newValue; const f = cleanFight(getJ(e.key)); if (JSON.stringify(f) === JSON.stringify(S.fight)) return;   // (only a save's id added to its list)
      S.fight = f; if (S.open && !f.copies.some(c => c.id === S.open)) S.open = ''; H.repaint(); H.order();
    });
    // the fight from the account becomes this device's (and the screen's, if this table is open)
    function takeFight(tid, fight, v){
      const f = cleanFight(fight); putFight(tid, f, v, []);
      fx(tid, x => { x.dirty = false; x.on = true; });
      if (S.tid === tid) { if (S.open && !f.copies.some(c => c.id === S.open)) S.open = ''; H.repaint(); H.order(); }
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
    // Live changes to the fight of the table showing only: one subscription, moved when the DM switches table (the
    // old one used to stay, one per table ever opened; #64). Another table's fight is read afresh when it's opened.
    let sub = { tid: '', id: '', off: null };
    function listen(tid, id){
      if (!id || !H.pb || tid !== S.tid || sub.id === id) return;
      if (sub.off) sub.off().catch(() => {});
      const me = sub = { tid, id, off: null };
      H.pb.collection('foe_fights').subscribe(id, e => {
        if (me !== sub || !e.record || e.action === 'delete') return;
        takeFogged(tid, e.record.fogged);   // the fog changes on the board without a new version of the fight
        if (F(tid).dirty || busy.fight[tid] || +e.record.v <= dev(tid).v) return;
        takeFight(tid, e.record.data, +e.record.v);
      }).then(f => { if (me === sub) me.off = f; else f().catch(() => {}); }, () => { if (me === sub) sub = { tid: '', id: '', off: null }; });
    }
    // the DM switched to a table with no fight on the account yet: the old table's subscription goes now
    function unlisten(){ if (sub.tid && sub.tid !== S.tid) { if (sub.off) sub.off().catch(() => {}); sub = { tid: '', id: '', off: null }; } }
    async function fightOpen(tid){
      if (!started) return;
      let r; try { r = await H.api('/api/foes/fight?table=' + encodeURIComponent(tid)); } catch (e) { if (!gone(e)) later('fight', tid, () => fightOpen(tid)); return; }
      const x = F(tid), mine = getJ('dm-foes-fight-' + tid);
      if (r.id) listen(tid, r.id); else unlisten();
      takeFogged(tid, r.fogged);
      // the merge starts from the account's fight, so it goes with that version (#460): a board change saved before it
      // lands is then laid on it by the server, not undone
      if (!x.on && mine && r.fight) { putFight(tid, mergeFights(r.fight, mine), r.v, []); if (S.tid === tid) { H.repaint(); H.order(); } fx(tid, x => { x.on = true; x.dirty = true; }); return fightSend(tid); }
      if (x.dirty || (!r.fight && mine && cleanFight(mine).copies.length)) { fx(tid, x => { x.dirty = true; }); return fightSend(tid); }
      if (r.fight && r.v !== dev(tid).v) takeFight(tid, r.fight, r.v);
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
    function fightChanged(tid){ fx(tid, x => { x.dirty = true; }); if (started) sendSoon(tid); }
    function sendSoon(tid){ clearTimeout(T.fight[tid]); T.fight[tid] = setTimeout(() => fightSend(tid), 400); }
    // One save of a table's fight at a time on this device, whichever tab (review of #507): two in flight could arrive
    // in the wrong order, and a tab woken on a phone reads the copy only once the lock comes, after the other tabs'
    // writes it slept through have reached it, so it never sends or writes back an older copy. (No Web Locks: as before.)
    // A tab whose save stalls (a suspended phone tab) holds it at most 20 s: then this tab takes it over, and that
    // save's answer, if it ever comes, finds the copy changed and leaves it (review). One wait per tab and table.
    const waiting = {};
    function fightSend(tid){
      if (!started || busy.fight[tid] || waiting[tid]) return;
      if (!navigator.locks) return sendNow(tid);
      waiting[tid] = true; const go = o => navigator.locks.request('dm-foes-fight-' + tid, o, () => { waiting[tid] = false; return sendNow(tid); });
      return go(AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {}).catch(e => e && e.name === 'TimeoutError' ? go({ steal: true }) : undefined).finally(() => { waiting[tid] = false; });
    }
    async function sendNow(tid){
      if (!started || busy.fight[tid]) return;
      const x = F(tid); if (!x.dirty) return;
      // the device's copy as stored now goes, and this save's id joins its list as it leaves: a copy made from it, in
      // any tab, holds its changes, so the server never lays them on that copy again (a resend after a lost answer)
      const d = dev(tid), sid = Math.random().toString(36).slice(2, 12).padEnd(6, '0'), had = putFight(tid, d.f, d.v, d.h.concat(sid).slice(-30)), fight = cleanFight(d.f);
      for (const k of Object.keys(fight.types)) if (!fight.copies.some(c => c.t === k)) { delete fight.types[k]; delete fight.num[k]; }   // types no copy uses don't travel (keeps the fight small)
      busy.fight[tid] = true;
      try {
        // v: the version this copy builds on, so damage players landed meanwhile stays (map mode #248, foes.pb.js); not
        // before this device has met the account's fight (x.on), whose HP it then already holds (mergeFights)
        const r = await H.api('/api/foes/fight', Object.assign({ table: tid, fight: fight || {}, sid, has: d.h }, x.on ? { v: d.v } : {}));
        const back = r.merged && r.fight ? cleanFight(r.fight) : d.f, now = dev(tid);
        // a newer copy of this device's, holding this one, reached the account first (this one stalled): nothing to do
        // the copy unchanged since it left: the account's is now this device's (with what the server laid on it)
        if (r.stale) { /* (nothing) */ } else if (H.store.get('dm-foes-fight-' + tid) === had) { putFight(tid, back, r.v, []); fx(tid, y => { y.dirty = false; }); if (r.merged && S.tid === tid) { H.repaint(); H.order(); } }
        // changed since, from this copy (any tab): what changed is laid on the account's, or the next save (based on r.v)
        // would put back what the server laid, a player's hit (review, 19 Nov)
        else if (now.h.includes(sid) && r.v > now.v) { putFight(tid, rebase(back, now.f, JSON.stringify(d.f)), r.v, now.h); fx(tid, y => { y.dirty = true; }); if (S.tid === tid) H.repaint(); }
        // (replaced by another copy meanwhile, the account's newer one: that copy's own sends decide)
        fx(tid, y => { y.on = true; y.stuck = false; });
        wait.fight[tid] = 0; listen(tid, r.id); takeFogged(tid, r.fogged);
        // #356: the server reads the players' turn strip through the fight it has stored, and a fight save only takes
        // rows away. The order goes out at once, this save 400 ms later: an enemy just shown again (Hidden → shown) was
        // still Hidden when its order arrived. So once a save changed who players may see, the order goes out again.
        const vis = JSON.stringify(fight.copies.map(c => [c.id, c.vis || ''])); if (vis !== F(tid).seen) { fx(tid, y => { y.seen = vis; }); if (S.tid === tid) H.order(true); }
      } catch (e) {
        if (!gone(e)) later('fight', tid, () => fightSend(tid));
        // refused (too big, or not your table any more): it stays unsent here, so no other device's save replaces it;
        // tried again on the next change
        else { fx(tid, y => { y.stuck = true; }); if (e.status === 400 && S.tid === tid) { S.info = '{{plain:home.dm.foes.syncFightBig}}'; H.repaint(); } busy.fight[tid] = false; return; }
      }
      busy.fight[tid] = false;
      if (F(tid).dirty) sendSoon(tid);
    }
    function start(){
      if (started) return;
      // signed out: dm.js is on its way to the sign-in page, so no requests that can only answer 401 (QA 26 Nov, #7)
      if (!H.pb || !H.pb.authStore || !H.pb.authStore.isValid) return;
      ensure();   // this device's list is read first: an answer from the server is laid over it, never in its place
      started = true;
      libSend(); libPull();
      // live: the server pings this account's own topic when its bestiary changes on another device (server/live_pings.go, #110)
      if (H.pb && !subLib) { subLib = true; let t = 0; H.pb.realtime.subscribe('dt/foes/' + ((H.pb.authStore.record || {}).id || '-'), () => { clearTimeout(t); t = setTimeout(() => { if (!busy.lib && !Object.keys(st.pend).length) libPull(); }, 300); }).catch(() => { subLib = false; }); }
      if (S.tid) fightOpen(S.tid);
      addEventListener('online', () => { wait.lib = 0; libSend(); const f = fs(); for (const tid of Object.keys(f)) if (f[tid] && f[tid].dirty) { wait.fight[tid] = 0; fightSend(tid); } });
    }
    return { stamp, libSoon, fightOpen, fightChanged, start, unlisten, seek, dev, st };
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
  const card = () => { ensure(); if (S.form && H.root.querySelector('.foeform')) readForm(H.root); return '<div id="dmfoes">' + fightCard() + libCard() + '</div>'; };
  // dm.js asks for each monster row of the turn order (key = its name, lower case): false when everything it stands for is down or gone
  const aliveRow = key => { ensure(); const ids = S.fight.init[key]; return !Array.isArray(ids) || ids.map(copyOf).filter(Boolean).some(alive); };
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
  const newFight = () => { ensure(); S.fight.init = Object.create(null); saveFight(); H.repaint(); };
  /*__PARTS__*/   // tools/build.js puts the parts here (fight, book, bestiary, taps), inside this same function
  window.DMFoes = { init: hooks => { H = hooks; SY = makeSync(); bind(H.root); SY.start(); return { card, alive: aliveRow, down: downRow, bloodied: bloodRow, hidden: hiddenRow, newFight, lair: lairRows, turnStart, seek: () => SY.seek(), escape: () => escapeKey() }; } };
})();
