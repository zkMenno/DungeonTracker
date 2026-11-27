# Server test of the flip (#411, Menno 26 Nov: "allow the DM and those with rights to adding tokens, items and
# decorations on the map to horizontally flip the image"; stored with each token and sticker, Menno 26 Nov 21:30).
# Code: server/pb_hooks/board_hooks.js flip and editToken (Size's own checks), board_utils.js checkToken and applyFlip
# (the shared history), scenes_utils.js checkSticker (fl). Why each check, each failing without its rule:
#   • who may flip a token is exactly who may size it: the DM any token, a player their own while the map isn't locked;
#     another player, the tablet, a stranger and the records API are refused, nothing stored (REVIEW.md R5)
#   • the flip is stored on the token (fl) and every board reads it; flipping again takes it off
#   • it is in the shared history like a move: Undo flips it back, Redo again
#   • a token placed without it (an old board) stays as it was; a layout save keeps a flip
#   • in Turn mode a player flips only on their hero's turn (else their flip took the active player's Undo)
#   • a sticker flips through the DM's sticker route (fl), a move keeps it; a player can't
# Run: python3 tools/test/web/boardfliptest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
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
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))


mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (to, io_) = user('flpd'), user('flpa'), user('flpb'), user('flpo')
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Flip night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in ((ta, ca), (tb, cb)): req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
flip = lambda tid, tok=td: req('POST', '/api/board/flip', {'table': T, 'id': tid}, tok)
gob = {'id': 'flty', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
req('POST', '/api/foes/fight', {'table': T, 'fight': {'types': {'flty': gob}, 'num': {}, 'lair': False, 'init': {}, 'copies': [{'id': 'flgob', 't': 'flty', 'name': 'Goblin', 'max': 7, 'hp': 7}]}}, td)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}, 'place': [{'k': 'f', 'id': 'flgob', 'x': 2, 'y': 2, 'sz': 1, 'sp': 6},
    {'k': 'c', 'id': ca['id'], 'x': 5, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 7, 'y': 2, 'sz': 1, 'sp': 6}]}); BID = r['board']['id']
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda tok=ta: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
tok_of = lambda tid, tok=ta: next((t for t in board(tok).get('tokens', []) if t['id'] == tid), {})
check('set-up: a goblin and two heroes on the board, a tablet', s == 200 and G and len(board()['tokens']) == 3, r)
check('a token placed without a flip has none (an old board loads unchanged)', all('fl' not in t for t in board()['tokens']), board()['tokens'])

# ── Who may flip ───────────────────────────────────────────────────────────────────────────────────────
s, r = flip('flgob', ta); check('a player can\'t flip the goblin', s in (400, 403) and 'fl' not in tok_of('flgob'), [s, r])
s, r = flip(ca['id'], tb); check('…nor another player\'s hero', s in (400, 403) and 'fl' not in tok_of(ca['id']), [s, r])
s, r = flip('flgob', G); check('…nor the tablet', s in (401, 403, 404) and 'fl' not in tok_of('flgob'), [s, r])
s, r = flip('flgob', to); check('…nor a stranger to the table', s in (400, 403, 404) and 'fl' not in tok_of('flgob'), [s, r])
toks = board(td)['tokens']; toks2 = [dict(t, fl=True) for t in toks]
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'tokens': toks2}, ta); check('…nor through the records API', s in (400, 403, 404) and 'fl' not in tok_of('flgob'), [s, r])
s, r = flip('nosuchtok', td); check('a token that isn\'t there: refused', s == 400, [s, r])

# ── The DM flips the goblin; every board reads it ───────────────────────────────────────────────────────
s, r = flip('flgob'); check('the DM flips the goblin', s == 200 and any(t['id'] == 'flgob' and t.get('fl') is True for t in r['board']['tokens']), [s, r])
for who, tok in [('a player', ta), ('the other player', tb), ('the tablet', G)]:
    check('%s reads it flipped' % who, tok_of('flgob', tok).get('fl') is True, tok_of('flgob', tok))
s, r = lay({'place': [dict(tok_of('flgob', td), sp=8)]}); check('a layout save (its speed) keeps the flip', s == 200 and tok_of('flgob').get('fl') is True and tok_of('flgob').get('sp') == 8, tok_of('flgob'))
s, r = req('POST', '/api/board/undo', {'table': T}, td); check('Undo flips it back', s == 200 and 'fl' not in tok_of('flgob'), [s, tok_of('flgob'), r.get('done')])
check('…the Undo names a flip', (r.get('done') or {}).get('fl') == 1, r.get('done'))
s, r = req('POST', '/api/board/redo', {'table': T}, td); check('Redo flips it again', s == 200 and tok_of('flgob').get('fl') is True, [s, tok_of('flgob')])
s, r = flip('flgob'); check('flipping again takes it off', s == 200 and 'fl' not in tok_of('flgob'), tok_of('flgob'))

# ── A player flips their own hero ───────────────────────────────────────────────────────────────────────
s, r = flip(ca['id'], ta); check('a player flips their own hero', s == 200 and tok_of(ca['id'], tb).get('fl') is True, [s, r])
lay({'locked': True})
s, r = flip(ca['id'], ta); check('…not while the DM has locked the map', s == 400 and tok_of(ca['id']).get('fl') is True, [s, r])
lay({'locked': False})
s, r = flip(ca['id'], td); check('the DM may flip a hero too', s == 200 and 'fl' not in tok_of(ca['id']), [s, r])

# ── Turn mode (#411 review): a player flips only on their own turn, so it can't take the active player's Undo ──
import time as _t
turns = lambda cur: req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': int(_t.time() * 1000), 'round': 1, 'cur': cur, 'list': [{'n': 'A', 't': 18, 'c': ca['id']}, {'n': 'B', 't': 10, 'c': cb['id']}]}}, td)
s, _ = turns(0); check('set-up: Turn mode, the first hero\'s turn', s == 200, s)
s, r = flip(cb['id'], tb); check('the other player can\'t flip their hero off their turn', s == 400 and 'fl' not in tok_of(cb['id']), [s, r])
s, r = flip(ca['id'], ta); check('…the player whose turn it is can', s == 200 and tok_of(ca['id']).get('fl') is True, [s, r])
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('…and takes it back with Undo', s == 200 and 'fl' not in tok_of(ca['id']), [s, r])
s, r = flip(cb['id'], td); check('the DM flips anyone in Turn mode', s == 200 and tok_of(cb['id']).get('fl') is True, [s, r])
flip(cb['id'], td); req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)

# ── A sticker ───────────────────────────────────────────────────────────────────────────────────────────
stick = lambda body, tok=td: req('POST', '/api/board/sticker', dict({'table': T}, **body), tok)
s, r = stick({'op': 'put', 'st': {'s': 'b:door', 'x': 3, 'y': 4, 'w': 1}}); K = (r.get('board', {}).get('stickers') or [{}])[0].get('id')
s, r = stick({'op': 'put', 'st': {'id': K, 's': 'b:door', 'x': 3, 'y': 4, 'w': 1, 'fl': True}})
check('the DM flips a sticker', s == 200 and (board().get('stickers') or [{}])[0].get('fl') is True, [s, board().get('stickers')])
s, r = stick({'op': 'put', 'st': {'id': K, 's': 'b:door', 'x': 6, 'y': 4, 'w': 1, 'fl': True}}); check('…a move keeps it', (board().get('stickers') or [{}])[0].get('fl') is True and board()['stickers'][0]['x'] == 6, board().get('stickers'))
s, r = stick({'op': 'put', 'st': {'id': K, 's': 'b:door', 'x': 6, 'y': 4, 'w': 1, 'fl': 'yes'}}); check('…an odd value is refused', s == 400, [s, r])
s, r = stick({'op': 'put', 'st': {'id': K, 's': 'b:door', 'x': 6, 'y': 4, 'w': 1}}, ta); check('…a player can\'t flip it back', s in (400, 403, 404) and board()['stickers'][0].get('fl') is True, [s, r])
s, r = stick({'op': 'put', 'st': {'id': K, 's': 'b:door', 'x': 6, 'y': 4, 'w': 1, 'fl': False}}); check('…the DM flips it back', s == 200 and 'fl' not in board()['stickers'][0], board().get('stickers'))

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
