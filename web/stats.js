// Visit statistics (every page; src/head.html loads it after Umami's pulse.js from stats.dungeontracker.com, our own
// server). Umami runs with automatic tracking off, so nothing goes out until this file says what to send: one page
// view per load, with only the KIND of page as its address and title ("/", "/sheet", "/dm.html"…). A sheet's link
// (/username/D&D Beyond id), its title (the character's name), query strings and #fragments (an admin invite token)
// never leave the browser. The referrer is cut to the other site's origin, and dropped for our own pages.
// Umami itself only counts on dungeontracker.com (data-domains in src/head.html), so staging and tests send nothing,
// and it sends nothing at all when localStorage "umami.disabled" is set: the switch on Privacy & terms (#statson)
// sets or removes that. No cookies.
(() => {
  const p = location.pathname;
  const page = p === '/' || p === '/index.html' ? '/'
    : /^\/(legal|help|dm|try|admin|404)\.html$/.test(p) ? p
    : /^\/(?:[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]\/)?\d{4,12}\/?$/.test(p) || p === '/sheet.html' ? '/sheet'
    : '/other';
  let ref = '';
  try { const r = document.referrer ? new URL(document.referrer) : null; if (r && r.origin !== location.origin) ref = r.origin; } catch (_) {}
  const send = () => { try { if (window.umami && typeof window.umami.track === 'function') window.umami.track(props => Object.assign({}, props, { url: page, title: page, referrer: ref })); } catch (_) {} };
  // pulse.js is deferred before this file, so it has normally run; if it's slow or blocked, try once more on load
  if (window.umami) send(); else addEventListener('load', send, { once: true });

  // ── The switch on Privacy & terms ──────────────────────────────────────────────────────────────────────────
  const box = document.getElementById('statson'), note = document.getElementById('statsnote');
  if (!box) return;
  const off = () => { try { return localStorage.getItem('umami.disabled') === '1'; } catch (_) { return false; } };
  box.checked = !off();
  box.addEventListener('change', () => {
    try { if (box.checked) localStorage.removeItem('umami.disabled'); else localStorage.setItem('umami.disabled', '1'); } catch (_) {}
    if (note) note.textContent = box.checked ? '{{plain:legal.cookies.statsOn}}' : '{{plain:legal.cookies.statsOff}}';
  });
})();
