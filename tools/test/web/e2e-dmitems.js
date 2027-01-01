// DM Tools › 🎁 Items, end to end (#766 slice A; web/dm-items.js, the tab in web/dm.js; server: pb_hooks/homebrew.pb.js;
// spec: project doc claude/homebrew-items-spec.md rev 3, "Acceptance checks"). Why: the DM's homebrew library is where
// a gift starts, so the form must save what was typed (the less common fields folded away), hand it out to a seated
// player and take it back, and never run what a DM typed.
// The DM (laptop) runs a code table where Pip (a phone) sits:
//   1. The tab is there (between NPCs and Rolls) with the note that gifts don't go back to D&D Beyond (Q0).
//   2. New item: More starts closed; a weapon based on the book's Shortsword, Rare, a description, 2 kg in More;
//      Inscribe. "<b>Flame</b> Tongue" shows as text in the list and the form (R4). After a reload the weight reads 2 kg
//      again (R8: stored in lb) and the base's damage is kept.
//   3. Hand out to Pip: Waiting lists it; Take back empties it.
//   4. Delete asks in place (the item stays until Delete is pressed again); Cancel keeps it, Delete deletes.
//   5. The tab row: at 390 px every tab inside the bar; at 320 px it scrolls, with an arrow and the chosen tab in sight (#1077); no label cut; no page errors anywhere.
//   2c. Close and a link home ask before unsaved text goes (#1109); list boxes keep their arrow (#1128); a weight out of range is refused in the DM's unit.
//   Screenshots (dmitems-*.png in $OUT): the list and the open form at 390 and 1280, light and dark, and the Delete ask.
// Run: node tools/test/web/e2e-dmitems.js [server URL], or through bash tools/verify.sh e2e-dmitems.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), fs = require('fs');
const OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok } = watch;
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const d = await watch.make(b, 'hbd' + t + '@example.test', { width: 1280, height: 900 });
    const code = await watch.codeTable(d, 'Item night');
    const p = await watch.make(b, 'hbp' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
    const tid = await watch.joinCode(p, code);
    ok('(set-up: Pip sits at the DM\'s code table)', !!tid, tid);
    const shots = async name => { for (const cs of ['light', 'dark']) { await d.emulateMedia({ colorScheme: cs }); await d.screenshot({ path: OUT + '/dmitems-' + name + '-' + cs + '.png', fullPage: true }); } await d.emulateMedia({ colorScheme: 'light' }); };

    // the DM picks metric (#969: an account with no choice is imperial; the empty case is checked at the end)
    const setUnits = u => d.evaluate(async u => { const a = JSON.parse(localStorage.getItem('pocketbase_auth'));
      const r = await fetch('/api/collections/users/records/' + a.record.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: a.token }, body: JSON.stringify({ units: u }) }); return r.status; }, u);
    ok('(set-up: the DM picks metric)', await setUnits('metric') === 200);
    // ── 1. the tab and the Q0 note ──
    await d.reload(); await d.waitForSelector('.dmtabs');
    ok('the DM has an Items tab between NPCs and Rolls', JSON.stringify(await d.evaluate(() => [...document.querySelectorAll('[data-dmtab]')].map(x => x.dataset.dmtab))) === '["overview","party","combat","npcs","items","rolls","settings"]');
    await dmTab(d, 'items'); await d.waitForSelector('#hbnew:not([disabled])');
    ok('the note says gifts stay in Dungeon Tracker (Q0)', /don’t go back to D&D\sBeyond/.test(await d.textContent('.hbq0')), await d.textContent('.hbq0'));

    // ── 2. a new item ──
    await d.click('#hbnew');
    ok('More starts closed', await d.evaluate(() => !document.querySelector('#hbmore').open));
    await d.fill('#hbname', '<b>Flame</b> Tongue'); await d.selectOption('#hbkind', 'Weapon'); await d.selectOption('#hbrar', 'Rare');
    await d.waitForFunction(() => document.querySelectorAll('#hbbases option').length > 5);
    await d.fill('#hbbase', 'Shortsword'); await d.fill('#hbtext', 'While you hold it, flames burst from the blade. <img src=x onerror=window.__x=1>');
    await d.click('#hbmore summary');
    ok('…opening More shows weight in kg (a metric account)', /Weight \(kg\)/.test(await d.textContent('#hbmore')), await d.textContent('#hbmore'));
    await d.fill('#hbw', '2'); await d.check('#hbatt'); await d.fill('#hbch', '3');
    await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test((document.querySelector('#hbform .dmmsg') || {}).textContent || ''));
    const r4 = await d.evaluate(() => ({ list: [...document.querySelectorAll('#dmitems .npcrn')].map(e => e.textContent), tags: document.querySelectorAll('#dmitems .npcrn b, #dmitems img').length, x: window.__x }));
    ok('Inscribe saves it; "<b>Flame</b> Tongue" shows as text, nothing runs (R4)', r4.list.length === 1 && /b>Flame/.test(r4.list[0]) && r4.tags === 0 && !r4.x, r4);
    await shots('form-1280');
    await d.reload(); await d.waitForSelector('#dmitems .hbrow'); await d.click('#dmitems .hbrow'); await d.click('#hbmore summary');
    const kept = await d.evaluate(() => ({ w: document.querySelector('#hbw').value, base: document.querySelector('#hbbase').value, att: document.querySelector('#hbatt').checked, ch: document.querySelector('#hbch').value, more: document.querySelector('#hbmore').open }));
    ok('after a reload: 2 kg reads back as 2 kg (R8), the base, attunement and charges kept', kept.w === '2' && kept.base === 'Shortsword' && kept.att && kept.ch === '3', kept);
    const sheet = await watch.call(d, '/api/homebrew?table=' + tid);
    const it = (sheet.j.items || [])[0] || {};
    ok('…stored in lb (4.44), with the Shortsword\'s damage as its sheet fields', it.weight === 4.44 && it.sheet && it.sheet.damage === '1d6', it);

    // ── 2d. Hand out comes first in a saved item, and nothing opens a phone's keyboard (#1216) ──
    const seen = () => d.evaluate(() => { const v = s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && !!x && (x === e || e.contains(x)); };
      return { give: v('#hbgive'), who: v('[data-hbto]'), focus: document.activeElement.id, first: document.querySelector('#hbgive').compareDocumentPosition(document.querySelector('#hbname')) === 4, said: [...document.querySelectorAll('#hbform .dmmsg')].filter(e => { const r = e.getBoundingClientRect(); return e.textContent && r.top >= 0 && r.bottom <= innerHeight; }).map(e => e.textContent).join() }; });
    for (const [w, h] of [[390, 844], [1280, 800]]) {
      await d.setViewportSize({ width: w, height: h }); await d.reload(); await d.waitForSelector('#dmitems .hbrow'); await d.click('#dmitems .hbrow');
      const o = await seen(); ok(w + ': a saved item opens with Hand out and To whom in view, above Name; Name has no focus', o.give && o.who && o.first && o.focus !== 'hbname', o); await shots('saved-' + w);
      await d.click('#hbclose'); await d.click('#hbnew'); ok(w + ': …a new item still starts at Name', await d.evaluate(() => document.activeElement.id === 'hbname'));
      await d.fill('#hbname', 'Lantern of the long, long night ' + w); await d.click('#hbsave'); await d.waitForSelector('#hbgive:not([disabled])');
      const n = await seen(); ok(w + ': …after its first Inscribe, "Inscribed." and Hand out are in view', n.give && n.who && n.said === 'Inscribed.', n); await d.screenshot({ path: OUT + '/dmitems-new-' + w + '.png' });
      await d.fill('#hbtext', 'Oil for a night'); await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test(document.querySelector('#hbmsg').textContent));
      const s2 = await seen(); ok(w + ': …a later Inscribe says so where you are', /Inscribed/.test(s2.said), s2);
      await d.click('#hbdel'); await d.click('#hbdelyes'); await d.waitForSelector('#hbform', { state: 'detached' });
    }
    await d.setViewportSize({ width: 1280, height: 900 });
    // a slow first Inscribe while the DM goes on typing: no letter lost (the review of #1216)
    await d.click('#hbnew'); await d.fill('#hbname', 'Slow lamp'); const slow = async r => { await new Promise(z => setTimeout(z, 1200)); await r.continue(); };
    await d.route('**/api/homebrew', slow); await d.click('#hbsave'); await d.click('#hbtext'); await d.keyboard.type('Burns for six hours, then it goes out.', { delay: 60 }); await d.waitForSelector('#hbgive'); await d.unroute('**/api/homebrew', slow);
    const typed = await d.inputValue('#hbtext'); ok('…typed on during a slow first Inscribe: every letter is there', typed === 'Burns for six hours, then it goes out.', typed);
    await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test((document.querySelector('#hbmsg') || {}).textContent)); await d.click('#hbdel'); await d.click('#hbdelyes'); await d.waitForSelector('#hbform', { state: 'detached' });

    // ── 2a. a metric DM who changes only the text keeps the stored pounds (#1068: 1 lb came back as 1.11, 0.1 lb as 0) ──
    for (const lb of [1, 0.1]) {
      const w = (await watch.call(d, '/api/homebrew', { table: tid, name: 'Weighed ' + lb, weight: lb })).j.item;
      await d.reload(); await d.waitForSelector('[data-hb="' + w.id + '"]'); await d.click('[data-hb="' + w.id + '"]');
      const save = async () => { await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test((document.querySelector('#hbmsg:not(.bad)') || {}).textContent || '')); return (await watch.call(d, '/api/homebrew?table=' + tid)).j.items.find(x => x.id === w.id).weight; };
      await d.fill('#hbtext', 'Only the text'); const one = await save();
      await d.fill('#hbtext', 'And again'); const two = await save();
      await d.click('#hbmore summary'); const shown = await d.inputValue('#hbw'); ok('…' + lb + ' lb shows in kg, never as 0 (#1112)', +shown === (lb === 1 ? 0.45 : 0.05), shown); await d.fill('#hbw', '9'); const typed = await save(); await d.fill('#hbw', shown); const back = await save();
      ok(lb + ' lb, metric: a text-only save keeps it, twice; a typed 9 kg is stored as 20 lb, and the first number typed again counts as typed', one === lb && two === lb && typed === 20 && back === Math.round(shown / 0.45 * 100) / 100, [one, two, typed, shown, back]);
      await d.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token; await fetch('/api/homebrew/' + id, { method: 'DELETE', headers: { Authorization: tk } }); }, w.id);
    }
    await d.reload(); await d.waitForSelector('#dmitems .hbrow'); await d.click('#dmitems .hbrow');

    // ── 2b. unsaved changes (#1071): Hand out asks to inscribe first, another item asks before the text goes ──
    await d.fill('#hbtext', 'Typed, not inscribed'); await d.check('[data-hbto]'); await d.click('#hbgive');
    ok('Hand out with unsaved changes: "Inscribe your changes first", nothing goes out', /Inscribe your changes first/.test(await d.textContent('#hbform')) && !(await d.$('.hbwait')));
    await d.click('#hbnew');
    ok('New item with unsaved changes: asks first, the text still there', !!(await d.$('#hbleaveno')) && await d.inputValue('#hbtext') === 'Typed, not inscribed');
    await shots('leave-1280');
    await d.click('#hbleaveno'); ok('…Keep writing keeps it', !(await d.$('#hbleaveno')) && await d.inputValue('#hbtext') === 'Typed, not inscribed');
    await d.click('#hbnew'); await d.click('#hbleaveyes'); ok('…Leave them: an empty form', await d.inputValue('#hbname') === '' && !(await d.$('#hbleaveno')));
    await d.click('#dmitems .hbrow'); ok('…an untouched form opens another item without asking; the saved text is as it was', /flames burst/.test(await d.inputValue('#hbtext')));

    // ── 2c. Close asks too, Your dice keeps what was typed (#1109); the list boxes keep their arrow (#1128); the weight (#1112) ──
    await d.fill('#hbtext', 'Typed, not inscribed'); await d.click('#hbclose');
    ok('Close with unsaved changes: asks first, where the buttons were', !!(await d.$('#hbleaveno')) && !(await d.$('#hbclose')) && await d.inputValue('#hbtext') === 'Typed, not inscribed');
    await shots('leave-close-1280');
    await d.keyboard.press('Escape'); ok('…Escape keeps writing too (#1159)', !(await d.$('#hbleaveno')) && await d.evaluate(() => document.activeElement.id === 'hbclose'));
    await d.click('#dmdicebtn'); await d.click('#dmdiceclose');
    ok('…Keep writing, then Your dice opened and closed: the text is still there', await d.inputValue('#hbtext') === 'Typed, not inscribed', await d.inputValue('#hbtext'));
    await d.click('.top a[href="/"]'); ok('…a link home asks too', !!(await d.$('#hbleaveno')) && /\/dm/.test(d.url()));
    await d.click('#hbleaveno'); await d.click('#hbclose'); await d.click('#hbleaveyes'); ok('…Leave them: closed', !(await d.$('#hbform')));
    await d.click('#dmitems .hbrow');
    const sel = await d.evaluate(() => [...document.querySelectorAll('.dmfield select')].map(s => { const c = getComputedStyle(s); return [s.id, c.backgroundImage !== 'none' && c.backgroundRepeat.startsWith('no-repeat'), parseFloat(c.paddingRight)]; }));
    ok('every list box in DM Tools has its arrow, with room for it (#1128)', sel.length >= 4 && sel.every(x => x[1] && x[2] >= 32), sel);
    await d.click('#hbmore summary'); let sent = 0; const cnt = r => { if (r.method() === 'PATCH') sent++; }; d.on('request', cnt);
    for (const v of ['-3', '901']) { await d.fill('#hbw', v); await d.click('#hbsave'); const m = await d.textContent('#hbmsg');
      ok('a weight of ' + v + ' kg: refused in kg, still in the box, nothing sent', /0 to 900 kg/.test(m) && await d.inputValue('#hbw') === v && !sent, [m, sent]); }
    await d.fill('#hbw', '900'); await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test(document.querySelector('#hbmsg').textContent)); ok('…900 kg is taken', sent === 1, sent); d.off('request', cnt);
    await d.fill('#hbw', '2'); await d.click('#hbsave'); await d.waitForFunction(() => /Inscribed/.test(document.querySelector('#hbmsg').textContent) && !document.querySelector('#hbsave[disabled]'));

    // ── 3. hand out and take back ──
    await d.check('[data-hbto]'); await d.click('#hbgive');
    await d.waitForSelector('.hbwait');
    ok('Hand out to Pip: Waiting lists it', /Pip/.test(await d.textContent('.hbwaitl')), await d.textContent('.hbwaitl'));
    ok('…and no name stays ticked: the next hand-out asks who (#1304)', await d.$$eval('[data-hbto]', l => l.length > 0 && !l.some(c => c.checked)));
    await d.click('#hbgive'); ok('…a second tap hands out nothing', /Pick at least one character/.test(await d.$$eval('#hbform .dmmsg', l => l.map(x => x.textContent).join(' '))) && (await d.$$('[data-hbback]')).length === 1);
    await shots('waiting-1280');
    await d.click('[data-hbback]'); await d.waitForSelector('.hbwait', { state: 'detached' });
    ok('Take back empties Waiting', /No gifts waiting/.test(await d.textContent('.hbwaitc')));

    // ── 5. phone widths: the tab row, the list and the form ──
    for (const w of [390, 320]) {
      await d.setViewportSize({ width: w, height: 844 });
      const row = await d.evaluate(async () => { await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)));   // (the arrow follows the resize a frame later)
        const n = document.querySelector('.dmtabs'), r = n.getBoundingClientRect();
        const on = n.querySelector('[aria-selected="true"]').getBoundingClientRect();
        return { thin: Math.min(...[...n.querySelectorAll('button')].map(x => Math.round(x.getBoundingClientRect().width))), seen: on.left >= r.left - 1 && on.right <= r.right + 1, more: n.matches('.morel,.morer'), over: n.scrollWidth > n.clientWidth + 1, out: [...n.querySelectorAll('button')].filter(x => { const b = x.getBoundingClientRect(); return b.left < r.left - 1 || b.right > r.right + 1; }).length,
          cut: [...n.querySelectorAll('.dmtl')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent) }; });
      ok('the tab row at ' + w + ' px: ' + (w === 390 ? 'every tab inside the bar' : 'it scrolls, with an arrow and the chosen tab in sight') + ', each 44 px or more, no label cut', (w === 390 ? !row.over && !row.out && !row.more : row.over && row.more && row.seen) && row.thin >= 44 && !row.cut.length, row);
    }
    await d.setViewportSize({ width: 390, height: 844 });
    await shots('form-390');
    await d.click('#hbclose'); await shots('list-390');
    await d.setViewportSize({ width: 1280, height: 900 }); await d.click('#dmitems .hbrow');

    // ── 4. Delete asks in place ──
    await d.click('#hbdel');
    ok('Delete asks first, in place (the item still listed)', !!(await d.$('#hbdelyes')) && (await d.$$('#dmitems .hbrow')).length === 1);
    await d.screenshot({ path: OUT + '/dmitems-delete-1280.png' });
    await d.click('#hbdelno'); ok('…Cancel keeps it', !(await d.$('#hbdelyes')) && (await d.$$('#dmitems .hbrow')).length === 1);
    await d.click('#hbdel'); await d.click('#hbdelyes'); await d.waitForSelector('#dmitems .hbrow', { state: 'detached' });
    ok('…Delete deletes it', (await watch.call(d, '/api/homebrew?table=' + tid)).j.items.length === 0);
    await shots('list-1280');
    ok('no page errors (DM screen, Pip\'s sheet)', !d.errs.length && !p.errs.length, [d.errs.slice(0, 3), p.errs.slice(0, 3)]);
    // #969: an account with no units choice is imperial: More shows pounds
    ok('(set-up: the DM\'s units back to empty)', await setUnits('') === 200);
    await d.reload(); await dmTab(d, 'items'); await d.waitForSelector('#hbnew:not([disabled])'); await d.click('#hbnew'); await d.click('#hbmore summary');
    ok('#969 an account with no units choice: More shows weight in lb', /Weight \(lb\)/.test(await d.textContent('#hbmore')), await d.textContent('#hbmore'));
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + e.message); process.exitCode = 1; });
