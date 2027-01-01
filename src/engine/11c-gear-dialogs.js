/* ============================================================================
   §11c GEAR DIALOGS — ➕ Add item picker and 💰 Found something? quick loot at the table (split out of
   11-gear-and-traits.js, #139).
   Defines: CAN_ADD, ITEMS, loadItems, IT_CATS, itCat, itGp, IT_FILTERS, needsBase, PROP_TXT, ARMOR_TXT, GEAR_TXT, FOCUS_TXT,
   itemExplain, itemFacts, invFrom, itemUses, addedCtl, addedChanged, addSet, bumpCounter, stowItem,
   openItemPicker, openLoot.
   Relies on: filterBar, fbOpen, fbToggle, fbRefocus (§8b), rarKey (§11), DATA, D, RES, ADDED, GEAR, S, ui, save, mergeAdded, ADD_MAX, ADD_ID, addClean, addRows,
   itemCharges, USE_RES, SIG_W, AUTO_COMBOS, PACK, sigWeapon, HAS_ARROWS, esc, fillTpl, $, deskFine,
   derive (§1), ftToM, lbToKg (§3b), carryHTML, paintCarry, traitBody, addPotionUses, refreshCharges,
   itemTips, itemIconOf, gearToast (§11), render (§13), glossRefresh (§16), coinUse, coinLog (§19).
   ============================================================================ */
// ── ➕ Add item ─────────────────────────────────────────────────────────────────────────────────────────────
// Pick from the SRD 5.2 item list: the item works at once (S.added → ADDED, merged into DATA.inventory) and goes on
// the change list until D&D Beyond has it.
// Shared sheets in the web app are read-only: nothing to add there
const CAN_ADD = () => !(window.SHEET.mine === false);
let ITEMS = null;   // the item list, once loaded
// the item list ({items: […]}): fetched once (items.json)
async function loadItems(){
  if (ITEMS) return ITEMS;
  ITEMS = await (await fetch(window.withV ? window.withV('/items.json') : '/items.json')).json();
  return ITEMS;
}
// the picker's category chips (none picked = everything; tapping the picked one again unpicks it)
const IT_CATS = [['weapon','{{gear.add.weapons}}'],['armor','{{gear.add.armour}}'],['gear','{{gear.add.gear2}}'],['tool','{{gear.add.tools}}'],['potion','{{gear.add.potions}}'],['magic','{{gear.add.magic2}}']];
// picker category of a catalogue item (packs and ammunition count as gear)
const itCat = it => it.k === 'pack' || it.k === 'ammo' ? 'gear' : it.k;
// the picker's filters (Menno, 30 Dec): one group each for rarity, price and attunement. of(item) is the option an item
// falls under ('' = none: plain gear has no rarity, magic items have no price in the free rules)
const GP = { cp: .01, sp: .1, ep: .5, gp: 1, pp: 10 };
const itGp = it => { const m = /^([\d.,]+) (cp|sp|ep|gp|pp)$/.exec(it.c || ''); return m ? +m[1].replace(/,/g, '') * GP[m[2]] : null; };
const IT_FILTERS = [
  // (only while Magic is picked: rings, wands and the like, as D&D Beyond's own list splits them)
  { id: 'itkind', only: 'magic', label: '{{gear.add.kind}}', of: it => it.k === 'magic' ? it.mk || '' : '',
    items: [['Wondrous item','{{gear.add.wondrous}}'],['Weapon','{{gear.add.weapon}}'],['Armor','{{gear.add.armour2}}'],['Ring','{{gear.add.ring}}'],['Wand','{{gear.add.wand}}'],['Staff','{{gear.add.staff}}']] },
  { id: 'itrar', label: '{{gear.add.rarity}}', of: it => rarKey(it.rar) || (!it.rar ? '' : /^common/i.test(it.rar) ? 'common' : 'varies'),
    items: [['common','{{gear.add.common}}'],['uncommon','{{gear.add.uncommon}}'],['rare','{{gear.add.rare}}'],['very-rare','{{gear.add.veryRare}}'],['legendary','{{gear.add.legendary}}'],['artifact','{{gear.add.artifact}}'],['varies','{{gear.add.varies}}']] },
  { id: 'itgp', label: '{{gear.add.price}}', of: it => { const g = itGp(it); return g === null ? '' : g <= 1 ? '1' : g <= 10 ? '10' : g <= 50 ? '50' : 'more'; },
    items: [['1','{{gear.add.priceTo1}}'],['10','{{gear.add.priceTo10}}'],['50','{{gear.add.priceTo50}}'],['more','{{gear.add.priceOver50}}']] },
  { id: 'itatt', label: '{{gear.add.attunement}}', of: it => it.k !== 'magic' ? '' : it.att ? 'yes' : 'no',
    items: [['yes','{{gear.add.attYes}}'],['no','{{gear.add.attNo}}']] }];
// generic magic items (Weapon +1, Flame Tongue…) need a base weapon or armour picked
// a magic shield is a shield: its base, for its AC and its Equipped switch, however it's added (the list is loaded by then)
const shieldBase = it => /^Shield \+\d/.test(it.n) && ITEMS ? ITEMS.items.find(x => x.k === 'armor' && x.arm === 4) || null : null;
const needsBase = it => it.k === 'magic' && (it.gen === 'weapon' || it.gen === 'armor');
// ── What weapons and armour do ─────────────────────────────────────────────────────────────────────────────
// The SRD item list has no text for plain weapons, armour, ammunition and spellcasting foci, so the picker explains
// them from their properties. Short versions of the SRD 5.2 rules (CC-BY-4.0).
const PROP_TXT = {
  'Ammunition': '{{plain:gear.explain.eachAttackUsesOne}}',
  'Finesse': '{{plain:gear.explain.useStrOrDex}}',
  'Heavy': '{{plain:gear.explain.disadvantageOnTheAttack}}',
  'Light': '{{plain:gear.explain.afterYouAttackWith}}',
  'Loading': '{{plain:gear.explain.oneShotPerAction}}',
  'Range': '{{plain:gear.explain.aRangedWeaponPast}}',
  'Reach': '{{plain:gear.explain.reaches15M}}',
  'Thrown': '{{plain:gear.explain.youCanThrowIt}}',
  'Two-Handed': '{{plain:gear.explain.takesBothHandsTo}}',
  'Versatile': '{{plain:gear.explain.oneOrTwoHands}}',
  // weapon masteries: only for characters whose class lets them use this weapon's mastery
  'Cleave': '{{plain:gear.explain.hitACreatureIn}}',
  'Graze': '{{plain:gear.explain.missAndTheTarget}}',
  'Nick': '{{plain:gear.explain.theExtraLightWeapon}}',
  'Push': '{{plain:gear.explain.onAHitPush}}',
  'Sap': '{{plain:gear.explain.onAHitThe}}',
  'Slow': '{{plain:gear.explain.hitAndDealDamage}}',
  'Topple': '{{plain:gear.explain.onAHitThe2}}',
  'Vex': '{{plain:gear.explain.hitAndDealDamage2}}'};
// armour by kind (1 light … 4 shield): what counts for AC, and how long putting it on and taking it off takes
const ARMOR_TXT = {
  1: ['{{plain:gear.explain.lightArmour}}', '{{plain:gear.explain.acIsTheArmour}}', '{{plain:gear.explain.takes1MinuteTo}}'],
  2: ['{{plain:gear.explain.mediumArmour}}', '{{plain:gear.explain.acIsTheArmour2}}', '{{plain:gear.explain.takes5MinutesTo}}'],
  3: ['{{plain:gear.explain.heavyArmour}}', '{{plain:gear.explain.acIsTheArmour3}}', '{{plain:gear.explain.takes10MinutesTo}}'],
  4: ['{{plain:gear.explain.shield}}', '{{plain:gear.explain.adds2ToYour}}', '{{plain:gear.explain.takesAnActionTo}}']};
// ammunition and spellcasting foci (the rest of the SRD list has its own text)
const GEAR_TXT = {
  'Arrows': '{{plain:gear.explain.ammunitionForShortbowsAnd}}', 'Bolts': '{{plain:gear.explain.ammunitionForCrossbowsThe}}',
  'Bullets, Firearm': '{{plain:gear.explain.ammunitionForPistolsAnd}}', 'Bullets, Sling': '{{plain:gear.explain.ammunitionForSlingsThe}}', 'Needles': '{{plain:gear.explain.ammunitionForBlowgunsThe}}',
  'Crystal': '{{plain:gear.explain.arcaneFocus}}', 'Orb': '{{plain:gear.explain.arcaneFocus}}', 'Rod': '{{plain:gear.explain.arcaneFocus}}', 'Staff': '{{plain:gear.explain.arcaneFocusItAlso}}', 'Wand': '{{plain:gear.explain.arcaneFocus}}',
  'Sprig of Mistletoe': '{{plain:gear.explain.druidicFocus}}', 'Yew Wand': '{{plain:gear.explain.druidicFocus}}', "Glassblower's Tools": '{{plain:gear.explain.shapeGlassBlowCut}}'};
const FOCUS_TXT = '{{plain:gear.explain.holdItToCast}}';
// The "what it does" block in the picker for a catalogue item it (and the base weapon / armour picked): the item's
// own text first, then each weapon property, the armour rules, and whether you're trained with it.
function itemExplain(it, base){
  const w = base && base.k==='weapon' ? base : it.k==='weapon' ? it : null, ar = base && base.k==='armor' ? base : it.k==='armor' ? it : null;
  const out = [];
  if (it.d) out.push(traitBody(it.d.replace(/^(Common|Uncommon|Rare|Very Rare|Legendary|Artifact)( \([^)]*\))?\s+(?=[A-Z])/, '')));
  else if (GEAR_TXT[it.n]) out.push('<p>'+esc(GEAR_TXT[it.n])+(/focus/.test(GEAR_TXT[it.n]) ? ': '+esc(FOCUS_TXT.charAt(0).toLowerCase()+FOCUS_TXT.slice(1)) : '')+'</p>');
  const dl = [];
  if (w) {
    dl.push([(w.cat===2 ? 'Martial' : 'Simple')+' '+(w.at===2 ? 'ranged' : 'melee')+' weapon', w.dmg+' {{plain:gear.explain.damage type='+String(w.dt||'').toLowerCase()+'}}'
      + (typeof D !== 'undefined' && D.profs ? ' '+((w.cat===2 ? D.profs.weapons.includes('Martial') : D.profs.weapons.includes('Simple')) ? '{{plain:gear.explain.youReTrainedWith pb='+D.pb+'}}' : '{{plain:gear.explain.youReNotTrained}}') : '')]);
    (w.p||[]).forEach(x => { const k = x.replace(/\s*\(.*\)$/, ''), t = PROP_TXT[k]; if (!t) return;
      const mine = MASTERY_WORDS.includes(k) && typeof D !== 'undefined' && D.masteries && D.masteries[w.n] === k;
      dl.push([MASTERY_WORDS.includes(k) ? '{{plain:gear.explain.mastery name='+k+'}}' : x, t + (MASTERY_WORDS.includes(k) ? (mine ? ' {{plain:gear.explain.youHaveThisMastery}}' : ' {{plain:gear.explain.onlyWithWeaponMastery}}') : '')]); });
  }
  if (ar && ARMOR_TXT[ar.arm]) { const [nm, ac, time] = ARMOR_TXT[ar.arm];
    const kind = ar.arm===4 ? 'Shields' : nm.split(' ')[0];
    const trained = typeof D !== 'undefined' && D.profs ? D.profs.armor.includes(kind) : null;
    dl.push([nm, ac+' '+time]);
    if (ar.str) dl.push(['{{plain:gear.explain.needsStr str='+ar.str+'}}', '{{plain:gear.explain.belowStrYourSpeed str='+ar.str+'}}']);
    if (ar.sd) dl.push(['{{plain:gear.explain.noisy}}', '{{plain:gear.explain.disadvantageOnStealthChecks}}']);
    if (trained !== null) dl.push([trained ? '{{plain:gear.explain.youReTrainedWith2}}' : '{{plain:gear.explain.youReNotTrained2}}', trained ? '{{plain:gear.explain.noPenalties}}' : '{{plain:gear.explain.whileYouWearIt}}']); }
  if (dl.length) out.push('<dl class="iexp">'+dl.map(([k, v]) => '<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>');
  return out.join('');
}


// one line of facts under an item's name: damage or AC (from the base weapon / armour if one is picked), range,
// rarity, kind, cost and weight in kg
function itemFacts(it, base){
  const w = base && base.k==='weapon' ? base : it.k==='weapon' ? it : null, ar = base && base.k==='armor' ? base : it.k==='armor' ? it : null;
  const ft = ftToM;
  return [w && (w.dmg+(it.b?' +'+it.b:'')+' '+(w.dt||'').toLowerCase()), w && w.at===2 && ft(w.r)+'/'+ft(w.lr)+' m',
    ar && (ar.arm===4 ? '{{plain:gear.explain.ac bonus='+(ar.ac+(it.b||0))+'}}' : '{{plain:gear.explain.ac2}} '+(ar.ac+(it.b||0))+(ar.arm===1?' {{plain:gear.explain.dex}}':ar.arm===2?' {{plain:gear.explain.dexMax2}}':'')),
    ar && ar.sd && '{{plain:gear.explain.stealthDisadvantage}}', it.rar, it.mk && it.mk !== '{{plain:gear.explain.wondrousItem}}' && it.mk, it.c && String(it.c).replace(/\d{4,}/g, fmtN), it.w ? '{{plain:gear.explain.kg kg='+lbToKg(it.w)+'}}' : '']
    .filter(Boolean).join(', ');
}
// The inventory entry for a picked item (same shape compact() makes from D&D Beyond), named the way D&D Beyond
// would: "Longsword +1", "Flame Tongue Longsword". Weapons and armour go on your person, the rest in the pack.
function invFrom(it, base, qty, eq){
  const w = base && base.k==='weapon' ? base : it.k==='weapon' ? it : null, ar = base && base.k==='armor' ? base : it.k==='armor' ? it : null;
  const name = !base ? it.n : it.b ? base.n+' +'+it.b : /\b(Weapon|Armor)\b/.test(it.n) ? it.n.replace(/\b(Weapon|Armor)\b/, base.n) : it.n+' '+base.n;
  return { id:'add-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6), name, type:it.k, filter: w ? 'Weapon' : ar ? 'Armor' : it.k==='potion' ? 'Potion' : 'Other Gear',
    sub:null, qty, equipped: !!(eq && (w || ar)), inPack: !(w || ar), isContainer:false, magic: it.k==='magic' || !!it.magic, rarity: it.rar || null,
    weight: (base ? base.w : it.w) || null, bundle: !base && it.q > 1 ? it.q : 1, damage: w ? w.dmg : null, dmgType: w ? w.dt : null, props: w ? (w.p||[]).slice() : [],
    range: w ? w.r : null, longRange: w ? w.lr : null, attackType: w ? w.at : null, category: w ? w.cat : null,
    ac: ar ? ar.ac : null, armorType: ar ? ar.arm : null, stealthDis: !!(ar && ar.sd), uses: itemUses(it),
    text: String(it.d || (base && base.d) || '').slice(0, ADD_MAX.text), bonus: it.b || 0, added:true };
}
// An item from the list with charges that come back at dawn (ch, and chb: '1d6+4', none when all do; tools/items.py)
// → the same uses D&D Beyond's items carry ({max, used, back}, §1 compact), so itemCharges (§2) gives it its 🪄 counter
// and the long rest rolls its dice (§18e), like an imported Staff of Healing. Anything else: null, no counter.
// (checked here too, since an added item's uses come back from the tracker: §2 itemCharges checks back again)
function itemUses(it){
  const max = Math.floor(+it.ch || 0); if (!(max >= 1 && max <= 50)) return null;
  return Object.assign({ max, used: 0 }, typeof it.chb === 'string' && /^\d{1,2}(d\d{1,2}([+-]\d{1,2})?)?$/.test(it.chb) ? { back: it.chb } : {});
}
// equip toggle and remove button on an added item's gear row
// (edit: the row's Edit button, last, #800: the same grid cell as the gear rows' buttons)
function addedCtl(i, edit = ''){
  const wa = i.filter==='Weapon' || i.filter==='Armor';
  return '<span class="addctl">'
    + (wa ? '<button class="chip eqbtn'+(i.equipped?'':' ghost')+'" data-act="itemeq" data-id="'+esc(i.id)+'" aria-pressed="'+i.equipped+'" title="{{attr:gear.add.tapToSwitch}}">'+(i.equipped?'equipped':'spare')+'</button>' : '')
    + '<button class="x2 small itemdel" data-act="itemdel" data-id="'+esc(i.id)+'" aria-label="{{attr:gear.add.remove name='+esc(i.name)+'}}">×</button>'+edit+'</span>';
}
// the added list or the dropped / unequipped gear changed (here or on another device): rebuild the inventory, D and
// the item charge counters, then render the whole page again at the same scroll position
function addedChanged(){
  ADDED = addRows(S.addm); GEAR = gearEff(S.gear); mergeAdded(); Object.assign(D, derive(DATA));
  // what was worked out from D at load follows too (#392): the signature weapon (by name), the automatic combos, the
  // glossary's numbers (AC, saves, skills). SPELL.casters and oilDCnow read D when asked. RES stays as loaded: its
  // maximums come from D&D Beyond, not from the gear.
  const sig = SIG_W && SIG_W.name; SIG_W = (sig && !(PACK.signatureWeapon) && D.weapons.find(w => w.name === sig)) || sigWeapon(); AUTO_COMBOS = null;
  if (typeof glossRefresh === 'function') glossRefresh();
  addPotionUses(); refreshCharges(); itemTips();
  HAS_ARROWS = HAS_ARROWS || DATA.inventory.some(i => /Arrow/.test(i.name)) || D.weapons.some(w => /bow\b/i.test(w.name) && !/crossbow/i.test(w.name));
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
// The one way the added items change (➕ Add item and Found something? through stowItem, the equip toggle, ×, Clear
// and Move: spec of 10 Nov, §2 S.addm): ch maps an id to its new entry, or to null for × (a tombstone, so another
// device can't bring it back). Each gets its own change time t (save() then stamps it again with the same time it
// gives S.at, §3 stampChanges); the mirror S.added is rebuilt. The caller saves and rebuilds (addedChanged).
function addSet(ch){
  const m = Object.assign({}, S.addm);
  Object.keys(ch).forEach(id => { if (!ADD_ID.test(id)) return; const t = tick(), b = ch[id];
    if (b) { const v = Object.assign({}, b, { t }); m[id] = v; } else m[id] = { gone: t }; });
  S.addm = addClean(m); S.added = addRows(S.addm, true);
}
// has the tracker as many added items as it keeps (ADD_MAX, §2)? Then new ones wait until some are in D&D Beyond
const addFull = () => addRows(S.addm).length >= ADD_MAX.ui;
// Counters this sheet already tracks (consumables and potions D&D Beyond lists): adding more just lowers S.spent,
// which can go negative. Returns true if it did; the caller saves. (bumps: would it?)
const bumps = name => !!((name in CONSUMABLE || healPotion(name)) && name !== 'Ball Bearings' && invQty(name));
function bumpCounter(name, qty){
  if (bumps(name)) { S.spent = Object.assign({}, S.spent, {[name]: ((S.spent||{})[name]||0) - qty}); return true; }
  return false;
}
// Puts a picked item on the sheet (➕ Add item, and 💰 Found something? below): a counter this sheet already tracks
// goes up (bumpCounter: returns true, the caller saves), else a new entry joins S.addm (addSet) with what to search for in
// D&D Beyond (find / pick for a magic weapon on a base). Returns false then: the caller saves and rebuilds
// (addedChanged). null: the tracker is full (addFull), nothing done. Nothing is saved here.
function stowItem(it, base, qty, eq){
  const inv = invFrom(it, base, qty, eq);
  if (!base && bumpCounter(inv.name, qty)) return true;
  if (addFull()) return null;
  const entry = { inv, had: ddbQty(inv.name), at: Date.now() };
  if (base && it.b) { entry.find = base.n; entry.pick = '{{plain:gear.add.theVersion bonus='+it.b+'}}'; }
  else if (base) { entry.find = it.n; entry.pick = base.n; }
  addSet({ [inv.id]: entry }); return false;
}
let itemBox = null;   // the open picker window, if any
// The picker window: search + category chips, then one item's details with base weapon / armour, quantity and
// Equipped. Esc goes back from the details, then closes; focus returns to where it was. Adding closes it and either
// bumps an existing counter or adds an entry to S.added (with what to search for in D&D Beyond).
async function openItemPicker(){
  if (itemBox) return;
  const wrap = document.createElement('div'); wrap.className = 'modal itemmodal'; wrap.setAttribute('role','dialog'); wrap.setAttribute('aria-modal','true'); wrap.setAttribute('aria-label','{{plain:gear.add.addAnItem}}');
  wrap.innerHTML = '<div class="mbox ibox"><p class="muted">{{gear.add.openingTheItemList}}</p></div>';
  // the picker's state, declared before the Escape handler reads it (Escape pressed while the list loads: no pick yet)
  let cat = 'all', q = '', pick = null, qty = 1, eq = true, base = null, scroll = 0;
  const picks = { itkind: [], itrar: [], itgp: [], itatt: [] };   // the ticked filter options, gone when the window closes
  fbOpen = '';
  const release = modalKeys(wrap, () => { if (window.event && window.event.defaultPrevented) return;   // (this Escape shut an open filter, §8b)
    if (pick) { pick = null; paint(); } else close(); });   // Escape: back from the details, then close
  document.body.appendChild(wrap); itemBox = wrap;
  const close = () => { const t = wrap.querySelector('.geartoast'); if (t) document.body.appendChild(t);   // (＋'s note keeps its Undo)
    release(); wrap.remove(); itemBox = null; };
  // the tracker holds as many added items as it keeps (ADD_MAX, §2: the server's size limit): enter some in D&D Beyond
  // and sync first (Menno, 10 Nov)
  if (addFull()) { wrap.querySelector('.ibox').innerHTML = '<p class="addfull">{{gear.add.full n='+ADD_MAX.ui+'}}</p><div class="mbtns"><button class="btn" data-i="close">{{gear.add.close}}</button></div>';
    wrap.addEventListener('click', ev => { if (ev.target.closest('[data-i="close"]') || ev.target === wrap) close(); }); return; }
  let list;
  try { list = (await loadItems()).items; }
  catch (e) { wrap.querySelector('.ibox').innerHTML = '<p>{{gear.add.couldnTLoadThe}}</p><div class="mbtns"><button class="btn" data-i="close">{{gear.add.close}}</button></div>'; wrap.addEventListener('click', ev => { if (ev.target.closest('[data-i="close"]') || ev.target === wrap) close(); }); return; }
  const bases = { weapon: list.filter(i => i.k==='weapon'), armor: list.filter(i => i.k==='armor' && i.arm !== 4) };
  const box = wrap.querySelector('.ibox');
  const hit = (it, t) => !t || (it.n+' '+(it.mk||'')+' '+(it.rar||'')+' '+(it.dt||'')).toLowerCase().includes(t);
  // the search, the category and the filters together; skip: a filter's id or 'cat', left out, for what that one can still offer
  const matches = skip => { const t = q.trim().toLowerCase();
    return list.filter(it => (skip === 'cat' || cat==='all' || itCat(it)===cat) && hit(it, t) && IT_FILTERS.every(f => f.id === skip || !picks[f.id].length || picks[f.id].includes(f.of(it)))); };
  // the filters follow the search: a category with nothing that matches it hides (the chosen one stays; Menno, 9 Dec)
  // and so do the filters' options, so no pick leads to an empty list
  const fitChips = () => { const has = new Set(matches('cat').map(itCat));
    box.querySelectorAll('[data-i="cat"]').forEach(c => { c.hidden = c.dataset.k !== cat && !has.has(c.dataset.k); });
    box.querySelector('.itflt').innerHTML = filterBar('itfall', IT_FILTERS.filter(f => !f.only || f.only === cat).map(f => { const can = new Set(matches(f.id).map(f.of));
      return { id: f.id, label: f.label, act: f.id, attr: 'data-k', sel: picks[f.id], items: f.items.filter(([k]) => can.has(k) || picks[f.id].includes(k)) }; })); };
  // an open filter's options stay inside this window, not only inside the screen (§8b fbPlace)
  const fitPop = () => { const pop = box.querySelector('.fltgrp.open .fltpop'); if (!pop) return;
    const over = pop.parentElement.getBoundingClientRect().left + (parseFloat(pop.style.left) || 0) + pop.offsetWidth - (box.getBoundingClientRect().right - 12);
    if (over > 0) pop.style.left = (parseFloat(pop.style.left) || 0) - over + 'px'; };
  const paintList = () => { const m = matches(), l = box.querySelector('.ilist'); if (!l) return; fitChips();
    // Carrying and the items' source scroll with the list, so the rows get the window's height on a phone (Menno, 9 Dec)
    l.innerHTML = carryHTML() + (m.length ? m.map(it => { const k = rarKey(it.rar); return '<div class="irow" data-i="pick" data-n="'+esc(it.n)+'"><button type="button" class="irpick" data-i="pick">'+itemIcHolder(it.n, k)+'<span class="irn"><b'+(k ? ' class="rar-'+k+'"' : '')+'>'+esc(it.n)+'</b><span class="small muted">'+esc(itemFacts(it))+'</span></span></button><button type="button" class="iplus" data-i="plus" aria-label="{{attr:gear.add.addOne name='+esc(it.n)+'}}"><span aria-hidden="true">＋</span></button></div>'; }).join('')
      : '<p class="small muted">'+(IT_FILTERS.some(f => picks[f.id].length) ? '{{gear.add.noneWithFilters}}' : '{{gear.add.nothingCalledThatIn}}')+'</p>') + '<p class="iown"><button type="button" class="btn" data-i="own">'+(q.trim() ? '{{gear.add.ownNamed name='+esc(lootName(q))+'}}' : '{{gear.add.own}}')+'</button></p><p class="small muted isrc">{{gear.add.itemsFromTheDnd}}</p>';
    Promise.resolve(loadItemIcons()).then(() => { if (l.isConnected) paintItemIcons(l); }); };   // (their pictures, #621)
  // ＋: one at once (a bundle's usual count, Arrows come by 20) and the window stays open; more of the same go on the
  // same entry. Not equipped, as with 💰 Found something?. Its note sits in the window, so the keyboard reaches Undo.
  const added = {};   // name → the entry this window made
  const say = (text, undo) => { gearToast(text, undo); const t = document.querySelector('.geartoast'); if (t) box.appendChild(t); };   // (a row of its own at the window's foot, so it covers nothing; opening an item's details ends it)
  const plus = it => {
    if (needsBase(it)) return false;   // (it has a choice to make first: the details ask)
    const n = it.q || 1, old = ADDED.find(a => a.inv.id === added[it.n]);
    let undo;
    if (old) { const set = d => { const a = ADDED.find(x => x.inv.id === added[it.n]); if (a) addSet({ [a.inv.id]: Object.assign({}, a, { inv: Object.assign({}, a.inv, { qty: a.inv.qty + d }) }) }); }; set(n); undo = () => set(-n); }
    else {
      const had = new Set(ADDED.map(a => a.inv.id)), r = stowItem(it, shieldBase(it), n, false);
      if (r === null) { say('{{plain:gear.add.full n='+ADD_MAX.ui+'}}'); return true; }
      if (r) undo = () => bumpCounter(it.n, -n);
      else { const id = Object.keys(S.addm).find(k => S.addm[k] && S.addm[k].inv && !had.has(k)); added[it.n] = id; undo = () => { addSet({ [id]: null }); delete added[it.n]; }; }
    }
    const draw = () => { save(); addedChanged(); const c = box.querySelector('.ilist > .carry'); if (c) c.outerHTML = carryHTML(); };
    draw(); say('{{plain:gear.add.added name='+(n > 1 ? n+'× ' : '')+it.n+'}}', () => { undo(); draw(); });
    return true;
  };
  const paint = () => {
    if (!pick) {
      box.innerHTML = '<div class="itop"><div class="cardhead"><h3>{{gear.add.addItem}}</h3><button class="x2" data-i="close" aria-label="{{attr:gear.add.close2}}">×</button></div>'
        + '<input id="itq" class="qrsearch" type="search" enterkeyhint="search" placeholder="{{attr:gear.add.searchRopeLongswordHealing}}" autocomplete="off" value="'+esc(q)+'">'
        + '<div class="spfilters">'+IT_CATS.map(([k,t]) => { const i = t.indexOf(' '), name = esc(i > 0 ? t.slice(i + 1) : t);   // "⚔️ Weapons": the icon, then the name (hidden on phones unless chosen)
          return '<button class="chip toggle'+(cat===k?' on':'')+'" data-i="cat" data-k="'+k+'" aria-pressed="'+(cat===k)+'" aria-label="'+name+'" title="'+name+'">'+(i > 0 ? t.slice(0, i) : '')+'<span class="cn">'+(i > 0 ? ' ' : '')+name+'</span></button>'; }).join('')+'</div><div class="itflt"></div></div>'
        + '<div class="ilist"></div>';
      paintList(); box.querySelector('.ilist').scrollTop = scroll;
      const inp = box.querySelector('#itq'); inp.addEventListener('input', () => { q = inp.value; paintList(); });
      if (deskFine()) inp.focus({preventScroll:true});
      return;
    }
    const it = pick, nb = needsBase(it) || (it.k==='magic' && (it.mk==='Weapon' || it.mk==='Armor') && !/Ammunition|Shield/.test(it.n));
    const bl = nb ? (it.gen === 'armor' || it.mk === 'Armor' ? bases.armor : bases.weapon) : [];
    const wa = (base || it).k === 'weapon' || (base || it).k === 'armor';
    const inv = invFrom(it, base, qty, eq), have = ddbQty(inv.name);
    // × in an item's details goes back to the list, like Escape, not out of Add item (Menno, 9 Dec)
    box.innerHTML = '<div class="itop"><div class="cardhead"><button class="btn small" data-i="back">{{gear.add.back}}</button><button class="x2" data-i="back" aria-label="{{attr:gear.add.back}}">×</button></div></div>'
      + '<div class="idet"><h3>'+esc(inv.name)+'</h3><p class="small muted">'+esc(itemFacts(it, base))+'</p>'
      + (it.has ? '<p class="small">{{gear.add.contains}} '+esc(it.has.map(([n, x]) => (n>1?n+'× ':'')+x).join(', '))+'</p>' : '')
      + itemExplain(it, base)
      + (bl.length ? '<label class="ifield"><span class="eyebrow">{{gear.add.which}} '+(bl === bases.armor ? 'armour' : 'weapon')+(needsBase(it) ? '' : ' {{gear.add.optional}}')+'</span><select id="itbase"><option value="">'+(needsBase(it) ? '{{gear.add.pickOne}}' : '{{gear.add.notASpecificOne}}')+'</option>'+bl.map(b => '<option'+(base && base.n===b.n?' selected':'')+'>'+esc(b.n)+'</option>').join('')+'</select></label>' : '')
      + (wa ? '<label class="ifield irow2 icheck"><span class="eyebrow">{{gear.add.equipped2}}</span><input type="checkbox" id="iteq"'+(eq?' checked':'')+'></label>' : '')
      + (have ? '<p class="small muted">{{gear.add.dndBeyondAlreadyLists have='+have+' n='+qty+'}}</p>' : '')

      + '</div><div class="icarry">'+carryHTML(((base ? base.w : it.w) || 0) / (!base && it.q > 1 ? it.q : 1) * qty)+'</div>'
      // footer: how many, next to the Add button it changes
      + '<div class="mbtns iadd"><span class="istep" role="group" aria-label="{{attr:gear.add.howMany}}"><span class="eyebrow">{{gear.add.howMany2}}</span><button class="iconbtn" data-i="qty" data-d="-1" aria-label="{{attr:gear.add.oneFewer}}">−</button><output class="num">'+qty+'</output><button class="iconbtn" data-i="qty" data-d="1" aria-label="{{attr:gear.add.oneMore}}">+</button></span><button class="btn primary" data-i="add"'+(needsBase(it) && !base ? ' disabled' : '')+'>{{gear.add.add2}} '+(qty>1?qty+'× ':'')+esc(inv.name)+'</button></div>';
    const sel = box.querySelector('#itbase'); if (sel) sel.addEventListener('change', () => { base = bl.find(b => b.n === sel.value) || null; paint(); });
    const cb = box.querySelector('#iteq'); if (cb) cb.addEventListener('change', () => { eq = cb.checked; });
  };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const f = e.target.closest('.itflt [data-act]'), a = f && f.dataset.act;
    if (a === 'fbopen') { e.stopPropagation(); fbToggle(f.dataset.g); return fitPop(); }
    if (a === 'itfall' || picks[a]) {
      if (a === 'itfall') IT_FILTERS.forEach(x => { picks[x.id] = []; });
      else picks[a] = picks[a].includes(f.dataset.k) ? picks[a].filter(k => k !== f.dataset.k) : picks[a].concat(f.dataset.k);
      const k = f.dataset.k || null; paintList(); box.querySelector('.ilist').scrollTop = 0; fbRefocus(a, 'data-k', k); return fitPop();
    }
    const b = e.target.closest('[data-i]'); if (!b) return;
    switch (b.dataset.i) {
      case 'close': return close();
      case 'cat': cat = cat === b.dataset.k ? 'all' : b.dataset.k; IT_FILTERS.forEach(x => { if (x.only && x.only !== cat) picks[x.id] = []; }); box.querySelectorAll('[data-i="cat"]').forEach(c => { const on = c.dataset.k === cat; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); }); return paintList();
      case 'own': { const name = lootName(q); close(); return openLoot(name); }
      case 'plus': if (plus(list.find(x => x.n === b.closest('.irow').dataset.n))) return;   // falls through: a choice to make first
      case 'pick': { scroll = box.querySelector('.ilist').scrollTop; pick = list.find(x => x.n === b.closest('.irow').dataset.n); qty = pick.q || 1;
        base = shieldBase(pick);
        eq = pick.k === 'weapon' || pick.k === 'armor' || pick.k === 'magic'; return paint(); }
      case 'back': pick = null; return paint();
      case 'qty': qty = Math.max(1, Math.min(999, qty + +b.dataset.d)); return paint();
      case 'add': {
        const r = stowItem(pick, base, qty, eq);
        if (r === null) return say('{{plain:gear.add.full n='+ADD_MAX.ui+'}}');   // (＋ can fill the sheet while the window is open)
        close();
        save(); if (!r) return addedChanged();
        const y = window.scrollY; render(); window.scrollTo(0, y); return;
      }
    }
  });
  paint();
}


// ── 💰 Found something? (quick loot at the table) ─────────────────────────────────────────────────────────────
// Menno, 8 Nov: during a session the party finds a potion, a rope, a gem, 30 gp, and logging it should take seconds.
// A small window from the New gear card: a name (with suggestions from the same SRD item list as ➕ Add item, or any
// name of your own, "Strange blue gem"), how many, and coins found, straight into the purse. Nothing new is stored:
// a list item goes on the sheet exactly as ➕ Add item puts it there (stowItem: a counter this sheet tracks goes up,
// else an S.added entry, weapons and armour not equipped: found, not worn); an item of your own is the same entry with
// just its name, in the backpack. Coins go into S.coins with a coin log line, like the coin box's +. The "To enter in
// D&D Beyond" list on the Notes tab (§10 changes) already shows added items and coin changes, so both land there.
// Magic weapons and armour that need a base (Weapon +1, Flame Tongue) can't be picked here: the window points to
// ➕ Add item, where the base is chosen.
let lootBox = null;   // the open window, if any
// a name typed by the player → a safe item name: one line, at most 80 characters, no markup (like D&D Beyond's custom
// items, §1)
const lootName = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/</g, '‹');
async function openLoot(name){
  if (lootBox || itemBox) return;
  const wrap = document.createElement('div'); wrap.className = 'modal itemmodal lootmodal'; wrap.setAttribute('role','dialog'); wrap.setAttribute('aria-modal','true'); wrap.setAttribute('aria-labelledby','loottitle');
  wrap.innerHTML = '<div class="mbox lootbox"><p class="muted">{{gear.add.openingTheItemList}}</p></div>';
  const release = modalKeys(wrap, () => close());
  document.body.appendChild(wrap); lootBox = wrap;
  const close = () => { release(); wrap.remove(); lootBox = null; };
  // (no item list, offline on a first visit: names of your own and coins still work)
  let list = [];
  try { list = (await loadItems()).items; } catch (_) {}
  if (!lootBox) return;   // closed while the list loaded
  const kinds = coinUse();
  let qty = 1, coinK = kinds.includes('gp') ? 'gp' : kinds[0] || 'gp';
  const box = wrap.querySelector('.lootbox');
  box.innerHTML = '<div class="cardhead"><h3 id="loottitle"><span class="emo" aria-hidden="true">💰</span>{{gear.loot.title}}</h3><button class="x2" data-l="close" aria-label="{{attr:gear.add.close2}}">×</button></div>'
    + '<p class="small muted lootsub">{{gear.loot.intro}}</p>'
    + '<label class="ifield"><span class="eyebrow">{{gear.loot.whatLabel}}</span><input id="lootname" class="qrsearch" type="text" maxlength="80" autocomplete="off" enterkeyhint="done" placeholder="{{attr:gear.loot.whatPlaceholder}}"></label>'
    + '<div class="lootsugs" id="lootsugs"></div><p class="small muted lootwhat" id="lootwhat" aria-live="polite"></p>'
    + '<div class="irow2 lootrow"><span class="eyebrow" id="lootqtyl">{{gear.add.howMany2}}</span><span class="istep" role="group" aria-labelledby="lootqtyl"><button class="iconbtn" data-l="qty" data-d="-1" aria-label="{{attr:gear.add.oneFewer}}">−</button><output class="num" id="lootqty">1</output><button class="iconbtn" data-l="qty" data-d="1" aria-label="{{attr:gear.add.oneMore}}">+</button></span></div>'
    + '<div class="ifield lootcoins"><label class="eyebrow" for="lootcoins">{{gear.loot.coinsLabel}}</label><span class="lootcoin"><input id="lootcoins" type="number" inputmode="numeric" min="0" max="99999" step="1" placeholder="0">'
    + (kinds.length > 1 ? '<span class="lootkinds" role="group" aria-label="{{attr:gear.loot.coinKind}}">'+kinds.map(k => '<button class="chip toggle'+(k===coinK?' on':'')+'" data-l="kind" data-k="'+esc(k)+'" aria-pressed="'+(k===coinK)+'">'+esc(k)+'</button>').join('')+'</span>' : '<span class="lootunit">'+esc(coinK)+'</span>')
    + '</span></div>'
    + '<div class="mbtns"><button class="btn" data-l="close">{{gear.loot.cancel}}</button><button class="btn primary" data-l="stow" disabled>{{gear.loot.stow}}</button></div>';
  const inp = box.querySelector('#lootname'), coins = box.querySelector('#lootcoins'), stowBtn = box.querySelector('[data-l="stow"]');
  // what the name stands for: a list item (by its exact name, any case), or the player's own (null); '' typed: nothing
  const found = () => { const t = lootName(inp.value).toLowerCase(); return t ? list.find(it => it.n.toLowerCase() === t) || null : undefined; };
  const coinN = () => { const n = Math.floor(+coins.value); return Number.isFinite(n) && n > 0 ? Math.min(99999, n) : 0; };
  const paint = () => {
    const t = lootName(inp.value).toLowerCase(), it = found();
    // up to 6 suggestions: names starting with what's typed first, then names with a word starting with it, then any
    // name containing it; within each, everyday kit before magic items (a found potion is more often Healing than
    // Animal Friendship), then the shorter name
    const rank = x => { const l = x.n.toLowerCase(); return (l.startsWith(t) ? 0 : l.includes(' ' + t) ? 2 : 4) + (x.k === 'magic' || x.rar ? 1 : 0); };
    const m = t.length < 2 || it ? [] : list.filter(x => x.n.toLowerCase().includes(t)).sort((a, b) => rank(a) - rank(b) || a.n.length - b.n.length).slice(0, 6);
    box.querySelector('#lootsugs').innerHTML = m.map(x => '<button class="chip toggle lootsug" data-l="sug" data-n="'+esc(x.n)+'">'+esc(x.n)+'</button>').join('');
    // (full: an item that isn't a counter this sheet already tracks has no room; coins still go in)
    const full = it !== undefined && !(it && needsBase(it)) && !bumps(it ? it.n : lootName(inp.value)) && addFull(), blocked = it && needsBase(it) || full;
    box.querySelector('#lootwhat').innerHTML = it === undefined ? '' : full ? '{{gear.add.full n='+ADD_MAX.ui+'}}' : blocked ? '{{gear.loot.needsBase}}'
      : it ? '{{gear.loot.fromList}} '+esc(itemFacts(it)) : '{{gear.loot.ownItem}}';
    box.querySelector('#lootqty').textContent = qty;
    stowBtn.disabled = full ? !coinN() : blocked || (it === undefined && !coinN());
  };
  inp.addEventListener('input', paint); coins.addEventListener('input', paint);
  // Enter in either field stows, when there's something to stow
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target === inp || e.target === coins)) { e.preventDefault(); if (!stowBtn.disabled) stow(); } });
  const stow = () => {
    const it = found(), n = coinN(), name = lootName(inp.value), said = [];
    if (it && needsBase(it)) return;
    close();
    let rebuild = false;
    if (it !== undefined) {
      // (an item of your own: the same entry ➕ Add item makes, with only a name; it goes in the backpack)
      const r = stowItem(it || { n: name, k: 'gear' }, it ? shieldBase(it) : null, qty, false);   // (null: full, only the coins go in)
      rebuild = r === false;
      if (r !== null) said.push(qty > 1 ? qty+'× '+(it ? it.n : name) : it ? it.n : name);
    }
    if (n) { S.coins = Object.assign({}, S.coins, { [coinK]: (S.coins[coinK] || 0) + n }); coinLog('+'+n+' '+coinK); said.push(n+' '+coinK); }
    save();
    if (rebuild) addedChanged(); else { const y = window.scrollY; render(); window.scrollTo(0, y); }
    // a short line on the New gear card: what went where (gone at the next repaint)
    const card = document.querySelector('.addcard');
    if (card) { const p = document.createElement('p'); p.className = 'small lootsaid'; p.setAttribute('role', 'status'); p.textContent = '{{plain:gear.loot.stowed list='+said.join(', ')+'}}'; card.appendChild(p); }
  };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const b = e.target.closest('[data-l]'); if (!b) return;
    switch (b.dataset.l) {
      case 'close': return close();
      case 'stow': return stow();
      case 'qty': qty = Math.max(1, Math.min(999, qty + +b.dataset.d)); return paint();
      case 'kind': coinK = b.dataset.k; box.querySelectorAll('[data-l="kind"]').forEach(c => { const on = c.dataset.k === coinK; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); }); return;
      // a suggestion: its name in the field, and its usual count (Arrows come 20 to a bundle, like ➕ Add item)
      case 'sug': { const it = list.find(x => x.n === b.dataset.n); if (!it) return; inp.value = it.n; qty = it.q || 1; paint(); return inp.focus({preventScroll:true}); }
    }
  });
  if (name) inp.value = name;
  paint();
  if (deskFine()) inp.focus({preventScroll:true});
}

