// ── §20 Events: one delegated click handler; data-act names the action ─────────────────────────────────────
// Every button on the sheet is handled here, on document: glossary terms (data-term), tabs (data-tab), rolls
// (data-hit, data-combo, data-check, data-save, data-tool, data-skill), resource pips (data-pip,
// data-pool), item counts (data-inv), and everything else by data-act through one switch.
// Also: the read-only guard for shared sheets (VIEW), and desktop hover tooltips for .hovertip terms.
// Calls into nearly every other section, so it loads late; the handlers run only after the page is built (§13).
// Adding a button: give it data-act="<name>", add a case here, and add the name to VIEW_OK if a viewer may use it.
// ── Read-only guard ────────────────────────────────────────────────────────────────────────────────────────
// Read-only (a shared sheet): what a viewer may still do: look things up, move around, change their own view prefs.
const VIEW_OK = new Set(['close','coinuse','rollview','tipclose','tabprev','tabnext','tabl','tabr','reload','spfav','cbfav','gearfav','fav','qrfav','trf','trs','trall','spf','spe','spall','trclr','fbopen',
  'restclose','rollboxclose','hpclose','menu','menuview','diceset','dsprev','diceedit','dsmove','dsgmove','dsmake','dsmine','dsdel','jump','jumpto','jumpedit','secmove','wmove','gripsw',
  'notescope','notefilter','copychanges','concopen','diceask','diceaskno','skinpick','skinmode','tabbar','rollstyle','snd','feedback','report','install','fullscreen']);
VIEW_OK.add('grown'); VIEW_OK.add('rollspeed');
// a party member's item: Edit → Ask for it… (#801, §11 giftAct; the cards' own buttons are the owner's only, giftAct checks)
VIEW_OK.add('gearmenu'); VIEW_OK.add('gift');
// a viewer opens the header's drawers to read them: HP, Core stats, Conditions (#409, Menno 26 Nov: "so that other players can
// get to know their party members a bit better without changing anything"); inside, every change and roll stays blocked
['hpmenu', 'statsmenu', 'condmenu', 'condclose'].forEach(a => VIEW_OK.add(a));   // the Grow tab's look-ahead and roll speed are view prefs (the plan itself, gstar / gmark, isn't)
// May a viewer press this button? Terms, tabs, VIEW_OK actions, and plain buttons inside a tooltip bubble.
// (and the Ask for it… box's own buttons, #801)
const viewAllowed = el => !!(el.dataset.term || el.dataset.tab || VIEW_OK.has(el.dataset.act) || el.closest('.bubble') && !el.dataset.act && !el.dataset.pip || el.closest('.giftbox') || el.closest('.fbpop'));   // .fbpop: the feedback, report and support dialogs (web/feedback.js) aren't the sheet's: their Send must work on a shared sheet (#934)
let viewNoteT = null;
// A short note at the bottom when a viewer taps something that would change the tracker (hides after 2.2 s).
function viewNote(){
  let n = $('#viewnote'); if (!n) { n = document.createElement('div'); n.id = 'viewnote'; n.className = 'viewnote'; document.body.appendChild(n); }
  n.textContent = '{{plain:sheet.messages.readOnlyThisTracker name='+DATA.name+'}}'; n.hidden = false;
  clearTimeout(viewNoteT); viewNoteT = setTimeout(() => { n.hidden = true; }, 2200);
}
// ── The click handler ──────────────────────────────────────────────────────────────────────────────────────
// Order matters: a click outside a tooltip closes it; coin cards (data-pick) pick a coin; then the read-only guard;
// then the data-* shortcuts; then the data-act switch. Each branch returns, so only one action runs per click.
document.addEventListener('click', e => {
  if (!e.target.closest('.bubble') && !e.target.closest('.term,.tile')) closeTip();
  // an open "Coins in use" pop-up closes on a tap outside it (§19)
  document.querySelectorAll('.coinuse[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  const pick = !e.target.closest('button') && e.target.closest('[data-pick]'); if (pick) return pickCoin(pick.dataset.pick);
  const el = e.target.closest('button'); if (!el) return;
  if (VIEW && !viewAllowed(el)) { e.preventDefault(); return viewNote(); }
  // a term on a vitals tile opens that tile's drawer instead of a bubble
  if (el.dataset.term && el.closest('#vitals')) return openDrawer('term:'+el.dataset.term);
  // a coin's name picks that coin too, then shows its tooltip on the redrawn card
  if (el.dataset.term && el.closest('[data-pick]')) { const k = el.closest('[data-pick]').dataset.pick, t = el.dataset.term; pickCoin(k); const n = document.querySelector('[data-pick="'+k+'"] [data-term="'+CSS.escape(t)+'"]'); return n && toggleTip(n); }
  if (el.dataset.term) return toggleTip(el);
  ownArm(el.dataset.mine === '1');   // "✍️ I rolled physical dice" beside a roll button: that one roll asks for typed numbers (§6c)
  const ds = el.dataset.mine === '1' ? mineData(el.dataset) : el.dataset;   // …and it does what the roll button does   // "✍️ I rolled physical dice" beside a roll button: that one roll asks for typed numbers (§6c)
  if (ds.tab) return goTab(ds.tab);
  // (from the keyboard, e.detail 0: focus goes to the roll sheet's first option, which is at the far end of the page
  // otherwise; edge-screens test, 8 Nov. A tap or click leaves focus where it is, as before)
  // (Attack rolls at once since 8 Nov, attackGo §8; the mode step still comes when this device asks for it)
  if (ds.hit) { attackGo(ds.hit); const b = !e.detail && document.querySelector('#dock .atkopt.adv'); if (b) b.focus({ preventScroll: true }); return; }
  if (ds.combo) return rollCombo(ds.combo);
  if (ds.check) { closeTip(); return rollCheck(ABIL_NAME[ds.check]+' check', (D.checkBonus || D.mod)[ds.check]); }
  // (the concentration banner's CON save, §8b: War Caster gives advantage on it; #167, it rolled a plain save)
  // (and a feature whose D&D Beyond advantage is "to maintain Concentration", the Warlock's Eldritch Mind, #189: on
  // this save it applies for sure; elsewhere it's a 💡 line)
  if (ds.save && ds.conc && (warCaster() || concEdge())) { closeTip(); const s = D.saves.find(x=>x.a==='con'), ch = condHint(...condKindOf(s.name+' save')), ce = !warCaster() && concEdge();
    return rollCheckMode(s.name+' save', s.bonus, ch.mode === 'dis' ? 'norm' : 'adv', { why: '<div class="condnote"><span>'+(ce ? esc('✨ '+(ce.who || '{{plain:sheet.cond.aFeature}}')+': {{plain:sheet.cond.advantage}}') : '{{spells.concentration.warCasterAdv}}')+'</span></div>' + ch.html.replace(/<span>💡[^<]*[Cc]oncentration[^<]*<\/span>/, '').replace('<div class="condnote"></div>', '') }); }
  if (ds.save) { closeTip(); const s = D.saves.find(x=>x.a===ds.save); return rollCheck(s.name+' save', s.bonus); }
  if (ds.tool) { closeTip(); return rollCheck(ds.tool, +ds.b); }
  if (ds.skill) { closeTip(); const s = D.skills.find(x=>x.name===ds.skill); return rollCheck(s.name, s.bonus); }
  // roll mode (advantage / normal / disadvantage), remembered on this device
  if (ds.mode) { ui.mode = ds.mode; saveUi(); document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.mode===ui.mode))); return; }
  // a resource pip: with data-i, flip that one pip (the mask keeps which pips are used); else one more or fewer used
  if (ds.pip) { const k = ds.pip, rr = resBy(k); if (!rr) return; const max = rr.max;
    if (ds.i != null) { const m = pipMask(k, max, S[k]); m[+ds.i] = ds.r === '1'; ui.pipMask[k] = m; S[k] = m.filter(Boolean).length; saveUi(); }
    else S[k] = Math.max(0, Math.min(max, S[k] + (ds.r==='1' ? 1 : -1)));
    save(); paintRes(); return paintUse(); }
  // a points pool: spend (+d) or get back (−d)
  if (ds.pool) { const rr = resBy(ds.pool); if (!rr) return; S[rr.key] = Math.max(0, Math.min(rr.max, S[rr.key] - (+ds.d))); save(); paintRes(); return paintUse(); }
  // − / + on an item count (arrows, potions): one more or one fewer than the inventory says
  if (ds.inv) { const n = ds.inv, d = +ds.d; if (d < 0 && itemLeft(n) <= 0) return; S.spent = Object.assign({}, S.spent, {[n]: ((S.spent||{})[n]||0) - d}); if (n === ARROW_N && d < 0) S.fired = (S.fired||0) + 1; save(); paintRes(); paintAmmo(); return paintInv(n); }
  // the hit dice tile opens a short rest
  if (ds.hd) { window.scrollTo({top:0, behavior: reduceMotion() ? 'auto' : 'smooth'}); return openRest('short'); }
  // a 🗑 waiting for its second press in the dice list (§18) stands down when anything else is pressed
  if (diceDel && ds.act !== 'dsdel') { diceDel = null; if (!['diceset', 'menu', 'menuview', 'diceedit'].includes(ds.act) && menuOpen) paintMenu(); }
  switch (ds.act){
    case 'close': return closeRoll();
    // Heroic Inspiration on or off: from a rules bubble (useBlock, §10); the roll card's chip follows (§7)
    case 'insptoggle': { S.insp = !S.insp; save(); paintVitals();
      const chip = $('#inspchip'); if (chip) { chip.className = 'chip '+(S.insp?'brass':'ghost'); chip.textContent = S.insp?'{{plain:sheet.messages.haveIt}}':'{{plain:sheet.messages.noneYet}}'; }
      return paintUse(); }
    // Second Wind: heal 1d10 + fighter level, one use
    case 'secondwind': {
      if (S.sw >= D.secondWind.max) return showRoll('<div class="head"><span class="title">Second Wind</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="bd">{{sheet.messages.noUsesLeftA}}</div>');
      if (healBusy) return; S.sw++; save(); paintRes(); paintUse(); healBusy = true;
      return withRoll({ dice: [{n:1, s:10}], mod: D.fighter, label: 'Second Wind', kind: 'heal' }, null, res => { healBusy = false; const v = res.vals[0][0] + D.fighter;
        fx('wind', () => { const g = healMe(v); showRoll('<span hidden data-heal></span><div class="head"><span class="title">Second Wind</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="nums"><span class="n">'+healNote(v, g)+'</span></div><div class="bd">1d10 '+(v-D.fighter)+' '+sgn(D.fighter)+srMark(res.srv)+'</div>') || autoCloseRoll(); }, [{s:10, v:v-D.fighter}]); });
    }
    // on/off resources (Rage…): switching on spends a use and shows its note; switching off just ends it
    case 'reson': { const rr = resBy(ds.k); if (!rr || S[rr.key] >= rr.max) return; S[rr.key]++; S.active = Object.assign({}, S.active, {[rr.key]: true});
      const msg = rr.toggle.start ? rr.toggle.start() : ''; save(); paintRes(); paintUse(); paintCombat(); paintSpells();
      // a module's offer on this card (Rage → 🌀 Wild Surge, §8c): a button, never forced
      const of = rr.toggle.offer, offer = of ? optRow('', [[ob(of.act, esc(of.label)), of.note], ownOpt(of.act)]) : '';
      return flowShow('<div class="head"><span class="title">'+esc(rr.toggle.onChip)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="bd">'+rr.toggle.onDesc+(msg ? '<p>'+msg+'</p>' : '')+'</div>'+offer+'<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>'); }
    // (a toggle's end() may change more and return a note, shown on a card: a 2014 Frenzy's exhaustion, src/classes.js)
    // (a state with no off button, a 2014 Frenzy, can't be ended on its own: it ends with its rage)
    case 'resoff': { const rr = resBy(ds.k); if (!rr && !MODS.some(m => m.actives && (m.actives(D) || []).some(x => x && x.key === ds.k && x.off))) return;
      const a = Object.assign({}, S.active); delete a[ds.k]; S.active = a;
      const msg = rr && rr.toggle && rr.toggle.end ? rr.toggle.end() : ''; save(); if (el.closest('#dock')) closeRoll(); paintRes(); paintCombat(); paintSpells();
      if (msg) { paintVitals(); showRoll('<div class="head"><span class="title">'+esc(rr.name)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="bd">'+msg+'</div><div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>'); }
      return; }
    // an on/off state with no uses, switched on from the attack setup (💢 Go reckless): the setup redraws with
    // Advantage suggested, focus on it, and screen readers hear the price
    case 'activeon': { if (!MODS.some(m => m.actives && (m.actives(D) || []).some(x => x && x.key === ds.k))) return;
      S.active = Object.assign({}, S.active, {[ds.k]: true}); save(); paintCombat();
      if (ds.w) { attackSetup(ds.w, true); const b = document.querySelector('#dock .atkopt.adv'); if (b) b.focus({ preventScroll: true }); }
      const a = MODS.flatMap(m => m.actives ? m.actives(D) || [] : []).find(x => x && x.key === ds.k);
      return say(a ? a.chip+'. '+a.desc.replace(/<[^>]+>/g, '') : ''); }
    // class flows (§8c): Wild Magic Surge check and its d100, Bardic Inspiration rolled for an ally
    // (data-manual: from the Tides of Chaos tracker's card)
    case 'surge': return surgeFlow(false, ds.manual === '1');
    case 'surged100': return surgeD100();
    // Path of Wild Magic: the Wild Surge d8 (the rage card, the tracker's card) and Unstable Backlash's card (the strip)
    case 'wildsurge': return wildSurgeFlow(false, ds.why);
    case 'wildready': return wildReady(ds.why);
    // "✍️ I rolled physical dice" on a surge step: the same step with the die's number typed in (§8c, §6c)
    case 'ownroll': return ownStep(ds);
    // the correction "✍️ I rolled physical dice" on a roll card just made: type it, the app's number is undone (§23)
    case 'ownredo': return ownRedo();
    case 'biroll': return biRollFor();
    // Psi-Bolstered Knack still failed: the Psionic Energy die comes back (§7)
    case 'knackback': return knackBack();
    // a resource's quick button (Focus…): spend n uses, then heal, switch something on, restore, roll a heal or attack
    case 'resbtn': { const rr = resBy(ds.k), b = rr && rr.buttons && rr.buttons[+ds.i]; if (!b) return;
      if ((b.n||0) > rr.max - S[rr.key] || (b.when && !b.when()) || !effectReady(b) || (b.healRoll && healBusy)) return;   // (when: checked on the press too, Frenzy only while raging)
      if (b.choices || b.recover) return openEffect(rr, +ds.i);   // a sheet to pick from first: nothing is spent yet (§10)
      // a class flow of its own (Bardic Inspiration: give one, §8c): spend the use, then open it
      if (b.flow && CLASS_FLOWS[b.flow]) { S[rr.key] += (b.n||0); save(); paintRes(); paintUse(); return CLASS_FLOWS[b.flow](b, rr); }
      S[rr.key] += (b.n||0); let healed = null; if (b.heal) healed = healMe(b.heal);
      const moved = b.gain || b.make ? applyEffect(b) : '';   // Sorcerous Restoration, Magical Cunning… (§10)
      if (b.activate) { S.active = Object.assign({}, S.active, {[b.activate]: true}); paintCombat(); }   // switch on a state (Sacred Weapon)
      save(); paintRes(); paintUse(); paintVitals();
      if (b.restore) { S[b.restore] = 0; save(); paintRes(); }   // Uncanny Metabolism: all Focus Points back
      if (b.healRoll) { const p = parseDice(b.healRoll), flat = +(String(b.healRoll).match(/[+-]\d+$/)||[0])[0];   // a rolled self-heal (its dice from the server, §23)
        healBusy = true;
        return withRoll({ dice: [{n: p.n, s: p.d}], mod: flat, label: b.title, kind: 'heal' }, null, res => { healBusy = false; const dice = res.vals[0], v = sum(dice) + flat;
          fx('heal', () => { const g = healMe(v); showRoll('<span hidden data-heal></span><div class="head"><span class="title">'+esc(b.title)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="nums"><span class="n">'+healNote(v, g)+'</span></div><div class="bd">'+p.n+'d'+p.d+' ['+dice.join(', ')+'] '+(flat ? sgn(flat) : '')+(b.note ? '<p>'+b.note+'</p>' : '')+srMark(res.srv)+'</div>') || autoCloseRoll(); }, asDice(dice, p.d)); }); }   // esc-ok: b.note is a module's HTML (src/classes.js header)
      if (b.attacks) { const w = findW(b.attacks.w); if (w) { const s1 = {w, mode:'norm', sneak:false, savage:true, label:b.title}; return startAttack(w, b.attacks.n > 1 ? {...s1, title:b.title, queue: Array.from({length:b.attacks.n-1}, () => s1), step:'{{rolls.attack.stepFirst total='+b.attacks.n+'}}', n:b.attacks.n} : s1); } }
      if (moved) { save(); paintRes(); paintUse(); }
      return showRoll('<div class="head"><span class="title">'+esc(b.title)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="bd">'+(b.note||'')+(healed != null ? ' <b>'+healNote(b.heal, healed)+'</b>' : '')+(moved ? '<p><b>'+moved+'</b></p>' : '')+'</div><div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>'); }   // esc-ok: b.note is a module's HTML (src/classes.js header)
    // the choices sheet and the slot-recovery picker of a resource button (§10)
    case 'reschoice': return pickChoice(ds.k, +ds.i, +ds.j);
    case 'recadj': return adjRecover(ds.l, +ds.d);
    case 'recdo': return doRecover();
    // attacks, damage, boosts and spells
    case 'rider': return toggleRider(ds.k, ds.kind || 'dmg');
    case 'ammo': AMMO[ds.w] = ds.n || ''; return attackSetup(ds.w, true);
    case 'spendres': { const rr = resBy(ds.k), n = +ds.n || 1; if (!rr || rr.max - S[rr.key] < n) return; S[rr.key] += n; save(); paintRes(); el.disabled = true; el.textContent = '{{plain:sheet.messages.spent}}'; return; }
    case 'useitem': return useItem(ds.item);
    case 'rolldmg': return cur && rollDamage(ds.v);
    case 'aimpick': case 'aimkeep': return aimPick(ds.act === 'aimpick');
    case 'aim': return aimAt(ds.id);   // map mode (#248): aim the open attack at one of the fight's enemies (§8)
    case 'savage': return savageReroll();
    case 'luck': return doLuck();
    case 'inspre': return doInsp();
    case 'nextatk': return nextAttack();
    case 'rollview': return rollView(ds.v);
    case 'boost': return addBoost(ds.k, +ds.s);
    case 'inspdmg': return inspDmg();
    case 'inspgain': return inspGain();
    case 'bardsel': return bardSel(+ds.s);
    // 💢 Go reckless (a Barbarian's Advantage card): Reckless Attack switches on for the turn, then the roll
    case 'atkmode': if (ds.reck === '1') { S.active = Object.assign({}, S.active, { reckless: true }); save(); paintCombat(); }
      return pickMode(ds.m, ds.w);
    case 'atkagain': return rollAgain(ds.m);   // "Roll again with advantage / disadvantage" on a hit card (§8)
    case 'chkagain': return checkAgain(ds.m);   // the same on a check or save card (§8, #51)
    case 'atkfirst': return attackFirstDie();   // the same on a hit card
    case 'chkfirst': return checkFirstDie();   // a feature's advantage / disadvantage doesn't apply this time (#189)
    case 'rollspeed': return setRollSpeed(ds.m);   // ☰ → Roll animations: slow / normal / quick (§6b, #51)
    case 'askadv': ui.askAdv = !ui.askAdv; saveUi(); paintMenu(); if (typeof settingSaved === 'function') settingSaved(ui.askAdv ? '{{plain:rolls.rolling.askAdvOn}}' : '{{plain:rolls.rolling.askAdvOff}}'); return;   // ☰ → Dice rolling
    case 'cast': return castSpell(ds.spell);
    case 'castat': return castAt(ds.spell, +ds.l, ds.k);
    case 'boardplace': return boardPlace(ds.spell, +ds.l || 0);   // 📍 Place on board (map mode phase 2, §8b)
    case 'turnalert': return setTurnAlert(ds.m);
    case 'condtm': return condTm(ds.c, +ds.d);   // a condition timer one round shorter or longer (§12b, #346)
    case 'ccroll': return ccRoll();
    case 'asroll': return asRoll();   // an area save's 🎲 Roll / ✍️ I rolled physical dice (§8b, #346)
    case 'aslater': return asNotNow();   // the concentration check's 🎲 Roll / ✍️ I rolled physical dice (§8b, #346)
    case 'ccskip': return ccSkip();   // ☰ → Your turn alerts: On / Off (§18, #346)
    case 'boardfx': return setBoardFx(ds.m);   // ☰ → Board effects: Animated / Still (§18)
    case 'featroll': return featRoll(ds.k);   // Breath Weapon, a custom action (§10)
    case 'concend': S.conc = null; concOpen = false; save(); return paintSpells();
    // concentration picker (Spells tab): tap a spell to hold it (tap it again to drop it); Change shows the list
    case 'concset': { const n = ds.k; if (RES.some(r => r.toggle && r.toggle.noSpells && S.active[r.key])) return;
      S.conc = S.conc === n ? null : n; concOpen = false; save(); return paintSpells(); }
    case 'concopen': concOpen = !concOpen; return paintSpells();
    case 'spfav': return toggleSpFav(ds.k);
    case 'gearfav': return toggleGearFav(ds.k);
    case 'ifxopt': case 'ifxon': case 'ifxform': case 'ifxadd': case 'ifxdel': case 'ifxshow': return ifxAct(ds.act, ds, el);   // item effects (§11, #627)
    case 'cbfav': return toggleCbFav(ds.k);
    case 'cbnew': return cbDialog();   // the player's own combos (§9b, #932; not for viewers: not in VIEW_OK)
    case 'cbedit': return /^my-/.test(ds.k) ? cbDialog(ds.k) : cbAutoDialog(ds.k);
    case 'trf': case 'trs': case 'trclr': { const key = ds.act === 'trf' ? 'trF' : 'trS', cur = (ui[key]||[]).slice();
      if (ds.act === 'trclr') { ui.trF = []; ui.trS = []; fbOpen = ''; } else { const i = cur.indexOf(ds.f); if (i < 0) cur.push(ds.f); else cur.splice(i, 1); ui[key] = cur; }
      saveUi(); const bar = el.closest('.fltbar');   // the bar alone is redrawn (open traits stay open), then focus goes back (#198)
      if (bar) { bar.outerHTML = trBar(trSrcs(), ui.trF || [], ui.trS || []); if (ds.act !== 'trclr') fbRefocus(ds.act, 'data-f', ds.f); }
      return filterTraits(); }
    case 'trall': { ui.trOpen = !ui.trOpen; saveUi(); document.querySelectorAll('[data-panel="traits"] .tr').forEach(t => { if (!t.hidden) t.open = ui.trOpen; }); el.textContent = ui.trOpen ? '{{plain:sheet.messages.foldAll}}' : '{{plain:sheet.messages.openAll}}'; return; }
    case 'spf': spToggle('spF', ds.f); paintSpells(); return fbRefocus('spf', 'data-f', ds.f);
    case 'spall': ui.spF = []; ui.spE = []; saveUi(); fbOpen = ''; return paintSpells();   // the filter bar's All (#198)
    case 'fbopen': return fbToggle(ds.g);
    // Grow tab (§11b): how many levels to look ahead (this device), ★ a pathway as the plan, a level's ASI-or-feat mark
    case 'grown': ui.growN = +ds.n; saveUi(); return paintGrow();
    case 'gstar': return growStar(ds.p);
    case 'gmark': return growMark(ds.k, ds.v);
    case 'spe': spToggle('spE', ds.e); paintSpells(); return fbRefocus('spe', 'data-e', ds.e);
    // healing from a roll card, checks, potions
    case 'healself': { const v = +ds.v || 0, g = healMe(v); el.disabled = true; el.innerHTML = '❤️ '+healNote(v, g); return; }
    case 'chkmode': return rollCheckMode(ds.l, +ds.b, ds.m);
    case 'drink': return useItem(ds.item || potionNames()[0]);
    // rests and Quick roll (§18)
    case 'rest': return openRest(ds.rest || (restMode ? null : 'choose'));
    case 'hdroll': return rollHitDie(ds.cls);
    case 'hdpip': { const h = D.hitDice.find(x => x.cls === ds.cls);
      if (h && ds.i != null) { const m = pipMask('hd:'+h.cls, h.total, S.hd[h.cls]||0); m[+ds.i] = ds.r === '1'; ui.pipMask['hd:'+h.cls] = m; saveUi(); }   // only the tapped die flips
      return ds.r === '1' ? spendHitDie(ds.cls) : unspendHitDie(ds.cls); }
    case 'restmode': if (ds.rest === 'short') restRestored = false; return openRest(ds.rest);
    case 'srrestore': return restoreShort(false);
    case 'finishshort': return finishShortRest();
    case 'finishlong': return finishLongRest();
    case 'restclose': return closeRest();
    case 'rollflow': return openRollBox();
    case 'rollboxclose': return closeRollBox();
    case 'qroll': return quickRoll(ds.l, +ds.b);
    case 'frdie': return freeDie(+ds.s);
    case 'units': return setUnits(ds.u);       // ☰ → Customise → Units (§3b)
    case 'pic': return picAct(ds);             // ☰ → Customise → Portrait (§18c)
    case 'tabbar': return setTabBar(ds.p);     // ☰ → Customise → Tabs: Top | Bottom (§15)
    case 'tipsreplay': return tipsReplay(+ds.n);   // ☰ → Help → Tips → a part (§99)
    case 'snd': return sndAct(ds);              // ☰ → Customise → Sounds (§6d)
    case 'coinuse': return toggleCoinUse(ds.c);   // the coins in use, this device's view of the purse (§19)
    case 'coinpick': return pickCoin(ds.c);   // the coin amount's own pick button (§19)
    case 'frmod': return freeMod(+ds.d);
    case 'frclear': return freeClear();
    case 'frgo': return freeRoll();
    case 'srshare': return srShare(!SR.share);
    case 'trtoggle': return trToggle();
    case 'srothers': ui.othersDice = ui.othersDice === false; saveUi(); return paintMenu();
    case 'srto': return srToSet(ds.to);
    case 'pethp': return petHp(ds.id, +ds.d);
    case 'pettemp': return petTemp(ds.id, +ds.d);
    case 'petmode': return petMode(ds.id, ds.m);
    case 'petroll': return petRoll(ds.id, ds.l, +ds.b);
    case 'petatk': { const c = petBy(ds.id), a = c && petAttacks(c.actions)[+ds.i]; return a && petRoll(ds.id, a.name, a.hit, +ds.i); }
    case 'petdmg': return petDamage(ds.id, +ds.i, ds.crit === '1');
    case 'srtjoin': return srTableJoin();
    case 'srtmake': return srTableMake();
    case 'srtleave': return srTableLeave(ds.t);
    case 'srtkick': return srTableKick(ds.t, ds.c);
    case 'srtcode': return srTableCode(ds.t);
    case 'srtdel': return srTableDel(ds.t);
    case 'srtcopy': return srTableCopy(ds.code, el);
    case 'srtmanage': srTab.open = srTab.open === ds.t ? '' : ds.t; srTab.sure = ''; return srTablesPaint();
    case 'qrfav': return toggleQrFav(ds.l);
    case 'maneuver': return useManeuver(ds.man);
    // HP drawer
    case 'hpedit': case 'hpmenu': return openDrawer('hp');
    case 'statsmenu': return openDrawer('stats');
    // the quick buttons get the same confirmation as Damage / Heal (Menno, 8 Nov): −5 floats "−5", +5 the HP gained
    case 'hpadj': { const n = +ds.n, was = S.hp; if (n < 0) hurt(-n); else S.hp = Math.min(D.hpMax, S.hp + n); save(); paintVitals();
      return hpFx(n < 0 ? 'dmg' : 'heal', n < 0 ? -n : S.hp - was, el); }
    case 'hpfull': { const was = S.hp; S.hp = D.hpMax; save(); paintVitals(); return hpFx('heal', S.hp - was, el); }
    case 'dspip': return dsPip(ds.k, +ds.i);
    // conditions (§12b)
    case 'condmenu': return openDrawer('cond');
    case 'condtog': return condToggle(ds.c);
    case 'condexh': return condExh(+ds.d);
    case 'condclose': return closeDrawer();
    case 'dsroll': return dsRoll();
    case 'dmg': case 'heal': case 'temp': {
      // whole hit points (2.7 → 2, rounding down like the rules); "1e3" is 1,000, not 1 (parseInt read it as 1)
      const n = Math.max(0, Math.floor(Number($('#hpamt').value)) || 0); if (!n) { $('#hpamt').focus(); return; } blurField();
      if (ds.act==='dmg') hurt(n);
      if (ds.act==='heal') S.hp = Math.min(D.hpMax, S.hp + n);
      if (ds.act==='temp') S.temp = Math.max(S.temp, n);
      $('#hpamt').value = ''; hpSum(''); save(); paintVitals(); hpRemember(n); return hpFx(ds.act, n);
    }
    case 'hproll': return hpRollOpen();   // 🎲 Roll by the Amount box: Quick roll's free roll in the drawer (§12)
    case 'hpfill': return hpFill(+ds.n);   // a recent amount under the box: fills it, doesn't apply it (§12)
    case 'hpclose': return closeHpMenu();
    // ☰ menu: sync, feedback, add to home screen, move, ordering, dice sets, theme
    case 'sync': case 'pull': return syncWindow();
    case 'syncwin': return syncWindow();
    case 'feedback': if (menuOpen) { menuOpen = false; paintMenu(); } return window.openFeedback && window.openFeedback('bug');
    case 'report': if (menuOpen) { menuOpen = false; paintMenu(); } return window.openFeedback && window.openFeedback('report', { ref: ds.ref, label: ds.label });   // (#934, §18 reportRow)
    case 'install': if (menuOpen) { menuOpen = false; paintMenu(); } return window.openInstall && window.openInstall();
    case 'menu': return toggleMenu();
    case 'fullscreen': if (menuOpen) { menuOpen = false; paintMenu(); } return toggleFullscreen();   // the header's full-screen button, or its ☰ line on phones (§12, §18)
    case 'jump': return openJump();
    case 'jumpto': return jumpTo(+ds.i);
    case 'jumpedit': jumpEdit = !jumpEdit; return openJump(true);
    case 'gripsw': { const on = !gripsOn(); try { localStorage.setItem('dt-grips', on ? '1' : '0'); } catch (_) {} document.documentElement.classList.toggle('grips', on); return openJump(true); }   // (#681)
    case 'secmove': return moveSec(+ds.i, +ds.d);
    case 'wmove': moveAtk(ds.k, +ds.d); if (jumpEdit) openJump(true); return;
    case 'diceset': return pickDiceSet(ds.k);
    case 'dsprev': return previewDiceSet(ds.k);
    case 'dsmake': return openDiceMaker();            // ☰ → Dice sets → Make your own (§18b)
    case 'dsmine': return openDiceMaker(ds.id);       // ✎ on one of this device's own sets
    case 'dsdel': return diceDelete(ds.id);           // 🗑 on one of them: asks twice (§18)
    case 'diceedit': diceEdit = !diceEdit; return paintMenu();
    case 'dsmove': return moveDiceSet(ds.k, +ds.d);
    case 'fav': return toggleFav(ds.k);
    case 'dsgmove': return moveDiceGroup(ds.g, +ds.d);
    case 'skinpick': return skinPick(ds.k);
    case 'skinmode': return skinMode(ds.m);
    case 'rollstyle': return setRollStyle(ds.m);   // ☰ → Rolling: Throw it yourself / My own dice (§6b)
    case 'diceask': closeDiceAsk(); if (!menuOpen) toggleMenu(); menuView = 'dice'; return paintMenu();
    case 'diceaskno': ui.diceAuto = false; saveUi(); return closeDiceAsk();
    case 'menuview': menuView = menuView === ds.v ? 'main' : ds.v; if (menuView !== 'dice') diceEdit = false; return paintMenu();
    // a private copy of a shared sheet: its banner's Recopy… and Delete copy (§13)
    case 'copyagain': return copyAgain();
    case 'copydelete': return copyDelete();
    case 'tabprev': return stepTab(-1);
    case 'tabnext': return stepTab(1);
    // the crest reloads the page, first saving any tracker change still waiting for its debounced db write
    case 'reload': {
      document.querySelectorAll('.crest').forEach(c => c.classList.add('spin'));
      const go = () => { try { location.reload(); } catch(e) { render(); } };
      if (DB && (remoteTimer || pushing)) pushPlay().then(go, go); else go();
      return;
    }
    // arrows (recover half the fired ones) and coins (§19)
    case 'recover': { const n = Math.floor((S.fired||0)/2); if (!n) return; S.spent = Object.assign({}, S.spent, {[ARROW_N]: ((S.spent||{})[ARROW_N]||0) - n}); S.fired = 0; save(); paintRes(); return paintAmmo(n>1 ? '{{plain:sheet.ammo.recoveredMany n='+n+'}}' : '{{plain:sheet.ammo.recoveredOne n='+n+'}}'); }
    case 'coingain': { const n = coinAmt(); if (!n) return; return gainCoins(coinKind, n); }
    case 'coinstep': { const d = +ds.d, k = ds.c; pickCoin(k); if (Math.abs(d) === 1) return quickCoin(k, d); return d > 0 ? gainCoins(k, d) : spendCoins(k, -d); }
    case 'coinspend': { const n = coinAmt(); if (!n) return; return spendCoins(coinKind, n); }
    case 'coinchange': { if (!coinNeed) return; const {k, n} = coinNeed; if (!makeChange(k, n)) return paintCoins('{{plain:sheet.messages.notEnoughMoney}}'); coinLog('{{sheet.messages.paidWithChange n='+n+' coin='+k+'}}'); coinNeed = null; save(); paintRes(); const i = $('#coin-amt'); if (i) i.value=''; return paintCoins('{{plain:sheet.messages.paidAndCountedOut n='+n+' coin='+k+'}}'); }
    case 'tipclose': { const t = tipFor; closeTip(); if (t && t.isConnected) t.focus({preventScroll:true}); return; }
    case 'rollinit': if (checkRoll && checkRoll.label === 'Initiative' && checkRoll.veil) return;   // (its roll is on its way: a double tap)
      closeTip(); closeDrawer(); return rollCheck('Initiative', D.initiative);
    case 'tabl': case 'tabr': { const nav = $('#tabs'); if (nav) nav.scrollBy({left: (ds.act==='tabr'?1:-1) * nav.clientWidth * 0.7, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); return; }
    // notes (§17)
    case 'addnote': return addNote();
    case 'sessstep': { pickedSession = Math.max(0, curSession() + (+ds.d)); sessTitle = null; return paintSession(); }   // − below 1: no number (18 Nov)
    case 'notescope': return setNoteScope(ds.k);
    case 'notekind': noteKind = ds.k; document.querySelectorAll('#notekinds button').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.k===noteKind))); return;
    case 'notefilter': noteFilter = ds.f; return paintNotes();
    case 'notedone': { const n = NOTES.find(x=>x.id===ds.id); if (n) notesStore.update(n.id, {done: !n.done}).catch(()=>noteMsg('{{plain:sheet.messages.couldnTUpdateThat}}')); return; }
    case 'noteedit': { const n = NOTES.find(x => x.id === ds.id); if (!n) return paintNotes();   // (deleted elsewhere, still drawn because an editor was open)
      editPark(); editing = ds.id; editDraft = null; editNote = n; paintNotes(); const t = $('#note-edit'); if (t) t.focus(); } return;
    case 'notecancel': editing = null; editDraft = null; paintNotes(); return editBack();
    case 'notesave': { if (!$('#note-edit')) return; const patch = editBoxes(), st = 'stitle' in patch; if (!patch.text) return;
      const was = NOTES.find(x => x.id === ds.id) || editNote, id = ds.id, k = noteScope;
      // the server said it was deleted (#1333): the words become a new note in the same log
      if (editDraft && editDraft.gone) { if (Date.now() - editAt < 500) return;
        editing = null; editDraft = null;
        notesStore.add(Object.assign({kind: was.kind, done: !!was.done, at: Date.now()}, patch)).catch(() => editRefused(k, was, Object.assign({id, gone: true, again: true}, patch)));
        return editBack(); }
      editing = null; editDraft = null;
      // refused (#611): the editor opens again with what was typed (its Save is the retry), once no other note is open
      notesStore.update(id, patch).catch(e => { const gone = !!e && e.status === 404; if (gone) NOTES = NOTES.filter(n => n.id !== id);
        editRefused(k, was, Object.assign({id, stitle: was.stitle, gone}, patch)); });
      // a changed title renames the whole session (Menno, 25 Nov: "Rename whole session"): every note of that numbered
      // session in this log that the player may edit gets it too, and the next note of the session starts with it
      if (st && was && patch.session && patch.stitle !== String(was.stitle || '')) {
        NOTES.filter(n => n.id !== ds.id && +n.session === patch.session && String(n.stitle || '') !== patch.stitle && !(noteScope === 'party' && n.mine === false))
          .forEach(n => notesStore.update(n.id, {stitle: patch.stitle}).catch(()=>noteMsg('{{plain:sheet.messages.couldnTSaveThat}}')));
        if (patch.session === curSession()) { sessTitle = null; paintSession(); } }
      paintNotes(); return editBack(); }
    case 'notedel': {
      const n = NOTES.find(x=>x.id===ds.id); const peek = n ? esc(n.text.slice(0,90))+(n.text.length>90?'…':'') : '';
      confirmBox('{{sheet.messages.deleteThisNote}}', (peek?'“'+peek+'”<br>':'')+'{{sheet.messages.thisCanTBe}}', '{{sheet.messages.delete}}').then(ok => { if (ok) notesStore.del(ds.id).catch(()=>noteMsg('{{plain:sheet.messages.couldnTDeleteThat}}')); });
      return;
    }
    // items added in the app, and the change list
    case 'additem': return openItemPicker();
    case 'foundloot': return openLoot();   // 💰 Found something? (quick loot, §11)
    // D&D Beyond's items: drop one, get one back, equip / unequip (the gear layer, §11). Drop and (un)equip ask first;
    // Get it back is the undo, so it doesn't.
    case 'geardrop': return gearAsk('drop', ds.k);
    case 'gearback': return gearBack(ds.k);
    case 'geareq': return gearAsk('eq', ds.k);
    // Attune / End attunement (asks first; with 3 attuned, which one to end: §11 gearAskAt). Not for viewers (VIEW_OK).
    case 'gearat': return gearAskAt(ds.k);
    // the Edit menu on a gear row (#800, §11): open or close it; Key items; Move up / Move down in the row's list
    case 'gearmenu': return gearMenuOpen(el);
    case 'gearkey': return toggleGearKey(ds.k);
    // gifts (#801, §11): Give… / Ask for it… from the Edit menu, and the cards' Accept, Give, Refuse and Take back
    case 'gift': return giftAct(ds.g, ds.id);
    case 'gearemo': return gearPickEmo(ds.k);   // (#802: a box with the emoji to pick from)
    case 'gearmove': { const row = el.closest('.item.gr'), gl = (row && row.closest('[data-gl]') || {}).dataset?.gl; if (gearMove(row, +ds.dir)) gearRepaint(ds.k, gl); return; }
    // (added items change only through addSet, §11: one entry each, merged item by item across devices)
    case 'itemeq': { const x = ADDED.find(a => a.inv.id === ds.id); if (!x) return;
      addSet({ [x.inv.id]: Object.assign({}, x, {inv: Object.assign({}, x.inv, {equipped: !x.inv.equipped})}) }); save(); addedChanged(); return; }
    case 'itemdel': {
      const x = ADDED.find(a => a.inv.id === ds.id); if (!x) return;
      confirmBox('{{sheet.messages.remove name='+esc(x.inv.name)+'}}', '{{sheet.messages.itComesOffThis}}', '{{sheet.messages.remove2}}').then(ok => { if (ok) { addSet({ [x.inv.id]: null }); save(); addedChanged(); } });
      return;
    }
    case 'clearchanges': {
      const n = changes().length;
      confirmBox('{{sheet.messages.clearTheChangeList}}', (n===1 ? '{{sheet.messages.clearOne n='+n+'}}' : '{{sheet.messages.clearMany n='+n+'}}'), '{{sheet.messages.clearList}}').then(ok => { if (ok) { S.base = snapshotBase(); S.baseAt = Date.now();
        // (only the entries this device has: one another device added offline stays on the list)
        const ch = {}; ADDED.forEach(x => { if (!x.entered) ch[x.inv.id] = Object.assign({}, x, { entered: true }); }); addSet(ch); ADDED = addRows(S.addm); save(); paintRes(); } });
      return;
    }
    case 'checkddb': {   // Notes → change list: read D&D Beyond now and compare with it (syncLive §21)
      if (!window.SHEET.read || el.disabled) return;
      el.disabled = true; el.textContent = '{{plain:sheet.changes.checking}}';
      const fail = () => { el.disabled = false; el.textContent = '{{plain:sheet.changes.checkFailed}}'; setTimeout(() => { el.textContent = '{{plain:sheet.changes.checkDndBeyond}}'; }, 2500); };
      window.SHEET.read().then(raw => { const L = syncLive(raw); if (!L) return fail(); LIVE = L; paintChanges(); }, fail);
      return;
    }
    case 'copychanges': {
      const text = changesText();
      const done = () => { el.textContent = '{{plain:sheet.messages.copied}}'; setTimeout(()=>{ el.textContent = '{{plain:sheet.messages.copy}}'; }, 1500); };
      try { navigator.clipboard.writeText(text).then(done, () => { el.textContent = '{{plain:sheet.messages.copyBlocked}}'; }); } catch(e){ el.textContent = '{{plain:sheet.messages.copyBlocked}}'; }
      return;
    }
  }
});
// ── Hover tooltips (desktop) ───────────────────────────────────────────────────────────────────────────────
// Desktop: hovering a .hovertip term (spell tag icons, 🧠 Concentration) opens its tooltip after 250 ms; it closes when
// the mouse leaves both the word and the bubble. A click still pins it, as on phones.
(() => {
  let timer = null, hoverEl = null;
  const fine = () => matchMedia('(hover:hover) and (pointer:fine)').matches;
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('.hovertip'); if (!el || !fine() || tipFor === el) return;
    clearTimeout(timer); timer = setTimeout(() => { if (tipFor !== el) { toggleTip(el); hoverEl = el; } }, 250);
  });
  document.addEventListener('mouseout', e => {
    const to = e.relatedTarget, el = e.target.closest && e.target.closest('.hovertip, #bubble'); if (!el) return;
    if (to && to.closest && (to.closest('#bubble') || (hoverEl && to.closest('.hovertip') === hoverEl))) return;
    clearTimeout(timer);
    if (hoverEl && tipFor === hoverEl) { closeTip(); } hoverEl = null;
  });
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.hovertip')) { clearTimeout(timer); hoverEl = null; } }, true);   // a click pins the bubble
})();

// ── Background dice: still while the page scrolls ─────────────────────────────────────────────────────────
// The faint dice behind a web sheet (.sheetdice, web/sheet.css) tumble in CSS. While they run, every frame the page
// draws costs the browser a restyle of all 32 of them, and while scrolling that was most of the work (job #54, 11
// Nov: about 2 ms a frame on a 4× slowed phone). Menno's call: they pause while a finger (or wheel) scrolls the page or
// a drawer, and carry on 400 ms after it stops. The class is set on the dice layer itself, so nothing else restyles.
// They also stay still while a roll card is open (#76, 11 Nov): the card covers the lower half of the screen, and
// with them running every frame of its own motion (the Inspiration & Blessings box, a reroll) restyled them too;
// showRoll and closeRoll (§4) call window.bgStill() whenever they show or hide the dock.
(() => { const bg = document.querySelector('.bgdice.sheetdice'); if (!bg) return; let t = 0;
  const card = () => { const dk = document.getElementById('dock'); return !!(dk && !dk.hidden); };
  const set = () => bg.classList.toggle('still', !!t || card());
  const go = () => { t = 0; set(); };
  addEventListener('scroll', () => { if (t) clearTimeout(t); t = setTimeout(go, 400); set(); }, { passive: true, capture: true });
  window.bgStill = set;
})();
