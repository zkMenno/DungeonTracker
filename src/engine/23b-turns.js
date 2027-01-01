/* ============================================================================
   §23b TURN ORDER — the DM's fight on the players' sheets (web app; server: POST /api/tables/turns in
   server/pb_hooks/table.pb.js, field tables.turns from migration 1763300000_turn_order.js; DM side: web/dm.js)
   Why: the DM keeps the turn order on the DM screen. Players used to have to ask "whose turn is it?". Now, while the DM
   runs a fight, the sheet of every player at that table shows a compact strip under the tiles:
     "⚔️ ROUND 2 / Your turn!"   "⚔️ ROUND 2 / Gorrak's turn  [You're next]"   "⚔️ ROUND 1 / Roll Initiative!  [Roll]"
   The last one stays until this character is in the order, with whose turn it is in the small line; Roll throws the die.
   Tapping it opens the whole order (names and Initiative totals; a roll made behind the screen shows "?" for the
   number, and the DM's own as "A hidden figure": the DM's device never sends either). No fight → no strip.
   Live: the sheet listens to its table's record (window.SHEET.watchTable), so New fight, Next turn and End fight on
   the DM screen show here within a second or two. When it becomes this character's turn, screen readers hear
   "Your turn!" once (say(), §2), and the strip pulses (not with reduced motion).
   Only for the table rolls go to (SR.table, §23), on your own sheet in the web app (not shared, copied or try-out
   sheets). A fight the DM hasn't touched for 6 hours is treated as over (a forgotten fight shouldn't stay forever).
   #346: on your turn the phone buzzes where it can and a banner shows ("Your turn!"), and "You're next" one turn
   before, from the DM's first Next turn on (#1326); ☰ → Your turn alerts turns both off on this device (turnAlert, turnAlertsOn).
   Defines: TR, trWatch, trStrip, trPaint, trToggle, turnAlert, turnAlertsOn.  Relies on: SR (§23), window.SHEET.watchTable (web/sheet-boot.js),
   esc, $, say (§2), VIEW (§3), reduceMotion (§4).
   ============================================================================ */
// var, not const: render() (§13) draws the strip's box and may run before this section has loaded
var TR = { turns: null, unsub: null, open: false, table: '', key: '', nkey: '', moved: 0 };
const TR_STALE = 6 * 3600000;
// the strip can show: your own sheet in the web app, at a table
const trOn = () => !!(window.SHEET.watchTable && typeof SR !== 'undefined' && SR && SR.table && !VIEW && !window.SHEET.copy && !window.SHEET.trial);

// The order as it came from the server, checked again (it's the DM's data, read by everyone at the table): null
// unless it has a start time, a round and a list; rows without a name are dropped; cur kept on the list.
function trClean(v){
  if (!v || typeof v !== 'object' || !+v.since || !Array.isArray(v.list)) return null;
  if (+v.at && Date.now() - +v.at > TR_STALE) return null;
  const list = v.list.filter(x => x && typeof x.n === 'string' && x.n).slice(0, 30)
    .map(x => ({ n: x.n, t: Number.isInteger(x.t) ? x.t : null, c: typeof x.c === 'string' ? x.c : '', b: x.b === true, d: x.d === true }));   // b: an enemy at half HP or below (DM tools phase 3: a yes/no, never a number); d: a Name only enemy that's down (#290)
  return { since: +v.since, round: Math.max(1, Math.floor(+v.round) || 1), cur: list.length ? Math.min(list.length - 1, Math.max(0, Math.floor(+v.cur) || 0)) : 0, list };
}
// is this character in t's order (they rolled Initiative, or the DM put them in)?
const trIn = t => t.list.some(x => x.c === window.SHEET.character.id);
// Roll is offered: not in the order, and this device hasn't sent an Initiative roll in this fight. A Hidden character never gets a
// row, and the order waits while the DM's screen is closed: a second roll would replace the first one there
const trOut = t => !trIn(t) && ui.initFor !== t.since;
// called once the table or the DM has an Initiative roll (§8 rollCheckMode); one that stayed on the device doesn't count
function trRolled(){ if (!TR.turns || !trOn()) return; ui.initFor = TR.turns.since; saveUi(); trPaint(); }
// is it this character's turn in t?
const trMine = t => !!(t && t.list.length && t.list[t.cur].c === window.SHEET.character.id);

// Listens to the current table's record (again): called by §23 srListen whenever the table rolls go to changes.
// The table list from GET /api/tables already has the order, so the strip shows straight away.
function trWatch(){
  if (TR.unsub) { try { TR.unsub(); } catch (_) {} TR.unsub = null; }
  const t = trOn() ? SR.table : null;
  TR.table = t ? t.id : ''; TR.open = false;
  trSet(t ? t.turns : null, true);
  // (the first table's order came with the list a moment ago; a table switched to later is read afresh, its co-DM too, #1236)
  const now = !TR.ran; TR.ran = true;
  if (t) TR.unsub = window.SHEET.watchTable(t.id, (v, co) => { if (TR.table !== t.id) return; const n = SR.table; if (n && n.id === t.id) { n.turns = v; if (!!n.codm !== !!co) { n.codm = !!co; coPaint(); } }   // (SR.table, not t: a re-read of the tables, §23 srBoot(''), puts a new object there and keeps this listener)
    trSet(v); }, now && t.turns !== undefined);
}
// A new order: kept, drawn, and said when it just became this character's turn (quiet: the first one, on opening the
// sheet, isn't said: the strip shows it). key = fight + round + whose turn, so Next turn round the table to you
// again is said again, but a redraw for someone else's new Initiative roll isn't.
// While a throw of your own is on its way or still in your hand ("Flick to roll"), a new order waits for it: the strip said
// "You're next" behind an Initiative die that hadn't been thrown (#1192). The newest one shows once the dice lie, or after 20 s.
let trHeld = null;   // { v, end, idle, tm }
// (someone else's dice playing here set fxBusy too, but D3.stopRemote with it: those never hold the order back)
const trThrow = () => SR.flying > 0 || (fxBusy && !(typeof D3 !== 'undefined' && D3.stopRemote));
function trHold(v){
  if (trHeld) { trHeld.v = v; return true; }
  if (!trThrow()) return false;
  const h = trHeld = { v, end: Date.now() + 20000, idle: 0 }, id = TR.table;
  // idle twice in a row: between the server's answer and the throw there is a short pause (§23 afterShared)
  h.tm = setInterval(() => { h.idle = trThrow() ? 0 : h.idle + 1; if (h.idle < 2 && Date.now() < h.end) return;
    clearInterval(h.tm); trHeld = null; if (TR.table === id) trSet(h.v, false, true); }, 250);
  return true;
}
// A Hidden enemy on top had its turn: its row leaves the players' list, and who comes next is row 1 of round 1. Only when the
// rest stayed as it was: someone who rolls above it takes that row away too. (the map has the same rule, web/board.js figurePassed)
const trPassed = (o, t) => !!(o && t && t.list.length && o.since === t.since && o.round === 1 && !o.cur && o.list.length === t.list.length + 1
  && o.list[0].n === '{{plain:home.dm.hiddenRow}}' && !o.list[0].c && o.list[0].t === null
  && t.list.every((x, i) => { const y = o.list[i + 1]; return x.n === y.n && x.c === y.c && x.t === y.t; }));
function trSet(v, quiet, now0){
  if (!quiet && !now0 && trHold(v)) return;
  if (quiet && trHeld) { clearInterval(trHeld.tm); trHeld = null; }   // another table's first order: what waited is old
  const t = trClean(v), was = TR.key, old = TR.turns, had = !!old;
  if (!quiet) srMapLook();   // (the fight moved: is there a map by now? §23)
  TR.turns = t; TR.key = t && trMine(t) ? t.since + ':' + t.round + ':' + t.cur : '';
  if (!t) TR.open = false;
  if (t && typeof tipsAside === 'function') tipsAside(); else if (had && typeof tipsBack === 'function') tipsBack();   // the tips wait for the fight to end (§99, #1029)
  // while everyone still rolls, the top of the list is only the highest so far: nobody is called before the DM's first Next turn (#1326).
  // moved: the fight in which that happened (kept, as the list can come back to its first row in round 1)
  if (t && (t.cur > 0 || t.round > 1 || trPassed(old, t))) TR.moved = t.since;
  const on = !!t && TR.moved === t.since, now = on && !!TR.key && TR.key !== was && !quiet;
  trPaint(now);
  if (now) say('{{plain:sheet.turns.sayYourTurn n=' + t.round + '}}');
  // #346: the buzz and the banner. Your turn: each time it comes round (TR.key). "You're next": once per turn of yours
  // to come (fight + the round that turn falls in), so a Hidden enemy's turn showing up in between ("A hidden figure")
  // never buzzes a second time and says nothing the strip didn't. Nothing on the first read (quiet: opening the sheet).
  const nk = on ? trNextKey(t) : '', nwas = TR.nkey; TR.nkey = nk;
  const tm = typeof tmNudge === 'function' ? tmNudge(quiet) : '';   // condition timers: new counts, and "ends next round" (§12b, #346)
  if (quiet) return;
  if (now && turnAlertsOn()) turnAlert('mine', t.round, tm);
  else if (nk && nk !== nwas && turnAlertsOn()) turnAlert('next', t.round, tm);
  else if (tm) turnBanner('tm', '⏳', tm, '{{board.extras.tmSoonSub}}');
}
// the key of this character's coming turn when it's next in t (one before), else ''
function trNextKey(t){
  const L = t.list, n = L.length, me = window.SHEET.character.id;
  if (n < 2 || trMine(t) || L[(t.cur + 1) % n].c !== me) return '';
  return t.since + ':' + (t.round + (t.cur + 1 >= n ? 1 : 0));
}
// ☰ → Your turn alerts (#346): on unless this device turned them off (localStorage dt-turn-alert, read by the board too)
const turnAlertsOn = () => { try { return localStorage.getItem('dt-turn-alert') !== 'off'; } catch (_) { return true; } };
// The banner across the top and, where the phone allows (Android Chrome; not iPhones), a buzz. Only while this page is
// on screen: a sheet in a background tab stays quiet (the board, if that's what's showing, alerts instead).
// kind 'mine' | 'next'. Tap or ✕ closes it; it goes by itself after 6 s (your turn) or 4 s.
// (tm: a condition timer's nudge, §12b tmNudge, said on the banner's second line instead of the round)
function turnAlert(kind, round, tm){
  if (!turnAlertsOn() || document.visibilityState === 'hidden') return;
  try { if (navigator.vibrate) navigator.vibrate(kind === 'mine' ? [180, 90, 180] : 90); } catch (_) {}
  turnBanner(kind, kind === 'mine' ? '⚔️' : '⏱️', kind === 'mine' ? '{{board.extras.yourTurn}}' : '{{board.extras.youreNext}}', tm ? '⏳ ' + tm : '{{sheet.turns.round n=' + round + '}}');
}
// the banner itself (also the condition timers' nudge, §12b tmNudge): words already HTML
function turnBanner(kind, emo, title, sub){
  if (document.visibilityState === 'hidden') return;
  const old = document.getElementById('turnalert'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'turnalert'; el.className = 'turnalert pre ' + kind; el.setAttribute('role', 'status');
  el.innerHTML = '<span class="emo" aria-hidden="true">' + emo + '</span><span class="tatxt"><b>' + title + '</b><span class="small">' + sub + '</span></span>'
    + '<button type="button" class="x" aria-label="{{attr:board.extras.closeAlert}}">×</button>';
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.remove('pre'));
  setTimeout(() => { if (el.isConnected) el.remove(); }, kind === 'next' ? 4000 : 6000);
}

// ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────
// a row's name in "…’s turn": a group roll's "Goblin ×11" reads "Goblin group" there (#1030; the list keeps the count)
const trName = n => { const m = /^(.*) ×\d+( \(.*\))?$/.exec(n); return m ? [m[1], ' {{plain:sheet.turns.group}}' + (m[2] || '')] : [n, '']; };   // [the part that may be cut, the rest]
// The strip (a button that opens the list) and, when open, the whole order. '' without a fight.
function trStrip(){
  const T = TR.turns; if (!T || !trOn()) return '';
  const me = window.SHEET.character.id, L = T.list, n = L.length, mine = trMine(T);
  // two fixed lines (a small "Round 2" label over whose turn it is) and a "You're next" pill, never wrapped text, so
  // no word is ever left alone on a line at phone width; a very long name is cut with …, never the "’s turn" after it (#1030; the open list has it whole)
  const next = n > 1 && !mine && L[(T.cur + 1) % n].c === me;
  const whoH = n ? '<span class="turnnm">' + esc(trName(L[T.cur].n)[0]) + '</span>' + esc(trName(L[T.cur].n)[1]) : '';
  // not in the order yet: "Roll Initiative!" stays, with whose turn it is in the small line above it, and a button that rolls
  // (#1216: it went as soon as the first enemy had rolled, and the tap that looked like the roll opened a list)
  const out = trOut(T), their = '{{sheet.turns.theirTurn name=' + whoH + '}}';
  const who = out ? '{{sheet.turns.rollInit}}' : mine ? '<b>{{sheet.turns.yourTurn}}</b>' : n ? their : '{{sheet.turns.title}}';
  const list = TR.open ? '<ol class="turnlist" id="turnlist">' + L.map((x, i) => '<li class="' + (i === T.cur ? 'on' : '') + (x.c === me ? ' me' : '') + '"' + (i === T.cur ? ' aria-current="true"' : '') + '>'
      + '<span class="turnn">' + esc(x.n) + (x.c === me ? ' <span class="small muted">{{sheet.turns.you}}</span>' : '') + (x.b ? ' <span class="turnb small" title="{{attr:sheet.turns.bloodiedHelp}}">🩸&nbsp;{{sheet.turns.bloodied}}</span>' : '') + (x.d ? ' <span class="turnd small muted">{{sheet.turns.down}}</span>' : '') + '</span>'
      + (x.t === null ? '<b class="turnt hid" title="{{attr:sheet.turns.hiddenNum}}" aria-label="{{attr:sheet.turns.hiddenNum}}">?</b>' : '<b class="turnt">' + x.t + '</b>') + '</li>').join('') + '</ol>'
      + '<p class="small muted turnnote">{{sheet.turns.note}}</p>' : '';
  return '<div class="turnstrip' + (mine ? ' mine' : '') + (TR.open ? ' open' : '') + '"><div class="turnrow"><button type="button" class="turnbar" data-act="trtoggle" aria-expanded="' + TR.open + '"' + (TR.open ? ' aria-controls="turnlist"' : '') + ' aria-label="{{attr:sheet.turns.title}}: ' + esc(trSaid(T)) + '">'
    + (out ? '' : '<span class="emo" aria-hidden="true">⚔️</span>') + '<span class="turntxt"><span class="turnround">{{sheet.turns.round n=' + T.round + '}}' + (out && n ? '<span class="turnby">, ' + their + '</span>' : '') + '</span><span class="turnwho">' + who + '</span></span>'
    + (next ? '<span class="turnnext">{{sheet.turns.onDeck}}</span>' : '') + '<span class="turnchev" aria-hidden="true">' + (TR.open ? '▴' : '▾') + '</span></button>'
    + (out ? '<button type="button" class="btn primary turnroll" data-act="rollinit" aria-label="{{attr:sheet.turns.rollInit}}">{{sheet.turns.roll}}</button>' : '') + '</div>' + list + '</div>';
}
// the strip's words as one plain line (its button's name for screen readers)
function trSaid(T){
  const L = T.list, me = window.SHEET.character.id, n = L.length;
  const what = !n ? '' : trMine(T) ? '{{plain:sheet.turns.yourTurn}}'
    : '{{plain:sheet.turns.theirTurn name=' + trName(L[T.cur].n).join('') + '}}' + (n > 1 && L[(T.cur + 1) % n].c === me ? '. {{plain:sheet.turns.onDeck}}' : '');
  return ['{{plain:sheet.turns.round n=' + T.round + '}}', what, !trOut(T) ? '' : '{{plain:sheet.turns.rollInit}}'].filter(Boolean).join('. ');
}
// Redraws the strip in place (keeps the focus on it when it had it). pulse: it just became your turn.
function trPaint(pulse){
  const el = $('#turnstrip'); if (!el) return;
  const had = document.activeElement && el.contains(document.activeElement), roll = had && document.activeElement.matches('.turnroll');
  el.innerHTML = trStrip(); trFit();
  if (had) { const b = (roll && el.querySelector('.turnroll')) || el.querySelector('.turnbar'); if (b) b.focus({ preventScroll: true }); }
  if (pulse && !reduceMotion()) { const s = el.querySelector('.turnstrip'); if (s) { s.classList.add('pulse'); setTimeout(() => s.classList.remove('pulse'), 1600); } }
}
// a cut name's box ends at its "…": the browser cuts at a whole letter and left the rest of the box empty, a gap before "group’s turn" (#1335)
function trFit(){
  document.querySelectorAll('#turnstrip .turnrow .turnnm').forEach(x => { x.style.maxWidth = ''; const w = x.clientWidth, t = x.firstChild; if (!t || x.scrollWidth <= w) return;
    const c = document.createElement('canvas').getContext('2d'), r = document.createRange(); c.font = getComputedStyle(x).font; r.setStart(t, 0);
    for (let n = t.length - 1; n > 0; n--) { r.setEnd(t, n); const to = Math.ceil(r.getBoundingClientRect().width + c.measureText('…').width) + 1; if (to <= w) { x.style.maxWidth = to + 'px'; return; } } });
}
addEventListener('resize', trFit);
// a tap on the strip (§20): open or close the whole order
function trToggle(){ TR.open = !TR.open; trPaint(); }
