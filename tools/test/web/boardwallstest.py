# Server test of walls, doors and light (#481; server/pb_hooks/board_walls.js, board_hooks.js walls/door/tlight and
# revealStep, board.pb.js POST /api/board/walls, /door, /tlight, pb_migrations/1765070481_board_walls.js; spec W1-4 in
# the project doc claude/board-best-spec.md).
# Why: walls decide what fog a hero's move lifts, so which enemies players may know of; and doors are the first thing on
# the board every seated player (and the table's screen) changes on a map. Each check fails without its rule:
#   • only the DM (and co-DM) draws walls and lights: players, someone not at the table, the tablet and the records API
#     are refused; the caps (400 walls, 40 lights) and bad shapes are refused with nothing stored
#   • everyone at the table reads a shown map's walls; a hidden map's walls only the DM
#   • a seated player and the tablet open and close a door, on a locked map too (Menno, 28 Nov); a locked door only by
#     the DM ("Locked"); nobody but the DM locks one; someone not at the table can't touch one
#   • a token's light: the DM any, a player their own character only, the tablet never
#   • Reveal around heroes stops at a closed door: the goblin in the far room stays hidden; the door opened, the fog
#     behind it clears and the goblin is back for every player in that same save
#   • Undo: a player undoes their door tap; a player can't undo the DM's wall edit; the DM can
#   • a scene keeps the walls, doors and lights, and the heroes' torches
# Run: python3 tools/test/web/boardwallstest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys, io, json, subprocess, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))

def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

class Live:   # a minimal PocketBase realtime client (server-sent events), as boardfogtest.py's
    def __init__(self, tok, topic):
        self.events = []
        self.r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream'}), timeout=60)
        cid = None
        while cid is None:
            line = self.r.readline().decode()
            if line.startswith('data:'): cid = json.loads(line[5:])['clientId']
        req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': [topic]}, tok)
        threading.Thread(target=self._read, daemon=True).start()
    def _read(self):
        try:
            for line in self.r:
                line = line.decode()
                if line.startswith('data:'): self.events.append((time.time(), json.loads(line[5:])))
        except Exception: pass
    def first(self, ok, secs=3, since=0):
        t = time.time()
        while time.time() - t < secs:
            for at, ev in self.events:
                if at >= since and ok(ev): return at, ev
            time.sleep(0.02)
        return None, None

# the sheet's stored data for an invented D&D Beyond character, made by the sheet's own compact() (as boardhptest.py):
# Kestra (900000003) has darkvision 18 m, Corwin (900000001) none
COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/'+process.argv[2]+'.json','utf8'));const c=m.compact(j.data||j);c.syncedAt='2026-11-25T10:00:00.000Z';process.stdout.write(JSON.stringify(c));'''
data_of = lambda ddb: json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, str(ddb)]))

def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
# a 3000 × 1500 map: 24 px cells (125 × 63), a square is 100 px, 30 × 15 squares
W, H, C = 3000, 1500, 24
CW, CH = (W + C - 1) // C, (H + C - 1) // C
def decode(s):
    if not s: return [0] * (CW * CH)
    out, on = [], 0
    for part in s.split('.'): out += [on] * int(part, 36); on = 1 - on
    return out
def fogged_px(fog, px, py): return decode((fog or {}).get(MID))[int(py // C) * CW + int(px // C)] == 1

req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': data_of(ddb), 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (tx, ix) = user('bwld'), user('bwla'), user('bwlb'), user('bwlx')
ka, cb = mk(ta, ia, 900000001), mk(tb, ib, 900000003)   # Corwin (no darkvision) for Kestra's player; Kestra for the other
s, m = req('POST', '/api/tables', {'name': 'Walls test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ka), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
walls = lambda body, tok=td: req('POST', '/api/board/walls', dict({'table': T, 'map': MID}, **body), tok)
door = lambda did, st, tok: req('POST', '/api/board/door', {'table': T, 'map': MID, 'id': did, 's': st}, tok)
tlight = lambda tid, l, tok: req('POST', '/api/board/tlight', {'table': T, 'id': tid, 'l': l}, tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td, jpeg(W, H))
mapsOf = lambda tok=td: req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=tok)[1].get('items', [])
MID = (mapsOf() or [{}])[0].get('id', '')
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=tb: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
wallsOf = lambda tok=ta: ((mapsOf(tok) or [{}])[0].get('walls') or [])
check('set-up: a board with a 3000 × 1500 map, two seated players, someone not at the table, a tablet', BID and MID and G)

# A wall down x = 500 with a door in it (y 400–600) and a window high up; the far room is east of it
WALL = [{'i': 'w001', 'a': [500, 0, 500, 400], 'k': 'w'}, {'i': 'd001', 'a': [500, 400, 500, 600], 'k': 'd'},
        {'i': 'w002', 'a': [500, 600, 500, 1300], 'k': 'w'}, {'i': 'n001', 'a': [500, 1300, 500, 1500], 'k': 'n'}]

# ── Who draws ─────────────────────────────────────────────────────────────────────────────────────────
s, r = walls({'walls': {'add': WALL}}, ta); check('a player can\'t draw walls (404)', s == 404, [s, r])
s, r = walls({'walls': {'add': WALL}}, tx); check('someone not at the table can\'t (404)', s == 404, [s, r])
s, r = walls({'walls': {'add': WALL}}, G); check('the tablet can\'t (401/403/404)', s in (401, 403, 404), [s, r])
s, r = req('PATCH', '/api/collections/board_maps/records/' + MID, {'walls': WALL}, ta); check('…nor a player through the records API', s in (403, 404), [s, r])
s, r = req('PATCH', '/api/collections/board_maps/records/' + MID, {'walls': WALL}, td); check('…nor the DM (routes only)', s in (403, 404), [s, r])
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'tlights': {ka['id']: {'b': 60, 'd': 60}}}, ta); check('…nor token lights through the records API', s in (403, 404), [s, r])
check('nothing stored by any of those', wallsOf(td) == [])
for why, body in [('a wall with one point', {'walls': {'add': [{'i': 'w009', 'a': [5, 5, 5, 5]}]}}), ('a bad kind', {'walls': {'add': [{'i': 'w009', 'a': [0, 0, 9, 9], 'k': 'z'}]}}),
                  ('an id with markup', {'walls': {'add': [{'i': '<b>x', 'a': [0, 0, 9, 9]}]}}), ('removing a wall that isn\'t there', {'walls': {'rm': ['zzzz']}}),
                  ('401 walls', {'walls': {'add': [{'i': 'x%03d' % j, 'a': [j, 0, j, 9]} for j in range(401)]}}),
                  ('41 lights', {'lights': {'add': [{'i': 'l%03d' % j, 'x': j, 'y': 5, 'b': 3} for j in range(41)]}}), ('a 100 m light', {'lights': {'add': [{'i': 'l001', 'x': 1, 'y': 1, 'b': 100}]}}),
                  ('nothing to change', {'walls': {}})]:
    s, r = walls(body); check('refused: %s, nothing stored' % why, s == 400 and wallsOf(td) == [], [s, str(r)[:160]])
s, r = req('POST', '/api/board/walls', {'table': T, 'map': 'zzzzzzzzzzzzzzz', 'walls': {'add': WALL}}, td); check('refused: another board\'s map', s == 400, [s, r])
s, r = walls({'walls': {'add': [{'i': 'x%03d' % j, 'a': [j, 0, j, 9]} for j in range(400)]}})
check('400 walls fit…', s == 200 and len(wallsOf(td)) == 400, [s, str(r)[:200]])
s, r = walls({'walls': {'add': [{'i': 'y001', 'a': [1, 1, 9, 9]}]}}); check('…the 401st says the map is full', s == 400 and '400' in json.dumps(r), r)
walls({'walls': {'rm': ['x%03d' % j for j in range(400)]}})
wv0 = board().get('wv', 0)
s, r = walls({'walls': {'add': WALL}})
check('the DM draws the wall, the door and the window', s == 200 and [w['i'] for w in r['walls']] == ['w001', 'd001', 'w002', 'n001'] and r['walls'][1]['s'] == 'c', [s, r.get('walls') if isinstance(r, dict) else r])
check('…every board hears of it (wv raised)', board().get('wv', 0) > wv0, board().get('wv'))
check('…both players and the tablet read the walls', [w['i'] for w in wallsOf(ta)] == ['w001', 'd001', 'w002', 'n001'] and len(wallsOf(tb)) == 4 and len(wallsOf(G)) == 4)
check('…someone not at the table reads nothing', mapsOf(tx) == [], mapsOf(tx))
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('a player can\'t undo the DM\'s wall edit', s == 400 and len(wallsOf(td)) == 4, [s, r])
s, r = req('POST', '/api/board/undo', {'table': T}, td); check('the DM can: the wall is gone', s == 200 and wallsOf(td) == [], [s, r])
s, r = req('POST', '/api/board/redo', {'table': T}, td); check('…and back with Redo', s == 200 and len(wallsOf(td)) == 4, [s, r])
s, r = walls({'lights': {'add': [{'i': 'l001', 'x': 2500, 'y': 500, 'b': 3, 'd': 4.5}]}})
check('the DM puts a lantern in the far room (3 m bright, 4.5 m dim)', s == 200 and r['lights'] == [{'i': 'l001', 'x': 2500, 'y': 500, 'b': 3, 'd': 4.5}], [s, r])

# ── Fog, a goblin behind the door, Reveal around heroes ───────────────────────────────────────────────
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'init': {}, 'copies': [{'id': 'wlgob', 't': 'gob1', 'name': 'Behind', 'max': 7, 'hp': 7}]}
req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
# Corwin at square 3,4 (middle 350, 450), 1.5 squares from the door; the goblin at 6,4 (650, 450), behind it, 4.5 m from him
s, r = lay({'place': [{'k': 'c', 'id': ka['id'], 'x': 3, 'y': 4, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 2, 'y': 12, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'wlgob', 'x': 6, 'y': 4, 'sz': 1, 'sp': 6}]})
s, r = tlight('wlgob', {'b': 6, 'd': 12}, td); check('the DM gives the goblin a torch', s == 200 and 'wlgob' in (board().get('tlights') or {}), [s, r])
req('POST', '/api/board/fog', {'table': T, 'fog': {MID: '*'}}, td)
check('…the goblin under fog: players no longer read its torch on the board (review of batch 2026-11-29-z)', 'wlgob' not in (board().get('tlights') or {}), board().get('tlights'))
s, r = req('POST', '/api/board/fog', {'table': T, 'reveal': {MID: {'m': 9, 'dv': False}}}, td)
b = board()
foes = lambda: {t['id'] for t in board()['tokens'] if t['k'] == 'f'}
check('Reveal on (9 m): the fog clears around Corwin on his side of the door', s == 200 and not fogged_px(b['fog'], 350, 450) and not fogged_px(b['fog'], 450, 450), b.get('fog'))
check('…but not behind the closed door, 4.5 m away: the goblin stays hidden', fogged_px(b['fog'], 650, 450) and foes() == set(), [b.get('fog'), b['tokens']])

# ── Doors ─────────────────────────────────────────────────────────────────────────────────────────────
s, r = door('d001', 'o', tx); check('someone not at the table can\'t open the door (404)', s == 404, [s, r])
s, r = door('w001', 'o', ta); check('a wall isn\'t a door', s == 400, [s, r])
s, r = door('d001', 'l', ta); check('a player can\'t lock a door', s == 400 and wallsOf(td)[1]['s'] == 'c', [s, r])
live = Live(tb, 'boards/' + BID)
t0 = time.time(); s, r = door('d001', 'o', ta)
at, ev = live.first(lambda ev: 'wlgob' in json.dumps(ev), since=t0)
check('Corwin\'s player opens the door: the goblin behind it is back on the other player\'s board within 1 s', s == 200 and at is not None and at - t0 < 1.0, [s, str(r)[:200], at and at - t0])
check('…in that same save, the fog behind the door cleared', ev is not None and not fogged_px(ev['record']['fog'], 650, 450), ev and ev['record'].get('fog'))
check('…and the door reads open for everyone', wallsOf(tb)[1]['s'] == 'o' and wallsOf(G)[1]['s'] == 'o')
check('…and the goblin\'s torch is back with it', (board().get('tlights') or {}).get('wlgob') == {'b': 6, 'd': 12}, board().get('tlights'))
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('he undoes his tap: the door is closed again (explored fog stays clear)', s == 200 and wallsOf(td)[1]['s'] == 'c' and not fogged_px(board()['fog'], 650, 450), [s, r])
s, r = req('POST', '/api/board/redo', {'table': T}, ta); check('…and redoes it: open', s == 200 and wallsOf(td)[1]['s'] == 'o', [s, r])
lay({'locked': True})
s, r = door('d001', 'c', G); check('the map locked: the tablet still closes the door (Menno, 28 Nov)', s == 200 and wallsOf(td)[1]['s'] == 'c', [s, r])
s, r = door('d001', 'o', tb); check('…and a player still opens it', s == 200 and wallsOf(td)[1]['s'] == 'o', [s, r])
lay({'locked': False})
s, r = door('d001', 'l', td); check('the DM locks the door', s == 200 and wallsOf(td)[1]['s'] == 'l', [s, r])
s, r = door('d001', 'o', ta); check('a player taps it: "Locked"', s == 400 and 'Locked' in json.dumps(r) and wallsOf(td)[1]['s'] == 'l', [s, r])
s, r = door('d001', 'c', G); check('…the tablet too', s == 400 and wallsOf(td)[1]['s'] == 'l', [s, r])
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('a player can\'t undo the DM locking it', s == 400 and wallsOf(td)[1]['s'] == 'l', [s, r])
s, r = door('d001', 'o', td); check('the DM opens a locked door', s == 200 and wallsOf(td)[1]['s'] == 'o', [s, r])

# ── Hidden maps ───────────────────────────────────────────────────────────────────────────────────────
lay({'maps': [{'id': MID, 'hidden': True}]})
check('the DM hides the map: players and the tablet no longer read its walls', mapsOf(ta) == [] and mapsOf(G) == [], mapsOf(ta))
s, r = door('d001', 'c', ta); check('…and a player can\'t tap its door', s == 400, [s, r])
lay({'maps': [{'id': MID, 'hidden': False}]})

# ── Token lights ─────────────────────────────────────────────────────────────────────────────────────
s, r = tlight(ka['id'], {'b': 6, 'd': 12}, ta); check('a player lights their own character\'s torch', s == 200 and (r['board'].get('tlights') or {}).get(ka['id']) == {'b': 6, 'd': 12}, [s, r if s != 200 else r['board'].get('tlights')])
s, r = tlight(cb['id'], {'b': 6, 'd': 12}, ta); check('…not another player\'s character', s == 400 and cb['id'] not in (board().get('tlights') or {}), [s, r])
s, r = tlight('wlgob', {'b': 6, 'd': 12}, ta); check('…nor the goblin', s == 400, [s, r])
s, r = tlight(ka['id'], None, G); check('the tablet can\'t change a light', s in (401, 403, 404), [s, r])
s, r = tlight(ka['id'], {'b': 6, 'd': 100}, ta); check('a 100 m light is refused', s == 400, [s, r])
s, r = tlight(cb['id'], {'b': 6, 'd': 12}, td); check('the DM lights any token', s == 200 and cb['id'] in (board().get('tlights') or {}), [s, r])
s, r = tlight(cb['id'], None, td); check('…and puts it out', s == 200 and cb['id'] not in (board().get('tlights') or {}), [s, r])

# ── Scenes ───────────────────────────────────────────────────────────────────────────────────────────
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'save', 'name': 'Door room'}, td); SC = (r.get('item') or {}).get('id', '') if isinstance(r, dict) else ''
check('the DM saves the board as a scene', s == 200 and SC, [s, r])
walls({'walls': {'rm': ['w001', 'd001', 'w002', 'n001']}, 'lights': {'rm': ['l001']}}); tlight(ka['id'], None, td)
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'load', 'id': SC}, td)
MID = (mapsOf() or [{}])[0].get('id', '')
mm = (mapsOf() or [{}])[0]
check('…loads it again: the walls, the open door and the lantern are back', s == 200 and [w['i'] for w in mm.get('walls') or []] == ['w001', 'd001', 'w002', 'n001'] and mm['walls'][1]['s'] == 'o' and len(mm.get('lights') or []) == 1, [s, mm.get('walls'), mm.get('lights')])
check('…and the torch Corwin carried', (board().get('tlights') or {}).get(ka['id']) == {'b': 6, 'd': 12}, board().get('tlights'))

print('\nall walls checks passed' if ok else '\nSOME WALLS CHECKS FAILED')
sys.exit(0 if ok else 1)
