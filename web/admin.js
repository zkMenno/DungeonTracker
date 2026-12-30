// Site admin page (/admin, built from src/admin.html), for staff accounts only: admins and moderators, which are
// their own accounts, separate from players (server/pb_hooks/admin.pb.js explains the two-step sign-in). This page
// never uses the player's login: it talks to the server with fetch() and its own staff token, kept in sessionStorage
// (this browser tab only, 2 hours at most).
// Screens: set your password (from an invite link, #invite=…) → sign in (email + password) → second step (the
// authenticator app's code or a recovery code; an emailed code only before the app is set up) → set the app up (first time: QR code, then ten recovery
// codes shown once) → the panel: Players (find a player, help one who can't get in), numbers, the feedback workbench (statuses, staff notes, screenshots; #188), the 📖 Guide (map mode for staff, #309),
// and for admins also Staff (add helpers, roles), the admin log, recording links, tool links and 🎨 Art (the art library, #279). Moderators see
// Players (without the admin-only actions), the numbers, the inbox and the Guide; the server checks every action again.
// Both roles get ✉️ Emails: which events email them (#160, loadNotify).
// No inline scripts or handlers (CSP): everything is bound here. Styles: web/admin.css. QR codes: web/qrcode.js.
(() => {
  const KEY = 'dt-staff';
  // ── Small helpers ──────────────────────────────────────────────────────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // the staff session {token, record, until}, or null when missing or past its time (tokens last 2 hours)
  const saved = () => { try { const t = JSON.parse(sessionStorage.getItem(KEY)); return t && t.until > Date.now() ? t : null; } catch (_) { return null; } };
  const keep = t => { try { t ? sessionStorage.setItem(KEY, JSON.stringify(t)) : sessionStorage.removeItem(KEY); } catch (_) {} };
  // 128404 → "128 404" (a no-break space between thousands, the European way; break-ui 19 Dec: big counts were hard to read)
  const grp = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  // "23 Oct, 14:05"
  const when = iso => { const d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

  // The try-out characters, with what each shows off best (for the front-page videos)
  const TRIALS = [
    { c: 'brute', name: 'Torgan Ironvow', what: '{{admin.panel.goliathBarbarianPaladinRage}}' },
    { c: 'mage', name: 'Vexa Emberscale', what: '{{admin.panel.warlockSpellsSlotsEldritch}}' }];

  function mount(el){
    let ADMIN = false;
    // A request to the server with the staff token (never the player's login). Answers the parsed JSON; throws
    // {status, message}. A 401 (session over) goes back to the sign-in screen.
    const api = async (path, opt) => {
      opt = opt || {}; const t = saved(), h = { 'content-type': 'application/json' };
      if (t && !opt.noAuth) h.Authorization = t.token;
      let r; try { r = await fetch(path, { method: opt.method || 'GET', headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined, credentials: 'omit' }); }
      catch (_) { throw { status: 0, message: '{{plain:admin.panel.couldnTReach}}' }; }
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        if (r.status === 401 && t && !opt.noAuth && path !== '/api/admin/logout') { keep(null); paintLogin('{{plain:admin.signin.signedOut}}'); }
        throw { status: r.status, message: (d && d.message) || '{{plain:admin.players.thatDidnTWork}}' };
      }
      return d;
    };
    const card = (emo, title, body, cls) => '<section class="card' + (cls ? ' ' + cls : '') + '"><h2 class="sech"><span class="emo" aria-hidden="true">' + emo + '</span>' + title + '</h2>' + body + '</section>';
    const errP = '<p class="small admerr" role="alert"></p>';
    const fail = (box, e) => { const p = box.querySelector('.admerr'); if (p) p.textContent = (e && e.message) || '{{plain:admin.players.thatDidnTWork}}'; };
    const busy = (f, on) => f.querySelectorAll('button').forEach(b => { b.disabled = on; });

    // ── Set your password (invite link) ──────────────────────────────────────────────────────────────────────
    function paintInvite(id, token){
      el.innerHTML = card('🗝️', '{{admin.signin.welcome}}', '<p>{{admin.signin.pickAPassword}}</p><form class="admform" id="adminv">'
        + '<label>{{admin.signin.newPassword}} <input type="password" name="pw" minlength="12" maxlength="71" autocomplete="new-password" required></label>'
        + '<label>{{admin.signin.repeatPassword}} <input type="password" name="pw2" minlength="12" maxlength="71" autocomplete="new-password" required></label>'
        + '<div class="row"><button class="btn primary">{{admin.signin.savePassword}} <span class="okmk" aria-hidden="true">✓</span></button></div></form>' + errP);
      const f = el.querySelector('#adminv');
      f.onsubmit = async ev => { ev.preventDefault();
        if (f.pw.value !== f.pw2.value) return fail(el, { message: '{{plain:admin.signin.notTheSame}}' });
        busy(f, true);
        try { const r = await api('/api/admin/invite', { method: 'POST', body: { id, token, password: f.pw.value }, noAuth: true });
          history.replaceState(null, '', location.pathname); paintLogin('', '{{plain:admin.signin.passwordSaved}}', r.email); }
        catch (e) { busy(f, false); fail(el, e); } };
    }

    // ── Sign in: email and password ─────────────────────────────────────────────────────────────────────────
    function paintLogin(err, note, email){
      el.innerHTML = card('🛡️', '{{admin.signin.staffSignIn}}', '<p class="small muted">{{admin.signin.notYourPlayerLogin}}</p>'
        + (note ? '<p class="admok" role="status">' + esc(note) + '</p>' : '')
        + '<form class="admform" id="admlogin"><label>{{admin.signin.email}} <input type="email" name="email" maxlength="200" autocomplete="username" required value="' + esc(email || '') + '"></label>'
        + '<label>{{admin.signin.password}} <input type="password" name="pw" maxlength="200" autocomplete="current-password" required></label>'
        + '<div class="row"><button class="btn primary">{{admin.signin.next}} <span aria-hidden="true">→</span></button></div></form>' + errP);
      if (err) fail(el, { message: err });
      const f = el.querySelector('#admlogin'); (email ? f.pw : f.email).focus();
      f.onsubmit = async ev => { ev.preventDefault(); busy(f, true);
        try { const r = await api('/api/admin/login', { method: 'POST', body: { email: f.email.value, password: f.pw.value }, noAuth: true }); paintStep2(r); }
        catch (e) { busy(f, false); fail(el, e); } };
    }

    // ── Sign in: the second step ─────────────────────────────────────────────────────────────────────────────
    let codeTick = null;   // the emailed code's countdown (paintStep2)
    // t: {ticket, app}. way: "app" (default when set up), "email" or "recovery".
    function paintStep2(t, way, sent, left){
      way = way || (t.app ? 'app' : 'email');
      clearInterval(codeTick);
      // the code box and Sign in on one row, like the players' sign-in (web/index.js); a recovery code is letters too
      const input = way === 'recovery' ? '<input name="code" class="codein" maxlength="9" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="abcd-efgh" required aria-label="{{attr:admin.signin.recoveryCode}}">'
        : '<input name="code" class="codein" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="123456" required aria-label="{{attr:admin.signin.code}}">';
      const row = '<div class="authrow">' + input + '<button class="btn primary">{{admin.signin.signIn}}</button></div>';
      const body = way === 'email' && !sent
        ? '<p>{{admin.signin.emailCodeFirst}}</p><div class="row"><button class="btn primary" type="button" id="admsend">{{admin.signin.emailMeACode}}</button></div>'
        : way === 'email'
          ? '<form class="admform admcode codebox" id="admstep"><p>{{admin.signin.codeSentTo email=' + esc(sent) + '}} <span id="admlife">{{admin.signin.itWorksFor}} <b class="num" id="admleft"></b>.</span></p>' + row
            + '<div class="row authsub"><button class="btn" type="button" id="admresend" disabled>{{admin.signin.sendNew}}</button></div></form>'
          : '<form class="admform admcode codebox" id="admstep"><label class="authlbl" for="admcodein">' + (way === 'app' ? '{{admin.signin.codeFromApp}}' : '{{admin.signin.recoveryCode}}') + '</label>' + row.replace('<input ', '<input id="admcodein" ') + '</form>';
      el.innerHTML = card('🔐', '{{admin.signin.secondStep}}', body
        + errP + (t.app ? '<div class="row admalt">' + (way !== 'app' ? '<button class="btn small" type="button" data-way="app">{{admin.signin.useTheApp}}</button>' : '')
          + (way !== 'recovery' ? '<button class="btn small" type="button" data-way="recovery">{{admin.signin.useARecoveryCode}}</button>' : '') + '</div>'
          : '<p class="small muted">{{admin.signin.noAppYet}}</p>'));
      el.querySelectorAll('[data-way]').forEach(b => b.onclick = () => paintStep2(t, b.dataset.way));
      const send = async b => { b.disabled = true;
        try { const r = await api('/api/admin/login/email', { method: 'POST', body: { ticket: t.ticket }, noAuth: true }); paintStep2(t, 'email', r.sent, r.left); }
        catch (e) { b.disabled = false; fail(el, e); if (e.status === 400 && /again/i.test(e.message)) setTimeout(() => paintLogin(e.message), 1500); } };
      const s = el.querySelector('#admsend'); if (s) s.onclick = () => send(s);
      // the countdowns, as on the players' sign-in: how long the code still works, and "Send a new code" held back
      // for its first minute (the server allows one a minute)
      const re = el.querySelector('#admresend');
      if (re) { re.onclick = () => send(re);
        const at = Date.now(), life = typeof left === 'number' ? left : 600, mmss = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
        const tick = () => { const lt = el.querySelector('#admleft'), lf = el.querySelector('#admlife'); if (!lt || !re.isConnected) return clearInterval(codeTick);
          const gone = Math.floor((Date.now() - at) / 1000), l = Math.max(0, life - gone), w = Math.max(0, 60 - gone);
          if (l > 0) lt.textContent = mmss(l); else lf.textContent = '{{plain:admin.signin.codeRanOut}}';
          re.disabled = w > 0; re.textContent = w > 0 ? '{{plain:admin.signin.sendNewIn time=' + mmss(w) + '}}' : '{{plain:admin.signin.sendNew}}'; };
        tick(); codeTick = setInterval(tick, 1000); }
      const f = el.querySelector('#admstep');
      if (f) { f.code.focus(); f.onsubmit = async ev => { ev.preventDefault(); busy(f, true);
        try { const r = await api('/api/admin/login/verify', { method: 'POST', body: { ticket: t.ticket, method: way, code: f.code.value }, noAuth: true });
          clearInterval(codeTick); keep({ token: r.token, record: r.record, until: Date.now() + 115 * 60000 }); paint(); }
        catch (e) { busy(f, false); f.code.value = ''; fail(el, e); if (/sign in again/i.test(e.message)) setTimeout(() => paintLogin(e.message), 1500); } }; }
    }

    // ── First time: set up the authenticator app ─────────────────────────────────────────────────────────────
    async function paintSetup(){
      let n; try { n = await api('/api/admin/totp/new'); } catch (e) { el.innerHTML = card('📱', '{{admin.signin.setUpTheApp}}', errP); fail(el, e); return; }
      let qr = ''; try { const q = window.qrcode(0, 'M'); q.addData(n.uri); q.make(); qr = q.createSvgTag({ cellSize: 5, margin: 3, scalable: true }); } catch (_) {}
      el.innerHTML = card('📱', '{{admin.signin.setUpTheApp}}', '<p>{{admin.signin.setUpWhy}}</p><ol class="admsteps"><li>{{admin.signin.setUp1}}</li><li>{{admin.signin.setUp2}}</li><li>{{admin.signin.setUp3}}</li></ol>'
        + '<div class="admqr">' + qr + '</div><p class="small">{{admin.signin.orTypeThisKey}} <code class="admkey">' + esc(n.secret.replace(/(.{4})/g, '$1 ').trim()) + '</code></p>'
        + '<p class="small"><a href="' + esc(n.uri) + '">{{admin.signin.openInTheApp}}</a></p>'
        + '<form class="admform admcode" id="admtotp"><label>{{admin.signin.codeFromApp}} <input name="code" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required></label>'
        + '<div class="row"><button class="btn primary">{{admin.signin.turnOn}}</button></div></form>' + errP);
      const f = el.querySelector('#admtotp');
      f.onsubmit = async ev => { ev.preventDefault(); busy(f, true);
        try { const r = await api('/api/admin/totp/enable', { method: 'POST', body: { code: f.code.value } });
          const t = saved(); if (t) { t.record.setup = false; t.record.recoveryLeft = r.codes.length; if (r.token) { t.token = r.token; t.until = Date.now() + 115 * 60000; } keep(t); } paintCodes(r.codes); }   // a new token: turning the app on ends every other session (#388)
        catch (e) { busy(f, false); fail(el, e); } };
    }
    // the ten recovery codes, once
    function paintCodes(codes){
      el.innerHTML = card('🧾', '{{admin.signin.recoveryCodes}}', '<p>{{admin.signin.recoveryWhy}}</p><ul class="admcodes">' + codes.map(c => '<li><code>' + esc(c) + '</code></li>').join('') + '</ul>'
        + '<div class="row"><button class="btn" type="button" id="admcopy">{{admin.signin.copyThem}}</button><button class="btn primary" type="button" id="admsaved">{{admin.signin.iSavedThem}}</button></div>');
      el.querySelector('#admcopy').onclick = ev => { try { navigator.clipboard.writeText(codes.join('\n')); ev.target.textContent = '{{plain:admin.signin.copied}}'; } catch (_) {} };
      el.querySelector('#admsaved').onclick = () => paint();
    }

    // ── Signed in: the cards ─────────────────────────────────────────────────────────────────────────────────
    async function paintOpen(){
      const t = saved(), me = t.record; ADMIN = me.role === 'admin';
      el.innerHTML = '<section class="card admhead"><div class="cardhead"><h2 class="sech"><span class="emo" aria-hidden="true">🔓</span>' + esc(me.name || me.email) + ' <span class="chip">' + ROLE[me.role] + '</span></h2>'
        + '<button class="btn small" id="admout" type="button">{{admin.signin.signOut}}</button></div>'
        + '<p class="small muted">{{admin.signin.sessionNote}} ' + (me.recoveryLeft === 1 ? '{{admin.signin.oneCodeLeft}}' : '{{admin.signin.codesLeft n=' + (me.recoveryLeft || 0) + '}}')
        + ' <button class="btn small" type="button" id="admnewrec" aria-expanded="false">{{admin.signin.newCodes}}</button></p><div id="admrecbox" hidden></div></section>'
        // the rest in tabs, like the players' home page (.hometabs / .htab in web/home.css): Overview first
        + '<nav class="hometabs admtabs" role="tablist" aria-label="{{attr:admin.panel.sections}}">' + TABS().map(([k, e, t]) => '<button type="button" role="tab" data-admtab="' + k + '"><span aria-hidden="true">' + e + '</span> ' + t + '</button>').join('') + '</nav>'
        + '<div class="htab" data-tab="overview"><section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">📊</span>{{admin.panel.numbers}}</h2><div id="admnums" class="admnums"><p class="muted">{{admin.panel.loading}}</p></div></section>'
        + '<div class="admcharts" id="admcharts"></div></div>'
        + '<div class="htab" data-tab="feedback"><section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🐞</span>{{admin.panel.feedback}}</h2>' + fbBar() + '<div id="admfb"><p class="muted">{{admin.panel.loading}}</p></div></section></div>'
        + '<div class="htab" data-tab="players">' + playersCard() + copiesCard() + '</div>'
        + '<div class="htab" data-tab="guide">' + guideCard() + '</div><div class="htab" data-tab="previews">' + (window.DTPreviews ? window.DTPreviews.html() : '') + '</div>'
        + '<div class="htab" data-tab="emails">' + notifyCard() + '</div>'
        + (ADMIN ? '<div class="htab" data-tab="staff">' + staffCard() + logCard() + '</div><div class="htab" data-tab="tools">' + linksCard() + recordCard() + '</div><div class="htab" data-tab="art">' + artCard() + '</div>' : '');
      bindTabs(); bindPlayers(); bindFeedback(); loadFeedback(); if (ADMIN) { bindStaff(); bindLog(); }
      el.querySelector('#admout').onclick = async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch (_) {} keep(null); paintLogin('', '{{plain:admin.signin.signedOutNow}}'); };
      // new recovery codes: needs a code from the app
      const nb = el.querySelector('#admnewrec'), rb = el.querySelector('#admrecbox');
      nb.onclick = () => { const open = rb.hidden; rb.hidden = !open; nb.setAttribute('aria-expanded', String(open)); if (!open) return;
        rb.innerHTML = '<form class="admform admcode" id="admrecf"><label>{{admin.signin.newCodesWhy}} <input name="code" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required></label>'
          + '<div class="row"><button class="btn primary">{{admin.signin.makeNewCodes}}</button></div></form>' + errP;
        const f = rb.querySelector('form'); f.code.focus();
        f.onsubmit = async ev => { ev.preventDefault(); busy(f, true);
          try { const r = await api('/api/admin/recovery/new', { method: 'POST', body: { code: f.code.value } }); const s2 = saved(); if (s2) { s2.record.recoveryLeft = r.codes.length; keep(s2); } paintCodes(r.codes); }
          catch (e) { busy(f, false); fail(rb, e); } }; };
      // the code emails today: the server sends "1 / 100000"; shown as "1 of 100 000" (#108, sweep #67 item 21)
      const mailOf = v => { const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(v == null ? '' : v)); return m ? '{{admin.panel.ofBudget sent='+grp(m[1])+' budget='+grp(m[2])+'}}' : (v == null ? v : esc(v)); };
      let o; try { o = await api('/api/admin/overview'); } catch (e) { const b = el.querySelector('#admnums'); if (b) b.innerHTML = '<p>{{admin.panel.couldnTLoad error=' + esc(e && e.message) + '}}</p>'; return; }
      const c = o.counts || {}, N = [['{{admin.panel.accounts}}', c.users], ['{{admin.panel.verifiedEmails}}', c.verified], ['{{admin.panel.newThisWeek}}', c.newUsers7d], ['{{admin.panel.tablesPlayed}}', c.tablesPlayed7d], ['{{admin.panel.characters}}', c.characters],
        ['{{admin.panel.sharedWithParty}}', c.sharedParty], ['{{admin.panel.sharedWithAll}}', c.sharedAll], ['{{admin.panel.notes}}', c.notes], ['{{admin.panel.feedback}}', c.feedback], ['{{admin.panel.emailsToday}}', mailOf(c.mailToday)]];
      el.querySelector('#admnums').innerHTML = N.map(([k, v]) => '<div class="admnum"><b class="num">' + (v == null ? '–' : typeof v === 'number' ? grp(v) : v) + '</b><span>' + k + '</span></div>').join('');
      paintCharts(o.charts);
    }
    // ── Tabs ──────────────────────────────────────────────────────────────────────────────────────────────────
    // Overview (numbers, charts), Players, Feedback, Guide, and for admins Staff (staff, log) · Tools (links, recording). The chosen
    // one is kept for this browser tab (sessionStorage, like the sign-in). A proper tab widget, as on the home page:
    // each tab names its panel, only the chosen one is in the Tab order, ← → Home End move between them.
    const TABS = () => [['overview', '📊', '{{admin.panel.overview}}'], ['players', '👥', '{{admin.players.players}}'], ['feedback', '🐞', '{{admin.panel.feedback}}'], ['guide', '📖', '{{admin.guide.tab}}'], ['previews', '🔗', '{{admin.previews.tab}}'], ['emails', '✉️', '{{admin.notify.tab}}']]
      .concat(ADMIN ? [['staff', '🛡️', '{{admin.staff.staff}}'], ['tools', '🧰', '{{admin.panel.tools}}'], ['art', '🎨', '{{admin.art.tab}}']] : []);
    function bindTabs(){
      const show = k => { el.querySelectorAll('.htab').forEach(t => { t.hidden = t.dataset.tab !== k; t.id = 'atab-' + t.dataset.tab; t.setAttribute('role', 'tabpanel'); t.setAttribute('aria-labelledby', 'abtn-' + t.dataset.tab); });
        el.querySelectorAll('[data-admtab]').forEach(b => { const on = b.dataset.admtab === k; b.id = 'abtn-' + b.dataset.admtab; b.setAttribute('aria-controls', 'atab-' + b.dataset.admtab); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
        // on phones the tabs are one row that scrolls sideways (web/admin.css, #991): the open tab slides fully into
        // view, after a tap and when a reload reopens the last tab; only the row scrolls, never the page
        const row = el.querySelector('.admtabs'), sel = row && row.querySelector('[data-admtab="' + k + '"]');
        if (sel && row.scrollWidth > row.clientWidth) { const n = row.getBoundingClientRect(), r = sel.getBoundingClientRect();
          if (r.left < n.left) row.scrollLeft -= n.left - r.left + 8; else if (r.right > n.right) row.scrollLeft += r.right - n.right + 8; }
        try { sessionStorage.setItem('dt-admin-tab', k); } catch (_) {}
        if (k === 'art' && ADMIN && !ART.mons) loadArt();   // the art library loads when its tab is first opened (210 KB of prompts)
        if (k === 'feedback') foldNotes();
        if (k === 'emails' && !el.querySelector('#admnotify .admnr')) loadNotify();   // ✉️ Emails: loaded when first opened
        if (k === 'previews' && window.DTPreviews && !el.querySelector('.admprevgrid')) window.DTPreviews.load({ api, token: () => (saved() || {}).token, esc, root: el }); };   // 🔗 Link previews (web/admin-previews.js, #546)
      el.querySelectorAll('[data-admtab]').forEach(b => b.onclick = () => show(b.dataset.admtab));
      el.querySelector('.admtabs').addEventListener('keydown', e => {
        const l = [...el.querySelectorAll('[data-admtab]')], i = l.indexOf(document.activeElement); if (i < 0) return;
        const j = e.key === 'ArrowRight' ? (i + 1) % l.length : e.key === 'ArrowLeft' ? (i - 1 + l.length) % l.length : e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : -1;
        if (j < 0) return; e.preventDefault(); show(l[j].dataset.admtab); l[j].focus(); });
      let last = 'overview'; try { last = sessionStorage.getItem('dt-admin-tab') || 'overview'; } catch (_) {}
      show(TABS().some(t => t[0] === last) ? last : 'overview');
    }
    // ── Overview charts ───────────────────────────────────────────────────────────────────────────────────────
    // From GET /api/admin/overview charts: new players and new characters per day (30 days, a column each, one hue:
    // the theme's chart brass, --admchart), and how players sign in / how characters are shared (horizontal bars with
    // their numbers written at the end). Each chart has a table for screen readers; columns show their day and count
    // on hover or tap. Drawn as plain SVG/HTML: no chart library (the CSP allows no outside script libraries).
    function paintCharts(c){
      const box = el.querySelector('#admcharts'); if (!box || !c) return;
      const d0 = new Date(c.from + 'T00:00:00Z'), dayAt = i => new Date(d0.getTime() + i * 864e5);
      const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const sum = a => a.reduce((t, n) => t + n, 0);
      // the grid's middle line on a clean number, 1, 2, 2.5 or 5 times a power of ten (198 → 200, 2 105 → 2 500; dataviz pass, 19 Dec)
      const niceStep = v => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v)))); return Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= v && Number.isInteger(x))); };
      // a 30-day column chart: 4 px rounded tops on a zero baseline, 2 px gaps, a recessive grid at 0 and the top
      const columns = (key, title, tip, vals) => {
        const W = 600, H = 170, B = 22, T = 8, max = Math.max(1, ...vals), top = 2 * niceStep(max / 2), L = 14 + 10 * grp(top).length, step = (W - L) / vals.length, bw = Math.max(2, step - 2);
        const y = v => T + (H - T - B) * (1 - v / top), base = y(0);
        const bars = vals.map((v, i) => { const x = L + i * step + 1, h = base - y(v), r = Math.min(4, h, bw / 2);
          return (v ? '<path class="admbar" d="M' + x + ' ' + base + 'V' + (base - h + r) + 'q0 -' + r + ' ' + r + ' -' + r + 'H' + (x + bw - r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + base + 'Z"/>' : '')
            + '<rect class="admhit" x="' + (L + i * step) + '" y="' + T + '" width="' + step + '" height="' + (H - T - B) + '" data-tip="' + esc(tip(short(dayAt(i)), v)) + '"/>'; }).join('');
        const grid = [0, top / 2, top].map(v => '<line class="admgrid" x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="admax" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + grp(v) + '</text>').join('');
        const ticks = [0, 14, vals.length - 1].map(i => '<text class="admax" x="' + (L + i * step + step / 2) + '" y="' + (H - 6) + '" text-anchor="' + (i ? i === vals.length - 1 ? 'end' : 'middle' : 'start') + '">' + short(dayAt(i)) + '</text>').join('');
        return '<section class="card admchart" data-chart="' + key + '"><h2 class="sech">' + title + '</h2>'
          + '<p class="small muted admtotal">{{plain:admin.panel.chartTotal n=' + grp(sum(vals)) + '}}</p>'
          + '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title) + '">' + grid + bars + ticks + '</svg><div class="admtip" hidden></div>'
          + '<table class="sr-only"><caption>' + title + '</caption><tbody>' + vals.map((v, i) => '<tr><th scope="row">' + short(dayAt(i)) + '</th><td>' + v + '</td></tr>').join('') + '</tbody></table></section>';
      };
      // horizontal bars, each with its label on the left and its number at the end
      const hbars = (key, title, rows) => { const max = Math.max(1, ...rows.map(r => r[1])), wide = Math.max(...rows.map(r => grp(r[1]).length));
        return '<section class="card admchart" data-chart="' + key + '"><h2 class="sech">' + title + '</h2><div class="admhbars" style="--numw:' + wide + 'ch">' + rows.map(([t, v]) =>
          '<div class="admhrow"><span class="admhl">' + t + '</span><span class="admhtrack"><span class="admhbar" style="width:' + (v ? Math.max(1.5, v / max * 100) : 0) + '%"></span></span><b class="num">' + grp(v) + '</b></div>').join('')
          + '</div></section>'; };
      box.innerHTML = columns('signups', '{{admin.panel.chartSignups}}', (d, v) => '{{plain:admin.panel.tipSignups day=' + d + ' n=' + grp(v) + '}}', c.signups)
        + columns('characters', '{{admin.panel.chartCharacters}}', (d, v) => '{{plain:admin.panel.tipCharacters day=' + d + ' n=' + grp(v) + '}}', c.characters)
        + hbars('ways', '{{admin.panel.chartWays}}', [['{{admin.panel.waysPassword}}', c.ways.password]].concat(Object.entries(window.SIGNIN_NAMES || {}).map(([k, name]) => [name, c.ways[k] || 0])))
        + hbars('sharing', '{{admin.panel.chartSharing}}', [['{{admin.panel.sharePrivate}}', c.sharing.private], ['{{admin.panel.shareHidden}}', c.sharing.hidden || 0], ['{{admin.panel.shareParty}}', c.sharing.party], ['{{admin.panel.sharePublic}}', c.sharing.public]]);
      // hover or tap a day: its count, above the column
      box.querySelectorAll('.admchart svg').forEach(svg => { const tipEl = svg.parentElement.querySelector('.admtip');
        const show = ev => { const r = ev.target.closest && ev.target.closest('.admhit'); if (!r) { tipEl.hidden = true; return; }
          const b = r.getBoundingClientRect(), host = svg.parentElement.getBoundingClientRect(); tipEl.textContent = r.dataset.tip; tipEl.hidden = false;
          tipEl.style.left = Math.max(0, Math.min(host.width - tipEl.offsetWidth, b.left - host.left + b.width / 2 - tipEl.offsetWidth / 2)) + 'px'; tipEl.style.top = (b.top - host.top + 4) + 'px';
          svg.querySelectorAll('.admhit.on').forEach(x => x.classList.remove('on')); r.classList.add('on'); };
        svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
        svg.addEventListener('pointerleave', () => { tipEl.hidden = true; svg.querySelectorAll('.admhit.on').forEach(x => x.classList.remove('on')); }); });
    }
    // ── The feedback workbench (#188, Menno 14 Nov) ──────────────────────────────────────────────────────────
    // GET /api/admin/feedback, 30 notes a page, newest first, filtered by status (Open: New, Seen and Planned, the
    // default) and kind. Each note: its status (a select that saves at once), the text, reply address and browser, its
    // screenshots (fetched with the staff token, shown as data: images: the CSP allows no blob:; a tap shows one big),
    // staff's own note and the GitHub issue number (Save), and Delete, which folds into an Undo line for a few seconds
    // first (one stray tap lost a message before). Done keeps the note: closed notes and their screenshots go 90 days
    // after closing (pb_hooks/feedback.pb.js). Changing the status leaves the note where it is until the list reloads.
    // A 🚩 Report note (#934; kind "report", pb_hooks/admin_uploads.pb.js) also shows the line the server resolved
    // (the staff note's first line: which file and whose) and the reported picture, fetched with the staff token from
    // GET /api/admin/uploads/pic like the screenshots. Admins get Remove: a reason (required, at most 500 characters,
    // the owner reads it), then a second step saying it deletes at once and can't be undone, then the server's answer
    // (emailed or not, "may still show for up to 10 minutes", 409 when the picture was replaced since). Moderators see
    // the picture without Remove (Menno, 17 Dec: admins remove, admins and moderators look; the server checks again).
    const FBST = [['new', '{{admin.fb.stNew}}'], ['seen', '{{admin.fb.stSeen}}'], ['planned', '{{admin.fb.stPlanned}}'], ['done', '{{admin.fb.stDone}}'], ['wontdo', '{{admin.fb.stWontdo}}']];
    const FBKIND = { bug: '{{admin.panel.bug}}', idea: '{{admin.panel.idea}}', other: '{{admin.panel.other}}', report: '{{admin.panel.report}}' };
    const fbq = { status: 'open', kind: 'all', page: 1 };
    const fbBar = () => '<div class="admfbbar"><label>{{admin.fb.show}} <select id="admfbst">' + [['open', '{{admin.fb.open}}']].concat(FBST, [['all', '{{admin.fb.all}}']])
        .map(([v, t]) => '<option value="' + v + '">' + t + '</option>').join('') + '</select></label>'
      + '<label><span class="sr-only">{{admin.fb.kind}}</span><select id="admfbkind"><option value="all">{{admin.fb.allKinds}}</option>'
      + Object.keys(FBKIND).map(k => '<option value="' + k + '">' + FBKIND[k] + '</option>').join('') + '</select></label></div>';
    const fbGone = c => { if (!c) return ''; const d = new Date(new Date(c.replace(' ', 'T')).getTime() + 90 * 864e5);
      return '<span class="small muted admfbgone">{{admin.fb.goesOn date=' + esc(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) + '}}</span>'; };
    const fbItem = f => '<article class="admfbi" data-id="' + esc(f.id) + '"><div class="admfbh"><span class="chip">' + (FBKIND[f.kind] || esc(f.kind)) + '</span>'
        + '<span class="small muted">' + esc(when(f.created)) + (f.by ? ', ' + esc(f.by) : '') + (f.page ? ', ' + (f.page === '/' ? '{{admin.fb.frontPage}}' : esc(f.page)) : '')
        + (f.issue ? ', <a href="https://github.com/zkMenno/DungeonTracker/issues/' + Number(f.issue) + '" target="_blank" rel="noopener">#' + Number(f.issue) + '</a>' : '') + '</span>'
        + '<span class="admfbact"><label class="admfbs"><span class="sr-only">{{admin.fb.status}}</span><select data-st>' + FBST.map(([v, t]) => '<option value="' + v + '"' + (v === f.status ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>'
        + '<button class="btn small" type="button" data-del="' + esc(f.id) + '">{{admin.fb.delete}}</button></span></div>'
        + '<p class="admfbt">' + esc(f.text) + '</p><button class="btn small admfbfull" type="button" aria-expanded="false" hidden>{{admin.fb.showAll}}</button>'
        + (f.contact ? '<p class="small">{{admin.panel.replyTo}} <a href="mailto:' + esc(f.contact) + '">' + esc(f.contact) + '</a></p>' : '')
        + (f.device ? '<p class="small muted">' + esc(f.device) + '</p>' : '')
        + (f.kind === 'report' ? fbRep(f) : '')
        + ((f.shots || []).length ? '<div class="admshots">' + f.shots.map((n, i) => '<button type="button" class="admshot" data-shot="' + esc(n) + '" aria-label="{{attr:admin.fb.openShot}} ' + (i + 1) + '"><span class="admshotph" aria-hidden="true">🖼</span></button>').join('') + '</div>' : '')
        + '<details class="admfbn"' + (f.note ? ' open' : '') + '><summary>{{admin.fb.staffNote}}</summary><form data-note class="admform">'
        + '<label><span class="sr-only">{{admin.fb.staffNote}}</span><textarea name="note" rows="3" maxlength="2000" placeholder="{{attr:admin.fb.staffNoteHint}}">' + esc(f.note || '') + '</textarea></label>'
        + '<div class="admfbnrow"><label>{{admin.fb.issue}} <input name="issue" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="188" value="' + (f.issue ? Number(f.issue) : '') + '"></label>'
        + '<span class="small muted" data-saved role="status"></span><button class="btn small primary">{{admin.fb.save}}</button></div></form></details>'
        + '<p class="small admfberr" role="alert" hidden></p>' + (f.closed ? fbGone(f.closed) : '') + '</article>';
    // a report's resolved line, its picture (only once a file was found: "@<file>" on the page) and, for admins, Remove
    const fbRep = f => '<div class="admrep">' + (f.note ? '<p class="small admrepl">' + esc(f.note.split('\n')[0]) + '</p>' : '')
      + (/@/.test(f.page) ? '<div class="admreprow"><button type="button" class="admshot" data-shot="report" data-rep aria-label="{{attr:admin.rep.picture}}"><span class="admshotph" aria-hidden="true">🖼</span></button>'
        + (ADMIN ? '<button class="btn small danger" type="button" data-rmopen>{{admin.rep.remove}}</button>' : '<span class="small muted">{{admin.rep.adminsOnly}}</span>') + '</div>'
        + (ADMIN ? '<form class="admform admrm" data-rm novalidate hidden><label>{{admin.rep.reason}} <textarea name="reason" rows="3" maxlength="500" required placeholder="{{attr:admin.rep.reasonHint}}"></textarea></label>'
          + '<div class="admrmrow" data-rmstep1><span class="small muted admrmn" aria-hidden="true">0/500</span><button class="btn small" type="button" data-rmcancel>{{admin.rep.cancel}}</button><button class="btn small danger solid">{{admin.rep.remove}}</button></div>'
          + '<div class="admrmsure" data-rmstep2 hidden><p class="small" role="alert">{{admin.rep.sure}}</p><div class="admrmrow"><button class="btn small" type="button" data-rmback>{{admin.rep.cancel}}</button><button class="btn small danger solid" type="button" data-rmyes>{{admin.rep.yes}}</button></div></div></form>' : '') : '')
      + '<p class="small admrepok" role="status"></p></div>';
    // Only the newest load paints: two filters changed quickly send two loads, and the older answer arriving last
    // showed the wrong notes (#600)
    let fbSeq = 0;
    async function loadFeedback(more){
      const box = el.querySelector('#admfb'); if (!box) return;
      const seq = ++fbSeq, page = more ? fbq.page + 1 : 1;
      let d; try { d = await api('/api/admin/feedback?status=' + fbq.status + '&kind=' + fbq.kind + '&page=' + page); }
      catch (e) { if (seq === fbSeq) box.innerHTML = '<p>{{admin.panel.couldnTLoad error=' + esc(e && e.message) + '}}</p>'; return; }
      if (seq !== fbSeq) return;
      fbq.page = page;
      const op = el.querySelector('#admfbst option[value=open]'); if (op) op.textContent = '{{plain:admin.fb.open}} (' + (d.open || 0) + ')';
      const list = box.querySelector('.admfblist') || (box.innerHTML = '<div class="admfblist"></div><div class="row admfbmore"></div>', box.querySelector('.admfblist'));
      if (!more) list.innerHTML = '';
      list.insertAdjacentHTML('beforeend', d.items.map(fbItem).join(''));
      if (!list.querySelector('.admfbi')) list.innerHTML = '<p class="muted">' + (fbq.status === 'open' && fbq.kind === 'all' ? '{{admin.panel.inboxEmptyNothingNew}}' : '{{admin.fb.nothingHere}}') + '</p>';
      box.querySelector('.admfbmore').innerHTML = d.more ? '<button class="btn small" type="button" id="admfbmorebtn">{{admin.fb.more}}</button>' : '';
      const mb = box.querySelector('#admfbmorebtn'); if (mb) mb.onclick = () => { mb.disabled = true; loadFeedback(true); };
      list.querySelectorAll('.admshot:not([data-loaded])').forEach(loadShot);
      foldNotes();
    }
    // a long note shows its first 8 lines (.admfbt.fold, web/admin.css); Show all opens the rest (break-ui 19 Dec: a
    // 4,000-letter note filled five phone screens). Only a note that overflows gets the fold and the button, so nothing is
    // ever cut off without one. Measured while the Feedback tab shows (a hidden tab has no height): after a load, when
    // the tab opens, and when the window changes width (a 7-line note on a laptop wraps past 8 on a phone; review 19 Dec).
    function foldNotes(){
      el.querySelectorAll('.admfbfull[hidden]').forEach(b => { const t = b.previousElementSibling; if (!t.clientHeight) return;
        t.classList.add('fold'); if (t.scrollHeight <= t.clientHeight + 2) { t.classList.remove('fold'); return; }
        b.hidden = false;
        b.onclick = () => { const on = t.classList.toggle('full'); b.setAttribute('aria-expanded', String(on)); b.textContent = on ? '{{plain:admin.fb.showLess}}' : '{{plain:admin.fb.showAll}}'; }; });
    }
    let foldRaf = 0; if (!el.dataset.foldOn) { el.dataset.foldOn = '1'; addEventListener('resize', () => { cancelAnimationFrame(foldRaf); foldRaf = requestAnimationFrame(foldNotes); }); }
    // one screenshot into its thumbnail button (and kept for the big view)
    const shotUrl = new Map();
    async function loadShot(b){
      b.dataset.loaded = '1'; const id = b.closest('.admfbi').dataset.id, key = id + '/' + b.dataset.shot, t = saved();
      try {
        if (!shotUrl.has(key)) {
          const r = await fetch('rep' in b.dataset ? '/api/admin/uploads/pic?feedback=' + encodeURIComponent(id) : '/api/admin/feedback/' + encodeURIComponent(id) + '/shots/' + encodeURIComponent(b.dataset.shot), { headers: { Authorization: t.token }, credentials: 'omit' });
          if (!r.ok) throw r.status;
          const blob = await r.blob();
          shotUrl.set(key, await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); }));
        }
        b.innerHTML = '<img alt="" src="' + esc(shotUrl.get(key)) + '">';
      } catch (s) { if ('rep' in b.dataset && (s === 404 || s === 409)) repGone(b.closest('.admfbi'), s === 409 ? '{{plain:admin.rep.changed}}' : '{{plain:admin.rep.gone}}');
        else b.querySelector('.admshotph').textContent = '⚠'; }
    }
    // the reported picture can't be removed (any more): its thumbnail, Remove and the form make way for why
    const repGone = (art, why) => { art.querySelectorAll('.admreprow, .admrm').forEach(n => n.remove()); art.querySelector('.admrepok').textContent = why; };
    // Remove, after the second step: the server's answer under the note, which is Done now (and goes in 90 days)
    async function repRemove(art, f){
      const err = art.querySelector('.admfberr'); err.hidden = true; busy(f, true);
      try {
        const r = await api('/api/admin/uploads/remove', { method: 'POST', body: { feedback: art.dataset.id, reason: f.reason.value } });
        repGone(art, r.message);
        const s = art.querySelector('[data-st]'); s.value = s.dataset.was = 'done';
        if (!art.querySelector('.admfbgone')) art.insertAdjacentHTML('beforeend', fbGone(new Date().toISOString()));
      } catch (e) {
        if (e.status === 404 || e.status === 409) repGone(art, e.status === 409 ? e.message : '{{plain:admin.rep.gone}}');
        else { busy(f, false); err.textContent = e.message; err.hidden = false; }
      }
    }
    // the big view: the picture on a dark backdrop; a tap, Close or Escape closes it, focus goes back to the thumbnail
    function viewShot(b){
      const key = b.closest('.admfbi').dataset.id + '/' + b.dataset.shot; if (!shotUrl.has(key)) return;
      const v = document.createElement('div'); v.className = 'admshotview'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', b.getAttribute('aria-label'));
      v.innerHTML = '<img alt="" src="' + esc(shotUrl.get(key)) + '"><div class="row"><button class="btn primary" type="button">{{admin.fb.closeShot}}</button></div>';
      const release = window.trapFocus ? window.trapFocus(v) : () => {};
      const close = () => { document.removeEventListener('keydown', key2, true); v.remove(); release(); b.focus(); };
      const key2 = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
      v.addEventListener('click', e => { if (e.target === v || e.target.closest('button') || e.target.tagName === 'IMG') close(); });
      document.addEventListener('keydown', key2, true); document.body.appendChild(v); v.querySelector('button').focus();
    }
    // saves a change to one note; shows "Saved." or the reason under it
    async function fbSave(art, body){
      const err = art.querySelector('.admfberr'), ok = art.querySelector('[data-saved]'); err.hidden = true; ok.textContent = '';
      try { const r = await api('/api/admin/feedback/' + encodeURIComponent(art.dataset.id), { method: 'POST', body }); ok.textContent = '{{plain:admin.fb.saved}}';
        const g = art.querySelector('.admfbgone'); if (g) g.remove(); if (r.item.closed) art.insertAdjacentHTML('beforeend', fbGone(r.item.closed)); return r.item; }
      catch (e) { err.textContent = e.message; err.hidden = false; return null; }
    }
    // Delete waits a few seconds with an Undo first; leaving the page sends what's waiting (keepalive)
    const UNDO_MS = 6000, pendingDel = new Map();   // id → timer of a Delete not sent yet
    const sendDel = async (id, art) => { pendingDel.delete(id);
      try { await api('/api/admin/feedback/' + encodeURIComponent(id), { method: 'DELETE' }); art.remove(); const l = el.querySelector('.admfblist'); if (l && !l.querySelector('.admfbi')) loadFeedback(); }
      catch (_) { art.classList.remove('gone'); art.querySelector('.admundo') && art.querySelector('.admundo').remove(); const b = art.querySelector('[data-del]'); if (b) b.disabled = false; } };
    addEventListener('pagehide', () => { const t = saved(); pendingDel.forEach((tm, id) => { clearTimeout(tm);
      if (t) fetch('/api/admin/feedback/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: t.token }, credentials: 'omit', keepalive: true }).catch(() => {}); }); pendingDel.clear(); });
    function bindFeedback(){
      const box = el.querySelector('#admfb'), st = el.querySelector('#admfbst'), kd = el.querySelector('#admfbkind');
      st.onchange = () => { fbq.status = st.value; loadFeedback(); }; kd.onchange = () => { fbq.kind = kd.value; loadFeedback(); };
      box.addEventListener('change', async e => { const s = e.target.closest('[data-st]'); if (!s) return;
        const art = s.closest('.admfbi'), was = s.dataset.was || [...s.options].find(o => o.defaultSelected).value;
        const it = await fbSave(art, { status: s.value }); if (it) s.dataset.was = it.status; else s.value = was; });
      box.addEventListener('input', e => { const t = e.target.closest('[data-rm] textarea'); if (t) t.form.querySelector('.admrmn').textContent = t.value.length + '/500'; });
      box.addEventListener('submit', e => { const f = e.target.closest('[data-rm]'); if (!f) return; e.preventDefault();
        const err = f.closest('.admfbi').querySelector('.admfberr'); err.hidden = !!f.reason.value.trim();
        if (!err.hidden) { err.textContent = '{{plain:admin.rep.reasonNeeded}}'; return f.reason.focus(); }
        f.querySelector('[data-rmstep1]').hidden = true; f.querySelector('[data-rmstep2]').hidden = false; f.reason.readOnly = true; f.querySelector('[data-rmyes]').focus(); });
      box.addEventListener('submit', async e => { const f = e.target.closest('[data-note]'); if (!f) return; e.preventDefault();
        const b = f.querySelector('button'); b.disabled = true; const it = await fbSave(f.closest('.admfbi'), { note: f.note.value, issue: f.issue.value }); b.disabled = false;
        if (it) { f.note.value = it.note; f.issue.value = it.issue || ''; } });
      box.addEventListener('click', e => {
        const sh = e.target.closest('.admshot'); if (sh) return viewShot(sh);
        const rm = e.target.closest('[data-rmopen], [data-rmcancel], [data-rmback], [data-rmyes]');
        if (rm) { const art = rm.closest('.admfbi'), f = art.querySelector('[data-rm]'), open = art.querySelector('[data-rmopen]');
          art.querySelector('.admfberr').hidden = true;
          if ('rmopen' in rm.dataset) { open.hidden = true; f.hidden = false; return f.reason.focus(); }
          if ('rmcancel' in rm.dataset) { f.hidden = true; open.hidden = false; return open.focus(); }
          if ('rmback' in rm.dataset) { f.querySelector('[data-rmstep2]').hidden = true; f.querySelector('[data-rmstep1]').hidden = false; f.reason.readOnly = false; return f.reason.focus(); }
          return repRemove(art, f); }
        const b = e.target.closest('[data-del]'); if (!b) return;
        b.disabled = true; const art = b.closest('.admfbi'), id = b.dataset.del; art.classList.add('gone');
        const u = document.createElement('p'); u.className = 'admundo small'; u.setAttribute('role', 'status');
        u.innerHTML = '<span>{{admin.fb.deleteUndo}}</span><button class="btn small" type="button">{{admin.panel.undo}}</button>'; art.append(u);
        u.querySelector('button').onclick = () => { clearTimeout(pendingDel.get(id)); pendingDel.delete(id); u.remove(); art.classList.remove('gone'); b.disabled = false; b.focus(); };
        u.querySelector('button').focus();
        pendingDel.set(id, setTimeout(() => sendDel(id, art), UNDO_MS)); });
    }
    // Recording the try-out characters for the front-page videos
    // Guide tab (#309): the staff guide to map mode, for admins and moderators alike. Plain folds (<details>), all
    // closed; nothing loads from the server. Texts: src/text/admin.json "guide" (the text editor edits them).
    const gFold = (h, body) => '<details class="admguide"><summary>' + h + '</summary>' + body + '</details>';
    const guideCard = () => card('📖', '{{admin.guide.title}}', '<p class="small muted">{{admin.guide.intro}}</p>'
      + gFold('{{admin.guide.hBoards}}', '<p>{{admin.guide.boards1}}</p><p>{{admin.guide.boards2}}</p><p>{{admin.guide.boards3}}</p>')
      + gFold('{{admin.guide.hJoin}}', '<p>{{admin.guide.join1}}</p><ul><li>{{admin.guide.join2}}</li><li>{{admin.guide.join3}}</li><li>{{admin.guide.join4}}</li><li>{{admin.guide.join5}}</li><li>{{admin.guide.join6}}</li><li>{{admin.guide.join7}}</li></ul>')
      + gFold('{{admin.guide.hLinks}}', '<p>{{admin.guide.links1}}</p>')
      + gFold('{{admin.guide.hStorage}}', '<p>{{admin.guide.storage1}}</p><p>{{admin.guide.storage2}}</p>')
      + gFold('{{admin.guide.hArt}}', '<p>{{admin.guide.art1}}</p>')
      + gFold('{{admin.guide.hReports}}', '<p>{{admin.guide.reports1}}</p>')
      + gFold('{{admin.guide.hWatch}}', '<p>{{admin.guide.watch1}}</p>')
      + gFold('{{admin.guide.hRules}}', '<p>{{admin.guide.rules1}}</p>'));
    const recordCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🎬</span>{{admin.panel.recordTheTryOut}}</h2>'
      + '<p>{{admin.panel.recordingModeOpensA}}</p>'
      + '<div class="admrec">' + TRIALS.map(t => '<div class="admrecr"><div><b>' + esc(t.name) + '</b><span class="small muted">' + esc(t.what) + '</span></div>'
        + '<div class="row"><a class="btn primary" href="/try?c=' + t.c + '&amp;rec=1&amp;fresh=1" target="_blank" rel="noopener">{{admin.panel.record}}</a><a class="btn" href="/try?c=' + t.c + '" target="_blank" rel="noopener">{{admin.panel.asVisitorsSeeIt}}</a></div></div>').join('') + '</div>'
      + '<ul class="small admtips"><li>{{admin.panel.theFrontPageVideos}}</li>'
      + '<li>{{admin.panel.recordWithWinG}}</li>'
      + '<li>{{admin.panel.pickTheLookFirst}}</li>'
      + '<li>{{admin.panel.sendTheClipsTo}}</li></ul></section>';
    // Links to the tools around the site
    const linksCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🧰</span>{{admin.panel.tools}}</h2><div class="admlinks">'
      + [['/_/', '{{admin.panel.pocketbaseDashboard}}', '{{admin.panel.accountsCharactersTheAdmin}}'], ['https://staging.dungeontracker.com', '{{admin.panel.stagingSite}}', '{{admin.panel.theTestCopyDeployed}}'],
         ['https://github.com/zkMenno/DungeonTracker/actions', '{{admin.panel.deploys}}', '{{admin.panel.testAndDeployRuns}}'], ['/health', '{{admin.panel.healthCheck}}', '{{admin.panel.answersOkWhenThe}}']]
        .map(([h, t, d]) => '<a class="admlink" href="' + h + '" target="_blank" rel="noopener"><b>' + t + '</b><span class="small muted">' + d + '</span></a>').join('') + '</div></section>';

    // ── Players: find one, help one ─────────────────────────────────────────────────────────────────────────
    const ROLE = { admin: '{{admin.players.roleAdmin}}', moderator: '{{admin.players.roleModerator}}' };
    // the filter next to the search (the server only knows these names: admin.pb.js GET /api/admin/users)
    const SHOWS = [['all', '{{admin.players.showAll}}'], ['week', '{{admin.players.showWeek}}'], ['unverified', '{{admin.players.showUnverified}}'],
      ['password', '{{admin.players.showPassword}}'], ['social', '{{admin.players.showSocial}}'], ['chars', '{{admin.players.showChars}}'], ['nochars', '{{admin.players.showNoChars}}']];
    // the order (Menno, 8 Nov): the server's fixed list too (GET /api/admin/users sort=); each has its line above the list
    const SORTS = [['joined', '{{admin.players.sortJoined}}', '{{admin.players.newestFirst}}'], ['active', '{{admin.players.sortActive}}', '{{admin.players.orderActive}}'],
      ['chars', '{{admin.players.sortChars}}', '{{admin.players.orderChars}}']];
    const playersCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">👥</span>{{admin.players.players}}</h2>'
      + '<form class="admfind" role="search" aria-label="{{attr:admin.players.searchPlayers}}"><input type="search" name="q" maxlength="100" autocomplete="off" aria-label="{{attr:admin.players.nameOrEmail}}" placeholder="{{attr:admin.players.nameOrEmail}}">'
      + '<select name="show" aria-label="{{attr:admin.players.show}}">' + SHOWS.map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select>'
      + '<select name="sort" aria-label="{{attr:admin.players.sort}}">' + SORTS.map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select>'
      + '<button class="btn primary" type="submit">{{admin.players.search}}</button></form>'
      + '<div id="admusers" aria-live="polite"></div><p class="small admerr" id="admuerr" role="alert"></p></section>';
    let last = { q: '', page: 0 }, listSeq = 0;   // listSeq: only the newest list() call draws (#442: an older, slower answer can arrive last)
    function bindPlayers(){
      const f = el.querySelector('.admfind');
      f.onsubmit = ev => { ev.preventDefault(); list(f.q.value.trim(), 0, f.show.value, f.sort.value); };
      f.show.onchange = f.sort.onchange = () => list(f.q.value.trim(), 0, f.show.value, f.sort.value);   // a new filter or order shows at once
      list('', 0, 'all', 'joined');
      bindCopies();
    }
    const uerr = m => { const p = el.querySelector('#admuerr'); if (p) p.textContent = m || ''; };
    // one page of players (25), in the chosen order. Each row: name, email, then characters · joined · last active
    // (when they last signed in with a code or played: how the server works it out is in admin.pb.js)
    async function list(q, page, show, sort){
      show = show || last.show || 'all'; sort = sort || last.sort || 'joined'; last = { q, page, show, sort }; uerr(''); const box = el.querySelector('#admusers'); if (!box) return;
      const mine = ++listSeq;
      let d; try { d = await api('/api/admin/users?q=' + encodeURIComponent(q) + '&page=' + page + '&show=' + encodeURIComponent(show) + '&sort=' + encodeURIComponent(sort)); } catch (e) { if (mine !== listSeq) return; uerr((e && e.message) || '{{admin.players.couldnTLoad}}'); return; }
      if (mine !== listSeq) return;   // a newer search or filter was asked for meanwhile: its answer draws, not this one
      const order = (SORTS.find(x => x[0] === d.sort) || SORTS[0])[2];
      box.innerHTML = (d.items.length ? '<p class="small muted admorder">' + order + '</p><ul class="admusers">' + d.items.map(u => '<li><button class="admu" type="button" data-u="' + esc(u.id) + '">'
          + '<span class="admun"><b>' + esc(u.username || '–') + '</b>' + (u.role ? '<span class="chip">' + ROLE[u.role] + '</span>' : '') + '</span>'
          + '<span class="small muted">' + esc(u.email) + '</span>'
          + '<span class="small muted admmeta">' + (u.characters === 1 ? '{{admin.players.oneCharacter}}' : '{{admin.players.characters n=' + u.characters + '}}')
          + ', <span>{{admin.players.joinedOn when=' + esc(day(u.created)) + '}}</span>'
          + ', <span class="admactive">' + (day(u.active) ? '{{admin.players.activeOn when=' + esc(ago(u.active)) + '}}' : '{{admin.players.neverActive}}') + '</span>'
          + (u.verified ? '' : ', {{admin.players.unverified}}') + '</span></button></li>').join('') + '</ul>'
        : (q || show !== 'all' ? '<div class="admnone"><p class="muted">{{admin.players.noMatch}}</p><button class="btn small" type="button" data-clear>{{admin.players.clearSearch}}</button></div>' : '<p class="muted">{{admin.players.noPlayersYet}}</p>'))
        + (page || d.more ? '<div class="row admpage">' + (page ? '<button class="btn small" type="button" data-pg="-1">{{admin.players.newer}}</button>' : '')
          + (d.more ? '<button class="btn small" type="button" data-pg="1">{{admin.players.older}}</button>' : '') + '</div>' : '');
      box.querySelectorAll('[data-u]').forEach(b => b.onclick = () => detail(b.dataset.u));
      const clr = box.querySelector('[data-clear]'); if (clr) clr.onclick = () => { const f = el.querySelector('.admfind'); f.q.value = ''; f.show.value = 'all'; list('', 0, 'all', f.sort.value); f.q.focus();   /* keeps the chosen order (review L3) */ };
      box.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => list(q, page + Number(b.dataset.pg), show, sort));
    }
    // "23 Oct 2026"
    const day = iso => { const d = new Date(String(iso || '').replace(' ', 'T')); return !iso || isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
    // last active: "today" / "yesterday" (by this computer's calendar), else the day as above
    const ago = iso => { const d = new Date(String(iso).replace(' ', 'T')), t = new Date(); t.setHours(0, 0, 0, 0);
      return d >= t ? '{{plain:admin.players.today}}' : d >= t - 864e5 ? '{{plain:admin.players.yesterday}}' : day(iso); };
    const SHARE = { private: '{{admin.players.private}}', hidden: '{{admin.players.hidden}}', party: '{{admin.players.party}}', public: '{{admin.players.everyone}}' };
    // one player: facts, characters and what can be done for them
    async function detail(id){
      uerr(''); const box = el.querySelector('#admusers'); if (!box) return;
      let u, sins = null;
      // the player and their last 20 sign-ins (server/pb_hooks/signins.pb.js) together; the sign-ins may fail alone
      try { [u, sins] = await Promise.all([api('/api/admin/users/' + encodeURIComponent(id)),
        api('/api/admin/users/' + encodeURIComponent(id) + '/signins').catch(() => null)]); }
      catch (e) { uerr((e && e.message) || '{{admin.players.couldnTLoad}}'); return; }
      const WAY = { password: '{{plain:admin.players.signinPassword}}', code: '{{plain:admin.players.signinCode}}', ...window.SIGNIN_NAMES, other: '{{plain:admin.players.signinOther}}' };
      const signins = !sins ? '<span class="muted">{{admin.players.signinsCouldnt}}</span>' : !sins.items.length ? '<span class="muted">{{admin.players.signinsNone}}</span>'
        : '<ul class="admsins">' + sins.items.map(x => '<li><span class="when">' + esc(when(x.created)) + '</span> <span class="muted">(' + esc(WAY[x.method] || WAY.other) + ')</span></li>').join('') + '</ul>';
      const ways = [u.pw ? '{{admin.players.password}}' : '', '{{admin.players.emailedCodes}}'].concat(u.social.map(esc)).filter(Boolean).join(', ');
      const fact = (k, v) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>';
      const st = u.storage || { mb: 0, used: 0, quota: 200 << 20 }, mbOf = n => (Math.round(n / 104857.6) / 10).toLocaleString();
      // in sections (Menno, 31 Oct): who they are, their characters, helping them in, and (admins) account changes
      const sec = (emo, title, body, cls) => '<section class="admsec' + (cls ? ' ' + cls : '') + '"><h3><span class="emo" aria-hidden="true">' + emo + '</span>' + title + '</h3>' + body + '</section>';
      box.innerHTML = '<div class="admud"><div class="row admback"><button class="btn small" type="button" data-back>{{admin.players.backToTheList}}</button></div>'
        + '<h3 class="admuname">' + esc(u.username || '–') + (u.verified ? '' : ' <span class="chip">{{admin.players.unverified}}</span>') + '</h3>'
        + sec('🪪', '{{admin.players.secInfo}}', '<dl class="admfacts">' + fact('{{admin.players.email}}', esc(u.email))
          + fact('{{admin.players.joined}}', esc(day(u.created))) + fact('{{admin.players.signsInWith}}', ways) + fact('{{admin.players.recentSignins}}', signins)
          + fact('{{admin.players.storageUsed}}', esc('{{plain:admin.players.storageOf used=' + mbOf(st.used) + ' quota=' + mbOf(st.quota) + '}}')) + '</dl>')
        + sec('🎲', u.characters.length === 1 ? '{{admin.players.oneCharacter}}' : '{{admin.players.characters n=' + u.characters.length + '}}',
          u.characters.length ? '<ul class="admchars">' + u.characters.map(c => '<li><b>' + esc(c.name || '–') + '</b><span class="small muted">' + (SHARE[c.visibility] || SHARE.private)
            + (c.verified ? ', {{admin.players.verifiedOwner}}' : '') + ', ' + esc(day(c.updated)) + '</span></li>').join('') + '</ul>' : '<p class="small muted">{{admin.players.noCharacters}}</p>')
        + sec('🛟', '{{admin.players.secAssist}}', '<p class="small muted">{{admin.players.helpTip}}</p>'
          + act('limits', '{{admin.players.letANewCode}}', '{{admin.players.letANewCodeWhy}}')
          + act('logout', '{{admin.players.signOutEverywhere}}', '{{admin.players.signOutEverywhereWhy}}'))
        + (ADMIN ? sec('⚠️', '{{admin.players.secAccount}}', '<p class="small muted">{{admin.players.secAccountWhy}}</p>'
          + (u.pw ? act('remove-password', '{{admin.players.removePassword}}', '{{admin.players.removePasswordWhy}}') : '')
          + '<form class="admact admemail"><div><b>{{admin.players.moveToNewEmail}}</b><span class="small muted">{{admin.players.moveToNewEmailWhy}}</span></div>'
          + '<div class="row"><input type="email" name="email" maxlength="200" required autocomplete="off" aria-label="{{attr:admin.players.newEmail}}" placeholder="{{attr:admin.players.newEmail}}"><button class="btn" type="submit">{{admin.players.move}}</button></div></form>'
          // the account's upload allowance (#369, Menno 26 Nov: more space for friends, 200 MB for everyone else)
          + '<form class="admact admstorage"><div><b>{{admin.players.storage}}</b><span class="small muted">{{admin.players.storageWhy}}</span></div>'
          + '<div class="row"><input type="number" name="mb" min="0" max="100000" step="1" inputmode="numeric" value="' + esc(String(st.mb || 0)) + '" aria-label="{{attr:admin.players.storageMb}}"><button class="btn" type="submit">{{admin.players.storageSave}}</button></div></form>', 'admsec-warn') : '')
        + '<p class="small admok" role="status"></p></div>';
      box.querySelector('[data-back]').onclick = () => list(last.q, last.page, last.show);
      const ok = m => { const p = box.querySelector('.admok'); if (p) p.textContent = m; };
      // runs one action after a yes, then shows the player again
      const run = async (action, body, title, text, yes, done, withCode) => {
        const a = await askYes(title, text, yes, withCode); if (!a) return;
        if (withCode) body = Object.assign({}, body, { code: a });
        uerr(''); try { await api('/api/admin/users/' + encodeURIComponent(u.id) + '/' + action, { method: 'POST', body: body || {} }); }
        catch (e) { uerr((e && e.message) || '{{admin.players.thatDidnTWork}}'); return; }
        await detail(u.id); ok(done);
      };
      const nm = u.username || u.email;
      box.querySelectorAll('[data-do]').forEach(b => b.onclick = () => {
        const a = b.dataset.do;
        if (a === 'limits') run(a, null, '{{plain:admin.players.askLimits}}', '{{plain:admin.players.askLimitsText}}', '{{plain:admin.players.letItThrough}}', '{{plain:admin.players.doneLimits}}');
        if (a === 'logout') run(a, null, '{{plain:admin.players.askLogout}}', '{{plain:admin.players.askLogoutText name=' + nm + '}}', '{{plain:admin.players.signThemOut}}', '{{plain:admin.players.doneLogout}}');
        if (a === 'remove-password') run(a, null, '{{plain:admin.players.askRemovePw}}', '{{plain:admin.players.askRemovePwText}}', '{{plain:admin.players.remove}}', '{{plain:admin.players.doneRemovePw}}');
      });
      const fs = box.querySelector('.admstorage');
      if (fs) fs.onsubmit = async ev => { ev.preventDefault(); const mb = Number(fs.mb.value);
        uerr(''); try { await api('/api/admin/users/' + encodeURIComponent(u.id) + '/storage', { method: 'POST', body: { mb } }); }
        catch (e) { uerr((e && e.message) || '{{admin.players.thatDidnTWork}}'); return; }
        await detail(u.id); ok('{{plain:admin.players.storageDone}}'); };
      const fe = box.querySelector('.admemail');
      if (fe) fe.onsubmit = ev => { ev.preventDefault(); const to = fe.email.value.trim();
        run('email', { email: to }, '{{plain:admin.players.askEmail}}', '{{plain:admin.players.askEmailText email=' + to + '}}', '{{plain:admin.players.move}}', '{{plain:admin.players.doneEmail}}', true); };
    }
    // ── Copies of a character (#30): someone asks by email to take down a copy of their character that another
    // account added or shared. Find it by the D&D Beyond number (or the whole link) and make the shared copies
    // private. Nothing is deleted (Menno, 11 Nov); server side: admin.pb.js, "Copies of a character".
    const copiesCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🪞</span>{{admin.copies.title}}</h2>'
      + '<p class="small muted">{{admin.copies.why}}</p>'
      + '<form class="admfind admcopyfind" role="search" aria-label="{{attr:admin.copies.findCopies}}"><input type="search" name="ddb" maxlength="120" autocomplete="off" aria-label="{{attr:admin.copies.number}}" placeholder="{{attr:admin.copies.number}}">'
      + '<button class="btn primary" type="submit">{{admin.copies.find}}</button></form>'
      + '<div id="admcopies" aria-live="polite"></div><p class="small admerr" id="admcerr" role="alert"></p></section>';
    function bindCopies(){
      const f = el.querySelector('.admcopyfind'); if (!f) return;
      // the number is the digits at the end of the link (dndbeyond.com/characters/12345678): take the last run of digits
      // (share links end in a code, …/characters/12345678/kLuX1j: the number after /characters/ comes first)
      const num = v => (String(v).match(/characters\/(\d{1,12})/) || String(v).match(/(\d{1,12})\D*$/) || [])[1] || '';
      f.onsubmit = ev => { ev.preventDefault(); copies(num(f.ddb.value)); };
    }
    async function copies(ddb){
      const box = el.querySelector('#admcopies'), err = m => { const p = el.querySelector('#admcerr'); if (p) p.textContent = m || ''; };
      if (!box) return; err('');
      if (!ddb) { box.innerHTML = ''; err('{{plain:server.admin.badDdb}}'); return; }
      let d; try { d = await api('/api/admin/characters?ddb=' + encodeURIComponent(ddb)); } catch (e) { err((e && e.message) || '{{admin.players.couldnTLoad}}'); return; }
      box.innerHTML = d.items.length ? '<ul class="admchars admcopies">' + d.items.map(c => '<li class="admact"><div><b>' + esc(c.name || '–') + '</b><span class="small muted">'
          + '{{admin.copies.addedBy name=' + esc(c.owner || '–') + '}}, ' + (SHARE[c.visibility] || SHARE.private) + (c.verified ? ', {{admin.players.verifiedOwner}}' : '') + ', ' + esc(day(c.updated)) + '</span></div>'
          + (c.visibility !== 'private' && !c.verified ? '<div class="row"><button class="btn" type="button" data-unshare="' + esc(c.id) + '" data-nm="' + esc(c.owner || '') + '">{{admin.copies.makePrivate}}</button></div>' : '') + '</li>').join('') + '</ul>'
        : '<p class="muted">{{admin.copies.none}}</p>';
      box.querySelectorAll('[data-unshare]').forEach(b => b.onclick = async () => {
        if (!await askYes('{{plain:admin.copies.ask}}', '{{plain:admin.copies.askText name=' + (b.dataset.nm || '–') + '}}', '{{plain:admin.copies.makePrivate}}')) return;
        try { await api('/api/admin/characters/' + encodeURIComponent(b.dataset.unshare) + '/unshare', { method: 'POST', body: {} }); }
        catch (e) { err((e && e.message) || '{{admin.players.thatDidnTWork}}'); return; }
        await copies(ddb); const p = el.querySelector('#admcerr'); if (p) { p.setAttribute('role', 'status'); p.textContent = '{{plain:admin.copies.done}}'; p.setAttribute('role', 'alert'); }
      });
    }
    // one action row: what it is, why you'd use it, and its button (on the right)
    const act = (a, t, why) => '<div class="admact"><div><b>' + t + '</b><span class="small muted">' + why + '</span></div><div class="row"><button class="btn" type="button" data-do="' + a + '">' + t + '</button></div></div>';

    // ── Admin log (admins) ───────────────────────────────────────────────────────────────────────────────
    const ACT = { logout: '{{admin.log.logout}}', limits: '{{admin.log.limits}}', 'remove-password': '{{admin.log.removePassword}}', email: '{{admin.log.email}}', storage: '{{admin.log.storage}}', feedback: '{{admin.log.feedback}}', 'feedback-edit': '{{admin.log.feedbackEdit}}', 'remove-upload': '{{admin.log.removeUpload}}', unshare: '{{admin.log.unshare}}',
      signin: '{{admin.log.signin}}', 'app-on': '{{admin.log.appOn}}', 'recovery-new': '{{admin.log.recoveryNew}}', 'invite-used': '{{admin.log.inviteUsed}}', 'staff-add': '{{admin.log.staffAdd}}',
      'staff-role': '{{admin.log.staffRole}}', 'staff-reset-app': '{{admin.log.staffResetApp}}', 'staff-reinvite': '{{admin.log.staffReinvite}}', 'staff-remove': '{{admin.log.staffRemove}}', preview: '{{admin.log.preview}}', 'preview-reset': '{{admin.log.previewReset}}' };
    const logCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">📜</span>{{admin.log.adminLog}}</h2><p class="small muted">{{admin.log.whatIsKept}}</p>'
      + '<div class="row"><button class="btn small" type="button" id="admlogbtn" aria-expanded="false">{{admin.log.show}}</button></div><div id="admlog" hidden></div></section>';
    function bindLog(){
      const b = el.querySelector('#admlogbtn'), box = el.querySelector('#admlog');
      b.onclick = async () => {
        const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); box.hidden = !open;
        b.textContent = open ? '{{plain:admin.log.hide}}' : '{{plain:admin.log.show}}'; if (!open) return;
        box.innerHTML = '<p class="muted">{{admin.panel.loading}}</p>';
        let d; try { d = await api('/api/admin/log'); } catch (e) { box.innerHTML = '<p>' + esc((e && e.message) || '') + '</p>'; return; }
        box.innerHTML = d.items.length ? '<ul class="admlogl">' + d.items.map(r => '<li><span class="small muted">' + esc(when(r.created)) + '</span> <b>' + esc(r.actor) + '</b> '
          + (ACT[r.action] || esc(r.action)) + ' <b>' + esc(r.target) + '</b>' + (r.detail ? ' <span class="small muted">' + esc(r.detail) + '</span>' : '') + '</li>').join('') + '</ul>'
          : '<p class="muted">{{admin.log.nothingYet}}</p>';
      };
    }

    // ── Staff (admins) ───────────────────────────────────────────────────────────────────────────────────
    // Staff tab: the team (each member a card: name, role, email, app status, and what an admin can do), then adding a
    // helper as its own card, two fields to a row on wide screens (Menno, 31 Oct)
    // The role as a two-way switch (Moderator | Admin) in the style of Account → Units (.pwseg in web/home.css), not a
    // <select>: its open list is drawn by the browser and can't follow the theme (Menno, 3 Nov). Buttons with
    // aria-pressed in a labelled group; the add form keeps the value in a hidden input.
    const roleSwitch = (cur, labelId, small) => '<div class="pwseg admroleseg' + (small ? ' small' : '') + '" role="group" aria-labelledby="' + labelId + '">'
      + ['moderator', 'admin'].map(r => '<button type="button" data-rolev="' + r + '" aria-pressed="' + (r === cur) + '">' + ROLE[r] + '</button>').join('') + '</div>';
    // What each role may do, folded away under the explanation (Menno, 3 Nov). Keep it in step with the server's checks
    // in server/pb_hooks/admin.pb.js: requireStaff(e) = both roles; requireStaff(e, "admin") and ADMIN_ONLY = admins only.
    const ROLE_ROWS = [['{{admin.roles.overview}}', 1], ['{{admin.roles.findPlayers}}', 1], ['{{admin.roles.signOut}}', 1], ['{{admin.roles.newCode}}', 1],
      ['{{admin.roles.feedback}}', 1], ['{{admin.roles.removeUploads}}', 0], ['{{admin.roles.unshare}}', 1], ['{{admin.roles.email}}', 0], ['{{admin.roles.password}}', 0], ['{{admin.roles.staff}}', 0], ['{{admin.roles.log}}', 0], ['{{admin.roles.tools}}', 0]];
    const YES = '<span class="admyes" role="img" aria-label="{{attr:admin.roles.yes}}">✓</span>', NO = '<span class="admno" role="img" aria-label="{{attr:admin.roles.no}}">–</span>';
    const rolesTable = () => '<details class="admroles"><summary>{{admin.roles.title}}</summary><table><thead><tr><th scope="col">{{admin.roles.can}}</th>'
      + '<th scope="col">{{admin.players.roleModerator}}</th><th scope="col">{{admin.players.roleAdmin}}</th></tr></thead><tbody>'
      + ROLE_ROWS.map(([t, mod]) => '<tr><th scope="row">' + t + '</th><td>' + (mod ? YES : NO) + '</td><td>' + YES + '</td></tr>').join('') + '</tbody></table></details>';
    const staffCard = () => card('🛡️', '{{admin.staff.staff}}', '<p class="small muted">{{admin.staff.whatItIs}}</p><div id="admstaff"><p class="muted">{{admin.panel.loading}}</p></div>' + errP + '<p class="small admok" role="status"></p>', 'admstaffcard')
      + card('➕', '{{admin.staff.addAHelper}}', '<p class="small muted">{{admin.staff.roleWhy}}</p>' + rolesTable() + '<form class="admform admaddstaff" id="admadd"><div class="admgrid2">'
      + '<label>{{admin.staff.email}} <input type="email" name="email" maxlength="200" autocomplete="off" required></label>'
      + '<label>{{admin.staff.name}} <input name="name" maxlength="40" autocomplete="off"></label>'
      + '<div class="admrolef"><span class="admlbl" id="admrolel">{{admin.staff.role}}</span>' + roleSwitch('moderator', 'admrolel') + '<input type="hidden" name="role" value="moderator"></div>'
      + '<label>{{admin.signin.confirmWithApp}} <input name="code" class="codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required></label></div>'
      + '<div class="row"><button class="btn primary">{{admin.staff.sendInvite}} <span aria-hidden="true">→</span></button></div></form>');
    async function bindStaff(){
      const box = el.querySelector('#admstaff'), f = el.querySelector('#admadd'), sec = el.querySelector('.admstaffcard');
      const ok = m => { const p = sec.querySelector('.admok'); if (p) p.textContent = m; };
      const draw = async () => {
        let d; try { d = await api('/api/admin/staff'); } catch (e) { fail(sec, e); return; }
        box.innerHTML = '<ul class="admstaffl">' + d.items.map(s => '<li class="admst" data-id="' + esc(s.id) + '"><div class="admsthead"><span class="admstav" aria-hidden="true">' + esc(([...(s.name || s.email)].find(ch => /[\p{L}\p{N}]/u.test(ch)) || '?').toUpperCase()) + '</span>'
          + '<div class="admstwho"><div class="admun"><b>' + esc(s.name || s.email) + '</b><span class="chip">' + ROLE[s.role] + '</span>' + (s.self ? '<span class="small muted">{{admin.staff.you}}</span>' : '') + '</div>'
          + '<span class="small muted">' + esc(s.email) + '</span></div>'
          + '<span class="chip admstate' + (s.app ? ' ok' : '') + '">' + (s.app ? '🔐 {{admin.staff.appOn}}' : s.invited ? '✉️ {{admin.staff.invited}}' : '{{admin.staff.noAppYet}}') + '</span></div>'
          + (s.self ? '' : '<div class="row"><span class="sr-only" id="admrl-' + esc(s.id) + '">{{admin.staff.role}}</span>' + roleSwitch(s.role, 'admrl-' + esc(s.id), true)
            + '<button class="btn small" type="button" data-sa="reset-app">{{admin.staff.resetApp}}</button><button class="btn small" type="button" data-sa="reinvite">{{admin.staff.newInvite}}</button>'
            + '<button class="btn small danger" type="button" data-sa="remove">{{admin.staff.remove}}</button></div>') + '</li>').join('') + '</ul>';
        const ASK = { 'reset-app': ['{{plain:admin.staff.askResetApp}}', '{{plain:admin.staff.askResetAppText}}', '{{plain:admin.staff.resetApp}}', '{{plain:admin.staff.doneResetApp}}'],
          reinvite: ['{{plain:admin.staff.askReinvite}}', '{{plain:admin.staff.askReinviteText}}', '{{plain:admin.staff.newInvite}}', '{{plain:admin.staff.doneReinvite}}'],
          remove: ['{{plain:admin.staff.askRemove}}', '{{plain:admin.staff.askRemoveText}}', '{{plain:admin.staff.remove}}', '{{plain:admin.staff.doneRemove}}'],
          role: ['{{plain:admin.staff.askRole}}', '{{plain:admin.staff.askRoleText}}', '{{plain:admin.staff.change}}', '{{plain:admin.staff.doneRole}}'] };
        // every staff change asks for a fresh app code (the server checks it): a stolen session alone can't change staff
        const run = async (id, action, body, back) => { const q = ASK[action];
          const code = await askYes(q[0], q[1], q[2], true); if (!code) { if (back) back(); return; }
          try { await api('/api/admin/staff/' + encodeURIComponent(id) + '/' + action, { method: 'POST', body: Object.assign({}, body, { code }) }); await draw(); ok(q[3]); } catch (e) { fail(sec, e); if (back) back(); } };
        box.querySelectorAll('[data-sa]').forEach(b => b.onclick = () => run(b.closest('[data-id]').dataset.id, b.dataset.sa));
        // a tap on the other role asks (with an app code) and changes it; Cancel puts the switch back
        box.querySelectorAll('.admroleseg').forEach(g => g.querySelectorAll('[data-rolev]').forEach(b => b.onclick = () => {
          if (b.getAttribute('aria-pressed') === 'true') return;
          const was = g.querySelector('[aria-pressed="true"]'), pick = on => g.querySelectorAll('[data-rolev]').forEach(x => x.setAttribute('aria-pressed', String(x === on)));
          pick(b); run(g.closest('[data-id]').dataset.id, 'role', { role: b.dataset.rolev }, () => pick(was)); }));
      };
      const fseg = f.querySelector('.admroleseg'), setRole = v => { f.role.value = v; fseg.querySelectorAll('[data-rolev]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.rolev === v))); };
      fseg.querySelectorAll('[data-rolev]').forEach(b => b.onclick = () => setRole(b.dataset.rolev));
      f.onsubmit = async ev => { ev.preventDefault(); busy(f, true);
        try { await api('/api/admin/staff', { method: 'POST', body: { email: f.email.value, name: f.name.value, role: f.role.value, code: f.code.value } }); f.reset(); setRole('moderator'); await draw(); ok('{{plain:admin.staff.inviteSent}}'); }
        catch (e) { fail(sec, e); } busy(f, false); };
      draw();
    }

    // ── ✉️ Emails (#160): which events email me, for both roles ─────────────────────────────────────────────────
    // GET /api/admin/notify → {ev: {event: off|now|day}, allowed: [events this role may set, in display order], floor:
    // [events that are always on]}. Each allowed row: Off, Instant, Daily digest, saved at once (POST {ev: {event:
    // choice}}; an error puts the row back). Floor rows say "Always on", with one line why. "Send me a test email":
    // POST /api/admin/notify/test (429 past the hourly cap). Only your own settings; the server checks every event
    // again (server/pb_hooks/notify.pb.js). Event names come from src/text/admin.json; an unknown one shows its key.
    const EVN = { 'staff-add': '{{admin.notify.ev.staffAdd}}', 'staff-role': '{{admin.notify.ev.staffRole}}', 'staff-remove': '{{admin.notify.ev.staffRemove}}',
      'staff-reset-app': '{{admin.notify.ev.staffResetApp}}', 'staff-reinvite': '{{admin.notify.ev.staffReinvite}}', 'recovery-new': '{{admin.notify.ev.recoveryNew}}',
      locked: '{{admin.notify.ev.locked}}', 'mail-budget': '{{admin.notify.ev.mailBudget}}', 'wrong-code': '{{admin.notify.ev.wrongCode}}',
      'feedback-new': '{{admin.notify.ev.feedbackNew}}', report: '{{admin.notify.ev.report}}', 'app-on': '{{admin.notify.ev.appOn}}',
      'invite-used': '{{admin.notify.ev.inviteUsed}}', signin: '{{admin.notify.ev.signin}}', 'feedback-edit': '{{admin.notify.ev.feedbackEdit}}',
      feedback: '{{admin.notify.ev.feedback}}', 'remove-upload': '{{admin.notify.ev.removeUpload}}',
      logout: '{{admin.notify.ev.logout}}', limits: '{{admin.notify.ev.limits}}', storage: '{{admin.notify.ev.storage}}',
      'remove-password': '{{admin.notify.ev.removePassword}}', email: '{{admin.notify.ev.email}}', unshare: '{{admin.notify.ev.unshare}}', art: '{{admin.notify.ev.art}}' };
    const NCH = [['off', '{{admin.notify.off}}'], ['now', '{{admin.notify.now}}'], ['day', '{{admin.notify.day}}']];
    const notifyCard = () => card('✉️', '{{admin.notify.title}}', '<p class="small muted">{{admin.notify.intro}}</p><div id="admnotify"><p class="muted">{{admin.panel.loading}}</p></div>'
      + errP + '<p class="small admok" role="status"></p><div class="row admntest"><button class="btn primary" type="button" id="admntest">{{admin.notify.test}}</button></div>', 'admnotifycard');
    async function loadNotify(){
      const sec = el.querySelector('.admnotifycard'), box = sec.querySelector('#admnotify'), okP = sec.querySelector('.admok');
      const say = (m, bad) => { okP.textContent = bad ? '' : m; sec.querySelector('.admerr').textContent = bad ? m : ''; };
      const name = k => EVN[k] || esc(k);
      const draw = d => { const floor = d.floor || [], mine = (d.allowed || []).filter(k => !floor.includes(k));
        box.innerHTML = (mine.length ? '<h3 class="sr-only">{{admin.notify.choose}}</h3><ul class="admnl">' + mine.map((k, i) => '<li class="admnr" data-ev="' + esc(k) + '"><span class="admnn" id="admnn-' + i + '">' + name(k) + '</span>'
            + '<div class="pwseg admnseg" role="group" aria-labelledby="admnn-' + i + '">' + NCH.map(([v, t]) => '<button type="button" data-nv="' + v + '" aria-pressed="' + ((d.ev || {})[k] === v || (!(d.ev || {})[k] && v === 'off')) + '">' + t + '</button>').join('') + '</div></li>').join('') + '</ul>' : '')
          + (floor.length ? '<h3 class="admnfh">{{admin.notify.floorHead}}</h3><ul class="admnl">' + floor.map(k => '<li class="admnr admnfloor" data-ev="' + esc(k) + '"><span class="admnn">' + name(k) + '</span><span class="chip">🔒 {{admin.notify.alwaysOn}}</span></li>').join('')
            + '</ul><p class="small muted admnwhy">{{admin.notify.floorWhy}}</p>' : '');
        box.querySelectorAll('.admnseg').forEach(g => g.querySelectorAll('[data-nv]').forEach(b => b.onclick = async () => {
          if (b.getAttribute('aria-pressed') === 'true') return;
          const was = g.querySelector('[aria-pressed="true"]'), pick = on => g.querySelectorAll('[data-nv]').forEach(x => x.setAttribute('aria-pressed', String(x === on)));
          pick(b); say('');
          try { await api('/api/admin/notify', { method: 'POST', body: { ev: { [g.closest('[data-ev]').dataset.ev]: b.dataset.nv } } }); say('{{plain:admin.notify.saved}}'); }
          catch (e) { pick(was); say((e && e.message) || '{{plain:admin.players.thatDidnTWork}}', true); } })); };
      try { draw(await api('/api/admin/notify')); } catch (e) { box.innerHTML = ''; say((e && e.message) || '{{plain:admin.players.thatDidnTWork}}', true); }
      const t = sec.querySelector('#admntest');
      t.onclick = async () => { t.disabled = true; say('');
        try { await api('/api/admin/notify/test', { method: 'POST' }); say('{{plain:admin.notify.testSent}}'); }
        catch (e) { say(e && e.status === 429 ? '{{plain:admin.notify.testMany}}' : (e && e.message) || '{{plain:admin.players.thatDidnTWork}}', true); }
        t.disabled = false; };
    }

    // ── 🎨 Art (#279, admins only) ─────────────────────────────────────────────────────────────────────────────
    // The art library (project doc claude/art-library.md): every SRD monster × the chosen pack, with its status (no
    // image, candidates, approved). A monster's page: its prompt (the generated one from /art-prompts.json, or the
    // one saved for it), the candidates side by side, each also shown as a round token at board sizes (120 and 40 px,
    // where the art has to read on a phone), Approve and Reject, and adding a picture by hand. Generate waits for the
    // provider (a later job). Pictures are fetched with the staff token and shown as data: images (the CSP allows no
    // blob:). Routes: server/pb_hooks/art.pb.js (JSON) and server/art_library.go (pictures).
    const ART = { packs: [], pack: '', mons: null, vars: {}, q: '', type: '', size: '', cr: '', st: '', shown: 50 };
    const artCard = () => '<section class="card" id="admart"><h2 class="sech"><span class="emo" aria-hidden="true">🎨</span>{{admin.art.title}}</h2>'
      + '<p class="small muted">{{admin.art.intro}}</p><div id="artbody"><p class="muted">{{admin.panel.loading}}</p></div></section>';
    const ST = { none: '{{admin.art.stNone}}', candidates: '{{admin.art.stCandidates}}', approved: '{{admin.art.stApproved}}' };
    const PST = { draft: '{{admin.art.pDraft}}', live: '{{admin.art.pLive}}', retired: '{{admin.art.pRetired}}' };
    const crNum = c => { const m = /^(\d+)\/(\d+)$/.exec(String(c)); return m ? m[1] / m[2] : Number(c) || 0; };
    const CRS = [['', '{{admin.art.anyCr}}'], ['0-1', 'CR 0–1'], ['2-4', 'CR 2–4'], ['5-10', 'CR 5–10'], ['11-30', 'CR 11+']];
    const baseType = t => String(t || '').split(' (')[0].replace(/^swarm of .*/i, 'swarm');
    const artBox = () => el.querySelector('#artbody');
    async function loadArt(){
      const box = artBox(); if (!box) return;
      try {
        if (!ART.mons) { const r = await fetch('/art-prompts.json', { credentials: 'omit' }); if (!r.ok) throw { message: '{{plain:admin.art.noPrompts}}' }; ART.mons = (await r.json()).prompts; }
        ART.packs = (await api('/api/admin/art/packs')).items;
        if (!ART.packs.some(p => p.id === ART.pack)) ART.pack = (ART.packs[0] || {}).id || '';
        await loadVars(); paintArtList();
      } catch (e) { box.innerHTML = errP; fail(box, e); }
    }
    async function loadVars(){ ART.vars = {}; if (!ART.pack) return; for (const v of (await api('/api/admin/art/variants?pack=' + encodeURIComponent(ART.pack))).items) ART.vars[v.monster] = v; }
    const curPack = () => ART.packs.find(p => p.id === ART.pack) || {};
    const opts = (list, cur) => list.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + t + '</option>').join('');
    function artRows(){
      const q = ART.q.trim().toLowerCase(), [lo, hi] = ART.cr ? ART.cr.split('-').map(Number) : [0, 99];
      return ART.mons.filter(m => (!q || m.n.toLowerCase().includes(q)) && (!ART.type || baseType(m.t) === ART.type) && (!ART.size || m.s === ART.size)
        && (!ART.cr || (crNum(m.cr) >= lo && crNum(m.cr) <= hi)) && (!ART.st || ((ART.vars[m.i] || {}).status || 'none') === ART.st));
    }
    function paintArtList(){
      const box = artBox(), p = curPack(), types = [...new Set(ART.mons.map(m => baseType(m.t)))].sort(), sizes = ['Tiny', 'Small', 'Medium', 'Medium or small', 'Large', 'Huge', 'Gargantuan'];
      const n = s => ART.mons.filter(m => ((ART.vars[m.i] || {}).status || 'none') === s).length;
      box.innerHTML = '<div class="artpack">'
        + '<label>{{admin.art.pack}} <select id="artpk">' + opts(ART.packs.map(x => [x.id, esc(x.name)]), ART.pack) + '</select></label>'
        + '<span class="chip artpst artpst-' + esc(p.status) + '">' + (PST[p.status] || '') + '</span>'
        + '<p class="small muted artsum">' + n('approved') + ' {{admin.art.sumApproved}}, ' + n('candidates') + ' {{admin.art.sumCandidates}}, ' + n('none') + ' {{admin.art.sumNone}}</p></div>'
        + '<details class="admfbn artedit"><summary>{{admin.art.packSettings}}</summary><form class="artpf" id="artpf">'
        + '<label>{{admin.art.packName}} <input name="name" maxlength="40" required value="' + esc(p.name) + '"></label>'
        + '<label>{{admin.art.packStyle}} <textarea name="style" rows="3" maxlength="1500">' + esc(p.style) + '</textarea></label>'
        + '<label>{{admin.art.packStatus}} <select name="status">' + opts(Object.entries(PST), p.status) + '</select></label>'
        + '<p class="small muted">{{admin.art.liveNote}}</p>' + errP
        + '<div class="row"><button class="btn primary">{{admin.art.savePack}}</button></div></form></details>'
        + '<details class="admfbn artedit"><summary>{{admin.art.addPack}}</summary><form class="artpf" id="artnf">'
        + '<label>{{admin.art.packName}} <input name="name" maxlength="40" required></label>'
        + '<label>{{admin.art.packCode}} <input name="slug" maxlength="30" required autocapitalize="none" autocomplete="off" spellcheck="false" pattern="[a-z0-9][a-z0-9\\-]*"></label>'
        + '<p class="small muted">{{admin.art.packCodeHint}}</p>' + errP
        + '<div class="row"><button class="btn primary">{{admin.art.addPackGo}}</button></div></form></details>'
        + '<div class="admfbbar artbar"><input type="search" id="artq" placeholder="{{attr:admin.art.search}}" aria-label="{{attr:admin.art.search}}" value="' + esc(ART.q) + '" enterkeyhint="search" autocomplete="off">'
        + '<select id="artty" aria-label="{{attr:admin.art.type}}">' + opts([['', '{{admin.art.anyType}}']].concat(types.map(t => [t, esc(t)])), ART.type) + '</select>'
        + '<select id="artsz" aria-label="{{attr:admin.art.size}}">' + opts([['', '{{admin.art.anySize}}']].concat(sizes.map(s => [s, s])), ART.size) + '</select>'
        + '<select id="artcr" aria-label="{{attr:admin.art.cr}}">' + opts(CRS, ART.cr) + '</select>'
        + '<select id="artst" aria-label="{{attr:admin.art.status}}">' + opts([['', '{{admin.art.anyStatus}}']].concat(Object.entries(ST)), ART.st) + '</select></div>'
        + '<ul class="artlist" id="artlist"></ul><div class="row" id="artmore" hidden><button class="btn small" type="button">{{admin.fb.more}}</button></div>';
      paintArtRows();
      box.querySelector('#artpk').onchange = async ev => { ART.pack = ev.target.value; ART.shown = 50; try { await loadVars(); } catch (e) { fail(box, e); } paintArtList(); };
      const keep = (id, k) => { const i = box.querySelector(id); i[i.tagName === 'INPUT' ? 'oninput' : 'onchange'] = () => { ART[k] = i.value; ART.shown = 50; paintArtRows(); }; };   // not both: a search's change (on blur) would redraw the list under the tap
      keep('#artq', 'q'); keep('#artty', 'type'); keep('#artsz', 'size'); keep('#artcr', 'cr'); keep('#artst', 'st');
      box.querySelector('#artmore button').onclick = () => { ART.shown += 50; paintArtRows(); };
      const pf = box.querySelector('#artpf');
      pf.onsubmit = async ev => { ev.preventDefault(); busy(pf, true);
        try { const r = await api('/api/admin/art/packs/' + encodeURIComponent(ART.pack), { method: 'POST', body: { name: pf.name.value, style: pf.style.value, status: pf.status.value } });
          ART.packs = ART.packs.map(x => x.id === r.item.id ? r.item : x); paintArtList(); }
        catch (e) { busy(pf, false); fail(pf, e); } };
      const nf = box.querySelector('#artnf');
      nf.onsubmit = async ev => { ev.preventDefault(); busy(nf, true);
        try { const r = await api('/api/admin/art/packs', { method: 'POST', body: { name: nf.name.value, slug: nf.slug.value, style: curPack().style || '' } });
          ART.packs.push(r.item); ART.pack = r.item.id; await loadVars(); paintArtList(); }
        catch (e) { busy(nf, false); fail(nf, e); } };
    }
    function paintArtRows(){
      const box = artBox(), rows = artRows(), list = box.querySelector('#artlist');
      list.innerHTML = rows.length ? rows.slice(0, ART.shown).map(m => { const v = ART.vars[m.i] || {}, st = Object.hasOwn(ST, v.status) ? v.status : 'none';   // only the fixed status words reach the page (review, #279)
        return '<li><button type="button" class="artrow" data-mon="' + esc(m.i) + '"><span class="artrn">' + esc(m.n) + '</span>'
          + '<span class="small muted artrm">' + esc(m.s) + ' ' + esc(m.t) + ', CR ' + esc(m.cr) + '</span>'
          + '<span class="chip artst artst-' + st + '">' + ST[st] + (st === 'candidates' ? ' (' + (Number(v.n) || 0) + ')' : '') + '</span></button></li>'; }).join('')
        : '<li class="muted">{{admin.fb.nothingHere}}</li>';
      box.querySelector('#artmore').hidden = rows.length <= ART.shown;
      list.querySelectorAll('[data-mon]').forEach(b => b.onclick = () => openMon(b.dataset.mon));
    }
    // one candidate picture as a data: URL (fetched with the staff token), kept while the page is open
    const artUrl = new Map();
    async function artPic(vid, name){
      const k = vid + '/' + name; if (artUrl.has(k)) return artUrl.get(k);
      const r = await fetch('/api/admin/art/file/' + encodeURIComponent(vid) + '/' + encodeURIComponent(name), { headers: { Authorization: saved().token }, credentials: 'omit' });
      if (!r.ok) throw 0; const blob = await r.blob();
      const u = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      artUrl.set(k, u); return u;
    }
    async function openMon(id, v){
      const box = artBox(), m = ART.mons.find(x => x.i === id); if (!m) return;
      if (!v) { box.innerHTML = '<p class="muted">{{admin.panel.loading}}</p>';
        try { v = (await api('/api/admin/art/variant/' + encodeURIComponent(ART.pack) + '/' + encodeURIComponent(id))).item; } catch (e) { box.innerHTML = errP; fail(box, e); return; } }
      if (!Object.hasOwn(ST, v.status)) v.status = 'none';   // only the fixed status words reach the page (review, #279)
      ART.vars[id] = { monster: id, status: v.status, n: v.candidates.length };
      const prompt = v.prompt || m.prompt;
      box.innerHTML = '<div class="row artback"><button class="btn small" type="button" id="artback"><span aria-hidden="true">←</span> {{admin.art.back}}</button></div>'
        + '<div class="artmh"><h3>' + esc(m.n) + '</h3><span class="chip artst artst-' + v.status + '">' + ST[v.status] + '</span></div>'
        + '<p class="small muted">' + esc(m.s) + ' ' + esc(m.t) + ', CR ' + esc(m.cr) + ' (' + esc(curPack().name) + ')</p>'
        + '<form class="artpf" id="artprf"><label>{{admin.art.prompt}} <textarea name="prompt" rows="5" maxlength="1500">' + esc(prompt) + '</textarea></label>'
        + '<p class="small muted">' + (v.prompt ? '{{admin.art.promptOwn}}' : '{{admin.art.promptGenerated}}') + '</p>' + errP
        + '<div class="row artprow">' + (v.prompt ? '<button class="btn small" type="button" id="artreset">{{admin.art.promptReset}}</button>' : '')
        + '<button class="btn small" type="button" disabled aria-describedby="artgenw">{{admin.art.generate}}</button>'
        + '<button class="btn primary">{{admin.art.savePrompt}}</button></div><p class="small muted" id="artgenw">{{admin.art.notConnected}}</p></form>'
        + '<h3 class="arth">{{admin.art.candidates}}</h3>'
        + (v.candidates.length ? '<ul class="artcands">' + v.candidates.map(n => '<li class="artcand' + (n === v.approved ? ' on' : '') + '" data-name="' + esc(n) + '">'
          + '<div class="artbig"><span class="admshotph" aria-hidden="true">🖼</span></div>'
          + '<div class="artproof" aria-hidden="true"><span class="tok t120"></span><span class="tok t40"></span><span class="small muted">{{admin.art.atTokenSize}}</span></div>'
          + (n === v.approved ? '<p class="small artapp">{{admin.art.isApproved}}</p>' : '')
          + '<div class="row"><button class="btn small" type="button" data-act="reject">{{admin.art.reject}}</button>'
          + (n === v.approved ? '' : '<button class="btn small primary" type="button" data-act="approve">{{admin.art.approve}}</button>') + '</div></li>').join('') + '</ul>'
          : '<p class="muted">{{admin.art.noCandidates}}</p>')
        + '<form class="artpf artup" id="artupf"><label>{{admin.art.addPicture}} <input type="file" name="file" accept="image/png,image/webp,image/jpeg"></label>'
        + '<p class="small muted">{{admin.art.addPictureHint}}</p>' + errP + '<div class="row"><button class="btn primary">{{admin.art.upload}}</button></div></form>';
      box.querySelector('#artback').onclick = () => paintArtList();
      const pr = box.querySelector('#artprf'), path = '/api/admin/art/variant/' + encodeURIComponent(ART.pack) + '/' + encodeURIComponent(id);
      const savePrompt = async text => { busy(pr, true); try { openMon(id, (await api(path, { method: 'POST', body: { prompt: text } })).item); } catch (e) { busy(pr, false); fail(pr, e); } };
      pr.onsubmit = ev => { ev.preventDefault(); const t = pr.prompt.value.trim(); savePrompt(t === m.prompt ? '' : t); };
      const rs = box.querySelector('#artreset'); if (rs) rs.onclick = () => savePrompt('');
      box.querySelectorAll('.artcand').forEach(async li => {
        li.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => { busy(li, true);
          try { openMon(id, (await api(path + '/' + b.dataset.act, { method: 'POST', body: { name: li.dataset.name } })).item); } catch (e) { busy(li, false); fail(box, e); } });
        try { const u = await artPic(v.id, li.dataset.name), img = '<img alt="" src="' + esc(u) + '">';
          li.querySelector('.artbig').innerHTML = img; li.querySelectorAll('.tok').forEach(t => { t.innerHTML = img; }); }
        catch (_) { li.querySelector('.admshotph').textContent = '⚠'; }
      });
      const uf = box.querySelector('#artupf');
      uf.onsubmit = async ev => { ev.preventDefault(); const f = uf.file.files[0], p = uf.querySelector('.admerr'); if (!f) { p.textContent = '{{plain:admin.art.pickFirst}}'; return; }
        busy(uf, true); const fd = new FormData(); fd.append('pack', ART.pack); fd.append('monster', id); fd.append('file', f);
        try { const r = await fetch('/api/admin/art/candidate', { method: 'POST', headers: { Authorization: saved().token }, body: fd, credentials: 'omit' });
          const d = await r.json().catch(() => null); if (!r.ok) throw { message: (d && d.message) || '{{plain:admin.players.thatDidnTWork}}' };
          openMon(id); }
        catch (e) { busy(uf, false); fail(uf, e); } };
    }
    // which screen: an invite link, signed out, the app still to set up, or the panel
    function paint(){
      const inv = /^#invite=([a-z0-9]{15})\.([A-Za-z0-9]{40})$/.exec(location.hash);
      if (inv && !saved()) return paintInvite(inv[1], inv[2]);
      const t = saved(); if (!t) return paintLogin();
      if (t.record.setup) return paintSetup();
      paintOpen();
    }
    paint();
  }

  // A small yes/no box in the page's style (no browser pop-ups), like the home page's: resolves true for yes;
  // Escape, Cancel or a tap outside is no. Focus starts on yes (or the code box) and goes back where it was.
  // withCode: the box also asks for a code from the authenticator app and resolves with it (false for no).
  function askYes(title, text, yes, withCode) {
    return new Promise(res => {
      const p = document.createElement('div'); p.className = 'donepop askpop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true');
      p.innerHTML = '<form class="donecard askcard"><b>' + esc(title) + '</b><span>' + esc(text) + '</span>'
        + (withCode ? '<label class="askcode">{{admin.signin.confirmWithApp}} <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required></label>' : '')
        + '<div class="row"><button class="btn" type="button" data-a="0">{{admin.panel.cancel}}</button>'
        + '<button class="btn primary" type="submit" data-a="1">' + esc(yes) + '</button></div></form>';
      const f = p.querySelector('form');
      let v = false; const close = window.popup(p, () => res(v)), end = x => { v = x; close(); };   // Tab stays inside, Escape is no, focus goes back (web/sw-register.js)
      f.onsubmit = e => { e.preventDefault(); end(withCode ? f.code.value.replace(/\D/g, '') || false : true); };
      p.onclick = e => { if (e.target.closest('[data-a="0"]') || e.target === p) end(false); };
      (withCode ? f.code : p.querySelector('[data-a="1"]')).focus();
    });
  }

  // ── Start (on /admin) ───────────────────────────────────────────────────────────────────────────────
  const el = document.getElementById('admin');
  if (el) mount(el);
})();
