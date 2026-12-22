// ── DM enemies: 📖 My enemies (part of web/dm-foes.js, see its header; joined by tools/build.js) ──────────────────
// The DM's list of enemy types and the form to make or change one (name, AC, HP and its dice, initiative, up to 6
// actions with recharge, legendary actions, optional scores and saves, notes). The form keeps what was typed in
// S.form: readForm takes it from the page before any redraw (dm-foes.js card; #64).
  // ── The form for one enemy type ────────────────────────────────────────────────────────
  const noAtk = () => ({ n: '', hit: '', dmg: '', rc: '' });
  const str = v => v === null ? '' : String(v);
  const blank = () => ({ keep: {}, look: '', sp: '', age: '', id: '', name: '', ac: '', hp: '', hpf: '', ib: '', la: '', notes: '', atk: [noAtk()], ab: ABS.map(() => ''), sv: ABS.map(() => ''), abOpen: false, err: '' });
  const formFrom = t => ({ keep: { x: t.x, src: t.src, cr: t.cr, kind: t.kind, role: t.role }, look: t.look || '', sp: t.sp || '', age: t.age || '', id: t.id, name: t.name, ac: String(t.ac), hp: String(t.hp), hpf: t.hpf, ib: String(t.ib), la: t.la ? String(t.la) : '', notes: t.notes,
    atk: t.atk.map(a => ({ n: a.n, hit: str(a.hit), dmg: a.dmg, rc: a.rc ? String(a.rc) : '' })).concat(t.atk.length ? [] : [noAtk()]),
    ab: t.ab.map(str), sv: t.sv.map(str), abOpen: t.ab.concat(t.sv).some(v => v !== null), err: '' });
  function readForm(box){
    const F = S.form; if (!F) return;
    const el = id => box.querySelector('#' + id), v = id => { const e = el(id); return e ? e.value : ''; };
    if (el('foelook')) F.look = v('foelook'); if (el('foesp')) { F.sp = v('foesp'); F.age = v('foeage'); } F.name = v('foename'); F.ac = v('foeac'); F.hp = v('foehp'); F.hpf = v('foehpf'); F.ib = v('foeib'); F.la = v('foela'); F.notes = v('foenotes');
    F.atk = F.atk.map((a, i) => ({ n: v('foean' + i), hit: v('foeah' + i), dmg: v('foead' + i), rc: v('foear' + i) }));
    if (el('foeab0')) { F.ab = ABS.map((_, i) => v('foeab' + i)); F.sv = ABS.map((_, i) => v('foesv' + i)); }   // only while shown
  }
  function saveForm(){   // the saved enemy's id; nothing when the form stays open with an error
    const F = S.form; if (!F) return;
    if (!txt(F.name, 60)) { F.err = '{{plain:home.dm.foes.errName}}'; return; }
    if (!(+F.hp >= 1)) { F.err = '{{plain:home.dm.foes.errHp}}'; return; }
    if (F.hpf.trim() && !parseDmg(F.hpf, true)) { F.err = '{{plain:home.dm.foes.errDice}}'; return; }
    const bad = F.atk.find(a => a.n.trim() && a.dmg.trim() && !parseDmg(a.dmg));
    if (bad) { F.err = '{{plain:home.dm.foes.errDice}}'; return; }
    const isNew = !F.id;
    if (isNew && S.lib.length >= MAX_LIB) { F.err = '{{plain:home.dm.foes.libFull}}'; return; }
    const t = cleanType({ x: F.keep.x, src: F.keep.src, cr: F.keep.cr, kind: F.keep.kind, role: F.keep.role, sp: F.sp, age: F.age, look: F.look, id: F.id || newId(), name: F.name, ac: F.ac, hp: F.hp, hpf: F.hpf, ib: F.ib, la: F.la, notes: F.notes, atk: F.atk, ab: F.ab, sv: F.sv });
    if (isNew) S.lib.push(t); else S.lib = S.lib.map(x => x.id === t.id ? t : x);
    saveLib(); S.form = null; return t.id;
  }
  // The token's look on the map board (#278): from the creature type (book monsters have one), the initial only, or a
  // creature type's icon the DM picks (a renamed enemy needn't give itself away: only the icon reaches the players)
  const LOOK_NAME = { swarm: '{{plain:home.dm.foes.look.swarm}}', beast: '{{plain:home.dm.foes.look.beast}}', undead: '{{plain:home.dm.foes.look.undead}}',
    dragon: '{{plain:home.dm.foes.look.dragon}}', humanoid: '{{plain:home.dm.foes.look.humanoid}}', monstrosity: '{{plain:home.dm.foes.look.monstrosity}}',
    fiend: '{{plain:home.dm.foes.look.fiend}}', elemental: '{{plain:home.dm.foes.look.elemental}}', giant: '{{plain:home.dm.foes.look.giant}}',
    construct: '{{plain:home.dm.foes.look.construct}}', plant: '{{plain:home.dm.foes.look.plant}}', fey: '{{plain:home.dm.foes.look.fey}}',
    celestial: '{{plain:home.dm.foes.look.celestial}}', aberration: '{{plain:home.dm.foes.look.aberration}}', ooze: '{{plain:home.dm.foes.look.ooze}}' };
  // An everyday NPC (#332: a role from the book, F.keep.role): its species and age, shown as small marks on its role
  // icon (species top right, age bottom left; human and adult: no mark). Only for a role: a monster's icon has its own marks.
  const SP_NAME = { human: '{{plain:home.dm.foes.species.human}}', aasimar: '{{plain:home.dm.foes.species.aasimar}}', dragonborn: '{{plain:home.dm.foes.species.dragonborn}}',
    dwarf: '{{plain:home.dm.foes.species.dwarf}}', elf: '{{plain:home.dm.foes.species.elf}}', gnome: '{{plain:home.dm.foes.species.gnome}}', goliath: '{{plain:home.dm.foes.species.goliath}}',
    halfling: '{{plain:home.dm.foes.species.halfling}}', orc: '{{plain:home.dm.foes.species.orc}}', tiefling: '{{plain:home.dm.foes.species.tiefling}}' };
  const AGE_NAME = { adult: '{{plain:home.dm.foes.age.adult}}', young: '{{plain:home.dm.foes.age.young}}', old: '{{plain:home.dm.foes.age.old}}' };
  function whoField(F){
    if (!F.keep.role) return '';
    const sel = (id, label, names, cur) => '<label class="dmfield"><span class="small muted">' + label + '</span><select id="' + id + '">'
      + Object.keys(names).map(k => '<option value="' + k + '"' + ((cur || Object.keys(names)[0]) === k ? ' selected' : '') + '>' + esc(names[k]) + '</option>').join('') + '</select></label>';
    return '<div class="foerow2">' + sel('foesp', '{{home.dm.foes.fSpecies}}', SP_NAME, F.sp) + sel('foeage', '{{home.dm.foes.fAge}}', AGE_NAME, F.age) + '</div>'
      + '<p class="small muted foewhohelp">{{home.dm.foes.fWhoHelp}}</p>';
  }
  function lookField(F){
    const k = lookFromKind(F.keep.kind), auto = F.keep.role && k ? '{{home.dm.foes.look.autoRole}}' : bookId(F.keep) && k ? '{{home.dm.foes.look.autoBook kind=' + esc(LOOK_NAME[k]) + '}}'   // a book monster: its own icon (#289)
      : k ? '{{home.dm.foes.look.auto kind=' + esc(LOOK_NAME[k]) + '}}' : '{{home.dm.foes.look.autoNone}}';
    const opts = [['', auto], ['none', '{{home.dm.foes.look.none}}']].concat(LOOKS.map(l => [l, esc(LOOK_NAME[l])]));   // every label is HTML-safe here
    return '<label class="dmfield"><span class="small muted">{{home.dm.foes.fLook}}</span><select id="foelook">'
      + opts.map(o => '<option value="' + o[0] + '"' + (F.look === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>'
      + '<span class="small muted">{{home.dm.foes.fLookHelp}}</span></label>';
  }
  // The DM's own picture for the token (#278 job 2, server/foe_pics.go): it beats the icon above on every board where
  // a copy stands. Only for a type already saved to the account (the server checks it's yours); stored as a PNG, 512 px.
  // S.pics: type id → its picture's address (with the file token), from foe_pics (only the owner reads it); '' = none.
  function picField(F){
    const has = F.id && S.pics && S.pics[F.id], st = S.picMsg ? '<span class="small dmmsg' + (S.picBad ? ' bad' : '') + '" role="status">' + esc(S.picMsg) + '</span>' : '';
    if (!F.id) return '<div class="dmfield foepic"><span class="small muted">{{home.dm.foes.fPic}}</span><span class="small muted">{{home.dm.foes.picSaveFirst}}</span></div>';
    return '<div class="dmfield foepic" role="group" aria-labelledby="foepiclab"><span class="small muted" id="foepiclab">{{home.dm.foes.fPic}}</span><div class="row foepicrow">'
      + (has ? '<img class="foepicprev" alt="{{attr:home.dm.foes.picAlt}}" src="' + esc(S.pics[F.id]) + '">' : '')
      + (has ? '<button type="button" class="btn quiet" id="foepicdel"' + (S.picBusy ? ' disabled' : '') + '>{{home.dm.foes.picRemove}}</button>' : '')
      + '<button type="button" class="btn" id="foepicup"' + (S.picBusy ? ' disabled' : '') + '>' + (has ? '{{home.dm.foes.picChange}}' : '{{home.dm.foes.picAdd}}') + '</button></div>'
      + '<span class="small muted">{{home.dm.foes.picHelp}}</span>' + st + '</div>';
  }
  // read again when the form opens after 90 s: the addresses carry a file token, and PocketBase's run out after about
  // 3 minutes (#394: a picture opened later showed nothing)
  async function loadPics(){
    if ((S.picsLoaded && Date.now() - (S.picsAt || 0) < 90000) || !H.pb || !H.pb.authStore.isValid) return; S.picsLoaded = true; S.picsAt = Date.now();
    try {
      const list = await H.pb.collection('foe_pics').getFullList({ requestKey: null });
      const tok = list.length ? await H.pb.files.getToken({ requestKey: null }) : '';
      S.pics = {}; for (const r of list) if (r.file) S.pics[r.eid] = H.pb.files.getURL(r, r.file, { token: tok }) + '&v=' + encodeURIComponent(r.updated);
      H.repaint();
    } catch (_) { S.picsLoaded = false; }   // offline: tried again next time the form opens
  }
  async function sendPic(id, blob){
    if (S.picBusy) return; S.picBusy = true; S.picMsg = '{{plain:home.dm.foes.picSending}}'; S.picBad = false; H.repaint();
    try {
      const fd = new FormData(); fd.append('file', blob, 'token');
      const r = await H.pb.send('/api/foe-pic/' + encodeURIComponent(id), { method: 'POST', body: fd, requestKey: null });
      const tok = await H.pb.files.getToken({ requestKey: null });
      S.pics = S.pics || {}; S.pics[id] = H.pb.files.getURL({ id: r.id, collectionId: r.collectionId, collectionName: 'foe_pics' }, r.file, { token: tok }) + '&v=' + encodeURIComponent(r.updated);
      S.picMsg = '';
    } catch (e) {
      S.picBad = true; S.picMsg = e && e.status === 404 ? '{{plain:home.dm.foes.picNotSaved}}' : H.err(e);
    }
    S.picBusy = false; H.repaint();
  }
  // a picked file → the Remove background dialog (#278 job 3, web/bg-remove.js + .css) → the framing step (#694,
  // web/token-frame.js: move and zoom inside the round token) → the upload; both scripts fetched on first use. Cancel
  // in either uploads nothing. If they can't load (offline, blocked), the file goes up as it is. Shared with the NPC
  // profile (web/dm-npcs.js) as DMFoes.framedPic.
  let bgLoad = null;
  const script = src => new Promise(done => { const s = document.createElement('script'); s.src = withV(src); s.onload = () => done(true); s.onerror = () => { s.remove(); done(false); }; document.head.appendChild(s); });
  function loadBg(){
    if (window.BGRemove && window.TokenFrame) return Promise.resolve(true);
    if (bgLoad) return bgLoad;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = withV('/bg-remove.css'); document.head.appendChild(l);
    bgLoad = Promise.all([script('/bg-remove.js'), script('/token-frame.js')]).then(r => { if (r.every(Boolean)) return true; bgLoad = null; l.remove(); return false; });
    return bgLoad;
  }
  async function framedPic(file){
    if (!await loadBg()) return file;
    const cut = await window.BGRemove.dialog(file);
    return cut && window.TokenFrame.frame(cut);
  }
  async function choosePic(id, file){
    if (S.picBusy) return;
    const blob = await framedPic(file);
    if (blob) sendPic(id, blob); else H.repaint();   // Cancel: nothing sent
    const up = H.root.querySelector('#foepicup'); if (up) up.focus();   // the focus goes back where the choice started
  }
  async function dropPic(id){
    if (S.picBusy) return; S.picBusy = true; S.picMsg = ''; H.repaint();
    try { await H.pb.send('/api/foe-pic/' + encodeURIComponent(id), { method: 'DELETE', requestKey: null }); if (S.pics) delete S.pics[id]; }
    catch (e) { if (e && e.status === 404) { if (S.pics) delete S.pics[id]; } else { S.picBad = true; S.picMsg = H.err(e); } }
    S.picBusy = false; H.repaint();
  }
  function formHtml(){
    const F = S.form, n = (id, label, val, ph) => fld(id, label, val, 'type="number" inputmode="numeric" placeholder="' + ph + '"');
    return '<div class="foeform" role="group" aria-label="{{attr:home.dm.foes.formTitle}}">'
      + fld('foename', '{{home.dm.foes.fName}}', F.name, 'maxlength="60"')
      + '<div class="foerow3">' + n('foeac', '{{home.dm.foes.fAc}}', F.ac, '12') + n('foehp', '{{home.dm.foes.fHp}}', F.hp, '7') + n('foeib', '{{home.dm.foes.fInit}}', F.ib, '+2') + '</div>'
      + fld('foehpf', '{{home.dm.foes.fHpf}}', F.hpf, 'maxlength="20" placeholder="2d6"')
      + '<p class="small muted foeatkh">{{home.dm.foes.fAtks}}</p>'
      + '<p class="small muted foeatkh">{{home.dm.foes.fAtksHelp}}</p>'
      + F.atk.map((a, i) => '<div class="foeatkrow">' + fld('foean' + i, '{{home.dm.foes.fAtkName}}', a.n, 'maxlength="40"') + n('foeah' + i, '{{home.dm.foes.fAtkHit}}', a.hit, '+4') + fld('foead' + i, '{{home.dm.foes.fAtkDmg}}', a.dmg, 'maxlength="40" placeholder="1d6+2"')
        + '<label class="dmfield"><span class="small muted">{{home.dm.foes.fAtkRc}}</span><select id="foear' + i + '">' + [['', '{{home.dm.foes.rcNone}}']].concat([6, 5, 4].map(lo => [String(lo), lo === 6 ? '{{home.dm.foes.rc6}}' : '{{home.dm.foes.rc lo=' + lo + '}}']))
          .map(o => '<option value="' + o[0] + '"' + (String(a.rc) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>').join('')
      + (F.atk.length < MAX_ATK ? '<div class="row saverow"><button type="button" class="btn small" id="foeaddatk">{{home.dm.foes.addAtk}}</button></div>' : '')
      + n('foela', '{{home.dm.foes.fLa}}', F.la, '3')
      + (F.abOpen ? '<div class="foeabs" role="group" aria-label="{{attr:home.dm.foes.fAbs}}"><p class="small muted">{{home.dm.foes.fAbsHelp}}</p><div class="foeabg">'
          + ABS.map((k, i) => '<div class="foeabc"><b class="small">' + AB_SHORT[i] + '</b>'
            + '<input id="foeab' + i + '" type="number" inputmode="numeric" autocomplete="off" placeholder="10" value="' + esc(F.ab[i]) + '" aria-label="' + esc(AB_LONG[i]) + ' {{attr:home.dm.foes.fScore}}">'
            + '<input id="foesv' + i + '" type="number" inputmode="numeric" autocomplete="off" placeholder="' + esc(sgn(opt(F.ab[i], 1, 30) === null ? 0 : Math.floor((opt(F.ab[i], 1, 30) - 10) / 2))) + '" value="' + esc(F.sv[i]) + '" aria-label="' + esc(AB_LONG[i]) + ' {{attr:home.dm.foes.fSave}}"></div>').join('')
          + '</div></div>'
        : '<div class="row saverow"><button type="button" class="btn small" id="foeabopen">{{home.dm.foes.fAbsOpen}}</button></div>')
      + fld('foenotes', '{{home.dm.foes.fNotes}}', F.notes, 'maxlength="400"')
      + lookField(F)
      + whoField(F)
      + picField(F)
      + (F.err ? '<p class="small dmmsg bad" role="alert">' + esc(F.err) + '</p>' : '')
      + (S.ask === 'del' ? ask('foeaskd', '{{home.dm.foes.deleteSure name=' + esc(F.name) + '}}', 'foeaskno', 'id="foedelyes"', '{{home.dm.foes.delete}}')
        : '<div class="row saverow">' + (F.id ? '<button type="button" class="btn quiet" id="foedel">{{home.dm.foes.delete}}</button>' : '') + '<button type="button" class="btn" id="foecancel">{{home.dm.cancel}}</button>'
          + '<button type="button" class="btn primary" id="foesave">{{home.dm.foes.inscribe}} <span class="okmk" aria-hidden="true">✓</span></button></div>')
      + '</div>';
  }
  function libCard(){
    const lib = S.lib;
    return '<section class="card dmlib" id="dmlib">' + H.secH('📖', '{{home.dm.foes.libTitle}}')
      + (S.form ? formHtml()
        : (lib.length ? '<ul class="foelist">' + lib.map(t => '<li class="foetype"><div class="foetn"><b>' + lookSvg(t) + esc(t.name) + '</b><span class="small muted">{{home.dm.foes.stats ac=' + (+t.ac) + ' hp=' + (+t.hp) + '}}</span></div>'
            + '<div class="foetctl"><button type="button" class="btn small" data-foeedit="' + t.id + '">{{home.dm.foes.edit}}</button>'
            + '<span class="frmod"><button type="button" class="btn small" data-foedn="' + t.id + '" aria-label="{{attr:home.dm.foes.fewer}}">−</button><b>' + num(S.deploy[t.id], 1, MAX_DEPLOY, 1) + '</b><button type="button" class="btn small" data-foeup="' + t.id + '" aria-label="{{attr:home.dm.foes.more}}">+</button></span>'
            + '<button type="button" class="btn primary" data-foeadd="' + t.id + '">{{home.dm.foes.add}}</button></div>'
            + (S.added && S.added.id === t.id ? '<p class="small dmmsg" role="status">' + esc(S.added.msg) + '</p>' : '') + '</li>').join('') + '</ul>'
          + (lib.some(t => t.hpf) ? sw('foerollhp', S.rollHp, '{{home.dm.foes.rollHpTitle}}', '{{home.dm.foes.rollHpHelp}}') : '')
          : '<p class="muted">{{home.dm.foes.libEmpty}}</p>')
        + '<div class="row saverow"><button type="button" class="btn primary" id="foenew">{{home.dm.foes.new}}</button></div>')
      + '</section>';
  }
