# Server test of fog masking the map picture (#398; server/board_mapmask.go GET /api/board/mapimg/…, its file gate on
# /api/files/board_maps/…, and board_hooks.js syncFoes for hidden maps; spec and Menno's yes of 27 Nov: issue #398).
# Why: fog and covers hid tokens on the server, but every player downloaded the whole map, so DevTools showed the
# secret rooms; and a hidden map's tokens, fog and reveal settings were in the board record every player reads.
# Each check fails without its rule:
#   • a seated player and the tablet get a picture where every pixel under fog or a cover is black (checked against
#     the mask), the rest of the map as it was, at both sizes; the DM gets the stored picture itself
#   • the old way in, /api/files/board_maps/…, is the DM's only: a player and the tablet get 404
#   • a repeat load is a 304 (ETag); the fog lifted, the next picture shows it at once
#   • a hidden map: its picture 404 for players; an enemy on it leaves the players' board (as under fog) and comes back
#     when the map shows; its fog and "Reveal around heroes" wait in the DM-only fight record, never on the board
# Run: python3 tools/test/web/boardmasktest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import random
import os, sys
import io, json, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
from PIL import Image
import functools
from _http import _su, check, b36, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For)
req = functools.partial(_http.req, xff=ADDR, hdrs=True)

def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d, _ = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
# a 2000 × 1000 map, bright and busy (no pixel near black): its fog cells are 16 px (125 × 63), a square 100 px
W, H, C = 2000, 1000, 16
CW, CH = (W + C - 1) // C, (H + C - 1) // C
def jpeg(w, h):
    im = Image.new('RGB', (w, h))
    im.putdata([(150 + (x * 7) % 100, 140 + (y * 5) % 100, 160 + ((x + y) * 3) % 90) for y in range(h) for x in range(w)])
    b = io.BytesIO(); im.save(b, 'JPEG', quality=85); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
def enc(fogged):   # as board_fog.js encode()
    runs, on, k = [], 0, 0
    for cy in range(CH):
        for cx in range(CW):
            b = 1 if fogged(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(r) for r in runs)
FOGGED = lambda cx, cy: cx < 40 or (cy < 20 and (cx // 5 + cy // 5) % 2 == 0)   # a band on the left and a checkerboard on top
FOG = enc(FOGGED)
luma = lambda p: 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]

req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())   # fresh per-IP counters
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia) = user('bmkd'), user('bmka')
ca = mk(ta, ia, 900000002)
s, m, _ = req('POST', '/api/tables', {'name': 'Mask test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': ca['id']}, ta)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
fogs = lambda body, tok=td: req('POST', '/api/board/fog', dict({'table': T}, **body), tok)
s, r, _ = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td, jpeg(W, H))
maps = lambda tok=td: req('GET', '/api/collections/board_maps/records?sort=order&filter=' + urllib.request.quote('board="%s"' % BID), tok=tok)[1].get('items', [])
MAP = maps()[0]; MID = MAP['id']
s, L, _ = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(lambda *a, **k: req(*a, **k)[:2], _su, {'code': L['code']})[1].get('token')
ft = lambda tok: req('POST', '/api/files/token', None, tok)[1]['token']
img = lambda path: Image.open(io.BytesIO(path)).convert('RGB')
mapimg = lambda tok, mid=MID, small=False, headers=None: req('GET', '/api/board/mapimg/%s/%s?%stoken=%s' % (T, mid, 's=small&' if small else '', ft(tok)), headers=headers)
rawfile = lambda tok, mid=MID, f=None: req('GET', '/api/files/board_maps/%s/%s?token=%s' % (mid, f or MAP['file'], ft(tok)))
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
check('set-up: a board with a 2000 × 1000 map, a seated player and a tablet', BID and MID and G and MAP['w'] == W, [BID, MAP])

# ── The DM fogs part of the map and puts a cover on the clear part ────────────────────────────────────
s, r, _ = fogs({'fog': {MID: FOG}}); check('the DM fogs a band and a checkerboard', s == 200 and r['board']['fog'].get(MID) == FOG, r)
s, r, _ = req('POST', '/api/board/cover', {'table': T, 'op': 'place', 'cover': {'sh': 'circle', 'x': 12, 'y': 5, 'w': 2, 'col': 'night'}}, td)
check('…and a circle cover of 2 squares at square 12, 5', s == 200 and len(r['board']['covers']) == 1, r)

def masked_ok(pic, scale, name):
    # every pixel under a fogged cell or the cover (board px = picture px × scale here: the map at 0,0, scale 1) is black;
    # a clear pixel 3 px or more from any fogged cell or the cover keeps its light
    w, h = pic.size; px = pic.load(); bad = []; lost = 0; clear = 0
    for y in range(0, h, 3):   # every third row and column: enough for 16 px cells, and seconds, not minutes
        for x in range(1, w, 3):
            bx, by = (x + 0.5) * scale, (y + 0.5) * scale
            cx, cy = int(bx) // C, int(by) // C
            inCover = (bx - 1300) ** 2 + (by - 600) ** 2 <= 100 ** 2
            under = FOGGED(cx, cy) or inCover
            l = luma(px[x, y])
            if under and l > 24: bad.append((x, y, round(l)))
            m = 3 * scale
            near = any(FOGGED(int(bx + dx) // C, int(by + dy) // C) for dx in (-m, m) for dy in (-m, m)) or (bx - 1300) ** 2 + (by - 600) ** 2 <= (100 + m) ** 2
            if not under and not near:
                clear += 1
                if l < 120: lost += 1
    check('%s: no pixel under fog or the cover shows (checked against the mask)' % name, not bad, bad[:5])
    check('%s: the clear part of the map is still there' % name, clear > 0 and lost == 0, [clear, lost])

s, b, hd = mapimg(ta)
check('a seated player gets a picture from /api/board/mapimg', s == 200 and hd.get('Content-Type') == 'image/jpeg', [s, dict(hd)])
pic = img(b); check('…at the map\'s size', pic.size == (W, H), pic.size); masked_ok(pic, 1, 'the player\'s picture')
check('…kept by no shared cache: private, no-cache, with an ETag', 'private' in hd.get('Cache-Control', '') and 'no-cache' in hd.get('Cache-Control', '') and hd.get('ETag'), dict(hd))
s2, _, _ = mapimg(ta, headers={'If-None-Match': hd.get('ETag')}); check('a repeat load with its ETag is a 304', s2 == 304, s2)
# #1328: the page keeps its copy and asks at an address without a token, signed in by the header
PTAG = hd.get('ETag'); clean = lambda tok, mid=MID, tag=None: req('GET', '/api/board/mapimg/%s/%s' % (T, mid), tok=tok, headers={'If-None-Match': tag} if tag else None)
s, b, h = clean(ta); check('the address without a token, signed in by the header: the masked picture, the same tag', s == 200 and h.get('ETag') == PTAG and luma(img(b).load()[10, 500]) < 24, [s, dict(h)])
check('…with its tag a 304', clean(ta, tag=PTAG)[0] == 304); check('…nobody signed in: 404, also with the right tag', clean(None)[0] == 404 and clean(None, tag=PTAG)[0] == 404)
s, b, h = clean(td); DTAG = h.get('ETag'); check('the DM\'s answer: always asked again, with a tag of its own', s == 200 and DTAG and DTAG != PTAG and 'no-cache' in h.get('Cache-Control', '') and 'private' in h.get('Cache-Control', ''), dict(h))
check('…with it a 304', clean(td, tag=DTAG)[0] == 304)
s, b, _ = clean(ta, tag=DTAG); check('a player who holds the DM\'s tag gets no 304 but the masked picture', s == 200 and luma(img(b).load()[10, 500]) < 24, s)
s, b, _ = clean(td, tag=PTAG); check('the DM who holds a player\'s tag gets the whole map', s == 200 and luma(img(b).load()[10, 500]) > 120, s)
# the phone copy: a 4096 px map's is 2048 px; this 2000 px one is already small enough, so check it at its own scale
s, b, _ = mapimg(ta, small=True); pic = img(b)
check('the phone copy (s=small) comes masked too', s == 200 and pic.size[0] <= 2048, [s, pic.size]); masked_ok(pic, W / pic.size[0], 'the phone copy')
s, b, _ = mapimg(G); check('the board tablet gets the masked picture too', s == 200 and luma(img(b).load()[10, 500]) < 24, s)
s, b, _ = mapimg(td); pic = img(b)
check('the DM gets the whole map, fog and cover parts included', s == 200 and luma(pic.load()[10, 500]) > 120 and luma(pic.load()[1300, 600]) > 120, s)
s, raw, _ = rawfile(td); check('…the same bytes as the stored file', s == 200 and raw == b, [s, len(raw) if isinstance(raw, bytes) else raw])
s, r, _ = rawfile(ta); check('a player\'s /api/files/board_maps/… read is a 404 (DevTools finds no whole map)', s == 404, s)
s, r, _ = rawfile(ta, f=MAP['small']); check('…and the phone copy\'s too', s == 404, s)
s, r, _ = rawfile(G); check('…and the tablet\'s', s == 404, s)
s, r, _ = req('GET', '/api/board/mapimg/%s/%s?token=nope' % (T, MID)); check('no file token: 404', s == 404, s)
(tx, ix) = user('bmkx'); s, r, _ = mapimg(tx); check('a player not seated at the table: 404', s == 404, s)
check('…also with the right tag, by the header', clean(tx, tag=PTAG)[0] == 404)

t0 = time.time(); fogs({'fog': {MID: ''}})
s, b, _ = mapimg(ta); pic = img(b)
check('the DM clears the fog: the player\'s next picture shows the band at once (%.1f s)' % (time.time() - t0), s == 200 and luma(pic.load()[10, 500]) > 120 and luma(pic.load()[1300, 600]) < 24, s)

# ── A hidden map hides what stands on it, and its fog waits with the DM ────────────────────────────────────
upmap(T, td, jpeg(1000, 1000)); M2 = [m for m in maps() if m['id'] != MID][0]['id']
lay({'maps': [{'id': M2, 'x': 3000, 'y': 0, 'hidden': True}]})
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'init': {},
         'copies': [{'id': 'bmlurk', 't': 'gob1', 'name': 'Lurker', 'max': 7, 'hp': 7}, {'id': 'bmopen', 't': 'gob1', 'name': 'Scout', 'max': 7, 'hp': 7}]}
check('the DM saves a fight of two goblins', req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)[0] == 200)
s, r, _ = lay({'place': [{'k': 'f', 'id': 'bmlurk', 'x': 32, 'y': 4, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'bmopen', 'x': 5, 'y': 4, 'sz': 1, 'sp': 6}]})
check('…places one on the hidden map (square 32, 4) and one on the shown map', s == 200, r)
pb = board(); ids = [t['id'] for t in pb.get('tokens') or []]; fids = [f['id'] for f in pb.get('foes') or []]
check('the player\'s board has no token of the enemy on the hidden map, nor its foe entry', 'bmlurk' not in ids and 'bmlurk' not in fids and 'bmopen' in ids, [ids, fids])
check('…nor the tablet\'s', 'bmlurk' not in [t['id'] for t in board(G).get('tokens') or []])
check('…the DM\'s answer keeps it (fogged)', any(t['id'] == 'bmlurk' for t in (r.get('fogged') or {}).get('t', [])), r.get('fogged'))
s, r, _ = fogs({'fog': {M2: '*'}, 'reveal': {M2: {'m': 9, 'dv': True}}})
check('the DM fogs the hidden map and switches on Reveal around heroes there', s == 200 and (r.get('fogged') or {}).get('mf', {}).get(M2) and (r.get('fogged') or {}).get('mr', {}).get(M2), r)
pb = board(); check('the board players read has neither (no id, no fog shape of the hidden map)', M2 not in (pb.get('fog') or {}) and M2 not in (pb.get('reveal') or {}) and M2 not in json.dumps(pb), [pb.get('fog'), pb.get('reveal')])
M2F = [m for m in maps() if m['id'] == M2][0]['file']
s, r, _ = mapimg(ta, mid=M2); check('the hidden map\'s picture: 404 for a player', s == 404, s)
check('…also with a tag', clean(ta, mid=M2, tag='"dm-%s"' % M2F)[0] == 404)
s, r, _ = mapimg(td, mid=M2); check('…200 for the DM', s == 200, s)
s, r, _ = lay({'maps': [{'id': M2, 'hidden': False}]})
pb = board(); check('the DM shows the map: its fog and reveal are back on the board', pb.get('fog', {}).get(M2) and pb.get('reveal', {}).get(M2), [pb.get('fog'), pb.get('reveal')])
check('…and the enemy stays hidden, now under that fog', 'bmlurk' not in [t['id'] for t in pb.get('tokens') or []])
fogs({'fog': {M2: ''}}); pb = board()
check('the fog lifted: the enemy is back for the player', 'bmlurk' in [t['id'] for t in pb.get('tokens') or []], pb.get('tokens'))
s, b, _ = mapimg(ta, mid=M2); check('…and the player reads that map\'s picture', s == 200, s)

print('\nall mask checks passed' if all_ok() else '\nSOME MASK CHECKS FAILED'); sys.exit(0 if all_ok() else 1)
