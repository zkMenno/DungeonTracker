// Sheet text on the Combat, Stats, Combos, Gear and Traits panels is always shown as text (#138, security audit Nov
// 2026): every HTML builder in src/engine/09-combos.js, 10-panels.js and 11-gear-and-traits.js puts what came from D&D
// Beyond or the player through esc() (or textContent). tools/test/escape-text.js poisons every name and text; this
// test adds the fields it leaves alone because they look like numbers or codes, which a stored sheet can still hold
// as any text: a custom action's save DC (on its Combat card and its roll card), a feature's level (Traits), an
// item's use count (Gear), a class's hit die and level (the hit dice, the level lines; found by the review). Plus names, item text, a custom action's name and text, a feature's text, a species trait,
// on a Warlock / Sorcerer / Bard (the same payload as escape-text.js).
// Pass, on every tab with every fold opened, and on the custom action's roll card: no element or attribute the payload
// made, and the payload's markup shown as text where it was put.
// Run: node tools/test/escape-panels.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');
const EVIL = ` Q"' data-pwn="1" onmouseover="__pwn()" style="--pwn:1" x='<i data-pwn>i</i>&amp;' "`;
const SHOWN = `x='<i data-pwn>i</i>&amp;'`;   // how the payload's markup reads on the page when it is text

const sheet = fixtureSheet('sorc-warlock-bard', d => {
  d.customActions = [{ id: '7', name: 'Pwn breath' + EVIL, text: 'Exhale.' + EVIL, act: 1, kind: 2, atk: false, stat: null, prof: false,
    toHit: null, dice: '2d6', flat: 0, type: 'Fire', save: 2, dc: '14' + EVIL, range: 30 }];
  const f = d.classes[0].features[0]; f.level = '3' + EVIL; f.name = 'Pwn feature' + EVIL; f.text = 'It helps.' + EVIL;
  d.race.traits[0].name = 'Pwn trait' + EVIL;
  const it = d.inventory.find(i => i.name === 'Rope') || d.inventory[0];
  it.name = 'Pwn rope' + EVIL; it.text = 'Knotted.' + EVIL;   // (its text shows only in the item's bubble, not on the panel)
  it.uses = { max: '3' + EVIL, used: 0 };
  // (found by the review: a class's hit die and level reach the Combat tab's hit dice and the "Level 20…" lines)
  d.classes[0].hitDie = '6' + EVIL; d.classes[1].level = '6' + EVIL;
}, 'escape-panels');

// in the page: elements or attributes the payload made (data-pwn, an on…= handler, a --pwn style, a quote in a name)
const injected = p => p.evaluate(() => {
  const bad = el => el.hasAttribute('data-pwn') || el.hasAttribute('onmouseover') || /--pwn/.test(el.getAttribute('style') || '')
    || [...el.attributes].some(a => /["']/.test(a.name));
  return [...document.querySelectorAll('*')].filter(bad).map(e => e.outerHTML.slice(0, 90) + '  in .' + String((e.closest('[data-panel]') || e.parentElement || {}).className || '').split(' ')[0]).slice(0, 6);
});

withBrowser(async b => {
  const p = await openSheet(b, sheet, 390);
  await p.evaluate(() => { window.__pwned = 0; window.__pwn = () => { window.__pwned++; }; });
  const tabs = await p.$$eval('.tab', ts => ts.map(t => t.dataset.tab));
  for (const t of ['combat', 'stats', 'combos', 'gear', 'traits']) {
    if (!tabs.includes(t)) { check(t + ': the tab is there', false); continue; }
    await p.evaluate(k => { showTab(k); document.querySelectorAll('.panel.on details:not([open])').forEach(d => { d.open = true; }); }, t);
    await p.waitForTimeout(300);
    const bad = await injected(p);
    check(t + ': no element or attribute made by the payload', !bad.length, bad);
    const text = await p.evaluate(() => document.querySelector('.panel.on').innerText);
    const want = { combat: ['Pwn breath', 'Exhale.', 'DC 14'], gear: ['Pwn rope'], traits: ['Pwn feature', 'It helps.', 'Pwn trait'] }[t] || [];
    for (const w of want) {
      const i = text.indexOf(w);
      check(t + ': "' + w + '…" shows the payload as text', i >= 0 && text.slice(i, i + 140).includes(SHOWN), i >= 0 ? text.slice(i, i + 120) : 'not on the tab');
    }
  }
  // Traits: the feature's level line ("level 3…") carries the payload as text
  await p.evaluate(() => showTab('traits'));
  const lv = await p.evaluate(() => [...document.querySelectorAll('.panel.on .trlv')].map(e => e.textContent).find(x => x.includes('data-pwn')) || '');
  check('traits: a feature\'s level shows as text', lv.includes(SHOWN), lv);
  // Gear: the item's uses line ("… of 3…") carries the payload as text
  await p.evaluate(() => showTab('gear'));
  const uses = await p.evaluate(() => { const r = [...document.querySelectorAll('.panel.on .item')].find(e => /Pwn rope/.test(e.textContent)); const u = r && [...r.querySelectorAll('.small.muted')].find(x => /3 Q/.test(x.textContent)); return u ? u.textContent : ''; });
  check('gear: the item\'s use count shows as text', /data-pwn/.test(uses) && uses.includes(SHOWN), uses.slice(0, 200));
  // Combat: the hit dice (diePips) and the level lines (whoShort on Stats, the Your character card on Traits, #682)
  await p.evaluate(() => showTab('combat'));
  const hd = await p.evaluate(() => [...document.querySelectorAll('.panel.on .hdgrp, .panel.on .piplbl')].map(e => e.textContent).find(x => x.includes('data-pwn')) || '');
  check('combat: a class\'s hit die shows as text', hd.includes(SHOWN), hd.slice(0, 160));
  for (const t of ['stats', 'traits']) { await p.evaluate(k => showTab(k), t);
    const wl = await p.evaluate(() => [...document.querySelectorAll('.panel.on .wholine, .panel.on .trwho')].map(e => e.textContent).find(x => x.includes('data-pwn')) || '');
    check(t + ': the level line shows a class\'s level as text', wl.includes(SHOWN), wl.slice(0, 160)); }
  // the custom action's roll card (10-panels featRoll): its save line
  await p.evaluate(() => showTab('combat'));
  const btn = await p.$('.panel.on [data-act="featroll"][data-k="c-7"]');
  check('combat: the custom action has its roll button', !!btn);
  if (btn) {
    await btn.click(); await p.waitForTimeout(1500);
    const bad = await injected(p);
    check('roll card: no element or attribute made by the payload', !bad.length, bad);
    const card = await p.evaluate(() => { const r = document.querySelector('#dock .roll, .roll'); return r ? r.innerText : ''; });
    check('roll card: the save DC shows the payload as text', card.includes(SHOWN), card.slice(0, 200));
  }
  check('the payload never ran (__pwn)', await p.evaluate(() => window.__pwned === 0));
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
