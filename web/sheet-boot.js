// Web app: open one character sheet (sheet.html). Signs in from the saved login, finds the character on the server,
// writes its data into the page as <script id="<pack id>-data">, sets window.SHEET (owner flag, party log, pull) and
// window.claude (a stand-in for claude.ai's `db` that keeps the tracker and notes in PocketBase), then loads the
// engine: themes → classes → pack → main, in that order. The engine is the same code as the claude.ai sheets.
// Addresses: /<username>/<D&D Beyond id> (someone's sheet) and /<D&D Beyond id> (your own copy; added if you don't have
// it yet, then shown as /<username>/<D&D Beyond id>).
// Paths are absolute ("/engine/…"): the page is served at /<username>/<id> too, where relative paths would miss.
// Offline: keeps going on the saved login and the last copy of the sheet saved on this device (localStorage).
// Weak signal: the first requests have a time limit (quick()); past it, the device's copy opens with a pill saying so.
// ?copy=1 on someone's sheet: your private copy of it, kept on this device only and never synced (playCopy below).
// Globals: ASSET_V, withV (also window.withV, for the engine), portraitUrl, shrinkPortrait, sendPortrait (#83), findSheet, offlineBadge, timeout, loadScript, sheetDb,
//   loadPack, putData, startEngine, playCopy and the copy helpers (COPY_MAX, copyKey, readCopy, copies, saveCopy,
//   dropCopy, askDropOldest, escHtml), busyToast, giftsApi (#801), withExtras (a subclass's always-prepared spells), COPY_RE, SHEET_DB.

// ── Build tags ─────────────────────────────────────────────────────────────────────────────────────────────
// ASSET_V: path → content hash (first 10 hex of its sha1) of each file loaded by script (engine, packs, item list),
// filled in by tools/build.js. withV asks for exactly that content (?v=<hash>), so a cached older engine can never run
// with a newer page, and a file that didn't change keeps its address across builds (the service worker's copy stays).
const ASSET_V = /*__ASSET_V__*/{};
// Add a file's content hash to its path (?v= or &v=); unchanged for a path the map doesn't know.
const withV = p => ASSET_V[p] ? p + (p.includes('?') ? '&' : '?') + 'v=' + ASSET_V[p] : p;
window.withV = withV;
// window.loginCheck (web/sw-register.js) guards against a late answer after an account switch; a page paired with an
// older cached sw-register.js falls back to the plain check (independent review, 27 Nov)
const loginCheck = (pb, o) => window.loginCheck ? window.loginCheck(pb, o) : pb.collection('users').authRefresh(Object.assign({ requestKey: null }, o));

// ── Open the sheet ─────────────────────────────────────────────────────────────────────────────────────────
// Sign in, find the character, put its data in the page, set window.SHEET / window.claude, then load the engine.
// Not signed in (and online): off to the home page, which comes back here after sign-in (?next=).
(async () => {
  const pb = new PocketBase(location.origin);
  const app = document.getElementById('app');
  // replace the loading card with a message (HTML) and a way back
  // (msg is HTML from our own texts; a server's message is escaped where it's passed in: safe())
  const fail = msg => { app.innerHTML = '<div class="boot"><p>' + msg + '</p><p><a href="/">{{common.sheetLoad.yourCharacters}}</a></p></div>'; };
  const safe = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // Offline: no network, the server unreachable, too slow (a timed-out request, below) or failing (5xx, e.g. while a
  // deploy restarts it). Keep going on the saved login and the last saved copy of the sheet. A 5xx must never count
  // as "signed out": that would throw a player's login away whenever the server hiccups.
  const offline = e => !navigator.onLine || !e || !e.status || e.status >= 500;
  // Too busy (429: the server's rate limit, e.g. lots of players at once) isn't "offline" (it mustn't turn into the
  // offline texts) but isn't "not found" either: a saved copy is shown as when offline, else "very busy" (#68).
  const busy = e => !!(e && e.status === 429);
  // Boot requests give up after a few seconds: on one bar of signal a request can hang for a minute, and a sheet
  // this device has a copy of is better shown now (with the "weak connection" pill) than after a minute of
  // "Opening your sheet…". requestKey null: the SDK's auto-cancel would replace our signal with its own.
  const quick = ms => ({ requestKey: null, signal: timeout(ms) });
  // A visitor who isn't signed in may look at a Public sheet by its link, /<username>/<id> (#548, Menno 1 Dec 2026):
  // read-only, as the server's rules allow (anything else answers 404: notShared below). Your own /<id> and ?copy=1
  // (a copy is made only once signed in) still go to sign in first, and so does a saved login that ran out: that is
  // a player, maybe on their own sheet, not a visitor (review of #548).
  const visitor = !pb.authStore.token && /^\/[a-z0-9_-]{3,20}\/\d{4,12}\/?$/.test(location.pathname) && new URLSearchParams(location.search).get('copy') !== '1';
  if (!pb.authStore.isValid && navigator.onLine && !visitor) { location.href = '/?next=' + encodeURIComponent(location.pathname + location.search); return; }
  // The login check (authRefresh) and the character lookup (findSheet, below) go out together: one round trip less
  // before the sheet shows (speed review, 8 Nov 2026: ~0.3 s on a phone's connection). The lookup uses the saved
  // login, which isValid just found unexpired. The refresh's answer is still waited for before anything else
  // happens: only a login the server refuses (401/403/404) is dropped and sends the player to sign in; a 429 or a
  // restart keeps it (window.loginGone, sw-register.js).
  // A sheet this device has a copy of waits less for the server (31 Dec; was 4 and 6 s for all): past it the copy opens with
  // the weak connection pill, and the server is asked on without a limit (fromCopy, below).
  let hasCopy = false; try { hasCopy = !visitor && !!window.sheetCache.get(localStorage.getItem('sheet-at-' + location.pathname)); } catch (_) {}
  const refreshed = visitor ? Promise.resolve(null) : loginCheck(pb, quick(hasCopy ? 2500 : 4000)).then(() => null, e => e);
  const signedOut = async (check = refreshed) => { const e = await check; if (!e || !window.loginGone(e)) return false;
    window.forcedOut(pb); location.href = '/?next=' + encodeURIComponent(location.pathname + location.search); return true; };

  // find the character (and keep a copy of your own for offline use, window.sheetCache in web/sw-register.js);
  // offline or slow, fall back to the copy this address showed last
  const me = pb.authStore.record && pb.authStore.record.id, isCo = r => !!(r && me && r.codm === me);
  // another account's copies on this device are wiped before any is used (#47); its unsent changes wait for the home
  // page's question (#405 item 7), so the sheet goes there first
  if (!window.claimLocal(me)) { location.replace('/'); return; }
  const route = location.pathname.match(/^\/(?:([a-z0-9_-]{3,20})\/)?(\d{4,12})\/?$/);   // [, username?, D&D Beyond id]
  // ?copy=1: a private copy of someone's sheet (playCopy). Only on /<username>/<id>: /<id> is your own sheet.
  if (route && route[1] && new URLSearchParams(location.search).get('copy') === '1') { if (await signedOut()) return; return playCopy(pb, me, route, app, fail, offline, quick); }
  const found = findSheet(pb, me, route, quick(hasCopy ? 2500 : 6000)).then(c => ({ c }), e => ({ e }));
  if (await signedOut()) return;
  const ALIAS = 'sheet-at-' + location.pathname;   // offline: which saved sheet this address showed last time
  // keep ch on this device (your own sheets only: a shared sheet keeps nothing here, see §3), for this address and
  // its pretty one
  const keepCopy = ch => { if (ch.owner === me) { window.sheetCache.hold(ch.id); window.sheetCache.put(ch, [location.pathname, '/' + ch.handle + '/' + ch.ddb_id]); } else window.sheetCache.drop(ch.id, null, true); };   // (keepUnsent: a sheet not mine never takes my unsent tracker, review 12 Nov)
  let ch, fromCopy = false;
  // The slow first open (#456): the boot card says the line is weak and keeps asking, 20 s then 45 s then without a
  // limit; a refusal (a status) ends it the usual way. Gives the character, or null after drawing the message.
  const stillOpening = async () => {
    app.innerHTML = '<div class="boot"><svg class="bootd20" aria-hidden="true" viewBox="0 0 100 100"><use href="#d20"/></svg><p role="status">{{common.sheetLoad.weakStillOpening}}</p><div class="bootbar" aria-hidden="true"><span></span></div></div>';
    let last;
    for (const ms of [20000, 45000, 0]) {
      try { return await findSheet(pb, me, route, ms ? quick(ms) : { requestKey: null }); }
      catch (e) { last = e; if (e && e.status) break; if (!navigator.onLine) break; }
    }
    fail((busy(last) ? '{{common.sheetLoad.tooBusy}}' : !navigator.onLine ? '{{common.sheetLoad.youReOfflineAnd}}' : last && last.status === 400 ? safe(last.message)
      : last && last.status === 404 ? '{{common.sheetLoad.thatCharacterIsnT}}' : '{{common.sheetLoad.cantReachYet}}')
      + '</p><p><button class="btn primary" type="button" data-retry>{{common.sheetLoad.tryAgain}}</button>');
    const b = app.querySelector('[data-retry]'); if (b) b.addEventListener('click', () => location.reload());
    return null;
  };
  let stuckCheck = null, engineOn = false;   // the stale bar's check, once the engine runs (stuck below)
  try { const f = await found; if (f.e) throw f.e; ch = f.c; keepCopy(ch); }
  catch (e) {
    try { const id = localStorage.getItem(ALIAS); ch = (offline(e) || busy(e)) && id ? window.sheetCache.get(id) : null; } catch (_) { ch = null; }
    // No copy on this device, the device online, and the server just didn't answer in time (a slow line, not a
    // refusal): that isn't "offline". Keep asking with longer limits, saying so, and only then give up with Try again
    // (#456, break-it B: at ~100 kbit/s the first open said "You're offline" after 6 s and never tried again).
    if (!ch && navigator.onLine && e && !e.status && !busy(e)) { ch = await stillOpening(); if (!ch) return; keepCopy(ch); }
    else if (!ch && visitor && e && e.status === 404) return notShared(app);
    // "not found" while the login check gave up early (hasCopy): maybe the login is refused, so it is asked once more
    else if (!ch && e && e.status === 404 && await refreshed && await signedOut(loginCheck(pb, quick(10000)).then(() => null, x => x))) return;
    else if (!ch) return fail(busy(e) ? '{{common.sheetLoad.tooBusy}}' : offline(e) ? '{{common.sheetLoad.youReOfflineAnd}}' : (e && e.status === 400 && safe(e.message)) || '{{common.sheetLoad.thatCharacterIsnT}}');
    else { fromCopy = true; window.sheetCache.hold(ch.id);   // its copy is in use here: no other tab prunes it (#624)
      // the login check gave up early too (hasCopy): asked again without a limit, so a login ended elsewhere ("Sign out
      // everywhere else") leaves this copy as soon as the server says so. Once the player touched the page it stays, with the
      // "Sign in" bar (ask, below): a change or a half-typed note is never lost to this (two reviews, 1 January)
      let touched = false; ['pointerdown', 'keydown', 'input'].forEach(t => addEventListener(t, () => { touched = true; }, { capture: true, once: true, passive: true }));
      refreshed.then(e => { if (e && !visitor) loginCheck(pb).catch(x => { if (!window.loginGone(x)) return; if (touched) dispatchEvent(new CustomEvent('dt-signin')); else signedOut(Promise.resolve(x)); }); }); }
  }
  const mine = ch.owner === me;
  const pretty = '/' + ch.handle + '/' + ch.ddb_id;
  // /<id> → /<username>/<id>: one address per sheet (a stray ?copy=1 on /<id>, your own sheet, goes too)
  if (location.pathname !== pretty || /[?&]copy=/.test(location.search)) history.replaceState(null, '', pretty);
  const badge = offlineBadge();
  hearAnswers(pb, badge);
  // Opened from this device's copy while the device thinks it's online (a weak signal, a slow or restarting server):
  // say so, and keep asking the server without a time limit; once it answers, the copy is refreshed and the pill goes.
  // The server's character turned out newer than the copy (a sync elsewhere, full or of some parts, e.g. the reload a
  // sync on another device asked for landed on this copy): the copy is refreshed first, so even a reload that lands on
  // the copy again opens the new version, then the page reloads (at most 3 times per version, for a flapping
  // connection). Asked at boot when the device thinks it's online, and again whenever it comes back online (review M3,
  // 4 Nov). The same answer tells the engine whether a pending "newer part" claim was real (§3 partSettle).
  if (fromCopy) {
    const ver = d => (d && d.syncedAt || '') + '|' + (d && d.partAt || '');
    // (a failed ask is tried again after 5, 10, 20… s, at most every minute: a flapping connection doesn't always
    // fire 'online', and the server's answer is what lets the page leave the old copy)
    // (each ask has a limit, 20 s, then 45 s, then 2 minutes: nothing is saved until one is answered, `unsure` below, so one
    // that hangs mustn't hold the changes back)
    let asking = false, answered = false, wait = 5000, timer = null; const limits = [20000, 45000, 120000];
    const retry = () => { if (answered) return; clearTimeout(timer); timer = setTimeout(ask, wait); wait = Math.min(60000, wait * 2); };
    const inMem = () => typeof DIRTY_MEM === 'number' && !!DIRTY_MEM;
    const ask = () => { if (asking || answered) return; if (!navigator.onLine) return retry(); asking = true; badge.weak(true);
      findSheet(pb, me, route, quick(limits.length > 1 ? limits.shift() : limits[0])).then(fresh => { answered = true; keepCopy(fresh); badge.weak(false);
        if (ver(fresh.data) === ver(ch.data)) { fromCopy = false; if (window.SHEET) window.SHEET.fromCopy = window.SHEET.unsure = false; if (typeof window.partSettle === 'function') window.partSettle(); return; }
        let n = 0; try { const m = (sessionStorage.getItem('copy-reload') || '').split('#'); n = m[0] === ver(fresh.data) ? +m[1] || 0 : 0;
          if (n < 3) sessionStorage.setItem('copy-reload', ver(fresh.data) + '#' + (n + 1)); } catch (_) { n = 3; }
        // (unsent changes go over the reload, engine §3 carryOver, unless they are only in memory: a full device)
        if (n < 3 && !inMem()) location.reload(); else stuck(ver(fresh.data), (fresh.data && fresh.data.syncedAt || '') > (ch.data && ch.data.syncedAt || '')); }).catch(e => { retry();
        // refused: a login ended elsewhere? Then say so, as for a refused save (authGone; offlineBadge hears it)
        if (e && [400, 401, 403, 404].includes(e.status)) loginCheck(pb).catch(e2 => { if (window.loginGone(e2)) dispatchEvent(new CustomEvent('dt-signin')); });
      }).finally(() => { asking = false; }); };
    // Past the cap the page stays on the old copy. Its writes are then held when a "newer part" claim is pending
    // (engine §3 PART_HOLD) or the server has a newer sync (engine §3 pushPlay won't write over it). That used to be
    // silent (review low, 5 Nov): now the bar says so and offers Reload, and stays until the page goes. Only then:
    // without either, the page still saves. (The engine may not be running yet when the server answers: judged once
    // it is, startEngine below.) Coming back online tries one more reload by itself, once per server version
    // ('copy-retry'), so a flapping connection can't loop; changes made meanwhile are kept on the device (the dirty
    // mark) and merged after it. Not when the device is full (DIRTY_MEM: changes only in memory, a reload loses them).
    // Behind a full sync the engine also keeps trying on its own: each save asks the server, and a save made within
    // 30 s of the last reload gets its reload once the 30 s are up, never skipped (engine §3 syncedElsewhere).
    /* global PART_HOLD, DIRTY_MEM, dirtyAt, save */   // engine §3 (src/engine/03-play-state.js)
    const stuck = (v, newer) => { stuckCheck = () => { window.SHEET.unsure = newer && 'newer';
        if (!newer && !inMem() && !(typeof PART_HOLD === 'string' && PART_HOLD)) { if (dirtyAt()) save(); return; } badge.stale(true);
      addEventListener('online', () => { if (inMem()) return;
        try { if (sessionStorage.getItem('copy-retry') === v) return; sessionStorage.setItem('copy-retry', v); } catch (_) { return; }
        location.reload(); }); };
      if (engineOn) stuckCheck(); };
    ask(); addEventListener('online', ask);
  }

  // the stored character (compact) a sync starts from: the engine's DATA once it runs, else the record's
  const stored = () => (typeof DATA === 'object' && DATA) || ch.data || null;
  // the pack decides the data element's id
  // the pack fetch can fail outright (offline with the pack never saved: the worker answers Response.error()): say so
  // instead of hanging on "Opening your sheet…" (#86)
  let packName, pid; try { ({ packName, pid } = await loadPack(ch.pack)); } catch (_) { return fail('{{common.sheetLoad.couldnTOpenThe}}'); }

  // first open: no compact data yet → hand the engine D&D Beyond's raw JSON, save what it makes of it
  let firstSync = false, payload = ch.data;
  if (!payload || !payload.id) {
    if (!mine) return fail('{{common.sheetLoad.thisCharacterHasnT}}');
    app.innerHTML = '<div class="boot"><svg class="bootd20" aria-hidden="true" viewBox="0 0 100 100"><use href="#d20"/></svg><p>{{common.sheetLoad.readingDndBeyond}}</p><div class="bootbar" aria-hidden="true"><span></span></div></div>';
    const bootMsg = t => { const p = app.querySelector('.boot p'); if (p) p.textContent = t; };
    try { payload = await withExtras(pb, await window.busyRetry(() => pb.send('/api/ddb/' + ch.ddb_id, {}), s => bootMsg('{{common.sheetLoad.lotsOfPlayersAre s=' + s + '}}'))); firstSync = true; }
    // our server unreachable or failing (5xx: the SDK's bare "Something went wrong."): say which, plainly (#68);
    // otherwise the server's own D&D Beyond message
    catch (e) { return fail(e && !e.status && !e.isAbort ? (navigator.onLine ? '{{common.feedback.cantReach}}' : '{{common.feedback.youReOfflineTry}}') : e && e.status >= 500 ? '{{common.feedback.serverHiccup}}'
      : (e && safe(e.message)) || '{{plain:common.sheetLoad.dndBeyondDidnT}}'); }
  }
  putData(pid, payload);
  window.pageTitle(ch.name ? '{{plain:common.sheetLoad.pageTitle name='+window.possessive(ch.name) + '}}' : '{{plain:common.sheetLoad.pageTitleNoName}}');
  // the home page's "Continue with …" button: the last sheet opened on this device
  try { localStorage.setItem('last-sheet', JSON.stringify({ path: location.pathname, id: ch.id, name: ch.name || '{{plain:common.sheetLoad.yourCharacter}}', at: Date.now() })); } catch (_) {}
  // a play day for the home page's coffee card (coffeeCard in web/index.js): the first sheet opened on a calendar day
  // counts once, however often it's opened that day. Kept on this device only (dt-coffee), never sent anywhere.
  try { const c = JSON.parse(localStorage.getItem('dt-coffee') || '{}'), d = new Date().toLocaleDateString('sv');
    if (c.last !== d) localStorage.setItem('dt-coffee', JSON.stringify(Object.assign(c, { last: d, days: (c.days || 0) + 1 }))); } catch (_) {}

  // The player's own picture for this character (#83), if any: the server only hands it out with a short-lived file
  // token and checks the sheet's own access rule (server/portrait.go). One quick try; without it (offline, slow) the
  // crest shows the D&D Beyond portrait or the initials.
  let portrait = '';
  // (a signed-out visitor: the D&D Beyond picture only, Menno 1 Dec, #548)
  if (ch.portrait && !fromCopy && !visitor) try { portrait = await portraitUrl(pb, ch, quick(3000)); } catch (_) {}

  const artPics = new Map();   // art-library handout pictures as data: addresses, by "<pack>/<monster>" (handoutPic, #339)
  // What the engine reads to know it runs in the web app (see §03, §17, §21), and its db stand-in.
  // GET /api/tables for this character (#777): the open's two asks (the engine's first table read and the Private-sheet
  // card) share one request; every later read (after a join, a leave, a refresh) asks again
  // seated from the open sheet: the sharing card now, not after a reload (#1236). The setting is read first: it may have been
  // changed on the home page since this sheet opened, and "Campaign only" on a Public one would share less
  const seatedHere = () => pb.collection('characters').getOne(ch.id, { fields: 'visibility', requestKey: null })
    .then(r => { ch.visibility = r.visibility; if ((r.visibility || 'private') === 'private') privateSeatNudge(pb, ch, askTables); }, () => {});
  const askTables = () => pb.send('/api/tables?character=' + encodeURIComponent(ch.id), { requestKey: null });
  let openTables = null, engineAsked = false;
  const tablesOnOpen = () => openTables || (openTables = askTables());
  const tables = () => { if (engineAsked) return askTables(); engineAsked = true; return tablesOnOpen(); };
  window.SHEET = {
    pb, character: ch, mine,
    visitor,   // signed out, on a Public sheet (#548): read-only (mine false), no Notes tab, "Make your own copy" (engine §13)
    // the own picture's address, or '' (engine §2 AVATAR, §18c); setPortrait / dropPortrait change it (owner only)
    portrait,
    // gifts between party members (#801, engine §2 GIFTS, §11 giftsLoad): none for a signed-out visitor, or someone
    // else's sheet outside a campaign
    gifts: !visitor && me && (mine || ch.campaign) ? giftsApi(pb, me, ch, mine) : null,
    setPortrait: mine ? file => sendPortrait(pb, ch.id, file) : null,
    dropPortrait: mine ? () => pb.send('/api/portrait/' + encodeURIComponent(ch.id), { method: 'DELETE', requestKey: null }) : null,
    // opened from this device's offline copy (the server didn't answer in time): the character may be older than the
    // server's, so the engine doesn't judge a "newer part" claim on it (§3 PART_CAP); false once the server confirms it
    fromCopy,
    unsure: fromCopy,   // …and the server hasn't said yet whether it is its version: nothing is sent until then (§3 pushPlay)
    // this character's own units ('metric', 'imperial', '' = the account's), saved on its record (engine §3b)
    setUnits: mine ? async u => { await pb.collection('characters').update(ch.id, { units: u }, { requestKey: null }); ch.units = u; } : null,
    hasCopy: !mine && !!readCopy(copyKey(ch.handle, ch.ddb_id)),   // "Play my copy" instead of "Play a copy" (§13)
    partyLog: !!(mine && ch.verified && ch.campaign),          // Notes → Party log sub-tab
    // ── Shared rolls (engine §23; server: server/pb_hooks/table.pb.js) ──
    // a roll made by the server: {id, vals, d20, total, at, shared, to}; one try, the engine falls back after 4 s (SR_WAIT)
    roll: mine ? (body) => pb.send('/api/roll', { method: 'POST', body, requestKey: null }) : null,
    // #346: an area save's answer (POST /api/board/saves op answer; src/engine/08b-spells.js asAnswer)
    saves: mine ? (body) => pb.send('/api/board/saves', { method: 'POST', body: Object.assign({}, body, { character: ch.id }), requestKey: null }) : null,
    // withdraws a shared roll whose answer came too late to be used (engine §23 rollSrv)
    unroll: mine ? (table, id) => pb.send('/api/roll/' + encodeURIComponent(id) + '/withdraw', { method: 'POST', body: { table, character: ch.id }, requestKey: null }) : null,
    // map mode (#248): an attack's target. 'targets' → {targets: [{id, n}]} (the fight's enemies by name); 'target' (body
    // {target}) → {hit, tn} and 'land' (body {dmg}) → {dealt}, of the roll id
    aim: mine ? (what, table, id, body) => what === 'targets'
      ? pb.send('/api/roll/targets?table=' + encodeURIComponent(table) + '&character=' + encodeURIComponent(ch.id), { requestKey: null })
      : pb.send('/api/roll/' + encodeURIComponent(id) + '/' + what, { method: 'POST', body: Object.assign({ table, character: ch.id }, body), requestKey: null }) : null,
    // the tables this character is at: {tables: [{id, name, feed, members, last, …}]}
    tables,
    // code tables (phase 2b): make one, join, leave, remove a character, a new code, delete. what: '' (make), 'join',
    // 'leave', 'kick', 'code', 'delete'; this character goes along where a route takes one
    // (a new table and a new code: a press without an answer counts once, #1207)
    tableDo: mine ? (what, body) => { const b = Object.assign({ character: ch.id }, body), path = '/api/tables' + (what ? '/' + what : '');
      return (!what || what === 'code' ? window.onceSend(pb, path, b) : pb.send(path, { method: 'POST', body: b, requestKey: null }))
        .then(r => { if (what === 'join' && !fromCopy) seatedHere(); return r; }); } : null,
    // Listens to a feed: cb(rolls) now, on every new roll, and after every reconnect (follow(), web/sw-register.js).
    // Returns a function that stops it.
    feed: (id, cb) => window.follow(pb, 'roll_feeds', id, {
      read: alive => pb.collection('roll_feeds').getOne(id, { requestKey: null }).then(r => { if (alive()) cb(r.rolls || []); }, () => false),
      on: e => { if (e.record) cb(e.record.rolls || []); } }),
    // Listens to a table's turn order (tables.turns, set by its DM on the DM screen; engine §23b): cb(turns or null)
    // now, on every change to the turn order, and after a reconnect, like feed() above. The server's read rule lets only
    // the table's DM and the players seated at it read the record, so the subscription only works for them.
    // A table that's deleted (or that this player was removed from) gives null: no fight to show.
    // have: the order came with the table list (GET /api/tables) a moment ago, so it isn't read again on open (one
    // request less per sheet); a reconnect still reads it.
    // fields: the event carries only the order (#525), not the whole table record on every turn change, and who is co-DM:
    // cb's second value, is it this player (#1236: the sheet's line comes and goes when the DM names someone)
    watchTable: (id, cb, have) => window.follow(pb, 'tables', id, { have, fields: 'id,turns,codm',
      read: alive => pb.collection('tables').getOne(id, { fields: 'id,turns,codm', requestKey: null }).then(r => { if (alive()) cb(r.turns || null, isCo(r)); }, e => { const gone = !!(e && e.status === 404); if (gone && alive()) cb(null); return gone; }),
      on: e => { const r = e.action === 'delete' || !e.record ? null : e.record; cb(r && r.turns || null, isCo(r)); } }),
    // Handouts (#339): the table's handouts, newest shown first: cb(list) now, on every ping on dt/handouts/<table>
    // (server/live_pings.go: a show, Show again or remove; the ping carries nothing) and after a reconnect. The read rule
    // lets only the table's DM, its seated players and its tablet read them. Returns a function that stops it.
    handouts(id, cb) {
      let live = true, timer = null, busy = false, again = false;
      const read = () => { if (busy) { again = true; return; } busy = true;
        pb.collection('board_handouts').getFullList({ filter: pb.filter('table = {:t}', { t: id }), sort: '-shown', requestKey: null })
          .then(list => { if (live) cb(list); }, () => {})
          .finally(() => { busy = false; if (again && live) { again = false; read(); } }); };
      const soon = () => { clearTimeout(timer); timer = setTimeout(read, 120); };
      read();
      const sub = window.liveSub(pb, () => pb.realtime.subscribe('dt/handouts/' + id, soon));   // (refused: goes live later, #663)
      // read again on every connect but the first (the read above is the start; #777: the raw PB_CONNECT read it twice)
      const conn = window.onReconnect(pb, () => { if (live) soon(); }, sub.ready);
      return () => { live = false; clearTimeout(timer); sub.stop(); conn(); };
    },
    // Treasure chests (#297, engine §23d; routes: server/pb_hooks/chests.pb.js): the owner's sheet at a table only.
    // watch(table, cb): cb(chests) now, on every ping on dt/chests/<table> (server/live_pings.go; the ping carries
    // nothing) and after a reconnect, as handouts() above; returns a function that stops it. open and pick send this
    // character; each answers {chest}. A refusal keeps the last list (the next ping or reconnect reads again).
    chests: mine && !visitor ? {
      // off: this character doesn't sit at the table any more (a 404; a seat that goes pings too, #1265)
      watch(id, cb, off) {
        let live = true, timer = null, busy = false, again = false;
        const read = () => { if (busy) { again = true; return; } busy = true;
          pb.send('/api/chests?table=' + encodeURIComponent(id) + '&char=' + encodeURIComponent(ch.id), { requestKey: null })
            .then(r => { if (live) cb((r && r.chests) || []); }, e => { if (live && e && e.status === 404 && off) off(); })
            .finally(() => { busy = false; if (again && live) { again = false; read(); } }); };
        const soon = () => { clearTimeout(timer); timer = setTimeout(read, 120); };
        read();
        addEventListener('dt-recheck', soon);   // a pick without an answer (sw-register.js onceSend)
        const sub = window.liveSub(pb, () => pb.realtime.subscribe('dt/chests/' + id, soon));
        const conn = window.onReconnect(pb, () => { if (live) soon(); }, sub.ready);
        return () => { live = false; clearTimeout(timer); removeEventListener('dt-recheck', soon); sub.stop(); conn(); };
      },
      open: id => pb.send('/api/chests/' + encodeURIComponent(id) + '/open', { method: 'POST', body: { char: ch.id }, requestKey: null }),
      pick: (id, i, on) => window.onceSend(pb, '/api/chests/' + encodeURIComponent(id) + '/pick', { char: ch.id, i, on }),
    } : null,
    // a handout's picture as an address for <img>: an upload through a file token (the phone copy unless big), an art-library
    // picture fetched with the sign-in header (GET /api/art/… needs it) as a data: address (the CSP allows no blob:
    // pictures), kept while the page is open (artPics)
    handoutPic: async (h, big) => {
      if (h.kind === 'art') { if (artPics.has(h.art)) return artPics.get(h.art);
        const r = await fetch('/api/art/' + String(h.art).split('/').map(encodeURIComponent).join('/'), { headers: { Authorization: pb.authStore.token } });
        if (!r.ok) throw new Error('art ' + r.status);
        const blob = await r.blob(), u = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        artPics.set(h.art, u); return u; }
      return pb.files.getURL(h, big ? h.file : h.small, { token: await pb.files.getToken() });
    },
    // a code table's campaign picture (#554): the phone-sized copy through a file token, or '' when it has none.
    // table_pics' rule (#536) answers only to accounts seated at the table or running it
    campaignPic: async tid => {
      const r = await pb.collection('table_pics').getList(1, 1, { filter: pb.filter('table = {:t}', { t: tid }), fields: 'id,collectionId,collectionName,small', requestKey: null });
      const x = r.items[0]; return x && x.small ? pb.files.getURL(x, x.small, { token: await pb.files.getToken() }) : '';
    },
    // custom and homebrew items' own pictures (#637, server/item_image.go, engine §11 loadItemPics): the ones this
    // account may see (item_pics' rule: the table's or the character's people; a DM library item's, #766: the seats of
    // its tables and its gifts' tables. pb.filter quotes a list, so "item ?= {:pics}" can't name them), newest first, each {item, table, small, big}
    // (table: a homebrew item's table, '' for a custom item's; the ☰ Report names it, #934)
    // through one file token; the DM check (may put up homebrew items' pictures); put one up (squared and made small
    // here, as a portrait) or take it down. The server decides who may: these only say what it answered.
    itemPics: visitor ? null : async () => {
      const l = await pb.collection('item_pics').getFullList({ filter: pb.filter('character = {:c} || table.memberships_via_table.character ?= {:c} || homebrew != \'\'', { c: ch.id }), sort: '-updated', fields: 'id,collectionId,collectionName,item,table,file,small', requestKey: null });
      if (!l.length) return [];
      const tok = await pb.files.getToken({ requestKey: null });
      return l.map(x => ({ item: x.item, table: x.table, small: pb.files.getURL(x, x.small, { token: tok }), big: pb.files.getURL(x, x.file, { token: tok }) }));
    },
    // a DM gift's whole description (#766, engine §11 "Read more"): the server says who may read it (the owner, the
    // table's DM side, or anyone signed in who sees the sheet once "Show to party" is on)
    dmGiftText: visitor ? null : id => pb.send('/api/dmgifts/text/' + encodeURIComponent(id), { requestKey: null }).then(r => String((r && r.text) || '')),
    itemPicDm: visitor ? null : () => pb.send('/api/itempic/' + encodeURIComponent(ch.id), { requestKey: null }).then(r => !!(r && r.dm), () => false),
    setItemPic: visitor ? null : async (item, file) => {
      const blob = await shrinkPortrait(file), body = new FormData(); body.append('file', blob, 'item.jpg');
      return pb.send('/api/board/map/itempic/' + encodeURIComponent(ch.id) + '/' + encodeURIComponent(item), { method: 'POST', body, requestKey: null });
    },
    dropItemPic: visitor ? null : item => pb.send('/api/board/map/itempic/' + encodeURIComponent(ch.id) + '/' + encodeURIComponent(item), { method: 'DELETE', requestKey: null }),
    // the Share switch: stored on the character, so every device follows it
    setShare: (on) => pb.collection('characters').update(ch.id, { hide_rolls: !on }).then(r => { ch.hide_rolls = r.hide_rolls; }),
    // the update nudge (engine §21): D&D Beyond's version, read quietly (no retries, no toast); its owner only
    peek: mine ? () => pb.send('/api/ddb/' + ch.ddb_id, { requestKey: null }) : null,
    // ☰ → Sync (engine §21): D&D Beyond's version, read before the window shows what differs and the player picks
    // what to bring in. A busy server (429) is tried again on its own; a toast says so, since the window only shows a spinner.
    read: mine ? () => window.busyRetry(() => pb.send('/api/ddb/' + ch.ddb_id, {}), s => busyToast('{{common.sheetLoad.lotsOfPlayersAre s=' + s + '}}')).then(r => withExtras(pb, r, stored())) : null,
    // adds the always-prepared spells to an answer read without them (the update nudge's peek, engine §21 syncRun)
    extras: mine ? raw => withExtras(pb, raw, stored()) : null,
    // raw: D&D Beyond's character JSON when it was just read (the sync window or the update nudge, engine §21); else
    // it's read now. compact(raw) gives the whole new characters.data: D&D Beyond's version, or (when only some parts
    // were picked, engine §21 syncMerge) the stored character with just those parts replaced. The server takes either.
    // part: only some parts are brought in, so the page's own copy of the character is the base of what's saved.
    // Then the stored copy must still be the one this page opened with: if another device synced since (full or
    // some parts), saving would put this page's older parts back over theirs, so it's refused (independent review,
    // 4 Nov). A whole sync needs no such check: it is D&D Beyond's version, whatever was stored.
    // Not atomic: the read and the update are two requests, so two devices saving some parts within the same second
    // can still both pass. Rare and accepted (review L-b, 4 Nov); the server takes a whole characters.data either way.
    async pull(compact, raw, part) {
      if (!mine) throw new Error('{{common.sheetLoad.onlyTheOwnerCan}}');
      if (part) {
        const now = (await pb.collection('characters').getOne(ch.id, { fields: 'data', requestKey: null })).data || {};
        if (now.syncedAt && (now.syncedAt !== DATA.syncedAt || (now.partAt || '') !== (DATA.partAt || ''))) throw new Error('{{plain:common.sheetLoad.changedElsewhere}}');
      }
      if (!raw) raw = await window.SHEET.read();
      await saveData(pb, ch.id, compact(raw));   // the sync window (§21) shows ✓ and reloads, or its error box says why not
    },
  };
  window.claude = { use: async name => name === 'db' ? sheetDb(pb, ch, me, mine) : null };

  if (!await startEngine(app, fail, packName)) return;
  engineOn = true; if (stuckCheck) stuckCheck();
  // your own character in a D&D Beyond campaign, not verified yet: the small "Verify to join" card (#322)
  if (mine && !fromCopy && ch.campaign && !ch.verified) verifyNudge(pb, ch);
  // your own Private character seated at a table: the board shows others only its name, so say so once (#369)
  if (mine && !fromCopy && (ch.visibility || 'private') === 'private') privateSeatNudge(pb, ch, tablesOnOpen);
  // first open: save the compact copy (window.SHEET.saved settles when it's stored; tests wait on it), then keep the
  // device copy again with that data: the one kept at line ~70 had none yet, so the sheet wouldn't open offline until
  // a second visit online (#163)
  /* global DATA, DDB_INV */   // the engine's compact character and D&D Beyond's own items (without drops made here), defined by engine/main.js
  const firstData = firstSync && typeof DATA === 'object' ? Object.assign({}, DATA, { inventory: (typeof DDB_INV !== 'undefined' ? DDB_INV : DATA.inventory).filter(i => !i.added) }) : null;
  window.SHEET.saved = firstData
    ? saveData(pb, ch.id, firstData).then(() => keepCopy(Object.assign({}, ch, { data: firstData })))
      .catch(e => { if (e && e.tooBig) busyToast(e.message, 15000); })   // (other failures: the next open tries again)
    : Promise.resolve();
})();

// ── Verify to join (#322) ─────────────────────────────────────────────────────────────────────────────────
// ── Gifts between party members (#801; spec: project doc claude/give-items-spec.md; routes: server/pb_hooks/gifts.pb.js) ──
// giftsApi(pb, me, ch, mine) → window.SHEET.gifts, what the engine's Gear tab reads and writes through (engine §11):
//   list: this character's gift rows ({in, out, asks}) as last fetched; people: {character id: name} of the campaign's
//     other characters this account may read (the party read rule: verified, same campaign, not private), for "Given
//     to Pip" and the Give box; as: the viewer's own characters in that campaign, who may ask for an item here;
//     canGive: your own verified character in a campaign. All three kept on this device under the account and the
//     character (dt-gifts-<account>-<character>; wiped with the account's other data, sw-register.js), so the
//     giver's counts and the cards hold offline.
//   load() → the fresh rows (a 404: nobody here may read them, none), the names, stored again; refused or offline: throws.
//   give / take / accept / decline / cancel: the routes. The server decides who may (same campaign from its own record).
//   On your own sheet load() also reads the DM's gifts (#766, /api/dmgifts/char): offers in `in`, marked dm.
function giftsApi(pb, me, ch, mine){
  const KEY = 'dt-gifts-' + me + '-' + ch.id, camp = ch.verified && ch.campaign ? ch.campaign : '';
  let kept = {}; try { kept = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) {}
  const send = (path, method, body) => pb.send('/api/gifts' + path, { method, body, requestKey: null });
  // the ids of the DM's gifts in the list (their Accept and Refuse have their own routes); from the device copy until a load
  let dmIds = new Set(((kept.list || {}).in || []).filter(r => r && r.dm).map(r => r.id));
  const dmSend = (id, what) => pb.send('/api/dmgifts/' + encodeURIComponent(id) + '/' + what, { method: 'POST', requestKey: null });
  const api = { list: kept.list || null, people: kept.people || {}, as: kept.as || [], canGive: !!(mine && camp),
    async load(){
      const [list, dm, chars] = await Promise.all([
        pb.send('/api/gifts/char/' + encodeURIComponent(ch.id), { requestKey: null }).catch(e => { if (e && e.status === 404) return { in: [], out: [], asks: [] }; throw e; }),
        mine ? pb.send('/api/dmgifts/char/' + encodeURIComponent(ch.id), { requestKey: null }).catch(e => { if (e && e.status === 404) return null; throw e; }) : null,
        camp ? pb.collection('characters').getFullList({ filter: pb.filter('campaign = {:c} && verified = true && id != {:id}', { c: camp, id: ch.id }), fields: 'id,name,owner', requestKey: null }).catch(() => null) : []]);
      // a DM's gifts (#766, server/pb_hooks/homebrew.pb.js) join the offers as rows like the party's: no source item
      // (src ''), all of it to take (left), dm marks them for the card's words and their own routes
      dmIds = new Set(((dm || {}).in || []).map(r => r.id));
      list.in = (Array.isArray(list.in) ? list.in : []).concat(((dm || {}).in || []).map(r => Object.assign({}, r, { src: '', dm: true, left: r.state === 'pending' ? r.qty : 0 })));
      api.list = list;
      if (chars) { api.people = Object.fromEntries(chars.map(c => [c.id, String(c.name || '')])); api.as = mine ? [] : chars.filter(c => c.owner === me).map(c => ({ id: c.id, name: String(c.name || '') })); }
      try { localStorage.setItem(KEY, JSON.stringify({ list: api.list, people: api.people, as: api.as })); } catch (_) {}
      return list;
    },
    give: (to, src, qty) => window.onceSend(pb, '/api/gifts', { from: ch.id, src, qty, to }),
    take: (by, src, qty) => window.onceSend(pb, '/api/gifts/take', { by, from: ch.id, src, qty }),
    accept: id => dmIds.has(id) ? dmSend(id, 'accept') : send('/' + encodeURIComponent(id) + '/accept', 'POST'),
    decline: id => dmIds.has(id) ? dmSend(id, 'decline') : send('/' + encodeURIComponent(id) + '/decline', 'POST'),
    cancel: id => send('/' + encodeURIComponent(id), 'DELETE'),
  };
  return api;
}

// Opening your own sheet of a character that's in a D&D Beyond campaign but not verified: a small card at the bottom,
// "Verify to join <campaign>", with the code (POST /api/claim/<id>, the same one until it's used) and Copy. The player
// most likely still has D&D Beyond open in another tab (they just copied the link), so: paste it in Notes there, come
// back, and coming back to this tab checks by itself (POST /api/claim/<id>/check reads D&D Beyond; at most once per
// 10 s, "Checking…" while it does). Verified: the server switches a private sheet to "Campaign only" (auto
// Party, Menno 24 Nov) and the card says so once, with Undo. "Later" hides it for this sheet on this device. Hidden
// while the sync card or a tip card shows (they all sit at the bottom: app.css).
function verifyNudge(pb, ch) {
  const LATER = 'verify-later';
  let later = []; try { later = JSON.parse(localStorage.getItem(LATER)) || []; } catch (_) {}
  if (!Array.isArray(later) || later.includes(ch.id) || !navigator.onLine) return;
  // the campaign's name: the engine's compact character keeps it as a string (engine §1 compact: DATA.campaign)
  const cn = typeof DATA === 'object' && DATA && typeof DATA.campaign === 'string' ? DATA.campaign : '';
  const camp = escHtml(cn || '{{plain:sheet.verify.yourCampaign}}');
  const el = document.createElement('section'); el.id = 'verifynudge'; el.className = 'syncnudge verifynudge'; el.setAttribute('aria-label', '{{attr:sheet.verify.label}}');
  let code = '', busy = false, last = 0, was = '';
  const btns = h => '<div class="snrow">' + h + '</div>';
  const draw = (state, note) => {
    if (state === 'joined') el.innerHTML = '<div class="snbody" role="status"><p><b><span aria-hidden="true">✓</span> {{sheet.verify.joined campaign='+camp+'}}</b></p>'
      + (was ? '<p>{{sheet.verify.shared}}</p>' : '') + '</div>'
      + btns((was ? '<button type="button" class="btn" data-vn="undo">{{sheet.verify.undo}}</button>' : '') + '<button type="button" class="btn primary" data-vn="close">{{sheet.verify.close}}</button>');
    else if (state === 'undone') el.innerHTML = '<div class="snbody" role="status"><p>' + note + '</p></div>' + btns('<button type="button" class="btn primary" data-vn="close">{{sheet.verify.close}}</button>');
    else el.innerHTML = '<div class="snbody"><p><b>{{sheet.verify.title campaign='+camp+'}}</b></p>'
      + '<div class="vncode"><code>' + escHtml(code) + '</code><button type="button" class="btn small" data-vn="copy">{{sheet.verify.copy}}</button></div>'
      + '<p class="small">{{sheet.verify.steps}}</p>'
      + (state === 'checking' ? '<p class="small vnstate" role="status">{{sheet.verify.checking}}</p>' : note ? '<p class="small vnstate" role="status">' + note + '</p>' : '') + '</div>'
      + btns('<button type="button" class="btn" data-vn="later">{{sheet.verify.later}}</button><button type="button" class="btn primary" data-vn="check"' + (state === 'checking' ? ' disabled' : '') + '>{{sheet.verify.check}}</button>');
  };
  const check = async () => {
    if (busy || !code) return; busy = true; last = Date.now(); draw('checking');
    try {
      const r = await pb.send('/api/claim/' + encodeURIComponent(ch.id) + '/check', { method: 'POST', requestKey: null });
      if (r && r.verified) { ch.verified = true; was = r.visibility !== r.was ? r.was : ''; if (r.visibility) ch.visibility = r.visibility; draw('joined');
        if (window.srBoot) window.srBoot('').catch(() => {}); }   // the seat is new: this open sheet is at the table now, not after a reload (#1185)
      else draw('code', '{{plain:sheet.verify.notYet}}');
    } catch (e) { draw('code', escHtml((e && e.status === 429 && e.response && e.response.message) || '{{plain:sheet.verify.failed}}')); }
    busy = false;
  };
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-vn]'); if (!b) return;
    const k = b.dataset.vn;
    if (k === 'copy') { try { await navigator.clipboard.writeText(code); b.textContent = '{{plain:sheet.verify.copied}}'; } catch (_) { const c = el.querySelector('code'); if (c) getSelection().selectAllChildren(c); } }
    else if (k === 'check') check();
    else if (k === 'later') { later.push(ch.id); try { localStorage.setItem(LATER, JSON.stringify(later.slice(-200))); } catch (_) {} done(); }
    else if (k === 'close') done();
    else if (k === 'undo') {
      b.disabled = true;
      try { await pb.collection('characters').update(ch.id, { visibility: was }, { requestKey: null }); ch.visibility = was; draw('undone', '{{plain:sheet.verify.undone}}'); }
      catch (_) { b.disabled = false; busyToast('{{plain:sheet.verify.undoFailed}}'); }
    }
  });
  // back from D&D Beyond (this tab shown again): check by itself
  const back = () => { if (document.visibilityState === 'visible' && code && !ch.verified && !busy && Date.now() - last > 10000) check(); };
  const done = () => { document.removeEventListener('visibilitychange', back); el.remove(); };
  pb.send('/api/claim/' + encodeURIComponent(ch.id), { method: 'POST', requestKey: null }).then(r => {
    if (!r || !r.code || ch.verified) return;
    code = r.code; draw('code'); document.body.appendChild(el); document.addEventListener('visibilitychange', back);
  }, () => {});   // offline or refused: no card this time
}

// ── A Private sheet at a table (#369, Menno 26 Nov) ─────────────────────────────────────────────────────────
// A Private character can sit at a table, but the map board then shows the others (the table, its screen, a stream,
// the DM) only its name: no picture, HP or conditions (server/pb_hooks/board_hooks.js seatOf). Opening your own Private
// sheet while it sits at a table: a small card at the bottom says so, with the two ways to share it ("Campaign only",
// "Public"), or "Later" (hidden for this sheet on this device). Never on a sheet at no table.
function privateSeatNudge(pb, ch, tables) {
  const LATER = 'private-seat-later';
  let later = []; try { later = JSON.parse(localStorage.getItem(LATER)) || []; } catch (_) {}
  if (!Array.isArray(later) || later.includes(ch.id) || !navigator.onLine) return;
  tables().then(r => {
    if (!r || !Array.isArray(r.tables) || !r.tables.length || (ch.visibility || 'private') !== 'private' || document.getElementById('privnudge')) return;
    const el = document.createElement('section'); el.id = 'privnudge'; el.className = 'syncnudge verifynudge'; el.setAttribute('aria-label', '{{attr:sheet.privSeat.label}}');
    el.innerHTML = '<div class="snbody"><p><b>{{sheet.privSeat.title}}</b></p><p class="small">{{sheet.privSeat.why}}</p></div>'
      + '<div class="snrow"><button type="button" class="btn" data-pv="later">{{sheet.privSeat.later}}</button>'
      + '<button type="button" class="btn" data-pv="public">{{sheet.privSeat.public}}</button>'
      + '<button type="button" class="btn primary" data-pv="party">{{sheet.privSeat.party}}</button></div>';
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-pv]'); if (!b) return;
      const k = b.dataset.pv;
      if (k === 'later') { later.push(ch.id); try { localStorage.setItem(LATER, JSON.stringify(later.slice(-200))); } catch (_) {} el.remove(); return; }
      el.querySelectorAll('button').forEach(x => { x.disabled = true; });
      try { await pb.collection('characters').update(ch.id, { visibility: k }, { requestKey: null }); ch.visibility = k;
        el.innerHTML = '<div class="snbody" role="status"><p>{{sheet.privSeat.done}}</p></div><div class="snrow"><button type="button" class="btn primary" data-pv="later">{{sheet.privSeat.close}}</button></div>'; }
      catch (_) { el.querySelectorAll('button').forEach(x => { x.disabled = false; }); busyToast('{{plain:sheet.privSeat.failed}}'); }
    });
    document.body.appendChild(el);
  }, () => {});   // offline or refused: no card this time
}

// ── Always-prepared spells (D&D Beyond's character answer leaves them out) ────────────────────────────────
// A 2024 Life Domain Cleric's Aid, Bless, Cure Wounds and Lesser Restoration, a Paladin's oath spells: D&D Beyond's
// own sheet reads them separately, by subclass and class level. withExtras(pb, raw, stored) does the same through our
// server (GET /api/ddb/spells/{subclass id}/{level}, server/pb_hooks/ddb_utils.js alwaysPrepared) for each class with a
// subclass, at the same time, and adds what comes back as raw.data.dtAlwaysPrepared = [{characterClassId, spells}];
// compact() (engine §1) puts them on the Spells tab as always prepared. Returns raw, never fails. These reads are
// optional, so a busy server (429) is not waited for (busyRetry could hold the first open for minutes: review, 8 Nov):
// a read that fails in any way (busy, offline, an 8 s timeout, D&D Beyond down) gives
// {characterClassId, failed: true, keep}: keep is that class's always-prepared spells from the stored character
// (stored: its compact DATA, null on a first open), which compact() keeps as they are, so a sync never shows them as
// removed just because the read failed (independent review M1, 8 Nov). Done once per answer. At most 6 classes.
async function withExtras(pb, raw, stored) {
  const d = raw && raw.data;
  if (!d || typeof d !== 'object' || Array.isArray(d.dtAlwaysPrepared)) return raw;
  const subs = (Array.isArray(d.classes) ? d.classes : []).filter(c => c && c.subclassDefinition && /^\d{1,10}$/.test(String(c.subclassDefinition.id))
    && +c.level >= 1 && +c.level <= 20).slice(0, 6);
  const had = (stored && Array.isArray(stored.spells) ? stored.spells : []).filter(x => x && x.always && !x.granted && typeof x.name === 'string');
  d.dtAlwaysPrepared = await Promise.all(subs.map(c => pb.send('/api/ddb/spells/' + c.subclassDefinition.id + '/' + Math.floor(+c.level), { requestKey: null, signal: timeout(8000) })
    .then(r => ({ characterClassId: c.id, spells: r && Array.isArray(r.data) ? r.data : [] }),
      () => ({ characterClassId: c.id, failed: true, keep: had.filter(x => x.from === (c.definition && c.definition.name)) }))));
  return raw;
}

// A short message at the top of the sheet (the sheet's .toast style), replacing the previous one; gone after ms (6 s).
function busyToast(text, ms) {
  document.querySelectorAll('.toast.busy').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast busy'; t.setAttribute('role', 'status'); t.textContent = text;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms || 6000);
}

// ── Saving the character (characters.data) ──────────────────────────────────────────────────────────────────
// The server stores it up to DATA_BYTES (UTF-8; migration 1763400000: 512 KB). The engine's compact() keeps it well under that
// (engine §1 fitData), but a huge character can still be too big: then, instead of the server's "Failed to update
// record", the error says so plainly (sync window, engine §21; the first open's toast). e.tooBig marks it.
// Checked here before sending, and the server's own size refusal is read the same way (independent review M1, 4 Nov).
const DATA_BYTES = 524288;
// is this the server refusing a field for its size? (PocketBase's validation codes for a JSON field's maxSize)
const sizeRefusal = e => !!e && /json_size|size_limit|max_size|maximum allowed json size/i.test(JSON.stringify((e.response && e.response.data) || e.data || {}));
async function saveData(pb, id, data) {
  const big = () => Object.assign(new Error('{{plain:common.sheetLoad.tooBig}}'), { tooBig: true });
  if (new TextEncoder().encode(JSON.stringify(data)).length > DATA_BYTES) throw big();
  try { return await pb.collection('characters').update(id, { data }); }
  catch (e) { if (sizeRefusal(e)) throw big(); throw e; }
}

// ── Play a copy (?copy=1) ──────────────────────────────────────────────────────────────────────────────────
// A private copy of a sheet someone shares with you, to play it as your own (also offline) without touching theirs.
// It lives on this device only and never syncs: the character data is a snapshot in localStorage
// copy-<handle>-<D&D Beyond id> = {v:1, of: <original's record id>, handle, ddb_id, name, pack, data, copiedAt}, and
// the tracker and notes are the engine's own on-device ones, under keys ending "-copy-<of>" (STORE_SFX, engine §2).
// Why on the device and not a server record: no server change is needed, a record would clash with the server's
// one-character-per-account rule (UNIQUE owner + ddb_id), and the server's hooks always fetch D&D Beyond.
// Nothing can reach the server from a copy: window.claude is never set, so the engine has no db (DB stays null) and
// keeps everything in localStorage, the way the try-out sheets do. The address keeps ?copy=1 (history.replaceState).
// Skipped on purpose: the offline alias (sheet-at-), the record copies (sheet-cache-) and the home page's last sheet.
const COPY_MAX = 10;   // copies per device: 30–120 KB each, out of the ~5 MB a phone gives the whole site
const COPY_RE = /^copy-[a-z0-9_-]{3,20}-\d{4,12}$/;
// the snapshot key of the copy of handle's sheet of D&D Beyond character ddb
const copyKey = (handle, ddb) => 'copy-' + handle + '-' + (+ddb);
// the snapshot at key (null when there's none, or it isn't one)
function readCopy(key) {
  try { const c = JSON.parse(localStorage.getItem(key)); return c && c.v === 1 && c.of && c.data && c.data.id ? c : null; } catch (_) { return null; }
}
// every copy on this device, oldest first: [{key, copy}]
function copies() {
  let keys = []; try { keys = Object.keys(localStorage); } catch (_) {}
  return keys.filter(k => COPY_RE.test(k)).map(key => ({ key, copy: readCopy(key) })).filter(x => x.copy)
    .sort((a, b) => (a.copy.copiedAt || 0) - (b.copy.copiedAt || 0));
}
// save a snapshot; false when the device is full (or storage is blocked)
function saveCopy(key, c) { try { localStorage.setItem(key, JSON.stringify(c)); return true; } catch (_) { return false; } }
// forget a copy: its snapshot and every tracker and notes key of it (they all contain "-copy-<of>")
function dropCopy(key, of) {
  try { localStorage.removeItem(key); Object.keys(localStorage).filter(k => k.includes('-copy-' + of)).forEach(k => localStorage.removeItem(k)); } catch (_) {}
}
// HTML-escape a name for the loading card (the engine's esc isn't loaded yet)
const escHtml = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The device already holds COPY_MAX copies: offer, on the loading card, to delete the oldest. Resolves true to go
// ahead; the other choice is a link back to the shared sheet (back), so the promise just never resolves then.
function askDropOldest(app, oldest, back) {
  return new Promise(ok => {
    app.innerHTML = '<div class="boot"><p>{{common.copy.tooMany n=' + COPY_MAX + '}}</p><p><button class="btn primary" data-go>{{common.copy.deleteOldest name=' + escHtml(oldest.name || '?') + '}}</button></p><p><a href="">{{common.copy.backToShared}}</a></p></div>';
    app.querySelector('.boot a').href = back;
    app.querySelector('[data-go]').addEventListener('click', () => ok(true), { once: true });
  });
}

// Open the copy of the sheet at route ([, handle, D&D Beyond id]): made first when this device has none (from the
// shared sheet as it is now); otherwise, when online, a check that the original is still shared with you (if not, the
// copy is deleted: it was only ever a way to play a sheet you may see). A network error or a slow server doesn't
// stop it, so a copy opens offline (the service worker keeps sheet.html, its scripts, the engine and the pack).
async function playCopy(pb, me, route, app, fail, offline, quick) {
  const [, handle, ddb] = route, key = copyKey(handle, ddb), original = '/' + handle + '/' + (+ddb);
  if (location.pathname + location.search !== original + '?copy=1') history.replaceState(null, '', original + '?copy=1');
  let copy = readCopy(key);
  if (copy && navigator.onLine) {
    // only the id comes back (a whole record is up to 120 KB); h + d name the link, as in findSheet
    try { await pb.collection('characters').getOne(copy.of, Object.assign({ fields: 'id', query: { h: handle, d: +ddb } }, quick(5000))); }
    catch (e) { if (e && (e.status === 403 || e.status === 404)) { dropCopy(key, copy.of); return fail('{{common.copy.noLongerShared}}'); } }
  }
  if (!copy) {
    let ch;
    try { ch = await findSheet(pb, me, route, quick(8000)); }
    catch (e) { return fail(e && e.status === 429 ? '{{common.sheetLoad.tooBusy}}' : offline(e) ? '{{common.copy.offlineNoCopy}}' : '{{common.sheetLoad.thatCharacterIsnT}}'); }
    if (ch.owner === me) { location.replace(original); return; }   // your own sheet: just play it
    if (!ch.data || !ch.data.id) return fail('{{common.sheetLoad.thisCharacterHasnT}}');
    const all = copies();
    if (all.length >= COPY_MAX) { await askDropOldest(app, all[0].copy, original); dropCopy(all[0].key, all[0].copy.of); }
    copy = { v: 1, of: ch.id, handle: ch.handle, ddb_id: ch.ddb_id, name: ch.name, pack: ch.pack, data: ch.data, copiedAt: Date.now() };
    if (!saveCopy(key, copy)) return fail('{{common.copy.full}}');
  }
  let packName, pid; try { ({ packName, pid } = await loadPack(copy.pack)); } catch (_) { return fail('{{common.sheetLoad.couldnTOpenThe}}'); }   // as above (#86)
  putData(pid, copy.data);
  window.pageTitle(copy.name ? '{{plain:common.copy.pageTitle name='+window.possessive(copy.name) + '}}' : '{{plain:common.sheetLoad.pageTitleNoName}}');
  // What the engine reads (§02, §03, §13, §18): your own sheet as far as it can tell (mine), no sync and no party log
  // (trial), its own storage keys (copy) and the banner's details (copyOf). No window.claude, so no db.
  window.SHEET = {
    copy: copy.of, mine: true, trial: true, partyLog: false, character: { id: 'copy-' + copy.of },
    copyOf: { name: copy.name, handle: copy.handle, copiedAt: copy.copiedAt, original },
    async pull() { throw new Error('{{plain:common.copy.neverSyncs}}'); },
    // Recopy… (banner, §13): the original's data as it is now; a new syncedAt starts the tracker over (§3), the same
    // one keeps it. Errors are thrown to the banner, which says so.
    async recopy() {
      let ch;
      try { ch = await findSheet(pb, me, route, quick(8000)); }
      catch (e) { throw new Error(e && (e.status === 403 || e.status === 404) ? '{{plain:common.sheetLoad.thatCharacterIsnT}}' : offline(e) ? '{{plain:common.copy.recopyOffline}}' : (e && e.message) || String(e)); }
      if (!ch.data || !ch.data.id) throw new Error('{{plain:common.sheetLoad.thisCharacterHasnT}}');
      if (ch.id !== copy.of) dropCopy(key, copy.of);   // the owner removed and added it again: the old keys would be orphans
      if (!saveCopy(key, { v: 1, of: ch.id, handle: ch.handle, ddb_id: ch.ddb_id, name: ch.name, pack: ch.pack, data: ch.data, copiedAt: Date.now() })) throw new Error('{{plain:common.copy.full}}');
      location.reload();
    },
    // Delete copy (banner, §13): gone from this device, back to the original
    drop() { dropCopy(key, copy.of); location.href = original; },
  };
  await startEngine(app, fail, packName);
}

// ── Not a Public sheet (#548) ───────────────────────────────────────────────────────────────────────────
// A signed-out visitor on a sheet link the server won't show them (Private, Campaign only, or no such sheet: one 404
// for all, so a link can't tell which): say so, with a way to sign in that comes back here.
function notShared(app) {
  app.innerHTML = '<div class="boot"><p>{{common.sheetLoad.notPublic}}</p><p><a class="btn primary" href="">{{common.sheetLoad.signInToOpen}}</a></p></div>';
  app.querySelector('.boot a').href = '/?next=' + encodeURIComponent(location.pathname);
}

// ── Helpers ────────────────────────────────────────────────────────────────────────────────────────────────
// The pack a record (or a copy) names: {packName, pid}, pid being the id of the data element the engine reads.
// A record can still name a pack that has since been removed: it gets the bare one until the server resets it.
async function loadPack(name) {
  let packName = /^[a-z0-9-]+$/.test(name || '') ? name : 'bare', packRes = await fetch(withV('/packs/' + packName + '.js'));
  if (!packRes.ok && packName !== 'bare') { packName = 'bare'; packRes = await fetch(withV('/packs/bare.js')); }
  const packSrc = await packRes.text();
  return { packName, pid: (packSrc.match(/\bid:\s*["']([a-z0-9-]+)["'],\s*theme:/) || [])[1] || 'sheet' };
}
// The character data goes into the page where the engine looks for it (§02); "<" escaped so it can't end the script.
function putData(pid, payload) {
  const dj = document.createElement('script');
  dj.type = 'application/json'; dj.id = pid + '-data'; dj.textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
  document.body.appendChild(dj);
}
// Load the engine: themes → classes → pack → main; resolves false when a script didn't load. A script that doesn't
// load (bad connection, a deploy mid-way) or an engine that stops before drawing the sheet: say so with a way out,
// instead of leaving "Opening your sheet…" up forever.
// ── Own portraits (#83; server: server/portrait.go) ──────────────────────────────────────────────
// portraitUrl: a character's own picture, fetched once with a file token and kept for the life of the page as a data:
// address. The token lasts a few minutes and the server lets browsers keep the file only 10 minutes, so a plain
// address would stop working when the crest is drawn again later in a long session. opts: request options (a time
// limit).
async function portraitUrl(pb, rec, opts) {
  const token = await pb.files.getToken(Object.assign({}, opts));
  const res = await fetch(pb.files.getURL(rec, rec.portrait, { token }), { signal: opts && opts.signal });
  if (!res.ok) throw new Error('portrait ' + res.status);
  const blob = await res.blob();
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
}
// shrinkPortrait: a big photo made small before it's sent: the middle square, at most 1024 × 1024 px, as a JPEG, drawn
// upright (browsers apply the photo's rotate tag when they decode it). Saves the upload time and data on a phone; the
// server still decodes, crops, resizes and re-encodes whatever arrives, so this is only a convenience. A file the
// browser can't draw (an iPhone HEIC in some browsers) is sent as it is, and the server says why it's refused.
async function shrinkPortrait(file) {
  try {
    const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), out = Math.min(1024, side);
    const c = document.createElement('canvas'); c.width = c.height = out;
    const g = c.getContext('2d'); g.fillStyle = '#eee4cf'; g.fillRect(0, 0, out, out);   // the server's parchment (transparent parts)
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out); bmp.close && bmp.close();
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
    if (blob && blob.size) return blob;
  } catch (_) {}
  return file;
}
// sendPortrait: shrinks and uploads; a failure is PocketBase's own error (web/uploader.js turns it into the message).
async function sendPortrait(pb, id, file) {
  const body = new FormData(); body.append('file', await shrinkPortrait(file), 'portrait.jpg');
  return pb.send('/api/portrait/' + encodeURIComponent(id), { method: 'POST', body, requestKey: null });
}

async function startEngine(app, fail, packName) {
  const stuck = () => { if (app.querySelector('.boot')) fail('{{common.sheetLoad.couldnTOpenThe}}'); };
  try { for (const src of ['/engine/themes.js', '/engine/classes.js', '/packs/' + packName + '.js', '/engine/main.js']) await loadScript(withV(src)); }
  catch (_) { stuck(); return false; }
  setTimeout(stuck, 10000);
  return true;
}
// The character record for this address. /<D&D Beyond id> is "my copy": when there isn't one yet, it's added
// (the server checks the character is public, like ➕ Add on the home page). No route match throws {status: 404}.
// Why the query {h, d}: public sheets are link-only. The server lists someone else's public character only when the
// request names the exact link (handle + D&D Beyond id), so nobody can list every public sheet. Sent always (also for
// your own and party sheets): the rule ignores it there.
// opts: extra request options for the lookups (a time limit: see quick() above); the create has none, since it may
// have to wait its turn (busyRetry).
async function findSheet(pb, me, route, opts) {
  if (!route) throw { status: 404 };
  const [, handle, ddb] = route, col = pb.collection('characters');
  if (handle) return col.getFirstListItem(pb.filter('handle = {:h} && ddb_id = {:d}', { h: handle, d: +ddb }), Object.assign({ query: { h: handle, d: +ddb } }, opts));
  try { return await col.getFirstListItem(pb.filter('owner = {:o} && ddb_id = {:d}', { o: me, d: +ddb }), Object.assign({}, opts)); }
  catch (e) { if (e && e.status === 404) return window.busyRetry(() => col.create({ ddb_id: +ddb, owner: me, visibility: 'private', data: {} })); throw e; }
}

// An "offline" bar while there's no connection. Back online, the tracker is saved to the server again
// (the engine's save(), if it has loaded). weak(on): the "weak connection" wording, shown even though the device
// says it's online (the sheet came from this device's copy because the server didn't answer in time).
// unsent: the device is online but the server keeps failing (5xx, 429 or no answer), so a tracker change or a note
// waits on this device and is tried again by itself (#74: the engine's pushPlay and the note queue in sheetDb, which
// say so with a 'dt-unsent' event, { what: 'play' | 'notes', on }): the "isn't saving" wording until both are sent.
function offlineBadge() {
  const b = document.createElement('div'); b.className = 'offline'; b.setAttribute('role', 'status'); let weak = false;
  const unsent = new Set();
  // the bar lines up with the header's content (like the staging bar), and while it shows, --offbar (its height and a
  // gap) is room at the top of the sticky header, under the bar (Menno, 1 Nov: the floating pill covered the name)
  const fit = () => {
    const h = document.querySelector('.top .wrap'), root = document.documentElement.style;
    if (h) { const r = h.getBoundingClientRect(), cs = getComputedStyle(h), pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
      b.style.left = (r.left + pl) + 'px'; b.style.right = Math.max(0, innerWidth - r.right + pr) + 'px'; }
    root.setProperty('--offbar', b.hidden ? '0px' : (b.offsetHeight + 12) + 'px');
  };
  // stale: on an old copy past its reload cap, with writes held (the boot code above): a message and a Reload
  // button, shown until the page goes, online or not. Built once (a rebuilt role=alert would be read out again).
  // signin: signed out while the sheet is open, with writes held ('dt-signin' from sheetDb, #390): a message and a
  // Sign in button, shown until the page goes. The button checks the login once more; still gone, it signs out here
  // (forcedOut keeps the unsent changes) and opens sign-in, which comes back to this sheet; that sends what waited.
  // paused: live updates have been missing 15 s while online ('dt-live' from keepLive, web/sw-register.js; the site's
  // live cap, #663): the lowest of the messages, gone by itself once they're back
  // lost: the device says it's online but nothing has answered (hearAnswers below, #1216): the offline message
  let stale = false, signin = false, paused = false, lost = false;
  const set = () => {
    if (signin && !stale) { if (!b.classList.contains('signin')) { b.classList.add('signin'); b.setAttribute('role', 'alert'); b.textContent = '';
      const t = document.createElement('span'), btn = document.createElement('button');
      t.textContent = '{{plain:common.sheetLoad.signInToSave}}'; btn.type = 'button'; btn.className = 'offre'; btn.textContent = '{{plain:common.sheetLoad.signInButton}}';
      // (signed in again in another tab meanwhile: the login holds, so this tab just reloads and sends what waited)
      btn.onclick = async () => { const pb = window.SHEET && window.SHEET.pb;
        try { if (pb) { await loginCheck(pb); location.reload(); return; } } catch (_) {}
        try { window.forcedOut(pb); } catch (_) {} location.href = '/?next=' + encodeURIComponent(location.pathname + location.search); };
      b.append(t, btn); }
      b.hidden = false; requestAnimationFrame(fit); return; }
    if (b.classList.contains('signin')) { b.classList.remove('signin'); b.setAttribute('role', 'status'); }
    if (stale) { if (!b.classList.contains('stale')) { b.classList.add('stale'); b.setAttribute('role', 'alert'); b.textContent = '';
      const t = document.createElement('span'), btn = document.createElement('button');
      t.textContent = '{{plain:common.sheetLoad.staleNotSaving}}'; btn.type = 'button'; btn.className = 'offre'; btn.textContent = '{{plain:common.sheetLoad.staleReload}}';
      btn.onclick = () => location.reload(); b.append(t, btn); }
      b.hidden = false; requestAnimationFrame(fit); return; }
    if (b.classList.contains('stale')) { b.classList.remove('stale'); b.setAttribute('role', 'status'); }
    const online = navigator.onLine && !(lost && !weak), failing = online && unsent.size, quiet = online && !weak && !failing;
    b.textContent = failing ? '{{plain:common.sheetLoad.serverNotSaving}}' : online && weak ? '{{plain:common.sheetLoad.slowShowingSaved}}'
      : online ? '{{plain:common.sheetLoad.livePaused}}' : '{{plain:common.sheetLoad.offlineChangesAreKept}}';
    b.hidden = quiet && !paused; requestAnimationFrame(fit); };
  addEventListener('resize', () => requestAnimationFrame(fit));
  setTimeout(fit, 600);   // once the sheet (and its header) is drawn
  window.addEventListener('offline', set);
  window.addEventListener('dt-signin', () => { signin = true; set(); });
  window.addEventListener('dt-live', e => { paused = !(e.detail && e.detail.on); if (!paused) lost = false; set(); });
  window.addEventListener('dt-unsent', e => { const d = e.detail || {}, had = unsent.size; if (d.on) unsent.add(d.what); else unsent.delete(d.what); if (!had !== !unsent.size) set(); });
  window.addEventListener('online', () => { lost = false; set(); try { if (typeof save === 'function') save(); } catch (_) {} });
  set(); document.body.appendChild(b);
  return { weak(on) { weak = !!on; set(); }, stale(on) { stale = !!on; set(); }, lost(on) { if (lost !== !!on) { lost = !!on; set(); } } };
}
// Wifi that is connected but dead (#1216): the browser still says "online", so no event comes. The sheet listens to the
// requests it makes anyway: one that is 10 s without an answer, with no other answer since it left, counts as offline;
// any answer at all, a refusal too, takes that back. It asks nothing extra. Not judged: requests that may take long by
// themselves (a D&D Beyond sync, a picture going up), and ones the page was hidden
// during or whose 10 s ended late (a locked phone, a laptop asleep). A request that fails
// at once isn't judged either (the "isn't saving" words are for that); one the sheet gives up on is still unanswered.
function hearAnswers(pb, badge) {
  let heard = 0, hid = 0;
  document.addEventListener('visibilitychange', () => { hid = Date.now(); });
  pb.beforeSend = (url, options) => {
    const go = options.fetch || window.fetch, at = Date.now();
    const long = /\/api\/(?:ddb|claim)\//.test(url) || options.body instanceof FormData;
    const timer = long ? 0 : setTimeout(() => { if (heard < at && hid < at && !document.hidden && Date.now() - at < 15000) badge.lost(true); }, 10000);
    options.fetch = (u, o) => go.call(window, u, o).then(r => { clearTimeout(timer); heard = Date.now(); badge.lost(false); return r; },
      e => { if (!(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) clearTimeout(timer); throw e; });
    return { url, options };
  };
}
// An AbortSignal that fires after ms (AbortSignal.timeout where the browser has it: Safari before 16 doesn't).
function timeout(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal;
}
// Load one script and wait for it; rejects when it fails to load.
function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src)); document.body.appendChild(s); });
}

// ── The db stand-in ────────────────────────────────────────────────────────────────────────────────────────
// The subset of claude.ai's db the engine uses, on PocketBase:
//   doc('play/<pack>') .set(state) .get() .onSnapshot(cb)   → collection "play" (one record per character)
//   collection('notes') .doc() .onSnapshot(cb)               → collection "notes", scope "own"
//   collection('partynotes') .doc() .onSnapshot(cb)          → collection "notes", scope "party", this campaign
//   doc('notes/<id>') / doc('partynotes/<id>') .update(patch, was) .delete(was)
// Snapshots are re-sent on PocketBase realtime events. Built once per page (SHEET_DB).
// Every read and subscription of this character's play / notes carries query {c: <character record id>}: the server
// lets a non-owner read the tracker and notes of a link-only public sheet only when the request names the character
// (see findSheet). Harmless for owners and party members, so it is always sent.
let SHEET_DB = null;
// Build (or return) the db stand-in for character ch. me = the signed-in user id, mine = it's their own sheet.
function sheetDb(pb, ch, me, mine) {
  if (SHEET_DB) return SHEET_DB;
  const byChar = pb.filter('character = {:c}', { c: ch.id });
  // the query every play / notes read sends (above); a new object each time, because the SDK adds the call's own
  // options (filter, sort…) into the query object it is given, so a shared one would carry them to the next call
  const Q = () => ({ c: ch.id });
  // a new record id: 15 random characters from a–z0–9, PocketBase's id format (so offline notes keep their id)
  const id15 = () => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; return Array.from(crypto.getRandomValues(new Uint8Array(15)), x => a[x % 36]).join(''); };
  // only the note fields a player writes; the server sets the rest
  const noteFields = n => { const o = {}; ['text', 'kind', 'done', 'at', 'session', 'stitle'].forEach(k => { if (k in n) o[k] = n[k]; }); return o; };

  // Signed out while the sheet is open (#390: the login expired, or was ended elsewhere). PocketBase then doesn't
  // answer 401: the save is simply refused (a new note 400, an edit or the tracker 404, as for a guest). Taken as a
  // refusal, the note queue moved the notes to note-failed and the tracker stopped trying, both with the "isn't saving"
  // bar gone. So a refused write first asks once whether the login still holds (one authRefresh, not again within a
  // minute of a good one): refused too (loginGone) → held: nothing more is sent, every change stays on this device
  // (queued notes, the tracker marked unsent), and the "Sign in to keep saving" bar shows until the page goes ('dt-signin',
  // heard by offlineBadge). After signing in again, the same account's sheet sends them (forcedOut keeps unsent changes).
  // authGone(e) → 'held' (signed out), 'retry' (the check itself didn't get through: try the write again later) or ''
  // (the login is fine: a real refusal).
  let held = false, loginOkAt = 0;
  const authGone = async e => {
    if (held) return 'held';
    if (!e || ![400, 401, 403, 404].includes(e.status)) return '';
    if (Date.now() - loginOkAt < 60000) return '';
    try { await loginCheck(pb); loginOkAt = Date.now(); return ''; }
    catch (e2) {
      if (!window.loginGone(e2)) return e2 && e2.status && e2.status < 500 && e2.status !== 429 ? '' : 'retry';
      held = true; try { dispatchEvent(new CustomEvent('dt-signin')); } catch (_) {}
      return 'held'; }
  };
  // what play.set throws while held: a refusal (not retried), so the engine keeps the change marked unsent
  const heldErr = () => Object.assign(new Error('signed_out'), { status: 401, held: true });

  // The tracker: one "play" record per character. playId is found on first use. sent holds the last few trackers this
  // page saved, so onSnapshot can skip the realtime echo of our own saves: an old echo that arrives after a newer save
  // would otherwise look like another device going back in time. Other devices' saves always come through, even
  // while one of ours is on its way (the engine merges them field by field, see save() and takeRemote()).
  let playId = null;
  const sent = [];
  // The record's version (rev, #29): the one the last read or save saw. A save sends it, and the server refuses it
  // (409) when another device saved since; the engine then reads again, merges and sends again (§3 pushPlay). Only sent
  // when the record read had one, so an older server (without the field) gets saves as before.
  let rev = null;
  const seen = r => { rev = r && typeof r.rev === 'number' ? r.rev : null; };
  // a refused save: thrown to the engine with .stale, so pushPlay knows to read, merge and try again
  const stale = () => Object.assign(new Error('play_stale'), { stale: true });
  // a refused tracker save: signed out → the held error; the check didn't get through → a network error (tried again)
  const signedOutErr = async e => { const a = await authGone(e); return a === 'held' ? heldErr() : a === 'retry' ? Object.assign(new Error('auth_check'), { status: 0 }) : e; };
  // Realtime on the one play record (topic play/<id>), not play/*: with a wildcard the server checks every page
  // subscribed to play/* against every save anyone makes, which grows with players × saves. The record id is known
  // once the first read finds it, or once the owner's first save creates it (the engine saves at once when there is
  // none, see bootStore in §17). Until then there is nothing to watch: a shared sheet whose owner never saved a
  // tracker shows D&D Beyond's numbers and picks up the first tracker on the next open.
  // A refused subscribe (the site's live cap, #663) isn't tried again here: the listener waits and goes live with the
  // next connect (keepLive, web/sw-register.js), and that connect reads the record again (onSnapshot's PB_CONNECT).
  let onRemote = null, watching = null, unwatch = null, refused = null;
  const watch = id => {
    if (!id || !onRemote || watching === id || !me) return;   // a signed-out visitor gets the tracker as it was when opened (#548)
    if (unwatch) { unwatch(); unwatch = null; }
    watching = id;
    const s = window.liveSub(pb, () => pb.collection('play').subscribe(id, ev => { if (onRemote) onRemote(ev); }, { query: Q() }));
    unwatch = s.stop; if (refused) refused(s.ready);
  };
  const play = {
    // save the tracker (creates the record the first time); does nothing on someone else's sheet
    async set(state) {
      if (!mine) return;                                    // shared sheets are read-only
      if (held) throw heldErr();
      sent.push(JSON.stringify(state)); if (sent.length > 5) sent.shift();
      const find = async () => { try { const r = await pb.collection('play').getFirstListItem(byChar, { requestKey: null, query: Q() }); playId = r.id; seen(r); } catch (_) {} };
      if (!playId) await find();
      if (playId) {
        try { seen(await pb.collection('play').update(playId, rev === null ? { state } : { state, rev }, { requestKey: null })); }
        catch (e) { if (e && e.status === 409) throw stale(); throw await signedOutErr(e); }
      } else {
        // the first save creates the record; if another device created it in the same moment (one per character), this
        // one is refused: find that record and let the engine merge and save again as an update
        try { const r = await pb.collection('play').create({ character: ch.id, state }, { requestKey: null }); playId = r.id; seen(r); }
        catch (e) { if (e && e.status === 400) { await find(); if (playId) throw stale(); } throw await signedOutErr(e); }
      }
      watch(playId);
    },
    // the stored tracker right now, as a snapshot (exists: false when there is none). The engine reads it just before
    // each save, to merge in what other devices saved since. A network error is thrown.
    async get() {
      let r = null;
      try { r = playId ? await pb.collection('play').getOne(playId, { requestKey: null, query: Q() }) : await pb.collection('play').getFirstListItem(byChar, { requestKey: null, query: Q() }); }
      catch (e) { if (!e || e.status !== 404) throw e; }
      if (r) { playId = r.id; seen(r); watch(playId); }
      return { exists: !!r, data: () => (r ? r.state : null), metadata: { hasPendingWrites: false } };
    },
    // send the stored tracker now (exists: false when there is none) and again whenever another device saves one;
    // returns an unsubscribe function
    onSnapshot(cb, err) {
      const emit = r => cb({ exists: !!r, data: () => (r ? r.state : null), metadata: { hasPendingWrites: false } });
      onRemote = ev => {
        if (ev.action === 'delete' || !ev.record || ev.record.character !== ch.id) return;
        if (sent.includes(JSON.stringify(ev.record.state))) return;   // our own echo
        emit(ev.record);
      };
      pb.collection('play').getFirstListItem(byChar, { query: Q() }).then(r => { playId = r.id; watch(playId); emit(r); })
        .catch(e => (e && e.status === 404 ? emit(null) : err && err(e)));
      // a reconnect (#663): what another device saved while the live connection was down came as no event, so the record
      // is read again and goes through onRemote like one (our own last save is still skipped as an echo). Not on the
      // first connect, the start (the read above), unless the subscription was refused then.
      const ready = new Promise(ok => { refused = ok; });   // watch() hands its subscription's answer on
      const stop = me ? window.onReconnect(pb, () => { if (playId && onRemote) pb.collection('play').getOne(playId, { requestKey: null, query: Q() })
        .then(r => { if (onRemote) onRemote({ action: 'update', record: r }); }, () => {}); }, ready) : null;
      return () => { onRemote = null; watching = null; if (unwatch) { unwatch(); unwatch = null; } if (stop) stop(); };
    },
  };

  // Offline: note writes wait in a queue on this device (in order) and go out when the connection is back.
  // net(e): the error is a network problem (no status) or the server being busy or down (429, 5xx: #74, the #68
  // report's point 5), not a refusal: the write waits in the queue too, instead of the note going back in the box.
  const QKEY = 'note-queue-' + ch.id, net = e => !navigator.onLine || !e || !e.status || e.status === 429 || e.status >= 500;
  // Online but the server failing: the queue is tried again by itself after 10 s, 30 s, 60 s, then every 60 s (the
  // `online` event never fires for this), and the "isn't saving" bar shows until it is empty ('dt-unsent', heard by offlineBadge).
  const RETRY_MS = [10000, 30000, 60000]; let retryTimer = null, retryStep = 0;
  const unsentBar = on => { try { dispatchEvent(new CustomEvent('dt-unsent', { detail: { what: 'notes', on } })); } catch (_) {} };
  const retryLater = () => { clearTimeout(retryTimer); const ms = RETRY_MS[Math.min(retryStep, RETRY_MS.length - 1)]; retryStep++;
    retryTimer = setTimeout(() => { retryTimer = null; flush(); }, ms); unsentBar(true); };
  const retryDone = () => { clearTimeout(retryTimer); retryTimer = null; retryStep = 0; unsentBar(false); };
  // the queue in localStorage: read, add one write, run one write. Every queued write carries its own id (qid, #390):
  // the sheet can be open in two tabs that share this queue, so a sent write is taken off by its id, never as "the
  // first one" (which, after the other tab's flush, can be a write nobody sent yet). A write queued by an older page
  // has none: it gets one before it is sent (flushQueue).
  const queue = () => { try { return JSON.parse(localStorage.getItem(QKEY)) || []; } catch (_) { return []; } };
  const qid = op => { if (!op.qid) op.qid = id15(); return op; };
  // a device too full to queue a write (#103, #69's review): the sheet says the device is full (the engine's deviceFull,
  // once a visit) and the storage error goes to the engine, which shows the note as not saved
  const full = e => { if (typeof window.deviceFull === 'function') window.deviceFull(); throw e; };
  // (a device almost full: without the note as it was, `was` below, rather than not at all)
  const putQueue = q => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (_) { localStorage.setItem(QKEY, JSON.stringify(q.map(x => Object.assign({}, x, { was: undefined })))); } };
  const enqueue = op => { try { putQueue(queue().concat([qid(op)])); } catch (e) { full(e); } };
  const unqueue = id => localStorage.setItem(QKEY, JSON.stringify(queue().filter(x => x.qid !== id)));
  // ── A write that waited must not undo a newer one (#1321) ──
  // An edit or delete from the queue can be old by the time it goes: made offline, or sent before without an answer (and
  // stored all the same). No clock decides (a phone's can be wrong, and a note has no change time): the texts do. op.was: the
  // note as the player saw it when they made the change, where an earlier write of that note still waits with its text.
  // flushQueue reads the note first. Another text than that, and not the edit's own: somebody changed it meanwhile, so it
  // stays, and the player's text becomes a note of its own (always a private one: clash, below); a delete isn't done.
  // op.tried: it went out before and nobody answered, so it may be stored already: a note that is gone then was
  // deleted after it and stays gone (an edit that never went out brings it back, settled()). Spec: #1321.
  // Known: a tick (done) has only two values, so an old one sent again can't be told from a new one.
  const waiting = id => (sending ? [sending] : []).concat(queue()).filter(x => x.op === 'update' ? x.id === id : x.op === 'create' && x.data.id === id);
  const change = (op, id, was, patch) => { const o = { op, id };
    if (was) { was = noteFields(was); waiting(id).forEach(x => Object.assign(was, noteFields(x.data))); o.was = was; }
    // only what the player changed: a new session title never carries an old text along
    if (patch) { o.data = noteFields(patch); if (was) Object.keys(o.data).forEach(k => { if (String(o.data[k] || '') === String(was[k] || '')) delete o.data[k]; }); }
    return o; };
  // the engine tells the player (§17 noteClash): 'copy', 'kept' (not deleted), 'gone', 'refused' or 'new' (these three: its text goes back in the box)
  // text: kept on the device first. No room: the write it came from leaves the queue and makes some; still none: the device is full
  const tell = (what, text, op) => { const keep = window.noteKeep;
    if (text && keep && !keep(text)) { try { unqueue(op.qid); } catch (_) {} if (!keep(text) && typeof window.deviceFull === 'function') window.deviceFull(); }
    if (typeof window.noteClash === 'function') window.noteClash(what, text); };
  // one queued write replaced by f(it), or taken out (null); later() changes the writes after it. Read again each time:
  // a write can join the queue while another one is on its way
  const edit = (id, f, later) => { let past = false; putQueue(queue().map(x => { if (x.qid === id) { past = true; return f(x); } return past && later ? later(x) : x; }).filter(Boolean)); };
  // op was refused: the next write of its note that waits was made on top of a text that never got there
  const passWas = op => { if (!op.was || !op.data || typeof op.data.text !== 'string') return;
    try { putQueue(queue().map(x => (x.qid !== op.qid && x.op !== 'create' && x.id === op.id && x.was && x.was.text === op.data.text ? Object.assign({}, x, { was: Object.assign({}, x.was, { text: op.was.text }) }) : x))); } catch (_) {} };
  // the log refused a new note that waited, the player's own or that of a clash: its text goes back in the box, or that of
  // the last edit of it that waits (those go too). Not a party note's: that text is for the party, the box isn't
  const giveBack = op => { const more = x => x.op === 'update' && x.id === op.data.id, last = queue().filter(more).pop();
    try { putQueue(queue().filter(x => !more(x))); } catch (_) {}
    tell(op.clash ? 'refused' : 'new', (last || op).data.text, op); };
  // does the stored note n clash with op? Then the queue is put right (true: go on with what is first in it now)
  const clash = (op, n) => {
    const now = String(n.text || ''), text = op.data && op.data.text;
    if (!op.was || now === String(op.was.text || '') || (op.op === 'update' && (typeof text !== 'string' || now === text))) return false;
    if (op.op === 'delete') { edit(op.qid, () => null); tell('kept'); return true; }
    if (queue().some(x => x.op === 'delete' && x.id === op.id)) { edit(op.qid, () => null); return true; }   // (its delete comes next, and isn't done)
    // (the id is in the queue before the note is made, so a lost answer doesn't make two; later edits of it go to the new note)
    const id = id15();
    edit(op.qid, () => ({ op: 'create', qid: op.qid, clash: 1, data: Object.assign({ kind: 'story', at: Date.now() }, op.was, op.data, { id, character: ch.id, author: me, scope: 'own' }) }),
      x => (x.op === 'update' && x.id === op.id && typeof x.data.text === 'string' ? Object.assign({}, x, { id }) : x));   // (a tick or a new title is for the note itself)
    return true; };
  // a session number or title that somebody else changed meanwhile stays too: taken out of the edit. false: nothing is left of it
  const trim = (op, n) => { const same = (x, y) => String(x || '') === String(y || ''), d = Object.assign({}, op.data);
    if (op.op === 'update') ['session', 'stitle'].forEach(k => { if (k in d && !same(n[k], op.was[k]) && !same(n[k], d[k])) delete d[k]; });
    if (op.op === 'update') op.data = d;
    return op.op !== 'update' || !!Object.keys(d).length; };
  // One flush at a time across this device's tabs (navigator.locks; the lock is named after the queue). A browser
  // without it (Safari before 15.4) still loses nothing: the ids above; at worst a write goes twice, which settled() takes as done.
  const oneTab = fn => (navigator.locks && navigator.locks.request ? navigator.locks.request(QKEY, fn) : fn());
  const run = op => op.op === 'create' ? pb.collection('notes').create(op.data, { requestKey: null })
    : op.op === 'update' ? pb.collection('notes').update(op.id, op.data, { requestKey: null }) : pb.collection('notes').delete(op.id, { requestKey: null });
  // Send a write now; offline (or on a network error) queue it instead. A server refusal is thrown to the engine.
  // While older writes still wait in the queue (back online, but flush() hasn't sent them yet), this one joins the end
  // of the queue instead: sent straight away it could overtake them (an edit reaching the server before the note it
  // edits was created, or a delete before an earlier edit), and the server would refuse or undo it.
  // One write at a time (independent review, 11 Nov): a write made while one sent straight away still waits for its
  // answer joins the queue too, and a failed one goes to the front of the queue, before any made after it. Otherwise a
  // slow 5xx could let a delete overtake its create (and the create would bring the note back).
  let flushing = false, sending = null;   // sending: the write on its way
  // the page goes while a write is on its way (a reload for a newer sync, #1317): it joins the front of the queue. Sent
  // twice at worst: settled() takes a new note as done, and an edit or a delete is checked first (clash, above)
  addEventListener('pagehide', () => { if (sending) try { putQueue([qid(sending)].concat(queue())); } catch (_) {} });
  // Signed out (authGone, above): the write joins the queue instead of being refused, and waits for a new login.
  const tryOrQueue = async op => {
    if (!navigator.onLine || held) return enqueue(op);
    if (queue().length || flushing || sending) { enqueue(op); return flush(); }
    sending = op; op.tried = 1; let failed = false, out = false;
    try { await run(op); if (op.qid) try { unqueue(op.qid); } catch (_) {} } catch (e) {   // (qid: pagehide queued it, but the page lived on)
      const a = net(e) ? 'retry' : await authGone(e);
      if (!a) { if (op.qid) try { unqueue(op.qid); } catch (_) {} passWas(op); throw e; }   // (qid: as above)
      if (e && e.status && e.status < 500) delete op.tried;   // (an answer: it isn't stored)
      // too full to queue it (full, above): the engine gets the network error, as for a refused write
      try { putQueue([qid(op)].concat(queue().filter(x => x.qid !== op.qid))); } catch (_) { full(e); }
      failed = a === 'retry'; out = a === 'held'; }
    finally { sending = null; if (failed) { if (navigator.onLine) retryLater(); } else if (!out && queue().length) flush(); }
  };
  // Send the queued writes in order, stopping at the first network error (the rest wait for the next try).
  // A write the server refuses (not a network problem) is kept aside in note-failed-<id> (the last 50) instead of
  // vanishing.
  // Runs at start and on every 'online' event. The queue is read again after each write, so a write queued while a
  // flush runs (tryOrQueue) is sent by that same flush, after the older ones, and never overwritten.
  // Two cases aren't failures (two-device test, 3 Nov 2026): a create the server already has (it arrived, but the answer
  // was lost on the way back: sent again, the id is taken) is done; an edit to a note another device deleted meanwhile
  // (404) brings the note back with its own id and the edited text, so text typed offline is never thrown away (and a
  // retry or a later edit of it just works). Not when this device deletes that note later in the queue anyway. A party
  // note comes back as one of your own (its campaign isn't in the edit). Not when the edit went out before without an answer
  // (tried): the note may have been deleted after it, so it stays gone and the text goes back in the box (#1321).
  // Returns 'done', 'retry' (network) or ''.
  const settled = async (op, e, rest, tried) => {
    const taken = e && e.status === 400 && e.response && e.response.data && e.response.data.id && e.response.data.id.code === 'validation_not_unique';
    if (op.op === 'create' && taken) return 'done';
    if (op.op === 'delete' && e && e.status === 404) return 'done';   // already gone: what the delete wanted
    if (op.op === 'update' && e && e.status === 404 && op.data && typeof op.data.text === 'string' && op.data.text.trim()) {
      if (rest.some(x => x.op === 'delete' && x.id === op.id)) return 'done';
      if (tried) {   // (a later edit that waits has the last word: it goes the same way, so the text comes back once)
        const more = x => x.op === 'update' && x.id === op.id && typeof x.data.text === 'string';
        try { edit(op.qid, x => x, x => (more(x) ? Object.assign({}, x, { tried: 1 }) : x)); } catch (_) {}
        if (!rest.some(more)) tell('gone', op.data.text, op);
        return 'done'; }
      try { await pb.collection('notes').create(Object.assign({ kind: 'story', at: Date.now() }, op.was, op.data, { id: op.id, character: ch.id, author: me, scope: 'own' }), { requestKey: null }); return 'done'; }
      catch (e2) { return net(e2) ? 'retry' : ''; } }
    return ''; };
  // (a device too full to take the sent write off the queue: no retrying, it would resend that write every minute)
  const flush = async () => { if (flushing || sending || !navigator.onLine) return; flushing = true; let how;
    try { how = await oneTab(flushQueue); } finally { flushing = false; }
    if (how === 'held') { retryDone(); return; }   // signed out (authGone): the sign-in bar shows instead; nothing to try until a new login
    if (!queue().length || how === 'full') retryDone(); else if (navigator.onLine) retryLater(); };
  const flushQueue = async () => {
    for (let q = queue(); q.length; q = queue()) {
      const op = q[0];
      if (!op.qid) { try { localStorage.setItem(QKEY, JSON.stringify([qid(op)].concat(q.slice(1)))); } catch (_) { return 'full'; } }
      if (held) return 'held';
      const tried = op.tried;
      if (op.was) {   // an edit or a delete: what does the note say now? (not readable, 404 or refused: the write itself decides)
        let n = null; try { n = await pb.collection('notes').getOne(op.id, { requestKey: null, query: Q() }); } catch (e) { if (net(e)) break; }
        // shortcut: a change in the moment between this read and the write is overwritten; when notes get a version number
        try { if (n && clash(op, n)) continue; if (n && !trim(op, n)) { unqueue(op.qid); continue; } } catch (_) { return 'full'; }
      }
      const mark = t => { try { edit(op.qid, x => Object.assign({}, x, { tried: t })); } catch (_) {} };   // (a full device: sent without the mark)
      if (!tried) mark(1);
      try { await run(op); if (op.clash) tell('copy'); } catch (e) {
        if (!tried && e && e.status && e.status < 500) mark(undefined);   // (an answer: it isn't stored)
        if (net(e)) break;
        const a = await authGone(e); if (a === 'held') return 'held'; if (a === 'retry') break;   // signed out meanwhile: the write stays queued (#390)
        const how = await settled(op, e, q.slice(1), tried); if (how === 'retry') break;
        if (how && op.clash) tell('copy');
        if (!how) { if (op.op === 'create' && op.data.scope === 'own') giveBack(op); else passWas(op); }
        if (!how)
        try { const k = QKEY.replace('note-queue-', 'note-failed-'), f = JSON.parse(localStorage.getItem(k) || '[]'); f.push(Object.assign({ err: String((e && e.message) || e) }, op)); localStorage.setItem(k, JSON.stringify(f.slice(-50))); } catch (_) {} }
      try { unqueue(op.qid); } catch (_) { return 'full'; } } };
  window.addEventListener('online', () => flush()); flush();

  // A live note list (oldest first) for one filter, as an onSnapshot(cb, err) function: loaded once, then loaded again
  // whenever the server pings this list's own topic (server/live_pings.go, #110: dt/notes/<character> for the own
  // log, dt/party/<campaign> for the party log). The ping carries no note: the list comes through the normal list
  // rule, as the first load does. (Until 12 Nov this listened to all of notes/*, which made the server check every
  // note against every open sheet: #109.) A burst of pings (another device flushing its offline queue, a busy party
  // log) becomes one reload at most every 300 ms; a ping during a load loads once more after it.
  // topic: '' for no live updates (a party log without a campaign). shape(record): what the engine sees.
  const liveNotes = (filter, topic, shape) => (cb, err) => {
    let rows = null, loading = false, again = false, timer = null, gone = false;
    const send = () => { if (!gone && rows) cb({ docs: [...rows.values()].map(r => ({ id: r.id, data: () => shape(r) })) }); };
    const load = () => { if (held && rows) return; loading = true;   // signed out: a reload would read an empty list (as a guest)
      pb.collection('notes').getFullList({ filter, sort: 'at', requestKey: null, query: Q() })
        .then(list => { rows = new Map(list.map(r => [r.id, r])); send(); })
        .catch(e => { if (err && !gone) err(e); })   // a closed list (the player switched tabs) reports nothing
        .finally(() => { loading = false; if (again && !gone) { again = false; load(); } }); };
    const soon = () => { if (gone || timer) return; timer = setTimeout(() => { timer = null; if (loading) again = true; else load(); }, 300); };
    load();
    // a reconnect loads the list again (#663: a note written while the live connection was down sent its ping to no
    // one), not the first connect (the load above), unless the subscription was refused then
    const sub = topic ? window.liveSub(pb, () => pb.realtime.subscribe(topic, soon)) : null;
    const conn = sub ? window.onReconnect(pb, soon, sub.ready) : null;
    return () => { gone = true; clearTimeout(timer); if (sub) sub.stop(); if (conn) conn(); };
  };

  // the character's own notes (Notes → My notes)
  const notesFilter = pb.filter('character = {:c} && scope = "own"', { c: ch.id });
  const notes = {
    // a new note: the id is known at once, set(n) creates it (or queues it offline)
    doc() {
      const id = id15();
      return { id, set: n => tryOrQueue({ op: 'create', data: Object.assign({ id, character: ch.id, author: me, scope: 'own' }, noteFields(n)) }) };
    },
    // send the whole list (oldest first) now and again on every change; returns an unsubscribe function
    onSnapshot: liveNotes(notesFilter, 'dt/notes/' + ch.id,
      r => ({ text: r.text, kind: r.kind, done: r.done, at: r.at, session: r.session, stitle: r.stitle })),
  };

  // Party log: every verified party member's notes for this character's campaign (the server decides who may read
  // and post; "by" is set by the server). Same shape as notes, plus by and mine, and the campaign DM's pinned and dm_edit (#339).
  const partyFilter = pb.filter('scope = "party" && campaign = {:c}', { c: ch.campaign || '-' });
  const party = {
    doc() {
      const id = id15();
      return { id, set: n => tryOrQueue({ op: 'create', data: Object.assign({ id, character: ch.id, author: me, scope: 'party', campaign: ch.campaign }, noteFields(n)) }) };
    },
    onSnapshot: liveNotes(partyFilter, ch.campaign ? 'dt/party/' + ch.campaign : '',
      r => ({ text: r.text, kind: r.kind, done: r.done, at: r.at, session: r.session, stitle: r.stitle, by: r.by, mine: r.author === me, pinned: !!r.pinned, dm_edit: !!r.dm_edit })),
  };

  // the db object itself: paths and names the engine uses, anything else throws
  SHEET_DB = {
    doc(path) {
      if (path.startsWith('play/')) return play;
      const [col, id] = path.split('/');
      if (col === 'notes' || col === 'partynotes') return {
        // was: the note as the player saw it (change, above)
        update: (patch, was) => tryOrQueue(change('update', id, was, patch)),
        delete: was => tryOrQueue(change('delete', id, was)),
      };
      throw new Error('unknown doc ' + path);
    },
    // a signed-out visitor of a Public sheet reads no notes (#548: the server's rules give none, and no live topic)
    collection(name) { if (!me) return { onSnapshot: cb => { cb({ docs: [] }); return () => {}; } };
      if (name === 'notes') return notes; if (name === 'partynotes') return party; throw new Error('unknown collection ' + name); },
  };
  return SHEET_DB;
}
