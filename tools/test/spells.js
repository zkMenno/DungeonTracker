// Spells tab: pick what you're concentrating on without casting, CON save button, no concentration while raging,
// spell tag icons explain themselves (tap on phones, hover on desktop), only useful spell filters, combo favourites.
// Run: node tools/test/spells.js (after node tools/build.js), or as part of bash tools/test.sh sheets. Uses the built
// test sheets (the web app's sheet) through lib.js; prints PASS/FAIL per check and exits non-zero on a failure.
// All on Dagny Stoutreed, at phone and desktop width. Then the tracker buttons that move uses between trackers on the
// class fixtures: Flexible Casting both ways, Sorcerous Restoration, Arcane Recovery's slot picker and budget,
// Magical Cunning, Mystic Arcanum, and the 2014 Ki Points / Divine Sense / half hit dice.
const { check, withBrowser, openSheet, shot } = require('./lib');
withBrowser(async browser => {
  for (const width of [390, 1400]) {
    const p = await openSheet(browser, 'stoutreed', width), at = '@'+width+' ';
    await p.evaluate(() => document.querySelector('[data-tab="spells"]').click()); await p.waitForTimeout(300);
    // Concentration: folded away when not concentrating; pick, change and end without spending a slot; a CON save
    // button while concentrating; no picking while raging.
    await shot(p, 'conc-off-'+width);
    check(at+'not concentrating: list folded away', await p.evaluate(() => !document.querySelector('.concopt')));
    { const h = await p.evaluate(() => { const k = document.querySelector('.concopen').getBoundingClientRect(); return { box: !!document.querySelector('.concbox'), btn: Math.round(k.height), help: /Holding one/.test(document.querySelector('.panel.on').innerText) }; });
      check(at+'… and that is a 44 px button in the title line, no box, its help only in the open list (#1216)', !h.box && h.btn >= 44 && !h.help, h); }
    const btn = () => p.evaluate(() => { const r = document.querySelector('.concopen').getBoundingClientRect(); return [Math.round(r.top + scrollY), Math.round(r.right)]; }), b0 = await btn();
    await p.click('[data-act="concopen"]'); await p.waitForFunction(() => { const b = document.querySelector('.concopen'); return b.matches('.open:not(.pressing)') && getComputedStyle(b).transform === 'none'; });   // (the press has sprung back)
    const b1 = await btn();
    check(at+'the open list says how it works, and its button stays under the finger', b0.every((v, i) => Math.abs(v - b1[i]) <= 2) && await p.evaluate(() => /Holding one/.test(document.querySelector('.concbox').innerText)), { b0, b1 });
    await p.click('.concopt[data-k="Bless"]'); await p.waitForTimeout(300);
    check(at+'pick Bless as concentration (no slot spent)', await p.evaluate(() => S.conc === 'Bless' && S.sl1 === 2 && !!document.querySelector('.spell.concon')));
    check(at+'CON save button while concentrating', await p.evaluate(() => !!document.querySelector('.concbox [data-save="con"]')));
    await p.click('[data-act="concopen"]'); await p.waitForTimeout(200);
    await p.click('.concopt[data-k="Entangle"]'); await p.waitForTimeout(300);
    await shot(p, 'conc-on-'+width);
    check(at+'Change → Entangle', await p.evaluate(() => S.conc === 'Entangle'));
    await p.click('.concbox [data-act="concend"]'); await p.waitForTimeout(300);
    check(at+'End ends it', await p.evaluate(() => S.conc === null));
    await p.evaluate(() => { S.active = {rage: true}; save(); paintSpells(); });
    check(at+'no picking while raging', await p.evaluate(() => !document.querySelector('[data-act="concopen"]') && /no concentration/.test(document.querySelector('.concbox').innerText)));
    await p.evaluate(() => { S.active = {}; save(); paintSpells(); });
    // Spell tag icons: hover opens and closes the tooltip on desktop, a tap opens it on a phone.
    if (width === 1400) {
      await p.hover('.spell .chip.ic[data-term="Concentration"]'); await p.waitForTimeout(600);
      check(at+'hovering 🧠 opens its tooltip', await p.evaluate(() => /Concentration/.test((document.querySelector('#bubble')||{}).innerText||'')));
      await p.mouse.move(5, 5); await p.waitForTimeout(400);
      check(at+'…and moving away closes it', await p.evaluate(() => !document.querySelector('#bubble')));
    } else {
      await p.click('.spell .ctag[data-term="Bonus action"]'); await p.waitForTimeout(400);
      check(at+'tapping the ⚡ Bonus action tag opens its tooltip', await p.evaluate(() => /Bonus action/.test((document.querySelector('#bubble')||{}).innerText||'')));
    }
    // Spell filters: only the ones at least one prepared spell matches.
    check(at+'only filters the spells can match (no 🎯 Attack on Dagny Stoutreed)', await p.evaluate(() => { const ks = [...document.querySelectorAll('[data-act="spf"]')].map(c => c.dataset.f);
      return !ks.includes('atk') && !ks.includes('react') && ks.includes('save') && ks.every(k => k === 'all' || DATA.spells.some(x => x.prepared && spellFlags(x).split(' ').includes(k))); }));
    // Combos: starring one adds Favourites on top and an "All combos" heading over the rest
    await p.evaluate(() => document.querySelector('[data-tab="combos"]').click()); await p.waitForTimeout(200);
    await p.click('[data-act="cbfav"][data-k="auto-rage"]'); await p.waitForTimeout(300);
    check(at+'combos: Favourites and All combos headings', await p.evaluate(() => { const h = [...document.querySelectorAll('[data-panel="combos"] .sechead h2')].map(x => x.textContent); return h.some(t => /Favourites/.test(t)) && h.some(t => /All combos/.test(t)); }));
    await p.click('.cbfavlist [data-act="cbfav"][data-k="auto-rage"]'); await p.waitForTimeout(300);
    // (#932: My combos always has its heading now, with All combos under it; no Favourites heading once unstarred)
    check(at+'combos: no Favourites heading with no favourites', await p.evaluate(() => { const h = [...document.querySelectorAll('[data-panel="combos"] .sechead h2')].map(x => x.textContent); return !h.some(t => /Favourites/.test(t)) && h.some(t => /My combos/.test(t)) && !document.querySelector('.cbfavlist'); }));
    check(at+'no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Tracker buttons that move uses (src/classes.js: gain, make, choices, recover), on the class fixtures ──────
  // Each at phone and desktop width. The buttons are found by their label, the way a player sees them.
  for (const width of [390, 1400]) {
    const at = '@'+width+' ';
    // the index of a resource's button whose label matches re, then a click on it
    const press = (p, key, re) => p.evaluate(([k, src]) => { const r = resBy(k), i = r.buttons.findIndex(b => new RegExp(src).test(b.label));
      const b = document.querySelector('#res [data-act="resbtn"][data-k="'+k+'"][data-i="'+i+'"]'); if (!b || b.disabled) return false; b.click(); return true; }, [key, re]);
    const sheetBtn = (p, re) => p.evaluate(src => { const b = [...document.querySelectorAll('#dock button')].find(x => new RegExp(src).test(x.textContent)); if (!b || b.disabled) return false; b.click(); return true; }, re);
    const sheetBtnOff = (p, re) => p.evaluate(src => { const b = [...document.querySelectorAll('#dock button')].find(x => new RegExp(src).test(x.textContent)); return !!b && b.disabled; }, re);
    const closeSheet = async p => { await p.evaluate(() => closeRoll()); await p.waitForTimeout(400); };

    // Druid / Sorcerer: Flexible Casting both ways, Sorcerous Restoration, Wild Shape with Wild Companion
    let p = await openSheet(browser, 'druid-sorc', width);
    const sp = 'x_font-of-magic-sorcery-points';
    check(at+'Druid/Sorc: Sorcery Points are a pool', await p.evaluate(k => !!document.querySelector('#res [data-pool="'+k+'"]'), sp));
    check(at+'Druid/Sorc: Wild Shape has its beast-form switch and Wild Companion', await p.evaluate(() => !!document.querySelector('#res [data-act="reson"][data-k="wild"]') && !!document.querySelector('#res [data-act="resbtn"][data-k="wild"]')));
    const s0 = await p.evaluate(k => ({ sp: S[k], sl1: S.sl1, sl2: S.sl2 }), sp);
    check(at+'Create slot opens its choices', await press(p, sp, 'Create slot')); await p.waitForTimeout(400);
    check(at+'…a 4th-level slot (6 points) is greyed out with 4 points left', await sheetBtnOff(p, '^4th-level slot'));
    check(at+'…the 2nd-level slot (3 points)', await sheetBtn(p, '^2nd-level slot')); await p.waitForTimeout(300);
    let s1 = await p.evaluate(k => ({ sp: S[k], sl2: S.sl2 }), sp);
    check(at+'…spends 3 points and refills one 2nd-level slot', s1.sp === s0.sp + 3 && s1.sl2 === s0.sl2 - 1, { s0, s1 });
    await shot(p, 'flexible-casting-'+width); await closeSheet(p);
    check(at+'Slot → points opens its choices', await press(p, sp, 'Slot → points')); await p.waitForTimeout(400);
    check(at+'…a 1st-level slot', await sheetBtn(p, '^1st-level slot')); await p.waitForTimeout(300);
    const s2 = await p.evaluate(k => ({ sp: S[k], sl1: S.sl1 }), sp);
    check(at+'…spends the slot for 1 point back (round trip)', s2.sl1 === s0.sl1 + 1 && s2.sp === s1.sp - 1, { s0, s1, s2 });
    await closeSheet(p);
    await p.evaluate(k => { S[k] = 6; save(); paintRes(); }, sp);
    check(at+'Sorcerous Restoration', await press(p, 'x_sorcerous-restoration', 'Regain points')); await p.waitForTimeout(300);
    check(at+'…half the Sorcerer level (3) back, one use spent', await p.evaluate(k => S[k] === 3 && S['x_sorcerous-restoration'] === 1, sp));
    check(at+'…and then it is greyed out', await p.evaluate(() => document.querySelector('#res [data-act="resbtn"][data-k="x_sorcerous-restoration"]').disabled));
    await closeSheet(p);
    check(at+'Druid/Sorc: no page errors', !p.errs.length, p.errs); await p.close2();

    // Cleric / Wizard: Arcane Recovery's budget (Wizard 5: 3 slot levels, nothing above 5th), Channel Divinity buttons
    p = await openSheet(browser, 'cleric-wizard', width);
    check(at+'Cleric/Wizard: Turn Undead, Divine Spark and the domain’s Preserve Life', await p.evaluate(() => resBy('ccd').buttons.map(b => b.title).join() === 'Turn Undead,Divine Spark,Preserve Life'));
    await p.evaluate(() => { S.sl1 = 3; S.sl2 = 2; S.sl3 = 1; S.sl6 = 1; save(); paintRes(); });
    check(at+'Arcane Recovery opens the slot picker', await press(p, 'arcrec', 'Recover slots')); await p.waitForTimeout(400);
    check(at+'…no 6th-level row', await p.evaluate(() => !document.querySelector('#dock [data-act="recadj"][data-l="sl6"]')));
    await p.click('#dock [data-act="recadj"][data-l="sl3"][data-d="1"]'); await p.waitForTimeout(200);
    check(at+'…3 of 3 slot levels picked: no more + on 1st or 2nd', await p.evaluate(() => /3 of 3/.test(document.querySelector('#dock .recpick').innerText)
      && document.querySelector('#dock [data-act="recadj"][data-l="sl1"][data-d="1"]').disabled && document.querySelector('#dock [data-act="recadj"][data-l="sl2"][data-d="1"]').disabled));
    await p.click('#dock [data-act="recadj"][data-l="sl3"][data-d="-1"]'); await p.waitForTimeout(200);
    await p.click('#dock [data-act="recadj"][data-l="sl1"][data-d="1"]'); await p.waitForTimeout(200);
    await p.click('#dock [data-act="recadj"][data-l="sl2"][data-d="1"]'); await p.waitForTimeout(200);
    await shot(p, 'arcane-recovery-'+width);
    await p.click('#dock [data-act="recdo"]'); await p.waitForTimeout(400);
    check(at+'…Recover gives back one 1st and one 2nd and spends the use', await p.evaluate(() => S.sl1 === 2 && S.sl2 === 1 && S.sl3 === 1 && S.sl6 === 1 && S.arcrec === 1), await p.evaluate(() => [S.sl1, S.sl2, S.sl3, S.arcrec]));
    check(at+'…then it is greyed out until a long rest', await p.evaluate(() => document.querySelector('#res [data-act="resbtn"][data-k="arcrec"]').disabled));
    await closeSheet(p);
    check(at+'Cleric/Wizard: no page errors', !p.errs.length, p.errs); await p.close2();

    // Warlock 13: Magical Cunning (half of 3 pact slots, rounded up), Mystic Arcanum as a free cast
    p = await openSheet(browser, 'warlock-high', width);
    check(at+'Warlock 13: Circle of Death is a once-a-day Mystic Arcanum cast', await p.evaluate(() => { const r = RES.find(x => x.freeOf === 'Circle of Death'); return !!r && r.max === 1 && r.short === 0; }));
    await p.evaluate(() => { S.pact = 3; save(); paintRes(); });
    check(at+'Magical Cunning', await press(p, 'x_magical-cunning', 'Regain slots')); await p.waitForTimeout(300);
    check(at+'…2 pact slots back, the use spent', await p.evaluate(() => S.pact === 1 && S['x_magical-cunning'] === 1), await p.evaluate(() => [S.pact, S['x_magical-cunning']]));
    await closeSheet(p);
    check(at+'Warlock 13: no page errors', !p.errs.length, p.errs); await p.close2();

    // 2014 rules: Ki Points, Divine Sense as its own counter (1 + CHA), the long rest screen says half the hit dice
    p = await openSheet(browser, 'legacy-2014', width);
    check(at+'2014: Ki Points, with the 2014 Patient Defense', await p.evaluate(() => resBy('focus').name === 'Ki Points' && /Dodge action/.test(resBy('focus').buttons[1].note)));
    check(at+'2014: Divine Sense is its own counter, 2 uses', await p.evaluate(() => { const r = resBy('x_divine-sense'); return !!r && r.max === 2 && !resBy('cd').terms.includes('Divine Sense'); }));
    await p.evaluate(() => { D.hitDice.forEach(h => { S.hd[h.cls] = h.total; }); save(); openRest('long'); }); await p.waitForTimeout(500);
    check(at+'2014: the long rest screen says 6 hit dice back (half of 12)', await p.evaluate(() => /6 back/.test(document.querySelector('#restbox').innerText)));
    check(at+'2014: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // #198 item 17: the Cast button is the row's own right column on every spell (a stray </div> in a comment once put
  // it, and the next rows, inside the details text), never under the text, at 390 px and on a laptop
  for (const width of [390, 1280]) {
    const p = await openSheet(browser, 'stoutreed', width), at = '@'+width+' ';
    await p.evaluate(() => { ui.tab = 'spells'; render(); });
    const r = await p.evaluate(() => [...document.querySelectorAll('.splist .spell')].map(sp => { const b = sp.querySelector(':scope > .spbtn'), t = [...sp.children].filter(c => c !== b && !c.matches('details.use'));   // (the details' line runs under the button, the whole row wide, as in Gear: #1240)
      const u = sp.querySelector(':scope > details.use');
      const br = b && b.getBoundingClientRect(), right = Math.max(...t.map(c => c.getBoundingClientRect().right));
      return { ok: !!b && !sp.querySelector('.spm .spbtn, .spm .spell') && right <= br.left + 1 && !!u && u.getBoundingClientRect().top >= br.bottom - 1, gap: br ? Math.round(sp.getBoundingClientRect().right - br.right) : -1, top: br ? Math.round(br.top - sp.getBoundingClientRect().top) : -1 }; }));
    check(at+'every Cast button sits in the row\'s right column, beside the details', r.length > 3 && r.every(x => x.ok), r.filter(x => !x.ok).slice(0, 3));
    check(at+'…at the same spot on every row (right edge and top)', new Set(r.map(x => x.gap)).size === 1 && r.every(x => x.top <= 14), [...new Set(r.map(x => x.gap + '/' + x.top))]);
    // the fold (Menno, 30 Dec, #1240): 📍 Place on map waits inside; it opens also where the line fits, and stays open
    await p.close2(); }
  for (const width of [320, 390, 1280]) {
    const p = await openSheet(browser, 'trial-mage', width), at = '@'+width+' ';
    await p.evaluate(() => { ui.tab = 'spells'; window.boardTable = () => ({ id: 'aaaaaaaaaaaaaaa' }); render(); spellAreas(); });
    await p.waitForFunction(() => document.querySelector('.spell [data-act="boardplace"]'));
    const f = 'details.use.more', in1 = () => p.evaluate(x => { const d = document.querySelector('.spell ' + x), b = d.querySelector('[data-act="boardplace"]').getBoundingClientRect(), c = d.parentElement.querySelector(':scope > .spbtn').getBoundingClientRect(); return { open: d.open, h: Math.round(b.height), edge: Math.round(c.right - b.right) }; }, f);
    check(at+'Place on map is in the shut fold', !(await in1()).open && !(await p.isVisible('.spell '+f+' [data-act="boardplace"]')));
    await p.click('.spell '+f+' > summary'); await p.waitForTimeout(100);
    check(at+'…a tap opens it: 44 px high, at Cast\'s right edge', await p.isVisible('.spell '+f+' [data-act="boardplace"]') && (await in1()).h >= 44 && Math.abs((await in1()).edge) <= 1, await in1());
    await p.evaluate(() => paintSpells(true)); check(at+'…and it stays open when the list is drawn again', (await in1()).open);
    // only with a map on the table (#1240 part 2), also after picking another of two tables
    const tb = (id, map) => ({ id: id.repeat(15), map, name: id }), has = () => p.evaluate(() => !!document.querySelector('.spell [data-act="boardplace"]'));
    await p.evaluate(([a, b]) => { window.boardTable = () => SR.table; window.srListen = () => {}; SR.tables = [a, b]; SR.table = a; mapPaint(); }, [tb('a', true), tb('b', false)]);
    const h0 = await has(); await p.evaluate(() => srSetTable('b'.repeat(15))); const h1 = await has(); await p.evaluate(() => srSetTable('a'.repeat(15)));
    check(at+'Place on map follows the table: with a map yes, without no, back again yes', h0 && !h1 && await has(), [h0, h1, await has()]);
    check(at+'the dividers show against the card (2 to 1 or more)', await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d'), px = (...cs) => { cs.forEach(x => { c.fillStyle = x; c.fillRect(0, 0, 1, 1); }); return [...c.getImageData(0, 0, 1, 1).data]; };
      const L = v => { const g = x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; return .2126 * g(v[0]) + .7152 * g(v[1]) + .0722 * g(v[2]); };
      const sf = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(), l = getComputedStyle(document.querySelectorAll('.splist .spell:not(.fav)')[1]).borderTopColor, a = L(px(sf)), b = L(px(sf, l)); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 2; }));
    // the dice and their type stay on one line; a choice of types may wrap (the judge, 31 Dec)
    const type = await p.evaluate(() => [...document.querySelectorAll('.splist .spr .spdt')].filter(e => e.offsetParent).map(e => [e.textContent, e.getClientRects().length]));
    check('a spell’s damage type never stands alone on a line', type.length > 2 && type.every(x => x[1] === 1), type);
    await p.close2();
  }
  { // 320 px with 200 % text: a long damage type wraps, it isn't cut (review of #1291)
    const p = await openSheet(browser, 'sorc-warlock-bard', 320); const c = await p.context().newCDPSession(p); await c.send('Page.enable');
    await c.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } }); await p.evaluate(() => showTab('spells')); await p.waitForTimeout(400);
    const cut = await p.evaluate(() => [...document.querySelectorAll('.splist .spr .spdt')].filter(e => e.offsetParent && e.getBoundingClientRect().right > e.closest('.spell').getBoundingClientRect().right + 1).map(e => e.textContent));
    check('320 px, 200 % text: no damage type is cut', !cut.length, cut); await p.close2();
  }
});
