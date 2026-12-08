# Server test of the DM's own NPCs (#693, the data for #689's NPC profiles: pb_migrations/1765200000_npcs.js,
# pb_hooks/npcs.pb.js and npcs_utils.js, server/npc_pics.go, the storage count, the data download).
# Why: NPC notes are the DM's secrets and the picture is an upload, so this pins who reads and writes them, the
# picture's hardening (as enemy pictures, #278) and that it counts toward the DM's storage. Each check fails on a server
# without #693 (no route, no collection).
#   1 the owner creates, lists, changes and deletes; a record with only a name loads; a save on an old updated: 409;
#     a change without updated: 400
#   2 a seated player, the table's co-DM, another DM: nothing through the routes, the records API or the file; the
#     tablet and spectator board links: 403 on the routes and the records API, 404 on the file with their token
#   3 signed out: 401 or 404 (or an empty list) on the same paths
#   4 the 100 cap, notes over 4096 bytes, a bad art key, another DM's enemy type, the stale stat block dropped quietly,
#     owner, pic and bytes in the body ignored; the token size (sz 0 or 1–4, ti Tiny only with 1)
#   5 uploads: over 10 MB 413, text called .png 400, a decode bomb 400, a PNG with a text chunk stored ≤ 512 px with
#     transparency and without the chunk
#   6 storage: a full allowance refuses the upload; the stored size counts and drops back after removing it
#   7 the data download holds the NPCs with their notes and without bytes; its file route: the owner only
#   8 the account's delete takes the NPCs and the file with it
# Accounts made by the test superuser (REVIEW.md R11). Run: python3 tools/test/web/npcstest.py [server URL], or
# bash tools/verify.sh npcstest.
import functools, json, os, random, struct, sys, urllib.error, urllib.parse, urllib.request, uuid, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import B, _su, user, check, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address for the per-address limits
req = functools.partial(_http.req, xff=ADDR)
STORE = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'storage')   # the test server's files (tools/devserver.sh)
on_disk = lambda cid, rid, name: bool(name) and os.path.exists(os.path.join(STORE, cid, rid, name))
SU = _su()
R = uuid.uuid4().hex[:6]
MB = 1024 * 1024
q = urllib.parse.quote

def raw(path):
    try:
        with urllib.request.urlopen(B + path) as f: return f.status, f.read()
    except urllib.error.HTTPError as e: return e.code, b''
def png(w, h, px, ihdr=None):   # an RGBA PNG with a text chunk that must not survive; ihdr: (w, h) to claim instead
    rows = b''.join(b'\x00' + b''.join(bytes(px(x, y)) for x in range(w)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    W, H = ihdr or (w, h)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)) + ch(b'tEXt', b'Comment\x00secret-location-48.85N') + ch(b'IDAT', zlib.compress(rows)) + ch(b'IEND', b'')
def png_info(b):   # → (w, h, colour type, chunk names, first row's first pixel alpha)
    i, names, idat = 8, [], b''
    while i < len(b):
        n = struct.unpack('>I', b[i:i+4])[0]; t = b[i+4:i+8]; d = b[i+8:i+8+n]; names.append(t.decode()); i += 12 + n
        if t == b'IHDR': w, h, _, ct = struct.unpack('>IIBB', d[:10])
        if t == b'IDAT': idat += d
    data = zlib.decompress(idat)
    return w, h, ct, names, data[4] if ct == 6 else None   # row 0's first pixel: every PNG filter leaves it as stored
DISC = png(900, 600, lambda x, y: (200, 30, 30, 255) if (x-450)**2 + (y-300)**2 < 250**2 else (0, 0, 0, 0))
BOMB = png(4, 4, lambda x, y: (0, 0, 0, 0), ihdr=(20000, 20000))
# a picture change carries the updated its sender last read (?updated=, #694 review); by default the stored one
stamp = lambda nid: req('GET', '/api/collections/npcs/records/' + nid, tok=SU)[1].get('updated', '')
def up(nid, data, tok, ctype='image/png', name='npc.png', upd=None):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (k, name, ctype)).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/npcpic/%s?updated=%s' % (nid, q(stamp(nid) if upd is None else upd)), tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
drop = lambda nid, tok, upd=None: req('DELETE', '/api/board/map/npcpic/%s?updated=%s' % (nid, q(stamp(nid) if upd is None else upd)), tok=tok)
ftok = lambda tok: req('POST', '/api/files/token', tok=tok)[1]['token']
save = lambda tok, body: req('POST', '/api/npcs', body, tok)
listed = lambda tok: req('GET', '/api/npcs', tok=tok)

# the earlier tests on a shared server use the per-address rate limits: saving them unchanged resets the counters
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=SU)[1]['rateLimits']}, SU)
for c in req('GET', '/api/collections/characters/records?perPage=50&filter=' + q('ddb_id>=900000002 && ddb_id<=900000003 && verified=true'), tok=SU)[1].get('items', []):
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': False}, SU)

# ── Set-up: a DM with a table, a seated player, a co-DM, a tablet, a spectator, another DM ─────────────────────
(td, idd), (tp, ip), (tc, ic), (t2, i2) = [user('np' + x + R) for x in ('d', 'p', 'c', 'e')]
mkc = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
cp, cc = mkc(tp, ip, 900000002), mkc(tc, ic, 900000003)
s, m = req('POST', '/api/tables', {'name': 'NPC test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(tp, cp), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, r = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td)
s, L = req('POST', '/api/board/link', {'table': T}, td); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
s, L = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
req('POST', '/api/foes/types', {'put': [{'id': 'orc1', 'name': 'Orc', 'ac': 13, 'hp': 15, 'ib': 1, 'atk': [], 'u': 1}]}, td)
req('POST', '/api/foes/types', {'put': [{'id': 'their1', 'name': 'Theirs', 'ac': 10, 'hp': 5, 'ib': 0, 'atk': [], 'u': 1}]}, t2)
check('(set-up: a table with a player and a co-DM, a tablet and a spectator board, two enemy types)', T and GT and SP and s == 200, [T, bool(GT), bool(SP), s])

# ── 1 The owner's list ───────────────────────────────────────────────────────────────────────────────
s, r = save(td, {'name': 'Mara the innkeeper', 'art': 'tok:npcs/innkeeper', 'role': 'innkeeper', 'sp': 'dwarf', 'age': 'old',
                 'notes': 'Knows where the map is.\nOwes the guild.', 'shown': 'A stout dwarf behind the bar', 'foe': 'orc1'})
N = r.get('npc', {}) if s == 200 else {}
check('1 the DM creates an NPC with every field', s == 200 and N.get('name') == 'Mara the innkeeper' and N.get('sp') == 'dwarf' and N.get('foe') == 'orc1' and N.get('owner') == idd, [s, r])
check('…the answer has no bytes', s == 200 and 'bytes' not in N, N)
s, r = listed(td); check('…and lists it, without bytes', s == 200 and [x['id'] for x in r.get('npcs', [])] == [N.get('id')] and 'bytes' not in json.dumps(r), [s, r])
s, M = req('POST', '/api/collections/npcs/records', {'owner': idd, 'name': 'Old record'}, SU)
s, r = listed(td); old = next((x for x in r.get('npcs', []) if x['id'] == M.get('id')), None)
check('1 a record with only a name (no art, role or stat block) loads', old and old.get('art') == '' and old.get('foe') == '', r)
s, r = save(td, {'id': M.get('id'), 'name': 'Old record, renamed', 'updated': (old or {}).get('updated')})
check('…and saves', s == 200 and r['npc']['name'] == 'Old record, renamed', [s, r])
s, r = save(td, dict(N, notes='Changed', updated=N.get('updated'))); N2 = r.get('npc', {})
check('1 the DM changes it with the updated it read', s == 200 and N2.get('notes') == 'Changed' and N2.get('updated') != N.get('updated'), [s, r])
s, r = save(td, dict(N, notes='From the other tab', updated=N.get('updated')))
cur = lambda: next(x for x in listed(td)[1]['npcs'] if x['id'] == N.get('id'))
check('1 a save on an older updated (another tab saved since): 409, nothing written', s == 409 and cur()['notes'] == 'Changed', [s, r])
s, r = save(td, dict(N2, notes='No updated', updated=None)); check('1 a change without updated: 400', s == 400, [s, r])
s, r = save(td, {'name': 'Short-lived'}); s2, _ = req('DELETE', '/api/npcs/' + r.get('npc', {}).get('id', 'x'), tok=td)
check('1 the DM deletes an NPC', s == 200 and s2 == 200 and len(listed(td)[1]['npcs']) == 2, [s, s2])
NID = N.get('id', 'x'); CID = N.get('collectionId', 'x')

# ── 5 Uploads ─────────────────────────────────────────────────────────────────────────────────────────
old = stamp(NID); s0, _ = save(td, dict(cur(), updated=old))   # another tab saves, changing nothing
s, r = up(NID, DISC, td, upd=old); check('1 a picture sent with an old updated (another tab saved since): 409, nothing stored', s0 == 200 and s == 409 and cur().get('pic') == '', [s0, s, r, cur().get('pic')])
s, r = up(NID, DISC, td); P = r.get('pic', '') if s == 200 else ''
check('5 the DM uploads the NPC\'s picture: {id, pic, updated}', s == 200 and r.get('id') == NID and P and r.get('updated'), [s, r])
s, img = raw('/api/files/npcs/%s/%s?token=%s' % (NID, P, ftok(td)))
w, h, ct, names, a0 = png_info(img) if s == 200 else (0, 0, 0, [], None)
check('5 …stored as a PNG at most 512 px, shape kept (900 × 600 → 512 × 341)', s == 200 and w == 512 and h in (341, 342), [s, w, h])
check('5 …transparency kept (RGBA, the corner see-through)', ct == 6 and a0 == 0, [ct, a0])
check('5 …no text chunk and nothing of the original', 'tEXt' not in names and b'secret' not in img, names)
s, r = save(td, dict(N2, notes='Over the picture', updated=N2.get('updated')))
check('1 a save on the updated from before the upload: 409 (the picture isn\'t lost)', s == 409, [s, r])
s, _ = up(NID, os.urandom(20 * MB), td); check('5 a 20 MB upload: 413 (or cut off)', s in (413, 0), s)
s, _ = up(NID, b'just some text, not a picture', td, 'image/png'); check('5 text named .png: 400', s == 400, s)
s, _ = up(NID, BOMB, td); check('5 a decode bomb (a tiny file claiming 20000 × 20000): 400', s == 400, s)

# ── 4 Limits and shapes ───────────────────────────────────────────────────────────────────────────────
s, r = save(td, dict(cur(), notes='é' * 2049)); check('4 notes over 4096 bytes: 400', s == 400, s)
s, r = save(td, dict(cur(), notes='x' * 4096)); check('4 notes of 4096 bytes: fine', s == 200, [s, r])
for art in ('https://evil.example/x.png', 'tok:npcs/../x', 'lib:pack', 'tok:other/x'):
    s, _ = save(td, dict(cur(), art=art)); check('4 art %r: 400' % art, s == 400, s)
s, _ = save(td, dict(cur(), art='lib:base/goblin', foe='book:2024:goblin-warrior')); check('4 an art library key and a book monster: fine', s == 200, s)
s, r = save(td, dict(cur(), sz=2)); check('4 token size 2 (Large) saves and lists', s == 200 and cur().get('sz') == 2 and cur().get('ti') is False, [s, r])
s, _ = save(td, dict(cur(), sz=5)); check('4 token size 5: 400', s == 400, s)
s, _ = save(td, dict(cur(), sz=2, ti=True)); check('4 Tiny with size 2: 400', s == 400, s)
s, r = save(td, dict(cur(), sz=1, ti=True)); check('4 Tiny with size 1: fine', s == 200 and r['npc'].get('ti') is True, [s, r])
s, _ = save(td, dict(cur(), foe='their1')); check('4 another DM\'s enemy type as the stat block: 400', s == 400, s)
s, _ = save(td, dict(cur(), foe='nope9')); check('4 an enemy type that isn\'t there: 400', s == 400, s)
s, _ = save(td, dict(cur(), foe='book:1999:goblin')); check('4 a book key of another shape: 400', s == 400, s)
s, r = save(td, dict(cur(), foe='orc1')); req('POST', '/api/foes/types', {'del': ['orc1']}, td)
s, r = save(td, dict(cur(), notes='After the orc went')); check('4 the stored stat block whose type was deleted, sent back: 200, dropped', s == 200 and r['npc']['foe'] == '', [s, r])
s, r = save(td, dict(cur(), foe='orc1')); check('4 …sending that eid again now: 400', s == 400, s)
s, r = save(td, dict(cur(), pic='other.png', bytes=99999, owner=i2, notes='Sneaky'))
s2, raw_ = req('GET', '/api/collections/npcs/records/' + NID, tok=SU)
check('4 owner, pic and bytes in the body are ignored', s == 200 and raw_.get('owner') == idd and raw_.get('pic') == P and raw_.get('bytes') == len(img), [s, raw_])
ids = [req('POST', '/api/collections/npcs/records', {'owner': i2, 'name': 'Extra %d' % n}, SU)[0] for n in range(99)]
s, r = save(t2, {'name': 'The hundredth'}); s2, r2 = save(t2, {'name': 'The 101st'})
check('4 the 100th NPC is fine, the 101st: 400 with the full text', s == 200 and s2 == 400 and '100 NPCs' in json.dumps(r2), [s, s2, r2])

# ── 2 and 3 Nobody else ───────────────────────────────────────────────────────────────────────────────
others = [('a seated player', tp), ('the co-DM', tc), ('another DM', t2)]
for who, tok in others + [('the tablet', GT), ('the spectator board', SP)]:
    board = tok in (GT, SP)
    s, r = listed(tok)
    check('2 %s: GET /api/npcs %s' % (who, '403' if board else 'lists none of the DM\'s'), s == 403 if board else s == 200 and NID not in json.dumps(r), [s, r])
    s, r = req('GET', '/api/collections/npcs/records', tok=tok)
    check('2 %s: the records API lists none' % who, (s == 403) if board else (s == 200 and NID not in json.dumps(r)), [s, r])
    s, _ = req('GET', '/api/collections/npcs/records/' + NID, tok=tok); check('2 %s: viewing it: %s' % (who, 403 if board else 404), s == (403 if board else 404), s)
    s, _ = raw('/api/files/npcs/%s/%s?token=%s' % (NID, P, ftok(tok))); check('2 %s: the picture with their own file token: 404' % who, s == 404, s)
    s, _ = up(NID, DISC, tok); check('2 %s: uploading its picture: %s' % (who, 403 if board else 404), s == (403 if board else 404), s)
    s, _ = drop(NID, tok); check('2 %s: removing its picture: %s' % (who, 403 if board else 404), s == (403 if board else 404), s)
    s, _ = save(tok, dict(cur(), name='Taken')); check('2 %s: saving over it: %s' % (who, 403 if board else 404), s == (403 if board else 404), s)
    s, _ = req('DELETE', '/api/npcs/' + NID, tok=tok); check('2 %s: deleting it: %s' % (who, 403 if board else 404), s == (403 if board else 404), s)
s, r = req('GET', '/api/collections/npcs/records?perPage=500', tok=t2)
check('2 another DM\'s records API lists only their own', s == 200 and all(x['owner'] == i2 for x in r.get('items', [])), s)
s, _ = listed(None); check('3 signed out: GET /api/npcs 401', s == 401, s)
s, r = req('GET', '/api/collections/npcs/records'); check('3 signed out: the records API lists nothing', s in (401, 403) or (s == 200 and r.get('items') == []), [s, r])
s, _ = req('GET', '/api/collections/npcs/records/' + NID); check('3 signed out: viewing it 404', s == 404, s)
s, _ = raw('/api/files/npcs/%s/%s' % (NID, P)); check('3 signed out: the picture 404', s == 404, s)
s, _ = save(None, {'name': 'Ghost'}); check('3 signed out: saving 401', s == 401, s)
s, _ = req('DELETE', '/api/npcs/' + NID); check('3 signed out: deleting 401 or 404', s in (401, 404), s)
s, _ = up(NID, DISC, None); check('3 signed out: uploading 401', s == 401, s)
s, _ = drop(NID, None); check('3 signed out: removing the picture 401', s == 401, s)
check('2 after all that, the NPC is unchanged and still has its picture', cur().get('name') == 'Mara the innkeeper' and cur().get('pic') == P, cur())

# ── 6 Storage ─────────────────────────────────────────────────────────────────────────────────────────
used = lambda: req('POST', '/api/board/handout', {'table': T, 'op': 'info'}, td)[1].get('used')
check('6 the picture is on the server\'s disk (so the checks below can see it go)', on_disk(CID, NID, P), [STORE, CID, NID, P])
u1 = used(); check('6 the stored picture counts toward the DM\'s storage', u1 == len(img), [u1, len(img)])
s, r = drop(NID, td, upd='2000-01-01 00:00:00.000Z'); check('6 removing it with an old updated: 409, the picture stays', s == 409 and cur().get('pic') == P, [s, r])
s, r = drop(NID, td)
check('6 removing the picture: {ok, updated}, the pic gone', s == 200 and r.get('ok') and r.get('updated') and cur().get('pic') == '', [s, r])
check('6 …and the storage drops back', used() == 0, used())
P0 = P; s, _ = raw('/api/files/npcs/%s/%s?token=%s' % (NID, P, ftok(td))); check('6 …the old file is gone, from the disk too', s == 404 and bool(P0) and on_disk(CID, NID, P0) is False, [s, on_disk(CID, NID, P0)])
s, r = drop(NID, td); check('6 removing it again: fine', s == 200, s)
s, F = req('POST', '/api/collections/npcs/records', {'owner': idd, 'name': 'Heavy', 'bytes': 200 * MB - 1000}, SU)
s, r = up(NID, DISC, td); check('6 an NPC picture that would pass the 200 MB (other NPCs\' pictures count): 400 with the quota text', s == 400 and 'storage' in json.dumps(r), [s, r])
req('DELETE', '/api/collections/npcs/records/' + F.get('id', 'x'), tok=SU)
req('PATCH', '/api/collections/users/records/' + idd, {'storage_mb': 1}, SU)
s, fp = req('POST', '/api/collections/foe_pics/records', {'owner': idd, 'eid': 'full1', 'bytes': MB}, SU)
s, r = up(NID, DISC, td); check('6 storage_mb 1, already full: 400 with the quota text', s == 400 and 'storage' in json.dumps(r), [s, r])
req('DELETE', '/api/collections/foe_pics/records/' + fp.get('id', 'x'), tok=SU); req('PATCH', '/api/collections/users/records/' + idd, {'storage_mb': 0}, SU)
s, r = up(NID, DISC, td); P = r.get('pic', '') if s == 200 else ''
check('6 room again: the upload goes in and counts', s == 200 and used() > 0, [s, r, used()])

# ── 7 The data download ───────────────────────────────────────────────────────────────────────────────
s, d = req('GET', '/api/account/dm-data', tok=td); mine = next((x for x in d.get('npcs', []) if x['id'] == NID), {}) if s == 200 else {}
check('7 dm-data holds the NPCs, with their notes, without bytes', mine.get('notes') == 'Sneaky' and mine.get('pic') == P and 'bytes' not in json.dumps(d.get('npcs')), [s, mine])
s, _ = req('GET', '/api/account/files/npcs/%s/%s' % (NID, P), tok=td); check('7 its file route gives the owner the picture', s == 200, s)
s, _ = req('GET', '/api/account/files/npcs/%s/%s' % (NID, P), tok=t2); check('7 …and another DM 404', s == 404, s)
s, d = req('GET', '/api/account/dm-data', tok=t2); check('7 another DM\'s dm-data holds only their own', s == 200 and NID not in json.dumps(d), s)

# ── 8 The account's delete ────────────────────────────────────────────────────────────────────────────
s, _ = req('DELETE', '/api/collections/users/records/' + idd, tok=SU); check('(the DM\'s account is deleted, by the superuser)', s == 204, s)
s, r = req('GET', '/api/collections/npcs/records?filter=' + q("owner='%s'" % idd), tok=SU); check('8 the DM\'s NPCs are gone', s == 200 and r.get('items') == [], [s, r])
s, _ = raw('/api/files/npcs/%s/%s?token=%s' % (NID, P, ftok(SU))); check('8 …and the picture file 404, gone from the disk too', s == 404 and bool(P) and on_disk(CID, NID, P) is False, [s, on_disk(CID, NID, P)])
for i in (ip, ic, i2):
    req('DELETE', '/api/collections/users/records/' + i, tok=SU)
sys.exit(0 if all_ok() else 1)
