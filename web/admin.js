// Site admin page (/admin.html, built from src/admin.html), for admins and moderators: the home page's ☰ menu links
// here when GET /api/admin/me says so. Signed out → sign in and come back; anyone else gets a short "not for you" card.
// Locked until an emailed 6-digit code: /api/admin/code sends it, /api/admin/unlock swaps it for a 30-minute token
// (server/pb_hooks/admin.pb.js). The token is kept in sessionStorage (this browser tab only) and sent as
// X-Admin-Token. Unlocked, the tab shows: Players (find a player, help one who can't get in, hand out roles), site
// numbers, the feedback inbox, and for admins also the admin log, recording links for the try-out characters and
// links to the dashboard, staging and the deploys. Moderators see Players (without the admin-only actions), the
// numbers and the inbox; the server checks every action again (server/pb_hooks/admin.pb.js).
// No inline scripts or handlers (CSP): everything is bound here. Styles: web/admin.css.
(() => {
  const KEY = 'dt-admin';
  // ── Small helpers ──────────────────────────────────────────────────────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // the saved unlock {token, until}, or null when missing or past its time
  const saved = () => { try { const t = JSON.parse(sessionStorage.getItem(KEY)); return t && t.until > Date.now() ? t : null; } catch (_) { return null; } };
  const keep = t => { try { t ? sessionStorage.setItem(KEY, JSON.stringify(t)) : sessionStorage.removeItem(KEY); } catch (_) {} };
  // "23 Oct, 14:05"
  const when = iso => { const d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

  // The try-out characters, with what each shows off best (for the front-page videos)
  const TRIALS = [
    { c: 'brute', name: 'Torgan Ironvow', what: '{{admin.panel.goliathBarbarianPaladinRage}}' },
    { c: 'mage', name: 'Vexa Emberscale', what: '{{admin.panel.warlockSpellsSlotsEldritch}}' }];

  // opt: { askYes(title, text, yes) → Promise<bool> (web/index.js), role: "admin" | "moderator" }
  function mount(el, pb, opt){
    opt = opt || {}; const ADMIN = opt.role !== 'moderator';
    const ask = opt.askYes || (async () => true);
    // a request to an admin route with the unlock token; a 403 locks the tab again
    const api = async (path, opt) => {
      const t = saved(); opt = Object.assign({ method: 'GET' }, opt || {});
      opt.headers = Object.assign({}, opt.headers, t ? { 'X-Admin-Token': t.token } : {});
      try { return await pb.send(path, opt); }
      catch (e) { if (e && e.status === 403) { keep(null); paint(); } throw e; }
    };

    // ── Locked: ask for a code, then unlock ─────────────────────────────────────────────────────────────────
    function paintLocked(sent, err){
      el.innerHTML = '<section class="card admlock"><h2 class="sech"><span class="emo" aria-hidden="true">🔒</span>{{admin.panel.locked}}</h2>'
        + '<p>{{admin.panel.thisTabIsLocked}}</p>'
        + (sent ? '<form class="admcode"><label class="eyebrow" for="admcode">{{admin.panel.codeSentTo email=' + esc(sent) + '}}</label><div class="row"><input id="admcode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 digits" required><button class="btn primary">{{admin.panel.unlock}}</button></div></form>'
          : '<div class="row"><button class="btn primary" id="admsend" type="button">{{admin.panel.emailMeACode}}</button></div>')
        + '<p class="small admerr" role="alert">' + esc(err || '') + '</p></section>';
      const s = el.querySelector('#admsend');
      if (s) s.onclick = async () => { s.disabled = true;
        try { const r = await pb.send('/api/admin/code', { method: 'POST' }); paintLocked(r.sent); el.querySelector('#admcode').focus(); }
        catch (e) { paintLocked(null, (e && e.message) || '{{admin.panel.couldnTSendThe}}'); } };
      const f = el.querySelector('.admcode');
      if (f) f.onsubmit = async ev => { ev.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
        try { keep(await pb.send('/api/admin/unlock', { method: 'POST', body: { code: f.querySelector('input').value } })); paint(); }
        catch (e) { paintLocked(sent, (e && e.message) || '{{admin.panel.thatDidnTWork}}'); } };
    }

    // ── Unlocked: the admin cards ──────────────────────────────────────────────────────────────────────────
    async function paintOpen(){
      const t = saved(), mins = Math.max(1, Math.round((t.until - Date.now()) / 60000));
      el.innerHTML = '<section class="card admhead"><div class="cardhead"><h2 class="sech"><span class="emo" aria-hidden="true">🔓</span>{{admin.panel.unlocked}}</h2><button class="btn small" id="admlock" type="button">{{admin.panel.lockNow}}</button></div>'
        + '<p class="small muted">' + (mins === 1 ? '{{admin.panel.unlockedOne n=' + mins + '}}' : '{{admin.panel.unlockedMany n=' + mins + '}}') + '</p></section>'
        + playersCard() + '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">📊</span>{{admin.panel.numbers}}</h2><div id="admnums" class="admnums"><p class="muted">{{admin.panel.loading}}</p></div></section>'
        + '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🐞</span>{{admin.panel.feedback}}</h2><div id="admfb"><p class="muted">{{admin.panel.loading}}</p></div></section>'
        + (ADMIN ? logCard() + recordCard() + linksCard() : '');
      bindPlayers(); if (ADMIN) bindLog();
      el.querySelector('#admlock').onclick = async () => { try { await pb.send('/api/admin/lock', { method: 'POST' }); } catch (_) {} keep(null); paint(); };
      let o; try { o = await api('/api/admin/overview'); } catch (e) { if (saved()) el.querySelector('#admnums').innerHTML = '<p>{{admin.panel.couldnTLoad error=' + esc(e && e.message) + '}}</p>'; return; }
      const c = o.counts || {}, N = [['{{admin.panel.accounts}}', c.users], ['{{admin.panel.verifiedEmails}}', c.verified], ['{{admin.panel.newThisWeek}}', c.newUsers7d], ['{{admin.panel.characters}}', c.characters],
        ['{{admin.panel.sharedWithParty}}', c.sharedParty], ['{{admin.panel.sharedWithAll}}', c.sharedAll], ['{{admin.panel.notes}}', c.notes], ['{{admin.panel.feedback}}', c.feedback]];
      el.querySelector('#admnums').innerHTML = N.map(([k, v]) => '<div class="admnum"><b class="num">' + (v == null ? '–' : v) + '</b><span>' + k + '</span></div>').join('');
      paintFeedback(o.feedback || []);
    }
    // the feedback inbox: newest first, each with a Done button that deletes it
    function paintFeedback(list){
      const box = el.querySelector('#admfb'); if (!box) return;
      const KIND = { bug: '{{admin.panel.bug}}', idea: '{{admin.panel.idea}}', other: '{{admin.panel.other}}' };
      box.innerHTML = list.length ? list.map(f => '<article class="admfbi" data-id="' + esc(f.id) + '"><div class="admfbh"><span class="chip">' + (KIND[f.kind] || esc(f.kind)) + '</span>'
          + '<span class="small muted">' + esc(when(f.created)) + (f.by ? ' · ' + esc(f.by) : '') + (f.page ? ' · ' + esc(f.page) : '') + '</span>'
          + '<button class="btn small" type="button" data-done="' + esc(f.id) + '">{{admin.panel.done}}</button></div>'
          + '<p class="admfbt">' + esc(f.text) + '</p>'
          + (f.contact ? '<p class="small">{{admin.panel.replyTo}} <a href="mailto:' + esc(f.contact) + '">' + esc(f.contact) + '</a></p>' : '')
          + (f.device ? '<p class="small muted">' + esc(f.device) + '</p>' : '') + '</article>').join('')
        : '<p class="muted">{{admin.panel.inboxEmptyNothingNew}}</p>';
      box.querySelectorAll('[data-done]').forEach(b => b.onclick = async () => { b.disabled = true;
        try { await api('/api/admin/feedback/' + encodeURIComponent(b.dataset.done), { method: 'DELETE' }); b.closest('.admfbi').remove(); if (!box.querySelector('.admfbi')) paintFeedback([]); }
        catch (_) { b.disabled = false; } });
    }
    // Recording the try-out characters for the front-page videos
    const recordCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">🎬</span>{{admin.panel.recordTheTryOut}}</h2>'
      + '<p>{{admin.panel.recordingModeOpensA}}</p>'
      + '<div class="admrec">' + TRIALS.map(t => '<div class="admrecr"><div><b>' + esc(t.name) + '</b><span class="small muted">' + esc(t.what) + '</span></div>'
        + '<div class="row"><a class="btn primary" href="/try.html?c=' + t.c + '&amp;rec=1&amp;fresh=1" target="_blank" rel="noopener">{{admin.panel.record}}</a><a class="btn" href="/try.html?c=' + t.c + '" target="_blank" rel="noopener">{{admin.panel.asVisitorsSeeIt}}</a></div></div>').join('') + '</div>'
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
    const ROLE = { admin: '{{admin.players.roleAdmin}}', moderator: '{{admin.players.roleModerator}}', '': '{{admin.players.rolePlayer}}' };
    const playersCard = () => '<section class="card"><h2 class="sech"><span class="emo" aria-hidden="true">👥</span>{{admin.players.players}}</h2>'
      + '<form class="admfind" role="search"><input type="search" name="q" maxlength="100" autocomplete="off" aria-label="{{attr:admin.players.nameOrEmail}}" placeholder="{{attr:admin.players.nameOrEmail}}">'
      + '<button class="btn primary" type="submit">{{admin.players.search}}</button></form>'
      + '<div id="admusers" aria-live="polite"></div><p class="small admerr" id="admuerr" role="alert"></p></section>';
    let last = { q: '', page: 0 };
    function bindPlayers(){
      const f = el.querySelector('.admfind');
      f.onsubmit = ev => { ev.preventDefault(); list(f.q.value.trim(), 0); };
      list('', 0);
    }
    const uerr = m => { const p = el.querySelector('#admuerr'); if (p) p.textContent = m || ''; };
    // one page of players (25), newest first
    async function list(q, page){
      last = { q, page }; uerr(''); const box = el.querySelector('#admusers'); if (!box) return;
      let d; try { d = await api('/api/admin/users?q=' + encodeURIComponent(q) + '&page=' + page); } catch (e) { uerr((e && e.message) || '{{admin.players.couldnTLoad}}'); return; }
      box.innerHTML = (d.items.length ? '<ul class="admusers">' + d.items.map(u => '<li><button class="admu" type="button" data-u="' + esc(u.id) + '">'
          + '<span class="admun"><b>' + esc(u.username || '–') + '</b>' + (u.role ? '<span class="chip">' + ROLE[u.role] + '</span>' : '') + '</span>'
          + '<span class="small muted">' + esc(u.email) + '</span>'
          + '<span class="small muted">' + (u.characters === 1 ? '{{admin.players.oneCharacter}}' : '{{admin.players.characters n=' + u.characters + '}}') + ' · ' + esc(day(u.created))
          + (u.verified ? '' : ' · {{admin.players.unverified}}') + '</span></button></li>').join('') + '</ul>'
        : '<p class="muted">' + (q ? '{{admin.players.noMatch}}' : '{{admin.players.noPlayersYet}}') + '</p>')
        + (page || d.more ? '<div class="row admpage">' + (page ? '<button class="btn small" type="button" data-pg="-1">{{admin.players.newer}}</button>' : '')
          + (d.more ? '<button class="btn small" type="button" data-pg="1">{{admin.players.older}}</button>' : '') + '</div>' : '');
      box.querySelectorAll('[data-u]').forEach(b => b.onclick = () => detail(b.dataset.u));
      box.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => list(q, page + Number(b.dataset.pg)));
    }
    // "23 Oct 2026"
    const day = iso => { const d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
    const SHARE = { private: '{{admin.players.private}}', party: '{{admin.players.party}}', public: '{{admin.players.everyone}}' };
    // one player: facts, characters and what can be done for them
    async function detail(id){
      uerr(''); const box = el.querySelector('#admusers'); if (!box) return;
      let u; try { u = await api('/api/admin/users/' + encodeURIComponent(id)); } catch (e) { uerr((e && e.message) || '{{admin.players.couldnTLoad}}'); return; }
      const may = ADMIN || !u.role, ways = [u.pw ? '{{admin.players.password}}' : '', '{{admin.players.emailedCodes}}'].concat(u.social.map(esc)).filter(Boolean).join(', ');
      const fact = (k, v) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>';
      box.innerHTML = '<div class="admud"><div class="row admback"><button class="btn small" type="button" data-back>{{admin.players.backToTheList}}</button></div>'
        + '<h3>' + esc(u.username || '–') + (u.role ? ' <span class="chip">' + ROLE[u.role] + '</span>' : '') + '</h3>'
        + '<dl class="admfacts">' + fact('{{admin.players.email}}', esc(u.email) + (u.verified ? '' : ' <span class="small muted">({{admin.players.unverified}})</span>'))
        + fact('{{admin.players.joined}}', esc(day(u.created))) + fact('{{admin.players.signsInWith}}', ways) + '</dl>'
        + '<h4>' + (u.characters.length === 1 ? '{{admin.players.oneCharacter}}' : '{{admin.players.characters n=' + u.characters.length + '}}') + '</h4>'
        + (u.characters.length ? '<ul class="admchars">' + u.characters.map(c => '<li><b>' + esc(c.name || '–') + '</b> <span class="small muted">' + SHARE[c.visibility || 'private']
          + (c.verified ? ' · {{admin.players.verifiedOwner}}' : '') + ' · ' + esc(day(c.updated)) + '</span></li>').join('') + '</ul>' : '')
        + (u.self ? '<p class="small muted">{{admin.players.thisIsYou}}</p>' : !may ? '<p class="small muted">{{admin.players.onlyAnAdmin}}</p>'
          : '<h4>{{admin.players.helpThemIn}}</h4><p class="small muted">{{admin.players.helpTip}}</p>'
          + act('limits', '{{admin.players.letANewCode}}', '{{admin.players.letANewCodeWhy}}')
          + act('logout', '{{admin.players.signOutEverywhere}}', '{{admin.players.signOutEverywhereWhy}}')
          + (ADMIN && u.pw ? act('remove-password', '{{admin.players.removePassword}}', '{{admin.players.removePasswordWhy}}') : '')
          + (ADMIN ? '<form class="admact admemail"><div><b>{{admin.players.moveToNewEmail}}</b><span class="small muted">{{admin.players.moveToNewEmailWhy}}</span></div>'
            + '<div class="row"><input type="email" name="email" maxlength="200" required autocomplete="off" aria-label="{{attr:admin.players.newEmail}}" placeholder="{{attr:admin.players.newEmail}}"><button class="btn" type="submit">{{admin.players.move}}</button></div></form>'
            + '<form class="admact admrole"><div><b>{{admin.players.role}}</b><span class="small muted">{{admin.players.roleWhy}}</span></div>'
            + '<div class="row"><select name="role" aria-label="{{attr:admin.players.role}}">' + ['', 'moderator', 'admin'].map(r => '<option value="' + r + '"' + (r === u.role ? ' selected' : '') + '>' + ROLE[r] + '</option>').join('') + '</select>'
            + '<button class="btn" type="submit">{{admin.players.save}}</button></div></form>' : ''))
        + '<p class="small admok" role="status"></p></div>';
      box.querySelector('[data-back]').onclick = () => list(last.q, last.page);
      const ok = m => { const p = box.querySelector('.admok'); if (p) p.textContent = m; };
      // runs one action after a yes, then shows the player again
      const run = async (action, body, title, text, yes, done) => {
        if (!await ask(title, text, yes)) return;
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
      const fe = box.querySelector('.admemail');
      if (fe) fe.onsubmit = ev => { ev.preventDefault(); const to = fe.email.value.trim();
        run('email', { email: to }, '{{plain:admin.players.askEmail}}', '{{plain:admin.players.askEmailText email=' + to + '}}', '{{plain:admin.players.move}}', '{{plain:admin.players.doneEmail}}'); };
      const fr = box.querySelector('.admrole');
      if (fr) fr.onsubmit = ev => { ev.preventDefault(); const r = fr.role.value; if (r === u.role) return;
        run('role', { role: r }, '{{plain:admin.players.askRole}}', (r === 'admin' ? '{{plain:admin.players.askRoleAdmin name=' + nm + '}}' : r === 'moderator' ? '{{plain:admin.players.askRoleMod name=' + nm + '}}' : '{{plain:admin.players.askRolePlayer name=' + nm + '}}'),
          '{{plain:admin.players.save}}', '{{plain:admin.players.doneRole}}'); };
    }
    // one action row: what it is, why you'd use it, and its button (on the right)
    const act = (a, t, why) => '<div class="admact"><div><b>' + t + '</b><span class="small muted">' + why + '</span></div><div class="row"><button class="btn" type="button" data-do="' + a + '">' + t + '</button></div></div>';

    // ── Admin log (admins) ───────────────────────────────────────────────────────────────────────────────
    const ACT = { logout: '{{admin.log.logout}}', limits: '{{admin.log.limits}}', 'remove-password': '{{admin.log.removePassword}}', email: '{{admin.log.email}}', role: '{{admin.log.role}}', feedback: '{{admin.log.feedback}}', unlock: '{{admin.log.unlock}}' };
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

    function paint(){ if (saved()) paintOpen(); else paintLocked(); }
    paint();
  }
  window.SiteAdmin = { mount };

  // A small yes/no box in the page's style (no browser pop-ups), like the home page's: resolves true for yes;
  // Escape, Cancel or a tap outside is no. Focus starts on yes and goes back where it was.
  function askYes(title, text, yes) {
    return new Promise(res => {
      const back = document.activeElement, p = document.createElement('div'); p.className = 'donepop askpop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true');
      p.innerHTML = '<div class="donecard askcard"><b>' + esc(title) + '</b><span>' + esc(text) + '</span><div class="row"><button class="btn" type="button" data-a="0">{{admin.panel.cancel}}</button>'
        + '<button class="btn primary" type="button" data-a="1">' + esc(yes) + '</button></div></div>';
      const end = v => { p.classList.remove('show'); setTimeout(() => p.remove(), 200); document.removeEventListener('keydown', key); if (back && back.focus) back.focus(); res(v); };
      const key = e => { if (e.key === 'Escape') end(false);
        if (e.key === 'Tab') { const b = [...p.querySelectorAll('button')], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); } };
      p.onclick = e => { const b = e.target.closest('[data-a]'); if (b) end(b.dataset.a === '1'); else if (e.target === p) end(false); };
      document.addEventListener('keydown', key); document.body.appendChild(p); requestAnimationFrame(() => p.classList.add('show')); p.querySelector('[data-a="1"]').focus();
    });
  }

  // ── Start (on /admin.html) ───────────────────────────────────────────────────────────────────────────────
  const el = document.getElementById('admin');
  if (el && window.PocketBase) (async () => {
    const pb = new PocketBase(location.origin), toSignIn = () => { location.href = '/?next=' + encodeURIComponent('/admin.html'); };
    if (!pb.authStore.isValid) return toSignIn();
    let me; try { me = await pb.send('/api/admin/me', {}); }
    catch (e) { if (e && e.status === 401) { pb.authStore.clear(); return toSignIn(); }
      el.innerHTML = '<section class="card"><p>{{admin.panel.couldnTReach}}</p></section>'; return; }
    if (!me || me.admin !== true) { el.innerHTML = '<section class="card"><p>{{admin.panel.notForYou}}</p><div class="row"><a class="btn primary" href="/">{{admin.panel.toYourCharacters}}</a></div></section>'; return; }
    mount(el, pb, { askYes, role: me.role || 'admin' });
  })();
})();
