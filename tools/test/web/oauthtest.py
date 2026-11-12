# Sign-in with an outside account (Google, Apple, Discord: OAuth2) against a fake provider on this machine, so the
# whole PocketBase path runs: the code exchange, the user info, then our hook (server/pb_hooks/account.pb.js).
# Checks: a signed-out visitor gets an account; the same login again signs into that account; a login sent from a
# signed-in session is refused and links nothing (security audit 1 Nov 2026: someone holding a player's phone could
# otherwise attach their own Google login, a way back in that "sign out everywhere" doesn't end). And where the
# sign-in tab lands afterwards: our /signed-in.html, never PocketBase's dashboard page behind the password prompt.
# The fake provider is a generic OpenID Connect one ("oidc") pointed at a tiny HTTP server below. It's removed again at
# the end, so the sign-in page of later tests shows no extra button.
# Run: python3 tools/test/web/oauthtest.py [server URL] (a fresh server: tools/devserver.sh reset), or via tools/test.sh.
import http.client, json, sys, threading, time, urllib.parse, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer

B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
fails = 0
def check(name, cond, detail=None):
    global fails
    if not cond: fails += 1
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or detail is None else '  → ' + json.dumps(detail)[:300]))
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')

# ── The fake provider: every code is accepted; the user it answers with is set per step (WHO) ──
WHO = {'sub': '', 'email': ''}
class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self, d):
        b = json.dumps(d).encode(); self.send_response(200); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):   # the token exchange
        self.rfile.read(int(self.headers.get('content-length') or 0))
        self.answer({'access_token': 'fake-' + WHO['sub'], 'token_type': 'Bearer', 'expires_in': 3600})
    def do_GET(self):    # the user info, with a profile picture (which PocketBase no longer tries to fetch: see below)
        self.answer({'sub': WHO['sub'], 'email': WHO['email'], 'email_verified': True, 'name': 'Fake ' + WHO['sub'],
                     'picture': 'http://127.0.0.1:%d/pic.png' % P})
srv = HTTPServer(('127.0.0.1', 0), Fake); P = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

s, d = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})
SU = d['token']
s, users = req('GET', '/api/collections/users', tok=SU)
# 3 Nov 2026 (migration 1763200000): accounts keep no profile picture: no avatar field, and social sign-in maps none
check('accounts have no avatar field, and social sign-in fills none', not any(f['name'] == 'avatar' for f in users['fields'])
      and not (users['oauth2'].get('mappedFields') or {}).get('avatarURL'), users['oauth2'].get('mappedFields'))
o2 = users['oauth2']; o2['enabled'] = True
o2['providers'] = (o2.get('providers') or []) + [{'name': 'oidc', 'clientId': 'test', 'clientSecret': 'test', 'displayName': 'Fake',
    'authURL': 'http://127.0.0.1:%d/auth' % P, 'tokenURL': 'http://127.0.0.1:%d/token' % P, 'userInfoURL': 'http://127.0.0.1:%d/userinfo' % P}]
s, _ = req('PATCH', '/api/collections/users', {'oauth2': o2}, SU); check('the fake provider is set up', s == 200, _)

def oauth(tok=None):
    return req('POST', '/api/collections/users/auth-with-oauth2', {'provider': 'oidc', 'code': 'c', 'codeVerifier': 'v' * 43,
                                                                    'redirectURL': 'http://127.0.0.1/cb'}, tok)
n = str(int(time.time()))
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
try:
    # 1. signed out: a new account
    WHO.update(sub='new' + n, email='oauth-new' + n + '@example.test')
    s, d = oauth(); check('signed out: the outside login makes an account and signs in', s == 200 and d.get('record', {}).get('email') == WHO['email'], d)
    # (PocketBase refuses to download from this machine's own address, so the fake server can't see a fetch; the try
    # shows in the server's log instead, as "Failed to retrieve OAuth2 avatar", whenever a picture field is mapped)
    s, lg = req('GET', '/api/logs?filter=' + urllib.request.quote("message~'OAuth2 avatar'"), tok=SU)
    check('…without trying to fetch or keep the profile picture the provider offered', 'avatar' not in (d.get('record') or {})
          and s == 200 and lg.get('totalItems') == 0, [d.get('record'), s, lg.get('totalItems') if isinstance(lg, dict) else lg])
    s, u1 = req('GET', '/api/collections/users/records/' + (d.get('record') or {}).get('id', 'x'), tok=SU)
    check('…and keeps no display name from the provider (it sent "Fake …"; Privacy page: address, service, account number only, #84)', s == 200 and not u1.get('name'), u1)
    s, d2 = oauth(); check('…and the same login again signs into that same account', s == 200 and d2.get('record', {}).get('id') == (d.get('record') or {}).get('id'), d2)
    # the sign-in log (#63, signins.pb.js): each outside login is one row; a provider other than Google, Apple or
    # Discord (this fake "oidc" one) is logged as "other"
    s, sl = req('GET', '/api/collections/signins/records?filter=' + urllib.parse.quote("user='" + (d.get('record') or {}).get('id', '') + "'"), tok=SU)
    check('…and each outside sign-in is in the sign-in log, as "other" for this provider', s == 200 and [x['method'] for x in sl.get('items', [])] == ['other', 'other'], sl)
    # 2. signed in as a player (password account), someone else's outside login: refused, nothing linked
    ve = 'oauth-victim' + n + '@example.test'
    req('POST', '/api/collections/users/records', {'email': ve, 'password': 'Passw0rd-victim', 'passwordConfirm': 'Passw0rd-victim'}, _su())
    s, v = req('POST', '/api/collections/users/auth-with-password', {'identity': ve, 'password': 'Passw0rd-victim'})
    WHO.update(sub='attacker' + n, email='oauth-attacker' + n + '@example.test')
    s, d = oauth(v['token'])
    check('signed in: an outside login is refused ("sign out first"), not attached to that account', s == 400 and 'Sign out first' in (d or {}).get('message', ''), [s, d])
    s, links = req('GET', '/api/collections/_externalAuths/records?filter=' + urllib.request.quote("recordRef='%s'" % v['record']['id']), tok=SU)
    check('…and the player has no outside login linked', s == 200 and links.get('totalItems') == 0, links)
    s, d = oauth(); check('…while the same outside login, signed out, just gets its own account', s == 200 and d.get('record', {}).get('email') == WHO['email'] and d['record']['id'] != v['record']['id'], d)

    # 3. Where the sign-in tab lands (3 Nov 2026). The provider sends the pop-up (a new tab on phones) back to
    # /api/oauth2-redirect; PocketBase passes the code to the waiting app tab over realtime and redirects the pop-up to
    # its dashboard (/_/), which on the live site is behind a password prompt. server/pocketbase-main.go points that
    # redirect at our own /signed-in.html instead. Done the way the app does it: a realtime connection (its client id
    # is the state), subscribed to @oauth2, then the provider's redirect.
    def realtime():
        """Opens /api/realtime (server-sent events) and subscribes to @oauth2. Returns (client id, connection, next event)."""
        c = http.client.HTTPConnection(urllib.parse.urlsplit(B).netloc, timeout=10)
        c.request('GET', '/api/realtime', headers={'Accept': 'text/event-stream'}); r = c.getresponse()
        def event():
            ev = {}
            while True:
                line = r.fp.readline().decode().rstrip('\r\n')
                if not line:
                    if ev: return ev
                    continue
                k, _, val = line.partition(':'); ev[k] = val.strip()
        cid = json.loads(event()['data'])['clientId']
        s, _ = req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': ['@oauth2']})
        return cid, c, event, s
    def landing(method, query, form=None):
        """The provider's redirect to /api/oauth2-redirect, not followed: (status, Location)."""
        c = http.client.HTTPConnection(urllib.parse.urlsplit(B).netloc, timeout=10)
        if form is None: c.request(method, '/api/oauth2-redirect?' + urllib.parse.urlencode(query))
        else: c.request(method, '/api/oauth2-redirect', body=urllib.parse.urlencode(form), headers={'Content-Type': 'application/x-www-form-urlencoded'})
        r = c.getresponse(); r.read(); c.close(); return r.status, r.getheader('Location')
    cid, conn, event, s0 = realtime()
    st, loc = landing('GET', {'state': cid, 'code': 'abc'})
    msg = event()
    check('sign-in done: the tab goes to /signed-in.html (status kept, 307), never the dashboard /_/',
          s0 == 204 and st == 307 and loc == '/signed-in.html', [s0, st, loc])
    check('…and the waiting app tab still got the code over realtime', msg.get('event') == '@oauth2'
          and json.loads(msg.get('data') or '{}').get('code') == 'abc' and json.loads(msg['data']).get('state') == cid, msg)
    conn.close()
    cid, conn, event, _ = realtime()
    st, loc = landing('GET', {'state': cid, 'error': 'access_denied'})
    check('cancelled at the provider (error=access_denied): /signed-in.html?failed=1, not /_/', st == 307 and loc == '/signed-in.html?failed=1', [st, loc])
    conn.close()
    cid, conn, event, _ = realtime()
    st, loc = landing('POST', None, {'state': cid, 'code': 'abc'})
    check('Apple\'s way (a form post): /signed-in.html with 303', st == 303 and loc == '/signed-in.html', [st, loc])
    conn.close()
    st, loc = landing('GET', {'state': 'no-such-client', 'code': 'abc'})
    check('an unknown or old state: /signed-in.html?failed=1', st == 307 and loc == '/signed-in.html?failed=1', [st, loc])
    with urllib.request.urlopen(B + '/signed-in.html') as f: page = f.read().decode()
    check('/signed-in.html is there without signing in, and not indexed', f.status == 200 and 'noindex' in page and 'signed-in.js' in page)
finally:
    s, users = req('GET', '/api/collections/users', tok=SU); o2 = users['oauth2']
    o2['providers'] = [p for p in (o2.get('providers') or []) if p.get('name') != 'oidc']
    req('PATCH', '/api/collections/users', {'oauth2': o2}, SU)
    srv.shutdown()
sys.exit(1 if fails else 0)
