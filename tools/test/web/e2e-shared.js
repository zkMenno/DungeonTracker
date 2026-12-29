// A sheet shared with the party opens read-only for the others: live numbers, a banner, nothing changes, nothing
// is stored on the viewer's device, and the owner's server copy stays the owner's. A public sheet opened by its link
// works the same for a signed-in player outside the party (sheet and live tracker; never its story notes, #548).
// Run: node tools/test/web/e2e-shared.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Uses fresh email addresses each run.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B;
// A JSON request to the server; returns the parsed answer.
const api = async (path, opt={}) => (await fetch(B+path, {...opt, headers:{'content-type':'application/json', ...(opt.headers||{})}})).json();
(async () => {
  // Prints PASS/FAIL for one check (with the detail on a failure) and marks the run failed if it didn't pass.
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await watch.su(B));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const t = Date.now();
  // A player in their own browser context: signs up and adds the character at link. p.cid is the character record
  // id, p.path its sheet address, p.errs the page errors and CSP blocks.
  const player = async (email, link) => {
    const ctx = await b.newContext({viewport:{width:390,height:844}, colorScheme:'dark'}); const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.errs = []; watch(p, p.errs);
    await watch.signUp(p, B, email);
    await p.fill('#add input[name=url]', link); await p.click('#add button'); await watch.onboard(p); await p.waitForURL(/\/[a-z0-9-]+\/\d+$/); await p.waitForSelector('#vitals'); await p.waitForTimeout(800);
    p.cid = await p.evaluate(() => window.SHEET.character.id); p.path = new URL(p.url()).pathname; return p;
  };
  const a = await player('viewer'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000002');   // Pip
  const h = await player('owner'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000001');    // Corwin
  // both verified by the superuser; Corwin's owner shares him with the party and sets HP 30
  for (const p of [a, h]) await api('/api/collections/characters/records/'+p.cid, {method:'PATCH', headers:{Authorization: su}, body: JSON.stringify({verified:true})});
  const htok = await h.evaluate(() => window.SHEET.pb.authStore.token);
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: htok}, body: JSON.stringify({visibility:'party'})});
  await h.evaluate(() => { S.hp = 30; save(); }); await h.waitForTimeout(1500);   // the owner's tracker, saved to the server

  // the viewer finds Corwin under "Shared with you" and opens it
  await a.goto(B+'/'); await a.click('[data-hometab=party]'); await a.waitForSelector('#shared .ch a.open');
  ok('Corwin is listed under Shared with you', !!(await a.$('#shared a.open[href="'+h.path+'"]')));
  ok('QA 27 Nov: his card says "Shared with the party and DM", not the owner\'s own "My party…"', await a.evaluate(p => { const r = document.querySelector('#shared a.open[href="'+p+'"]').closest('.ch').textContent; return /Shared with the party and DM/.test(r) && !/My party and DM can see/.test(r); }, h.path));
  await a.click('#shared a.open[href="'+h.path+'"]'); await a.waitForSelector('#vitals'); await a.waitForTimeout(1500);
  ok('opens read-only with a banner', await a.evaluate(() => VIEW && !!document.querySelector('.viewbar') && document.body.classList.contains('viewonly')));
  ok('shows the owner\'s live HP (30)', await a.evaluate(() => S.hp) === 30, await a.evaluate(() => S.hp));
  // taps that would change it are refused
  const before = await a.evaluate(() => JSON.stringify(S));
  await a.evaluate(() => document.querySelector('#res').scrollIntoView());
  // #587: the tracker's pip once the tab shows it (a fixed 300 ms under load found none, so nothing was tapped)
  await a.evaluate(() => showTab('combat')); const pip = await a.waitForSelector('#res .pip', { timeout: 10000 }).catch(() => null);
  // #587: watch for the note from before the tap: it hides itself after 2.2 s (src/engine/20-events.js viewNote), and
  // under load a tap's own round trip took longer than that, so a look afterwards found it gone (or not made yet)
  const noted = watch.until(a, () => { const n = document.querySelector('#viewnote'); return !!n && !n.hidden; }, null, 10000);
  // the tap goes to the pip that is there now, in one step on the page (#587, 1 in 5 under load: the pip tapped, no
  // change, no note; best guess, the pip was drawn again between the pointer's press and release, so the click landed
  // on the panel, not a button). The read-only guard is the same document click handler (src/engine/20-events.js).
  if (pip) await a.evaluate(() => document.querySelector('#res .pip').click());
  const tapped = { note: await noted, same: await a.evaluate(b => JSON.stringify(S) === b, before) };
  ok('tapping a tracker changes nothing and says why', !!pip && tapped.same && tapped.note, { pip: !!pip, ...tapped });
  // #409 (Menno, 26 Nov): a viewer opens the HP, Core stats and Conditions drawers to read them; changes stay blocked
  { const r = {}, s0 = await a.evaluate(() => JSON.stringify(S));
    await a.evaluate(() => scrollTo(0, 0));
    for (const [k, sel] of [['hp', '[data-act="hpmenu"]'], ['stats', '[data-act="statsmenu"]'], ['cond', '[data-act="condmenu"]']]) {
      const t = await a.$('#vitals ' + sel + ', ' + sel); if (!t) { r[k] = 'no opener'; continue; }
      await t.click(); await a.waitForFunction(k => !document.querySelector('#hpedit').hidden && drawerKind === k, k, { timeout: 3000 }).catch(() => {});
      r[k] = await a.evaluate(k => !document.querySelector('#hpedit').hidden && drawerKind === k, k);
      if (k === 'hp') {   // the drawer shows the live HP; Heal is greyed out and does nothing; the amount box can't be typed in
        r.hpShown = await a.evaluate(() => document.querySelector('#hpedit').textContent.includes(String(S.hp)));
        r.dim = await a.evaluate(() => { const h = document.querySelector('#hpedit [data-act="heal"], #hpedit [data-act="hpadj"]'); return !!h && h.getAttribute('aria-disabled') === 'true'; });
        r.boxOff = await a.evaluate(() => { const i = document.querySelector('#hpamt'); return !i || i.disabled; });
        await a.screenshot({ path: watch.shot('shared-viewer-hp.png') }).catch(() => {});
        const h = await a.$('#hpedit [data-act="heal"], #hpedit [data-act="hpadj"]'); if (h) await h.click({ force: true });
      }
      if (k === 'cond') {   // its OK button closes it for a viewer too (batch p review: condclose was blocked)
        // #587, #707: click by selector once open (avoids stale handle if live sync repaints) and wait up to 15 s under load
        // #1163: and once it stands still (.settling is gone, src/engine/18c-drawers.js markScroll). While the drawer unfolds,
        // OK slides down about 70 px, so the press hit OK and the release, 1 to 13 ms later, the text above it
        const selOk = '#hpedit:not([hidden]):not(.settling) [data-act="condclose"]';
        const okb = await a.waitForSelector(selOk).catch(() => null);
        r.okTap = okb ? await a.click(selOk).then(() => true, e => e.message.split('\n')[0]) : 'no OK button';
        // #431: the drawer folds shut (170 ms, then a timer: src/engine/04-dice.js foldShut); wait for it to be shut
        r.condOk = await a.waitForFunction(() => { const el = document.querySelector('#hpedit'); return !!el && el.hidden; }, null, { timeout: 15000 }).then(() => true, () => false);
      }
      await a.evaluate(() => closeDrawer()); await a.waitForFunction(() => document.querySelector('#hpedit').hidden, null, { timeout: 5000 }).catch(() => {});
    }
    r.same = await a.evaluate(b => JSON.stringify(S) === b, s0);
    ok('a viewer opens the HP, Core stats and Conditions drawers (Conditions\' OK closes it), and still can\'t change anything', r.hp === true && r.stats === true && r.cond === true && r.condOk === true && r.hpShown && r.dim && r.boxOff && r.same, r); }
  ok('nothing of it is kept on the viewer\'s device', await a.evaluate(() => !Object.keys(localStorage).some(k => /-play-900000001$/.test(k))));
  ok('…neither its tracker (view key) nor a copy of the sheet', await a.evaluate(() => !localStorage.getItem(SKEY) && !localStorage.getItem('sheet-cache-' + window.SHEET.character.id)));
  // the owner changes HP: the viewer sees it without reloading
  await h.evaluate(() => { S.hp = 12; save(); }); await h.waitForTimeout(2500);
  ok('owner\'s change shows up live (12)', await a.evaluate(() => S.hp) === 12, await a.evaluate(() => S.hp));
  // the owner's tracker on the server is untouched by the viewer
  const rec = await api('/api/collections/play/records?filter='+encodeURIComponent('character="'+h.cid+'"'), {headers:{Authorization: htok}});
  ok('server copy still the owner\'s (12)', rec.items && rec.items[0] && rec.items[0].state.hp === 12);
  await a.screenshot({path: watch.shot('shared-view.png')});

  // ── A public sheet opened by its link, by someone outside the party ──
  // Public sheets are link-only: the server lets a stranger read the character only when the request names the link
  // (query h + d, findSheet in web/sheet-boot.js), and its tracker and notes only with the character's id (query c).
  // A signed-in player with no shared campaign (Kestra, in no campaign, not verified) opens Corwin's link and sees the
  // sheet and the live tracker, but not the owner's story notes (#548, Menno 1 Dec 2026: a Public sheet's notes stay hidden;
  // until then anyone signed in with the link read them).
  const z = await player('stranger'+t+'@example.test', 'https://www.dndbeyond.com/characters/900000003');   // Kestra
  await api('/api/collections/characters/records/'+h.cid, {method:'PATCH', headers:{Authorization: htok}, body: JSON.stringify({visibility:'public'})});
  await h.evaluate(() => DB.collection('notes').doc().set({ text: 'Link-only story note', kind: 'story', done: false, at: Date.now() }));
  await z.goto(B+h.path); await z.waitForSelector('#vitals'); await z.waitForTimeout(1500);
  ok('public link: a stranger opens the sheet read-only', await z.evaluate(n => VIEW && DATA.name === n, await h.evaluate(() => DATA.name)));
  ok('public link: the stranger sees the owner\'s tracker (12)', await z.evaluate(() => S.hp) === 12, await z.evaluate(() => S.hp));
  await z.evaluate(() => showTab('notes')); await z.waitForTimeout(800);
  ok('public link: the stranger doesn\'t see the owner\'s story notes (#548)', await z.evaluate(() => notesReady && !NOTES.some(n => n.text === 'Link-only story note')), await z.evaluate(() => [notesReady, NOTES.map(n => n.text)]));
  await h.evaluate(() => { S.hp = 21; save(); }); await h.waitForTimeout(2500);
  ok('public link: the owner\'s change shows up live (21)', await z.evaluate(() => S.hp) === 21, await z.evaluate(() => S.hp));
  await z.screenshot({path: watch.shot('public-link-view.png')});
  { const bad = [a.errs, h.errs, z.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); } await b.close();
})();
