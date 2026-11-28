// Script errors on this device, reported to our server log (#459, break-it B finding 3, 28 Nov 2026): before this a
// player's sheet could stop with errors in the browser console and nobody would ever know. Loaded first in the <head>
// of every page (src/head.html), as a plain script, so it hears errors from the page's own scripts as they start.
// What goes out, and nothing more (the Privacy page says so, legal.json stored.errors*; the server scrubs it again
// and adds only the browser's name and version, server/client_errors.go):
//   m  the error's text, at most 300 characters, with email addresses, web addresses, paths, quoted text (a name a
//      browser couldn't read) and runs of 4+ digits taken out
//   k  the KIND of page ("/sheet", "/dm.html"…), never its address: a sheet's link holds a username and an id
//   w  where in OUR scripts: the file's name and line ("sheet-boot.js:212:9")
// Skipped: errors from other sites' scripts and browser extensions ("Script error." and files not on this site),
// pictures that failed to load, and failed or refused requests (no connection, a 4xx or 5xx: the server logs those
// itself). Each different error once, at most 5 a page load. Sent with sendBeacon (survives the page closing).
(() => {
  const ROUTE = '/api/client-error', MAX = 5, seen = new Set();
  let sent = 0;
  const p = location.pathname;
  const kind = p === '/' || p === '/index.html' ? '/'
    : /^\/(legal|help|dm|try|admin|404)\.html$/.test(p) ? p
    : /^\/(?:[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]\/)?\d{4,12}\/?$/.test(p) || p === '/sheet.html' ? '/sheet'
    : /^\/(board(\.html|\/)|map\b)/.test(p) ? '/board'
    : /^\/(tablet|screen)(\.html)?$/.test(p) ? '/tablet'
    : '/other';
  const clean = (s, n) => String(s == null ? '' : s)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b(?:https?|wss?|blob|data):[^\s'"()<>]*/gi, '[link]')
    .replace(/(^|[^\p{L}])(?:"[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’|`[^`]*`)/gu, '$1"…"')   // quoted text: a browser quotes what it couldn't read (a name, a note); a ' after a letter is an apostrophe
    .replace(/(?:[A-Za-z0-9.-]*)?\/[^\s'"()<>,;]+/g, '[path]')   // an address without https:// still holds a username
    .replace(/\d{4,}/g, '#').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
  // "https://dungeontracker.com/sheet-boot.js?v=3:212:9" → "sheet-boot.js:212:9"; '' for another site's file
  const ours = f => { try { return new URL(f, location.href).origin === location.origin; } catch (_) { return false; } };
  const where = (file, line, col) => {
    if (!file || !ours(file)) return '';
    const name = String(file).split(/[?#]/)[0].split('/').pop().replace(/\d{4,}/g, '#');
    return name ? name + (line ? ':' + line + (col ? ':' + col : '') : '') : '';
  };
  // the top line of a stack that's in one of our files ("at foo (https://…/x.js:3:9)" or "foo@https://…/x.js:3:9")
  const stackWhere = st => { for (const l of String(st || '').split('\n')) { const m = l.match(/(\S+?):(\d+):(\d+)\)?\s*$/); if (m) { const f = m[1].replace(/^.*?\(|^.*?@/, ''); if (ours(f)) return where(f, m[2], m[3]); } } return ''; };
  const quiet = m => /^Script error\.?$|ResizeObserver loop|Failed to fetch|NetworkError|Load failed|The operation was aborted|AbortError|signal is aborted|ChunkLoadError/i.test(m);
  function report(msg, w) {
    const m = clean(msg, 300);
    if (!m || quiet(m) || sent >= MAX) return;
    const key = m + '|' + w; if (seen.has(key)) return; seen.add(key); sent++;
    const body = JSON.stringify({ m, k: kind, w: clean(w, 80) });
    try { if (navigator.sendBeacon && navigator.sendBeacon(ROUTE, new Blob([body], { type: 'application/json' }))) return; } catch (_) {}
    try { fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true, credentials: 'omit' }).catch(() => {}); } catch (_) {}
  }
  addEventListener('error', e => {
    if (!(e instanceof ErrorEvent)) return;   // a picture or script that failed to load (no message): not a script error
    if (e.filename && !ours(e.filename)) return;   // another site's script or a browser extension
    report(e.message || (e.error && e.error.message), where(e.filename, e.lineno, e.colno) || stackWhere(e.error && e.error.stack));
  });
  addEventListener('unhandledrejection', e => {
    const r = e.reason;
    if (r && (r.isAbort || r.status || r.name === 'AbortError')) return;   // a request that failed or was refused: the server's business
    if (r && typeof r === 'object' && 'response' in r && 'url' in r) return;   // PocketBase's ClientResponseError with no status: no connection
    report(r && r.message ? r.message : r, r && r.stack ? stackWhere(r.stack) : '');
  });
})();
