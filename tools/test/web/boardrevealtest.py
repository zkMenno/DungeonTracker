# Server test of "Reveal around heroes" (#358; server/pb_hooks/board_fog.js reveal, board_hooks.js revealStep, board.pb.js
# POST /api/board/fog's reveal, pb_migrations/1765010000_board_reveal.js; map mode gap 1 "Later").
# Why: the fog decides which enemies players may know of, and now a player's own move can lift it. So only the DM may
# switch it on, only a seated hero's move lifts it (never an enemy's), it lifts no further than the radius or that
# hero's darkvision, the enemies it gives back reach every board in the move's own save, and the DM can still paint
# fog back. Each check fails without its rule:
#   • only the DM switches it (players and the tablet get 404 / 401; the records API refuses), with a sane radius on
#     the board's own maps; players read the setting (it holds nothing of any sheet: darkvision stays on the server)
#   • switched on: the fog lifts around every hero at once, at the radius (darkvision off: an enemy 12 m away stays hidden)
#   • a hero with darkvision 18 m moves: the enemy 12 m away is back for players in that same save, live within 1 s
#   • explored stays clear after the hero moves on; the path between two squares clears too
#   • a hero without darkvision lifts only the radius; an enemy's move lifts nothing
#   • the DM paints fog back: it stays (a hero standing still lifts nothing); switched off, moves lift nothing
#   • a removed map's setting goes
# Run: python3 tools/test/web/boardrevealtest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys, io, json, subprocess, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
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

# a 3000 × 1500 map: 24 px cells (125 × 63), a square is 100 px at scale 1, 30 × 15 squares
def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
W, H, C = 3000, 1500, 24
CW, CH = (W + C - 1) // C, (H + C - 1) // C
def decode(s):   # the encoded cells → a list of 0/1 (None: no fog = all clear)
    if not s: return [0] * (CW * CH)
    out, on = [], 0
    for part in s.split('.'): out += [on] * int(part, 36); on = 1 - on
    return out
def fogged_at(fog, sx, sy):   # whether the cell under the middle of square (sx, sy) is fogged
    bits = decode((fog or {}).get(MID)); return bits[int((sy + .5) * 100 // C) * CW + int((sx + .5) * 100 // C)] == 1

req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())   # fresh per-IP counters (as boardfogtest)
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': data_of(ddb), 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib) = user('brvd'), user('brva'), user('brvb')
ka, cb = mk(ta, ia, 900000003), mk(tb, ib, 900000001)   # Kestra (darkvision 18 m), Corwin (none)
s, m = req('POST', '/api/tables', {'name': 'Reveal test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ka), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
fogs = lambda body, tok=td: req('POST', '/api/board/fog', {'table': T, 'fog': body}, tok)
rev = lambda body, tok=td: req('POST', '/api/board/fog', {'table': T, 'reveal': body}, tok)
move = lambda tok, tid, x, y: req('POST', '/api/board/move', {'table': T, 'id': tid, 'x': x, 'y': y}, tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td, jpeg(W, H))
MAPS = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items']
MID = MAPS[0]['id'] if MAPS else ''
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=tb: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
check('set-up: a board with a 3000 × 1500 map, Kestra and Corwin seated, a tablet', BID and MID and G and MAPS[0]['w'] == W, [BID, MAPS])

gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'init': {},
         'copies': [{'id': 'rvnear', 't': 'gob1', 'name': 'Nearby', 'max': 7, 'hp': 7}, {'id': 'rvfar', 't': 'gob1', 'name': 'Faraway', 'max': 7, 'hp': 7}]}
check('the DM saves the fight', req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)[0] == 200)
# Kestra at 1,1; the nearby goblin 8 squares (12 m) east of her at 9,1; Corwin at 28,13; the faraway goblin 8 squares
# west of him at 20,13 (22 squares from Kestra)
s, r = lay({'place': [{'k': 'c', 'id': ka['id'], 'x': 1, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 28, 'y': 13, 'sz': 1, 'sp': 6},
                      {'k': 'f', 'id': 'rvnear', 'x': 9, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'rvfar', 'x': 20, 'y': 13, 'sz': 1, 'sp': 6}]})
check('…places the two heroes and two goblins', s == 200 and len(r['board']['tokens']) == 4, r)
s, r = fogs({MID: '*'})
foes = lambda: {t['id'] for t in board()['tokens'] if t['k'] == 'f'}
check('the DM fogs the whole map: both goblins leave the players\' boards', s == 200 and foes() == set(), board()['tokens'])
F0 = board()['fog'][MID]
move(ta, ka['id'], 2, 1)
check('before the switch is on, a hero\'s move lifts nothing', board()['fog'].get(MID) == F0)

# ── Who may switch it, and to what ────────────────────────────────────────────────────────────────
s, r = rev({MID: {'m': 9, 'dv': True}}, ta); check('a player can\'t switch it on (404)', s == 404, r)
s, r = rev({MID: {'m': 9, 'dv': True}}, G); check('the board tablet can\'t either', s in (401, 403, 404), r)
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'reveal': {MID: {'m': 60, 'dv': True}}}, ta); check('…nor through the records API', s in (403, 404), r)
for why, body in [('a radius of 0 m', {MID: {'m': 0}}), ('100 m', {MID: {'m': 100}}), ('dv not a yes or no', {MID: {'m': 9, 'dv': 'yes'}}),
                  ('another board\'s map', {'zzzzzzzzzzzzzzz': {'m': 9}}), ('not a setting', {MID: 'on'}), ('nothing to change', {})]:
    s, r = rev(body); check('refused: %s, nothing stored' % why, s == 400 and not (board().get('reveal') or {}), [s, r])
s, r = req('POST', '/api/board/fog', {'table': T}, td); check('refused: a call with neither fog nor reveal', s == 400, r)

# ── Switched on: the fog lifts around every hero at once ─────────────────────────────────────────────
s, r = rev({MID: {'m': 9, 'dv': False}})
b = board()
check('the DM switches it on (9 m, darkvision off): every player reads the setting', s == 200 and b.get('reveal') == {MID: {'m': 9, 'dv': False}}, [s, b.get('reveal')])
check('…the tablet too', (board(G).get('reveal') or {}).get(MID) == {'m': 9, 'dv': False}, board(G).get('reveal'))
check('…the fog lifts around both heroes at once (Kestra at 2,1 and Corwin at 28,13)', not fogged_at(b['fog'], 2, 1) and not fogged_at(b['fog'], 28, 13) and not fogged_at(b['fog'], 7, 1), b['fog'])
check('…no further than 9 m from the token\'s edge (6.5 squares from its middle)', fogged_at(b['fog'], 9, 1) and fogged_at(b['fog'], 2, 9) and fogged_at(b['fog'], 21, 13), b['fog'])
check('…so both goblins, 12 m away, stay hidden', foes() == set(), board()['tokens'])
check('the board holds nothing of either sheet: no darkvision on it', 'arkvision' not in json.dumps(b) and all('dv' not in p for p in b.get('party') or []), b.get('party'))

# ── Darkvision: Kestra moves and sees 18 m ───────────────────────────────────────────────────────────
s, r = rev({MID: {'m': 9, 'dv': True}})
check('the DM lets darkvision count: no lift yet (the switch was already on)', s == 200 and foes() == set())
live = Live(tb, 'boards/' + BID)
t0 = time.time(); s, r = move(ta, ka['id'], 1, 1)
at, ev = live.first(lambda ev: 'rvnear' in json.dumps(ev), since=t0)
check('Kestra (darkvision 18 m) steps a square: the goblin 12 m east is back on Corwin\'s board within 1 s', s == 200 and at is not None and at - t0 < 1.0, [s, at and at - t0])
check('…in the very save that lifted the fog (one event: fog and goblin together)', ev is not None and not fogged_at(ev['record']['fog'], 9, 1), ev and ev['record'].get('fog'))
check('…the faraway goblin stays hidden', foes() == {'rvnear'}, board()['tokens'])
check('…and the DM\'s fight read has only it under fog', [t['id'] for t in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged']['t']] == ['rvfar'])
s, r = move(ta, ka['id'], 1, 12)
b = board()
check('Kestra walks south to 1,12: the path between clears (1,6), and where she stood stays clear (explored)', s == 200 and not fogged_at(b['fog'], 1, 6) and not fogged_at(b['fog'], 2, 1) and not fogged_at(b['fog'], 9, 1), b['fog'])

# ── Without darkvision, and enemies ──────────────────────────────────────────────────────────────────
s, r = move(tb, cb['id'], 26, 13)
b = board()
check('Corwin (no darkvision) steps 2 squares west: the radius lifts, the goblin 6 squares away from him (9 m) is back', s == 200 and 'rvfar' in {t['id'] for t in b['tokens']}, b['tokens'])
fogs({MID: '*'})
F1 = board()['fog'][MID]
check('the DM paints fog back over everything: both goblins are hidden again', foes() == set(), board()['tokens'])
s, r = move(td, 'rvfar', 22, 13)
check('the DM moves a goblin under the fog: it lifts nothing', s == 200 and board()['fog'][MID] == F1, board()['fog'])
s, r = move(tb, cb['id'], 27, 13)
b = board()
check('Corwin steps again: the fog lifts around him only; Kestra stood still, so the fog painted back over her stays', not fogged_at(b['fog'], 27, 13) and fogged_at(b['fog'], 1, 12), b['fog'])
s, r = req('POST', '/api/board/undo', {'table': T}, tb)
check('Corwin\'s Undo brings him back to 26,13 (explored stays as it was)', s == 200 and not fogged_at(board()['fog'], 27, 13), r)

# ── Off, and a removed map ───────────────────────────────────────────────────────────────────────────
s, r = rev({MID: None})
F2 = board()['fog'][MID]
check('the DM switches it off: the setting goes', s == 200 and not (board().get('reveal') or {}), board().get('reveal'))
s, r = move(ta, ka['id'], 5, 12)
check('…and a hero\'s move lifts nothing', s == 200 and board()['fog'][MID] == F2)
rev({MID: {'m': 6}})
check('switched on with a radius only: darkvision counts by default', (board().get('reveal') or {}).get(MID) == {'m': 6, 'dv': True}, board().get('reveal'))
s, _ = req('DELETE', '/api/board/map/' + MID, tok=td)
check('a removed map takes its setting with it', s in (200, 204) and not (board().get('reveal') or {}), board().get('reveal'))

print('\nall reveal checks passed' if ok else '\nSOME REVEAL CHECKS FAILED')
sys.exit(0 if ok else 1)
