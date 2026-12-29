// ── §3b Units: imperial (the default) or metric ─────────────────────────────────────────────────────────────
// The sheet is written in metres and kilograms (D&D Beyond's feet become metres at 1.5 m per 5 ft and pounds
// kilograms at 0.45: ftToM and lbToKg, §1, the one place for both; the hand-written gear, rules and glossary texts are metric too),
// and shown in feet and pounds unless the player picks metric (Menno, 31 Oct; imperial the default since 18 Dec, #969):
//   • for their account: users.units (home page → Account), the default on every sheet they open;
//   • for one character: characters.units (☰ → Customise → Units, the owner only), which wins over the account's.
//     Copies and try-out sheets have no record: there it's this device's choice (ui.unitsPick; the older ui.units is
//     dropped on load, #969: every sheet's own choice was cleared when imperial became the default).
// A shared sheet you open (VIEW) uses your own account's choice, not the owner's.
// How: the page keeps building metric HTML, and unitPass() turns every metric amount it finds in the page's text
// (and aria-label, title, aria-valuetext) into feet, pounds or miles before it's seen: a MutationObserver runs it on everything drawn
// later (drawers, the dock, tooltips). Text that already says ft/lb is left alone, so a second pass changes
// nothing. Bare numbers whose unit sits in another element (the Speed tile's "9" + "m", the carrying "34") carry
// data-u="m" / data-u="kg" on the number and data-uu on the unit, so they turn too. Switching back to metric
// redraws the page (render()), since the metric text is what the page is built from.
// Typed-in places (inputs, textareas, the notes editor) and the names and notes people wrote (UNIT_NAMES) are never touched.
// Conversions, as the rules books do it: 1.5 m = 5 ft, 0.45 kg = 1 lb (M_PER_5FT, KG_PER_LB, §1), 1.5 km = 1 mile,
// 2.5 cm = 1 inch (the cm come only from D&D Beyond's inches, ftText §8b; #129).
// Defines: unitsAccount, unitsOwn, unitsOf, IMP, unitText, escName, unitPass, unitWatch (started by §99), setUnits, unitsRow (the ☰ menu row, §18).
const UNIT_OK = u => u === 'metric' || u === 'imperial';
// the account's choice (the signed-in player's own record): metric only when it says so; empty, signed out or a
// try-out sheet is imperial (#969)
const unitsAccount = () => { try { const r = window.SHEET.pb && window.SHEET.pb.authStore.record; return r && r.units === 'metric' ? 'metric' : 'imperial'; } catch (_) { return 'imperial'; } };
// (#969: a device's choice from before imperial became the default is dropped once)
if ('units' in ui) { delete ui.units; ls.set(UI_KEY, ui); }
// this character's own choice ('' = none, the account's applies)
const unitsOwn = () => { if (VIEW) return ''; const c = window.SHEET.character;
  if (window.SHEET.setUnits) return c && UNIT_OK(c.units) ? c.units : '';
  return UNIT_OK(ui.unitsPick) ? ui.unitsPick : ''; };
const unitsOf = () => unitsOwn() || unitsAccount();
const IMP = () => unitsOf() === 'imperial';
// a number, without ".0" and with at most one decimal
const unum = n => String(Math.round(n * 10) / 10);
const mToFt = m => Math.round(m / M_PER_5FT * 5);                       // 1.5 m → 5 ft, 9 m → 30 ft
const kgToLb = kg => kg < 10 ? Math.round(kg / KG_PER_LB * 2) / 2 : Math.round(kg / KG_PER_LB);   // 0.2 kg → 0.5 lb, 103.5 kg → 230 lb
const kmToMi = km => Math.round(km / 1.5 * 2) / 2;                // 1.5 km → 1 mile
const cmToIn = cm => Math.round(cm / 2.5 * 2) / 2;                 // 7.5 cm → 3 inches
const NUM = '(\\d+(?:[.,]\\d+)?)';
const UNIT_RX = [
  // a dice amount of feet ("1d3 feet", an Ioun stone's orbit) is "1d3 × 30 cm" in metric (ftText §8b): back to feet whole
  [/\b(\d+d\d+) × 30 cm\b/g, (_, d) => d + ' feet'],
  // ranges: "6/18 m" → "20/60 ft"
  [new RegExp(NUM + '\\/' + NUM + '\\s?m\\b(?![²³])', 'g'), (_, a, b) => mToFt(+a.replace(',', '.')) + '/' + mToFt(+b.replace(',', '.')) + ' ft'],
  [new RegExp(NUM + '(\\s|-)?(?:metres?|meters?)\\b', 'g'), (_, a, sp) => mToFt(+a.replace(',', '.')) + (sp === '-' ? '-foot' : ' feet')],
  [new RegExp(NUM + '(\\s|-)?(?:kilometres?|km)\\b', 'g'), (_, a) => { const n = kmToMi(+a.replace(',', '.')); return unum(n) + (n === 1 ? ' mile' : ' miles'); }],
  [new RegExp(NUM + '(\\s|-)?(?:kilograms?|kg)\\b', 'g'), (_, a) => unum(kgToLb(+a.replace(',', '.'))) + ' lb'],
  [new RegExp(NUM + '(\\s|-)?(?:centimetres?|cm)\\b', 'g'), (_, a) => { const n = cmToIn(+a.replace(',', '.')); return unum(n) + (n === 1 ? ' inch' : ' inches'); }],
  [new RegExp(NUM + '(\\s|-)?m\\b(?![²³\'’])', 'g'), (_, a, sp) => mToFt(+a.replace(',', '.')) + (sp === '-' ? '-ft' : ' ft')],
  [/\bevery metre\b/g, () => 'every foot'], [/\bper metre\b/g, () => 'per foot'],
];
// one piece of text, metric → imperial (unchanged when there's nothing metric in it)
function unitText(s){ let t = String(s); for (const [rx, f] of UNIT_RX) t = t.replace(rx, f); return t; }
// Parts of the page that hold only what a player or DM wrote (names, notes, handouts), never the app's own amounts: a
// name that ends in "7m" isn't 7 metres (#1131). A name inside one of the app's sentences goes through escName().
const UNIT_NAMES = '.namebtn .nm,.viewbar b,.syncnudge b,.sfxbox,.ntext,.nmeta,.turnstrip,.srwho,.srtname,.srkick,.srmark,.srtags,#srpanel .cardhead,.homodal,.viewnote,.chtitle,.chwho,.chdone,.petname,.combo.my h3';
// tags whose text is typed by the player or isn't shown
const UNIT_SKIP = 'script,style,textarea,input,select,option,[contenteditable],[contenteditable] *,.nounits,.nounits *,code,' + UNIT_NAMES.split(',').map(s => s + ',' + s + ' *').join(',');
const escName = s => '<span class="nounits">' + esc(s) + '</span>';
// Converts everything metric under root (default: the whole page). Only in imperial; no-op in metric.
function unitPass(root){
  if (!IMP()) return;
  root = root || document.body; if (!root) return;
  const els = root.nodeType === 1 ? [root, ...root.querySelectorAll('[data-u],[data-uu],[aria-label],[title],[aria-valuetext]')] : [];
  for (const el of els) {
    if (el.matches && el.matches(UNIT_SKIP)) continue;
    const u = el.getAttribute('data-u');
    if (u && !el.hasAttribute('data-u-done')) { const v = parseFloat(String(el.textContent).replace(',', '.'));
      if (!isNaN(v)) { el.textContent = unum(u === 'kg' ? kgToLb(v) : mToFt(v)); el.setAttribute('data-u-done', ''); } }
    const uu = el.getAttribute('data-uu'); if (uu && el.textContent !== (uu === 'kg' ? 'lb' : 'ft')) el.textContent = uu === 'kg' ? 'lb' : 'ft';
    for (const a of ['aria-label', 'title', 'aria-valuetext']) { const v = el.getAttribute(a); if (v) { const t = unitText(v); if (t !== v) el.setAttribute(a, t); } }
  }
  // the text first, then the skip list: closest() with that many selectors on every text node was half of a full redraw (#1200)
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const todo = []; for (let n = root.nodeType === 3 ? root : walk.nextNode(); n; n = walk.nextNode()) if (/\d|metre/.test(n.data)) todo.push(n);
  for (const n of todo) { const t = unitText(n.data); if (t !== n.data && !(n.parentElement && n.parentElement.closest(UNIT_SKIP))) n.data = t; }
}
// everything drawn later (repaints, drawers, the dock, tooltips) gets the same pass; changing a text node fires the
// observer again, but the converted text has nothing metric left, so it stops there
let unitObs = null;
// (only while feet are in use: in metric it would make a record of every change on the page for nothing, #89;
// setUnits starts it on a switch)
function unitWatch(){
  if (unitObs || !IMP() || typeof MutationObserver === 'undefined') return;
  // (each element once per batch, the dice and effect overlays left out: obsRoots, §16; #315)
  unitObs = new MutationObserver(list => { if (!IMP()) return; obsRoots(list, true).forEach(e => unitPass(e)); });
  unitObs.observe(document.body, { childList: true, subtree: true, characterData: true });
}
// Sets this character's units ('metric', 'imperial', or '' for the account's default) and redraws the page.
async function setUnits(u){
  if (VIEW) return;
  u = UNIT_OK(u) ? u : '';
  if (window.SHEET.setUnits) { try { await window.SHEET.setUnits(u); } catch (_) { setMsg('{{menu.units.couldNotSave}}'); return; } }
  else { ui.unitsPick = u; saveUi(); }
  render(); unitWatch(); unitPass();
  if (typeof menuOpen !== 'undefined' && menuOpen) paintMenu();
}
// The ☰ menu row (§18, last under Customise): folds open like Theme and Dice rolling; closed it says what's in use and
// where it comes from, open it has Imperial and Metric (imperial first, #969) for this character, overriding the account's default. Read-only
// sheets have no row (they follow your account).
function unitsRow(open, chev){
  if (VIEW) return '';
  const own = unitsOwn(), cur = unitsOf(), acct = unitsAccount(), hasAcct = !!(window.SHEET.pb && window.SHEET.setUnits);
  const b = (u, t) => '<button type="button" data-act="units" data-u="'+u+'" aria-pressed="'+(cur === u)+'">'+t+'</button>';
  const sub = (cur === 'imperial' ? '{{menu.units.imperial}}' : '{{menu.units.metric}}') + ', ' + (!hasAcct ? '{{menu.units.onThisDevice}}' : own ? '{{menu.units.thisCharacter}}' : '{{menu.units.fromAccount}}');
  const note = !hasAcct ? '{{menu.units.thisDevice}}' : '{{menu.units.overrides}}' + (own ? ' <button type="button" class="linkbtn" data-act="units" data-u="">{{menu.units.useAccount}}</button>'
    : ' ' + (acct === 'imperial' ? '{{menu.units.accountIsImperial}}' : '{{menu.units.accountIsMetric}}'));
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="units" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">📏</span>'
    + '<span class="dst"><b>{{menu.units.title}}</b><span>'+sub+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub unitspick"><div class="skinmode" role="group" aria-label="{{attr:menu.units.title}}">'+b('imperial', '{{menu.units.imperial}}')+b('metric', '{{menu.units.metric}}')+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">'+note+'</p></div>' : '');
}
