# Live topics (pentest #216, 18 Nov 2026; server/realtime_guard.go): a page may only subscribe to single records and
# the app's own pings. Whole collections ("play/*", "characters/*"…) let anyone make every save cost one rule check per
# subscriber: 3,000 from one account took each save to about 1.5 s of CPU. Checks: whole collections, other
# collections and one topic spelled twice are refused, signed in or not; a record topic signed out, and a 9th live
# connection of one account on the same topic, are dropped quietly (the rest of the request still subscribes, so a tab
# keeps its other live updates) and get no updates; one's own sheet and pings still subscribe (with ?options=).
# Run: python3 tools/test/web/realtimeguardtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
# Needs a fresh-enough server with the saved D&D Beyond answers (tools/devserver.sh fixtures) and the test superuser.
# Prints PASS/FAIL per check, exits 1 if any failed.
import os, json, re, socket, sys, time, urllib.request, urllib.error, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, req, check, all_ok   # the shared test helpers (#534)
U = urllib.parse.urlsplit(B)
# Opens a live connection: (socket, client id). The socket stays open, as a page's does.
def live():
    s = socket.create_connection((U.hostname, U.port or 80)); s.settimeout(10)
    s.sendall(('GET /api/realtime HTTP/1.1\r\nHost: %s\r\nAccept: text/event-stream\r\n\r\n' % U.netloc).encode())
    buf = b''
    while b'clientId' not in buf: buf += s.recv(4096)
    return s, re.search(rb'"clientId":"([a-zA-Z0-9]+)"', buf).group(1).decode()
# Subscribes a client to topics: the status (204 when accepted).
# A browser sends Sec-Fetch-Site on this POST; our own page's is "same-origin" (the default here). site=None sends
# neither header, standing in for an old browser or a non-browser client; another value stands in for a page elsewhere.
sub = lambda cid, topics, tok=None, site='same-origin': req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': topics}, tok, headers=({'Sec-Fetch-Site': site} if site else None))[0]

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
# Only our own pages may ask for the sign-in topic (realtime_guard.go sameOriginSubscribe).
check('a page on another site may not subscribe to the sign-in topic (@oauth2)', sub(cid, ['@oauth2'], site='cross-site') == 403)
check('…nor one on another subdomain (same-site: staging vs live)', sub(cid, ['@oauth2'], site='same-site') == 403)
check('…nor a request with no Sec-Fetch-Site and no Origin', sub(cid, ['@oauth2'], site=None) == 403)
check('…nor another address speak for this connection, whatever its headers say (PocketBase; the rule above needs it)',
      req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': ['@oauth2']}, xff='203.0.113.9', headers={'Sec-Fetch-Site': 'same-origin'})[0] == 400)
check('…while our own page (same-origin) still subscribes it, so sign-in keeps working', sub(cid, ['@oauth2']) == 204)
check('a cross-site request may still take PB_CONNECT (only the sign-in topic is tied to our pages)', sub(cid, ['PB_CONNECT'], site='cross-site') == 204)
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
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
