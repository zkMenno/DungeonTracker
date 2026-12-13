// ── Dungeon Tracker home (/) ───────────────────────────────────────────────────────────────────────────────
// The front page, sign-in and the signed-in home, drawn into #main (index.html is built by tools/build.js). States:
//   signed out  → the front page (#landing, static HTML from src/landing.html) and, on "Get started" or #signin, the sign-in card
//   new player  → onboarding: ① add your D&D Beyond character (how to make it public, read-only promise), ② pick a username
//   returning   → tabs: Characters (yours first, then add one, who can see a tracker) · Campaigns (a card per campaign, join, invite) ·
//                 Account (username, sign-in & security, help) · Your data (download, delete the account), under a
//                 top bar with a ☰ menu (@username, light/dark, feedback, sign out). Signed-in pages wear the front
//                 page's look; each character's own look is picked on its sheet (☰ → Theme).
// Sign-in: an emailed code (new emails get an account on the way), Google / Apple / Discord / Twitch when set up in the
// dashboard (OAuth2; only providers that are filled in show), or email + password, folded away.
// Uses: PocketBase (web/pocketbase.umd.js, loaded first), window.Skin (web/sw-register.js), the account routes in
// server/pb_hooks/account.pb.js, the verify routes in ddb.pb.js. The 🐞 buttons are opened by web/feedback.js.
// A plain script (no modules): its top-level names are globals on this page. No inline handlers in the HTML (CSP):
// every handler is bound here after its HTML is drawn.
const pb = new PocketBase(location.origin);
// first element matching a selector
const $ = s => document.querySelector(s);
// HTML-escape a value
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// tracker visibility values → their labels (Private, Campaign only, Public: #548, Menno 1 Dec 2026; Hidden: #806, only
// you and your campaign's DM, from the least shared to the most)
const VIS = { private: '{{home.list.visPrivate}}', hidden: '{{home.list.visHidden}}', party: '{{home.list.visParty}}', public: '{{home.list.visPublic}}' };
// what each means: the choice's hover text on a computer, the line under it on a phone (Menno, 1 Dec: on the options
// themselves, not in a section of its own)
const VIS_TIP = { private: '{{plain:home.list.visPrivateTip}}', hidden: '{{plain:home.list.visHiddenTip}}', party: '{{plain:home.list.visPartyTip}}', public: '{{plain:home.list.visPublicTip}}' };
const VIS_ICO = { private: '🔑', hidden: '🙈', party: '🍻', public: '🔗' };
// the same setting on someone else's sheet ("My party" would be the reader's, QA 27 Nov)
const VIS_OTHER = { private: '{{home.list.visPrivate}}', party: '{{home.list.sharedWithParty}}', public: '{{home.list.visPublic}}' };
// A character's sharing menu (your own rows): a button with the choice, opening the four choices, each with what it
// means (data-tip: web/hovertip.js shows it on a computer; .vistip is the line under it on a phone, CSS). Campaign
// only waits for Verify (aria-disabled, so its reason still shows on hover). A house menu, not a <select>: a native
// dropdown's options can't carry a description (#548).
const visMenu = c => { const cur = VIS[c.visibility] ? c.visibility : 'private';
  return `<details class="vismenu" data-vis="${esc(c.id)}"><summary class="btn small" aria-label="{{attr:home.list.whoCanSeeThe}}: ${VIS[cur]}"><span class="vissym" aria-hidden="true">${VIS_ICO[cur]}</span><span class="vislbl">${VIS[cur]}</span><span class="viscaret" aria-hidden="true">▾</span></summary>
    <div class="visfold">${Object.keys(VIS).map(k => { const locked = k === 'party' && !c.verified && cur !== 'party', tip = locked ? '{{plain:home.list.visPartyLocked}}' : VIS_TIP[k];
      return `<div class="visrow"><button type="button" data-v="${k}" aria-pressed="${cur === k}"${locked ? ' aria-disabled="true"' : ''} data-tip="${esc(tip)}" data-tip-side><span aria-hidden="true">${VIS_ICO[k]}</span> <span class="visname">${VIS[k]}</span></button><span class="vistip small muted">${esc(tip)}</span></div>`; }).join('')}</div></details>`; };
const PENDING = 'pending-ddb';   // a character link pasted on the front page, added right after sign-in (this tab only)
const isAuto = u => /^player-[a-z0-9]{5}$/.test(u || '');   // the name every new account starts with

// ── Messages and small pop-ups ─────────────────────────────────────────────────────────────────────────────
// A short note in a pop-up at the top of the screen (#msg; bad = shown as an error): gone after a few seconds
// (problems stay longer), or tap it away. Something still in progress ("Sending a code…", ending in …) stays until
// the next message replaces it. msg('') clears it.
let msgTimer = 0;
function msg(t, bad) {
  const m = $('#msg'); clearTimeout(msgTimer);
  m.textContent = t || ''; m.className = 'msg' + (bad ? ' bad' : '') + (t ? ' show' : '');
  if (t && !/…$/.test(t)) msgTimer = setTimeout(() => { m.classList.remove('show'); setTimeout(() => { if (!m.classList.contains('show')) m.textContent = ''; }, 250); }, bad ? 12000 : 3500);
}
// A short centred pop-up for things that should feel finished (a password saved): a big ✓, gone after 3 s or a tap.
function done(title, text) {
  const old = $('#donepop'); if (old) old.remove();
  const p = document.createElement('div'); p.id = 'donepop'; p.className = 'donepop'; p.setAttribute('role', 'status');
  p.innerHTML = `<div class="donecard"><span class="donetick" aria-hidden="true">✓</span><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}</div>`;
  document.body.appendChild(p); requestAnimationFrame(() => p.classList.add('show'));
  const bye = () => { p.classList.remove('show'); setTimeout(() => p.remove(), 250); };
  p.onclick = bye; setTimeout(bye, 3200);
}
// ── Small helpers ──────────────────────────────────────────────────────────────────────────────────────────
// Emails that have a password, as far as this device knows (the last 5, lower-case): the sign-in page opens the
// password box for them. Only a convenience: nothing is decided by it.
const PWK = 'dt-pw-emails';
const pwKnown = em => { try { return (JSON.parse(localStorage.getItem(PWK) || '[]')).includes(String(em || '').trim().toLowerCase()); } catch (_) { return false; } };
const pwRemember = em => { try { const l = JSON.parse(localStorage.getItem(PWK) || '[]'), e = String(em || '').trim().toLowerCase();
  if (e && !l.includes(e)) { l.push(e); localStorage.setItem(PWK, JSON.stringify(l.slice(-5))); } } catch (_) {} };
// a D&D Beyond character id from a link (or a bare number), else null
const ddbId = t => { const m = String(t || '').match(/characters\/(\d{4,12})(?!\d)/) || String(t || '').match(/^\s*(\d{4,12})\s*$/); return m ? +m[1] : null; };   // a longer number is refused, not cut
// sessionStorage that never throws (this tab only): get → null on failure, set(k, null) removes
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (_) {} } };

// ── Signed out: the front page ─────────────────────────────────────────────────────────────────────────────
// Shows the front page (#landing) and the top bar's button. The front page always wears the pirate look (Skin.front).
function showLanding() {
  window.pageTitle();
  const l = $('#landing'); l.hidden = false; document.documentElement.classList.remove('home-app'); $('#main').innerHTML = '';
  const back = !pb.authStore.isValid && window.knownAccounts && window.knownAccounts.get()[0];
  const off = navigator.onLine === false;
  // signed in: the front page is still there to look at (logo or /#front); the button leads back to your characters
  // signed out with a remembered account (#876): show "Back to @name" beside "Roll in" so a kept sign-in is never invisible
  $('#who').innerHTML = pb.authStore.isValid ? '<a class="btn login toplogin" href="/" id="tohome">{{home.top.yourCharacters}} <span aria-hidden="true">→</span></a>'
    : (back ? `<button type="button" class="btn topback" id="backacct"${off ? ' disabled title="{{attr:home.top.switchOffline}}"' : ''}>{{home.top.backToAccount name=${esc(back.record.username || 'player')}}}</button>` : '')
      + '<a class="btn login toplogin" href="#signin" data-go="signin">{{home.top.logIn}} <span aria-hidden="true">→</span></a>';
  if (pb.authStore.isValid) $('#tohome').onclick = e => { e.preventDefault(); history.replaceState(null, '', '/'); renderHome(); window.scrollTo(0, 0); };
  else if (back) $('#backacct').onclick = () => backToAccount(back);
  document.body.classList.add('front'); document.body.classList.remove('signedin'); window.Skin && window.Skin.front(true);
}
// tap the message pop-up to dismiss it
$('#msg').addEventListener('click', () => msg(''));
// Clicks on "Get started" / "Sign in" ([data-go]) anywhere on the page: the sign-in card, or home when signed in.
document.addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault();
  if (pb.authStore.isValid) { history.replaceState(null, '', '/'); renderHome(); window.scrollTo(0, 0); return; }   // signed in: Get started = your characters
  renderLogin(a.dataset.go); });
// "Have your character link ready?": keep it (this tab only) for after sign-in, or add it now when signed in.
// (one box, under the party; How it works, step II links to it)
document.querySelectorAll('form.quicklink').forEach(f => f.addEventListener('submit', e => {
  e.preventDefault();
  const id = ddbId(e.target.url.value), m = e.target.querySelector('.ql-msg');
  if (!id) { m.textContent = '{{plain:home.top.thatDoesnTLook}}'; return; }
  ss.set(PENDING, String(id)); if (pb.authStore.isValid) signedIn(); else renderLogin('signup');   // signed in: add it straight away
}));

// ── Sign in ────────────────────────────────────────────────────────────────────────────────────────────────
// otpId: the pending email-code request (set once a code is sent); providers: OAuth2 providers, fetched once
// social sign-in buttons in this order (Menno: Google, Apple, Discord, Twitch); any other provider after them
// The services' own marks, on the sign-in buttons and the linked logins under Account (Menno chose this over the app's
// no-logos rule: Google's and Apple's sign-in guidelines ask for them). Inline SVG, nothing loaded from them; Apple's follows the text colour.
const ICON = { twitch: '<svg viewBox="0 0 24 24"><path fill="#9146FF" d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/></svg>', google: '<svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>', apple: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>', discord: '<svg viewBox="0 0 24 24"><path fill="#5865F2" d="M20.317 4.37a19.79 19.79 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.618-1.25.077.077 0 00-.079-.037A19.74 19.74 0 003.677 4.37a.07.07 0 00-.032.028C.533 9.046-.319 13.58.099 18.058a.082.082 0 00.031.056 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.042-.106 13.1 13.1 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.078-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 01.079.009c.12.099.246.198.373.292a.077.077 0 01-.007.128 12.3 12.3 0 01-1.873.891.077.077 0 00-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 00.084.029 19.84 19.84 0 006.002-3.03.077.077 0 00.032-.055c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.029zM8.02 15.331c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.332-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.332-.946 2.418-2.157 2.418z"/></svg>' };
const SIGNIN_NAMES = window.SIGNIN_NAMES || {}, OAUTH_ORDER = Object.keys(SIGNIN_NAMES), oauthRank = n => { const i = OAUTH_ORDER.indexOf(n); return i < 0 ? 99 : i; };
let otpId = null, otpEmail = '', providers = null, otpAt = 0;   // otpAt: when the last code was sent (for the countdowns)
// A request that never reached the server (offline, or the network dropped) comes back from the PocketBase SDK as
// status 0 with "Something went wrong."; say what happened instead (27 Oct review: no raw network errors on screen).
const netErr = e => e && e.status === 0 && !e.isAbort ? (navigator.onLine ? '{{plain:common.feedback.cantReach}}' : '{{plain:common.feedback.youReOfflineTry}}') : '';
// The server's own error (5xx, e.g. a restart during a deploy): it isn't the player's mistake, so say so plainly (#68)
const srvErr = e => e && e.status >= 500 ? '{{plain:common.feedback.serverHiccup}}' : '';
const OTP_LIFE = 600, OTP_RESEND = 60;   // a code works 10 minutes (users.otp.duration, migration 1761000000); a new one after a minute
// Draws the sign-in card. mode: 'signin' or 'signup' (only the headings differ: both make an account from an
// emailed code or Google/Apple/Discord/Twitch, #45). Redraws itself after a code is sent, to show the code box. Binds every button on the card.
// The code box's two countdowns, once a second while it's on screen: how long the code still works ("9:41", then
// "This code has run out" at 0), and "Send a new code (0:42)" held back for the first minute. Stops by itself when
// the box goes (sign-in, another email, leaving the page).
let otpTick = null;
function otpTimers(){
  clearInterval(otpTick);
  const mmss = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  const tick = () => {
    const left = $('#otpleft'), life = $('#otplife'), re = $('#otpresend'); if (!left || !re) return clearInterval(otpTick);
    const gone = Math.floor((Date.now() - otpAt) / 1000), l = Math.max(0, OTP_LIFE - gone), w = Math.max(0, OTP_RESEND - gone);
    if (l > 0) left.textContent = mmss(l); else life.innerHTML = '{{home.login.thisCodeHasRun}}';
    re.disabled = w > 0; re.textContent = w > 0 ? '{{plain:home.login.sendANewCode time=' + mmss(w) + '}}' : '{{plain:home.login.sendANewCode2}}';
  };
  tick(); otpTick = setInterval(tick, 1000);
}
async function renderLogin(mode) {
  // signed out, the sign-in card wears the front page's (pirate) look like the landing page; your own look comes
  // back once you're in (header() switches it)
  $('#landing').hidden = true; document.documentElement.classList.remove('home-app'); document.body.classList.remove('front', 'signedin'); window.Skin && window.Skin.front(true); $('#who').innerHTML = '';
  window.pageTitle('{{plain:home.login.signIn}}');
  if (location.hash !== '#signin') history.replaceState(null, '', '/' + location.search + '#signin');   // keeps ?next= (a sheet link opened signed out)
  // the providers come once; a failed fetch (offline, a restart) isn't kept as "none": this card draws without them and
  // asks again in 3 s, once, and again on every later draw (#396: one network error used to hide Google and Apple until a reload)
  let noProv = false;
  if (providers === null) { try { const m = await pb.collection('users').listAuthMethods({ requestKey: null }); providers = ((m.oauth2 && m.oauth2.enabled && m.oauth2.providers) || []).slice().sort((a, b) => oauthRank(a.name) - oauthRank(b.name)); } catch (_) { noProv = true; } }
  const provs = providers || [];
  const pend = ss.get(PENDING);
  // one card: sign-in providers on top when the server has any (Google, Apple, Discord, Twitch, in OAUTH_ORDER),
  // then email with a one-time code, then an optional password; every choice is a real button
  const oauthHtml = l => l.length ? `<div class="oauth">${l.map(p => `<button class="btn oauthbtn" type="button" data-oauth="${esc(p.name)}"><span class="oico" aria-hidden="true">${ICON[p.name] || '🔑'}</span>{{home.login.continueWith name=${esc(p.displayName || p.name)}}}</button>`).join('')}</div>
        <p class="or"><span>{{home.login.orWithYourEmail}}</span></p>` : '';
  // the page's one h1 for screen readers (the card's own title is an h2 under its eyebrow; audit 31 Oct)
  // on wide screens a painted gate stands left of the card (.authart, home.css; decorative, after the card in reading
  // order, its picture only loaded where it shows; Menno, 10 Dec)
  $('#main').innerHTML = `<h1 class="sr-only">{{home.login.signIn}}</h1>
    <div class="authpage"><form id="login" class="card auth">
      <p class="eyebrow">${mode === 'signin' ? '{{home.login.signIn2}}' : '{{home.login.createYourAccount}}'}</p>
      <h2>${mode === 'signin' ? '{{home.login.welcomeBack}}' : '{{home.login.startYourAdventure}}'}</h2>
      <p class="muted authlede">${pend ? '{{home.login.signInAndWe}} ' : ''}{{home.login.newHereSigningIn}}</p>
      ${oauthHtml(provs)}
      <label class="authlbl" for="authemail">{{home.login.email}}</label>
      <div class="authrow">
        <input id="authemail" name="email" type="email" autocomplete="email" required value="${esc(otpEmail)}" placeholder="you@example.com">
        ${otpId ? '' : '<button class="btn primary" name="go" value="code">{{home.login.emailMeACode}}</button>'}
      </div>
      ${otpId ? `<div id="codebox" class="codebox">
        <p>{{home.login.weSentA6}} <b>${esc(otpEmail)}</b>. <span id="otplife">{{home.login.itWorksFor}} <b class="num" id="otpleft">10:00</b>.</span></p>
        <div class="authrow"><input name="code" class="codein" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="123456" aria-label="{{attr:home.login.code}}">
          <button class="btn primary" name="go" value="otp">{{home.login.rollIn}} <span aria-hidden="true">→</span></button></div>
        <div class="row authsub"><button class="btn" name="go" value="resend" id="otpresend" formnovalidate>{{home.login.sendANewCode3}}</button><button class="btn" type="button" id="otpback">{{home.login.useAnotherEmail}}</button></div>
        <p class="small muted">{{home.login.notThereCheckYour}}</p>
      </div>` : '<p class="small muted authhint">{{home.login.weEmailYouA}}</p>'}
      ${/^staging\./.test(location.hostname) ? '<p class="small authhint">{{home.login.stagingCopyItSends}}</p>' : ''}
      <div class="pwsect"><details class="pwbox"${pwKnown(otpEmail) ? ' open' : ''}><summary class="btn">{{home.login.useAPasswordInstead}} <span class="xchev" aria-hidden="true"></span></summary>
        <div class="pwpanel">
          <label class="authlbl" for="authpw">{{home.login.password}}</label>
          <input id="authpw" name="password" type="password" autocomplete="current-password" minlength="8" placeholder="{{attr:home.login.yourPassword}}">
          <div class="row authsub pwgorow"><button class="btn primary" name="go" value="in" id="pwgo">{{home.login.rollIn}} <span aria-hidden="true">→</span></button>
            <button class="linkbtn" type="button" id="pwforgot">{{home.login.forgotYourPassword}}</button></div>
          <p class="pwerr" id="pwerr" role="alert" hidden></p>
        </div>
      </details></div>
      <div class="authfoot"><a class="btn" href="/" id="tofront">{{home.login.rollBackToHome}}</a>${(() => {
        const b = !pb.authStore.isValid && window.knownAccounts && window.knownAccounts.get()[0];
        if (!b) return '';
        const off = navigator.onLine === false;
        return `<button type="button" class="btn backacct" id="backacct"${off ? ' disabled' : ''}>{{home.top.backToAccount name=${esc(b.record.username || 'player')}}}</button>`
          + `<p class="small muted authoff" id="backoff"${off ? '' : ' hidden'}>{{home.top.switchOffline}}</p>`;
      })()}</div>
    </form><div class="authart" aria-hidden="true"></div></div>`;
  const back = $('#otpback'); if (back) back.onclick = e => { e.preventDefault(); otpId = null; renderLogin(mode); };
  const backBtn = $('#backacct'); if (backBtn) backBtn.onclick = () => { const b = window.knownAccounts && window.knownAccounts.get()[0]; if (b) backToAccount(b); };
  // the password box only signs in: new accounts start with an emailed code or Google/Apple/Discord/Twitch, and a password
  // is added afterwards under Account (#45: a password sign-up would show whether an address already has an account)
  // Forgot your password? Sign in with an emailed code instead; the home page then asks for a new password
  // (the pw-reset flag in this tab makes pwPrompt say "Choose a new password")
  $('#pwforgot').onclick = () => {
    if (!$('#authemail').value.trim()) { $('#authemail').focus(); fieldErr($('.pwpanel'), '{{plain:home.login.typeYourEmailFirst}}'); return; }
    ss.set('pw-reset', '1'); fieldErr($('.pwpanel'), '');
    const send = document.querySelector('button[value=code]');
    if (send) $('#login').requestSubmit(send); else { const c = document.querySelector('[name=code]'); if (c) c.focus(); }
  };
  // Enter in the password box signs in with the password. A form's Enter uses its first submit button, which is
  // "Email me a code", so pressing Enter after typing a password used to send a code instead (QA report 26 Nov, #1).
  $('#authpw').addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); $('#login').requestSubmit($('#pwgo')); });
  // an email this device knows has a password: open the password box straight away
  const em = $('#authemail'), pwOpen = () => { if (pwKnown(em.value)) { const d = document.querySelector('.pwbox'); if (!d.open) d.open = true; } };
  em.addEventListener('input', pwOpen); em.addEventListener('change', pwOpen); pwOpen();
  if (otpId) { const c = document.querySelector('[name=code]'); if (c) c.focus(); otpTimers(); }
  $('#tofront').onclick = e => { e.preventDefault(); history.replaceState(null, '', '/'); msg(''); showLanding(); };
  // OAuth2: PocketBase opens the provider in a pop-up and resolves when it's done
  const bindOauth = () => document.querySelectorAll('[data-oauth]').forEach(b => b.onclick = async () => {
    const prov = (providers || []).find(p => p.name === b.dataset.oauth);   // its display name, not the button's text (that has the icon)
    msg('{{plain:home.login.opening name=' + ((prov && prov.displayName) || b.dataset.oauth) + '}}');
    // a stale session would make the server refuse (account.pb.js: no linking to a signed-in account)
    try { pb.authStore.clear(); await pb.collection('users').authWithOAuth2({ provider: b.dataset.oauth }); msg(''); signedIn(); }
    catch (err) { msg('{{plain:home.login.thatSignInDidn}}', true); }
  });
  bindOauth();
  // the providers didn't come: one more try in 3 s; when they do, their buttons go in above the email box (nothing
  // typed is redrawn)
  if (noProv) setTimeout(async () => {
    const card = $('#login'); if (!card || providers !== null || card.querySelector('.oauth')) return;
    try { const m = await pb.collection('users').listAuthMethods({ requestKey: null }); providers = ((m.oauth2 && m.oauth2.enabled && m.oauth2.providers) || []).slice().sort((a, b) => oauthRank(a.name) - oauthRank(b.name)); } catch (_) { return; }
    if (!document.contains(card) || card.querySelector('.oauth') || !providers.length) return;
    card.querySelector('.authlede').insertAdjacentHTML('afterend', oauthHtml(providers)); bindOauth();
  }, 3000);
  // One submit handler for every button (e.submitter.value): code / resend → email a code; otp → sign in with it;
  // in → sign in with a password. Errors stay vague on purpose (no "no such email").
  // The pressed button is off until its request settles (busy(), as on the Account forms), so a double tap on a slow
  // line sends one code, not two of the address's five an hour (#454, break-it A5 on #436). Enter with no button
  // (an older browser) runs it as before.
  $('#login').addEventListener('submit', e => {
    e.preventDefault();
    const btn = e.submitter && e.submitter.closest('button');
    if (btn && btn.disabled) return;
    return btn ? busy(btn, () => loginGo(e)) : loginGo(e);
  });
  async function loginGo(e) {
    const f = e.target, go = e.submitter && e.submitter.value, email = f.email.value.trim().replace(/[A-Z]/g, c => c.toLowerCase());   // any case is the same account (#451; the server does it too)
    if (go === 'code' || go === 'resend') {
      if (!email) return msg('{{plain:home.login.typeYourEmailFirst2}}', true);
      msg('{{plain:home.login.sendingACode}}');
      try { otpId = (await pb.collection('users').requestOTP(email)).otpId; otpEmail = email; otpAt = Date.now(); msg(''); renderLogin(mode); const c = document.querySelector('[name=code]'); if (c) c.focus(); }
      // 429: this email (or this connection) asked for too many codes lately. The server's message says what to do
      // (it differs for accounts with and without a password), so it is shown as it is; the fixed text is the fallback.
      // Anything else: the mail didn't go out.
      catch (err) { const m = String((err && err.response && err.response.message) || '');
        msg(netErr(err) || (err && err.status === 429 ? (m && !/^Too many requests\.?$/i.test(m) ? m : '{{plain:home.login.tooManyCodesAsked}}')
          : '{{plain:home.login.couldnTSendThe}}'), true); }
      return;
    }
    if (go === 'otp') {
      const code = f.code.value.trim(); if (!/^\d{6}$/.test(code)) return msg('{{plain:home.login.theCodeIs6}}', true);
      msg('{{plain:home.login.signingIn}}');
      try { await pb.collection('users').authWithOTP(otpId, code); otpId = null; msg(''); signedIn(); }
      // Two different "too many": a 429 (the server's limit on tries for this email or connection, "Too many
      // attempts") means wait, while "Too many wrong codes" (400, three wrong tries) means this code is used up.
      // a code used on another device or run out: the server says so (data.otpId.code "code_gone", server/
      // pocketbase-main.go codeGone), shown as it is, not "didn't work" (#454, break-it A7 on #436)
      catch (err) { const m = String((err && err.response && err.response.message) || ''), d = (err && err.response && err.response.data) || {};
        if (d.otpId && d.otpId.code === 'code_gone' && m) return msg(m, true);
        msg(netErr(err) || srvErr(err) || (err && err.status === 429 || /Too many attempts|Too many requests/i.test(m) ? '{{plain:home.login.tooManyTriesFor}}'
          : /Too many/.test(m) ? '{{plain:home.login.threeWrongTriesThat}}' : '{{plain:home.login.thatCodeDidnT}}'), true); }
      return;
    }
    const perr = (t, bad) => { const p = $('#pwerr'); if (!p) return msg(t, bad); msg(''); p.textContent = t || ''; p.hidden = !t; };
    const password = f.password.value;
    if (!email) { f.email.focus(); return perr('{{plain:home.login.typeYourEmailFirst2}}', true); }
    if (password.length < 8) { f.querySelector('.pwbox').open = true; return perr('{{plain:home.login.passwordsAreAtLeast}}', true); }
    perr(''); msg('{{plain:home.login.signingIn}}');
    try {
      await pb.collection('users').authWithPassword(email, password);
      pwRemember(email); msg(''); signedIn();
    } catch (err) {
      msg('');
      // offline or unreachable: say so, never "wrong password" (27 Oct review)
      // the server busy (429) or failing (5xx): say that too, never "wrong password" (#68)
      perr(netErr(err) || srvErr(err) || (err && err.status === 429 ? '{{plain:home.login.tooManyPwTries}}'
        : '{{plain:home.login.emailOrPasswordNot}}'), true);
    }
  }
}

// Just signed in: back to where you came from (?next=, same site only), or add the character pasted on the front
// page, or onboarding (no characters yet), or home.
async function signedIn() {
  // another account's data on this device: gone first (#47). Its unsent changes only once the player says so (#405 item
  // 7, Menno 27 Nov "Ask first"): Sign out keeps them for that account (sent when it signs back in), Delete wipes them.
  const me0 = pb.authStore.record && pb.authStore.record.id, waiting = window.claimPending(me0);
  if (waiting) {
    const go = await askYes('{{plain:home.top.otherUnsentTitle}}', waiting === 1 ? '{{plain:home.top.otherUnsentOne n=' + waiting + '}}' : '{{plain:home.top.otherUnsentMany n=' + waiting + '}}',
      '{{plain:home.top.otherUnsentDelete}}', '{{plain:home.top.otherUnsentKeep}}', true);
    if (!go) { pb.authStore.clear(); if (window.knownAccounts) window.knownAccounts.forget(); forgetLists(); window.wipeLocal(true); return renderLogin('signin'); }   // only this account's login goes
  }
  // a character pasted on the front page before signing in (PENDING, sessionStorage) survives the other account's wipe
  const pend0 = ss.get(PENDING); window.claimLocal(me0, true); if (window.knownAccounts && me0) window.knownAccounts.drop(me0); if (pend0 && !ss.get(PENDING)) ss.set(PENDING, pend0);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const next = new URLSearchParams(location.search).get('next');
  // only somewhere on this site (no "//other.site", no tricks with tabs or backslashes). The whole address (u.href)
  // is what goes to the browser, never the path alone: "/.//other.site" parses as this site with the path
  // "//other.site", which on its own reads as another site's address (security review 8 Nov 2026: an open redirect)
  if (next) { try { const u = new URL(next, location.origin);
    if (u.origin === location.origin) { location.href = u.href; return; } } catch (_) {} }
  const pend = ss.get(PENDING); ss.set(PENDING, null);
  if (pend) return addById(+pend, true);
  // has characters? This device's saved list says so at once; only without one the server is asked
  let count = 0;
  try { const me = pb.authStore.record.id; count = (JSON.parse(localStorage.getItem('sheet-list')) || []).filter(c => c.owner === me).length; } catch (_) {}
  if (!count) { count = 1; try { count = (await pb.collection('characters').getList(1, 1, { filter: pb.filter('owner = {:m}', { m: pb.authStore.record.id }), fields: 'id' })).totalItems; } catch (_) {} }
  // back from Patreon (#647): the Account tab finishes the link, also for an account with no character yet (a DM)
  return count || new URLSearchParams(location.search).has('patreon') ? renderHome() : renderOnboarding();
}

// ── Signed-in top bar: the ☰ menu ──────────────────────────────────────────────────────────────────────────
// The signed-in top bar: leaves the front page and points the logo at /#front. These pages keep the front page's
// pirate look (Skin.front: every look's symbol among the background dice); only light/dark follows the device's
// choice. Looks belong to characters now: each sheet's ☰ → Theme.
function header() {
  const me = pb.authStore.record;
  window.pageTitle(me.username ? '{{plain:home.top.accountPage name='+window.possessive(me.username) + '}}' : '{{plain:home.top.yourAccountPage}}');
  $('#landing').hidden = true; document.documentElement.classList.remove('home-app'); document.body.classList.remove('front'); document.body.classList.add('signedin'); window.Skin && window.Skin.front(true);   // .signedin: sheet-wide (home.css)
  const brand = document.querySelector('.top .brand'); if (brand) brand.setAttribute('href', '/#front');   // the logo shows the front page
  topMenu(me);
}
// The ☰ button and its box, in the place of the old "@name · Sign out": who is signed in, Settings (the Account tab,
// where light or dark now lives too: #874, one place per setting), Report a bug or share an idea (web/feedback.js opens it from [data-feedback]) and Sign out. One list of
// rows, so more can join later. A disclosure (button + box, aria-expanded): Escape or a tap outside closes it and
// focus goes back to the button; focus leaving the box closes it too.
function topMenu(me) {
  $('#who').innerHTML = `<button type="button" class="btn tmbtn" id="tmbtn" aria-expanded="false" aria-controls="tmbox" aria-label="{{attr:home.top.menu}}">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
    <div id="tmbox" class="tmbox" hidden>
      <div class="tmhead"><span class="mico" aria-hidden="true">👤</span><span class="dst"><b class="tmuser">@${esc(me.username || me.email)}</b><span>${esc(me.email || '')}</span></span></div>
      ${window.isInstalled && window.isInstalled() ? '' : '<button type="button" class="tmlink" data-install><span class="mico" aria-hidden="true">📲</span><span class="dst"><b>{{common.install.menu}}</b><span>{{common.install.menuSub}}</span></span></button>'}
      <a class="tmlink" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener"><span class="mico" aria-hidden="true">❤️</span><span class="dst"><b>{{home.top.supportDungeonTracker}}</b><span>{{menu.menu.buyACoffeeOn}}</span></span></a>
      <button type="button" class="tmlink" id="tmacct"><span class="mico" aria-hidden="true">⚙️</span><span class="dst"><b>{{home.top.account}}</b><span>{{home.top.accountSub}}</span></span></button>
      <a class="tmlink" href="/help" target="_blank" rel="noopener"><span class="mico" aria-hidden="true">📖</span><span class="dst"><b>{{home.top.help}}</b><span>{{home.top.helpSub}}</span></span></a>
      <button type="button" class="tmlink" data-feedback="bug"><span class="mico" aria-hidden="true">🐞</span><span class="dst"><b>{{menu.menu.reportABugOr}}</b><span class="fit1">{{home.top.goesStraightToThe}}</span></span></button>
      <details class="tmswitch" id="tmswitch"><summary class="tmlink" id="tmswsum"><span class="mico" aria-hidden="true">🔄</span><span class="dst"><b>{{home.top.switchAccount}}</b><span id="tmswsub"></span></span><span class="xchev" aria-hidden="true"></span></summary><div class="tmswlist" id="tmswlist"></div></details>
      <button type="button" class="tmlink" id="out"><span class="mico" aria-hidden="true">↩️</span><span class="dst"><b>{{home.top.signOut}}</b><span>{{home.top.signOutSub}}</span></span></button>
    </div>`;
  const btn = $('#tmbtn'), box = $('#tmbox');
  // opens or closes the box; closing by keyboard puts focus back on the button
  const show = (on, refocus) => { if (on) paintSwitchMenu(); box.hidden = !on; btn.setAttribute('aria-expanded', String(on));
    if (on) { const f = box.querySelector('button'); if (f) f.focus(); } else if (refocus) btn.focus(); };
  paintSwitchMenu();
  btn.onclick = () => show(box.hidden);
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); show(false, true); } });
  btn.addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) show(false, true); });
  box.addEventListener('focusout', e => { if (!box.hidden && e.relatedTarget && !$('#who').contains(e.relatedTarget)) show(false); });
  box.querySelector('[data-feedback]').addEventListener('click', () => show(false));   // the feedback box takes over
  $('#out').onclick = e => { e.preventDefault(); show(false); signOut(); };
  // Account and your data, from anywhere: the only way there for a new account with no character yet (onboarding has
  // no tabs) and for a DM who never adds one (QA report 26 Nov, #2: username, password, units and Delete my account
  // were out of reach). Opens the home page on its Account tab.
  $('#tmacct').onclick = () => { show(false); try { localStorage.setItem('home-tab', 'account'); } catch (_) {}
    if (location.pathname !== '/') { location.href = '/'; return; }
    if (location.hash) history.pushState(null, '', '/'); msg(''); renderHome(); window.scrollTo(0, 0); };
}
// Draws the remembered accounts and "Add another account" inside ☰ → Switch account (#876).
// D3: @username only (ellipsis at 320 px); D6: offline switching allowed while the remembered sign-in hasn't expired,
// while "Add another account" requires a connection.
function paintSwitchMenu() {
  const listEl = $('#tmswlist'), subEl = $('#tmswsub'); if (!listEl || !subEl) return;
  const closeMenu = () => { const box = $('#tmbox'), btn = $('#tmbtn'); if (box) box.hidden = true; if (btn) btn.setAttribute('aria-expanded', 'false'); };
  const curId = pb.authStore.record && pb.authStore.record.id;
  const others = window.knownAccounts ? window.knownAccounts.get(curId) : [];
  const online = navigator.onLine !== false;
  subEl.textContent = others.length ? '{{plain:home.top.switchSubSaved}}' : '{{plain:home.top.switchSubNone}}';
  listEl.innerHTML = others.map(a => {
    const dis = !online && !window.knownAccounts.alive(a.token);
    return `<button type="button" class="tmlink tmswacct" data-switch="${esc(a.record.id)}"${dis ? ' disabled' : ''}>`
      + `<span class="mico" aria-hidden="true">👤</span><span class="dst"><b class="tmacctname">@${esc(a.record.username || 'player')}</b>`
      + (dis ? '<span>{{home.top.switchEndedShort}}</span>' : '') + '</span></button>';
  }).join('')
    + `<button type="button" class="tmlink" id="tmaddacct"${online ? '' : ' disabled'}>`
    + `<span class="mico" aria-hidden="true">➕</span><span class="dst"><b>{{home.top.addAccount}}</b>`
    + (online ? '' : '<span>{{home.top.switchOffline}}</span>') + '</span></button>';
  listEl.querySelectorAll('[data-switch]').forEach(b => b.onclick = () => {
    const target = others.find(x => x.record.id === b.dataset.switch);
    closeMenu();
    if (target) switchAccount(target);
  });
  const addBtn = $('#tmaddacct');
  if (addBtn) addBtn.onclick = () => { closeMenu(); addAnotherAccount(); };
}
// a tap anywhere outside the open ☰ menu closes it
document.addEventListener('click', e => { const box = $('#tmbox'), who = $('#who');
  if (box && !box.hidden && !who.contains(e.target)) { box.hidden = true; $('#tmbtn').setAttribute('aria-expanded', 'false'); } });

// ── New player: ① add your character ───────────────────────────────────────────────────────────────────────
// Step 1 of 2: paste your D&D Beyond link, with how to make the character public. The page's only heading is its h1
// ("Add your character"; the account page's h1 is hidden), the how-to box an h2 (#105: axe, heading order).
// "New to D&D?" (#629): three steps for a player with no character yet, from making one on D&D Beyond (its own
// guide, premade or Quick Build) to pasting the link. On the first "Add your character" screen and the empty
// My characters list; gone once a character exists. Copy and a link only.
// The DM's way in sits right under the title (#869, A1: half the launch audience runs the game, and at the bottom it
// was ~1,150 px down a phone); an account with characters never sees this step.
const newPlayer = () => `<aside class="newdnd" aria-labelledby="newdnd-h"><h2 id="newdnd-h">{{home.newPlayer.title}}</h2>
  <ol><li>{{home.newPlayer.step1}}</li><li>{{home.newPlayer.step2}}</li><li>{{home.newPlayer.step3}}</li></ol></aside>`;
function renderOnboarding() {
  header();
  $('#main').innerHTML = `
    <form id="add" class="card onb">
      <p class="stepno">{{home.onboarding.step1Of2}}</p>
      <h1>{{home.onboarding.addYourCharacter}}</h1>
      <p class="small muted onbdm">{{home.dm.onboard}} <a href="/dm">{{home.dm.open}} <span aria-hidden="true">›</span></a></p>
      <label>{{home.onboarding.yourDndBeyondCharacter}} <input name="url" placeholder="https://www.dndbeyond.com/characters/12345678" required autocomplete="off" inputmode="url"></label>
      <button class="btn primary">{{home.onboarding.addMyCharacter}} <span aria-hidden="true">→</span></button>
      <div class="howto">
        <h2>{{home.onboarding.firstMakeItPublic}}</h2>
        <ol><li>{{home.onboarding.openYourCharacterOn}}</li>
          <li>{{home.onboarding.goToCharacterSettings}}</li>
          <li>{{home.onboarding.copyTheAddressFrom}}</li></ol>
        <p class="promise">{{home.onboarding.readOnlyDungeonTracker}}</p>
      </div>
      ${newPlayer()}
    </form>`;
  $('#add').addEventListener('submit', addCharacter);
  const u = $('#add [name=url]'); if (u) u.focus();
}

// ── New player: ② a username (it's in every sheet link) ────────────────────────────────────────────────────
// Step 2 of 2 (c: the character just added): pick a username, with a live preview of the sheet link, then open
// the sheet. The server checks the name (ddb_utils.js checkUsername) and its message is shown as is.
function renderUsernameStep(c) {
  header();
  const me = pb.authStore.record;
  $('#main').innerHTML = `
    <form id="ustep" class="card onb">
      <p class="stepno">{{home.onboarding.step2Of2}}</p>
      <h1>{{home.onboarding.isIn name=${esc(c.name || '{{plain:home.onboarding.yourCharacter}}')}}}</h1>
      <p>{{home.onboarding.pickAUsernameFor}}</p>
      <p class="linkpreview"><code>${esc(location.host)}/<b id="upv">${esc(me.username)}</b>/${esc(c.ddb_id)}</code></p>
      <label>{{home.onboarding.username}} <input name="u" value="${esc(me.username || '')}" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="20" required></label>
      <p class="small muted">{{home.onboarding.ettersDigits}}</p>
      <div class="row"><button class="btn primary" value="go">{{home.onboarding.openMySheet}} <span aria-hidden="true">→</span></button></div>
    </form>`;
  const inp = $('#ustep [name=u]');
  inp.oninput = () => { $('#upv').textContent = inp.value.trim().toLowerCase() || '…'; };
  $('#ustep').addEventListener('submit', async e => {
    e.preventDefault();
    const u = inp.value.trim().toLowerCase();
    if (u !== me.username) {
      try { const r = await pb.collection('users').update(me.id, { username: u }); pb.authStore.save(pb.authStore.token, r); }
      catch (err) { return msg((err && err.response && err.response.data && err.response.data.username && err.response.data.username.message) || netErr(err) || (err && err.message) || '{{plain:home.onboarding.couldnTSaveThat}}', true); }
    }
    location.href = '/' + (pb.authStore.record.username) + '/' + c.ddb_id;
  });
}

// Sign out: forget the login, all remembered sign-ins (D4, #876), and everything this device kept for the player
// (window.wipeLocal in web/sw-register.js lists what goes and what stays; the app's own sign-outs use the same wipe).
// Nothing on the server changes: the characters stay in the account. force: skip the unsent-changes question (after deleting the account).
async function signOut(force) {
  // changes this device hasn't sent yet (notes written offline, tracker changes) would be lost: ask first
  let unsent = 0; try { unsent = window.unsentChanges().count; } catch (_) {}   // the same rule wipeLocal(true) keeps by (web/sw-register.js)
  if (unsent && !force && !await askYes('{{plain:home.top.signOutWithUnsent}}', (unsent === 1 ? '{{plain:home.top.unsentOne n=' + unsent + '}}' : '{{plain:home.top.unsentMany n=' + unsent + '}}'), '{{plain:home.top.signOutAnyway}}', '', true)) return;
  pb.authStore.clear(); if (window.knownAccounts) window.knownAccounts.forget(); forgetLists();
  window.wipeLocal(false);
  msg(''); history.replaceState(null, '', '/'); showLanding();
}
// Switch account, Add another account, and Back to @name (#876, A5: D1–D6).
let switchingAcct = false;
async function askSwitchUnsent() {
  let unsent = 0; try { unsent = window.unsentChanges().count; } catch (_) {}
  if (!unsent) return true;
  return askYes('{{plain:home.top.switchWithUnsent}}',
    unsent === 1 ? '{{plain:home.top.switchUnsentOne n=' + unsent + '}}' : '{{plain:home.top.switchUnsentMany n=' + unsent + '}}',
    '{{plain:home.top.signOutAnyway}}', '', true);
}
async function switchAccount(acct) {
  if (switchingAcct || !acct || !acct.token || !acct.record || !acct.record.id) return;
  if (!await askSwitchUnsent()) return;
  const fromId = pb.authStore.record && pb.authStore.record.id;
  if (!fromId || fromId === acct.record.id) return;
  switchingAcct = true;
  try {
    let nextTok = acct.token, nextRec = acct.record;
    if (navigator.onLine === false) {
      // D6: offline switching is allowed while the remembered sign-in hasn't expired
      if (!window.knownAccounts || !window.knownAccounts.alive(acct.token)) {
        if (window.knownAccounts) window.knownAccounts.drop(acct.record.id);
        if (pb.authStore.isValid && pb.authStore.record) paintSwitchMenu();
        msg('{{plain:home.top.switchEnded}}', true);
        return;
      }
    } else {
      msg('{{plain:home.top.switching}}');
      let r;
      try {
        r = await pb.send('/api/collections/users/auth-refresh', { method: 'POST', requestKey: null, headers: { Authorization: acct.token } });
      } catch (e) {
        if (window.loginGone(e)) {
          if (window.knownAccounts) window.knownAccounts.drop(acct.record.id);
          if (pb.authStore.isValid && pb.authStore.record) paintSwitchMenu();
          msg('{{plain:home.top.switchEnded}}', true);
        } else {
          msg(netErr(e) || srvErr(e) || '{{plain:home.top.switchTryAgain}}', true);
        }
        return;
      }
      // Take the answer only if its record id is B's and the saved record is still A's (compare ids, not tokens)
      const nowId = pb.authStore.record && pb.authStore.record.id;
      if (!r || !r.token || !r.record || r.record.id !== acct.record.id || r.record.collectionName !== 'users' || nowId !== fromId) { msg(''); return; }
      nextTok = r.token; nextRec = r.record;
    }
    // Read A's current token NOW (after refresh), save A, signal other tabs, wipe & claim for B before saving B
    const curTok = pb.authStore.token, curRec = pb.authStore.record;
    if (window.knownAccounts) {
      if (curTok && curRec) window.knownAccounts.put(curTok, curRec);
      window.knownAccounts.drop(nextRec.id);
      window.knownAccounts.switching();
    }
    forgetLists();
    window.claimLocal(nextRec.id, true);
    pb.authStore.save(nextTok, nextRec);
    location.replace('/');
  } finally { switchingAcct = false; }
}
async function addAnotherAccount() {
  if (switchingAcct) return;
  if (navigator.onLine === false) return msg('{{plain:home.top.switchOffline}}', true);
  if (!await askSwitchUnsent()) return;
  const curTok = pb.authStore.token, curRec = pb.authStore.record;
  if (window.knownAccounts) {
    if (curTok && curRec) window.knownAccounts.put(curTok, curRec);
    window.knownAccounts.switching();
  }
  forgetLists();
  window.wipeLocal(false);
  pb.authStore.clear();
  msg(''); renderLogin('signin');
}
async function backToAccount(acct) {
  if (switchingAcct || pb.authStore.isValid || !acct || !acct.token || !acct.record || !acct.record.id) return;
  if (navigator.onLine === false) return msg('{{plain:home.top.switchOffline}}', true);
  switchingAcct = true; msg('{{plain:home.top.switching}}');
  try {
    let r;
    try {
      r = await pb.send('/api/collections/users/auth-refresh', { method: 'POST', requestKey: null, headers: { Authorization: acct.token } });
    } catch (e) {
      if (window.loginGone(e)) {
        if (window.knownAccounts) window.knownAccounts.drop(acct.record.id);
        if (!$('#landing').hidden) showLanding(); else renderLogin('signin');
        msg('{{plain:home.top.switchEnded}}', true);
      } else {
        msg(netErr(e) || srvErr(e) || '{{plain:home.top.switchTryAgain}}', true);
      }
      return;
    }
    if (!r || !r.token || !r.record || r.record.id !== acct.record.id || r.record.collectionName !== 'users' || pb.authStore.isValid) { msg(''); return; }
    if (window.knownAccounts) {
      window.knownAccounts.drop(r.record.id);
      window.knownAccounts.switching();
    }
    forgetLists();
    window.claimLocal(r.record.id, true);
    pb.authStore.save(r.token, r.record);
    location.replace('/');
  } finally { switchingAcct = false; }
}
function syncSwitchOnline() {
  const online = navigator.onLine !== false;
  const backBtn = $('#backacct');
  if (backBtn) { backBtn.disabled = !online; if (online) backBtn.removeAttribute('title'); else backBtn.setAttribute('title', '{{plain:home.top.switchOffline}}'); }
  const backOff = $('#backoff'); if (backOff) backOff.hidden = online;
  if (pb.authStore.isValid && $('#tmswlist')) paintSwitchMenu();
}
window.addEventListener('online', syncSwitchOnline);
window.addEventListener('offline', syncSwitchOnline);
// Drops what loadLists kept in memory for the account that was signed in (its sheets, its tables with their join
// codes, the file token): the next account to sign in on this tab must never see them, not even for a moment (#388).
function forgetLists() { loadLists.list = null; loadLists.tables = null; loadLists.pics = null; loadLists.token = ''; loadLists.drawn = false; loadLists.me = null; }

// ── Returning player: the home tabs ────────────────────────────────────────────────────────────────────────
// A section heading with its icon (an emoji from src/icons.json: web/icons.js draws it as the app's own icon).
const secH = (emoji, title) => `<h2 class="sech"><span class="emo" aria-hidden="true">${emoji}</span>${title}</h2>`;
// ── Coffee card: a now-and-then thank-you nudge ─────────────────────────────────────────────────────────────
// Free app, a tip jar: like Sublime Text's occasional "please buy", but rarer and never mid-game. The sheet counts
// play days on this device (dt-coffee: {days, last, next, gave, backAt}, web/sheet-boot.js); the card shows on the
// home page (never on the sheet) once days reaches next: the 3rd play day first, then 10 play days after each Not now
// or coffee tap. "I already did" (honour system) puts it away for a quarter: it comes back once 90 calendar days have
// passed AND they've played 3 more days (someone who stopped playing isn't asked), then thanks them for before.
// Nothing leaves the device.
const COFFEE_FIRST = 3, COFFEE_AGAIN = 10, COFFEE_GAVE_DAYS = 90, COFFEE_GAVE_PLAYS = 3, DAY_MS = 86400000;
// reads or saves the counter (never throws: private windows and full storage just mean no card)
const coffeeState = c => { try { if (c) localStorage.setItem('dt-coffee', JSON.stringify(c)); return JSON.parse(localStorage.getItem('dt-coffee') || '{}'); } catch (_) { return {}; } };
// the card's HTML, or '' when it isn't time
function coffeeCard() {
  let c = coffeeState();
  // the first version's "done" (gone for good) becomes a quarter's break from now
  if (c.done) { delete c.done; c = coffeeState(Object.assign(c, { gave: true, backAt: Date.now() + COFFEE_GAVE_DAYS * DAY_MS, next: Math.max(c.next || 0, (c.days || 0) + COFFEE_GAVE_PLAYS) })); }
  if ((c.days || 0) < (c.next || COFFEE_FIRST) || (c.backAt && Date.now() < c.backAt)) return '';
  const back = !!c.gave;   // gave before: thank them, not the first-time pitch
  return `<section class="card coffeecard" id="coffee" aria-labelledby="coffee-h"><h2 id="coffee-h">${back ? '{{home.coffee.backTitle}}' : '{{home.coffee.title}}'}</h2><p>${back ? '{{home.coffee.backText}}' : '{{home.coffee.text}}'}</p>
    <div class="row btnrow"><button type="button" class="btn quiet" data-coffee="done">{{home.coffee.already}}</button><button type="button" class="btn" data-coffee="later">{{home.coffee.later}}</button>
    <a class="btn primary" data-coffee="go" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener">{{home.coffee.go}}</a></div></section>`;
}
// its buttons: Not now and the coffee link push the next one 10 play days on; I already did: a thank-you, then a quarter off
function bindCoffee() {
  const card = $('#coffee'); if (!card) return;
  card.addEventListener('click', e => {
    const b = e.target.closest('[data-coffee]'); if (!b) return;
    const c = coffeeState(), k = b.dataset.coffee;
    coffeeState(Object.assign(c, k === 'done' ? { gave: true, backAt: Date.now() + COFFEE_GAVE_DAYS * DAY_MS, next: (c.days || 0) + COFFEE_GAVE_PLAYS }
      : { next: (c.days || 0) + COFFEE_AGAIN }));
    if (k === 'done') { card.innerHTML = '<p class="coffeethanks">{{home.coffee.thanks}}</p>'; setTimeout(() => card.remove(), 2500); }
    else card.remove();   // the link still opens (new tab): only the card goes
  });
}

// the tab bar stuck at the top (home.css .hometabs, top 8px): .stuck lays a page-coloured strip over the gap above it
// (QA 27 Nov: scrolled cards showed through)
addEventListener('scroll', () => { const n = document.querySelector('.hometabs'); if (n) n.classList.toggle('stuck', n.getBoundingClientRect().top <= 8.5); }, { passive: true });
// Draws the signed-in home: the four tabs, the Characters tab opening on My characters, with Add a character and
// (while it's still player-xxxxx) the username card under the list. Binds every card, then loads the lists.
// (Menno, 8 Nov: returning players reach their sheet first. A player with no characters yet sees a one-line empty
// list, so Add a character is still the first thing they meet.)
async function renderHome() {
  window.claimLocal(pb.authStore.record && pb.authStore.record.id);   // nothing of another account is drawn (#47)
  header();
  const me = pb.authStore.record, auto = isAuto(me.username);
  // tabs keep the page short: Characters, Campaigns, Account and Your data (the last one opened is remembered).
  // Campaigns keeps its old key "party" (#321: renamed from Party), so a device that last showed it opens it again.
  const TABS = [['chars', '🎲', '{{home.list.characters}}'], ['party', '🏰', '{{home.camps.tab}}'], ['account', '⚙️', '{{home.list.account2}}'], ['data', '🗄️', '{{home.list.yourData}}']];
  // on a laptop the tabs are a side menu on the left (home.css .homelayout; Menno, 2 Dec, #566); phones keep the bar
  $('#main').innerHTML = '<h1 class="sr-only">{{home.top.yourAccountPage}}</h1>' + dmEntry()
    + '<div class="homelayout"><nav class="hometabs" role="tablist" aria-label="{{attr:home.list.sections}}" data-title="{{attr:home.list.menu}}">' + TABS.map(([k, e, t]) => `<button type="button" role="tab" data-hometab="${k}"><span aria-hidden="true">${e}</span> ${t}</button>`).join('') + '</nav>'
    + `<div class="htab" data-tab="chars">
    <section class="card mycard">${secH('🎲', '{{home.list.myCharacters}}')}<div id="mine" class="list"><p class="muted">{{home.list.loading}}</p></div></section>
    <section class="card addcard">${secH('➕', '{{home.list.addACharacter}}')}
      <form id="add" class="addrow"><input name="url" placeholder="{{attr:landing.quick.placeholder}}" required autocomplete="off" inputmode="url" aria-label="{{attr:home.list.dndBeyondCharacterLink}}"><button class="btn primary">{{home.list.add}}</button></form>
      <p class="small muted addnote">{{home.list.theCharacterMustBe}}</p><p class="small addsteps">{{home.list.stepByStep}}</p>${auto ? unNudge(me) : ''}</section>
    ${coffeeCard()}
    </div>
    <div class="htab" data-tab="party">${campHead()}<div id="shared" class="camps"><p class="muted">{{home.list.loading}}</p></div>` + joinCard() + inviteCard() + '</div>'
    + '<div class="htab" data-tab="account">' + settingsCard(me) + secCard(me) + patreonCard() + helpCard() + '</div><div class="htab" data-tab="data">' + dataCard() + '</div></div>';
  // shows one tab and remembers it on this device
  // (a proper tab widget for screen readers: each tab names its panel, only the chosen tab is in the Tab order, and
  // ← / → (↑ / ↓ in the side menu) / Home / End move between tabs)
  const showTab = k => { document.querySelectorAll('.htab').forEach(t => { t.hidden = t.dataset.tab !== k; t.id = 'htab-' + t.dataset.tab; t.setAttribute('role', 'tabpanel'); t.setAttribute('aria-labelledby', 'hbtn-' + t.dataset.tab); });
    document.querySelectorAll('[data-hometab]').forEach(b => { const on = b.dataset.hometab === k; b.id = 'hbtn-' + b.dataset.hometab; b.setAttribute('aria-controls', 'htab-' + b.dataset.hometab); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    try { localStorage.setItem('home-tab', k); } catch (_) {} };
  document.querySelectorAll('[data-hometab]').forEach(b => b.onclick = () => showTab(b.dataset.hometab));
  document.querySelector('.hometabs').addEventListener('keydown', e => {
    const l = [...document.querySelectorAll('[data-hometab]')], i = l.indexOf(document.activeElement); if (i < 0) return;
    const j = /^Arrow(Right|Down)$/.test(e.key) ? (i + 1) % l.length : /^Arrow(Left|Up)$/.test(e.key) ? (i - 1 + l.length) % l.length : e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : -1;
    if (j < 0) return; e.preventDefault(); showTab(l[j].dataset.hometab); l[j].focus();
  });
  let last = 'chars'; try { last = localStorage.getItem('home-tab') || 'chars'; } catch (_) {}
  showTab(TABS.some(t => t[0] === last) ? last : 'chars');
  pwPrompt(me);
  $('#add').addEventListener('submit', addCharacter); $('#uname').addEventListener('submit', saveName);
  { const u = $('#uname [name=u]'); u.addEventListener('input', () => { $('#unpv').textContent = u.value.trim().toLowerCase() || 'name'; }); }   // the example link follows what you type
  const ug = $('#unnudgego'); if (ug) ug.onclick = () => { showTab('account'); const i = $('#uname [name=u]'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); i.select(); } };
  paintPatreon(); patreonBack(showTab);
  bindSec(); bindUnits(me); bindMode(); $('#export').onclick = () => busy($('#export'), exportData); $('#delacct').onclick = askDelete; bindInvite(); bindCoffee(); bindCampaigns();
  await loadLists();
}

// ── Characters tab: invite, last sheet, username ───────────────────────────────────────────────────────────
// Invite your party: the front page's address with a short note, through the phone's share sheet or the clipboard.
// No referral codes or tracking: the link is the plain front page.
const INVITE = '{{plain:home.invite.heyIFoundAn}}';
// the invite card's HTML
const inviteCard = () => `<section class="card invite">${secH('✉️', '{{home.invite.inviteYourParty}}')}
    <p class="small muted">{{home.invite.playingWithFriendsWho}}</p>
    <div class="row saverow"><button class="btn" id="invcopy">{{home.invite.copyLink}}</button><button class="btn primary" id="invshare">{{home.invite.shareInvite}}</button></div></section>`;
// The DM screen (/dm, web/dm.js): its own entry at the top of the home page, above the tabs, on every tab (#322;
// it used to be a card at the bottom of the Party tab, where DMs didn't find it). A DM'd campaign's card also has Run as DM.
const dmEntry = () => `<div class="dmlinkcard dmentry"><span class="small muted">{{home.dm.entryText}}</span><a class="btn small" href="/dm"><span aria-hidden="true">🛡️</span> {{home.dm.entry}}</a></div>`;
// Copy puts note + link on the clipboard; Share uses the share sheet where there is one, else copies.
function bindInvite() {
  const url = location.origin + '/';
  const copy = async () => { try { await navigator.clipboard.writeText(INVITE + ' ' + url); msg('{{plain:home.invite.copiedPasteItIn}}'); } catch (_) { msg('{{plain:home.invite.copyThisLink url=' + url+'}}'); } };
  $('#invcopy').onclick = copy;
  $('#invshare').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: '{{home.invite.dungeonTracker}}', text: INVITE, url }); } catch (_) {} } else copy();
  };
}

// The id of the last sheet opened on this device (sheet-boot.js saves it), or null. If it's still in one of your
// lists, that character's row gets a 🎲 Continue → button on the right.
function lastSheetId() { try { const l = JSON.parse(localStorage.getItem('last-sheet')); return l && l.id; } catch (_) { return null; } }

// a sheet's address: /<username>/<D&D Beyond id>
const sheetLink = c => '/' + c.handle + '/' + c.ddb_id;

// ── Account tab → Settings (#874, UX audit A2): username, units and light or dark in one card, first on the tab.
// Each setting has this one place; the ☰ menu's Settings row leads here. Light or dark is this device's dt-mode (as the
// ☰ switch was): the home, DM, help and legal pages wear it, and so do your own sheets until one is picked on a sheet.
const settingsCard = me => `<section class="card" id="settings">${secH('⚙️', '{{home.settings.title}}')}${nameCard(me)}${unitsCard(me)}${modeRow()}</section>`;
// Your username: it's in every sheet link. New accounts get player-xxxxx; while it is, the Characters tab carries a
// one-line nudge (unNudge) leading here.
function nameCard(me) {
  const auto = isAuto(me.username);
  return `<form id="uname" class="setrow"><h3 class="seth">{{home.account.yourUsername}}</h3>
      <p class="small muted">{{home.account.yourSheetLinksLook}} <code>${esc(location.host)}/<b id="unpv">${esc(me.username || 'name')}</b>/123456789</code>${auto ? ' {{home.account.pickYourOwnBefore}}' : '{{home.account.changingChangesLinks}}'}</p>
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
  if (u === me.username) return msg('{{plain:home.account.thatSAlreadyYour}}');
  try { const r = await pb.collection('users').update(me.id, { username: u }); pb.authStore.save(pb.authStore.token, r); msg('{{plain:home.account.savedYourLinksNow name=' + r.username + '}}'); renderHome(); }
  catch (err) { msg((err && err.response && err.response.data && err.response.data.username && err.response.data.username.message) || netErr(err) || (err && err.message) || '{{plain:home.account.couldnTSaveThat}}', true); }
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
// Errors about a password show right under its boxes (not as a pop-up at the top or bottom of the page).
// fieldErr(box, '') hides it.
function fieldErr(box, text) {
  let p = box.querySelector('.pwerr');
  if (!p) { p = document.createElement('p'); p.className = 'pwerr'; p.setAttribute('role', 'alert');
    const row = box.querySelector('.saverow'); if (row) row.before(p); else box.appendChild(p); }   // above the Save button
  p.textContent = text || ''; p.hidden = !text;
  if (text) msg('');
}
// the server's message for a failed request, or a general one
const apiErr = e => netErr(e) || (e && e.response && e.response.message) || (e && e.message) || '{{home.account.thatDidnTWork}}';
// POST to an account route (server/pb_hooks/account.pb.js) as the signed-in user
const account = (path, body) => pb.send('/api/account/' + path, { method: 'POST', body: body || {} });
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
function keepSignedIn(r) { if (r && r.token) pb.authStore.save(r.token, Object.assign({}, r.record, { email: r.email }));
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
      if (code) return saved(await account('confirm', { code: code.value.trim(), password: pw }));   // second round: with the code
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
// logins linked to this account, each with Remove (security audit 1 Nov 2026: a login someone attached from a
// borrowed phone could not be seen or removed before) · sign out on other devices
const secCard = me => `<section class="card sec">${secH('🛡️', '{{home.account.signInSecurity}}')}
    <div class="secrow"><div><b>{{home.account.email}}</b><span class="muted" id="secemail">${esc(me.email || '')}</span></div><button class="btn xbtn" type="button" id="secem" aria-expanded="false">{{home.account.changeEmail}} <span class="xchev" aria-hidden="true"></span></button></div>
    <div class="secbox" id="secembox" hidden></div>
    <div class="secrow"><div><b>{{home.account.password2}}</b><span class="muted" id="secpwtxt"></span></div><div class="row secbtns"><button class="btn xbtn" type="button" id="secpw" aria-expanded="false"><span id="secpwlbl"></span> <span class="xchev" aria-hidden="true"></span></button></div></div>
    <div class="secbox" id="secpwbox" hidden></div>
    <div class="secsocial"><div class="secrow"><div><b>{{home.account.linkedTitle}}</b><span class="muted" id="seclinktxt">{{home.account.linkedLoading}}</span></div></div>
    <div id="seclinks"></div><p class="small muted seclinkhow">{{home.account.linkedHow}}</p></div>
    <div class="secrow"><div><b>{{home.account.signinsTitle}}</b><span class="muted" id="secsintxt">{{home.account.signinsWhat}}</span></div></div>
    <ul class="secsins" id="secsins" aria-labelledby="secsintxt"></ul>
    <div class="secrow"><div><b>{{home.account.otherDevices}}</b><span class="muted">{{home.account.lostAPhoneOr}}</span></div><button class="btn" type="button" id="secout">{{home.account.signOutEverywhereElse}}</button></div></section>`;
// Binds the security card. Email and password each fold open a box (one at a time): ask for code(s) first, then
// confirm. Remove password and Sign out elsewhere ask yes/no first. Every change keeps this device signed in.
function bindSec() {
  // folds a box open (filled with html) or shut, closing the other; returns whether it's now open
  const toggle = (box, html, other) => { $(other).hidden = true; const b = $(box); b.hidden = !b.hidden; if (!b.hidden) b.innerHTML = html;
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
          try { const r = await account('confirm', { code: $('#emcode').value.trim(), code2: $('#emcode2').value.trim() }); keepSignedIn(r);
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
          try { const r = await account('confirm', { code: $('#pwcode').value.trim(), password: pw }); keepSignedIn(r);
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
  // the outside logins linked to this account (Google, Apple, Discord, Twitch), each with its mark and Remove, in their own panel. PocketBase's own
  // _externalAuths rules let a player list and delete only their own. Emailed codes always still work, so removing
  // the last one never locks anyone out.
  const NAMES = SIGNIN_NAMES;
  const paintLinks = async () => {
    const box = $('#seclinks'), txt = $('#seclinktxt'); if (!box || !txt) return;
    let list = [];
    try { list = await pb.collection('_externalAuths').getFullList({ filter: pb.filter('recordRef = {:id}', { id: pb.authStore.record.id }), requestKey: null }); }
    catch (_) { txt.textContent = '{{plain:home.account.linkedCouldnt}}'; box.innerHTML = ''; return; }
    txt.textContent = list.length ? '{{plain:home.account.linkedSome}}' : '{{plain:home.account.linkedNone}}';
    box.innerHTML = list.map(l => `<div class="secrow seclink"><div><b class="seclinkname"><span class="oico" aria-hidden="true">${ICON[l.provider] || '🔑'}</span>${esc(NAMES[l.provider] || l.provider)}</b></div><button class="btn danger small" type="button" data-unlink="${esc(l.id)}" data-name="${esc(NAMES[l.provider] || l.provider)}">{{home.account.disconnect}}</button></div>`).join('');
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
// Units (Account tab): metres and kilograms, or feet and pounds, as the default on every sheet you open (users.units,
// pb_migrations/1763100000_units.js). A character can override it on its own sheet (☰ → Customise → Units, engine §3b).
const unitsCard = me => {
  const cur = me.units === 'imperial' ? 'imperial' : 'metric', b = (u, t) => `<button type="button" data-units="${u}" aria-pressed="${cur === u}">${t}</button>`;
  return `<div class="setrow" id="unitscard"><h3 class="seth" id="unitslbl">{{home.units.title}}</h3>
    <p class="small muted">{{home.units.what}}</p>
    <div class="pwseg unitseg" role="group" aria-labelledby="unitslbl">${b('metric', '{{home.units.metric}}')}${b('imperial', '{{home.units.imperial}}')}</div>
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
    <div class="row"><button class="btn" type="button" data-feedback="bug">{{home.help.reportABug}}</button><button class="btn" type="button" data-feedback="idea">{{home.help.shareAnIdea}}</button></div></section>`;
// ── Patreon supporter card (#647; server/patreon.go) ────────────────────────────────────────────────────────
// Hidden until GET /api/patreon/me answers (404 while the server has no Patreon client). Perks are storage and a badge
// only, never a feature (project doc claude/referral-spec.md "Never a reward"). Linking: Patreon sends the browser back
// to /?patreon=back&code=…&state=…#account and this page finishes it with the player's own sign-in, so no cookie is
// needed (the privacy page says the app uses none). Moves into the private supporters module with the server part (#651).
const sizeText = b => b >= 1 << 30 ? (Math.round(b / (1 << 30) * 10) / 10) + ' GB' : Math.round(b / (1 << 20)) + ' MB';
const patreonCard = () => '<section class="card" id="patreoncard" hidden></section>';
async function paintPatreon() {
  const c = $('#patreoncard'); if (!c) return;
  let me; try { me = await pb.send('/api/patreon/me', { requestKey: null }); } catch (_) { c.hidden = true; return; }
  c.innerHTML = `${secH('🎗️', '{{home.patreon.title}}')}${me.active ? '<p><span class="betatag">{{home.patreon.badge}}</span></p>' : ''}
    <p class="small muted">${me.linked ? (me.active ? '{{home.patreon.active}}' : '{{home.patreon.inactive}}') : '{{home.patreon.what}} {{home.patreon.seePage}}'}</p>
    <p class="small">{{home.patreon.storage used=${esc(sizeText(+me.usedBytes || 0))} quota=${esc(sizeText(+me.quotaBytes || 0))}}}</p>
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
    <p class="small muted">{{home.data.everythingThisAppKeeps}}</p>
    <div class="row"><button class="btn" id="export">{{home.data.downloadMyData}}</button></div></section>
  <section class="card dangerzone">${secH('⚠️', '{{home.data.theDangerZone}}')}
    <p class="small muted">{{home.data.deletingYourAccountRemoves}}</p>
    <div class="row"><button class="btn danger xbtn" id="delacct" aria-expanded="false">{{home.data.deleteMyAccount}} <span class="xchev" aria-hidden="true"></span></button></div>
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
    try { await account('confirm', { code: $('#delcode') ? $('#delcode').value.trim() : '' }); } catch (e) { return msg(apiErr(e), true); }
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

// ── Character lists ────────────────────────────────────────────────────────────────────────────────────────
// A character's D&D Beyond portrait link (data.avatar) if it is safe to show: https on dndbeyond.com or one of its
// subdomains. Anything else (no portrait, another site, not a link) gives '' and the row shows the initials.
// ownPic: a character's own uploaded picture (#83, server/portrait.go), with the file token loadLists fetched; '' when
// it has none or there's no token (offline: the saved list draws with D&D Beyond's portrait).
function ownPic(c) {
  return c.portrait && loadLists.token ? pb.files.getURL(c, c.portrait, { token: loadLists.token }) : '';
}
// A character's face for a row: its picture (own upload first, then D&D Beyond's) over its initials; the list rows and
// the Campaigns tab's "Your characters" (#408, Menno 26 Nov: his own row had no picture) both use it.
// The first letters of a name's first two words, each a whole character as the eye sees it (an emoji, an accented
// letter), not half of one: "🐉 Élodie" gives 🐉É, not "?" (#455, break-it N1). A word's first letter, digit or emoji,
// skipping symbols ("ˋ<img…" gave "<S", #224); none: '' and the plain crest. The sheet does the same (02-boot.js INITIALS).
function initials(name) {
  let seg; try { seg = new Intl.Segmenter(); } catch (_) {}
  const first = w => (seg ? [...seg.segment(w)].map(x => x.segment) : Array.from(w)).find(g => /^(?!\p{Lm})[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(g)) || '';
  return String(name || '').split(/\s+/).map(first).filter(Boolean).slice(0, 2).map(g => g.toUpperCase()).join('');
}
// Race and classes under a character's name. "Not synced yet" only while D&D Beyond hasn't answered (no classes list
// at all); a synced sheet with no race or class says nothing (#224, break-it N5). The list rows and the Campaigns tab.
function charWhat(d) {
  return [d.race && d.race.name, (d.classes || []).map(k => k.name + ' ' + k.level).join(' / ')].filter(Boolean).join(' ')
    || (Array.isArray(d.classes) ? '' : '{{plain:home.list.notSyncedYet}}');
}
function charFace(c) {
  const pic = ownPic(c) || avatarSrc((c.data || {}).avatar), ini = initials(c.name);
  return `<span class="chpic" data-i="${esc(ini)}" aria-hidden="true">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
}
function avatarSrc(u) {
  if (!u) return '';
  try { const url = new URL(String(u)); return url.protocol === 'https:' && /(^|\.)dndbeyond\.com$/i.test(url.hostname) ? url.href : ''; } catch (_) { return ''; }
}
// Fills the Characters list and the Campaigns tab's cards (with the sheets shared with you), with visibility and verify controls on
// your own. The list is saved on this device, so it still shows offline.
async function loadLists() {
  const me = pb.authStore.record.id;
  if (loadLists.me !== me) forgetLists();   // another account than the last one drawn: start from nothing (#388)
  loadLists.me = me;
  window.claimLocal(me);   // only this account's saved list is drawn (#47)
  let list = [], ftok = null, failed = false;   // ftok: the file token fetched below, kept only while the same account holds
  // first the list this device saw last (instantly, also on a weak signal), then the server's, drawn again
  if (document.querySelector('#mine .muted') && !loadLists.drawn) { try { const old = JSON.parse(localStorage.getItem('sheet-list')); if (Array.isArray(old) && old.length) drawLists(old, me); } catch (_) {} }
  // two small queries instead of every sheet the rules let you see: your own, then the ones your party shares
  // (Campaign only, or Public, in one of your campaigns). Other public sheets are link-only. Named by their values, never
  // "not private": a Hidden sheet your DM role lets you read is neither shared with you nor yours to keep here (#806).
  const F = 'id,collectionId,name,owner,handle,campaign,visibility,verified,ddb_id,updated,pinned,archived,sort,portrait,data.race.name,data.classes,data.campaign,data.avatar';
  // the tables you're at or run (GET /api/tables: who's at each, which you're the DM of), asked alongside, for the
  // Campaigns tab's cards; only in memory (it holds the tables' join codes), so offline the cards show without them
  const tablesP = pb.send('/api/tables', { requestKey: null }).then(r => (r && r.tables) || [], () => null);
  // the campaign pictures of those tables (#536; table_pics' rule: only tables you're at or run), with a file token
  const picsP = pb.collection('table_pics').getFullList({ fields: 'id,collectionId,collectionName,table,small', requestKey: null })
    .then(async l => { let tok = ''; try { tok = l.length ? await pb.files.getToken({ requestKey: null }) : ''; } catch (_) { return null; } return Object.fromEntries(l.map(r => [r.table, pb.files.getURL(r, r.small, { token: tok })])); }, () => null);
  try { const col = pb.collection('characters');
    const own = await col.getFullList({ sort: 'name', fields: F, filter: pb.filter('owner = {:m}', { m: me }) });
    const camps = [...new Set(own.map(c => c.campaign).filter(Boolean))].slice(0, 20), p = { m: me };
    camps.forEach((c, i) => { p['c' + i] = c; });
    const inMine = camps.map((c, i) => 'campaign = {:c' + i + '}').join(' || ');
    const others = inMine ? await col.getFullList({ sort: 'name', fields: F, filter: pb.filter('owner != {:m} && (visibility = "party" || visibility = "public") && (' + inMine + ')', p) }) : [];
    list = own.concat(others);
    // own pictures (#83) need a file token (a few minutes; one for the whole list): without one, D&D Beyond's portrait
    try { ftok = list.some(c => c.portrait) ? await pb.files.getToken() : ''; } catch (_) { ftok = ''; }
    // saved only while the same login holds: a sign-out meanwhile (the login check failing) has wiped this device (#47)
    if (pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id === me) try { localStorage.setItem('sheet-list', JSON.stringify(list)); } catch (_) {} }
  catch (e) {
    // cancelled because a newer list load started (the SDK cancels the older of two to the same address): that one
    // draws, so this one stops without a word; it used to say "lost in the fog" over a list that was fine (#304)
    if (e && e.isAbort) return;
    // offline: the last list this device saw (sheets opened before open offline too); without one, this account's
    // own offline sheet copies (sheet-cache-<id>, whole records), so a player who only ever opened a sheet by its link
    // isn't shown the new-player steps (#875, A4). failed: drawLists then never reads an empty list as "no characters".
    try { list = JSON.parse(localStorage.getItem('sheet-list')) || []; } catch (_) { list = []; }
    if (!list.length) list = cachedOwn(me);
    failed = true;
    if (list.length) msg(navigator.onLine ? '{{plain:home.list.couldnTLoadYour}}' : '{{plain:home.list.offlineShowingTheSheets}}', navigator.onLine); }
  // still the same account? A sign-out (and another sign-in) while these were loading must not draw them (#388)
  const still = () => pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id === me;
  if (!still()) return;
  if (ftok !== null) loadLists.token = ftok;
  loadLists.drawn = true; loadLists.list = list;
  drawLists(list, me, failed);   // the Characters list doesn't wait for the tables
  const tabs = await tablesP, pics = await picsP; if (tabs && still()) { loadLists.tables = tabs; loadLists.pics = pics || {}; drawLists(list, me, failed); }
  const sh = $('#shared'); if (sh) sh.setAttribute('data-ready', '');   // the server's answer is drawn (tests wait on it)
}
// this account's own offline sheet copies (web/sw-register.js keeps sheet-cache-<record id>; never another's)
function cachedOwn(me) {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (!/^sheet-cache-/.test(k) || k === 'sheet-cache-lru') continue;
    try { const c = JSON.parse(localStorage.getItem(k)); if (c && c.id && c.owner === me) out.push(c); } catch (_) {} } } catch (_) {}
  return out;
}
// Draws the Characters list and the Campaigns cards (drawCampaigns) from list, with their controls.
// failed: the server's list didn't load, so an empty list means "not known here", not "no characters yet".
function drawLists(list, me, failed) {
  const lastId = lastSheetId();
  // one character row: ⭐, the link (portrait or initials, name, race · classes · campaign), Verify, visibility, the ⋯ menu, Continue
  const card = c => {
    const cont = c.id === lastId && !c.archived ? `<a class="btn primary small contbtn" href="${esc(sheetLink(c))}" title="{{attr:home.list.openAgain name=${esc(c.name || '{{plain:home.list.thisCharacter}}')}}}"><svg class="d20i" aria-hidden="true" viewBox="0 0 100 100"><use href="#d20"/></svg> {{home.list.continue}} <span aria-hidden="true">→</span></a>` : '';
    const d = c.data || {};
    const camp = d.campaign && d.campaign.name ? d.campaign.name : '';
    const own = c.owner === me;
    const tools = own ? `<button class="chstar${c.pinned ? ' on' : ''}" data-pin="${esc(c.id)}" aria-pressed="${!!c.pinned}" title="${c.pinned ? '{{home.list.playingNow}}' : '{{home.list.markAsPlayingNow}}'}" aria-label="${c.pinned ? '{{home.list.playingNowTapTo}}' : '{{home.list.markAsPlayingNow}}'}">${c.pinned ? '★' : '☆'}</button>` : '';
    const more = own ? `<details class="chmore"><summary aria-label="{{attr:home.list.moreFor name=${esc(c.name || '{{plain:home.list.thisCharacter}}')}}}">⋯</summary><div class="chmenu">
        ${c.archived ? '' : `<button class="btn small" data-move="${esc(c.id)}" data-d="-1">{{home.list.moveUp}}</button><button class="btn small" data-move="${esc(c.id)}" data-d="1">{{home.list.moveDown}}</button>`}
        <button class="btn small" data-arch="${esc(c.id)}">${c.archived ? '{{home.list.unarchive}}' : '{{home.list.archive}}'}</button>
        <button class="btn small danger" data-rm="${esc(c.id)}" data-ddb="${esc(String(c.ddb_id || ''))}">{{home.list.remove}}</button></div></details>` : '';
    const face = charFace(c);
    return `<div class="ch${c.archived ? ' archived' : ''}${cont ? ' chlast' : ''}"><a class="open" href="${esc(sheetLink(c))}">${face}<b>${esc(c.name || '{{plain:home.list.character}}')}${own && c.verified ? '<span class="vtick" tabindex="0" aria-label="{{attr:home.list.verified}}" data-tip="{{attr:home.list.verifiedYouProvedThis}}">✓</span>' : ''}</b>
        <span class="small muted">${esc([charWhat(d), camp, !own && c.handle ? 'by @' + c.handle : ''].filter(Boolean).join(', '))}</span></a>
      ${own ? `<div class="chctl">${c.verified ? '' : `<button class="btn small" data-claim="${esc(c.id)}">{{home.list.verify}}</button>`}
        ${visMenu(c)}</div>`
        : `<span class="small muted">${esc(VIS_OTHER[c.visibility] || '')}</span>`}${tools}${more}${cont}</div>
      <div class="claim" id="claim-${esc(c.id)}" hidden></div>`;
  };
  // your list: ⭐ playing now first, then your own order (sort), then by name; archived ones folded away below
  const order = (a, b) => (b.pinned - a.pinned) || ((a.sort || 1e6) - (b.sort || 1e6)) || String(a.name).localeCompare(String(b.name));
  const mine = list.filter(c => c.owner === me).sort(order);
  const active = mine.filter(c => !c.archived), arch = mine.filter(c => c.archived);
  // (.noch marks "no character here yet": the import box below then pulses, home.css)
  $('#mine').innerHTML = (active.length ? active.map(card).join('') : (failed && !mine.length ? '<p class="muted">' + (navigator.onLine ? '{{home.list.couldnTLoadYour}}' : '{{home.list.listOffline}}') + '</p>'
      : '<p class="muted noch">' + (arch.length ? '{{home.list.allYourCharactersAre}}' : '{{home.list.noneYetPasteA}}') + '</p>' + (mine.length ? '' : newPlayer())))
    + (arch.length ? `<details class="archlist"><summary>{{home.list.archived2 n=${arch.length}}}</summary>${arch.map(card).join('')}</details>` : '');
  bindListTools(active);
  drawCampaigns(list.filter(c => !c.archived), me, card);
  // a portrait that can't load (offline, gone from D&D Beyond) leaves the initials circle (no inline onerror: CSP)
  document.querySelectorAll('.chpic img').forEach(img => { if (img.complete && !img.naturalWidth && img.src) img.remove(); else img.addEventListener('error', () => img.remove(), { once: true }); });
  document.querySelectorAll('[data-claim]').forEach(b => b.addEventListener('click', () => startClaim(b.dataset.claim, b.dataset.box)));
  document.querySelectorAll('details.vismenu').forEach(m => m.addEventListener('click', async e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    if (b.getAttribute('aria-disabled') === 'true' || b.getAttribute('aria-pressed') === 'true') { m.open = false; return; }
    const v = b.dataset.v, was = m.querySelector('[aria-pressed="true"]');
    // a refusal says the server's reason (#806: a sheet your DM hid can't be shared again by you)
    try { await updateChar(m.dataset.vis, { visibility: v }); }
    catch (e) { if (!(e && e.shown)) msg((e && e.status === 400 && e.response && e.response.message) || '{{plain:home.list.couldnTChangeWho}}', true); m.open = false; return; }
    if (was) was.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true');
    m.querySelector('summary .vissym').textContent = VIS_ICO[v]; m.querySelector('summary .vislbl').textContent = b.querySelector('.visname').textContent;
    m.querySelector('summary').setAttribute('aria-label', '{{plain:home.list.whoCanSeeThe}}: ' + VIS[v]);
    m.open = false; m.querySelector('summary').focus(); msg('{{plain:home.list.saved who=' + VIS[v] + '}}');
  }));
}

// a ⋯ menu or a sharing menu closes when you tap anywhere outside it (or open another one), and on Escape
document.addEventListener('click', e => { document.querySelectorAll('details.chmore[open], details.vismenu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return;
  const d = document.querySelector('details.vismenu[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); } });
// Your list's tools: ⭐ playing now, move up/down, archive, remove (with a confirm that says what goes and what
// stays). Each change saves the character record and redraws the lists.
// updateChar: one character save from the home page (pin, archive, sharing, order). Over the saves-a-minute limit (a
// 429: 200 an account or 60 a network, so a table on one Wi-Fi can reach it; server/pb_hooks/_limits.pb.js and the
// rate limits migration) it says so and tries once more after that minute (#147, #87 review), and leaving the page
// meanwhile asks first (beforeunload; phones may not ask, so the wait line says to keep the page open).
// Sharing is never tried again (#781, Menno 9 Dec): a late one could land over a newer choice made since (here, in
// another tab or on another device) and widen who sees the sheet. It fails at once with its own line (.shown), the old
// choice stays, and the player picks again.
let waiting = 0;
addEventListener('beforeunload', e => { if (waiting) { e.preventDefault(); e.returnValue = ''; } });
async function updateChar(id, data) {
  try { return await pb.collection('characters').update(id, data); }
  catch (e) {
    if (!e || e.status !== 429) throw e;
    if ('visibility' in data) { msg('{{plain:home.list.manySharingNot}}', true); e.shown = true; throw e; }
    msg('{{plain:home.list.manySavesWait}}');
    waiting++;
    try { await new Promise(ok => setTimeout(ok, 60000)); }
    finally { waiting--; }
    const r = await pb.collection('characters').update(id, data);
    msg('');   // the wait line ends in "…", so it would stay up after the save landed (review of #147)
    return r;
  }
}
function bindListTools(active) {
  // update one character, then show `done` (if any) and reload the lists
  const save = async (id, data, done) => { try { await updateChar(id, data); if (done) msg(done); loadLists(); } catch (e) { msg('{{plain:home.list.couldnTSaveThat}}', true); } };
  document.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => save(b.dataset.pin, { pinned: b.getAttribute('aria-pressed') !== 'true' }));
  document.querySelectorAll('[data-arch]').forEach(b => b.onclick = () => { const c = active.find(x => x.id === b.dataset.arch);
    save(b.dataset.arch, c ? { archived: true, pinned: false } : { archived: false }, c ? '{{home.list.archivedItSUnder}}' : '{{home.list.backInYourList}}'); });
  document.querySelectorAll('[data-move]').forEach(b => b.onclick = async () => {
    // number the active list in its shown order, swap this one with its neighbour, save the changed ones
    const ids = active.map(c => c.id), i = ids.indexOf(b.dataset.move), j = i + +b.dataset.d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await Promise.all(ids.map((id, k) => (active.find(c => c.id === id).sort !== k + 1) ? updateChar(id, { sort: k + 1 }) : null)); loadLists(); }
    catch (e) { msg('{{plain:home.list.couldnTSaveThe}}', true); }
  });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    const ch = b.closest('.ch'), name = ch.querySelector('.open b').textContent, box = document.getElementById('claim-' + b.dataset.rm);
    ch.querySelector('.chmore').open = false; box.hidden = false;
    box.innerHTML = `<div class="rmbox"><p>{{home.list.removeAsk name=${esc(name)}}}</p>
      <div class="row"><button class="btn danger" data-rmgo>{{home.list.remove2}}</button><button class="btn" data-rmno>{{home.list.keep}}</button></div></div>`;
    box.querySelector('[data-rmno]').onclick = () => { box.hidden = true; };
    box.querySelector('[data-rmgo]').onclick = async () => {
      // removed: this device's offline copy of it goes too (window.sheetCache, web/sw-register.js), and the home
      // page's "Continue with …" if it pointed there
      try { await pb.collection('characters').delete(b.dataset.rm); window.sheetCache.drop(b.dataset.rm, b.dataset.ddb);
        if (lastSheetId() === b.dataset.rm) try { localStorage.removeItem('last-sheet'); } catch (_) {}
        msg('{{plain:home.list.isRemovedPasteIts name='+name + '}}'); loadLists(); }
      catch (e) { msg('{{plain:home.list.couldnTRemoveIt}}', true); }
    };
  });
}

// ── Campaigns tab (#321) ───────────────────────────────────────────────────────────────────────────────────
// Was the Party tab, which only listed sheets other players had shared: two verified players in one campaign, both
// sheets private, saw "No party yet" (Menno, 20 Nov). Now every D&D Beyond campaign your characters are in (the
// server's `campaign` field, from D&D Beyond) gets a card: your characters in it (verified: at the table; not yet:
// Verify to join, right there), who else is at its table (GET /api/tables), and the sheets shared with you. Campaigns
// you're the DM of get one too. Refresh re-reads your characters from D&D Beyond; the join box takes a campaign link,
// an invite link or a table code.
// the campaign names Refresh learned (D&D Beyond's, from the server), for campaigns without a table yet
function campNames() { try { return JSON.parse(localStorage.getItem('camp-names')) || {}; } catch (_) { return {}; } }
// a campaign's name: its table's, then what Refresh learned, then the one in one of your stored sheets, else a plain word
function campName(id, list) {
  const t = (loadLists.tables || []).find(x => x.kind === 'campaign' && x.campaign === id);
  if (t && t.name) return t.name;
  const n = campNames()[id]; if (n) return n;
  // a stored sheet keeps it as a string (the engine's compact character, engine §1); D&D Beyond's own shape, {id, name}, too
  const nm = x => { const d = x.data && x.data.campaign; return typeof d === 'string' ? d : d && String(d.id) === id ? d.name : ''; };
  const c = (list || loadLists.list || []).find(x => x.campaign === id && nm(x));
  return c ? nm(c) : '{{plain:home.camps.fallbackName}}';
}
// the heading card with Refresh, and the join card
const campHead = () => `<section class="card camphead"><div class="campheadrow">${secH('🏰', '{{home.camps.title}}')}
    <button class="btn" type="button" id="camprefresh"><span aria-hidden="true">🔄</span> {{home.camps.refresh}}</button></div>
    <p class="small muted">{{home.camps.intro}}</p></section>`;
const joinCard = () => `<section class="card campjoincard">${secH('🗝️', '{{home.camps.joinTitle}}')}
    <p class="small muted">{{home.camps.joinText}}</p>
    <form id="campjoin" class="addrow"><input name="q" placeholder="{{attr:home.camps.joinPh}}" aria-label="{{attr:home.camps.joinLabel}}" required autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go"><button class="btn primary">{{home.camps.join}}</button></form>
    <div id="campjoinmsg" class="campjoinmsg" role="status"></div></section>`;
// The cards, from the character list (yours and the shared ones; archived ones left out) and the tables. row(c) draws
// a shared sheet the way the Characters list does.
function drawCampaigns(list, me, row) {
  const box = $('#shared'); if (!box) return;
  const camps = new Map(), get = id => { if (!camps.has(id)) camps.set(id, { id, mine: [], others: [], table: null }); return camps.get(id); };
  for (const c of list) if (c.campaign) get(c.campaign)[c.owner === me ? 'mine' : 'others'].push(c);
  for (const t of loadLists.tables || []) if (t.kind === 'campaign' && t.campaign && (t.dm || camps.has(t.campaign))) get(t.campaign).table = t;
  const cards = [...camps.values()].map(k => Object.assign(k, { name: campName(k.id, list) }))
    .sort((a, b) => (!!(b.table && b.table.dm) - !!(a.table && a.table.dm)) || a.name.localeCompare(b.name));
  if (!cards.length) { box.innerHTML = '<p class="muted campempty">{{home.camps.empty}}</p>'; return; }
  const myIds = new Set(list.filter(c => c.owner === me).map(c => c.id));
  box.innerHTML = cards.map(k => {
    const t = k.table, others = t ? (t.members || []).filter(m => !myIds.has(m.character)).map(m => m.name).filter(Boolean) : [];
    const who = t && (t.character || t.dm || k.mine.some(c => c.verified))
      ? (others.length ? '{{home.camps.atTable names=' + esc(others.join(', ')) + '}}' : '{{home.camps.nobodyElse}}')
      : (k.mine.length ? '{{home.camps.notSeatedYet}}' : '');
    // your own character: highlighted, race and classes under the name (as the party's rows show them) and Open character (#527)
    const me1 = c => { const info = charWhat(c.data || {});
      const open = `<a class="btn small campopen${c.verified ? ' primary' : ''}" href="${esc(sheetLink(c))}"><span aria-hidden="true">📜</span> {{home.camps.openChar}}</a>`;
      return `<li class="campme1"><a class="open" href="${esc(sheetLink(c))}">${charFace(c)}<span class="campmet"><b>${esc(c.name || '{{plain:home.list.character}}')}</b>
        <span class="small muted campmeinfo">${esc(info)}</span></span></a>
        <div class="campmeacts">${c.verified ? '<span class="joined"><span aria-hidden="true">✓</span> {{home.camps.joined}}</span>' + open
          : open + `<button class="btn small primary" type="button" data-claim="${esc(c.id)}" data-box="cclaim-${esc(c.id)}">{{home.camps.verifyToJoin}}</button>`}</div>
        <div class="claim" id="cclaim-${esc(c.id)}" hidden></div></li>`; };
    const pic = t && (loadLists.pics || {})[t.id];   // the table's campaign picture (#536), decorative: the name is under it
    return `<section class="card campcard" data-camp="${esc(k.id)}">${pic ? `<div class="campban"><img src="${esc(pic)}" alt="" decoding="async"></div>` : ''}${secH('🏰', esc(k.name))}
      ${t && t.dm ? `<p class="small campdm">{{home.camps.youDm}}</p><div class="row campacts">${k.mine.map(c => `<a class="btn" href="${esc(sheetLink(c))}"><span aria-hidden="true">🎲</span> ${'{{home.camps.playAs name=' + esc(c.name || '{{plain:home.list.character}}') + '}}'}</a>`).join('')}<a class="btn primary" href="/dm?table=${encodeURIComponent(t.id)}"><span aria-hidden="true">🛡️</span> {{home.camps.runDm}}</a></div>` : ''}
      ${k.mine.length ? `<p class="camplbl small muted">{{home.camps.yours}}</p><ul class="campme">${k.mine.map(me1).join('')}</ul>` : ''}
      ${who ? `<p class="small campwho">${who}</p>` : ''}
      ${k.others.length ? `<p class="camplbl small muted">{{home.camps.shared}}</p><div class="list">${k.others.map(row).join('')}</div>` : ''}</section>`;
  }).join('');
}
// Refresh: each of your characters (up to 10, a quarter of the account's 40 D&D Beyond reads in 10 minutes: ⭐ and your own order first) read from D&D Beyond again, one request at a
// time (POST /api/ddb/campaign/<id>), then the lists drawn again. A character that joined a campaign since it was
// added gets it now; a verified one is seated by the server as it saves.
async function refreshCampaigns() {
  const me = pb.authStore.record && pb.authStore.record.id, btn = $('#camprefresh'); if (!me || !btn || btn.disabled) return;
  const order = (a, b) => (b.pinned - a.pinned) || ((a.sort || 1e6) - (b.sort || 1e6));
  const own = (loadLists.list || []).filter(c => c.owner === me && !c.archived).sort(order).slice(0, 10);
  btn.disabled = true; btn.setAttribute('aria-busy', 'true'); msg('{{plain:home.camps.refreshing}}');
  let changed = 0, failed = 0, slow = false; const names = campNames();
  for (const c of own) {
    try { const r = await pb.send('/api/ddb/campaign/' + encodeURIComponent(c.id), { method: 'POST', requestKey: null });
      if (r.changed) changed++; if (r.campaign && r.campaignName) names[r.campaign] = r.campaignName; }
    catch (e) { if (e && e.status === 429) { slow = true; break; } failed++; }   // D&D Beyond (or the allowance) says wait: stop, don't spend more
  }
  try { localStorage.setItem('camp-names', JSON.stringify(names)); } catch (_) {}
  await loadLists();
  btn.disabled = false; btn.removeAttribute('aria-busy');
  msg(slow ? '{{plain:home.camps.slowDown}}' : failed ? '{{plain:home.camps.someFailed n=' + failed + '}}' : changed ? '{{plain:home.camps.found n=' + changed + '}}' : '{{plain:home.camps.upToDate}}', slow || !!failed);
}
// What the join box was given: {join} a D&D Beyond invite code (dndbeyond.com/campaigns/join/<code>, or ddb.ac),
// {camp} a D&D Beyond campaign id (dndbeyond.com/campaigns/<id>), {code} a Dungeon Tracker table code, or null.
function parseJoin(v) {
  v = String(v || '').trim();
  let m = /(?:dndbeyond\.com|ddb\.ac)\/campaigns\/join\/(\d{6,25})(?!\d)/i.exec(v); if (m) return { join: m[1] };
  m = /(?:dndbeyond\.com|ddb\.ac)\/campaigns\/(\d{1,12})(?![\d/]*join)(?!\d)/i.exec(v); if (m) return { camp: m[1] };
  if (/^\d{13,25}$/.test(v)) return { join: v };   // a bare invite code
  const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^TBL/, '');
  return /^[A-Z0-9]{8}$/.test(s) ? { code: 'TBL-' + s } : null;
}
// The join box. A table code asks the server (POST /api/tables/join: which of your characters may sit there, then sits
// one down). A D&D Beyond link can't join anyone here (joining a campaign happens on D&D Beyond), so it says where your
// characters stand: at its table, Verify to join, or none in it yet (join there, then Refresh). An invite code doesn't
// name its campaign: one often starts with the campaign's id, but not after the DM made a new one (two seen in the
// wild, Nov 2026), so it only points at one of your own campaigns whose id it starts with, never at anything else.
async function joinCampaign(e) {
  e.preventDefault();
  const out = $('#campjoinmsg'), say = h => { out.innerHTML = h; }, me = pb.authStore.record.id;
  say('');   // the last answer goes at once, so a new one is never mistaken for it
  const p = parseJoin(e.target.q.value); if (!p) return say('<p class="formerr">{{home.camps.joinWhat}}</p>');
  const own = (loadLists.list || []).filter(c => c.owner === me && !c.archived);
  if (p.code) return joinTable(p.code, say);
  let camp = p.camp || '';
  if (p.join) camp = [...new Set(own.map(c => c.campaign).filter(x => x && x.length >= 5))].find(id => p.join.startsWith(id)) || '';
  const inIt = camp ? own.filter(c => c.campaign === camp) : [];
  if (!inIt.length) {
    const url = 'https://www.dndbeyond.com/campaigns/' + (p.join ? 'join/' + p.join : p.camp);   // digits only, from parseJoin
    return say(`<p>{{home.camps.joinNone}}</p><div class="row saverow"><a class="btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">{{home.camps.joinOpen}} <span aria-hidden="true">↗</span></a>`
      + `<button class="btn primary" type="button" data-camprefresh><span aria-hidden="true">🔄</span> {{home.camps.refresh}}</button></div>`);
  }
  const v = inIt.find(c => c.verified), cn = esc(campName(camp));
  say(v ? '<p>{{home.camps.joinAlready name=' + esc(v.name) + ' campaign=' + cn + '}}</p>' : '<p>{{home.camps.joinVerify name=' + esc(inIt[0].name) + ' campaign=' + cn + '}}</p>');
  const k = document.querySelector('.campcard[data-camp="' + CSS.escape(camp) + '"]');
  if (k) { k.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); k.classList.remove('camphi'); void k.offsetWidth; k.classList.add('camphi'); }
}
// A table code: which characters may sit there; one sits down right away, several get a button each
async function joinTable(code, say) {
  const fail = e => say('<p class="formerr">' + esc(netErr(e) || (e && e.status === 400 && e.response && e.response.message) || '{{plain:home.camps.joinFailed}}') + '</p>');
  let r; try { r = await pb.send('/api/tables/join', { method: 'POST', body: { code }, requestKey: null }); } catch (e) { return fail(e); }
  const tn = esc(r.table.name || '{{plain:home.camps.fallbackName}}'), pick = r.pick || [];
  const sit = async ch => { try { const j = await pb.send('/api/tables/join', { method: 'POST', body: { code, character: ch.id }, requestKey: null });
    say('<p>{{home.camps.joinSat name=' + esc(ch.name) + ' table=' + esc(j.table.name || r.table.name || '') + '}}</p>'); loadLists(); } catch (e) { fail(e); } };
  if (!pick.length) return say('<p>{{home.camps.joinNoChar table=' + tn + '}}</p>');
  if (pick.length === 1) return sit(pick[0]);
  say('<p>{{home.camps.joinPick table=' + tn + '}}</p><div class="row campjoinpick">' + pick.map((c, i) => `<button class="btn" type="button" data-joinch="${i}">${esc(c.name)}</button>`).join('') + '</div>');
  $('#campjoinmsg').querySelectorAll('[data-joinch]').forEach(b => b.onclick = () => sit(pick[+b.dataset.joinch]));
}
function bindCampaigns() {
  $('#camprefresh').onclick = refreshCampaigns;
  $('#campjoin').addEventListener('submit', joinCampaign);
  $('#campjoinmsg').addEventListener('click', e => { if (e.target.closest('[data-camprefresh]')) refreshCampaigns(); });
}

// ── Verify and add ─────────────────────────────────────────────────────────────────────────────────────────
// Optional: prove this account can edit the D&D Beyond sheet. Unlocks party sharing and the party log.
// Gets a code (POST /api/claim/<id>), says where to paste it, and Check asks the server to read the sheet.
// box: the id of the box to show it in (a campaign card has its own, #321), else the row's claim-<id>.
async function startClaim(id, boxId) {
  const box = document.getElementById(boxId || 'claim-' + id); if (!box) return; box.hidden = false; box.innerHTML = '<p class="small muted">{{home.list.gettingACode}}</p>';
  try {
    const { code } = await pb.send('/api/claim/' + id, { method: 'POST' });
    box.innerHTML = `<p>{{home.list.verifyItSYour}}</p>
      <ol class="small"><li>{{home.list.onDndBeyondOpen}} <code class="code">${esc(code)}</code> {{home.list.anywhereSave}}</li>
      <li>{{home.list.comeBackAndTap}}</li></ol>
      <p class="small muted">{{home.list.thisOnlyProvesYou}}</p>
      <div class="row btnrow"><button class="btn" data-cancel>{{home.list.notNow}}</button><button class="btn primary" data-check>{{home.list.check}}</button></div>`;
    box.querySelector('[data-cancel]').onclick = () => { box.hidden = true; };
    box.querySelector('[data-check]').onclick = async () => {
      msg('{{plain:home.list.readingDndBeyond}}');
      try { const r = await pb.send('/api/claim/' + id + '/check', { method: 'POST' });
        // auto Party (#322): a private sheet in a campaign is now shared with it; Undo puts it back, right here
        if (r.verified && r.was && r.visibility !== r.was) {
          box.innerHTML = '<p role="status">{{home.list.verifiedShared}}</p><div class="row btnrow"><button class="btn" data-undo>{{home.list.undo}}</button><button class="btn primary" data-ok>{{home.list.close}}</button></div>';
          box.querySelector('[data-ok]').onclick = () => { box.hidden = true; loadLists(); };
          box.querySelector('[data-undo]').onclick = async () => {
            try { await updateChar(id, { visibility: r.was }); msg('{{plain:home.list.undone}}'); } catch (e) { if (!(e && e.shown)) msg('{{plain:home.list.couldnTChangeWho}}', true); }
            box.hidden = true; loadLists(); };
          return;   // the lists are drawn again on Close or Undo (a redraw now would take this box away)
        }
        if (r.verified) { msg('{{plain:home.list.verifiedYouCanNow}}'); loadLists(); }
        else msg('{{plain:home.list.theCodeIsnT}}', true); }
      catch (e) { msg(netErr(e) || (e && e.message) || '{{plain:home.list.couldnTCheckDnd}}', true); }
    };
  } catch (e) { box.innerHTML = '<p class="small muted">' + esc(netErr(e) || '{{plain:home.list.couldnTGetA}}') + '</p>'; }
}

// Add a character by D&D Beyond link (the server checks it is public and fills name and campaign). Submit handler
// for both the onboarding form and the Characters tab.
function addCharacter(e) {
  e.preventDefault();
  const id = ddbId(e.target.url.value);
  if (!id) return addErr('{{plain:home.onboarding.thatDoesnTLook}}');
  return addById(id, !!document.querySelector('form.onb'));
}
// A short "reading your character" overlay while the import runs (a spinning d20; still with reduce-motion), then
// a brief ✓ with the name, under a second in all. state: 'on' | 'done' (resolves after 450 ms) | 'off'.
function importFx(state, name) {
  let el = $('#importfx');
  if (state === 'off') { if (el) el.remove(); return Promise.resolve(); }
  if (!el) { el = document.createElement('div'); el.id = 'importfx'; el.className = 'importfx'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = state === 'done'
    ? '<div class="ifbox done"><span class="ifok" aria-hidden="true">✓</span><p>{{home.onboarding.importedIsIn name=' + esc(name || '{{plain:home.onboarding.yourCharacter}}') + '}}</p></div>'
    : '<div class="ifbox"><svg class="ifd20" viewBox="0 0 100 100" aria-hidden="true"><use href="#d20"/></svg><p>{{home.onboarding.readingYourCharacterFrom}}</p></div>';
  return new Promise(r => setTimeout(r, state === 'done' ? 450 : 0));
}
// Adds the character, then opens it. first = during onboarding: go on to the username step (if the name is still
// player-xxxxx). Already in your list: back home with a note. Other errors: the server's D&D Beyond message, or a hint.
async function addById(id, first) {
  msg(''); addErr(''); importFx('on');
  try {
    // a busy server (429: lots of players syncing at once) is tried again on its own, saying so in the import box;
    // the limit on new characters (also a 429, server/pb_hooks/ddb.pb.js) isn't: waiting seconds won't lift it (#180)
    const c = await window.busyRetry(() => pb.collection('characters').create({ ddb_id: id, owner: pb.authStore.record.id, visibility: 'private', data: {} }),
      s => { const p = document.querySelector('#importfx .ifbox p'); if (p) p.textContent = '{{plain:home.onboarding.lotsOfPlayersAre s=' + s + '}}'; },
      newCharLimit);
    await importFx('done', c.name); importFx('off');
    if (first && isAuto(pb.authStore.record.username)) return renderUsernameStep(c);
    location.href = sheetLink(c);
  } catch (err) {
    importFx('off');
    const t = (err && err.response && (err.response.message || JSON.stringify(err.response.data || ''))) || '';
    // already in your list: PocketBase says "Failed to create record." with the unique error on data.ddb_id (#68:
    // the message alone never matched, so a second add said "is the character public?")
    if ((err && err.response && err.response.data && err.response.data.ddb_id) || /ddb_id|unique/i.test(t)) { msg('{{plain:home.onboarding.thatCharacterIsAlready}}'); return renderHome(); }
    if (!document.querySelector('#add')) renderOnboarding();
    // our server unreachable or failing: say that, not "is the character public?" (#68); the new-character limit: its
    // own message, right away (#180)
    // the server's own reasons that don't name D&D Beyond (the 50-character cap, an answer over 3 MB) are shown as they
    // are: "is the character public?" sent a player with 50 characters to check a setting that was fine (#215)
    addErr(netErr(err) || srvErr(err) || (newCharLimit(err) ? '{{plain:server.ddb.tooManyNewCharacters}}' : '')
      || (t.includes('D&D Beyond') || ADD_OWN_ERRS.includes(t) ? t : '{{plain:home.onboarding.couldnTAddIt}}'));
  }
}
// The server's reasons for refusing a new character that don't mention D&D Beyond (server/pb_hooks/ddb.pb.js, ddb_utils.js ddbGet).
const ADD_OWN_ERRS = ['{{plain:server.ddb.youHave50Characters}}', '{{plain:server.ddb.thatCharacterIsToo}}'];
// The server's 10-minute limit on adding new characters (server/pb_hooks/ddb.pb.js): a 429 with this message.
function newCharLimit(e) { return !!e && e.status === 429 && ((e.response && e.response.message) || '') === '{{plain:server.ddb.tooManyNewCharacters}}'; }
// A problem adding a character, shown right under the box you pasted the link in (not as a pop-up at the bottom, where
// it's easy to miss and gone after a few seconds); '' clears it. Without the box on screen it falls back to msg().
function addErr(t) {
  const f = $('#add'), old = $('#adderr'); if (old && !t) return old.remove(); if (!t) return;
  if (!f) return msg(t, true);
  const e = old || Object.assign(document.createElement('p'), { id: 'adderr', className: 'formerr' }); e.setAttribute('role', 'alert'); e.textContent = t;
  const b = f.classList.contains('onb') && f.querySelector('button.btn.primary'); if (b) b.after(e); else f.after(e);
  e.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ── Logo ─────────────────────────────────────────────────────────────────────────────────────────────────
// The logo always goes to the front page. From the sign-in card (same page, only the #signin part differs) the
// browser wouldn't redraw anything by itself, so the click shows the front page directly.
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('.top .brand'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  if (location.pathname !== '/') return;   // other pages: a normal link to /
  e.preventDefault(); history.pushState(null, '', pb.authStore.isValid ? '/#front' : '/'); msg(''); showLanding(); window.scrollTo(0, 0);
});

// ── Start ─────────────────────────────────────────────────────────────────────────────────────────────────
// #signin in the address (a link, or Back/Forward): the sign-in card, if signed out; #front shows the front page.
window.addEventListener('hashchange', () => {
  if (location.hash === '#signin' && !pb.authStore.isValid) renderLogin('signin');
  if (location.hash === '#front') { showLanding(); window.scrollTo(0, 0); }   // signed in or out (the logo links here)
  // Back from /#front (the logo) to /: signed in, the home page again (QA 26 Nov, #13: the front page stayed, under /)
  if (!location.hash && pb.authStore.isValid && !$('#landing').hidden) signedIn();
});

// First paint: refresh a saved login and go home (or to ?next=); signed out, the sign-in card for #signin or ?next=,
// else the front page.
(async () => {
  // a saved login this browser knows has expired, while online: the app's own sign-out, with its wipe (#47). Offline
  // it stays: the sheet page keeps going on it with this device's copy (web/sheet-boot.js).
  if (!pb.authStore.isValid && pb.authStore.token && navigator.onLine) window.forcedOut(pb);
  // signed in (offline too: keep the saved login; the list comes from this device's last copy)
  if (pb.authStore.isValid) {
    // Going somewhere (?next=) or to the front page: wait for the login check first. Otherwise draw the home page
    // straight away from the saved login and list, and check the login in the background: on a weak signal the page
    // used to wait for each request in turn (half a minute on one bar). A login the server refuses then signs out.
    const goes = location.hash === '#front' || new URLSearchParams(location.search).get('next');
    // The login check, by hand rather than authRefresh(): authRefresh saves its answer whenever it arrives, so a sign-out
    // (and perhaps another account's sign-in) while it was on its way got the old account signed back in (#388). The
    // answer is kept only while the saved login is still the one it checked.
    // Its refusal, too, only counts for that login: a late 401 after a switch doesn't sign the new account out (#405
    // item 5; e.switched, window.loginCheck in sw-register.js).
    const check = window.loginCheck(pb);
    if (!goes) {
      check.catch(e => { if (window.loginGone(e)) { window.forcedOut(pb); renderLogin('signin'); } });   // offline, busy or restarting: keep it
      return signedIn();
    }
    try { await check; if (location.hash === '#front') return showLanding(); return signedIn(); }
    catch (e) { if (!window.loginGone(e)) return renderHome(); window.forcedOut(pb); }   // offline, busy or restarting: keep the login (sw-register.js)
  }
  if (location.hash === '#signin' || new URLSearchParams(location.search).get('next')) return renderLogin('signin');
  showLanding();
})();
