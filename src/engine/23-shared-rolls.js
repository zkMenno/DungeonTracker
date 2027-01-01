/* ============================================================================
   §23  SHARED ROLLS — rolling with your table (web app; spec: the D&D project doc _archive/spec-shared-rolling.md, not in this repo; server: server/pb_hooks/table.pb.js)
   A verified character in a D&D Beyond campaign sits at that campaign's table. Its rolls are made by the server (fair
   dice nobody can fake) and the others at the table see them: a small live card for each roll, and the 🎲 Rolls list
   next to the Party log. The 3D dice still play on your own screen: they land on the numbers the server chose.
   How a roll goes through the server (the call sites in §8, §8b, §7, §11, §18, §20):
     veiled cards (checks, attacks, damage, spell damage, free roll): afterShared(spec, apply, go) runs instead of
       afterSheet(go): it asks the server while the card shows "?", writes the server's values in (apply), then plays
       the dice (go). Without an answer in 4 s, or offline, the device's own roll stands and the card says
       "📴 Rolled on this device, not shared".
     immediate rolls (rerolls, boosts, potions, hit dice, Second Wind): withRoll(spec, local, go) hands go() the
       server's numbers (or the local ones).
   Without a table (try-out sheets, shared or copied sheets, not verified yet) both run exactly as
   before, synchronously, so nothing about those sheets changes.
   #699 slice B: the table rolls go to (ui.rollTable) is this character's own value, following it through S.pref (§3).
   A spec: { dice: [{n, s, min?}], mode: ''|'adv'|'dis', mod, label, kind, of?, again?, target? }. A result: { vals:
   [[faces per group]], d20: {dice, pick} | null, srv: {id, shared, local, table, hit?, tn?} | {own, table, id?, shared?} | null }.
   My own dice (§6c): both calls ask the player for the numbers first when that's on. At a table the typed numbers then
   go to the server as own (map mode decision 5, #248: ownSend): it checks each against its die, adds them up and shares
   them marked 🎲 real dice; the card keeps the typed numbers whatever the answer.
   Map mode (#248): an attack can be aimed at one of the DM's enemies (§8 aim…); the server answers hit or miss (srv.hit,
   srv.tn, never the AC), and the feeds show the target's name with HIT or MISS (srTags).
   Defines: SR, srActive, localRoll, afterShared, withRoll, ownRedo, ownUndo, ownDone, srMark, srBoot, srMapLook, srPanel, srMenuRow, srSetTable, srShare.
   Relies on: window.SHEET (web/sheet-boot.js: roll, tables, feed, setShare), r (§4), afterSheet (§8), ui / saveUi (§3),
   esc, $ (§2), noteScope (§17), trWatch (§23b: the table's turn order follows the table), hoListen and hoMenuRow
   (§23c: its handouts, #339), chListen (§23d: its chests, #297).
   ============================================================================ */
// var, not const: the notes panel (§17) and the menu (§18) can be drawn before this section has run, and they look at SR
var SR = { tables: [], table: null, pic: '', feed: [], seen: new Set(), unsub: null, share: true, booted: false, to: 'table', toUsed: false, flying: 0 };
// rolls go to a table: the web app, your own sheet, a table to roll to
const srActive = () => !!(SR.table && window.SHEET.roll && !VIEW && !window.SHEET.copy && !window.SHEET.trial);
// this sheet could sit at a table (shown in the menu even before the table answers)
const srPossible = () => !!(window.SHEET.roll && !VIEW && !window.SHEET.copy && !window.SHEET.trial);

// ── Rolling through the server ─────────────────────────────────────────────────────────────────────────────
// The device's own roll for a spec (the same shape as the server's answer)
function localRoll(spec){
  const vals = spec.dice.map(g => Array.from({length: g.n}, () => r(g.s)));
  let d20 = null;
  if (spec.mode) { const a = vals[0][0], b = r(20); d20 = { dice: [a, b], pick: spec.mode === 'adv' ? Math.max(a, b) : Math.min(a, b) }; }
  return { vals, d20, srv: null };
}
// The server's limits (table_utils.js checkRoll): groups of at most 20 dice (bigger ones are split and put back
// together), 6 groups, 40 dice, a modifier within ±50, an 80-character label. A spec past them isn't sent.
function srBody(spec){
  const parts = [], back = [];
  spec.dice.forEach((g, i) => { let n = g.n; while (n > 0) { const k = Math.min(20, n); parts.push(Object.assign({ n: k, s: g.s }, g.min ? { min: g.min } : {})); back.push(i); n -= k; } });
  if ((!parts.length && !spec.of) || parts.length > 6 || parts.reduce((t, g) => t + g.n, 0) > 40) return null;   // no dice: a flat bonus of an attack (§8 applyRider)
  if (spec.mode && !(parts.length && parts[0].n === 1 && parts[0].s === 20)) return null;
  const mod = Math.round(spec.mod || 0); if (mod < -50 || mod > 50) return null;   // past the server's limit: the table would see another total
  return { body: { table: SR.table.id, character: window.SHEET.character.id, dice: parts, mode: spec.mode || '', mod,
    label: String(spec.label || '').replace(/</g, '‹').slice(0, 80), kind: spec.kind || 'other', to: srTo(), of: spec.of || undefined,
    again: spec.of && spec.again || undefined, target: spec.target || undefined, ...srLookOf() }, back };
}
// The roller's dice, so the others see them (shared rolling 2a): the look and the set's key, or for a set of the
// player's own ('my-…') its colours, finish and font (cd: §6 THE SET FORMAT; the server cleans it again)
function srLookOf(){
  const k = DICE_SETS[ui.dice] ? ui.dice : DEFAULT_DICE, S = DICE_SETS[k] || {};
  if (S.custom && S.cd) return { look: DICE_LOOK, cd: S.cd };
  return /^[a-z0-9_]{1,24}$/.test(k) ? { look: DICE_LOOK, set: k } : { look: DICE_LOOK };
}
// Asks the server; resolves with a result, or with the device's own roll marked local (no answer in 4 s, offline,
// an error, or a spec past the limits). An answer that comes after the device already used its own roll would show
// the table a number the player never saw: that shared roll is withdrawn again (window.SHEET.unroll).
const SR_WAIT = 4000;
function rollSrv(spec){
  const own = () => Object.assign(localRoll(spec), { srv: { local: true } });
  const b = srBody(spec); if (!b || !navigator.onLine) return Promise.resolve(own());
  let late = false;
  const asked = window.SHEET.roll(b.body).then(res => {
    if (late) { if (res && res.shared && window.SHEET.unroll) window.SHEET.unroll(b.body.table, res.id).catch(() => {}); return own(); }
    const vals = spec.dice.map(() => []); res.vals.forEach((v, j) => vals[b.back[j]].push(...v));
    if (b.body.of && typeof aimNote === 'function') aimNote(b.body.of, res.hit, res.tg);   // a reroll of an aimed attack (§8)
    return { vals, d20: res.d20 || null, srv: Object.assign({ id: res.id, shared: !!res.shared, table: SR.table.name || '', to: res.to || 'table' }, srAim(res)) };
  }).catch(() => own());   // an error, or an answer that can't be read: the device rolls
  return srFly(Promise.race([asked, new Promise(ok => setTimeout(() => { late = true; ok(own()); }, SR_WAIT))]));
}
// Rolls on their way to the server (#312): while one is, "Roll to" keeps its choice (srTo below), so a slow answer
// can't let a DM-only or "just me" card's follow-up go to the table. Counted down as the answer (or the device's own
// roll) is handed on; the animation that may follow before the card opens is covered by fxBusy (srTo).
function srFly(pr){ SR.flying++; const down = () => { SR.flying = Math.max(0, SR.flying - 1); }; return pr.then(x => { down(); return x; }, e => { down(); throw e; }); }
// map mode (#248): what the server answered about an attack's target (its name, and hit or miss), for the card (§8)
const srAim = r => Object.assign({}, r && typeof r.hit === 'boolean' ? { hit: r.hit } : {}, r && r.tn ? { tn: String(r.tn), tg: String(r.tg || '') } : {});
// My own dice at a table (§6c; map mode decision 5): the typed numbers go to the table as own, marked 🎲 there. The
// server checks each number against its die and adds them up; the card keeps the typed numbers either way. No answer in
// 4 s, offline or refused: the card says the table didn't get them (srv.own without an id), as before. An answer that
// comes too late is withdrawn, as rollSrv does.
function ownSend(spec, res){
  if (!res || !res.srv || !res.srv.own || !srActive() || !navigator.onLine) return Promise.resolve(res);
  const b = srBody(spec); if (!b) return Promise.resolve(res);
  const used = spec.dice.map(() => 0);
  b.body.own = { vals: b.body.dice.map((g, j) => { const i = b.back[j], v = res.vals[i].slice(used[i], used[i] + g.n); used[i] += g.n; return v; }) };
  if (res.d20) b.body.own.d20 = res.d20.dice.slice(0, 2);
  let late = false;
  const asked = window.SHEET.roll(b.body).then(r => {
    if (late) { if (r && r.shared && window.SHEET.unroll) window.SHEET.unroll(b.body.table, r.id).catch(() => {}); return res; }
    if (b.body.of && typeof aimNote === 'function') aimNote(b.body.of, r.hit, r.tg);
    return Object.assign({}, res, { srv: Object.assign({}, res.srv, { id: r.id, shared: !!r.shared, to: r.to || 'table' }, srAim(r)) });
  }).catch(() => res);
  return srFly(Promise.race([asked, new Promise(ok => setTimeout(() => { late = true; ok(res); }, SR_WAIT))]));
}
// hands typed numbers on once the table has them (or not): ownFx keeps the dice animation off for them (§5)
const ownThen = (spec, then) => res => ownSend(spec, res).then(r2 => { ownFx = true; try { then(r2); } finally { ownFx = false; } });
// Veiled cards: instead of afterSheet(go). apply(res) writes the server's numbers into the open roll (only server
// results; a local one keeps the device's own numbers) and gets res.srv for the card's mark.
// My own dice (§6c, ☰ → Dice rolling): the player's typed numbers go in through the same apply(), never to the server;
// "Roll for me" goes on as below (app: true skips the question).
// once: "✍️ I rolled physical dice" was pressed for this roll (§6c ownTake). Each roll the player could fix later is kept as
// ownLast (below) for the correction "✍️ I rolled physical dice"; its rerun puts typed numbers in through the same apply().
function afterShared(spec, apply, go, app){
  const once = !app && ownTake(); if (!app) ownLast = null;
  const rerun = res => { try { apply(res); } finally { go(); } };
  if (!app && (ownOn() || once)) return ownAsk(spec, ownThen(spec, res => { ownKeep(spec, res, rerun); rerun(res); }), () => afterShared(spec, apply, go, true));
  if (!srActive()) { ownKeep(spec, null, rerun); return afterSheet(go); }
  const wait = new Promise(ok => setTimeout(ok, reduceMotion() ? 0 : 340));
  // (on its way until the throw starts, the card's slide included: a turn order that came in between was shown before the die, #1326)
  srFly(Promise.all([rollSrv(spec), wait])).then(([res]) => { ownKeep(spec, res, rerun); try { if (res.srv && !res.srv.local) apply(res); else apply(null, res.srv); } finally { go(); } });
}
// Immediate rolls: go(res) with the server's numbers, or at once with local (a localRoll(spec) made by the caller).
// opt.own: ask for this one roll by hand whatever the setting (a surge step's "✍️ I rolled physical dice", §8c); with My
// own dice on (§6c) every roll asks; opt.app: the player chose "Roll for me", so the app rolls as below.
// "✍️ I rolled physical dice" (§6c ownTake) asks for this one roll as opt.own does.
function withRoll(spec, local, go, opt){
  const app = !!(opt && opt.app), once = !app && ownTake(); if (!app) ownLast = null;
  const run = res => { ownKeep(spec, res, go); go(res); };
  if (!app && (ownOn() || once || (opt && opt.own))) return ownAsk(spec, ownThen(spec, run), () => withRoll(spec, local, go, { app: true }));
  if (!srActive()) return run(local || localRoll(spec));
  rollSrv(spec).then(run);
}
// ── the correction "✍️ I rolled physical dice" (#274 C, Menno 19 Nov) ─────────────────────────────────────────────────
// His case: Second Wind rolled with real dice, then the button tapped out of habit; the app healed by its own number.
// The roll just made (ownLast) can be typed again: what that roll changed on the sheet is put back (the fields of S
// that differ from just before it, so a heal, a spent hit die), the app's roll is withdrawn from the table where the
// server allows it (an aimed attack can't be: the button isn't offered once one is aimed), and the flow runs again
// with the typed numbers, which go to the table as typed (ownThen). Offered for the rolls that change something and
// for attacks (Menno 19 Nov: not checks or saves, too much for now); not for rerolls that add to a roll (spec.again).
// It lives until the next roll starts or the card closes (§4 closeRoll → ownDone).
const OWN_REDO = new Set(['heal', 'damage', 'hitdie', 'attack', 'init', 'spell']);
let ownLast = null;   // { spec, run, before (S as JSON), srv, undo: [functions] }
function ownKeep(spec, res, run){
  ownLast = OWN_REDO.has(spec.kind) && !spec.again && (spec.dice || []).some(g => g.n > 0) && !(res && res.srv && res.srv.many)
    ? { spec, run, before: JSON.stringify(S), srv: res ? res.srv || null : null, undo: [] } : null;
}
// a flow whose roll changes more than S (the short rest's log of hit dice, §18e) says how to take that back too
const ownUndo = fn => { if (ownLast) ownLast.undo.push(fn); };
const ownDone = () => { ownLast = null; };
// the card's button, when this card's roll is the one kept (srMark below)
const ownRedoBtn = srv => {
  const L = ownLast; if (!L || (L.srv || null) !== (srv || null)) return '';
  // an aimed attack's HIT or MISS is answered (and the server keeps it): not offered. Its damage is (the land follows)
  if (L.spec.kind === 'attack' && ((srv && srv.tn) || (typeof cur !== 'undefined' && cur && cur.aim && cur.aim.tn))) return '';
  // (Menno 25 Nov: a line saying what it's for on the left, so the row isn't a lone button with empty space beside it)
  return '<div class="nextrow redorow"><span class="redolead">{{rolls.own.redoLead}}</span><button type="button" class="btn small mine" data-act="ownredo">✍️ {{rolls.own.redo}}</button></div>';
};
// The correction sits once, right under the card's numbers (the To hit line, the weapon's damage line, the Hit dice
// line), where srMark puts it (#367, Menno 25 Nov: "below where the numbers are"). The card has no other copy: the rows'
// "I rolled it" buttons and the hit card's damage row are gone.
// puts S back as it was just before the kept roll, field by field (§3 fieldsOf), then saves as an ordinary change
function ownRestore(L){
  L.undo.slice().reverse().forEach(f => { try { f(); } catch (_) { /* the flow's own part is gone */ } });
  const was = JSON.parse(L.before), a = fieldsOf(was), b = fieldsOf(S);
  new Set(Object.keys(a).concat(Object.keys(b))).forEach(f => {
    if (JSON.stringify(a[f]) === JSON.stringify(b[f])) return;
    const i = f.indexOf('.'), k = i > 0 && MAP_KEYS.includes(f.slice(0, i)) ? f.slice(0, i) : null;
    if (k) { const m = Object.assign({}, S[k]), e = f.slice(i + 1); if (e in (was[k] || {})) m[e] = was[k][e]; else delete m[e]; S[k] = m; }
    else if (f in was) S[f] = was[f]; else delete S[f];
  });
  save(); paintRes(); paintVitals(); if (typeof paintUse === 'function') paintUse();
}
// the correction "✍️ I rolled physical dice" pressed (§20): the entry, then the flow again with the typed numbers. Cancel keeps the
// app's roll as it was.
function ownRedo(){
  const L = ownLast; if (!L) return;
  ownAsk(L.spec, ownThen(L.spec, res => {
    if (ownLast !== L) return;   // another roll started meanwhile: that one stands
    ownRestore(L);
    const old = L.srv;
    if (old && old.id && old.shared && SR.table && window.SHEET.unroll && !(res.srv && res.srv.id === old.id))
      window.SHEET.unroll(SR.table.id, old.id).catch(() => {});
    ownKeep(L.spec, res, L.run); L.run(res);
  }), () => {}, { redo: true });
}
// The card's line about where the roll went ('' without a table). Typed numbers (§6c, srv.own) say so: at a table,
// that the table didn't roll them.
const srMark = srv => srMark1(srv) + ownRedoBtn(srv);
const srMark1 = srv => !srv ? '' : srv.many ? '<div class="srmark">{{sheet.shared.tooManyToType}}</div>'
  : srv.own && srv.shared ? '<div class="srmark own">'+(srv.to === 'dm' ? '{{rolls.own.toDm}}' : '{{rolls.own.shared table='+esc(srv.table || '')+'}}')+'</div>'
  : srv.own ? '<div class="srmark own">'+(srv.table && !srv.id ? '{{sheet.shared.ownNotShared}}' : '{{sheet.shared.ownDice}}')+'</div>' : srv.local ? '<div class="srmark local">{{sheet.shared.notShared}}</div>'
  : srv.to === 'self' ? '<div class="srmark">{{sheet.shared.justYou}}</div>'
  : srv.to === 'dm' && srv.shared ? '<div class="srmark dm">{{sheet.shared.toDmOnly}}</div>'
  : srv.shared ? '<div class="srmark">{{sheet.shared.sharedWith table='+esc(srv.table || '')+'}}</div>' : '<div class="srmark">{{sheet.shared.notSharedOff}}</div>';

// ── Roll to: the table, the DM only, just you ───────────────────────────────────────────────────────────────
// A choice at the top of Quick roll. It holds for the next roll card (its damage and rerolls too) and goes back to
// "Table" when that card closes, so a hidden roll never turns into a habit by accident. "DM only" shows when the
// table has a DM; the others then see "rolled to the DM". "Just me": the server still rolls, nothing is shared.
// "DM only" at a table without a DM (switched tables, the DM stepped down) stays private: just you, never the table.
// A roll that never opens a card (a reroll from a closed card…) doesn't reach closeRoll: once the roll card is
// gone, no roll is still on its way (SR.flying, #312: an immediate roll's card opens only when a slow answer is in)
// and no burst or dice animation is playing (fxBusy, §5: with motion on, that card opens only after it), the choice
// goes back to Table anyway.
function srTo(){
  const t = SR.to === 'dm' && !(SR.table && SR.table.has_dm) ? 'self' : SR.to || 'table';
  if (t !== 'table' && !SR.toUsed) { SR.toUsed = true; const chk = () => { const dk = $('#dock'); if ((dk && !dk.hidden) || SR.flying > 0 || fxBusy) return setTimeout(chk, 1000); srToDone(); }; setTimeout(chk, 1500); }
  return t;
}
// the roll card closed (§4 closeRoll): a choice that was used goes back to Table
function srToDone(){ if (!SR.toUsed) return; SR.toUsed = false; SR.to = 'table'; const b = $('#srto'); if (b) b.outerHTML = srToBox(); }
function srToSet(to){ SR.to = ['table', 'dm', 'self'].indexOf(to) >= 0 ? to : 'table'; SR.toUsed = false; const b = $('#srto'); if (b) b.outerHTML = srToBox(); }
function srToBox(){
  if (!srActive()) return '';
  const opts = [['table', '🎲 {{plain:sheet.shared.toTable}}']].concat(SR.table.has_dm ? [['dm', '🤫 {{plain:sheet.shared.toDm}}']] : [], [['self', '🙈 {{plain:sheet.shared.toSelf}}']]);
  const cur = opts.some(o => o[0] === SR.to) ? SR.to : 'table';
  return '<div class="qrsec qrto" id="srto"><h3 class="menuh">{{sheet.shared.rollTo}}</h3><div class="tochoice" role="radiogroup" aria-label="{{attr:sheet.shared.rollTo}}">'
    + opts.map(([k, l]) => '<button type="button" class="btn tobtn'+(k === cur ? ' on' : '')+'" role="radio" aria-checked="'+(k === cur)+'" data-act="srto" data-to="'+k+'">'+esc(l)+'</button>').join('')
    + '</div>'+(cur !== 'table' ? '<p class="small muted qrtonote">{{sheet.shared.nextOnly}}</p>' : '')+'</div>';
}

// ── The table: which one, its feed ─────────────────────────────────────────────────────────────────────────
// Asks the server which tables this character is at, picks the one to roll to (the last one picked for it, #699,
// else the one rolled to last, else the first) and listens to its feed. Runs once the sheet is up (§13 render).
async function srBoot(pick){
  if ((SR.booted && pick === undefined) || !srPossible()) return; SR.booted = true;   // pick (a table id, or ''): read again (§23 code tables)
  SR.share = !window.SHEET.character.hide_rolls;
  let list = [];
  try { list = (await window.SHEET.tables()).tables || []; } catch (_) { return false; }
  SR.tables = list;
  if (pick) { ui.rollTable = pick; saveUi(); }
  const was = SR.table && SR.table.id;
  const want = ui.rollTable;
  SR.table = list.find(t => t.id === want) || list.slice().sort((a, b) => String(b.last).localeCompare(String(a.last)))[0] || null;
  if (pick !== undefined && SR.table && SR.table.id === was) {   // read again, same table: keep listening, fresh names
    srRepaint(); return; }
  SR.to = 'table'; SR.toUsed = false;   // another table: a "DM only" choice doesn't come along
  SR.feed = []; srListen(); srRepaint();
  // the first sheet at a table brings the "At the table" tips (§99, #82)
  if (srActive() && typeof tipsMeet === 'function') setTimeout(() => tipsMeet(3), 1200);
}
// This character was taken off table id, or left it on another device (#1265): the tables are read again, until an answer
// comes, so the turn strip, the chests and the handouts of that table go. The next fight there may ask for Initiative again
async function srOff(id){
  for (let ms = 5000; SR.table && SR.table.id === id; ms = Math.min(60000, ms * 2)) {
    if (await srBoot('') !== false) { if (!(SR.table && SR.table.id === id)) { ui.initFor = 0; saveUi(); } return; }
    await new Promise(r => setTimeout(r, ms)); }
}
// Switches the table rolls go to (the "Rolling to" picker), remembered for this character (ui.rollTable, which follows it
// to every device through S.pref since #699 slice B, §3)
function srSetTable(id){
  const t = SR.tables.find(x => x.id === id); if (!t || t === SR.table) return;
  SR.table = t; SR.to = 'table'; SR.toUsed = false; ui.rollTable = id; saveUi(); SR.feed = []; srListen(); srRepaint();
  paintBoardBtn(); mapPaint();   // (§12: the other table has a map, or none)
}
// The campaign picture the DM hung on a code table (#554, Menno 1 Dec): its players have no campaign card on the home
// page, so it shows as a banner on the Rolls card, under the table's name (a D&D Beyond campaign's players see theirs on
// that card). table_pics' rule lets only accounts seated at the table read it (#536). Read again on a table switch and
// when the page shows again, so a picture the DM removed goes then.
function srPic(){
  const t = SR.table, was = SR.pic, get = window.SHEET.campaignPic;
  if (!t || t.kind !== 'code' || !get) { SR.pic = ''; if (was) srRepaint(true); return; }
  get(t.id).then(u => { if (SR.table !== t) return; SR.pic = u || ''; if (SR.pic !== was) srRepaint(true); }, () => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && SR.table) srPic(); });
// Back on a sheet that's at no table: did its player sit down meanwhile (the Join QR opens in another tab)? Then this
// sheet is at the table too, without a reload (#1216). One small read, at most every 10 seconds, only without a table.
var srLooked = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !SR.booted || SR.table || !srPossible() || Date.now() - srLooked < 10000) return;
  srLooked = Date.now();
  try { if (((await window.SHEET.tables()).tables || []).length && !SR.table) srBoot(''); } catch (_) {}   // offline: next time
});
// No map on the table yet (#1240): look again when the turn order moves (§23b trSet) or the player comes back to the page, at
// most once a minute (a look that comes sooner waits for its minute, it isn't dropped), so "Place on map" comes without a
// reload. Once there is one, nothing asks any more.
var srMapAt = Date.now(), srMapTm = 0;
async function srMapLook(){
  const t = SR.table, wait = srMapAt + 60000 - Date.now(); if (!t || t.map !== false || document.visibilityState !== 'visible' || !navigator.onLine) return;
  if (wait > 0) { if (!srMapTm) srMapTm = setTimeout(() => { srMapTm = 0; srMapLook(); }, wait); return; }
  srMapAt = Date.now();
  try { const n = ((await window.SHEET.tables()).tables || []).find(x => x.id === t.id); if (n && SR.table === t) t.map = n.map; } catch (_) {}   // (§12 draws the spells again)
}
document.addEventListener('visibilitychange', srMapLook);
// Listens to the table's feed: the first answer only fills the list, later ones also show a live card for every roll
// by someone else. window.SHEET.feed refetches after a reconnect; rolls already seen (by id) never show twice.
function srListen(){
  if (SR.unsub) { try { SR.unsub(); } catch (_) {} SR.unsub = null; }
  trWatch();   // the table's turn order (§23b) follows the table too
  hoListen();  // and its handouts (§23c, #339)
  chListen();  // and its treasure chests (§23d, #297)
  srPic();     // and its campaign picture (#554)
  if (!SR.table || !SR.table.feed) return;
  let first = true;
  // at a table other players' rolls play here in 3D (D3, §6), and a remote roll without three.js shows nothing:
  // load it now rather than at this sheet's first own roll (#89 moved that load; merge chat, 12 Nov)
  if (window.d3Load && d3Can()) window.d3Load();   // (no WebGL here: nothing to load, #323)
  SR.unsub = window.SHEET.feed(SR.table.feed, rolls => {
    const list = Array.isArray(rolls) ? rolls : [], fresh = list.filter(e => e && e.id && !SR.seen.has(e.id));
    fresh.forEach(e => SR.seen.add(e.id));
    SR.feed = list;
    // live cards only for rolls of the last minute (after a reconnect, older ones just go in the list)
    if (!first) { const theirs = fresh.filter(e => e.c !== window.SHEET.character.id && e.at > Date.now() - 60000);
      theirs.forEach(srToast); const last = theirs.filter(e => e.at > Date.now() - 10000).pop(); if (last) srTheirDice(last); }
    first = false; srRepaint(true);
  });
}
// ── The others' dice on your screen (shared rolling 2a) ─────────────────────────────────────────────────────────
// Someone else's roll at your table plays as their 3D dice, in their set, over your screen: lighter than your own
// throw (no dimming, it never takes a tap) and with their name. Only when this device shows others' dice (☰ → Customise →
// "Show the others' dice", on by default), motion is allowed, the page is in view, and nothing else is playing or open (your own roll,
// a dialog); a newer one waiting replaces an older (at most one queued). Your own roll stops it straight away (fx, §5).
// Hidden rolls and rolls to the DM carry no numbers, so they never play.
var srQueued = null;
function srTheirDice(e){
  if (ui.othersDice === false || e.h || !e.g || reduceMotion() || document.hidden || typeof dice3d !== 'function' || !d3Ready()) return;
  if (fxBusy || document.querySelector('.throwfx, .askpop, .dmaker, .diceask, dialog[open], .modal.open')) { srQueued = e; return; }
  // the dice as drawn: d4–d20 (a d100 is left out), the d20 that didn't count dimmed, at most 12
  const dice = [];
  e.g.forEach((g, i) => { if (![4, 6, 8, 10, 12, 20].includes(+g.s)) return;
    if (i === 0 && e.d20 && Array.isArray(e.d20.dice)) dice.push(...d20Dice({ dice: e.d20.dice.map(Number), pick: +e.d20.pick }));
    else (g.v || []).forEach(v => dice.push({ s: +g.s, v: +v })); });
  if (!dice.length) return;
  const set = srTheirSet(e);
  if (typeof sndTheirs === 'function') sndTheirs(e, dice, set);   // their dice's sounds, quieter (§6d)
  dice3d(dice.slice(0, 12), () => { if (srQueued) { const q = srQueued; srQueued = null; if (Date.now() - q.at < 10000) setTimeout(() => srTheirDice(q), 300); } },
    { set, who: e.by, remote: true });
}
// Their set, drawn on this device: a set of their own from its cd (checked again), else the same key if this device
// has it, else this look's default set
function srTheirSet(e){
  const cd = e.cd && cdClean(e.cd);
  if (cd) { cdFont(cd.font); return cdSet({ id: 'remote', name: '', cd }); }
  const own = e.set && Object.prototype.hasOwnProperty.call(DICE_SETS, e.set) ? DICE_SETS[e.set] : null;   // (not __proto__ & co.)
  return own && !own.custom ? own : DICE_SETS[DEFAULT_DICE];
}
// The Share switch (☰ menu): stored on the character (hide_rolls), so it holds on every device
async function srShare(on){
  SR.share = on; srRepaint();
  try { await window.SHEET.setShare(on); } catch (_) { SR.share = !on; srRepaint(); }
}
// Redraws what shows shared-roll state. feedOnly (a new roll): just the Rolls list, and not while its "Rolling to"
// picker has the focus (redrawing would close it). Otherwise (table found, switch flipped) also an open menu, and the
// Notes tab once, to add its 🎲 Rolls sub-tab, unless a note is being typed there.
// One line above the cards for the table's co-DM (#1236): the DM names them elsewhere, and nothing here said so. It
// follows the live table record (§23b trWatch), so it goes when the DM names someone else.
function coLine(){
  if (!srActive() || !SR.table.codm) return '';
  return '<p class="coline"><span>{{sheet.shared.coLine table='+escName(SR.table.name || '{{plain:sheet.shared.yourTable}}')+'}}</span> <a class="btn" href="/dm?table='+encodeURIComponent(SR.table.id)+'"><span aria-hidden="true">🛡️</span> {{sheet.shared.coOpen}}</a></p>';
}
function coPaint(){ const el = $('#cobox'), h = coLine(); if (el && el._h !== h) { el._h = h; el.innerHTML = h; } }
function srRepaint(feedOnly){
  if (!feedOnly) coPaint();
  const p = $('#srpanel'); if (p && !(document.activeElement && p.contains(document.activeElement))) p.outerHTML = srPanel();
  if (feedOnly) return;
  if (typeof menuOpen !== 'undefined' && menuOpen && !document.querySelector('.dmaker')) paintMenu();
  const el = document.querySelector('[data-panel="notes"]'), draft = $('#note-text');
  if (el && (SR.table || srPossible()) && noteScope !== 'rolls' && !el.querySelector('[data-k="rolls"]') && !(draft && draft.value)) { el.innerHTML = notesPanel(); markText(el); paintNotes(); }
}

// ── How a roll reads ───────────────────────────────────────────────────────────────────────────────────────
// "d20 14 · 9 + 3", the dice of an entry (the d20 that counts first, the other struck through)
function srDice(e){
  const parts = (e.g || []).map((g, i) => (i === 0 && e.d20 ? e.d20.dice.map(Number).map(v => v === +e.d20.pick ? '<b>'+v+'</b>' : '<s>'+v+'</s>').join(' ') : (g.v || []).map(Number).join(' + ')));
  const dn = (e.g || []).map(g => g.n+'d'+g.s).join(' + ');
  return '<span class="srdn">'+esc(dn)+'</span> '+parts.join(', ')+(e.mod ? ' <span class="srmod">'+(e.mod > 0 ? '+' : '−')+' '+Math.abs(e.mod)+'</span>' : '');
}
// a natural 20 or 1 on the d20 that counts
const srNat = e => { const p = e.d20 ? e.d20.pick : (e.g && e.g[0] && e.g[0].s === 20 && e.g[0].n === 1 ? e.g[0].v[0] : 0); return p === 20 ? 20 : p === 1 ? 1 : 0; };
// one entry as a row of the Rolls list
// a roll's time as 24-hour HH:MM in the device's own time zone (Menno: no AM/PM, whatever the browser's language)
const srTime = at => { const d = new Date(+at); return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
// map mode (#248): a roll typed from real dice says so (🎲 real dice), and an attack aimed at an enemy shows its name and
// HIT or MISS (the whole table sees it, Menno 19 Nov; never the AC). Escaped: the names come from the DM's fight.
// On a line of their own after the dice (the dice line is one line, cut with … when long); no 🎯 here, so "Goblin boss:
// HIT" fits the 390 px feed's narrow column on one line. '' without either.
const srTags = e => !e.o && !e.tn ? '' : '<span class="srtags">'+(e.o ? '<span class="srflag own">🎲 {{rolls.aim.realDice}}</span>' : '')
  + (e.tn ? (e.o ? ' ' : '')+'<span class="srflag aim'+(e.hit === true ? ' hit' : e.hit === false || srMissed(e, SR.feed) ? ' miss' : '')+'">'+srTn(e)+'</span>' : '')+'</span>';
// damage of an attack that missed (#1326): the damage row has no hit of its own, so the newest answer among its attack and that one's
// rerolls counts (a reroll or "Wrong target?" can turn a MISS into a HIT). The DM's feed does the same (web/dm.js row)
const srMissed = (e, feed) => e.k === 'damage' && !!e.of && (feed.filter(x => x.k === 'attack' && (x.id === e.of || x.of === e.of) && typeof x.hit === 'boolean').sort((a, b) => b.at - a.at)[0] || {}).hit === false;
// the target's name and HIT or MISS, its last word kept with the result (no lone "HIT" on a line at 390 px)
const srTn = e => esc(String(e.tn)).replace(/ (?=\S+$)/, '\u00a0')+(e.hit === true ? ':\u00a0{{rolls.aim.hit}}' : e.hit === false || srMissed(e, SR.feed) ? ':\u00a0{{rolls.aim.miss}}' : '');
function srRow(e){
  const time = srTime(e.at), me = e.c === window.SHEET.character.id;
  if (e.h) return '<div class="rlrow hid"><span class="srt">'+time+'</span><span class="srwho">'+esc(e.by)+'</span><span class="srwhat">'+(e.c ? '{{sheet.shared.rolledToDm}}' : '{{sheet.shared.dmHidden}}')+'</span></div>';
  const nat = srNat(e);
  return '<div class="rlrow'+(nat === 20 ? ' nat20' : nat === 1 ? ' nat1' : '')+(me ? ' me' : '')+'"><span class="srt">'+time+'</span><span class="srwho">'+esc(e.by)+(me ? ' <span class="small muted">{{sheet.shared.you}}</span>' : '')+'</span>'
    + '<span class="srwhat">'+(e.of ? '↻ ' : '')+esc(e.l || '')+'<span class="srline">'+srDice(e)+'</span>'+srTags(e)+'</span><span class="srtot">'+(+e.t)+'</span></div>';
}
// A live card at the top of the screen for someone else's roll: who, what, the total; gone after 6 s or a tap; at
// most three at once (the oldest goes first). A roll to the DM only shows as "rolled to the DM".
function srToast(e){
  if (document.hidden) return;
  const el = document.createElement('div'); el.className = 'srtoast'; el.setAttribute('role', 'status');
  const nat = srNat(e); if (nat === 20) el.classList.add('nat20'); if (nat === 1) el.classList.add('nat1');
  el.innerHTML = e.h ? '<span class="srwho">🙈 '+esc(e.by)+'</span> <span class="srwhat">'+(e.c ? '{{sheet.shared.rolledToDm}}' : '{{sheet.shared.dmHidden}}')+'</span>'
    : '<span class="srwho">🎲 '+esc(e.by)+'</span> <span class="srwhat">'+esc(e.l || '')+'</span> <b class="srtot">'+(+e.t)+'</b>'+(nat ? '<span class="srflag">'+(nat === 20 ? '{{sheet.shared.nat20}}' : '{{sheet.shared.nat1}}')+'</span>' : '')+'<span class="srline">'+srDice(e)+'</span>'+srTags(e);
  let stack = $('#srtoasts'); if (!stack) { stack = document.createElement('div'); stack.id = 'srtoasts'; stack.setAttribute('aria-live', 'polite'); document.body.appendChild(stack); }
  enterPre(el); stack.appendChild(el); enterGo(el);
  const bye = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }; el._bye = bye;
  // more than three: the oldest leave the way every toast leaves (a fade up), not by vanishing (review-animations, 11 Nov)
  [...stack.children].filter(x => !x.classList.contains('out')).slice(0, -3).forEach(x => x._bye ? x._bye() : x.remove());
  el.addEventListener('click', bye); setTimeout(bye, 6000);
}
// The 🎲 Rolls sub-tab (Notes, §17) is srPanel() then srTablesCard(), each redrawn on its own: the "Rolling to" picker when there's more than one table, then the feed, newest
// first. #srpanel is redrawn in place when the feed changes.
function srPanel(){
  if (!SR.table) return '<section class="card" id="srpanel"><p class="muted" style="margin:0">{{sheet.shared.noTable}}</p></section>';
  const pick = SR.tables.length > 1 ? '<label class="srpick"><span class="small muted">{{sheet.shared.rollingTo}}</span><select data-act="srtable">'+SR.tables.map(t => '<option value="'+esc(t.id)+'"'+(t === SR.table ? ' selected' : '')+'>'+esc(t.name || '{{plain:sheet.shared.yourTable}}')+'</option>').join('')+'</select></label>' : '';
  const list = SR.feed.slice().reverse();
  return '<section class="card" id="srpanel"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🎲</span>{{sheet.shared.rolls}}</h2><span class="small muted">'+esc(SR.table.name || '')+'</span></div>'
    + (SR.pic ? '<img class="srpic" src="'+esc(SR.pic)+'" alt="{{attr:sheet.shared.campaignPic table='+esc(SR.table.name || '{{plain:sheet.shared.yourTable}}')+'}}" decoding="async">' : '')+pick
    + (SR.share ? '' : '<p class="small srwarn">{{sheet.shared.youreNotSharing}}</p>')
    + (list.length ? '<div class="srlist">'+list.map(srRow).join('')+'</div>' : '<p class="muted" style="margin:0">{{sheet.shared.empty}}</p>')
    + '<p class="small muted" style="margin:10px 0 0">{{sheet.shared.kept}}</p></section>';
}

// ── Code tables (phase 2b): join, make, leave, manage ─────────────────────────────────────────────────────────
// For groups outside a D&D Beyond campaign (or a second group for the same character). Under the Rolls list: this
// character's tables (a code table with its code to share, Leave, and for its maker or DM a new code, removing a
// character and Delete), then Join with a code and Make a table. srTab holds what's being typed and the last message.
var srTab = { msg: '', bad: false, busy: false, open: '' };   // open: the table whose manage row is showing
function srTablesCard(){
  if (!window.SHEET.tableDo || VIEW || window.SHEET.copy || window.SHEET.trial) return '';
  const me = window.SHEET.character.id;
  const rows = SR.tables.map(t => {
    const code = t.kind === 'code', others = (t.members || []).filter(m => m.character !== me);
    const manage = code && t.manage && srTab.open === t.id ? '<div class="srmanage">'
        + (others.length ? '<p class="small muted">{{sheet.shared.removeWho}}</p><div class="srkick">'+others.map(m => '<button type="button" class="btn small" data-act="srtkick" data-t="'+esc(t.id)+'" data-c="'+esc(m.character)+'">✕ '+esc(m.name)+'</button>').join('')+'</div>' : '')
        + '<div class="saverow"><button type="button" class="btn small" data-act="srtdel" data-t="'+esc(t.id)+'">{{sheet.shared.deleteTable}}</button><button type="button" class="btn small" data-act="srtcode" data-t="'+esc(t.id)+'">{{sheet.shared.newCode}}</button></div></div>' : '';
    return '<div class="srtrow"><div class="srtname"><b>'+esc(t.name || '{{plain:sheet.shared.yourTable}}')+'</b><span class="small muted">'+(code ? '{{sheet.shared.kindCode}}' : '{{sheet.shared.kindCampaign}}')+(t.dm ? ', {{sheet.shared.youRun}}' : '')+'</span></div>'
      + (code ? '<div class="srtcode"><code>'+esc(t.code)+'</code><button type="button" class="btn small" data-act="srtcopy" data-code="'+esc(t.code)+'">{{sheet.shared.copyCode}}</button>'
          + (t.manage ? '<button type="button" class="btn small" data-act="srtmanage" data-t="'+esc(t.id)+'" aria-expanded="'+(srTab.open === t.id)+'">{{sheet.shared.manage}}</button>' : '')
          + '<button type="button" class="btn small" data-act="srtleave" data-t="'+esc(t.id)+'">{{sheet.shared.leave}}</button></div>' : '')
      + manage + '</div>';
  }).join('');
  return '<section class="card srtables" id="srtables"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🍻</span>{{sheet.shared.tables}}</h2></div>'
    + (rows || '<p class="small muted">{{sheet.shared.noTablesYet}}</p>')
    + '<div class="srjoin"><label class="small muted" for="srcode">{{sheet.shared.joinLabel}}</label><div class="srfield"><input id="srcode" autocomplete="off" autocapitalize="characters" maxlength="14" placeholder="TBL-XXXXXXXX">'
      + '<button type="button" class="btn primary" data-act="srtjoin"'+(srTab.busy ? ' disabled' : '')+'>{{sheet.shared.join}}</button></div></div>'
    + '<details class="srmake"><summary>{{sheet.shared.makeTitle}}</summary><p class="small muted">{{sheet.shared.makeText}}</p>'
      + '<div class="srfield"><input id="srname" maxlength="60" autocomplete="off" placeholder="{{attr:sheet.shared.namePh}}"><button type="button" class="btn primary" data-act="srtmake"'+(srTab.busy ? ' disabled' : '')+'>{{sheet.shared.make}}</button></div></details>'
    + (srTab.msg ? '<p class="small srtmsg'+(srTab.bad ? ' bad' : '')+'" role="status">'+esc(srTab.msg)+'</p>' : '') + '</section>';
}
const srTablesPaint = () => { const b = $('#srtables'); if (b) b.outerHTML = srTablesCard(); };
// One table action: calls the server, then reads this character's tables again (and switches to a table just joined
// or made). Errors show under the card in the server's words.
async function srTableAct(what, body, pick, done){
  if (srTab.busy) return; srTab.busy = true; srTab.msg = ''; srTablesPaint();
  try {
    const res = await window.SHEET.tableDo(what, body || {});
    srTab.msg = done ? done(res) : ''; srTab.bad = false;
    await srBoot((pick && pick(res)) || '');   // read the tables again; a table just joined or made becomes the one rolled to
  } catch (e) { srTab.msg = e && e.unsure ? '{{plain:common.once.unsure}}' : (e && e.response && e.response.message) || '{{plain:sheet.shared.tableFailed}}'; srTab.bad = true;
    if (e && e.unsure) { await srBoot(''); addEventListener('dt-recheck', () => srBoot('').then(srTablesPaint), { once: true }); } }   // it may have been made (#1207)
  srTab.busy = false;
  const p = $('#srpanel'); if (p) p.outerHTML = srPanel(); srTablesPaint();
}
function srTableJoin(){ const v = ($('#srcode') || {}).value || ''; if (!v.trim()) return; srTableAct('join', { code: v.trim() }, r => r.table.id, r => '{{plain:sheet.shared.joined name='+(r.table.name || '')+'}}'); }
function srTableMake(){ const v = (($('#srname') || {}).value || '').trim(); if (!v) return; srTableAct('', { name: v }, r => r.table.id, r => '{{plain:sheet.shared.made code='+(r.code || '')+'}}'); }
function srTableLeave(id){ srTableAct('leave', { table: id }, null, null); }
function srTableKick(id, c){ srTableAct('kick', { table: id, character: c }, () => id, () => '{{plain:sheet.shared.kicked}}'); }
function srTableCode(id){ srTableAct('code', { table: id }, () => id, () => '{{plain:sheet.shared.codeChanged}}'); }
function srTableDel(id){
  if (srTab.sure !== id) { srTab.sure = id; srTab.msg = '{{plain:sheet.shared.deleteSure}}'; srTab.bad = true; return srTablesPaint(); }
  srTab.sure = ''; srTableAct('delete', { table: id }, null, null);
}
// Enter in the code or name field does what its button does
document.addEventListener('keydown', e => { if (e.key !== 'Enter' || !e.target || !e.target.id) return;
  if (e.target.id === 'srcode') { e.preventDefault(); srTableJoin(); } else if (e.target.id === 'srname') { e.preventDefault(); srTableMake(); } });
function srTableCopy(code, btn){
  const ok = () => { if (btn) btn.textContent = '{{plain:sheet.shared.copied}}'; };
  try { navigator.clipboard.writeText(code).then(ok, () => {}); } catch (_) {}
}
// The ☰ menu's Shared rolls row: the Share switch and who's at the table; before verifying, how to join one
function srMenuRow(){
  if (!srPossible()) return '';
  if (!SR.table) return window.SHEET.partyLog ? '' : '<div style="height:8px"></div><div class="menulink srmenu static"><span class="mico" aria-hidden="true">🔶</span><span class="dst"><b>{{sheet.shared.rollWithParty}}</b><span>{{sheet.shared.verifyFirst}}</span></span></div>';
  const others = [...new Set((SR.table.members || []).filter(m => m.character !== window.SHEET.character.id).map(m => m.name))];
  return '<div style="height:8px"></div><div class="menulink srmenu static"><span class="mico" aria-hidden="true">🔶</span><span class="dst"><b>{{sheet.shared.shareMyRolls}}</b><span>'
    + (others.length ? '{{sheet.shared.withNames table='+escName(SR.table.name || '{{plain:sheet.shared.yourTable}}')+' names='+escName(others.join(', '))+'}}' : '{{sheet.shared.aloneSoFar table='+escName(SR.table.name || '{{plain:sheet.shared.yourTable}}')+'}}')+'</span></span>'
    + helpQ('table') + '<button class="sw" role="switch" data-act="srshare" aria-checked="'+SR.share+'" aria-label="{{attr:sheet.shared.shareMyRolls}}"><span></span></button></div>'
    // this device: play the others' dice over the screen (2a), on unless switched off
    + '<div style="height:8px"></div><div class="menulink srmenu static"><span class="mico" aria-hidden="true">🔶</span><span class="dst"><b>{{sheet.shared.othersDice}}</b><span>{{sheet.shared.othersDiceSub}}</span></span>'
    + '<button class="sw" role="switch" data-act="srothers" aria-checked="'+(ui.othersDice !== false)+'" aria-label="{{attr:sheet.shared.othersDice}}"><span></span></button></div>'
    + hoMenuRow();   // ☰ → 📜 Handouts (§23c, #339)
}
// the "Rolling to" picker is a <select>: a change, not a click
document.addEventListener('change', e => { const s = e.target.closest && e.target.closest('select[data-act="srtable"]'); if (s) srSetTable(s.value); });
// once the sheet is up: find the table (async; the sheet works the same until it answers)
srBoot();
