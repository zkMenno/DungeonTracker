// ── §12c Companions ─────────────────────────────────────────────────────────────────────────────────────────
// Familiars, beast companions, steeds and sidekicks: D&D Beyond's "Extras" (data.creatures, compacted in §1 as
// DATA.creatures). A 🐾 Companions card on the Combat tab, one block per creature:
//   • its picture, AC, speed and an HP tracker of its own (− / + and temp HP), kept in the play state (S.pet, per
//     creature id: {hp, temp}), so it syncs between devices and starts over with a sync like the character's HP;
//   • tap-to-roll checks, saves and skills, and its attacks, read from the stat block's text ("+5, reach 5 ft. Hit:
//     5 (1d4 + 3) Slashing damage plus 7 (2d6) Radiant damage"): to hit, then damage (dice doubled on a 20);
//     every roll goes through the table like the character's own (afterShared, §23), labelled with its name;
//   • Normal / Advantage / Disadvantage for its next d20 roll;
//   • its traits, actions, bonus actions and reactions as text, folded.
// An attack whose text can't be read stays plain text (homebrew phrasing), so nothing breaks. Beasts in D&D Beyond's
// Wild Shape group (c.ws) get a card of their own, 🐺 Wild Shape forms, with the same blocks and a line saying whether
// each fits the Druid's Wild Shape now (wsFit: CR, flying, swimming).
// Defines: PET_ABIL, petAttacks, petMod, petState, petCard, wsFit, isForm, petBlock, companionsCard, petHp, petTemp,
// petMode, petRoll, petDamage.
// Relies on: DATA, D, S, save (§3), afterShared, srMark (§23), showRoll, fx, asDice, dieF, flipKeys, rollDice, r (§4/§6),
// closeRollBox (§18), closeTip (§16), ddbImg, esc, sgn, sum, WORD, $ (§2), crText (§1).

const PET_ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const petMod = v => Math.floor(((+v || 10) - 10) / 2);
// The attacks in a stat block's actions text: [{name, hit, dmg: [{n, s, flat, type}], text}]. Both phrasings:
// 2024 "Melee Attack Roll: +5, reach 5 ft. Hit: 5 (1d4 + 3) Slashing damage plus 7 (2d6) Radiant damage" and
// 2014 "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) slashing damage".
function petAttacks(text){
  const out = [];
  String(text || '').split(/\n/).forEach(p => {   // plain text from compact() (richText): one paragraph per line
    const txt = p.replace(/\s+/g, ' ').trim(); if (!txt) return;
    const name = (txt.match(/^([^.]{1,40})\./) || [])[1];
    const hit = txt.match(/Attack(?: Roll)?:?\s*([+−-]\s*\d+)/i);
    if (!name || !hit) return;
    // what a hit does: up to an alternative ("…, or 9 (1d10 + 3) if used with two hands") or a saving throw rider
    const after = txt.slice(txt.search(/Hit:/i) >= 0 ? txt.search(/Hit:/i) : txt.length).split(/,?\s+or\s+\d|saving throw|\bDC\s*\d/i)[0];
    const dmg = [...after.matchAll(/\((\d+)d(\d+)(?:\s*([+−-])\s*(\d+))?\)\s*([A-Za-z]+)?\s*damage/gi)]
      .map(m => ({ n: +m[1], s: +m[2], flat: m[3] ? (m[3] === '+' ? 1 : -1) * +m[4] : 0, type: m[5] ? m[5].toLowerCase() : '' }))
      .filter(d => [4, 6, 8, 10, 12, 20, 100].indexOf(d.s) >= 0 && d.n > 0 && d.n <= 20);
    // a hit that does a fixed amount and no dice ("Hit: 1 slashing damage", an Owl's Talons): shown on the button
    // as it is (nothing to roll; AppTester-03 check, 8 Nov: it read "—")
    const fixed = dmg.length ? null : (after.match(/Hit:\s*(\d{1,3})\s+([A-Za-z]+)\s+damage/i) || null);
    out.push({ name, hit: +hit[1].replace(/[−\s]/g, m => m === '−' ? '-' : ''), dmg, fixed: fixed ? +fixed[1] + ' ' + fixed[2].toLowerCase() : '', text: txt });
  });
  return out;
}
// this creature's play state: {hp, temp}, from D&D Beyond's numbers until it's changed here
function petState(c){ const st = (S.pet || {})[c.id]; return st && typeof st === 'object' ? { hp: Math.min(c.hpMax, +st.hp || 0), temp: +st.temp || 0 } : { hp: Math.max(0, c.hpMax - (c.removed || 0)), temp: c.temp || 0 }; }
function petSet(c, st){ S.pet = Object.assign({}, S.pet, { [c.id]: st }); save(); petPaint(c.id); }
// − / + on its HP (temp HP goes first), and its temp HP
function petHp(id, d){ const c = petBy(id); if (!c) return; const st = Object.assign({}, petState(c));
  if (d < 0 && st.temp) { const t = Math.min(st.temp, -d); st.temp -= t; d += t; }
  st.hp = Math.max(0, Math.min(c.hpMax, st.hp + d)); petSet(c, st); }
function petTemp(id, d){ const c = petBy(id); if (!c) return; const st = Object.assign({}, petState(c)); st.temp = Math.max(0, Math.min(99, (st.temp || 0) + d)); petSet(c, st); }
const petBy = id => (DATA.creatures || []).find(c => String(c.id) === String(id));
// the next d20 roll's mode, per creature (this device, one roll)
const petModes = {};
function petMode(id, m){ petModes[id] = m; petPaint(id); }

// One companion's block
function petCard(c){
  const st = petState(c), mode = petModes[c.id] || '', atk = petAttacks(c.actions), dn = st.hp <= 0;
  const chk = (label, bonus) => '<button type="button" class="btn small petchk" data-act="petroll" data-id="'+esc(c.id)+'" data-l="'+esc(label)+'" data-b="'+bonus+'">'+esc(label)+' <b>'+sgn(bonus)+'</b></button>';
  const abil = PET_ABIL.map((a, i) => chk(ABIL_NAME[a].slice(0, 3), petMod(c.stats[i])));
  const saves = (c.saves || []).map(s => chk(ABIL_NAME[PET_ABIL[s.a]] + ' save', s.v));
  const skills = (c.skills || []).map(s => chk(s.name, s.v));
  const fold = (title, text) => text ? '<details class="petfold"><summary>'+title+'</summary><div class="pettext">'+esc(ftText(text))+'</div></details>' : '';   // plain text, lines kept by CSS
  return '<div class="pet'+(dn ? ' down' : '')+'" id="pet-'+esc(c.id)+'"><div class="pethead">'+(ddbImg(c.avatar) ? '<img class="petimg" src="'+esc(ddbImg(c.avatar))+'" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="petimg petemo" aria-hidden="true">🐾</span>')
      + '<div class="petname"><b>'+esc(c.name)+'</b><span class="small muted">'+esc(c.kind || '')+'</span></div>'
      + '<div class="petstats"><span class="petst"><small>AC</small><b>'+(+c.ac)+'</b></span><span class="petst"><small>{{sheet.pets.speed}}</small><b>'+esc(c.speed || '')+'</b></span></div></div>'
    + '<div class="pethp"><span class="pethpl">{{sheet.pets.hp}}</span><button type="button" class="btn small" data-act="pethp" data-id="'+esc(c.id)+'" data-d="-1" aria-label="{{attr:sheet.pets.hpDown}}">−</button>'
      + '<b class="pethpv">'+(+st.hp)+'<small>/'+(+c.hpMax)+'</small></b><button type="button" class="btn small" data-act="pethp" data-id="'+esc(c.id)+'" data-d="1" aria-label="{{attr:sheet.pets.hpUp}}">+</button>'
      + '<span class="pettemp">{{sheet.pets.temp}} <button type="button" class="btn small" data-act="pettemp" data-id="'+esc(c.id)+'" data-d="-1" aria-label="{{attr:sheet.pets.tempDown}}">−</button><b>'+(+st.temp || 0)+'</b><button type="button" class="btn small" data-act="pettemp" data-id="'+esc(c.id)+'" data-d="1" aria-label="{{attr:sheet.pets.tempUp}}">+</button></span>'
      + (dn ? '<span class="petdown">☠️ {{sheet.pets.down}}</span>' : '') + '</div>'
    + '<div class="petmode" role="radiogroup" aria-label="{{attr:sheet.pets.nextRoll}}">'+[['', '{{plain:sheet.pets.normal}}'], ['adv', '{{plain:sheet.pets.adv}}'], ['dis', '{{plain:sheet.pets.dis}}']]
        .map(([k, l]) => '<button type="button" class="btn small tobtn'+(mode === k ? ' on' : '')+'" role="radio" aria-checked="'+(mode === k)+'" data-act="petmode" data-id="'+esc(c.id)+'" data-m="'+k+'">'+l+'</button>').join('')+'</div>'
    + (atk.length ? '<div class="petatk">'+atk.map((a, i) => '<button type="button" class="btn petatkb" data-act="petatk" data-id="'+esc(c.id)+'" data-i="'+i+'"><b>'+esc(a.name)+'</b><span>'+sgn(a.hit)+' · '
        + esc(a.dmg.map(d => d.n+'d'+d.s+(d.flat ? (d.flat > 0 ? '+' : '−')+Math.abs(d.flat) : '')+(d.type ? ' '+d.type : '')).join(' + ') || a.fixed || '—')+'</span></button>').join('')+'</div>' : '')
    + '<div class="petchks">'+abil.join('')+'</div>'
    + (saves.length || skills.length ? '<div class="petchks">'+saves.concat(skills).join('')+'</div>' : '')
    + (c.senses ? '<p class="small muted petsense">'+esc(c.senses)+'</p>' : '')
    + fold('{{sheet.pets.traits}}', c.traits) + fold('{{sheet.pets.actions}}', c.actions) + fold('{{sheet.pets.bonus}}', c.bonus) + fold('{{sheet.pets.reactions}}', c.reactions)
    + '</div>';
}
// a Wild Shape form against the Druid's limits now (D.wildShape: cr, fly, swim; src/classes.js): one plain line
function wsFit(c){
  const w = D.wildShape, cr = c.cr == null ? null : crText(c.cr);
  if (c.cr != null && c.cr > w.cr) return '{{sheet.pets.wsOver cr='+cr+' max='+crText(w.cr)+'}}';
  if (c.fly && !w.fly) return '{{sheet.pets.wsFly}}';
  if (c.swim && !w.swim) return '{{sheet.pets.wsSwim}}';
  return cr == null ? '{{sheet.pets.wsFitsNoCr}}' : '{{sheet.pets.wsFits cr='+cr+'}}';
}
// The Combat tab's 🐾 Companions card ('' without any), and a 🐺 Wild Shape forms card for the beasts a Druid added to
// D&D Beyond's Wild Shape group (c.ws, §1; AppTester-04 check, 8 Nov: a Wolf form showed as a pet). Each form's
// block is a companion's (its stat block, rolls and an HP tracker: on 2014 rules you use the beast's hit points) with
// a line saying whether it fits the Druid's Wild Shape now (CR, flying, swimming).
// is this creature a Wild Shape form (D&D Beyond's group, and a Druid with Wild Shape)?
const isForm = c => !!(c && c.ws && D.wildShape);
// a creature's block: a companion's, or a form's with its fit line above the checks
const petBlock = c => isForm(c) ? petCard(c).replace('<div class="petchks">', '<p class="small wsfit">'+wsFit(c)+'</p><div class="petchks">') : petCard(c);
function companionsCard(){
  const all = DATA.creatures || []; if (!all.length) return '';
  const forms = all.filter(isForm), list = all.filter(c => !isForm(c));
  return (list.length ? '<section class="card pets" id="pets"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🐾</span>{{sheet.pets.title}}</h2></div>'+list.map(petCard).join('')
    + '<p class="small muted" style="margin:10px 0 0">{{sheet.pets.fromDdb}}</p></section>' : '')
    + (forms.length ? '<section class="card pets wsforms" id="wsforms"><div class="cardhead"><h2><span class="emo" aria-hidden="true">🐺</span>{{sheet.pets.wsTitle}}</h2></div>'+forms.map(petBlock).join('')
    + '<p class="small muted" style="margin:10px 0 0">'+(D.druidEd === 2014 ? '{{sheet.pets.wsNote2014}}' : '{{sheet.pets.wsNote2024}}')+'</p></section>' : '');
}
// (a Wild Shape form keeps its fit line through a repaint of its block)
function petPaint(id){ const el = $('#pet-'+id), c = petBy(id); if (el && c) el.outerHTML = petBlock(c); }

// ── Rolling for a companion ───────────────────────────────────────────────────────────────────────────────
// A d20 roll (check, save, skill or an attack's to-hit) with the creature's next-roll mode; the same veiled card,
// shared roll and dice as a free roll (§18). An attack's card then offers its damage.
function petRoll(id, label, bonus, atkIndex){
  const c = petBy(id); if (!c) return;
  const mode = petModes[c.id] || ''; delete petModes[c.id]; petPaint(c.id);
  const a = atkIndex != null ? petAttacks(c.actions)[atkIndex] : null;
  closeTip(); cur = null; checkRoll = null;
  const t = { dice: [r(20)].concat(mode ? [r(20)] : []) }; t.pick = mode === 'adv' ? Math.max(...t.dice) : mode === 'dis' ? Math.min(...t.dice) : t.dice[0];
  const me = {}; petRoll.me = me;
  const title = c.name+' · '+(a ? a.name : label);
  const card = veil => { const tot = t.pick + bonus;
    return '<div class="head"><span class="title">'+esc(title)+'</span><button class="x" data-act="close" aria-label="{{attr:menu.free.close}}">×</button></div>'
      + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : tot)+'<small>'+(a ? '{{sheet.pets.toHit}}' : 'total')+'</small></span></div>'
      + '<div class="bd"><div class="ln"><span class="dc">d20</span> '+(veil ? '<b class="die">?</b>' : t.dice.map((v, i) => i === t.dice.indexOf(t.pick) ? dieF(v, 'pet') : '<s>'+v+'</s>').join(' '))
      + ' <span class="mod">'+sgn(bonus)+'</span>'+(mode ? ' <span class="small muted">'+(mode === 'adv' ? '{{sheet.pets.adv}}' : '{{sheet.pets.dis}}')+'</span>' : '')+'</div>'
      + (veil ? '' : srMark(me.srv))+'</div>'
      + '<div class="nextrow">'+(a && a.dmg.length && !veil ? '<button class="btn" data-act="petdmg" data-id="'+esc(c.id)+'" data-i="'+atkIndex+'" data-crit="'+(t.pick === 20 ? 1 : 0)+'">{{sheet.pets.rollDamage}}</button>' : '')
      + '<button class="btn done" data-act="close">'+WORD.ok+'</button></div>'; };
  showRoll(card(true), false, 'next'); chkEmoji = '🐾';
  afterShared({ dice: [{ n: 1, s: 20 }], mode, mod: bonus, label: title, kind: a ? 'attack' : 'check' },
    (res, srv) => { me.srv = res ? res.srv : srv; if (!res) return; if (res.d20) { t.dice = res.d20.dice.map(Number); t.pick = +res.d20.pick; } else { t.dice = [res.vals[0][0]]; t.pick = res.vals[0][0]; } },
    () => fx('chk', () => { if (petRoll.me !== me || $('#dock').hidden) return; flipKeys.add('pet'); showRoll(card(false), true); flipKeys.clear(); }, asDice(t.dice, 20)));
}
// An attack's damage: every damage part of the stat block, dice doubled on a natural 20
function petDamage(id, i, crit){
  const c = petBy(id), a = c && petAttacks(c.actions)[i]; if (!a) return;
  const mult = crit ? 2 : 1, groups = a.dmg.map(d => ({ s: d.s, flat: d.flat, type: d.type, vals: rollDice(d.n * mult, d.s) }));
  const flat = groups.reduce((t, g) => t + g.flat, 0), me = {}; petRoll.me = me;
  const total = () => Math.max(0, groups.reduce((t, g) => t + sum(g.vals), 0) + flat), title = c.name+' · '+a.name;   // never below 0
  const card = veil => '<div class="head"><span class="title">'+esc(title)+(crit ? ' · {{sheet.pets.crit}}' : '')+'</span><button class="x" data-act="close" aria-label="{{attr:menu.free.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : total())+'<small>{{sheet.pets.damage}}</small></span></div>'
    + '<div class="bd">'+groups.map(g => '<div class="ln"><span class="dc">'+g.vals.length+'d'+g.s+'</span> '+(veil ? g.vals.map(() => '<b class="die">?</b>').join(' + ') : g.vals.map(v => dieF(v, 'petd')).join(' + '))
      + (g.flat ? ' <span class="mod">'+sgn(g.flat)+'</span>' : '')+(g.type ? ' <span class="small muted">'+esc(g.type)+'</span>' : '')+'</div>').join('') + (veil ? '' : srMark(me.srv)) + '</div>'
    + '<div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
  showRoll(card(true), false, 'next');
  afterShared({ dice: groups.map(g => ({ n: g.vals.length, s: g.s })), mod: flat, label: title, kind: 'damage' },
    (res, srv) => { me.srv = res ? res.srv : srv; if (!res) return; groups.forEach((g, k) => { g.vals = res.vals[k]; }); },
    () => fx('impact', () => { if (petRoll.me !== me || $('#dock').hidden) return; flipKeys.add('petd'); showRoll(card(false), true); flipKeys.clear(); }, groups.flatMap(g => asDice(g.vals, g.s))));
}
// A companion picture that can't load (offline, gone from D&D Beyond, or blocked on a claude.ai sheet) becomes the 🐾
// placeholder instead of an empty box, like the crest falls back to initials. One listener for every card, drawn now or
// later: image errors don't bubble, so it listens in the capture phase (no inline onerror: CSP).
document.addEventListener('error', e => { const im = e.target;
  if (!im || im.tagName !== 'IMG' || !im.classList.contains('petimg')) return;
  const s = document.createElement('span'); s.className = 'petimg petemo'; s.setAttribute('aria-hidden', 'true'); s.textContent = '🐾'; im.replaceWith(s); }, true);
