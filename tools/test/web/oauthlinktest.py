# Linking a social login to the account you're signed in to (#1083; server/pb_hooks/account.pb.js, link_utils.js),
# against a fake provider on this machine, as in oauthtest.py. The way in: an emailed "link" code gives a one-use key,
# the key lets one login of that service be linked. Checks what a link changes (one row, one notice mail) and what it
# never does: no link without a key, a login or address of another account refused, no account made or opened when the
# session ended meanwhile, nothing for an unverified account, one key for two calls at once.
# Run: python3 tools/test/web/oauthlinktest.py [server URL] (local server, mail sink on), or via tools/test.sh.
import base64, json, os, quopri, re, sys, threading, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, check, all_ok   # the shared test helpers (#534)
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt'); SU = _su(); t = str(int(time.time())); PW = 'Passw0rd-link'
smtp = lambda port: req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': port}}, SU)
MP = int(os.environ.get('MAILSINK_PORT', '2525')); smtp(MP)

# ── The fake provider: the code sent is the login ("<number>|<address>"), so calls at once don't mix; HOLD makes it wait ──
HOLD = {'at': None, 'go': None}
class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self, d):
        b = json.dumps(d).encode(); self.send_response(200); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        f = urllib.parse.parse_qs(self.rfile.read(int(self.headers.get('content-length') or 0)).decode())
        self.answer({'access_token': base64.urlsafe_b64encode(f['code'][0].encode()).decode(), 'token_type': 'Bearer', 'expires_in': 3600})
    def do_GET(self):
        if HOLD['at']: HOLD['at'].set(); HOLD['go'].wait(20)
        sub, mail = base64.urlsafe_b64decode(self.headers['Authorization'].split(' ')[1]).decode().split('|')
        self.answer({'sub': sub, 'email': mail, 'email_verified': True})
srv = ThreadingHTTPServer(('127.0.0.1', 0), Fake); P = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
o2 = req('GET', '/api/collections/users', tok=SU)[1]['oauth2']; o2['enabled'] = True
o2['providers'] = (o2.get('providers') or []) + [{'name': n, 'clientId': 'test', 'clientSecret': 'test', 'displayName': 'Fake', 'authURL': 'http://127.0.0.1:%d/auth' % P,
    'tokenURL': 'http://127.0.0.1:%d/token' % P, 'userInfoURL': 'http://127.0.0.1:%d/userinfo' % P} for n in ('oidc', 'oidc2')]
s, r = req('PATCH', '/api/collections/users', {'oauth2': o2}, SU); check('two fake services are set up', s == 200, r)

mails = lambda addr: [p for p in open(SINK, encoding='utf8', errors='replace').read().split('=== TO ') if p.startswith(addr + '\n')] if os.path.exists(SINK) else []
def wait(fn, n=40):
    for _ in range(n):
        v = fn()
        if v: return v
        time.sleep(0.15)
    return fn()
def account(n, verified=True):
    m = n + t + '@example.test'; s, u = req('POST', '/api/collections/users/records', {'email': m, 'password': PW, 'passwordConfirm': PW, 'verified': verified}, SU)
    return {'mail': m, 'id': u['id'], 'tok': req('POST', '/api/collections/users/auth-with-password', {'identity': m, 'password': PW})[1]['token']}
def ask(a, provider='oidc'):
    n = len(mails(a['mail'])); s, r = req('POST', '/api/account/code', {'purpose': 'link', 'provider': provider}, a['tok'])
    if s != 200: return s, r
    p = wait(lambda: mails(a['mail'])[n:]); return s, re.search(r'code: (\d{6})', p[-1]).group(1)
confirm = lambda a, code, **k: req('POST', '/api/account/confirm', {'code': code, **k}, a['tok'])
def key(a, provider='oidc'): return confirm(a, ask(a, provider)[1])[1]['key']
def oauth(sub, mail, tok=None, k=None, provider='oidc'):
    s, r = req('POST', '/api/collections/users/auth-with-oauth2', {'provider': provider, 'code': sub + '|' + mail, 'codeVerifier': 'v' * 43, 'redirectURL': 'http://127.0.0.1/cb', **({'createData': {'link': k}} if k else {})}, tok)
    return s, r or {}
msg = lambda r: (r or {}).get('message', '')
rows = lambda a: [(x['provider'], x['providerId']) for x in req('GET', '/api/collections/_externalAuths/records?filter=' + urllib.parse.quote("recordRef='%s'" % a['id']), tok=SU)[1]['items']]
rec = lambda a: {k: v for k, v in req('GET', '/api/collections/users/records/' + a['id'], tok=SU)[1].items() if k in ('email', 'verified', 'pw_set', 'username')}
count = lambda: req('GET', '/api/collections/users/records?perPage=1', tok=SU)[1]['totalItems']
signs = lambda a: req('POST', '/api/collections/users/auth-with-password', {'identity': a['mail'], 'password': PW})[0] == 200
linked = lambda a: [m for m in mails(a['mail']) if 'login was linked' in m]
try:
    # ── the way it should go ──
    A = account('la'); before, n = rec(A), count()
    s, c = ask(A); check('a "link" code comes by email, and the mail says what it is for', s == 200 and 'link a' in quopri.decodestring(mails(A['mail'])[-1]).decode('utf8', 'replace'), c)
    s, r = confirm(A, c, password='Another-pass-1'); K = r.get('key')
    check('the right code gives a key, no new session, and changes nothing (a password sent with it is ignored)', s == 200 and r.get('purpose') == 'link' and len(K or '') == 32 and 'token' not in r and 'record' not in r and signs(A) and rec(A) == before, r)
    s, r = oauth('a1' + t, 'other-address' + t + '@example.test', A['tok'], K)
    check('with the key the login is linked: the answer is for this same account', s == 200 and r['record']['id'] == A['id'] and rows(A) == [('oidc', 'a1' + t)], [s, r])
    check('…its different address isn\'t kept: email, password and verified stay, no account made', rec(A) == before and signs(A) and count() == n, [before, rec(A)])
    check('…one notice mail to the account\'s own address', len(wait(lambda: linked(A))) == 1 and not mails('other-address' + t + '@example.test'))
    s, r = oauth('a1' + t, 'other-address' + t + '@example.test'); check('…and signed out, that login now opens this account', s == 200 and r['record']['id'] == A['id'], r)
    s, r = oauth('a1' + t, 'other-address' + t + '@example.test', A['tok'], K); check('a used key is refused', s == 400 and 'code has run out' in msg(r), r)
    K = key(A); s, r = oauth('a1' + t, 'x@example.test', A['tok'], K); time.sleep(0.6)
    check('the same login again: fine, nothing added, no second mail', s == 200 and len(rows(A)) == 1 and len(linked(A)) == 1, [s, r, rows(A)])
    K = key(A); s, r = oauth('a2' + t, 'x2@example.test', A['tok'], K)
    check('another login of the same service: refused, "disconnect that one first"', s == 400 and 'Disconnect that one' in msg(r) and rows(A) == [('oidc', 'a1' + t)], [s, r])
    K = key(A, 'oidc2'); s, r = oauth('r' + t, 'abc%s@privaterelay.appleid.com' % t, A['tok'], K, 'oidc2')
    check('a login on a hidden relay address links too', s == 200 and len(rows(A)) == 2 and rec(A) == before, [s, r])

    # ── a login or address of another account ──
    B1 = account('lb'); K = key(B1); s, r = oauth('a1' + t, 'free' + t + '@example.test', B1['tok'], K)
    check('a login another account has: refused, no session for that account, it keeps its login', s == 400 and 'another Dungeon Tracker account' in msg(r) and 'token' not in r and not rows(B1) and ('oidc', 'a1' + t) in rows(A), [s, r])
    s, r = oauth('new' + t, A['mail'].upper(), B1['tok'], K)
    check('a login whose address is another account\'s (any letter case): refused', s == 400 and 'another Dungeon Tracker account' in msg(r) and not rows(B1), [s, r])
    s, r = oauth('mine' + t, B1['mail'], B1['tok'], K); check('…after both refusals the same key links the right login, with no new code', s == 200 and rows(B1) == [('oidc', 'mine' + t)], [s, r])

    # ── keys that don't count ──
    C, D = account('lc'), account('ld'); K = key(C)
    s, r = oauth('c' + t, C['mail'], C['tok']); check('signed in without a key: refused, "Sign out first", as before', s == 400 and 'Sign out first' in msg(r), r)
    check('a wrong key, one for another service, and another player\'s key: refused', all(oauth('c' + t, 'c' + t + '@x.test', tk, k, p)[0] == 400 for tk, k, p in ((C['tok'], 'x' * 32, 'oidc'), (C['tok'], K, 'oidc2'), (D['tok'], K, 'oidc'))) and not rows(C) and not rows(D))
    n = count(); got = [oauth('c' + t, 'c' + t + '@x.test', tk, K) for tk in (None, 'not-a-token', SU)]
    check('a key with no session, a broken one or another kind of account: refused, no account made or opened', all(s == 400 and 'signed out' in msg(r) for s, r in got) and count() == n, got)
    s, r = oauth('c' + t, 'c' + t + '@x.test', C['tok'], K); check('…none of those tries used up the key', s == 200 and len(rows(C)) == 1, [s, r])
    K = key(D); old = D['tok']; D['tok'] = req('POST', '/api/account/signout-all', {}, old)[1]['token']
    s, r = oauth('d' + t, 'd' + t + '@x.test', old, K); check('after "sign out everywhere else" the other session\'s key links nothing', s == 400 and not rows(D) and count() == n, [s, r])
    # the session ends while the service answers
    HOLD.update(go=threading.Event(), at=threading.Event())
    with ThreadPoolExecutor(1) as ex:
        f = ex.submit(oauth, 'd' + t, 'd' + t + '@x.test', D['tok'], K); HOLD['at'].wait(10); new = req('POST', '/api/account/signout-all', {}, D['tok'])[1]['token']; HOLD['go'].set(); s, r = f.result()
    HOLD.update(at=None, go=None); D['tok'] = new
    check('…nor when everything is signed out while the service is still answering', s == 400 and 'signed out' in msg(r) and not rows(D), [s, r])
    K = key(D)
    with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda i: oauth('d%d' % i + t, 'd%d%s@x.test' % (i, t), D['tok'], K), (1, 2)))
    check('one key sent on two logins at once links one', sorted(x[0] for x in two) == [200, 400] and len(rows(D)) == 1, two)

    # ── an unverified account, the code itself, a mail that fails ──
    U = account('lu', False); s, r = ask(U); check('an unverified account gets no link code, and is told the way out', s == 400 and 'emailed code' in msg(r) and signs(U) and not rec(U)['verified'], r)
    s, r = oauth('u' + t, U['mail'], U['tok']); check('…a login sent without a key from its session changes nothing on it', s == 400 and signs(U) and not rec(U)['verified'] and not rows(U), [s, r, rec(U)])
    V = account('lv'); K = key(V); req('PATCH', '/api/collections/users/records/' + V['id'], {'verified': False}, SU)
    s, r = oauth('v' + t, 'v' + t + '@x.test', V['tok'], K); check('…nor does a key link anything to it: password and logins untouched', s == 400 and signs(V) and not rows(V), [s, r])
    F = account('lf'); s, r = ask(F, 'nosuch'); check('a service this server doesn\'t offer: refused', s == 400 and 'can’t be linked' in msg(r), r)
    s, c = ask(F); bad = '%06d' % ((int(c) + 1) % 1000000); got = [confirm(F, bad)[0] for _ in range(3)]
    check('three wrong codes end it: the right one no longer works', got == [400] * 3 and confirm(F, c)[0] == 400, got)
    G = account('lg'); s, c = ask(G); s, r = confirm(G, c, code2=c, email='taken@x.test'); K = r['key']; smtp(1)   # nobody listens there
    s, r = oauth('g' + t, 'g' + t + '@x.test', G['tok'], K); smtp(MP)
    check('a notice mail that can\'t go out doesn\'t undo the link', s == 200 and len(rows(G)) == 1, [s, r])
    s, sl = req('GET', '/api/collections/signins/records?filter=' + urllib.parse.quote("user='%s'" % G['id']), tok=SU)
    check('…and a link shows in the account\'s recent sign-ins', 'other' in [x['method'] for x in sl['items']], sl)
finally:
    smtp(MP); u = req('GET', '/api/collections/users', tok=SU)[1]['oauth2']; u['providers'] = [p for p in u['providers'] if p['name'] not in ('oidc', 'oidc2')]
    req('PATCH', '/api/collections/users', {'oauth2': u}, SU); srv.shutdown()
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
