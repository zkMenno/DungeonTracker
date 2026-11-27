// Font-size audit: is every piece of reading text as big as the page's body text? (Menno, 3 Nov 2026: "some body text
// font sizes are still too small"). Opens every page and pop-up of a LOCAL server (tools/devserver.sh reset fixtures)
// at phone and laptop width, signs in as an invented player with the invented test characters (never on staging or
// live), and lists visible text whose computed size is below the reading size (18 px: the home page's #main, the
// front page, the sheets, the DM screen). Grouped by element, with a sample, so a person can judge each group.
// Text that's small on purpose is listed apart and not flagged: buttons, tabs and form fields (controls, judged on
// their own scale), uppercase micro-labels, and the selectors in KEEP below (each with its reason; keep that list
// short). Everything else that's small is FLAGGED; the exit code is 1 if anything is.
// Run: node tools/font-audit.js http://127.0.0.1:8090 [out.json] [--shots folder]
// Needs playwright + Chromium (tools/test/web/watch.js).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const watch = require('./test/web/watch');
const args = process.argv.slice(2), SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const SITE = (args[0] || 'http://127.0.0.1:8090').replace(/\/$/, ''), OUT = args[1] && !args[1].startsWith('--') ? args[1] : null;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SITE)) { console.error('local servers only (it makes an account)'); process.exit(2); }
const REF = 18;   // px: the site's reading size
// Small on purpose (matched with el.closest): [selector, why]. Badges, kickers, dice faces, keyboard hints, …
const KEEP = [
  ['.betatag', 'the BETA badge next to the logo'],
  ['.eyebrow,.stepno,.kicker', 'eyebrows: short labels above a heading'],
  ['kbd,.kbd,.throwtxt small', 'keyboard hints ("Click or press Enter for an automatic throw" on the dice tray)'],
  ['.chip', 'tag chips (Story, To do, filters)'],
  ['.die,.rdice,.dicef,.dface', 'dice-face numbers on roll cards'],
  ['.legal table', 'the storage table on Privacy & terms, phones only: it already scrolls sideways at 14 px'],
  ['code', 'sample links in monospace: 16 px mono looks as big as the 18 px text around it'],
  ['.ab3','the ability next to a skill (DEX, WIS): a three-letter label'],
  ['.dc', 'the DC badge after a save or a tool'],
  ['.dtag', 'damage-type tag after a weapon\'s damage (slashing)'],
  ['.trlv', 'the level tag on a trait\'s title row'],
  ['.qrdraghint', 'the touch hint in Quick roll\'s uppercase Favourites label (like a keyboard hint)'],
];

// in the page: visible elements with their own text, their size and what kind of text they are
function scan([ref, keep]) {
  const sig = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].slice(0, 3).map(c => '.' + c).join('');
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION|svg|title)$/i.test(el.tagName)) continue;
    let own = ''; for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent;
    own = own.replace(/\s+/g, ' ').trim();
    if (!/\p{L}{2}/u.test(own)) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect(); if (r.width <= 2 || r.height <= 2) continue;   // (and screen-reader-only text)
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
    if (fs >= ref - 0.3) continue;
    const k = keep.find(([s]) => el.closest(s));
    const kind = el.closest('button,.btn,[role=tab],select,input,textarea,label.btn,summary.btn') ? 'control'
      : k ? 'keep: ' + k[1]
      : /uppercase/.test(cs.textTransform) || /small-caps/.test(cs.fontVariant) ? 'label (uppercase)'
      : 'FLAG';
    const p = el.parentElement;
    out.push({ kind, size: Math.round(fs * 10) / 10, where: (p ? sig(p) + ' > ' : '') + sig(el), text: own.slice(0, 60) });
  }
  return out;
}

(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), report = {}, sideways = [];
  // one invented player with Pip Mossbottom (fixtures 900000002: has a companion), made once
  let AUTH, SHEET, DMCODE;
  {
    const p = await b.newPage(); await p.goto(SITE + '/#signin'); await p.fill('input[name=email]', 'fontaudit' + Date.now() + '@example.test');
    await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-fontaudit');
    await p.evaluate(watch.makeAccount);
    await p.click('#pwgo'); await p.waitForSelector('#add'); await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002/x'); await p.click('#add button');
    await watch.onboard(p); await p.waitForSelector('#vitals', { timeout: 30000 }); await p.waitForTimeout(1500);
    SHEET = new URL(p.url()).pathname; AUTH = await p.evaluate(() => localStorage.getItem('pocketbase_auth')); await p.close();
  }
  const accountTab = p => p.evaluate(() => { const t = [...document.querySelectorAll('[role=tab]')].find(x => /Account/.test(x.textContent)); t.click(); });
  const tabNamed = re => p => p.evaluate(re => { const t = [...document.querySelectorAll('[role=tab]')].find(x => new RegExp(re).test(x.textContent)); t.click(); }, re);
  const sheetTabs = async (p, audit) => { for (const k of await p.evaluate(() => TABS.map(t => t[0]))) { await p.evaluate(k => showTab(k), k); await p.waitForTimeout(400); await audit('tab ' + k); } };
  // [name, path, signed in?, step (optional; gets the page and audit(label) for extra states)]
  const PAGES = [
    ['front', '/', false, async (p, audit) => {
      await p.evaluate(() => document.querySelectorAll('.faqlist details').forEach(d => { d.open = true; })); await audit('questions open');
      await p.click('.trybtn'); await p.waitForTimeout(600); await audit('try picker');
    }],
    ['signin', '/#signin', false, async p => { await p.evaluate(() => { const d = document.querySelector('.pwbox'); if (d) d.open = true; }); }],
    ['help', '/help.html', false],
    ['legal', '/legal.html', false, async (p, audit) => { await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; })); await audit('all open'); }],
    ['404', '/no-such-page', false],
    ['admin', '/admin.html', false],
    ['feedback', '/', false, async p => { await p.click('.foot [data-feedback]'); await p.waitForSelector('#fbpop.show'); }],
    ['try-brute', '/try.html?c=brute', false, async (p, audit) => {
      await sheetTabs(p, audit);
      await p.click('.hptile'); await p.waitForTimeout(600); await audit('hp drawer'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      await p.evaluate(() => showTab(TABS[0][0])); await p.click('[data-hit]'); await p.waitForTimeout(2500); await audit('roll card'); await p.evaluate(() => typeof closeRoll === 'function' && closeRoll());
      await p.evaluate(() => { const t = document.querySelector('button.term'); t.scrollIntoView(); toggleTip(t); }); await p.waitForTimeout(500); await audit('rules bubble'); await p.evaluate(() => closeTip());
    }],
    ['try-mage', '/try.html?c=mage', false, async (p, audit) => {
      await sheetTabs(p, audit);
      await p.click('#condbtn'); await p.waitForTimeout(600); await audit('conditions'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      await p.evaluate(() => toggleMenu()); await p.waitForTimeout(600); await audit('menu'); await p.evaluate(() => toggleMenu()); await p.waitForTimeout(400);
      await p.evaluate(() => openRollBox()); await p.waitForTimeout(600); await audit('quick roll'); await p.evaluate(() => closeRollBox()); await p.waitForTimeout(400);
      await p.evaluate(() => openRest('short')); await p.waitForTimeout(600); await audit('short rest'); await p.evaluate(() => closeRest()); await p.waitForTimeout(400);
      await p.evaluate(() => openRest('long')); await p.waitForTimeout(600); await audit('long rest'); await p.evaluate(() => closeRest()); await p.waitForTimeout(400);
      await p.evaluate(() => openDiceMaker()); await p.waitForTimeout(800); await audit('dice maker'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      await p.evaluate(() => { confirmBox('Leave the table?', 'Your changes on this device stay here until you come back.', 'Leave'); }); await p.waitForTimeout(500); await audit('confirm box'); await p.keyboard.press('Escape');
    }],
    ['tips', '/try.html?c=brute', false, null, { tips: true }],
    ['home', '/', true, async (p, audit) => {
      await p.click('#tmbtn'); await p.waitForTimeout(500); await audit('☰ menu'); await p.click('#tmbtn'); await p.waitForTimeout(300);
      await p.click('[data-hometab=party]'); await p.waitForTimeout(500); await audit('campaigns tab (invite, DM)');   // (the Party tab is Campaigns since #321)
      await accountTab(p); await p.waitForTimeout(500); await audit('account tab');
      await p.evaluate(() => { for (const b of document.querySelectorAll('#secem,#secpw')) b.click(); }); await p.waitForTimeout(500); await audit('sign-in & security open');
      await p.evaluate(() => { askYes('Remove Discord?', 'You can still roll in with your email. You can link Discord again any time.', 'Remove'); }); await p.waitForTimeout(500); await audit('askYes'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      await p.evaluate(() => done('Password saved', 'Use it next time you roll in.')); await p.waitForTimeout(500); await audit('done pop-up'); await p.waitForTimeout(3500);
      await p.evaluate(() => msg('Saved. Your links now use your new name.')); await p.waitForTimeout(400); await audit('toast #msg');
      await tabNamed('data')(p); await p.waitForTimeout(400); await p.click('#delacct'); await p.waitForTimeout(400); await audit('delete account step 1');
      await p.evaluate(() => { const u = pb.authStore.record.username; document.querySelector('#delname').value = u; }); await p.click('#delgo'); await p.waitForTimeout(400); await audit('delete account step 2');
    }],
    ['dm', '/dm.html', true, async (p, audit) => {
      // a new DM makes a table (the phone run); the laptop run finds it already made. Its code is on ⚙️ Settings
      // (the DM screen's tabs since batch m)
      await p.waitForSelector('#dmmake, #dmt-settings');
      if (await p.$('#dmmake')) { await p.evaluate(() => { document.querySelector('#dmmake').open = true; }); await p.fill('#dmname', 'Thursday fight club'); await p.click('#dmmakego'); }
      await p.waitForSelector('#dmt-settings'); await p.click('#dmt-settings');
      await p.waitForSelector('.dmtable code'); await p.waitForTimeout(800); await audit('with a table');
      DMCODE = await p.evaluate(() => document.querySelector('.dmtable code').textContent);
    }],
    ['sheet', 'SHEET', true, async (p, audit) => {
      await sheetTabs(p, audit);
      await p.evaluate(() => goTab('combat')); await p.waitForTimeout(500); await audit('companions (combat)');
      await p.evaluate(() => showTab('notes')); await p.waitForTimeout(500); await p.fill('#note-text', 'Met a talking crab at the docks. It owes us a favour.'); await p.click('[data-act=addnote]'); await p.waitForTimeout(800);
      await p.click('[data-act=noteedit]'); await p.waitForTimeout(500); await audit('note being edited');
      await p.evaluate(() => toggleMenu()); await p.waitForTimeout(600); await p.evaluate(() => document.querySelector('#menubox [data-act=install]').click()); await p.waitForSelector('#inpop'); await p.waitForTimeout(400); await audit('install prompt'); await p.click('#inpop .inok'); await p.waitForTimeout(300);
      // the turn order strip: join the DM table made above with its code, the DM starts a fight
      if (DMCODE) try {
        await p.evaluate(() => { goTab('notes'); setNoteScope('rolls'); }); await p.waitForSelector('#srcode'); await p.waitForTimeout(400); await audit('notes · rolls');
        await p.fill('#srcode', DMCODE); await p.press('#srcode', 'Enter'); await p.waitForFunction(() => SR.table && SR.unsub, null, { timeout: 10000 }).catch(() => {});
        const d = await p.context().newPage(); await d.goto(SITE + '/dm.html', { waitUntil: 'load' }); await d.waitForSelector('#dmfight'); await d.waitForTimeout(800); await d.click('#dmfight');
        await p.waitForSelector('#turnstrip .turnbar', { timeout: 10000 }); await p.evaluate(() => goTab(TABS[0][0])); await p.waitForTimeout(500); await audit('turn order strip');
        await p.evaluate(() => trToggle()); await p.waitForTimeout(500); await audit('turn order open'); await p.evaluate(() => trToggle());
        await d.waitForTimeout(800); report[`dm · in a fight · ${p.viewportSize().width < 600 ? 'phone' : 'laptop'}`] = await d.evaluate(scan, [REF, KEEP]); await d.close();
      } catch (e) { console.log('turn order: ' + String(e.message || e).split('\n')[0]); }
      p.evaluate(() => { syncWindow(); }); await p.waitForTimeout(1200); await audit('sync window');   // (last: it waits for a button)
    }],
  ];
  for (const [vn, w, h] of [['phone', 390, 844], ['laptop', 1280, 860]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await ctx.route(/^https:\/\/www\.dndbeyond\.com\//, r => r.abort());
    for (const [name, url, signed, step, o = {}] of PAGES) {
      const p = await ctx.newPage(), errs = []; watch(p, errs); p.setDefaultTimeout(15000);
      await p.addInitScript(([a, signed, tips]) => { try { localStorage.setItem('umami.disabled', '1'); if (tips) localStorage.removeItem('dt-tips'); else localStorage.setItem('dt-tips', '123');
        if (signed) localStorage.setItem('pocketbase_auth', a); else localStorage.removeItem('pocketbase_auth'); } catch (_) {} }, [AUTH, signed, !!o.tips]);
      const audit = async label => {
        const key = `${name} · ${label} · ${vn}`; report[key] = await p.evaluate(scan, [REF, KEEP]);
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) sideways.push(`${key}: ${wide} px wider than the screen`);
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${name}-${label.replace(/[^a-z0-9]+/gi, '_')}-${vn}.png`) }); }
      };
      try {
        // (a signed-in sheet and the DM screen keep a live connection open, so "network idle" never comes)
        await p.goto(SITE + (url === 'SHEET' ? SHEET : url), { waitUntil: signed && url !== '/' ? 'load' : 'networkidle', timeout: 30000 });
        if (signed && url !== '/') await p.waitForTimeout(1500);
        if (url === 'SHEET') await p.waitForSelector('#vitals', { timeout: 30000 });
        await p.waitForTimeout(o.tips ? 2500 : 1000);
        await audit('page');
        if (step) await step(p, audit);
      } catch (e) { console.log(`could not finish ${name} (${vn}): ${String(e.message || e).split('\n')[0]}`); }
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 1));
  // summary: one line per (where, size, kind), with the states it showed in
  const g = new Map();
  for (const [state, list] of Object.entries(report)) for (const x of list) {
    const k = `${x.kind}|${x.size}|${x.where}`; if (!g.has(k)) g.set(k, { ...x, states: new Set() }); g.get(k).states.add(state.split(' · ').slice(0, 2).join(' · '));
  }
  const rows = [...g.values()].sort((a, b) => (a.kind === 'FLAG' ? 0 : 1) - (b.kind === 'FLAG' ? 0 : 1) || a.kind.localeCompare(b.kind) || a.where.localeCompare(b.where));
  let flagged = 0;
  for (const r of rows) { if (r.kind === 'FLAG') flagged++; console.log(`${r.kind.padEnd(10)} ${String(r.size).padStart(5)}px  ${r.where}  "${r.text}"  [${[...r.states].slice(0, 3).join('; ')}${r.states.size > 3 ? ' +' + (r.states.size - 3) : ''}]`); }
  console.log(`\n${flagged} flagged group(s) of reading text under ${REF} px`);
  console.log(sideways.length ? 'SIDEWAYS SCROLL:\n' + sideways.join('\n') : 'nothing scrolls sideways');
  process.exitCode = flagged || sideways.length ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
