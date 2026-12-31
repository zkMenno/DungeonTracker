/* ============================================================================
   §9b MY COMBOS — combos the player makes themselves (#932; spec: project doc claude/custom-combos-spec.md).
   Menno, 16 Dec: "pick an action, bonus action and reaction and have it be a set." The "My combos" section of the
   Combos tab (§10 combosPanel) lists them as ordinary combo cards (§10 comboCard): 🎲 Roll queues the Action's weapon
   attacks (Extra Attack counts there only) and a Bonus action weapon attack, spells keep their 🪄 Cast buttons, the
   Reaction has its own button. A pick that is gone from the sheet (a sync dropped the spell or weapon) stays, marked
   "not on your sheet now", with no button, and works again once it is back. ＋ New combo and Edit open one dialog
   with three pickers (the same sources as the turn card, §10 autoEconomy) and an optional name.
   Stored in S.cmb (§3: keepCmb, CMB_MAX, merged per combo, kept by a sync). The pickers never offer a DM's gift item
   (addm dm, shown to the party or not), so a gift's name never reaches S.cmb (D9). A shared sheet shows the cards
   read-only (no New, Edit or Delete: VIEW).
   A combo's 🎲 Roll is one throw per attack, with every extra that is on in it (§8 riders: Sneak Attack from Steady Aim's
   advantage, Giant's Might…), and the card shows that throw (Menno, 31 Dec: "the dice should be all in one, that's the
   idea of a combo"). An automatic or pack combo has Edit too: its name (ui.cbName, §3), or a copy to change (cbAutoDialog).
   Defines: cmbPicks(), myCombos(), cbDialog(), cbTitle(), cbAutoDialog().
   Relies on: DATA, D, S, VIEW, save (§3), CMB_MAX, CMB_X, keepCmbEntry, cmbLive (§3), itemSpellOn (§2), findW (§8),
   esc, sgn, modalKeys, confirmBox (§17), deskFine, paintCombos (§10).
   ============================================================================ */
// a pick's words: [kind, name] → "Attack with Longsword", "Cast Shield", "Dodge" (slot: a, b or r)
const CMB_BASIC = { dash: '{{plain:sheet.combos.my.dash}}', disengage: '{{plain:sheet.combos.my.disengage}}', dodge: '{{plain:sheet.combos.my.dodge}}',
  help: '{{plain:sheet.combos.my.help}}', potion: '{{plain:sheet.combos.my.potion}}' };
const cmbWords = (slot, [k, n]) => k === 'x' ? CMB_BASIC[n] || n : k === 's' ? '{{plain:sheet.combos.my.cast name='+n+'}}'
  : k === 'a' ? n : slot === 'r' ? '{{plain:sheet.combos.my.opportunity weapon='+n+'}}' : '{{plain:sheet.combos.my.attack weapon='+n+'}}';
// What the sheet offers now, per slot: [[kind, name], …]. The spells the turn card counts (prepared, always, cantrips,
// an item's spells while it's in use); weapons equipped; D&D Beyond actions by activation type (1 action, 3 bonus,
// 4 reaction). Never a DM's gift item (D9): its weapon isn't offered, by name.
function cmbPicks(){
  const gift = new Set((DATA.inventory || []).filter(i => i && i.dm).map(i => i.name));
  const sp = (DATA.spells || []).filter(x => (x.prepared || x.always || !x.level) && (x.from !== 'item' || itemSpellOn(x)));
  const spells = re => [...new Set(sp.filter(x => re.test(x.castTime || '')).sort((a, b) => a.level - b.level || (a.name < b.name ? -1 : 1)).map(x => x.name))].map(n => ['s', n]);
  const acts = t => [...new Set((DATA.actions || []).filter(a => a.act === t && !/^Circle Spell:|^Create Spell Slot/.test(a.name)).map(a => a.name))].map(n => ['a', n]);
  const ws = D.weapons.filter(w => w.equipped && !gift.has(w.name)), bonusW = w => /\(bonus action\)/i.test(w.name);
  const fit = l => l.filter(([, n]) => typeof n === 'string' && n && n.length <= CMB_MAX.name && !/[<\n\r]/.test(n) && n.trim() === n);
  return {
    a: fit(ws.filter(w => !bonusW(w)).map(w => ['w', w.name]).concat(spells(/1 action$/), acts(1), ['dash', 'disengage', 'dodge', 'help'].map(n => ['x', n]))),
    b: fit(ws.filter(bonusW).map(w => ['w', w.name]).concat(spells(/bonus action/), acts(3), [['x', 'potion']])),
    r: fit(ws.filter(w => !w.ranged && !bonusW(w)).map(w => ['w', w.name]).concat(spells(/reaction/), acts(4)))
  };
}
// is pick [kind, name] on the sheet now? (a weapon needn't be equipped to count; a spell must be one the sheet can cast)
function cmbHas([k, n]){
  if (k === 'x') return CMB_X.includes(n);
  if (k === 'w') return D.weapons.some(w => w.name === n);
  if (k === 'a') return (DATA.actions || []).some(a => a.name === n);
  return (DATA.spells || []).some(x => x.name === n && (x.prepared || x.always || !x.level) && (x.from !== 'item' || itemSpellOn(x)));
}
// the automatic name: the picks' names joined (D3: made when the card draws, never stored)
const cmbAutoName = e => ['a', 'b', 'r'].filter(s => e[s]).map(s => e[s][0] === 'x' ? CMB_BASIC[e[s][1]] || e[s][1] : e[s][1]).join(' + ');
// the damage one hit of weapon w does now: [[source, dice], …], the weapon first, then every extra that adds itself
// (first: the first attack of the turn, which gets the once-per-turn ones)
function cmbDice(w, mode, first){
  const on = ridersFor(w, { o: {}, t: {}, hrid: {}, mode }, 'dmg').filter(x => x.auto && (first || x.once !== 'turn'));
  const flat = on.filter(x => !x.dice).reduce((t, x) => t + (x.flat || 0), 0);
  return [[w.name, w.dice + (w.dmgMod + flat ? sgn(w.dmgMod + flat) : '')]].concat(on.filter(x => x.dice).map(x => [x.label, x.dice + (x.flat ? sgn(x.flat) : '')]));
}
// one feature under two spellings (Giant's / Giant’s; D&D Beyond's "Rage (Enter)" is the tracker Rage)
const plainName = n => String(n).replace(/[’']/g, '').replace(/ \([^)]*\)$/, '').toLowerCase(), sameName = (a, b) => plainName(a) === plainName(b);
// the player's live combos as combo cards (§10 comboCard): { id, title, when, steps, formula, roll, mode, my: true }
function myCombos(){
  let m; try { m = S && S.cmb; } catch (_) { m = null; }   // (S doesn't exist yet while the page first builds)
  if (!m) return [];
  const n = Math.max(1, D.attacksPerAction || 1);
  return cmbLive(m).map(([id, e]) => {
    const steps = [], roll = [], dmg = []; let hit = null;
    const aim = ['a', 'b'].some(s => e[s] && e[s][0] === 'a' && e[s][1] === 'Steady Aim' && cmbHas(e[s]));   // (advantage on the next attack)
    // a bonus action that helps the attack comes before it: Steady Aim, an effect you switch on, a spell that adds dice (Hex)
    const p2 = e.b, helps = e.a && e.a[0] === 'w' && p2 && cmbHas(p2) && (p2[0] === 'a' ? p2[1] === 'Steady Aim' || RES.some(r => r.toggle && sameName(r.name, p2[1])) : p2[0] === 's' && CONC_HITS.some(x => x.re.test(p2[1])));
    (helps ? [['b', 'B'], ['a', 'A'], ['r', 'R']] : [['a', 'A'], ['b', 'B'], ['r', 'R']]).forEach(([s, tag]) => { const p = e[s]; if (!p) return;
      if (!cmbHas(p)) return steps.push([tag, '{{plain:sheet.combos.my.gone what='+cmbWords(s, p)+'}}']);
      const w = p[0] === 'w' && findW(p[1]);
      if (p[0] === 's') return steps.push([tag, '{{plain:sheet.combos.my.castStep name='+p[1]+'}}', '<button class="btn small primary rollbtn" data-act="cast" data-spell="'+esc(p[1])+'">{{rolls.combos.cast}}</button>']);
      if (w && s === 'r') return steps.push([tag, '{{plain:sheet.combos.my.oppStep weapon='+w.name+'}}', '<button class="btn small rollbtn" data-hit="'+esc(w.name)+'">{{sheet.combos.my.attackBtn}}</button>']);
      if (w) { const k = s === 'a' ? n : 1;   // Extra Attack counts for the Action only (D5)
        steps.push([tag, k > 1 ? '{{plain:sheet.combos.my.attackStepN weapon='+w.name+' n='+k+'}}' : '{{plain:sheet.combos.my.attackStep weapon='+w.name+'}}']);
        for (let i = 0; i < k; i++) { const first = !roll.length, now = knownMode(w).mode, mode = !(aim && first) || now ? (aim && first && now === 'dis' ? 'norm' : now || 'norm') : 'adv', d = cmbDice(w, mode, first);
          roll.push({ w, label: s === 'b' ? '{{plain:sheet.combos.my.bonusLabel}}' : k > 1 ? (i ? 'Extra Attack' : '{{plain:rolls.combos.firstAttack}}') : '', mode }); dmg.push(...d.map(x => x[1])); if (first && d.length > 1) hit = d; }
        { const r = roll.slice(-k); if (r[0].mode === 'adv' && (k < 2 || r[1].mode !== 'adv')) steps[steps.length - 1][1] = k > 1 ? '{{plain:sheet.combos.my.attackStepAdvN weapon='+w.name+' n='+k+'}}' : '{{plain:sheet.combos.my.attackStepAdv weapon='+w.name+'}}'; }
        return; }
      const tg = p[0] === 'a' && RES.find(r => r.toggle && sameName(r.name, p[1]));   // (an effect you switch on: Giant's Might)
      if (tg) return steps.push(S.active && S.active[tg.key] ? [tag, '{{plain:sheet.combos.my.isOn what='+cmbWords(s, p)+'}}']
        : [tag, cmbWords(s, p) + '.', '<button class="btn small rollbtn" data-act="reson" data-k="'+esc(tg.key)+'"'+(S[tg.key] >= tg.max ? ' disabled' : '')+'>'+esc(tg.toggle.on)+'</button>']);
      steps.push([tag, cmbWords(s, p) + '.']); });
    if (hit) { const t = hit[0][1] + hit.slice(1).map(([n, d]) => ' + ' + n + ' ' + d).join(''), at = steps.findIndex(x => x[0] === 'R');   // (what the first hit throws, as on the automatic combos)
      steps.splice(at < 0 ? steps.length : at, 0, ['F', roll.length > 1 ? '{{plain:sheet.combos.my.onFirstHit dice='+t+'}}' : '{{plain:sheet.combos.my.onHit dice='+t+'}}']); }
    return { id, title: e.t || cmbAutoName(e), when: '', steps, formula: dmg.filter(Boolean).join(' + '), roll: roll.length ? roll : undefined, mode: roll.length ? roll[0].mode : 'norm', my: true };
  });
}
// a new id: "my-" and 6 letters or digits not used yet
const cmbNewId = () => { let id; do { id = 'my-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); } while (S.cmb && id in S.cmb); return id; };
// may a new combo be made? (CMB_MAX.n live, CMB_MAX.keys ids with the deleted ones)
const cmbRoom = () => cmbLive(S.cmb).length < CMB_MAX.n && Object.keys(S.cmb || {}).length < CMB_MAX.keys;
// a name typed by the player → a safe title: one line, at most CMB_MAX.t characters, no markup (like ➕ Found something)
const cmbTitle = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, CMB_MAX.t).trim().replace(/</g, '‹');
let cbBox = null;   // the open dialog, if any
// (draft: what the open Edit held when Delete asked, so Cancel there brings it back whole, #1074)
// ＋ New combo (no id) or Edit (id): the three pickers, the name, Inscribe; Delete (one confirm) when editing
function cbDialog(id, draft){
  if (VIEW || cbBox) return;
  const old = id && S.cmb && S.cmb[id] && typeof S.cmb[id] === 'object' ? S.cmb[id] : null;
  if (id && !old) return;
  if (!old && !cmbRoom()) return paintCombos();
  const cur = draft || old, picks = cmbPicks(), val = p => p ? p[0] + '|' + p[1] : '';
  // an old pick that is gone from the sheet stays offered (marked), so editing the name doesn't drop it
  if (old) ['a', 'b', 'r'].forEach(s => { const p = old[s]; if (p && !picks[s].some(q => val(q) === val(p))) picks[s].unshift(p); });
  const wrap = document.createElement('div'); wrap.className = 'modal cbmodal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-labelledby', 'cbtitle');
  const sel = (s, label) => '<label class="ifield"><span class="eyebrow">'+label+'</span><select data-s="'+s+'"><option value="">{{sheet.combos.my.none}}</option>'
    + picks[s].map(p => '<option value="'+esc(val(p))+'"'+(cur && val(cur[s]) === val(p) ? ' selected' : '')+'>'+esc(cmbHas(p) ? cmbWords(s, p) : '{{plain:sheet.combos.my.gone what='+cmbWords(s, p)+'}}')+'</option>').join('')+'</select></label>';
  wrap.innerHTML = '<div class="mbox lootbox cbbox"><div class="cardhead"><h3 id="cbtitle">'+(old ? '{{sheet.combos.my.editTitle}}' : '{{sheet.combos.my.newTitle}}')+'</h3><button class="x2" data-i="close" aria-label="{{attr:sheet.combos.my.close}}">×</button></div>'
    + sel('a', '{{sheet.combos.my.action}}') + sel('b', '{{sheet.combos.my.bonus}}') + sel('r', '{{sheet.combos.my.reaction}}')
    + '<label class="ifield"><span class="eyebrow">{{sheet.combos.my.name}}</span><input id="cbname" class="qrsearch" type="text" maxlength="'+CMB_MAX.t+'" autocomplete="off" enterkeyhint="done" value="'+esc(cur ? cur.t : '')+'"></label>'
    + '<p class="cbmsg" aria-live="polite"></p>'
    + '<div class="mbtns">'+(old ? '<button class="btn danger cbdel" data-i="del">{{sheet.combos.my.delete}}</button>' : '')+'<button class="btn" data-i="close">{{sheet.words.cancel}}</button><button class="btn primary" data-i="save">{{sheet.combos.my.save}}</button></div></div>';
  const release = modalKeys(wrap, () => close());
  const close = () => { release(); wrap.remove(); cbBox = null; };
  document.body.appendChild(wrap); cbBox = wrap;
  const pick = s => { const v = wrap.querySelector('select[data-s="'+s+'"]').value, i = v.indexOf('|'); return v ? [v.slice(0, i), v.slice(i + 1)] : null; };
  const entry = () => ({ a: pick('a'), b: pick('b'), r: pick('r') });
  const name = wrap.querySelector('#cbname'), msg = wrap.querySelector('.cbmsg');
  // the name box shows the automatic name as its placeholder, following the picks
  const paint = () => { const e = entry(); name.placeholder = cmbAutoName(e) || '{{plain:sheet.combos.my.namePh}}'; msg.textContent = ''; };
  wrap.addEventListener('change', paint); paint();
  wrap.addEventListener('click', async ev => {
    if (ev.target === wrap) return close();
    const b = ev.target.closest('[data-i]'); if (!b) return;
    if (b.dataset.i === 'close') return close();
    if (b.dataset.i === 'del') {
      const held = Object.assign(entry(), { t: name.value });
      close();   // (one dialog at a time: No brings this one back)
      if (!await confirmBox('{{sheet.combos.my.deleteQ}}', '{{sheet.combos.my.deleteBody}}', '{{sheet.combos.my.delete}}', true)) return cbDialog(id, held);
      S.cmb = Object.assign({}, S.cmb, { [id]: '' }); save(); return paintCombos();
    }
    if (b.dataset.i === 'save') {
      const e = entry(); if ([e.a, e.b, e.r].filter(Boolean).length < 2) { msg.textContent = '{{plain:sheet.combos.my.needTwo}}'; return; }
      const t = cmbTitle(name.value);
      const c = keepCmbEntry(Object.assign(e, { t: t === cmbAutoName(e) ? '' : t, c: old ? old.c : Date.now() }));   // (the automatic name is never stored, D3)
      if (!c) { msg.textContent = '{{plain:sheet.combos.my.needTwo}}'; return; }
      if (!old && !cmbRoom()) { close(); return paintCombos(); }
      S.cmb = Object.assign({}, S.cmb, { [id || cmbNewId()]: c }); save(); close(); return paintCombos();
    }
  });
  if (deskFine()) wrap.querySelector('select').focus({ preventScroll: true });
}

// ── Edit on an automatic or pack combo (Menno, 31 Dec) ──
// a combo's name on the card and on its rolls: the player's own for an automatic one, if they gave it one
const cbTitle = cb => (!cb.my && !VIEW && (ui.cbName || {})[cb.id]) || cb.title;
// an automatic combo's steps as picks for ＋ New combo: its weapon, the spells it casts, the actions its steps name
function cbAsPicks(cb){
  const picks = cmbPicks(), out = { a: null, b: null, r: null, t: '' }, w = cb.roll && (cb.roll[0].w || SIG_W);
  [['a', 'A'], ['b', 'B'], ['r', 'R']].forEach(([s, tag]) => { const st = cb.steps.filter(x => x[0] === tag); if (!st.length) return;
    const box = document.createElement('div'); box.innerHTML = st.map(x => x[2] || '').join('');   // esc-ok: the engine's own buttons
    const cast = box.querySelector('[data-spell]'), text = plainName(st.map(x => x[1]).join(' '));
    out[s] = (s === 'a' && w && picks.a.find(p => p[0] === 'w' && p[1] === w.name)) || (cast && picks[s].find(p => p[0] === 's' && p[1] === cast.dataset.spell))
      || picks[s].filter(p => text.includes(plainName(p[0] === 'x' ? cmbWords(s, p) : p[1]))).sort((a, b) => b[1].length - a[1].length)[0] || null; });
  return out;
}
function cbAutoDialog(id){
  const cb = combos().find(x => x.id === id); if (VIEW || cbBox || !cb) return;
  const room = cmbRoom(), wrap = document.createElement('div'); wrap.className = 'modal cbmodal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-labelledby', 'cbtitle');
  wrap.innerHTML = '<div class="mbox lootbox cbbox"><div class="cardhead"><h3 id="cbtitle">{{sheet.combos.my.editTitle}}</h3><button class="x2" data-i="close" aria-label="{{attr:sheet.combos.my.close}}">×</button></div>'
    + '<label class="ifield"><span class="eyebrow">{{sheet.combos.my.nameAuto}}</span><input id="cbname" class="qrsearch" type="text" maxlength="'+CMB_MAX.t+'" autocomplete="off" enterkeyhint="done" placeholder="'+esc(cb.title)+'" value="'+esc((ui.cbName || {})[id] || '')+'"></label>'
    + '<p class="small muted">'+(room ? '{{sheet.combos.my.copyNote}}' : '{{sheet.combos.my.full n='+CMB_MAX.n+'}}')+'</p>'
    + (room ? '<button class="btn cbcopy" data-i="copy">{{sheet.combos.my.copy}}</button>' : '')
    + '<div class="mbtns"><button class="btn" data-i="close">{{sheet.words.cancel}}</button><button class="btn primary" data-i="save">{{sheet.combos.my.save}}</button></div></div>';
  const close = () => { release(); wrap.remove(); cbBox = null; }, release = modalKeys(wrap, () => close());
  document.body.appendChild(wrap); cbBox = wrap;
  wrap.addEventListener('click', ev => {
    const b = ev.target.closest('[data-i]'), i = ev.target === wrap ? 'close' : b && b.dataset.i; if (!i) return;
    const t = cmbTitle(wrap.querySelector('#cbname').value); close();
    if (i === 'copy') return cbDialog(null, Object.assign(cbAsPicks(cb), { t: t || cb.title.slice(0, CMB_MAX.t) }));
    if (i !== 'save') return;
    const m = Object.assign({}, ui.cbName); if (t && t !== cb.title) m[id] = t; else delete m[id];
    ui.cbName = m; saveUi(); paintCombos(); });
  if (deskFine()) wrap.querySelector('#cbname').focus({ preventScroll: true });
}
