// ── §18e Rests ──────────────────────────────────────────────────────────────────────────────────────
// The rest window: short rest with hit dice, long rest, which rolls a magic item's dice of charges back (rollCharges),
// the summary sheets at the end, and the rest-screen terms the glossary builds on (resTerm, lrTerms, §16). Split from
// §18 on 12 Nov (#25).
// Uses: S, save, hdTo, hdRest (§3); RES, D, DATA, WORD, esc (§2); fx (§5); showRoll, closeRoll, r (§4); G (§16);
//   foldOpen, foldShut, deskFine, reduceMotion (§4); autoCloseRoll (§18c); winOut, menuOpen, paintMenu (§18);
//   closeRollBox, rollBoxOpen (§18d).
// State: restMode, restLog, restSpent, restRestored, hdBusy, restGen.
// ── Rest window: open and close ────────────────────────────────────────────────────────────────────────────
// restMode: null (closed), 'choose', 'short', 'long' or 'done'; restLog: lines about what this rest did
let restMode = null, restLog = [];
// Opens the rest window in a mode (falsy closes it). Phones: it folds open under the top bar; desktop: a window.
function openRest(mode){
  if (!mode) return closeRest();
  if (drawerKind && !$('#hpedit').hidden) closeDrawer();
  if (menuOpen) { menuOpen = false; paintMenu(); }
  if (rollBoxOpen) closeRollBox();
  const box = $('#restbox'); if (!box) return;
  const wasOpen = !box.hidden; clearTimeout(box._swipe);   // (a swipe-away still sliding out is cancelled)
  if (!wasOpen) hdrCompact();   // (phones: the compact header first, #966)
  restMode = mode; if (mode !== 'short') restLog = mode === 'long' ? [] : restLog;
  box.getAnimations && box.getAnimations().forEach(x => x.cancel());
  box.style.transform = box.style.opacity = box.style.transition = '';
  const kb = keyNow; paintRest(); if (!wasOpen) markKey(box);
  if (wasOpen) { if (!keyNow) box.querySelectorAll(':scope > *').forEach(c => c.animate && c.animate([{opacity:0},{opacity:1}], {duration:160, easing:EASE.out})); foldOpen(box, false); return; }
  foldOpen(box, true);   // (desktop: it opens as a window with its own CSS animation, in place)
  focusIn(box, kb);
}
// Closes the rest window. dir 'left' / 'right' slides it out that way (a swipe, then it folds up); otherwise it folds up.
function closeRest(dir){
  const box = $('#restbox'); if (!box || box.hidden) { restMode = null; restLog = []; return paintRest(); }
  // (focus that was inside the box goes back to the Rest button: Escape left a keyboard player on the page itself, #215)
  const done = () => { restMode = null; restLog = []; box.style.transform = box.style.opacity = box.style.transition = ''; paintRest(); refocus('#restbtn'); };
  winSwipeOut(box, dir, done);   // (§18)
}
// ── Rests ──────────────────────────────────────────────────────────────────────────────────────────────────
// hit dice left for a class
function hdLeft(h){ return h.total - (S.hd[h.cls]||0); }
// hit-dice pips for the short rest window (tap to spend or undo one rolled with real dice)
function diePips(h, label){   // (label and h.die are text: a stored sheet's hit die and level can be any text, #138)
  const left = hdLeft(h);
  return '<div class="pipwrap"><div class="pips">'+pipMask('hd:'+h.cls, h.total, h.total - left).map((u,i)=>{ const ready = !u;
      return '<button class="pip '+(ready?'ready':'used')+'" data-act="hdpip" data-cls="'+esc(h.cls)+'" data-i="'+i+'" data-r="'+(ready?1:0)+'" aria-label="'+esc(h.cls)+' '+esc(h.die)+' '+(i+1)+(ready?' {{attr:menu.rest.readyTapWhenRolled}}':' {{attr:menu.rest.rolledTapToUndo}}')+'">'+(ready?'✓':'✕')+'</button>'; }).join('')+'</div>'
    + '<span class="piplbl'+(left?'':' none')+'">'+(label?esc(label)+': ':'')+(left?'{{menu.rest.ofLeft left='+left+' total='+esc(h.total)+'}}':'{{menu.rest.allUsed}}')+'</span></div>';
}
// hit dice spent during this short rest, per class (for the summary)
let restSpent = {};
// What a short rest gives back, as text: "Action Surge", "all Ki points", "2 Superiority Dice"
const restBackList = () => RES.filter(r => r.short).map(r => r.max === 1 ? r.name : r.short === 'all' ? '{{menu.rest.allOf what='+r.unit[1]+'}}' : r.short+' '+resWord(r, r.short));
// "Restore: Action Surge, 3 Superiority Dice, 1 Second Wind" with the counts that will actually come back; each is a
// tappable term. Says what's already full when nothing needs restoring.
function restNote(bare){
  const t = (term, label) => '<button type="button" class="term" data-term="'+esc(term)+'">'+esc(label)+'</button>';
  const parts = RES.filter(r => r.short && S[r.key] > 0).map(r => { const n = shortBack(r);
    return r.max === 1 ? t(r.name, r.name) : n+' '+t(r.name, resWord(r, n)); });
  if (restRestored) return '{{menu.rest.restored}}';
  const shorts = RES.filter(r => r.short).map(r => esc(r.name));   // names from D&D Beyond: escaped once here, joined into HTML below
  if (!shorts.length) return '{{menu.rest.nothingComesBackOn}}';
  return parts.length ? (bare ? parts.join(', ') : '{{menu.rest.restore list='+parts.join(', ')+'}}') : '{{menu.rest.nothingToRestore}} '+(shorts.length > 1 ? '{{menu.rest.listAnd list='+shorts.slice(0,-1).join(', ')+' last='+shorts.slice(-1)+'}}' : shorts[0])+(shorts.length > 1 ? ' {{menu.rest.areAllFull}}' : ' {{menu.rest.isFull}}');
}
// Short rest: give back the abilities (its own animation and a small result sheet). Done does it silently if you forgot.
let restRestored = false;
// Gives back what a short rest returns for free, once per rest. quiet: no animation or result sheet.
function restoreShort(quiet){
  if (restRestored) return; restRestored = true;
  const back = RES.filter(r => r.short), before = Object.fromEntries(back.map(r => [r.key, S[r.key]]));
  back.forEach(r => { S[r.key] = Math.max(0, S[r.key] - shortBack(r)); }); save(); paintRes();
  if (restBackList().length) restLog.push('{{plain:menu.rest.shortRestBack list='+restBackList().join(', ')+'}}');
  if (quiet) return;
  paintRest();
  const ln = (lb, t) => '<div class="ln"><span class="lb">'+lb+'</span>'+t+'</div>';
  fx('restore', () => showRoll('<div class="head"><span class="title">{{menu.rest.abilitiesRestored}}</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="bd">'
    + back.map(r => ln((r.emoji ? r.emoji+' ' : '')+esc(r.label||r.name), (r.max-before[r.key])+' → <b>'+(r.max-S[r.key])+'</b> / '+r.max+(r.die?' '+r.die:''))).join('')
    + '</div><div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', false, 'next') || autoCloseRoll());
}
// The summary sheet at the end of a rest: lines of [label, html]; closes itself after 5 s.
function restSummary(title, lines){
  const ln = (lb, t) => '<div class="ln"><span class="lb">'+lb+'</span>'+t+'</div>';
  showRoll('<span hidden data-heal></span><div class="head"><span class="title">'+title+'</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="bd">'+lines.map(([a,b]) => ln(a,b)).join('')+'</div><div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', false, 'next');
  autoCloseRoll(5000);
}
// Ends the short rest: restores anything not yet restored, closes the window, then the summary.
function finishShortRest(){
  const hp = S.hp, spent = Object.entries(restSpent).filter(([,n]) => n), wasRestored = restRestored;
  restoreShort(true); restSpent = {}; restRestored = false; closeRest();
  // no on state outlasts an hour's rest (Rage, Reckless Attack, Giant's Might, Sacred Weapon, Divine Favor … last minutes, #1288), but Wild
  // Shape can; each ends as with its own off button: a 2014 Frenzy costs its exhaustion. A long rest clears them all
  const on = S.active || {}, over = Object.keys(on).filter(k => on[k] && k !== 'wild'), ends = [];
  if (over.length) {
    RES.filter(r => over.includes(r.key) && r.toggle && r.toggle.end).forEach(r => { const msg = r.toggle.end(); if (msg) ends.push([esc(r.name), '<span>'+msg+'</span>']); });
    S.active = on.wild ? { wild: true } : {}; save(); paintRes(); paintCombat(); paintSpells(); paintVitals();
  }
  fx('shortrest', () => restSummary('{{menu.rest.shortRestDone}}', [
    ['{{menu.rest.hitPoints}}', '<b>'+hp+'</b> / '+D.hpMax],
    ['{{menu.rest.hitDice}}', spent.length ? '{{menu.rest.diceSpent list='+spent.map(([c,n]) => n+' '+esc(c)).join(', ')+'}}' : '{{menu.rest.noneSpent}}'],
    restBackList().length && ['{{menu.rest.abilities}}', wasRestored ? 'restored' : '{{menu.rest.featuresBack list='+esc(restBackList().join(', '))+'}}'],
    ...ends
  ].filter(Boolean)));
}
// Hit dice a long rest gives back, per class: {cls: n}. 2024 rules: all of them. 2014 rules: up to half the
// character's total (at least 1), the biggest dice first (they heal the most). D.ed is the starting class's edition.
function hdLongBack(){
  const out = {}; if (D.ed !== 2014) { D.hitDice.forEach(h => { out[h.cls] = S.hd[h.cls]||0; }); return out; }
  let left = Math.max(1, Math.floor(D.hitDice.reduce((a, h) => a + h.total, 0) / 2));
  D.hitDice.slice().sort((x, y) => +y.die.slice(1) - +x.die.slice(1)).forEach(h => { const n = Math.min(left, S.hd[h.cls]||0); out[h.cls] = n; left -= n; });
  return out;
}
// A magic item's charges back at dawn when the item names dice (r.back '1d6+4', §2 itemCharges): rolls them →
// { dice: [faces], mod, got } (got: the total, never more than was spent). '2' (a fixed number) rolls nothing.
function rollCharges(back){
  const m = /^(\d+)(?:d(\d+)([+-]\d+)?)?$/.exec(back) || [];
  if (!m[2]) return { dice: [], mod: +m[1] || 0, got: +m[1] || 0 };
  const dice = Array.from({ length: +m[1] }, () => r(+m[2])), mod = +(m[3] || 0);
  return { dice, mod, got: Math.max(0, dice.reduce((a, v) => a + v, 0) + mod) };
}
// Long rest: full HP, hit dice (all, or half on 2014 rules) and uses back, temporary HP and concentration end; then the summary.
// A magic item that regains dice of charges at dawn (Staff of Healing 1d6 + 4) rolls them here, D&D Beyond's dawn
// being the long rest; its line on the summary shows the dice (AppTester-04 check, 8 Nov).
function finishLongRest(){
  restGen++;
  const hp = S.hp, back = hdLongBack(), half = D.ed === 2014, nBack = Object.values(back).reduce((a, n) => a + n, 0);
  const rolled = RES.filter(r => r.back).map(r => { const used = Math.max(0, +S[r.key] || 0), x = used ? rollCharges(r.back) : null;
    return { r, x, left: r.max - Math.max(0, used - (x ? x.got : 0)) }; });
  RES.forEach(r => { S[r.key] = 0; }); rolled.forEach(({ r, left }) => { S[r.key] = r.max - left; });
  S.conc = null; S.cc = []; S.active = {}; S.hp = D.hpMax; S.temp = 0; if (S.exh) S.exh--;   // a long rest also takes one exhaustion level off (§12b)
  hdRest(back); save(); paintRes();   // (a new reset point in the hit dice ledger, §3: another device's older spends stay gone)
  restLog = [half ? '{{plain:menu.rest.longRestDoneHalf}}' : '{{plain:menu.rest.longRestDoneFull}}']; restSpent = {}; closeRest();
  const dn = b => b.replace(/([+-])/, ' $1 ');   // '1d6+4' → '1d6 + 4'
  rolled.forEach(({ r, x }) => { if (x) restLog.push('{{plain:menu.rest.rolledCharges name='+r.name+' dice='+dn(r.back)+' n='+Math.min(x.got, r.max)+'}}'); });
  const all = RES.filter(r => !r.spell && !r.back);
  fx('longrest', () => restSummary('{{menu.rest.longRestDone}}', [
    ['{{menu.rest.hitPoints}}', hp+' → <b>'+D.hpMax+'</b> / '+D.hpMax],
    ['{{menu.rest.hitDice}}', half ? '{{menu.rest.halfBack n='+nBack+'}}' : '{{menu.rest.allBack dice='+D.hitDice.map(h => h.total+h.die).join(' + ')+'}}'],
    (all.length || RES.some(r => r.spell)) && ['{{menu.rest.abilities}}', '{{menu.rest.featuresBack list='+esc(all.map(r => r.max === 1 ? r.name : '{{menu.rest.allOf what='+r.unit[1]+'}}').concat(RES.some(r => r.spell) ? ['{{menu.rest.allSpellSlots}}'] : []).join(', '))+'}}'],
    // (the item's dice: 1d6 + 4 → [3] + 4 = 7, then what it has now)
    ...rolled.map(({ r, x, left }) => ['🪄 '+esc(r.name), '<span class="lrcharge" data-charge="'+esc(r.key)+'">'+(x ? '<span class="dc">'+dn(r.back)+'</span> '+x.dice.map(v => dieF(v, 'ch')).join(' ')
      + (x.dice.length && x.mod ? ' <span class="mod">'+sgn(x.mod)+'</span>' : '')+' = <b>+'+x.got+'</b>, ' : '{{menu.rest.chargesFull}}, ')+'{{menu.rest.chargesLeft left='+left+' total='+r.max+'}}</span>'])
  ].filter(Boolean)));
}
// Short rest: roll one hit die in the app. Sheet first, then the animation and dice, then the result is written in;
// the die is ticked off and the healing added to HP at that moment (so the HP tile changes with the reveal).
// hdBusy: a hit-die roll is under way (ignore taps until it lands)
let hdBusy = false;
// restGen: bumped by every long rest; a hit-die roll still landing from before it doesn't spend a die or heal after the
// rest restored them (edge-case hunt, 1 Nov 2026: a long rest during the animation lost a die)
let restGen = 0;
// Spends and rolls one hit die of a class during a short rest: heals d + CON, at least 1 on 2024 rules, at least 0 on
// 2014 (the class's edition; #392: 2024 healed 0 on a low roll with a negative CON).
function rollHitDie(cls){
  const h = D.hitDice.find(x=>x.cls===cls); if (!h || hdLeft(h) <= 0 || hdBusy) return;
  hdBusy = true; cur = null; checkRoll = null;
  const sides = +h.die.slice(1), con = D.mod.con, from = S.hp, gen = restGen;
  const least = ((DATA.classes || []).find(k => k.name === cls) || {}).ed === 2014 ? 0 : 1;
  let v = r(sides), heal = Math.max(least, v + con), srv = null;   // the server's die once it answers (§23)
  const card = veil => '<span hidden data-heal></span><div class="head"><span class="title">{{menu.rest.hitDie cls='+esc(cls)+'}}</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(veil?' still':'')+'">'+(veil?'?':'+'+heal)+'<small>{{menu.rest.hpHealed}}</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{menu.rest.hitDie2}}</span><span class="dc">1'+h.die+'</span> '+(veil?'<b class="die q">?</b>':dieF(v,'hd'))+' <span class="mod">'+sgn(con)+'</span> = <b>'+(veil?'?':heal)+'</b></div>'
    + (veil ? '' : '<div class="ln"><span class="lb">Hit points</span>'+from+' → <b>'+S.hp+'</b> / '+D.hpMax+'</div>' + srMark(srv)) + '</div>'
    + (veil ? '' : '<div class="nextrow">'+(hdLeft(h) ? '<button class="btn" data-act="hdroll" data-cls="'+esc(cls)+'">{{menu.rest.rollAnother}}</button>' : '')+'<button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
  showRoll(card(true), false, 'next');
  // the same healing animation as potions and healing spells (the tent one if the die heals nothing)
  afterShared({ dice: [{n:1, s:sides}], mod: con, label: '{{plain:menu.rest.hitDie cls='+cls+'}}', kind: 'hitdie' },
    (res, s2) => { srv = res ? res.srv : s2; if (res) { v = res.vals[0][0]; heal = Math.max(least, v + con); } },
    () => fx(heal > 0 ? 'heal' : 'rest', () => {
    hdBusy = false;
    if (gen !== restGen) return;   // a long rest came in between: it already restored everything
    hdTo(cls, (S.hd[cls]||0) + 1); restSpent[cls] = (restSpent[cls]||0) + 1; S.hp = Math.min(D.hpMax, S.hp + heal);
    ownUndo(() => { restSpent[cls] = Math.max(0, (restSpent[cls]||0) - 1); restLog.pop(); });   // the correction "✍️ I rolled physical dice" (§23)
    restLog.push(cls+' {{plain:menu.rest.rolledHp die='+h.die+' roll='+v+' con='+sgn(con)+' heal='+heal+'}}');
    save(); paintRes(); paintRest();
    flipKeys.add('hd'); if (!$('#dock').hidden) showRoll(card(false), true); flipKeys.clear();   // stays until you tap Aye: easy to miss otherwise
  }, [{s:sides, v}]));
}
// Short rest: spend a hit die rolled with real dice (healing is added by hand on the HP tile).
function spendHitDie(cls){
  const h = D.hitDice.find(x=>x.cls===cls); if (!h || hdLeft(h) <= 0) return;
  hdTo(cls, (S.hd[cls]||0) + 1); restSpent[cls] = (restSpent[cls]||0) + 1; save(); paintRes(); paintRest();   // (hdTo: this device's entry in the ledger, §3)
}
// undo a spent hit die
function unspendHitDie(cls){
  if (!((S.hd[cls]||0) > 0)) return;
  hdTo(cls, (S.hd[cls]||0) - 1); if (restSpent[cls] > 0) restSpent[cls]--; save(); paintRes(); paintRest();
}
// Long rest tooltips: the glossary key for a resource (its own entry, or one made from its description and added
// to G).
function resTerm(r){
  const k = [r.name, ...(r.terms||[]), r.label].find(x => x && G[x]); if (k) return k;
  // (full: a long text whole, §2 resText, with the desc's last paragraph, what comes back when)
  const plain = h => h.replace(/<\/?b>/g, '**').replace(/<\/p>(?=.)/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
  const d = String(r.desc||''), txt = r.full ? r.full + '\n' + plain(d.slice(d.lastIndexOf('<p>'))) : plain(d);
  G[r.name] = [r.short ? '{{plain:glossary.restTerms.shortRest}}' : '{{plain:glossary.restTerms.longRest}}', txt || (r.max>1 ? '{{plain:glossary.restTerms.usesMany n='+r.max+'}}' : '{{plain:glossary.restTerms.usesOne n='+r.max+'}}')];
  return r.name;
}
// Glossary entries for the rest screens (hit points, hit dice, spell slots, Pact Magic), added only when G has none.
function lrTerms(){
  const put = (k, v) => { if (!G[k]) G[k] = v; };
  put('Hit points', ['{{plain:glossary.restTerms.health}}', '{{plain:glossary.restTerms.atFullAt0 hpMax='+D.hpMax+'}}']);
  put('Hit dice', ['{{plain:glossary.restTerms.rule}}', '{{plain:glossary.restTerms.healOnAShort con='+sgn(D.mod.con)+' dice='+D.hitDice.map(h => h.total+h.die).join(' + ')+'}}']);
  put('Spell slots', ['{{plain:glossary.restTerms.spellcasting}}', '{{plain:glossary.restTerms.spendOneToCast}}']);
  put('Pact Magic', ['{{plain:glossary.restTerms.spellcasting}}', '{{plain:glossary.restTerms.warlockSlotsAllThe}}']);
}
// Draws the rest window for restMode: choose, short rest (free restores + hit dice), long rest (what comes back), done.
function paintRest(){
  const box = $('#restbox'), btn = $('#restbtn'); if (!box) return;
  fitDock();
  box.hidden = !restMode; if (btn) btn.setAttribute('aria-expanded', String(!!restMode));
  if (!restMode) { box.innerHTML = ''; return; }
  const head = (t) => '<div class="cardhead" style="margin-bottom:6px"><h2 class="boxh">'+t+'</h2>'+helpQ('rests')+'<button class="x2" data-act="restclose" aria-label="{{attr:menu.rest.close}}">×</button></div>';
  const log = restLog.length ? '<ul class="restlog">'+restLog.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>' : '';
  if (restMode === 'choose') {
    box.innerHTML = head('{{menu.rest.takeARest}}') + '<div class="restpick">'
      + '<button class="restopt" data-act="restmode" data-rest="short"><b>{{menu.rest.shortRest}}</b><span>{{menu.rest.ourSpendHit}}'+(restBackList().length ? ' {{menu.rest.comeBack list='+esc(restBackList().join(', ').replace(/, ([^,]*)$/, ' and $1')).replace(/^./, ch => ch.toUpperCase())+'}}' : '')+'</span></button>'
      + '<button class="restopt" data-act="restmode" data-rest="long"><b>{{menu.rest.longRest}}</b><span>{{menu.rest.oursEverythingComes}}</span></button></div>'
      + '<div class="mode btnrow" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-act="restclose">{{menu.rest.close2}}</button></div>';
    return;
  }
  if (restMode === 'done') { box.innerHTML = head('{{menu.rest.rested}}') + log + '<div class="mode" style="justify-content:flex-end"><button class="btn done" data-act="restclose">'+WORD.ok+'</button></div>'; return; }
  if (restMode === 'long') {
    // grouped cards: health, abilities, spellcasting, extras
    // every chip opens its tooltip (the feature, the spell, or how slots work)
    // (n: how many come back, ×n; a magic item's dice of charges show as +1d6 + 4)
    const chip = (ic, t, n, term) => '<button type="button" class="lrchip term" data-term="'+esc(term||t)+'">'+(ic ? '<span aria-hidden="true">'+ic+'</span> ' : '')+'<span class="lrt">'+esc(t)+'</span>'+(n ? ' <b>'+(typeof n === 'string' ? esc(n) : '×'+n)+'</b>' : '')+'</button>';
    const tm = (k, t) => '<button type="button" class="term" data-term="'+esc(k)+'">'+esc(t||k)+'</button>';
    lrTerms();
    const abil = RES.filter(r => !r.spell), slots = RES.filter(r => r.spell && !r.freeOf), free = RES.filter(r => r.freeOf);
    const grp = (ic, t, body) => '<div class="lrgrp"><div class="lrh"><span aria-hidden="true">'+ic+'</span> '+t+'</div>'+body+'</div>';
    const notes = MODS.map(m => m.longRestNote).filter(Boolean).concat('{{plain:menu.rest.yourDmMayHand}}');
    box.innerHTML = head('{{menu.rest.longRest8Hours}}')
      + '<p class="small muted" style="margin:0 0 10px">{{menu.rest.everythingComesBack}}</p><div class="lrgrid">'
      + grp('❤️', '{{menu.rest.health}}', '<div class="lrrow"><span>'+tm('Hit points')+'</span><b>'+S.hp+' → '+D.hpMax+'</b></div>'+(S.temp ? '<div class="lrrow small muted"><span>{{menu.rest.temporaryHp}}</span><span>ends</span></div>' : '')
          + '<div class="lrrow"><span>'+tm('Hit dice')+'</span><b>'+(D.ed === 2014 ? '{{menu.rest.halfPreview n='+Object.values(hdLongBack()).reduce((a, n) => a + n, 0)+'}}' : D.hitDice.map(h => h.total+h.die).join(' + '))+'</b></div>')
      + (abil.length ? grp('⚡', '{{menu.rest.abilities2}}', '<div class="lrchips">'+abil.map(r => chip(r.emoji && r.emoji !== '🔋' ? r.emoji : '', r.label || r.name.replace(/^Font of Magic: /,''), r.back ? '+'+r.back.replace(/([+-])/, ' $1 ') : r.max > 1 ? r.max : 0, resTerm(r))).join('')+'</div>') : '')
      + (slots.length || free.length ? grp('🪄', '{{menu.rest.spellcasting}}', '<div class="lrchips">'+slots.map(r => chip('', r.key==='pact' ? 'Pact Magic' : ORD(r.slotLevel), r.max, r.key==='pact' ? 'Pact Magic' : 'Spell slots')).join('')+free.map(r => chip('✨', r.freeOf, r.max > 1 ? r.max : 0, G[r.freeOf] ? r.freeOf : resTerm(r))).join('')+'</div>'
          + (slots.length ? '<div class="small muted" style="margin-top:6px">{{menu.rest.spellSlotsByLevel}}</div>' : '')) : '')
      + grp('📜', '{{menu.rest.also}}', '<ul class="lrnotes">'+notes.map(n => '<li>'+esc(n.replace(/^./, ch => ch.toUpperCase()))+'</li>').join('')+'</ul>')
      + '</div>'
      + '<div class="mode btnrow restnav"><span class="navl"><button class="btn" data-act="restmode" data-rest="choose">{{menu.rest.back3}}</button><button class="btn" data-act="restclose">{{menu.rest.cancel}}</button></span><button class="btn primary" data-act="finishlong">{{menu.rest.takeLongRest}}</button></div>';
    return;
  }
  // short rest: a dice reminder; you throw them yourself and add the total with the HP tile
  const missing = D.hpMax - S.hp, con = D.mod.con;
  const order = D.hitDice.slice().sort((x,y)=> +y.die.slice(1) - +x.die.slice(1));
  box.innerHTML = head('{{menu.rest.shortRest1Hour}}')
    + '<div class="srhp"><span>{{menu.rest.hp}} <b class="num">'+S.hp+'/'+D.hpMax+'</b></span>'+(missing ? '<span class="srmiss">missing <b class="num">'+missing+'</b></span>' : '<span class="srfull">{{menu.rest.alreadyFull}}</span>')+'</div>'
    // first: what comes back for free, with its own Restore button (no dice needed)
    + (RES.some(r => r.short) ? '<div class="srdice srfree"><div class="srhead"><span class="eyebrow">{{menu.rest.comesBackForFree}}</span></div>'
        + '<div class="srfrow"><div class="srfnote">'+restNote(true)+'</div>'
        + '<button class="btn '+(restRestored?'srdone':'primary')+'" data-act="srrestore"'+(restRestored || !RES.some(r => r.short && S[r.key] > 0)?' disabled':'')+'>'+(restRestored?'{{menu.rest.restored3}}':'{{menu.rest.restore3}}')+'</button></div></div>' : '')
    + '<div class="srdice"><div class="srhead"><span class="eyebrow">{{menu.rest.eachDieYouRoll}}</span><button type="button" class="qbtn term" data-term="Rolling hit dice" aria-label="{{attr:menu.rest.howHitDiceWork}}">?</button></div>'
    + order.map((h,i) => { const left = hdLeft(h);
        return '<div class="srrow'+(left?'':' out')+'"><div class="srformula">'+throwHtml('1'+h.die+sgn(con))+'</div>'
          + '<div class="srinfo">{{menu.rest.classDice cls='+esc(h.cls)+'}}</div>'
          + '<div class="srbtns">'+diePips(h)+'</div>'
          + '<div class="srroll">'+'<button class="btn primary rollbtn hdroll" data-act="hdroll" data-cls="'+esc(h.cls)+'"'+(left?'':' disabled')+'>{{menu.rest.roll}}</button></div></div>'; }).join('')
    + '</div>'
    + '<div class="srend restnav"><span class="navl"><button class="btn" data-act="restmode" data-rest="choose">{{menu.rest.back3}}</button><button class="btn" data-act="restclose">{{menu.rest.cancel}}</button></span>'
    + '<span class="navr"><button class="btn primary" data-act="finishshort">{{menu.rest.shortRestDone2}}</button></span></div>';
}
