// DM Tools › 🎁 Items › 🧰 Chests, end to end (#297 slice 2; web/dm-chests.js, its hook in web/dm-items.js; server:
// pb_hooks/chests.pb.js; spec: project doc claude/treasure-chests-spec.md rev 3, "Acceptance checks", e2e-chestsdm).
// Why: the DM fills, places and hands out a chest from here, and after Hand out must see what stayed and why, or the
// coins nobody got look lost. The co-DM does the same from their own DM screen.
// The DM (laptop) runs a code table where Pip (a phone, Private sheet: the default) and Corwin (a phone, the co-DM,
// Campaign only, no tracker row: "hasn't opened") sit:
//   1. New chest: a 40-character name, Party loot; the search finds a book item (/items.json; twice: ×2) and the DM's
//      homebrew item used at this table; 10 gp and 3 sp; Inscribe. A draft: Pip's list doesn't have it.
//   2. Place: Pip's list has it. Open (the DM's button); Pip picks the potion: the DM's row shows 1 of 2 left without a
//      reload (the dt/chests/<table> ping).
//   3. Hand out: "Still in the chest" lists the other potion and the homebrew item, "10 gp, 3 sp nobody got", and the
//      lines "Pip’s sheet is private…" and "Kestra hasn’t opened their sheet…" (Corwin’s character) (from left.why). Pip's potion is a gift.
//      Before it, Hand out asks while there is something left to choose: who (Party loot, One each) or how many (Choose
//      a number); nothing left to choose: no question; a Hidden character is never named to the co-DM (#1236).
//   4. The co-DM: their Items tab lists the chest; they fill one (One each), place it, it's opened (by Corwin's
//      character, as on his sheet), and they hand it out. Delete asks first in place; Cancel keeps it, Delete deletes.
//   Another table (the picker, Make the table), a link, and the chest form's Cancel, Edit on another and Place ask first
//   when there is unsaved text in an item or a chest (#1159).
//   5. Phone widths: nothing wider than the page at 390 and 320 px, and Tab never leaves the focus under the dice bar (#1280); no page errors anywhere.
//   Screenshots (chestsdm-*.png in $OUT): the list with "not given" lines at 1280, 390 and 320, light and dark; the form.
// Run: node tools/test/web/e2e-chestsdm.js [server URL], or through bash tools/verify.sh e2e-chestsdm.
const { chromium } = require('playwright'), watch = require('./watch'), dmTab = require('./dmtab'), fs = require('fs'), { auditCovered } = require('../focus-rings');
const OUT = process.env.OUT || '/tmp/verify';
(async () => {
  const { ok, call, B } = watch;
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    const t = Date.now();
    const d = await watch.make(b, 'chd' + t + '@example.test', { width: 1280, height: 900 });
    const code = await watch.codeTable(d, 'Loot night');
    const p = await watch.make(b, 'chp' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(p, 'https://www.dndbeyond.com/characters/900000002');
    const tid = await watch.joinCode(p, code);
    const c = await watch.make(b, 'chc' + t + '@example.test', { width: 390, height: 844 }, true);
    await watch.addChar(c, 'https://www.dndbeyond.com/characters/900000003');
    const tid2 = await watch.joinCode(c, code);
    const pid = await p.evaluate(() => window.SHEET.character.id), cid = await c.evaluate(() => window.SHEET.character.id);
    ok('(set-up: Pip and Corwin sit at the DM\'s code table)', !!tid && tid === tid2, [tid, tid2]);
    ok('(set-up: Corwin is co-DM)', (await call(d, '/api/tables/codm', { table: tid, character: cid })).s === 200);
    // Corwin's sheet: Campaign only, and no tracker row (as if never opened since it was added)
    const vis = await c.evaluate(async id => { const tk = JSON.parse(localStorage.getItem('pocketbase_auth')).token;
      return (await fetch('/api/collections/characters/records/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: tk }, body: JSON.stringify({ visibility: 'party' }) })).status; }, cid);
    ok('(set-up: Corwin\'s sheet is Campaign only)', vis === 200, vis);
    await watch.openTable(c); await c.waitForSelector('.dmtabs', { timeout: 15000 });
    const su = await watch.su(B), H = { Authorization: su };
    const rows = (await (await fetch(B + '/api/collections/play/records?filter=' + encodeURIComponent('character="' + cid + '"'), { headers: H })).json()).items || [];
    for (const r of rows) await fetch(B + '/api/collections/play/records/' + r.id, { method: 'DELETE', headers: H });
    const pvis = await call(p, '/api/collections/characters/records/' + pid);
    ok('(set-up: Pip\'s sheet is Private, the default)', pvis.j && pvis.j.visibility === 'private', pvis.j && pvis.j.visibility);
    // the DM's homebrew item, used at this table (40 characters: the worst-case name)
    const HB = 'Frostbrand Gauntlet of the Northern Wyrm';
    ok('(set-up: a homebrew item, 40 characters)', HB.length === 40 && (await call(d, '/api/homebrew', { table: tid, name: HB, filter: 'Wondrous item', text: 'Cold.' })).s === 200);

    const shots = async (pg, name) => { for (const cs of ['light', 'dark']) { await pg.emulateMedia({ colorScheme: cs }); await pg.screenshot({ path: OUT + '/chestsdm-' + name + '-' + cs + '.png', fullPage: true }); } await pg.emulateMedia({ colorScheme: 'light' }); };
    const row = pg => pg.textContent('#dmchests .chrow');
    const wait = (pg, s) => pg.waitForFunction(s => ((document.querySelector('#dmchests') || {}).textContent || '').includes(s), s, { timeout: 15000 }).then(() => true, () => false);

    // ── 1. a new chest ──
    await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await d.waitForSelector('#chnew:not([disabled])');
    ok('the Items tab has the Chests card, empty', /No chests yet/.test(await d.textContent('#dmchests')), await d.textContent('#dmchests'));
    await d.click('#chnew');
    ok('New chest: the name starts as "Chest"', await d.inputValue('#chname') === 'Chest');
    await d.keyboard.type('Bandit loot'); ok('…typing replaces it (#1236)', await d.inputValue('#chname') === 'Bandit loot', await d.inputValue('#chname'));
    const NAME = 'The Sunken Reliquary of Saint Aldric Vn';
    await d.fill('#chname', NAME + 'e'); await d.selectOption('#chmode', 'party');
    ok('…Party loot has no picks field; Choose a number has one', !(await d.$('#chn')) && await (async () => { await d.selectOption('#chmode', 'choose'); const has = !!(await d.$('#chn')); await d.selectOption('#chmode', 'party'); return has; })());
    await d.fill('#chfind', 'potion of heal'); await d.waitForSelector('[data-chadd]');
    ok('the search finds the book\'s Potion of Healing', /Potion of Healing.*From the book/.test(await d.textContent('.chfound')), await d.textContent('.chfound'));
    await d.click('[data-chadd="0"]'); await d.fill('#chfind', 'potion of healing'); await d.press('#chfind', 'Enter');
    ok('…added twice: one line, ×2', (await d.$$('.chline')).length === 1 && await d.inputValue('#chq0') === '2');
    await d.fill('#chfind', 'frostbrand'); await d.waitForSelector('[data-chadd]');
    ok('the search finds the homebrew item used here', /Frostbrand.*Your homebrew/.test(await d.textContent('.chfound')), await d.textContent('.chfound'));
    await d.click('[data-chadd="0"]');
    await d.fill('#chcgp', '10'); await d.fill('#chcsp', '3');
    await shots(d, 'form-1280');
    await d.click('#chsave');
    ok('Inscribe saves a draft', await wait(d, 'Inscribed') && /A draft/.test(await row(d)), await d.textContent('#dmchests'));
    ok('…one filled button on the card: New chest (#1112)', JSON.stringify(await d.evaluate(() => [...document.querySelectorAll('#dmchests .btn.primary')].map(x => x.id))) === '["chnew"]');
    let list = (await call(d, '/api/chests?table=' + tid)).j.chests, ch = list[0];
    ok('…stored: 40-character name, Party loot, the book item ×2 and the homebrew link, 10 gp 3 sp',
      list.length === 1 && ch.name === NAME + 'e' && ch.name.length === 40 && ch.mode === 'party' && ch.items[0].k === 'srd' && ch.items[0].qty === 2 && ch.items[1].k === 'h' && ch.coins.gp === 10 && ch.coins.sp === 3, ch);
    ok('…Pip\'s list doesn\'t have the draft', (await call(p, '/api/chests?table=' + tid)).j.chests.length === 0);

    // ── 2. place, open, a pick shows live ──
    await d.click('[data-chplace]');
    ok('Place: the row says Placed; Pip\'s list has it', await wait(d, 'Placed') && (await call(p, '/api/chests?table=' + tid)).j.chests.length === 1);
    await d.click('[data-chopen]');
    ok('Open (the DM\'s button): the row lists 2 of 2 left', await wait(d, 'Potion of Healing: 2 of 2 left'), await row(d));
    ok('(Pip picks a potion)', (await call(p, '/api/chests/' + ch.id + '/pick', { char: pid, i: 0, on: true })).s === 200);
    ok('…the DM\'s row shows 1 of 2 left without a reload', await wait(d, 'Potion of Healing: 1 of 2 left') && /1 picked/.test(await row(d)), await row(d));

    // ── 3. hand out: what stayed and why ──
    const ask = (pg, id) => pg.evaluate(id => (document.querySelector('[data-chest="' + id + '"] .npcask > span') || {}).textContent || '', id), state = async id => (await call(d, '/api/chests?table=' + tid)).j.chests.find(x => x.id === id).state;
    await d.click('[data-chgive]');
    ok('Hand out with one of two still to choose: names her, says what stays, hands nothing out (#1236)', /^Still to choose: Kestra[^.]*\. What nobody takes stays in the chest\./.test(await ask(d, ch.id)) && !/Pip/.test(await ask(d, ch.id)) && await state(ch.id) === 'open', await ask(d, ch.id));
    for (const w of [1280, 390, 320]) { await d.setViewportSize({ width: w, height: 844 }); await d.click('[data-chno]'); await d.click('[data-chgive]'); await watch.still(d);
      ok('…at ' + w + ' px both answers are in sight, 44 px high, nothing wider than the page', await d.evaluate(() => ['[data-chno]', '[data-chgive]'].every(s => { const n = document.querySelector('.npcask ' + s), r = n.getBoundingClientRect(); return r.height >= 44 && n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) && document.documentElement.scrollWidth <= innerWidth));
      await d.screenshot({ path: OUT + '/chestsdm-ask-' + w + '.png' }); await d.emulateMedia({ colorScheme: 'dark' }); await watch.still(d); await d.screenshot({ path: OUT + '/chestsdm-ask-' + w + '-dark.png' }); await d.emulateMedia({ colorScheme: 'light' }); }
    await d.setViewportSize({ width: 1280, height: 900 });
    await d.click('[data-chno]'); ok('…Cancel: the chest stays open', !(await ask(d, ch.id)) && await state(ch.id) === 'open');
    await d.click('[data-chgive]'); await d.click('[data-chgive]');
    ok('Hand out: the row says Handed out', await wait(d, 'Handed out'), await row(d));
    const txt = await row(d);
    ok('…"Still in the chest": the other potion and the homebrew item', /Still in the chest/.test(txt) && /Potion of Healing(?!:)/.test(txt) && !/×/.test(txt) && txt.includes(HB), txt);
    ok('…"10 gp, 3 sp nobody got"', txt.includes('10 gp, 3 sp nobody got'), txt);
    ok('…"Pip’s sheet is private" and "Kestra (Corwin’s character) hasn’t opened their sheet"', /Pip[^.]*’s sheet is private/.test(txt) && /Kestra[^.]* hasn’t opened their sheet/.test(txt), txt);
    ok('…an open chest can\'t be deleted, a handed-out one can (Delete shown)', !!(await d.$('[data-chask]')));
    await shots(d, 'list-1280');
    for (const w of [390, 320]) {
      await d.setViewportSize({ width: w, height: 844 });
      const over = await d.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#dmchests *')].some(e => e.getBoundingClientRect().right > innerWidth + 1));
      ok('the Chests card at ' + w + ' px: nothing wider than the page', !over);
      const cov = await auditCovered(d, '.dmdock'); ok('Items at ' + w + ' px: no control takes the focus under the dice bar (#1280, ' + cov.count + ' stops)', cov.count > 10 && !cov.under.length, cov);
      await shots(d, 'list-' + w);
    }
    await d.setViewportSize({ width: 1280, height: 900 });
    // ── when Hand out asks, per way of sharing (#1236): never when nothing is left to choose ──
    { const it = (name, qty) => ({ k: 'srd', item: { name, filter: 'Wondrous item' }, qty }), pick = (pg, id, char, i) => call(pg, '/api/chests/' + id + '/pick', { char, i, on: true });
      const make = async (name, mode, n, items) => { const id = (await call(d, '/api/chests', { table: tid, op: 'save', name, mode, n, items })).j.chest.id; await call(d, '/api/chests', { table: tid, op: 'place', id }); await call(d, '/api/chests/' + id + '/open', {}); return id; };
      const give = async (id, picked) => { await d.waitForFunction(([id, n]) => { const r = document.querySelector('[data-chest="' + id + '"]'); return r && r.querySelector('[data-chgive]') && r.textContent.includes(n + ' picked so far'); }, [id, picked]); await d.click('[data-chest="' + id + '"] [data-chgive]'); };
      const each = await make('Each', 'each', 1, [it('Bag of Holding', 5)]); await pick(p, each, pid, 0); await give(each, 1);
      ok('One each, one of two picked: names the other', /^Still to choose: Kestra/.test(await ask(d, each)), await ask(d, each));
      await pick(c, each, cid, 0); await d.waitForFunction(id => !document.querySelector('[data-chest="' + id + '"] .npcask'), each);
      ok('…she picks while the question is open: it goes, nothing handed out yet', await state(each) === 'open'); await give(each, 2);
      ok('…everyone has theirs: Hand out asks nothing', await wait(d, 'Handed out') && await d.waitForSelector('[data-chest="' + each + '"] [data-chask]').then(() => true) && await state(each) === 'done');
      const three = await make('Three', 'choose', 3, [it('Bag of Holding', 5)]); await pick(p, three, pid, 0); await give(three, 1);
      ok('Choose 3 with one pick made: says 1 of 3', /^1 of 3 picks made\./.test(await ask(d, three)), await ask(d, three));
      const last = await make('Last one', 'party', 1, [it('Bag of Holding', 1)]); await pick(p, last, pid, 0); await give(last, 1);
      ok('Party loot with nothing left: Hand out asks nothing', await d.waitForSelector('[data-chest="' + last + '"] [data-chask]').then(() => true) && await state(last) === 'done');
      const rest = await make('Rest', 'party', 1, [it('Bag of Holding', 5)]); await pick(p, rest, pid, 0); await pick(c, rest, cid, 0); await give(rest, 2);
      ok('Party loot, everyone took something, more is left: says that it stays', /^Some items aren’t picked/.test(await ask(d, rest)), await ask(d, rest));
      await d.route('**/api/tables', async r => { if (r.request().method() !== 'GET') return r.continue(); const x = await r.fetch(), j = await x.json(); j.tables.filter(z => z.id === tid).forEach(z => { z.members = (z.members || []).concat(Array.from({ length: 9 }, (_, i) => ({ id: 'm' + i, character: 'c' + i, name: 'Bartholomew of the Whispering Hollow Nr' + i }))); }); await r.fulfill({ response: x, json: j }); });
      await d.setViewportSize({ width: 320, height: 844 }); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await give(rest, 2); await watch.still(d);
      ok('nine players still to choose, 40-character names: three names and "6 more", the answers in sight at 320 px', /Nr0, Bartholomew[^,]*, Bartholomew[^,]*Nr2 and 6 more\. What/.test(await ask(d, rest)) && await d.evaluate(() => ['[data-chno]', '[data-chgive]'].every(s => { const n = document.querySelector('.npcask ' + s), r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) && document.documentElement.scrollWidth <= innerWidth), await ask(d, rest));
      await d.screenshot({ path: OUT + '/chestsdm-ask-many-320.png' }); await d.unroute('**/api/tables'); await d.setViewportSize({ width: 1280, height: 900 }); await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items');
      // a Hidden character's pick has no name for the co-DM: nobody is named, least of all the hidden one
      const hv = await p.evaluate(id => window.SHEET.pb.collection('characters').update(id, { visibility: 'hidden' }).then(r => r.visibility), pid);
      const hid = await make('Hush', 'party', 1, [it('Bag of Holding', 5)]), hush = await make('Hush too', 'party', 1, [it('Bag of Holding', 5)]); await pick(p, hid, pid, 0); await pick(c, hush, cid, 0);
      await c.reload(); await c.waitForSelector('.dmtabs'); await dmTab(c, 'items'); await c.waitForSelector('[data-chest="' + hid + '"] [data-chgive]'); await c.click('[data-chest="' + hid + '"] [data-chgive]');
      ok('co-DM, a Hidden character picked: the question names nobody', hv === 'hidden' && /^Some items aren’t picked/.test(await ask(c, hid)), [hv, await ask(c, hid)]);
      await c.click('[data-chest="' + hush + '"] [data-chgive]'); ok('…nor one who still has to choose', /^Some items aren’t picked/.test(await ask(c, hush)), await ask(c, hush));
      // renamed while DM Tools is open: the pick's new name fits no seat, so the DM isn't told that he still has to choose
      await d.route('**/api/chests?table=' + tid, async r => { const x = await r.fetch(), j = await x.json(); j.chests.forEach(z => z.picks.forEach(q => { q.who = 'Renamed since'; })); await r.fulfill({ response: x, json: j }); });
      await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await give(hush, 1); ok('a pick under a name no seat has: nobody is named', /^Some items aren’t picked/.test(await ask(d, hush)), await ask(d, hush)); await d.click('[data-chno]'); await d.unroute('**/api/chests?table=' + tid);
      await p.evaluate(id => window.SHEET.pb.collection('characters').update(id, { visibility: 'private' }), pid);
      for (const id of [each, three, last, rest, hid, hush]) { if (await state(id) === 'open') await call(d, '/api/chests', { table: tid, op: 'handout', id }); await call(d, '/api/chests', { table: tid, op: 'remove', id }); }
      await d.waitForFunction(() => document.querySelectorAll('#dmchests .chrow').length === 1); }
    // Pip's seat goes (as after a leave or a deleted character): the line keeps no name (26 Dec 2026)
    const seat = ((await (await fetch(B + '/api/collections/memberships/records?filter=' + encodeURIComponent('character="' + pid + '"'), { headers: H })).json()).items || [])[0] || {};
    const dropped = (await fetch(B + '/api/collections/memberships/records/' + seat.id, { method: 'DELETE', headers: H })).status;
    await d.reload(); await dmTab(d, 'items'); ok('Pip leaves: "Someone who left: their share stayed here.", Kestra\'s line as before', dropped === 204 && await wait(d, 'Someone who left: their share stayed here.') && !/Pip/.test(await row(d)) && /Kestra[^.]* hasn’t opened/.test(await row(d)), [dropped, await row(d)]);
    for (const w of [320, 390, 1280]) { await d.setViewportSize({ width: w, height: 900 }); await shots(d, 'left-' + w); }

    // ── 4. the co-DM does the same ──
    await dmTab(c, 'items'); await c.waitForSelector('#chnew:not([disabled])');
    ok('co-DM: the Chests card lists the handed-out chest with its lines', /Handed out/.test(await row(c)) && /nobody got/.test(await row(c)), await row(c));
    await c.click('#chnew'); await c.fill('#chname', 'Goblin sack'); await c.fill('#chfind', 'rope'); await c.waitForSelector('[data-chadd]');
    await c.click('[data-chadd="0"]'); await c.fill('#chccp', '4'); await shots(c, 'form-390'); await c.click('#chsave');
    ok('co-DM: Inscribe saves a One each draft', await wait(c, 'Goblin sack') && (await call(c, '/api/chests?table=' + tid)).j.chests.some(x => x.name === 'Goblin sack' && x.mode === 'each'));
    const sack = (await call(c, '/api/chests?table=' + tid)).j.chests.find(x => x.name === 'Goblin sack');
    await c.click('[data-chest="' + sack.id + '"] [data-chplace]');
    ok('co-DM: Place; no Open button (a player opens it on their sheet)', await wait(c, 'A player opens it') && !(await c.$('[data-chopen]')));
    ok('…the DM\'s list shows it placed without a reload', await wait(d, 'Goblin sack'));
    ok('(Corwin opens it, as on his sheet)', (await call(c, '/api/chests/' + sack.id + '/open', { char: cid })).s === 200);
    await c.waitForSelector('[data-chest="' + sack.id + '"] [data-chgive]', { timeout: 15000 });
    await c.click('[data-chest="' + sack.id + '"] [data-chgive]');
    ok('Hand out with no pick yet asks first (#1074)', /Nobody has picked an item yet/.test(await c.textContent('[data-chest="' + sack.id + '"]')) && (await call(c, '/api/chests?table=' + tid)).j.chests.find(x => x.id === sack.id).state === 'open');
    await c.click('[data-chest="' + sack.id + '"] [data-chgive]');
    ok('co-DM: Hand out; "4 cp nobody got" with both lines', await wait(c, '4 cp nobody got') && /Kestra[^.]* hasn’t opened/.test(await c.textContent('[data-chest="' + sack.id + '"]')), await c.textContent('[data-chest="' + sack.id + '"]'));
    await shots(c, 'list-390');
    await c.click('[data-chest="' + sack.id + '"] [data-chask]');
    ok('Delete asks first, in place', !!(await c.$('[data-chdel]')));
    await c.click('[data-chno]'); ok('…Cancel keeps it', !(await c.$('[data-chdel]')) && !!(await c.$('[data-chest="' + sack.id + '"]')));
    await c.click('[data-chest="' + sack.id + '"] [data-chask]'); await c.click('[data-chdel]');
    await c.waitForSelector('[data-chest="' + sack.id + '"]', { state: 'detached' });
    ok('…Delete deletes it', !(await call(c, '/api/chests?table=' + tid)).j.chests.some(x => x.id === sack.id));
    // ── 5. a quick table switch: the first table's late answer never lands on the second's screen (#1072) ──
    const id2 = (await call(d, '/api/tables', { name: 'Second table', dm: true })).j.table.id;
    await call(d, '/api/chests', { table: id2, op: 'save', name: 'Chest of the second', mode: 'party', items: [] });
    await call(d, '/api/homebrew', { table: id2, name: 'Item of the second' });
    await d.reload(); await d.waitForSelector('.dmtabs'); await dmTab(d, 'items'); await d.waitForSelector('#chnew:not([disabled])');
    const go = async id => { await watch.toTable(d, id); await dmTab(d, 'items'); };
    await go(id2); await wait(d, 'Chest of the second');
    const late = []; await d.route(u => ['/api/chests', '/api/homebrew'].includes(u.pathname) && u.searchParams.get('table') === tid, async r => { const x = await r.fetch(); await new Promise(z => late.push(z)); await r.fulfill({ response: x }); });
    await go(tid); for (let i = 0; i < 100 && late.length < 2; i++) await new Promise(z => setTimeout(z, 50));
    await go(id2); await wait(d, 'Chest of the second');
    const answered = ['chests', 'homebrew'].map(k => d.waitForResponse(r => r.url().includes('/api/' + k + '?table=' + tid))); late.forEach(z => z()); for (const r of await Promise.all(answered)) await r.finished(); await watch.still(d);
    ok('…and its own items, not the first table\'s', await d.evaluate(() => [...document.querySelectorAll('.hblist .hbrow')].filter(x => !/Not used at this table/.test(x.textContent)).map(x => x.querySelector('.npcrn').textContent).join()) === 'Item of the second', await d.textContent('.hblist'));
    ok('back on the second table: its own chest, not the first table\'s late list', late.length === 2 && /Chest of the second/.test(await d.textContent('#dmchests')) && !(await d.textContent('#dmchests')).includes(NAME), await d.textContent('#dmchests'));
    // ── 6. the way to another campaign while an item and a chest hold unsaved text (#1159) ──
    await d.unrouteAll({ behavior: 'ignoreErrors' });
    { const seen = i => d.evaluate(i => { const n = document.getElementById(i); return !!n && n.getClientRects().length > 0 && document.activeElement === n; }, i), at = () => new URL(d.url()).searchParams.get('table');
      const pick = async id => { await dmTab(d, 'settings'); await watch.toList(d); if (!at()) await d.click('#dmgo-' + id); };
      await dmTab(d, 'items'); await d.click('#chnew'); await pick(tid); await wait(d, NAME);
      ok('an untouched chest form: the other table comes at once', await at() === tid && !(await d.$('#chleaveno')) && !(await d.$('#chform')));
      await dmTab(d, 'items'); await d.click('#hbnew'); await d.fill('#hbname', 'Half an item'); await d.click('#chnew'); await d.fill('#chname', 'Half a chest'); await d.fill('#chcgp', '5');
      await pick(id2); ok('an item and a chest with typed text: All campaigns asks first, in the item\'s form; the address keeps this table', await seen('hbleaveno') && await at() === tid);
      await d.click('#hbleaveno'); ok('…Keep writing keeps both', await d.inputValue('#hbname') === 'Half an item' && await d.inputValue('#chname') === 'Half a chest' && await at() === tid);
      await pick(id2); await d.click('#hbleaveyes'); ok('…Leave them: then the chest asks, its text still there', await seen('chleaveno') && await d.inputValue('#chname') === 'Half a chest' && await d.inputValue('#chcgp') === '5' && await at() === tid);
      for (const w of [1280, 390, 320]) { await d.setViewportSize({ width: w, height: 844 }); await d.click('#chleaveno'); await d.click('.top a[href="/"]'); await watch.still(d);   // (asked again at this width: the focus brings it into sight)
         await d.screenshot({ path: OUT + '/chestsdm-leave-' + w + '.png' });
        ok('…at ' + w + ' px both answers are on the screen, nothing wider than the page', await d.evaluate(() => ['chleaveyes', 'chleaveno'].every(i => { const n = document.getElementById(i), r = n.getBoundingClientRect(); return r.height >= 44 && n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) && document.documentElement.scrollWidth <= innerWidth)); }
      await d.setViewportSize({ width: 1280, height: 900 });
      await d.click('#chleaveno'); ok('…Keep writing keeps the chest, the name in focus', await seen('chname') && await d.inputValue('#chcgp') === '5');
      await d.click('.top a[href="/"]'); ok('…a link home asks too', await seen('chleaveno') && /\/dm/.test(d.url())); await d.click('#chleaveno');
      await pick(id2); await d.click('#chleaveyes'); ok('…Leave them: the list, the campaign left in focus', !at() && await seen('dmgo-' + tid)); await d.click('#dmgo-' + id2); await wait(d, 'Chest of the second');
      ok('…the other table, no form open', await at() === id2 && !(await d.$('#chform')) && !(await d.$('#hbform')));
      await dmTab(d, 'items'); await d.click('#chnew'); await d.fill('#chname', 'Saved first'); await d.click('#chsave'); await d.waitForSelector('#chform', { state: 'detached' }); await pick(tid); await wait(d, NAME);
      ok('…a chest just inscribed: no question', await at() === tid && !(await d.$('#chleaveno'))); }
    // ── 7. the chest form's own ways out, and a new table, never drop typed text without asking (#1159) ──
    { const on = i => d.evaluate(i => { const n = document.getElementById(i); return !!n && n.getClientRects().length > 0 && document.activeElement === n; }, i), name = () => d.inputValue('#chname'), T = 'Typed, not inscribed';
      const inSight = i => d.evaluate(ids => ids.every(i => { const n = document.getElementById(i), r = n.getBoundingClientRect(); return r.height >= 44 && [r.top + 3, r.bottom - 3].every(y => n.contains(document.elementFromPoint(r.left + r.width / 2, y))); }) && document.documentElement.scrollWidth <= innerWidth, i);
      const list = async () => (await call(d, '/api/chests?table=' + tid)).j.chests, two = async n => (await call(d, '/api/chests', { table: tid, op: 'save', name: n, mode: 'each', items: [] })).j.chest.id;
      const one = await two('Oak chest'), other = await two('Iron chest'); await wait(d, 'Iron chest'); await dmTab(d, 'items');
      const edit = id => d.click('[data-chedit="' + id + '"]');
      await edit(one); await d.click('#chclose'); ok('an untouched chest closes without asking', !(await d.$('#chform')) && await on('chnew'));
      await edit(one); await edit(other); ok('…and gives way to another chest', await name() === 'Iron chest'); await edit(one); await d.fill('#chname', T);
      for (const w of [1280, 390, 320]) { await d.setViewportSize({ width: w, height: 844 }); await d.click('#chclose'); await watch.still(d);
        ok('Cancel with typed text at ' + w + ' px: asks where the buttons were, both answers in sight', await on('chleaveno') && await inSight(['chleaveyes', 'chleaveno']) && await name() === T && !(await d.$('#chsave')));
        if (w < 520) ok('…on a phone the question reads from the left and the answers fill the row', await d.evaluate(() => { const q = document.querySelector('#chleaveq'), a = ['chleaveyes', 'chleaveno'].map(i => document.getElementById(i).getBoundingClientRect()), r = q.parentElement.getBoundingClientRect();
          return getComputedStyle(q).textAlign === 'left' && Math.abs(a[0].left - r.left) < 2 && Math.abs(a[1].right - r.right) < 2 && (a[0].top === a[1].top || Math.abs(a[0].width - a[1].width) < 2); }));
        await d.screenshot({ path: OUT + '/chestsdm-close-' + w + '.png' });
        await d.keyboard.press('Escape'); ok('…Escape keeps writing, focus back on Cancel', await on('chclose') && await name() === T && !(await d.$('#chleaveno'))); }
      await d.setViewportSize({ width: 1280, height: 900 });
      await edit(one); ok('Edit on the chest that is open: nothing lost, no question', await name() === T && await on('chname') && !(await d.$('#chleaveno')));
      await edit(other); ok('Edit on another chest: asks first', await on('chleaveno') && await name() === T);
      await d.click('#chleaveyes'); ok('…Leave them: the other chest opens', await name() === 'Iron chest' && await on('chname'));
      await d.fill('#chname', T); await d.click('[data-chplace="' + other + '"]'); ok('Place while its form has typed text: asks first, nothing placed', await on('chleaveno') && (await list()).find(c => c.id === other).state === 'draft');
      await d.click('#chleaveyes'); await d.waitForSelector('[data-chopen="' + other + '"]'); ok('…Leave them: placed as last inscribed, the form gone', !(await d.$('#chform')) && (await list()).find(c => c.id === other).name === 'Iron chest');
      for (const w of [390, 320]) { await d.setViewportSize({ width: w, height: 844 });   // the row's Delete just under the tab bar: the question it opens is whole on the screen
        await d.evaluate(id => { document.activeElement.blur(); scrollBy(0, document.querySelector('[data-chask="' + id + '"]').getBoundingClientRect().top - document.querySelector('.dmtabs').getBoundingClientRect().bottom - 4); }, one); await d.click('[data-chask="' + one + '"]'); await watch.still(d);
        const q = await d.evaluate(id => { const n = document.getElementById('chask' + id), r = n.getBoundingClientRect(); return { t: n.textContent, top: r.top, bar: document.querySelector('.dmtabs').getBoundingClientRect().bottom, bottom: r.bottom, H: innerHeight }; }, one);
        ok('Delete on a draft at ' + w + ' px: the whole question is under the tab bar, and says nothing about players', q.top >= q.bar && q.bottom < q.H && /for good/.test(q.t) && !/layers/.test(q.t), q); await d.click('[data-chno="' + one + '"]'); }
      await d.setViewportSize({ width: 1280, height: 900 });
      await edit(one); await d.click('[data-chask="' + one + '"]'); await d.click('[data-chdel="' + one + '"]'); await d.waitForSelector('[data-chest="' + one + '"]', { state: 'detached' }); ok('a deleted chest takes its open form with it', !(await d.$('#chform')));
      // a read refused for too many in a minute (#1331): the card reads again by itself
      { let no = 0; await d.route('**/api/chests?*', r => no++ ? r.continue() : r.fulfill({ status: 429, contentType: 'application/json', body: '{"status":429,"message":"x","data":{}}' }));
        const made = await call(d, '/api/chests', { table: new URL(d.url()).searchParams.get('table'), op: 'save', name: 'Late loot', mode: 'party', items: [{ k: 'srd', item: { name: 'Bag of Holding', filter: 'Wondrous item' }, qty: 1 }] });
        ok('a refused read (429): the new chest still comes, without another change', made.s === 200 && await d.waitForSelector('[data-chest="' + made.j.chest.id + '"]', { timeout: 25000 }).then(() => true, () => false) && no > 1, [made.s, no]); await d.unroute('**/api/chests?*'); }
      // a new campaign is made from the list, and the way there asks before the typed text goes (#1213)
      const tables = async () => (await call(d, '/api/tables')).j.tables.length, n0 = await tables();
      await d.click('#chnew'); await d.fill('#chname', T); await dmTab(d, 'settings'); await watch.toList(d);
      ok('All campaigns with typed text: asks at the chest, nothing left yet', await on('chleaveno') && await name() === T && !!new URL(d.url()).searchParams.get('table'));
      for (const w of [1280, 390, 320]) { await d.setViewportSize({ width: w, height: 844 }); await d.click('#chleaveno'); await watch.toList(d); await watch.still(d); await d.screenshot({ path: OUT + '/chestsdm-make-' + w + '.png' }); ok('…at ' + w + ' px both answers in sight', await inSight(['chleaveyes', 'chleaveno'])); }
      await d.setViewportSize({ width: 1280, height: 900 });
      await d.keyboard.press('Escape'); ok('…Escape takes the question away, the text still there', !(await d.$('#chleaveno')) && await name() === T);
      await d.goBack(); await d.waitForSelector('#chleaveno'); ok('…the browser\'s Back asks too, the address stays', await name() === T && !!new URL(d.url()).searchParams.get('table'));
      await d.click('#chleaveno'); ok('…Keep writing: back at the chest, its text there', await on('chname') && await name() === T && await tables() === n0);
      await watch.toList(d); await d.click('#chleaveyes'); await d.waitForSelector('#dmlisth'); await d.fill('#dmname', 'Third table');
      let stop; await d.route('**/api/tables', async r => { if (r.request().method() !== 'POST') return r.continue(); await new Promise(z => { stop = z; }); await r.abort(); }); await d.click('#dmmakego');
      ok('…while a campaign is being made, Create takes no second press', await d.evaluate(() => document.getElementById('dmmakego').disabled)); while (!stop) await new Promise(z => setTimeout(z, 20)); stop(); await d.waitForSelector('#dmmake .dmmsg.bad');
      ok('…one that couldn\'t be made: says so, the name still typed', await d.inputValue('#dmname') === 'Third table'); await d.unroute('**/api/tables');
      await d.click('#dmmakego'); await d.waitForFunction(() => /Third table/.test((document.querySelector('.dmname') || {}).textContent || '')); await dmTab(d, 'items');
      ok('…Create: the new campaign opens, no form left', await tables() === n0 + 1 && !(await d.$('#chform')));
    }
    ok('no page errors (the DM\'s and the co-DM\'s screens, Pip\'s sheet)', !d.errs.length && !c.errs.length && !p.errs.length, [d.errs.slice(0, 3), c.errs.slice(0, 3), p.errs.slice(0, 3)]);
  } finally { await b.close(); }
})().catch(e => { console.log('FAIL ' + e.message); process.exitCode = 1; });
