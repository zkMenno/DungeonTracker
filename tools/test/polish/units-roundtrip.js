// Units round trip (#120 task 4): every distance and weight the sheet shows, in metric and in imperial.
// Why: the sheet stores D&D Beyond's feet and pounds as metres and kilograms (ftToM, lbToKg, src/engine/01-model.js)
// and turns them back for imperial players (mToFt, kgToLb and the text pass, src/engine/03b-units.js). Each step
// rounds, so a number can come back different from what D&D Beyond said (¼ lb → 0.1 kg → 0 lb), and a metric phrase
// the text pass doesn't know stays metric on an imperial sheet. tools/test/units.js checks one sheet's switch; this
// checks every value we have:
//   1. the numbers: every distance and weight in the fixtures and the item list (data/items.json), feet → metres →
//      feet and pounds → kilograms → pounds, against D&D Beyond's own value;
//   2. the hand-written texts (src/text/*.json, as built into the sheet): every metric amount becomes imperial, none
//      is left over, and amounts that aren't on the 1.5 m grid are listed (they can't come back as whole 5 ft steps);
//   3. every sheet, every tab, in imperial: no metric amount left on the page; back in metric: no feet or pounds left.
// Run: node tools/test/polish/units-roundtrip.js (after node tools/build.js), or bash tools/test/polish.sh.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet } = require('../lib');
const ROOT = path.join(__dirname, '..', '..', '..'), FIX = path.join(__dirname, '..', 'fixtures');

// ── the values D&D Beyond sends, from every raw fixture and the item list ──
const feet = new Map(), pounds = new Map();   // value → where it was seen (first place)
const seen = (m, v, where) => { v = +v; if (Number.isFinite(v) && v > 0 && !m.has(v)) m.set(v, where); };
function walk(v, p, file) {
  if (Array.isArray(v)) return v.forEach((x, i) => walk(x, p + '.' + i, file));
  if (!v || typeof v !== 'object') return;
  for (const [k, x] of Object.entries(v)) {
    if (/^(range|longRange|rangeValue|aoeValue|walk|fly|swim|climb|burrow|distance|aoeSize)$/i.test(k) && typeof x === 'number') seen(feet, x, file + ' ' + p + '.' + k);
    if ((/^(weight|capacityWeight)$/.test(k) || (k === 'w' && /items/.test(file))) && typeof x === 'number') seen(pounds, x, file + ' ' + p + '.' + k);
    walk(x, p + '.' + k, file);
  }
}
for (const f of ['ddb/900000001.json', 'ddb/900000002.json', 'ddb/900000003.json', 'raw/sage-trio.json', 'raw/thistledown.json'])
  walk(JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8')), '', f);
const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'items.json'), 'utf8'));
walk(items, '', 'data/items.json');
// a few values from the rules that a sheet shows often (speeds, ranges, areas, the Bag of Holding's 500 lb)
[5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 80, 90, 100, 120, 150, 300, 320, 400, 500, 600, 1000, 5280].forEach(v => seen(feet, v, 'rules'));
[0.25, 0.5, 1, 2, 3, 5, 10, 13, 20, 50, 65, 100, 500].forEach(v => seen(pounds, v, 'rules'));

// ── D&D Beyond's own texts (descriptions, snippets, the item list's rules text): every imperial amount in them ──
const ddbTexts = new Map();
function texts2(v, file) { if (typeof v === 'string') { if (/\d[\d,.]*\s?-?(?:ft\b|feet|foot|miles?\b|pounds?\b|lbs?\b|inch)/i.test(v)) for (const m of v.matchAll(/[^.]{0,40}\d[\d,.]*\s?-?(?:ft\b\.?|feet|foot|miles?\b|pounds?\b|lbs?\b\.?|inch(?:es)?)[^.]{0,20}[^.\s]*/gi)) if (!ddbTexts.has(m[0].trim())) ddbTexts.set(m[0].trim(), file); }
  else if (Array.isArray(v)) v.forEach(x => texts2(x, file)); else if (v && typeof v === 'object') Object.values(v).forEach(x => texts2(x, file)); }
for (const f of ['ddb/900000001.json', 'ddb/900000002.json', 'ddb/900000003.json', 'raw/sage-trio.json', 'raw/thistledown.json']) texts2(JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8')), f);
texts2(items, 'data/items.json');
// ── the hand-written texts: every metric phrase in src/text/*.json ──
const texts = [];
for (const f of fs.readdirSync(path.join(ROOT, 'src', 'text')).filter(f => f.endsWith('.json') && !f.endsWith('.labels.json'))) {
  const w = (v, p) => { if (typeof v === 'string') { if (/\d\s?(m|km|kg|metres?|kilograms?)\b/.test(v)) texts.push([f + ' ' + p, v]); } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => w(x, p ? p + '.' + k : k)); };
  w(JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'text', f), 'utf8')), '');
}

const SHEETS = ['tester2', 'wick.html', 'henry.html', 'trial-brute', 'trial-mage', 'rogue-fighter', 'sorc-warlock-bard', 'cleric-wizard', 'druid-sorc',
  'warlock-high', 'legacy-2014', 'wild-sorc', 'soulknife', 'bard-lore', 'paladin-barb', 'wild-barb'];
const METRIC_LEFT = /\b\d+(?:[.,]\d+)?\s?(?:m|km|kg|metres?|kilometres?|kilograms?)\b(?![²³'’])/;
const IMPERIAL_LEFT = /\b\d+(?:[.,]\d+)?\s?(?:ft|feet|lb|lbs|miles?)\b|\b\d+-foot\b/;

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390);
  // 1. numbers
  const r1 = await p.evaluate(([ft, lb]) => {
    const badFt = [], badLb = [];
    for (const [v, w] of ft) { const back = mToFt(ftToM(v)); if (back !== v) badFt.push(v + ' ft → ' + ftToM(v) + ' m → ' + back + ' ft (' + w + ')'); }
    for (const [v, w] of lb) { const kg = lbToKg(v), back = kgToLb(kg), step = kg < 10 ? 0.5 : 1;
      if (Math.abs(back - v) > step / 2 + 1e-9) badLb.push(v + ' lb → ' + kg + ' kg → ' + back + ' lb (' + w + ')'); }
    return { badFt, badLb };
  }, [[...feet], [...pounds]]);
  check(feet.size + ' distances: feet → metres → feet gives D&D Beyond\'s number back', !r1.badFt.length, r1.badFt.slice(0, 10));
  check(pounds.size + ' weights: pounds → kilograms → pounds gives D&D Beyond\'s number back (to the ½ lb or 1 lb the sheet shows)', !r1.badLb.length, r1.badLb.length + ' weights');
  r1.badLb.slice(0, 15).forEach(l => console.log('   ' + l));
  // 2. hand-written texts (the {{…}} placeholders are left out: they're filled by the engine)
  const r2 = await p.evaluate(list => {
    const left = [], offGrid = [];
    for (const [where, s] of list) {
      const plain = s.replace(/\{\{[^}]*\}\}/g, '…'), out = unitText(plain);
      const m = out.match(/.{0,25}\b\d+(?:[.,]\d+)?\s?(?:m|km|kg|metres?|kilometres?|kilograms?)\b(?![²³'’]).{0,15}/);
      if (m) left.push(where + ': "' + m[0] + '"');
      for (const x of plain.matchAll(/(\d+(?:[.,]\d+)?)\s?(?:m|metres?)\b(?![²³'’])/g)) { const v = +x[1].replace(',', '.'); if (Math.abs(v / 1.5 - Math.round(v / 1.5)) > 1e-9) offGrid.push(where + ': ' + v + ' m → ' + mToFt(v) + ' ft'); }
    }
    return { left, offGrid };
  }, texts);
  check(texts.length + ' hand-written texts with metric amounts: none left metric after the imperial pass', !r2.left.length, r2.left.slice(0, 10));
  console.log('   metric amounts off the 1.5 m grid (they show as feet that aren\'t 5 ft steps): ' + (r2.offGrid.length ? '\n     ' + r2.offGrid.slice(0, 20).join('\n     ') : 'none'));
  // 2b. D&D Beyond's texts through ftText (the sheet's metric pass on traits, items, actions and spells) and back
  const r2b = await p.evaluate(list => {
    const left = {}, wrong = [];
    for (const [s, where] of list) {
      const plain = s.replace(/<[^>]*>/g, ''), metric = ftText(plain);
      const imp = metric.match(/\d[\d,.]*\s?-?(?:ft\b|feet|foot|miles?\b|pounds?\b|lbs?\b|inch(?:es)?)/i);
      if (imp) { const k = imp[0].replace(/[\d,.]+/g, '#').toLowerCase(); (left[k] = left[k] || []).push('"' + plain.slice(0, 70) + '" (' + where + ')'); continue; }
      // the numbers of feet in the original, against the feet the imperial pass makes of the metric text
      const ft = [...plain.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?-?(?:ft\b|feet|foot)/gi)].map(x => +x[1].replace(/,/g, ''));
      const back = [...unitText(metric).matchAll(/(\d+(?:\.\d+)?)\s?-?(?:ft\b|feet|foot)/g)].map(x => +x[1]);
      if (JSON.stringify(ft) !== JSON.stringify(back)) wrong.push(JSON.stringify(plain) + " → " + JSON.stringify(metric) + ' → feet ' + JSON.stringify(back) + ' (' + where + ')');
    }
    return { left, wrong };
  }, [...ddbTexts]);
  const leftKinds = Object.entries(r2b.left);
  check(ddbTexts.size + ' D&D Beyond text snippets with imperial amounts: all become metric on a metric sheet', !leftKinds.length, leftKinds.map(([k, l]) => k + ' ×' + l.length));
  leftKinds.forEach(([k, l]) => console.log('   left imperial: ' + k + ' ×' + l.length + ', e.g. ' + l.slice(0, 2).join('; ')));
  check('…and back to imperial, the same number of feet as D&D Beyond wrote', !r2b.wrong.length, r2b.wrong.length + ' snippets');
  r2b.wrong.slice(0, 10).forEach(l => console.log('   ' + l));
  check('…the page has no errors', !p.errs.length, p.errs.slice(0, 3));
  await p.close2();

  // 3. every sheet, every tab, both ways
  for (const s of SHEETS) {
    const pg = await openSheet(browser, s, 390);
    const sweep = re => pg.evaluate(async src => {
      const rx = new RegExp(src), hits = [];
      for (const [t] of (typeof TABS !== 'undefined' ? TABS : PACK.tabs)) { showTab(t); await new Promise(r => setTimeout(r, 80));
        const walker = document.createTreeWalker(document.querySelector('#app') || document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('textarea,input,[contenteditable],.nounits,code,script,style') ? 2 : 1 });
        for (let n = walker.nextNode(); n; n = walker.nextNode()) { const m = n.data.match(rx); if (m && n.parentElement.offsetParent !== null) hits.push(t + ': "' + n.data.trim().slice(0, 70) + '"'); }
        for (const el of document.querySelectorAll('#app [aria-label], #app [title]')) for (const a of ['aria-label', 'title']) { const v = el.getAttribute(a); if (v && rx.test(v)) hits.push(t + ' (' + a + '): "' + v.slice(0, 70) + '"'); }
      }
      return [...new Set(hits)];
    }, re.source);
    await pg.evaluate(() => setUnits('imperial')); await pg.waitForTimeout(250);
    const leftM = await sweep(METRIC_LEFT);
    await pg.evaluate(() => setUnits('metric')); await pg.waitForTimeout(250);
    const leftI = await sweep(IMPERIAL_LEFT);
    check(s + ': imperial on every tab, no metric amount left', !leftM.length, leftM.slice(0, 6));
    check(s + ': back to metric, no feet or pounds left', !leftI.length, leftI.slice(0, 6));
    check(s + ': no page errors', !pg.errs.length, pg.errs.slice(0, 3));
    await pg.close2();
  }
});
