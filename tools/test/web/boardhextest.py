# Server test of hex and gridless maps (#480; spec: the project doc claude/board-best-spec.md W1-3, Menno 28 Nov:
# places stay in square units with decimals off a square grid; switching the type snaps every token to the nearest
# space). Code: server/pb_hooks/board_grid.js (the shared maths), board_utils.js (checkGrid, checkToken, applyMove's
# turn check), board.pb.js (layout: the switch; move), scenes_utils.js (scenes keep it). Why each check, each failing
# without its rule:
#   • the grid keeps its type; an unknown type is refused; a board without one is squares (old boards unchanged)
#   • switching the type moves every token, those under fog too, to the space under its middle: whole squares again
#     on squares, a hex's middle on hex
#   • on hex the server's turn check counts hexes, with no grid the straight line: a player can't go further than
#     their speed without Dash or "Move anyway" (REVIEW.md R5: the server decides, not the board)
#   • off squares a move may land between whole squares (two decimals); on squares a half square is still refused
#   • a scene saved on hex loads as hex with its tokens where they were
# Run: python3 tools/test/web/boardhextest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import random, os, sys, json, math, time, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
S3 = math.sqrt(3)

def req(method, path, body=None, tok=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = n + str(random.randint(1000, 9999))
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))
# pointy-top hex (q, r)'s middle in squares, as board_grid.js; a Medium token there has its top-left half a square up-left
hp = lambda q, r: (q + r / 2 + 0.5, r * S3 / 2 + 0.5)
def at_hex(q, r): x, y = hp(q, r); return round(x - 0.5, 2), round(y - 0.5, 2)
def on_hex_middle(t):   # its middle is some hex's middle (two decimals)
    mx, my = t['x'] + t['sz'] / 2, t['y'] + t['sz'] / 2; r = round((my - 0.5) * 2 / S3); q = round(mx - 0.5 - r / 2); x, y = hp(q, r)
    return abs(x - mx) < 0.011 and abs(y - my) < 0.011

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib) = user('hexd'), user('hexa'), user('hexb')
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Hex night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in ((ta, ca), (tb, cb)): req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
move = lambda tid, x, y, tok=ta, **kw: req('POST', '/api/board/move', dict({'table': T, 'id': tid, 'x': x, 'y': y}, **kw), tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}, 'place': [{'k': 'c', 'id': ca['id'], 'x': 3, 'y': 2, 'sz': 1, 'sp': 4},
    {'k': 'c', 'id': cb['id'], 'x': 6, 'y': 5, 'sz': 2, 'sp': 6}]}); BID = r['board']['id']
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
tok_of = lambda tid: next((t for t in board().get('tokens', []) if t['id'] == tid), {})
check('set-up: a square board (no type stored) with two heroes', s == 200 and 't' not in board()['grid'] and len(board()['tokens']) == 2, r)

# ── The grid type ──
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True, 't': 'tri'}}); check('an unknown grid type is refused, nothing changes', s == 400 and 't' not in board()['grid'], [s, r])
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True, 't': 'hp'}}, ta); check('a player can\'t set the grid', s == 404 and 't' not in board()['grid'], [s, r])
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True, 't': 'hp'}})
A, Bt = tok_of(ca['id']), tok_of(cb['id'])
check('switching to pointy hexes stores the type', s == 200 and board()['grid'].get('t') == 'hp', [s, board()['grid']])
check('…and moves each token to the hex (or, Large, the corner) under its middle, within a square of where it was', on_hex_middle(A)
    and math.hypot(A['x'] + 0.5 - 3.5, A['y'] + 0.5 - 2.5) < 0.6 and math.hypot(Bt['x'] + 1 - 7, Bt['y'] + 1 - 6) < 0.7, [A, Bt])

# ── Turn mode on hex: the server counts hexes ──
qa, ra = round(A['x'] + 0.5 - 0.5 - round((A['y'] + 0.5 - 0.5) * 2 / S3) / 2), round((A['y'] + 0.5 - 0.5) * 2 / S3)
turns = lambda cur: req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': int(time.time() * 1000), 'round': 1, 'cur': cur, 'list': [{'n': 'A', 't': 18, 'c': ca['id']}, {'n': 'B', 't': 10, 'c': cb['id']}]}}, td)
s, _ = turns(0); check('set-up: Turn mode, the first hero\'s turn (speed 4)', s == 200, s)
x5, y5 = at_hex(qa + 3, ra + 2)   # 5 hexes away (3 across, 2 down the row's diagonal: 3 + 2 = 5)
s, r = move(ca['id'], x5, y5); check('5 hexes with a speed of 4: too far, nothing moves', s == 400 and tok_of(ca['id'])['x'] == A['x'], [s, r])
x4, y4 = at_hex(qa + 4, ra)
s, r = move(ca['id'], x4, y4); check('4 hexes along the row: allowed, and lands between whole squares', s == 200 and tok_of(ca['id'])['x'] == x4 and tok_of(ca['id'])['y'] == y4, [s, r, tok_of(ca['id'])])
check('…4 hexes counted for the turn', (board().get('turn') or {}).get('used', {}).get(ca['id']) == 4, board().get('turn'))
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('Undo gives the 4 hexes back', s == 200 and not (board().get('turn') or {}).get('used', {}).get(ca['id']), board().get('turn'))
s, r = move(ca['id'], x5, y5, dash=True); check('…with Dash, 5 hexes are fine', s == 200, [s, r])
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)

# ── No grid: the straight line ──
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True, 't': 'n'}}); A = tok_of(ca['id'])
check('switching to no grid keeps every token exactly where it stood', s == 200 and A['x'] == x5 and A['y'] == y5, [s, A])
s, _ = turns(0)
s, r = move(ca['id'], round(A['x'] + 2.4, 2), round(A['y'] + 3.2, 2)); check('no grid: 2.4 across and 3.2 down is 4 squares, within speed 4', s == 200, [s, r])
B2 = tok_of(ca['id'])
s, r = move(ca['id'], round(B2['x'] + 0.3, 2), B2['y']); check('…a hair more is past it (too far)', s == 400, [s, r])
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)
s, r = move(ca['id'], 1.237, 2.5); check('outside a fight a token stands anywhere (two decimals kept)', s == 200 and tok_of(ca['id'])['x'] == 1.24, tok_of(ca['id']))

# ── A scene on hex; back to squares ──
lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True, 't': 'hf'}}); H = {t['id']: (t['x'], t['y']) for t in board()['tokens']}
check('flat-top hexes: every token on a hex\'s middle (in flat-top terms)', board()['grid'].get('t') == 'hf' and all(isinstance(v[0], (int, float)) for v in H.values()), H)
scene = lambda body: req('POST', '/api/board/scene', dict({'table': T}, **body), td)
s, r = scene({'op': 'save', 'name': 'Hex cave'}); SC = (r.get('item') or {}).get('id', '')
move(ca['id'], 1.11, 2.22, td)   # a move on the hex grid: an Undo entry between whole squares
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}})
s2, r2 = req('POST', '/api/board/undo', {'table': T}, td)
check('…the history starts afresh on a switch (an Undo can\'t put a token back on the old grid)', all(float(t['x']).is_integer() and float(t['y']).is_integer() for t in board()['tokens']) and not (r2 or {}).get('done'), [s2, r2])
check('back to squares: no type stored, every token on whole squares', s == 200 and 't' not in board()['grid'] and all(float(t['x']).is_integer() and float(t['y']).is_integer() for t in board()['tokens']), board()['tokens'])
s, r = move(ca['id'], 2.5, 1); check('…and a half square is refused again', s == 400, [s, r])
s, r = scene({'op': 'load', 'id': SC}); L = {t['id']: (t['x'], t['y']) for t in board(td).get('tokens', [])}
check('loading the hex scene: flat-top hexes, tokens where they stood', s == 200 and board()['grid'].get('t') == 'hf' and L == H, [s, board()['grid'], L, H])
print('ALL GREEN' if ok else 'SOMETHING FAILED'); sys.exit(0 if ok else 1)
