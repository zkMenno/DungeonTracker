# Live connections at once (Gemini review 26 Nov, #387; server/realtime_guard.go guardConnect): one address may hold at
# most 64 connections no one has signed into; the next is refused ("busy", 429) and the PocketBase SDK tries again by
# itself. Signed-in connections don't count against that, and closing connections gives their places back. One
# account signs into at most 24 connections. The
# site-wide caps (3,000 open, and 4 bare ones per address once 500 are bare) are pinned in realtime_guard_test.go.
# Run: python3 tools/test/web/realtimeconntest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
# Needs a fresh-enough server with the test superuser. Prints PASS/FAIL per check, exits 1 if any failed.
import json, re, socket, sys, time, urllib.request, urllib.error, urllib.parse
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
U = urllib.parse.urlsplit(B)
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name)
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
# Opens a live connection: (socket, client id), or (None, status line) when it's refused.
def live():
    s = socket.create_connection((U.hostname, U.port or 80)); s.settimeout(10)
    s.sendall(('GET /api/realtime HTTP/1.1\r\nHost: %s\r\nAccept: text/event-stream\r\n\r\n' % U.netloc).encode())
    buf = b''
    while b'\r\n\r\n' not in buf: buf += s.recv(4096)
    status = buf.split(b'\r\n')[0].decode()
    if ' 200' not in status: s.close(); return None, status
    while b'clientId' not in buf: buf += s.recv(4096)
    return s, re.search(rb'"clientId":"([a-zA-Z0-9]+)"', buf).group(1).decode()
sub = lambda cid, topics, tok=None: req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': topics}, tok)[0]

su = req('POST', '/api/collections/_superusers/auth-with-password', {'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
name = 'rtconn%d' % (int(time.time()) % 100000)
req('POST', '/api/collections/users/records', {'email':name+'@example.test','password':'Passw0rd-'+name,'passwordConfirm':'Passw0rd-'+name}, su)
tok = req('POST', '/api/collections/users/auth-with-password', {'identity':name+'@example.test','password':'Passw0rd-'+name})[1]['token']

# five signed-in players first: they don't count against the bare-connection cap
players = []
for _ in range(5):
    c, cid = live(); players.append(c)
    sub(cid, ['PB_CONNECT'], tok)
bare, refused = [], None
for _ in range(80):
    c, cid = live()
    if c is None: refused = cid; break
    bare.append(c)
check('one address: 64 bare connections open beside 5 signed-in ones (got %d)' % len(bare), len(bare) == 64)
check('…the 65th is refused as busy (%s)' % refused, refused is not None and ' 429' in refused)
for c in bare: c.close()
c = None
for _ in range(50):   # the server notices the closed sockets within moments
    c, cid = live()
    if c: break
    time.sleep(0.1)
check('closing them gives the places back', c is not None)
if c: c.close()
# one account signs into at most 24 connections (the 5 above and 19 more); the next subscribe is refused as busy and
# that connection stays bare (independent review, #387: one free account could otherwise fill the site's 3,000)
more, last, signed = [], 204, None
for _ in range(19):
    c, signed = live(); more.append(c); last = sub(signed, ['PB_CONNECT'], tok)
check('one account: 24 signed-in connections (last subscribe %s)' % last, last == 204)
c, cid = live(); more.append(c)
check('…a 25th sign-in on a live connection is refused as busy', sub(cid, ['PB_CONNECT'], tok) == 429)
check('…while an already signed-in connection still re-subscribes', sub(signed, ['PB_CONNECT', '@oauth2'], tok) == 204)
for c in more: c.close()
for c in players: c.close()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
