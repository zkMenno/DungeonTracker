// The 🐞 feedback box (web/feedback.js): send a bug report from the front page footer while signed out, check it is
// stored for the superuser only, and that a signed-out sender can't read feedback or pose as someone else. Each note
// is also emailed to the support address (server/pb_hooks/feedback.pb.js): to the fake mail server here, with Reply-To
// the sender and the sender's text escaped. Screenshots (#188): signed out the box only says that signed-in players
// can add them; signed in, a player picks one and pastes another, removes one, and sends: the note is stored with its
// screenshot and the mail says how many came with it.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), { execFileSync } = require('child_process');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = { token: await watch.su(B) };
  // mail goes to the fake mail server (as in e2e-codes), which starts empty
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su.token }, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'noreply@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  fs.writeFileSync(watch.MAIL, '');
  // the mails to the support address, each decoded: { replyTo, subject, html } (polls for up to 5 s for `count`)
  const support = async count => { for (let i = 0; i < 20; i++) { const raw = fs.readFileSync(watch.MAIL, 'utf8').split('=== TO ').filter(x => x.startsWith('support@dungeontracker.com'));
      if (raw.length >= count) return raw.map(m => JSON.parse(execFileSync('python3', ['-I', '-c', "import sys,email,json;from email.policy import default as d;m=email.message_from_string(sys.stdin.read().split('\\n',1)[1],policy=d);b=m.get_body(('html',));print(json.dumps({'replyTo':str(m['Reply-To'] or ''),'subject':str(m['Subject']),'html':b.get_content() if b else ''}))"], { input: m }).toString()));
      await new Promise(r => setTimeout(r, 250)); } return []; };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(15000);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + '/'); await p.click('.foot [data-feedback]'); await p.waitForSelector('#fbpop.show');
  await p.click('#fbpop .fbsend');
  ok('an empty message is refused in the box', /few words/.test(await p.textContent('#fbpop .fberr')));
  // a short phone (#1075): Send stays in sight while the form scrolls, and so does what went wrong
  await p.setViewportSize({ width: 360, height: 560 }); await p.evaluate(() => { document.querySelector('.fbcard').scrollTop = 0; }); await p.click('#fbpop .fbsend');
  const at = await p.evaluate(() => { const q = s => document.querySelector('#fbpop ' + s).getBoundingClientRect(), e = q('.fberr'), r = q('.fbrow'), c = q('.fbcard');
    return { err: [e.top, e.bottom], row: [r.top, r.bottom], card: [c.top, c.bottom] }; });
  ok('a short phone: Send and the reason it did not go are both in sight', at.row[1] <= at.card[1] + 1 && at.err[0] >= at.card[0] && at.err[1] <= at.row[0] + 1, at);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-kind=idea]'); await p.fill('#fbtext', 'A dark-mode toggle on the front page would be nice'); await p.fill('#fbmail', 'fan@example.test');
  await p.click('#fbpop .fbsend'); await p.waitForSelector('.fbtick-big');
  ok('sending shows a thank-you', /Thank you/.test(await p.textContent('#fbpop')));
  const l = await (await fetch(B + '/api/collections/feedback/records?sort=-created', { headers: { Authorization: su.token } })).json();
  const f = l.items && l.items[0];
  ok('the superuser sees it, with kind, contact, page and device', f && f.kind === 'idea' && f.contact === 'fan@example.test' && f.page === '/' && /390×844/.test(f.device));
  const anon = await fetch(B + '/api/collections/feedback/records');
  const aj = await anon.json(); ok('nobody else can list feedback', anon.status >= 400 || !(aj.items || []).length);
  const fake = await fetch(B + '/api/collections/feedback/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'bug', text: 'pretending', author: f.author || 'abcdefghijklmno' }) });
  ok('a signed-out sender can’t name an author', fake.status >= 400);
  const m1 = (await support(1))[0];
  ok('the note is emailed to support@, Reply-To the sender, with its kind and text', m1 && m1.replyTo === 'fan@example.test' && m1.subject === 'Feedback (idea): A dark-mode toggle on the front page would be nice'
    && m1.html.includes('A dark-mode toggle on the front page would be nice') && m1.html.includes('fan@example.test'), m1 && { replyTo: m1.replyTo, subject: m1.subject });
  // markup and a line break in the text: escaped in the mail, and the subject stays one line
  const evil = await fetch(B + '/api/collections/feedback/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'bug', text: 'Line one\r\nBcc: x@example.test <img src=x onerror=alert(1)>' }) });
  const m2 = evil.ok && (await support(2))[1];
  ok('the sender’s markup is escaped, the subject keeps no line break, and no Reply-To without an address', m2 && !m2.html.includes('<img src=x') && m2.html.includes('&lt;img src=x')
    && !/[\r\n]/.test(m2.subject) && m2.subject.startsWith('Feedback (bug): Line one Bcc:') && !m2.replyTo && /someone signed out/.test(m2.html), m2 && { subject: m2.subject, replyTo: m2.replyTo });
  // ── Screenshots (#188) ──
  await p.goto(B + '/'); await p.click('.foot [data-feedback]'); await p.waitForSelector('#fbpop.show');
  ok('signed out: no 📎 button, and the line about signing in', !await p.$('#fbpop .fbadd') && /Signed in, you can add screenshots too/.test(await p.textContent('#fbpop')));
  await p.keyboard.press('Escape');
  const em = 'shots' + Date.now() + '@example.test';
  await fetch(B + '/api/collections/users/records', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: su.token }, body: JSON.stringify({ email: em, password: 'Passw0rd-sh1', passwordConfirm: 'Passw0rd-sh1' }) });
  const au = await (await fetch(B + '/api/collections/users/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: em, password: 'Passw0rd-sh1' }) })).json();
  await p.evaluate(a => localStorage.setItem('pocketbase_auth', JSON.stringify(a)), { token: au.token, record: au.record });
  const PNG = fs.readFileSync(require('path').join(__dirname, '..', 'fixtures', 'portrait-photo.jpg'));
  await p.goto(B + '/'); await p.click('.foot [data-feedback]'); await p.waitForSelector('#fbpop.show .fbadd');
  await p.setInputFiles('#fbpop .fbfile', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: PNG });
  await p.waitForSelector('#fbpop .fbthumbs li img');
  // a paste, as on a computer: a small PNG from the clipboard
  await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; c.getContext('2d').fillRect(0, 0, 50, 50);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'paste.png', { type: 'image/png' }));
    document.querySelector('#fbtext').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForFunction(() => document.querySelectorAll('#fbpop .fbthumbs li').length === 2);
  ok('signed in: a picked photo and a pasted screenshot each show a thumbnail', (await p.$$('#fbpop .fbthumbs li img')).length === 2);
  await p.screenshot({ path: watch.shot('feedback-shots-390.png') });
  await p.click('#fbpop [data-rm="1"]');
  ok('× removes one', (await p.$$('#fbpop .fbthumbs li')).length === 1);
  // more than three at once: three stay, and the line that says so is in sight above Send, not pushed under it (#1075)
  await p.setInputFiles('#fbpop .fbfile', [1, 2, 3].map(i => ({ name: 'more' + i + '.jpg', mimeType: 'image/jpeg', buffer: PNG })));
  const seen = await watch.until(p, () => { const e = document.querySelector('#fbpop .fberr'), r = e.getBoundingClientRect(); return !e.hidden && document.querySelectorAll('#fbpop .fbthumbs li').length === 3 && r.top >= 0 && r.bottom <= document.querySelector('#fbpop .fbrow').getBoundingClientRect().top + 1; }, null, 8000);
  ok('a fourth screenshot is left out, and the line that says so is in sight', seen, await p.evaluate(() => { const b = s => { const r = document.querySelector('#fbpop ' + s).getBoundingClientRect(); return [r.top, r.bottom]; }; return { err: b('.fberr'), send: b('.fbrow') }; }));
  for (let n = 3; n > 1; n--) await p.click('#fbpop [data-rm="' + (n - 1) + '"]');
  await p.fill('#fbtext', 'The roll card covers the HP bar, screenshot attached'); await p.click('#fbpop .fbsend'); await p.waitForSelector('.fbtick-big');
  ok('sending with a screenshot shows the thank-you', /Thank you/.test(await p.textContent('#fbpop')));
  const l2 = await (await fetch(B + '/api/collections/feedback/records?sort=-created&filter=' + encodeURIComponent('text~"screenshot attached"'), { headers: { Authorization: su.token } })).json();
  const f2 = l2.items && l2.items[0];
  ok('stored with its one screenshot, from the signed-in player', f2 && f2.shots.length === 1 && f2.author === au.record.id && f2.status === 'new', f2);
  const m3 = (await support(3)).find(m => m.html.includes('screenshot attached'));
  ok('the mail says one screenshot came with it (the picture stays in the app)', m3 && /Screenshots:<\/b> 1 \(in the Site admin/.test(m3.html), m3 && m3.html.slice(0, 300));
  // ── Layout (#578, Menno 2 Dec): no line in the Feedback or Support popup ends on one lone word, and each ✕ is drawn
  // centred in its circle; screenshots of both popups at 390 and 1280, light and dark ──
  // in the page: the texts in the open popup whose last line holds a single word (words grouped into lines by height)
  const lone = () => [...document.querySelectorAll('.fbpop .fbcard :is(h2, p, label, .dntxt > *)')].filter(e => e.offsetParent && e.textContent.trim()).flatMap(el => {
    const ws = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    // a word split over two text nodes ("support@…" in a link, then ".") counts once, on the line where it ends
    for (let n, glue = false; (n = tw.nextNode()); glue = !/\s$/.test(n.data)) for (const m of n.data.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const c = r.getClientRects()[0]; if (!c) continue;
      const w = { t: m[0], y: c.top + c.height / 2 }; if (glue && m.index === 0 && ws.length) ws[ws.length - 1] = { t: ws[ws.length - 1].t + w.t, y: w.y }; else ws.push(w); }
    const lines = []; for (const w of ws.sort((a, b2) => a.y - b2.y)) { const l = lines[lines.length - 1]; if (l && w.y - l.y < 8) l.ws.push(w.t); else lines.push({ y: w.y, ws: [w.t] }); }
    return lines.length > 1 && lines[lines.length - 1].ws.length === 1 ? [el.className + ' "' + el.textContent.trim().slice(0, 40) + '…" ends on "' + lines[lines.length - 1].ws[0] + '"'] : [];
  });
  // in the page: how far the ✕ drawing's centre is from its button's centre, in px (-1 if it isn't a drawing)
  const xoff = () => { const x = document.querySelector('.fbpop .fbx'), s = x && x.querySelector('svg'); if (!s) return -1;
    const a = x.getBoundingClientRect(), c = s.getBoundingClientRect(); return Math.max(Math.abs(a.left + a.width / 2 - c.left - c.width / 2), Math.abs(a.top + a.height / 2 - c.top - c.height / 2)); };
  for (const [w, h, scheme] of [[390, 1000, 'light'], [390, 1000, 'dark'], [1280, 1000, 'light'], [1280, 1000, 'dark']]) {   // tall enough to show the whole card
    await p.setViewportSize({ width: w, height: h }); await p.emulateMedia({ colorScheme: scheme });
    for (const [name, open, sel] of [['feedback', () => p.click('.foot [data-feedback]'), '#fbpop.show'], ['support', () => p.evaluate(() => window.openDonate()), '#dnpop.show']]) {
      await p.goto(B + '/'); await p.evaluate(m => document.documentElement.setAttribute('data-theme', m), scheme); await open(); await p.waitForSelector(sel); await p.waitForFunction(s => getComputedStyle(document.querySelector(s + ' .fbcard')).transform === 'none', sel);   // the lift-in is over
      const lw = await p.evaluate(lone), off = await p.evaluate(xoff);
      ok(`${name} popup at ${w} px ${scheme}: no line ends on a lone word` + (lw.length ? ' → ' + JSON.stringify(lw) : ''), !lw.length);
      ok(`${name} popup at ${w} px ${scheme}: the ✕ is drawn centred in its circle (off by ${off.toFixed ? off.toFixed(1) : off} px)`, off >= 0 && off <= 0.5);
      await p.screenshot({ path: watch.shot(`popup-${name}-${w}-${scheme}.png`) });
    }
  }
  ok('no script errors', !errs.length);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
