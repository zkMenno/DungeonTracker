// ── §6c My own dice: the player rolls real dice and types what they show ───────────────────────────────────
// A third way to roll, next to Automatic and Throw it yourself (§6b): ☰ → Customise → Dice rolling → "My own dice"
// (ui.rolling = 'own', this device). Every roll then asks for the numbers first: one box per die it needs (2d6 → two
// boxes labelled d6; advantage or disadvantage → two d20 boxes; a d100 one box, 1 to 100), checked against the die's
// size. The app does the rest of the maths and shows the usual result card. "🎲 Roll for me" (or Escape) lets the app
// roll that one instead.
// Why here and not in each flow: every roll in the app already goes through one of two calls of §23, afterShared
// (veiled cards: attacks, damage, checks, saves, spells, Quick roll, free rolls, hit dice, companions) and withRoll
// (immediate rolls: rerolls, riders, boosts, heals, potions, the class flows), which already accept numbers from
// somewhere else (the table's server). Those two ask ownAsk() first when this is on, so every flow gets typed numbers
// the same way it gets the server's, with no flow of its own changed. A flow can also ask for one roll by hand
// whatever the setting (withRoll's opt.own: the surge steps' "✍️ I rolled physical dice", §8c).
// At a table (shared rolling, §23): typed numbers go to the table marked 🎲 real dice (map mode decision 5, Menno 18 Nov;
// §23 ownSend after done() here). The server checks each against its die and adds them up itself; offline, or without an
// answer in 4 s, they stay on the player's own sheet and the card says so (srMark, srv.own).
// The dice animation is skipped for typed numbers (the dice were real): fx() (§5) checks ownFx.
// Defines: ownOn, ownFx, ownAsk, ownArm, ownTake, mineBtn.
// Uses: ui (§3), esc, $ (§2), srActive, SR, localRoll (§23, at run time), reduceMotion (§4). Styles: the "My own dice" block in src/app.css.

// True when this device asks for the player's own dice on every roll
const ownOn = () => ui.rolling === 'own';
// True while a typed result is handed to its flow: the fx() started from there plays no dice (§5)
let ownFx = false;
// Asks waiting their turn (a second roll while the entry is open, e.g. a rider added by a flow): one entry at a time
const ownQueue = [];
let ownOpen = null;
// The boxes a spec needs: [{g (its group), s (sides), i}]. With advantage or disadvantage the first group (one d20)
// gets two boxes, as a localRoll() would roll two.
function ownBoxes(spec){
  const out = [];
  (spec.dice || []).forEach((g, gi) => { const n = gi === 0 && spec.mode ? 2 : g.n; for (let i = 0; i < n; i++) out.push({ g: gi, s: g.s, i }); });
  return out;
}
// A typed value for a die with s sides: a whole number from 1 to s, or null. On a d100 "0" / "00" is 100 (percentile
// dice show 00 + 0 for a hundred).
function ownVal(txt, s){
  const t = String(txt == null ? '' : txt).trim(); if (!/^\d{1,3}$/.test(t)) return null;
  let v = +t; if (s === 100 && v === 0) v = 100;
  return v >= 1 && v <= s ? v : null;
}
// The typed values → a result in localRoll()'s shape ({vals, d20, srv}); srv.own marks it for the card (srMark), and
// srv.table names the table that didn't get it, when the sheet sits at one.
function ownResult(spec, boxes, vals){
  const out = spec.dice.map(() => []);
  boxes.forEach((b, k) => out[b.g].push(vals[k]));
  let d20 = null;
  if (spec.mode) { const two = out[0]; d20 = { dice: two.slice(), pick: spec.mode === 'adv' ? Math.max(...two) : Math.min(...two) }; out[0] = [two[0]]; }
  const at = typeof srActive === 'function' && srActive();
  return { vals: out, d20, srv: Object.assign({ own: true }, at ? { table: SR.table.name || '{{plain:sheet.shared.yourTable}}' } : {}) };
}
// Shows the entry for a roll: done(result) with the typed numbers, app() if the player lets the app roll instead.
// opt.redo: the entry of the correction "✍️ I rolled physical dice" (§23 ownRedo): its own title and hint, and Cancel (app() keeps the
// app's roll) instead of Roll for me.
function ownAsk(spec, done, app, opt){
  if (ownOpen) { ownQueue.push([spec, done, app, opt]); return; }
  const redo = !!(opt && opt.redo);
  const boxes = ownBoxes(spec);
  if (!boxes.length) return app();   // nothing to type
  // more than 40 dice (the server's own limit for one roll, §23): too many boxes to fill in, so the device rolls them
  // and the card says so (srv.many). Not sent to a table either: the server would refuse that many anyway.
  if (boxes.length > 40) { const res = localRoll(spec); res.srv = { many: true }; return done(res); }
  // where the focus goes back to when the box closes: the control that started the roll (the dock's main button if
  // that one is gone by then)
  const lastFocus = document.activeElement;
  const el = document.createElement('div'); el.className = 'ownask';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ownttl');
  const tip = spec.mode === 'adv' ? '{{rolls.own.adv}}' : spec.mode === 'dis' ? '{{rolls.own.dis}}' : '';
  el.innerHTML = '<div class="owncard"><div class="ownhead"><b id="ownttl">✍️ '+(redo ? '{{rolls.own.redoTitle}}' : '{{rolls.own.title}}')+'</b>'+(spec.label ? '<span class="ownwhat">'+esc(spec.label)+'</span>' : '')+'</div>'
    + '<p class="ownhint">'+(redo ? '{{rolls.own.redoHint}}' : '{{rolls.own.hint}}')+(tip ? ' '+tip : '')+(boxes.some(b => b.s === 100) ? ' {{rolls.own.d100}}' : '')+'</p>'
    + '<div class="owngrid">'+boxes.map((b, k) => '<label class="ownbox"><span class="dc">d'+b.s+'</span>'
      + '<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" enterkeyhint="done" data-k="'+k+'" aria-label="'+esc('{{plain:rolls.own.boxLabel s='+b.s+' n='+(k + 1)+'}}')+'"></label>').join('')+'</div>'
    + '<p class="ownerr" role="alert"></p>'
    + (typeof srActive === 'function' && srActive() ? '<p class="ownnote">{{rolls.own.tableNote}}</p>' : '')
    + '<div class="nextrow"><button type="button" class="btn" data-own="app">'+(redo ? '{{rolls.own.keep}}' : '🎲 {{rolls.own.rollForMe}}')+'</button><button type="button" class="btn primary" data-own="ok">{{rolls.own.use}}</button></div></div>';
  document.body.appendChild(el);
  const inputs = [...el.querySelectorAll('input')], err = el.querySelector('.ownerr');
  ownOpen = el;
  // closes the entry, then hands over (and opens the next waiting one)
  const finish = then => {
    document.removeEventListener('keydown', onKey, true); el.remove(); ownOpen = null;
    const back = lastFocus && lastFocus !== document.body && lastFocus.isConnected ? lastFocus : document.querySelector('#dock .roll button.primary, #dock .roll button.done');
    if (back && back.focus) { try { back.focus({ preventScroll: true }); } catch (_) { /* gone meanwhile */ } }
    then();
    if (ownQueue.length && !ownOpen) { const [s, d, a, o] = ownQueue.shift(); ownAsk(s, d, a, o); }
  };
  // Use these: every box checked; the first wrong one gets the focus and the message says what fits
  const submit = () => {
    const vals = boxes.map((b, k) => ownVal(inputs[k].value, b.s));
    inputs.forEach((x, k) => x.setAttribute('aria-invalid', vals[k] == null ? 'true' : 'false'));
    const bad = vals.findIndex(v => v == null);
    if (bad >= 0) { err.textContent = '{{plain:rolls.own.bad s='+boxes[bad].s+'}}'; inputs[bad].focus(); return; }
    finish(() => { ownFx = true; try { done(ownResult(spec, boxes, vals)); } finally { ownFx = false; } });
  };
  const roll = () => finish(app);
  // A modal box (aria-modal): Tab and Shift+Tab go round its own controls; focus that ended up outside comes back in.
  // Keys typed inside stay inside (the sheet's own shortcuts never see digits typed here): Enter in a box uses the
  // numbers, Escape lets the app roll; typing itself still works (no preventDefault on other keys). Keys aimed
  // elsewhere aren't the box's business (Enter on a page button never submits it).
  const focusables = () => [...el.querySelectorAll('input, button')];
  function onKey(e){
    if (!el.isConnected) return;
    const inside = e.target && el.contains(e.target);
    if (e.key === 'Tab') { const f = focusables(), i = f.indexOf(document.activeElement);
      if (!inside || (e.shiftKey && i <= 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); e.stopPropagation(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
      return; }
    if (!inside) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return roll(); }
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.stopPropagation(); return submit(); }
    e.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);
  // clicks stay inside the entry (the page's delegated handler, §20, never sees them)
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-own]'); if (!b) return; if (b.dataset.own === 'ok') submit(); else roll(); });
  // a typed box clears its own error mark; a full box moves on to the next one (a d20's "1" may still become "12":
  // only when no more digits can fit)
  el.addEventListener('input', e => { const x = e.target; if (!x.matches || !x.matches('input')) return; x.removeAttribute('aria-invalid'); err.textContent = '';
    const b = boxes[+x.dataset.k], v = x.value.trim(); if (/^\d+$/.test(v) && (v.length >= String(b.s).length || +v * 10 > b.s) && b.s !== 100 && inputs[+x.dataset.k + 1]) inputs[+x.dataset.k + 1].focus(); });
  setTimeout(() => { if (inputs[0] && el.isConnected) inputs[0].focus({ preventScroll: true }); }, reduceMotion() ? 0 : 60);
}

// ── One roll by hand (#274 C, Menno 19 Nov: "blend in person and digital, as seamless as possible") ──
// "✍️ I rolled physical dice" sits beside a card's own roll button (Bardic Inspiration, the Concentration and area-save
// cards, §8b). Not on the sheet's rows (#367, Menno 20 Nov: it cluttered every row): a row's tap rolls, and the card
// that shows the result offers the same words once at the bottom to put real dice in its place (§23 ownRedo). A copy of that button's data, each data-x written data-m-x (so nothing that looks for the roll
// button by its data-act or data-hit finds this one first), with data-mine="1". The click handler (§20) arms ownArmed for that
// one press; the roll it starts (withRoll / afterShared, §23) opens this entry, whatever ☰ → Dice rolling says. Any
// other press disarms it, and an armed press that starts no roll within 3 s is forgotten.
let ownArmed = 0;
const ownArm = on => { ownArmed = on ? Date.now() : 0; };
// the roll button's own data, from a "✍️ I rolled physical dice" button's data-m-x (§20 reads it as that button's)
const mineData = ds => Object.fromEntries(Object.entries(ds).filter(([k]) => /^m[A-Z]/.test(k)).map(([k, v]) => [k[1].toLowerCase() + k.slice(2), v]));
const ownTake = () => { const y = !!ownArmed && Date.now() - ownArmed < 3000; ownArmed = 0; return y; };
// the button: attrs are the roll button's own data attributes (its data-act and the rest); what names the roll for
// screen readers. Nothing while My own dice is on (every roll asks already).
// (label: another text after the ✍️, for a choice of two such as a versatile weapon's grips)
const mineBtn = (attrs, what, cls, label) => ownOn() ? '' : '<button type="button" class="btn small mine'+(cls ? ' '+cls : '')+'" data-mine="1" '+attrs.replace(/\bdata-/g, 'data-m-')
  +' aria-label="'+esc('{{plain:rolls.own.mineLabel what='+String(what || '')+'}}')+'">✍️ '+(label || '{{rolls.own.mine}}')+'</button>';

