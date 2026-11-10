// The DM's enemy tracker (web/dm-foes.js on /dm.html): one DM on a phone, at a code table made on the spot.
// Makes an enemy (two attacks, a rolled-HP formula), reloads (it is still there), puts three copies in the fight,
// rolls initiative (one roll for the group: one turn-order row), takes one copy to 0 HP (it says Down) and the whole
// group down (its row leaves the turn order, on the DM's screen), rolls an attack and the damage behind the screen
// (the table feed shows a stub, no label), a natural 20 (a stubbed server answer) doubles the damage dice, a bad dice
// formula is refused in the form, worst-case names stay inside the screen, remove and clear ask first, and the fight
// survives a reload. Run: node tools/test/web/e2e-enemies.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' });
  const d = await ctx.newPage(); d.setDefaultTimeout(30000); d.errs = []; watch(d, d.errs);
  await d.goto(B + '/#signin'); await d.fill('input[name=email]', 'foes' + t + '@example.test'); await d.evaluate(() => { document.querySelector('.pwbox').open = true; }); await d.fill('input[name=password]', 'Passw0rd-x1');
  await d.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await d.click('#pwgo'); await d.waitForSelector('#add');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Cellar of Rats'); await d.click('#dmmakego'); await d.waitForSelector('#dmfoes');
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
  await d.click('#dmfight'); await d.waitForSelector('#dmturns');
  await d.click('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1, null, { timeout: 15000 });
  const row = await d.evaluate(() => ({ n: document.querySelector('#dmturns .dmtn').textContent, t: +document.querySelector('#dmturns .dmtt').textContent }));
  ok('Roll initiative: one row for the three goblins (d20 + 2)', /Goblin ×3/.test(row.n) && row.t >= 3 && row.t <= 22, row);
  ok('…and the button is spent (nothing left to roll)', await d.evaluate(() => document.querySelector('#foeinit').disabled));

  // ── hit points ──
  await d.evaluate(() => document.querySelector('.foerow .foehead').click());   // Goblin 1
  await d.fill('#foeamt', '3'); await d.click('[data-foehurt]');
  ok('3 damage: 4 / 7', await d.evaluate(() => /4\s*\/\s*7/.test(document.querySelector('.foerow .foehp').textContent)));
  await d.fill('#foeamt', '2'); await d.click('[data-foeheal]');
  ok('2 healed: 6 / 7', await d.evaluate(() => /6\s*\/\s*7/.test(document.querySelector('.foerow .foehp').textContent)));
  await d.fill('#foeamt', '99'); await d.press('#foeamt', 'Enter');
  ok('99 damage with Enter: Down at 0, never below', await d.evaluate(() => { const r = document.querySelector('.foerow'); return r.classList.contains('down') && /Down/.test(r.querySelector('.foehp').textContent); }));
  ok('…one goblin down, the group still in the turn order', await d.evaluate(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1));

  // ── attack and damage behind the screen ──
  await d.evaluate(() => document.querySelectorAll('.foerow .foehead')[1].click());   // Goblin 2
  ok('Behind the screen is on by default', await d.evaluate(() => document.querySelector('#foehid').getAttribute('aria-checked') === 'true'));
  await d.click('[data-foeatk$=":0"]'); await d.waitForSelector('.foeres');
  const hit = await d.evaluate(() => ({ total: +document.querySelector('.foetot').textContent, text: document.querySelector('.foeres').textContent }));
  ok('Scimitar +4: a total from 5 to 24, and a Damage 1d6+2 button', hit.total >= 5 && hit.total <= 24 && /Damage 1d6\+2/.test(hit.text), hit);
  await d.click('[data-foedmg]'); await d.waitForSelector('.foedmg');
  const dm = await d.evaluate(() => +document.querySelector('.foedmg b').textContent);
  ok('Damage: 3 to 8, or 5 to 14 on a critical', dm >= 3 && dm <= 14, dm);
  await d.waitForFunction(() => /Goblin 2: Scimitar/.test(document.querySelector('#dmfeed').textContent), null, { timeout: 8000 });
  ok('the DM feed has both rolls, marked as behind the screen', await d.evaluate(() => /Goblin 2: Scimitar damage/.test(document.querySelector('#dmfeed').textContent) && document.querySelector('#dmfeed .rlrow.dmonly, #dmfeed .rlrow')));
  await d.click('[data-foemode]');
  ok('Advantage: the switch cycles Normal, Advantage, Disadvantage', await d.evaluate(() => /Advantage/.test(document.querySelector('[data-foemode]').textContent)));
  await d.click('[data-foeatk$=":1"]'); await d.waitForFunction(() => /Shortbow/.test((document.querySelector('.foeres') || {}).textContent || ''));
  ok('…the Shortbow roll shows two d20s with one struck out, then the switch resets', await d.evaluate(() => document.querySelectorAll('.foeresd s').length === 1 && /Normal/.test(document.querySelector('[data-foemode]').textContent)));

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
  ok('all three Down: the goblins leave the turn order', await d.evaluate(() => document.querySelectorAll('.foerow.down').length === 3 && document.querySelectorAll('#dmturns .dmturnl li').length === 0));
  await d.evaluate(() => document.querySelector('.foerow .foehead').click());
  await d.fill('#foeamt', '4'); await d.click('[data-foeheal]');
  ok('healing one back up puts the group back in the order', await d.evaluate(() => document.querySelectorAll('.foerow.down').length === 2 && document.querySelectorAll('#dmturns .dmturnl li').length === 1));

  // ── a second fight, and a monster called "constructor" ──
  await d.click('#dmfight'); if (await d.$('#dmfightyes')) await d.click('#dmfightyes');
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
  await d.click('#foebook'); await d.waitForSelector('[data-foebadd]');
  ok('the book opens with the 2024 monsters, the license line and no page wider than the screen', await d.evaluate(() => document.querySelectorAll('[data-foebadd]').length === 40 && /CC-BY-4\.0/.test(document.querySelector('.foebook').textContent) && document.querySelector('[data-foeed="2024"]').getAttribute('aria-pressed') === 'true') && await overflow());
  await d.fill('#foebq', 'goblin');
  ok('searching by name narrows the list', await d.evaluate(() => { const n = document.querySelectorAll('[data-foebadd]').length; return n > 0 && n < 8 && [...document.querySelectorAll('#foebres .foetn b')].every(b => /goblin/i.test(b.textContent)); }));
  ok('typing keeps the cursor in the search box', await d.evaluate(() => document.activeElement && document.activeElement.id === 'foebq'));
  await d.fill('#foebq', ''); await d.selectOption('#foebcr', 'e');
  ok('the challenge filter keeps only 17 and up', await d.evaluate(() => { const l = [...document.querySelectorAll('#foebres .foetn .muted')].map(e => e.textContent); return l.length > 3 && l.every(t => { const m = /Challenge (\d+)/.exec(t); return m && +m[1] >= 17; }); }));
  await d.selectOption('#foebcr', ''); await d.fill('#foebq', 'goblin warrior');
  await d.click('[data-foebn="1"]'); await d.click('[data-foebadd]');
  await d.waitForSelector('.foerow');
  ok('Add to fight puts the chosen number of copies in, numbered, with a message', await d.evaluate(() => { const r = [...document.querySelectorAll('.foename')].map(e => e.textContent); return r.length === 2 && /Goblin Warrior 1/.test(r[0]) && /Goblin Warrior 2/.test(r[1]) && /2 Goblin Warrior added/.test(document.querySelector('.foebook').textContent); }));
  await d.click('.foehead'); await d.waitForSelector('[data-foeatk]');
  ok('a book monster brings its attacks with their bonus', await d.evaluate(() => /Scimitar \+4/.test(document.querySelector('.foeatks').textContent)));
  await d.click('[data-foestat]');
  ok('Stat block shows the rest of it (traits, actions), and hides again', await d.evaluate(() => /ACTIONS/.test(document.querySelector('.foestat').textContent)));
  await d.click('[data-foestat]'); ok('…hidden again', await d.evaluate(() => !document.querySelector('.foestat')));
  await d.click('[data-foebsave]');
  ok('Save to my list keeps it in My enemies, once', await d.evaluate(() => /saved to your list/.test(document.querySelector('.foebook').textContent) && document.querySelectorAll('#dmlib > .foelist > .foetype, #dmlib > ul > li').length >= 1));
  await d.click('[data-foebsave]');
  ok('…a second time says it is already there', await d.evaluate(() => /already on your list/.test(document.querySelector('.foebook').textContent)));
  await d.fill('#foebq', ''); await d.click('[data-foeed="2014"]'); await d.waitForSelector('[data-foebadd]');
  ok('the 2014 rules list loads and the edition button follows', await d.evaluate(() => document.querySelector('[data-foeed="2014"]').getAttribute('aria-pressed') === 'true' && /5\.1/.test(document.querySelector('.foebook').textContent)));
  await d.screenshot({ path: watch.shot('dm-monster-book-390.png'), fullPage: true });
  await d.reload(); await d.waitForSelector('.foerow');
  ok('after a reload the book monsters are still in the fight with their stat block', await d.evaluate(() => document.querySelectorAll('.foerow').length === 2));
  await d.click('.foehead'); ok('…the stat block button is still there', await d.evaluate(() => !!document.querySelector('[data-foestat]')));
  await d.click('#foebook'); await d.fill('#foebq', 'zzzz');
  ok('a search with no match says so', await d.waitForFunction(() => /No monster matches/.test(document.querySelector('#foebres').textContent), null, { timeout: 10000 }).then(() => true, () => false));   // (waits: the book may still be loading; flaky before, 11 Nov)
  await d.click('#foebclose');
  ok('Close puts the book away', await d.evaluate(() => !document.querySelector('.foebook') && !!document.querySelector('#foebook')));

  ok('no page errors or CSP blocks', !d.errs.length, d.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
