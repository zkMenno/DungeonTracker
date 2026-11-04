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
    ok('first open with a drop on this device: the sheet leaves the item out, the server keeps D&D Beyond\'s count', !t.here && t.stored === r.qty);
    await q.evaluate(() => { S.gear = {}; save(); addedChanged(); return pushPlay(); });   // back as D&D Beyond has it
  }
  { const bad = [p.errs, q.errs].flat(); ok('no page errors or CSP blocks' + (bad.length ? ': ' + JSON.stringify(bad) : ''), !bad.length); } await b.close();
})();
