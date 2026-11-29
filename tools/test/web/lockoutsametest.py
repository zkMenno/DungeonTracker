# Wrong passwords answer the same for every address (#452, break-it A2 on #436). The per-account lock (account.pb.js:
# 10 wrong tries in 15 minutes, then 429) only counted addresses that have an account, so an address nobody has kept
# answering 400 while a real one turned 429 on the 11th try: a way to tell which emails have an account. Checks, on
# the server alone: a real account and an unknown address (and an unknown username) give the same answers and the
# same message, try for try, also when the tries come all at once.
# Run: python3 tools/test/web/lockoutsametest.py [server URL], or via bash tools/test.sh server. Needs the test
# superuser (it makes the one real account); the per-account lock stays on with the test switch (#365).
import json, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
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
def tries(ident, n=12):
    out = []
    for i in range(n):
        s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': ident, 'password': 'wrong-pass-%d' % i})
        out.append((s, (d or {}).get('message')))
    return out

t = str(int(time.time()))
REAL = 'lockreal' + t + '@example.test'
s, _ = req('POST', '/api/collections/users/records', {'email': REAL, 'password': 'Right-pass-123', 'passwordConfirm': 'Right-pass-123'}, SU)
check('(set-up) the superuser makes one real account', s == 200, s)
real, nobody, uname = tries(REAL), tries('locknobody' + t + '@example.test'), tries('locknobody' + t)
check('a real account: 400 ten times, then 429', [x[0] for x in real] == [400]*10 + [429]*2, [x[0] for x in real])
check('an address nobody has: the same answers, try for try', [x[0] for x in nobody] == [x[0] for x in real], [x[0] for x in nobody])
check('…with the same messages', [x[1] for x in nobody] == [x[1] for x in real], [x[1] for x in nobody][-3:])
check('a username nobody has: the same answers', [x[0] for x in uname] == [x[0] for x in real], [x[0] for x in uname])
# each spelling counts on its own, as PocketBase looks accounts up by the exact text: ten tries in capitals, then one in
# lowercase, must answer the same whether or not the lowercase address has an account (review of #452)
REAL2, NONE2 = 'lockreal2' + t + '@example.test', 'locknone2' + t + '@example.test'
req('POST', '/api/collections/users/records', {'email': REAL2, 'password': 'Right-pass-123', 'passwordConfirm': 'Right-pass-123'}, SU)
r2 = tries(REAL2.upper(), 10) + tries(REAL2, 1); n2 = tries(NONE2.upper(), 10) + tries(NONE2, 1)
check('ten tries in capitals, then one in lowercase: the same answers with and without an account', [x[0] for x in r2] == [x[0] for x in n2], [[x[0] for x in r2], [x[0] for x in n2]])
# the same, sent in shapes server/email_case.go doesn't rewrite (a key "Identity", a form body) and with spaces around:
# PocketBase still reads them, and the case-blind lookup (#451) finds a real account in any of them, so an unknown
# address must count all its spellings together too (review of batch x)
def raw(ident, i, kind):
    if kind == 'form':
        bd = '----lk'; data = ''.join('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (bd, k, v) for k, v in (('identity', ident), ('password', 'w-%d' % i))) + '--%s--\r\n' % bd
        h = {'content-type': 'multipart/form-data; boundary=' + bd}
    else: data = json.dumps({'Identity': ident, 'password': 'w-%d' % i}); h = {'content-type': 'application/json'}
    r = urllib.request.Request(B + '/api/collections/users/auth-with-password', method='POST', data=data.encode(), headers=h)
    try:
        with urllib.request.urlopen(r) as f: return f.status
    except urllib.error.HTTPError as e: return e.code
for kind in ('form', 'Identity'):
    R3, N3 = 'lockreal3%s%s@example.test' % (kind.lower(), t), 'locknone3%s%s@example.test' % (kind.lower(), t)
    req('POST', '/api/collections/users/records', {'email': R3, 'password': 'Right-pass-123', 'passwordConfirm': 'Right-pass-123'}, SU)
    r3 = [raw(R3.upper(), i, kind) for i in range(10)] + [raw(' ' + R3 + ' ', 10, kind)]
    n3 = [raw(N3.upper(), i, kind) for i in range(10)] + [raw(' ' + N3 + ' ', 10, kind)]
    check('%s body: ten tries in capitals, then one with spaces: the same answers with and without an account' % kind, r3 == n3, [r3, n3])
U2 = 'lockrush' + t + '@example.test'
with ThreadPoolExecutor(30) as ex: codes = list(ex.map(lambda i: req('POST', '/api/collections/users/auth-with-password', {'identity': U2, 'password': 'w-%d' % i})[0], range(30)))
check('an address nobody has, 30 tries at once: at most 10 get a 400', codes.count(400) <= 10 and codes.count(429) >= 20, codes)
sys.exit(0 if ok else 1)
