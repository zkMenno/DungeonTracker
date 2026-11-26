# Server test of a DM's one storage allowance (#369 review; Menno 26 Nov: "every custom or uploaded asset counts, the
# built-in art doesn't", 200 MB a DM, more for friends set by an admin). Why: board maps and enemy pictures counted
# toward nothing, so one account could keep about 0.8 GB in maps alone (20 code tables × 5 maps × ~8 MB).
# server/board_maps.go addMap, foe_pics.go setFoePic, board_handouts.go handoutBytes/quotaFor, pb_hooks/scenes_utils.js
# storedBytes/quotaOf/lay, pb_migrations/1765030100_upload_bytes.js. Each check fails without its part:
#   • a map upload stores its size and uploader (hidden: a player reads neither), and the DM's storage line counts it
#   • an enemy picture counts too
#   • a map that doesn't fit is refused and nothing is stored; the allowance covers every table of the DM
#   • an admin's allowance for the account (users.storage_mb) lets the same map in; 0 goes back to 200 MB
#   • a scene load's map copies count toward the DM who loaded it; a co-DM's upload toward the co-DM
#   • near the limit, a scene's Undo that only swaps the maps back fits (the Undo copy isn't counted with them)
# Accounts made by the test superuser (REVIEW.md R11). Run: python3 tools/test/web/boardquotatest.py [server URL], or
# bash tools/verify.sh boardquotatest.
import io, json, os, random, sys, urllib.error, urllib.parse, urllib.request, uuid
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address: its uploads don't share 127.0.0.1's allowance
RUN = uuid.uuid4().hex[:5]
MB = 1024 * 1024

def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=120) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    n = 'bq' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
SU = _su()
(td, idm), (tp, ip) = user('dm'), user('pl')
mk = lambda: req('POST', '/api/tables', {'name': 'Quota ' + RUN, 'dm': True}, td)[1]
m1, m2 = mk(), mk(); T1, T2 = m1['table']['id'], m2['table']['id']
s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': ip, 'data': {'id': 900000003}, 'visibility': 'party'}, tp)
req('POST', '/api/tables/join', {'code': m1['code'], 'character': c['id']}, tp)
used = lambda tid=T1: req('POST', '/api/board/handout', {'table': tid, 'op': 'info'}, td)[1]
u0 = used()
check('set-up: a DM with two tables, nothing stored, 200 MB', u0.get('used') == 0 and u0.get('quota') == 200 * MB, u0)

# ── A map counts ─────────────────────────────────────────────────────────────
s, r = upmap(T1, td, jpeg(1200, 800)); MID = r.get('id', '') if s == 200 else ''
s, raw = req('GET', '/api/collections/board_maps/records/' + MID, tok=SU)
check('a map upload stores its size and its uploader', MID and raw.get('bytes', 0) > 0 and raw.get('by') == idm, raw)
s, seen = req('GET', '/api/collections/board_maps/records/' + MID, tok=tp)
check('…a seated player reads the map but neither field', s == 200 and 'bytes' not in seen and 'by' not in seen, seen)
u1 = used()
check('…and the DM\'s storage line counts it', u1.get('used') == raw.get('bytes'), [u1, raw.get('bytes')])
check('…on every table of the DM', used(T2).get('used') == u1.get('used'), used(T2))

# ── An enemy picture counts ──────────────────────────────────────────────────────
s, fp = req('POST', '/api/collections/foe_pics/records', {'owner': idm, 'eid': 'gob' + RUN[:4], 'bytes': 3 * MB}, SU)
check('an enemy picture counts too', s == 200 and used().get('used') == u1['used'] + 3 * MB, [s, fp, used()])
req('DELETE', '/api/collections/foe_pics/records/' + fp.get('id', 'x'), tok=SU)

# ── Full: refused, on every table; an admin's allowance lets it in ─────────────────────────────
req('PATCH', '/api/collections/board_maps/records/' + MID, {'bytes': 200 * MB - 1000}, SU)
s, r = upmap(T2, td, jpeg(1200, 800))
nmaps = lambda: req('GET', '/api/collections/board_maps/records?perPage=50&filter=' + urllib.parse.quote("by='%s'" % idm), tok=SU)[1].get('totalItems')
check('a map past the DM\'s 200 MB is refused (another table of theirs), nothing stored', s == 400 and 'fill your storage' in json.dumps(r) and nmaps() == 1, [s, r, nmaps()])
req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 300}, SU)
check('an admin\'s allowance shows as the DM\'s quota', used().get('quota') == 300 * MB, used())
s, r = upmap(T2, td, jpeg(1200, 800)); M2 = r.get('id', '') if s == 200 else ''
check('…and the same map now fits', s == 200 and M2 and nmaps() == 2, [s, r])
req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 0}, SU)
check('0: back on the default 200 MB', used().get('quota') == 200 * MB, used())
req('PATCH', '/api/collections/board_maps/records/' + MID, {'bytes': raw.get('bytes', 1)}, SU)

# ── A scene load's map copies count for the DM who loads it ────────────────────────────────
scene = lambda body, tid=T1: req('POST', '/api/board/scene', dict({'table': tid}, **body), td)
s, r = scene({'op': 'save', 'name': 'Den ' + RUN}); SC = (r.get('item') or {}).get('id', '')
s, r = scene({'op': 'load', 'id': SC}, T2)
mine = lambda: req('GET', '/api/collections/board_maps/records?perPage=50&filter=' + urllib.parse.quote("by='%s'" % idm), tok=SU)[1].get('items', [])
rows = lambda col, f: req('GET', '/api/collections/' + col + '/records?perPage=50&filter=' + urllib.parse.quote(f), tok=SU)[1].get('items', [])
def total():   # what the DM stores, summed here from the records: the storage line must say the same
    return (sum(x.get('bytes', 0) for x in mine()) + sum(x.get('bytes', 0) for x in rows('board_scenes', "dm='%s'" % idm))
            + sum(x.get('bytes', 0) for x in rows('board_handouts', "dm='%s'" % idm)) + sum(x.get('bytes', 0) for x in rows('board_stickers', "dm='%s'" % idm)))
check('a scene load\'s map copies count toward the loading DM, and the storage line is the sum of every upload', s == 200 and len(mine()) == 2 and all(m.get('bytes', 0) > 0 for m in mine())
      and used().get('used') == total(), [s, used().get('used'), total()])

# ── Near the limit: the scene's Undo swaps the maps back and fits (independent review, #369) ─────────────────
undo = rows('board_scenes', "dm='%s' && kind='undo'" % idm); UB = undo[0].get('bytes', 0) if undo else 0
req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 1}, SU)
pad = 1 * MB - (used().get('used', 0) - UB) - 1000
s, fp = req('POST', '/api/collections/foe_pics/records', {'owner': idm, 'eid': 'pad' + RUN[:4], 'bytes': pad}, SU)
s, r = scene({'op': 'undo'}, T2)
check('…a 1 MB allowance, its Undo copy pushing it over: Undo still works (its own copy no longer counts once it\'s used)', s == 200 and used(T2).get('used', 0) <= 1 * MB, [s, r if s != 200 else '', used(T2), UB, pad])
s, r = upmap(T2, td, jpeg(1200, 800)); check('…while a new map past it is still refused', s == 400 and 'fill your storage' in json.dumps(r), [s, r])
req('DELETE', '/api/collections/foe_pics/records/' + fp.get('id', 'x'), tok=SU); req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 0}, SU)

# ── A co-DM's upload counts toward the co-DM ──────────────────────────────────────────────
s, _ = req('POST', '/api/tables/codm', {'table': T1, 'character': c['id']}, td)
s, r = upmap(T1, tp, jpeg(1000, 700)); CM = r.get('id', '') if s == 200 else ''
s, raw = req('GET', '/api/collections/board_maps/records/' + CM, tok=SU)
check('a co-DM\'s map counts toward the co-DM, not the DM', CM and raw.get('by') == ip and used().get('used') == total(), [raw.get('by'), ip, used().get('used'), total()])

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
