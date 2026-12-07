// Enemy token pictures, one source for the battle map (web/board.js) and the DM screen (web/dm-foes.js; #535: the two
// copies had drifted). Loaded before both on their pages (tools/build.js). window.FOE_ICONS(loaded) gives each page
// its own set; loaded() runs when an index arrives, so the page draws again.
//   monsterIcon(id)            a book monster's drawn icon (#289, tools/art/icons.py): /monster-icons/index.json maps
//                              its id ("goblin") to [family, accent, mark]; each drawn family is its own small SVG.
//                              {href, acc, mark}, or null (no id, not drawn yet, or the index still loading).
//   npcIcon(role, sp, age)     an everyday NPC role's icon (#332, data/art/icons-npc/ as /npc-icons/), with its species
//                              and age marks: {href, acc, mark, mark2}, or null.
//   monsterArt(id)             a book monster's painted token (#538 job 5, #562; web/art/tokens/enemies/<id>.webp,
//                              listed in its index.json; never in the service worker's files): its address, or ''.
// Each index loads once, the first time it's asked for; until then the page shows what comes next in its pick order.
(() => {
  const V = /*__ASSET_V__*/{};   // path → content hash of the files loaded by script, filled in by tools/build.js
  const withV = p => V[p] ? p + '?v=' + V[p] : p;
  const own = (o, k) => o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : '';
  const ok = id => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id);
  window.FOE_ICONS = loaded => {
    let mi = null, miWait = null, ni = null, niWait = null, art = null, artWait = null, nart = null, nartWait = null;
    const index = (path, empty, set) => fetch(withV(path)).then(r => r.ok ? r.json() : null).catch(() => null).then(j => { set(j, empty); loaded(); });
    function monsterIcon(id){
      if (!ok(id)) return null;
      if (!mi) { if (!miWait) miWait = index('/monster-icons/index.json', { v: '', ids: {}, drawn: [] }, (j, e) => { mi = j && j.ids && Array.isArray(j.drawn) ? j : e; }); return null; }
      const e = own(mi.ids, id); if (!e || !mi.drawn.includes(e[0])) return null;
      const q = '?v=' + mi.v;
      return { href: '/monster-icons/' + e[0] + '.svg' + q + '#m', acc: e[1], mark: e[2] ? '/monster-icons/marks.svg' + q + '#k-' + e[2] : '' };
    }
    function npcIcon(role, sp, age){
      if (!ok(role)) return null;
      if (!ni) { if (!niWait) niWait = index('/npc-icons/index.json', { v: '', ids: {}, drawn: [], species: {}, ages: {} }, (j, e) => { ni = j && j.ids && Array.isArray(j.drawn) ? j : e; }); return null; }
      const e = own(ni.ids, role); if (!e || !ni.drawn.includes(e[0])) return null;
      const q = '?v=' + ni.v, mk = k => /^[a-z0-9-]{1,30}$/.test(k || '') ? '/npc-icons/marks.svg' + q + '#k-' + k : '';
      return { href: '/npc-icons/' + e[0] + '.svg' + q + '#m', acc: e[1], mark: mk(own(ni.species, sp)), mark2: mk(own(ni.ages, age)) };
    }
    function monsterArt(id){
      if (!ok(id)) return '';
      if (!art) { if (!artWait) artWait = fetch('/art/tokens/enemies/index.json').then(r => r.ok ? r.json() : null).catch(() => null)
        .then(j => { art = j && Array.isArray(j.ids) ? { v: String(j.v || ''), ids: new Set(j.ids) } : { v: '', ids: new Set() }; loaded(); }); return ''; }
      return art.ids.has(id) ? '/art/tokens/enemies/' + id + '.webp?v=' + encodeURIComponent(art.v) : '';
    }
    function npcArt(role){
      if (!ok(role)) return '';
      if (!nart) { if (!nartWait) nartWait = fetch('/art/tokens/npcs/index.json').then(r => r.ok ? r.json() : null).catch(() => null)
        .then(j => { nart = j && Array.isArray(j.ids) ? { v: String(j.v || ''), ids: new Set(j.ids) } : { v: '', ids: new Set() }; loaded(); }); return ''; }
      return nart.ids.has(role) ? '/art/tokens/npcs/' + role + '.webp?v=' + encodeURIComponent(nart.v) : '';
    }
    return { monsterIcon, npcIcon, monsterArt, npcArt };
  };
})();
