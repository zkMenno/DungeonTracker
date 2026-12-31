/* ============================================================================
   §23d TREASURE CHESTS — the DM's chest on your sheet (web app; #297; spec: project doc claude/treasure-chests-spec.md
   rev 3; routes: server/pb_hooks/chests.pb.js; the DM's side: web/dm-chests.js)
   Menno: "the DM fills a chest … players open it together … makes loot a shared table moment." At a table (§23's
   SR.table) the owner's sheet listens to the table's chests (window.SHEET.chests, web/sheet-boot.js: the server's ping
   dt/chests/<table>, then GET /api/chests). A placed chest shows as a card above the tabs' content: closed (its name and
   Open), then, once anyone at the table opens it, a short opening (under 300 ms, none with reduced motion) and its
   contents. A tap on an item takes one (one of a stack), a tap again puts it back; everyone's picks show live, a Hidden
   character's as "Taken". Nothing reaches the sheet here: the DM's Hand out writes the items (accepted DM gifts and
   their added items) and the coins into the play record on the server, and the sheet picks them up through its normal
   load and sync (§21, §11 giftsLoad). After Hand out the card says so in one line until the page is left.
   The card is above the tabs, so a player who has scrolled down gets a short message with Open, on every tab (#1236).
   Opening and picking need a connection (the server checks stock and the share mode in one transaction).
   Defines: CH, chListen, chCard, chPaint. Relies on: SR, srActive (§23), window.SHEET.chests, esc, $ (§2), gearToast,
   giftsLoad (§11), reduceMotion (§4), backLayers (§24). Called from srListen (§23) whenever the table changes; drawn by render (§13).
   ============================================================================ */
// var, not const: render() (§13) draws the card's box and may run before this section has
var CH = { table: '', list: [], first: true, unsub: null, busy: false, anim: new Set(), done: new Set(), look: new Set() };
// the table this sheet rolls to changed (or was just found): listen to its chests instead
function chListen(){
  const api = window.SHEET.chests, want = api && srActive() ? SR.table.id : '';
  if (want === CH.table) return;
  if (CH.unsub) { try { CH.unsub(); } catch (_) {} CH.unsub = null; }
  CH.table = want; CH.list = []; CH.first = true; CH.anim.clear(); CH.done.clear(); chPaint();
  if (want) CH.unsub = api.watch(want, list => { if (CH.table === want) chTake(list); }, () => srOff(want));
}
// a fresh list (or one chest from a route's answer): placed → open plays the opening, a chest handed out while this
// page watched keeps its one line, and the gifts are read again (their added items come with the play record)
function chTake(list){
  const was = new Map(CH.list.map(c => [c.id, c.state]));
  let handed = false;
  // new to this page: just placed (a DM's or co-DM's own sheet knew it as a draft), or still closed when the page came back scrolled down
  const fresh = list.filter(c => (was.get(c.id) || 'draft') === 'draft' && (c.state === 'placed' || (c.state === 'open' && !CH.first)));
  list.forEach(c => { const w = was.get(c.id); if (CH.first || !w) return;
    if (w === 'placed' && c.state === 'open' && !reduceMotion()) CH.anim.add(c.id);
    if (w !== 'done' && c.state === 'done') { CH.done.add(c.id); handed = true; } });
  CH.list = list; CH.first = false; chPaint();
  if (handed && typeof giftsLoad === 'function') giftsLoad();
  fresh.forEach(c => chTell(c.id));
}
// ── A chest whose card is out of sight (#1236): "New chest: Bandit loot", with Open, on every tab ──
// It waits for an open window (a tap there would open the chest behind it) and for another note's Undo.
const chEl = id => [...document.querySelectorAll('#chestbox .chestcard')].find(x => x.dataset.chest === id);
function chInSight(el){
  const r = el.querySelector('.chhead').getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));   // (not under the sticky header either)
}
function chTell(id){
  const c = CH.list.find(x => x.id === id), el = chEl(id), dk = $('#dock');
  if (!c || !el || (c.state !== 'placed' && c.state !== 'open')) return;   // handed out or gone while this waited
  if (backLayers() > (dk && !dk.hidden ? 1 : 0) || document.querySelector('.geartoast.hasundo')) return setTimeout(chTell, 1000, id);
  if (!chInSight(el)) gearToast('{{plain:gear.chest.news name='+c.name+'}}', () => chGo(id), '{{plain:gear.chest.open}}');
}
// its Open: to the card, and open it unless someone did already
function chGo(id){
  const el = chEl(id); if (!el) return;
  el.querySelector('.chhead').scrollIntoView({ block: 'center' });   // (its name, not the card: twenty items are taller than a phone)
  const b = el.querySelector('.chopen'); if (b) b.click();
}
const chOne = c => chTake(CH.list.map(x => x.id === c.id ? c : x));
const chOnline = () => navigator.onLine;
// one item row: its name with "×3" for a stack, who took it, tap to take, tap again to put back
function chItem(c, e){
  const picks = c.picks.filter(p => p.i === e.i), mine = picks.some(p => p.mine), nm = String((e.item || {}).name || '');
  const name = e.gone || !nm ? '{{gear.chest.gone}}' : esc(nm) + (e.qty > 1 ? '&nbsp;<span class="chqty">×' + e.qty + '</span>' : '');
  const who = picks.map(p => p.who ? esc(p.who) : '{{gear.chest.taken}}').join(', ');
  // the share mode's limit (One each: yours is taken; Choose N: the party's picks are used) turns the others off too
  const full = c.mode === 'each' ? c.picks.some(p => p.mine) : c.mode === 'choose' && c.picks.length >= c.n;
  const off = !chOnline() || CH.busy || e.gone || (!mine && (!(e.left > 0) || full));
  const lbl = mine ? '{{attr:gear.chest.putBack item=' + esc(nm) + '}}' : '{{attr:gear.chest.take item=' + esc(nm) + '}}';
  return '<li><button type="button" class="chitem' + (mine ? ' mine' : '') + '" data-ch="pick" data-id="' + esc(c.id) + '" data-i="' + e.i + '" aria-pressed="' + mine + '"'
    + (off ? ' disabled' : '') + (e.gone ? '' : ' aria-label="' + lbl + '"') + '><span class="chname">' + name + '</span>'
    + (who ? '<span class="chwho">' + who + '</span>' : '') + '</button>' + chWhat(c, e, nm) + '</li>';
}
// what the item does (#1193), folded under its row, so nobody has to ask the DM before taking it; none without a text
function chWhat(c, e, nm){
  const t = e.gone ? '' : String((e.item || {}).text || '').trim(); if (!t) return '';
  const k = c.id + ':' + e.i, on = CH.look.has(k);
  return '<button type="button" class="chlook" data-ch="look" data-id="' + esc(c.id) + '" data-i="' + e.i + '" aria-expanded="' + on + '" aria-label="{{attr:gear.chest.whatOf item=' + esc(nm) + '}}">{{gear.chest.what}}</button>'
    + (on ? '<p class="chtext">' + esc(t) + ((e.item || {}).more || t.length >= 259 && !/[.!?)]$/.test(t) ? '…' : '') + '</p>' : '');
}
// the share mode in plain words, with what's left of a Choose N
function chMode(c){
  if (c.mode === 'each') return '{{gear.chest.modeEach}}';
  if (c.mode === 'party') return '{{gear.chest.modeParty}}';
  const left = Math.max(0, c.n - c.picks.length);
  return '{{gear.chest.modeChoose n=' + c.n + ' left=' + left + '}}';
}
const chCoins = co => COINS.map(([k]) => k).filter(k => (co || {})[k] > 0).map(k => co[k] + ' ' + k).join(', ');
function chHtml(c){
  if (c.state === 'done') return '<p class="chdone" role="status"><span class="emo" aria-hidden="true">💰</span> {{gear.chest.handedOut name=' + esc(c.name) + '}}</p>';
  const open = c.state === 'open', net = chOnline();
  const head = '<div class="chhead"><h2><span class="emo" aria-hidden="true">💰</span><span class="chtitle">' + esc(c.name) + '</span></h2>'
    + (open ? '' : '<button type="button" class="btn primary chopen" data-ch="open" data-id="' + esc(c.id) + '"' + (net && !CH.busy ? '' : ' disabled') + '>{{gear.chest.open}}</button>') + '</div>';
  const body = open ? '<div class="chbody"><p class="chmode">' + chMode(c) + '</p><ul class="chitems">' + (c.items || []).map(e => chItem(c, e)).join('') + '</ul>'
    + (chCoins(c.coins) ? '<p class="chcoins">{{gear.chest.coins coins=' + esc(chCoins(c.coins)) + '}}</p>' : '') + '</div>'
    : '<p class="chmode">{{gear.chest.closed}}</p>';
  return '<section class="card chestcard' + (CH.anim.has(c.id) ? ' opening' : '') + '" data-chest="' + esc(c.id) + '">' + head + body
    + (net ? '' : '<p class="chnet">{{gear.chest.offline}}</p>') + '</section>';
}
// every chest this sheet shows: placed, open, and the ones handed out while this page watched
function chCard(){
  if (!CH || !CH.table) return '';
  return CH.list.filter(c => c.state === 'placed' || c.state === 'open' || (c.state === 'done' && CH.done.has(c.id))).map(chHtml).join('');
}
function chPaint(){
  const el = $('#chestbox'); if (!el) return;
  // a repaint (someone else's pick) keeps the keyboard where it was
  const a = document.activeElement, d = a && el.contains(a) ? a.dataset : null;
  el.innerHTML = chCard(); CH.anim.clear();   // the opening plays once
  if (d) { const n = [...el.querySelectorAll('[data-ch="' + d.ch + '"]')].find(x => x.dataset.id === d.id && x.dataset.i === d.i); if (n) n.focus({ preventScroll: true }); }
}
// a route's refusal in words: offline (no answer) or the server's own message
const chErr = e => e && e.unsure ? '{{plain:common.once.unsure}}' : !e || !e.status ? '{{plain:gear.chest.offline}}' : String(e.message || '') || '{{plain:gear.gift.failed}}';
async function chDo(b){
  const api = window.SHEET.chests, c = CH.list.find(x => x.id === b.dataset.id);
  if (!api || !c) return;
  if (b.dataset.ch === 'look') {   // only on this screen: works offline too
    const k = c.id + ':' + b.dataset.i; if (!CH.look.delete(k)) CH.look.add(k);
    return chPaint(); }
  if (CH.busy) return;
  if (!chOnline()) return gearToast('{{plain:gear.chest.offline}}');
  const i = +b.dataset.i, on = b.dataset.ch === 'pick' ? !c.picks.some(p => p.i === i && p.mine) : null;
  CH.busy = true;
  let r = null;
  try { r = b.dataset.ch === 'open' ? await api.open(c.id) : await api.pick(c.id, i, on); } catch (e) { gearToast(chErr(e)); }
  CH.busy = false;
  if (r && r.chest) chOne(r.chest); else chPaint();
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#chestbox [data-ch]'); if (b && !b.disabled) chDo(b); });
// the buttons follow the connection
addEventListener('online', chPaint); addEventListener('offline', chPaint);
