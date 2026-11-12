// ── §98 Which settings players pick (anonymous) ─────────────────────────────────────────────────────────────
// Why: to choose better defaults later (tabs top or bottom, the order of a tab's cards, how dice roll), Menno wants to
// know what players actually pick (8 Nov 2026). What: at most once a week per device, a sheet in the web app sends one
// Umami event "settings" to stats.dungeontracker.com (our own server; web/stats.js has the page views) with this
// device's display choices, each from a fixed list or a number: look and light/dark, dice rolling mode (auto, throw,
// own dice), the 3D dice set (built-in name or just "custom"), sounds on/off,
// "ask about advantage", units, the others' dice, Quick roll's sort, Grow's look-ahead, and per tab whether the
// cards were reordered and which card is on top (the app's own card titles). Never a name, a character, a link, notes
// or anything typed. The address sent is "/sheet" (never the sheet's link), like the page views.
// Only where Umami runs (the web app on dungeontracker.com: not the claude.ai sheets, staging or tests) and never when
// this browser switched visit counting off (Privacy & terms → "Count my visits", localStorage "umami.disabled").
// Kept in localStorage "dt-prefstats-at" (the last send time), per device, not per character.
const PREFSTATS_KEY = 'dt-prefstats-at', PREFSTATS_EVERY = 7 * 864e5;
// The snapshot: short keys, values from fixed lists (unknown values become "other"), at most ~40 entries.
function prefSnapshot(){
  const pick = (v, ok) => ok.includes(v) ? v : (v == null || v === '' ? 'default' : 'other');
  const out = {
    look: window.Skin ? pick(window.Skin.skin(), window.Skin.list.map(x => x[0])) : 'default',
    mode: window.Skin ? pick(window.Skin.mode(), ['light', 'dark', 'auto']) : 'default',
    rolling: pick(ui.rolling, ['auto', 'throw', 'own']),
    sounds: typeof sndPrefs === 'function' && sndPrefs().on ? 'on' : 'off',
    askAdv: ui.askAdv ? 'on' : 'off',
    units: typeof IMP === 'function' ? (IMP() ? 'imperial' : 'metric') : 'default',   // §03b: the account's or this sheet's choice
    othersDice: ui.othersDice === false ? 'off' : 'on',
    qrSort: pick(ui.qrSort, ['sheet', 'high', 'low']),
    growN: pick(String(ui.growN || ''), ['3', '4', '5']),
    tabs: ui.tabBar === 'bottom' ? 'bottom' : 'top',
    // the 3D dice (Menno, 8 Nov): the built-in set's key (fixed names), "custom" for one the player made (its name
    // is theirs, so never sent), whether it was picked or still the random first one, and how many sets they made
    diceSet: typeof DICE_SETS === 'object' && DICE_SETS[ui.dice] ? (DICE_SETS[ui.dice].custom ? 'custom' : String(ui.dice).slice(0, 40)) : 'default',
    dicePicked: ui.diceAuto ? 'no' : 'yes',
    diceMade: typeof DICE_SETS === 'object' ? Math.min(20, Object.keys(DICE_SETS).filter(k => DICE_SETS[k].custom).length) : 0
  };
  // per tab: reordered or not, and which card is now on top, as a fixed key of the app's own (#84): the card's
  // data-src or id, else its emoji. Never its title: on Traits that holds the species or background name, which can be
  // homebrew text from D&D Beyond (the Privacy page: nothing about you or your characters is sent).
  const so = ui.secOrder && typeof ui.secOrder === 'object' ? ui.secOrder : {};
  (typeof TABS !== 'undefined' ? TABS : []).forEach(([k]) => { const o = so[k];
    out['order_' + k] = Array.isArray(o) && o.length ? 'custom' : 'default';
    if (Array.isArray(o) && o.length && typeof o[0] === 'string') out['top_' + k] = topCardKey(k, o[0]); });
  return out;
}
// A fixed, app-made key for the card titled `title` on tab `tab` (see above): 'other' when it isn't on the page.
function topCardKey(tab, title){
  try {
    const panel = document.querySelector('main .panel[data-panel="' + tab + '"]');
    const b = panel && typeof secBlocks === 'function' ? secBlocks(panel).find(x => x.t === title) : null;
    const card = b && (b.els[0].matches('section.card') ? b.els[0] : b.els[0].querySelector('section.card'));
    if (!card) return 'other';
    // Traits cards: data-src is "species", "feats", "background" or, for each class, the D&D Beyond class name
    // (homebrew text possible, independent review 12 Nov): any class card is sent as just "class"
    if (card.classList.contains('trsec')) return ['species', 'feats', 'background'].includes(card.dataset.src) ? card.dataset.src : 'class';
    const emo = card.querySelector('h2 .emo, .cardhead .emo');
    const key = card.id || (emo ? emo.textContent.trim() : '');
    return /^[a-z][a-z0-9_-]{0,39}$/.test(key) || (emo && key === emo.textContent.trim() && key.length <= 8) ? key : 'other';
  } catch (_) { return 'other'; }
}
// Send it if a week has passed (and remember when). Called once, a while after the sheet opened (§99).
function sendPrefStats(){
  try {
    if (!window.umami || typeof window.umami.track !== 'function' || VIEW) return;
    if (localStorage.getItem('umami.disabled') === '1') return;
    const last = +localStorage.getItem(PREFSTATS_KEY) || 0; if (Date.now() - last < PREFSTATS_EVERY) return;
    const data = prefSnapshot();
    window.umami.track(p => Object.assign({}, p, { url: '/sheet', title: '/sheet', referrer: '', name: 'settings', data }));
    localStorage.setItem(PREFSTATS_KEY, String(Date.now()));
  } catch (_) {}
}
