// The co-DM's DM screen on the page (#419, Menno 27 Nov: the co-DM gets the DM screen, not the DM journal; web/dm.js,
// web/dm-foes.js). The server rules are pinned by tools/test/web/codmscreentest.py; this checks what three people at a
// table see. The DM (laptop) makes a code table; Corwin's player (phone) and Pip's player (phone) join; the DM names
// Corwin's player co-DM.
// Checked:
//   • The DM names the co-DM in Settings; one line with a link shows on that player's open sheet and leaves it live when
//     somebody else, or nobody, is named (#1236).
//   • The co-DM's /dm.html opens the table: Overview, Combat, Rolls and Table tabs (no Party: its journal and the
//     party sheets are the DM's), "You're the co-DM here" under the name, the Table tab without the code, seats or
//     Delete; the journal is never asked for (no 403 in the page's requests).
//   • The co-DM makes a goblin and puts it in the fight: the DM's Combat tab shows the goblin without a reload.
//   • The co-DM starts a fight, rolls the goblins' initiative and one behind the screen, and taps Next turn: the DM's
//     screen shows the same order with the turn on the second row, without a reload; the DM's Next turn reaches the
//     co-DM's screen the same way; the co-DM's End fight ends it on the DM's screen, and stays ended.
//   • A plain player's /dm.html shows no table (the "become the DM" cards).
// Screenshots: codmscreen-*.png in $OUT.
// Run: node tools/test/web/e2e-codmscreen.js [server URL], or through bash tools/verify.sh e2e-codmscreen.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const make = async (email, view, touch) => {
      const ctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: view, colorScheme: 'light', locale: 'en-GB', hasTouch: !!touch, isMobile: !!touch });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
      p.refused = []; p.on('response', r => { if (r.status() === 403 || /\/api\/journal/.test(r.url())) p.refused.push(r.status() + ' ' + r.url()); });
      await watch.signUp(p, B, email);
      return p;
    };
    const { call } = watch;
    const seat = async (p, ddb, code) => {
      await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + ddb); await p.click('#add button'); await watch.onboard(p);
      await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
      p.cid = await p.evaluate(() => window.SHEET.character.id);
      await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
      await p.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
      return p.evaluate(() => SR.table && SR.table.id);
    };
    const order = p => p.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(li => li.querySelector('.dmtn').textContent + (li.classList.contains('on') ? '*' : '')));

    // ── The table ───────────────────────────────────────────────────────────────────────────────────────────
    const d = await make('csd' + t + '@example.test', { width: 1280, height: 800 });
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Co-DM night'); await d.click('#dmmakego');
    await d.waitForSelector('#dmturns', { timeout: 15000, state: 'attached' }); await dmTab(d, 'settings');
    const code = await d.evaluate(() => (document.querySelector('.dmtable code') || {}).textContent);
    const c = await make('csc' + t + '@example.test', { width: 390, height: 844 }, true);   // Corwin's player, the co-DM
    const tid = await seat(c, 900000003, code);
    const p = await make('csp' + t + '@example.test', { width: 390, height: 844 }, true);   // Pip's player
    const tid2 = await seat(p, 900000002, code);
    ok('a player who sits down from the open sheet gets the sharing card at once (#1236)', await p.waitForSelector('#privnudge', { state: 'attached', timeout: 5000 }).then(() => true, () => false) && (await p.$$('#privnudge')).length === 1);
    ok('both players are at the DM\'s table', !!tid && tid === tid2, [tid, tid2]);
    // #1236: named in DM Tools › Settings; the co-DM's open sheet says it, live, with a link, and only theirs
    const line = x => x.evaluate(() => (document.querySelector('#cobox') || {}).textContent || ''), named = (x, on) => x.waitForFunction(on => /co-DM/.test((document.querySelector('#cobox') || {}).textContent || '') === on, on, { timeout: 5000 }).then(() => true, () => false);
    await d.waitForFunction(() => document.querySelectorAll('#dmcodmsel option').length === 3, null, { timeout: 15000 }).catch(() => {});
    ok('DM Tools › Settings has the co-DM choice: Nobody and both players', await d.evaluate(() => [...document.querySelectorAll('#dmcodmsel option')].map(o => o.value).length === 3 && document.querySelector('#dmcodmsel').value === ''), await d.textContent('#dmp-settings'));
    ok('…and a ✕ for each of them, though they sat down while Settings was open (#1304)', await d.$$eval('[data-kick]', l => l.map(b => b.dataset.kick).sort().join()) === [c.cid, p.cid].sort().join(), await d.$$eval('.dmkick button', l => l.map(b => b.textContent)));
    // Copy still copies this table's code, and keeps the focus when somebody's seat redraws the card
    await d.context().grantPermissions(['clipboard-read', 'clipboard-write']); await d.click('#dmtcopy'); ok('Copy puts the table\'s code on the clipboard', await watch.poll(d, async c => await navigator.clipboard.readText() === c, code, { timeout: 5000 }), code);
    // the DM's other screen names one: this one's choice follows, without a reload (#1304)
    for (const who of [c.cid, '']) { await call(d, '/api/tables/codm', { table: tid, character: who }); ok('a co-DM ' + (who ? 'named' : 'taken off') + ' on another screen shows here', await watch.until(d, v => document.querySelector('#dmcodmsel').value === v, who, 5000), await d.inputValue('#dmcodmsel')); }
    ok('…and the focus is still on Copy after those redraws', await d.evaluate(() => !!document.activeElement.dataset.copy), await d.evaluate(() => document.activeElement.id || document.activeElement.tagName));
    ok('…no line on either sheet yet', !/co-DM/.test(await line(c)) && !/co-DM/.test(await line(p)));
    await d.selectOption('#dmcodmsel', p.cid); ok('…the choice takes no second one while it is sent', await d.evaluate(() => document.querySelector('#dmcodmsel').disabled || /co-DM named/i.test(document.querySelector('#dmcodm').textContent))); ok('the DM names Pip\'s player: the line is on their open sheet, without a reload, and not on Corwin\'s', await named(p, true) && !/co-DM/.test(await line(c)));
    await d.waitForFunction(() => !document.querySelector('#dmcodmsel').disabled && /co-DM named/i.test(document.querySelector('#dmcodm').textContent)); for (const w of [1280, 390, 320]) { await d.setViewportSize({ width: w, height: 844 }); await d.evaluate(() => document.querySelector('#dmcodm').scrollIntoView({ block: 'center' })); await watch.still(d); await d.screenshot({ path: OUT + '/codm-pick-' + w + '.png' }); ok('…the choice at ' + w + ' px: 44 px high, nothing wider than the page', await d.evaluate(() => document.querySelector('#dmcodmsel').getBoundingClientRect().height >= 44 && document.documentElement.scrollWidth <= innerWidth)); } await d.setViewportSize({ width: 1280, height: 800 });
    await d.selectOption('#dmcodmsel', c.cid); ok('…then Corwin\'s player instead: the line leaves Pip\'s sheet and comes on Corwin\'s', await named(p, false) && await named(c, true), [await line(p), await line(c)]);
    // Pip's player at a second table, where the DM names them while the sheet follows the first one: right after switching
    const two = (await call(d, '/api/tables', { name: 'Second table', dm: true })).j; await call(p, '/api/tables/join', { code: two.code, character: p.cid }); await p.evaluate(id => srBoot(id), tid);
    await call(d, '/api/tables/codm', { table: two.table.id, character: p.cid }); await p.evaluate(id => srSetTable(id), two.table.id); ok('…at another table the line is right after switching to it', await named(p, true) && /Second table/.test(await line(p)), await line(p));
    // a turn there: said once, not again after a look at the other table
    const putTurn = cur => call(d, '/api/tables/turns', { table: two.table.id, turns: { since: SINCE, round: 1, cur, list: [{ n: 'Goblin', t: 15, c: '' }, { n: 'Pip', t: 10, c: p.cid }] } }), SINCE = Date.now();
    const o1 = await putTurn(0); await watch.until(p, () => TR.turns && TR.turns.cur === 0, null, 5000); await putTurn(1); const came = await watch.until(p, () => TR.turns && TR.turns.cur === 1, null, 5000);
    const shown = await p.evaluate(([a, b]) => { const got = []; srSetTable(a); srSetTable(b); got.push(TR.turns && TR.turns.cur); return got; }, [tid, two.table.id]);
    ok('…back at a table whose turn moved meanwhile: the strip has the newest turn at once', o1.s === 200 && came && shown[0] === 1, [o1.s, came, shown]);
    await p.evaluate(id => srSetTable(id), tid); ok('…and gone when switching back', await named(p, false)); await call(d, '/api/tables/delete', { table: two.table.id }); await p.evaluate(id => srBoot(id), tid);
    // the sheet reads its tables again (as after Verify or a new code) and keeps its listener: the line must still follow
    await p.evaluate(() => srBoot('')); await d.waitForFunction(() => !document.querySelector('#dmcodmsel').disabled); await d.selectOption('#dmcodmsel', p.cid);
    ok('…after the sheet read its tables again, a naming still comes in live', await named(p, true) && await named(c, false), [await line(p), await line(c)]);
    await d.waitForFunction(() => !document.querySelector('#dmcodmsel').disabled); await d.selectOption('#dmcodmsel', c.cid); await named(c, true); await named(p, false);
    // a new code redraws the page while it is being made: the choice may not stay grey after it
    await d.click('#dmnewcode'); await d.click('#dmaskyes'); await watch.until(d, c => { const n = document.querySelector('.dmtable code'); return !!n && n.textContent !== c; }, code); await watch.still(d);
    ok('…after New code the choice still works', await watch.until(d, () => !document.querySelector('#dmcodmsel').disabled, null, 5000));
    ok('…it opens DM Tools at that campaign', await c.evaluate(() => document.querySelector('#cobox a').getAttribute('href')) === '/dm?table=' + tid);
    for (const [w, cs] of [[390, 'light'], [390, 'dark'], [320, 'light'], [1280, 'light']]) { await c.setViewportSize({ width: w, height: 844 }); await c.emulateMedia({ colorScheme: cs }); await c.evaluate(() => scrollTo(0, 0)); await watch.still(c); await c.screenshot({ path: OUT + '/codm-line-' + w + '-' + cs + '.png' }); ok('…at ' + w + ' px, ' + cs + ': the link is 44 px high, nothing wider than the page', await c.evaluate(() => document.querySelector('#cobox a').getBoundingClientRect().height >= 44 && document.documentElement.scrollWidth <= innerWidth)); }
    await c.setViewportSize({ width: 390, height: 844 }); await c.emulateMedia({ colorScheme: 'light' });
    await d.selectOption('#dmcodmsel', ''); ok('…and Nobody: no line on any sheet', await named(c, false) && !/co-DM/.test(await line(p)));
    await d.waitForFunction(() => !document.querySelector('#dmcodmsel').disabled); await d.selectOption('#dmcodmsel', c.cid);
    ok('the DM names Corwin\'s player co-DM', await named(c, true) && (await call(d, '/api/tables')).j.tables.find(x => x.id === tid).members.find(m => m.co).character === c.cid);

    // ── The co-DM's DM screen ───────────────────────────────────────────────────────────────────────────────
    await watch.openTable(c); await c.waitForSelector('.dmtabs', { timeout: 15000 });
    const tabs = await c.evaluate(() => [...document.querySelectorAll('[data-dmtab]')].map(x => x.dataset.dmtab + ':' + x.textContent.trim()));
    ok('co-DM: the table opens with Overview, Combat, Items (#766), Rolls and Table, no Party', tabs.length === 5 && !tabs.some(x => x.startsWith('party')) && /Table$/.test(tabs[4]), tabs);
    ok('…and says co-DM under the table\'s name', /co-DM/.test(await c.textContent('#dmhead')), await c.textContent('#dmhead'));
    await dmTab(c, 'settings');
    ok('…its Table tab has no join code, seats or Delete', await c.evaluate(() => !!document.querySelector('#dmco') && !document.querySelector('.dmtable code, [data-kick], #dmleave, #dmlinkon, #dmjournal')));
    await c.screenshot({ path: OUT + '/codmscreen-table-390.png' });

    // the co-DM makes a goblin and puts it in the fight; the DM's Combat tab shows it live
    await dmTab(d, 'combat');
    await dmTab(c, 'combat');
    await c.click('#foenew'); await c.waitForSelector('#foename');
    await c.fill('#foename', 'Goblin'); await c.fill('#foeac', '15'); await c.fill('#foehp', '7'); await c.fill('#foeib', '2');
    await c.click('#foesave'); await c.waitForSelector('[data-foeadd]'); await c.click('[data-foeadd]');
    const seen = await d.waitForFunction(() => /Goblin/.test((document.querySelector('#dmfight2 .foerow') || {}).textContent || ''), null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the co-DM adds a goblin: the DM\'s Combat tab shows the goblin without a reload', seen);

    // a fight: the co-DM starts it, rolls the goblins' initiative and an ogre's behind the screen, then Next turn
    await c.click('#dmfight'); if (await c.$('#dmfightyes')) await c.click('#dmfightyes');
    await c.click('#foeinit');
    await c.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 1, null, { timeout: 15000 }).catch(() => {});
    await dmTab(c, 'rolls');
    if (await c.getAttribute('#dminit', 'aria-checked') !== 'true') await c.click('#dminit'); else await c.click('[data-die="20"]');
    await c.fill('#dmlabel', 'ogre'); if (await c.getAttribute('#dmhid', 'aria-checked') === 'false') await c.click('#dmhid').catch(() => {});
    await c.click('#dmroll'); await c.waitForFunction(() => ((document.querySelector('.dmres .dmrl') || {}).textContent || '').startsWith('Initiative ogre'));
    await dmTab(c, 'combat');
    await c.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 }).catch(() => {});
    await c.click('#dmnext');
    const co1 = await order(c);
    ok('co-DM: two rows, Next turn moved to the second', co1.length === 2 && /\*$/.test(co1[1]), co1);
    const live = await d.waitForFunction(() => { const l = [...document.querySelectorAll('#dmturns .dmturnl li')]; return l.length === 2 && l[1].classList.contains('on'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('…the DM\'s screen has the same order with the turn on the second row, without a reload', live, await order(d));
    ok('…the same names in the same order', JSON.stringify(await order(d)) === JSON.stringify(co1), [await order(d), co1]);
    await d.screenshot({ path: OUT + '/codmscreen-dm-1280.png' });
    // and back: the DM's Next turn (round 2) reaches the co-DM
    await d.click('#dmnext');
    const back = await c.waitForFunction(() => { const l = [...document.querySelectorAll('#dmturns .dmturnl li')]; return l.length === 2 && l[0].classList.contains('on') && /2/.test((document.querySelector('#dmturns').textContent.match(/Round \d+/) || [''])[0]); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the DM\'s Next turn (round 2) shows on the co-DM\'s screen without a reload', back, await order(c));
    await c.screenshot({ path: OUT + '/codmscreen-combat-390.png' });
    // End fight on the co-DM's screen ends it on the DM's too (review #419), and the DM's next roll doesn't bring it back
    await c.click('#dmend');
    const ended = await d.waitForFunction(() => !document.querySelector('#dmend'), null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the co-DM\'s End fight ends the fight on the DM\'s screen without a reload', ended);
    const wasOn = await order(d); await c.click('#dmundo');
    const undone = await d.waitForFunction(() => !!document.querySelector('#dmend') && document.querySelectorAll('#dmturns .dmturnl li').length === 2, null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('the co-DM\'s Undo brings the fight back on the DM\'s screen, same order and turn (#1023)', !wasOn.length && undone && JSON.stringify(await order(d)) === JSON.stringify(await order(c)), [await order(d), await order(c)]);
    await c.click('#dmend'); await d.waitForFunction(() => !document.querySelector('#dmend'), null, { timeout: 15000 }).catch(() => {});
    await dmTab(d, 'rolls'); await d.click('[data-die="6"]'); await d.click('#dmroll'); await d.waitForSelector('.dmres');
    const stillOff = await call(d, '/api/collections/tables/records/' + tid);
    ok('…and the DM\'s next roll leaves it ended on the server', stillOff.s === 200 && !(stillOff.j.turns && stillOff.j.turns.since), stillOff.j && stillOff.j.turns);
    ok('co-DM: the page never asked for the journal and got no 403', c.refused.length === 0, c.refused);

    // ── A plain player ─────────────────────────────────────────────────────────────────────────────────────
    await p.goto(B + '/dm.html'); await p.waitForSelector('#dmbecome');
    ok('player: /dm.html shows no table, only how to become a DM', !(await p.$('.dmtabs')));
    ok('no page errors', [d, c, p].every(x => !x.errs.length), [d.errs, c.errs, p.errs]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
