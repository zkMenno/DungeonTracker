# Server test: the email-change code request (POST /api/account/code {purpose: "email", email}) answers the same
# whether or not the new address already has an account (#381, DTS-SEC-002 of the Gemini review, Menno 26 Nov).
# Why: before, a taken address skipped the mail limits (no code goes to it), so asking for it again and again kept
# answering 200 while a free address hit its limit of 5 mails an hour and answered 429: anyone signed in could tell,
# slowly, which addresses have an account here. Now both count the same, so the 6th ask answers 429 for both.
# Pins: the same status, in the same order, for a taken and a free address over 6 asks (6 accounts, as each may ask
# once a minute) and the same body shape. Timing is not pinned here: the taken branch's pause (150-400 ms, as long as
# a mail send) was there before, and a local fake mail server is far faster than the real one, so a check would flake.
# Invented accounts, made by the test superuser (REVIEW.md R11). Run: python3 tools/test/web/emailhinttest.py [URL]
# (default http://127.0.0.1:8090, tools/devserver.sh), or via tools/verify.sh emailhinttest.
import json, os, sys, time, uuid, urllib.request, urllib.error
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:6]
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=60) as f: return f.status, json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e:
        b = e.read()
        try: return e.code, json.loads(b or b'null')
        except ValueError: return e.code, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    e = 'eh%s%s@example.test' % (n, RUN)
    req('POST', '/api/collections/users/records', {'email': e, 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n, 'verified': True}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': e, 'password': 'Passw0rd-' + n})
    return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok
    ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + json.dumps(got)[:300]))

# the fake mail server (tools/mailsink.py, started by verify.sh and test.sh), as accounttest.py does
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, _su())
owner_tok, owner_id = user('owner')
TAKEN = 'ehowner%s@example.test' % RUN       # has an account
FREE = 'ehnobody%s@example.test' % RUN       # has none
def ask(addr, n):
    out = []
    for i in range(n):
        tok, _ = user('%s%d' % ('t' if addr == TAKEN else 'f', i))
        t0 = time.time(); s, d = req('POST', '/api/account/code', {'purpose': 'email', 'email': addr}, tok)
        out.append((s, sorted(d.keys()) if isinstance(d, dict) else None, round(time.time() - t0, 3)))
    return out
taken, free = ask(TAKEN, 6), ask(FREE, 6)
check('the same answers, in the same order, for a taken and a free address (6 asks each)', [x[0] for x in taken] == [x[0] for x in free], {'taken': taken, 'free': free})
check('…the first five send (200), the sixth is over the address\'s limit (429) for both', [x[0] for x in free] == [200] * 5 + [429], free)
check('…with the same fields in each answer', [x[1] for x in taken] == [x[1] for x in free], {'taken': taken, 'free': free})
for c, f in [("users", "email ~ \"%s\"" % RUN)]:
    for u in req('GET', '/api/collections/users/records?perPage=200&filter=' + urllib.request.quote(f), tok=_su())[1].get('items', []):
        req('DELETE', '/api/collections/users/records/' + u['id'], tok=_su())
print('emailhinttest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
