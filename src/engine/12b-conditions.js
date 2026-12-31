// ── §12b Conditions and exhaustion ─────────────────────────────────────────────────────────────────────────
// The conditions on the character (Poisoned, Prone…) and the exhaustion level: a Conditions button next to Rest (with
// a count), chips under the stat tiles for the ones that are on (#condrow), and a drawer where each condition opens its
// rules bubble with Activate / Recover (condBlock); getting or losing one plays a short animation (§5 condon / condoff).
// Also their effects on rolls.
// They start as D&D Beyond had them at the last sync (DATA.conditions, DATA.exhaustion); changes at the table are
// play state (S.cond: {name: true}, S.exh: 0–6), so they sync between devices and reset on the next sync like HP.
// Effects follow the rules edition (D.ed): 2024 exhaustion is −2 per level on every d20 test and −1.5 m speed per
// level; 2014 uses its table (1: disadvantage on checks, 2: half speed, 3: disadvantage on attacks and saves,
// 4: half HP max, 5: speed 0, 6: death). A long rest takes one level off (§18e).
// Fixed effects apply by themselves (the exhaustion penalty, speed 0, saves that fail); the ones that depend on the
// moment (Frightened only while the source is in sight, Prone only for melee and ranged differently, Invisible…)
// only suggest advantage or disadvantage on the mode step (condHint): the player still picks.
// Uses ctlKey, refocus and say (§2) for keyboard focus and screen readers.
// Defines: condOn, condFx, condPen, condKindOf, edgeFor, concEdge, condHint, effSpeed, condBtn, condRow, condDrawer, condBlock, COND_SAY, COND_FX,
//   condToggle, condExh.
// Relies on: S, save (§3), D, DATA (§2), paintVitals, openDrawer, dhead, drawerKind (§12), esc (§2), fx (§5),
//   closeTip (§16, at run time).

// (CONDS, COND_EMO and condStart live in §3: the play state needs them before this section runs)
const condOn = n => !!(S && S.cond && S.cond[n]);
// The effect on a d20 roll of kind 'attack' | 'check' | 'save' (ab: the save's ability, e.g. 'dex'):
// { pen: a number added to the roll, notes: [{who, mode: 'adv'|'dis'}], fail: the condition that makes it fail }
function condFx(kind, ab){
  const notes = [], add = (who, mode) => notes.push({ who, mode });
  let pen = 0, fail = null;
  const x = S.exh || 0;
  if (x > 0) {
    if (D.ed !== 2014) pen = -2 * x;
    else if ((kind === 'check' && x >= 1) || ((kind === 'attack' || kind === 'save') && x >= 3)) add('😫 {{plain:sheet.cond.exhaustionN n='+x+'}}', 'dis');
  }
  if (condOn('Poisoned') && (kind === 'attack' || kind === 'check')) add(COND_EMO.Poisoned+' Poisoned', 'dis');
  if (condOn('Frightened') && (kind === 'attack' || kind === 'check')) add(COND_EMO.Frightened+' {{plain:sheet.cond.frightenedSight}}', 'dis');
  if (kind === 'attack') {
    if (condOn('Blinded')) add(COND_EMO.Blinded+' Blinded', 'dis');
    if (condOn('Prone')) add(COND_EMO.Prone+' Prone', 'dis');
    if (condOn('Restrained')) add(COND_EMO.Restrained+' Restrained', 'dis');
    if (condOn('Invisible')) add(COND_EMO.Invisible+' Invisible', 'adv');
  }
  if (kind === 'save' && ab === 'dex' && condOn('Restrained')) add(COND_EMO.Restrained+' Restrained', 'dis');
  if (kind === 'save' && (ab === 'str' || ab === 'dex')) fail = ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].find(condOn) || null;
  return { pen, notes, fail };
}
// the fixed penalty only (what's added to the roll)
const condPen = (kind, ab) => condFx(kind, ab).pen;
// what kind of d20 roll a check label is, its ability (for saves) and the label itself (for the features' edges,
// edgeFor): ['save', 'dex', 'Dexterity save'], ['check', '', 'Stealth'] …
function condKindOf(label){
  if (/ save$/.test(label)) { const s = D.saves.find(x => x.name+' save' === label); return ['save', s ? s.a : '', label]; }
  return ['check', '', label];
}
// the feature (an edge) with advantage on CON saves "to maintain Concentration" (Eldritch Mind), or undefined
const concEdge = () => (D.edges || []).find(e => e.mode === 'adv' && e.sub === 'constitution-saving-throws' && /concentration/i.test(e.rs));
// Advantage and disadvantage from passive features for a check or save label (#189): D.edges (derive(), D&D Beyond's
// advantage / disadvantage modifiers and armour's Stealth disadvantage) matched by their subtype: 'stealth' for that
// skill, 'dexterity-ability-checks' for DEX checks and the DEX skills (initiative too), 'ability-checks' for every
// check, 'dexterity-saving-throws' for that save, 'saving-throws' for all. { auto: [{who, mode}] with no restriction,
// hint: [{who, mode, rs}] with one }. For an attack (kind 'attack', label = the weapon or spell attack, w) the
// attack subtypes: 'attacks' / 'attack-rolls' for all, 'melee-…' / 'ranged-…', '…-weapon-attacks' / '…-spell-attacks'
// and '<ability>-attacks' by the attack's ability (Menno, 17 Nov: "also attacks and spells where it makes sense").
// Spells' own modifiers (Faerie Fire's "advantage if target is visible") aren't the character's: they're about
// targets the spell hit, so they aren't read here.
// Danger Sense has its own row on the DEX save card and Reckless Attack its own 💢 switch (src/classes.js), so their
// modifiers are left out here.
const slugOf = n => String(n).toLowerCase().replace(/[^a-z]+/g, '-');
function edgeFor(kind, ab, label){
  const out = { auto: [], hint: [] };
  if (!label || !(D.edges || []).length || (kind !== 'check' && kind !== 'save' && kind !== 'attack')) return out;
  const subs = new Set();
  if (kind === 'attack') {
    const w = label, reach = w.ranged ? 'ranged' : 'melee', how = w.spell ? 'spell' : 'weapon';
    ['attacks', 'attack-rolls', reach+'-attacks', how+'-attacks', reach+'-'+how+'-attacks'].forEach(x => subs.add(x));
    if (w.a && ABIL_SLUG[w.a]) subs.add(ABIL_SLUG[w.a]+'-attacks');
  }
  else if (kind === 'save') { subs.add('saving-throws'); if (ab) subs.add(ABIL_SLUG[ab]+'-saving-throws'); }
  else {
    const sk = SKILLS.find(x => x[0] === label), raw = Object.keys(ABIL_NAME).find(a => ABIL_NAME[a]+' check' === label);
    const a = sk ? sk[1] : raw || (label === 'Initiative' ? 'dex' : '');
    subs.add('ability-checks'); if (a) subs.add(ABIL_SLUG[a]+'-ability-checks');
    if (sk) subs.add(slugOf(sk[0])); if (label === 'Initiative') subs.add('initiative');
  }
  for (const e of D.edges) {
    if (!subs.has(e.sub)) continue;
    if (/^(danger sense|reckless attack)$/i.test(e.who)) continue;
    const who = '✨ '+(e.who || '{{plain:sheet.cond.aFeature}}');
    if (e.rs) out.hint.push({ who, mode: e.mode, rs: e.rs }); else out.auto.push({ who, mode: e.mode });
  }
  return out;
}
// The line on a mode step (attack or check) about conditions: what they suggest and what's added. Returns
// { html, mode }: mode is the pick it suggests ('adv' / 'dis' / 'norm' when both cancel out, null when nothing).
// With a label (checks and saves, condKindOf; an attack's weapon or spell, knownMode) the features' edges count too (edgeFor, #189): an always-on one joins
// the suggestion like a condition (edge: true, so the card can offer to count it as a normal roll), one with a
// restriction is a 💡 line only ("Brave: advantage to avoid or end the Frightened condition").
function condHint(kind, ab, label){
  const f = condFx(kind, ab), parts = [], ed = edgeFor(kind, ab, label);
  if (f.fail) parts.push(COND_EMO[f.fail]+' {{plain:sheet.cond.autoFail name='+f.fail+'}}');
  const notes = f.notes.concat(ed.auto);
  const adv = notes.filter(n => n.mode === 'adv'), dis = notes.filter(n => n.mode === 'dis');
  adv.forEach(n => parts.push(n.who+': {{plain:sheet.cond.advantage}}')); dis.forEach(n => parts.push(n.who+': {{plain:sheet.cond.disadvantage}}'));
  if (adv.length && dis.length) parts.push('{{plain:sheet.cond.cancel}}');
  ed.hint.forEach(n => parts.push('💡 '+n.who.replace(/^✨ /, '')+': '+(n.mode === 'adv' ? '{{plain:sheet.cond.advantageWhen when='+n.rs.replace(/\.$/, '')+'}}' : '{{plain:sheet.cond.disadvantageWhen when='+n.rs.replace(/\.$/, '')+'}}')));
  if (f.pen) parts.push('😫 {{plain:sheet.cond.exhaustionN n='+S.exh+'}}: '+f.pen+' {{plain:sheet.cond.onTheRoll}}');
  const mode = adv.length && dis.length ? 'norm' : adv.length ? 'adv' : dis.length ? 'dis' : null;
  // hint: the 💡 lines alone (an attack rolled normal shows only those, knownMode)
  const box = l => l.length ? '<div class="condnote">'+l.map(p => '<span>'+esc(p)+'</span>').join('')+'</div>' : '';
  return { html: box(parts), hint: box(parts.filter(p => /^💡/.test(p))), mode, edge: ed.auto.length > 0 && mode !== 'norm' };
}
// Speed after conditions and exhaustion, in metres (the Speed tile shows this one)
function effSpeed(){
  const base = D.speedM, x = S.exh || 0;
  if (['Grappled', 'Restrained', 'Paralyzed', 'Petrified', 'Unconscious'].some(condOn)) return 0;
  if (D.ed === 2014) return x >= 5 ? 0 : x >= 2 ? Math.floor(base / 2 * 10) / 10 : base;
  return Math.max(0, Math.round((base - 1.5 * x) * 10) / 10);
}
// The Conditions button sits next to Rest in the header (Menno, 30 Oct): one tap at the table, with a count when
// some are on. The row under the tiles only shows the ones that are on (empty otherwise).
function condBtn(){
  const n = CONDS.filter(c => condOn(c[0])).length + ((S.exh || 0) ? 1 : 0);
  return '<button type="button" class="btn condbtn" id="condbtn" data-act="condmenu" aria-expanded="'+(drawerKind==='cond')+'" aria-label="{{attr:sheet.cond.title}}'+(n ? ' ('+n+')' : '')+'">'
    + '<span aria-hidden="true">⚠️</span><span class="cblab">{{sheet.cond.title}}</span>'+(n ? '<span class="cbn">'+n+'</span>' : '')+'</button>';
}
// The row under the stat tiles: the conditions that are on, as chips (exhaustion with its level); empty when none
// (the header's Conditions button opens the drawer then). Any chip opens the drawer.
function condRow(){
  const on = CONDS.filter(c => condOn(c[0])), x = S.exh || 0, forms = fxForms().filter(f => f[3]);
  if (!on.length && !x && !forms.length) return '';
  return on.map(c => { const l = tmLeftOf(c[0]);
      return '<button type="button" class="chip condchip" data-act="condmenu">'+c[2]+' '+esc(c[0])+(l ? ' <span class="condtm" title="{{attr:board.extras.tmLeft n='+l+'}}">⏳'+l+'</span>' : '')+'</button>'; }).join('')
    + (x ? '<button type="button" class="chip condchip exh" data-act="condmenu">😫 {{sheet.cond.exhaustionN n='+x+'}}'+(x >= 6 ? ', {{sheet.cond.dead}}' : '')+'</button>' : '')
    // an item's beast form that is on (Harkon's Bite's Wolf form; §11 item effects, #627)
    + forms.map(([i, , o]) => '<button type="button" class="chip condchip fxchip" data-act="condmenu">🌕 '+esc(o.formName)+'</button>').join('');
}
// The drawer: every condition as a row that opens its rules bubble (with Activate / Recover in it, condBlock), the
// exhaustion level with − / +, and where the starting state came from. (Menno, 1 Nov: like skills, tap → bubble →
// act, with an animation for getting a condition and for recovering from it.)
function condDrawer(){
  const x = S.exh || 0, n = CONDS.filter(c => condOn(c[0])).length + (x ? 1 : 0);
  return '<div class="condm">'+dhead('⚠️', '{{plain:sheet.cond.title}}', n ? String(n) : '', 'condval', 'conditions')
    + tmBox()   // (#346: in a fight, how long the ones that are on last; first, so it's seen right after turning one on)
    + '<div class="condgrid">'+CONDS.map(([name, , emo]) => { const on = condOn(name);
        // a tap opens the condition's rules bubble, like a skill; its button there turns it on or off (condBlock)
        return '<button type="button" class="condopt term'+(on ? ' on' : '')+'" data-term="'+esc(name)+'" aria-label="'+esc(name)+(on ? ' {{attr:sheet.cond.isOn}}' : '')+'">'
          + '<span class="condi" aria-hidden="true">'+emo+'</span><span class="condn">'+esc(name)+'</span>'+(on ? '<span class="condon" aria-hidden="true">●</span>' : '')+'</button>'; }).join('')+'</div>'
    + '<div class="condexh"><span class="condexhl">😫 <button type="button" class="term" data-term="Exhaustion">Exhaustion</button></span>'
      + '<span class="condstep"><button type="button" class="btn small" data-act="condexh" data-d="-1"'+(x ? '' : ' disabled')+' aria-label="{{attr:sheet.cond.exhDown}}">−</button><b id="exhval">'+x+'</b>'
      + '<button type="button" class="btn small" data-act="condexh" data-d="1"'+(x < 6 ? '' : ' disabled')+' aria-label="{{attr:sheet.cond.exhUp}}">+</button></span></div>'
    // an item's beast form (§11 item effects, #627): its switch here too, so it's one tap away at the table; a long
    // rest doesn't end it
    + fxForms().map(([i, , o, on]) => '<div class="condexh fxformrow"><span class="condexhl">🌕 '+esc(o.formName)+' <span class="small muted">'+esc(i.name)+'</span></span>'
      + (VIEW ? '' : '<button type="button" class="btn small'+(on ? ' on' : '')+'" data-act="ifxform" data-k="'+esc(String(i.defId))+'" aria-pressed="'+on+'">'+(on ? '{{sheet.cond.formEnd}}' : '{{sheet.cond.formStart}}')+'</button>')+'</div>').join('')
    + '<p class="small muted condsrc">{{sheet.cond.fromDdb}}</p>'
    + '<div class="hpfoot"><span></span><button class="btn done" data-act="condclose">'+WORD.ok+'</button></div></div>';
}
// The rules bubble's button for a condition (§16 puts it in the bubble's footer): Activate, or Recover when it's on.
// '' for any other term.
function condBlock(term){
  if (!COND_EMO[term] || VIEW) return '';
  const on = condOn(term);
  return '<div class="ba"><button type="button" class="btn primary" data-act="condtog" data-c="'+esc(term)+'">'+(on ? '{{sheet.cond.recover}}' : '{{sheet.cond.activate}}')+'</button></div>';
}
// what the animation says, [getting it, shaking it off]; '' falls back to the generic "You're X!" / "You recovered from X."
const COND_SAY = {
  Blinded: ['{{plain:sheet.condFx.blindedOn}}', '{{plain:sheet.condFx.blindedOff}}'], Charmed: ['{{plain:sheet.condFx.charmedOn}}', ''],
  Deafened: ['{{plain:sheet.condFx.deafenedOn}}', '{{plain:sheet.condFx.deafenedOff}}'], Frightened: ['{{plain:sheet.condFx.frightenedOn}}', '{{plain:sheet.condFx.frightenedOff}}'],
  Grappled: ['{{plain:sheet.condFx.grappledOn}}', '{{plain:sheet.condFx.brokeFree}}'], Incapacitated: ['{{plain:sheet.condFx.incapacitatedOn}}', ''],
  Invisible: ['{{plain:sheet.condFx.invisibleOn}}', '{{plain:sheet.condFx.invisibleOff}}'], Paralyzed: ['{{plain:sheet.condFx.paralyzedOn}}', '{{plain:sheet.condFx.paralyzedOff}}'],
  Petrified: ['{{plain:sheet.condFx.petrifiedOn}}', '{{plain:sheet.condFx.petrifiedOff}}'], Poisoned: ['{{plain:sheet.condFx.poisonedOn}}', ''],
  Prone: ['{{plain:sheet.condFx.proneOn}}', '{{plain:sheet.condFx.proneOff}}'], Restrained: ['{{plain:sheet.condFx.restrainedOn}}', '{{plain:sheet.condFx.brokeFree}}'],
  Stunned: ['{{plain:sheet.condFx.stunnedOn}}', ''], Unconscious: ['{{plain:sheet.condFx.unconsciousOn}}', '{{plain:sheet.condFx.unconsciousOff}}'] };
// the condition burst (§5 FX condon / condoff) reads this: [icon, words]
let COND_FX = ['', ''];
// a condition on or off: saved and redrawn first (the drawer, the chips, an open bubble closes), then the animation:
// the icon fades in with what happened, or fades out with "You recovered from …"
function condToggle(name){
  if (!COND_EMO[name]) return;
  const c = Object.assign({}, S.cond), on = !c[name]; if (on) c[name] = true; else delete c[name]; S.cond = c;
  if (!on && S.ctm && S.ctm[name]) { S.ctm = Object.assign({}, S.ctm); delete S.ctm[name]; }   // its timer goes with it (#346)
  save(); if (typeof closeTip === 'function') closeTip('now'); condPaint();
  const w = COND_SAY[name] || ['', ''];
  COND_FX = [COND_EMO[name], on ? (w[0] || '{{plain:sheet.condFx.gotIt name='+name+'}}') : (w[1] || '{{plain:sheet.condFx.recovered name='+name+'}}')];
  // keyboard and screen readers: back on this condition in the drawer, and the words said aloud
  refocus('button.condopt[data-term="'+CSS.escape(name)+'"]', $('#hpedit')); say(COND_FX[1]);
  fx(on ? 'condon' : 'condoff');
}
// one exhaustion level more or less (0–6), with the same kind of animation (heavier, or lighter)
function condExh(d){
  const was = S.exh || 0; S.exh = Math.max(0, Math.min(6, was + d)); if (S.exh === was) return;
  const k = ctlKey(document.activeElement);
  save(); condPaint(); refocus(k ? k + ', [data-act="condexh"]' : '', $('#hpedit'));
  COND_FX = ['😫', S.exh > was ? '{{plain:sheet.condFx.exhUp n='+S.exh+'}}' : S.exh ? '{{plain:sheet.condFx.exhDown n='+S.exh+'}}' : '{{plain:sheet.condFx.exhGone}}'];
  say(COND_FX[1]); fx(S.exh > was ? 'condon' : 'condoff');
}
// redraws the row, the speed tile (paintVitals) and an open conditions drawer
function condPaint(){ combosFresh();
  paintVitals();
  const box = $('#hpedit'); if (box && drawerKind === 'cond') { const b = box.querySelector('.condm'); if (b) b.outerHTML = condDrawer(); }
}

// ── Condition timers (#346, map mode extras) ──
// While the DM runs a fight (the turn order, §23b), a condition that's on can be given a duration in rounds: the
// drawer's ⏳ rows (− / +; 0 = until removed). It counts down as the order goes round, shows as "⏳ 2" on the chip and
// on the board's token, ends by itself N rounds later on the same row of the order (the server ends it when the DM
// moves the turn on: server/pb_hooks/board_utils.js timersUp, with cond_timers.js's tmLeft, as here), and one round
// before, this phone says "Poisoned ends next round" (tmNudge, from §23b on each new turn). S.ctm {condition: {s: the
// fight, r: the round it ends in, k: the row it was set on}}, merged entry by entry like S.cond.
// The arithmetic is the server's own (server/pb_hooks/cond_timers.js, put into the engine by tools/build.js; #535:
// this file's copy showed one round less when the order had no cur)
const { tmLeft, tmNew } = COND_TIMERS;
// rounds left on a condition's timer in the running order (at least 1), or 0 for none
const tmLeftOf = n => { const T = typeof TR !== 'undefined' && TR.turns, l = S && S.ctm && condOn(n) ? tmLeft(S.ctm[n], T) : null; return l !== null && l > 0 ? l : 0; };
// the drawer's ⏳ rows: only in a fight, for the conditions that are on
function tmBox(){
  const T = typeof TR !== 'undefined' && TR.turns; if (VIEW || !T || !T.list.length) return '';
  const on = CONDS.filter(c => condOn(c[0])); if (!on.length) return '';
  return '<div class="condtmbox"><p class="small muted">{{board.extras.tmHow}}</p>' + on.map(([n, , emo]) => { const l = tmLeftOf(n);
    return '<div class="condexh"><span class="condexhl">'+emo+' '+esc(n)+'</span><span class="condstep">'
      + '<button type="button" class="btn small" data-act="condtm" data-c="'+esc(n)+'" data-d="-1"'+(l ? '' : ' disabled')+' aria-label="{{attr:board.extras.tmDown name='+esc(n)+'}}">−</button>'
      + '<b class="tmval">'+(l ? '{{board.extras.tmRounds n='+l+'}}' : '{{board.extras.tmNone}}')+'</b>'
      + '<button type="button" class="btn small" data-act="condtm" data-c="'+esc(n)+'" data-d="1"'+(l < 100 ? '' : ' disabled')+' aria-label="{{attr:board.extras.tmUp name='+esc(n)+'}}">+</button></span></div>'; }).join('') + '</div>';
}
// − / +: the timer one round shorter or longer, from now (a new end on the current row)
function condTm(name, d){
  const T = typeof TR !== 'undefined' && TR.turns; if (!T || !T.list.length || !condOn(name)) return;
  const n = Math.max(0, Math.min(100, tmLeftOf(name) + d)), k = ctlKey(document.activeElement);
  S.ctm = Object.assign({}, S.ctm);
  const u = n ? tmNew(T, n) : null; if (u) S.ctm[name] = u; else delete S.ctm[name];
  save(); condPaint(); refocus(k, $('#hpedit'));
  say(n ? '{{plain:board.extras.tmSet name='+name+' n='+n+'}}' : '{{plain:board.extras.tmOff name='+name+'}}');
}
// On each new turn (§23b trSet): the chips redraw with the new counts, and a condition with one round left is said once
// ("Poisoned ends next round"): returned as HTML for §23b's banner (on its own, or under "Your turn!"). '' otherwise.
let tmSaid = {}, tmTurn = '';
function tmNudge(quiet){
  // the turn moved, or the fight began or ended: the DM may have handed something out (§11 giftsLook, #1216)
  const turn = TR.turns ? TR.turns.since + ':' + TR.turns.round + ':' + TR.turns.cur : ''; if (turn !== tmTurn && !quiet) giftsLook(); tmTurn = turn;
  if (VIEW || !S || !S.ctm) return;
  const T = TR.turns, soon = Object.keys(S.ctm).filter(n => condOn(n) && tmLeft(S.ctm[n], T) === 1);
  const fresh = soon.filter(n => tmSaid[n] !== S.ctm[n].s + ':' + S.ctm[n].r);
  soon.forEach(n => { tmSaid[n] = S.ctm[n].s + ':' + S.ctm[n].r; });
  paintVitals();
  if (quiet || !fresh.length) return '';
  return fresh.length === 1 ? '{{board.extras.tmSoon name='+esc(fresh[0])+'}}' : '{{board.extras.tmSoonMany names='+esc(fresh.join(', '))+'}}';
}
