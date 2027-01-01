/* ============================================================================
   §11 GEAR AND TRAITS — what each piece of kit does (2024 rules, metric), inventory counters, carrying capacity,
   and the Gear and Traits tabs. The ➕ Add item picker and 💰 Found something? dialog live in 11c-gear-dialogs.js (§11c, #139).
   Defines: TOOL_ABIL / toolAbility, USES and CONSUMABLE (item texts and use buttons), potion helpers, itemLeft /
   invQty / paintInv / useItem (counters), gearPanel, item icons (ITIC, itemIcHolder, itemIconOf, itemEntryOf (#667), loadItemIcons, paintItemIcons: #332; itemArtOf, the tooltip's painted token: #506; kindIcon, a custom or homebrew item's kind picture, and its own picture: itemPicKey, loadItemPics, itemPicMay, #637), item tooltips (itemName, itemTip, itemTips, ITEM_G, itemAbout:
   every item's name is a .term that opens its own description in the glossary bubble, §16, even when it shares a
   spell's name), dropping and unequipping gear (gearCtl, gearAsk with
   its confirm box, lostCard, gearDrop, gearBack, gearEq, refreshCharges), gifts between party members (#801: giftCards,
   giftsSettle, giftsLoad, giftsHold, giftsLook, giftNews, giftCardPaint, giftAsk, giftAct, giftMax, giftAskMenu), attunement (ATTUNE_MAX, gearAt, gearAtSwap,
   gearAskAt with its 3-item picker), USE_ALIAS / useKey (older item names), carrying capacity and container fold-outs
   (carryCap, unitLb, boxMult, contents, qtyLeft, contentsLb, contFold, carriedLb, carryHTML, paintCarry), traitBody,
   classIc / classRows / whoCard (the class icons and rows, also on Grow), traitsPanel / filterTraits / bindTraits.
   Relies on: DATA, D, RES, ADDED, GEAR, DDB_INV, keepGear, gearView, gearEff, itemCharges, USE_RES, ctlKey / refocus, mergeAdded, ddbQty,
   ADD_MAX, ADD_ID, addClean, addRows (§2 S.addm), fillTpl, esc, $ (§2), S, ui, save, saveUi, VIEW, ARROW_N, healPotion, tick
   (§3), derive (§1), §4–§5 dice and fx, deskFine, HAS_ARROWS / paintRes / CLASS_EMOJI / classEmo (§10), CAN_ADD / ARMOR_TXT /
   addedCtl / addedChanged / addSet (§11c). At run time: render (§13),
   G / G_OWN / G_PACK / PROF_KEYS / profKey (§16, which calls itemTips() once G is built), confirmBox (§17), coinUse / coinLog (§19).
   USES and CONSUMABLE are built as this file loads (oilDCnow reads D when asked); addPotionUses() runs again when added items change.
   ============================================================================ */
// ── Tool checks ────────────────────────────────────────────────────────────────────────────────────────────
// proficient with a tool? (matched on the start of its name, so 'Thieves' finds "Thieves' Tools")
const toolProf = n => D.profs.tools.some(t => t.toLowerCase().startsWith(n.toLowerCase()));
// Expertise with a tool (a Rogue's Thieves' Tools, D.profs.toolExp, §1), matched the same way
const toolExpert = n => (D.profs.toolExp || []).some(t => t.toLowerCase().startsWith(n.toLowerCase()));
// check bonus with a tool: ability mod + proficiency if proficient, twice that with Expertise
const toolBonus = (a, n) => D.mod[a] + (toolExpert(n) ? 2 * D.pb : toolProf(n) ? D.pb : 0);
// the ability a tool check uses (2024 rules), for the tools with a fixed one
const TOOL_ABIL = {"Thieves' Tools":'dex',"Herbalism Kit":'int',"Alchemist's Supplies":'int',"Brewer's Supplies":'int',"Calligrapher's Supplies":'dex',"Carpenter's Tools":'str',
  "Cartographer's Tools":'wis',"Cobbler's Tools":'dex',"Cook's Utensils":'wis',"Disguise Kit":'cha',"Forgery Kit":'dex',"Glassblower's Tools":'int',"Jeweler's Tools":'int',
  "Leatherworker's Tools":'dex',"Mason's Tools":'str',"Navigator's Tools":'wis',"Painter's Supplies":'wis',"Poisoner's Kit":'int',"Potter's Tools":'int',"Smith's Tools":'str',
  "Tinker's Tools":'dex',"Weaver's Tools":'dex',"Woodcarver's Tools":'dex',"Healer's Kit":'wis'};
// the ability a tool check uses: TOOL_ABIL, else gaming sets WIS, instruments CHA, vehicles DEX, anything else INT
const toolAbility = t => TOOL_ABIL[t] || (/set$|dice|cards|dragonchess|three-dragon/i.test(t) ? 'wis' : /lute|flute|drum|horn|lyre|bagpipes|dulcimer|pan flute|shawm|viol|instrument/i.test(t) ? 'cha' : /vehicle/i.test(t) ? 'dex' : 'int');
// extra search words for some tools (Quick roll's search, §18d)
const TOOL_WORDS = {"Thieves' Tools":'lock trap pick',"Herbalism Kit":'herb plant brew potion',"Alchemist's Supplies":'acid fire potion',"Disguise Kit":'disguise costume',"Forgery Kit":'forge document',"Poisoner's Kit":'poison'};

// ── Item uses and consumables ──────────────────────────────────────────────────────────────────────────────
// D&D Beyond's older (2014) item names for the kit below, by the name USES and CONSUMABLE know it by: "Oil (flask)" is
// Oil, "Ball Bearings (bag of 1,000)" Ball Bearings (AppTester-04 check, 8 Nov: a 2014 Burglar's Pack had no Use one
// or Spill the bag buttons). Counters (S.spent) and the change list use the short name.
const USE_ALIAS = {'Oil (flask)':'Oil', 'Ball Bearings (bag of 1,000)':'Ball Bearings', 'Rations (1 day)':'Rations', 'Lantern, Hooded':'Hooded Lantern',
  'Rope, Hempen (50 feet)':'Rope', 'Rope, Silk (50 feet)':'Rope', "Clothes, Traveler's":"Traveler's Clothes"};
// an inventory name → the name its uses and counter go by
const useKey = n => USE_ALIAS[n] || n;
// the save DC of a thrown oil flask (8 + DEX + proficiency), from D as it is now (#392: fixed at load, an attuned DEX
// item didn't change it). On the 2014 rules it's a ranged
// attack instead, with DEX and no proficiency (an improvised weapon), and an action (AppTester-04 report, 8 Nov).
const oilDCnow = () => 8 + D.mod.dex + D.pb;
// What a piece of kit does, by inventory name: () → {text, roll?: [check label, bonus]}. Texts are built when shown,
// so bonuses stay current. Healing potions are added by addPotionUses(); packs can read them.
const USES = {
  "Thieves' Tools": () => ({text:(toolExpert('Thieves') ? '{{plain:gear.items.thievesExp bonus='+sgn(toolBonus('dex','Thieves'))+'}}' : toolProf('Thieves') ? '{{plain:gear.items.thievesProf bonus='+sgn(toolBonus('dex','Thieves'))+'}}' : '{{plain:gear.items.thievesNoProf bonus='+sgn(toolBonus('dex','Thieves'))+'}}'), roll:['{{plain:gear.items.thievesTools2}}', toolBonus('dex','Thieves')]}),
  'Dice': () => ({text:(toolProf('Dice') ? '{{plain:gear.items.diceProf bonus='+sgn(toolBonus('wis','Dice'))+'}}' : '{{plain:gear.items.diceNoProf bonus='+sgn(toolBonus('wis','Dice'))+'}}'), roll:['{{plain:gear.items.diceSet}}', toolBonus('wis','Dice')]}),
  "Healer's Kit": () => ({text:'{{plain:gear.items.stabiliseACreatureAt}}'}),
  'Tinderbox': () => ({text:'{{plain:gear.items.lightACandleLantern}}'}),
  'Hooded Lantern': () => ({text:'{{plain:gear.items.brightLight9M}}'}),
  'Candle': () => ({text:'{{plain:gear.items.brightLight15}}'}),
  'Oil': () => ({text: D.ed === 2014 ? '{{plain:gear.items.throwOil2014 hit='+sgn(D.mod.dex)+'}}' : '{{plain:gear.items.throwInsteadOfOne oilDC='+oilDCnow()+'}}'}),
  'Ball Bearings': () => ({text:'{{plain:gear.items.spillABagTo}}'}),
  'Rope': () => ({text:'{{plain:gear.items.fHemp}}'}),
  'Crowbar': () => ({text:'{{plain:gear.items.advantageOnStrengthChecks str='+sgn(D.mod.str)+'}}'}),
  'Bell': () => ({text:'{{plain:gear.items.heardUpTo18}}'}),
  'Waterskin': () => ({text:'{{plain:gear.items.holdsAbout2Litres}}'}),
  'Rations': () => ({text:'{{plain:gear.items.oneDayOfFood}}'}),
  "Traveler's Clothes": () => ({text:'{{plain:gear.items.sturdyEverydayClothesNo}}'}),
  'Backpack': () => ({text:'{{plain:gear.items.holdsUpToAbout}}'}),
  'Quiver': () => ({text:'{{plain:gear.items.holds20Arrows}}'}),
  'Leather': () => ({text:'{{plain:gear.items.lightArmourAc11}}'}),
  'Arrows': () => ({text:'{{plain:gear.items.onePerShotAfter}}'})
};
// Consumables: item name → the label of the button that spends one (null: counted, but no button, like arrows).
// How many are left comes from S.spent; every healing potion gets 🧪 Drink.
const CONSUMABLE = {'Oil':'{{gear.items.useOne}}','Rations':'{{gear.items.eatOne}}','Candle':'{{gear.items.lightOne}}','Ball Bearings':'{{gear.items.spillTheBag}}',[ARROW_N]:null};
// the names of the healing potions in the inventory, each once
const potionNames = () => [...new Set(DATA.inventory.filter(i => healPotion(i.name)).map(i => i.name))];
// a healing potion's dice: "2d4+2"
const potionDice = n => { const [c, d, f] = healPotion(n); return c+'d'+d+'+'+f; };
// give every healing potion a 🧪 Drink button and a "what it does" text (unless it has one); safe to run again
function addPotionUses(){ potionNames().forEach(n => { CONSUMABLE[n] = '{{gear.items.drink}}'; if (!USES[n]) USES[n] = () => ({text:'{{gear.items.drinkAsABonus heal='+potionDice(n)+'}}'}); }); }
addPotionUses();
// plain arrows left
const arrowsLeft = () => itemLeft(ARROW_N);
// how many of an item the inventory lists (D&D Beyond's, plus items added here)
const invQty = n => DATA.inventory.filter(i=>useKey(i.name)===n).reduce((a,i)=>a+(i.qty||0),0);
// inventory item name for a glossary term (curly apostrophes made straight), or null
const invName = term => { const n = useKey(String(term).replace(/[’‘]/g,"'")); return DATA.inventory.some(i=>useKey(i.name)===n) ? n : null; };
// how many are left right now (after uses at the table); ball bearings count as one bag
function itemLeft(n){
  const used = (S.spent||{})[n]||0;
  return Math.max(0, (n==='Ball Bearings' ? 1 : invQty(n)) - used);
}
// "×3" (or "1 bag" for ball bearings)
function itemCountTxt(n){ const k = itemLeft(n); return n==='Ball Bearings' ? (k===1 ? '{{gear.items.bagOne n='+k+'}}' : '{{gear.items.bagMany n='+k+'}}') : '×'+k; }
// the "use one" button for a consumable ('' if it has none); disabled when none are left
function useBtn(n, cls){ return CONSUMABLE[n] ? '<button class="btn '+(cls||'small')+'" data-act="useitem" data-item="'+esc(n)+'" data-invbtn="'+esc(n)+'"'+(itemLeft(n)?'':' disabled')+'>'+CONSUMABLE[n]+'</button>' : ''; }
// "🎒 You have ×n [use]" row inside an item's glossary bubble or drawer ('' if the term isn't in the inventory)
function invBlock(term){
  const n = invName(term); if (!n) return '';
  // (☆ Pin / ★ Pinned: the item in Favourites and gifts, gearPanel; the first item of that name)
  const it = DATA.inventory.find(i => i.name === term || useKey(i.name) === n), fav = it && gearIsFav(it);
  const pin = it ? '<button type="button" class="btn small gpin'+(fav?' on':'')+'" data-act="gearfav" data-k="'+esc(gearKey(it))+'" aria-pressed="'+!!fav+'">'+(fav?'{{gear.panel.pinned}}':'{{gear.panel.pin}}')+'</button>' : '';
  // (✨ Effects: its effects fold on the Gear tab, opened; §11 item effects, #627)
  const fxb = it && it.defId != null && !VIEW ? '<button type="button" class="btn small" data-act="ifxshow" data-k="'+esc(String(it.defId))+'">{{gear.fx.effects}}</button>' : '';
  return '<div class="binv"><span>{{gear.items.youHave}} <span class="invq" data-invq="'+esc(n)+'">'+itemCountTxt(n)+'</span></span><span class="binvb">'+fxb+pin+useBtn(n,'primary rollbtn')+'</span></div>';
}
// refresh every counter and use button on screen for one item, without a repaint
function paintInv(n){
  const left = itemLeft(n);
  document.querySelectorAll('[data-invq]').forEach(e => { if (e.dataset.invq===n) e.textContent = itemCountTxt(n); });
  document.querySelectorAll('[data-invn]').forEach(e => { if (e.dataset.invn===n) e.textContent = left; });   // plain numbers (− / + steppers)
  document.querySelectorAll('[data-invbtn]').forEach(b => { if (b.dataset.invbtn===n) b.disabled = !left; });
  document.querySelectorAll('[data-invdrop]').forEach(b => { if (b.dataset.invdrop===n) b.disabled = !left; });   // Gear → Drop on a used-up consumable
  paintCarry();
}
// a healing roll (potion, Second Wind, a healing button) is waiting for its dice: further taps wait too
let healBusy = false;
// Spend one of a consumable (saved) and play its animation. A healing potion rolls, heals you (healMe) and shows a
// result card that closes itself; an arrow also counts as fired (for recovering half after the fight).
function useItem(n){
  if (!n || itemLeft(n) <= 0) return;
  if (healPotion(n) && healBusy) return;   // a potion already on its way (shared rolls wait for the server, §23)
  S.spent = Object.assign({}, S.spent, {[n]: ((S.spent||{})[n]||0) + 1});
  const hp = healPotion(n);
  if (hp){   // a healing potion: roll it, heal, show the roll
    const [c, d, f] = hp; save(); paintRes(); paintInv(n);
    // the potion's dice from the server (shared with the table, §23), then the usual animation and heal
    healBusy = true;
    return withRoll({ dice: [{n: c, s: d}], mod: f, label: n, kind: 'heal' }, null, res => { healBusy = false; const dice = res.vals[0], v = sum(dice) + f;
      fx('potion', () => { const g = healMe(v);   // HP goes up as the result shows, with a burst of hearts
        showRoll('<span hidden data-heal></span><div class="head"><span class="title">'+esc(n)+'</span><button class="x" data-act="close" aria-label="{{attr:gear.items.close}}">×</button></div><div class="nums"><span class="n">'+healNote(v, g)+'</span></div><div class="bd">'+c+'d'+d+' ['+dice.join(', ')+'] +'+f+srMark(res.srv)+'</div>') || autoCloseRoll(); }, asDice(dice, d)); });
  }
  if (n === ARROW_N) S.fired = (S.fired||0) + 1;
  save(); paintRes(); paintInv(n);
  if (n !== ARROW_N) gearToast('{{plain:gear.drop.usedOne name='+n+'}}', () => {
    S.spent = Object.assign({}, S.spent, {[n]: Math.max(0, ((S.spent||{})[n]||0) - 1)}); save(); paintRes(); paintInv(n); });
  const k = {'Oil':'oil','Rations':'rations','Candle':'candle','Ball Bearings':'bearings'}[n];
  fx(k);
  // any other potion: the cork's pop and a gulp (§6d), no burst
  if (!k && /\b(potion|elixir|philter)\b/i.test(n) && typeof sndAction === 'function') sndAction('potion');
}
// ── Gear tab ───────────────────────────────────────────────────────────────────────────────────────────────
// Gear tab: coins (#coinbox, filled by §19), ➕ New gear, weapons and armour, ammo (#ammobox, §19), backpack, kits;
// pack extras at the end. An item's "what it does" text shows on its first row only.
// an item's charges left: its counter on the sheet (i_<slug>, §2) when it has one, else D&D Beyond's numbers
const itemUsesLeft = i => { const r = RES.find(x => x.key === 'i_' + slug(i.name)); return r ? Math.max(0, r.max - (S[r.key] || 0)) : i.uses.max - i.uses.used; };
// magic items attuned right now (a character can be attuned to at most 3)
const attuneCount = () => DATA.inventory.filter(i => i.attune && i.attuned).length;
// ── Favourites and gifts (Menno, 19 Nov, H4-10 and H4-14: "make the custom / dm gifted items more prominent … own
// section at the top", and a manual pin: "favorite items, so a player can pin an item he or she want to use later.
// Or uses often") ──
// "☆ Pin" in an item's tooltip pins it (ui.gearFav: item keys, this device, like the spells' and combos' favourites;
// in the tooltip, not on the row, so the rows keep their buttons beside short names, gear-drop.js). The first
// item card, Key items (Custom items 25 Nov to 10 Dec, #803), lists custom, homebrew and charged items; Favourites
// lists the pinned ones; each still in its own card too. Custom and homebrew names show in the gift colour (.iname.gift).
const gearKey = i => (i.added ? 'a' : 'd') + String(i.id);
const gearIsFav = i => (ui.gearFav || []).includes(gearKey(i));
const gearGift = i => !!(i.custom || i.hb || i.dm);   // (i.dm: a DM's homebrew gift, #766: its kind's picture, a Key item)
// ── Key items (#803, Menno 9 Dec: "items with usages … should also come up to the top … custom items section can be
// renamed Key items … you can add or remove as the user wants, but by default these types of items should be there") ──
// In by default: custom and homebrew items and every item with uses (itemHasUses). The player's own changes are two
// lists in ui.gearOrd ('key+' added, 'key-' taken out; per character through S.pref, §3, last write wins like the
// orders), written first in the map (inside prefMap's 60-key cap) and pruned to items still on the sheet. A shared
// sheet shows the defaults only (its ui isn't the owner's).
// (uses: charges, like a ring's or a wand's; not a stack of potions or scrolls, which are counted, not charged)
const itemHasUses = i => !/^(Potion|Scroll)$/.test(i.filter || '') && !/^(Potion|Scroll|Spell Scroll)\b/.test(i.name || '')
  && (!!(i.uses && +i.uses.max >= 1) || RES.some(r => r.key === 'i_' + slug(i.name)));
const keyDef = i => gearGift(i) || itemHasUses(i);
const keyList = n => (VIEW ? [] : ((ui.gearOrd || {})[n] || []));
const gearIsKey = i => { const k = gearKey(i); return !keyList('key-').includes(k) && (keyList('key+').includes(k) || keyDef(i)); };
function toggleGearKey(k){
  const i = DATA.inventory.find(x => gearKey(x) === k); if (!i || VIEW) return;
  const live = new Set(DATA.inventory.map(gearKey)), on = gearIsKey(i);
  const add = keyList('key+').filter(x => x !== k && live.has(x)), out = keyList('key-').filter(x => x !== k && live.has(x));
  if (on && keyDef(i)) out.push(k); else if (!on && !keyDef(i)) add.push(k);
  const o = Object.assign({}, ui.gearOrd); delete o['key+']; delete o['key-'];
  ui.gearOrd = Object.assign(add.length ? {'key+': add} : {}, out.length ? {'key-': out} : {}, o); saveUi();
  gearToast(on ? '{{plain:gear.menu.keyOut name='+i.name+'}}' : '{{plain:gear.menu.keyIn name='+i.name+'}}');
  gearRepaint(k);
}
// ── An emoji per item (#802, Menno 9 Dec: "add an emoji to items so you can find them more easily"): from its kind;
// mostly ones the page draws with its own icons (src/icons.json), so the rows look alike ──
const ITEM_EMO = [[/^(potion|elixir|philter)\b|\bpotion\b/i, '🧪'], [/\bring\b/i, '💍'], [/\b(wand|rod|staff)\b/i, '🪄'],
  [/\bscroll\b/i, '📜'], [/\b(arrows?|bolts?|bullets?|needles?)\b/i, '🏹'], [/\b(rations?|bread|cheese|meat|food)\b/i, '🍞'],
  [/\bwaterskin|flask|bottle|vial|jug\b/i, '🫗'], [/\b(lute|flute|drum|horn|lyre|bagpipes|viol|shawm|dulcimer|instrument)\b/i, '🎵'],
  [/\b(dice set|playing card|dragonchess|three-dragon|gaming set)/i, '🎲'], [/\b(torch|candle|lamp|lantern)\b/i, '🕯️'],
  [/\b(book|tome|manual|spellbook|journal)\b/i, '📖'], [/\b(gem|diamond|ruby|pearl|jewel|emerald|sapphire)\b/i, '🔷'],
  [/\bchains?\b/i, '⛓️'], [/\brope\b/i, '🪢'], [/\b(tools|kit|supplies|utensils)\b/i, '🧰']];
// the player's own pick first (ui.gearEmo, per character through S.pref; not on a shared sheet: its ui isn't the owner's)
function itemEmo(i){
  const own = VIEW ? '' : (ui.gearEmo || {})[gearKey(i)]; if (own && GEAR_EMO.includes(own)) return own;
  return itemEmoAuto(i);
}
function itemEmoAuto(i){
  const n = String(i.name || ''), t = (i.filter || '') + ' ' + (i.type || '');
  if (/Potion/.test(t)) return '🧪'; if (/\bRing\b/.test(t)) return '💍'; if (/\b(Wand|Rod|Staff)\b/.test(t)) return '🪄'; if (/Scroll/.test(t)) return '📜';
  if (i.isContainer) return /\bquiver\b/i.test(n) ? '🏹' : '🎒';
  if (i.filter === 'Weapon') return /\b(bow|crossbow|sling|dart|blowgun)\b/i.test(n) ? '🏹' : '⚔️';
  if (i.filter === 'Armor') return '🛡️';
  const m = ITEM_EMO.find(([re]) => re.test(n)); if (m) return m[1];
  if (/\b(clothes|robes?|boots|gloves|hat|vestments|costume)\b/i.test(n) && !i.magic) return '👕';
  return i.magic || /Wondrous/i.test(t) ? '✨' : '📦';
}
// ── Your own order (#622, Menno 2 Dec: "let me long press and drag the order of items in backpack and inventory",
// "Click and drag on desktop", a grip on the left of each row, and "If I click favorite on an item … it should
// automatically move up") ──
// Each item list keeps the order it was dragged into (ui.gearOrd: {list: [item keys]}; lists w, a, k, c, p and p:<a
// container's id>; this device only, like the card order ui.secOrder and the attacks' ui.wOrder; the Favourites card's
// order is ui.gearFav itself). A pinned item sits at the top of every list it's in. Items the saved order doesn't know
// yet (new from D&D Beyond) follow, in D&D Beyond's order. Drag: the grip (mouse or finger) or a finger's hold on the
// row (bindDragList, §18c); keyboard: the grip's ↑ / ↓ move it one place, at once (DESIGN.md §3).
// The same grip, order and keys on the Combat tab's attacks (ui.wOrder) and other actions, each spell level and each
// Traits card (#681, Menno 8 Dec: "Like items, add the move / drag and reorder icon on the left to weapons and spells,
// etc"): their orders are more lists in ui.gearOrd ('act', 'sp:<level>', 'tr:<card>'), so they follow the player like
// the gear's (S.pref, §3). A list is a [data-gl] box of rows carrying data-gk (gear: .item.gr; the others: .dgr).
// listSort: items in list name's saved order (key: an item's key, pin: is it pinned), pinned first, unknown ones after
const listSort = (list, name, key, pin) => { const o = (ui.gearOrd || {})[name] || [], at = i => { const x = o.indexOf(key(i)); return x < 0 ? 1e6 : x; };
  return list.map((i, n) => [i, n]).sort((a, b) => ((pin ? pin(b[0]) : 0) - (pin ? pin(a[0]) : 0)) || (at(a[0]) - at(b[0])) || (a[1] - b[1])).map(x => x[0]); };
const gearSort = (list, name) => listSort(list, name, gearKey, gearIsFav);
// are the grips shown on this device (↕ Sections → Reorder's switch, §14; one setting for every character, #681)
const gripsOn = () => { try { return localStorage.getItem('dt-grips') === '1'; } catch (_) { return false; } };
// the grip for row key k (attribute-safe) and its name (HTML-safe)
const dragGrip = (k, name) => '<button type="button" class="ghandle" data-gmove="'+k+'" aria-label="{{attr:gear.panel.moveItem name='+name+'}}"><svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></g></svg></button>';
const gearGrip = (i) => dragGrip(gearKey(i), esc(i.name));
// a list's new order (a drop, or a key on the grip): saved, then the tab drawn again where it was
function gearReorder(order, list){
  const n = list && list.dataset.gl; if (!n) return;
  // (rows a search or filter hides keep their places: the new order fills the visible rows' slots, review of #681)
  const all = [...list.children].filter(r => r.dataset && r.dataset.gk != null).map(r => r.dataset.gk);
  if (all.length > order.length) { const vis = new Set(order); let i = 0; order = all.map(k => vis.has(k) ? order[i++] : k); }
  if (n === 'f') ui.gearFav = order.concat((ui.gearFav || []).filter(k => !order.includes(k)));
  else if (n === 'cbf') ui.cbFav = order.concat(cbFavs().filter(k => !order.includes(k)));   // (favourite combos: the order of their stars)
  else if (n === 'atk') ui.wOrder = order;   // (the attacks keep their own order, also set in ↕ Sections → Reorder)
  else ui.gearOrd = Object.assign({}, ui.gearOrd, {[n]: order});
  saveUi(); const y = window.scrollY; render(); window.scrollTo(0, y);
}
document.addEventListener('keydown', e => {
  const g = e.target.closest && e.target.closest('.ghandle'); if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  const list = g.closest('[data-gl]'), k = g.dataset.gmove; e.preventDefault();
  const n = list && list.dataset.gl; if (!gearMove(g.closest('[data-gk]'), e.key === 'ArrowUp' ? -1 : 1)) return;
  const back = [...document.querySelectorAll('[data-gl="'+CSS.escape(n)+'"] [data-gmove]')].find(b => b.dataset.gmove === k); if (back) back.focus({ preventScroll: true });
});
function toggleGearFav(k){ const f = (ui.gearFav || []).slice(), x = f.indexOf(k); if (x < 0) f.push(k); else f.splice(x, 1); ui.gearFav = f; saveUi();
  // (the tooltip closes: the item has moved into or out of the first card, which the repaint shows)
  closeTip('now'); const y = window.scrollY; render(); window.scrollTo(0, y); }
// Pick emoji (#802, Menno 10 Dec: "Automatic, plus pick your own"): a box with Automatic and the GEAR_EMO grid (§3),
// the current one ticked. Kept in ui.gearEmo {item key: emoji}, pruned to items on the sheet; at most 60 (prefMap's
// cap): a 61st pick saves nothing and says so.
async function gearPickEmo(k){
  const i = DATA.inventory.find(x => gearKey(x) === k); if (!i || VIEW) return;
  const cur = (ui.gearEmo || {})[k] || '', auto = itemEmoAuto(i); let pick = cur;
  const opt = (v, t, lab) => '<label class="emopt"><input type="radio" name="gemo" value="'+v+'"'+(v === cur ? ' checked' : '')+'><span'+(lab ? ' aria-label="'+lab+'"' : '')+'>'+t+'</span></label>';
  const body = '<div class="emopick" role="radiogroup" aria-label="{{attr:gear.menu.pickLabel}}">' + opt('', '{{gear.menu.auto}} '+auto) + GEAR_EMO.map(e => opt(e, e, e)).join('') + '</div>';
  if (!await confirmBox('{{gear.menu.pickTitle name='+esc(i.name)+'}}', body, '{{gear.menu.pick}}', false, w => { const r = w.querySelector('input[name="gemo"]:checked'); pick = r ? r.value : cur; })) return;
  if (pick === cur) return;
  // (live: on the sheet, or dropped here and still D&D Beyond's, so Get it back brings its pick back too)
  const live = new Set(DATA.inventory.map(gearKey).concat(DDB_INV.map(x => 'd' + x.id))), next = {};
  Object.keys(ui.gearEmo || {}).forEach(x => { if (x !== k && live.has(x)) next[x] = ui.gearEmo[x]; });
  if (pick) { if (Object.keys(next).length >= 60) return gearToast('{{plain:gear.menu.emoFull}}'); next[k] = pick; }
  ui.gearEmo = next; saveUi();   // (an empty map stays {}: prefMapE, §3, so clearing the last pick syncs too)
  gearToast(pick ? '{{plain:gear.menu.emoSet name='+i.name+' emo='+pick+'}}' : '{{plain:gear.menu.emoAuto name='+i.name+'}}');
  gearRepaint(k);
}
// ── One Edit button per item (#800, Menno 9 Dec: "instead of all the items having all the buttons. Let's just make an
// edit button to drop, attune, unattune, unequip, etc" … "Also reorder in this menu") ──
// The row keeps its kind's one-tap action (🎲 Roll, Eat one…) and Edit, last on the right. Edit opens a small menu
// (role menu, in the row, hidden until opened; one open at a time; any repaint closes it): Equip / Unequip, Attune /
// End attunement (also the small link after the attuned chip, #799), Key items, Pin, Move up / Move down (the list the
// row is in, like the grip's arrow keys, #681), Drop last. Not on a shared sheet.
let gmSeq = 0;
const gearEdit = i => { const id = 'gm' + (++gmSeq);
  return '<button type="button" class="btn small gedit" data-act="gearmenu" data-gk="'+esc(gearKey(i))+'" aria-haspopup="menu" aria-expanded="false" aria-controls="'+id+'" aria-label="{{attr:gear.menu.editName name='+esc(i.name)+'}}">{{gear.menu.edit}}</button>'; };
function gearMenu(i, g){
  const k = esc(gearKey(i)), mi = (act, txt, more) => '<button type="button" role="menuitem" class="gmi" data-act="'+act+'"'+(more || '')+'>'+txt+'</button>';
  const fix = h => h ? h.replace(/class="btn small (gat|geq|gdrop)"/, 'role="menuitem" class="gmi $1"') : '';
  return '<div class="gmenu" id="gm'+gmSeq+'" role="menu" hidden>' + fix(g.eq) + fix(g.at)
    + mi('gearkey', gearIsKey(i) ? '{{gear.menu.keyRemove}}' : '{{gear.menu.keyAdd}}', ' data-k="'+k+'"')
    + mi('gearfav', gearIsFav(i) ? '{{gear.menu.unpin}}' : '{{gear.menu.pin}}', ' data-k="'+k+'"')
    + mi('gearemo', '{{gear.menu.pickEmoji}}', ' data-k="'+k+'"')
    + mi('gearmove', '{{gear.menu.moveUp}}', ' data-k="'+k+'" data-dir="-1"') + mi('gearmove', '{{gear.menu.moveDown}}', ' data-k="'+k+'" data-dir="1"')
    + (giftCanGive(i) ? mi('gift', '{{gear.gift.give}}', ' data-g="give" data-id="'+esc(String(i.id))+'"') : '')
    + (i.dm && i.added ? mi('gift', i.party ? '{{gear.gift.partyOff}}' : '{{gear.gift.partyOn}}', ' data-g="party" data-id="'+esc(String(i.id))+'"') : '')
    + fix(g.drop) + '</div>';
}
// the open menu's Edit button, or null
const gmBtn = () => document.querySelector('.gedit[aria-expanded="true"]');
function gearMenuClose(back){ const b = gmBtn(); if (!b) return; b.setAttribute('aria-expanded', 'false'); const m = document.getElementById(b.getAttribute('aria-controls')); if (m) m.hidden = true; if (back) b.focus({ preventScroll: true }); }
function gearMenuOpen(b){
  const was = gmBtn() === b; gearMenuClose(); if (was) return;
  const m = document.getElementById(b.getAttribute('aria-controls')); if (!m) return;
  // Move up / Move down: off at the ends of the list the row is in (and in a list without an order)
  const row = b.closest('.item.gr'), list = row && row.closest('[data-gl]'), rows = list ? [...list.children].filter(r => r.matches('.item.gr') && !r.hidden) : [], at = rows.indexOf(row);
  m.querySelectorAll('[data-act="gearmove"]').forEach(x => { x.hidden = !list || rows.length < 2; x.disabled = at < 0 || (x.dataset.dir === '-1' ? at === 0 : at === rows.length - 1); });
  b.setAttribute('aria-expanded', 'true'); m.hidden = false;
  // (inside the screen: opens upward when there's no room under it)
  m.classList.toggle('up', b.getBoundingClientRect().bottom + m.offsetHeight + 12 > window.innerHeight && b.getBoundingClientRect().top > m.offsetHeight + 12);
  // (from the keyboard, focus goes to the first entry; a tap leaves it on Edit, so no focus ring shows on a phone)
  const f = m.querySelector('.gmi:not(:disabled):not([hidden])'); if (f && !gmTap) f.focus({ preventScroll: true });
}
let gmTap = false;
document.addEventListener('pointerdown', e => { gmTap = !!(e.target.closest && e.target.closest('.gedit')); }, true);
document.addEventListener('keydown', () => { gmTap = false; }, true);
// move a row one place in its list (the menu and the grip's arrow keys)
function gearMove(row, dir){
  const list = row && row.closest('[data-gl]'); if (!list) return;
  const keys = [...list.children].filter(r => r.matches('.item.gr, .dgr') && !r.hidden).map(r => r.dataset.gk), k = row.dataset.gk, i = keys.indexOf(k), j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return false;
  [keys[i], keys[j]] = [keys[j], keys[i]]; gearReorder(keys, list); return true;
}
// after a menu action: the tab drawn again where it was, focus on the same row's Edit (in list gl when given)
function gearRepaint(k, gl){
  const y = window.scrollY; render(); window.scrollTo(0, y);
  const pick = [...document.querySelectorAll('.gedit')].filter(b => b.dataset.gk === k), b = pick.find(x => (x.closest('[data-gl]') || {}).dataset?.gl === gl) || pick[0];
  if (b) b.focus({ preventScroll: true });
}
// (a menu entry repaints the tab, so its button is gone: focus goes to the same row's Edit, in the same list, once the
// action is done; a confirm box keeps its own focus)
document.addEventListener('click', e => { const x = e.target.closest && e.target.closest('.gmenu .gmi'); if (!x) return;
  const row = x.closest('.item.gr'), k = row && row.dataset.gk, gl = ((row && row.closest('[data-gl]')) || {dataset: {}}).dataset.gl;
  // (after a confirm box (Attune, End attunement): once it has closed)
  const back = (n = 0) => { if (document.querySelector('.modal')) return n < 300 && setTimeout(() => back(n + 1), 200); const a = document.activeElement; if (a && a !== document.body && a.offsetParent !== null) return;
    const b = [...document.querySelectorAll('.gedit')].filter(y => y.dataset.gk === k); const t = b.find(y => (y.closest('[data-gl]') || {dataset: {}}).dataset.gl === gl) || b[0]; if (t) t.focus({ preventScroll: true }); }; setTimeout(back, 0); }, true);
document.addEventListener('pointerdown', e => { if (gmBtn() && !(e.target.closest && e.target.closest('.gmenu:not([hidden]), .gedit[aria-expanded="true"]'))) gearMenuClose(); }, true);
document.addEventListener('keydown', e => {
  const b = gmBtn(); if (!b) return; const m = document.getElementById(b.getAttribute('aria-controls'));
  if (e.key === 'Escape') { gearMenuClose(true); e.preventDefault(); e.stopPropagation(); return; }
  if (e.key === 'Tab') return gearMenuClose();
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && m && (m.contains(document.activeElement) || document.activeElement === b)) {
    const its = [...m.querySelectorAll('.gmi')].filter(x => !x.disabled && !x.hidden), n = its.indexOf(document.activeElement);
    its[(n + (e.key === 'ArrowDown' ? 1 : its.length - 1)) % its.length].focus(); e.preventDefault();
  }
}, true);
function gearPanel(){
  gmSeq = 0;
  // Character / Party at the top for a member of this sheet's campaign (#801 D1b, partyPanel below)
  const side = partyMay() ? partySeg() : '';
  if (side && gearSide === 'party') return side + partyPanel();
  const inv = DATA.inventory;
  const weaponsArmor = inv.filter(i => !i.inPack && (i.filter==='Weapon' || i.filter==='Armor'));
  const weapons = weaponsArmor.filter(i => i.filter==='Weapon'), armour = weaponsArmor.filter(i => i.filter==='Armor');
  const ammo = inv.filter(i => /Arrow|Bolt|Bullet/.test(i.name));
  const pack = inv.filter(i => i.inPack);
  const other = inv.filter(i => !i.inPack && !weaponsArmor.includes(i) && !ammo.includes(i));
  const shown = new Set();
  // the first card, Key items (#803; Custom items until 10 Dec): the custom and homebrew items, items with uses and
  // the player's own picks (gearIsKey); then Favourites: the pinned items, in pinning order (a pinned gift shows in both)
  const favKeys = ui.gearFav || [], gifts = inv.filter(gearIsKey), favs = inv.filter(gearIsFav).sort((a, b) => favKeys.indexOf(gearKey(a)) - favKeys.indexOf(gearKey(b)));
  // One gear row (Menno, 8 Nov: "feels off and messy with all the buttons directly after the item names"): on the
  // left the name (tap it for the item's description) with its count and badges, its "what it does" text, and on a
  // magic item that needs it Attune / End attunement on its own line under the name; on the right the row's buttons,
  // Drop first and the main action last, on the far right (🎲 Roll, 🍞 Eat one, Equip / Unequip), every row's group on
  // the same right edge. When they don't fit beside the name they go on the line under it, still on the right (CSS
  // .item.gr). Items added in this app keep their own toggle and × on the right.
  // "What it does" under an item (#276, feedback H4-8): folded to one line with a chevron, a tap opens it. Same
  // <details> as the tip boxes (#209, §10 foldTips), so the keyboard and screen readers get it for free; open or shut
  // is remembered per item on this device in ui.tipOpen ("g:<item>"), shut by default.
  const useFold = (k, t, pre) => foldBox('use', 'g:' + k, esc(t), 'usetx', pre);   // (§10 foldBox: no glossary button inside <summary>)
  const row = i => {
    const un = useKey(i.name), u = USES[un] && !shown.has(un) ? USES[un]() : null; if (u) shown.add(un);
    const live = u && (un in CONSUMABLE), wa = i.filter==='Weapon' || i.filter==='Armor';
    const g = i.added ? {at: '', eq: '', drop: ''} : gearCtl(i);
    const chips = (!i.added && wa ? (i.equipped ? '<span class="chip">equipped</span>' : '<span class="chip ghost">spare</span>') : '')
      // (a custom item, made by the player on D&D Beyond, or a homebrew one, e.g. a DM's changed copy of a book item: tap
      // its name for its own description)
      + (i.custom ? '<span class="chip gift">{{gear.panel.customItem}}</span>' : i.hb ? '<span class="chip gift">{{gear.panel.homebrewItem}}</span>' : '')
      // (attunement on the row, as D&D Beyond's list shows it: a Staff of Healing that isn't attuned does nothing yet)
      + (i.attune ? (i.attuned ? '<span class="chip">{{gear.panel.attunedChip}}</span>' : '<span class="chip ghost">{{gear.panel.notAttunedChip}}</span>') : '');
    // an item without our own "what it does" text folds D&D Beyond's description instead (H11-7: weapons and armour had none)
    const blurb = u ? '' : GIFT_TEXT.get(String(i.id)) || gearBlurb(i);   // (a DM gift's whole description once read, #766)
    // (Menno, 9 Dec: the chips don't take a line of their own) Attune / End attunement is a small link right after the
    // chips; without it, the chips sit in front of the folded "what it does" line when there is one
    const at = g.at ? g.at.replace('class="btn small gat"', 'class="gat atlink"') : '', fold = !!(u || blurb), chipsIn = fold && !at && chips;
    // (Menno, 16 Dec: the name was cut after 4 to 7 letters) beside the name only Edit; the count, the uses and the
    // one-tap actions (🎲 Roll, Drink, Use, Spill) on a second line under it, the actions on its right
    const acts = i.added ? '' : VIEW ? (giftCanAsk(i) ? gearEdit(i) : '') : gearEdit(i);
    const sec = (u && u.roll ? '<button class="btn small rollbtn" data-tool="'+esc(u.roll[0])+'" data-b="'+u.roll[1]+'">{{gear.panel.roll roll='+sgn(u.roll[1])+'}}</button>' : '')
      + (live ? useBtn(un) : '');
    const cnt = (live ? '<span class="qty" data-invq="'+esc(un)+'">'+itemCountTxt(un)+'</span>' : i.qty>1 ? '<span class="qty">×'+esc(i.qty)+'</span>' : '')
      + (i.uses ? ' <span class="small muted">{{gear.panel.uses used='+esc(itemUsesLeft(i))+' max='+esc(i.uses.max)+'}}</span>' : '');
    // (a plain count with nothing else for the line stays beside the name: "Torch ×10" keeps one line)
    const two = !!(sec || i.uses), sub = two ? '<span class="gsub"><span class="gcnt">'+cnt+'</span>'+(sec ? '<span class="gsec">'+sec+'</span>' : '')+'</span>' : '';
    return '<div class="item gr'+(i.added?' added':'')+(gearIsFav(i)?' fav':'')+'" data-gk="'+gearKey(i)+'"><span class="n"><span class="gtl">'+gearGrip(i)+'<span class="iemo" aria-hidden="true">'+itemEmo(i)+'</span>'+(gearGift(i) ? itemName(i.name).replace('class="term iname', 'class="term iname gift').replace('<b class="iname', '<b class="iname gift') : itemName(i.name))+(two || !cnt ? '' : ' '+cnt)+'</span>'
    // the row's chips on their own line under the name (Menno, 2 Dec, H11-7: so the buttons fit beside the name)
    + (chips && !chipsIn && !at ? '<span class="chipline">' + chips + '</span>' : '')
    + (i.added ? '<span class="addline">'+(i.dm ? '<span class="chip gfrom">{{gear.gift.fromDm}}</span> ' : i.from ? '<span class="chip gfrom">{{gear.gift.from name='+esc(i.from)+'}}</span> ' : '')+'<span class="chip addtag" title="{{attr:gear.panel.addedInThisApp}}">{{gear.panel.notInDndBeyond}}</span></span>' : '')
    + '</span>'
    + (at ? '<span class="atline chipline">'+chips+at+'</span>' : '')   // (the full row's width, so the link fits beside its chip)
    + (acts ? '<span class="gearctl">'+acts+'</span>' : '')
    + sub
    + (i.added ? addedCtl(i, VIEW ? (giftCanAsk(i) ? gearEdit(i) : '') : gearEdit(i)) : '') + (VIEW ? (giftCanAsk(i) ? giftAskMenu(i) : '') : gearMenu(i, g))
    // (its own line under the name and the buttons, so a short name keeps its buttons beside it; app.css "gear rows")
    + (u ? useFold(un, u.text, chipsIn ? chips : '') : blurb ? useFold('i' + gearKey(i), blurb, chipsIn ? chips : '') : '')
    + (i.dm && i.more && !GIFT_TEXT.has(String(i.id)) && window.SHEET.dmGiftText ? '<p class="gmore"><button type="button" class="btn small" data-act="gift" data-g="more" data-id="'+esc(String(i.id))+'" aria-label="{{attr:gear.gift.readMoreName name='+esc(i.name)+'}}">{{gear.gift.readMore}}</button></p>' : '')
    + (i.added ? '' : fxFold(i))+'</div>';   // (its effects, #627; not on items added in this app: no D&D Beyond id)
  };
  // an item in this card equipped or unequipped here: the short note that this is the tracker only (the drops have
  // theirs in the fold)
  const eqNote = list => list.some(i => !i.added && 'eq' in (GEAR[String(i.id)] || {})) ? '<p class="small muted gearnote">{{gear.drop.trackerOnly}}</p>' : '';
  // Containers (AppTester-03 check, 8 Nov): every bag, pack or box in the inventory (isContainer) is a row like any
  // item, with a fold-out under it listing what D&D Beyond keeps inside it (cont = the container's inventory id) and
  // an "Inside: … of … kg" line, plus a warning near or over what it holds (contFold). A container inside another
  // folds out inside that one's list (at most 4 deep). Items whose container isn't in the inventory (older saved
  // sheets, a container dropped here) stay loose in the card, as before.
  const boxes = inv.filter(i => i.isContainer), isBox = id => id != null && boxes.some(b => String(b.id) === String(id));
  // (each item is drawn once: done. A container more than 4 deep, or in a loop of containers inside each other (a
  // hand-edited sheet), and whatever it holds then show as top-level rows instead of vanishing; review L3, 8 Nov)
  const done = new Set();
  const boxRow = (b, depth) => { done.add(b); const inner = gearSort(contents(b).filter(i => !done.has(i) && (!i.isContainer || depth < 4)), 'p:' + b.id);
    inner.forEach(i => { if (!i.isContainer) done.add(i); });
    return row(b) + contFold(b, inner.map(i => i.isContainer ? (done.has(i) ? '' : boxRow(i, depth + 1)) : row(i)).join('')); };
  const topBoxes = boxes.filter(b => !isBox(b.cont)), loose = pack.filter(i => !isBox(i.cont) && !i.isContainer);
  // Each top-level bag or pack is a card of its own, titled with its name (H13-6, Menno 8 Dec: "Make it clearer what's
  // in the backpack … just have the backpack be its own section"): its row, then what's inside, right after the arrows
  // card. A quiver gets one only when D&D Beyond keeps something inside it (else it would repeat the arrows card's
  // title): an empty one is a row in the last card. Loose packed items (a sheet saved before containers, or one whose
  // container is gone) go under the first bag's contents, or in a Backpack card when there's no bag.
  const quiver = b => /\bquiver\b/i.test(b.name);
  const tops = gearSort(topBoxes, 'p'), cards = tops.filter(b => !quiver(b) || contents(b).length), spare = tops.filter(b => !cards.includes(b));
  let extra = gearSort(loose, 'p').map(row).join('') + spare.map(b => boxRow(b, 1)).join('');
  // (the loose ones keep their own list, "p", so they still drag into an order: gearSort / gearReorder)
  const boxCard = (b, k) => '<section class="card packcard"><h2><span class="emo" aria-hidden="true">'+(quiver(b) ? '🏹' : '🎒')+'</span>'+esc(b.name)+'</h2><div class="items">'+boxRow(b, 1)+'</div>'
    + (k === 0 && extra ? '<div class="items" data-gl="p">'+extra+'</div>' : '')+eqNote([b].concat(contents(b)))+'</section>';
  const bagCards = cards.map(boxCard).join('');
  let packHtml = cards.length ? '' : extra;
  for (let b; (b = boxes.find(x => !done.has(x))); ) packHtml += boxRow(b, 1);
  packHtml += pack.filter(i => !i.isContainer && !done.has(i) && !loose.includes(i)).map(row).join('');
  // carrying first by default, Key items right under New gear (Menno, 2 Dec, H11-3; first since 25 Nov before that);
  // like every titled card they can be moved with ↕ Sections → Reorder
  const giftCard = (gifts.length ? '<section class="card gearfavs gearcustom"><h2><span class="emo" aria-hidden="true">🔑</span>{{gear.panel.keyItems}}</h2><div class="items" data-gl="c">'+gearSort(gifts, 'c').map(row).join('')+'</div></section>' : '');
  return side + giftCards() + '<section class="card carrycard"><h2><span class="emo" aria-hidden="true">⚖️</span>{{gear.panel.carryingCapacity}}</h2>'+carryHTML()+'</section>'
    + '<section class="card" id="coinbox"></section>'
    + (CAN_ADD() ? '<section class="card addcard"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🛒</span>{{gear.panel.newGear}}</h2><span class="addbtns"><button class="btn" data-act="foundloot">{{gear.panel.foundSomething}}</button><button class="btn primary" data-act="additem">{{gear.panel.addItem}}</button></span></div>'
      + '<p class="small muted" style="margin:0">'+(ADDED.length ? (ADDED.length===1 ? '{{gear.panel.addedOne n='+ADDED.length+'}}' : '{{gear.panel.addedMany n='+ADDED.length+'}}')+' <span class="chip addtag">{{gear.panel.notInDndBeyond}}</span>{{gear.panel.addedThen}}' : '{{gear.panel.pickedSomethingUpAdd}}')+'</p></section>' : '')
    + giftCard
    + (favs.length ? '<section class="card gearfavs gearpins"><h2><span class="emo" aria-hidden="true">⭐</span>{{gear.panel.favourites}}</h2><div class="items" data-gl="f">'+favs.map(row).join('')+'</div></section>' : '')
    // Weapons and Armour each have a card (Menno, 2 Dec, H11-5); Armour only when there's some
    + '<section class="card"><h2><span class="emo" aria-hidden="true">⚔️</span>{{gear.panel.weapons}}</h2><div class="items" data-gl="w">'+gearSort(weapons, 'w').map(row).join('')+'</div>'+eqNote(weapons)+'</section>'
    + (armour.length ? '<section class="card"><h2><span class="emo" aria-hidden="true">🛡️</span>{{gear.panel.armour}}</h2><div class="items" data-gl="a">'+gearSort(armour, 'a').map(row).join('')+'</div>'+eqNote(armour)+'</section>' : '')
    + (HAS_ARROWS ? '<section class="card" id="ammobox"></section>' : '')
    + bagCards
    + (packHtml ? '<section class="card"><h2><span class="emo" aria-hidden="true">🎒</span>'+(tops.length ? '{{gear.panel.bagsAndPacks}}' : '{{gear.panel.backpack}}')+'</h2><div class="items" data-gl="p">'+packHtml+'</div>'+eqNote(loose)+'</section>' : '')
    + '<section class="card"><h2><span class="emo" aria-hidden="true">🧰</span>{{gear.panel.kitsToolsAndClothes}}</h2><div class="items" data-gl="k">'+gearSort(other.filter(i=>!i.isContainer && !/Backpack|Quiver/.test(i.name)), 'k').map(row).join('')+'</div>'
    + eqNote(other)
    + '<p class="small muted" style="margin:8px 0 0">{{gear.panel.beingProficientWithA pb='+D.pb+'}}</p>'
    // (also at 0 while anything could be attuned: Attune / End attunement change it, gearAskAt)
    + (attuneCount() || inv.some(i => i.attune) ? '<p class="small muted attline" style="margin:4px 0 0">'+(attuneCount() > 3 ? '{{gear.panel.attunedOver n='+attuneCount()+'}}' : '{{gear.panel.attuned n='+attuneCount()+'}}')+'</p>' : '')
    + '</section>'
    + lostCard()
    + (PACK.gearExtras ? PACK.gearExtras(inv) : '');
}

// ── Item icons (#332) ──────────────────────────────────────────────────────────────────────────────────────
// Each gear row starts with its item's drawing (#331: tools/art/icon_art_items.py through tools/art/icons.py, served
// as /item-icons/): the family's own small SVG in the item's colour (--ia), its magic mark (+1, flame…) and a ring in
// its rarity's colour (--ir) on magic items. Why: a player scanning for "the potion" or "the rope" at the table finds a
// picture faster than a name.
// The row holds an empty placeholder (span.itic, data-itn: the name); paintItemIcons fills the Gear tab's when it is
// shown (showTab §14), so nothing is fetched until the tab opens and then only the index (once) and the families its
// own rows use. An item with no drawing keeps an empty placeholder (display:none), never a broken image.
// D&D Beyond writes some names differently from the list: matched without case, "Lantern, Hooded" also as "Hooded
// Lantern", and "Leather" as "Leather Armor".
let ITIC = null, ITIC_WAIT = null;
const itemIcHolder = (n, k = rarOf(n)) => typeof window.withV === 'function' ? '<span class="itic" data-itn="'+esc(n)+'"'+(k ? ' data-rar="'+k+'"' : '')+' aria-hidden="true"></span>' : '';
// Rarity colours (#621, Menno 2 Dec: "dnd beyond has different colors for different power items, copy those colors"):
// an item's D&D Beyond rarity ("Very Rare", "Uncommon (+1)") → its key, for the name's colour (.iname.rar-<key>) and
// its picture's ring (app.css "rarity"). Common, mundane and "Rarity Varies" stay plain, as on D&D Beyond.
const rarKey = r => { const m = /^(very rare|uncommon|rare|legendary|artifact)\b/i.exec(String(r || '').trim()); return m ? m[1].toLowerCase().replace(' ', '-') : ''; };
const rarOf = n => { const i = DATA.inventory.find(x => x.name === n); return i ? rarKey(i.rarity) : ''; };
function itemIconOf(n){
  const e = itemEntryOf(n);
  return e && /^[a-z0-9-]{1,40}$/.test(e[0]) && ITIC.drawn.has(e[0]) ? e : null;
}
// the item's index entry, its small icon drawn or not (the painted token doesn't need the icon: #667, a cart's or a
// saddle's painting showed nowhere while the cart and saddle icons weren't drawn)
function itemEntryOf(n){
  if (!ITIC || !n) return null;
  const k = String(n).trim().toLowerCase(), m = ITIC.by;
  const al = Object.prototype.hasOwnProperty.call(USE_ALIAS, n) ? String(USE_ALIAS[n]).toLowerCase() : '';   // (own keys only: an item called "constructor")
  return m.get(k) || (al && m.get(al)) || m.get(k + ' armor') || m.get(k.replace(/,? ?\+[1-3]$/, '')) || kindIcon(n);
}
// A custom or homebrew item the list doesn't know (#637, Menno 3 Dec: "without one, a default picture for its kind with
// the rarity ring"): its base item's entry when D&D Beyond names one (a homebrew Longsword's type), else its kind's
// family (Heavy Armor → plate armour, Potion → potion…), a bag for anything else. Only those items: a book item with
// no drawing keeps its empty holder, as before.
const KIND_FAM = { potion: 'potion', ring: 'ring', rod: 'rod', scroll: 'scroll', staff: 'staff', wand: 'wand', 'wondrous item': 'amulet',
  weapon: 'sword', ammunition: 'arrows', shield: 'shield', 'heavy armor': 'plate-armor', 'medium armor': 'breastplate', 'light armor': 'leather-armor', armor: 'mail' };
function kindIcon(n){
  const i = DATA.inventory.find(x => x.name === n && gearGift(x)); if (!i) return null;
  const t = String(i.type || '').toLowerCase(), f = String(i.filter || '').toLowerCase();
  const base = t && (ITIC.by.get(t) || ITIC.by.get(t + ' armor')); if (base) return base;
  return [(Object.prototype.hasOwnProperty.call(KIND_FAM, t) && KIND_FAM[t]) || (Object.prototype.hasOwnProperty.call(KIND_FAM, f) && KIND_FAM[f]) || 'bag', '', '', '', ''];
}
// the index, once (paintItemIcons, and an item tooltip's painted token, itemArtOf)
function loadItemIcons(){
  if (typeof window.withV !== 'function') return null;   // (the tests' bare engine)
  if (!ITIC_WAIT) ITIC_WAIT = fetch(window.withV('/item-icons/index.json')).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
    const by = new Map();
    if (j && j.ids && typeof j.ids === 'object' && Array.isArray(j.drawn)) for (const [n, e] of Object.entries(j.ids)) {
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue;
      const k = n.toLowerCase(); if (!by.has(k)) by.set(k, e);
      const c = /^(.+?), (.+)$/.exec(k); if (c && !by.has(c[2] + ' ' + c[1])) by.set(c[2] + ' ' + c[1], e);   // "lantern, hooded" → "hooded lantern"
    }
    ITIC = { v: j && /^[0-9a-f]{1,16}$/.test(j.v) ? j.v : '', drawn: new Set(j && Array.isArray(j.drawn) ? j.drawn : []), by,
      art: j && /^[0-9a-f]{10}$/.test(j.art) ? j.art : '', unpainted: new Set(j && Array.isArray(j.unpainted) ? j.unpainted : []) };
    paintItemIcons();
  });
  return ITIC_WAIT;
}
// #506: the item's painted token for the top of its tooltip (§16 toggleTip): web/item-art/<id>.webp, 256 px, about
// 11 KB, sharp at 64 px on a 3× screen, fetched only when its tooltip opens. Its own painting (index e[4], when a brief
// covers it) or its family's, else none (the family not painted yet). ?v= is the paintings' hash (tools/art/icons.py).
function itemArtOf(n, big){
  const own = itemPicOf(n); if (own) return big ? own.big : own.small;   // (its own picture first, #637)
  const e = itemEntryOf(n); if (!e || !ITIC.art) return '';
  const a = /^[a-z0-9-]{1,40}$/.test(e[4] || '') ? e[4] : /^[a-z0-9-]{1,40}$/.test(e[0]) && !ITIC.unpainted.has(e[0]) ? e[0] : '';
  return a ? '/item-art/' + a + '.webp?v=' + ITIC.art : '';
}
// An item's D&D Beyond description as one plain line for its folded row text (H11-7): marks and headings dropped
// (a weapon or armour starts with its facts, as its tooltip does; D&D Beyond's "Proficiency with a Dagger allows you…"
// boilerplate is left out: it says nothing about the item); feet and pounds become metres and kilograms, as in its
// tooltip (ftText §8b; #792: "a 20-foot radius" stayed in feet on a metric sheet)
function gearBlurb(i){
  const t = flatText(ftText(String(i.text || i.desc || '')).replace(/<[^>]*>/g, ' ').replace(/\*\*|^#+\s*|\n#+\s*/g, ' ')), plain = /^Proficiency with an? /.test(t) ? '' : t;
  if (i.filter !== 'Weapon' && i.filter !== 'Armor') return plain.slice(0, 600);
  const facts = itemFactList(i, !!ARMOR_TXT[i.armorType] && (i.filter === 'Armor' || !!i.ac)).join(', ');
  return [facts, plain].filter(Boolean).join('. ').slice(0, 600);
}
// root: where to fill the empty holders (the open tab's panel by default; the ➕ Add item list passes its own).
// An item with a painting (#621, Menno 2 Dec: "Add these images to all items … let me click the image to see the higher
// resolution version") shows it in the row as a button that opens it big (openItemArt); without one, its drawing.
function paintItemIcons(root){
  if (typeof window.withV !== 'function') return;
  // (the rows have no holders since H13-1, but their tooltips' tokens need the index and the own pictures: fetched as
  // soon as a tab with items shows, so the first tooltip already has its painting)
  if (!root) { if (!ITIC) loadItemIcons(); if (!IPIC || Date.now() - IPIC.at > IPIC_AGE) loadItemPics(); }
  const holders = (root || document.querySelector('.panel.on') || document).querySelectorAll('.itic[data-itn]:empty'); if (!holders.length) return;
  if (!ITIC) { loadItemIcons(); return; }
  if (!IPIC || Date.now() - IPIC.at > IPIC_AGE) loadItemPics();   // (the own pictures come after: the kind's shows meanwhile)
  const hex = c => /^#[0-9A-Fa-f]{6}$/.test(c || '') ? c : '';
  holders.forEach(h => {
    const n = h.dataset.itn, e = itemIconOf(n); h.removeAttribute('data-itn'); if (!e) return;
    const k = h.dataset.rar || '', ring = !k && hex(e[3]), art = itemArtOf(n);   // (the ring: its own rarity first, else the list's)
    if (k || ring) { h.style.setProperty('--ir', k ? 'var(--rr-' + k + ')' : ring); h.classList.add('ring'); }
    if (art) {
      h.classList.add('art'); h.innerHTML = '<img src="'+esc(art)+'" alt="" width="30" height="30" loading="lazy" decoding="async">';
      if (root) return;   // (in a list that is itself a button: the picture only)
      // a real button, so the keyboard and screen readers reach it (the holder was aria-hidden: only a drawing)
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = h.className; btn.style.cssText = h.style.cssText;
      btn.dataset.zoom = n; btn.setAttribute('aria-label', '{{plain:gear.panel.showPicture name='+n+'}}'); btn.innerHTML = h.innerHTML; h.replaceWith(btn);
      return;
    }
    const q = '?v=' + ITIC.v, mark = /^[a-z0-9-]{1,30}$/.test(e[2] || '') ? e[2] : '';
    if (hex(e[1])) h.style.setProperty('--ia', e[1]);
    h.innerHTML = '<svg viewBox="0 0 48 48"><use href="/item-icons/'+esc(e[0])+'.svg'+q+'#m"></use>'+(mark ? '<use href="/item-icons/marks.svg'+q+'#k-'+mark+'"></use>' : '')+'</svg>';
  });
}
// ── Own pictures for custom and homebrew items (#637, #621 part 3; server/item_image.go) ──────────────────────
// A DM (or seated co-DM) of a table the character sits at hangs one for a homebrew item, shared by everyone there who
// carries it; the player hangs one for their own custom item. key: the server's name for the item ("d<defId>",
// "custom-<n>"). IPIC: what the server answered, {at, by: key → {small, big}, dm}, asked once the Gear tab paints
// (paintItemIcons), and again when its file token is getting old (about 3 minutes; then the rows are drawn again).
// Nothing for a sheet without such items, a signed-out visitor or the tests' bare engine (no SHEET.itemPics).
// A DM's library item given as a gift (#766) carries its picture's key in pic ("h<item id>"); only DM Tools › Items
// changes it, so its window has no Hang a picture.
const itemPicKey = i => !i ? '' : i.custom ? String(i.id) : i.hb && i.defId != null ? 'd' + i.defId : typeof i.pic === 'string' && /^h[a-z0-9]{15}$/.test(i.pic) ? i.pic : '';
const IPIC_AGE = 120000;
let IPIC = null, IPIC_WAIT = null;
const itemPicItem = n => DATA.inventory.find(x => x.name === n && itemPicKey(x));
const itemPicOf = n => { const i = IPIC && itemPicItem(n); return (i && IPIC.by.get(itemPicKey(i))) || null; };
function loadItemPics(){
  const sh = window.SHEET;
  if (IPIC_WAIT || !sh || typeof sh.itemPics !== 'function' || !DATA.inventory.some(itemPicKey)) return IPIC_WAIT;
  const had = IPIC && IPIC.by.size;
  IPIC_WAIT = Promise.all([sh.itemPics().catch(() => null), sh.itemPicDm ? sh.itemPicDm() : false]).then(([l, dm]) => {
    IPIC_WAIT = null; if (!l) { if (!IPIC) IPIC = { at: Date.now(), by: new Map(), dm }; return; }
    const by = new Map(); for (const x of l) if (!by.has(x.item)) by.set(x.item, x);   // (newest first: a character at two tables shows the newer)
    IPIC = { at: Date.now(), by, dm };
    if (by.size || had) { const y = window.scrollY; render(); window.scrollTo(0, y); }
  });
  return IPIC_WAIT;
}
// may this account hang or take down this item's picture? (the server checks again; this only shows the buttons)
function itemPicMay(i){
  const sh = window.SHEET; if (!i || !IPIC || !sh || !sh.setItemPic || sh.copy || sh.trial) return false;
  return i.custom ? !VIEW : !i.dm && !!IPIC.dm;
}

// The big picture (#621): an item's painting at its full size (256 px, all there is) in a window with its name; tap
// anywhere, ✕ or Escape closes it, focus goes back to the row. No rarity ring here (Menno, 16 Dec): the name keeps its
// rarity colour and a small rarity tag sits under it. A short fade, as every window (DESIGN.md §4).
// A custom or homebrew item's window (#637) also has, for who may change it, Hang a picture (or Hang a new one) and
// Take it down (asks first, in place), with a line on who sees it; taps on them don't close the window.
function openItemArt(n, fresh){
  // (its own picture's file token older than IPIC_AGE: a new list first, or a big picture never loaded comes up blank;
  // review nit 2. Once: a list that can't be had opens with what there is.)
  if (!fresh && IPIC && Date.now() - IPIC.at > IPIC_AGE && itemPicOf(n)) { const w = loadItemPics(); if (w) return w.then(() => openItemArt(n, true)); }
  const src = itemArtOf(n, true); if (!src || document.querySelector('.modal.artzoom')) return;
  const wrap = document.createElement('div'); wrap.className = 'modal artzoom'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', n);
  const k = rarOf(n);
  const it = itemPicItem(n), may = itemPicMay(it), key = itemPicKey(it);
  wrap.innerHTML = '<figure class="mbox zoombox"><button type="button" class="x2" data-i="close" aria-label="{{attr:gear.panel.closePicture}}">×</button>'
    + '<img src="'+esc(src)+'" alt="" width="256" height="256"><figcaption'+(k ? ' class="rar-'+k+'"' : '')+'>'+esc(n)+'</figcaption>'+(k ? '<p class="zoomrar">'+k.replace('-', ' ')+'</p>' : '')
    + (may ? '<div class="zoomctl"></div>' : '') + '</figure>';
  const close = () => { release(); wrap.remove(); };
  const release = modalKeys(wrap, close);
  wrap.addEventListener('click', close);
  if (may) {
    const ctl = wrap.querySelector('.zoomctl'), st = { ask: false, busy: false, msg: '', bad: false };
    const paint = () => {
      const has = IPIC.by.has(key), b = st.busy ? ' disabled aria-busy="true"' : '';
      ctl.innerHTML = '<p class="small muted">'+(it.custom ? '{{gear.panel.picHelpOwn}}' : '{{gear.panel.picHelpHb}}')+'</p>'
        + '<input type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="{{attr:gear.panel.picChoose name='+esc(n)+'}}">'
        + (st.ask ? '<p class="small" id="zpicq">{{gear.panel.picRemoveSure}}</p><div class="mbtns" role="group" aria-labelledby="zpicq">'
            + '<button type="button" class="btn" data-zp="no">{{gear.panel.picCancel}}</button><button type="button" class="btn danger solid" data-zp="yes"'+b+'>{{gear.panel.picRemove}}</button></div>'
          : '<div class="mbtns">'+(has ? '<button type="button" class="btn" data-zp="del"'+b+'>{{gear.panel.picRemove}}</button>' : '')
            + '<button type="button" class="btn primary" data-zp="up"'+b+'>'+(has ? '{{gear.panel.picReplace}}' : '{{gear.panel.picHang}}')+'</button></div>')
        + (st.msg ? '<p class="small zpicmsg'+(st.bad ? ' bad' : '')+'" role="status">'+esc(st.msg)+'</p>' : '');
    };
    const focus = s => { const x = ctl.querySelector(s); if (x) x.focus({ preventScroll: true }); };
    // after a change: the server's list again (new file token), this window's picture and the rows drawn again
    const done = async msg => {
      IPIC = null; await loadItemPics(); st.busy = false; st.msg = msg;
      const img = wrap.querySelector('img'), now = itemArtOf(n, true); if (img && now) img.src = now;
      paint(); focus('[data-zp="up"]');
    };
    const fail = e => { st.busy = false; st.bad = true; st.msg = (e && e.status && e.message) || '{{plain:gear.panel.picFailed}}'; paint(); focus('[data-zp="up"]'); };
    // (stopped here: a tap that redraws the buttons would otherwise reach the window as a tap outside them, and close it)
    ctl.addEventListener('click', e => {
      e.stopPropagation(); const z = e.target.closest('[data-zp]'); if (!z || z.disabled) return;
      st.msg = ''; st.bad = false;
      if (z.dataset.zp === 'up') { const f = ctl.querySelector('input[type=file]'); f.value = ''; f.click(); return; }
      if (z.dataset.zp === 'del') { st.ask = true; paint(); return focus('[data-zp="no"]'); }
      if (z.dataset.zp === 'no') { st.ask = false; paint(); return focus('[data-zp="del"]'); }
      st.ask = false; st.busy = true; paint();
      window.SHEET.dropItemPic(key).then(() => done('{{plain:gear.panel.picGone}}'), fail);
    });
    ctl.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      st.busy = true; st.msg = '{{plain:gear.panel.picBusy}}'; paint();
      window.SHEET.setItemPic(key, f).then(() => done('{{plain:gear.panel.picDone}}'), fail);
    });
    paint();
  }
  document.body.appendChild(wrap); wrap.querySelector('[data-i="close"]').focus({ preventScroll: true });
}
if (typeof document !== 'undefined') document.addEventListener('click', e => { const z = e.target.closest && e.target.closest('button[data-zoom]'); if (z) openItemArt(z.dataset.zoom); });

// ── Item effects you turn on yourself (#627) ─────────────────────────────────────────────────────────────────
// Menno, 3 Dec: "let a player add effects to an item themselves (AC, ability floors, other bonuses), because D&D Beyond
// doesn't apply them" (his homebrew Harkon's Bite has no modifiers). Two kinds, both kept in S.ifx (§3, synced, kept
// by a sync): an item listed in src/effects/items.json (ITEM_FX, built in) brings its own (Harkon's Bite: +1 checks
// and saves, a were-form's Strength floor, +1 AC while the form is on), switched on by picking; and any item can take
// the player's own +N (AC, saves, checks or one ability score). They become modifiers in D&D Beyond's own shape
// (DATA.fxMods, §2 mergeAdded) that derive() (§1) reads with the sheet's, so every roll, tile and the Stats tab follow,
// and like any item's only while the item is equipped (and attuned when it needs it). When D&D Beyond already applies
// modifiers for the item (the DM fixed it there), the list's effects stay off, so nothing counts twice; the player's
// own still apply.
// (function declarations, not consts: §2 mergeAdded calls itemFxMods while the page loads, before this file's consts exist)
function fxKey(n){ return String(n || '').replace(/[’‘]/g, "'").trim().toLowerCase(); }
function fxDef(n){ return typeof ITEM_FX === 'undefined' ? null : (ITEM_FX.items || []).find(x => fxKey(x.match) === fxKey(n)) || null; }
// what a custom effect adds to, in D&D Beyond's words (a function: itemFxMods runs while the page loads; review, 3 Dec)
function fxSub(t){ return { ac: 'armor-class', saves: 'saving-throws', checks: 'ability-checks', str: 'strength-score', dex: 'dexterity-score', con: 'constitution-score', int: 'intelligence-score', wis: 'wisdom-score', cha: 'charisma-score' }[t]; }
// (S doesn't exist yet while §2 first builds DATA; then this device's saved effects, once §3 has read them)
function fxIfx(){ try { return (S && S.ifx) || {}; } catch (_) { try { return IFX0.ifx; } catch (_) { return {}; } } }
function fxDdb(i, mods = DATA.mods){ return (mods || []).some(m => m.src === 'item' && m.comp === i.defId); }
function itemFxMods(inv = DATA.inventory, ifx = fxIfx(), mods = DATA.mods){
  const out = [], seen = new Set(), was = [];
  (inv || []).forEach(i => {
    const k = i.defId != null ? String(i.defId) : '', e = k && !seen.has(k) && ifx[k]; if (!e) return; seen.add(k);   // (two of one item: once)
    was.push([k, e.on ? 1 : 0, e.o || '', e.f ? 1 : 0, e.c || []]);
    const add = (l, why) => (l || []).forEach(([type, sub, v]) => out.push({ type, sub, value: v, fixed: v, src: 'item', comp: i.defId, fx: why }));
    const def = fxDef(i.name), o = def && e.o && (def.options || []).find(x => x.id === e.o);
    if (def && (e.on || o) && !fxDdb(i, mods)) { add(def.always, 'list'); if (o) { add(o.mods, 'list'); if (e.f) add(o.form, 'form'); } }
    (e.c || []).forEach(([t, n]) => add([['bonus', fxSub(t), n]], 'own'));
  });
  // what the switches were (#646): a form with no modifiers (Rat form), two options with the same floor or an item D&D
  // Beyond already applies change no modifier, yet the Gear fold and the Conditions switch must follow. Kept on the
  // array (DATA.fxMods, §2 mergeAdded) as a property JSON leaves out: memory only, never saved, never read by derive().
  // (fixed fields in inventory order, not canon(): §3's consts don't exist yet when §2 first calls this)
  out.ifx = JSON.stringify(was);
  return out;
}
// do the effects in S.ifx differ from the ones the sheet was worked out with? (a change on another device, §17 / §21)
function fxMoved(){ const m = itemFxMods(), d = DATA.fxMods || []; return JSON.stringify(m) !== JSON.stringify(d) || m.ifx !== d.ifx; }   // (a function: §3 asks while the page loads)
// one modifier in plain words ("+1 to saving throws", "Strength at least 15")
function fxWords([type, sub, v]){
  const ab = ABIL.find(a => ABIL_SLUG[a] + '-score' === sub), name = ab ? ABIL_NAME[ab] : '';
  if (type === 'set-min' && name) return '{{plain:gear.fx.atLeast ability='+name+' n='+v+'}}';
  if (type !== 'bonus') return '';
  if (sub === 'armor-class') return '{{plain:gear.fx.ac n='+sgn(v)+'}}';
  if (sub === 'saving-throws') return '{{plain:gear.fx.saves n='+sgn(v)+'}}';
  if (sub === 'ability-checks') return '{{plain:gear.fx.checks n='+sgn(v)+'}}';
  return name ? '{{plain:gear.fx.score ability='+name+' n='+sgn(v)+'}}' : '';
}
// the item's chosen option with a beast form, if any: [item, def, option] (the Conditions drawer's switch, §12b)
const fxForms = () => (DATA.inventory || []).filter((i, n, a) => i.defId != null && a.findIndex(x => x.defId === i.defId) === n).map(i => {
  const e = fxIfx()[String(i.defId)], def = e && e.o && fxDef(i.name), o = def && (def.options || []).find(x => x.id === e.o);
  return o && o.formName ? [i, def, o, !!e.f] : null; }).filter(Boolean);
// The effects fold under a Gear row: for an item in the list, a picked one, or one the tooltip's ✨ Effects opened.
// Open or shut is remembered for this visit (FX_OPEN, by definition id). Controls only on the owner's own sheet.
const FX_OPEN = new Set();
function fxFold(i){
  const k = i.defId != null ? String(i.defId) : ''; if (!/^\d{1,12}$/.test(k)) return '';   // (digits only, as keepIfx: R4)
  const e = fxIfx()[k] || {}, def = fxDef(i.name); if (!def && !e.c && !FX_OPEN.has(k)) return '';
  const o = def && e.o && (def.options || []).find(x => x.id === e.o), on = !!(def && (e.on || o)), ddb = def && fxDdb(i);
  const ctl = !VIEW, lines = [], own = [], notes = [];
  if (def && on && !ddb) { (def.always || []).concat(o ? o.mods || [] : []).forEach(m => lines.push(fxWords(m)));
    if (o) (o.form || []).forEach(m => lines.push('{{plain:gear.fx.inForm form='+o.formName+' what='+fxWords(m)+'}}'));
    if (o) notes.push(...(o.notes || [])); if (o && e.f) notes.push(...(def.formNotes || [])); }
  (e.c || []).forEach(([t, n], x) => own.push(fxWords(['bonus', fxSub(t), n]) + (ctl ? ' <button type="button" class="x2 fxdel" data-act="ifxdel" data-k="'+k+'" data-x="'+x+'" aria-label="{{attr:gear.fx.remove}}">×</button>' : '')));
  const state = o ? o.name + (e.f ? ', ' + o.formName : '') : on ? '{{plain:gear.fx.on}}' : (e.c || []).length ? '{{plain:gear.fx.own}}' : '{{plain:gear.fx.off}}';
  const pick = def && def.options ? '<div class="fxpick" role="group" aria-label="'+esc(def.pick || '')+'"><span class="eyebrow">'+esc(def.pick || '')+'</span>'
      + def.options.map(x => '<button type="button" class="chip toggle'+(o === x ? ' on' : '')+'" data-act="ifxopt" data-k="'+k+'" data-o="'+esc(x.id)+'" aria-pressed="'+(o === x)+'"'+(ctl ? '' : ' disabled')+'>'+esc(x.name)+'</button>').join('')
      + (o && ctl ? '<button type="button" class="chip toggle" data-act="ifxopt" data-k="'+k+'" data-o="">{{gear.fx.none}}</button>' : '') + '</div>'
    : def && ctl ? '<p><button type="button" class="btn small" data-act="ifxon" data-k="'+k+'" aria-pressed="'+on+'">'+(on ? '{{gear.fx.turnOff}}' : '{{gear.fx.turnOn}}')+'</button></p>' : '';
  // the picked option's own panel, under the chips (Menno, 31 Dec: "doesn't feel like a submenu"): its name, the form's switch on
  // the right, what it gives
  const form = o && o.formName && ctl ? '<button type="button" class="btn'+(e.f ? ' on' : ' primary')+'" data-act="ifxform" data-k="'+k+'" aria-pressed="'+!!e.f+'">'+(e.f ? '{{gear.fx.formOff form='+esc(o.formName)+'}}' : '{{gear.fx.formOn form='+esc(o.formName)+'}}')+'</button>' : '', also = form ? '<p class="small muted">{{gear.fx.alsoInConditions}}</p>' : '';
  const list = l => l.length ? '<ul class="fxlist">'+l.map(l => '<li>'+l.replace(/^([^<]*)/, m => esc(m))+'</li>').join('')+'</ul>' : '';
  const gives = (ddb ? '<p class="small muted">{{gear.fx.ddbHasThem}}</p>' : '') + list(lines)
    + (notes.length ? '<ul class="fxnotes small">'+notes.map(n => '<li>'+esc(n)+'</li>').join('')+'</ul>' : '');
  const add = ctl && (e.c || []).length < IFX_MAX.c ? '<div class="fxadd"><select class="fxt" aria-label="{{attr:gear.fx.addTo}}">'+IFX_T.map(t => '<option value="'+t+'">'+FX_T_NAME[t]+'</option>').join('')+'</select>'
    + '<select class="fxn" aria-label="{{attr:gear.fx.howMuch}}">'+[1, 2, 3, 4, 5, -1, -2, -3, -4, -5].map(n => '<option value="'+n+'">'+sgn(n)+'</option>').join('')+'</select>'
    + '<button type="button" class="btn small primary" data-act="ifxadd" data-k="'+k+'">{{gear.fx.add}}</button></div>' : '';
  const use = i.equipped && (!i.attune || i.attuned) ? '' : '<p class="small muted">{{gear.fx.onlyInUse}}</p>';
  return '<details class="ifx" data-fx="'+k+'"'+(FX_OPEN.has(k) ? ' open' : '')+'><summary><span class="fxs">{{gear.fx.effects}}</span> <span class="small muted">'+esc(state)+'</span><span class="chev" aria-hidden="true"></span></summary>'
    + pick + (o ? '<div class="fxsub"><div class="fxform"><b>'+esc(o.name)+'</b>'+form+'</div>' + also + gives + '</div>' : gives)
    + use + (ctl || own.length ? '<p class="eyebrow fxownh">{{gear.fx.yourOwn}}</p>' : '') + list(own) + (ctl ? add : '') + '</details>';
}
const FX_T_NAME = { ac: '{{plain:gear.fx.tAc}}', saves: '{{plain:gear.fx.tSaves}}', checks: '{{plain:gear.fx.tChecks}}', str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
if (typeof document !== 'undefined') document.addEventListener('toggle', e => { const t = e.target; if (t && t.classList && t.classList.contains('ifx')) { if (t.open) FX_OPEN.add(t.dataset.fx); else FX_OPEN.delete(t.dataset.fx); } }, true);
// one item's effects changed (k: its definition id; fn changes a copy of its entry): saved, the numbers worked out again
function ifxSet(k, fn){
  if (VIEW || !/^\d{1,12}$/.test(k)) return;
  const e = Object.assign({}, (S.ifx || {})[k]); fn(e);
  const c = keepIfxEntry(e), m = Object.assign({}, S.ifx); if (c) m[k] = c; else delete m[k]; S.ifx = m;
  const box = $('#hpedit'), cond = drawerKind === 'cond' && box && !box.hidden;
  save(); FX_OPEN.add(k); addedChanged();
  // the Conditions drawer it was switched from (the page was drawn again): open again, focus back on the switch
  if (cond) { const b2 = $('#hpedit'); if (b2 && b2.hidden) openDrawer('cond'); else condPaint(); refocus('.condm [data-act="ifxform"][data-k="'+k+'"]', b2); }
}
// the buttons (§20): pick an option (again: none), effects on/off, a form on/off, add or remove your own
function ifxAct(act, ds, el){
  const k = ds.k;
  if (act === 'ifxopt') return ifxSet(k, e => { if (!ds.o || e.o === ds.o) { delete e.o; delete e.f; delete e.on; } else { e.o = ds.o; e.on = 1; delete e.f; } });
  if (act === 'ifxon') return ifxSet(k, e => { if (e.on) delete e.on; else e.on = 1; });
  if (act === 'ifxform') return ifxSet(k, e => { if (e.f) delete e.f; else e.f = 1; });
  if (act === 'ifxdel') return ifxSet(k, e => { e.c = (e.c || []).filter((x, n) => n !== +ds.x); });
  if (act === 'ifxadd') { const box = el.closest('.fxadd'), t = box && box.querySelector('.fxt').value, n = box && +box.querySelector('.fxn').value;
    return ifxSet(k, e => { e.c = (e.c || []).concat([[t, n]]); }); }
  if (act === 'ifxshow') { if (!/^\d{1,12}$/.test(k || '')) return; FX_OPEN.add(k); closeTip('now'); render(); showTab('gear');
    const f = document.querySelector('[data-panel="gear"] details.ifx[data-fx="'+k+'"]'); if (f) { f.scrollIntoView({ block: 'center' }); const s2 = f.querySelector('summary'); if (s2) s2.focus({ preventScroll: true }); } }
}

// ── Item tooltips ──────────────────────────────────────────────────────────────────────────────────────────
// Every item on the Gear tab (Menno, 4 Nov: "Infernal Puzzle Box of Endless Snackage" too) opens a glossary bubble
// (§16 toggleTip: keyboard, ✕, Escape, tap outside) with its kind, rarity and attunement on top, a line of facts
// (damage, range, properties, AC, stealth, weight in kg) and the item's own D&D Beyond description (DATA desc, kept as
// plain text by compact() since v5, cut at 1,400 characters with a pointer to D&D Beyond for the rest). A sheet saved
// before v5 has no descriptions yet: its bubbles show the facts and say a sync brings the text. Items added in this
// app show their SRD text. The footer adds what the sheet already does for that term: "You have ×n" with its use
// button (invBlock) and an item's charges counter (useBlock).
// the item's name as a tappable term (plain bold text if the glossary has nothing for it). Only called while the
// page renders, after §16 has built G.
// data-item: open the item's own entry (ITEM_G), not what the glossary says about that name elsewhere (§16 toggleTip)
const itemName = (n, k = rarOf(n)) => { const c = 'iname' + (k ? ' rar-' + k : '');   // (rar-: its rarity colour, #621)
  return ITEM_G.has(n) ? '<button type="button" class="term '+c+'" data-term="'+esc(n)+'" data-item="1">'+esc(n)+'</button>'
    : G[n] ? '<button type="button" class="term '+c+'" data-term="'+esc(n)+'">'+esc(n)+'</button>' : '<b class="'+c+'">'+esc(n)+'</b>'; };
// an item's facts (damage, range, properties, AC, stealth, weight, cost, capacity): the tooltip's line (itemTip) and
// the Gear row's folded line for a weapon or armour (gearBlurb, H11-7). ar: it's armour with an AC to show
function itemFactList(i, ar){
  const m = ftToM, props = (i.props || []).filter(Boolean);
  return [
    i.damage && (i.damage + (i.bonus ? ' +' + i.bonus : '') + (i.dmgType ? ' ' + String(i.dmgType).toLowerCase() : '') + (i.xdmg || []).map(x => ' + ' + x.dice + (x.type ? ' ' + String(x.type).toLowerCase() : '')).join('')),
    i.range > 5 && (i.attackType === 2 || props.some(p => /^Thrown/.test(p))) && m(i.range) + (i.longRange > i.range ? '/' + m(i.longRange) : '') + ' m',
    props.length && props.join(', '),
    ar && i.ac && (i.armorType === 4 ? '{{plain:gear.explain.ac bonus='+(i.ac + (i.bonus || 0))+'}}' : '{{plain:gear.explain.ac2}} ' + (i.ac + (i.bonus || 0)) + (i.armorType === 1 ? ' {{plain:gear.explain.dex}}' : i.armorType === 2 ? ' {{plain:gear.explain.dexMax2}}' : '')),
    i.stealthDis && '{{plain:gear.explain.stealthDisadvantage}}',
    i.weight > 0 && (i.bundle > 1 ? '{{plain:gear.tip.kgPer kg='+lbToKg(i.weight)+' n='+i.bundle+'}}' : '{{plain:gear.explain.kg kg='+lbToKg(i.weight)+'}}'),
    // (a custom item's cost, as the player typed it on D&D Beyond, in gold pieces; a container's capacity)
    i.custom && +i.cost > 0 && '{{plain:gear.tip.cost cost='+(+i.cost)+'}}',
    i.isContainer && +i.cap > 0 && '{{plain:gear.tip.holds kg='+lbToKg(+i.cap)+'}}'
  ].filter(Boolean);
}
// one item's glossary entry: [kind · rarity · attunement, facts line + description] (fmtTip markup, §16)
function itemTip(i){
  const w = i.filter === 'Weapon' && i.type !== 'Ammunition', ar = !!ARMOR_TXT[i.armorType] && (i.filter === 'Armor' || !!i.ac);
  const kind = w ? (i.category === 2 ? '{{plain:gear.tip.martialWeapon}}' : i.category === 1 ? '{{plain:gear.tip.simpleWeapon}}' : '{{plain:gear.tip.weapon}}')
    : ar ? ARMOR_TXT[i.armorType][0]
    // (an item added here has the picker's own kind in type, "gear" or "tool": its filter reads better)
    : i.added ? (i.filter && i.filter !== 'Other Gear' ? i.filter : '{{plain:gear.tip.item}}') : i.custom ? '{{plain:gear.tip.customItem}}' : (i.type || i.filter || '{{plain:gear.tip.item}}');
  const cat = [kind, i.rarity && (i.magic || i.rarity !== 'Common') ? i.rarity : '', i.attune ? (i.attuned ? '{{plain:gear.tip.attuned}}' : '{{plain:gear.tip.needsAttunement}}') : ''].filter(Boolean).join(', ');
  const facts = itemFactList(i, ar);
  // the description: D&D Beyond's (desc), or for an item added here its SRD text (cut at ADD_MAX.text when stored, §2)
  const t = String(i.added ? i.text || '' : i.desc || '').trim(), desc = i.added && t.length >= ADD_MAX.text ? t + ' …' : t;
  const lines = facts.length ? [facts.join(', ')] : [];
  // (table cells " ¦ " read as " · " here; "## x" lines are D&D Beyond's headings, itemText §1, and show as section
  // titles; a line whose bold lost its other half to a cut drops its ** rather than show them)
  // "the rest is on D&D Beyond" only for a text compact() cut: ending in " …" at or near one of its caps (§1 ITEM_DESC;
  // a cut ends at a sentence past half the cap), never for one that just ends that way
  const cut = !i.added && /\s…$/.test(desc) && (desc.length >= ITEM_DESC.max * .5 || (desc.length >= ITEM_DESC.short * .5 && desc.length <= ITEM_DESC.short + 2));
  if (desc) { lines.push(...ftText(desc).split('\n').map(l => l.replace(/ ¦ /g, ', ')).map(l => (l.match(/\*\*/g) || []).length % 2 ? l.replace(/\*\*/g, '') : l)); if (cut) lines.push('{{plain:gear.tip.more}}'); }
  // a sheet saved before v5: its owner is told a sync brings the text; someone viewing a shared sheet can't sync, so
  // they just see the facts (independent review L3, 4 Nov)
  else if (!i.added && !('desc' in i)) { if (!VIEW) lines.push('{{plain:gear.tip.syncForText}}'); }
  else if (!facts.length) lines.push('{{plain:gear.tip.noText}}');
  return [cat, lines.join('\n')];
}
// item names with an entry made here (they are made again when the inventory changes)
const ITEM_TIPS = new Set();
// item name → its own entry, for an item whose name the glossary explains as something else (the Shield spell, the
// Light cantrip, a rule): its name on the Gear tab and in Lost or left behind opens this one (itemName, §16 toggleTip)
const ITEM_G = new Map();
// true when G's entry for name n is about that item itself: the pack's (a pack's own oil, say) or a tool proficiency's
// (Thieves' Tools), so the item's name keeps opening it
const itemAbout = n => G_PACK.has(n) || PROF_KEYS.has(n) || ((D.profs || {}).tools || []).some(x => profKey(x) === profKey(n));
// Add a glossary entry for every item name on the sheet: D&D Beyond's items (dropped ones included, for the Lost or
// left behind card) and those added here. A term the glossary already explains keeps its entry in G, so prose and
// the Spells tab still open the spell; when that entry isn't about the item (a spell, a rule term), the item's own
// goes in ITEM_G for its name on the Gear tab. An item's charges counter's plain entry (§18e resTerm) gives way to the
// item's. Added after linkify's word list is made (§16), so item names never turn into links in other texts.
// Called by §16 once G is built, and by addedChanged().
function itemTips(){
  const all = DDB_INV.concat(DATA.inventory.filter(i => i.added && !DDB_INV.includes(i)));
  ITEM_G.clear();
  [...new Set(all.map(i => i.name).filter(Boolean))].forEach(n => {
    const counter = !G_OWN.has(n) && RES.some(r => r.key === 'i_' + slug(n));
    const list = all.filter(i => i.name === n), i = list.find(x => x.desc) || list.find(x => !x.added) || list[0];
    if (G[n] && !ITEM_TIPS.has(n) && !counter) { if (!itemAbout(n)) ITEM_G.set(n, itemTip(i)); return; }
    G[n] = itemTip(i); ITEM_TIPS.add(n);
  });
}

// ── Dropped and unequipped gear (S.gear, the layer over D&D Beyond's items, §2) ─────────────────────────────
// Each D&D Beyond item on the Gear tab gets Equip / Unequip (when equipping it does something here) and Drop one /
// Drop it. What's gone waits in a folded "Lost or left behind" card with Get it back, so a mistap is never final.
// Everything follows from DATA.inventory (mergeAdded, §2) and derive(): attacks, AC, magic item bonuses, carried
// weight, attunement, item charges. Items added in this app keep their own equip toggle and × (addedCtl, below).
// Equipping matters here for weapons (the Combat tab's attacks), armour and shields (AC, worked out from the items in
// derive()) and magic items (their bonuses count only while equipped). Not for potions, scrolls or ammunition.
const canEquip = i => i.type !== 'Ammunition' && !/Arrow|Bolt|Bullet|Needle/.test(i.name) && (i.filter === 'Weapon' || i.filter === 'Armor' || (!!(i.magic || i.attune) && !/^(Potion|Scroll)$/.test(i.filter || '') && !healPotion(i.name)));
// D&D Beyond's own entry for an id (a string from a data-k attribute), or undefined
const ddbItem = id => DDB_INV.find(x => String(x.id) === String(id));
// can one more of this entry go? Not when a consumable's count is already used up at the table (S.spent)
const canDrop = i => (i.qty||0) > 0 && (!(useKey(i.name) in CONSUMABLE || healPotion(i.name)) || itemLeft(useKey(i.name)) > 0);
// Attune / End attunement, Equip / Unequip and Drop buttons for one gear row, as {at, eq, drop} (all '' on a shared
// sheet, for items added here, and for an entry D&D Beyond lists with none). The row places them (gearPanel): Attune
// on its own line under the name, Drop first in the buttons on the right, Equip / Unequip last. Each asks first
// (gearAsk, gearAskAt). A consumable's Drop carries data-invdrop, so paintInv() disables it once all are used up.
function gearCtl(i){
  const none = {at: '', eq: '', drop: ''};
  if (VIEW || i.added || !ddbItem(i.id) || !((i.qty || 0) > 0)) return none;
  const cons = useKey(i.name) in CONSUMABLE || !!healPotion(i.name);
  const id = esc(String(i.id)), nm = esc(i.name);
  return {
    at: i.attune ? '<button type="button" class="btn small gat" data-act="gearat" data-k="'+id+'" aria-label="'+(i.attuned ? '{{attr:gear.attune.endName name='+nm+'}}' : '{{attr:gear.attune.attuneName name='+nm+'}}')+'">'+(i.attuned ? '{{gear.attune.end}}' : '{{gear.attune.attune}}')+'</button>' : '',
    eq: canEquip(i) ? '<button type="button" class="btn small geq" data-act="geareq" data-k="'+id+'" aria-label="'+(i.equipped ? '{{attr:gear.drop.unequipName name='+nm+'}}' : '{{attr:gear.drop.equipName name='+nm+'}}')+'">'+(i.equipped ? '{{gear.drop.unequip}}' : '{{gear.drop.equip}}')+'</button>' : '',
    drop: '<button type="button" class="btn small gdrop" data-act="geardrop" data-k="'+id+'"'+(cons ? ' data-invdrop="'+esc(useKey(i.name))+'"' : '')+(canDrop(i) ? '' : ' disabled')+' aria-label="'+(i.qty > 1 ? '{{attr:gear.drop.dropOneName name='+nm+'}}' : '{{attr:gear.drop.dropItName name='+nm+'}}')+'">'+(i.qty > 1 ? '{{gear.drop.dropOne}}' : '{{gear.drop.dropIt}}')+'</button>' };
}
// Drop, Equip and Unequip act at once and their toast carries Undo (H13-1, Menno 8 Dec: "add an undo button in the
// confirmation toast … so that unintended actions can be easily undone"; until then each asked first, Menno 4 Nov).
// kind: 'drop' or 'eq'. Get it back under Lost or left behind stays for anything dropped earlier.
function gearAsk(kind, id){
  const i = DATA.inventory.find(x => !x.added && String(x.id) === String(id)); if (!i || VIEW) return;
  return kind === 'drop' ? gearDrop(id) : gearEq(id);
}
// is the Lost or left behind card open (this visit only; a repaint keeps it as it was)
let lostOpen = false;
document.addEventListener('toggle', e => { if (e.target && e.target.classList && e.target.classList.contains('lostcard')) lostOpen = e.target.open; }, true);
// The folded "Lost or left behind" card: every D&D Beyond entry with some dropped, how many, and Get it back (one at a
// time), then what was given to party members ("Given to Pip", #801: giftGiven). '' when nothing is gone. A shared
// sheet shows the list without buttons.
function lostCard(){
  const gone = DDB_INV.filter(i => (GEAR[String(i.id)] || {}).lost), given = giftGiven();
  if (!gone.length && !given.length) return '';
  const n = gone.reduce((a, i) => a + GEAR[String(i.id)].lost, 0) + given.reduce((a, r) => a + r.left, 0);
  // (the title is a span styled like the cards' headings: a heading inside the summary button isn't announced as one)
  return '<details class="card lostcard"'+(lostOpen ? ' open' : '')+'><summary><span class="lostt"><span class="emo" aria-hidden="true">🕳️</span>{{gear.drop.lostTitle}}</span><span class="chip brass">'+n+'</span><span class="chev" aria-hidden="true"></span></summary>'
    + (gone.length ? '<p class="small muted gearnote">{{gear.drop.trackerOnly}}</p>' : '') + '<div class="items">'
    + gone.map(i => { const k = GEAR[String(i.id)].lost, nm = esc(i.name);
      return '<div class="item"><span class="n">'+itemName(i.name)+' <span class="qty">×'+k+'</span></span>'
        + (VIEW ? '' : '<button type="button" class="btn primary gback" data-act="gearback" data-k="'+esc(String(i.id))+'" aria-label="{{attr:gear.drop.getBackName name='+nm+'}}">'+(k > 1 ? '{{gear.drop.getOneBack}}' : '{{gear.drop.getItBack}}')+'</button>')+'</div>'; }).join('')
    + given.map(r => { const who = esc(giftWho(r.to)), wait = r.state === 'pending';
      return '<div class="item gifted"><span class="n"><b class="iname">'+esc(r.item.name)+'</b> <span class="qty">×'+r.left+'</span><span class="use">'+(wait ? '{{gear.gift.waiting name='+who+'}}' : '{{gear.gift.givenTo name='+who+'}}')+'</span></span>'
        + (wait && !VIEW ? '<button type="button" class="btn gback" data-act="gift" data-g="cancel" data-id="'+esc(r.id)+'" aria-label="{{attr:gear.gift.withdrawName item='+esc(r.item.name)+' name='+who+'}}">{{gear.gift.withdraw}}</button>' : '')+'</div>'; }).join('')
    + '</div></details>';
}
// ── Gifts between party members (#801; spec: project doc claude/give-items-spec.md) ─────────────────────────────
// Menno, 9 Dec: "give items to party members … steal items and give them to my party members". The server keeps the
// gift rows (server/pb_hooks/gifts.pb.js); web/sheet-boot.js fetches this character's (window.SHEET.gifts: load, give,
// take, accept, decline, cancel, the device copy and the campaign's names) on load and when Gear opens (giftsLoad).
//   • Giver: Edit → Give… picks a party member and how many; the item's count drops at once (GIFTS.out, §2 giftLeft),
//     and it shows under Lost or left behind as "Given to Pip" (pending ones with Take back) until D&D Beyond is updated.
//   • Receiver: pending gifts are cards at the top of Gear, Refuse and Accept. Accepted, a gift is an ordinary added
//     item (S.addm add-g<gift id>, had: D&D Beyond's count of it then, inv.from: the giver's name, "From Corwin"), so
//     uses, a sync and two phones work as for any added item. Accepted on another device, or a take request given:
//     added on the next load (giftsSettle).
//   • Taking (D3b): on a party member's sheet, Edit → Ask for it… sends a take request; the owner sees it at the top of
//     Gear with Refuse and Give, the asker sees "You asked …" with Take back.
//   • Giving, asking, accepting and refusing need a connection (D12, giftNet); accepted gifts work offline.
// The DM and party members who may read the sheet see the cards and the given items without buttons (VIEW).
const giftApi = () => window.SHEET.gifts || null;
const CHAR_ID = String((window.SHEET.character || {}).id || '');
// a character's name from the campaign's list (window.SHEET.gifts.people), else "a party member"
const giftWho = id => { const p = (giftApi() || {}).people || {}; return typeof p[id] === 'string' && p[id] ? p[id] : '{{plain:gear.gift.someone}}'; };
// an item with its count, as the cards say it: "Arrows ×2"
const giftItemTxt = (r, n) => String((r.item || {}).name || '') + (n > 1 ? ' ×' + n : '');
// the gifts given from this sheet that still count (left > 0): "Given to Pip" under Lost or left behind
const giftGiven = () => GIFTS.out.filter(r => r.item && typeof r.item.name === 'string').map(r => Object.assign({}, r, { left: Math.max(0, +r.left || 0) })).filter(r => r.left > 0);
// the ids an inventory entry can have on the server (gifts_utils.js SRC): D&D Beyond's, custom-<id> and add-<id>
const GIFT_SRC = /^([0-9]{1,20}|custom-[0-9]{1,15}|add-[a-z0-9]{1,24})$/;
// how many of an entry can be given now (0: none, or a container holding items, D8): its count, at most what a
// consumable has left at the table (S.spent), at most 99
const giftMax = i => { if (!i || !GIFT_SRC.test(String(i.id)) || !((i.qty || 0) > 0)) return 0;
  if (i.isContainer && DATA.inventory.some(x => x !== i && String(x.cont) === String(i.id))) return 0;
  const n = useKey(i.name); return Math.max(0, Math.min(i.qty, 99, n in CONSUMABLE || healPotion(i.name) ? itemLeft(n) : 99)); };
// Give… on your own sheet in a campaign; Ask for it… on a party member's, when you have a character there
const giftCanGive = i => !VIEW && !!giftApi() && !!giftApi().canGive && giftMax(i) > 0;
// (a DM's gift not shown to the party: Give… says how to show it first, but a chest's book item, pic '', goes as it is;
// its table's DM, who sees it too, can't ask for it: gifts_utils.js secret and unseen)
const giftSecret = i => !!i.dm && !i.party && i.pic !== '';
const giftCanAsk = i => VIEW && !(i.dm && !i.party) && !!giftApi() && (giftApi().as || []).length > 0 && giftMax(i) > 0;
// the Edit menu of a party member's item: only Ask for it… (opened by the same Edit button, gearEdit)
const giftAskMenu = i => '<div class="gmenu" id="gm'+gmSeq+'" role="menu" hidden><button type="button" role="menuitem" class="gmi" data-act="gift" data-g="ask" data-id="'+esc(String(i.id))+'">{{gear.gift.ask}}</button></div>';
// what waits for this player's answer: gifts offered to this character, and take requests to its owner
const giftOffers = () => GIFTS.in.filter(r => !r.ask && r.state === 'pending' && r.item && (+r.left || 0) > 0);
const giftAsks = () => GIFTS.asks.filter(r => r.item && r.from === CHAR_ID);
const giftOfferTxt = r => { const it = giftItemTxt(r, +r.left), who = String(r.fromName || ''); return r.dm ? '{{plain:gear.gift.dmOffer table='+who+' item='+it+'}}' : '{{plain:gear.gift.offer name='+who+' item='+it+'}}'; };
// The cards at the top of Gear: gifts offered to this character (Refuse, Accept), take requests to its owner (Refuse,
// Give) and the ones it made (Take back). Buttons for the owner only. '' when there are none.
function giftCards(){
  const me = !VIEW, b = (g, r, txt, lbl, main) => me ? '<button type="button" class="btn'+(main ? ' primary' : '')+'" data-act="gift" data-g="'+g+'" data-id="'+esc(r.id)+'" aria-label="'+lbl+'">'+txt+'</button>' : '';
  const row = (r, txt, btns) => '<div class="item giftrow"><span class="n">'+txt+'</span>'+(btns ? '<span class="gbtns">'+btns+'</span>' : '')+'</div>';
  // (a DM's gift, #766: fromName is its table's name, "The DM of Homebrew night offers you …")
  const offers = giftOffers().map(r => { const it = giftItemTxt(r, +r.left), who = String(r.fromName || '');
    return row(r, r.dm ? '{{gear.gift.dmOffer table='+esc(who)+' item='+esc(it)+'}}' : '{{gear.gift.offer name='+esc(who)+' item='+esc(it)+'}}', b('decline', r, '{{gear.gift.refuse}}', '{{attr:gear.gift.refuseName item='+esc(it)+' name='+esc(who)+'}}') + b('accept', r, '{{gear.gift.accept}}', '{{attr:gear.gift.acceptName item='+esc(it)+' name='+esc(who)+'}}', true)); });
  const asks = giftAsks().map(r => { const it = giftItemTxt(r, +r.qty), who = giftWho(r.to);
    return row(r, '{{gear.gift.asks name='+esc(who)+' item='+esc(it)+'}}', b('decline', r, '{{gear.gift.refuse}}', '{{attr:gear.gift.refuseName item='+esc(it)+' name='+esc(who)+'}}') + b('accept', r, '{{gear.gift.giveIt}}', '{{attr:gear.gift.giveName item='+esc(it)+' name='+esc(who)+'}}', true)); });
  const mine = GIFTS.asks.filter(r => r.item && r.to === CHAR_ID).map(r => { const it = giftItemTxt(r, +r.qty), who = String(r.fromName || '');
    return row(r, '{{gear.gift.asked name='+esc(who)+' item='+esc(it)+'}}', b('cancel', r, '{{gear.gift.withdraw}}', '{{attr:gear.gift.withdrawName item='+esc(it)+' name='+esc(who)+'}}')); });
  const all = offers.concat(asks, mine);
  return all.length ? '<section class="card giftcard"><h2><span class="emo" aria-hidden="true">🎁</span>{{gear.gift.title}}</h2><div class="items">'+all.join('')+'</div></section>' : '';
}
// Accepted gifts not on this sheet yet become added items; → how many were added (the caller saves and rebuilds).
//   • just: the row this device's Accept just got a yes for, added whatever its age (#1135: an offer accepted after 25
//     days never arrived). The server takes one Accept a gift, so this is the first time it lands on a sheet.
//   • else every accepted row (accepted on another device, or a take request its owner gave), but only of the last 25
//     days: a removed one's tombstone (×) lasts 30 (ADD_KEEP), so it can't come back. Its change time is the
//     day before the offer (GIFT_BEFORE), not now: a × or a change made on another device, heard of only later, is always
//     newer and wins, also from a phone whose clock is slow (#1135: a second phone with an old copy put back what the
//     first one had removed). Together with GIFT_NEW it must stay under ADD_KEEP: the tombstone a sync leaves (§2 addClean)
//     takes this time and has to outlast the 25 days.
// shortcut: a take request given, or an Accept whose answer got lost, over 25 days after it was made still doesn't
// arrive (the server keeps no acceptance time); store that time when a player reports one.
const GIFT_NEW = 25 * 864e5, GIFT_BEFORE = 864e5;
function giftsSettle(just){
  if (VIEW || STORE_SFX) return 0;
  const ch = {}, times = {}, m = S.addm || {};
  (just ? [just] : GIFTS.in).forEach(r => { const id = 'add-g' + r.id, it = r.item, made = Date.parse(String(r.created || '').replace(' ', 'T'));
    if (r.state !== 'accepted' || !ADD_ID.test(id) || m[id] || !it || typeof it.name !== 'string' || !it.name.trim()) return;
    if (!just && !(made > Date.now() - GIFT_NEW)) return;
    times[id] = made - GIFT_BEFORE;
    ch[id] = { inv: Object.assign({}, it, { id, qty: Math.max(1, Math.floor(+r.qty) || 1), from: String(r.fromName || '').slice(0, 80), equipped: false, attuned: false, added: true }), had: ddbQty(it.name), at: just ? Date.now() : made }; });
  const n = Object.keys(ch).length; if (!n) return 0;
  if (just) { addSet(ch); return n; }
  stampChanges();   // this device's unsaved changes get their times first; then PREV takes the gifts in, so save() doesn't stamp them now (as §3 addTake)
  addSet(ch); Object.keys(ch).forEach(id => { if (S.addm[id]) S.at['addm.' + id] = S.addm[id].t = times[id]; });
  seeTimes(S);   // (a × on this phone is newer too, also when its clock is over a day slow)
  PREV = cloneState(S); return n;
}
// Fetch the rows again (on load, when Gear opens, after each change) and redraw when they changed. Offline or refused:
// the device copy stays. One at a time; resolves when done.
// look: the sheet asked by itself (giftsLook), so nothing the player has in hand may go (giftsHold).
let giftsBusy = null, giftsAt = 0;
function giftsLoad(look){
  const api = giftApi(); if (!api) return Promise.resolve();
  const as = () => (api.as || []).length > 0, was = as();
  giftsAt = Date.now();
  return giftsBusy || (giftsBusy = api.load().then(l => look === true ? giftsHold(l, as() !== was) : giftsTake(l, as() !== was), () => giftsTake(null)).finally(() => { giftsBusy = null; }));
}
// may: whether you can ask here just changed (a party member's sheet opened for the first time on this device: Ask for it…
// and Party stayed away until a reload, #1160)
function giftsTake(l, may){
  clearInterval(giftsHold.tm);
  const next = l ? giftsClean(l) : GIFTS, diff = k => JSON.stringify(next[k]) !== JSON.stringify(GIFTS[k]), out = diff('out'), moved = out || diff('in') || diff('asks'); GIFTS = next;
  const n = giftsSettle(); if (n || out) save();   // (out: an item given away can lower the HP maximum, §3 save, #1275)
  if (out || n || may) addedChanged(); else if (moved) giftCardPaint();   // (only an offer or an ask came or went: the page isn't drawn again under the player's hands)
  giftNews();
}
// The same after a look the player didn't ask for. A gift given or taken over changes the counts, and that draws the whole page
// again: while they type or have a drawer open, only the offers and asks go in now, the rest once
// their hands are free (a note being typed was gone when a party member accepted a gift and the turn moved).
const handsFull = () => { const a = document.activeElement; return !!(a && a.matches('#app :is(input,textarea,select,[contenteditable])'))
  || !!document.querySelector('#app .foldin > :not([hidden]),#app .gmenu:not([hidden]),#jumpmenu:not([hidden])'); };
function giftsHold(l, may){
  const next = giftsClean(l), late = r => r.state === 'accepted' && !GIFTS.in.some(x => x.id === r.id && x.state === 'accepted');
  if (!(may || JSON.stringify(next.out) !== JSON.stringify(GIFTS.out) || next.in.some(late)) || !handsFull()) return giftsTake(l, may);
  giftsTake({ in: next.in.filter(r => !late(r)), out: GIFTS.out, asks: next.asks });
  giftsHold.tm = setInterval(() => { if (!handsFull()) giftsTake(l, may); }, 1000);   // (a newer answer takes its place)
}
// the cards at the top of Gear in place; scrolled past them, the list under them stays where it is
function giftCardPaint(){
  const p = document.querySelector('.panel[data-panel="gear"]'), first = p && p.querySelector('.carrycard'); if (!first) return;   // (Party shows: drawn on the way back)
  const deep = p.classList.contains('on') && window.scrollY > panesTop(), y = first.getBoundingClientRect().top, was = p.querySelector('.giftcard'), h = giftCards();
  if (was) was.remove();
  if (h) (p.querySelector('.gearside') || p).insertAdjacentHTML(p.querySelector('.gearside') ? 'afterend' : 'afterbegin', h);
  if (deep) window.scrollBy(0, first.getBoundingClientRect().top - y);
}
// ── News of a gift (#1216: the DM read "It waits for the player to accept it", and the player's open sheet said nothing) ──
// A mark on the Gear tab while an offer or an ask waits, and a short message the first time this device hears of it
// (ui.giftSaid: the ids said and still waiting), unless its card is on screen. Gear then opens at its top, at the card.
function giftNews(){
  if (VIEW) return;
  const wait = giftOffers().map(r => [r.id, giftOfferTxt(r), giftItemTxt(r, +r.left)]).concat(giftAsks().map(r => [r.id, '{{plain:gear.gift.asks name='+giftWho(r.to)+' item='+giftItemTxt(r, +r.qty)+'}}', giftItemTxt(r, +r.qty)]));
  const ids = wait.map(w => w[0]), said = Array.isArray(ui.giftSaid) ? ui.giftSaid : [], fresh = wait.filter(w => !said.includes(w[0]));
  giftMark();
  if (ids.join() !== said.join()) { ui.giftSaid = ids; saveUi(); }
  if (!fresh.length) return;
  delete tabY.gear;
  const c = document.querySelector('.panel.on .giftcard'), b = c && c.getBoundingClientRect();
  const txt = fresh.length === 1 ? fresh[0][1] : '{{plain:gear.gift.title}}: ' + fresh.map(w => w[2]).join(', ');
  const tell = () => document.querySelector('.geartoast.hasundo') ? setTimeout(tell, 1000) : gearToast(txt);   // (an Undo keeps its time)
  if (!b || b.bottom < 0 || b.top > innerHeight) tell();
}
// Look again when the turn moves (§12b tmNudge) and when the player comes back to the page: only on their own sheet, on
// screen and online, and at most every 10 seconds (a turn that moves sooner is looked at when those are over).
let giftsTm = 0;
function giftsLook(){
  if (VIEW || !giftApi() || giftsTm) return;
  giftsTm = setTimeout(() => { giftsTm = 0; if (document.visibilityState === 'visible' && navigator.onLine) giftsLoad(true); }, Math.max(0, giftsAt + 10000 - Date.now()));
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') giftsLook(); });
// a request's failure in words: offline (no answer at all) or the server's own message
addEventListener('dt-recheck', () => { if (giftApi()) giftsLoad(); });   // a give or an ask without an answer (web/sw-register.js onceSend)
const giftErr = e => e && e.unsure ? '{{plain:common.once.unsure}}' : !e || !e.status ? '{{plain:gear.gift.offline}}' : String(e.message || '') || '{{plain:gear.gift.failed}}';
// D12: these need a connection; says so and gives false when there is none
const giftNet = () => navigator.onLine || (gearToast('{{plain:gear.gift.offline}}'), false);
// Give… and Ask for it…: who (a party member to give to; the asker's own character when there are two) and how many,
// in the confirm box; then the request. kind: 'give' or 'ask'; id: the inventory entry's id.
// a DM's gift changes hands only once the server knows what Show to party says now: unsent changes go first, and
// when they can't, nothing is given (giftErr's words for a failed request). Also for a gift no longer on the sheet
// (add-g…, as in gifts.pb.js): the server may not know yet that it was hidden and removed. (pushing: a save that ran already is followed by a second one)
const giftShown = async (i, src) => { if (!(i ? i.dm : /^add-g/.test(src)) || !dirtyAt()) return; await pushPlay(); if (pushing) await pushing; if (dirtyAt()) throw { status: 400 }; };
async function giftAsk(kind, id){
  const api = giftApi(), i = DATA.inventory.find(x => String(x.id) === String(id)), max = giftMax(i);
  if (!api || !max) return;
  if (giftSecret(i)) return gearToast('{{plain:gear.gift.secret}}');
  if (!giftNet()) return;
  const people = kind === 'give' ? Object.keys(api.people || {}).filter(p => p !== CHAR_ID).map(p => [p, api.people[p]]) : (api.as || []).map(c => [c.id, c.name]);
  if (!people.length) return gearToast('{{plain:gear.gift.noOne}}');
  let to = people.length === 1 ? people[0][0] : null, qty = 1;
  const nm = esc(i.name), owner = esc(DATA.name);
  const pick = people.length > 1 || kind === 'give' ? '<div class="atpick" role="radiogroup" aria-label="'+(kind === 'give' ? '{{attr:gear.gift.whoLabel}}' : '{{attr:gear.gift.askAs}}')+'">'
    + people.map(([p, n]) => '<label class="atopt"><input type="radio" name="gto" value="'+esc(p)+'"'+(p === to ? ' checked' : '')+'><span>'+esc(n)+'</span></label>').join('') + '</div>' : '';
  const step = max > 1 ? '<div class="irow2 lootrow"><span class="eyebrow" id="gqtyl">{{gear.add.howMany2}}</span><span class="istep" role="group" aria-labelledby="gqtyl"><button type="button" class="iconbtn" data-gq="-1" aria-label="{{attr:gear.add.oneFewer}}">−</button><output class="num" id="gqty">1</output><button type="button" class="iconbtn" data-gq="1" aria-label="{{attr:gear.add.oneMore}}">+</button></span></div>' : '';
  const body = '<p>'+(kind === 'give' ? '{{gear.gift.giveBody}}' : '{{gear.gift.askBody name='+owner+'}}')+'</p>' + pick + step;
  const ask = confirmBox(kind === 'give' ? '{{gear.gift.giveTitle item='+nm+'}}' : '{{gear.gift.askTitle name='+owner+' item='+nm+'}}', body, kind === 'give' ? '{{gear.gift.giveOk}}' : '{{gear.gift.askOk}}', false,
    w => { const r = w.querySelector('input[name="gto"]:checked'); to = r ? r.value : to; });
  const box = [...document.querySelectorAll('.modal.confirm')].pop(), ok = box && box.querySelector('[data-m="1"]');
  if (box) { box.classList.add('giftbox'); if (ok) ok.disabled = !to;
    box.addEventListener('change', () => { if (ok) ok.disabled = !box.querySelector('input[name="gto"]:checked'); });
    box.addEventListener('click', e => { const s = e.target.closest('[data-gq]'); if (!s) return; qty = Math.max(1, Math.min(max, qty + +s.dataset.gq)); box.querySelector('#gqty').textContent = qty;
      box.querySelectorAll('[data-gq]').forEach(x => { x.disabled = +x.dataset.gq < 0 ? qty <= 1 : qty >= max; }); });
    const less = box.querySelector('[data-gq="-1"]'); if (less) less.disabled = true; }
  if (!await ask || !to) return;
  const who = (people.find(p => p[0] === to) || [])[1] || '', it = i.name + (qty > 1 ? ' ×' + qty : '');
  try {
    if (kind === 'give') await giftShown(i);
    if (kind === 'give') { await api.give(to, String(i.id), qty); gearToast('{{plain:gear.gift.offered item='+it+' name='+who+'}}'); }
    else { await api.take(to, String(i.id), qty); gearToast('{{plain:gear.gift.askedToast item='+it+' name='+DATA.name+'}}'); }
  } catch (e) { gearToast(giftErr(e)); }
  return giftsLoad();
}
// a card's or a given item's button: accept (a gift, or Give on a take request), decline (Refuse) or cancel (Take back)
let giftBusy = false;
async function giftAct(g, id){
  if (g === 'side') return partySide(id);
  if (g === 'party') return giftParty(id);
  if (g === 'more') return giftMore(id);
  if (g === 'give' || g === 'ask') { gearMenuClose(); return giftAsk(g, id); }
  const api = giftApi(), r = GIFTS.in.concat(GIFTS.out, GIFTS.asks).find(x => x.id === id);
  if (!api || !r || VIEW || giftBusy || !giftNet()) return;
  giftBusy = true; if (g === 'accept' && r.ask) try { await giftShown(DATA.inventory.find(x => String(x.id) === r.src), r.src); } catch (e) { giftBusy = false; return gearToast(giftErr(e)); }
  try {
    if (g === 'accept') { const a = await api.accept(id), q = Math.max(1, +((a || {}).gift || {}).qty || +r.qty);
      if (!r.ask) { r.state = 'accepted'; r.qty = q; if (giftsSettle(r)) { save(); addedChanged(); }
        gearToast(r.dm ? '{{plain:gear.gift.acceptedDm item='+giftItemTxt(r, q)+' table='+r.fromName+'}}' : '{{plain:gear.gift.accepted item='+giftItemTxt(r, q)+' name='+r.fromName+'}}'); }
      else gearToast('{{plain:gear.gift.gave item='+giftItemTxt(r, q)+' name='+giftWho(r.to)+'}}'); }
    else if (g === 'decline') { await api.decline(id); gearToast('{{plain:gear.gift.refused}}'); }
    else if (g === 'cancel') { await api.cancel(id); gearToast('{{plain:gear.gift.withdrawn}}'); }
  } catch (e) { gearToast(giftErr(e)); }
  finally { giftBusy = false; }
  return giftsLoad();
}
// ── A DM's gift on the sheet (#766; spec: project doc claude/homebrew-items-spec.md rev 3, "On screen") ──
// Accepted, it is an added item like any gift, with inv.dm (private: the server takes it out of the tracker for
// everyone but the owner and its table's DM side, server/play_dm_strip.go), tbl, pic (its library picture) and more
// (its description is longer than the 260 characters kept here). Its row says "From the DM"; Edit → Show to party
// (inv.party, Menno 17 Dec: per item, off at first) lets everyone who may see the sheet see it; Read more fetches the
// whole description (window.SHEET.dmGiftText), kept while the page is open (GIFT_TEXT).
const GIFT_TEXT = new Map();
function giftParty(id){
  const x = VIEW ? null : ADDED.find(a => a.inv.id === id); if (!x || !x.inv.dm) return;
  const inv = Object.assign({}, x.inv); if (inv.party) delete inv.party; else inv.party = true;
  gearMenuClose(); addSet({ [id]: Object.assign({}, x, { inv }) }); save(); addedChanged();
  gearToast(inv.party ? '{{plain:gear.gift.partyShown name='+inv.name+'}}' : '{{plain:gear.gift.partyHidden name='+inv.name+'}}');
}
async function giftMore(id){
  const m = /^add-g([a-z0-9]{15})$/.exec(String(id)), f = window.SHEET.dmGiftText; if (!m || !f) return;
  let t; try { t = await f(m[1]); } catch (e) { return gearToast(e && e.status === 404 ? '{{plain:gear.gift.moreGone}}' : giftErr(e)); }
  GIFT_TEXT.set(id, t); const y = window.scrollY; render(); window.scrollTo(0, y);
  const d = document.querySelector('[data-panel="gear"] .item.gr[data-gk="a'+id+'"] details.use'); if (d) { d.open = true; const s = d.querySelector('summary'); if (s) s.focus({ preventScroll: true }); }
}
if (giftApi()) setTimeout(giftsLoad, 0);   // (after the first render: the device copy drew the counts, the server's follow)
// ── The Party side (#1241; Menno, 30 Dec: "it should just list the shared party items, just like on D&D Beyond") ────
// Character / Party at the top of Gear, for a viewer with a verified character in this sheet's campaign
// (window.SHEET.gifts: canGive on their own sheet, as on a party member's; both come from the server's own lists, so an
// outsider, another campaign's player, a public-sheet visitor, a spectator or a board tablet never gets it). Party shows
// D&D Beyond's Party Inventory, read-only: the campaign's shared items and coins, a container's things under it, who has
// one equipped. GET /api/ddb/party/<this character> (server/pb_hooks/ddb.pb.js) says who may read it and asks D&D Beyond.
// Asked each time Party opens; it needs a connection. (Until 30 Dec it listed every member's own gear, #801 D1b.)
let gearSide = 'char', PARTY_INV = null;   // PARTY_INV: null (not asked), 'busy', { err } (failed, in words), else { items, coins }
const partyMay = () => { const a = giftApi(), c = window.SHEET.character || {};
  return !!(a && (a.canGive || (a.as || []).length) && c.campaign && window.SHEET.pb); };
const partySeg = () => '<div class="seg gearside" role="group" aria-label="{{attr:gear.party.whose}}">'
  + '<button type="button" aria-pressed="'+(gearSide === 'char')+'" data-act="gift" data-g="side" data-id="char">{{gear.party.character}}</button>'
  + '<button type="button" aria-pressed="'+(gearSide === 'party')+'" data-act="gift" data-g="side" data-id="party">{{gear.party.party}}</button></div>';
// the answer → { items, coins }: the items read as a character's own (§1 compact cleans every text), with worn: '' (not
// equipped), a name, or true (equipped by someone this account can't name)
function partyRead(r){
  const raw = (Array.isArray(r && r.items) ? r.items : []).filter(i => i && i.definition), camp = window.SHEET.character.campaign, by0 = r && r.by || {};
  const by = new Map(raw.map(i => [String(i.id), i.equipped === true ? String(by0[i.id] || '') || true : '']));
  const items = compact({ data: { id: +camp || 0, inventory: raw } }).inventory.map(i => Object.assign(i, { worn: by.get(String(i.id)) || '' }));
  const c = r && r.coins || {}; return { items, coins: COINS.map(([k]) => [k, Math.max(0, Math.floor(+c[k]) || 0)]).filter(x => x[1]) };
}
// one shared item: picture, name, count, who has it equipped, its description in the gear rows' fold
function partyRow(i, all, deep){
  const k = rarKey(i.rarity), t = i.desc || i.text, kids = i.isContainer && !deep ? all.filter(x => x.cont === i.id && !x.isContainer) : [];
  const worn = i.worn ? '<span class="chip">'+(i.worn === true ? '{{gear.party.equipped}}' : '{{gear.party.equippedBy name='+esc(i.worn)+'}}')+'</span>' : '';
  return '<div class="item partyrow"><span class="n"><span class="iemo" aria-hidden="true">'+itemEmo(i)+'</span><b class="pci'+(k ? ' rar-'+k : '')+'">'+esc(i.name || '{{plain:gear.party.unnamed}}')+'</b>'
    + (i.qty !== 1 ? ' <span class="qty">×'+esc(i.qty)+'</span>' : '')+(worn ? ' '+worn : '')+'</span>'
    + (t ? foldBox('use', 'pi:'+i.id, esc(gearBlurb(i)) || '…', 'usetx', '', /\n|\*\*/.test(t) || t.length > 600 ? fmtTip(ftText(t)) : '') : '')   // (closed as a gear row's line, open as its tooltip)
    + (kids.length ? '<div class="items partyin">'+kids.map(x => partyRow(x, all, true)).join('')+'</div>' : '')+'</div>';
}
function partyPanel(){
  const p = PARTY_INV, note = t => '<p class="small muted partynote" role="status">'+t+'</p>';
  if (p === null || p === 'busy') return note('{{gear.party.loading}}');
  if (p.err) return note(esc(p.err));
  const all = p.items.slice().sort((a, b) => a.name.localeCompare(b.name)), boxes = new Set(all.filter(i => i.isContainer).map(i => i.id));
  const top = all.filter(i => !boxes.has(i.cont) || i.cont === i.id || i.isContainer);   // (one whose container isn't here stands on its own)
  return '<section class="card partycard"><h2><span class="emo" aria-hidden="true">🎒</span>{{gear.party.title}}</h2>'
    + (p.coins.length ? '<p class="partycoins">'+p.coins.map(([k, n]) => '<span class="nobr">'+coinSvg(k, 18)+' <b class="num">'+n+'</b> '+k+'</span>').join(' ')+'</p>' : '')
    + (top.length ? '<div class="items">'+top.map(i => partyRow(i, all)).join('')+'</div>' : p.coins.length ? '' : '<p class="small muted">{{gear.party.nothing}}</p>')
    + '<p class="small muted partynote">{{gear.party.intro}}</p></section>';
}
// Character / Party pressed: draws the side (Party asks again), focus stays on the pressed button
function partySide(k){
  if (k !== 'char' && k !== 'party') return;
  gearSide = k; if (k === 'party') partyLoad(); else partyPaint();
}
function partyPaint(){
  const y = window.scrollY; render(); window.scrollTo(0, y);
  const b = document.querySelector('.gearside [data-id="'+gearSide+'"]'); if (b) b.focus({ preventScroll: true });
}
let partyBusy = null;
function partyLoad(){
  if (partyBusy) return partyBusy;
  PARTY_INV = 'busy'; partyPaint();
  const ask = () => window.SHEET.pb.send('/api/ddb/party/' + encodeURIComponent(CHAR_ID), { requestKey: null });
  return partyBusy = Promise.resolve(window.busyRetry ? window.busyRetry(ask, s => { const n = document.querySelector('.partynote'); if (n && partyBusy) n.textContent = '{{plain:common.sheetLoad.lotsOfPlayersAre s=' + s + '}}'; }) : ask())   // (D&D Beyond busy: waits its turn, as Sync)
    .then(r => { PARTY_INV = partyRead(r); }).catch(e => { PARTY_INV = { err: e && e.status ? String(e.message || '') || '{{plain:gear.party.failed}}' : '{{plain:gear.party.offline}}' }; })
    .finally(() => { partyBusy = null; if (gearSide === 'party') partyPaint(); });
}
// Change one entry's record (fn(record, D&D Beyond's item)), save, and rebuild the sheet. The record keeps D&D
// Beyond's quantity, equipped and attuned flags as they are now, so a later sync can tell whether D&D Beyond changed it.
// Focus goes back to the same button (or the card) after the repaint, for keyboard and screen-reader players.
// Returns true when something changed. setGears([[id, fn], …]) changes several entries in one go (ending one
// attunement to make room for another: one save, one repaint).
function setGear(id, fn){ return setGears([[id, fn]]); }
function setGears(list){
  if (VIEW) return false;
  const raw = keepGear(S.gear), next = Object.assign({}, raw);
  for (const [id, fn] of list) {
    const i = ddbItem(id); if (!i) return false;
    // (facts are set, never deleted, so another device's change to the same item still merges in: §2)
    const key = String(i.id), r = Object.assign({}, gearView(raw)[key] || {}, { q: Math.max(0, Math.floor(+i.qty || 0)), e: !!i.equipped }, i.attune ? { a: i.attuned ? 1 : 0 } : {});
    fn(r, i);
    Object.keys(next).forEach(k => { if (k.startsWith(key + ':')) delete next[k]; });
    GEAR_FACTS.forEach(f => { if (f in r) next[key + ':' + f] = r[f]; });
  }
  const clean = keepGear(next);
  if (JSON.stringify(gearEff(clean)) === JSON.stringify(GEAR)) return false;
  const k = ctlKey(document.activeElement);
  S.gear = clean; save(); addedChanged();
  refocus(k); refocus('details.lostcard > summary');
  return true;
}
// Drop one of an entry (the last one moves it to Lost or left behind)
function gearDrop(id){
  const cur = DATA.inventory.find(x => !x.added && String(x.id) === String(id)); if (!cur || !canDrop(cur)) return;
  if (setGear(id, r => { r.lost = (r.lost || 0) + 1; })) gearToast(cur.qty > 1 ? '{{plain:gear.drop.droppedOne name='+cur.name+'}}' : '{{plain:gear.drop.droppedIt name='+cur.name+'}}',
    () => setGear(id, r => { r.lost = Math.max(0, (r.lost || 0) - 1); }));
}
// Get one back from Lost or left behind
function gearBack(id){ const i = ddbItem(id); if (!i) return; if (setGear(id, r => { r.lost = Math.max(0, (r.lost || 0) - 1); })) gearToast('{{plain:gear.drop.gotBack name='+i.name+'}}'); }
// Equip or unequip an entry (as D&D Beyond has it, unless changed here)
// (its toast says which way it went and carries Undo, which flips it back without a toast of its own)
function gearEq(id, quiet){
  if (!setGear(id, (r, i) => { r.eq = !('eq' in r ? r.eq : !!i.equipped); }) || quiet) return;
  const i = gearNow(id); if (i) gearToast(i.equipped ? '{{plain:gear.drop.equipped name='+i.name+'}}' : '{{plain:gear.drop.stowed name='+i.name+'}}', () => gearEq(id, true));
}
// ── Attunement (Menno, 8 Nov): Attune / End attunement on a magic item that needs it, a fact of the gear layer
// (<id>:at, §2), so its bonuses, charges counter and spells (derive §1, refreshCharges, itemSpellOn §8b) follow at once
// and "Attuned to n of 3" with them. At most 3 at a time (the rules): attuning a 4th asks which one to end first, in
// the same confirm box, and never goes over by itself. A sheet D&D Beyond already has over 3 keeps its number; the
// line under the kits says so.
const ATTUNE_MAX = 3;
// the D&D Beyond entry with this id as the sheet has it now (the layer applied), or undefined
const gearNow = id => DATA.inventory.find(x => !x.added && String(x.id) === String(id));
// attune (on) or end the attunement of one entry, and say so
function gearAt(id, on){
  const i = gearNow(id); if (!i || !i.attune) return;
  if (setGear(id, r => { r.at = on ? 1 : 0; })) gearToast(on ? '{{plain:gear.attune.attuned name='+i.name+' n='+attuneCount()+'}}' : '{{plain:gear.attune.ended name='+i.name+'}}', () => setGear(id, r => { r.at = on ? 0 : 1; }));
}
// end one attunement (endId) and attune another (id) in one change
function gearAtSwap(id, endId){
  const i = gearNow(id), x = gearNow(endId); if (!i || !x || !i.attune || !x.attuned || i.attuned) return;
  if (setGears([[endId, r => { r.at = 0; }], [id, r => { r.at = 1; }]])) gearToast('{{plain:gear.attune.swapped name='+i.name+' old='+x.name+'}}', () => setGears([[id, r => { r.at = 0; }], [endId, r => { r.at = 1; }]]));
}
// Ask first (like Drop and Equip): End attunement; Attune while there's room; with 3 attuned already, a small picker
// of those (radio buttons, none picked, so the action button waits for a pick) to end one first.
async function gearAskAt(id){
  const i = gearNow(id); if (!i || VIEW || !i.attune) return;
  const nm = esc(i.name);
  if (i.attuned) {
    if (await confirmBox('{{gear.attune.askEnd name='+nm+'}}', '{{gear.attune.askEndBody}}', '{{gear.attune.end}}', false)) gearAt(id, false);
    return;
  }
  const on = DATA.inventory.filter(x => x.attune && x.attuned);
  if (on.length < ATTUNE_MAX) {
    if (await confirmBox('{{gear.attune.ask name='+nm+'}}', '{{gear.attune.askBody}}', '{{gear.attune.attune}}', false)) gearAt(id, true);
    return;
  }
  // (only D&D Beyond's own entries can be ended here; an item added in this app has no attunement of its own)
  const ends = on.filter(x => !x.added && ddbItem(x.id));
  if (!ends.length) return;
  let pick = null;
  const body = '<p>{{gear.attune.fullBody n='+on.length+'}}</p><div class="atpick" role="radiogroup" aria-label="{{attr:gear.attune.pickLabel}}">'
    + ends.map(x => '<label class="atopt"><input type="radio" name="atend" value="'+esc(String(x.id))+'"><span>'+esc(x.name)+'</span></label>').join('')
    + '</div><p class="small muted">{{gear.attune.onlyHere}}</p>';
  const ask = confirmBox('{{gear.attune.ask name='+nm+'}}', body, '{{gear.attune.endAndAttune}}', false, w => { const r = w.querySelector('input[name="atend"]:checked'); pick = r ? r.value : null; });
  // the action waits for a pick (confirmBox puts the box on the page at once)
  const box = [...document.querySelectorAll('.modal.confirm')].pop(), ok = box && box.querySelector('[data-m="1"]');
  if (ok) { ok.disabled = true; box.addEventListener('change', () => { ok.disabled = !box.querySelector('input[name="atend"]:checked'); }); }
  if (await ask && pick) gearAtSwap(id, pick);
}
// a short note at the top of the screen (and said to screen readers) after a gear action. With undo (a function), it
// carries an Undo button (H13-1, Menno 8 Dec) and stays 6 s instead of 3.5 s, so there's time to reach it; Undo runs
// it once, and the note goes. A new note replaces the last one, and its Undo with it. word: another button than Undo
// (the Open of a chest that was just placed, §23d).
function gearToast(text, undo, word){
  document.querySelectorAll('.toast.geartoast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast geartoast'; t.setAttribute('role', 'status');
  const s = document.createElement('span'); s.textContent = text; t.appendChild(s);
  if (word) s.className = 'two';
  if (undo && !VIEW) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'gundo'; b.textContent = word || '{{plain:gear.drop.undo}}';
    if (!word) b.setAttribute('aria-label', '{{plain:gear.drop.undoName name='+text+'}}');
    b.addEventListener('click', () => { t.remove(); undo(); }, { once: true });
    t.classList.add('hasundo'); t.appendChild(b);
  }
  document.body.appendChild(t); setTimeout(() => t.remove(), undo ? 6000 : 3500);
}
// Item charges follow the inventory: a dropped wand loses its counter, getting it back brings it (and its count) back.
// RES is built once at load (§2); this swaps its i_ counters for what itemCharges() makes of the inventory now.
function refreshCharges(){
  const now = itemCharges(DATA.inventory, RES.filter(r => !/^i_/.test(r.key)).map(r => r.key));
  for (let k = RES.length - 1; k >= 0; k--) if (/^i_/.test(RES[k].key) && !now.some(r => r.key === RES[k].key)) RES.splice(k, 1);
  now.forEach(r => { if (RES.some(x => x.key === r.key)) return; RES.push(r); if (typeof S[r.key] !== 'number') S[r.key] = r.used; (r.terms || []).forEach(t => { USE_RES[t] = r.key; }); });
}

// ── Carrying capacity ──────────────────────────────────────────────────────────────────────────────────────
// What you can carry: STR × 15 lb, twice that with Powerful Build (or a Large species). Weight counts what the
// inventory lists minus what was used at the table, plus coins (50 to the pound, as the rules say). What's inside a
// container counts times that container's weight multiplier from D&D Beyond (wm: 0 for a Bag of Holding, so nothing;
// homebrew containers set up that way too, e.g. a homebrew puzzle box, Menno 4 Nov). Older saved sheets have no
// multiplier, so for them a Bag of Holding, Handy Haversack or Portable Hole still counts as 0 by name. The container
// itself always weighs its own weight. Returns pounds.
const carryCap = () => (D.score.str||10) * 15 * ((DATA.race && (DATA.race.traits||[]).some(t => /^Powerful Build$/i.test(t.name))) || /large/i.test(String(DATA.race && DATA.race.size || '')) ? 2 : 1);
// D&D Beyond weighs ammunition and the like per bundle (Arrows: 1 lb for 20); older saved sheets lack .bundle
const BUNDLE = {'Arrows':20, 'Bolts':20, 'Needles':50, 'Bullets, Sling':20, 'Bullets, Firearm':10, 'Ball Bearings':1000, 'Caltrops':20};
// one of an item, in pounds
const unitLb = i => (i.weight||0) / (i.bundle || BUNDLE[i.name] || 1);
// a container's weight multiplier: D&D Beyond's own number (0..1), else 0 for the named weightless bags, else 1
const WEIGHTLESS = /^(Bag of Holding|Handy Haversack|Heward's Handy Haversack|Portable Hole)$/i;
const boxMult = i => typeof i.wm === 'number' && isFinite(i.wm) ? Math.min(1, Math.max(0, i.wm)) : WEIGHTLESS.test(i.name) ? 0 : 1;
// ── What's inside a container (Gear tab fold-outs) ─────────────────────────────────────────────────────────
// the items D&D Beyond keeps inside container b (its inventory id), never b itself
const contents = b => DATA.inventory.filter(i => i !== b && i.cont != null && String(i.cont) === String(b.id));
// how many of an item are still there: a consumable used up at the table (S.spent, by name) counts on its first
// entry only, like carriedLb
// (by its use name, useKey: "Oil (flask)" counts as Oil; ball bearings are spent by the bag: each spilled bag takes
// off a whole bag, D&D Beyond's 1,000 of a 2014 entry or one of a 2024 one, never the whole entry at once)
const qtyLeft = i => { const n = useKey(i.name), k = (S.spent || {})[n] || 0, first = DATA.inventory.find(x => useKey(x.name) === n) === i;
  if (n === 'Ball Bearings' && first && k > 0) return Math.max(0, (i.qty || 0) - k * Math.max(1, i.bundle || 1));
  return Math.max(0, (i.qty || 0) - (first && k > 0 ? Math.min(k, i.qty || 0) : 0)); };
// The weight of what's inside container b, in pounds, as the container feels it: each item's own weight, and a
// container inside it with what that one holds times its multiplier (a Bag of Holding in a backpack weighs its 5 lb).
// At most 5 deep, so a hand-edited loop can't hang the page.
function contentsLb(b, depth){
  if ((depth || 0) > 5) return 0;
  return contents(b).reduce((t, i) => t + unitLb(i) * qtyLeft(i) + (i.isContainer ? contentsLb(i, (depth || 0) + 1) * boxMult(i) : 0), 0);
}
// A container's list is open by default (Menno, 8 Nov: what's in the backpack is what players look for); the ones the
// player folded shut this visit (by inventory id) stay shut through a repaint.
const CONT_SHUT = new Set();
document.addEventListener('toggle', e => { const t = e.target; if (t && t.classList && t.classList.contains('gcont') && t.dataset.cont) { if (t.open) CONT_SHUT.delete(t.dataset.cont); else CONT_SHUT.add(t.dataset.cont); } }, true);
// A container's fold-out (html: its contents' rows): "Inside: 2.3 of 225 kg" and how many things, with a bar when D&D
// Beyond gives its capacity (cap, lb). From 90 % of that a soft "nearly full", over 100 % a clear warning, shown
// above the fold so it's seen with the list folded. A Bag of Holding (anything "… of Holding") gets the rules' own
// warning in plain words: overfilled, it bursts and what's inside is lost. Read-only on a shared sheet too.
function contFold(b, html){
  const lb = contentsLb(b), kg = lbToKg(lb), cap = +b.cap > 0 ? +b.cap : 0, pct = cap ? lb / cap : 0, holding = /\bof Holding\b/i.test(b.name);
  // (a bag of ball bearings is one thing, not the 1,000 D&D Beyond's 2014 entry counts)
  const n = contents(b).reduce((t, i) => t + (useKey(i.name) === 'Ball Bearings' ? Math.min(1, qtyLeft(i)) : qtyLeft(i) || 0), 0), id = esc(String(b.id));
  const num = '<b class="num" data-u="kg">'+kg+'</b>';
  const line = cap ? '{{gear.panel.insideOf kg='+num+' cap='+lbToKg(cap)+'}}' : '{{gear.panel.inside kg='+num+'}}';
  const room = Math.max(0, lbToKg(cap - lb));
  const warn = !cap || pct < .9 ? '' : pct > 1
    ? '<p class="small contwarn over">⚠️ '+(holding ? '{{gear.panel.overHolding}}' : '{{gear.panel.overFull}}')+'</p>'
    : '<p class="small contwarn">'+(holding ? '{{gear.panel.nearHolding kg='+room+'}}' : '{{gear.panel.nearlyFull kg='+room+'}}')+'</p>';
  return warn + '<details class="gcont'+(pct > 1 ? ' over' : pct >= .9 ? ' near' : '')+'" data-cont="'+id+'"'+(CONT_SHUT.has(String(b.id)) ? '' : ' open')+'>'
    + '<summary><span class="contl">'+line+'</span><span class="chip ghost">'+(n === 1 ? '{{gear.panel.thingsOne}}' : '{{gear.panel.thingsMany n='+n+'}}')+'</span><span class="chev" aria-hidden="true"></span>'
    + (cap ? '<span class="carrybar contbar" role="meter" aria-label="{{attr:gear.panel.insideMeter name='+esc(b.name)+'}}" aria-valuemin="0" aria-valuemax="'+lbToKg(cap)+'" aria-valuenow="'+kg+'"><i style="width:'+Math.min(100, pct * 100).toFixed(1)+'%"></i></span>' : '')
    + '</summary><div class="items contitems" data-gl="p:'+id+'">'+(html || '<p class="small muted contnone">{{gear.panel.contEmpty}}</p>')+'</div></details>';
}
function carriedLb(){
  const unit = unitLb;
  // each container's multiplier, by D&D Beyond's item id (older saved sheets don't know which container an item is
  // in, so for them nothing changes)
  const mult = new Map();
  DATA.inventory.forEach(i => { if (i.isContainer) mult.set(i.id, boxMult(i)); });
  // the share of an item's weight that counts: the multipliers of the containers it sits in, outwards (at most 5 deep)
  const share = i => { let f = 1, c = i.cont; for (let n = 0; c != null && n < 5; n++) { if (!mult.has(c)) break; f *= mult.get(c); const box = DATA.inventory.find(x => x.id === c); c = box ? box.cont : null; } return f; };
  const counts = i => share(i) > 0;
  let lb = DATA.inventory.reduce((a, i) => a + unit(i) * (i.qty||0) * share(i), 0);
  // (50 coins to the pound, unless D&D Beyond's "Ignore coin weight" is on: DATA.noCoinWt, §1)
  if (!DATA.noCoinWt) lb += Object.values(S.coins || {}).reduce((a, n) => a + Math.max(0, +n || 0), 0) / 50;
  Object.entries(S.spent||{}).forEach(([n, k]) => { const i = DATA.inventory.find(x => useKey(x.name) === n); if (i && counts(i) && k > 0) lb -= unit(i) * Math.min(k, invQty(n)) * share(i); });
  return Math.max(0, lb);
}
// The carrying line: "Carrying 34 kg of 116 kg" with a bar; addLb shows what it becomes with an item added.
// Lives in the Gear tab and the item picker (data-carry), and paintCarry() refreshes it in place.
function carryHTML(addLb){
  const cap = carryCap(), now = carriedLb(), after = now + (addLb||0), pct = Math.min(100, after / cap * 100), over = after > cap;
  return '<div class="carry'+(over?' over':'')+'" data-carry'+(addLb ? ' data-add="'+addLb+'"' : '')+'><div class="carryt"><span class="eyebrow">{{gear.panel.carrying}}</span><span><b class="num" data-u="kg">'+lbToKg(now)+'</b>'+(addLb ? ' → <b class="num" data-u="kg">'+lbToKg(after)+'</b>' : '')+' {{gear.panel.ofKg cap='+lbToKg(cap)+'}}</span></div>'
    + '<div class="carrybar" role="meter" aria-label="{{attr:gear.panel.carrying2}}" aria-valuemin="0" aria-valuemax="'+lbToKg(cap)+'" aria-valuenow="'+lbToKg(after)+'"><i style="width:'+pct.toFixed(1)+'%"></i></div>'
    + (over ? '<p class="small">{{gear.panel.thatSMoreThan cap='+lbToKg(cap)+' max='+lbToKg(cap*2)+'}}</p>' : '')+'</div>';
}
function paintCarry(){ document.querySelectorAll('[data-carry]').forEach(e => { e.outerHTML = carryHTML(+e.dataset.add || 0); }); }

// ── Traits tab ─────────────────────────────────────────────────────────────────────────────────────────────
// Traits tab: every trait folds to one line (name · how you use it · uses left); tap to read it.
// A filter card on top: search, how you use it (Action / Bonus / Reaction / Passive) and where it comes from.
// Chips multi-select: OR within a row, AND across rows and the search.
// kind → [tag CSS class, label]; Passive borrows the F (free) tag colour
const TR_KIND = {A:['A','Action'], B:['B','Bonus'], R:['R','Reaction'], P:['F','Passive']};
// how a trait is used: A(ction), B(onus), R(eaction) or P(assive), from D&D Beyond's action data or the text
function traitKinds(name, text){
  const k = new Set(), acts = (DATA.actions||[]).filter(a => a.name === name || a.name.startsWith(name+':') || a.name.startsWith(name+' ('));
  acts.forEach(a => { if (a.act === 1) k.add('A'); if (a.act === 3) k.add('B'); if (a.act === 4) k.add('R'); });
  const t = String(text||'');
  if (!k.size) {
    if (/\bas a Bonus Action\b|\bBonus Action\b/i.test(t)) k.add('B');
    if (/\b(as a|use your|take a) Reaction\b|\bReaction\b.{0,40}\bwhen\b/i.test(t)) k.add('R');
    if (/\b(take|as) (a|the) (Magic |Utilize )?action\b|\bMagic action\b|\bas an action\b/i.test(t)) k.add('A');
  }
  if (!k.size) k.add('P');
  return [...k];
}
// "2/3" uses-left pill for a trait with a tracker (matched by resource name, its terms, or "Name: …" / "Name (…)")
function traitUses(name){
  const r = RES.find(x => x.name === name || (x.terms||[]).includes(name) || x.name.startsWith(name+':') || x.name.startsWith(name+' (') || x.name.replace(/^Font of Magic: /,'') === name);
  return r ? '<span class="trus'+(r.max - S[r.key] ? '' : ' none')+'">'+(r.max - S[r.key])+'/'+r.max+'</span>' : '';
}
// one folded trait (<details>: name, extra like "level 3", kinds, uses); data-src / data-k / data-q drive the filters
function traitRow(name, text, src, extra){
  const kinds = traitKinds(name, text), search = (name+' '+text).toLowerCase();
  return '<details class="tr" data-src="'+esc(src)+'" data-k="'+kinds.join('')+'" data-q="'+esc(search)+'"><summary><span class="trn">'+esc(name)+'</span>'
    + (extra ? '<span class="small muted trlv">'+extra+'</span>' : '')
    + '<span class="trtags">'+kinds.map(x => '<span class="tag '+TR_KIND[x][0]+'">'+TR_KIND[x][1]+'</span>').join('')+traitUses(name)+'</span><span class="chev" aria-hidden="true"></span></summary>'
    + traitBody(text)+'</details>';
}
// "Spell Slots. The Warlock…" → bold "Spell Slots." lead-in (escaped HTML either way)
const lead = x => { const m = String(x).match(/^([A-Z][A-Za-z’'+\-]*(?: [A-Za-z’'+\-0-9]+){0,5}\.)\s+(?=[A-Z])/); return m && m[1].length < 46 ? '<b>'+esc(m[1])+'</b> '+esc(x.slice(m[0].length)) : esc(x); };
// Long trait text → <div class="trbody"> with paragraphs, bullet lists and tables. Text that kept its own lines
// (richText, §1) is used as is; one long line is split into short paragraphs, and "the following benefits: A. B. C."
// becomes a bullet list. D&D Beyond's own UI hints ("clicking on this feature…") are dropped.
// (feet in D&D Beyond's text become metres first, ftText §8b: "within 60 feet" / "60 ft." → "18 m")
function traitBody(text){
  const raw = ftText(String(text||'')).trim();
  if (raw.includes('\n')) {   // the sheet kept its own paragraphs and lists: use them
    const out = []; let li = [], tb = [];
    const endL = () => { if (li.length) out.push('<ul class="tl">'+li.map(x => '<li>'+lead(x)+'</li>').join('')+'</ul>'); li = []; };
    const endT = () => { if (tb.length) out.push('<div class="trtabw"><table class="trtab">'+tb.map((r, i) => '<tr>'+r.split(' ¦ ').map(c => i ? '<td>'+esc(c)+'</td>' : '<th>'+esc(c)+'</th>').join('')+'</tr>').join('')+'</table></div>'); tb = []; };
    raw.split('\n').map(x => x.trim()).filter(x => x && !/clicking on this feature|Deselect it to stop/i.test(x)).forEach(x => {
      if (x.includes(' ¦ ')) { endL(); tb.push(x); return; } endT();
      if (x.startsWith('•')) li.push(x.replace(/^•\s*/, '')); else { endL(); out.push(traitBody(x).replace(/^<div class="trbody">|<\/div>$/g, '')); } });
    endL(); endT(); return '<div class="trbody">'+out.join('')+'</div>';
  }
  const t = raw.replace(/\s+/g, ' ');
  const sents = t.split(/(?<=[.!?])\s+(?=[A-Z(])/).filter(x => !/clicking on this feature|Deselect it to stop|selecting Activate/i.test(x));
  if (t.length < 200) return '<div class="trbody"><p>'+lead(sents.join(' '))+'</p></div>';
  const out = []; let para = [], list = null;
  const flush = () => { if (para.length) out.push('<p>'+lead(para.join(' '))+'</p>'); para = []; };
  const endList = () => { if (list && list.length) out.push('<ul class="tl">'+list.map(x => '<li>'+esc(x)+'</li>').join('')+'</ul>'); list = null; };
  sents.forEach(x => {
    const m = x.match(/^(.*\bfollowing[^:]*:)\s*(.+)$/);
    if (m) { endList(); para.push(m[1]); flush(); list = [m[2]]; return; }
    if (list) { if (/^(You can use this|You regain|Once you|This feature|Starting at|When you reach|At \d)/.test(x)) { endList(); } else { list.push(x); return; } }
    if (para.length >= 2 || para.join(' ').length > 170 || /^(Additionally|In addition|Also|Once you|Starting at|Beginning at|When you reach|You can use this|You regain)/.test(x)) flush();
    para.push(x);
  });
  endList(); flush();
  return '<div class="trbody">'+out.join('')+'</div>';
}
// Traits tab: filter card, then traits grouped by where they come from (species, each class with Battle Master
// maneuvers, feats and weapon masteries, background). Class texts fill in level-based numbers (fillTpl).
// Classes and subclasses the sheet has no special tracking for yet: their features still show (as text, below),
// but nothing counts their uses. One short note on the Traits tab says so. '' when everything is covered.
function supportNote(){
  const mods = typeof CLASS_MODULES === 'object' ? CLASS_MODULES : {};
  const plain = [];
  DATA.classes.forEach(k => { const m = mods[k.name];
    if (!m) plain.push(k.name);
    else if (k.sub && Array.isArray(m.subs) && !m.subs.some(x => k.sub.includes(x))) plain.push(k.sub.replace(/\s*\(.*\)/, '')+' ('+k.name+')'); });
  if (!plain.length) return '';
  const list = plain.length === 1 ? plain[0] : '{{gear.traits.and list='+plain.slice(0, -1).join(', ')+' last='+plain[plain.length-1]+'}}';
  return '<section class="card supnote"><p class="small" style="margin:0">{{gear.traits.supportNote list='+esc(list)+'}}</p></section>';
}
// A feature's or feat's picked options (compact opts: Divine Order → Thaumaturge, Metamagic → Quickened Spell): their
// names after the level on the folded row (" · Thaumaturge", escaped), and each one's text as its own paragraph
// under the feature's ("Thaumaturge. You know one extra cantrip…", traitBody makes the name bold).
const optNames = f => f && Array.isArray(f.opts) && f.opts.length ? ': '+esc(f.opts.map(o => o.n).join(', ')) : '';
const withOpts = f => String(f.text || '') + (Array.isArray(f.opts) ? f.opts.map(o => '\n' + o.n + (o.t ? '. ' + o.t : '')).join('') : '');
// the Traits filter bar (#198 item 15): All, then "How you use it" and "From" as group chips with popovers (filterBar, §8b)
const trSrcs = () => [['species', '{{gear.traits.species2}}']].concat(DATA.classes.map(k => [k.name, esc(k.name)])).concat([['feats','{{gear.traits.feats2}}'],['background','{{gear.traits.background2}}']]);
const trBar = (srcs, f, so) => filterBar('trclr', [
  { id: 'trkind', label: '{{gear.traits.gUse}}', act: 'trf', attr: 'data-f', sel: f, items: [['A','{{gear.traits.action2}}'],['B','{{gear.traits.bonus2}}'],['R','{{gear.traits.reaction2}}'],['P','{{gear.traits.passive2}}']] },
  { id: 'trsrc', label: '{{gear.traits.gFrom}}', act: 'trs', attr: 'data-f', sel: so, items: srcs }]);
// The class icons (#682, Menno 9 Dec): a class's emoji in a span that names its own drawing (web/icons.js swaps it for
// the sprite's cls-<class>; without icons.js the emoji stays). Classes without a drawing keep classEmo's emoji.
const classIc = name => '<span class="clsic"'+(CLASS_EMOJI[name] ? ' data-ic="cls-'+name.toLowerCase()+'"' : '')+' aria-hidden="true">'+classEmo(name)+'</span>';
// one row per class: icon, class with its subclass under it (text only), its level on the right (Traits and Grow)
const classRows = () => '<ul class="clsrows">'+DATA.classes.map(k => '<li>'+classIc(k.name)+'<span class="clsn"><b>'+esc(k.name)+'</b>'
  +(k.sub ? '<span class="clssub">'+esc(k.sub.replace(/\s*\(.*\)/, ''))+'</span>' : '')+'</span><span class="clslv">{{sheet.character.level level='+esc(k.level)+'}}</span></li>').join('')+'</ul>';
// "Your character", top of the Traits tab (#682; it replaced the long class line, #198 item 10): total level and
// proficiency bonus, then the class rows
const whoCard = () => '<section class="card trwho"><h2><span class="emo" aria-hidden="true">👤</span>{{sheet.character.title}}</h2>'
  +'<p class="whosum">{{sheet.character.sum level='+esc(D.totalLevel)+' pb='+sgn(D.pb)+'}}</p>'+classRows()+'</section>';
function traitsPanel(){
  // (each row in a .dgr box with its grip, outside the summary so a tap on it doesn't fold; key: the name as a slug, #681)
  // (a name twice in one card, like Weapon Mastery from a class and a feat, gets "~2")
  const trName = h => (/<span class="trn">([^<]*)<\/span>/.exec(h) || ['', ''])[1];
  const trKeys = rows => { const seen = {}; return rows.map(h => { const k = trName(h).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 56); seen[k] = (seen[k] || 0) + 1; return { h, k: seen[k] > 1 ? k + '~' + seen[k] : k }; }); };
  const sec = (emo, title, src, rows) => rows.length ? '<section class="card trsec" data-src="'+esc(src)+'"><h2><span class="emo" aria-hidden="true">'+emo+'</span>'+title+'</h2><div class="trlist" data-gl="tr:'+esc(src)+'">'
    + listSort(trKeys(rows), 'tr:'+src, r => r.k).map(r => '<div class="trdrag dgr" data-gk="'+r.k+'">'+dragGrip(r.k, trName(r.h))+r.h+'</div>').join('')+'</div></section>' : '';
  const srcs = trSrcs();
  const cls = DATA.classes.map(k => sec(classEmo(k.name), '{{gear.traits.class name='+esc(k.name)+'}} '+esc(k.level)+(k.sub?' ('+esc(k.sub.replace(/\s*\(.*\)/,''))+')':''), k.name,
      k.features.map(f => traitRow(f.name, fillTpl(withOpts(f), k.level), k.name, '{{gear.traits.level level='+esc(f.level)+'}}'+optNames(f)))
      .concat(k.name==='Fighter' && D.maneuvers.length && D.superiorityDice ? [traitRow('Maneuvers', '{{plain:gear.traits.saveDcWhenA dc='+D.maneuverDC+' n='+D.superiorityDice.max+' die='+D.superiorityDice.die+' list='+D.maneuvers.map(m => m.name).join(', ')+'}}', k.name)]
        .concat(D.maneuvers.map(m => traitRow(m.name, m.text, k.name, 'maneuver'))) : []))).join('');
  const f = ui.trF || [], so = ui.trS || [];

  const finder = '<section class="card spfind trfind"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🔎</span>{{gear.traits.findATrait}}</h2><button class="btn small" data-act="trall">'+(ui.trOpen ? '{{gear.traits.foldAll}}' : '{{gear.traits.openAll}}')+'</button></div>'
    + '<input id="trq" class="qrsearch" type="search" enterkeyhint="search" placeholder="{{attr:gear.traits.searchFlightRestAdvantage}}" autocomplete="off" value="'+esc(ui.trQ||'')+'">'
    + trBar(srcs, f, so)
    + '<p class="small muted trnone" hidden>{{gear.traits.noTraitMatchesClear}}</p></section>';
  return whoCard() + supportNote() + finder
    + sec('🍀', '{{gear.traits.species3 name='+esc(DATA.race.name)+'}}', 'species', DATA.race.traits.map(t => traitRow(t.name, t.text, 'species')))
    + cls
    + sec('🏅', esc('{{plain:gear.traits.featsMasteries}}'), 'feats', D.realFeats.map(x => traitRow(x.name, withOpts(x), 'feats', x.opts ? optNames(x).replace(/^: /, '') : undefined))
        .concat(Object.keys(D.masteries||{}).length ? [traitRow('{{gear.traits.weaponMasteries}}', Object.entries(D.masteries).map(([w,m]) => w+' ('+m+')').join(', '), 'feats')] : []))
    + '<section class="card trsec" data-src="background"><h2><span class="emo" aria-hidden="true">🎖️</span>{{gear.traits.background3}} '+esc(DATA.background?DATA.background.name:'—')+'</h2>'+(PACK.backgroundBlurb ? '<p class="muted" style="margin:0">'+PACK.backgroundBlurb()+'</p>'
      // a 2014 background: skills and languages or tools, and its own feature (no Origin feat), with D&D Beyond's text
      : D.ed === 2014 && DATA.background && DATA.background.feat ? '<p class="muted" style="margin:0">{{gear.traits.bg2014}}</p><p style="margin:6px 0 0"><b>'+esc(DATA.background.feat)+'.</b> '+esc(ftText(DATA.background.ftext || ''))+'</p>'
      : '<p class="muted" style="margin:0">'+esc((DATA.background && DATA.background.text) || '{{plain:gear.traits.skillsAToolAnd}}')+'</p>')+'</section>';
}
// show / hide traits for the search and chips (no repaint, so open traits stay open); a search of 3+ letters opens
// the traits it finds
function filterTraits(){
  const panel = document.querySelector('[data-panel="traits"]'); if (!panel) return;
  const q = (ui.trQ||'').trim().toLowerCase(), f = ui.trF || [], so = ui.trS || [];
  let any = false;
  panel.querySelectorAll('.trsec').forEach(secEl => {
    const srcOk = !so.length || so.includes(secEl.dataset.src);
    let n = 0;
    secEl.querySelectorAll('.tr').forEach(t => {
      const on = srcOk && (!f.length || f.some(k => t.dataset.k.includes(k))) && (!q || q.split(/\s+/).every(w => t.dataset.q.includes(w)));
      t.hidden = !on; if (t.parentElement.classList.contains('trdrag')) t.parentElement.hidden = !on; if (on) n++;
      if (q.length >= 3 && on) t.open = true;
    });
    const plain = !secEl.querySelector('.tr');   // background card: no rows, shows only with no type filter and no search
    secEl.hidden = plain ? !(srcOk && !f.length && !q) : !n; if (!secEl.hidden) any = true;
  });
  const none = panel.querySelector('.trnone'); if (none) none.hidden = any;
}
// Traits filter: bind the search box (once per box, saved to ui.trQ as you type) and apply the filters
function bindTraits(){
  const inp = $('#trq'); if (inp && !inp._b) { inp._b = true; inp.addEventListener('input', () => { ui.trQ = inp.value; saveUi(); filterTraits(); }); }
  filterTraits();
}


