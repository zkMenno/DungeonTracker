// The player's own combos on the Combos tab (#932 slice S2; spec: project doc claude/custom-combos-spec.md). Engine §9b
// cmbPicks / myCombos / cbDialog, §10 combosPanel and comboCard (My combos, Edit), §9 rollCombo, §20 cbnew / cbedit.
// On invented characters: the try-out sheet trial-brute (Torgan, Barbarian 7 / Paladin 4: Extra Attack, two attacks)
// and the fixture soulknife (a bonus-action Psychic Blade), at 390 px unless named:
// - ＋ New combo: three pickers and a name; fewer than two picks is refused; Action + Reaction only is fine; the card
//   shows the steps, the automatic name (never stored) or the player's own; Edit renames; Delete (one confirm) stores "";
// - 🎲 Roll queues the Action's weapon attacks (two with Extra Attack) and the bonus action's weapon attack (one); a spell
//   step has a 🪄 Cast button that casts it; the reaction has its own attack button and is never queued; no weapon in the
//   Action or Bonus action: no 🎲 Roll;
// - a pick the sheet lost (a sync dropped the spell or weapon): marked "not on your sheet now", no button, Roll skips it,
//   the combo stays; back on the sheet, it works again;
// - a shared (read-only) sheet shows the cards with no New, Edit or Delete;
// - worst case: 12 combos with 40-character titles and 60-character spell names fit at 320 px with no sideways scroll;
//   the 13th can't be made (New disabled, a line says delete one);
// - with Steady Aim the attack has advantage, and one damage roll holds every extra that is on (Sneak Attack, Giant's Might);
// - Edit on an automatic combo: its name, or a copy to change; Roll top right, Edit bottom right; hold and drag reorders any list;
// - ⭐ on a custom combo puts it in Favourites; a DM's gift weapon (shown to the party or not) is in no picker;
// - every sheet has the Combos tab, also one with no automatic combos; a shared one with no combos says "No combos yet".
// Screenshots: combos-custom-{320,390,1280}-{light,dark}.png and combos-custom-dialog-{light,dark}.png.
// Run: node tools/test/combos-custom.js (after node tools/build.js).
const { check, withBrowser, openSheet, still, url, OUT, fixtureSheet } = require('./lib');

const tab = p => p.evaluate(() => { closeTip('now'); showTab('combos'); }).then(() => still(p));
const click = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel); if (!b || b.disabled) return false; b.click(); return true; }, sel).then(async r => { await still(p); return r; });
// fill the open dialog: picks as "kind|name" (or "" for None), then Inscribe
const fill = (p, a, b, r, name) => p.evaluate(([a, b, r, name]) => { const box = document.querySelector('.cbmodal'); if (!box) return false;
  [['a', a], ['b', b], ['r', r]].forEach(([s, v]) => { const el = box.querySelector('select[data-s="' + s + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); });
  if (name != null) box.querySelector('#cbname').value = name; box.querySelector('[data-i="save"]').click(); return true; }, [a, b, r, name]).then(async x => { await still(p); return x; });
const cards = p => p.evaluate(() => [...document.querySelectorAll('.mycombos .combo')].map(c => ({ id: c.dataset.cb, title: c.querySelector('h3').textContent.replace(/^[☆★]\s*/, ''),
  steps: [...c.querySelectorAll('.steps li > span')].map(s => s.textContent), cast: [...c.querySelectorAll('[data-act="cast"]')].map(b => b.dataset.spell),
  hit: [...c.querySelectorAll('[data-hit]')].map(b => b.dataset.hit), roll: !!c.querySelector('[data-combo]'), edit: !!c.querySelector('[data-act="cbedit"]') })));
// stub the roll flow, so a check sees what 🎲 Roll and 🪄 Cast would start
const stub = p => p.evaluate(() => { window.__q = []; startAttack = (w, o) => { window.__q.push({ w: w.name, n: o.n, title: o.title, queue: (o.queue || []).map(x => [x.w.name, x.label, x.mode]), mode: o.mode }); };
  castSpell = n => { window.__q.push({ cast: n }); }; });

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390, 'light'); await stub(p); await tab(p);
  check('the Combos tab has My combos with ＋ New combo and a line on what it is', await p.evaluate(() => !!document.querySelector('[data-act="cbnew"]:not([disabled])') && /make your own/.test(document.querySelector('[data-panel="combos"]').textContent)));

  // ── make ──
  await click(p, '[data-act="cbnew"]');
  check('＋ New combo opens the dialog with three pickers and a name box', await p.evaluate(() => document.querySelectorAll('.cbmodal select').length === 3 && !!document.querySelector('.cbmodal #cbname')));
  await fill(p, 'w|Greataxe', '', '', '');
  check('one pick is refused with a message, the dialog stays', await p.evaluate(() => !!document.querySelector('.cbmodal') && /at least two/.test(document.querySelector('.cbmodal .cbmsg').textContent) && !Object.keys(S.cmb).length));
  await fill(p, 'w|Greataxe', 's|Divine Smite', 'w|Handaxe', '');
  let c = await cards(p);
  check('the combo is made: Action, Bonus action and Reaction steps, the automatic name', c.length === 1 && c[0].title === 'Greataxe + Divine Smite + Handaxe' && c[0].steps.length === 3 && /2 attacks with Extra Attack/.test(c[0].steps[0]), c);
  const id1 = c[0] && c[0].id;
  check('stored in S.cmb with an empty title (the automatic name is never stored) and a change time', await p.evaluate(id => /^my-[a-z0-9]{6}$/.test(id) && S.cmb[id].t === '' && S.at['cmb.' + id] > 0
    && JSON.stringify([S.cmb[id].a, S.cmb[id].b, S.cmb[id].r]) === '[["w","Greataxe"],["s","Divine Smite"],["w","Handaxe"]]', id1));
  check('the spell step has 🪄 Cast, the reaction its own attack button', c[0].cast.join() === 'Divine Smite' && c[0].hit.join() === 'Handaxe' && c[0].roll && c[0].edit, c[0]);

  // ── roll ──
  await click(p, '[data-combo="' + id1 + '"]');
  let q = await p.evaluate(() => window.__q.splice(0));
  check('🎲 Roll queues the Action\'s two Greataxe attacks (Extra Attack), normal rolls; the reaction is not queued', q.length === 1 && q[0].w === 'Greataxe' && q[0].n === 2 && q[0].mode === 'norm'
    && JSON.stringify(q[0].queue) === '[["Greataxe","Extra Attack","norm"]]' && q[0].title === 'Greataxe + Divine Smite + Handaxe', q);
  await click(p, '.mycombos [data-act="cast"]');
  q = await p.evaluate(() => window.__q.splice(0));
  check('🪄 Cast casts the spell', q.length === 1 && q[0].cast === 'Divine Smite', q);

  // ── everything that is on, in one throw (Menno, 31 Dec: "the dice should be all in one, that's the idea of a combo") ──
  {
    const act = (name, o) => Object.assign({ src:'class', name, max:null, used:0, reset:null, act:3, statUses:null, pbUses:false, pbOp:null, text:'' }, o);
    const f = fixtureSheet('rogue-fighter', d => { d.classes.forEach(k => { if (k.name === 'Fighter') k.sub = 'Rune Knight (TCoE)'; });
      d.actions = d.actions.filter(a => !/^Superiority|^Maneuver:|^Steady Aim$/.test(a.name)).concat([act('Giant’s Might', { max:3, reset:2 }), act('Steady Aim')]); d.maneuvers = []; }, 'combos-extras');
    const k = await openSheet(browser, f, 390, 'dark'); await tab(k);
    await k.evaluate(() => { const w = D.weapons.find(x => x.finesse && !x.ranged).name; S.cmb = { 'my-aimaim': { t: '', a: ['w', w], b: ['a', 'Steady Aim'], r: null, c: 1 }, 'my-giants': { t: '', a: ['w', w], b: ['a', 'Giant’s Might'], r: null, c: 2 } }; save(); paintCombos(); });
    const see = () => k.evaluate(() => { const c = document.querySelector('.combo[data-cb="my-aimaim"]'); return { dice: c.querySelector('.cbfoot .dmgthrow').textContent, steps: c.querySelector('.steps').textContent, grow: !!document.querySelector('.combo[data-cb="my-giants"] [data-act="reson"]') }; });
    let e = await see();
    check('Weapon + Steady Aim: the card shows the weapon and Sneak Attack dice', /^1d6\+3\+2d6$/.test(e.dice) && /On a hit: 1d6\+3 \+ Sneak Attack 2d6\./.test(e.steps) && e.grow, e);
    // what helps the attack stands before it (the judge, 31 Dec); a second attack or an unrelated bonus stays after it
    const order = await k.evaluate(() => { const o = S.cmb, w = o['my-aimaim'].a, tags = b => { S.cmb = { 'my-orders': { t: '', a: w, b, r: null, c: 1 } }; return myCombos()[0].steps.map(s => s[0]).join(''); }, sp = DATA.spells;
      DATA.spells = [{ name: 'Hex', level: 1, prepared: true, castTime: '1 bonus action' }, { name: 'Misty Step', level: 2, prepared: true, castTime: '1 bonus action' }];
      const r = { aim: tags(['a', 'Steady Aim']), giant: tags(['a', 'Giant’s Might']), hex: tags(['s', 'Hex']), step: tags(['s', 'Misty Step']), potion: tags(['x', 'potion']), second: tags(w) }; DATA.spells = DATA.spells.slice(1); r.gone = tags(['s', 'Hex']);
      S.cmb = o; const n = D.attacksPerAction, says = () => myCombos()[0].steps.find(s => s[0] === 'A')[1]; r.one = says(); D.attacksPerAction = 2; r.two = says(); D.attacksPerAction = n; DATA.spells = sp; return r; });
    check('Steady Aim, Giant’s Might and Hex come before the attack; Misty Step, a potion, a second weapon and a Hex that is gone after it', ['aim', 'giant', 'hex'].every(x => order[x].startsWith('BA')) && ['step', 'potion', 'second', 'gone'].every(x => order[x].startsWith('AB')), order);
    check('with Steady Aim the attack step says “with advantage”, with Extra Attack only the first', /, with advantage\.$/.test(order.one) && /\(2 attacks.*\), the first with advantage\.$/.test(order.two), order);
    await k.evaluate(() => document.querySelector('.combo[data-cb="my-giants"] [data-act="reson"]').click()); await k.waitForTimeout(400); await k.evaluate(() => closeRoll());
    e = await see();
    check('Giant’s Might switched on from its combo: its die is on the cards too', /^1d6\+3\+2d6\+1d6$/.test(e.dice) && !e.grow, e);
    const r = await k.evaluate(() => { rollCombo('my-aimaim'); rollDamage(); const c = { mode: cur.mode, rid: Object.keys(cur.dmg.rid).sort().join(), n: cur.o.n }; closeRoll(); return c; });
    check('🎲 Roll: advantage, and one damage roll with Sneak Attack and Giant’s Might in it', r.mode === 'adv' && r.rid === 'giant,sneak' && r.n === 1, r);
    // the card follows conditions and concentration, and keeps the keyboard's place
    await k.evaluate(() => condToggle('Poisoned')); let q = (await see()).dice;
    check('Poisoned: Steady Aim only cancels it, so no Sneak Attack on the card', !/2d6/.test(q) && await k.evaluate(() => myCombos()[0].mode === 'norm' && !/with advantage/.test(document.querySelector('.combo[data-cb="my-aimaim"]').textContent)), q);
    await k.evaluate(() => condToggle('Invisible'));
    check('Poisoned and Invisible cancel out: Steady Aim doesn’t make it advantage', await k.evaluate(() => myCombos()[0].mode === 'norm'));
    await k.evaluate(() => { condToggle('Poisoned'); condToggle('Invisible'); S.conc = 'Hex'; save(); paintSpells(); showTab('combos'); });
    q = (await see()); check('Hex on: its die is on the card', /Hex 1d6/.test(q.steps), q);
    q = await k.evaluate(() => { const dice = () => document.querySelector('.combo[data-cb="my-aimaim"] .steps').textContent, btn = () => document.querySelector('.combo[data-cb="my-giants"] [data-act="reson"]'), g = RES.find(r => r.toggle && /Giant/.test(r.name));
      const hex = /Hex/.test(dice()); hurt(999); save(); const down = /Hex/.test(dice()); S.hp = D.hpMax; S.active = {}; S[g.key] = g.max; save(); const spent = btn().disabled; S[g.key] = 0; save(); return { hex, down, spent, back: !btn().disabled }; });
    check('0 HP ends the concentration on the card at once; spent uses grey the button out, and a rest brings it back', q.hex && !q.down && q.spent && q.back, q);
    q = await k.evaluate(() => { const t = document.querySelector('.combo[data-cb="my-giants"] .steps .tag'); t.focus(); condToggle('Prone'); const c = document.activeElement.closest('.combo'); condToggle('Prone'); return c && c.dataset.cb; });
    check('a repaint keeps the focus on the same card', q === 'my-giants', q);
    const at = await k.evaluate(async () => { const g = document.querySelector('.combo[data-cb="my-giants"] [data-act="reson"]'); g.focus(); g.click(); await new Promise(r => setTimeout(r, 300));
      const inside = document.activeElement !== document.body; closeRoll(); const e = document.querySelector('.combo[data-cb="my-aimaim"] [data-act="cbfav"]'); e.focus(); e.click(); return { inside, fav: document.activeElement.dataset.act }; });
    check('Grow and ☆ keep the keyboard focus', at.inside && at.fav === 'cbfav', at);
    check('extras: no page errors', !k.errs.length, k.errs); await k.close2();
  }

  // ── Edit on an automatic combo: a name of your own, or a copy; any list can be reordered ──
  {
    const k = await openSheet(browser, 'trial-brute', 390, 'light'); await tab(k);
    const title = () => k.evaluate(() => document.querySelector('.combo[data-cb="auto-smite"] h3').textContent.replace(/^[☆★]\s*/, ''));
    const old = await title(); await click(k, '.combo[data-cb="auto-smite"] [data-act="cbedit"]');
    await k.evaluate(() => { document.querySelector('#cbname').value = ' Holy <i>hammer '; }); await click(k, '.cbmodal [data-i="save"]');
    check('an automatic combo takes a name of your own, as plain text, kept with the sheet’s settings', await title() === 'Holy ‹i>hammer' && await k.evaluate(() => keepPref(S.pref).cbName['auto-smite'] === 'Holy ‹i>hammer'), [old, await title()]);
    check('…and its rolls carry it', await k.evaluate(() => { rollCombo('auto-smite'); const t = cur.o.title; closeRoll(); return t === 'Holy ‹i>hammer'; }));
    await click(k, '.combo[data-cb="auto-smite"] [data-act="cbedit"]'); await k.evaluate(() => { document.querySelector('#cbname').value = ''; }); await click(k, '.cbmodal [data-i="save"]');
    check('an empty name brings the old one back', await title() === old);
    await click(k, '.combo[data-cb="auto-smite"] [data-act="cbedit"]'); await click(k, '.cbmodal [data-i="copy"]');
    check('Make my own version opens New combo with its steps', await k.evaluate(() => [...document.querySelectorAll('.cbmodal select')].map(s => s.value).join()) === 'w|Greataxe,s|Divine Smite,');
    await click(k, '.cbmodal [data-i="save"]'); check('…and saves it beside the automatic one', (await cards(k)).length === 1 && !!await title());
    const lay = await k.evaluate(() => [...document.querySelectorAll('[data-panel="combos"] .combo')].map(c => { const q = s => { const e = c.querySelector(s); return e && e.getBoundingClientRect(); }, b = c.getBoundingClientRect(), r = q('[data-combo]'), e = q('[data-act="cbedit"]'), h = q('h3');
      return (!r || (b.right - r.right < 30 && r.top < h.bottom)) && e && b.right - e.right < 30 && e.width < 120 && b.bottom - e.bottom < 30; }));
    check('on every card 🎲 Roll is top right and Edit bottom right', lay.length >= 3 && lay.every(Boolean), lay);
    // hold and drag the first automatic combo below the second
    const ids = () => k.evaluate(() => [...document.querySelectorAll('[data-gl="cb:all"] > .combo')].map(c => c.dataset.cb)), before = await ids();
    const box = await k.evaluate(() => { const l = document.querySelectorAll('[data-gl="cb:all"] > .combo'); l[0].scrollIntoView({ block: 'center' }); const a = l[0].querySelector('.steps').getBoundingClientRect(), b = l[1].getBoundingClientRect(); return { x: a.left + 60, y: a.top + 40, dy: Math.round(b.height / 2) + 40 }; });
    await k.evaluate(async ({ x, y, dy }) => { const el = document.elementFromPoint(x, y), ev = (t, yy, to) => to.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: yy, button: 0 }));
      ev('pointerdown', y, el); await new Promise(r => setTimeout(r, 500)); for (let i = 1; i <= 10; i++) { ev('pointermove', y + dy * i / 10, el); await new Promise(r => setTimeout(r, 16)); } ev('pointerup', y + dy, el); }, box); await still(k);
    const after = await ids();
    check('hold and drag moves an automatic combo, and the order is kept', after[1] === before[0] && after[0] === before[1] && await k.evaluate(() => JSON.stringify(keepPref(S.pref).gearOrd['cb:all'])) === JSON.stringify(after), { before, after });
    // a pack's own sections are lists too
    check('a pack’s own section keeps an order as well', await k.evaluate(() => { const p = PACK.panels; PACK.panels = Object.assign({}, p, { combos: () => '<div class="combos">' + combos().map(comboCard).join('') + '</div>' }); ui.gearOrd = Object.assign({}, ui.gearOrd, { 'cb:p0': ['auto-smite'] }); paintCombos();
      const box = document.querySelector('[data-gl="cb:p0"]'), ok = !!box && box.firstElementChild.dataset.cb === 'auto-smite'; PACK.panels = p; paintCombos(); return ok; }));
    check('automatic combos: no page errors', !k.errs.length, k.errs); await k.close2();
  }

  // ── Action + Reaction only, renamed ──
  await click(p, '[data-act="cbnew"]'); await fill(p, 's|Bless', '', 'w|Greataxe', '  Bless   and   guard  ');
  c = await cards(p);
  const id2 = c[1] && c[1].id;
  check('Action + Reaction only is fine; a typed name is kept, spaces tidied; no weapon in Action or Bonus: no 🎲 Roll', c.length === 2 && c[1].title === 'Bless and guard' && !c[1].roll && c[1].steps.length === 2, c[1]);
  // edit: rename to a tag-like text; it is stored safely
  await click(p, '[data-act="cbedit"][data-k="' + id2 + '"]');
  check('Edit opens the dialog with the picks and the name filled in', await p.evaluate(() => { const b = document.querySelector('.cbmodal'); return b && b.querySelector('select[data-s="a"]').value === 's|Bless' && b.querySelector('select[data-s="b"]').value === '' && b.querySelector('#cbname').value === 'Bless and guard'; }));
  await fill(p, 's|Bless', '', 'w|Greataxe', '<b>Holy</b> guard');
  check('a rename with "<" is stored as plain text (‹), and shown as text', await p.evaluate(id => S.cmb[id].t === '‹b>Holy‹/b> guard' && !document.querySelector('.mycombos h3 b'), id2));

  // ── Bonus action weapon: the soulknife's Psychic Blade (one attack) ──
  {
    const k = await openSheet(browser, fixtureSheet('soulknife'), 390, 'light'); await stub(k); await tab(k);
    const pk = await k.evaluate(() => cmbPicks().b.map(x => x.join('|')));
    await click(k, '[data-act="cbnew"]'); await fill(k, 'w|Psychic Blade', 'w|Psychic Blade (bonus action)', '', '');
    await click(k, '.mycombos [data-combo]');
    const kq = await k.evaluate(() => ({ q: window.__q.splice(0), n: D.attacksPerAction }));
    check('soulknife: the bonus-action blade is in the Bonus picker; 🎲 Roll queues the Action\'s attacks and one bonus attack', pk.includes('w|Psychic Blade (bonus action)') && kq.q.length === 1
      && kq.q[0].n === kq.n + 1 && kq.q[0].queue.slice(-1)[0][0] === 'Psychic Blade (bonus action)' && kq.q[0].queue.filter(x => x[0] === 'Psychic Blade (bonus action)').length === 1, { pk, kq });
    check('soulknife: no page errors', !k.errs.length, k.errs); await k.close2();
  }

  // ── a pick the sheet lost, and back again ──
  const lost = await p.evaluate(id => {
    const sp = DATA.spells, ws = D.weapons;
    DATA.spells = sp.filter(x => x.name !== 'Divine Smite'); D.weapons = ws.filter(w => w.name !== 'Greataxe'); paintCombos();
    const card = document.querySelector('.combo[data-cb="' + id + '"]'), r = { steps: [...card.querySelectorAll('.steps li > span')].map(s => s.textContent),
      cast: card.querySelectorAll('[data-act="cast"]').length, roll: !!card.querySelector('[data-combo]'), kept: !!S.cmb[id] };
    window.__q = []; rollCombo(id); r.q = window.__q.length;
    DATA.spells = sp; D.weapons = ws; paintCombos();
    r.back = !!document.querySelector('.combo[data-cb="' + id + '"] [data-act="cast"]') && !!document.querySelector('.combo[data-cb="' + id + '"] [data-combo]');
    return r; }, id1);
  check('a lost spell and weapon: marked "not on your sheet now", no buttons, no 🎲 Roll (nothing to roll), the combo kept', lost.steps.filter(s => /not on your sheet now/.test(s)).length === 2 && !lost.cast && !lost.roll && !lost.q && lost.kept, lost);
  check('back on the sheet, the combo works again', lost.back, lost);
  const skip = await p.evaluate(id => { const sp = DATA.spells; DATA.spells = sp.filter(x => x.name !== 'Divine Smite'); window.__q = []; rollCombo(id); DATA.spells = sp; return window.__q; }, id1);
  check('🎲 Roll skips a lost step and still rolls the rest', skip.length === 1 && skip[0].w === 'Greataxe', skip);

  // ── favourites ──
  await click(p, '.combo[data-cb="' + id1 + '"] [data-act="cbfav"]');
  check('⭐ on a custom combo puts it in Favourites', await p.evaluate(id => !!document.querySelector('.cbfavlist .combo[data-cb="' + id + '"]') && cbFavs().includes(id), id1));

  // ── DM gift items never in a picker ──
  const gift = await p.evaluate(() => { const inv = DATA.inventory, ws = D.weapons, out = [];
    for (const party of [true, false]) {
      DATA.inventory = inv.concat([{ id: 'add-gaaaaaaaaaaaaaaa', name: 'Moonlit Gift Blade', dm: true, party, equipped: true, filter: 'Weapon' }]);
      D.weapons = ws.concat([{ name: 'Moonlit Gift Blade', equipped: true, ranged: false, hit: 5, dice: '1d8', dmgMod: 3 }]);
      out.push(JSON.stringify(cmbPicks())); }
    DATA.inventory = inv; D.weapons = ws; return out; });
  check('a DM\'s gift weapon, shown to the party or not, is in no picker', gift.every(s => !/Moonlit/.test(s)), gift);

  // ── delete (one confirm) ──
  await click(p, '[data-act="cbedit"][data-k="' + id2 + '"]'); await p.evaluate(() => { document.querySelector('#cbname').value = 'Typed, not saved'; }); await click(p, '.cbmodal [data-i="del"]');
  check('Delete asks once', await p.evaluate(() => !!document.querySelector('.modal.confirm')));
  await click(p, '.modal.confirm [data-m="0"]');
  check('No keeps it and brings the dialog back, with what was typed (#1074)', await p.evaluate(id => !!S.cmb[id] && !!document.querySelector('.cbmodal') && document.querySelector('#cbname').value === 'Typed, not saved', id2));
  await click(p, '.cbmodal [data-i="del"]'); await click(p, '.modal.confirm [data-m="1"]');
  check('Yes deletes it: stored as "" (a delete that merges), gone from the tab', await p.evaluate(id => S.cmb[id] === '' && S.at['cmb.' + id] > 0 && !document.querySelector('.combo[data-cb="' + id + '"]') && keepCmb(S.cmb)[id] === '', id2));

  // ── worst case: 12 combos, long titles and names; the 13th can't be made ──
  const LONG = 'Benachrichtigungseinstellungen' + 'x'.repeat(30), T40 = 'Ü'.repeat(12) + ' ' + 'Benachrichtigungseinstellungen'.slice(0, 27);
  const worst = page => page.evaluate(([LONG, T40]) => {
    DATA.spells = DATA.spells.concat([{ name: LONG, level: 0, castTime: '1 action', prepared: true, dmg: [] }]);
    const m = {}; for (let i = 0; i < 12; i++) m['my-wc' + String(i).padStart(4, '0')] = { t: i % 2 ? T40 : '', a: ['s', LONG], b: ['s', 'Divine Smite'], r: ['w', 'Handaxe'], c: 100 + i };
    S.cmb = m; save(); paintCombos(); }, [LONG, T40]);
  await worst(p);
  check('12 combos: ＋ New combo disabled, with a line saying delete one', await p.evaluate(() => document.querySelector('[data-act="cbnew"]').disabled && /Delete one/.test(document.querySelector('#cbfull').textContent)));
  check('the 13th can\'t be made (cbDialog refuses)', await p.evaluate(() => { cbDialog(); return !document.querySelector('.cbmodal') && cmbLive(S.cmb).length === 12; }));
  for (const theme of ['light', 'dark']) for (const w of [320, 390, 1280]) {
    const v = await openSheet(browser, 'trial-brute', w, theme); await tab(v); await worst(v); await still(v);
    const r = await v.evaluate(() => ({ n: document.querySelectorAll('.mycombos .combo').length, side: document.documentElement.scrollWidth > innerWidth + 1,
      over: [...document.querySelectorAll('.mycombos .combo')].some(c => c.scrollWidth > c.clientWidth + 1) }));
    check(w + ' px ' + theme + ': the 12 cards fit, no sideways scroll', !r.side && !r.over, r);
    await v.evaluate(() => { const s = document.querySelector('.mycombos'); (s.previousElementSibling || s).scrollIntoView(); }); await still(v);
    await v.screenshot({ path: OUT + '/combos-custom-' + w + '-' + theme + '.png' });
    if (w === 390) { await v.evaluate(id => cbDialog(id), 'my-wc0001'); await still(v); await v.screenshot({ path: OUT + '/combos-custom-dialog-' + theme + '.png' });
      check('dialog ' + theme + ': the long name and picks fit (no sideways scroll in the box)', await v.evaluate(() => { const b = document.querySelector('.cbbox'); return b && b.scrollWidth <= b.clientWidth + 1; })); }
    check(w + ' px ' + theme + ': no page errors', !v.errs.length, v.errs); await v.close2();
  }
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── a shared sheet: cards, no New, Edit or Delete ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message));
    await v.goto(url(require('path').join(require('./lib').DIST, 'trial-brute.html'))); await v.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
    const r = await v.evaluate(() => { S.cmb = { 'my-view01': { t: 'Owner combo', a: ['w', 'Greataxe'], b: null, r: ['w', 'Handaxe'], c: 5 } }; showTab('combos'); paintCombos();
      const r = { view: VIEW, cards: document.querySelectorAll('.mycombos .combo').length, nw: !!document.querySelector('[data-act="cbnew"]'), edit: !!document.querySelector('[data-act="cbedit"]') };
      cbDialog(); cbDialog('my-view01'); r.dlg = !!document.querySelector('.cbmodal'); return r; });
    check('shared sheet: the owner\'s combo shows, with no New, Edit or dialog', r.view && r.cards === 1 && !r.nw && !r.edit && !r.dlg, r);
    const none = await v.evaluate(() => { S.cmb = {}; paintCombos(); return !document.querySelector('[data-panel="combos"]').textContent.includes('make your own'); });
    check('shared sheet with no own combos: no My combos section', none);
    const empty = await v.evaluate(() => { AUTO_COMBOS = []; paintCombos(); return document.querySelector('[data-panel="combos"]').textContent.trim(); });
    check('shared sheet with no combos at all: one "No combos yet" line, not an empty tab (review nit)', empty === 'No combos yet.', empty);
    check('shared sheet: no page errors', !v.errs.length, v.errs); await ctx.close();
  }
});
