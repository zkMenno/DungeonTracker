// The 🐞 feedback box (web/feedback.js): send a bug report from the front page footer while signed out, check it is
// stored for the superuser only, and that a signed-out sender can't read feedback or pose as someone else. Each note
// is also emailed to the support address (server/pb_hooks/feedback.pb.js): to the fake mail server here, with Reply-To
// the sender and the sender's text escaped.
const { chromium } = require('playwright'), watch = require('./watch'), fs = require('fs'), { execFileSync } = require('child_process');
const B = process.argv[2] || 'http://127.0.0.1:8090';
(async () => {
  const ok = (n, c) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n); };
  const su = await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json();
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
  ok('no script errors', !errs.length);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
