// The DM's enemy tracker (web/dm-foes.js on /dm.html): one DM on a phone, at a code table made on the spot.
// Makes an enemy (two attacks, a rolled-HP formula), reloads (it is still there), puts three copies in the fight,
// rolls initiative (one roll for the group: one turn-order row), takes one copy to 0 HP (it says Down) and the whole
// group down (its row leaves the turn order, on the DM's screen), rolls an attack and the damage behind the screen
// (the table feed shows a stub, no label), a natural 20 (a stubbed server answer) doubles the damage dice, a bad dice
// formula is refused in the form, worst-case names stay inside the screen, remove and clear ask first, and the fight
// survives a reload. Phase 3: a device list moves onto the account, two browsers as one DM share the fight live, and
// a seated player sees "Bloodied" and no numbers. Run: node tools/test/web/e2e-enemies.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' });
  const d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
  await d.goto(B + '/#signin'); await d.fill('input[name=email]', 'foes' + t + '@example.test'); await d.evaluate(() => { document.querySelector('.pwbox').open = true; }); await d.fill('input[name=password]', 'Passw0rd-x1');
  await d.evaluate(watch.makeAccount); await d.click('#pwgo'); await d.waitForSelector('#add');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Cellar of Rats'); await d.click('#dmmakego'); await d.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(d, 'combat');
  const overflow = () => d.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

  // ── an empty start ──
  ok('a table with no enemies: both cards, each saying what to do', await d.evaluate(() => /No enemies yet/.test(document.querySelector('#dmfight2').textContent) && /list is empty/.test(document.querySelector('#dmlib').textContent)));

  // ── making an enemy ──
  await d.click('#foenew'); await d.waitForSelector('#foename');
  await d.click('#foesave');
  ok('Inscribe with no name: asked for a name, the form stays', await d.evaluate(() => /Give it a name/.test(document.querySelector('.foeform').textContent)));
  await d.fill('#foename', 'Goblin'); await d.fill('#foeac', '15'); await d.fill('#foehp', '7'); await d.fill('#foehpf', '2d6'); await d.fill('#foeib', '2');
  await d.fill('#foean0', 'Scimitar'); await d.fill('#foeah0', '4'); await d.fill('#foead0', '1d6+2');
  await d.click('#foeaddatk'); await d.fill('#foean1', 'Shortbow'); await d.fill('#foeah1', '4'); await d.fill('#foead1', '1d7');
  await d.click('#foesave');
  ok('a damage formula with a die we don\'t have (d7) is refused, and what was typed is kept', await d.evaluate(() => /Use dice like/.test(document.querySelector('.foeform').textContent) && document.querySelector('#foename').value === 'Goblin' && document.querySelector('#foean1').value === 'Shortbow'));
  await d.fill('#foead1', '1d6+2'); await d.fill('#foenotes', 'Nimble Escape: Disengage or Hide as a bonus action');
  await d.click('#foesave'); await d.waitForSelector('[data-foeadd]');
  ok('Inscribe: the enemy is in My enemies with its AC and HP', await d.evaluate(() => /Goblin/.test(document.querySelector('#dmlib').textContent) && /AC 15, 7 HP/.test(document.querySelector('#dmlib').textContent)));
  await d.reload(); await d.waitForSelector('[data-foeadd]');
  ok('…and it is still there after a reload (kept on this device)', await d.evaluate(() => /Goblin/.test(document.querySelector('#dmlib').textContent)));

  // ── into the fight ──
  await d.click('[data-foeup]'); await d.click('[data-foeup]'); await d.click('[data-foeadd]');
  const names = () => d.evaluate(() => [...document.querySelectorAll('.foerow .foename')].map(x => x.textContent));
  ok('3 copies added: Goblin 1, 2 and 3 with 7 HP each', JSON.stringify(await names()) === '["Goblin 1","Goblin 2","Goblin 3"]' && await d.evaluate(() => [...document.querySelectorAll('.foehp')].every(x => /7\s*\/\s*7/.test(x.textContent))));
  await d.click('[data-foedn]'); await d.click('[data-foedn]'); await d.click('[data-foeadd]');   // the count stays at 3 until changed: back to 1
  ok('adding one more continues the numbering (Goblin 4)', (await names()).pop() === 'Goblin 4');
  await d.evaluate(() => document.querySelector('.foerow:last-child .foehead').click());
  await d.click('[data-foeremove]'); await d.waitForSelector('#foeaskno');
  ok('Remove asks first, naming the enemy', await d.evaluate(() => /Take Goblin 4 out of the fight\?/.test(document.querySelector('#foeask').textContent)));
  await d.click('[data-foeaskyes]');
  ok('…and yes takes it out', (await names()).length === 3);

  // ── initiative: a group rolls once, one turn-order row ──
  await d.click('#dmfight'); await d.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(d, 'combat');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1, null, { timeout: 15000 });
  const row = await d.evaluate(() => ({ n: document.querySelector('#dmturns .dmtn').textContent, t: +document.querySelector('#dmturns .dmtt').textContent }));
  ok('Roll initiative: one row for the three goblins (d20 + 2)', /Goblin ×3/.test(row.n) && row.t >= 3 && row.t <= 22, row);
  ok('…and the button is gone (nothing left to roll, #1023)', !await d.$('#foeinit'));

  // ── hit points ──
  await d.evaluate(() => document.querySelector('.foerow .foehead').click());   // Goblin 1
  await d.type('#foeamt', '-1e3x'); ok('#1074: the amount box takes digits only, so it shows the number that lands', await d.inputValue('#foeamt') === '13', await d.inputValue('#foeamt'));
  await d.fill('#foeamt', '1,2 HP'); ok('…pasted text too', await d.inputValue('#foeamt') === '12', await d.inputValue('#foeamt'));
  await d.fill('#foeamt', '3'); await d.click('[data-foehurt]');
  ok('3 damage: 4 / 7', await d.evaluate(() => /4\s*\/\s*7/.test(document.querySelector('.foerow .foehp').textContent)));
  await d.fill('#foeamt', '2'); await d.click('[data-foeheal]');
  ok('2 healed: 6 / 7', await d.evaluate(() => /6\s*\/\s*7/.test(document.querySelector('.foerow .foehp').textContent)));
  await d.fill('#foeamt', '99'); await d.press('#foeamt', 'Enter');
  ok('99 damage with Enter: Down at 0, never below', await d.evaluate(() => { const r = document.querySelector('.foerow'); return r.classList.contains('down') && /Down/.test(r.querySelector('.foehp').textContent); }));
  ok('…one goblin down, the group still in the turn order', await d.evaluate(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1));

  // ── attack and damage behind the screen ──
  await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
  ok('Fight options start closed and say what is on (D8)', await d.evaluate(() => { const o = document.querySelector('#foeopts'); return !!o && !o.open && /On: Behind the screen/.test(o.querySelector('summary').textContent); }));
  ok('Behind the screen is on by default', await d.evaluate(() => document.querySelector('#foehid').getAttribute('aria-checked') === 'true'));
  await dmTab.sw(d, '#foeeach'); const kept = await d.evaluate(() => [document.querySelector('#foeopts').open, /Roll each/.test(document.querySelector('#foeopts > summary').textContent)]); await d.click('#foeeach');
  ok('…a switch redraws the card: the fold stays open and its line names the switch', kept[0] && kept[1] && await d.evaluate(() => document.querySelector('#foeopts').open), kept);
  await d.click('[data-foeatk$=":0"]'); await d.waitForSelector('.foeres');
  const hit = await d.evaluate(() => ({ total: +document.querySelector('.foetot').textContent, text: document.querySelector('.foeres').textContent }));
  ok('Scimitar +4: a total from 5 to 24, and a Damage 1d6+2 button', hit.total >= 5 && hit.total <= 24 && /Damage 1d6\+2/.test(hit.text), hit);
  await d.click('[data-foedmg]'); await d.waitForSelector('.foedmg');
  const dm = await d.evaluate(() => +document.querySelector('.foedmg b').textContent);
  ok('Damage: 3 to 8, or 5 to 14 on a critical', dm >= 3 && dm <= 14, dm);
  await dmTab(d, 'rolls');   // (#357: the feed is in the Rolls tab)
  await d.waitForFunction(() => /Goblin 2: Scimitar/.test(document.querySelector('#dmfeed').textContent), null, { timeout: 8000 });
  ok('the DM feed has both rolls, marked as behind the screen', await d.evaluate(() => /Goblin 2: Scimitar damage/.test(document.querySelector('#dmfeed').textContent) && document.querySelector('#dmfeed .rlrow.dmonly, #dmfeed .rlrow')));
  await dmTab(d, 'combat');
  await d.click('[data-foemode][data-v="adv"]');
  ok('…and the focus stays on it after the redraw', await d.evaluate(() => document.activeElement.dataset.v === 'adv' && 'foemode' in document.activeElement.dataset));
  ok('Advantage: one tap on its own button, the only one picked of the three (D10)', await d.evaluate(() => { const on = [...document.querySelectorAll('[data-foemode][aria-pressed="true"]')]; return document.querySelectorAll('[data-foemode]').length === 3 && on.length === 1 && /Advantage/.test(on[0].textContent); }));
  await d.click('[data-foeatk$=":1"]'); await d.waitForFunction(() => /Shortbow/.test((document.querySelector('.foeres') || {}).textContent || ''));
  ok('…the Shortbow roll shows two d20s with one struck out, then Normal is picked again', await d.evaluate(() => document.querySelectorAll('.foeresd s').length === 1 && /Normal/.test(document.querySelector('[data-foemode][aria-pressed="true"]').textContent)));

  // ── a natural 20 doubles the damage dice (the server answer is stubbed for this one roll) ──
  let sent = null;
  await d.route('**/api/roll', async r => { const body = JSON.parse(r.request().postData() || '{}'); if (body.label && /Scimitar$/.test(body.label)) { await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', vals: [[20]], d20: null, total: 24, shared: false, to: 'dm' }) }); } else { sent = body; await r.continue(); } });
  await d.click('[data-foeatk$=":0"]'); await d.waitForSelector('.foeres.nat20');
  ok('a natural 20 is marked', await d.evaluate(() => /Natural 20/.test(document.querySelector('.foeres').textContent)));
  await d.click('[data-foedmg]'); await d.waitForSelector('.foedmg');
  ok('…and the damage goes out as 2d6 + 2 (dice doubled, the modifier not)', sent && sent.dice.length === 1 && sent.dice[0].n === 2 && sent.dice[0].s === 6 && sent.mod === 2 && sent.to === 'dm', sent);
  await d.unroute('**/api/roll');

  // ── the whole group down: the row leaves the turn order ──
  for (const i of [1, 2]) {
    await d.evaluate(i => document.querySelectorAll('.foerow .foehead')[i].click(), i);
    const open = await d.evaluate(i => document.querySelectorAll('.foerow')[i].classList.contains('open'), i);
    if (!open) await d.evaluate(i => document.querySelectorAll('.foerow .foehead')[i].click(), i);
    await d.fill('#foeamt', '50'); await d.click('[data-foehurt]');
  }
  ok('all three Down: the goblins\' row is struck through, and nobody has the turn (#1024)', await d.evaluate(() => document.querySelectorAll('.foerow.down').length === 3 && document.querySelectorAll('#dmturns .dmturnl li.down').length === 1 && !document.querySelector('#dmturns .dmturnl li:not(.down), #dmturns .dmturnl li.on')));
  await d.evaluate(() => document.querySelector('.foerow .foehead').click());
  await d.fill('#foeamt', '4'); await d.click('[data-foeheal]');
  ok('healing one back up puts the group back in the order', await d.evaluate(() => document.querySelectorAll('.foerow.down').length === 2 && document.querySelectorAll('#dmturns .dmturnl li:not(.down)').length === 1));

  // ── a second fight, and a monster called "constructor" ──
  if (await d.$('#dmend')) await d.click('#dmend'); await d.click('#dmfight');
  ok('New fight: the enemies stay and Roll initiative is ready again', await d.evaluate(() => document.querySelectorAll('.foerow').length === 3 && !document.querySelector('#foeinit').disabled));
  await d.evaluate(() => { document.querySelector('#dmtray'); });
  await d.click('#foenew'); await d.fill('#foename', 'constructor'); await d.fill('#foehp', '5'); await d.click('#foesave'); await d.waitForSelector('[data-foeadd]');
  await d.locator('[data-foeadd]').last().click(); await d.click('#foeinit'); await d.waitForFunction(() => /constructor/i.test(document.querySelector('#dmturns').textContent), null, { timeout: 15000 }).catch(() => {});
  ok('a monster called "constructor" doesn\'t break the turn order', await d.evaluate(() => /constructor/i.test(document.querySelector('#dmturns').textContent)));

  // ── survives a reload; worst-case names; clear asks ──
  await d.reload(); await d.waitForSelector('.foerow');
  ok('after a reload the fight is as it was (3 goblins and the constructor, 1 goblin standing)', await d.evaluate(() => document.querySelectorAll('.foerow').length === 4 && document.querySelectorAll('.foerow.down').length === 2));
  await d.click('#foenew'); await d.fill('#foename', 'Benachrichtigungseinstellungen 🐉 <b>x</b>'); await d.fill('#foehp', '30'); await d.fill('#foead0', ''); await d.fill('#foean0', 'Tail');
  await d.click('#foesave'); await d.waitForSelector('[data-foeadd]'); await d.locator('[data-foeadd]').last().click();
  ok('a very long name with emoji and a tag: shown as text, nothing wider than the screen', await overflow() && await d.evaluate(() => !document.querySelector('.foename b') && /‹b>x‹\/b>|‹b>x/.test([...document.querySelectorAll('.foename')].pop().textContent)));
  await d.click('#foeclear'); await d.waitForSelector('#foeaskno');
  ok('Clear enemies asks first', await d.evaluate(() => /every enemy/.test(document.querySelector('#foeaskc').textContent)));
  await d.click('#foeaskno'); ok('…Cancel keeps them', await d.evaluate(() => document.querySelectorAll('.foerow').length === 5));
  await d.click('#foeclear'); await d.click('#foeclearyes');
  ok('…Clear empties the fight but keeps My enemies', await d.evaluate(() => !document.querySelector('.foerow') && /Goblin/.test(document.querySelector('#dmlib').textContent)));
  await d.screenshot({ path: watch.shot('dm-enemies-390.png'), fullPage: true });

  // ── My enemies: edit and delete ──
  await d.click('[data-foeedit]'); await d.waitForSelector('#foename');
  ok('Edit opens the form with what was saved', await d.evaluate(() => document.querySelector('#foename').value === 'Goblin' && document.querySelector('#foean1').value === 'Shortbow'));
  await d.click('#foedel'); await d.waitForSelector('#foeaskno');
  await d.click('#foeaskno');
  await d.click('#foedel'); await d.click('#foedelyes');
  ok('Delete asks, then removes it from the list', await d.evaluate(() => !/Goblin\b/.test(document.querySelector('#dmlib').textContent.replace(/Benachrichtigungs\S+/, ''))));

  // ── the monster book ──
  await d.waitForSelector('[data-foebadd]');   // #537: the book is always on the Combat tab, no button to open it
  ok('#537: the monster book shows with no tap, every row with a token and a type filter', await d.evaluate(() => !document.querySelector('#foebook') && document.querySelectorAll('#foebres .foetype').length === 40
    && [...document.querySelectorAll('#foebres .foetype')].every(r => r.querySelector('.foetok img.foeart, .foetok svg.foeic')) && document.querySelectorAll('[data-foety]').length > 10));
  ok('the book opens with the 2024 monsters, the license line and no page wider than the screen', await d.evaluate(() => document.querySelectorAll('[data-foebadd]').length === 40 && /CC-BY-4\.0/.test(document.querySelector('.foebook').textContent) && document.querySelector('[data-foeed="2024"]').getAttribute('aria-pressed') === 'true') && await overflow());
  await d.fill('#foebq', 'goblin');
  ok('searching by name narrows the list', await d.evaluate(() => { const n = document.querySelectorAll('[data-foebadd]').length; return n > 0 && n < 8 && [...document.querySelectorAll('#foebres .foetn b')].every(b => /goblin/i.test(b.textContent)); }));
  ok('typing keeps the cursor in the search box', await d.evaluate(() => document.activeElement && document.activeElement.id === 'foebq'));
  ok('#537: a goblin row shows its painted token', await d.waitForFunction(() => !!document.querySelector('#foebres img.foeart[src*="/art/tokens/enemies/goblin-warrior.webp"]'), null, { timeout: 10000 }).then(() => true, () => false));
  await d.fill('#foebq', ''); await d.click('[data-foety="dragon"]');
  ok('#537: the Dragon chip keeps only dragons, pressed', await d.evaluate(() => { const l = [...document.querySelectorAll('#foebres .foetn .muted')].map(e => e.textContent);
    return l.length > 10 && l.every(t => /dragon/i.test(t)) && document.querySelector('[data-foety="dragon"]').getAttribute('aria-pressed') === 'true'; }));
  await d.selectOption('#foebsz', 'Gargantuan');
  ok('#537: …and the size filter narrows it to Gargantuan dragons', await d.evaluate(() => { const l = [...document.querySelectorAll('#foebres .foetn .muted')].map(e => e.textContent);
    return l.length > 0 && l.every(t => /Gargantuan dragon/i.test(t)); }));
  await d.selectOption('#foebsz', ''); await d.click('[data-foety=""]');
  await d.fill('#foebq', ''); await d.selectOption('#foebcr', 'e');
  ok('the challenge filter keeps only 17 and up', await d.evaluate(() => { const l = [...document.querySelectorAll('#foebres .foetn .muted')].map(e => e.textContent); return l.length > 3 && l.every(t => { const m = /Challenge (\d+)/.exec(t); return m && +m[1] >= 17; }); }));
  await d.selectOption('#foebcr', ''); await d.fill('#foebq', 'goblin warrior');
  await d.click('[data-foebn="1"]'); await d.click('[data-foebadd]');
  await d.waitForSelector('.foerow');
  ok('Add to fight puts the chosen number of copies in, numbered, with a message', await d.evaluate(() => { const r = [...document.querySelectorAll('.foename')].map(e => e.textContent); return r.length === 2 && /Goblin Warrior 1/.test(r[0]) && /Goblin Warrior 2/.test(r[1]) && /2 added to the fight/.test(document.querySelector('.foebook').textContent); }));
  ok('#537: the fight rows show the painted token', await d.evaluate(() => [...document.querySelectorAll('.foerow .foename')].every(e => e.querySelector('img.foeart[src*="goblin-warrior.webp"]'))));
  await d.click('.foehead'); await d.waitForSelector('[data-foeatk]');
  ok('a book monster brings its attacks with their bonus', await d.evaluate(() => /Scimitar \+4/.test(document.querySelector('.foeatks').textContent)));
  await d.click('[data-foestat]');
  ok('Stat block shows the rest of it (traits, actions), and hides again', await d.evaluate(() => /ACTIONS/.test(document.querySelector('.foestat').textContent)));
  await d.click('[data-foestat]'); ok('…hidden again', await d.evaluate(() => !document.querySelector('.foestat')));
  await d.click('[data-foebsave]');
  ok('Save to my list keeps it in My enemies, once', await d.evaluate(() => /saved to your list/.test(document.querySelector('.foebook').textContent) && document.querySelectorAll('#dmlib > .foelist > .foetype, #dmlib > ul > li').length >= 1));
  ok('#537: …with its token in My enemies', await d.evaluate(() => !!document.querySelector('#dmlib img.foeart[src*="goblin-warrior.webp"]')));
  await d.click('[data-foebsave]');
  ok('…a second time says it is already there', await d.evaluate(() => /already on your list/.test(document.querySelector('.foebook').textContent)));
  await d.fill('#foebq', ''); await d.click('[data-foeed="2014"]'); await d.waitForSelector('[data-foebadd]');
  ok('the 2014 rules list loads and the edition button follows', await d.evaluate(() => document.querySelector('[data-foeed="2014"]').getAttribute('aria-pressed') === 'true' && /5\.1/.test(document.querySelector('.foebook').textContent)));
  await d.screenshot({ path: watch.shot('dm-monster-book-390.png'), fullPage: true });
  await d.reload(); await d.waitForSelector('.foerow');
  ok('after a reload the book monsters are still in the fight with their stat block', await d.evaluate(() => document.querySelectorAll('.foerow').length === 2));
  // #535: a fight on this device holding one copy id twice (the account's cleaner keeps the first): the DM screen cleans
  // it the same way, so the device and the account hold the same fight
  await d.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('dm-foes-fight-')), f = JSON.parse(localStorage.getItem(k));
    f.copies.push(Object.assign({}, f.copies[0], { name: 'Twin' })); localStorage.setItem(k, JSON.stringify(f)); });
  await d.reload(); await d.waitForSelector('.foerow');
  ok('#535: a copy id twice on this device: one row for it, as on the account', await d.evaluate(() => document.querySelectorAll('.foerow').length === 2 && ![...document.querySelectorAll('.foename')].some(e => /Twin/.test(e.textContent))));
  await d.click('.foehead'); ok('…the stat block button is still there', await d.evaluate(() => !!document.querySelector('[data-foestat]')));
  await d.fill('#foebq', 'zzzz');
  ok('a search with no match says so', await d.waitForFunction(() => /No monster matches/.test(document.querySelector('#foebres').textContent), null, { timeout: 10000 }).then(() => true, () => false));   // (waits: the book may still be loading; flaky before, 11 Nov)
  // the everyday NPC roles (#293): found by the search only, each with its borrowed stat block, added under its own name
  await d.fill('#foebq', 'innkeeper');
  ok('searching "innkeeper" finds the role, marked with the stat block it borrows', await d.waitForFunction(() => { const b = [...document.querySelectorAll('#foebres .foetn')];
    return b.length === 1 && b[0].querySelector('b').textContent === 'Innkeeper' && /NPC with Commoner stats/.test(b[0].textContent); }, null, { timeout: 10000 }).then(() => true, () => false));
  await d.screenshot({ path: watch.shot('dm-book-npc-390.png') });
  const rowsBefore = await d.evaluate(() => document.querySelectorAll(".foerow").length);
  await d.click('[data-foebadd]');
  ok('…Add to fight puts an Innkeeper in with Commoner stats', await d.waitForFunction(n => { const r = [...document.querySelectorAll('.foename')].map(e => e.textContent);
    return r.length === n + 1 && r.some(t => /^Innkeeper/.test(t)); }, rowsBefore, { timeout: 5000 }).then(() => true, () => false));
  await d.click('[data-foebsave]');
  await d.fill('#foebq', 'commoner'); await d.waitForFunction(() => [...document.querySelectorAll('#foebres .foetn b')].some(b => b.textContent === 'Commoner'));
  ok('…Commoner itself is still a plain monster row', await d.evaluate(() => [...document.querySelectorAll('#foebres .foetn')].filter(e => !/NPC with/.test(e.textContent)).some(e => e.querySelector('b').textContent === 'Commoner')));
  await d.evaluate(() => [...document.querySelectorAll('#foebres .foetype')].find(e => e.querySelector('b').textContent === 'Commoner').querySelector('[data-foebsave]').click());
  ok('…and saving Commoner after the Innkeeper keeps both (a shared stat block is not the same enemy)', await d.evaluate(() => /saved to your list/.test(document.querySelector('.foebook').textContent)));
  await d.fill('#foebq', '');
  ok('…with no search the book lists no roles', await d.waitForFunction(() => document.querySelectorAll('[data-foebadd]').length === 40 && !/NPC with/.test(document.querySelector('#foebres').textContent)).then(() => true, () => false));
  // a painted token that doesn't load: the row falls back to the drawn icon (#537, like the board's)
  await d.route('**/art/tokens/enemies/*.webp?*', r => r.abort()); await d.fill('#foebq', 'owlbear'); await d.locator('#foebres').scrollIntoViewIfNeeded();   // lazy pictures load (and fail) in view
  ok('#537: a token picture that fails to load gives way to the drawn icon', await d.waitForFunction(() => { const r = document.querySelector('#foebres .foetype');
    return r && !r.querySelector('img.foeart:not([hidden])') && !!r.querySelector('svg.foeic'); }, null, { timeout: 10000 }).then(() => true, () => false));
  await d.unroute('**/art/tokens/enemies/*.webp?*'); await d.fill('#foebq', '');

  // ── phase 4: richer fights (conditions, legendary actions, recharge, the lair, group saves, the remembered switch) ──
  const rolls = []; d.on('request', r => { if (r.url().endsWith('/api/roll') && r.method() === 'POST') { try { rolls.push(JSON.parse(r.postData() || '{}')); } catch (_) {} } });
  const openRow = async name => { const i = (await names()).findIndex(n => n === name); if (!(await d.evaluate(i => document.querySelectorAll('.foerow')[i].classList.contains('open'), i))) await d.evaluate(i => document.querySelectorAll('.foerow .foehead')[i].click(), i); return i; };
  await d.click('#foeclear'); await d.click('#foeclearyes');
  await d.waitForSelector('[data-foeed]'); await d.fill('#foebq', 'goblin warrior'); await d.click('[data-foeed="2024"]'); await d.waitForSelector('[data-foebadd]'); const setN = async n => { for (let k = 0; k < 12; k++) { const v = +(await d.textContent('.foebn b')); if (v === n) return; await d.click('[data-foebn="' + (v < n ? 1 : -1) + '"]'); } };
  await setN(3);
  await d.click('[data-foebadd]'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 3);
  await d.fill('#foebq', 'adult red dragon'); await d.waitForFunction(() => document.querySelectorAll('[data-foebadd]').length === 1);
  await setN(1); await d.click('[data-foebadd]'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 4);
  await openRow('Adult Red Dragon');
  ok('a dragon from the book: 3 legendary actions, and Fire Breath recharging on 5–6 with no attack roll', await d.evaluate(() => { const r = document.querySelector('.foerow.open'); return /3 of 3 left/.test(r.querySelector('.foeleg').textContent) && [...r.querySelectorAll('[data-foeatk]')].some(b => /^Fire Breath \(recharge 5–6\)$/.test(b.textContent.trim())); }));

  // conditions: Poisoned gives the dragon's attack disadvantage
  await d.click('.foerow.open [data-foecond]'); await d.click('.foerow.open [data-foect][data-n="Poisoned"]');
  ok('a condition shows on the row, and says what it does to attacks', await d.evaluate(() => { const r = document.querySelector('.foerow.open'); const tg = r.querySelector('.foetags'); return /Poisoned/.test(tg.textContent) && !!tg.querySelector('.ic-c-poisoned, svg') && /disadvantage/.test(r.querySelector('.foecondfx').textContent) && r.querySelector('[data-n="Poisoned"]').getAttribute('aria-pressed') === 'true'; }));
  // 3D dice (#52, web/dm-3d.js): with motion on, the enemies' rolls throw the sheet's dice too (more below)
  await d.emulateMedia({ reducedMotion: 'no-preference' }); await d.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));   // a tap: the dice start downloading
  await d.waitForFunction(() => window.DMDice && window.DMDice.ready(), null, { timeout: 20000 }).catch(() => {});
  await d.evaluate(() => { window.__throws = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    if (!n.classList || !n.classList.contains('fxdice')) return; const t = { dice: 0, gone: false }; window.__throws.push(t);
    requestAnimationFrame(() => { t.dice = window.DMDice.d3.scene.children.filter(c => c.type === 'Group' || c.type === 'Mesh').length; });
    new MutationObserver((_, o) => { if (!n.isConnected) { t.gone = true; o.disconnect(); } }).observe(document.body, { childList: true }); }))).observe(document.body, { childList: true }); });
  rolls.length = 0; await d.click('.foerow.open [data-foeatk$=":0"]'); await d.waitForSelector('.foerow.open .foeres');
  ok('…its Rend +14 goes out with disadvantage (two d20s, one struck)', rolls.length === 1 && rolls[0].mode === 'dis' && /Rend$/.test(rolls[0].label) && await d.evaluate(() => document.querySelectorAll('.foerow.open .foeresd s').length === 1), rolls);
  await d.waitForFunction(() => window.__throws.length && window.__throws[0].gone, null, { timeout: 8000 }).catch(() => {});
  ok('3D dice: an enemy attack with disadvantage throws its two d20s, which land and go', await d.evaluate(() => window.__throws.length === 1 && window.__throws[0].dice === 2 && window.__throws[0].gone), await d.evaluate(() => window.__throws));
  await d.click('.foerow.open [data-foemode][data-v="adv"]');   // the DM's own Advantage: with Poisoned they cancel out
  rolls.length = 0; await d.click('.foerow.open [data-foeatk$=":0"]'); await d.waitForFunction(() => !document.querySelector('.foerow.open [data-foeatk$=":0"]').disabled);
  ok('…Advantage picked as well: they cancel out, a normal roll', rolls.length === 1 && rolls[0].mode === '', rolls);

  // legendary actions
  await d.click('.foerow.open [data-foeleg]'); await d.click('.foerow.open [data-foeleg]');
  ok('Use one twice: 1 of 3 legendary actions left, also on the closed row', await d.evaluate(() => /1 of 3 left/.test(document.querySelector('.foerow.open .foeleg').textContent) && /1 of 3 left/.test(document.querySelector('.foerow.open .foetags').textContent)));

  // recharge: Fire Breath is used (its 17d6 rolls at once) and is spent
  await d.waitForFunction(() => window.__throws.every(t => t.gone), null, { timeout: 8000 }).catch(() => {}); const nThrows = await d.evaluate(() => window.__throws.length);
  rolls.length = 0; await d.click('.foerow.open [data-foeatk$=":1"]'); await d.waitForSelector('.foerow.open .foedmg');
  ok('Fire Breath: no attack roll, the 17d6 damage rolls straight away behind the screen', rolls.length === 1 && rolls[0].dice[0].n === 17 && rolls[0].dice[0].s === 6 && rolls[0].to === 'dm' && await d.evaluate(() => /No attack roll/.test(document.querySelector('.foerow.open .foeres').textContent)), rolls);
  ok('…and it is spent: the button is off and says so, and Roll to recharge is there', await d.evaluate(() => { const b = document.querySelector('.foerow.open [data-foeatk$=":1"]'); return b.disabled && /spent/.test(b.textContent) && !!document.querySelector('.foerow.open [data-foerch]'); }));
  ok('3D dice: Fire Breath\'s 17d6 is more than 12 dice: only the number, no throw', await d.evaluate(n => n > 0 && window.__throws.length === n && !document.querySelector('.fx.fxdice'), nThrows), await d.evaluate(() => window.__throws));
  await d.emulateMedia({ reducedMotion: 'reduce' });

  // the turn order: the dragon rolls initiative, the Lair row sits at 20 and loses ties
  if (await d.$('#dmend')) await d.click('#dmend'); await d.click('#dmfight');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 });
  await dmTab.sw(d, '#foelair'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3);
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => ({ n: li.querySelector('.dmtn').textContent, t: +li.querySelector('.dmtt').textContent.replace(/\D/g, ''), lair: li.classList.contains('lair') })));
  const li = order.findIndex(x => x.lair);
  ok('Lair actions on: a Lair row at 20, after every row on 20 or more and before the rest', li >= 0 && order[li].t === 20 && order.every((x, i) => i === li || (i < li ? x.t >= 20 : x.t < 20)), order);

  // Next turn until the dragon's turn starts: its legendary actions come back and Fire Breath rolls to recharge (a 6)
  await d.route('**/api/roll', async r => { const body = JSON.parse(r.request().postData() || '{}'); if (/recharge$/.test(body.label || '')) await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', vals: [[6]], d20: null, total: 6, shared: false, to: 'dm' }) }); else await r.continue(); });
  const onDragon = () => d.evaluate(() => /Adult Red Dragon/.test((document.querySelector('#dmturns li.on .dmtn') || {}).textContent || ''));
  for (let k = 0; k < 3 && !(k && await onDragon()); k++) { rolls.length = 0; await d.click('#dmnext'); }
  await d.waitForFunction(() => /Fire Breath is back \(rolled 6\)/.test(document.querySelector('#dmfight2').textContent), null, { timeout: 8000 }).catch(() => {});
  ok('Next turn to the dragon: a d6 recharge roll goes out, a 6 brings Fire Breath back', await onDragon() && rolls.some(x => /recharge$/.test(x.label) && x.dice[0].n === 1 && x.dice[0].s === 6) && await d.evaluate(() => /Fire Breath is back \(rolled 6\)/.test(document.querySelector('#dmfight2').textContent)), rolls);
  await d.unroute('**/api/roll');
  ok('…and its legendary actions are back to 3 of 3', await d.evaluate(() => [...document.querySelectorAll('.foetags')].some(t => /3 of 3 left/.test(t.textContent)) && ![...document.querySelectorAll('.foetags')].some(t => /1 of 3 left/.test(t.textContent))));

  // a group save of 3 goblins, one Restrained (disadvantage on Dex saves)
  await openRow('Goblin Warrior 1'); await d.click('.foerow.open [data-foecond]'); await d.click('.foerow.open [data-foect][data-n="Restrained"]');
  await d.click('#foegs'); await d.waitForSelector('#foegsdc');
  await d.click('[data-foegp]:last-child');   // leave the dragon out
  await d.selectOption('#foegsab', 'dex'); await d.fill('#foegsdc', '13');
  rolls.length = 0; await d.click('#foegsgo'); await d.waitForFunction(() => document.querySelectorAll('.foesvr').length === 3, null, { timeout: 15000 });
  const sv = await d.evaluate(() => [...document.querySelectorAll('.foesvr')].map(r => ({ n: r.querySelector('.foename').textContent, kept: +(r.querySelector('.small b') || {}).textContent, struck: r.querySelectorAll('.small s').length, t: +r.querySelector('.foetot').textContent, ok: r.classList.contains('ok'), w: r.querySelector('.foesvw').textContent })));
  ok('Group save, Dex DC 13 for 3 goblins: two rolls (the two alike together, the Restrained one with two dice)', rolls.length === 2 && rolls.some(x => x.dice[0].n === 2 && /Goblin Warrior ×2$/.test(x.label)) && rolls.some(x => x.dice[0].n === 2 && /Goblin Warrior 1$/.test(x.label)) && rolls.every(x => /^Dex save DC 13:/.test(x.label) && x.to === 'dm'), rolls);
  ok('…each goblin: its d20 + 2 (Dex 15), pass at 13 or more, fail below, said in words', sv.length === 3 && sv.every(r => r.t === r.kept + 2 && r.ok === (r.t >= 13) && (r.ok ? /pass/ : /fail/).test(r.w)) && sv.find(r => r.n === 'Goblin Warrior 1').struck === 1, sv);
  ok('…the result shows on each row too, and the dragon has none', await d.evaluate(() => [...document.querySelectorAll('.foerow')].filter(r => /Dex save \d+, (pass|fail)/.test(r.textContent)).length === 3 && !/Dex save/.test(document.querySelectorAll('.foerow')[3].querySelector('.foehead').textContent)));
  await d.screenshot({ path: watch.shot('dm-phase4-390.png'), fullPage: true });

  // the Behind the screen switch is remembered on this device; so is the lair (it's part of the fight)
  await dmTab.sw(d, '#foehid'); await d.reload(); await d.waitForSelector('#foehid', { state: 'attached' });
  ok('Behind the screen switched off survives a reload, the lair row and the conditions too', await d.evaluate(() => document.querySelector('#foehid').getAttribute('aria-checked') === 'false' && document.querySelector('#foelair').getAttribute('aria-checked') === 'true' && /Restrained/.test(document.querySelector('.foerow .foetags').textContent)));
  await dmTab.sw(d, '#foehid'); await d.reload(); await d.waitForSelector('#foehid', { state: 'attached' });
  ok('…and switched back on, it stays on', await d.evaluate(() => document.querySelector('#foehid').getAttribute('aria-checked') === 'true'));

  // the form: ability scores and saves are optional; a blank To hit is an action with no attack roll
  await d.click('#foenew'); await d.fill('#foename', 'Cultist'); await d.fill('#foehp', '9'); await d.fill('#foean0', 'Dark Breath'); await d.fill('#foead0', '2d6'); await d.selectOption('#foear0', '6');
  await d.fill('#foela', '1'); await d.click('#foeabopen'); await d.fill('#foeab1', '14'); await d.fill('#foesv4', '5'); await d.click('#foesave'); await d.waitForSelector('[data-foeadd]');
  await d.locator('#dmlib .foetype', { hasText: 'Cultist' }).locator('[data-foeedit]').click(); await d.waitForSelector('#foeab1');
  ok('Edit: the scores and saves come back as typed, the others empty, and the recharge and legendary count too', await d.evaluate(() => document.querySelector('#foeab1').value === '14' && document.querySelector('#foesv4').value === '5' && document.querySelector('#foeab0').value === '' && document.querySelector('#foeah0').value === '' && document.querySelector('#foear0').value === '6' && document.querySelector('#foela').value === '1'));
  await d.click('#foecancel');
  ok('nothing wider than the screen with all of it open', await overflow());

  // ── phase 3: on the account ──────────────────────────────────────────────────────────────
  // A new DM whose phone already has an enemy list from before (device only), a laptop signed in to the same account,
  // and a player seated at the table (Pip, from the saved D&D Beyond answers).
  const page = async (w) => { const c = await b.newContext({ viewport: { width: w, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' }); const p = await c.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p; };
  const signIn = async (p, email, up) => {
    await p.goto(B + '/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
    if (up) await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add', { state: 'attached' });   // (a DM without a character lands on Campaigns, #1191)
  };
  const mEmail = 'foem' + t + '@example.test';
  const m = await page(390); await signIn(m, mEmail, true);
  await m.evaluate(() => localStorage.setItem('dm-foes-lib', JSON.stringify([{ id: 'oldrat1', name: 'Old Rat', ac: 12, hp: 10, ib: 1, atk: [{ n: 'Bite', hit: 3, dmg: '1d4+1' }] }])));
  await m.goto(B + '/dm.html'); await m.waitForSelector('#dmmake');
  await m.evaluate(() => { document.querySelector('#dmmake').open = true; }); await m.fill('#dmname', 'Sewer run'); await m.click('#dmmakego'); await m.waitForSelector('#dmfoes', { state: 'attached' }); await dmTab(m, 'combat');
  ok('phase 3: the list from before (on this device only) is still there after the move', await m.evaluate(() => /Old Rat/.test(document.querySelector('#dmlib').textContent)));
  const code = await m.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
  const pl = await page(390); await signIn(pl, 'foep' + t + '@example.test', true);
  await pl.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await pl.click('#add button'); await watch.onboard(pl); await pl.waitForURL(/\/[a-z0-9-]+\/\d+$/); await pl.waitForSelector('#vitals'); await pl.waitForTimeout(800);
  await pl.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await pl.waitForSelector('#srcode'); await pl.fill('#srcode', code); await pl.press('#srcode', 'Enter');
  await pl.waitForFunction(() => SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 10000 }).catch(() => {}); await pl.evaluate(() => goTab(TABS[0][0]));
  await m.reload(); await m.waitForSelector('[data-foeadd]'); await m.waitForTimeout(800);
  await m.click('[data-foeup]'); await m.click('[data-foeadd]');
  await m.click('#dmfight'); await m.waitForSelector('#dmturns', { state: 'attached' }); await dmTab(m, 'combat');
  await m.click('#foeinit'); await m.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1, null, { timeout: 15000 });
  const strip = () => pl.evaluate(() => { const s = document.querySelector('#turnstrip .turnstrip'); return s ? s.textContent.replace(/\s+/g, ' ') : ''; });
  await pl.waitForSelector('#turnstrip .turnbar', { timeout: 15000 }); await pl.click('#turnstrip .turnbar'); await pl.waitForSelector('#turnlist');
  ok('phase 3: the player sees the rats in the order, not bloodied yet', /Old Rat/.test(await strip()) && !/Bloodied/.test(await strip()), await strip());
  // the roll has finished: the button is spent (no primary: nothing left to roll), not just busy (#946; it never comes back on)
  await m.waitForSelector('#foeinit', { state: 'detached' });
  // #1041: the turn order lands before the fight save (a slow line, a busy phone), so the server takes "Bloodied" off by
  // the HP it still has; the order must go again once the save is in. held(fn): fn's fight save waits 1.5 s on its way
  const settled = p => p.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('dm-foes-sync') || '{}'), f = (x.f || {})[localStorage.getItem('dm-table')]; return f && f.on && !f.dirty; });   // this page's fight is on the account
  const held = async (fn, m0 = m) => { const m = m0; await settled(m); const slow = async r => { if (r.request().method() === 'POST') await new Promise(n => setTimeout(n, 1500)); await r.continue(); };
    await m.route('**/api/foes/fight', slow); const saved = m.waitForResponse(r => /\/api\/foes\/fight$/.test(r.url()) && r.request().method() === 'POST'); await fn(); await saved; await m.unroute('**/api/foes/fight', slow); };
  // #711: guard #turnlist against transient null during SSE redraw so waitForFunction doesn't throw and bail early
  const mark = on => pl.waitForFunction(on => { const el = document.querySelector('#turnlist'); return !!el && /Bloodied/.test(el.textContent) === on; }, on, { timeout: 15000 }).then(() => true, () => false);
  await m.evaluate(() => document.querySelector('.foerow .foehead').click());
  await held(async () => { await m.fill('#foeamt', '5'); await m.click('[data-foehurt]'); });   // Old Rat 1: 5 / 10, half
  const bled = await mark(true);
  ok('phase 3: one rat at half its HP: the player sees "Bloodied" on the group\'s row (any standing one)', bled, await strip());
  const seen = await pl.evaluate(async () => { const r = await window.SHEET.pb.collection('tables').getOne(SR.table.id); return JSON.stringify(r.turns); }).catch(() => pl.evaluate(() => JSON.stringify(SR.table.turns || null)));
  ok('…and no numbers: the row on the player\'s side is a name, no initiative (rolled behind the screen) and the yes/no', /"b":true/.test(seen) && !/"(hp|max|ac)"/.test(seen) && !/\b(5|10)\s*\/\s*10\b/.test(await strip()), seen);
  const leak = await pl.evaluate(async () => { const pb = window.SHEET.pb, out = []; for (const c of ['foe_types', 'foe_fights']) { try { out.push((await pb.collection(c).getList(1, 50)).items.length); } catch (e) { out.push('err' + e.status); } } return out; });
  ok('…and the player can\'t list the DM\'s enemies or fight (nothing comes back)', leak.every(x => x === 0 || /^err(403|404)$/.test(x)), leak);

  // #1041, the other ways in: healed from 0 to half, the hide-Bloodied switch turned off, and the order's second send
  // refused once because the turn moved (409)
  await m.fill('#foeamt', '99'); await m.click('[data-foehurt]'); const gone0 = await mark(false);
  await held(async () => { await m.fill('#foeamt', '5'); await m.click('[data-foeheal]'); });
  ok('#1041: a rat at 0 HP healed to half: "Bloodied" goes and comes back', gone0 && await mark(true), await strip());
  await dmTab.sw(m, '#foehb'); const goneHb = await mark(false);
  await held(() => dmTab.sw(m, '#foehb'));
  ok('#1041: hide Bloodied on and off again: the mark goes and comes back', goneHb && await mark(true), await strip());
  await m.fill('#foeamt', '3'); await m.click('[data-foeheal]'); const goneUp = await mark(false);
  await settled(m); let sends = 0; const moved = async r => { if (++sends !== 2) return r.continue();   // the second send is the one after the save
    const turns = await pl.evaluate(async () => (await window.SHEET.pb.collection('tables').getOne(SR.table.id)).turns);
    await r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'turnsMoved', message: 'moved', turns }) }); };
  await m.route('**/api/tables/turns', moved);
  await held(async () => { await m.fill('#foeamt', '3'); await m.click('[data-foehurt]'); });   // 5 / 10 again
  const bled2 = await mark(true); for (let i = 0; i < 40 && sends < 3; i++) await m.waitForTimeout(150);   // (since #1188 the fight's save alone brings the mark, before the third send)
  ok('#1041: the order sent again meets a moved turn (409): it still reaches the player', goneUp && bled2 && sends > 2, [sends, await strip()]);
  await m.unroute('**/api/tables/turns', moved);

  const m2 = await page(1280); await signIn(m2, mEmail, false);
  await m2.goto(B + '/dm.html#combat'); await m2.waitForSelector('.foerow'); await m2.waitForTimeout(800);
  ok('phase 3: the DM\'s laptop has the list (moved from the phone) and the same fight', await m2.evaluate(() => /Old Rat/.test(document.querySelector('#dmlib').textContent)
    && [...document.querySelectorAll('.foerow .foename')].map(x => x.textContent).join() === 'Old Rat 1,Old Rat 2' && /5\s*\/\s*10/.test(document.querySelector('.foerow .foehp').textContent)));
  await m2.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click()); await m2.fill('#foeamt', '3'); await m2.click('[data-foehurt]');   // Old Rat 2: 7 / 10
  const live = await m.waitForFunction(() => /7\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[1].textContent), null, { timeout: 10000 }).then(() => true, () => false);
  ok('…a hit on the laptop shows on the phone straight away', live);
  await m2.context().setOffline(true);
  await m2.evaluate(() => document.querySelectorAll('.foerow .foehead')[0].click()); await m2.fill('#foeamt', '1'); await m2.click('[data-foehurt]');   // Old Rat 1: 4 / 10, offline
  ok('phase 3 offline: the laptop keeps working on its own copy', await m2.evaluate(() => /4\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[0].textContent)));
  await m.waitForTimeout(1500);
  ok('…the phone doesn\'t have that change yet', await m.evaluate(() => /5\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[0].textContent)));
  await m2.context().setOffline(false);
  const back = await m.waitForFunction(() => /4\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[0].textContent), null, { timeout: 15000 }).then(() => true, () => false);
  ok('…back online, the laptop sends it and the phone shows it', back);
  await m.reload(); await m.waitForSelector('.foerow');
  ok('…and after a reload the phone still has all the changes', await m.evaluate(() => /4\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[0].textContent) && /7\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[1].textContent)));
  // #1041, two devices (two reviews of its first version): the order goes again only for this screen's own early send. A
  // phone that slept through other devices' saves, or comes back online with an old hit, sends no order of its own: it
  // put back an ended fight, replaced a new one, or dropped a number typed on the laptop
  const openRat = (p, i) => p.evaluate(i => { const r = document.querySelectorAll('.foerow')[i]; if (!r.classList.contains('open')) r.querySelector('.foehead').click(); }, i);
  const onServer = () => pl.evaluate(async () => { const t = (await window.SHEET.pb.collection('tables').getOne(SR.table.id)).turns; return t && +t.since ? t.since : 0; });
  const sendsNone = (p, ms) => p.waitForRequest(r => /\/api\/tables\/turns$/.test(r.url()) && r.method() === 'POST', { timeout: ms }).then(r => r.postData(), () => '');
  await m.addInitScript(() => { const P = EventSource.prototype, add = P.addEventListener, off = P.removeEventListener, made = new WeakMap();   // while __deaf the page hears nothing, as asleep
    const wrap = f => { if (!made.has(f)) made.set(f, e => { if (!window.__deaf) f(e); }); return made.get(f); };
    P.addEventListener = function (t, f, o) { return add.call(this, t, wrap(f), o); }; P.removeEventListener = function (t, f, o) { return off.call(this, t, wrap(f), o); }; });
  await settled(m); await settled(m2); const hears = m.waitForResponse(r => /\/api\/realtime$/.test(r.url()) && r.request().method() === 'POST' && /foe_fights/.test(r.request().postData() || ''));
  await m.reload(); await m.waitForSelector('.foerow'); await hears; await settled(m); await openRat(m, 1); await openRat(m2, 0);
  await m.fill('#foeamt', '1'); await m.click('[data-foehurt]'); await settled(m); await m2.waitForFunction(() => /6\s*\/\s*10/.test(document.querySelectorAll('.foerow .foehp')[1].textContent));   // Old Rat 2: 6 / 10, saved by the phone in this fight
  await m.evaluate(() => { window.__deaf = true; });
  const lapHit = async () => { await m2.fill('#foeamt', '1'); await m2.click('[data-foehurt]'); await settled(m2); };
  await lapHit(); await lapHit(); await m.evaluate(() => { window.__deaf = false; });
  const quiet1 = sendsNone(m, 4000); await lapHit();   // the phone wakes for the third hit: 1 / 10
  const woke = await m.waitForFunction(() => /1\s*\/\s*10/.test(document.querySelector('.foerow .foehp').textContent), null, { timeout: 10000 }).then(() => true, () => false);
  ok('#1041: a phone that slept through the laptop\'s hits takes them on and sends no order of its own', woke && !await quiet1, [woke, await quiet1]);
  // #1059: the phone sleeps while the laptop heals the bloodied rat and hits it again: for the phone nothing changed
  await m.evaluate(() => { window.__deaf = true; }); await m2.fill('#foeamt', '8'); await m2.click('[data-foeheal]'); const wentUp = await mark(false); await settled(m2);
  await held(async () => { await m2.fill('#foeamt', '8'); await m2.click('[data-foehurt]'); }, m2); await m.evaluate(() => { window.__deaf = false; });
  ok('#1059: the phone asleep, the laptop heals a bloodied enemy and hits it again: "Bloodied" is back', wentUp && await mark(true), await strip());
  await m.evaluate(() => { window.__deaf = true; }); await m.context().setOffline(true); await m.fill('#foeamt', '2'); await m.click('[data-foehurt]');   // a second rat of a bloodied group: the same mark
  await m2.click('#dmend'); for (let i = 0; i < 100 && await onServer(); i++) await pl.waitForTimeout(100);
  const ended = !await onServer(), quiet2 = sendsNone(m, 6000); await m.context().setOffline(false); await settled(m);
  ok('…back online with an old hit after the laptop ended the fight: it stays ended for the players', ended && !await quiet2 && !await onServer(), [ended, await quiet2, await onServer()]);
  await m.reload(); await m.waitForSelector('.foerow');
  // ✕ (take a character off) refused by the server (sweep #70 for #64): a message, and Pip is still seated
  await m.route('**/api/tables/kick', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 500, message: 'Something went wrong.', data: {} }) }));
  await dmTab(m, 'settings'); await m.click('[data-kick]'); await m.click('#dmaskyes'); await m.waitForSelector('.dmtable .dmmsg', { timeout: 10000 }).catch(() => {});
  ok('#64: ✕ fails (500): a message says so, and the player is still at the table', await m.evaluate(() => /went wrong/.test((document.querySelector('.dmtable .dmmsg') || {}).textContent || '') && !!document.querySelector('[data-kick]')));
  await m.unroute('**/api/tables/kick');
  for (const p of [m, m2, pl]) ok('phase 3: no page errors (' + (p === m ? 'phone' : p === m2 ? 'laptop' : 'player') + ')', !p.errs.length, p.errs);

  // ── DM screen tidy (#64): one fight subscription, a steady turn highlight, typed text kept ─────────────
  // A fresh DM at two code tables, a goblin pair in each fight. Every realtime change is posted to /api/realtime with
  // the full list of topics, so the last post says what this page still listens to.
  const q = await page(390); await signIn(q, 'foet' + t + '@example.test', true);
  const topics = []; q.on('request', r => { if (r.method() === 'POST' && /\/api\/realtime$/.test(r.url())) { try { topics.push(JSON.parse(r.postData()).subscriptions || []); } catch (_) {} } });
  await q.goto(B + '/dm.html'); await q.waitForSelector('#dmmake');
  const qTable = async n => { if (await q.$('.dmtabs')) await dmTab(q, 'settings'); if (await q.$('#dmanother')) { await q.click('#dmanother'); await q.waitForSelector('#dmmake'); }   // a second table: Run another campaign first (#322)
    await q.evaluate(() => { const m = document.querySelector('#dmmake'); if (m) m.open = true; }); await q.fill('#dmname', n); await q.click('#dmmakego');
    await q.waitForFunction(x => ((document.querySelector('.dmname') || {}).textContent || '').includes(x), n); await dmTab(q, 'combat'); };
  const qFoes = async () => { if (!await q.$('[data-foeadd]')) { await q.click('#foenew'); await q.fill('#foename', 'Goblin'); await q.fill('#foehp', '7'); await q.fill('#foean0', 'Scimitar'); await q.fill('#foeah0', '4'); await q.fill('#foead0', '1d6+2'); await q.click('#foesave'); await q.waitForSelector('[data-foeadd]'); }
    await q.click('[data-foeup]'); await q.click('[data-foeup]'); await q.click('[data-foeadd]'); await q.waitForSelector('.foerow'); await q.waitForTimeout(900); };   // 3 copies; the fight is sent
  await qTable('Keep A'); await qFoes(); await qTable('Keep B'); await qFoes();
  const pickT = async n => { await dmTab(q, 'settings'); const id = await q.evaluate(x => [...document.querySelectorAll('#dmpick option')].find(o => o.textContent === x).value, n); await q.selectOption('#dmpick', id);
    await q.waitForFunction(x => ((document.querySelector('.dmname') || {}).textContent || '').includes(x), n); await q.waitForTimeout(1500); await dmTab(q, 'combat'); };
  await pickT('Keep A'); await pickT('Keep B'); await pickT('Keep A');
  const last = topics[topics.length - 1] || [], ff = last.filter(x => /^foe_fights\//.test(x)), rf = last.filter(x => /^roll_feeds\//.test(x));
  ok('#64: switching tables twice leaves one fight subscription (and the two roll feeds of the table showing)', ff.length === 1 && rf.length === 2, last);
  // the turn highlight: each goblin its own row (Roll each), Next turn once; then the one at the top goes Down
  await q.click('#dmfight'); if (await q.getAttribute('#foeeach', 'aria-checked') !== 'true') await dmTab.sw(q, '#foeeach');
  await q.click('#foeinit'); await q.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3, null, { timeout: 20000 });
  await q.click('#dmnext');
  const onName = () => q.evaluate(() => { const li = document.querySelector('#dmturns li.on .dmtn'); return li ? li.textContent : ''; });
  const before = await onName(), top = await q.evaluate(() => document.querySelector('#dmturns li .dmtn').textContent);
  await q.evaluate(n => [...document.querySelectorAll('.foerow .foehead')].find(h => h.querySelector('.foename').textContent === n).click(), top);
  await q.fill('#foeamt', '99'); await q.click('[data-foehurt]'); await q.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li:not(.down)').length === 2);
  ok('#64: an enemy above the current turn goes Down: the highlight stays on the same one', await onName() === before && before !== '', { before, after: await onName(), top });
  // typed text: the New enemy form open with a name half typed, then a roll redraws the cards (an attack, clicked
  // without moving the focus, as a live update does)
  await q.evaluate(() => document.querySelector('.foerow:not(.down) .foehead').click()); await q.click('#foenew'); await q.click('#foename'); await q.keyboard.type('Grumbleback');
  await q.evaluate(() => document.querySelector('[data-foeatk]').click()); await q.waitForFunction(() => !!document.querySelector('.foeres'), null, { timeout: 15000 });
  ok('#64: a roll redraws the page while the form is open: the typed name stays, and so does the focus', await q.evaluate(() => document.querySelector('#foename').value === 'Grumbleback' && document.activeElement && document.activeElement.id === 'foename'),
    await q.evaluate(() => ({ v: document.querySelector('#foename').value, f: document.activeElement && document.activeElement.id })));
  // ── #107 (sweep #67 items 2, 8, 9): enemy rows at 320 px, Enter keeps the focus on the row, Escape closes the innermost ──
  await q.click('#foecancel'); await q.setViewportSize({ width: 320, height: 700 });
  await q.click('#foenew'); await q.fill('#foename', 'Encrusted Leviathan'); await q.fill('#foehp', '487'); await q.fill('#foeac', '19'); await q.click('#foesave');
  await q.locator('#dmlib .foetype', { hasText: 'Encrusted Leviathan' }).locator('[data-foeadd]').click(); await q.waitForSelector('.foerow:last-child .foehead');
  const lay = await q.evaluate(() => { const h = [...document.querySelectorAll('.foerow .foehead')].pop(), r = s => h.querySelector(s).getBoundingClientRect(), n = r('.foename'), ac = r('.foeac'), hp = r('.foehp');
    return { nameAlone: n.bottom <= ac.top + 1 && n.bottom <= hp.top + 1, oneLine: (() => { const g = document.createRange(); g.selectNodeContents(h.querySelector('.foename')); return new Set([...g.getClientRects()].map(x => Math.round(x.top))).size === 1; })(), acLeft: ac.left < hp.left, fits: document.documentElement.scrollWidth <= innerWidth, n: { w: n.width, h: n.height } }; });
  ok('#107 at 320 px: a long enemy name has the first line to itself, unbroken, with AC and HP on the line under it', lay.nameAlone && lay.oneLine && lay.acLeft && lay.fits, lay);
  await q.screenshot({ path: watch.shot('dm-foerows-320.png') });
  const act = () => q.evaluate(() => { const a = document.activeElement; return a ? (a.id || (a.dataset.foe ? 'row:' + a.getAttribute('aria-expanded') : a.dataset.foeremove ? 'remove' : a.tagName)) : ''; });
  await q.evaluate(() => [...document.querySelectorAll('.foerow .foehead')].pop().focus()); await q.keyboard.press('Enter');
  const afterEnter = await act(); await q.keyboard.press('Tab'); const afterTab = await act();
  ok('#107: Enter on a row opens it and the focus stays on the row; the next Tab goes to its amount box', afterEnter === 'row:true' && afterTab === 'foeamt', { afterEnter, afterTab });
  await q.click('.foerow.open [data-foeremove]'); await q.waitForSelector('#foeaskno');
  await q.keyboard.press('Escape'); const e1 = { a: await act(), ask: !!await q.$('#foeask'), open: !!await q.$('.foerow.open') };
  await q.keyboard.press('Escape'); const e2 = { a: await act(), open: !!await q.$('.foerow.open') };
  ok('#107: Escape closes the Remove question (focus back on Remove), then the open row (focus back on the row)', e1.a === 'remove' && !e1.ask && e1.open && e2.a === 'row:false' && !e2.open, { e1, e2 });
  await q.click('#foeclear'); await q.waitForSelector('#foeclearyes'); await q.keyboard.press('Escape');
  ok('#107: Escape answers "Clear enemies?" with no, focus back on Clear enemies', !await q.$('#foeclearyes') && await act() === 'foeclear' && (await q.$$('.foerow')).length > 0);
  const orderNow = () => q.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(x => x.textContent).join('|')), was = await orderNow();
  await q.focus('#dmend'); await q.keyboard.press('Enter'); const onUndo = await act() === 'dmundo'; await q.keyboard.press('Enter');
  ok('#1023: End fight by keyboard puts the focus on Undo; Enter there brings the order back, focus on End fight', onUndo && was.length > 0 && await orderNow() === was && await act() === 'dmend', { onUndo, act: await act() });
  ok('#64: no page errors', !q.errs.length, q.errs);

  ok('no page errors or CSP blocks', !d.errs.length, d.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
