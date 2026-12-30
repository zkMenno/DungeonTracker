# Server test: a session that has ended never gets a new one, and a request sent twice never leaves a dead sign-in
# (#1207; server/pb_hooks/session_utils.js, account.pb.js, admin.pb.js, ddb.pb.js; server/record_hooks.go saveChangedOnly).
#   A1 sign out everywhere, first, new and removed password, new email, twice at the same moment: one works and its
#      session lives, the other is a 401; 3 seconds later the session still lives
#   A2 the same calls, code permits, turning the app on, a staff change and an art upload, held open (all but the last
#      byte sent) while the account signs out everywhere: refused, nothing changed, no try of the code used up
#   A2b profile saves, and a sign-in with a code, at the same moment as "Sign out everywhere": the old session is over
#   A3 one code, two passwords: one is set. A refused save gives the code back; three wrong tries still end it
#   A4 one "your email moved" mail. A5 the first emailed code of a new account, twice: both sessions live
#   A6 a staff invite, a staff code mail and a staff code, twice: once each (the code's own exact test: ../staff-code-once.js)
# Run against a fresh local server only: bash tools/verify.sh signintwicetest, or python3 tools/test/web/signintwicetest.py
# [server URL]. Reads the mail sink ($MAILSINK) and the test database ($PB_WORK/pb_data/data.db). N=20 for the long run; the
# normal one stays under half a minute, because GitHub stops the server tests after 18 (today's code before #1207 fails both).
import base64, hashlib, hmac, json, os, random, re, socket, sqlite3, struct, sys, threading, time, urllib.parse, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import B, req, _su, check, all_ok, form, jpeg
DB = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
U = urllib.parse.urlsplit(B); HOST, PORT = U.hostname, U.port or 80
N, RUN, SU = int(os.environ.get('N', '3')), uuid.uuid4().hex[:5] + 'x', _su()   # (a letter last: code_to looks for six digits in a row)
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'},
    'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)
P0 = 'Passw0rd-tw'

# ── A request held open, two at once ──
def hold(method, path, body, tok=None, raw=None, ctype=None):
    d = raw if raw is not None else json.dumps(body).encode(); s = socket.create_connection((HOST, PORT), timeout=60); s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    h = ['%s %s HTTP/1.1' % (method, path), 'Host: x', 'Connection: close', 'Content-Type: ' + (ctype or 'application/json'), 'Content-Length: %d' % len(d)] + (['Authorization: ' + tok] if tok else [])
    s.sendall(('\r\n'.join(h) + '\r\n\r\n').encode() + d[:-1]); return s, d[-1:]
def end(h):
    s, last = h; s.sendall(last); b = b''
    while True:
        p = s.recv(65536)
        if not p: break
        b += p
    s.close(); head, _, r = b.partition(b'\r\n\r\n'); i, j = r.find(b'{'), r.rfind(b'}')
    return int(head.split()[1]), json.loads(r[i:j + 1]) if i >= 0 else {}
def together(hs, jitter=0):
    out = [None] * len(hs)
    def go(i): out[i] = end(hs[i])
    ts = [threading.Thread(target=go, args=(i,)) for i in range(len(hs))]; order = ts[:]
    if jitter: random.shuffle(order)
    for t in order:
        t.start()
        if jitter: time.sleep(random.random() * jitter)
    for t in ts: t.join()
    return out
def pair(path, a, b=None, tok=None):
    hs = [hold('POST', path, a, tok), hold('POST', path, b or a, tok)]; time.sleep(0.03); return together(hs)

# ── People and mail ──
_n = [0]
def person():
    _n[0] += 1; mail = 'st%s%d@example.test' % (RUN, _n[0])
    u = req('POST', '/api/collections/users/records', {'email': mail, 'password': P0, 'passwordConfirm': P0, 'verified': True}, SU)[1]
    sql('UPDATE users SET pw_set = 1 WHERE id = ?', u['id'])
    return req('POST', '/api/collections/users/impersonate/' + u['id'], {'duration': 7200}, SU)[1]['token'], u['id'], mail
def sql(q, *a):
    db = sqlite3.connect(DB, timeout=20)
    with db: r = db.execute(q, a).fetchall()
    db.close(); return r
now = lambda: time.strftime('%Y-%m-%d %H:%M:%S.000Z', time.gmtime())
alive = lambda t: bool(t) and req('POST', '/api/collections/users/auth-refresh', {}, t)[0] == 200
staff_in = lambda t: bool(t) and req('GET', '/api/admin/me', tok=t)[0] == 200   # (staff sessions have no refresh)
signs = lambda mail, pw: req('POST', '/api/collections/users/auth-with-password', {'identity': mail, 'password': pw})[0] == 200
def mails(to): 
    try: t = open(SINK, encoding='utf8', errors='replace').read()
    except FileNotFoundError: t = ''
    return [m for m in t.split('=== TO ')[1:] if to in m.split('\n', 1)[0]]
def code_to(to, k=1):
    for _ in range(60):
        m = mails(to)
        if len(m) >= k:
            c = re.findall(r'(?<![\d#])(\d{6})(?!\d)', m[-1])
            if c: return c[0]
        time.sleep(0.1)
    raise AssertionError('no code mail to ' + to)
def ask(tok, mail, purpose='password', new=''):
    s, r = req('POST', '/api/account/code', dict({'purpose': purpose}, **({'email': new} if new else {})), tok); assert s == 200, (s, r)
    return {'code': code_to(new), 'code2': code_to(mail)} if new else {'code': code_to(mail)}
key = lambda i: sql('SELECT tokenKey FROM users WHERE id = ?', i)[0][0]

# ── The calls that end every session and hand out a new one: (name, path, prepare(tok, id, mail) → body) ──
def first(t, i, m): sql('UPDATE users SET otp_at = ? WHERE id = ?', now(), i); return {'password': 'First-pass-1'}
CALLS = [('sign out everywhere', '/api/account/signout-all', lambda t, i, m: {'x': 1}),
         ('first password', '/api/account/first-password', first),
         ('remove password', '/api/account/remove-password', lambda t, i, m: {'x': 1}),
         ('new password', '/api/account/confirm', lambda t, i, m: dict(ask(t, m), password='Other-pass-1')),
         ('new email', '/api/account/confirm', lambda t, i, m: ask(t, m, 'email', 'new' + m))]

later = []
for name, path, prep in CALLS:   # A1
    bad = []
    for _ in range(N):
        t, i, m = person(); r = pair(path, prep(t, i, m), tok=t); ok = [x for x in r if x[0] == 200]
        good = len(ok) == 1 and sorted(x[0] for x in r) == [200, 401] and alive(ok[0][1].get('token'))
        if not good: bad.append([(x[0], x[1].get('message', '')) for x in r])
        elif len(later) < 10: later.append((name, ok[0][1]['token'], path, t))
        if name == 'new email' and good:
            time.sleep(0.1); k = len([x for x in mails(m) if 'moved' in x.lower()])
            if k != 1: bad.append('%d moved mails' % k)   # A4
    check('A1 %s, twice at once, %d times: one works and its session lives, the other is told to sign in' % (name, N), not bad, bad[:3])
time.sleep(3)
r = [(n, req('POST', p, {'x': 1}, old)[0], alive(t)) for n, t, p, old in later]
check('A1 …and the same request 3 s later is a 401 that leaves the new session alone', all(x[1:] == (401, True) for x in r), r)

for name, path, prep in CALLS + [(p + ' permit', '/api/account/confirm', (lambda q: lambda t, i, m: ask(t, m, q))(p)) for p in ('delete',)]:   # A2
    t, i, m = person(); body = prep(t, i, m); h = hold('POST', path, body, t); time.sleep(0.3)
    own = req('POST', '/api/account/signout-all', {}, t)[1]['token']; k = key(i); s, r = end(h)
    check('A2 %s, held open while the owner signs out everywhere: refused, nothing changed' % name, s == 401 and 'token' not in r and key(i) == k and alive(own) and signs(m, P0), [s, r])
    if name == 'new password':
        s, r = req('POST', path, dict(body, code='000000' if body['code'] != '000000' else '111111'), own); s2, _ = req('POST', path, dict(body, code='000001'), own)
        s3, r3 = req('POST', path, body, own); check('A2 …and none of the owner’s three tries was used up', [s, s2, s3] == [400, 400, 200], [s, s2, s3, r3])
    if name == 'delete permit': check('A2 …and no permit to delete was given', req('DELETE', '/api/collections/users/records/' + i, tok=own)[0] == 400)

for what, do in (('a new password', lambda t, m: req('POST', '/api/account/confirm', dict(ask(t, m), password='Owner-pass-1'), t)), ('a new email', lambda t, m: req('POST', '/api/account/confirm', ask(t, m, 'email', 'own' + m), t))):
    t, i, m = person(); h = hold('POST', '/api/account/signout-all', {'x': 1}, t); time.sleep(0.3); s0, own = do(t, m); s, r = end(h)
    check('A2 a sign out everywhere, held open while the owner sets %s: refused' % what, s0 == 200 and s == 401 and alive(own['token']), [s0, s, r])
bad = []   # A2b: three profile saves around a sign out everywhere
for _ in range(max(40, 10 * N)):
    t, i, m = person(); hs = [hold('PATCH', '/api/collections/users/records/' + i, {'units': 'metric' if k % 2 else 'imperial'}, t) for k in range(3)] + [hold('POST', '/api/account/signout-all', {'x': 1}, t)]
    time.sleep(0.02); r = together(hs, 0.004); o = r[3]
    if o[0] != 200 or alive(t) or not alive(o[1].get('token')): bad.append([x[0] for x in r])
check('A2b profile saves can’t bring an ended session back (%d rounds)' % max(40, 10 * N), not bad, [len(bad), bad[:3]])
bad = []
for _ in range(N):
    t, i, m = person(); k0 = len(mails(m)); o = req('POST', '/api/collections/users/request-otp', {'email': m})[1]['otpId']; c = code_to(m, k0 + 1)
    r = together([hold('POST', '/api/collections/users/auth-with-otp', {'otpId': o, 'password': c}), hold('POST', '/api/account/signout-all', {'x': 1}, t)], 0.01)
    if r[1][0] != 200 or alive(t) or not alive(r[1][1].get('token')): bad.append([x[0] for x in r])
check('A2b nor can a sign-in with a code (%d rounds)' % N, not bad, bad[:3])

bad = []   # A3
for _ in range(N):
    t, i, m = person(); c = ask(t, m); r = pair('/api/account/confirm', dict(c, password='One-pass-11'), dict(c, password='Two-pass-22'), t); w = [signs(m, 'One-pass-11'), signs(m, 'Two-pass-22')]
    if sorted(x[0] for x in r) != [200, 401] or w != [x[0] == 200 for x in r]: bad.append([[x[0] for x in r], w])
check('A3 one code with two passwords at once: only the one that was told so is set', not bad, bad[:3])
t, i, m = person(); c = ask(t, m); s1, r1 = req('POST', '/api/account/confirm', dict(c, password='x' * 72), t); s2, r2 = req('POST', '/api/account/confirm', dict(c, password='Fits-now-1'), t)
check('A3 a password the save refuses gives the code back', s1 == 400 and s2 == 200 and signs(m, 'Fits-now-1'), [s1, r1, s2, r2])
t, i, m = person(); c = ask(t, m); w = '000000' if c['code'] != '000000' else '111111'; r = [req('POST', '/api/account/confirm', {'code': w, 'password': 'Other-pass-1'}, t)[0] for _ in range(3)] + [req('POST', '/api/account/confirm', dict(c, password='Other-pass-1'), t)[0]]
check('A3 three wrong tries still end the code', r == [400] * 4 and signs(m, P0), r)

bad = []   # A5
for k in range(N):
    m = 'new%s%d@example.test' % (RUN, k); s, o = req('POST', '/api/collections/users/request-otp', {'email': m}, xff='198.51.%d.%d' % (100 + k // 200, k % 200 + 1)); c = code_to(m)
    r = pair('/api/collections/users/auth-with-otp', {'otpId': o['otpId'], 'password': c}); ok = [x for x in r if x[0] == 200]
    if not ok or not all(alive(x[1]['token']) for x in ok): bad.append([(x[0], alive(x[1].get('token'))) for x in r])
check('A5 the first emailed code of a new account, twice at once: every sign-in that worked lives', not bad, bad[:3])

# ── Staff ──
SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
def totp(sec, ahead=0):
    h = hmac.new(base64.b32decode(sec), struct.pack('>Q', int(time.time() // 30) + ahead), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 10**6)
def staff(role='admin', secret=SECRET, **more):
    _n[0] += 1; m = 'staff%s%d@example.test' % (RUN, _n[0])
    s, r = req('POST', '/api/collections/staff/records', dict({'email': m, 'password': 'Staff-Passw0rd', 'passwordConfirm': 'Staff-Passw0rd', 'verified': True, 'name': 'S%d' % _n[0], 'role': role, 'totp_secret': secret}, **more), SU); assert s == 200, (s, r)
    return r['id'], m
imp = lambda i: req('POST', '/api/collections/staff/impersonate/' + i, {'duration': 3600}, SU)[1]['token']
login = lambda m: req('POST', '/api/admin/login', {'email': m, 'password': 'Staff-Passw0rd'})[1]
row = lambda i, f: sql('SELECT %s FROM staff WHERE id = ?' % f, i)[0][0]
i, m = staff(secret=''); t = imp(i); sec = req('GET', '/api/admin/totp/new', tok=t)[1]['secret']
h = hold('POST', '/api/admin/totp/enable', {'code': totp(sec)}, t); time.sleep(0.3); req('POST', '/api/admin/logout', {}, t); s, r = end(h)
check('A2 turning the app on, held open while the owner logs out: refused, no app, no session', s == 401 and 'token' not in r and row(i, 'totp_secret') == '', [s, r])
i, m = staff(); t = imp(i); p = person()[1]; h = hold('POST', '/api/admin/users/%s/logout' % p, {'x': 1}, t); k = key(p); time.sleep(0.3); req('POST', '/api/admin/logout', {}, t); s, r = end(h)
check('A2 a staff action, held open: told to sign in', s == 401 and key(p) == k, [s, r])
s, pk = req('POST', '/api/collections/art_packs/records', {'slug': 'st' + RUN, 'name': 'St', 'status': 'draft'}, SU)
t = imp(i); raw, ct = form({'pack': pk.get('id', 'a' * 15), 'monster': 'goblin'}, [('file', jpeg(300, 300), 'image/jpeg')]); h = hold('POST', '/api/admin/art/candidate', None, t, raw, ct); time.sleep(0.3); req('POST', '/api/admin/logout', {}, t); s, r = end(h)
check('A2 an art upload, held open: refused', s == 404 and sql('SELECT COUNT(*) FROM art_variants WHERE pack = ?', pk.get('id', ''))[0][0] == 0, [s, r, pk])
t = imp(staff()[0]); raw, ct = form({'title': 'Held ' + RUN, 'descr': 'x'}, []); h = hold('POST', '/api/admin/previews/default', None, t, raw, ct); time.sleep(0.3); req('POST', '/api/admin/logout', {}, t); s, r = end(h)
check('A2 a link preview, held open: refused', s == 404 and ('Held ' + RUN) not in json.dumps(req('GET', '/api/admin/previews', tok=imp(staff()[0]))[1]), [s, r])
bad = []
for _ in range(N):   # the admin resets the app while the helper turns it on
    i, m = staff(secret=''); t = imp(i); sec = req('GET', '/api/admin/totp/new', tok=t)[1]['secret']; ai, _m = staff(secret=base64.b32encode(os.urandom(20)).decode())
    r = together([hold('POST', '/api/admin/totp/enable', {'code': totp(sec)}, t), hold('POST', '/api/admin/staff/%s/reset-app' % i, {'code': totp(row(ai, 'totp_secret'))}, imp(ai))], 0.004)
    on = r[0][1].get('token')
    if r[1][0] != 200 or (staff_in(on) and row(i, 'totp_secret') == '') or (row(i, 'totp_secret') and not staff_in(on)): bad.append([(x[0], x[1].get('message', '')) for x in r])
check('A2b "Reset app" while the helper turns it on: never a session without its app, or an app without its session', not bad, bad[:3])
bad = []
for _ in range(N):
    i, m = staff(); t = imp(i)
    r = together([hold('POST', '/api/admin/logout', {'x': 1}, t), hold('POST', '/api/admin/notify', {'x': 1}, t), hold('POST', '/api/admin/notify', {'x': 1}, t)], 0.004)
    if r[0][0] != 200 or staff_in(t): bad.append([x[0] for x in r])
check('A2b staff log out with staff saves at once: the session is over', not bad, bad[:3])
bad = []
for _ in range(N):   # A6
    tok = uuid.uuid4().hex; i, m = staff(secret='', invite_hash=hashlib.sha256(tok.encode()).hexdigest(), invite_until=int(time.time() * 1000) + 600000)
    r = pair('/api/admin/invite', {'id': i, 'token': tok, 'password': 'Invite-One-111'}, {'id': i, 'token': tok, 'password': 'Invite-Two-222'})
    w = [req('POST', '/api/admin/login', {'email': m, 'password': q})[0] == 200 for q in ('Invite-One-111', 'Invite-Two-222')]
    if sorted(x[0] for x in r) != [200, 400] or w != [x[0] == 200 for x in r]: bad.append([[x[0] for x in r], w])
check('A6 a staff invite opened twice at once: one password is set, the one that was told so', not bad, bad[:3])
bad, twice = [], []
for _ in range(N):
    i, m = staff(secret=''); k = login(m)['ticket']; r = pair('/api/admin/login/email', {'ticket': k}); c = code_to(m); time.sleep(0.15)
    if sorted(x[0] for x in r) != [200, 400] or len(mails(m)) != 1: bad.append([[x[0] for x in r], len(mails(m))])
    r = pair('/api/admin/login/verify', {'ticket': k, 'method': 'email', 'code': c}); ok = [x for x in r if x[0] == 200]
    if len(ok) != 1 or not staff_in(ok[0][1]['token']): twice.append([(x[0], x[1].get('message', '')) for x in r])
check('A6 the staff code asked for twice at once: one mail', not bad, bad[:3])
check('A6 the emailed staff code used twice at once: one sign-in', not twice, twice[:3])
for x in sql("SELECT id FROM staff WHERE email LIKE ?", 'staff' + RUN + '%'): req('DELETE', '/api/collections/staff/records/' + x[0], tok=SU)   # admintest counts the staff
sys.exit(0 if all_ok() else 1)
