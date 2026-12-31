/* ============================================================================
   §8b SPELLS — the Spells tab: casting numbers, slots, the spell list, and casting through the roll flow
   Defines: SPELL_W (spell attacks as weapons, read by findW in §8), spell dice helpers (spellDice, spellCount,
   spellGroups, diceTxt), concBox, spellsPanel / paintSpells, spellTip (the spell glossary bubble, §16), the
   filters and search, itemCharge / itemCasts (a magic item's spells cast with its charges), castSpell / castAt /
   spellEffect, and map mode's "Place on board" (spellAreas, boardPlaceable, placeRow, boardPlace; phase 2, #257).
   Relies on: DATA, D, RES, resBy, SPELL, spellBy, spellItem, itemSpellOn, spellReady, canRitual, bookRitual, spellStats, ORD (§2), S, ui (§3), §4 dice and dock, §5 fx and
   icons, §8 attackGo / afterSheet. At run time: pipsHtml, classEmo (§10), linkify, decorate, closeTip (§16),
   autoCloseRoll (§18c). Spell filter picks, the search text and favourites live in ui (this device).
   ============================================================================ */
// ── Spell numbers and dice ─────────────────────────────────────────────────────────────────────────────────
const SPELL_W = {};   // spell attacks, set up as weapons for the hit → damage flow (filled by castAt)
// Dice for one damage / healing group g of spell sp, cast at slot level lvl → {n, d, flat}. Cantrips scale with
// the character level (the last step reached), other spells add their upcast dice per slot level above their own.
function spellDice(g, sp, lvl){
  if (!g || !g.dice) return null;
  const p = parseDice(g.dice), flat = +((String(g.dice).match(/[+-]\d+$/)||[0])[0]);
  let n = p.n, d = p.d;
  if (sp.scale === 'characterlevel') { const step = (g.up||[]).filter(([l]) => l <= D.totalLevel).pop(); if (step) { const q = parseDice(step[1]); n = q.n; d = q.d || d; } }
  else if ((g.up||[]).length && lvl > sp.level) { const q = parseDice(g.up[0][1]); n += q.n * Math.floor((lvl - sp.level) / (g.up[0][0] || 1)); }
  return {n, d, flat};
}
// {n, d, flat} → "2d8+3"
const diceTxt = x => x ? x.n+'d'+x.d+(x.flat ? sgn(x.flat) : '') : '';
// How many beams / darts / rays a spell makes at this level. Magic Missile and Scorching Ray start at 3 (by name);
// extra ones come from D&D Beyond's "extra" steps (character level for cantrips, slot level otherwise).
function spellCount(sp, lvl){
  const base = ({'Magic Missile':3, 'Scorching Ray':3})[sp.name] || 1, ex = sp.extra || [];
  if (!ex.length) return base;
  if (sp.scale === 'characterlevel') return base + Math.max(0, ...ex.filter(([l]) => l <= D.totalLevel).map(([,v]) => v));
  return base + (lvl > sp.level ? (ex[0][1]||1) * Math.floor((lvl - sp.level) / (ex[0][0] || 1)) : 0);
}
// what one of a spell's multiple attacks is called (beam, ray, dart)
const spellWord = sp => ((sp.extra||[])[0]||[])[2] || 'beam';
// one line about a spell: casting time · range · area · duration (an instant duration is left out)
function spellMeta(sp){
  const rng = sp.origin==='Touch' ? 'Touch' : sp.origin==='Self' && !sp.range ? 'Self' : sp.range ? ftToM(sp.range)+' m' : sp.origin||'';
  const aoe = sp.aoe ? sp.aoe[0]+' '+ftToM(sp.aoe[1])+' m' : '';
  return [sp.castTime, rng, aoe, sp.duration && !/^Instant/.test(sp.duration) ? sp.duration.replace(/Minute/,'min').replace(/Hour/,'h') : ''].filter(Boolean).join(', ');
}
// a spell's roll line for the spell list: to hit (× beams), save DC, and damage or healing at its base level (HTML)
function spellRollLine(sp){
  const st = spellStats(sp), out = [];
  if (sp.attack) out.push('{{spells.tab.toHitD20}} '+sgn(st.atk)+(spellCount(sp, sp.level) > 1 ? ' × '+spellCount(sp, sp.level) : ''));
  if (sp.save) out.push('{{spells.tab.dcSave dc='+st.dc+' ability='+ABIL[sp.save-1].toUpperCase()+'}}');
  const groups = spellGroups(sp, sp.level);
  if (groups.length) out.push(groups.map(g => (/ \/ /.test(g.type) ? '<span>' : '<span class="spdt">')+diceTxt(g.x)+(g.mod ? sgn(g.mod) : '')+' '+(g.heal ? '💚' : g.type.split(' / ').map(t => dmgIcon(t)).join(''))+' '+esc(g.type||'')+(groups[0].heal && g === groups[groups.length-1] ? ' healing' : '')+'</span>').join(' + '));
  return out.join(', ');
}
// The dice groups a spell rolls at slot level lvl: [{x: {n, d, flat}, mod, type, heal}]. Each damage part is a group
// (Flame Strike: fire + radiant); a choice of types is one group (Chromatic Orb: "Acid / Cold / …", #392); healing adds the casting modifier if the
// spell says so. Save spells with several beams roll them all together; attack spells roll per beam. Agonizing
// Blast adds the casting modifier to Eldritch Blast. Empowered Evocation (School of Evocation, Wizard 10, both
// editions; D.empEvo from the Wizard module) adds INT to ONE damage roll of a Wizard evocation spell: here when the
// spell makes one damage roll (Fireball, Magic Missile's darts together, Fire Bolt); a spell attack with several rays
// (Scorching Ray) gets it as a once-per-cast rider instead (src/classes.js Wizard). #167: it wasn't added at all.
const empEvo = sp => !!D.empEvo && sp.school === 'Evocation' && (sp.from === 'Wizard' || (sp.alsoFrom||[]).includes('Wizard'));
function spellGroups(sp, lvl){
  const st = spellStats(sp), times = sp.attack ? 1 : spellCount(sp, lvl);
  if (sp.heal) { const x = spellDice(sp.heal, sp, lvl); return x ? [{x, mod: sp.heal.mod ? st.mod : 0, type:'', heal:true}] : []; }
  const ds = sp.dmg || [];
  if (!ds.length) return [];
  const parts = dmgParts(sp, ds);
  const agon = sp.name === 'Eldritch Blast' && (DATA.classOpts || (DATA.maneuvers||[]).map(m => m.name)).some(n => /^Agonizing Blast/.test(n)) ? st.mod : 0;
  const evo = empEvo(sp) && !(sp.attack && spellCount(sp, lvl) > 1) ? D.mod.int : 0;
  return parts.map((g, i) => { const x = spellDice(g, sp, lvl); if (x && times > 1) { x.n *= times; x.flat *= times; }
    return {x, mod: i === 0 ? agon + evo : 0, type: g.type}; }).filter(g => g.x && (g.x.n || g.x.flat || g.mod));   // (True Strike below level 5: no dice of its own yet, #1261)
}
// A spell's damage parts as rolls (#392: Flame Strike's 4d6 fire + 4d6 radiant rolled 4d6 once). A part compact()
// marked as a choice (ch: D&D Beyond's "Choose …") is one roll naming its types. Parts with the same dice and no
// such mark are a sum when the spell's text names those dice once per part ("4d6 fire damage and 4d6 radiant damage"),
// and a choice of types otherwise (an older sheet's Chromatic Orb, "3d8 damage of the chosen type"): one roll then.
function dmgParts(sp, ds){
  const txt = String(sp.text || ''), seen = new Set(), out = [];
  const times = dice => (txt.match(new RegExp('\\b' + String(dice).replace(/[+]/g, '\\+') + '\\b', 'gi')) || []).length;
  ds.forEach(g => {
    if (g.ch) { out.push(g); return; }
    if (seen.has(g.dice)) return;
    const same = ds.filter(z => !z.ch && z.dice === g.dice);
    if (same.length > 1 && times(g.dice) < same.length) { seen.add(g.dice); out.push({ ...g, type: same.map(z => z.type).join(' / ') }); }
    else out.push(g);
  });
  return out;
}
// ── Concentration ──────────────────────────────────────────────────────────────────────────────────────────
let concOpen = false;   // the fold-out list of concentration spells is open
// War Caster (feat, both editions): advantage on the CON saves that keep concentration (the banner's save, §20)
const warCaster = () => (DATA.feats || []).some(f => f && f.name === 'War Caster');
// Concentration on the Spells tab (sp = the prepared spells). Concentrating: a banner with the spell, how long it
// lasts, a CON save button for when you take damage, End and Change. Not concentrating is no box, only
// the button in the card's title line (concHead), so your spells start sooner (#1216); it (or Change) opens your
// concentration spells as cards in a fold-out list, for a spell cast earlier or tracked at the table; casting one
// sets it too. Rage (or anything with noSpells) locks it. S.conc holds the spell's name.
function concBox(sp){
  const list = sp.filter(x => x.conc), lock = RES.find(r => r.toggle && r.toggle.noSpells && S.active[r.key]);
  if (!list.length && !S.conc) return '';
  const cur = S.conc ? spellBy(S.conc) : null, con = D.saves.find(x => x.a === 'con');
  const dur = x => x && x.duration && !/^Instant/.test(x.duration) ? '{{spells.concentration.upTo}} '+esc(x.duration.toLowerCase().replace(/^(\d+) (minute|hour|day|round)s?$/, (_, n, u) => n+' '+u+(+n > 1 ? 's' : ''))) : '';
  const opt = x => '<button class="concopt'+(S.conc === x.name ? ' on' : '')+'" data-act="concset" data-k="'+esc(x.name)+'" aria-pressed="'+(S.conc === x.name)+'"'+(lock ? ' disabled' : '')+'>'
    + '<span class="cic" aria-hidden="true">'+spellIcon(x)+'</span><span class="ctx"><b>'+esc(x.name)+'</b><span class="small muted">'+[x.level ? '{{spells.concentration.level level='+ORD(x.level)+'}}' : '{{spells.concentration.cantrip}}', dur(x), x.from && !/^(class|race|feat|item|background)$/.test(x.from) ? esc(x.from) : ''].filter(Boolean).join(', ')+'</span></span>'
    + (S.conc === x.name ? '<span class="cchk" aria-hidden="true">✓</span>' : '')+'</button>';
  const picker = '<div class="concopts">'+list.map(opt).join('')+'</div>';
  // the list folds away; this button opens and closes it (▾ / ▴)
  const toggle = label => list.length ? '<button class="btn small concopen'+(concOpen ? ' open' : '')+'" data-act="concopen" aria-expanded="'+concOpen+'">'+(concOpen ? '{{spells.concentration.close}}' : label)+' <span class="cchev" aria-hidden="true">▾</span></button>' : '';
  if (S.conc) return '<div class="concbox on">'
    + '<div class="concnow"><span class="cbrain" aria-hidden="true">🧠</span><div class="ctx"><span class="eyebrow">{{spells.concentration.concentratingOn}}</span><b class="cname">'+esc(S.conc)+'</b>'
    + '<span class="small muted">'+[dur(cur), '{{spells.concentration.aConSaveWhen}}'].filter(Boolean).join(', ')+'</span></div></div>'
    + '<div class="concact">'+toggle('{{spells.concentration.change}}')+'<span class="concr">'
    + '<button class="btn small primary" data-save="con" data-conc="1">{{spells.concentration.conSave bonus='+sgn(con.bonus)+'}}</button><button class="btn small" data-act="concend">{{spells.concentration.end}}</button></span></div>'
    + (concOpen ? picker : '')+'</div>';
  if (lock) return '<p class="concbox lock small muted">{{spells.concentration.isOnNoConcentration name='+esc(lock.name)+'}}</p>';
  return concOpen ? '<div class="concbox"><p class="small muted">{{spells.concentration.castingASpellSets}}</p>'+picker+'</div>' : '';
}
// The right end of the Spellcasting title line: "Not concentrating ▾", which opens the spells to pick; while concentrating (or
// raging, or without a spell to concentrate on) the word itself, for its explanation.
const concHead = sp => S.conc || !sp.some(x => x.conc) || RES.some(r => r.toggle && r.toggle.noSpells && S.active[r.key])
  ? '<button type="button" class="term hovertip" data-term="Concentration">{{spells.tab.concentration}}</button>'
  : '<button type="button" class="btn small concopen off'+(concOpen ? ' open' : '')+'" data-act="concopen" aria-expanded="'+concOpen+'">{{spells.concentration.notConcentrating}} <span class="cchev" aria-hidden="true">▾</span></button>';
// ── The concentration check (#346, map mode extras) ──
// Damage to a caster who's concentrating and still above 0 HP asks for the Constitution save, DC half the damage
// (rounded down), 10 at least, 30 at most. S.cc keeps the open checks [{dc, sp, at}] (newest last, at most 4); the
// same rule adds them on the server (server/pb_hooks/board_utils.js ccAdd: the DM's damage from the board) and on the
// player's own board (web/board.js), so this sheet asks wherever the damage came from: a card at the bottom with
// 🎲 Roll, ✍️ I rolled physical dice (typed dice) and Skip. The roll is the banner's CON save (War Caster and Eldritch Mind give
// advantage, §20) with the DC on the card; its total keeps or ends the spell (ccApply, from the state before the roll,
// so a reroll or Bless changes the outcome instead of counting twice). An entry for a spell no longer held is dropped.
function ccAdd(n){
  if (!S.conc || !(n > 0)) return;
  S.cc = (Array.isArray(S.cc) ? S.cc : []).filter(x => x && x.sp === S.conc).concat([{ dc: Math.min(30, Math.max(10, Math.floor(n / 2))), sp: S.conc, at: Date.now() }]).slice(-4);
}
// the first open check for the spell held now, or null
const ccNext = () => !VIEW && S && S.conc && Array.isArray(S.cc) ? S.cc.find(x => x && x.sp === S.conc && Number.isInteger(x.dc)) || null : null;
// takes that check off (answered or skipped); entries for other spells go with it
function ccDone(at){ S.cc = (Array.isArray(S.cc) ? S.cc : []).filter(x => x && x.sp === S.conc && x.at !== at); }
// #322 + #346: the body says when an ask card (.ccask: the concentration check or an area save) is up, so the Verify to join card steps aside (src/app.css)
const askFlag = () => document.body.classList.toggle('askopen', !!document.querySelector('.ccask'));
// The card: shown while a check is open and no roll card is answering it
function ccPaint(){
  if (typeof asPaint === 'function') setTimeout(asPaint, 0);   // the area save's card waits behind this one (#346)
  const k = ccNext(), dk = $('#dock'), busy = !!(k && checkRoll && checkRoll.cc && checkRoll.cc.at === k.at && dk && !dk.hidden);
  let el = document.getElementById('ccask');
  if (!k || busy) { if (el) el.remove(); askFlag(); return; }
  const key = k.sp + '|' + k.at + '|' + k.dc;
  if (el && el.dataset.k === key) return;
  const con = D.saves.find(x => x.a === 'con'), fresh = !el;
  if (!el) { el = document.createElement('div'); el.id = 'ccask'; el.className = 'ccask pre'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', '{{attr:board.extras.ccTitle}}'); document.body.appendChild(el); askFlag(); }
  el.dataset.k = key;
  el.innerHTML = '<div class="cchead"><span class="emo" aria-hidden="true">🧠</span><b>{{board.extras.ccTitle}}</b></div>'
    + '<p class="small">{{board.extras.ccBody spell='+esc(k.sp)+' dc='+k.dc+'}}</p>'
    + '<div class="ccbtns"><button type="button" class="btn small" data-act="ccskip">{{board.extras.ccSkip}}</button><span class="ccr">'
    + mineBtn('data-act="ccroll"', '{{plain:board.extras.ccSave dc='+k.dc+'}}')
    + '<button type="button" class="btn small primary" data-act="ccroll">🎲 {{board.extras.ccRoll bonus='+sgn(con ? con.bonus : 0)+'}}</button></span></div>';
  if (fresh) requestAnimationFrame(() => el.classList.remove('pre'));
  say('{{plain:board.extras.ccSay spell='+k.sp+' dc='+k.dc+'}}');
}
// 🎲 Roll / ✍️ I rolled physical dice: the CON save on the roll card, with the DC
function ccRoll(){
  const k = ccNext(); if (!k) return;
  const s = D.saves.find(x => x.a === 'con'); if (!s) return;
  const adv = warCaster() || concEdge(), ch = condHint(...condKindOf(s.name+' save')), ce = !warCaster() && concEdge();
  const why = adv ? '<div class="condnote"><span>'+(ce ? esc('✨ '+(ce.who || '{{plain:sheet.cond.aFeature}}')+': {{plain:sheet.cond.advantage}}') : '{{spells.concentration.warCasterAdv}}')+'</span></div>'
    + ch.html.replace(/<span>💡[^<]*[Cc]oncentration[^<]*<\/span>/, '').replace('<div class="condnote"></div>', '') : ch.html;
  rollCheckMode(s.name+' save', s.bonus, adv ? (ch.mode === 'dis' ? 'norm' : 'adv') : (ch.mode || 'norm'), { why, edge: !adv && ch.edge, cc: { dc: k.dc, sp: k.sp, at: k.at } });
  ccPaint();
}
// Skip: the check is dropped and the spell stays (the table decided otherwise)
function ccSkip(){ const k = ccNext(); if (!k) return; ccDone(k.at); save(); ccPaint(); }
// The outcome on the roll card k (k.cc): kept or ended, from the state before this roll. Returns true when kept.
function ccApply(k){
  const total = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0), kept = total >= k.cc.dc;
  // (only the spell this check was about: a spell ended or started elsewhere since the roll stays as it is; review)
  const ours = S.conc === k.ccBefore || S.conc === null, conc = !ours ? S.conc : kept ? k.ccBefore : null;
  const cc = (Array.isArray(S.cc) ? S.cc : []).filter(x => x && x.at !== k.cc.at && x.sp === conc);
  if (S.conc !== conc || JSON.stringify(cc) !== JSON.stringify(S.cc || [])) { S.conc = conc; S.cc = cc; save(); try { paintSpells(); } catch (_) {} }
  return kept;
}
// the result line under the check card's total
function ccResult(k){
  const kept = ccApply(k);
  return '<div class="dthres '+(kept ? 'ok' : 'fail')+'">'+(kept ? '{{board.extras.ccKept dc='+k.cc.dc+' spell='+esc(k.cc.sp)+'}}' : '{{board.extras.ccLost dc='+k.cc.dc+' spell='+esc(k.cc.sp)+'}}')+'</div>';
}
// ── Area saves in one go (#346, map mode extras) ──
// The board's "Ask for saves" on a spell area (server/pb_hooks/board_hooks.js saves) puts a prompt in the tracker of
// every character inside: S.ask {id, t: the table, sp: the spell, ab, dc, half, at}. This sheet shows it as a card like
// the concentration check's (🎲 Roll, ✍️ I rolled physical dice, Not now) and sends the save's total back (SHEET.saves, op
// answer); a reroll or a boost on the roll card sends the new total. The server takes the prompt off once answered or
// when the asker ends the saves. The DM's board shows everyone's results and applies the damage.
const AS_AB = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
let asLater = '';   // "Not now": that ask's id stays hidden on this page until a new one comes
const asNext = () => !VIEW && S && S.ask && typeof S.ask === 'object' && S.ask.id && S.ask.id !== asLater && window.SHEET.saves ? S.ask : null;
function asPaint(){
  const k = asNext(), dk = $('#dock'), busy = !!(k && checkRoll && checkRoll.as && checkRoll.as.id === k.id && dk && !dk.hidden);
  let el = document.getElementById('asask');
  if (!k || busy || document.getElementById('ccask')) { if (el) el.remove(); askFlag(); return; }
  if (el && el.dataset.k === k.id) return;
  const s = D.saves.find(x => x.a === k.ab), fresh = !el;
  if (!el) { el = document.createElement('div'); el.id = 'asask'; el.className = 'ccask pre'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', '{{attr:board.extras.asTitle}}'); document.body.appendChild(el); askFlag(); }
  el.dataset.k = k.id;
  el.innerHTML = '<div class="cchead"><span class="emo" aria-hidden="true">🛡️</span><b>{{board.extras.asTitle}}</b></div>'
    + '<p class="small">{{board.extras.asBody spell='+esc(k.sp)+' ability='+esc(AS_AB[k.ab] || k.ab)+' dc='+k.dc+'}}'+(k.half ? ' {{board.extras.asHalf}}' : '')+'</p>'
    + '<div class="ccbtns"><button type="button" class="btn small" data-act="aslater">{{board.extras.asLater}}</button><span class="ccr">'
    + mineBtn('data-act="asroll"', '{{plain:board.extras.asTitle}}')
    + '<button type="button" class="btn small primary" data-act="asroll">🎲 {{board.extras.ccRoll bonus='+sgn(s ? s.bonus : 0)+'}}</button></span></div>';
  if (fresh) requestAnimationFrame(() => el.classList.remove('pre'));
  say('{{plain:board.extras.asSay spell='+k.sp+' ability='+(AS_AB[k.ab] || k.ab)+' dc='+k.dc+'}}');
}
function asRoll(){
  const k = asNext(); if (!k) return;
  const s = D.saves.find(x => x.a === k.ab); if (!s) return;
  const ch = condHint(...condKindOf(s.name+' save'));
  rollCheckMode(s.name+' save', s.bonus, ch.mode || 'norm', { why: ch.html, edge: ch.edge, as: { id: k.id, t: k.t, dc: k.dc, half: !!k.half, sp: k.sp } });
  asPaint();
}
function asNotNow(){ const k = asNext(); if (k) asLater = k.id; asPaint(); }
// the roll card's total goes to the board (again when it changes); the prompt comes off this tracker
function asAnswer(k){
  const total = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0);
  if (k.asSent === total) return; k.asSent = total;
  // the prompt comes off only once the board has the total (offline: it stays, and asks again; review)
  window.SHEET.saves({ table: k.as.t, op: 'answer', ask: k.as.id, total }).then(() => { if (S.ask && S.ask.id === k.as.id) { S.ask = null; save(); asPaint(); } },
    e => { k.asSent = null; if (e && e.status === 400 && S.ask && S.ask.id === k.as.id) { S.ask = null; save(); asPaint(); } });   // (400: those saves are over)
}
function asResult(k){
  asAnswer(k);
  const total = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0), ok = total >= k.as.dc;
  return '<div class="dthres '+(ok ? 'ok' : 'fail')+'">'+(ok ? (k.as.half ? '{{board.extras.asOkHalf dc='+k.as.dc+'}}' : '{{board.extras.asOk dc='+k.as.dc+'}}') : '{{board.extras.asFail dc='+k.as.dc+'}}')+'</div>';
}

// ── Spells tab ─────────────────────────────────────────────────────────────────────────────────────────────
// The Spell slots card (one row per slot level and Pact Magic, as pips). Its own function so a cast can repaint just
// this card (paintSpells), not the whole tab.
// a spell's free casts (from a feat or species): the label and its pips
const freePips = free => '<span class="small">{{spells.tab.freeCast}}</span>'+pipsHtml(free.max, S[free.key], free.key);
function slotCardHtml(){
  const slots = RES.filter(r => r.spell && !r.freeOf);
  // two columns: 1st–4th level on the left, 5th–9th and Pact Magic on the right (each fills in as you level)
  const slotRow = r => '<div class="resrow"><div><b>'+(r.key==='pact' ? '{{spells.tab.pactMagic}}' : ORD(r.slotLevel)+'<span class="lvw"> level</span>')+'</b>'+(r.chip ? ' <span class="chip brass">'+esc(r.chip)+'</span>' : '')+(r.key==='pact' ? '<div class="small muted">{{spells.tab.backOnAShort}}</div>' : '')+'</div><div class="rctl">'+pipsHtml(r.max, S[r.key], r.key)+'</div></div>';
  const lo = slots.filter(r => r.key!=='pact' && r.slotLevel <= 4), hi = slots.filter(r => r.key==='pact' || r.slotLevel > 4);
  return slots.length ? '<section class="card" id="spslots"><h2><span class="emo" aria-hidden="true">🔮</span>{{spells.tab.spellSlots}}</h2><div class="res slotcols'+(lo.length && hi.length ? ' two' : '')+'">'
    + (lo.length ? '<div class="slotcol">'+lo.map(slotRow).join('')+'</div>' : '') + (hi.length ? '<div class="slotcol">'+hi.map(slotRow).join('')+'</div>' : '') + '</div></section>' : '';
}
// Spells tab: casting numbers (one box per ability and bonus, shared by classes), concentration, slots, ⭐ favourites,
// the filter card, then the prepared spells by level. Clears saved filter picks that no longer match any spell.
function spellsPanel(){
  const sp = (DATA.spells||[]).filter(x => spellReady(x) || bookRitual(x));   // (an item's spells only while it's in use, §2; a Wizard's unprepared rituals too, #158)
  if (!sp.length) return '<section class="card"><h2><span class="emo" aria-hidden="true">🪄</span>{{spells.tab.spells}}</h2><p class="small muted">{{spells.tab.noSpellsOnThe}}</p></section>';
  const casting = '<section class="card"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🪄</span>{{spells.tab.spellcasting}}</h2>'+concHead(sp)+'</div>' + concBox(sp)
    + '<div class="castgrid">'+Object.values(SPELL.casters.reduce((g,c) => { const k = c.ab+c.atk; (g[k] = g[k] || {...c, list:[]}).list.push(c.cls); return g; }, {})).map(c => '<div class="caster"><b>'+c.list.map(n => classEmo(n)+' '+esc(n)).join(', ')+'</b><span class="small muted">'+c.ab.toUpperCase()+'</span><span>{{spells.tab.spellAttack}} <b>d20 '+sgn(c.atk)+'</b></span><span>{{spells.tab.saveDc}} <b class="num">'+c.dc+'</b></span></div>').join('')+'</div></section>';
  const slotCard = slotCardHtml();
  const levels = [...new Set(sp.map(x => x.level))].sort((a,b) => a-b);
  // the casting-time tag (Menno, 18 Nov): a highlighted "⚡ Bonus action", a plain "Action", "↩️ Reaction"; longer
  // casting times (1 minute, 1 hour…) get none. A glossary term like the other tags.
  const castTag = x => { const ct = String(x.castTime || '').toLowerCase();
    const k = /\bbonus action\b/.test(ct) ? ['bonus', 'Bonus action', '⚡ {{spells.tab.bonusAction}}'] : /\breaction\b/.test(ct) ? ['react', 'Reaction', '↩️ {{spells.tab.reaction}}']
      : /^1 action\b/.test(ct) ? ['act', 'Action', '{{spells.tab.action}}'] : null;
    return k ? '<button type="button" class="chip ctag '+k[0]+' term hovertip" data-term="'+k[1]+'">'+k[2]+'</button>' : ''; };
  // one spell: star, name (a glossary term), tags, meta line, roll line, free-cast pips and 🪄 Cast
  // (grip: in a level's list, the drag grip and its key, #681; the Favourites card drags by its own order, ui.spFav)
  const row = (x, grip) => { const free = RES.find(r => r.freeOf === x.name);
    // tag icons are glossary terms: tap (or hover on desktop) to see what they mean
    const ic = (term, e) => '<button type="button" class="chip ic term hovertip" data-term="'+term+'" aria-label="'+term+'">'+e+'</button>';
    const tags = (x.conc ? ic('{{spells.tab.concentration2}}', '🧠') : '') + (x.ritual ? ic('{{spells.tab.ritual}}', '📖') : '') + (bookRitual(x) ? '<span class="chip">{{spells.tab.bookRitual}}</span>' : '')
      + castTag(x);
    // where it comes from (feat, race, item, background): a chip at the start of the line under the name, not a line of
    // its own (Menno, 16 Dec); "1 action" stays together, so no lone "1" sits beside the chip on a narrow phone
    const origin = /^(race|feat|item|background)$/.test(x.from||'') ? '<span class="chip spfrom">'+esc(x.from)+'</span> ' : '';
    // the details fold to one line, as in Gear (Menno, 30 Dec, #1240); 📍 Place on map waits inside (after Cast the result card has it too)
    const meta = esc(spellMeta(x)).replace(/^(\d+) /, '$1&nbsp;')+(x.from && !/^(class|race|feat|item|background)$/.test(x.from) ? ', <span class="nobr">from '+esc([x.from].concat(x.alsoFrom||[]).join(' / '))+'</span>' : '');   // ("from Warlock" never splits, #181)
    const place = boardPlaceable(x) && (!x.conc || S.conc === x.name) ? '<button class="btn" data-act="boardplace" data-spell="'+esc(x.name)+'"><span aria-hidden="true">📍</span> {{board.fx.place}}</button>' : '';
    const fav = spIsFav(x.name);
    return '<div class="spell'+(S.conc===x.name?' concon':'')+(fav?' fav':'')+(grip?' dgr" data-gk="'+esc(x.name):'')+'" data-sk="'+esc(spellSearchText(x))+'" data-f="'+esc(spellFlags(x))+'"><div class="spn">'+(grip ? dragGrip(esc(x.name), esc(x.name)) : '')+'<span class="spnm"><button class="spstar'+(fav?' on':'')+'" data-act="spfav" data-k="'+esc(x.name)+'" aria-pressed="'+fav+'" aria-label="'+(fav?'{{attr:spells.tab.removeFav}}':'{{attr:spells.tab.addFav}}')+'">'+(fav?'★':'☆')+'</button><button type="button" class="term" data-term="'+esc(x.name)+'">'+esc(x.name)+'</button></span> '+tags+'</div>'
      + (spellRollLine(x) ? '<div class="spr">'+spellRollLine(x)+'</div>' : '')
      + (free ? '<div class="spfree" data-free="'+esc(free.key)+'">'+freePips(free)+'</div>' : '')
      + foldBox('use spm', 'sp:'+x.name, meta, 'usetx', origin, place && '<div>'+origin+meta+'</div><div class="spplace">'+place+'</div>')
      + '<button class="btn primary rollbtn spbtn" data-act="cast" data-spell="'+esc(x.name)+'">'+spellIcon(x)+' {{spells.tab.cast}}</button></div>'; };
  // only the filters this sheet's spells can match (no 🎯 Attack chip without attack spells); a saved pick that no longer
  // matches anything (after a sync or a respec) is dropped so it can't hide the whole list
  const has = new Set(sp.flatMap(x => spellFlags(x).split(' ')));
  // the filter options grouped (#198 item 16, Menno 17 Nov): role, how it lands, casting, element. Only the options
  // this sheet's spells can match (no 🎯 Attack without attack spells); a saved pick that no longer matches anything
  // (after a sync or a respec) is dropped so it can't hide the whole list
  const opts = keys => SP_GROUPS[keys].filter(([k]) => has.has(k));
  if (Array.isArray(ui.spF) && ui.spF.some(k => !has.has(k))) { ui.spF = ui.spF.filter(k => has.has(k)); saveUi(); }
  if (Array.isArray(ui.spE) && ui.spE.some(k => !has.has('el-'+k))) { ui.spE = ui.spE.filter(k => has.has('el-'+k)); saveUi(); }
  const f = spSel('spF'), e = spSel('spE'), favs = sp.filter(x => spIsFav(x.name));
  // elements that actually occur in this character's spells, in a fixed order
  const present = new Set(sp.flatMap(x => (x.dmg||[]).map(g => g.type).concat(x.heal ? ['heal'] : [])));
  const els = Object.keys(DMG_ICON).filter(k => present.has(k)).map(k => [k, DMG_ICON[k]+' '+k[0].toUpperCase()+k.slice(1)]);   // healing is a Role now (#198)
  const finder = '<section class="card spfind"><h2><span class="emo" aria-hidden="true">🔎</span>{{spells.tab.filterSpells}}</h2><input id="spq" class="qrsearch" type="search" placeholder="{{attr:spells.tab.searchFireHealIce}}" autocomplete="off" value="'+esc(ui.spQ||'')+'">'
    + filterBar('spall', [
        { id: 'sprole', label: '{{spells.tab.gRole}}', act: 'spf', attr: 'data-f', sel: f.filter(k => SP_GROUP_OF[k] === 'role'), items: opts('role') },
        { id: 'spland', label: '{{spells.tab.gLands}}', act: 'spf', attr: 'data-f', sel: f.filter(k => SP_GROUP_OF[k] === 'lands'), items: opts('lands') },
        { id: 'spcast', label: '{{spells.tab.gCasting}}', act: 'spf', attr: 'data-f', sel: f.filter(k => SP_GROUP_OF[k] === 'casting'), items: opts('casting') },
        { id: 'spel', label: '{{spells.tab.gElement}}', act: 'spe', attr: 'data-e', sel: e, items: els.length > 1 ? els : [] }])
    + '<p class="small muted spnone" hidden>{{spells.tab.noSpellsMatchTry}}</p></section>';
  const favCard = favs.length ? '<section class="card spsec"><h2><span class="emo" aria-hidden="true">⭐</span>{{spells.tab.favourites}}'+(favs.length > 1 ? '<span class="qrdraghint">'+(deskFine() ? '{{spells.tab.dragToReorder}}' : '{{spells.tab.holdAndDragTo}}')+'</span>' : '')+'</h2><div class="splist spfavlist">'+favs.sort((a,b) => (ui.spFav||[]).indexOf(a.name) - (ui.spFav||[]).indexOf(b.name)).map(x => row(x)).join('')+'</div></section>' : '';
  // (in each level a pinned spell comes first, then your own order (#681), then A to Z: Menno, 2 Dec, #622 "it should
  // automatically move up")
  return casting + slotCard + favCard + finder + levels.map(l => '<section class="card spsec"><h2><span class="emo" aria-hidden="true">'+(l ? '📜' : '✨')+'</span>'+(l ? '{{spells.tab.level2 l='+ORD(l)+'}}' : '{{spells.tab.cantrips}}')+'</h2><div class="splist" data-gl="sp:'+l+'">'
    + listSort(sp.filter(x => x.level === l).sort((a,b) => a.name.localeCompare(b.name)), 'sp:'+l, x => x.name, x => spIsFav(x.name)).map(x => row(x, true)).join('')+'</div></section>').join('');
}
// repaint the Spells tab in place and re-apply the filters; keeps the search box focused (cursor at the end) if it was
// Redraws the Spells tab. Hidden (another tab is showing), it's only marked dirty: paintRes() calls this after every
// tap anywhere, and a long spell list is the slowest thing to redraw. showTab / a swipe's peek (§14/§15) catch up.
var spellsDirty = false;
// What decides the tab's layout besides the data (a sync redraws the whole page anyway): concentration (and its open
// picker), on/off features like Rage (no concentrating while raging), favourites, filters. When only counts changed (a slot or a free cast spent or back, which is every cast), just the slot card and
// the free-cast pips are redrawn: rebuilding a long spell list on every tap was the slowest repaint on old phones.
let spellsShape = '';
const spellsShapeNow = () => JSON.stringify([S.conc || '', concOpen, S.active || null, ui.spFav || null, ui.spF || null, ui.spE || null, Object.keys(ui.gearOrd || {}).filter(k => /^sp:/.test(k)).map(k => ui.gearOrd[k]), (DATA.spells || []).length]);
function paintSpells(force){ const el = document.querySelector('.panel[data-panel="spells"]'); if (!el) return;
  // (a class check, not offsetParent: that would force the browser to lay out the page on every tap)
  if (!force && !el.classList.contains('on') && !el.classList.contains('peek') && el.innerHTML) { spellsDirty = true; return; }
  spellsDirty = false;
  const shape = spellsShapeNow(), card = el.querySelector('#spslots');
  if (!force && shape === spellsShape && el.innerHTML && (card || !RES.some(r => r.spell && !r.freeOf))) {
    if (card) { const t = document.createElement('div'); t.innerHTML = slotCardHtml(); const n = t.firstElementChild; card.replaceWith(n); markText(n); }
    el.querySelectorAll('.spfree[data-free]').forEach(b => { const fr = RES.find(r => r.key === b.dataset.free); if (fr) b.innerHTML = freePips(fr); });
    return; }
  spellsShape = shape;
  const q = document.activeElement && document.activeElement.id === 'spq';
  el.innerHTML = spellsPanel(); markText(el); filterSpells();
  if (q) { const i = $('#spq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
// ── Spell tooltips ─────────────────────────────────────────────────────────────────────────────────────────
// feet → metres in rules text: "60 feet" → "18 m", "5-foot-radius" → "1.5 m radius"
// Also D&D Beyond's abbreviation (AppTester-03 check, 8 Nov: Bardic Inspiration's "within 60 ft." stayed in feet):
// "60 ft." / "15-ft. Cone" → "18 m" / "4.5 m Cone"; the abbreviation's dot stays only where it also ends the sentence
// (end of text or line, or a capital after it), so "within 60 ft. that can see" reads "within 18 m that can see".
// Plain text in, plain text out: the sheet runs it on traits, items, actions and spells before escaping and decorate().
// Review of 8 Nov (M1, M2): a range converts both numbers ("80/320 ft." → "24/96 m."), decimals are part of the number
// ("2.5 ft." → "0.8 m"), "5 ft. 10 in." is one length (1.8 m), and a number glued to letters, a dot, a comma or a slash
// before it ("a5ft.html", the "5" of "2.5") is never a distance.
// #129: D&D Beyond's other imperial units turn too: pounds → kg (lbToKg, §1: "30 pounds" → "13.5 kg"), miles → km at
// 1.5 km a mile ("1 mile" → "1.5 km") and inches → cm at 2.5 cm an inch ("3 inches" → "7.5 cm"), the rules' round
// figures, so the imperial pass (§3b unitText) gives the same number back. Feet also match when the source glued them
// to a word ("40foot radius", "30feet", "10-footsquare", "a10-foot": markup stripped in the item list). "1d3 feet" stays: a roll.
function ftText(t){
  // (made here, not at the top level: §2 calls ftText while the trackers are built, before this file's constants exist)
  const FT_NUM = '(?<![\\w.,/])(\\d[\\d,]*(?:\\.\\d+)?)';
  const FT_RX = {
    inch: new RegExp(FT_NUM + '[- ]?(?:ft\\.?|feet|foot)\\s+(\\d{1,2})\\s?(?:in\\b\\.?|inch(?:es)?\\b)', 'g'),
    range: new RegExp(FT_NUM + '\\/(\\d[\\d,]*(?:\\.\\d+)?)\\s?(?:ft\\b(\\.)?|feet\\b|foot\\b)(?=([ \\t]*)(.?))', 'g'),
    foot: new RegExp(FT_NUM + '-foot-?(?=[A-Za-z])', 'g'),
    feet: new RegExp(FT_NUM + '[- ]?(?:foot|feet)\\b', 'g'),
    // (a hyphenated "15-ft. Cone" is mid-sentence: no dot)
    ft: new RegExp(FT_NUM + '([- ]?)ft\\b(\\.)?(?![a-z])(?=([ \\t]*)(.?))', 'g'),
    lb: new RegExp(FT_NUM + '[- ]?(?:pounds?\\b|lbs?\\b(\\.)?)(?![a-z])(?=([ \\t]*)(.?))', 'g'),
    mile: new RegExp(FT_NUM + '[- ]?miles?\\b', 'g'),
    inches: new RegExp(FT_NUM + '[- ]?inch(?:es)?\\b', 'g') };
  const m = n => String(ftToM(n)), num = s => +String(s).replace(/,/g, '');
  // the abbreviation's dot kept where it also ends the sentence: end of text or line, or a capital after a space
  const end = (dot, sp, next) => dot && (!next || next === '\n' || (sp && /[A-Z“"(]/.test(next))) ? '.' : '';
  return String(t||'').replace(/(^|[^\w])a(\d+-foot)/g, '$1a $2')   // "a10-foot Emanation" (glued in the source) → "a 3 m"
    .replace(/\b(\d+d\d+)[- ]?(?:feet|foot|ft\b\.?)/g, '$1 × 30 cm')   // a dice amount of feet ("1d3 feet") → "1d3 × 30 cm"; unitText turns it back
    .replace(FT_RX.inch, (_, a, b) => m(num(a) + num(b) / 12) + ' m')
    .replace(FT_RX.range, (_, a, b, dot, sp, next) => m(num(a)) + '/' + m(num(b)) + ' m' + end(dot, sp, next))
    .replace(FT_RX.foot, (_, n) => m(num(n))+' m ').replace(FT_RX.feet, (_, n) => m(num(n))+' m')
    .replace(FT_RX.ft, (_, n, hy, dot, sp, next) => m(num(n))+' m'+(hy !== '-' ? end(dot, sp, next) : ''))
    .replace(FT_RX.mile, (_, n) => String(Math.round(num(n) * 1.5 * 10) / 10)+' km')
    .replace(FT_RX.inches, (_, n) => String(Math.round(num(n) * 2.5 * 10) / 10)+' cm')
    .replace(FT_RX.lb, (_, n, dot, sp, next) => String(lbToKg(num(n)))+' kg'+end(dot, sp, next));
}
// sentence openings that start a new paragraph in spell text: outcomes and follow-up actions ("On a hit…",
// "As a Magic action on later turns…")
const SP_BREAK = /^(On a (hit|miss|failed|successful)|On a failed save|If (the|a|you) (target|creature|spell)|At the (start|end) of|Until the spell ends|Whenever|While the spell|The spell ends|As an? (Magic |Bonus |Utilize )?[Aa]ction|As a Reaction|When you (cast|reach)|You can (also |use |dismiss )|Additionally|In addition|Once on each|For the duration)\b/;
// long spell text → short paragraphs joined by \n: a break before an SP_BREAK sentence, and after two sentences or
// about 200 characters
function spellParas(text){
  const sents = String(text||'').split(/(?<=[.!?])\s+(?=[A-Z(])/).filter(Boolean), out = []; let para = [];
  const flush = () => { if (para.length) out.push(para.join(' ')); para = []; };
  sents.forEach(x => { if (para.length && (SP_BREAK.test(x) || para.length >= 2 || para.join(' ').length > 200)) flush(); para.push(x); });
  flush(); return out.join('\n');
}
// A spell's glossary bubble text (the markup fmtTip reads: **bold**, ## headings, • bullets): the first sentence in
// bold, the rest in paragraphs, then Cantrip upgrade (with the dice at your level), Higher slot and Casting facts.
function spellTip(sp){
  let t = ftText(sp.text||'').replace(/\*/g,'').trim(), up = '', hi = '';
  const cut = (re) => { const m = t.match(re); if (!m) return ''; const part = t.slice(m.index + m[0].length).trim(); t = t.slice(0, m.index).trim(); return part; };
  hi = cut(/\s*(Using a Higher-Level Spell Slot|At Higher Levels)\.?\s*/i);
  up = cut(/\s*Cantrip Upgrade\.?\s*/i);
  const sent = t.match(/^.+?[.!?](\s|$)/), gist = sent ? sent[0].trim() : t;
  // outcomes get their own paragraph: "On a hit…", "On a failed save…", "At the start of…"
  const rest = spellParas(t.slice(gist.length).trim());
  const g = spellGroups(sp, sp.level)[0];
  return '**'+gist+'**' + (rest ? '\n'+rest : '')
    + (up ? '\n{{plain:spells.tip.cantripUpgrade}}\n'+up.replace(/\s*\(([^)]+)\)/g, ' ($1)') + (g && sp.scale === 'characterlevel' ? '\n{{plain:spells.tip.atYourLevel level='+D.totalLevel+' dice='+(diceTxt(g.x)+(g.mod ? sgn(g.mod) : ''))+'}}' : '') : '')
    + (hi ? '\n{{plain:spells.tip.higherSlot text='+hi+'}}' : (sp.level && sp.higher ? '\n{{plain:spells.tip.higherSlotStrongerWhen}}' : ''))
    + '\n{{plain:spells.tip.casting}}'
    + (sp.castTime ? '\n{{plain:spells.tip.time castTime='+sp.castTime+'}}' : '')
    + (sp.origin==='Touch' ? '\n{{plain:spells.tip.rangeTouch}}' : sp.range ? '\n{{plain:spells.tip.rangeM range='+ftToM(sp.range)+'}}' : sp.origin==='Self' ? '\n{{plain:spells.tip.rangeSelf}}' : '')
    + (sp.aoe ? '\n{{plain:spells.tip.areaM size='+sp.aoe[0]+' shape='+ftToM(sp.aoe[1])+'}}' : '')
    + (sp.duration ? '\n{{plain:spells.tip.duration duration='+sp.duration.toLowerCase()+'}}' : '')
    + (sp.conc ? '\n{{plain:spells.tip.concentration}}' : '') + (sp.ritual ? '\n{{plain:spells.tip.ritualNoSlotTakes}}' : '');
}
// ── One filter bar (#198 items 15 and 16; Menno, 17 Nov: ONE bar, one or two lines on a phone) ──────────────────
// "All", then one chip per group; a group's chip opens a small popover with its options, several of which can be
// ticked. Within a group any ticked option matches; across groups (and the search) the filter narrows. The Spells and
// Traits tabs share it. fbOpen: the open group (it stays open while its options are ticked and the tab repaints).
let fbOpen = '';
// allAct: the All chip's action; groups: [{ id, label, act, attr, sel: [ticked keys], items: [[key, label]] }]
// (a group without items is left out)
function filterBar(allAct, groups){
  const live = groups.filter(g => g.items.length), any = live.some(g => g.sel.length);
  return '<div class="fltbar">'
    + '<button type="button" class="chip toggle'+(any ? '' : ' on')+'" data-act="'+allAct+'" aria-pressed="'+!any+'">{{spells.tab.all2}}</button>'
    + live.map(g => { const n = g.sel.length, open = fbOpen === g.id, id = 'fltp-'+g.id;
      return '<div class="fltgrp'+(open ? ' open' : '')+'"><button type="button" class="chip toggle fltg'+(n ? ' on' : '')+'" id="fltb-'+g.id+'" data-act="fbopen" data-g="'+g.id+'" aria-expanded="'+open+'" aria-controls="'+id+'">'
        + g.label+(n ? ' <span class="fltn">{{spells.tab.gCount n='+n+'}}</span>' : '')+'<span class="fltchev" aria-hidden="true"></span></button>'   // esc-ok: g.label is a build-time text from src/text
        + '<div class="fltpop" id="'+id+'" role="group" aria-labelledby="fltb-'+g.id+'"'+(open ? '' : ' hidden')+'>'
        + g.items.map(([k, t]) => { const on = g.sel.includes(k); return '<button type="button" class="chip toggle'+(on ? ' on' : '')+'" data-act="'+g.act+'" '+g.attr+'="'+esc(k)+'" aria-pressed="'+on+'">'+t+'</button>'; }).join('')
        + '</div></div>'; }).join('')
    + '</div>';
}
// open or close a group's popover in place (no repaint); one open at a time
function fbToggle(g){
  fbOpen = fbOpen === g ? '' : g;
  document.querySelectorAll('.fltgrp').forEach(w => { const b = w.querySelector('.fltg'), on = !!b && b.dataset.g === fbOpen;
    w.classList.toggle('open', on); if (b) b.setAttribute('aria-expanded', on); const pop = w.querySelector('.fltpop'); if (pop) pop.hidden = !on; });
  fbPlace();
}
// keeps the open popover inside the screen: shifted left when it would run past the right edge (fbPlace after
// every open and repaint)
function fbPlace(){
  const pop = document.querySelector('.fltgrp.open .fltpop'); if (!pop) return;
  // (offsetWidth and the chip's box: the popover's own box is still scaled while it grows in)
  const x = pop.parentElement.getBoundingClientRect().left, over = x + pop.offsetWidth - (document.documentElement.clientWidth - 12);
  pop.style.left = over > 0 ? -Math.min(over, x - 12) + 'px' : ''; pop.style.transformOrigin = over > 0 ? 'top right' : '';
}
// a tap outside an open popover, or Escape, closes it (Escape gives focus back to its group chip)
document.addEventListener('pointerdown', ev => { if (fbOpen && !(ev.target.closest && ev.target.closest('.fltgrp.open'))) fbToggle(fbOpen); }, true);
document.addEventListener('keydown', ev => { if (ev.key !== 'Escape' || !fbOpen) return; const b = document.querySelector('.fltg[data-g="'+fbOpen+'"]');
  fbToggle(fbOpen); if (b) { b.focus(); ev.stopPropagation(); ev.preventDefault(); } }, true);
// after a repaint, focus goes back to the option that was tapped (keyboard users keep their place)
function fbRefocus(act, attr, v){ fbPlace(); const b = [...document.querySelectorAll('[data-act="'+act+'"]')].find(x => x.getAttribute(attr) === v); if (b && document.activeElement !== b) b.focus({ preventScroll: true }); }
// ── Spell filters and search ───────────────────────────────────────────────────────────────────────────────
// the picks in one filter row (k = 'spF' types, 'spE' elements) as an array; older saves kept a single string
const spSel = k => Array.isArray(ui[k]) ? ui[k] : (ui[k] && ui[k] !== 'all' ? [ui[k]] : []);
// toggle one spell filter chip: several can be lit at once, tapping a lit one turns it off, 'all' clears the row
function spToggle(k, v){ const cur = spSel(k).slice(), i = cur.indexOf(v); ui[k] = v === 'all' ? [] : i < 0 ? cur.concat(v) : cur.filter(x => x !== v); saveUi(); }
// is this spell a favourite (ui.spFav, this device)?
const spIsFav = n => (ui.spFav||[]).includes(n);
// star or unstar a spell (new stars go last) and repaint the Spells tab
function toggleSpFav(n){ const f = (ui.spFav||[]).slice(), i = f.indexOf(n); if (i < 0) f.push(n); else f.splice(i, 1); ui.spFav = f; saveUi(); paintSpells(); }
// what a spell is about, for the search box (lower case): name, school, source, damage types, healing,
// concentration, ritual, casting time and the description
function spellSearchText(x){
  return [x.name, x.school, x.from, (x.dmg||[]).map(g => g.type).join(' '), x.heal ? 'healing heal' : '', x.conc ? 'concentration' : '', x.ritual ? 'ritual' : '', x.castTime, x.text].join(' ').toLowerCase();
}
// the filter keys a spell matches, space-separated (atk save dmg heal conc rit bonus react free, and el-<type>
// for each element); stored on its row as data-f. The damage type comes from stored character data, so only a-z and
// "-" are kept from it (and the row escapes the whole value too): a crafted type can't break out of the attribute.
const spellFlags = x => [x.attack && 'atk', x.save && 'save', ((x.dmg||[]).length) && 'dmg', x.heal && 'heal', ...spellRoles(x), x.conc && 'conc', x.ritual && 'rit',
  /bonus action/.test(x.castTime||'') && 'bonus', /reaction/.test(x.castTime||'') && 'react', (!x.level || !x.slot) && 'free',
  ...(x.dmg||[]).map(g => String(g.type||'').replace(/[^a-z-]/g, '')).filter(Boolean).map(t => 'el-'+t), x.heal && 'el-heal'].filter(Boolean).join(' ');
// A spell's roles beyond Damage (#198 item 16): 'sup' (healing and support) from its healing dice or what its text
// grants (healing, temporary hit points, a bonus or a die to add, resistance, invisibility); 'ctl' (control) from a condition or a stop it puts on
// a target; 'util' (utility) when it is none of damage, support or control. Support and control read the description
// text, so they are a guess where D&D Beyond has no field for them.
const SP_SUP = /\b(regains?|restores? \d* ?hit points?|temporary hit points|hit point maximum|adds? (a |the )?\d*d\d+|bonus to (ac|armou?r class|attack rolls|saving throws)|\+\d+ bonus to|resistance to|speed is doubled|has the invisible condition|disadvantage on attack rolls against (the target|you)|can[’']t be (possessed|charmed|frightened|surprised)|end (one|a) (disease|condition))/i;
const SP_CTL = /\b((has|have|gains?) the (charmed|frightened|paralyzed|restrained|stunned|incapacitated|blinded|deafened|prone|grappled|petrified|unconscious|poisoned) condition|(is|are|becomes?) (charmed|frightened|paralyzed|paralysed|restrained|stunned|blinded|petrified|knocked prone)|falls? prone|speed (is|becomes) 0|can[’']t take reactions|difficult terrain|follow the command|pushed (up to|\d)|teleports? the target)/i;
const spellRoles = x => { const t = String(x.text || '').replace(/[^.]*\bunaffected\b[^.]*\./gi, ''),   // ("unaffected if it has the Blinded condition" isn't control)
    sup = !!x.heal || SP_SUP.test(t), ctl = !/willing creature/i.test(t) && SP_CTL.test(t);   // (a buff's own drawback, Haste's lethargy, isn't control)
  return [sup && 'sup', ctl && 'ctl', !(x.dmg || []).length && !sup && !ctl && 'util'].filter(Boolean); };
// the filter bar's groups: options in order, and which group a filter key belongs to (spF holds role, lands and casting)
const SP_GROUPS = {
  role: [['dmg', '{{spells.tab.damage}}'], ['sup', '{{spells.tab.roleSupport}}'], ['ctl', '{{spells.tab.roleControl}}'], ['util', '{{spells.tab.roleUtility}}']],
  lands: [['atk', '{{spells.tab.attack}}'], ['save', '{{spells.tab.save2}}']],
  casting: [['bonus', '{{spells.tab.bonusAction2}}'], ['react', '{{spells.tab.reaction2}}'], ['conc', '{{spells.tab.concentration}}'], ['rit', '{{spells.tab.ritual2}}'], ['free', '{{spells.tab.noSlot}}']]
};
const SP_GROUP_OF = Object.fromEntries(Object.entries(SP_GROUPS).flatMap(([g, l]) => l.map(([k]) => [k, g])));
// search words that stand for an element or effect: "flame" finds fire spells, "ice" finds cold ones…
const SPELL_WORDS = {
  fire:['fire','flame','flames','burn','burning','heat','fiery','blaze','inferno','scorch'], cold:['cold','ice','icy','frost','freeze','freezing','snow','chill','winter'],
  lightning:['lightning','shock','electric','electricity','zap'], thunder:['thunder','sound','boom','sonic','loud'],
  acid:['acid','corrode','corrosive','melt'], poison:['poison','toxic','venom','sick'], necrotic:['necrotic','death','decay','drain','rot','wither'],
  radiant:['radiant','holy','sun','divine','sacred'], psychic:['psychic','mind','mental','madness'], force:['force','arcane','magic missile'],
  healing:['heal','healing','cure','revive'], bludgeoning:['bludgeoning','crush','smash'], piercing:['piercing','pierce'], slashing:['slashing','slash','cut'],
  charm:['charm','charmed','control','dominate','command'], fear:['fear','frightened','scare','terror'], movement:['teleport','fly','flight','speed','move','misty'],
  defence:['defence','defense','shield','protect','armour','armor','ac']
};
// a search word plus its synonyms ("fire" → burn, flame…); from 3 letters on, a word that starts a synonym counts
function spellTerms(word){
  const out = new Set([word]);
  Object.entries(SPELL_WORDS).forEach(([k, list]) => { if (k === word || list.some(w => w === word || (word.length >= 3 && w.startsWith(word)))) { out.add(k); list.forEach(w => out.add(w)); } });
  return [...out];
}
// regex for a word that starts with w (w is escaped)
const wordRe = w => new RegExp('(^|[^a-z])'+w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
// Show only the spells that match the search box and the filter chips (no repaint); hide level cards left empty
// and show the "No spells match" line when nothing is left.
function filterSpells(){
  const box = document.querySelector('.panel[data-panel="spells"]'); if (!box) return;
  const q = (($('#spq')||{}).value || '').trim().toLowerCase(), f = spSel('spF'), e = spSel('spE');
  const words = q.split(/\s+/).filter(Boolean).map(spellTerms);
  let shown = 0;
  box.querySelectorAll('.spell[data-sk]').forEach(el => {
    const fl = ' '+el.dataset.f+' ';
    // several picks in one group: any of them (OR); the groups and the search together: all of them (AND; #198)
    const ok = ['role', 'lands', 'casting'].every(g => { const p = f.filter(k => SP_GROUP_OF[k] === g); return !p.length || p.some(k => fl.includes(' '+k+' ')); }) && (!e.length || e.some(k => fl.includes(' el-'+k+' '))) && words.every(alts => alts.some(w => wordRe(w).test(el.dataset.sk)));
    el.hidden = !ok; if (ok) shown++;
  });
  box.querySelectorAll('.spsec').forEach(sec => { sec.hidden = !sec.querySelector('.spell:not([hidden])'); });
  const none = box.querySelector('.spnone'); if (none) none.hidden = shown > 0;
}
// typing in the spell search box filters as you type (the text is kept in ui.spQ until the next saveUi)
document.addEventListener('input', e => { if (e.target && e.target.id === 'spq') { ui.spQ = e.target.value; filterSpells(); } });

// ── Casting ────────────────────────────────────────────────────────────────────────────────────────────────
// A magic item's spell (sp.it, §1: a Staff of Healing's Cure Wounds, Lesser Restoration, Mass Cure Wounds): the item's
// charges counter (i_<slug>, §2 itemCharges) and the casts it can pay for now: [[slot level, charges]]. A fixed cost
// (it.n) casts at the spell's own level; a cost per level (it.min, it.n: Cure Wounds 1 to 4 charges) one level higher
// for each charge more. Empty while the item isn't in use (not attuned here, dropped) or has no counter.
const itemCharge = sp => { const i = itemSpellOn(sp) && spellItem(sp); return i ? RES.find(r => r.key === 'i_' + slug(i.name)) || null : null; };
function itemCasts(sp){
  const r = sp && sp.it && sp.it.n ? itemCharge(sp) : null; if (!r) return [];
  const left = r.max - (S[r.key] || 0), lv = sp.level || 0, lo = sp.it.min || sp.it.n, out = [];
  for (let c = lo; c <= sp.it.n && lv + (c - lo) <= 9; c++) if (c <= left) out.push([lv + (c - lo), c]);
  return out;
}
// 🪄 Cast: pick a slot (free cast, a slot of the spell's level or higher, Pact slot, or as a ritual), then castAt().
// Cantrips go straight to castAt. While Rage (or another noSpells toggle) is on, it says so and offers to end it.
function castSpell(name){
  const sp = spellBy(name); if (!sp) return;
  cur = null; checkRoll = null; closeTip();
  const lock = RES.find(r => r.toggle && r.toggle.noSpells && S.active[r.key]);
  if (lock) return showRoll('<div class="head"><span class="title">'+esc(sp.name)+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div><div class="bd">'+lock.toggle.noSpells+'</div><div class="nextrow"><button class="btn" data-act="resoff" data-k="'+lock.key+'">'+lock.toggle.off+'</button><button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
  if (!sp.level) return castAt(name, 0, '');
  const opts = [];
  const free = RES.find(r => r.freeOf === sp.name);
  if (free && S[free.key] < free.max) opts.push(['free', sp.level, '{{spells.cast.freeCast}}', '{{spells.cast.left n='+(free.max - S[free.key])+' when='+(free.short ? '{{spells.cast.backOnAShort}}' : '{{spells.cast.backOnALong}}')+'}}']);
  // (a spell only a magic item gives, paid in its charges, isn't cast with your own slots: the staff's Lesser Restoration)
  const itemOnly = sp.from === 'item' && !!(sp.it && sp.it.n);
  RES.filter(r => !itemOnly && r.spell && !r.freeOf && r.slotLevel >= sp.level).sort((a,b) => a.slotLevel - b.slotLevel).forEach(r => {
    const left = r.max - S[r.key]; if (left <= 0) return;
    opts.push([r.key, r.slotLevel, (r.key==='pact' ? '{{spells.cast.pactSlot}} ' : '🪄 ')+ORD(r.slotLevel)+' level', '{{spells.cast.left2 left='+left+'}}'+(r.slotLevel > sp.level && sp.higher ? ' {{spells.cast.stronger}}' : '')]); });
  // (from the item: its charges, one option per level it can pay for; Menno, 8 Nov)
  const it = spellItem(sp), ic = itemCharge(sp);
  itemCasts(sp).forEach(([l, c]) => opts.push(['item:'+c, l, '🪄 '+esc(it.name)+(l > sp.level ? ' at '+ORD(l)+' level' : ''), (c === 1 ? '{{spells.cast.chargeOne}}' : '{{spells.cast.charges n='+c+'}}')+', {{spells.cast.chargesLeft n='+(ic.max - S[ic.key])+'}}']));
  if (bookRitual(sp)) opts.length = 0;   // an unprepared spellbook spell: only as a ritual (#158)
  if (canRitual(sp)) opts.push(['ritual', sp.level, '{{spells.cast.asARitual}}', '{{spells.cast.noSlotTakes10}}']);   // (#157: 2014 needs Ritual Casting)
  // (an item's spell that costs charges is cast with them, never for free; one D&D Beyond gives no cost for still is)
  if (!sp.slot && !free && !bookRitual(sp) && !(sp.from === 'item' && sp.it && sp.it.n)) opts.unshift(['', sp.level, '{{spells.cast.castIt}}', '{{spells.cast.noSlotNeeded}}']);
  if (!opts.length) return showRoll('<div class="head"><span class="title">'+esc(sp.name)+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div><div class="bd">{{spells.cast.noSlotsOfLevel level='+sp.level+'}}</div>');
  showRoll('<div class="head"><span class="title">'+esc(sp.name)+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div>'
    + '<div class="stepnote">{{spells.cast.whichSlot sp='+(spellRollLine(sp).replace(/<[^>]+>/g,'') || esc(spellMeta(sp)))+'}}</div>'
    + '<div class="atkpick slotpick">'+opts.map(([k,l,t,why]) => '<button class="atkopt slotopt" data-act="castat" data-spell="'+esc(sp.name)+'" data-l="'+l+'" data-k="'+k+'"><b>'+t+'</b><span>'+why+'</span></button>').join('')+'</div>', false, 'next');
}
// Cast a spell at level lvl with key = a slot's resource key, 'free', 'ritual', 'item:<charges>' (from its magic item)
// or '' (no slot): spend it, start concentration (ending any other), then: an attack spell goes to the attack mode step
// as SPELL_W[name]; damage or healing goes to spellEffect(); anything else (or a concentration rider like Hex) gets a
// short self-closing card.
function castAt(name, lvl, key){
  const sp = spellBy(name); if (!sp) return;
  const ik = /^item:(\d{1,2})$/.exec(key || '');
  let fromItem = '';   // (cast with the item's charges: what the card says instead of a slot)
  if (ik) { const c = +ik[1], ir = itemCharge(sp); if (!ir || !itemCasts(sp).some(([l, n]) => n === c && l === (lvl || sp.level))) return; S[ir.key] += c; key = '';
    fromItem = '{{spells.cast.fromItem name='+esc(spellItem(sp).name)+' n='+c+'}}'; }
  const r = key && key !== 'ritual' ? (key === 'free' ? RES.find(x => x.freeOf === sp.name) : resBy(key)) : null;
  if (r) { if (S[r.key] >= r.max) return; S[r.key]++; }
  castOffer(sp, r);   // what the class offers right after this cast (Wild Magic Surge), shown on its card (§8c)
  const ended = sp.conc && S.conc && S.conc !== sp.name ? S.conc : null;
  if (sp.conc) S.conc = sp.name;
  const favor = sp.name === 'Divine Favor' && !sp.conc;   // (2024: a state, not concentration; src/classes.js, #1250)
  if (favor) { S.active = Object.assign({}, S.active, { favor: true }); paintCombat(); }
  save(); paintRes();
  lvl = lvl || sp.level;
  const st = spellStats(sp);
  if (sp.attack) {
    const g = spellGroups(sp, lvl)[0], n = spellCount(sp, lvl);
    SPELL_W[sp.name] = { name: sp.name, spell: true, ranged: sp.attack === 2, finesse: false, a: st.ab, hit: st.atk,
      dice: g ? diceTxt(g.x) : '0d4', dmgMod: (g ? g.x.flat + g.mod : 0), dmgType: ((g || (sp.dmg||[])[0] || {}).type||'').replace(/^./, c => c.toUpperCase()), byWeapon: /weapon used in the spell/i.test(sp.text||''), props: [], versatile: null, beams: n, beamWord: spellWord(sp).replace(/s$/,'') };
    return attackGo(sp.name);
  }
  const rider = (sp.conc || favor) && !sp.save && !sp.attack && !sp.heal && (sp.dmg||[]).length;
  if (!rider && (sp.heal || spellGroups(sp, lvl).length)) return spellEffect(sp, lvl, ended, r);
  // no roll: a short confirmation, with a soft arcane shimmer (§6d)
  if (typeof sndAction === 'function') sndAction('arcane');
  showRoll('<div class="head"><span class="title">'+esc(sp.name)+(lvl > sp.level ? ' {{spells.cast.level2 lvl='+ORD(lvl)+'}}' : '')+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{spells.cast.cast}}</span>'+(fromItem || (key==='ritual' ? '{{spells.cast.asARitual2}}' : r ? (key==='free' ? '{{spells.cast.freeCast2}}' : '{{spells.cast.level3 slotLevel='+ORD(r.slotLevel)+'}} '+(r.key==='pact'?'{{spells.cast.pactSlot2}}':'slot')) : '{{spells.cast.noSlot}}'))+'</div>'
    + (sp.save ? '<div class="ln"><span class="lb">{{spells.cast.save}}</span>{{spells.cast.dc dc='+st.dc+'}} '+ABIL[sp.save-1].toUpperCase()+'</div>' : '')
    + (rider ? '<div class="ln"><span class="lb">{{spells.cast.eachHit}}</span>+'+spellGroups(sp, lvl).map(g => diceTxt(g.x)+' '+esc(g.type)).join(' + ')+'</div>' : '')
    + (sp.conc ? '<div class="ln"><span class="lb">{{spells.cast.concentration}}</span>'+(ended ? '{{spells.cast.ends ended='+esc(ended)+'}}' : 'on')+'</div>' : '') + '</div>'
    + castOfferRow(sp) + placeRow(sp, lvl)
    + '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', false, 'next');
  if (!castOfferRow(sp) && !placeRow(sp, lvl)) autoCloseRoll();   // a card with an offer on it (the surge check) stays until it's used or closed
}
// Damage or healing from a save spell / auto-hit spell / healing spell: sheet first, then the dice, then the numbers.
// ended = the concentration spell this cast replaced (shown on the card). Healing offers ❤️ Heal myself.
// r = the slot spent (null for a free cast, a ritual, a cantrip or an item's spell): a Life Domain Cleric's Disciple of
// Life (D&D Beyond: the "spell-group-healing" bonus, D.discipleLife = 2) adds that much plus the slot's level to healing
// cast with a spell slot (AppTester-03 check, 8 Nov: it wasn't added).
function spellEffect(sp, lvl, ended, r){
  const st = spellStats(sp), groups = spellGroups(sp, lvl).map(g => ({...g, v: rollDice(g.x.n, g.x.d)})), heal = !!sp.heal;
  const life = heal && D.discipleLife && r && r.spell && !r.freeOf ? D.discipleLife + (r.slotLevel || lvl || 0) : 0;
  const tot = () => groups.reduce((t,g) => t + sum(g.v) + g.x.flat + g.mod, 0) + life;
  let total = tot(), srv = null;
  // (Potent Cantrip, School of Evocation: a cantrip's save still does half damage on a success; D.potent from the
  // Wizard module. #167: the card said "rolls to resist" unless the spell's own text said half)
  const half = /half as much|half damage|half the damage/i.test(sp.text||'') || (!sp.level && !!sp.save && !!D.potent);
  const card = veil => (heal ? '<span hidden data-heal></span>' : '')
    + '<div class="head"><span class="title">'+esc(sp.name)+(lvl > sp.level ? ' {{spells.cast.level2 lvl='+ORD(lvl)+'}}' : '')+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div>'
    + (sp.save ? '<div class="stepnote dmgc"><b>{{spells.cast.dcSave dc='+st.dc+' ability='+ABIL[sp.save-1].toUpperCase()+'}}</b> '+(half ? '{{spells.cast.halfDamageOnA}}' : '{{spells.cast.targetsRollToResist}}')+'</div>' : '')
    + '<div class="nums"><span class="n'+(veil?' still':'')+'">'+(veil?'?':(heal?'+':'')+total)+'<small>'+(heal ? '{{spells.cast.hpHealed}}' : '{{spells.cast.damage types='+esc(groups.map(g => g.type).join(' + '))+'}}')+'</small></span></div>'
    + '<div class="bd">'+groups.map((g,i) => '<div class="ln"><span class="lb">'+(groups.length > 1 ? esc(g.type) : esc(sp.name))+'</span><span class="dc">'+g.x.n+'d'+g.x.d+'</span> '
        + (veil ? g.v.map(() => '<b class="die q">?</b>').join(' + ') : g.v.map(v => dieF(v, 'sp'+i)).join(' + '))+((g.x.flat + g.mod) ? ' <span class="mod">'+sgn(g.x.flat + g.mod)+'</span>' : '')+' = <b>'+(veil?'?':sum(g.v)+g.x.flat+g.mod)+'</b></div>').join('')
    + (life ? '<div class="ln"><span class="lb">{{spells.cast.discipleOfLife}}</span><span class="mod">+'+life+'</span></div>' : '')
    + (sp.conc ? '<div class="ln"><span class="lb">{{spells.cast.concentration}}</span>'+(ended ? '{{spells.cast.ends ended='+esc(ended)+'}}' : 'on')+'</div>' : '') + (veil ? '' : srMark(srv)) + '</div>'
    + (veil ? '' : castOfferRow(sp) + placeRow(sp, lvl))
    + (veil ? '' : '<div class="nextrow">'+(heal ? '<button class="btn" data-act="healself" data-v="'+total+'">{{spells.cast.healMyself}}</button>' : '<span></span>')+'<button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
  showRoll(card(true), false, 'next');
  const fk = heal ? 'heal' : FX['el_'+String(spellEl(sp)).toLowerCase()] ? 'el_'+String(spellEl(sp)).toLowerCase() : 'spell';
  // the spell's dice as one shared roll (§23); the card is a fresh one per cast, so no "still the same roll?" check
  const me = {}; spellEffect.me = me;
  afterShared({ dice: groups.map(g => ({n: g.x.n, s: g.x.d})), mod: groups.reduce((t, g) => t + g.x.flat + g.mod, 0) + life, label: sp.name+(lvl > sp.level ? ' ('+ORD(lvl)+')' : ''), kind: heal ? 'heal' : 'spell' },
    (res, s2) => { srv = res ? res.srv : s2; if (!res) return; groups.forEach((g, i) => { g.v = res.vals[i]; }); total = tot(); },
    () => fx(fk, () => { if (spellEffect.me !== me) return; groups.forEach((g,i) => flipKeys.add('sp'+i)); if (!$('#dock').hidden) showRoll(card(false), true); flipKeys.clear(); }, groups.flatMap(g => asDice(g.v, g.x.d)).slice(0, 12)));
}

// ── Place on board (map mode phase 2, #257; spec: the project doc claude/map-mode-spec.md, "Phase 2" › Screens) ──────
// A spell with an area (D&D Beyond's aoe, §1 spellDef) or a summon (src/spell-areas.json, #255: SRD 5.2 only) gets
// 📍 Place on board, on its row and on its cast card once the slot is spent, while this sheet sits at a table
// (boardTable, §12). It saves the tracker first (concentration has to reach the server before the area does: a play
// save still naming the old spell would end the new one, server/pb_hooks/board_fx_hooks.pb.js), then opens the board
// with the shape as cast in the address (#place=…), where web/board-fx.js aims and places it. A concentration spell
// shows it on its row only while you concentrate on it; otherwise you cast it first.
let SPELL_AREAS = null;   // the parsed file, {} while loading, or null
function spellAreas(){
  if (SPELL_AREAS) return SPELL_AREAS.spells || null;
  if (!boardTable()) return null;
  SPELL_AREAS = {};
  fetch(typeof window.withV === 'function' ? window.withV('/spell-areas.json') : '/spell-areas.json').then(r => r.ok ? r.json() : null)
    .then(j => { SPELL_AREAS = j && j.spells ? j : { spells: {} }; paintSpells(true); }, () => { SPELL_AREAS = null; });
  return null;
}
function boardPlaceable(sp){
  if (!sp || !boardTable() || boardTable().map === false) return false;   // (map: a map the players see lies on the table, #1240; an answer without it: as before)
  if (sp.aoe && +sp.aoe[1] > 0) return true;
  const a = spellAreas(), e = a && a[sp.name];
  return !!(e && (e.area || e.summon));
}
const placeRow = (sp, lvl) => boardPlaceable(sp) ? '<div class="nextrow"><span></span><button class="btn" data-act="boardplace" data-spell="'+esc(sp.name)+'" data-l="'+(+lvl || sp.level)+'"><span aria-hidden="true">📍</span> {{board.fx.place}}</button></div>' : '';
function boardPlace(name, lvl){
  const sp = spellBy(name), t = boardTable(); if (!sp || !t || !boardPlaceable(sp)) return;
  const dmg = (sp.dmg || [])[0];
  const pl = { c: window.SHEET.character ? window.SHEET.character.id : '', sp: sp.name, lvl: +lvl || sp.level, base: sp.level,
    sh: sp.aoe ? String(sp.aoe[0] || '').toLowerCase() : '', ft: sp.aoe ? +sp.aoe[1] || 0 : 0, origin: String(sp.origin || '').toLowerCase(),
    conc: !!sp.conc, save: sp.save ? ABIL[sp.save - 1] : '', dmg: dmg ? String(dmg.type || '').toLowerCase().split(' / ')[0] : '',
    // (#346: the save's DC and whether a success halves the damage, for the board's Ask for saves)
    dc: sp.save ? spellStats(sp).dc : 0, half: !!sp.save && (/half as much|half damage|half the damage/i.test(sp.text||'') || (!sp.level && !!D.potent)),
    // the D&D Beyond Extras that may be what this spell brings (Find Familiar's owl): its HP then stays on this sheet (P2-3 a)
    pets: (DATA.creatures || []).filter(c => !c.ws).slice(0, 6).map(c => ({ id: c.id, n: c.name, hp: c.hpMax })) };
  ls.set('dt-board-back', { t: t.id, u: location.pathname });
  const go = () => { location.href = '/board/' + t.id + '#place=' + encodeURIComponent(JSON.stringify(pl)); };
  if (DB && (remoteTimer || pushing)) pushPlay().then(go, go); else go();
}
