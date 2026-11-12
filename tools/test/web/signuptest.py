# Sign-up never shows whether an email already has an account (#45, security audit finding 3).
# Before #45, a password sign-up (POST /api/collections/users/records) answered "Value must be unique" on `email` for
# an address that had an account, and made an account for one that didn't. Now every sign-up request is refused the
# same way before the address is looked at; new accounts come from an emailed code or Google/Apple/Discord (the
# OAuth2 path is checked in oauthtest.py), and the superuser can still make one.
# Checks: the same status and the same answer for a used and an unused address (and no account made); no measurable
# timing difference; a code sign-in still makes a new account; the superuser still can; an outside login can't pick
# the new account's email or password; the sign-in card no longer offers a password sign-up.
# Run: python3 tools/test/web/signuptest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web
# (after the mail sink starts). Needs the test superuser from tools/devserver.sh and the mail sink ($MAILSINK).
import json, os, re, statistics, sys, time, urllib.parse, urllib.request, urllib.error
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, detail=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+json.dumps(detail)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
mp = int(os.environ.get('MAILSINK_PORT', '2525'))
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': mp}}, SU)
# Is there an account with this address? (asked as the superuser)
def exists(addr):
    s, d = req('GET', '/api/collections/users/records?filter=' + urllib.parse.quote('email="%s"' % addr), tok=SU)
    return s == 200 and d['totalItems'] > 0
# A password sign-up request, as the app used to send it → (status, answer)
def signup(addr, pw='Passw0rd-signup'): return req('POST', '/api/collections/users/records', {'email': addr, 'password': pw, 'passwordConfirm': pw})
t = str(int(time.time()))

# ── a used and an unused address get the same answer ──
used = 'taken' + t + '@example.test'
s, _ = req('POST', '/api/collections/users/records', {'email': used, 'password': 'Passw0rd-taken', 'passwordConfirm': 'Passw0rd-taken'}, SU)
check('the superuser can still make an account', s == 200 and exists(used), s)
fresh = 'fresh' + t + '@example.test'
a, b = signup(used), signup(fresh)
check('a sign-up with a used address is refused', a[0] >= 400, a)
check('…with exactly the same status and answer as an unused one', a == b, {'used': a, 'unused': b})
check('…and the answer names no field (no "Value must be unique" on email)', not (a[1] or {}).get('data'), a)
check('the unused address got no account either (sign-up only by code or Google/Apple/Discord)', not exists(fresh))
# the same with a username in the request, and with a bad password: still the one answer
c = req('POST', '/api/collections/users/records', {'email': used, 'username': 'someone' + t, 'password': 'x', 'passwordConfirm': 'y'})
check('…whatever else the request holds', c == b, c)

# ── no timing difference worth measuring ──
def took(addr):
    t0 = time.perf_counter(); signup(addr); return (time.perf_counter() - t0) * 1000
# interleaved (so a busy moment on the machine hits both alike), after a few warm-up requests; 40 of each
for _ in range(5): took(used)
ms_used, ms_fresh = [], []
for i in range(40): ms_used.append(took(used)); ms_fresh.append(took('fresh%d-' % i + t + '@example.test'))
gap = abs(statistics.median(ms_used) - statistics.median(ms_fresh))
check('a used and an unused address take the same time (median gap %.1f ms, under 5 ms)' % gap, gap < 5)

# ── a code sign-in still makes a new account ──
viacode = 'code' + t + '@example.test'
s, o = req('POST', '/api/collections/users/request-otp', {'email': viacode})
code = None
for _ in range(25):
    try: txt = open(SINK, encoding='utf8', errors='replace').read()
    except FileNotFoundError: txt = ''
    parts = [p for p in txt.split('=== TO ') if p.startswith(viacode)]
    m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
    if m: code = m.group(1); break
    time.sleep(0.2)
s, d = req('POST', '/api/collections/users/auth-with-otp', {'otpId': (o or {}).get('otpId', ''), 'password': code or '000000'})
check('a new player still gets an account from an emailed code', s == 200 and (d or {}).get('token') and exists(viacode), s)

# ── an outside login can't choose the new account's email or password (createData is dropped) ──
# A fake OpenID Connect provider on this machine, as in oauthtest.py; the provider's settings are put back afterwards.
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading
WHO = {'sub': 'sub' + t, 'email': 'outside' + t + '@example.test'}
class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self, d):
        b = json.dumps(d).encode(); self.send_response(200); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self): self.rfile.read(int(self.headers.get('content-length') or 0)); self.answer({'access_token': 'fake', 'token_type': 'Bearer', 'expires_in': 3600})
    def do_GET(self): self.answer({'sub': WHO['sub'], 'email': WHO['email'], 'email_verified': True, 'name': 'Fake'})
srv = HTTPServer(('127.0.0.1', 0), Fake); P = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
s, col = req('GET', '/api/collections/users', tok=SU); before = json.loads(json.dumps(col['oauth2']))
o2 = col['oauth2']; o2['enabled'] = True
o2['providers'] = (o2.get('providers') or []) + [{'name': 'oidc', 'clientId': 'test', 'clientSecret': 'test', 'displayName': 'Fake',
    'authURL': 'http://127.0.0.1:%d/auth' % P, 'tokenURL': 'http://127.0.0.1:%d/token' % P, 'userInfoURL': 'http://127.0.0.1:%d/userinfo' % P}]
req('PATCH', '/api/collections/users', {'oauth2': o2}, SU)
def oauth(create):
    return req('POST', '/api/collections/users/auth-with-oauth2', {'provider': 'oidc', 'code': 'c', 'codeVerifier': 'v' * 43,
        'redirectURL': 'http://127.0.0.1/cb', 'createData': create})
try:
    s, d = oauth({'email': used})
    check('an outside login asking for a used email gets no "Value must be unique" back', 'unique' not in json.dumps(d).lower(), [s, d])
    rec = (d or {}).get('record') or {}
    check('…and its new account has the provider\'s email, not the one asked for', s == 200 and rec.get('email') == WHO['email'], [s, d])
    WHO.update(sub='sub2' + t, email='outside2' + t + '@example.test')
    s, d = oauth({'password': 'Chosen-pass-1', 'passwordConfirm': 'Chosen-pass-1'})
    s2, _ = req('POST', '/api/collections/users/auth-with-password', {'identity': WHO['email'], 'password': 'Chosen-pass-1'})
    rec = (d or {}).get('record') or {}
    check('…and a password sent along with it doesn\'t work, and the account counts as having none', s == 200 and s2 >= 400 and rec.get('pw_set') is False, [s, s2, rec.get('pw_set')])
finally:
    req('PATCH', '/api/collections/users', {'oauth2': before}, SU); srv.shutdown()

# ── the sign-in card offers no password sign-up ──
with urllib.request.urlopen(B + '/') as f: html = f.read().decode('utf8', 'replace')
js = ''
for src in re.findall(r'<script[^>]+src="(/index\.js[^"]*)"', html):
    with urllib.request.urlopen(urllib.parse.urljoin(B + '/', src)) as f: js += f.read().decode('utf8', 'replace')
check('the home page script loads', bool(js))
check('…and its sign-in card has no "new account" password mode or second password field',
      js and 'data-pwmode' not in js and 'password2' not in js and "collection('users').create" not in js)

sys.exit(0 if ok else 1)
