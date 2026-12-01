# Security headers and rate limits (schema migration settings, hooks/ddb.pb.js). Run LAST against a server:
# it uses up this IP's sign-in allowance, so later tests on the same server would be refused.
# Run: python3 tools/test/web/limits.py [server URL] (default http://127.0.0.1:8090); tools/test.sh web runs it last.
# Prints PASS/FAIL per check, exits 1 if any failed.
import urllib.request, urllib.parse, urllib.error, json, sys
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name)
# The limits must be on for this test: a server started with the test switch (DT_TEST_NO_LIMITS, server/limits_switch.go,
# #365) says so on every answer, and this test refuses to run against it (tools/test.sh starts the server again first).
check('the server under test has its rate limits on (no X-Test-Limits: off)', urllib.request.urlopen(B + '/api/health').headers.get('X-Test-Limits') != 'off')
# GET a path: (status, headers), errors included.
def get(path):
    try:
        with urllib.request.urlopen(B+path) as f: return f.status, f.headers
    except urllib.error.HTTPError as e: return e.code, e.headers
# POST JSON to a path: the status, errors included.
def post(path, body, tok=None):
    r = urllib.request.Request(B+path, method='POST', data=json.dumps(body).encode(), headers={'content-type':'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status
    except urllib.error.HTTPError as e: return e.code
# ── Headers ─────────────────────────────────────────────────────────────────────────────────────────────────
# App pages: a strict CSP without inline scripts, no framing, nosniff; the dashboard keeps PocketBase's own policy.
s,h = get('/'); csp = h.get('Content-Security-Policy') or ''
check('app pages send a strict CSP (no inline scripts)', "script-src 'self'" in csp and 'unsafe-inline' not in csp.split('script-src')[1].split(';')[0])
check('app pages refuse framing', "frame-ancestors 'none'" in csp)
check('…and frame nothing themselves; workers only from this site (review 8 Nov 2026)', "frame-src 'none'" in csp and "worker-src 'self'" in csp)
check('nosniff on every answer', (h.get('X-Content-Type-Options') or '') == 'nosniff')
s,h = get('/_/'); check('the dashboard keeps PocketBase\'s own policy', "base-uri 'none'" not in (h.get('Content-Security-Policy') or ''))
# Caching (server/pocketbase-main.go): a file at its content-hash address (?v=, as the built pages link it) may be
# kept a year; the same file with a wrong hash, the pages, and untagged files get no such header.
import re
with urllib.request.urlopen(B+'/') as f: page = f.read().decode()
tag = re.search(r'src="(/sw-register\.js\?v=[0-9a-f]{10})"', page)
s,h = get(tag.group(1)) if tag else (0, {})
check('a content-hashed file is cached for a year (immutable)', s == 200 and (h.get('Cache-Control') or '') == 'public, max-age=31536000, immutable')
s,h = get('/sw-register.js?v=0000000000'); check('…but not at a wrong hash', s == 200 and 'immutable' not in (h.get('Cache-Control') or ''))
s,h = get('/sw-register.js'); check('…nor untagged', 'immutable' not in (h.get('Cache-Control') or ''))
s,h = get('/'); check('…nor a page', 'immutable' not in (h.get('Cache-Control') or ''))
# Page not found (server/pocketbase-main.go): an address that isn't there gets the site's own page with status 404
# (and the same strict CSP); the API and the dashboard keep PocketBase's JSON answer; sheet links and the service
# worker still work.
# GET a path: (status, content type, body text), errors included.
def page_of(path):
    try:
        with urllib.request.urlopen(B+path) as f: return f.status, f.headers.get('Content-Type') or '', f.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.headers.get('Content-Type') or '', e.read().decode()
s,t,body = page_of('/nope')
check('an unknown address gets the 404 page with status 404', s == 404 and t.startswith('text/html') and 'class="lost"' in body and 'href="/"' in body)
s,h = get('/nope'); check('…with the strict CSP', "script-src 'self'" in (h.get('Content-Security-Policy') or ''))
s,t,body = page_of('/media/nope.webp'); check('…also for a missing file', s == 404 and 'class="lost"' in body)
s,t,body = page_of('/api/nope'); check('an unknown API address keeps the JSON 404', s == 404 and t.startswith('application/json'))
s,t,body = page_of('/someone-else/12345678'); check('a sheet link still opens the sheet page', s == 200 and 'sheet-boot.js' in body)
s,t,body = page_of('/sw.js'); check('the service worker is still served', s == 200 and 'javascript' in t)
s,t,body = page_of('/404'); check('/404 is just the 404 page (status 404)', s == 404 and 'class="lost"' in body)
# Clean addresses (#526): pages open at /<name>; /<name>.html answers 301 there, query kept. Short addresses: /admin/
# and /screen (302, query kept), and nothing else changes
import http.client
def head_of(path):
    u = urllib.parse.urlsplit(B); c = http.client.HTTPConnection(u.hostname, u.port); c.request('GET', path); r = c.getresponse(); r.read(); c.close()
    return r.status, r.getheader('Location')
s,t,body = page_of('/admin'); check('/admin is the staff page', s == 200 and 'admin.js' in body)
check('…/admin/ goes there, and /admin.html with ?… too', head_of('/admin/') == (302, '/admin') and head_of('/admin.html?x=1') == (301, '/admin?x=1'))
check('/404.html and /index.html: 301 to /404 and /', head_of('/404.html') == (301, '/404') and head_of('/index.html') == (301, '/'))
check('…but /Admin and /admin/x are still not found', page_of('/Admin')[0] == 404 and page_of('/admin/x')[0] == 404)
# A request body over 2 MB is refused before it's read (a few 30 MB posts could fill the server's memory)
try:
    r = urllib.request.Request(B+'/api/collections/notes/records', data=b'{"text":"' + b'x'*(3<<20) + b'"}', headers={'content-type':'application/json'}, method='POST')
    with urllib.request.urlopen(r) as f: s = f.status
except urllib.error.HTTPError as e: s = e.code
except Exception as e: s = 'reset' if 'reset' in str(e).lower() or 'broken pipe' in str(e).lower() else -1   # refused before it was read: the server hangs up mid-upload
check('a 3 MB request body is refused (413, or cut off while sending): got %s' % s, s in (413, 'reset'))
# ── Rate limits ─────────────────────────────────────────────────────────────────────────────────────────────
# Over the limit, the server answers 429. Per account first: 10 wrong passwords for one address lock it for 15 minutes,
# whatever the IP. Then per IP, set for a whole convention on one Wi-Fi (migration 1762800000): 100 password tries a
# minute across addresses, 150 code requests in 10 minutes.
# the two accounts are made by the test superuser: the API refuses sign-up requests since #45
SU0 = json.loads(urllib.request.urlopen(urllib.request.Request(B+'/api/collections/_superusers/auth-with-password', data=json.dumps({'identity':'admin@example.test','password':'TestPass-12345'}).encode(), headers={'content-type':'application/json'})).read())['token']
for n in ('lockme', 'rushme'): post('/api/collections/users/records', {'email': n+'@example.test', 'password': 'Right-pass-123', 'passwordConfirm': 'Right-pass-123'}, SU0)
codes = [post('/api/collections/users/auth-with-password', {'identity':'lockme@example.test','password':'wrong-%d' % i}) for i in range(11)]
check('ten wrong passwords for one account lock it (429 on the 11th)', codes[:10].count(429) == 0 and codes[10] == 429)
check('…even the right password, until the 15 minutes are over', post('/api/collections/users/auth-with-password', {'identity':'lockme@example.test','password':'Right-pass-123'}) == 429)
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(30) as ex: codes = list(ex.map(lambda i: post('/api/collections/users/auth-with-password', {'identity':'rushme@example.test','password':'wrong-%d' % i}), range(30)))
check('…also when the tries are sent all at once (30 together: at most 10 get checked)', codes.count(429) >= 20)
# (the per-IP numbers are read from the settings: earlier tests in the run share this IP and its counts)
su = json.loads(urllib.request.urlopen(urllib.request.Request(B+'/api/collections/_superusers/auth-with-password', data=json.dumps({'identity':'admin@example.test','password':'TestPass-12345'}).encode(), headers={'content-type':'application/json'})).read())['token']
rules = {r['label']: r['maxRequests'] for r in json.loads(urllib.request.urlopen(urllib.request.Request(B+'/api/settings', headers={'Authorization': su})).read())['rateLimits']['rules']}
check('per-IP limits fit a room full of players on one Wi-Fi (150 sign-ups and code requests, 100 password tries)', rules.get('*:requestOTP') == 150 and rules.get('users:create') == 150 and rules.get('*:authWithPassword') == 100 and rules.get('/api/') == 3000)
codes = [post('/api/collections/users/auth-with-password', {'identity':'more%d@example.test' % i,'password':'wrong'}) for i in range(110)]
check('…but password guessing across accounts is still limited per IP', 429 in codes)
codes = [post('/api/collections/users/request-otp', {'email':'hall%d@example.test' % i}) for i in range(155)]
check('…and so are code requests', 429 in codes)
# A table on one wifi shares one address (#352 item 5): its lines and pings (POST /api/board/live, up to 5 a second per
# device) have their own 600 a minute, so a busy evening of marks never uses up the 240 board calls its moves need.
codes = [post('/api/board/live', {'table': 'x', 'k': 'ping', 'x': 0, 'y': 0}) for i in range(250)]
check('250 marks a minute from one address are let through (#352)', 429 not in codes)
check('…and the table\'s moves still get through after them', post('/api/board/move', {'table': 'x', 'id': 'x', 'x': 0, 'y': 0}) != 429)
# Public sheets open without signing in (#548, server/public_read.go): signed-out reads of sheets, trackers and notes
# have their own 30 a minute per address (an IPv6 /64 as one: server/public_read_test.go). A missing id counts too.
codes = [get('/api/collections/characters/records/nosuchsheet%04d' % i)[0] for i in range(31)]
check('30 signed-out sheet reads a minute from one address are answered, the 31st gets 429 (#548)', 429 not in codes[:30] and codes[30] == 429)
cid = json.loads(urllib.request.urlopen(urllib.request.Request(B+'/api/collections/characters', headers={'Authorization': su})).read())['id']
check('…also when the address names the collection by its id or in capitals (review of #548)', all(get(p)[0] == 429 for p in ('/api/collections/%s/records/x' % cid, '/api/collections/CHARACTERS/records/x')))
check('…and a signed-in account isn\'t held by it', urllib.request.urlopen(urllib.request.Request(B+'/api/collections/characters/records?perPage=1', headers={'Authorization': su})).status == 200)
print('ALL PASS' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
