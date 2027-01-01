// Web app: the map-mode board of a table (board.html at /board/<table id>; map mode phase 1 job 2, #238; spec: the
// project doc claude/map-mode-spec.md, decisions of 18 Nov: enemies show players "bloodied" only, HP from the board:
// the DM anyone and players only their own character, anyone at the table moves any token with Undo and Redo for
// everyone, the DM's lock stops everyone else).
// What it shows: the table's battle map (the DM's pictures, board_maps), a square grid the DM lines up with it, and a
// round token per character and enemy placed on it, with an HP bar, "bloodied", conditions and the down state. Every
// open board of the table (tablet, PC, phones) shows each move within a second: it listens to single records only
// (boards/<id>, tables/<id> for the turn order, play/<id> for your own character), as server/realtime_guard.go
// allows, and reads everything again on every reconnect (PB_CONNECT), as web/sheet-boot.js does.
// Why plain DOM + CSS transforms (no canvas library): the 18 Nov spike drew a 4000 px map with 12 tokens at 60 fps at
// CPU ×6 this way, against 22 fps for PixiJS. Phones get the 2048 px copy of a map (graphics memory, not CPU, is
// their limit).
// The server decides everything (server/pb_hooks/board.pb.js, board_utils.js): this page sends one move per drop,
// shows what the server answered, and puts a token back with the server's reason when a move is refused. Offline
// ("Reconnecting…") it keeps the last board on screen and disables moves, Undo, Redo and HP: no queued moves, two of
// one token could fight.
// The board reads your own character's sheet; every other seat comes from the server's party summary on the board
// (#252: name, picture, HP, conditions, concentration), and another sheet is read only when the board itself needs it
// (readChars, #265: the sheet read rules cost the whole database per read, #325).
// HP and conditions from the board: a player changes their own character's tracker (the play record, the same field
// times and rev check as the sheet, so the sheet merges it like another device's change); the DM changes enemies
// through the fight (POST /api/foes/fight). The DM changes a seated character's through POST /api/board/hp (#252; the
// server does the arithmetic and the field times). Max HP comes from the sheet's own model (board-model.js, built from src/engine/01-model.js), never a guess.
// Texts: src/text/board.json (+ a few of the sheet's own HP and condition words, so both say the same).
// Seams for phase 2 (#253; spec "Built for phase 2"): layers #bfx (effects, world space, under the tokens) and #bfxtop
// (words and bursts, over them), neither taking taps; applyView() is the only place the view changes and tells
// BOARD.view.on listeners; board.js emits game moments as BOARD.fx events (move, hp, down, up, turn, cond) from one
// place, noticeChanges(), and slides tokens in one function, slideTokens(). Animations (#239) and spell areas (phase 2)
// use only window.BOARD, never this closure's internals. Tokens stay DOM buttons (labels, focus, keys).
// Turn mode (#239; spec Movement › Turn mode): every board shows the active token's reach (walk, then Dash in red); a
// tap on a square moves it there. Past its reach the board asks first, "Dash?" or "Move anyway?" (Menno 19 Nov: map
// mode is for fun and guidance, not a rules engine; the DM and the players stay flexible), and the whole table gets a
// toast when someone goes past their speed. The table's roll feed becomes BOARD.fx 'roll' events for the board's
// animations (web/board-anim.js; attacks aimed at an enemy come from #248).
// Phase 2 (#257 #258): the board keeps the spell areas (boards.fx) in its state and BOARD.state(), tells listeners to
// redraw (BOARD.fx 'draw'), and loads web/board-fx.js + board-fx.css only when the board has an effect or the sheet's
// 📍 Place on board opened it (loadFx); BOARD.send and BOARD.toast let the effects layer use the board's route calls and
// toasts. Summons (k "s") are tokens here like any other: the caster's ring, an emoji face, HP from the caster's
// companion on the sheet (play state.pet) or the board's own (P2-3 a), Dismiss for the caster and the DM.
// Cover shapes (#291, "simple fog"; roles: the project doc claude/map-mode-parity.md): opaque rectangles, squares and
// circles in #bcovers, over the maps and under the tokens (boards.covers; POST /api/board/cover). The DM adds one in
// two taps (Cover, then a shape: it lands in the middle of the screen), drags it, resizes it by its corners, recolours
// or removes it in the Cover panel; anyone at the table moves one unless the board is locked (on a touch screen with a
// short hold, so a finger on a big cover still pans the map). The DM sees them dimmed (Menno, 19 Nov), everyone else
// opaque. Moves, resizes and removals are in the shared Undo.
// Fog of war (#338, Menno 24 Nov 15:35): the DM paints and erases fog over the maps in the Fog panel, with a brush or a
// rectangle, or fogs or clears a whole map at once (POST /api/board/fog; the cells: server/pb_hooks/board_fog.js). Each
// map's fog is a small canvas in #bfog, over the maps, grid and covers and under the tokens, stretched over the map:
// black for players and the tablet, dimmed for the DM. An enemy under fog never reaches a player's board (the server
// takes it off: board_hooks.js syncFoes); the DM's board gets those from the routes' answers and the fight record
// (fogged) and shows them dimmed, to move, open and reveal like any token. Painting: one finger or the mouse paints,
// two fingers move and zoom; on a computer the right mouse button (or Space held) drags the map.
// Vision memory (#939 G6): on maps with "Reveal around heroes" on, cells the heroes saw before but don't see now
// (board.seen, the same encoding; the server keeps it) are drawn dim in the same canvas; the server takes the enemies
// there off players' boards as under fog. A board without seen draws as before.
// Token names (#291 job 2, Menno 19 Nov): enemies and NPCs are named by the DM screen's fight (Goblin alone, Goblin 1
// and Goblin 2 once there are two), summons by the server the same way. The token pop's ✎ renames: the DM any token
// (an enemy through the fight, so the DM screen agrees), a player their own character (on the board only) and their
// own summons (POST /api/board/name). The board tablet doesn't rename.
// Roles (#292, web/board-roles.js; the roles table in the project doc claude/map-mode-parity.md): the co-DM (named by the
// DM) gets the DM's board (st.isDm, st.coDm), not the DM journal, scenes or handouts set-up; a central screen
// (st.role "screen") also renames, places and removes cover shapes, removes spell areas, sets the grid and changes an
// enemy's HP with no numbers shown; a spectator (st.role "spectator") gets a board with no controls at all. The 📺
// panel opens a link per screen and shows the Allow cards; the server holds every rule.
// Handouts (#339): web/board-handouts.js, mounted once the table is read (its own button, panel and viewer).
// Cards on the map (#697): web/board-cards.js, mounted the same way; its layer #bcards sits over the fog, under the tokens.
// Scenes and stickers (#344): web/board-scenes.js, mounted the same way; it draws the stickers in its own layer under the tokens.
// Globals: window.BOARD (frozen; geom, view, fx, state(), motion, tokenEl, send, toast). Uses PocketBase (pocketbase.umd.js) and BOARD_MODEL
// (board-model.js).
(() => {
  'use strict';
  const pb = new PocketBase(location.origin);
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ID = /^[a-z0-9]{15}$/;
  const TID = (location.pathname.match(/^\/board\/([a-z0-9]{15})\/?$/) || [])[1] || (new URLSearchParams(location.search).get('t') || '');
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
  const FINE = matchMedia('(hover: hover) and (pointer: fine)');
  // a phone: Follow me starts on, the token pop is a bottom sheet, maps come as the 2048 px copy
  const phone = () => !FINE.matches && Math.min(innerWidth, innerHeight) < 600;
  const SMALL_MAPS = Math.max(screen.width, screen.height) < 1100;
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* storage full or blocked: the view just isn't kept */ } } };
  // The 14 conditions, as the sheet has them (src/engine/03-play-state.js CONDS): name, D&D Beyond id, emoji
  const CONDS = [['Blinded', 1, '🙈'], ['Charmed', 2, '💞'], ['Deafened', 3, '🙉'], ['Frightened', 5, '😱'], ['Grappled', 6, '🤼'],
    ['Incapacitated', 7, '💫'], ['Invisible', 8, '👻'], ['Paralyzed', 9, '🧊'], ['Petrified', 10, '🗿'], ['Poisoned', 11, '🤢'],
    ['Prone', 12, '🛌'], ['Restrained', 13, '⛓️'], ['Stunned', 14, '😵'], ['Unconscious', 15, '💤']];
  const COND_EMO = Object.fromEntries(CONDS.map(c => [c[0], c[2]]));
  // the players' ring colours (one per character, from its id), all at least 3:1 against the light and dark parchment
  const RINGS = ['#2E7DB8', '#2F8F4E', '#8A5CC2', '#C77A12', '#1F8F8A', '#B8487A', '#5A6FD1', '#7A8F1F'];
  const ringOf = id => RINGS[[...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % RINGS.length];
  const SIZES = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
  // summons' faces (#258): the server keeps an icon key (board_fx.js checkSummons, ic), the board draws an emoji
  const SUMMON_EMO = { owl: '🦉', bat: '🦇', cat: '🐈', frog: '🐸', hawk: '🦅', lizard: '🦎', rat: '🐀', raven: '🐦‍⬛', spider: '🕷️', weasel: '🦡',
    weapon: '🗡️', hand: '✋', steed: '🐎', beast: '🐾', spirit: '👻', fey: '🧚', elemental: '🌪️', undead: '💀', construct: '⚙️', celestial: '😇', fiend: '😈', sphinx: '🦁' };

  // ── State ───────────────────────────────────────────────────────────────────────────────────────────────
  const st = {
    me: '', isDm: false, coDm: false, role: '', dmId: '', name: '', members: [],   // members: [{character, name}] from GET /api/tables
    mine: '', seatUser: {},                                 // your character here; account id → its seat (whoName)
    board: null, maps: [], fileToken: '', fileTokenAt: 0, chars: {},   // chars: character id → {rec, D, play, playId, rev, pic}
    fight: null, fightV: 0, turns: null, live: false, started: false,
    view: { x: 0, y: 0, z: 1 }, follow: false, mode: '',    // mode: '' | 'grid' | 'corners' | 'maps'
    corners: [], pop: null, panel: '', mapSel: '', dragging: null, feed: '', ask: null,
    lineup: '',   // the map the DM is lining up on the board grid (#690): half see-through, on top, with a size handle
    coverSel: '', coverCol: '',   // the DM's selected cover (Cover panel) and the colour the next one gets
    sel: new Set(), selBox: false,   // multi-select (#347): the picked tokens; selBox: the next drag on the map draws a box
    fogged: { t: [], f: [], s: [], mf: {}, mr: {}, ms: {} },     // the DM's board: the enemies under fog (#338), from the routes' answers and the fight record
    fogDraft: null, fogGen: 0,    // the DM's fog being painted: {map id: cells} until the server has it
    fogTool: Object.assign({ add: true, rect: false, size: 2 }, ls.get('dt-board-fog-tool') || {}),
  };
  const COVER_COLS = ['night', 'stone', 'parchment', 'forest', 'water'];
  const COVER_KEY = 'dt-board-cover-col';
  const VIEW_KEY = 'dt-board-view-' + TID;
  const BOARD_DEVICE = (() => { let d = ls.get('dt-board-device'); if (typeof d !== 'string' || !/^[a-z0-9]{8,16}$/.test(d)) {
    d = 'b' + Array.from(crypto.getRandomValues(new Uint8Array(11)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); ls.set('dt-board-device', d); } return d; })();
  let CLOCK = 0;
  const tick = () => (CLOCK = Math.max(Date.now(), CLOCK + 1));

  const api = (path, body) => pb.send(path, { method: 'POST', body, requestKey: null });
  // The save state top right (#538): the board saves as it goes, so it shows "Saving…" while any change this page sent
  // (the board's own calls and its parts': walls, marks, scenes, stickers, handouts; the map upload's fetch too) is on
  // its way, and "Saved" once none is. Hidden until the first change, and offline (the reconnecting pill says that).
  let sending = 0;
  function paintSave() { const el = $('#bsave'); if (!el) return; el.hidden = !st.saveSeen || !st.live;
    const t = sending ? '{{plain:board.top.saving}}' : '{{plain:board.top.saved}}'; if (el.textContent !== t) el.textContent = t; el.classList.toggle('on', !!sending); }
  function saving(p) { sending++; st.saveSeen = true; paintSave(); const done = () => { sending--; paintSave(); }; p.then(done, done); return p; }
  { const send = pb.send.bind(pb); pb.send = (path, o) => { const p = send(path, o); return o && o.method && o.method !== 'GET' && !/^\/api\/(realtime|collections)\b/.test(path) ? saving(p) : p; }; }   // (not realtime subscribing nor sign-in refreshes)
  { const once = window.onceSend; window.onceSend = (...a) => saving(once(...a)); }   // still "Saving…" in the second before it tries again (#1202)
  // a cover, a spell area or a summon placed: a press without an answer makes one (#1207); the other changes go as they are
  const newOnce = (path, body) => { const b = Object.assign({ table: TID }, body); return body.op === 'place' ? window.onceSend(pb, path, b) : api(path, b); };
  const noSuchMap = e => !!(e && e.response && /^board: bad map\b/i.test(e.response.message));   // the server's words for a map deleted meanwhile, on another screen (#1304)
  const errText = e => (noSuchMap(e) ? '{{plain:board.msg.mapGone}}' : e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.response && typeof e.response.message === 'string' && e.response.message && e.status && e.status < 500 ? e.response.message : '{{plain:board.msg.notSent}}');

  // ── Toasts ──────────────────────────────────────────────────────────────────────────────────────────────
  // toast(text, kind[, el]): el, a toast it made before, is changed in place ("Sending the map…" becomes "Map added",
  // #538 job 4: they stacked). Returns the toast, for that. kind 'stay': something still going on, up until it is changed.
  function toast(text, kind, el) {
    const box = $('#btoasts'); if (!box) return null;
    if (!el || !el.isConnected) { el = document.createElement('div'); box.appendChild(el); while (box.children.length > 3) (box.querySelector('.btoast:not(.stay)') || box.firstChild).remove(); }
    el.className = 'btoast' + (kind ? ' ' + kind : ''); el.textContent = text; clearTimeout(el.tm);
    if (kind !== 'stay') el.tm = setTimeout(() => { el.classList.add('out'); el.tm = setTimeout(() => el.remove(), 200); }, 4000);
    return el;
  }

  // a toast with a button (Undo, or the label given), up for 8 s (#866; the tray's placings too, #1026; a new map's Bring the table here, #1216)
  function undoToast(text, run, label, was) {
    const el = toast(text, '', was); if (!el) return null;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = label || '{{plain:board.fog.undo}}';
    b.addEventListener('click', () => { el.remove(); run(); }); el.appendChild(b);
    clearTimeout(el.tm); el.tm = setTimeout(() => { el.classList.add('out'); el.tm = setTimeout(() => el.remove(), 200); }, 8000);
    return el;
  }

  // A board's maps: 12 (#698, Menno 8 Dec; was 5), as the server's mapMax in server/board_maps.go.
  const MAPS_MAX = 12;

  // ── Big pictures shrink here first (#538 job 4, Menno 1 Dec: "a 20 MB map should just go in") ─────────────────────
  // Maps, handouts, own stickers and VTT maps: a picture over 10 MB or 8 megapixels (the server's caps: mapMaxBytes and
  // decodeUpload's memory limit, server/board_maps.go and portrait.go) is redrawn here at most 4096 px a side and 8 MP,
  // as WebP (JPEG on a browser without it), stepping the quality down until it fits `room` bytes. A smaller one goes
  // as it is. Over 100 MB isn't tried (a phone runs out of memory); null when this device can't open the picture and
  // it's too big to send as it is. The result can still be over `room` (noise-like pictures): the caller says so.
  const PIC_ROOM = 10 * 1024 * 1024 - 64 * 1024, PIC_EDGE = 4096, PIC_PIXELS = 8e6, PIC_MAX = 100 * 1024 * 1024;
  async function shrinkPic(file, room, always) {
    room = room || PIC_ROOM;
    if (!file || file.size > PIC_MAX) return null;
    let bmp; try { bmp = await createImageBitmap(file); } catch (_) { return file.size <= room && !always ? file : null; }
    const k = Math.min(1, PIC_EDGE / Math.max(bmp.width, bmp.height), Math.sqrt(PIC_PIXELS / (bmp.width * bmp.height)));
    if (k === 1 && file.size <= room && !always) { if (bmp.close) bmp.close(); return file; }
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.floor(bmp.width * k)); c.height = Math.max(1, Math.floor(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
    const blobOf = (type, q) => new Promise(res => c.toBlob(b => res(b), type, q));
    let pic = null;
    for (const q of [0.9, 0.8, 0.7, 0.6]) {
      pic = await blobOf('image/webp', q);
      if (!pic || pic.type !== 'image/webp') pic = await blobOf('image/jpeg', q);   // a browser that can't make WebP
      if (pic && pic.size <= room) break;
    }
    c.width = c.height = 0;   // the canvas's memory back at once (a phone)
    return pic && new File([pic], String(file.name || 'picture').replace(/\.[a-z0-9]{2,5}$/i, '') + (pic.type === 'image/webp' ? '.webp' : '.jpg'), { type: pic.type });
  }

  // ── Area saves in one go (#346; server: board_hooks.js saves, boards.ask) ───────────────────────────────────────────
  // The spell area's caster or the DM taps 🛡️ Ask for saves in the area's bar (web/board-fx.js): a form (ability, DC,
  // half on a success; filled from the sheet when it placed the spell), then everyone inside gets the prompt on their
  // own sheet. This panel (#bsaves, the DM's and the asker's boards) lists the characters' results as they come in; the
  // DM's also lists the enemies inside, rolls their saves (Roll enemy saves: each with its own save bonus, behind the
  // screen; Paralyzed, Petrified, Stunned and Unconscious fail Str and Dex saves), and applies the damage once: full on a
  // failure, half or none on a success, characters through POST /api/board/hp (their concentration checks follow),
  // enemies in one fight save. End closes it for everyone. Enemies' results stay on this board only.
  const ABS6 = ['str', 'dex', 'con', 'int', 'wis', 'cha'], AB_NAME = { str: '{{plain:board.extras.abStr}}', dex: '{{plain:board.extras.abDex}}', con: '{{plain:board.extras.abCon}}',
    int: '{{plain:board.extras.abInt}}', wis: '{{plain:board.extras.abWis}}', cha: '{{plain:board.extras.abCha}}' };
  const askSt = { form: null, foes: {}, id: '', dmg: '', busy: false };
  function mayAsk(fxId) {
    const f = st.board && (st.board.fx || []).find(x => x.id === fxId); if (!f || !st.live || TABLET) return false;
    return st.isDm || (f.by !== 'dm' && !!st.chars[f.by] && st.chars[f.by].rec && st.chars[f.by].rec.owner === st.me);
  }
  function askOpen(fxId) {
    if (!mayAsk(fxId)) return;
    const f = st.board.fx.find(x => x.id === fxId), sv = f.sv || {};
    let ab = sv.ab || ''; if (!ab) { try { ab = (window.BOARD_FX_SAVE && window.BOARD_FX_SAVE(f)) || ''; } catch (_) {} }
    askSt.form = { fx: fxId, sp: f.sp, ab: ABS6.includes(ab) ? ab : 'dex', dc: sv.dc ? String(sv.dc) : '', half: sv.dc ? !!sv.half : true };
    paintAsk(); const d = $('#baskdc'); if (d && !d.value) d.focus({ preventScroll: true });
  }
  const askMine = () => { const a = st.board && st.board.ask; return !!a && (st.isDm || a.by === st.me || (a.by !== 'dm' && !!st.chars[a.by] && !!st.chars[a.by].rec && st.chars[a.by].rec.owner === st.me)); };   // (a.by === st.me: an ask from before #352)
  function paintAsk() {
    let el = $('#bsaves'); const a = st.board && st.board.ask, F = askSt.form;
    if (a && a.id !== askSt.id) { askSt.id = a.id; askSt.foes = {}; askSt.dmg = ''; }
    if (!F && !askMine()) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('section'); el.id = 'bsaves'; el.className = 'bsaves'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'false'); el.setAttribute('aria-labelledby', 'basktitle'); document.body.appendChild(el); }
    const had = document.activeElement && el.contains(document.activeElement) ? (document.activeElement.id || document.activeElement.dataset.ask || '') : '';
    if (F) {
      el.innerHTML = '<div class="bfxtxt"><b id="basktitle">{{board.extras.askTitle name=' + esc(F.sp) + '}}</b><span class="small muted">{{board.extras.askHint}}</span></div>'
        + '<div class="bfxforms" role="group" aria-label="{{attr:board.extras.askAbility}}">' + ABS6.map(k => '<button type="button" class="chip' + (F.ab === k ? ' on' : '') + '" data-ask="ab" data-v="' + k + '" aria-pressed="' + (F.ab === k) + '">' + AB_NAME[k] + '</button>').join('') + '</div>'
        + '<div class="baskrow"><label class="baskdc"><span>{{board.extras.askDc}}</span><input id="baskdc" type="number" inputmode="numeric" min="1" max="40" enterkeyhint="done" value="' + esc(F.dc) + '"></label>'
        + '<label class="baskhalf"><input type="checkbox" id="baskhalf"' + (F.half ? ' checked' : '') + '> {{board.extras.askHalf}}</label></div>'
        + '<div class="bfxbtns"><button type="button" class="btn" data-ask="cancel">{{board.fx.cancel}}</button><button type="button" class="btn primary" data-ask="send"' + (askSt.busy ? ' disabled' : '') + '>🛡️ {{board.extras.askGo}}</button></div>';
    } else {
      const nameOf = id => { const t = (st.board.tokens || []).find(x => x.id === id); return t ? String(info(t).name || '?') : '?'; };
      const row = (n, r, wait) => '<li><span class="baskn">' + esc(n) + '</span>' + (r ? '<b class="' + (r.ok ? 'ok' : 'bad') + '">' + r.t + ' ' + (r.ok ? '✓ {{board.extras.askSaved}}' : '✕ {{board.extras.askFailed}}') + '</b>' : '<span class="muted small">' + wait + '</span>') + '</li>';
      const chars = (a.c || []).map(id => row(nameOf(id), (a.res || {})[id], '{{board.extras.askWaiting}}')).join('');
      const foes = st.isDm ? (a.f || []).map(id => row(nameOf(id), askSt.foes[id], '—')).join('') : '';
      const all = (a.c || []).length + (st.isDm ? (a.f || []).length : 0), done = (a.c || []).filter(id => (a.res || {})[id]).length + (st.isDm ? (a.f || []).filter(id => askSt.foes[id]).length : 0);
      el.innerHTML = '<div class="bfxtxt"><b id="basktitle">{{board.extras.askOpen name=' + esc(a.sp) + ' ability=' + esc(AB_NAME[a.ab] || a.ab) + ' dc=' + a.dc + '}}</b><span class="small muted">'
        + esc('{{plain:board.extras.askCount n=' + done + ' total=' + all + '}}') + (a.half ? ', {{board.extras.askHalfShort}}' : '') + '</span></div>'
        + '<ul class="basklist">' + chars + foes + '</ul>'
        + (st.isDm ? '<div class="baskrow">' + ((a.f || []).length ? '<button type="button" class="btn" data-ask="foes"' + (askSt.busy || (a.f || []).every(id => askSt.foes[id]) ? ' disabled' : '') + '>🎲 {{board.extras.askFoes}}</button>' : '')
          + '<label class="baskdc"><span>{{board.extras.askDamage}}</span><input id="baskdmg" type="number" inputmode="numeric" min="1" max="999" enterkeyhint="done" value="' + esc(askSt.dmg) + '"></label></div>' : '')
        + '<div class="bfxbtns"><button type="button" class="btn" data-ask="end">{{board.extras.askEnd}}</button>'
        + (st.isDm ? '<button type="button" class="btn primary" data-ask="apply"' + (askSt.busy || !st.live ? ' disabled' : '') + '>{{board.extras.askApply}}</button>' : '') + '</div>';
    }
    if (had) { const n = had[0] === 'b' ? $('#' + had) : el.querySelector('[data-ask="' + had + '"]'); if (n) n.focus({ preventScroll: true }); }
  }
  async function askAct(act, b) {
    const F = askSt.form, a = st.board && st.board.ask;
    if (act === 'ab' && F) { F.ab = b.dataset.v; paintAsk(); return; }
    if (act === 'cancel') { askSt.form = null; paintAsk(); return; }
    if (act === 'send' && F) {
      const dc = Math.floor(+(($('#baskdc') || {}).value || 0)); F.dc = String(dc || ''); F.half = !!(($('#baskhalf') || {}).checked);
      if (!(dc >= 1 && dc <= 40)) { const d = $('#baskdc'); if (d) d.focus(); toast('{{plain:board.extras.askNeedDc}}', 'bad'); return; }
      askSt.busy = true; paintAsk();
      try { const r = await api('/api/board/saves', { table: TID, op: 'ask', fx: F.fx, ab: F.ab, dc, half: F.half }); askSt.form = null; if (st.board) st.board.ask = r.ask;
        toast('{{plain:board.extras.askSent n=' + ((r.ask.c || []).length) + '}}'); }
      catch (e) { toast(errText(e), 'bad'); }
      askSt.busy = false; paintAsk(); return;
    }
    if (!a) return;
    if (act === 'end') { try { await api('/api/board/saves', { table: TID, op: 'end', ask: a.id }); if (st.board) st.board.ask = null; } catch (e) { toast(errText(e), 'bad'); } paintAsk(); return; }
    if (!st.isDm) return;
    if (act === 'foes') { askSt.busy = true; paintAsk(); await askFoes(a); askSt.busy = false; paintAsk(); return; }
    if (act === 'apply') {
      const d = Math.floor(+(($('#baskdmg') || {}).value || 0)); askSt.dmg = d ? String(d) : '';
      if (!(d >= 1 && d <= 999)) { const n = $('#baskdmg'); if (n) n.focus(); toast('{{plain:board.extras.askNeedDmg}}', 'bad'); return; }
      const hit = r => !r ? 0 : r.ok ? (a.half ? Math.floor(d / 2) : 0) : d;
      askSt.busy = true; paintAsk();
      for (const id of a.c || []) { const n = hit((a.res || {})[id]); if (n) await dmChange(id, { delta: -n }); }
      const foes = (a.f || []).filter(id => hit(askSt.foes[id]));
      if (foes.length) await fightChangeMany(c => { if (foes.includes(c.id)) c.hp = Math.max(0, c.hp - hit(askSt.foes[c.id])); });
      const skipped = (a.c || []).filter(id => !(a.res || {})[id]).length + (a.f || []).filter(id => !askSt.foes[id]).length;
      toast(skipped ? '{{plain:board.extras.askApplied}} {{plain:board.extras.askSkipped n=' + skipped + '}}' : '{{plain:board.extras.askApplied}}');
      try { await api('/api/board/saves', { table: TID, op: 'end', ask: a.id }); if (st.board) st.board.ask = null; } catch (_) {}
      askSt.busy = false; paintAsk();
    }
  }
  // the enemies' saves: d20 + the type's save bonus (or the ability's modifier), through the server, behind the screen
  async function askFoes(a) {
    try { const r = await pb.send('/api/foes/fight?table=' + encodeURIComponent(TID), { requestKey: null }); st.fight = r.fight; } catch (_) {}
    const i = ABS6.indexOf(a.ab);
    for (const id of a.f || []) {
      if (askSt.foes[id]) continue;
      const c = st.fight && (st.fight.copies || []).find(x => x.id === id), ty = c && st.fight.types ? st.fight.types[c.t] : null; if (!c || !ty) continue;
      if ((a.ab === 'str' || a.ab === 'dex') && (c.cond || []).some(n => ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].includes(n))) { askSt.foes[id] = { t: 0, ok: false }; continue; }
      const sv = Array.isArray(ty.sv) && ty.sv[i] != null ? +ty.sv[i] : Array.isArray(ty.ab) && ty.ab[i] != null ? Math.floor((+ty.ab[i] - 10) / 2) : 0;
      try { const r = await api('/api/roll', { table: TID, dice: [{ n: 1, s: 20 }], mod: sv, label: String(c.name || '?').slice(0, 50) + ' ' + AB_NAME[a.ab] + ' save', kind: 'save', to: 'dm' });
        askSt.foes[id] = { t: +r.total, ok: +r.total >= a.dc }; } catch (e) { toast(errText(e), 'bad'); break; }
      paintAsk();
    }
  }
  // src: a new id for each save, so one that arrives twice never lays its own change again (#1202; table_utils.js
  // keepChanges). Not one per page: a Hide pressed right after damage would then put the enemy's HP back
  const saveFight = v => api('/api/foes/fight', { table: TID, fight: st.fight, v, src: window.onceKey(16) });
  // several enemies' HP in one fight save (fightChange changes one copy)
  async function fightChangeMany(fn) {
    let v; try { const r = await pb.send('/api/foes/fight?table=' + encodeURIComponent(TID), { requestKey: null }); st.fight = r.fight; v = r.v; } catch (e) { toast(errText(e), 'bad'); return; }
    (st.fight.copies || []).forEach(fn);
    try { const r = await saveFight(v); st.fight = r.fight; st.fightV = r.v; drawTokens(); paintTray(); }
    catch (e) { toast(errText(e), 'bad'); readFight(); }
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-ask]'); if (b && b.closest('#bsaves')) askAct(b.dataset.ask, b); });
  document.addEventListener('input', e => { if (e.target && e.target.id === 'baskdmg') askSt.dmg = e.target.value; else if (e.target && e.target.id === 'baskdc' && askSt.form) askSt.form.dc = e.target.value; });

  // ── Your turn on your phone (#346) ───────────────────────────────────────────────────────────────
  // The same as the sheet's (src/engine/23b-turns.js turnAlert): on your character's turn a buzz where the phone allows
  // and a banner; "You're next" once per coming turn of yours (fight + the round it falls in), so a Hidden enemy's turn
  // showing up in between never buzzes again. Only on a player's own board with a character here (not the DM's, who
  // runs every creature and has the turn strip, not even with a character of their own, #1029; a co-DM is
  // still a player; not a
  // tablet), only while on screen, never on the first read, and from the DM's first Next turn on (#1334, as the sheet);
  // ☰ → Your turn alerts on the sheet turns it off
  // (localStorage dt-turn-alert). The order is the players' view the server keeps (Hidden rows already left out).
  // moved: the fight in which the first Next turn happened. myMove: "Your move: 6 squares" while it is your turn (paintMove)
  const alertSeen = { mine: '', next: '', started: false, moved: 0, turns: null };
  let myMove = '';
  function turnAlertKeys() {
    const T = st.turns, L = T && Array.isArray(T.list) ? T.list : [], n = L.length, me = st.mine;
    if (!turnsOn() || !n || !me || TABLET || (st.isDm && !st.coDm)) return { mine: '', next: '' };
    const cur = Math.min(n - 1, Math.max(0, Math.floor(+T.cur) || 0)), round = Math.max(1, Math.floor(+T.round) || 1);
    const mine = L[cur] && L[cur].c === me ? T.since + ':' + round + ':' + cur : '';
    const next = !mine && n > 1 && L[(cur + 1) % n] && L[(cur + 1) % n].c === me ? T.since + ':' + (round + (cur + 1 >= n ? 1 : 0)) : '';
    return { mine, next, round };
  }
  // a Hidden enemy on top had its turn: only its row is gone, the rest stayed as it was (the same rule as trPassed in src/engine/23b-turns.js)
  const figurePassed = (o, t) => !!(o && t && Array.isArray(o.list) && Array.isArray(t.list) && t.list.length && o.since === t.since && +o.round === 1 && !+o.cur
    && o.list.length === t.list.length + 1 && o.list[0].n === '{{plain:home.dm.hiddenRow}}' && !o.list[0].c && o.list[0].t == null
    && t.list.every((x, i) => { const y = o.list[i + 1]; return x.n === y.n && (x.c || '') === (y.c || '') && (x.t ?? null) === (y.t ?? null); }));
  function turnAlertCheck(quiet) {
    const k = turnAlertKeys(), T = st.turns;
    // while everyone still rolls, the top of the list is only the highest so far: nobody is called yet (the same rule as
    // trSet in src/engine/23b-turns.js, #1326; kept, as the list can come back to its first row in round 1)
    if (turnsOn() && (T.cur > 0 || T.round > 1 || figurePassed(alertSeen.turns, T))) alertSeen.moved = T.since;
    alertSeen.turns = T;
    const on = turnsOn() && alertSeen.moved === T.since; if (!on) k.next = '';
    const mineNow = on && k.mine && k.mine !== alertSeen.mine, nextNow = k.next && k.next !== alertSeen.next;
    alertSeen.mine = k.mine; alertSeen.next = k.next;
    if (quiet) return;
    if (mineNow) turnAlert('mine', k.round); else if (nextNow) turnAlert('next', k.round);
  }
  function turnAlert(kind, round) {
    let on = true; try { on = localStorage.getItem('dt-turn-alert') !== 'off'; } catch (_) {}
    if (!on || document.visibilityState === 'hidden') return;
    try { if (navigator.vibrate) navigator.vibrate(kind === 'mine' ? [180, 90, 180] : 90); } catch (_) {}
    const old = $('#turnalert'); if (old) old.remove();
    const el = document.createElement('div'); el.id = 'turnalert'; el.className = 'turnalert pre ' + kind; el.setAttribute('role', 'status');
    el.innerHTML = '<span class="emo" aria-hidden="true">' + (kind === 'mine' ? '⚔️' : '⏱️') + '</span><span class="tatxt"><b>'
      + (kind === 'mine' ? '{{board.extras.yourTurn}}' : '{{board.extras.youreNext}}') + '</b><span class="small">{{board.extras.round n=' + (+round || 1) + '}}</span></span>'
      + '<button type="button" class="x" aria-label="{{attr:board.extras.closeAlert}}">×</button>';
    el.addEventListener('click', () => el.remove());
    document.body.appendChild(el); alertMove();
    requestAnimationFrame(() => el.classList.remove('pre'));
    setTimeout(() => { if (el.isConnected) el.remove(); }, kind === 'mine' ? 6000 : 4000);
  }
  // on a phone the banner lies over the title card, so it says the card's move line itself, and counts along (#1334)
  function alertMove() { const s = myMove && $('#turnalert.mine .small'); if (s && s.textContent !== myMove) s.textContent = myMove; }

  // ── Who's who ───────────────────────────────────────────────────────────────────────────────────────────
  const memberName = id => { const m = st.members.find(x => x.character === id); return m ? m.name : ''; };
  // a user id (an undo entry's "by") as a name: you, the DM, or the owner of a character this board can read
  function whoName(uid) {
    if (!uid) return '{{plain:board.who.someone}}';
    if (uid === st.me) return '{{plain:board.who.you}}';
    if (uid === st.dmId) return '{{plain:board.who.dm}}';
    if (uid === 'tablet') return '{{plain:board.who.tablet}}';
    for (const id of Object.keys(st.chars)) { const c = st.chars[id]; if (c && c.rec && c.rec.owner === uid) return c.rec.name || memberName(id); }
    const cid = st.seatUser && st.seatUser[uid], seat = cid && ((st.board && st.board.party) || []).find(x => x && x.id === cid);
    if (cid) return (seat && seat.n) || memberName(cid) || '{{plain:board.who.someone}}';
    return '{{plain:board.who.someone}}';
  }
  // ── Condition timers (#346): the arithmetic is server/pb_hooks/cond_timers.js, served as it is as /cond-timers.js
  // (window.COND_TIMERS; #535: one source with the server and the sheet). tmOf turns a tracker's ctm into
  // {condition: rounds left} for the running order (only those still running).
  const { tmLeft, tmNew } = window.COND_TIMERS;

  function tmOf(ctm) {
    const out = {}; if (!ctm || typeof ctm !== 'object') return out;
    for (const n of Object.keys(ctm)) { const l = tmLeft(ctm[n], st.turns); if (l !== null && l > 0 && COND_EMO[n]) out[n] = l; }
    return out;
  }
  // A token as the board shows it: name, picture, HP (when this board may read it), conditions, bloodied, down
  function info(t) {
    if (t.k === 'f') {
      const f = (st.board.foes || []).find(x => x.id === t.id) || { n: '?', b: false, d: false, cond: [] };
      const c = st.isDm && st.fight ? (st.fight.copies || []).find(x => x.id === t.id) : null;
      // the DM's own picture for this enemy type (#278 job 2): through the board's route, only while it stands here
      const npc = npcOf(f);
      const pic = (f.pv && /^[a-z0-9]{1,16}$/.test(f.pv) && st.fileToken ? '/api/board/foe/' + TID + '/' + t.id + '?v=' + f.pv + '&token=' + encodeURIComponent(st.fileToken) : '') || (npc ? npcArt(npc.r) : '') || monsterArt(f.mi);   // else the painted NPC or book monster token (#538 job 5)
      // the DM sees the copy as it is; players what the DM lets them (#263: the server's summary, an HP bar in tenths at most)
      const ty = c && st.fight.types ? st.fight.types[c.t] : null;   // its type's AC (#347): the DM's own fight record, never the players' board
      if (c) return { ac: ty && Number.isFinite(+ty.ac) && +ty.ac > 0 ? +ty.ac : null, name: c.name || f.n, pic, look: LOOKS.includes(f.ic) ? f.ic : '', mi: typeof f.mi === 'string' && /^[a-z0-9-]{1,40}$/.test(f.mi) ? f.mi : '', npc, foe: true, readable: true, hp: c.hp, max: c.max, temp: 0, cond: Array.isArray(c.cond) ? c.cond : [], conc: null,
        bloodied: c.hp > 0 && c.hp * 2 < c.max, down: c.hp <= 0, ring: '#B3261E', mine: false, mayEdit: true, vis: visOf(c), lvl: levelOf(c) };
      return { name: f.n, pic, look: LOOKS.includes(f.ic) ? f.ic : '', mi: typeof f.mi === 'string' && /^[a-z0-9-]{1,40}$/.test(f.mi) ? f.mi : '', npc, foe: true, readable: false, hp: null, max: null, temp: 0, bar: Number.isInteger(f.p) ? Math.max(0, Math.min(10, f.p)) / 10 : null,
        cond: f.cond || [], conc: null, bloodied: !!f.b, down: !!f.d, ring: '#B3261E', mine: false, mayEdit: false };
    }
    if (t.k === 's') return summonInfo(t);
    const ch = st.chars[t.id], seat = ((st.board && st.board.party) || []).find(x => x && x.id === t.id);
    // a name given on the board (#291) wins over the sheet's own
    const name = (typeof t.n === 'string' && t.n) || (ch && ch.rec && ch.rec.name) || (seat && seat.n) || memberName(t.id) || '?';
    // a sheet this board can't read: the server's party summary (#252; Menno 19 Nov: everyone at the table sees every
    // seat's HP and conditions, the tablet too). Its picture through GET /api/board/pic, with the board's file token.
    if ((!ch || !ch.D) && seat && +seat.max > 0) {
      const max = +seat.max, hp = Math.min(Math.max(0, +seat.hp || 0), max);
      const pic = seat.pic && st.fileToken ? '/api/board/pic/' + TID + '/' + t.id + '?token=' + encodeURIComponent(st.fileToken) : ddbImg(seat.av);
      return { ac: +(st.acs || {})[t.id] > 0 ? +st.acs[t.id] : null, name, pic, foe: false, readable: true, hp, max, temp: Math.max(0, +seat.temp || 0), cond: (Array.isArray(seat.cond) ? seat.cond : []).filter(n => COND_EMO[n]),
        tm: tmOf(seat.tm), conc: seat.conc ? String(seat.conc) : null, bloodied: hp > 0 && hp * 2 < max, down: hp <= 0, ring: ringOf(t.id), mine: false, mayEdit: st.isDm };
    }
    if (!ch || !ch.D) return { name, pic: '', foe: false, readable: false, hp: null, max: null, temp: 0, cond: [], conc: null, bloodied: false, down: false, ring: ringOf(t.id), mine: false, mayEdit: false };
    const s = ch.play && ch.play.stamp === ch.rec.data.syncedAt ? ch.play : null;
    const hp = s && Number.isFinite(+s.hp) ? Math.min(Math.max(0, +s.hp), ch.D.hpMax) : ch.D.hpCur;
    const cond = s ? CONDS.filter(c => s.cond && s.cond[c[0]]).map(c => c[0]) : CONDS.filter(c => (ch.rec.data.conditions || []).includes(c[1])).map(c => c[0]);
    const mine = ch.rec.owner === st.me;
    return { ac: +ch.D.ac > 0 ? +ch.D.ac : +(st.acs || {})[t.id] > 0 ? +st.acs[t.id] : null, name, pic: ch.rec && ch.rec.portrait && st.fileToken ? pb.files.getURL(ch.rec, ch.rec.portrait, { token: st.fileToken }) : ch.pic || '', foe: false, readable: true, hp, max: ch.D.hpMax, temp: s ? Math.max(0, +s.temp || 0) : Math.max(0, +(ch.rec.data.hp || {}).temp || 0),
      cond, tm: tmOf(s && s.ctm), conc: s && s.conc ? s.conc : null, bloodied: hp > 0 && hp * 2 < ch.D.hpMax, down: hp <= 0, ring: ringOf(t.id), mine, mayEdit: mine || st.isDm };
  }
  // A summon (#258, P2-3 a): a D&D Beyond creature's HP is its caster's companion on the sheet (play state.pet, §12c),
  // read like the caster's own HP (only when this board may read that sheet); any other's HP is on the board (t.hp).
  // Its ring is its caster's colour. Its caster and the DM change its HP.
  function summonInfo(t) {
    const ch = t.of && t.of !== 'dm' ? st.chars[t.of] : null, mine = !!(ch && ch.rec && ch.rec.owner === st.me);
    const base = { name: t.n || '?', pic: '', emo: SUMMON_EMO[t.ic] || '✨', foe: false, summon: true, of: t.of, temp: 0, cond: [], conc: null,
      ring: t.of === 'dm' ? '#B3261E' : ringOf(t.of), mine, mayEdit: mine || st.isDm, readable: false, hp: null, max: null, bloodied: false, down: false,
      caster: t.of === 'dm' ? '{{plain:board.who.dm}}' : ((ch && ch.rec && ch.rec.name) || memberName(t.of) || '?') };
    let hp = null, max = null, temp = 0;
    if (t.pet != null) {
      const cr = ch && ch.rec && ch.rec.data && Array.isArray(ch.rec.data.creatures) ? ch.rec.data.creatures.find(c => String(c.id) === String(t.pet)) : null;
      if (cr) { const s = ch.play && ch.play.stamp === ch.rec.data.syncedAt ? ch.play : null, ps = s && s.pet && s.pet[cr.id];
        max = +cr.hpMax || 1; hp = ps && typeof ps === 'object' ? Math.min(max, Math.max(0, +ps.hp || 0)) : Math.max(0, max - (+cr.removed || 0)); temp = ps ? Math.max(0, +ps.temp || 0) : 0; }
      base.mayEdit = mine;   // a D&D Beyond creature's HP lives on its caster's sheet: only that player's board writes it
    } else if (t.hp) { hp = t.hp.now; max = t.hp.max; }
    if (max != null) Object.assign(base, { readable: true, hp, max, temp, bloodied: hp > 0 && hp * 2 < max, down: hp <= 0 });
    else base.mayEdit = false;
    return base;
  }
  const label = (t, i) => {
    let s = i.name;
    if (i.readable && i.max != null) s += ', {{plain:board.token.hpOf hp=' + i.hp + ' max=' + i.max + '}}';
    else if (i.bar != null) s += ', {{plain:board.token.hpBar pct=' + Math.round(i.bar * 100) + '}}';
    if (i.vis === 'n') s += ', {{plain:home.dm.foes.visTagN}}'; else if (i.vis === 'p') s += ', {{plain:home.dm.foes.visTagP}}';   // the DM's board (#263)
    if (i.down) s += ', {{plain:sheet.header.down}}'; else if (i.bloodied) s += ', {{plain:board.token.bloodied}}';
    if (i.cond.length) s += ', ' + i.cond.join(', ');
    if (i.summon) s += ', {{plain:board.summon.of who=' + i.caster + '}}';
    if (i.fxLabel) s += ', ' + i.fxLabel;
    return s;
  };

  // ── Rules the server also checks (board_utils.js mayMove): only to grey out what it would refuse ─────────
  const turnsOn = () => !!(st.turns && st.turns.since);
  const activeChar = () => { const r = turnsOn() && Array.isArray(st.turns.list) ? st.turns.list[st.turns.cur] : null; return r && r.c ? r.c : ''; };
  // Turn markers (#939 G4; spec: project doc claude/vtt-gaps-spec.md): the next character in the players' copy gets a
  // faint dashed ring. An enemy group's turn rings its copies on the DM's and seated co-DM's boards only: the players'
  // copy has no token ids, so the DM's row key (GET /api/tables/turns/dm, read by the turn strip) is matched to the
  // fight's init groups as the server does (server/pb_hooks/board_utils.js initKey). Players, the tablet and screens:
  // characters only.
  const nextChar = () => { const L = turnsOn() && Array.isArray(st.turns.list) ? st.turns.list : null; if (!L || L.length < 2) return '';
    const r = L[(st.turns.cur + 1) % L.length]; return r && r.c ? r.c : ''; };
  const activeFoes = () => {
    if (!tbOn() || tb.at !== +st.turns.at || tb.kind !== 'foe' || !st.fight || !st.fight.init || typeof tb.key !== 'string' || tb.key.slice(0, 2) !== 'm:') return null;
    const ids = st.fight.init[tb.key.slice(2).replace(/</g, '‹')]; return Array.isArray(ids) ? new Set(ids) : null; };
  const SPEC = () => st.role === 'spectator' || (window.BoardRoles && window.BoardRoles.isSpectatorRec(pb.authStore.record));
  const SCREEN = () => st.role === 'screen';
  const coverBoss = () => st.isDm || SCREEN();   // places, recolours and removes cover shapes (#292: the central screen too)
  function mayMove(t) {
    if (!st.live || !st.board || SPEC()) return false;
    if (st.isDm) return true;
    if (st.board.locked) return false;
    if (turnsOn()) return activeChar() === (t.k === 's' ? t.of : t.id);
    return true;
  }
  const mayHistory = () => st.live && !!st.board && !SPEC() && (st.isDm || !st.board.locked);
  // Turn mode (Menno, 26 Nov; #389 on the server, #394 here): only the DM, the co-DM and the player whose turn it is
  // step the history, so everyone else's Undo and Redo are greyed out
  const turnHistory = () => st.isDm || !turnsOn() || (!!st.mine && !TABLET && activeChar() === st.mine);
  // In a fight, how far the active token may still go this turn (server: board_utils.js applyMove): walk squares left,
  // and with Dash (twice its speed, once a turn: a turn that already went past its speed has dashed). null outside a
  // fight, for the DM's own moves (never limited) and for a token that isn't the active one.
  function reachOf(t) {
    if (!t || !turnsOn() || activeChar() !== t.id) return null;
    const tn = st.board.turn || {}, used = tn.key === turnKeyNow() ? Number((tn.used || {})[t.id]) || 0 : 0, sp = Math.max(0, +t.sp || 0);
    const dashed = used > sp;
    const walk = Math.max(0, (dashed ? 2 * sp : sp) - used);
    return { sp, used, dashed, walk, dash: dashed ? 0 : Math.max(0, 2 * sp - used) - walk };   // dash: the band past the walk
  }
  // the turn the server counts moves in (board_utils.js turnKey); a count from another turn reads as 0
  const turnKeyNow = () => st.turns ? [st.turns.since, st.turns.round, st.turns.cur].join(':') : '';

  // ── Geometry: world px (a map's own pixels at scale 1), squares from the grid ────────────────────────────
  // while the DM's Grid panel is open, its unsaved draft (a live move meanwhile doesn't throw the DM's work away)
  const G = () => st.gridDraft || (st.board && st.board.grid) || { sq: 100, ox: 0, oy: 0, show: true };
  const sqToWorld = (x, y) => ({ x: G().ox + x * G().sq, y: G().oy + y * G().sq });
  // Minis mode (#478, web/board-minis.js) turns the world a quarter turn at a time (st.view.r 0–3, so the map faces the
  // DM's side of a flat screen) and locks the zoom to true scale (st.zLock). Every screen ↔ world sum goes through
  // these: screen = (x, y) + turn(z × world)
  const turn = (v, r) => { r = ((r % 4) + 4) % 4; return r === 0 ? v : r === 1 ? { x: -v.y, y: v.x } : r === 2 ? { x: -v.x, y: -v.y } : { x: v.y, y: -v.x }; };
  const toWorld = (sx, sy) => { const v = turn({ x: sx - st.view.x, y: sy - st.view.y }, -(st.view.r || 0)); return { x: v.x / st.view.z, y: v.y / st.view.z }; };
  const toScreen = (wx, wy) => { const v = turn({ x: wx * st.view.z, y: wy * st.view.z }, st.view.r || 0); return { x: st.view.x + v.x, y: st.view.y + v.y }; };
  // a screen drag (dx, dy) in world px
  const wd = (dx, dy) => { const v = turn({ x: dx, y: dy }, -(st.view.r || 0)); return { x: v.x / st.view.z, y: v.y / st.view.z }; };
  // the view that puts world (wx, wy) at screen (sx, sy) with zoom z
  const placeAt = (sx, sy, wx, wy, z) => { st.view.z = z; const v = turn({ x: wx * z, y: wy * z }, st.view.r || 0); st.view.x = sx - v.x; st.view.y = sy - v.y; };
  // the square a token whose top-left corner is at world (wx, wy) snaps to: the nearest (top-left square, sizes 2–4)
  // Grid types (#480; server/pb_hooks/board_grid.js, loaded here as window.BOARD_GRID): squares, hex (flat or pointy
  // tops) or none. Places stay in square units; off squares they carry two decimals. snap takes the token's size: on hex
  // a Large token snaps to the corner its three hexes share.
  const GR = window.BOARD_GRID;
  const gType = () => GR.type(G());
  const snap = (wx, wy, sz) => { sz = +sz || 1; return GR.place({ x: (wx - G().ox) / G().sq + sz / 2, y: (wy - G().oy) / G().sq + sz / 2 }, sz, G()); };
  // a token's distance to place to (squares, hexes, or the straight line in squares), as the server counts it
  const gDist = (t, to) => GR.dist(t, Object.assign({ sz: t.sz }, to), G());
  // the box a token is drawn in (world px): on hex 1, 2 or 3 hexes wide, centred on its middle
  // tokens readable from across the table (#865, M4): when a square is small on screen (a tablet at Fit, Show all on a
  // phone) a token is drawn up to 1.5× its square, from its middle, so it reaches 44 px on the board-link tablet and
  // 30 px elsewhere. Only the drawing grows: its square, reach, areas and the ruler stay. Not in minis mode (true size).
  // In 0.1 steps, so a pinch repaints the tokens a few times, not on every frame.
  let grown = 1;
  const growNow = () => { if (st.zLock) return 1; const s = G().sq * st.view.z, want = (isTablet() ? 44 : 30) / Math.max(s, 1);
    return Math.min(1.5, Math.max(1, Math.ceil(want * 10) / 10)); };
  const tokOff = t => { const tiny = t.ti === true && t.sz === 1, base = tiny ? G().sq / 2 : GR.drawn(t.sz, G()) * G().sq; return (tiny ? G().sq / 4 : 0) - base * (grown - 1) / 2; };
  const tokBox = t => { const d = GR.drawn(t.sz, G()), p = sqToWorld(t.x + (t.sz - d) / 2, t.y + (t.sz - d) / 2); return { x: p.x, y: p.y, w: d * G().sq }; };
  // a distance as this board reads it (#980): kept in metres, shown in the account's units, feet unless it says metric
  // (as the sheets, engine §3b unitsAccount; 1.5 m = 5 ft). A tablet has no account of its own: its link's host's (readBoard, #1050).
  const metric = () => { const r = pb.authStore.record; return (TABLET ? st.units : r && r.units) === 'metric'; };
  const dist = m => metric() ? '{{plain:board.units.m n=' + Math.round(m * 10) / 10 + '}}' : '{{plain:board.units.ft n=' + Math.round(m / 1.5 * 5) + '}}';
  // a count of squares or hexes for the texts, one decimal
  const nText = n => String(Math.round(n * 10) / 10);
  const clampZ = z => st.zLock || Math.min(4, Math.max(0.05, z));
  // the only place the view changes: listeners (BOARD.view.on) get {x, y, z, glide}; glide: the world eases there in
  // 250 ms (--ease-in-out, Follow me) instead of jumping, so a screen-space layer can ease the same way
  const viewSubs = new Set();
  let viewSave = 0;
  // labels by a square's size on screen: under 28 px (.sm) and under 14 px (.dots) a token's sign takes over (#1158, board.css); and
  // the DM's AC badges by a square's size on screen (#1027: touching tokens' labels ran into each other): shown from
  // 56 px, where they fit; the token's card has it at any size
  function acFit() { const b = $('#btokens'), s = G().sq * st.view.z; if (b) { b.classList.toggle('acs', s < 56); b.classList.toggle('sm', s < 28); b.classList.toggle('dots', s < 14); } }
  function applyView(glide) {
    const w = $('#bworld'); if (!w) return;
    w.style.transform = 'translate(' + st.view.x + 'px,' + st.view.y + 'px)' + (st.view.r ? ' rotate(' + (st.view.r * 90) + 'deg)' : '') + ' scale(' + st.view.z + ')';
    w.style.setProperty('--iz', String(1 / st.view.z));   // badges and condition icons keep 12 px on screen (#865, board.css)
    if (growNow() !== grown && st.board) drawTokens();
    if (st.coverSel) { const cv = $('#bcovers'); if (cv) cv.style.setProperty('--iz', String(1 / st.view.z)); }
    nearSoon(); acFit(); foesOutSoon();
    // the view is kept for the next visit, once the gesture rests (#265: not a JSON write to storage on every frame)
    // (not in minis mode: leaving it puts back the view from before, web/board-minis.js)
    clearTimeout(viewSave); if (!st.zLock) viewSave = setTimeout(() => ls.set(VIEW_KEY, { x: st.view.x, y: st.view.y, z: st.view.z, follow: st.follow, w: innerWidth, h: innerHeight, fa: focusSeen }), 250);
    const v = { x: st.view.x, y: st.view.y, z: st.view.z, r: st.view.r || 0, glide: !!glide };
    for (const fn of viewSubs) { try { fn(Object.assign({}, v)); } catch (e) { console.error(e); } }
  }
  function zoomAt(sx, sy, z) {
    z = clampZ(z); const w = toWorld(sx, sy);
    placeAt(sx, sy, w.x, w.y, z); applyView();
  }
  // the test copy's Staging bar over the page (web/sw-register.js): 0 on live
  const stageBar = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stagebar')) || 0;
  // fit a world rectangle on screen, with room for the top and bottom bars
  function fitRect(r, glide) {
    if (!r) return;
    // clear of the top bar, and of the left rail (#538) when it shows: a fitted map never starts under the tools
    // (no box when hidden: minis mode, a spectator). Not on a phone: there the rail's 60 px would shrink every token by
    // a fifth (e2e-tokenart: icons under 14 px); it only covers the top-left corner, so a fitted map may run under it (not while
    // the DM works the fog: what's revealed has to show, #1028).
    const rail = $('#bbar'), rr = rail && (innerWidth >= 600 || st.panel === 'fog') ? rail.getBoundingClientRect() : null, left = rr && rr.width ? rr.right + 8 : 0;
    const pr = st.panel && $('#bpanel') ? $('#bpanel').getBoundingClientRect() : null, low = pr && pr.left < innerWidth / 4 && pr.top > innerHeight / 3 ? innerHeight - pr.top : 0;   // a panel along the bottom (Fog, any panel on a phone): the map fits above it
    // …and below the "Choose a map" note, which covered the first row of tokens (#1123; a phone has none by then, and held sideways it has no height to give)
    const note = $('#bempty.aside'), nb = note && innerWidth >= 600 && innerHeight >= 500 ? note.getBoundingClientRect().bottom : 0;
    let top = Math.max(64 + stageBar(), nb), H = Math.max(120, innerHeight - top - 24 - low);
    const W = Math.max(120, innerWidth - left), z = clampZ(Math.min(W / Math.max(r.w, 1), H / Math.max(r.h, 1)) * 0.92);
    // a phone: under the rail when it fits there at the same size, so no token hides behind the tools (#1123)
    if (rail && !rr && !low) { const tr = $('#btray'), t = rail.getBoundingClientRect().bottom + 8, h = innerHeight - t - (tr ? tr.offsetHeight : 0) - 24; if (t > top && r.h * z <= h) { top = t; H = h; } }
    glide = glideOn(glide);
    placeAt(left + W / 2, top + H / 2, r.x + r.w / 2, r.y + r.h / 2, z); applyView(glide);
  }
  // a short slide to the new view (not with reduced motion); the class goes once it's there
  function glideOn(want) { const w = $('#bworld'); if (!want || !w || REDUCE.matches) return false;
    w.classList.add('glide'); setTimeout(() => w.classList.remove('glide'), 260); return true; }
  const visibleMaps = () => st.maps.filter(m => st.isDm || !m.hidden);
  const rectOf = m => ({ x: m.x, y: m.y, w: m.w * m.scale, h: m.h * m.scale });
  // the map a token stands on (#691): the topmost shown map under its middle
  function mapOf(t) {
    if (!t) return null; const p = sqToWorld(t.x + t.sz / 2, t.y + t.sz / 2);
    return visibleMaps().slice().sort((a, b) => b.order - a.order).find(m => p.x >= m.x && p.x <= m.x + m.w * m.scale && p.y >= m.y && p.y <= m.y + m.h * m.scale) || null;
  }
  function mapsRect() {
    const ms = visibleMaps(); if (!ms.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of ms) { x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y); x1 = Math.max(x1, m.x + m.w * m.scale); y1 = Math.max(y1, m.y + m.h * m.scale); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function tokensRect(list) {
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of list) { const p = sqToWorld(t.x, t.y); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + t.sz * G().sq); y1 = Math.max(y1, p.y + t.sz * G().sq); }
    const pad = G().sq * 2;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  const fit = () => fitRect(mapsRect() || tokensRect(st.board ? st.board.tokens : []) || { x: G().ox, y: G().oy, w: G().sq * 20, h: G().sq * 14 });
  // what a page opens on, and a turned phone goes back to: the whole map, except on a phone where that leaves its signs too small to
  // read while standing (#1171, squares under READ px): then every token, else the party, else as near as reads, on the first of them
  const READ = 28;
  function openView() {
    fit(); const all = st.board ? st.board.tokens : [], small = () => G().sq * st.view.z < READ;
    if (!phone() || isTablet() || st.zLock || !all.length || !small()) return;
    const party = all.filter(t => t.k === 'c'), near = party.length ? party : all;
    fitRect(tokensRect(all)); if (small()) fitRect(tokensRect(near));
    if (small()) { const p = tokBox(near.find(t => t.id === activeChar()) || near[0]); placeAt(innerWidth / 2, innerHeight / 2, p.x + p.w / 2, p.y + p.w / 2, clampZ(READ / G().sq)); applyView(); }
  }
  // the maps' box off the screen altogether (a phone turned, a window made smaller: #538 job 4, it stayed off-screen)
  function mapGone() {
    const r = mapsRect(); if (!r) return false;
    const c = [toScreen(r.x, r.y), toScreen(r.x + r.w, r.y), toScreen(r.x, r.y + r.h), toScreen(r.x + r.w, r.y + r.h)], xs = c.map(p => p.x), ys = c.map(p => p.y);
    return Math.max(...xs) < 0 || Math.min(...xs) > innerWidth || Math.max(...ys) < 0 || Math.min(...ys) > innerHeight;
  }
  const showAll = () => { const a = mapsRect(), b = tokensRect(st.board ? st.board.tokens : []);
    if (!a || !b) return fitRect(a || b || null) || fit();
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y); fitRect({ x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 }); };
  // my token: the first one of a character I own
  const myToken = () => (st.board ? st.board.tokens : []).find(t => t.k === 'c' && st.chars[t.id] && st.chars[t.id].rec.owner === st.me);
  // Follow me (#691): the phone frames the map its token stands on: the whole map when it fits with the token still big
  // enough to tap (DESIGN.md §6: 44 px; 56 here), else the token in the middle of the screen, as before
  function followMe(slide) {
    const t = myToken(); if (!st.follow || !t) return;
    const m = mapOf(t), r = m && rectOf(m), sh = innerHeight - 24, tap = 56 / G().sq;
    if (r && Math.min(innerWidth / Math.max(r.w, 1), (sh - 40) / Math.max(r.h, 1)) * 0.92 >= tap) { fitRect(r, slide); return; }
    const p = sqToWorld(t.x + t.sz / 2, t.y + t.sz / 2), glide = glideOn(slide);
    placeAt(innerWidth / 2, sh / 2, p.x, p.y, clampZ(Math.max(st.view.z, tap))); applyView(glide);
  }
  // the tablet in turn mode (#691): the active token's map, once each time that map changes (then anyone may pan away)
  let framed = '';
  function frameActive() {
    if (!isTablet() || !turnsOn() || st.zLock || !document.body.classList.contains('ready')) return;   // (after the view the page opens with)
    const t = st.board && (st.board.tokens || []).find(x => x.id === activeChar()), m = mapOf(t);
    if (!m || m.id === framed) return;
    framed = m.id; fitRect(rectOf(m), true);
  }
  // Go to (#691): the View group's list of the shown maps; a pick fits that map
  function goTo(btn) {
    const ms = visibleMaps().slice().sort((a, b) => a.order - b.order); if (!window.BoardMenu || ms.length < 2) return;
    const r = btn.getBoundingClientRect();
    window.BoardMenu.open({ x: r.right, y: r.top, title: '{{plain:board.bar.goToTitle}}', sheet: innerWidth < 600,
      items: ms.map(m => ({ t: mapName(m), run: () => { setFollow(false); fitRect(rectOf(m), true); drawGrid(); } })) });
  }
  // where a new map goes when there are others (#691): to the right of them all, two squares apart, on a grid line
  function newSpot() {
    if (!st.maps.length) return null; const g = G();
    const x1 = Math.max(...st.maps.map(m => m.x + m.w * m.scale)), y0 = Math.min(...st.maps.map(m => m.y));
    return { x: Math.ceil((x1 + 2 * g.sq - g.ox) / g.sq) * g.sq + g.ox, y: Math.round((y0 - g.oy) / g.sq) * g.sq + g.oy };
  }
  const setFollow = on => { st.follow = !!on; paintBar(); if (on) followMe(true); else applyView(); };
  // "Bring the table here" (#696, Menno 8 Dec): a new boards.focus.at fits that map once on every board, then anyone
  // pans away. Live, or (a reconnect, a page back online) within FOCUS_MS of the bring; a page that missed it by longer
  // keeps its own view. Follow me switches off (one tap frames its token's map again); minis mode only hears of it.
  // focusSeen: the last focus.at this page took (kept with the view as fa, so a reopened page doesn't fit again).
  const FOCUS_MS = 60000;
  let focusSeen = 0, bringing = false;
  function takeFocus(f, live) {
    if (!f.at || f.at === focusSeen) return;
    focusSeen = f.at;
    if (live || Date.now() - f.at < FOCUS_MS) showFocus(f);
  }
  async function showFocus(f) {
    let m = visibleMaps().find(x => x.id === f.map);
    if (!m) { await readMaps(); m = visibleMaps().find(x => x.id === f.map); }   // a map added just before the bring
    if (!m || f.at !== focusSeen) return;
    if (!bringing) toast('{{plain:board.menu.brought name=' + mapName(m) + '}}');   // (the page that sent it: none)
    if (st.zLock) return;
    if (st.follow) setFollow(false);
    fitRect(rectOf(m), true); drawGrid();
  }
  async function bringHere(m) {
    bringing = true;
    try { const r = await api('/api/board/focus', { table: TID, map: m.id }); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged }); return true; }
    catch (e) { toast(errText(e), 'bad'); if (noSuchMap(e)) readMaps(); }
    finally { bringing = false; }
  }

  // ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────────
  function drawAll() { drawMaps(); drawGrid(); drawCovers(); drawFog(); drawTokens(); paintReach(); paintTop(); paintBar(); paintEmpty(); paintTray(); if (st.pop) paintPop(); paintAsk(); }
  function drawMaps() {
    const box = $('#bmaps'); if (!box) return;
    const want = visibleMaps().slice().sort((a, b) => a.order - b.order);
    for (const el of [...box.children]) if (el.tagName === 'IMG' && !want.some(m => m.id === el.dataset.id)) { el.remove(); URL.revokeObjectURL(el.src); }
    want.forEach((m, i) => {
      let el = box.querySelector('img[data-id="' + m.id + '"]');
      if (!el) { el = document.createElement('img'); el.dataset.id = m.id; el.alt = ''; el.draggable = false; el.decoding = 'async'; el.className = 'bmap'; box.appendChild(el); }
      mapSrc(el, m);
      el.style.transform = 'translate(' + m.x + 'px,' + m.y + 'px)'; el.style.width = (m.w * m.scale) + 'px'; el.style.height = (m.h * m.scale) + 'px';
      el.style.zIndex = String(st.lineup === m.id ? 99 : i); el.classList.toggle('hid', !!m.hidden); el.classList.toggle('sel', st.mode === 'maps' && st.mapSel === m.id);
      el.classList.toggle('lineup', st.lineup === m.id);
    });
    // a hidden map (the DM's board only): a dashed frame and the word, so it never fades into the board (#1028)
    for (const el of [...box.querySelectorAll('.bmhid')]) if (!want.some(m => m.hidden && m.id === el.dataset.hid)) el.remove();
    for (const m of want) { if (!m.hidden) continue;
      let el = box.querySelector('.bmhid[data-hid="' + m.id + '"]');
      if (!el) { el = document.createElement('div'); el.className = 'bmhid'; el.dataset.hid = m.id; el.innerHTML = '<span>{{board.maps.hiddenTag}}</span>'; box.appendChild(el); }
      el.style.transform = 'translate(' + m.x + 'px,' + m.y + 'px)'; el.style.width = (m.w * m.scale) + 'px'; el.style.height = (m.h * m.scale) + 'px'; }
    // Line up (#690): a round handle on the map's bottom-right corner scales it (its top-left corner stays put)
    const lm = st.lineup && st.mode === 'maps' ? want.find(m => m.id === st.lineup) : null;
    let h = box.querySelector('.bmhandle');
    if (!lm) { if (h) h.remove(); return; }
    if (!h) { h = document.createElement('div'); h.className = 'bmhandle'; h.setAttribute('aria-hidden', 'true'); box.appendChild(h); }
    h.style.transform = 'translate(' + (lm.x + lm.w * lm.scale) + 'px,' + (lm.y + lm.h * lm.scale) + 'px)';
  }
  // The map picture (#398): the DM and co-DM read the stored file; everyone else the server's masked copy, where every
  // pixel under fog or a cover is black (server/board_mapmask.go), so DevTools shows no secret room. The masked copy
  // reloads when what shapes it changes (mapKey: the shown maps' fog and places, the covers, the grid), at most every
  // 2 s: the fog canvas clears at once, the picture under it follows. A busy server (503) is asked again 2 s later.
  // The picture stays on the phone (#1328): see mapPic below.
  const MASK_EVERY = 2000;
  const boxOf = m => [m.x, m.y, m.x + m.w * m.scale, m.y + m.h * m.scale];
  const meets = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  // only what lies over map m (as the server keys it): a change elsewhere doesn't reload this map
  function mapKey(m) {
    const b = st.board || {}, g = b.grid || {}, fog = b.fog || {}, sq = +g.sq || 100, ox = +g.ox || 0, oy = +g.oy || 0, box = boxOf(m);
    const k = stable([m.id, m.x, m.y, m.scale, m.w, m.h,
      visibleMaps().filter(x => fog[x.id] && meets(box, boxOf(x))).map(x => [x.id, x.x, x.y, x.scale, fog[x.id]]),
      (b.covers || []).filter(c => meets(box, [ox + c.x * sq, oy + c.y * sq, ox + (c.x + c.w) * sq, oy + (c.y + (c.sh === 'rect' ? c.h : c.w)) * sq])).map(c => [c.sh, c.x, c.y, c.w, c.h]), [sq, ox, oy]]);
    let h = 5381; for (let i = 0; i < k.length; i++) h = (h * 33 + k.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  // freshMapToken: one request at a time, resolving to whether it worked. After a failure (no network, an ended tablet
  // link, a 429) the next try waits 10 s, never back to back (batch r review: the old loop asked nonstop).
  let tokenP = null, mapTokFailAt = 0;
  const freshMapToken = () => tokenP || (Date.now() - mapTokFailAt < 10000 ? Promise.resolve(false) : (tokenP = pb.files.getToken({ requestKey: null })
    .then(t => { st.fileToken = t; st.fileTokenAt = Date.now(); return true; }, () => { mapTokFailAt = Date.now(); return false; }).finally(() => { tokenP = null; })));
  // mapPic(url, wanted) → the picture at url as a Blob. The last one is kept on this device, in a store of this account
  // (web/sw-register.js dropMaps empties it at every sign-out), but it never shows by itself: the server is asked each
  // time, with the sign-in in a header and the copy's tag, and only its 304 ("the very same for you, now") lets the copy
  // through. So a room the DM covered since can't show from an old copy. The copy is read before the request and that very
  // one is shown: another tab may store a different picture meanwhile. wanted(): still the picture the board asks for;
  // a late answer isn't kept over a newer one. No store (a private window, a full disk): it loads as if there was none.
  const MAPS_KEPT = 24, mapStore = () => caches.open('dt-maps-' + st.me), stillMe = () => !!pb.authStore.record && pb.authStore.record.id === st.me;
  async function mapPic(url, wanted) {
    let store = null, tag = '', copy = null;
    try { store = await mapStore(); const hit = await store.match(url); if (hit) { tag = hit.headers.get('ETag') || ''; copy = await hit.blob(); } } catch (_) { tag = ''; }
    const r = await fetch(url, { cache: 'no-store', headers: Object.assign({ Authorization: pb.authStore.token }, tag && copy ? { 'If-None-Match': tag } : {}) });
    if (!stillMe()) throw new Error('another account');
    if (r.status === 304 && copy) return copy;
    if (store && [401, 403, 404].includes(r.status)) store.delete(url).catch(() => {});
    if (r.status !== 200) throw new Error('map ' + r.status);
    const pic = await r.blob(), now = r.headers.get('ETag');
    if (store && now && wanted() && stillMe()) (async () => {
      await store.put(url, new Response(pic, { headers: { ETag: now, 'Content-Type': pic.type } }));
      const ks = await store.keys(); await Promise.all(ks.slice(0, Math.max(0, ks.length - MAPS_KEPT)).map(k => store.delete(k)));
      if (!stillMe()) window.dropMaps();
    })().catch(() => {});
    return pic;
  }
  // the copies of this table's maps that aren't in ids go: a map deleted or hidden, or (none given) a table that says no
  const dropCopies = async ids => { try { const s = await mapStore(); for (const k of await s.keys()) { const m = new URL(k.url).pathname.split('/'); if (m[4] === TID && !ids.includes(m[5])) await s.delete(k); } } catch (_) {} };
  const again = (el, m, ms) => setTimeout(() => { if (el.isConnected) mapSrc(el, st.maps.find(x => x.id === m.id) || m); }, ms);
  // Far maps load light (#692): a map's picture is fetched only once the map is on or near the screen (within a third
  // of the screen around it), and one under 300 px across on screen takes the 2048 px copy. A picture once loaded stays
  // when the map goes off again, and a sharp copy is never swapped back for the small one (no fetch for nothing). Until
  // the page is ready its view isn't settled (a phone's Follow me comes last): nothing is fetched before.
  function mapNeed(m) {
    if (!document.body.classList.contains('ready')) return '';
    const c = [toScreen(m.x, m.y), toScreen(m.x + m.w * m.scale, m.y), toScreen(m.x, m.y + m.h * m.scale), toScreen(m.x + m.w * m.scale, m.y + m.h * m.scale)];
    const xs = c.map(p => p.x), ys = c.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), nx = innerWidth / 3, ny = innerHeight / 3;
    if (x1 < -nx || x0 > innerWidth + nx || y1 < -ny || y0 > innerHeight + ny) return '';
    return m.small && (SMALL_MAPS || Math.max(x1 - x0, y1 - y0) < 300) ? 'small' : 'big';
  }
  let nearT = 0;   // after the view moves: the maps that came near load (at most every 120 ms while it pans)
  const nearSoon = () => { if (!nearT) nearT = setTimeout(() => { nearT = 0; for (const el of document.querySelectorAll('#bmaps img')) { const m = st.maps.find(x => x.id === el.dataset.id); if (m) mapSrc(el, m); } }, 120); };
  function mapSrc(el, m) {
    const need = mapNeed(m); if (!need) return;
    const big = need === 'big' || (el.dataset.big === '1' && m.file), file = big ? m.file : m.small;
    const want = st.isDm ? file : file + ':' + mapKey(m);   // the DM's picture is the stored file: fog and covers don't change it
    if (el.dataset.f === want) return;
    const wait = st.isDm && !el.dataset.err ? 0 : (+el.dataset.at || 0) + MASK_EVERY - Date.now();
    if (wait > 0) { if (!el.dataset.later) { el.dataset.later = '1'; setTimeout(() => { delete el.dataset.later; if (el.isConnected) mapSrc(el, st.maps.find(x => x.id === m.id) || m); }, wait); } return; }
    el.dataset.f = want; el.dataset.at = String(Date.now()); if (big) el.dataset.big = '1';
    // loaded aside first: the picture on the board stays until the new one is there (never a broken one meanwhile).
    // A failure (the server busy: 503; no line) is asked again 2, 4, 8… s apart, up to 6 times.
    const wanted = () => el.isConnected && el.dataset.f === want;
    const failed = () => {
      if (!wanted()) return;
      const n = el.dataset.err && el.dataset.err.split('|')[0] === want ? +el.dataset.err.split('|')[1] + 1 : 1;
      if (n > 6) return;
      const back = MASK_EVERY * Math.pow(2, n - 1);   // the throttle above holds every redraw back until then too
      el.dataset.err = want + '|' + n; el.dataset.f = ''; el.dataset.at = String(Date.now() + back - MASK_EVERY);
      again(el, m, back);
    };
    const at = '/api/board/mapimg/' + TID + '/' + m.id + (big ? '' : '?s=small');
    mapPic(at, wanted).then(pic => {
      const url = URL.createObjectURL(pic), im = new Image();
      im.onload = () => { if (!wanted()) { URL.revokeObjectURL(url); return; } const was = el.src; el.src = url; delete el.dataset.err; URL.revokeObjectURL(was); };
      im.onerror = () => { URL.revokeObjectURL(url); mapStore().then(s => s.delete(at)).catch(() => {}); failed(); };   // a damaged copy goes, or its tag would bring it back each time
      im.src = url;
    }).catch(failed);
  }
  let gridLine = 0, gridKey = '';
  function gridMask(g, sq) {
    const w = Math.round(Math.max(1, 1.2 / st.view.z) * 100) / 100, k = gType(), key = sq + ':' + w + ':' + k; if (key === gridKey) return; gridKey = key;
    // hex (#480): one repeating tile of hex outlines (board_grid.js tile), lined up on the grid's origin like the squares
    const T = GR.hex(G()) ? GR.tile(k, sq) : null;
    const svg = T ? '<svg xmlns="http://www.w3.org/2000/svg" width="' + T.w * sq + '" height="' + T.h * sq + '"><path d="' + T.d + '" stroke="#000" stroke-width="' + w + '" fill="none"/></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" width="' + sq + '" height="' + sq + '"><path d="M0 ' + w / 2 + 'H' + sq + 'M' + w / 2 + ' 0V' + sq + '" stroke="#000" stroke-width="' + w + '" fill="none"/></svg>';
    g.style.maskImage = g.style.webkitMaskImage = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }
  function drawGrid(live) {
    const g = $('#bgrid'); if (!g) return;
    const { sq, ox, oy, show } = G(), r = mapsRect() || { x: 0, y: 0, w: sq * 30, h: sq * 20 }, pad = sq * 12;
    // the grid covers the maps and twelve squares around them, lined up on the grid's own origin; a hex grid's tile is
    // 1 × √3 or √3 × 1 squares (#480), so it lines up in whole tiles
    const tl = GR.hex(G()) ? GR.tile(gType(), 1) : { w: 1, h: 1 }, tw = tl.w * sq, th = tl.h * sq;
    const x0 = Math.floor((r.x - pad - ox) / tw) * tw + ox, y0 = Math.floor((r.y - pad - oy) / th) * th + oy;
    const w = Math.ceil((r.w + 2 * pad) / tw + 1) * tw, h = Math.ceil((r.h + 2 * pad) / th + 1) * th;
    // no grid (#480): no lines, except while the DM sets it up
    g.hidden = (!show || gType() === 'n') && st.mode !== 'grid' && st.mode !== 'corners' && !st.lineup;
    g.style.transform = 'translate(' + x0 + 'px,' + y0 + 'px)'; g.style.width = w + 'px'; g.style.height = h + 'px';
    g.style.backgroundSize = g.style.maskSize = g.style.webkitMaskSize = tw + 'px ' + th + 'px';
    // the lines: one square's picture, tiled as a mask (#265: two gradients drawn per square made every pan and zoom
    // frame repaint thousands of squares; 23–36 fps → 52–55 at CPU ×1). Their width stays about 1.2 screen px, worked
    // out again when a zoom rests (mid-gesture they scale with the map, like the map's own lines)
    clearTimeout(gridLine); if (live) gridLine = setTimeout(() => gridMask(g, sq), 150); else gridMask(g, sq);
    // parchment under the grid only while there's no map (spec "Empty and offline")
    const paper = $('#bpaper'); paper.style.cssText = g.style.cssText.replace(/(background-size|(-webkit-)?mask-[a-z]+)[^;]*;?/g, ''); paper.hidden = !!visibleMaps().length;
  }
  // ── Cover shapes (#291) ─────────────────────────────────────────────────────────────────────────────────
  // anyone at the table moves a cover unless the board is locked (the server checks: board_cover.js mayCover)
  const mayMoveCover = () => st.live && !!st.board && !SPEC() && (st.isDm || !st.board.locked);
  // Edit map (#538 job 3): the DM's (and the central screen's) covers move only while the Cover panel is open; in Play a
  // drag on one pans the map. Players keep moving covers while tokens aren't locked (Menno's call pending, option A).
  const coverDrag = () => mayMoveCover() && (!coverBoss() || st.panel === 'cover');
  function drawCovers() {
    const box = $('#bcovers'); if (!box || !st.board) return;
    const list = st.board.covers || [];
    if (st.coverSel && !list.some(c => c.id === st.coverSel)) st.coverSel = '';
    box.style.setProperty('--iz', String(1 / st.view.z));
    for (const el of [...box.children]) if (!list.some(c => c.id === el.dataset.id)) el.remove();
    list.forEach((c, i) => {
      let el = box.querySelector('[data-id="' + c.id + '"]');
      if (!el) { el = document.createElement('div'); el.className = 'bcover'; el.dataset.id = c.id; box.appendChild(el); }
      if (pan && (pan.kind === 'cover' || pan.kind === 'coverSize') && pan.id === c.id && pan.moved) return;   // under the finger: the drag draws it
      paintCover(el, c, c);
      el.style.zIndex = String(i);
    });
  }
  function paintCover(el, c, at) {
    const sq = G().sq, p = sqToWorld(at.x, at.y), sel = coverBoss() && st.coverSel === c.id;
    el.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    el.style.width = (at.w * sq) + 'px'; el.style.height = (at.h * sq) + 'px';
    el.dataset.col = COVER_COLS.includes(at.col || c.col) ? (at.col || c.col) : 'night';
    el.classList.toggle('circle', c.sh === 'circle'); el.classList.toggle('sel', sel); el.classList.toggle('mov', coverDrag());
    const want = sel && st.isDm && st.live ? ['nw', 'ne', 'sw', 'se'] : [];   // the handles only where they work (the resize below; #394: a screen saw them)
    if (el.querySelectorAll('.bch').length !== want.length) el.innerHTML = want.map(h => '<span class="bch ' + h + '" data-h="' + h + '"></span>').join('');
  }
  // where a drag of cover c puts it: whole move (dx, dy in screen px), or a resize from handle h; half-square steps
  function coverDragTo(c, kind, h, dx, dy) {
    const o = wd(dx, dy), q = v => Math.round(v * 2) / 2, ddx = o.x / G().sq, ddy = o.y / G().sq;
    if (kind === 'cover') return { x: q(c.x + ddx), y: q(c.y + ddy), w: c.w, h: c.h, col: c.col };
    let x = c.x, y = c.y, w = c.w, hh = c.h;
    if (c.sh === 'rect') {
      if (h.includes('e')) w = c.w + ddx; if (h.includes('w')) { w = c.w - ddx; }
      if (h.includes('s')) hh = c.h + ddy; if (h.includes('n')) { hh = c.h - ddy; }
      w = Math.min(200, Math.max(0.5, q(w))); hh = Math.min(200, Math.max(0.5, q(hh)));
      if (h.includes('w')) x = c.x + c.w - w; if (h.includes('n')) y = c.y + c.h - hh;
    } else {   // a square or circle keeps its sides equal: the drag along the handle's diagonal
      const sx = h.includes('e') ? 1 : -1, sy = h.includes('s') ? 1 : -1;
      w = Math.min(200, Math.max(0.5, q(c.w + (sx * ddx + sy * ddy) / 2))); hh = w;
      if (sx < 0) x = c.x + c.w - w; if (sy < 0) y = c.y + c.h - w;
    }
    return { x, y, w, h: hh, col: c.col };
  }
  async function coverSend(body) {
    if (!st.live) { toast('{{plain:board.msg.offline}}', 'bad'); return null; }
    try { const r = await newOnce('/api/board/cover', body); takeBoard(r.board, { quiet: true, own: true }); return r.board; }
    catch (e) { toast(errText(e), 'bad'); readBoard().catch(() => {}); return null; }
  }
  // every way to remove a cover (its menu, the panel, Delete). The server's shared history holds the removal, so the toast's
  // Undo is that same step, and only while it is still the last one: laying a copy gave two covers after a ↶ (review, 31 Dec)
  async function removeCover(id) {
    const c = (st.board.covers || []).find(x => x.id === id); if (!c) return;
    if (st.coverSel === id) st.coverSel = '';
    if (await coverSend({ op: 'remove', id }))
      gone('{{plain:board.menu.cover}}', () => { if ((st.board.covers || []).some(x => x.id === id)) return; const e = (st.board.undo || []).slice(-1)[0]; if (e && e.v === id) step('undo'); else toast('{{plain:board.menu.changedSince}}'); });
    paintPanel();
  }
  // the DM's two taps: Cover (the panel), then a shape. It lands in the middle of the screen, a room's size, selected.
  async function addCover(sh) {
    // the middle of what the DM can see: above the panel when it's a bottom sheet (phones)
    const pr = ($('#bpanel') || { getBoundingClientRect: () => ({ top: innerHeight, left: 0 }) }).getBoundingClientRect(), under = pr.left < innerWidth / 4 && pr.top > innerHeight / 3;
    const g = G(), mid = toWorld(innerWidth / 2, under ? (64 + pr.top) / 2 : innerHeight / 2), w = sh === 'rect' ? 6 : 4, h = 4;
    const q = v => Math.round(v * 2) / 2, x = q((mid.x - g.ox) / g.sq - w / 2), y = q((mid.y - g.oy) / g.sq - h / 2);
    const before = new Set((st.board.covers || []).map(c => c.id));
    const b = await coverSend({ op: 'place', cover: { sh, x, y, w, h, col: st.coverCol || 'night' } });
    const made = b && (b.covers || []).find(c => !before.has(c.id));
    if (made) { st.coverSel = made.id; drawCovers(); paintPanel(); }
  }
  function selectCover(id) {
    st.coverSel = id;
    if (st.panel !== 'cover') { st.panel = 'cover'; st.mode = 'cover'; closePop(); }
    paintPanel(); drawAll();
  }

  // ── Fog of war (#338) ─────────────────────────────────────────────────────────────────────────────────
  // A map's fog: at most 128 cells along its long side, over its own picture (server/pb_hooks/board_fog.js cells);
  // stored as alternating clear and fogged run lengths in base 36, at most 6000 characters a map. The same code there.
  const FOG_CELLS = 128, FOG_RLE = 6000;
  const fogCells = m => { const W = Math.max(1, Math.floor(+m.w || 1)), H = Math.max(1, Math.floor(+m.h || 1)), c = Math.max(1, Math.ceil(Math.max(W, H) / FOG_CELLS)); return { c, w: Math.ceil(W / c), h: Math.ceil(H / c) }; };
  function fogDecode(s, n) {
    if (typeof s !== 'string' || !s || s.length > FOG_RLE || !/^[0-9a-z]+(\.[0-9a-z]+)*$/.test(s)) return null;
    const out = new Uint8Array(n); let at = 0, on = 0;
    for (const part of s.split('.')) { const k = parseInt(part, 36); if (!(k >= 0) || at + k > n) return null; if (on) out.fill(1, at, at + k); at += k; on = 1 - on; }
    return at === n ? out : null;
  }
  function fogEncode(bits) {
    const runs = []; let on = 0, k = 0;
    for (let i = 0; i < bits.length; i++) { const b = bits[i] ? 1 : 0; if (b === on) k++; else { runs.push(k); on = b; k = 1; } }
    runs.push(k); return runs.map(r => r.toString(36)).join('.');
  }
  // a map's cells as shown now: the DM's stroke being painted, else the board's
  function fogBits(m) {
    if (st.fogDraft && st.fogDraft[m.id]) return st.fogDraft[m.id];
    const f = st.board && st.board.fog && st.board.fog[m.id], g = fogCells(m);
    return f ? fogDecode(f, g.w * g.h) : null;
  }
  // a map's dim cells (#939): seen before, not seen now
  function seenBits(m) {
    const f = st.board && st.board.seen && st.board.seen[m.id], g = fogCells(m);
    return f ? fogDecode(f, g.w * g.h) : null;
  }
  // one canvas a map, a pixel a cell, stretched over the map (pixelated: board.css says why)
  function drawFog() {
    const box = $('#bfog'); if (!box || !st.board) return;
    box.classList.toggle('dm', st.isDm);
    const want = visibleMaps().slice().sort((a, b) => a.order - b.order).filter(m => fogBits(m) || seenBits(m));
    for (const el of [...box.children]) if (el.tagName === 'CANVAS' && !want.some(m => m.id === el.dataset.id)) el.remove();
    want.forEach((m, i) => {
      let el = box.querySelector('canvas[data-id="' + m.id + '"]');
      if (!el) { el = document.createElement('canvas'); el.className = 'bfogmap'; el.dataset.id = m.id; box.appendChild(el); }
      const g = fogCells(m), key = (st.isDm ? 'm' : 'p') + (st.fogDraft && st.fogDraft[m.id] ? 'd' + st.fogGen : st.board.fog[m.id]) + '|' + ((st.board.seen || {})[m.id] || '');
      if (el.dataset.k !== key) {
        el.dataset.k = key;
        if (el.width !== g.w) el.width = g.w; if (el.height !== g.h) el.height = g.h;
        const bits = fogBits(m), dim = seenBits(m), ctx = el.getContext('2d'), img = ctx.createImageData(g.w, g.h);
        const alpha = st.isDm ? 150 : 255, half = st.isDm ? 60 : 150;   // the DM's fog dimmed in its own pixels (a CSS opacity costs a blend of the whole map each frame); seen before: half dark
        for (let k = 0; k < g.w * g.h; k++) if (bits && bits[k]) img.data[k * 4 + 3] = alpha; else if (dim && dim[k]) img.data[k * 4 + 3] = half;
        if (st.isDm && bits) fogMarks(img.data, bits, g);
        ctx.putImageData(img, 0, 0);
      }
      el.style.transform = 'translate(' + m.x + 'px,' + m.y + 'px)';
      el.style.width = (g.w * g.c * m.scale) + 'px'; el.style.height = (g.h * g.c * m.scale) + 'px'; el.style.zIndex = String(i);
    });
  }
  // The DM's fog says what it is on any map (#1028: black over a dark map looked the same as no fog): pale diagonal
  // stripes over the fogged cells and a bright line along the edge of what players see
  function fogMarks(px, bits, g) {
    const set = (k, r, gr, b, a) => { k *= 4; px[k] = r; px[k + 1] = gr; px[k + 2] = b; px[k + 3] = a; };
    for (let y = 0, k = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, k++) {
      if (!bits[k]) continue;
      if ((x > 0 && !bits[k - 1]) || (x < g.w - 1 && !bits[k + 1]) || (y > 0 && !bits[k - g.w]) || (y < g.h - 1 && !bits[k + g.w])) set(k, 240, 196, 92, 235);
      else if ((x + y) % 6 === 0) set(k, 150, 165, 190, 130);
    }
  }
  // Reveal around heroes (#358): per map, the DM switches it on with a light radius (3, 6, 9 or 18 m) and whether
  // darkvision counts. The server then lifts the fog along each seated character's path as it moves
  // (server/pb_hooks/board_fog.js reveal), in the move's own save; this page only shows the setting and the fog it gets.
  const REVEAL_M = [3, 6, 9, 18];
  function revealPart() {
    const maps = visibleMaps().slice().sort((a, b) => a.order - b.order), rv = st.board.reveal || {};
    return '<h3 class="bpsub">{{board.fog.revealTitle}}</h3><p class="small muted bhow">{{board.fog.revealHow}}</p>' + maps.map(m => {
      const r = rv[m.id], name = maps.length > 1 ? ' {{board.fog.revealMap name=' + esc(mapName(m)) + '}}' : '';
      return '<div class="breveal"><label class="bcheck"><input type="checkbox" data-reveal="' + esc(m.id) + '"' + (r ? ' checked' : '') + '> <span>{{board.fog.reveal}}' + name + '</span></label>'
        + (r ? '<div class="bprow" role="group" aria-label="{{attr:board.fog.revealRadius}}">' + REVEAL_M.map(n => '<button type="button" class="chip' + (r.m === n ? ' on' : '') + '" data-act="revealm" data-map="' + esc(m.id) + '" data-m="' + n + '" aria-pressed="' + (r.m === n) + '">' + dist(n) + '</button>').join('') + '</div>'
          + '<label class="bcheck"><input type="checkbox" data-revealdv="' + esc(m.id) + '"' + (r.dv ? ' checked' : '') + '> {{board.fog.revealDv}}</label>' : '') + '</div>';
    }).join('');
  }
  const revealKept = {};   // the last setting per map, so switching off and on again keeps its radius (this page only)
  async function revealSend(id, v) {
    if (v) revealKept[id] = v;
    if (!st.live) { toast('{{plain:board.msg.offline}}', 'bad'); paintPanel(); return; }
    try { const r = await api('/api/board/fog', { table: TID, reveal: { [id]: v } }); takeBoard(r.board, { quiet: true, own: true, fogged: r.fogged }); }
    catch (e) { toast(errText(e), 'bad'); readBoard().catch(() => {}); }
    if (st.panel === 'fog') paintPanel();
  }
  const revealOf = id => (st.board.reveal || {})[id] || revealKept[id] || { m: 9, dv: true };

  // The DM's tools: Add fog or Clear fog, with a brush (1, 2 or 4 squares wide) or a rectangle
  // a panel's "?" (#866, M8): its how-to paragraphs (.bhow) stay folded until it's pressed; one switch for every panel
  // (web/board-bar.js keeps it, board.css shows them)
  const panelHead = (title, o) => window.BoardHelp.head(title, 'data-act="closepanel"', o);
  function fogPanel() {
    const T = st.fogTool, chip = (act, on, data, body) => '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="' + act + '" ' + data + ' aria-pressed="' + on + '">' + body + '</button>';
    const maps = visibleMaps().length, any = visibleMaps().some(m => fogBits(m));
    return panelHead('{{board.fog.title}}', { help: true })
      + (!maps ? '<p>{{board.fog.noMap}}</p>' : '<p class="small muted bhow">{{board.fog.how}}</p>'
      + '<div class="bfogtools"><div class="bprow" role="group" aria-label="{{attr:board.fog.tool}}">' + chip('fogtool', T.add, 'data-add="1"', '<span aria-hidden="true">🌫️</span> {{board.fog.add}}') + chip('fogtool', !T.add, 'data-add="0"', '<span aria-hidden="true">☀️</span> {{board.fog.clear}}') + '</div>'
      + '<div class="bprow" role="group" aria-label="{{attr:board.fog.shape}}">' + chip('fogshape', !T.rect, 'data-rect="0"', '{{board.fog.brush}}') + chip('fogshape', T.rect, 'data-rect="1"', '{{board.fog.rect}}') + '</div>'
      + (T.rect ? '' : '<div class="bprow" role="group" aria-label="{{attr:board.fog.size}}">' + [[1, '{{board.fog.small}}'], [2, '{{board.fog.medium}}'], [4, '{{board.fog.large}}']].map(([n, w]) => chip('fogsize', T.size === n, 'data-n="' + n + '"', w)).join('') + '</div>')
      + '<div class="bprow"><button type="button" class="btn" data-act="fogall" data-v="*">{{board.fog.fogAll}}</button></div></div>'
      + '<p class="small muted bhow">{{board.fog.enemies}}</p>' + revealPart()
      // apart from Clear fog and in the danger colour (#1028): it wipes every map's fog
      + '<div class="bprow bfogend"><button type="button" class="btn danger" data-act="fogall" data-v=""' + (any ? '' : ' disabled') + '>{{board.fog.clearAll}}</button></div>');
  }
  // a stroke: the cells of every shown map under the brush (a line from a to b, world px) or inside the rectangle a–b
  function fogMark(a, b, rect) {
    const add = st.fogTool.add ? 1 : 0, r = st.fogTool.size * G().sq / 2;
    for (const m of visibleMaps()) {
      const g = fogCells(m), k = g.c * m.scale, bits = st.fogDraft[m.id]; if (!bits) continue;
      // in cells of this map
      const ax = (a.x - m.x) / k, ay = (a.y - m.y) / k, bx = (b.x - m.x) / k, by = (b.y - m.y) / k, rc = rect ? 0 : r / k;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - rc)), x1 = Math.min(g.w - 1, Math.ceil(Math.max(ax, bx) + rc));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - rc)), y1 = Math.min(g.h - 1, Math.ceil(Math.max(ay, by) + rc));
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const cx = x + 0.5, cy = y + 0.5;
        if (rect) { if (cx < Math.min(ax, bx) || cx > Math.max(ax, bx) || cy < Math.min(ay, by) || cy > Math.max(ay, by)) continue; }
        else { const t = L ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / L)) : 0, ex = ax + t * dx - cx, ey = ay + t * dy - cy; if (ex * ex + ey * ey > rc * rc) continue; }
        bits[y * g.w + x] = add;
      }
    }
    st.fogGen++;
  }
  function fogBegin(e) {
    st.fogDraft = {};
    for (const m of visibleMaps()) { const g = fogCells(m), had = fogBits(m); st.fogDraft[m.id] = had ? had.slice() : new Uint8Array(g.w * g.h); }
    const w = toWorld(e.clientX, e.clientY);
    pan = { kind: 'fog', a: w, last: w, rect: st.fogTool.rect, moved: false };
    if (!pan.rect) { fogMark(w, w, false); drawFog(); }
  }
  let fogFrame = 0;
  function fogDrag(e) {
    const w = toWorld(e.clientX, e.clientY); pan.moved = true;
    if (pan.rect) { pan.last = w; fogRectShow(pan.a, w); return; }
    fogMark(pan.last, w, false); pan.last = w;
    if (!fogFrame) fogFrame = requestAnimationFrame(() => { fogFrame = 0; drawFog(); });
  }
  function fogRectShow(a, b) {
    const box = $('#bfog'); let el = box && box.querySelector('.bfogrect'); if (!box) return;
    if (!a) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'bfogrect'; box.appendChild(el); }
    el.classList.toggle('clear', pan && pan.room ? !pan.room.add : !st.fogTool.add);
    el.style.transform = 'translate(' + Math.min(a.x, b.x) + 'px,' + Math.min(a.y, b.y) + 'px)'; el.style.width = Math.abs(b.x - a.x) + 'px'; el.style.height = Math.abs(b.y - a.y) + 'px';
  }
  // the stroke ends: what changed goes to the server, a map at a time in one call
  function fogEnd(was, ok) {
    fogRectShow(null);
    const room = was.room; if (room) { st.fogTool = room.tool; roomArm(); if (st.fogDraft) for (const k of Object.keys(st.fogDraft)) if (k !== room.map) delete st.fogDraft[k]; }   // a "Reveal here" stroke (#866): the Fog panel's own choice back; a tap or a cancel keeps the mode
    if (!ok || !st.fogDraft) { st.fogDraft = null; drawFog(); return; }
    if (was.rect) { if (!was.moved) { st.fogDraft = null; drawFog(); return; }
      if (room) st.fogTool = Object.assign({}, room.tool, { add: room.add }); fogMark(was.a, was.last, true); if (room) st.fogTool = room.tool; }
    const send = {}, undo = {};
    for (const m of visibleMaps()) {
      const bits = st.fogDraft[m.id], had = st.board.fog && st.board.fog[m.id]; if (!bits || (room && m.id !== room.map)) continue;   // (one shot: the map it was picked on)
      const enc = bits.indexOf(1) < 0 ? '' : fogEncode(bits);
      if (enc !== (had || '')) { send[m.id] = enc;
        if (room) { const g = fogCells(m), old = (had && fogDecode(had, g.w * g.h)) || new Uint8Array(g.w * g.h), ch = [];
          for (let i = 0; i < bits.length; i++) if (bits[i] !== old[i]) ch.push(i); undo[m.id] = { ch, v: room.add ? 0 : 1, n: g.w * g.h }; } }
    }
    if (Object.values(send).some(v => v.length > FOG_RLE)) { toast('{{plain:board.fog.tooFine}}', 'bad'); st.fogDraft = null; drawFog(); return; }
    if (!Object.keys(send).length) { st.fogDraft = null; drawFog(); if (room) roomStop(); return; }
    if (room) { roomStop(); fogSend(send).then(done => { if (done) roomToast(room.add, undo); }); return; }
    fogSend(send);
  }
  // ── "Reveal here" and "Hide again" (#866, M10; spec on #866): the map's menu starts one rectangle drag that clears or
  // fogs the cells under it, without opening Fog. One shot: it ends after the rectangle, on Escape, the hint's ✕ or 30 s
  // idle; two fingers still pan. Undo (8 s) sets only those cells back, on the fog as it is then, so a change someone
  // made meanwhile stays. The DM and co-DM only (the fog route is theirs). Not in the board's shared Undo, like all fog.
  function roomStart(add, m) {
    roomStop(); putStop();
    const el = toast(add ? '{{plain:board.fog.hideHint}}' : '{{plain:board.fog.revealHint}}'); if (!el) return;
    st.room = { add: add ? 1 : 0, map: m.id };
    el.classList.add('broom'); clearTimeout(el.tm);
    const x = document.createElement('button'); x.type = 'button'; x.className = 'iconbtn'; x.setAttribute('aria-label', '{{plain:sheet.header.close}}'); x.textContent = '✕';
    x.addEventListener('click', roomStop); el.appendChild(x); st.room.el = el;
    roomArm(); document.body.classList.add('rooming');
  }
  // (its hint pushed out by newer toasts: the mode ends with it)
  function roomArm() { if (!st.room) return; if (!st.room.el || !st.room.el.isConnected) { roomStop(); return; } clearTimeout(st.room.tm); st.room.tm = setTimeout(roomStop, 30000); }
  function roomStop() {
    const r = st.room; if (!r) return; st.room = null; clearTimeout(r.tm); document.body.classList.remove('rooming');
    if (r.el && r.el.isConnected) r.el.remove();
  }
  // A hero placed with a press on the tray lands in the middle of the screen. With "Lift fog as heroes move" on and fog there,
  // that uncovered a room nobody had reached, for everyone (#1187). So then the board asks where: the next tap on the map
  // places them there (a drag still moves the map), the hint's button puts them in the middle after all (the keyboard's way).
  // It ends as Reveal here does: after the tap, on Escape, the ✕ or 30 s idle.
  const fogAt = w => { const m = mapNear(w.x, w.y); if (!m || !(st.board.reveal || {})[m.id]) return false;
    const g = fogCells(m), r = rectOf(m), bits = fogDecode((st.board.fog || {})[m.id], g.w * g.h), at = (v, a, len, px, n) => Math.min(n - 1, Math.max(0, Math.floor((v - a) / len * px / g.c)));
    return !!bits && !!bits[at(w.y, r.y, r.h, m.h, g.h) * g.w + at(w.x, r.x, r.w, m.w, g.w)]; };
  function putAsk(run) {   // run(sx, sy): place them at this point of the screen
    putStop(); roomStop(); if (st.mode) { closePanel(); paintBar(); }
    { const w = $('#bwtools:not([hidden]) [data-wact="done"]'); if (w) w.click(); }   // Walls take their taps themselves
    const el = toast('{{plain:board.tray.where}}'); if (!el) return;
    clearTimeout(el.tm);
    const b = document.createElement('button'), x = document.createElement('button');
    b.type = x.type = 'button'; b.className = 'btn small'; b.textContent = '{{plain:board.tray.whereMiddle}}'; b.addEventListener('click', () => { putStop(); run(); });
    x.className = 'iconbtn'; x.setAttribute('aria-label', '{{plain:sheet.header.close}}'); x.textContent = '✕'; x.addEventListener('click', putStop);
    el.append(b, x); st.put = { run, el, tm: setTimeout(putStop, 30000) }; document.body.classList.add('rooming');
    if (document.activeElement && document.activeElement.matches(':focus-visible')) b.focus();   // from the keyboard: straight to the button
  }
  function putStop() { const r = st.put; if (!r) return; st.put = null; clearTimeout(r.tm); document.body.classList.remove('rooming'); if (r.el.isConnected) r.el.remove(); }
  function roomToast(add, undo) { undoToast(add ? '{{plain:board.fog.hidden}}' : '{{plain:board.fog.revealed}}', async () => { if (!(await roomUndo(undo))) roomToast(add, undo); }); }   // (not sent: the button comes back)
  function roomUndo(undo) {
    const send = {};
    for (const m of visibleMaps()) { const u = undo[m.id]; if (!u) continue;
      const g = fogCells(m), had = st.board.fog && st.board.fog[m.id], bits = (had && fogDecode(had, g.w * g.h)) || new Uint8Array(g.w * g.h);
      if (bits.length !== u.n) continue;   // the map was replaced meanwhile
      for (const i of u.ch) if (bits[i] === 1 - u.v) bits[i] = u.v;   // only cells still as the action left them (a sync, Reveal around heroes or Clear all since then win)
      const enc = bits.indexOf(1) < 0 ? '' : fogEncode(bits); if (enc !== (had || '')) send[m.id] = enc; }
    return Object.keys(send).length ? fogSend(send) : Promise.resolve(true);
  }
  async function fogSend(body) {
    if (!st.live) { toast('{{plain:board.msg.offline}}', 'bad'); st.fogDraft = null; drawFog(); return; }
    const gen = st.fogGen;
    try { const r = await api('/api/board/fog', { table: TID, fog: body }); if (st.fogGen === gen) st.fogDraft = null; takeBoard(r.board, { quiet: true, own: true, fogged: r.fogged }); if (st.panel === 'fog') paintPanel(); return true; }
    catch (e) { toast(errText(e), 'bad'); if (st.fogGen === gen) st.fogDraft = null; drawFog(); readBoard().catch(() => {}); }
  }
  function fogWhole(on) {
    const body = {}; for (const m of visibleMaps()) body[m.id] = on ? '*' : '';
    const undo = {};   // as roomUndo takes it: the cells this changes, so its Undo sets only those back
    for (const m of visibleMaps()) { const g = fogCells(m), n = g.w * g.h, had = st.board.fog && st.board.fog[m.id], old = (had && fogDecode(had, n)) || new Uint8Array(n), ch = [];
      for (let i = 0; i < n; i++) if (!old[i] === on) ch.push(i); if (ch.length) undo[m.id] = { ch, v: on ? 0 : 1, n }; }
    if (Object.keys(body).length) fogSend(body).then(done => { if (done && Object.keys(undo).length) again(); });
    const again = () => undoToast(on ? '{{plain:board.fog.allFogged}}' : '{{plain:board.fog.allCleared}}', async () => { if (!(await roomUndo(undo))) again(); });   // (not sent: the button comes back, ↶ doesn't hold fog)
  }
  // the DM's board: the enemies under fog join the board's tokens and foes, marked fog (dimmed, drawn as any token)
  const hadFog = new Set();   // every enemy and sticker that was under fog (or on a hidden map) since this page opened (takeBoard, #1040)
  function takeFogged(g) { if (!st.isDm || !g) return; st.fogged = { t: Array.isArray(g.t) ? g.t.filter(t => t && typeof t.id === 'string') : [], f: Array.isArray(g.f) ? g.f : [],
    s: Array.isArray(g.s) ? g.s.filter(k => k && typeof k.id === 'string') : [],   // s: the stickers under fog (#352), drawn under the DM's dim fog
    mf: obj(g.mf), mr: obj(g.mr), ms: obj(g.ms) };
    for (const x of st.fogged.t.concat(st.fogged.s)) hadFog.add(x.id); }   // the hidden maps' fog, reveal settings and dim cells (#398, #939: kept off the board players read)
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  function withFogged(nb) {
    if (!st.isDm) return nb;
    const ids = new Set(nb.tokens.map(t => t.id)), fids = new Set(nb.foes.map(f => f.id));
    nb.tokens = nb.tokens.concat(st.fogged.t.filter(t => !ids.has(t.id)).map(t => Object.assign({}, t, { fog: true })));
    nb.foes = nb.foes.concat(st.fogged.f.filter(f => f && !fids.has(f.id)));
    const sids = new Set((nb.stickers || []).map(k => k.id));
    nb.stickers = (nb.stickers || []).concat((st.fogged.s || []).filter(k => !sids.has(k.id)));
    nb.fog = Object.assign({}, st.fogged.mf, nb.fog); nb.reveal = Object.assign({}, st.fogged.mr, nb.reveal);
    nb.seen = Object.assign({}, st.fogged.ms, nb.seen);
    return nb;
  }
  // the fight record changed the list (the live fight, readFight): the board again from what players have plus it
  function refog() {
    if (!st.board || !st.pub) return;
    st.board.tokens = st.pub.tokens.slice(); st.board.foes = st.pub.foes.slice(); st.board.stickers = (st.pub.stickers || []).slice();
    st.board.fog = Object.assign({}, st.pub.fog); st.board.reveal = Object.assign({}, st.pub.reveal); st.board.seen = Object.assign({}, st.pub.seen);
    withFogged(st.board); drawAll();
  }

  function drawTokens() {
    const box = $('#btokens'); if (!box || !st.board) return;
    grown = growNow(); box.style.setProperty('--g', grown);
    const list = st.board.tokens || [];
    selPrune(list); signs = signsNow(list);
    for (const el of [...box.children]) if (!list.some(t => t.id === el.dataset.id)) el.remove();
    for (const t of list) {
      let el = box.querySelector('[data-id="' + t.id + '"]');
      if (!el) {
        el = document.createElement('button'); el.type = 'button'; el.className = 'btok'; el.dataset.id = t.id;
        el.innerHTML = '<span class="bface"><img alt="" draggable="false" hidden><span class="bini" aria-hidden="true"></span><svg class="blook" aria-hidden="true" hidden><use></use><use class="bmark2"></use><use class="bmark"></use></svg></span><span class="bbadge" aria-hidden="true" hidden></span><span class="bhp" aria-hidden="true"><i></i></span><span class="bconds" aria-hidden="true"></span><span class="bht" aria-hidden="true" hidden></span><span class="bac" aria-hidden="true" hidden></span><span class="bsz" aria-hidden="true" hidden></span>';
        // a picture that won't load (D&D Beyond unreachable, an old address) shows the initial instead
        // one with a file token (#394) first gets a second try with a fresh token: the one it had may have run out
        const im = el.querySelector('img'); im.addEventListener('error', () => {
          const k = im.dataset.k || '', again = /[?&]token=/.test(im.getAttribute('src') || '') && im.dataset.retry !== k;
          im.hidden = true; im.dataset.k = '';
          if (again) { im.dataset.retry = k; st.fileTokenAt = 0; freshToken(); paintRibbon(); return; }
          im.dataset.bad = k; paintToken(el, (st.board.tokens || []).find(x => x.id === el.dataset.id) || t); paintRibbon(); });
        box.appendChild(el);
      }
      if (st.dragging && st.dragging.id === t.id && st.dragging.moved) continue;   // under the finger: the drag places it
      paintToken(el, t);
    }
    acFit(); noticeChanges(); foesOutSoon();
    fxEmit('draw', {});   // phase 2's effects layer redraws its areas from BOARD.state() (web/board-fx.js)
    loadFx();
    paintRibbon();
  }
  // The effects layer (#257, web/board-fx.js + board-fx.css) loads only on a board with a spell area on it, or when
  // the sheet's "Place on board" opened this page (#place=…): a board without effects never fetches it (spec Phase 2).
  const ASSET_V = /*__ASSET_V__*/{};
  let fxLoaded = false;
  function loadFx() {
    if (fxLoaded || !st.board || !(st.board.fx.length || /^#place=/.test(location.hash))) return;
    fxLoaded = true;
    const v = p => (ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p), l = document.createElement('link'), s = document.createElement('script');
    l.rel = 'stylesheet'; l.href = v('/board-fx.css'); document.head.appendChild(l);
    s.src = v('/board-fx.js'); s.onerror = () => { fxLoaded = false; }; document.head.appendChild(s);
  }
  // a name with its copy number or count kept apart ("… Third 7", "Goblin ×8"), so a cut name never loses it (#1027);
  // cls: the class of the part that may be cut
  const nameCut = (n, cls) => { const m = /^(.*\S)(\s×?\d{1,3})$/.exec(String(n || '?').trim()); return '<span class="' + cls + '">' + esc(m ? m[1] : n || '?') + '</span>' + (m ? '<span class="nmn">' + esc(m[2]) + '</span>' : ''); };
  const copyNo = n => (/\s(\d{1,2})$/.exec(String(n || '').trim()) || [])[1] || '';
  const initialOf = n => Array.from(String(n || '').trim() || '?')[0].toUpperCase();
  // each character's sign on the board (#1158): its initial, so a small token isn't known by its colour alone. Two that share
  // an initial get the first later letter that tells them apart (Pip and Pippa: Pi, Pp), the same name twice a number (P1, P2);
  // in the order of their names, then ids, so every screen shows the same
  let signs = {}, signKey = '';
  function signsNow(list) {
    const by = {}, out = {}, who = list.filter(x => x.k === 'c').map(x => [x.id, info(x).name]).sort((a, b) => (a[1] === b[1] ? a[0] < b[0] : a[1] < b[1]) ? -1 : 1), key = JSON.stringify(who);
    if (key === signKey) return signs; signKey = key;   // (a pinch draws the tokens a few times: the names are the same)
    for (const [id, n] of who) { (by[initialOf(n)] = by[initialOf(n)] || []).push([id, n]); }
    for (const [ini, g] of Object.entries(by)) { const used = new Set();
      g.forEach(([id, n], k) => { let s = ini;
        if (g.length > 1) { const same = g.some(x => x[0] !== id && x[1] === n), c = same ? '' : Array.from(n.trim()).slice(1).find(x => /[\p{L}\p{N}]/u.test(x) && !used.has(x.toLowerCase())); if (c) used.add(c.toLowerCase()); s += c ? c.toLowerCase() : k + 1; }
        out[id] = s; }); }
    return out;
  }
  // the enemy looks (#278): web/token-icons.svg's symbols t-<look>, game-icons.net (CC BY 3.0, credited on /legal).
  // Same list as server/pb_hooks/board_utils.js LOOKS; the server sends a copy's key (ic), never its creature type.
  const LOOKS = ['swarm', 'beast', 'undead', 'dragon', 'humanoid', 'monstrosity', 'fiend', 'elemental', 'giant', 'construct', 'plant', 'fey', 'celestial', 'aberration', 'ooze'];
  const TOKEN_ICONS = '/token-icons.svg' + (ASSET_V['/token-icons.svg'] ? '?v=' + ASSET_V['/token-icons.svg'] : '');
  // the enemy pictures (monster icons #289, painted tokens #538 job 5, NPC role icons #332): web/foe-icons.js, shared with
  // the DM screen (#535). Pick order: the DM's own picture, the painted token, the drawn icon, the type icon (a picture
  // that fails to load falls back to the icons: drawToken's dataset.bad). An index that arrives redraws the tokens.
  const FI = window.FOE_ICONS(() => { if (st.board) drawTokens(); });
  const monsterIcon = FI.monsterIcon, monsterArt = FI.monsterArt, npcArt = FI.npcArt, npcIcon = n => n ? FI.npcIcon(n.r, n.s, n.a) : null;
  // everyday NPC roles (#332, data/art/icons-npc/ as /npc-icons/): the board record's nr (role), ns (species), na (age),
  // the server's board_utils.js npcOf. /npc-icons/index.json maps a role to [family, accent] and a species or age to its
  // mark (web/foe-icons.js npcIcon).
  const npcOf = f => typeof f.nr === 'string' && /^[a-z0-9-]{1,40}$/.test(f.nr) ? { r: f.nr, s: typeof f.ns === 'string' ? f.ns : '', a: typeof f.na === 'string' ? f.na : '' } : null;
  // a copy of the same enemy stands against this one (Goblin 3 beside Goblin 4): on tiny squares the picture tells them
  // nothing and the next row covers the label (#1029); any other token keeps its picture and badge at any size
  const kindOf = t => info(t).name.replace(/\s\d{1,2}$/, '');
  const crowded = t => (st.board.tokens || []).some(o => o.id !== t.id && o.k === t.k && Math.abs(o.x + o.sz / 2 - t.x - t.sz / 2) < (o.sz + t.sz) / 2 + 0.05 && Math.abs(o.y + o.sz / 2 - t.y - t.sz / 2) < (o.sz + t.sz) / 2 + 0.05 && kindOf(o) === kindOf(t));
  // another token so near that the two, as grown as they are drawn, would overlap
  const touched = t => (st.board.tokens || []).some(o => o.id !== t.id && Math.max(Math.abs(o.x + o.sz / 2 - t.x - t.sz / 2), Math.abs(o.y + o.sz / 2 - t.y - t.sz / 2)) < (o.sz + t.sz) * 0.42 * grown);
  // whose turn it is, in words: the ring and ▶ say it only to the eye (a token's and the party ribbon's name)
  const turnSay = (now, next) => now ? ', {{plain:board.token.turnNow}}' : next ? ', {{plain:board.token.turnNext}}' : '';
  function paintToken(el, t) {
    const i = info(t), sq = G().sq, bx = tokBox(t), tiny = t.ti === true && t.sz === 1, o = tokOff(t);
    // Tiny (#347): half a square, in the middle of its square (areas, reach and the ruler still use the whole square);
    // grown (#865): bigger from its middle while squares are small on screen
    el.style.width = el.style.height = (tiny ? sq / 2 : bx.w) * grown + 'px';
    el.style.setProperty('--ring', i.ring); el.style.setProperty('--sq', (tiny ? sq / 2 : sq) * grown + 'px');
    el.style.transform = 'translate(' + (bx.x + o) + 'px,' + (bx.y + o) + 'px)';
    el.classList.toggle('tiny', tiny); el.classList.toggle('sel', st.sel.has(t.id));
    el.classList.toggle('flip', t.fl === true);   // #411: the picture mirrored (board.css: the face's picture only)
    // the AC badge (#347, decision 1): the DM's board only; a player's board never has an enemy's AC to show
    const acEl = el.querySelector('.bac'), showAc = st.isDm && i.ac != null;
    const acText = showAc ? '{{plain:board.tokens.acTag n=' + i.ac + '}}' : '';
    // two conditions or more (or a timer) on a token of one square take its whole top edge: the AC lay over them and gives way; the card has it (#1334)
    acEl.hidden = !showAc || (t.sz < 2 && (i.cond.length > 1 || i.cond.some(n => i.tm && i.tm[n]))); if (showAc && acEl.textContent !== acText) acEl.textContent = acText;
    el.classList.toggle('open', !!st.pop && st.pop.id === t.id);
    // the size handle (#347): on the token whose menu is open, for whoever may resize it
    el.querySelector('.bsz').hidden = !(st.pop && st.pop.id === t.id && maySize(t, i));
    el.classList.toggle('foe', i.foe); el.classList.toggle('bloodied', i.bloodied && !i.down); el.classList.toggle('down', i.down);
    el.classList.toggle('mine', i.mine); el.classList.toggle('fixed', !mayMove(t));
    const af = activeFoes(), on = activeChar() === t.id || !!(af && af.has(t.id));
    el.classList.toggle('active', on); el.classList.toggle('next', !on && nextChar() === t.id);
    el.classList.toggle('fogd', !!t.fog);   // the DM's board: an enemy under fog (#338), hidden from players
    el.setAttribute('aria-label', label(t, i) + (showAc ? ', {{plain:board.tokens.acTag n=' + i.ac + '}}' : '') + (st.sel.has(t.id) ? ', {{plain:board.tokens.selTag}}' : '') + (t.fog ? ', {{plain:board.fog.underTag}}' : '') + (Number(t.h) ? ', ' + heightText(t.h) : '') + turnSay(on, !on && nextChar() === t.id));
    const img = el.querySelector('img'), ini = el.querySelector('.bini');
    // a picture is known by its address without the file token, so a new token (#394) never reloads one on screen;
    // a new picture waits for a fresh token when ours is old (showing the initial meanwhile)
    const key = picKey(i.pic), wait = !!i.pic && img.dataset.k !== key && /[?&]token=/.test(i.pic) && tokenOld() && freshToken();
    const look = el.querySelector('.blook'), badge = el.querySelector('.bbadge'), hasPic = !!(i.pic && img.dataset.bad !== key && !wait);
    const mic = hasPic ? null : (i.npc ? npcIcon(i.npc) : null) || monsterIcon(i.mi), useLook = !hasPic && !!(mic || i.look);   // pick order: picture → role icon (an NPC) → own icon → type icon
    if (hasPic) { if (img.dataset.k !== key) { img.src = i.pic; img.dataset.k = key; } img.hidden = false; ini.textContent = ''; }
    else { img.hidden = true; img.removeAttribute('src'); img.dataset.k = ''; ini.textContent = useLook ? '' : i.emo || signs[t.id] || initialOf(i.name) + (i.foe ? copyNo(i.name) : ''); }   // (an enemy with no picture or type icon: F1, F2… as the badge says, #1027)
    ini.classList.toggle('long', ini.textContent.length > 2);
    // on tiny squares (#1158; acFit's .sm and .dots) a character, and an enemy of one square (G2), show their sign on their colour; a
    // tile of one square when others stand against them, so no neighbour covers it
    const sign = signs[t.id] || (t.k === 'f' && t.sz === 1 ? initialOf(i.name) + copyNo(i.name) : ''); el.classList.toggle('sgn', !!sign); el.classList.toggle('plain', i.foe ? !(hasPic || useLook) || grown >= 1.4 || (!!copyNo(i.name) && crowded(t)) : !hasPic);   // (from 22 px up an enemy with no twin beside it keeps its picture)
    if (sign) { const f = el.querySelector('.bface'); if (f.dataset.sign !== sign) f.dataset.sign = sign; f.classList.toggle('two', sign.length === 2); f.classList.toggle('three', sign.length > 2); el.classList.toggle('tight', grown > 1 && touched(t)); }   // (.sm squares are always drawn grown)
    // an enemy's look (#278): its creature type's icon in the middle, its initial and copy number in a badge ("G2")
    // (with the DM's own picture, #278 job 2, the badge stays: two goblins with one picture still read G1 and G2)
    const useBadge = useLook || (i.foe && hasPic);
    look.toggleAttribute('hidden', !useLook); badge.hidden = !useBadge; if (!useLook) el.classList.remove('mon');   // (an <svg> has no .hidden property: the attribute)
    if (useLook) { const href = mic ? mic.href : TOKEN_ICONS + '#t-' + i.look, mk = look.lastChild, mkHref = mic ? mic.mark : '';
      if (look.firstChild.getAttribute('href') !== href) look.firstChild.setAttribute('href', href);
      const mk2 = mk.previousSibling, mk2Href = mic && mic.mark2 ? mic.mark2 : '';   // an NPC's age mark (#332), beside its species mark
      for (const [u, h] of [[mk, mkHref], [mk2, mk2Href]]) if ((u.getAttribute('href') || '') !== h) { if (h) u.setAttribute('href', h); else u.removeAttribute('href'); }
      look.classList.toggle('mon', !!mic); el.classList.toggle('mon', !!mic); if (mic) look.style.setProperty('--ia', mic.acc); else look.style.removeProperty('--ia'); }
    if (useBadge) { badge.textContent = initialOf(i.name) + copyNo(i.name);
    }
    // minis mode (#478): its quiet face, a ring with the initial and copy number ("G2"), so a mini can stand on it
    const mini = i.emo || signs[t.id] || (initialOf(i.name) + copyNo(i.name));
    if (el.dataset.mini !== mini) el.dataset.mini = mini;
    el.classList.toggle('summon', !!i.summon);
    const bar = el.querySelector('.bhp');
    // (summons too: their HP bar under the token; an enemy's only when the DM shows players its HP bar, #263, and then on the DM's board too)
    bar.hidden = !(i.readable && !i.foe && i.max) && i.bar == null && i.vis !== 'p';
    if (!bar.hidden) { const f = i.bar != null ? i.bar : Math.max(0, Math.min(1, i.hp / i.max)); bar.firstChild.style.transform = 'scaleX(' + f + ')'; bar.classList.toggle('low', f <= 0.25); }
    const conds = el.querySelector('.bconds'), shown = i.cond.slice(0, 3).map(n => COND_EMO[n] || '•').join('');
    // (#346: the soonest condition timer as "⏳2")
    const soon = i.tm ? Math.min(...i.cond.map(n => i.tm[n] || 999)) : 999;
    conds.textContent = shown + (i.cond.length > 3 ? ' +' + (i.cond.length - 3) : '') + (soon < 999 ? ' ⏳' + soon : ''); conds.hidden = !i.cond.length;
    // its height (#479): "↑ 9 m" or "↓ 3 m" under the token; on the ground nothing
    const ht = el.querySelector('.bht'), hText = heightText(t.h);
    ht.hidden = !hText; if (ht.textContent !== hText) ht.textContent = hText;
  }
  // a height as the board writes it (#479): "↑ 30 ft", "↓ 5 ft", '' on the ground
  const heightText = h => { const n = Number(h) || 0; return !n ? '' : n > 0 ? '{{plain:board.tokens.heightUp m=' + dist(n) + '}}' : '{{plain:board.tokens.heightDown m=' + dist(-n) + '}}'; };
  // a token slides to where a remote move, undo or redo put it (250 ms, --ease-in-out); none on keys or own drags.
  // The one place tokens slide (#239 times it with the Roll animations setting)
  function slideTokens(ids) {
    if (REDUCE.matches) return;
    for (const id of ids) { const el = document.querySelector('.btok[data-id="' + id + '"]'); if (!el) continue;
      el.classList.add('slide'); clearTimeout(el._sl); el._sl = setTimeout(() => el.classList.remove('slide'), 270); }
  }
  // ── Turn mode: the active token's reach (#239), on every board (Menno 19 Nov), in #bfx (world space, no taps) ──
  // Walk: the squares it can still reach; Dash: the red band up to twice its speed. 5e's grid counts every square,
  // diagonals too, so each is a square box around the token.
  function paintReach() {
    const fx = $('#bfx'); if (!fx) return;
    let box = fx.querySelector('.breach');
    const t = st.board && (st.board.tokens || []).find(x => x.id === activeChar()), r = reachOf(t);
    if (!r || !st.live) { if (box) box.hidden = true; paintMove(null, null); return; }
    if (!box) { box = document.createElement('div'); box.className = 'breach';
      box.innerHTML = '<div class="bdash"><span>{{board.turn.dash}}</span></div><div class="bwalk"></div>'; fx.prepend(box); }
    box.hidden = false;
    const sq = G().sq, k = gType();
    box.classList.toggle('round', k === 'n'); box.classList.toggle('hexes', GR.hex(G()));
    // squares: a square box per band; no grid (#480): a circle as far as it may go from its middle; hex: the hexes
    const put = (el, n) => { const a = sqToWorld(t.x - n, t.y - n); el.hidden = n <= 0 && el.classList.contains('bdash');
      el.style.transform = 'translate(' + a.x + 'px,' + a.y + 'px)'; el.style.width = el.style.height = ((2 * n + t.sz) * sq) + 'px'; };
    put(box.querySelector('.bwalk'), r.walk); put(box.querySelector('.bdash'), r.walk + r.dash);
    box.querySelector('.bdash').hidden = !r.dash;
    // "Dash" just past the walk's lower edge, wherever that is after part of the move (#1076), in % of the red band's height
    { const n = r.walk + r.dash; box.querySelector('.bdash span').style.top = (100 * (n + r.walk + t.sz) / (2 * n + t.sz)) + '%'; }
    let hx = box.querySelector('.bhexreach');
    if (GR.hex(G())) {
      if (!hx) { hx = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); hx.setAttribute('class', 'bhexreach'); hx.setAttribute('aria-hidden', 'true'); box.appendChild(hx); }
      const walk = Math.floor(r.walk + 1e-9), all = Math.floor(r.walk + r.dash + 1e-9), mid = GR.mid(t), lim = all + 2;
      const near = GR.hexesWithin(t, all, G()), inWalk = new Set(GR.hexesWithin(t, walk, G()).map(c => c.x.toFixed(3) + ',' + c.y.toFixed(3)));
      const ox = mid.x - lim, oy = mid.y - lim, d = (list) => list.map(c => GR.hexPath({ x: c.x - ox, y: c.y - oy }, k, sq)).join('');
      hx.setAttribute('width', String(2 * lim * sq)); hx.setAttribute('height', String(2 * lim * sq));
      hx.style.transform = 'translate(' + (G().ox + ox * sq) + 'px,' + (G().oy + oy * sq) + 'px)';
      hx.innerHTML = '<path class="hw" d="' + d(near.filter(c => inWalk.has(c.x.toFixed(3) + ',' + c.y.toFixed(3)))) + '"/><path class="hd" d="' + d(near.filter(c => !inWalk.has(c.x.toFixed(3) + ',' + c.y.toFixed(3)))) + '"/>';
      hx.removeAttribute('hidden');
    } else if (hx) hx.setAttribute('hidden', '');   // (an <svg> has no .hidden property: the attribute)
    box.style.setProperty('--sq', sq + 'px');
    paintMove(t, r);
  }
  // under the round line: "Your move: 4 squares" on the active player's own board, "Pip: 4 squares left" on the others
  function paintMove(t, r) {
    const el = $('#bmove'); if (!el) return;
    myMove = '';
    if (!t || !r) { el.hidden = true; return; }
    const mine = myToken() && myToken().id === t.id, k = gType();
    // squares, hexes (#480) or, with no grid, a distance
    const n = k === 'n' ? dist(r.walk * 1.5) : nText(r.walk), u = k === 'n' ? 'M' : GR.hex(G()) ? 'Hex' : '';
    if (u) { el.textContent = mine ? (r.dashed ? (u === 'M' ? '{{plain:board.turn.yourMoveDashedM n=' + n + '}}' : '{{plain:board.turn.yourMoveDashedHex n=' + n + '}}') : (u === 'M' ? '{{plain:board.turn.yourMoveM n=' + n + '}}' : '{{plain:board.turn.yourMoveHex n=' + n + '}}'))
      : (r.dashed ? (u === 'M' ? '{{plain:board.turn.theirMoveDashedM who=' + info(t).name + ' n=' + n + '}}' : '{{plain:board.turn.theirMoveDashedHex who=' + info(t).name + ' n=' + n + '}}')
        : (u === 'M' ? '{{plain:board.turn.theirMoveM who=' + info(t).name + ' n=' + n + '}}' : '{{plain:board.turn.theirMoveHex who=' + info(t).name + ' n=' + n + '}}'));
    }
    else el.textContent = mine ? (r.dashed ? '{{plain:board.turn.yourMoveDashed n=' + n + '}}' : '{{plain:board.turn.yourMove n=' + n + '}}')
      : (r.dashed ? '{{plain:board.turn.theirMoveDashed who=' + info(t).name + ' n=' + n + '}}' : '{{plain:board.turn.theirMove who=' + info(t).name + ' n=' + n + '}}');
    el.hidden = false; if (mine) { myMove = el.textContent; alertMove(); }
  }

  // ── Game moments: BOARD.fx events, all from noticeChanges() (#253) ───────────────────────────────────────
  // It compares what each token shows now with what it showed at the last draw, so a change emits once whatever
  // brought it (a live record, an undo, a reconnect, this page's own tap). Events, detail objects are copies:
  //   move {id, from {x, y}, to {x, y}, by (user id of who made the move; for undo and redo the original move's),
  //         remote (another screen did it), step ('' | 'undo' | 'redo'), back (the server refused this page's move),
  //         slide (the board slides it)}
  //   hp {id, before, after, max} (only tokens whose HP this screen may read)   down {id}   up {id}
  //   cond {id, added [names], removed [names]}   turn {id (the active token or ''), prev, round}
  // A token's first appearance emits nothing. Listeners never block the board: errors are caught and logged.
  const fxSubs = new Map();
  const fxOn = (type, fn) => { if (typeof fn !== 'function') return () => {}; if (!fxSubs.has(type)) fxSubs.set(type, new Set());
    fxSubs.get(type).add(fn); return () => fxSubs.get(type).delete(fn); };
  const fxEmit = (type, d) => { const set = fxSubs.get(type); if (!set) return;
    for (const fn of [...set]) { try { fn(JSON.parse(JSON.stringify(d || {}))); } catch (e) { console.error(e); } } };
  let seen = null, seenTurn = null, cause = null;   // cause: what the next token move came from (set by takeBoard, sendMove)
  function noticeChanges() {
    if (!st.board) return;
    const was = seen || {}, now = {}, c = cause; cause = null;
    for (const t of st.board.tokens || []) {
      const i = info(t), o = was[t.id];
      now[t.id] = { x: t.x, y: t.y, hp: i.readable ? i.hp : null, max: i.max, down: !!i.down, cond: i.cond.slice() };
      if (!o) continue;
      if (o.x !== t.x || o.y !== t.y) {
        const e = (c && c.by && c.by[t.id]) || '';
        fxEmit('move', { id: t.id, from: { x: o.x, y: o.y }, to: { x: t.x, y: t.y }, by: e, remote: !!(c && c.remote),
          step: (c && c.step) || '', back: !!(c && c.back), slide: !!(c && c.slide) && !REDUCE.matches });
      }
      if (o.hp != null && now[t.id].hp != null && o.hp !== now[t.id].hp) fxEmit('hp', { id: t.id, before: o.hp, after: now[t.id].hp, max: i.max });
      if (o.down !== now[t.id].down) fxEmit(now[t.id].down ? 'down' : 'up', { id: t.id });
      const added = now[t.id].cond.filter(n => !o.cond.includes(n)), removed = o.cond.filter(n => !now[t.id].cond.includes(n));
      if (added.length || removed.length) fxEmit('cond', { id: t.id, added, removed });
    }
    seen = now;
    const a = activeChar();
    if (seenTurn !== null && a !== seenTurn) fxEmit('turn', { id: a, prev: seenTurn, round: turnsOn() ? +st.turns.round || 0 : 0 });
    seenTurn = a;
    frameActive();   // (the active token's map: a new turn, or the token walked onto another map)
  }
  // a read-only copy of what the board shows (BOARD.state())
  function stateCopy() {
    const b = st.board, g = G();
    const tokens = b ? (b.tokens || []).map(t => { const i = info(t);
      return { k: t.k, id: t.id, x: t.x, y: t.y, sz: t.sz, sp: t.sp, h: Number(t.h) || 0, name: i.name, foe: i.foe, mine: i.mine, readable: i.readable, ring: i.ring,
        of: t.k === 's' ? t.of : undefined, fx: t.k === 's' ? t.fx : undefined, save: i.save || undefined,
        hp: i.readable ? i.hp : null, max: i.readable ? i.max : null, temp: i.readable ? i.temp : 0, bloodied: !!i.bloodied, down: !!i.down,
        cond: i.cond.slice(), conc: i.conc || null, active: activeChar() === t.id }; }) : [];
    return JSON.parse(JSON.stringify({ tokens, grid: Object.assign({ sq: g.sq, ox: g.ox, oy: g.oy, show: g.show !== false }, GR.type(g) !== 's' ? { t: GR.type(g) } : {}),
      turn: { on: turnsOn(), active: activeChar(), round: turnsOn() ? +st.turns.round || 0 : 0, used: (b && b.turn && b.turn.used) || {} },
      foes: b ? b.foes : [], fx: b ? b.fx : [], covers: b ? b.covers : [], focus: b ? b.focus : {}, mineChars: Object.keys(st.chars).filter(id => st.chars[id].rec && st.chars[id].rec.owner === st.me),
      seated: st.members.map(m => m.character), locked: !!(b && b.locked), live: st.live, isDm: st.isDm, me: st.me, table: TID, phone: phone() }));
  }

  // "Round 2, Goblin’s turn": when it's too long only the name is cut (#1030), and a group roll's "Goblin ×11" reads
  // "Goblin group" (the sheet's strip says the same, src/engine/23b-turns.js trName); the whole line is its title
  function turnLine(el, round, n) {
    const m = /^(.*) ×\d+( \(.*\))?$/.exec(n || ''), base = m ? m[1] : n || '', rest = m ? ' {{plain:board.top.group}}' + (m[2] || '') : '', who = base + rest, line = '{{plain:board.top.round n=' + round + ' who=' + who + '}}',
      whoH = '<span class="turnnm">' + esc(base) + '</span>' + esc(rest);
    if (el.title === line) return;
    el.title = line; el.innerHTML = '{{board.top.round n=' + round + ' who=' + whoH + '}}';
  }
  function paintTop() {
    paintSave();
    const n = $('#bname'); if (n) { n.textContent = st.name || '{{plain:board.top.yourTable}}'; n.title = n.textContent; }   // title: the whole name when two lines cut it (board.css)
    const r = $('#bround');
    if (r) { const row = turnsOn() && Array.isArray(st.turns.list) ? st.turns.list[st.turns.cur] : null;
      if (row) turnLine(r, st.turns.round, row.n); r.hidden = !row || tbOn(); }
    paintTurnbar();
    const c = $('#bconn'); if (c) c.hidden = st.live;
    document.body.classList.toggle('offline', !st.live);
  }
  // the table's turn order as the players see it, from the live record, a step's answer or a re-read
  // turnsN counts them: a read of the table that began before a newer order came in must not put the old one back (a
  // reconnect's slow read did, and the next Back or Next turn was refused as "moved on another screen", #1002)
  let turnsN = 0;
  function takeTurns(t) {
    turnsN++;
    const was = turnsOn(); st.turns = t; drawAll(); turnAlertCheck(false);
    if (was !== turnsOn()) toast(turnsOn() ? '{{plain:board.msg.fightOn}}' : '{{plain:board.msg.fightOff}}');
  }

  // ── The DM's turn strip (#863; spec: the project doc claude/board-turns-spec.md, "The board (slice 3)") ────────
  // The DM and the seated co-DM run turns from the map: Back and Next turn step the DM's whole order on the server
  // (server/pb_hooks/table.pb.js /api/tables/turns/step), so a Hidden seat or a Hidden or fogged enemy still gets its
  // turn, and the round line names the row as the DM does (the step's answer, or GET /api/tables/turns/dm after a change
  // this board didn't make; the players' copy says "A hidden figure"). Legendary actions and recharge stay in DM Tools
  // (D4). One request in flight; a refusal says why in the strip and reads the turn again; a 404 (no longer the DM)
  // takes the strip away. Players, the board-link tablet and spectators never get it.
  const tb = { busy: false, n: '', kind: '', at: 0, reading: 0, msg: '', msgT: 0, edge: '', gone: false };
  const tbOn = () => st.isDm && !TABLET && !SPEC() && !tb.gone && turnsOn();
  function tbSay(m) { tb.msg = m; clearTimeout(tb.msgT); if (m) tb.msgT = setTimeout(() => { tb.msg = ''; paintTurnbar(); }, 10000); }
  function tbRead() {   // the DM's name for the current row, once per turn
    const at = +st.turns.at || 0; if (tb.reading === at) return; tb.reading = at;
    pb.send('/api/tables/turns/dm?table=' + encodeURIComponent(TID), { requestKey: null }).then(r => {
      if (r && r.n && st.turns && +r.at === +st.turns.at) { tb.n = r.n; tb.kind = r.kind; tb.key = r.key; tb.at = +r.at; paintTurnbar(); if (r.kind === 'foe') drawTokens(); }
    }, e => { if (e && e.status === 404) { tb.gone = true; drawAll(); } });
  }
  // the enemy whose turn it is has legendary actions or an attack that recharges: only then the DM Tools line (#1334)
  function foeTricks() {
    const ids = activeFoes(), F = st.fight; if (!ids) return false;
    return (F.copies || []).some(c => { const ty = ids.has(c.id) && F.types && F.types[c.t]; return !!ty && (ty.la > 0 || (ty.atk || []).some(a => a.rc > 0)); });
  }
  function paintTurnbar() {
    const el = $('#bturnbar'); if (!el) return;
    const on = tbOn(); if (el.hidden === on) el.hidden = !on;
    if (!on) return;
    const T = st.turns, row = Array.isArray(T.list) ? T.list[T.cur] : null, known = tb.at === +T.at;
    if (!known) tbRead();
    const who = known ? tb.n : (row && row.n) || '', rl = el.querySelector('.btbround'), key = turnKeyNow(), [bk, nx] = el.querySelectorAll('button');
    // nobody has rolled yet: what the sheet's strip says then, and no turn to step to (#1111)
    if (who) turnLine(rl, T.round, who); else { const s = '{{plain:board.top.rollInit n=' + T.round + '}}'; if (rl.title !== s) rl.title = rl.textContent = s; }
    bk.hidden = nx.hidden = !who;
    bk.disabled = tb.busy || !st.live || tb.edge === key + '|-1'; nx.disabled = tb.busy || !st.live || tb.edge === key + '|1';
    const m = el.querySelector('.btbmsg'); if (m.textContent !== tb.msg) m.textContent = tb.msg; m.hidden = !tb.msg;
    el.querySelector('.btbfoe').hidden = !foeTricks();
  }
  async function tbStep(dir) {
    if (tb.busy || !tbOn() || !st.live) return;
    tb.busy = true; tbSay(''); paintTurnbar();
    try {
      const r = await api('/api/tables/turns/step', { table: TID, dir, at: +st.turns.at || 0 });
      const at = +r.turns.at; if (tb.at !== at) tb.key = '';   // (the answer has no row key: the last enemy's would ring and speak for this one, #1334)
      tb.n = r.dm.n; tb.kind = r.dm.kind; tb.at = at; tb.edge = '';
      if (!st.turns || at >= +st.turns.at) takeTurns(r.turns);   // (the live record may already have brought a newer one)
      if (tb.kind === 'foe' && !tb.key) tbRead(); else tb.reading = at;
    } catch (e) {
      const sc = e && e.status, j = (e && e.response) || {};
      if (sc === 404) tb.gone = true;
      else {
        tbSay(sc === 429 ? '{{plain:board.turnbar.tooFast}}' : sc === 409 && j.message ? j.message : '{{plain:board.turnbar.notSent}}');
        if (j.code === 'turnsFirst' || j.code === 'turnsLast') tb.edge = turnKeyNow() + '|' + dir;
        tb.reading = 0;   // the DM's row again, with the turn as it is now
        const n = turnsN;
        if (j.code === 'turnsMoved' && j.turns) takeTurns(j.turns);
        else pb.collection('tables').getOne(TID, { fields: 'turns', requestKey: null }).then(x => { if (turnsN === n) takeTurns(x.turns || null); }, () => {});
      }
    }
    tb.busy = false; if (tb.gone) drawAll(); else paintTurnbar();
  }

  // The party ribbon (#939 G3; spec: project doc claude/vtt-gaps-spec.md): a slim row under the top bar of the placed
  // characters, portrait, HP bar and down state, in turn order when turns are on (the players' copy, never the DM's).
  // A tap centres the view on that token and turns Follow off (as Go to does). On by default on the tablet and a screen
  // only (on a DM's or player's board it covers tokens they tap: the affected run, 17 Dec); View › Party switches it
  // on or off per device. Hidden in minis mode
  // (board-minis.css). A Hidden seat (#806) never reaches a player's board, so it can't show there.
  const RIB_KEY = 'dt-board-ribbon';
  const ribbonOn = () => { const v = ls.get(RIB_KEY); return typeof v === 'boolean' ? v : (isTablet() || st.role === 'screen'); };
  function paintRibbon() {
    const el = $('#bribbon'); if (!el) return;
    const toks = ribbonOn() && st.board ? (st.board.tokens || []).filter(t => t.k === 'c') : [];
    if (el.hidden !== !toks.length) el.hidden = !toks.length;
    const rb = $('#bribbtn'); if (rb) rb.setAttribute('aria-pressed', String(ribbonOn()));
    if (!toks.length) return;
    const order = turnsOn() && Array.isArray(st.turns.list) ? st.turns.list.map(r => r && r.c).filter(Boolean) : [];
    const rank = id => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
    toks.sort((a, b) => rank(a.id) - rank(b.id));
    // under the top bar; on a phone at the bottom instead (the turn alert and its cards fill the top there), above
    // the DM's tray when it shows
    if (innerWidth < 600) { const tr = $('#btray'), th = tr && !tr.hidden ? innerHeight - tr.getBoundingClientRect().top + 8 : 0;
      el.style.top = 'auto'; el.style.bottom = 'calc(env(safe-area-inset-bottom) + ' + (12 + th) + 'px)'; }
    else { const tb0 = $('#bturnbar'), top = innerWidth <= 900 && tb0 && !tb0.hidden ? tb0 : $('.btop'); el.style.bottom = 'auto'; el.style.top = ((top ? top.getBoundingClientRect().bottom : 56) + 4) + 'px'; }
    // the picture its token shows: one that won't load is the initial here too
    const face = id => { const im = document.querySelector('#btokens [data-id="' + id + '"] .bface img'); return im && !im.hidden && im.getAttribute('src') || ''; };
    const html = toks.map(t => { const i = info(t), on = activeChar() === t.id, next = !on && nextChar() === t.id, pic = face(t.id), hp = i.readable && i.max > 0 ? Math.max(0, Math.min(1, i.hp / i.max)) : null;
      const say = i.name + (hp !== null ? ', ' + '{{plain:board.ribbon.hp hp=' + i.hp + ' max=' + i.max + '}}' : '') + (i.down ? ', {{plain:board.ribbon.down}}' : '') + turnSay(on, next);
      return '<button type="button" class="bribi' + (i.down ? ' down' : '') + (on ? ' active' : next ? ' next' : '') + '" data-act="ribbon-go" data-id="' + esc(t.id) + '" aria-label="' + esc(say) + '" title="' + esc(say) + '" style="--ring:' + esc(i.ring) + '">'
        + (pic ? '<img alt="" draggable="false" src="' + esc(pic) + '">' : '<span aria-hidden="true">' + esc(signs[t.id] || initialOf(i.name)) + '</span>')
        + (hp !== null ? '<i aria-hidden="true"><b style="transform:scaleX(' + hp.toFixed(3) + ')"></b></i>' : '') + '</button>'; }).join('');
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  addEventListener('resize', () => paintRibbon());
  function ribbonGo(id) {
    const t = st.board && (st.board.tokens || []).find(x => x.id === id); if (!t) return;
    const b = tokBox(t); setFollow(false);
    placeAt(innerWidth / 2, innerHeight / 2, b.x + b.w / 2, b.y + b.w / 2, st.view.z); applyView(); drawGrid();
  }
  // Enemies out of view (#1180): a phone opens the map zoomed in on the party, and nothing said that enemies stand further
  // off. One button in one place, as Excalidraw's "Scroll back to content", with an arrow that turns to where a tap goes; a tap
  // shows them. Only what this board already draws counts, so an enemy that is Hidden, under fog or on a hidden map (the server
  // keeps those off a player's board) never adds to it; nor, for a player, does one on a cover shape: the DM may think it is unseen.
  // foesSeen: the enemies that were in view since the last round of taps, so groups too far apart for one view each get their turn.
  let foesSeen = new Set();
  const foesOut = () => {
    if (!st.board || !phone() || isTablet() || SPEC() || st.zLock) return [];
    const top = underStrip(), rl = $('#bbar').getBoundingClientRect(), cv = st.isDm ? [] : st.board.covers || [], at = t => { const b = tokBox(t); return toScreen(b.x + b.w / 2, b.y + b.w / 2); };
    const all = (st.board.tokens || []).filter(t => t.k === 'f' && !info(t).down).map(t => { const p = at(t); return { t, p, d: Math.hypot(p.x - innerWidth / 2, p.y - innerHeight / 2), off: p.x < 0 || p.x > innerWidth || p.y < top || p.y > innerHeight || (p.x < rl.right && p.y > rl.top && p.y < rl.bottom) }; });
    const out = all.filter(({ t, off }) => off && !cv.some(c => meets([t.x, t.y, t.x + t.sz, t.y + t.sz], [c.x, c.y, c.x + c.w, c.y + (c.sh === 'rect' ? c.h : c.w)])));
    if (out.every(o => foesSeen.has(o.t.id))) foesSeen = new Set();   // all had their turn: round again
    for (const o of all) if (!o.off) foesSeen.add(o.t.id);
    return out.sort((a, b) => foesSeen.has(a.t.id) - foesSeen.has(b.t.id) || a.d - b.d);
  };
  function paintFoesOut() {
    const el = $('#bfoesout'); if (!el) return;
    const out = foesOut(), n = out.length; if (el.hidden !== !n) el.hidden = !n;
    if (!n) return;
    const s = n === 1 ? '{{plain:board.foesOut.one}}' : '{{plain:board.foesOut.many n=' + n + '}}', w = el.firstChild, p = out[0].p;
    if (w.textContent !== s) w.textContent = s;
    el.lastChild.style.transform = 'rotate(' + Math.round(Math.atan2(p.y - innerHeight / 2, p.x - innerWidth / 2) * 180 / Math.PI) + 'deg)';
  }
  // once the map rests: nothing is measured while a finger pans
  let foesOutT = 0;
  function foesOutSoon() { clearTimeout(foesOutT); foesOutT = setTimeout(paintFoesOut, 120); }
  // all of them when they fit at a size that reads (READ), else the nearest not shown yet; never closer than the map is now
  function foesOutGo() {
    const out = foesOut().map(o => o.t); if (!out.length) return;
    setFollow(false);
    const top = underStrip(), H = innerHeight - top - 72 - $('#btray').offsetHeight, zOf = r => Math.min(innerWidth / r.w, H / r.h) * 0.92;
    let r = tokensRect(out); if (zOf(r) * G().sq < READ) r = tokensRect([out[0]]);
    const g = glideOn(true); placeAt(innerWidth / 2, top + H / 2, r.x + r.w / 2, r.y + r.h / 2, clampZ(Math.max(READ / G().sq, Math.min(zOf(r), st.view.z)))); applyView(g); drawGrid();
  }
  function paintBar() {
    const b = st.board, set = (id, on, dis) => { const el = $(id); if (!el) return; if (on !== undefined) el.setAttribute('aria-pressed', String(!!on)); if (dis !== undefined) el.disabled = !!dis; };
    set('#bfollow', st.follow, !myToken());
    { const f = $('#bfollow'), h = st.isDm && !myToken(); if (f && f.hidden !== h) f.hidden = h; }   // a DM with no hero of their own has nobody to follow
    { const gt = $('#bgoto'); if (gt) { const h = visibleMaps().length < 2; if (gt.hidden !== h) gt.hidden = h; } }
    set('#bundo', undefined, !(b && mayHistory() && (putBack || ((b.undo || []).length && turnHistory()))));
    set('#bredo', undefined, !(b && (b.redo || []).length && mayHistory() && turnHistory()));
    const mode = $('#bmode'); if (mode) { mode.textContent = turnsOn() ? '{{plain:board.bar.turnMode}}' : '{{plain:board.bar.freeMode}}'; mode.classList.toggle('turn', turnsOn()); mode.hidden = tbOn(); }
    const lk = $('#block'); if (lk) { lk.setAttribute('aria-pressed', String(!!(b && b.locked))); lk.disabled = !st.live; lk.querySelector('.blab').textContent = b && b.locked ? '{{plain:board.bar.locked}}' : '{{plain:board.bar.lock}}'; }
    for (const id of ['#bmapsbtn', '#bgridbtn', '#bcoverbtn', '#bfogbtn']) set(id, undefined, !st.live);
    set('#bmapsbtn', st.panel === 'maps'); set('#bgridbtn', st.panel === 'grid'); set('#bcoverbtn', st.panel === 'cover'); set('#bfogbtn', st.panel === 'fog');
    set('#btabbtn', st.panel === 'tablet', !st.live);
    const tb = $('#btabbtn'); if (tb) tb.hidden = TABLET;   // a tablet session can't host a link
    const jb = $('#bjoinbtn'); if (jb) { jb.hidden = !st.joinCode; set('#bjoinbtn', st.panel === 'join'); }
    const lockNote = $('#blocknote'); if (lockNote) lockNote.hidden = !(b && b.locked && !st.isDm);
    document.body.classList.toggle('dm', st.isDm);
    document.body.classList.toggle('scr', SCREEN());   // the central screen's own tools (board-roles.css)
    document.body.classList.toggle('btab', TABLET);   // the board-link tablet's clean view (#865, M18; board-roles.css)
    for (const m of ['grid', 'corners', 'maps', 'cover', 'fog']) document.body.classList.toggle('mode-' + m, st.mode === m);
  }
  function paintEmpty() {
    const e = $('#bempty'); if (!e) return;
    const none = !visibleMaps().length;
    e.hidden = !none || !st.board || !!st.panel;
    e.classList.toggle('aside', !!(st.board && (st.board.tokens || []).length));   // tokens on the bare grid: out of their way, under the top bar (#1076)
    if (!e.hidden) e.innerHTML = st.isDm
      ? '<p><strong>{{board.empty.dmIntro}}</strong></p><p>{{board.empty.dmDrop}}</p><p><button type="button" class="btn primary" data-act="choosemap">{{board.empty.choose}}</button></p>'
      : '<p>{{board.empty.noMap}}</p>';
  }
  // a tray dot's picture: the sheet this board read (its portrait), else the D&D Beyond avatar in the party summary;
  // none: the dot shows the initial (QA 27 Nov: blank circles)
  const trayPic = id => { const c = st.chars[id], seat = ((st.board && st.board.party) || []).find(x => x && x.id === id);
    return (c && c.pic && !/^\/api\//.test(c.pic) ? c.pic : '') || (seat ? ddbImg(seat.av) : '') || (c && c.rec && c.rec.data ? ddbImg(c.rec.data.avatar) : ''); };
  // The DM's tray: the party's characters and the fight's enemies not on the board yet; drag one on, or tap it
  const trayOpen = new Set();   // the groups whose members show (#864)
  // the tray's groups: [{key, name, foe, ids}], heroes first, then enemy types in fight order
  function trayGroups(chars, foes) {
    const out = [];
    const party = chars.filter(m => !(st.hidSeats && st.hidSeats.has(m.character)));   // a Hidden seat (#806) can't be placed
    if (party.length > 1) out.push({ key: 'party', name: '{{plain:board.tray.party}}', foe: false, ids: party.map(m => m.character) });
    const by = new Map();
    for (const c of foes) { if (visOf(c) === 'h') continue; if (!by.has(c.t)) by.set(c.t, []); by.get(c.t).push(c.id); }
    for (const [t, ids] of by) if (ids.length > 1) { const ty = st.fight && st.fight.types && st.fight.types[t]; out.push({ key: 't:' + t, name: String((ty && ty.name) || '?'), foe: true, ids }); }
    return out;
  }
  // the "more" cue (#864): while the tray holds more than it shows, "n more" beside it scrolls the rest in, and at the
  // end back to the start
  function trayMore() {
    const tr = $('#btray'), box = tr && tr.querySelector('.btrayin'); if (!box) return;
    cancelAnimationFrame(trayMore.f); trayMore.f = requestAnimationFrame(() => {
      const old = tr.querySelector('.btmore'), over = box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
      if (!over) { if (old) old.remove(); return; }
      const m = old || document.createElement('button');
      if (!old) { m.type = 'button'; m.className = 'btmore'; tr.appendChild(m);
        m.addEventListener('click', () => { const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 2 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
          box.scrollTo({ left: end ? 0 : box.scrollLeft + box.clientWidth * 0.8, top: end ? 0 : box.scrollTop + box.clientHeight * 0.8, behavior: REDUCE.matches ? 'auto' : 'smooth' }); }); }
      // counted with the button in place: it takes room from the chips
      const r0 = box.getBoundingClientRect(), hid = [...box.querySelectorAll('.btitem')].filter(b => { const r = b.getBoundingClientRect(); return r.right > r0.right + 1 || r.bottom > r0.bottom + 1 || r.left < r0.left - 1 || r.top < r0.top - 1; }).length;
      m.textContent = '{{plain:board.tray.more n=' + hid + '}}'; });
  }
  function paintTray() {
    const tr = $('#btray'); if (!tr) return;
    if (!st.isDm || !st.board) { tr.hidden = true; tr.innerHTML = ''; return; }
    const on = new Set((st.board.tokens || []).map(t => t.id));
    const chars = st.members.filter(m => !on.has(m.character));
    const foes = st.fight ? (st.fight.copies || []).filter(c => !on.has(c.id)) : [];
    tr.hidden = !chars.length && !foes.length;
    if (tr.hidden) { tr.innerHTML = ''; return; }
    // groups (#864, M3): the unplaced heroes as "Party ×4", two or more unplaced copies of one enemy type as "Goblin ×8"
    // (a Hidden copy stays on its own: putting it on the map reveals it); ▾ opens a group's members to place one
    const groups = trayGroups(chars, foes), inGroup = new Set(groups.flatMap(g => g.ids));
    const one = (g, id) => g.foe ? foeItem(foes.find(c => c.id === id), g.name) : charItem(chars.find(m => m.character === id));
    const charItem = m => { const pic = trayPic(m.character); return '<button type="button" class="btitem" data-place="c" data-id="' + esc(m.character) + '"><span class="bdot' + (pic ? ' pic' : '') + '" style="--ring:' + ringOf(m.character) + (pic ? ';background-image:url(&quot;' + esc(pic) + '&quot;)' : '') + '" aria-hidden="true">' + esc(initialOf(m.name)) + '</span><span class="btn-n">' + esc(m.name || '?') + '</span></button>'; };
    // (in an open group a copy named after its type shows its number alone: the group's chip beside it has the name)
    const foeItem = (c, of) => '<button type="button" class="btitem foe' + (visOf(c) === 'h' ? ' hid' : '') + (typeof of === 'string' && copyNo(c.name) && of.startsWith(c.name.replace(/\s\d+$/, '')) ? ' short' : '') + '" aria-label="' + esc(c.name || '?') + (visOf(c) === 'h' ? ' ({{plain:board.tray.hidden}})' : '') + '"  data-place="f" data-id="' + esc(c.id) + '"'
        + (visOf(c) === 'h' ? ' title="{{attr:board.tray.hiddenHelp}}"' : '') + '><span class="bdot" style="--ring:#B3261E"></span><span class="btn-n">'
        + (visOf(c) === 'h' ? '<span aria-hidden="true">🙈 </span>' : '') + nameCut(c.name, 'nmh') + (visOf(c) === 'h' ? '<span class="vh"> ({{board.tray.hidden}})</span>' : '') + '</span></button>';
    // (the chips' box stays, so a repaint keeps its scroll)
    let inn = tr.querySelector('.btrayin'); if (!inn) { tr.innerHTML = '<span class="btraylab">{{board.tray.place}}</span><div class="btrayin"></div>'; inn = tr.lastChild; inn.addEventListener('scroll', trayMore, { passive: true }); }
    inn.innerHTML = (chars.filter(m => !(st.hidSeats && st.hidSeats.has(m.character))).length + foes.filter(c => visOf(c) !== 'h').length > 1 ? '<button type="button" class="btitem ball" data-placeall="1">{{board.tray.everyone}}</button>' : '')
      + groups.map(g => '<span class="btgrp' + (trayOpen.has(g.key) ? ' open' : '') + '"><button type="button" class="btitem grp' + (g.foe ? ' foe' : '') + '" data-group="' + esc(g.key) + '"><span class="bdot" style="--ring:' + (g.foe ? '#B3261E' : 'var(--brass)') + '"></span><span class="btn-n">' + nameCut(g.name + ' ×' + g.ids.length, 'nmh') + '</span></button>'
        + '<button type="button" class="btitem btopen" data-gopen="' + esc(g.key) + '" aria-expanded="' + trayOpen.has(g.key) + '" aria-label="' + esc('{{plain:board.tray.members name=' + g.name + '}}') + '">' + (trayOpen.has(g.key) ? '▴' : '▾') + '</button></span>'
        + (trayOpen.has(g.key) ? g.ids.map(id => one(g, id)).join('') : '')).join('')
      + chars.filter(m => !inGroup.has(m.character)).map(charItem).join('')
      + foes.filter(c => !inGroup.has(c.id)).map(c => foeItem(c)).join('');
    trayMore();
  }

  // ── The board from the server ───────────────────────────────────────────────────────────────────────────
  // A board as the routes or realtime send it. The shared history comes as hist {u, r: how many entries, lu, lr: the
  // last of each} (#329: the lists stay on the server), made back into lists of that length ending in the real last
  // entry, which is all takeBoard reads; a server from before #329 sends the lists themselves, or canUndo.
  const hl = (r, k) => { const h = r.hist, n = h ? Math.max(0, +h[k[0]] || 0) : 0, l = h && h[k === 'undo' ? 'lu' : 'lr'];
    return h ? Array.from({ length: n }, (_, i) => (i === n - 1 && l) || {}) : Array.isArray(r[k]) ? r[k] : (r[k === 'undo' ? 'canUndo' : 'canRedo'] ? [{}] : []); };
  const norm = r => ({ id: r.id, table: r.table, grid: r.grid || { sq: 100, ox: 0, oy: 0, show: true }, locked: !!r.locked, tokens: Array.isArray(r.tokens) ? r.tokens : [],
    foes: Array.isArray(r.foes) ? r.foes : [], fx: Array.isArray(r.fx) ? r.fx : [], covers: Array.isArray(r.covers) ? r.covers : [], undo: hl(r, 'undo'), redo: hl(r, 'redo'), turn: r.turn || {}, v: +r.v || 0,
    party: Array.isArray(r.party) ? r.party : [], fog: r.fog && typeof r.fog === 'object' && !Array.isArray(r.fog) ? r.fog : {}, reveal: r.reveal && typeof r.reveal === 'object' && !Array.isArray(r.reveal) ? r.reveal : {}, seen: r.seen && typeof r.seen === 'object' && !Array.isArray(r.seen) ? r.seen : {},
    stickers: Array.isArray(r.stickers) ? r.stickers : [],   // the DM's stickers (#344, drawn by web/board-scenes.js)
    tlights: r.tlights && typeof r.tlights === 'object' && !Array.isArray(r.tlights) ? r.tlights : {}, wv: +r.wv || 0,
    doors: r.doors && typeof r.doors === 'object' && !Array.isArray(r.doors) ? r.doors : {},   // the door marks players and the screen see (#770, the server's pick)   // token lights and the walls' version (#481, web/board-walls.js)
    focus: r.focus && typeof r.focus === 'object' && typeof r.focus.map === 'string' ? { map: r.focus.map, at: +r.focus.at || 0 } : {},   // #696: "Bring the table here"
    ask: r.ask && typeof r.ask === 'object' && !Array.isArray(r.ask) && typeof r.ask.id === 'string' ? r.ask : null });   // #346: the open area save   // the seats' HP and conditions (#252); the fog of war (#338)
  const entryKey = e => e ? [e.id, e.x, e.y, e.tx, e.ty, e.by, e.k, e.v || '', e.v ? JSON.stringify(e.to || e.rm || '') : '', Array.isArray(e.g) ? JSON.stringify(e.g) : '', e.fl ? 'fl' : '', e.ht != null ? e.hf + '>' + e.ht : ''].join(':') : '';   // a flip (#411) and a height (#479) carry no squares: their own fields tell two apart
  // a history entry that moved token id: a plain move of it, or a group move (#347) it was in
  const entryHas = (e, id) => !!e && (e.id === id || (Array.isArray(e.g) && e.g.some(m => m && m.id === id)));
  // The same data whatever the order of its keys: a route's answer (/api/board/open, a move) and the live record list
  // a board's fields in different orders, so comparing their JSON text said "changed" for a board that hadn't. That
  // hid every map hidden or shown from a board freshly opened or just moved on (#277).
  const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);
  const same = (a, b) => stable(a) === stable(b);
  // the last history entries match. A board from a route (/api/board/open, a move's answer) only says whether there is
  // history ([{}] from canUndo), the live record has the entries: that pair can't be told apart, and counts as the
  // same (tokens are compared on their own; #277).
  const sameLast = (a, b) => { const x = a[a.length - 1], y = b[b.length - 1]; if (!x || !y) return !x === !y;
    return !Object.keys(x).length || !Object.keys(y).length || entryKey(x) === entryKey(y); };
  // take in a newer board; says (toast) when someone else's undo or redo moved a token, and slides what moved
  function takeBoard(raw, opts) {
    const nb = norm(raw), ob = st.board;
    if (ob && nb.v < ob.v) return;   // an older answer arriving late
    if (opts && opts.own) { putBack = null; if (undoEl) { undoEl.remove(); undoEl = null; } }   // this person changed something else: Undo is the server's again (#538 job 2)
    if (opts && opts.fogged) takeFogged(opts.fogged);
    const pubWas = st.pub;
    st.pub = { tokens: nb.tokens.slice(), foes: nb.foes.slice(), stickers: nb.stickers.slice(), fog: Object.assign({}, nb.fog), reveal: Object.assign({}, nb.reveal), seen: Object.assign({}, nb.seen) };
    withFogged(nb);   // the DM's board: the enemies under fog too (#338)
    const moved = ob ? nb.tokens.filter(t => { const o = ob.tokens.find(x => x.id === t.id); return o && (o.x !== t.x || o.y !== t.y); }).map(t => t.id) : [];
    // undo or redo: the redo list grew by an entry (undo) or lost the one it ended with (redo)
    let stepped = '', entry = null;
    if (ob && (raw.hist || Array.isArray(raw.undo)) && Array.isArray(ob.undo)) {   // the real last entries (hist, #329), not canUndo's stand-in
      const ru = ob.redo.length, nu = nb.redo.length, lastR = nb.redo[nb.redo.length - 1], lastU = nb.undo[nb.undo.length - 1];
      if (nu > ru && lastR && entryKey(lastR) !== entryKey(ob.redo[ob.redo.length - 1])) { stepped = 'undo'; entry = lastR; }
      else if (nu < ru && lastU && entryKey(lastU) === entryKey(ob.redo[ob.redo.length - 1])) { stepped = 'redo'; entry = lastU; }
      if (stepped && !(opts && opts.quiet)) toast(stepText(stepped, entry));
    }
    if (moved.length) {
      const by = {};   // who made each move: the history entry for it, else (this page's own answer) me
      for (const id of moved) { const e = entryHas(entry, id) ? entry : [...nb.undo].reverse().find(x => entryHas(x, id)); by[id] = e && e.by ? e.by : (opts && opts.own ? st.me : ''); }
      // this page's own Undo or Redo may come back on the live record before the route's answer: still not remote
      const own = !!(opts && opts.own) || (!!stepped && pendingStep === stepped);
      if (own) for (const id of moved) if (!by[id]) by[id] = st.me;
      // a move past someone's speed (they confirmed "Move anyway?"): the whole table hears of it, the DM included
      const last = nb.undo[nb.undo.length - 1];
      if (!stepped && last && last.o > 0 && moved.includes(last.id) && entryKey(last) !== entryKey(ob.undo[ob.undo.length - 1])) {
        const tk = nb.tokens.find(x => x.id === last.id); toast('{{plain:board.turn.wentOver who=' + (tk ? info(tk).name : '?') + ' n=' + last.o + '}}'); }
      cause = { remote: !own, step: (opts && opts.step) || stepped, back: !!(opts && opts.back), slide: !(opts && opts.noSlide), by };
    }
    // a map the DM hid or showed takes its enemies, stickers, fog and reveal setting off what every board gets, or brings them
    // back, in that same save (#398): then the maps are read again too (rare). On the DM's other board (#1040) the things
    // under fog are drawn too, so what the players get is compared, not what is drawn. Not for this page's own change (one
    // version on: its answer brings the maps), nor, on a DM's board, for a thing never under fog: that one was just placed,
    // and a read for each counts against the DM's 240 calls a minute.
    const things = p => p.tokens.filter(t => t.k === 'f').concat(p.stickers).map(x => x.id), keys = p => Object.keys(p.fog).sort().join() + '|' + Object.keys(p.reveal).sort().join();
    const was = new Set(pubWas ? things(pubWas) : []), now = things(st.pub);
    const left = !!ob && !!pubWas && !(opts && opts.own && nb.v === ob.v + 1)
      && (keys(pubWas) !== keys(st.pub) || [...was].some(id => !now.includes(id)) || now.some(id => !was.has(id) && (!st.isDm || hadFog.has(id))));
    const mapsChanged = ob && !moved.length && (left || same(ob.tokens, nb.tokens) && sameLast(ob.undo, nb.undo) && same(ob.foes, nb.foes) && ob.locked === nb.locked && same(ob.grid, nb.grid) && same(ob.fx, nb.fx) && same(ob.party, nb.party) && same(ob.covers, nb.covers) && same(ob.fog, nb.fog) && same(ob.stickers, nb.stickers)
      && !(nb.focus.at && nb.focus.at !== ob.focus.at));   // a bring alone isn't a layout save (#696; a cleared focus is: its map was hidden)
    st.board = nb;
    if (moved.length && !(opts && opts.noSlide)) slideTokens(moved);
    drawAll();
    if (moved.length && myToken() && moved.includes(myToken().id)) followMe(true);
    if (st.started) takeFocus(nb.focus, !opts);   // live: no opts (the start is below, once the maps are read)
    // a layout save with nothing else changed (a map added, removed, hidden or moved), or the walls changed (wv: a wall,
    // door or light edit; #525, read here once for web/board-walls.js too)
    if (mapsChanged || (ob && nb.wv !== ob.wv && st.isDm)) readMaps();   // (players: the walls aren't theirs to read, #770; their doors come on the board)
    fxEmit('board', {});
    sheetsForSummons();
    if (st.isDm && ob && !same(ob.foes, nb.foes)) readFight();
  }
  const stepText = (dir, e) => {
    if (e && e.w && window.BoardWalls) return window.BoardWalls.stepText(dir, e, whoName(e.by));   // a wall edit or a door tap (#481, web/board-walls.js)
    if (e && Array.isArray(e.g)) return dir === 'undo' ? '{{plain:board.tokens.groupUndone n=' + e.g.length + ' who=' + whoName(e.by) + '}}' : '{{plain:board.tokens.groupRedone n=' + e.g.length + ' who=' + whoName(e.by) + '}}';   // #347
    if (e && e.v) return dir === 'undo' ? '{{plain:board.undo.coverUndone who=' + whoName(e.by) + '}}' : '{{plain:board.undo.coverRedone who=' + whoName(e.by) + '}}';
    const t = (st.board && st.board.tokens || []).find(x => x.id === e.id), n = t ? info(t).name : memberName(e.id) || '?';
    if (e && e.ht != null) return dir === 'undo' ? '{{plain:board.undo.heightUndone name=' + n + ' who=' + whoName(e.by) + '}}' : '{{plain:board.undo.heightRedone name=' + n + ' who=' + whoName(e.by) + '}}';   // #479
    if (e && e.fl) return dir === 'undo' ? '{{plain:board.undo.flipUndone name=' + n + ' who=' + whoName(e.by) + '}}' : '{{plain:board.undo.flipRedone name=' + n + ' who=' + whoName(e.by) + '}}';   // #411
    return dir === 'undo' ? '{{plain:board.undo.undone name=' + n + ' who=' + whoName(e.by) + '}}' : '{{plain:board.undo.redone name=' + n + ' who=' + whoName(e.by) + '}}';
  };

  async function readMaps() {
    if (!st.board) return;
    try {
      const [list, token, wl] = await Promise.all([
        pb.collection('board_maps').getFullList({ filter: pb.filter('board = {:b}', { b: st.board.id }), sort: 'order', requestKey: null }),
        pb.files.getToken({ requestKey: null }),
        st.isDm ? api('/api/board/walls', { table: TID }).then(r => (r && r.maps) || {}, () => ({})) : {},   // walls and lights: the DM-like only (#770)
      ]);
      st.fileToken = token; st.fileTokenAt = Date.now();
      st.maps = list.map(m => ({ id: m.id, collectionId: m.collectionId, file: m.file, small: m.small, w: +m.w || 1, h: +m.h || 1, x: +m.x || 0, y: +m.y || 0, scale: +m.scale || 1, order: +m.order || 0, hidden: !!m.hidden, name: typeof m.name === 'string' ? m.name : '',
        walls: (wl[m.id] || {}).walls || [], lights: (wl[m.id] || {}).lights || [] }));   // (web/board-walls.js draws them)
      dropCopies(st.maps.map(m => m.id));
    } catch (_) { /* kept as they were; the next reconnect reads them again */ }
    drawAll(); if (st.panel === 'maps') paintPanel();
    fxEmit('maps', {});
  }
  // File tokens (#394): PocketBase's run out after about 3 minutes, and pictures that appear later (a new portrait, an
  // enemy's picture) need a live one. tokenOld: ours is older than 90 s (and no failed ask in the last 10 s); a fresh
  // one comes from freshMapToken above (#525: one request at a time), then the tokens are drawn again.
  // picKey: a picture's address without its token. (The maps need none since #1328: mapPic.)
  const TOKEN_MS = 90000;
  const tokenOld = () => (!st.fileToken || Date.now() - st.fileTokenAt > TOKEN_MS) && Date.now() - mapTokFailAt > 10000;
  const picKey = u => String(u || '').replace(/([?&])token=[^&]*&?/, '$1').replace(/[?&]$/, '');
  const freshToken = () => freshMapToken().then(ok => { if (ok) drawTokens(); });
  // The characters seated here: each one this board may read (the sheet rules), its model (max HP) and its tracker
  // The sheets this board reads (#265): only your own character's (its model for max HP, speed and companions, its
  // tracker, live), and another's only when the board needs that sheet itself: the DM placing it (its speed) or its
  // D&D Beyond companion standing here as a summon (that HP lives on its caster's sheet). Every other seat's name,
  // picture, HP, conditions and concentration come from the server's party summary on the board (#252), which every
  // board at the table already receives live. Why: reading someone else's sheet or tracker runs its read rule, and those
  // rules cost the whole database's characters × tables × seats per read (#325: ~11 s each at 8,000 characters).
  const sheetTried = new Set();
  async function readSheet(id) {
    sheetTried.add(id);
    let rec; try { rec = await pb.collection('characters').getOne(id, { fields: 'id,name,owner,data,portrait,collectionId,collectionName' + (id === st.mine ? ',handle,ddb_id' : ''), requestKey: null }); }
    catch (_) { delete st.chars[id]; return; }   // not shared with this board: the party summary shows it
    const c = st.chars[id] || {};
    c.rec = rec; try { c.D = window.BOARD_MODEL.derive(rec.data); } catch (_) { c.D = null; }
    if (rec.portrait) c.pic = '';   // its address is built when drawn (info), with a fresh file token (#394)
    else if (rec.data && rec.data.avatar) c.pic = ddbImg(rec.data.avatar);
    try { const p = await pb.collection('play').getFirstListItem(pb.filter('character = {:c}', { c: id }), { requestKey: null }); c.play = p.state; c.playId = p.id; c.rev = typeof p.rev === 'number' ? p.rev : null; } catch (_) { c.play = null; }
    st.chars[id] = c; if (id === st.mine) paintBack();
    watchPlay(id);
  }
  const petCasters = () => [...new Set(((st.board && st.board.tokens) || []).filter(t => t.k === 's' && t.pet != null && t.of && t.of !== 'dm').map(t => t.of))];
  async function readChars() {
    if (isTablet()) return;   // a tablet can't open sheets (tabletOK): the party summary has every seat (#252, #271)
    const seated = new Set(st.members.map(m => m.character).filter(id => ID.test(id)));
    const ids = [...new Set([st.mine, ...Object.keys(st.chars), ...petCasters()])].filter(id => seated.has(id)).slice(0, 8);
    sheetTried.clear();
    await Promise.all([...ids.map(readSheet), readSeatUsers()]);
    drawAll();
  }
  // a companion summoned onto the board after it opened: its caster's sheet, once
  function sheetsForSummons() {
    if (isTablet()) return;
    const seated = new Set(st.members.map(m => m.character));
    const todo = petCasters().filter(id => seated.has(id) && !st.chars[id] && !sheetTried.has(id));
    if (todo.length) Promise.all(todo.map(readSheet)).then(drawAll, () => {});
  }
  // who sits in which seat (memberships: their own rule is cheap), so the history's "who" reads a name (whoName)
  async function readSeatUsers() {
    try { const l = await pb.collection('memberships').getFullList({ filter: pb.filter('table = {:t}', { t: TID }), fields: 'character,user', requestKey: null });
      st.seatUser = {}; for (const m of l) if (m.user && ID.test(m.character || '')) st.seatUser[m.user] = m.character; } catch (_) { /* "someone" */ }
  }
  const ddbImg = s => { try { const u = new URL(String(s || '')); return u.protocol === 'https:' && /(^|\.)dndbeyond\.com$/i.test(u.hostname) ? u.href : ''; } catch (_) { return ''; } };
  async function readFight() {
    if (!st.isDm) return;
    try { const r = await pb.send('/api/foes/fight?table=' + encodeURIComponent(TID), { requestKey: null }); st.fight = r.fight || null; st.fightV = r.v || 0;
      takeFogged(r.fogged); refog();
      // the fight record live (its rule: the DM only): an enemy under fog changes there, not on the board (#338)
      if (r.id && /^[a-z0-9]{15}$/.test(r.id)) sub('fight', 'foe_fights', r.id, e => {
        if (!e.record || e.action === 'delete') return;
        if (+e.record.v > st.fightV) { st.fight = e.record.data || null; st.fightV = +e.record.v; }
        takeFogged(e.record.fogged || { t: [], f: [] }); refog(); if (st.pop) paintPop(); paintTray();
      });
    } catch (_) { /* the summary on the board still shows */ }
    drawAll();
  }
  async function readBoard() {
    const r = await api('/api/board/open', { table: TID });
    if (typeof r.role === 'string') st.role = r.role;   // dm, codm, player, screen or spectator (#292)
    if (typeof r.units === 'string') st.units = r.units;   // a tablet's: its link's host's (#1050)
    if (r.acs && typeof r.acs === 'object') st.acs = r.acs;   // the DM's board: the seats' AC (#347), only in this answer
    if (Array.isArray(r.hidden)) st.hidSeats = new Set(r.hidden.map(h => String(h && typeof h === 'object' ? h.id || h.character || '' : h)));   // Hidden seats (#806): never in a group (#864)
    takeBoard(r.board, { quiet: true, noSlide: true, fogged: r.fogged });   // the start, or what changed while this page wasn't listening
  }
  // A tablet session (board_guests, #240) may not call GET /api/tables (server/board_maps.go tabletOK): it reads the
  // table, its seats and the table's roll feed straight from the records its rules allow (#271). It is never the DM,
  // and names, HP and pictures come from the board's party summary (#252), not the sheets.
  const isTablet = () => { const r = pb.authStore.record; return !!(r && r.collectionName === 'board_guests'); };
  // A table screen or a stream whose link was ended (or ran out): its session is worth nothing any more, and nothing tells
  // it, so it stood there with an old map that looked alive (#1186). It asks for its own board every 6 s while it shows; two
  // refusals in a row send it to the code page (one can be a passing error of the server's; its code is used up, so the DM
  // would have to let it in again). No answer, or a busy server, is no refusal
  const refused = e => !!e && [401, 403, 404].includes(e.status), SCREEN_TOKEN = pb.authStore.token;
  // (another tab here may have scanned a new code meanwhile: that session stays, and /tablet goes to its map)
  function screenOut() { const own = pb.authStore.token === SCREEN_TOKEN; if (own) pb.authStore.clear(); location.replace('/tablet' + (own ? '?ended' : '')); }
  const boardRead = () => pb.collection('boards').getFirstListItem(pb.filter('table = {:t}', { t: TID }), { fields: 'id', requestKey: null });
  let looking = false;
  async function screenLook() {
    if (looking || document.hidden) return; looking = true;
    try { if (!pb.authStore.isValid || pb.authStore.token !== SCREEN_TOKEN) return screenOut();
      try { await boardRead(); } catch (e) { if (!refused(e)) return; await new Promise(r => setTimeout(r, 2000)); try { await boardRead(); } catch (e2) { if (refused(e2)) screenOut(); } }
    } finally { looking = false; }
  }
  async function readTableAsTablet() {
    const n = turnsN;
    const [rec, seats, feed] = await Promise.all([
      pb.collection('tables').getOne(TID, { requestKey: null }),
      pb.collection('memberships').getFullList({ filter: pb.filter('table = {:t}', { t: TID }), fields: 'character', requestKey: null }),
      pb.collection('roll_feeds').getFirstListItem(pb.filter('table = {:t} && audience = "table"', { t: TID }), { fields: 'id', requestKey: null }).catch(() => null),
    ]);
    st.name = rec.name || ''; st.dmId = rec.dm || ''; st.isDm = false; if (turnsN === n) st.turns = rec.turns || null;
    st.members = seats.filter(m => ID.test(m.character || '')).map(m => ({ character: m.character, name: '' }));
    st.feed = feed && ID.test(feed.id) ? feed.id : '';
  }
  async function readTable() {
    if (isTablet()) return readTableAsTablet();
    const n = turnsN;
    const [list, rec] = await Promise.all([pb.send('/api/tables', { requestKey: null }), pb.collection('tables').getOne(TID, { requestKey: null })]);
    const t = (list.tables || []).find(x => x.id === TID);
    st.name = (t && t.name) || rec.name || ''; st.members = (t && t.members) || []; st.dmId = rec.dm || ''; st.coDm = !!(t && t.codm) && st.dmId !== st.me; st.isDm = !!st.dmId && (st.dmId === st.me || st.coDm); if (turnsN === n) st.turns = rec.turns || null;
    st.feed = (t && typeof t.feed === 'string' && ID.test(t.feed)) ? t.feed : '';
    st.mine = (t && typeof t.character === 'string' && ID.test(t.character)) ? t.character : '';   // your character here (#265: the one sheet the board reads)
    // the players' Join QR (#287): the table's join code (a campaign table's too, so the DM's Remove keeps someone out)
    st.joinCode = t && (t.kind === 'code' || t.kind === 'campaign') ? String(t.code || '') : '';
    turnAlertCheck(!alertSeen.started); alertSeen.started = true;   // (#346: what's on when the board opens isn't buzzed; after a reconnect it is)
    paintBack();
  }
  // everything again: at the start and after every reconnect (realtime resubscribes by itself but misses what
  // happened meanwhile)
  async function readAll() {
    await readTable(); await readBoard();
    await readMaps(); await readChars(); await readFight(); await readFeed();
  }
  // The table's roll feed (roll_feeds/<id>, the same feed the sheets show): each new roll becomes a BOARD.fx 'roll'
  // event {id, c (the roller's character, '' for the DM), k (kind: attack, damage, …), t (total), pick (the d20 kept,
  // or null), tg (the enemy an attack or its damage is aimed at, #248), hit (true, false or null), of (the roll a
  // damage roll belongs to)}. A read (the start, a reconnect) only notes what's there: old rolls never animate.
  let feedSeen = null;
  function takeRolls(list, quiet) {
    if (!Array.isArray(list)) return;
    if (feedSeen === null || quiet) { feedSeen = new Set([...(feedSeen || []), ...list.map(r => r && r.id).filter(Boolean)]); return; }
    for (const r of list) {
      if (!r || typeof r.id !== 'string' || feedSeen.has(r.id)) continue;
      feedSeen.add(r.id);
      // the d20 kept: d20.pick with advantage or disadvantage, else a lone d20's own number
      const g0 = Array.isArray(r.g) && r.g[0], lone = g0 && g0.n === 1 && g0.s === 20 && Array.isArray(g0.v) ? +g0.v[0] : NaN;
      const pick = r.d20 && Number.isFinite(+r.d20.pick) ? +r.d20.pick : Number.isFinite(lone) ? lone : null;
      fxEmit('roll', { id: r.id, c: typeof r.c === 'string' ? r.c : '', k: typeof r.k === 'string' ? r.k : '', t: +r.t || 0, pick,
        tg: typeof r.tg === 'string' ? r.tg : '', hit: typeof r.hit === 'boolean' ? r.hit : null, of: typeof r.of === 'string' ? r.of : '' });
    }
  }
  async function readFeed() {
    if (!st.feed) return;
    try { const r = await pb.collection('roll_feeds').getOne(st.feed, { requestKey: null }); takeRolls(r.rolls || [], true); } catch (_) { /* no feed yet: the first roll makes it */ }
  }

  // ── Live ────────────────────────────────────────────────────────────────────────────────────────────────
  // One subscribe per key, never repeated (#663): a refused one (the site's live cap) keeps its listener, which goes
  // live with the connect keepLive makes (web/sw-register.js); trying again every 3 s added a listener each time.
  const subs = {};
  let missed = false;   // a subscribe was refused: the next connect reads everything again, even the first
  const sub = (key, coll, id, cb, fields) => {   // fields: only those in the events (#525)
    if (subs[key]) return;
    subs[key] = window.liveSub(pb, () => pb.collection(coll).subscribe(id, cb, fields ? { fields } : undefined));
    subs[key].ready.then(ok => { if (!ok) missed = true; });
  };
  function watchPlay(cid) {
    const c = st.chars[cid]; if (!c || !c.playId) return;
    sub('play:' + cid, 'play', c.playId, e => { if (e.action === 'delete' || !e.record) return; c.play = e.record.state; c.rev = typeof e.record.rev === 'number' ? e.record.rev : c.rev; drawTokens(); if (st.pop && st.pop.id === cid) paintPop(); if (cid === st.mine) ccNotice(c.play); });
    if (cid === st.mine) ccNotice(c.play);
  }
  // The concentration check (#346) on a player's own board: the sheet asks for the save (src/engine/08b-spells.js
  // ccPaint); here a banner says so with ← Sheet, until it's answered there or closed here (once per check).
  let ccShut = '';
  function ccNotice(s) {
    const k0 = s && s.conc && Array.isArray(s.cc) ? s.cc.find(x => x && x.sp === s.conc && Number.isInteger(x.dc)) : null;
    // (#346: an area save asked for waits on the sheet too: the same banner)
    const as = !k0 && s && s.ask && typeof s.ask === 'object' && s.ask.id ? s.ask : null;
    const k = k0 || (as ? { sp: as.sp, at: as.id, dc: as.dc, as } : null);
    let el = $('#ccnote'); const key = k ? k.sp + '|' + k.at : '';
    if (!k || key === ccShut || TABLET) { if (el) el.remove(); return; }
    if (el && el.dataset.k === key) return;
    if (el) el.remove();
    el = document.createElement('div'); el.id = 'ccnote'; el.className = 'turnalert cc pre'; el.setAttribute('role', 'status'); el.dataset.k = key;
    el.innerHTML = (k.as ? '<span class="emo" aria-hidden="true">🛡️</span><span class="tatxt"><b>{{board.extras.asTitle}}</b><span class="small">'
        + esc('{{plain:board.extras.asBoard spell=' + String(k.sp).replace(/[{}]/g, '') + ' ability=' + (AB_NAME[k.as.ab] || '') + ' dc=' + k.dc + '}}') + '</span></span>'
      : '<span class="emo" aria-hidden="true">🧠</span><span class="tatxt"><b>{{board.extras.ccTitle}}</b><span class="small">'
      + esc('{{plain:board.extras.ccBoard spell=' + String(k.sp).replace(/[{}]/g, '') + ' dc=' + k.dc + '}}') + '</span></span>')
      + '<button type="button" class="btn small primary" data-act="back">← {{board.top.sheet}}</button>'
      + '<button type="button" class="x" aria-label="{{attr:board.extras.closeAlert}}">×</button>';
    el.querySelector('.x').addEventListener('click', () => { ccShut = key; el.remove(); });
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.remove('pre'));
  }
  function listen() {
    sub('board', 'boards', st.board.id, e => { if (!e.record || e.action === 'delete') return;
      // the DM's board: a sticker that left the players' board went under fog (#352), into the fight record, which this
      // board may not be listening to yet (a table without a fight gets one just for it): read it again
      const had = st.isDm && st.pub && st.pub.stickers ? st.pub.stickers.map(k => k.id).join() : null;
      takeBoard(e.record);
      if (had !== null && Array.isArray(e.record.stickers) && e.record.stickers.length < had.split(',').filter(Boolean).length) readFight();
    });
    if (st.feed) sub('feed', 'roll_feeds', st.feed, e => { if (e.record && e.action !== 'delete') takeRolls(e.record.rolls || []); });
    sub('table', 'tables', TID, e => {
      if (e.action === 'delete' || !e.record) { location.href = '/'; return; }
      st.name = e.record.name || st.name; takeTurns(e.record.turns || null);
    }, 'id,name,turns');   // a turn change carries the order, not the whole table record (#525)
    let first = true;   // the first connect is the start, already read (unless it was refused: missed, #663)
    window.liveSub(pb, () => pb.realtime.subscribe('PB_CONNECT', () => { setLive(true); if (first && !missed) { first = false; return; } first = false; missed = false; readAll().catch(() => {}); fxEmit('connect', {}); }));
    pb.realtime.onDisconnect = () => setLive(false);
    addEventListener('offline', () => setLive(false));
    addEventListener('online', () => { if (pb.realtime.isConnected) { setLive(true); readAll().catch(() => {}); } });
  }
  function setLive(on) { if (st.live === on) return; st.live = on; if (!on && st.dragging) cancelDrag(); drawAll(); }

  // ── Moves ───────────────────────────────────────────────────────────────────────────────────────────────
  // A move by this page (drag, arrow key, a tap on a square): in a fight, past the token's walk it asks first. Within
  // Dash: "Dash?"; past that (or past Dash already taken): "Move anyway?" with how many squares past (the server takes
  // it with over: true and every board says so). The DM's moves are never limited.
  function tryMove(t, x, y, back) {
    const r = !st.isDm ? reachOf(t) : null;
    if (!r) { sendMove(t, x, y, back); return; }
    const n = gDist(t, { x, y });
    if (n <= r.walk + 1e-9) { sendMove(t, x, y, back, { dash: r.dashed }); return; }
    if (n <= r.walk + r.dash + 1e-9) { ask(t, x, y, 'dash', 0, () => sendMove(t, x, y, back, { dash: true })); return; }
    ask(t, x, y, 'over', nText(n - r.walk - r.dash), () => sendMove(t, x, y, back, { dash: true, over: true }));   // past Dash too: Dash counts
  }
  function ask(t, x, y, kind, past, yes) {
    const name = info(t).name;
    st.ask = { id: t.id, x, y, kind, yes };
    $('#basktext').textContent = kind === 'dash' ? '{{plain:board.turn.askDash who=' + name + '}}' : '{{plain:board.turn.askOver who=' + name + ' n=' + past + '}}';
    $('#baskyes').textContent = kind === 'dash' ? '{{plain:board.turn.dashGo}}' : '{{plain:board.turn.overGo}}';
    $('#bask').hidden = false; $('#baskyes').focus({ preventScroll: true });
    // the square it would go to, marked in #bfx until the answer
    const fx = $('#bfx'); let m = fx.querySelector('.baskto'); if (!m) { m = document.createElement('div'); m.className = 'baskto'; fx.appendChild(m); }
    const a = tokBox({ x, y, sz: t.sz }); m.hidden = false; m.classList.toggle('over', kind === 'over'); m.classList.toggle('round', gType() !== 's');
    m.style.transform = 'translate(' + a.x + 'px,' + a.y + 'px)'; m.style.width = m.style.height = a.w + 'px';
  }
  function closeAsk(go) {
    const a = st.ask; st.ask = null;
    const box = $('#bask'); if (box) box.hidden = true;
    const m = document.querySelector('#bfx .baskto'); if (m) m.hidden = true;
    if (a && go && st.live) a.yes();
    else drawTokens();   // a dragged token goes back where it was
  }
  // a tap on the map in a fight: the active token goes to that square (anyone at the table, decision 3), but only
  // inside its drawn reach (walk or Dash): a tap further off is someone closing a pop or stopping a pan, never a move.
  // Past the reach takes a drag, which asks "Move anyway?".
  function reachTap(e) {
    if (!turnsOn() || !st.live || st.mode || downBusy) return false;
    const t = st.board && (st.board.tokens || []).find(x => x.id === activeChar()), r = reachOf(t);
    if (!t || !r || !mayMove(t)) return false;
    const w = toWorld(e.clientX, e.clientY);
    let to;
    if (gType() === 's') { to = { x: Math.floor((w.x - G().ox) / G().sq), y: Math.floor((w.y - G().oy) / G().sq) };
      // a big token: the tapped square becomes its top-left corner's nearest place that still covers it
      if (t.sz > 1) { to.x = Math.min(to.x, Math.max(to.x - t.sz + 1, t.x)); to.y = Math.min(to.y, Math.max(to.y - t.sz + 1, t.y)); } }
    else to = snap(w.x - t.sz * G().sq / 2, w.y - t.sz * G().sq / 2, t.sz);   // hex or none (#480): its middle where the finger is
    if ((to.x === t.x && to.y === t.y) || gDist(t, to) > r.walk + r.dash + 1e-9) return false;
    slideTokens([t.id]); tryMove(t, to.x, to.y, { x: t.x, y: t.y });
    return true;
  }

  // ── Multi-select (#347): pick several tokens (Shift and a click or a box with a mouse; a long press, then taps, or
  // the bar's Box with a finger) and drag one: they all move by the same squares, one history entry, one Undo. Only
  // tokens this board may move (mayMove; in a fight a player moves only the active token, so groups are the DM's then).
  const maySelect = t => !!t && st.live && !t.fog && !!mayMove(t) && (st.isDm || !turnsOn());   // a player's turn moves one token
  const tinyOff = id => { const t = st.board && st.board.tokens.find(x => x.id === id); return t ? tokOff(t) : 0; };   // (Tiny's and the growth's, #865)
  function selPrune(list) {
    if (!st.sel.size) return;
    for (const id of [...st.sel]) if (!maySelect(list.find(t => t.id === id))) st.sel.delete(id);
    if (!st.sel.size) st.selBox = false;
    selBar();
  }
  function selBar() {
    let bar = $('#bsel');
    if (!bar) { const nav = $('#bbar'); if (!nav) return; bar = document.createElement('div'); bar.id = 'bsel'; bar.className = 'bsel card'; bar.setAttribute('role', 'status'); bar.hidden = true; nav.parentNode.insertBefore(bar, nav); }
    const n = st.sel.size;
    if (!n && !st.selBox) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = '<span class="bseln">' + (n ? '{{board.tokens.picked n=' + n + '}}' : '{{board.tokens.boxHint}}') + '</span>'
      + '<button type="button" class="btn small" data-act="selbox" aria-pressed="' + st.selBox + '">{{board.tokens.box}}</button>'
      + '<button type="button" class="btn small" data-act="selclear">{{board.tokens.clear}}</button>';
  }
  function selToggle(id) {
    const t = st.board && st.board.tokens.find(x => x.id === id);
    if (st.sel.has(id)) st.sel.delete(id); else if (maySelect(t)) st.sel.add(id); else { toast(st.live ? '{{plain:board.tokens.cantPick}}' : '{{plain:board.msg.offline}}', 'bad'); return; }
    if (st.pop) closePop();
    drawTokens(); selBar();
  }
  function selClear() { if (!st.sel.size && !st.selBox) return; st.sel.clear(); st.selBox = false; drawTokens(); selBar(); }
  // the box (screen space, over the stage); every token it touches is picked
  function boxShow(a, b) {
    let r = $('#bselbox'); if (!r) { r = document.createElement('div'); r.id = 'bselbox'; r.className = 'bselbox'; r.setAttribute('aria-hidden', 'true'); stage().appendChild(r); }
    if (!a) { r.hidden = true; return; }
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), sr = stage().getBoundingClientRect();
    r.hidden = false; r.style.transform = 'translate(' + (x - sr.left) + 'px,' + (y - sr.top) + 'px)'; r.style.width = Math.abs(a.x - b.x) + 'px'; r.style.height = Math.abs(a.y - b.y) + 'px';
  }
  function boxPick(a, b) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    let n = 0;
    for (const t of (st.board && st.board.tokens) || []) {
      const el = document.querySelector('.btok[data-id="' + t.id + '"]'); if (!el || !maySelect(t)) continue;
      const r = el.getBoundingClientRect();
      if (r.right >= x0 && r.left <= x1 && r.bottom >= y0 && r.top <= y1) { st.sel.add(t.id); n++; }
    }
    st.selBox = false; if (st.pop) closePop(); drawTokens(); selBar();
    return n;
  }
  async function sendMany(list) {
    const back = list.map(m => { const t = st.board.tokens.find(o => o.id === m.id); return { t, x: t.x, y: t.y }; });
    const by = {}; for (const b of back) { b.t.x = list.find(m => m.id === b.t.id).x; b.t.y = list.find(m => m.id === b.t.id).y; by[b.t.id] = st.me; }
    cause = { remote: false, step: '', back: false, slide: false, by }; drawTokens();
    try { const r = await api('/api/board/move', { table: TID, many: list, v: st.board.v }); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged }); }
    catch (e) {
      toast(errText(e), 'bad');
      for (const b of back) { b.t.x = b.x; b.t.y = b.y; }
      readBoard().catch(() => {}); slideTokens(back.map(b => b.t.id));
      cause = { remote: false, step: '', back: true, slide: true, by }; drawTokens();
    }
  }
  async function sendMove(t, x, y, back, extra) {
    const tok = st.board.tokens.find(o => o.id === t.id); if (!tok) return;
    tok.x = x; tok.y = y; cause = { remote: false, step: '', back: false, slide: false, by: { [t.id]: st.me } }; drawTokens();
    if (myToken() && myToken().id === t.id) followMe(false);
    try { const r = await api('/api/board/move', Object.assign({ table: TID, id: t.id, x, y, v: st.board.v }, extra || {})); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged });
      // past the speed: this board says so too (the others hear it from the live record's history)
      if (extra && extra.over) { const r2 = reachOf(tok); toast('{{plain:board.turn.wentOver who=' + info(tok).name + ' n=' + (r2 ? Math.max(0, r2.used - 2 * r2.sp) : 0) + '}}'); } }
    catch (e) {
      toast(errText(e), 'bad');
      if (back) { tok.x = back.x; tok.y = back.y; }
      readBoard().catch(() => {}); slideTokens([t.id]);
      cause = { remote: false, step: '', back: true, slide: true, by: { [t.id]: st.me } }; drawTokens();
    }
  }
  let pendingStep = '';   // this page's Undo or Redo on its way (see takeBoard)
  async function step(dir) {
    if (!mayHistory()) return;
    if (dir === 'undo' && removing) await removing;
    if (dir === 'undo' && putBack) { const p = putBack; putBack = null; paintBar(); await p.run(); return; }   // Remove's way back first (#538 job 2)
    if (!turnHistory()) { toast('{{plain:server.board.turnUndo}}', 'bad'); return; }   // (Ctrl+Z: the buttons are greyed out)
    try {
      pendingStep = dir;
      const r = await api('/api/board/' + dir, { table: TID }).finally(() => { pendingStep = ''; });
      takeBoard(r.board, { quiet: true, own: true, step: dir, fogged: r.fogged });
      if (r.done) toast(stepText(dir, r.done)); else toast(dir === 'undo' ? '{{plain:board.undo.nothing}}' : '{{plain:board.undo.nothingRedo}}');
    } catch (e) { toast(errText(e), 'bad'); }
  }
  async function layout(body, quiet) {
    try { const r = await api('/api/board/layout', Object.assign({ table: TID }, body)); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged });
      if (r.maps) { const by = Object.fromEntries(r.maps.map(m => [m.id, m])); st.maps = st.maps.filter(m => by[m.id]).map(m => Object.assign(m, by[m.id])); drawAll(); if (st.panel) paintPanel(); }
      return true; }
    catch (e) { if (!quiet) toast(errText(e), 'bad'); readBoard().catch(() => {}); if (noSuchMap(e)) readMaps(); return false; }
  }

  // ── Pointer: pan, pinch, wheel, token drags (one finger drives a drag; DESIGN.md §5) ─────────────────────
  const ptrs = new Map();
  let pan = null, pinch = null, fling = 0;
  // the marks tools (#343, web/board-draw.js): while one is picked it gets one finger or the mouse (down, move, up,
  // cancel), a second finger still pinches; with no tool, a finger held still on the empty map pings (hold)
  let tool = null, toolPid = null;
  let sticker = {};   // {down, stop}: the Stickers panel's own press (web/board-scenes.js onDown; #1230)
  // #860 (the #857 audit: drawing walls on Pip's turn moved Pip): what was open when this press began. A build or mark
  // tool, a panel, the rail's flyout or the menu: a tap on the map is then for that, or closes it, never reachTap's move.
  // On window, so it runs before web/board-bar.js closes its flyout and the menu (on document).
  let downBusy = false;
  addEventListener('pointerdown', () => { downBusy = !!(st.mode || st.panel || (window.BoardRail && window.BoardRail.busy()) || (window.BoardMenu && window.BoardMenu.isOpen())); }, true);
  const HOLD_MS = 500;
  const stage = () => $('#bstage');
  // pointer capture keeps a drag on its element when the finger leaves it; it throws when the pointer is already gone
  // (a touch the browser cancelled in between), which mustn't stop the gesture (#394)
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (_) { /* not essential */ } };
  // a second finger takes over (pinch) mid-gesture: whatever the first one showed goes back (#394: the box, a lifted
  // cover and a token's new size stayed on screen)
  function panAbort() {
    const p = pan; pan = null; if (!p) return;
    clearTimeout(p.hold);
    if (p.kind === 'box') boxShow(null);
    if (p.kind === 'cover' || p.kind === 'coverSize') { const el = document.querySelector('.bcover[data-id="' + p.id + '"]'); if (el) el.classList.remove('lift'); drawCovers(); }
    if (p.kind === 'size') drawTokens();
  }
  function cancelDrag() {
    const d = st.dragging; st.dragging = null; if (!d) return;
    clearTimeout(d.hold);
    const el = document.querySelector('.btok[data-id="' + d.id + '"]'); if (el) el.classList.remove('lift');
    if (d.group) for (const g of d.group) { const e2 = document.querySelector('.btok[data-id="' + g.id + '"]'); if (e2) e2.classList.remove('lift'); }
    drawTokens();
  }
  let fogSpace = false;   // Space held: the DM's mouse drags the map in the Fog panel
  function onDown(e) {
    const fogPan = (st.mode === 'fog' || st.room) && e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || fogSpace);
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse' && !fogPan) return;
    cancelAnimationFrame(fling); if (e.pointerType === 'touch') touchAt = performance.now();
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 });
    const tokEl = e.target.closest('.btok'), mapEl = e.target.closest('.bmap');
    if (ptrs.size === 2) {   // a second finger: pinch; a drag in progress goes back
      if (st.dragging) cancelDrag();
      if (sticker.stop) sticker.stop();
      if (pan && pan.kind === 'fog') fogEnd(pan, false);   // so does a fog stroke: two fingers move the map
      if (toolPid !== null) { toolPid = null; if (tool && tool.cancel) tool.cancel(); }
      panAbort();
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: st.view.z, w: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      pan = null; loupeOff(); return;
    }
    if (ptrs.size > 2) return;
    if (st.mode === 'corners') { if (e.pointerType !== 'touch') { cornerTap(e); return; }   // a finger: the loupe while pressed, the corner on release (#939 G1)
      pan = { kind: 'corner', pid: e.pointerId }; capture(stage(), e.pointerId); loupe(e.clientX, e.clientY); return; }
    // the Fog panel (#338): one finger or the left button paints, on tokens too
    if (st.mode === 'fog' && st.isDm && st.live && !fogPan && visibleMaps().length) { fogBegin(e); capture(stage(), e.pointerId); return; }
    // "Reveal here" / "Hide again" (#866): this drag draws its one rectangle (on a token too: nothing moves)
    if (st.room && st.isDm && st.live && !fogPan && visibleMaps().length) {
      const tool = st.fogTool; st.fogTool = Object.assign({}, tool, { rect: true, add: !!st.room.add }); fogBegin(e); st.fogTool = tool;
      pan.room = { add: st.room.add, tool, map: st.room.map }; clearTimeout(st.room.tm); capture(stage(), e.pointerId); return; }
    // a hero waiting for its place (#1187): a tap puts it there, on a token or a cover too; a drag moves the map
    if (st.put && !st.put.el.isConnected) putStop();   // its hint was pushed out by newer toasts
    if (st.put && !/^(grid|maps)$/.test(st.mode)) { pan = { kind: 'view', put: true, sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y, moved: false }; capture(stage(), e.pointerId); return; }
    if (fogPan) { pan = { kind: 'view', sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y, moved: false }; capture(stage(), e.pointerId); return; }
    if (tool && tool.active && tool.active() && !/^(grid|maps|fog)$/.test(st.mode) && tool.down(e, tokEl ? tokEl.dataset.id : '')) {
      toolPid = e.pointerId; capture(stage(), e.pointerId); return; }
    if (tokEl && st.board && e.target.closest('.bsz')) {   // the size handle (#347): drag out or in, a square at a time
      const t = st.board.tokens.find(x => x.id === tokEl.dataset.id); if (!t || !maySize(t, info(t))) return;
      pan = { kind: 'size', id: t.id, sx: e.clientX, sy: e.clientY, sz: t.sz, to: t.sz, moved: false }; capture(stage(), e.pointerId); return;
    }
    if (tokEl && st.board) {
      const t = st.board.tokens.find(x => x.id === tokEl.dataset.id); if (!t) return;
      if (e.shiftKey && e.pointerType === 'mouse') { selToggle(t.id); return; }   // #347: Shift and a click picks or unpicks it
      const p = sqToWorld(t.x, t.y);
      st.dragging = { id: t.id, sx: e.clientX, sy: e.clientY, wx: p.x, wy: p.y, from: { x: t.x, y: t.y }, moved: false, may: mayMove(t), pid: e.pointerId };
      // dragging a picked token moves every picked one (#347): their starting places, in world space
      if (st.sel.size > 1 && st.sel.has(t.id) && st.dragging.may) st.dragging.group = [...st.sel].map(id => st.board.tokens.find(x => x.id === id)).filter(maySelect)
        .map(x => { const q = sqToWorld(x.x, x.y), o = tokOff(x); return { id: x.id, wx: q.x + o, wy: q.y + o, x: x.x, y: x.y }; });
      // the mouse held still on a token picks it (#347), then clicks pick more; a finger held still opens the menu, Pick
      // first (#538 job 2: the long press is the menu now)
      const mine = st.dragging, pid = e.pointerId, touch = e.pointerType === 'touch';
      mine.hold = setTimeout(() => { if (st.dragging !== mine || mine.moved) return; mine.held = true;
        if (touch) { const q = ptrs.get(pid); cancelDrag(); if (q) menuAt(q.x, q.y, tokEl, true); return; }
        const was = st.sel.has(t.id); selToggle(t.id); mine.picked = st.sel.has(t.id) !== was; if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* no vibration: fine */ } } }, touch ? HOLD_MS : 450);
      capture(tokEl, e.pointerId); return;
    }
    const sk = sticker.down && st.live && !st.selBox ? sticker.down(e) : null; if (sk === true) return;
    if (!st.mode && st.live && (st.selBox || (e.shiftKey && e.pointerType === 'mouse'))) {   // #347: the box
      pan = { kind: 'box', sx: e.clientX, sy: e.clientY, moved: false }; capture(stage(), e.pointerId); return;
    }
    // a cover (#291): the DM's handles resize it; a mouse drags it at once, a finger after a short hold (or at once
    // when the DM has it selected), so a finger on a big cover still pans the map
    const cvEl = e.target.closest('.bcover'), hEl = e.target.closest('.bch');
    const cv = cvEl && st.board && !st.mode.match(/^(grid|corners|maps)$/) ? (st.board.covers || []).find(c => c.id === cvEl.dataset.id) : null;
    if (cv && hEl && st.isDm && st.live && st.panel === 'cover') {
      pan = { kind: 'coverSize', id: cv.id, h: hEl.dataset.h, sx: e.clientX, sy: e.clientY, c: Object.assign({}, cv), moved: false };
      capture(stage(), e.pointerId); return;
    }
    if (cv && coverDrag() && (e.pointerType !== 'touch' || (coverBoss() && st.coverSel === cv.id))) {
      pan = { kind: 'cover', id: cv.id, sx: e.clientX, sy: e.clientY, c: Object.assign({}, cv), moved: false };
      capture(stage(), e.pointerId); return;
    }
    if (st.mode === 'maps' && st.lineup && e.target.closest('.bmhandle')) {   // Line up's size handle (#690)
      const m = st.maps.find(x => x.id === st.lineup); if (!m) return;
      pan = { kind: 'mapSize', id: m.id, sx: e.clientX, sy: e.clientY, s0: m.scale, touch: e.pointerType === 'touch' }; capture(stage(), e.pointerId);
      if (pan.touch) loupeCorner(m, e); return;
    }
    if (st.mode === 'maps' && mapEl) {
      const m = st.maps.find(x => x.id === mapEl.dataset.id); if (!m) return;
      st.mapSel = m.id; paintPanel(); drawMaps();
      pan = { kind: 'map', id: m.id, sx: e.clientX, sy: e.clientY, mx: m.x, my: m.y }; capture(stage(), e.pointerId); return;
    }
    if (st.mode === 'grid') { const g = G(); pan = { kind: 'grid', sx: e.clientX, sy: e.clientY, ox: g.ox, oy: g.oy }; capture(stage(), e.pointerId); return; }
    pan = { kind: 'view', sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y, moved: false, cover: cv ? cv.id : '',
      tap: sk, lock: coverBoss() && !st.panel && !sk && !!(cv || stickerAt(e.clientX, e.clientY)) };   // a drag on the locked map layer: the hint once (#538 job 3)
    if ((!cv || !coverDrag()) && tool && tool.hold && !/^(grid|fog)$/.test(st.mode)) {   // a finger (or the mouse) held still on the map: a ping (#343)
      const mine = pan, pid = e.pointerId, dmTouch = e.pointerType === 'touch' && st.isDm, at = e.target;   // the DM's finger: the menu, Ping here first (#538 job 2)
      mine.hold = setTimeout(() => { const q = ptrs.get(pid); if (pan !== mine || mine.moved || !q || ptrs.size !== 1) return;
        mine.held = true; if (dmTouch && menuAt(q.x, q.y, at, true)) return; tool.hold(q.x, q.y); }, HOLD_MS);
    }
    if (cv && coverDrag()) {   // a finger held still on a cover for 300 ms picks it up
      const mine = pan, pid = e.pointerId;
      mine.hold = setTimeout(() => { const q = ptrs.get(pid);
        if (pan !== mine || mine.moved || !q || ptrs.size !== 1) return;
        const lifted = pan = { kind: 'cover', id: cv.id, sx: q.x, sy: q.y, c: Object.assign({}, cv), moved: false, held: true };
        const el = document.querySelector('.bcover[data-id="' + cv.id + '"]'); if (el) el.classList.add('lift');
        // still held at 500 ms: its menu (#538 job 2) instead of a move
        if (e.pointerType === 'touch' && coverBoss()) lifted.hold = setTimeout(() => { if (pan !== lifted || lifted.moved) return; panAbort(); menuAt(q.x, q.y, cvEl, true); }, HOLD_MS - 300);
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* no vibration: fine */ } } }, 300);
    }
    capture(stage(), e.pointerId);
  }
  function onMove(e) {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const now = performance.now(), dt = Math.max(1, now - p.t);
    p.vx = (e.clientX - p.x) / dt; p.vy = (e.clientY - p.y) / dt; p.x = e.clientX; p.y = e.clientY; p.t = now;
    if (toolPid === e.pointerId) { tool.move(e); return; }
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      placeAt(mx, my, pinch.w.x, pinch.w.y, clampZ(pinch.z * d / pinch.d));
      if (st.follow) setFollow(false); applyView(); drawGrid(true); return;
    }
    const d = st.dragging;
    if (d && d.pid === e.pointerId) {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 6) return;
      if (!d.may) return;   // not allowed to move it: a drag does nothing (a tap still opens the pop)
      if (!d.moved) { d.moved = true; clearTimeout(d.hold); if (d.picked) selToggle(d.id);   // a hold that turns into a drag is a drag: its pick goes back, or the next tap would only unpick (#1223)
        d.els = (d.group || [{ id: d.id, wx: d.wx + (tinyOff(d.id)), wy: d.wy + (tinyOff(d.id)) }]).map(g => ({ g, el: document.querySelector('.btok[data-id="' + g.id + '"]') })).filter(x => x.el);
        for (const x of d.els) x.el.classList.add('lift'); }
      const { x: ox, y: oy } = wd(dx, dy);
      for (const x of d.els) x.el.style.transform = 'translate(' + (x.g.wx + ox) + 'px,' + (x.g.wy + oy) + 'px)';
      return;
    }
    if (!pan) return;
    if (pan.kind === 'fog') { fogDrag(e); return; }
    const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
    if (pan.kind === 'box') { if (!pan.moved && Math.hypot(dx, dy) < 4) return; pan.moved = true; boxShow({ x: pan.sx, y: pan.sy }, { x: e.clientX, y: e.clientY }); return; }
    if (pan.kind === 'size') {   // #347: the token grows or shrinks under the finger, a square at a time
      const o = wd(dx, dy), n = Math.max(1, Math.min(4, Math.round(pan.sz + Math.max(o.x, o.y) / G().sq)));
      pan.moved = pan.moved || Math.hypot(dx, dy) > 4;
      // drawn as it will land: paintToken keeps the growth and its offset (#865: zoomed out, it drew at plain size)
      if (n !== pan.to) { pan.to = n; const el = document.querySelector('.btok[data-id="' + pan.id + '"]'), t = st.board.tokens.find(x => x.id === pan.id); if (el && t) paintToken(el, Object.assign({}, t, { sz: n })); }
      return;
    }
    if (pan.kind === 'cover' || pan.kind === 'coverSize') {
      if (!pan.moved && Math.hypot(dx, dy) < 4) return;
      if (!pan.moved) { pan.moved = true; const el0 = document.querySelector('.bcover[data-id="' + pan.id + '"]'); if (el0) el0.classList.add('lift'); }
      pan.to = coverDragTo(pan.c, pan.kind, pan.h, dx, dy);
      const el = document.querySelector('.bcover[data-id="' + pan.id + '"]'); if (el) paintCover(el, pan.c, pan.to);
      return;
    }
    if (pan.kind === 'view') { if (!pan.moved && Math.hypot(dx, dy) > 3) { pan.moved = true; clearTimeout(pan.hold); if (st.follow) setFollow(false); if (pan.lock) lockHint(); } st.view.x = pan.vx + dx; st.view.y = pan.vy + dy; applyView(); }
    else if (pan.kind === 'map') { const m = st.maps.find(x => x.id === pan.id), o = wd(dx, dy); if (m) { m.x = Math.round(pan.mx + o.x); m.y = Math.round(pan.my + o.y); drawMaps(); drawGrid(); } }
    else if (pan.kind === 'mapSize') { const m = st.maps.find(x => x.id === pan.id), o = wd(dx, dy);   // the corner follows the finger along the wider side
      if (m) { const by = m.w >= m.h ? (m.w * pan.s0 + o.x) / m.w : (m.h * pan.s0 + o.y) / m.h; m.scale = Math.round(Math.min(20, Math.max(0.05, by)) * 10000) / 10000; drawMaps(); drawGrid();
        if (pan.touch) loupeCorner(m, e); } }
    else if (pan.kind === 'corner') loupe(e.clientX, e.clientY);
    else if (pan.kind === 'grid') {
      const g = st.gridDraft, sq = g.sq, md = (v) => ((Math.round(v) % sq) + sq) % sq;
      const o = wd(dx, dy); g.ox = md(pan.ox + o.x); g.oy = md(pan.oy + o.y); drawGrid(); drawTokens(); paintPanel();
    }
  }
  function onUp(e) {
    const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
    if (toolPid === e.pointerId) { toolPid = null; if (e.type === 'pointerup') tool.up(e); else if (tool.cancel) tool.cancel(); return; }
    if (pinch) { if (ptrs.size < 2) pinch = null; if (ptrs.size === 1) { const [q] = [...ptrs.values()]; pan = { kind: 'view', sx: q.x, sy: q.y, vx: st.view.x, vy: st.view.y, moved: true }; } return; }
    const d = st.dragging;
    if (d && d.pid === e.pointerId) {
      st.dragging = null; clearTimeout(d.hold);
      for (const x of d.els || []) x.el.classList.remove('lift');
      const t = st.board && st.board.tokens.find(x => x.id === d.id);
      if (!t) return;
      if (!d.moved) { if (e.type !== 'pointerup' || d.held) return;
        if (st.sel.size) { selToggle(t.id); return; }   // picking (#347): a tap picks or unpicks instead of opening the menu
        openPop(t.id); return; }
      if (e.type !== 'pointerup') { drawTokens(); return; }
      const o = wd(e.clientX - d.sx, e.clientY - d.sy), to = snap(d.wx + o.x, d.wy + o.y, t.sz);
      if (to.x === t.x && to.y === t.y) { drawTokens(); return; }
      if (d.group && d.group.length > 1) {   // #347: every picked token by the same squares, one request, one Undo
        const mx = to.x - t.x, my = to.y - t.y;
        // off squares (#480) each lands on its own hex (or stays where it is moved to with no grid)
        const at = g => { if (gType() === 's') return { x: g.x + mx, y: g.y + my }; const k = st.board.tokens.find(x => x.id === g.id) || { sz: 1 };
          return GR.place({ x: g.x + mx + (k.sz || 1) / 2, y: g.y + my + (k.sz || 1) / 2 }, k.sz || 1, G()); };
        sendMany(d.group.map(g => Object.assign({ id: g.id }, at(g)))); return;
      }
      tryMove(t, to.x, to.y, d.from); return;
    }
    if (!pan) return;
    const was = pan; pan = null; clearTimeout(was.hold); loupeOff();
    if (was.put && !was.moved) { if (e.type === 'pointerup' && st.put) { const { run } = st.put; putStop(); run(e.clientX, e.clientY); } return; }
    if (was.kind === 'corner') { if (e.type === 'pointerup') cornerTap(e); return; }
    if (was.kind === 'fog') { fogEnd(was, e.type === 'pointerup'); return; }
    if (was.kind === 'box') { boxShow(null); if (was.moved && e.type === 'pointerup') { if (!boxPick({ x: was.sx, y: was.sy }, { x: e.clientX, y: e.clientY })) toast('{{plain:board.tokens.boxNone}}'); } else if (!was.moved) selClear(); return; }
    if (was.kind === 'size') { const t = st.board && st.board.tokens.find(x => x.id === was.id);
      if (t && e.type === 'pointerup' && was.to !== t.sz) sendSize(t, was.to, false); else drawTokens(); return; }
    if (was.kind === 'cover' || was.kind === 'coverSize') {
      const el = document.querySelector('.bcover[data-id="' + was.id + '"]'); if (el) el.classList.remove('lift');
      const t = was.to, c = (st.board.covers || []).find(x => x.id === was.id);
      if (!was.moved || e.type !== 'pointerup' || !t || !c) { if (!was.moved && e.type === 'pointerup' && coverBoss() && !was.held) selectCover(was.id); drawCovers(); return; }
      if (t.x === c.x && t.y === c.y && t.w === c.w && t.h === c.h) { drawCovers(); return; }
      Object.assign(c, t); drawCovers();   // where it was dropped, until the server answers
      coverSend(was.kind === 'cover' ? { op: 'move', id: c.id, x: t.x, y: t.y } : { op: 'edit', id: c.id, x: t.x, y: t.y, w: t.w, h: t.h });
      return;
    }
    if (was.kind === 'map') { const m = st.maps.find(x => x.id === was.id); if (m && (m.x !== was.mx || m.y !== was.my)) layout({ maps: [{ id: m.id, x: m.x, y: m.y }] }); return; }
    if (was.kind === 'mapSize') { const m = st.maps.find(x => x.id === was.id); if (m && m.scale !== was.s0) layout({ maps: [{ id: m.id, scale: m.scale }] }).then(() => paintPanel()); return; }
    if (was.kind === 'grid') { paintPanel(); return; }   // the Grid panel's Save sends it
    if (was.held && was.kind === 'view') return;   // the hold pinged (#343): not a tap too
    if (was.tap && !was.moved) { if (e.type === 'pointerup') was.tap(); return; }
    if (!was.moved && e.type === 'pointerup') { if (st.ask) { closeAsk(false); return; } if (st.sel.size) { selClear(); return; } if (!st.pop && reachTap(e)) return; closePop();
      if (coverBoss() && was.cover) selectCover(was.cover); else if (st.coverSel) { st.coverSel = ''; drawCovers(); paintPanel(); }
      return; }
    // a flick keeps its speed and slows down (DESIGN.md §5)
    if (p && e.type === 'pointerup' && performance.now() - p.t < 60 && Math.hypot(p.vx, p.vy) > 0.11 && !REDUCE.matches) {
      let vx = p.vx * 16, vy = p.vy * 16;
      const go = () => { vx *= 0.92; vy *= 0.92; st.view.x += vx; st.view.y += vy; applyView(); if (Math.hypot(vx, vy) > 0.5) fling = requestAnimationFrame(go); };
      fling = requestAnimationFrame(go);
    }
  }
  // ── The right-click and long-press menu (#538 job 2; spec: project doc claude/map-mode-rework-spec.md) ─────────
  // A right-click (mouse) or a long press (touch, 500 ms; see onDown) on the board opens window.BoardMenu
  // (web/board-bar.js) with what can be done with the thing under the pointer, topmost first: a token, a cover, what
  // the board's parts add (BOARD.menu.add: a sticker, a wall or door, a drawing), a map, else the empty map (the DM's
  // Ping here). The browser's own menu is blocked on the map only (#bworld), never on panels or text fields.
  // Remove's Undo: a token's removal isn't in the server's shared history (nor a sticker's), so the board keeps the last
  // one removed here and the next Undo (↶ or Ctrl+Z) puts it back first, until this person changes something else.
  const menuParts = [];
  let putBack = null;   // {what, run}: the last removal's way back
  let removing = null;   // a removal still waiting for the server: Ctrl+Z waits for it, since the live update can hide the token first
  let undoEl = null;   // the toast whose Undo takes back the last placing (#1026) or removal: it goes with the next change here
  function gone(what, run) { if (undoEl) undoEl.remove(); undoEl = undoToast('{{plain:board.menu.removed what=' + what + '}}', run); }
  function removed(what, run) { const mine = putBack = { what, run }; gone(what, () => { if (putBack === mine) step('undo'); }); paintBar(); }
  // a map's name (#1039): a library map's or a ground's own, stored with it (board_maps.name; text, never markup: esc() it in
  // HTML); an upload's is "Map 2", its place in the list. The second of the same name says so: "Village tavern (2)"
  const mapName = m => { const l = st.maps.slice().sort((a, b) => a.order - b.order), n = m.name ? l.filter(x => x.name === m.name).indexOf(m) + 1 : 0;
    return !m.name ? '{{plain:board.maps.mapN n=' + (l.indexOf(m) + 1) + '}}' : n > 1 ? '{{plain:board.maps.sameName name=' + m.name + ' n=' + n + '}}' : m.name; };
  async function removeTokens(list) {
    const copies = list.map(t => Object.assign({}, t)), what = list.length === 1 ? info(list[0]).name : String(list.length);
    closePop(); for (const t of list) st.sel.delete(t.id); selBar();
    const run = layout({ remove: list.map(t => t.id) }).then(ok => { if (ok) removed(what, () => { const back = copies.filter(t => !st.board.tokens.some(x => x.id === t.id));   // one that somebody placed again meanwhile stays where they put it
      return back.length ? layout({ place: back }).then(ok => ok && toast('{{plain:board.menu.putBack what=' + what + '}}')) : null; }); });
    removing = run; await run; if (removing === run) removing = null;
  }
  // 🚩 Report (#934, Menno 17 Dec: "reuse 🐞 Feedback"): someone else's uploaded picture under the pointer (a token's
  // portrait or enemy picture, an NPC card's picture, an own sticker, a map) gets Report, which opens the feedback dialog
  // as a report (web/feedback.js); the server works out the file and its owner from the ref. Never on a board link
  // (tablet, screen, spectator). Maps, stickers, cards and enemy pictures are the DM's: no Report for the DM or co-DM
  // (theirs to remove, and `by` isn't readable here). Topmost first: token, card, sticker, map.
  const mayReport = () => !!window.openFeedback && !TABLET && !isTablet() && !SPEC();
  const reportItem = (ref, label) => [{ t: '{{plain:board.menu.report}}', run: () => window.openFeedback('report', { ref, label }) }];
  function tokenReport(t, i) {
    if (!mayReport() || i.mine) return [];
    if (t.k === 'f') { const f = (st.board.foes || []).find(x => x.id === t.id); return !st.isDm && f && f.pv ? reportItem('foe:' + TID + '/' + t.id, i.name) : []; }
    const ch = st.chars[t.id], seat = ((st.board && st.board.party) || []).find(x => x && x.id === t.id);
    return t.k === 'c' && ((ch && ch.rec && ch.rec.portrait) || (seat && seat.pic)) ? reportItem('portrait:' + t.id, i.name) : [];
  }
  function mapReport(el, w) {
    if (!mayReport() || st.isDm) return [];
    const card = el && el.closest && el.closest('.bcard.npc');   // an NPC card showing its uploaded picture (web/board-cards.js)
    if (card) return card.querySelector('.bcpic img[src*="/api/board/card/"]') ? reportItem('card:' + card.dataset.id, (card.querySelector('.bct') || card).textContent) : [];
    const g = G(), x = (w.x - g.ox) / g.sq, y = (w.y - g.oy) / g.sq;
    const k = ((st.board && st.board.stickers) || []).filter(s => typeof s.s === 'string' && s.s.slice(0, 2) === 'u:' && x >= s.x && y >= s.y && x <= s.x + s.w && y <= s.y + s.w).pop();
    if (k) return reportItem('sticker:' + TID + '/' + k.s.slice(2), '{{plain:board.menu.reportSticker}}');
    const m = visibleMaps().slice().sort((a, b) => b.order - a.order).find(a => w.x >= a.x && w.y >= a.y && w.x <= a.x + a.w * a.scale && w.y <= a.y + a.h * a.scale);
    return m ? reportItem('map:' + m.id, mapName(m)) : [];
  }
  function tokenMenu(t) {
    const i = info(t), items = [];
    if (maySelect(t) && !st.sel.has(t.id)) items.push({ t: '{{plain:board.menu.pick}}', run: () => selToggle(t.id) });
    items.push({ t: '{{plain:board.menu.details}}', run: () => openPop(t.id) });
    if (!st.live) return { title: i.name, items: items.concat(tokenReport(t, i)) };
    if (st.isDm && t.k === 'f') items.push({ t: '{{plain:board.menu.hide}}', run: () => fightChange(t.id, c => { c.vis = 'h'; }).then(ok => ok && toast('{{plain:board.pop.hidden name=' + String(i.name) + '}}')) });
    if (maySize(t, i)) {
      if (t.ti === true || t.sz < 4) items.push({ t: '{{plain:board.menu.bigger}}', run: () => sendSize(t, t.ti === true ? 1 : t.sz + 1, false) });
      if (t.sz > 1 || t.ti !== true) items.push({ t: '{{plain:board.menu.smaller}}', run: () => sendSize(t, Math.max(1, t.sz - 1), t.sz === 1) });
    }
    if (t.k === 's' && (i.mine || st.isDm)) items.push({ t: '{{plain:board.summon.dismiss}}', run: () => fxSend({ op: 'remove', id: t.fx }) });   // (in the server's Undo)
    else if (st.isDm && t.k !== 's') items.push({ t: t.k === 'c' ? '{{plain:board.menu.offBoard}}' : '{{plain:board.menu.removeFoe}}', run: () => removeTokens([t]) });
    return { title: i.name, items: items.concat(tokenReport(t, i)) };
  }
  function coverMenu(c) {
    const cw = '{{plain:board.menu.cover}}';
    return { title: cw, edit: () => { openTool('bcoverbtn'); selectCover(c.id); }, items: [
      { t: '{{plain:board.menu.colour}}', run: () => selectCover(c.id) },
      { t: '{{plain:board.menu.duplicate}}', run: () => coverSend({ op: 'place', cover: { sh: c.sh, x: c.x + 1, y: c.y + 1, w: c.w, h: c.h, col: c.col } }) },
      { t: '{{plain:board.menu.remove}}', run: () => removeCover(c.id) }] };
  }
  // the map's "Reveal here" while it has fogged cells, "Hide again" while it has fog and clear cells (#866)
  function roomItems(m) {
    const bits = fogBits(m); if (!bits || st.mode) return [];   // (not while a Build tool works the map)
    const fogged = bits.indexOf(1) >= 0, clear = bits.indexOf(0) >= 0;
    return (fogged ? [{ t: '{{plain:board.fog.revealHere}}', run: () => roomStart(false, m) }] : []).concat(clear ? [{ t: '{{plain:board.fog.hideAgain}}', run: () => roomStart(true, m) }] : []);
  }
  function mapItems(m) {
    const name = mapName(m);
    return (m.hidden ? [] : [{ t: '{{plain:board.menu.bringHere}}', run: () => bringHere(m) }]).concat([{ t: m.hidden ? '{{plain:board.menu.mapShow}}' : '{{plain:board.menu.mapHide}}', run: () => layout({ maps: [{ id: m.id, hidden: !m.hidden }] }) },
      { t: '{{plain:board.menu.mapScale}}', run: () => { openPanel('maps'); st.mapSel = m.id; paintPanel(); drawMaps(); } },
      { t: '{{plain:board.menu.editGrid}}', run: () => openPanel('grid') },
      // deleting a map takes its file: one more step, in the same menu (Undo can't bring it back)
      { t: '{{plain:board.menu.mapRemove}}', run: () => window.BoardMenu.open({ x: menuLast.x, y: menuLast.y, sheet: menuLast.sheet, title: '{{plain:board.menu.mapSure name=' + name + '}}',
        items: [{ t: '{{plain:board.menu.mapRemove}}', run: () => dropMap(m.id) }, { t: '{{plain:board.menu.keep}}' }] }) }]);
  }
  function menuFor(sx, sy, el) {
    const w = toWorld(sx, sy), g = G(), hit = { sx, sy, w, q: { x: (w.x - g.ox) / g.sq, y: (w.y - g.oy) / g.sq }, el };
    const tokEl = el && el.closest && el.closest('.btok'), t = tokEl && st.board.tokens.find(x => x.id === tokEl.dataset.id);
    if (t) return tokenMenu(t);
    const cvEl = el && el.closest && el.closest('.bcover'), cv = cvEl && (st.board.covers || []).find(c => c.id === cvEl.dataset.id);
    if (cv && coverBoss() && st.live) return withEdit(coverMenu(cv));
    const ping = st.isDm && st.live && tool && tool.hold ? [{ t: '{{plain:board.menu.ping}}', run: () => tool.hold(sx, sy) }] : [];
    const m = st.isDm && st.live && visibleMaps().slice().sort((a, b) => b.order - a.order).find(x => w.x >= x.x && w.y >= x.y && w.x <= x.x + x.w * x.scale && w.y <= x.y + x.h * x.scale);
    const also = [];   // a part's items for the map itself (web/board-cards.js: Add a note here), after the map's own
    for (const f of menuParts) { let r = null; try { r = f(hit); } catch (_) { /* one part's menu fails alone */ } if (r && r.also) also.push(...r.also); else if (r && r.items && r.items.length) { if (r.room) r.items.push(...ping, ...(m ? roomItems(m) : [])); return withEdit(r); } }   // room: a sticker can cover the whole room (#1230)
    if (m) { const r = withEdit({ title: mapName(m), items: mapItems(m), edit: () => { openTool('bmapsbtn'); st.mapSel = m.id; paintPanel(); drawMaps(); } }); r.items = ping.concat(roomItems(m), r.items, also); return r; }
    return { title: '{{plain:board.menu.theMap}}', items: ping.concat(st.isDm && st.live ? [{ t: '{{plain:board.menu.editGrid}}', run: () => openPanel('grid') }] : [], also, mapReport(el, w)) };
  }
  let menuLast = { x: 0, y: 0, sheet: false };
  // Edit map (#538 job 3; web/board-bar.js keeps it: a Build tool open): the menu on a build thing outside it starts
  // with Edit map, which opens that thing's tool with it picked (the part's own `edit`)
  const editing = () => !!(window.BoardEdit && window.BoardEdit.on());
  function withEdit(r) {
    if (r && typeof r.edit === 'function' && coverBoss() && st.live && !editing()) r.items.unshift({ t: '{{plain:board.edit.editMap}}', run: r.edit });
    return r;
  }
  function stickerAt(sx, sy) {
    const w = toWorld(sx, sy), g = G(), x = (w.x - g.ox) / g.sq, y = (w.y - g.oy) / g.sq;
    return ((st.board && st.board.stickers) || []).some(s => x >= s.x && y >= s.y && x <= s.x + s.w && y <= s.y + s.w);
  }
  function lockHint() {
    if (ls.get('dt-board-lockhint')) return;
    ls.set('dt-board-lockhint', 1); toast('{{plain:board.edit.locked}}');
  }
  // a Build tool's own button: clicked, so the one-panel-at-a-time rule closes the others (web/board-bar.js)
  const openTool = id => { const b = document.getElementById(id); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); };
  // → true when a menu opened (a long press then isn't a tap, a pick or a ping too)
  function menuAt(sx, sy, el, touch) {
    if (!window.BoardMenu || !st.board) return false;
    const m = menuFor(sx, sy, el); if (!m || !m.items.length) return false;
    menuLast = { x: sx, y: sy, sheet: !!touch };
    window.BoardMenu.open({ x: sx, y: sy, title: m.title, items: m.items, sheet: !!touch });
    if (touch && navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* no vibration: fine */ } }
    return true;
  }
  let touchAt = -1e9;   // Android fires its own contextmenu on a long press too: the board's timer has that one
  function onContext(e) {
    const s = stage(), w = $('#bworld'); if (!s || !(e.target === s || (w && w.contains(e.target)))) return;
    e.preventDefault();
    if (st.mode === 'fog' || st.room || performance.now() - touchAt < 1500) return;   // (the right button drags the map in Fog)
    menuAt(e.clientX, e.clientY, e.target, false);
  }

  function onWheel(e) {
    e.preventDefault(); cancelAnimationFrame(fling);
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    zoomAt(e.clientX, e.clientY, st.view.z * Math.exp(-e.deltaY * k * (e.ctrlKey ? 0.01 : 0.0015)));
    if (st.follow) setFollow(false); drawGrid(true);
  }

  // ── Keyboard (spec "Accessibility"): no animation on keys (DESIGN.md §3) ─────────────────────────────────
  function onKey(e) {
    const tag = (e.target && e.target.tagName) || '';
    if (e.key === ' ' && (st.mode === 'fog' || st.room) && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag)) { e.preventDefault(); fogSpace = true; return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) {
      if (e.target.id === 'bpname' && e.key === 'Enter') { e.preventDefault(); const t = st.pop && st.board.tokens.find(x => x.id === st.pop.id); if (t && st.live) saveName(t); return; }
      if (e.target.id === 'bpname' && e.key === 'Escape') { st.pop.naming = false; st.pop.nm = null; paintPop(); return; }
      if (e.key === 'Escape') { e.target.blur(); } return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); step(e.shiftKey ? 'redo' : 'undo'); return; }
    if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); step('redo'); return; }
    if (mod || e.altKey) return;
    if (e.key === 'Escape' && st.ask) { closeAsk(false); return; }
    if (e.key === 'Escape' && st.room) { roomStop(); return; }
    if (e.key === 'Escape' && st.put) { putStop(); return; }
    // Delete or Backspace (#538 job 2): the DM's picked enemies (else the one whose card is open), or the selected cover;
    // stickers, walls and lights have theirs in their own files
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.live && st.board) {
      const foes = (st.sel.size ? [...st.sel] : st.pop ? [st.pop.id] : []).map(id => st.board.tokens.find(t => t.id === id)).filter(t => t && t.k === 'f');
      if (st.isDm && foes.length) { e.preventDefault(); removeTokens(foes); return; }
      if (st.coverSel && coverBoss() && st.panel === 'cover') { e.preventDefault(); removeCover(st.coverSel); return; }
    }
    if (e.key === 'Escape' && (st.sel.size || st.selBox) && !st.pop) { selClear(); return; }   // #347
    if (e.key === 'Escape') { if (st.pop) { const id = st.pop.id; closePop(); const el = document.querySelector('.btok[data-id="' + id + '"]'); if (el) el.focus(); } else if (st.mode === 'corners') { st.mode = st.panel === 'maps' ? 'maps' : 'grid'; st.corners = []; paintPanel(); drawAll(); } else if (st.panel) closePanel(); return; }
    if (e.key === '+' || e.key === '=') { zoomAt(innerWidth / 2, innerHeight / 2, st.view.z * 1.25); drawGrid(); return; }
    if (e.key === '-' || e.key === '_') { zoomAt(innerWidth / 2, innerHeight / 2, st.view.z / 1.25); drawGrid(); return; }
    if (e.key === '0') { setFollow(false); fit(); drawGrid(); return; }
    // the DM's selected cover: arrows move it a square, Delete removes it (no animation on keys)
    const sc = coverBoss() && st.coverSel && st.board ? (st.board.covers || []).find(c => c.id === st.coverSel) : null;
    if (sc && !(e.target.closest && e.target.closest('.btok'))) {
      const K = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (K) { e.preventDefault(); Object.assign(sc, { x: sc.x + K[0], y: sc.y + K[1] }); drawCovers(); coverSend({ op: 'move', id: sc.id, x: sc.x, y: sc.y }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeCover(sc.id); return; }
    }
    const tokEl = e.target.closest && e.target.closest('.btok');
    if (!tokEl || !st.board) return;
    const t = st.board.tokens.find(x => x.id === tokEl.dataset.id); if (!t) return;
    const D0 = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const D = D0 && (q => [Math.round(q.x), Math.round(q.y)])(turn({ x: D0[0], y: D0[1] }, -(st.view.r || 0)));   // the screen's direction, on a turned map (#478)
    if (D) { e.preventDefault(); if (!mayMove(t)) { toast(st.board.locked && !st.isDm ? '{{plain:board.msg.locked}}' : !st.live ? '{{plain:board.msg.offline}}' : '{{plain:board.msg.notTheirTurn}}', 'bad'); return; }
      const kTo = gType() === 's' ? { x: t.x + D[0], y: t.y + D[1] } : GR.hex(G()) ? GR.step(t, D, G()) : GR.place({ x: t.x + t.sz / 2 + D[0], y: t.y + t.sz / 2 + D[1] }, t.sz, G());   // (#480: the hex that way)
      tryMove(t, kTo.x, kTo.y, { x: t.x, y: t.y }); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPop(t.id); }
  }

  // What players see of an enemy (#263; the rule: server/pb_hooks/board_utils.js foesSummary): h Hidden (its token
  // leaves the board), n Name only, b Bloodied/down (the default: no vis stored), p HP bar (tenths, never numbers).
  // The DM changes it here or on the DM screen's enemy row, any moment mid-session (Menno, 19 Nov).
  const VIS = ['h', 'n', 'b', 'p'];
  const visOf = c => c && VIS.includes(c.vis) ? c.vis : 'b';
  // the same as the DM picks it, as DM Tools does (#1034; web/dm-foes.js levelOf): d, Down only, is level b with its
  // Bloodied mark hidden (#347: this copy's hb, or the fight's switch for all of them, which takes Bloodied off the row)
  const levelOf = c => visOf(c) === 'b' && (c.hb || st.fight.hb) ? 'd' : visOf(c);
  const VIS_WORD = { h: '{{plain:home.dm.foes.visH}}', n: '{{plain:home.dm.foes.visN}}', d: '{{plain:home.dm.foes.hbCopy}}', b: '{{plain:home.dm.foes.visB}}', p: '{{plain:home.dm.foes.visP}}' };
  const visRow = (t, i, off) => t.k === 'f' && st.isDm && i.vis ? '<div class="bpvis" role="group" aria-label="{{attr:home.dm.foes.visTitle}}"><span class="small muted">{{home.dm.foes.visTitle}}</span><div class="bprow">'
    + ['h', 'n', 'd', 'b', 'p'].filter(v => v !== 'b' || !st.fight.hb).map(v => '<button type="button" class="chip' + (i.lvl === v ? ' on' : '') + '" data-act="vis" data-v="' + v + '" aria-pressed="' + (i.lvl === v) + '"' + (off ? ' disabled' : '') + '>' + (v === 'h' ? '<span aria-hidden="true">🙈</span> ' : '') + esc(VIS_WORD[v]) + '</button>').join('') + '</div></div>' : '';
  // ── The token pop (popover on a computer, bottom sheet on a phone) ───────────────────────────────────────
  // a phone's card lies over the lower half: the map slides (and zooms out a little when it must, #1180) until its token shows above it, clear of the tools, and back when the card
  // closes, unless the map was moved meanwhile (#1158)
  const underStrip = () => { const tb = $('#bturnbar'); return Math.max(64 + stageBar(), tb && !tb.hidden ? tb.getBoundingClientRect().bottom + 8 : 0); };   // below the top bar and the turn strip
  function popClear(id, was) {
    const p = $('#bpop'), el = document.querySelector('.btok[data-id="' + id + '"]'), v = st.view;
    st.pop.was = was && was.x1 === v.x && was.y1 === v.y && was.z === v.z ? was : null;
    if (!p || !el || st.zLock) return;
    if (p.classList.contains('side')) {   // held sideways: to the middle of the room between the tools and the card
      const rl = $('#bbar'), x0 = rl ? rl.getBoundingClientRect().right + 12 : 12, x1 = innerWidth - p.offsetWidth - 20, w0 = st.pop.was, r = el.getBoundingClientRect();
      if (r.left >= x0 && r.right <= x1) return;
      const from = w0 ? w0.x0 : v.x, g = glideOn(true); v.x += Math.round((x0 + x1) / 2 - (r.left + r.right) / 2);
      st.pop.was = { x0: from, y0: w0 ? w0.y0 : v.y, z0: w0 ? w0.z0 : v.z, x1: v.x, y1: v.y, z: v.z }; applyView(g); drawGrid(); return;
    }
    if (!p.classList.contains('sheet')) return;
    const low = innerHeight - p.offsetHeight - 12, top = underStrip(), r = el.getBoundingClientRect();
    if (r.bottom <= low || low - top < r.height) return;
    const { x0, y0, z0 } = st.pop.was || { x0: v.x, y0: v.y, z0: v.z }, rl = $('#bbar'), rr = rl && !p.classList.contains('over') ? rl.getBoundingClientRect().right + 12 + 1.5 * G().sq * v.z : 0, g = glideOn(true);
    // to the middle of that room, but no further than the top row that was in sight can go: it went under the turn strip (#1180). No
    // room for both: the map zooms out until they fit, while it still reads (READ); past that the open token wins
    const row = Math.min(r.top, ...[...document.querySelectorAll('.btok')].map(x => x.getBoundingClientRect()).filter(q => q.top >= top - 1 && q.bottom <= innerHeight && q.right > 0 && q.left < innerWidth).map(q => q.top));
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, end = low - 4, k = Math.min(1, Math.max(READ / G().sq / v.z, (end - top) / (r.bottom - row))), w = toWorld(cx, cy);
    placeAt(cx + (r.left < rr ? Math.round(rr - r.left) : 0), cy - Math.round(Math.max(cy + r.height * k / 2 - end, Math.min(cy - (top + low) / 2, cy - (cy - row) * k - top))), w.x, w.y, v.z * k);
    st.pop.was = { x0, y0, z0, x1: v.x, y1: v.y, z: v.z }; applyView(g); drawGrid();
  }
  // the card can open right under the finger that tapped: that tap's own click is no press on it (as the menu, #1164)
  let popOwn = true;
  addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('#bpop')) popOwn = true; }, true);
  function openPop(id) { popOwn = false; const was = st.pop && st.pop.was; st.pop = { id, amt: (st.pop && st.pop.amt) || '' }; paintPop(); popClear(id, was); drawTokens(); const p = $('#bpop'); if (p) { const f = p.querySelector('input,button:not([disabled])'); if (f && FINE.matches) f.focus({ preventScroll: true }); } }
  function closePop() { if (!st.pop) return; const w = st.pop.was, v = st.view; st.pop = null;
    if (w && w.x1 === v.x && w.y1 === v.y && w.z === v.z) { const g = glideOn(true); v.x = w.x0; v.y = w.y0; v.z = w.z0; applyView(g); drawGrid(); }
    drawTokens(); const p = $('#bpop'); if (p) { p.classList.add('shut'); p.setAttribute('aria-hidden', 'true'); setTimeout(() => { if (!st.pop) p.hidden = true; }, 160); } }
  // who may rename a token (the server checks too: POST /api/board/name, and the fight route for enemies)
  function mayRename(t, i) {
    if (!st.live) return false;
    if (isTablet()) return SCREEN() && t.k !== 'f';   // the central screen renames characters and summons (#292); enemies keep the DM's names
    if (t.k === 'f') return st.isDm && !!(st.fight && (st.fight.copies || []).some(c => c.id === t.id));
    return st.isDm || !!i.mine;
  }
  // the name the token goes back to when a character's board name is cleared: the sheet's
  const sheetName = t => { const ch = st.chars[t.id], seat = ((st.board && st.board.party) || []).find(x => x && x.id === t.id);
    return (ch && ch.rec && ch.rec.name) || (seat && seat.n) || memberName(t.id) || ''; };
  // ── Token size (#347): Tiny to Gargantuan, the DM or the token's owner (POST /api/board/size) ──
  const SIZE_OPTS = [[1, true, '{{board.tokens.tiny}}'], [1, false, '{{board.tokens.medium}}'], [2, false, '{{board.tokens.large}}'], [3, false, '{{board.tokens.huge}}'], [4, false, '{{board.tokens.gargantuan}}']];
  const maySize = (t, i) => st.live && !isTablet() && !t.fog && (st.isDm || (!!i.mine && !(st.board && st.board.locked)));
  function sizeRow(t, i, off) {
    if (!maySize(t, i) && !(st.isDm && t.fog)) return '';
    const tiny = t.ti === true && t.sz === 1;
    return '<div class="bpsize" role="group" aria-label="{{attr:board.tokens.sizeTitle}}"><span class="small muted">{{board.tokens.sizeTitle}}</span><div class="bprow">'
      + SIZE_OPTS.map(([n, ti, w]) => { const on = t.sz === n && tiny === ti;
        return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="size" data-n="' + n + '" data-ti="' + (ti ? 1 : 0) + '" aria-pressed="' + on + '"' + (off ? ' disabled' : '') + '>' + w + '</button>'; }).join('') + '</div></div>'
      // the flip (#411): who may size it may mirror its picture left-right (POST /api/board/flip); outside the Size group
      + '<div class="bpsize"><div class="bprow"><button type="button" class="chip' + (t.fl === true ? ' on' : '') + '" data-act="flip" aria-pressed="' + (t.fl === true) + '"' + (off ? ' disabled' : '') + '><span aria-hidden="true">⇆</span> {{board.tokens.flip}}</button></div></div>';
  }
  // Height (#479, spec W1-2): whoever may move the token sets it, 1.5 m a tap, −30 to +300 m (POST /api/board/move {id, h})
  function heightRow(t, off) {
    if (!mayMove(t) || t.fog) return '';
    const h = Number(t.h) || 0, dis = off ? ' disabled' : '';
    return '<div class="bpsize bpheight" role="group" aria-label="{{attr:board.tokens.heightTitle}}"><span class="small muted">{{board.tokens.heightTitle}}</span><div class="bprow">'
      + '<button type="button" class="chip" data-act="height" data-d="-1" aria-label="{{attr:board.tokens.heightLower m=' + dist(1.5) + '}}"' + (off || h <= -30 ? ' disabled' : '') + '>↓</button>'
      + '<span class="bphv" role="status">' + (h ? esc(heightText(h)) : '{{board.tokens.heightGround}}') + '</span>'
      + '<button type="button" class="chip" data-act="height" data-d="1" aria-label="{{attr:board.tokens.heightRaise m=' + dist(1.5) + '}}"' + (off || h >= 300 ? ' disabled' : '') + '>↑</button>'
      + (h ? '<button type="button" class="chip" data-act="height" data-d="0"' + dis + '>{{board.tokens.heightReset}}</button>' : '') + '</div></div>';
  }
  let heightReq = Promise.resolve();
  function sendHeight(t, d) {
    const was = Number(t.h) || 0, to = d === 0 ? 0 : Math.max(-30, Math.min(300, Math.round((was + d * 1.5) / 1.5) * 1.5));
    if (to === was) return;
    if (to) t.h = to; else delete t.h; drawTokens(); if (st.pop) paintPop();   // at once, until the server answers
    // one at a time, in order: quick taps land as the last one left them
    heightReq = heightReq.then(async () => {
      try { const r = await api('/api/board/move', { table: TID, id: t.id, h: to }); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged }); }
      catch (e) { toast(errText(e), 'bad'); readBoard().catch(() => {}); }
      if (st.pop) paintPop();
    });
  }
  async function sendFlip(t) {
    const flip = x => { if (x.fl === true) delete x.fl; else x.fl = true; };
    flip(t); drawTokens(); if (st.pop) paintPop();   // at once, until the server answers
    try { const r = await api('/api/board/flip', { table: TID, id: t.id }); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged }); }
    catch (e) { toast(errText(e), 'bad'); flip(t); drawTokens(); readBoard().catch(() => {}); }
    if (st.pop) paintPop();
  }
  async function sendSize(t, sz, ti) {
    if (t.sz === sz && (t.ti === true) === ti) return;
    const was = { sz: t.sz, ti: t.ti };
    t.sz = sz; if (ti) t.ti = true; else delete t.ti; drawTokens(); if (st.pop) paintPop();   // at once, until the server answers
    try { const r = await api('/api/board/size', { table: TID, id: t.id, sz, ti }); takeBoard(r.board, { quiet: true, noSlide: true, own: true, fogged: r.fogged }); }
    catch (e) { toast(errText(e), 'bad'); t.sz = was.sz; if (was.ti) t.ti = true; else delete t.ti; drawTokens(); readBoard().catch(() => {}); }
    if (st.pop) paintPop();
  }
  // −5, −1, +1, +5 in the token's card (#1076), as in the sheet's HP drawer: 1 damage without the keyboard. The taps wait in
  // line, so five quick ones are five saves, none laid over another
  const quickHp = (act, off) => '<div class="bphpq">' + [-5, -1, 1, 5].map(n => '<button type="button" class="btn num" data-act="' + act + 'q" data-d="' + Math.sign(n) + '" data-n="' + Math.abs(n) + '"' + (off ? ' disabled' : '')
    + ' aria-label="' + (n < 0 ? '{{attr:sheet.header.damage}}' : '{{attr:sheet.header.heal}}') + ' ' + Math.abs(n) + '">' + (n < 0 ? '−' : '+') + Math.abs(n) + '</button>').join('') + '</div>';
  let hpLine = Promise.resolve();
  const inLine = fn => { hpLine = hpLine.then(fn, fn); };
  function paintPop() {
    const p = $('#bpop'); if (!p || !st.pop || !st.board) return;
    const t = st.board.tokens.find(x => x.id === st.pop.id); if (!t) { closePop(); return; }
    const i = info(t), off = !st.live, canName = mayRename(t, i);
    if (st.pop.naming && !canName) st.pop.naming = false;
    const hpRow = i.readable && i.max != null
      ? '<div class="bphp"><b class="num">' + i.hp + '</b> <span class="muted">{{board.pop.of max=' + i.max + '}}</span>' + (i.temp ? ' <span class="muted">{{board.pop.temp n=' + i.temp + '}}</span>' : '') + (st.isDm && i.ac != null ? '<span class="bpac">{{board.tokens.acTag n=' + i.ac + '}}</span>' : '') + '</div>'
        + '<div class="bhpbar" aria-hidden="true"><i style="transform:scaleX(' + Math.max(0, Math.min(1, i.hp / i.max)) + ')"></i></div>'
      : '<div class="bphp">' + (i.down ? '<b>{{sheet.header.down}}</b>' : i.bloodied ? '<b class="bld">{{board.token.bloodied}}</b>' : i.foe ? '<span class="muted">{{board.pop.foeUnhurt}}</span>' : '<span class="muted">{{board.pop.notShared}}</span>') + '</div>'
        + (i.bar != null ? '<div class="bhpbar" aria-hidden="true"><i style="transform:scaleX(' + i.bar + ')"></i></div>' : '');   // an enemy's HP bar the DM shows players (#263): no numbers
    const edit = i.mayEdit && i.readable;
    const ctrls = edit
      ? '<div class="bpamt"><label><span>{{sheet.header.amount}}</span><input id="bpamt" type="number" inputmode="numeric" min="1" max="999" enterkeyhint="done" value="' + esc(st.pop.amt) + '"' + (off ? ' disabled' : '') + '></label>'
        + quickHp('hp', off) + '<div class="bprow bphpb"><button type="button" class="btn dmgb" data-act="hp" data-d="-1"' + (off ? ' disabled' : '') + '><span aria-hidden="true">💔</span> {{sheet.header.damage}}</button><button type="button" class="btn healb" data-act="hp" data-d="1"' + (off ? ' disabled' : '') + '><span aria-hidden="true">💚</span> {{sheet.header.heal}}</button></div></div>'
      : SCREEN() && i.foe && t.k === 'f'   // the central screen: damage or heal an enemy, no numbers shown (#292, POST /api/board/foehp)
        ? '<div class="bpamt"><label><span>{{sheet.header.amount}}</span><input id="bpamt" type="number" inputmode="numeric" min="1" max="999" enterkeyhint="done" value="' + esc(st.pop.amt) + '"' + (off ? ' disabled' : '') + '></label>'
          + quickHp('scrhp', off) + '<div class="bprow bphpb"><button type="button" class="btn dmgb" data-act="scrhp" data-d="-1"' + (off ? ' disabled' : '') + '><span aria-hidden="true">💔</span> {{sheet.header.damage}}</button><button type="button" class="btn healb" data-act="scrhp" data-d="1"' + (off ? ' disabled' : '') + '><span aria-hidden="true">💚</span> {{board.roles.heal}}</button></div></div>'
        : (!i.foe && i.readable && st.isDm ? '<p class="small muted">{{board.pop.dmChangeOnSheet}}</p>' : '');
    const condList = i.summon ? [] : (edit ? CONDS.map(c => c[0]) : i.cond);
    const conds = condList.length ? '<div class="bpconds" role="group" aria-label="{{attr:sheet.cond.title}}">' + condList.map(n => {
      const on = i.cond.includes(n);
      return edit ? '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="cond" data-n="' + esc(n) + '" aria-pressed="' + on + '"' + (off ? ' disabled' : '') + '><span aria-hidden="true">' + (COND_EMO[n] || '') + '</span> ' + esc(n) + '</button>'
        : '<span class="chip on"><span aria-hidden="true">' + (COND_EMO[n] || '') + '</span> ' + esc(n) + '</span>';
    }).join('') + '</div>' : '<p class="small muted">{{board.pop.noConditions}}</p>';
    // #346: a timer per condition that's on, in a fight, for a character this board may change (−/+; 0 = until removed)
    const tms = edit && t.k === 'c' && turnsOn() && i.cond.length ? '<div class="bptms"><p class="small muted">{{board.extras.tmHow}}</p>' + i.cond.map(n => { const l = (i.tm || {})[n] || 0;
      return '<div class="bptm"><span>' + (COND_EMO[n] || '') + ' ' + esc(n) + '</span><span class="bstep"><button type="button" class="btn small" data-act="tm" data-n="' + esc(n) + '" data-d="-1"' + (!l || off ? ' disabled' : '') + ' aria-label="{{attr:board.extras.tmDown name=' + esc(n) + '}}">−</button>'
        + '<b>' + (l ? '{{board.extras.tmRounds n=' + l + '}}' : '{{board.extras.tmNone}}') + '</b><button type="button" class="btn small" data-act="tm" data-n="' + esc(n) + '" data-d="1"' + (l >= 100 || off ? ' disabled' : '') + ' aria-label="{{attr:board.extras.tmUp name=' + esc(n) + '}}">+</button></span></div>'; }).join('') + '</div>' : '';
    const concName = esc(String(i.conc || ''));
    const conc = i.conc ? '<div class="bpconc"><span>{{board.pop.concentrating what=' + concName + '}}</span>' + (edit ? '<button type="button" class="btn small" data-act="endconc"' + (off ? ' disabled' : '') + '>{{board.pop.endConc}}</button>' : '') + '</div>' : '';
    const summonRow = i.summon ? '<p class="small muted">{{board.summon.of who=' + esc(i.caster) + '}}</p>'
      + (t.pet != null && !edit && i.readable && st.isDm ? '<p class="small muted">{{board.summon.hpOnSheet}}</p>' : '')
      + ((i.mine || st.isDm) ? '<div class="bprow"><button type="button" class="btn small" data-act="dismiss"' + (off ? ' disabled' : '') + '>{{board.summon.dismiss}}</button></div>' : '') : '';
    const dmTools = st.isDm && !i.summon ? '<div class="bpdm">'
      + '<span class="small muted">{{board.pop.speed}}</span><span class="bstep"><button type="button" class="btn small" data-act="sp" data-d="-1" aria-label="{{attr:board.pop.slower}}"' + (t.sp <= 0 || off ? ' disabled' : '') + '>−</button><span class="bphv">' + dist(t.sp * 1.5) + '</span><button type="button" class="btn small" data-act="sp" data-d="1" aria-label="{{attr:board.pop.faster}}"' + (t.sp >= 40 || off ? ' disabled' : '') + '>+</button></span>'
      + '<button type="button" class="btn small" data-act="remove"' + (off ? ' disabled' : '') + '>{{board.pop.remove}}</button></div>' : '';
    const naming = st.pop.naming
      ? '<div class="bpname"><label><span>{{board.name.label}}</span><input id="bpname" type="text" maxlength="60" autocomplete="off" enterkeyhint="done" value="' + esc(st.pop.nm != null ? st.pop.nm : i.name) + '"'
        + (t.k === 'c' ? ' placeholder="' + esc(sheetName(t)) + '"' : '') + '></label>'
        + (t.k === 'c' ? '<p class="small muted">{{board.name.sheetHint}}</p>' : '')
        + '<div class="bprow"><button type="button" class="btn" data-act="namecancel">{{board.name.cancel}}</button><button type="button" class="btn primary" data-act="namesave">{{board.name.save}}</button></div></div>'
      : '';
    // a redraw while the name is being typed (a token moved by anyone, the fight saved) keeps its focus and cursor: it
    // lost focus, so Enter did nothing and a phone's keyboard closed (#617). The name only: the HP box keeping focus
    // after a tap would hold an iPhone's keyboard open over the board
    const fo = document.activeElement, keep = fo && fo.id === 'bpname' && p.contains(fo) ? [fo.id, fo.selectionStart, fo.selectionEnd] : null;
    p.innerHTML = '<div class="bphead"><span class="bdot" aria-hidden="true" style="--ring:' + i.ring + '">' + esc(i.emo ? '' : signs[t.id] || initialOf(i.name) + (i.foe ? copyNo(i.name) : '')) + '</span><h2 class="bpname2' + (st.pop.full ? ' full' : '') + '" data-act="popname" title="' + esc(i.name) + '">' + (i.emo ? '<span aria-hidden="true">' + i.emo + '</span> ' : '') + nameCut(i.name, 'bpnm') + '</h2>'
      + (canName && !st.pop.naming ? '<button type="button" class="iconbtn" data-act="rename" aria-label="{{attr:board.name.rename}}">✎</button>' : '')
      + '<button type="button" class="iconbtn bpx" data-act="closepop" aria-label="{{attr:sheet.header.close}}">✕</button></div>'
      + naming + hpRow + ctrls + (i.summon ? summonRow : conds + tms + conc) + visRow(t, i, off) + sizeRow(t, i, off) + heightRow(t, off) + dmTools;
    const back = keep && document.getElementById(keep[0]);
    if (back) { back.focus({ preventScroll: true }); try { back.setSelectionRange(keep[1], keep[2]); } catch (_) {} }
    p.hidden = false; p.classList.remove('shut'); p.removeAttribute('aria-hidden');
    // a phone held sideways (#1171): a card on the right, so the tools and the party stay in view (a sheet covered both)
    const side = phone() && innerWidth > innerHeight && innerWidth >= 560;
    p.classList.toggle('side', side); p.classList.toggle('sheet', !side && (phone() || innerWidth < 700));
    if (side) { p.classList.remove('over'); p.style.left = p.style.transformOrigin = ''; const top = Math.min(underStrip(), innerHeight - 248); p.style.top = top + 'px'; p.style.maxHeight = innerHeight - top - 8 + 'px'; }
    else if (!p.classList.contains('sheet')) {   // a popover beside the token, growing from it (DESIGN.md §4)
      const el = document.querySelector('.btok[data-id="' + t.id + '"]'), r = el ? el.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
      const top0 = underStrip();
      p.style.maxHeight = 'min(100dvh - 120px - var(--stagebar,0px),' + Math.round(innerHeight - top0 - 16) + 'px)';   // (below the turn strip, #1171; before the card is measured)
      const w = 320, h = p.offsetHeight || 260, right = r.right + 12 + w < innerWidth - 8;
      const left = right ? r.right + 12 : Math.max(8, r.left - 12 - w), top = Math.max(top0, Math.min(innerHeight - h - 96, (r.top + r.bottom) / 2 - h / 2));
      p.style.left = left + 'px'; p.style.top = top + 'px'; p.style.transformOrigin = (right ? 'left' : 'right') + ' center';
    } else { p.style.left = p.style.top = ''; p.style.transformOrigin = '';
      // it ends below the tools; where that leaves too little to read (a short phone, held sideways), the tools go away for as long (.over, #1158)
      const rl = $('#bbar'), low = rl ? rl.getBoundingClientRect().bottom + 8 : 0, fits = innerHeight - low >= 270;
      p.classList.toggle('over', !fits); p.style.maxHeight = fits ? 'min(max(48dvh,300px),' + Math.round(innerHeight - low) + 'px)' : ''; }   // (48: the tokens beside it, whose turn it is and who is next, stay in view, #1171)
  }
  // a player's own character: the tracker changes as the sheet makes them (field times in state.at, this board as the
  // device in state.by, the record's rev), so the sheet merges them like another phone's
  async function playChange(cid, fn) {
    const c = st.chars[cid]; if (!c || !c.playId) { toast('{{plain:board.msg.openSheetFirst}}', 'bad'); return; }
    for (let i = 0; i < 3; i++) {
      let r; try { r = await pb.collection('play').getOne(c.playId, { requestKey: null }); } catch (e) { toast(errText(e), 'bad'); return; }
      const s = r.state || {};
      if (s.stamp !== c.rec.data.syncedAt) { toast('{{plain:board.msg.openSheetFirst}}', 'bad'); return; }
      s.at = s.at || {}; s.by = s.by || {};
      const touched = fn(s, c.D);
      for (const f of touched) { s.at[f] = Math.max(tick(), (+s.at[f] || 0) + 1); s.by[f] = BOARD_DEVICE; }
      try { const out = await pb.collection('play').update(c.playId, typeof r.rev === 'number' ? { state: s, rev: r.rev } : { state: s }, { requestKey: null });
        c.play = out.state; c.rev = out.rev; drawTokens(); paintPop(); return; }
      catch (e) { if (!(e && e.status === 409)) { toast(errText(e), 'bad'); return; } }   // another device saved first: read again
    }
    toast('{{plain:board.msg.notSent}}', 'bad');
  }
  // the DM, on a character seated at this table (#252, decision 2): the server changes its tracker
  // (POST /api/board/hp, the same field times and rev as a device of its owner), so the owner's sheet merges it;
  // this board takes in the answer at once and the play record's live event after it
  async function dmChange(cid, body) {
    try {
      const r = await window.onceSend(pb, '/api/board/hp', Object.assign({ table: TID, character: cid }, body));
      const c = st.chars[cid];
      if (c && c.play) { c.play = Object.assign({}, c.play, { hp: r.hp, temp: r.temp, conc: r.conc, cond: Object.fromEntries(r.cond.map(n => [n, true])), ctm: r.ctm || {} }); }
      drawTokens(); paintPop();
    } catch (e) { toast(errText(e), 'bad'); }
  }
  // the DM's enemy: the fight changes on the server (POST /api/foes/fight), the DM screen takes it in live
  async function fightChange(id, fn) {
    // v: the version just read (#394), so damage a player lands in between is laid on this save, not lost (foes.pb.js)
    let v; try { const r = await pb.send('/api/foes/fight?table=' + encodeURIComponent(TID), { requestKey: null }); st.fight = r.fight; v = r.v; } catch (e) { toast(errText(e), 'bad'); return; }
    const c = st.fight && (st.fight.copies || []).find(x => x.id === id); if (!c) return false;
    fn(c);
    try { const r = await saveFight(v); st.fight = r.fight; st.fightV = r.v; drawTokens(); paintPop(); paintTray(); return true; }
    catch (e) { toast(errText(e), 'bad'); readFight(); return false; }
  }
  function popAct(act, btn) {
    const t = st.pop && st.board.tokens.find(x => x.id === st.pop.id); if (!t) return;
    if (act === 'closepop') { closePop(); return; }
    if (act === 'popname') { st.pop.full = !st.pop.full; paintPop(); return; }   // a long name whole, or cut again (#1027)
    if (act === 'namecancel') { st.pop.naming = false; st.pop.nm = null; paintPop(); return; }
    if (!st.live) return;
    if (act === 'rename') { st.pop.naming = true; st.pop.nm = null; paintPop(); const f = $('#bpname'); if (f) { f.focus({ preventScroll: true }); f.select(); } return; }
    if (act === 'namesave') { saveName(t); return; }
    const dmOn = t.k === 'c' && st.isDm && !info(t).mine;   // the DM on a player's character: the server route
    const step = /^(hp|scrhp)q$/.test(act); if (step) act = act.slice(0, -1);   // the quick steps carry their own amount
    const amt = step ? +btn.dataset.n : Math.max(0, Math.min(999, Math.floor(+(($('#bpamt') || {}).value || 0))));
    if (act === 'scrhp') {   // the central screen on an enemy (#292): the server changes the DM's fight; the board's summary shows it
      const d = +btn.dataset.d; if (!amt) { const f = $('#bpamt'); if (f) f.focus(); return; }
      st.pop.amt = '';
      window.onceSend(pb, '/api/board/foehp', { table: TID, id: t.id, delta: -d * amt }).then(() => { toast(d < 0 ? '{{plain:board.roles.hurt}}' : '{{plain:board.roles.healed}}'); paintPop(); }, e => toast(e && e.unsure ? '{{plain:common.once.screen}}' : errText(e), 'bad'));
      return;
    }
    if (act === 'vis') {   // Hidden: the token leaves every board (the DM's too; it waits in the tray, marked)
      const v = btn.dataset.v; if (t.k !== 'f' || !VIS_WORD[v] || info(t).lvl === v) return;
      fightChange(t.id, c => { delete c.hb; delete c.vis; if (v === 'd') c.hb = true; else if (v !== 'b') c.vis = v; }).then(ok => { if (ok && v === 'h') { closePop(); toast('{{plain:board.pop.hidden name=' + String(info(t).name) + '}}'); } });
      return;
    }
    if (act === 'hp') {
      const d = +btn.dataset.d; if (!amt) { const f = $('#bpamt'); if (f) f.focus(); return; }
      st.pop.amt = '';
      if (t.k === 'f') { inLine(() => fightChange(t.id, c => { c.hp = Math.max(0, Math.min(c.max, c.hp + d * amt)); })); return; }
      if (t.k === 's') { inLine(() => summonHp(t.id, d * amt)); return; }
      if (dmOn) { inLine(() => dmChange(t.id, { delta: d * amt })); return; }
      inLine(() => playChange(t.id, (s, D) => {
        const was = Math.min(Math.max(0, +s.hp || 0), D.hpMax);
        if (d < 0) { const tp = Math.min(Math.max(0, +s.temp || 0), amt); s.temp = (+s.temp || 0) - tp; s.hp = Math.max(0, was - (amt - tp));
          if (was <= 0 && amt - tp > 0) s.dsF = Math.min(3, (+s.dsF || 0) + 1);
          const f = ['hp', 'temp', 'dsF']; if (s.hp <= 0 && s.conc) { s.conc = null; f.push('conc'); }
          else if (s.conc && amt > 0) {   // #346: the concentration check, as server/pb_hooks/board_utils.js ccAdd (the sheet asks)
            s.cc = (Array.isArray(s.cc) ? s.cc : []).filter(x => x && x.sp === s.conc).concat([{ dc: Math.min(30, Math.max(10, Math.floor(amt / 2))), sp: String(s.conc).slice(0, 80), at: Date.now() }]).slice(-4);
            f.push('cc'); }
          return f; }
        s.hp = Math.min(D.hpMax, was + amt); if (s.hp > 0 && (s.dsS || s.dsF)) { s.dsS = 0; s.dsF = 0; return ['hp', 'dsS', 'dsF']; } return ['hp'];
      }));
      return;
    }
    if (act === 'cond') {
      const n = btn.dataset.n;
      if (t.k === 'f') { fightChange(t.id, c => { const on = (c.cond || []).includes(n); c.cond = on ? c.cond.filter(x => x !== n) : (c.cond || []).concat([n]); }); return; }
      if (dmOn) { dmChange(t.id, { cond: { n, on: !info(t).cond.includes(n) } }); return; }
      playChange(t.id, s => { s.cond = Object.assign({}, s.cond); if (s.cond[n]) delete s.cond[n]; else s.cond[n] = true;
        if (!s.cond[n] && s.ctm && s.ctm[n]) { s.ctm = Object.assign({}, s.ctm); delete s.ctm[n]; return ['cond.' + n, 'ctm.' + n]; }   // its timer goes with it (#346)
        return ['cond.' + n]; });
      return;
    }
    if (act === 'tm' && t.k === 'c') {   // #346: a condition timer one round shorter or longer, from now
      const n = btn.dataset.n, l = Math.max(0, Math.min(100, ((info(t).tm || {})[n] || 0) + (+btn.dataset.d))), T = st.turns;
      if (!COND_EMO[n] || !turnsOn() || !Array.isArray(T.list) || !T.list.length) return;
      if (dmOn) { dmChange(t.id, { tm: { n, r: l } }); return; }
      playChange(t.id, s => { s.ctm = Object.assign({}, s.ctm); const u = l ? tmNew(T, l) : null;
        if (u) s.ctm[n] = u; else delete s.ctm[n]; return ['ctm.' + n]; });
      return;
    }
    if (act === 'endconc') { if (dmOn) { dmChange(t.id, { conc: null }); return; } playChange(t.id, s => { s.conc = null; return ['conc']; }); return; }
    if (act === 'flip') { sendFlip(t); return; }
    if (act === 'height') { sendHeight(t, Math.max(-1, Math.min(1, +btn.dataset.d || 0))); return; }
    if (act === 'size') { sendSize(t, Math.max(1, Math.min(4, +btn.dataset.n || 1)), btn.dataset.ti === '1' && +btn.dataset.n === 1); return; }
    if (act === 'sp') {
      const d = +btn.dataset.d, nt = Object.assign({}, t);
      nt.sp = Math.max(0, Math.min(40, t.sp + d));
      layout({ place: [nt] }); return;
    }
    if (act === 'remove') { removeTokens([t]); return; }
    if (act === 'dismiss' && t.k === 's') { closePop(); fxSend({ op: 'remove', id: t.fx }); }
  }
  // a token's new name (#291): an enemy's through the fight (the DM screen shows the same), the rest on the board
  async function saveName(t) {
    const f = $('#bpname'), v = Array.from(String(f ? f.value : '').replace(/\s+/g, ' ').trim()).slice(0, 60).join('');
    if (t.k !== 'c' && !v) { if (f) f.focus(); return; }
    st.pop.naming = false; st.pop.nm = null;
    if (t.k === 'f') { await fightChange(t.id, c => { c.name = v; }); paintPop(); return; }
    try { const r = await api('/api/board/name', { table: TID, id: t.id, n: v }); takeBoard(r.board, { quiet: true, own: true }); }
    catch (e) { toast(errText(e), 'bad'); }
    paintPop();
  }
  // A summon's HP (#258, P2-3 a): a D&D Beyond creature's on its caster's sheet (the companion's {hp, temp} in play
  // state.pet, field "pet.<id>", as §12c saves it), else the board's own (POST /api/board/fx op hp)
  // Looked up by id when its turn in the line comes, and the save is awaited: the next tap counts from this one's HP (#1076)
  async function summonHp(id, delta) {
    const t = st.board && st.board.tokens.find(x => x.k === 's' && x.id === id); if (!t) return;
    const i = summonInfo(t); if (!i.readable) return;
    if (t.pet != null) {
      await playChange(t.of, s => { const cr = (st.chars[t.of].rec.data.creatures || []).find(c => String(c.id) === String(t.pet)); if (!cr) return [];
        const ps = s.pet && s.pet[cr.id] && typeof s.pet[cr.id] === 'object' ? s.pet[cr.id] : { hp: i.hp, temp: i.temp };
        let hp = Math.min(cr.hpMax, Math.max(0, +ps.hp || 0)), temp = Math.max(0, +ps.temp || 0);
        if (delta < 0) { const tp = Math.min(temp, -delta); temp -= tp; hp = Math.max(0, hp - (-delta - tp)); } else hp = Math.min(cr.hpMax, hp + delta);
        s.pet = Object.assign({}, s.pet, { [cr.id]: { hp, temp } }); return ['pet.' + cr.id]; });
      return;
    }
    await fxSend({ op: 'hp', id: t.id, now: Math.max(0, Math.min(i.max, i.hp + delta)) });
  }
  // the spell-area route (POST /api/board/fx, #256): every board takes the answer in, this one at once
  async function fxSend(body) {
    if (!st.live) { toast('{{plain:board.msg.offline}}', 'bad'); return null; }
    try { const r = await newOnce('/api/board/fx', body); takeBoard(r.board, { quiet: true, own: true }); return r.board; }
    catch (e) { toast(errText(e), 'bad'); return null; }
  }

  // ── DM panels: Maps and Grid ────────────────────────────────────────────────────────────────────────────
  function openPanel(which) {
    roomStop(); putStop();   // a "Reveal here" waiting for its drag ends when a tool opens (#866), a hero waiting for its place too
    if (st.panel === which) { closePanel(); return; }
    st.lineup = ''; st.mapAsk = '';
    st.panel = which; st.mapLib = false; st.mode = which === 'grid' ? 'grid' : which === 'maps' ? 'maps' : which === 'cover' ? 'cover' : which === 'fog' ? 'fog' : ''; st.corners = [];
    if (which === 'tablet') linkStatus();
    st.gridDraft = which === 'grid' ? Object.assign({}, G()) : null;
    closePop(); paintPanel(); drawAll();
  }
  // closing without Save drops the grid draft: the board's own grid shows again
  function closePanel() { st.panel = ''; st.mode = ''; st.mapLib = false; st.corners = []; st.mapSel = ''; st.mapAsk = ''; st.lineup = ''; st.coverSel = ''; st.gridDraft = null; const p = $('#bpanel'); if (p) { p.hidden = true; p.dataset.at = ''; } drawAll(); }
  // the selected map's Line up part of the Maps panel (#690)
  function lineupRow(m) {
    if (st.lineup !== m.id) return '<p class="small muted">{{board.maps.dragHow}}</p><div class="bprow"><button type="button" class="btn small" data-act="lineup" data-id="' + m.id + '">{{board.maps.lineup}}</button></div>';
    if (st.mode === 'corners') return '<p class="small">{{board.maps.cornersHow}}</p><p class="small muted">{{board.grid.cornersN n=' + st.corners.length + '}}</p><div class="bprow"><button type="button" class="btn small" data-act="mapcornersoff">{{board.grid.cancel}}</button></div>';
    return '<p class="small muted">{{board.maps.lineupHow}}</p><div class="bprow"><button type="button" class="btn small" data-act="mapcorners">{{board.maps.corners}}</button><button type="button" class="btn small primary" data-act="lineupdone">{{board.maps.lineupDone}}</button></div>';
  }
  function paintPanel() {
    const p = $('#bpanel'); if (!p) return;
    if (!st.panel) { p.hidden = true; p.dataset.at = ''; return; }
    // another panel, or the library ↔ its Maps list: from the top, its title and ✕ in view (#1076: after a pick deep in the
    // library the Maps list opened scrolled past both)
    const at = st.panel + (st.mapLib ? ' library' : ''); if (p.dataset.at !== at) { p.dataset.at = at; p.scrollTop = 0; }
    p.hidden = false; p.classList.toggle('fogp', st.panel === 'fog');
    if (st.panel === 'tablet') { paintLinkPanel(p); return; }
    if (st.panel === 'join') { p.innerHTML = joinPanel(); return; }
    if (st.panel === 'fog') { p.innerHTML = fogPanel(); return; }
    if (st.panel === 'cover') {
      const sel = (st.board && st.board.covers || []).find(c => c.id === st.coverSel), n = (st.board && st.board.covers || []).length;
      const col = sel ? sel.col : (st.coverCol || 'night'), full = n >= 30;
      p.innerHTML = panelHead('{{board.cover.title}}', { help: true })
        + '<p class="small muted bhow">{{board.cover.add}}</p>'
        + '<div class="bprow bcvshapes"><button type="button" class="btn" data-act="coveradd" data-sh="rect"' + (full ? ' disabled' : '') + '><span class="bcvi rect" aria-hidden="true"></span>{{board.cover.rect}}</button>'
        + '<button type="button" class="btn" data-act="coveradd" data-sh="square"' + (full ? ' disabled' : '') + '><span class="bcvi square" aria-hidden="true"></span>{{board.cover.square}}</button>'
        + '<button type="button" class="btn" data-act="coveradd" data-sh="circle"' + (full ? ' disabled' : '') + '><span class="bcvi circle" aria-hidden="true"></span>{{board.cover.circle}}</button></div>'
        + (full ? '<p class="small muted">{{board.cover.full}}</p>' : '')
        + '<p class="small muted">' + (sel ? '{{board.cover.colourSel}}' : '{{board.cover.colourNext}}') + '</p>'
        + '<div class="bprow bcvcols" role="group" aria-label="{{attr:board.cover.colour}}">' + COVER_COLS.map(k => '<button type="button" class="bcvsw" data-act="covercol" data-col="' + k + '" data-c="' + k + '" aria-pressed="' + (col === k) + '"><span class="bvh">' + ({ night: '{{plain:board.cover.night}}', stone: '{{plain:board.cover.stone}}', parchment: '{{plain:board.cover.parchment}}', forest: '{{plain:board.cover.forest}}', water: '{{plain:board.cover.water}}' })[k] + '</span></button>').join('') + '</div>'
        + (sel ? '<p class="small muted">' + (st.isDm ? '{{board.cover.selHow}}' : '{{board.cover.selHowMove}}') + '</p><div class="bprow"><button type="button" class="btn" data-act="coverdel">{{board.cover.remove}}</button></div>'
          : '<p class="small muted bhow">' + (n ? '{{board.cover.pick}}' : '{{board.cover.how}}') + '</p>');
      return;
    }
    if (st.panel === 'grid') {
      const g = G();
      p.innerHTML = panelHead('{{board.grid.title}}', { help: true })
        + (st.mode === 'corners'
          ? '<p>{{board.grid.cornersHow}}</p><p class="small muted">{{board.grid.cornersN n=' + st.corners.length + '}}</p><div class="bprow"><button type="button" class="btn" data-act="cornersoff">{{board.grid.cancel}}</button></div>'
          : (SCREEN() ? '' : '<div class="bgtype"><select id="bgt" aria-label="{{attr:board.grid.type}}">' + [['s', '{{board.grid.typeSq}}'], ['hf', '{{board.grid.typeHf}}'], ['hp', '{{board.grid.typeHp}}'], ['n', '{{board.grid.typeNone}}']]
              .map(([v, l]) => '<option value="' + v + '"' + (GR.type(g) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>')   // the type is the DM's to switch (the server refuses a screen's, #776)
            + (GR.type(g) !== GR.type((st.board && st.board.grid) || {}) && (st.board.tokens || []).length ? '<p class="small muted">{{board.grid.typeMoves}}</p>' : '')
            + '<label class="bslide"><span>{{board.grid.size}} <b class="num" id="bsqv">' + g.sq + '</b></span><input id="bsq" type="range" min="20" max="400" step="1" value="' + g.sq + '"></label>'
            + '<p class="small muted bhow">{{board.grid.dragHow}}</p>'
            + '<label class="bcheck"><input type="checkbox" id="bshow"' + (g.show ? ' checked' : '') + '> {{board.grid.show}}</label>'
            + '<div class="bprow"><button type="button" class="btn" data-act="corners">{{board.grid.twoCorners}}</button><button type="button" class="btn primary" data-act="gridsave">{{board.grid.save}}</button></div>');
      return;
    }
    const rows = st.maps.slice().sort((a, b) => a.order - b.order).map(m => '<li class="bmrow' + (st.mapSel === m.id ? ' sel' : '') + '"><button type="button" class="bmpick" data-act="mapsel" data-id="' + m.id + '">' + esc(mapName(m)) + (m.hidden ? ' <span class="small muted">{{board.maps.hiddenNote}}</span>' : '') + '</button>'
      + (st.mapAsk === m.id ? '<div class="bmask" role="group" aria-labelledby="bmaskq"><p class="small" id="bmaskq">' + esc('{{plain:board.menu.mapSure name=' + mapName(m) + '}}') + '</p><div class="bprow"><button type="button" class="btn small danger" data-act="mapdelyes" data-id="' + m.id + '">{{board.menu.mapRemove}}</button><button type="button" class="btn small primary" data-act="mapkeep">{{board.menu.keep}}</button></div></div>' : '')
      + '<span class="bprow"' + (st.mapAsk === m.id ? ' hidden' : '') + '><button type="button" class="btn small" data-act="maphide" data-id="' + m.id + '">' + (m.hidden ? '{{board.maps.show}}' : '{{board.maps.hide}}') + '</button><button type="button" class="btn small" data-act="mapdel" data-id="' + m.id + '">{{board.maps.remove}}</button></span>'
      + (st.mapSel === m.id ? '<label class="bslide"><span>{{board.maps.scale}} <b class="num">' + Math.round(m.scale * 100) + ' %</b></span><input type="range" data-scale="' + m.id + '" min="5" max="400" step="1" value="' + Math.round(m.scale * 100) + '"></label>' + lineupRow(m) : '') + '</li>').join('');
    if (st.mapLib) { libPanel(p); return; }
    p.innerHTML = panelHead('{{board.maps.title}}', { help: true })
      + (rows ? '<ul class="bmlist">' + rows + '</ul>' : '<p class="muted">{{board.maps.none}}</p>')
      + '<p class="small muted' + (st.maps.length >= MAPS_MAX ? '' : ' bhow') + '">{{board.maps.limits}}</p><div class="bprow"><button type="button" class="btn primary" data-act="pickmap"' + (st.maps.length >= MAPS_MAX ? ' disabled' : '') + '>{{board.maps.upload}}</button></div>'
      + '<h3 class="bskh">{{board.maps.library}}</h3><div class="bprow"><button type="button" class="btn" data-act="maplib">{{board.maps.libraryOpen n=' + (mlib && mlib.maps ? mlib.maps.length : 216) + '}}</button></div>'
      + '<h3 class="bskh">{{board.maps.ground}}</h3><p class="small muted bhow">{{board.maps.groundHow}}</p><ul class="bskset bground">'
      + terrain().ids.map(id => '<li><button type="button" class="bskb" data-act="ground" data-id="' + esc(id) + '"' + (st.maps.length >= MAPS_MAX ? ' disabled' : '') + '><img src="' + tileSrc(id) + '" alt="" loading="lazy" decoding="async"><span class="small">' + esc(tileName(id)) + '</span></button></li>').join('') + '</ul>';
  }
  // ── Show the board on a tablet (#266, Menno 19 Nov: any seated player may host the board link, not only the DM) ──
  // The same link as the DM screen's Board card (#240): an 8-letter code ("ABCD EFGH", #320) and a QR for /tablet#CODE, 12 hours, ended by
  // its host (or the DM, from the DM screen). One link per host: a new code ends this host's older one.
  const TABLET = (() => { try { return !!(pb.authStore.record && pb.authStore.record.collectionName === 'board_guests'); } catch (_) { return false; } })();
  const L = { on: false, code: '', until: '', screens: 0, busy: false, msg: '', kind: '', r: null, codmBusy: false };
  // the Allow cards (#292): a screen that typed this board's code waits until someone here taps Allow
  let roles = null;
  const rolesWatch = () => { if (roles || TABLET) return roles;
    const el = document.createElement('div'); el.id = 'brallow'; el.className = 'brallow'; el.setAttribute('aria-live', 'assertive'); el.hidden = true; $('#board').appendChild(el);
    roles = window.BoardRoles.watch({ api, table: () => TID, el, toast, errText, onStatus: r => { L.r = r; window.BoardRoles.linkState(L, r); if (st.panel === 'tablet' && !L.busy) paintPanel(); } });
    return roles; };
  const { qrLib, qrSvg, hhmm } = window.BoardRoles;   // the board link's shared parts, with the DM screen's (#525)
  async function linkStatus() {
    try { const r = await api('/api/board/link/status', { table: TID }); L.r = r; window.BoardRoles.linkState(L, r); }
    catch (_) { /* the panel still offers to show one */ }
    if (st.panel === 'tablet') paintPanel();
    const w = rolesWatch(); if (w) w.kick();
  }
  async function linkDo(path) {
    if (L.busy) return; L.busy = true; L.msg = ''; paintPanel();
    try {
      const r = await (path === '/api/board/link' ? window.onceSend(pb, path, { table: TID, kind: st.isDm ? L.kind : '' }) : api(path, { table: TID }));
      if (path === '/api/board/link') { L.on = true; L.code = r.code; L.until = r.expires; L.screens = 0; await qrLib().catch(() => {}); const w = rolesWatch(); if (w) w.kick(); }
      else { L.on = false; L.code = ''; L.msg = '{{plain:server.boardLink.ended}}'; linkStatus(); }
    } catch (e) { L.msg = errText(e); }
    L.busy = false; paintPanel();
    const f = $('#bpanel [data-act="' + (L.on ? 'linkend' : 'linkmake') + '"]'); if (f && FINE.matches) f.focus({ preventScroll: true });
  }
  function paintLinkPanel(p) {
    const url = location.origin + '/tablet', dis = L.busy || !st.live ? ' disabled' : '';
    const msg = L.msg ? '<p class="small" role="status">' + esc(L.msg) + '</p>' : '';
    const head = panelHead('{{server.boardLink.playerTitle}}', { help: true });
    const R = window.BoardRoles, extra = R ? R.linksHtml(L.r) + (st.isDm && !st.coDm ? R.codmHtml(st.members, L.codmBusy || !st.live) : '') : '';
    const kind = R ? R.kindHtml(st.isDm, L.kind) : '';
    if (!L.on) { p.innerHTML = head + '<p class="small muted bhow">{{server.boardLink.playerText}}</p>' + kind + msg
      + '<div class="bprow"><button type="button" class="btn primary" data-act="linkmake"' + dis + '>' + (L.kind === 'spectator' ? '{{board.roles.showSpectator}}' : '{{server.boardLink.showTablet}}') + '</button></div>' + extra; return; }
    const code = L.code ? '<div class="blinkcode"><b>{{server.boardLink.scan}}</b>' + (window.qrcode ? '<div class="blinkqr" aria-hidden="true">' + qrSvg(url + '#' + L.code) + '</div>' : '')
      + '<p class="small">' + esc('{{plain:server.boardLink.orType url=' + url.replace(/^https?:\/\//, '') + '}}') + '</p><code aria-label="' + esc(L.code.split('').join(' ')) + '">' + esc(L.code.length === 8 ? L.code.slice(0, 4) + '\u00a0' + L.code.slice(4) : L.code) + '</code></div>' : '';
    p.innerHTML = head + code + '<p class="small muted">' + esc('{{plain:server.boardLink.until time=' + hhmm(Date.parse(L.until)) + ' screens=' + L.screens + '}}') + '</p>' + msg
      + '<div class="bprow">' + (L.code ? '' : '<button type="button" class="btn" data-act="linkmake"' + dis + '>{{server.boardLink.newCode}}</button>')
      + '<button type="button" class="btn danger" data-act="linkend"' + dis + '>{{server.boardLink.end}}</button></div>' + extra;
  }
  // one screen's link ended (#292: one link a screen, ended one by one), and the DM's co-DM pick
  async function linkEndOne(id) {
    if (L.busy) return; L.busy = true; paintPanel();
    try { await api('/api/board/link/end', { table: TID, link: id }); toast('{{plain:server.boardLink.ended}}'); } catch (e) { toast(errText(e), 'bad'); }
    L.busy = false; linkStatus();
  }
  async function setCodm(character) {
    if (L.codmBusy) return; L.codmBusy = true; paintPanel();
    try { await api('/api/tables/codm', { table: TID, character }); await readTable(); toast(character ? '{{plain:board.roles.codmSet}}' : '{{plain:board.roles.codmCleared}}'); }
    catch (e) { toast(errText(e), 'bad'); }
    L.codmBusy = false; paintPanel();
  }
  // ── The players' Join QR (#287) ──────────────────────────────────────────────────────────────────────────
  // Anyone at the table (not the shared tablet, which has no account) shows it: it opens /map?code=<code> on a
  // player's phone (web/map.js), which signs them in if needed, seats their character and opens this board. The code
  // is read again first: a DM's kick or New code changes it. web/qrcode.js is fetched the first time (qrLib, web/board-roles.js).
  async function openJoin() {
    if (st.panel === 'join') { closePanel(); paintBar(); return; }
    try { await readTable(); } catch (_) { /* offline: the code we have */ }
    await qrLib().catch(() => {});
    openPanel('join'); paintBar();
  }
  function joinPanel() {
    const code = st.joinCode, url = location.origin + '/map';
    return panelHead('{{server.join.panelTitle}}')
      + (window.qrcode && code ? '<div class="bjqr" aria-hidden="true">' + qrSvg(url + '?code=' + encodeURIComponent(code), 6) + '</div>' : '')
      + '<p class="small">{{server.join.scan}}</p>'
      + '<p class="small">' + esc('{{plain:server.join.orType url=' + url.replace(/^https?:\/\//, '') + '}}') + '</p><p class="bjcode"><code>' + esc(code) + '</code></p>';
  }
  // The line-up loupe (#939 G1; spec: project doc claude/vtt-gaps-spec.md): while a finger lines a map up (the size
  // handle, or a corner tap held down), a round 3× view of the spot under it, with the board grid drawn over the map's
  // large picture (a far map shows its small one on the board, #692). Above-left of the finger, flipped to stay on
  // screen; the mouse never gets one (the pointer doesn't hide the spot). No motion: it follows the finger 1:1.
  const LOUPE = 120, LOUPE_Z = 3;
  // the large picture: the board's own when that is the large one (#1328), else the stored file (the DM's only)
  const bigPic = m => { const el = document.querySelector('#bmaps img[data-id="' + m.id + '"]');
    return el && el.src && el.naturalWidth >= m.w ? el.src : pb.files.getURL({ id: m.id, collectionId: m.collectionId, collectionName: 'board_maps' }, m.file, { token: st.fileToken }); };
  function loupeWarm() {   // the large picture fetched when line-up starts, so the first touch shows it (review nit)
    const m = st.maps.find(x => x.id === st.lineup); if (m && m.file && st.fileToken && 'ontouchstart' in window) (new Image()).src = bigPic(m); }
  function loupeOff() { const el = $('#bloupe'); if (el) el.hidden = true; }
  function loupeCorner(m, e) {   // the handle's corner, the map's bottom right, not the finger's middle
    const c = toScreen(m.x + m.w * m.scale, m.y + m.h * m.scale); loupe(c.x, c.y, m, e.clientX, e.clientY); }
  function loupe(sx, sy, map, fx, fy) {
    let el = $('#bloupe');
    if (!el) { el = document.createElement('div'); el.id = 'bloupe'; el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<div class="blin"><img alt="" draggable="false"><i></i></div>'; document.body.appendChild(el); }
    const w = toWorld(sx, sy), m = map || st.maps.find(x => x.id === st.lineup) || visibleMaps().slice().sort((a, b) => b.order - a.order)
      .find(x => w.x >= x.x && w.y >= x.y && w.x <= x.x + x.w * x.scale && w.y <= x.y + x.h * x.scale);
    const z = st.view.z * LOUPE_Z, g = G(), sq = g.sq, R = LOUPE / z, inner = el.firstChild, img = inner.firstChild, grid = inner.lastChild;
    inner.style.transform = 'translate(' + LOUPE / 2 + 'px,' + LOUPE / 2 + 'px) rotate(' + ((st.view.r || 0) * 90) + 'deg) scale(' + z + ') translate(' + (-w.x) + 'px,' + (-w.y) + 'px)';
    if (m && m.file && st.fileToken) {
      const src = bigPic(m);
      if (img.dataset.src !== src) { img.src = src; img.dataset.src = src; }
      img.hidden = false; img.style.transform = 'translate(' + m.x + 'px,' + m.y + 'px)'; img.style.width = (m.w * m.scale) + 'px'; img.style.height = (m.h * m.scale) + 'px';
    } else img.hidden = true;
    const gx = g.ox + Math.floor((w.x - R - g.ox) / sq) * sq, gy = g.oy + Math.floor((w.y - R - g.oy) / sq) * sq, lw = 1.5 / z;
    Object.assign(grid.style, { left: gx + 'px', top: gy + 'px', width: (2 * R + 2 * sq) + 'px', height: (2 * R + 2 * sq) + 'px', backgroundSize: sq + 'px ' + sq + 'px',
      backgroundImage: 'linear-gradient(to right,var(--brass) ' + lw + 'px,transparent ' + lw + 'px),linear-gradient(to bottom,var(--brass) ' + lw + 'px,transparent ' + lw + 'px)' });
    // placed above-left of the finger, flipped right or down near an edge, always inside the screen
    const ax = fx == null ? sx : fx, ay = fy == null ? sy : fy, gap = 36, W = innerWidth, H = innerHeight;
    let x = ax - gap - LOUPE, y = ay - gap - LOUPE;
    if (x < 4) x = ax + gap; if (y < 4) y = ay + gap;
    x = Math.max(4, Math.min(W - LOUPE - 4, x)); y = Math.max(4, Math.min(H - LOUPE - 4, y));
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.hidden = false;
  }
  function cornerTap(e) {
    const w = toWorld(e.clientX, e.clientY); st.corners.push(w);
    if (st.corners.length < 2) { paintPanel(); return; }
    const [a, b] = st.corners;
    if (st.panel === 'maps') { lineupCorners(a, b); return; }
    const sq = Math.round(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
    st.corners = []; st.mode = 'grid'; paintBar();
    if (sq < 20 || sq > 400) { toast('{{plain:board.grid.cornersBad}}', 'bad'); paintPanel(); return; }
    const md = v => ((Math.round(v) % sq) + sq) % sq;
    Object.assign(st.gridDraft, { sq, ox: md(Math.min(a.x, b.x)), oy: md(Math.min(a.y, b.y)) });
    paintPanel(); drawAll();
  }
  // Line up by corners (#690): two opposite corners of one of the map's own squares. The map is scaled about the first
  // corner so that square is one board square, then moved so the corner sits on the nearest grid line. Only the map's
  // x, y and scale change (the existing layout route): its fog, walls and lights are in its own pixels and follow it.
  function lineupCorners(a, b) {
    st.corners = []; st.mode = 'maps'; paintBar();
    const m = st.maps.find(x => x.id === st.lineup), g = G(), s = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    if (!m || s < 4) { toast('{{plain:board.maps.cornersBad}}', 'bad'); paintPanel(); drawAll(); return; }
    const scale = m.scale * g.sq / s, k = scale / m.scale;
    if (scale < 0.05 || scale > 20) { toast('{{plain:board.maps.cornersRange}}', 'bad'); paintPanel(); drawAll(); return; }   // a map from 5 % to 2,000 % (the size handle's limits); clamped, its squares would miss the grid (#776)
    const cx = Math.min(a.x, b.x), cy = Math.min(a.y, b.y), on = (v, o) => Math.round((v - o) / g.sq) * g.sq + o, r2 = v => Math.round(v * 100) / 100;
    const place = { id: m.id, x: r2(on(cx, g.ox) + (m.x - cx) * k), y: r2(on(cy, g.oy) + (m.y - cy) * k), scale: Math.round(scale * 10000) / 10000 };
    Object.assign(m, place); drawAll(); paintPanel();
    layout({ maps: [place] }).then(ok => { if (ok) toast('{{plain:board.maps.linedUp}}'); });
  }
  // name: a library map's or a ground's (#1039); an upload stays "Map 2", its file's name can be a spoiler. across: their width in squares
  // lib: a painted map's id in place of a file: the server has that picture already, so it isn't downloaded and sent back
  async function upload(file, spot, name, across, lib) {
    if (!file && !lib) return;
    const t = toast('{{plain:board.maps.uploading}}', 'stay'), at = spot || newSpot();
    const pic = lib || await shrinkPic(file);
    if (!pic || pic.size > PIC_ROOM) { toast('{{plain:board.maps.tooBig}}', 'bad', t); return; }
    const fd = new FormData(); if (name) fd.append('name', name); fd.append(lib ? 'lib' : 'file', pic);   // (name first: the server stops reading at the file)
    try {
      const j = await window.onceSend(pb, '/api/board/map/' + TID, fd);
      // touches the board, so every open board reads the maps again; beside the others, not on top of them (#691)
      await layout(at ? { maps: [Object.assign({ id: j.id }, at)] } : {}, true);
      await readMaps(); let m = st.maps.find(x => x.id === j.id);
      if (m && across) { await layout({ maps: [Object.assign({ id: j.id, scale: Math.min(20, Math.max(0.05, across * G().sq / m.w)) }, at)] }, true); await readMaps(); m = st.maps.find(x => x.id === j.id); }
      if (!m || st.maps.length < 2) { fit(); toast('{{plain:board.maps.added}}', '', t); return j.id; }
      setFollow(false); fitRect(rectOf(m), true); drawGrid();   // the new map, where it landed
      // the others stay on the map they were looking at: one tap brings them along (#1216)
      undoToast('{{plain:board.maps.addedBeside}}', async () => { if (!(await bringHere({ id: j.id }))) return; const now = st.maps.find(x => x.id === j.id); if (now) toast('{{plain:board.menu.brought name=' + mapName(now) + '}}'); }, '{{plain:board.menu.bringHere}}', t);
      return j.id;
    } catch (e) {   // the upload limit (429) and too big (413) in our own words, not the server's English (#457); its own line for busy (503)
      toast(e && e.unsure ? errText(e) : e && e.status === 429 ? '{{plain:board.msg.tooManyUploads}}' : e && e.status === 413 ? '{{plain:board.maps.tooBig}}' : e && e.status && e.response && e.response.message || '{{plain:board.msg.notSent}}', 'bad', t); }
  }
  // ── Ground (#538 job 5, Menno 1 Dec): no map yet? The DM covers the grid with a seamless tile ─────────────────────
  // web/art/tokens/terrain/ (512 px tiles from the art/terrain-tokens-webp branch). A tap paints the tile over 24 × 16
  // squares here (128 px a square, a tile = 4 squares) and sends it as an ordinary map, laid on the grid's corner and
  // scaled to its squares: nothing new is stored, and the DM moves, hides or deletes it like any map.
  let terr = null;
  function terrain() {
    if (!terr) { terr = { ids: [], v: '' }; fetch('/art/tokens/terrain/index.json').then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => { if (j && Array.isArray(j.ids)) terr = { ids: j.ids.filter(x => /^[a-z0-9-]{1,40}$/.test(x)), v: String(j.v || '') }; if (st.panel === 'maps') paintPanel(); }); }
    return terr;
  }
  const tileSrc = id => '/art/tokens/terrain/' + id + '.webp?v=' + encodeURIComponent(terrain().v);
  const tileName = id => id.replace(/^tile-/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
  async function ground(id) {
    if (st.maps.length >= MAPS_MAX || !terrain().ids.includes(id)) return;
    const SQ = 128, img = new Image(); img.src = tileSrc(id);
    try { await img.decode(); } catch (_) { toast('{{plain:board.msg.notSent}}', 'bad'); return; }
    const c = document.createElement('canvas'); c.width = 24 * SQ; c.height = 16 * SQ; const x = c.getContext('2d');
    for (let ty = 0; ty < c.height; ty += 4 * SQ) for (let tx = 0; tx < c.width; tx += 4 * SQ) x.drawImage(img, tx, ty, 4 * SQ, 4 * SQ);
    const b = await new Promise(res => c.toBlob(res, 'image/webp', 0.85)); c.width = c.height = 0;
    if (!b) { toast('{{plain:board.msg.notSent}}', 'bad'); return; }
    const at = newSpot() || { x: G().ox, y: G().oy }, mid = await upload(new File([b], id + '.webp', { type: b.type }), at, tileName(id), 24);
    if (mid) fit();
  }
  // ── The battle map library (#662, Menno 3 Dec): 216 painted maps, web/art/maps/<id>.webp (up to 4096 px a side and under 8 MP, tools/art/upscale_maps.py;
  // no grid in the picture), 320 px thumbs in thumbs/, the list in index.json (tools/art/map_library.py; never in the
  // service worker's files). A picked map is asked for by its id through upload() (the server reads its own file) and laid on the
  // grid's corner at its size in squares (w × h from the index): nothing new is stored, and the DM moves, hides or
  // deletes it like any map. The index loads the first time the library opens; the full picture never does, only the map made from it.
  let mlib = null;
  function mapLib() {
    if (!mlib) { mlib = { maps: null, v: '', bad: false }; fetch('/art/maps/index.json').then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => { if (j && Array.isArray(j.maps)) mlib = { v: String(j.v || ''), maps: j.maps.filter(m => m && /^[a-z0-9][a-z0-9-]{0,59}$/.test(m.id) && +m.w > 0 && +m.h > 0) };
        else mlib = { maps: null, bad: true }; if (st.panel === 'maps' && st.mapLib) paintLib(); }); }
    return mlib;
  }
  const libSrc = (id, thumb) => '/art/maps/' + (thumb ? 'thumbs/' : '') + id + '.webp?v=' + encodeURIComponent(mapLib().v);
  // Filters (#662 C): the search, then chips in six groups (size, world, env, inout, vibe, light; tools/art/map_tags.py),
  // AND across groups and OR inside one; inout "both" counts as indoor and as outdoor. A chip toggles in place (its
  // row keeps its sideways scroll) and only the count and the list repaint. The chips are kept on this device
  // (MAPLIB_KEY), the search isn't; values no map has get no chip; classic encounters first (the index's order).
  const MAPLIB_KEY = 'dt-board-maplib', LIB_GROUPS = ['size', 'world', 'env', 'inout', 'vibe', 'light'];
  const libF = () => { if (!st.libF) { const v = ls.get(MAPLIB_KEY); st.libF = {}; for (const g of LIB_GROUPS) st.libF[g] = v && Array.isArray(v[g]) ? v[g].filter(x => typeof x === 'string') : []; } return st.libF; };
  const libN = () => LIB_GROUPS.reduce((n, g) => n + libF()[g].length, 0);   // how many chips are on: the folded Filters button says so
  const libOn = () => !!(st.libQ || '').trim() || LIB_GROUPS.some(g => libF()[g].length);
  const libVals = (m, g) => g === 'vibe' ? (Array.isArray(m.vibe) ? m.vibe : []) : g === 'inout' && m.inout === 'both' ? ['indoor', 'outdoor', 'both'] : [m[g]];
  function libHits() {
    const L = mapLib(), q = (st.libQ || '').trim().toLowerCase(), F = libF();
    return (L.maps || []).filter(m => (!q || [m.name, m.place, m.setting, m.id].join(' ').toLowerCase().includes(q))
      && LIB_GROUPS.every(g => !F[g].length || libVals(m, g).some(v => F[g].includes(v))));
  }
  const libChip = v => v === 'generic' ? '{{plain:board.maps.fGeneric}}' : v.charAt(0).toUpperCase() + v.slice(1);
  function libChips() {
    const L = mapLib(), F = libF(); if (!L.maps) return '';
    const names = { size: '{{plain:board.maps.fSize}}', world: '{{plain:board.maps.fWorld}}', env: '{{plain:board.maps.fEnv}}', inout: '{{plain:board.maps.fInout}}', vibe: '{{plain:board.maps.fVibe}}', light: '{{plain:board.maps.fLight}}' };
    return LIB_GROUPS.map(g => { const seen = []; for (const m of L.maps) for (const v of libVals(m, g)) if (typeof v === 'string' && v !== 'both' && !seen.includes(v)) seen.push(v);
      return '<div class="bskchips bmlrow" role="group" aria-label="' + esc(names[g]) + '"><span class="small muted bmlg">' + esc(names[g]) + '</span>'
        + seen.map(v => '<button type="button" class="chip' + (F[g].includes(v) ? ' on' : '') + '" data-act="libf" data-g="' + g + '" data-v="' + esc(v) + '" aria-pressed="' + F[g].includes(v) + '">' + esc(libChip(v)) + '</button>').join('') + '</div>'; }).join('');
  }
  function libList() {
    const L = mapLib(), full = st.maps.length >= MAPS_MAX;
    if (!L.maps) return '<p class="small muted" role="status">' + (L.bad ? '{{board.maps.libraryFailed}}' : '{{board.maps.libraryLoading}}') + '</p>';
    const hit = libHits();
    return (full ? '<p class="small muted">{{board.maps.libraryFull}}</p>' : '')
      + (hit.length ? '<ul class="bskset bmlib">' + hit.map(m => '<li><button type="button" class="bskb" data-act="libpick" data-id="' + esc(m.id) + '"' + (full || st.libBusy ? ' disabled' : '') + '>'
        + '<img src="' + libSrc(m.id, true) + '" alt="" loading="lazy" decoding="async"><span class="small">' + esc(m.name) + '</span>'
        + '<span class="small muted">' + esc('{{plain:board.maps.librarySize across=' + (+m.w) + ' down=' + (+m.h) + '}}') + '</span></button></li>').join('') + '</ul>'
        : '<p class="small muted">{{board.maps.libraryNoMatch}}</p>');
  }
  // the count and Clear sit right under the search box, so a phone sees them change while it taps the chips
  function libCount() {
    if (!mapLib().maps) return '';
    const n = libHits().length;
    return '<span class="small muted" role="status">' + (n === 1 ? '{{board.maps.libraryCountOne}}' : esc('{{plain:board.maps.libraryCount n=' + n + '}}')) + '</span>'
      + (libOn() ? '<button type="button" class="btn small" data-act="libclear">{{board.maps.libraryClear}}</button>' : '')
      + '<button type="button" class="btn small" data-act="libfold" aria-expanded="' + !!st.libOpen + '" aria-controls="bmlf">' + (libN() ? esc('{{plain:board.maps.libraryFiltersN n=' + libN() + '}}') : '{{board.maps.libraryFilters}}') + ' <span aria-hidden="true">' + (st.libOpen ? '▴' : '▾') + '</span></button>';
  }
  function paintLib() {
    const f = $('#bmlf'); if (f && !f.childElementCount) f.innerHTML = libChips();
    const c = $('#bmlc'); if (c) c.innerHTML = libCount(); const l = $('#bmlib'); if (l) l.innerHTML = libList();
  }
  function libToggle(b) {
    const F = libF(), g = b.dataset.g, v = b.dataset.v; if (!LIB_GROUPS.includes(g)) return;
    const on = !F[g].includes(v); F[g] = on ? F[g].concat(v) : F[g].filter(x => x !== v); ls.set(MAPLIB_KEY, F);
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); paintLib();
  }
  function libPanel(p) {
    const q = document.activeElement && document.activeElement.id === 'bmlq' ? document.activeElement : null, qs = q ? [q.selectionStart, q.selectionEnd] : null;
    p.innerHTML = panelHead('{{board.maps.library}}', { help: true, before: '<button type="button" class="iconbtn" data-act="maplibback" aria-label="{{attr:board.maps.libraryBack}}" title="{{attr:board.maps.libraryBack}}"><span aria-hidden="true">←</span></button>' })
      + '<p class="small muted bhow">{{board.maps.libraryHow}}</p>'
      + '<label class="bsclab"><span class="small muted">{{board.maps.librarySearch}}</span><input id="bmlq" type="search" autocomplete="off" enterkeyhint="search" placeholder="{{attr:board.maps.librarySearchHint}}" value="' + esc(st.libQ || '') + '"></label>'
      + '<div id="bmlc" class="bmlcount">' + libCount() + '</div><div id="bmlf"' + (st.libOpen ? '' : ' hidden') + '>' + libChips() + '</div><div id="bmlib">' + libList() + '</div>';
    if (q) { const n = $('#bmlq'); if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(qs[0], qs[1]); } }
  }
  async function libPick(id) {
    const e = (mapLib().maps || []).find(m => m.id === id);
    if (!e || st.maps.length >= MAPS_MAX || st.libBusy) return;
    st.libBusy = true; paintLib();
    try {
      const at = newSpot() || { x: G().ox, y: G().oy }, mid = await upload(null, at, e.name, +e.w, id);   // beside the others (#691)
      if (mid) { fit(); st.mapLib = false; }
    } finally { st.libBusy = false; if (st.panel === 'maps') paintPanel(); }
  }
  async function dropMap(id) {
    try { await pb.send('/api/board/map/' + id, { method: 'DELETE', requestKey: null }); await layout({}, true); await readMaps(); }
    catch (e) { toast(errText(e), 'bad'); }
  }
  // a token's place-to-be from the tray: its size, speed and Tiny (place() uses it too)
  function trayToken(kind, id) {
    let sz = 1, sp = 6, ti = false;
    if (kind === 'c') { const ch = st.chars[id]; if (ch && ch.D) { sp = Math.max(0, Math.min(40, Math.floor((ch.D.speedM || 9) / 1.5 + 1e-9))); } }
    else { const c = st.fight && (st.fight.copies || []).find(x => x.id === id), ty = c && st.fight.types ? st.fight.types[c.t] : null;
      const m = ty && String(ty.kind || '').match(/^\s*(tiny|small|medium|large|huge|gargantuan)\b/i); if (m) { sz = SIZES[m[1].toLowerCase()]; ti = /^tiny$/i.test(m[1]); } }
    return Object.assign({ k: kind, id, sz, sp }, ti ? { ti: true } : {});
  }
  // a tight cluster around world point (wx, wy) (#864): the biggest first, each on the free spot nearest the middle, no
  // two overlapping and none over a token already there. With a map on the board every token lands whole inside one
  // (#1026: Place everyone dropped enemies beside a small map): the map under the point, else the nearest shown one. A
  // point off the map moves to its nearest edge. No map: anywhere. → the place list, or the ones that fitted
  function cluster(list, wx, wy, busy) {
    const g = G(), sq = g.sq, m = mapNear(wx, wy), R = m ? 24 : 12, out = [];
    busy = busy || busyNow();
    if (m) { const r = rectOf(m); wx = Math.max(r.x, Math.min(r.x + r.w, wx)); wy = Math.max(r.y, Math.min(r.y + r.h, wy)); }
    // squares: no shared square; hex and no grid: middles at least the two radii apart (tokens are round there)
    const clash = GR.type(g) === 's' ? (a, b) => a.x < b.x + b.sz - 0.02 && b.x < a.x + a.sz - 0.02 && a.y < b.y + b.sz - 0.02 && b.y < a.y + a.sz - 0.02
      : (a, b) => Math.hypot(a.x + a.sz / 2 - b.x - b.sz / 2, a.y + a.sz / 2 - b.y - b.sz / 2) < (a.sz + b.sz) / 2 - 0.05;
    const inside = t => { if (!m) return true; const r = rectOf(m); if (t.sz * sq > Math.min(r.w, r.h)) return true;   // (a dragon bigger than the map stands anywhere free)
      const p = sqToWorld(t.x, t.y), e = sq * 0.02; return p.x >= r.x - e && p.y >= r.y - e && p.x + t.sz * sq <= r.x + r.w + e && p.y + t.sz * sq <= r.y + r.h + e; };
    const rings = []; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) rings.push([dx, dy]);
    rings.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
    for (const t of list.slice().sort((a, b) => b.sz - a.sz)) {
      for (const [dx, dy] of rings) {
        const at = snap(wx - t.sz * sq / 2 + dx * sq, wy - t.sz * sq / 2 + dy * sq, t.sz), put = Object.assign({}, t, { x: at.x, y: at.y });
        if (!inside(put) || busy.some(o => clash(put, o))) continue;
        busy.push(put); out.push(put); break;
      }
    }
    return out;
  }
  const busyNow = () => ((st.board && st.board.tokens) || []).map(t => ({ x: t.x, y: t.y, sz: t.sz }));
  // the map a token placed at world (wx, wy) belongs on: the topmost under the point, else the nearest one players see
  function mapNear(wx, wy) {
    const gap = m => { const r = rectOf(m); return Math.hypot(Math.max(r.x - wx, 0, wx - r.x - r.w), Math.max(r.y - wy, 0, wy - r.y - r.h)); };
    const all = visibleMaps(), shown = all.filter(m => !m.hidden);
    return all.filter(m => !gap(m)).sort((a, b) => b.order - a.order)[0] || (shown.length ? shown : all).slice().sort((a, b) => gap(a) - gap(b))[0] || null;
  }
  // a group from the tray (#864): its members in one cluster where it was dropped, else the middle of the screen; one
  // layout call, so one step of the board's Undo
  async function placeGroup(key, sx, sy, sure) {
    putStop();   // a chip dropped or pressed: what waited for a tap is over
    if (key === 'party' && sx == null && !sure && fogAt(toWorld(innerWidth / 2, innerHeight / 2))) { putAsk((x, y) => placeGroup(key, x, y, true)); return; }
    const on = new Set((st.board.tokens || []).map(t => t.id)), chars = st.members.filter(m => !on.has(m.character)), foes = st.fight ? (st.fight.copies || []).filter(c => !on.has(c.id)) : [];
    const g = trayGroups(chars, foes).find(x => x.key === key); if (!g) return;
    if (!g.foe && !isTablet()) await Promise.all(g.ids.filter(id => !st.chars[id]).map(id => readSheet(id).catch(() => {})));
    const w = toWorld(sx == null ? innerWidth / 2 : sx, sy == null ? innerHeight / 2 : sy);
    groupPut(cluster(g.ids.map(id => trayToken(g.foe ? 'f' : 'c', id)), w.x, w.y), g.name, g.ids.length);
  }
  // the fog a placing lifted, as roomUndo takes it: its Undo fogs those cells again (#1187; before, the heroes left and the
  // room stayed open on every player's map)
  function fogLifted(was) {
    const undo = {};
    for (const m of visibleMaps()) { const g = fogCells(m), n = g.w * g.h, a = fogDecode(was[m.id], n), b = a && (fogDecode((st.board.fog || {})[m.id], n) || new Uint8Array(n)); if (!a) continue;
      const ch = []; a.forEach((x, i) => { if (x && !b[i]) ch.push(i); }); if (ch.length) undo[m.id] = { n, ch, v: 1 }; }
    return undo;
  }
  // one call for the lot; the top bar's ↶ then takes the whole group back off the map (Remove's way back, #538 job 2:
  // the server's history has no "placed" entry). At most 60 tokens on a board (board_utils.js MAX_TOKENS)
  function groupPut(put, what, want, back) {   // back: what else its Undo puts back (a Hidden enemy's Hidden)
    if (!put.length) { toast('{{plain:board.tray.noRoom}}', 'bad'); return; }
    if ((st.board.tokens || []).length + put.length > 60) { toast('{{plain:board.tray.full}}', 'bad'); return; }
    const was = st.isDm && put.some(t => t.k === 'c') ? Object.assign({}, st.board.fog) : null;
    return layout({ place: put }).then(ok => { if (!ok) return;
      const lit = was && fogLifted(was);
      const run = () => layout({ remove: put.map(t => t.id) }).then(ok => { if (!ok) return; if (lit) roomUndo(lit); if (back) back(); toast('{{plain:board.tray.backInTray what=' + what + '}}'); }), mine = putBack = { what, run };
      // the toast's own Undo (#1026: a tablet has no Ctrl+Z), the same step as ↶; nothing once something else came after
      undoEl = undoToast(want > put.length ? '{{plain:board.tray.someLeft n=' + put.length + ' left=' + (want - put.length) + '}}' : put.length === 1 ? '{{plain:board.tray.placedOne name=' + what + '}}' : '{{plain:board.tray.placed n=' + put.length + '}}',
        () => { if (putBack === mine) step('undo'); }); paintBar(); });
  }
  // Place everyone (#864): the party left of the view's middle, every unplaced enemy that isn't Hidden right of it, in
  // one call (one Undo). "The view" is what's on screen now, clear of the rail
  async function placeAll() {
    putStop();
    const on = new Set((st.board.tokens || []).map(t => t.id)), chars = st.members.filter(m => !on.has(m.character)), foes = st.fight ? (st.fight.copies || []).filter(c => !on.has(c.id) && visOf(c) !== 'h') : [];
    if (!isTablet()) await Promise.all(chars.filter(m => !st.chars[m.character]).map(m => readSheet(m.character).catch(() => {})));
    const rail = $('#bbar'), left = rail && innerWidth >= 600 ? rail.getBoundingClientRect().right : 0, my = innerHeight / 2, off = (innerWidth - left) / 4, busy = busyNow();
    // on a map (#1026): a quarter in from each side of the part of it on screen, so both groups stand on it
    let a = toWorld(left + off, my), b = toWorld(innerWidth - off, my); const mid = toWorld((left + innerWidth) / 2, my), m = mapNear(mid.x, mid.y);
    if (m) { const r = rectOf(m), p = toWorld(left, 0), q = toWorld(innerWidth, innerHeight), x0 = Math.max(r.x, Math.min(p.x, q.x)), x1 = Math.min(r.x + r.w, Math.max(p.x, q.x)), [l, w] = x1 > x0 ? [x0, x1 - x0] : [r.x, r.w];
      a = { x: l + w / 4, y: mid.y }; b = { x: l + w * 3 / 4, y: mid.y }; }
    const heroes = chars.filter(m => !(st.hidSeats && st.hidSeats.has(m.character)));
    if (heroes.length && fogAt(a)) {   // the enemies now, the party where the DM taps (#1187); its Undo takes the enemies back too
      const all = '{{plain:board.tray.all}}', foe = cluster(foes.map(c => trayToken('f', c.id)), b.x, b.y, busy); if (foe.length) await groupPut(foe, all, foes.length);
      putAsk((x, y) => { const w = toWorld(x == null ? innerWidth / 2 : x, y == null ? innerHeight / 2 : y), first = putBack;
        const left = heroes.filter(m => !st.board.tokens.some(t => t.id === m.character)); if (!left.length) return;   // (placed another way while this waited)
        groupPut(cluster(left.map(m => trayToken('c', m.character)), w.x, w.y), all, left.length, first && foe.length && first.what === all ? () => layout({ remove: foe.map(t => t.id) }) : null); }); return; }
    groupPut(cluster(heroes.map(m => trayToken('c', m.character)), a.x, a.y, busy).concat(cluster(foes.map(c => trayToken('f', c.id)), b.x, b.y, busy)), '{{plain:board.tray.all}}', heroes.length + foes.length);
  }
  // place a party character or an enemy from the tray: where it was dropped, or the middle of the screen, on the nearest
  // free spot inside the map; ↶ or the toast's Undo takes it back (#1026)
  async function place(kind, id, sx, sy, sure) {
    putStop(); const on = () => (st.board.tokens || []).some(t => t.id === id); if (sure && on()) return;   // (placed by another screen while this one waited)
    if (kind === 'c' && sx == null && !sure && fogAt(toWorld(innerWidth / 2, innerHeight / 2))) { putAsk((x, y) => place(kind, id, x, y, true)); return; }
    if (kind === 'c' && !st.chars[id] && !isTablet()) await readSheet(id);   // its speed, when the DM may read that sheet
    const w = toWorld(sx == null ? innerWidth / 2 : sx, sy == null ? innerHeight / 2 : sy), what = info({ k: kind, id }).name;
    const put = back => groupPut(cluster([trayToken(kind, id)], w.x, w.y), what, 1, back);
    // a Hidden enemy (#263) put on the map is revealed there (an ambush): shown as Bloodied/down, then placed (the server
    // refuses to place a Hidden copy)
    const c = kind === 'f' && st.fight && (st.fight.copies || []).find(x => x.id === id);
    if (c && visOf(c) === 'h') { if (!cluster([trayToken(kind, id)], w.x, w.y).length) { put(); return; }
      fightChange(id, x => { delete x.vis; }).then(ok => { if (ok) { put(() => fightChange(id, x => { x.vis = 'h'; })); toast('{{plain:board.tray.revealed name=' + String(c.name || '?') + '}}'); } }); return; }
    put();
  }

  // ── Clicks ──────────────────────────────────────────────────────────────────────────────────────────────
  // a tool picked on the rail (Walls, Draw, Reveal here…) ends the wait for a hero's place: the next tap is the tool's (#1187)
  addEventListener('click', e => { if (st.put && e.target.closest && e.target.closest('#bbar')) putStop(); }, true);
  function onClick(e) {
    const b = e.target.closest('button,[data-act]'); if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (b.closest('#bpop')) { if (popOwn || !e.detail) popAct(act, b); return; }
    switch (act) {
      case 'fit': setFollow(false); fit(); drawGrid(); break;
      case 'all': setFollow(false); showAll(); drawGrid(); break;
      case 'goto': goTo(b); break;
      case 'follow': setFollow(!st.follow); break;
      case 'ribbon': ls.set(RIB_KEY, !ribbonOn()); paintRibbon(); break;
      case 'ribbon-go': ribbonGo(b.dataset.id); break;
      case 'foesout': foesOutGo(); break;
      case 'askyes': closeAsk(true); break;
      case 'askno': closeAsk(false); break;
      case 'selbox': st.selBox = !st.selBox; selBar(); break;   // #347
      case 'selclear': selClear(); break;
      case 'undo': step('undo'); break;
      case 'turnback': tbStep(-1); break;
      case 'turnnext': tbStep(1); break;
      case 'redo': step('redo'); break;
      case 'lock': layout({ locked: !st.board.locked }).then(ok => ok && toast(st.board.locked ? '{{plain:board.msg.lockedNow}}' : '{{plain:board.msg.unlockedNow}}')); break;
      case 'maps': openPanel('maps'); break;
      case 'tablet': openPanel('tablet'); break;
      case 'linkmake': linkDo('/api/board/link'); break;
      case 'linkend': linkDo('/api/board/link/end'); break;
      case 'linkendone': linkEndOne(b.dataset.link); break;
      case 'linkkind': L.kind = b.dataset.kind === 'spectator' ? 'spectator' : ''; L.code = ''; paintPanel(); break;
      case 'grid': openPanel('grid'); break;
      case 'cover': openPanel('cover'); break;
      case 'fog': openPanel('fog'); break;
      case 'fogtool': st.fogTool.add = b.dataset.add === '1'; ls.set('dt-board-fog-tool', st.fogTool); paintPanel(); break;
      case 'fogshape': st.fogTool.rect = b.dataset.rect === '1'; ls.set('dt-board-fog-tool', st.fogTool); paintPanel(); break;
      case 'fogsize': st.fogTool.size = [1, 2, 4].includes(+b.dataset.n) ? +b.dataset.n : 2; ls.set('dt-board-fog-tool', st.fogTool); paintPanel(); break;
      case 'fogall': fogWhole(b.dataset.v === '*'); break;
      case 'revealm': { const id = b.dataset.map, n = +b.dataset.m; if (REVEAL_M.includes(n)) revealSend(id, Object.assign({}, revealOf(id), { m: n })); break; }
      case 'coveradd': addCover(b.dataset.sh); break;
      case 'covercol': {
        const k = b.dataset.col; if (!COVER_COLS.includes(k)) break;
        st.coverCol = k; ls.set(COVER_KEY, k);
        const sel = (st.board.covers || []).find(c => c.id === st.coverSel);
        if (sel && sel.col !== k) { sel.col = k; drawCovers(); coverSend({ op: 'edit', id: sel.id, col: k }); }
        paintPanel(); break;
      }
      case 'coverdel': if (st.coverSel) removeCover(st.coverSel); break;
      case 'closepanel': closePanel(); paintBar(); break;
      case 'join': openJoin(); break;
      case 'pickmap': { const f = $('#bfile'); if (f) { f.value = ''; f.click(); } break; }
      case 'corners': st.mode = 'corners'; st.corners = []; paintPanel(); paintBar(); break;
      case 'cornersoff': st.mode = 'grid'; st.corners = []; paintPanel(); paintBar(); break;
      case 'gridsave': { const g = G(); layout({ grid: { sq: g.sq, ox: g.ox, oy: g.oy, show: g.show, t: GR.type(g) } }).then(ok => { if (ok) { toast('{{plain:board.grid.saved}}'); closePanel(); } }); break; }
      case 'mapsel': if (st.lineup !== b.dataset.id) { st.lineup = ''; if (st.mode === 'corners') st.mode = 'maps'; } st.mapSel = b.dataset.id; paintPanel(); drawAll(); break;
      case 'lineup': st.lineup = st.mapSel = b.dataset.id; st.mode = 'maps'; paintPanel(); drawAll(); applyView(); loupeWarm(); break;
      case 'lineupdone': st.lineup = ''; st.mode = 'maps'; st.corners = []; paintPanel(); paintBar(); drawAll(); break;
      case 'mapcorners': st.mode = 'corners'; st.corners = []; paintPanel(); paintBar(); drawAll(); break;
      case 'mapcornersoff': st.mode = 'maps'; st.corners = []; paintPanel(); paintBar(); drawAll(); break;
      case 'maphide': { const m = st.maps.find(x => x.id === b.dataset.id); if (m) layout({ maps: [{ id: m.id, hidden: !m.hidden }] }); break; }
      // deleting takes the map's file, walls and fog for good: it asks first, in the row, as the map's menu does
      case 'mapdel': { st.mapAsk = b.dataset.id; paintPanel(); const k = $('#bpanel [data-act="mapkeep"]'); if (k) k.focus(); break; }
      case 'mapkeep': { const id = st.mapAsk; st.mapAsk = ''; paintPanel(); const k = $('#bpanel [data-act="mapdel"][data-id="' + id + '"]'); if (k) k.focus(); break; }
      case 'mapdelyes': st.mapAsk = ''; dropMap(b.dataset.id); paintPanel(); break;
      case 'ground': ground(b.dataset.id); break;
      case 'choosemap': openPanel('maps');   // an empty map's button: straight to the library, Upload is behind its ← (#1216)
      // falls through
      case 'maplib': st.mapLib = true; mapLib(); paintPanel(); { const n = $('#bmlq'); if (n && !matchMedia('(pointer: coarse)').matches) n.focus({ preventScroll: true }); } break;
      case 'maplibback': st.mapLib = false; paintPanel(); break;
      case 'libpick': libPick(b.dataset.id); break;
      case 'libf': libToggle(b); break;
      case 'libfold': st.libOpen = !st.libOpen; $('#bmlf').hidden = !st.libOpen; $('#bmlc').innerHTML = libCount(); { const f = $('#bmlc [data-act="libfold"]'); if (f) f.focus({ preventScroll: true }); } break;   // the six filter rows, folded: they pushed every map out of view on a phone (#1076)
      case 'libclear': st.libQ = ''; st.libF = null; ls.set(MAPLIB_KEY, null); paintPanel(); break;
      case 'back': e.preventDefault(); goBack(); break;
      case 'fullscreen': fsToggle(); break;
      default:
        if (b.dataset.place && !b._dragged) place(b.dataset.place, b.dataset.id);
        if (b.dataset.group && !b._dragged) placeGroup(b.dataset.group);
        if (b.dataset.placeall) placeAll();
        if (b.dataset.gopen) { const k = b.dataset.gopen; if (trayOpen.has(k)) trayOpen.delete(k); else trayOpen.add(k); paintTray();
          // an opened group's members come into view with its own chip and ▴ still there (#1029): a phone's row slides to the
          // chip; two rows scroll only when the members start under the fold (two frames on: "n more" takes its room first)
          requestAnimationFrame(() => requestAnimationFrame(() => { const box = $('#btray .btrayin'), g = trayOpen.has(k) && box && [...box.querySelectorAll('[data-gopen]')].find(x => x.dataset.gopen === k), grp = g && g.closest('.btgrp'), one = grp && grp.nextElementSibling;
            if (!one) return; const o = box.getBoundingClientRect(), r = grp.getBoundingClientRect(); box.scrollLeft += r.left - o.left; if (one.getBoundingClientRect().bottom > o.bottom + 1) box.scrollTop += r.top - o.top; })); }
    }
  }
  // ── Full screen (#406, Menno 26 Nov: "map mode doesnt have a button to enter / exit full screen?") ──────────────
  // The sheet's button (src/engine/12-header.js fsOk / fsBtn / toggleFullscreen) on the board's top bar, right side; the
  // shared tablet opens this same page, so it has it too. Hidden where a page can't go full screen (iPhone Safari) and in
  // an installed app, but kept while its own full screen is on, so it can be left. No animation (DESIGN.md §3).
  const FS_ICON = {
    on: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    off: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsOk() {
    try {
      if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) return false;
      if (navigator.standalone || (!fsEl() && window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches)) return false;
      return !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    } catch (_) { return false; }
  }
  function fsBtn() {
    if (!fsOk()) return '<span id="bfs" hidden></span>';
    const on = !!fsEl(), lab = on ? '{{attr:board.top.leaveFullScreen}}' : '{{attr:board.top.fullScreen}}';
    return '<button type="button" class="btn bfs" id="bfs" data-act="fullscreen" aria-pressed="' + on + '" aria-label="' + lab + '" title="' + lab + '">' + (on ? FS_ICON.off : FS_ICON.on) + '</button>';
  }
  function fsToggle() {
    const de = document.documentElement;
    try {
      const p = fsEl() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (de.requestFullscreen || de.webkitRequestFullscreen).call(de);
      if (p && p.catch) p.catch(() => {});
    } catch (_) { /* not allowed here */ }
  }
  // the button, Esc or the browser's own exit: swap the icon and label (focus stays on it)
  const fsChange = () => { const b = $('#bfs'); if (!b) return; const f = document.activeElement === b; b.outerHTML = fsBtn(); if (f && $('#bfs')) $('#bfs').focus({ preventScroll: true }); };
  document.addEventListener('fullscreenchange', fsChange);
  document.addEventListener('webkitfullscreenchange', fsChange);
  // Where ← goes: the sheet that opened this board (dt-board-back on this device), else the DM screen for this
  // table's DM, else the sheet of your character here (the Join QR scanned again by a seated player, #1216), else the home page. paintBack() names it on the button (QA 26 Nov, #17: a DM who opened the board
  // from the DM screen saw "← Sheet").
  function backTo() {
    const back = ls.get('dt-board-back');
    if (back && back.t === TID && typeof back.u === 'string' && /^\/(?!\/)[a-z0-9/_-]*$/i.test(back.u)) return { u: back.u, t: '{{plain:board.top.sheet}}' };   // never "//host": another site (#391)
    if (st.isDm) return { u: '/dm?table=' + encodeURIComponent(TID), t: '{{plain:board.top.dmScreen}}' };
    const r = st.mine && st.chars[st.mine] && st.chars[st.mine].rec;
    return r && r.ddb_id ? { u: (r.handle ? '/' + encodeURIComponent(r.handle) : '') + '/' + r.ddb_id, t: '{{plain:board.top.sheet}}' } : { u: '/', t: '{{plain:board.top.home}}' };
  }
  function goBack() { location.href = backTo().u; }
  function paintBack() { const a = $('.bback'), b = backTo(); if (!a) return; a.href = b.u;
    const w = document.createElement('span'); w.className = 'bbl'; w.textContent = b.t; a.replaceChildren('← ', w); }   // (the words: hidden on a crowded small phone, web/board.css #861)
  // the tray: a press and drag puts the token where it's dropped (a ghost follows the finger). A finger sliding
  // sideways scrolls the tray instead (touch-action: pan-x on .btitem, #394; the browser then cancels the pointer), so
  // on touch only a drag that goes more up or down than sideways lifts a token
  function trayDrag(e) {
    const it = e.target.closest('.btitem'); if (!it || !st.live) return;
    const sx = e.clientX, sy = e.clientY; let ghost = null;
    it._dragged = false;
    const mv = ev => {
      if (ev.pointerId !== e.pointerId || (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8)) return;
      if (!ghost && ev.pointerType === 'touch' && Math.abs(ev.clientY - sy) < Math.abs(ev.clientX - sx)) return;
      if (!ghost) { ghost = it.cloneNode(true); ghost.classList.add('ghost'); document.body.appendChild(ghost); it._dragged = true; }
      ghost.style.transform = 'translate(' + (ev.clientX - 20) + 'px,' + (ev.clientY - 20) + 'px)';
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;   // (another finger)
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (ghost) { ghost.remove(); if (ev.type === 'pointerup' && !ev.target.closest('#btray,#bbar')) { if (it.dataset.group) placeGroup(it.dataset.group, ev.clientX, ev.clientY); else if (it.dataset.place) place(it.dataset.place, it.dataset.id, ev.clientX, ev.clientY); }
        setTimeout(() => { it._dragged = false; }, 0); }
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  // ── The screen stays awake while the board is open (#287, Menno 19 Nov) ─────────────────────────────────────
  // A tablet in the middle of the table mustn't sleep mid-fight. The Screen Wake Lock is taken when the board opens,
  // let go when the page is hidden (the browser drops it then anyway) and taken again when it comes back. Where the
  // browser has no wake lock, or refuses one (battery saver), nothing happens and nothing is said.
  let wake = null, waking = false;
  async function keepAwake() {
    if (wake || waking || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    waking = true;
    try { const w = await navigator.wakeLock.request('screen'); wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); }
    catch (_) { wake = null; }
    waking = false;
    if (wake && document.visibilityState !== 'visible') letSleep();   // hidden while it was being taken
  }
  function letSleep() { const w = wake; wake = null; if (w) w.release().catch(() => {}); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (st.started) keepAwake(); } else letSleep(); });

  // ── Start ───────────────────────────────────────────────────────────────────────────────────────────────
  function shell() {
    const app = $('#board');
    // the top bar and the rail stand before the map in the page, so Tab reaches Home and the tools before every token
    // (#1076: 20 tokens came first); z-index keeps them over it (web/board.css)
    app.innerHTML = '<header class="btop"><a class="btn bback" href="/" data-act="back">← <span class="bbl">{{board.top.sheet}}</span></a><div class="btitle"><h1 id="bname"></h1><p id="bround" class="small" hidden></p><p id="bmove" class="small bmove" hidden></p></div>'
      + '<span id="bconn" class="bconn" role="status" hidden>{{board.top.reconnecting}}</span>'
      // top right, apart from the rail (#538): the movement mode, the save state, Undo and Redo, then full screen
      + '<div id="bcl" class="bcl"><span id="bmode" class="bmode" role="status"></span>'
      // (Editing the map and Done before the strip: the cluster grows to the left, so Next turn keeps its place, #1334)
      + '<span id="bedit" class="bedit" role="status" hidden>{{board.edit.chip}}</span><button type="button" class="bb bdone" id="bdone" title="{{attr:board.edit.doneLong}}" aria-label="{{attr:board.edit.doneLong}}" hidden><span aria-hidden="true">✓</span><span class="blab">{{board.edit.done}}</span></button>'
      // the DM's turn strip (#863): the round, Back and Next turn; its message and the DM Tools line under it
      + '<div id="bturnbar" class="bturnbar" role="group" aria-label="{{attr:board.turnbar.label}}" hidden><div class="btbrow"><span class="btbround" aria-live="polite"></span>'
      + '<button type="button" class="bb" data-act="turnback" aria-label="{{attr:board.turnbar.backLong}}" title="{{attr:board.turnbar.backLong}}"><span aria-hidden="true">‹</span><span class="blab">{{board.turnbar.back}}</span></button>'
      + '<button type="button" class="bb btbnext" data-act="turnnext"><span class="blab">{{board.turnbar.next}}</span><span aria-hidden="true">›</span></button></div>'
      + '<div class="btbnotes"><p class="btbmsg small" role="status" hidden></p><p class="btbfoe small" hidden>{{board.turnbar.foe}}</p></div></div>'
      + '<span id="bsave" class="bsave small" role="status" aria-live="polite"></span>'
      + '<button type="button" class="bb" id="bundo" data-act="undo" aria-keyshortcuts="Control+Z" disabled><span aria-hidden="true">↶</span><span class="blab">{{board.bar.undo}}</span></button>'
      + '<button type="button" class="bb" id="bredo" data-act="redo" aria-keyshortcuts="Control+Shift+Z" disabled><span aria-hidden="true">↷</span><span class="blab">{{board.bar.redo}}</span></button>'
      + fsBtn() + '</div></header>'
      + '<nav id="bbar" class="bbar" aria-label="{{attr:board.bar.label}}">'
      + '<button type="button" class="bb" data-act="fit"><span aria-hidden="true">⤢</span><span class="blab">{{board.bar.fit}}</span></button>'
      + '<button type="button" class="bb" id="bfollow" data-act="follow" aria-pressed="false"><span aria-hidden="true">◎</span><span class="blab">{{board.bar.follow}}</span></button>'
      + '<button type="button" class="bb" data-act="all"><span aria-hidden="true">▣</span><span class="blab">{{board.bar.showAll}}</span></button>'
      + '<button type="button" class="bb" id="bribbtn" data-act="ribbon" aria-pressed="false"><span aria-hidden="true">👥</span><span class="blab">{{board.bar.ribbon}}</span></button>'
      + '<button type="button" class="bb" id="bgoto" data-act="goto" hidden><span aria-hidden="true">➜</span><span class="blab">{{board.bar.goTo}}</span></button>'
      + '<button type="button" class="bb" id="btabbtn" data-act="tablet" aria-pressed="false"><span aria-hidden="true">📺</span><span class="blab">{{server.boardLink.button}}</span></button>'
      + '<button type="button" class="bb" id="bjoinbtn" data-act="join" aria-pressed="false" hidden><span aria-hidden="true">📲</span><span class="blab">{{server.join.barJoin}}</span></button>'
      + '<span class="bdm"><button type="button" class="bb" id="bmapsbtn" data-act="maps" aria-pressed="false"><span aria-hidden="true">🗺️</span><span class="blab">{{board.bar.maps}}</span></button>'
      + '<button type="button" class="bb" id="bgridbtn" data-act="grid" aria-pressed="false"><span aria-hidden="true">▦</span><span class="blab">{{board.bar.grid}}</span></button>'
      + '<button type="button" class="bb" id="bcoverbtn" data-act="cover" aria-pressed="false"><span aria-hidden="true">▨</span><span class="blab">{{board.bar.cover}}</span></button>'
      + '<button type="button" class="bb" id="bfogbtn" data-act="fog" aria-pressed="false"><span aria-hidden="true">🌫️</span><span class="blab">{{board.bar.fog}}</span></button>'
      + '<button type="button" class="bb" id="block" data-act="lock" aria-pressed="false"><span aria-hidden="true">🔒</span><span class="blab">{{board.bar.lock}}</span></button></span>'
      + '</nav>'
      + '<div id="bstage" class="bstage" role="region" aria-label="{{attr:board.stage}}"><div id="bworld" class="bworld"><div id="bpaper" class="bpaper"></div><div id="bmaps"></div><div id="bgrid" class="bgrid"></div><div id="bcovers" class="bcovers"></div><div id="bfog" class="bfog" aria-hidden="true"></div><div id="bcards" class="bcards"></div><div id="bfx" class="bfx" aria-hidden="true"></div><div id="btokens"></div><div id="bfxtop" class="bfx" aria-hidden="true"></div></div></div>'
      + '<p id="blocknote" class="blocknote" hidden>{{board.msg.lockedNote}}</p>'
      + '<div id="bask" class="bask card" role="dialog" aria-labelledby="basktext" hidden><p id="basktext"></p><div class="baskbtns"><button type="button" class="btn" data-act="askno">{{board.turn.cancel}}</button><button type="button" class="btn primary" data-act="askyes" id="baskyes"></button></div></div>'
      + '<div id="bribbon" class="bribbon" role="group" aria-label="{{attr:board.ribbon.label}}" hidden></div>'
      + '<button type="button" id="bfoesout" class="btn bfoesout" data-act="foesout" hidden><span></span><span class="bfoarr" aria-hidden="true">→</span></button>'
      + '<div id="bempty" class="bempty" hidden></div>'
      + '<div id="btray" class="btray" hidden></div>'
      + '<div id="btoasts" class="btoasts" aria-live="polite"></div>'
      + '<section id="bpanel" class="bpanel" hidden></section>'
      + '<section id="bpop" class="bpop" role="dialog" aria-modal="false" hidden></section>'
      + '<input type="file" id="bfile" accept="image/jpeg,image/png,image/webp" hidden>';
    paintBack();
    const s = stage();
    s.addEventListener('pointerdown', onDown); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
    s.addEventListener('wheel', onWheel, { passive: false });
    s.addEventListener('dragover', e => { if (st.isDm) e.preventDefault(); });
    s.addEventListener('drop', e => { if (!st.isDm) return; e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) upload(f); });
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', e => { if (e.key === ' ') fogSpace = false; });
    s.addEventListener('contextmenu', onContext);   // the menu (#538 job 2); in Fog the right button drags the map
    document.addEventListener('input', e => {
      if (e.target.id === 'bsq' && st.gridDraft) { const sq = +e.target.value, g = st.gridDraft; g.sq = sq; g.ox = Math.min(g.ox, sq - 1); g.oy = Math.min(g.oy, sq - 1); $('#bsqv').textContent = sq; drawGrid(); drawTokens(); }
      else if (e.target.id === 'bshow' && st.gridDraft) { st.gridDraft.show = e.target.checked; drawGrid(); }
      else if (e.target.id === 'bgt' && st.gridDraft) { st.gridDraft.t = e.target.value; drawGrid(); drawTokens(); paintReach(); paintPanel(); }   // (#480: Save sends it)
      else if (e.target.dataset.scale) { const m = st.maps.find(x => x.id === e.target.dataset.scale); if (m) { m.scale = Math.max(0.05, +e.target.value / 100); drawMaps(); drawGrid(); const lab = e.target.parentElement.querySelector('.num'); if (lab) lab.textContent = Math.round(m.scale * 100) + ' %'; } }
      else if (e.target.id === 'bpamt' && st.pop) st.pop.amt = e.target.value;
      else if (e.target.id === 'bpname' && st.pop) st.pop.nm = e.target.value;
      else if (e.target.id === 'bmlq') { st.libQ = e.target.value; paintLib(); }
    });
    document.addEventListener('change', e => { if (e.target.id === 'brcodm') { setCodm(e.target.value); return; }
      const rvd = e.target.dataset || {};   // Reveal around heroes (#358): on or off, and whether darkvision counts
      if (rvd.reveal) { revealSend(rvd.reveal, e.target.checked ? revealOf(rvd.reveal) : null); return; }
      if (rvd.revealdv) { revealSend(rvd.revealdv, Object.assign({}, revealOf(rvd.revealdv), { dv: e.target.checked })); return; } if (e.target.dataset && e.target.dataset.scale) { const m = st.maps.find(x => x.id === e.target.dataset.scale); if (m) layout({ maps: [{ id: m.id, scale: m.scale }] }); } });
    $('#bfile').addEventListener('change', e => upload(e.target.files[0]));
    $('#btray').addEventListener('pointerdown', trayDrag);
    // the tray's height, so toasts stand above it when it has two rows (#1029)
    if (window.ResizeObserver) { const tr = $('#btray'); new ResizeObserver(() => document.body.style.setProperty('--trayh', tr.offsetHeight + 'px')).observe(tr);
      const cd = $('.btitle'); new ResizeObserver(() => document.body.style.setProperty('--cardh', cd.offsetHeight + 'px')).observe(cd); }   // (the title card's height, for the notes under it, #1334)
    // #862 (the #857 audit, M7): a turned tablet or phone (portrait ↔ landscape) or a big resize (the width by a fifth or
    // more) refits like Fit; Follow me keeps following. A height change alone (a phone's keyboard) never refits.
    let lastW = innerWidth, lastH = innerHeight;
    addEventListener('resize', () => {
      const big = ((innerWidth > innerHeight) !== (lastW > lastH) && innerWidth !== lastW) || Math.abs(innerWidth - lastW) >= lastW / 5;
      lastW = innerWidth; lastH = innerHeight;
      if (st.follow && myToken()) followMe(false); else if ((big && !st.zLock) || mapGone()) { cancelAnimationFrame(fling); openView(); drawGrid(); }   // (a DM follows nothing, #1171; and the grid's lines for the new zoom, #865)
      if (st.pop) { paintPop(); if (big) popClear(st.pop.id, null); } trayMore(); });   // (turned: the card's token shows beside it again, #1171)
  }
  function fail(msg) { const app = $('#board'); app.innerHTML = '<div class="bfail card"><p>' + msg + '</p><p><a class="btn" href="/">{{board.fail.home}}</a></p></div>'; }

  // This device's ☰ → Roll animations choice (the sheet keeps it per character, in '<pack>-ui-<D&D Beyond id>'; DESIGN
  // §3): the board follows the choice made on your own character's sheet, else Normal. The token slide's length goes
  // with it (Quick 180 ms, Normal 250, Slow 300: interface motion stays ≤ 300 ms).
  const SLIDE_MS = { quick: 180, normal: 250, slow: 300 };
  function motion() {
    let speed = 'normal';
    try {
      const t = myToken(), ch = t && st.chars[t.id], did = ch && ch.rec && ch.rec.data && ch.rec.data.id;
      if (did != null) for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
        if (k && k.endsWith('-ui-' + did)) { const u = ls.get(k) || {};
          speed = SLIDE_MS[u.rollSpeed] ? u.rollSpeed : u.longRolls === true ? 'slow' : u.longRolls === false ? 'quick' : 'normal'; break; } }
    } catch (_) { /* storage blocked: Normal */ }
    document.documentElement.style.setProperty('--b-slide', SLIDE_MS[speed] + 'ms');
    return { speed, reduce: REDUCE.matches };
  }

  // ── The public surface (#253): the only way animations (#239) and phase 2's effects reach the board ─────────
  window.BOARD = Object.freeze({
    stickerPress: (down, stop) => { sticker = { down, stop }; },   // web/board-scenes.js (#1230)
    geom: Object.freeze({ sqToWorld: (x, y) => sqToWorld(+x || 0, +y || 0), toWorld: (sx, sy) => toWorld(+sx || 0, +sy || 0),
      snap: (wx, wy, sz) => snap(+wx || 0, +wy || 0, +sz || 1), get sq() { return G().sq; }, get type() { return gType(); },
      toScreen: (wx, wy) => toScreen(+wx || 0, +wy || 0), delta: (dx, dy) => wd(+dx || 0, +dy || 0) }),
    view: Object.freeze({ get: () => ({ x: st.view.x, y: st.view.y, z: st.view.z, r: st.view.r || 0 }),
      // minis mode (#478, web/board-minis.js): set the view (a quarter turn r 0–3 and zoom z, with world (cx, cy) at
      // screen (sx, sy)), lock the zoom (a number) or free it (null), and the follow switch (off while it's on)
      set: v => { if (!v || typeof v !== 'object') return; if (v.r != null) st.view.r = ((Math.round(+v.r) % 4) + 4) % 4;
        if (v.cx != null) { placeAt(+v.sx || 0, +v.sy || 0, +v.cx || 0, +v.cy || 0, clampZ(+v.z || st.view.z)); }
        else if (v.x != null) { st.view.x = +v.x || 0; st.view.y = +v.y || 0; st.view.z = clampZ(+v.z || st.view.z); }
        applyView(!!v.glide); drawGrid(); },
      lock: z => { st.zLock = z > 0 && z < 50 ? +z : null; },
      follow: on => setFollow(!!on),
      on: fn => { if (typeof fn !== 'function') return () => {}; viewSubs.add(fn); return () => viewSubs.delete(fn); } }),
    fx: Object.freeze({ on: fxOn, emit: (type, d) => { if (typeof type === 'string' && /^[a-z][a-z0-9:-]{0,31}$/.test(type)) fxEmit(type, d); } }),
    state: stateCopy,
    walls: () => ({ tl: st.board ? st.board.tlights : {}, doors: st.board ? st.board.doors : {}, maps: st.maps }),   // web/board-walls.js (#525)
    // {speed: 'quick' | 'normal' | 'slow', reduce}: the Roll animations choice and reduced motion (#239)
    motion,
    // a token's button, for flourishes that move the token itself (a shake, a tilt): animate only the individual
    // translate, rotate and scale properties, never its transform (that's where the board puts it)
    tokenEl: id => (typeof id === 'string' && /^[a-z0-9]{1,20}$/i.test(id) ? document.querySelector('.btok[data-id="' + id + '"]') : null),
    // phase 2 (#257): the effects layer's route calls and toasts go through the board (answer taken in at once)
    send: body => fxSend(body && typeof body === 'object' ? body : {}),
    toast: (text, kind) => toast(String(text || ''), kind === 'bad' ? 'bad' : ''),
    dist,   // metres → "30 ft" or "9 m", in the account's units (#980)
    metric,
    errText,   // a failed call's message for a toast: the server's reason (under 500), else "didn't go through" (#525)
    // the marks (#343, web/board-draw.js): a mark's colour ("dm", "tablet" or a character id, as its token's ring),
    // the pointer seam (one handler: {active(), down(e, tokenId), move(e), up(e), cancel(), hold(sx, sy)}) and the
    // live-only route and topic of this table (server/board_live.go)
    ring: id => id === 'dm' ? '#B3261E' : ringOf(String(id || '')),
    pointer: h => { tool = h && typeof h.down === 'function' ? h : null; toolPid = null; },
    // the right-click and long-press menu (#538 job 2): add(fn) — fn({sx, sy, w: world point, q: in squares, el}) returns
    // {title, items: [{t, run, h}]} for its thing under the pointer, {also: [items]} for the map's own menu, or null; at(sx, sy, el, touch) opens it there (a
    // part's own long press); removed(what, run) keeps a removal's way back for the next Undo and says so
    menu: Object.freeze({ add: fn => { if (typeof fn === 'function') menuParts.push(fn); }, at: (sx, sy, el, touch) => menuAt(+sx || 0, +sy || 0, el || null, !!touch),
      removed: (what, run) => { if (typeof run === 'function') removed(String(what || ''), run); },
      gone: (what, run) => gone(String(what || ''), run) }),   // for what the server's Undo holds too (a wall): the toast's button only
    draw: Object.freeze({
      send: body => pb.send('/api/board/live', { method: 'POST', body: Object.assign({}, body && typeof body === 'object' ? body : {}, { table: TID }) }),
      read: () => pb.send('/api/board/live/' + TID, { method: 'GET' }),
      on: cb => (typeof cb === 'function' ? pb.realtime.subscribe('dt/draw/' + TID, cb) : Promise.resolve(() => {})),
      guest: () => !!(pb.authStore.record && pb.authStore.record.collectionName === 'board_guests'),
    }),
    // #346: "Ask for saves" on a spell area (web/board-fx.js's bar): who may, and the form
    mayAsk: id => mayAsk(id), ask: id => askOpen(id),
  });

  (async () => {
    if (!ID.test(TID)) { fail('{{board.fail.noTable}}'); return; }
    // back here after sign-in: the whole address, ?t= (/board?t=…) and #place=… (the sheet's Place on board) too (#396)
    const here = () => location.pathname + location.search + location.hash;
    if (!pb.authStore.isValid && isTablet()) { screenOut(); return; }   // a screen's session ran out: the code page, not sign-in
    if (!pb.authStore.isValid) { location.href = '/?next=' + encodeURIComponent(here()); return; }
    st.me = pb.authStore.record.id;
    { const c = ls.get(COVER_KEY); st.coverCol = COVER_COLS.includes(c) ? c : 'night'; }
    shell();
    if (window.BoardRoles && window.BoardRoles.isSpectatorRec(pb.authStore.record)) { st.role = 'spectator'; window.BoardRoles.spectator(); }   // a stream's board: no controls (#292)
    const v = ls.get(VIEW_KEY);
    try { await readTable(); await readBoard(); }
    catch (e) {
      if (isTablet() && refused(e)) { await new Promise(r => setTimeout(r, 2000)); try { await boardRead(); location.reload(); } catch (e2) { if (refused(e2)) screenOut(); else fail('{{board.fail.offline}}'); } return; }
      if (e && (e.status === 404 || e.status === 403)) { dropCopies([]); fail('{{board.fail.notYours}}'); return; }
      if (e && e.status === 401) { location.href = '/?next=' + encodeURIComponent(here()); return; }
      fail('{{board.fail.offline}}'); return;
    }
    st.live = navigator.onLine; st.started = true;
    // a bring this page hasn't seen (fa) and under a minute old fits once the maps are read, below (#696)
    const f0 = st.board.focus, bring0 = !!f0.at && f0.at > ((v && +v.fa) || 0) && Date.now() - f0.at < FOCUS_MS;
    focusSeen = f0.at || 0;
    st.follow = v && typeof v.follow === 'boolean' ? v.follow : phone();
    listen();
    addEventListener('dt-recheck', async () => { try { await readBoard(); await readMaps(); await readChars(); await readFight(); drawAll(); paintPop(); if (st.panel === 'tablet') linkStatus(); } catch (_) {} });   // a press without an answer (sw-register.js onceSend)
    if (isTablet()) { setInterval(screenLook, 6000); document.addEventListener('visibilitychange', screenLook); }
    const fileToken = () => (Date.now() - st.fileTokenAt < TOKEN_MS ? st.fileToken : '');   // the board's own while fresh (handouts, scenes)
    if (window.BoardHandouts) window.BoardHandouts.mount({ tid: TID, pb, toast, shrink: shrinkPic, isDm: () => st.isDm && !st.coDm, tablet: isTablet(), fileToken,
      busy: () => !!(st.dragging || pan || pinch || toolPid !== null) });   // (the co-DM: not the handouts set-up, #292)   // handouts (#339, web/board-handouts.js)
    if (window.BoardCards) window.BoardCards.mount({ tid: TID, pb, board: () => st.board && st.board.id, isDm: () => st.isDm, ownDm: () => st.isDm && !st.coDm, fileToken, editing, asset: p => (ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p), link: isTablet(), stream: SPEC,
      mine: () => st.mine, mineName: () => (st.members.find(m => m.character === st.mine) || {}).name || '' });   // cards on the map (#697, web/board-cards.js)
    if (window.BoardScenes) window.BoardScenes.mount({ tid: TID, pb, toast, shrink: shrinkPic, asset: p => (ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p), isDm: () => st.isDm && !st.coDm, tablet: isTablet(), stickers: () => (st.board && st.board.stickers) || [],   // scenes and stickers (#344, web/board-scenes.js)
      fileToken, take: (b, fogged) => takeBoard(b, { quiet: true, own: true, fogged }), readMaps, readFight });
    { const av = p => (ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p), l = document.createElement('link'), sc = document.createElement('script'); l.rel = 'stylesheet'; l.href = av('/board-walls.css'); document.head.appendChild(l); sc.src = av('/board-walls.js'); sc.onload = () => { if (window.BoardWalls) window.BoardWalls.mount({ pb, tid: TID, toast, shrink: shrinkPic, readMaps, take: (b, fogged) => takeBoard(b, { quiet: true, own: true, fogged }) }); }; document.head.appendChild(sc); }   // walls, doors and light (#481, web/board-walls.js)
    await readMaps(); await readChars(); await readFight(); await readFeed();
    // the view as this device left it (the board keeps its place when you switch to the sheet and back), else fit
    if (v && Number.isFinite(v.z) && v.z > 0) { st.view = { x: v.x + (innerWidth - (v.w || innerWidth)) / 2, y: v.y + (innerHeight - (v.h || innerHeight)) / 2, z: clampZ(v.z), r: st.view.r || 0 }; applyView(); }
    else openView();
    if (st.follow) followMe(false);
    if (bring0) showFocus(f0);
    motion(); drawAll();
    document.body.classList.add('ready'); frameActive(); drawMaps();   // (the maps' pictures: only now, for this view, #692)
    if (window.BoardMinis) window.BoardMinis.mount();   // minis mode's button, and back into it on a reload (#478, web/board-minis.js)
    keepAwake();
    if (!TABLET) linkStatus();   // a link of this player's still waiting for its screen: the Allow cards come back (#292)
  })();
})();
