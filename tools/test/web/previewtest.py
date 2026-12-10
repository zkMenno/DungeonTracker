# Link previews (#546, server/link_previews.go): the staff routes (/api/admin/previews), who may use them, the picture
# made from an upload, the admin log, and the tags the served pages carry: settings → page, page → default → built,
# public sheets' own previews (private ones tell nothing), escaping, and "back to default".
# Run: python3 tools/test/web/previewtest.py [server URL]; needs the test superuser (tools/devserver.sh).
import os, io, json, re, struct, sys, time, uuid, zlib, urllib.request, urllib.error, html
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, check, all_ok, _su   # the shared test helpers (#534)
def raw(method, path, data=None, hdr=None):
    r = urllib.request.Request(B + path, method=method, data=data, headers=hdr or {})
    try:
        with urllib.request.urlopen(r) as f: return f.status, f.read(), f.headers
    except urllib.error.HTTPError as e: return e.code, e.read(), e.headers
    except (urllib.error.URLError, ConnectionError): return 413, b'', {}   # the body limit closes the line on a too-big body
def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    s, b, _ = raw(method, path, json.dumps(body).encode() if body is not None else None, h)
    try: return s, json.loads(b or b'null')
    except ValueError: return s, None
def form(path, tok, fields, image=None):
    bd = uuid.uuid4().hex; out = io.BytesIO()
    for k, v in fields.items():
        out.write(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (bd, k, v)).encode())
    if image is not None:
        out.write(('--%s\r\nContent-Disposition: form-data; name="image"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n' % bd).encode() + image + b'\r\n')
    out.write(('--%s--\r\n' % bd).encode())
    s, b, _ = raw('POST', path, out.getvalue(), {'content-type': 'multipart/form-data; boundary=' + bd, **({'Authorization': tok} if tok else {})})
    try: return s, json.loads(b or b'null')
    except ValueError: return s, None
def png(w, h):   # a plain grey PNG of w × h
    row = b'\x00' + b'\x80' * (w * 3)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(row * h)) + chunk(b'IEND', b'')
def tags(path):
    s, b, _ = raw('GET', path)
    return s, {m.group(1): html.unescape(m.group(2)) for m in re.finditer(r'<meta (?:property|name)="((?:og|twitter):[a-z:_]+|description)" content="([^"]*)">', b.decode())}, b.decode()

SU = _su()
n = str(int(time.time() * 1000))[-8:]
# staff (both roles, set up) and a player: tokens by impersonation (the two-step sign-in has its own test, admintest)
MADE = []   # the staff accounts this test makes: removed at the end (admintest counts the staff list)
def staff(role, setup=True):
    s, r = req('POST', '/api/collections/staff/records', {'email': role + ('' if setup else 'new') + n + '@example.test', 'password': 'Pw-' + n + 'xxxxxx', 'passwordConfirm': 'Pw-' + n + 'xxxxxx', 'role': role, 'name': role.title() + ' ' + n, 'totp_secret': 'JBSWY3DPEHPK3PXP' if setup else ''}, SU)
    MADE.append(r['id'])
    return req('POST', '/api/collections/staff/impersonate/' + r['id'], {'duration': 600}, SU)[1]['token']
ADM, MOD, NEW = staff('admin'), staff('moderator'), staff('moderator', False)
s, u = req('POST', '/api/collections/users/records', {'email': 'pv' + n + '@example.test', 'username': 'pv' + n, 'password': 'Pw-' + n + 'xxxxxx', 'passwordConfirm': 'Pw-' + n + 'xxxxxx'}, SU)
PLAYER = req('POST', '/api/collections/users/impersonate/' + u['id'], {'duration': 600}, SU)[1]['token']
for p in ['default', 'home', 'help', 'sheet']: req('DELETE', '/api/admin/previews/' + p, tok=ADM)   # a clean start

# ── who may use the routes ──
s, d = req('GET', '/api/admin/previews', tok=MOD)
check('a moderator lists the 9 pages with what the build wrote', s == 200 and [p['page'] for p in d['pages']] == ['default', 'home', 'help', 'dm', 'legal', 'support', 'try', 'map', 'sheet'] and d['pages'][1]['built']['title'])
for who, t in [('signed out', None), ('a player', PLAYER), ('staff without the app set up', NEW)]:
    check(who + ' gets 404 (list, save, reset)', req('GET', '/api/admin/previews', tok=t)[0] == 404 and form('/api/admin/previews/home', t, {'title': 'x'})[0] == 404 and req('DELETE', '/api/admin/previews/home', tok=t)[0] == 404)
check('an unknown page is 404', form('/api/admin/previews/admin', ADM, {'title': 'x'})[0] == 404)

# ── built tags before any setting ──
s, t0, page0 = tags('/help.html')
check('without settings help.html keeps its built tags', s == 200 and t0.get('og:title') and re.search(r'/media/og-image\.jpg\?v=[0-9a-f]{10}$', t0.get('og:image', '')) and t0.get('twitter:title') == t0.get('og:title') and t0.get('twitter:image') == t0.get('og:image'))
s, ts, _ = tags('/support')
check('/support has its own built title and description', s == 200 and ts.get('og:title') == 'Support - Dungeon Tracker' and ts.get('description') != t0.get('description'))

# ── saving ──
s, d = form('/api/admin/previews/help', MOD, {'title': 'Help me, Dungeon Tracker', 'description': 'All the answers', 'alt': 'A map'})
check('a moderator saves help’s title and description', s == 200 and d['title'] == 'Help me, Dungeon Tracker')
s, t, _ = tags('/help.html')
check('help.html carries them at once, the built picture kept', t.get('og:title') == 'Help me, Dungeon Tracker' and t.get('og:description') == 'All the answers' and t.get('description') == 'All the answers' and t.get('twitter:title') == 'Help me, Dungeon Tracker' and re.search(r'/media/og-image\.jpg\?v=[0-9a-f]{10}$', t.get('og:image', '')))
check('addresses use the host asked for', t.get('og:url', '').startswith(B))
s, d = form('/api/admin/previews/default', ADM, {'description': 'Default words'}, png(500, 900))
check('the default with a tall picture', s == 200 and d['image'].startswith('/og-image/default-'))
s, b, h = raw('GET', d['image'])
w, hh = (struct.unpack('>HH', b[m.start() + 5:m.start() + 9])[::-1] if (m := re.search(b'\xff\xc0|\xff\xc2', b)) else (0, 0))
check('the picture is a 1200 × 630 JPEG, public, no metadata', s == 200 and h.get('Content-Type') == 'image/jpeg' and (w, hh) == (1200, 630) and b'Exif' not in b)
s, t, _ = tags('/try.html')
check('a page with no settings of its own takes the default (picture and description), keeps its built title', t.get('og:description') == 'Default words' and '/og-image/default-' in t.get('og:image', '') and t.get('og:title') == tags('/try.html')[1].get('og:title') and t.get('og:image:width') == '1200')
s, t, _ = tags('/help.html')
check('help keeps its own description over the default, takes the default picture', t.get('og:description') == 'All the answers' and '/og-image/default-' in t.get('og:image', ''))
s, t, _ = tags('/')
check('the home page follows the default too', t.get('og:description') == 'Default words')
# a repeat fetch of an unchanged page is a 304 with no body (#779): chat apps and returning visitors re-fetch often
s, b1, h1 = raw('GET', '/help.html'); tag = h1.get('ETag') or ''
s2, b2, h2 = raw('GET', '/help.html', hdr={'If-None-Match': tag})
s3, _, h3 = raw('GET', '/help.html', hdr={'If-None-Match': 'W/"x", ' + tag, 'Accept-Encoding': 'gzip'})
check('a preview page sends an ETag; the same tag back is a 304 with no body (gzip too, in a list)', s == 200 and tag.startswith('W/"') and s2 == 304 and b2 == b'' and h2.get('ETag') == tag and s3 == 304, (s, tag, s2, s3))
# HEAD asks /help itself: /help.html is a 301 there, and Python 3.12's urllib follows a HEAD's redirect as a GET (CI, 10 Dec)
hd = (raw('HEAD', '/help', hdr={'If-None-Match': tag})[0], raw('HEAD', '/help')[:2])
check('HEAD with the tag is a 304 too, without it a 200 with no body', hd == (304, (200, b'')), hd)
form('/api/admin/previews/help', MOD, {'title': 'Help me, Dungeon Tracker', 'description': 'All the answers, now more'})
s4, b4, h4 = raw('GET', '/help.html', hdr={'If-None-Match': tag})
check('a saved change: the old tag gets the new page and a new tag', s4 == 200 and b'now more' in b4 and h4.get('ETag') not in (None, tag), (s4, h4.get('ETag')))
form('/api/admin/previews/help', MOD, {'title': 'Help me, Dungeon Tracker', 'description': 'All the answers'})
_, _, m1 = tags('/map/AAAA1111'); _, t, m2 = tags('/map/BBBB2222')
check('a table code never reaches another visitor’s /map page (kept pages use the built address)', 'AAAA1111' not in m2 and 'BBBB2222' not in m1 and t.get('og:url', '').endswith('/map'))

# ── limits, escaping ──
check('a title over 70 characters is refused', form('/api/admin/previews/home', ADM, {'title': 'x' * 71})[0] == 400)
check('a description over 200 characters is refused', form('/api/admin/previews/home', ADM, {'description': 'x' * 201})[0] == 400)
check('a fake picture is refused', form('/api/admin/previews/home', ADM, {}, b'<svg xmlns="http://www.w3.org/2000/svg"/>' + b' ' * 100)[0] == 400)
check('a picture over 2 MB is refused', form('/api/admin/previews/home', ADM, {}, b'\x89PNG' + b'0' * (2 * 1024 * 1024 + 10))[0] in (400, 413))
s, d = form('/api/admin/previews/home', ADM, {'title': '"><script>alert(1)</script>'})
s, t, page = tags('/')
check('a title with markup comes out inert', s == 200 and '<script>alert(1)' not in page.split('<title>')[0] and t.get('og:title') == '"><script>alert(1)</script>')

# ── public sheets ──
# characters from the saved D&D Beyond answers (tools/test/fixtures/ddb), then the sheet data a sync stores
def char(vis, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': u['id'], 'pack': 'bare', 'data': {'id': ddb}, 'visibility': vis}, PLAYER)
    data = {'id': ddb, 'name': 'Brindle', 'avatar': 'https://www.dndbeyond.com/avatars/1/2.jpeg', 'race': {'name': 'Halfling'}, 'classes': [{'name': 'Rogue', 'level': 3}, {'name': 'Bard', 'level': 2}]}
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'data': data}, PLAYER)
    return s, c
s, pub = char('public', 900000001)
s, prv = char('private', 900000002)
s, t, _ = tags('/pv%s/%d' % (n, pub['ddb_id']))
check('a public sheet shows its character: name, species, classes, portrait as a small card', s == 200 and t.get('og:title') == pub['name'] and t.get('og:description') == 'Halfling Rogue 3 / Bard 2, level 5' and t.get('og:image') == 'https://www.dndbeyond.com/avatars/1/2.jpeg' and t.get('twitter:card') == 'summary')
s, t, page = tags('/pv%s/%d' % (n, prv['ddb_id']))
check('a private sheet tells nothing about its character', s == 200 and prv['name'] not in page and 'Halfling' not in page and 'Bard 2' not in page)
sp = '/pv%s/%d' % (n, pub['ddb_id']); _, _, hp = raw('GET', sp); ptag = hp.get('ETag') or ''
check('a public sheet: the same tag back is a 304 (#779)', ptag and raw('GET', sp, hdr={'If-None-Match': ptag})[0] == 304, ptag)
req('PATCH', '/api/collections/characters/records/' + pub['id'], {'visibility': 'private'}, PLAYER)
check('made private: its old tag gets a 200, not a 304 of the old preview', raw('GET', sp, hdr={'If-None-Match': ptag})[0] == 200)
s, t, page = tags('/pv%s/%d' % (n, pub['ddb_id']))
check('made private: its preview goes at once', pub['name'] not in page and 'Bard 2' not in page)
form('/api/admin/previews/sheet', MOD, {'title': 'A hero’s sheet'})
check('private sheets take the "sheet" setting', tags('/pv%s/%d' % (n, prv['ddb_id']))[1].get('og:title') == 'A hero’s sheet')

# ── the log, back to default ──
s, lg = req('GET', '/api/admin/log', tok=ADM)
acts = [(r['action'], r['target']) for r in (lg or {}).get('items', [])]
check('saves are in the admin log with the page', ('preview', 'help') in acts and ('preview', 'default') in acts)
for p in ['help', 'default', 'home', 'sheet']: req('DELETE', '/api/admin/previews/' + p, tok=MOD)
s, lg = req('GET', '/api/admin/log', tok=ADM)
check('a reset is logged', ('preview-reset', 'help') in [(r['action'], r['target']) for r in lg.get('items', [])])
s, t, page = tags('/help.html')
check('back to default: help.html is the built page again', page == page0)
check('a removed picture’s address is 404', raw('GET', d['image'] if d.get('image') else '/og-image/default-1.jpg')[0] == 404)
# leave no accounts behind (the staff list and player counts of later tests)
for i in MADE: req('DELETE', '/api/collections/staff/records/' + i, tok=SU)
req('DELETE', '/api/collections/users/records/' + u['id'], tok=SU)
print('ALL PASS' if all_ok() else 'SOMETHING FAILED'); sys.exit(0 if all_ok() else 1)
