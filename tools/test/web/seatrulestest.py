# Server test of the seat read rules (#330; pb_migrations/1764600100_seat_read_rules.js). Why: the read rules of tables,
# memberships, roll_feeds, boards and board_maps said "I have a seat at this table" as an @collection join with no
# condition, so each check walked every seat on the site (the cost #325 removed from characters, play and notes). They
# now read the reader's own seats (@request.auth.memberships_via_user). Same readers as before, pinned here per
# collection, through the records API (list and view):
#   • the table's DM and a player seated there read them (a seated player the other players' seats too); a player seated at ANOTHER table (a seat elsewhere isn't
#     enough), a stranger and someone signed out don't
#   • roll_feeds: the "table" feed for the DM and the seated, the "dm" feed for the DM only
#   • board_maps: a hidden map for the DM only
#   • a live tablet of the table reads them (its own branch, unchanged); a tablet whose link ended doesn't
#   • no @collection join is left in these rules
# Run: python3 tools/test/web/seatrulestest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import json, os, sys, urllib.error, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
q = urllib.parse.quote
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()

def req(method, path, body=None, tok=None, raw=None, ctype=None, xff=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {}), **({'X-Forwarded-For': xff} if xff else {})}
    r = urllib.request.Request(B + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
def char(tok, uid, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': uid, 'data': {'id': ddb, 'name': 'Seat %d' % ddb}, 'visibility': 'private'}, tok)
    assert s == 200, (s, c); return c
def form(data):
    k = uuid.uuid4().hex
    out = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k

(td, idd), (ta, ia), (tb, ib), (tx, ix), (tm, im) = user('srd'), user('sra'), user('srb'), user('srx'), user('srm')
ca, cb, cm = char(ta, ia, 900000001), char(tb, ib, 900000002), char(tm, im, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Seat rules', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': ca['id']}, ta)             # Pip's player sits here
req('POST', '/api/tables/join', {'code': CODE, 'character': cm['id']}, tm)             # and a party mate
s, m2 = req('POST', '/api/tables', {'name': 'Elsewhere', 'dm': True}, tx); T2 = m2['table']['id']
req('POST', '/api/tables/join', {'code': m2['code'], 'character': cb['id']}, tb)       # Corwin's player sits only at T2
SEAT = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s' && user='%s'" % (T, ia)), tok=_su())[1]['items'][0]['id']
MATE = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s' && user='%s'" % (T, im)), tok=_su())[1]['items'][0]['id']   # another player's seat: readable only through "I sit at this table"
BID = req('POST', '/api/board/open', {'table': T}, td)[1]['board']['id']
body, ct = form(PHOTO); s, mp = req('POST', '/api/board/map/' + T, tok=td, raw=body, ctype=ct); MAP = (mp or {}).get('id') or (mp or {}).get('map', {}).get('id')
if not MAP: MAP = req('GET', '/api/collections/board_maps/records?filter=' + q("board='%s'" % BID), tok=_su())[1]['items'][0]['id']
body, ct = form(PHOTO); req('POST', '/api/board/map/' + T, tok=td, raw=body, ctype=ct)
HID = [x['id'] for x in req('GET', '/api/collections/board_maps/records?filter=' + q("board='%s'" % BID), tok=_su())[1]['items'] if x['id'] != MAP][0]
req('PATCH', '/api/collections/board_maps/records/' + HID, {'hidden': True}, _su())
def feed(a):   # the table's roll feed for that audience (made with the table, or made here)
    items = req('GET', '/api/collections/roll_feeds/records?filter=' + q("table='%s' && audience='%s'" % (T, a)), tok=_su())[1]['items']
    return items[0]['id'] if items else req('POST', '/api/collections/roll_feeds/records', {'table': T, 'audience': a, 'rolls': []}, _su())[1].get('id')
FEED = {a: feed(a) for a in ('table', 'dm')}
s, l = req('POST', '/api/board/link', {'table': T}, td)
s, j = screen_join(req, _su, {'code': (l or {}).get('code')}, xff='10.201.3.1'); G = (j or {}).get('token')
check('set-up: a table, a seat, a board with a map and a hidden map, both roll feeds, a live tablet', bool(MAP and HID and all(FEED.values()) and G), [MAP, HID, FEED, bool(G)])

# what one reader can read of each record: view (200) and found in a list
def reads(tok):
    def one(coll, rid):
        v = req('GET', '/api/collections/%s/records/%s' % (coll, rid), tok=tok)[0] == 200
        s, d = req('GET', '/api/collections/%s/records?filter=%s' % (coll, q("id='%s'" % rid)), tok=tok)
        return v and s == 200 and len(d['items']) == 1 if v else (s == 200 and len((d or {}).get('items') or []) == 1)
    return {'table': one('tables', T), 'seat': one('memberships', SEAT), 'mate seat': one('memberships', MATE), 'table feed': one('roll_feeds', FEED['table']), 'DM feed': one('roll_feeds', FEED['dm']),
            'board': one('boards', BID), 'map': one('board_maps', MAP), 'hidden map': one('board_maps', HID)}
ALL = {'table': True, 'seat': True, 'mate seat': True, 'table feed': True, 'DM feed': True, 'board': True, 'map': True, 'hidden map': True}
NONE = {k: False for k in ALL}
for who, tok, want in [
        ("the table's DM: everything", td, ALL),
        ('a player seated there: all but the DM feed and the hidden map', ta, dict(ALL, **{'DM feed': False, 'hidden map': False})),
        ('a player seated at another table only: nothing (a seat elsewhere isn\'t enough)', tb, NONE),
        ('the other table\'s DM: nothing', tx, NONE),
        ('a live tablet of the table: all but the DM feed and the hidden map', G, dict(ALL, **{'DM feed': False, 'hidden map': False})),
        ('someone signed out: nothing', None, NONE)]:
    got = reads(tok); check(who, got == want, got)
# a list without a filter (the home screen's "my tables") gives the seated player their own table, not the other one
s, d = req('GET', '/api/collections/tables/records?perPage=200', tok=ta); ids = [x['id'] for x in (d or {}).get('items') or []]
check('a seated player\'s list of tables holds their table and not the other one', T in ids and T2 not in ids, ids)
s, d = req('GET', '/api/collections/memberships/records?perPage=200', tok=ta); tabs = {x['table'] for x in (d or {}).get('items') or []}
check('…and their list of seats only seats at their own tables', tabs == {T}, sorted(tabs))
# Pip's player leaves: the reads go with the seat
req('DELETE', '/api/collections/memberships/records/' + SEAT, tok=_su())
got = reads(ta); check('once the seat is gone, that player reads nothing of the table', got == NONE, got)
req('POST', '/api/board/link/end', {'table': T}, td)
got = reads(G); check('a tablet whose link ended reads nothing', got == NONE, got)

# ── No @collection join comes back into these rules ────────────────────────────────────────────────
left = []
for n in ('tables', 'memberships', 'roll_feeds', 'boards', 'board_maps'):
    c = req('GET', '/api/collections/' + n, tok=_su())[1]
    for k in ('listRule', 'viewRule'):
        if '@collection.' in (c.get(k) or ''): left.append(n + '.' + k)
check('tables, memberships, roll_feeds, boards and board_maps read rules have no @collection join', not left, left)
print('seatrulestest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
