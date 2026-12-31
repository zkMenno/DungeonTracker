// ── Dungeon Tracker home: Account & Your data tabs (#145) ──────────────────────────────────────────────────
// Split out of web/index.js (joined back into dist/web/index.js at /*__PARTS__*/ by tools/build.js, so the page
// still loads one script and shares index.js's top-level helpers: pb, $, esc, msg, done, secH, isAuto, ss, etc.).
// Covers: Settings (username, units, light/dark), Passwords (eye toggle, first-password prompt, busy/apiErr/askYes),
// Sign-in & security (email, password, linked OAuth logins and linking one (#1083), recent sign-ins, sign out elsewhere), Help, Patreon
// supporter card, and Your data (GDPR JSON export and two-step account deletion).

// ── Account tab → Settings (#874, UX audit A2): username, units and light or dark in one card, first on the tab.
// Each setting has this one place; the ☰ menu's Settings row leads here. Light or dark is this device's dt-mode (as the
// ☰ switch was): the home, DM, help and legal pages wear it, and so do your own sheets until one is picked on a sheet.
const settingsCard = me => `<section class="card" id="settings">${secH('⚙️', '{{home.settings.title}}')}<div class="artspot as-settings">${nameCard(me)}</div>${unitsCard(me)}${modeRow()}</section>`;
// Your username: it's in every sheet link. New accounts get player-xxxxx; while it is, the Characters tab carries a
// one-line nudge (unNudge) leading here.
function nameCard(me) {
  const auto = isAuto(me.username);
  return `<form id="uname" class="setrow" novalidate><h3 class="seth">{{home.account.yourUsername}}</h3>
      <p class="small muted">{{home.account.yourSheetLinksLook}} <code>${esc(location.host)}/<wbr><b id="unpv">${esc(me.username || 'name')}</b>/<wbr>123456789</code>${auto ? ' {{home.account.pickYourOwnBefore}}' : '{{home.account.changingChangesLinks}}'}</p>
      <div class="row"><input name="u" value="${esc(me.username || '')}" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="20" pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{1,18}[a-zA-Z0-9]" aria-label="{{attr:home.account.username}}" required>
      <button class="btn${auto ? ' primary' : ''}">{{home.account.save}} <span class="okmk" aria-hidden="true">✓</span></button></div></form>`;
}
// While the username is still player-xxxxx: one line at the foot of Add a character, its button opening Settings
// with the username box selected (it used to be a whole card on the Characters tab: #874)
const unNudge = me => `<p class="small muted unnudge">{{home.settings.unameNudge name=${esc(me.username || '')}}} <button type="button" class="btn small" id="unnudgego">{{home.settings.unameNudgeGo}}</button></p>`;
// Light or dark on this device (Auto follows the device), in the Settings card; only where the look helper loaded
const modeRow = () => { const K = window.Skin; if (!K) return '';
  const ML = { auto: '{{home.settings.auto}}', light: '{{home.settings.light}}', dark: '{{home.settings.dark}}' };
  return `<div class="setrow" id="modecard"><h3 class="seth" id="modelbl">{{home.settings.lightOrDark}}</h3><p class="small muted">{{home.settings.lightWhat}}</p>
    <div class="pwseg modeseg" role="group" aria-labelledby="modelbl">${Object.entries(ML).map(([m, t]) => `<button type="button" data-tmode="${m}" aria-pressed="${m === K.mode()}">${t}</button>`).join('')}</div></div>`; };
function bindMode() {
  document.querySelectorAll('#modecard [data-tmode]').forEach(b => b.onclick = () => { window.Skin.set(null, b.dataset.tmode);
    document.querySelectorAll('#modecard [data-tmode]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
}
// Saves a new username (the server checks it); the session record is updated so the page shows it at once.
async function saveName(e) {
  e.preventDefault();
  const me = pb.authStore.record, u = e.target.u.value.trim().toLowerCase();
  fieldErr(e.target, '');
  if (u === me.username) return msg('{{plain:home.account.thatSAlreadyYour}}');
  if (!e.target.u.checkValidity()) { e.target.u.focus(); return fieldErr(e.target, '{{plain:server.ddb.usernamesAre320}}'); }
  try { const r = await pb.collection('users').update(me.id, { username: u }); pb.authStore.save(pb.authStore.token, r); msg('{{plain:home.account.savedYourLinksNow name=' + r.username + '}}'); renderHome(); }
  catch (err) { const t = (err && err.response && err.response.data && err.response.data.username && err.response.data.username.message) || netErr(err) || (err && err.message) || '{{plain:home.account.couldnTSaveThat}}';
    if (!e.target.offsetParent) return msg(t, true);   // another tab is open by now: the pop-up
    backTo(e.target.u); fieldErr(e.target, t); }
}

// ── Passwords ──────────────────────────────────────────────────────────────────────────────────────────────
// 👁 show/hide on every password field on screen (added once per field). A MutationObserver on #main runs it after
// every redraw, so new fields get one too.
function peek() {
  document.querySelectorAll('input[type=password]:not([data-peek])').forEach(inp => {
    inp.dataset.peek = '1'; const w = document.createElement('span'); w.className = 'pwwrap'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pwpeek'; b.setAttribute('aria-label', '{{plain:home.account.showPassword}}'); b.textContent = '👁';
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.classList.toggle('on', show); b.setAttribute('aria-label', show ? '{{plain:home.account.hidePassword}}' : '{{plain:home.account.showPassword}}'); };
    w.appendChild(b);
  });
}
new MutationObserver(() => peek()).observe(document.getElementById('main'), { childList: true, subtree: true });
// After a refusal: the focus back in the box it is about, unless the player types in another box by now (on a slow line
// the rest of a password would land in this one, in plain sight). True when the box has it.
function backTo(box) {
  if (box.isConnected && !typingElsewhere(box)) box.focus();
  return document.activeElement === box;
}
function typingElsewhere(box) { const a = document.activeElement; return !!a && !box.contains(a) && (a.matches('input,textarea') || !!a.closest('[role=dialog]')); }   // (or uses an open window)
// Errors in a form show right under its boxes (not as a pop-up at the top or bottom of the page; DESIGN.md §12).
// fieldErr(box, '') hides it.
function fieldErr(box, text) {
  let p = box.querySelector('.pwerr');
  if (!p) { p = document.createElement('p'); p.className = 'pwerr'; p.setAttribute('role', 'alert');
    const row = box.querySelector('.saverow, .authsub'); if (row) row.before(p); else box.appendChild(p); }   // above the Save button
  p.textContent = text || ''; p.hidden = !text;
  if (text) { msg(''); if (!typingElsewhere(box)) p.scrollIntoView({ block: 'nearest' }); }   // in sight at large text too
}
// the server's message for a failed request, or a general one
const apiErr = e => netErr(e) || (e && e.response && e.response.message) || (e && e.message) || '{{home.account.thatDidnTWork}}';
// POST to an account route (server/pb_hooks/account.pb.js) as the signed-in user
// These four end every session and answer with a new one. No answer, or a 401: this device may hold an ended session, so
// it asks the server, and only a clear no there signs it out (unsent changes stay, as for any forced sign-out; #1207)
const NEW_SESSION = ['confirm', 'first-password', 'signout-all', 'remove-password'];
const account = async (path, body) => {
  try { return await pb.send('/api/account/' + path, { method: 'POST', body: body || {} }); }
  catch (e) {
    if (NEW_SESSION.includes(path) && e && (!e.status || e.status === 401) && navigator.onLine !== false) {
      let over = false; try { await window.loginCheck(pb, { requestKey: null }); } catch (x) { over = !!x && x.status === 401 && window.loginGone(x); }
      if (over) { stopLinking(); window.forcedOut(pb); await renderLogin('signin'); scrollTo(0, 0); msg('{{plain:server.account.sessionOver}}', true);
        return new Promise(() => {}); }   // (the card that asked is gone: nothing is left to say there)
    }
    throw e;
  }
};
// A code typed for one thing: each account has one pending code, so a code asked for something else in another tab is
// taken too, and changes nothing here. Then this says the code isn't right, never "saved" (review of #1083).
const confirmCode = async (purpose, body) => { const r = await account('confirm', body); if (r.purpose !== purpose) throw new Error('{{plain:server.account.thatCodeIsnT}}'); return r; };
// The open link box and its try end when the page draws the Settings tab again (bindSec sets it)
let stopLinking = () => {}, linkWatch = null;
// Runs fn with btn switched off until it settles, so a double tap on a slow connection sends one request, not two (QA
// 26 Nov, #14: a second "confirm" used up a code try or swapped the success note for "code used"). A button that is
// already busy does nothing.
async function busy(btn, fn) {
  if (!btn || btn.disabled) return; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}
// Enter in any of these fields presses that button (the Account forms are rows of fields, not <form>s, so Enter did
// nothing; QA 26 Nov, #14). Fields added later are covered too: the listener reads the ids when a key comes in.
function enterPresses(pairs) {
  return e => { if (e.key !== 'Enter' || e.isComposing || !e.target.id) return; const b = pairs[e.target.id] && $(pairs[e.target.id]);
    if (b && !b.disabled && !b.hidden) { e.preventDefault(); b.click(); } };
}
// The two password boxes of a pair: {pw} (8–72 characters, both the same), or {err} for under the boxes.
function readPair(a, b) {
  const pw = a.value;
  if (pw.length < 8) return { err: '{{home.account.passwordsAreAtLeast}}' };
  if (pw.length > 72) return { err: '{{home.account.passwordsAreAtMost}}' };
  if (b.value !== pw) return { err: '{{home.account.theTwoPasswordsAren}}' };
  return { pw };
}
// A fresh token after a password or email change (the server ends the old sessions): keep this device signed in.
// r: the route's answer {token, record, email}.
function keepSignedIn(r) { stopLinking();   // an open link try holds the ended token
  if (r && r.token) pb.authStore.save(r.token, Object.assign({}, r.record, { email: r.email }));
  const em = r && r.email, s = document.querySelector('#tmbox .tmhead .dst > span');   // the ☰ menu shows the new email too (QA 26 Nov, #8)
  if (em && s) s.textContent = em; }
// The Account tab's password row, redrawn from pb.authStore (bindSec sets it). The Characters tab's "Save a password"
// card calls it too, so Account no longer says "Not set" right after a password was saved there (QA 26 Nov, #4).
let repaintPw = () => {};

// "Save a password for next time" on the Characters tab: for accounts made with an emailed code, or after "Forgot your
// password?" on the sign-in page (then it says "Choose a new password"). Right after a code sign-in it's just the two
// boxes; later the server wants a fresh code first ("fresh-code-needed"), asked for right here in the card.
// "Not now" hides it on this device (pw-later-<id>).
function pwPrompt(me) {
  const reset = ss.get('pw-reset') === '1'; ss.set('pw-reset', null);
  let skip = false; try { skip = !!localStorage.getItem('pw-later-' + me.id); } catch (_) {}
  if (!reset && (me.pw_set || skip)) return;
  const card = document.createElement('section'); card.className = 'card pwprompt';
  card.innerHTML = `${secH('🔑', reset ? '{{home.account.chooseANewPassword}}' : '{{home.account.saveAPasswordFor}}')}
    <p class="muted">${reset ? '{{home.account.youReSignedIn}}' : '{{home.account.signInStraightAway}}'}</p>
    <div class="pwpair"><input id="firstpw" type="password" autocomplete="new-password" minlength="8" placeholder="{{attr:home.account.newPasswordAtLeast}}" aria-label="{{attr:home.account.newPassword}}">
      <input id="firstpw2" type="password" autocomplete="new-password" minlength="8" placeholder="{{attr:home.account.theSamePasswordAgain}}" aria-label="{{attr:home.account.repeatThePassword}}"></div>
    <div id="firstcode"></div>
    <div class="row authsub saverow"><button class="btn" type="button" id="firstpwno">{{home.account.notNow}}</button>
      <button class="btn primary" type="button" id="firstpwok">{{home.account.savePassword}} <span class="okmk" aria-hidden="true">✓</span></button></div>`;
  const tab = document.querySelector('.htab[data-tab=chars]'), mine = tab && !reset && tab.querySelector('.mycard');
  if (mine) mine.after(card); else (tab ? tab.prepend(card) : $('#main').prepend(card));   // under My characters (returning players reach their sheet first); a reset on top
  const saved = r => { keepSignedIn(r); pwRemember(r.email); card.remove(); repaintPw(); done('{{plain:home.account.passwordSaved}}', '{{plain:home.account.nextTimeSignIn}}'); };
  $('#firstpwno').onclick = () => { if (!reset) try { localStorage.setItem('pw-later-' + me.id, '1'); } catch (_) {} card.remove(); };
  card.addEventListener('keydown', enterPresses({ firstpw: '#firstpwok', firstpw2: '#firstpwok', firstcodein: '#firstpwok' }));
  $('#firstpwok').onclick = () => busy($('#firstpwok'), async () => {
    const { pw, err } = readPair($('#firstpw'), $('#firstpw2')); if (err) return fieldErr(card, err);
    fieldErr(card, ''); const code = $('#firstcodein');
    try {
      if (code) return saved(await confirmCode('password', { code: code.value.trim(), password: pw }));   // second round: with the code
      saved(await account('first-password', { password: pw }));
    } catch (e) {
      if (apiErr(e) !== 'fresh-code-needed') return fieldErr(card, apiErr(e));
      // the code sign-in was a while ago: email a code and ask for it here, then save with it
      try { const r = await account('code', { purpose: 'password' });
        $('#firstcode').innerHTML = `<p class="pwnote">{{home.account.forSafetyWeJust}} <b>${esc(r.sent)}</b>. {{home.account.typeItHereThen}}</p>
          <input id="firstcodein" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" aria-label="{{attr:home.account.codeFromTheEmail}}">`;
        $('#firstcodein').focus();
      } catch (e2) { fieldErr(card, apiErr(e2)); }
    }
  });
}
// ── Account tab ────────────────────────────────────────────────────────────────────────────────────────────
// How a sign-in happened (signins.method), and when: "11 Nov 2026, 16:20" in this device's time zone.
const SIGNIN_WAY = { password: '{{plain:home.account.signinPassword}}', code: '{{plain:home.account.signinCode}}', ...SIGNIN_NAMES, other: '{{plain:home.account.signinOther}}' };
const signinWhen = iso => { const d = new Date(String(iso || '').replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
// Account tab → Sign-in & security: change email · set, change or remove the password · the Google / Apple / Discord / Twitch
// logins linked to this account, each with Disconnect, and a Link button for the others (security audit 1 Nov 2026: a login someone attached from a
// borrowed phone could not be seen or removed before) · sign out on other devices
const secCard = me => `<section class="card sec">${secH('🛡️', '{{home.account.signInSecurity}}')}
    <div class="secrow"><div><b>{{home.account.email}}</b><span class="muted" id="secemail">${esc(me.email || '')}</span></div><button class="btn xbtn" type="button" id="secem" aria-expanded="false">{{home.account.changeEmail}} <span class="xchev" aria-hidden="true"></span></button></div>
    <div class="secbox" id="secembox" hidden></div>
    <div class="secrow"><div><b>{{home.account.password2}}</b><span class="muted" id="secpwtxt"></span></div><div class="row secbtns"><button class="btn xbtn" type="button" id="secpw" aria-expanded="false"><span id="secpwlbl"></span> <span class="xchev" aria-hidden="true"></span></button></div></div>
    <div class="secbox" id="secpwbox" hidden></div>
    <div class="secsocial"><div class="secrow"><div><b id="sectitle" tabindex="-1">{{home.account.linkedTitle}}</b><span class="muted" id="seclinktxt">{{home.account.linkedLoading}}</span></div></div>
    <div id="seclinks"></div><p class="small muted seclinkhow" id="seclinkhow" hidden>{{home.account.linkedHow}}</p></div>
    <div class="secrow"><div><b>{{home.account.signinsTitle}}</b><span class="muted" id="secsintxt">{{home.account.signinsWhat}}</span></div></div>
    <ul class="secsins" id="secsins" aria-labelledby="secsintxt"></ul>
    <div class="secrow"><div><b>{{home.account.otherDevices}}</b><span class="muted">{{home.account.lostAPhoneOr}}</span></div><button class="btn" type="button" id="secout">{{home.account.signOutEverywhereElse}}</button></div></section>`;
// Binds the security card. Email and password each fold open a box (one at a time): ask for code(s) first, then
// confirm. Remove password and Sign out elsewhere ask yes/no first. Every change keeps this device signed in.
function bindSec() {
  // folds a box open (filled with html) or shut, closing the other; returns whether it's now open
  const toggle = (box, html, other) => { closeLink(); $(other).hidden = true; const b = $(box); b.hidden = !b.hidden; if (!b.hidden) b.innerHTML = html;
    $('#secem').setAttribute('aria-expanded', String(!$('#secembox').hidden)); $('#secpw').setAttribute('aria-expanded', String(!$('#secpwbox').hidden)); return !b.hidden; };
  // folds a box shut
  const close = (box, btn) => { $(box).hidden = true; $(btn).setAttribute('aria-expanded', 'false'); };
  // the password row says whether there is one, and offers Set or Change (+ Remove)
  const paintPw = () => { const has = !!(pb.authStore.record && pb.authStore.record.pw_set);
    $('#secpwtxt').textContent = has ? '{{plain:home.account.setYouCanAlso}}' : '{{plain:home.account.notSetYouSign}}';
    $('#secpwlbl').textContent = has ? '{{plain:home.account.changePassword}}' : '{{plain:home.account.setAPassword}}'; };
  paintPw(); repaintPw = () => { if ($('#secpwtxt')) paintPw(); };
  // change email: one code to the new address, one to the current one
  $('#secem').onclick = () => {
    if (!toggle('#secembox', `<label class="authlbl" for="newemail">{{home.account.newEmail}}</label><div class="authrow"><input id="newemail" type="email" autocomplete="email" placeholder="you@example.com"><button class="btn primary" type="button" id="emsend">{{home.account.sendCodes}}</button></div>
      <p class="muted">{{home.account.weSendA6}}</p><div id="emstep2"></div>`, '#secpwbox')) return;
    const box = $('#secembox');
    box.addEventListener('keydown', enterPresses({ newemail: '#emsend', emcode: '#emok', emcode2: '#emok' }));
    $('#emsend').onclick = () => busy($('#emsend'), async () => {
      const email = $('#newemail').value.trim(); if (!email) return fieldErr(box, '{{plain:home.account.typeTheNewEmail}}');
      fieldErr(box, '');
      try { const sent = await account('code', { purpose: 'email', email });
        $('#emstep2').innerHTML = `<label class="authlbl" for="emcode">{{home.account.codeSentTo email=${esc(email)}}}</label><input id="emcode" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">
          <label class="authlbl" for="emcode2">{{home.account.codeSentTo email=${esc(sent.current || '{{plain:home.account.yourCurrentEmail}}')}}}</label><input id="emcode2" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">
          <div class="row authsub saverow"><button class="btn primary" type="button" id="emok">{{home.account.changeEmail2}}</button></div>`;
        $('#emcode').focus();
        $('#emok').onclick = () => busy($('#emok'), async () => {
          fieldErr(box, '');
          try { const r = await confirmCode('email', { code: $('#emcode').value.trim(), code2: $('#emcode2').value.trim() }); keepSignedIn(r);
            $('#secemail').textContent = r.email; close('#secembox', '#secem'); done('{{plain:home.account.emailChanged}}', '{{plain:home.account.youNowSignIn email=' + r.email + '}}'); }
          catch (e) { fieldErr(box, apiErr(e)); } });
      } catch (e) { fieldErr(box, apiErr(e)); }
    });
  };
  // set or change the password: a code to your email first, then the new password twice
  $('#secpw').onclick = () => {
    // Remove password lives inside this fold (#875, A3: the red Remove beside Change password was the most visible
    // action on the card); the fold is rebuilt on every open, so the link is drawn and bound here
    const has = !!(pb.authStore.record && pb.authStore.record.pw_set);
    if (!toggle('#secpwbox', `<p class="muted">{{home.account.firstWeEmailYou}}</p><button class="btn primary" type="button" id="pwsend">{{home.account.emailMeACode}}</button><div id="pwstep2"></div>`
      + (has ? `<p class="small muted secpwrmrow">{{home.account.removePwHint}} <button class="linkbtn" type="button" id="secpwrm">{{home.account.removePassword}}</button></p>` : ''), '#secembox')) return;
    const box = $('#secpwbox');
    if (has) $('#secpwrm').onclick = removePw;
    box.addEventListener('keydown', enterPresses({ pwcode: '#pwok', pwnew: '#pwok', pwnew2: '#pwok' }));
    // after the first code the button stays as "Send a new code" (QA 26 Nov, #14: it was hidden, so an expired code
    // meant folding the box shut and open again); a new code keeps what was typed in the password boxes
    $('#pwsend').onclick = () => busy($('#pwsend'), async () => {
      fieldErr(box, '');
      const kept = [$('#pwnew'), $('#pwnew2')].map(x => x ? x.value : '');
      try { const r = await account('code', { purpose: 'password' }); $('#pwsend').textContent = '{{plain:home.login.sendANewCode3}}'; $('#pwsend').classList.remove('primary');
        $('#pwstep2').innerHTML = `<p class="pwnote">{{home.account.codeSentTo3}} <b>${esc(r.sent)}</b>.</p><label class="authlbl" for="pwcode">{{home.account.code2}}</label><input id="pwcode" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">
          <label class="authlbl" for="pwnew">{{home.account.newPassword2}}</label><input id="pwnew" type="password" autocomplete="new-password" minlength="8" placeholder="{{attr:home.account.atLeast8Characters}}">
          <label class="authlbl" for="pwnew2">{{home.account.repeatIt}}</label><input id="pwnew2" type="password" autocomplete="new-password" minlength="8" placeholder="{{attr:home.account.theSamePasswordAgain}}">
          <div class="row authsub saverow"><button class="btn primary" type="button" id="pwok">{{home.account.savePassword}} <span class="okmk" aria-hidden="true">✓</span></button></div>`;
        $('#pwnew').value = kept[0]; $('#pwnew2').value = kept[1]; $('#pwcode').focus();
        $('#pwok').onclick = () => busy($('#pwok'), async () => {
          const { pw, err } = readPair($('#pwnew'), $('#pwnew2')); if (err) return fieldErr(box, err);
          fieldErr(box, '');
          try { const r = await confirmCode('password', { code: $('#pwcode').value.trim(), password: pw }); keepSignedIn(r);
            pwRemember(r.email); close('#secpwbox', '#secpw'); paintPw(); done('{{plain:home.account.passwordSaved}}', '{{plain:home.account.signInWithIt}}'); }
          catch (e) { fieldErr(box, apiErr(e)); } });
      } catch (e) { fieldErr(box, apiErr(e)); }
    });
  };
  // remove the password: back to codes only (also signs out other devices)
  const removePw = async () => {
    if (!await askYes('{{plain:home.account.removeYourPassword}}', '{{plain:home.account.youLlSignIn}}', '{{plain:home.account.removePassword}}', '', true)) return;
    try { keepSignedIn(await account('remove-password')); try { localStorage.setItem('pw-later-' + pb.authStore.record.id, '1'); } catch (_) {}
      close('#secpwbox', '#secpw'); paintPw(); done('{{plain:home.account.passwordRemoved}}', '{{plain:home.account.signInWithAn}}'); }
    catch (e) { msg(apiErr(e), true); }
  };
  // the outside logins linked to this account (Google, Apple, Discord, Twitch), each with its mark and Disconnect, in their own panel. PocketBase's own
  // _externalAuths rules let a player list and delete only their own. Emailed codes always still work, so removing
  // the last one never locks anyone out.
  const NAMES = SIGNIN_NAMES;
  // ── Linking a login (#1083, Menno 25 Dec) ──
  // Link → a code to the account's email → "Open Google" → the service's page in its own window → the row says linked.
  // Opening the service is a tap of its own: the SDK opens the window at once, and iOS allows that only inside a tap, so
  // nothing may be awaited before it. The call goes through a second PocketBase client that holds this session's token
  // in memory: the SDK saves the answer's token, and on the page's own client that would sign this account in again
  // after a sign-out or a switch in another tab. A window the player closes never reports back, so nothing waits on
  // it: opening it again and Cancel stay there. What the page says is what the server has: it reads the logins again.
  let link = null;   // the open box: { btn, box, prov, name, key (from the code), n (the try), pb2, waiting }
  const linkMark = done => { try { localStorage.setItem('dt-link', JSON.stringify({ at: Date.now(), done })); } catch (_) {} };   // for /signed-in's words (web/signed-in.js)
  const stopTry = l => { l.n++; if (l.pb2) { l.pb2.cancelRequest('link'); l.pb2 = null; linkMark(true); } l.waiting = false; };
  const closeLink = () => { if (!link) return; const l = link; link = null; stopTry(l); l.box.remove(); l.btn.setAttribute('aria-expanded', 'false'); };
  stopLinking(); stopLinking = closeLink;
  // …and when another account, or nobody, is signed in here: every sign-out and switch passes this one place. Without it
  // the service's window could still link its login to the account that was just left (review of #1083)
  const mine = (pb.authStore.record || {}).id;
  if (linkWatch) linkWatch(); linkWatch = pb.authStore.onChange((_, r) => { if (!r || r.id !== mine) stopLinking(); });
  const linkRows = () => pb.collection('_externalAuths').getFullList({ filter: pb.filter('recordRef = {:id}', { id: pb.authStore.record.id }), requestKey: null });
  // the login is there: say so, draw the rows and the sign-in list again
  const linkDone = async l => { link = null; await paintLinks(); paintSignins(); done('{{plain:home.account.linkDone service=' + l.name + '}}', '{{plain:home.account.linkDoneText}}'); const h = $('#sectitle'); if (h) h.focus(); };   // (not on Disconnect)
  const openLink = b => {
    closeLink(); close('#secembox', '#secem'); close('#secpwbox', '#secpw');
    const l = link = { btn: b, prov: b.dataset.link, name: NAMES[b.dataset.link] || b.dataset.link, n: 0, box: document.createElement('div') }, box = l.box;
    box.className = 'secbox linkbox'; box.id = 'linkbox'; b.closest('.seclink').after(box); b.setAttribute('aria-expanded', 'true');
    box.addEventListener('keydown', enterPresses({ linkcode: '#linkok' }));
    askLinkCode(l, '');
  };
  // step 1: a code by email, then typed here. why: what went wrong before (the ten minutes were over)
  const askLinkCode = async (l, why) => {
    l.key = '';
    l.box.innerHTML = `<p class="muted" id="linkinfo" role="status">{{home.account.linkSending}}</p><div id="linkstep"></div>
      <div class="row authsub saverow"><button class="btn" type="button" id="linkno">{{home.account.cancel}}</button><button class="btn primary" type="button" id="linksend">{{home.account.emailMeACode}}</button><button class="btn primary" type="button" id="linkok" hidden>{{home.account.linkCheck}}</button></div>`;
    if (why) fieldErr(l.box, why);
    const cancel = $('#linkno'), send = $('#linksend'), ok = $('#linkok');
    cancel.onclick = () => { const b = l.btn; closeLink(); b.focus(); };
    send.onclick = () => busy(send, async () => {
      if (!why) fieldErr(l.box, ''); why = '';
      try { const r = await account('code', { purpose: 'link', provider: l.prov }); if (link !== l) return;
        $('#linkinfo').innerHTML = `{{home.account.codeSentTo3}} <b>${esc(r.sent)}</b>.`; send.textContent = '{{plain:home.login.sendANewCode3}}'; ok.hidden = false;
        $('#linkstep').innerHTML = `<label class="authlbl" for="linkcode">{{home.account.code2}}</label><input id="linkcode" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">`;
        send.className = 'linkbtn'; $('#linkstep').append(send);   // the row is Cancel and Check code now
        $('#linkcode').focus();
      } catch (e) { if (link !== l) return; if (!$('#linkcode')) $('#linkinfo').textContent = '{{plain:home.account.firstWeEmailYou}}'; fieldErr(l.box, apiErr(e)); } });
    ok.onclick = () => busy(ok, async () => { fieldErr(l.box, '');
      try { const r = await confirmCode('link', { code: $('#linkcode').value.trim() }); if (link !== l) return; l.key = r.key; askLinkOpen(l, ''); }
      catch (e) { if (link === l) fieldErr(l.box, apiErr(e)); } });
    if (why) $('#linkinfo').textContent = '{{plain:home.account.firstWeEmailYou}}'; else await send.onclick();
    if (why) send.focus();
  };
  // step 2: the service's own page. err: why the last try linked nothing
  const askLinkOpen = (l, err) => {
    l.waiting = false;
    l.box.innerHTML = `<p class="muted" id="linkinfo" role="status">${esc('{{plain:home.account.linkReady service=' + l.name + '}}')}</p>
      <div class="row authsub saverow"><button class="btn" type="button" id="linkno">{{home.account.cancel}}</button><button class="btn primary" type="button" id="linkgo">${esc('{{plain:home.account.linkOpen service=' + l.name + '}}')} <span aria-hidden="true">→</span></button></div>`;
    if (err) fieldErr(l.box, err);
    $('#linkno').onclick = () => cancelLink(l); $('#linkgo').onclick = () => startLink(l); $('#linkgo').focus();
  };
  const startLink = l => {
    if (!navigator.onLine) return fieldErr(l.box, '{{plain:home.account.linkOffline}}');
    stopTry(l); const n = l.n, me = pb.authStore.record.id;
    const pb2 = l.pb2 = new PocketBase(pb.baseURL, { token: pb.authStore.token, record: pb.authStore.record, isValid: true, save() {}, clear() {}, onChange() { return () => {}; } });
    // a tab can hear late about a sign-out in another tab (a frozen phone tab): each request looks again whose sign-in this is
    pb2.beforeSend = (url, options) => { if ((pb.authStore.record || {}).id !== me) throw new Error('signed out'); return { url, options }; };
    linkMark(false);
    const over = e => { if (l.n !== n || link !== l) return; l.pb2 = null; linkMark(true); if (pb.authStore.record && pb.authStore.record.id === me) linkOver(l, e); };
    pb2.collection('users').authWithOAuth2({ provider: l.prov, createData: { link: l.key }, requestKey: 'link' }).then(() => over(null), over);
    l.waiting = true; fieldErr(l.box, '');
    $('#linkinfo').textContent = '{{plain:home.account.linkWaiting service=' + l.name + '}}'; const go = $('#linkgo'); go.classList.remove('primary');
    go.innerHTML = `${esc('{{plain:home.account.linkRetry service=' + l.name + '}}')} <span aria-hidden="true">→</span>`;
  };
  // a try ended. The server's own refusals are shown as they are; after anything else the logins are read again, since
  // an answer can get lost after the server linked it
  const LINK_NO = ['{{plain:server.account.linkTaken}}', '{{plain:server.account.linkOther}}', '{{plain:server.account.linkUnverified}}', '{{plain:server.account.linkSignedOut}}'];
  const linkOver = async (l, e) => {
    const t = e && e.status === 400 && e.response ? String(e.response.message || '') : '';
    if (LINK_NO.includes(t)) return askLinkOpen(l, t);
    let list = null; try { list = await linkRows(); } catch (_) {}
    if (link !== l) return;
    if (list && list.some(x => x.provider === l.prov)) return linkDone(l);
    if (t === '{{plain:server.account.linkAgain}}') return askLinkCode(l, t);   // (after the look: an earlier try may have used the code to link it)
    askLinkOpen(l, list ? '{{plain:home.account.linkNothing}}' : '{{plain:home.account.linkUnknown}}');
  };
  const cancelLink = async l => { const was = l.waiting, b = l.btn; closeLink(); b.focus(); if (!was) return;
    try { const list = await linkRows(); if (!link && list.some(x => x.provider === l.prov)) linkDone(l); } catch (_) { msg('{{plain:home.account.linkUnknown}}', true); } };
  const paintLinks = async () => {
    const box = $('#seclinks'), txt = $('#seclinktxt'); if (!box || !txt) return;
    let list = [];
    try { list = await linkRows(); }
    catch (_) { closeLink(); txt.textContent = '{{plain:home.account.linkedCouldnt}}'; box.innerHTML = ''; return; }
    // the services this server offers that aren't linked yet, each with a Link button (none when they can't be read)
    let more = []; try { more = (await fetchProviders()).map(p => p.name).filter(n => !list.some(l => l.provider === n)); } catch (_) {}
    if (!box.isConnected) return;
    closeLink();   // a try still open ends with its box
    txt.textContent = list.length ? '{{plain:home.account.linkedSome}}' : '{{plain:home.account.linkedNone}}'; $('#seclinkhow').hidden = !more.length;
    box.innerHTML = list.map(l => `<div class="secrow seclink"><div><b class="seclinkname"><span class="oico" aria-hidden="true">${ICON[l.provider] || '🔑'}</span>${esc(NAMES[l.provider] || l.provider)}</b></div><button class="btn danger small" type="button" data-unlink="${esc(l.id)}" data-name="${esc(NAMES[l.provider] || l.provider)}">{{home.account.disconnect}}</button></div>`).join('')
      + more.map(n => `<div class="secrow seclink"><div><b class="seclinkname"><span class="oico" aria-hidden="true">${ICON[n] || '🔑'}</span>${esc(NAMES[n] || n)}</b></div><button class="btn small" type="button" data-link="${esc(n)}" aria-expanded="false" aria-label="{{attr:home.account.linkOne}} ${esc(NAMES[n] || n)}">{{home.account.linkOne}}</button></div>`).join('');
    box.querySelectorAll('[data-link]').forEach(b => b.onclick = () => link && link.btn === b ? closeLink() : openLink(b));
    box.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => {
      // an account on Apple's hidden address (Hide my email) gets its codes only through Apple's relay: say so (review 1 Nov)
      const relay = /@privaterelay\.appleid\.com$/i.test((pb.authStore.record && pb.authStore.record.email) || '') && b.dataset.name === SIGNIN_NAMES.apple;
      if (!await askYes('{{plain:home.account.unlinkTitle name=' + b.dataset.name + '}}', relay ? '{{plain:home.account.unlinkRelay}}' : '{{plain:home.account.unlinkText name=' + b.dataset.name + '}}', '{{plain:home.account.unlinkYes}}', '', true)) return;
      try { await pb.collection('_externalAuths').delete(b.dataset.unlink); paintLinks(); done('{{plain:home.account.unlinked name=' + b.dataset.name + '}}', '{{plain:home.account.unlinkedText}}'); }
      catch (e) { msg(apiErr(e), true); }
    });
  };
  paintLinks();
  // the last 10 sign-ins to this account (time and method only, kept 90 days: server/pb_hooks/signins.pb.js), so a
  // player can spot one that wasn't them and then sign out everywhere else, just below
  const paintSignins = async () => {
    const box = $('#secsins'); if (!box) return;
    let list = [];
    try { list = (await pb.collection('signins').getList(1, 10, { sort: '-created', fields: 'method,created', requestKey: null })).items; }
    catch (_) { box.innerHTML = `<li class="muted">{{home.account.signinsCouldnt}}</li>`; return; }
    box.innerHTML = list.length ? list.map(x => `<li><span class="when">${esc(signinWhen(x.created))}</span><span class="muted">${esc(SIGNIN_WAY[x.method] || SIGNIN_WAY.other)}</span></li>`).join('')
      : `<li class="muted">{{home.account.signinsNone}}</li>`;
  };
  paintSignins();
  // sign out everywhere else
  $('#secout').onclick = async () => {
    if (!await askYes('{{plain:home.account.signOutEverywhereElse2}}', '{{plain:home.account.everyOtherPhoneTablet}}', '{{plain:home.account.signThemOut}}')) return;
    try { keepSignedIn(await account('signout-all')); done('{{plain:home.account.signedOutElsewhere}}', '{{plain:home.account.onlyThisDeviceIs}}'); }
    catch (e) { msg(apiErr(e), true); }
  };
}
// A small yes/no box in the page's style (no browser pop-ups): resolves true for yes; Escape or a tap outside is no.
// Its title names the dialog, and focus starts on Cancel: every use is something hard to undo (remove a password, sign
// out everywhere), so a stray Enter or Space keeps things as they are (QA 26 Nov, #15; the sheet's confirmBox does the same).
// no: the Cancel button's own label, when "Cancel" would mislead (another account's unsent changes: "Sign out").
// danger: the yes button is red, for anything that loses data or a way in (#875, A4: "Leave anyway" was the main blue).
function askYes(title, text, yes, no, danger) {
  return new Promise(res => {
    const p = document.createElement('div'); p.className = 'donepop askpop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true');
    p.setAttribute('aria-labelledby', 'asktitle'); p.setAttribute('aria-describedby', 'asktext');
    p.innerHTML = `<div class="donecard askcard"><b id="asktitle">${esc(title)}</b><span id="asktext">${esc(text)}</span><div class="row"><button class="btn" type="button" data-a="0">${no ? esc(no) : '{{home.account.cancel}}'}</button><button class="btn ${danger ? 'danger solid' : 'primary'}" type="button" data-a="1">${esc(yes)}</button></div></div>`;
    let v = false; const close = window.popup(p, () => res(v)), end = x => { v = x; close(); };   // Tab stays inside, Escape is no, focus goes back after
    p.onclick = e => { const b = e.target.closest('[data-a]'); if (b) end(b.dataset.a === '1'); else if (e.target === p) end(false); };
    p.querySelector('[data-a="0"]').focus();
  });
}
// Account tab → Help & feedback: the 🐞 box (web/feedback.js opens it for any [data-feedback])
// Units (Account tab): feet and pounds (empty counts as imperial, #969), or metres and kilograms, as the default on every sheet you open (users.units,
// pb_migrations/1763100000_units.js). A character can override it on its own sheet (☰ → Customise → Units, engine §3b).
const unitsCard = me => {
  const cur = me.units === 'metric' ? 'metric' : 'imperial', b = (u, t) => `<button type="button" data-units="${u}" aria-pressed="${cur === u}">${t}</button>`;
  return `<div class="setrow" id="unitscard"><h3 class="seth" id="unitslbl">{{home.units.title}}</h3>
    <p class="small muted">{{home.units.what}}</p>
    <div class="pwseg unitseg" role="group" aria-labelledby="unitslbl">${b('imperial', '{{home.units.imperial}}')}${b('metric', '{{home.units.metric}}')}</div>
    <p class="small muted" id="unitsmsg" aria-live="polite"></p></div>`;
};
// saves the choice on the account at once; the buttons show what's saved
function bindUnits(me){
  const box = $('#unitscard'); if (!box) return;
  box.querySelectorAll('[data-units]').forEach(btn => btn.onclick = async () => {
    const u = btn.dataset.units, msg = $('#unitsmsg'); box.querySelectorAll('[data-units]').forEach(x => { x.disabled = true; });
    try { await pb.collection('users').update(me.id, { units: u }); me.units = u;
      box.querySelectorAll('[data-units]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.units === u))); msg.textContent = '{{plain:home.units.saved}}'; }
    catch (_) { msg.textContent = '{{plain:menu.units.couldNotSave}}'; }
    box.querySelectorAll('[data-units]').forEach(x => { x.disabled = false; });
  });
}
const helpCard = () => `<section class="card">${secH('💬', '{{home.help.helpFeedback}}')}
    <p class="muted">{{home.help.somethingBrokenConfusingOr}}</p>
    <div class="row saverow"><button class="btn" type="button" data-feedback="bug">{{home.help.reportABug}}</button><button class="btn" type="button" data-feedback="idea">{{home.help.shareAnIdea}}</button></div></section>`;
// ── Storage card (#294; server/storage_usage.go): one line, the account's own uploads against its quota (admin and
// Patreon space included), always shown when signed in. It was the Patreon card's line, hidden with that card while
// the server has no Patreon client. The upload dialogs show the same line (web/uploader.js Uploader.usage).
const sizeText = b => b >= 1 << 30 ? (Math.round(b / (1 << 30) * 10) / 10) + ' GB' : Math.round(b / (1 << 20)) + ' MB';
const storageCard = () => `<section class="card" id="storagecard">${secH('🗄️', '{{home.storage.title}}')}<p class="small" id="storageline">&nbsp;</p></section>`;
async function paintStorage() {
  const l = $('#storageline'); if (!l) return;
  let s; try { s = await pb.send('/api/storage', { requestKey: null }); } catch (_) { return; }   // offline: the line stays empty
  l.textContent = `{{plain:common.upload.usage used=${sizeText(+s.used || 0)} quota=${sizeText(+s.quota || 0)}}}`;
}
// ── Patreon supporter card (#647; server/patreon.go) ────────────────────────────────────────────────────────
// Hidden until GET /api/patreon/me answers (404 while the server has no Patreon client). Perks are storage and a badge
// only, never a feature (project doc claude/referral-spec.md "Never a reward"). Linking: Patreon sends the browser back
// to /?patreon=back&code=…&state=…#account and this page finishes it with the player's own sign-in, so no cookie is
// needed (the privacy page says the app uses none). Moves into the private supporters module with the server part (#651).
const patreonCard = () => '<section class="card" id="patreoncard" hidden></section>';
async function paintPatreon() {
  paintStorage();   // linking or unlinking changes the quota
  const c = $('#patreoncard'); if (!c) return;
  let me; try { me = await pb.send('/api/patreon/me', { requestKey: null }); } catch (_) { c.hidden = true; return; }
  c.innerHTML = `${secH('🎗️', '{{home.patreon.title}}')}${me.active ? '<p><span class="betatag">{{home.patreon.badge}}</span></p>' : ''}
    <p class="small muted">${me.linked ? (me.active ? '{{home.patreon.active}}' : '{{home.patreon.inactive}}') : '{{home.patreon.what}} {{home.patreon.seePage}}'}</p>
    <div class="row saverow">${me.linked ? `<button class="btn" type="button" id="patreonoff">{{home.patreon.unlink}}</button>`
      : `<button class="btn primary" type="button" id="patreonon">{{home.patreon.link}}</button>`}</div>`;
  c.hidden = false;
  const on = $('#patreonon'), off = $('#patreonoff');
  if (on) on.onclick = () => busy(on, async () => {
    try { msg('{{plain:home.patreon.working}}'); const r = await pb.send('/api/patreon/start', { method: 'POST', requestKey: null }); location.href = r.url; }
    catch (_) { msg('{{plain:home.patreon.failed}}', true); }
  });
  if (off) off.onclick = async () => {
    if (!await askYes('{{plain:home.patreon.unlinkAsk}}', '{{plain:home.patreon.unlinkText}}', '{{plain:home.patreon.unlink}}', '', true)) return;
    await busy(off, async () => {
      try { await pb.send('/api/patreon/unlink', { method: 'POST', requestKey: null }); msg('{{plain:home.patreon.unlinked}}'); }
      catch (_) { msg('{{plain:home.patreon.failed}}', true); }
      paintPatreon();
    });
  };
}
// Back from Patreon (or a cancel there): finish the link, say how it went, show the Account tab, tidy the address.
async function patreonBack(showTab) {
  const q = new URLSearchParams(location.search), how = q.get('patreon'); if (!how) return;
  history.replaceState(null, '', '/');   // the one-time code leaves the address bar and the history at once
  showTab('account');
  let res = how === 'cancelled' ? 'cancelled' : 'failed';
  if (how === 'back') {
    try { res = (await pb.send('/api/patreon/finish', { method: 'POST', body: { code: q.get('code') || '', state: q.get('state') || '' }, requestKey: null })).result || 'failed'; }
    catch (_) { res = 'failed'; }
  }
  const say = { linked: '{{plain:home.patreon.linked}}', taken: '{{plain:home.patreon.taken}}', expired: '{{plain:home.patreon.expired}}',
    cancelled: '{{plain:home.patreon.cancelled}}' }[res] || '{{plain:home.patreon.failed}}';
  msg(say, res !== 'linked' && res !== 'cancelled');
  paintPatreon();
}
// ── Your data tab (GDPR, see /legal) ──────────────────────────────────────────────────────────────────
// Your data: download everything, and (in the danger zone) delete the account
const dataCard = () => `<section class="card">${secH('🗄️', '{{home.data.yourData}}')}
    <div class="artspot as-data"><p class="small muted">{{home.data.everythingThisAppKeeps}}</p></div>
    <div class="row saverow"><button class="btn" id="export">{{home.data.downloadMyData}}</button></div></section>
  <section class="card dangerzone">${secH('⚠️', '{{home.data.theDangerZone}}')}
    <p class="small muted">{{home.data.deletingYourAccountRemoves}}</p>
    <div class="row saverow"><button class="btn danger xbtn" id="delacct" aria-expanded="false">{{home.data.deleteMyAccount}} <span class="xchev" aria-hidden="true"></span></button></div>
    <div id="delbox" hidden></div></section>`;
// Downloads everything this app keeps about you as one JSON file: the account (with its units choice), your
// characters (with their own pictures, if any), their trackers, the notes you wrote (own and party log), your seats
// at tables and the tables you run or made, your DM enemies and fights, the feedback you sent (with its screenshots,
// #381), the DM's journal, saved scenes, stickers, handouts and board maps with their pictures at full size (#396), the
// outside sign-ins linked to the account (service and its account number), your settings (#699: look, dice, sounds,
// card order, DM Tools switches; the user_prefs record, with when each was changed) and your recent sign-ins (time and method, the last 90 days). The Privacy page and the Your data tab promise
// "everything" (#84): tools/test/web/e2e-export.js holds this list to it.
async function exportData() {
  // own: every request of the export stands on its own (requestKey null). The SDK otherwise cancels a request when
  // another one to the same address starts, and the home page loads its character list from the same address: a list
  // load during the export killed it, and no file came (#261, mostly on a slow connection or a busy server).
  const me = pb.authStore.record, mine = { m: me.id }, own = { requestKey: null };
  msg('{{plain:home.data.collectingYourData}}');
  try {
    const [account, characters, trackers, notes, signins, tableSeats, tables, enemyTypes, fights, linked, feedback, enemyPictures, dm, patreon, prefs] = await Promise.all([
      pb.collection('users').getOne(me.id, own),
      pb.collection('characters').getFullList({ filter: pb.filter('owner = {:m}', mine), requestKey: null }),
      pb.collection('play').getFullList({ filter: pb.filter('character.owner = {:m}', mine), requestKey: null }),
      pb.collection('notes').getFullList({ filter: pb.filter('author = {:m}', mine), requestKey: null }),
      pb.collection('signins').getFullList({ sort: '-created', fields: 'method,created', requestKey: null }),
      pb.collection('memberships').getFullList({ filter: pb.filter('user = {:m}', mine), requestKey: null }),
      pb.collection('tables').getFullList({ filter: pb.filter('dm = {:m} || creator = {:m}', mine), requestKey: null }),
      pb.collection('foe_types').getFullList({ filter: pb.filter('owner = {:m}', mine), requestKey: null }),
      pb.collection('foe_fights').getFullList({ filter: pb.filter('dm = {:m}', mine), requestKey: null }),
      pb.collection('users').listExternalAuths(me.id, own).then(l => l.map(a => ({ service: a.provider, accountNumber: a.providerId, created: a.created }))),
      pb.send('/api/account/feedback', own).then(r => r.items),   // players can't list feedback, so it has its own route
      pb.collection('foe_pics').getFullList({ filter: pb.filter('owner = {:m}', mine), requestKey: null }),   // the DM's enemy token pictures (#278)
      pb.send('/api/account/dm-data', own),   // the DM journal, scenes, stickers, handouts, board maps (#396) and campaign pictures (#536; server/account_export.go)
      pb.send('/api/patreon/me', own).catch(() => null),   // the Patreon link, when there is one (#647; null while Patreon isn't set up)
      pb.collection('user_prefs').getFullList({ filter: pb.filter('owner = {:m}', mine), requestKey: null }),   // the account's settings (#699; owner-only rules)
    ]);
    // own pictures (#83) go in too, as data: addresses (portraitPicture), so the file holds everything we keep
    const withPics = characters.some(c => c.portrait) || enemyPictures.length ? await pb.files.getToken(own) : '';
    // One picture as a data: address. Pictures share the per-address /api/account/ limit (60 a minute): a DM with
    // 40+ stickers, scenes and handouts passes it, and each picture past it got a 429 and quietly went missing (#462).
    // Now a 429 waits (the server's Retry-After, else 5, 10, 20 then 30 s) and tries again, saying it's still
    // collecting; a picture that still won't come is counted, and the message after the download says how many.
    // (The client paces itself rather than the route getting a limit of its own: no migration, and an export is rare.)
    let missing = 0, done = 0;
    const total = characters.filter(c => c.portrait).length + enemyPictures.filter(p => p.file).length
      + feedback.reduce((n, f) => n + (Array.isArray(f.shots) ? f.shots.length : 0), 0)
      + [[dm.scenes, 'maps'], [dm.stickers, 'file'], [dm.handouts, 'file'], [dm.maps, 'file'], [dm.campaignPics || [], 'file'], [dm.itemPics || [], 'file'], [dm.npcs || [], 'pic']].reduce((n, [rows, k]) => n + rows.reduce((m, r) => m + (Array.isArray(r[k]) ? r[k].length : r[k] ? 1 : 0), 0), 0);
    const wait = ms => new Promise(ok => setTimeout(ok, ms));
    const asData = async (rec, file, own) => {
      try {
        for (let tries = 0; ; tries++) {
          const res = own ? await fetch(own, { headers: { Authorization: pb.authStore.token } }) : await fetch(pb.files.getURL(rec, file, { token: withPics }));
          if (res.status === 429 && tries < 8) {
            const after = parseInt(res.headers.get('Retry-After') || '', 10);
            msg('{{plain:home.data.stillCollecting done=' + done + ' total=' + total + '}}');
            await wait(after > 0 && after <= 120 ? after * 1000 : [5, 10, 20][tries] * 1000 || 30000);
            continue;
          }
          if (!res.ok) throw new Error('picture ' + res.status);   // never an error page saved as a picture
          const b = await res.blob();
          const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(''); r.readAsDataURL(b); });
          if (!url) throw new Error('picture unread');
          done++; return url;
        }
      } catch (_) { missing++; done++; return ''; }   // one picture that won't come doesn't stop the rest of the export
    };
    for (const c of characters) if (c.portrait) c.portraitPicture = await asData(c, c.portrait);
    for (const p of enemyPictures) if (p.file) p.picture = await asData(p, p.file);
    // feedback screenshots (#381): the player's own, from their own route (the feedback files are staff-only otherwise);
    // in the file as pictures (data: addresses), without the route's ids and file names
    for (const f of feedback) {
      const names = Array.isArray(f.shots) ? f.shots : [];
      f.pictures = [];
      for (const n of names) f.pictures.push(await asData(null, null, '/api/account/feedback/' + encodeURIComponent(f.id) + '/shots/' + encodeURIComponent(n)));
      delete f.id; delete f.shots;
    }
    // the DM's board pictures, full size (Menno, 27 Nov): from the account's own file route, each as a data: address
    const filesOf = async (col, rows, field) => { for (const r of rows) {
      const names = Array.isArray(r[field]) ? r[field] : r[field] ? [r[field]] : [];
      r.pictures = [];
      for (const n of names) r.pictures.push(await asData(null, null, '/api/account/files/' + col + '/' + encodeURIComponent(r.id) + '/' + encodeURIComponent(n)));
      delete r[field]; delete r.small;
    } };
    await filesOf('board_scenes', dm.scenes, 'maps'); await filesOf('board_stickers', dm.stickers, 'file');
    await filesOf('board_handouts', dm.handouts, 'file'); await filesOf('board_maps', dm.maps, 'file'); await filesOf('table_pics', dm.campaignPics || [], 'file');
    await filesOf('npcs', dm.npcs || [], 'pic');   // the DM's NPCs with their pictures (#693)
    await filesOf('item_pics', dm.itemPics || [], 'file');   // the item pictures this account put up (#637, #714); their file names go
    const data = { exported: new Date().toISOString(), account: { email: account.email, username: account.username, verified: account.verified, created: account.created, units: account.units || '' },
      linkedSignIns: linked, characters, trackers, notes, tableSeats, tables, enemyTypes, enemyPictures, fights, feedback, signins,
      dmJournal: dm.journal, boardScenes: dm.scenes, boardStickers: dm.stickers, boardHandouts: dm.handouts, boardMaps: dm.maps, campaignPictures: dm.campaignPics || [], itemPictures: dm.itemPics || [], npcs: dm.npcs || [], cards: dm.cards || [], itemGifts: dm.itemGifts || [],
      homebrewItems: dm.homebrew || [], homebrewGiven: dm.homebrewGiven || [], homebrewReceived: dm.homebrewReceived || [],   // DM homebrew items (#766)
      settings: prefs[0] ? { values: (prefs[0].data || {}).p || {}, changed: (prefs[0].data || {}).at || {}, updated: prefs[0].updated } : null,
      patreon: patreon && patreon.linked ? { patreonUserId: patreon.patreonId, tier: patreon.tier, active: patreon.active, checked: patreon.checked } : null };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = 'dungeon-tracker-' + (account.username || 'data') + '.json'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    const got = '{{plain:home.data.downloaded characters=' + (characters.length === 1 ? '{{plain:home.data.characterOne n=' + characters.length + '}}' : '{{plain:home.data.characterMany n=' + characters.length + '}}') + ' notes=' + (notes.length === 1 ? '{{plain:home.data.noteOne n=' + notes.length + '}}' : '{{plain:home.data.noteMany n=' + notes.length + '}}') + '}}';
    msg(missing ? got + ' ' + (missing === 1 ? '{{plain:home.data.missingOne}}' : '{{plain:home.data.missingMany n=' + missing + '}}') : got, !!missing);
  } catch (e) { msg('{{plain:home.data.couldnTCollectYour}}', true); }
}
// Delete: say exactly what goes, email a code to the account's address (#453: someone holding a signed-in phone can't
// delete it), ask for the username typed out (with or without quotes) and the code, then one last yes/no. The code is
// checked on "Delete everything" (/api/account/confirm), so a wrong one is said before the last question; the server
// refuses the delete itself without it (account.pb.js).
// The server's cascade deletes take the characters, trackers and notes with the account.
// A second tap on "Delete my account" folds it shut again, as Change email and Change password do (QA 26 Nov, #11: it
// drew the box again and wiped what was typed). Enter in the name box is the Delete button.
function askDelete() {
  const me = pb.authStore.record, box = $('#delbox');
  // folding it shut is a "no" too: a permit from a confirmed code goes (#501 item 1, review)
  if (!box.hidden) { box.hidden = true; $('#delacct').setAttribute('aria-expanded', 'false'); account('keep').catch(() => {}); return; }
  box.hidden = false; $('#delacct').setAttribute('aria-expanded', 'true');
  box.innerHTML = `<div class="claim delclaim"><p>{{home.data.deleteAsk}}</p>
    <p class="delask"><label for="delname">{{home.data.deleteType name=${esc(me.username)}}}</label></p>
    <input id="delname" autocomplete="off" autocapitalize="none" spellcheck="false">
    <p class="muted">{{home.account.firstWeEmailYou}}</p><button class="btn" type="button" id="delsend">{{home.account.emailMeACode}}</button><div id="delstep2"></div>
    <div class="row"><button class="btn danger" id="delgo">{{home.data.deleteEverything}}</button><button class="btn" id="delno">{{home.data.keepMyAccount}}</button></div></div>`;
  $('#delno').onclick = () => { box.hidden = true; $('#delacct').setAttribute('aria-expanded', 'false'); account('keep').catch(() => {}); };
  // Enter in the name or the code box is the Delete button (on the inputs: the box itself stays, and a listener on it
  // was added again on every open; review of #453)
  const enterGo = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#delgo').click(); } };
  $('#delname').addEventListener('keydown', enterGo);
  $('#delsend').onclick = () => busy($('#delsend'), async () => {
    const kept = $('#delcode') ? $('#delcode').value : '';
    try { const r = await account('code', { purpose: 'delete' }); msg(''); $('#delsend').textContent = '{{plain:home.login.sendANewCode3}}';
      $('#delstep2').innerHTML = `<p class="pwnote">{{home.account.codeSentTo3}} <b>${esc(r.sent)}</b>.</p><label class="authlbl" for="delcode">{{home.account.code2}}</label><input id="delcode" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">`;
      $('#delcode').value = kept; $('#delcode').addEventListener('keydown', enterGo); $('#delcode').focus(); }
    catch (e) { msg(apiErr(e), true); }
  });
  $('#delgo').onclick = () => busy($('#delgo'), async () => {
    const typed = $('#delname').value.trim().toLowerCase().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '');
    if (typed !== me.username) return msg('{{plain:home.data.thatSNotYour}}', true);
    // the code first: the server answers "Ask for a code first" when none was sent, and says what's wrong with a typed one
    try { await confirmCode('delete', { code: $('#delcode') ? $('#delcode').value.trim() : '' }); } catch (e) { return msg(apiErr(e), true); }
    msg('');
    box.innerHTML = `<div class="claim delclaim dellast"><p>{{home.data.deleteLast name=${esc(me.username)}}}</p>
      <div class="row"><button class="btn danger solid" id="delyes">{{home.data.yesDeleteForever}}</button><button class="btn" id="delno2">{{home.data.noKeepMyAccount}}</button></div></div>`;
    // "No" also drops the delete permit the code gave on the server (#501 item 1), so nobody can delete in the 10 minutes left
    $('#delno2').onclick = () => { box.hidden = true; $('#delacct').setAttribute('aria-expanded', 'false'); account('keep').catch(() => {}); };
    $('#delyes').onclick = () => busy($('#delyes'), async () => {
      try { await pb.collection('users').delete(me.id); signOut(true); msg('{{plain:home.data.yourAccountAndEverything}}'); }
      // the code allows one try (account.pb.js): after a failure a new code is needed, so the box closes and opens
      // fresh with Email me a code, and the message says so (review of #453)
      catch (e) { box.hidden = true; $('#delacct').setAttribute('aria-expanded', 'false'); msg('{{plain:home.data.couldnTDeleteThe}}', true); }
    });
    $('#delno2').focus();   // (the safe answer first, as in askYes)
  });
}
