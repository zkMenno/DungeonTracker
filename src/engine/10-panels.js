/* ============================================================================
   §10 PANELS — the Combos, Stats and Combat tabs, the Notes tab's change list, and Action Resources (pips, pools)
   Defines: classEmo(), combosPanel / paintCombos, statsCards / statsTab / skillsCard (also the desktop sidebars; skills sort and drag: skSort, skRepaint), throwHtml(),
   weaponCard / combatPanel / paintCombat, favourite attacks, autoEconomy(), tracked / baseline / changes() (the
   change list), pipsHtml(), useBlock / paintUse (trackers in bubbles), HAS_ARROWS, resHtml / paintRes, comboCard().
   Relies on: DATA, D, RES, resBy, itemSpellOn, MODS, USE_RES, WORD, ADDED, DDB_INV, ddbQty, FIRST_NAME, esc, $ (§2), S, ui, saveUi, VIEW,
   DB, COINS, ARROW_N, freshState (§3), §4 deskFine / reduceMotion, §5 dmgTag, §8b spell helpers, §9 combos / SIG_W.
   At run time: linkify / decorate / G (§16), applySecOrder (§14), bindDragList (§18c), syncTableHtml (§21) and the
   item helpers in §11. paintRes() is the usual "something changed" repaint: it also repaints the change list, vitals,
   ammo and the Spells tab. HAS_ARROWS is worked out from DATA as this file loads.
   ============================================================================ */
// ability key → "STR"
const abbr = a => a.toUpperCase();
const CLASS_EMOJI = {Fighter:'⚔️', Rogue:'🗡️', Barbarian:'🪓', Bard:'🎻', Cleric:'✝️', Druid:'🌿', Monk:'👊', Paladin:'🛡️', Ranger:'🏹', Sorcerer:'🔥', Warlock:'👁️', Wizard:'🧙', Artificer:'⚙️'};
// emoji for a class (🎖️ for any other)
const classEmo = name => CLASS_EMOJI[name] || '🎖️';

// ── Combos tab ─────────────────────────────────────────────────────────────────────────────────────────────
// Favourite combos by id (ui.cbFav, this device). Automatic combo ids describe the role (auto-rider, auto-b-heal…),
// not the spell, so swapping a spell keeps the star; older per-spell auto-b-… ids are mapped onto the two roles.
const cbFavs = () => Array.isArray(ui.cbFav) ? [...new Set(ui.cbFav.map(id => /^auto-b-(?!heal$|other$)/.test(id) ? (/heal/.test(id) ? 'auto-b-heal' : 'auto-b-other') : id))] : [];
// star or unstar a combo and repaint the Combos tab
function toggleCbFav(id){ const f = cbFavs().slice(), i = f.indexOf(id); if (i < 0) f.push(id); else f.splice(i, 1); ui.cbFav = f; saveUi(); paintCombos(); }
// Combos tab: ⭐ favourites on top (starred order, drag to reorder), then the player's own (§9b, #932: ＋ New combo,
// outside any pack layout), then the pack's own layout (PACK.panels.combos, sections and extra cards) or a plain list
function combosPanel(){
  const mine = myCombos(), all = combos(), favs = cbFavs().map(id => all.find(c => c.id === id) || mine.find(c => c.id === id)).filter(Boolean);
  const favSec = favs.length ? '<section class="card sechead"><h2><span class="emo" aria-hidden="true">⭐</span>{{sheet.combos.favourites}}'+(favs.length > 1 ? '<span class="qrdraghint">'+(deskFine() ? '{{sheet.combos.dragToReorder}}' : '{{sheet.combos.holdAndDragTo}}')+'</span>' : '')+'</h2></section>'
    + '<div class="combos cbfavlist" data-gl="cbf">'+favs.map(comboCard).join('')+'</div>' : '';
  // with favourites on top, the plain list gets its own heading so both read as sections (a pack layout brings its own)
  const full = !VIEW && !cmbRoom();
  // (a shared sheet with no combos at all: one line, not an empty tab; review nit)
  if (VIEW && !mine.length && !all.length) return '<section class="card sechead"><p class="small muted">{{sheet.combos.my.noneYet}}</p></section>';
  const mySec = VIEW && !mine.length ? '' : '<section class="card sechead"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🛠️</span>{{sheet.combos.my.title}}</h2>'
    + (VIEW ? '' : '<button type="button" class="btn small" data-act="cbnew"'+(full ? ' disabled aria-describedby="cbfull"' : '')+'>{{sheet.combos.my.new}}</button>')+'</div>'
    + (full ? '<p class="small muted" id="cbfull">{{sheet.combos.my.full n='+CMB_MAX.n+'}}</p>' : !mine.length ? '<p class="small muted">{{sheet.combos.my.empty}}</p>' : '')+'</section>'
    + (mine.length ? '<div class="combos mycombos" data-gl="cb:my">'+listSort(mine, 'cb:my', c => c.id).map(comboCard).join('')+'</div>' : '');
  const allHead = all.length && (favs.length || mySec) ? '<section class="card sechead"><h2><span class="emo" aria-hidden="true">💥</span>{{sheet.combos.allCombos}}</h2></section>' : '';
  return favSec + mySec + (PACK.panels && PACK.panels.combos ? PACK.panels.combos() : allHead+'<div class="combos" data-gl="cb:all">'+listSort(all, 'cb:all', c => c.id).map(comboCard).join('')+'</div>');
}
// a pack's own sections (Ranged, Melee…) get their saved order too: each .combos box is a list of its own ('cb:p0', 'cb:p1'…)
function cbPackOrder(el){
  [...el.querySelectorAll('.combos:not([data-gl])')].forEach((box, i) => { const n = box.dataset.gl = 'cb:p'+i, rows = [...box.children].filter(r => r.dataset.gk);
    listSort(rows, n, r => r.dataset.gk).forEach(r => box.appendChild(r)); });
}
// repaint the Combos tab in place, keeping the scroll position
// (the keyboard's place too: the same button, or the card's first one when that button is gone, Giant's Might's Grow)
function paintCombos(){ const el = document.querySelector('[data-panel="combos"]'); if (!el) return; const y = window.scrollY, a = document.activeElement, card = el.contains(a) && a.closest('.combo'), key = el.contains(a) && ctlKey(a); el.innerHTML = combosPanel(); cbPackOrder(el); markText(el);
  const same = card && [...el.querySelectorAll('.combo')].find(c => c.dataset.cb === card.dataset.cb);
  if (key) refocus(key, same || el); if (same) refocus('.btn', same); window.scrollTo(0, y); }
// ── Stats tab ──────────────────────────────────────────────────────────────────────────────────────────────
// an emoji per ability (the same set as CHECK_ABIL_EMOJI, §7)
const ABIL_EMO = {str:'💪', dex:'🤸', con:'❤️', int:'🧠', wis:'🦉', cha:'🎭'};
// six ability tiles: roll bonus big (brass, like dice), score small in its own pill; each opens its glossary bubble
function abilitiesHtml(){
  return '<div class="abil">' + ['str','dex','con','int','wis','cha'].map(a =>
    '<button class="ab tile" data-term="'+esc(ABIL_NAME[a])+'"><div class="k"><span class="ae" aria-hidden="true">'+ABIL_EMO[a]+'</span>'+esc(ABIL_NAME[a])+'</div><div class="m">'+sgn(D.mod[a])+'<small>{{sheet.stats.rollBonus}}</small></div><div class="s">'+D.score[a]+'<small>score</small></div><span class="vh">{{sheet.page.explainTail}}</span></button>').join('') + '</div>';
}
// a small d20 outline for roll pills and their legend
const D20 = '<svg class="d20" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 2.2l8.5 4.9v9.8L12 21.8l-8.5-4.9V7.1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 7.5l4.3 7.6H7.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// small d20 roll button next to a save or skill (attr = its data-save / data-skill attribute)
const rollPill = (attr, label, bonus) => '<button class="rollpill" '+attr+' aria-label="{{attr:sheet.stats.roll what='+esc(label)+' bonus='+sgn(bonus)+'}}">'+D20+'<span>'+sgn(bonus)+'</span></button>';
// saving throw rows (dot = proficient), with any save notes (Brave) under them
function savesHtml(){
  return '<div class="list">' + D.saves.map(s => '<div class="row"><span class="dot '+(s.prof?'p':'')+'"></span><span class="nm"><button class="term" data-term="'+esc(s.name)+'">'+esc(s.name)+'</button></span>'+rollPill('data-save="'+s.a+'"', s.name+' save', s.bonus)+'</div>').join('') + '</div>'
    + '<p class="small muted" style="margin:8px 0 0">'+D20+' {{sheet.stats.rollBonusTapTo}}'+(D.saveNotes.length?'<br>'+esc(D.saveNotes.join('; ')):'')
    // the items the numbers already hold (Cloak of Protection), for people rolling their own dice (H4-11)
    + ((D.saveFrom || []).length ? '<br>{{sheet.stats.savesInclude who='+esc(D.saveFrom.join(' and '))+'}}' : '')+'</p>';
}
// skill rows (dot = proficient or expertise, then the ability) and the legend, in the player's sort (skSort; Menno,
// 12 Nov, #79: the same choice as Quick roll's, remembered per character). In Custom order the rows drag (skDrag).
const skSort = () => { const k = sortKind(ui.skSort); return k === 'sheet' ? 'name' : k; };   // no Sheet order here: the skills are alphabetical (#198 item 11); a saved "sheet" reads as Name
const skOrder = () => Array.isArray(ui.skOrder) ? ui.skOrder : [];
function skillsHtml(){
  const drag = skSort() === 'custom';
  return '<div class="list'+(drag ? ' skdrag' : '')+'">' + sortRows(D.skills, skSort(), skOrder(), s => s.name, s => s.name, s => s.bonus).map(s => '<div class="row skrow" data-k="'+esc(s.name)+'"><span class="dot '+(s.exp?'e':s.prof?'p':'')+'"></span><span class="ab3">'+abbr(s.a)+'</span><span class="nm"><button class="term" data-term="'+esc(s.name)+'">'+esc(s.name)+'</button></span>'+rollPill('data-skill="'+esc(s.name)+'"', s.name, s.bonus)+'</div>').join('') + '</div>'
   + '<p class="small muted" style="margin:8px 0 0"><span class="dot p" style="display:inline-block"></span> <button type="button" class="term" data-term="Proficient">proficient</button> &nbsp; <span class="dot e" style="display:inline-block"></span> <button type="button" class="term" data-term="Expertise">expertise</button><br>'+D20+' {{sheet.stats.rollBonusTapTo}}'
   // Jack of All Trades: which rows it's in (every skill without a dot), so a +2 on an untrained skill reads right
   + (D.skills.some(s => s.jack) ? '<br>{{sheet.stats.jackSkills bonus='+sgn(D.jack)+'}}' : '')+'</p>';
}
// passive Perception, Investigation and Insight
// (and the species' and class's senses with their range, Darkvision 18 m: D&D Beyond lists them here too; the name opens
// its bubble when the glossary has one, e.g. the species trait)
function sensesHtml(){
  return '<dl class="kv"><dt>Passive Perception</dt><dd class="num">'+D.passive.perception+'</dd><dt>Passive Investigation</dt><dd class="num">'+D.passive.investigation+'</dd><dt>Passive Insight</dt><dd class="num">'+D.passive.insight+'</dd>'
    + (D.senses || []).map(x => '<dt>'+(G[x.name] ? '<button type="button" class="term" data-term="'+esc(x.name)+'">'+esc(x.name)+'</button>' : esc(x.name))+'</dt><dd class="num">'+x.m+' m</dd>').join('')+'</dl>';
}
// armour, weapon, tool and language proficiencies; each one opens its glossary bubble (§16)
function profsHtml(){
  const p = D.profs;
  const t = (label, key) => '<button type="button" class="term" data-term="'+esc(key||label)+'">'+esc(label)+'</button>';
  const list = arr => arr.length ? arr.join(', ') : '—';
  return '<dl class="kv"><dt>{{sheet.stats.armour}}</dt><dd>'+list(p.armor.map(x => t(x, x==='Shields' ? 'Shields' : x+' armour')))+'</dd>'
    + '<dt>{{sheet.stats.weapons}}</dt><dd>'+list(p.weapons.map(x => t(x, x+' weapons')))+'</dd>'
    + '<dt>{{sheet.stats.tools}}</dt><dd>'+list(p.tools.map(x => t(x, profKey(x))))+'</dd>'
    + '<dt>{{sheet.stats.languages}}</dt><dd>'+list(p.langs.map(x => t(x, profKey(x))))+'</dd>'
    // defences: only the rows a character has (most have none)
    + [['resist', '{{sheet.stats.resistances}}'], ['immune', '{{sheet.stats.immunities}}'], ['vuln', '{{sheet.stats.vulnerabilities}}']]
      .filter(([k]) => (p[k] || []).length).map(([k, label]) => '<dt>'+label+'</dt><dd>'+p[k].map(x => t(x)).join(', ')+'</dd>').join('')
    + '</dl>'
    + '<p class="small muted" style="margin:8px 0 0">{{sheet.stats.tapAnyProficiencyFor}}</p>';
}
// The short line at the top of the sheet (Stats tab, and under the name on desktop; #198 item 10, Menno picked it):
// "Level 6 Halfling, Rogue 3 and Fighter 3", class levels without subclasses; one class: "Level 5 Halfling Rogue".
// Subclasses and the proficiency bonus are on the Traits tab's "Your character" card (#682), and Grow has its own.
function whoShort(cls){
  const cl = DATA.classes.map(k => k.name+' '+k.level), sp = esc(DATA.race.name);
  return '<p class="'+(cls || 'wholine')+'">'+(cl.length > 1 ? '{{sheet.stats.whoShortMulti level='+esc(D.totalLevel)+' species='+sp+' classes='+esc(cl.slice(0, -1).join(', '))+' last='+esc(cl[cl.length - 1])+'}}'
    : '{{sheet.stats.whoShort level='+esc(D.totalLevel)+' species='+sp+' cls='+esc((DATA.classes[0] || {}).name || '')+'}}')+'</p>';
}
// Stats tab left column (also the desktop sidebar). The Stats tab puts the skills second, right after the abilities
// (statsTab; Menno, 12 Nov, #79); the desktop sidebars keep them in their own column.
const abilCard = () => '<section class="card"><div class="cardhead"><h2><span class="emo" aria-hidden="true">💪</span>{{sheet.stats.abilities}}</h2><span class="small muted">{{sheet.stats.tapForDetails}}</span></div>'+abilitiesHtml()
  // a flat bonus to ability checks (Harkon's Bite, H4-11): the tiles show the modifier, so say what to add with your own dice
  + ((D.checkNotes || []).length ? '<p class="small muted" style="margin:8px 0 0">'+esc(D.checkNotes.join(' '))+'</p>' : '')+'</section>';
const statsCards = () => whoShort() + abilCard() + statsRest();
const statsTab = () => whoShort() + abilCard() + skillsCard() + statsRest();
const statsRest = () => '<section class="card"><h2><span class="emo" aria-hidden="true">🛡️</span>{{sheet.stats.savingThrows}}</h2>'+savesHtml()+'</section>'
  + '<section class="card"><h2><span class="emo" aria-hidden="true">👁️</span>{{sheet.stats.senses}}</h2>'+sensesHtml()+'</section>'
  + '<section class="card"><h2><span class="emo" aria-hidden="true">🎓</span>{{sheet.stats.proficiencies}}</h2>'+profsHtml()+'</section>';
// Stats tab skills card (also the desktop sidebar)
// (the sort sits in the card's head; skDrag binds the drag once on the sheet's grid, which holds both cards (Stats tab
// and desktop sidebar) and outlives their redraws; bindListDrags binds it again after a full render. Not on the page
// body: a blocking touch listener there would hold back scrolling around the roll card, tools/test/roll-card.js)
const skillsCard = () => { skDrag();
  return '<section class="card skcard"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🎲</span>{{sheet.stats.skills}}</h2>'+sortSelect('class="qrsort sksort"', skSort(), true)+'</div>'
    + (skSort() === 'custom' ? '<p class="small muted skhint">'+(deskFine() ? '{{menu.quickRoll.dragToReorder}}' : '{{menu.quickRoll.holdAndDragTo}}')+'</p>' : '')
    + skillsHtml()+'</section>'; };
// redraws every skills card in place (the Stats tab and, on desktop, the sidebar)
function skRepaint(){ document.querySelectorAll('.skcard').forEach(c => { c.outerHTML = skillsCard(); }); }
function skDrag(){
  const g = document.querySelector('main .grid'); if (g) bindDragList(g, 'sk', '.skdrag > .skrow', r => r.dataset.k, order => { ui.skOrder = dragOrder(order, skOrder()); saveUi(); skRepaint(); });
}
document.addEventListener('change', e => { const t = e.target; if (!t || !t.matches || !t.matches('select.sksort')) return;
  ui.skSort = sortKind(t.value); saveUi(); const inDesk = !!t.closest('.col-skills'); skRepaint();
  const again = document.querySelector((inDesk ? '.col-skills' : '.panel') + ' select.sksort'); if (again) again.focus(); });

// ── Combat tab: attacks ────────────────────────────────────────────────────────────────────────────────────
// What to throw at the table, from "1d8+3 + 2d6": big dice, smaller flat bonus, "+" between the parts. A part that
// isn't dice ("1d6 ×2" is fine) is shown as plain text.
function throwHtml(str){
  return String(str).split(/\s\+\s/).map(part => {
    const m = part.trim().match(/^(\d*d\d+)\s*([+−-]\s*\d+)?\s*(×\d+)?$/);
    if (!m) return '<span class="throw"><span class="tbon">'+esc(part)+'</span></span>';
    return '<span class="throw"><span class="dice tdie">'+m[1]+'</span>'+(m[2]?'<span class="tbon">'+esc(m[2].replace(/\s/g,''))+'</span>':'')+(m[3]?'<span class="tbon">'+m[3]+'</span>':'')+'</span>';
  }).join('<span class="tplus">+</span>');
}
// one weapon on the Combat tab: star and name (tap it: the item's tooltip, as on the Gear tab; Menno, 2 Dec, H11-8), 🎲 Attack, range, hit, damage, mastery (or an unpicked one, greyed)
// and properties, then the pack's weaponTip if it has one (folded to one line, foldTips)
function weaponCard(w){
  const m = w.mastery ? '<span class="chip">'+esc(w.mastery)+'</span>' : (w.masteryOnItem ? '<span class="chip ghost" title="{{attr:sheet.combat.pickThisWeaponAs}}">'+esc(w.masteryOnItem)+': not picked</span>' : '');
  const row = (lbl, thr, meta) => '<span class="wl">'+lbl+'</span><span class="wt">'+thr+'</span><span class="wm">'+(meta||'')+'</span>';
  return '<div class="atk '+(isFav(w.name)?'hero':'')+'"><div class="atkhead"><div class="t">'+favBtn(w.name)+itemName(w.name)+(w.equipped?'':' <span class="small muted">{{sheet.combat.spare}}</span>')+'</div><span class="atkgo">'+'<button class="btn primary go atkbtn" data-hit="'+esc(w.name)+'">{{sheet.combat.attack}}</button></span></div>'
    + (w.range ? '<div class="small muted wrange">{{sheet.combat.range range='+esc(w.range)+'}}</div>' : '')
    + '<div class="wgrid">'
    + row('{{sheet.combat.toHit}}', throwHtml('d20'+sgn(w.hit)), '')
    + '<span class="wl">{{sheet.combat.damage}}</span><span class="wt">'+throwHtml(w.dice+sgn(w.dmgMod))+'</span><span class="wm">'+dmgTag(w.dmgType)+'</span>'
    + (w.versatile ? '<span class="wl">{{sheet.combat.twoHanded}}</span><span class="wt">'+throwHtml(w.versatile+sgn(w.dmgMod))+'</span><span class="wm"></span>' : '')
    + '</div>'
    + '<div class="chips">'+m+w.props.map(p=>'<span class="chip ghost">'+esc(p)+'</span>').join('')+'</div>'
    + (PACK.weaponTip ? foldTips('w:'+w.name, PACK.weaponTip(w)) : '')
    + '</div>';
}
// Tip boxes (#209): every <p class="tip"> a pack puts on a card (weapons today; spells and combos the same way) folds
// to one line with a chevron and opens with a tap. Open or shut is remembered per tip on this device (ui.tipOpen,
// keyed by card, e.g. "w:Spear"); shut is the default. A <details>, so the keyboard and screen readers get it for free.
const tipIsOpen = k => !!(ui.tipOpen && ui.tipOpen[k]);
// One folded text (the tip boxes here, a resource's text in §10 resFold, an item's "what it does" in §11 useFold):
// <summary> holds the closed one-line preview as plain words (.foldln) and the chevron; the text itself, where
// linkify() turns rule words into glossary buttons, sits under it (.foldbd), shown once open. Nothing tappable goes in
// <summary>: a screen reader reads it as one button, so a glossary button inside it can't be reached, and its tap also
// folded the box (axe nested-interactive, 20 on the test sheets; QA report 26 Nov, #3). Open, the preview line is kept
// for screen readers only and the chevron stays at the top right (app.css). cls: the <details> classes, tx: the text's
// class (tiptx, usetx), on both. html is HTML already escaped by its maker; the preview drops its tags.
// pre: optional markup (chips) in front of the folded line, kept out of the open text (gear rows, Menno 9 Dec)
// body: what shows when open, where that is more than the line (a spell's details with 📍 Place on map, #1240): .more, so
// it always opens, also when the line itself fits
function foldBox(cls, key, html, tx, pre, body){
  const line = String(html || '').replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return '<details class="'+cls+(body ? ' more' : '')+'" data-tipk="'+esc(key)+'"'+(tipIsOpen(key) ? ' open' : '')+'><summary>'+(pre || '')+'<span class="'+tx+' foldln">'+line+'</span><span class="chev" aria-hidden="true"></span></summary>'   // esc-ok: html and line are escaped HTML (see above)
    + '<div class="'+tx+' foldbd">'+(body || html)+'</div></details>';   // esc-ok: as above
}
function foldTips(k, html){
  let n = 0;
  return String(html || '').replace(/<p class="tip">([\s\S]*?)<\/p>/g, (_, inner) => foldBox('tip', k + (n++ ? '#'+n : ''), inner, 'tiptx'));
}
// (also the Gear tab's folded "what it does" lines, details.use, #276)
document.addEventListener('toggle', e => { const d = e.target; if (!d || !d.classList || !(d.classList.contains('tip') || d.classList.contains('use')) || !d.dataset.tipk) return;
  const o = Object.assign({}, ui.tipOpen); if (d.open) o[d.dataset.tipk] = 1; else delete o[d.dataset.tipk];
  ui.tipOpen = o; saveUi(); }, true);
// A folded line whose whole text fits needs no chevron and no tap (H13-7, Menno 8 Dec: "descriptions … that fit on
// one line don't need the collapsible arrows"): .fits, measured after anything new is drawn, a resize or a tab
// change (one pass a frame); a line that stops fitting gets its chevron back. Its summary leaves the tab order then.
let foldFitQ = 0;
function foldFit(){
  foldFitQ = 0;
  const todo = [];   // (a line may be two lines high, .resrow: then it's the height that says whether the text fits)
  document.querySelectorAll('details.use:not([open]):not(.more), details.tip:not([open])').forEach(d => {
    const l = d.querySelector(':scope > summary .foldln'); if (!l || !l.offsetParent) return;
    const fits = l.scrollWidth <= l.clientWidth + 1 && l.scrollHeight <= l.clientHeight + 4;
    if (fits !== d.classList.contains('fits')) todo.push([d, fits]);
  });
  todo.forEach(([d, fits]) => {
    d.classList.toggle('fits', fits);
    const sm = d.querySelector(':scope > summary'); if (fits) sm.setAttribute('tabindex', '-1'); else sm.removeAttribute('tabindex');
  });
}
const foldFitSoon = () => { if (!foldFitQ) foldFitQ = requestAnimationFrame(foldFit); };
if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  const hasEl = ms => {
    for (let i = 0; i < ms.length; i++) {
      const a = ms[i].addedNodes, r = ms[i].removedNodes;
      for (let j = 0; j < a.length; j++) if (a[j].nodeType === 1) return true;
      for (let j = 0; j < r.length; j++) if (r[j].nodeType === 1) return true;
    }
    return false;
  };
  new MutationObserver(ms => { if (!foldFitQ && hasEl(ms)) foldFitSoon(); }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', foldFitSoon);
  // (a line that fits opens nothing: there's nothing more to read)
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('details.fits > summary')) e.preventDefault(); }, true);
}
// Favourite attacks by name: outlined cards with a filled star (ui.favs, this device). Until you star or unstar
// one, it's the signature weapon (SIG_W, §9).
const favs = () => Array.isArray(ui.favs) ? ui.favs : (SIG_W ? [SIG_W.name] : []);
// is this attack starred?
const isFav = n => favs().includes(n);
// ☆ / ★ button before an attack's name in its card header, like the star on spells and combos (#209: never in a tip
// or over text, nor under the floating Sections button)
const favBtn = n => '<button class="spstar atkstar'+(isFav(n)?' on':'')+'" data-act="fav" data-k="'+esc(n)+'" aria-pressed="'+isFav(n)+'" aria-label="'+(isFav(n)?'{{attr:spells.tab.removeFav}}':'{{attr:spells.tab.addFav}}')+'">'+(isFav(n)?'★':'☆')+'</button>';
// star or unstar an attack and repaint the Combat tab
function toggleFav(n){ const f = favs().slice(), i = f.indexOf(n); if (i < 0) f.push(n); else f.splice(i, 1); ui.favs = f; saveUi(); paintCombat(); }
// Attack list order: your own (ui.wOrder, this device), changed by dragging the cards or in ↕ Sections → Reorder.
// [name, card HTML] for the equipped weapons + the plain unarmed strike (when Martial Arts doesn't make it a weapon),
// in this device's saved order; names not in the saved order keep their place at the end
function atkItems(){
  const items = D.weapons.filter(w=>w.equipped).map(w => [w.name, weaponCard(w)])
    .concat(!D.unarmed ? [] : [[D.unarmed.name, '<div class="atk'+(isFav(D.unarmed.name)?' hero':'')+'"><div><div class="t">'+favBtn(D.unarmed.name)+esc(D.unarmed.name)+'</div><div class="stats"><span>{{sheet.combat.hit}} <b>'+sgn(D.unarmed.hit)+'</b></span><span>{{sheet.combat.damage}} <b>'+D.unarmed.flat+'</b> bludgeoning</span></div></div></div>']]);
  const ord = ui.wOrder || [], pos = k => { const i = ord.indexOf(k); return i < 0 ? 999 : i; };
  return items.map((x,i)=>[x,i]).sort((a,b) => (pos(a[0][0]) - pos(b[0][0])) || (a[1]-b[1])).map(x=>x[0]);
}
// repaint the Combat tab in place (then Action Resources, the saved card order and the drag handles)
function paintCombat(){ const el = document.querySelector('[data-panel="combat"]'); if (!el) return; el.innerHTML = combatPanel(); markText(el); paintRes(); applySecOrder(el); bindListDrags(); }
// drag to reorder: attack cards and other actions (Combat), favourite combos (Combos), favourite spells and each spell
// level (Spells), the Gear tab's item lists and the Traits cards; each drop saves the new order and repaints that tab
function bindListDrags(){
  skDrag();
  // the attacks, other actions, spell levels and Traits cards (#681): like the Gear tab's, the mouse or a finger's hold
  // anywhere on the row, or the grip at once when ↕ Sections → Reorder shows them
  bindDragList(document.querySelector('[data-panel="combat"]'), 'atk', '.atklist > .atkdrag', r => r.dataset.key, order => { ui.wOrder = order; saveUi(); paintCombat(); }, { handle: '.ghandle', scroll: true });
  bindDragList(document.querySelector('[data-panel="combat"]'), 'act', '[data-gl="act"] > .actdrag', r => r.dataset.gk, gearReorder, { handle: '.ghandle', scroll: true });
  bindDragList(document.querySelector('[data-panel="spells"]'), 'splv', '[data-gl^="sp:"] > .spell', r => r.dataset.gk, gearReorder, { handle: '.ghandle', scroll: true });
  bindDragList(document.querySelector('[data-panel="traits"]'), 'tr', '[data-gl^="tr:"] > .trdrag', r => r.dataset.gk, gearReorder, { handle: '.ghandle', scroll: true, summary: true });
  document.documentElement.classList.toggle('grips', gripsOn());   // the grips show only when ↕ Sections → Reorder says so (§14, Menno 9 Dec)
  const cbs = document.querySelector('[data-panel="combos"]'); if (cbs) cbPackOrder(cbs);
  bindDragList(cbs, 'cb', '[data-gl^="cb"] > .combo', r => r.dataset.gk, gearReorder, { handle: '.ghandle', scroll: true, tall: true });   // (every combo list; Menno, 31 Dec)
  bindDragList(document.querySelector('[data-panel="spells"]'), 'spfav', '.spfavlist > .spell', r => r.querySelector('.spstar').dataset.k, order => {
    ui.spFav = order.concat((ui.spFav||[]).filter(n => !order.includes(n))); saveUi(); paintSpells(); });
  // the Gear tab's item lists (#622, §11 gearReorder): the mouse or a finger's hold on the row, or the grip at once
  // (shown by ↕ Sections → Reorder, #681); the page
  // scrolls along for a long Backpack
  bindDragList(document.querySelector('[data-panel="gear"]'), 'gear', '[data-gl] > .item.gr', r => r.dataset.gk, gearReorder, { handle: '.ghandle', scroll: true });
}
// Move an attack one place up (d = -1) or down (d = 1) and save the order: the ▲ / ▼ in ↕ Sections → Reorder (§14).
function moveAtk(k, d){
  const keys = atkItems().map(x=>x[0]), i = keys.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= keys.length) return;
  [keys[i], keys[j]] = [keys[j], keys[i]]; ui.wOrder = keys; saveUi();
  paintCombat();
}
// ── Turn at a glance ───────────────────────────────────────────────────────────────────────────────────────
// "Turn at a glance" for any character, built from the sheet: attacks, spells by casting time, and D&D Beyond
// actions by activation type. Returns [tag, glossary term, [options…]] rows (Action, Bonus action, Reaction,
// Free). A pack's turnEconomy() replaces it with hand-written advice.
function autoEconomy(){
  const uniq = a => [...new Set(a.filter(Boolean))];
  const acts = t => uniq((DATA.actions||[]).filter(a => a.act === t).map(a => a.name.replace(/^Font of Magic: /,'')).filter(n => !/^Circle Spell:|^Create Spell Slot/.test(n)));
  const sp = (DATA.spells||[]).filter(x => (x.prepared || x.always || !x.level) && (x.from !== 'item' || itemSpellOn(x)));
  const cast = re => uniq(sp.filter(x => re.test(x.castTime||'')).sort((a,b) => (spIsFav(b.name)-spIsFav(a.name)) || a.level - b.level).map(x => x.name));
  const list = (pre, a, n) => a.length ? pre + a.slice(0, n).join(', ') + (a.length > n ? '…' : '') : '';
  const w = D.weapons.filter(x => x.equipped).sort((a,b) => (isFav(b.name)-isFav(a.name)))[0];
  const atkSp = cast(/action$/).filter(n => { const x = sp.find(y => y.name === n); return x && !x.level && (x.dmg||[]).length; });
  const ea = (DATA.classes||[]).some(c => /Fighter|Barbarian|Monk|Paladin|Ranger/.test(c.name) && c.level >= 5);
  return [
    ['A','Action', [w ? '{{plain:sheet.combat.attackWith weapon='+w.name.toLowerCase()+' hit='+sgn(w.hit)+'}}'+(ea?' {{plain:sheet.combat.twiceExtra}}':'') : '{{plain:sheet.combat.attack2}}',
      list('{{plain:sheet.combat.cantrip}} ', atkSp, 3), list('{{plain:sheet.combat.castASpell}} ', cast(/1 action$/).filter(n => (sp.find(y => y.name === n)||{}).level > 0), 4), list('', acts(1), 3),
      '{{plain:sheet.combat.dashDisengageDodgeHelp}}']],
    ['B','Bonus action', [list('{{plain:sheet.combat.cast}} ', cast(/bonus action/), 5), list('', acts(3).filter(n => !/^Create Spell Slot/.test(n)), 4), '{{plain:sheet.combat.drinkAPotion}}']],
    ['R','Reaction', ['{{plain:sheet.combat.opportunityAttackWhenAn}}', list('{{plain:sheet.combat.cast}} ', cast(/reaction/), 4), list('', acts(4), 3)]],
    ['F','Free / once per turn', [list('', acts(2), 3), list('', uniq((DATA.actions||[]).filter(a => /^Metamagic/.test(a.name)).map(a => a.name.replace(/^Metamagic: /,''))).length ? ['{{plain:sheet.combat.metamagic list='+uniq((DATA.actions||[]).filter(a => /^Metamagic/.test(a.name)).map(a => a.name.replace(/^Metamagic: /,''))).join(', ')+'}}'] : [], 1),
      '{{plain:sheet.combat.moveUpToM m='+D.speedM+'}}', '{{plain:sheet.combat.talkOrInteractWith}}']]
  ].map(([k,t,l]) => [k, t, l.filter(Boolean)]);
}
// Combat tab: the strip of active states (Rage…), attacks, an empty #res card that paintRes() fills with Action
// Resources, then the turn-at-a-glance card (Menno, 18 Nov: resources before the turn card by default; Reorder still wins)
function combatPanel(){
  const econ = PACK.turnEconomy ? PACK.turnEconomy() : autoEconomy();   // [tag, glossary term, [options…]] rows for the turn card
  return activeBar()+'<section class="card"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🎯</span>{{sheet.combat.attacks}}</h2><span class="atktools">'+helpQ('attacks')+'<button type="button" class="term modeinfo" data-term="Advantage">{{sheet.combat.iGettingAdvantage}}</button></span></div><div class="atklist" data-gl="atk">'
    + atkItems().map(([k, html]) => '<div class="atkdrag dgr" data-key="'+esc(k)+'" data-gk="'+esc(k)+'">'+dragGrip(esc(k), esc(k))+html+'</div>').join('')
    + '</div>'+(PACK.attackNote ? '<p class="small muted" style="margin:10px 0 0">'+PACK.attackNote()+'</p>' : '')+'</section>'
    + featActsCard()     // Breath Weapon and the player's custom actions, '' without any
    + companionsCard()   // 🐾 familiars, beast companions… (§12c), '' without any
    + '<section class="card" id="res"></section>'
    + '<section class="card"><h2><span class="emo" aria-hidden="true">🧭</span>'+WORD.turn+'</h2><div class="econ rows">' + econ.map(([k,t,l],i) => '<div class="ecr"><button class="tag term '+k+'" data-term="'+esc(t)+'"><span class="ecnum" aria-hidden="true">'+(i+1)+'</span>'+esc(t)+'</button><ul class="ecl">'+l.filter(Boolean).map(x=>'<li><span>'+esc(x)+'</span></li>').join('')+'</ul></div>').join('') + '</div></section>';
}
// ── Combat tab: other actions with a roll ──────────────────────────────────────────────────────────────────
// D.featActs (§1 derive): D&D Beyond actions that deal damage by themselves (a Dragonborn's Breath Weapon) and the
// player's own custom actions from D&D Beyond (AppTester-03 check, 8 Nov: neither had a button). Each card looks like
// a weapon's: 🎲 Attack when it has an attack roll (then the usual hit → damage flow, as SPELL_W), else 🎲 Roll for
// its damage with the save's DC on the card (featEffect). One with nothing to roll is just its name and text. A D&D
// Beyond action with its own counter (Breath Weapon: uses = proficiency bonus) spends one use per roll and shows
// what's left; with none left the button waits for a rest. Shared sheets show the cards; the buttons say read-only.
const FEAT_ACT_TERM = { 1: 'Action', 3: 'Bonus action', 4: 'Reaction' };
// the counter a D&D Beyond action spends (never for a custom action: D&D Beyond doesn't count those)
const featRes = fa => fa.custom ? null : (r => r && !r.spell ? r : null)(resFind(fa.name));
// its text: D&D Beyond's {{…}} numbers filled in, feet in metres, one paragraph
// (D&D Beyond's short texts write "{{…}}<strong>d10</strong>", which reads "3 d10" once the markup's gone; ftText, §8b,
// turns "15-ft." into metres)
const featText = fa => ftText(fillTpl(fa.text || '', D.totalLevel))
  .replace(/(\d)\s+d(\d)/g, '$1d$2').replace(/\s+/g, ' ').trim();
function featActsCard(){
  const list = D.featActs || []; if (!list.length) return '';
  const row = (lbl, thr, meta) => '<span class="wl">'+lbl+'</span><span class="wt">'+thr+'</span><span class="wm">'+(meta||'')+'</span>';
  return '<section class="card featcard"><h2><span class="emo" aria-hidden="true">✨</span>{{sheet.combat.otherActions}}</h2><div class="atklist" data-gl="act">'
    + listSort(list, 'act', fa => fa.key).map(fa => { const r = featRes(fa), left = r ? r.max - S[r.key] : null, roll = fa.hit != null || !!fa.dice, t = featText(fa);
      return '<div class="actdrag dgr" data-gk="'+esc(fa.key)+'">'+dragGrip(esc(fa.key), esc(fa.name))+'<div class="atk featact" data-feat="'+esc(fa.key)+'"><div class="atkhead"><div class="t">'+esc(fa.name)
        + (fa.custom ? ' <span class="chip ghost">{{sheet.combat.customAction}}</span>' : '')+'</div>'
        + (roll ? '<button class="btn primary go atkbtn" data-act="featroll" data-k="'+esc(fa.key)+'"'+(left === 0 ? ' disabled' : '')+'>'+(fa.hit != null ? '{{sheet.combat.attack}}' : '{{sheet.combat.featRoll}}')+'</button>' : '')+'</div>'
        // (when it's used, Action / Bonus action / Reaction, opens its glossary bubble; then the range and the uses left)
        + (FEAT_ACT_TERM[fa.act] || fa.range || left != null ? '<div class="small muted wrange">'+[FEAT_ACT_TERM[fa.act] && '<button type="button" class="term" data-term="'+FEAT_ACT_TERM[fa.act]+'">'+FEAT_ACT_TERM[fa.act]+'</button>',
            fa.range && '{{sheet.combat.range range='+esc(fa.range+' m')+'}}', left != null && '<span class="featleft">{{sheet.combat.featLeft n='+left+' max='+r.max+'}}</span>'].filter(Boolean).join(', ')+'</div>' : '')
        + (roll || fa.save ? '<div class="wgrid">'
          + (fa.hit != null ? row('{{sheet.combat.toHit}}', throwHtml('d20'+sgn(fa.hit)), '') : '')
          + (fa.save ? row('{{sheet.combat.saveRow}}', '<span class="throw"><span class="tbon">'+(fa.save.dc ? '{{sheet.combat.saveDc dc='+esc(fa.save.dc)+' ability='+esc(fa.save.ab.toUpperCase())+'}}' : '{{sheet.combat.saveNoDc ability='+esc(fa.save.ab.toUpperCase())+'}}')+'</span></span>', '') : '')
          + (fa.dice ? row('{{sheet.combat.damage}}', throwHtml(fa.dice+(fa.dmgMod ? sgn(fa.dmgMod) : '')), dmgTag(fa.type)) : '')
          + '</div>' : '')
        + (t ? '<p class="small featxt">'+esc(t.length > 260 ? t.slice(0, 257).replace(/\s\S*$/, '')+'…' : t)+'</p>' : '')
        + '</div></div>'; }).join('')
    + '</div></section>';
}
// 🎲 on one of them: spend its counter (if it has one), then the attack flow or the damage card
function featRoll(key){
  const fa = (D.featActs || []).find(x => x.key === key); if (!fa) return;
  const r = featRes(fa);
  if (r) { if (S[r.key] >= r.max) return; S[r.key]++; save(); paintCombat(); }
  cur = null; checkRoll = null; closeTip();
  if (fa.hit != null) {
    // (as a spell attack would: no weapon riders, Sneak Attack or crit range, unless D&D Beyond calls it a weapon)
    const p = parseDice(fa.dice || '');
    SPELL_W[fa.name] = { name: fa.name, spell: true, ranged: false, finesse: false, a: 'str', hit: fa.hit, dice: p.n ? p.n+'d'+p.d : '0d4', dmgMod: fa.dmgMod || 0,
      dmgType: fa.type || '', props: [], versatile: null };
    return attackGo(fa.name);
  }
  if (fa.dice) return featEffect(fa);
}
// The damage card for a save or automatic action, like a save spell's (§8b spellEffect): the DC, the dice veiled
// while they roll (shared with the table, §23), then the total; half on a success when the text says so.
function featEffect(fa){
  const p = parseDice(fa.dice), flat = fa.dmgMod || 0; let vals = rollDice(p.n, p.d), srv = null;
  // half damage on a success: only when the text says so ("half as much damage", "half damage"), not for any "half"
  // ("half your proficiency bonus", "speed halved"; #392)
  const half = /\bhalf (as much|(the|that|this) )?damage\b|\bhalf as much\b/i.test(fa.text || '');
  const card = veil => '<div class="head"><span class="title">'+esc(fa.name)+'</span><button class="x" data-act="close" aria-label="{{attr:spells.cast.close}}">×</button></div>'
    + (fa.save ? '<div class="stepnote dmgc"><b>'+(fa.save.dc ? '{{spells.cast.dcSave dc='+esc(fa.save.dc)+' ability='+esc(fa.save.ab.toUpperCase())+'}}' : '{{sheet.combat.saveNoDc ability='+esc(fa.save.ab.toUpperCase())+'}}')+'</b> '+(half ? '{{spells.cast.halfDamageOnA}}' : '{{spells.cast.targetsRollToResist}}')+'</div>' : '')
    + '<div class="nums"><span class="n'+(veil?' still':'')+'">'+(veil ? '?' : sum(vals) + flat)+'<small>{{spells.cast.damage types='+esc(String(fa.type || '').toLowerCase())+'}}</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">'+esc(fa.name)+'</span><span class="dc">'+p.n+'d'+p.d+'</span> '
    + (veil ? vals.map(() => '<b class="die q">?</b>').join(' + ') : vals.map((v, i) => dieF(v, 'fa'+i)).join(' + '))+(flat ? ' <span class="mod">'+sgn(flat)+'</span>' : '')+' = <b>'+(veil ? '?' : sum(vals) + flat)+'</b></div>'
    + (veil ? '' : srMark(srv)) + '</div>'
    + (veil ? '' : '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
  showRoll(card(true), false, 'next');
  const fk = FX['el_'+String(fa.type || '').toLowerCase()] ? 'el_'+String(fa.type).toLowerCase() : 'spell';
  const me = {}; featEffect.me = me;
  afterShared({ dice: [{ n: p.n, s: p.d }], mod: flat, label: fa.name, kind: 'spell' },
    (res, s2) => { srv = res ? res.srv : s2; if (res) vals = res.vals[0]; },
    () => fx(fk, () => { if (featEffect.me !== me) return; vals.forEach((v, i) => flipKeys.add('fa'+i)); if (!$('#dock').hidden) showRoll(card(false), true); flipKeys.clear(); }, asDice(vals, p.d).slice(0, 12)));
}
// ── Change list ────────────────────────────────────────────────────────────────────────────────────────────
// the parts of S the change list compares (every resource key included)
// (worked out when asked: RES changes when gear with charges is dropped or got back, §11 refreshCharges)
const tracked = () => ['hp','temp','insp',...RES.map(r => r.key),'spent','hd','coins','gear'];
// the reference state that changes are measured against: the snapshot from the last Clear, else D&D Beyond's numbers
function baseline(){ return S.base || freshState(); }
// deep copy of the tracked parts of S, taken when you clear the change list (the caller stores it as S.base)
function snapshotBase(){ const b = {}; tracked().forEach(k => b[k] = JSON.parse(JSON.stringify(S[k]))); return b; }
// Every difference between S and the baseline, as a list of changes to make in D&D Beyond: HP, temp HP,
// inspiration, resources, items used, dropped or (un)equipped, coins, hit dice, and items added here that D&D Beyond
// doesn't have yet.
// L (optional, syncLive §21): D&D Beyond as it is right now, from a fresh reading. Then every line compares this sheet
// with that reading instead of with the last sync's copy, so an edit already made on D&D Beyond drops off the list and
// the D&D Beyond column shows its real value (Menno, 12 Nov: entered there, still listed here).
let LIVE = null;   // the latest reading of D&D Beyond on this page (syncLive §21), for the Notes change list
function changes(L){
  // each change: t (one line), where (how to enter it on D&D Beyond), and for the sync table: what, here (this sheet), ddb
  const f = L ? Object.assign({}, baseline(), { hp: L.hp, temp: L.temp, insp: L.insp, coins: L.coins, hd: L.hd }) : baseline(), out = [], add = (t, where, what, here, ddb) => out.push({t, where, what, here: here == null ? '' : String(here), ddb: ddb == null ? '' : String(ddb)});
  if (S.hp !== f.hp) { const d = S.hp - f.hp; add('{{plain:sheet.changes.hpOf from='+f.hp+' to='+S.hp+' max='+D.hpMax+'}}', '{{plain:sheet.changes.tapHitPointsEnter n='+Math.abs(d)+' button='+(d<0?'{{plain:sheet.changes.damage}}':'{{plain:sheet.changes.heal}}')+'}}', '{{plain:sheet.changes.hitPoints}}', S.hp, f.hp); }
  if (S.temp !== f.temp) add('{{plain:sheet.changes.temporaryHp from='+f.temp+' to='+S.temp+'}}', '{{plain:sheet.changes.hitPointsPanelTemp n='+S.temp+'}}', '{{plain:sheet.changes.temporaryHp2}}', S.temp, f.temp);
  if (S.insp !== f.insp) add(S.insp ? '{{plain:sheet.changes.inspGained}}' : '{{plain:sheet.changes.inspUsed}}', S.insp ? '{{plain:sheet.changes.inspOn}}' : '{{plain:sheet.changes.inspOff}}', 'Heroic Inspiration', S.insp?'{{plain:sheet.changes.yes}}':'{{plain:sheet.changes.no}}', f.insp?'{{plain:sheet.changes.yes}}':'{{plain:sheet.changes.no}}');
  RES.forEach(r => { const lv = L ? L.used(r) : undefined, a = lv != null ? lv : f[r.key]||0, b = S[r.key]||0, where = r.ddb || ('{{plain:sheet.changes.actions name='+r.name+'}}'); if (a === b) return;
    if (r.pool) add('{{plain:sheet.changes.poolLine name='+r.name+' from='+(r.max-a)+' to='+(r.max-b)+' max='+r.max+'}}', '{{plain:sheet.changes.poolWhere where='+where+' left='+(r.max-b)+' used='+b+'}}', r.name, '{{plain:sheet.changes.leftOf n='+(r.max-b)+' max='+r.max+'}}', '{{plain:sheet.changes.leftOf n='+(r.max-a)+' max='+r.max+'}}');
    else if (r.max === 1) add(b>a ? '{{plain:sheet.changes.oneSpent name='+r.name+'}}' : '{{plain:sheet.changes.oneRecovered name='+r.name+'}}', b ? '{{plain:sheet.changes.tickBox where='+where+'}}' : '{{plain:sheet.changes.untickBox where='+where+'}}', r.name, b?'{{plain:sheet.changes.used}}':'{{plain:sheet.changes.ready}}', a?'{{plain:sheet.changes.used}}':'{{plain:sheet.changes.ready}}');
    else add('{{plain:sheet.changes.manySpent name='+r.name+' from='+a+' to='+b+' max='+r.max+'}}', b===1 ? '{{plain:sheet.changes.boxTicked where='+where+' n='+b+'}}' : '{{plain:sheet.changes.boxesTicked where='+where+' n='+b+'}}', r.name, '{{plain:sheet.changes.usedOf n='+b+' max='+r.max+'}}', '{{plain:sheet.changes.usedOf n='+a+' max='+r.max+'}}'); });
  const newOnly = n => !ddbQty(n) && ADDED.some(x => x.inv.name === n);   // counted here, but D&D Beyond doesn't list it yet: the Add line covers it
  const sp0 = L ? {} : f.spent||{}, sp1 = S.spent||{};
  const spentMoved = new Set([...Object.keys(sp0), ...Object.keys(sp1)].filter(n => (sp0[n]||0) !== (sp1[n]||0) && !newOnly(n)));
  // Dropped and unequipped gear (S.gear, §2), measured from the last Clear (else from none). An item whose count also
  // changed through use (S.spent) gets one quantity line below, with both counted in.
  // (both as the layer that counts, gearEff §2: no-op facts left out, junk from an odd tracker harmless). Two D&D Beyond entries of the same
  // name (a spare dagger and an equipped one) are told apart: "Dagger (equipped, ×1)".
  const g0 = gearEff(S.base ? S.base.gear : null), g1 = gearEff(S.gear), lostIn = (g, n) => DDB_INV.filter(i => i.name === n).reduce((a, i) => a + ((g[String(i.id)] || {}).lost || 0), 0);
  if (L) liveGear(L, spentMoved, g1, add); else DDB_INV.forEach(i => { const a = g0[String(i.id)] || {}, b = g1[String(i.id)] || {}, q = i.qty || 0;
    const n = DDB_INV.filter(x => x.name === i.name).length > 1 ? '{{plain:sheet.changes.entryHint name='+i.name+' what='+(i.equipped ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}')+' n='+q+'}}' : i.name;
    const la = a.lost || 0, lb = b.lost || 0, ea = 'eq' in a ? a.eq : !!i.equipped, eb = 'eq' in b ? b.eq : !!i.equipped;
    if (la !== lb && !spentMoved.has(i.name)) {
      if (q - lb <= 0) add('{{plain:sheet.changes.gearGone name='+n+'}}', '{{plain:sheet.changes.gearRemove name='+n+'}}', n, '{{plain:sheet.changes.goneHere}}', q - la);
      else add(n+' '+(q-la)+' → '+(q-lb), '{{plain:sheet.changes.inventoryQuantity name='+n+' n='+(q-lb)+'}}', n, q-lb, q-la); }
    if (ea !== eb && q - lb > 0) add(eb ? '{{plain:sheet.changes.gearEquip name='+n+'}}' : '{{plain:sheet.changes.gearUnequip name='+n+'}}', eb ? '{{plain:sheet.changes.gearTick name='+n+'}}' : '{{plain:sheet.changes.gearUntick name='+n+'}}', n,
      eb ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}', ea ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}');
    // attuned or not here (Gear → Attune / End attunement, §11): tick or untick Attuned on D&D Beyond
    const ta = i.attune && 'at' in a ? !!a.at : !!i.attuned, tb = i.attune && 'at' in b ? !!b.at : !!i.attuned;
    if (i.attune && ta !== tb && q - lb > 0) add(tb ? '{{plain:sheet.changes.gearAttune name='+n+'}}' : '{{plain:sheet.changes.gearUnattune name='+n+'}}', tb ? '{{plain:sheet.changes.gearAtTick name='+n+'}}' : '{{plain:sheet.changes.gearAtUntick name='+n+'}}', n,
      tb ? '{{plain:sheet.changes.attunedV}}' : '{{plain:sheet.changes.notAttunedV}}', ta ? '{{plain:sheet.changes.attunedV}}' : '{{plain:sheet.changes.notAttunedV}}'); });
  spentMoved.forEach(n => { const a = sp0[n]||0, b = sp1[n]||0;
    if (L) return liveSpent(L, n, b, add);
    if (n==='Ball Bearings') add(b ? '{{plain:sheet.changes.bbSpilled}}' : '{{plain:sheet.changes.bbBack}}', b ? '{{plain:sheet.changes.bbRemove}}' : '{{plain:sheet.changes.bbKeep}}', 'Ball Bearings', b?'{{plain:sheet.changes.spilled}}':'{{plain:sheet.changes.inBag}}', a?'{{plain:sheet.changes.spilled}}':'{{plain:sheet.changes.inBag}}');
    // (q0: the count before, with what was dropped since the last Clear put back; q: what the sheet has now)
    else { const q = invQty(n), q0 = q + lostIn(g1, n) - lostIn(g0, n), to = Math.max(0, q-b); add(n+' '+(q0-a)+' → '+to, '{{plain:sheet.changes.inventoryQuantity name='+n+' n='+to+'}}', n, to, q0-a); } });
  COINS.forEach(([k,n]) => { const a = (f.coins||{})[k]||0, b = S.coins[k]||0; if (a !== b) add(n+' '+a+' → '+b+' ('+sgn(b-a)+' '+k+')', '{{plain:sheet.changes.inventoryCurrencySetTo coin='+n+' n='+b+'}}', n, b+' '+k, a+' '+k); });
  D.hitDice.forEach(h => { const a = (f.hd||{})[h.cls]||0, b = S.hd[h.cls]||0; if (a !== b) add('{{plain:sheet.changes.hitDiceSpentOf cls='+h.cls+' from='+a+' to='+b+' total='+h.total+' die='+h.die+'}}', '{{plain:sheet.changes.shortRestUsed cls='+h.cls+' die='+h.die+' n='+b+'}}', '{{plain:sheet.changes.hitDice cls='+h.cls+' die='+h.die+'}}', '{{plain:sheet.changes.ofUsed n='+b+' total='+h.total+'}}', '{{plain:sheet.changes.ofUsed n='+a+' total='+h.total+'}}'); });
  ADDED.filter(x => !x.entered && !(L && L.qty(x.inv.name))).forEach(x => { let i = x.inv;   // (on D&D Beyond now: done)
    const q = !ddbQty(i.name) && (S.spent||{})[i.name] ? itemLeft(i.name) : i.qty;   // used or topped up at the table before it's in D&D Beyond
    if (q < 1) return;
    i = Object.assign({}, i, {qty: q});
    add(i.qty>1 ? '{{plain:sheet.changes.addMany n='+i.qty+' name='+i.name+'}}' : '{{plain:sheet.changes.addOne name='+i.name+'}}', '{{plain:sheet.changes.inventoryAddItemsSearch name='+(x.find||i.name)+'}}'+(x.pick ? '{{plain:sheet.changes.pick pick='+x.pick+'}}' : '')+(i.qty>1 ? '{{plain:sheet.changes.quantity n='+i.qty+'}}' : '')+(i.equipped ? '{{plain:sheet.changes.addItAndTick}}' : '{{plain:sheet.changes.addIt}}'), i.name, '{{plain:sheet.changes.addedHere n='+i.qty+'}}', '{{plain:sheet.changes.notThereYet}}'); });
  return out;
}
// changes(L), gear: each D&D Beyond entry as this sheet has it (dropped, (un)equipped, attuned here: g1, gearEff §2)
// against the same entry in the fresh reading (by its inventory id; gone there = 0). Names counted through use are
// left to liveSpent. Entries D&D Beyond added since the last sync come in with Sync, so they aren't listed here.
function liveGear(L, spent, g1, add){
  DDB_INV.forEach(i => { if (spent.has(i.name)) return;
    const g = g1[String(i.id)] || {}, q = Math.max(0, (i.qty || 0) - (g.lost || 0)), e = 'eq' in g ? g.eq : !!i.equipped, t = i.attune && 'at' in g ? !!g.at : !!i.attuned;
    const o = L.inv(i.id), lq = o ? o.qty || 0 : 0, le = !!(o && o.equipped), lt = !!(o && o.attuned);
    const n = DDB_INV.filter(x => x.name === i.name).length > 1 ? '{{plain:sheet.changes.entryHint name='+i.name+' what='+(i.equipped ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}')+' n='+(i.qty || 0)+'}}' : i.name;
    if (q !== lq) {
      if (q <= 0) add('{{plain:sheet.changes.gearGone name='+n+'}}', '{{plain:sheet.changes.gearRemove name='+n+'}}', n, '{{plain:sheet.changes.goneHere}}', lq);
      else add(n+' '+lq+' → '+q, '{{plain:sheet.changes.inventoryQuantity name='+n+' n='+q+'}}', n, q, lq); }
    if (!q || !lq) return;
    if (e !== le) add(e ? '{{plain:sheet.changes.gearEquip name='+n+'}}' : '{{plain:sheet.changes.gearUnequip name='+n+'}}', e ? '{{plain:sheet.changes.gearTick name='+n+'}}' : '{{plain:sheet.changes.gearUntick name='+n+'}}', n,
      e ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}', le ? '{{plain:sheet.changes.equippedV}}' : '{{plain:sheet.changes.notEquippedV}}');
    if (i.attune && t !== lt) add(t ? '{{plain:sheet.changes.gearAttune name='+n+'}}' : '{{plain:sheet.changes.gearUnattune name='+n+'}}', t ? '{{plain:sheet.changes.gearAtTick name='+n+'}}' : '{{plain:sheet.changes.gearAtUntick name='+n+'}}', n,
      t ? '{{plain:sheet.changes.attunedV}}' : '{{plain:sheet.changes.notAttunedV}}', lt ? '{{plain:sheet.changes.attunedV}}' : '{{plain:sheet.changes.notAttunedV}}'); });
}
// changes(L), an item counted through use (S.spent: arrows, potions, ball bearings): what's left here against the
// count in the fresh reading
function liveSpent(L, n, b, add){
  const lq = L.qty(n);
  if (n === 'Ball Bearings') { const here = b > 0, there = !lq; if (here !== there) add(here ? '{{plain:sheet.changes.bbSpilled}}' : '{{plain:sheet.changes.bbBack}}', here ? '{{plain:sheet.changes.bbRemove}}' : '{{plain:sheet.changes.bbKeep}}', 'Ball Bearings', here?'{{plain:sheet.changes.spilled}}':'{{plain:sheet.changes.inBag}}', there?'{{plain:sheet.changes.spilled}}':'{{plain:sheet.changes.inBag}}'); return; }
  const to = Math.max(0, invQty(n) - b);
  if (to !== lq) add(n+' '+lq+' → '+to, '{{plain:sheet.changes.inventoryQuantity name='+n+' n='+to+'}}', n, to, lq);
}
// the change list as plain text, for the Copy button
function changesText(){
  const when = new Date(S.base ? S.baseAt : DATA.syncedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  return '{{plain:sheet.changes.copyHead name='+DATA.name+' since='+(S.base?'{{plain:sheet.changes.sinceCleared}}':'{{plain:sheet.changes.sinceSync}}')+' when='+when+'}}\n' + changes(LIVE || undefined).map(x=>'- '+x.t+'\n    → '+x.where).join('\n');
}
// the change list card on the Notes tab (Copy, Clear and the table), or a one-line "matches D&D Beyond"
// The D&D Beyond column: from the latest reading on this page (LIVE: the Sync window, Check or the update nudge
// read it) or else the last sync's copy, said so; Check D&D Beyond reads it now (own web sheet only).
function changesHtml(){
  const L = LIVE || undefined, c = changes(L), own = window.SHEET.read && !VIEW;
  const tm = t => new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const note = own ? '<p class="small muted chlive">'+(L ? '{{sheet.changes.checkedAt when='+esc(tm(L.at))+'}}' : '{{sheet.changes.lastSyncCopy when='+esc(tm(DATA.syncedAt))+'}}')
    +' <button class="btn small" data-act="checkddb">{{sheet.changes.checkDndBeyond}}</button></p>' : '';
  if (!c.length) return '<div class="changes ok"><span class="dot p"></span><span>'+WORD.clean+' {{sheet.changes.matchesDndBeyondNothing}}</span></div>' + note;
  return '<div class="changes"><div class="cardhead" style="margin-bottom:6px"><h3><span class="emo" aria-hidden="true">📝</span>{{sheet.changes.toEnterInDnd}} <span class="chip brass">'+c.length+'</span></h3><div class="chbtns"><button class="btn small" data-act="copychanges">{{sheet.changes.copy}}</button><button class="btn small" data-act="clearchanges">{{sheet.changes.clear}}</button></div></div>'
    // the same table as the Sync with D&D Beyond window (§21): what, this sheet, D&D Beyond, and where to change it
    + syncTableHtml(c, !!L) + note
    + '<p class="small muted" style="margin:6px 0 0">{{sheet.changes.changeTheseOnDnd}}</p></div>';
}
// repaint the change list (save() calls this on every change)
function paintChanges(){ const n = $('#notechanges'); if (n) { n.innerHTML = changesHtml(); } }

// ── Usage pips and trackers ────────────────────────────────────────────────────────────────────────────────
// Which pips are spent (true = spent). Only the pip you tap changes, so the layout is remembered per tracker
// (ui.pipMask, this device; not saved here); when the count changes elsewhere (a rest, the tooltip, a sync) pips
// change from the end to match.
function pipMask(key, max, used){
  const all = ui.pipMask || (ui.pipMask = {});
  let m = Array.isArray(all[key]) && all[key].length === max ? all[key].slice() : Array.from({length:max}, (_, i) => i >= max - used);
  let n = m.filter(Boolean).length;
  for (let i = max - 1; n > used && i >= 0; i--) if (m[i]) { m[i] = false; n--; }
  for (let i = max - 1; n < used && i >= 0; i--) if (!m[i]) { m[i] = true; n++; }
  all[key] = m; return m;
}
// usage pips (✓ ready, ✕ spent, in pipMask's layout) with an "n of m left" label; tap one to flip it (data-pip, §20)
function pipsHtml(max, used, key){ const left = max - used;
  return '<div class="pipwrap"><div class="pips">'+pipMask(key, max, used).map((u,i)=>{ const ready = !u;
    return '<button class="pip '+(ready?'ready':'used')+'" data-pip="'+key+'" data-i="'+i+'" data-r="'+(ready?1:0)+'" aria-label="{{attr:sheet.resources.use name='+key+'}} '+(i+1)+(ready?' {{attr:sheet.resources.readyTapToSpend}}':' {{attr:sheet.resources.spentTapToRestore}}')+'">'+(ready?'✓':'✕')+'</button>'; }).join('')+'</div>'
    + '<span class="piplbl'+(left?'':' none')+'">'+(left?'{{sheet.resources.ofLeft left='+left+' max='+max+'}}':'{{sheet.resources.allUsed}}')+'</span></div>';
}
// The usage tracker shown inside a glossary bubble or drawer for a feature with limited uses (Second Wind, Action
// Surge…, via USE_RES), with its button when the term is the resource itself; Heroic Inspiration gets a toggle.
// '' for terms without one.
function useBlock(term){
  if (term==='Heroic Inspiration') return '<div class="binv buse" data-use="'+esc(term)+'"><span><b>'+(S.insp?'{{sheet.resources.youHaveIt}}':'{{sheet.resources.noneRightNow}}')+'</b></span><button class="btn small" data-act="insptoggle">'+(S.insp?'{{sheet.resources.usedIt}}':'{{sheet.resources.add}}')+'</button></div>';
  const k = USE_RES[term], r = k && resBy(k);
  if (!r) return '';
  return '<div class="binv buse" data-use="'+esc(term)+'"><span class="ulb"><b>{{sheet.resources.uses}}</b>'+(r.die?' <span class="small">('+esc(r.die)+')</span>':'')+'</span>'+pipsHtml(r.max, S[k], k)
    + (r.button && term===r.name ? '<button class="btn primary rollbtn" data-act="'+r.button.act+'"'+(S[k]>=r.max?' disabled':'')+'>'+esc(r.button.use||r.button.label)+'</button>' : '') + '</div>';
}
// refresh every usage tracker on screen (in open bubbles and drawers)
function paintUse(){ document.querySelectorAll('[data-use]').forEach(el => { const n = useBlock(el.dataset.use); if (n) el.outerHTML = n; }); }
// ── Action Resources card ──────────────────────────────────────────────────────────────────────────────────
// arrows only matter for characters who carry them or wield a bow (addedChanged, §11, can turn it on, never off)
let HAS_ARROWS = (DATA.inventory||[]).some(i => /Arrow/.test(i.name)) || D.weapons.some(w => /bow\b/i.test(w.name) && !/crossbow/i.test(w.name));
// Action Resources card (the inside of #res): every non-spell resource (pips, a points pool, buttons, on/off toggle),
// arrows, healing potions, hit dice, and the Short / Long rest buttons. The corner says where the tracker is kept.
// A resource's text folded to one line with a chevron, a tap opens it, like an item's "what it does" (Menno, 25 Nov:
// "Make the descriptions of these actions also collapsible, like item descriptions"); open or shut remembered per
// resource on this device (ui.tipOpen "r:<key>", §10 foldTips), shut by default. desc is HTML (esc-ok above).
// full (§2 resText: D&D Beyond's text was too long for the row): a Read more that opens the whole of it in the tooltip
// What comes back on a rest is a paragraph of its own when open (Menno, 31 Dec); a class module's text (src/classes.js) has it as its last sentence.
const resFold = x => { if (!x.desc) return ''; let more = '';
  const paras = /<p>/.test(x.desc) ? '' : x.desc.replace(/^([^]*?[.!?)]) ((?:All |One (?:use |Rage )?)?[Bb]ack on a [^]*)$/, '<p>$1</p><p>$2</p>');
  if (x.full) { const k = resTerm(x);   // (§18e: its own entry in the glossary, or one made from the whole text)
    more = '<p><button type="button" class="term resmore" data-term="'+esc(k)+'" aria-label="{{attr:gear.gift.readMoreName name='+esc(x.name)+'}}">{{gear.gift.readMore}}</button></p>'; }
  return foldBox('use small', 'r:'+x.key, x.desc, 'usetx', '', more ? x.desc.replace('</p>', () => '</p>' + more) : paras !== x.desc && paras); };   // esc-ok: desc is HTML (src/classes.js header: modules plainEsc D&D Beyond text; 02-boot escapes automatic counters')
function resHtml(){
  const pips = pipsHtml;
  // − / + for an inventory count (arrows, potions): moves S.spent for that item
  const stepper = (item, label) => '<div class="stepper"><button class="iconbtn" data-inv="'+esc(item)+'" data-d="-1" aria-label="{{attr:sheet.resources.oneLess label='+label+'}}">−</button><output class="num" data-invn="'+esc(item)+'">'+itemLeft(item)+'</output><button class="iconbtn" data-inv="'+esc(item)+'" data-d="1" aria-label="{{attr:sheet.resources.oneMore label='+label+'}}">+</button></div>';
  return '<div class="cardhead"><h2><span class="emo" aria-hidden="true">⏳</span>{{sheet.resources.actionResources}}</h2>'+(VIEW ? '<span class="small muted">{{sheet.resources.theirTrackerLive}}</span>' : '<button type="button" class="qbtn term" data-term="Action resources" aria-label="{{attr:sheet.resources.aboutResources}}">?</button>')+'</div><div class="res">'
    + RES.filter(x => !x.spell).map(x => '<div class="resrow'+(x.toggle && S.active[x.key] ? ' on' : '')+(x.buttons || x.pool ? ' wide' : '')+'"><div><b>'+esc(x.name)+'</b>'+((x.chip||x.die) ? ' <span class="chip brass">'+esc(x.chip||x.die)+'</span>' : '')
        + (x.toggle && S.active[x.key] ? ' <span class="chip onchip">'+esc(x.toggle.onChip)+'</span>' : '')+(x.toggle && S.active[x.key] ? '<div class="small muted">'+x.toggle.onDesc+'</div>' : '')+'</div>'+(x.toggle && S.active[x.key] ? '' : resFold(x))   // esc-ok: desc is HTML (src/classes.js header: modules plainEsc D&D Beyond text; 02-boot escapes automatic counters')
        + '<div class="rctl'+(x.button || x.buttons || x.toggle ? ' col' : '')+'">'+resButtons(x)+(x.pool ? poolCtl(x) : pips(x.max,S[x.key],x.key))+'</div></div>').join('')
    + (HAS_ARROWS ? '<div class="resrow"><div><b>{{sheet.resources.arrows}}</b><div class="small muted">{{sheet.resources.recoverHalfAfterA}}</div></div><div class="rctl">'+stepper(ARROW_N,'arrow')+'</div></div>' : '')
    + potionNames().map(n => '<div class="resrow"><div><b>'+esc(n)+'</b><div class="small muted">'+potionDice(n)+'. Bonus action: drink it yourself or give it to an ally within 1.5 m.</div></div><div class="rctl col"><button class="btn primary actbtn" data-act="useitem" data-item="'+esc(n)+'" data-invbtn="'+esc(n)+'"'+(itemLeft(n)?'':' disabled')+'>{{sheet.resources.drink}}</button>'+stepper(n, 'potion')+'</div></div>').join('')
    // one group: the pips on the right as before; several (a multiclass): each class on its own line under the text,
    // its name and die on the left, pips on the right, a dashed line between them (Menno, 8 Nov: the stacked pips
    // and labels ran together)
    + (D.hitDice.length > 1
      ? '<div class="resrow hdmulti"><div><b>{{sheet.resources.hitDice}}</b><div class="small muted">{{sheet.resources.yourHealingDiceFor con='+sgn(D.mod.con)+'}}</div></div><div class="hdlist">'
        + D.hitDice.slice().sort((x,y)=> +y.die.slice(1) - +x.die.slice(1)).map(h=>'<div class="hdgrp"><span class="hdname">'+esc(h.cls)+'</span>'+diePips(h, h.die)+'</div>').join('')+'</div></div>'
      : '<div class="resrow"><div><b>{{sheet.resources.hitDice}}</b><div class="small muted">{{sheet.resources.yourHealingDiceFor con='+sgn(D.mod.con)+'}}</div></div><div class="rctl col">'+D.hitDice.map(h=>diePips(h, h.die)).join('')+'</div></div>')
    + '<div class="rest"><button class="btn" data-act="rest" data-rest="short">{{sheet.resources.shortRest}}</button><button class="btn" data-act="rest" data-rest="long">{{sheet.resources.longRest}}</button><span class="small muted" id="restmsg"></span></div></div>';
}
// On/off states that are on right now (Rage, or states a module's actives() lists, like Sacred Weapon), as cards on
// top of the Combat tab, each with its off button
function activeBar(){
  const on = RES.filter(r => r.toggle && S.active[r.key]).map(r => ({key:r.key, chip:r.toggle.onChip, off:r.toggle.off, desc:r.toggle.onDesc, extra:r.toggle.extra}))
    .concat(MODS.flatMap(m => m.actives ? m.actives(D) : []).filter(a => a && S.active[a.key]));   // states a resource button switched on (Sacred Weapon)
  if (!on.length) return '';
  // a toggle's extra buttons (toggle.extra: Unstable Backlash on the Raging strip) sit before its off button
  return on.map(a => '<section class="card activebar"><div class="cardhead"><h2>'+esc(a.chip)+'</h2><span class="actbtns">'+(a.extra || []).map(x => '<button class="btn small" data-act="'+x.act+'"'+(x.why ? ' data-why="'+esc(x.why)+'"' : '')+'>'+esc(x.label)+'</button>').join('')+(a.off ? '<button class="btn small" data-act="resoff" data-k="'+esc(a.key)+'">'+esc(a.off)+'</button>' : '')+'</span></div><p class="small" style="margin:0">'+a.desc+'</p></section>').join('');   // esc-ok: desc is a module's HTML (src/classes.js header)
}
// A resource's quick buttons: an on/off switch (Rage), a row of spend buttons (Focus: Flurry…) with their cost, both
// (Wild Shape: the beast-form switch and Wild Companion), or a single module button. Disabled when there's not enough
// left, a button's when() says no, or its effect would do nothing (effectReady, below).
function resButtons(x){
  const tog = x.toggle && (S.active[x.key] ? '<button class="btn actbtn" data-act="resoff" data-k="'+x.key+'">'+esc(x.toggle.off)+'</button>'
    : '<button class="btn primary actbtn" data-act="reson" data-k="'+x.key+'"'+(S[x.key]>=x.max?' disabled':'')+'>'+esc(x.toggle.on)+'</button>');
  if (tog && !x.buttons) return tog;
  if (x.buttons) return '<div class="resbtns">'+(tog || '')+x.buttons.map((b,i) => '<button class="btn small actbtn'+(i || tog ? '' : ' primary')+'" data-act="resbtn" data-k="'+x.key+'" data-i="'+i+'"'+(x.max - S[x.key] < (b.n||0) || (b.when && !b.when()) || !effectReady(b) ? ' disabled' : '')+' title="'+esc(b.tip||'')+'">'+esc(b.label)+(b.n ? ' <span class="cost">'+b.n+'</span>' : '')+'</button>').join('')+'</div>';
  return x.button ? '<button class="btn primary actbtn" data-act="'+x.button.act+'" '+(S[x.key]>=x.max?'disabled':'')+'>'+esc(x.button.label)+'</button>' : '';
}
// A pool of points (Lay on Hands): spend 1 or 5, give 1 back
function poolCtl(x){
  const left = x.max - S[x.key];
  return '<div class="pool"><button class="iconbtn" data-pool="'+x.key+'" data-d="-5" aria-label="{{attr:sheet.resources.spend5Points}}"'+(left<5?' disabled':'')+'>−5</button><button class="iconbtn" data-pool="'+x.key+'" data-d="-1" aria-label="{{attr:sheet.resources.spend1Point}}"'+(left<1?' disabled':'')+'>−1</button>'
    + '<output class="num"><b>'+left+'</b><small>/'+x.max+'</small></output><button class="iconbtn" data-pool="'+x.key+'" data-d="1" aria-label="{{attr:sheet.resources.give1PointBack}}"'+(left>=x.max?' disabled':'')+'>+1</button></div>'
    + '<span class="piplbl'+(left?'':' none')+'">'+(left ? '{{sheet.resources.ofPointsLeft left='+left+' max='+x.max+'}}' : '{{sheet.resources.poolEmpty}}')+'</span>';
}
// ── Resource button effects: gain, make, choices, recover ──────────────────────────────────────────────────
// Effects that move uses between resources (documented in the src/classes.js header). Kept as data on the button
// so a module only says what happens; these functions check, apply and describe it.
//   gain {key, n}                up to n used uses of another resource come back (Sorcerous Restoration, Magical Cunning)
//   make {from, cost, to, n?}    spend cost uses of one resource to refill n (default 1) of another (Flexible Casting)
//   choices [{label, gain|make}] a sheet of options to pick from (one per slot level)
//   recover {budget, maxLevel}   the slot-recovery picker (Arcane Recovery, Natural Recovery)
// Keys may be a resource key or its name (resFind, §2). effectReady is false when the effect would do nothing, so
// its button is greyed out instead of spending a use for nothing.
function effectReady(e){
  if (e.gain) { const t = resFind(e.gain.key); return !!t && S[t.key] > 0; }
  if (e.make) { const f = resFind(e.make.from), t = resFind(e.make.to); return !!f && !!t && f.max - S[f.key] >= e.make.cost && S[t.key] > 0; }
  if (e.choices) return e.choices.some(effectReady);
  if (e.recover) return recoverSlots(e.recover).length > 0;
  return true;
}
// Does every resource this effect names exist on this sheet? (A Sorcerer 3 has no 3rd-level slots to create.)
const effectExists = e => e.gain ? !!resFind(e.gain.key) : e.make ? !!(resFind(e.make.from) && resFind(e.make.to)) : true;
// Applies a gain or make effect to S (no saving or painting) and returns a line saying what happened.
function applyEffect(e){
  if (e.gain) { const t = resFind(e.gain.key), n = Math.min(e.gain.n, S[t.key]); S[t.key] -= n;
    return '{{sheet.effects.back n='+n+' what='+esc(resWord(t, n))+'}}'; }
  if (e.make) { const f = resFind(e.make.from), t = resFind(e.make.to), n = Math.min(e.make.n || 1, S[t.key]); S[f.key] += e.make.cost; S[t.key] -= n;
    return '{{sheet.effects.made cost='+e.make.cost+' from='+esc(resWord(f, e.make.cost))+' n='+n+' what='+esc(resWord(t, n))+'}}'; }
  return '';
}
// The spell slots a recover effect can refill: regular slots (not Pact Magic) up to maxLevel with some used.
function recoverSlots(rc){ return RES.filter(r => r.spell && !r.freeOf && r.key !== 'pact' && r.slotLevel <= rc.maxLevel && S[r.key] > 0); }
// The open choices sheet or recovery picker: {k: resource key, i: button index, pick: {slot key: n}, done: [lines]}
let effectSheet = null;
// slot levels picked so far on the recovery picker
const pickedLevels = () => Object.entries(effectSheet.pick).reduce((a, [k, n]) => a + n * resBy(k).slotLevel, 0);
// The sheet for a button with choices: one button per option (greyed when it can't be done), and what was done so far.
function choicesHtml(rr, b){
  const done = effectSheet.done;
  return '<div class="head"><span class="title">'+esc(b.title || b.label)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div>'
    + '<div class="bd">'+(b.note ? '<p>'+b.note+'</p>' : '')+'<div class="choicelist">'   // esc-ok: a button's note is a module's HTML (src/classes.js header)
      +b.choices.map((c, j) => effectExists(c) ? '<button class="btn" data-act="reschoice" data-k="'+rr.key+'" data-i="'+effectSheet.i+'" data-j="'+j+'"'+(effectReady(c) ? '' : ' disabled')+'>'+esc(c.label)+'</button>' : '').join('')+'</div>'
    + (done.length ? '<ul class="restlog">'+done.map(x => '<li>'+x+'</li>').join('')+'</ul>' : '')+'</div>'
    + '<div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
}
// The slot-recovery picker: − / + per slot level with a used slot, the budget in slot levels, and Recover.
function recoverHtml(rr, b){
  const rc = b.recover, pick = effectSheet.pick, spent = pickedLevels();
  return '<div class="head"><span class="title">'+esc(b.title || b.label)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div>'
    + '<div class="bd recpick">'+(b.note ? '<p>'+b.note+'</p>' : '')   // esc-ok: a module's HTML (src/classes.js header)
    + '<div class="ln"><span class="lb">{{sheet.effects.budget}}</span><b>{{sheet.effects.budgetUsed used='+spent+' total='+rc.budget+'}}</b></div>'
    + recoverSlots(rc).map(r => { const n = pick[r.key] || 0, canUp = n < S[r.key] && spent + r.slotLevel <= rc.budget;
        return '<div class="ln"><span class="lb">'+esc(r.label || r.name)+'</span><span class="small muted">{{sheet.effects.usedNow n='+S[r.key]+'}}</span><div class="stepper">'
          + '<button class="iconbtn" data-act="recadj" data-l="'+r.key+'" data-d="-1" aria-label="{{attr:sheet.effects.oneFewer}}"'+(n ? '' : ' disabled')+'>−</button><output class="num">'+n+'</output>'
          + '<button class="iconbtn" data-act="recadj" data-l="'+r.key+'" data-d="1" aria-label="{{attr:sheet.effects.oneMore}}"'+(canUp ? '' : ' disabled')+'>+</button></div></div>'; }).join('')
    + '</div><div class="nextrow"><button class="btn" data-act="close">{{sheet.effects.cancel}}</button><button class="btn primary" data-act="recdo"'+(spent ? '' : ' disabled')+'>{{sheet.effects.recover}}</button></div>';
}
// Opens the choices sheet or the recovery picker for a resource button (nothing is spent until something is picked).
function openEffect(rr, i){ const b = rr.buttons[i]; effectSheet = { k: rr.key, i, pick: {}, done: [] };
  showRoll(b.recover ? recoverHtml(rr, b) : choicesHtml(rr, b)); }
// Redraws the open effect sheet in place (after a pick or a − / +).
function repaintEffect(){ const rr = effectSheet && resBy(effectSheet.k), b = rr && rr.buttons[effectSheet.i]; if (!b) return;
  showRoll(b.recover ? recoverHtml(rr, b) : choicesHtml(rr, b), true); }
// One option on a choices sheet: apply it, save, and keep the sheet open with what happened (a few can be done in a row).
function pickChoice(k, i, j){ const rr = resBy(k), b = rr && rr.buttons && rr.buttons[i], c = b && b.choices && b.choices[j]; if (!c || !effectReady(c)) return;
  if (!effectSheet || effectSheet.k !== k || effectSheet.i !== i) effectSheet = { k, i, pick: {}, done: [] };
  effectSheet.done.push(applyEffect(c)); save(); paintRes(); paintUse(); repaintEffect(); }
// − / + on the recovery picker, within the budget and the used slots of that level.
function adjRecover(key, d){ if (!effectSheet) return; const rr = resBy(effectSheet.k), b = rr && rr.buttons[effectSheet.i], r = resBy(key); if (!r || !b || !b.recover) return;
  const n = (effectSheet.pick[key] || 0) + d;
  if (n < 0 || n > S[key] || (d > 0 && pickedLevels() + r.slotLevel > b.recover.budget)) return;
  effectSheet.pick[key] = n; repaintEffect(); }
// Recover on the picker: spends the button's use(s), gives the picked slots back, and says which.
function doRecover(){ if (!effectSheet) return; const rr = resBy(effectSheet.k), b = rr && rr.buttons[effectSheet.i]; if (!b) return;
  const picks = Object.entries(effectSheet.pick).filter(([, n]) => n > 0);
  if (!picks.length || rr.max - S[rr.key] < (b.n||0)) return;
  S[rr.key] += (b.n||0); picks.forEach(([k, n]) => { S[k] = Math.max(0, S[k] - n); }); effectSheet = null; save(); paintRes(); paintUse();
  showRoll('<div class="head"><span class="title">'+esc(b.title || b.label)+'</span><button class="x" data-act="close" aria-label="{{attr:sheet.messages.close2}}">×</button></div><div class="bd">{{sheet.effects.recovered list='+esc(picks.map(([k, n]) => n+' '+resWord(resBy(k), n)).join(', '))+'}}</div><div class="nextrow"><span></span><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', true);
  autoCloseRoll(); }
// The usual repaint after S changes: Action Resources, the change list, the vitals row, ammo and the Spells tab.
// (Trackers in open bubbles repaint with paintUse().)
// A combo card shows what its throw is now, so it's drawn again when an effect, its uses, the concentration or a condition
// changed. Every change passes save() (§3), which asks here; paintRes too, for a change from another device. A hidden tab
// waits until it's opened (showTab, now).
let cbOn = '';
function combosFresh(now){
  const el = document.querySelector('[data-panel="combos"]'); if (!el || (!now && !el.classList.contains('on') && !el.classList.contains('peek'))) return;
  const k = JSON.stringify([S.active, S.conc, S.cond, S.exh, RES.filter(r => r.toggle).map(r => S[r.key] >= r.max)]); if (k !== cbOn) { cbOn = k; paintCombos(); }
}
function paintRes(){ combosFresh();
  const el = $('#res'); if (el) { el.innerHTML = resHtml(); markText(el); } paintChanges(); paintVitals(); paintAmmo(); paintSpells(); }

// ── Combo cards ────────────────────────────────────────────────────────────────────────────────────────────
// one combo card: star, title and 🎲 Roll at the top (when it has attacks to roll), Edit at the bottom right (Menno, 31 Dec), when to use it, steps tagged A/B/F/M/R (each tag
// a glossary term), and the damage throw
function comboCard(cb){
  const fav = cbFavs().includes(cb.id);
  // (Edit, §9b, not on a shared sheet: the player's own combo's picks and name, an automatic one's name or a copy)
  const edit = !VIEW ? '<button class="btn small" data-act="cbedit" data-k="'+esc(cb.id)+'">{{sheet.combos.my.edit}}</button>' : '';
  const roll = cb.roll ? '<button class="btn primary" data-combo="'+esc(cb.id)+'">{{sheet.combos.roll}}</button>' : '';
  return '<section class="card combo dgr'+(fav?' fav':'')+(cb.my?' my':'')+'" data-cb="'+esc(cb.id)+'" data-gk="'+esc(cb.id)+'"><div class="cardhead" style="margin:0">'+dragGrip(esc(cb.id), esc(cbTitle(cb)))+'<h3><button class="spstar'+(fav?' on':'')+'" data-act="cbfav" data-k="'+esc(cb.id)+'" aria-pressed="'+fav+'" aria-label="'+(fav?'{{attr:spells.tab.removeFav}}':'{{attr:spells.tab.addFav}}')+'">'+(fav?'★':'☆')+'</button> '+esc(cbTitle(cb))+'</h3>'+roll+'</div>'
    + (cb.when ? '<div class="why">'+esc(cb.when)+'</div>' : '')+'<ol class="steps">'+cb.steps.map(([k,t,btn])=>'<li'+(btn?' class="hasbtn"':'')+'><button class="tag term '+k+'" data-term="'+({A:'Action',B:'Bonus action',F:G['Free']?'Free':'Free / once per turn',M:'Move',R:'Reaction'})[k]+'">'+({A:'Action',B:'Bonus',F:'Free',M:'Move',R:'Reaction'})[k]+'</button><span>'+esc(t)+'</span>'+(btn||'')+'</li>').join('')+'</ol>'
    + (cb.formula || edit ? '<div class="dmg cbfoot">'+(cb.formula ? '<span class="dmgthrow">'+throwHtml(cb.formula)+'</span>' : '')+edit+'</div>' : '')+'</section>';
}

