// ── DM enemies: 🐉 the monster book (part of web/dm-foes.js, see its header; joined by tools/build.js) ───────────────
// The SRD 5.2 (2024 rules) and 5.1 (2014 rules) monsters, its own card on the Combat tab (#537), fetched when the tab
// first draws (data/monsters-<year>.json, built by tools/monsters.py), searched by name and narrowed by creature type,
// challenge rating and size, each row with its painted token; a monster goes into the fight or into My enemies.
// The everyday NPC roles (#293: Innkeeper, Blacksmith…; npc-roles.json from data/art/npcs.json) show up only when the
// search matches one: each borrows its book's stat block (Innkeeper: Commoner) and goes in under the role's name.
// A named NPC (#694) goes into the fight the same way (addNpc): one copy of its linked type under the NPC's own name.
  // ── The monster book ───────────────────────────────────────────────────────────────────
  const crNum = c => { const m = /^(\d+)\/(\d+)$/.exec(c); return m ? +m[1] / +m[2] : +c || 0; };
  const BANDS = { a: [0, 0.5], b: [1, 4], c: [5, 10], d: [11, 16], e: [17, 99] };
  const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];   // the books' own words ("Medium or small" counts as both)
  const kindOf = m => [m.s, m.t].filter(Boolean).join(' ');
  // (a promise, so addNpc can wait for the list the card is already fetching)
  function loadBook(ed){
    const B = S.book; if (B.data[ed]) return Promise.resolve(); if (B.load === ed) return B.wait;
    B.load = ed; B.err = ''; H.repaint();
    return (B.wait = loadNow(B, ed));
  }
  async function loadNow(B, ed){
    try {
      const r = await fetch(withV('/monsters-' + ed + '.json')); if (!r.ok) throw new Error('status');
      const j = await r.json();
      B.data[ed] = { lic: txt(j && j.lic, 300), m: (Array.isArray(j && j.m) ? j.m : []).slice(0, 800).filter(e => e && typeof e.n === 'string' && typeof e.i === 'string' && Array.isArray(e.a) && e.a.every(Array.isArray)) };
      if (!B.roles) {   // the NPC roles: a missing file only means no roles in the search
        B.roles = [];
        try { const q = await fetch(withV('/npc-roles.json')); const rj = q.ok ? await q.json() : null;
          B.roles = (Array.isArray(rj && rj.r) ? rj.r : []).slice(0, 200).filter(e => e && typeof e.i === 'string' && typeof e.n === 'string' && e.s && typeof e.s === 'object'); } catch (_) {}
      }
    } catch (_) { B.err = '{{plain:home.dm.foes.bookFailed}}'; }
    B.load = '';
    const el = document.querySelector('#foebres');   // typing: only the results (a full repaint would drop focus from the search box)
    if (el && S.book.ed === ed && B.data[ed] && document.activeElement && document.activeElement.id === 'foebq') { el.innerHTML = bookRows(); if (B.q.trim()) H.inSight(document.activeElement, el.querySelector('.foetype')); } else H.repaint();
  }
  const found = () => {
    const B = S.book, D = B.data[B.ed]; if (!D) return [];
    const q = B.q.trim().toLowerCase(), band = BANDS[B.cr], sz = B.sz.toLowerCase();
    const inBand = m => (!band || (crNum(m.cr) >= band[0] && crNum(m.cr) <= band[1])) && (!B.ty || lookFromKind(kindOf(m)) === B.ty)
      && (!sz || String(m.s || '').toLowerCase().split(' or ').includes(sz));
    const mons = D.m.filter(m => (!q || m.n.toLowerCase().includes(q)) && inBand(m));
    if (!q) return mons;
    // roles whose name matches, as their stat block under the role's name (via: the block's name; role: its id)
    const byId = new Map(D.m.map(m => [m.i, m]));
    const roles = (B.roles || []).filter(r => r.n.toLowerCase().includes(q)).map(r => { const m = byId.get(r.s[B.ed]); return m ? Object.assign({}, m, { n: r.n, via: m.n, role: r.i }) : null; })
      .filter(m => m && inBand(m));
    return mons.concat(roles);
  };
  const bookKey = m => S.book.ed + ':' + m.i + (m.role ? '@' + m.role : '');   // a role: "2024:commoner@innkeeper"
  // a book entry as a type: attacks [name, to-hit (null: no attack roll), damage, recharge], the six scores, the
  // proficient saves ({dex: 6}; the rest use the scores) and the legendary actions a round
  const typeFromBook = (m, ed) => cleanType({ name: m.n, ac: m.ac, hp: m.hp, hpf: m.hf || '', ib: m.ib, atk: m.a.map(a => ({ n: a[0], hit: a[1], dmg: a[2], rc: a[3] })),
    la: m.la, ab: m.ab, sv: ABS.map(k => m.sv && typeof m.sv === 'object' && Object.prototype.hasOwnProperty.call(m.sv, k) ? m.sv[k] : null),
    x: m.x, src: ed + ':' + m.i, cr: m.cr, kind: [m.s, m.t].filter(Boolean).join(' '), role: m.role });   // role: an everyday NPC's (#332: its token icon)
  function fromBook(key, toFight){
    const B = S.book, k = key.indexOf(':'), ed = key.slice(0, k), at = key.indexOf('@'), mid = key.slice(k + 1, at > 0 ? at : undefined);
    let m = (B.data[ed] ? B.data[ed].m : []).find(e => e.i === mid); if (!m) return;
    if (at > 0) {   // an NPC role: its stat block under the role's name
      const r = (B.roles || []).find(x => x.i === key.slice(at + 1)); if (!r || r.s[ed] !== mid) return;
      m = Object.assign({}, m, { n: r.n, role: r.i });
    }
    const ty = typeFromBook(m, ed), same = t => t.src === ty.src && t.name === ty.name;   // Innkeeper and Commoner share a stat block, not a type
    if (!toFight) {
      if (S.lib.some(same)) B.msg = '{{plain:home.dm.foes.bookHave name=' + ty.name + '}}';
      else if (S.lib.length >= MAX_LIB) B.msg = '{{plain:home.dm.foes.libFull}}';
      else { S.lib.push(ty); saveLib(); B.msg = '{{plain:home.dm.foes.bookSaved name=' + ty.name + '}}'; }
      return;
    }
    const f = S.fight; let tid = Object.keys(f.types).find(t => same(f.types[t]));
    if (!tid) { if (Object.keys(f.types).length >= MAX_LIB) { B.msg = '{{plain:home.dm.foes.full}}'; return; } tid = ty.id; f.types[tid] = ty; }
    const n = deployType(tid, B.n);
    if (n) B.msg = addedHere(n);
  }
  // A named NPC into this table's fight (#694; web/dm-npcs.js): npc = {name, role, sp, age, foe, sz, ti}, foe its linked type,
  // an own My-enemies id or "book:<2014|2024>:<slug>". Only the fight changes, as fromBook(…, true): never My enemies.
  // The fight's type for the NPC (same name and source) is reused, so a second add makes "Bram 1" and "Bram 2".
  // Returns {n: copies added (0 or 1), msg: the line to show, '' with no table}.
  async function addNpc(npc){
    ensure(); if (!S.tid || !npc) return { n: 0, msg: '' };
    if (S.away) return { n: 0, msg: '{{plain:home.dm.foes.away}}' };   // another tab holds this fight (#504): nothing is added here
    const name = Array.from(txt(npc.name, 60) || '?').slice(0, 56).join(''), bk = /^book:(2014|2024):([a-z0-9-]{1,40})$/.exec(npc.foe || '');
    const own = npc.role ? { name, role: npc.role, sp: npc.sp, age: npc.age } : { name };   // no role: the type's own stays
    let base;
    if (bk) {
      await loadBook(bk[1]); ensure();
      const D = S.book.data[bk[1]]; if (!D) return { n: 0, msg: '{{plain:home.dm.foes.bookFailed}}' };
      const m = D.m.find(e => e.i === bk[2]); base = m && typeFromBook(m, bk[1]);
    } else base = S.lib.find(t => t.id === npc.foe);
    if (!base) return { n: 0, msg: '{{plain:home.dm.npcs.gone}}' };
    // its token size (sz 1–4, ti: Tiny; #693): the board reads a copy's size from the size word that starts its kind
    // (web/board.js place()), so that word is swapped and the rest of the kind kept; 0 keeps the stat block's own
    const W = [0, npc.ti ? 'Tiny' : 'Medium', 'Large', 'Huge', 'Gargantuan'][+npc.sz || 0];
    if (W) own.kind = (W + ' ' + String(base.kind || '').replace(/^\s*(tiny|small|medium|large|huge|gargantuan)\b/i, '')).replace(/\s+/g, ' ').trim();
    const ty = cleanType(Object.assign({}, base, own, { id: newId() })), same = t => t.src === ty.src && t.name === ty.name && t.kind === ty.kind;
    const f = S.fight; let tid = Object.keys(f.types).find(t => same(f.types[t]));
    if (!tid) { if (Object.keys(f.types).length >= MAX_LIB) return { n: 0, msg: '{{plain:home.dm.foes.full}}' }; tid = ty.id; f.types[tid] = ty; }
    const n = deployType(tid, 1); H.repaint();
    return { n, msg: n ? '{{plain:home.dm.foes.bookAdded name=' + ty.name + '}}' : '{{plain:home.dm.foes.full}}' };
  }
  const bookRows = () => {
    const B = S.book, all = found(), list = all.slice(0, B.shown), lic = B.data[B.ed] && B.data[B.ed].lic ? '<p class="small muted foelic">' + esc(B.data[B.ed].lic) + '</p>' : '';
    if (!list.length) return '<p class="muted">{{home.dm.foes.bookNone}}</p>' + lic;
    // the token as the fight row will show it (an NPC role: its role icon; a monster: its painted token, else its icon)
    const tok = m => '<span class="foetok">' + lookSvg({ src: B.ed + ':' + m.i, kind: kindOf(m), role: m.role }) + '</span>';
    return '<ul class="foelist">' + list.map(m => '<li class="foetype foebk">' + tok(m) + '<div class="foetn"><b>' + esc(m.n) + '</b>' + (B.msg && B.at === bookKey(m) ? '<span class="small dmmsg foebmsg" role="status">' + esc(B.msg) + '</span>'   // in place of its numbers, over the button that was tapped: nothing is pushed away (#1022)
      : '<span class="small muted">' + (m.role ? '{{home.dm.foes.bookNpc via=' + esc(m.via) + '}} ' : '') + '{{home.dm.foes.bookMeta cr=' + esc(m.cr) + ' kind=' + esc(kindOf(m)) + ' ac=' + (+m.ac) + ' hp=' + (+m.hp) + '}}</span>') + '</div>'
      + '<div class="foetctl"><button type="button" class="btn small" data-foebsave="' + esc(bookKey(m)) + '">{{home.dm.foes.bookSave}}</button>'
      + '<button type="button" class="btn primary" data-foebadd="' + esc(bookKey(m)) + '">{{home.dm.foes.bookAdd}}</button></div></li>').join('') + '</ul>'
      + (all.length > list.length ? '<div class="row saverow"><button type="button" class="btn" id="foebmore">{{home.dm.foes.bookMore left=' + (all.length - list.length) + '}}</button></div>' : '') + lic;
  };
  function bookCard(){
    const B = S.book, D = B.data[B.ed], types = D ? LOOKS.filter(l => D.m.some(m => lookFromKind(kindOf(m)) === l)) : [];
    const chip = (v, label) => '<button type="button" class="btn small foecond' + (B.ty === v ? ' on' : '') + '" data-foety="' + v + '" aria-pressed="' + (B.ty === v) + '">' + label + '</button>';
    return '<section class="card dmbook" id="dmbook">' + H.secH('🐲', '{{home.dm.foes.bookTitle}}') + '<div class="foebook" role="group" aria-label="{{attr:home.dm.foes.bookTitle}}">'
      + '<div class="foeeds" role="group" aria-label="{{attr:home.dm.foes.bookEd}}">' + ['2024', '2014'].map(ed => '<button type="button" class="btn small' + (B.ed === ed ? ' on' : '') + '" data-foeed="' + ed + '" aria-pressed="' + (B.ed === ed) + '">' + (ed === '2024' ? '{{home.dm.foes.ed2024}}' : '{{home.dm.foes.ed2014}}') + '</button>').join('') + '</div>'
      + '<div class="foerow3">' + fld('foebq', '{{home.dm.foes.bookSearch}}', B.q, 'type="search" maxlength="40" placeholder="{{attr:home.dm.foes.bookSearchPh}}"')
      + '<label class="dmfield"><span class="small muted">{{home.dm.foes.bookCr}}</span><select id="foebcr">' + [
        ['', '{{home.dm.foes.crAll}}'], ['a', '{{home.dm.foes.crA}}'], ['b', '{{home.dm.foes.crB}}'], ['c', '{{home.dm.foes.crC}}'], ['d', '{{home.dm.foes.crD}}'], ['e', '{{home.dm.foes.crE}}']
      ].map(o => '<option value="' + o[0] + '"' + (B.cr === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>'
      + '<label class="dmfield"><span class="small muted">{{home.dm.foes.bookSize}}</span><select id="foebsz">' + [['', '{{home.dm.foes.szAll}}'], ['Tiny', '{{home.dm.foes.szTiny}}'], ['Small', '{{home.dm.foes.szSmall}}'], ['Medium', '{{home.dm.foes.szMedium}}'],
        ['Large', '{{home.dm.foes.szLarge}}'], ['Huge', '{{home.dm.foes.szHuge}}'], ['Gargantuan', '{{home.dm.foes.szGargantuan}}']]
        .map(o => '<option value="' + o[0] + '"' + (B.sz === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>'
      + (types.length ? '<div class="foetys" role="group" aria-label="{{attr:home.dm.foes.bookType}}">' + chip('', '{{home.dm.foes.tyAll}}') + types.map(l => chip(l, esc(LOOK_NAME[l]))).join('') + '</div>' : '')
      + '<div class="foebn"><span class="small muted">{{home.dm.foes.bookCount}}</span><span class="frmod"><button type="button" class="btn small" data-foebn="-1" aria-label="{{attr:home.dm.foes.fewer}}">−</button><b>' + B.n + '</b><button type="button" class="btn small" data-foebn="1" aria-label="{{attr:home.dm.foes.more}}">+</button></span></div>'
      + '<div id="foebres">' + (D ? bookRows() : B.err ? '<p class="small dmmsg bad" role="alert">' + esc(B.err) + '</p><div class="row saverow"><button type="button" class="btn" data-foeed="' + B.ed + '">{{home.dm.retry}}</button></div>'
        : '<p class="muted" role="status">{{home.dm.foes.bookLoading}}</p>') + '</div></div></section>';
  }
