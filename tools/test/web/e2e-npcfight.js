// A named NPC into the fight (#694 slice 1: window.DMFoes.addNpc in web/dm-foes-book.js, for the NPC profile's
// "Add to fight" in web/dm-npcs.js). Why: an NPC links a stat block (a book monster or one of My enemies) but goes in
// under its own name, through the fight-only path, so the 60 My-enemies cap and the DM's list are never touched.
// The DM (laptop) makes a table, saves the Commoner to My enemies from the book, then calls addNpc as the profile will:
// Bram (an old dwarf innkeeper, linked to the book's Commoner) twice → "Bram 1" and "Bram 2" with the Commoner's AC
// and HP and the role, species and age kept; Mara linked to the saved Commoner → "Mara"; a 70-letter name → cut to
// 56; a My-enemies id that no longer exists → "Linked stat block gone" and the fight unchanged. My enemies stays as it
// was throughout. Screenshot: npcfight-dm.png in $OUT.
// Run: node tools/test/web/e2e-npcfight.js [server URL], or through bash tools/verify.sh e2e-npcfight.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = process.argv[2] || 'http://127.0.0.1:8090', OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'en-GB' });
  const d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
  await watch.signUp(d, B, 'npf' + Date.now() + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Market day'); await d.click('#dmmakego');
  await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'combat');
  await d.fill('#foebq', 'commoner');
  await d.waitForFunction(() => [...document.querySelectorAll('#foebres .foetn b')].some(e => e.textContent === 'Commoner'));
  await d.locator('#foebres .foetype').filter({ has: d.locator('.foetn b', { hasText: /^Commoner$/ }) }).locator('[data-foebsave]').click();
  await d.waitForFunction(() => (JSON.parse(localStorage.getItem('dm-foes-lib') || '[]')).length === 1);
  const lib = () => d.evaluate(() => localStorage.getItem('dm-foes-lib'));
  const lib0 = await lib(), eid = JSON.parse(lib0)[0].id;
  const fight = () => d.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('dm-foes-fight-')); return k ? JSON.parse(localStorage.getItem(k)) : null; });
  const add = npc => d.evaluate(npc => window.DMFoes.addNpc(npc), npc);
  const rows = () => d.evaluate(() => [...document.querySelectorAll('.foerow .foename')].map(e => e.textContent.trim()));

  const bram = { name: 'Bram', role: 'innkeeper', sp: 'dwarf', age: 'old', foe: 'book:2024:commoner' };
  const r1 = await add(bram), r2 = await add(bram);
  ok('Bram from the book, twice: one copy each, "1 Bram added to the fight."', r1.n === 1 && r2.n === 1 && r2.msg === '1 Bram added to the fight.', [r1, r2]);
  let f = await fight();
  const brams = f.copies.filter(c => /^Bram/.test(c.name)), ty = f.types[brams[0] && brams[0].t] || {};
  ok('…the fight holds "Bram 1" and "Bram 2" of one type', JSON.stringify(brams.map(c => c.name).sort()) === '["Bram 1","Bram 2"]' && brams[1].t === brams[0].t, f.copies);
  ok('…with the Commoner\'s AC 10 and HP 4, the source and the innkeeper role, dwarf and old kept', ty.ac === 10 && ty.hp === 4 && brams.every(c => c.max === 4) && ty.src === '2024:commoner' && ty.role === 'innkeeper' && ty.sp === 'dwarf' && ty.age === 'old', ty);
  ok('…the fight card shows them', JSON.stringify((await rows()).filter(n => /Bram/.test(n)).sort()) === '["Bram 1","Bram 2"]', await rows());

  const r3 = await add({ name: 'Mara', foe: eid });
  f = await fight(); const mara = f.copies.find(c => c.name === 'Mara');
  ok('Mara linked to the Commoner in My enemies: "Mara" with its AC and HP, a type of her own', r3.n === 1 && !!mara && f.types[mara.t].ac === 10 && f.types[mara.t].hp === 4 && f.types[mara.t].name === 'Mara' && mara.t !== eid, [r3, mara]);
  const long = 'Bartholomew'.repeat(7).slice(0, 70);
  await add({ name: long, foe: eid });
  f = await fight();
  ok('a 70-letter name goes in cut to 56', f.copies.some(c => c.name === long.slice(0, 56)), f.copies.map(c => c.name));

  const before = JSON.stringify(await fight());
  const r4 = await add({ name: 'Ghost', foe: 'zzzz9999' });
  ok('a My-enemies type that is gone: "Linked stat block gone", nothing added', r4.n === 0 && r4.msg === 'Linked stat block gone' && JSON.stringify(await fight()) === before, r4);
  ok('My enemies unchanged throughout', await lib() === lib0, await lib());
  await d.evaluate(() => document.querySelector('.foerow').scrollIntoView({ block: 'center' }));
  await d.screenshot({ path: OUT + '/npcfight-dm.png' });
  ok('no page errors', !d.errs.length, d.errs.slice(0, 4));
  await b.close();
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
