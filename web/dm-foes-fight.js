// ── DM enemies: 👹 the fight (part of web/dm-foes.js, see its header; joined into the served dm-foes.js by tools/build.js) ──
// Rolling (initiative, attacks, damage, recharge, group saves, all through POST /api/roll), changing the fight (copies
// in, HP, conditions, out) and drawing its card: a row per copy, opened to act on it.
// Richer fights (phase 4, 11 Nov; device only like the rest):
//   Conditions on a copy (the players' 14): shown on its row, and they change its rolls as the sheet's condFx does
//   (Poisoned, Frightened, Blinded, Prone or Restrained: disadvantage on attacks; Invisible: advantage; Restrained:
//   disadvantage on Dex saves; Paralyzed, Petrified, Stunned or Unconscious: Str and Dex saves fail). Advantage and
//   disadvantage together make a normal roll, the DM's own switch counting as one more.
//   Legendary actions: a count a round per type (la); each copy's used ones (lu) go back to 0 at the start of its turn.
//   Recharge: an action with rc 4–6 is "spent" once used (sp); at the start of its turn (dm.js calls turnStart for the
//   row that comes up) a d6 per spent action is rolled through /api/roll, and rc or more brings it back. An action
//   with no to-hit (hit: null) has no attack roll: a breath weapon, its button rolls the damage straight away.
//   Lair: a switch adds a "Lair" row to the turn order at initiative 20 that loses ties (lairRows, read by turnOrder).
//   Group save: pick copies, an ability and a DC; one roll per kind of enemy, its Hidden copies apart (#334) (n d20,
//   two each with advantage or disadvantage, at most 20 dice a roll as the server takes) and each copy's bonus added
//   here; pass or fail per row.
//   Ability scores (ab) and saves (sv) are optional on a type; a save without its own bonus uses the score's modifier.
//   The switches Behind the screen, Roll each and Roll their hit points are saved on the account (#699; dm-foes.js "The three
//   switches", web/acct-prefs.js), with this device's copy in dm-foes-prefs.

  // ── Rolling ────────────────────────────────────────────────────────────────────────────
  // one roll through the server; returns {vals, d20, total} (or throws). Labels are cut like the DM tray's.
  const roll = (tid, dice, mod, label, kind, hide, mode) => H.api('/api/roll', { table: tid, dice, mode: mode || '', mod, label: txt(label, 80), kind, to: hide ? 'dm' : 'table' });
  const d20Pick = r => r.d20 ? +r.d20.pick : +((r.vals || [])[0] || [])[0];
  // A roll for copies that are all Hidden (#263's "Hidden" level) goes behind the screen whatever the DM's switch says:
  // the players don't see those enemies, so their attacks, damage, saves and initiative stay off the table feed too
  // (#290 item 3, reviewer of batch e). The table feed gets only the usual stub, as for any roll behind the screen.
  // The same for copies under the board's fog of war (#338, unseen), until it lifts.
  const allHidden = cs => cs.length > 0 && cs.every(unseen);
  const secret = cs => S.hid || allHidden(cs);
  // a group roll's name: "Raider ×2", or the one copy's own; a Hidden group says so ("Raider ×2 (Hidden)", #334), so it
  // never shares a turn-order row (keyed by name) with the visible copies of its type
  const groupName = (ty, list) => list.length > 1 ? ty.name + ' ×' + list.length + (allHidden(list) ? ' (' + '{{plain:home.dm.foes.visH}}' + ')' : '') : list[0].name;

  // the enemies still up without an initiative yet; one that is down rolls when it's healed back up (#1024)
  const unrolled = f => f.copies.filter(c => alive(c) && !Object.values(f.init).some(ids => ids.includes(c.id)));
  async function rollInitiative(){
    const f = S.fight, todo = unrolled(f);
    if (!todo.length || S.busy) return;
    // grouped by type, and Hidden copies apart from the others (#334): a group rolls in the open unless all of it is
    // Hidden, so a mixed "Raider ×2" would tell the players about the Hidden one. A Hidden group of several gets its
    // own name ("Raider ×2 (Hidden)"): the turn order keys a row by its name, and the server matches it the same way.
    // Hidden copies and copies under fog (#338) group apart from the open ones
    const byType = {}; todo.forEach(c => { const k = c.t + (unseen(c) ? '\u0000h' : ''); (byType[k] = byType[k] || []).push(c); });
    const jobs = [];
    for (const k of Object.keys(byType)) {
      const list = byType[k], ty = f.types[list[0].t];
      if (S.each && todo.length <= MAX_DEPLOY) list.forEach(c => jobs.push({ name: c.name, ids: [c.id], ib: ty.ib }));
      else jobs.push({ name: groupName(ty, list), ids: list.map(c => c.id), ib: ty.ib });
    }
    jobs.sort((a, b) => allHidden(a.ids.map(copyOf)) - allHidden(b.ids.map(copyOf)));   // the ones that wait for a save last
    // The answers go onto the fight as it is then: Clear, Remove, a merged save or the DM's other screen may have replaced
    // it while a die rolled (#1127). A row whose enemies went meanwhile, or whose answer got lost (the server may have
    // rolled it), gets an empty entry: never a row that looks typed by the DM.
    const tid = S.tid, since = H.fightSince(), here = () => S.tid === tid && !S.away && H.fightSince() === since;   // (away: another tab took the fight over)
    S.busy = true; S.msg = S.stuck = ''; H.repaint();
    const late = (key, ids, on) => { if (S.tid !== tid) SY.linkLeft(tid, key, ids, on, () => S.tid !== tid && H.fightSince(tid) === since); };   // the DM left the campaign meanwhile (#1265)
    const mark = (key, ids) => { if (!here()) return late(key, ids, true); const I = S.fight.init; I[key] = Array.from(new Set((I[key] || []).concat(ids.filter(copyOf)))); saveFight(); };
    // A row the players don't get is linked to its enemies on the server before its die is rolled, so whoever reads the
    // order first knows whose row it is. False: not saved within 5 seconds (or offline), then nothing is rolled
    const unlink = (key, ids) => { if (!here()) return late(key, ids, false); S.fight.init[key] = (S.fight.init[key] || []).filter(i => !ids.includes(i)); saveFight(); };
    const linkFirst = async (key, ids) => { for (const till = Date.now() + 5000; here() && navigator.onLine && Date.now() < till; await new Promise(r => setTimeout(r, 50))) {
      if (ids.filter(copyOf).some(i => !(S.fight.init[key] || []).includes(i))) { mark(key, ids); SY.saveNow(); } else if (!SY.unsaved()) return true; } return false; };
    try {
      for (const j of jobs) {
        if (!here()) break;   // another table, or a new fight
        const left = unrolled(S.fight).map(c => c.id); if (!j.ids.some(id => left.includes(id))) continue;   // gone, or rolled on the DM's other screen
        const key = txt('Initiative ' + j.name, 80).replace(/^initiative\b[\s:·-]*/i, '').toLowerCase();
        const hid = () => allHidden(j.ids.map(copyOf).filter(Boolean)), first = hid();
        if (first && !await linkFirst(key, j.ids)) { unlink(key, j.ids); if (here()) S.stuck = failMsg(); break; }
        if (first && !hid()) { unlink(key, j.ids); continue; }   // shown (or taken out) meanwhile: the next press rolls it under its own name
        let r; try { r = await roll(tid, [{ n: 1, s: 20 }], j.ib, 'Initiative ' + j.name, 'init', first); }
        catch (e) { if (first) unlink(key, j.ids); else mark(key, []); throw e; }
        // over the server's 15 shared rolls a minute (table_utils allowShare) the die is rolled but no turn order gets it:
        // not rolled, then; the rest waits for the next press (#1108)
        if (!r.shared) { if (first) unlink(key, j.ids); if (here()) S.stuck = 'limit'; break; }
        mark(key, j.ids);
      }
    } catch (e) { if (here()) S.stuck = failMsg(e); }
    S.busy = false; H.repaint(); H.order();
  }
  // Why Roll initiative stopped with enemies left to roll, for the line under its button (dm.js turnsCard); '' when it didn't
  const stuck = () => { ensure(); const n = unrolled(S.fight).length; if (!n) S.stuck = ''; return S.away || !S.stuck ? '' : S.stuck === 'limit' ? '{{plain:home.dm.foes.initLimit n=' + n + '}}' : S.stuck; };
  const failMsg = e => navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}';
  // What a copy's conditions do to a roll of kind 'attack' or 'save' (ab: 'dex'…), as the sheet's condFx (engine §12b)
  // without exhaustion: {adv: [names], dis: [names], fail: the condition that makes the save fail, or null}
  function condFx(c, kind, ab){
    const on = n => c.cond.includes(n), adv = [], dis = [];
    if (kind === 'attack') { ['Poisoned', 'Frightened', 'Blinded', 'Prone', 'Restrained'].forEach(n => on(n) && dis.push(n)); if (on('Invisible')) adv.push('Invisible'); }
    if (kind === 'save' && ab === 'dex' && on('Restrained')) dis.push('Restrained');
    const fail = kind === 'save' && (ab === 'str' || ab === 'dex') ? ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].find(on) || null : null;
    return { adv, dis, fail };
  }
  // the roll's mode: the DM's pick counts as one more source; advantage and disadvantage together cancel out
  const mixMode = (pick, f) => { const a = f.adv.length + (pick === 'adv' ? 1 : 0), d = f.dis.length + (pick === 'dis' ? 1 : 0); return a && d ? '' : a ? 'adv' : d ? 'dis' : ''; };
  const spend = (c, i) => { const a = S.fight.types[c.t].atk[i]; if (a && a.rc && !c.sp.includes(i)) { c.sp.push(i); c.sp.sort((x, y) => x - y); } };
  async function attack(c, i){
    const ty = S.fight.types[c.t], a = ty && ty.atk[i]; if (!a || S.busy || c.sp.includes(i)) return;
    if (a.hit === null) {   // no attack roll (a breath weapon): it's used, and its damage rolls at once
      spend(c, i); saveFight();
      S.last[c.id] = { i, name: a.n, hit: null, dmg: null };
      return parseDmg(a.dmg) ? damage(c) : H.repaint();
    }
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      const m = mixMode(S.mode[c.id] || '', condFx(c, 'attack'));
      const r = await roll(tid, [{ n: 1, s: 20 }], a.hit, c.name + ': ' + a.n, 'other', secret([c]), m);
      if (S.tid !== tid) return;
      const p = d20Pick(r);
      S.last[c.id] = { i, name: a.n, hit: { total: +r.total, pick: p, mode: m, vals: r.d20 ? r.d20.dice.map(Number) : [p] }, dmg: null };
      S.mode[c.id] = ''; spend(c, i); saveFight();
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  // A d6 for each spent action of a copy: rc or more brings it back. Says what happened on the fight card (S.info).
  async function recharge(c){
    const ty = S.fight.types[c.t]; if (!ty || !c.sp.length || S.busy) return;
    const tid = S.tid, which = c.sp.slice(); S.busy = true; S.msg = ''; H.repaint();
    try {
      const r = await roll(tid, [{ n: which.length, s: 6 }], 0, c.name + ': ' + '{{plain:home.dm.foes.rechargeWord}}', 'other', secret([c]));
      if (S.tid !== tid) return;
      c = copyOf(c.id) || c;   // the fight may have been read again from the account while this rolled (#1007)
      const v = ((r.vals || [])[0] || []).map(Number), said = [];
      which.forEach((i, k) => { const a = ty.atk[i], got = v[k] >= a.rc; if (got) c.sp = c.sp.filter(x => x !== i);
        said.push(got ? '{{plain:home.dm.foes.rechargeBack name=' + a.n + ' n=' + v[k] + '}}' : '{{plain:home.dm.foes.rechargeNot name=' + a.n + ' n=' + v[k] + '}}'); });
      S.info = c.name + ': ' + said.join(' '); saveFight();
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  // The start of a turn-order row's turn (dm.js, on Next turn): its copies get their legendary actions back and roll
  // to recharge what they spent
  async function turnStart(key){
    ensure(); if (!SY.holds(S.tid)) return SY.turnOwed(key);   // a tab that doesn't hold the table (or not yet): the one that does starts the turn (#504, #1007)
    const ids = S.fight.init[key], tid = S.tid; if (!Array.isArray(ids)) return;
    const up = () => ids.map(copyOf).filter(c => c && alive(c));
    let changed = false;
    up().forEach(c => { if (c.lu) { c.lu = 0; changed = true; } });
    if (changed) { saveFight(); H.repaint(); }
    S.starting = (S.starting || 0) + 1;   // Use here in another tab waits for this (dm-foes.js)
    try { for (const id of up().filter(c => c.sp.length).map(c => c.id)) { while (S.busy) await new Promise(r => setTimeout(r, 50)); const c = S.tid === tid && copyOf(id); if (c) await recharge(c); } }
    finally { S.starting--; }
  }
  // Group save: the picked copies that are still up, one roll per kind of enemy and mode
  async function groupSave(){
    const G = S.gs, f = S.fight, ai = ABS.indexOf(G.ab), dc = opt(G.dc, 1, 40);
    const who = f.copies.filter(c => G.pick[c.id] && alive(c));
    if (!who.length) { G.err = '{{plain:home.dm.foes.gsNobody}}'; return H.repaint(); }
    if (dc === null) { G.err = '{{plain:home.dm.foes.gsNoDc}}'; return H.repaint(); }
    if (S.busy) return;
    G.err = ''; G.res = {}; G.done = { ab: ai, dc }; S.msg = '';   // (set before anything is drawn: an auto-fail shows at once)
    const groups = [];
    for (const c of who) {
      const fx = condFx(c, 'save', G.ab), ty = f.types[c.t], bonus = saveBonus(ty, ai);
      if (fx.fail) { G.res[c.id] = { fail: fx.fail, ok: false, bonus }; continue; }
      const mode = mixMode('', fx), per = mode ? 2 : 1, h = unseen(c);   // Hidden copies, and copies under fog (#338), roll apart, behind the screen (#334)
      let g = groups.find(x => x.t === c.t && x.h === h && x.mode === mode && (x.list.length + 1) * per <= 20);   // the server takes 20 dice of a kind
      if (!g) groups.push(g = { t: c.t, h, mode, list: [] });
      g.list.push(c);
    }
    const tid = S.tid; S.busy = true; H.repaint();
    try {
      for (const g of groups) {
        if (S.tid !== tid || S.fight !== f) break;
        const per = g.mode ? 2 : 1, ty = f.types[g.t], name = groupName(ty, g.list);
        const r = await roll(tid, [{ n: g.list.length * per, s: 20 }], 0, '{{plain:home.dm.foes.gsLabel ab=' + AB_SHORT[ai] + ' dc=' + dc + '}}' + ' ' + name, 'other', secret(g.list));
        const v = ((r.vals || [])[0] || []).map(Number);
        g.list.forEach((c, k) => {
          const d = v.slice(k * per, k * per + per), pick = g.mode === 'adv' ? Math.max(...d) : g.mode === 'dis' ? Math.min(...d) : d[0], bonus = saveBonus(ty, ai);
          G.res[c.id] = { dice: d, pick, mode: g.mode, bonus, total: pick + bonus, ok: pick + bonus >= dc };
        });
      }
    } catch (e) { S.msg = failMsg(e); }
    S.busy = false; H.repaint();
  }
  async function damage(c){
    const L = S.last[c.id], ty = S.fight.types[c.t], a = ty && L && ty.atk[L.i], p = a && parseDmg(a.dmg); if (!p || S.busy) return;
    const crit = !!L.hit && L.hit.pick === 20;   // a natural 20 doubles the damage dice (not the modifier)
    let room = 40 - p.dice.reduce((t, d) => t + d.n, 0);   // the server takes 40 dice in all, so a crit doubles what fits
    const dice = p.dice.map(d => { const extra = crit ? Math.max(0, Math.min(d.n, 20 - d.n, room)) : 0; room -= extra; return { n: d.n + extra, s: d.s }; });
    if (!dice.length) { L.dmg = { total: p.mod, crit }; return H.repaint(); }   // a flat number ("1") needs no roll
    const tid = S.tid; S.busy = true; S.msg = ''; H.repaint();
    try {
      const r = await roll(tid, dice, p.mod, c.name + ': ' + a.n + ' ' + '{{plain:home.dm.foes.dmgWord}}' + (crit ? ' (' + '{{plain:home.dm.foes.crit}}' + ')' : ''), 'other', secret([c]));
      if (S.tid !== tid) return;
      L.dmg = { total: +r.total, crit };
    } catch (e) { S.msg = navigator.onLine ? (H.err(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}'; }
    S.busy = false; H.repaint();
  }

  // ── Changing the fight ─────────────────────────────────────────────────────────────────
  // Names (#291 job 2, Menno 19 Nov; the board numbers summons the same way, server/pb_hooks/board_utils.js nextName):
  // a copy alone is just its kind's name ("Goblin"); once there are two they're numbered (Goblin 1, Goblin 2), the
  // lowest free number first, and the one that was alone becomes "Goblin 1". A name the DM gave it (a nickname) is
  // never renumbered. The board shows these same names (its token pop renames a copy through the fight).
  // (one source: server/pb_hooks/foes_utils.js nextName, #535)
  const nextName = (copies, base) => FU.nextName(copies.map(c => ({ n: c.name, c })), base, (x, n) => { x.c.name = n; });
  // n copies of a type already in the fight's types; returns how many went in (0 when the fight is full)
  function deployType(tid, want){
    const f = S.fight, ty = f.types[tid]; if (!ty) return 0;
    const n = Math.min(num(want, 1, MAX_DEPLOY, 1), MAX_COPIES - f.copies.length);
    if (n < 1) { S.msg = '{{plain:home.dm.foes.full}}'; S.book.msg = S.msg; return 0; }
    const pf = ty.hpf && S.rollHp ? parseDmg(ty.hpf, true) : null;
    for (let k = 0; k < n; k++) {
      f.num[tid] = (f.num[tid] || 0) + 1;
      let max = ty.hp;
      if (pf) max = Math.max(1, pf.dice.reduce((t, d) => { let s = 0; for (let j = 0; j < d.n; j++) s += rnd(d.s); return t + s; }, pf.mod));
      const base = Array.from(txt(ty.name, 60) || '?').slice(0, 56).join('');
      f.copies.push({ id: newId(), t: tid, name: nextName(f.copies.filter(c => c.t === tid), base), max: num(max, 1, 9999, 1), hp: num(max, 1, 9999, 1), cond: [], lu: 0, sp: [] });
    }
    S.msg = ''; saveFight(); return n;
  }
  const addedHere = n => '{{plain:home.dm.foes.added n=' + n + '}}';   // said on the row that was tapped, so without the name
  function deployTypes(tid){
    const ty = S.lib.find(t => t.id === tid); if (!ty) return;
    S.fight.types[tid] = Object.assign({}, ty);
    const n = deployType(tid, S.deploy[tid]);
    S.added = { id: tid, msg: n ? addedHere(n) : S.msg };
  }
  function setHp(c, delta){
    c.hp = num(c.hp + delta, 0, c.max, c.hp); saveFight();
    H.repaint(); H.order();   // the turn order may change: Down leaves it, and "bloodied" goes to the players' strip (dm.js sends only on a change)
  }
  function removeCopy(id){
    const f = S.fight;
    f.copies = f.copies.filter(x => x.id !== id);
    for (const k of Object.keys(f.init)) f.init[k] = f.init[k].filter(i => i !== id);   // an emptied entry stays: the row is gone, not typed by the DM (#1127)
    delete S.gs.pick[id]; delete S.gs.res[id];
    S.open = ''; S.last = {}; saveFight(); H.repaint(); H.order();
  }
  // What the players see of this copy (#263; Menno 19 Nov: the DM changes it any moment mid-session, so it's one tap on
  // the open row): the board and the players' turn strip follow within a second (the fight's send waits 400 ms)
  function setVis(c, v){
    if (!VIS.includes(v) || levelOf(c) === v) return;
    delete c.hb; if (v === 'b') delete c.vis; else c.vis = v;
    saveFight(); H.repaint(); H.order();   // the players' strip: a Hidden row leaves it, "bloodied" follows the level
  }
  // #347: hide this enemy's Bloodied mark from the players (board and turn strip); Down still shows
  // One of the "Players see" choices since #1025 (Down only): picking another level ends it (setVis)
  function toggleHb(c){ if (levelOf(c) === 'd') delete c.hb; else { c.hb = true; delete c.vis; } saveFight(); H.repaint(); H.order(); }
  function toggleCond(c, name){
    if (!CEMO[name]) return;
    c.cond = c.cond.includes(name) ? c.cond.filter(n => n !== name) : CONDS.map(x => x[0]).filter(n => n === name || c.cond.includes(n));
    saveFight(); H.repaint();
  }

  function resultHtml(c, ty){
    const L = S.last[c.id], a = ty.atk[L.i], hit = L.hit, p = a && parseDmg(a.dmg);
    const pick = hit ? hit.pick : 0, top = hit ? '<span class="foeresd muted small">' + keptDice(hit.vals, hit.mode, hit.pick) + ' ' + sgn(a ? a.hit || 0 : 0)
      + (pick === 20 ? ' {{home.dm.foes.nat20}}' : pick === 1 ? ' {{home.dm.foes.nat1}}' : '') + '</span><b class="foetot">' + (+hit.total) + '</b>' : '<span class="foeresd muted small">{{home.dm.foes.noAtkRoll}}</span>';
    return '<div class="foeres' + (pick === 20 ? ' nat20' : pick === 1 ? ' nat1' : '') + '" role="status"><span class="foeresn">' + esc(L.name) + '</span>' + top
      + (p ? '<button type="button" class="btn primary" data-foedmg="' + c.id + '"' + (S.busy ? ' disabled' : '') + '>' + (L.dmg ? '{{home.dm.foes.again}}' : '{{home.dm.foes.damage}}') + ' ' + esc(a.dmg) + '</button>' : '')
      + (L.dmg ? '<span class="foedmg"><b>' + (+L.dmg.total) + '</b> {{home.dm.foes.dmgWord}}' + (L.dmg.crit ? ' ({{home.dm.foes.crit}})' : '') + '</span>' : '') + '</div>';
  }
  // the line under a copy's name: its conditions, legendary actions left, the last group save
  function tagLine(c, ty){
    const parts = c.cond.map(n => CEMO[n] + ' ' + n), v = visOf(c);
    if (v !== 'b') parts.unshift(v === 'h' ? '{{plain:home.dm.foes.visTagH}}' : v === 'n' ? '{{plain:home.dm.foes.visTagN}}' : '{{plain:home.dm.foes.visTagP}}');
    if (v !== 'h' && S.fogged.has(c.id)) parts.unshift('{{plain:home.dm.foes.visTagFog}}');   // under the board's fog (#338)
    if (ty.la) parts.push('{{plain:home.dm.foes.legTitle}}: {{plain:home.dm.foes.legLeft n=' + (ty.la - c.lu) + ' of=' + ty.la + '}}');
    const r = S.gs.res[c.id], D = S.gs.done;
    if (r && D) parts.push((r.ok ? '✓ ' : '✕ ') + (r.fail ? '{{plain:home.dm.foes.gsAutoFail ab=' + AB_SHORT[D.ab] + '}}' : '{{plain:home.dm.foes.gsTag ab=' + AB_SHORT[D.ab] + ' n=' + r.total + '}}') + ', ' + (r.ok ? '{{plain:home.dm.foes.gsPass}}' : '{{plain:home.dm.foes.gsFail}}'));
    return parts.length ? '<span class="foetags small">' + esc(parts.join(', ')) + '</span>' : '';
  }
  // what the conditions do to its attacks, said under the attack buttons
  function condHint(c){
    const f = condFx(c, 'attack'); if (!f.adv.length && !f.dis.length) return '';
    const parts = f.adv.map(n => CEMO[n] + ' ' + n + ': {{plain:home.dm.foes.condAdv}}').concat(f.dis.map(n => CEMO[n] + ' ' + n + ': {{plain:home.dm.foes.condDis}}'));
    if (f.adv.length && f.dis.length) parts.push('{{plain:home.dm.foes.condCancel}}');
    return '<p class="small foecondfx">' + parts.map(esc).join('<br>') + '</p>';
  }
  const atkLabel = a => esc(a.n) + (a.hit !== null ? ' ' + sgn(a.hit) : '') + (a.rc ? ' <span class="foerc">(' + (a.rc === 6 ? '{{home.dm.foes.rc6}}' : '{{home.dm.foes.rc lo=' + a.rc + '}}') + ')</span>' : '');
  const VIS_WORD = { h: '🙈 {{home.dm.foes.visH}}', n: '{{home.dm.foes.visN}}', d: '{{home.dm.foes.hbCopy}}', b: '{{home.dm.foes.visB}}', p: '{{home.dm.foes.visP}}' };
  function rowHtml(c){
    const ty = S.fight.types[c.t], open = S.open === c.id, down = !alive(c), blood = !down && c.hp * 2 <= c.max, tags = tagLine(c, ty);
    let h = '<li class="foerow' + (down ? ' down' : '') + (blood ? ' blood' : '') + (open ? ' open' : '') + '"><button type="button" class="foehead' + (tags ? ' hastags' : '') + '" data-foe="' + c.id + '" aria-expanded="' + open + '">'
      + '<span class="foename">' + lookSvg(ty) + esc(c.name) + '</span><span class="foeac">{{home.dm.foes.acShort ac=' + (+ty.ac) + '}}' + (blood ? ' <b class="foebl">{{home.dm.foes.visB}}</b>' : '') + '</span>'
      + '<span class="foehp">' + (down ? '<b>{{home.dm.foes.down}}</b>' : '<b>' + (+c.hp) + '</b> / ' + (+c.max)) + '</span>' + tags
      + '<span class="foebar" aria-hidden="true"><span style="transform:scaleX(' + (c.hp / c.max).toFixed(3) + ')"></span></span></button>';
    if (open) {
      h += '<div class="foebody"><div class="foehpedit"><label class="small muted" for="foeamt">{{home.dm.foes.amount}}</label>'
        + '<input id="foeamt" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" value="' + esc(S.amt) + '" placeholder="0">'
        // Damage left, Heal right, with the sheet's hearts: the same place on the sheet, the map and here (#1112)
        + '<button type="button" class="btn dmgb" data-foehurt="' + c.id + '"><span aria-hidden="true">💔</span> {{home.dm.foes.hurt}}</button>'
        + '<button type="button" class="btn healb" data-foeheal="' + c.id + '"><span aria-hidden="true">💚</span> {{home.dm.foes.heal}}</button></div>';
      const acts = ty.atk.map((a, i) => [a, i]).filter(([a]) => a.hit !== null || a.dmg || a.rc);
      if (acts.length) h += '<div class="foeatks">' + acts.map(([a, i]) => { const spent = c.sp.includes(i);
          return '<button type="button" class="btn' + (spent ? ' spent' : '') + '" data-foeatk="' + c.id + ':' + i + '"' + (S.busy || spent ? ' disabled' : '') + '>' + atkLabel(a) + (spent ? ' <span class="foerc">{{home.dm.foes.spent}}</span>' : '') + '</button>'; }).join('')
        + (c.sp.length ? '<button type="button" class="btn" data-foerch="' + c.id + '"' + (S.busy ? ' disabled' : '') + '>🎲 {{home.dm.foes.rechargeRoll}}</button>' : '')
        + '</div><div class="tochoice foemodes" role="group" aria-label="{{attr:home.dm.foes.modeTitle}}">' + ['', 'adv', 'dis'].map(m => { const on = (S.mode[c.id] || '') === m;
          return '<button type="button" class="btn tobtn' + (on ? ' on' : '') + '" data-foemode="' + c.id + '" data-v="' + m + '" aria-pressed="' + on + '">' + modeWord(m) + '</button>'; }).join('') + '</div>' + condHint(c);
      if (S.last[c.id]) h += resultHtml(c, ty);
      if (ty.la) h += '<div class="foeleg"><span class="small muted">{{home.dm.foes.legTitle}}</span><b>{{home.dm.foes.legLeft n=' + (ty.la - c.lu) + ' of=' + ty.la + '}}</b>'
        + '<button type="button" class="btn small" data-foelegr="' + c.id + '"' + (c.lu ? '' : ' disabled') + '>{{home.dm.foes.legReset}}</button>'
        + '<button type="button" class="btn small" data-foeleg="' + c.id + '"' + (c.lu < ty.la ? '' : ' disabled') + '>{{home.dm.foes.legUse}}</button></div>';
      h += '<div class="foevis" role="group" aria-label="{{attr:home.dm.foes.visTitle}}"><span class="small muted">{{home.dm.foes.visTitle}}</span>'
        // one choice, from least to most (#1025: "Bloodied" and "Hide Bloodied" used to stand side by side). Down only is
        // #347's hide-Bloodied for this enemy (c.hb); with the switch for all of them on, nobody's Bloodied is on offer
        + ['h', 'n', 'd', 'b', 'p'].filter(v => v !== 'b' || !S.fight.hb).map(v => { const on = levelOf(c) === v;
          return '<button type="button" class="btn small foecond' + (on ? ' on' : '') + '" ' + (v === 'd' ? 'data-foehb="' + c.id + '"' : 'data-foevis="' + c.id + '" data-v="' + v + '"') + ' aria-pressed="' + on + '">' + VIS_WORD[v] + '</button>'; }).join('') + '</div>';
      // one row (#1077): Remove apart on the left; what the other two open shows under it
      h += S.ask === c.id ? ask('foeask', '{{home.dm.foes.removeSure name=' + esc(c.name) + '}}', 'foeaskno', 'data-foeaskyes="' + c.id + '"', '{{home.dm.foes.remove}}')
        : '<div class="row saverow foemore"><button type="button" class="btn danger" data-foeremove="' + c.id + '">{{home.dm.foes.remove}}</button>'
          + (ty.x ? '<button type="button" class="btn" data-foestat="' + c.id + '" aria-expanded="' + (S.stat === c.id) + '">' + '{{home.dm.foes.statShow}}' + '</button>' : '')
          + '<button type="button" class="btn" data-foecond="' + c.id + '" aria-expanded="' + (S.cond === c.id) + '"><span class="foemoreic" aria-hidden="true">⚠️ </span>{{home.dm.foes.condTitle}}' + (c.cond.length ? ' (' + c.cond.length + ')' : '') + '</button></div>';
      if (S.cond === c.id) h += '<div class="foeconds" role="group" aria-label="{{attr:home.dm.foes.condTitle}}">' + CONDS.map(([n, e]) => '<button type="button" class="btn small foecond' + (c.cond.includes(n) ? ' on' : '') + '" data-foect="' + c.id + '" data-n="' + n + '" aria-pressed="' + c.cond.includes(n) + '"><span aria-hidden="true">' + e + '</span> ' + n + '</button>').join('') + '</div>';
      if (ty.notes) h += '<p class="small muted foenotes">' + esc(ty.notes) + '</p>';
      if (ty.x && S.stat === c.id) h += '<pre class="foestat small">' + esc(ty.x) + '</pre>';
      h += '</div>';
    }
    return h + '</li>';
  }
  // the group save: who saves (every copy still up is picked to start with), the ability, the DC, and the results
  function saveHtml(){
    const G = S.gs, f = S.fight, up = f.copies.filter(alive), D = G.done;
    const res = up.filter(c => G.res[c.id]).map(c => { const r = G.res[c.id];
      return '<li class="foesvr' + (r.ok ? ' ok' : ' no') + '"><span class="foename">' + esc(c.name) + '</span><span class="small muted">'
        + (r.fail ? esc(CEMO[r.fail] + ' ' + r.fail) : keptDice(r.dice, r.mode, r.pick) + ' ' + sgn(r.bonus)) + '</span>'
        + '<b class="foetot">' + (r.fail ? '–' : r.total) + '</b><b class="foesvw">' + (r.ok ? '✓ {{home.dm.foes.gsPass}}' : '✕ {{home.dm.foes.gsFail}}') + '</b></li>'; }).join('');
    return '<div class="foegs" role="group" aria-label="{{attr:home.dm.foes.gsTitle}}"><p class="small muted">{{home.dm.foes.gsWho}}</p>'
      + '<div class="foepick">' + up.map(c => '<button type="button" class="btn small foecond' + (G.pick[c.id] ? ' on' : '') + '" data-foegp="' + c.id + '" aria-pressed="' + !!G.pick[c.id] + '">' + esc(c.name) + '</button>').join('') + '</div>'
      + '<div class="foerow3"><label class="dmfield"><span class="small muted">{{home.dm.foes.gsAb}}</span><select id="foegsab">' + ABS.map((k, i) => '<option value="' + k + '"' + (G.ab === k ? ' selected' : '') + '>' + AB_LONG[i] + '</option>').join('') + '</select></label>'
      + fld('foegsdc', '{{home.dm.foes.gsDc}}', G.dc, 'type="number" inputmode="numeric" placeholder="13" min="1" max="40"') + '</div>'
      + (G.err ? '<p class="small dmmsg bad" role="alert">' + esc(G.err) + '</p>' : '')
      + (res && D ? '<p class="small muted" role="status">{{home.dm.foes.gsResult ab=' + AB_LONG[D.ab] + ' dc=' + D.dc + '}}</p><ul class="foelist foesvl">' + res + '</ul>' : '')
      + '<div class="row saverow"><button type="button" class="btn" id="foegsclose">{{home.dm.foes.bookClose}}</button><button type="button" class="btn primary" id="foegsgo"' + (S.busy ? ' disabled' : '') + '>🎲 {{home.dm.foes.gsRoll}}</button></div></div>';
  }
  // the turn order's Roll initiative (#868, D3; dm.js puts it in its card's row of buttons): only while an enemy still has
  // to roll (#1023). toRoll: 'first' when none has rolled yet, 'more' for later arrivals, '' for nothing to roll
  const toRoll = () => { ensure(); const f = S.fight; return S.away || !unrolled(f).length ? '' : Object.values(f.init).some(ids => ids.length) ? 'more' : 'first'; };   // a tab that doesn't hold the table rolls nothing (#504)
  const initBtn = main => toRoll() ? '<button type="button" class="btn' + (main ? ' primary' : '') + '" id="foeinit"' + (S.busy ? ' disabled' : '') + '>🎲 {{home.dm.foes.rollInit}}</button>' : '';
  const allDown = () => { ensure(); return S.fight.copies.length > 0 && !S.fight.copies.some(alive); };
  // a turn-order row's name on the DM's own screen (#1025): "Wolf ×4" with one down reads "Wolf ×3", and the last one up
  // goes by its own name. The label itself (the players' strip, the board, the server) stays as it was rolled.
  function label(name){
    ensure(); const m = /^(.*) ×(\d+)( \(.+\))?$/.exec(name), ids = S.fight.init[name.toLowerCase()]; if (!m || !Array.isArray(ids)) return name;
    const up = ids.map(copyOf).filter(c => c && alive(c)); if (up.length === +m[2]) return name;
    if (!up.length) return m[1] + (m[3] || '');   // all down: ×N is only ever a count of those still up
    return up.length === 1 ? up[0].name + (m[3] || '') : m[1] + ' ×' + up.length + (m[3] || '');
  }
  // the enemies waiting for a fight to start (the Overview's "16 enemies ready", D4): those still up
  const readyCount = () => { ensure(); return S.fight.copies.filter(alive).length; };
  // the four switches for the whole fight, folded under one line that says which are on: set once, they stood between the
  // enemies and the Monster book on every turn (#1077 D8). A redraw keeps the fold as the DM left it.
  function optsHtml(f){
    const L = [['foehid', S.hid, '{{home.dm.foes.hidTitle}}', '{{home.dm.foes.hidHelp}}'], ['foeeach', S.each, '{{home.dm.foes.eachTitle}}', '{{home.dm.foes.eachHelp}}'],
      ['foelair', f.lair, '{{home.dm.foes.lairTitle}}', '{{home.dm.foes.lairHelp}}'], ['foehb', !!f.hb, '{{home.dm.foes.hbTitle}}', '{{home.dm.foes.hbHelp}}']];
    const was = document.getElementById('foeopts'), on = L.filter(x => x[1]).map(x => x[2]);
    return '<details class="hbmore foeopts" id="foeopts"' + (was && was.open ? ' open' : '') + '><summary><span><b>{{home.dm.foes.optTitle}}</b><span class="small muted">' + (on.length ? '{{home.dm.foes.optOn}} ' + on.join(', ') : '{{home.dm.foes.optNone}}') + '</span></span></summary><div class="hbmoreb">'
      + L.map(x => sw(...x)).join('') + '</div></details>';
  }
  function fightCard(){
    const f = S.fight;
    return '<section class="card dmfoe" id="dmfight2">' + H.secH('👹', '{{home.dm.foes.fightTitle}}')
      // D2: the Monster book in one tap, without scrolling past the fight
      + '<div class="row saverow foeaddrow"><button type="button" class="btn' + (!f.copies.length && H.fightOn() ? ' primary' : '') + '" id="foeaddmore">➕ {{home.dm.foes.addMore}}</button></div>'
      + (f.copies.length ? '<ul class="foelist foefightl">' + f.copies.map(rowHtml).join('') + '</ul>' : '<div' + (H.fightOn() ? '' : ' class="artspot as-combat"') + '><p class="muted">{{home.dm.foes.fightEmpty}}</p></div>')
      + (S.msg ? '<p class="small dmmsg bad" role="status">' + esc(S.msg) + '</p>' : '')
      + (S.info ? '<p class="small dmmsg" role="status">' + esc(S.info) + '</p>' : '')
      + (f.copies.length ? (S.gs.open ? saveHtml() : '<div class="row saverow"><button type="button" class="btn" id="foegs"' + (f.copies.some(alive) ? '' : ' disabled') + '>🛡️ {{home.dm.foes.gsTitle}}</button></div>')
        + optsHtml(f)
        + (S.ask === 'clear' ? ask('foeaskc', '{{home.dm.foes.clearSure}}', 'foeaskno', 'id="foeclearyes"', '{{home.dm.foes.clear}}')
          : '<div class="row saverow"><button type="button" class="btn danger" id="foeclear">{{home.dm.foes.clear}}</button></div>') : '')
      + '</section>';
  }
