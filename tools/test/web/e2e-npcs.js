// The DM screen's 🎭 NPCs tab, end to end (#694; web/dm-npcs.js, the framing step web/token-frame.js, Add to fight
// through DMFoes.addNpc; server: #693's /api/npcs and /api/board/map/npcpic). Why: the DM's named NPCs keep their
// face, notes, size and stat block between sessions and devices, and go into the fight under their own name.
// The DM (laptop) runs a code table:
//   1. New NPC Bram, an Innkeeper, with notes; a wide picture uploaded through Remove background and the framing step,
//      dragged off-centre (and the arrow keys tried): the stored picture is square and its middle is the chosen point.
//      Linked to the book's Commoner, size Large, Inscribe, Add to fight: "Bram" with the Commoner's AC 10 and HP 4,
//      whose fight type's kind starts "Large" (the board sizes a token from that word: web/board.js place()); after a
//      reload the NPC, its picture, link and size are kept; My enemies unchanged.
//   2. Add to fight again: "Bram 1" and "Bram 2".
//   3. Mara linked to the Commoner saved in My enemies; that type deleted: "No stat block", Add to fight says
//      "Linked stat block gone" and the fight is unchanged; Mara still saves.
//   4. Search narrows the list; Delete asks first, Cancel keeps her, Delete deletes.
//   6. Inscribe offline: the typed form stays and says so; a save from a second tab, then this tab's: the server's
//      "changed on another device or tab" line; Close and open again: the newer record, and it saves. A picture
//      upload, then Remove picture, each after another tab's save: the same line, nothing changed on the server;
//      Remove picture offline says so in its own words.
//   7. Notes over 4 KB: refused before anything is sent.
//   8. <b>x</b> as name, public line and notes shows as text in the list, the profile and the fight's row (R4).
//   5. A second DM with 100 NPCs: the 101st gets the server's "full" line.
//   9. The co-DM: no NPCs tab, and /dm.html#npcs doesn't open it.
//  11. Show the table (#695), with Pip seated (a phone, on his sheet) and the table's tablet: an uploaded picture opens
//      with name and line on both within 2 s; an art-library NPC as art; an Innkeeper's drawing as a name-and-line
//      card; a tag in the line shows as text (nothing runs); the stored handouts hold no notes; a new NPC's button
//      waits for Inscribe; the co-DM has none. Screenshots: Pip's card at 390, light and dark (npcs-show-*.png).
//  12. The one uploader (#294): the picture area holds the drop zone and the DM's storage line; a picture dragged
//      onto the zone, or pasted into it, opens Remove background (Cancel sends nothing); a picture pasted into the notes
//      sends nothing; storage full (an admin's 1 MB, 3 MB used): the full message with that quota, nothing stored.
//  13. Unsaved changes ask first (#1109): Close, New, another NPC, a link that leaves DM Tools; a reload gets the browser's question.
//  10. Screenshots (npcs-*.png in $OUT): the tab bar at 320 px (it scrolls there, #1077), the list and the open
//      profile at 390 and 1280, light and dark, and the framing step; the enemy picture upload shows the same step.
// Run: node tools/test/web/e2e-npcs.js [server URL], or through bash tools/verify.sh e2e-npcs.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), zlib = require('zlib'), fs = require('fs');
const B = watch.B, OUT = process.env.OUT || '/tmp/verify', PICK = '#npcprof .upzone [data-up=pick]';
function png(w, h, px) {   // an RGBA PNG made here (as e2e-bgremove)
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const rows = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(rows, y * (w * 4 + 1) + 1 + x * 4);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const { ok, call } = watch;
  fs.mkdirSync(OUT, { recursive: true });
  // 800 × 200: green, with a red block around x = 600 (the point the DM frames on)
  const wide = OUT + '/npcs-wide.png'; fs.writeFileSync(wide, png(800, 200, x => x >= 560 && x < 640 ? [220, 20, 20, 255] : [40, 160, 60, 255]));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const d = await watch.make(b, 'npd' + t + '@example.test', { width: 1280, height: 800 });
    const code = await watch.codeTable(d, 'Tavern night');
    const posts = []; d.on('request', r => { if (r.method() === 'POST' && /\/api\/npcs$/.test(r.url())) posts.push(r.url()); });
    const fight = p => p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('dm-foes-fight-')); return k ? JSON.parse(localStorage.getItem(k)) : null; });
    const lib = () => d.evaluate(() => localStorage.getItem('dm-foes-lib') || '[]');
    const msg = p => p.evaluate(() => (document.querySelector('#npcprof .dmmsg') || {}).textContent || '');
    const names = p => p.evaluate(() => [...document.querySelectorAll('#dmnpcs .npcrn')].map(e => e.textContent));
    const inscribe = async (p, want) => { await p.click('#npcsave'); await p.waitForFunction(w => { const m = document.querySelector('#npcprof .dmmsg'); return m && (w ? m.textContent.includes(w) : m.textContent.length > 0) && !document.querySelector('#npcsave[disabled]'); }, want); };
    const openRow = async (p, name) => { await p.locator('#dmnpcs .npcrow').filter({ has: p.locator('.npcrn', { hasText: name }) }).first().click(); await p.waitForSelector('#npcprof'); };
    const link = async (p, q, key) => { await p.click('#npcfoe'); await p.fill('#npcfq', q); await p.click('[data-npcfoe="' + key + '"]'); };
    const lib0 = await lib();
    const srv0 = async () => (await call(d, '/api/npcs')).j.npcs.find(n => n.name === 'Bram');

    // ── 1. Bram ──
    await dmTab(d, 'npcs');
    ok('the DM has an NPCs tab between Combat and Rolls', JSON.stringify(await d.evaluate(() => [...document.querySelectorAll('[data-dmtab]')].map(x => x.dataset.dmtab))) === '["overview","party","combat","npcs","items","rolls","settings"]');
    await d.screenshot({ path: OUT + '/npcs-empty-1280.png' });
    await d.click('#npcnew'); await d.fill('#npcname', 'Bram');
    await d.waitForFunction(() => document.querySelectorAll('#npcrole option').length > 5);
    await d.selectOption('#npcrole', 'innkeeper'); await d.waitForSelector('#npcsp');
    await d.fill('#npcnotes', 'Owes the thieves’ guild 40 gold.');
    ok('no picture upload before the first Inscribe', !(await d.$('#npcprof .upzone')));
    await inscribe(d, 'Inscribed');
    ok('Inscribe saves Bram', JSON.stringify(await names(d)) === '["Bram"]', await names(d));
    const [chooser] = await Promise.all([d.waitForEvent('filechooser'), d.click(PICK)]);
    await chooser.setFiles(wide);
    await d.waitForSelector('dialog.bgdlg[open]'); await d.click('[data-bg=use]');
    await d.waitForSelector('dialog.tfdlg[open]');
    ok('Use this in Remove background leads to the framing step', true);
    const v = await d.locator('.tfview').boundingBox();
    // the picture opens filling the circle (200 of its 800 px across, its middle at x = 400): drag it left by its
    // shown width, so x = 600 (the red block) comes to the middle
    await d.mouse.move(v.x + v.width / 2, v.y + v.height / 2); await d.mouse.down();
    await d.mouse.move(v.x + v.width / 2 - v.width, v.y + v.height / 2, { steps: 8 }); await d.mouse.up();
    await d.keyboard.press('ArrowRight'); await d.keyboard.press('ArrowLeft');   // keys move it, and back
    const mid = await d.evaluate(() => { const c = document.querySelector('.tfview canvas'); return [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data]; });
    ok('…dragging moves the picture: the red block is in the circle\'s middle', mid[0] > 180 && mid[1] < 60, mid);
    await d.screenshot({ path: OUT + '/npcs-frame-1280.png' });
    await d.click('[data-tf=use]');
    await d.waitForSelector('.npcpicrow img.npcface', { timeout: 15000 });
    const pic = await d.evaluate(async () => { const i = document.querySelector('.npcpicrow img.npcface'); const bmp = await createImageBitmap(await (await fetch(i.src)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return { w: bmp.width, h: bmp.height, mid: [...g.getImageData(bmp.width >> 1, bmp.height >> 1, 1, 1).data] }; });
    ok('the stored picture is square, at most 512 px, and its middle is the chosen point (red)', pic.w === pic.h && pic.w <= 512 && pic.mid[0] > 180 && pic.mid[1] < 60, pic);
    await link(d, 'commoner', 'book:2024:commoner');
    ok('the stat block picker links the book\'s Commoner', /Commoner/.test(await d.textContent('.npcfoen')), await d.textContent('.npcfoen'));
    await d.selectOption('#npcsz', '2');
    await inscribe(d, 'Inscribed');
    await d.click('#npcfight'); await d.waitForFunction(() => /added to the fight/.test(document.querySelector('#npcprof .dmmsg').textContent));
    let f = await fight(d);
    const bram = f.copies.filter(c => /^Bram/.test(c.name)), bty = bram[0] && f.types[bram[0].t] || {};
    ok('Add to fight: one "Bram" with the Commoner\'s AC 10 and HP 4, role kept', bram.length === 1 && bram[0].name === 'Bram' && bty.ac === 10 && bty.hp === 4 && bty.role === 'innkeeper', [bram, bty]);
    ok('…its fight type is Large (the word the board sizes the token from, 2 squares)', /^Large\b/.test(bty.kind || ''), bty.kind);
    ok('…My enemies unchanged', await lib() === lib0, await lib());

    // ── 2. twice ──
    await d.click('#npcfight'); await d.waitForFunction(() => /added to the fight/.test(document.querySelector('#npcprof .dmmsg').textContent));
    f = await fight(d);
    ok('Add to fight twice: "Bram 1" and "Bram 2"', JSON.stringify(f.copies.filter(c => /^Bram/.test(c.name)).map(c => c.name).sort()) === '["Bram 1","Bram 2"]', f.copies.map(c => c.name));

    await d.reload(); await d.waitForSelector('#dmnpcs .npcrow'); await openRow(d, 'Bram');
    const kept = await d.evaluate(() => ({ name: document.querySelector('#npcname').value, role: document.querySelector('#npcrole').value, notes: document.querySelector('#npcnotes').value,
      pic: !!document.querySelector('.npcpicrow img.npcface'), foe: document.querySelector('.npcfoen').textContent, sz: document.querySelector('#npcsz').value }));
    ok('after a reload: name, role, notes, picture, link and size kept', kept.name === 'Bram' && kept.role === 'innkeeper' && /guild/.test(kept.notes) && kept.pic && /Commoner/.test(kept.foe) && kept.sz === '2', kept);
    await d.screenshot({ path: OUT + '/npcs-profile-1280.png' });
    await d.emulateMedia({ colorScheme: 'dark' }); await d.screenshot({ path: OUT + '/npcs-profile-1280-dark.png' }); await d.emulateMedia({ colorScheme: 'light' });

    // ── 12. the one uploader (#294) ──
    {
      const pics = []; d.on('request', r => { if (/\/api\/board\/map\/npcpic\//.test(r.url()) && r.method() === 'POST') pics.push(r.url()); });
      const use = () => d.evaluate(() => (document.querySelector('#npcprof .npcuse') || {}).textContent || '');
      ok('12. the picture area shows the DM\'s storage line', await watch.until(d, () => /^Storage: \d+ MB of 200 MB used$/.test((document.querySelector('#npcprof .npcuse') || {}).textContent || '')), await use());
      const bytes = Array.from(fs.readFileSync(wide));
      // drop or paste the wide PNG on sel, as a desktop or a phone's clipboard hands it over
      const hand = (sel, kind) => d.evaluate(([sel, kind, bytes]) => { const el = document.querySelector(sel); el.focus();
        const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], 'art.png', { type: 'image/png' }));
        const e = kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
        el.dispatchEvent(e); return { prevented: e.defaultPrevented, busy: !!document.querySelector('#npcprof .upzone[aria-busy]') }; }, [sel, kind, bytes]);   // (the zone marks itself busy at once on a picture it takes)
      const bgCancel = async () => { await d.click('[data-bg=cancel]'); await d.waitForSelector('dialog.bgdlg', { state: 'detached' }); await d.waitForFunction(() => !document.querySelector('#npcprof .upzone[aria-busy]')); };
      await hand('#npcprof .upzone', 'drop');
      ok('…a picture dropped on the zone opens Remove background', await d.waitForSelector('dialog.bgdlg[open]', { timeout: 10000 }).then(() => true, () => false));
      await bgCancel();
      await hand('#npcprof .uppaste', 'paste');
      ok('…a picture pasted into the zone opens Remove background', await d.waitForSelector('dialog.bgdlg[open]', { timeout: 10000 }).then(() => true, () => false));
      await bgCancel();
      ok('…Cancel sends nothing', pics.length === 0, pics);
      const before = await d.inputValue('#npcnotes'), np = await hand('#npcnotes', 'paste');
      ok('…a picture pasted into the notes: the zone doesn\'t take it, nothing sent or opened', !np.prevented && !np.busy && pics.length === 0 && !(await d.$('dialog.bgdlg')) && await d.inputValue('#npcnotes') === before, np);
      // storage full: an admin's 1 MB, with 3 MB of enemy pictures already stored (old uploads kept, D5)
      const SU = await watch.su(B), J = { 'content-type': 'application/json', Authorization: SU }, uid = await d.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).record.id);
      await fetch(B + '/api/collections/users/records/' + uid, { method: 'PATCH', headers: J, body: JSON.stringify({ storage_mb: 1 }) });
      const fp = await (await fetch(B + '/api/collections/foe_pics/records', { method: 'POST', headers: J, body: JSON.stringify({ owner: uid, eid: 'np' + String(t).slice(-6), bytes: 3 << 20 }) })).json();
      const p0 = await srv0();
      ok('Picture and Stat block read as the fields\' labels, the storage line doesn\'t (#1112)', JSON.stringify(await d.evaluate(() => ['#npcpiclab', '#npcfoelab', '.npcuse'].map(s => getComputedStyle(document.querySelector('#npcprof ' + s)).fontWeight))) === '["600","600","400"]');
      await d.click('#npcclose'); await openRow(d, 'Bram');
      ok('…over its quota: the line says so', await watch.until(d, () => /Storage: 3 MB of 1 MB used/.test((document.querySelector('#npcprof .npcuse') || {}).textContent || '')), await use());
      const [ch0] = await Promise.all([d.waitForEvent('filechooser'), d.click(PICK)]); await ch0.setFiles(wide);
      await d.waitForSelector('dialog.bgdlg[open]'); await d.click('[data-bg=use]'); await d.waitForSelector('dialog.tfdlg[open]'); await d.click('[data-tf=use]');
      await d.waitForFunction(() => /storage is full/.test(document.querySelector('#npcprof .dmmsg').textContent), null, { timeout: 15000 }).catch(() => {});
      const p1 = await srv0();
      ok('…an upload with storage full: "Your storage is full (1 MB)", the picture unchanged', /Your storage is full \(1 MB\)/.test(await msg(d)) && p1.pic === p0.pic && p1.updated === p0.updated, [await msg(d), p0.pic, p1.pic]);
      await fetch(B + '/api/collections/users/records/' + uid, { method: 'PATCH', headers: J, body: JSON.stringify({ storage_mb: 0 }) });
      await fetch(B + '/api/collections/foe_pics/records/' + fp.id, { method: 'DELETE', headers: J });
      await d.click('#npcclose'); await openRow(d, 'Bram');
    }

    // ── 6. offline, then a stale tab ──
    await d.fill('#npcshown', 'Pours a fine ale'); await d.context().setOffline(true);
    await inscribe(d, 'offline');
    ok('Inscribe offline: says so, and the typed line stays', /offline/.test(await msg(d)) && await d.inputValue('#npcshown') === 'Pours a fine ale', [await msg(d), await d.inputValue('#npcshown')]);
    await d.context().setOffline(false);
    const d2 = await d.context().newPage(); d2.setDefaultTimeout(30000); d2.errs = []; watch(d2, d2.errs);
    await d2.goto(B + '/dm.html#npcs'); await d2.waitForSelector('#dmnpcs .npcrow'); await openRow(d2, 'Bram');
    await d2.fill('#npcnotes', 'Paid the guild.'); await inscribe(d2, 'Inscribed'); await d2.close();
    const reread = () => d.waitForResponse(r => /\/api\/npcs$/.test(r.url()) && r.request().method() === 'GET');
    let rr = reread(); await inscribe(d, 'another device or tab');
    ok('…a save after another tab\'s: the "changed in another tab" line, the typed line kept', /another device or tab/.test(await msg(d)) && await d.inputValue('#npcshown') === 'Pours a fine ale', await msg(d));
    await rr; await d.click('#npcclose'); await d.click('#npcleaveyes'); await openRow(d, 'Bram');   // (the typed line isn't inscribed: Close asks, #1109)
    ok('…Close and open again: the newer record (the other tab\'s notes)', await d.inputValue('#npcnotes') === 'Paid the guild.', await d.inputValue('#npcnotes'));
    await d.fill('#npcshown', 'Pours a fine ale'); await inscribe(d, 'Inscribed');
    ok('…and Inscribe goes through without a reload', await msg(d) === 'Inscribed.', await msg(d));
    const other = async notes => { const p = await d.context().newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
      await p.goto(B + '/dm.html#npcs'); await p.waitForSelector('#dmnpcs .npcrow'); await openRow(p, 'Bram'); await p.fill('#npcnotes', notes); await inscribe(p, 'Inscribed'); await p.close(); };
    const srv = async () => (await call(d, '/api/npcs')).j.npcs.find(n => n.name === 'Bram');
    const changed = () => d.waitForFunction(() => /another device or tab/.test(document.querySelector('#npcprof .dmmsg').textContent));
    await other('Upload race.'); let p0 = await srv();
    const [ch1] = await Promise.all([d.waitForEvent('filechooser'), d.click(PICK)]); await ch1.setFiles(wide);
    await d.waitForSelector('dialog.bgdlg[open]'); await d.click('[data-bg=use]'); await d.waitForSelector('dialog.tfdlg[open]');
    rr = reread(); await d.click('[data-tf=use]'); await changed();
    let p1 = await srv();
    ok('a picture upload after another tab\'s save: the changed line, its notes kept, nothing uploaded', p1.pic === p0.pic && p1.updated === p0.updated && p1.notes === 'Upload race.', [p0, p1]);
    await rr; await d.click('#npcclose'); await openRow(d, 'Bram');
    await other('Remove race.'); p0 = await srv();
    rr = reread(); await d.click('#npcpicdel'); await changed();
    p1 = await srv();
    ok('…Remove picture after another tab\'s save: the changed line, its notes kept, the picture still there', p1.pic && p1.pic === p0.pic && p1.updated === p0.updated && p1.notes === 'Remove race.', [p0, p1]);
    await rr; await d.click('#npcclose'); await openRow(d, 'Bram');
    await d.context().setOffline(true); await d.click('#npcpicdel');
    await d.waitForFunction(() => /change the picture/.test(document.querySelector('#npcprof .dmmsg').textContent));
    ok('…Remove picture offline: "Couldn\'t change the picture", not "Couldn\'t save"', /offline/.test(await msg(d)) && !/save/.test(await msg(d)), await msg(d));
    await d.context().setOffline(false);

    // ── 7. notes over 4 KB ──
    const n0 = posts.length;
    await d.fill('#npcnotes', 'é'.repeat(2100));   // 2,100 letters, 4,200 bytes
    ok('…the counter counts characters, as the item form does, and says that an emoji counts extra (#1159)', await d.evaluate(() => { const n = document.querySelector('#npcnotes'), c = document.querySelector('#npcnotesn'), was = n.value, put = v => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); return c.textContent; };
      const a = put('Owes the smith'), b = put('Owes 🐉'); put(was); return a === '14 of 4,096 characters' && /^9 of 4,096 characters \(.*emoji/.test(b); }));
    ok('…the counter says it is over', await d.evaluate(() => document.querySelector('#npcnotesn').classList.contains('bad')));
    await inscribe(d, '4,096');
    ok('notes over 4 KB refused before sending', /over 4,096 characters/.test(await msg(d)) && posts.length === n0, [await msg(d), posts.length - n0]);
    await d.click('#npcclose'); await d.click('#npcleaveyes');

    // ── 13. unsaved changes ask first (#1109): Close, New, another NPC, and a link that leaves DM Tools ──
    { const asks = () => d.evaluate(() => { const y = document.querySelector('#npcleaveyes'); return !!y && y.getClientRects().length > 0 && document.activeElement.id === 'npcleaveno'; }), T = 'Typed, not inscribed';
      const kept = async () => await d.inputValue('#npcnotes') === T;
      await openRow(d, 'Bram'); await d.click('#npcclose'); ok('an untouched NPC closes without asking', !(await d.$('#npcprof')));
      await openRow(d, 'Bram'); await d.fill('#npcnotes', T); await d.click('#npcclose');
      ok('Close with typed notes: asks first, where the buttons were, the text still there', await asks() && await kept() && !(await d.$('#npcclose')));
      await d.screenshot({ path: OUT + '/npcs-leave-close-1280.png', fullPage: true });
      await d.click('#npcleaveno'); ok('…Keep writing: the text and the buttons are back, focus on Close', await kept() && await d.evaluate(() => document.activeElement.id === 'npcclose'));
      for (const w of [390, 320]) { await d.setViewportSize({ width: w, height: 844 });
        await d.evaluate(() => { document.activeElement.blur(); scrollBy(0, document.querySelector('#npcclose').getBoundingClientRect().bottom - document.querySelector('.dmdock').getBoundingClientRect().top + 4); });   // Close just above the dock, as a DM scrolling down finds it
        await d.click('#npcclose');
        ok('…on a phone of ' + w + ' px both answers are in sight, not behind the dice dock or the tab bar', await d.evaluate(() => ['npcleaveyes', 'npcleaveno'].every(i => { const n = document.getElementById(i), r = n.getBoundingClientRect(); return [r.top + 3, r.bottom - 3].every(y => n.contains(document.elementFromPoint(r.left + r.width / 2, y))); })));
        await d.click('#npcleaveno'); }
      await d.setViewportSize({ width: 1280, height: 800 });
      await d.click('#npcnew'); ok('New NPC with typed notes: asks first', await asks() && await kept());
      await d.screenshot({ path: OUT + '/npcs-leave-new-1280.png', fullPage: true });
      await d.click('#npcleaveyes'); ok('…Leave them: an empty form', await d.inputValue('#npcname') === '' && await d.inputValue('#npcnotes') === '');
      await d.fill('#npcname', 'Half a name'); await openRow(d, 'Bram'); ok('another NPC while a new one has a name: asks first', await asks() && await d.inputValue('#npcname') === 'Half a name');
      await d.click('#npcleaveyes'); ok('…Leave them: opens that NPC', await d.inputValue('#npcname') === 'Bram');
      await d.fill('#npcnotes', T); await dmTab(d, 'combat'); await d.click('.top a[href="/"]');
      ok('a link home with typed notes, from another tab: stays, shows the NPCs tab and asks', await asks() && await kept() && /\/dm/.test(d.url()) && await d.evaluate(() => !document.querySelector('#dmp-npcs').hidden), d.url());
      let go; await d.route('**/api/npcs', async r => { if (r.request().method() === 'POST') await new Promise(z => { go = z; }); await r.continue(); });
      await d.click('#npcleaveno'); await d.fill('#npcnotes', 'Saved while asking'); await d.click('#npcsave'); await d.click('#npcclose'); const asked = await asks(); go();
      ok('Close while Inscribe is still sending asks; once saved, the question goes by itself', asked && await watch.until(d, () => /Inscribed/.test(document.querySelector('#npcprof .dmmsg').textContent) && !document.querySelector('#npcleaveno') && !!document.querySelector('#npcclose')));
      await d.unroute('**/api/npcs'); await d.fill('#npcnotes', T);
      let native = 0; const dlg = x => { native++; return x.accept(); }; d.on('dialog', dlg);
      await d.reload(); await d.waitForSelector('#dmnpcs .npcrow'); ok('a reload (as Back and closing the tab) with typed notes: the browser asks', native === 1, native);
      await openRow(d, 'Bram'); await d.reload(); await d.waitForSelector('#dmnpcs .npcrow'); ok('…with nothing typed: it doesn\'t', native === 1, native);
      await openRow(d, 'Bram'); await d.fill('#npcnotes', T); await d.click('.top a[href="/"]'); await Promise.all([d.waitForURL(u => u.pathname === '/'), d.click('#npcleaveyes')]);
      ok('…Leave them on a link: goes there, no second question', native === 1, native); d.off('dialog', dlg);
      await d.goto(B + '/dm.html#npcs'); await d.waitForSelector('#dmnpcs .npcrow'); await openRow(d, 'Bram'); ok('…and the saved notes are as they were', await d.inputValue('#npcnotes') !== T); await d.click('#npcclose'); }

    // ── 3. a linked My-enemies type deleted ──
    await dmTab(d, 'combat'); await d.fill('#foebq', 'commoner');
    await d.locator('#foebres .foetype').filter({ has: d.locator('.foetn b', { hasText: /^Commoner$/ }) }).locator('[data-foebsave]').click();
    const eid = await d.evaluate(() => JSON.parse(localStorage.getItem('dm-foes-lib'))[0].id);
    ok('the Commoner reaches My enemies on the account', await watch.poll(d, id => fetch('/api/collections/foe_types/records?filter=' + encodeURIComponent('eid="' + id + '"'), { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }).then(r => r.json()).then(j => j.items.length === 1), eid));
    await dmTab(d, 'npcs'); await d.click('#npcnew'); await d.fill('#npcname', 'Mara');
    await link(d, 'commoner', eid); await inscribe(d, 'Inscribed');
    await dmTab(d, 'combat'); await d.click('[data-foeedit="' + eid + '"]'); await d.click('#foedel'); await d.click('#foedelyes');
    ok('…the Commoner deleted from the account', await watch.poll(d, id => fetch('/api/collections/foe_types/records?filter=' + encodeURIComponent('eid="' + id + '"'), { headers: { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token } }).then(r => r.json()).then(j => j.items.length === 0), eid));
    await dmTab(d, 'npcs'); await openRow(d, 'Mara');
    ok('Mara shows "No stat block"', /No stat block/.test(await d.textContent('.npcfoen')), await d.textContent('.npcfoen'));
    const before = JSON.stringify(await fight(d));
    await d.click('#npcfight'); await d.waitForFunction(() => /gone/.test(document.querySelector('#npcprof .dmmsg').textContent));
    ok('…Add to fight: "Linked stat block gone", the fight unchanged', await msg(d) === 'Linked stat block gone' && JSON.stringify(await fight(d)) === before, await msg(d));
    await inscribe(d, 'Inscribed');
    ok('…and Mara still saves', await msg(d) === 'Inscribed.', await msg(d));

    // ── 8. text stays text (R4) ──
    await d.click('#npcclose'); await d.click('#npcnew');
    await d.fill('#npcname', '<b>x</b>'); await d.fill('#npcshown', '<b>x</b>'); await d.fill('#npcnotes', '<b>x</b>');
    await link(d, 'commoner', 'book:2024:commoner'); await inscribe(d, 'Inscribed');
    await d.click('#npcfight'); await d.waitForFunction(() => /added to the fight/.test(document.querySelector('#npcprof .dmmsg').textContent));
    const r4 = await d.evaluate(() => ({ list: [...document.querySelectorAll('#dmnpcs .npcrn')].map(e => e.textContent), tags: document.querySelectorAll('#dmnpcs .npcrn b, #dmnpcs .npcrt b b, #npcprof b').length,
      name: document.querySelector('#npcname').value, shown: document.querySelector('#npcshown').value, notes: document.querySelector('#npcnotes').value }));
    ok('<b>x</b> shows as text in the list and the profile (R4)', r4.tags === 0 && r4.list.some(n => /b>x/.test(n)) && /b>x/.test(r4.name) && /b>x/.test(r4.shown) && /b>x/.test(r4.notes), r4);
    await dmTab(d, 'combat');
    const fr = await d.evaluate(() => { const e = [...document.querySelectorAll('.foerow .foename')].find(x => /b>x/.test(x.textContent)); return e ? { t: e.textContent, tags: e.querySelectorAll('b').length } : null; });
    ok('…and in the fight\'s row', !!fr && fr.tags === 0, fr);

    // ── enemy picture: the same framing step ──
    await d.click('#foenew'); await d.fill('#foename', 'Bandit'); await d.fill('#foehp', '11'); await d.click('#foesave');
    const bid = await d.evaluate(() => JSON.parse(localStorage.getItem('dm-foes-lib')).find(t => t.name === 'Bandit').id);
    await d.click('[data-foeedit="' + bid + '"]');
    const [ch2] = await Promise.all([d.waitForEvent('filechooser'), d.click('#foepicup')]); await ch2.setFiles(wide);
    await d.waitForSelector('dialog.bgdlg[open]'); await d.click('[data-bg=use]');
    ok('the enemy picture upload shows the framing step too', await d.waitForSelector('dialog.tfdlg[open]', { timeout: 10000 }).then(() => true, () => false));
    await d.click('[data-tf=cancel]'); await d.waitForSelector('dialog.tfdlg', { state: 'detached' });

    // ── 4. search and Delete ──
    await dmTab(d, 'npcs'); await d.click('#npcclose').catch(() => {});
    await d.fill('#npcq', 'mar'); await d.waitForFunction(() => document.querySelectorAll('#dmnpcs .npcrow').length === 1);
    ok('search narrows the list to Mara', JSON.stringify(await names(d)) === '["Mara"]', await names(d));
    await openRow(d, 'Mara'); await d.click('#npcdel');
    ok('Delete asks first (Mara still listed)', !!(await d.$('#npcdelyes')) && (await names(d)).includes('Mara'));
    await d.click('#npcdelno'); await d.click('#npcdel'); await d.click('#npcdelyes');
    await d.waitForFunction(() => !document.querySelector('#npcprof'));
    const left = await call(d, '/api/npcs');
    ok('…Delete deletes her (here and on the server)', !left.j.npcs.some(n => n.name === 'Mara'), left.j.npcs.map(n => n.name));
    await d.fill('#npcq', '');

    // ── 10. phone and laptop, light and dark ──
    await d.waitForFunction(() => document.querySelectorAll('#dmnpcs .npcrow').length === 2);
    await d.screenshot({ path: OUT + '/npcs-list-1280.png' });
    await d.emulateMedia({ colorScheme: 'dark' }); await d.screenshot({ path: OUT + '/npcs-list-1280-dark.png' }); await d.emulateMedia({ colorScheme: 'light' });
    const state = await d.context().storageState();
    for (const w of [390, 320]) {
      const ctx = await b.newContext({ storageState: state, viewport: { width: w, height: 844 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
      await p.goto(B + '/dm.html#npcs'); await p.waitForSelector('#dmnpcs .npcrow');
      const bar = await p.evaluate(() => { const n = document.querySelector('.dmtabs'); return { fits: n.scrollWidth <= n.clientWidth + 1, more: n.matches('.morel,.morer'), clipped: [...n.querySelectorAll('.dmtl')].filter(l => l.scrollWidth > l.clientWidth + 1).map(l => l.textContent) }; });
      ok(w + ' px: the tabs ' + (w === 390 ? 'fit the bar' : 'scroll, with an arrow') + ', no label cut', (w === 390 ? bar.fits : !bar.fits && bar.more) && !bar.clipped.length, bar);
      if (w === 320) { await p.locator('.dmtabs').screenshot({ path: OUT + '/npcs-tabs-320.png' }); await p.screenshot({ path: OUT + '/npcs-list-320.png' }); }
      else {
        await p.screenshot({ path: OUT + '/npcs-list-390.png' }); await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: OUT + '/npcs-list-390-dark.png' });
        await openRow(p, 'Bram');
        ok('390 px: an open profile takes the tab (the list hidden)', await p.evaluate(() => !document.querySelector('.npclist').offsetParent));
        await p.screenshot({ path: OUT + '/npcs-profile-390-dark.png', fullPage: true }); await p.emulateMedia({ colorScheme: 'light' }); await p.screenshot({ path: OUT + '/npcs-profile-390.png', fullPage: true });
        const spill = await p.evaluate(() => [...document.querySelectorAll('#npcprof *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map(e => e.id || e.className).slice(0, 5));
        ok('390 px: nothing in the profile spills sideways', !spill.length, spill);
      }
      ok(w + ' px: no page errors', !p.errs.length, p.errs.slice(0, 3)); await ctx.close();
    }

    // ── 11. Show the table (#695): a seated player's sheet (Pip, a phone) and the table's tablet (the board link) ──
    {
      const SECRET = 'SECRET-695-' + t, SU = await watch.su(B), J = { 'content-type': 'application/json' };
      const a = await watch.make(b, 'nps' + t + '@example.test', { width: 390, height: 844 }, true, { extraHTTPHeaders: watch.OWN });
      await watch.addChar(a, 'https://www.dndbeyond.com/characters/900000002');
      const tid = await watch.joinCode(a, code);
      ok('Pip is seated at the DM\'s table and his sheet listens to its handouts', !!tid && await watch.until(a, id => HO.table === id, tid), tid);
      const link = await call(d, '/api/board/link', { table: tid });
      const tctx = await b.newContext({ extraHTTPHeaders: watch.OWN, viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-GB', hasTouch: true, isMobile: true });
      const tab = await tctx.newPage(); tab.setDefaultTimeout(30000); tab.errs = []; watch(tab, tab.errs);
      await tab.goto(B + '/tablet#' + link.j.code);
      for (let i = 0; i < 100; i++) {   // the DM allows the screen (#292), as the Allow card does
        const r = (await call(d, '/api/board/link/status', { table: tid })).j || {}, w = [].concat(...(r.links || []).map(l => l.waiting || []), r.waiting || []);
        if (w.length) { await call(d, '/api/board/link/allow', { table: tid, screen: w[0].id, ok: true }); break; } await d.waitForTimeout(100);
      }
      await tab.waitForURL(new RegExp('/board/' + tid + '$')); await tab.waitForFunction(() => document.body.classList.contains('ready') && !!document.querySelector('#bhobtn'), null, { timeout: 20000 });
      // an approved picture in a live art-library pack (made by an admin, as e2e-handouts)
      const st0 = await (await fetch(B + '/api/collections/staff/records', { method: 'POST', headers: Object.assign({ Authorization: SU }, J),
        body: JSON.stringify({ email: 'npsart' + t + '@example.test', password: 'Staff-Pass-1234', passwordConfirm: 'Staff-Pass-1234', role: 'admin', name: 'npsart', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }) })).json();
      const TA = (await (await fetch(B + '/api/collections/staff/impersonate/' + st0.id, { method: 'POST', headers: Object.assign({ Authorization: SU }, J), body: JSON.stringify({ duration: 3600 }) })).json()).token;
      const slug = 'n' + t.toString(36), pk = (await (await fetch(B + '/api/admin/art/packs', { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ name: 'NPC pack', slug }) })).json()).item;
      const art = Buffer.from((await d.evaluate(() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
        x.fillStyle = '#3a7a2a'; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.fill(); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
      const fd = new FormData(); fd.append('pack', pk.id); fd.append('monster', 'goblin'); fd.append('file', new Blob([art], { type: 'image/png' }), 'g.png');
      const cand = await (await fetch(B + '/api/admin/art/candidate', { method: 'POST', headers: { Authorization: TA }, body: fd })).json();
      await fetch(B + '/api/admin/art/variant/' + pk.id + '/goblin/approve', { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ name: cand.name }) });
      await fetch(B + '/api/admin/art/packs/' + pk.id, { method: 'POST', headers: Object.assign({ Authorization: TA }, J), body: JSON.stringify({ status: 'live' }) });
      // four NPCs, each with the marker in its notes: Sela (an uploaded picture), Grik (the art library's goblin), Hob (an
      // Innkeeper's drawing), Vex (a tag in her line; npcs.pb.js stores its "<" as "‹"); Sela's line has & and quotes
      const LINE = 'Owes you 5 gold & says "trust me"', TAG = '<img src=x onerror="window.__npx=1">Smiles.';
      const mk = async body => (await call(d, '/api/npcs', Object.assign({ notes: 'Secretly the duke. ' + SECRET }, body))).j.npc.id;
      const sela = await mk({ name: 'Sela', shown: LINE }); await mk({ name: 'Grik', shown: 'Sharp teeth.', art: 'lib:' + slug + '/goblin' });
      await mk({ name: 'Hob', shown: 'Wipes a mug.', role: 'innkeeper' }); const vex = await mk({ name: 'Vex', shown: TAG });
      const up = await d.evaluate(async id => { const c = document.createElement('canvas'); c.width = 300; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#b03020'; x.fillRect(0, 0, 300, 300);
        const fd = new FormData(); fd.append('file', await new Promise(r => c.toBlob(r, 'image/png')), 'token');
        const A = { Authorization: JSON.parse(localStorage.getItem('pocketbase_auth')).token };
        const seen = (await (await fetch('/api/npcs', { headers: A })).json()).npcs.find(n => n.id === id).updated;   // the updated it read (#693)
        const r = await fetch('/api/board/map/npcpic/' + id + '?updated=' + encodeURIComponent(seen), { method: 'POST', headers: A, body: fd }); return r.status; }, sela);
      ok('Sela has an uploaded picture', up === 200, up);
      await d.reload(); await dmTab(d, 'npcs'); await d.waitForSelector('#dmnpcs .npcrow');
      // not saved yet: the button is there but greyed out, with a line saying why
      await d.click('#npcnew');
      ok('a new NPC: Show the table greyed out until the first Inscribe', await d.evaluate(() => { const s = document.querySelector('#npcshow'); return !!s && s.disabled && /Inscribe/.test(document.querySelector('#npcshowhint').textContent); }));
      await d.click('#npcclose');
      // a change not inscribed yet: greyed out with the Inscribe line (the table would get the saved card), back when undone (#695 review)
      await openRow(d, 'Sela'); await d.fill('#npcshown', 'A line not inscribed');
      const st = () => d.evaluate(() => ({ off: document.querySelector('#npcshow').disabled, hint: document.querySelector('#npcshowhint').textContent }));
      const s1 = await st(); await d.fill('#npcshown', LINE); const s2 = await st();
      ok('a typed change not inscribed: Show the table greyed out, saying to Inscribe first; undone: back', s1.off && /Inscribe/.test(s1.hint) && !s2.off && /Show again/.test(s2.hint), [s1, s2]);
      // the server stores text trimmed and with "<" replaced: a line inscribed with a phone keyboard's trailing space (or a
      // "<") is no change afterwards, so Show the table is back at once (#695 review, round 2)
      await d.fill('#npcshown', LINE + ' '); await inscribe(d, 'Inscribed'); const s3 = await st();
      ok('…a line inscribed with a trailing space: Show the table ready at once', !s3.off && /Show again/.test(s3.hint), s3);
      await d.fill('#npcshown', LINE); await inscribe(d, 'Inscribed');
      await d.click('#npcclose');
      const opened = (p, sel) => p.waitForFunction(sel => { const v = document.querySelector(sel); return !!v && !v.hidden && v.getClientRects().length > 0; }, sel, { timeout: 5000 }).then(() => true, () => false);
      const view = (p, sel) => p.evaluate(sel => { const v = document.querySelector(sel), i = v && v.querySelector('img'); return v ? { text: v.textContent, img: !!(i && i.complete && i.naturalWidth > 0), imgs: v.querySelectorAll('img').length, x: !!window.__npx } : null; }, sel);
      const shut = async () => { await a.click('.homodal [data-ho="close"]'); await tab.click('#bhoview [data-ho="shut"]'); };
      const show = async name => {
        await openRow(d, name); const has = !!(await d.$('#npcshow'));
        ok(name + ': the profile has Show the table, with the "Show again" line under it', has && /Show again/.test(await d.textContent('#npcshowhint')));
        if (!has) return null;
        const t0 = Date.now(); await d.click('#npcshow');
        return t0;
      };

      // (a) an uploaded picture: picture, name and line on Pip's sheet and the tablet within 2 s
      let t0 = await show('Sela');
      const picIn = p => p.waitForFunction(() => { const i = document.querySelector('#bhoview:not([hidden]) img, .homodal img'); return !!(i && i.complete && i.naturalWidth > 0); }, null, { timeout: 5000 }).then(() => Date.now() - t0, () => null);
      const [pa, pt] = t0 ? await Promise.all([picIn(a), picIn(tab)]) : [null, null];
      const [va, vt] = [await view(a, '.homodal'), await view(tab, '#bhoview')];
      ok('(a) Sela: the picture opens on Pip\'s sheet and the tablet within 2 s', pa !== null && pt !== null && pa < 2000 && pt < 2000, { pip: pa, tablet: pt });
      ok('…with her name and her line, as text (& and quotes kept as typed)', [va, vt].every(v => v && v.img && /Sela/.test(v.text) && v.text.includes(LINE)), [va, vt]);
      ok('…the DM\'s profile says it went', /Shown to the table/.test(await msg(d)), await msg(d));
      await watch.until(a, () => document.querySelector('.homodal').getAnimations({ subtree: true }).every(x => x.playState !== 'running'));
      await a.screenshot({ path: OUT + '/npcs-show-390.png' });
      await a.emulateMedia({ colorScheme: 'dark' }); await a.screenshot({ path: OUT + '/npcs-show-390-dark.png' }); await a.emulateMedia({ colorScheme: 'light' });
      await tab.screenshot({ path: OUT + '/npcs-show-tablet-1024.png' });
      await shut();

      // (b) the art library's goblin shows as art; the Innkeeper's drawing as a name-and-line card
      t0 = await show('Grik');
      const [ga, gt] = t0 ? await Promise.all([picIn(a), picIn(tab)]) : [null, null];
      ok('(b) Grik (art library): the goblin picture opens on Pip\'s sheet and the tablet, with his line', ga !== null && gt !== null && [await view(a, '.homodal'), await view(tab, '#bhoview')].every(v => v && /Grik/.test(v.text) && /Sharp teeth/.test(v.text)), { pip: ga, tablet: gt });
      await shut();
      t0 = await show('Hob');
      const card = await Promise.all([opened(a, '.homodal'), opened(tab, '#bhoview')]).then(async r => r.every(Boolean) ? [await view(a, '.homodal'), await view(tab, '#bhoview')] : r);
      ok('…Hob (an Innkeeper\'s drawing): a card with his name and line, no picture', card.every(v => v && v.imgs === 0 && /Hob/.test(v.text) && /Wipes a mug/.test(v.text)), card);
      await shut();

      // (c) a tag in the line shows as text in both viewers (R4): no picture element, nothing ran
      const vexLine = (await call(d, '/api/npcs')).j.npcs.find(n => n.id === vex).shown;
      await show('Vex');
      const vx = await Promise.all([opened(a, '.homodal'), opened(tab, '#bhoview')]).then(async r => r.every(Boolean) ? [await view(a, '.homodal'), await view(tab, '#bhoview')] : r);
      ok('(c) Vex: her line with a tag shows as text on Pip\'s sheet and the tablet, nothing runs', vx.every(v => v && v.imgs === 0 && !v.x && v.text.includes(vexLine) && /img src=x/.test(v.text)), [vexLine, vx]);
      await shut();

      // (d) the stored handouts hold no notes text
      const rows = await (await fetch(B + '/api/collections/board_handouts/records?perPage=50&filter=' + encodeURIComponent("table='" + tid + "'"), { headers: { Authorization: SU } })).json();
      ok('(d) the four stored handouts hold no word of the notes', rows.items.length === 4 && !JSON.stringify(rows).includes(SECRET) && !/duke/.test(JSON.stringify(rows)), rows.items.map(r => [r.kind, r.title, r.note]));
      ok('…kinds: an image, the art and two notes', JSON.stringify(rows.items.map(r => r.kind).sort()) === '["art","image","note","note"]', rows.items.map(r => r.kind));
      ok('Show the table: no page errors on Pip\'s sheet or the tablet', !a.errs.length && !tab.errs.length, [a.errs.slice(0, 3), tab.errs.slice(0, 3)]);
      await d.click('#npcclose');
      await fetch(B + '/api/collections/staff/records/' + st0.id, { method: 'DELETE', headers: { Authorization: SU } });   // admintest counts the staff list
      await a.ctx.close(); await tctx.close();
    }

    // ── 5. the 101st ──
    const e = await watch.make(b, 'npe' + t + '@example.test', { width: 1280, height: 800 });
    await watch.codeTable(e, 'Full house');
    const made = await e.evaluate(async () => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; let n = 0;
      for (let i = 0; i < 100; i++) { const r = await fetch('/api/npcs', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ name: 'Villager ' + i }) }); if (r.ok) n++; }
      return n; });
    ok('a second DM has 100 NPCs', made === 100, made);
    await e.reload(); await dmTab(e, 'npcs'); await e.waitForSelector('#dmnpcs .npcrow');
    await e.click('#npcnew'); await e.fill('#npcname', 'One too many'); await inscribe(e, '100 NPCs');
    ok('…the 101st: the server\'s "full" line', /You have 100 NPCs/.test(await msg(e)), await msg(e));

    // ── 9. the co-DM ──
    const c = await watch.make(b, 'npc' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000003');
    const tid = await watch.joinCode(c, code);
    ok('the DM names Corwin\'s player co-DM', !!tid && (await call(d, '/api/tables/codm', { table: tid, character: c.cid })).s === 200);
    await c.goto(B + '/dm.html#npcs'); await c.waitForSelector('.dmtabs', { timeout: 15000 });
    const co = await c.evaluate(() => ({ tabs: [...document.querySelectorAll('[data-dmtab]')].map(x => x.dataset.dmtab), panel: !!document.querySelector('#dmp-npcs, #dmnpcs'), show: !!document.querySelector('#npcshow') }));
    ok('co-DM: no NPCs tab, and #npcs opens none', !co.tabs.includes('npcs') && !co.panel && co.tabs.length === 5, co);   // (Overview, Combat, Items #766, Rolls, Table)
    ok('(e) co-DM: no Show the table anywhere on the DM screen', !co.show, co);

    // #1109: typed text in an NPC of their own table, then the table they co-run (no NPCs tab): a link still works, the browser asks
    { const own = (await call(c, '/api/tables', { name: 'Own table', dm: true })).j, dl = []; c.on('dialog', x => { dl.push(x.type()); return x.accept(); });
      await c.goto(B + '/dm.html'); await c.reload(); await c.waitForSelector('.dmtabs'); await dmTab(c, 'settings');
      const mine = await c.evaluate(t => [...document.querySelectorAll('#dmpick option')].map(x => x.value).find(v => v !== t), tid);
      await c.selectOption('#dmpick', mine); await c.waitForSelector('[data-dmtab="npcs"]'); await dmTab(c, 'npcs'); await c.waitForSelector('#npcnew:not([disabled])'); await c.click('#npcnew'); await c.fill('#npcname', 'Half typed');
      await dmTab(c, 'settings'); await c.selectOption('#dmpick', tid); await c.waitForSelector('[data-dmtab="npcs"]', { state: 'detached' });
      await c.click('.top a[href="/"]'); const left = await c.waitForURL(u => u.pathname === '/', { timeout: 10000 }).then(() => true, () => false);
      ok('a link on a table they co-run, with an NPC of their own table not inscribed: the browser asks, then it goes there', left && dl.join() === 'beforeunload', [own, left, dl]); }
    ok('no page errors', ![d, e, c].some(p => p.errs.length), [d, e, c].map(p => p.errs.slice(0, 3)));
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
