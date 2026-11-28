# Sign-in polish on the server (#454, break-it A6 and A7 on #436):
#   - a code mail's plain-text part starts with the heading once, with no "[LINK]" (it was made from the HTML logo link
#     and the page title, so it read "Your sign-in code / [LINK](https://…)Your sign-in code");
#   - a code that was already used, or has run out, answers "used or ran out" (data.otpId.code "code_gone"), not the
#     same "that code didn't work" as a typo; a wrong code on a live one still answers as before.
# Run: python3 tools/test/web/signinpolishtest.py [server URL], or via bash tools/test.sh server (after the mail sink
# starts). Reads mails from the mail sink file ($MAILSINK, default /tmp/mailsink.txt); moves a code's time back in the
# test server's own database file ($PB_WORK/pb_data/data.db, tools/devserver.sh): never a real server.
import email, json, os, re, sqlite3, sys, time, urllib.request, urllib.error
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
# the newest mail to addr whose code isn't old → (code, the parsed message)
def newest(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        m = parts and re.search(r'Subject: \D*(\d{6})', parts[-1])
        if m and m.group(1) != old: return m.group(1), email.message_from_string(parts[-1].split('\n', 1)[1])
        time.sleep(0.2)
    return None, None
def ask(addr): return req('POST', '/api/collections/users/request-otp', {'email': addr})[1].get('otpId', '')
def use(oid, code): return req('POST', '/api/collections/users/auth-with-otp', {'otpId': oid, 'password': code})
def gone(r): return r[0] == 400 and ((r[1] or {}).get('data') or {}).get('otpId', {}).get('code') == 'code_gone'

t = str(int(time.time())); A = 'polish' + t + '@example.test'
oid = ask(A); c, msg = newest(A)
plain = next((p.get_payload(decode=True).decode('utf8') for p in (msg.walk() if msg else []) if p.get_content_type() == 'text/plain'), '')
check('the code mail has a plain-text part', bool(plain) and c in plain, plain[:200])
check('…without "[LINK]"', '[LINK]' not in plain, plain[:120])
first = [l for l in plain.splitlines() if l.strip()][:2]
check('…the heading once, at the top', len(first) == 2 and 'code' in first[0].lower() and plain.count(first[0].strip()) == 1, first)
r = use(oid, c); check('the code signs in', r[0] == 200, r[0])
r = use(oid, c); check('the same code again (used): "used or ran out"', gone(r), r)
oid2 = ask(A); c2, _ = newest(A, c)
wrong = '000000' if c2 != '000000' else '111111'
r = use(oid2, wrong); check('a wrong code on a live one: refused, not "used or ran out"', r[0] == 400 and not gone(r), r)
db = sqlite3.connect(DBF, timeout=10)
with db: db.execute('UPDATE _otps SET created = ? WHERE id = ?', ((datetime.now(timezone.utc) - timedelta(minutes=20)).strftime('%Y-%m-%d %H:%M:%S.000Z'), oid2))
db.close()
r = use(oid2, c2); check('a code that ran out (20 minutes old): "used or ran out"', gone(r), r)
sys.exit(0 if ok else 1)
