/* ============================================================================
   §12 HEADER — vitals tiles and their drawers (HP, AC, speed, initiative, Roll)
   Defines: hpColour(), ICON, hpTile(), hpMenu(), placeDrawer() (where Conditions folds open, H12-2), statsTile() / statsDrawer() (the Core stats drawer), hpRecent() / hpRemember() / hpFill() (the HP drawer's recent amounts), drawerKind, termDrawer(), openDrawer() / closeDrawer()
   (one drawer, #hpedit: under the tiles on phones, a window on desktop; a tap outside closes it), hurt(), vitalsHtml() / paintVitals() / putHtml(), fitTiles() / watchTiles() / FONTS_DONE (tile values that always fit),
   fsOk() / fsBtn() / toggleFullscreen() (the header's full-screen button), boardTable() / boardBtn() / paintBoardBtn() (the 🗺️ Board button, #238), restLabel(), fitHdr() (how much of the button row's labels fit), fitScrollHdr() / crestStep() / hdrUpNow() (#78: the name scrolls away, the avatar shrinks and stays), hdrCompact() (a top panel opens with the header compact, #966).
   Relies on: D, WORD, esc, $, srcTag (§2), S (§3), reduceMotion / deskFine (§4), useBlock (§10), invBlock (§11).
   At run time: G / fmtTip / linkify / decorate / closeTip (§16), rollBoxOpen / closeRollBox / restMode / closeRest /
   menuOpen / paintMenu / winOut (§18). The click actions themselves (hpadj, dmg, heal…) are handled in §20.
   ============================================================================ */

// ── Vitals tiles ───────────────────────────────────────────────────────────────────────────────────────────
// HP colour in 10% steps: deep red → red → orange → yellow → green
const HP_STEPS = ['#4A0B0E','#6E1216','#961B1B','#B8301C','#D2521B','#E0761A','#E39A1F','#D9BC2A','#9DBB3A','#2F7D3A'];
// HP tile colours for the current HP percentage: {bg, fg}; near-black red at 0 HP, light text on the dark steps
function hpColour(){
  const pct = D.hpMax ? S.hp / D.hpMax : 0;
  const i = Math.min(9, Math.max(0, Math.ceil(pct * 10) - 1));
  const bg = S.hp <= 0 ? '#2B0608' : HP_STEPS[i];
  const dark = i <= 3 || S.hp <= 0 || i === 9;   // light text on the dark steps; dark text on orange/yellow (contrast ≥ 4.5)
  return {bg, fg: dark ? '#FFF6E6' : '#2A1E0E'};
}
// small stroke icons for the stat tiles
const ICON = (()=>{
  const sv = d => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+d+'</svg>';
  return {
    hp:    sv('<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/>'),
    ac:    sv('<path d="M12 3l7.5 2.8v5.4c0 4.8-3.2 8.3-7.5 9.8-4.3-1.5-7.5-5-7.5-9.8V5.8z"/><path d="M12 7v10" class="thin"/>'),
    init:  sv('<path d="M13.5 2.5L5.5 13.5h6l-1 8 8-11h-6z"/>'),
    speed: sv('<path d="M7 4v8.5c0 1 .5 1.7 1.5 2.1l7.6 3.2c1.4.6 2.9-.4 2.9-1.9v-.4c0-.8-.5-1.5-1.2-1.8L11 11V4z"/><path d="M3 9h3M2 13h4" class="thin"/>')
  };
})();
// the HP tile: coloured by HP left, pulsing low under 10%, ☠️ "Down" at 0, temp HP as +n; tap opens the HP drawer
function hpTile(){
  const c = hpColour();
  const low = S.hp < D.hpMax * 0.1;
  return '<button class="vt hptile'+(low?' low':'')+'" data-act="hpmenu" aria-expanded="'+(drawerKind==='hp')+'" style="background:'+c.bg+';color:'+c.fg+';border-color:'+c.bg+'">'
    + '<div class="k'+(S.hp<=0?'':' kh')+'">'+(S.hp<=0 ? (S.dsF>=3 ? '{{sheet.death.dead}}' : S.dsS>=3 ? '{{sheet.death.stable}}' : '{{sheet.header.down}}') : '<span class="kl">{{sheet.header.hitPoints}}</span><span class="ks" aria-hidden="true">{{sheet.header.hitPointsShort}}</span>')+'</div><div class="v'+(D.hpMax >= 100 || S.temp ? ' big' : '')+'">'+(S.hp<=0?'<span class="skull" aria-hidden="true">☠️</span>':ICON.hp)+'<span class="num">'+S.hp+'</span><small>/'+D.hpMax+'</small>'+(S.temp?'<small class="tmp">+'+S.temp+'</small>':'')+'</div><span class="vh">{{sheet.page.hpTail}}</span></button>';
}
// HP drawer (restyled, Menno 8 Nov): the title, a health bar with "39/81" under it, a divider, then −5 / −1 / +1 / +5 /
// Full and an amount box for Damage, Heal or Temp HP, with the last amounts used under it (hpRecentHtml)
function hpMenu(){
  return '<div class="hpm">'+dhead('❤️','{{sheet.header.hitPoints}}', '', '', 'hp')+hpBar()+'<hr class="ddiv">'+'<div class="hpq">'
    + '<button class="btn" data-act="hpadj" data-n="-5">−5</button><button class="btn" data-act="hpadj" data-n="-1">−1</button>'
    + '<button class="btn" data-act="hpadj" data-n="1">+1</button><button class="btn" data-act="hpadj" data-n="5">+5</button>'
    + '<button class="btn primary" data-act="hpfull">{{sheet.header.full}}</button></div>' + dsBox()
    // Amount, its box, the three buttons and Last used: one framed section, apart from the quick ±buttons (Menno, 18 Nov)
    + '<section class="hpamtsec"><div class="hpedit"><label for="hpamt" class="small muted">{{sheet.header.amount}}</label><input id="hpamt" type="number" inputmode="numeric" min="0" value="">'
    // each with its own icon (Menno, 8 Nov): a cracked heart, a heart with a plus, a shield with a plus (tools/gen-icons.py),
    // tinted like the animation they start (red, green, blue)
    // 🎲 Roll (Menno, 18 Nov): a random heal or damage from the DM (a potion's 2d4+2, a trap's 3d6) rolled right here
    // with Quick roll's own free roll (§18d freeBox), shown under the row (#hpdice); hpRollOpen
    + '<button type="button" class="btn small hprollb" data-act="hproll" aria-expanded="false" aria-controls="hpdice"><span aria-hidden="true">🎲</span> {{sheet.header.roll}}</button>'
    + '<button class="btn small hpbtn dmgb" data-act="dmg"><span aria-hidden="true">💔</span> {{sheet.header.damage}}</button><button class="btn small hpbtn healb" data-act="heal"><span aria-hidden="true">💚</span> {{sheet.header.heal}}</button><button class="btn small hpbtn tempb" data-act="temp"><span aria-hidden="true">⛨</span> {{sheet.header.tempHp}}</button></div>'
    + '<p id="hpsum" class="small hpsum" aria-live="polite" hidden></p><div id="hpdice" class="hpdice" hidden></div>'
    + hpRecentHtml() + '</section>'
    + '<div class="hpfoot"><p class="small muted" style="margin:0">{{sheet.header.damageComesOffTemporary}}</p><button class="btn done" data-act="hpclose">'+WORD.ok+'</button></div></div>';
}

// ── Recent amounts ─────────────────────────────────────────────────────────────────────────────────────────
// The last 3 amounts used with Damage, Heal or Temp HP (Menno, 8 Nov: the same 7 from the same goblin, again and again),
// newest first, as buttons under the Amount box. A tap only fills the box (hpfill, §20): Damage, Heal or Temp HP still
// decide what it does, so a tap can't hurt or heal by mistake. Kept per character on this device (ui.hpRecent[character
// id]), not synced: they're a typing shortcut, not the character's state.
const hpRecent = () => { const v = ui.hpRecent && ui.hpRecent[DATA.id]; return Array.isArray(v) ? v.filter(n => Number.isInteger(n) && n > 0).slice(0, 3) : []; };
// remember n as the newest amount (a repeat moves to the front) and redraw the buttons in the open drawer
function hpRemember(n){
  ui.hpRecent = Object.assign({}, ui.hpRecent, { [DATA.id]: [n].concat(hpRecent().filter(x => x !== n)).slice(0, 3) }); saveUi();
  const r = $('#hprecent'); if (r) r.outerHTML = hpRecentHtml();
}
// the row of buttons (an empty placeholder, hidden, before any amount was used, so hpRemember can fill it in place)
function hpRecentHtml(){
  const ns = hpRecent(); if (!ns.length) return '<div id="hprecent" hidden></div>';
  return '<div id="hprecent" class="hprecent" role="group" aria-labelledby="hprecentl"><span id="hprecentl" class="small muted">{{sheet.header.recent}}</span>'
    + ns.map(n => '<button type="button" class="btn small" data-act="hpfill" data-n="'+n+'" aria-label="{{attr:sheet.header.recentFill n='+n+'}}">'+n+'</button>').join('') + '</div>';
}
// a recent amount's button: put it in the Amount box (nothing is applied yet); the number appearing there is the
// answer (its 600 ms box-shadow flash went in the motion review, #151)
function hpFill(n){ hpSum(''); const i = $('#hpamt'); if (!i || !(n > 0)) return; i.value = String(n); }

// ── Rolling the amount (Menno, 18 Nov) ─────────────────────────────────────────────────────────────────────
// "🎲 Roll" by the Amount box shows Quick roll's free roll (§18d freeBox, freeHp) under the row, with "Roll to" above
// it (§23 srToBox: the table, the DM only, just you), and hides it again on a second tap. Its Roll throws the dice
// and shows the usual card (the roll goes to the table's feed as "HP roll"); when they land, hpRollDone puts the total
// in the Amount box and "2d4+2 → 3+1+2 = 6" under it. Nothing changes HP until Damage, Heal or Temp HP is tapped. Typing
// in the box, a recent amount, or applying it clears the line.
function hpRollOpen(){
  const d = $('#hpdice'), b = $('#hpedit [data-act="hproll"]'); if (!d) return;
  if (freeHp) return hpRollShut(true);
  freeHp = true; d.innerHTML = (typeof srToBox === 'function' ? srToBox() : '') + freeBox(); d.hidden = false;
  if (b) b.setAttribute('aria-expanded', 'true');
  const box = $('#hpedit'); markScroll(box); fitHpDrawer();
  const first = d.querySelector('[data-act="frdie"]'); if (first) first.scrollIntoView({ block: 'nearest' });
}
// hide the dice again (refocus: back to the Roll button, after a keyboard tap)
function hpRollShut(refocusBtn){
  freeHp = false; const d = $('#hpdice'), b = $('#hpedit [data-act="hproll"]'); if (!d) return;
  d.hidden = true; d.innerHTML = ''; if (b) { b.setAttribute('aria-expanded', 'false'); if (refocusBtn) b.focus({ preventScroll: true }); }
  const box = $('#hpedit'); if (box) markScroll(box);
}
// the dice landed: the total goes in the Amount box (it flashes like a recent amount), the breakdown under it
function hpRollDone(text, n){
  if (drawerKind !== 'hp' || !$('#hpamt')) return;
  hpFill(n); hpSum(text);
}
function hpSum(text){ const p = $('#hpsum'); if (!p) return; p.textContent = text; p.hidden = !text; }
// typing a number by hand (real dice): the rolled breakdown no longer matches, so it goes
document.addEventListener('input', e => { if (e.target && e.target.id === 'hpamt') hpSum(''); });

// ── Death saves ────────────────────────────────────────────────────────────────────────────────────────────
// At 0 HP the HP drawer shows three success and three failure pips (tap to set them by hand, e.g. after rolling real
// dice) and a button that rolls a death save through the normal check card (§8: Bless, Halfling Luck and Heroic
// Inspiration all apply; dsApply works out the result from the final total). 10 or more: a success; a natural 20:
// back up with 1 HP; a natural 1: two failures. Three successes: stable; three failures: dead. Damage taken at 0 HP
// counts as a failure (hurt). Healing above 0 clears them (save(), §3). The pips live in S.dsS / S.dsF.
// The section for the HP drawer: '' above 0 HP (an empty placeholder keeps its place for paintVitals)
function dsBox(){
  if (S.hp > 0) return '<div id="dthbox" hidden></div>';
  const pips = (k, n, sym, lbl) => '<div class="dthrow"><span class="dthlbl">'+lbl+'</span><span class="dthpips">'+[0,1,2].map(i => '<button class="dthpip '+k+(i < n ? ' on' : '')+'" data-act="dspip" data-k="'+k+'" data-i="'+i+'" aria-pressed="'+(i < n)+'" aria-label="'+lbl+' '+(i+1)+'">'+(i < n ? sym : '')+'</button>').join('')+'</span></div>';
  const state = S.dsF >= 3 ? '{{sheet.death.deadNote}}' : S.dsS >= 3 ? '{{sheet.death.stableNote}}' : '{{sheet.death.howTo}}';
  return '<div id="dthbox" class="dthbox"><div class="dthh"><b>{{sheet.death.title}}</b></div>'
    + pips('s', S.dsS, '✓', '{{attr:sheet.death.successes}}') + pips('f', S.dsF, '✕', '{{attr:sheet.death.failures}}')
    + '<p class="small muted dthnote">'+state+'</p>'
    + (S.dsS < 3 && S.dsF < 3 ? '<button class="btn primary rollbtn" data-act="dsroll">🎲 {{sheet.death.roll}}</button>' : '') + '</div>';
}
// a pip tap: set the count to that pip (tapping the last one on takes it off again)
function dsPip(k, i){ const key = k === 's' ? 'dsS' : 'dsF'; S[key] = S[key] === i + 1 ? i : i + 1; save(); paintVitals(); }
// roll a death save on the check card (the drawer closes so the card has the screen). It adds the flat bonus to every
// saving throw (D.saveAll: a Ring or Cloak of Protection; #392 added nothing). Not a Paladin's own Aura of Protection: it
// needs the Paladin conscious (and the sheet doesn't count the aura on saves yet).
function dsRoll(){ closeDrawer(); rollCheckMode('{{plain:sheet.death.saveLabel}}', D.saveAll || 0, 'norm', { ds: true }); }
// The outcome of the check card k (k.ds): from the pips as they were before this roll (k.dsBefore), so a reroll
// (Luck, Inspiration) or a boost (Bless) changes the result instead of counting twice. Returns 'nat20' | 'nat1' | 'ok' | 'fail'.
function dsApply(k){
  const b = k.dsBefore, total = k.t.pick + k.bonus + k.cmd + boostSum(k) + (k.exh || 0);
  let s = b.s, f = b.f, hp = b.hp, o;
  if (k.t.pick === 20) { o = 'nat20'; hp = Math.max(1, hp); s = 0; f = 0; }
  else if (k.t.pick === 1) { o = 'nat1'; f = Math.min(3, f + 2); }
  else if (total >= 10) { o = 'ok'; s = Math.min(3, s + 1); }
  else { o = 'fail'; f = Math.min(3, f + 1); }
  if (S.dsS !== s || S.dsF !== f || S.hp !== hp) { S.dsS = s; S.dsF = f; S.hp = hp; save(); paintVitals(); }
  return o;
}
// the result line under the check card's total
function dsResult(k){
  const o = dsApply(k), end = S.dsF >= 3 ? ' {{sheet.death.threeFails}}' : S.dsS >= 3 ? ' {{sheet.death.threeOk}}' : '';
  const t = { nat20: '{{sheet.death.nat20}}', nat1: '{{sheet.death.nat1}}', ok: '{{sheet.death.success}}', fail: '{{sheet.death.failure}}' }[o];
  return '<div class="dthres '+o+'">'+t+(o === 'nat20' ? '' : end)+'<span class="dthtally">✓ '+S.dsS+'&ensp;✕ '+S.dsF+'</span></div>';
}

// ── Header drawers ─────────────────────────────────────────────────────────────────────────────────────────
// One drawer under the tiles: the HP menu, Heroic Inspiration or a stat explainer, sliding open and shut.
// drawerKind = 'hp', 'cond', 'stats' (Core stats) or 'term:<glossary term>' while one is open, else null.
let drawerKind = null;
let drawerFrom = '';   // the control that opened the drawer (ctlKey, §2): focus goes back to it when the drawer closes
// the stat tiles whose drawers show a header with the current value: term → [emoji, value()]
const DRAWER_HEAD = {
  'Armour Class': ['🛡️', () => D.ac], 'Initiative': ['⚡', () => sgn(D.initiative)], 'Speed': ['👢', () => effSpeed()+' m']   // after conditions and exhaustion, like the tile (§12b)
};
// "23/36" (+ temp HP) for the HP drawer's header
const hpVal = () => S.hp+'/'+D.hpMax+(S.temp?' +'+S.temp:'');
// drawer header: emoji, title, value (id lets a repaint update the value in place)
const dhead = (emo, title, val, id, help) => '<div class="dhead"><span class="emo" aria-hidden="true">'+emo+'</span><span class="dtitle">'+esc(title)+'</span>'+(help ? helpQ(help) : '')+'<span class="dval"'+(id?' id="'+id+'"':'')+'>'+esc(val)+'</span></div>';
// The HP drawer's health bar: filled to HP / max in the tile's colour (hpColour), temp HP as a blue piece after it
// (never past the end), and the number under it (#hpval). paintHpBar() updates it in place, so the width slides.
const hpPct = () => { const m = D.hpMax || 1, h = Math.max(0, Math.min(1, S.hp / m)); return { h: h * 100, t: Math.min(1 - h, (S.temp || 0) / m) * 100 }; };
// The bar's parts are full width and scaled (transform only: DESIGN.md §4, no width animation); temp HP sits right
// after the fill.
const hpFillCss = h => 'transform:scaleX('+(h/100)+')';
const hpTmpCss = p => 'transform:translateX('+p.h+'%) scaleX('+(p.t/100)+')';
function hpBar(){ const p = hpPct(), c = hpColour();
  return '<div class="hpbarw"><div class="hpbar" role="meter" aria-valuemin="0" aria-valuemax="'+D.hpMax+'" aria-valuenow="'+Math.max(0, S.hp)+'" aria-label="{{attr:sheet.header.hitPoints}}">'
    + '<span class="hpfill" style="'+hpFillCss(p.h)+';background:'+c.bg+'"></span><span class="hptmp" style="'+hpTmpCss(p)+'"></span></div>'
    + '<div class="hpnum" id="hpval">'+esc(hpVal())+'</div></div>'; }
function paintHpBar(){ const w = $('#hpedit .hpbarw'); if (!w) return; const p = hpPct(), f = w.querySelector('.hpfill'), t = w.querySelector('.hptmp'), b = w.querySelector('.hpbar');
  f.style.transform = 'scaleX('+(p.h/100)+')'; f.style.background = hpColour().bg; t.style.transform = 'translateX('+p.h+'%) scaleX('+(p.t/100)+')'; b.setAttribute('aria-valuenow', Math.max(0, S.hp)); }
// The drawer version of a glossary bubble for a term (G[term] = [category, body, unused, button HTML, subtitle], §16),
// with its usage tracker and inventory row; '' if the term has no entry.
function termDrawer(term){
  const g = G[term]; if (!g) return '';
  const bk = esc(srcTag(term) || g[0]);
  const h = DRAWER_HEAD[term];
  if (h) { // tile drawers (AC, speed, initiative): the term's buttons beside the "Yours" list, ok bottom-right
    let body = fmtTip(g[1]), side = false;
    if (g[3]) body = body.replace(/(Yours<\/div>)(<ul class="tl">[\s\S]*?<\/ul>)/, (m, a, ul) => { side = true; return a+'<div class="tlrow">'+ul+'<div class="ba">'+g[3]+'</div></div>'; });
    return '<div class="tdr"><div class="bk">'+bk+'</div>'+dhead(h[0], term, String(h[1]()))+'<hr class="ddiv"><div class="bx">'+body+'</div>'
    + useBlock(term) + invBlock(term)
    + '<div class="hpfoot tdfoot"><div class="ba">'+(side ? '' : (g[3]||''))+'</div><button class="btn done" data-act="hpclose">'+WORD.ok+'</button></div></div>'; }
  return '<div class="tdr"><div class="bk">'+bk+'</div><div class="bt'+(g[4]?' hassub':'')+'"><span>'+esc(term)+'</span>'+(g[4]?'<span class="bsub">'+esc(g[4])+'</span>':'')+'</div><div class="bx">'+fmtTip(g[1])+'</div>'
    + ''
    + useBlock(term) + invBlock(term)
    + '<div class="hpfoot"><div class="ba">'+(g[3]||'')+'</div><button class="btn done" data-act="hpclose">'+WORD.ok+'</button></div></div>';
}
// ── Core stats drawer (#77, Menno 12 Nov) ──────────────────────────────────────────────────────────────────
// The "Core stats" tile beside HP opens a drawer with the numbers players look up mid-game: Armour, Initiative and
// Speed, then the six abilities, all in the Stats tab's tile design. Each tile is a glossary term, so a tap opens the
// same bubble as on the Stats tab (toggleTip, §16; the drawer stays open under it). The abilities are the Stats tab's
// own tiles (abilitiesHtml, §10), not a copy.
function statsTile(){
  return '<button type="button" class="vt tile ctile" data-act="statsmenu" aria-expanded="'+(drawerKind==='stats')+'" aria-label="{{attr:sheet.header.coreStatsOpen}}"><div class="k kc"><span class="kl">{{sheet.header.coreStats}}</span><span class="ks" aria-hidden="true">{{sheet.header.coreStatsShort}}</span></div><div class="v" aria-hidden="true">⬡</div></button>';
}
// a Core tile in the ability tiles' design: emoji and name, the number big, what the number is under it
// (unit: 'm' for a distance in metres; §3b turns the number and the label into feet, #1098: the tile said "9 metres" beside 30 ft)
const coreTile = (term, emo, name, val, what, unit) => '<button class="ab tile" data-term="'+esc(term)+'" aria-label="'+esc(name+' '+val+(unit ? ' '+unit : ''))+'"><div class="k"><span class="ae" aria-hidden="true">'+emo+'</span>'+esc(name)+'</div><div class="m">'+(unit ? '<span data-u="'+unit+'">'+esc(val)+'</span>' : esc(val))+'<small>'+what+'</small></div></button>';
function statsDrawer(){
  return '<div class="tdr sdr">'+dhead('⬡', '{{plain:sheet.header.coreStats}}', '')
    + '<hr class="ddiv"><h3 class="sdh">{{sheet.header.core}}</h3><div class="abil sdcore">'
    + coreTile('Armour Class', '🛡️', '{{plain:sheet.header.armour}}', String(D.ac), '{{sheet.header.armourClass}}')
    + coreTile('Speed', '👢', '{{plain:sheet.header.speed}}', String(effSpeed()), IMP() ? '{{sheet.header.feet}}' : '{{sheet.header.metres}}', 'm')
    + coreTile('Initiative', '⚡', '{{plain:sheet.header.initiative}}', sgn(D.initiative), '{{sheet.stats.rollBonus}}')
    + '</div><h3 class="sdh">{{sheet.stats.abilities}}</h3>'+abilitiesHtml()
    + '<h3 class="sdh">{{sheet.stats.senses}}</h3><div class="sdsenses">'+sensesHtml()+'</div>'   // passives and senses, the Stats tab's compact list (#198 item 18)
    + '<div class="hpfoot tdfoot"><div class="ba"></div><button class="btn done" data-act="hpclose">'+WORD.ok+'</button></div></div>';
}
// desktop window close ✕ (hidden in the phone drawer)
const WINX = '<button class="x2 winx" data-act="hpclose" aria-label="{{attr:sheet.header.close}}">×</button>';
// Open one header drawer (kind = 'hp', 'cond' or 'term:<term>'); the same kind again closes it. Closes any bubble,
// Quick roll, Rest or menu first. Phones: the drawer grows open (or changes height if one was open); desktop: a
// window that CSS animates in.
function openDrawer(kind){
  const box = $('#hpedit'); if (!box) return;
  if (drawerKind === kind && !box.hidden && !foldShutting(box)) return closeDrawer();   // (tapped again while it folds shut: it turns round and opens)
  const html = kind === 'hp' ? hpMenu() : kind === 'cond' ? condDrawer() : kind === 'stats' ? statsDrawer() : termDrawer(kind.slice(5));
  if (!html) return;
  closeTip();
  // one header panel at a time: stat drawers, Quick roll, Rest and the menu
  if (rollBoxOpen) closeRollBox(); if (restMode) closeRest(); if (menuOpen) { menuOpen = false; paintMenu(); }
  const wasOpen = !box.hidden;
  // keyboard: remember the opener (focus goes back to it on close) and move focus into the drawer (accessibility check)
  const a = document.activeElement, kb = !!(a && a.matches && a.matches(':focus-visible'));
  if (!wasOpen) drawerFrom = ctlKey(a);
  box.getAnimations && box.getAnimations().forEach(a => a.cancel());
  if (!wasOpen) hdrCompact();
  const toTop = drawerKind !== kind;   // a new drawer starts at its top, not where the last was scrolled to (18 Nov; set once shown)
  placeDrawer(box, kind);
  freeHp = false; drawerKind = kind; box.innerHTML = WINX + html; box.hidden = false; if (toTop) box.scrollTop = 0; if (!wasOpen) markKey(box); box.querySelectorAll('.tdr .bx,.tdr .bw > span').forEach(r => { linkify(r); decorate(r); }); paintVitals();
  box.setAttribute('role', 'region'); box.setAttribute('aria-label', kind === 'hp' ? '{{attr:sheet.header.hitPoints}}' : kind === 'cond' ? '{{attr:sheet.cond.title}}' : kind === 'stats' ? '{{attr:sheet.header.coreStats}}' : kind.slice(5));
  // phones: the drawer sits in the sticky header, so the page can't scroll it into view; it ends 10 px above the
  // screen's bottom and scrolls inside itself, with the "scroll for more" strip (Menno, 8 Nov: the Conditions
  // drawer ran past the bottom of his phone and its end couldn't be reached). §18c markScroll / fitBox.
  // a viewer of a shared sheet (#409) reads the drawer: what would change or roll looks unavailable (the click guard, §20,
  // blocks it and says why); the HP amount box can't be typed in
  if (VIEW && typeof viewAllowed === 'function') { box.querySelectorAll('button').forEach(b => { if (!b.classList.contains('winx') && !viewAllowed(b)) b.setAttribute('aria-disabled', 'true'); }); box.querySelectorAll('input,select,textarea').forEach(i => { i.disabled = true; }); }
  markScroll(box);
  if (kb) { const f = [...box.querySelectorAll('button, input')].find(x => !x.disabled && !x.classList.contains('winx') && x.offsetParent !== null); if (f) f.focus({ preventScroll: true }); }
  // phones: the drawer folds open (grid row + content fade, §4 foldOpen); already open: the new content fades in.
  // Desktop: the window brings itself in with its CSS animation.
  if (wasOpen) { softIn(deskFine() ? box.lastElementChild : box.firstElementChild); foldOpen(box, false); return; }
  foldOpen(box, true);
}
// Conditions opens where Rest and ☰ do (Menno, 3 Dec, H12-2): phones, its fold moves up under the header buttons'
// row, above the tiles; the tile drawers (HP, Core stats, Armour…) fold back under the tiles. Desktop: .kcond starts
// its window under the name line like the ☰ menu (app.css).
function placeDrawer(box, kind){
  const cond = kind === 'cond', fold = box.closest('.fold'); box.classList.toggle('kcond', cond);
  const at = cond ? $('#syncmsg') : $('#turnstrip'); if (!fold || !at) return;
  if (cond ? fold.nextElementSibling !== at : fold.previousElementSibling !== at) at.parentNode.insertBefore(fold, cond ? at : at.nextSibling);
}
// close the open header drawer (animated shut on phones, winOut on desktop), then repaint the tiles
function closeDrawer(){
  const box = $('#hpedit'); if (!box || box.hidden) return;
  const done = () => { box.hidden = true; box.innerHTML = ''; drawerKind = null; freeHp = false; paintVitals(); refocus(drawerFrom); drawerFrom = ''; };
  if (deskFine()) return winOut(box, done);
  foldShut(box, done);
}
// older name for closeDrawer, used by the hpclose action (§20)
const closeHpMenu = closeDrawer;
// A tap outside the open drawer (HP, Armour, Speed, Initiative, Conditions) closes it, like the Sections menu (§14):
// the tap still does what it was for (an Attack button attacks too). Not a tap on the tiles row or the conditions
// row and button (they open, switch or close drawers themselves), nor in what sits on top (the roll card, a bubble,
// a dialog, typed dice, a throw), and not the end of a drag or scroll: a pointer that moved more than 10 px since
// it went down. On desktop the drawer is a window and §4 closes it (modalBox). Capture phase: the tap's own handler
// may redraw what was tapped, and a detached target would look like "outside".
// A tap that went down inside the drawer is never "outside" (#75, 12 Nov: on Android, tapping the Amount box with the
// page scrolled focused it, body.typing (§19) unpinned the header, the header jumped up the page before the click, so
// the click landed on the sheet behind and the drawer shut, keyboard and all).
let drawerDown = null;
document.addEventListener('pointerdown', e => { const box = $('#hpedit');
  drawerDown = { x: e.clientX, y: e.clientY, inBox: !!(box && !box.hidden && e.target.closest && box.contains(e.target)) }; }, true);
document.addEventListener('click', e => {
  const box = $('#hpedit'); if (!box || box.hidden || !drawerKind || modalBox()) return;
  // (that stray click, on whatever moved under the finger, the HP tile included, does nothing either)
  if (e.detail && drawerDown && drawerDown.inBox) { drawerDown = null; if (e.target.isConnected && !box.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } return; }
  if (box.contains(e.target) || !e.target.isConnected || e.target.closest('#vitals,#condrow,#condbtn,[data-act="condmenu"],[data-act="hpedit"],[data-act="hpmenu"],#dock,#bubble,.bubble,.modal,.cfm,.confirm,.ownask,.throwfx,.dmaker,.fbpop')) return;
  const d = drawerDown; drawerDown = null;
  if (d && e.detail && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;   // (e.detail 0: a key press, no pointer)
  closeDrawer();
}, true);

// ── Damage and the vitals row ──────────────────────────────────────────────────────────────────────────────
// take n damage: temp HP first, then HP (never below 0). Changes S only; the caller saves and repaints.
// damage: temp HP first; damage taken while already at 0 HP is a failed death save (rules: any damage at 0 HP)
function hurt(n){ const down = S.hp <= 0, t = Math.min(S.temp, n); S.temp -= t; S.hp = Math.max(0, S.hp - (n - t)); if (down && n - t > 0) S.dsF = Math.min(3, (S.dsF||0) + 1);
  if (S.hp <= 0 && S.conc) S.conc = null;   // falling unconscious ends concentration
  else if (S.conc && n > 0) ccAdd(n); }   // still up and concentrating: the CON save prompt (§8b, #346)
// the vitals tile row: HP, AC, speed, initiative (each opens its drawer) and 🎲 Roll (Quick roll, §18d)
function vitalsHtml(){
  return hpTile() + statsTile()
    + '<button type="button" class="vt tile" data-term="Armour Class" aria-expanded="'+(drawerKind==='term:Armour Class')+'"><div class="k ka"><span class="kl">{{sheet.header.armour}}</span><span class="ks" aria-hidden="true">{{sheet.header.armourShort}}</span></div><div class="v">'+ICON.ac+D.ac+'</div><span class="vh">{{sheet.page.explainTail}}</span></button>'
    + '<button type="button" class="vt tile'+(effSpeed() !== D.speedM ? ' cut' : '')+'" data-term="Speed" aria-expanded="'+(drawerKind==='term:Speed')+'"><div class="k">{{sheet.header.speed}}</div><div class="v">'+ICON.speed+'<span data-u="m">'+effSpeed()+'</span><small data-uu="m">m</small></div><span class="vh">{{sheet.page.explainTail}}</span></button>'
    + '<button type="button" class="vt tile" data-term="Initiative" aria-expanded="'+(drawerKind==='term:Initiative')+'"><div class="k ki"><span class="kl">{{sheet.header.initiative}}</span><span class="ks" aria-hidden="true">{{sheet.header.initiativeShort}}</span></div><div class="v">'+ICON.init+sgn(D.initiative)+'</div><span class="vh">{{sheet.page.explainTail}}</span></button>'
    + '<button type="button" class="vt tile" data-act="rollflow" id="rollbtn" aria-expanded="'+rollBoxOpen+'" aria-label="{{attr:sheet.header.quickRollAnyCheck}}"><div class="k">{{sheet.header.roll}}</div><div class="v">🎲</div></button>';
}
// repaint the vitals row, and the HP value in an open HP drawer
// The confirmation when Damage, Heal or Temp HP is applied with an amount (Menno, 8 Nov): the button pops, the HP
// number in the window and on the tile flashes red / green / blue, and "−7", "+7" or "+7 temp" floats up from it.
// Plain motion only (no sound); with reduced motion just the colour flash. kind: 'dmg' | 'heal' | 'temp'. The quick
// buttons (−5 … +5, Full) use it too, with the button pressed as from; n = 0 (already full) only pops the button.
function hpFx(kind, n, from){
  const btn = from || document.querySelector('#hpedit [data-act="'+kind+'"]'), txt = (kind === 'dmg' ? '−' : '+') + n + (kind === 'temp' ? ' {{plain:sheet.header.tempShort}}' : '');
  const calm = typeof reduceMotion === 'function' && reduceMotion();
  if (btn && !calm) { btn.classList.remove('hpdone'); void btn.offsetWidth; btn.classList.add('hpdone'); setTimeout(() => btn.classList.remove('hpdone'), 600); }
  if (!n) return;
  ['#hpval', '#vitals .hptile .v'].forEach(sel => { const el = document.querySelector(sel); if (!el) return;
    el.classList.remove('hpflash', 'fx-dmg', 'fx-heal', 'fx-temp'); void el.offsetWidth; el.classList.add('hpflash', 'fx-'+kind); setTimeout(() => el.classList.remove('hpflash', 'fx-'+kind), 600);
    if (calm) return;
    const r = el.getBoundingClientRect(); if (!r.width) return;
    const f = document.createElement('span'); f.className = 'hpfloat fx-'+kind; f.setAttribute('aria-hidden', 'true'); f.textContent = txt;
    f.style.left = (r.left + r.width / 2) + 'px'; f.style.top = r.top + 'px'; document.body.appendChild(f); setTimeout(() => f.remove(), 1000); });
}
// Puts html into el (outer: replaces el itself) only when it changed. Opening or closing a drawer repaints the tiles
// just to mark which one is open: rewriting the whole row for that rebuilt every tile, restyled the header three
// times and restarted the low-HP warning (job #54, 11 Nov). So: the same markup as last time → nothing; only
// aria-expanded different → those attributes set in place; anything else → written as before. el._html is what this
// wrote last into this very element (a full render() makes new elements, which start without it). Returns true when
// it wrote the markup.
const EXPANDED = / aria-expanded="(?:true|false)"/g;
function putHtml(el, html, outer){
  const last = el._html;
  if (last === html) return false;
  if (last != null && last.replace(EXPANDED, '') === html.replace(EXPANDED, '')) {
    const want = html.match(EXPANDED) || [], have = outer ? [el].concat([...el.querySelectorAll('[aria-expanded]')]) : [...el.querySelectorAll('[aria-expanded]')];
    if (have.length === want.length) { have.forEach((e, i) => e.setAttribute('aria-expanded', /true/.test(want[i]) ? 'true' : 'false')); el._html = html; return false; }
  }
  if (outer) { const n = document.createElement('template'); n.innerHTML = html; const ne = n.content.firstElementChild; el.replaceWith(n.content); if (ne) ne._html = html; }
  else { el.innerHTML = html; el._html = html; }
  return true;
}
function paintVitals(){ const v = $('#vitals'); if (v && putHtml(v, vitalsHtml())) fitTiles(); const hv = $('#hpval'); if (hv) hv.textContent = hpVal(); paintHpBar();
  const cr = $('#condrow'); if (cr) putHtml(cr, condRow());   // the conditions row under the tiles (§12b)
  const cb = $('#condbtn'); if (cb && putHtml(cb, condBtn(), true)) fitHdr();   // and the header button's count (and whether its word fits)
  const db = $('#dthbox'); if (db && drawerKind === 'hp') db.outerHTML = dsBox();
  if (typeof ccPaint === 'function') ccPaint(); }   // an open concentration check, from here or another device (§8b, #346)

// ── Tile values that always fit ────────────────────────────────────────────────────────────────────────────
// A tile's value never clips (UX review, 8 Nov 2026: Speed "13.5 m" showed as "13 ." at 390 px, HP "111/111" ran past
// its tile at 320). When a value is wider than its tile, the whole row first drops its icons (#vitals.tight, app.css),
// then a value that still doesn't fit gets a smaller font size of its own (its small parts, "/145" and "m", are sized in
// em, so they shrink with it; never under 10 px). Runs after every paint, again a frame later (the unit pass, §3b, may
// have turned metres into feet by then), when the row changes width (watchTiles: ResizeObserver) and when web fonts
// finish loading (force: true; FONTS_DONE below).
function fitTiles(force){
  if (measureLater(fitTiles)) return;   // (during render(): once, in its frame, §4 batchLayout)
  const v = $('#vitals'); if (!v || !v.offsetWidth) return;
  const vals = [...v.querySelectorAll('.vt .v')], over = () => vals.filter(x => x.scrollWidth > x.clientWidth + 0.5);
  // already fitted: the same tiles at the same width with the same values (render's frame, the observers and a paint
  // can all ask in one frame). Nothing to do, and no reset below that would lay the page out again.
  const key = v.offsetWidth + '|' + v.textContent, last = fitTiles.last;
  if (force !== true && last && last.v === v && last.el === vals[0] && last.key === key) return;
  fitTiles.last = { v, el: vals[0], key };
  vals.forEach(x => { x.style.fontSize = ''; }); v.classList.remove('tight');
  if (!over().length) return;
  v.classList.add('tight');
  for (const x of over()) {
    const fs = parseFloat(getComputedStyle(x).fontSize);
    x.style.fontSize = Math.max(10, Math.floor(fs * x.clientWidth / x.scrollWidth * 10) / 10) + 'px';
    for (let i = 0; i < 6 && x.scrollWidth > x.clientWidth + 0.5 && parseFloat(x.style.fontSize) > 10; i++) x.style.fontSize = (parseFloat(x.style.fontSize) - 0.5) + 'px';
  }
}
let tileObs = null, tileMut = null, tileFrame = 0;
// started by render() (§13) for each new #vitals: refit on width changes, after the fonts load and a frame after paints
function watchTiles(){
  const v = $('#vitals'); if (!v) return;
  if (tileObs) tileObs.disconnect(); if (tileMut) tileMut.disconnect();   // the last #vitals' watchers (#89: the text one was never dropped)
  if (window.ResizeObserver) { let w = -1; tileObs = new ResizeObserver(() => { if (v.offsetWidth !== w) { w = v.offsetWidth; fitTiles(); fitHdr(); } }); tileObs.observe(v); }
  if (window.MutationObserver) (tileMut = new MutationObserver(() => { if (!tileFrame) tileFrame = requestAnimationFrame(() => { tileFrame = 0; fitTiles(); }); })).observe(v, { childList: true, characterData: true, subtree: true });
  fitTiles();
}
// When web fonts finish loading (they change the tiles' and tabs' widths, and can change the header's height): refit
// the tiles, the tab strip's edges and the header's bottom (--hdrB, fitDock), in the next frame. Listened to once,
// here: reading document.fonts.ready on every render() laid the fresh page out on the spot (8 Nov, the boot render's
// speed; §4 batchLayout).
const FONTS_DONE = () => requestAnimationFrame(() => { fitTiles(true); fitHdr(true); tabEdges(); fitDock(); fitScrollHdr(); });
try { document.fonts.addEventListener('loadingdone', FONTS_DONE); } catch (_) { /* no font loading API */ }

// ── Full screen ────────────────────────────────────────────────────────────────────────────────────────────
// The full-screen button left of ☰ (Menno, 8 Nov): the sheet fills the whole screen, without the browser's bars, at
// the table. Only where the browser can do it (Chrome and others on Android and computers; iPhone browsers have no
// element full screen) and not when the sheet already runs as an
// installed app (the manifest's display: standalone, or iOS's home-screen mode), where there are no bars to hide.
// Browsers only go full screen from a tap, so it never starts by itself. <html> is what goes full screen, so
// everything fixed (the roll card, toasts, ↕ Sections, menus, dialogs) stays inside it and keeps working.
const FS_ICON = {
  // four corners pointing out (go full screen) / pointing in (leave it), drawn like the ☰ lines next to them
  on:  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  off: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
// the element shown full screen right now (null when none), with the older webkit name
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
// true where a full-screen button makes sense: the API is there and allowed, and the sheet isn't an installed app
function fsOk(){
  try {
    if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) return false;
    // an installed app has no use for it; but while this button's own full screen is on, display-mode reads
    // "fullscreen" too, and the button must stay to leave it (Menno, 10 Nov: it disappeared)
    if (navigator.standalone || (!fsEl() && window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches)) return false;
    return !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  } catch (_) { return false; }
}
// the button (render(), §13, puts it in the header's button row, left of ☰; '' where full screen can't work)
function fsBtn(){
  if (!fsOk()) return '';
  const on = !!fsEl(), lab = on ? '{{attr:sheet.page.leaveFullScreen}}' : '{{attr:sheet.page.fullScreen}}';
  return '<button type="button" class="btn menubtn fsbtn" id="fsbtn" data-act="fullscreen" aria-pressed="'+on+'" aria-label="'+lab+'">'+(on ? FS_ICON.off : FS_ICON.on)+'</button>';
}
// The 🗺️ Board button (#238, map mode): left of full screen in the header's button row (render(), §13), on your own
// sheet once it's at a table (SR.table, §23). It opens that table's board (/board/<table id>, web/board.js); the board's
// ← Sheet comes back here (dt-board-back on this device). Not on shared sheets, private copies or the try-out sheets.
// The tables arrive after the first render (srBoot, §23, asks window.SHEET.tables()), so the button is painted again
// once that answer is in (the wrapper below), and its address follows the table picked at the moment it's tapped.
function boardTable(){ try { return SR.table && !VIEW && !window.SHEET.copy && !window.SHEET.trial && /^[a-z0-9]{15}$/.test(SR.table.id) ? SR.table : null; } catch (_) { return null; } }
function boardBtn(){
  const t = boardTable();
  if (!t) return '<span id="boardbtn" hidden></span>';
  return '<a class="btn menubtn boardbtn" id="boardbtn" href="/board/'+t.id+'" aria-label="{{attr:board.sheet.openLabel}}" title="{{attr:board.sheet.open}}" style="text-decoration:none"><span aria-hidden="true">🗺️</span></a>';
}
function paintBoardBtn(){ const b = $('#boardbtn'); if (!b) return; const h = boardBtn(); if (b.outerHTML !== h) { b.outerHTML = h; fitHdr(true); } }
// The Spells tab's 📍 Place on map (§8b) needs a table with a map on it (#1240): drawn again when that changes, also when the
// player picks another table (§23 srSetTable)
let mapHad = !!boardTable() && boardTable().map !== false;
function mapPaint(){ const t = boardTable(), now = !!t && t.map !== false; if (now !== mapHad) { mapHad = now; paintSpells(true); } }
if (typeof window.SHEET.tables === 'function') {
  const askTables = window.SHEET.tables;
  const afterTables = () => { paintBoardBtn(); mapPaint(); };
  window.SHEET.tables = function(){ const p = askTables.apply(this, arguments); Promise.resolve(p).then(() => setTimeout(afterTables, 0), () => {}); return p; };
}
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('#boardbtn'); if (!a) return;
  const t = boardTable(); if (!t) { e.preventDefault(); return; }
  a.href = '/board/' + t.id; ls.set('dt-board-back', { t: t.id, u: location.pathname });
});
// The label of the header's Rest button (§13): its icon in a span of its own, so a narrow phone can drop the icon and
// keep the word (#214, fitHdr). The text comes from the text editor, so whatever precedes the first letter is the icon.
function restLabel(){
  const t = '{{sheet.page.rest}}', m = t.match(/^([^\p{L}&<]+)(.+)$/u);
  return m ? '<span class="rico" aria-hidden="true">'+m[1]+'</span>'+m[2] : t;
}
// the tap (§20): in or out of full screen (a refused request, e.g. a frame without permission, changes nothing)
function toggleFullscreen(){
  const de = document.documentElement;
  try {
    const p = fsEl() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (de.requestFullscreen || de.webkitRequestFullscreen).call(de);
    if (p && p.catch) p.catch(() => {});
  } catch (_) { /* not allowed here */ }
}
// any change (the button, Esc, the browser's own exit): swap the icon and label, and re-measure the header's bottom
// (the sticky header's --hdrB places the desktop windows) and the Conditions word
const FS_CHANGE = () => { const b = $('#fsbtn'); if (b) { const f = document.activeElement === b; b.outerHTML = fsBtn(); if (f && $('#fsbtn')) $('#fsbtn').focus({ preventScroll: true }); } fitHdr(true); fitDock(); };
document.addEventListener('fullscreenchange', FS_CHANGE);
document.addEventListener('webkitfullscreenchange', FS_CHANGE);

// ── The header's fit: the name, the Conditions button's word ───────────────────────────────────────────────
// The name and the header's buttons (Menno, 8 Nov; rows rearranged 11 Nov, #51):
//   - the name is never cut: where two lines at its size aren't enough beside the buttons (a long name on a 320–390 px
//     phone), it steps down 1 px at a time, to NAME_MIN px at the least, until it shows whole (like the tiles,
//     fitTiles); a name still cut at that size gets a third line (h1.n3). Since 11 Nov (#51) the name has its row to
//     itself on phones, and the four buttons share the row under it (#214, 18 Nov). Where they don't fit the labels
//     shorten first: Rest drops its icon (.noico), then ⚠ its word (.nolab, Rest's icon back if that leaves room); only
//     if the row still doesn't fit does the full-screen button go (.nofs; ☰ has it on phones anyway, §18);
//   - the ⚠ Conditions button shows its word next to the icon where the word shows whole (the species-and-class
//     line that shared that row moved to the Stats tab, Menno 10 Nov: whoShort, §10).
//     Otherwise just the icon, with the count of active conditions, which always shows (a short "Cond." read worse
//     than the icon alone, and the word is never cut mid-way).
// Measured after render (§4 batchLayout), when the header changes width (watchTiles), when the count changes
// (paintVitals), in or out of full screen and when the fonts load (force: true). Skipped when nothing it depends on
// changed (paintVitals runs on every HP change).
const NAME_MIN = 15;
// true when the name shows only part of itself (the two-line limit hides some, or a word runs past its box)
// (measured with the limit lifted: both the -webkit- and the standard line-clamp, which newer Chromium applies on its
// own and which leaves the hidden lines out of scrollHeight; and with words kept whole, so a word too wide for the
// box counts as cut rather than as broken mid-way: "IRONVO / W")
function nameCut(nm){
  const shown = nm.clientHeight, st = nm.style;
  st.setProperty('-webkit-line-clamp', 'none'); st.setProperty('line-clamp', 'none'); st.display = 'block'; st.overflowWrap = 'normal';
  const full = nm.scrollHeight, wide = nm.scrollWidth > nm.clientWidth;   // (no slack: 1 px over already breaks the word)
  st.removeProperty('-webkit-line-clamp'); st.removeProperty('line-clamp'); st.display = ''; st.overflowWrap = '';
  return full > shown + 4 || wide;
}
function fitHdr(force){
  if (measureLater(fitHdr)) return;
  const row = $('.idrow'), lab = $('#condbtn .cblab'), nm = $('.namebtn .nm'), h1 = nm && nm.closest('h1');
  if (!row || !row.offsetWidth) return;
  const key = row.offsetWidth + '|' + ($('#condbtn') || {}).textContent + '|' + !!$('#fsbtn'), last = fitHdr.last;
  if (force !== true && last && last.row === row && last.key === key) return;
  fitHdr.last = { row, key };
  // the labels first (the name's row doesn't depend on them: app.css gives each row's buttons their own column)
  row.classList.remove('nolab', 'noico', 'nofs');
  const tb = row.querySelector(':scope > .tbtns'), over = () => !!tb && tb.getBoundingClientRect().right > row.getBoundingClientRect().right + 1;
  // the word would be cut, or a button has grown to two lines (taller than ☰)
  const cut = () => !!lab && (lab.scrollWidth > lab.clientWidth + 1 || ['#condbtn', '#restbtn'].some(s => $(s) && $('#menubtn') && $(s).offsetHeight > $('#menubtn').offsetHeight + 4));
  const tight = () => over() || cut();
  if (tight()) row.classList.add('noico');
  if (tight()) { row.classList.add('nolab'); row.classList.remove('noico'); if (tight()) row.classList.add('noico'); }
  if (tight() && $('#fsbtn')) row.classList.add('nofs');
  if (!h1) return;
  const shrink = () => { h1.style.fontSize = '';
    for (let i = 0; i < 16 && nameCut(nm); i++) { const fs = parseFloat(getComputedStyle(h1).fontSize); if (fs <= NAME_MIN) break; h1.style.fontSize = Math.max(NAME_MIN, fs - 1) + 'px'; } };
  h1.classList.remove('n3'); shrink();
  // still cut at the smallest size: a third line rather than "Thistlewoo…"
  if (nameCut(nm)) h1.classList.add('n3');
  fitScrollHdr();   // the name's height may have changed (#78)
}


// ── The name scrolls away, the avatar stays (#78, Menno 12 Nov) ─────────────────────────────────────────────
// On phones and tablets the name's row scrolls off the top with the page, so actions, spells and items get more room;
// the buttons, tiles and tabs stay pinned. How: the sticky header's top is pulled up by the name row's height
// (--hdrup on .top, app.css), so the browser itself slides it up as the page scrolls: no layout change, nothing jumps.
// The avatar (crest) stays: while the header slides it moves down and shrinks to the size of the buttons beside it
// (Conditions and Rest on the left of that row, full screen and ☰ on the right), and grows back on the way up. Only
// translate and scale move (--cdx, --cdy, --cs), in step with the scroll: a CSS scroll-driven animation where the
// browser has one (app.css, crestmini), else a passive scroll listener sets the same two properties once a frame.
// The name fades out as it leaves (opacity, same timeline). Reduced motion: no sizes in between, it switches at halfway (.mini). Off on desktop (one header row) and while a
// field outside the header has the keyboard (§19 unpins the header then).
const SCROLL_TL = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: scroll()'));
let hdrUp = 0, hdrFrom = 0, crestS = 1, crestFrame = 0;
// the header's hidden part (px) right now: what the name row takes off the pinned header's visible height
const hdrUpNow = () => document.body.classList.contains('typing') && !document.body.classList.contains('typinghdr') ? 0 : hdrUp;
// Measures the header (untransformed boxes only) and sets --hdrup, --hs0 (the scroll offset where sliding starts),
// --cdx / --cdy / --cs (the avatar's end place and size). Called with the header's other fits.
function fitScrollHdr(){
  if (measureLater(fitScrollHdr)) return;
  const top = $('.top'), app = $('#app'), row = $('.idrow'), crest = row && row.querySelector(':scope > .crest'), rb = $('#restbtn') || $('#menubtn');
  if (!top || !app || !crest || !rb || !row.offsetWidth) return;
  let up = 0, dx = 0, dy = 0, s = 1;
  if (!matchMedia('(min-width:1040px), (max-height:480px)').matches) {   // (a short screen unpins the header, app.css: nothing to slide)
    const rr = row.getBoundingClientRect(), bt = rb.getBoundingClientRect().top - rr.top, bh = rb.offsetHeight;
    const ct = crest.offsetTop - row.offsetTop, ch = crest.offsetHeight, cw = crest.offsetWidth;
    if (bt >= 8 && ch && bh) { up = Math.round(bt); s = Math.min(1, bh / ch); dy = Math.round((bt + bh / 2) - (ct + ch / 2)); dx = -Math.round(cw * (1 - s) / 2); }
  }
  const from = Math.max(0, Math.round(app.getBoundingClientRect().top + scrollY)), key = [up, from, dx, dy, s].join('|');
  if (fitScrollHdr.key === key && fitScrollHdr.top === top) return; fitScrollHdr.key = key; fitScrollHdr.top = top;   // (a redraw makes a new .top, without the values below: #1051)
  hdrUp = up; hdrFrom = from; crestS = s;
  top.classList.toggle('nohs', !up);   // nothing to scroll away (desktop, or measured before layout): no scroll-driven fade (#198 items 7, 20)
  const st = top.style; st.setProperty('--hdrup', up + 'px'); st.setProperty('--hs0', from + 'px');
  st.setProperty('--cdx', dx + 'px'); st.setProperty('--cdy', dy + 'px'); st.setProperty('--cs', String(Math.round(s * 1000) / 1000));
  crestStep();
}
// One frame of the avatar for the current scroll: reduced motion switches .mini at halfway; without scroll-driven
// animations it sets translate and scale itself (the same end values as the CSS animation).
function crestStep(){
  crestFrame = 0;
  const row = $('.idrow'), c = row && row.querySelector(':scope > .crest'), h1 = row && row.querySelector('.who h1'); if (!c) return;
  const up = hdrUpNow(), p = up ? Math.min(1, Math.max(0, (scrollY - hdrFrom) / up)) : 0, calm = reduceMotion();
  row.classList.toggle('mini', calm && p >= .5);
  if (SCROLL_TL || calm) { c.style.translate = c.style.scale = ''; if (h1) h1.style.opacity = ''; const f0 = row.querySelector(':scope > .fstop'); if (f0) f0.style.opacity = ''; return; }
  if (h1) h1.style.opacity = p ? String((1 - p).toFixed(3)) : '';   // the name fades as it leaves
  const ft = row.querySelector(':scope > .fstop'); if (ft) ft.style.opacity = p ? String((1 - p).toFixed(3)) : '';   // and full screen above ☰ (#198)
  c.style.translate = p ? 'calc(var(--cdx) * ' + p.toFixed(3) + ') calc(var(--cdy) * ' + p.toFixed(3) + ')' : '';
  c.style.scale = p ? String((1 - (1 - crestS) * p).toFixed(3)) : '';
}
// Phones (#966, Menno 17 Dec): a top panel (Quick roll, Conditions, Rest, ☰, the tile drawers) opened while the page is
// at its top would sit under the try-out banner, the big avatar and the name. Scroll on to where the header is compact
// first, so the panel gets that room. At once, no glide: it opens often (DESIGN.md §3). Called before the panel is
// placed, so its height fits the compact header. Desktop and short screens: nothing slides (hdrUp 0), nothing moves.
function hdrCompact(){ const up = hdrUpNow(), to = hdrFrom + up; if (up && scrollY < to) scrollTo({ top: to, behavior: 'instant' }); }
addEventListener('scroll', () => { if (crestFrame || (SCROLL_TL && !reduceMotion())) return; crestFrame = requestAnimationFrame(crestStep); }, { passive: true });
addEventListener('resize', () => fitScrollHdr());
