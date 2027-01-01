/* ============================================================================
   §8  ROLL FLOW — hit first, then damage; checks and saves. Rerolls are buttons you choose to press.
   An attack: attackGo() (rolls at once, or the attackSetup() mode step when asked for) → pickMode() → startAttack()
   (hit sheet, where rollAgain() can add a d20 for advantage / disadvantage) → rollDamage() (damage sheet), with
   riders (see Riders below) and boosts (§7) added from buttons on the cards. A check: rollCheck() → rollCheckMode().
   Defines: cur (the open attack) and checkRoll (the open check; only one is set at a time), the card builders and
   paint functions (paintCur, paintCheck), ob() / nb() / optRow() buttons, findW(), riders, AMMO and ammo helpers.
   Relies on: §4 dice and dock, §5 fx, §7 boosts, D / RES / MODS / WORD (§2), S / ui (§3), dieF / d20Dice / asDice /
   flipKeys (§6), G (§16, at run time), SPELL_W (§8b), ARROW_N, plainAmmo (§3), itemLeft / invQty (§11, at run time).
   Every sheet is shown "veiled" (a ? for each die) first, and its numbers are written in once the dice land.
   ============================================================================ */
let cur = null, checkRoll = null;

// ── Hit and check cards: d20 lines and rerolls ─────────────────────────────────────────────────────────────
// a plain die value
const dieB = v => '<b class="die">'+v+'</b>';
// A tooltip written for this card (CARD_G, §16): a tappable name whose bubble holds the explanation that used to sit on
// the card (#51, Menno 11 Nov: rider rows read like a rulebook). key: unique on the card; title: the bubble's title
// and the button's text unless label (html) is given; html: the body, card markup (<b>…</b>) turned into the bubble's
// own (**…**). extra: more attributes (aria-label).
function cardTip(key, title, html, label, extra){
  // (parsed in an inert document: a detached div's innerHTML still loads images and runs their onerror, #314)
  const t = new DOMParser().parseFromString(String(html || '').replace(/<b>(.*?)<\/b>/g, '**$1**').replace(/<br\s*\/?>/g, '\n'), 'text/html').body;
  CARD_G.set(key, ['{{plain:rolls.riders.tipKind}}', t.textContent.replace(/\s*\n\s*/g, '\n').trim()]);
  return '<button type="button" class="term" data-term="'+esc(title)+'" data-tip="'+esc(key)+'"'+(extra||'')+'>'+(label == null ? esc(title) : label)+'</button>';
}
// The "d20 [a, b] + bonus = total" line of a hit or check card. The die that counts is plain, the other is struck
// through. With advantage or disadvantage the two dice are one button whose tooltip says which counts and why (#51:
// "Rolled again with advantage: kept the higher die" left the card); screen readers still get that line (.vh).
// Halfling Luck and Inspiration rerolls keep their notes after the total.
// again: the second die came from "Roll again with advantage / disadvantage" (rollAgain), so the tooltip says so.
function d20Line(t, bonus, mode, label, again){
  const pickI = t.dice.length>1 && t.dice[0]===t.dice[1] ? 0 : t.dice.indexOf(t.pick);
  let dice = t.dice.map((v,i) => i===pickI ? dieF(v,'d20') : '<s class="die off'+(flipKeys.has('d20')?' flip':'')+'">'+v+'</s>').join(' ');
  const two = t.dice.length > 1 && (mode === 'adv' || mode === 'dis');
  if (two) {
    const title = mode === 'adv' ? (again ? '{{plain:rolls.d20.tipAgainAdv}}' : '{{plain:rolls.d20.tipAdv}}') : (again ? '{{plain:rolls.d20.tipAgainDis}}' : '{{plain:rolls.d20.tipDis}}');
    const other = t.dice[pickI === 0 ? 1 : 0], body = mode === 'adv' ? '{{plain:rolls.d20.tipHigh kept='+t.pick+' other='+other+'}}' : '{{plain:rolls.d20.tipLow kept='+t.pick+' other='+other+'}}';
    const sr = mode === 'adv' ? (again ? '{{rolls.d20.againAdvKept}}' : '{{rolls.d20.advantageKeptTheHigher}}') : (again ? '{{rolls.d20.againDisKept}}' : '{{rolls.d20.disadvantageKeptTheLower}}');
    dice = '<span class="dicetipw">'+cardTip('d20', title, body, dice).replace('class="term"', 'class="term dicetip"')+'</span><span class="vh">'+sr+'</span>';
  }
  const notes = [];
  if (t.luck.length) notes.push('{{rolls.d20.halflingLuck rolls='+esc(t.luck.join(', '))+'}}');
  if (t.insp) notes.push('{{rolls.d20.inspiration roll='+esc(t.insp)+'}}');
  return '<div class="ln"><span class="lb">'+esc(label||'{{plain:rolls.d20.toHit}}')+'</span><span class="dc">d20</span> '+dice+' <span class="mod">'+sgn(bonus)+'</span> = <b>'+(t.pick+bonus)+'</b>'+(notes.length?'<span class="rn">'+notes.join(', ')+'</span>':'')+'</div>';
}
// the d20 line before the roll lands: one "?" per die
function d20Veil(n, bonus, label){
  return '<div class="ln"><span class="lb">'+esc(label||'{{plain:rolls.d20.toHit}}')+'</span><span class="dc">d20</span> '+Array(n).fill('<b class="die q">?</b>').join(' ')+' <span class="mod">'+sgn(bonus)+'</span> = <b>?</b></div>';
}
// the exhaustion line on a hit or check card: "😫 Exhaustion 2 −4" ('' without a penalty)
const exhLine = pen => pen ? '<div class="ln exhln"><span class="lb">😫 {{rolls.check.exhaustion n='+S.exh+'}}</span><span class="mod">'+pen+'</span></div>' : '';
// a shared roll's answer (§23) as a d20() result: its two dice for advantage / disadvantage, else the one
const srvD20 = res => { const dice = res.d20 ? res.d20.dice.slice() : [res.vals[0][0]]; return { pick: res.d20 ? res.d20.pick : dice[0], dice, luck:[], lucked:[], insp:null }; };
// the kind a shared check is filed under (the Rolls list shows it with the label)
const checkKind = label => label === 'Initiative' ? 'init' : / save$/.test(label) ? 'save' : D.skills.some(s => s.name === label) ? 'skill' : 'check';
// which d20 counts for a mode
const pickOf = (dice, mode) => mode==='adv' ? Math.max(...dice) : mode==='dis' ? Math.min(...dice) : dice[0];
// superiority dice left
const sdLeft = () => D.superiorityDice ? D.superiorityDice.max - S.sd : 0;
// Halfling Luck applies: a natural 1 is showing and not yet rerolled
function canLuck(t){ return D.luck && t.pick===1 && t.dice.some((v,k)=>v===1 && !t.lucked.includes(k)); }
// Halfling Luck: reroll the 1 and keep the new die
function luckReroll(t, mode, n){
  const i = t.dice.findIndex((v,k)=>v===1 && !t.lucked.includes(k)); if (i<0) return;
  n = n || r(20); t.luck.push('1→'+n); t.dice[i] = n; t.lucked.push(i); t.pick = pickOf(t.dice, mode);
}
// spend Heroic Inspiration to reroll the lowest d20 (saved; the header chip updates)
function inspReroll(t, mode, n){
  if (!S.insp) return;
  const i = t.dice.indexOf(Math.min(...t.dice)), old = t.dice[i]; n = n || r(20);
  t.dice[i] = n; t.insp = old+'→'+n; t.pick = pickOf(t.dice, mode);
  S.insp = false; save(); afterPaint(paintRes);
  const c = $('#inspchip'); if (c) { c.className = 'chip ghost'; c.textContent = '{{plain:rolls.boosts.noneYet}}'; }
}
// Runs fn once the next frame has painted (#76): the sheet's own lists under the card (paintRes, paintUse) catch up
// after the card has answered the tap, instead of in the same frame.
const afterPaint = fn => requestAnimationFrame(() => setTimeout(fn, 0));
// ── Inspiration & Blessings box ────────────────────────────────────────────────────────────────────────────
// The roll the box belongs to: the open check, else the open attack. The box is closed on every new roll and
// stays open (t.boostOpen) while you use it on this roll.
const boostTgt = () => checkRoll || cur;
// The collapsible "Inspiration & Blessings" box on hit and check cards. items: [button, text] pairs or {html};
// falsy items are dropped, and no items means no box.
function boostBox(items){
  items = items.filter(Boolean); if (!items.length) return '';
  const t = boostTgt();
  return '<details class="bd boosts'+(t && t.boostOpen?' isopen':'')+'"'+(t && t.boostOpen?' open':'')+'><summary><span class="optlb">{{rolls.boosts.inspirationBlessings}}</span>'+(S.insp?'<span class="chip brass">{{rolls.boosts.ready}}</span>':'')+'<span class="chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span></summary><div class="boostlist">'
    + items.map(x => x.html || '<div class="opt"><span class="od">'+x[1]+'</span>'+x[0]+'</div>').join('') + '</div></details>';
}
// a boost's name as a tappable term (its tooltip from the glossary, §16), plain bold when there's none
const bterm = n => '<b>'+(G[n] ? '<button type="button" class="term" data-term="'+esc(n)+'">'+esc(n)+'</button>' : esc(n))+'</b>';
// Heroic Inspiration row for the boost box: Reroll if you have it, ➕ Add if not (the DM just gave it), nothing once used on this roll
const inspItem = (act, what, used) => used ? null : S.insp
  ? [ob(act,'{{rolls.boosts.reroll}}'), '{{rolls.boosts.rerollYourLowestUses term='+bterm('Heroic Inspiration')+' what='+what+'}}']
  : [ob('inspgain','{{rolls.boosts.add}}'), '{{rolls.boosts.fromTheDmAdd term='+bterm('Heroic Inspiration')+'}}'];
// Bless row for the boost box (save = word it for a saving throw)
const blessItem = save => [ob('boost','{{rolls.boosts.rollD4}}',' data-k="bless" data-s="4"'), (save ? '{{rolls.boosts.blessSave term='+bterm('Bless')+'}}' : '{{rolls.boosts.bless term='+bterm('Bless')+'}}')];
// Guidance row for the boost box
const guidanceItem = () => [ob('boost','{{rolls.boosts.rollD4}}',' data-k="guidance" data-s="4"'), '{{rolls.boosts.guidance term='+bterm('Guidance')+'}}'];
// Bardic Inspiration row: pick the bard's die (d6–d12, default d8), then roll
function bardItem(){
  const s = ui.bardDie || 8;
  return { html: '<div class="opt bardopt"><span class="od">{{rolls.boosts.bardPick term='+bterm('Bardic Inspiration')+'}}</span></div>'
    + '<div class="bardrow"><div class="seg bardseg" role="group" aria-label="{{attr:rolls.boosts.bardicInspirationDie}}">'+[6,8,10,12].map(d=>'<button data-act="bardsel" data-s="'+d+'" aria-pressed="'+(d===s)+'">d'+d+'</button>').join('')+'</div>'
    + ob('boost','{{rolls.boosts.rollD die='+s+'}}',' data-k="bardic" data-s="'+s+'"')+'</div>' };
}
// pick the bardic die size (remembered on this device) and repaint the open card with the box open
function bardSel(s){ ui.bardDie = s; saveUi(); const t = boostTgt(); if (t) t.boostOpen = true; if (checkRoll) paintCheck(false); else if (cur) paintCur([]); }
// mark Heroic Inspiration gained (from the DM, a nat 20 house rule, etc.): saved, and the open card repaints
function inspGain(){
  S.insp = true; save(); afterPaint(() => { paintRes(); paintUse(); });
  const c = $('#inspchip'); if (c) { c.className = 'chip brass'; c.textContent = '{{plain:rolls.boosts.haveIt}}'; }
  const t = boostTgt(); if (t) t.boostOpen = true;
  if (checkRoll) return paintCheck(false); if (cur) paintCur([]);
}
// Animated expand / collapse for the boost box (#76, 11 Nov: rebuilt to stay off layout and paint). The card sits on
// the bottom edge, so opening the box grows it upward. Before #76 the list's height, margin and padding were animated:
// every frame laid out and repainted the whole textured card, and the tap itself forced two layouts. Now the box
// opens (or, on closing, shuts) in one step, measured once, and the eye sees the same motion done with transforms:
// the whole card starts lowered by the height it gains (its top edge where it was) and rises to rest; whatever sits
// below the box (the next-step row) is held where it was by the opposite shift; the list is clipped to the gap that
// opens between them and fades in. Closing is the reverse, and the box shuts for real when it ends. A tap mid-way turns
// it round from where it is (DESIGN.md §4: interruptible). The toggle listener after it records the open state on the
// roll, so a repaint keeps it.
const boostFold = new WeakMap();   // details.boosts → { gain, f, anims } while it moves (f: 1 = shut, 0 = open)
document.addEventListener('click', e => {
  const sum = e.target.closest('details.boosts > summary'); if (!sum) return;
  e.preventDefault();
  const d = sum.parentElement, list = d.querySelector('.boostlist'), roll = d.closest('.roll'), st = boostFold.get(d);
  const opening = st ? st.to === 1 : !d.open;   // mid-way: turn round
  const h0 = roll && !st ? roll.offsetHeight : 0;   // read before any write, so this costs no layout
  d.classList.toggle('isopen', opening);
  const t = boostTgt(); if (t) t.boostOpen = opening;
  if (reduceMotion() || !list || !roll || !roll.animate) { if (st) st.anims.forEach(a => a.cancel()); boostFold.delete(d); d.open = opening; return; }
  // where it is now (mid-way: the eased progress so far), and how far the card's height changes
  let f = opening ? 1 : 0, gain;
  if (st) { const a = st.anims[0], p = a.effect.getComputedTiming().progress; f = p == null ? st.to : st.from + (st.to - st.from) * p; gain = st.gain; st.anims.forEach(x => x.cancel()); }
  else { d.open = !d.open; gain = Math.abs(roll.offsetHeight - h0); if (!opening) d.open = true; }   // one layout; a closing box stays open until it ends
  const to = opening ? 0 : 1, dur = Math.max(60, Math.round(220 * Math.abs(to - f)));
  // what moves: the card; what holds still: everything after the box (on the card, and after the box's ancestors in it)
  const after = []; for (let n = d; n && n !== roll; n = n.parentElement) for (let s = n.nextElementSibling; s; s = s.nextElementSibling) after.push(s);
  const L = list.offsetHeight, opt = { duration: dur, easing: EASE.out, fill: 'both' };
  const at = (k, g) => [k(f * g), k(to * g)];
  const anims = [roll.animate(at(v => ({ transform: 'translateY(' + v + 'px)' }), gain), opt),
    list.animate([{ opacity: 1 - f, clipPath: 'inset(0 0 ' + Math.min(L, f * gain) + 'px 0)' }, { opacity: 1 - to, clipPath: 'inset(0 0 ' + Math.min(L, to * gain) + 'px 0)' }], opt)]
    .concat(after.map(n => n.animate(at(v => ({ transform: 'translateY(' + (-v) + 'px)' }), gain), opt)));
  const me = { gain, from: f, to, anims }; boostFold.set(d, me);
  anims[0].onfinish = () => { if (boostFold.get(d) !== me) return; boostFold.delete(d);
    if (!opening) d.open = false;   // the card shrinks by exactly the shift it was showing, in the same frame
    anims.forEach(a => a.cancel()); };
});
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('boosts')) { const t = boostTgt(); if (t) t.boostOpen = e.target.open; } }, true);
// ── Option buttons ─────────────────────────────────────────────────────────────────────────────────────────
// a labelled row of options on a result card: items are [button, text] pairs, falsy ones dropped ('' if none left), or
// (#51, Menno 11 Nov) { b: button, name, tip, status, key } like the actions under Inspiration & Blessings: the name as
// a tappable term whose tooltip holds the explanation (cardTip; a glossary term when there's no tip), one short status
// line at most ("✓ advantage, it counts", "4 dice left") and the button on the right
const optName = x => x.tip ? cardTip(x.key || 'opt:'+x.name, x.name, x.tip) : bterm(x.name).slice(3, -4);
function optRow(label, items){ items = items.filter(Boolean); return items.length ? '<div class="bd optrow">'+(label?'<span class="optlb">'+label+'</span>':'')+items.map(x => Array.isArray(x)
  ? '<div class="opt"><span class="od">'+x[1]+'</span>'+x[0]+'</div>'
  : '<div class="opt orow"><span class="od"><b class="onm">'+optName(x)+'</b>'+(x.status ? '<span class="ost">'+x.status+'</span>' : '')+'</span>'+x.b+'</div>').join('')+'</div>' : ''; }
// Halfling Luck's row on a hit or check card: the name with its rule in a tooltip, and Reroll
const luckItem = () => ({ key: 'luck', name: 'Halfling Luck', tip: '{{rolls.attack.rolledA1Reroll}}', status: '{{rolls.attack.luckStatus}}', b: ob('luck','{{rolls.attack.luckReroll}}') });
// small option button (extra = more attributes, e.g. ' data-k="bless"')
const ob = (act, txt, extra) => '<button class="btn small" data-act="'+act+'"'+(extra||'')+'>'+txt+'</button>';
// primary "next step" button
const nb = (act, txt, extra) => '<button class="btn primary" data-act="'+act+'"'+(extra||'')+'>'+txt+'</button>';

// ── Attacks: mode step, hit, damage ────────────────────────────────────────────────────────────────────────
// Roll to hit with weapon (or spell attack) w. o: {mode, title, label, step, queue, n, sneak, savage, noMod}.
// Spends one piece of ammunition first (the picked magic ammo, else a plain one of the weapon's kind: arrow, bolt…) and adds automatic hit riders.
// The empty sheet slides in, then the burst and dice play, then the numbers are written in (unless the card
// was closed or replaced meanwhile).
let atkNo = 0;
function startAttack(w, o){
  const am = !w.spell && w.ammoKind ? ammoPick(w) : null;
  if (am) {   // magic ammunition: its bonus joins the shot, its extra damage becomes a rider, and one is used up
    S.spent = Object.assign({}, S.spent, {[am.name]: ((S.spent||{})[am.name]||0) + 1}); save(); paintRes();
    w = Object.assign({}, w, { hit: w.hit + am.bonus, dmgMod: w.dmgMod + am.bonus, xdmg: (w.xdmg||[]).concat(am.xdmg.map(x => Object.assign({src: am.name}, x))), ammoName: am.name });
    o = Object.assign({}, o, { label: (o.label ? o.label+', ' : '')+am.name });
  } else if (w.ranged && !w.spell && w.ammoKind) {   // plain ammunition of this weapon's kind (arrows, bolts, sling bullets, needles)
    const n = plainAmmo(w.ammoKind);
    if (n && itemLeft(n) > 0) { S.spent = Object.assign({}, S.spent, {[n]: ((S.spent||{})[n]||0) + 1}); if (n === ARROW_N) S.fired = (S.fired||0) + 1; save(); paintRes(); }
  }
  o = Object.assign({ tk: 'a' + (++atkNo) }, o);   // the turn this attack belongs to (turnNow): a combo's later attacks keep it (nextAttack)
  const me = cur = { w, o, mode:o.mode, t:d20(o.mode), hrid:{}, dmg:null, veil:'hit', exh: condPen('attack'), edge: !!o.edge && o.mode !== 'norm' }; checkRoll = null;
  ridersFor(w, cur, 'hit').filter(x => x.auto).forEach(x => applyRider(x, true, 'hit'));   // Sacred Weapon and the like
  const k = atkFx(w);
  paintCur([], true, 'next');   // 1. the empty sheet slides in from the right
  // 2. the server rolls (shared with the table, §23), 3. animations, 4. write the roll in
  // one shared roll: the d20 and the automatic hit riders' dice (a Bless-like d4), so the table's total is the server's
  const hk = Object.keys(me.hrid).filter(k => me.hrid[k].vals.length);
  // the last step may run after the card was closed or another roll opened (cur is then null or another roll's): it
  // reads the crit only while the card is still this one (#127: closing at once threw in curCrit)
  afterShared({ dice: [{n:1, s:20}].concat(hk.map(k => ({n: me.hrid[k].vals.length, s: me.hrid[k].die}))), mode: o.mode === 'norm' ? '' : o.mode,
      mod: w.hit + Object.values(me.hrid).reduce((t, x) => t + (x.flat || 0), 0) + me.exh, label: o.title && o.title !== w.name ? o.title+': '+w.name : (o.label || w.name), kind: 'attack' },
    (res, srv) => { if (cur !== me) return; if (res) { me.t = srvD20(res); hk.forEach((k, i) => { me.hrid[k].vals = res.vals[i + 1]; }); } me.srv = res ? res.srv : srv; },
    () => fx(k, () => { if (cur !== me) return; me.veil = null; flipKeys.add('d20'); paintLate(me, ['hit']); }, d20Dice(me.t), cur === me && curCrit() ? 'crit' : me.t.pick===1 ? 'fumble' : null));
}
// the burst an attack plays: its damage type's for a spell attack, a bow shot for ranged weapons, else a blade
const atkFx = w => w.spell ? (FX['el_'+String(w.dmgType||'').toLowerCase()] ? 'el_'+String(w.dmgType).toLowerCase() : 'spell') : w.ranged ? 'arrow' : 'slash';
// "Roll again with advantage / disadvantage" on a hit card rolled normal (m = 'adv' | 'dis'; Menno, 8 Nov): one more d20,
// keep the higher / lower. The new die is part of the same shared roll at a table (of: the attack's roll id, like a
// Halfling Luck reroll; its total uses the attack's own bonuses, so the table sees what that die makes) and is typed in
// with My own dice (§6c, withRoll asks). The card then reads as an advantage / disadvantage roll; a crit or a natural 1
// follows the kept die, and damage (not rolled yet: the buttons go once it is) doubles on a crit as usual.
function rollAgain(m){
  const c = cur, t = c && c.t;
  if (!t || c.dmg || c.veil || c.mode !== 'norm' || t.dice.length !== 1 || t.busy || (m !== 'adv' && m !== 'dis')) return;
  t.busy = true;   // a second tap while the server answers does nothing
  withRoll({ dice: [{n:1, s:20}], mod: curHit() - t.pick, label: (m === 'adv' ? '{{plain:rolls.attack.againAdvLabel}}' : '{{plain:rolls.attack.againDisLabel}}')+': '+c.w.name, kind: 'attack', of: c.srv && c.srv.id, again: m }, null, res => {
    t.busy = false; if (cur !== c) return;
    const v = res.vals[0][0];
    t.dice.push(v); t.pick = pickOf(t.dice, m); c.mode = m; c.again = true; c.view = 'hit'; flipKeys.add('d20');
    fx(null, () => paintLate(c, ['hit']), [{s:20, v}], curCrit() ? 'crit' : t.pick === 1 ? 'fumble' : null); });
}
// The same for a check or save (#51): one more d20 on the open check card, rolled normal with one die. Not on a death
// save (its outcome is applied as it lands).
function checkAgain(m){
  const k = checkRoll, t = k && k.t;
  if (!t || k.veil || k.ds || k.mode !== 'norm' || t.dice.length !== 1 || t.busy || (m !== 'adv' && m !== 'dis')) return;
  t.busy = true;
  withRoll({ dice: [{n:1, s:20}], mod: k.bonus + (k.exh || 0), label: (m === 'adv' ? '{{plain:rolls.attack.againAdvLabel}}' : '{{plain:rolls.attack.againDisLabel}}')+': '+k.label, kind: checkKind(k.label), of: k.srv && k.srv.id }, null, res => {
    t.busy = false; if (checkRoll !== k) return;
    const v = res.vals[0][0];
    t.dice.push(v); t.pick = pickOf(t.dice, m); k.mode = m; k.again = true; flipKeys.add('d20');
    fx(null, () => { if (checkRoll === k) { paintCheck(true); flipKeys.clear(); } }, [{s:20, v}], t.pick === 20 ? 'crit' : t.pick === 1 ? 'fumble' : null); });
}
// ── Aiming at an enemy (map mode, #248; spec: the project doc claude/map-mode-spec.md, "Dice") ─────────────────
// At a table with a fight running, the hit card of a shared attack offers "🎯 Aim at" with the DM's enemies by name
// (never a number). The server answers HIT or MISS against the enemy's AC, which it never sends, and the whole table sees
// it in the feed. Rerolls of the attack carry again (rollAgain, doLuck, doInsp, a boost or a hit rider), so the server
// decides the hit again (aimNote takes its answer). After a hit, the attack's damage lands on that enemy in the DM's fight.
// Aiming works before the damage roll and after it; a wrong target can be changed once, before damage has landed (#1216).
// Landing goes by the attack itself, not by the card on screen: aimWatch compares what the table has of its damage
// (aimSum) with what landed, four times a second, until nothing more is on its way. So a rider, a reroll or a slow
// answer that comes when the next attack is open already still lands, once.
// c.aim: {t: the table's id, list: [{id, n}] | null while asked, id, tn, hit, busy, err, pick: "Wrong target?" is open, moved,
// landed, tried: a total the server refused, lerr, landing, n: landings sent, wait: no new try before then, tm, idle}.
const aimOk = c => !!(c && c.srv && c.srv.id && c.srv.shared && c.srv.to !== 'self' && srActive() && window.SHEET.aim);
const AIMED = [];   // the last attacks with a c.aim, for an answer that comes when their card has gone (aimNote)
// asks the server; no answer in 10 s is an error (without a status), so a dead line never blocks the next try
const aimAsk = (c, what, body) => Promise.race([window.SHEET.aim(what, c.aim.t, c.srv.id, body), new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 10000))]);
const aimList = c => aimAsk(c, 'targets').then(r => { c.aim.list = (r && Array.isArray(r.targets) ? r.targets : []).slice(0, 12); });
function aimLoad(c){
  if (c.aim || c.veil || !c.t || !aimOk(c)) return;
  c.aim = { t: SR.table.id, list: null }; AIMED.push(c); if (AIMED.length > 8) AIMED.shift();
  if (c.srv.tn) { c.aim.id = c.srv.tg; c.aim.tn = c.srv.tn; c.aim.hit = c.srv.hit; return; }   // aimed with the roll itself (the board)
  aimList(c).catch(() => { c.aim.list = []; }).then(() => { if (c.aim.list.length) aimShow(c); });
}
// the server's answer to a later roll of an attack: its hit as it is now, against the enemy tg. A slow answer from before a
// change of target isn't about this enemy; one from after an aim or a change whose own answer is still on its way waits for that (note)
function aimNote(of, hit, tg){
  const c = AIMED.find(x => x.srv.id === of), a = c && c.aim; if (!a || typeof hit !== 'boolean') return;
  if (!a.tn || (tg && a.id && tg !== a.id)) { a.note = { tg, hit }; return; }
  a.hit = hit; aimWatch(c);
}
// draws its card again when it's the one on screen (never opens a closed one, or takes the place of another roll's card; after a running animation); else a message, if there is one, as a toast
function aimShow(c, msg, view){
  if (curUp(c)) { if (fxBusy) setTimeout(() => aimShow(c, msg, view), 300); else if (!c.veil && (!view || c.view === view)) paintCur([]); }
  else if (msg) playToast(msg, 'status', 6000);
}
// a MISS: against an enemy this attack is aimed at (#1326), or a natural 1, aimed or not (#1335). The way on is "Missed"; damage only when the DM rules otherwise, or
// for a cantrip whose miss does half
const aimMissed = c => !!c.t && c.t.pick === 1 || !!(c.aim && c.aim.tn && c.aim.hit === false);
// 2024 Potent Cantrip (SRD 5.2, School of Evocation): a cantrip's missed attack still does half its damage (#180)
const potentCan = c => { const s = D.potent === 2024 && c.w.spell && spellBy(c.w.name); return !!s && !s.level && !!c.t; };
// its target can still change: not changed before, and no damage on it (a hit's damage lands as soon as it's rolled; damage the
// table never got can't land anywhere)
const dmgShared = c => !!(c.dmg && c.dmg.srv && c.dmg.srv.shared);
const aimMay = c => { const a = c.aim; return !!a.tn && !a.moved && a.landed == null && !a.landing && !(c.dmg && (a.hit || !dmgShared(c))); };
// 🎯 tapped on an enemy: aims this attack at it, or changes a wrong target
function aimAt(id){
  const c = cur, a = c && c.aim; if (!a || a.busy || c.veil || !aimOk(c) || (a.tn && !(a.pick && aimMay(c) && Date.now() - a.pick > 400))) return;   // (400 ms: the second tap of a double tap on "Wrong target?")
  const t = (a.list || []).find(x => x.id === id); if (!t) return;
  a.busy = true; a.err = ''; paintCur([]);
  // (no answer: asked once more, the server gives the same one; it says which enemy it has, in case an earlier tap did arrive)
  const ask = () => aimAsk(c, 'target', { target: id, change: !!a.tn });
  ask().catch(e => e && e.status >= 400 && e.status < 500 ? Promise.reject(e) : ask()).then(r => { a.id = String(r.tg || id); a.tn = String(r.tn || t.n); a.hit = a.note && a.note.tg === a.id ? a.note.hit : !!r.hit; a.moved = !!r.moved; a.pick = false; a.tried = null; a.lerr = ''; },
    e => { a.err = (e && e.response && e.response.message) || '{{plain:rolls.aim.failed}}'; a.pick = false; })
    .then(() => { a.busy = false; aimShow(c, a.err); aimWatch(c); });
}
// "Wrong target?" (on: the enemies as they are now, without this one) and its Cancel
function aimPick(on){
  const c = cur, a = c && c.aim; if (!a || a.busy || !aimMay(c)) return;
  a.err = ''; a.pick = false; if (!on) return paintCur([]);
  a.busy = true; paintCur([]);
  aimList(c).then(() => { a.list = a.list.filter(t => a.id ? t.id !== a.id : t.n !== a.tn); a.pick = a.list.length ? Date.now() : 0; if (!a.pick) a.err = '{{plain:rolls.aim.nobodyElse}}'; }, () => { a.err = '{{plain:rolls.aim.failed}}'; })
    .then(() => { a.busy = false; aimShow(c); });
}
// the hit card's line, and the damage card's until damage lands: the result once aimed, else the enemies to aim at
function aimHtml(c){
  const a = c.aim; if (!a || c.veil) return '';
  const err = a.err ? '<div class="srmark" role="status">'+esc(a.err)+'</div>' : '', pick = a.pick && aimMay(c);
  if (a.tn && !pick) return '<div class="srmark aimres '+(a.hit ? 'hit' : 'miss')+'"><span role="status">🎯 '+esc(a.tn)+': <b>'+(a.hit ? '{{rolls.aim.hit}}' : '{{rolls.aim.miss}}')+'</b></span>'
    + (aimMay(c) ? '<button type="button" class="linkbtn" data-act="aimpick"'+(a.busy ? ' disabled' : '')+'>{{rolls.aim.wrong}}</button>' : '')+'</div>' + err;
  // (damage that never reached the table can't land: nothing to aim)
  if (!a.list || !a.list.length || (c.dmg && !dmgShared(c))) return err;
  return '<div class="ln aimrow"><span class="lb">🎯 '+(pick ? '{{rolls.aim.aimInstead}}' : '{{rolls.aim.aimAt}}')+'</span><span class="aimbtns">'
    + a.list.map(t => '<button type="button" class="btn small" data-act="aim" data-id="'+esc(t.id)+'"'+(a.busy ? ' disabled' : '')+'>'+esc(t.n)+'</button>').join(' ')
    + (pick ? '<button type="button" class="linkbtn" data-act="aimkeep"'+(a.busy ? ' disabled' : '')+'>{{rolls.aim.keep}}</button>' : '') + '</span></div>' + err;
}
// the damage card's line: what landed on the enemy (or why it didn't)
function aimDmgHtml(c){
  const a = c.aim; if (!a || !a.tn || !a.hit) return aimHtml(c);
  if (a.lerr) return '<div class="srmark" role="status">'+esc(a.lerr)+'</div>';
  return a.landed != null ? '<div class="srmark aimres hit" role="status">💥 {{rolls.aim.landed n='+(+a.landed)+' name='+esc(a.tn)+'}}</div>' : '';
}
// the roll that later damage belongs to: the attack itself (the server counts by it), else the damage roll
const dmgOf = c => (c.srv && c.srv.shared ? c.srv : c.dmg && c.dmg.srv) || c.srv || {};
// what the table has of an attack's damage: tv on the damage and on each rider, the dice as the table saw them. A rider still
// on its way or one that stayed on this device has none and doesn't count (yet); a reroll the table never got isn't in them
const aimSum = c => { const d = c.dmg; return Math.max(0, sum(d.tv || d.wd) + d.flat + Object.values(d.rid || {}).reduce((t, x) => t + (x.tv ? sum(x.tv) + (x.flat || 0) : 0), 0)); };
const aimSent = res => !!(res && res.srv && res.srv.shared);
// watches one aimed attack until its damage has landed and nothing is on its way: 5 s quiet, 5 minutes at most. Every
// redraw of its card starts it again
function aimWatch(c){
  const a = c.aim; if (!a || !a.tn) return;
  a.idle = 0; if (a.tm) return;
  const end = Date.now() + 300000;
  a.tm = setInterval(() => {
    aimLand(c); const d = c.dmg;
    a.idle = a.landing || a.busy || a.wait > Date.now() || (d && (!d.srv || d.wait || Object.values(d.rid || {}).some(x => x.wait))) ? 0 : a.idle + 1;
    if (a.idle > 20 || Date.now() > end) { clearInterval(a.tm); a.tm = 0; }
  }, 250);
}
// lands what the table has of an attack's damage, when that isn't what landed. A total the server refuses isn't sent
// again; without an answer it is, after 3 s (a total, not an addition: sent twice it counts once)
function aimLand(c){
  const a = c.aim, d = c.dmg; if (!a || !a.tn || !a.hit || a.busy || a.landing || !d || !d.srv || a.wait > Date.now() || !aimOk(c)) return;
  const show = () => aimShow(c, a.lerr, 'dmg');
  if (!dmgShared(c)) { if (!a.lerr) { a.lerr = '{{plain:rolls.aim.landFailed}}'; show(); } return; }
  const n = aimSum(c); if (n === a.landed || n === a.tried) return;
  a.landing = true;
  aimAsk(c, 'land', { dmg: n, n: a.n = (a.n || 0) + 1 }).then(r => { a.landed = +r.dealt; if (r.tn) a.tn = String(r.tn); a.tried = a.landed === n ? null : n; a.lerr = ''; }, e => {
    const no = e && (e.status === 400 || e.status === 404), was = a.lerr;
    a.lerr = (no && e.response && e.response.message) || '{{plain:rolls.aim.landFailed}}'; if (no) a.tried = n; else a.wait = Date.now() + 3000;
    return was === a.lerr; }).then(same => { a.landing = false; if (same !== true) show(); });
}
// current attack total: d20 + weapon bonus + hit riders + boosts
const curHit = () => cur.t.pick + cur.w.hit + riderSum(cur.hrid) + boostSum(cur) + (cur.exh || 0);
// current attack is a natural 20
// a critical hit: a natural 20, or 19 / 18 with Improved / Superior Critical (weapons and unarmed strikes, not spells)
const curCrit = () => !!cur.t && cur.t.pick >= (cur.w && !cur.w.spell ? (D.critMin || 20) : 20);
// current damage total (weapon dice + modifier + damage riders)
// damage never goes below 0 (a −3 bow rolling a 2 did "−1 damage"; edge-case hunt, 1 Nov 2026)
const curDmg = () => { const d = cur.dmg; return Math.max(0, sum(d.wd) + d.flat + riderSum(d.rid)); };
// Roll damage for the current attack: variant 'two' uses the versatile die. Dice double on a crit; Great Weapon
// Fighting and automatic damage riders (Rage…) apply. Same veil → burst → numbers sequence as the hit.
function rollDamage(variant){
  const w = cur.w, mult = curCrit() ? 2 : 1;
  const p = parseDice(variant==='two' && w.versatile ? w.versatile : w.dice);
  cur.view = 'dmg';
  cur.dmg = { variant, p, mult, wdie: p.n ? (p.n*mult)+'d'+p.d : '', wd:rollDice(p.n*mult, p.d), alt:null, flat: cur.o.noMod ? Math.min(0,w.dmgMod) : w.dmgMod, rid:{} };
  // Great Weapon Fighting: melee, held in two hands → 1s and 2s on the weapon dice count as 3
  cur.dmg.gwf = D.feats.includes('Great Weapon Fighting') && !w.ranged && !w.spell && (w.twoHanded || variant === 'two');
  if (cur.dmg.gwf) cur.dmg.raw = cur.dmg.wd.slice(), cur.dmg.wd = cur.dmg.wd.map(v => Math.max(3, v));
  ridersFor(w, cur, 'dmg').filter(x => x.auto && freeNow(x)).forEach(x => applyRider(x, true, 'dmg'));
  const me = cur, d = me.dmg; me.veil = 'dmg';
  paintCur([], false, 'next');
  // one shared roll: the weapon dice (Great Weapon Fighting counts 1s and 2s as 3) and the automatic riders' dice
  const auto = Object.values(d.rid), rk = Object.keys(d.rid).filter(k => d.rid[k].vals.length);
  afterShared({ dice: [Object.assign({n: d.wd.length, s: p.d}, d.gwf && p.d > 3 ? {min: 3} : {})].concat(rk.map(k => ({n: d.rid[k].vals.length, s: d.rid[k].die}))),
      mod: d.flat + Object.values(d.rid).reduce((t, x) => t + (x.flat || 0), 0), label: w.name+(variant === 'two' ? ' ({{plain:rolls.attack.twoHanded2}})' : ''), kind: 'damage', of: me.srv && me.srv.id },
    (res, srv) => { d.srv = (res ? res.srv : srv) || {}; if (!res) return aimWatch(me);   // (kept also when the next attack is open: it may have to land)
      const raw = res.vals[0]; if (d.gwf) { d.raw = raw.slice(); d.wd = raw.map(v => Math.max(3, v)); } else d.wd = raw;
      rk.forEach((k, i) => { if (d.rid[k]) d.rid[k].vals = res.vals[i + 1]; });
      if (aimSent(res)) { d.tv = d.wd.slice(); auto.forEach(x => { x.tv = x.vals.slice(); }); }
      aimWatch(me); },
    () => fx(w.spell && FX['el_'+String(w.dmgType||'').toLowerCase()] ? 'el_'+String(w.dmgType).toLowerCase() : 'impact', () => { if (cur !== me) return; me.veil = null; flipKeys.add('wd'); paintLate(me, ['dmg']); }, asDice(d.gwf && d.raw ? d.raw : d.wd, p.d), mult>1 ? 'crit' : null));
}
// Savage Attacker: roll the weapon dice again and keep the better set (once per damage roll)
function savageReroll(){
  const d = cur && cur.dmg, me = cur; if (!d || d.alt || d.savBusy) return; d.savBusy = d.wait = true;   // a second tap while the server answers does nothing
  withRoll({ dice: [Object.assign({n: d.p.n*d.mult, s: d.p.d}, d.gwf && d.p.d > 3 ? {min: 3} : {})], label: 'Savage Attacker', kind: 'damage', of: dmgOf(me).id }, null, res => {
    d.savBusy = d.wait = false; let alt = res.vals[0]; if (d.gwf) alt = alt.map(v => Math.max(3, v));
    if (sum(alt) > sum(d.wd)) { d.alt = d.wd; d.wd = alt; } else d.alt = alt;
    if (aimSent(res) && d.tv && sum(alt) > sum(d.tv)) d.tv = alt.slice();
    aimWatch(me);
    if (cur !== me) return; flipKeys.add('wd'); fx('savage', () => paintLate(me, ['dmg']), asDice(alt, d.p.d)); });
}
// The attack sheet's HTML for its current step (cur.view: hit, or damage once rolled). anim lists the totals
// ('hit', 'dmg') written in fresh this time. The hidden [data-flow] marker tells rollView that an attack card is up.
function curSheetHtml(anim){
  const c = cur, w = c.w, o = c.o, d = c.dmg;
  const view = (c.view==='hit' && c.t) || !d ? 'hit' : 'dmg';
  const modeTxt = c.t && view==='hit' ? (c.mode==='adv'?' {{rolls.attack.advantage}}':c.mode==='dis'?' {{rolls.attack.disadvantage}}':'') : '';
  let h = '<span hidden data-flow></span><div class="head"><span class="title">'+esc((o.title||w.name)+modeTxt)+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.attack.close}}">×</button></div>';
  const veil = c.veil === view;   // veil: the sheet is up, the dice aren't rolled yet
  if (view==='hit') {
    const miss = !veil && aimMissed(c);   // (the table or the die knows: no question any more)
    h += '<div class="stepnote hitc">'+(!miss ? '{{rolls.attack.step1DidIt}}' : '{{rolls.attack.step1Miss}} '+(potentCan(c) ? '{{rolls.attack.potentMiss}}' : d || c.t.pick === 1 ? '' : '{{rolls.attack.missUnless}}'))+(veil?'':curCrit()?'<br>'+(c.t.pick===20 ? '{{rolls.attack.aNatural20Always}}' : '{{rolls.attack.critRangeHits n='+c.t.pick+'}}'):c.t.pick===1?'<br>{{rolls.attack.aNatural1Always}}':'')+(w.byWeapon ? '<br>{{rolls.attack.weaponToo}}' : '')+'</div>';
    if (o.label) h += '<div class="sub">'+esc(o.label)+(o.step?', '+o.step:'')+'</div>';
    if (o.why) h += o.why;   // rolled with advantage / disadvantage by itself (attackGo): the conditions or feature that say so
    h += '<div class="nums"><span class="n hitn'+(anim.includes('hit')?'':' still')+'">'+(veil?'?':curHit())+'<small>{{rolls.attack.toHitVsAc}}</small></span>'
      + (veil ? '' : curCrit() ? '<span class="flag">'+(c.t.pick===20 ? '{{rolls.attack.natural20ACrit}}' : '{{rolls.attack.critRange n='+c.t.pick+'}}')+'</span>' : c.t.pick===1 ? '<span class="flag">{{rolls.attack.natural1AMiss}}</span>' : '') + '</div>';
    let bd = veil ? d20Veil(c.t.dice.length, w.hit) : d20Line(c.t, w.hit, c.mode, '', c.again);
    bd += riderLines(c.hrid);
    bd += boostLines(c) + exhLine(c.exh);
    if (!veil) bd += srMark(c.srv) + aimHtml(c);
    h += '<div class="bd hitl">'+bd+'</div>';
    if (veil) { /* options appear once the roll is in */ }
    else if (!d) {
      h += optRow('{{rolls.attack.rerolls}}', [canLuck(c.t) && luckItem()]);
      h += againRow(c) + firstDieBtn(c, 'atkfirst');
      h += riderRows(w, c, 'hit');
      h += castOfferRow(w);   // a spell attack just cast: its class's after-cast offer (Wild Magic Surge, §8c)
      h += boostBox([inspItem('inspre','d20'), !hasBoost(c,'bless') && blessItem(), !hasBoost(c,'bardic') && bardItem()]);
      const more = o.queue && o.queue.length;
      // a spell with no damage of its own (True Strike below level 5: the weapon does it, #1261), and nothing that adds some
      if (!more && w.spell && !parseDice(w.dice).n && !w.dmgMod && !ridersFor(w, c, 'dmg').length) return h + '<div class="nextrow navrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
      // (#1326: after a MISS "Missed" is the main button, on the right, and damage a plain one on the left)
      const over = miss && !potentCan(c), dmgB = (txt, v) => '<button class="btn'+(over ? '' : ' primary')+'" data-act="rolldmg" data-v="'+v+'">'+txt+'</button>';
      const no = '<button class="btn'+(over ? ' primary' : '')+'" data-act="'+(more?'nextatk':'close')+'">'+(more?'{{rolls.attack.missedNext}}':'{{rolls.attack.missed}}')+'</button>';
      const yes = '<span class="dmgbtns">'+(w.versatile ? dmgB('{{rolls.attack.oneHanded}}', 'main')+dmgB('{{rolls.attack.twoHanded}}', 'two') : dmgB('{{rolls.attack.rollDamage}}', 'main'))+'</span>';
      h += '<div class="nextrow navrow'+(over ? ' miss' : '')+'">'+(over ? yes+no : no+yes)+'</div>';
    } else {
      h += '<div class="nextrow navrow"><span></span><button class="btn" data-act="rollview" data-v="dmg">'+navLabel('next','{{rolls.attack.damageRoll}}')+'</button></div>';
    }
  } else {
    const potent = potentCan(c);
    h += '<div class="stepnote dmgc"><b>💥 '+(c.t?'{{rolls.attack.step2}} ':'')+'{{rolls.attack.damage}}</b> '+(potent ? (veil ? '{{rolls.attack.potentMiss}}' : '{{rolls.attack.potentMissHalf half='+Math.floor(curDmg()/2)+'}}') : w.byWeapon ? '{{rolls.attack.weaponToo}}' : '{{rolls.attack.onlyIfItHit}}')+'</div>';
    if (o.label) h += '<div class="sub">'+esc(o.label)+(o.step?', '+o.step:'')+'</div>';
    // a spell without damage dice has no line of its own: only what adds to it, and the total wears that type (#1261)
    const own = !w.spell || d.wd.length || d.flat, type = own ? w.dmgType : (Object.values(d.rid||{})[0] || {}).type || w.dmgType;
    h += '<div class="nums"><span class="n dmgn'+(anim.includes('dmg')?'':' still')+'">'+(veil?'?':curDmg())+'<small>'+(dmgIcon(type) ? dmgIcon(type)+' ' : '')+'<button type="button" class="term dt" data-term="'+esc(dmgTerm(type))+'">'+esc((type||'{{plain:rolls.attack.unknownType}}').toLowerCase())+'</button>'+(Object.values(d.rid||{}).some(x => x.type && x.type.toLowerCase() !== String(type||'').toLowerCase() && (x.vals.length || x.flat)) ? ' {{rolls.attack.more}}' : ' {{rolls.attack.afterType}}')+'</small></span>'
      + (curCrit() ? '<span class="flag">{{rolls.attack.critDiceDoubled}}</span>' : '') + '</div>';
    if (veil) {
      if (own) h += '<div class="bd dmgl"><div class="ln"><span class="lb">'+esc(d.variant==='two'?'{{plain:rolls.attack.twoHanded2}}':w.name)+'</span><span class="dc">'+d.wdie+'</span> '+d.wd.map(()=>'<b class="die q">?</b>').join(' + ')+' <span class="mod">'+sgn(d.flat)+'</span> = <b>?</b></div></div>';
      return h;
    }
    let bd = !own ? '' : '<div class="ln hang"><span class="lb">'+esc(d.variant==='two'?'{{plain:rolls.attack.twoHanded2}}':w.name)+'</span><span class="lnv"><span class="dc">'+d.wdie+'</span> '+d.wd.map(v=>dieF(v,'wd')).join(' + ')+' <span class="mod">'+sgn(d.flat)+'</span> = <b>'+(sum(d.wd)+d.flat)+'</b></span>'
      + (d.alt ? '<span class="rn">{{rolls.attack.savageRerolled kept='+sum(d.wd)+' other='+sum(d.alt)+'}}</span>' : '') + '</div>';
    if (d.gwf && d.raw && d.raw.some(v => v < 3)) bd += '<div class="ln"><span class="rn lnote" style="padding-left:0;flex-basis:auto">{{rolls.attack.greatWeaponFightingRolled rolls='+d.raw.join(', ')+'}}</span></div>';
    bd += riderLines(d.rid) + srMark(d.srv) + (veil ? '' : aimDmgHtml(c));
    if (d.insp) bd += '<div class="ln"><span class="lb">{{rolls.attack.inspiration}}</span><span class="rn lnote" style="padding-left:0;flex-basis:auto">{{rolls.attack.rerolledADie roll='+esc(d.insp)+'}}</span></div>';
    h += '<div class="bd dmgl">'+bd+'</div>';
    h += riderRows(w, c, 'dmg');
    h += castOfferRow(w);
    h += optRow('{{rolls.attack.rerolls}}', [D.savage && o.savage!==false && !d.alt && { key: 'savage', name: 'Savage Attacker', tip: '{{rolls.attack.rerollTheWeaponDice}}', status: '{{rolls.riders.oncePerStatus once='+'turn'+'}}', b: ob('savage','{{rolls.attack.savageReroll}}') }]);
    // (Heroic Inspiration rerolls a damage die: only when there is one, #392)
    h += boostBox([d.wd.length || Object.values(d.rid||{}).some(x => x.vals && x.vals.length) ? inspItem('inspdmg','{{rolls.attack.damageDie}}', d.insp) : null]);
    const next = o.queue && o.queue.length ? nb('nextatk','{{rolls.attack.next label='+esc(o.queue[0].label)+'}}') : '<button class="btn done" data-act="close">'+WORD.ok+'</button>';
    h += '<div class="nextrow navrow">'+(c.t ? '<button class="btn" data-act="rollview" data-v="hit">'+navLabel('back','{{rolls.attack.hitRoll}}')+'</button>' : '<span></span>')+next+'</div>';
  }
  return h;
}
// The "Roll again with advantage / disadvantage" buttons on a card rolled normal with one d20 (attacks: rollAgain;
// checks and saves: checkAgain, #51), until damage is rolled; '' otherwise (already two dice, or advantage /
// disadvantage known before the roll). Side by side under "Advantage or disadvantage?" (Menno, 11 Nov): "With
// advantage" / "With disadvantage", and "Advantage" / "Disadvantage" where those don't fit (app.css, a container query
// on the row); screen readers hear the whole "Roll again with advantage". act: the buttons' data-act.
const againBtns = (act, t) => !t || t.dice.length !== 1 ? '' : '<div class="bd againrow"><span class="optlb">{{rolls.attack.againTitle}}</span>'
  + '<div class="againbtns"><button class="btn" data-act="'+act+'" data-m="adv" aria-label="{{attr:rolls.attack.againAdvAria}}"><span aria-hidden="true">⬆️</span> <span class="aglong">{{rolls.attack.againAdv}}</span><span class="agshort">{{rolls.attack.againAdvShort}}</span></button>'
  + '<button class="btn" data-act="'+act+'" data-m="dis" aria-label="{{attr:rolls.attack.againDisAria}}"><span aria-hidden="true">⬇️</span> <span class="aglong">{{rolls.attack.againDis}}</span><span class="agshort">{{rolls.attack.againDisShort}}</span></button></div></div>';
const againRow = c => c.mode !== 'norm' ? '' : againBtns('atkagain', c.t);
// is attack c the card on screen (not closed, and no spell's or other roll's card in its place)?
const curUp = c => cur === c && !$('#dock').hidden && !!$('#dock .roll [data-flow]');
// the redraw at the end of an animation: only its own card, still on screen (#1311: a spell cast meanwhile lost its card)
function paintLate(c, anim){ if (curUp(c)) paintCur(anim); }
// redraw the attack card for its current step; fresh = a new sheet rather than a repaint, trans = how it slides in
function paintCur(anim, fresh, trans){ const h = curSheetHtml(anim); showRoll(h, !fresh, trans); flipKeys.clear(); if (cur) { aimLoad(cur); aimWatch(cur); } }
// The sheet beside this one in the flow (left swipe = next, right = previous), for the swipe peek; null if none.
function rollPeek(dir){
  if (!cur || cur.veil || !$('#dock .roll [data-flow]')) return null;
  const now = (cur.view==='hit' && cur.t) || !cur.dmg ? 'hit' : 'dmg', v = dir==='left' ? 'dmg' : 'hit';
  if (v===now || (v==='hit' && !cur.t) || (v==='dmg' && !cur.dmg)) return null;
  const keep = cur.view; cur.view = v; const h = curSheetHtml([]); cur.view = keep; return h;
}
// Switch between the hit and damage steps without rerolling (v = 'hit' / 'dmg'). Returns false when there's
// nothing to switch to, so a swipe can rubber-band instead.
function rollView(v){
  if (!cur || !$('#dock .roll [data-flow]')) return false;
  if (v==='hit' && !cur.t) return false;
  if (v==='dmg' && !cur.dmg) return false;
  const now = (cur.view==='hit' && cur.t) || !cur.dmg ? 'hit' : 'dmg';
  if (now===v) return false;
  cur.view = v; paintCur([], false, v==='hit' ? 'prev' : 'next');
  return true;
}
// swipe direction → step: right = back to the hit, left = on to the damage
function rollNav(dir){ return dir==='right' ? rollView('hit') : rollView('dmg'); }
// ── How are you rolling? (advantage · normal · disadvantage) ────────────────────────────────────────────────
// The three option cards say only the mode and one plain line of what to roll, so they stay two lines. This roll's
// own reasons for advantage / disadvantage go in tooltips, opened from one line under the cards ("When might you
// have advantage or disadvantage?"): glossary entries made for this roll, keyed "When: <mode> · <what>".
const MODE_PLAIN = { adv: '{{rolls.mode.rollTwoD20sKeep}}', norm: '{{rolls.mode.rollOneD20}}', dis: '{{rolls.mode.rollTwoD20sKeep2}}' };
// One option card. act + attrs: the card's data-act and data-* attributes (attacks and checks differ).
// suggest: the mode the character's conditions point to (§12b condHint) gets a ring and a "suggested" tag
const modeOpt = (m, icon, t, act, attrs, suggest) => '<button class="restopt atkopt '+m+(m==='norm'?' last':'')+(suggest===m?' suggest':'')+'" data-act="'+act+'" data-m="'+m+'"'+attrs+'><b>'+icon+' '+t+'</b><span>'+MODE_PLAIN[m]+'</span>'+(suggest===m?'<em class="sugtag">{{rolls.mode.suggested}}</em>':'')+'</button>';
// The line under the cards: the reasons (". "-separated text per mode) as tooltips for this roll (what).
function modeWhen(what, advWhy, disWhy){
  const term = (t, why) => { const r = String(why || '').split(/\.\s+|\.$/).map(x => x.trim()).filter(Boolean); if (!r.length) return '';
    const key = '{{plain:rolls.mode.bubbleTitle what='+t.toLowerCase()+'}}'; G[key] = [t, '{{plain:rolls.mode.bubbleBody what='+t.toLowerCase()+' list='+r.map(x => '• '+x).join('\n')+'}}'];
    return '<button type="button" class="term" data-term="'+esc(key)+'">'+t.toLowerCase()+'</button>'; };
  const a = term('Advantage', advWhy), d = term('Disadvantage', disWhy);
  return a || d ? '<p class="small atkwhen">{{rolls.mode.whenMightYouHave terms='+[a, d].filter(Boolean).join(' or ')+'}}</p>' : '';
}
// What the sheet already knows about this attack's advantage: { mode, html }. mode: 'adv' / 'dis' from the conditions
// (Poisoned, Prone, Invisible…, §12b) and from class features that give advantage right now (advNow: Reckless Attack
// switched on), 'norm' when an advantage and a disadvantage cancel out, null when nothing says either. Any disadvantage
// still cancels a feature's advantage (one of each = a normal roll). html: the lines that say why (condnote).
// Passive features count like conditions (#189, condHint with w: "✨ <feature>: advantage" sets the roll, a 💡 line
// when it only counts sometimes); hint: the 💡 lines alone, for a roll nothing else changes; edge: the mode came from
// such a feature, so the hit card offers "Count the first die only".
function knownMode(w){
  const ch = condHint('attack', '', w);
  const now = MODS.map(m => m.advNow ? m.advNow(w) : '').filter(Boolean);
  const mode = now.length ? (ch.mode === 'dis' || ch.mode === 'norm' ? 'norm' : 'adv') : ch.mode;
  const nowHtml = now.length ? '<div class="condnote">'+now.map(t => '<span>{{rolls.setup.featureAdvantage what='+esc(t)+'}}</span>').join('')+'</div>' : '';
  return { mode, html: ch.html + nowHtml, hint: ch.hint, edge: ch.edge && !now.length };
}
// A choice that has to be made before the d20 is rolled: magic ammunition with some left to pick from, or a class
// feature's own setup row (💢 Go reckless: Reckless Attack is declared before the first attack, not after seeing it).
const preRoll = w => ammoChoices(w).some(a => a.left > 0) || MODS.some(m => m.setupRows && (m.setupRows(w) || []).length);
// The Attack button (weapons, spell attacks, custom actions). Rolls at once (Menno, 8 Nov: the Advantage / Normal /
// Disadvantage question was one extra tap on every attack): normal, or with the advantage or disadvantage the sheet
// already knows (knownMode), and the hit card then offers "Roll again with advantage / disadvantage" (rollAgain).
// The old question (attackSetup) still comes when this device asks for it (☰ → Dice rolling, ui.askAdv) or when
// something has to be chosen before the roll (preRoll).
function attackGo(name){
  const w = findW(name); if (!w) return;
  if (ui.askAdv || preRoll(w)) return attackSetup(name);
  const kn = knownMode(w);
  pickMode(kn.mode || 'norm', name, kn.mode ? kn.html : kn.hint, kn.edge);
}
// Step 0 for an attack: pick how you roll (advantage / normal / disadvantage, with reasons that fit this weapon),
// and the ammunition when there's magic ammo for it. One tap on a mode rolls (pickMode). Clears any open roll.
// Shown by attackGo when this device asks every time or a choice comes before the roll; the tests call it directly.
function attackSetup(name, again){
  const w = findW(name); if (!w) return;
  cur = null; checkRoll = null;
  const am = ammoChoices(w), pick = ammoPick(w);
  // Normal is highlighted as the usual pick; Disadvantage gets its own warning colour
  const kn = knownMode(w), sug = kn.mode;
  // A Barbarian (level 2+, Reckless Attack) who hasn't gone reckless this turn: the Advantage card becomes 💢 Go reckless (its own icon)
  // (one tap switches Reckless Attack on and rolls with advantage), with the rule on hover and as a tappable term
  // under the cards (Menno, 8 Nov). Other advantage (hidden, an ally's Help…) still comes from "Roll again with
  // advantage" on the hit card. Otherwise a class feature's own choices before the roll show as a row (setupRows).
  const reck = !!(D.reckless && !S.active.reckless && recklessOK(w));
  const setup = reck ? '' : optRow('', MODS.flatMap(m => m.setupRows ? m.setupRows(w) : []));
  const opt = (m, icon, t, extra) => modeOpt(m, icon, t, 'atkmode', ' data-w="'+esc(w.name)+'"'+(extra || ''), sug);
  const reckTerm = '<button type="button" class="term" data-term="Reckless Attack">Reckless Attack</button>';
  const advWhy = w.spell ? '{{plain:rolls.setup.hiddenOrTheTarget}}' : [MODS.map(m => m.advNote ? m.advNote(w) : '').filter(Boolean).join('. '), '{{plain:rolls.setup.hiddenOrTheTarget}}', w.mastery === 'Vex' ? '{{plain:rolls.setup.vexFromYourLast}}' : ''].filter(Boolean).join('. ')+(saOK(w)?'. {{plain:rolls.setup.sneakOn}}':'');
  const disWhy = w.spell ? (w.ranged ? '{{plain:rolls.setup.anEnemyWithin1}}' : '{{plain:rolls.setup.youCanTSee}}') : '{{plain:rolls.setup.beyondNormalRangeOr}}'+(saOK(w)?'. No Sneak Attack.':'');
  showRoll('<div class="head"><span class="title">'+esc(w.name)+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.setup.close}}">×</button></div>'
    + (am.length ? '<div class="ammopick"><span class="optlb">{{rolls.setup.ammunition}}</span><div class="chips">'
        + [{name:'', label:'{{rolls.setup.plainS ammo='+w.ammoKind.toLowerCase()+'}}', left: plainAmmo(w.ammoKind) ? itemLeft(plainAmmo(w.ammoKind)) : null}].concat(am.map(a => ({name:a.name, label:a.name, left:a.left})))
          .map(a => '<button class="chip toggle'+((pick ? pick.name : '') === a.name ? ' on' : '')+'" data-act="ammo" data-w="'+esc(w.name)+'" data-n="'+esc(a.name)+'" aria-pressed="'+((pick ? pick.name : '') === a.name)+'"'+(a.left === 0 ? ' disabled' : '')+'>'+esc(a.label)+(a.left != null ? ' <span class="cost">'+a.left+'</span>' : '')+'</button>').join('')
        + '</div>'+(pick ? '<p class="small" style="margin:6px 0 0">'+ammoNote(pick)+'</p>' : '')+'</div>' : '')
    + '<div class="stepnote">{{rolls.setup.howAreYouRolling}}</div>' + kn.html + setup
    + '<div class="restpick atkpick">'
    + (reck ? opt('adv','💢','{{rolls.setup.goReckless}}',' data-reck="1" title="{{attr:rolls.setup.recklessTitle}}"') : opt('adv','⬆️','{{rolls.setup.advantage}}'))
    + opt('norm','🎯','{{rolls.setup.normal}}') + opt('dis','⬇️','{{rolls.setup.disadvantage}}')
    + '</div>' + (reck ? '<p class="small atkwhen">{{rolls.setup.recklessNote term='+reckTerm+'}}</p>' : '') + modeWhen(w.name, advWhy, disWhy)
    , again);
}
// ── Magic ammunition ───────────────────────────────────────────────────────────────────────────────────────
// Magic ammunition this weapon can shoot (+1/+2 arrows, Arrow of Slaying…), with how many are left:
// [{name, bonus, xdmg, left}], one per item name. Plain ammunition isn't listed.
function ammoChoices(w){
  if (!w || !w.ammoKind) return [];
  const re = new RegExp('\\b'+w.ammoKind+'s?\\b', 'i'), seen = new Set();
  return (DATA.inventory||[]).filter(i => re.test(i.name) && ((i.bonus||0) > 0 || (i.xdmg||[]).length) && !seen.has(i.name) && seen.add(i.name))
    .map(i => ({ name:i.name, bonus:i.bonus||0, xdmg:i.xdmg||[], left: Math.max(0, invQty(i.name) - ((S.spent||{})[i.name]||0)) }));
}
let AMMO = {};   // weapon name → the magic ammunition picked for it (this visit, not saved)
// the magic ammunition picked for this weapon, or null (none picked, or none of it left)
const ammoPick = w => { const n = AMMO[w.name]; return n ? ammoChoices(w).find(a => a.name === n && a.left > 0) || null : null; };
// one line on what the picked ammunition does
const ammoNote = a => (a.bonus ? '{{rolls.setup.toHitAndDamage bonus='+a.bonus+'}} ' : '')+(a.xdmg.length ? '{{rolls.setup.extraToAddOn dice='+a.xdmg.map(x => esc(x.dice)+' '+esc(x.type.toLowerCase())).join(' + ')+'}} ' : '')+'{{rolls.setup.oneIsUsedUp}}';
// a mode was picked on the mode step (or by attackGo): roll to hit. Weapons can add Sneak Attack and Savage Attacker;
// spells can't. why: the lines saying why the sheet rolled with advantage / disadvantage by itself (attackGo), shown on the hit card.
// edge: the mode came from a passive feature (knownMode), so the hit card offers "Count the first die only".
function pickMode(m, name, why, edge){
  const w = findW(name); if (!w) return;
  // spells with several beams / rays (Eldritch Blast, Scorching Ray) queue one attack per beam
  if (w.spell) { const n = w.beams || 1, s1 = {w, mode:m, why, edge, sneak:false, savage:false, label:w.name+(n > 1 ? ', '+w.beamWord : '')};
    return startAttack(w, n > 1 ? {...s1, title:w.name, queue: Array.from({length:n-1}, () => s1), step:'{{rolls.attack.stepFirst total='+n+'}}', n} : s1); }
  startAttack(w, {mode:m, why, edge, sneak:true, savage:true});
}
// a weapon by name, or a spell attack set up by castSpell()
const findW = name => D.weapons.find(x=>x.name===name) || SPELL_W[name];
// ── Riders ─────────────────────────────────────────────────────────────────────────────────────────────────
/* Riders: extras on an attack, from the class modules (#classes) and the weapon itself.
   Two kinds, same shape and the same buttons:
     'hit'  hitRiders(w, c) → added to the attack roll (Precision Attack, Sacred Weapon); shown on the hit step
     'dmg'  riders(w, c)    → extra damage on a hit (Sneak Attack, Rage, Divine Smite…); shown on the damage step
   A rider: { key, label, short, emoji, dice:'1d8', flat, type, note, tag, after, once:'turn', cost:{key, n}, group, auto, info, pri, fx, perCast }
   perCast: once per cast of a spell with several rays (Empowered Evocation on Scorching Ray): once on one ray, the
   later rays of that cast don't offer it (cur.w is the cast's SPELL_W entry, new each cast; #167)
   note: the rule, in the row's tooltip (#51); tag: a short status for the row ("DC 14 WIS"), else what's left or how often
   info (with auto): a line on the roll with no number and no button (Reckless Attack's reminder of its price);
   auto: added by itself as the roll is made (Rage, Sacred Weapon); with once:'turn' only while it's still free this turn
   (freeNow); mine: only on your own turn (Giant's Might); cost: spent from a resource when added, given back
   when removed; group: only one of the group at a time (Divine Smite at different slot levels). Damage dice double on a crit. */
// every rider of one kind this attack could take, by pri; damage riders also get the weapon's own extra dice (xdmg)
function ridersFor(w, c, kind){
  const hook = kind === 'hit' ? 'hitRiders' : 'riders';
  const list = MODS.flatMap(m => m[hook] ? (m[hook](w, c) || []) : []).filter(Boolean).sort((a, b) => (a.pri||0) - (b.pri||0));
  const box = riderBox(kind) || {}, took = w.took || {};
  for (let i = list.length - 1; i >= 0; i--) if (list[i].perCast && took[list[i].key] && !box[list[i].key]) list.splice(i, 1);
  if (kind !== 'hit') concRiders(w).forEach(x => { if (!list.some(y => y.key === x.key)) list.push(x); });
  if (kind !== 'hit') (w.xdmg||[]).forEach((x, i) => list.push({ key:'item'+i, label: x.src || w.name, emoji:'✨', dice: x.dice, type: x.type,
    note: (x.src ? '{{rolls.riders.fromItemIf dice='+esc(x.dice)+' type='+esc(x.type.toLowerCase())+' src='+esc(x.src || w.name)+'}}' : '{{rolls.riders.fromItemMagic dice='+esc(x.dice)+' type='+esc(x.type.toLowerCase())+' src='+esc(x.src || w.name)+'}}') }));
  return list;
}
// Concentration spells that add dice to your own hits (Menno, 31 Dec: an effect that is on adds its dice by itself). Only the
// ones the sheet can be sure of: not a spell on one weapon (Elemental Weapon), on a friend (Enlarge) or at a distance
// (Spirit Shroud). any: spell attacks too. The type comes from D&D Beyond's spell. (A Ranger's Hunter's Mark: src/classes.js.)
const CONC_HITS = [
  { re:/^Hex$/, key:'hex', emoji:'🔮', dice:'1d6', type:'Necrotic', any:true, note:'{{rolls.riders.concTarget}}' },
  { re:/^Hunter.s Mark$/, key:'hm', emoji:'🎯', dice:'1d6', type:'Force', note:'{{rolls.riders.concTarget}}' },
  { re:/^Divine Favor$/, key:'favor', emoji:'☀️', dice:'1d4', type:'Radiant', note:'{{rolls.riders.concWeapon}}' },
  { re:/^Crusader.s Mantle$/, key:'mantle', emoji:'☀️', dice:'1d4', type:'Radiant', note:'{{rolls.riders.concWeapon}}' },
  { re:/^Flame Arrows$/, key:'flame', emoji:'🔥', dice:'1d6', type:'Fire', ok: w => !!w.ammoKind, note:'{{rolls.riders.concArrows}}' }];
function concRiders(w){
  const n = S.conc || '', x = CONC_HITS.find(x => x.re.test(n)); if (!x || (w.spell && !x.any) || (x.ok && !x.ok(w))) return [];
  const g = ((spellBy(n) || {}).dmg || [])[0];
  return [{ key:x.key, label:n, emoji:x.emoji, dice:x.dice, type: g && g.type || x.type, auto:true, note:x.note }];
}
// Once per turn: which turn is this? The fight's, when the DM runs one, else this attack with the rest of its combo (cur.o.tk).
// used = the turn each rider was last taken in; an automatic one adds itself only while it's free. Kept in memory only.
const RID_USED = {};
const turnNow = () => typeof TR !== 'undefined' && TR.turns && TR.turns.list.length ? TR.turns.since+':'+TR.turns.round+':'+TR.turns.cur : cur && cur.o.tk || '';
const usedNow = x => x.once === 'turn' && !!turnNow() && RID_USED[x.key] === turnNow();
const freeNow = x => !usedNow(x) && !(x.mine && typeof TR !== 'undefined' && TR.turns && trIn(TR.turns) && !trMine(TR.turns));
// where a kind of rider lives on the current attack: cur.hrid (hit) or cur.dmg.rid (damage)
const riderBox = kind => !cur ? null : kind === 'hit' ? (cur.hrid = cur.hrid || {}) : cur.dmg ? cur.dmg.rid : null;
// Add a rider to the current roll: spends its cost (not if there isn't enough), drops others in its group, rolls its
// dice (doubled for damage on a crit). quiet = no animation or repaint (automatic riders while the sheet is built).
function applyRider(x, quiet, kind){
  const box = riderBox(kind); if (!box || box[x.key]) return;
  if (x.cost) { const rr = resBy(x.cost.key); if (!rr || rr.max - S[rr.key] < x.cost.n) return; S[rr.key] += x.cost.n; save(); paintRes(); paintUse(); }
  if (x.group) Object.values(box).filter(y => y.group === x.group).forEach(y => dropRider(y.key, kind));
  const p = parseDice(x.dice || ''), vals = p.n ? rollDice(p.n * (kind === 'hit' ? 1 : cur.dmg.mult), p.d) : [];
  const rec = box[x.key] = { key:x.key, label:x.label, emoji:x.emoji||'➕', die:p.d, vals, flat:x.flat||0, type:x.type||'', cost:x.cost||null, group:x.group||null, after:x.after||'', perCast:!!x.perCast };
  if (x.perCast && cur.w) cur.w.took = Object.assign({}, cur.w.took, {[x.key]: true});
  if (x.once === 'turn') { rec.wasUsed = RID_USED[x.key]; RID_USED[x.key] = turnNow(); }
  if (quiet) return;
  if (kind === 'hit') cur.view = 'hit';
  const me = cur, came = res => { rec.wait = false; if (aimSent(res)) rec.tv = rec.vals.slice(); aimWatch(me); }, go = () => { if (cur !== me) return; flipKeys.add('rid'); fx(x.fx || null, () => paintLate(me, [kind === 'hit' ? 'hit' : 'dmg']), asDice(rec.vals, p.d)); };
  // a flat rider tapped after a shared attack (Sacred Weapon, Rage, Empowered Evocation): a roll of no dice "of" it, so the
  // server's total (and the hit or the damage that may land on an aimed enemy, map mode #248) matches the card
  const of = kind === 'hit' ? cur.srv || {} : dmgOf(cur);
  rec.wait = true;   // until the table has it (aimSum)
  if (!vals.length) return x.flat && of.id && of.shared && srActive()
    ? withRoll({ dice: [], mod: x.flat, label: x.label, kind: kind === 'hit' ? 'attack' : 'damage', of: of.id, again: kind === 'hit' ? 'add' : '' }, { vals: [] }, res => { came(res); go(); }) : (rec.wait = false, go());
  // a rider with dice (Sneak Attack, Divine Smite…) is its own shared roll, after the attack or damage it adds to
  withRoll({ dice: [{n: vals.length, s: p.d}], mod: x.flat || 0, label: x.label, kind: kind === 'hit' ? 'attack' : 'damage', of: of.id, again: kind === 'hit' ? 'add' : '' },
    { vals: [vals] }, res => { rec.vals = res.vals[0]; came(res); go(); });
}
// take a rider off the current roll and give its cost back
function dropRider(k, kind){
  const box = riderBox(kind), x = box && box[k]; if (!x) return;
  if (x.cost) { S[x.cost.key] = Math.max(0, S[x.cost.key] - x.cost.n); save(); paintRes(); paintUse(); }
  if (x.perCast && cur.w && cur.w.took) { const t = Object.assign({}, cur.w.took); delete t[k]; cur.w.took = t; }
  if ('wasUsed' in x) RID_USED[k] = x.wasUsed;   // free again, unless an earlier attack this turn had it
  delete box[k];
}
// rider button: add it, or remove it if it's on
function toggleRider(k, kind){
  const box = riderBox(kind); if (!box) return;
  if (box[k]) { dropRider(k, kind); return paintCur([]); }
  const x = ridersFor(cur.w, cur, kind).find(y => y.key === k); if (x) applyRider(x, false, kind);
}
// total a set of riders adds (dice + flat)
const riderSum = box => Object.values(box||{}).reduce((t,x) => t + sum(x.vals) + (x.flat||0), 0);
// one breakdown line per rider on the roll (label on the left; dice, total and type on the right: when they wrap,
// the next line stays indented under the dice)
const riderLines = box => Object.values(box||{}).map(x => !x.vals.length && !x.flat
  // a rider with no number (Reckless Attack: a reminder of its price) says its note where the dice would be
  ? '<div class="ln rid hang"><b class="lb">'+x.emoji+' '+esc(x.label)+'</b><span class="lnv"><span class="rn lnote" style="padding-left:0;flex-basis:auto">'+x.after+'</span></span></div>'
  : '<div class="ln rid hang"><b class="lb">'+x.emoji+' '+esc(x.label)+'</b><span class="lnv">'+(x.vals.length ? '<span class="dc">'+x.vals.length+'d'+x.die+'</span> '+x.vals.map(v=>dieF(v,'rid')).join(' + ')+(x.flat ? ' <span class="mod">'+sgn(x.flat)+'</span>' : '') : '<span class="mod">'+(x.flat ? sgn(x.flat) : '')+'</span>')+(x.vals.length || x.flat ? ' = <b>'+(sum(x.vals)+(x.flat||0))+'</b>' : '')+(x.type ? ' <span class="dtype">'+esc(x.type.toLowerCase())+'</span>' : '')+'</span>'+(x.after ? '<span class="rn lnote">'+x.after+'</span>' : '')+'</div>').join('');
// The option rows for one kind of rider ("Add to the roll" / "Extra damage"): add or ✕ Remove, with what's left of
// its resource. A rider you can't afford is hidden unless it's already on.
function riderRows(w, c, kind){
  // (info riders, like Reckless Attack's reminder, are only a line on the roll: nothing to add or remove)
  const box = riderBox(kind) || {}, list = ridersFor(w, c, kind).filter(x => !x.info); if (!list.length) return '';
  const mult = kind === 'hit' ? 1 : c.dmg.mult;
  const rows = list.map(x => { const on = !!box[x.key], rr = x.cost && resBy(x.cost.key), left = rr ? rr.max - S[rr.key] : null;
    if (!on && rr && left < x.cost.n) return null;
    const dice = x.dice ? esc(mult > 1 ? x.dice.replace(/^(\d+)/, n => n*mult) : x.dice) : '';   // item dice come from D&D Beyond (#391)
    // what's left of its resource ("4 dice left", "2 lvl 1 slots left") and how often, for the status line and the tooltip
    const unit = rr && !rr.spell ? rr.unit[left===1?0:1] : '', what = rr ? (rr.spell ? (left===1 ? '{{rolls.riders.slotOne level='+rr.slotLevel+'}}' : '{{rolls.riders.slotMany level='+rr.slotLevel+'}}') : esc(unit)) : '';
    const leftTxt = rr ? '{{rolls.riders.leftOf n='+left+' what='+what+'}}' : '';
    // (the status line names just the kind, "4 dice left"; the tooltip the whole "4 Superiority Dice left")
    const leftShort = rr ? (rr.spell ? leftTxt : '{{rolls.riders.leftOf n='+left+' what='+esc(unit.split(' ').pop().toLowerCase())+'}}') : '';
    const once = !x.once ? '' : !on && usedNow(x) ? '{{rolls.riders.usedThisTurn}}' : '{{rolls.riders.oncePerStatus once='+x.once+'}}';
    // the status line says one thing (Menno, 11 Nov): the rider's own tag, else what's left, else how often
    const status = x.tag && (on || !usedNow(x)) ? esc(x.tag) : leftShort || once;
    const tip = x.note + [once, leftTxt].filter(t => t && t !== status).map(t => '<br>'+t.charAt(0).toUpperCase()+t.slice(1)+'.').join('');
    return { key: 'rider:'+kind+':'+x.key, name: x.label, tip, status,
      // the button: its emoji and what it adds ("🗡️ +2d6"; the name is on the row now, #51); screen readers hear the name too
      b: on ? ob('rider','{{rolls.riders.remove}}',' data-on data-k="'+esc(x.key)+'" data-kind="'+kind+'" aria-label="{{attr:rolls.riders.removeName name='+esc(x.label)+'}}"')
        : ob('rider', (x.emoji||'➕')+' '+(dice ? '+'+dice : x.flat ? sgn(x.flat) : esc(x.short||x.label)), ' data-k="'+esc(x.key)+'" data-kind="'+kind+'" aria-label="'+esc(x.label)+(dice ? ' +'+dice : x.flat ? ' '+sgn(x.flat) : '')+'"') }; });
  return optRow(kind === 'hit' ? '{{rolls.riders.addToTheRoll}}' : '{{rolls.riders.extraDamage}}', rows);
}
// can this weapon deliver Sneak Attack?
const saOK = w => D.sneakDice && !w.spell && (w.ranged || w.finesse);
// move on to the next queued attack of a combo or a multi-beam spell, keeping the title and "n of m" count
function nextAttack(){
  const q = cur && cur.o.queue; if (!q || !q.length) return;
  const [s, ...rest] = q;
  startAttack(s.w, {...s, title:cur.o.title, tk:cur.o.tk, queue:rest, step:'{{rolls.attack.stepOf n='+(cur.o.n - rest.length)+' total='+cur.o.n+'}}', n:cur.o.n});
}
// ── Checks and saves ───────────────────────────────────────────────────────────────────────────────────────
// Commanding Presence: spend a superiority die and add it to the open check, once per check. 'commanding' is the
// only kind left (Precision and Menacing are riders now).
function useManeuver(kind){
  if (sdLeft()<=0) return;
  const s = +D.superiorityDice.die.slice(1), k = checkRoll;
  if (kind==='commanding'){ if (!k || k.cmd || k.cmdBusy) return; S.sd++; save(); paintRes(); k.cmdBusy = true;   // one die while the server answers
    withRoll({ dice: [{n:1, s}], label: 'Commanding Presence', kind: checkKind(k.label), of: k.srv && k.srv.id }, null, res => { k.cmdBusy = false; k.cmd = res.vals[0][0]; if (checkRoll !== k) return; fx('commanding', () => paintCheck(true), [{s, v:k.cmd}]); }); }
}
// An ability check, save, skill, tool or initiative (label, bonus) rolls at once (#51, Menno 11 Nov: like attacks since
// 8 Nov): normal, or with the advantage or disadvantage the character's conditions already give (condHint, §12b; the
// card says which), and the card then offers "Roll again with advantage / disadvantage" (checkAgain). The question
// (checkSetup) still comes first when this device asks for it (☰ → Dice rolling, ui.askAdv: it covers checks too now).
function rollCheck(label, bonus){
  if (ui.askAdv) return checkSetup(label, bonus);
  const ch = condHint(...condKindOf(label));
  rollCheckMode(label, bonus, ch.mode || 'norm', { why: ch.html, edge: ch.edge });   // (the note also says what fails by itself, Paralyzed…)
}
// Step 0 for a check when this device asks first: pick how you roll, with reasons that fit a check, a save or
// initiative. One tap picks the mode and rolls (rollCheckMode). Normal is highlighted.
function checkSetup(label, bonus){
  cur = null; checkRoll = null;
  const save = / save$/.test(label), init = label==='Initiative';
  const why = init ? ['{{plain:rolls.check.invisibleOrAFeature}}','{{plain:rolls.check.noEdgeEitherWay}}','{{plain:rolls.check.surprised}}']
    : save ? ['{{plain:rolls.check.braveVsFrightenedOr}}','{{plain:rolls.check.noEdgeEitherWay}}','{{plain:rolls.check.restrainedDexSavesOr}}']
    : ['{{plain:rolls.check.anAllyHelpsOr}}','{{plain:rolls.check.noEdgeEitherWay}}','{{plain:rolls.check.frightenedOrPoisoned}}'];
  const ch = condHint(...condKindOf(label));   // conditions (§12b)
  const opt = (m, icon, t) => modeOpt(m, icon, t, 'chkmode', ' data-l="'+esc(label)+'" data-b="'+bonus+'"', ch.mode);
  showRoll('<div class="head"><span class="title">'+esc(label)+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.check.close}}">×</button></div>'
    + '<div class="stepnote">{{rolls.check.howAreYouRolling bonus='+sgn(bonus)+'}}</div>' + ch.html
    + '<div class="restpick atkpick">'+opt('adv','⬆️','{{rolls.check.advantage}}')+opt('norm','🎯','{{rolls.check.normal}}')+opt('dis','⬇️','{{rolls.check.disadvantage}}')+'</div>'+modeWhen(label, why[0], why[2]));
}
// roll the check with the picked mode: veiled sheet, then the check (or initiative) burst and dice, then the total
// opts.ds: a death save (§12 dsRoll): the card also shows and applies the outcome (dsApply)
function rollCheckMode(label, bonus, mode, opts){
  cur = null;
  // edge: the mode came from a feature (Cloud Rune…, #189), so the card offers "Count only the first die" (chkfirst)
  const me = checkRoll = { label, bonus, mode, t:d20(mode), cmd:0, veil:true, why: (opts && opts.why) || '', edge: !!(opts && opts.edge) && mode !== 'norm' };
  if (opts && opts.ds) { me.ds = true; me.dsBefore = { s: S.dsS, f: S.dsF, hp: S.hp }; }
  if (opts && opts.cc) { me.cc = opts.cc; me.ccBefore = S.conc; }
  if (opts && opts.as) me.as = opts.as;   // an area save asked for from the board (§8b asAnswer, #346)   // the concentration check (§8b ccApply, #346)
  me.exh = me.ds ? condPen('save') : condPen(...condKindOf(label));   // 2024 exhaustion: −2 a level on every d20 test (§12b)
  chkEmoji = checkEmoji(label);
  paintCheck(false, true, 'next');
  afterShared({ dice: [{n:1, s:20}], mode: mode === 'norm' ? '' : mode, mod: bonus + me.exh, label, kind: me.ds ? 'save' : checkKind(label) },
    (res, srv) => { const at = res ? res.srv : srv; if (label === 'Initiative' && at && at.id && at.shared) trRolled();   // (§23b: the turn bar stops asking)
      if (checkRoll !== me) return; if (res) me.t = srvD20(res); me.srv = res ? res.srv : srv; },
    () => fx(label==='Initiative' ? 'init' : 'chk', () => { if (checkRoll !== me) return; me.veil = false; if (me.cc) ccApply(me); if (me.as) asAnswer(me); flipKeys.add('d20'); if (!$('#dock').hidden) paintCheck(true, false); flipKeys.clear(); }, d20Dice(me.t), me.t.pick===20 ? 'crit' : me.t.pick===1 ? 'fumble' : null));
}
// let the incoming sheet settle before the action animation covers it (by the roll speed: 120 / 230 / 340 ms, §5)
const afterSheet = go => setTimeout(go, reduceMotion() ? 0 : SPD().sheet);
// Redraw the check card (veiled: "?" until the dice land). animate = the total was just written in; class modules
// can add rows (checkRows, e.g. Commanding Presence); saves offer Bless, other checks Guidance.
function paintCheck(animate, fresh, trans){
  const k = checkRoll;
  const total = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0), isSave = / save$/.test(k.label);
  showRoll('<div class="head"><span class="title">'+esc(k.label)+(k.mode==='adv'?' {{rolls.check.advantage2}}':k.mode==='dis'?' {{rolls.check.disadvantage2}}':'')+'</span><button class="x" data-act="close" aria-label="{{attr:rolls.check.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(animate?'':' still')+'">'+(k.veil?'?':total)+'<small>total</small></span>'+(k.veil?'':k.t.pick===20?'<span class="flag">{{rolls.check.natural20}}</span>':k.t.pick===1?'<span class="flag">{{rolls.check.natural1}}</span>':'')+'</div>'
    + (k.why || '')   // what the conditions do to this roll (rollCheck): advantage, disadvantage, an automatic fail
    + '<div class="bd">'+(k.veil ? d20Veil(k.t.dice.length, k.bonus, '{{plain:rolls.check.roll}}') : d20Line(k.t, k.bonus, k.mode, '{{plain:rolls.check.roll}}', k.again))
      + (k.ds && !k.veil ? dsResult(k) : '') + (k.cc && !k.veil ? ccResult(k) : '') + (k.as && !k.veil ? asResult(k) : '') + (k.veil ? '' : srMark(k.srv))
      + exhLine(k.exh)
      + (k.cmd ? '<div class="ln"><span class="lb">{{rolls.check.commanding}}</span><span class="dc">'+D.superiorityDice.die+'</span> {{rolls.check.commandingAdded die='+dieB(k.cmd)+'}} <b>'+total+'</b></div>' : '') + boostLines(k) + '</div>'
    + (k.veil ? '' : (k.ds || k.mode !== 'norm' ? '' : againBtns('chkagain', k.t)) + firstDieBtn(k) + optRow('{{rolls.check.rerolls}}', [canLuck(k.t) && luckItem()])
    + MODS.flatMap(m => m.checkRows ? m.checkRows(k) : []).join('')
    + boostBox([inspItem('inspre','d20'), isSave ? !hasBoost(k,'bless') && blessItem(true) : !hasBoost(k,'guidance') && guidanceItem(), !hasBoost(k,'bardic') && bardItem()])
    + '<div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>'), !fresh, trans);
}
// A feature set the mode (#189: Cloud Rune's advantage, heavy armour's Stealth disadvantage) but it doesn't apply
// this time: "Count only the first die" turns the card into a normal roll with the die rolled first (no new roll, so
// nothing to pick after seeing it twice; Menno, 17 Nov: auto from features, still overridable). Before any reroll.
// (the hit card too, act 'atkfirst': a weapon or spell attack a feature set, #189)
const firstDieBtn = (k, act = 'chkfirst') => !k.edge || k.again || k.t.dice.length !== 2 || k.t.busy || k.t.luck.length || k.t.insp ? '' : '<div class="bd againrow"><span class="optlb">{{rolls.check.edgeNotNow}}</span>'
  + '<div class="againbtns"><button class="btn" data-act="'+act+'">{{rolls.check.firstDieOnly}}</button></div></div>';
function checkFirstDie(){
  const k = checkRoll, t = k && k.t;
  if (!t || k.veil || !k.edge || k.again || t.dice.length !== 2 || t.busy || t.luck.length || t.insp) return;
  t.dice = [t.dice[0]]; t.pick = t.dice[0]; k.mode = 'norm'; k.edge = false; flipKeys.add('d20');
  paintCheck(true); flipKeys.clear();
}
function attackFirstDie(){
  const c = cur, t = c && c.t;
  if (!t || c.veil || c.dmg || !c.edge || c.again || t.dice.length !== 2 || t.busy || t.luck.length || t.insp) return;
  t.dice = [t.dice[0]]; t.pick = t.dice[0]; c.mode = 'norm'; c.edge = false; c.view = 'hit'; flipKeys.add('d20');
  paintCur(['hit']);
}
// the d20 that now counts, as one die for the reroll animation
const newD20 = t => [{s:20, v: t.pick}];
// Halfling Luck on whichever card is open (check or hit): reroll, play 🍀, repaint
function doLuck(){ const t = checkRoll ? checkRoll.t : cur && cur.t; if (!t || t.busy) return; const k = checkRoll, c = cur, of = (k || c).srv;
  t.busy = true;   // one reroll at a time while the server answers
  withRoll({ dice: [{n:1, s:20}], label: 'Halfling Luck', kind: k ? checkKind(k.label) : 'attack', of: of && of.id, again: k ? '' : 'luck' }, null, res => { t.busy = false;
    if (checkRoll !== k || cur !== c) return; luckReroll(t, k ? k.mode : c.mode, res.vals[0][0]); flipKeys.add('d20');
    if (k) return fx('luck', () => { paintCheck(true); flipKeys.clear(); }, newD20(t)); fx('luck', () => paintLate(c, ['hit']), newD20(t)); }); }
// Heroic Inspiration on whichever card is open (check or hit): reroll the lowest d20, play ⭐, repaint
function doInsp(){ const t = checkRoll ? checkRoll.t : cur && cur.t; if (!t || t.busy || !S.insp) return; const k = checkRoll, c = cur, of = (k || c).srv;
  t.busy = true;
  withRoll({ dice: [{n:1, s:20}], label: 'Heroic Inspiration', kind: k ? checkKind(k.label) : 'attack', of: of && of.id, again: k ? '' : 'low' }, null, res => { t.busy = false;
    if (checkRoll !== k || cur !== c) return; inspReroll(t, k ? k.mode : c.mode, res.vals[0][0]); flipKeys.add('d20');
    if (k) return fx('insp', () => { paintCheck(true); flipKeys.clear(); }, newD20(t)); fx('insp', () => paintLate(c, ['hit']), newD20(t)); }); }

