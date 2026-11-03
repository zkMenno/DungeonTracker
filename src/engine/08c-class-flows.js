/* ============================================================================
   §8c CLASS FLOWS — short roll flows a class feature opens by itself, outside the attack and check flows (§8):
     • after-cast offers: a class module's afterCast(sp, r) (src/classes.js) puts one button on the card of the
       spell just cast (CAST_OFFER, castOfferRow); the Wild Magic Sorcerer's is the surge check;
     • Wild Magic Surge: d20 (2024: a 20 surges, once per turn, after a Sorcerer spell cast with a slot; 2014: the DM
       may ask for it after a Sorcerer spell of level 1+, a 1 surges), then d100. The sheet shows the d100 number and
       says to look it up in the player's own book or on D&D Beyond: the surge table is book text and is never
       copied here. A surge gives Tides of Chaos back; with Tides spent, a 2024 cast surges by itself, and in 2014 the
       DM may call for a surge (a button skips the d20);
     • CLASS_FLOWS: flows a resource button opens after spending its use (buttons[].flow): giveBI shows the Bardic
       Inspiration die just given and can roll it for the ally (shared with the table when the sheet sits at one,
       through the ordinary roll call: no server change).
   Why a section of its own: these cards aren't attacks or checks (no cur / checkRoll), but they use the same dock,
   dice, shared rolls and animations.
   Accessibility (like the conditions flow, §12b): opened from the keyboard, focus moves onto the card's main button
   and goes back to the control that opened it when the card closes (flowBack, called by closeRoll §4); every result
   is also said to screen readers (say, §2).
   Defines: CAST_OFFER, castOffer, castOfferRow, flowShow, flowBack, surgeFlow, surgeD100, CLASS_FLOWS, biRollFor.
   Relies on: MODS, D, RES, resBy, esc, ctlKey, say, $ (§2), S, save (§3), showRoll (§4), fx, FX (§5), flipKeys, dieF,
   asDice (§6), optRow, ob, nb, cur / checkRoll (§8), withRoll, srMark, srActive (§23, at run time), paintRes /
   paintUse (§10).
   ============================================================================ */
// bursts for these flows (§5 plays them before the dice)
Object.assign(FX, {
  wildsurge: { d:800, html:() => '<span class="e twirl">🌀</span>'+fxParts('✦',9,'spark') },
  knack:     { d:700, html:() => '<span class="ring"></span><span class="e pulse">🔮</span>' }
});
// ── Keyboard focus in and out ──────────────────────────────────────────────────────────────────────────────
// the control that opened the flow from the keyboard (ctlKey): focus returns there when the card closes
let flowFrom = '';
// Shows a flow card in the dock. When the opener was reached by keyboard, remember it and move focus onto the card's
// main button (primary first), so a keyboard or screen-reader player lands on what to do next.
function flowShow(html, again, trans){
  const a = document.activeElement, kb = !!(a && a !== document.body && a.matches && a.matches(':focus-visible'));
  if (kb && !a.closest('#dock')) flowFrom = ctlKey(a);
  showRoll(html, again, trans);
  if (kb || flowFrom) { const bs = [...document.querySelectorAll('#dock .roll button:not(.x)')].filter(b => !b.disabled);
    const f = bs.find(b => b.classList.contains('primary')) || bs[0]; if (f) f.focus({ preventScroll: true }); }
}
// The card closed (closeRoll, §4): focus goes back to the opener, if it's still on the page and focus was left in the
// closing dock (or nowhere).
function flowBack(){
  if (!flowFrom) return; const k = flowFrom; flowFrom = '';
  setTimeout(() => { const a = document.activeElement; if (a && a !== document.body && !a.closest('#dock')) return;
    const n = [...document.querySelectorAll(k)].find(x => !x.disabled && x.offsetParent !== null && !x.closest('#dock')); if (n) n.focus({ preventScroll: true }); }, 260);
}
// ── After-cast offers ──────────────────────────────────────────────────────────────────────────────────────
// What the class offers right after the last cast: { spell, act, label, note } or null. Cleared by the next cast and
// once used, so it's offered once per cast.
let CAST_OFFER = null;
// castAt (§8b) calls this as a spell is cast: r = the slot resource spent (null for a cantrip, a ritual, no slot)
function castOffer(sp, r){
  CAST_OFFER = null;
  for (const m of MODS) { const o = m.afterCast && m.afterCast(sp, r); if (o) { CAST_OFFER = Object.assign({ spell: sp.name }, o); break; } }
}
// The offer as an option row on that spell's cards (its cast card, its damage card, or its spell attack's hit and
// damage steps); '' for anything else. x: the spell, or the spell attack's weapon (SPELL_W, §8b).
function castOfferRow(x){
  const o = CAST_OFFER; if (!o || !x || x.name !== o.spell || !(x.spell || 'level' in x)) return '';
  return optRow('', [[ob(o.act, esc(o.label)), o.note]]);
}
// ── Wild Magic Surge ───────────────────────────────────────────────────────────────────────────────────────
// The open surge card: { ed, spent (Tides of Chaos was spent before), d20, surged, d100, back (Tides came back), auto,
// dm (the 2014 DM's call), srv }. A new flow replaces it, so a late answer for an old card is dropped.
let surgeRoll = null;
// the surge check's rule line, by edition
const surgeRule = ed => ed === 2014 ? '{{rolls.flows.surgeRule2014}}' : '{{rolls.flows.surgeRule2024}}';
// The surge card: the d20 (veiled until it lands), what it means, then either Roll d100 or OK.
function surgeHtml(veil){
  const g = surgeRoll, tr = resBy('tides');
  let h = '<div class="head"><span class="title">🌀 {{rolls.flows.surgeTitle}}</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + '<div class="stepnote">'+surgeRule(g.ed)+'</div>'
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : g.d20)+'<small>d20</small></span>'+(!veil && g.surged ? '<span class="flag">{{rolls.flows.surgeFlag}}</span>' : '')+'</div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{rolls.flows.surgeCheck}}</span><span class="dc">d20</span> '+(veil ? '<b class="die q">?</b>' : dieF(g.d20, 'sg'))+'</div>'
    + (veil ? '' : '<p>'+(g.surged ? '{{rolls.flows.surgeYes}}' : '{{rolls.flows.surgeNo}}')+'</p>'+(g.back ? '<p><b>{{rolls.flows.tidesBack}}</b></p>' : '')+srMark(g.srv)) + '</div>';
  if (veil) return h;
  // 2014: with Tides of Chaos spent, the DM may call for a surge even without the 1
  if (!g.surged && g.ed === 2014 && g.spent && tr) h += optRow('', [[ob('surged100', '🌀 {{rolls.flows.dmSaysSurge}}'), '{{rolls.flows.dmSaysSurgeNote}}']]);
  return h + '<div class="nextrow">'+(g.surged ? '<button class="btn" data-act="close">{{rolls.flows.later}}</button>'+nb('surged100', '🎲 {{rolls.flows.rollD100}}') : '<span></span><button class="btn done" data-act="close">'+WORD.ok+'</button>')+'</div>';
}
// A surge happened: Tides of Chaos comes back (if it was spent)
function surgeTidesBack(g){ const tr = resBy('tides'); if (tr && S[tr.key] > 0) { S[tr.key] = 0; g.back = true; save(); paintRes(); paintUse(); } }
// 🌀 Surge check on a cast card: one check per cast. 2024 with Tides of Chaos spent: no d20, it surges by itself.
function surgeFlow(){
  if (!D.wildMagic) return;
  CAST_OFFER = null; cur = null; checkRoll = null;
  const ed = D.sorcEd === 2014 ? 2014 : 2024, tr = resBy('tides');
  const g = surgeRoll = { ed, spent: !!(tr && S[tr.key] > 0), d20: null, surged: false, d100: null, back: false, auto: false, dm: false, srv: null };
  if (ed !== 2014 && g.spent) { g.auto = true; g.surged = true; return surgeD100(); }
  flowShow(surgeHtml(true), false, 'next');
  withRoll({ dice: [{n:1, s:20}], label: 'Wild Magic Surge', kind: 'other' }, null, res => {
    if (surgeRoll !== g) return;
    g.d20 = res.vals[0][0]; g.srv = res.srv; g.surged = ed === 2014 ? g.d20 === 1 : g.d20 === 20;
    if (g.surged) surgeTidesBack(g);
    fx('wildsurge', () => { if (surgeRoll !== g) return; flipKeys.add('sg'); flowShow(surgeHtml(false), true); flipKeys.clear();
      say(g.surged ? '{{plain:rolls.flows.saySurge v='+g.d20+'}}' : '{{plain:rolls.flows.sayNoSurge v='+g.d20+'}}'); }, [{s:20, v:g.d20}]);
  });
}
// The d100 card: the number, and where to look it up (never the table's text).
function surgeD100Html(veil){
  const g = surgeRoll;
  return '<div class="head"><span class="title">🌀 {{rolls.flows.surgeTitle}}</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + (g.auto ? '<div class="stepnote">{{rolls.flows.surgeAuto}}</div>' : g.dm ? '<div class="stepnote">{{rolls.flows.surgeDm}}</div>' : '')
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : g.d100)+'<small>d100</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{rolls.flows.surgeTable}}</span><span class="dc">d100</span> '+(veil ? '<b class="die q">?</b>' : dieF(g.d100, 'sg'))+'</div>'
    + (veil ? '' : '<p>{{rolls.flows.lookItUp v='+g.d100+'}}</p>'+(g.back ? '<p><b>{{rolls.flows.tidesBack}}</b></p>' : '')+srMark(g.srv2)) + '</div>'
    + (veil ? '' : '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
}
// 🎲 Roll d100 (after a surge, or the 2014 DM's call): the number is shown big, with "look it up".
function surgeD100(){
  const g = surgeRoll; if (!g || g.d100 != null || g.busy) return;
  if (!g.surged) { g.dm = true; g.surged = true; }   // 2014: the DM called for it
  surgeTidesBack(g); g.busy = true;
  flowShow(surgeD100Html(true), false, 'next');
  withRoll({ dice: [{n:1, s:100}], label: 'Wild Magic Surge d100', kind: 'other' }, null, res => {
    g.busy = false; if (surgeRoll !== g) return;
    g.d100 = res.vals[0][0]; g.srv2 = res.srv;
    fx('wildsurge', () => { if (surgeRoll !== g) return; flipKeys.add('sg'); flowShow(surgeD100Html(false), true); flipKeys.clear(); say('{{plain:rolls.flows.sayD100 v='+g.d100+'}}'); }, asDice([g.d100], 100));
  });
}
// ── Flows opened by resource buttons ───────────────────────────────────────────────────────────────────────
// buttons[].flow (src/classes.js) → fn(button, resource), run after the use is spent (§20 resbtn)
const CLASS_FLOWS = {};
// The open give card: { die: 'd8', key: the tracker, v: the die rolled for the ally, srv }
let biGive = null;
// The Bardic Inspiration card: the die given, how many uses are left, the rule in short (by edition), and 🎲 Roll it
// for them (when the ally uses it), shared with the table when the sheet sits at one.
function biHtml(){
  const g = biGive, rr = resBy(g.key), left = rr ? rr.max - S[rr.key] : 0;
  return '<div class="head"><span class="title">🎵 Bardic Inspiration</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + '<div class="nums"><span class="n still">'+(g.v != null ? g.v : esc(g.die))+'<small>'+(g.v != null ? '{{rolls.flows.biRolled die='+esc(g.die)+'}}' : '{{rolls.flows.biGiven}}')+'</small></span></div>'
    + '<div class="bd"><p>'+(D.bardEd === 2014 ? '{{rolls.flows.biRule2014 die='+esc(g.die)+'}}' : '{{rolls.flows.biRule2024 die='+esc(g.die)+'}}')+'</p>'
    + '<div class="ln"><span class="lb">{{rolls.flows.biLeftLabel}}</span>'+(left === 1 ? '{{rolls.flows.biLeftOne n='+left+'}}' : '{{rolls.flows.biLeftMany n='+left+'}}')+'</div>'
    + (g.v != null ? '<div class="ln"><span class="lb">{{rolls.flows.biRollLabel}}</span><span class="dc">'+esc(g.die)+'</span> '+dieF(g.v, 'bi')+'</div>'+srMark(g.srv) : '') + '</div>'
    + (g.v == null ? optRow('', [[ob('biroll', '🎲 {{rolls.flows.biRollFor}}'), typeof srActive === 'function' && srActive() ? '{{rolls.flows.biRollShared}}' : '{{rolls.flows.biRollHere}}']]) : '')
    + '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
}
// 🎵 Inspire: the use is already spent (the button's n); show the die
CLASS_FLOWS.giveBI = (b, rr) => {
  cur = null; checkRoll = null;
  biGive = { die: b.die || D.biDie || 'd6', key: rr.key, v: null, srv: null };
  flowShow(biHtml(), false, 'next');
  fx('bard');
  say('{{plain:rolls.flows.sayBiGiven die='+biGive.die+'}}');
};
// 🎲 Roll it for them: the ally uses the die; roll it here (through the table when seated at one)
function biRollFor(){
  const g = biGive; if (!g || g.v != null || g.busy) return; g.busy = true;
  const s = +String(g.die).replace(/\D/g, '') || 6;
  withRoll({ dice: [{n:1, s}], label: 'Bardic Inspiration', kind: 'other' }, null, res => {
    g.busy = false; if (biGive !== g) return; g.v = res.vals[0][0]; g.srv = res.srv;
    fx('bard', () => { if (biGive !== g) return; flipKeys.add('bi'); flowShow(biHtml(), true); flipKeys.clear(); say('{{plain:rolls.flows.sayBiRolled die='+g.die+' v='+g.v+'}}'); }, [{s, v: g.v}]);
  });
}
