// Table-night rehearsal (#133): one whole evening at a code table, played in browsers against a local server, before
// the first real table night. Why: each part has its own test (e2e-tables, e2e-theirdice, e2e-turns, e2e-enemies,
// e2e-offline), but never all of them together, in the order a game night goes, with four people at once.
// The evening: a DM makes a code table on the DM screen; three invented players (Pip 900000002, Corwin 900000001,
// Kestra 900000003, from the saved D&D Beyond answers) join with its code; each rolls and the other two sheets and the
// DM screen show it; the DM starts a fight, the players roll Initiative, two Goblin Warriors come from the Monster
// book and roll theirs, and a full round of turns goes by ("Your turn!" on the right sheet each time); the DM hits a
// goblin, rolls its attack and damage, and poisons it, and the players see it Bloodied; Corwin's phone goes offline
// for a minute (the turn moves on, Pip rolls, Corwin takes damage) and catches up when it's back; everyone takes a
// short rest, then a long rest; the fight ends, the players leave the table, the DM deletes it.
// Played twice: at desktop width (1280), and as four phones (390 × 844, touch). Tests only: no app code.
// Run: bash tools/devserver.sh reset fixtures, then node tools/test/polish/e2e-table-night.js [server URL]
//   TN_MODES=desktop|phone|desktop,phone (default both), TN_OFFLINE_MS (default 60000: the minute offline).
// Screenshots: $OUT/table-night-<mode>-*.png.
const { chromium } = require('playwright'), watch = require('../web/watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
const MODES = (process.env.TN_MODES || 'desktop,phone').split(',');
const OFF_MS = +(process.env.TN_OFFLINE_MS || 60000);
const PLAYERS = [['Pip', '900000002'], ['Corwin', '900000001'], ['Kestra', '900000003']];

let fails = 0;
const ok = (mode, n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + '[' + mode + '] ' + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

async function evening(b, mode) {
  const t = Date.now(), phone = mode === 'phone', su = await watch.su(B);
  const opts = phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } };
  const page = async () => {
    const ctx = await b.newContext(Object.assign({ colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' }, opts));
    const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs); return p;
  };
  const check = (n, c, d) => ok(mode, n, c, d);
  const shot = async (p, n) => { await p.evaluate(() => document.querySelectorAll('#srtoasts .srtoast').forEach(e => e.remove())).catch(() => {}); await p.screenshot({ path: watch.shot('table-night-' + mode + '-' + n + '.png') }); };

  // ── 18:30 the DM makes a code table ──
  const d = await page(); await watch.signUp(d, B, 'tnd' + mode + t + '@example.test');
  await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
  await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Table night'); await d.click('#dmmakego');
  await d.waitForSelector('.dmtable .dmcode code', { timeout: 15000 });
  const code = await d.textContent('.dmtable .dmcode code');
  check('the DM makes a code table and gets its code', /^TBL-[A-Z0-9]{8}$/.test(code), code);

  // ── 18:45 three players open their sheets and join with the code ──
  const ps = [];
  for (const [who, id] of PLAYERS) {
    const p = await page(); await watch.signUp(p, B, 'tn' + who.toLowerCase() + mode + t + '@example.test');
    await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/' + id); await p.click('#add button'); await watch.onboard(p);
    await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals');
    p.who = who; p.cid = await p.evaluate(() => window.SHEET.character.id); p.name = await p.evaluate(() => DATA.name);
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode');
    await p.fill('#srcode', code); await p.press('#srcode', 'Enter');
    await p.waitForFunction(() => window.SR && SR.table && SR.table.kind === 'code' && SR.unsub, null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => goTab(TABS[0][0]));
    ps.push(p);
  }
  const [pip, corwin, kestra] = ps;
  for (const p of ps) check(p.who + ' joins the DM\'s table with the code', await p.evaluate(() => !!(SR.table && SR.table.has_dm && SR.table.name === 'Table night')));
  await d.reload(); await d.waitForSelector('#dmfeed'); await d.waitForTimeout(800);   // the DM's feeds are live
  check('the DM screen lists all three at the table', await d.evaluate(n => n.every(x => document.querySelector('.dmtable').textContent.includes(x)), ps.map(p => p.name)), await d.evaluate(() => document.querySelector('.dmtable p').textContent));
  for (const p of ps) await p.evaluate(() => { if (typeof srBoot === 'function') srBoot(''); });
  await ps[2].waitForTimeout(1200);

  // ── 19:00 everyone rolls: the other two sheets and the DM screen show it ──
  for (const p of ps) {
    const others = ps.filter(x => x !== p);
    await p.evaluate(() => rollCheckMode('Perception', 2, 'norm')); await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
    const seen = await Promise.all(others.map(o => watch.until(o, n => SR.feed.some(e => (e.who || e.name || '').includes(n) || JSON.stringify(e).includes(n)) && [...document.querySelectorAll('#srtoasts .srtoast')].some(x => x.textContent.includes(n)), p.name, 10000)));
    const dm = await watch.until(d, n => [...document.querySelectorAll('#dmfeed .rlrow')].some(r => r.textContent.includes(n) && /Perception/.test(r.textContent)), p.name, 10000);
    check(p.who + ' rolls Perception: both other sheets show it (live card) and so does the DM screen', seen.every(Boolean) && dm, { seen, dm });
    await p.evaluate(() => closeRoll());
  }
  await shot(kestra, '1-rolls');

  // ── 19:15 a fight: Initiative, two goblins from the Monster book, a full round of turns ──
  const strip = p => p.evaluate(() => { const s = document.querySelector('#turnstrip .turnbar'); return s ? s.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const waitStrip = (p, re, ms = 8000) => p.waitForFunction(src => { const s = document.querySelector('#turnstrip .turnbar'); return new RegExp(src).test(s ? s.textContent : ''); }, re.source, { timeout: ms }).then(() => true, () => false);
  await d.click('#dmfight'); await d.waitForSelector('#dmturns');
  const started = await Promise.all(ps.map(p => waitStrip(p, /Round 1.*Roll Initiative/)));
  check('New fight: all three sheets show "Round 1 · Roll Initiative!"', started.every(Boolean), await Promise.all(ps.map(strip)));
  for (const p of ps) {
    await p.evaluate(() => rollCheckMode('Initiative', D.initiative, 'norm')); await p.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => closeRoll());
  }
  await d.click('#foebook'); await d.waitForSelector('[data-foeed]'); await d.fill('#foebq', 'goblin warrior'); await d.click('[data-foeed="2024"]'); await d.waitForSelector('[data-foebadd]');
  for (let k = 0; k < 6 && +(await d.textContent('.foebn b')) !== 2; k++) await d.click('[data-foebn="1"]');
  await d.click('[data-foebadd]'); await d.waitForFunction(() => document.querySelectorAll('.foerow').length === 2); await d.click('#foebclose');
  check('two Goblin Warriors come from the Monster book', await d.evaluate(() => [...document.querySelectorAll('.foerow .foename')].map(x => x.textContent).join() === 'Goblin Warrior 1,Goblin Warrior 2'));
  await d.click('#foeinit');
  const four = await watch.until(d, () => document.querySelectorAll('#dmturns .dmturnl li').length === 4, null, 15000);
  const order = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li .dmtn')].map(x => x.textContent));
  check('the turn order has the three players and one goblin row', four && ps.every(p => order.includes(p.name)) && order.some(n => /Goblin Warrior/.test(n)), order);
  // a full round: whoever's turn it is, their sheet says "Your turn!", the other two "<name>'s turn"
  const round = [];
  for (let i = 0; i < order.length; i++) {
    const cur = ps.find(p => p.name === order[i]);
    if (cur) {
      const mine = await waitStrip(cur, /Your turn!/);
      const theirs = await Promise.all(ps.filter(p => p !== cur).map(p => waitStrip(p, new RegExp(cur.name.split(' ')[0] + '.*’s turn'))));
      round.push({ who: cur.who, mine, theirs: theirs.every(Boolean) });
    } else round.push({ who: order[i], goblins: (await Promise.all(ps.map(p => waitStrip(p, /’s turn/)))).every(Boolean) });
    await d.click('#dmnext'); await d.waitForTimeout(200);
  }
  check('a full round: "Your turn!" on the right sheet each time, "…’s turn" on the others', round.every(r => r.goblins !== false && r.mine !== false && r.theirs !== false), round);
  check('…and then Round 2 on every sheet', (await Promise.all(ps.map(p => waitStrip(p, /Round 2/)))).every(Boolean), await Promise.all(ps.map(strip)));
  await shot(pip, '2-turns'); await shot(d, '2-dm-turns');

  // ── 19:40 the DM hits a goblin, rolls its attack and damage, poisons it; the players see it Bloodied ──
  await d.evaluate(() => document.querySelector('.foerow .foehead').click());
  const max = await d.evaluate(() => +(/\/\s*(\d+)/.exec(document.querySelector('.foerow .foehp').textContent) || [])[1]);
  await d.fill('#foeamt', String(Math.ceil(max / 2))); await d.click('[data-foehurt]');
  check('the DM hits Goblin Warrior 1 for half its HP', await d.evaluate(m => new RegExp('^\\s*' + (m - Math.ceil(m / 2)) + '\\s*/\\s*' + m).test(document.querySelector('.foerow .foehp').textContent.replace(/[^\d/ ]/g, ' ').trim()), max), await d.evaluate(() => document.querySelector('.foerow .foehp').textContent));
  await d.click('.foerow.open [data-foeatk$=":0"]'); await d.waitForSelector('.foerow.open .foeres');
  await d.click('.foerow.open [data-foedmg]'); await d.waitForSelector('.foerow.open .foedmg');
  check('…rolls its attack and damage behind the screen', await d.evaluate(() => +document.querySelector('.foerow.open .foedmg b').textContent > 0));
  await d.click('.foerow.open [data-foecond]'); await d.click('.foerow.open [data-foect][data-n="Poisoned"]');
  check('…and poisons it: the condition is on its row', await d.evaluate(() => /Poisoned/.test(document.querySelector('.foerow.open .foetags').textContent)));
  await kestra.click('#turnstrip .turnbar'); await kestra.waitForSelector('#turnlist');
  check('a player opens the order and sees the goblins Bloodied, with no HP number', await watch.until(kestra, () => /Bloodied/.test(document.querySelector('#turnlist').textContent), null, 10000) && !/\d+\s*\/\s*\d+/.test(await kestra.textContent('#turnlist')), await kestra.textContent('#turnlist'));
  await kestra.click('#turnstrip .turnbar');
  await shot(d, '3-dm-fight');

  // ── 20:00 Corwin's phone drops off for a minute: the turn moves on, Pip rolls, Corwin takes damage; then he's back ──
  const hp0 = await corwin.evaluate(() => S.hp), stripBefore = await strip(corwin);
  await corwin.context().setOffline(true);
  // Chromium's offline mode stops new requests but leaves an open live stream (PocketBase realtime, an EventSource)
  // running; a phone losing signal loses it too. So the stream is dropped the way a lost network drops it: closed,
  // with the error event the PocketBase SDK reconnects on (its retries fail until the phone is back online).
  await corwin.evaluate(() => { const es = window.SHEET.pb.realtime.eventSource; if (es) { es.close(); es.onerror && es.onerror(new Event('error')); } });
  await corwin.evaluate(() => { hurt(4); save(); });
  await d.click('#dmnext'); await d.waitForTimeout(200); await d.click('#dmnext');
  await pip.evaluate(() => rollCheckMode('Stealth', 4, 'norm')); await pip.waitForFunction(() => checkRoll && !checkRoll.veil, null, { timeout: 15000 }).catch(() => {});
  const pipTot = await pip.evaluate(() => checkRoll.t.pick + 4); await pip.evaluate(() => closeRoll());
  await corwin.waitForTimeout(OFF_MS);
  check('offline: Corwin\'s sheet keeps working (HP down by 4 on his screen)', await corwin.evaluate(h => S.hp === Math.max(0, h - 4), hp0), { before: hp0, now: await corwin.evaluate(() => S.hp) });
  const stripAway = await strip(corwin);
  check('…and, being offline, his turn strip has not moved yet', stripAway === stripBefore, { before: stripBefore, away: stripAway });
  const dmCur = await d.evaluate(() => (document.querySelector('#dmturns .dmturnl li.on .dmtn') || document.querySelector('#dmturns li[aria-current] .dmtn') || {}).textContent || '');
  await corwin.context().setOffline(false); const back = Date.now();
  const saved = await watch.saved(corwin, 30000).then(() => true, () => false);
  const play = await (await fetch(B + '/api/collections/play/records?filter=' + encodeURIComponent('character="' + corwin.cid + '"'), { headers: { Authorization: su } })).json();
  const stored = play.items && play.items[0] && play.items[0].state;
  check('back online: his damage reaches the server by itself', saved && stored && stored.hp === Math.max(0, hp0 - 4), { saved, hp: stored && stored.hp, want: hp0 - 4 });
  const caughtTurn = dmCur && await waitStrip(corwin, new RegExp(dmCur === corwin.name ? 'Your turn!' : dmCur.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 20000);
  check('…his turn strip catches up with the DM (now: ' + dmCur + ')', !!caughtTurn && await strip(corwin) !== stripBefore, { dm: dmCur, his: await strip(corwin), s: (Date.now() - back) / 1000 });
  const caughtRoll = await watch.until(corwin, n => SR.feed.some(e => JSON.stringify(e).includes(n) && /Stealth/.test(JSON.stringify(e))), pip.name, 20000);
  check('…and Pip\'s Stealth roll from while he was away is in his Rolls list (total ' + pipTot + ')', caughtRoll, { s: (Date.now() - back) / 1000 });

  // ── 21:00 the fight ends; a short rest, then a long rest, for everyone ──
  await d.click('#dmend');
  check('End fight: the strip leaves every sheet', (await Promise.all(ps.map(p => watch.until(p, () => !document.querySelector('#turnstrip .turnstrip'), null, 8000)))).every(Boolean));
  for (const p of ps) {
    await p.evaluate(() => { const h = D.hitDice[0]; S.hd[h.cls] = 1; S.hp = Math.max(1, S.hp - 3); save(); paintRes && paintRes(); });
    await p.evaluate(() => openRest('short')); await p.waitForSelector('#restbox [data-act=finishshort]');
    await p.click('#restbox [data-act=finishshort]');
    const short = await watch.until(p, () => restMode === null && [...document.querySelectorAll('.title')].some(t => t.textContent === 'Short rest done'), null, 8000);
    await p.evaluate(() => closeRoll && document.querySelector('#dock .roll') && closeRoll()).catch(() => {});
    await p.evaluate(() => openRest('long')); await p.waitForSelector('#restbox [data-act=finishlong]');
    await p.click('#restbox [data-act=finishlong]');
    const long = await watch.until(p, () => restMode === null && [...document.querySelectorAll('.title')].some(t => t.textContent === 'Long rest done') && S.hp === D.hpMax && !S.temp && Object.values(S.hd).every((n, i) => D.ed === 2014 || !n), null, 8000);
    await p.evaluate(() => closeRoll && document.querySelector('#dock .roll') && closeRoll()).catch(() => {});
    const stored = await watch.saved(p).then(() => true, () => false);
    check(p.who + ': a short rest, then a long rest (full HP, hit dice back, saved)', short && long && stored, await p.evaluate(() => ({ hp: S.hp, max: D.hpMax, hd: S.hd, ed: D.ed })));
  }
  await shot(corwin, '4-rested');

  // ── 22:30 everyone leaves; the DM deletes the table ──
  for (const p of ps) {
    await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('[data-act=srtleave]');
    await p.click('[data-act=srtleave]');
    check(p.who + ' leaves the table', await watch.until(p, () => !SR.tables.length && !SR.table, null, 10000));
  }
  await d.reload(); await d.waitForSelector('.dmtable');
  check('the DM screen shows nobody at the table', await d.evaluate(() => !document.querySelector('[data-kick]')), await d.evaluate(() => document.querySelector('.dmtable p').textContent));
  await d.click('#dmleave'); await d.click('#dmdelyes');
  check('the DM deletes the table', await watch.until(d, () => !!document.querySelector('#dmmake') && !document.querySelector('.dmtable'), null, 10000));
  check('the page is never wider than the screen (DM and every sheet)', (await Promise.all([d, ...ps].map(p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)))).every(Boolean));
  for (const p of [d, ...ps]) check((p.who || 'DM') + ': no page errors or CSP blocks all evening', !p.errs.length, p.errs);
  for (const p of [d, ...ps]) await p.context().close();
}

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  for (const m of MODES) { console.log('── ' + m); await evening(b, m).catch(e => { fails++; console.log('FAIL [' + m + '] stopped: ' + e.message.split('\n')[0]); }); }
  await b.close();
  console.log(fails ? fails + ' failed' : 'table night: all passed'); process.exit(fails ? 1 : 0);
})();
