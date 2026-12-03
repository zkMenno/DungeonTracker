// Web app: add an item (list fetched from items.json), it's saved to the account's tracker and shows on another
// device, while the server's copy of the character data stays as D&D Beyond has it.
// Run: node tools/test/web/e2e-items.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
// Order: run after e2e.js. It signs in as the account e2e.js makes (menno@example.test) and opens its character.
const {chromium} = require('playwright'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const b = await chromium.launch({executablePath: watch.CHROMIUM});
  // Prints PASS/FAIL for one check and marks the run failed if it didn't pass.
  const ok = (n, c) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n); };
  // A new "device" (browser context): signs in and opens the first character. p.errs collects errors and CSP blocks.
  const dev = async () => { const ctx = await b.newContext({viewport:{width:390,height:844}}); const p = await ctx.newPage(); p.errs = []; watch(p, p.errs); p.setDefaultTimeout(20000);
    await p.goto(B + '/#signin'); await p.fill('input[name=email]', 'menno@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-menno'); await p.click('button[value=in]');
    await p.waitForSelector('.ch a.open'); await p.click('.ch a.open'); await p.waitForSelector('#vitals'); await p.waitForTimeout(1500); return p; };
  const p = await dev();
  await p.evaluate(() => document.querySelector('[data-tab="gear"]').click());
  await p.click('[data-act="additem"]'); await p.waitForSelector('#itq'); await p.fill('#itq', 'crowbar'); await p.click('.irow[data-n="Crowbar"]'); await p.click('[data-i="add"]');
  await p.waitForTimeout(1500);
  ok('item list loads from items.json and Crowbar is added', await p.evaluate(() => ADDED.some(a => a.inv.name === 'Crowbar')));
  { const names = await p.evaluate(async () => (await (await fetch('/items.json')).json()).items.map(i => i.n));
    ok('…and the list has the SRD 5.2 tack, vehicles and Spell Scrolls of levels 2 to 9 (#506)', ['Saddle, Military', 'Wagon', 'Galley', 'Airship', 'Spell Scroll, Level 2', 'Spell Scroll, Level 9'].every(n => names.includes(n)));
    // (#506 review: an added item keeps only its first 260 characters, so each scroll's numbers come first and fit)
    const sc = await p.evaluate(async () => (await (await fetch('/items.json')).json()).items.filter(i => /^Spell Scroll, Level [2-9]$/.test(i.n)).map(i => i.d));
    ok('…each of those scrolls leads with its save DC and attack bonus, all within 260 characters', sc.length === 8 && sc.every(d => /^Save DC \d+, attack bonus \+\d+\./.test(d) && d.length <= 260), sc.map(d => d.length)); }
  const q = await dev();
  ok('another device shows the Crowbar', await q.evaluate(() => ADDED.some(a => a.inv.name === 'Crowbar') && DATA.inventory.some(i => i.name === 'Crowbar')));
  ok('the server copy of the character data stays as D&D Beyond has it', await q.evaluate(async () => { const c = await window.SHEET.pb.collection('characters').getOne(window.SHEET.character.id); return !c.data.inventory.some(i => i.added); }));
  // Item descriptions (sheet format v5, Menno 4 Nov): the stored sheet keeps each item's own text as plain text (the
  // server's markup check let it in), and tapping an item's name on the Gear tab opens it in a bubble
  {
    const st = await q.evaluate(async () => { const c = await window.SHEET.pb.collection('characters').getOne(window.SHEET.character.id), inv = c.data.inventory || [];
      return { v: c.data.v, n: inv.length, withDesc: inv.filter(i => typeof i.desc === 'string' && i.desc.length > 20).length, tags: inv.some(i => /<\s*[a-zA-Z!/?]/.test(i.desc || '')), kb: Math.round(JSON.stringify(c.data).length / 1000) }; });
    ok('the stored sheet keeps item descriptions as plain text (v' + st.v + ', ' + st.withDesc + ' of ' + st.n + ' items, ' + st.kb + ' KB)', st.v === 5 && st.n > 0 && st.withDesc >= st.n * 0.8 && !st.tags);
    await q.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await q.waitForTimeout(500);
    const nm = await q.evaluate(() => { const b = document.querySelector('[data-panel="gear"] .item .iname.term'); b.scrollIntoView({ block: 'center' }); return b.dataset.term; });
    await q.click('[data-panel="gear"] .item .iname.term'); await q.waitForTimeout(400);
    ok('tapping an item\'s name (' + nm + ') opens its D&D Beyond description', await q.evaluate(n => { const b = document.querySelector('#bubble'), i = DATA.inventory.find(x => x.name === n && x.desc);
      return !!b && !!i && b.innerText.replace(/\s+/g, ' ').includes(i.desc.split('\n')[0].slice(0, 40)); }, nm));
    await q.keyboard.press('Escape'); await q.waitForTimeout(200);
  }
  // A character too big for the server (characters.data holds 524,288 bytes, migration 1763400000; independent review M1, 4 Nov): the sync
  // says so in plain words instead of "Failed to update record", and the server's own size refusal is read the same way.
  // D&D Beyond's answer gets 1,200 invented spells with long texts (spells aren't cut to fit).
  {
    const big = await q.evaluate(async () => {
      const id = window.SHEET.character.id;
      let server = null;
      try { await window.SHEET.pb.collection('characters').update(id, { data: Object.assign({}, DATA, { pad: 'x'.repeat(540000) }) }); server = 'stored'; }
      catch (e) { server = { status: e.status, sized: sizeRefusal(e) }; }
      const raw = JSON.parse(JSON.stringify(await window.SHEET.read()));
      // spell texts are never cut to fit (fitData trims items, Grow, actions and features since 8 Nov), so 1,200 invented
      // spells with long texts still make the character too big after trimming
      const cs = (raw.data.classSpells && raw.data.classSpells[0]) || (raw.data.classSpells = [{ characterClassId: (raw.data.classes[0] || {}).id, spells: [] }])[0];
      cs.spells = (cs.spells || []).concat(Array.from({ length: 1200 }, (_, k) => ({ prepared: true, definition: { id: 900000 + k, name: 'Invented Spell ' + k, level: 1, school: 'Evocation', description: '<p>' + 'An invented spell text for this test only. '.repeat(14) + '</p>' } })));
      window._bigRaw = raw; return { server, kb: Math.round(new TextEncoder().encode(JSON.stringify(compact(raw))).length / 1000) };
    });
    ok('the server refuses a characters.data over its size limit, and the app reads that refusal as "too big" (' + JSON.stringify(big.server) + ')', big.server && big.server.status === 400 && big.server.sized);
    for (const scheme of ['dark', 'light']) {
      await q.emulateMedia({ colorScheme: scheme });
      await q.evaluate(() => { syncRun(window._bigRaw); });
      let title = '';
      for (let k = 0; k < 6 && !/Couldn/.test(title); k++) {   // the pick window (and a "replace" question, if any): bring it all in
        await q.waitForSelector('.modal.confirm h3', { timeout: 15000 }); await q.waitForTimeout(400);
        title = await q.evaluate(() => document.querySelector('.modal.confirm h3').textContent);
        if (!/Couldn/.test(title)) { await q.click('.modal.confirm [data-m="1"]'); await q.waitForTimeout(500); }
      }
      const msg = await q.evaluate(() => document.querySelector('.modal.confirm p').textContent);
      ok('a sync of a ' + big.kb + ' KB character says it is too big to store, and what to do (' + scheme + ')', /Couldn/.test(title) && /too big to store in Dungeon Tracker/.test(msg) && /then sync again/.test(msg));
      { const dir = process.env.OUT || '/tmp/sheet-tests'; require('fs').mkdirSync(dir, { recursive: true }); await q.screenshot({ path: require('path').join(dir, 'sync-too-big-390-' + scheme + '.png') }); }
      await q.click('.modal.confirm [data-m="1"]'); await q.waitForTimeout(300);
    }
    await q.emulateMedia({ colorScheme: 'light' });
    ok('…and the stored character is still the one from before', await q.evaluate(async () => { const c = await window.SHEET.pb.collection('characters').getOne(window.SHEET.character.id); return c.data.v === 5 && !c.data.pad && c.data.feats.length < 600; }));
  }
  // The first open saves D&D Beyond's own items to the server (web/sheet-boot.js, DDB_INV), never this device's drops
  // (S.gear, engine §2): a device that dropped all of an item opens the character while the server has no data for it.
  {
    const r = await q.evaluate(() => { const i = DDB_INV.find(x => (x.qty || 0) > 0), s = JSON.parse(localStorage.getItem(SKEY)), n = Math.floor(i.qty);
      s.gear = { [i.id+':q']: n, [i.id+':e']: !!i.equipped, [i.id+':lost']: n }; localStorage.setItem(SKEY, JSON.stringify(s));
      return { id: i.id, qty: i.qty, cid: window.SHEET.character.id }; });
    await q.evaluate(c => window.SHEET.pb.collection('characters').update(c, { data: {} }), r.cid);
    await q.reload(); await q.waitForSelector('#vitals'); await q.evaluate(() => window.SHEET.saved);
    const t = await q.evaluate(async x => { const c = await window.SHEET.pb.collection('characters').getOne(window.SHEET.character.id); const it = (c.data.inventory || []).find(i => i.id === x.id);
      return { here: DATA.inventory.some(i => i.id === x.id), stored: it ? it.qty : null }; }, r);
    // (#194, Menno 17 Nov: a first open brings a new D&D Beyond copy, a full sync, which clears this device's marks)
    ok('first open with a drop on this device: the drop is cleared by that sync, the item shows, the server keeps D&D Beyond\'s count', t.here && t.stored === r.qty);
    await q.evaluate(() => { S.gear = {}; save(); addedChanged(); return pushPlay(); });   // back as D&D Beyond has it
  }
  { const bad = [p.errs, q.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); } await b.close();
})();
