/* ============================================================================
   §8c CLASS FLOWS — short roll flows a class feature opens by itself, outside the attack and check flows (§8):
     • after-cast offers: a class module's afterCast(sp, r) (src/classes.js) puts one button on the card of the
       spell just cast (CAST_OFFER, castOfferRow); the Wild Magic Sorcerer's is the surge check;
     • Wild Magic Surge: d20 (2024: a 20 surges, once per turn, after a Sorcerer spell cast with a slot; 2014: the DM
       may ask for it after a Sorcerer spell of level 1+, a 1 surges), then d100 (two with Controlled Chaos, Sorcerer
       14). The surge table is book text and is never copied here: when the owner's own D&D Beyond sheet holds it
       (read on their sync and kept on their device only, surgeKeep §2), the card shows their row; otherwise (other
       viewers, copies, no table) it says to look the number up. A surge gives
       Tides of Chaos back; with Tides spent, a 2024 cast surges by itself, and in 2014 the DM may call for a surge
       (a button skips the d20). Also any time from the Tides of Chaos tracker (🌀 Surge check);
     • Wild Surge (Path of Wild Magic Barbarian): a d8 when a rage starts (offered on the rage card), again with
       Unstable Backlash, two with Controlled Surge; the same row-or-look-it-up result;
     • every surge step can take a real die's number instead ("✍️ I rolled it myself", the entry of §6c);
     • CLASS_FLOWS: flows a resource button opens after spending its use (buttons[].flow): giveBI shows the Bardic
       Inspiration die just given and can roll it for the ally (shared with the table when the sheet sits at one,
       through the ordinary roll call: no server change).
   Why a section of its own: these cards aren't attacks or checks (no cur / checkRoll), but they use the same dock,
   dice, shared rolls and animations.
   Accessibility (like the conditions flow, §12b): opened from the keyboard, focus moves onto the card's main button
   and goes back to the control that opened it when the card closes (flowBack, called by closeRoll §4); every result
   is also said to screen readers (say, §2).
   Defines: CAST_OFFER, castOffer, castOfferRow, flowShow, flowBack, ownOpt, ownStep, surgeLookHtml, surgeFlow, surgeD100, wildReady,
   wildSurgeFlow, CLASS_FLOWS, biRollFor.
   Relies on: MODS, D, RES, resBy, esc, ctlKey, say, $ (§2), S, save (§3), showRoll (§4), fx, FX (§5), flipKeys, dieF,
   asDice (§6), ownOn (§6c), surgeRowFor (§1), surgeStored / surgeMine (§2), optRow, ob, nb, cur / checkRoll (§8), withRoll, srMark, srActive (§23, at run time), paintRes /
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
  return optRow('', [[ob(o.act, esc(o.label)), o.note], o.own && ownOpt(o.act)]);
}
// ── Flows opened by resource buttons ───────────────────────────────────────────────────────────────────────
// buttons[].flow (src/classes.js) → fn(button, resource), run after the use is spent (§20 resbtn). Filled below:
// surge (the Tides of Chaos tracker's 🌀 Surge check), wildSurge (the Rage tracker's 🌀 Wild Surge), giveBI.
const CLASS_FLOWS = {};
// ── Wild Magic Surge ───────────────────────────────────────────────────────────────────────────────────────
// The open surge card: { ed, spent (Tides of Chaos was spent before), d20, surged, d100 (the first d100), d100s (both
// with Controlled Chaos), back (Tides came back), auto, dm (the 2014 DM's call), manual (started from the Tides of Chaos
// tracker, not a spell card), srv, srv2 }. A new flow replaces it, so a late answer for an old card is dropped.
let surgeRoll = null;
// the surge check's rule line, by edition
const surgeRule = ed => ed === 2014 ? '{{rolls.flows.surgeRule2014}}' : '{{rolls.flows.surgeRule2024}}';
// "✍️ I rolled it myself" as an option item: a one-off way to type in the number of a real die for this step, whatever
// the dice setting (the entry is §6c's). null when every roll already asks for the player's own dice (☰ → Dice
// rolling → My own dice). step: the data-act of the step's own button (surge, surged100, wildsurge), handled by
// ownStep below; extra: more attributes for the button. (A data-act of its own, so a step's main button stays the
// only one with that data-act.)
const ownOpt = (step, extra) => ownOn() ? null : [ob('ownroll', '✍️ {{rolls.flows.ownRoll}}', ' data-step="'+step+'"'+(extra || '')), '{{rolls.flows.ownRollNote}}'];
// "✍️ I rolled it myself" pressed (§20): the same step, with the number typed in. ds: the button's dataset.
function ownStep(ds){
  if (ds.step === 'surge') return surgeFlow(true, ds.manual === '1');
  if (ds.step === 'surged100') return surgeD100(true);
  if (ds.step === 'wildsurge') return wildSurgeFlow(true, ds.why);
}
// The player's own table for a kind ('sorc' d100, 'barb' d8): {rows, page} from this device's storage (the owner's
// own sheet only, surgeStored §2), or null
const surgeInfo = kind => { const s = surgeStored(); return s ? s[kind] : null; };
// What the number(s) on the surge die mean. When the owner's own D&D Beyond sheet holds the table (read on their sync,
// kept on their device), the matching row is shown, marked as coming from their sheet; else "look it up" (plus the
// feature's page, when D&D Beyond gives one), and on the owner's sheet before any sync here, how to get the rows. The
// app never ships the table itself. nums: one number, or two (Controlled Chaos / Controlled Surge: the player
// picks); kind: 'sorc' (d100) or 'barb' (d8).
function surgeLookHtml(nums, kind){
  const info = surgeInfo(kind), rows = info && info.rows, two = nums.length > 1, same = two && nums[0] === nums[1];
  const tip = surgeMine() && !surgeStored() ? '<p class="small">{{rolls.flows.syncForRows}}</p>' : '';
  const look = v => '<p>'+(kind === 'barb' ? '{{rolls.flows.wildLookItUp v='+esc(v)+'}}' : '{{rolls.flows.lookItUp v='+esc(v)+'}}')+(info && info.page ? ' {{rolls.flows.lookPage n='+esc(info.page)+'}}' : '')+'</p>'+tip;
  const row = (n, x) => '<div class="surgerow"><b class="die">'+esc(n)+'</b><span>'+esc(x.t)+'</span></div>';
  // Controlled Surge (Barbarian 14): doubles mean any effect on the table may be picked
  if (same && kind === 'barb') return '<p><b>{{rolls.flows.wildDoubles v='+nums[0]+'}}</b></p>'
    + (rows ? '<div class="surgerows">'+rows.map(x => row(x.lo === x.hi ? x.lo : x.lo+'–'+x.hi, x)).join('')+'</div><p class="small">{{rolls.flows.fromYourSheet}}</p>' : look('1–8'));
  const list = same ? [nums[0]] : nums, found = list.map(n => surgeRowFor(rows, n));
  return (two && !same ? '<p>'+(kind === 'barb' ? '{{rolls.flows.wildPickOne}}' : '{{rolls.flows.pickOne}}')+'</p>' : '')
    + (found.every(Boolean) ? '<div class="surgerows">'+list.map((n, i) => row(n, found[i])).join('')+'</div><p class="small">{{rolls.flows.fromYourSheet}}</p>'
      : look(list.join(' / ')));
}
// The same for screen readers, in one plain line (doubles read once; Controlled Surge doubles: pick any)
const surgeSay = (all, kind) => { const info = surgeInfo(kind), rows = info && info.rows, nums = all.length > 1 && all[0] === all[1] ? [all[0]] : all, f = nums.map(n => surgeRowFor(rows, n));
  if (all.length > 1 && all[0] === all[1] && kind === 'barb') return '{{plain:rolls.flows.sayDoubles v='+all[0]+'}}';
  return f.every(Boolean) ? nums.map((n, i) => '{{plain:rolls.flows.sayRow v='+n+' text='+f[i].t+'}}').join(' ')
    : kind === 'barb' ? '{{plain:rolls.flows.sayWild v='+nums.join(' / ')+'}}' : '{{plain:rolls.flows.sayD100 v='+nums.join(' / ')+'}}'; };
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
  if (g.surged) h += optRow('', [ownOpt('surged100')]);
  return h + '<div class="nextrow">'+(g.surged ? '<button class="btn" data-act="close">{{rolls.flows.later}}</button>'+nb('surged100', '🎲 '+(D.surge && D.surge.twice ? '{{rolls.flows.rollD100Twice}}' : '{{rolls.flows.rollD100}}')) : '<span></span><button class="btn done" data-act="close">'+WORD.ok+'</button>')+'</div>';
}
// A surge happened: Tides of Chaos comes back (if it was spent)
function surgeTidesBack(g){ const tr = resBy('tides'); if (tr && S[tr.key] > 0) { S[tr.key] = 0; g.back = true; save(); paintRes(); paintUse(); } }
// 🌀 Surge check from the Tides of Chaos tracker (a resource button's flow, no use spent): a card first, so the player
// can roll the app's d20 or type in a real one. The 2014 DM can call for a check any time, and players forget to tap
// it after casting.
CLASS_FLOWS.surge = () => {
  if (!D.wildMagic) return;
  cur = null; checkRoll = null; surgeRoll = null;
  flowShow('<div class="head"><span class="title">🌀 {{rolls.flows.surgeTitle}}</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + '<div class="stepnote">'+surgeRule(D.sorcEd === 2014 ? 2014 : 2024)+'</div>'
    + optRow('', [ownOpt('surge', ' data-manual="1"')])
    + '<div class="nextrow"><button class="btn" data-act="close">{{rolls.flows.cancel}}</button>'+nb('surge', '🎲 {{rolls.flows.rollD20}}', ' data-manual="1"')+'</div>', false, 'next');
};
// 🌀 Surge check (a cast card, or the tracker's card): one check per cast. 2024 with Tides of Chaos spent: no d20, the
// spell just cast surges by itself. own: the player types the d20 they rolled (§6c); manual: started from the tracker,
// with no spell cast, so it always rolls the d20 (no surge by itself; Tides comes back only if the d20 surges).
function surgeFlow(own, manual){
  if (!D.wildMagic) return;
  CAST_OFFER = null; cur = null; checkRoll = null;
  const ed = D.sorcEd === 2014 ? 2014 : 2024, tr = resBy('tides');
  const g = surgeRoll = { ed, spent: !!(tr && S[tr.key] > 0), d20: null, surged: false, d100: null, d100s: null, back: false, auto: false, dm: false, manual: !!manual, srv: null };
  if (ed !== 2014 && g.spent && !manual) { g.auto = true; g.surged = true; return surgeD100(own); }
  flowShow(surgeHtml(true), false, 'next');
  withRoll({ dice: [{n:1, s:20}], label: 'Wild Magic Surge', kind: 'other' }, null, res => {
    if (surgeRoll !== g) return;
    g.d20 = res.vals[0][0]; g.srv = res.srv; g.surged = ed === 2014 ? g.d20 === 1 : g.d20 === 20;
    if (g.surged) surgeTidesBack(g);
    fx('wildsurge', () => { if (surgeRoll !== g) return; flipKeys.add('sg'); flowShow(surgeHtml(false), true); flipKeys.clear();
      say(g.surged ? '{{plain:rolls.flows.saySurge v='+g.d20+'}}' : '{{plain:rolls.flows.sayNoSurge v='+g.d20+'}}'); }, [{s:20, v:g.d20}]);
  }, own ? { own: true } : null);
}
// The d100 card: the number(s), and the player's own row from their sheet or where to look it up (never the table's
// text from the app).
function surgeD100Html(veil){
  const g = surgeRoll, nums = g.d100s || [];
  return '<div class="head"><span class="title">🌀 {{rolls.flows.surgeTitle}}</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + (g.auto ? '<div class="stepnote">{{rolls.flows.surgeAuto}}</div>' : g.dm ? '<div class="stepnote">{{rolls.flows.surgeDm}}</div>' : '')
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : nums.join(' · '))+'<small>d100</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{rolls.flows.surgeTable}}</span><span class="dc">d100</span> '+(veil ? '<b class="die q">?</b>' : nums.map(v => dieF(v, 'sg')).join(' '))+'</div>'
    + (veil ? '' : surgeLookHtml(nums, 'sorc')+(g.back ? '<p><b>{{rolls.flows.tidesBack}}</b></p>' : '')+srMark(g.srv2)) + '</div>'
    + (veil ? '' : '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
}
// 🎲 Roll d100 (after a surge, or the 2014 DM's call): the number is shown big, with its row or "look it up".
// Controlled Chaos (Sorcerer 14): two d100s, the player picks one. own: the player types the d100 they rolled (§6c).
function surgeD100(own){
  const g = surgeRoll; if (!g || g.d100 != null || g.busy) return;
  if (!g.surged) { g.dm = true; g.surged = true; }   // 2014: the DM called for it
  surgeTidesBack(g); g.busy = true;
  flowShow(surgeD100Html(true), false, 'next');
  withRoll({ dice: [{n: D.surge && D.surge.twice ? 2 : 1, s:100}], label: 'Wild Magic Surge d100', kind: 'other' }, null, res => {
    g.busy = false; if (surgeRoll !== g) return;
    g.d100s = res.vals[0].slice(); g.d100 = g.d100s[0]; g.srv2 = res.srv;
    fx('wildsurge', () => { if (surgeRoll !== g) return; flipKeys.add('sg'); flowShow(surgeD100Html(false), true); flipKeys.clear(); say(surgeSay(g.d100s, 'sorc')); }, asDice(g.d100s, 100));
  }, own ? { own: true } : null);
}
// ── Wild Surge (Path of Wild Magic Barbarian) ───────────────────────────────────────────────────────────────
// Entering a rage: roll a d8 on the Wild Magic table (offered on the rage card, not forced: toggle.offer in
// src/classes.js). Unstable Backlash (Barbarian 10): taking damage or failing a save while raging, surge again (the
// Raging strip's button). Controlled Surge (Barbarian 14): two d8s, pick one; doubles: any effect. Same as the
// Sorcerer's surge: the player's own row from their D&D Beyond sheet, else "look it up"; never the table from the app.
// The open card: { why ('' entering a rage, 'backlash'), vals (the d8s), srv }
let wildRoll = null;
const wildTitle = why => why === 'backlash' ? '🌀 {{rolls.flows.backlashTitle}}' : '🌀 {{rolls.flows.wildTitle}}';
const wildRule = why => why === 'backlash' ? '{{rolls.flows.backlashRule}}' : '{{rolls.flows.wildRule}}';
// 🌀 Wild Surge from the Rage tracker or the Raging strip: a card first (the app's d8 or a real one)
function wildReady(why){
  if (!D.wildBarb) return;
  cur = null; checkRoll = null; wildRoll = null; why = why === 'backlash' ? 'backlash' : '';
  flowShow('<div class="head"><span class="title">'+wildTitle(why)+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + '<div class="stepnote">'+wildRule(why)+'</div>'
    + optRow('', [ownOpt('wildsurge', ' data-why="'+why+'"')])
    + '<div class="nextrow"><button class="btn" data-act="close">{{rolls.flows.cancel}}</button>'+nb('wildsurge', '🎲 '+(D.wildBarb.twice ? '{{rolls.flows.rollD8Twice}}' : '{{rolls.flows.rollD8}}'), ' data-why="'+why+'"')+'</div>', false, 'next');
}
CLASS_FLOWS.wildSurge = () => wildReady('');
// The Wild Surge card: the d8(s) (veiled until they land), the effect, the save DC its effects use
function wildHtml(veil){
  const g = wildRoll, w = D.wildBarb, nums = g.vals || [];
  return '<div class="head"><span class="title">'+wildTitle(g.why)+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.flows.close}}">×</button></div>'
    + '<div class="stepnote">'+wildRule(g.why)+'</div>'
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : nums.join(' · '))+'<small>d8</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{rolls.flows.wildTable}}</span><span class="dc">d8</span> '+(veil ? '<b class="die q">?</b>' : nums.map(v => dieF(v, 'sg')).join(' '))+'</div>'
    + (veil ? '' : surgeLookHtml(nums, 'barb')+'<p class="small">{{rolls.flows.wildDc dc='+w.dc+'}}</p>'+srMark(g.srv)) + '</div>'
    + (veil ? '' : '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
}
// 🎲 Roll the d8 (two with Controlled Surge). own: the player types the d8 they rolled (§6c).
function wildSurgeFlow(own, why){
  if (!D.wildBarb) return;
  cur = null; checkRoll = null;
  const g = wildRoll = { why: why === 'backlash' ? 'backlash' : '', vals: null, srv: null };
  flowShow(wildHtml(true), false, 'next');
  withRoll({ dice: [{n: D.wildBarb.twice ? 2 : 1, s:8}], label: g.why ? 'Unstable Backlash' : 'Wild Surge', kind: 'other' }, null, res => {
    if (wildRoll !== g) return;
    g.vals = res.vals[0].slice(); g.srv = res.srv;
    fx('wildsurge', () => { if (wildRoll !== g) return; flipKeys.add('sg'); flowShow(wildHtml(false), true); flipKeys.clear(); say(surgeSay(g.vals, 'barb')); }, asDice(g.vals, 8));
  }, own ? { own: true } : null);
}
// ── Bardic Inspiration ─────────────────────────────────────────────────────────────────────────────────────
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
