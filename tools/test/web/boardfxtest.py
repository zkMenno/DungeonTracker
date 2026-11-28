# Server test of spell areas and summons on the map-mode board (map mode phase 2, #256; server/pb_hooks/board.pb.js
# POST /api/board/fx, board_fx.js, board_fx_hooks.pb.js, the rounds check in table.pb.js, the history in
# board_hooks.js; pb_migrations/1764200000_board_fx.js; spec: the project doc claude/map-mode-spec.md, part "Phase 2").
# Why: every board at a table reads the effects live, and a player's phone must not remove someone else's spell. So
# this pins Menno's decisions of 19 Nov:
#   • P2-1 a: effects live on the board record (fx), readable by whoever reads the board, written only by the route
#   • P2-2 a: the caster or the DM places (the DM for any seated character, or "dm"); anyone at the table moves and
#     aims; the caster removes their own, the DM any; the DM's lock stops everyone else; outsiders get the 404
#   • limits: 12 a board, 4 a caster, summons inside the 60 tokens
#   • P2-3 a: summons are tokens (k "s"); a D&D Beyond creature's HP stays on the sheet, any other's on the board,
#     changed by its caster or the DM; a summon moves like a token (in a fight on its caster's turn)
#   • effects end on their own: concentration dropped (or swapped) on the sheet, rounds running out in turn mode, the
#     caster leaving the table; with their summons; Undo puts a removed effect back unless its concentration ended
# Uses a code table and its own accounts (bfxd, bfxa, bfxb, bfxo).
# Run: python3 tools/test/web/boardfxtest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh boardfxtest.
import json, sys, time, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'

def req(method, path, body=None, tok=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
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
(td, idd), (ta, ia), (tb, ib), (to, io_) = user('bfxd'), user('bfxa'), user('bfxb'), user('bfxo')
ca, cb, co = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(to, io_, 900000003)
A, Bc, O = ca['id'], cb['id'], co['id']
s, m = req('POST', '/api/tables', {'name': 'Spell test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, r = req('POST', '/api/board/open', {'table': T}, ta); BID = r['board']['id']
req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': A, 'x': 5, 'y': 5}, {'k': 'c', 'id': Bc, 'x': 8, 'y': 5}]}, td)

# each character's sheet (play), where concentration lives (state.conc)
P = '/api/collections/play/records'
plays = {}
for tok, c in [(ta, A), (tb, Bc)]:
    s, r = req('POST', P, {'character': c, 'state': {'hp': 10, 'conc': None}}, tok); plays[c] = (r['id'], tok)
def conc(c, spell):   # the sheet saves a new concentration (or none), as the phone does
    pid, tok = plays[c]; return req('PATCH', P + '/' + pid, {'state': {'hp': 10, 'conc': spell}}, tok)[0]

fx = lambda tok, op, **kw: req('POST', '/api/board/fx', dict({'table': T, 'op': op}, **kw), tok)
view = lambda tok=td: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
fxs = lambda: view().get('fx') or []
ids = lambda: [f['id'] for f in fxs()]
summons = lambda: [t for t in view()['tokens'] if t['k'] == 's']
FOG = lambda by, **o: dict({'sp': 'Fog Cloud', 'by': by, 'sh': 'sphere', 'a': 4, 'x': 10, 'y': 10, 'conc': True, 'ob': True}, **o)
def wait(cond, secs=3):   # the end-of-spell hooks run after the save: wait for the state, not a fixed time
    end = time.time() + secs
    while time.time() < end:
        if cond(): return True
        time.sleep(0.1)
    return cond()

# ── Placing (P2-2 a) ──────────────────────────────────────────────────────────────
conc(A, 'Fog Cloud')
s, r = fx(ta, 'place', fx=FOG(A)); check('the caster places their spell from the phone; the server gives it an id', s == 200 and len(r['board']['fx']) == 1 and r['board']['fx'][0]['id'].startswith('e') and r['board']['fx'][0]['by'] == A, r)
F1 = r['board']['fx'][0]['id'] if s == 200 else ''
check('…every reader of the board gets it (the records API, what boards listen to live)', [f['id'] for f in view(tb)['fx']] == [F1])
s, r = fx(tb, 'place', fx=FOG(A)); check('another player can\'t place a spell as Pip (400)', s == 400, r)
s, r = fx(tb, 'place', fx=FOG('dm')); check('…nor as the DM', s == 400, r)
s, r = fx(to, 'place', fx=FOG(O)); check('someone not at the table: 404', s == 404, r)
s, r = fx(None, 'place', fx=FOG(A)); check('signed out: 401', s == 401, r)
s, r = fx(td, 'place', fx=FOG('dm', sp='Darkness')); check('the DM places an enemy\'s spell ("dm")', s == 200, r)
s, r = fx(td, 'place', fx=FOG(Bc, sp='Web', conc=False)); check('…and one for a seated character', s == 200, r)
s, r = fx(td, 'place', fx=FOG(O, sp='Web')); check('…but not for a character who isn\'t at this table (400)', s == 400, r)
for bad in [{'sh': 'blob'}, {'a': 0}, {'a': 41}, {'x': 10.3}, {'x': 9999}, {'sh': 'cone', 'd': 400}]:
    s, r = fx(ta, 'place', fx=FOG(A, **bad)); check('a bad effect is refused: %s' % json.dumps(bad), s == 400, r)
s, r = fx(ta, 'jump', id=F1); check('an unknown op is refused', s == 400, r)
s, r = fx(ta, 'place', fx=FOG(A, sp='<img src=x onerror=alert(1)>')); f = r['board']['fx'][-1] if s == 200 else {}
check('a spell name can\'t carry markup ("<" made harmless)', s == 200 and '<' not in f.get('sp', '<'), f)
fx(ta, 'remove', id=f.get('id'))
for tok, who in [(ta, 'a player'), (td, 'the DM')]:
    s1, _ = req('PATCH', '/api/collections/boards/records/' + BID, {'fx': []}, tok)
    check(who + ' can\'t write fx through the records API', s1 >= 400 and len(fxs()) == 3, s1)

# ── Moving and aiming: anyone at the table; Undo for everyone ─────────────────────────────
s, r = fx(tb, 'move', id=F1, x=12, y=11); f = [x for x in r['board']['fx'] if x['id'] == F1][0] if s == 200 else {}
check('another player moves Pip\'s fog (anyone at the table, P2-2 a)', s == 200 and f.get('x') == 12 and f.get('y') == 11, r)
s, r = fx(to, 'move', id=F1, x=0, y=0); check('…an outsider can\'t (404)', s == 404)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); f = [x for x in r['board']['fx'] if x['id'] == F1][0] if s == 200 else {}
check('Undo puts the fog back where it was (one shared history with the tokens)', s == 200 and f.get('x') == 10 and f.get('y') == 10, r)
s, r = req('POST', '/api/board/redo', {'table': T}, tb); f = [x for x in r['board']['fx'] if x['id'] == F1][0] if s == 200 else {}
check('…and Redo moves it again', s == 200 and f.get('x') == 12, r)
s, r = fx(ta, 'place', fx={'sp': 'Burning Hands', 'by': A, 'sh': 'cone', 'a': 3, 'x': 6, 'y': 5, 'd': 0, 'i': True}); CONE = r['board']['fx'][-1]['id'] if s == 200 else ''
s, r = fx(tb, 'move', id=CONE, d=90); check('a cone is aimed (rotated) by anyone', s == 200 and [x for x in r['board']['fx'] if x['id'] == CONE][0]['d'] == 90, r)
aiming = lambda: req('GET', '/api/collections/boards/records/' + BID, tok=SU)[1].get('aiming')   # hidden: superuser only
check('…the board is flagged as aiming while it is (#399: the minute\'s check reads only flagged boards)', aiming() is True, aiming())
check('…and players don\'t see the flag (hidden)', 'aiming' not in view(tb), view(tb).keys())
s, r = fx(ta, 'move', id='enosuchfx', x=1); check('moving an effect that isn\'t there: 400', s == 400, r)

# ── Removing: the caster their own, the DM any ─────────────────────────────────────────
s, r = fx(tb, 'remove', id=F1); check('another player can\'t remove Pip\'s fog', s == 400 and F1 in ids(), r)
s, r = fx(ta, 'remove', id=CONE); check('the caster removes their own (an aiming guide, after the roll)', s == 200 and CONE not in ids(), r)
check('…and the flag goes with the last aim', aiming() is False, aiming())
DARK = [x['id'] for x in fxs() if x['sp'] == 'Darkness'][0]
s, r = fx(ta, 'remove', id=DARK); check('…a player can\'t remove the DM\'s', s == 400)
s, r = fx(td, 'remove', id=DARK); check('the DM removes any', s == 200 and DARK not in ids(), r)
s, r = req('POST', '/api/board/undo', {'table': T}, tb); check('Undo of a removal puts it back (anyone at the table)', s == 200 and DARK in [x['id'] for x in r['board']['fx']], r)

# ── The DM's lock ────────────────────────────────────────────────────────────────
req('POST', '/api/board/layout', {'table': T, 'locked': True}, td)
s1, _ = fx(tb, 'move', id=F1, x=1, y=1); s2, _ = fx(ta, 'place', fx=FOG(A, sp='Silence')); s3, _ = fx(ta, 'remove', id=F1)
check('locked: players can\'t move, place or remove effects, not even the caster', s1 == 400 and s2 == 400 and s3 == 400 and F1 in ids(), [s1, s2, s3])
s, _ = fx(td, 'move', id=F1, x=11, y=11); check('…the DM can', s == 200)
req('POST', '/api/board/layout', {'table': T, 'locked': False}, td)

# ── Limits: 4 a caster, 12 a board ──────────────────────────────────────────────────────
mine = len([x for x in fxs() if x['by'] == A])
for i in range(4 - mine): fx(ta, 'place', fx=FOG(A, sp='Light %d' % i, conc=False, x=i))
s, r = fx(ta, 'place', fx=FOG(A, sp='One too many', conc=False)); check('a caster has at most 4 effects on a board', s == 400 and len([x for x in fxs() if x['by'] == A]) == 4, r)
while len(fxs()) < 12: fx(td, 'place', fx=FOG('dm', sp='Wall', conc=False))
s, r = fx(td, 'place', fx=FOG('dm', sp='Wall 13', conc=False)); check('a board has at most 12, the DM\'s too', s == 400 and len(fxs()) == 12, r)
for x in fxs():
    if x['by'] == 'dm' or x['sp'].startswith('Light'): fx(td, 'remove', id=x['id'])

# ── Summons (P2-3 a) ──────────────────────────────────────────────────────────────
FAM = {'sp': 'Find Familiar', 'by': A, 'sh': 'emanation', 'a': 1, 'x': 5, 'y': 5, 'on': A}
s, r = fx(ta, 'place', fx=FAM, summons=[{'n': 'Owl', 'ic': 'owl', 'x': 6, 'y': 5, 'pet': 4242, 'hp': {'now': 1, 'max': 1}}])
owl = [t for t in r['board']['tokens'] if t['k'] == 's'] if s == 200 else []
check('Find Familiar puts an owl token by the caster, linked to its spell', s == 200 and len(owl) == 1 and owl[0]['of'] == A and owl[0]['pet'] == 4242 and owl[0]['fx'] == r['board']['fx'][-1]['id'], r)
check('…its HP stays on the caster\'s sheet (a D&D Beyond creature): none on the board', owl and owl[0]['hp'] is None)
OWL, FAMID = (owl[0]['id'], owl[0]['fx']) if owl else ('', '')
s, r = fx(ta, 'hp', id=OWL, now=0); check('…so changing the owl\'s HP on the board is refused', s == 400, r)
conc(A, 'Spiritual Weapon')   # (Fog Cloud ends here: see below)
s, r = fx(ta, 'place', fx={'sp': 'Spiritual Weapon', 'by': A, 'sh': 'sphere', 'a': 1, 'x': 7, 'y': 7, 'conc': True}, summons=[{'n': 'Spiritual Weapon', 'x': 7, 'y': 7, 'hp': {'max': 10}}])
sw = [t for t in r['board']['tokens'] if t['k'] == 's' and t['n'] == 'Spiritual Weapon'] if s == 200 else []
SW = sw[0]['id'] if sw else ''; SWFX = sw[0]['fx'] if sw else ''
check('a summon D&D Beyond doesn\'t know keeps its HP on the board', sw and sw[0]['hp'] == {'now': 10, 'max': 10}, r)
s, r = fx(ta, 'hp', id=SW, now=6); check('…its caster changes it', s == 200 and [t for t in r['board']['tokens'] if t['id'] == SW][0]['hp']['now'] == 6, r)
s, r = fx(td, 'hp', id=SW, now=5); check('…and the DM', s == 200)
s, r = fx(tb, 'hp', id=SW, now=1); check('…another player can\'t (400)', s == 400, r)
s, r = fx(ta, 'hp', id=SW, now=11); check('…nor past its max', s == 400, r)
s, r = req('POST', '/api/board/move', {'table': T, 'id': OWL, 'x': 2, 'y': 2}, tb); check('anyone moves a summon like a token (free mode)', s == 200 and [t for t in r['board']['tokens'] if t['id'] == OWL][0]['x'] == 2, r)
s, r = req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 's', 'id': 'sabcdefgh', 'x': 0, 'y': 0}]}, td); check('the DM\'s layout can\'t make a summon (only a spell does)', s == 400, r)

# ── Concentration ends it, on the sheet ─────────────────────────────────────────────────
check('Pip concentrating on another spell (Spiritual Weapon) ended the Fog Cloud', wait(lambda: F1 not in ids()), fxs())
conc(A, 'Bless')
check('swapping to Bless ends Spiritual Weapon and its token, everywhere', wait(lambda: SWFX not in ids() and SW not in [t['id'] for t in summons()]), [fxs(), summons()])
check('…Find Familiar (no concentration) and its owl stay', FAMID in ids() and OWL in [t['id'] for t in summons()])
conc(A, 'Fog Cloud'); s, r = fx(ta, 'place', fx=FOG(A)); F2 = r['board']['fx'][-1]['id'] if s == 200 else ''
fx(ta, 'remove', id=F2); conc(A, None)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('Undo can\'t bring back a removed spell whose concentration has ended since', s == 400 and F2 not in ids(), r)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); check('…and the next Undo isn\'t stuck on it (the entry left the history)', s != 400 or b'ended' not in (r if isinstance(r, bytes) else json.dumps(r).encode()), r)
s, r = fx(ta, 'remove', id=FAMID); check('removing Find Familiar takes the owl with it', s == 200 and OWL not in [t['id'] for t in summons()], r)

# ── Rounds run out in turn mode ─────────────────────────────────────────────────────────
now = int(time.time() * 1000)
order = lambda rnd, cur: req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': now, 'round': rnd, 'cur': cur, 'list': [{'n': 'Pip', 't': 18, 'c': A}, {'n': 'Cor', 't': 10, 'c': Bc}]}}, td)
order(1, 0)
s, r = fx(ta, 'place', fx=FOG(A, sp='Faerie Fire', conc=False, r=1)); FF = r['board']['fx'][-1] if s == 200 else {}
check('a spell placed in a fight knows when it runs out (1 round, on Pip\'s next turn)', FF.get('until') == {'s': now, 'r': 2, 'c': 0}, FF)
order(1, 1); check('…still there on Corwin\'s turn', FF.get('id') in ids())
order(2, 0); check('…gone when the turn order reaches Pip again', FF.get('id') not in ids(), fxs())
s, r = fx(ta, 'place', fx=FAM, summons=[{'n': 'Owl', 'x': 6, 'y': 5, 'pet': 4242}]); OWL = [t for t in r['board']['tokens'] if t['k'] == 's'][0]['id'] if s == 200 else ''
s, r = req('POST', '/api/board/move', {'table': T, 'id': OWL, 'x': 3, 'y': 3}, tb); check('in a fight, on Pip\'s turn, the owl moves (anyone may do it for Pip)', s == 200, r)
order(2, 1)
s, r = req('POST', '/api/board/move', {'table': T, 'id': OWL, 'x': 4, 'y': 4}, ta); check('…on Corwin\'s turn it doesn\'t (400)', s == 400, r)
s, r = fx(tb, 'move', id=[x['id'] for x in fxs() if x['sp'] == 'Find Familiar'][0], x=3, y=3); check('…effects aren\'t tied to the turn: Corwin may aim one any time', s == 200, r)
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)

# ── The caster leaving takes their effects ──────────────────────────────────────────────
fx(tb, 'place', fx=FOG(Bc, sp='Stinking Cloud', conc=False))
s, r = fx(tb, 'place', fx=FOG(Bc, sp='Grease', conc=False)); GR = r['board']['fx'][-1]['id'] if s == 200 else ''
fx(tb, 'remove', id=GR)
mine_b = lambda: [x for x in fxs() if x['by'] == Bc]
check('(Corwin has effects on the board)', len(mine_b()) >= 1, fxs())
s, _ = req('POST', '/api/tables/leave', {'table': T, 'character': Bc}, tb)
check('Corwin getting up from the table takes all his effects off its board', s == 200 and wait(lambda: not mine_b()), fxs())
s, r = req('POST', '/api/board/undo', {'table': T}, td); check('…and Undo can\'t bring back one he removed before leaving', s == 400 and not mine_b(), r)
s, r = req('DELETE', '/api/collections/characters/records/' + A, tok=ta)
check('a character deleted (its seat goes with it) takes its effects and summons too', wait(lambda: not [x for x in fxs() if x['by'] == A] and not summons()), [s, fxs(), summons()])

# ── An aiming guide untouched for a minute ends by itself (the board-fx-aim cron, every minute; #399) ──────────
# The aim is written as if placed two minutes ago (the superuser, past the routes), so the next minute's run ends it.
old = [x for x in fxs() if not x.get('i')] + [{'id': 'eaimold', 'sp': 'Fireball', 'by': 'dm', 'sh': 'sphere', 'a': 4, 'x': 3, 'y': 3, 'i': True, 'at': int(time.time() * 1000) - 120000}]
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'fx': old}, SU)
check('(an old aim written, the board flagged)', s == 200 and aiming() is True, [s, r])
check('the minute\'s check ends an aim untouched for a minute, and the flag goes', wait(lambda: 'eaimold' not in ids() and aiming() is False, 75), [ids(), aiming()])
print('\nall passed' if ok else '\nSOMETHING FAILED')
sys.exit(0 if ok else 1)
