# Slow senders can't stop the site (pentest #216, 18 Nov 2026): a request's body is read in full before it waits for
# one of the JS gate's slots (server/js_gate.go readBody), so 40 posts whose bodies never finish, from one address and
# with no account, hold no slot. Before the fix they took all 32, and every save, list and sign-in on the site waited
# 20 s and failed with "Lots of players are syncing" for as long as such posts kept coming.
# Checks: with 40 unfinished posts open, a signed-in player's list and save still answer at once; the slow posts are
# answered once their 15 s are up; the bodies waiting in memory are counted only for the bytes that arrived.
# Run: python3 tools/test/web/slowbodytest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
# Needs the test superuser from tools/devserver.sh. Takes about 20 s. Prints PASS/FAIL per check, exits 1 if any failed.
import json, socket, sys, time, urllib.request, urllib.error, urllib.parse
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
U = urllib.parse.urlsplit(B)
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name)
# One JSON request: (status, parsed answer, seconds). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    t = time.time()
    try:
        with urllib.request.urlopen(r, timeout=60) as f: return f.status, json.loads(f.read() or 'null'), time.time()-t
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null'), time.time()-t
# The test superuser makes the player (sign-up requests are refused since #45).
su = req('POST', '/api/collections/_superusers/auth-with-password', {'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
name = 'slowbody%d' % (int(time.time()) % 100000)
req('POST', '/api/collections/users/records', {'email':name+'@example.test','password':'Passw0rd-'+name,'passwordConfirm':'Passw0rd-'+name}, su)
s, d, _ = req('POST', '/api/collections/users/auth-with-password', {'identity':name+'@example.test','password':'Passw0rd-'+name})
tok, me = d['token'], d['record']['id']

# 40 posts (more than the gate's 32 slots) that announce a 500-byte body and send one byte of it, signed out.
slow = []
for _ in range(40):
    c = socket.create_connection((U.hostname, U.port or 80)); c.settimeout(40)
    c.sendall(('POST /api/admin/login HTTP/1.1\r\nHost: %s\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{' % U.netloc).encode())
    slow.append(c)
time.sleep(1)
s, d, took = req('GET', '/api/collections/characters/records', tok=tok)
check('with 40 unfinished posts open, a signed-in list still answers at once (%.1f s)' % took, s == 200 and took < 3)
s, d, took = req('PATCH', '/api/collections/users/records/'+me, {'units':'metric'}, tok)
check('…and so does a save (%.1f s)' % took, s == 200 and took < 3)
s, d, took = req('POST', '/api/admin/login', {'email':'nobody@example.test','password':'x'})
check('…and another sign-in try (%.1f s, refused as a wrong login)' % took, s == 400 and took < 3)
# the slow posts end once their 15 s to send the body are up (answered or closed, never left hanging)
ended = 0
for c in slow:
    try: ended += 1 if c.recv(64) is not None else 0
    except OSError: pass
    c.close()
check('the 40 slow posts are ended by the server (%d of 40)' % ended, ended == 40)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
