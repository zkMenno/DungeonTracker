# Deleting an account needs a fresh emailed code (#453, break-it A3 on #436; Menno said yes 28 Nov). Before, a
# player's own delete needed only a token: anyone holding a signed-in phone could delete everything for good.
# Checks, on the server alone: the delete without a code is refused; a "delete" code mails the account's address and
# a wrong one is refused; the right one allows exactly one delete, within 10 minutes, of this account only; a code
# for another purpose doesn't; the superuser still deletes without one; and the account is then really gone.
# Run: python3 tools/test/web/accountdeletetest.py [server URL], or via bash tools/test.sh server (after the mail sink
# starts). Reads codes from the mail sink file ($MAILSINK, default /tmp/mailsink.txt); needs the test superuser.
import json, os, re, sys, time, urllib.request, urllib.error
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
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+json.dumps(detail)))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
mp = int(os.environ.get('MAILSINK_PORT', '2525'))
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': mp}}, SU)
# the newest code mailed to addr (any subject: sign-in or account code), and that mail's text
def mailcode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        m = parts and re.search(r'Subject: \D*(\d{6})', parts[-1])   # sign-in ("123456 is your…") and account codes ("…code: 123456")
        if m and m.group(1) != old: return m.group(1), parts[-1]
        time.sleep(0.2)
    return None, ''
# a player signed in with a code (the app's own sign-up) → (token, id)
def player(addr):
    s, o = req('POST', '/api/collections/users/request-otp', {'email': addr}); c, _ = mailcode(addr)
    s, d = req('POST', '/api/collections/users/auth-with-otp', {'otpId': (o or {}).get('otpId', ''), 'password': c or '000000'})
    return (d or {}).get('token'), ((d or {}).get('record') or {}).get('id')
def exists(uid): return req('GET', '/api/collections/users/records/' + uid, tok=SU)[0] == 200
def delete(uid, tok): return req('DELETE', '/api/collections/users/records/' + uid, tok=tok)[0]

t = str(int(time.time()))
A, O = 'delme' + t + '@example.test', 'delother' + t + '@example.test'
ta, ia = player(A); to, io = player(O)
check('(set-up) two players signed in', bool(ta and to))
s = delete(ia, ta)
check('her own delete without a code: refused, the account stays', s == 400 and exists(ia), s)
s, d = req('POST', '/api/account/confirm', {'code': '123456'}, ta)
check('confirming with no code asked for: refused', s == 400, [s, d])
_, prev = mailcode(A); oldc = re.search(r'Subject: \D*(\d{6})', prev).group(1) if prev else None
s, d = req('POST', '/api/account/code', {'purpose': 'delete'}, ta)
c, body = mailcode(A, oldc)
check('a delete code goes to the account\'s own address', s == 200 and (d or {}).get('sent') == A and bool(c), [s, d])
check('…and its mail says what it is for', 'delete your account' in body, body[-300:])
wrong = '000000' if c != '000000' else '111111'
s, d = req('POST', '/api/account/confirm', {'code': wrong}, ta)
check('a wrong code: refused', s == 400, [s, d])
check('…and still no delete', delete(ia, ta) == 400 and exists(ia))
s, d = req('POST', '/api/account/confirm', {'code': c}, ta)
check('the right code: accepted, nothing changed yet', s == 200 and (d or {}).get('purpose') == 'delete' and exists(ia), [s, d])
check('…it doesn\'t let her delete another account', delete(io, ta) in (403, 404) and exists(io))
check('…nor another player delete hers', delete(ia, to) in (403, 404) and exists(ia))
s = delete(ia, ta)
check('…her own delete now goes through', s == 204 and not exists(ia), s)

# the permit is used up by one delete, and a password code doesn't give one
_, prev = mailcode(O); oldc = re.search(r'Subject: \D*(\d{6})', prev).group(1) if prev else None
s, d = req('POST', '/api/account/code', {'purpose': 'password'}, to)
c, _ = mailcode(O, oldc)
s, d = req('POST', '/api/account/confirm', {'code': c, 'password': 'New-pass-1234'}, to)
to = (d or {}).get('token') or to
check('a password code confirmed', s == 200, [s, d])
check('…doesn\'t allow a delete', delete(io, to) == 400 and exists(io))
# "No, keep my account" after the code was confirmed drops the permit at once (#501 item 1): before, it stayed for
# the rest of the 10 minutes, so a borrowed phone could still delete after the owner said no
_, prev = mailcode(O); oldc = re.search(r'Subject: \D*(\d{6})', prev).group(1) if prev else None
s, d = req('POST', '/api/account/code', {'purpose': 'delete'}, to)
c, _ = mailcode(O, oldc)
s, d = req('POST', '/api/account/confirm', {'code': c}, to)
check('(set-up) a second delete code confirmed', s == 200 and (d or {}).get('purpose') == 'delete', [s, d])
s, d = req('POST', '/api/account/keep', {}, to)
check('"No, keep my account": answered', s == 200, [s, d])
check('…and the delete is refused again', delete(io, to) == 400 and exists(io))
check('…"keep" needs a signed-in player', req('POST', '/api/account/keep', {})[0] == 401)
check('the superuser still deletes without a code', delete(io, SU) == 204 and not exists(io))
sys.exit(0 if ok else 1)
