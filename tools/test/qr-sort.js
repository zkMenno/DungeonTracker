// Quick roll's sort next to the search (src/engine/18-menu-rests-quickroll.js qrRows / qrSort; Menno, 3 Nov):
// Sheet order, Highest first, Lowest first. Each section (favourites included) is ordered by its bonus, the choice
// is remembered on the device, the search text survives a change, dragging favourites pauses while sorted, and
// Sheet order brings the old order back. Run: node tools/test/qr-sort.js (after the build), or via tools/test.sh sheets.
const { check, withBrowser, openSheet, shot } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute');
  await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsort');
  // the bonuses per section, in the order shown: {Favourites: [...], Skills: [...], ...}
  const secs = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.qrsec')].filter(s => s.querySelector('h3'))
    .map(s => [s.querySelector('h3').firstChild.textContent.replace(/[^A-Za-z ]/g, '').trim(), [...s.querySelectorAll('.qrgo')].map(b => +b.dataset.b)])));
  const desc = a => a.every((v, i) => !i || a[i-1] >= v), asc = a => a.every((v, i) => !i || a[i-1] <= v);
  const before = await secs();
  check('the sort sits next to the search and starts on Sheet order', await p.evaluate(() => { const s = document.querySelector('#qrsort'), q = document.querySelector('#qrsearch');
    return s.value === 'sheet' && s.parentElement === q.parentElement && s.getBoundingClientRect().left > q.getBoundingClientRect().left; }));
  await p.selectOption('#qrsort', 'high'); let s = await secs();
  check('Highest first: every section, favourites too, biggest bonus at the top', Object.values(s).every(desc) && s.Skills.length === before.Skills.length, s);
  check('…and the drag hint is gone while sorted', await p.evaluate(() => !document.querySelector('.qrdraghint') && !!document.querySelector('.qrfav.qrsorted')));
  await shot(p, 'qr-sort-high-390-dark');
  await p.selectOption('#qrsort', 'low'); s = await secs();
  check('Lowest first: smallest bonus at the top', Object.values(s).every(asc), s);
  await p.fill('#qrsearch', 'st'); await p.dispatchEvent('#qrsearch', 'input'); await p.selectOption('#qrsort', 'high');
  check('a change keeps the search text and its filter', await p.evaluate(() => document.querySelector('#qrsearch').value === 'st'
    && [...document.querySelectorAll('.qrrow')].some(r => r.hidden)));
  await p.reload(); await p.waitForSelector('#vitals'); await p.evaluate(() => openRollBox()); await p.waitForSelector('#qrsort');
  check('the choice is remembered on this device', await p.inputValue('#qrsort') === 'high');
  await p.selectOption('#qrsort', 'sheet'); s = await secs();
  check('Sheet order brings the old order back, drag hint included', JSON.stringify(s) === JSON.stringify(before) && await p.evaluate(() => !!document.querySelector('.qrdraghint')), [s, before]);
  check('no sideways scroll at 390 px', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
