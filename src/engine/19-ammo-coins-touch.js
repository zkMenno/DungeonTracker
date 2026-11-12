/* ============================================================================
   §19 AMMO, COINS, TOUCH AND KEYBOARD
   The quiver card (arrows, recovery) and the purse (coin buttons, the amount box, change-making), plus page-wide
   input polish: press feedback that survives a repaint, and on-screen keyboard handling on phones.
   Defines: paintAmmo, coinKind/coinNeed, coinValue, fmtGp, METAL, coinSvg, paintCoins, coinUse, toggleCoinUse, pickCoin, spendCoins,
   gainCoins, quickCoin, coinAmt, coinLog, makeChange, isField, blurField; at load it adds the touch and key listeners
   and the mouse-hover descriptions (#hovertip).
   Uses: S, save, normalizeState, COINS, ARROW_N, arrowsLeft (§03), D, DATA (§02), SIG_W (§09), paintRes (§10).
   Coin amounts live in S.coins ({pp, gp, ep, sp, cp}); COINS rows are [key, name, value in copper].
   ============================================================================ */

// ── Quiver ─────────────────────────────────────────────────────────────────────────────────────────────────
// Draw the quiver card in #ammobox: arrows left with ± buttons, fired since the last pickup, Recover (half of what
// was fired), and D&D Beyond's count at the last sync. msg is an optional line of feedback (plain text).
// 20 arrows per equipped quiver (at least one).
function paintAmmo(msg){
  const box = $('#ammobox'); if (!box) return;
  const quivers = DATA.inventory.filter(i => i.name === 'Quiver' && i.equipped).length || 1;
  const cap = quivers * 20, back = Math.floor((S.fired||0) / 2);
  const ddb = DATA.inventory.filter(i => /Arrow/.test(i.name)).map(i => i.qty).join(' + ');
  box.innerHTML = '<div class="cardhead"><h2><span class="emo" aria-hidden="true">🪶</span>{{sheet.ammo.quiver}}</h2><span class="small muted">'+quivers+' quiver'+(quivers>1?'s':'')+' {{sheet.ammo.roomFor n='+cap+'}}</span></div>'
    + '<div class="ammo"><div class="coin c-arrows"><span class="cn">{{sheet.ammo.arrows}}</span><span class="cv num">'+arrowsLeft()+'</span>'
    + '<div class="cstep"><button class="iconbtn" data-inv="'+esc(ARROW_N)+'" data-d="-1" aria-label="{{attr:sheet.ammo.spend1Arrow}}">−</button><button class="iconbtn" data-inv="'+esc(ARROW_N)+'" data-d="1" aria-label="{{attr:sheet.ammo.add1Arrow}}">+</button></div></div>'
    + '<div class="ammoinfo"><p style="margin:0">{{sheet.ammo.firedSinceLastPickup}} <b class="num">'+(S.fired||0)+'</b></p>'
    + '<button class="btn small" data-act="recover"'+(back ? '' : ' disabled')+'>'+(back ? (back>1 ? '{{sheet.ammo.recoverMany n='+back+'}}' : '{{sheet.ammo.recoverOne n='+back+'}}') : '{{sheet.ammo.recoverNone}}')+'</button>'
    + '<p class="small muted" style="margin:0">{{sheet.ammo.afterAFightA}}</p></div></div>'
    + (msg ? '<p class="small" style="margin:8px 0 0">'+esc(msg)+'</p>' : '')
    + (arrowsLeft() > cap ? '<p class="small muted" style="margin:8px 0 0">{{sheet.ammo.thatSMoreThan}}</p>' : '')
    + '<p class="small muted" style="margin:8px 0 0">{{sheet.ammo.ddbLists ddb='+esc(ddb)+' n='+D.ammo+' weapon='+(SIG_W && SIG_W.ranged ? '{{sheet.ammo.theWeapon name='+esc(SIG_W.name.toLowerCase())+'}}' : '{{sheet.ammo.aRangedWeapon}}')+'}}</p>';
}

// ── Purse ──────────────────────────────────────────────────────────────────────────────────────────────────
// coinKind: the coin the amount box spends or adds. coinNeed: {k, n} while a payment waits for "Pay using change".
let coinKind = 'gp', coinNeed = null;
// The total value of a purse in copper.
const coinValue = c => COINS.reduce((t,[k,,v]) => t + (c[k]||0)*v, 0);
// Copper → "12.5 gp" (up to two decimals, a trailing 0 dropped).
const fmtGp = cp => { const g = cp/100; return (Number.isInteger(g) ? g : g.toFixed(2).replace(/0$/,'')) + ' gp'; };
// Gradient colours per denomination (highlight, body, edge) for the coin icons.
const METAL = {pp:['#F4F6F8','#C9CED6','#6E7682'], gp:['#FFF1B8','#E2B04A','#7E5812'], ep:['#F6F0CC','#CFC48A','#6E6538'], sp:['#FFFFFF','#C3C9D1','#636B76'], cp:['#F8CDA8','#C2703D','#62300F']};
// A small coin icon as SVG: a struck coin with a milled rim and an anchor, in the metal of k. The gradient id
// includes the size, so icons of different sizes on one page don't share (and clash over) a gradient.
function coinSvg(k, size){
  const m = METAL[k] || METAL.gp, id = 'cg-'+k+'-'+(size||22);
  return '<svg class="coinico" width="'+(size||22)+'" height="'+(size||22)+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
    + '<defs><radialGradient id="'+id+'" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="'+m[0]+'"/><stop offset=".55" stop-color="'+m[1]+'"/><stop offset="1" stop-color="'+m[2]+'"/></radialGradient></defs>'
    + '<circle cx="12" cy="12" r="11" fill="url(#'+id+')" stroke="'+m[2]+'" stroke-width="1"/>'
    + '<circle cx="12" cy="12" r="8.3" fill="none" stroke="'+m[2]+'" stroke-opacity=".6" stroke-width=".9" stroke-dasharray="1.1 1.3"/>'
    + '<g fill="none" stroke="'+m[2]+'" stroke-width="1.4" stroke-linecap="round" stroke-opacity=".85"><circle cx="12" cy="7.4" r="1.3"/><path d="M12 8.7V17.4M9.6 10.4h4.8M8 14.6q1 3 4 3t4-3"/></g></svg>';
}
// Repaint the purse card in #coinbox: a tile per coin (gp, sp, cp always; pp and ep only when you have some) with
// −1 +1 −5 +5 buttons, the amount box with Spend / Gain, the "pay using change" offer, a message line and the last
// five coin moves. msg is plain text (escaped here).
function paintCoins(msg){
  if (typeof paintCarry === 'function') paintCarry();   // coins weigh something too (§11)
  const box = $('#coinbox'); if (!box) return;
  // which coins show: the ones this character's table uses (☰-free: the "Coins in use" row under the purse, kept per
  // character on this device in ui.coinUse; gold, silver and copper until chosen) plus any coin the character holds,
  // so money never hides (Menno, 8 Nov: Henry's table uses three coins, AppTester-03 all five)
  const use = coinUse(), shown = COINS.filter(([k]) => use.includes(k) || S.coins[k]);
  if (!shown.some(([k]) => k === coinKind)) coinKind = 'gp';
  const kname = COINS.find(c=>c[0]===coinKind)[1];
  const step = (k, n, d) => '<button class="iconbtn" data-act="coinstep" data-c="'+k+'" data-d="'+d+'" aria-label="'+(d<0?'{{attr:sheet.coins.spend}} ':'{{attr:sheet.coins.gain}} ')+Math.abs(d)+' '+n.toLowerCase()+'">'+(d<0?'−':'+')+Math.abs(d)+'</button>';
  // the head (Menno, 8 Nov evening): the title with the "Coins in use" button on its right, and "worth … in total" on
  // the left under the title's line (on a phone, where title and button don't fit side by side, the button sits on
  // the right of the "worth" line instead: CSS .coinhead). The button opens a pop-up of toggles, one per coin; one the character holds stays
  // on (its amount would vanish otherwise). Tapping outside closes it (§20).
  box.innerHTML = '<div class="cardhead coinhead"><h2><span class="emo" aria-hidden="true">💰</span>{{sheet.coins.pursePlunder}}</h2>'
    + '<details class="coinuse"><summary class="small">'+coinSvg('gp', 16)+'{{sheet.coins.inUse}}</summary><div class="coinpop"><div class="chips">'+COINS.map(([k,n]) => { const held = (S.coins[k]||0) > 0, on = use.includes(k) || held;
        return '<button type="button" class="chip toggle'+(on?' on':'')+'" data-act="coinuse" data-c="'+k+'" aria-pressed="'+on+'"'+(held?' disabled title="{{attr:sheet.coins.inUseHeld}}"':'')+'>'+coinSvg(k, 16)+' '+esc(n)+'</button>'; }).join('')
      + '</div><p class="small muted">{{sheet.coins.inUseNote}}</p></div></details>'
    + '<p class="small muted cointotal">{{sheet.coins.worthInTotal coins='+fmtGp(coinValue(S.coins)).replace(' ', '\u00a0')+'}}</p></div>'
    + '<div class="purse">'+shown.map(([k,n]) => '<div class="coin c-'+k+(coinKind===k?' sel':'')+'" data-pick="'+k+'">'
      + '<div class="chead">'+coinSvg(k, 22)+'<button type="button" class="cn term" data-term="'+n+'">'+n+'</button></div>'
      // the amount is the coin's own pick button (a tap anywhere on the card picks it too); not the card itself, which
      // holds buttons of its own (a control inside a control: accessibility audit 31 Oct)
      + '<button type="button" class="cv num cpick" data-act="coinpick" data-c="'+k+'" aria-pressed="'+(coinKind===k)+'" aria-label="{{attr:sheet.coins.tapToPickFor n='+n+' coin='+(S.coins[k]||0)+'}}">'+(S.coins[k]||0)+'</button>'
      + '<div class="cstep">'+step(k,n,-1)+step(k,n,1)+step(k,n,-5)+step(k,n,5)+'</div></div>').join('')+'</div>'
    + '<div class="coinform"><label for="coin-amt" class="amtlabel">'+coinSvg(coinKind, 18)+'<span>{{sheet.coins.amountOf}} <b>'+esc(kname)+'</b></span></label>'
    + '<div class="amtrow"><input id="coin-amt" type="number" inputmode="numeric" enterkeyhint="done" min="1" placeholder="0">'
    + '<button class="btn" data-act="coinspend">{{sheet.coins.spend2}}</button><button class="btn" data-act="coingain">{{sheet.coins.gain2}}</button></div></div>'
    + (coinNeed ? '<div class="coinwarn">{{sheet.coins.youOnlyHave n='+(S.coins[coinNeed.k]||0)+' coin='+coinNeed.k+'}} <button class="btn small" data-act="coinchange">{{sheet.coins.payUsingChange n='+coinNeed.n+' coin='+coinNeed.k+'}}</button></div>' : '')
    + '<p class="small muted" id="coinmsg" style="margin:8px 0 0">'+(msg ? esc(msg) : '{{sheet.coins.tapACoinTo}}')+'</p>'

    + (S.coinLog && S.coinLog.length ? '<ul class="coinlog">'+S.coinLog.slice(-5).reverse().map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>' : '');
}
// The coins this character's table uses (keys, in COINS order): ui.coinUse[character id] on this device, else gold,
// silver and copper. toggleCoinUse flips one (a held coin stays shown anyway) and repaints the purse.
function coinUse(){ const v = ui.coinUse && ui.coinUse[DATA.id]; const ks = COINS.map(c => c[0]);
  return Array.isArray(v) ? v.filter(k => ks.includes(k)) : ['gp','sp','cp']; }
function toggleCoinUse(k){
  if (!COINS.some(c => c[0] === k)) return; const now = coinUse(), next = now.includes(k) ? now.filter(x => x !== k) : now.concat(k);
  ui.coinUse = Object.assign({}, ui.coinUse, { [DATA.id]: COINS.map(c => c[0]).filter(x => next.includes(x)) }); saveUi();
  const open = !!document.querySelector('#coinbox .coinuse[open]'); paintCoins(); if (open) { const d = document.querySelector('#coinbox .coinuse'); if (d) d.open = true; }
  const b = document.querySelector('#coinbox [data-act="coinuse"][data-c="'+k+'"]'); if (b) b.focus();
}
// Pick the coin the amount box spends or adds. Repaints the purse, keeping what was typed in the amount box.
function pickCoin(k){ if (coinKind === k) return; coinKind = k; coinNeed = null; const v = ($('#coin-amt')||{}).value; paintCoins(); const i = $('#coin-amt'); if (i && v) i.value = v; }
// Spend n coins of kind k. Not enough of that coin but enough money in total: offer "Pay using change" (coinNeed);
// the payment itself then happens in makeChange. Not enough money at all: say so.
function spendCoins(k, n){
  if ((S.coins[k]||0) < n) {
    const need = n * COINS.find(c=>c[0]===k)[2];
    if (coinValue(S.coins) < need) { coinNeed = null; return paintCoins('{{plain:sheet.coins.notEnoughMoneyThat need='+fmtGp(need)+' have='+fmtGp(coinValue(S.coins))+'}}'); }
    coinNeed = {k, n}; return paintCoins();
  }
  S.coins[k] -= n; coinLog('−'+n+' '+k); coinNeed = null; save(); paintRes(); return paintCoins('{{plain:sheet.coins.spent n='+n+' coin='+k+'}}');
}
// Add n coins of kind k, log it and save.
function gainCoins(k, n){ S.coins[k] = (S.coins[k]||0) + n; coinLog('+'+n+' '+k); coinNeed = null; save(); paintRes(); return paintCoins('{{plain:sheet.coins.added n='+n+' coin='+k+'}}'); }

// The ±1 buttons on a coin tile (d > 0 gains, else spends). Spending a coin you're out of breaks the smallest
// bigger coin you have into change, one step at a time, and notes it in the log. Electrum is never made as change.
function quickCoin(k, d){
  if (!S.coins) S = normalizeState(S);
  const name = COINS.find(c=>c[0]===k)[1].toLowerCase();
  if (d > 0) { S.coins[k] = (S.coins[k]||0) + 1; coinLog('+1 '+k); save(); paintRes(); return paintCoins('{{plain:sheet.coins.gained1 coin='+name+'}}'); }
  let note = '';
  if (!(S.coins[k] > 0) && k === 'ep') return paintCoins('{{plain:sheet.coins.noElectrumLeft}}');
  if (!(S.coins[k] > 0)) {
    // break the smallest bigger coin step by step: pp→10 gp, gp→10 sp, ep→5 sp, sp→10 cp
    const v = COINS.find(c=>c[0]===k)[2], down = {pp:['gp',10], gp:['sp',10], ep:['sp',5], sp:['cp',10]};
    const bigger = COINS.filter(c => c[2] > v && S.coins[c[0]] > 0).sort((x,y)=>x[2]-y[2])[0];
    // no single bigger coin, but enough together (3 electrum for 1 gold): pay from the whole purse and count out the
    // change, as the amount box does (edge-case hunt, 1 Nov 2026: it said "no coins left")
    if (!bigger) { if (!makeChange(k, 1)) return paintCoins('{{plain:sheet.coins.noCoinsLeftTo}}');
      coinLog('−1 '+k); coinNeed = null; save(); paintRes(); return paintCoins('{{plain:sheet.coins.paidFromPurse coin='+name+'}}'); }
    let cur = bigger[0];
    while (cur !== k) { const [to, n] = down[cur]; S.coins[cur] -= 1; S.coins[to] = (S.coins[to]||0) + n; cur = to; if (COINS.find(c=>c[0]===cur)[2] < v) break; }
    note = ' {{plain:sheet.coins.broke1IntoChange coin='+bigger[0]+'}}';
  }
  S.coins[k] -= 1; coinLog('−1 '+k+note); coinNeed = null; save(); paintRes(); paintCoins('{{plain:sheet.coins.spent1}} '+name+note+'.');
}
// Read the amount box: a whole number ≥ 1 (and the keyboard closes), or 0 with the box focused so you can type one.
// A fraction (2.5 gp) says coins come whole instead of quietly paying 2 (edge-case hunt, 1 Nov 2026).
function coinAmt(){ const i = $('#coin-amt'), v = String((i && i.value) || '').trim(), n = Number(v);
  if (v && Number.isFinite(n) && n > 0 && !Number.isInteger(n)) { paintCoins('{{plain:sheet.coins.wholeCoins}}'); return 0; }
  if (!Number.isInteger(n) || n < 1) { if (i) i.focus(); return 0; } blurField(); return n; }
// Add a line to the coin log in S (keeps the last 20; the card shows five). The caller saves.
function coinLog(t){ S.coinLog = (S.coinLog || []).concat(t).slice(-20); }
// Pay n coins of kind k from the whole purse and recount what's left: platinum is kept where possible, the rest is
// counted out as gold, silver and copper (electrum becomes 0). Returns false, changing nothing, if it's not enough.
// The caller saves and logs.
function makeChange(k, n){
  let total = coinValue(S.coins) - n * COINS.find(c=>c[0]===k)[2];
  if (total < 0) return false;
  // keep platinum where possible, then count the rest out as gold, silver and copper
  const pp = Math.min(S.coins.pp || 0, Math.floor(total/1000)); let rest = total - pp*1000;
  const gp = Math.floor(rest/100); rest -= gp*100; const sp = Math.floor(rest/10); rest -= sp*10;
  S.coins = {pp, gp, ep:0, sp, cp:rest}; return true;
}

// ── Touch feedback ─────────────────────────────────────────────────────────────────────────────────────────
// Press feedback that survives a repaint: buttons get .pressing on pointerdown and keep it at least MIN ms. Many taps
// redraw their own button (coins, HP, pips), so if the pressed element is gone we find its twin by its data-*
// attributes and flash that instead.
(() => {
  let held = null, t0 = 0, sig = null;   // the pressed element, when, and its selector
  const MIN = 160;
  // A selector that finds the same button after a repaint: all its data-* attributes (except the list index
  // data-i / data-r), or its id. null when it has neither.
  const signature = el => { const d = el.dataset || {}; const keys = Object.keys(d).filter(k => !/^(i|r)$/.test(k)); return keys.length ? keys.map(k => '[data-'+k.replace(/[A-Z]/g, m => '-'+m.toLowerCase())+'="'+CSS.escape(d[k])+'"]').join('') : (el.id ? '#'+CSS.escape(el.id) : null); };
  // show the pressed look on el for ms
  const flash = (el, ms) => { el.classList.add('pressing'); setTimeout(() => el.classList.remove('pressing'), ms); };
  // Pointer up: drop .pressing once MIN ms have passed since the press, or flash the twin if the button was replaced.
  const release = () => {
    if (!held) return; const el = held, s0 = sig, wait = Math.max(0, MIN - (Date.now() - t0)); held = null; sig = null;
    setTimeout(() => {
      if (el.isConnected) { el.classList.remove('pressing'); return; }
      const twin = s0 && document.querySelector(s0); if (twin) flash(twin, 120);
    }, wait);
    // the click handler may repaint right after pointerup: re-check on the next frame too
    requestAnimationFrame(() => { if (!el.isConnected && s0) { const twin = document.querySelector(s0); if (twin && !twin.classList.contains('pressing')) flash(twin, Math.max(120, wait)); } });
  };
  // Pointer down on a button or coin tile: remember it and press it. A glossary word on one line gets .onebox, so its
  // press can scale it without the text reflowing.
  document.addEventListener('pointerdown', e => { const b = e.target.closest && e.target.closest('button,[data-pick]'); if (!b || b.disabled) return; held = b; t0 = Date.now(); try { sig = signature(b); } catch(_) { sig = null; } if (b.classList.contains('term') && !b.classList.contains('onebox') && b.getClientRects().length === 1) b.classList.add('onebox'); b.classList.add('pressing'); }, {passive:true});
  ['pointerup','pointercancel'].forEach(ev => document.addEventListener(ev, release, {passive:true}));
  document.addEventListener('pointerleave', e => { if (e.target === document.documentElement) release(); }, {passive:true});
  // an empty touch listener: iOS Safari only applies :active styles on pages that listen for touches
  document.addEventListener('touchstart', () => {}, {passive:true});
})();

// ── On-screen keyboard ─────────────────────────────────────────────────────────────────────────────────────
// On phones a focused field can leave the page stuck after the keyboard closes. So the header stops being sticky
// while you type (body.typing), a tap outside the field closes the keyboard, and when the keyboard goes away the
// field lets go of focus.
// true for text-like fields (inputs other than checkboxes and radios, textareas, selects)
const isField = el => !!(el && el.matches && el.matches('input:not([type=checkbox]):not([type=radio]),textarea,select'));
// Close the on-screen keyboard by blurring the focused field, if any.
function blurField(){ const a = document.activeElement; if (isField(a)) a.blur(); }
// typing on a touch screen: body.typing unpins the header; it comes back once focus leaves all fields. A field inside
// the header itself (the HP drawer's Amount box, Quick roll's search) keeps the header pinned (body.typinghdr): unpinned,
// with the page scrolled, the header and the field in it jumped up the page under the finger (#75, 12 Nov). The
// bottom tab bar still steps aside for both.
document.addEventListener('focusin', e => { if (isField(e.target) && matchMedia('(pointer:coarse)').matches) {
  document.body.classList.add('typing'); document.body.classList.toggle('typinghdr', !!e.target.closest('.top')); } });
document.addEventListener('focusout', e => { if (isField(e.target)) setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('typing', 'typinghdr'); }, 60); });
// a tap outside the focused field (and not on a label) closes the keyboard
document.addEventListener('touchstart', e => {
  const a = document.activeElement;
  if (isField(a) && !isField(e.target) && !(e.target.closest && e.target.closest('label'))) {
    // keep the field focused when the tap is a button that reads it (Spend, Add note…); it blurs itself after
    if (e.target.closest && e.target.closest('button')) return;
    a.blur();
  }
}, {passive:true, capture:true});
// the visible area grows by more than 120 px: the keyboard went away, so the field lets go too
if (window.visualViewport) {
  let vh = visualViewport.height;
  visualViewport.addEventListener('resize', () => {
    const h = visualViewport.height;
    if (h - vh > 120) blurField();          // keyboard closed: release the field
    vh = h;
  });
}
// Enter in a number box closes the keyboard instead of submitting anything; in the HP drawer's amount box it applies
// Damage, the drawer's main use in combat (UX review P7, 8 Nov 2026: type, Enter, done); an empty box stays as it is
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target || !e.target.matches || !e.target.matches('input[type=number]')) return;
  e.preventDefault();
  const dmg = e.target.id === 'hpamt' && document.querySelector('#hpedit [data-act="dmg"]');
  if (dmg) { if (e.target.value !== '') dmg.click(); return; }
  e.target.blur();
});
// coin tiles are radio buttons: Enter or Space picks one (and keeps focus on it after the repaint)
document.addEventListener('keydown', e => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t && t.dataset && t.dataset.pick) { e.preventDefault(); pickCoin(t.dataset.pick); const n = document.querySelector('[data-pick="'+t.dataset.pick+'"]'); if (n) n.focus(); } });

// ── Hover descriptions ───────────────────────────────────────────────────────────────────────────────────────
// With a mouse (Menno, 8 Nov: "the select button of a dice set has no description; none of the buttons do"), any
// button, link or fold-out whose name isn't already its visible text gets a small description after a short pause:
// its aria-label (what a screen reader says), else its title. The native title is held back while ours shows, so
// the two never stack. Only on devices that hover (pointer:fine); touch screens never see it. Plain text only
// (textContent). Goes on a scroll, a click, a key or the pointer leaving.
(() => {
  if (!matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  let tip = null, on = null, timer = 0, held = null;
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
  const textOf = el => { const v = clean(el.getAttribute('aria-label') || el.dataset.tip || el.getAttribute('title')); if (!v) return '';
    const shown = clean(el.textContent); return shown && (shown === v || shown.toLowerCase().includes(v.toLowerCase())) ? '' : v; };
  const hide = () => { clearTimeout(timer); if (tip) tip.hidden = true; if (on && held != null) { on.setAttribute('title', held); } held = null; on = null; };
  const show = el => { const t = textOf(el); if (!t) return;
    if (!tip) { tip = document.createElement('div'); tip.id = 'hovertip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    if (el.hasAttribute('title')) { held = el.getAttribute('title'); el.removeAttribute('title'); }
    tip.textContent = t; tip.hidden = false; const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)), y = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
  document.addEventListener('mouseover', e => { const el = e.target.closest && e.target.closest('button,a[href],summary,[role="button"],[data-act]');
    if (el === on) return; hide(); if (!el || el.disabled && !el.title) return; on = el; timer = setTimeout(() => { if (on === el) show(el); }, 450); });
  document.addEventListener('mouseout', e => { if (on && (!e.relatedTarget || !on.contains(e.relatedTarget))) hide(); });
  ['scroll', 'pointerdown', 'keydown'].forEach(k => addEventListener(k, hide, { capture: true, passive: true }));
})();
