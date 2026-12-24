# Server test of the board link for a shared tablet (map mode job 4, #240; server/pb_hooks/board.pb.js, board_hooks.js,
# board_utils.js, pb_migrations/1764200040_board_links.js; spec: the project doc claude/map-mode-spec.md, decision 4).
# Why: a board link lets a device with no account into one table's board. So this pins what Menno decided on 18 and
# 19 Nov:
#   • only the table's DM makes, checks and ends a link; the code is shown once and only its hash is stored
#   • the right code gives a tablet session for that ONE table: it reads that board, its shown maps, the turn order,
#     the seat names, the table's roll feed and the trackers of sheets shared with Party or Public; never another
#     table's board, maps or sheets, a private sheet, full sheets, notes, the DM's enemies or feed
#   • it moves and undoes like anyone at the table (decision 3), and nothing else: no set-up, no rolls, no records API
#     writes, no other routes
#   • nothing works after the DM ends it (live updates stop too) or once its 12 hours are over
#   • code guessing per address: only wrong codes count (#290); slowed after 5 in 15 minutes, refused after 10, even
#     with the right code. Codes are 8 letters (#320); the 20-address flood is in boardjointest.py
#   • a screen and a spectator read a shown map's name (#1039), never a hidden one's, and can't filter or sort on it
# Uses a code table (no D&D Beyond campaign needed) and its own accounts (blkd, blka, blkb, blko, blkx).
# Every call comes from an address invented for this run (X-Forwarded-For: the local server trusts it, as behind Caddy),
# so its 10 wrong code tries and the join and upload counts are that address's, not 127.0.0.1's: the board tests after
# it on the same server start with every allowance (#341, #351). It still uses up that address's tries for 15 minutes.
#   python3 tools/test/web/boardlinktest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh boardlinktest
import json, random, sys, threading, time, urllib.error, urllib.request, uuid, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
import functools
from _http import B, _su, user, check, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.250.%d.%d' % (random.randint(0, 254), random.randint(1, 254))   # this run's own address (above)
req = functools.partial(_http.req, xff=ADDR)
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()

def upmap(table, tok, name=None):   # name: the map's own (#1039), sent before the picture
    k = uuid.uuid4().hex
    body = b'' if name is None else ('--%s\r\nContent-Disposition: form-data; name="name"\r\n\r\n%s\r\n' % (k, name)).encode()
    body += ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + PHOTO + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
def su_list(coll, flt):
    return req('GET', '/api/collections/%s/records?perPage=50&filter=%s' % (coll, urllib.request.quote(flt)), tok=_su())[1].get('items', [])

# ── Live updates: a minimal PocketBase realtime client (server-sent events) ─────────────────────────────
class Live:
    def __init__(self, tok, topic):
        self.events, self.closed = [], False
        self.r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream', 'X-Forwarded-For': ADDR}), timeout=60)
        cid = None
        while cid is None:
            line = self.r.readline().decode()
            if line.startswith('data:'): cid = json.loads(line[5:])['clientId']
        self.sub = req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': [topic]}, tok)[0]
        threading.Thread(target=self._read, daemon=True).start()
    def _read(self):
        try:
            for line in self.r:
                line = line.decode()
                if line.startswith('data:'): self.events.append(json.loads(line[5:]))
        except Exception: pass
        self.closed = True
    def wait(self, n, secs=3):
        t = time.time()
        while len(self.events) < n and time.time() - t < secs: time.sleep(0.05)
        return len(self.events) >= n

mk = lambda tok, owner, ddb, vis: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': vis}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (to, io_), (tx, ix) = user('blkd'), user('blka'), user('blkb'), user('blko'), user('blkx')
ca, cb, co = mk(ta, ia, 900000002, "private"), mk(tb, ib, 900000001, "party"), mk(to, io_, 900000003, "party")
pa = req('POST', '/api/collections/play/records', {'character': ca['id'], 'state': {'hp': 9}}, ta)[1]
pb_ = req('POST', '/api/collections/play/records', {'character': cb['id'], 'state': {'hp': 7}}, tb)[1]
po = req('POST', '/api/collections/play/records', {'character': co['id'], 'state': {'hp': 5}}, to)[1]
s, m = req('POST', '/api/tables', {'name': 'Link test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
# a second table, run by someone else, with the outsider's party sheet at it: the tablet must see none of it
s, m2 = req('POST', '/api/tables', {'name': 'Other table', 'dm': True}, tx); T2 = m2['table']['id']
req('POST', '/api/tables/join', {'code': m2['code'], 'character': co['id']}, to)
BID = req('POST', '/api/board/open', {'table': T}, td)[1]['board']['id']
BID2 = req('POST', '/api/board/open', {'table': T2}, tx)[1]['board']['id']
req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': ca['id'], 'x': 1, 'y': 1}, {'k': 'c', 'id': cb['id'], 'x': 3, 'y': 1}]}, td)
s, mp = upmap(T, td, 'Abandoned mine'); MAP = mp.get('id') if isinstance(mp, dict) else None
s, mh = upmap(T, td, 'Gothic crypt'); HID = mh.get('id') if isinstance(mh, dict) else None
req('POST', '/api/board/layout', {'table': T, 'maps': [{'id': HID, 'hidden': True}]}, td)
s, mo = upmap(T2, tx); MAP2 = mo.get('id') if isinstance(mo, dict) else None
check('set-up: two tables, a board each, three maps', all([BID, BID2, MAP, HID, MAP2]), [BID, BID2, MAP, HID, MAP2])

# ── Making a link: the DM (any seated player too since #266, Menno 19 Nov; boardhosttest covers players' links) ──
s, LP = req('POST', '/api/board/link', {'table': T}, ta); check('a seated player may make one too (#266), and end it again', s == 200 and req('POST', '/api/board/link/end', {'table': T}, ta)[0] == 200, [s, LP])
s, _ = req('POST', '/api/board/link', {'table': T}, to); check('…nor an outsider', s == 404)
s, _ = req('POST', '/api/board/link', {'table': T}); check('…nor someone signed out (401)', s == 401)
s, L = req('POST', '/api/board/link', {'table': T}, td)
check('the DM makes one: an 8-letter code (#320), about 12 hours', s == 200 and len(L['code']) == 8 and L['code'].isalpha() and 11.9 * 3600 < (time.mktime(time.strptime(L['expires'][:19], '%Y-%m-%dT%H:%M:%S')) - time.mktime(time.gmtime())) <= 12 * 3600 + 5, L)
rows = su_list('board_links', 'table = "%s" && revoked = false' % T)
check('only a hash of the code is stored', len(rows) == 1 and L['code'] not in json.dumps(rows) and len(rows[0].get('code_hash', '')) == 64, rows)
s, st = req('POST', '/api/board/link/status', {'table': T}, td); check('the DM sees it\'s on (never the code again)', s == 200 and st['active'] and 'code' not in st, st)
s, st = req('POST', '/api/board/link/status', {'table': T}, ta); check('a player asking sees only their own (none now), never the DM\'s (#266)', s == 200 and st.get('active') is False and 'others' not in st, st)
s, _ = req('GET', '/api/collections/board_links/records', tok=td); s2, d2 = req('GET', '/api/collections/board_links/records', tok=td)
check('nobody reads links through the records API', s >= 400 or d2.get('items') == [], d2)

# ── Joining (a right try, then wrong try 1 of this address's 10) ──────────────────────────────────────
s, J = screen_join(req, _su, {'code': L['code'].lower()[:4] + '-' + L['code'].lower()[4:]})
check('the right code (any case, a dash is fine) gives a tablet session for that table', s == 200 and J.get('token') and J.get('table') == T, J)
G = J.get('token') if s == 200 else None
s, _ = req('POST', '/api/board/join', {'code': 'ZZZZZZZZ' if L['code'] != 'ZZZZZZZZ' else 'YYYYYYYY'}); check('a wrong code: 400', s == 400)

# ── What the tablet reads ───────────────────────────────────────────────────────────
get = lambda path: req('GET', path, tok=G)
check('it reads its table\'s board', get('/api/collections/boards/records/' + BID)[0] == 200)
check('…not another table\'s board', get('/api/collections/boards/records/' + BID2)[0] == 404)
s, l = get('/api/collections/boards/records'); check('…and lists only its own', s == 200 and [x['id'] for x in l['items']] == [BID], l)
check('it reads its table (turn order) but not the other', get('/api/collections/tables/records/' + T)[0] == 200 and get('/api/collections/tables/records/' + T2)[0] == 404)
s, l = get('/api/collections/memberships/records'); check('the seat list: its table\'s names only', s == 200 and sorted(x['character'] for x in l['items']) == sorted([ca['id'], cb['id']]), l)
s, l = get('/api/collections/roll_feeds/records'); check('the roll feed: its table\'s, never the DM\'s', s == 200 and len(l['items']) >= 1 and all(x['table'] == T and x['audience'] == 'table' for x in l['items']), l)
check('no seat\'s tracker, not even a sheet shared with the party (#381: coins and items stay off the tablet; HP and conditions come from the party summary)', get('/api/collections/play/records/' + pb_['id'])[0] == 404)
s, l = get('/api/collections/play/records'); check('…and the tracker list is empty', s == 200 and l.get('items') == [], [s, l])
s, bd = get('/api/collections/boards/records/' + BID); seats = {x.get('id'): x for x in (bd.get('party') or [])} if s == 200 else {}
check('…while the board\'s party summary still has every seat: HP and conditions for a shared sheet, only the name of a Private one (#369)', set(seats) == {ca['id'], cb['id']}
      and 'hp' in seats[cb['id']] and 'cond' in seats[cb['id']] and seats[ca['id']].get('priv') is True and 'hp' not in seats[ca['id']] and seats[ca['id']].get('n'), [s, seats])
check('…of a private sheet at the table: no', get('/api/collections/play/records/' + pa['id'])[0] == 404)
check('…of a party sheet at another table: no', get('/api/collections/play/records/' + po['id'])[0] == 404)
for coll, rid in [('characters', cb['id']), ('notes', ''), ('foe_fights', ''), ('board_guests', ''), ('users', ib)]:
    s, d = req('GET', '/api/collections/%s/records/%s' % (coll, rid) if rid else '/api/collections/%s/records' % coll, tok=G)
    check('…no %s' % coll, s >= 400 or d.get('items') == [], [s, d])
# a public sheet: through expand, at its own table or another, and by its tracker at another table (review, 19 Nov)
req('PATCH', '/api/collections/characters/records/' + cb['id'], {'visibility': 'public'}, tb); req('PATCH', '/api/collections/characters/records/' + co['id'], {'visibility': 'public'}, to)
s, l = get('/api/collections/memberships/records?expand=character'); check('a public sheet doesn\'t come along through expand=character', s == 200 and not any(x.get('expand', {}).get('character') for x in l['items']), l)
s, l = get('/api/collections/play/records?expand=character'); check('…nor through the tracker\'s expand', s == 200 and not any(x.get('expand', {}).get('character') for x in l['items']), l)
check('…a public sheet at another table: not by its tracker, not by itself', get('/api/collections/play/records/' + po['id'])[0] == 404 and get('/api/collections/characters/records/' + co['id'])[0] >= 400)
lvc = Live(G, 'characters/' + co['id']); lvp = Live(G, 'play/' + po['id'])
req('PATCH', '/api/collections/characters/records/' + co['id'], {'hide_rolls': True}, to); req('PATCH', '/api/collections/play/records/' + po['id'], {'state': {'hp': 4}}, to)
time.sleep(1.5); check('…nor live, from another table', not lvc.events and not lvp.events, [lvc.events, lvp.events])
s, d = req('GET', '/api/collections/characters/records/' + co['id'], tok=ta); check('a player still opens a public sheet by its link', s == 200, d)
req('PATCH', '/api/collections/characters/records/' + cb['id'], {'visibility': 'party'}, tb)
s, ft = req('POST', '/api/files/token', tok=G); FT = ft.get('token') if s == 200 else ''
# #398: a tablet reads a map through the masked route (server/board_mapmask.go); PocketBase's own file route is the DM's
def mapfile(mid):
    return req('GET', '/api/board/mapimg/%s/%s?token=%s' % (T, mid, FT))[0]
def rawmap(mid):
    rows = su_list('board_maps', 'id = "%s"' % mid); f = rows[0]['file'] if rows else 'x.jpg'
    return req('GET', '/api/files/board_maps/%s/%s?token=%s' % (mid, f, FT))[0]
check('a file token, and with it the shown map', FT and mapfile(MAP) == 200, ft)
check('…through the masked route only: the stored file is the DM\'s (#398)', rawmap(MAP) == 404)
check('…not the map the DM hid', mapfile(HID) == 404)
check('…not another table\'s map', mapfile(MAP2) == 404)

# ── Map names (#1039): the DM's tablet, a screen a player let in, a spectator link ─────────────────────────────
s, LQ = req('POST', '/api/board/link', {'table': T}, ta); SCR = (screen_join(req, _su, {'code': LQ.get('code', '')})[1] or {}).get('token')
s, LS = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); JS = screen_join(req, _su, {'code': LS.get('code', '')})[1] or {}; SP = JS.get('token')
check('set-up: a second screen (a player\'s link) and a spectator', SCR and SP and JS.get('kind') == 'spectator', [LQ, LS, JS])
quo = urllib.request.quote
for who, g in [('the tablet', G), ('the screen', SCR), ('the spectator', SP)]:
    s, l = req('GET', '/api/collections/board_maps/records', tok=g)
    check('%s reads the shown map\'s name, never the hidden one\'s' % who, s == 200 and [(x['id'], x.get('name')) for x in l['items']] == [(MAP, 'Abandoned mine')], [s, l])
    s, r = req('GET', '/api/collections/board_maps/records/' + HID, tok=g); check('…nor by the hidden map\'s id', s == 404 and 'crypt' not in json.dumps(r), [s, r])
    if g != SP:   # maps come live as the board's expand, which a spectator may not ask for (board_maps.go spectatorTopicOK)
        lvm = Live(g, 'boards/' + BID + '?options=' + quo(json.dumps({'query': {'expand': 'board_maps_via_board'}}))); req('POST', '/api/board/layout', {'table': T, 'maps': [{'id': HID, 'x': 9}, {'id': MAP, 'x': 0}]}, td)
        check('…live, the shown map\'s only', lvm.wait(1) and all([m.get('name') for m in x['record'].get('expand', {}).get('board_maps_via_board', [])] == ['Abandoned mine'] for x in lvm.events), [lvm.sub, lvm.events])
    for coll, q in [('board_maps', 'filter=' + quo('name ~ "Goth"')), ('board_maps', 'filter=' + quo('name !~ "Goth"')), ('board_maps', 'sort=name'), ('boards', 'filter=' + quo('board_maps_via_board.name ~ "Goth"')),
                    ('boards', 'filter=' + quo('board_maps_via_board.name !~ "Goth"')), ('boards', 'sort=board_maps_via_board.name'), ('boards', 'filter=' + quo('@collection.board_maps.name ~ "Goth"'))]:
        s, r = req('GET', '/api/collections/%s/records?%s' % (coll, q), tok=g); check('…%s asked %s: refused' % (coll, urllib.request.unquote(q)), s in (400, 403), [s, r])
s, r = req('POST', '/api/board/layout', {'table': T, 'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, G)
check('the screen\'s own layout answer has the shown map, nothing of the hidden one', s == 200 and [x['id'] for x in r['maps']] == [MAP] and 'crypt' not in json.dumps(r) and HID not in json.dumps(r), [s, r])
req('POST', '/api/board/link/end', {'table': T}, ta); req('POST', '/api/board/link/end', {'table': T, 'link': LS.get('id')}, td)

# ── What the tablet does ────────────────────────────────────────────────────────────
s, r = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 5, 'y': 5}, G); check('it moves a token (decision 3)', s == 200 and any(t['id'] == ca['id'] and t['x'] == 5 for t in r['board']['tokens']), r)
s, r = req('POST', '/api/board/undo', {'table': T}, G); check('…and undoes it, signed "tablet" in the history', s == 200 and r['done']['by'] == 'tablet', r)
s, _ = req('POST', '/api/board/redo', {'table': T}, G); check('…and redoes it', s == 200)
s, _ = req('POST', '/api/board/move', {'table': T2, 'id': co['id'], 'x': 1, 'y': 1}, G); check('…not on another table\'s board', s == 404)
for path, body in [('/api/board/layout', {'table': T, 'locked': True}), ('/api/board/link', {'table': T}), ('/api/board/link/end', {'table': T}),
                   ('/api/roll', {'table': T, 'dice': [{'s': 20, 'n': 1}]}), ('/api/tables/join', {'code': CODE, 'character': ca['id']})]:
    # (#292: the layout route now lets a central screen set the grid, so the lock is refused there, with a 404)
    s, _ = req('POST', path, body, G); check('…nothing else: %s refused (403)' % path, s == 403 or (path == '/api/board/layout' and s == 404), s)
s, _ = req('GET', '/api/ddb/900000001', tok=G); check('…not the D&D Beyond routes either', s == 403, s)
s, _ = req('PATCH', '/api/collections/play/records/' + pb_['id'], {'state': {'hp': 1}}, G); check('…no records API writes', s == 403, s)
s, _ = req('POST', '/api/collections/board_guests/auth-refresh', tok=G); check('…its session can\'t be refreshed past 12 h', s >= 400, s)
req('POST', '/api/board/layout', {'table': T, 'locked': True}, td)
s, _ = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 6, 'y': 6}, G); check('the DM\'s lock stops the tablet too', s == 400)
req('POST', '/api/board/layout', {'table': T, 'locked': False}, td)

# ── Live updates, and the end of the link ────────────────────────────────────────────────
lv = Live(G, 'boards/' + BID)
req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 2, 'y': 2}, ta)
check('the tablet gets the board live', lv.sub == 204 and lv.wait(1), [lv.sub, lv.events])
s, _ = req('POST', '/api/board/link/end', {'table': T}, ta); s2, st = req('POST', '/api/board/link/status', {'table': T}, td)
check('a player\'s End board link ends only their own: the DM\'s stays on (#266)', s == 200 and st.get('active') is True, [s, st])
s, e = req('POST', '/api/board/link/end', {'table': T}, td); check('the DM ends it', s == 200 and not e['active'], e)
n = len(lv.events); req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 3, 'y': 3}, ta); time.sleep(1.5)
check('…its live updates stop at once', len(lv.events) == n, lv.events[n:])
check('…it reads nothing any more', get('/api/collections/boards/records/' + BID)[0] in (401, 403, 404) and get('/api/collections/tables/records/' + T)[0] in (401, 403, 404))
s, _ = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 4, 'y': 4}, G); check('…and moves nothing', s in (401, 403, 404), s)
check('…and the status says off', req('POST', '/api/board/link/status', {'table': T}, td)[1].get('active') is False)

# ── Run out after 12 hours (the clock set back on the link: a right try, then wrong try 2) ──────────────────────
s, L2 = req('POST', '/api/board/link', {'table': T}, td)
s, J2 = screen_join(req, _su, {'code': L2['code']}); G2 = J2.get('token')
check('a new link works', s == 200 and req('GET', '/api/collections/boards/records/' + BID, tok=G2)[0] == 200, J2)
lid = su_list('board_links', 'table = "%s" && revoked = false' % T)[0]['id']
req('PATCH', '/api/collections/board_links/records/' + lid, {'expires': '2020-01-01 00:00:00.000Z'}, _su())
check('once its 12 hours are over the tablet reads nothing', req('GET', '/api/collections/boards/records/' + BID, tok=G2)[0] in (401, 403, 404))
s, _ = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 4, 'y': 4}, G2); check('…and moves nothing', s in (401, 403, 404), s)
s, _ = screen_join(req, _su, {'code': L2['code']}); check('…and its code doesn\'t open it again', s == 400, s)

# ── One screen a link (#292, was five tablets a link; right codes, so no tries used) ─────────────────────────────
s, L3 = req('POST', '/api/board/link', {'table': T}, td)
lid = L3.get('id', '')   # (#292: the run-out link above keeps its row, its screen was in)
s, J3 = screen_join(req, _su, {'code': L3['code']}); G3 = J3.get('token'); check('a screen gets in', s == 200, s)
s, d = req('POST', '/api/board/join', {'code': L3['code']}); check('…a second one on the same code doesn\'t', s == 400, d)
s, st = req('POST', '/api/board/link/status', {'table': T}, td); check('the DM sees its one screen', st.get('tablets') == 1, st)
s, L4 = req('POST', '/api/board/link', {'table': T}, td)
check('a new link keeps the old one while its screen is in (one link a screen)', len(su_list('board_guests', 'link = "%s"' % lid)) == 1 and req('GET', '/api/collections/boards/records/' + BID, tok=G3)[0] == 200)
s, _ = req('POST', '/api/board/link/end', {'table': T, 'link': lid}, td)
check('…and ending that link ends its screen', s == 200 and len(su_list('board_guests', 'link = "%s"' % lid)) == 0 and req('GET', '/api/collections/boards/records/' + BID, tok=G3)[0] in (401, 403, 404), [s, su_list('board_guests', 'link = "%s"' % lid), req('GET', '/api/collections/boards/records/' + BID, tok=G3)[0]])

# PocketBase's own limit on /api/board/join (20 a minute per address) is not what this part tests, and the joins above
# can fill it when the server is quick: saving the rate limits unchanged resets its counters (as boardhosttest does;
# the hook's own wrong-try count, tested below, stays)
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
# ── Guessing: only wrong codes count (#290); slowed after 5, refused after 10 (wrong tries 3 to 11) ─────────────
wrong = next(c for c in ('ZZZZZZZZ', 'YYYYYYYY', 'XXXXXXXX') if c != L4['code'])
times = []
for i in range(8):
    t = time.time(); s, _ = req('POST', '/api/board/join', {'code': wrong}); times.append((s, round(time.time() - t, 1)))
check('wrong tries 3 to 5 are answered at once (the right joins above used up none)', all(s == 400 and t < 1.5 for s, t in times[:3]), times)
check('wrong tries 6 to 10 are refused as wrong, each slower than the last', all(s == 400 for s, _ in times[3:]) and times[3][1] >= 1.9 and all(b[1] > a[1] for a, b in zip(times[3:], times[4:])), times)
s, _ = req('POST', '/api/board/join', {'code': L4['code']}); check('after 10 wrong tries every try is refused, even with the right code (429)', s == 429, s)

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
