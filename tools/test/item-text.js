// Item descriptions keep D&D Beyond's layout (Menno, 18 Nov, feedback H4-13: "the bold and other layout didn't come
// over to the item. Make it clearer with better sections"): itemText (engine §1) turns <strong>/<b> into **bold** and
// <h1>–<h6> into "## " section lines, the Gear tab's tooltip (itemTip §11, fmtTip §16) shows them as <b> and section
// titles, a custom item's own notes get a "Notes" section under its description, a bold cut in half by the length cap
// shows no stray asterisks, a heading glued to the text before it still starts its own line, and a long description
// is kept whole (25 Nov).
// Uses the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa Brightscale) with an invented formatted
// custom item. Never real players' data or the publisher's text.
// Run: node tools/test/item-text.js (after node tools/build.js).
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, still, OUT, DIST } = require('./lib');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const DESC = '<p><strong>Tidecaller.</strong> While you hold it, you can breathe under water.</p><h4>Charges</h4><p>It has <b>3 charges</b> and regains 1d3 at dawn.</p>Loose words<h5><em>Curse</em></h5><p>Salt water stings you.</p>';
const raw = JSON.parse(JSON.stringify(RAW));
raw.data.customItems.push({ id: 77999, name: 'Tide Charm', quantity: 1, weight: 0, cost: 0, description: DESC, notes: 'Gift from the DM.' });
// a long description (Menno, 25 Nov: Harkon's Bite was cut with "The rest of the text is on D&D Beyond"): about 4,000
// characters of invented text, kept whole
const LONG = '<p>' + Array.from({ length: 60 }, (_, i) => 'Line ' + (i + 1) + ' of the Long Oar\'s invented tale, told at the harbour inn.').join(' ') + ' THE END.</p>';
raw.data.customItems.push({ id: 78000, name: 'Long Oar', quantity: 1, weight: 0, cost: 0, description: LONG });
const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
const F = path.join(OUT, 'fixture-item-text.html');
fs.writeFileSync(F, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b));

withBrowser(async browser => {
  const p = await openSheet(browser, F, 390, 'light');
  const r = await p.evaluate(() => {
    const it = DATA.inventory.find(i => i.name === 'Tide Charm'), shell = DATA.inventory.find(i => i.name === 'Lucky Sea Shell');
    const tip = n => { const i = DATA.inventory.find(x => x.name === n); const [, body] = itemTip(i); return fmtTip(body); };
    return { desc: it && it.desc, shellDesc: shell && shell.desc, html: tip('Tide Charm'), shellHtml: tip('Lucky Sea Shell'),
      half: fmtTip(itemTip(Object.assign({}, it, { desc: 'It has **3 charges and more …' }))[1]),
      plain: itemText(itemMarks('<p>Just <b>one</b> line.</p>')), action: itemText('<p>A <b>sweep</b>.</p>') };
  });
  check('a long description (about 4,000 characters, the old cap was 1,400) is kept whole, not cut with "the rest is on D&D Beyond"', await p.evaluate(() => { const d = DATA.inventory.find(i => i.name === 'Long Oar').desc; return d.length > 3500 && /THE END\.$/.test(d); }));
  check('bold is kept as **x** in the stored text', /\*\*Tidecaller\.\*\*/.test(r.desc) && /\*\*3 charges\*\*/.test(r.desc), r.desc);
  check('headings become their own "## " lines, also one glued to the text before it', /\n## Charges\n/.test(r.desc) && /Loose words\n## Curse\n/.test(r.desc), r.desc);
  check('the custom item\'s notes get a "Notes" section under the description', /\n## Notes\nGift from the DM\.$/.test(r.desc), r.desc);
  check('the tooltip shows the bold as <b>', r.html.includes('<b>Tidecaller.</b>') && r.html.includes('<b>3 charges</b>'), r.html);
  check('the tooltip shows the headings and Notes as section titles', ['Charges', 'Curse', 'Notes'].every(h => r.html.includes('<div class="th">' + h + '</div>')), r.html);
  check('no markup or stray asterisks reach the tooltip', !/\*\*|&lt;|<strong|<h\d/.test(r.html), r.html);
  check('the fixture\'s other custom item keeps its bold and its notes section', /\*\*storms\*\*/.test(r.shellDesc) && r.shellHtml.includes('<b>storms</b>') && r.shellHtml.includes('<div class="th">Notes</div>'), [r.shellDesc, r.shellHtml]);
  check('a bold cut in half by the cap shows no asterisks', !r.half.includes('**'), r.half);
  check('a one-line text keeps its bold', r.plain === 'Just **one** line.', r.plain);
  check('a custom action\'s text stays unformatted (it isn\'t shown with bold)', r.action === 'A sweep .' || r.action === 'A sweep.', r.action);
  await showTipShot(p);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});

async function showTipShot(p){
  await p.evaluate(() => { showTab('gear'); });
  await still(p);
  // (the Favourites and gifts card, #275, lists Tide Charm a second time: take the one in the gear list)
  const t = p.locator('[data-panel="gear"] .card:not(.gearfavs) .term[data-term="Tide Charm"]'); await t.scrollIntoViewIfNeeded(); await t.click(); const ok = true;
  await p.waitForSelector('.bubble').catch(() => {}); await still(p);   // the tooltip's pop, then a check and a screenshot
  check('on the Gear tab, tapping the name opens the formatted tooltip', ok && await p.evaluate(() => { const b = document.querySelector('.bubble'); return !!b && /Charges/.test(b.textContent) && !!b.querySelector('b'); }));
  await p.screenshot({ path: path.join(OUT, 'item-text-390-light.png') });
}
