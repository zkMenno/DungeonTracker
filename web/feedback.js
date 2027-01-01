// ── Feedback: report a bug, share an idea ──────────────────────────────────────────────────────────────────
// Loaded on every web app page (the shared <head> that tools/build.js writes). Any element with data-feedback opens
// a small dialog (🐞 Bug · 💡 Idea · 💬 Other, a text box, an optional reply email when signed out, and a tick box for
// page + device details). It posts straight to the PocketBase "feedback" collection
// (server/pb_migrations/1761800000_feedback.js): anyone may create, only staff and the superuser read.
// Screenshots (#188, Menno 14 Nov): signed in, a player may add up to 3 (📎 button, or a paste on a computer). Each is
// made smaller here first (at most 2,000 px on its longest side, a JPEG), and the note then goes to
// POST /api/feedback/shots (server/feedback_shots.go), which shrinks and re-draws them again with no metadata.
// Thumbnails are data: addresses (the CSP allows data: images, not blob:).
// Reporting a picture (#934, Menno 17 Dec: "reuse 🐞 Feedback"): openFeedback('report', {ref, label}) from a 🚩 Report
// entry (the board's menu, the handout viewer, the sheet's ☰ menu, a campaign card) opens the same dialog without the
// kind picker, with "Reporting: <label>" over the text box. The note goes as kind `report` with page `report:<ref>`
// (always: the details tick isn't shown); the server's feedback hook (server/pb_hooks/feedback.pb.js) adds the file's
// name and works out the picture and its owner for staff. The label only helps staff read the note.
// Defines window.openFeedback(kind, report), openDonate() and openInstall() (any [data-install] button); the engine's ☰ menu (src/engine/18 + 20) calls it too. Reads the PocketBase
// sign-in from localStorage, so it needs no PocketBase SDK and works on the sheet pages as well.
// No inline scripts or handlers (CSP); styles live in /feedback.css, added the first time the dialog opens.
(function () {
  // the three kinds: [value, emoji, label]
  const KINDS = [['bug', '🐞', '{{common.feedback.kindBug}}'], ['idea', '💡', '{{common.feedback.kindIdea}}'], ['other', '💬', '{{common.feedback.kindOther}}']];
  // the signed-in player's token and id, if any (PocketBase keeps them in localStorage under pocketbase_auth)
  const auth = () => { try { const a = JSON.parse(localStorage.getItem('pocketbase_auth') || 'null'); return a && a.token && a.record ? a : null; } catch (_) { return null; } };
  // the close button's ✕, drawn rather than typed: a × glyph sits off-centre in its circle in most fonts (#578)
  const X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  // feedback.css's content hash (?v=), filled in by tools/build.js (the same map as in web/sheet-boot.js)
  const ASSET_V = /*__ASSET_V__*/{}, V = ASSET_V['/feedback.css'] || '';
  // adds the dialog's stylesheet once, at its content-hash address
  const css = () => { if (document.getElementById('fbcss')) return;
    const l = document.createElement('link'); l.id = 'fbcss'; l.rel = 'stylesheet'; l.href = '/feedback.css' + (V ? '?v=' + V : ''); document.head.appendChild(l); };
  // Opens the dialog; kind ('bug' | 'idea' | 'other') preselects the kind; 'report' with {ref, label} reports a
  // picture (a ref as the server reads it: kind:id, at most one slash and a second id). Does nothing if it's already open.
  function openFeedback(kind, report) {
    css(); if (document.getElementById('fbpop')) return;
    const rep = kind === 'report' && report && /^[a-z]{3,8}:[A-Za-z0-9_-]{1,40}(\/[A-Za-z0-9_-]{1,40})?$/.test(report.ref || '') ? report : null;
    if (kind === 'report' && !rep) kind = 'other';
    const me = auth(), p = document.createElement('div');
    p.id = 'fbpop'; p.className = 'fbpop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-labelledby', 'fbtitle');
    p.innerHTML = `<form class="fbcard" novalidate>
      <button type="button" class="fbx" aria-label="{{attr:common.feedback.close}}">${X}</button>
      ${rep ? `<div class="fbhead"><h2 id="fbtitle">{{common.feedback.reportTitle}}</h2>
      <p class="fbsub">{{common.feedback.reportSub}}</p></div>
      <p class="fbwhat">{{common.feedback.reporting}} <b></b></p>` : `<div class="fbhead"><h2 id="fbtitle">{{common.feedback.feedback}}</h2>
      <p class="fbsub">{{common.feedback.foundABugOr}}</p></div>
      <p class="fbbeta"><span class="betatag">{{common.beta.tag}}</span> {{common.beta.feedback}}</p>
      <div class="fbkinds" role="radiogroup" aria-label="{{attr:common.feedback.whatIsIt}}">${KINDS.map(([k, e, t]) => `<button type="button" role="radio" data-kind="${k}" aria-checked="${k === (kind || 'bug')}"><span aria-hidden="true">${e}</span> ${t}</button>`).join('')}</div>`}
      <div class="fbfield"><label class="fblbl" for="fbtext">${rep ? '{{common.feedback.reportWhy}}' : '{{common.feedback.whatHappenedOrWhat}}'}</label>
      <textarea id="fbtext" rows="5" maxlength="4000" placeholder="${rep ? '{{attr:common.feedback.reportHint}}' : '{{attr:common.feedback.forABugWhat}}'}"></textarea></div>
      ${me ? `<div class="fbshots"><div class="fbshotrow"><button type="button" class="btn fbadd"><span aria-hidden="true">📎</span> {{common.feedback.addShots}}</button><input type="file" class="fbfile" accept="image/png,image/jpeg,image/webp" multiple hidden></div>
        <p class="fbshothint">{{common.feedback.shotsHint}}</p><ul class="fbthumbs" aria-label="{{attr:common.feedback.shotsList}}" hidden></ul></div>` : '<p class="fbshothint">{{common.feedback.shotsSignIn}}</p>'}
      ${me ? '' : '<div class="fbfield"><label class="fblbl" for="fbmail">{{common.feedback.yourEmail}} <span>{{common.feedback.optionalIfYouD}}</span></label><input id="fbmail" type="email" autocomplete="email" placeholder="you@example.com"></div>'}
      ${rep ? '' : '<label class="fbtick"><input type="checkbox" id="fbdev" checked> {{common.feedback.includeThisPageAnd}}</label>'}
      <p class="fberr" role="alert" hidden></p>
      <div class="fbrow"><button type="button" class="btn fbcancel">{{common.feedback.cancel}}</button><button type="submit" class="btn primary fbsend">{{common.feedback.send}}</button></div>
      <p class="fbmailto">{{common.feedback.orEmail}}</p>
    </form>`;
    if (rep) p.querySelector('.fbwhat b').textContent = String(rep.label || '').slice(0, 120) || '{{plain:common.feedback.reportPicture}}';   // as text, never HTML (R4)
    const close = window.popup(p);   // Tab stays inside, Escape closes, focus goes back on close (web/sw-register.js)
    // shows an error line under the form (empty text hides it)
    const err = t => { const e = p.querySelector('.fberr'); e.textContent = t || ''; e.hidden = !t; if (t) e.scrollIntoView({ block: 'nearest' }); };   // (Send stays in sight while the form scrolls)
    // Screenshots (signed in only): at most 3, each shrunk before it's kept; a thumbnail with a × per picture
    const shots = [], MAXSHOTS = 3;
    const paintShots = () => { const ul = p.querySelector('.fbthumbs'); if (!ul) return;
      ul.hidden = !shots.length; ul.innerHTML = shots.map((x, i) => '<li>' + (x.thumb ? '<img alt="" src="' + x.thumb + '">' : '<span class="fbnothumb" aria-hidden="true">🖼</span>')
        + '<button type="button" class="fbrm" data-rm="' + i + '" aria-label="{{attr:common.feedback.removeShot}} ' + (i + 1) + '">×</button></li>').join('');
      const add = p.querySelector('.fbadd'); if (add) add.disabled = shots.length >= MAXSHOTS; };
    const addShots = async files => {
      const pics = [...files].filter(f => /^image\//.test(f.type)); if (!pics.length) return false;
      const room = Math.max(0, MAXSHOTS - shots.length);
      for (const f of pics.slice(0, room)) { shots.push(await shrinkShot(f)); paintShots(); }
      err(pics.length > room ? '{{plain:common.feedback.threeAtMost}}' : '');   // last: the thumbnails would push it out of sight
      return true; };
    if (me) {
      const input = p.querySelector('.fbfile');
      p.querySelector('.fbadd').addEventListener('click', () => input.click());
      input.addEventListener('change', () => { addShots(input.files); input.value = ''; });
      // a paste anywhere in the dialog (a screenshot copied on a computer); text pastes into the box as usual
      p.addEventListener('paste', e => { const fs = e.clipboardData && e.clipboardData.files; if (fs && [...fs].some(f => /^image\//.test(f.type))) { e.preventDefault(); addShots(fs); } });
    }
    // clicks: the backdrop, × or Cancel close; a kind button becomes the checked one; × on a thumbnail removes it
    p.addEventListener('click', e => {
      if (e.target === p || e.target.closest('.fbx,.fbcancel')) return close();
      const rm = e.target.closest('[data-rm]'); if (rm) { shots.splice(Number(rm.dataset.rm), 1); paintShots(); err(''); const a = p.querySelector('.fbadd'); if (a) a.focus(); return; }
      const k = e.target.closest('[data-kind]'); if (k) pickKind(k);
    });
    // The kind is a radio group: only the checked one is in the Tab order, and ← → ↑ ↓ move the choice (QA 26 Nov, #19)
    const pickKind = k => p.querySelectorAll('[data-kind]').forEach(b => { const on = b === k; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    if (!rep) pickKind(p.querySelector('[data-kind][aria-checked="true"]') || p.querySelector('[data-kind]'));
    if (!rep) p.querySelector('.fbkinds').addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      const l = [...p.querySelectorAll('[data-kind]')], i = l.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault(); const n = l[(i + d + l.length) % l.length]; pickKind(n); n.focus();
    });
    // Sends it: the text is required; page and device only when ticked; a signed-in player is the author.
    // On success the card turns into a thank-you; on failure the button comes back with a reason (rate limit, offline).
    p.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const text = p.querySelector('#fbtext').value.trim(), mail = p.querySelector('#fbmail'), dev = !rep && p.querySelector('#fbdev').checked;
      if (text.length < 3) { p.querySelector('#fbtext').focus(); return err('{{plain:common.feedback.writeAFewWords}}'); }
      if (mail && mail.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.value.trim())) { mail.focus(); return err('{{plain:common.feedback.thatEmailDoesnT}}'); }
      const body = { kind: rep ? 'report' : (p.querySelector('[data-kind][aria-checked="true"]') || {}).dataset.kind || 'other', text,
        contact: mail ? mail.value.trim() : '', page: rep ? 'report:' + rep.ref : dev ? location.pathname.slice(0, 300) : '',
        device: dev ? (navigator.userAgent.slice(0, 220) + ', ' + innerWidth + '×' + innerHeight + ', ' + (document.documentElement.getAttribute('data-skin') || 'pirate')).slice(0, 300) : '',
        author: me ? me.record.id : '' };
      const send = p.querySelector('.fbsend'); send.disabled = true; err('');
      // One press, one note (#1207, sw-register.js onceSend). There is no PocketBase client here, so its sender is fetch, a
      // refusal thrown with its status and answer. Without screenshots the page makes the note's id: the records API then
      // refuses the page's own second send of it, which means the first one is in.
      const pics = !!(me && shots.length), to = { send: async (path, o) => { const form = o.body instanceof FormData;
        const r = await fetch(path, { method: o.method, signal: o.signal, headers: Object.assign(form ? {} : { 'content-type': 'application/json' }, me ? { Authorization: me.token } : {}), body: form ? o.body : JSON.stringify(o.body) });
        if (!r.ok) throw Object.assign(new Error(), { status: r.status, response: await r.json().catch(() => ({})) }); } };
      try {
        if (pics) {   // with screenshots: one multipart post to the Go route, which sets the author itself
          const fd = new FormData(); for (const k of ['kind', 'text', 'page', 'device']) fd.append(k, body[k]);
          shots.forEach((x, i) => fd.append('shot', x.blob, 'screenshot-' + (i + 1) + '.jpg'));
          await window.onceSend(to, '/api/feedback/shots', fd);
        } else await window.onceSend(to, '/api/collections/feedback/records', Object.assign(body, { id: window.onceKey(15) }))
          .catch(x => { if (!(x.unsure && x.status === 400 && ((x.response || {}).data || {}).id)) throw x; });
        p.querySelector('.fbcard').innerHTML = '<span class="fbtick-big" aria-hidden="true">✓</span><h2>{{common.feedback.thankYou}}</h2><p class="fbsub">{{common.feedback.yourMessageIsIn}} ' + (body.contact || me ? '{{common.feedback.ifAReplyHelps}}' : '') + '</p><div class="fbrow"><button type="button" class="btn primary fbx2">{{common.feedback.close2}}</button></div>';
        p.querySelector('.fbx2').addEventListener('click', close); p.querySelector('.fbx2').focus();
      } catch (x) {
        // no status: offline, so the message never got through; said in words instead of the browser's own error text. An
        // expired login says so (QA 26 Nov, #19); the screenshot route's own reasons are shown as they are
        send.disabled = false;
        err(x.unsure ? '{{plain:common.feedback.unsure}}' : !x.status ? (navigator.onLine ? '{{plain:common.feedback.cantReach}}' : '{{plain:common.feedback.youReOfflineTry}}')
          : x.status === 401 && me ? '{{plain:common.feedback.signInAgain}}' : pics && x.status !== 500 && x.response.message || (x.status === 429 ? '{{plain:common.feedback.thatSALot}}'
          : navigator.onLine ? '{{plain:common.feedback.couldnTSendThat}}' : '{{plain:common.feedback.youReOfflineTry}}'));
      }
    });
    // not when the player is in the form already: their email would go on in the message (#1308)
    setTimeout(() => { if (!p.contains(document.activeElement)) p.querySelector('#fbtext').focus(); }, 50);
  }
  window.openFeedback = openFeedback;
  // shrinkShot: a screenshot made smaller before it's sent: at most 2,000 px on its longest side (as the server keeps
  // it), on white, as a JPEG, plus a small thumbnail for the dialog. A file the browser can't draw (some HEIC photos)
  // is kept as it is, without a thumbnail, and the server says why it's refused.
  async function shrinkShot(file) {
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const draw = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h); return c; };
      const big = draw(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
      const t = Math.min(1, 160 / Math.max(bmp.width, bmp.height)), thumb = draw(Math.max(1, Math.round(bmp.width * t)), Math.max(1, Math.round(bmp.height * t))).toDataURL('image/jpeg', 0.7);
      bmp.close && bmp.close();
      const blob = await new Promise(res => big.toBlob(res, 'image/jpeg', 0.9));
      if (blob && blob.size) return { blob, thumb };
    } catch (_) {}
    return { blob: file, thumb: '' };
  }

  // ── Support: one small dialog with every way to chip in ───────────────────────────────────────────────────
  // Any [data-donate] link (footer, home menu and coffee card, the sheet's ☰ menu) opens it; the link itself points at
  // Buy Me a Coffee, so with scripts off (or a cmd/ctrl-click) it still works. Big choices, each opening in a new tab:
  // Patreon (monthly; hidden while common.support.patreon is empty) and Buy Me a Coffee (card, Apple Pay, Google Pay:
  // works for anyone). PayPal and Revolut went for Patreon (#647, 3 Dec). The addresses are texts (common.support.*), so
  // they can be changed in the text editor; an empty one drops its button, and "Pick whatever's easiest" shows only
  // when there are two. Same card and
  // backdrop as the feedback dialog (.fbpop/.fbcard), its own .dn* classes in /feedback.css.
  const WAYS = [['{{attr:common.support.patreon}}', '🛡️', '{{common.donate.patreon}}', '{{common.donate.patreonSub}}'],
    ['{{attr:common.support.url}}', '☕', '{{common.donate.coffee}}', '{{common.donate.coffeeSub}}', '{{common.donate.coffeeSub2}}']].filter(w => /^https:\/\//.test(w[0]));
  function openDonate() {
    css(); if (document.getElementById('dnpop')) return;
    const p = document.createElement('div');
    p.id = 'dnpop'; p.className = 'fbpop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-labelledby', 'dntitle');
    p.innerHTML = `<div class="fbcard dncard">
      <button type="button" class="fbx" aria-label="{{attr:common.donate.close}}">${X}</button>
      <h2 id="dntitle">{{common.donate.title}}</h2>
      <p class="fbsub">{{common.donate.text}}</p>
      ${WAYS.length > 1 ? '<p class="fbsub">{{common.donate.pick}}</p>' : ''}
      <div class="dnlist">${WAYS.map(([href, e, t, sub, sub2]) => `<a class="dnway" href="${href}" target="_blank" rel="noopener"><span class="dnico" aria-hidden="true">${e}</span><span class="dntxt"><b>${t}</b><span>${sub}</span>${sub2 ? `<span>${sub2}</span>` : ''}</span><span class="dngo" aria-hidden="true">→</span></a>`).join('')}</div>
      <p class="dnthanks">{{common.donate.thanks}}</p></div>`;
    const close = window.popup(p);   // Tab stays inside, Escape closes, focus goes back on close
    // the backdrop and × close; choosing a way opens it in a new tab and closes the dialog
    p.addEventListener('click', e => { if (e.target === p || e.target.closest('.fbx')) return close(); if (e.target.closest('.dnway')) setTimeout(close, 150); });
    setTimeout(() => { const a = p.querySelector('.dnway'); if (a) a.focus(); }, 50);
  }
  window.openDonate = openDonate;

  // ── Add to home screen ──────────────────────────────────────────────────────────────────────────────────────
  // Any [data-install] button (the home page's ☰ menu, the sheet's ☰ menu). Where the browser has its own install box
  // (window.installEvt, web/sw-register.js) that box opens straight away (Brave too: it's Chromium; its
  // "This app cannot be installed" was the manifest landing in <body>, fixed in tools/build.js). Otherwise a small dialog shows the taps for the browser in use (#98, 12 Nov; window.installWhich
  // picks it): a note first where that browser can't make a real app (Brave on iPhone, iOS before 16.4, Firefox on a computer),
  // then its steps. The intro only promises "opens without the address bar" where that's true (ONLY_SHORTCUT below).
  // Next to the heading: the site's d20 drawn in brass inside a rounded brass outline, no dark tile (Menno, 12 Nov).
  const T = {   // [note or '', steps]
    ios: ['', ['{{common.install.ios1}}', '{{common.install.ios2}}']],
    iosBrave: ['{{common.install.iosBrave}}', ['{{common.install.ios1}}', '{{common.install.ios2}}']],
    iosOld: ['{{common.install.iosOld}}', ['{{common.install.ios1}}', '{{common.install.ios2}}']],
    iosChrome: ['', ['{{common.install.iosChrome1}}', '{{common.install.ios2}}']],
    iosOther: ['', ['{{common.install.iosOther1}}', '{{common.install.ios2}}']],
    androidChrome: ['', ['{{common.install.chrome1}}', '{{common.install.chrome2}}']],
    androidEdge: ['', ['{{common.install.edge1}}', '{{common.install.edge2}}']],
    samsung: ['', ['{{common.install.samsung1}}', '{{common.install.samsung2}}']],
    androidFirefox: ['', ['{{common.install.firefox1}}', '{{common.install.firefox2}}']],
    androidBrave: ['', ['{{common.install.chrome1}}', '{{common.install.chrome2}}']],   // Chromium: Chrome's taps
    android: ['', ['{{common.install.android1}}', '{{common.install.android2}}']],
    macSafari: ['', ['{{common.install.mac1}}', '{{common.install.mac2}}']],
    desktopFirefox: ['{{common.install.firefoxDesk}}', ['{{common.install.desktop2}}']],
    desktop: ['', ['{{common.install.desktop1}}', '{{common.install.desktop2}}']] };
  const ONLY_SHORTCUT = /^(?:iosBrave|iosOld|android|desktopFirefox)$/;   // no app window there (or not sure)
  async function openInstall() {
    if (window.installEvt) { const ev = window.installEvt; window.installEvt = null; try { await ev.prompt(); } catch (_) {} return; }
    css(); if (document.getElementById('inpop')) return;
    const kind = window.installWhich ? window.installWhich(navigator.userAgent, { brave: !!navigator.brave, touch: navigator.maxTouchPoints || 0 }) : 'desktop';
    const [note, list] = T[kind] || T.desktop, steps = list.map(t => '<li>' + t + '</li>').join('');
    const p = document.createElement('div');
    p.id = 'inpop'; p.className = 'fbpop'; p.dataset.kind = kind; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-labelledby', 'intitle');
    p.innerHTML = `<div class="fbcard incard">
      <button type="button" class="fbx" aria-label="{{attr:common.install.close}}">${X}</button>
      <div class="inhead"><span class="inlogo" aria-hidden="true"><svg viewBox="0 0 100 100"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><polygon points="50,4 91,27 91,73 50,96 9,73 9,27"/><polygon points="50,25 74,66 26,66"/><path d="M50 4 50 25M9 27 50 25 91 27M9 27 26 66M91 27 74 66M9 73 26 66M91 73 74 66M50 96 26 66M50 96 74 66"/></g></svg></span><h2 id="intitle">{{common.install.title}}</h2></div>
      <p class="fbsub">{{common.install.text}}${ONLY_SHORTCUT.test(kind) ? '' : ' {{common.install.textApp}}'}</p>${note ? '<p class="fbsub innote">' + note + '</p>' : ''}
      <ol class="insteps">${steps}</ol>${kind === 'ios' ? '<p class="fbsub">{{common.install.iosBraveHint}}</p>' : ''}
      <div class="fbrow"><button type="button" class="btn primary inok">{{common.install.ok}}</button></div></div>`;
    const close = window.popup(p);
    p.addEventListener('click', e => { if (e.target === p || e.target.closest('.fbx,.inok')) close(); });
    setTimeout(() => { const b = p.querySelector('.inok'); if (b) b.focus(); }, 50);
  }
  window.openInstall = openInstall;
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-install]'); if (t) { e.preventDefault(); openInstall(); } });

  // ── Privacy & terms: the sign-in services that are switched on ─────────────────────────────────────────────
  // The page's "Signing in with another account" line (src/legal.html .oauthli) only applies while a service like
  // Google is on (PocketBase dashboard → users → OAuth2), so it asks the server which ones are, names them, and shows
  // the line; with none on (or no answer) it stays hidden. The names are written as text, never as HTML.
  const oli = document.querySelector('.oauthli');
  if (oli) fetch('/api/collections/users/auth-methods').then(r => r.ok ? r.json() : null).then(m => {
    const ps = m && m.oauth2 && m.oauth2.enabled && m.oauth2.providers || [];
    if (!ps.length) return;
    oli.querySelector('.oauthnames').textContent = ps.map(p => p.displayName || p.name).join(', '); oli.hidden = false;
  }).catch(() => {});
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-donate]');
    if (t && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.button) { e.preventDefault(); openDonate(); } });
  // any [data-feedback] link or button opens it, with its value as the kind (footer, Account tab)
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-feedback]'); if (t) { e.preventDefault(); openFeedback(t.dataset.feedback || 'bug'); } });
})();
