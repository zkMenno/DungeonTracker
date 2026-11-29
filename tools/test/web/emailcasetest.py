# Emails in any letter case sign in to the same account (#451, break-it A1 on #436). Before the fix the server looked
# accounts up by the exact text typed: "Cap@…" for the account "cap@…" got "Couldn't send the email" (the code hook
# tried to make a second account and clashed) and "Email or password not right" with the right password; an account
# saved with capitals (only an outside login or the superuser can make one) got a second, empty account when its
# player asked for a code with the lowercase address. Checks, on the server alone:
#   - a code asked with capitals (and spaces) reaches the existing lowercase account, and signs in to it;
#   - a password sign-in with capitals and spaces signs in to it;
#   - an account saved with capitals: a lowercase code signs in to it, and no second account is made;
#   - asking a code for a capitalised known address answers like an unknown one (200), so it shows no account.
# Run: python3 tools/test/web/emailcasetest.py [server URL], or via bash tools/test.sh server (after the mail sink
# starts). Reads codes from the mail sink file ($MAILSINK, default /tmp/mailsink.txt); needs the test superuser and
# the per-address limits off (tools/verify.sh, DT_TEST_NO_LIMITS). Counts accounts in the test server's own database
# file ($PB_WORK/pb_data/data.db, tools/devserver.sh): never a real server.
import json, os, re, sqlite3, sys, time, urllib.request, urllib.error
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

# the newest sign-in code mailed to addr, any letter case (the mail goes to the address as the account has it)
def otpcode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.lower().startswith(addr.lower())]
        m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
        if m and m.group(1) != old: return m.group(1)
        time.sleep(0.2)
    return None
# A code sign-in with the address as typed: (request-otp status, token, code, account id)
def code_signin(typed, old=None):
    s, o = req('POST', '/api/collections/users/request-otp', {'email': typed}); c = otpcode(typed.strip(), old) if s == 200 else None
    s2, d = req('POST', '/api/collections/users/auth-with-otp', {'otpId': (o or {}).get('otpId', ''), 'password': c or '000000'})
    return s, (d or {}).get('token'), c, ((d or {}).get('record') or {}).get('id')
def accounts(addr):
    db = sqlite3.connect(DBF, timeout=10); n = sum(1 for (e,) in db.execute('SELECT email FROM users') if e.lower() == addr.lower()); db.close(); return n

t = str(int(time.time()))
# ── an ordinary account (lowercase, as the code sign-up makes it) ──
A = 'case' + t + '@example.test'
s, ta, c1, uid = code_signin(A)
check('the lowercase address signs in with a code (the account is made)', s == 200 and bool(ta), s)
s, d = req('POST', '/api/account/first-password', {'password': 'Case-pass-123'}, ta)
check('…and sets a password', s == 200, [s, d])
CAP = '  Case' + t + '@Example.TEST '
s, tb, c2, uid2 = code_signin(CAP, c1)
check('a code asked with capitals and spaces: sent (200), not "couldn\'t send"', s == 200, s)
check('…and it signs in to the same account', bool(tb) and uid2 == uid, [uid, uid2])
check('…no second account', accounts(A) == 1, accounts(A))
s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': CAP, 'password': 'Case-pass-123'})
check('a password sign-in with capitals and spaces signs in to the same account', s == 200 and (d.get('record') or {}).get('id') == uid, [s, (d or {}).get('message')])
s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': CAP, 'password': 'Wrong-pass-123'})
check('…a wrong password with capitals is still refused', s == 400, s)

# ── an account saved with capitals (the superuser here; an outside login can do the same) ──
M = 'Mixed.Case' + t + '@Example.test'
s, d = req('POST', '/api/collections/users/records', {'email': M, 'password': 'Mixed-pass-123', 'passwordConfirm': 'Mixed-pass-123', 'verified': True}, SU)
mid = (d or {}).get('id')
check('(set-up) the superuser saves an account with capitals', s == 200 and bool(mid), [s, d])
s, tm, _, uidm = code_signin(M.lower())
check('a lowercase code for it: sent, and signs in to that account', s == 200 and bool(tm) and uidm == mid, [s, mid, uidm])
check('…no second, empty account', accounts(M) == 1, accounts(M))
s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': M.lower(), 'password': 'Mixed-pass-123'})
check('a lowercase password sign-in for it signs in', s == 200 and (d.get('record') or {}).get('id') == mid, [s, (d or {}).get('message')])

# ── it shows no account: a capitalised known address and an unknown one answer alike ──
s1, _ = req('POST', '/api/collections/users/request-otp', {'email': 'CASE' + t + '@example.test'})
s2, _ = req('POST', '/api/collections/users/request-otp', {'email': 'Nobody' + t + '@example.test'})
check('a code for a capitalised known address and for an unknown one: the same answer (200)', s1 == s2 == 200, [s1, s2])
check('…the unknown one is made in lowercase only', accounts('nobody' + t + '@example.test') == 1, accounts('nobody' + t + '@example.test'))
E = 'Élise' + t + '@Example.test'
s, te, ce, _ = code_signin(E)
s2, te2, _, _ = code_signin(E, ce)
check('an address with an accented capital: signs in, and again as typed, to one account', bool(te) and bool(te2) and accounts(E) == 1, [s, s2, accounts(E)])

# ── the mail budget counts a code asked under an "Email" key too (#501 item 3) ──
# PocketBase reads the address from the key in any letter case ("Email", "EMAIL"), but the budget hook (ddb.pb.js)
# read only "email": an "Email" key mailed a code to an existing account every time, past its 5 an hour
def mails(addr):
    try: t = open(SINK, encoding='utf8', errors='replace').read()
    except FileNotFoundError: t = ''
    return sum(1 for p in t.split('=== TO ') if p.lower().startswith(addr.lower()))
K = 'keycase' + t + '@example.test'
s, tk, _, _ = code_signin(K)
check('(set-up) an account signed in with a code (1 mail)', bool(tk) and mails(K) == 1, mails(K))
got = [req('POST', '/api/collections/users/request-otp', {'Email': K})[0] for _ in range(6)]
time.sleep(1.5)
check('codes asked under "Email": the budget stops them after 5 mails an hour', mails(K) <= 5 and got[-1] == 429, [mails(K), got])
# PocketBase also takes "e_mail", "E-MAIL" and any application/json… type (review of #501): the hook refuses those (400),
# for a known and an unknown address alike, so no code goes out uncounted and the answer shows no account.
def raw_otp(data, ct):
    r = urllib.request.Request(B + '/api/collections/users/request-otp', method='POST', data=data, headers={'content-type': ct})
    try:
        with urllib.request.urlopen(r) as f: return f.status
    except urllib.error.HTTPError as e: return e.code
for i, (key, ct) in enumerate((('e_mail', 'application/json'), ('E-MAIL', 'application/json'), ('Email', 'application/json-x'))):
    Ki = 'keyvar%d' % i + t + '@example.test'
    s, tki, _, _ = code_signin(Ki)
    got = [raw_otp(json.dumps({key: Ki}).encode(), ct) for _ in range(6)]
    time.sleep(1.5)
    check('codes asked under %r as %s: refused, no mail' % (key, ct), bool(tki) and mails(Ki) == 1 and set(got) == {400}, [mails(Ki), got])
    gu = [raw_otp(json.dumps({key: 'nobodyvar%d' % i + t + '@example.test'}).encode(), ct) for _ in range(6)]
    check('…an unknown address under %r: the same answer' % key, set(gu) == {400}, gu)
s, _ = req('POST', '/api/collections/users/request-otp', {'email': 'x' + K, 'EMAIL': 'y' + K})
check('two address keys in different case: refused (which one gets the mail would be a guess)', s == 400, s)
s, d = req('POST', '/api/collections/users/auth-with-password', {'Identity': CAP, 'password': 'Case-pass-123'})
check('a password sign-in under "Identity" with capitals: the same account as "identity"', s == 200 and (d.get('record') or {}).get('id') == uid, [s, (d or {}).get('message')])
# the account routes read only "email" and send nothing without it (no gap there, checked so it stays so)
Q = 'newkey' + t + '@example.test'
s, d = req('POST', '/api/account/code', {'purpose': 'email', 'Email': Q}, tb)
time.sleep(1)
check('Change email under an "Email" key: refused, and no mail to that address', s == 400 and mails(Q) == 0, [s, d, mails(Q)])
sys.exit(0 if ok else 1)
