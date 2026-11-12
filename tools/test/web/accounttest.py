# Account routes (server/pb_hooks/account.pb.js) on the server alone, every push (#93; before, only the Sunday browser
# run touched them, through e2e-account.js):
#   - the first-password window: a password right after an emailed-code sign-in, once per code, within an hour when
#     there was no password yet and within 15 minutes when there was one (users.otp_at, set by the code sign-in hook
#     in ddb.pb.js);
#   - sign out everywhere: every other session's token stops working, this device gets a fresh one;
#   - remove password: back to codes only, the old password and the old sessions stop working.
# Run: python3 tools/test/web/accounttest.py [server URL], or via bash tools/test.sh server (after the mail sink starts).
# Reads codes from the mail sink file ($MAILSINK, default /tmp/mailsink.txt), as admintest.py does; needs the test
# superuser. otp_at can't be set through the API (the update hook keeps it server-set), so the window checks move it
# back in the test server's own database file ($PB_WORK/pb_data/data.db, tools/devserver.sh): never a real server.
import json, os, re, sqlite3, sys, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
DBF = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')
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
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+json.dumps(detail)))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
mp = int(os.environ.get('MAILSINK_PORT', '2525'))
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': mp}}, SU)

# the newest sign-in code mailed to addr (as in admintest.py)
def otpcode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
        if m and m.group(1) != old: return m.group(1)
        time.sleep(0.2)
    return None
# A code sign-in: asks for a code, reads it from the mail sink, signs in → token (and the code, to tell the next one apart)
def code_signin(addr, old=None):
    s, o = req('POST', '/api/collections/users/request-otp', {'email': addr}); c = otpcode(addr, old)
    s, d = req('POST', '/api/collections/users/auth-with-otp', {'otpId': (o or {}).get('otpId', ''), 'password': c or '000000'})
    return (d or {}).get('token'), c
def pw_signin(addr, pw):
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': addr, 'password': pw}); return s, (d or {}).get('token')
# Is this token still good? (auth-refresh needs a valid session)
def alive(tok): return req('POST', '/api/collections/users/auth-refresh', {}, tok)[0] == 200
# The account's otp_at moved back by `ago` (and pw_set as given), in the test server's database file
def set_otp(uid, ago, pw_set):
    at = (datetime.now(timezone.utc) - ago).strftime('%Y-%m-%d %H:%M:%S.000Z')
    db = sqlite3.connect(DBF, timeout=10)
    with db: db.execute('UPDATE users SET otp_at = ?, pw_set = ? WHERE id = ?', (at, 1 if pw_set else 0, uid))
    db.close()
def first_pw(tok, pw): s, d = req('POST', '/api/account/first-password', {'password': pw}, tok); return s, d or {}
# "Fresh-code-needed.": PocketBase capitalises the error and adds a full stop
def fresh_needed(s, d): return s == 400 and 'fresh-code-needed' in str(d.get('message', '')).lower()
def me(tok): return (req('POST', '/api/collections/users/auth-refresh', {}, tok)[1] or {}).get('record') or {}

t = str(int(time.time()))
# ── the first-password window ──
A = 'firstpw' + t + '@example.test'
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
req('POST', '/api/collections/users/records', {'email': A, 'password': 'Typed-by-someone-1', 'passwordConfirm': 'Typed-by-someone-1'}, _su())
ta, c1 = code_signin(A)
check('a code sign-in works (and proves the address)', bool(ta))
ra = me(ta); uid = ra['id']
check('…the password typed before the proof is gone: no password on the account', ra.get('pw_set') is False and pw_signin(A, 'Typed-by-someone-1')[0] == 400, ra.get('pw_set'))
s, d = first_pw(ta, 'short')
check('first-password: a password under 8 characters is refused', s == 400 and not fresh_needed(s, d), [s, d.get('message')])
s, d = first_pw(ta, 'First-pass-123')
check('first-password right after the code sign-in: saved, with a fresh token', s == 200 and d.get('ok') and bool(d.get('token')), [s, d])
ta = d.get('token') or ta
check('…the new password signs in', pw_signin(A, 'First-pass-123')[0] == 200)
s, d = first_pw(ta, 'Second-pass-123')
check('…a second one on the same code sign-in is refused ("fresh-code-needed")', fresh_needed(s, d), [s, d.get('message')])
ta = d.get('token') or ta   # (a wrong answer may still have rotated the session: keep going with the newest)
# no password yet: one hour
set_otp(uid, timedelta(hours=2), False)
s, d = first_pw(ta, 'Late-pass-1234')
check('no password yet, code sign-in 2 hours ago: refused', fresh_needed(s, d), [s, d.get('message')])
ta = d.get('token') or ta   # (a wrong answer may still have rotated the session: keep going with the newest)
set_otp(uid, timedelta(minutes=50), False)
s, d = first_pw(ta, 'In-time-pass-1')
check('no password yet, code sign-in 50 minutes ago: saved', s == 200 and d.get('ok'), [s, d.get('message')])
ta = d.get('token') or ta
# a password already ("Forgot your password?"): 15 minutes
set_otp(uid, timedelta(minutes=20), True)
s, d = first_pw(ta, 'Forgot-pass-12')
check('a password already, code sign-in 20 minutes ago: refused', fresh_needed(s, d), [s, d.get('message')])
ta = d.get('token') or ta   # (a wrong answer may still have rotated the session: keep going with the newest)
set_otp(uid, timedelta(minutes=10), True)
s, d = first_pw(ta, 'Forgot-pass-12')
check('a password already, code sign-in 10 minutes ago: saved', s == 200 and d.get('ok'), [s, d.get('message')])
ta = d.get('token') or ta
check('…and only the newest password signs in', pw_signin(A, 'Forgot-pass-12')[0] == 200 and pw_signin(A, 'In-time-pass-1')[0] == 400)
s, _ = req('POST', '/api/account/first-password', {'password': 'No-token-pass-1'})
check('first-password without a session: refused', s == 401, s)

# ── sign out everywhere ──
s1, t1 = pw_signin(A, 'Forgot-pass-12'); s2, t2 = pw_signin(A, 'Forgot-pass-12')
check('(two sessions, both good)', alive(t1) and alive(t2))
s, d = req('POST', '/api/account/signout-all', {}, t1); n1 = (d or {}).get('token')
check('sign out everywhere: done, with a fresh token for this device', s == 200 and bool(n1), s)
check('…the other session\'s old token is refused (401)', req('POST', '/api/collections/users/auth-refresh', {}, t2)[0] == 401)
check('…this device\'s old token too, its fresh one works', not alive(t1) and alive(n1))
check('…the password still signs in', pw_signin(A, 'Forgot-pass-12')[0] == 200)

# ── remove password ──
s3, t3 = pw_signin(A, 'Forgot-pass-12')
s, d = req('POST', '/api/account/remove-password', {}, n1); n2 = (d or {}).get('token')
check('remove password: done, with a fresh token', s == 200 and bool(n2), s)
check('…the old password no longer signs in', pw_signin(A, 'Forgot-pass-12')[0] == 400)
check('…other sessions end, this device stays signed in', not alive(t3) and alive(n2))
check('…the account says there\'s no password', me(n2).get('pw_set') is False)
s, _ = req('POST', '/api/account/remove-password', {}, n2)
check('…removing it again: refused (there\'s none)', s == 400, s)
tc, _ = code_signin(A, c1)
check('…and an emailed code still signs in', bool(tc))
sys.exit(0 if ok else 1)
