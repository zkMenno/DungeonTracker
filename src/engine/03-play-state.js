// ── §3 Play state: S, saved per device and to the page db; resets to D&D Beyond's numbers after each sync ───
// S is everything that changes at the table (HP, uses, spent items, coins, hit dice, added items). It is saved to
// localStorage at once (key SKEY) and to the page db doc PLAY_DOC 800 ms later; bootStore() (§17) connects the db and
// takes in changes from other devices. A sync (new DATA.syncedAt) starts S over from freshState().
// Each field carries its last change time (S.at), so trackers from two devices merge field by field (mergeState).
// Defines: VIEW, SKEY, playNum, S, save, keepLocal, deviceFull, playToast, resClamp, coinsSettle, spentCap, PLAY_BYTES, playBytes, playFits, DIRTY, DIRTY_MEM, dirtyAt, DB (set by bootStore), PLAY_DOC, mergeState, hpFresh, sameState, seeTimes, PREV,
//   SENT_MARK, SENT, sending, landed, unmarked, allSent (saves without an answer, #1319), OLD, SINCE, LEFT, carryOver (unsent changes that go over a full sync made elsewhere, #1317),
//   stampChanges, pushPlay, PLAY_TRIES, newerSync, syncedElsewhere, ui + saveUi + UI_KEY (this device's view prefs, per
//   character), PREF_MAX, PREF_UI, PREF_SPEC, keepPref, PREF_READY, prefPull, prefApply, prefDiceIn,
//   prefYield, prefRemote (the settings that follow the player, S.pref, #630), PREF_ACCT, PREF_CH, keepAcct, PREF_OLD, prefOld,
//   ACCT, prefNow, prefLast (#699 slice B: the account's settings, below), ARROW_N, plainAmmo, HEAL_POTION, healPotion, COINS, PLAN_MAX, keepPlan, planAb, planAbAdd, planRoom, planTake, PLAN0, freshState, normalizeState,
//   hdTo, hdRest (spending and resting hit dice: the ledger S.hdl, spec below), addTake (an older sync's added items, §2 S.addm),
//   IFX_MAX, IFX0, keepIfx, keepIfxEntry (the item effects the player turned on, S.ifx, #627), mapTake (one kept map merged entry by entry),
//   CMB_MAX, CMB_X, CMB_ID, keepCmb, keepCmbEntry, cmbLive, CMB0 (the player's own combos, S.cmb, #932).
// Uses (settings, at run time): Skin (web/sw-register.js), sndPrefs, SND_KEY, sndP (§6d), cdLoad, cdEntry, cdSave,
//   CD_MAX (§6), rollSpeed (§5), render (§13), paintMenu, menuOpen (§18).
// Uses: DATA, D, RES, DDB_INV, useKey (§11, at run time), ADDED, ADDM0, addSettle, addClean, addRows, addTime, addedMoved, GEAR, STORE_SFX, keepAdded, keepGear, gearFlat, gearEff, gearMoved, mergeAdded, ls (§2); paintChanges (§10), takeRemote (§17) and addedChanged (§11), called lazily
//   from save() / pushPlay().
// Web app: a sheet someone shared with you opens read-only (VIEW). It shows their live tracker, keeps nothing on
// this device (so it never mixes with your own tracker for the same character) and blocks every control that changes it.
const VIEW = !!(window.SHEET.mine === false);
// localStorage key for S; a shared sheet and a private copy of one get their own keys (STORE_SFX, §2), apart from
// your own sheet of the same character
const SKEY = PACK.id+'-play-' + DATA.id + STORE_SFX;
// Consumables are counted one way: S.spent[item name] = how many were used at the table since the sync (negative when
// some were added), so what's left = the inventory quantity − spent. Arrows and healing potions work like any other item.
const ARROW_N = (DATA.inventory.find(i => /^Arrows?$/.test(i.name)) || {name:'Arrows'}).name;   // plain arrows, as D&D Beyond names them
// The plain (non-magic) ammunition for each weapon ammo kind (w.ammoKind, §1), as D&D Beyond (2014 names: "Crossbow
// Bolts", "Sling Bullets", "Blowgun Needles") or the 2024 item list ("Bolts", "Bullets, Sling", "Needles") names it.
// Firearm bullets are a different item, so they don't match. Looked up at use time, because ➕ Add item can add the
// ammunition after the page loaded. Arrows keep ARROW_N, which the arrow counter and Recover share.
const PLAIN_AMMO = { Bolt: [/^(?:Crossbow )?Bolts?(?:, Crossbow)?$/, 'Bolts'], Bullet: [/^(?:Sling )?Bullets?(?:, Sling)?$/, 'Bullets, Sling'],
  Needle: [/^(?:Blowgun )?Needles?(?:, Blowgun)?$/, 'Needles'] };
// the plain ammunition item name for ammo kind k ('Arrow', 'Bolt', 'Bullet', 'Needle'); null for anything else
const plainAmmo = k => { if (k === 'Arrow') return ARROW_N; const a = PLAIN_AMMO[k]; if (!a) return null;
  const i = DATA.inventory.find(x => a[0].test(x.name) && !(x.bonus > 0) && !(x.xdmg || []).length); return i ? i.name : a[1]; };
// healing potions → their dice (2024 names and D&D Beyond's "Potion of Healing (Greater)" style)
const HEAL_POTION = { '':[2,4,2], greater:[4,4,4], superior:[8,4,8], supreme:[10,4,20] };
const healPotion = n => { const m = String(n).match(/^Potion of (?:(Greater|Superior|Supreme) )?Healing(?: \((Greater|Superior|Supreme)\))?$/i); return m ? HEAL_POTION[(m[1]||m[2]||'').toLowerCase()] : null; };
// [key, name, value in copper]
const COINS = [['pp','Platinum',1000],['gp','Gold',100],['ep','Electrum',50],['sp','Silver',10],['cp','Copper',1]];
// a stored count as a number: anything else (a string, NaN, missing) is 0. Trackers come from storage, other devices
// and the server, so every counter read in this file goes through it.
const playNum = v => (Number.isFinite(+v) ? +v : 0);
const cloneState = typeof structuredClone === 'function' ? s => structuredClone(s) : s => JSON.parse(JSON.stringify(s));
// The conditions (§12b): [name, D&D Beyond condition id, emoji]. Exhaustion is D&D Beyond's id 4, with a level
// (DATA.exhaustion). Here and not in §12b because freshState() needs them while this section loads.
const CONDS = [['Blinded',1,'🙈'], ['Charmed',2,'💞'], ['Deafened',3,'🙉'], ['Frightened',5,'😱'], ['Grappled',6,'🤼'],
  ['Incapacitated',7,'💫'], ['Invisible',8,'👻'], ['Paralyzed',9,'🧊'], ['Petrified',10,'🗿'], ['Poisoned',11,'🤢'],
  ['Prone',12,'🛌'], ['Restrained',13,'⛓️'], ['Stunned',14,'😵'], ['Unconscious',15,'💤']];
const COND_EMO = Object.fromEntries(CONDS.map(c => [c[0], c[2]]));
// the conditions D&D Beyond had at the last sync (ids kept by compact(), §1) as {name: true}
const condStart = () => Object.fromEntries(CONDS.filter(c => (DATA.conditions || []).includes(c[1])).map(c => [c[0], true]));
// ── The Grow tab's plan (§11b): S.plan ──
// A per-character plan the player makes on the Grow tab (Menno, 4 Nov): the ★ pathway ("path": "all:<class>" or "mix")
// and per-level marks, keyed "<class>|<class level>|<kind>": asi ("asi" or "feat"), ab (the ability an ASI raises:
// "wis" for +2, or two abilities "wis+cha" for +1 each, in ABIL order; #22, Menno 11 Nov), feat, sub (the subclass to
// pick), aim (spells or actions to go for). Plain text only. It lives in the tracker, so it reaches the owner's other devices
// through the db (merged entry by entry like the other maps, MAP_KEYS below) and a party viewer sees it read-only. It
// isn't D&D Beyond's data and isn't play to reset, so like the added items (§2 ADDED) a sync keeps it: freshState()
// starts from this device's saved plan, with the entries' change times (so a sync on one device doesn't undo a newer
// plan edit made on another). PLAN_MAX caps it (the play record's server limit is 256 KB): entries, text length.
const PLAN_MAX = { n: 60, t: 60, aim: 140 };
// a class name in a key or path: anything but "|", "<" and control characters, 30 at most, not starting with a space
// (homebrew "Artificer (UA)", accented names; review of 4 Nov)
const PLAN_CLS = '[^|<\\s\\u0000-\\u001f\\u007f][^|<\\u0000-\\u001f\\u007f]{0,29}';
const PLAN_KEY = new RegExp('^(' + PLAN_CLS + ')\\|(\\d{1,2})\\|(asi|ab|feat|sub|aim)$'), PLAN_PATH = new RegExp('^all:' + PLAN_CLS + '$');
// is a mark for a class level the character already has (or passed)? Those are done: dropped (review of 4 Nov)
const planReached = m => { const k = (DATA.classes || []).find(c => c.name === m[1]); return !!k && +m[2] <= (+k.level || 0); };
// an ASI's abilities (the "ab" mark) in its one stored form: '' (cleared), "wis" (+2), or two different abilities in
// ABIL order joined by "+" (+1 each; "cha+wis" comes back as "wis+cha"); null for anything else (dropped)
const planAb = v => { if (v === '') return ''; const a = String(v).toLowerCase().split('+');
  if (a.length === 1) return ABIL.includes(a[0]) ? a[0] : null;
  if (a.length !== 2 || a[0] === a[1] || !a.every(x => ABIL.includes(x))) return null;
  return a.sort((x, y) => ABIL.indexOf(x) - ABIL.indexOf(y)).join('+'); };
// what a stored "ab" mark adds to each ability: {wis: 2} or {wis: 1, cha: 1}; {} for none
const planAbAdd = v => { const a = planAb(v || ''), out = {}; if (!a) return out; const p = a.split('+'); p.forEach(x => { out[x] = p.length === 1 ? 2 : 1; }); return out; };
// A clean plan from anything (storage, the db, another device): known keys, short single-line text with no "<",
// levels 1–20 not reached yet, at most PLAN_MAX.n entries. '' stays (an entry cleared on purpose, so the clearing merges
// like any other change) until the plan is full: then the oldest cleared ones go first. The cut is the same on every
// device whatever order the keys came in (review of 4 Nov: two devices over the cap rewrote the db against each other):
// path first, then marks with text, then cleared ones; within each the newest change time (at, S.at's "plan.<key>")
// first, then by key.
function keepPlan(p, at){
  const out = {}, keep = []; if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  const t = k => { const v = at && +at['plan.' + k]; return Number.isFinite(v) ? v : 0; };
  Object.keys(p).slice(0, 400).forEach(k => {
    let v = p[k]; if (typeof v !== 'string') return;
    // (a path is checked as it came: one with "<" or control characters in it is refused, not cleaned)
    if (k === 'path') { if (v === '' || v === 'mix' || PLAN_PATH.test(v)) keep.push([k, v]); return; }
    v = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/</g, '‹').replace(/\s+/g, ' ').trim();
    const m = k.match(PLAN_KEY), l = m ? +m[2] : 0; if (!m || l < 1 || l > 20 || planReached(m)) return;
    if (m[3] === 'asi') { if (['', 'asi', 'feat'].includes(v)) keep.push([k, v]); return; }
    if (m[3] === 'ab') { const a = planAb(v); if (a != null) keep.push([k, a]); return; }   // anything else: dropped
    keep.push([k, v.slice(0, m[3] === 'aim' ? PLAN_MAX.aim : PLAN_MAX.t)]);
  });
  const rank = ([k, v]) => (k === 'path' ? 0 : v ? 1 : 2);
  keep.sort((a, b) => rank(a) - rank(b) || t(b[0]) - t(a[0]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, PLAN_MAX.n).forEach(([k, v]) => { out[k] = v; });
  return out;
}
// ── Item effects the player turns on (§11 itemFxMods, #627): S.ifx ──
// Menno, 3 Dec: D&D Beyond applies nothing for a homebrew item without modifiers (his Harkon's Bite), so the player
// picks the item's effects here: per item (its D&D Beyond definition id) {on: 1 (the effects of src/effects/items.json
// are on), o: the option picked ("werewolf"), f: 1 (its beast form is on), c: [[target, n], …] (their own +N effects)}.
// It isn't play to reset: like the Grow plan a sync keeps it (Menno, 3 Dec 01:15: "a synced play-state field that
// survives a D&D Beyond sync"), merged per item between devices (MAP_KEYS), the later change winning.
// IFX_MAX caps it (the play record's server limit is 256 KB); IFX_T: what a custom effect can add to.
const IFX_MAX = { n: 30, c: 6, v: 10 };
const IFX_T = ['ac', 'saves', 'checks', 'str', 'dex', 'con', 'int', 'wis', 'cha'];
// a clean entry from anything (storage, the db, another device); null when nothing is left in it
function keepIfxEntry(e){
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const out = {};
  if (e.on === 1 || e.on === true) out.on = 1;
  if (typeof e.o === 'string' && /^[a-z0-9-]{1,30}$/.test(e.o)) out.o = e.o;
  if ((e.f === 1 || e.f === true) && out.o) out.f = 1;
  const c = (Array.isArray(e.c) ? e.c : []).filter(x => Array.isArray(x) && IFX_T.includes(x[0]) && Number.isInteger(x[1]) && x[1] && Math.abs(x[1]) <= IFX_MAX.v)
    .slice(0, IFX_MAX.c).map(x => [x[0], x[1]]);
  if (c.length) out.c = c;
  return Object.keys(out).length ? out : null;
}
// a clean map: definition ids (digits) only, at most IFX_MAX.n items, the same cut on every device (by id)
function keepIfx(m){
  const out = {}; if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
  // (junk entries don't count towards the cap: the first IFX_MAX.n clean ones of at most 400 ids are kept; Gemini, 3 Dec)
  Object.keys(m).filter(k => /^\d{1,12}$/.test(k)).sort().slice(0, 400).forEach(k => { if (Object.keys(out).length >= IFX_MAX.n) return; const e = keepIfxEntry(m[k]); if (e) out[k] = e; });
  return out;
}
// ── The player's own combos (§9b, #932): S.cmb ──
// Menno, 16 Dec: "make it so that a user can create their own: pick an action, bonus action and reaction and have it
// be a set." Per combo, by its id "my-" + 6 letters or digits (never an automatic or pack id): {t: the player's own
// title or "" (the card names it from its picks then; never stored unless renamed, D3), a, b, r: the Action, Bonus
// action and Reaction pick, each [kind, name] or null, c: when it was made}. Kinds: w a weapon, s a spell, a a D&D
// Beyond action, x a basic one (CMB_X). Picks go by name, like favourites. Like the item effects it isn't play to
// reset: a sync keeps it, merged per combo between devices (MAP_KEYS), the later change winning. A deleted combo is
// "" (like a cleared plan mark), so the delete merges too; deletes are never trimmed (an id is only made by New), but
// the map holds at most CMB_MAX.keys ids (New is refused past it). Spec: project doc claude/custom-combos-spec.md.
const CMB_MAX = { n: 12, t: 40, name: 60, keys: 200 };
const CMB_X = ['dash', 'disengage', 'dodge', 'help', 'potion'];
const CMB_ID = /^my-[a-z0-9]{6}$/;
// a plain one-line text of at most n characters with no "<" (the server refuses tag-like text), else undefined
const cmbTxt = (v, n) => typeof v === 'string' && v.length <= n && !/[<\n\r]/.test(v) && v.trim() === v ? v : undefined;
// a clean combo from anything; "" (deleted) stays ""; null when it is junk
function keepCmbEntry(e){
  if (e === '') return '';
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const pick = v => { if (v == null) return null;
    if (!Array.isArray(v) || v.length !== 2 || !['w', 's', 'a', 'x'].includes(v[0])) return undefined;
    const n = cmbTxt(v[1], CMB_MAX.name); return n && (v[0] !== 'x' || CMB_X.includes(n)) ? [v[0], n] : undefined; };
  const t = e.t == null ? '' : cmbTxt(e.t, CMB_MAX.t), a = pick(e.a), b = pick(e.b), r = pick(e.r), c = +e.c;
  if (t === undefined || a === undefined || b === undefined || r === undefined || !(Number.isFinite(c) && c > 0)) return null;
  if ([a, b, r].filter(Boolean).length < 2) return null;   // at least two of the three (D4)
  return { t, a, b, r, c };
}
// a clean map: known ids only, at most CMB_MAX.keys of them, at most CMB_MAX.n live combos (the oldest kept: the same
// cut on every device, by time made, then id)
function keepCmb(m){
  const out = {}; if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
  const ok = Object.keys(m).filter(k => CMB_ID.test(k)).sort().map(k => [k, keepCmbEntry(m[k])]).filter(([, e]) => e !== null);
  let live = 0;
  ok.sort(([ka, a], [kb, b]) => (a === '') - (b === '') || (a.c || 0) - (b.c || 0) || (ka < kb ? -1 : 1))
    .forEach(([k, e]) => { if (Object.keys(out).length >= CMB_MAX.keys) return; if (e !== '') { if (live >= CMB_MAX.n) return; live++; } out[k] = e; });
  return out;
}
// the live combos of map m, oldest first: [[id, combo], …]
const cmbLive = m => Object.keys(m || {}).filter(k => m[k] && typeof m[k] === 'object').sort((a, b) => m[a].c - m[b].c || (a < b ? -1 : 1)).map(k => [k, m[k]]);
// may plan p take a new mark k with text v? No when it is full of marks with text (cleared ones make room)
const planRoom = (p, k, v) => !v || !!(p && p[k]) || Object.keys(p || {}).filter(x => x !== k && p[x]).length < PLAN_MAX.n;
// ── The player's settings: S.pref (#630) ──
// Menno, 3 Dec: a player's settings follow them to every device. They live per character in this play record (one
// entry per setting, merged like the plan: MAP_KEYS, the later change wins), and a D&D Beyond sync keeps them (PLAN0,
// planTake). What syncs: ☰ settings, dice picks and order, every reorder and pin (the PREF_UI keys of ui, below; units
// already follow the sheet on the server, §3b), the look and light/dark (web/sw-register.js Skin: skin, theme,
// lookDice, asked), sounds on and volume (§6d: snd), and the player's own dice sets this character has picked (§6
// THE SET FORMAT: myDice). What stays on the device: the rest of ui (the tab bar at the bottom and other screen-size
// things, the open tab, filters and searches, open cards, the roll mode for the next roll, recent HP amounts), the
// uploaded sounds (IndexedDB) and zoom.
// #699 slice B (Menno, 8 Dec): the look, light/dark, sounds, dice and the roll and sort choices moved to the account
// (PREF_ACCT, below); S.pref keeps the orders, pins and favourites, and gained the coins in use and the table rolls go to.
// The play record is shown to the party on a shared sheet, so nothing here is more than the player's own choices
// (a dice set's name is the only text they typed: §6's 24 plain characters).
// Each value is checked on the way in (keepPref): a known key, the right type, short text, short lists; anything else
// is dropped (the device's own value or the default applies). PREF_MAX caps it all well under the server's limit.
const PREF_MAX = { list: 300, text: 160, keys: 60, entry: 8000, all: 32000 };
// the checks: a value → its clean form, or undefined to drop it
const prefText = re => v => (typeof v === 'string' && re.test(v) ? v : undefined);
const prefBool = v => (typeof v === 'boolean' ? v : undefined);
// (no "<" anywhere: the server refuses a tracker with markup in it, ddb_utils.js assertNoMarkup, and a card title can
// carry homebrew text from D&D Beyond)
const prefList = v => (Array.isArray(v) ? v.slice(0, PREF_MAX.list).filter(x => typeof x === 'string' && x.length <= PREF_MAX.text && !x.includes('<')) : undefined);
const prefKey = prefText(/^[a-z][a-z0-9_-]{0,40}$/);   // a dice set or look key ('rv_stake'; 'my-<id>' for the player's own sets)
// a map of short keys to values checked by f (an empty or broken one is dropped)
const prefMap = f => v => { if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined; const o = {};
  Object.keys(v).slice(0, PREF_MAX.keys).forEach(k => { const x = k.length <= 60 && !/^__|</.test(k) ? f(v[k]) : undefined; if (x !== undefined) o[k] = x; });
  return Object.keys(o).length ? o : undefined; };
const prefWord = prefText(/^[a-z]{1,12}$/);
// prefMap, but an emptied map stays {} (so taking the last entry out reaches S.pref; prefPull only copies what's there)
const prefMapE = f => v => (v && typeof v === 'object' && !Array.isArray(v) ? prefMap(f)(v) || {} : undefined);
// the emoji a player may pick for an item (#802, Gear tab Edit menu → Pick emoji): only these are kept (no free text)
const GEAR_EMO = ['⚔️','🗡️','🪓','🏹','🛡️','🪄','🔮','📜','📖','🧪','⚗️','🫗','🍞','🍻','🎒','👝','💰','🪙','🔑','🗝️','🧰','🛠️','🔨','🕯️','🏮',
  '🧭','🎵','🎻','🎲','💀','✨','🔥','❄️','⚡','🍄','🌿','🪶','👢','⛓️','🎁'];
const PREF_UI = { rolling: prefText(/^(auto|throw|own)$/), askAdv: prefBool, rollSpeed: prefWord, othersDice: prefBool,
  growN: v => (Number.isInteger(v) && v >= 1 && v <= 10 ? v : undefined), qrSort: prefWord, skSort: prefWord,
  dice: prefKey, diceAuto: prefBool, dicePrompted: prefBool, diceBySkin: prefMap(prefKey), diceOrder: prefList, diceGroupOrder: prefList,
  secOrder: prefMap(prefList), wOrder: prefList, skOrder: prefList, spFav: prefList, cbFav: prefList, cbName: prefMapE(v => (typeof v === 'string' && v.trim() && v.length <= CMB_MAX.t && !/[<\n\r]/.test(v) ? v : undefined)), gearFav: prefList,
  gearOrd: prefMapE(prefList), gearEmo: prefMapE(v => (GEAR_EMO.includes(v) ? v : undefined)), qrFav: prefList, qrOrder: prefList, favs: prefList };
const PREF_SPEC = Object.assign({}, PREF_UI, { skin: prefKey, theme: prefText(/^(light|dark|auto)$/), lookDice: prefMap(prefKey), asked: prefBool,
  snd: v => (v && typeof v === 'object' ? { on: v.on === true, vol: Number.isFinite(+v.vol) && v.vol !== null && v.vol !== '' ? Math.max(0, Math.min(100, Math.round(+v.vol))) : 50 } : undefined),
  // (only the shape here: §6 cdEntry checks each set in full when it's used, prefApply)
  myDice: v => { if (!Array.isArray(v)) return undefined; const o = v.slice(0, 10).filter(e => e && typeof e === 'object' && typeof e.id === 'string' && /^[a-z0-9]{6}$/.test(e.id)
    && JSON.stringify(e).length <= 600 && !JSON.stringify(e).includes('<')).map(e => JSON.parse(JSON.stringify(e))); return o; } });   // ([] too: a set deleted stays deleted)
// #699 slice B (Account prefs, Menno 8 Dec, D3 a): the look, light/dark, sounds, dice and how you roll and sort are the
// account's now (PREF_ACCT: server/pb_hooks/prefs_utils.js PU.KEYS, built into the engine, minus the DM screen's three
// switches), one set for all the player's characters: on the owner's signed-in sheet they go to and come from the account
// (ACCT, below), elsewhere they stay on the device. S.pref keeps only what follows each character (orders, pins,
// favourites), plus the coins in use (§19) and the table rolls go to (§23), which were per device until now.
const PREF_ACCT = PU.KEYS.filter(k => k in PREF_SPEC);
const PREF_CH = { coinUse: prefList, rollTable: prefText(/^[a-z0-9]{1,30}$/) };
Object.assign(PREF_UI, PREF_CH); Object.assign(PREF_SPEC, PREF_CH);
// the account keys of any map, cleaned by the server's own checks (PU.check: one source, #535)
const keepAcct = o => PU.check(Object.fromEntries(PREF_ACCT.filter(k => o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)).map(k => [k, o[k]]))).p;
// The account keys an older version kept in this character's S.pref, with their change times, read raw (from this
// device's copy, PLAN0, and from the stored record, planTake / takeRemote) before keepPref drops them: the account gets
// them once per device (ACCT's timed seed), and the newer time wins there (PU.merge), so a look changed offline on the
// old version still counts. pref, at: a raw S.pref and S.at.
const PREF_OLD = { p: {}, at: {} };
function prefOld(pref, at){
  const p = keepAcct(pref), t = at && typeof at === 'object' ? at : {};
  Object.keys(p).forEach(k => { const n = +t['pref.' + k] > 0 ? +t['pref.' + k] : 0;
    if (!(k in PREF_OLD.p) || n > (PREF_OLD.at[k] || 0)) { PREF_OLD.p[k] = p[k]; if (n) PREF_OLD.at[k] = n; else delete PREF_OLD.at[k]; } });
}
// A clean settings map from anything (storage, the db, another device). Over PREF_MAX.all, the biggest entries go first
// (the same cut on every device, whatever order the keys came in).
function keepPref(p){
  const out = {}; if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  const size = v => new TextEncoder().encode(JSON.stringify(v)).length;
  Object.keys(PREF_SPEC).forEach(k => { if (!Object.prototype.hasOwnProperty.call(p, k) || PREF_ACCT.includes(k)) return;   // (the account's: #699)
    const v = PREF_SPEC[k](p[k]); if (v !== undefined && size(v) <= PREF_MAX.entry) out[k] = v; });
  let all = size(out);
  Object.keys(out).sort((a, b) => size(out[b]) - size(out[a]) || (a < b ? -1 : 1)).forEach(k => { if (all > PREF_MAX.all) { all -= size(out[k]); delete out[k]; } });
  return out;
}
// This page's tracker replaces an older sync's stored copy (bootStore §17): the plan, the settings (S.pref, above) and
// the item effects (S.ifx, #627) and the player's own combos (S.cmb, #932) are the parts that aren't reset by a sync, so the stored copy's entries are merged in
// first, each the newer of the two by change time (an entry only one side has: kept unless the other side cleared it
// later), so an edit made on another device since this one last saw it isn't lost (review of 4 Nov). r: the stored
// tracker; changes S in place.
function planTake(r){
  if (!r || typeof r !== 'object') return;
  stampChanges();   // this device's unsaved changes get their times first
  const ra = r.at && typeof r.at === 'object' ? r.at : {}, fresh = !S.at.hp && S.hp === hpFresh(S);
  S.plan = keepPlan(mapTake(r, ra, 'plan', keepPlan(r.plan, ra)), S.at);
  prefOld(r.pref, ra);   // (#699: an older version's account keys, before they're dropped)
  S.pref = keepPref(mapTake(r, ra, 'pref', keepPref(r.pref)));
  S.ifx = keepIfx(mapTake(r, ra, 'ifx', keepIfx(r.ifx)));
  S.cmb = keepCmb(mapTake(r, ra, 'cmb', keepCmb(r.cmb)));   // the player's own combos (#932)
  addTake(r); if (fresh) S.hp = hpFresh(S);   // (HP nobody changed here since the sync: with the effects that came in, #1275)
  PREV = JSON.parse(JSON.stringify(S));
  prefRemote();   // settings from the stored copy reach this device (below)
}
// one kept map (key) of the stored tracker r (its clean copy rp, change times ra) merged into S's, entry by entry
function mapTake(r, ra, key, rp){
  const sp = S[key] || {}, out = {}, num = playNum;
  // (the item effects delete a removed entry, so its removal time is also a key: from either side's times; Gemini, 3 Dec)
  const gone = key === 'ifx' ? Object.keys(ra).concat(Object.keys(S.at)).map(f => /^ifx\.(\d{1,12})$/.exec(f)).filter(Boolean).map(x => x[1]) : [];
  new Set(Object.keys(rp).concat(Object.keys(sp), gone)).forEach(k => {
    // (a setting neither side ever changed, both untimed: the stored copy's, prefYield)
    const f = key + '.' + k, tm = num(S.at[f]), tr = num(ra[f]), theirs = tr > tm || (tr === tm && (!(k in sp) || (key === 'pref' && !tm && k in rp)));
    // the newer side's value; when it has none, the entry was removed there later (unless it has no time at all)
    const src = theirs ? rp : sp, other = theirs ? sp : rp;
    if (k in src) out[k] = src[k]; else if (!(theirs ? tr : tm) && k in other) out[k] = other[k];
    if (Math.max(tm, tr)) S.at[f] = Math.max(tm, tr);
    if (theirs && tr) { seeTimes({ at: { [f]: tr } }); if (r.by && typeof r.by[f] === 'string') S.by[f] = r.by[f]; }
  });
  return out;
}
// The same for the added items (§2 S.addm), which a sync keeps too: the stored copy's entries (settled on their own
// first: their times put back, an older page's change taken, what D&D Beyond now lists dropped) merged in entry by
// entry, the newer of the two by change time; an entry only one side has is kept. r: the stored tracker; changes S.
function addTake(r){
  const num = playNum, c = { addm: r.addm, added: r.added, at: {}, by: r.by && typeof r.by === 'object' ? Object.assign({}, r.by) : {} };
  Object.keys(r.at && typeof r.at === 'object' ? r.at : {}).forEach(k => { c.at[k] = num(r.at[k]); });
  if (!(c.addm && typeof c.addm === 'object')) delete c.addm;
  addSettle(c);
  const out = Object.assign({}, S.addm);
  Object.keys(c.addm).forEach(id => { const f = 'addm.' + id, tr = num(c.at[f]) || addTime(c.addm[id]);
    if (id in out && tr <= (num(S.at[f]) || addTime(out[id]))) return;
    out[id] = c.addm[id]; if (tr) { S.at[f] = tr; seeTimes({ at: { [f]: tr } }); }
    if (typeof c.by[f] === 'string') S.by[f] = c.by[f]; });
  S.addm = out; S.added = addRows(addClean(out), true); addSettle(S);
}
// this device's saved plan and settings (S.pref) and their change times, read before the play state like the added
// items (none for a shared sheet: the owner's come with their tracker)
const PLAN0 = (() => { if (VIEW) return { plan: {}, pref: {}, at: {} };
  try { const s = JSON.parse(localStorage.getItem(SKEY)) || {}, plan = keepPlan(s.plan, s.at), pref = keepPref(s.pref), at = {};
    prefOld(s.pref, s.at);   // (#699, above)
    [['plan', plan], ['pref', pref]].forEach(([m, o]) => Object.keys(o).forEach(k => { const t = s.at && +s.at[m + '.' + k]; if (Number.isFinite(t) && t > 0) at[m + '.' + k] = t; }));
    return { plan, pref, at };
  } catch (_) { return { plan: {}, pref: {}, at: {} }; } })();
// the same for the item effects (#627)
const IFX0 = (() => { if (VIEW) return { ifx: {}, at: {} };
  try { const s = JSON.parse(localStorage.getItem(SKEY)) || {}, ifx = keepIfx(s.ifx), at = {};
    // every item's change time, removed ones too (a removal must outlive a sync; Gemini, 3 Dec)
    Object.keys(s.at && typeof s.at === 'object' ? s.at : {}).forEach(f => { const t = +s.at[f]; if (/^ifx\.\d{1,12}$/.test(f) && Number.isFinite(t) && t > 0) at[f] = t; });
    return { ifx, at };
  } catch (_) { return { ifx: {}, at: {} }; } })();
// the same for the player's own combos (#932): this character's saved map and its change times
const CMB0 = (() => { if (VIEW) return { cmb: {}, at: {} };
  try { const s = JSON.parse(localStorage.getItem(SKEY)) || {}, cmb = keepCmb(s.cmb), at = {};
    Object.keys(cmb).forEach(k => { const t = s.at && +s.at['cmb.' + k]; if (Number.isFinite(t) && t > 0) at['cmb.' + k] = t; });
    return { cmb, at };
  } catch (_) { return { cmb: {}, at: {} }; } })();
// Play state as D&D Beyond has it right now (the reset point).
function freshState(){
  // dsS / dsF: death save successes and failures (0–3), only while HP is 0 (save() clears them once HP is back)
  // cond / exh: the conditions and exhaustion level (§12b), from D&D Beyond
  // part: the sync of some parts this tracker was played on (DATA.partAt, §21; '' for none), so other devices notice it
  return { stamp: DATA.syncedAt, part: DATA.partAt || '', hp: D.hpCur, temp: DATA.hp.temp, insp: DATA.inspiration, dsS: 0, dsF: 0, cond: condStart(), ctm: {}, exh: +DATA.exhaustion || 0,
    ...Object.fromEntries(RES.map(r => [r.key, r.used||0])),
    spent: {},
    hd: Object.fromEntries(D.hitDice.map(h => [h.cls, h.used])),
    hdl: Object.fromEntries(D.hitDice.map(h => [h.cls + '|@', { e: 0, n: h.used }])),   // the hit dice ledger (below)
    coins: Object.fromEntries(COINS.map(([k]) => [k, (DATA.currency||{})[k]||0])), coinLog: [], added: addRows(ADDM0.addm, true), addm: JSON.parse(JSON.stringify(ADDM0.addm)), gear: gearFlat(GEAR), active: {}, pet: {}, plan: Object.assign({}, PLAN0.plan), pref: JSON.parse(JSON.stringify(PLAN0.pref)), cmb: JSON.parse(JSON.stringify(CMB0.cmb)), ifx: JSON.parse(JSON.stringify(IFX0.ifx)),
    at: Object.assign({}, PLAN0.at, IFX0.at, CMB0.at, ADDM0.at) };   // (ifx: the item effects, kept like the plan, #627; addm: this device's added items, with their change times: a sync keeps them, §2 ADDM0)
}
// this device's saved state, unless D&D Beyond was synced since (then start fresh). A shared sheet keeps nothing
// here: it starts from D&D Beyond's numbers and shows the owner's tracker as soon as it arrives (§17); a copy an
// older version kept for it is removed.
if (VIEW) try { localStorage.removeItem(SKEY); } catch(_){}
// The item effects count from the start, so a tracker that starts over gets D&D Beyond's HP with them (#1275)
if (fxMoved()) { mergeAdded(); Object.assign(D, derive(DATA)); }
let S = VIEW ? null : ls.get(SKEY);
// A tracker from before a full sync, with changes the server doesn't have: carryOver (below) takes them along (#1317).
// Only where there is a server (not on a copy or a try-out sheet). since: when each field first got its unsent change
const OLD = S && !VIEW && !STORE_SFX && window.claude && typeof S.stamp === 'string' && S.stamp !== DATA.syncedAt && ls.get(SKEY + '-dirty')
  ? { s: S, base: ls.get(SKEY + '-base'), since: ls.get(SKEY + '-since') || {} } : null;
if (!S || S.stamp !== DATA.syncedAt) S = freshState();
// Until 21 Oct arrows and Potions of Healing had their own counters (S.arrows / S.potions = how many are left).
// Turn them into spent counts, so trackers saved by an older page (or another device still on it) carry over.
function migrateCounters(s){
  if (!s || typeof s !== 'object') return;
  const qty = n => DATA.inventory.filter(i => i.name === n).reduce((a,i) => a+(i.qty||0), 0);
  if (typeof s.arrows === 'number' || typeof s.potions === 'number') s.spent = Object.assign({}, s.spent);
  if (typeof s.arrows === 'number') { const v = qty(ARROW_N) - s.arrows; if (v) s.spent[ARROW_N] = (s.spent[ARROW_N]||0) + v; }
  if (typeof s.potions === 'number') { const v = qty('Potion of Healing') - s.potions; if (v) s.spent['Potion of Healing'] = (s.spent['Potion of Healing']||0) + v; }
  delete s.arrows; delete s.potions;
}
// ── Hit dice on two devices: the ledger S.hdl (Menno's go, 8 Nov 2026) ──
// SPEC. Why: S.hd[class] (hit dice spent) merged as one count per class, so two phones that each spent a d10 offline
//   both held 1 and the merge kept 1 (the same value on both sides looks like one change seen twice); and a long rest
//   on one phone met the other phone's older spend as "both changed it" and the two were added.
// What's stored: S.hdl, a map merged entry by entry like the other maps (MAP_KEYS: each entry, the newest change wins):
//   "<class>|@"        {e, n}  the class's reset point: its epoch e (a change time from the long rest or reset that
//                              made it; 0 = the sync) and how many dice were spent right after it (n)
//   "<class>|<device>" {e, n}  what that device (DEVICE) spent since reset point e, net of its undos (below 0 when it
//                              undid another device's die). Only that device ever writes its own entry.
//   Spent = the reset point's n + every device entry with the same e, kept within 0..the class's dice (hdlCount).
//   S.hd stays, always equal to that: the rest of the engine, the change list and older pages read it as before.
// Two devices: each only writes its own entry, so their spends never overwrite each other: 1 + 1 = 2 (hdTo).
// A long rest (hdRest, §18e): a new reset point for every class, e = a fresh change time, n = what is still spent.
//   Device entries of an older e stop counting, so spends the other phone made before it had the rest (offline
//   meanwhile) go with the rest: the rest is never undone, nothing is counted twice. That phone's next spend starts
//   its entry over at the new e. Two rests on two phones: the later one wins. (A spend on a phone that hadn't seen the
//   rest yet, even if made after it, counts as before it: the rest wins. Rare, and the safe side.)
// Backward compatibility:
//   • A stored tracker without S.hdl (older pages), or a broken one: freshState()'s reset points fill the gaps and
//     hdlSettle starts a reset point at its S.hd value, so the dice it shows as spent stay spent.
//   • An older page still in play knows nothing of hdl: it changes S.hd only; its normalizeState keeps the unknown
//     field and its merge takes hdl as one plain field (whole, its entries' change times dropped), so nothing breaks.
//     Its S.hd change is then newer than any ledger entry of that class (this page stamps ledger entries after S.hd,
//     stampChanges), and hdlSettle takes it as a new reset point at that value and time: an older page's spend or rest
//     shows, as plain "newest change wins" while it is in play (no adding up with it).
//   • A full sync starts the tracker over, ledger included; a sync of some parts that takes the level (§21
//     syncReset) sets new reset points at D&D Beyond's numbers.
// (hdlSettle runs inside normalizeState, before DEVICE and tick exist below: it uses neither.)
const HDL_MAX = 64, HDL_DEV = /^[a-z0-9]{1,16}$/;
// an entry key's class and device ("@" for the reset point); null for a bad key (device ids have no "|")
const hdlKey = k => { const i = k.lastIndexOf('|'), who = k.slice(i + 1);
  return i > 0 && i <= 60 && (who === '@' || HDL_DEV.test(who)) ? { cls: k.slice(0, i), who } : null; };
// the class's dice, or no cap for a class this character doesn't have (any more)
const hdlMax = cls => { const h = D.hitDice.find(x => x.cls === cls); return h ? h.total : Infinity; };
// spent dice for cls in tracker s, as the ledger has it: the reset point plus the device entries of its epoch
function hdlRaw(s, cls){
  const l = s.hdl || {}, m = l[cls + '|@'] || { e: 0, n: 0 };
  return Object.keys(l).reduce((a, k) => { const p = hdlKey(k); return p && p.cls === cls && p.who !== '@' && l[k].e === m.e ? a + l[k].n : a; }, m.n);
}
const hdlCount = (s, cls) => Math.max(0, Math.min(hdlMax(cls), hdlRaw(s, cls)));
// Cleans s.hdl (whole numbers, known key shapes, at most HDL_MAX entries: reset points first, then the newest epochs)
// and makes s.hd agree with it, class by class: an S.hd change newer than every ledger entry of the class (an older
// page's, or a tracker from before the ledger) becomes a new reset point; otherwise S.hd is the ledger's count.
// f: freshState(). Changes s in place; s.hd and s.at are already clean numbers.
const HD_CLASSES_MAX = 12;
function hdlSettle(s, f){
  const src = s.hdl && typeof s.hdl === 'object' && !Array.isArray(s.hdl) ? s.hdl : {}, keep = [];
  const whole = v => Math.max(-999, Math.min(999, Math.round(+v)));
  Object.keys(src).slice(0, 400).forEach(k => { const v = src[k], p = hdlKey(k);
    if (p && v && typeof v === 'object' && Number.isFinite(+v.e) && +v.e >= 0 && Number.isFinite(+v.n)) keep.push([k, { e: +v.e, n: whole(v.n) }, p.who === '@']); });
  keep.sort((a, b) => b[2] - a[2] || b[1].e - a[1].e || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out = s.hdl = {}; keep.slice(0, HDL_MAX).forEach(([k, v]) => { out[k] = v; });
  Object.keys(f.hdl).forEach(k => { if (!out[k]) out[k] = Object.assign({}, f.hdl[k]); });
  // a corrupt record with thousands of made-up classes would make this loop (and every load or merge) slow: no real
  // character has more than a dozen classes, so the rest are dropped (independent review M1, 8 Nov)
  Object.keys(s.hd).slice(HD_CLASSES_MAX).forEach(cls => { delete s.hd[cls]; });
  Object.keys(s.hd).forEach(cls => {
    if (!hdlKey(cls + '|@')) return;   // a class name too long for a key: S.hd as it is (plain newest change)
    const v = s.hd[cls] = Math.max(0, Math.min(hdlMax(cls), Math.round(s.hd[cls]))), ht = s.at['hd.' + cls] || 0;
    if (hdlCount(s, cls) === v) return;
    const lt = Object.keys(s.at).reduce((a, k) => { const p = k.slice(0, 4) === 'hdl.' && hdlKey(k.slice(4)); return p && p.cls === cls ? Math.max(a, s.at[k]) : a; }, 0);
    if (lt > ht) { s.hd[cls] = hdlCount(s, cls); return; }
    // a new reset point at S.hd's value and time (less whatever device entries already sit at that epoch)
    out[cls + '|@'] = { e: ht, n: 0 }; out[cls + '|@'].n = v - hdlRaw(s, cls);
    if (ht) s.at['hdl.' + cls + '|@'] = ht; else delete s.at['hdl.' + cls + '|@'];
  });
}
// Sets the hit dice spent for cls to v on this device (a spend is S.hd + 1, an undo S.hd − 1): this device's own ledger
// entry takes the difference, so other devices' spends stay. The caller saves, as for any change.
function hdTo(cls, v){
  v = Math.max(0, Math.min(hdlMax(cls), Math.round(v)));
  const l = S.hdl, m = l[cls + '|@'] || (l[cls + '|@'] = { e: 0, n: 0 }), k = cls + '|' + DEVICE;
  const own = l[k] && l[k].e === m.e ? l[k].n : 0;   // (an entry of an older epoch doesn't count: it starts over)
  l[k] = { e: m.e, n: own + v - hdlRaw(S, cls) };
  S.hd[cls] = v;
}
// A long rest gave back[cls] dice: a new reset point for every class at what is still spent (see the spec above)
function hdRest(back){
  SINCE['@rest'] = { t: Date.now(), max: D.hpMax };   // (carryOver, below)
  Object.keys(S.hd).forEach(cls => { const n = Math.max(0, (S.hd[cls] || 0) - ((back || {})[cls] || 0));
    if (hdlKey(cls + '|@')) S.hdl[cls + '|@'] = { e: tick(), n }; S.hd[cls] = n; });
}
// Fills gaps in saved state (older versions, other devices) with fresh values and forces every counter to a number.
// Also used on trackers that arrive from the db (§17), so it must cope with anything. Returns a new object.
function normalizeState(s){
  migrateCounters(s); if (s && s.base) migrateCounters(s.base);
  // part only from the copy itself: one without it (an older version's) was played on no sync of some parts we know
  const part = s && typeof s.part === 'string' && s.part.length <= 40 ? s.part : '';
  // (a copy without addm, from an older page or before 10 Nov, gets it from its own S.added, not this device's: §2 addSettle)
  const addOwn = !!(s && s.addm && typeof s.addm === 'object');
  const f = freshState(); s = Object.assign({}, f, s || {}); s.part = part; if (!addOwn) delete s.addm;
  s.hd = Object.assign({}, f.hd, s.hd || {});
  s.coins = Object.assign({}, f.coins, s.coins || {});
  if (!Array.isArray(s.coinLog)) s.coinLog = [];
  if (typeof s.fired !== 'number') s.fired = 0;
  if (!s.active || typeof s.active !== 'object') s.active = {};   // on/off states: Rage…
  // conditions: only the known names, only true (a shared tracker is shown to others)
  s.cond = Object.fromEntries(Object.entries(s.cond && typeof s.cond === 'object' ? s.cond : {}).filter(([k, v]) => v === true && COND_EMO[k]));
  // counters are numbers, whatever came back from storage or the server (a shared tracker is shown to others)
  const num = playNum, nums = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, num(v)]));
  const hpOk = Number.isFinite(+s.hp);   // a broken hp ("abc") means full health, not 0 (which is death saves)
  Object.keys(f).forEach(k => { if (typeof f[k] === 'number') s[k] = num(s[k]); });
  // and within the rules (edge-case hunt, 1 Nov 2026: −50 HP, 9 failed death saves and exhaustion 99 were shown)
  s.temp = Math.max(0, s.temp);
  s.dsS = Math.min(3, Math.max(0, s.dsS)); s.dsF = Math.min(3, Math.max(0, s.dsF)); s.exh = Math.min(6, Math.max(0, Math.round(s.exh)));
  s.hd = nums(s.hd); s.coins = nums(s.coins); s.spent = nums(s.spent);
  // …resources within 0..max and coins never below 0 (#85: two phones each spending the last Rage offline merged to
  // 4 of 3, shown as "−1/3", and the change list said to type 4 uses into D&D Beyond; coins went to −1 the same way.
  // Menno, 12 Nov: coins stop at 0, as D&D Beyond can't hold fewer, and spending more than you have is refused anyway)
  resClamp(s); s.coins = coinsSettle(s.coins);
  s.at = s.at && typeof s.at === 'object' ? nums(s.at) : {};   // change times per field (merging, below)
  hdlSettle(s, f);   // the hit dice ledger: clean, and S.hd made to agree with it (above)
  // which device made each field's last change (short random ids, merging below)
  s.by = Object.fromEntries(Object.entries(s.by && typeof s.by === 'object' ? s.by : {}).filter(([k, v]) => typeof v === 'string' && /^[a-z0-9]{1,16}$/.test(v)));
  addSettle(s);   // the added items (§2): S.addm cleaned, an older page's change to S.added taken over, the mirror rebuilt
  s.plan = keepPlan(s.plan, s.at);   // the Grow tab's plan (above): clean, capped, plain text
  s.pref = keepPref(s.pref);   // the player's settings (#630, above): known keys, clean values, small
  PREF_ACCT.forEach(k => { delete s.at['pref.' + k]; });   // (an older version's times for the account's keys, #699)
  // (and no change times kept for marks of levels already reached: those are gone for good on every device)
  Object.keys(s.at).forEach(f => { const m = f.slice(0, 5) === 'plan.' && f.slice(5).match(PLAN_KEY); if (m && planReached(m)) delete s.at[f]; });
  s.gear = keepGear(s.gear);   // dropped / unequipped gear (§2): known D&D Beyond entries only, counts within 0..quantity
  s.ifx = keepIfx(s.ifx);   // the item effects the player turned on (above, #627)
  const max = hpMaxOf(s); s.hp = hpOk ? Math.min(Math.max(0, s.hp), max) : max;   // (this tracker's own maximum, #1275)
  s.cmb = keepCmb(s.cmb);   // the player's own combos (above, #932)
  // the change list's snapshot from the last Clear (§10 baseline): a plain object with clean maps, or none (independent
  // review, 3 Nov 2026: junk there broke the change list, and with it every repaint, until the next sync)
  if (s.base != null) { if (typeof s.base !== 'object' || Array.isArray(s.base)) delete s.base;
    else { const b = s.base = Object.assign({}, s.base); b.gear = keepGear(b.gear);
      ['spent', 'hd', 'coins'].forEach(k => { b[k] = nums(b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? b[k] : {}); });
      resClamp(b); b.coins = coinsSettle(b.coins); } }   // the same limits, so an older baseline shows no stray change
  // condition timers (§12b, #346): {condition: {s, r, k}} for conditions that are on (server/pb_hooks/board_utils.js tmClean)
  s.ctm = Object.fromEntries(Object.entries(s.ctm && typeof s.ctm === 'object' && !Array.isArray(s.ctm) ? s.ctm : {})
    .filter(([k, u]) => COND_EMO[k] && s.cond[k] && u && typeof u === 'object' && Number.isFinite(+u.s) && Number.isInteger(+u.r) && typeof u.k === 'string')
    .map(([k, u]) => [k, { s: +u.s, r: +u.r, k: u.k.slice(0, 80) }]));
  // an area save asked for from the board (§8b, #346): {id, t, sp, ab, dc, half, at}, or null
  if (s.ask !== undefined) s.ask = s.ask && typeof s.ask === 'object' && /^a[a-z0-9]{8}$/.test(s.ask.id) && /^[a-z0-9]{15}$/.test(s.ask.t) && ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(s.ask.ab)
    && Number.isInteger(s.ask.dc) && s.ask.dc >= 1 && s.ask.dc <= 40 ? { id: s.ask.id, t: s.ask.t, sp: String(s.ask.sp || '').slice(0, 60), ab: s.ask.ab, dc: s.ask.dc, half: s.ask.half === true, at: num(s.ask.at) } : null;
  // open concentration checks (§8b, #346): [{dc 10–30, sp, at}], at most 4 (other devices and the server add them)
  if (s.cc !== undefined) s.cc = (Array.isArray(s.cc) ? s.cc : []).filter(x => x && typeof x === 'object' && Number.isInteger(x.dc) && x.dc >= 10 && x.dc <= 30 && typeof x.sp === 'string' && x.sp.length <= 80)
    .slice(-4).map(x => ({ dc: x.dc, sp: x.sp, at: num(x.at) }));
  // companions' HP (§12c): only {hp, temp} numbers per creature id (a shared tracker is shown to others)
  s.pet = Object.fromEntries(Object.entries(s.pet && typeof s.pet === 'object' ? s.pet : {})
    .filter(([k, v]) => /^\d{1,15}$/.test(k) && v && typeof v === 'object').map(([k, v]) => [k, { hp: Math.max(0, num(v.hp)), temp: Math.max(0, num(v.temp)) }]));
  return s;
}
S = normalizeState(S);
// this page's character came from a later sync of some parts than the saved tracker knew: say so in it (§21 newerPart)
if ((DATA.partAt || '') > S.part) S.part = DATA.partAt;
// A tracker can claim a sync of some parts the server never got (a Move code from another sheet before 4 Nov, an odd
// copy): reloading for it would never end, and no tracker change would be stored meanwhile (review H1-b, 4 Nov). So a
// reload for a newer part leaves that part in this tab's sessionStorage (PART_KEY, syncedElsewhere); when the page
// that loads is still behind it, the claim was false: PART_CAP remembers it, newerPart() ignores it and anything
// below it, and the merges bring it down to this page's own (mergeState), which the next save stores. A genuine
// later sync of some parts (newer than the false one) still reloads. (A genuine one that is older than the false one,
// from a device whose clock runs behind, is ignored on this page until its next reload: rare, and left so.)
// Only a page opened on the server's character can judge a claim. One opened from the device's offline copy
// (window.SHEET.fromCopy, web/sheet-boot.js) may simply be behind: the claim stays for the next load, and until then
// this page holds its tracker writes (PART_HOLD: no merge with the stored tracker, nothing sent; changes stay unsent on
// the device, as offline). Merging there would store the part back down and clamp HP to the old maximum (review M3,
// 4 Nov). sheet-boot.js reloads the page once the server answers with a newer version, or calls partSettle() when the
// copy turns out current, which judges the claim then.
const PART_KEY = 'part-reload-' + SKEY;
let PART_CAP = '', PART_HOLD = '';
function partJudge(){
  let m = null; try { m = sessionStorage.getItem(PART_KEY); } catch (_) { /* no session storage: nothing pending */ }
  const drop = () => { try { sessionStorage.removeItem(PART_KEY); } catch (_) { /* nothing to drop */ } };
  if (!m || m <= (DATA.partAt || '')) { drop(); PART_HOLD = ''; return; }   // none pending, or this page has it: a real one
  if (window.SHEET.fromCopy) { PART_HOLD = m.slice(0, 40); return; }   // can't tell on the copy: wait
  drop(); PART_HOLD = ''; PART_CAP = m.slice(0, 40);   // the server's character is still behind it: a false claim
}
partJudge();
// a part no newer than the false claim counts as this page's own
const partCap = p => (PART_CAP && p > (DATA.partAt || '') && p <= PART_CAP ? DATA.partAt || '' : p);
S.part = partCap(S.part);
// the server confirmed this copy is current (web/sheet-boot.js): judge a pending claim now and send what was held
window.partSettle = () => { const held = PART_HOLD; partJudge(); if (held && !PART_HOLD) { S.part = partCap(S.part); save(); } else if (dirtyAt()) save(); };
// the saved state's added items differ from §2's list: use these and derive again
// (and the same for the dropped / unequipped gear)
if (addedMoved() || gearMoved() || fxMoved()) { ADDED = addRows(S.addm); GEAR = gearEff(S.gear); mergeAdded(); Object.assign(D, derive(DATA)); }   // (fxMoved: item effects, §11, #627)
// DB: the page db, PocketBase through its stand-in (web/sheet-boot.js); null until bootStore() connects
let remoteTimer = null, DB = null;
const PLAY_DOC = 'play/' + PACK.id;   // shared play state in the page's db (collection 'play' is in the db access rules)
// SKEY+'-dirty' marks a change this device hasn't stored remotely yet (offline, or closed within the 800 ms): on the
// next load it is merged with the stored copy and sent (bootStore), and going back online sends it.
const DIRTY = SKEY + '-dirty';
// A full device (localStorage quota) can't store S or the mark: the mark is then kept here, in memory (DIRTY_MEM), so
// this visit still sends the change and clears it only once sent, and a toast says once that nothing is kept on the
// device (deviceFull). dirtyAt(): the newest unsent change time, from either.
let DIRTY_MEM = 0, fullSaid = false;
// the mark as this page wrote it or found it with S: another tab of this browser shares DIRTY, and its change isn't in S
let DIRTY_OWN = +ls.get(DIRTY) || 0;
const dirtyAt = () => Math.max(+ls.get(DIRTY) || 0, DIRTY_MEM);
// ── Two devices, one tracker: merging field by field ──
// Phone A spends a Rage while phone B changes HP: saving the whole of S would let the later save wipe the other
// change. So every field of S carries the time it was last changed, in S.at (a map entry such as spent['Arrows'] is
// its own field, "spent.Arrows"; MAP_KEYS are the maps that merge per entry). save() stamps the fields that changed
// since the last save; when another copy comes in (the db's, §17 takeRemote), each field takes the newer of the two
// (mergeState). Both phones' changes survive, and the merge comes out the same whichever device does it, so two
// copies that crossed in the post settle on one result. Two phones changing the very same field: the later change wins.
// The times come from tick(): the clock, but always later than any time seen from another device, so a change made
// here after seeing another phone's beats it even when that phone's clock runs ahead.
const MAP_KEYS = ['spent', 'hd', 'hdl', 'coins', 'active', 'cond', 'ctm', 'pet', 'gear', 'plan', 'pref', 'addm', 'ifx', 'cmb'];   // cmb: the player's own combos, per combo (#932); ifx: the item effects, per item (#627); pref: the player's settings, per setting (#630, above); addm: the added items, per item (§2); hdl: the hit dice ledger, per entry (above); plan: the Grow tab's plan, per entry (above); pet: companions' HP by creature id (§12c); gear: dropped / unequipped items by D&D Beyond id (§2)
// JSON with sorted keys, so two copies of the same state compare equal whichever order their keys came back in
const canon = v => (v === null || typeof v !== 'object') ? JSON.stringify(v) : JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(j => [j, x[j]])) : x));
// Structural equality matching canon(a) === canon(b) without allocating JSON strings in the common case
function sameVal(a, b){
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return canon(a) === canon(b);
  const ar = Array.isArray(a); if (ar !== Array.isArray(b)) return false;
  if (ar) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if ((a[i] === undefined || b[i] === undefined) && a[i] !== b[i]) return canon(a) === canon(b);
      if (!sameVal(a[i], b[i])) return false;
    }
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) {
    for (let i = 0; i < ka.length; i++) if (a[ka[i]] === undefined) return canon(a) === canon(b);
    for (let i = 0; i < kb.length; i++) if (b[kb[i]] === undefined) return canon(a) === canon(b);
    return false;
  }
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return a[k] === undefined ? canon(a) === canon(b) : false;
    if (!sameVal(a[k], b[k])) return false;
  }
  return true;
}
const sameState = (a, b) => sameVal(a, b);
// s's fields as {name: value}: top-level keys, and "map.entry" for each entry of a MAP_KEYS map (stamp, at and by
// aren't fields)
function fieldsOf(s){
  const o = {};
  Object.keys(s).forEach(k => { if (k === 'stamp' || k === 'part' || k === 'at' || k === 'by') return;
    if (MAP_KEYS.includes(k)) Object.keys(s[k] || {}).forEach(e => { o[k+'.'+e] = s[k][e]; }); else o[k] = s[k]; });
  return o;
}
let CLOCK = 0;
// a change time for now: the clock, but later than the last time handed out and every time seen in other copies
const tick = () => (CLOCK = Math.max(Date.now(), CLOCK + 1));
// note the newest change time in copy s, so tick() goes past it
const seeTimes = s => Object.values((s && s.at) || {}).forEach(t => { if (t > CLOCK) CLOCK = t; });
seeTimes(S);
// Counters that both copies changed since the copy they last had in common (base) add up instead of the later one
// winning: phone A takes 7 damage and phone B heals 4, both offline, and the result is −3, not just +4 (two-device
// test, 3 Nov 2026). Only plain counts: HP, coins, uses spent, hit dice, ammunition, potions and each resource's
// count (RES, §2). (Hit dice add up through their own ledger, S.hdl below, so S.hd itself isn't one of these.) (A companion's HP is a {hp, temp} pair: the later change wins.) Temp HP, exhaustion, death saves, on/off states and conditions are states, not
// counts, so for those the later change still wins. The coin log keeps both devices' new lines.
const ADDS = new Set(['hp', 'arrows', 'potions', 'fired']);
// (gear: only the drops, "gear.<id>:lost"; equipped and D&D Beyond's numbers are states)
// Resources within 0..max (#85; see normalizeState). s: a tracker or its change-list baseline, changed in place.
// (function declarations, as normalizeState runs on this file's load, above them)
function resClamp(s){ RES.forEach(r => { if (Number.isFinite(r.max) && r.key in s) s[r.key] = Math.min(Math.max(0, playNum(s[r.key])), r.max); }); }
// Coins never below 0 without making or losing money (#85; independent review, 12 Nov): a coin below 0 is paid from
// the other kinds by value, the smallest coins first, a bigger one broken with the change given back in smaller
// coins, as paying with change does (§19). Two phones each paying 1 sp out of a lone gold piece merge to −1 gp and
// 18 sp: that is 8 sp. Only a total below 0 (more spent than there was) ends at nothing. Returns new coins.
function coinsSettle(c){
  const val = Object.fromEntries(COINS.map(([k,, v]) => [k, v])), out = Object.assign({}, c);
  let debt = 0; Object.keys(out).forEach(k => { if (out[k] < 0 && val[k]) { debt -= out[k] * val[k]; out[k] = 0; } });
  if (!debt) return out;
  const up = COINS.slice().reverse().map(([k]) => k);   // cp, sp, ep, gp, pp
  for (const k of up) { if (debt <= 0) break; const have = out[k] || 0; if (have <= 0) continue;
    const n = Math.min(have, Math.ceil(debt / val[k])); out[k] = have - n; debt -= n * val[k]; }
  if (debt > 0) { Object.keys(out).forEach(k => { if (val[k]) out[k] = 0; }); return out; }   // spent more than there was
  let back = -debt;   // the change from a broken coin, in gp, sp and cp (no electrum, as §19 gives it)
  for (const k of ['gp', 'sp', 'cp']) { const n = Math.floor(back / val[k]); if (n) { out[k] = (out[k] || 0) + n; back -= n * val[k]; } }
  return out;
}
// The most of an item two phones' uses can add up to (#85, Menno 12 Nov: two phones drinking the last potion gave 2
// used of 1): D&D Beyond's quantity (before drops, so never too low) plus the added items of the merged tracker (addm),
// so both phones get the same cap (independent review, 12 Nov: this page's own inventory left out an item the other
// phone had added). useKey: §11, at run time. Resources and coins are held in normalizeState.
const spentCap = (n, addm) => { if (n === 'Ball Bearings') return 1;
  try { return DDB_INV.concat(addRows(addm || {}).map(a => a.inv)).filter(i => useKey(i.name) === n).reduce((a, i) => a + (i.qty || 0), 0); }
  catch (_) { return Infinity; } };
const addsUp = f => { const dot = f.indexOf('.'), k = dot > 0 ? f.slice(0, dot) : f;
  return dot > 0 ? ['spent', 'coins'].includes(k) || (k === 'gear' && /:lost$/.test(f)) : ADDS.has(f) || RES.some(r => r.key === f); };
// Drops are counts the player makes one tap at a time: two devices that each dropped one dagger of a stack offline
// have the same number, and still dropped two. So for them the same value on both sides adds up too, when each side's
// change was made by a different device (S.by) since base, and base itself is this device's own stored write (bb: who
// wrote base's value). Without that last part, a write of ours that landed while we missed its echo (base still the
// older value) looks the same as the other device's equal change, and 1 + 1 would make 2 (independent reviews, 3 and
// 4 Nov 2026). So the very first drop on two devices from an untouched item counts once: the safe side.
const sameAddsUp = (f, bm, bt, bb) => /^gear\..*:lost$/.test(f) && !!bm && !!bt && bm !== bt && bb === DEVICE;
// This device's id (random, kept on the device): S.by says which device made each field's last change, so a copy in
// the db whose change is this device's own earlier one (a save that arrived but whose answer was lost, or one sent
// before an offline reload) is never added on top of itself (independent review, 3 Nov 2026).
const DEVICE = (() => { let d = ls.get('dt-device'); if (typeof d !== 'string' || !/^[a-z0-9]{8,16}$/.test(d)) {
  d = Array.from(crypto.getRandomValues(new Uint8Array(10)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); ls.set('dt-device', d); } return d; })();
const isNum = v => typeof v === 'number' && isFinite(v);
// The last tracker this device and the db agreed on (sent, or taken in from the db), kept on the device so a merge
// after an offline reload still knows it. Only for the same sync (stamp); null otherwise.
const BASE_KEY = SKEY + '-base';
let BASE = (() => { const b = ls.get(BASE_KEY); return b && b.stamp === S.stamp ? b : null; })();
// It only moves forward: a late echo of an older save (realtime can deliver one after a newer write) doesn't take it
// back, since each field keeps the newer of the two (the plain time rule, no adding).
const setBase = s => { s = cloneState(s); BASE = BASE && BASE.stamp === s.stamp ? mergeState(BASE, s) : s;
  if (!ls.set(BASE_KEY, BASE)) { ls.del(SENT_KEY); ls.set(BASE_KEY, BASE); } };   // (a full device: the saves without an answer, below, make room)
// ── A save whose answer got lost (#1319) ──
// The server stored it, but this device never heard so: its BASE is still the copy from before it, and once another
// device changed the same count, the merge added this device's own change a second time (5 damage taken twice). The
// numbers can't tell a save that landed from one that didn't, so each save carries a mark: a change time of its own
// (SENT_MARK in S.at) without a field, which every merge and every server write keeps, older pages' too (mergeState "gone").
// SENT: the trackers sent without an answer, also on the device (SENT_KEY). landed(r): the stored copy r carries the
// mark of one of them, so it holds all of that save and the merge counts from there. Exactly that mark, never a later
// one: another tab of this browser has the same DEVICE (shortcut: a save by that tab in between hides the mark and the
// old double count is back; when two tabs of one sheet become a real use, a mark per page). Each try reads the server's copy first, so a save that landed
// shows at the next try: three are plenty. All go once a save is answered (an older one still on its way is refused then, #29).
const SENT_KEY = SKEY + '-sent', SENT_ANY = 'active.@sent-', SENT_MARK = SENT_ANY + DEVICE;
let SENT = (l => Array.isArray(l) ? l.filter(x => x && x.at && x.stamp === S.stamp) : [])(VIEW ? null : ls.get(SENT_KEY));
function sending(s){ SENT = SENT.concat([s]).slice(-3); ls.set(SENT_KEY, SENT); }
function landed(r){ const s = r.at[SENT_MARK] && SENT.find(x => x.at[SENT_MARK] === r.at[SENT_MARK]); if (s) setBase(s); }
// s without the marks, to compare two copies: a mark alone is never a reason to send one. Every save makes a new one, so
// on a line whose live events lag, each late echo would look old and cause the next save, without end
const unmarked = s => Object.assign({}, s, { at: Object.fromEntries(Object.entries(s.at || {}).filter(([k]) => !k.startsWith(SENT_ANY))) });
// the db holds all of S: nothing waits on this device any more
function allSent(){ ls.set(DIRTY, 0); DIRTY_MEM = 0; SINCE = {}; ls.set(SINCE_KEY, SINCE); SENT = []; ls.del(SENT_KEY); }
// Merge two copies of the tracker (same sync): every field from the copy that changed it last, except counters both
// changed since base, which add up (above). A tie (the same time, or neither copy has one) goes to the larger value
// as JSON, so either device merging gets the same answer. Returns a new, normalised state.
function mergeState(mine, theirs, base){
  const fm = fieldsOf(mine), ft = fieldsOf(theirs), am = mine.at || {}, at = theirs.at || {};
  const fb = base && base.stamp === mine.stamp ? fieldsOf(base) : null, ab = (base && base.at) || {};
  const bm = mine.by || {}, bt = theirs.by || {}, bb = (base && base.by) || {};
  const pm = typeof mine.part === 'string' ? mine.part : '', pt = typeof theirs.part === 'string' ? theirs.part : '';
  const out = { stamp: mine.stamp, part: partCap(pm > pt ? pm : pt), at: {}, by: {} };   // part: the later sync of some parts (a false claim brought down, PART_CAP)
  MAP_KEYS.forEach(k => { out[k] = {}; });
  const capped = [];   // joined item uses [name, the higher side's own count], capped once out.addm is whole (below)
  // (a map entry taken off, a condition or an on/off state, has a change time but no field: its time is walked too,
  // so it survives any number of merges and a stale copy can't bring the entry back; #327, found by tools/test/props.js)
  // (not the added items: they keep their own "gone" mark, and save() drops a removed one's time on purpose; walking
  // it would carry that time back from the other phone for good; independent review, 24 Nov)
  const gone = Object.keys(am).concat(Object.keys(at)).filter(f => { const dot = f.indexOf('.'), k = f.slice(0, dot); return dot > 0 && k !== 'addm' && MAP_KEYS.includes(k); });
  new Set([...Object.keys(fm), ...Object.keys(ft), ...gone]).forEach(f => {
    const tm = am[f] || 0, tt = at[f] || 0;
    const ours = tm !== tt ? tm > tt : (f in fm) && (!(f in ft) || (f === 'hp' ? fm[f] >= ft[f] : canon(fm[f]) >= canon(ft[f])));   // (HP as a number: as text "96" beat "108", #1275)
    let v = ours ? fm[f] : ft[f], joined = false;
    // both changed it since base: counts add up, the coin log keeps both sides' new lines
    // ("changed" by time, not just value: a copy older than base that differs from it is stale, not a change)
    // (and never this device's own earlier change coming back from the db: bt[f] says who made theirs)
    // (a count one side changed and then changed back to base's value, 3 damage then healed, still adds its 0: two-device
    // fuzz test of 8 Nov, tools/test/fuzz-play.js, where the other phone's +3 heal was lost to the later time)
    // (…but only when two different devices made the two sides: with a stale base, one device's own value coming back
    // would otherwise count twice; independent review of 8 Nov)
    const moved = canon(fm[f]) !== canon(fb && fb[f]) && canon(ft[f]) !== canon(fb && fb[f]);
    if (fb && (f in fm) && (f in ft) && bt[f] !== DEVICE && (canon(fm[f]) !== canon(ft[f]) || sameAddsUp(f, bm[f], bt[f], bb[f])) && tm > (ab[f] || 0) && tt > (ab[f] || 0) && (moved || (addsUp(f) && bm[f] !== bt[f]))) {
      if (addsUp(f) && isNum(fm[f]) && isNum(ft[f]) && isNum(fb[f] || 0)) { v = fm[f] + ft[f] - (fb[f] || 0); joined = true;
        if (f.slice(0, 6) === 'spent.') capped.push([f.slice(6), Math.max(fm[f], ft[f])]); }
      else if (moved && f === 'coinLog' && Array.isArray(fm[f]) && Array.isArray(ft[f])) { const left = (fb[f] || []).slice();
        v = fm[f].concat(ft[f].filter(x => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false; })); joined = true; }
    }
    // a joined value is a new change of its own: a fresh time, newer than both sides, so the next merge takes it
    // (with either side's time it would tie with that side's copy, and the tie rule could pick the copy)
    if (joined) out.at[f] = tick(); else if (Math.max(tm, tt)) out.at[f] = Math.max(tm, tt);
    const who = joined ? DEVICE : ours ? bm[f] : bt[f]; if (who) out.by[f] = who;
    if (joined) { const dot = f.indexOf('.'), k = dot > 0 ? f.slice(0, dot) : f; if (dot > 0 && MAP_KEYS.includes(k)) out[k][f.slice(dot + 1)] = v; else out[f] = v; return; }
    if (!(f in (ours ? fm : ft))) return;   // the winner has no such entry
    const dot = f.indexOf('.'), k = dot > 0 ? f.slice(0, dot) : f;
    if (dot > 0 && MAP_KEYS.includes(k)) out[k][f.slice(dot + 1)] = v; else out[f] = v;
  });
  capped.forEach(([n, own]) => { if (n in out.spent) out.spent[n] = Math.min(out.spent[n], Math.max(own, spentCap(n, out.addm))); });
  // The added items' mirror (§2 S.added) is rebuilt from the merged entries, so addSettle never takes a merged result
  // for an older page's change. A mirror that matches neither copy's is a new change of its own (a fresh time, like a
  // joined value): an older page then takes this mirror rather than its own older one (its merge picks by that time).
  const mir = addRows(addClean(out.addm), true);
  if (canon(mir) !== canon(mine.added) && canon(mir) !== canon(theirs.added)) { out.at.added = tick(); out.by.added = DEVICE; }
  out.added = mir;
  const n = normalizeState(out);
  // (HP neither side changed since the sync, each on its own maximum: worked out again on the merged one, #1275)
  if (!n.at.hp && mine.hp === hpFresh(mine) && theirs.hp === hpFresh(theirs)) n.hp = hpFresh(n);
  return n;
}
// D&D Beyond's HP on tracker s: its own maximum less the damage D&D Beyond had at the sync
const hpFresh = s => Math.max(0, hpMaxOf(s) - (+DATA.hp.removed || 0));
// ── Changes that go over a full sync made on another device (#1317) ──
// A page opened from the device's copy, or one that was offline, can take changes on the old version after another device
// synced. A full sync starts the tracker over, and that used to throw them away. SINCE (kept next to the tracker,
// SINCE_KEY): {field: when it first got a change that the server doesn't have yet}, filled by stampChanges, emptied by
// pushPlay. The rule: a change first made after the sync goes over; one from before it doesn't, since D&D Beyond's numbers
// may have it already (the newest of the sync times counts: a sync of every line or of some parts keeps syncedAt). Counts
// go over as a difference (5 damage is 5 off the new HP), states as they are; the plan, settings, item effects, combos
// and added items are kept by every sync anyway, and a mark on an item never is (17 Nov).
// After a long rest the numbers themselves go over, as far below full as they are (SINCE '@rest': {t, max}, hdRest).
// HP that only went down with the maximum (an effect or item switched off, save) isn't damage: the new sync's HP is on the
// lower maximum already, so it would come off twice (SINCE '@cut': how much, since the server's version).
// The fresh tracker becomes the base and the changes keep their times, so the merge with the stored tracker is the
// usual one: what the other device changed since adds up, or the later change wins. The old tracker is replaced on the
// device in the same step, so a second reload finds nothing to carry. LEFT: something didn't go over (bootStore says so).
const SINCE_KEY = SKEY + '-since';
// (unsent changes without that record, an older version's: their age isn't known, so they count as old)
let SINCE = OLD ? {} : ls.get(SINCE_KEY) || (dirtyAt() ? Object.fromEntries(Object.keys(fieldsOf(S)).map(f => [f, 0])) : {}), LEFT = false;
const CARRY_KEPT = ['plan', 'pref', 'ifx', 'cmb', 'addm', 'added', 'hdl', 'base', 'baseAt', 'ask'];   // (hdl follows hd; base: the change list's own; ask: the server's)
function carryOver(){
  const { s, base, since } = OLD; LEFT = true;
  if (s.stamp > DATA.syncedAt) return;   // (a device's clock is off, or this is an older copy: said, and the tracker stays as it is)
  if (!base || base.stamp !== s.stamp) return keepLocal();   // nothing to count from
  const was = fieldsOf(s), had = fieldsOf(base), fresh = cloneState(S), old = s.at && typeof s.at === 'object' ? s.at : {};
  const sync = Math.max(...[DATA.syncedAt, DATA.fullAt, DATA.partAt].map(x => Date.parse(x) || 0));
  const rest = since['@rest'] && since['@rest'].t > sync ? since['@rest'] : null, used = f => RES.some(r => r.key === f);
  const cut = playNum(since['@cut']);
  LEFT = false; if (rest) SINCE['@rest'] = rest;
  const done = (f, t) => { S.at[f] = t; S.by[f] = DEVICE; };
  new Set([...Object.keys(was), ...Object.keys(had)]).forEach(f => {
    const dot = f.indexOf('.'), k = dot > 0 ? f.slice(0, dot) : f, e = f.slice(dot + 1), map = dot > 0 && MAP_KEYS.includes(k);
    const known = k === 'hd' ? e in S.hd : map || f in S || f === 'conc' || f === 'cc', whole = rest && known && (k === 'hd' || f === 'hp' || f === 'temp' || used(f));
    if ((!whole && sameVal(was[f], had[f])) || CARRY_KEPT.includes(k) || (k === 'spent' && !ddbQty(e))) return;   // (an added item's uses went into its entry, §2 addSpend)
    if (f === 'hp' && !whole && playNum(was.hp) + cut === playNum(had.hp)) return;   // (only the maximum went down)
    if (!whole && (!(since[f] > sync) || k === 'gear' || !known)) { LEFT = true; return; }
    const now = playNum(was[f]), d = now - playNum(had[f]), t = Math.max(playNum(old[f]), whole ? rest.t : 0) || tick();
    if (k === 'hd') { hdTo(e, whole ? now : S.hd[e] + d); done('hdl.' + e + '|' + DEVICE, Math.max(playNum(old['hdl.' + e + '|' + DEVICE]), t + 1)); }   // (its ledger entry is the later one: hdlSettle)
    else if (f === 'hp') S.hp = whole ? D.hpMax - (rest.max - now) : S.hp + d + cut;
    else if (used(f)) S[f] = whole || (d < 0 && !now) ? now : playNum(S[f]) + d;   // (all back, as after a short rest: none used)
    else if (k === 'spent') S.spent[e] = Math.min(playNum(S.spent[e]) + d, DDB_INV.concat(ADDED.map(a => a.inv)).reduce((n, i) => n + (itemKey(i.name) === itemKey(e) ? i.qty || 1 : 0), 0));
    else if (addsUp(f)) { if (map) S[k][e] = playNum(S[k][e]) + d; else S[f] = playNum(S[f]) + d; }
    else if (f === 'coinLog') { const left = (had[f] || []).slice(); S.coinLog = (was[f] || []).filter(x => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false; }); }
    else if (!map) S[f] = was[f];
    else if (f in was) S[k][e] = was[f];
    else delete S[k][e];
    done(f, t); SINCE[f] = since[f] || rest.t;
  });
  S = normalizeState(S); if (S.hp > 0) S.dsS = S.dsF = 0;   // (as save does)
  seeTimes(S); keepLocal(); BASE = fresh; ls.set(BASE_KEY, BASE);
}
if (OLD) carryOver();
// S as of the last save or merge: what save() compares against to see which fields just changed
let PREV = cloneState(S);
// Trackers saved before change times existed (or a sync reset) have none: when such a tracker still has unsent
// changes, every field that differs from D&D Beyond's numbers counts as changed now, so the merge keeps them.
if (!VIEW && dirtyAt() && !Object.keys(S.at).length) { PREV = freshState(); stampChanges(); }
// Give every field that changed since PREV a fresh change time (in S.at) and this device as its maker (S.by), then
// make S the new PREV.
function stampChanges(){
  const now = fieldsOf(S), was = fieldsOf(PREV); let sent = null;
  if (!S.by || typeof S.by !== 'object') S.by = {};
  // (the hit dice ledger's entries last, so they are always newer than the S.hd change made with them: hdlSettle tells
  // an older page's S.hd change, which has no ledger change after it, by that; the same for the added items' entries
  // after their mirror S.added, §2 addSettle, whose own times t / gone take the stamp too)
  const late = f => f.slice(0, 4) === 'hdl.' || f.slice(0, 5) === 'addm.';
  [...new Set([...Object.keys(now), ...Object.keys(was)])].sort((a, b) => late(a) - late(b))
    .forEach(f => { if (!sameVal(now[f], was[f])) {
      // (an added item's entry gone from the map without a tombstone, dropped or replaced, needs no time: §2 addSettle drops those)
      if (f.slice(0, 5) === 'addm.' && !(f in now)) { delete S.at[f]; return; }
      if (!(f in SINCE) || (BASE && sameVal(was[f], (sent = sent || fieldsOf(BASE))[f]))) SINCE[f] = Date.now();   // (the server had it as it was: a new change)
      const t = S.at[f] = tick();
      // (an added item's entry keeps no maker in S.by: nothing adds up there, and an older page drops it with the times,
      // so a copy that passed through one would always differ and be sent back and forth, §2 addSettle)
      if (f.slice(0, 5) !== 'addm.') { S.by[f] = DEVICE; return; }
      const v = S.addm[f.slice(5)]; if (v) { if ('gone' in v) v.gone = t; else v.t = t; S.at.addm = t; } } });   // (S.at.addm: §2 addSettle)
  PREV = cloneState(S);
}
// Persists S locally now, and to the page db shortly after (debounced, pushPlay). Repaints the change list.
// A shared sheet (VIEW) saves nothing.
const save = () => {
  if (VIEW) { try { paintChanges(); } catch(_){} return; }
  // an effect or item that raised the maximum is off: no "60 of 48" (#1275). Not a change of HP of its own: stamped as
  // one, damage taken meanwhile on another device would add up with it
  const max = hpMaxOf(S); if (S.hp > max) { const cut = Math.max(0, PREV.hp - max); S.hp = max; PREV.hp -= cut; if (cut) SINCE['@cut'] = (SINCE['@cut'] || 0) + cut; }
  if (SINCE['@rest']) SINCE['@rest'].max = max;   // (both for carryOver: a lower maximum isn't damage)
  if (S.hp > 0 && (S.dsS || S.dsF)) { S.dsS = 0; S.dsF = 0; }   // back on your feet: the death saves start over
  stampChanges();
  keepLocal(); try { paintChanges(); combosFresh(); } catch(_){}   // (combosFresh, §10: the combo cards show what is on now)
  if (DB) { clearTimeout(remoteTimer); remoteTimer = setTimeout(pushPlay, 800); }
};
// Stores S and the dirty mark on this device. A full device: the web app first drops its older offline copies of
// other sheets (window.sheetCache, web/sw-register.js) and tries again; still full, the mark stays in memory and
// deviceFull() says so once.
function keepLocal(raw){
  const at = DIRTY_OWN = Date.now(), j = raw !== undefined ? raw : JSON.stringify(S);
  const put = () => ls.setRaw(SKEY, j) && ls.set(SINCE_KEY, SINCE) && ls.set(DIRTY, at);
  // (the saves without an answer make room first: they are in memory too)
  if (put() || (ls.del(SENT_KEY), put()) || (window.sheetCache && (window.sheetCache.prune(1), put()))) { DIRTY_MEM = 0; return; }
  DIRTY_MEM = at; deviceFull();
}
// a toast about saving (text, role 'alert' or 'status'), gone after ms (none: it stays until the page reloads)
function playToast(text, role, ms){
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', role); t.textContent = text;
  document.body.appendChild(t); if (ms) setTimeout(() => t.remove(), ms);
}
// once per visit: a toast that this device is full, so changes aren't kept on it (they still go to the db when online)
function deviceFull(){
  if (fullSaid) return; fullSaid = true;
  playToast('{{plain:sheet.sync.deviceFull}}', 'alert', 9000);
}
// Sends S to the db now. First it reads the db's current copy (when the db can: doc.get) and merges it in
// (takeRemote, §17), so the write carries what other devices saved meanwhile. If two writes still cross, each device
// merges the other's when it arrives and sends the result again (§17), so no change is lost. One write at a time: a
// save during a write sends again right after. The dirty mark is cleared only if no newer change came in meanwhile;
// offline the write fails, the mark stays, and going back online tries again.
// A stored copy from a newer sync (stamps are ISO times, so they compare as text) means another device synced D&D
// Beyond since this page loaded: writing now would put this page's older tracker over it. So nothing is written; a
// short note says why and the page reloads to get the new character (at most every 30 s, so a page that can't get a
// newer version doesn't keep reloading).
// A write that fails while the device is still online (the server answers 5xx or 429, or doesn't answer: #74, from the
// #68 report) is tried again by itself after 10 s, 30 s, 60 s and then every 60 s, until it goes through; the browser's
// `online` event never fires for these, so without it the change waited for the next one. While it lasts the page
// hears 'dt-unsent' (detail { what: 'play', on: true }; on false once sent), and web/sheet-boot.js shows its "isn't saving" bar. A refusal
// (another 4xx) isn't tried again: sending the same thing gets the same answer; nor is an error without a status (a
// bug, not the server). Offline, `online` sends it (below). A read of the db's copy that fails this way stops the write
// too (it's tried again later): sent without that read, it would skip the merge and could put this page's older
// tracker over another device's changes (independent review, 11 Nov).
const RETRY_MS = [10000, 30000, 60000];
let retryTimer = null, retryStep = 0, unsentSaid = false;
const retryable = e => !!e && typeof e.status === 'number' && (e.status === 0 || e.status === 429 || e.status >= 500);
function unsentShown(on){
  if (unsentSaid === on) return; unsentSaid = on;
  try { dispatchEvent(new CustomEvent('dt-unsent', { detail: { what: 'play', on } })); } catch(_){}
}
function retryLater(){
  clearTimeout(retryTimer);
  const ms = RETRY_MS[Math.min(retryStep, RETRY_MS.length - 1)]; retryStep++;
  retryTimer = setTimeout(() => { retryTimer = null; if (dirtyAt() && navigator.onLine !== false) pushPlay(); else retryDone(); }, ms);
  unsentShown(true);
}
function retryDone(){ clearTimeout(retryTimer); retryTimer = null; retryStep = 0; unsentShown(false); }
// Two devices saving in the same second: on web the server keeps a version number and refuses the second write (409,
// #29, web/sheet-boot.js play.set); that device reads the first one, merges and sends again (at most PLAY_TRIES rounds).
let pushing = null, pushAgain = false;
const PLAY_TRIES = 3;
function pushPlay(){
  clearTimeout(remoteTimer); remoteTimer = null;
  // (PART_HOLD: on an old copy while the server is ahead, above. unsure: the server hasn't said yet whether this copy is its
  // version, web/sheet-boot.js; sent before that, a change could land under the old sync and go with it, #1317; 'newer': it has a newer full sync, and the boot's reloads are used up)
  if (!DB || VIEW || PART_HOLD || window.SHEET.unsure) { if (DB && window.SHEET.unsure === 'newer') syncedElsewhere('', true); return Promise.resolve(); }
  if (pushing) { pushAgain = true; return pushing; }
  const doc = DB.doc(PLAY_DOC), at = dirtyAt();
  let failed = null, left = '';   // left: 'stale' (every round crossed another device's save), 'big' (playFits said no), 'mem' (behind a newer sync, the change only in memory)
  pushing = (async () => {
    // up to PLAY_TRIES rounds: a save refused because another device saved in the same moment (e.stale, the server's
    // version check on web, #29) reads that save, merges it in and sends again; still refused after the last round, the
    // change stays marked unsent, as offline, and goes with the next save or the next visit
    for (let i = 0; i < PLAY_TRIES; i++) {
      let now = null; try { if (doc.get) { const snap = await doc.get(); now = snap && snap.exists ? snap.data() : null; } } catch(e){ if (retryable(e)) throw e; }
      if (now && newerSync(now.stamp)) { if (syncedElsewhere('', true) === false) left = 'mem'; return; }
      if (now && now.stamp === DATA.syncedAt && newerPart(now.part)) { if (syncedElsewhere(now.part, true) === false) left = 'mem'; return; }   // a sync of some parts elsewhere
      if (now && now.stamp === DATA.syncedAt) takeRemote(now);
      else if (now && typeof now.stamp === 'string' && typeof DATA.syncedAt === 'string' && now.stamp < DATA.syncedAt) { planTake(now); growRemote(); if (addedMoved() || fxMoved()) addedChanged(); }   // an older sync's copy: keep its newer plan entries (planTake)
      if (!playFits()) { left = 'big'; return; }   // too big for the server: nothing sent, the change stays marked unsent (playFits)
      S.at[SENT_MARK] = tick();
      const sent = cloneState(S), cut = SINCE['@cut'], since = SINCE; sending(sent);
      try { await doc.set(sent); }
      catch (e) { if (e && e.stale) { await new Promise(r => setTimeout(r, 100 + Math.random() * 300)); continue; } throw e; }   // (a short random wait: several devices at once don't all cross again)
      setBase(sent);   // what the db now holds: the base of the next merge
      if (dirtyAt() === at) { allSent(); return; }
      SENT = []; ls.del(SENT_KEY);
      const a = fieldsOf(S), b = fieldsOf(sent); Object.keys(SINCE).forEach(f => { if (f[0] !== '@' && sameVal(a[f], b[f])) delete SINCE[f]; }); if (cut && SINCE === since) SINCE['@cut'] -= cut;   // (allSent meanwhile, from an event: it started over)
      ls.set(SINCE_KEY, SINCE);
      return;
    }
    left = 'stale';
  })().catch(e => { failed = e || {}; }).finally(() => { pushing = null;
    if (pushAgain) { pushAgain = false; pushPlay(); return; }   // (a newer change: its own write decides about retrying)
    // Not sent and not given up on (#390): tries used up on crossing saves are tried again later like a server that
    // didn't answer; a tracker too big to send keeps the "isn't saving" bar (no timer: the same tracker would be
    // refused again; the next change tries). Until 26 Nov both hid the bar while the change waited unseen.
    if (dirtyAt() && navigator.onLine !== false && ((failed && retryable(failed)) || (!failed && left === 'stale'))) retryLater();
    else if (!failed && (left === 'big' || left === 'mem') && dirtyAt()) { clearTimeout(retryTimer); retryTimer = null; unsentShown(true); }
    else retryDone(); });
  return pushing;
}
// The server keeps a play record of at most 256 KB (UTF-8 bytes, 1763500000_bigger_play.js) and refuses a bigger one,
// which pushPlay's catch would swallow: syncing would stop with nothing said (independent review, 10 Nov). So before sending, over PLAY_BYTES the
// added items' oldest tombstones go first (§2 S.addm: an item removed long ago); still over, nothing is sent and a
// toast says why, once a visit. The change stays on this device, marked unsent, and goes when there's room.
const PLAY_BYTES = 250000, PLAY_ENC = new TextEncoder();
const playBytes = (s, raw) => PLAY_ENC.encode(raw !== undefined ? raw : JSON.stringify(s)).length;
let bigSaid = false;
function playFits(){
  if (playBytes(S) <= PLAY_BYTES) return true;
  const gone = Object.keys(S.addm || {}).filter(id => !S.addm[id].inv).sort((a, b) => S.addm[a].gone - S.addm[b].gone);
  while (gone.length && playBytes(S) > PLAY_BYTES) gone.splice(0, 10).forEach(id => { delete S.addm[id]; delete S.at['addm.' + id]; });
  const raw = JSON.stringify(S);
  PREV = cloneState(S); ls.setRaw(SKEY, raw);
  if (playBytes(S, raw) <= PLAY_BYTES) return true;
  if (!bigSaid) { bigSaid = true; playToast('{{plain:sheet.sync.tooFull}}', 'alert', 12000); }
  return false;
}
// back online with unsaved changes: push them
addEventListener('online', () => { if (dirtyAt()) save(); });
// stamp s (a stored tracker's sync time) is from a later sync than this page's DATA
const newerSync = s => typeof s === 'string' && typeof DATA.syncedAt === 'string' && s > DATA.syncedAt;
// p (a stored tracker's S.part, the DATA.partAt it was played on) is from a later sync of some parts than this page's
// DATA (§21): that kind of sync keeps syncedAt, so the stamp alone can't tell (independent review, 4 Nov)
// (one no newer than a claim found false after a reload doesn't count: PART_CAP above)
const newerPart = p => typeof p === 'string' && p > (DATA.partAt || '') && p > PART_CAP;
// Another device synced since this page loaded (see pushPlay): say so briefly, then reload, at most every 30 s.
// part: the newer part (S.part) when it was a sync of some parts, which keeps the tracker, so unsent changes here
// aren't lost (same stamp: they stay on this device and are merged after the reload); it's left for the page after
// the reload, which checks the claim (PART_KEY).
// onSave: called for a save (pushPlay). Then, within 30 s of the last such reload, the reload waits for the end of the
// 30 s instead of being skipped (review low, 5 Nov: a page stuck on an old offline copy behind a full sync,
// web/sheet-boot.js's "isn't saving" bar, reloaded only on a save made more than 30 s after its last reload, so a
// change made sooner sat unsent with nothing more tried). Only for a save: a db delivery (§17, which also comes once
// as each page loads) is still just skipped within the 30 s, or a page that keeps landing on an old copy would reload
// every 30 s by itself, with nobody playing (e2e-sync's "no second reload").
// No automatic reload while changes are only in memory (DIRTY_MEM: a full device): the reload would lose them (false:
// pushPlay shows the "isn't saving" bar). They wait; the next save once the device has room tries again (the stale bar's
// Reload button stays for the player to choose).
let elseTimer = null;
function syncedElsewhere(part, onSave){
  let last = 0; try { last = +sessionStorage.getItem('synced-reload') || 0; } catch(_){}
  if (DIRTY_MEM) return false;
  const wait = 30000 - (Date.now() - last);
  if (wait > 0) { if (onSave) { clearTimeout(elseTimer); elseTimer = setTimeout(() => { elseTimer = null; syncedElsewhere(part, true); }, Math.min(30000, wait) + 50); } return; }
  try { sessionStorage.setItem('synced-reload', Date.now()); if (part) sessionStorage.setItem(PART_KEY, String(part).slice(0, 40)); } catch(_){}
  // (unsent changes here go over the reload where they can, and the page after it says when some couldn't: carryOver)
  playToast('{{plain:sheet.sync.reloading}}', 'status');
  setTimeout(() => location.reload(), 1200);
}

// UI prefs (this device only): tab, roll mode, dice set, rolling style (rolling: 'throw' / 'own'; an old 'auto' still reads, as 'throw', §6b), card/section
// order, favourites, filters, last bardic die. Kept per character (UI_KEY): in the web app every character on the
// pack "bare" shares PACK.id, so one key for all of them mixed their tabs, favourites and orders (and a tab another
// character doesn't have left the sheet blank). The first time a character opens, it takes the old shared key's
// settings, only the ones that belong to the device (UI_DEVICE: rolling style, roll mode, dice).
const UI_KEY = PACK.id+'-ui-'+DATA.id;
const UI_DEVICE = ['rolling', 'askAdv', 'rollSpeed', 'longRolls', 'tabBar', 'mode', 'bardDie', 'dice', 'diceAuto', 'dicePrompted', 'diceBySkin', 'diceOrder', 'diceGroupOrder'];
const UI_NEW = !ls.get(UI_KEY);   // this character's first visit on this device (the seed, below)
let ui = ls.get(UI_KEY) || (() => {
  const old = ls.get(PACK.id+'-ui'), o = { tab: PACK.tabs[0][0], mode: 'adv' };
  if (old && typeof old === 'object') Object.keys(old).forEach(k => { if (UI_DEVICE.includes(k)) o[k] = old[k]; });
  return o;
})();
if (!ui || typeof ui !== 'object') ui = { tab: PACK.tabs[0][0], mode: 'adv' };
['trF', 'trS'].forEach(k => { if (k in ui && !Array.isArray(ui[k])) delete ui[k]; });   // filter lists from an odd saved copy
// the coins in use (§19) and the table rolls go to (§23) were kept as {character id: …} (#699 slice B: now this
// character's own value, which follows it through S.pref): an older copy's own entry is unwrapped, untimed
['coinUse', 'rollTable'].forEach(k => { const v = ui[k]; if (v && typeof v === 'object' && !Array.isArray(v)) { if (Object.prototype.hasOwnProperty.call(v, DATA.id)) ui[k] = v[DATA.id]; else delete ui[k]; } });
// persist UI prefs on this device (and the ones that follow the player into S.pref: prefPull)
const saveUi = () => { ls.set(UI_KEY, ui); prefPull(); };

// ── Settings that follow the player (#630; S.pref, above): between S.pref and this device ──
// prefApply puts S.pref onto the device (ui, the look, sounds, the player's own dice sets); prefPull takes what the
// player changed here back into S.pref. PREF_READY: every section has loaded (§99): the look, sounds and dice sets
// can only be read then. PREF_DEV: the device's values as last put there or taken (prefPull).
let PREF_READY = false, PREF_APPLYING = false, PREF_DEV = null;
const PREF_LAST = 'dt-pref-last';   // the settings of the character last played on this device: a new one starts from them
// (its S.pref keys, below; the look in it is still read by web/sw-register.js Skin for a first visit's first paint)
const prefLast = dev => ls.set(PREF_LAST, Object.assign({}, dev, S.pref));
// #699 slice B: the account's settings on the owner's signed-in sheet (web/acct-prefs.js, built into the engine), not
// on a shared sheet, a try-out sheet or a private copy (no account: those keep the device's). seed: this device's caches
// (untimed, only filling what the account lacks; not on a laptop another account used, claimLocal); timed: an older
// version's S.pref (PREF_OLD); on: the account's values changed (another device, another tab). Started by §17 bootStore
// once the stored record has been read (its old keys are in PREF_OLD by then).
const ACCT = !VIEW && !window.SHEET.trial && window.SHEET.pb && window.AcctPrefs
  ? window.AcctPrefs({ pb: window.SHEET.pb, seed: () => keepAcct(prefDevice()), timed: () => PREF_OLD, on: () => prefRemote() }) : null;
// what applies on this device: this character's S.pref with the account's settings (on an owner's sheet)
const prefNow = () => Object.assign({}, S.pref, ACCT ? keepAcct(ACCT.get()) : {});
// this device's current values for every setting that syncs (only those it has)
function prefDevice(){
  const o = {}; Object.keys(PREF_UI).forEach(k => { if (k in ui) o[k] = ui[k]; });
  const K = window.Skin, own = K && K.who ? K.own() : null;
  if (own) { if (own.skin) o.skin = own.skin; if (own.mode) o.theme = own.mode; if (own.dice) o.lookDice = own.dice; if (own.asked) o.asked = true; }
  o.snd = sndPrefs();
  const picks = [o.dice].concat(Object.values(o.diceBySkin || {}), Object.values(o.lookDice || {}));
  o.myDice = cdLoad().filter(e => picks.includes('my-' + e.id));
  return Object.assign(keepPref(o), keepAcct(o));
}
// After a settings change here: copy what the player changed on this device since the last apply or pull (PREF_DEV)
// into S.pref and save (which stamps and sends it), plus any setting S.pref has no value for yet. Comparing with
// PREF_DEV, not S.pref, keeps the engine's own choices out (a random first dice set while the page loads, a stand-in
// for a dice set picked elsewhere but missing here): only the player's changes count.
// fill (§99, once per load): only the settings S.pref has none for, untimed (PREV takes them too, so nothing is
// stamped): this device's values fill gaps, but a choice made for this character on another device wins the merge.
// The account's keys (#699) changed here go to the account (ACCT.set, timed); elsewhere they stay on the device. They
// never fill: the account's own seed does that, untimed.
function prefPull(fill){
  if (VIEW || !PREF_READY || PREF_APPLYING) return;
  const dev = prefDevice(), was = PREF_DEV || dev, next = Object.assign({}, S.pref), ch = [], acct = {};
  Object.keys(dev).forEach(k => { if (PREF_ACCT.includes(k)) { if (!fill && canon(dev[k]) !== canon(was[k])) acct[k] = dev[k]; return; }
    if ((!(k in next) || (!fill && canon(dev[k]) !== canon(was[k]))) && canon(dev[k]) !== canon(next[k])) { next[k] = dev[k]; ch.push(k); } });
  PREF_DEV = dev;
  if (ch.length) S.pref = keepPref(next);
  if (ch.length || Object.keys(acct).length) prefLast(dev);
  if (ACCT && Object.keys(acct).length) ACCT.set(acct);
  if (!ch.length) return;
  if (!fill) return save();
  ch.forEach(k => { delete S.at['pref.' + k]; }); PREV.pref = JSON.parse(JSON.stringify(S.pref)); ls.set(SKEY, S);
}
// Puts S.pref (and the account's settings, prefNow) onto this device. uiOnly: only ui (while this file loads, before the look, sounds and dice exist).
// Returns true when ui changed (the page then redraws: prefRemote). Never on a shared sheet: the owner's settings
// are theirs. A new look's words and dice come with the next load (§18 skinPick reloads for the same reason).
function prefApply(uiOnly){
  if (VIEW) return false;
  const p = prefNow(); let moved = false; PREF_APPLYING = true;
  try {
    // (a dice set this device doesn't have stays out of ui.dice: §6 rolls a stand-in, and the pick stays in S.pref)
    Object.keys(PREF_UI).forEach(k => { if (k in p && canon(p[k]) !== canon(ui[k]) && !(k === 'dice' && !uiOnly && !DICE_SETS[p[k]])) { ui[k] = JSON.parse(JSON.stringify(p[k])); moved = true; } });
    if (moved) ls.set(UI_KEY, ui);
    if (uiOnly) return moved;
    const K = window.Skin, own = K && K.who ? K.own() : null;
    if (own) {
      if ((p.skin && p.skin !== own.skin) || (p.theme && p.theme !== own.mode)) K.set(p.skin || K.skin(), p.theme || own.mode);
      Object.keys(p.lookDice || {}).forEach(l => { if ((own.dice || {})[l] !== p.lookDice[l]) K.setDice(l, p.lookDice[l]); });
      if (p.asked && !own.asked) K.asked();
    }
    if (p.snd && canon(p.snd) !== canon(sndPrefs())) { ls.set(SND_KEY, p.snd); sndP = null; }
    prefDiceIn();
  } finally { PREF_APPLYING = false; }
  PREF_DEV = prefDevice(); prefLast(PREF_DEV);
  return moved;
}
// The player's own dice sets picked (myDice: the account's on an owner's sheet, #699), added to this device's list when there's room
// (a set already here, by id, stays as the device has it; one that can't be added falls back the way any missing set
// does). Also called by §6 just before it reads the list, so a set picked on another device is there at the first roll.
function prefDiceIn(){
  if (VIEW) return;
  const have = cdLoad(), ids = new Set(have.map(e => e.id)), add = (prefNow().myDice || []).map(cdEntry).filter(e => e && !ids.has(e.id));
  if (add.length && have.length < CD_MAX) { PREF_APPLYING = true; try { cdSave(have.concat(add).slice(0, CD_MAX)); } finally { PREF_APPLYING = false; } }
}
// Before a stored copy r is merged in (§17 takeRemote): a setting with no change time here (filled from this device or
// from the last played character as the page loaded, never changed by the player) gives way to r's value. Two untimed
// sides would otherwise tie, and the tie rule (mergeState: the larger value as text) would pick by the alphabet: the
// second device to open an existing character would overwrite the first one's look everywhere (independent review,
// 3 Dec). So the copy stored first stands until someone changes a setting. PREV takes it too: nothing is stamped.
// Returns true when a setting moved (the caller puts it onto the device).
function prefYield(r){
  if (VIEW || !r || !r.pref || typeof r.pref !== 'object') return;
  const rp = keepPref(r.pref); let moved = false;
  Object.keys(rp).forEach(k => { if (!S.at['pref.' + k] && canon(rp[k]) !== canon(S.pref[k])) { S.pref[k] = rp[k]; moved = true; } });
  if (moved) { S.pref = keepPref(S.pref); PREV.pref = JSON.parse(JSON.stringify(S.pref)); }
  return moved;
}
// Settings came in from another device or the stored copy: onto this device, and the page redrawn when ui changed
function prefRemote(){
  if (!PREF_READY || !prefApply()) return;
  document.body.classList.toggle('longrolls', rollSpeed() === 'slow');
  const y = window.scrollY; render(); window.scrollTo(0, y);
  if (typeof menuOpen !== 'undefined' && menuOpen) paintMenu();
}
// A character with no settings yet: a new one (its first visit here) starts from the last played character's,
// untimed, so a choice already made for it on another device wins once the db's copy comes in. One opened here
// before keeps this device's values (§99's prefPull(true), untimed too).
if (!VIEW && UI_NEW && !Object.keys(S.pref).length) { S.pref = keepPref(ls.get(PREF_LAST)); PREV.pref = JSON.parse(JSON.stringify(S.pref)); }
prefApply(true);

