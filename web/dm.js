// ── DM screen (/dm; built by tools/build.js from src/dm.html, texts in src/text/home.json → dm.*) ─────────────
// The page for a campaign's DM (shared rolling 1c, spec: the D&D project doc _archive/spec-shared-rolling.md; server: server/pb_hooks/table.pb.js).
//   0. The first screen (#1213): "Choose a campaign", a card per campaign you run or co-run (a running fight first, then the
//      one opened last here), under it Quick campaign and Missing a campaign?. The address says what shows: /dm the
//      list, /dm?table=<id>#<tab> that campaign, so a reload, Back and two tabs on two campaigns work (route, go).
//      The list follows nothing live and sends nothing.
//   1. Become the DM ("Missing a campaign?"): paste the D&D Beyond campaign link → POST /api/dm/check. The server hands out
//      a code (POST /api/dm/claim) to put in the campaign's description; Check again and the server reads it there.
//   2. The campaign: who's at it and "Stop being the DM". A quick campaign (a code table, phase 2b) also shows its code
//      (on the Overview too while nobody is at it), a new code and ✕ to take a character off (both ask first, in place).
//   ⚔️ Turn order: the initiative rolls since "New fight", highest first; Next turn, the round and End fight are kept on
//      this device first, then sent to the server (POST /api/tables/turns), so the players at the table see the order on
//      their sheets, live (engine §23b). A roll behind the screen goes out with its name but without its number.
//      With it goes the DM's whole order, for the board's Next turn; a turn the board moved shows here (#863, adoptRead).
//   3. Your dice: d4–d100 with counts, a modifier, advantage / disadvantage on a single d20, a label, "⚔️ Initiative"
//      (the roll goes into the turn order: kind 'init', the label "Initiative <what you typed>") and "Behind the
//      screen" (to: 'dm': the players see "the DM rolled", only you see the dice). The server makes every roll.
//   4. Rolls: the table feed and the DM feed together, newest first, live (PocketBase realtime; read again after a
//      reconnect). A player's roll "to the DM only" shows in full here and as a stub to everyone else.
//   5. Enemies (web/dm-foes.js): enemy types saved on this device, copies in the fight with their HP, attacks and damage
//      rolled through /api/roll, initiative into the turn order above; an enemy at 0 HP leaves the order. Its Lair switch
//      adds a "Lair" row at initiative 20 (losing ties), and Next turn tells it whose turn starts (legendary actions back,
//      recharge rolls).
//   6. Party sheets (#39): on a campaign table, the campaign's sheets its players share (Party or Public, verified),
//      each opening the normal read-only sheet in a new tab. The server's rules let the proven DM read them (#38,
//      server/pb_migrations/1763700000_dm_read.js); this only lists them: the table's campaign from its own record,
//      then the characters. Read when the table opens and on Refresh. A code table has none (its DM isn't proven).
//      Hidden sheets (#806) are listed for the DM too, marked Hidden. The seats card (the DM's Party tab, the co-DM's
//      Table tab) gives every other seat of a campaign table a Hide or Unhide (POST /api/tables/hide), and a Hidden
//      seat's row never goes out in the players' turn order.
//   7. 🗺️ Board (map mode job 4, #240): "Open board" (/board/<table>, the board page) and "Show board on a tablet":
//      POST /api/board/link makes an 8-letter code (shown "ABCD EFGH", #320) and this shows it with a QR (/tablet#CODE; web/qrcode.js, loaded
//      the first time it's needed), how long it lasts and on how many screens it's open, and "End board link". The
//      code is only in the answer that made it: after a reload the card says a link is on, with End and New code
//      (which asks first: the screens on the old code are signed out).
//   8. 📓 DM journal (#339, web/dm-journal.js): the DM's own notes for the table, never sent to anyone else, and on a
//      campaign table its party log, where the DM pins or corrects an entry.
//   9. 🖼️ Campaign picture (#536, web/dm-campimg.js): the table's banner over the header, put up, replaced or removed
//      by the DM or co-DM on the Settings (co-DM: Table) tab.
//  10. 🎭 NPCs (#694, web/dm-npcs.js): the DM's named NPCs, their profiles and Add to fight, in a tab of their own. Its script loads at the tab's first open (#787), like the journal's.
//  11. 🎁 Items (#766, web/dm-items.js): the DM's homebrew items, handed out to seated characters, and the gifts waiting
//      for an answer with Take back. The co-DM has it too (O3a); its script loads at the tab's first open, like the NPCs'.
// Layout (#357, spec: the project doc claude/dm-screen-spec.md): a header with the table's name, then seven tabs:
//   🏰 Overview (the party from the board's summary with AC, the initiative now with Next turn, the last 3 rolls), 🍻 Party (who's seated, 6 and 8), ⚔️ Combat (the
//   turn order and 5), 🎭 NPCs (10), 🎁 Items (11), 🎲 Rolls (3 and 4) and ⚙️ Settings (2's controls, 7).
//   On a phone a round 🎲 opens Your dice over any tab; on a laptop the header's 🎲 Your dice does, and the page widens.
// Everything is drawn from state with esc() on every value that came from the server or a player; no script libraries
// besides pocketbase.umd.js (the CSP allows no inline scripts and no outside sources but our statistics server).
(() => {
  const pb = new PocketBase(location.origin);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const box = $('#dm');
  // remembered on this device (wrapped: storage can be off)
  // you're the co-DM of the table showing, not its DM (#419; GET /api/tables codm)
  const co = () => !!(st && st.cur && !st.cur.dm && st.cur.codm);
  const store = { get: k => { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} } };

  const st = {
    tables: [], cur: null,                 // the tables you're the DM of, and the one showing
    read: false, listMsg: '', pics: {}, picsRead: false,    // the list came in once, what it has to say (a campaign that's gone), its pictures by table (#1213); picsRead: that list was asked for, so a card without one gets its painting (#1215)
    feed: { table: [], dm: [] },           // the two feeds of the current table
    unsub: [],                             // stops listening to them
    claim: null,                           // {campaign, code, name} while a code is waiting in the description
    msg: '', bad: false, busy: false,      // the Become card's message
    tray: { d: {}, m: 0, mode: '', label: '', hid: false, init: false },   // init: the ⚔️ Initiative switch (stays on for the next group)
    last: null, rolling: false, trayMsg: '',
    leaving: false, tableMsg: '', makeMsg: '', working: false,
    initEdit: null, initDraft: {}, initBad: false,   // #274 A: the player whose number is being changed, typed boxes' text, a refused entry
    ask: null,                             // a yes/no waiting in place: {k: 'kick', character, name} or {k: 'code'} (table card); focus goes to Cancel, so a second Enter never confirms
    loaded: { table: false, dm: false },   // each feed read at least once (the turn order isn't sent before: it'd be empty)
    sent: '', sending: false, unsent: false, pressed: false, retry: 0,   // the turn order last sent (as JSON), and whether one is waiting
    wait: 0, refused: '',                  // the next retry's pause (ms), and an order the server refused (not retried)
    off: {}, offAsk: {}, offT: 0, keys: null, slid: '',   // characters that left the table (offTable), the order's rows as last drawn (curIdx)
    srvAt: {}, readFor: '', rows: '', later: null,   // #863: the newest server time heard per table, the table whose order was read at load, the rows last sent, a change heard while sending
    paused: null,                          // #1234: the fight that stopped 6 hours or more ago, as the server keeps it ({tid, since, round, at, key, list}): Go on with the last fight
    turnOn: null, passed: null,            // #1161: whose turn it is in the server's whole order, or by this screen's own Next turn since ({since, round, k: rowKey}), and the last turn that passed by itself ({since, round, from, to})
    miss: null, missWait: 0,               // #1016: a read of the turn that failed and is tried again ({t: its timer, at: the newest server time not read, force: this screen's order was refused for it}), and its last wait
    party: { tid: '', list: [], err: false, busy: false },   // Party sheets: for which table, the sheets, a failed read
    seats: { tid: '', list: null, msg: '', busy: '' },   // a campaign table's seats with their Hidden mark (#806), a Hide's answer, the seat being changed
    link: { tid: '', on: false, code: '', until: '', screens: 0, msg: '', busy: false },   // 🗺️ the board link of the table showing
    tab: '',                               // the tab showing (#357): overview, party, combat, rolls or settings; also in the address
    dice: false,                           // Your dice open over another tab (the 🎲 button, #357)
    dirty: new Set(),                      // tabs a live update skipped while hidden: drawn again when shown
    ov: { tid: '', board: '', party: [], acs: {}, read: false, err: false },   // the Overview's party: the board's summary, live (#357 B2)
  };

  // ── Server calls ────────────────────────────────────────────────────────────────────────────────────────────
  // every POST /api/roll answer (Your dice, and the enemies' through dm-foes.js) also throws the 3D dice (web/dm-3d.js)
  const api = (path, body) => pb.send(path, body ? { method: 'POST', body, requestKey: null } : { requestKey: null })
    .then(r => { if (path === '/api/roll' && window.DMThrow) window.DMThrow(body, r); return r; });
  const errText = e => (e && e.response && e.response.message) || (e && e.message) || '';
  // a table action that failed (Delete, Stop being the DM, ✕, New code): the server's reason, or a plain "didn't go
  // through" when there's none or the connection is gone (the list is read again, so the table stays; sweep #70)
  const failText = e => e && e.unsure ? '{{plain:common.once.unsure}}' : (navigator.onLine && e && e.status ? errText(e) : '') || '{{plain:home.dm.actionFailed}}';

  // a press without an answer (sw-register.js onceSend): what it may have made shows here (a new campaign, its code, a screen link)
  addEventListener('dt-recheck', () => { if (!st.read) return; loadTables(true); if (st.cur && !co()) loadLink(); });

  // quiet: a second look in the background (back on the list, a campaign just opened from it): one that fails changes
  // nothing. Only the newest answer counts: an older one doesn't know a campaign made since
  let loadN = 0;
  async function loadTables(quiet){
    const n = ++loadN, pic = !st.read && asked() ? campimg.peek(asked()) : null; let list = [];
    // offline or the server unreachable: say so (with Try again) instead of showing "Become the DM"
    try { list = ((await api('/api/tables')).tables || []).filter(t => t.dm || t.codm); await pic; }   // and the tables you're co-DM of (#419); pic: has it a picture, so the first paint keeps its room (#1327)
    catch (e) { if (quiet || n !== loadN) return; if (!window.loginGone || !window.loginGone(e)) { st.offline = true; return paint(); } }
    if (n !== loadN) return;
    st.offline = false; st.read = true; st.tables = list;
    // the campaign on the screen is as it was: not drawn again under the DM's hands (its turn order comes in live)
    const same = t => JSON.stringify([t.name, t.code, t.members, t.dm, t.codm, t.feed, t.dm_feed]), now = quiet && st.cur && list.find(t => t.id === st.cur.id);
    if (now && asked() === now.id && same(now) === same(st.cur)) return;
    route(true); if (!st.cur) loadPics();
  }
  // ── Which campaign: the address says it (#1213) ─────────────────────────────────────────────────────────────
  const asked = () => new URLSearchParams(location.search).get('table') || '';
  const addr = id => id ? '/dm?table=' + encodeURIComponent(id) : '/dm';
  // shows what the address names; a campaign that's gone or not yours: the list says so (#455, break-it N3)
  function route(fresh){
    const id = asked(), t = st.tables.find(x => x.id === id) || null;
    if (id && !t) { st.listMsg = '{{plain:home.dm.tableGone}}'; try { history.replaceState(null, '', '/dm'); } catch (_) {} }
    pick(t, fresh);
  }
  // to another address of this page: at once from what is known, then the list is read again. The focus goes to the open
  // tab, or on the list to the campaign just left
  function go(url){ history.pushState(null, '', url); scrollTo(0, 0); arrive(); }
  function arrive(){
    const was = st.cur && st.cur.id; st.listMsg = ''; st.offline = false; route(); loadTables(true);
    const n = st.cur ? $('#dmt-' + st.tab) : document.getElementById('dmgo-' + was) || $('#dmlisth'); if (n) n.focus({ preventScroll: true });
  }
  // the same, but an NPC, item or chest not inscribed asks first, in its own form (#1109, #1159)
  function leaveTo(url){
    const m = st.cur && unsaved(); if (!m || !tabOk(m.tab)) return go(url);
    showTab(m.tab); m.askLeave(() => leaveTo(url));
  }
  addEventListener('popstate', () => {
    if (!st.read || (!st.offline && asked() === (st.cur ? st.cur.id : ''))) return;   // (not read yet: route() follows; only the tab: hashchange)
    const m = st.cur && unsaved(); if (!m || !tabOk(m.tab)) return arrive();
    const url = location.href; history.pushState(null, '', addr(st.cur.id) + '#' + st.tab); leaveTo(url);   // Back is done already: this campaign's address again until the DM chose
  });
  // the cards' pictures: one list and one file token for them all, as on the home page (#536). A picture keeps its address
  // for two minutes (a token lasts about three), so it doesn't load again at every look
  async function loadPics(){
    try {
      const l = await pb.collection('table_pics').getFullList({ fields: 'id,collectionId,collectionName,table,small', requestKey: null }), now = Date.now();
      const old = r => { const o = st.pics[r.table]; return o && o.f === r.small && now - o.at < 120000 ? o : null; };
      const token = l.every(old) ? '' : await pb.files.getToken({ requestKey: null });
      st.pics = Object.fromEntries(l.map(r => [r.table, old(r) || { f: r.small, at: now, url: pb.files.getURL(r, r.small, { token }) }]));
    } catch (_) {}   // the paintings
    st.picsRead = true; if (!st.cur && !st.offline) paint();
  }
  // shows one table and listens to its two feeds
  // fresh: t comes straight from the server's list; opened from the list on the screen it may be as old as the page (#1057)
  function pick(t, fresh){
    // the same table again (after New code, ✕ or a reload of the list): keep its feeds and listeners. Listening
    // afresh to the same feeds dropped the live rolls until the page was reloaded (the old listener's late
    // unsubscribe took the new one with it; UX review, 8 Nov)
    if (t && st.cur && t.id === st.cur.id && st.unsub.length) {
      // the same object, with the new values: what listens to the board (HP, a fight the co-DM started) checks that it is
      // still this one, and went deaf after a new code, a removed player or a named co-DM (#1236)
      const i = st.tables.indexOf(t); Object.assign(st.cur, t); if (i >= 0) st.tables[i] = st.cur;
      if (!left.has(t.id)) turnsAdopt(t.turns); return paint(); }   // (a press kept from before goes first, #1262)
    if (!t && !st.cur) return paint();
    if (st.cur) turnsLeave();
    st.unsub.forEach(f => { try { f(); } catch (_) {} }); st.unsub = []; Object.assign(st.ov, { tid: '', board: '', party: [], read: false, err: false });   // (the board's listener went too: opened again from the list, it is followed again, #1297)
    const first = !!fresh && !st.cur;   // the page just opened
    // what was open in the campaign left stays behind (a "Delete?" asked there must not show for the next one)
    Object.assign(st, { tab: '', dice: false, leaving: false, ask: null, tableMsg: '', joinQr: false, initEdit: null, initDraft: {}, initBad: false });
    clearTimeout(st.offT); st.offAsk = {}; st.cur = t; st.codmMsg = ''; st.feed = { table: [], dm: [] }; st.loaded = { table: false, dm: !(t && t.dm_feed) }; st.sent = ''; st.rows = ''; st.later = null; st.paused = null; st.unsent = st.pressed = false; st.refused = ''; st.wait = 0; clearTimeout(st.retry); st.again = false; st.early = 0; missDone(); st.readFor = ''; st.turnOn = st.passed = null;
    if (!t) { foes.look(); return paint(); }   // the list: nothing to follow, and another tab may have the fight
    store.set('dm-table', t.id); if (!left.has(t.id)) turnsAdopt(t.turns); else if (st.sending !== t.id) leftSend(t.id);   // (what was pressed here before goes first)
    listen('table', t.feed); listen('dm', t.dm_feed); listenTurns(t.id, fresh, first); listenSeats(t.id);
    // the co-DM (#419): no party sheets (the proven DM's read), no board link card and no journal (the DM's own)
    paint(); if (!co()) { loadParty(); loadLink(); journal.load(); npcs.load(); } loadSeats(); loadOverview(); campimg.load(); items.load();
  }
  // a seat of this table that goes (#1265; server/live_pings.go): the seats again, and after a reconnect. The topic is the chests' too
  function listenSeats(id){
    const soon = () => { if (st.cur && st.cur.id === id) offLook(200); };   // (tried again until it is read)
    const s = window.liveSub(pb, () => pb.realtime.subscribe('dt/chests/' + id, soon)), conn = window.onReconnect(pb, soon, s.ready);
    st.unsub.push(() => { s.stop(); conn(); });
  }
  // One feed: read now, then every change, and again after a reconnect (follow(), web/sw-register.js).
  function listen(which, id){
    if (!id) return;
    const got = rolls => { st.feed[which] = Array.isArray(rolls) ? rolls : []; st.loaded[which] = true; paintFeed(); turnsSend(); };
    st.unsub.push(window.follow(pb, 'roll_feeds', id, {
      read: alive => pb.collection('roll_feeds').getOne(id, { requestKey: null }).then(r => { if (alive()) got(r.rolls); }, () => false),
      on: e => { if (e.record) got(e.record.rolls); } }));
  }

  // The table's turn order, live (#419): the co-DM's Next turn (or the DM's, on the co-DM's screen; or the DM's other
  // device) shows here at once, instead of at the next reload, so this screen doesn't send its older turn back with the
  // next roll. The table record is followed (its read rule: the DM and the seated); turnsAdopt takes a newer one only.
  // Nothing is sent for a table before its turn was read (st.readFor). On a switch by the picker the table is read afresh
  // (#1057: its entry in the list is old by then) and sending starts when that read is over, whatever it brought: the
  // server refuses an order older than its turn, and a fight that is gone there has ended here by then
  function listenTurns(id, fresh, first){
    let had = first ? !!(st.cur && st.cur.turns && +st.cur.turns.since) : turnsGet().p === null;   // had: the server's order was on (on a switch: it had taken the fight here)
    const start = () => { if (st.take === got && st.cur && st.cur.id === id && st.readFor !== id) {   // (this visit's read only: a late one of an earlier visit may hold a fight that is gone)
      st.readFor = id; turnsSend(); } };
    const got = st.take = (rec, force) => {   // force: a read tried again for an order of this screen's that was refused (missRead)
      if (!st.cur || st.cur.id !== id || !rec) return;
      const v = rec.turns, on = !!(v && typeof v === 'object' && +v.since);
      // End fight on the other screen: the server's order went from on to its end note (#1041; to none: the 6-hour
      // clean-up). Ended here too, without sending, so this screen's next roll or Next turn doesn't bring the old fight back
      if (!on) { if (v && +v.of) { st.paused = null; endedThere(id, v); } else { if (had && turnsGet().on && !turnsGet().p) endHere(); pausedRead(id, got); }
        had = false; return start(); }
      had = true; st.paused = null;
      // nothing newer than this screen knows (its own send's echo included), by the server's times only (#863: never
      // this device's clock, which may be minutes off); heard while this screen sends: looked at once the send is done
      if (+v.at <= (st.srvAt[id] || 0) && !force) { if (fresh) start(); return; }   // (shown again because the other table was left or deleted: the list is the read)
      confirmed(+v.since);
      if (st.sending === id || leftBusy.has(id)) { st.later = v; if (fresh) start(); return; }
      adoptRead(id, v, force);
    };
    // the co-DM named or taken off on another screen (#1304): the seats are read again, and with them the choice in Settings
    let coId; const coMoved = r => { if (!r || co() || r.codm === coId || !st.cur || st.cur.id !== id) return; coId = r.codm; offLook(200); };
    st.unsub.push(window.follow(pb, 'tables', id, { have: !!fresh, fields: 'id,turns,codm', on: e => { got(e.record); coMoved(e.record); },
      read: alive => pb.collection('tables').getOne(id, { fields: 'id,turns,codm', requestKey: null }).then(r => { if (alive()) { got(r); coMoved(r); } start(); }, e => {
        if (st.take === got && st.cur && st.cur.id === id && mayPass(e)) missLater(); start(); return false; }) }));
    if (fresh) got({ turns: st.cur.turns || (st.cur.ended && Object.assign({ since: 0 }, st.cur.ended)) });   // the turn (or the last fight's end note) as the table list brought it (have: no start read): the load's read of the DM's order (#863)
  }

  // No fight runs and none was closed with End fight: maybe one is paused (#1234, server table_utils pausedOf). Its time
  // and fight count as heard, so a New fight here comes after it. take: this visit's listener; a fight that came on
  // meanwhile wins. A read that fails is tried again every 10 s
  async function pausedRead(id, take){
    const here = () => st.cur && st.cur.id === id && st.take === take, was = st.srvAt[id] || 0; let d = null;
    try { d = await api('/api/tables/turns/dm?table=' + encodeURIComponent(id)); } catch (e) { if (here() && mayPass(e)) setTimeout(() => { if (here() && !turnsGet().on) pausedRead(id, take); }, 10000); return; }
    const P = d && d.paused; if (!here() || (st.srvAt[id] || 0) > Math.max(was, P ? +P.at : 0)) return;
    st.paused = P ? Object.assign({ tid: id }, P) : null; if (P) { heard(id, P.at, P.since); missedFight(id, P.since, P.at); } paintTurns();
  }

  // ── The Overview's party (#357 B2, Menno's 1a): the board's party summary ──────────────────────────────────
  // The board keeps every seated character's HP, max, temp HP, conditions and concentration, written by the server
  // (board_hooks.js partyToBoard, whatever the sheet's sharing; Menno's call for the board, 19 Nov). POST /api/board/open
  // makes the table's board if it has none and answers with it, and to the DM (or co-DM) only, the seats' AC (acs,
  // #347; never in the summary every player reads). Then the board record is followed live; when the seats or a sheet's
  // sync change, open is asked again for the AC. So the Overview shows exactly what the DM's board shows.
  async function loadOverview(){
    const t = st.cur, O = st.ov; if (!t) return;
    if (O.tid !== t.id) Object.assign(O, { tid: t.id, board: '', party: [], acs: {}, read: false, err: false });
    let r; try { r = await api('/api/board/open', { table: t.id }); } catch (_) { if (st.cur === t) { O.err = !O.read; paintOv(); } return; }
    if (st.cur !== t) return;
    const b = r && r.board || {};
    O.acs = r.acs && typeof r.acs === 'object' ? r.acs : {}; O.party = Array.isArray(b.party) ? b.party : []; O.read = true; O.err = false;
    if (b.id && O.board !== b.id) { O.board = b.id; ovListen(t, b.id); }
    paintOv();
  }
  // someone joined or left while this page is open (#1193): the seats card, the party sheets and the turn order's names follow
  async function seatsAgain(){
    const t = st.cur, asked = st.offAsk; if (!t) return; let n = null;
    try { n = ((await api('/api/tables')).tables || []).find(x => x.id === t.id); } catch (_) { return false; }
    if (!st.cur || st.cur.id !== t.id) return;
    const who = l => (l || []).map(m => m.character + m.name + !!m.co + !!m.unv).sort().join(), moved = !!n && who(n.members) !== who(st.cur.members);
    if (n) { st.cur.members = n.members; for (const c of Object.keys(asked)) if (!seatedHere(c)) st.off[t.id + c] = asked[c]; }
    loadSeats(); if (moved && !co()) loadParty(); if (moved) paintOv(); paintSeats(); paintTurns(); turnsSend();   // (a chest's ping comes here too: the same people, the same sheets)
    if (moved && !st.naming) keepFocus(() => { swap('dmtable', tableCard); swap('dmcodm', codmCard); });   // (the ✕ buttons, #1304, and the co-DM choice, #1236; the same people: an open list stays open)
  }
  // A character that isn't at the table any more has no row in the turn order (#1265; at: its newest roll or typed number).
  // This list of seats may be older than a player who just sat down, so the seats are read once more before the row goes; it
  // stays until that answer, and a read that fails is tried again after 5, 10, 20… s
  // st.off: table + character → the at it was gone for; st.offAsk: character → the at asked about now
  const seatedHere = c => ((st.cur && st.cur.members) || []).some(m => m.character === c);
  const isOff = c => !seatedHere(c) && !!st.off[st.cur.id + c];   // (one that sits here again only has a roll that isn't read yet)
  function offTable(c, at){
    if (seatedHere(c)) return false; if (st.off[st.cur.id + c] === at) return true;
    if (st.offAsk[c] !== at) { st.offAsk = Object.assign({}, st.offAsk, { [c]: at }); offLook(50); }
    return false;
  }
  function offLook(ms){ clearTimeout(st.offT); st.offT = setTimeout(async () => { if (await seatsAgain() === false) offLook(Math.max(5000, Math.min(60000, ms * 2))); }, ms); }
  // the board record, live; read again after a reconnect (follow()). Only the party is used here.
  function ovListen(t, id){
    const sig = p => (p || []).map(x => x && x.id + ':' + x.st + ':' + !!x.priv).join();   // (priv: a sheet shared just now brings its AC, #1327)
    const got = rec => { const O = st.ov; if (st.cur !== t || !rec) return; if (foes.seek) foes.seek();   // a fight the co-DM started (#419)
      const p = Array.isArray(rec.party) ? rec.party : [], again = sig(p) !== sig(O.party), ids = x => (x || []).map(y => y && y.id).sort().join(), moved = ids(p) !== ids(O.party); O.party = p; paintOv(); if (again) loadOverview(); if (moved) seatsAgain(); };
    st.unsub.push(window.follow(pb, 'boards', id, { have: true, fields: 'id,party', read: () => loadOverview(), on: e => { if (e.record) got(e.record); } }));
  }

  // ── Party sheets ────────────────────────────────────────────────────────────────────────────────────────────
  // The campaign's shared sheets, by name; not the DM's own (they open them from home). A failed read says so, with
  // Refresh. Only the answer for the table still showing is kept (the DM may switch tables meanwhile).
  const PF = 'id,name,handle,ddb_id,visibility,data.race.name,data.classes';   // (id: the Overview's row links)
  // the table's D&D Beyond campaign id, read once per table shown: party sheets and the journal's party log share it
  // (#525; a failed read is asked again next time)
  const campaignOf = t => t.campOnce || (t.campOnce = pb.collection('tables').getOne(t.id, { fields: 'campaign', requestKey: null })
    .then(r => r.campaign, e => { t.campOnce = null; throw e; }));
  async function loadParty(){
    const t = st.cur, P = st.party;
    P.tid = t ? t.id : ''; P.list = []; P.err = false;
    if (!t || t.kind !== 'campaign') return paintParty();
    P.busy = true; paintParty();
    try {
      const camp = await campaignOf(t);
      const me = pb.authStore.record && pb.authStore.record.id;
      const list = camp ? await pb.collection('characters').getFullList({ sort: 'name', fields: PF, requestKey: null,
        filter: pb.filter('campaign = {:c} && verified = true && (visibility = "party" || visibility = "public" || visibility = "hidden") && owner != {:m}', { c: camp, m: me || '' }) }) : [];
      if (P.tid === t.id) P.list = list.slice(0, 50);
    } catch (e) { if (P.tid === t.id) P.err = true; }
    if (P.tid === t.id) { P.busy = false; paintParty(); }
  }

  // ── Seats and Hide (#806, spec: the project doc claude/ddb-campaign-join-spec.md D5, D6 A, D12 A) ─────────────
  // A campaign table's seats, read from memberships (the DM and the seated co-DM may read every seat, Hidden ones too),
  // so the seats card can mark the Hidden ones and the players' turn order can leave them out. Hide and Unhide go
  // through POST /api/tables/hide; a refusal (a Private sheet, a hide its player made) shows the server's reason.
  async function loadSeats(){
    const t = st.cur, S = st.seats;
    if (S.tid !== (t && t.id)) Object.assign(S, { tid: t ? t.id : '', list: null, msg: '', busy: '' });
    if (!t || t.kind !== 'campaign') return;
    try { const l = await pb.collection('memberships').getFullList({ filter: pb.filter('table = {:t}', { t: t.id }), fields: 'character,name,hidden,user', requestKey: null });
      if (S.tid === t.id) { S.list = l.slice(0, 50); paintSeats(); turnsSend(); } }   // (a seat hidden meanwhile leaves the players' order)
    catch (_) {}   // the card keeps the table's names, without the buttons
  }
  async function hideSeat(cid, hidden){
    const t = st.cur, S = st.seats; if (!t || S.busy) return;
    S.busy = cid; S.msg = ''; paintSeats();
    try { await api('/api/tables/hide', { table: t.id, character: cid, hidden }); } catch (e) { S.msg = failText(e); }
    S.busy = ''; await loadSeats(); paintSeats(); if (!co()) loadParty();
    const n = box.querySelector('[data-hide="' + CSS.escape(cid) + '"]'); if (n) n.focus();
  }
  // the characters a Hidden seat holds (the players' turn order leaves them out, seen() below)
  const hiddenSeats = () => new Set((st.seats.list || []).filter(m => m.hidden).map(m => m.character));

  // ── Become the DM ──────────────────────────────────────────────────────────────────────────────────────────
  async function check(){
    const inp = $('#dmlink'), campaign = (inp ? inp.value : (st.claim && st.claim.campaign) || '').trim();
    if (st.busy) return;
    if (!campaign) { st.msg = '{{plain:home.dm.linkFirst}}'; st.bad = true; paintBecome(); const i = $('#dmlink'); if (i) i.focus(); return; }
    st.campLink = campaign;   // the box keeps it when the check fails: a player verifies, then Check again (#1190)
    st.busy = true; st.msg = ''; paintBecome();
    try {
      const r = await api('/api/dm/check', { campaign });
      if (r.dm) { st.claim = null; st.campLink = ''; st.msg = '{{plain:home.dm.youreDm name=' + (r.name || '') + '}}'; st.bad = false; const had = st.tables.filter(x => x.dm).map(x => x.id); await loadTables();
        const t = !st.cur && st.tables.find(x => x.dm && !had.includes(x.id)); if (t) { go(addr(t.id)); st.tableMsg = st.msg; st.msg = ''; paint(); } }
      else if (st.claim && st.claim.campaign === campaign && r.claim === 'yours') { st.msg = '{{plain:home.dm.notYet}}'; st.bad = true; }
      // no code yet, or the one shown is gone (another account's replaced it after half an hour): a fresh one
      else { const c = await api('/api/dm/claim', { campaign }); st.claim = { campaign, code: c.code, name: c.name }; st.msg = ''; }
    } catch (e) { st.msg = errText(e) || '{{plain:home.dm.rollFailed}}'; st.bad = true; }
    st.busy = false; paintBecome();
  }

  // ── Your dice ──────────────────────────────────────────────────────────────────────────────────────────────
  const count = () => SIDES.reduce((t, s) => t + (+st.tray.d[s] || 0), 0);
  const single20 = () => count() === 1 && st.tray.d[20] === 1;
  const sgn = n => (n < 0 ? '−' : '+') + Math.abs(n);
  const formula = () => { const t = st.tray, parts = SIDES.filter(s => t.d[s] > 0).map(s => t.d[s] + 'd' + s);
    return parts.length ? parts.join(' + ') + (t.m ? ' ' + (t.m < 0 ? '−' : '+') + ' ' + Math.abs(t.m) : '') : ''; };
  // With ⚔️ Initiative on, the label reads "Initiative goblins" (just "Initiative" when empty; a typed "Initiative …"
  // stays as it is): the same label the typed route has always used, so the feeds, the players' strip and turnOrder()
  // read it the same way; kind 'init' (a kind the server already takes from the sheets) marks it too. 80 characters,
  // as the label box allows.
  const initLabel = (on, l) => !on || /^initiative\b/i.test(l) ? l : ('Initiative ' + l).trim().slice(0, 80);
  const initName = l => (l || '').replace(/^initiative\b[\s:·-]*/i, '').trim() || '{{plain:home.dm.monsters}}';   // the turn row an initiative label names
  async function roll(){
    const t = st.tray; if (!count() || st.rolling || !st.cur) return;
    const dice = SIDES.filter(s => t.d[s] > 0).map(s => ({ n: +t.d[s], s }));
    const mode = single20() ? t.mode : '';
    st.rolling = true; st.trayMsg = ''; paintTray();
    try {
      const label = initLabel(t.init, (t.label || '').replace(/</g, '‹').slice(0, 80)) || formula();
      const r = await api('/api/roll', { table: st.cur.id, dice, mode, mod: t.m, label, kind: t.init ? 'init' : 'other', to: t.hid ? 'dm' : 'table' });
      st.last = { dice, vals: r.vals, d20: r.d20, total: r.total, mod: t.m, label, hid: t.hid };
      const init = /^initiative\b/i.test(label);
      if (init && !r.shared) st.trayMsg = '{{plain:home.dm.initNotShared}}';   // over the server's 15 shared rolls a minute: rolled, but no turn order gets it (#1161, as Roll initiative #1108)
      // a name an enemy had that was taken out of the fight: a row of the DM's own now (#1127)
      if (r.shared && init && foes.typed(initName(label).toLowerCase()) && merged().some(e => e.id === r.id)) { paintTurns(); turnsSend(); }
    } catch (e) { st.trayMsg = navigator.onLine ? (errText(e) || '{{plain:home.dm.rollFailed}}') : '{{plain:home.dm.offline}}'; }
    st.rolling = false; paintTray();
  }

  // ── Enemies (web/dm-foes.js, loaded before this file): the fight list and My enemies; a downed enemy leaves the turn order
  const foes = window.DMFoes.init({ api, pb, err: errText, esc, store, secH: (e, t) => secH(e, t), root: box, table: () => st.cur && st.cur.id, fightOn: () => !!st.cur && turnsGet().on, fightSince: tid => turnsGet(tid).since, barEnd: () => barEnd(), inSight: (f, r) => inSight(f, r),
    repaint: () => { const l = $('.foefightl'), y = l ? l.scrollTop : 0; keepFocus(() => swap('dmfoes', () => foes.card())); const n = $('.foefightl'); if (n) n.scrollTop = y; if (st.cur) paintTurns(); }, order: () => { paintTurns(); return turnsSend(); } });   // the turn order card too: it holds Roll initiative; the fight's own scroll box keeps its place (#868)
  // ── Tabs' cards loaded at the tab's first open (#787: the DM screen's first visit was over its weight budget).
  // lazy(o): the script /<o.file> (window[o.name].init(hooks) → {card(), load()}) and the requests its load() makes wait
  // until tab o.tab is shown; until then card() is a stand-in with the same id (o.id), so the swap after loading finds
  // it. load() (a table picked) reaches the card only once loaded; loading it does what pick() does: load() unless co-DM.
  // A failed load says so (o.bad); showing the tab again retries.
  // last: the list a tab showed before, for this account in this browser tab (sessionStorage: every sign-out wipes it, also one
  // in another tab, sw-register.js). It shows at once, and can't be used (inert) until the server's answer is there. Without an
  // NPC's private notes. Under the account this page opened with: another tab can change the login while an answer is under way.
  const meNow = () => (pb.authStore.record || {}).id || '', me0 = meNow(), lastKey = k => 'dm-last-' + me0 + '-' + k;
  const last = { get: k => { try { const l = JSON.parse(sessionStorage.getItem(lastKey(k))); return Array.isArray(l) && l.length ? l : null; } catch (_) { return null; } },
    set: (k, l) => { if (!me0 || meNow() !== me0) return; try { sessionStorage.setItem(lastKey(k), JSON.stringify(l, (p, v) => p === 'notes' ? undefined : v)); } catch (_) {} } };
  const LAZY_V = /*__ASSET_V__*/{};   // content hashes of the files below, filled in by tools/build.js
  function lazy(o){
    let mod = null, get = null, bad = false;
    const repaint = () => keepFocus(() => swap(o.id, () => me.card()));
    const open = () => get || (get = new Promise((ok, no) => { const s = document.createElement('script'), f = '/' + o.file;
      s.src = f + (LAZY_V[f] ? '?v=' + LAZY_V[f] : ''); s.onload = ok; s.onerror = () => { s.remove(); no(); }; document.head.appendChild(s); })
      .then(() => { bad = false; mod = window[o.name].init(Object.assign({ pb, esc, secH: (e, t) => secH(e, t), failed, root: box, table: () => st.cur, repaint, leaveQ, last, inSight }, o.hooks)); repaint(); if (o.co || !co()) return mod.load(); },
        () => { get = null; bad = true; repaint(); }));
    const me = {
      load: () => { if (mod) mod.load(); },
      card: () => { if (mod) return mod.card(); if (st.tab === o.tab && !bad) open(); return o.stand(bad); },
      open: () => { if (!mod) open(); },
      again: () => mod ? mod.load() : open(),   // Try again
      tab: o.tab, dirty: () => !!mod && mod.dirty(), askLeave: go => mod.askLeave(go), field: () => mod.field(),   // the NPC, item and chest forms' unsaved changes (#1109, #1159)
    };
    return me;
  }
  // a list that didn't load (#1077): what failed and Try again, never the "nothing here yet" line, which reads as "your notes are gone"
  const failed = text => '<p class="small dmmsg bad" role="alert">' + text + '</p><div class="row saverow"><button type="button" class="btn" data-dmagain>{{home.dm.retry}}</button></div>';
  box.addEventListener('click', async e => { const b = e.target.closest('[data-dmagain]'), k = b && b.closest('[data-dmpanel]').dataset.dmpanel; if (!b) return;
    await { party: journal, npcs, items }[k].again();
    if (document.activeElement === document.body) { const p = $('#dmp-' + k), n = p && (p.querySelector('[data-dmagain]') || p.querySelector({ party: '#dmjadd', npcs: '#npcnew', items: '#hbnew' }[k])); if (n) n.focus({ preventScroll: true }); } });   // (the button went with the redraw; never a text box: it opens a phone's keyboard)
  // the question before unsaved changes go, one for the NPC, the item and the chest form (px: their ids; #1071, #1109, #1159)
  const leaveQ = px => '<div class="row saverow npcask" role="group" aria-labelledby="' + px + 'leaveq"><span class="small" id="' + px + 'leaveq">' + '{{home.dm.items.leaveSure}}' + '</span>'
    + '<button type="button" class="btn danger" id="' + px + 'leaveyes">' + '{{home.dm.items.leave}}' + '</button><button type="button" class="btn primary" id="' + px + 'leaveno">{{home.dm.items.stay}}</button></div>';
  const standIn = (cls, id, emo, title, bad, fail, wait) => '<section class="card ' + cls + '" id="' + id + '">' + secH(emo, title) + (bad ? failed(fail) : '<p class="muted" role="status">' + wait + '</p>') + '</section>';
  // ── The DM journal and the party log (web/dm-journal.js; #339): the Party tab
  const journal = lazy({ file: 'dm-journal.js', name: 'DMJournal', tab: 'party', id: 'dmjournal', hooks: { api, failText, campaignOf: t => campaignOf(t), mine: id => st.tables.some(t => t.id === id) },
    stand: bad => st.cur ? standIn('dmjournal', 'dmjournal', '📓', '{{home.dm.journal.title}}', bad, '{{home.dm.journal.loadFailed}}', '{{home.dm.journal.loading}}') : '' });
  // ── 🎭 The DM's NPCs (web/dm-npcs.js; #694): the NPCs tab, the DM's only
  const npcs = lazy({ file: 'dm-npcs.js', name: 'DMNpcs', tab: 'npcs', id: 'dmnpcs',
    stand: bad => '<div class="dmcols dmcols-npcs" id="dmnpcs"><div class="dmcol">' + standIn('npclist', 'dmnpcsl', '🎭', '{{home.dm.npcs.title}}', bad, '{{home.dm.npcs.loadFailed}}', '{{home.dm.npcs.loading}}') + '</div></div>' });
  // ── 🎁 The DM's homebrew items (web/dm-items.js; #766): the Items tab, the DM's and the co-DM's (co: loads for both)
  const items = lazy({ file: 'dm-items.js', name: 'DMItems', tab: 'items', id: 'dmitems', co: true,
    stand: bad => '<div class="dmcols dmcols-npcs" id="dmitems"><div class="dmcol">' + standIn('npclist', 'dmitemsl', '🎁', '{{home.dm.items.title}}', bad, '{{home.dm.items.loadFailed}}', '{{home.dm.items.loading}}') + '</div></div>' });
  // ── Find (web/dm-find.js, loaded at the first use): Ctrl+K or the header's button. The list is made when it opens: Next
  // turn in a fight, the NPCs, items and chests last read, the other tabs, what the header offers, and the other campaigns.
  let rowT = 0;
  function openRow(k, sel){   // the tab, then its row once the list can be used (at most 6 s: a slow line; a new Find ends it). A chest is only brought into view
    showTab(k, true); const end = Date.now() + 6000; clearInterval(rowT);
    const q = $('#npcq'); if (k === 'npcs' && q && q.value) { q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); }   // (its own search could hide the row)
    if (!box.querySelector(sel)) (k === 'npcs' ? npcs : items).load();   // (made on another device since the tab was read)
    rowT = setInterval(() => { const n = st.tab === k && box.querySelector(sel); if (n && !n.closest('[inert]')) { if (n.matches('li')) { n.tabIndex = -1; n.scrollIntoView({ block: 'center' }); n.focus({ preventScroll: true }); } else n.click(); } else if (st.tab === k && Date.now() < end) return; clearInterval(rowT); }, 100);
  }
  function findList(){
    const out = [], add = (t, k, run) => out.push({ t, k, run }), id = st.cur && st.cur.id, row = (k, kind, l, at) => (l || []).forEach(x => add(x.name, kind, () => openRow(k, '[data-' + at + '="' + CSS.escape(x.id) + '"]')));
    if (id) {
      if (turnsGet().on) add('{{plain:home.dm.nextTurn}}', '{{plain:home.dm.find.act}}', () => { showTab('combat', true); nextTurn(); });
      if (!co()) row('npcs', '{{plain:home.dm.find.npc}}', last.get('npcs'), 'npc');
      row('items', '{{plain:home.dm.find.item}}', last.get('items-' + id), 'hb');
      row('items', '{{plain:home.dm.find.chest}}', last.get('chests-' + id), 'chest');
      tabsNow().forEach(([k, , l]) => { if (k !== st.tab) add(l, '{{plain:home.dm.find.tab}}', () => showTab(k, true)); });   // (not the one that is open)
      add('{{plain:server.boardLink.openBoard}}', '{{plain:home.dm.find.act}}', () => { const a = $('#dmopenmap'); if (a) a.click(); });
      add('{{plain:home.dm.yourDice}}', '{{plain:home.dm.find.act}}', () => diceOpen('dmdicebtn'));
      add('{{plain:home.dm.allCamps}}', '{{plain:home.dm.find.act}}', () => leaveTo('/dm'));
    }
    st.tables.forEach(t => { if (t.id !== id) add(t.name || '{{plain:home.dm.tableTitle}}', '{{plain:home.dm.find.camp}}', () => leaveTo(addr(t.id))); });
    return out;
  }
  // The lists are read again while the box is open: a DM in a fight needn't open their tabs first, and what another device made is there
  function findFill(){
    const t = st.cur; if (!t) return;
    const q = '?table=' + encodeURIComponent(t.id), get = [[co() ? '' : 'npcs', '/api/npcs', 'npcs'], ['items-' + t.id, '/api/homebrew' + q, 'items'], ['chests-' + t.id, '/api/chests' + q, 'chests']].filter(([k]) => k);
    window.DMFind.say('{{plain:home.dm.find.looking}}');
    Promise.all(get.map(([k, u, f]) => pb.send(u, { requestKey: null }).then(r => { last.set(k, r[f] || []); return true; }, () => false)))
      .then(all => { if (st.cur !== t && (st.cur || {}).id !== t.id) return; window.DMFind.more(findList()); window.DMFind.say(all.every(Boolean) ? '' : '{{plain:home.dm.find.failed}}'); });
  }
  let findGet = null;
  const find = () => (findGet || (findGet = new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/dm-find.js' + (LAZY_V['/dm-find.js'] ? '?v=' + LAZY_V['/dm-find.js'] : '');
    s.onload = ok; s.onerror = () => { s.remove(); findGet = null; no(); }; document.head.appendChild(s); }))).then(() => { const l = findList(); if (l.length && window.DMFind.open(l)) findFill(); }, () => {});
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'k' || !st.read || st.offline) return;
    const o = document.querySelector('[aria-modal="true"]'); if (o && !o.closest('.dmfind')) return;   // (another window asks something first)
    e.preventDefault(); if (!e.repeat) find();
  });
  // Leaving DM Tools with an NPC, item or chest not inscribed (#1109): a link on the page asks in the form, then goes on (a.click():
  // the other form is asked about too); Back, a reload and closing the tab get the browser's own question.
  // So does a link while the form's tab isn't there (a table you co-run has no NPCs tab).
  // shortcut: an iPhone never asks on Back (Safari has no such question); a kept draft if a DM loses text that way
  const unsaved = () => [npcs, items].find(m => m.dirty());
  addEventListener('beforeunload', e => { if (unsaved() || journal.dirty()) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]'), m = a && unsaved();
    if (!m || !st.cur || a.dataset.go !== undefined || !tabOk(m.tab) || a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || !/^http/.test(a.protocol) || a.href.split('#')[0] === location.href.split('#')[0]) return;
    e.preventDefault(); showTab(m.tab); m.askLeave(() => a.click());
  }, true);
  // ── The table's campaign picture (web/dm-campimg.js, loaded before this file; #536): the header's banner, Settings' card
  const campimg = window.DMCampImg.init({ pb, esc, failText, secH: (e, t) => secH(e, t), root: box, table: () => st.cur, had: id => !!st.pics[id],
    repaint: () => { if (st.cur) keepFocus(() => { swap('dmhead', headerCard); swap('dmcampimg', () => campimg.card()); }); } });

  // ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────
  const secH = (emo, title) => '<h2 class="sech"><span class="emo" aria-hidden="true">' + emo + '</span>' + title + '</h2>';
  // ── The list (#1213) ──
  const running = t => !!(t.turns && +t.turns.since);
  const kindText = t => t.kind === 'campaign' ? '{{home.dm.kindCampaign}}' : '{{home.dm.kindCode}}';
  // a card: its picture (or its icon, in the same place, so nothing moves when a picture comes in), and one link that covers it
  function campCard(t){
    const on = running(t), n = (t.members || []).length, pic = st.pics[t.id], name = t.name || '{{plain:home.dm.tableTitle}}';
    return '<li class="card dmcamp"><span class="dmcban' + (!pic && st.picsRead ? ' artcard ' + window.artBanner(t) : '') + '" aria-hidden="true"><span class="emo">' + (t.kind === 'campaign' ? '🏰' : '🎟️') + '</span>' + (pic ? '<img src="' + esc(pic.url) + '" alt="" decoding="async">' : '') + '</span>'
      + '<div class="dmcampt"><h3>' + esc(name) + '</h3><p class="small muted">' + kindText(t) + (t.dm ? '' : '. {{home.dm.kindCodm}}') + '</p>'
      + '<p class="small">' + (n ? n === 1 ? '{{home.dm.chars1}}' : esc('{{plain:home.dm.chars n=' + n + '}}') : '{{home.dm.nobody}}') + '</p>'
      + (on ? '<p class="small dmcfight"><span aria-hidden="true">⚔️</span> ' + esc('{{plain:home.dm.fightOn n=' + Math.max(1, +t.turns.round || 1) + '}}') + '</p>' : '')
      + (t.kind === 'code' ? '<p class="small muted">{{home.dm.quickGone}}</p>' : '') + '</div>'
      + '<div class="row saverow"><a class="btn' + (on ? ' primary' : '') + '" id="dmgo-' + esc(t.id) + '" data-go href="' + esc(addr(t.id) + location.hash) + '" aria-label="' + (on ? '{{attr:home.dm.goOn}}' : '{{attr:home.dm.openIt}}') + ' ' + esc(name) + '">' + (on ? '{{home.dm.goOn}}' : '{{home.dm.openIt}}') + ' <span aria-hidden="true">→</span></a></div></li>';
  }
  function listHtml(){
    const last = store.get('dm-table'), rank = t => (running(t) ? 0 : 2) + (t.id === last ? 0 : 1);
    const list = st.tables.slice().sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
    return (list.length ? '<h2 class="dmlisth" id="dmlisth" tabindex="-1">{{home.dm.chooseTitle}}</h2>' : '<p class="dmintro muted">{{home.dm.intro}}</p>')
      + (st.listMsg ? '<p class="dmmsg bad dmlistmsg" role="alert">' + esc(st.listMsg) + '</p>' : '')
      + (list.length ? '<ul class="dmcamps">' + list.map(campCard).join('') + '</ul>' : '') + '<div class="dmcols dmcols-add">' + makeCard() + becomeCard() + '</div>';
  }
  box.addEventListener('error', e => { if (e.target.closest && e.target.closest('.dmcban')) e.target.remove(); }, true);   // a picture that doesn't load: the icon under it
  // Becoming the DM of a campaign: open when you run none yet, else folded under "Missing a campaign?"
  function becomeCard(){
    const c = st.claim, body = becomeBody(c);
    return st.tables.length ? '<details class="card dmbecome" id="dmbecome"' + (st.missing || c || st.msg ? ' open' : '') + '><summary class="sech"><span class="emo" aria-hidden="true">🛡️</span>{{home.dm.missTitle}}</summary>' + body + '</details>'
      : '<section class="card dmbecome" id="dmbecome">' + secH('🛡️', '{{home.dm.becomeTitle}}') + body + '</section>';
  }
  function becomeBody(c){
    return ''
      + '<p class="small muted">{{home.dm.becomeText}}</p>'
      + '<label class="dmfield"><span class="small muted">{{home.dm.campaignLink}}</span><input id="dmlink" type="url" inputmode="url" autocomplete="off" placeholder="{{attr:home.dm.campaignPh}}" value="' + esc(st.campLink || (c ? c.campaign : '')) + '"></label>'
      + (c ? '<div class="dmcode"><b>{{home.dm.codeTitle}}' + (c.name ? ': ' + esc(c.name) : '') + '</b><p class="small">{{home.dm.codeSteps}}</p>'
          + '<div class="dmcoderow"><code id="dmcodev">' + esc(c.code) + '</code><button type="button" class="btn small" id="dmcopy">{{home.dm.copy}}</button></div></div>' : '')
      + (st.msg ? '<p class="small dmmsg' + (st.bad ? ' bad' : '') + '" role="status">' + esc(st.msg) + '</p>' : '')
      + '<div class="row saverow"><button type="button" class="btn primary" id="dmcheck"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '{{home.dm.checking}}' : '{{home.dm.check}}') + '</button></div>';
  }
  // the co-DM's Table tab (#419): what they share with the DM
  const coCard = () => '<section class="card dmtable dmco" id="dmco">' + secH('🔑', '{{home.dm.tableTitle}}') + '<p class="small">{{home.dm.codmText}}</p></section>';
  // the DM names a co-DM here too, not only on the map (#1236; web/board-roles.js codmHtml has the map's words)
  function codmCard(){
    const list = (st.cur.members || []).filter(m => m.character), cur = list.find(m => m.co);
    return '<section class="card dmcodm" id="dmcodm">' + secH('🤝', '{{board.roles.codmTitle}}') + '<p class="small muted">{{home.dm.codmPick}}</p>'
      + (list.length ? '<label class="dmfield"><span class="small muted">{{board.roles.codmLabel}}</span><select id="dmcodmsel"' + (st.naming ? ' disabled' : '') + '><option value="">{{board.roles.codmNone}}</option>'
        + list.map(m => '<option value="' + esc(m.character) + '"' + (m === cur ? ' selected' : '') + '>' + esc(m.name || '?') + '</option>').join('') + '</select></label>' : '<p class="small">{{home.dm.nobody}}</p>')
      + (st.codmMsg ? '<p class="small dmmsg" role="status">' + esc(st.codmMsg) + '</p>' : '') + '</section>';
  }
  async function setCodm(character){
    if (st.naming || !st.cur) return; st.naming = true; st.codmMsg = ''; const id = st.cur.id, was = $('#dmcodmsel'); if (was) was.disabled = true;   // (a second choice waits for this one)
    let m; try { await api('/api/tables/codm', { table: id, character }); m = character ? '{{plain:home.dm.codmSet}}' : '{{plain:board.roles.codmCleared}}'; } catch (e) { m = failText(e); }
    await loadTables(); st.naming = false; if (st.cur) paint();   // (its own flag: a new code or a removed player would leave the choice grey)
    if (st.cur && st.cur.id === id) { st.codmMsg = m; paint(); const n = $('#dmcodmsel'); if (n) n.focus({ preventScroll: true }); }
  }
  function tableCard(){
    const t = st.cur;
    // a code table you made is deleted, not stepped down from (the server refuses that: nobody would run it)
    const leave = t.made ? (st.leaving
      ? '<p class="small">' + esc('{{plain:home.dm.deleteSure name=' + (t.name || '') + '}}') + '</p><div class="row saverow"><button type="button" class="btn" id="dmleaveno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmdelyes">{{home.dm.deleteYes}}</button></div>'
      : '<div class="row saverow"><button type="button" class="btn small danger" id="dmleave">{{home.dm.deleteTable}}</button></div>')
      : st.leaving
      ? '<p class="small">' + esc('{{plain:home.dm.leaveSure name=' + (t.name || '') + '}}') + '</p><div class="row saverow"><button type="button" class="btn" id="dmleaveno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmleaveyes">{{home.dm.leaveYes}}</button></div>'
      : '<div class="row saverow"><button type="button" class="btn small quiet" id="dmleave">{{home.dm.leave}}</button></div>';
    // a code table (phase 2b): its code to share, a new one, and a ✕ to take a character off (the code changes too)
    // Both change the code for everyone still to join, so each asks first, in place (a stray tap mid-session took a
    // player off at once). The ✕ buttons have a visible label: on their own they read like name tags.
    const a = st.ask && (st.ask.k === 'kick' || st.ask.k === 'code') ? st.ask : null;
    const ask = a ? '<div class="dmask" role="group" aria-labelledby="dmaskq"><p class="small" id="dmaskq">' + (a.k === 'kick' ? esc('{{plain:home.dm.kickSure name=' + (a.name || '') + '}}') : '{{home.dm.newCodeSure}}') + '</p>'
        + '<div class="row saverow"><button type="button" class="btn" id="dmaskno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmaskyes">' + (a.k === 'kick' ? '{{home.dm.kickYes}}' : '{{home.dm.newCodeYes}}') + '</button></div></div>' : '';
    // a campaign table (#287): its join code too, and Remove only for the seats the Join QR gave to characters not
    // verified yet (a verified one is in the campaign on D&D Beyond and stays)
    const camp = t.kind === 'campaign' && !!t.code, kickable = camp ? (t.members || []).filter(m => m.unv) : (t.members || []);
    const code = t.kind === 'code' || camp ? '<div class="dmcode"><b>{{home.dm.codeShare}}</b><div class="dmcoderow"><code>' + esc(t.code) + '</code>'
        + '<button type="button" class="btn small" id="dmtcopy" data-copy="' + esc(t.code) + '">{{home.dm.copy}}</button><button type="button" class="btn small" id="dmnewcode">{{home.dm.newCode}}</button></div>'
        + (kickable.length ? '<div class="dmkick"><span class="small muted dmkickl">' + (camp ? '{{server.join.removeLabel}}' : '{{home.dm.remove}}') + '</span>' + kickable.map(m => '<button type="button" class="btn small" id="dmkick-' + esc(m.character) + '" data-kick="' + esc(m.character) + '" data-name="' + esc(m.name) + '" aria-label="{{attr:home.dm.remove}} ' + esc(m.name) + '">✕ ' + esc(m.name) + '</button>').join('') + '</div>' : '') + ask + '</div>' : '';
    return '<section class="card dmtable" id="dmtable">' + secH('🔑', '{{home.dm.tableTitle}}') + code + (st.tableMsg ? '<p class="small dmmsg" role="status">' + esc(st.tableMsg) + '</p>' : '') + leave + '</section>';
  }
  // Quick campaign: a code table with you as its DM (POST /api/tables {name, dm: true}); it opens at once
  function makeCard(){
    return '<section class="card dmbecome dmmake" id="dmmake">' + secH('🎟️', '{{home.dm.makeTitle}}')
      + '<p class="small muted">{{home.dm.makeText}}</p><label class="dmfield"><span class="small muted">{{home.dm.makeName}}</span><input id="dmname" maxlength="60" autocomplete="off" enterkeyhint="go" placeholder="{{attr:home.dm.makePh}}" value="' + esc(st.makeName || '') + '"></label>'
      + (st.makeMsg ? '<p class="small dmmsg bad" role="alert">' + esc(st.makeMsg) + '</p>' : '')
      + '<div class="row saverow"><button type="button" class="btn primary" id="dmmakego"' + (st.working ? ' disabled' : '') + '>{{home.dm.make}}</button></div></section>';
  }
  async function makeTable(){
    if (st.working) return;
    const n = (st.makeName = ($('#dmname') || {}).value || '').trim();
    if (!n) { st.makeMsg = '{{plain:home.dm.makeNoName}}'; paint(); $('#dmname').focus(); return; }
    st.working = true; st.makeMsg = ''; paint();
    try { const r = await window.onceSend(pb, '/api/tables', { name: n, dm: true }); st.makeName = '';
      if (!st.cur) { history.pushState(null, '', addr(r.table.id)); scrollTo(0, 0); }   // (another campaign was opened meanwhile: that one stays)
      await loadTables(); const b = st.cur && st.cur.id === r.table.id && $('#dmt-' + st.tab); if (b) b.focus({ preventScroll: true }); }
    catch (e) { st.makeMsg = e.unsure ? '{{plain:common.once.unsure}}' : errText(e) || '{{plain:home.dm.rollFailed}}'; }
    st.working = false; if (!st.cur) paint();
  }
  // Delete and Stop being the DM: back to the list
  async function endTable(path){
    const id = st.cur.id, here = () => !!st.cur && st.cur.id === id; st.leaving = false;   // (a slow answer never closes the campaign opened meanwhile)
    try { await api(path, { table: id }); if (here()) { st.tableMsg = ''; history.replaceState(null, '', '/dm'); } } catch (e) { if (here()) st.tableMsg = failText(e); }
    const was = here(); await loadTables(); const n = was && !st.cur && $('#dmlisth'); if (n) n.focus({ preventScroll: true });
  }
  async function tableDo(path, body, msg){
    if (st.working) return; st.working = true; st.tableMsg = '';   // one table action at a time (a double tap); the last message goes
    const id = st.cur.id, say = m => { if (st.cur && st.cur.id === id) st.tableMsg = m; };   // (never on the campaign opened meanwhile)
    try { await (path === '/api/tables/code' ? window.onceSend(pb, path, { table: id }) : api(path, Object.assign({ table: id }, body))); say(msg); } catch (e) { say(failText(e)); }
    await loadTables();   // the same table stays (the address names it), with its new code and seats
    st.working = false;
  }
  // ── 🗺️ Board and the board link (#240) ──────────────────────────────────────────────────────────────
  const BR = window.BoardRoles, { qrLib, hhmm } = BR, qrSvg = text => BR.qrSvg(text, 6, true);   // the board link's shared parts (#525)
  // the Allow cards (#292, web/board-roles.js): a screen that typed this table's code waits until the DM (or whoever
  // showed it) taps Allow; the DM screen shows the cards too, since the code is often shown from here
  let roles = null;
  const rolesWatch = () => { if (roles) return roles;
    const el = document.createElement('div'); el.id = 'brallow'; el.className = 'brallow'; el.setAttribute('aria-live', 'assertive'); el.hidden = true; document.body.appendChild(el);
    roles = window.BoardRoles.watch({ api, table: () => (st.cur ? st.cur.id : ''), el, errText: failText, toast: null, onStatus: r => { const L = st.link; if (!L || !st.cur || L.tid !== st.cur.id) return; const was = [L.on, L.screens, L.code].join();
      BR.linkState(L, r);
      if ([L.on, L.screens, L.code].join() !== was) paint(); } });   // (asked every 3 s while a screen waits: redrawn only when it changed, #394)
    return roles; };
  async function loadLink(){
    const t = st.cur; if (!t) return;
    const L = st.link; if (L.tid !== t.id) Object.assign(L, { tid: t.id, on: false, code: '', until: '', screens: 0, msg: '', others: [] });
    try { const r = await api('/api/board/link/status', { table: t.id }); if (st.cur !== t) return; BR.linkState(L, r); L.others = Array.isArray(r.others) ? r.others : [];
      if ((r.waiting || []).length || (r.links || []).some(l => !l.tablets)) { const w = rolesWatch(); if (w) w.kick(); } }
    catch (_) { return; }   // the card still offers Show board on a tablet
    paint();
  }
  async function linkDo(path){
    const t = st.cur, L = st.link; if (!t || L.busy) return; L.busy = true; L.msg = ''; paint();
    try {
      const r = await (path === '/api/board/link' ? window.onceSend(pb, path, { table: t.id }) : api(path, { table: t.id }));
      if (path === '/api/board/link') { L.on = true; L.code = r.code; L.until = r.expires; L.screens = 0; await qrLib().catch(() => {}); const w = rolesWatch(); if (w) w.kick(); }
      else { L.on = false; L.code = ''; L.msg = '{{plain:server.boardLink.ended}}'; }
    } catch (e) { L.msg = failText(e); }
    L.busy = false; paint();
    const f = $(L.on ? '#dmblinkend' : '#dmblink'); if (f) f.focus();
  }
  // the other hosts' links at this table (#266: any seated player may show the board on a tablet); the DM ends any
  function otherLinks(L){
    const o = (L.others || []).filter(x => x && typeof x.id === 'string');
    if (!o.length) return '';
    return '<div class="dmothers"><b class="small">{{server.boardLink.others}}</b><ul class="dmlinks">' + o.map(x => {
      const when = hhmm(Date.parse(x.expires)), n = +x.tablets || 0;
      const line = x.by ? '{{plain:server.boardLink.otherBy who=' + x.by + ' time=' + when + ' screens=' + n + '}}' : '{{plain:server.boardLink.someone time=' + when + ' screens=' + n + '}}';
      return '<li><span class="small">' + esc(line) + '</span><button type="button" class="btn small danger" data-endlink="' + esc(x.id) + '"' + (L.busy ? ' disabled' : '') + '>{{server.boardLink.endOther}}</button></li>';
    }).join('') + '</ul></div>';
  }
  // The Board card, with the players' Join QR at its end (#287): it opens /map?code=<the table's join code> (a
  // campaign table has one too, for this: Menno, 19 Nov). Hidden until the DM asks for it.
  function boardCard(){ return boardLinkCard(joinPart()); }
  function joinPart(){   // [the open QR, its button: to the left of the card's own in one row (#1112)]
    const t = st.cur, code = t.code, url = location.origin + '/map';
    const btn = '<button type="button" class="btn" id="dmjoinqr" aria-expanded="' + !!st.joinQr + '">' + (st.joinQr ? '{{server.join.dmHide}}' : '{{server.join.dmShow}}') + '</button>';
    if (!st.joinQr || !code) return ['', btn];
    return ['<div class="dmcode dmjoin"><b>{{server.join.panelTitle}}</b>' + (window.qrcode ? '<div class="dmqr" aria-hidden="true">' + qrSvg(url + '?code=' + encodeURIComponent(code)) + '</div>' : '')
      + '<p class="small">{{server.join.scan}}</p>'
      + '<p class="small">' + esc('{{plain:server.join.orType url=' + url.replace(/^https?:\/\//, '') + '}}') + '</p><div class="dmcoderow"><code>' + esc(code) + '</code></div>'
      + '</div>', btn];
  }
  function boardLinkCard([joinQr, joinBtn]){
    const L = st.link, url = location.origin + '/tablet';
    const msg = L.msg ? '<p class="small dmmsg" role="status">' + esc(L.msg) + '</p>' : '';
    if (!L.on) return '<section class="card dmboard" id="dmboard">' + secH('🗺️', '{{server.boardLink.dmTitle}}') + '<p class="small muted">{{server.boardLink.dmText}}</p>' + msg
      + otherLinks(L) + joinQr + '<div class="row saverow">' + joinBtn + '<button type="button" class="btn primary" id="dmblink"' + (L.busy ? ' disabled' : '') + '>{{server.boardLink.showTablet}}</button></div></section>';
    const a = st.ask && st.ask.k === 'blink';
    const until = esc('{{plain:server.boardLink.until time=' + hhmm(Date.parse(L.until)) + ' screens=' + L.screens + '}}');
    const shown = L.code
      ? '<div class="dmcode"><b>{{server.boardLink.scan}}</b>' + (window.qrcode ? '<div class="dmqr" aria-hidden="true">' + qrSvg(url + '#' + L.code) + '</div>' : '')
        + '<p class="small">' + esc('{{plain:server.boardLink.orType url=' + url.replace(/^https?:\/\//, '') + '}}') + '</p><div class="dmcoderow"><code aria-label="' + esc(L.code.split('').join(' ')) + '">' + esc(L.code.length === 8 ? L.code.slice(0, 4) + '\u00a0' + L.code.slice(4) : L.code) + '</code></div></div>'
      : '';
    const ask = a ? '<div class="dmask" role="group" aria-labelledby="dmaskq"><p class="small" id="dmaskq">{{server.boardLink.newCodeSure}}</p>'
      + '<div class="row saverow"><button type="button" class="btn" id="dmaskno">{{home.dm.cancel}}</button><button type="button" class="btn danger solid" id="dmblinkyes">{{server.boardLink.newCodeYes}}</button></div></div>' : '';
    return '<section class="card dmboard" id="dmboard">' + secH('🗺️', '{{server.boardLink.dmTitle}}') + shown + '<p class="small muted">' + until + '</p>' + msg + ask + otherLinks(L)
      + joinQr + '<div class="row saverow">' + joinBtn + (L.code ? '' : '<button type="button" class="btn" id="dmblinknew"' + (L.busy ? ' disabled' : '') + '>{{server.boardLink.newCode}}</button>')
      + '<button type="button" class="btn danger" id="dmblinkend"' + (L.busy ? ' disabled' : '') + '>{{server.boardLink.end}}</button></div></section>';
  }
  function trayCard(){
    const t = st.tray, f = formula(), one20 = single20(), L = st.last;
    const modes = [['', '{{plain:home.dm.normal}}'], ['adv', '{{plain:home.dm.adv}}'], ['dis', '{{plain:home.dm.dis}}']];
    const res = L ? '<div class="dmres' + (L.hid ? ' hid' : '') + '" role="status"><span class="dmrl">' + esc(L.label) + (L.hid ? ' ({{home.dm.yourHidden}})' : '') + '</span>'
      + '<span class="dmrd">' + L.dice.map((g, i) => i === 0 && L.d20 ? L.d20.dice.map(v => v === L.d20.pick ? '<b>' + (+v) + '</b>' : '<s>' + (+v) + '</s>').join(' ') : (L.vals[i] || []).map(Number).join(' + ')).join(', ')
      + (L.mod ? ' ' + sgn(L.mod) : '') + '</span><b class="dmrt">' + (+L.total) + '<small>{{home.dm.total}}</small></b></div>' : '';
    return '<section class="card dmtray" id="dmtray">' + (diceOver() ? '' : secH('🎲', '{{home.dm.trayTitle}}'))   // (over the page the bar above it holds the title)
      + '<div class="frdice">' + SIDES.map(s => '<button type="button" class="btn frdie' + (t.d[s] ? ' on' : '') + '" data-die="' + s + '" aria-label="{{attr:home.dm.addDie}} d' + s + '">d' + s + (t.d[s] ? '<span class="frn">×' + t.d[s] + '</span>' : '') + '</button>').join('') + '</div>'
      + '<div class="frline"><span class="frformula' + (f ? '' : ' muted') + '">' + (f ? esc(f) : '{{home.dm.pickDice}}') + '</span>'
      + '<span class="frmod"><button type="button" class="btn small" data-mod="-1" aria-label="{{attr:home.dm.modDown}}">−</button><b>' + sgn(t.m) + '</b><button type="button" class="btn small" data-mod="1" aria-label="{{attr:home.dm.modUp}}">+</button></span></div>'
      + (one20 ? '<div class="tochoice" role="radiogroup">' + modes.map(([k, l]) => '<button type="button" class="btn tobtn' + (t.mode === k ? ' on' : '') + '" role="radio" aria-checked="' + (t.mode === k) + '" data-mode="' + k + '">' + l + '</button>').join('') + '</div>' : '')
      + '<label class="dmfield"><span class="small muted">{{home.dm.label}}</span><input id="dmlabel" maxlength="80" autocomplete="off" placeholder="{{attr:home.dm.labelPh}}" value="' + esc(t.label) + '"></label>'
      + '<button type="button" class="dmhid" id="dminit" role="switch" aria-checked="' + t.init + '"><span class="dmsw" aria-hidden="true"><span></span></span><span><b>{{home.dm.initiative}}</b><span class="small muted">{{home.dm.initiativeHelp}}</span></span></button>'
      + '<button type="button" class="dmhid" id="dmhid" role="switch" aria-checked="' + t.hid + '"><span class="dmsw" aria-hidden="true"><span></span></span><span><b>{{home.dm.hidden}}</b><span class="small muted">{{home.dm.hiddenHelp}}</span></span></button>'
      + '<div class="dmrollbar">' + res + (st.trayMsg ? '<p class="small dmmsg bad" role="status">' + esc(st.trayMsg) + '</p>' : '')
      + '<div class="row saverow"><button type="button" class="btn" id="dmclear"' + (f || t.m ? '' : ' disabled') + '>{{home.dm.clear}}</button><button type="button" class="btn primary" id="dmroll"' + (f && !st.rolling ? '' : ' disabled') + '>🎲 {{home.dm.roll}}</button></div></div></section>';
  }
  // both feeds as one list, newest first; a stub (h) is left out when the full roll is in the DM feed
  function merged(){
    const full = new Map(); st.feed.dm.forEach(e => e && e.id && full.set(e.id, Object.assign({ _dm: true }, e)));
    const list = st.feed.table.filter(e => e && e.id && !full.has(e.id)).concat([...full.values()]);
    return list.sort((a, b) => b.at - a.at);
  }
  // damage of an attack that missed: as on the players' sheets (srMissed, src/engine/23-shared-rolls.js, #1326)
  const missed = (e, feed) => e.k === 'damage' && !!e.of && (feed.find(x => x.k === 'attack' && (x.id === e.of || x.of === e.of) && typeof x.hit === 'boolean') || {}).hit === false;   // (feed: newest first)
  function row(e, i, feed){
    const time = hhmm(e.at), mine = !e.c;
    if (e.h) return '<div class="rlrow hid"><span class="srt">' + time + '</span><span class="srwho">' + esc(e.by) + '</span><span class="srwhat">{{plain:sheet.shared.rolledToDm}}</span></div>';
    const g0 = (e.g || [])[0], pickv = e.d20 ? +e.d20.pick : g0 && g0.n === 1 && g0.s === 20 ? +g0.v[0] : 0;
    const dice = (e.g || []).map((g, i) => i === 0 && e.d20 ? e.d20.dice.map(Number).map(v => v === +e.d20.pick ? '<b>' + v + '</b>' : '<s>' + v + '</s>').join(' ') : (g.v || []).map(Number).join(' + ')).join(', ');
    const dn = (e.g || []).map(g => (+g.n) + 'd' + (+g.s)).join(' + ');
    const tag = e._dm ? (mine ? ' <span class="dmtag">{{home.dm.yourHidden}}</span>' : ' <span class="dmtag">{{home.dm.toYou}}</span>') : '';
    return '<div class="rlrow' + (pickv === 20 ? ' nat20' : pickv === 1 ? ' nat1' : '') + (e._dm ? ' dmonly' : '') + '"><span class="srt">' + time + '</span><span class="srwho">' + esc(e.by) + (mine ? ' <span class="small muted">{{home.dm.you}}</span>' : '') + tag + '</span>'
      + '<span class="srwhat">' + (e.of ? '↻ ' : '') + esc(e.l || '') + '<span class="srline"><span class="srdn">' + esc(dn) + '</span> ' + dice + (e.mod ? ' <span class="srmod">' + sgn(+e.mod) + '</span>' : '') + '</span>'
      // map mode (#248): typed from real dice, and an attack aimed at one of the fight's enemies (its name, HIT or MISS)
      + (e.o || e.tn ? '<span class="srtags">' + (e.o ? '<span class="srflag own">🎲 {{rolls.aim.realDice}}</span> ' : '') + (e.tn ? '<span class="srflag aim">🎯\u00a0' + esc(String(e.tn)).replace(/ (?=\S+$)/, '\u00a0') + (e.hit === true ? ':\u00a0{{rolls.aim.hit}}' : e.hit === false || missed(e, feed) ? ':\u00a0{{rolls.aim.miss}}' : '') + '</span>' : '') + '</span>' : '')
      + '</span><span class="srtot">' + (+e.t) + '</span></div>';
  }
  // ── Turn order (D&D Beyond parity, 30 Oct; on the players' sheets since 3 Nov) ────────────────────────────────
  // Built from the initiative rolls at this table since the DM pressed "New fight": each player's latest Initiative
  // (from their sheet, also "to the DM only"), and the DM's own rolls labelled "Initiative …" (one per label, so
  // "Initiative goblins" and "Initiative boss" each get a row). Highest first. Whose turn it is and the round live on
  // this device first (dm-turns-<table> in localStorage: {since, cur, round, on, at}), so the DM can move on even
  // when offline; then, while a fight is on (New fight pressed, End fight not), the order goes to the server for the
  // players (turnsSend). The last one sent wins; a newer one from the DM's other device is taken on at load (turnsAdopt).
  const turnsKey = tid => 'dm-turns-' + (tid || (st.cur && st.cur.id));   // (tid: a campaign that no longer shows, #1262)
  // p: a press the server hasn't taken yet (#1041), kept with the turn so a reload or a second tab sends the same:
  //   {from: [fights a New fight was started after]}, {ends: the fight End fight ends, id: that press, from}, or {undo: the
  //   id of the End fight taken back, from}. null once the server has it (confirmed) or another turn is taken on; missing:
  //   a turn kept by a page from before this, sent by the server's older rule until its first answer
  // key: whose turn it is (rowKey below), so a row above it leaving the order (an enemy Down) doesn't move the turn
  // on to the next one (#64); cur, the place in the list, is what the players get and the fallback when the key is gone
  const turnsGet = tid => { try { const o = JSON.parse(store.get(turnsKey(tid)) || 'null'); if (o && typeof o === 'object') return { since: +o.since || 0, cur: +o.cur || 0, round: Math.max(1, +o.round || 1), on: !!o.on, at: +o.at || 0, key: typeof o.key === 'string' ? o.key : '', ...(Number.isInteger(o.pc) ? { pc: o.pc, pn: String(o.pn || ''), pid: String(o.pid || ''), ...(o.top && !o.key ? { top: true } : {}) } : {}), ...(o.p === undefined ? {} : { p: o.p }) }; } catch (_) {} return { since: 0, cur: 0, round: 1, on: false, at: 0, key: '' }; };
  const turnsSet = o => { st.pressed = true; store.set(turnsKey(), JSON.stringify(Object.assign(o, { at: Date.now() }))); };
  // the fights a press now comes after: the last one heard from the server (running or ended), and those pressed here it never answered for
  const pressedAfter = T => [...new Set([heardAll(st.cur.id).f, ...((T.p && T.p.from) || []), T.p && T.p.ends, T.on && T.since].filter(Boolean))].slice(-50);
  // the server runs fight since: a New fight isn't new there any more (an Undo stays until its own send is answered)
  function confirmed(since){ const T = turnsGet(); if (T.p !== null && !(T.p && T.p.undo) && T.on && T.since === since) taken(T); }
  const taken = (T, tid) => { T.p = null; store.set(turnsKey(tid), JSON.stringify(T)); };
  // the server took the order sent with T's press: nothing owed any more, also when another campaign shows by now
  const pressTaken = (tid, T) => { const N = turnsGet(tid); if (N.since === T.since && N.p !== null && JSON.stringify(N.p) === JSON.stringify(T.p)) taken(N, tid); };
  // the fight is over on the server: over here too, nothing to send (at as it was: an Undo there is taken here whatever this device's clock says)
  function endHere(){ store.set(turnsKey(), JSON.stringify({ since: Date.now(), cur: 0, round: 1, on: false, at: turnsGet().at, p: null })); st.sent = sigNow(); st.unsent = false; paintTurns(); }
  // the server's end note n ({of, at, id}): the fight here ends with it, unless it's older than what this screen heard, or
  // this screen's own press comes after it (a New fight started after that one, an Undo of that very End)
  function endedThere(tid, n){
    const T = turnsGet(), p = T.p || {}, old = +n.at <= (st.srvAt[tid] || 0) || +n.at < heardAll(tid).at; if (old) return;
    heard(tid, n.at, n.of);
    if (!T.on) { if (p.ends === +n.of) taken(T); else if (missedFight(tid, n.of, n.at)) paintTurns(); return; }   // this End is on the server already
    if (T.p === undefined ? T.since === +n.of : !(p.undo && p.undo === +n.id) && !(p.from || []).includes(+n.of)) endHere();
  }
  // #1327: fight since is over (or paused) at the server's time at, and this device was never in it: its rolls are still in the
  // feeds, so they made an order, "Round 1" with a Next turn, for a fight that doesn't run. Only newer rolls count from now on.
  // Not for the device that ended it (its own since is later: Undo needs it), nor while a press here waits (p)
  function missedFight(tid, since, at){
    const T = turnsGet(tid); if (T.on || T.p || T.since >= +since) return false;
    store.set(turnsKey(tid), JSON.stringify({ since: +at, cur: 0, round: 1, on: false, at: T.at, p: null })); return true;
  }
  const rowKey = x => x.lair ? 'lair' : x.pc ? 'c:' + x.c : 'm:' + x.name.toLowerCase();
  // the place of the current turn in list: the row with the saved key, else the saved place. When the key's row has
  // moved up (a row above it left), the new place is saved too, keeping the time stamp (nothing new to send by itself)
  function curIdx(list, T){
    const n = list.length; if (!n) return 0;
    // #1327: a turn taken from the server before the first Next turn: whoever is on top is on, and nothing is pinned, so a higher
    // roll goes first. Not under a Hidden row that had its turn (the players' row 0 is then the DM's row 2): matched below
    const past = T.top && seen(list.slice(0, 1), 0).list[0].n === '{{plain:home.dm.hiddenRow}}' && T.pn !== '{{plain:home.dm.hiddenRow}}';
    if (T.top && !past) return 0;
    if (!T.key && T.pc != null) {   // a turn taken from the server (turnsAdopt): the DM's row whose players' view matches
      // a character by its id, wherever it stands: two can have one name, and a feed still loading leaves one of them out (#1304)
      let j = T.pid ? list.findIndex(x => x.c === T.pid) : -1; for (let k = T.pid ? n : 0; k < Math.min(n, 30) && j < 0; k++) { const p = seen(list.slice(0, 30), k); if (p.cur === T.pc && p.list[p.cur] && p.list[p.cur].n === T.pn) j = k; }
      if (j < 0) return T.cur % n;   // not yet (a feed still loading): asked again at the next paint
      if (T.top) return j;   // (not pinned: the DM's own order, read next, says whether the turn is there; adoptRead)
      const R = Object.assign({}, T, { cur: j, key: rowKey(list[j]) }); delete R.pc; delete R.pn; delete R.pid;
      store.set(turnsKey(), JSON.stringify(R)); return j;
    }
    const i = T.key ? list.findIndex(x => rowKey(x) === T.key) : -1;
    // the turn's row has gone, maybe with others above it (#1265): the next one that stood below it is on
    const k = st.keys && st.keys.id === st.cur.id + T.since && st.keys.list.some(r => r.k === T.key) ? st.keys.list : null;
    if (i < 0) { const at = (k ? place(k, T.key, list) : T.cur) % n;
      // a character that left the table doesn't come back to this turn: the row that is on now keeps it, whoever rolls or sits
      // down after this (st.slid: it came on by itself, so an enemy there still gets its start of turn, passedOn)
      if (T.key.startsWith('c:') && isOff(T.key.slice(2))) { const key = rowKey(list[at]); st.slid = [T.since, T.round, key].join(); store.set(turnsKey(), JSON.stringify(Object.assign({}, T, { cur: at, key }))); }
      return at; }
    st.keys = { id: st.cur.id + T.since, list: list.map(x => ({ k: rowKey(x) })) };
    if (i !== T.cur) store.set(turnsKey(), JSON.stringify(Object.assign({}, T, { cur: i })));
    return i;
  }
  // ── Initiative the DM types (#274 A, Menno 19 Nov: real dice at the table, "it's a game, trust the table") ──
  // A player who rolled real dice calls the number out; the DM types it in the turn order: a box per seated character
  // without a row yet, or a tap on a player's number to change it. Kept on this device per table and fight
  // (dm-inits-<table>: {since, list: {character: {t, at, n}}}); it goes to the players with the order as any row does.
  // The newest wins: a typed number beats an older roll, and a roll the player makes afterwards beats the typed one.
  // The DM's other screens and the co-DM's (#1058): the order sent to the server carries when a number was typed (turnsDm,
  // y), and a screen reads that order before the server takes one of its own (adoptRead), so initsTake has it by then
  const initsKey = () => 'dm-inits-' + (st.cur && st.cur.id);
  const initsGet = T => { try { const o = JSON.parse(store.get(initsKey()) || 'null'); if (o && o.since === T.since && o.list && typeof o.list === 'object') return o.list; } catch (_) {} return {}; };
  function initsPut(c, t){
    st.pressed = true; const T = turnsGet(), list = Object.assign({}, initsGet(T)), r = turnOrder(true).find(x => x.c === c);
    list[c] = { t, at: Math.max(Date.now(), r ? +r.at + 1 : 0), n: (r && r.name) || memberName(c) };   // newer than the number it replaces, also when this device's clock is slow
    store.set(initsKey(), JSON.stringify({ since: T.since, list }));
  }
  // the numbers typed on another screen, from the server's order (its rows with y) of the fight shown here
  function initsTake(since, rows){
    const T = turnsGet(), list = Object.assign({}, initsGet(T)); if (+since !== T.since) return;
    const got = (Array.isArray(rows) ? rows : []).filter(r => r && r.c && +r.y > 0 && Number.isFinite(r.t) && !(list[r.c] && +list[r.c].at >= +r.y));
    got.forEach(r => { list[r.c] = { t: r.t, at: +r.y, n: String(r.n || '') }; });   // n: this screen may not know a player who sat down since
    if (got.length) store.set(initsKey(), JSON.stringify({ since: T.since, list }));
  }
  // ── A fight that went on after a break (#1234, Menno 1 Jan 2027) ──
  // Its rolls are gone from the feeds (24 hours), so this device keeps the order's rows as the server had them, per table
  // and fight (dm-kept-<table>: {since, at: the server's time of the paused order, list}). The order sent carries at
  // (turnsDm, kept), so the DM's other screens take the rows on too (adoptRead). A roll after at beats its row.
  const keptKey = () => 'dm-kept-' + (st.cur && st.cur.id);
  const keptGet = T => { try { const o = JSON.parse(store.get(keptKey()) || 'null'); if (o && o.since === T.since && +o.at && Array.isArray(o.list)) return o; } catch (_) {} return null; };
  function keptTake(since, at, list){
    const T = turnsGet(); if (!+at || !Array.isArray(list) || +since !== T.since) return;
    const old = keptGet(T), same = !!old && old.at === +at;
    // a row rolled again since keeps what it had before, so a roll taken back doesn't stay
    const again = new Set(same ? merged().filter(e => e.k === 'init' && +e.at > +at).map(e => e.c ? 'c:' + e.c : 'm:' + initName(e.l).toLowerCase()) : []);
    store.set(keptKey(), JSON.stringify({ since: +since, at: +at, list: list.map(x => (again.has(x.k) && old.list.find(o => o.k === x.k)) || x) }));
    if (!same) store.set(initsKey(), '');   // the numbers typed before the break are in the rows; those still typed come back (initsTake)
  }
  // the kept rows into best (turnOrder's rows by key). One without a number (rolled behind the screen) keeps its place under the row above it
  function keptRows(T, best){
    const K = keptGet(T); if (!K) return;
    const first = K.list.find(x => x.t !== null); let t = first ? first.t + 1 : 0;
    K.list.forEach(x => {
      const none = x.t === null, r = best.get(x.k); t = none ? t - 0.001 : x.t;
      if (x.l || (r && (r.typed || none || +r.at > K.at))) return;
      best.set(x.k, { name: x.c || x.n.toLowerCase() === x.k.slice(2) ? x.n : x.k.slice(2), t, pc: !!x.c, c: x.c || '', hid: !!x.s || none, at: K.at, ...(none ? { none } : {}) });
    });
  }
  // Go on with the last fight: the same fight again, its order, round and turn. The server takes it only with
  // goon, the time of the paused order that was on the screen: an old press can't put an older order over a newer one
  async function goOn(){
    const P = st.paused, t = st.cur; if (!P || P.tid !== t.id) return;
    await foes.isRead(); if (st.paused !== P || st.cur !== t || turnsGet().on) return;   // (who is down or gone: the enemies as the server has them)
    const from = pressedAfter(turnsGet()); st.over = st.paused = null;
    turnsSet({ since: P.since, cur: 0, round: P.round, on: true, p: { from, goon: P.at } }); keptTake(P.since, P.at, P.list); initsTake(P.since, P.list);
    const T = turnsGet(), list = turnOrder(), i = list.findIndex(x => rowKey(x) === P.key); T.cur = i < 0 ? place(P.list, P.key, list) % (list.length || 1) : i; T.key = list[T.cur] ? rowKey(list[T.cur]) : '';
    turnsSet(T); st.passed = null; st.turnOn = { since: T.since, round: T.round, k: T.key };   // (its turn had its start already)
    paintTurns(); const n = $('#dmnext'); if (n) n.focus({ preventScroll: true }); return turnsSend();
  }
  // a typed number: a whole number from −9 to 99 (a minus sign as − or -), else null
  const initVal = s => { const m = String(s == null ? '' : s).trim().replace(/^−/, '-'); return /^-?\d{1,2}$/.test(m) && +m >= -9 ? +m : null; };
  const memberName = c => { const m = ((st.cur && st.cur.members) || []).find(x => x.character === c); return m ? m.name : ''; };
  // all (#1024): the DM's own cards also keep the rows whose enemies are all down (down and gone: struck through); the
  // order itself, Next turn and what goes to the server stay without them
  function turnOrder(all){
    const T = turnsGet(), best = new Map();
    merged().filter(e => !e.h && e.at > T.since && (e.k === 'init' || (!e.c && /^initiative\b/i.test(e.l || '')))).forEach(e => {
      const name = e.c ? e.by : initName(e.l);
      const key = e.c ? 'c:' + e.c : 'm:' + name.toLowerCase();
      // hid: from the DM feed (a player's roll "to the DM only", or the DM's own behind the screen): the players get
      // the name, never the number
      if (!best.has(key)) best.set(key, { name, t: +e.t, pc: !!e.c, c: e.c || '', hid: !!e._dm, at: e.at });   // merged() is newest first: the latest roll counts
    });
    // the DM's typed numbers (above): newer than the character's latest roll, or the only one
    Object.entries(initsGet(T)).forEach(([c, x]) => { const k = 'c:' + c, r = best.get(k);
      if (!x || !Number.isFinite(+x.t) || (r && +r.at >= +x.at)) return;
      best.set(k, { name: (r && r.name) || memberName(c) || x.n || '?', t: +x.t, pc: true, c, hid: false, at: +x.at, typed: true }); });
    keptRows(T, best);
    // the Lair row (dm-foes.js, when its switch is on, and only beside other rows) acts on 20 and loses ties (the rule)
    // an enemy taken out of the fight has no row at all (#1127; foes.gone).
    // a Name only enemy that's down stays, marked down (#290; foes.down): Next passes it, the players read "Down"
    const rows = [...best.values()].filter(x => !x.pc || !offTable(x.c, +x.at)).map(x => { const k = x.name.toLowerCase(); return x.pc || foes.alive(k) ? x : foes.gone(k) ? null : Object.assign({}, x, { down: true }, foes.down(k) ? {} : { gone: true }); }).filter(x => x && (all || !x.gone));
    return rows.concat(rows.some(x => !x.gone) ? foes.lair() : []).sort((a, b) => b.t - a.t || (!!a.lair - !!b.lair) || (b.pc - a.pc) || a.name.localeCompare(b.name));
  }
  // What the players may see (the server checks the shape again, table_utils checkTurns): null without a fight.
  // A row rolled behind the screen goes without its number; the DM's own such row also without its label ("Initiative
  // hidden assassin" would give the game away): "A hidden figure". A player's row keeps the
  // character's name (their sheet needs it for "Your turn!", and the table already sees "Corwin rolled to the DM").
  // Names are cut at 60 characters counted as code points, so a cut never splits an emoji in half, and any half emoji
  // already in a label (a lone surrogate) is dropped: PocketBase refuses a request body holding one (400 before the
  // route even runs), which would stop every send for this table.
  const cut60 = s => Array.from(String(s).replace(/</g, '‹').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')).slice(0, 60).join('');
  function turnsPublic(){
    const T = turnsGet(); if (!T.on || !T.since) return null;
    const list = turnOrder().slice(0, 30), p = seen(list, curIdx(list, T));
    return { since: T.since, round: Math.min(999, T.round), cur: p.cur, list: p.list };
  }
  // The players' rows of the DM's order (list) with the turn on row at: { cur, list } (turnsPublic; turnsAdopt's match)
  function seen(list, at){
    const out = [];
    let cur = 0;
    // an enemy row the DM hides from the players (#263, every copy it stands for Hidden) leaves their strip; on its own
    // turn it reads "A hidden figure" with no number, so "whose turn" stays right. The server does the same again
    // (board_utils turnsSeen), and its bloodied only counts copies shown at Bloodied or HP bar (dm-foes.js bloodRow).
    // a Hidden seat (#806) the same way: the players never learn it's in the fight (the server drops it too, table.pb.js)
    const hidSeats = hiddenSeats();
    list.forEach((x, i) => {
      const hidden = x.pc ? hidSeats.has(x.c) : !x.lair && foes.hidden(x.name.toLowerCase());
      if (i === at) cur = out.length;
      if (hidden) { if (i === at) out.push({ n: '{{plain:home.dm.hiddenRow}}', t: null }); return; }
      out.push(Object.assign({ n: x.hid && !x.pc ? '{{plain:home.dm.hiddenRow}}' : cut60(x.name), t: x.hid ? null : Math.max(-50, Math.min(99, x.t)) }, x.c ? { c: x.c } : {},
        !x.pc && !x.lair && !x.hid && !x.down && foes.bloodied(x.name.toLowerCase()) ? { b: true } : {}, x.down ? { d: true } : {}));   // d: down (#290), a yes/no too   // b: "bloodied", a yes/no only (phase 3); never for a row behind the screen (review 11 Nov)
    });
    return { cur, list: out };
  }
  // Sends the order when it changed since the last send (both feeds read first, so a fresh page never sends an empty
  // list over a full one). One at a time. A failure that may pass (offline, too many requests, the server busy: no
  // status, 429, 5xx) tries again after 5, 10, 20… s, at most a minute apart, and as soon as the connection is back.
  // A refusal (400, 403, 404: the table's gone, you're not its DM any more) isn't tried again: a short message says so,
  // until the next change. Nothing is sent for a table where no fight was ever started on this device (at: 0).
  // #863: with the players' copy (still checked, for the server's older shape) goes the DM's whole order (turnsDm) and
  // base, the newest server time this screen has heard: a turn moved since (the board's Next, the other DM screen) is
  // refused (409 turnsMoved), taken on here (adoptRead), and this order sent again only if it still differs.
  // The server reads the players' copy through the fight it has stored, and a fight save only takes rows and marks away.
  // The order goes out at once, the fight's save 400 ms later: an enemy just shown again (#356) was still Hidden when its
  // order arrived, one just bloodied still above half its HP (#1041). So an order sent while this screen's fight wasn't
  // saved (st.early: its fight's since) goes again once it is. Only then: sending again for another device's saves put an
  // older order over a newer one (two reviews of #1041).
  const turnsReq = (tid, T, body, dm, base) => { const p = T.p || {};
    return Object.assign({ table: tid, turns: body }, T.p === undefined ? {} : { from: p.from || null }, dm ? { dm } : {}, base ? { base } : {}, p.ends ? { ends: p.ends, id: p.id } : {}, p.undo ? { undo: p.undo } : {}, p.goon && Date.now() - T.at < 3600000 ? { goon: p.goon } : {}); };   // (a Go on that waited over an hour goes out no more, as in leftSend: the button again)
  // The campaign is left with an order the server hasn't taken (#1262: no answer yet, or a slow line): it is kept here as
  // it stood and sent until the server takes or refuses it, every 10 seconds at most (a server that is back tells nobody).
  // left: campaign id → { sig, T, body, dm; base: the server's time as heard before the press (a send of this screen's that
  // was taken since moves it, a refusal never: the newer turn stays); going: the turn of the send on its way, so an answer
  // lost on the way isn't taken for somebody else's step; wait, t: the next try; held: tries that waited for the enemies }
  // leftBusy: the campaigns with a kept order on its way. Open again: the kept order goes first, and what the server says
  // meanwhile waits for its answer (st.later): an older turn read in between would undo the press. Not kept for longer than
  // an hour: the server clears a fight nobody touched for 6 hours, and a laptop that wakes must not bring it back.
  const left = new Map(), leftBusy = new Set(), stepOf = v => v ? [v.since, v.round, v.cur].join() : '';
  function turnsLeave(){
    const tid = st.cur.id, T = turnsGet(), B = left.get(tid), busy = leftBusy.has(tid); if (!st.loaded.table || !st.loaded.dm || st.readFor !== tid) return leftSend(tid);
    const on = st.sending === tid; if ((!on && !busy && !st.unsent && !st.pressed) || (!T.on && (!T.at || T.p === null))) return;   // (only what was tried or pressed: a campaign just looked at owes nothing, and its fight may be gone on the server)
    const body = turnsPublic(), dm = turnsDm(), sig = tid + JSON.stringify([body, dm]); if (sig === st.refused || (!on && sig === st.sent) || (busy && B && B.sig === sig)) return;
    left.set(tid, { sig, T, body, dm, base: st.srvAt[tid], going: on ? st.going : busy && B ? stepOf(B.body) : '', wait: 0, held: 0, t: 0 }); if (!on) leftSend(tid);
  }
  async function leftSend(tid){
    const L = left.get(tid), here = () => !!st.cur && st.cur.id === tid; if (!L || leftBusy.has(tid)) return; clearTimeout(L.t);
    const N = turnsGet(tid); if (N.at !== L.T.at || N.since !== L.T.since || Date.now() - L.T.at > 3600000) { left.delete(tid); return; }   // pressed in another tab since: that one sends
    if (!here() && foes.unsaved(tid) && L.held++ < 10) { L.t = setTimeout(leftSend, 500, tid); return; }   // the server builds the players' rows from the saved enemies
    leftBusy.add(tid); let wait = -1, took = false;   // -1: answered
    try { const r = await api('/api/tables/turns', turnsReq(tid, L.T, L.body, L.dm, L.base)), e = (r && (r.turns || r.ended)) || {}; heard(tid, e.at, e.since || e.of); pressTaken(tid, L.T); took = true; }
    catch (e) { const v = e && e.status === 409 && e.response && e.response.turns;
      if (mayPass(e)) wait = L.wait = Math.min(10000, L.wait * 2 || 5000);
      else if (v && L.going && stepOf(v) === L.going) { L.going = ''; L.base = +v.at; wait = 0; } }   // this screen's own step before it
    leftBusy.delete(tid); const M = left.get(tid);
    if (M && M !== L) { if (took) { M.base = st.srvAt[tid]; M.going = ''; } }   // pressed and left again meanwhile: that one is next
    else if (wait < 0) left.delete(tid);
    if (here()) { const l = st.later; st.later = null; return l && +l.at > (st.srvAt[tid] || 0) ? adoptRead(tid, l) : turnsSend(); }   // open again: its own reading and sending go on
    if (M && M !== L) return leftSend(tid);
    if (wait >= 0) L.t = setTimeout(leftSend, wait, tid); else if (!st.cur) loadTables(true);   // (the list's card says what this send changed)
  }
  async function turnsSend(){
    if (!st.cur || !st.loaded.table || !st.loaded.dm || st.sending || st.readFor !== st.cur.id || leftBusy.has(st.cur.id)) return;   // the server's turn read first (adoptRead)
    left.delete(st.cur.id);   // (kept when this campaign was left: this screen sends for itself again)
    const T = turnsGet(), body = turnsPublic(), dm = turnsDm(), was = st.unsent;
    if (!T.on && (!T.at || T.p === null)) return;   // (no fight here, and no End fight waiting: nothing to say, #1041)
    const unsaved = foes.unsaved(); if (st.early && !unsaved) { if (T.on && st.early === T.since) st.again = true; st.early = 0; }
    const sig = st.cur.id + JSON.stringify([body, dm]), again = st.again; st.again = false;
    if (sig === st.sent && !again) { st.unsent = false; if (was) paintTurns(); return; }
    if (st.refused === sig) return;   // the server said no to exactly this; a change tries again
    const tid = st.sending = st.cur.id, wasRefused = st.refused;
    clearTimeout(st.retry); st.going = stepOf(body);
    // from, ends, id, undo (#1041, server table_utils turnsFresh): an order for a fight that ended or was replaced meanwhile
    // is refused, so a device that wakes never puts it back
    const knew = heardAll(tid).at, base = st.srvAt[tid], moved = [], now = () => st.cur && st.cur.id === tid && turnsGet().since === T.since;
    try { const r = await api('/api/tables/turns', turnsReq(tid, T, body, dm, base));
      const e = (r && (r.turns || r.ended)) || {}; heard(tid, e.at, e.since || e.of);
      pressTaken(tid, T); const L = left.get(tid); if (L && L.sig === sig) left.delete(tid); else if (L) { L.base = st.srvAt[tid]; L.going = ''; }   // (left meanwhile: the server has just that order, or the one before it)
      if (now()) passedOn(dm, body, T, +e.at > (base || 0));
      if (st.cur && st.cur.id === tid) { if (unsaved && body) st.early = body.since; st.sent = sig; st.rows = rowsOf(dm); st.unsent = false; st.refused = ''; st.wait = 0; } }
    catch (e) {
      const s = st.cur && st.cur.id === tid ? e && e.status : 400;   // (another table shows now: what failed here goes when this one shows again)
      if (s === 409 && e.response && e.response.code === 'turnsMoved') { const n = e.response.ended, a = n || e.response.turns; st.unsent = false;
        // older than what this device knew before it sent: the server went back (a database restored), so its word counts
        if (a && +a.at < knew) { st.srvAt[tid] = +a.at; store.set('dm-heard-' + tid, JSON.stringify({ at: +a.at, f: +a.since || +a.of || 0 })); }
        if (again) st.again = true;
        // over on the server: over here too (another press here meanwhile goes next)
        if (n && now()) { heard(tid, n.at, n.of); endHere(); st.again = false; if (!n.id) pausedRead(tid, st.take); }   // (no id: the fight is paused, not ended)
        else if (!n && now()) moved.push(e.response.turns || {}); }   // (sent again for the save: still owed once the newer turn is taken on)
      else if (!s || s === 429 || s >= 500) { if (again) st.again = true; st.sent = ''; st.unsent = true; st.wait = Math.min(60000, st.wait ? st.wait * 2 : 5000); st.retry = setTimeout(turnsSend, st.wait); }
      else if (st.cur && st.cur.id === tid) { st.unsent = false; st.refused = sig; }
    }
    st.sending = false; if (left.has(tid)) leftSend(tid); if (st.cur && st.cur.id === tid && leftBusy.has(tid)) return;   // (left and opened again meanwhile: leftSend goes on from here)
    if (!st.cur) return loadTables(true);   // (the list shows now: its card says what this send changed)
    if (st.cur.id !== tid) { const l = st.later, t2 = st.cur.id; st.later = null; return l && +l.at > (st.srvAt[t2] || 0) ? adoptRead(t2, l) : turnsSend(); }   // the table showing now was heard meanwhile, or has something to send
    const later = moved[0] || st.later; st.later = null;
    if (later && st.cur && st.cur.id === tid && (moved.length || +later.at > (st.srvAt[tid] || 0))) return adoptRead(tid, later, moved.length > 0);   // sends again from there if still different
    if (st.unsent !== was || st.refused !== wasRefused) paintTurns();
    if (!st.unsent && st.cur && (st.again || (st.early && !foes.unsaved()) || sigNow() !== st.sent)) turnsSend();   // changed, or the fight saved, while sending
  }
  // The turn passed by itself (#1161): the enemy whose turn it was went Down or left the fight, so the next row is on, and
  // an enemy there gets the start of turn that Next turn gives (foes.turnStart). Each of the DM's screens sees it, so the
  // one whose order the server took first does it: a second one is refused (base, 409), and an order the server had
  // already moves no time. moved: this send moved the server's time; T: the turn as it was when it was sent.
  // Not when this screen's Next turn chose the row (T.key), nor when a press moved on while the send was on its way.
  // A row that left for another reason (its roll fell out of the feed) starts nobody.
  async function passedOn(dm, body, T, moved){
    if (turnsGet().at !== T.at) return;   // pressed since: that press's own send tells
    const row = dm && dm.list && dm.list[dm.cur], on = row && body ? { since: body.since, round: T.round, k: row.k } : null;
    const gone = k => k === 'lair' ? !foes.lair().length : k.startsWith('c:') ? isOff(k.slice(2)) : k.startsWith('m:') && (foes.gone(k.slice(2)) || !foes.alive(k.slice(2)));
    if (!turnMoved(on, k => (T.key !== on.k || st.slid === [on.since, on.round, on.k].join()) && gone(k)) || !moved || !on.k.startsWith('m:')) return;
    const t = st.cur; await foes.isRead(); if (st.cur !== t) return;   // (this device's old copy may have the enemy Down that was healed since)
    const N = turnsGet(), list = turnOrder(), now = list[curIdx(list, N)];
    if (N.on && N.since === T.since && N.round === T.round && now && rowKey(now) === on.k) foes.turnStart(on.k.slice(2));
  }
  // Whose turn it is in the server's order, as this screen last knew, or its own Next turn since (st.turnOn). True when the turn passed by itself to
  // a row that hasn't had its start yet. left(k): did row k leave the order? st.passed keeps that step (from, to) until
  // another one: an enemy healed back up after a wrong tap has its turn again, and the row after it had its start.
  function turnMoved(on, left){
    const was = st.turnOn, by = st.passed; st.turnOn = on;
    if (!was || !on || was.since !== on.since) { st.passed = null; return false; }
    if (was.k === on.k && was.round === on.round) return false;
    if (by && by.round === on.round && by.from === on.k && by.to === was.k) return false;   // healed back up
    if (was.round !== on.round || !left(was.k)) { st.passed = null; return false; }
    const again = had(was, on.k); st.passed = { since: on.since, round: on.round, from: was.k, to: on.k };
    return !again;
  }
  const had = (from, to) => { const by = st.passed; return !!by && by.since === from.since && by.round === from.round && by.from === from.k && by.to === to; };
  // A failed read of the turn that may pass (offline, too many requests, the server busy) is tried again after 5, 10,
  // 20… s, at most a minute apart, and as soon as the connection is back (#1016: the old turn used to stay until the next
  // change). The table is read afresh then and taken as a live change is (listenTurns got). A press here that isn't out
  // yet stays (its p, #1041), and an order sent meanwhile is refused by the server while a newer turn is unread here
  const mayPass = e => !e || !e.status || e.status === 429 || e.status >= 500;
  const missDone = () => { if (st.miss) clearTimeout(st.miss.t); st.miss = null; st.missWait = 0; };
  function missLater(at, force){ const m = st.miss || (st.miss = { at: 0 }); m.at = Math.max(m.at, +at || 0); m.force = m.force || !!force; if (m.t) return;   // one waits already: its time stands
    st.missWait = Math.min(60000, st.missWait * 2 || 5000); m.t = setTimeout(missRead, st.missWait); }
  async function missRead(){
    const m = st.miss; if (!m || !m.t || !st.cur) return; clearTimeout(m.t); m.t = 0; const tid = st.cur.id, here = () => st.cur && st.cur.id === tid && st.miss === m;
    try { const r = await pb.collection('tables').getOne(tid, { fields: 'id,turns', requestKey: null }); if (!here()) return; const v = r.turns;
      if (v && +v.since && (m.force || +v.at > (st.srvAt[tid] || 0))) st.take(r, m.force); else { missDone(); st.take(r); } }
    catch (e) { if (!here()) return; if (mayPass(e)) missLater(); else missOver(m.force); }
  }
  // the server refused the read (not this screen's table any more): nothing waits, so the turn card doesn't say so
  function missOver(force){ missDone(); if (force) { st.unsent = false; paintTurns(); } }
  addEventListener('online', () => { st.wait = 0; missRead(); turnsSend(); left.forEach((L, tid) => { L.wait = 0; if (!st.cur || st.cur.id !== tid) leftSend(tid); }); });
  // The DM's whole order for the server (#863, D1; table_utils checkDmOrder): every row, by its key (rowKey), the DM's
  // name for it and its number (none behind the screen: s), so the board's Next turn steps over no Hidden, fogged or
  // Hidden-seat creature. The server builds the players' copy from it. Past 40 rows, a key over 80 characters or one
  // with a tag in it, or 3800 bytes: {long: true} (the server keeps the players' copy only; the board says so).
  function turnsDm(){
    const T = turnsGet(); if (!T.on || !T.since) return null;
    const list = turnOrder(), K = keptGet(T), kept = K ? { kept: K.at } : {}, o = { since: T.since, round: Math.min(999, T.round), cur: curIdx(list, T), ...kept, list: list.map(x => Object.assign(
      { k: rowKey(x), n: cut60(x.name), t: x.hid ? null : Math.max(-50, Math.min(99, x.t)) }, x.c ? { c: x.c } : {}, x.typed ? { y: x.at } : {}, x.hid ? { s: true } : {},
      !x.pc && !x.lair && !x.hid && !x.down && foes.bloodied(x.name.toLowerCase()) ? { b: true } : {}, x.down ? { d: true } : {}, x.lair ? { l: true } : {})) };
    const bytes = () => encodeURIComponent(JSON.stringify(Object.assign({ at: Date.now(), full: true }, o))).replace(/%[0-9A-F]{2}/g, 'x').length;
    if (bytes() > 3800) o.list.forEach(r => { delete r.y; });   // the times go first: the board's Next needs the rows
    return o.list.length > 40 || bytes() > 3800 || o.list.some(r => Array.from(r.k).length > 82 || /<\s*[a-zA-Z!/?]/.test(r.k)) ? { long: true, ...kept } : o;
  }
  const rowsOf = dm => JSON.stringify(dm && (dm.list || dm));   // the order's rows without whose turn it is
  const sigNow = () => st.cur.id + JSON.stringify([turnsPublic(), turnsDm()]);
  // heardAll: {at, f: the fight then running or just ended}, by any tab of this device, kept beside the turn they share:
  // a second tab's slow first look is old news, and New fight there still knows what it comes after (#1041)
  const heardAll = tid => { try { const o = JSON.parse(store.get('dm-heard-' + tid) || 'null'); if (o && +o.at) return { at: +o.at, f: +o.f || 0 }; } catch (_) {} return { at: 0, f: 0 }; };
  const heard = (tid, at, f) => { if (+at > (st.srvAt[tid] || 0)) st.srvAt[tid] = +at; if (+at > heardAll(tid).at) store.set('dm-heard-' + tid, JSON.stringify({ at: +at, f: +f || 0 })); };
  // The table's order moved without this screen (the board's Next or Back, the other DM screen), or this screen's send
  // was refused for it (v: the players' order heard or answered): read whose turn it is in the DM's whole order and take
  // its round and row (by key; the row's place stays when the key's row has gone), only when its time is above the newest
  // this screen has heard. No turnStart here (D4): recharge and legendary actions run on this screen's own Next (and passedOn).
  // A table without a whole order ({}), or another fight: as before (turnsAdopt). Then the order counts as sent, unless
  // its rows changed here since the last send. On load this read comes before the first send.
  async function adoptRead(tid, v, force){   // force: this screen's order was refused for v
    const take = st.take; let d = null, err = null; try { d = await api('/api/tables/turns/dm?table=' + encodeURIComponent(tid)); } catch (e) { err = e; }
    if (!st.cur || st.cur.id !== tid || st.take !== take) return;   // (another table meanwhile, or this one shown again: that visit reads for itself)
    // not read: tried again, and an order of this screen's that was refused for it isn't out yet (the turn card says so)
    if (!d) { if (!mayPass(err)) missOver(force); else { missLater(v && v.at, force); if (force) { st.unsent = true; paintTurns(); } } }
    const T = turnsGet(), before = JSON.stringify(T), theirs = d && Array.isArray(d.list) ? d.list : null;
    if (d && !(+d.at < (st.srvAt[tid] || 0))) turnMoved(+d.since ? { since: +d.since, round: Math.max(1, +d.round || 1), k: String(d.key || '') } : null, k => !!theirs && !theirs.some(r => r.k === k));   // (passed on another screen: it did the start, #1161)
    const rows = () => { keptTake(d.since, d.kept, d.list); initsTake(d.since, d.list); };
    if (d) rows();
    if (d && +d.since && +d.since === T.since) {
      // top (#1327): round 1, the first row, and no turn pinned here: no Next turn was pressed yet, so the top of this screen's list is on
      const top = (T.top || (!T.key && T.pc == null)) && T.round === 1 && +d.round === 1 && !!theirs && !!theirs[0] && theirs[0].k === d.key;
      const list = turnOrder(), here = list[curIdx(list, T)], same = here && rowKey(here) === d.key && T.round === +d.round;   // the same turn: left as it is (its key not pinned)
      if (+d.at > (st.srvAt[tid] || 0) && (top || !same)) { const i = list.findIndex(x => rowKey(x) === d.key);
        store.set(turnsKey(), JSON.stringify({ since: T.since, cur: top ? 0 : i < 0 ? place(theirs, d.key, list) : i, round: Math.max(1, +d.round || 1), on: true, at: Math.max(T.at, +d.at), key: top ? '' : String(d.key || ''), p: T.p && T.p.undo ? T.p : null })); }
    } else if (d) { turnsAdopt(v, force); rows(); const N = turnsGet();
      // another fight, taken on before its first Next turn as the players' copy has it: the DM's own order says whose turn it is (#1327)
      if (N.top && theirs && +d.since === N.since) { const i = Math.max(0, theirs.findIndex(r => r.k === d.key));
        store.set(turnsKey(), JSON.stringify({ since: N.since, cur: i, round: N.round, on: true, at: N.at, key: i ? d.key : '', p: null })); } }
    if (d) { if (+d.since === turnsGet().since) heard(tid, d.at, d.since); heard(tid, v && v.at, v && v.since); if (st.miss && st.miss.at <= (st.srvAt[tid] || 0)) missDone(); }   // (a slow read of an older step leaves the newer one's retry)
    // a number typed here that the server's order lacks always goes out (#1058); an order equal to the server's changes nothing there
    const pub = turnsPublic(), dm = turnsDm();
    const owed = !!theirs && !!dm && (dm.list || []).some(x => x.y && !theirs.some(r => r.k === x.k && (r.t === x.t || +r.y >= x.y)));
    if (JSON.stringify(turnsGet()) !== before && !owed && (!pub || !pub.list.length || (turnsGet().since === T.since && rowsOf(dm) === st.rows))) st.sent = sigNow();
    if (d) paintTurns();
    st.readFor = tid; if (d) turnsSend();   // no answer: missRead tries again
  }
  // the turn's row k left the order here while the server still has it on: the place it had, so the row after it is on (#1161)
  const place = (rows, k, list) => { const i = rows ? rows.findIndex(r => r.k === k) : -1; return i < 0 ? 0 : rows.slice(0, i).filter(r => list.some(x => rowKey(x) === r.k)).length; };
  // The server's copy is newer than this device's (the DM moved on from another device): take its fight, round and turn
  // Another fight than the one here is taken whatever the times say (T.at is this device's clock), unless something pressed
  // here isn't out yet (p, #1041): then never the fight that press ends or comes after, any other by the times or force
  function turnsAdopt(v, force){
    if (!v || typeof v !== 'object' || !+v.since) return;
    const T = turnsGet(), p = T.p, other = +v.since !== T.since;
    if (+v.at < heardAll(st.cur.id).at) return;   // older than what this device heard (the table list read a while ago, a slow read)
    if (!other && !force && +v.at <= (st.srvAt[st.cur.id] || 0)) return;   // the same fight, at a time this screen heard: it has whose turn that was (#1327)
    if (p && other && (p.ends === +v.since || (p.from || []).includes(+v.since))) return;
    if (!force && +v.at <= T.at && !(other && p === null)) return;
    // The server keeps the players' rows (#263: Hidden enemies out), so its cur counts those: kept as pc with its row's
    // name (pn) and, for a character, its id (pid) until curIdx finds the DM's own row that gives the same players' view (the feeds may not be read yet)
    // top (#1327): round 1, the first row: nobody pressed Next turn yet, unless this device knows whose turn it is (key)
    const L = Array.isArray(v.list) ? v.list : [], cur = +v.cur || 0, top = !cur && +v.round === 1 && (other || T.top || (!T.key && T.pc == null));
    store.set(turnsKey(), JSON.stringify({ since: +v.since, cur, round: Math.max(1, +v.round || 1), on: true, at: +v.at, key: '', pc: cur, pn: L[cur] ? String(L[cur].n) : '', pid: (L[cur] && L[cur].c) || '', ...(top ? { top: true } : {}), p: null }));
  }
  // a player's number in the order: a button that opens a box to change it (#274 A), or that box while it's open
  function initCell(x){
    if (st.initEdit === x.c) return '<span class="dmtinit"><input type="text" class="dminit" id="dmi-' + esc(x.c) + '" data-initc="' + esc(x.c) + '" inputmode="numeric" pattern="-?[0-9]*" maxlength="3" autocomplete="off" enterkeyhint="done" value="' + esc(st.initDraft[x.c] != null ? st.initDraft[x.c] : x.t) + '" aria-label="' + esc('{{plain:home.dm.initFor name=' + x.name + '}}') + '"></span>';
    return '<button type="button" class="dmtt dmtedit" data-initedit="' + esc(x.c) + '" aria-label="' + esc('{{plain:home.dm.initEdit name=' + x.name + '}}') + '">' + x.t + '</button>';
  }
  // the seated characters with no row yet: a box each, for a number called out at the table (#274 A)
  function initCallOut(list){
    const have = new Set(list.filter(x => x.pc).map(x => x.c)), seen = new Set();
    const left = ((st.cur && st.cur.members) || []).filter(m => m.character && !have.has(m.character) && !seen.has(m.character) && seen.add(m.character));
    if (!left.length) return '';
    return '<div class="dmcallout"><p class="small muted">{{home.dm.initCallOut}}</p><div class="dmcalll">' + left.map(m => '<label class="dmcall"><span class="dmtn">' + esc(m.name || '?') + '</span>'
      + '<input type="text" class="dminit" id="dmi-' + esc(m.character) + '" data-initc="' + esc(m.character) + '" inputmode="numeric" pattern="-?[0-9]*" maxlength="3" autocomplete="off" enterkeyhint="done" value="' + esc(st.initDraft[m.character] || '') + '" aria-label="' + esc('{{plain:home.dm.initFor name=' + (m.name || '?') + '}}') + '"></label>').join('') + '</div>'
      + (st.initBad ? '<p class="small dmmsg bad" role="alert">{{home.dm.initBad}}</p>' : '') + '</div>';
  }
  // a typed number is put in (Enter, or the box loses the focus with something in it): into the order and out to the players
  function initCommit(c, raw){
    const v = initVal(raw);
    if (String(raw).trim() === '') { st.initBad = false; if (st.initEdit === c) st.initEdit = null; delete st.initDraft[c]; paintTurns(); return; }
    if (v === null) { st.initBad = true; paintTurns(); const n = document.getElementById('dmi-' + c); if (n) n.focus(); return; }
    st.initBad = false; st.initEdit = null; delete st.initDraft[c]; initsPut(c, v); paintTurns(); turnsSend();
  }
  // End fight can be taken back (#1023): st.over keeps the fight as it was, until anything else starts or changes the turns
  const overNow = () => { const o = st.over, T = turnsGet(); return o && st.cur && o.tid === st.cur.id && !T.on && T.since === o.since ? o : null; };
  // The rows of the order, for both cards (Combat, and the Overview's without typed numbers). A row whose enemies are
  // all down is struck through (#1024); a group's count is of those still up (foes.label, #1025)
  function orderHtml(rows, typed){
    const T = turnsGet(), list = turnOrder(), now = list.length ? rowKey(list[curIdx(list, T)]) : '';
    return '<p class="dmround">' + '{{plain:home.dm.round n=' + T.round + '}}' + '</p><ol class="dmturnl">' + rows.map(x => { const on = rowKey(x) === now;
      return '<li class="' + (on ? 'on' : '') + (x.pc ? '' : ' npc') + (x.lair ? ' lair' : '') + (x.down ? ' down' : '') + '"' + (on ? ' aria-current="true"' : '') + '><span class="dmtn"><span class="dmtnn">' + esc(x.pc || x.lair ? x.name : foes.label(x.name)) + '</span>'
        + (x.down ? ' <span class="small muted">{{home.dm.foes.down}}</span>' : '') + '</span>' + (typed && x.pc && !x.hid ? initCell(x) : '<b class="dmtt">' + (x.none ? '<span class="dmthid" title="{{attr:home.dm.noNum}}" aria-label="{{attr:home.dm.noNum}}">🙈</span> ?' : (x.hid ? '<span class="dmthid" title="{{attr:home.dm.hiddenNum}}" aria-label="{{attr:home.dm.hiddenNum}}">🙈</span> ' : '') + x.t) + '</b>') + '</li>'; }).join('') + '</ol>';
  }
  const nextBtn = (id, main) => '<button type="button" class="btn dmnextp' + (main ? ' primary' : '') + '" id="' + id + '"' + (turnOrder().length ? '' : ' disabled') + '>{{home.dm.nextTurn}}</button>';
  // One row of buttons over the order (#868, #1023), each in one place in every state: End fight on the left, and on the
  // right the next step: New fight, then the enemies' Roll initiative (dm-foes.js), then Next turn (on a phone Next turn
  // sits in the dock: dm.css .dmnextp). Under it one line that says where the fight stands (#1024).
  function turnsCard(){
    const T = turnsGet(), rows = turnOrder(true), away = foes.away(), roll = foes.toRoll(), stuck = foes.stuck(), over = overNow(), stands = x => !x.c && !x.l && foes.alive(x.k.slice(2)) && !foes.gone(x.k.slice(2)),
      P = !T.on && !away && !over && st.paused && (!foes.allDown() || st.paused.list.some(stands)) ? st.paused : null;   // (everybody down, also who was typed in by name: that fight is done, only End fight was forgotten)
    const allDown = T.on && rows.some(x => x.down) && foes.allDown(), first = T.on && roll === 'first';
    // a tab that doesn't hold this table's fight (#504: open in another tab) starts none: the holding tab does
    const btns = (T.on ? '<button type="button" class="btn dmendb' + (allDown ? ' primary' : '') + '" id="dmend">{{home.dm.endFight}}</button>' : '')
      + foes.initBtn(first)
      + (rows.length ? nextBtn('dmnext', (T.on || away) && !allDown && !first) : '')
      + (T.on || away ? '' : '<button type="button" class="btn' + (P ? ' dmendb' : ' primary') + '" id="dmfight">{{home.dm.newFight}}</button>')   // (the main one on the right)
      + (P ? '<button type="button" class="btn primary" id="dmgoon">{{home.dm.goOnFight}}</button>' : '');   // (#1234: the main one then, because New fight wipes the paused order)
    const sent = st.refused ? '{{home.dm.turnsFailed}}' : T.on || over ? (st.unsent ? '{{home.dm.turnsNotSent}}' : '') : '';
    const says = over ? '{{home.dm.fightOver}}' + (sent ? ' ' + sent : '') : stuck ? esc(stuck) : sent || (away ? (rows.length ? '' : '{{home.dm.turnsEmpty}}')
      : P ? esc('{{plain:home.dm.helpGoOn n=' + P.round + '}}') : !T.on ? (roll || rows.length ? '{{home.dm.helpNewFoes}}' : '{{home.dm.helpNew}}')
      : allDown ? '{{home.dm.helpDown}}' : roll ? '{{home.dm.helpRoll}}' : rows.length ? (Date.now() - Math.max(T.at, st.srvAt[st.cur.id] || 0) > 6 * 3600000 ? '{{home.dm.turnsOld}}' : '{{home.dm.turnsShared}}') : '{{home.dm.helpAdd}}');
    return '<section class="card dmturns" id="dmturns">' + secH('⚔️', '{{home.dm.turnOrder}}')
      + (btns ? '<div class="row saverow dmturntop">' + btns + '</div>' : '')
      + (says ? '<div class="dmturnsays"><p class="' + (stuck && !over ? 'dmmsg bad' : 'muted') + '" role="status">' + says + '</p>' + (over ? '<button type="button" class="btn" id="dmundo">{{home.dm.undo}}</button>' : '') + '</div>' : '')
      + (rows.length ? orderHtml(rows, true) : '')
      + (T.on || rows.length ? initCallOut(rows) : '') + '</section>';
  }
  // Party sheets: one link per sheet (its name, then race and classes), in a new tab so the DM screen stays open
  function partyCard(){
    const t = st.cur, P = st.party;
    if (t.kind !== 'campaign') return '<section class="card dmparty" id="dmparty">' + secH('📚', '{{home.dm.partyTitle}}') + '<p class="small muted">{{home.dm.partyCode}}</p></section>';
    const rows = P.list.map(c => { const d = c.data || {}, race = d.race && d.race.name ? d.race.name : '', cls = (Array.isArray(d.classes) ? d.classes : []).map(k => (k && k.name ? k.name + ' ' + (+k.level || '') : '').trim()).filter(Boolean).join(' / ');
      const sub = [race, cls].filter(Boolean).join(', ');
      return '<li><a class="dmpartya" href="/' + encodeURIComponent(c.handle || '') + '/' + encodeURIComponent(c.ddb_id || '') + '" target="_blank" rel="noopener"><span class="dmpn">' + esc(c.name || '?') + '</span>'
        + (sub ? '<span class="small muted dmpsub">' + esc(sub) + '</span>' : '') + '<span class="small muted dmpvis">' + (c.visibility === 'public' ? '{{home.dm.partyPublic}}' : c.visibility === 'hidden' ? '<span aria-hidden="true">🙈</span> {{home.dm.partyHidden}}' : '{{home.dm.partyParty}}') + ' <span aria-hidden="true">↗</span></span></a></li>'; }).join('');
    return '<section class="card dmparty" id="dmparty">' + secH('📚', '{{home.dm.partyTitle}}') + '<p class="small muted">{{home.dm.partyText}}</p>'
      + (P.busy && !rows ? '<p class="muted" role="status">{{home.dm.partyLoading}}</p>' : P.err ? '<p class="small dmmsg bad" role="status">{{home.dm.partyFailed}}</p>' : rows ? '<ul class="dmpartyl">' + rows + '</ul>' : '<p class="muted">{{home.dm.partyEmpty}}</p>')
      + '<div class="row saverow"><button type="button" class="btn small" id="dmpartyre"' + (P.busy ? ' disabled' : '') + '>{{home.dm.partyRefresh}}</button></div></section>';
  }
  function feedCard(){
    const list = merged();
    return '<section class="card dmfeed" id="dmfeed">' + secH('📜', '{{home.dm.feedTitle}}')
      + (list.length ? '<div class="srlist">' + list.map(row).join('') + '</div>' : '<div class="artspot as-rolls"><p class="muted">{{home.dm.empty}}</p></div>') + '</section>';
  }
  // ── The tabs (#357, spec: the project doc claude/dm-screen-spec.md) ────────────────────────────────────────
  // A header (the table's name and kind, 🗺️ Open board, on a laptop 🎲 Your dice), the home screen's tab bar (.hometabs:
  // same look and keys; from 1100 px its side menu, .homelayout, Menno 27 Dec) and five panels, all drawn at once so every card keeps its id; only the chosen one shows. A tab
  // switches at once (no slide: tens of times a session, DESIGN.md §3), ← → Home End move along the bar, and the tab
  // sits in the address (/dm#combat) so a reload keeps it. Opening: the address's tab, else Combat while a fight
  // is on, else Overview (Menno's 3a). A live update to a hidden tab is skipped and drawn when the tab shows (swap).
  const ALL_TABS = [['overview', '🏰', '{{home.dm.tabOverview}}'], ['party', '🍻', '{{home.dm.tabParty}}'], ['combat', '⚔️', '{{home.dm.tabCombat}}'], ['npcs', '🎭', '{{home.dm.tabNpcs}}'], ['items', '🎁', '{{home.dm.tabItems}}'], ['rolls', '🎲', '{{home.dm.tabRolls}}'], ['settings', '⚙️', '{{home.dm.tabSettings}}']];
  // the co-DM (#419, Menno 27 Nov): Overview, Combat, Items (#766, O3a) and Rolls, and a Table tab with the picker only; Party (its journal
  // and the proven DM's sheets), the NPCs (the DM's own, #694) and the table's settings stay the DM's. The server refuses those too.
  const CO_TABS = ALL_TABS.filter(x => x[0] !== 'party' && x[0] !== 'npcs').map(x => x[0] === 'settings' ? ['settings', '🔑', '{{home.dm.tabTable}}'] : x);
  const tabsNow = () => co() ? CO_TABS : ALL_TABS;
  const tabOk = k => tabsNow().some(x => x[0] === k);
  const hashTab = () => { const h = location.hash.slice(1); return tabOk(h) ? h : ''; };
  // the way back to the list (#1213): in the header card, and from 1100 px at the top of the side menu with the campaign's name
  const allLink = (id, name) => '<a class="dmall" id="' + id + '" data-go href="/dm"><span class="small muted"><span aria-hidden="true">←</span> {{home.dm.allCamps}}</span>' + (name ? ' <b>' + esc(name) + '</b>' : '') + '</a>';
  function headerCard(){
    const t = st.cur;
    return '<section class="card dmhead" id="dmhead">' + campimg.banner() + '<div class="dmheadt">' + allLink('dmallh') + '<h2 class="sech"><span class="emo" aria-hidden="true">🛡️</span><span class="dmname">' + esc(t.name || '{{plain:home.dm.tableTitle}}') + '</span></h2>'
      + '<p class="small muted">' + (co() ? '{{home.dm.kindCodm}}' : kindText(t)) + '</p></div>'
      + '<div class="row dmheadb"><a class="btn" id="dmopenmap" href="/board/' + esc(encodeURIComponent(t.id)) + '" target="_blank" rel="noopener"><span aria-hidden="true">🗺️</span> {{server.boardLink.openBoard}}</a>'
      + '<button type="button" class="btn dmdicebtn" id="dmdicebtn" aria-haspopup="dialog"><span aria-hidden="true">🎲</span> {{home.dm.yourDice}}</button>'
      + '<button type="button" class="btn dmfindbtn" id="dmfindbtn" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"><span aria-hidden="true">🔎</span> {{home.dm.find.open}} <kbd>' + (/Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K') + '</kbd></button></div></section>';
  }
  // stuck at the top: the strip over the gap above the bar (home.css .hometabs.stuck; QA 27 Nov)
  addEventListener('scroll', () => { const n = document.querySelector('.hometabs'); if (n) n.classList.toggle('stuck', n.getBoundingClientRect().top <= 8.5); }, { passive: true });
  const tabBar = () => '<nav class="hometabs dmtabs" aria-label="{{attr:home.dm.title}}">' + allLink('dmallm', st.cur.name || '{{plain:home.dm.tableTitle}}') + '<div class="dmtabl" role="tablist" aria-label="{{attr:home.dm.tabs}}">' + tabsNow().map(([k, e, l]) =>
    '<button type="button" role="tab" id="dmt-' + k + '" data-dmtab="' + k + '" aria-controls="dmp-' + k + '" aria-selected="' + (st.tab === k) + '" tabindex="' + (st.tab === k ? 0 : -1) + '"><span class="dmte" aria-hidden="true">' + e + '</span><span class="dmtl">' + l + '</span></button>').join('') + '</div></nav>';
  // who's seated (from the table card, which moved to Settings). At a campaign table, once its seats are read: a row per
  // seat with a quiet Hide or Unhide (#806; not on your own seat, and not at a code table: D11)
  function seatedCard(){
    const S = st.seats, me = pb.authStore.record && pb.authStore.record.id;
    if (st.cur.kind === 'campaign' && S.tid === st.cur.id && S.list && S.list.length) {
      const rows = S.list.map(m => '<li class="dmseat"><span class="dmsn">' + esc(m.name || '?') + '</span>'
        + (m.hidden ? '<span class="small muted dmshid"><span aria-hidden="true">🙈</span> {{home.dm.seatHidden}}</span>' : '')
        + (m.user === me ? '' : '<button type="button" class="btn small" data-hide="' + esc(m.character) + '" data-h="' + (m.hidden ? 0 : 1) + '" aria-label="' + (m.hidden ? '{{attr:home.dm.unhide}}' : '{{attr:home.dm.hide}}') + ' ' + esc(m.name || '') + '"' + (S.busy ? ' disabled' : '') + '>'
          + (m.hidden ? '{{home.dm.unhide}}' : '{{home.dm.hide}}') + '</button>') + '</li>').join('');
      return '<section class="card dmseated" id="dmseated">' + secH('🪑', '{{home.dm.seatedTitle}}') + '<p class="small muted">{{home.dm.hideText}}</p><ul class="dmseatl">' + rows + '</ul>'
        + (S.msg ? '<p class="small dmmsg bad" role="status">' + esc(S.msg) + '</p>' : '') + '</section>';
    }
    const names = [...new Set((st.cur.members || []).map(m => m.name).filter(Boolean))];   // one name once, even with two accounts on it
    return '<section class="card dmseated" id="dmseated">' + secH('🪑', '{{home.dm.seatedTitle}}') + (names.length ? '<p class="small">' + esc(names.join(', ')) + '</p>' : '<div class="artspot as-party"><p class="muted">{{home.dm.nobody}}</p></div>') + '</section>';
  }
  // Overview: the party at a glance, a row per seated character: HP bar (and the numbers), temp HP, AC, conditions and
  // concentration (an Only me sheet: its name and that it isn't shared, #569). A row whose sheet the DM can open (in the Party tab's list: shared with the party) opens it in a new
  // tab (Menno's 4a); the others are plain rows.
  function ovPartyCard(){
    const O = st.ov, links = {};
    st.party.list.forEach(c => { if (c.id && c.handle && c.ddb_id) links[c.id] = '/' + encodeURIComponent(c.handle) + '/' + encodeURIComponent(c.ddb_id); });
    // in the order of the seats, which is known first: a name keeps its place when the HP comes in (#1327)
    const seats = [...new Map((st.cur.members || []).map(m => [m.character, m.name]))], at = id => { const i = seats.findIndex(m => m[0] === id); return i < 0 ? seats.length : i; };
    const rows = O.party.filter(x => x && x.id).sort((a, b) => at(a.id) - at(b.id)).map(x => {
      // an Only me sheet (#369): its seat holds only the name, so no numbers or bar, just why (#569: was "0 of 1 HP")
      if (x.priv) return '<li><div class="dmoprow"><span class="dmopn">' + esc(x.n || '?') + '</span><span class="small muted dmopc">{{home.dm.ovPrivate}}</span></div></li>';
      const max = Math.max(1, +x.max || 1), hp = Math.max(0, Math.min(max, +x.hp || 0)), temp = Math.max(0, +x.temp || 0), ac = +O.acs[x.id] || 0;
      const cond = (Array.isArray(x.cond) ? x.cond : []).map(String), lvl = hp === 0 ? ' down' : hp * 2 <= max ? ' low' : '';
      const inner = '<span class="dmopn">' + esc(x.n || '?') + (links[x.id] ? '\u00a0<span aria-hidden="true">↗</span>' : '') + '</span>'
        + '<span class="dmopnum"><span class="dmophp">' + esc('{{plain:home.dm.ovHp hp=' + hp + ' max=' + max + '}}') + '</span>' + (temp ? ' <span class="dmoptemp">' + esc('{{plain:home.dm.ovTemp n=' + temp + '}}') + '</span>' : '')
        + (ac ? ', <span class="dmopac">' + esc('{{plain:home.dm.ovAc n=' + ac + '}}') + '</span>' : '') + '</span>'
        + '<span class="dmopbar' + lvl + '" aria-hidden="true"><span style="transform:scaleX(' + (hp / max).toFixed(3) + ')"></span></span>'
        + (cond.length || x.conc || !hp ? '<span class="small dmopc">' + (hp ? '' : '<b>{{home.dm.foes.down}}</b>' + (cond.length || x.conc ? '. ' : '')) + (cond.length ? esc(cond.join(', ')) : '') + (cond.length && x.conc ? '. ' : '') + (x.conc ? esc('{{plain:home.dm.ovConc spell=' + x.conc + '}}') : '') + '</span>' : '');
      return '<li>' + (links[x.id] ? '<a class="dmoprow" id="dmop-' + esc(x.id) + '" href="' + esc(links[x.id]) + '" target="_blank" rel="noopener">' + inner + '</a>' : '<div class="dmoprow">' + inner + '</div>') + '</li>';
    }).join('');
    // #1327: who sits here is known before their HP is: a row each keeps the room, so the cards below don't drop
    const wait = rows || O.read || O.err ? '' : seats.map(([, n]) => '<li><div class="dmoprow"><span class="dmopn">' + esc(n || '?') + '</span><span class="dmopnum" aria-hidden="true">…</span><span class="dmopbar" aria-hidden="true"></span></div></li>').join('');
    // a quick campaign nobody is at yet: its code is the next thing to do (#1213); with players at it, the code stays in one
    // row for who comes next (#1236). Both say where a player types it (/map, web/map.js). The DM only, never the co-DM.
    const none = !rows && !(st.cur.members || []).length, code = st.cur.kind === 'code' && st.cur.code && !co() ? '<div class="dmcode' + (none ? '' : ' sm') + '"><b>' + (none ? '{{home.dm.codeShare}}' : '{{home.dm.codeStill}}') + '</b><div class="dmcoderow"><code>' + esc(st.cur.code) + '</code><button type="button" class="btn small" data-copy="' + esc(st.cur.code) + '">{{home.dm.copy}}</button></div>'
      + '<p class="small muted">' + esc('{{plain:home.dm.codeWhere url=' + (location.host + '/map') + '}}') + '</p></div>' : '';
    return '<section class="card dmoparty" id="dmoparty">' + secH('🍻', '{{home.dm.ovParty}}')
      + (rows || wait ? '<ul class="dmopl"' + (wait ? ' aria-busy="true"' : '') + '>' + (rows || wait) + '</ul>' + code : O.read && !O.err ? '<div class="artspot as-party"><div class="dmcol"><p class="muted">{{home.dm.nobody}}</p>' + code + '</div></div>'
        : (O.err ? '<p class="small dmmsg bad" role="status">{{home.dm.ovFailed}}</p>' : '<p class="muted" role="status">{{home.dm.partyLoading}}</p>') + code) + '</section>';
  }
  // Overview: the turn order read-only, with Next turn (the full one, with typed numbers and New fight, is in Combat)
  function ovTurnsCard(){
    const rows = turnOrder(true), n = foes.ready();
    return '<section class="card dmoturns" id="dmoturns">' + secH('⚔️', '{{home.dm.turnOrder}}')
      + (rows.length ? orderHtml(rows) + '<div class="row saverow">' + nextBtn('dmonext', turnsGet().on || foes.away()) + '</div>'
        : '<div class="artspot as-combat"><p class="muted">' + (overNow() ? '{{home.dm.fightOver}}' : !n ? '{{home.dm.ovInitEmpty}}' : n === 1 ? '{{home.dm.ovFoesReady1}}' : '{{plain:home.dm.ovFoesReady n=' + n + '}}') + '</p></div>') + '</section>';
  }
  function ovRollsCard(){
    const all = merged(), list = all.slice(0, 3);
    return '<section class="card dmolast" id="dmolast">' + secH('📜', '{{home.dm.ovRolls}}')
      + (list.length ? '<div class="srlist">' + list.map((e, i) => row(e, i, all)).join('') + '</div>' : '<div class="artspot as-rolls"><p class="muted">{{home.dm.empty}}</p></div>')
      + '<div class="row saverow"><button type="button" class="btn" id="dmallrolls">{{home.dm.allRolls}} <span aria-hidden="true">→</span></button></div></section>';
  }
  // Your dice sit in the Rolls tab; from any other tab the 🎲 button opens them over the page (Menno's 2a), so there
  // is still one tray (one id) on the page
  const diceOver = () => st.dice && st.tab !== 'rolls';
  function panelBody(k){
    switch (k) {
      case 'overview': return ovPartyCard() + '<div class="dmcols dmcols-ov">' + ovTurnsCard() + ovRollsCard() + '</div>';
      case 'party': return '<div class="dmcols dmcols-party"><div class="dmcol">' + seatedCard() + partyCard() + '</div><div class="dmcol">' + journal.card() + '</div></div>';
      case 'combat': return '<div class="dmcols dmcols-combat"><div class="dmcol">' + turnsCard() + '</div><div class="dmcol">' + foes.card() + '</div></div>';
      case 'npcs': return npcs.card();
      case 'items': return items.card();
      case 'rolls': return '<div class="dmcols dmcols-rolls"><div class="dmcol">' + (diceOver() ? '' : trayCard()) + '</div><div class="dmcol">' + feedCard() + '</div></div>';
      case 'settings': return co() ? '<div class="dmcols dmcols-set"><div class="dmcol">' + coCard() + (st.cur.kind === 'campaign' ? seatedCard() : '') + campimg.card() + '</div></div>'
        : '<div class="dmcols dmcols-set"><div class="dmcol">' + tableCard() + codmCard() + campimg.card() + '</div><div class="dmcol">' + boardCard() + '</div></div>';
    }
    return '';
  }
  const panel = k => '<div class="dmpanel" role="tabpanel" id="dmp-' + k + '" aria-labelledby="dmt-' + k + '" data-dmpanel="' + k + '"' + (st.tab === k ? '' : ' hidden') + '>' + panelBody(k) + '</div>';
  const diceSheet = () => diceOver() ? '<div class="dmsheetbg" id="dmsheetbg"></div><div class="dmsheet" id="dmsheet" role="dialog" aria-modal="true" aria-label="{{attr:home.dm.yourDice}}">'
    + '<div class="row dmsheetbar"><h2>{{home.dm.yourDice}}</h2><button type="button" id="dmdiceclose" aria-label="{{attr:home.dm.closeDice}}">✕</button></div>' + trayCard() + '</div>' : '';
  // (on its dock along a phone's bottom edge, #867: dm.css)
  const fab = () => '<div class="dmdock"' + (diceOver() ? ' hidden' : '') + '><button type="button" class="dmfab" id="dmfab" aria-haspopup="dialog" aria-label="{{attr:home.dm.yourDice}}"' + (diceOver() ? ' hidden' : '') + '><span aria-hidden="true">🎲</span></button></div>';
  function paint(){
    if (st.offline) { box.innerHTML = '<section class="card"><p>{{home.dm.offline}}</p><div class="row saverow"><button type="button" class="btn primary" id="dmretry">{{home.dm.retry}}</button></div></section>'; return; }
    const tabs = !!st.cur;
    if (tabs && !st.tab) st.tab = hashTab() || (turnsGet().on ? 'combat' : 'overview');
    document.body.classList.toggle('dmtabbed', tabs);
    if (!tabs) {   // (drawn again only when something changed; what is typed or folded open stays)
      const d = $('#dmbecome'); if (d && d.tagName === 'DETAILS') st.missing = d.open;
      const html = listHtml(); if (html !== st.listWas || !$('#dmmake')) keepFocus(() => { box.innerHTML = st.listWas = html; });
      return st.dirty.clear();
    }
    const left = ($('.dmtabs') || {}).scrollLeft;   // (the tab row scrolls at large text sizes: a redraw keeps its place)
    st.painting = true;   // (a typed-initiative box taken out here fires change: skipped, see paintTurns)
    try { keepFocus(() => { box.innerHTML = '<div class="homelayout dmlayout">' + headerCard() + tabBar() + tabsNow().map(x => panel(x[0])).join('') + '</div>' + diceSheet() + fab(); }); } finally { st.painting = false; }
    st.dirty.clear();
    if (left === undefined) tabSeen(); else { $('.dmtabs').scrollLeft = left; tabsEdge(); }
  }
  // the tab row at large text sizes (#1073, dm.css): which side has more tabs, and the chosen tab in view
  const tabsEdge = () => { const n = $('.dmtabs'); if (!n) return; const x = n.scrollLeft; n.classList.toggle('morel', x > 4); n.classList.toggle('morer', x < n.scrollWidth - n.clientWidth - 4); };
  const tabSeen = () => { const n = $('.dmtabs'), b = n && n.querySelector('[aria-selected="true"]'); if (!b) return; const r = b.getBoundingClientRect(), N = n.getBoundingClientRect(), pad = 40;
    if (r.left < N.left + pad) n.scrollLeft -= N.left + pad - r.left; else if (r.right > N.right - pad) n.scrollLeft += r.right - N.right + pad; tabsEdge(); };
  box.addEventListener('scroll', e => { if (e.target.classList.contains('dmtabs')) tabsEdge(); }, true); addEventListener('resize', tabsEdge);
  // where the free part of the screen starts: under the tab bar, also when the page's end has pushed the stuck bar up;
  // beside the side menu (from 1100 px, home.css .homelayout) nothing covers the top but staging's banner
  const barEnd = () => { const n = $('.dmtabs'); if (n && getComputedStyle(n).flexDirection === 'column') return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stagebar')) || 0;
    return n ? Math.max(n.getBoundingClientRect().bottom, (parseFloat(getComputedStyle(n).top) || 0) + n.offsetHeight) : 0; };
  // #1327: what a search found shows while the DM types: field's results (row: one of the first) come onto the screen, over a
  // phone's keyboard too. The field itself never goes under the tab bar, and comes out from under it; nothing moves when both are in sight already
  function inSight(field, row){
    if (!field || !row) return; const v = window.visualViewport, end = v ? v.offsetTop + v.height : innerHeight;
    const up = (field.closest('label') || field).getBoundingClientRect().top - barEnd() - 8, d = Math.min(row.getBoundingClientRect().bottom + 12 - end, up);   // (its label too)
    if (d > 1 || up < 0) scrollBy(0, d);
  }
  // shows tab k (a tap, ← →, a link inside the page or the address changing); nothing slides
  function showTab(k, focus){
    if (!tabOk(k) || !st.cur) return;
    const was = st.tab; st.tab = k; if (k === 'settings' && was !== k) campimg.usage();
    if (k === 'npcs') npcs.open(); else if (k === 'party') journal.open(); else if (k === 'items') items.open();
    if (k === 'rolls' && st.dice) st.dice = false;   // the tray is in the tab itself now
    if (location.hash.slice(1) !== k) try { history.replaceState(null, '', location.pathname + location.search + '#' + k); } catch (_) {}
    if (was === k && !st.dirty.has(k)) { if (focus) { const b = $('#dmt-' + k); if (b) b.focus(); } return; }
    // a tray shown over the page moves back into the Rolls tab: draw all again (cheap; it keeps one tray on the page)
    if (!$('#dmp-' + k) || $('#dmsheet') || (k === 'rolls' && !$('#dmtray')) || st.dirty.has(k)) paint();
    else {
      box.querySelectorAll('[data-dmpanel]').forEach(p => { p.hidden = p.dataset.dmpanel !== k; });
      box.querySelectorAll('[data-dmtab]').forEach(b => { const on = b.dataset.dmtab === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    }
    tabSeen();
    // scrolled down, the bar is stuck: the tab starts with its first card right under it, not halfway behind it (#1022)
    const p = $('#dmp-' + k), d = p ? p.getBoundingClientRect().top - barEnd() - 16 : 0;
    if (d < 0) scrollBy(0, d);
    if (focus) { const b = $('#dmt-' + k); if (b) b.focus(); }
  }
  addEventListener('hashchange', () => { const k = hashTab(); if (k && k !== st.tab) showTab(k); });
  // 🎲 (the phone's round button, the laptop's header button): in the Rolls tab it goes to the tray; anywhere else
  // the tray opens over the page, focus on its first die; Close, Esc or a tap beside it closes it and focus goes back
  function diceOpen(from){
    if (st.tab === 'rolls') { const tr = $('#dmtray'); if (tr) { tr.scrollIntoView({ block: 'start' }); const d = tr.querySelector('[data-die]'); if (d) d.focus({ preventScroll: true }); } return; }
    st.dice = true; st.diceFrom = from; paint();
    const d = $('#dmsheet [data-die]'); if (d) d.focus();
  }
  function diceClose(){
    if (!st.dice) return false;
    st.dice = false; paint();
    const seen = el => el && el.getClientRects().length > 0;   // (the 🎲 is fixed: no offsetParent)
    const b = $('#' + (st.diceFrom || 'dmfab')); if (seen(b)) b.focus(); else { const f = $('#dmfab'); if (seen(f)) f.focus(); else { const h = $('#dmdicebtn'); if (h) h.focus(); } }
    return true;
  }
  // A redraw replaces the elements, so the focus and the caret would drop to the page: put them back on the element
  // with the same id (a live update or a roll mid-typing; #64). Fields that are left typed in keep their text because
  // each card draws from state (dm-foes.js reads its open form first).
  function keepFocus(draw){
    const a = document.activeElement, id = a && a !== document.body && box.contains(a) && a.id;
    let sel = null; if (id) try { sel = [a.selectionStart, a.selectionEnd]; } catch (_) {}
    draw();
    const n = id && document.getElementById(id); if (!n || n === a) return;
    n.focus({ preventScroll: true }); if (sel && sel[0] !== null) try { n.setSelectionRange(sel[0], sel[1]); } catch (_) {}
  }
  // a card inside a hidden tab isn't drawn now: its tab is marked and drawn whole when it shows (spec: a live update
  // repaints only the open tab)
  const swap = (id, html) => { const el = $('#' + id); if (!el) return; const p = el.closest('[data-dmpanel]');
    if (p && p.hidden) { st.dirty.add(p.dataset.dmpanel); return; } el.outerHTML = typeof html === 'function' ? html() : html; };
  const paintBecome = () => swap('dmbecome', becomeCard());
  const paintTray = () => { const lbl = $('#dmlabel'), focus = document.activeElement === lbl; swap('dmtray', trayCard()); if (focus) { const n = $('#dmlabel'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
  // (the typed-initiative boxes, #274 A: a box taken out by the redraw fires its change event; st.painting makes the
  // change handler skip it, and keepFocus puts the focus and caret back in the same box after a live update)
  const paintTurns = () => { st.painting = true; try { keepFocus(() => { swap('dmturns', turnsCard); swap('dmoturns', ovTurnsCard); }); } finally { st.painting = false; } };
  const paintParty = () => { if (st.cur) { swap('dmparty', partyCard); swap('dmoparty', ovPartyCard); } };   // (the Overview's links come from the list)
  const paintSeats = () => { if (st.cur) keepFocus(() => swap('dmseated', seatedCard)); };
  const paintOv = () => { if (st.cur) keepFocus(() => swap('dmoparty', ovPartyCard)); };
  const paintFeed = () => { swap('dmfeed', feedCard); swap('dmolast', ovRollsCard); paintTurns(); };

  // Next turn (Combat, and the Overview's copy): the row whose turn starts; an enemy's gets its legendary actions back
  // and rolls to recharge (dm-foes.js)
  function nextTurn(){
    const T = turnsGet(), list = turnOrder(), n = list.length; if (!n) return; T.cur = curIdx(list, T); const from = { since: T.since, round: T.round, k: rowKey(list[T.cur]) };
    // past the rows that are down (#290): at most once round the list, so a list of only those still moves on
    for (let k = 0; k < n; k++) { T.cur++; if (T.cur >= n) { T.cur = 0; T.round++; } if (!list[T.cur].down) break; } T.key = rowKey(list[T.cur]); turnsSet(T); paintTurns();
    const now = list[T.cur], started = had(from, T.key); st.passed = null; st.turnOn = { since: T.since, round: T.round, k: T.key };   // (it had its start already: turnMoved, #1161)
    if (now && !now.pc && !now.lair && !started) foes.turnStart(now.name.toLowerCase()); return turnsSend();
  }
  // ── Taps (one listener for the page; the cards are redrawn, so nothing is bound to them) ──────────────────────
  box.addEventListener('click', async e => {
    const a = e.target.closest('a[data-go]');   // (a new tab or window opens the address itself)
    if (a) { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); leaveTo(a.href); } return; }
    if (e.target.id === 'dmsheetbg') { diceClose(); return; }
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.dmtab) return showTab(b.dataset.dmtab);
    const t = st.tray;
    if (b.dataset.die) { const s = +b.dataset.die; if ((+t.d[s] || 0) < 20 && count() < 40) t.d[s] = (+t.d[s] || 0) + 1; if (!single20()) t.mode = ''; return paintTray(); }
    if (b.dataset.initedit) { st.initEdit = b.dataset.initedit; st.initBad = false; paintTurns(); const n = document.getElementById('dmi-' + b.dataset.initedit); if (n) { n.focus(); n.select(); } return; }
    if (b.dataset.hide) return hideSeat(b.dataset.hide, b.dataset.h === '1');
    if (b.dataset.kick) { st.ask = { k: 'kick', character: b.dataset.kick, name: b.dataset.name }; st.tableMsg = ''; paint(); const n = $('#dmaskno'); if (n) n.focus(); return; }
    if (b.dataset.endlink) {   // another host's board link (#266)
      const L = st.link; if (L.busy || !st.cur) return; L.busy = true; L.msg = ''; paint();
      try { await api('/api/board/link/end', { table: st.cur.id, link: b.dataset.endlink }); L.msg = '{{plain:server.boardLink.ended}}'; } catch (err) { L.msg = failText(err); }
      L.busy = false; await loadLink(); paint(); return;
    }
    if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = '{{plain:home.dm.copied}}'; } catch (_) {} return; }
    if (b.dataset.mod) { t.m = Math.max(-50, Math.min(50, t.m + +b.dataset.mod)); return paintTray(); }
    if (b.dataset.mode !== undefined && b.classList.contains('tobtn')) { t.mode = b.dataset.mode; return paintTray(); }
    switch (b.id) {
      case 'dmcheck': return check();
      case 'dmjoinqr': st.joinQr = !st.joinQr; if (st.joinQr) await qrLib().catch(() => {}); paint(); { const f = $('#dmjoinqr'); if (f) f.focus(); } return;
      case 'dmblink': return linkDo('/api/board/link');
      case 'dmblinkend': return linkDo('/api/board/link/end');
      case 'dmblinknew': { st.ask = { k: 'blink' }; paint(); const n = $('#dmaskno'); if (n) n.focus(); return; }
      case 'dmblinkyes': st.ask = null; return linkDo('/api/board/link');
      case 'dmretry': return loadTables();
      case 'dmmakego': return makeTable();
      case 'dmdelyes': return endTable('/api/tables/delete');
      case 'dmnewcode': { st.ask = { k: 'code' }; st.tableMsg = ''; paint(); const n = $('#dmaskno'); if (n) n.focus(); return; }
      case 'dmaskno': st.ask = null; paint(); return;
      case 'dmaskyes': { const a = st.ask; st.ask = null; if (!a) return paint();
        return a.k === 'kick' ? tableDo('/api/tables/kick', { character: a.character }, '{{plain:home.dm.kicked}}') : tableDo('/api/tables/code', {}, '{{plain:home.dm.codeChanged}}'); }
      case 'dmcopy': { const code = st.claim && st.claim.code; try { await navigator.clipboard.writeText(code); b.textContent = '{{plain:home.dm.copied}}'; } catch (_) { const c = $('#dmcodev'); if (c) getSelection().selectAllChildren(c); } return; }
      case 'dmhid': t.hid = !t.hid; return paintTray();
      // Initiative on with no dice picked yet: a d20 to start with (an Initiative is a d20 + the modifier)
      case 'dminit': { t.init = !t.init; if (t.init && !count()) t.d = { 20: 1 }; paintTray(); const n = $('#dminit'); if (n) n.focus(); return; }
      case 'dmclear': t.d = {}; t.m = 0; t.mode = ''; st.last = null; st.trayMsg = ''; return paintTray();
      case 'dmroll': return roll();
      case 'dmpartyre': { await Promise.all([loadParty(), loadSeats()]); const r = $('#dmpartyre'); if (r) r.focus(); return; }
      // the row whose turn starts: an enemy\'s gets its legendary actions back and rolls to recharge (dm-foes.js)
      case 'dmnext': case 'dmonext': return nextTurn();
      case 'dmdicebtn': case 'dmfab': return diceOpen(b.id);
      case 'dmfindbtn': return find();
      case 'dmdiceclose': return diceClose();
      case 'dmallrolls': return showTab('rolls', true);
      // (only there while no fight is on, so there is nothing to ask: #1023)
      case 'dmfight': st.over = null; { const p = { from: pressedAfter(turnsGet()) }; turnsSet({ since: Date.now(), cur: 0, round: 1, on: true, p }); } foes.newFight(); paintTurns(); return turnsSend();
      case 'dmgoon': return goOn();
      // the fight is over: the players' strip goes away; the list starts empty (only rolls after now would count)
      case 'dmend': { const y = $('#dmturns').getBoundingClientRect().top, T = turnsGet(), id = (T.p && T.p.undo) || Date.now(), inits = store.get(initsKey()); turnsSet({ since: Date.now(), cur: 0, round: 1, on: false, p: { ends: T.since, id, ...(T.p && T.p.from ? { from: T.p.from } : {}) } });
        st.over = { tid: st.cur.id, since: turnsGet().since, id, T, inits }; foes.endFight(); paintTurns(); scrollBy(0, $('#dmturns').getBoundingClientRect().top - y);   // (its card stays put, #1022)
        const u = $('#dmundo'); if (u) u.focus({ preventScroll: true }); return turnsSend(); }
      case 'dmundo': { const o = overNow(); if (!o) return; st.over = null; st.sent = '';   // (sent again even when the server's answer to End never came)
        turnsSet(Object.assign(o.T, { p: Object.assign({}, o.T.p, { undo: o.id }) })); store.set(initsKey(), o.inits || ''); paintTurns(); const n = $('#dmend'); if (n) n.focus({ preventScroll: true }); return turnsSend(); }
      case 'dmleave': st.leaving = true; st.tableMsg = ''; return paint();
      case 'dmleaveno': st.leaving = false; return paint();
      case 'dmleaveyes': return endTable('/api/dm/leave');
    }
  });
  box.addEventListener('input', e => { if (e.target.id === 'dmlabel') st.tray.label = e.target.value; if (e.target.id === 'dmname') st.makeName = e.target.value; if (e.target.id === 'dmlink') st.campLink = e.target.value; if (e.target.dataset.initc) st.initDraft[e.target.dataset.initc] = e.target.value; });
  box.addEventListener('change', e => { if (e.target.id === 'dmcodmsel') return setCodm(e.target.value); if (e.target.dataset.initc && !st.painting) initCommit(e.target.dataset.initc, e.target.value); });
  // Escape closes the innermost thing open (DESIGN.md §3.3; #107): a question here (✕, New code, Stop being
  // the DM or Delete), else the enemy tracker's (a question, the Monster book, an open row), and the focus goes back to
  // the button that opened it. Not while the focus is somewhere else on the page (the feedback box has its own).
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const a = document.activeElement; if (a && a !== document.body && !box.contains(a)) return;
    const back = sel => { const n = sel && box.querySelector(sel); if (n) n.focus(); };
    if (st.dice && diceOver()) { e.preventDefault(); diceClose(); return; }
    if (st.initEdit) { const c = st.initEdit; st.initEdit = null; st.initBad = false; delete st.initDraft[c]; e.preventDefault(); paintTurns(); return back('[data-initedit="' + CSS.escape(c) + '"]'); }
    const no = [...box.querySelectorAll('#npcleaveno,#hbleaveno,#chleaveno')].find(n => n.getClientRects().length);   // unsaved text: Escape keeps it
    if (no) { e.preventDefault(); return no.click(); }
    if (st.ask) { const k = st.ask; st.ask = null; e.preventDefault();
      paint(); return back(k.k === 'kick' ? '[data-kick="' + CSS.escape(k.character || '') + '"]' : k.k === 'blink' ? '#dmblinknew' : '#dmnewcode'); }
    if (st.leaving) { st.leaving = false; e.preventDefault(); paint(); return back('#dmleave'); }
    if (st.cur && foes.escape()) e.preventDefault();
  });
  // the tab bar's keys, as on the home screen: ← → (↑ ↓ in the side menu; round the end), Home and End; the tab shows at once. Inside Your
  // dice over the page, Tab stays in it (a dialog)
  box.addEventListener('keydown', e => {
    if (e.key === 'Tab' && diceOver()) { const sh = $('#dmsheet'), f = sh ? [...sh.querySelectorAll('button:not([disabled]), input, select, a[href]')] : [];
      if (f.length && (e.shiftKey ? document.activeElement === f[0] : document.activeElement === f[f.length - 1])) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } return; }
    const tb = e.target.closest && e.target.closest('[data-dmtab]'); if (!tb) return;
    const TABS = tabsNow(), i = TABS.findIndex(x => x[0] === tb.dataset.dmtab), n = TABS.length;
    const j = /^Arrow(Right|Down)$/.test(e.key) ? (i + 1) % n : /^Arrow(Left|Up)$/.test(e.key) ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (j < 0) return; e.preventDefault(); showTab(TABS[j][0], true);
  });
  box.addEventListener('keydown', e => { if (e.key !== 'Enter') return;
    if (e.target.dataset && e.target.dataset.initc) { e.preventDefault(); return initCommit(e.target.dataset.initc, e.target.value); }
    if (e.target.id === 'dmlink') { e.preventDefault(); check(); } else if (e.target.id === 'dmname') { e.preventDefault(); makeTable(); } });

  // ← Sheet in the top bar when the page was opened from a sheet, as the map has it (#1327: the co-DM who plays went back over
  // the home page). The browser's own "came from" says so, a reload included; anywhere else ← Back goes home as before
  (() => {
    let u; try { u = new URL(document.referrer); } catch (_) { return; }
    const a = $('#who .toplogin'); if (!a || u.origin !== location.origin || !/^\/(?:[a-z0-9_-]{3,20}\/)?\d{4,12}\/?$/.test(u.pathname)) return;
    a.href = u.pathname; a.innerHTML = '<span aria-hidden="true">←</span> {{board.top.sheet}}';
  })();

  // ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────
  (async () => {
    const signIn = '/?next=' + encodeURIComponent('/dm' + location.search + location.hash);   // the campaign and the tab too
    if (!pb.authStore.isValid) { location.href = signIn; return; }
    // another account's saved foes: gone first (#47); its unsent ones wait for the home page's question (#405 item 7)
    if (!window.claimLocal(pb.authStore.record && pb.authStore.record.id)) { location.replace('/'); return; }
    try { await window.loginCheck(pb); }
    catch (e) { if (window.loginGone ? window.loginGone(e) : e && (e.status === 401 || e.status === 403 || e.status === 404)) { window.forcedOut(pb); location.href = signIn; return; } }
    await loadTables();
  })();
})();
