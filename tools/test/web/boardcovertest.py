# Server test of cover shapes on the map-mode board (#291 job 1, "simple fog"; server/pb_hooks/board.pb.js
# POST /api/board/cover, board_cover.js, the history in board_utils.js and board_hooks.js;
# pb_migrations/1764200080_board_covers.js; roles: the project doc claude/map-mode-parity.md, "Roles", Menno 19 Nov).
# Why: every board at a table reads the covers live, and only the DM may add, resize, recolour or remove one. So this
# pins the roles table:
#   • the DM places, moves, resizes, recolours and removes; at most 30 a board; bad shapes refused
#   • a seated player and the board tablet move one, unless the board is locked; they can't add, edit or remove
#   • someone not at the table gets the same 404 as a table that isn't there; signed out: 401
#   • every reader of the board sees them (the records API, what boards listen to live)
#   • moves, resizes and removals are in the shared Undo and Redo; Undo puts a removed cover back
# Uses a code table and its own accounts (bcvd, bcva, bcvo).
# Run: python3 tools/test/web/boardcovertest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh boardcovertest.
import json, sys, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)

def req(method, path, body=None, tok=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (to, io_) = user('bcvd'), user('bcva'), user('bcvo')
ca, co = mk(ta, ia, 900000002), mk(to, io_, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Cover test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': ca['id']}, ta)
s, r = req('POST', '/api/board/open', {'table': T}, ta); BID = r['board']['id']

cv = lambda tok, op, **kw: req('POST', '/api/board/cover', dict({'table': T, 'op': op}, **kw), tok)
view = lambda tok=td: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
covers = lambda: view().get('covers') or []
ROOM = lambda **o: dict({'sh': 'rect', 'x': 10, 'y': 4, 'w': 6, 'h': 4, 'col': 'night'}, **o)

# ── The DM places ───────────────────────────────────────────────────────────────────
s, r = cv(td, 'place', cover=ROOM()); C1 = r['board']['covers'][0]['id'] if s == 200 and r['board']['covers'] else ''
check('the DM places a rectangle; the server gives it an id', s == 200 and C1.startswith('v') and len(C1) == 9, r)
s, r = cv(td, 'place', cover=ROOM(sh='circle', x=20, w=4, h=9, col='stone')); C2 = r['board']['covers'][-1]['id'] if s == 200 else ''
check('…and a circle: its height follows its width', s == 200 and r['board']['covers'][-1]['h'] == 4 and r['board']['covers'][-1]['col'] == 'stone', r)
check('a seated player reads them (the records API, what boards listen to live)', [c['id'] for c in view(ta).get('covers', [])] == [C1, C2], view(ta))
s, r = cv(ta, 'place', cover=ROOM()); check('a player can\'t add a cover (400)', s == 400 and 'Only the DM' in json.dumps(r), r)
s, r = cv(to, 'place', cover=ROOM()); check('someone not at the table: 404', s == 404, r)
s, r = cv(to, 'move', id=C1, x=0, y=0); check('…can\'t move one either (404)', s == 404, r)
s, r = cv(None, 'place', cover=ROOM()); check('signed out: 401', s == 401, r)
for bad in [{'sh': 'blob'}, {'w': 0}, {'w': 201}, {'x': 10.3}, {'x': 9999}, {'h': 'tall'}]:
    s, r = cv(td, 'place', cover=ROOM(**bad)); check('a bad cover is refused: %s' % json.dumps(bad), s == 400, r)
s, r = cv(td, 'place', cover=ROOM(col='<script>')); check('an unknown colour falls back to night', s == 200 and r['board']['covers'][-1]['col'] == 'night', r)
cv(td, 'remove', id=r['board']['covers'][-1]['id']) if s == 200 else None
s, r = cv(td, 'jump', id=C1); check('an unknown op is refused', s == 400, r)
s, r = cv(td, 'move', id='nope', x=1, y=1); check('a bad id is refused', s == 400, r)

# ── Moving (anyone at the table, unless locked) ───────────────────────────────────────
s, r = cv(ta, 'move', id=C1, x=14, y=4); check('a seated player moves a cover', s == 200 and [c for c in covers() if c['id'] == C1][0]['x'] == 14, r)
s, r = cv(ta, 'move', id=C1, x=14.5, y=4); check('…in half-square steps', s == 200, r)
s, r = cv(ta, 'move', id=C1, x=14.3, y=4); check('…not between them (400)', s == 400, r)
s, r = cv(ta, 'move', id=C1, x=14, y=4, w=20); check('a player can\'t resize while moving (400)', s == 400, r)
s, r = cv(ta, 'edit', id=C1, w=20); check('…nor resize (400)', s == 400, r)
s, r = cv(ta, 'edit', id=C1, col='forest'); check('…nor recolour (400)', s == 400, r)
s, r = cv(ta, 'remove', id=C1); check('…nor remove one (400)', s == 400 and C1 in [c['id'] for c in covers()], r)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('a player\'s Undo puts the cover back where it was', s == 200 and [c for c in covers() if c['id'] == C1][0]['x'] == 14, r)
s, r = req('POST', '/api/board/redo', {'table': T}, ta); check('…and Redo moves it again', s == 200 and [c for c in covers() if c['id'] == C1][0]['x'] == 14.5, r)
req('POST', '/api/board/layout', {'table': T, 'locked': True}, td)
s, r = cv(ta, 'move', id=C1, x=2, y=2); check('the DM\'s lock stops a player moving a cover (400)', s == 400 and [c for c in covers() if c['id'] == C1][0]['x'] == 14.5, r)
s, r = cv(td, 'move', id=C1, x=12, y=4); check('…not the DM', s == 200, r)
req('POST', '/api/board/layout', {'table': T, 'locked': False}, td)

# ── The DM edits and removes ──────────────────────────────────────────────────────────
s, r = cv(td, 'edit', id=C1, x=11, y=3, w=8, h=5, col='forest'); c = [c for c in covers() if c['id'] == C1][0]
check('the DM resizes and recolours (a top-left handle moves it too)', s == 200 and (c['x'], c['y'], c['w'], c['h'], c['col']) == (11, 3, 8, 5, 'forest'), c)
s, r = req('POST', '/api/board/undo', {'table': T}, td); c = [c for c in covers() if c['id'] == C1][0]
check('Undo takes the resize back', s == 200 and (c['x'], c['w'], c['h'], c['col']) == (12, 6, 4, 'night'), c)
s, r = cv(td, 'edit', id=C1, w=9); s, r = req('POST', '/api/board/undo', {'table': T}, ta)
check('a player\'s Undo can\'t take back the DM\'s resize (400)', s == 400 and [c for c in covers() if c['id'] == C1][0]['w'] == 9, r)
req('POST', '/api/board/undo', {'table': T}, td)
s, r = cv(td, 'remove', id=C2); check('the DM removes a cover', s == 200 and C2 not in [c['id'] for c in covers()], r)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('a player\'s Undo can\'t bring a removed cover back (400)', s == 400 and C2 not in [c['id'] for c in covers()], r)
s, r = req('POST', '/api/board/undo', {'table': T}, td); check('the DM\'s Undo puts it back', s == 200 and C2 in [c['id'] for c in covers()], r)
s, r = req('POST', '/api/board/redo', {'table': T}, ta); check('…and a player\'s Redo can\'t remove it again (400)', s == 400 and C2 in [c['id'] for c in covers()], r)
s, r = cv(ta, 'move', id=C1); check('a move with nothing to move is refused', s == 400, r)
req('POST', '/api/board/layout', {'table': T, 'locked': True}, td); cv(td, 'move', id=C1, x=12, y=5)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('locked: a player\'s Undo of a cover move is refused', s == 400, r)
req('POST', '/api/board/layout', {'table': T, 'locked': False}, td)

# ── The board tablet (a board link): moves, nothing else ─────────────────────────────────
# The tablet's session is made by the test superuser (as POST /api/board/join would make it), not by typing the code:
# the code tries are counted per address in server memory, and boardlinktest needs all ten of them on the same server.
s, L = req('POST', '/api/board/link', {'table': T}, td)
s, lk = req('GET', '/api/collections/board_links/records?filter=' + urllib.request.quote('table="%s" && revoked=false' % T), tok=SU)
LID = lk['items'][0]['id'] if s == 200 and lk.get('items') else ''
s, g = req('POST', '/api/collections/board_guests/records', {'table': T, 'link': LID, 'allowed': True, 'email': 'bcvtab@board.invalid', 'password': 'Tablet-pass-12345', 'passwordConfirm': 'Tablet-pass-12345'}, SU)
s, J = req('POST', '/api/collections/board_guests/impersonate/' + (g.get('id', 'x') if isinstance(g, dict) else 'x'), {'duration': 600}, SU)
G = J.get('token') if s == 200 else None
check('a board tablet of this table (its link live)', bool(G), J)
s, r = cv(G, 'move', id=C1, x=13, y=4); check('the tablet moves a cover (as it moves tokens)', s == 200, r)
# (#292, the roles table: the central screen places, moves and removes cover shapes; was: moves only)
s, r = cv(G, 'place', cover=ROOM()); check('…and adds one (the central screen, #292)', s == 200, r)
s, r = cv(G, 'remove', id=C1); check('…and removes one', s == 200 and C1 not in [c['id'] for c in r['board']['covers']], r)
und = [(view().get('hist') or {}).get('lu') or {}]   # the history's last entry (the lists stay on the server: #329)
check('its move is signed "tablet" in the shared history', any(e.get('v') == C1 and e.get('by') == 'tablet' for e in und), und[-2:])
req('POST', '/api/board/link/end', {'table': T}, td)

# ── The cap ───────────────────────────────────────────────────────────────────────────
# filled to 30 by the test superuser, not by 30 calls: the board routes share 240 calls a minute per address, and the
# full suite runs the other board tests on the same server just before this one
have = covers()
fill = have + [dict(have[0], id='v%08d' % i, x=-100 + i, w=1, h=1) for i in range(30 - len(have))]
req('PATCH', '/api/collections/boards/records/' + BID, {'covers': fill}, SU)
check('30 covers on the board', len(covers()) == 30, len(covers()))
s, r = cv(td, 'place', cover=ROOM()); check('a 31st is refused (400)', s == 400 and '30 covers' in json.dumps(r) and len(covers()) == 30, r)

print('\nALL PASSED' if ok else '\nSOME FAILED'); sys.exit(0 if ok else 1)
