// The Sync window's three sections (#95, src/engine/21-sync.js: SYNC_SECTIONS, SYNC_USAGE, syncPickBox, syncPart,
// syncReset; Menno, 12 Nov: "players sync less back and forth"). On the invented sorcerer-warlock-bard fixture
// (Kestra Galeborn). Checks: what's used up at the table is its own Usage row (damage taken, slots, uses of features,
// hit dice), never a difference in Level, Spells or Features; with the window as it opens (Usage off) a level-up on
// D&D Beyond comes in while the table's HP (the damage taken, moved with the new maximum), slots and uses stay, and
// those still show next time; switching Usage on brings them in; a section's switch takes all its rows in or out;
// folds open and shut, shut rows can't be reached; a switch flipped and confirmed is remembered for this character
// (Cancel forgets it). Screenshots: a contact sheet of the window shut and open, 320 px, dark and light.
// Run: node tools/test/sync-sections.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots: $SSEC_SHOTS, else $OUT.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, OUT } = require('./lib');
const { pkOpen } = require('./pick');
const SHOTS = process.env.SSEC_SHOTS || OUT; fs.mkdirSync(SHOTS, { recursive: true });
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };
// D&D Beyond's side after a session played there too: a Bard level (6 more HP max), 3 damage, a 1st-level slot
// more used, Innate Sorcery's use back, 2 Sorcerer hit dice spent, 5 more gold
const ddbSide = d => { d = JSON.parse(JSON.stringify(d));
  d.classes.find(c => c.name === 'Bard').level += 1; d.hp.base += 6; d.hp.removed = 3; d.slotsUsed[0] = 3;
  d.actions.find(a => a.name === 'Innate Sorcery').used = 0; d.classes.find(c => c.name === 'Sorcerer').used = 2; d.currency.gp += 5; return d; };
const ui = p => p.evaluate(() => ({ keys: [...document.querySelectorAll('.pkbox [data-pk]')].map(x => x.dataset.pk + (x.checked ? '+' : '')).join(),
  label: document.querySelector('.pkbox [data-m="1"]').textContent.trim(),
  secs: [...document.querySelectorAll('.pkbox [data-sec]')].map(x => x.dataset.sec + ':' + x.querySelector('[data-ps]').getAttribute('aria-checked')).join() }));

// the height of the open window, and the height every step of the sync flow should have (Menno, 2 Dec: as big as the first step)
const boxH = q => q.evaluate(() => { const b = document.querySelector('.modal .mbox'); return { h: b.offsetHeight, want: Math.min(760, innerHeight - 32) }; });

withBrowser(async browser => {
  const F = fixtureSheet('sorc-warlock-bard', null, 'sync-sections');
  const p = await openSheet(browser, F, 390, 'dark');

  // ── what's used up is Usage, never a difference of its own elsewhere ──
  const one = await p.evaluate(() => { const a = syncStored(), t = f => { const b = JSON.parse(JSON.stringify(a)); f(b); return syncRows(a, b).map(r => r.k + '=' + r.s).join(); };
    return { hp: t(b => { b.hp.removed = 9; }), temp: t(b => { b.hp.temp = 4; }), slot: t(b => { b.slotsUsed[1] = 3; }), pact: t(b => { b.pactUsed[2] = 0; }),
      act: t(b => { b.actions.find(x => x.name === 'Sorcerous Restoration').used = 1; }), hd: t(b => { b.classes[0].used = 3; }),
      free: t(b => { b.spells.find(x => x.name === 'Bless').lu.used = 1; }), lvl: t(b => { b.classes[0].level += 1; }) }; });
  check('damage taken and temporary HP: only the Hit points row, under Usage', one.hp === 'hp=usage' && one.temp === 'hp=usage', one);
  check('spell and Pact Magic slots used: only Spell slots used, under Usage', one.slot === 'slots=usage' && one.pact === 'slots=usage', one);
  check('a feature\'s uses, hit dice spent, a free cast: only the Uses row, under Usage (not Features, Level or Spells)', one.act === 'uses=usage' && one.hd === 'uses=usage' && one.free === 'uses=usage', one);
  check('a level: Level under Skills', one.lvl === 'level=skills', one);
  const lines = await p.evaluate(() => { const a = syncStored(), b = JSON.parse(JSON.stringify(a)); b.hp.removed = 9; b.slotsUsed[1] = 3; b.classes[0].used = 3;
    b.actions.find(x => x.name === 'Sorcerous Restoration').used = 1; return Object.fromEntries(syncRows(a, b).map(r => [r.k, r.d])); });
  check('Usage lines say what changed: current HP, the slot level, the feature and the class\'s hit dice', /^Current HP \d+ → \d+$/.test(lines.hp) && lines.slots === '2nd-level slots used 0 → 3'
    && /Sorcerous Restoration 0 → 1/.test(lines.uses) && /Sorcerer hit dice used 0 → 3/.test(lines.uses), lines);

  // ── review 12 Nov: HP moves with any max change; the nudge rests when only Usage is left out; an old note ──
  const rv = await p.evaluate(() => { const a = syncStored(), b = JSON.parse(JSON.stringify(a)); b.stats[2] += 2; b.hp.removed = 4; b.ddbModified = '2030-01-01T00:00:00.000Z';
    const n = syncResetNote(new Set(['abil']), a, b), s = { hp: 50, temp: 0 }, f = { hp: 1, temp: 0, dsS: 0, dsF: 0 };
    const real = compact; compact = () => JSON.parse(JSON.stringify(b));
    let m1, m2; try { m1 = syncMerge({ data: { id: DATA.id } }, { keys: new Set(['abil']), partAt: 'x' }); m2 = syncMerge({ data: { id: DATA.id } }, { keys: new Set(['hp']), partAt: 'x' }); } finally { compact = real; ls.del(SKEY + '-part'); }
    const old = syncReset({ hp: 50, temp: 3, sl1: 2 }, { groups: ['level', 'spells'], ids: [], names: [], gear: {} }, Object.assign(freshState(), { hp: 99, temp: 0 }));
    return { up: n.hpUp, hp: syncReset(s, n, f).hp, nudge1: m1.ddbModified, nudge2: m2.ddbModified, was: a.ddbModified, oldHp: old.hp, oldSl: old.sl1, fresh: freshState().sl1 }; });
  check('Constitution up on D&D Beyond, Ability scores brought in alone: the table HP moves with the new maximum (no phantom HP change)', rv.up > 0 && rv.hp === 50 + rv.up, rv);
  check('only Usage left out: D&D Beyond\'s time is taken, so the update nudge rests; Skills left out: it keeps asking', rv.nudge1 === '2030-01-01T00:00:00.000Z' && rv.nudge2 === rv.was, rv);
  check('a reset note saved before #95 keeps its meaning (Level resets HP, Spells the slots)', rv.oldHp === 99 && rv.oldSl === rv.fresh, rv);

  // ── the window as it opens: a level-up comes in, the table's HP, slots and uses stay ──
  const key = await p.evaluate(() => RES.find(r => r.name === 'Innate Sorcery').key);
  await p.evaluate(k => { S.hp -= 7; S.sl1 = 2; S[k] = 2; S.hd = Object.assign({}, S.hd, { Bard: 1 }); save(); }, key);
  const before = await p.evaluate(k => ({ hp: S.hp, max: D.hpMax, sl1: S.sl1, inn: S[k], hdB: S.hd.Bard, hdS: S.hd.Sorcerer, gp: S.coins.gp, lvl: D.totalLevel }), key);
  const B = ddbSide(await p.evaluate(() => syncStored()));
  await p.evaluate(b => { window.__real = compact; compact = () => JSON.parse(JSON.stringify(b)); window.__res = 'open'; syncChoose({ data: { id: DATA.id } }).then(v => { window.__res = v; }); }, B);
  await p.waitForSelector('.pkbox');
  let u = await ui(p);
  check('as it opens: Level ticked under Skills; Slots, Coins, HP and Uses under Usage, unticked; "Bring in 1 of 5"',
    u.keys === 'level+,slots,coins,hp,uses' && u.secs === 'skills:true,usage:false' && u.label === 'Bring in 1 of 5', u);
  await p.click('.pkbox [data-m="1"]');
  await p.waitForFunction(() => window.__res !== 'open' || document.querySelector('.modal:not(:has(.pkbox)) h3'));
  const asked = await p.evaluate(() => window.__res === 'open' ? document.querySelector('.modal h3').textContent : '');
  check('Level alone: no "replace values?" question (nothing played here is lost)', !asked, asked);
  const pick = await p.evaluate(() => { const v = window.__res; return v && { keys: [...(v.keys || [])], partAt: v.partAt, all: !!v.all }; });
  const merged = await p.evaluate(pk => { const r = syncMerge({ data: { id: DATA.id } }, { keys: new Set(pk.keys), partAt: pk.partAt }); compact = window.__real; return r; }, pick);
  check('saved: D&D Beyond\'s level and HP max, the stored damage taken, slots and uses (not D&D Beyond\'s)', merged.classes.find(c => c.name === 'Bard').level === 7 && merged.hp.base === B.hp.base
    && merged.hp.removed === 0 && merged.slotsUsed[0] === 1 && merged.actions.find(a => a.name === 'Innate Sorcery').used === 1 && merged.classes.find(c => c.name === 'Sorcerer').used === 0, merged.hp);
  writeData(F, merged); await p.reload(); await p.waitForTimeout(900);
  const after = await p.evaluate(k => ({ hp: S.hp, max: D.hpMax, sl1: S.sl1, inn: S[k], hdB: S.hd.Bard, hdS: S.hd.Sorcerer, gp: S.coins.gp, lvl: D.totalLevel, n: changes().length }), key);
  check('after: level 21, HP max up by the new level\'s HP', after.lvl === before.lvl + 1 && after.max > before.max, [before, after]);
  check('after: the 7 damage taken at the table stays (HP moved up with the maximum)', after.hp === before.hp + (after.max - before.max) && after.max - after.hp === before.max - before.hp, [before, after]);
  check('after: the table\'s slots, Innate Sorcery uses, hit dice spent and coins stay', after.sl1 === before.sl1 && after.inn === before.inn && after.hdB === before.hdB && after.hdS === before.hdS && after.gp === before.gp, [before, after]);
  const still = await p.evaluate(b => syncRows(syncStored(), b).map(r => r.k).join(), B);
  check('after: the Usage differences still show next time (and Level doesn\'t)', still === 'slots,coins,hp,uses', still);

  // ── Usage switched on: they come in ──
  await p.evaluate(b => { window.__real = compact; compact = () => JSON.parse(JSON.stringify(b)); window.__res = 'open'; syncChoose({ data: { id: DATA.id } }).then(v => { window.__res = v; }); }, B);
  await p.waitForSelector('.pkbox');
  u = await ui(p);
  check('next time: only Usage, off, "Bring in 0 of 4"; the main button can\'t be pressed', u.secs === 'usage:false' && u.label === 'Bring in 0 of 4' && await p.evaluate(() => document.querySelector('.pkbox [data-m="1"]').disabled), u);
  await p.click('.pkbox [data-ps="usage"]'); u = await ui(p);
  check('Usage\'s switch takes all its rows in: "Bring in all"', u.keys === 'slots+,coins+,hp+,uses+' && u.label === 'Bring in all' && u.secs === 'usage:true', u);
  await p.click('.pkbox [data-ps="usage"]'); u = await ui(p);
  check('…and out again', u.keys === 'slots,coins,hp,uses' && u.secs === 'usage:false', u);
  const hPick = await boxH(p);
  check('the pick window is the full window height, like the Sync window (H11-1)', hPick.h === hPick.want, hPick);
  await p.click('.pkbox [data-ps="usage"]');
  const rep = await p.evaluate(() => [...document.querySelectorAll('.pkto li > b')].map(x => x.textContent));
  check('all of Usage picked with play changes here: the window names what changes, HP among them (#1235)', rep.includes('Hit points') && rep.length >= 3, rep);
  await p.click('.pkbox [data-m="1"]'); await p.waitForFunction(() => window.__res !== 'open');
  check('…one window, and every line comes in', await p.evaluate(() => window.__res && window.__res.every === true && !document.querySelector('.modal')));
  await p.evaluate(() => { compact = window.__real; });

  // ── folds, and the switch remembered per character ──
  const B2 = await p.evaluate(() => { const b = syncStored(); b.classes[0].level += 1; b.hp.removed = 5; b.currency.gp += 1; return b; });
  const open = () => p.evaluate(b => { window.__res = 'open'; syncPickBox(syncRows(syncStored(), b)).then(v => { window.__res = v ? [...v] : null; }); }, B2).then(() => p.waitForSelector('.pkbox'));
  await open();
  check('a short list: every section open (#1235)', await p.evaluate(() => !document.querySelector('.pkbox .fold.shut')));
  await p.click('.pkbox [data-pf="usage"]'); await p.waitForTimeout(250);
  const f1 = await p.evaluate(() => { const f = document.querySelector('#pks-usage'), c = f.querySelector('[data-pk]'); c.focus();
    return { shut: f.classList.contains('shut'), inert: f.firstElementChild.inert, focus: document.activeElement === c, exp: document.querySelector('[data-pf="usage"]').getAttribute('aria-expanded') }; });
  check('a shut section: its rows are out of reach (inert, can\'t take focus), the header says collapsed', f1.shut && f1.inert && !f1.focus && f1.exp === 'false', f1);
  await pkOpen(p, 'usage');
  const f2 = await p.evaluate(() => { const f = document.querySelector('#pks-usage'); return { shut: f.classList.contains('shut'), inert: f.firstElementChild.inert, exp: document.querySelector('[data-pf="usage"]').getAttribute('aria-expanded'), h: f.getBoundingClientRect().height }; });
  check('opened: the rows show and can be reached, the header says expanded', !f2.shut && !f2.inert && f2.exp === 'true' && f2.h > 40, f2);
  await p.click('.pkbox [data-pf="usage"]'); await p.waitForTimeout(250);
  check('…and shut again', await p.evaluate(() => document.querySelector('#pks-usage').classList.contains('shut')));
  await p.click('.pkbox [data-m="0"]'); await p.waitForTimeout(150); await open();
  check('Usage was switched on in the full sync above, and confirmed: remembered for this character (Usage on now)', (await ui(p)).secs === 'skills:true,usage:true');
  await p.click('.pkbox [data-ps="usage"]'); await p.click('.pkbox [data-m="0"]'); await p.waitForTimeout(150); await open();
  check('Usage switched off, then Cancel: not remembered (still on)', (await ui(p)).secs === 'skills:true,usage:true');
  await p.click('.pkbox [data-ps="skills"]'); await p.click('.pkbox [data-m="1"]'); await p.waitForTimeout(150); await open();
  u = await ui(p);
  check('Skills switched off, confirmed: remembered next time (Skills off, Usage on)', u.secs === 'skills:false,usage:true' && u.keys === 'level,coins+,hp+', u);
  await p.click('.pkbox [data-m="0"]'); await p.waitForTimeout(150);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── every step the same size (Menno, 2 Dec, H11-1): the Sync window, the pick window and "Replace?" fill the screen ──
  const q0 = await openSheet(browser, fixtureSheet('sorc-warlock-bard', null, 'sync-sections-size'), 390, 'dark'); await q0.setViewportSize({ width: 390, height: 844 });
  await q0.evaluate(() => { syncWindow(); }); await q0.waitForSelector('.modal .syncwin'); await q0.waitForTimeout(300);
  const hWin = await boxH(q0);
  check('390 × 844: the Sync window is the full window height (min(760 px, screen − 32 px))', hWin.h === hWin.want, hWin);
  await q0.evaluate(() => document.querySelector('.modal [data-m="0"]').click());
  await q0.evaluate(() => { const b = syncStored(); b.classes.find(c => c.name === 'Bard').level += 1; b.hp.base += 6; b.hp.removed = 3; b.slotsUsed[0] = 3; b.currency.gp += 5;
    b.inventory.push(Object.assign({}, b.inventory[0], { id: 900999001, name: 'Lantern, hooded' })); syncPickBox(syncRows(syncStored(), b)); });
  await q0.waitForSelector('.pkbox'); await q0.evaluate(() => document.querySelectorAll('.pkbox .pkhb[aria-expanded="true"]').forEach(x => x.click())); await q0.waitForTimeout(400);
  // the sections end above the list's bottom: everything is in view, so the scroll room ends with them and no strip shows
  const few = await q0.evaluate(() => { const l = document.querySelector('.pkbox .syncpick'), last = l.lastElementChild;
    return { more: l.classList.contains('shmore'), sh: l.scrollHeight, end: Math.ceil(last.getBoundingClientRect().bottom - l.getBoundingClientRect().top), ch: l.clientHeight }; });
  check('390 × 844: a short pick list in the full-height window: no "scroll for more" (shut rows take no room)', few.end <= few.ch && !few.more && few.sh <= few.ch, few);
  check('390 × 844: no page errors', !q0.errs.length, q0.errs); await q0.close2();

  // ── the contact sheet: shut and open, 320 px, dark and light ──
  const shots = [];
  for (const theme of ['dark', 'light']) {
    const q = await openSheet(browser, fixtureSheet('sorc-warlock-bard', null, 'sync-sections-' + theme), 320, theme);
    const b = await q.evaluate(() => { const b = syncStored(); b.classes.find(c => c.name === 'Bard').level += 1; b.hp.base += 6; b.hp.removed = 3; b.slotsUsed[0] = 3; b.currency.gp += 5;
      const it = b.inventory[0]; b.inventory.push(Object.assign({}, it, { id: 900999001, name: 'Lantern, hooded' })); if (b.inventory[1]) b.inventory[1] = Object.assign({}, b.inventory[1], { equipped: !b.inventory[1].equipped }); return b; });
    await q.evaluate(b => { syncPickBox(syncRows(syncStored(), b)); }, b);
    await q.waitForSelector('.pkbox'); await q.mouse.move(0, 0); await q.waitForTimeout(500);
    const wide = await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.pkhb, .pksec .sw')].every(x => x.getBoundingClientRect().right <= innerWidth));
    check(theme + ', 320 px: no sideways scroll, every header and switch on screen', wide);
    const s1 = path.join(SHOTS, 'sync-sections-320-' + theme + '-shut.png'); await q.screenshot({ path: s1 }); shots.push(s1);
    await pkOpen(q, 'items'); await q.waitForTimeout(300);
    const s2 = path.join(SHOTS, 'sync-sections-320-' + theme + '-open.png'); await q.screenshot({ path: s2 }); shots.push(s2);
    check(theme + ': no page errors', !q.errs.length, q.errs); await q.close2();
  }
  // one combined image at 1× (CLAUDE.md: one contact sheet, not one image per screen)
  const page = await browser.newPage({ viewport: { width: 1320, height: 700 } });
  await page.setContent('<body style="margin:0;display:flex;gap:10px;background:#888">' + shots.map(f => '<img style="width:320px" src="data:image/png;base64,' + fs.readFileSync(f).toString('base64') + '">').join('') + '</body>');
  await page.screenshot({ path: path.join(SHOTS, 'sync-sections-contact.png'), fullPage: true }); await page.close();
  check('contact sheet written', fs.existsSync(path.join(SHOTS, 'sync-sections-contact.png')));
});
