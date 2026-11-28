# Server test of the fog of war (#338; server/pb_hooks/board_fog.js, board_hooks.js syncFoes, board.pb.js POST
# /api/board/fog, pb_migrations/1764700000_board_fog.js; Menno 24 Nov 15:35: an enemy under fog is hidden everywhere
# for players, board and turn strip, like a Hidden enemy, until the fog lifts; the DM sees it dimmed).
# Why: everyone at the table reads the board record and the table record live, so an enemy under fog must never be in
# what a player, a tablet or a realtime event gets, and only the DM may change the fog. Each check fails without its rule:
#   • only the DM paints or clears fog (players and the tablet get 404 / 401), and only a fog of the board's own maps,
#     of the right size, short enough (refused otherwise, nothing stored)
#   • the fog is stored per map on the board, and every seat and the tablet read it (they draw it black)
#   • an enemy whose square the fog covers: no foe entry, token, undo entry, squares moved or aura on any player's
#     board, not on the turn strip, not among the targets, an attack aimed at it refused; the DM's answer and the DM's
#     fight read keep it (fogged); a player's live event of that save already has none of it (one save, no flicker)
#   • the DM moves it inside the fog: players get no board save at all; out of the fog: it's back for everyone
#   • a player moves a shown enemy into the fog: it leaves every board in that same save, its undo entry with it
#   • a player can't move an enemy under fog (it isn't there for them)
#   • the DM erases the fog over one: back within a second, live; the DM's screen's next order gives back its row
#   • a removed map's fog goes, and so does the enemy it hid
# Run: python3 tools/test/web/boardfogtest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import random
import os, sys
import io, json, sys, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its uploads and code tries don't share 127.0.0.1's allowances with the other board tests (#341, #351)

def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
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

class Live:   # a minimal PocketBase realtime client (server-sent events), as foevistest.py's
    def __init__(self, tok, topic):
        self.events = []
        self.r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream', 'X-Forwarded-For': ADDR}), timeout=60)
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

# a 2000 × 1000 map: its cells are 16 px (125 × 63), a square is 100 px at scale 1
def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
W, H, C = 2000, 1000, 16
CW, CH = (W + C - 1) // C, (H + C - 1) // C
def b36(n):
    s = ''
    while True:
        n, r = divmod(n, 36); s = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + s
        if n == 0: return s
def enc(fogged):   # fogged(cx, cy) → the encoded cells, as web/board.js and board_fog.js encode them
    runs, on, k = [], 0, 0
    for cy in range(CH):
        for cx in range(CW):
            b = 1 if fogged(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(r) for r in runs)
LEFT = enc(lambda cx, cy: cx * C < 1000)   # the left half (squares 0–9) fogged

# the suite's earlier board tests use up most of this address's 240 board calls a minute just before this one: saving
# the rate limits unchanged resets PocketBase's per-IP counters (as boardhosttest, jointest and feedbacktest do)
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib) = user('bfgd'), user('bfga'), user('bfgb')
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000001)
s, m = req('POST', '/api/tables', {'name': 'Fog test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
fogs = lambda body, tok=td: req('POST', '/api/board/fog', {'table': T, 'fog': body}, tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
s, mp = upmap(T, td, jpeg(W, H))
MAPS = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items']
MID = MAPS[0]['id'] if MAPS else ''
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
table = lambda tok=ta: req('GET', '/api/collections/tables/records/' + T, tok=tok)[1]
check('set-up: a board with a 2000 × 1000 map at 0,0, two seated players and a tablet', BID and MID and G and MAPS[0]['w'] == W and MAPS[0]['h'] == H, [BID, MAPS])

gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False,
         'copies': [{'id': 'fglurk', 't': 'gob1', 'name': 'Lurker', 'max': 7, 'hp': 3},
                    {'id': 'fgscout', 't': 'gob1', 'name': 'Scout', 'max': 7, 'hp': 7},
                    {'id': 'fgguard', 't': 'gob1', 'name': 'Guard', 'max': 7, 'hp': 7}],
         'init': {'lurker': ['fglurk'], 'scout': ['fgscout'], 'guard': ['fgguard']}}
check('the DM saves the fight', req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)[0] == 200)
# the lurker stands in the left half (square 3,4), the scout and the guard in the right half (13,4 and 15,4)
s, r = lay({'place': [{'k': 'f', 'id': 'fglurk', 'x': 3, 'y': 4, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'fgscout', 'x': 13, 'y': 4, 'sz': 1, 'sp': 6},
                      {'k': 'f', 'id': 'fgguard', 'x': 15, 'y': 4, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': ca['id'], 'x': 2, 'y': 2, 'sz': 1, 'sp': 6}]})
check('…and places the three enemies and a character', s == 200 and len(r['board']['tokens']) == 4, r)
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': {'sp': 'Spirit Guardians', 'by': 'dm', 'sh': 'emanation', 'a': 3, 'x': 3, 'y': 4, 'on': 'fglurk'}}, td)
check('an aura rides on the lurker', s == 200 and any(f.get('on') == 'fglurk' for f in r['board']['fx']), r)
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fglurk', 'x': 4, 'y': 4}, ta); check('a player moves the lurker a square (an undo entry)', s == 200, r)
turns = lambda cur=0: {'since': int(time.time() * 1000) - 60000, 'round': 1, 'cur': cur, 'list': [
    {'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Lurker', 't': 15, 'b': True}, {'n': 'Scout', 't': 12}, {'n': 'Guard', 't': 9}]}
check('the DM screen sends the turn order', req('POST', '/api/tables/turns', {'table': T, 'turns': turns()}, td)[0] == 200)

# ── Who may paint, and what ─────────────────────────────────────────────────────────────────────────
s, r = fogs({MID: '*'}, ta); check('a player can\'t paint fog (404, as for any table they don\'t run)', s == 404, r)
s, r = fogs({MID: '*'}, G); check('the board tablet can\'t either', s in (401, 403, 404), r)
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'fog': {MID: '*'}}, ta); check('…nor through the records API', s in (403, 404), r)
for why, body in [('a fog of the wrong size', {MID: '0.' + b36(CW * CH - 1)}), ('another board\'s map', {'zzzzzzzzzzzzzzz': '*'}),
                  ('the most detailed fog (too long to store)', {MID: enc(lambda cx, cy: (cx + cy) % 2)}), ('not a fog at all', {MID: '<script>'})]:
    s, r = fogs(body); check('refused: %s, nothing stored' % why, s == 400 and not (board().get('fog') or {}), [s, r])

# ── The DM fogs the left half ───────────────────────────────────────────────────────────────────────
live = Live(ta, 'boards/' + BID)
t0 = time.time(); s, r = fogs({MID: LEFT})
check('the DM fogs the left half of the map', s == 200 and r['board']['fog'].get(MID) == LEFT, [s, r])
check('…the DM\'s answer keeps the lurker, under fog, where it stood', [t['id'] for t in (r.get('fogged') or {}).get('t', [])] == ['fglurk'] and r['fogged']['t'][0]['x'] == 4, r.get('fogged'))
check('…and its look for the DM\'s dimmed token', [f['id'] for f in r['fogged'].get('f', [])] == ['fglurk'], r.get('fogged'))
at, ev = live.first(lambda ev: (ev.get('record') or {}).get('fog'), since=t0)
check('a player\'s live board event arrives within 1 s', at is not None and at - t0 < 1.0, [at and at - t0])
check('…and that very event already holds nothing of the lurker (one save)', ev is not None and 'fglurk' not in json.dumps(ev) and 'Lurker' not in json.dumps(ev), ev)
for who, tok in [('a seated player', ta), ('the other player', tb), ('the board tablet', G)]:
    b = board(tok); raw = json.dumps({k: v for k, v in b.items() if k != 'party'})
    check('%s reads the fog (and draws it black)' % who, (b.get('fog') or {}).get(MID) == LEFT, b.get('fog'))
    check('%s\'s board has no foe entry, token, history, squares moved or aura of the lurker' % who, 'fglurk' not in raw and 'Lurker' not in raw and 'Spirit Guardians' not in raw, b)
    check('…but still the scout and guard in the clear, and the character in the fog', {t['id'] for t in b['tokens']} == {'fgscout', 'fgguard', ca['id']}, b['tokens'])
T1 = table()
check('the lurker leaves the players\' turn strip', 'Lurker' not in json.dumps(T1.get('turns')), T1.get('turns'))
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id']), tok=ta)
check('…and the enemies a player may aim at', s == 200 and {x['id'] for x in r['targets']} == {'fgscout', 'fgguard'}, r)
s, r = req('POST', '/api/roll', {'table': T, 'character': ca['id'], 'dice': [{'n': 1, 's': 20}], 'mod': 0, 'kind': 'attack', 'to': 'table', 'target': 'fglurk'}, ta)
check('…an attack aimed at it by its id is refused', s == 400 and 'hit' not in json.dumps(r), r)
s, f = req('GET', '/api/foes/fight?table=' + T, tok=td)
check('the DM\'s fight read says which enemies stand under fog (the DM screen keeps their rolls behind the screen)', [t['id'] for t in f.get('fogged', {}).get('t', [])] == ['fglurk'], f.get('fogged'))
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(cur=1)}, td)
T2 = table()['turns']
check('an order sent with the lurker in it, on its turn: players read "A hidden figure"', T2['list'][T2['cur']] == {'n': 'A hidden figure', 't': None} and 'Lurker' not in json.dumps(T2), T2)
# a second map uploaded (no fog of its own) and laid on top of the fogged half: every board draws all fog over all maps,
# so the lurker stays hidden (independent review, 24 Nov: the topmost map used to decide, and an upload revealed it)
s, _ = upmap(T, td, jpeg(1000, 600))
M2 = next((m['id'] for m in req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items'] if m['id'] != MID), '')
s2, r = lay({'maps': [{'id': M2, 'x': 0, 'y': 0, 'order': 9}]}) if M2 else (0, None)
check('a map uploaded and laid over the fogged half (no fog of its own): the lurker stays hidden', s == 200 and s2 == 200 and 'fglurk' not in json.dumps(board()), [s, s2, board().get('tokens')])
check('…and the DM still has it under fog', [t['id'] for t in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged']['t']] == ['fglurk'])
check('the DM ends the fight\'s turn order (anyone moves any token again)', req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)[0] == 200)

# ── Moves under fog ───────────────────────────────────────────────────────────────────────────────
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fglurk', 'x': 1, 'y': 1}, ta)
check('a player can\'t move the lurker (it isn\'t there for them)', s == 400, r)
v0 = board()['v']; t1 = time.time()
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fglurk', 'x': 6, 'y': 6}, td)
check('the DM moves it inside the fog', s == 200 and next((t for t in r['fogged']['t'] if t['id'] == 'fglurk'), {}).get('x') == 6, r)
# then a move players do see (the guard): once its event is in, any save the hidden move made would have come before it
req('POST', '/api/board/move', {'table': T, 'id': 'fgguard', 'x': 16, 'y': 4}, td)
at, _ = live.first(lambda ev: any(t.get('id') == 'fgguard' and t.get('x') == 16 for t in (ev.get('record') or {}).get('tokens') or []), since=t1)
check('…players get no board save for it (nothing to see, nothing to time): only the guard\'s', at is not None and board()['v'] == v0 + 1 and sum(1 for a, _ in live.events if a >= t1) == 1, [board()['v'], v0, len([1 for a, _ in live.events if a >= t1])])
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fgscout', 'x': 8, 'y': 4}, tb)
b = board(); raw = json.dumps(b)
check('a player moves the scout into the fog: it leaves every board in that save, its undo entry too', s == 200 and 'fgscout' not in raw and 'Scout' not in raw, b)
check('…and the DM\'s fight read has it under fog now', {t['id'] for t in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged']['t']} == {'fglurk', 'fgscout'})
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fgscout', 'x': 12, 'y': 4}, td)
check('the DM walks the scout out of the fog: it\'s back for players', s == 200 and any(t['id'] == 'fgscout' and t['x'] == 12 for t in board()['tokens']), board()['tokens'])
check('…with no undo entry showing where it stood in the fog', all(not (e.get('id') == 'fgscout' and e.get('x', 99) < 10) for e in [(board().get('hist') or {}).get('lu') or {}]), board().get('hist'))

# ── Reveal ────────────────────────────────────────────────────────────────────────────────────────
t2 = time.time(); s, r = fogs({MID: enc(lambda cx, cy: cx * C < 1000 and not (cx * C < 800 and cy * C >= 500))})   # clear around 6,6
at, ev = live.first(lambda ev: 'fglurk' in json.dumps(ev), since=t2)
check('the DM erases the fog over the lurker: back on a player\'s board within 1 s, live', s == 200 and at is not None and at - t2 < 1.0, [s, at and at - t2])
check('…with its name and its square', any(t['id'] == 'fglurk' and t['x'] == 6 for t in board()['tokens']) and any(f['id'] == 'fglurk' and f['n'] == 'Lurker' for f in board()['foes']), board())
check('…and nothing left under fog for the DM', req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged']['t'] == [])
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns()}, td)
check('the DM screen\'s next order gives back its row', 'Lurker' in json.dumps(table()['turns']), table()['turns'])
# rows the fog gives back come back by themselves, no DM screen open (#383: the DM's whole order, foe_fights.turns_dm)
s, _ = fogs({MID: '*'}); T3 = table()['turns']
check('"Fog all" with the order up: the three enemies\' rows leave the players\' strip', s == 200 and not any(n in json.dumps(T3) for n in ('Lurker', 'Scout', 'Guard')), T3)
s, _ = fogs({MID: ''}); T4 = table()['turns']
check('…"Clear all": their rows are back, in the DM\'s order, with no DM screen sending one (#383)', s == 200 and [x['n'] for x in T4['list']] == ['Pip', 'Lurker', 'Scout', 'Guard'] and T4['cur'] == 0, T4)
fr = req('GET', '/api/foes/fight?table=' + T, tok=td)[1]; rr = req('GET', '/api/collections/foe_fights/records', tok=td)[1]
check('…the DM\'s whole order is in no answer, the DM\'s own fight read and the records API included', 'turns_dm' not in json.dumps(fr) and 'turns_dm' not in json.dumps(rr), [list(fr), rr])

# ── All, none, and a removed map ───────────────────────────────────────────────────────────────────
s, r = fogs({MID: '*'})
check('"Fog all": every enemy on the map goes under fog', s == 200 and not any(t['k'] == 'f' for t in board()['tokens']) and len(r['fogged']['t']) == 3, r.get('fogged'))
s, r = fogs({MID: ''})
check('"Clear all": every one is back, and the map has no fog left', s == 200 and sum(t['k'] == 'f' for t in board()['tokens']) == 3 and not (board().get('fog') or {}), board())
# a player's Undo puts the scout back on a square the DM fogged since: their answer names no enemy and no square
# (reviewer of batch i, 24 Nov: `done` carried the scout's id and where it now hides)
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fgscout', 'x': 13, 'y': 4}, tb)
SQ12 = enc(lambda cx, cy: 1200 <= cx * C and cx * C + C <= 1300 and 400 <= cy * C and cy * C + C <= 500)
s2, _ = fogs({MID: SQ12})
s3, r = req('POST', '/api/board/undo', {'table': T}, tb)
check('a player undoes the scout\'s move back into fog: it leaves their board', s == 200 and s2 == 200 and s3 == 200 and 'fgscout' not in json.dumps(r.get('board')), [s, s2, s3, r])
check('…and their answer says only who made the step: no enemy id, no square', 'fgscout' not in json.dumps(r.get('done')) and 'x' not in (r.get('done') or {}), r.get('done'))
fogs({MID: ''})
fogs({MID: '*'})
s, _ = req('DELETE', '/api/board/map/' + MID, tok=td)
b = board()
check('a removed map takes its fog with it, and the enemies it hid come back', s in (200, 204) and not (b.get('fog') or {}) and sum(t['k'] == 'f' for t in b['tokens']) == 3, b)

print('\nall fog of war checks passed' if ok else '\nSOME FOG OF WAR CHECKS FAILED')
sys.exit(0 if ok else 1)
