# Server test: the art library (#279; server/art_library.go, server/pb_hooks/art.pb.js, art_utils.js,
# pb_migrations/1764200000_art_library.js; spec in the project doc claude/art-library.md). Checks:
#   • only admins (staff with role admin and the authenticator app set up) reach the Art routes: moderators, an admin
#     without the app, players and the signed out get 404 on every one, and the records API gives nobody else the
#     collections
#   • the base pack is there from the migration; packs are added (code checked, unique), renamed, set live
#   • a candidate upload keeps its transparency, is shrunk to 1024 px at most, comes back as a new PNG; a fake image,
#     a decompression bomb and an 11 MB file are refused; 8 a monster at most
#   • Approve and Reject: status follows; Reject deletes the file from the disk; players get the approved picture only
#     from a live pack and only signed in; staff get candidates never cached
#   • the dashboard can't add unprocessed pictures; every change is in the staff log, without the prompt's text
# Needs the server's data folder (PB_DATA, default /home/claude/pbtest/pb_data) for the file-on-disk check.
# Run: python3 tools/test/web/arttest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh arttest.
import io, json, os, struct, sys, time, urllib.error, urllib.request, uuid, zlib
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
DATA = os.environ.get('PB_DATA') or os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data')

# One request: (status, parsed JSON or raw bytes, headers). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b, hd = f.status, f.read(), f.headers
    except urllib.error.HTTPError as e: s, b, hd = e.code, e.read(), e.headers
    except (urllib.error.URLError, ConnectionError): return 0, 'cut off', {}
    try: return s, json.loads(b or b'null'), hd
    except ValueError: return s, b, hd
def form(fields, files):
    k = uuid.uuid4().hex; out = b''
    for f, v in fields.items(): out += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, f, v)).encode()
    for i, (name, data, t) in enumerate(files):
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="a%d"\r\nContent-Type: %s\r\n\r\n' % (k, name, i, t)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k
def up(tok, pack, monster, data, t='image/png'):
    return req('POST', '/api/admin/art/candidate', None, tok, *form({'pack': pack, 'monster': monster}, [('file', data, t)]))
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + str(got)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)
    return req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]['token']
STAFF = []
def staff(n, role, app=True):
    s, st, _ = req('POST', '/api/collections/staff/records', {'email': n + '@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
        'role': role, 'name': n, **({'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'} if app else {})}, SU)
    STAFF.append(st['id']); return req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
def png(w, h, rgba=(40, 90, 160, 0)):
    im = Image.new('RGBA', (w, h), rgba); im.paste((200, 30, 30, 255), (w // 4, h // 4, w * 3 // 4, h * 3 // 4)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
# a PNG that says it is 30,000 × 30,000 (3.6 GB once decoded) in a few hundred bytes: a decompression bomb
def bomb():
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', 30000, 30000, 8, 6, 0, 0, 0)) + ch(b'IDAT', zlib.compress(b'\x00' * 4000, 9)) + ch(b'IEND', b'')

TA, TM, TN = staff('artadmin', 'admin'), staff('artmod', 'moderator'), staff('artnoapp', 'admin', app=False)
TP = user('artplayer')

# ── The base pack, and who gets in ──
s, d, _ = req('GET', '/api/admin/art/packs', tok=TA)
base = next((p for p in (d or {}).get('items', []) if p['slug'] == 'base'), None) if s == 200 else None
check('admins list packs; the base pack is there, a draft, with the painted dark-rim style', base and base['status'] == 'draft' and 'dark round rim' in base['style'], (s, d))
BP = base['id'] if base else 'x' * 15
routes = [('GET', '/api/admin/art/packs', None), ('POST', '/api/admin/art/packs', {'name': 'X', 'slug': 'x'}), ('POST', '/api/admin/art/packs/' + BP, {'name': 'Y'}),
          ('GET', '/api/admin/art/variants?pack=' + BP, None), ('GET', '/api/admin/art/variant/%s/goblin' % BP, None),
          ('POST', '/api/admin/art/variant/%s/goblin' % BP, {'prompt': 'x'}), ('POST', '/api/admin/art/variant/%s/goblin/approve' % BP, {'name': 'x'})]
for who, t in [('a moderator', TM), ('an admin without the authenticator app', TN), ('a player', TP), ('the signed out', None)]:
    got = [req(m, p, b, t)[0] for m, p, b in routes] + [up(t, BP, 'goblin', png(64, 64))[0]]
    check(('%s gets' if who == 'a moderator' else '…%s get') % who + ' no Art route (404, or 403 “set up the app first”)', all(x in (403, 404) for x in got), got)
for coll in ('art_packs', 'art_variants'):
    got = [req('GET', '/api/collections/%s/records' % coll, tok=t) for t in (TA, TP, None)]
    check('the records API gives %s to nobody but the superuser' % coll, all(x[0] in (403, 404) or not (x[1] or {}).get('items') for x in got), [x[0] for x in got])

# ── Packs ──
s, d, _ = req('POST', '/api/admin/art/packs', {'name': 'Ink', 'slug': 'Ink Wash!'}, TA); check('a pack code with spaces or signs is refused', s == 400, (s, d))
s, d, _ = req('POST', '/api/admin/art/packs', {'name': 'Base again', 'slug': 'base'}, TA); check('a pack code already used is refused', s == 400, (s, d))
s, d, _ = req('POST', '/api/admin/art/packs', {'name': '', 'slug': 'empty-name'}, TA); check('a pack without a name is refused', s == 400, (s, d))
s, d, _ = req('POST', '/api/admin/art/packs', {'name': 'Ink and wash', 'slug': 'ink-wash', 'style': 'ink and wash'}, TA)
check('a new pack is added as a draft', s == 200 and d['item']['slug'] == 'ink-wash' and d['item']['status'] == 'draft', (s, d))
IP = d['item']['id'] if s == 200 else 'x' * 15
s, d, _ = req('POST', '/api/admin/art/packs/' + IP, {'name': 'Ink & wash'}, TA); check('…renamed', s == 200 and d['item']['name'] == 'Ink & wash', (s, d))
s, d, _ = req('POST', '/api/admin/art/packs/' + IP, {'style': 'x' * 1501}, TA); check('…a style over 1,500 characters is refused', s == 400, s)

# ── Candidates ──
s, d, _ = up(TA, BP, 'goblin', png(2000, 1000))
check('an admin uploads a candidate for the goblin', s == 200 and d['status'] == 'candidates' and d['count'] == 1 and d['name'].endswith('.png'), (s, d))
VID, N1 = (d['id'], d['name']) if s == 200 else ('x', 'x')
s, raw, h = req('GET', '/api/admin/art/file/%s/%s' % (VID, N1), tok=TA)
im = Image.open(io.BytesIO(raw)) if s == 200 else None
check('…it comes back as a PNG, shrunk to 1024 px on its long side, never cached', im and im.format == 'PNG' and im.size == (1024, 512) and 'no-store' in (h.get('Cache-Control') or ''), (s, im and im.size, h.get('Cache-Control') if h else None))
check('…with its see-through background kept', im and im.mode == 'RGBA' and im.getpixel((5, 5))[3] == 0 and im.getpixel((512, 256))[3] == 255, im and (im.mode, im.getpixel((5, 5))))
check('…and no metadata (no text chunks)', im and not im.info.get('Software') and b'tEXt' not in raw and b'eXIf' not in raw)
for who, t in [('a moderator', TM), ('a player', TP), ('the signed out', None)]:
    check('…%s can’t get the candidate' % who, req('GET', '/api/admin/art/file/%s/%s' % (VID, N1), tok=t)[0] == 404)
s, d, _ = up(TA, BP, 'goblin', b'GIF89a not really a picture', 'image/png'); check('a fake image is refused', s == 400, (s, d))
s, d, _ = up(TA, BP, 'goblin', bomb()); check('a decompression bomb (30,000 × 30,000 in a few hundred bytes) is refused before decoding', s == 400, (s, d))
s, d, _ = up(TA, BP, 'goblin', png(64, 64) + b'\0' * ((10 << 20) + 100 - len(png(64, 64)))); check('a file just over 10 MB is refused (413)', s == 413, s)
s, d, _ = up(TA, BP, 'goblin', png(64, 64) + b'\0' * (11 << 20)); check('…and an 11 MB body is cut off before it is read', s in (0, 413), s)
s, d, _ = up(TA, BP, 'not a monster!', png(64, 64)); check('a monster id with other characters is refused', s == 400, s)
s, d, _ = up(TA, 'abcdefghijklmno', 'goblin', png(64, 64)); check('a pack that isn’t there is refused', s == 404, s)
s, d, _ = up(TA, BP, 'goblin', png(300, 300, (255, 255, 255, 255))); check('a second candidate', s == 200 and d['count'] == 2, (s, d))
N2 = d['name'] if s == 200 else 'y'
got = [up(TA, BP, 'kobold', png(32, 32))[0] for _ in range(9)]
check('8 candidates a monster at most: the 9th is refused', got[:8] == [200] * 8 and got[8] == 400, got)

# ── Prompt, approve, reject ──
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin' % BP, {'prompt': 'Goblin, a small goblinoid with a rusty scimitar'}, TA)
check('the goblin’s prompt is saved', s == 200 and d['item']['prompt'].startswith('Goblin, a small') and d['item']['candidates'] == [N1, N2], (s, d))
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin' % BP, {'prompt': 'x' * 1501}, TA); check('…a prompt over 1,500 characters is refused', s == 400, s)
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin/approve' % BP, {'name': 'not-there.png'}, TA); check('approving a picture that isn’t there is refused', s == 400, s)
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin/approve' % BP, {'name': N1}, TA)
check('approving one makes the goblin approved', s == 200 and d['item']['status'] == 'approved' and d['item']['approved'] == N1, (s, d))
s, d, _ = req('GET', '/api/admin/art/variants?pack=' + BP, tok=TA)
row = {r['monster']: r for r in (d or {}).get('items', [])}
check('the list shows the goblin approved with 2 pictures, the kobold with 8 candidates', row.get('goblin', {}).get('status') == 'approved' and row['goblin']['n'] == 2 and row.get('kobold', {}).get('status') == 'candidates' and row['kobold']['n'] == 8, row)
check('players don’t get it while the pack is a draft', req('GET', '/api/art/base/goblin', tok=TP)[0] == 404)
req('POST', '/api/admin/art/packs/' + BP, {'status': 'live'}, TA)
s, raw, h = req('GET', '/api/art/base/goblin', tok=TP)
check('once the pack is live, a signed-in player gets the approved picture', s == 200 and isinstance(raw, bytes) and raw[:8] == b'\x89PNG\r\n\x1a\n' and Image.open(io.BytesIO(raw)).size == (1024, 512), s)
check('…not signed out', req('GET', '/api/art/base/goblin')[0] == 404)
check('…and not a monster without an approved one (the kobold)', req('GET', '/api/art/base/kobold', tok=TP)[0] == 404)
FID = req('GET', '/api/collections/art_variants', tok=SU)[1]['id']
disk = os.path.join(DATA, 'storage', FID, VID, N1)
check('(the approved file is on the disk)', os.path.exists(disk), disk)
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin/reject' % BP, {'name': N1}, TA)
check('rejecting the approved one: back to candidates, one picture left', s == 200 and d['item']['status'] == 'candidates' and d['item']['approved'] == '' and d['item']['candidates'] == [N2], (s, d))
for _ in range(30):
    if not os.path.exists(disk): break
    time.sleep(0.1)
check('…its file is deleted from the disk', not os.path.exists(disk))
check('…and players no longer get a picture', req('GET', '/api/art/base/goblin', tok=TP)[0] == 404)
s, d, _ = req('POST', '/api/admin/art/variant/%s/goblin/reject' % BP, {'name': N2}, TA)
check('rejecting the last one: no image', s == 200 and d['item']['status'] == 'none' and d['item']['candidates'] == [], (s, d))

# ── The dashboard, the log ──
body, ct = form({}, [('candidates', png(16, 16), 'image/png')])
s, d, _ = req('PATCH', '/api/collections/art_variants/records/' + VID, None, SU, body, ct)
check('the dashboard can’t add an unprocessed picture', s == 400, (s, d))
logs = req('GET', '/api/collections/admin_log/records?perPage=200&sort=-created&filter=' + urllib.request.quote("action ~ 'art-'"), tok=SU)[1].get('items', [])
acts = {x['action'] for x in logs}
check('uploads, prompts, approve, reject and pack changes are in the staff log', {'art-upload', 'art-prompt', 'art-approve', 'art-reject', 'art-pack'} <= acts, acts)
check('…without the prompt’s text', not any('rusty' in (x.get('detail') or '') + (x.get('target') or '') for x in logs))

req('POST', '/api/admin/art/packs/' + BP, {'status': 'draft'}, TA)
req('POST', '/api/admin/art/variant/%s/goblin' % BP, {'prompt': ''}, TA)   # back to the generated prompt (e2e-adminart reads it)
for i in STAFF: req('DELETE', '/api/collections/staff/records/' + i, tok=SU)   # (other tests count the staff accounts)
print('\nall art checks passed' if ok else '\nFAILED')
sys.exit(0 if ok else 1)
