// Sign-in polish in the browser (#454, break-it A5, A7 and A8 on #436):
//   - a double tap on "Email me a code" sends one request, not two (busy() on the sign-in buttons, as the Account
//     forms have had since QA 26 Nov);
//   - a code already used on another device says "used or ran out", not "that code didn't work";
//   - the sign-out question about unsent changes no longer says "(made offline)": it showed for a change made online
//     that hadn't gone out yet.
// Run: node tools/test/web/e2e-signinpolish.js [server URL], or as part of bash tools/test.sh web. Needs
// tools/mailsink.py running. Default server http://127.0.0.1:8090 (tools/devserver.sh).
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = process.argv[2] || 'http://127.0.0.1:8090', MAIL = process.env.MAILSINK || '/tmp/mailsink.txt';
(async () => {
  const ok = (n, c, d) => { if (!c) process.exitCode = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
  const su = await watch.su(B);
  await fetch(B + '/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: su }, body: JSON.stringify({ meta: { senderName: 'Dungeon Tracker', senderAddress: 'sheets@example.test' }, smtp: { enabled: true, host: '127.0.0.1', port: watch.MAIL_PORT, tls: false } }) });
  // the newest code mailed to an address (polls for up to 10 s)
  const codeFor = async (em, old) => { for (let i = 0; i < 40; i++) { const t = fs.existsSync(MAIL) ? fs.readFileSync(MAIL, 'utf8') : ''; const parts = t.split('=== TO ').filter(x => x.startsWith(em));
    const m = parts.length && /Subject: \D*(\d{6})/.exec(parts[parts.length - 1]); if (m && m[1] !== old) return m[1]; await new Promise(r => setTimeout(r, 250)); } return ''; };
  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const p = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage(); watch(p, errs); p.setDefaultTimeout(30000);
  const em = 'polishui' + Date.now() + '@example.test';

  // ── A5: a double tap sends one code request (the answer held back a moment, as on a slow line) ──
  let asks = 0, otpId = '';
  await p.route('**/request-otp', async r => { asks++; await new Promise(res => setTimeout(res, 800)); const resp = await r.fetch(); const j = await resp.json(); otpId = j.otpId; await r.fulfill({ response: resp, json: j }); });
  await p.goto(B + '/#signin'); await p.fill('input[name=email]', em);
  await p.dblclick('button[value=code]'); await p.waitForSelector('input[name=code]');
  ok('a double tap on "Email me a code": one request', asks === 1, asks);
  await p.unroute('**/request-otp');

  // ── A7: the code used on another device first, then typed here ──
  const code = await codeFor(em);
  const r = await fetch(B + '/api/collections/users/auth-with-otp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ otpId, password: code }) });
  ok('(set-up) the code signs in elsewhere first', r.status === 200, r.status);
  await p.fill('input[name=code]', code); await p.click('button[value=otp]');
  await p.waitForFunction(() => /used|run out/i.test(document.querySelector('#msg').textContent), null, { timeout: 10000 }).catch(() => {});
  const m = await p.textContent('#msg');
  ok('a code already used elsewhere: "used or ran out"', /already used|run out/i.test(m) && !/didn.t work/i.test(m), m);

  // ── A8: the sign-out question with an unsent change made online ──
  // a fresh code by "Use another email" and the same address (Send a new code waits out its minute on purpose)
  await p.click('#otpback'); await p.fill('input[name=email]', em); await p.click('button[value=code]'); await p.waitForSelector('input[name=code]');
  const code2 = await codeFor(em, code);
  await p.fill('input[name=code]', code2); await p.click('button[value=otp]'); await p.waitForSelector('#add');
  await p.evaluate(() => { window.unsentChanges = () => ({ count: 1 }); document.querySelector('#out').click(); });
  await p.waitForSelector('#asktext');
  const q = await p.textContent('#asktext');
  ok('the sign-out question: no "(made offline)"', /hasn.t reached the server/.test(q) && !/made offline/i.test(q), q);
  ok('no page errors or CSP blocks' + (errs.length ? ': ' + JSON.stringify(errs) : ''), !errs.length);
  await b.close();
})();
