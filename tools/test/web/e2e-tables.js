// Code tables (shared rolling 2b): the Tables card under Notes → 🎲 Rolls (src/engine/23) and the DM screen's
// "Run a table without a D&D Beyond campaign" (web/dm.js), with three browsers. Kestra's player makes a table, Corwin's
// player joins with its code (neither is verified: code tables don't need it), a roll shows on the other sheet, the
// maker takes Corwin off (the code changes), and a DM runs a table of their own that Kestra joins.
// Run: node tools/test/web/e2e-tables.js [server URL], or as part of bash tools/test.sh web (fresh email addresses).
const { chromium } = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → '+JSON.stringify(d))); };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  const signUp = async (email, w = 390) => {
    const ctx = await b.newContext({viewport:{width:w,height:844}, colorScheme:'dark', reducedMotion: 'reduce'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.ctx = ctx;
    p.errs = []; watch(p, p.errs);
    await p.goto(B+'/#signin'); await p.fill('input[name=email]', email); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-x1');
    await p.evaluate(() => { const f = document.querySelector('#login'); document.querySelector('[data-pwmode=up]').click(); f.password2.value = f.password.value; }); await p.click('#pwgo'); await p.waitForSelector('#add');
    return p;
  };
  const player = async (email, link) => {
    const p = await signUp(email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    return p;
  };
  const rollsTab = p => p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); });
  const k = await player('tk'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000003');   // Kestra
  const c = await player('tc'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');   // Corwin
  ok('not verified: no table, but the 🎲 Rolls sub-tab is there to join one', await k.evaluate(() => { goTab('notes'); return !SR.table && !!document.querySelector('[data-k="rolls"]'); }));

  // Kestra's player makes a table
  await rollsTab(k); await k.waitForSelector('#srtables');
  await k.evaluate(() => { document.querySelector('.srmake').open = true; }); await k.fill('#srname', 'Tuesday group'); await k.click('[data-act=srtmake]');
  await k.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  const code = await k.evaluate(() => SR.table && SR.table.code);
  ok('made: the table is the one rolled to, its code shows with Copy', /^TBL-[A-Z0-9]{8}$/.test(code || '') && await k.evaluate(c => [...document.querySelectorAll('.srtcode code')].some(e => e.textContent === c), code), code);
  await k.screenshot({ path: watch.shot('tables-made-390.png'), fullPage: true });
  // the first sheet at a table brings the "At the table" tips (§99, #82): parts 1 and 2 seen, part 3 not yet
  await k.evaluate(() => { sessionStorage.setItem('tips-test', '1'); localStorage.setItem('dt-tips', '12'); }); await k.reload(); await k.waitForSelector('#vitals');
  await k.waitForSelector('#tips[data-part="3"]', { timeout: 8000 }).catch(() => {});
  ok('at a table for the first time: the "At the table" tips show', await k.evaluate(() => !!document.querySelector('#tips[data-part="3"]') && /Rolling with your table/.test(document.querySelector('#tips b').textContent)));
  await k.click('#tips [data-tip="end"]').catch(() => {});
  ok('…Skip tips marks them seen', await k.evaluate(() => !document.getElementById('tips') && localStorage.getItem('dt-tips') === '123'));
  await k.evaluate(() => sessionStorage.removeItem('tips-test'));

  // Corwin's player joins with it (lower case, no prefix: still fine)
  await rollsTab(c); await c.waitForSelector('#srcode'); await c.fill('#srcode', code.slice(4).toLowerCase()); await c.press('#srcode', 'Enter');
  await c.waitForFunction(() => SR.table && SR.table.kind === 'code', null, { timeout: 10000 }).catch(() => {});
  ok('joined with the code: Corwin\'s sheet rolls to Tuesday group now', await c.evaluate(() => SR.table && SR.table.name === 'Tuesday group' && /You’re at Tuesday group/.test((document.querySelector('.srtmsg') || {}).textContent || '')));
  await k.evaluate(() => srBoot('')); await k.waitForTimeout(1200);
  await c.evaluate(() => { closeRoll && document.querySelector('#dock .roll') && closeRoll(); rollCheckMode('Perception', 2, 'norm'); });
  await k.waitForFunction(() => [...document.querySelectorAll('#srtoasts .srtoast')].some(e => /Corwin/.test(e.textContent)), null, { timeout: 8000 }).catch(() => {});
  ok('a roll on Corwin\'s sheet shows on Kestra\'s', await k.evaluate(() => [...document.querySelectorAll('#srtoasts .srtoast')].some(e => /Corwin/.test(e.textContent) && /Perception/.test(e.textContent))));
  await c.evaluate(() => closeRoll());

  // the maker takes Corwin off: a new code, and Corwin's sheet no longer has the table after reading again
  await rollsTab(k); await k.waitForSelector('[data-act=srtmanage]'); await k.click('[data-act=srtmanage]'); await k.waitForSelector('[data-act=srtkick]');
  await k.click('[data-act=srtkick]'); await k.waitForFunction(old => SR.table && SR.table.code && SR.table.code !== old, code, { timeout: 10000 }).catch(() => {});
  const code2 = await k.evaluate(() => SR.table.code);
  ok('taken off: the table has a new code, only Kestra at it', code2 !== code && await k.evaluate(() => SR.table.members.length === 1), { code, code2 });
  await c.evaluate(() => srBoot('')); await c.waitForTimeout(800);
  ok('…Corwin\'s sheet isn\'t at it any more', await c.evaluate(() => !SR.table));
  await c.fill('#srcode', code); await c.click('[data-act=srtjoin]'); await c.waitForSelector('.srtmsg.bad');
  ok('…and the old code doesn\'t let him back', /doesn’t work/.test(await c.textContent('.srtmsg')));

  // a DM runs a table of their own; Kestra joins it, the DM sees her roll
  const d = await signUp('td'+t+'@example.test', 1024);
  await d.goto(B+'/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Friday one-shot'); await d.click('#dmmakego');
  await d.waitForSelector('.dmtable .dmcode code', { timeout: 10000 });
  const dcode = await d.textContent('.dmtable .dmcode code');
  ok('DM screen: a table without a campaign, with its code', /^TBL-/.test(dcode) && /Friday one-shot/.test(await d.textContent('.dmtable .sech')), dcode);
  await k.fill('#srcode', dcode); await k.click('[data-act=srtjoin]'); await k.waitForFunction(() => SR.table && SR.table.name === 'Friday one-shot', null, { timeout: 10000 }).catch(() => {});
  ok('Kestra at two tables now, rolling to the one she just joined', await k.evaluate(() => SR.tables.length === 2 && SR.table.name === 'Friday one-shot' && SR.table.has_dm));
  await d.reload(); await d.waitForSelector('#dmfeed'); await d.waitForTimeout(800);
  await k.evaluate(() => { srToSet('dm'); ui.freeRoll = { d: { 20: 1 }, m: 0 }; freeRoll(); });
  await d.waitForFunction(() => [...document.querySelectorAll('#dmfeed .rlrow.dmonly')].some(r => /Kestra/.test(r.textContent)), null, { timeout: 8000 }).catch(() => {});
  ok('her roll "to the DM only" reaches the DM screen in full', await d.evaluate(() => [...document.querySelectorAll('#dmfeed .rlrow.dmonly')].some(r => /Kestra/.test(r.textContent) && /to you only/.test(r.textContent))));
  await d.screenshot({ path: watch.shot('tables-dm-1024.png'), fullPage: true });
  await k.evaluate(() => closeRoll());

  // leaving and deleting
  await rollsTab(k); await k.waitForSelector('#srtables');
  const tuesday = await k.evaluate(() => SR.tables.find(x => x.name === 'Tuesday group').id);
  if (!await k.$('[data-act=srtdel]')) await k.click('[data-act=srtmanage][data-t="'+tuesday+'"]');   // still open from the kick
  await k.click('[data-act=srtdel]'); await k.waitForSelector('.srtmsg.bad');
  ok('Delete asks once more', /again to be sure/.test(await k.textContent('.srtmsg')));
  await k.click('[data-act=srtdel]'); await k.waitForFunction(() => SR.tables.length === 1, null, { timeout: 10000 }).catch(() => {});
  ok('…then the table is gone', await k.evaluate(() => SR.tables.length === 1 && SR.tables[0].name === 'Friday one-shot'));
  await k.click('[data-act=srtleave]'); await k.waitForFunction(() => !SR.tables.length, null, { timeout: 10000 }).catch(() => {});
  ok('Leave: no tables left, back to the Join card', await k.evaluate(() => !SR.table && !!document.querySelector('#srcode')));
  ok('the Tables card fits a phone (no sideways scroll)', await k.evaluate(() => document.documentElement.scrollWidth <= 391));

  for (const [n, p] of [['Kestra', k], ['Corwin', c], ['DM', d]]) ok(n + ': no page errors or CSP blocks', !p.errs.length, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
