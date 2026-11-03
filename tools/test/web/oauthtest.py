# Sign-in with an outside account (Google, Apple, Discord: OAuth2) against a fake provider on this machine, so the
# whole PocketBase path runs: the code exchange, the user info, then our hook (server/pb_hooks/account.pb.js).
# Checks: a signed-out visitor gets an account; the same login again signs into that account; a login sent from a
# signed-in session is refused and links nothing (security audit 1 Nov 2026: someone holding a player's phone could
# otherwise attach their own Google login, a way back in that "sign out everywhere" doesn't end).
# The fake provider is a generic OpenID Connect one ("oidc") pointed at a tiny HTTP server below. It's removed again at
# the end, so the sign-in page of later tests shows no extra button.
# Run: python3 tools/test/web/oauthtest.py [server URL] (a fresh server: tools/devserver.sh reset), or via tools/test.sh.
import json, sys, threading, time, urllib.request, urllib.error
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
try:
    # 1. signed out: a new account
    WHO.update(sub='new' + n, email='oauth-new' + n + '@example.test')
    s, d = oauth(); check('signed out: the outside login makes an account and signs in', s == 200 and d.get('record', {}).get('email') == WHO['email'], d)
    # (PocketBase refuses to download from this machine's own address, so the fake server can't see a fetch; the try
    # shows in the server's log instead, as "Failed to retrieve OAuth2 avatar", whenever a picture field is mapped)
    s, lg = req('GET', '/api/logs?filter=' + urllib.request.quote("message~'OAuth2 avatar'"), tok=SU)
    check('…without trying to fetch or keep the profile picture the provider offered', 'avatar' not in (d.get('record') or {})
          and s == 200 and lg.get('totalItems') == 0, [d.get('record'), s, lg.get('totalItems') if isinstance(lg, dict) else lg])
    s, d2 = oauth(); check('…and the same login again signs into that same account', s == 200 and d2.get('record', {}).get('id') == (d.get('record') or {}).get('id'), d2)
    # 2. signed in as a player (password account), someone else's outside login: refused, nothing linked
    ve = 'oauth-victim' + n + '@example.test'
    req('POST', '/api/collections/users/records', {'email': ve, 'password': 'Passw0rd-victim', 'passwordConfirm': 'Passw0rd-victim'})
    s, v = req('POST', '/api/collections/users/auth-with-password', {'identity': ve, 'password': 'Passw0rd-victim'})
    WHO.update(sub='attacker' + n, email='oauth-attacker' + n + '@example.test')
    s, d = oauth(v['token'])
    check('signed in: an outside login is refused ("sign out first"), not attached to that account', s == 400 and 'Sign out first' in (d or {}).get('message', ''), [s, d])
    s, links = req('GET', '/api/collections/_externalAuths/records?filter=' + urllib.request.quote("recordRef='%s'" % v['record']['id']), tok=SU)
    check('…and the player has no outside login linked', s == 200 and links.get('totalItems') == 0, links)
    s, d = oauth(); check('…while the same outside login, signed out, just gets its own account', s == 200 and d.get('record', {}).get('email') == WHO['email'] and d['record']['id'] != v['record']['id'], d)
finally:
    s, users = req('GET', '/api/collections/users', tok=SU); o2 = users['oauth2']
    o2['providers'] = [p for p in (o2.get('providers') or []) if p.get('name') != 'oidc']
    req('PATCH', '/api/collections/users', {'oauth2': o2}, SU)
    srv.shutdown()
sys.exit(1 if fails else 0)
