# Accounts and staff sign-in hardening (#388, from the 26 Nov Gemini review): a player's password never changes by a
# plain account update, the account and tracker limits, and the staff sign-in's codes (each app code once, also when
# sent twice at once; one recovery code once), turning the app on ends other sessions, invite passwords stop at 72 bytes,
# wrong passwords counted per IPv6 /64, and two admins can't demote or remove each other down to none.
# Run: python3 tools/test/web/signinhardentest.py [server URL] (a fresh local server, the test superuser; tools/verify.sh).
# Staff here are made by the superuser with the app already set up (their secret known to the test), so no mail is read.
import base64, hashlib, hmac, json, struct, sys, time, urllib.request, urllib.error, urllib.parse
from concurrent.futures import ThreadPoolExecutor
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None, hdr=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {}), **(hdr or {})}
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or 'null')
        except ValueError: return e.code, None
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
msg = lambda r: (r or {}).get('message', '')
import os
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)
# A player made by the superuser (sign-up by request is gone, #45): (token, id)
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
signin = lambda ident, pw, hdr=None: req('POST', '/api/collections/users/auth-with-password', {'identity': ident, 'password': pw}, hdr=hdr)[0]

# ── A player's password: never through a plain account update ──
tp, ip = user('h388p')
s, r = req('PATCH', '/api/collections/users/records/'+ip, {'password': 'New-Pass-9999', 'passwordConfirm': 'New-Pass-9999', 'oldPassword': 'Passw0rd-h388p'}, tp)
check('a PATCH with password + the right oldPassword answers 400', s == 400, [s, r])
check('…and the password is unchanged (the old one signs in, the new one doesn’t)', signin('h388p@example.test', 'Passw0rd-h388p') == 200 and signin('h388p@example.test', 'New-Pass-9999') == 400)
s, r = req('PATCH', '/api/collections/users/records/'+ip, {'oldPassword': 'guess-1'}, tp)
check('oldPassword alone (a guess) is refused before it is checked', s == 400 and 'Account tab' in msg(r), [s, r])
s, r = req('PATCH', '/api/collections/users/records/'+ip, {'username': 'h388-renamed'}, tp)
check('a username change still works', s == 200 and r.get('username') == 'h388-renamed', [s, r])
s, r = req('PATCH', '/api/collections/users/records/'+ip, {'password': 'Super-Set-1234', 'passwordConfirm': 'Super-Set-1234'}, SU)
check('the superuser can still set a password', s == 200 and signin('h388p@example.test', 'Super-Set-1234') == 200, [s, r])
# wrong passwords are counted per account (account.pb.js): the 11th in 15 minutes answers 429, from another address too
for i in range(10): signin('h388p@example.test', 'wrong-%d' % i, {'X-Forwarded-For': '198.51.100.%d' % (i+1)})
check('the 11th wrong password in 15 minutes answers 429', signin('h388p@example.test', 'wrong-x', {'X-Forwarded-For': '198.51.100.77'}) == 429)

# ── Per-account limits: account changes 30 a minute, new trackers 60, deleted trackers 60 ──
tu, iu = user('h388u')
got = [req('PATCH', '/api/collections/users/records/'+iu, {'units': 'metric' if i % 2 else 'imperial'}, tu) for i in range(31)]
check('30 account changes in a minute are fine', all(x[0] == 200 for x in got[:30]), [x[0] for x in got])
check('…the 31st answers 429 with its own message', got[30][0] == 429 and 'account changes' in msg(got[30][1]), got[30])
s, ch = req('POST', '/api/collections/characters/records', {'ddb_id': 900000001, 'owner': iu, 'pack': 'bare', 'data': {'id': 900000001}, 'visibility': 'private'}, SU)
P = '/api/collections/play/records'
st = [req('POST', P, {'character': ch['id'], 'state': {}}, tu)[0] for _ in range(61)]
check('the 61st new tracker in a minute answers 429 (60 before it reached the server’s checks)', st[60] == 429 and 429 not in st[:60], st)
for x in req('GET', P+'?filter=' + urllib.parse.quote("character='%s'" % ch['id']), tok=SU)[1]['items']: req('DELETE', P+'/'+x['id'], tok=SU)
dl = []
for _ in range(61):
    s, pr = req('POST', P, {'character': ch['id'], 'state': {}}, SU)
    dl.append(req('DELETE', P+'/'+pr['id'], tok=tu)[0] if s == 200 else ('make', s))
    if s == 200 and dl[-1] != 204: req('DELETE', P+'/'+pr['id'], tok=SU)
check('the 61st tracker delete in a minute answers 429', dl[60] == 429 and all(x == 204 for x in dl[:60]), dl)

# ── Staff, made by the superuser with the app set up ──
def totp(secret, step=None):
    step = int(time.time()//30) if step is None else step
    h = hmac.new(base64.b32decode(secret), struct.pack('>Q', step), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000)
now = lambda: int(time.time()//30)
RCODES = ['abcd-ef%02d' % i for i in range(10)]
def staff(n, role='admin', app=True):
    sec = base64.b32encode(hashlib.sha1(n.encode()).digest()).decode()
    s, r = req('POST', '/api/collections/staff/records', {'email': n+'@example.test', 'password': 'Staff-Pass-'+n, 'passwordConfirm': 'Staff-Pass-'+n,
        'role': role, 'name': n, **({'totp_secret': sec, 'recovery': [hashlib.sha256(c.encode()).hexdigest() for c in RCODES]} if app else {})}, SU)
    assert s == 200, r
    return r['id'], sec
# lets the test use a code again on purpose (the superuser clears the last used step), so a check needn't wait 30 s
reuse = lambda sid: req('PATCH', '/api/collections/staff/records/'+sid, {'totp_last': 0}, SU)
ticket = lambda n, hdr=None: req('POST', '/api/admin/login', {'email': n+'@example.test', 'password': 'Staff-Pass-'+n}, hdr=hdr)[1]['ticket']
verify = lambda t, method, code: req('POST', '/api/admin/login/verify', {'ticket': t, 'method': method, 'code': code})
ia1, sa1 = staff('h388a1'); ia2, sa2 = staff('h388a2')

# each app code works once at sign-in, also two at once
c = totp(sa1); t1, t2 = ticket('h388a1'), ticket('h388a1')
with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda t: verify(t, 'app', c), [t1, t2]))
check('one app code sent on two sign-ins at once signs in once (the other: 400, not an error)', sorted(x[0] for x in two) == [200, 400], [x[0] for x in two])
TA1 = next(x[1]['token'] for x in two if x[0] == 200)
# a recovery code: once, also two at once
t1, t2 = ticket('h388a1'), ticket('h388a1')
with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda t: verify(t, 'recovery', RCODES[0]), [t1, t2]))
check('one recovery code sent on two sign-ins at once signs in once', sorted(x[0] for x in two) == [200, 400], [x[0] for x in two])
s, me = req('GET', '/api/admin/me', tok=TA1); check('…and one recovery code is gone (9 left)', s == 200 and me['recoveryLeft'] == 9, me)

# step-up: a code works once (the sign-in's code too)
s, r = req('POST', '/api/admin/staff', {'email': 'h388m1@example.test', 'name': 'M', 'role': 'moderator', 'code': c}, TA1)
check('the code just used to sign in doesn’t work again for a step-up', s == 400 and 'just used' in msg(r), [s, r])
reuse(ia1); c = totp(sa1)
s, r = req('POST', '/api/admin/staff', {'email': 'h388m1@example.test', 'name': 'M', 'role': 'moderator', 'code': c}, TA1)
check('a fresh code steps up once', s == 200, [s, r])
s, r = req('POST', '/api/admin/staff', {'email': 'h388m2@example.test', 'name': 'M2', 'role': 'moderator', 'code': c}, TA1)
check('…and the same code again is refused, saying it was just used', s == 400 and 'just used' in msg(r), [s, r])
s, r = req('POST', '/api/admin/staff', {'email': 'not an email', 'role': 'moderator', 'code': totp(sa1, now()+1)}, TA1)
check('a typo is refused before the code is used up', s == 400 and 'email' in msg(r), [s, r])
s, r = req('POST', '/api/admin/staff', {'email': 'h388m2@example.test', 'name': 'M2', 'role': 'moderator', 'code': totp(sa1, now()+1)}, TA1)
check('…so that code still works after it', s == 200, [s, r])
# recovery/new: one code sent twice at once makes one new set
reuse(ia1); c = totp(sa1)
with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda _i: req('POST', '/api/admin/recovery/new', {'code': c}, TA1), range(2)))
check('new recovery codes: one app code sent twice at once works once', sorted(x[0] for x in two) == [200, 400], [x[0] for x in two])

# turning the app on ends the other sessions: a helper without the app, with two sessions
ih, _ = staff('h388h', 'moderator', app=False)
def mailcode(t, n):   # the emailed code is in the ticket (server memory): read it from the fake mail server's file
    req('POST', '/api/admin/login/email', {'ticket': t})
    import re
    for _i in range(25):
        try: txt = open(os.environ.get('MAILSINK', '/tmp/mailsink.txt'), encoding='utf8', errors='replace').read()
        except FileNotFoundError: txt = ''
        parts = [p for p in txt.split('=== TO ') if p.startswith(n+'@example.test') and 'admin code' in p]
        m = parts and re.search(r'admin code: (\d{6})', parts[-1])
        if m: return m.group(1)
        time.sleep(0.2)
th = ticket('h388h'); s2, v2 = verify(th, 'email', mailcode(th, 'h388h'))
# the other session: one the superuser opens for the helper (PocketBase's impersonate, a token on the same token key)
s1, v1 = req('POST', '/api/collections/staff/impersonate/'+ih, {'duration': 3600}, SU)
check('the helper has two sessions (one by emailed code, one more)', s1 == 200 and s2 == 200 and req('GET', '/api/admin/me', tok=v1.get('token'))[0] == 200, [s1, s2, v1, v2])
s, n = req('GET', '/api/admin/totp/new', tok=v2.get('token'))
s, r = req('POST', '/api/admin/totp/enable', {'code': totp(n['secret'])}, v2.get('token'))
check('turning the app on answers recovery codes and a fresh token', s == 200 and len(r.get('codes', [])) == 10 and r.get('token'), [s, r])
check('…the fresh token works', req('GET', '/api/admin/me', tok=r.get('token'))[0] == 200)
check('…and the other session has ended', req('GET', '/api/admin/me', tok=v1.get('token'))[0] in (401, 403, 404))

# invite passwords: 12 to 71 characters (PocketBase's password field) and at most 72 bytes (bcrypt reads no more)
ii, _ = staff('h388i', 'moderator', app=False)
inv = lambda pw: req('POST', '/api/admin/invite', {'id': ii, 'token': 'T'*40, 'password': pw})
arm = lambda: req('PATCH', '/api/collections/staff/records/'+ii, {'invite_hash': hashlib.sha256(b'T'*40).hexdigest(), 'invite_until': int(time.time()*1000) + 3600000}, SU)
arm(); s, r = inv('x'*100); check('an invite password of 100 characters is refused with the form’s message', s == 400 and '12 characters' in msg(r), [s, r])
s, r = inv('é'*37); check('…and one of 37 two-byte letters (74 bytes)', s == 400, [s, r])
s, r = inv('y'*72); check('…and one of 72 characters, with the form’s message (not “Something went wrong”)', s == 400 and '12 characters' in msg(r), [s, r])
s, r = inv('y'*71); check('71 characters are fine', s == 200, [s, r])
s, t = req('POST', '/api/admin/login', {'email': 'h388i@example.test', 'password': 'y'*71}); check('…and sign in', s == 200, [s, t])

# wrong staff passwords: one IPv6 /64 is one network
for i in range(10): req('POST', '/api/admin/login', {'email': 'h388a2@example.test', 'password': 'wrong'}, hdr={'X-Forwarded-For': '2001:db8:388:1::%x' % (i+1)})
s, r = req('POST', '/api/admin/login', {'email': 'h388a2@example.test', 'password': 'Staff-Pass-h388a2'}, hdr={'X-Forwarded-For': '2001:db8:388:1:ffff::9'})
check('after 10 wrong passwords from one IPv6 /64, another address in it is locked too (429)', s == 429, [s, r])
s, r = req('POST', '/api/admin/login', {'email': 'h388a2@example.test', 'password': 'Staff-Pass-h388a2'}, hdr={'X-Forwarded-For': '2001:db8:388:2::1'})
check('…another /64 is not', s == 200, [s, r])

# two admins demoting each other at once: an admin is always left
reuse(ia1); s, v = verify(ticket('h388a1'), 'app', totp(sa1)); TA1 = v['token']
reuse(ia2); s, v = verify(ticket('h388a2', {'X-Forwarded-For': '2001:db8:388:2::1'}), 'app', totp(sa2)); TA2 = v['token']
# the other admins (from tests run before on this database) step aside for this check and get their role back at the end
others = [x['id'] for x in req('GET', '/api/collections/staff/records?perPage=200&filter=' + urllib.parse.quote("role='admin'"), tok=SU)[1]['items'] if x['id'] not in (ia1, ia2)]
for x in others: req('PATCH', '/api/collections/staff/records/'+x, {'role': 'moderator'}, SU)
reuse(ia1); reuse(ia2)
jobs = [(TA1, ia2, totp(sa1)), (TA2, ia1, totp(sa2))]
with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda j: req('POST', '/api/admin/staff/'+j[1]+'/role', {'role': 'moderator', 'code': j[2]}, j[0]), jobs))
admins = req('GET', '/api/collections/staff/records?perPage=200&filter=' + urllib.parse.quote("role='admin'"), tok=SU)[1]['items']
check('two admins demoting each other at once: one admin is left, the other asker refused (not an error)', len(admins) == 1 and sorted(x[0] for x in two)[0] == 200 and sorted(x[0] for x in two)[1] in (400, 404), [[x[0], msg(x[1])] for x in two])
left = admins[0]['id'] if admins else ia1
other, otok, osec = (ia2, TA2, sa2) if left == ia1 else (ia1, TA1, sa1)
ltok, lsec = (TA1, sa1) if left == ia1 else (TA2, sa2)
reuse(left); s, r = req('POST', '/api/admin/staff/'+other+'/role', {'role': 'admin', 'code': totp(lsec)}, ltok)
check('…promoted again, for the remove check', s == 200, [s, r])
reuse(ia1); reuse(ia2)
jobs = [(TA1, ia2, totp(sa1)), (TA2, ia1, totp(sa2))]
with ThreadPoolExecutor(2) as ex: two = list(ex.map(lambda j: req('POST', '/api/admin/staff/'+j[1]+'/remove', {'code': j[2]}, j[0]), jobs))
admins = req('GET', '/api/collections/staff/records?perPage=200&filter=' + urllib.parse.quote("role='admin'"), tok=SU)[1]['items']
# The refused asker gets 400/404 when its request is checked before the other one lands, or 401 when the other removal
# lands first: its own staff account is gone by then, so its token no longer signs anyone in (#414, seen under load).
# Both are a refusal; a 401 only counts when the asker it came from is the one that was removed.
gone = [j[0] for j, x in zip(jobs, two) if x[0] == 401]
lost = [i for i in (ia1, ia2) if not req('GET', '/api/collections/staff/records/'+i, tok=SU)[0] == 200]
check('two admins removing each other at once: one admin is left, the other asker refused (not an error)', len(admins) == 1 and sorted(x[0] for x in two)[0] == 200 and sorted(x[0] for x in two)[1] in (400, 401, 404) and (not gone or (len(lost) == 1 and gone == [TA1 if lost[0] == ia1 else TA2])), [[x[0], msg(x[1])] for x in two])
# clean up: this test's staff go, the other admins get their role back (other tests count the staff accounts)
for x in others: req('PATCH', '/api/collections/staff/records/'+x, {'role': 'admin'}, SU)
for n in ['h388a1', 'h388a2', 'h388h', 'h388i', 'h388m1', 'h388m2']:
    for x in req('GET', '/api/collections/staff/records?filter=' + urllib.parse.quote("email='%s@example.test'" % n), tok=SU)[1]['items']: req('DELETE', '/api/collections/staff/records/'+x['id'], tok=SU)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
