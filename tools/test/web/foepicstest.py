# Server test of the DM's own enemy token pictures (#278 job 2: server/foe_pics.go, pb_migrations/1764300000_foe_pics.js,
# board_hooks.js picsOf / picsChanged / foePic, board_utils.js foesSummary's "pv").
# Why: a DM's picture is stored data that players' boards load. Menno (19 Nov): a new collection like board_maps, and
# players get a picture only while that enemy stands on their board (pictures the DM prepared stay hidden). This pins:
#   • the DM uploads a picture for their own saved enemy type; it is stored as a PNG at most 512 px, see-through kept,
#     with nothing of the original file (no metadata); a second upload replaces it
#   • nobody else can set or remove it (another DM naming the same type id gets their own nothing: 404), a type that
#     isn't saved yet, a non-picture and an over-10 MB file are refused
#   • only the owner reads the foe_pics record or its file; players, the tablet and outsiders read nothing there
#   • the board's foes carry pv (a version) for a copy whose type has a picture, never the type's id or the record's
#   • GET /api/board/foe/{table}/{copy} gives the picture to the DM, a seated player and the live tablet; an outsider,
#     another table's address, a copy not on the board and a bad token get 404; a picture of a type with no copy in
#     the fight is unreachable
#   • replacing the picture changes pv (open boards reload it); removing it drops pv; deleting the type or the account
#     removes the picture
# Run: python3 tools/test/web/foepicstest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import urllib.parse, json, os, struct, sys, urllib.error, urllib.request, uuid, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)
HERE = os.path.dirname(os.path.abspath(__file__))

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def raw(path):
    try:
        with urllib.request.urlopen(B + path) as f: return f.status, f.read()
    except urllib.error.HTTPError as e: return e.code, b''
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# this server is shared with earlier tests, some of which leave a proof on Pip (900000002): clear it, since a copy of a
# character another account has verified can't sit at a table (#287)
for c in req('GET', '/api/collections/characters/records?perPage=50&filter=' + urllib.parse.quote('ddb_id=900000002 && verified=true'), tok=_su())[1].get('items', []):
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': False}, _su())
# the suite's earlier tests join tables from this same address within the minute: saving the rate limits unchanged
# resets PocketBase's per-IP counters (as feedbacktest does), so they don't count against this test's joins
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
R = uuid.uuid4().hex[:6]   # fresh accounts on every run (a server already used keeps the last run's)
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

# ── Pictures made here (no image library needed) ──────────────────────────────────────────
def png(w, h, px):   # px(x, y) → (r, g, b, a); an RGBA PNG with a text chunk that must not survive
    rows = b''.join(b'\x00' + b''.join(bytes(px(x, y)) for x in range(w)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + ch(b'tEXt', b'Comment\x00secret-location-48.85N') + ch(b'IDAT', zlib.compress(rows)) + ch(b'IEND', b'')
def png_read(b):     # → (w, h, colour type, chunk names, RGBA rows) for an 8-bit RGBA or RGB PNG
    assert b[:8] == b'\x89PNG\r\n\x1a\n'
    i, names, idat = 8, [], b''
    while i < len(b):
        n = struct.unpack('>I', b[i:i+4])[0]; t = b[i+4:i+8]; d = b[i+8:i+8+n]; names.append(t.decode()); i += 12 + n
        if t == b'IHDR': w, h, depth, ct = struct.unpack('>IIBB', d[:10])
        if t == b'IDAT': idat += d
    bpp = 4 if ct == 6 else 3; data = zlib.decompress(idat); stride = w * bpp; out = []; prev = bytearray(stride)
    for y in range(h):
        f = data[y*(stride+1)]; row = bytearray(data[y*(stride+1)+1:(y+1)*(stride+1)])
        for x in range(stride):
            a = row[x-bpp] if x >= bpp else 0; up = prev[x]; c = prev[x-bpp] if x >= bpp else 0
            if f == 1: row[x] = (row[x] + a) & 255
            elif f == 2: row[x] = (row[x] + up) & 255
            elif f == 3: row[x] = (row[x] + (a + up) // 2) & 255
            elif f == 4:
                p = a + up - c; pa, pb, pc = abs(p-a), abs(p-up), abs(p-c)
                row[x] = (row[x] + (a if pa <= pb and pa <= pc else up if pb <= pc else c)) & 255
        out.append(bytes(row)); prev = row
    return w, h, ct, names, out
# a 900 × 600 red disc on a see-through background (a cut-out monster)
DISC = png(900, 600, lambda x, y: (200, 30, 30, 255) if (x-450)**2 + (y-300)**2 < 250**2 else (0, 0, 0, 0))
BLUE = png(64, 64, lambda x, y: (20, 40, 220, 255))
PHOTO = open(os.path.join(HERE, '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()

def up(eid, data, tok, ctype='image/png'):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="t"\r\nContent-Type: %s\r\n\r\n' % (k, ctype)).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    r = urllib.request.Request(B + '/api/foe-pic/' + eid, method='POST', data=body, headers={'content-type': 'multipart/form-data; boundary=' + k, 'X-Forwarded-For': ADDR, 'Authorization': tok})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read())
    except urllib.error.HTTPError as e: return e.code, e.read()[:200]
    except (urllib.error.URLError, ConnectionError) as e: return 0, str(e)   # cut off before it all arrived (too big)
ftok = lambda tok: req('POST', '/api/files/token', tok=tok)[1]['token']

# ── Setup: a DM with two enemy types, a table with a player, an outsider, another DM ─────────────────────
(td, idd), (ta, ia), (to, io_), (t2, i2) = user("fpd"+R), user("fpa"+R), user("fpo"+R), user("fpd2"+R)
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
ogre = {'id': 'ogre1', 'name': 'Ogre', 'ac': 11, 'hp': 59, 'ib': -1, 'atk': [], 'u': 1000}
s, _ = req('POST', '/api/foes/types', {'put': [gob, ogre]}, td); check('(the DM saves two enemy types, Goblin and Ogre)', s == 200, s)
s, _ = req('POST', '/api/foes/types', {'put': [dict(gob, name='Their goblin')]}, t2); check('(another DM has a type with the same id gob1)', s == 200, s)
s, ch = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': ia, 'data': {'name': 'Pip'}, 'visibility': 'private'}, ta)
s, m = req('POST', '/api/tables', {'name': 'Pics test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': ch['id']}, ta)
s, m2 = req('POST', '/api/tables', {'name': 'Other', 'dm': True}, t2); T2 = m2['table']['id']
s, L = req('POST', '/api/board/link', {'table': T}, td)
s, J = screen_join(req, _su, {'code': L['code']}) if s == 200 else (s, {})
GT = J.get('token'); check('(a tablet joins the table\'s board)', bool(GT), J)

# ── Upload ──────────────────────────────────────────────────────────────────────────
s, r = up('gob1', DISC, td); check('the DM uploads a picture for their Goblin', s == 200 and r.get('file'), [s, r])
mine = lambda tok, eid=None: req('GET', '/api/collections/foe_pics/records' + ('?filter=' + urllib.request.quote('eid="%s"' % eid) if eid else ''), tok=tok)
s, L1 = mine(td); rec = (L1.get('items') or [{}])[0] if s == 200 else {}
check('…the DM reads their own record', s == 200 and len(L1['items']) == 1 and rec.get('eid') == 'gob1', L1)
s, img = raw('/api/files/foe_pics/%s/%s?token=%s' % (rec.get('id'), rec.get('file'), ftok(td)))
w, h, ct, names, rows = png_read(img) if s == 200 else (0, 0, 0, [], [])
check('…stored as a PNG at most 512 px on its long side, shape kept (900 × 600 → 512 × 341)', s == 200 and w == 512 and h in (341, 342), [s, w, h])
check('…see-through kept: the corner is transparent, the middle opaque red', ct == 6 and rows and rows[0][3] == 0 and rows[h//2][(w//2)*4+3] == 255 and rows[h//2][(w//2)*4] > 150, ct)
check('…nothing of the original file (no text chunk, no "secret" bytes)', 'tEXt' not in names and b'secret' not in img, names)
s, r = up('ogre1', PHOTO, td, 'image/jpeg'); check('a JPEG photo is taken too (Ogre)', s == 200, [s, r])
s, _ = up('nope1', BLUE, td); check('a type that isn\'t saved: 404', s == 404, s)
s, _ = up('gob1', b'not a picture at all', td, 'text/plain'); check('a file that isn\'t a picture: 400', s == 400, s)
s, _ = up('gob1', os.urandom(10 * 1024 * 1024 + 10), td); check('over 10 MB: refused (413, or cut off before it all arrives)', s in (413, 0), s)
s, _ = up('gob1', BLUE, to); check('an outsider "uploading" for gob1 (not their type): 404', s == 404, s)
s, _ = req('DELETE', '/api/foe-pic/gob1', tok=to); check('…nor can they remove the DM\'s: 404', s == 404, s)
s, _ = req('DELETE', '/api/foe-pic/gob1', tok=t2); check('…nor can the other DM with their own gob1 (they have no picture): 404', s == 404, s)
s, r = up('gob1', BLUE, ta); check('the seated player can\'t set it either: 404', s == 404, s)
s, _ = req('POST', '/api/collections/foe_pics/records', {'owner': ia, 'eid': 'gob1'}, ta); check('the records API refuses a direct create', s in (400, 403), s)
s, _ = req('PATCH', '/api/collections/foe_pics/records/' + rec.get('id', 'x'), {'eid': 'ogre1'}, td); check('…and a direct change, even by the owner', s in (403, 404), s)

# ── Who reads the record ────────────────────────────────────────────────────────────────
for who, tok in [('the seated player', ta), ('an outsider', to), ('the other DM', t2), ('the tablet', GT)]:
    s, r = mine(tok); check(who + ' lists no foe_pics records', s in (200, 403) and (s == 403 or r.get('items') == []), [s, r])
    s, _ = req('GET', '/api/collections/foe_pics/records/' + rec.get('id', 'x'), tok=tok); check('…nor views the DM\'s by its id', s in (403, 404), s)
s, _ = raw('/api/files/foe_pics/%s/%s?token=%s' % (rec.get('id'), rec.get('file'), ftok(ta))); check('the player\'s file token doesn\'t open the stored file', s in (403, 404), s)
s, _ = raw('/api/files/foe_pics/%s/%s' % (rec.get('id'), rec.get('file'))); check('…nor does no token', s in (403, 404), s)

# ── On the board ──────────────────────────────────────────────────────────────────────────
view = lambda tok: req('GET', '/api/collections/boards/records?filter=' + urllib.request.quote('table="%s"' % T), tok=tok)
req('POST', '/api/board/open', {'table': T}, td)
fight = {'types': {'gob1': gob}, 'copies': [{'id': 'cp01', 't': 'gob1', 'name': 'Goblin 1', 'max': 7, 'hp': 7}, {'id': 'cp02', 't': 'gob1', 'name': 'Goblin 2', 'max': 7, 'hp': 7}], 'num': {}, 'init': {}}
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td); check('(the DM starts a fight with two goblins; the Ogre stays prepared)', s == 200, s)
foes = lambda tok=ta: ((view(tok)[1].get('items') or [{}])[0]).get('foes') or []
F = foes(); p1 = (F[0] if F else {}).get('pv')
check('the player\'s board: each goblin carries a picture version pv', len(F) == 2 and all(f.get('pv') for f in F), F)
check('…and nothing that names the type or the record (no "gob1", no record id)', 'gob1' not in json.dumps(F) and rec.get('id', '~') not in json.dumps(F), F)
get = lambda tok, copy='cp01', table=T: raw('/api/board/foe/%s/%s?token=%s' % (table, copy, tok))
s, img = get(ftok(ta)); check('the seated player gets the goblin\'s picture through the board (a PNG)', s == 200 and img[:4] == b'\x89PNG', s)
s, img = get(ftok(GT)); check('…so does the tablet', s == 200 and img[:4] == b'\x89PNG', s)
s, img = get(ftok(td)); check('…and the DM', s == 200, s)
s, _ = get(ftok(to)); check('an outsider: 404', s == 404, s)
s, _ = get('nonsense'); check('a bad token: 404', s == 404, s)
s, _ = get(ftok(ta), table=T2); check('another table\'s address: 404', s == 404, s)
s, _ = get(ftok(ta), copy='cp99'); check('a copy that isn\'t on the board: 404', s == 404, s)
s, _ = get(ftok(ta), copy='ogre1'); check('the prepared Ogre (no copy in the fight), even by its type id: 404', s == 404, s)

# ── Changes reach the board ───────────────────────────────────────────────────────────────
s, _ = up('gob1', BLUE, td); p2 = (foes() or [{}])[0].get('pv')
check('replacing the picture gives the copies a new pv, so boards load the new one', s == 200 and p2 and p2 != p1, [p1, p2])
s, img = get(ftok(ta)); check('…and the route sends the new one (64 × 64)', s == 200 and png_read(img)[:2] == (64, 64), s)
s, L2 = mine(td); check('…still one record for the Goblin (replaced, not added)', len([x for x in L2['items'] if x['eid'] == 'gob1']) == 1, L2)
s, _ = req('DELETE', '/api/foe-pic/gob1', tok=td); check('the DM removes the Goblin\'s picture', s == 200, s)
check('…the copies lose pv (the board shows the icon again)', all('pv' not in f for f in foes()), foes())
s, _ = get(ftok(ta)); check('…and the route answers 404', s == 404, s)
up('gob1', BLUE, td)
s, _ = req('POST', '/api/foes/types', {'del': ['gob1']}, td)
s, L3 = mine(td); check('deleting the Goblin type deletes its picture', s == 200 and [x['eid'] for x in L3['items']] == ['ogre1'], L3)
s, _ = req('DELETE', '/api/collections/users/records/' + idd, tok=_su()); check('(the DM\'s account is deleted: by the superuser, as a player\'s own delete needs an emailed code since #453)', s == 204, s)
s, L4 = req('GET', '/api/collections/foe_pics/records', tok=_su()); check('…and their pictures go with it', s == 200 and not [x for x in L4['items'] if x['owner'] == idd], L4)
sys.exit(0 if ok else 1)
