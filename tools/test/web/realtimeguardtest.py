# Live topics (pentest #216, 18 Nov 2026; server/realtime_guard.go): a page may only subscribe to single records and
# the app's own pings. Whole collections ("play/*", "characters/*"…) let anyone make every save cost one rule check per
# subscriber: 3,000 from one account took each save to about 1.5 s of CPU. Checks: whole collections, other
# collections and one topic spelled twice are refused, signed in or not; a record topic signed out, and a 9th live
# connection of one account on the same topic, are dropped quietly (the rest of the request still subscribes, so a tab
# keeps its other live updates) and get no updates; one's own sheet and pings still subscribe (with ?options=).
# Run: python3 tools/test/web/realtimeguardtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
# Needs a fresh-enough server with the saved D&D Beyond answers (tools/devserver.sh fixtures) and the test superuser.
# Prints PASS/FAIL per check, exits 1 if any failed.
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
# Opens a live connection: (socket, client id). The socket stays open, as a page's does.
def live():
    s = socket.create_connection((U.hostname, U.port or 80)); s.settimeout(10)
    s.sendall(('GET /api/realtime HTTP/1.1\r\nHost: %s\r\nAccept: text/event-stream\r\n\r\n' % U.netloc).encode())
    buf = b''
    while b'clientId' not in buf: buf += s.recv(4096)
    return s, re.search(rb'"clientId":"([a-zA-Z0-9]+)"', buf).group(1).decode()
# Subscribes a client to topics: the status (204 when accepted).
sub = lambda cid, topics, tok=None: req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': topics}, tok)[0]

su = req('POST', '/api/collections/_superusers/auth-with-password', {'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
name = 'rtguard%d' % (int(time.time()) % 100000)
req('POST', '/api/collections/users/records', {'email':name+'@example.test','password':'Passw0rd-'+name,'passwordConfirm':'Passw0rd-'+name}, su)
s, d = req('POST', '/api/collections/users/auth-with-password', {'identity':name+'@example.test','password':'Passw0rd-'+name})
tok, me = d['token'], d['record']['id']
s, ch = req('POST', '/api/collections/characters/records', {'ddb_id':900000003,'owner':me,'data':{'id':900000003},'visibility':'private'}, tok)
s, pl = req('POST', '/api/collections/play/records', {'character':ch['id'],'state':{'hp':1}}, tok)
socks = []

c, cid = live(); socks.append(c)
check('signed out: the connect event and social sign-in may be subscribed', sub(cid, ['PB_CONNECT', '@oauth2']) == 204)
check('signed out: a record topic is dropped, not refused (the request still answers 204)', sub(cid, ['PB_CONNECT', 'play/'+pl['id']]) == 204)
guest = c
for t in ['play/*', 'characters/*', 'notes/*', 'memberships/*', 'roll_feeds/*', 'tables/*']:
    check('signed out: the whole collection %s is refused' % t, sub(cid, [t]) == 403)
c, cid = live(); socks.append(c)
for t in ['play/*', 'characters/*', 'notes/*', 'memberships/*', 'roll_feeds/*', 'tables/*', 'characters/'+ch['id'], 'users/'+me]:
    check('signed in: %s is refused' % t, sub(cid, [t], tok) == 403)
check('signed in: one\'s own sheet with ?options= and its pings still subscribe', sub(cid, ['PB_CONNECT', 'play/'+pl['id']+'?options='+urllib.parse.quote(json.dumps({'query':{'c':ch['id']}})), 'dt/notes/'+ch['id']], tok) == 204)
check('…and more than 20 topics in one go are refused', sub(cid, ['dt/notes/'+ch['id']+'?x=%d' % i for i in range(21)], tok) == 400)
check('…and so is one topic spelled twice (each spelling would cost its own check)', sub(cid, ['play/'+pl['id']+'?x=1', 'play/'+pl['id']+'?x=2'], tok) == 403)
# the account's live connections on one topic: 8 are fine (the first one above, and 7 more), a 9th gets nothing
more = []
for _ in range(8):
    c, cid = live(); more.append(c); socks.append(c)
    check_s = sub(cid, ['PB_CONNECT', 'play/'+pl['id']], tok)
    if check_s != 204: break
check('one account: 9 connections ask for its own sheet, every request answers 204', check_s == 204)
# a save of the sheet: who hears about it
def heard(c, wait=2):
    c.settimeout(0.2); buf, end = b'', time.time() + wait
    while time.time() < end:
        try: buf += c.recv(65536)
        except OSError: pass
    return b'play/' + pl['id'].encode() in buf
for c in more: c.settimeout(0.2); heard(c, 0.3)   # drop what arrived before the save
heard(guest, 0.3)
req('PATCH', '/api/collections/play/records/'+pl['id'], {'state':{'hp':2}}, tok)
got = [heard(c, 1.5) for c in more]
check('…the first 7 of them hear about a save of it', got[:7] == [True]*7)
check('…the 9th does not (its topic was dropped)', got[7] is False)
check('…nor does the signed-out client', heard(guest, 0.5) is False)
c, cid = live(); socks.append(c)
check('the superuser (dashboard) may still watch a whole collection', sub(cid, ['characters/*'], su) == 204)
for c in socks: c.close()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
