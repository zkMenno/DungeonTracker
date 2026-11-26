# Server test of enemy visibility (#263; Menno 19 Nov: per enemy copy the DM picks what players see, and changes it any
# moment mid-session). The rule lives in one place, server/pb_hooks/board_utils.js (foesSummary, turnsSeen), and is
# applied by the fight save (foes.pb.js), the turn order route (table.pb.js /api/tables/turns), the board layout route
# (board.pb.js) and the attack targets (table_utils targetOf, targetsOf). The level is copy.vis in the DM's fight.
# Why: everyone at the table reads the board record and the table record live, so whatever the DM hides must never be
# in what a player, a tablet or a realtime event gets. Each check below fails without its own rule:
#   • Hidden: no foe entry, no token, no undo/redo entry, no squares-moved entry on the board; not on the turn strip
#     (removed at the fight save, and again when the DM screen sends an order that still has it); on its own turn the
#     strip reads "A hidden figure" with no number; not in the targets a player may aim at, and an attack aimed at it
#     is refused; the DM can't place it on the map
#   • Name only: the name, never bloodied, down or conditions, on the board or the turn strip
#   • Bloodied/down (the default): as before #263
#   • HP bar: tenths of its HP (rounded, 1 at least while it stands, 0 when down), never HP, max HP or AC
#   • the level is kept by the fight save (an unknown one is dropped), and showing a Hidden copy again brings it back
#   • a player's live board event arrives within a second of the DM's save and holds none of the hidden copy
# Run: python3 tools/test/web/foevistest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys
import json, sys, threading, time, urllib.error, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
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

# a minimal PocketBase realtime client (server-sent events), as boardlinktest.py's
class Live:
    def __init__(self, tok, topic):
        self.events = []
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
                if line.startswith('data:'): self.events.append((time.time(), json.loads(line[5:])))
        except Exception: pass
    def first(self, ok, secs=3):   # the first event ok() says yes to: (when it came, the event)
        t = time.time()
        while time.time() - t < secs:
            for at, ev in self.events:
                if ok(ev): return at, ev
            time.sleep(0.02)
        return None, None

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib) = user('fvd'), user('fva'), user('fvb')
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000001)
s, m = req('POST', '/api/tables', {'name': 'Visibility test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
s, r = lay({'grid': {'sq': 70, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
table = lambda tok=ta: req('GET', '/api/collections/tables/records/' + T, tok=tok)[1]
check('set-up: a board, two seated players and a tablet', BID and G, [BID, G])

# the fight: a goblin (bloodied, to be Hidden), a wolf (bloodied and Prone, to be Name only), the boss (40 of 60, to
# get the HP bar) and a bandit left at the default
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False,
         'copies': [{'id': 'fvgob1', 't': 'gob1', 'name': 'Goblin 1', 'max': 7, 'hp': 3},
                    {'id': 'fvwolf', 't': 'gob1', 'name': 'Wolf', 'max': 11, 'hp': 5, 'cond': ['Prone']},
                    {'id': 'fvboss', 't': 'gob1', 'name': 'Boss', 'max': 60, 'hp': 40},
                    {'id': 'fvband', 't': 'gob1', 'name': 'Bandit', 'max': 11, 'hp': 4, 'cond': ['Poisoned']}],
         'init': {'goblin 1': ['fvgob1'], 'wolf': ['fvwolf'], 'boss': ['fvboss'], 'bandit': ['fvband']}}
save = lambda: req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
check('the DM saves the fight', save()[0] == 200)
s, r = lay({'place': [{'k': 'f', 'id': i, 'x': n, 'y': 1, 'sz': 1, 'sp': 6} for n, i in enumerate(['fvgob1', 'fvwolf', 'fvboss', 'fvband'])]})
check('…and places all four on the map', s == 200 and len(r['board']['tokens']) == 4, r)
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': {'sp': 'Spirit Guardians', 'by': 'dm', 'sh': 'emanation', 'a': 3, 'x': 0, 'y': 1, 'on': 'fvgob1'}}, td)
check('the DM puts an aura on the goblin (a spell area riding on its token)', s == 200 and any(f.get('on') == 'fvgob1' for f in r['board']['fx']), r)
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'fvgob1', 'x': 0, 'y': 3}, ta); check('a player moves the goblin (an undo entry)', s == 200, r)
# the DM screen's turn order, as dm.js sent it before #263 (the goblin's turn now; bloodied rows marked)
turns = lambda cur=1: {'since': int(time.time() * 1000) - 60000, 'round': 2, 'cur': cur, 'list': [
    {'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Goblin 1', 't': 15, 'b': True}, {'n': 'Wolf', 't': 12, 'b': True}, {'n': 'Boss', 't': 10}, {'n': 'Bandit', 't': 8, 'b': True}]}
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns()}, td); check('the DM screen sends the turn order', s == 200, r)
check('before any choice, players see every row (the default)', [x['n'] for x in table()['turns']['list']] == ['Pip', 'Goblin 1', 'Wolf', 'Boss', 'Bandit'], table().get('turns'))

# ── The DM picks: goblin Hidden, wolf Name only, boss HP bar ─────────────────────────────────────────────────
live = Live(ta, 'boards/' + BID)
fight['copies'][0]['vis'] = 'h'; fight['copies'][1]['vis'] = 'n'; fight['copies'][2]['vis'] = 'p'
t0 = time.time()
s, r = save(); check('the DM saves the three choices', s == 200, r)
at, ev = live.first(lambda ev: all(f.get('id') != 'fvgob1' for f in (ev.get('record') or {}).get('foes') or [{'id': 'fvgob1'}]))
check('a player\'s live board event arrives within 1 s of the save', at is not None and at - t0 < 1.0, [at and at - t0])
check('…and holds nothing of the hidden goblin', ev is not None and 'fvgob1' not in json.dumps(ev) and 'Goblin 1' not in json.dumps(ev), ev)
s, f = req('GET', '/api/foes/fight?table=' + T, tok=td)
check('the fight keeps each copy\'s choice (the DM reads it back)', [c.get('vis') for c in f['fight']['copies']] == ['h', 'n', 'p', None], f['fight']['copies'])

for who, tok in [('a seated player', ta), ('the other player', tb), ('the board tablet', G)]:
    b = board(tok); raw = json.dumps({k: v for k, v in b.items() if k != 'party'}); foes = {x['id']: x for x in b.get('foes') or []}
    check('Hidden: %s\'s board has no foe entry, token, history or aura of the goblin' % who, 'fvgob1' not in raw and 'Goblin 1' not in raw and 'Spirit Guardians' not in raw, b)
    check('Name only: %s sees the wolf\'s name, not bloodied, down or Prone' % who, foes.get('fvwolf') == {'id': 'fvwolf', 'n': 'Wolf', 'b': False, 'd': False, 'cond': []}, foes.get('fvwolf'))
    check('HP bar: %s gets the boss\'s HP in tenths (40 of 60 → 7), nothing more' % who, foes.get('fvboss', {}).get('p') == 7 and set(foes['fvboss']) == {'id', 'n', 'b', 'd', 'cond', 'p'}, foes.get('fvboss'))
    check('Default: %s sees the bandit as before (bloodied, Poisoned, no bar)' % who, foes.get('fvband') == {'id': 'fvband', 'n': 'Bandit', 'b': True, 'd': False, 'cond': ['Poisoned']}, foes.get('fvband'))
    check('…and no HP numbers or AC at any level for %s' % who, '"hp"' not in raw and '"max"' not in raw and '"ac"' not in raw and 'Scimitar' not in raw, raw[:300])

T1 = table()['turns']
check('Hidden: the goblin leaves the players\' turn strip at the fight save', 'Goblin 1' not in json.dumps(T1), T1)
cur = T1['list'][T1['cur']]
check('…on its own turn the strip reads "A hidden figure", no number', cur == {'n': 'A hidden figure', 't': None}, T1)
check('Name only: the wolf\'s row stays, without "bloodied"', next((x for x in T1['list'] if x['n'] == 'Wolf'), {}) == {'n': 'Wolf', 't': 12}, T1)
check('Default: the bandit\'s row keeps "bloodied"', next((x for x in T1['list'] if x['n'] == 'Bandit'), {}).get('b') is True, T1)
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(cur=2)}, td)
T2 = table()['turns']
check('an order sent with the goblin still in it (an old DM screen): the server takes it out', s == 200 and 'Goblin 1' not in json.dumps(T2) and [x['n'] for x in T2['list']] == ['Pip', 'Wolf', 'Boss', 'Bandit'], T2)
check('…keeps the turn on the wolf, and the wolf without "bloodied"', T2['list'][T2['cur']] == {'n': 'Wolf', 't': 12}, T2)
check('…and a player reads that through the tablet too', table(G).get('turns') == T2, table(G).get('turns'))

s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id']), tok=ta)
check('Hidden: not among the enemies a player may aim at', s == 200 and 'fvgob1' not in json.dumps(r) and {x['id'] for x in r['targets']} == {'fvwolf', 'fvboss', 'fvband'}, r)
s, r = req('POST', '/api/roll', {'table': T, 'character': ca['id'], 'dice': [{'n': 1, 's': 20}], 'mod': 0, 'kind': 'attack', 'to': 'table', 'target': 'fvgob1'}, ta)
check('…and an attack aimed at it by its old id is refused (no hit or miss)', s == 400 and 'hit' not in json.dumps(r), r)
s, r = lay({'place': [{'k': 'f', 'id': 'fvgob1', 'x': 5, 'y': 5, 'sz': 1, 'sp': 6}]})
check('Hidden: the DM can\'t put it on the map while hidden', s == 400 and 'fvgob1' not in json.dumps(board()), r)

# ── HP bar edges ──────────────────────────────────────────────────────────────────────────────────
fight['copies'][2]['hp'] = 1; save(); p1 = {x['id']: x for x in board()['foes']}['fvboss']
fight['copies'][2]['hp'] = 0; save(); p0 = {x['id']: x for x in board()['foes']}['fvboss']
check('HP bar: 1 of 60 still shows a sliver (1 tenth), 0 shows empty and down', p1['p'] == 1 and p0['p'] == 0 and p0['d'] is True, [p1, p0])
fight['copies'][2]['hp'] = 40

# ── Changed back mid-session ──────────────────────────────────────────────────────────────────────────
del fight['copies'][0]['vis']; fight['copies'][1]['vis'] = 'b'; fight['copies'][2]['vis'] = 'x'; save()
b = board(); foes = {x['id']: x for x in b['foes']}
check('shown again: the goblin is back in the players\' summary (bloodied)', foes.get('fvgob1', {}).get('b') is True, b['foes'])
check('…the wolf at "b" is the default again (bloodied, Prone)', foes.get('fvwolf', {}).get('b') is True and foes['fvwolf']['cond'] == ['Prone'], foes.get('fvwolf'))
check('…an unknown level ("x") is dropped: the default, no bar', 'p' not in foes.get('fvboss', {}) and [c.get('vis') for c in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fight']['copies']] == [None, None, None, None], foes.get('fvboss'))
s, r = lay({'place': [{'k': 'f', 'id': 'fvgob1', 'x': 5, 'y': 5, 'sz': 1, 'sp': 6}]})
check('…and the DM can place it on the map again', s == 200 and any(t['id'] == 'fvgob1' for t in r['board']['tokens']), r)
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns()}, td)
check('…the DM screen\'s next order puts its row back on the strip', [x['n'] for x in table()['turns']['list']] == ['Pip', 'Goblin 1', 'Wolf', 'Boss', 'Bandit'], table().get('turns'))

print('\nall foe visibility checks passed' if ok else '\nSOME FOE VISIBILITY CHECKS FAILED')
sys.exit(0 if ok else 1)
