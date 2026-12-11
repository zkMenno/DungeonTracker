// ── DM enemies: the taps (part of web/dm-foes.js, see its header; joined by tools/build.js) ───────────────────────
// One listener per kind of event for both cards (they are redrawn, so nothing is bound to them). A tap acts and redraws,
// then puts the focus back where the next tap or key press expects it.
  // ── Taps ───────────────────────────────────────────────────────────────────────────────
  // Escape (dm.js asks, #107): closes the innermost thing open here (a question, then the open
  // row) and puts the focus back on the button that opened it; false when nothing here was open
  let escapeKey = () => false;
  function bind(box){
    const amt = () => { const el = box.querySelector('#foeamt'); return el ? num(String(el.value).replace(/\D/g, ''), 0, 9999, 0) : 0; };
    const focus = sel => { const el = box.querySelector(sel); if (el) el.focus(); };
    escapeKey = () => {
      ensure();
      if (S.ask) { const a = S.ask; S.ask = ''; H.repaint(); focus(a === 'clear' ? '#foeclear' : a === 'del' ? '#foedel' : '[data-foeremove="' + a + '"]'); return true; }
      if (S.open) { const id = S.open; S.open = ''; S.amt = ''; H.repaint(); focus('[data-foe="' + id + '"]'); return true; }
      return false;
    };
    const redrawRes = () => { const el = box.querySelector('#foebres'); if (el && S.book.data[S.book.ed]) el.innerHTML = bookRows(); };
    box.addEventListener('input', e => {
      if (e.target.id === 'foeamt') S.amt = e.target.value;
      if (e.target.id === 'foebq') { S.book.q = txt(e.target.value, 40); S.book.shown = 40; S.book.msg = ''; redrawRes(); }
      if (e.target.id === 'foegsdc') S.gs.dc = String(e.target.value).slice(0, 3);
    });
    // the token picture's file (#278 job 2): the chosen file goes up for the type whose form was open when the file was
    // asked for. One file field for the page, outside the card: the card is redrawn while the file chooser is open (the
    // fight's sync, the pictures loading), and a redrawn field dropped the pick without a word (#441).
    const picIn = document.createElement('input'); let pickFor = '';
    picIn.type = 'file'; picIn.id = 'foepicfile'; picIn.accept = 'image/png,image/jpeg,image/webp'; picIn.hidden = true; document.body.appendChild(picIn);
    picIn.addEventListener('change', () => { const f = picIn.files && picIn.files[0], id = pickFor || (S.form && S.form.id); picIn.value = ''; pickFor = '';
      if (f && id) choosePic(id, f); });
    box.addEventListener('change', e => { if (e.target.id === 'foegsab') { S.gs.ab = ABS.includes(e.target.value) ? e.target.value : 'dex'; return; } if (e.target.id === 'foebcr') { S.book.cr = BANDS[e.target.value] ? e.target.value : ''; S.book.shown = 40; S.book.msg = ''; H.repaint(); focus('#foebcr'); }
      if (e.target.id === 'foebsz') { S.book.sz = SIZES.includes(e.target.value) ? e.target.value : ''; S.book.shown = 40; S.book.msg = ''; H.repaint(); focus('#foebsz'); } });
    // a painted token that didn't load (#537): its rows draw the icon instead (errors don't bubble: caught on the way down)
    box.addEventListener('error', e => { const im = e.target; if (!im || !im.classList || !im.classList.contains('foeart')) return; im.hidden = true; artBad.add(im.dataset.art); artRedraw(); }, true);
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'foeamt') { e.preventDefault(); const c = copyOf(S.open); if (c && amt()) { setHp(c, -amt()); S.amt = ''; H.repaint(); } } });
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled || !(b.closest('#dmfoes') || b.id === 'foeinit')) return;   // (Roll initiative sits in dm.js's turn order, #868)
      ensure(); const d = b.dataset;
      if (S.form && b.closest('#dmlib')) readForm(box);
      // the row's button keeps the focus (Enter opened it and the next Tab goes into it; #107)
      if (d.foegrp) { S.grp[d.foegrp] = !S.grp[d.foegrp]; if (!S.grp[d.foegrp] && S.open && (copyOf(S.open) || {}).t === d.foegrp) { S.open = ''; S.amt = ''; } H.repaint(); return focus('[data-foegrp="' + d.foegrp + '"]'); }
      if (d.foe) { S.open = S.open === d.foe ? '' : d.foe; S.amt = ''; S.ask = ''; H.repaint(); return focus('[data-foe="' + d.foe + '"]'); }
      if (d.foehurt || d.foeheal) { const c = copyOf(d.foehurt || d.foeheal), a = amt(); if (!c || !a) return; S.amt = ''; return setHp(c, d.foehurt ? -a : a); }
      if (d.foeatk) { const [id, i] = d.foeatk.split(':'), c = copyOf(id); if (c) attack(c, +i); return; }
      if (d.foedmg) { const c = copyOf(d.foedmg); if (c) damage(c); return; }
      if (d.foerch) { const c = copyOf(d.foerch); if (c) recharge(c); return; }
      if (d.foeleg || d.foelegr) { const c = copyOf(d.foeleg || d.foelegr), ty = c && S.fight.types[c.t]; if (!ty) return;
        c.lu = d.foeleg ? Math.min(ty.la, c.lu + 1) : 0; saveFight(); H.repaint(); return focus('[data-' + (d.foeleg ? 'foeleg' : 'foelegr') + '="' + c.id + '"]:not([disabled]), [data-foeleg="' + c.id + '"]'); }
      if (d.foecond) { S.cond = S.cond === d.foecond ? '' : d.foecond; H.repaint(); return focus('[data-foecond="' + d.foecond + '"]'); }
      if (d.foehb) { const c = copyOf(d.foehb); if (c) { toggleHb(c); focus('[data-foehb="' + c.id + '"]'); } return; }
      if (d.foevis) { const c = copyOf(d.foevis); if (c) { setVis(c, d.v); focus('[data-foevis="' + c.id + '"][data-v="' + d.v + '"]'); } return; }
      if (d.foect) { const c = copyOf(d.foect); if (c) { toggleCond(c, d.n); focus('[data-foect="' + c.id + '"][data-n="' + d.n + '"]'); } return; }
      if (d.foegp) { S.gs.pick[d.foegp] = !S.gs.pick[d.foegp]; H.repaint(); return focus('[data-foegp="' + d.foegp + '"]'); }
      if (d.foemode) { const m = S.mode[d.foemode] || ''; S.mode[d.foemode] = m === '' ? 'adv' : m === 'adv' ? 'dis' : ''; return H.repaint(); }
      if (d.foeremove) { if (S.busy) return; S.ask = d.foeremove; H.repaint(); return focus('#foeaskno'); }
      if (d.foeaskyes) return removeCopy(d.foeaskyes);
      if (d.foeedit) { const t = S.lib.find(x => x.id === d.foeedit); if (t) { S.form = formFrom(t); S.ask = ''; S.picMsg = ''; H.repaint(); focus('#foename'); loadPics(); } return; }
      if (d.foedn || d.foeup) { const id = d.foedn || d.foeup; S.deploy[id] = num((S.deploy[id] || 1) + (d.foeup ? 1 : -1), 1, MAX_DEPLOY, 1); return H.repaint(); }
      if (d.foeadd) { deployTypes(d.foeadd); return H.repaint(); }
      if (d.foestat) { S.stat = S.stat === d.foestat ? '' : d.foestat; return H.repaint(); }
      if (d.foeed) { S.book.ed = d.foeed === '2014' ? '2014' : '2024'; S.book.shown = 40; S.book.msg = ''; H.repaint(); loadBook(S.book.ed); return focus('[data-foeed="' + S.book.ed + '"]'); }
      if (d.foety !== undefined) { S.book.ty = LOOKS.includes(d.foety) ? d.foety : ''; S.book.shown = 40; S.book.msg = ''; H.repaint(); return focus('[data-foety="' + S.book.ty + '"]'); }
      if (d.foebn) { S.book.n = num(S.book.n + (+d.foebn > 0 ? 1 : -1), 1, MAX_DEPLOY, 1); S.book.msg = ''; H.repaint(); return focus('[data-foebn="' + d.foebn + '"]'); }
      if (d.foebadd || d.foebsave) { S.book.msg = ''; fromBook(d.foebadd || d.foebsave, !!d.foebadd); H.repaint(); if (d.foebadd) H.order(); return focus('[data-' + (d.foebadd ? 'foebadd' : 'foebsave') + '="' + (d.foebadd || d.foebsave) + '"]'); }
      switch (b.id) {
        case 'foehid': S.hid = !S.hid; savePrefs(); H.repaint(); return focus('#foehid');
        case 'foeeach': S.each = !S.each; savePrefs(); H.repaint(); return focus('#foeeach');
        case 'foerollhp': S.rollHp = !S.rollHp; savePrefs(); H.repaint(); return focus('#foerollhp');
        case 'foehb': if (S.fight.hb) delete S.fight.hb; else S.fight.hb = true; saveFight(); H.repaint(); H.order(); return focus('#foehb');
        case 'foelair': S.fight.lair = !S.fight.lair; saveFight(); H.repaint(); H.order(); return focus('#foelair');
        // the group save opens with every copy that is still up picked
        case 'foegs': S.gs.open = true; S.gs.err = ''; S.gs.pick = {}; S.fight.copies.filter(alive).forEach(c => { S.gs.pick[c.id] = true; }); H.repaint(); return focus('#foegsdc');
        case 'foegsclose': S.gs.open = false; S.gs.err = ''; H.repaint(); return focus('#foegs');
        case 'foegsgo': return groupSave();
        case 'foeabopen': S.form.abOpen = true; H.repaint(); return focus('#foeab0');
        case 'foeinit': return rollInitiative();
        // #868: Add enemies, at the top of the fight: the Monster book's search, scrolled to (no smooth scroll: DESIGN.md)
        case 'foeaddmore': { const q = box.querySelector('#foebq'); if (q) { q.scrollIntoView({ block: 'center' }); q.focus({ preventScroll: true }); } return; }
        case 'foeclear': if (S.busy) return; S.ask = 'clear'; H.repaint(); return focus('#foeaskno');
        case 'foeclearyes': S.fight = cleanFight(null); S.open = ''; S.ask = ''; S.last = {}; S.info = ''; S.gs = { open: false, pick: {}, ab: S.gs.ab, dc: S.gs.dc, res: {}, err: '' }; saveFight(); H.repaint(); return H.order();
        case 'foeaskno': S.ask = ''; return H.repaint();
        case 'foebmore': S.book.shown += 40; return H.repaint();
        case 'foenew': S.form = blank(); H.repaint(); return focus('#foename');
        case 'foeaddatk': S.form.atk.push(noAtk()); H.repaint(); return focus('#foean' + (S.form.atk.length - 1));
        case 'foepicup': pickFor = (S.form && S.form.id) || ''; picIn.click(); return;
        case 'foepicdel': if (S.form && S.form.id) dropPic(S.form.id); return;
        case 'foecancel': S.form = null; S.ask = ''; return H.repaint();
        case 'foesave': saveForm(); return H.repaint();
        case 'foedel': S.ask = 'del'; H.repaint(); return focus('#foeaskno');
        case 'foedelyes': S.lib = S.lib.filter(t => t.id !== S.form.id); saveLib(); S.form = null; S.ask = ''; return H.repaint();
      }
    });
  }
