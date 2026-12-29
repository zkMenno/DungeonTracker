// The DM's fight as a DM sees it on a phone, a tablet and a laptop (#1022, #1023, #1024, #1025; from the fan-out audit
// of 19 Dec): the page never jumps away from what was tapped, Next turn and End fight each keep one place, every state
// of a fight says one next step, and counts and hit points read true. One DM at a code table, invented monsters, many
// enemies and a 55-letter name; no players. Geometry is read from the page (boxes), not from pictures.
// Screenshots of each state go to $OUT (dmfight-<width>-<theme>-<state>.png), for the design judge.
// Run: node tools/test/web/e2e-dmfight-ux.js [server URL], or through bash tools/verify.sh e2e-dmfight-ux.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab');
const B = watch.B, LONG = 'Benachrichtigungseinstellungendrache of the Sunless Hall';
(async () => {
  const { ok } = watch;
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  for (const [w, h, theme] of [[320, 700, 'light'], [390, 844, 'dark'], [768, 1024, 'light'], [1280, 800, 'light']]) {
    const at = w + ' px: ', phone = w < 720;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: 'reduce', locale: 'en-US' });
    const d = await ctx.newPage(); d.setDefaultTimeout(15000); d.errs = []; watch(d, d.errs); await d.addInitScript(t => localStorage.setItem('dt-mode', t), theme);
    await d.goto(B + '/#signin'); await d.fill('input[name=email]', 'dfux' + w + Date.now() + '@example.test'); await d.evaluate(() => { document.querySelector('.pwbox').open = true; }); await d.fill('input[name=password]', watch.PW);
    await d.evaluate(watch.makeAccount); await d.click('#pwgo'); await d.waitForSelector('#add');
    await d.goto(B + '/dm.html'); await d.waitForSelector('#dmmake');
    await d.evaluate(() => { document.querySelector('#dmmake').open = true; }); await d.fill('#dmname', 'Sunless Citadel'); await d.click('#dmmakego'); await d.waitForSelector('#dmfoes', { state: 'attached' });
    // two frames, so the browser's own scroll anchoring has had its say before a box is read
    const settle = () => d.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    // a tap the way a thumb does it: the target is brought into view first, then its place is read, then the tap
    const tap = async sel => { const l = d.locator(sel).first(); await l.evaluate(e => e.scrollIntoView({ block: 'center' })); await settle();
      const y = await l.evaluate(e => e.getBoundingClientRect().top); await l.click(); await settle(); return y; };   // (evaluate waits for the element when a live redraw has just replaced it; boundingBox answered null)
    // the free part of the screen: under the tab bar (from 1100 px it is a menu at the side and covers nothing), above the phone's dock
    const seen = sel => d.evaluate(s => { const e = document.querySelector(s); if (!e) return { gone: s }; const r = e.getBoundingClientRect(), n = document.querySelector('.dmtabs'), bar = getComputedStyle(n).flexDirection === 'column' ? { bottom: 0 } : n.getBoundingClientRect(), k = document.querySelector('.dmdock');
      const lo = k && k.getClientRects().length ? k.getBoundingClientRect().top : innerHeight, l = e.closest('.foelist'), L = l && l.getBoundingClientRect();
      return { in: r.top >= bar.bottom - 1 && r.bottom <= lo + 1 && (!L || (r.top >= L.top - 1 && r.top < L.bottom)), top: r.top, bar: bar.bottom, bottom: r.bottom, lo }; }, sel);
    const box = sel => d.evaluate(s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }, sel);
    const text = sel => d.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, sel);
    const helps = () => d.evaluate(() => [...document.querySelectorAll('#dmturns p')].filter(p => p.getClientRects().length && !p.closest('.dmcallout') && !/^Round \d+$/.test(p.textContent.trim())).map(p => p.textContent.replace(/\s+/g, ' ').trim()));
    const wide = () => d.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    const home = async sel => { await d.evaluate(s => { const e = document.querySelector(s); scrollTo(0, 0); if (e) scrollBy(0, e.getBoundingClientRect().top - (innerWidth >= 1100 ? 0 : document.querySelector('.dmtabs').getBoundingClientRect().height) - 24); }, sel); await settle(); };
    // (the phone's dock comes back a moment after a field lets go: dm.css)
    const shot = async n => { if (phone) await d.waitForFunction(() => getComputedStyle(document.querySelector('.dmdock')).visibility === 'visible'); await d.screenshot({ path: watch.shot('dmfight-' + w + '-' + theme + '-' + n + '.png') }); };

    // ── the tab, scrolled down on another one ──
    await dmTab(d, 'settings'); await d.evaluate(() => scrollTo(0, 400)); await settle(); await dmTab(d, 'combat'); await settle();
    const head = await seen('#dmturns h2'); ok(at + 'Combat opens with its first heading under the tab bar', head.in, head);

    // ── empty, then New fight ──
    let one = await helps(); ok(at + 'before a fight: one help line, and New fight is the main button', one.length === 1 && await d.evaluate(() => document.querySelector('#dmfight').classList.contains('primary') && !document.querySelector('#foeinit, #dmend, #dmnext')), one);
    ok(at + 'the empty list points at Add enemies and the Monster book', /Pick some from the Monster book/.test(await text('#dmfight2')));
    await home('#dmturns'); await shot('1-empty');
    await tap('#dmfight'); one = await helps();
    ok(at + 'after New fight: one line with the next step (add enemies, roll); New fight is gone', one.length === 1 && /add enemies/.test(one[0]) && /Roll initiative/.test(one[0]) && !await d.$('#dmfight') && await d.evaluate(() => document.querySelector('#foeaddmore').classList.contains('primary')), one);
    const end0 = await box('#dmend'); await home('#dmturns'); await shot('2-new-fight');

    // ── a new enemy with a long name: saved, its row is on screen; Add to fight leaves the button where it was ──
    await tap('#foenew'); await d.fill('#foename', LONG); await d.fill('#foehp', '30'); await d.fill('#foeac', '14'); await tap('#foesave');
    const saved = await seen('#dmlib .foetn'); ok(at + 'a saved enemy: its name is on screen', saved.in, saved); await shot('2a-enemy-saved');
    let y = await tap('[data-foeadd]'), now = await box('[data-foeadd]');
    ok(at + 'Add to fight in My enemies: the button stays under the thumb', now && Math.abs(now.y - y) <= 2, { y, now });
    ok(at + '…and the row says it was added', /added to the fight/.test(await text('#dmlib .foetype')), await text('#dmlib .foetype')); await shot('2b-added-from-my-enemies');
    await home('#dmfight2'); await shot('2c-one-enemy');
    await d.waitForSelector('[data-foebadd]'); await d.fill('#foebq', 'goblin'); await d.waitForFunction(() => document.querySelectorAll('[data-foebadd]').length < 8);
    for (let i = 0; i < 5; i++) await d.click('[data-foebn="1"]');
    const gob = '[data-foebadd*="goblin-warrior"]'; y = await tap(gob); now = await box(gob);
    ok(at + 'Add to fight in the Monster book: the button stays under the thumb', now && Math.abs(now.y - y) <= 2, { y, now });
    const said = await seen('.foebmsg'); ok(at + '…with "6 added to the fight" on that row, on screen', said.in && /^6 added to the fight/.test(await text('.foebmsg')), [said, await text('.foebmsg')]); await shot('2d-added-from-book');
    await d.fill('#foebq', 'wolf'); await d.waitForSelector('[data-foebadd$=":wolf"]'); await d.click('[data-foebn="-1"]'); await d.click('[data-foebn="-1"]'); await tap('[data-foebadd$=":wolf"]');
    ok(at + '11 enemies in the fight', (await d.$$('.foerow')).length === 11, (await d.$$('.foerow')).length);

    // ── before the roll, after the roll ──
    one = await helps(); ok(at + 'enemies in, not rolled: one line, Roll initiative is the main button', one.length === 1 && /Roll initiative/.test(one[0]) && await d.evaluate(() => document.querySelectorAll('#dmturns .btn.primary').length === 1 && document.querySelector('#foeinit').classList.contains('primary')), one);
    await home('#dmturns'); await shot('3-before-roll');
    await tap('#foeinit'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3 && !document.querySelector('#foeinit')); await settle();
    one = await helps(); ok(at + 'rolled: Roll initiative and New fight are gone, Next turn is the main button, one line', one.length === 1 && await d.evaluate(() => !document.querySelector('#dmfight') && document.querySelectorAll('#dmturns .btn.primary').length === 1 && document.querySelector('#dmnext').classList.contains('primary')), one);
    await home('#dmturns'); await shot('4-rolled');

    // ── Next turn: one tap, one place, every turn ──
    const spots = [], ends = [], on = [];
    for (let i = 0; i < 7; i++) { spots.push(JSON.stringify(await box('#dmnext'))); ends.push(await box('#dmend')); on.push(await text('#dmturns li.on .dmtn')); await d.click('#dmnext'); await settle(); }
    const N = JSON.parse(spots[0]), E = ends[0];
    ok(at + 'Next turn: the same place on screen for 7 turns, one tap each', new Set(spots).size === 1 && new Set(on.slice(0, 3)).size === 3, { spots: [...new Set(spots)], on });
    ok(at + '…and on screen without scrolling', N.y >= 0 && N.y + N.h <= h && N.h >= 44, N);
    ok(at + 'End fight: its place in the card has not moved since New fight, and it never overlaps Next turn', E.x === end0.x && E.w === end0.w && (E.x + E.w <= N.x - 60 || E.y + E.h <= N.y - 60 || E.y >= N.y + N.h + 60 || (phone && E.y + E.h <= N.y)), { E, N, end0 });
    if (phone) { const f = await box('#dmfab'); ok(at + 'Next turn sits in the dock beside the dice, not over them', N.y >= h - 64 && N.x + N.w <= f.x, { N, f });
      await d.evaluate(() => scrollTo(0, document.querySelector('#dmfight2').getBoundingClientRect().top + scrollY)); await settle(); ok(at + '…also with the enemies on screen', JSON.stringify(await box('#dmnext')) === spots[0]);
      await d.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await settle();
      ok(at + '…and at the end of the page the footer goes behind it', await d.evaluate(([x, y]) => (document.elementFromPoint(x, y) || {}).id, [N.x + N.w / 2, N.y + N.h / 2]) === 'dmnext'); await shot('4b-page-end');
      await dmTab(d, 'overview'); await settle(); const top = await seen('#dmoparty h2'); ok(at + 'the Overview, opened from the end of the page, starts under the tab bar', top.in, top); ok(at + '…and Next turn is in the same place on the Overview', JSON.stringify(await box('#dmonext')) === spots[0], await box('#dmonext')); await shot('9-overview'); await dmTab(d, 'combat'); }
    ok(at + 'Overview and Combat give the order one name', await d.evaluate(() => { const t = s => document.querySelector(s + ' h2').textContent.replace(/[^a-z ]/gi, '').trim(); return !!t('#dmturns') && t('#dmturns') === t('#dmoturns'); }));

    // ── opening rows: the name stays in view, from a closed list and with another row open above ──
    const row = n => '.foerow:nth-child(' + n + ')';
    for (const n of [5, 9, 1, 7]) { await tap(row(n) + ' .foehead'); const s = await seen(row(n) + '.open .foename'), a = await seen(row(n) + ' .foehpedit'); ok(at + 'row ' + n + ' opened: its name is in view, and so is its Damage button', s.in && a.in, { s, a }); if (n === 1) await shot('5-long-name-open'); }
    ok(at + 'full HP: the bar is not red', await d.evaluate(() => { const c = e => getComputedStyle(e).backgroundColor, p = document.createElement('i'); p.style.background = 'var(--hp)'; document.body.append(p); const red = c(p); p.remove(); return c(document.querySelector('.foerow:nth-child(9) .foebar>span')) !== red; }));
    const amt = await box('#foeamt'), hurt = await box('[data-foehurt]'); ok(at + 'the amount box holds 4 digits (90 px or more) and is as tall as its buttons', amt.w >= 90 && Math.abs(amt.h - hurt.h) <= 2, { amt, hurt });
    const heal = await box('[data-foeheal]'); ok(at + '#1112: Damage left, Heal right on one line, each with its heart, as on the sheet and the map', hurt.x < heal.x && hurt.y === heal.y && hurt.h === heal.h && await d.evaluate(() => ['[data-foehurt]', '[data-foeheal]'].every(s => !!document.querySelector(s + ' [aria-hidden]') && document.querySelector(s).scrollWidth <= document.querySelector(s).clientWidth + 1)), { hurt, heal });
    if (w < 960) ok(at + 'the enemy list has no scroll box of its own', await d.evaluate(() => { const l = document.querySelector('.foefightl'); return l.scrollHeight <= l.clientHeight + 1; }));
    ok(at + 'one row of choices for what players see, exactly one pressed, one of them says Bloodied', await d.evaluate(() => { const l = [...document.querySelectorAll('.foevis button')]; return l.filter(x => x.getAttribute('aria-pressed') === 'true').length === 1 && l.filter(x => /Bloodied/.test(x.textContent)).length === 1; }), await text('.foevis'));

    { const m = await d.evaluate(() => { const b = [...document.querySelectorAll('.foemore .btn')].map(e => e.getBoundingClientRect()); return { n: b.length, tops: new Set(b.map(r => Math.round(r.top + r.height / 2))).size, left: b[0].left < b[1].left, h: Math.min(...b.map(r => r.height)) }; });
      ok(at + 'Remove, Stat block and Conditions share one line, Remove apart on the left', m.n === 3 && (m.tops === 1 || w === 320) && m.left && m.h >= 44, m); }
    // ── damage: Bloodied, then Down; the count and the order ──
    await d.fill('#foeamt', '6'); await tap('[data-foehurt]'); let s = await seen('.foerow.open .foename');
    ok(at + 'half its HP or less: the row says Bloodied, the name still in view', /Bloodied/.test(await text('.foerow.open .foehead')) && s.in, s);
    await d.evaluate(() => document.activeElement.blur()); await shot('6-bloodied');
    const label = k => d.evaluate(k => [...document.querySelectorAll('#dmturns .dmtn')].map(e => e.textContent.trim()).find(t => t.startsWith(k)) || '', k);
    const kind = (await text('.foerow.open .foename')).replace(/ \d+$/, ''), all = kind === 'Wolf' ? 4 : 6;
    const was = await label(kind); await d.fill('#foeamt', '99'); await tap('[data-foehurt]'); s = await seen('.foerow.open .foename');
    ok(at + 'one Down: the turn order counts the ones still up', was === kind + ' ×' + all && await label(kind) === kind + ' ×' + (all - 1), { was, now: await label(kind) });
    ok(at + '…and the name of the Down enemy is still in view', s.in, s); await d.evaluate(() => document.activeElement.blur()); await home('#dmturns'); await shot('7-one-down');
    for (let i = 1; i <= 11; i++) { if (await d.evaluate(i => document.querySelectorAll('.foerow')[i - 1].classList.contains('down'), i)) continue; if (!await d.$(row(i) + '.open')) await tap(row(i) + ' .foehead'); await d.fill('#foeamt', '99'); await tap('[data-foehurt]'); }
    one = await helps(); await d.evaluate(() => document.activeElement.blur());
    ok(at + 'all Down: the three rows stay, struck through, with the Round; Next turn waits, End fight is the main button', await d.evaluate(() => { const l = [...document.querySelectorAll('#dmturns .dmturnl li')];
      return l.length === 3 && l.every(x => /Down/.test(x.textContent) && /line-through/.test(getComputedStyle(x.querySelector('.dmtnn')).textDecorationLine)) && /Round \d/.test(document.querySelector('#dmturns').textContent) && document.querySelector('#dmnext').disabled && document.querySelector('#dmend').classList.contains('primary'); }) && one.length === 1 && /All enemies are down/.test(one[0]), one);
    await home('#dmturns'); await shot('8-all-down');

    // ── End fight, Undo ──
    const before = await d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(x => x.textContent).join('|') + document.querySelector('.dmround').textContent);
    y = await d.evaluate(() => document.querySelector('#dmturns h2').getBoundingClientRect().top); await d.click('#dmend'); await settle();
    const y2 = await d.evaluate(() => document.querySelector('#dmturns h2').getBoundingClientRect().top); one = await helps();
    ok(at + 'End fight: "Fight over" with Undo, no page jump, the open row closed', one.length === 1 && /^Fight over/.test(one[0]) && !!await d.$('#dmundo') && Math.abs(y2 - y) <= 2 && !await d.$('.foerow.open'), { one, y, y2 });
    await shot('8b-over');
    await d.click('#dmundo'); await settle();
    const back = () => d.evaluate(() => [...document.querySelectorAll('#dmturns .dmturnl li')].map(x => x.textContent).join('|') + (document.querySelector('.dmround') || {}).textContent);
    ok(at + 'Undo: the fight is back as it was, same round, same rows', await back() === before && !!await d.$('#dmend'), await back());
    // the server hears End, then the Undo: its "no fight" must not end it here again, and a reload still has the fight
    await d.waitForLoadState('networkidle').catch(() => {}); ok(at + '…and stays once the server has answered', await back() === before && !!await d.$('#dmend'), await back());
    await d.reload(); await dmTab(d, 'combat'); await d.waitForFunction(() => document.querySelectorAll('#dmturns .dmturnl li').length === 3).catch(() => {});
    ok(at + '…also after a reload', await back() === before, await back());
    // ── #1077: a dragon (the tallest row), the Monster book's buttons, and an order before New fight ──
    await d.fill('#foebq', 'adult red'); await d.waitForSelector('[data-foebadd*="adult-red-dragon"]'); await tap('[data-foebadd*="adult-red-dragon"]');
    const B2 = await d.evaluate(() => { const [s, a] = ['[data-foebsave]', '[data-foebadd]'].map(q => document.querySelector(q).getBoundingClientRect()); return { line: Math.abs((s.top + s.bottom) / 2 - (a.top + a.bottom) / 2) < 3, right: a.left > s.right, one: a.height <= 52 && s.height <= 52 }; });
    ok(at + 'Monster book: Save to my list and Add to fight share a line, Add to fight on the right', B2.line && B2.right && B2.one, B2);
    ok(at + 'the dragon\'s closed row names what is left', /Legendary actions: 3 of 3 left/.test(await text('.foerow:last-child .foetags')), await text('.foerow:last-child .foetags'));
    await tap('.foerow:last-child .foehead'); if (w >= 960) { const D = await d.evaluate(() => ({ row: document.querySelector('.foerow.open').offsetHeight, box: document.querySelector('.foefightl').clientHeight })); ok(at + 'an open dragon fits the list\'s box, whole (the box cut it off)', D.row <= D.box, D); }
    await d.click('#dmend'); await settle();
    await tap('[data-dmtab="rolls"]'); await d.click('[data-die="20"]'); await d.click('#dminit'); await d.fill('#dmlabel', 'bandits'); await d.click('#dmroll'); await dmTab(d, 'combat'); await d.waitForSelector('#dmfight');
    await d.waitForSelector('#dmturns .dmturnl li'); const N2 = await d.evaluate(() => ({ fight: document.querySelector('#dmfight').classList.contains('primary'), next: document.querySelector('#dmnext').classList.contains('primary') }));
    ok(at + 'someone rolled before New fight: New fight is the main button, Next turn is not', N2.fight && !N2.next, N2);
    ok(at + 'nothing wider than the screen', await wide()); ok(at + 'no page errors', !d.errs.length, d.errs);
    await ctx.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
