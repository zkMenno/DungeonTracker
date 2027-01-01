// Loaded in the <head> of every web app page (tools/build.js), before anything is drawn. Its jobs:
//   theme:   sets <html data-skin> and <html data-theme> from the choice saved for this page's character (or this
//            device's), so the first paint already has the right colours, and exposes window.Skin for ☰ → Theme
//            (engine) and the account pages' light/dark (web/index.js)
//   offline: registers the service worker (/sw.js, built from web/sw.template.js) and, on a first visit, tells it
//            which files the page loaded so it saves them without downloading them again
//   staging: a Staging bar on top of every page of staging.dungeontracker.com
//   plus small helpers every page uses: pageTitle()/possessive(), busyRetry() (D&D Beyond rush hour), sheetCache
//   (this device's offline copies of sheets: sheet-boot.js saves them, index.js drops them), trapFocus() (dialogs
//   keep Tab inside), popup() (a page dialog: Tab, Escape, the fade), follow() (one record live: the sheet's feed and
//   turn order, the DM screen's), keepLive() / liveSub() / onReconnect() (live updates that survive the site's live cap,
//   #663) and installEvt / isInstalled() (Add to home screen)
// A file of its own because the Content-Security-Policy allows no inline scripts.

// ── Theme ──────────────────────────────────────────────────────────────────────────────────────────────────
// Which look (data-skin: a key from src/looks/, none = pirate) and light/dark (data-theme; none = follow the device).
// Every character remembers its own look, light/dark and dice sets on this device: localStorage dt-look-<who> =
// {skin, mode, dice: {<look>: <dice set>}, asked}, where <who> is the D&D Beyond id from the sheet's address
// (/<username>/<id> or /<id>) or try-<key> on a try-out sheet (/try?c=<key>). dt-skin / dt-mode are this device's
// defaults: what a character without a choice of its own wears (and how earlier versions stored the one look), and
// dt-mode is also the light/dark of every other page.
// #699 slice B: on the owner's own signed-in sheet the look is the account's (dt-prefs, web/acct-prefs.js): every load
// takes it into dt-look-<who> before the first paint (acctLook, below); try-out sheets, copies and others' sheets keep
// the device's.
(function () {
  // get: localStorage read that returns null when storage is blocked
  const d = document.documentElement, get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  // who is signed in on this device, by a saved session that hasn't run out: 'users' (a player), 'board_guests' (a shared
  // screen or a stream's link) or '' (the pages check it with the server themselves)
  const hasAuth = (() => { try {
    const a = JSON.parse(get('pocketbase_auth') || 'null'), tok = a && a.token;
    if (!tok) return '';
    const p = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return !p.exp || p.exp * 1000 > Date.now() ? (a.record && a.record.collectionName) || 'users' : '';
  } catch (_) { return ''; } })();
  // On the home page (/), hide #landing before first paint when signed in (or heading straight to sign-in), so
  // signed-out visitors paint the front page immediately with zero CLS while signed-in players never see it flash.
  if (location.pathname === '/') {
    const h = location.hash, next = new URLSearchParams(location.search).get('next');
    if (h === '#signin' || next || (hasAuth && h !== '#front')) d.classList.add('home-app');
  }
  // [key, name, emoji, swatch: dark background, accent, light background] per look, pirate first: filled in by
  // tools/build.js from src/looks/*.js (tools/looks.js)
  const SKINS = /*__LOOKS__*/[];
  // The character this page shows, read from the address so the first paint already wears its look ('' elsewhere).
  const who = (() => {
    const m = location.pathname.match(/^\/(?:[a-z0-9_-]{3,20}\/)?(\d{4,12})\/?$/); if (m) return m[1];
    // the server answers /try; the sheet tests (tools/test/lib.js and the others' file servers) open the built file at /try.html
    const c = /^\/try(\.html)?$/.test(location.pathname) && new URLSearchParams(location.search).get('c');
    return c && /^[a-z0-9-]{1,20}$/.test(c) ? 'try-' + c : '';
  })();
  const KEY = who && 'dt-look-' + who;
  // this character's saved choices ({} when there are none, or on a page without a character)
  const own = () => { if (!KEY) return {}; try { const o = JSON.parse(get(KEY) || 'null'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
  // merges fields into this character's saved choices
  const keep = patch => { if (!KEY) return; try { localStorage.setItem(KEY, JSON.stringify(Object.assign(own(), patch, { at: Date.now() }))); } catch (_) {} };   // at: see LOOKS_MAX
  // A character's first visit on this device starts from the settings of the character last played here (#630:
  // dt-pref-last, kept by the engine, src/engine/03-play-state.js S.pref), so its first paint already wears that look
  // (and doesn't ask "Pick a theme" again). Only known looks and plain values are taken.
  // #699 slice B: on the owner's own sheet the look is the account's (web/acct-prefs.js keeps it in dt-prefs for the
  // signed-in account), so every load's first paint wears it, whichever character it was picked on. The owner's sheet:
  // /<id>, or /<username>/<id> with the signed-in account's username, never ?copy=1 (a copy is the device's).
  const acctLook = (() => { try {
    const a = JSON.parse(get('pocketbase_auth') || 'null'), r = a && a.token && a.record, c = JSON.parse(get('dt-prefs') || 'null');
    const m = location.pathname.match(/^\/(?:([a-z0-9_-]{3,20})\/)?\d{4,12}\/?$/);
    if (!r || !m || !c || !c.p || c.acct !== r.id || (m[1] && m[1] !== r.username) || new URLSearchParams(location.search).get('copy') === '1') return null;
    return c.p;
  } catch (_) { return null; } })();
  if (KEY && (acctLook || !get(KEY))) try {
    const l = acctLook || JSON.parse(get('dt-pref-last') || 'null'), o = {};
    if (l && typeof l === 'object') {
      if (SKINS.some(x => x[0] === l.skin)) o.skin = l.skin;
      if (['light', 'dark', 'auto'].includes(l.theme)) o.mode = l.theme;
      if (l.lookDice && typeof l.lookDice === 'object') o.dice = Object.fromEntries(Object.entries(l.lookDice).filter(([k, v]) => /^[a-z][a-z0-9_-]{0,40}$/.test(k) && typeof v === 'string' && /^[a-z][a-z0-9_-]{0,40}$/.test(v)));
      if (l.asked === true) o.asked = 1;
      if (Object.keys(o).length) keep(o);
    }
  } catch (_) {}
  // Only the 50 most recently opened characters keep their choices on this device (#86: a dt-look- for every sheet ever
  // opened, others' too, used to stay forever): opening one stamps when (at), the oldest beyond 50 go (no stamp = oldest).
  const LOOKS_MAX = 50;
  if (KEY && get(KEY)) try {
    keep({});
    const all = Object.keys(localStorage).filter(k => k.startsWith('dt-look-'));
    if (all.length > LOOKS_MAX) {
      const at = k => { try { return +(JSON.parse(localStorage.getItem(k)) || {}).at || 0; } catch (_) { return 0; } };
      all.map(k => [k, at(k)]).sort((a, b) => b[1] - a[1]).slice(LOOKS_MAX).forEach(([k]) => localStorage.removeItem(k));
    }
  } catch (_) {}
  // Every page without a character (front page, sign-in, the account pages, Privacy & terms) wears the pirate look
  // with a symbol of every look among the background dice; only light/dark follows this device's choice.
  // index.js still calls Skin.front(true/false) when it shows or leaves a screen.
  // dark: a page that is dark until light or dark is picked: the front page, the sign-in card and every page while signed
  // out, and /tablet, which is about to become a shared screen. Signed in, the pages follow the device, as the sheets do
  // (#1129, Menno, 25 Dec).
  let front = !who, dark = front && !(hasAuth === 'users' && !/^\/tablet/.test(location.pathname) && (location.pathname !== '/' || d.classList.contains('home-app')));
  // A device's first visit picks one of the looks at random as its default and keeps it (Menno, 2 Dec: not every new
  // device in Pirate). Automated browsers (navigator.webdriver: the tests, help-shots) keep pirate, so pictures and
  // checks stay the same run to run.
  if (!get('dt-skin') && SKINS.length && !navigator.webdriver)
    try { localStorage.setItem('dt-skin', SKINS[Math.floor(Math.random() * SKINS.length)][0]); } catch (_) {}
  let cur = own().skin || get('dt-skin');
  // Apply skin s and mode m ('light', 'dark', anything else = auto) to <html>. Public pages keep the pirate look.
  const apply = (s, m) => {
    cur = s;
    if (s && s !== 'pirate' && !front) d.setAttribute('data-skin', s); else d.removeAttribute('data-skin');
    d.classList.toggle('pub', front);   // public pages: a symbol of every look among the background dice
    if (m === 'light' || m === 'dark') d.setAttribute('data-theme', m); else d.removeAttribute('data-theme');
    bar();
  };
  // The phone's status bar and browser chrome take the page's own background (theme-color), so a parchment sheet or
  // a light front page doesn't get a dark bar (DESIGN.md §6). Read from --bg once the styles have applied; again when
  // the device switches light/dark while the page follows it.
  const bar = () => requestAnimationFrame(() => { try {
    const c = getComputedStyle(d).getPropertyValue('--bg').trim(); if (!c) return;
    let m = document.querySelector('meta[name="theme-color"]');
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
    if (m.content !== c) m.content = c;
  } catch (_) {} });
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', bar); } catch (_) {}
  addEventListener('load', bar);
  // light/dark for this page: the character's own, else this device's choice (☰ → Light / Dark / Auto); with no choice
  // yet, public pages are dark, the brand's default look (Menno, 9 Nov); signed-in pages and sheets follow the device
  const modeNow = () => own().mode || get('dt-mode') || (dark ? 'dark' : '');
  apply(cur, modeNow());
  // list: the skins for the picker; who: this page's character ('' if none); skin()/mode(): the current choice;
  // front(on, signedIn): entering/leaving a public screen, or one of the signed-in pages; set(s, m): save a new choice for this page's character and apply it
  // (on a page without one, only m is kept, as this device's light/dark); own(): this character's saved choices; dice(look) / setDice(look, k):
  // this character's dice set for a look; asked(): mark that "Pick a theme" was shown for this character
  window.Skin = {
    list: SKINS,
    who,
    skin: () => cur || 'pirate',
    front(on, signedIn) { const k = !!on && !signedIn; if (front === !!on && dark === k) return; front = !!on; dark = k; apply(cur, modeNow()); },
    mode: () => d.getAttribute('data-theme') || 'auto',
    set(s, m) {
      if (KEY) { keep({ skin: s, mode: m }); return apply(s, m); }
      try { localStorage.setItem('dt-mode', m); } catch (_) {}   // no character here: only the device's light/dark
      apply(cur, m);
    },
    own,
    dice: look => (own().dice || {})[look] || null,
    setDice(look, k) { keep({ dice: Object.assign({}, own().dice, { [look]: k }) }); },
    asked() { keep({ asked: 1 }); },
  };
})();
// ── Page titles ────────────────────────────────────────────────────────────────────────────────────────────
// Every page's browser-tab title follows one pattern: "<what this page is> - Dungeon Tracker" (the front page alone
// leads with the name and the one-line pitch). Pages call pageTitle() instead of setting document.title by hand;
// tools/build.js uses the same pattern (TITLE) for the titles written into the built pages.
//   pageTitle("Sign In") → "Sign In - Dungeon Tracker"; pageTitle() → the front page's title.
// Also used for possessives: possessive("Jory Quillfeather") → "Jory Quillfeather's".
window.possessive = n => String(n || '') + "'s";
// The outside sign-ins we offer, in Menno's button order, with the names every page shows for them (#783: one list for
// the sign-in buttons, linked logins and recent sign-ins in web/index.js, and the staff panel in web/admin.js).
// server/record_hooks.go signInProvider (what the sign-in log stores) and server/pb_hooks/admin.pb.js (the counts)
// can't read it: e2e-signinedges checks they name the same providers, and that no other page lists them again.
window.SIGNIN_NAMES = { google: 'Google', apple: 'Apple', discord: 'Discord', twitch: 'Twitch' };
window.pageTitle = what => { document.title = what ? '{{plain:common.titles.page what='+what + '}}' : '{{plain:common.titles.home}}'; };
// ── Busy server: try again on our own ──────────────────────────────────────────────────────────────────────
// When lots of players sync from D&D Beyond in the same moment, the server answers some of them 429 ("busy") with a
// ticket: "… Your turn in <n> s.", the seconds until a slot should be free for them (server/pb_hooks/ddb_utils.js). busyRetry(fn,
// onWait) runs fn and, on a 429, waits that long (plus up to half a second, so retries don't land in one instant)
// and runs it again, up to 12 times. A 429 without a ticket (a per-IP limit) waits a random 5–15 s instead.
// onWait(seconds) lets the page say what's happening. Anything other than a 429 is thrown as is, and so is a 429
// that giveUp(e) says waiting won't fix (the 10-minute limit on new characters, #180: retrying it only kept the
// player looking at "lots of players are syncing" for two minutes).
window.busyRetry = async (fn, onWait, giveUp) => {
  for (let k = 0; ; k++) {
    try { return await fn(); }
    catch (e) {
      if (!e || e.status !== 429 || k >= 12 || (giveUp && giveUp(e))) throw e;
      const ticket = Number((/turn in (\d+) s/.exec(String((e.response && e.response.message) || e.message || '')) || [])[1]) || 0;
      const s = ticket > 0 ? Math.min(ticket, 120) : 5 + Math.random() * 10;
      if (onWait) try { onWait(Math.ceil(s)); } catch (_) {}
      await new Promise(r => setTimeout(r, (s + Math.random() * 0.5) * 1000));
    }
  }
};
// ── Saved sheets (offline copies of character records) ─────────────────────────────────────────────────────
// sheet-boot.js keeps a copy of each of your own sheets opened on this device, so it opens with a weak or no
// connection: localStorage sheet-cache-<record id> (the whole record with its D&D Beyond data, 30–95 KB each), and
// sheet-at-<address> → record id for the addresses it was opened at. A phone's localStorage holds about 5 MB for the
// whole site, and the tracker and notes need room too, so only the MAX most recently opened copies are kept (the
// times are in sheet-cache-lru, {record id: last opened}; a copy without a time counts as oldest). Shared sheets are
// never kept (web/sheet-boot.js), Remove on the home page drops that character's copy, every sign-out drops all (wipeLocal, below).
//   put(ch, addresses): save ch for those addresses, the oldest copies dropped to make room; false if it didn't fit
//   get(id): the saved record (null if none) · drop(id, ddb): forget it and its addresses · prune(keep): keep the newest `keep`
//   (and any held by an open tab) · hold(id): this tab shows that sheet · held(id): an open tab (this one included) shows it
// Dropping a copy also drops that character's tracker copies kept by the engine (#86: they piled up until sign-out):
// <pack>-play-<D&D Beyond id> with -base (a second full copy, up to 250 KB), -dirty, -since, -sent, -part and -syncsec, -ui-,
// -notes-cache- and the sync card's dt-sync-…-<id> (#146: those stayed until sign-out); on Remove also its -surge-
// table, its notes still queued (note-queue-, note-failed-), the old local notes <pack>-notes-<id> and their -moved mark (kept together when pruning, so the move to
// the server isn't done twice). Pruned, a character with changes not sent yet keeps them (its -dirty mark is set);
// Remove (drop with the character deleted on the server) takes everything. Shared sheets' and copies' keys (-view-, -copy-) aren't
// touched. The old shared <pack>-ui stays: it seeds the device settings of a character opened for the first time.
// A copy open in a tab is never pruned (#624: a full device dropped the copy of a sheet still open in another tab).
// hold(id) marks this tab's sheet; tabs tell each other theirs over a BroadcastChannel (each page asks on load, a
// sheet tab answers and says when it closes), kept in memory only: nothing written on a full device. A tab that dies
// without saying so keeps its sheet's copy until this page reloads (the safe side). Remove (drop) is not affected.
window.sheetCache = (() => {
  const MAX = 10, P = 'sheet-cache-', LRU = 'sheet-cache-lru', AT = 'sheet-at-';
  const open = new Set(); let mine = null;   // sheets held by other tabs; this tab's sheet
  const bc = (() => { try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel('sheet-open') : null; } catch (_) { return null; } })();
  const say = m => { try { if (bc) bc.postMessage(m); } catch (_) {} };
  if (bc) {
    bc.onmessage = e => { const d = e.data || {};
      if (d.open) open.add(String(d.open));
      if (d.closed) { open.delete(String(d.closed)); if (d.closed === mine) say({ open: mine }); }   // a second tab with the same sheet still holds it
      if (d.ask && mine) say({ open: mine }); };
    say({ ask: 1 });
    addEventListener('pagehide', () => { if (mine) say({ closed: mine }); });
    addEventListener('pageshow', e => { if (e.persisted) { open.clear(); say({ ask: 1 }); if (mine) say({ open: mine }); } });   // back from the bfcache: forget what was heard before (a tab may have closed while this one was frozen), ask again
  }
  const held = id => id === mine || open.has(id);
  function hold(id) { mine = String(id); say({ open: mine }); }
  const keys = () => { try { return Object.keys(localStorage); } catch (_) { return []; } };
  const lru = () => { try { const o = JSON.parse(localStorage.getItem(LRU) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
  const ids = () => keys().filter(k => k.startsWith(P) && k !== LRU).map(k => k.slice(P.length));
  // the engine's keys for D&D Beyond id `ddb` (own sheet only); with keepUnsent, none if it has unsent changes
  function forget(ddb, keepUnsent, id) {
    // no usable D&D Beyond id (one over 12 digits; none can be made today, ddb_id is required): only the record-id keys
    // below can be named, and Remove still takes those (#780)
    if (!/^\d{1,12}$/.test(String(ddb || ''))) ddb = null;
    // the prefix is a pack id (bare, trial-brute, a module's own…): never a "Play a copy" snapshot (copy-<handle>-<ddb>, whose
    // handle can hold "-ui" or "-play") nor the reload mark part-reload-… (independent review, 12 Nov)
    const re = ddb && new RegExp('^(?!copy-|part-reload-)[a-z0-9]+(?:-[a-z0-9]+)?-(play-' + ddb + '(-base|-dirty|-since|-sent|-part|-syncsec)?|ui-' + ddb + '|notes-cache-' + ddb
      + (keepUnsent ? '' : '|surge-' + ddb + '|notes-' + ddb + '(-moved|-retry)?') + ')$');   // on Remove only: the surge table (only a sync brings it back, review 2 Dec) and the old local notes with their marks
    // also the sync card's marks for it (dt-sync-<what>-<id>, §21) and, on Remove, its notes still queued or kept aside
    // as refused (note-queue-<record id>, note-failed-: a deleted character's writes can never land), as Sign out does (#146)
    const ks = keys().filter(k => re && (re.test(k) || k.startsWith('dt-sync-') && k.endsWith('-' + ddb))
      || !keepUnsent && id && (k === 'note-queue-' + id || k === 'note-failed-' + id));
    if (keepUnsent && ks.some(k => /-dirty$/.test(k) && +localStorage.getItem(k))) return;
    ks.forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
  }
  // ddb: the character's D&D Beyond id when the caller knows it (else read from the saved copy, if there is one)
  function drop(id, ddb, keepUnsent) {
    try {
      const c = get(id); forget(ddb || (c && c.ddb_id), keepUnsent, id);
      localStorage.removeItem(P + id);
      keys().filter(k => k.startsWith(AT) && localStorage.getItem(k) === id).forEach(k => localStorage.removeItem(k));
      const l = lru(); if (id in l) { delete l[id]; localStorage.setItem(LRU, JSON.stringify(l)); }
    } catch (_) {}
  }
  function prune(keep) { const l = lru(); ids().sort((a, b) => (l[b] || 0) - (l[a] || 0)).slice(Math.max(0, keep)).filter(id => !held(id)).forEach(id => drop(id, null, true)); }
  function put(ch, addresses) {
    const v = JSON.stringify(ch);
    const write = () => { localStorage.setItem(P + ch.id, v); addresses.forEach(a => localStorage.setItem(AT + a, ch.id));
      const l = lru(); l[ch.id] = Date.now(); localStorage.setItem(LRU, JSON.stringify(l)); };
    // a full device: the other copies are only a convenience, so they make room for this one (oldest first)
    let ok = false;
    try { write(); ok = true; } catch (_) {
      const l = lru(), others = ids().filter(i => i !== ch.id && !held(i)).sort((a, b) => (l[a] || 0) - (l[b] || 0));
      while (!ok && others.length) { drop(others.shift(), null, true); try { write(); ok = true; } catch (_) {} }
    }
    prune(MAX);
    return ok;
  }
  function get(id) { try { return JSON.parse(localStorage.getItem(P + id)); } catch (_) { return null; } }
  return { put, get, drop, prune, hold, held, MAX };
})();
// ── Offline ────────────────────────────────────────────────────────────────────────────────────────────────
// Register the service worker (dist/web/sw.js, built from web/sw.template.js). Failing is fine: the site just has no
// offline copy.
// A page the worker didn't control when it opened (a first visit, or the first after clearing the site's data)
// loaded its files past the worker, so it tells the worker which (#24): the page's address and every file of this
// site it loaded, now and as more arrive (the engine, fonts, artwork), and the worker saves them from the browser's
// cache rather than downloading the shell a second time (web/sw.template.js, report). A page the worker already
// controls has nothing to say: its files went through the worker.
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, uncontrolled = !sw.controller;
  sw.register('/sw.js').catch(() => {});
  if (uncontrolled && typeof PerformanceObserver === 'function') sw.ready.then(reg => {
    const sent = new Set(), page = location.href; let queue = [], first = true, timer = 0;
    // sends what's queued (after a short pause, so a burst of files goes as one message)
    const flush = () => { timer = 0; const used = queue; queue = []; if (!used.length && !first) return; first = false; try { if (reg.active) reg.active.postMessage({ page, used }); } catch (_) {} };
    const add = list => { for (const e of list) { const n = e.name; if (n.startsWith(location.origin + '/') && !n.startsWith(location.origin + '/api/') && !sent.has(n)) { sent.add(n); queue.push(n); } }
      if (queue.length && !timer) timer = setTimeout(flush, 400); };
    add(performance.getEntriesByType('resource'));
    try { new PerformanceObserver(l => add(l.getEntries())).observe({ type: 'resource', buffered: false }); } catch (_) {}
    if (!timer) timer = setTimeout(flush, 0);
  }).catch(() => {});
}
// ── Staging bar ────────────────────────────────────────────────────────────────────────────────────────────
// On staging.dungeontracker.com (the test copy), a sticky bar at the top of every page, so it's never mistaken for
// live even while scrolled. It lines up with the page header's content (same left and right edges as the logo row),
// measured from the header itself because the home page and the sheets have different widths; re-measured on resize.
if (/^staging\./.test(location.hostname)) addEventListener('DOMContentLoaded', () => {
  const b = document.createElement('div'); b.className = 'stagebar'; b.setAttribute('role', 'note');
  b.innerHTML = '<b style="flex:none">{{common.staging.staging}}</b><span style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{common.staging.testCopyDataMay}}</span>';
  b.style.cssText = 'display:flex;gap:10px;align-items:baseline;box-sizing:border-box;margin-top:10px;padding:8px 14px;border-radius:12px;'
    + 'background:#c2410c;color:#fff;font:500 14px/1.4 system-ui,sans-serif;position:sticky;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:25;box-shadow:0 4px 14px rgba(0,0,0,.35)';
  document.body.insertBefore(b, document.body.firstChild);
  // line the bar up with the header's content box, and publish its height so sticky headers/tabs clear it
  const fit = () => {
    const h = document.querySelector('.top .wrap') || document.querySelector('header.top') || document.querySelector('.top');
    if (!h) { b.style.margin = '10px 16px 0'; }
    else {
      const r = h.getBoundingClientRect(), cs = getComputedStyle(h), pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
      b.style.marginLeft = (r.left + pl) + 'px'; b.style.width = Math.max(0, r.width - pl - pr) + 'px';
    }
    document.documentElement.style.setProperty('--stagebar', (b.offsetHeight + 12) + 'px');
  };
  fit(); addEventListener('resize', fit); setTimeout(fit, 600);
});

// ── One rule for "signed out" (home page, sheet, DM screen) ─────────────────────────────────────────────────────
// A failed login refresh throws the saved login away only when the server says the login itself is no good (401, 403,
// or the account is gone: 404). Anything else (offline, a timeout, 429 too many requests, 5xx while a deploy restarts
// the server) keeps it: the page goes on with what it has and tries again later.
// A refusal that came back after the saved login changed (signed out, or another account signed in while the check was
// on its way: e.switched, set by loginCheck below) is about the old login, so it never signs anyone out (#405 items 4-5).
window.loginGone = e => !!(e && !e.switched && (e.status === 401 || e.status === 403 || e.status === 404));
// loginCheck(pb, opts) → the server's answer: the login check every page uses, by hand rather than the SDK's authRefresh(),
// which saves its answer whenever it arrives, so a late answer put account X's login back over Y's after a switch in
// the same browser (#388, #405). The answer is kept only while the saved login is still the one it checked; an error
// that arrives after a switch carries e.switched. opts go to pb.send (requestKey, signal).
window.loginCheck = (pb, opts) => {
  const tok0 = pb.authStore.token;
  return pb.send('/api/collections/users/auth-refresh', Object.assign({ method: 'POST', requestKey: null }, opts || {}))
    .then(r => { if (r && r.token && pb.authStore.token === tok0) pb.authStore.save(r.token, r.record); return r; },
      e => { if (pb.authStore.token !== tok0 && e && typeof e === 'object') e.switched = true; throw e; });
};

// ── This device's copies of a player's data, and whose they are (#47, security audit Nov 2026, finding 5) ─────────
// One wipe for every way out: the Sign out button (web/index.js), and every sign-out the app does by itself (a login
// the server refuses on the home page, a sheet or the DM screen; a login this browser already knows has expired). So
// the next person on a shared phone or laptop can't read the last player's data, signed out or signed in as someone
// else. Wiped: the offline copies of sheets (sheet-cache-, sheet-at-), the list, the last sheet, trackers and notes
// kept here (…-play-…, …-notes-…, also those of shared and try-out sheets), unsent and failed notes, the DM's saved
// foes and switches, the account's settings (dt-prefs, #699), and the "Play a copy" copies of other players' sheets (copy-<handle>-<id>), the campaign names, board views,
// the sync card's reminders and the "later" notes, this tab's sessionStorage (#396), and the map pictures (#1328). Kept: the device's settings
// (looks, light or dark, dice sets, custom sounds: Menno 27 Nov, "settings all stay") and the app files. Nothing on
// the server changes.
// The account mark (localStorage dt-account: the record id of the account whose data this is) stays after every
// sign-out, so whatever lands here afterwards (unsent changes kept, a save from another tab still open) is wiped as
// soon as a different account signs in. It's only an id, never shown.
//   wipeLocal(keepUnsent): the wipe. keepUnsent (a forced sign-out, Menno 11 Nov): changes this device hasn't sent yet
//     stay (notes waiting to go, a tracker marked -dirty with its tracker, the DM's foes still to send), sent when the
//     same account signs back in, wiped if a different one does. Try-out sheets' trackers never count as unsent.
//   forcedOut(pb): drop the login and wipe, keeping the unsent changes.
//   claimLocal(me): call with the signed-in account's id before anything stored is drawn. Data of another account is
//     wiped first; then the device is marked as this account's. Its unsent changes go only once the player said so
//     (claimPending, claimLocal(me, true): the home page asks, #405 item 7); until then claimLocal returns false.
//     A device from before the mark (no dt-account, review 11 Nov): wiped whole only on positive evidence of another
//     account (an offline sheet copy, which is only ever the owner's own, of another owner; a list with none of this
//     account's characters, or someone else's private one). Otherwise only the list goes (the server sends it again):
//     it can hold campaign-mates' sheets, so it can't prove whose device this was. Unsent changes are kept then.
//   A tab still open when the account changes in another tab (signed out, or someone else signed in) goes to the home
//   page, so it stops showing and saving the last player's sheet.
(function () {
  const MARK = 'dt-account', PREFS = 'dt-prefs';
  const keys = () => { try { return Object.keys(localStorage); } catch (_) { return []; } };
  const getJ = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  // #396: also the campaign names, each board's view, which sheet opened a board, the sync card's reminders, the "verify
  // later" and "private seat later" notes and the home page's last tab, and the gift rows kept for a sheet (#801), all of them about this account
  // #699: the account's settings (dt-prefs, web/acct-prefs.js) and the DM's switches cached here (dm-foes-prefs) too:
  // they are the account's now, not the device's (D6; the device's looks and dice above stay: since slice B the
  // account's own values cover them on its sheets, and claimLocal's flag keeps them out of another account's seed)
  const isData = k => /^(sheet-cache-|sheet-at-|note-queue-|sheet-list$|last-sheet$|note-failed-|pw-later-|dt-pw-emails$|dm-foes-(lib|sync|fight-|prefs$)|dt-prefs$)/.test(k)
    || /^copy-[a-z0-9_-]{3,20}-\d{4,12}$/.test(k) || /-(play|notes|surge|ui)-/.test(k) || /^dm-(table$|turns-|heard-|kept-|inits-)/.test(k)
    || /^(camp-names|verify-later|private-seat-later|home-tab|dt-board-back|dt-pref-last)$/.test(k) || /^(dt-board-view-|dt-sync-|dt-gifts-)/.test(k);
  // this tab's sessionStorage (reload markers, a sheet summary kept over a sync, a toast waiting): all of it, except the
  // staff sign-in of Site admin (dt-staff, its own login with its own sign-out, web/admin.js)
  // and the reload mark of a tracker whose unsent changes stay (part-reload-<tracker>, 03-play-state.js PART_KEY), so its
  // reload still holds the newer part (the 4 Nov M3 case; independent review, 27 Nov)
  const wipeSession = keep => { try { Object.keys(sessionStorage).filter(k => k !== 'dt-staff' && !(keep && k.startsWith('part-reload-') && keep.has(k.slice(12))))
    .forEach(k => sessionStorage.removeItem(k)); } catch (_) {} };
  // the try-out sheets' D&D Beyond ids (data/trial-*.json): their trackers live on this device only, so "-dirty" never clears
  const TRY = /-play-(900000011|900000004)(-|$)/;
  // Changes not sent yet, in one pass and one rule for both uses (#86): `keys` are what wipeLocal(true) keeps, `count`
  // is what Sign out says before asking (web/index.js): each note waiting, each tracker marked -dirty, each DM foe to send,
  // each account setting to send (`prefs` of them: claimPending leaves those out, D6).
  function unsent() {
    const out = new Set(); let count = 0, prefs = 0;
    keys().forEach(k => {
      if (/^note-queue-/.test(k)) { const q = getJ(k); if (Array.isArray(q) && q.length) { out.add(k); count += q.length; } }
      else if (/-play-.*-dirty$/.test(k) && !TRY.test(k) && !/-copy-/.test(k) && +localStorage.getItem(k)) {
        // the tracker with what belongs to it: -base (the last copy both sides agreed on, without which the merge after
        // signing back in adds counters twice), -part and -syncsec (#396; src/engine/03-play-state.js)
        const t = k.slice(0, -'-dirty'.length); out.add(k); out.add(t); keys().forEach(j => { if (j.startsWith(t + '-')) out.add(j); }); count += 1; }
      else if (k === 'dm-foes-sync') { const y = getJ(k) || {};
        const n = Object.keys(y.pend || {}).length + (y.del || []).length + Object.values(y.f || {}).filter(x => x && x.dirty).length;
        if (n) { out.add(k); count += n; } }
      // the account's settings changed here and not yet sent (#699, web/acct-prefs.js): counted apart too, since
      // another account signing in drops them without asking (D6, claimLocal)
      else if (k === PREFS) { const n = Object.keys((getJ(k) || {}).pend || {}).length; if (n) { out.add(k); count += n; prefs += n; } }
    });
    return { keys: out, count, prefs };
  }
  window.unsentChanges = unsent;
  window.wipeLocal = keepUnsent => {
    const keep = keepUnsent ? unsent().keys : new Set();
    try {
      keys().filter(k => isData(k) && !keep.has(k)).forEach(k => localStorage.removeItem(k));
    } catch (_) {}
    wipeSession(keep); window.dropMaps();
  };
  const authId = v => { try { const a = JSON.parse(v); return (a && a.token && a.record && a.record.id) || null; } catch (_) { return null; } };
  // The map pictures kept on this device (#1328, web/board.js mapPic): a store per account, "dt-maps-<record id>".
  // dropMaps(keep): every one goes but that account's. Each wipe empties them all, and every page that opens drops those
  // of anyone not signed in now: a login that ended without a wipe, a tab of an older version, a device that became a
  // table screen or stopped being one.
  window.dropMaps = keep => { try { caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dt-maps-') && k !== 'dt-maps-' + keep).map(k => caches.delete(k)))).catch(() => {}); } catch (_) {} };
  try { window.dropMaps(authId(localStorage.getItem('pocketbase_auth'))); } catch (_) {}
  const playerPage = () => { const p = location.pathname;
    return p === '/' || p === '/dm' || /^\/(?:[a-z0-9_-]{3,20}\/)?\d{4,12}\/?$/.test(p)
      || /^\/board(?:\/|$)/.test(p); };   // a map board shows the DM's controls and the table's board (#316, review J6)
  // Remembered other accounts on this device (#876, A5: up to 2 others = 3 per device, D2; users only, never board_guests).
  // Kept outside isData so wipeLocal during a switch doesn't clear them; Leave the table, forcedOut, account delete
  // and /tablet guest sign-in call forget().
  const ACCOUNTS = 'dt-accounts', SWITCHING = 'dt-switching', ACCOUNTS_MAX = 2;
  const isUserRec = r => !!(r && typeof r === 'object' && r.id && r.collectionName === 'users');
  const tokenAlive = tok => {
    try {
      const p = String(tok || '').split('.')[1]; if (!p) return false;
      const b = p.replace(/-/g, '+').replace(/_/g, '/');
      const j = JSON.parse(atob(b + '='.repeat((4 - b.length % 4) % 4)));
      return typeof j.exp === 'number' && j.exp * 1000 > Date.now();
    } catch (_) { return false; }
  };
  const readAccounts = () => {
    const raw = getJ(ACCOUNTS), out = [], seen = new Set();
    if (!Array.isArray(raw)) return out;
    for (const x of raw) {
      if (!x || typeof x.token !== 'string' || !x.token || !isUserRec(x.record) || seen.has(x.record.id)) continue;
      seen.add(x.record.id); out.push({ token: x.token, record: x.record });
      if (out.length >= ACCOUNTS_MAX) break;
    }
    return out;
  };
  const writeAccounts = list => {
    try {
      if (!list.length) localStorage.removeItem(ACCOUNTS);
      else localStorage.setItem(ACCOUNTS, JSON.stringify(list.slice(0, ACCOUNTS_MAX)));
    } catch (_) {}
  };
  window.knownAccounts = {
    get: excludeId => readAccounts().filter(x => !excludeId || x.record.id !== excludeId),
    put(token, record) {
      if (typeof token !== 'string' || !token || !isUserRec(record)) return;
      writeAccounts([{ token, record }].concat(readAccounts().filter(x => x.record.id !== record.id)).slice(0, ACCOUNTS_MAX));
    },
    drop(id) { if (!id) return; writeAccounts(readAccounts().filter(x => x.record.id !== id)); },
    forget() { try { localStorage.removeItem(ACCOUNTS); } catch (_) {} },
    alive: tokenAlive,
    switching() { try { localStorage.setItem(SWITCHING, String(Date.now())); } catch (_) {} },
  };
  // One guard for every page (#876): once another tab signals a switch (dt-switching) or changes pocketbase_auth to
  // another account, this tab stops writing to localStorage and stops sending /api/ requests before navigating to /,
  // so no page's timer or pagehide handler can write the old account's keys or send a request with the new account's token.
  let frozen = false;
  const freezeTab = () => {
    if (frozen) return;
    frozen = true;
    try {
      const proto = Storage.prototype, origSet = proto.setItem, origRem = proto.removeItem, origClr = proto.clear;
      proto.setItem = function (k, v) { if (this === localStorage) return; return origSet.call(this, k, v); };
      proto.removeItem = function (k) { if (this === localStorage) return; return origRem.call(this, k); };
      proto.clear = function () { if (this === localStorage) return; return origClr.call(this); };
    } catch (_) {}
    try {
      const origFetch = window.fetch;
      if (typeof origFetch === 'function') window.fetch = function (input, init) {
        const u = typeof input === 'string' ? input : (input && input.url) || '';
        if (/^\/api\/|\/api\//.test(u)) return Promise.reject(Object.assign(new Error('Account switched'), { name: 'AbortError' }));
        return origFetch.call(this, input, init);
      };
    } catch (_) {}
  };
  // another tab started a switch or changed the login: an account signed out, or another one in (a token refresh keeps the same id)
  addEventListener('storage', e => {
    if (e.key === SWITCHING && e.newValue) {
      if (playerPage()) { freezeTab(); location.replace('/'); }
      return;
    }
    if (e.key !== 'pocketbase_auth' && e.key !== null) return;
    const was = e.key === null ? 'cleared' : authId(e.oldValue), now = e.key === null ? null : authId(e.newValue);
    if (was && now !== was) try { Object.keys(sessionStorage).filter(k => k.startsWith('dm-last-')).forEach(k => sessionStorage.removeItem(k)); } catch (_) {}   // DM Tools' last lists (dm.js last)
    // only pages that show a player's data (home, a sheet, the DM screen, a map board): Help, Privacy & terms and Site admin stay,
    // so a staff member's half-filled form isn't lost when a player tab signs out (#86)
    if (was && now !== was && playerPage()) { freezeTab(); location.replace('/'); }
  });
  window.forcedOut = pb => { try { pb.authStore.clear(); } catch (_) {} window.knownAccounts.forget(); window.wipeLocal(true); };
  // is the data on this device another account's? (the rule described above; the list goes when it can't tell)
  const otherAccount = me => {
    let was = null; try { was = localStorage.getItem(MARK); } catch (_) {}
    if (was === me) return false;
    if (was) return true;
    let other = keys().some(k => { if (!/^sheet-cache-/.test(k) || k === 'sheet-cache-lru') return false; const c = getJ(k); return !!c && !!c.owner && c.owner !== me; });
    const l = getJ('sheet-list');
    // (someone else's sheet that isn't shared, Campaign only or Public, can only be another account's: named by those two
    // values, so a Hidden one or one without a value counts too, #806)
    if (Array.isArray(l) && l.length && (!l.some(c => c && c.owner === me) || l.some(c => c && c.owner !== me && c.visibility !== 'party' && c.visibility !== 'public'))) other = true;
    if (!other) try { localStorage.removeItem('sheet-list'); } catch (_) {}
    return other;
  };
  // claimPending(me) → how many unsent changes of another account this device holds (0: none, claimLocal just goes ahead).
  // The home page asks before they go (#405 item 7, Menno 27 Nov: "Ask first").
  window.claimPending = me => { if (!me || !otherAccount(me)) return 0; const u = unsent(); return u.count - u.prefs; };
  // claimLocal(me, force) → false while another account's unsent changes wait for that answer: everything else of the
  // other account is wiped, the changes and the mark stay (so a "Sign out" keeps them for their own account), and the
  // caller sends the player to the home page, which asks. force (the player said Delete): wiped whole, then marked.
  window.claimLocal = (me, force) => {
    if (!me) return true;
    if (otherAccount(me)) {
      // #699: the last account's unsent settings go (D6), and this account's settings aren't seeded from this device's
      // caches (the "no cache seed for <id>" flag, read and cleared by web/acct-prefs.js)
      try { localStorage.removeItem(PREFS); localStorage.setItem('dt-prefs-noseed', me); } catch (_) {}
      if (!force && unsent().count) { window.wipeLocal(true); return false; }
      window.wipeLocal(false);
    }
    try { localStorage.setItem(MARK, me); } catch (_) {}
    return true;
  };
})();

// ── Dialogs keep the keyboard inside (accessibility, pre-launch review) ─────────────────────────────────────────
// trapFocus(dialog) → release(): remembers what had the focus, keeps Tab and Shift+Tab inside the dialog while it's
// open, and release() puts the focus back where it was (the button that opened it), so a keyboard or screen-reader
// player never lands at the top of the page. Used by popup() below (every page dialog) and admin.js's code view.
window.trapFocus = dialog => {
  const before = document.activeElement;
  const items = () => [...dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  const key = e => {
    if (e.key !== 'Tab') return; const l = items(); if (!l.length) return;
    const first = l[0], last = l[l.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', key, true);
  return () => { document.removeEventListener('keydown', key, true); if (before && before.focus && document.contains(before)) try { before.focus({ preventScroll: true }); } catch (_) {} };
};

// popup(el, onClose) → close(): a page's own dialog (the feedback, donate and install boxes, the home page's and
// admin's askYes; #525: written five times). Adds it to the page and fades it in, keeps Tab inside (trapFocus) and
// closes on Escape (capture: a menu that opened it can't swallow it). close() fades it out, removes it and puts the
// focus back; onClose runs once, after.
window.popup = (el, onClose) => {
  const release = window.trapFocus(el);
  let open = true;
  const key = e => { if (e.key === 'Escape') close(); };
  const close = () => { if (!open) return; open = false; el.classList.remove('show'); setTimeout(() => el.remove(), 200); document.removeEventListener('keydown', key, true); release(); if (onClose) onClose(); };
  document.addEventListener('keydown', key, true); document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('show'));
  return close;
};

// ── Live updates that come back by themselves (#663, from the #217 stress run) ──────────────────────────────
// PocketBase's SDK reconnects a dropped live connection by itself (every 2 s at most), but a FIRST connect it can't
// make (the site's live cap full: server/realtime_guard.go answers "busy") it gives up on for good, rejects the
// subscribe, and keeps the listener, which goes live with the next connect. Before #663 every page then subscribed
// again (follow every 1…32 s six times, the board every 3 s forever): each try added a listener (every event handled
// up to seven times), hammered a full server, and after a minute nothing tried any more.
// keepLive(pb): once per client, every 2.5 s it looks; when the SDK has given up and listeners wait, it connects again
// after 5, 10, 20, then every 30 s (each with jitter, so a full site isn't hit by every page in the same second),
// sooner when the device comes online or the page is shown again. A dropped connection (which the SDK does retry)
// is retried as before for the first seconds, then every 3, 5 and 8–15 s. A phone shown again after 30 s connects anew (#1189). It sends 'dt-live' on window: { on: false } once
// live updates have been missing 15 s while online (the sheet's small "paused" line, web/sheet-boot.js offlineBadge),
// { on: true } once they're back. A reconnect fires PB_CONNECT, which every live list hears to read again.
// liveSub(pb, start) → { ready, stop }: start() is the subscribe call; it runs once, never again, and stop() removes
// that one listener whether or not it ever went live (found in pb.realtime.subscriptions: the SDK adds it before its
// first await). ready resolves true once live, false when refused (it goes live later through keepLive).
// onReconnect(pb, fn, ready): the read again after a reconnect, for the live lists that aren't follow() (sheet-boot.js).
// follow(pb, collection, id, o) → stop(). o.on(e): each realtime event; o.read(alive): reads the record now (its
// promise resolves false when the read failed), at the start once the subscription is live (#528: read first and a
// change landing between that read and the subscription was missed until the next reconnect, e.g. a roll to the DM
// right after the sheet opened; at most 2 s after the start, so a stalled connection doesn't hold the first paint for the
// SDK's 15 s, with a second read once the late subscription is live; not when o.have: it came with the page a moment ago),
// and after every connect but the first (PocketBase resubscribes by itself but misses what happened meanwhile; the SDK
// calls PB_CONNECT listeners on the first connect too, which would read everything twice on open). A first connect
// that was refused counts as missed: the connect keepLive makes later reads again.
// alive() is false once stopped, or once an event came after this read was sent or once a later read's answer is already shown (its answer is older: dropped; #782). o.fields: only those fields in the events.
// follow-race.js pins follow; e2e-loadedges.js the cap and the reconnect in a browser.
// <follow>
window.keepLive = pb => {
  const rt = pb && pb.realtime;
  if (!rt || rt.dtKeep || typeof rt.hasSubscriptionListeners !== 'function' || typeof setInterval !== 'function') return;
  rt.dtKeep = true;
  // a dropped connection the SDK retries itself: quickly at first, then less often and spread out (it kept every 2 s
  // forever, which piles onto a server already too busy to hold the connection)
  rt.predefinedReconnectIntervals = [200, 300, 500, 1000, 1200, 1500, 2000, 3000, 5000, Math.round(8000 + Math.random() * 7000)];
  const on = typeof addEventListener === 'function';
  let wait = 5000, next = 0, down = 0, live = true;
  const say = v => { if (live === v) return; live = v; try { dispatchEvent(new CustomEvent('dt-live', { detail: { on: v } })); } catch (_) {} };
  const gaveUp = () => !rt.eventSource && !rt.reconnectAttempts && !rt.pendingConnects.length;   // not trying by itself
  const look = () => {
    if (rt.isConnected || !rt.hasSubscriptionListeners()) { down = 0; wait = 5000; next = 0; say(true); return; }
    const now = Date.now(), online = typeof navigator === 'undefined' || navigator.onLine !== false;
    // time with the page hidden (a locked phone) isn't "missing": the 15 s start when it's shown again, so unlocking
    // doesn't flash the paused line while the connection comes back (Menno, 9 Dec)
    if (typeof document !== 'undefined' && document.hidden) { down = 0; return; }
    if (!down) down = now;
    if (online && now - down > 15000) say(false);
    if (!gaveUp() || !online || (typeof document !== 'undefined' && document.hidden)) return;
    if (!next) { next = now + wait * (0.75 + Math.random() / 2); return; }
    if (now < next) return;
    next = 0; wait = Math.min(wait * 2, 30000);
    rt.connect().catch(() => {});   // refused again: the SDK gives up again and the next look waits longer
  };
  const soon = () => { next = Date.now() + 500 + Math.random() * 1500; };
  setInterval(look, 2500);
  // a phone or tablet back after 30 s away (#1189): its connection may be dead without the browser knowing (no error comes),
  // and then the sheet showed an old turn for good. So it connects again, the way a dropped one does (the SDK's own
  // error path), and every live list reads again. Not with a mouse: a laptop changes tabs all evening and keeps its line
  let hidAt = 0;
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const fresh = () => { const es = rt.eventSource; if (rt.isConnected && es && es.onerror) es.onerror(); };
  if (on) { addEventListener('online', soon); addEventListener('visibilitychange', () => { down = 0;
    if (document.hidden) { hidAt = Date.now(); return; }
    soon(); if (touch && hidAt && Date.now() - hidAt > 30000) fresh(); hidAt = 0; }); }
};
window.liveSub = (pb, start) => {
  window.keepLive(pb);
  const rt = pb.realtime, all = () => Object.entries(rt.subscriptions || {});
  const had = new Set(all().flatMap(([, l]) => l));
  let p; try { p = Promise.resolve(start()); } catch (e) { p = Promise.reject(e); }
  let key = null, fn = null, un = null, stopped = false;
  for (const [k, l] of all()) for (const f of l) if (!had.has(f)) { key = k; fn = f; }
  const ready = p.then(u => { un = u; if (stopped) u().catch(() => {}); return true; }, () => false);
  const stop = () => { if (stopped) return; stopped = true;
    if (un) un().catch(() => {}); else if (fn && rt.unsubscribeByTopicAndListener) rt.unsubscribeByTopicAndListener(key, fn).catch(() => {}); };
  return { ready, stop };
};
// onceSend(pb, path, body[, limit, pic]) → the answer: a POST that counts once however often it arrives (#1202, #1207;
// server: pb_hooks/once_utils.js). Each press gets its own key (body.once). No answer within limit ms (10 s), or a 502, 503
// or 504: that request is dropped and the same key goes once more, a second later. After a first try without an answer,
// anything but a 200 on the second leaves open whether the press landed: the error then carries unsure: true, the caller
// says so ({{plain:common.once.unsure}}), and a "dt-recheck" event asks every screen that shows such data to read it again: now, when
// the connection is back, and after 25 s (a request can wait up to 20 s in the server's queue). A key is never kept
// for a later press. Offline from the start: nothing was sent, the error as it is.
// A form (a picture, #1207) goes with the key as its first field, because the server stops reading at the file, and gets
// 120 s. For a picture route (pic) a 503 is an answer: the server says it is busy and saved nothing, so it isn't sent again.
// pb: a PocketBase client, or anything with its send() (web/feedback.js has plain fetch).
window.onceKey = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
{ let timer = 0, waits = false;   // one timer and one "online" for all of them, however many presses had no answer
  const look = () => dispatchEvent(new Event('dt-recheck'));
  window.onceLook = () => { look(); clearTimeout(timer); timer = setTimeout(look, 25000);
    if (!waits) { waits = true; addEventListener('online', () => { waits = false; look(); }, { once: true }); } }; }
window.onceSend = async (pb, path, body, limit, pic = body instanceof FormData) => {
  const form = body instanceof FormData, once = window.onceKey(20), sent = form ? new FormData() : Object.assign({}, body, { once }), off = navigator.onLine === false;
  if (form) { sent.append('once', once); for (const [k, v] of body) sent.append(k, v); }
  const go = () => { const c = new AbortController(), t = setTimeout(() => c.abort(), limit || (form ? 120000 : 10000));
    return pb.send(path, { method: 'POST', body: sent, requestKey: null, signal: c.signal }).finally(() => clearTimeout(t)); };
  try { return await go(); } catch (e) { if (off || (e && e.status && !(pic ? [502, 504] : [502, 503, 504]).includes(e.status))) throw e; }
  await new Promise(r => setTimeout(r, 1000));
  try { return await go(); } catch (e) { window.onceLook(); e.unsure = true; throw e; }
};
// onReconnect(pb, fn, ready) → stop(): fn() on every connect but the first (the start, already read), and on the
// first too when ready (a liveSub's) said the subscription was refused then.
window.onReconnect = (pb, fn, ready) => {
  let first = !pb.realtime.isConnected && !pb.realtime.reconnectAttempts, missed = false;
  if (ready) ready.then(ok => { if (!ok) missed = true; });
  return window.liveSub(pb, () => pb.realtime.subscribe('PB_CONNECT', () => { const again = !first || missed; first = false; missed = false; if (again) fn(); })).stop;
};
// The painting a campaign without a picture of its own gets (#1215; home.css .ab-…): the same one for a campaign every
// time, on every page and device, worked out from its D&D Beyond id. A code table (a one-shot) has its own.
// Here and not in a deferred file: dm.js and index.js draw before those have run.
window.artBanner = t => 'ab-' + (t.kind === 'code' ? 'oneshot'
  : ['forest', 'mountain', 'coast', 'crypt', 'desert'][[...String(t.campaign || t.id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 0) % 5]);
window.follow = (pb, coll, id, o) => {
  // first: the coming connect is the start (not a connect the SDK is still retrying for a dropped connection)
  let live = true, early = false, missed = false, ev = 0, rd = 0, shown = 0, first = !pb.realtime.isConnected && !pb.realtime.reconnectAttempts;
  // a read's answer is dropped when an event came after the read was sent (review of #663: the read came back a few ms
  // after the event of a roll made right after a reconnect and put the older list back); the event carries it all.
  // It is dropped too when a later read's answer is already shown (#782: on a slow line two reads can cross); callers
  // call alive() once, just before using an answer (dm.js's board overview doesn't: its reads can still cross)
  const read = () => { const at = ev, n = ++rd;
    return live ? Promise.resolve(o.read(() => { if (!live || ev !== at || n < shown) return false; shown = n; return true; })) : Promise.resolve(); };
  const s = window.liveSub(pb, () => pb.collection(coll).subscribe(id, e => { if (live) { ev++; o.on(e); } }, o.fields ? { fields: o.fields } : undefined));
  const subbed = s.ready.then(ok => { if (!ok) missed = true; else if (live && early) read(); });
  const start = o.have ? Promise.resolve() : Promise.race([subbed, new Promise(r => setTimeout(() => { early = true; r(); }, 2000))]).then(read);   // the start read (its answer, false when it failed)
  const conn = window.liveSub(pb, () => pb.realtime.subscribe('PB_CONNECT', () => {
    if (!first || missed) { first = false; missed = false; return read(); }
    first = false; start.then(ok => { if (ok === false) read(); }); }));
  return () => { live = false; s.stop(); conn.stop(); };
};
// </follow>

// ── Add to home screen (an icon for the site, no app store) ──────────────────────────────────────────────────────
// Chrome, Edge and Samsung Internet offer their own install box once the site qualifies (web/manifest.webmanifest,
// the d20 icons, the service worker): beforeinstallprompt is kept here so the menus' "Add to home screen" can open it.
// Safari (iPhone/iPad) and Firefox have no such box:
// the dialog then shows the taps for the browser in use (installWhich below, web/feedback.js openInstall).
// Already opened from the home screen (standalone): the menu row isn't shown at all.
window.installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.installEvt = e; });
addEventListener('appinstalled', () => { window.installEvt = null; });
window.isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// Which browser's steps the install dialog shows (#98, 12 Nov). A pure function of the user agent, so
// tools/test/install-ua.js can feed it real strings: o.brave = navigator.brave exists (Brave copies Chrome's and
// Safari's user agent, so this is the only tell), o.touch = navigator.maxTouchPoints (an iPad asks for the desktop
// site and says "Macintosh"). Returns one of: ios, iosChrome, iosOther (Edge, Firefox, Opera on iOS 16.4+), iosOld
// (those on older iOS: only Safari can), iosBrave, androidChrome, androidEdge, samsung, androidFirefox, androidBrave,
// android (anything else on Android), macSafari (Safari 17+: Add to Dock), desktopFirefox, desktop.
// <install-which>
function installWhich(ua, o) {
  o = o || {};
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && o.touch > 1)) {
    if (o.brave) return 'iosBrave';
    if (!/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua)) return 'ios';
    const v = (ua.match(/OS (\d+)_(\d+)/) || []).slice(1).map(Number);
    if (v.length && (v[0] < 16 || (v[0] === 16 && v[1] < 4))) return 'iosOld';
    return /CriOS/.test(ua) ? 'iosChrome' : 'iosOther';
  }
  if (/Android/.test(ua)) {
    if (o.brave) return 'androidBrave';
    if (/SamsungBrowser\//.test(ua)) return 'samsung';
    if (/Firefox\//.test(ua)) return 'androidFirefox';
    if (/EdgA\//.test(ua)) return 'androidEdge';
    if (/Chrome\//.test(ua) && !/OPR\/|YaBrowser|UCBrowser|MiuiBrowser|HuaweiBrowser|; wv\)/.test(ua)) return 'androidChrome';
    return 'android';
  }
  if (/Firefox\//.test(ua)) return 'desktopFirefox';
  const safari = /Macintosh/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua) && (ua.match(/Version\/(\d+)[\d.]* Safari/) || [])[1];
  if (safari && +safari >= 17) return 'macSafari';
  return 'desktop';
}
// </install-which>
window.installWhich = installWhich;
