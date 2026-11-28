# Server test: own portraits (#83; server/portrait.go, pb_migrations/1763800000_own_portrait.js).
# Why: an uploaded picture is personal data from a stranger's phone, so this pins what the privacy page promises:
#   • the stored file is a 512 × 512 JPEG with no metadata (the fixture photo carries GPS, camera and a rotate tag)
#   • only the owner can set or remove it, only through /api/portrait/{id}: the records API refuses every way of
#     touching the field (upload, "portrait-", a changed name, on create), signed out gets 401, others 404
#   • who can open it follows the sheet: owner, party, the campaign's DM; a stranger only while the sheet is open to
#     anyone signed in; signed out never; private: the owner only
#   • too big, not a picture, or a small file that unpacks into a huge picture: refused
#   • served with a short private cache; an upload never undoes a change made to the character meanwhile
#   • the file really leaves the disk when replaced, when switched back, with the character and with the account
#     (the 3 Nov lesson: pb_migrations/1763200000_drop_user_avatar.js)
# Uses the saved D&D Beyond answers: Corwin (900000001) and Pip (900000002), campaign Saltreach Crossing. A superuser
# stands in for "the D&D Beyond proof worked" (verified, tables.dm), as in dmreadtest.py. Own accounts (prt*).
# Needs the server's data folder to look on disk: PB_DATA (default /home/claude/pbtest/pb_data, tools/devserver.sh).
# Run: python3 tools/test/web/portraittest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, os, struct, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid, zlib
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
DATA = os.environ.get('PB_DATA') or os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data')
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()

# One request: (status, parsed JSON answer or raw bytes). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    except (urllib.error.URLError, ConnectionError): return 0, 'cut off'   # the server refused a too-big body mid-send
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
# A multipart body with fields and one file part: (bytes, content type).
def form(fields=None, name='file', data=b'', fname='p.jpg', ftype='image/jpeg'):
    k = uuid.uuid4().hex; out = b''
    for f, v in (fields or {}).items():
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, f, v)).encode()
    if name:
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (k, name, fname, ftype)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k
# An upload; one wait of a minute when this address hit the upload limit (20 a minute: this test sends about 17)
def up(cid, tok, data=PHOTO, **kw):
    r = req('POST', '/api/portrait/' + cid, None, tok, *form(data=data, **kw))
    if r[0] == 429: time.sleep(61); r = req('POST', '/api/portrait/' + cid, None, tok, *form(data=data, **kw))
    return r
drop = lambda cid, tok: req('DELETE', '/api/portrait/' + cid, tok=tok)
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
# Signs up <n>@example.test and signs in: (token, user id).
def user(n):
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n}); return d['token'], d['record']['id']
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + str(got)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
CH = req('GET', '/api/collections/characters', tok=SU)[1]['id']
mk = lambda tok, owner, ddb, vis: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'pack': 'bare', 'data': {'id': ddb}, 'visibility': vis}, tok)[1]
patch = lambda rid, body, tok: req('PATCH', '/api/collections/characters/records/' + rid, body, tok)
rec = lambda rid: req('GET', '/api/collections/characters/records/' + rid, tok=SU)[1]
on_disk = lambda rid, name: os.path.exists(os.path.join(DATA, 'storage', CH, rid, name)) if name else False
def files_of(rid):
    # the folder can vanish between "is it there" and "list it" while PocketBase is clearing it (CI, 13 Nov): that's empty
    try: return sorted(os.listdir(os.path.join(DATA, 'storage', CH, rid)))
    except FileNotFoundError: return []
# PocketBase removes a deleted record's files in the background, a moment after the 204, so the deletion checks
# wait up to 5 s for the folder to empty (a CI run on 12 Nov looked too soon)
def gone(rid, name):
    for _ in range(50):
        if not on_disk(rid, name) and files_of(rid) == []: return True
        time.sleep(0.1)
    return False
def ftoken(tok): return req('POST', '/api/files/token', tok=tok)[1]['token']
# Can this account (tok, or None for signed out) open the character's picture?
def opens(rid, name, tok):
    q = '?token=' + ftoken(tok) if tok else ''
    s, b = req('GET', '/api/files/' + CH + '/' + rid + '/' + urllib.parse.quote(name) + q)
    return s == 200 and isinstance(b, bytes) and b[:2] == b'\xff\xd8'
# The Cache-Control header the picture is served with
def cache_of(rid, name, tok):
    with urllib.request.urlopen(B + '/api/files/' + CH + '/' + rid + '/' + urllib.parse.quote(name) + '?token=' + ftoken(tok)) as f: return f.headers.get('Cache-Control', '')
# (the local storage keeps a <file>.attrs beside each file: its content type; it goes with the file)
# A JPEG's size from its SOF segment, and whether it has any APPn segment (metadata lives there).
def jpeg_info(b):
    i, app = 2, False
    while i + 4 <= len(b) and b[i] == 0xFF:
        m, n = b[i + 1], struct.unpack('>H', b[i + 2:i + 4])[0]
        if 0xE0 <= m <= 0xEF: app = True
        if m in (0xC0, 0xC1, 0xC2): h, w = struct.unpack('>HH', b[i + 5:i + 9]); return w, h, app
        i += 2 + n
    return None, None, app
# A tiny PNG that unpacks into w × h colour pixels (a "decompression bomb" when big: 4 bytes a pixel once decoded).
def png_bomb(w, h):
    row = b'\x00' + b'\x00' * (3 * w); z = zlib.compressobj(9); body = b''.join(z.compress(row) for _ in range(h)) + z.flush()
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', body) + chunk(b'IEND', b'')

(ta, ia), (tb, ib), (ts, iz), (te, ie) = [user('prt' + x) for x in 'abse']
A = mk(ta, ia, 900000001, 'party'); Bc = mk(tb, ib, 900000002, 'party')
C1 = A.get('campaign'); check('both characters are in one campaign', C1 and Bc.get('campaign') == C1, [A, Bc])
for c in (A, Bc): patch(c['id'], {'verified': True}, SU)
s, l = req('GET', '/api/collections/tables/records?filter=' + urllib.parse.quote("kind='campaign' && campaign='" + C1 + "'"), tok=SU)
T1 = l['items'][0]['id'] if s == 200 and l['items'] else req('POST', '/api/collections/tables/records', {'kind': 'campaign', 'campaign': C1, 'name': 'Saltreach Crossing'}, SU)[1]['id']
DM0 = req('GET', '/api/collections/tables/records/' + T1, tok=SU)[1].get('dm', '')   # given back at the end (#229)
check('prte holds the campaign table\'s DM seat', req('PATCH', '/api/collections/tables/records/' + T1, {'dm': ie}, SU)[0] == 200)

# ── Upload and what is stored ──
check('the fixture photo has a location, a camera and a rotate tag', b'SECRET-TAG' in PHOTO and b'Exif' in PHOTO)
s, d = up(A['id'], ta); name = (d or {}).get('portrait', '') if s == 200 else ''
check('the owner uploads a photo', s == 200 and name.endswith('.jpg'), (s, d))
check('the character record names the picture', rec(A['id']).get('portrait') == name)
path = os.path.join(DATA, 'storage', CH, A['id'], name); stored = open(path, 'rb').read() if os.path.exists(path) else b''
w, h, app = jpeg_info(stored)
check('stored as a 512 × 512 JPEG', stored[:2] == b'\xff\xd8' and (w, h) == (512, 512), (w, h))
check('no metadata left (no APP segments, no camera, no location)', not app and b'SECRET-TAG' not in stored and b'Exif' not in stored and b'GPS' not in stored)
check('much smaller than the upload', 0 < len(stored) < 120 << 10, len(stored))
check('no thumbnails or other files beside it (only the storage\'s own .attrs note)', files_of(A['id']) == [name, name + '.attrs'], files_of(A['id']))

# ── Who can write it ──
check('signed out can\'t upload (401)', up(A['id'], None)[0] == 401)
check('a party member can\'t upload to someone else\'s character (404)', up(A['id'], tb)[0] == 404)
check('a stranger can\'t either (404, same as a missing one)', up(A['id'], ts)[0] == 404 and up('xxxxxxxxxxxxxxx', ts)[0] == 404)
check('the DM can\'t (404)', up(A['id'], te)[0] == 404)
check('a stranger can\'t switch it back (404)', drop(A['id'], ts)[0] == 404 and rec(A['id']).get('portrait') == name)
check('records API: uploading the field is refused', req('PATCH', '/api/collections/characters/records/' + A['id'], None, ta, *form(name='portrait', data=PHOTO))[0] == 400)
check('records API: "portrait-" is refused', patch(A['id'], {'portrait-': [name]}, ta)[0] == 400)
check('records API: clearing or renaming it is refused', patch(A['id'], {'portrait': ''}, ta)[0] == 400 and patch(A['id'], {'portrait': 'x.jpg'}, ta)[0] == 400)
check('records API: a new character can\'t come with one', req('POST', '/api/collections/characters/records', None, ta, *form({'ddb_id': '900000003', 'owner': ia, 'pack': 'bare', 'data': '{}'}, name='portrait', data=PHOTO))[0] == 400)
check('records API: sending the same name back with other changes is fine', patch(A['id'], {'portrait': name, 'units': 'metric'}, ta)[0] == 200)
check('…and the picture is untouched by all that', rec(A['id']).get('portrait') == name and on_disk(A['id'], name))

# ── Who can see it ──
check('owner sees it', opens(A['id'], name, ta))
cc = cache_of(A['id'], name, ta)
check('browsers keep it 10 minutes at most, shared caches not at all', 'private' in cc and 'max-age=600' in cc and '2592000' not in cc, cc)
check('party member sees it', opens(A['id'], name, tb))
check('the campaign\'s DM sees it', opens(A['id'], name, te))
check('a stranger doesn\'t (party sheet)', not opens(A['id'], name, ts))
check('signed out doesn\'t', not opens(A['id'], name, None))
patch(A['id'], {'visibility': 'public'}, ta)
check('anyone signed in sees it once the sheet is open to everyone signed in', opens(A['id'], name, ts))
check('signed out still doesn\'t', not opens(A['id'], name, None))
patch(A['id'], {'visibility': 'private'}, ta)
check('private: the owner still sees it', opens(A['id'], name, ta))
check('private: party, DM and stranger don\'t', not any(opens(A['id'], name, t) for t in (tb, te, ts)))
patch(A['id'], {'visibility': 'party'}, ta)

# ── Refused uploads ──
s, d = up(A['id'], ta, data=os.urandom(5 * 1024 * 1024 + 10)); check('over 5 MB: refused (413, or cut off before it all arrives)', s in (413, 0), (s, d))
s, d = up(A['id'], ta, data=b'not a picture at all', fname='x.jpg'); check('not a picture: refused (400)', s == 400, (s, d))
s, d = up(A['id'], ta, data=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;', fname='x.gif', ftype='image/gif'); check('a GIF: refused (400)', s == 400, (s, d))
bomb = png_bomb(7000, 7000); s, d = up(A['id'], ta, data=bomb, fname='x.png', ftype='image/png')
check('a %d KB file that unpacks to 49 MP (196 MB): refused (400)' % (len(bomb) >> 10), s == 400, (s, d))
s, d = req('POST', '/api/portrait/' + A['id'], None, ta, *form(name=None)); check('no file: refused (400)', s == 400, (s, d))
check('refused uploads left the picture alone', rec(A['id']).get('portrait') == name and files_of(A['id']) == [name, name + '.attrs'], files_of(A['id']))

# ── An upload never puts back an older copy of the rest of the record (review, 12 Nov: a visibility change made
#    while a picture was being made used to be undone, opening a private sheet again) ──
res = []
th = threading.Thread(target=lambda: res.append(up(A['id'], ta)[0])); th.start(); time.sleep(0.05)
pv = patch(A['id'], {'visibility': 'private'}, ta)[0]; th.join()
r = rec(A['id']); name = r.get('portrait')
check('a visibility change made during an upload stays', pv == 200 and res == [200] and r.get('visibility') == 'private', (pv, res, r.get('visibility')))
check('…and only the new picture is on disk', files_of(A['id']) == [name, name + '.attrs'], files_of(A['id']))
patch(A['id'], {'visibility': 'party'}, ta)

# ── Replace, switch back, and deletion ──
s, d = up(A['id'], ta, fname='again.jpg'); new = (d or {}).get('portrait', '')
check('a new picture replaces the old one on disk', s == 200 and new and new != name and files_of(A['id']) == [new, new + '.attrs'], files_of(A['id']))
s, d = drop(A['id'], ta)
check('switching back clears it and deletes the file', s == 200 and rec(A['id']).get('portrait') == '' and files_of(A['id']) == [], files_of(A['id']))
u0 = rec(A['id']).get('updated')
check('switching back twice is fine', drop(A['id'], ta)[0] == 200)
check('…and the second time saves nothing (no realtime event for the viewers; #69 review)', rec(A['id']).get('updated') == u0, (u0, rec(A['id']).get('updated')))
s, d = up(A['id'], ta); n1 = d.get('portrait')
req('DELETE', '/api/collections/characters/records/' + A['id'], tok=ta)
check('removing the character deletes its picture from disk', gone(A['id'], n1), files_of(A['id']))
s, d = up(Bc['id'], tb); n2 = d.get('portrait')
check('(prtb uploads one too)', s == 200 and on_disk(Bc['id'], n2))
check('deleting the account (the superuser: a player\'s own delete needs an emailed code since #453)', req('DELETE', '/api/collections/users/records/' + ib, tok=SU)[0] == 204)
check('…deletes its characters\' pictures from disk', req('GET', '/api/collections/characters/records/' + Bc['id'], tok=SU)[0] == 404 and gone(Bc['id'], n2), files_of(Bc['id']))

# the shared campaign table's DM seat back as it was: the next test on this server starts from its own state (#229:
# rolltest's "a roll to the DM while the table has none" found prte still seated)
req('PATCH', '/api/collections/tables/records/' + T1, {'dm': DM0}, SU)
print('portraits:', 'all passed' if ok else 'FAILED'); sys.exit(0 if ok else 1)
