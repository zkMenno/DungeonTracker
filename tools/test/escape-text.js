// Sheet text can't become markup (job #62, security audit Nov 2026 "Needs validation"). Every piece of text a player or
// D&D Beyond (homebrew) controls must reach the page as text: the engine builds a lot of HTML by joining strings, and a
// name with a quote in it could otherwise close an attribute and add its own (style=, on…=), or a "<" open an element.
// The server refuses tag-like text and the CSP blocks inline scripts, so this is defence in depth, tested at its worst:
// eight fixture sheets (many classes, so their panels, trackers and combos show), each poisoned two ways (below) with a
// payload of quotes, "<", an on…= and a style=, as the stored sheet, without compact()'s clean-up; plus an item the
// player added on this device, named with the payload. Then every tab is shown and many buttons tapped. Every HTML
// string the page writes (innerHTML, outerHTML, insertAdjacentHTML) is parsed as it is written and checked, and a
// MutationObserver checks what lands on the page. Pass: no element or attribute the payload made, no HTML that came
// out cut short (an unclosed quote eating the rest of the page), the payload shown as text and
// not escaped twice ("&amp;amp;"), no page errors.
// ESC_ONLY=<fixture>[,…] runs only those sheets.
// Run: node tools/test/escape-text.js (after node tools/build.js), or via bash tools/test.sh sheets.
const { check, withBrowser, openSheet, fixtureSheet } = require('./lib');

// the payload: closes a double- or single-quoted attribute, adds an event handler and a style, opens a tag, and closes
// what it opened (an attribute left open swallows the rest of the page instead, which the cut-short check below catches)
const EVIL = ` Q"' data-pwn="1" onmouseover="__pwn()" style="--pwn:1" x='<i data-pwn>i</i>&amp;' "`;
// Two ways to poison a sheet (each sheet gets both):
//   all    every string except dates, links, dice and codes ("dexterity-saving-throws", "proficiency"). Class names
//          and casting times stop matching, so class panels and combos go missing, but every displayed field is hit.
//   names  only names and texts (spell, item, feature, species, background, feat names, descriptions, labels), with
//          class names kept, so the class modules, trackers and combos still switch on and show them.
const KEEP_KEY = /^(syncedAt|url|avatar|dice|damage|v)$/, KEEP_VAL = /^([a-z0-9-]*|[\d.+\-d ]*)$/, NAMES = /^(name|text|label|sub|feat|hair|base|rarity|notes|snippet)$/;
const poison = (o, mode, path = '') => { if (!o || typeof o !== 'object') return;
  for (const k of Object.keys(o)) { const v = o[k], key = Array.isArray(o) ? '' : k;
    if (typeof v !== 'string') { poison(v, mode, path + '.' + key); continue; }
    if (KEEP_KEY.test(key) || KEEP_VAL.test(v)) continue;
    if (mode === 'names' && (!NAMES.test(key) || (key === 'name' && /^\.classes\.$/.test(path)))) continue;
    o[k] = v + EVIL; } };

// In the page, before the engine runs: a recorder of injected elements and attributes, and __pwn().
const RECORDER = () => {
  window.__pwned = 0; window.__pwn = () => { window.__pwned++; }; window.__hits = [];
  try { localStorage.setItem('dt-tips', '1'); } catch (_) {}
  const bad = el => el.nodeType === 1 && (el.hasAttribute('data-pwn') || el.hasAttribute('onmouseover') || /--pwn/.test(el.getAttribute('style') || '')
    || [...el.attributes].some(a => /["']/.test(a.name)));
  // where: the nearest two boxes with an id or class, so a failure points at the panel that built it
  const where = el => { const out = []; for (let e = el.parentElement; e && out.length < 2; e = e.parentElement) if (e.id || e.className) out.push(e.id ? '#' + e.id : '.' + String(e.className).split(' ')[0]); return out.join(' < '); };
  const note = el => { const h = el.outerHTML.slice(0, 120) + '  in ' + where(el); if (window.__hits.length < 30 && !window.__hits.includes(h)) window.__hits.push(h); };
  const scan = n => { if (n.nodeType !== 1) return; if (bad(n)) note(n); n.querySelectorAll('*').forEach(e => { if (bad(e)) note(e); }); };
  // every HTML string the page writes, checked as it is written (a panel built off the page and rewritten before an
  // observer runs would otherwise slip by): parsed in an inert <template>, scanned the same way
  const tpl = document.createElement('template'), setHtml = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML').set;
  const check = (html, who) => { try { const s = String(html); setHtml.call(tpl, s);
    // cut short: far fewer elements came out than tags went in (an open quote ate the rest of the page)
    const tags = (s.match(/<[a-zA-Z]/g) || []).length, els = tpl.content.querySelectorAll('*').length;
    if (tags > 20 && els < tags * 0.9) { const h = 'cut short: ' + tags + ' tags written, ' + els + ' elements made  via ' + who; if (window.__hits.length < 30) window.__hits.push(h); }
    tpl.content.querySelectorAll('*').forEach(e => { if (bad(e)) { const h = e.outerHTML.slice(0, 120) + '  via ' + who; if (window.__hits.length < 30 && !window.__hits.includes(h)) window.__hits.push(h); } }); } catch (_) {} };
  const wrap = (proto, prop) => { const d = Object.getOwnPropertyDescriptor(proto, prop); if (!d || !d.set) return;
    Object.defineProperty(proto, prop, Object.assign({}, d, { set(v) { check(v, prop + ' of ' + (this.id ? '#' + this.id : '.' + String(this.className || this.nodeName).split(' ')[0])); return d.set.call(this, v); } })); };
  wrap(Element.prototype, 'innerHTML'); wrap(Element.prototype, 'outerHTML'); wrap(ShadowRoot.prototype, 'innerHTML');
  const iah = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function (pos, html) { check(html, 'insertAdjacentHTML'); return iah.call(this, pos, html); };
  new MutationObserver(ms => ms.forEach(m => m.type === 'attributes' ? scan(m.target) : m.addedNodes.forEach(scan)))
    .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-pwn', 'onmouseover', 'style'] });
};

// Walks the sheet: every tab, then up to max buttons with a data-act (each tap followed by Escape and a short pause),
// skipping the ones that leave the page or wipe it. Returns how many were tapped.
const walk = (page, max) => page.evaluate(async max => {
  const pause = ms => new Promise(r => setTimeout(r, ms)), esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const tabs = typeof PACK === 'object' ? PACK.tabs.map(t => t[0]) : [];
  let n = 0, added = false, twice = '';
  for (const t of tabs) {
    try { showTab(t); } catch (_) {} await pause(60);
    if (/Pwn pack/.test(document.body.innerText)) added = true;
    // escaped twice: the payload's own "&amp;" shown as "&amp;amp;", or a quote or "<" shown as its entity
    const dbl = document.body.innerText.match(/.{0,40}(&amp;amp;|&quot;|&#39;|&lt;i).{0,20}/); if (dbl && !twice) twice = t + ': ' + dbl[0];
    document.querySelectorAll('details:not([open])').forEach(d => { d.open = true; });
    const btns = [...document.querySelectorAll('#app [data-act], #app button')].filter(b => b.offsetParent && !/reset|wipe|delete|signout|logout|leave|reload|unlink|sync/i.test((b.dataset.act || '') + ' ' + (b.className || '')));
    for (const b of btns.slice(0, max)) {
      try { b.click(); n++; } catch (_) {}
      await pause(30); esc(); await pause(20);
      document.querySelectorAll('dialog[open]').forEach(d => { try { d.close(); } catch (_) {} });
      try { showTab(t); } catch (_) {}
    }
  }
  return { n, added, twice };
}, max);

withBrowser(async browser => {
  const names = process.env.ESC_ONLY ? process.env.ESC_ONLY.split(',') : ['sorc-warlock-bard', 'rogue-fighter', 'paladin-barb', 'bard-lore', 'cleric-wizard', 'soulknife', 'wild-barb', 'druid-sorc'];
  for (const [name, mode] of names.flatMap(n => [[n, 'names'], [n, 'all']])) {
    const f = fixtureSheet(name, d => poison(d, mode), 'escape-' + mode + '-' + name);
    const p = await openSheet(browser, f, 390, 'dark');
    await p.context().addInitScript(RECORDER);
    await p.reload(); await p.waitForTimeout(900);
    // a player's own text: an item added on this device (S.addm, §2), named and described with the payload; kept
    // across the reload as on a real phone, so it comes back through the engine's own loading
    await p.evaluate(evil => { S.addm = Object.assign({}, S.addm, { 'add-pwn00000001': { inv: { name: 'Pwn pack' + evil, text: 'Pwn text' + evil, qty: 1, filter: 'Other Gear', weight: 1 }, had: 0, at: 0, t: Date.now() } }); save(); }, EVIL);
    await p.reload(); await p.waitForTimeout(900);
    const w = await walk(p, mode === 'all' ? 15 : 40);
    const r = await p.evaluate(() => ({ hits: window.__hits, pwned: window.__pwned, shown: /Q"/.test(document.body.innerText) }));
    check(name + ' (' + mode + '): sheet and player text with quotes, "<", on…= and style= stays text (' + w.n + ' taps), shown as written once, no page errors',
      !r.hits.length && !r.pwned && r.shown && w.added && !w.twice && !p.errs.length, { hits: r.hits, pwned: r.pwned, shown: r.shown, added: w.added, twice: w.twice, errs: p.errs.slice(0, 3) });
    await p.close2();
  }
});
