# Server test of walls, doors and light (#481; server/pb_hooks/board_walls.js, board_hooks.js walls/door/tlight and
# revealStep, board.pb.js POST /api/board/walls, /door, /tlight, pb_migrations/1765070481_board_walls.js; spec W1-4 in
# the project doc claude/board-best-spec.md).
# Why: walls decide what fog a hero's move lifts, so which enemies players may know of; and doors are the first thing on
# the board every seated player (and the table's screen) changes on a map. Each check fails without its rule:
#   • only the DM (and co-DM) draws walls and lights: players, someone not at the table, the tablet and the records API
#     are refused; the caps (400 walls, 40 lights) and bad shapes are refused with nothing stored
#   • #770 (Menno's rule of 28 Nov, enforced by the server): only the DM-like read walls and lights (POST
#     /api/board/walls {table}); the records API, a filter on them and live updates carry them to nobody; players and the
#     tablet read only boards.doors, the doors outside fog on shown maps; a spectator reads no doors (records, live,
#     open); a door under fog can't be tapped or probed, nor its tap undone by a player; a wall edit's history entry
#     keeps no segments
#   • a seated player and the tablet open and close a door, on a locked map too (Menno, 28 Nov); a locked door only by
#     the DM ("Locked"); nobody but the DM locks one; someone not at the table can't touch one
#   • a token's light: the DM any, a player their own character only, the tablet never
#   • Reveal around heroes stops at a closed door: the goblin in the far room stays hidden; the door opened, the fog
#     behind it clears and the goblin is back for every player in that same save
#   • Undo: a player undoes their door tap; a player can't undo the DM's wall edit; the DM can
#   • a scene keeps the walls, doors and lights, and the heroes' torches
# Run: python3 tools/test/web/boardwallstest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys, json, subprocess, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import B, req, _su, user, check, jpeg, all_ok   # the shared test helpers (#534)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))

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
s, L2 = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); SP = screen_join(req, _su, {'code': L2.get('code')})[1].get('token')
board = lambda tok=tb: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
# the walls as the DM reads them (#770: hidden fields; the DM-like through the walls route)
wallsOf = lambda tok=td: ((req('POST', '/api/board/walls', {'table': T}, tok)[1].get('maps') or {}).get(MID) or {}).get('walls') or []
doorsOf = lambda tok=tb: (board(tok).get('doors') or {}).get(MID) or []   # the door marks a player or the tablet reads
raw = lambda tok: [k for m in mapsOf(tok) for k in ('walls', 'lights') if k in m]   # walls or lights in a records API answer
check('set-up: a board with a 3000 × 1500 map, two seated players, someone not at the table, a tablet, a spectator', BID and MID and G and SP)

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
check('…no player, tablet or spectator reads walls or lights through the records API (#770)', raw(ta) == [] and raw(tb) == [] and raw(G) == [] and raw(SP) == [] and len(mapsOf(ta)) == 1, [raw(ta), raw(G), raw(SP)])
s1, r1 = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('walls ~ "d001"'), tok=ta)
check('…nor learns of them through a filter (refused or nothing)', s1 == 400 or (r1.get('items') or []) == [], [s1, str(r1)[:160]])
check('…the view of one map neither', all(k not in req('GET', '/api/collections/board_maps/records/' + MID, tok=t)[1] for t in (ta, G, SP) for k in ('walls', 'lights')))
check('…players and the tablet read the door, no wall or window; a spectator nothing', [d['i'] for d in doorsOf(ta)] == ['d001'] and [d['i'] for d in doorsOf(G)] == ['d001'] and 'doors' not in board(SP), [doorsOf(ta), board(SP).get('doors')])
s1, o1 = req('POST', '/api/board/open', {'table': T}, SP); check('…nor in the spectator\'s open', s1 == 200 and 'doors' not in (o1.get('board') or {}), [s1, str(o1)[:200]])
sp = lambda qs: req('GET', '/api/collections/boards/records?' + qs, tok=SP)
s1, r1 = sp('filter=' + urllib.request.quote('doors ~ "d001"')); s2, r2 = sp('sort=doors')
check('…nor can a spectator search or sort the boards by their doors (one question at a time would tell)', s1 == 403 and s2 == 403 and sp('')[0] == 200, [s1, s2, str(r1)[:120]])
h = board(ta).get('hist') or {}; check('…and the history players read keeps no wall lines', (h.get('lu') or {}).get('id') == 'w*' and 'wa' not in (h.get('lu') or {}) and 'wr' not in (h.get('lu') or {}), h.get('lu'))
for who, t in [('a player', ta), ('the tablet', G), ('a spectator', SP), ('someone not at the table', tx)]:
    s1, r1 = req('POST', '/api/board/walls', {'table': T}, t); check('%s can\'t read the walls through the DM\'s route' % who, s1 in (403, 404) and 'maps' not in r1, [s1, str(r1)[:120]])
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
req('POST', '/api/board/fog', {'table': T, 'fog': {MID: '*'}}, td)
s, r = req('POST', '/api/board/fog', {'table': T, 'reveal': {MID: {'m': 9, 'dv': False}}}, td)
b = board()
foes = lambda: {t['id'] for t in board()['tokens'] if t['k'] == 'f'}
check('Reveal on (9 m): the fog clears around Corwin on his side of the door', s == 200 and not fogged_px(b['fog'], 350, 450) and not fogged_px(b['fog'], 450, 450), b.get('fog'))
check('…but not behind the closed door, 4.5 m away: the goblin stays hidden', fogged_px(b['fog'], 650, 450) and foes() == set(), [b.get('fog'), b['tokens']])

# ── Doors under fog (#770) ────────────────────────────────────────────────────────────────────────────
walls({'walls': {'add': [{'i': 'd002', 'a': [2000, 400, 2000, 600], 'k': 'd', 's': 'l'}]}})   # a locked door deep in the fogged room
liveSp = Live(SP, 'boards/' + BID); liveA = Live(ta, 'boards/' + BID)
# a spectator's live search by the doors (round 2 of #770's review): plainly, and hidden behind a JSON escape
opt = lambda f: 'boards/' + BID + '?options=' + urllib.request.quote(f)
liveQ = Live(SP, opt('{"query":{"filter":"doors ~ \\"d001\\""}}')); liveQ2 = Live(SP, opt('{"query":{"filter":"do\\u006frs ~ \\"d001\\""}}')); liveQ3 = Live(SP, opt('{"query":{"filter":"doors ~ \\"d001\\""}}') + '#x')
t0 = time.time()
walls({'lights': {'set': [{'i': 'l001', 'x': 2500, 'y': 500, 'b': 3, 'd': 4.5}]}})   # a save every board hears
check('the door under fog: players and the tablet don\'t read it', 'd002' not in [d['i'] for d in doorsOf(ta)] and 'd002' not in [d['i'] for d in doorsOf(G)] and 'd001' in [d['i'] for d in doorsOf(ta)], [doorsOf(ta), doorsOf(G)])
at, ev = liveA.first(lambda ev: True, since=t0); check('…nor through a live update', ev is not None and 'd002' not in json.dumps(ev['record'].get('doors')) and 'walls' not in json.dumps(ev), ev and ev['record'].get('doors'))
at, ev = liveSp.first(lambda ev: True, since=t0); check('…and a spectator\'s live update has no doors at all', ev is not None and 'doors' not in ev['record'], ev and list(ev['record'].keys()))
check('…nor does a spectator\'s live search by the doors get anything, escaped, with a #tail or not (an allow-list since review round 3)', liveQ.first(lambda ev: True, secs=1, since=t0)[1] is None and liveQ2.first(lambda ev: True, secs=0.2, since=t0)[1] is None and liveQ3.first(lambda ev: True, secs=0.2, since=t0)[1] is None)
for who, t in [('a player', ta), ('the tablet', G)]:
    s1, r1 = door('d002', 'o', t); s2, r2 = door('d002', 'l', t)
    check('%s can\'t tap the fogged door, nor tell it is there or locked' % who, s1 == 400 and s2 == 400 and 'Locked' not in json.dumps([r1, r2]) and r1 == r2 and wallsOf(td)[-1]['s'] == 'l', [s1, r1, s2, r2])
s1, r1 = door('zzzz', 'o', ta); check('…the same answer as a door that doesn\'t exist', s1 == 400 and r1 == door('d002', 'o', ta)[1], r1)
walls({'walls': {'rm': ['d002']}})

# ── Doors ─────────────────────────────────────────────────────────────────────────────────────────────
s, r = door('d001', 'o', tx); check('someone not at the table can\'t open the door (404)', s == 404, [s, r])
s, r = door('w001', 'o', ta); check('a wall isn\'t a door', s == 400, [s, r])
s, r = door('d001', 'l', ta); check('a player can\'t lock a door', s == 400 and wallsOf(td)[1]['s'] == 'c', [s, r])
live = Live(tb, 'boards/' + BID)
t0 = time.time(); s, r = door('d001', 'o', ta)
at, ev = live.first(lambda ev: 'wlgob' in json.dumps(ev), since=t0)
check('Corwin\'s player opens the door: the goblin behind it is back on the other player\'s board within 1 s', s == 200 and at is not None and at - t0 < 1.0, [s, str(r)[:200], at and at - t0])
check('…in that same save, the fog behind the door cleared', ev is not None and not fogged_px(ev['record']['fog'], 650, 450), ev and ev['record'].get('fog'))
check('…and the door reads open for everyone', doorsOf(tb)[0]['s'] == 'o' and doorsOf(G)[0]['s'] == 'o' and wallsOf(td)[1]['s'] == 'o', [doorsOf(tb), doorsOf(G)])
check('…a player\'s door answer carries no walls (#770)', 'walls' not in r, list(r.keys()) if isinstance(r, dict) else r)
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
check('the DM hides the map: players and the tablet no longer read it, nor its doors (#770)', mapsOf(ta) == [] and mapsOf(G) == [] and doorsOf(ta) == [] and doorsOf(G) == [], [mapsOf(ta), board(ta).get('doors')])
s, r = door('d001', 'c', ta); check('…and a player can\'t tap its door', s == 400, [s, r])
lay({'maps': [{'id': MID, 'hidden': False}]})
check('…shown again: its door is back for them', [d['i'] for d in doorsOf(ta)] == ['d001'], board(ta).get('doors'))
lay({'maps': [{'id': MID, 'x': 3000}]}); d = doorsOf(ta)
check('the DM moves the map: its door goes with it (in the map\'s own pixels)', [x['i'] for x in d] == ['d001'] and d[0]['a'] == [500, 400, 500, 600], d)
lay({'maps': [{'id': MID, 'x': 0}]})
# a player's Undo of a door tap whose door is now under fog: refused, and the entry stays for the DM (#770)
door('d001', 'c', ta); req('POST', '/api/board/fog', {'table': T, 'fog': {MID: '*'}}, td)
s1, r1 = req('POST', '/api/board/undo', {'table': T}, ta); h = board(td).get('hist') or {}
check('a player can\'t undo a tap of a door now under fog, and the step stays for the DM', s1 == 400 and doorsOf(ta) == [] and (h.get('lu') or {}).get('d') == 'd001', [s1, r1, h.get('lu')])
s1, r1 = req('POST', '/api/board/undo', {'table': T}, td); check('…the DM can', s1 == 200 and wallsOf(td)[1]['s'] == 'o', [s1, r1])
req('POST', '/api/board/fog', {'table': T, 'fog': {MID: ''}}, td)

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
v0 = board(td).get('v', 0)
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'load', 'id': SC}, td)
check('…a scene load is one or two board saves, the doors with them (#770)', board(td).get('v', 0) - v0 <= 2, [v0, board(td).get('v')])
MID = (mapsOf() or [{}])[0].get('id', '')
mm = (req('POST', '/api/board/walls', {'table': T}, td)[1].get('maps') or {}).get(MID) or {}
check('…loads it again: the walls, the open door and the lantern are back', s == 200 and [w['i'] for w in mm.get('walls') or []] == ['w001', 'd001', 'w002', 'n001'] and mm['walls'][1]['s'] == 'o' and len(mm.get('lights') or []) == 1, [s, mm.get('walls'), mm.get('lights')])
check('…and players read the open door again, on the new map', [(x['i'], x['s']) for x in doorsOf(ta)] == [('d001', 'o')], board(ta).get('doors'))
check('…and the torch Corwin carried', (board().get('tlights') or {}).get(ka['id']) == {'b': 6, 'd': 12}, board().get('tlights'))

# ── The doors players see follow every map change (#770) ──────────────────────────────────────────────
upmap(T, td, jpeg(W, H)); M2 = [m['id'] for m in mapsOf() if m['id'] != MID][0]
req('POST', '/api/board/fog', {'table': T, 'fog': {M2: '*'}}, td)
check('a new map with fog lands on top: the door under it leaves the players\' list', doorsOf(ta) == [] and doorsOf(G) == [], board(ta).get('doors'))
s1, _ = lay({'maps': [{'id': M2, 'x': 4000}]}, G); check('…the tablet can\'t move maps while there is fog (as before)', s1 == 400 and doorsOf(ta) == [], [s1, board(ta).get('doors')])
s1, _ = lay({'maps': [{'id': M2, 'x': 4000}]}); check('…the DM moves that map away: the door is back', s1 == 200 and [d['i'] for d in doorsOf(ta)] == ['d001'], [s1, board(ta).get('doors')])
s1, _ = lay({'maps': [{'id': M2, 'x': 0}]}); check('…and back over it: gone again', s1 == 200 and doorsOf(ta) == [], [s1, board(ta).get('doors')])
s1, _ = req('DELETE', '/api/board/map/' + M2, tok=td); check('the DM removes that map: the door is back', s1 in (200, 204) and [d['i'] for d in doorsOf(ta)] == ['d001'], [s1, board(ta).get('doors')])
# a Universal VTT map file (#482): its door reaches the players' list
vb = open(os.path.join(ROOT, 'server', 'testdata', 'vtt', 'room.dd2vtt'), 'rb').read(); k = uuid.uuid4().hex
body = ('--%s\r\nContent-Disposition: form-data; name="vtt"\r\n\r\n' % k).encode() + vb + ('\r\n--%s\r\nContent-Disposition: form-data; name="file"; filename="v.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(500, 400) + ('\r\n--%s--\r\n' % k).encode()
s1, vr = req('POST', '/api/board/map/' + T, tok=td, raw=body, ctype='multipart/form-data; boundary=' + k)
VM = (vr or {}).get('id', '') if isinstance(vr, dict) else ''
check('a VTT map file comes in: players read its door, not its walls or lights', s1 == 200 and len((board(ta).get('doors') or {}).get(VM, [])) == 1 and raw(ta) == [], [s1, str(vr)[:160], board(ta).get('doors')])
req('DELETE', '/api/board/map/' + VM, tok=td)
# a board from before #770 (no doors yet): its first open fills them, and keeps what was on it
tk = [t for t in board(td)['tokens'] if t['k'] == 'c']
req('PATCH', '/api/collections/boards/records/' + BID, {'doors': None}, _su())
s1, o1 = req('POST', '/api/board/open', {'table': T}, ta)
check('a board with no doors yet: the first open fills them, the tokens as they were', s1 == 200 and [d['i'] for d in (o1['board'].get('doors') or {}).get(MID, [])] == ['d001'] and [t for t in board(td)['tokens'] if t['k'] == 'c'] == tk, [s1, (o1.get('board') or {}).get('doors')])
# the cap on a real server: 400 doors on the map, a move still saves, at most 600 doors on the board
big = [{'i': 'b%03d' % j, 'a': [j * 7, 1450, j * 7 + 5, 1450], 'k': 'd'} for j in range(400)]
req('PATCH', '/api/collections/board_maps/records/' + MID, {'walls': big}, _su())
s1, _ = lay({'place': [{'k': 'c', 'id': ka['id'], 'x': 4, 'y': 4, 'sz': 1, 'sp': 6}]})
nd = sum(len(l) for l in (board(ta).get('doors') or {}).values())
check('400 doors on a map (a staff edit): a move still saves, the players read them all, under 40,000 bytes', s1 == 200 and nd == 400 and len(json.dumps(board(ta).get('doors'))) < 40000, [s1, nd])

print('\nall walls checks passed' if all_ok() else '\nSOME WALLS CHECKS FAILED')
sys.exit(0 if all_ok() else 1)
