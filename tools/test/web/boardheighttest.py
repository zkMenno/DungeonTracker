# Server test of the height tag (#479; spec: the project doc claude/board-best-spec.md W1-2, Menno 28 Nov): a token's
# height in metres, 1.5 m steps from −30 to +300, set by whoever may move it, stored on the token (h, boards.tokens).
# Code: server/pb_hooks/board.pb.js (the move route: {table, id, h} with no x or y), board_utils.js checkHeight,
# applyHeight and applyHistory (hf/ht entries), scenes_utils.js (scenes keep h). Why each check, each failing without its rule:
#   • who may set it is exactly who may move the token (decision 3): the DM, any seated player outside a fight, the
#     table screen; nobody but the DM while the map is locked; in a fight only the active hero's player; a stranger
#     and the records API are refused, nothing stored (REVIEW.md R5)
#   • only 1.5 m steps from −30 to +300 m are stored; anything else is refused and changes nothing
#   • it is in the shared history like a flip: Undo puts the old height back, Redo again; a height costs no squares
#   • a layout save (the DM's size or speed) keeps it; a scene saved and loaded keeps it; 0 is stored as no h, so an
#     old board loads unchanged
# Run: python3 tools/test/web/boardheighttest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import random, os, sys, io, json, time, uuid, urllib.error, urllib.request
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For): its own allowances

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
    n = n + str(random.randint(1000, 9999))
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (to, io_) = user('hgtd'), user('hgta'), user('hgtb'), user('hgto')
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Height night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in ((ta, ca), (tb, cb)): req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
hgt = lambda tid, h, tok=td: req('POST', '/api/board/move', {'table': T, 'id': tid, 'h': h}, tok)
gob = {'id': 'hgty', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
req('POST', '/api/foes/fight', {'table': T, 'fight': {'types': {'hgty': gob}, 'num': {}, 'lair': False, 'init': {}, 'copies': [{'id': 'hggob', 't': 'hgty', 'name': 'Goblin', 'max': 7, 'hp': 7}]}}, td)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}, 'place': [{'k': 'f', 'id': 'hggob', 'x': 2, 'y': 2, 'sz': 1, 'sp': 6},
    {'k': 'c', 'id': ca['id'], 'x': 5, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 7, 'y': 2, 'sz': 1, 'sp': 6}]}); BID = r['board']['id']
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
tok_of = lambda tid, tok=ta: next((t for t in board(tok).get('tokens', []) if t['id'] == tid), {})
check('set-up: a goblin and two heroes on the board, a tablet', s == 200 and G and len(board()['tokens']) == 3, r)
check('tokens placed without a height have none (an old board loads unchanged)', all('h' not in t for t in board()['tokens']), board()['tokens'])

# ── Who may set it: who may move the token ──
s, r = hgt('hggob', 9, ta); check('a player sets the goblin flying 9 m (anyone moves any token outside a fight)', s == 200 and tok_of('hggob').get('h') == 9, [s, r])
s, r = hgt(ca['id'], 4.5, tb); check('…another player\'s hero too', s == 200 and tok_of(ca['id']).get('h') == 4.5, [s, r])
s, r = hgt(cb['id'], -3, G); check('…the table screen too (−3 m: below the ground)', s == 200 and tok_of(cb['id']).get('h') == -3, [s, r])
s, r = hgt('hggob', 30, to); check('a stranger can\'t', s in (403, 404) and tok_of('hggob').get('h') == 9, [s, r])
t2 = [dict(t, h=99) for t in board()['tokens']]
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'tokens': t2}, ta); check('…nor a player through the records API', s in (400, 403, 404) and tok_of('hggob').get('h') == 9, [s, r])
lay({'locked': True})
s, r = hgt(ca['id'], 6, ta); check('the DM\'s lock stops players', s == 400 and tok_of(ca['id']).get('h') == 4.5, [s, r])
s, r = hgt(ca['id'], 6); check('…not the DM', s == 200 and tok_of(ca['id']).get('h') == 6, [s, r])
lay({'locked': False})

# ── Only 1.5 m steps from −30 to +300 ──
for bad in (1, 2.25, -31.5, 301.5, 'high', None, 1e9):
    s, r = hgt('hggob', bad)
    if bad is None: check('h null with no x or y is not a height (a bad move)', s == 400 and tok_of('hggob').get('h') == 9, [s, r]); continue
    check('refused: ' + json.dumps(bad), s == 400 and tok_of('hggob').get('h') == 9, [s, r])
s, r = hgt('hggob', 300); s2, _ = hgt('hggob', -30); check('300 m and −30 m are the ends, both allowed', s == 200 and s2 == 200 and tok_of('hggob').get('h') == -30, [s, s2])
s, r = hgt('hggob', 0); check('back on the ground: no h stored at all', s == 200 and 'h' not in tok_of('hggob'), tok_of('hggob'))

# ── Undo and Redo ──
hgt('hggob', 7.5, ta)
s, r = req('POST', '/api/board/undo', {'table': T}, tb); check('Undo puts the old height back (anyone at the table, outside a fight)', s == 200 and 'h' not in tok_of('hggob'), [s, tok_of('hggob')])
s, r = req('POST', '/api/board/redo', {'table': T}, ta); check('…Redo sets it again', s == 200 and tok_of('hggob').get('h') == 7.5, [s, tok_of('hggob')])

# ── Layout and scenes keep it ──
lay({'place': [{'k': 'c', 'id': ca['id'], 'x': 5, 'y': 2, 'sz': 2, 'sp': 6}]})
check('the DM\'s layout change (size) keeps the height', tok_of(ca['id']).get('h') == 6 and tok_of(ca['id']).get('sz') == 2, tok_of(ca['id']))
scene = lambda body: req('POST', '/api/board/scene', dict({'table': T}, **body), td)
s, r = scene({'op': 'save', 'name': 'Tower'}); SC = (r.get('item') or {}).get('id', '')
check('the DM saves a scene', s == 200 and SC, [s, r])
hgt(ca['id'], 0); hgt('hggob', 0); hgt(cb['id'], 0)
s, r = scene({'op': 'load', 'id': SC}); toks = {t['id']: t for t in board(td).get('tokens', [])}
foe = next((t for t in toks.values() if t.get('k') == 'f'), {})   # (a loaded scene's enemies are fresh copies, with new ids)
check('…loading it puts every height back (heroes and the goblin)', s == 200 and toks.get(ca['id'], {}).get('h') == 6 and foe.get('h') == 7.5 and toks.get(cb['id'], {}).get('h') == -3, [s, toks])

# ── Turn mode: only the active hero's player, and a height costs no squares ──
turns = lambda cur: req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': int(time.time() * 1000), 'round': 1, 'cur': cur, 'list': [{'n': 'A', 't': 18, 'c': ca['id']}, {'n': 'B', 't': 10, 'c': cb['id']}]}}, td)
s, _ = turns(0); check('set-up: Turn mode, the first hero\'s turn', s == 200, s)
s, r = hgt(cb['id'], 3, tb); check('the other player can\'t change their hero\'s height off their turn', s == 400 and tok_of(cb['id']).get('h') == -3, [s, r])
s, r = hgt(ca['id'], 12, ta); used = (board().get('turn') or {}).get('used', {})
check('…the player whose turn it is can, and it costs no squares', s == 200 and tok_of(ca['id']).get('h') == 12 and not used.get(ca['id']), [s, used])
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('…and takes it back with Undo', s == 200 and tok_of(ca['id']).get('h') == 6, [s, r])
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)

# ── Under fog (review of #479): an enemy the fog hides keeps its height, and has it when the fog lifts ──
def upmap(tok):
    b = io.BytesIO(); Image.new('RGB', (1200, 800), (120, 140, 90)).save(b, 'JPEG', quality=60); k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + b.getvalue() + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + T, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
s, _ = upmap(td); MAPS = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items']
FID = foe['id']; hgt(FID, 9)
s1, _ = req('POST', '/api/board/fog', {'table': T, 'fog': {MAPS[0]['id']: '*'}}, td)
check('the whole map fogged: the flying goblin leaves the players\' board', s == 200 and s1 == 200 and not tok_of(FID), [s, s1, tok_of(FID)])
s, r = scene({'op': 'save', 'name': 'Fogged tower'}); SC2 = (r.get('item') or {}).get('id', '')
s1, _ = req('POST', '/api/board/fog', {'table': T, 'fog': {MAPS[0]['id']: ''}}, td)
check('…the fog lifted: it comes back at 9 m', s1 == 200 and tok_of(FID).get('h') == 9, tok_of(FID))
hgt(FID, 0); s, r = scene({'op': 'load', 'id': SC2}); hid = [t for t in board(td).get('tokens', []) if t.get('k') == 'f']
check('…a scene saved while it was under fog keeps the height too', s == 200 and SC2 and ((hid and hid[0].get('h') == 9) or (r.get('fogged') or {}).get('t', [{}])[0].get('h') == 9), [s, hid, r.get('fogged')])
print('ALL GREEN' if ok else 'SOMETHING FAILED'); sys.exit(0 if ok else 1)
