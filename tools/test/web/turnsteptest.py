# Server test of the board's turn step (#863, Menno 11 Dec: "a server step moves the DM's full order"): POST
# /api/tables/turns/step, GET /api/tables/turns/dm, and POST /api/tables/turns taking the DM's whole order (dm) and the
# last time it knows (base). Files: server/pb_hooks/table.pb.js, table_utils.js (playersCopy, checkDmOrder, turnsStore),
# board_utils.js turnsSeen, board_hooks.js turnsAfterFog; foe_fights.turns_dm (pb_migrations/1765060000).
# Why: the step moves the turn for the whole table from the DM's board, so it pins who may (DM and seated co-DM only),
# that two screens never undo each other's step (at / base, 409), that no Hidden seat, Hidden or fogged enemy, or number
# rolled behind the screen reaches the players on any turn, and that the step does what Next turn in DM Tools does
# (down rows passed, rounds, spell areas and condition timers running out). The spec's checks 1-10, numbered below.
# Run: python3 tools/test/web/turnsteptest.py [server URL], or bash tools/verify.sh turnsteptest (needs Pillow).
import functools, json, os, random, sys, threading, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import _su, user, check, jpeg, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.249.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address for the per-IP limits
req = functools.partial(_http.req, xff=ADDR)
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())   # fresh per-IP counters
HID = 'A hidden figure'
sfx = '%04d' % random.randint(0, 9999)
mk = lambda tok, owner, ddb, vis='private': req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': vis}, tok)[1]
(td, idd), (tc, ic), (ta, ia), (tb, ib), (to, io_) = [user('ts' + x + sfx) for x in ('d', 'c', 'a', 'b', 'o')]
ca, cc, cb = mk(ta, ia, 900000002), mk(tc, ic, 900000003), mk(tb, ib, 900000001, 'hidden')   # Shade (cb) sits Hidden (#806)
s, m = req('POST', '/api/tables', {'name': 'Step night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tc, cc), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, _ = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td); check('(set-up) the DM names Corin\'s player co-DM', s == 200, s)

SINCE = int(time.time() * 1000) - 60000
def send(rows, cur, rnd=1, since=None, base=None, tok=td, table=None, dm=True):
    """DM Tools' send: the players' rows (as an old page builds them) and, with dm, the whole order."""
    since = since or SINCE
    pub = [dict({'n': x['n'][:60] if not x.get('s') or x.get('c') else HID, 't': None if x.get('s') else x['t']}, **({'c': x['c']} if x.get('c') else {})) for x in rows][:30]
    b = {'table': table or T, 'turns': {'since': since, 'round': rnd, 'cur': min(cur, len(pub) - 1), 'list': pub}}
    if dm: b['dm'] = dm if isinstance(dm, dict) else {'since': since, 'round': rnd, 'cur': cur, 'list': rows}
    if base is not None: b['base'] = base
    return req('POST', '/api/tables/turns', b, tok)
step = lambda d, at, tok=td, table=None: req('POST', '/api/tables/turns/step', {'table': table or T, 'dir': d, 'at': at}, tok)
dmget = lambda tok=td, table=None: req('GET', '/api/tables/turns/dm?table=' + (table or T), tok=tok)
pub = lambda tok=ta, table=None: req('GET', '/api/collections/tables/records/' + (table or T), tok=tok)[1].get('turns') or {}
stored = lambda table=None: (req('GET', '/api/collections/foe_fights/records?filter=' + urllib.request.quote('table="%s"' % (table or T)), tok=_su())[1].get('items') or [{}])

# ── 4: a players-only fight (no foe_fights record yet) steps after one send with dm ────────────────────────────────
PC = [{'k': 'c:' + ca['id'], 'n': 'Pip', 't': 18, 'c': ca['id']}, {'k': 'c:' + cc['id'], 'n': 'Corin', 't': 12, 'c': cc['id']}]
check('(set-up) no fight record at this table yet', stored()[0] == {}, stored())
s, r = send(PC, 0); AT = r.get('turns', {}).get('at')
rec = stored()[0]
check('4: a players-only fight: the send with dm makes the empty fight record to keep the order in', s == 200 and rec.get('dm') == idd and rec.get('data') == {'types': {}, 'copies': [], 'num': {}, 'init': {}, 'lair': False} and rec.get('v') == 0, [s, rec])
check('…the stored order is the whole order, full, with the players\' time', (rec.get('turns_dm') or {}).get('full') is True and rec['turns_dm']['at'] == AT and [x['k'] for x in rec['turns_dm']['list']] == ['c:' + ca['id'], 'c:' + cc['id']], rec.get('turns_dm'))
s, r = step(1, AT); check('4: …and the DM steps it: Corin\'s turn', s == 200 and r['turns']['cur'] == 1 and r['dm'] == {'n': 'Corin', 'kind': 'pc', 'round': 1} and r['turns']['at'] > AT, [s, r])
AT = r.get('turns', {}).get('at')
check('…players read the step on the table record', pub()['cur'] == 1 and pub()['at'] == AT, pub())
s, g = dmget(); check('GET dm: the DM\'s current row, and the order\'s rows', s == 200 and g == {'since': SINCE, 'round': 1, 'at': AT, 'key': 'c:' + cc['id'], 'n': 'Corin', 'kind': 'pc', 'list': PC}, g)
# #1058: y, when the DM typed a number: kept for the DM's screens through a send and a step, never on the players' side
Y = int(time.time() * 1000); TY = [dict(PC[0], t=17, y=Y), PC[1]]
s, r = send(TY, 0, base=AT, tok=tc); AT = r.get('turns', {}).get('at'); s1, g = dmget(); s2, g2 = dmget(tc)
check('#1058: a typed number\'s time comes back to the DM and the co-DM', s == 200 and s1 == 200 and s2 == 200 and g.get('list') == TY and g2.get('list') == TY, [r, g, g2])
s, r2 = step(1, AT, tc); AT = r2.get('turns', {}).get('at'); s1, g = dmget()
check('…also after the board\'s step', s == 200 and g.get('list') == TY and g.get('n') == 'Corin', [r2, g])
# the same order again (another DM screen that took it on): nothing moves; a change in it does, also one only players see
def again(rows): return send(rows, 1, base=AT, tok=tc)   # (the co-DM sends: the DM's own 60 a minute are for the steps below)
s, r3 = again(TY); check('#1058: an order equal to the stored one changes nothing: no new time', s == 200 and r3['turns']['at'] == AT and pub()['at'] == AT and stored()[0]['turns_dm']['at'] == AT, [r3, AT])
# …but one stored a while ago gets a new time: a paused fight opened again must not run into the 6-hour clean-up
OLD = AT - 6 * 3600000 + 10000; req('PATCH', '/api/collections/tables/records/' + T, {'turns': dict(pub(), at=OLD)}, _su()); req('PATCH', '/api/collections/foe_fights/records/' + stored()[0]['id'], {'turns_dm': dict(stored()[0]['turns_dm'], at=OLD)}, _su())
s, r3 = send(TY, 1, base=OLD, tok=tc); check('…stored almost 6 hours ago: it gets a new time', s == 200 and r3['turns']['at'] > OLD + 5 * 3600000 and pub()['at'] == r3['turns']['at'] == stored()[0]['turns_dm']['at'], [OLD, r3]); AT = r3['turns']['at']
s, r3 = again([dict(TY[0], t=16, y=Y + 1), TY[1]]); check('…one with another number does', s == 200 and r3['turns']['at'] > AT and pub()['list'][0]['t'] == 16, r3); AT = r3['turns']['at']
req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'hidden'}, ta); s, r3 = again([dict(TY[0], t=16, y=Y + 1), TY[1]])
check('…and the same rows once a seat was hidden meanwhile', s == 200 and r3['turns']['at'] >= AT and 'Pip' not in json.dumps(pub()['list']), [r3, pub()]); AT = r3['turns']['at']
req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'private'}, ta); s, r3 = again([dict(TY[0], t=16, y=Y + 1), TY[1]])
check('…or shown again', s == 200 and r3['turns']['at'] > AT and pub()['list'][0]['n'] == 'Pip', [r3, pub()]); AT = r3['turns']['at']
# made-up characters (a co-DM's own request) get no typed time, so the DM's screens don't keep them
FAKE = [{'k': 'c:made0up%07d' % i, 'n': 'Rude %d' % i, 't': 30, 'c': 'made0up%07d' % i, 'y': Y} for i in range(3)]
s, r3 = send(FAKE + TY, 0, base=AT, tok=tc); g = dmget()[1]; check('#1058: a character that isn\'t seated gets no typed time', s == 200 and [x.get('y') for x in g['list']] == [None, None, None, Y, None], [s, g]); AT = r3['turns']['at']
s, r = send(TY, 0, base=AT, tok=tc); AT = r['turns']['at']; s, r2 = step(1, AT, tc); AT = r2['turns']['at']
check('…and never reaches the players: not in the answers, the table record or the list of tables', '"y"' not in json.dumps([r, r2, pub(), req('GET', '/api/tables', tok=ta)[1], req('GET', '/api/tables', tok=td)[1]]), [r, r2, pub()])

# ── 2: who may ──────────────────────────────────────────────────────────────────────────────────────────────────
s, r = step(1, AT, tc); check('2: the seated co-DM steps', s == 200 and r['turns']['cur'] == 0 and r['turns']['round'] == 2, [s, r]); AT = r.get('turns', {}).get('at')
s, g = dmget(tc); check('2: …and reads GET dm', s == 200 and g.get('key') == 'c:' + ca['id'], g)
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L.get('code', '')})[1].get('token')
for who, tok in [('a seated player', ta), ('another user', to)]:
    s1, _ = step(1, AT, tok); s2, _ = dmget(tok); check('2: %s: 404 (step and GET dm)' % who, s1 == 404 and s2 == 404, [s1, s2])
# a board-link screen's session opens only the board (server/board_maps.go, 403 before any route): refused all the same
s1, _ = step(1, AT, G); s2, _ = dmget(G); check('2: a board-link guest: refused (403, the board-only gate; step and GET dm)', s1 == 403 and s2 == 403, [s1, s2])
s, _ = step(1, AT, None); check('2: signed out: 401', s == 401, s)
req('POST', '/api/tables/codm', {'table': T, 'character': ''}, td)
s1, _ = step(1, AT, tc); s2, _ = dmget(tc); check('2: a removed co-DM: 404 (step and GET dm)', s1 == 404 and s2 == 404, [s1, s2])
req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td)
s, _ = step(1, AT, td, 'nosuchtable0001'); check('2: a table that doesn\'t exist: 404', s == 404, s)
s, _ = req('POST', '/api/tables/turns/step', {'table': T, 'dir': 2, 'at': AT}, td); check('a step of 2: 400', s == 400, s)
check('none of those moved the turn', pub()['at'] == AT and pub()['round'] == 2, pub())

# (the Assassin's row has no link: a roll from the DM's own dice. A linked one gets its enemy's name in sight, #1188: e2e-seennames.js)
# ── the fight: enemies the players see, one Hidden, one fogged, one down, two Hidden with awkward names ──────────────
LONG = 'a very long name for a hidden thing that lurks behind the screen tonight'   # 72 characters
typ = {'id': 'tsgob', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
cp = lambda i, n, hp=7, vis=None: dict({'id': i, 't': 'tsgob', 'name': n, 'max': 7, 'hp': hp}, **({'vis': vis} if vis else {}))
FIGHT = {'types': {'tsgob': typ}, 'num': {}, 'lair': False,
         'copies': [cp('tsgob1', 'Goblin'), cp('tsimp1', 'Imp', vis='h'), cp('tslurk', 'Lurker'), cp('tsogre', 'Ogre', 0, 'n'), cp('tsass1', 'Assassin'),
                    cp('tslong', 'Long', vis='h'), cp('tsboss', 'Boss', vis='h')],
         'init': {'goblin': ['tsgob1'], 'imp': ['tsimp1'], 'lurker': ['tslurk'], 'ogre': ['tsogre'], LONG: ['tslong'], 'imp <3 boss': ['tsboss']}}
s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': FIGHT}, td); check('(set-up) the DM saves the fight', s == 200, [s, r])
lay = lambda body: req('POST', '/api/board/layout', dict({'table': T}, **body), td)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r.get('board', {}).get('id')
k = 'tsmap'; data = jpeg(2000, 1000)
body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
req('POST', '/api/board/map/' + T, tok=td, raw=body, ctype='multipart/form-data; boundary=' + k)
MID = (req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1].get('items') or [{}])[0].get('id')
s, r = lay({'place': [{'k': 'f', 'id': 'tslurk', 'x': 3, 'y': 4, 'sz': 1, 'sp': 6}]})
fog = lambda v: req('POST', '/api/board/fog', {'table': T, 'fog': {MID: v}}, td)
s, r = fog('*'); check('(set-up) the lurker stands under the board\'s fog', s == 200 and [t['id'] for t in (r.get('fogged') or {}).get('t', [])] == ['tslurk'], [s, r])

ORDER = [{'k': 'c:' + ca['id'], 'n': 'Pip', 't': 18, 'c': ca['id']}, {'k': 'm:goblin', 'n': 'Goblin', 't': 16}, {'k': 'm:imp', 'n': 'Imp', 't': 15},
         {'k': 'c:' + cb['id'], 'n': 'Shade', 't': 14, 'c': cb['id']}, {'k': 'm:lurker', 'n': 'Lurker', 't': 13}, {'k': 'm:ogre', 'n': 'Ogre', 't': 12, 'd': True},
         {'k': 'm:assassin', 'n': 'Assassin', 't': None, 's': True}, {'k': 'c:' + cc['id'], 'n': 'Corin', 't': None, 'c': cc['id'], 's': True},
         {'k': 'm:' + LONG, 'n': LONG[:60], 't': 9}, {'k': 'm:imp <3 boss', 'n': 'Imp ‹3 Boss', 't': 8}, {'k': 'lair', 'n': 'Lair', 't': 20, 'l': True}]
NEVER = ['Imp', 'Shade', cb['id'], 'Lurker', 'lurks', 'Boss', 'Assassin']
SEEN_T = {18, 16, 12, 20, 1, None}   # (1: the Mob rows of check 8)
def clean(t, also=()):   # nothing of a hidden row, and no number but those the players may see
    raw = json.dumps(t)
    return not any(w in raw for w in NEVER if w not in also) and {x.get('t') for x in t.get('list', [])} <= SEEN_T | {x['t'] for x in ORDER if x['n'] in also}

SINCE = SINCE + 1   # a new fight
s, r = send(ORDER, 0); AT = r.get('turns', {}).get('at')
P = pub(); check('the whole order sent at Pip\'s turn: the players\' rows', s == 200 and [x['n'] for x in P.get('list', [])] == ['Pip', 'Goblin', 'Ogre', HID, 'Corin', 'Lair'] and clean(P), [s, P])
check('…the answer is the players\' copy too', r.get('turns') == P, r)
check('…the stored order keeps every row, Hidden seat included (DM side only)', [x['n'] for x in stored()[0]['turns_dm']['list']] == [x['n'] for x in ORDER], stored()[0].get('turns_dm'))
check('…and the fight record is still the one the fight was saved in (not replaced)', stored()[0].get('data', {}).get('copies'), stored()[0])

# ── 1, 5, 7: Next steps on every row, down rows passed, hidden rows each get a turn and stay hidden ───────────────
want = [(1, 'Goblin', 'foe'), (2, 'Imp', 'foe'), (3, 'Shade', 'pc'), (4, 'Lurker', 'foe'), (6, 'Assassin', 'foe'), (7, 'Corin', 'pc'),
        (8, LONG[:60], 'foe'), (9, 'Imp ‹3 Boss', 'foe'), (10, 'Lair', 'lair')]
for cur, n, kind in want:
    s, r = step(1, AT); AT = r.get('turns', {}).get('at', AT); P = pub(); g = dmget()[1]
    row = P['list'][P['cur']] if P.get('list') else {}
    ok = s == 200 and r['dm'] == {'n': n, 'kind': kind, 'round': 1} and g.get('n') == n and g.get('key') == ORDER[cur]['k'] and P == r['turns']
    if n in ('Imp', 'Shade', 'Lurker', LONG[:60], 'Imp ‹3 Boss'):
        check('5: Next onto %s (hidden from players): the DM gets its name, the players "A hidden figure", no number' % n[:20], ok and row == {'n': HID, 't': None} and clean(P), [s, r, P, g])
    elif n == 'Assassin':
        check('7: Next onto an enemy behind the screen: players read "A hidden figure", no number', ok and row == {'n': HID, 't': None} and clean(P), [s, r, P])
    elif n == 'Corin':
        check('7: …a character behind the screen keeps its name, no number', ok and row == {'n': 'Corin', 't': None, 'c': cc['id']} and clean(P), [s, r, P])
    else:
        check('1: Next onto %s%s' % (n, ' (the down Ogre passed)' if n == 'Assassin' else ''), ok and row.get('n') == n and clean(P), [s, r, P])
check('1: the down Ogre was passed (no step landed on it)', 5 not in [c for c, _, _ in want])
s, r = step(1, AT); AT = r.get('turns', {}).get('at', AT)
check('1: Next on the last row: round 2, Pip', s == 200 and r['dm'] == {'n': 'Pip', 'kind': 'pc', 'round': 2} and pub()['round'] == 2, [s, r])
s, r = step(-1, AT); AT = r.get('turns', {}).get('at', AT)
check('1: Back: round 1, the Lair', s == 200 and r['dm'] == {'n': 'Lair', 'kind': 'lair', 'round': 1}, [s, r])
s, r = step(-1, AT); AT = r.get('turns', {}).get('at', AT); s, r = step(-1, AT); AT = r.get('turns', {}).get('at', AT)
check('5: Back over two hidden rows side by side: each its own turn', s == 200 and r['dm']['n'] == LONG[:60], r)
for _ in range(7): s, r = step(-1, AT); AT = r.get('turns', {}).get('at', AT)
check('1: Back passes the down Ogre too, back to Pip at round 1', s == 200 and r['dm'] == {'n': 'Pip', 'kind': 'pc', 'round': 1}, [s, r])
s, r = step(-1, AT); check('1: Back at round 1 on the first row: 409 turnsFirst', s == 409 and r.get('code') == 'turnsFirst' and r.get('message'), [s, r])
s, r = send(ORDER, 10, 999); AT = r.get('turns', {}).get('at')
s, r = step(1, AT); check('1: Next on round 999\'s last row: 409 turnsLast', s == 409 and r.get('code') == 'turnsLast', [s, r])
s, r = step(-1, AT); AT = r.get('turns', {}).get('at', AT); check('…Back still works there', s == 200 and r['dm']['round'] == 999, r)

# ── 3: stale writes ─────────────────────────────────────────────────────────────────────────────────────────────
s, r = send(ORDER, 0); AT = r['turns']['at']
s, r = step(1, AT - 1); check('3: a step with the wrong at: 409 turnsMoved, with the current turns', s == 409 and r.get('code') == 'turnsMoved' and r.get('turns', {}).get('at') == AT, [s, r])
res = []
def go(): res.append(step(1, AT))
th = [threading.Thread(target=go) for _ in range(2)]; [t.start() for t in th]; [t.join() for t in th]
check('3: two steps at once with one at: exactly one moves', sorted(x[0] for x in res) == [200, 409] and pub()['list'][pub()['cur']]['n'] == 'Goblin', [res, pub()])
AT = pub()['at']
s, r = send(ORDER, 0, base=AT - 1); check('3: a DM Tools send with an older base after a step: 409 turnsMoved, the turn kept', s == 409 and r.get('code') == 'turnsMoved' and pub()['at'] == AT, [s, r])
s, r = send(ORDER, 0, base=AT); check('…with the current base: accepted', s == 200, [s, r]); AT = r['turns']['at']
s, r = send(ORDER, 1); check('3: a send without base (an old page): accepted', s == 200, [s, r]); AT = r['turns']['at']
s, r = send(ORDER, 1, since=SINCE + 5, base=1); check('…a new fight with an old base: accepted', s == 200, [s, r])
s, r = send(ORDER, 0); AT = r['turns']['at']

# ── 6, 6b: the fog moves while a Hidden seat is in the order; the seat un-Hidden ─────────────────────────────────────
s, r = step(1, AT); AT = r['turns']['at']   # Goblin's turn
s, _ = fog('')
P = pub(); check('6: the fog lifts: the lurker is back on the players\' strip in its place (no DM Tools send)', s == 200 and [x['n'] for x in P['list']] == ['Pip', 'Goblin', 'Lurker', 'Ogre', HID, 'Corin', 'Lair'] and P['list'][P['cur']]['n'] == 'Goblin', P)
check('6b: …with the Hidden seat in the order: nothing of Shade (name, id, number) reaches the players', clean(P, also=('Lurker',)), P)
s, _ = fog('*'); P = pub(); check('6b: the fog back: the lurker leaves again, Shade still not there', 'Lurker' not in json.dumps(P) and clean(P), P)
s, r = req('PATCH', '/api/collections/characters/records/' + cb['id'], {'visibility': 'private'}, tb)
s, r = step(1, AT); AT = r['turns']['at']; P = pub()
check('6: a seat un-Hidden after the send: Shade on the strip at the next save, in its place', s == 200 and [x['n'] for x in P['list']][:5] == ['Pip', 'Goblin', HID, 'Shade', 'Ogre'], P)
req('PATCH', '/api/collections/characters/records/' + cb['id'], {'visibility': 'hidden'}, tb)

# ── 6d: an enemy killed on the board with DM Tools closed: Next passes it ───────────────────────────────────────────
s, r = send(ORDER, 0); AT = r['turns']['at']
dead = json.loads(json.dumps(FIGHT)); dead['copies'][0]['hp'] = 0
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': dead}, td)
s, r = step(1, AT); AT = r.get('turns', {}).get('at', AT)
check('6d: the goblin at 0 HP (saved from the board): Next passes its row', s == 200 and r['dm']['n'] == 'Imp', [s, r])
req('POST', '/api/foes/fight', {'table': T, 'fight': FIGHT}, td)

# ── 4: old orders, ended fights ─────────────────────────────────────────────────────────────────────────────────
s, r = send(ORDER, 0, dm=False); AT = r['turns']['at']
s, r = step(1, AT); check('4: an order from an old DM Tools (no dm): 409 turnsOld', s == 409 and r.get('code') == 'turnsOld', [s, r])
check('…and an old-shape send stores the old shape, as before (not full)', 'full' not in (stored()[0].get('turns_dm') or {}), stored()[0].get('turns_dm'))
s, g = dmget(); check('…GET dm then answers {}', s == 200 and g == {}, g)
s, r = send(ORDER, 0); AT = r['turns']['at']
SINCE = SINCE + 10
s, r = send(ORDER, 0, dm={'since': SINCE - 10, 'round': 1, 'cur': 0, 'list': ORDER}); check('a dm of another fight than turns: 400', s == 400, [s, r])
s, r = send(ORDER, 0, dm={'long': True}); AT = r['turns']['at']
s, r = step(1, AT); check('a long order ({long: true}): 409 turnsLong', s == 409 and r.get('code') == 'turnsLong', [s, r])
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)
s, r = step(1, AT); check('4: an ended fight: 409 turnsOff', s == 409 and r.get('code') == 'turnsOff', [s, r])

# ── 8: 35 rows, current 32 ──────────────────────────────────────────────────────────────────────────────────────
SINCE = SINCE + 1; fog('')   # the lurker in the clear: 31 players' rows, so the window of 30 applies
MOBS = ORDER + [{'k': 'm:mob %d' % i, 'n': 'Mob %d' % i, 't': 1} for i in range(24)]   # 35 rows, row 32 is Mob 21
s, r = send(MOBS, 32); AT = r['turns']['at']; P1 = pub()
check('8: 35 rows, current 32: the players\' list of 30 holds it as current', s == 200 and len(P1['list']) == 30 and P1['list'][P1['cur']]['n'] == 'Mob 21' and clean(P1, also=('Lurker',)), [s, P1])
s, r = step(1, AT); AT = r['turns']['at']; P2 = pub()
check('8: …the same rows after a step (Mob 22 now)', P2['list'] == P1['list'] and P2['list'][P2['cur']]['n'] == 'Mob 22', P2)
s, r = send(MOBS, 33); P3 = pub()
check('8: …and after a DM Tools send', P3['list'] == P1['list'] and P3['cur'] == P2['cur'], P3)

# ── 9: a step runs condition timers and spell-area rounds ───────────────────────────────────────────────────────
SINCE = SINCE + 1
SH = [{'k': 'c:' + ca['id'], 'n': 'Pip', 't': 18, 'c': ca['id']}, {'k': 'm:goblin', 'n': 'Goblin', 't': 16}]
s, r = send(SH, 0); AT = r['turns']['at']
s, pl = req('POST', '/api/collections/play/records', {'character': ca['id'], 'state': {'hp': 10, 'cond': {'poisoned': True}, 'ctm': {'poisoned': {'s': SINCE, 'r': 1, 'k': 'n:Goblin'}}}}, ta)
s2, fx = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': {'sp': 'Faerie Fire', 'by': ca['id'], 'sh': 'sphere', 'a': 4, 'x': 10, 'y': 10, 'conc': False, 'r': 1}}, ta)
check('(set-up) Pip is poisoned until the goblin\'s turn and has a 1-round spell area', s == 200 and s2 == 200, [pl, fx])
s, r = step(1, AT); AT = r['turns']['at']
st = req('GET', '/api/collections/play/records/' + pl.get('id', ''), tok=ta)[1].get('state', {})
check('9: the step to the goblin ends Pip\'s poisoned timer', s == 200 and 'poisoned' not in (st.get('cond') or {}) and 'poisoned' not in (st.get('ctm') or {}), st)
s, r = step(1, AT); AT = r['turns']['at']
check('9: the step back to Pip (round 2) ends the 1-round spell area', s == 200 and not any(f.get('sp') == 'Faerie Fire' for f in req('GET', '/api/collections/boards/records/' + BID, tok=td)[1].get('fx') or []), r)

# ── 6e: a fight record left by an earlier DM: the send with dm still saves ──────────────────────────────────────────
(te, ie), (tf, if_) = user('tse' + sfx), user('tsf' + sfx)
s, m = req('POST', '/api/tables', {'name': 'Leftover', 'dm': True}, te); T2 = m['table']['id']
s, _ = req('POST', '/api/collections/foe_fights/records', {'table': T2, 'dm': io_, 'v': 3, 'data': {'types': {}, 'copies': [], 'num': {}, 'init': {}, 'lair': False}}, _su())
ff = mk(tf, if_, 900000002)
req('POST', '/api/tables/join', {'code': m['code'], 'character': ff['id']}, tf); req('POST', '/api/tables/codm', {'table': T2, 'character': ff['id']}, te)
s, r = send(PC[:1], 0, table=T2, tok=tf)   # the co-DM sends it (so the DM's own minute below holds only steps)
check('6e: a fight record left from an earlier DM: the send with dm still saves (no 5xx), in a record of this DM', s == 200 and stored(T2)[0].get('dm') == ie and stored(T2)[0].get('turns_dm', {}).get('full'), [s, r, stored(T2)])

# ── 10: 61 steps in a minute: the 61st 429 (the order sent by the co-DM, so the DM's minute holds only steps) ───────────
s, r = send(PC[:1] + [{'k': 'm:goblin', 'n': 'Goblin', 't': 3}], 0, table=T2, tok=tf); AT = r.get('turns', {}).get('at')
codes = []
for _ in range(61):
    s, r = step(1, AT, te, T2); codes.append(s); AT = r.get('turns', {}).get('at', AT) if isinstance(r, dict) else AT
check('10: 60 steps in a minute go through, the 61st: 429', codes[:60] == [200] * 60 and codes[60] == 429, codes)

# ── #1041: an order older than the table's newest turn change is refused, an ended or new fight included ─────────────
# (the spec's checks 1-8 on #1041; sent by new DM Tools: from, ends, id, undo. A page from before it: the last block)
(tg, ig), (th, ih) = user('tsg' + sfx), user('tsh' + sfx)
s, m = req('POST', '/api/tables', {'name': 'Old orders', 'dm': True}, tg); T3 = m['table']['id']
gg = mk(th, ih, 900000002); req('POST', '/api/tables/join', {'code': m['code'], 'character': gg['id']}, th)
FA, FB, FC = SINCE + 100, SINCE + 200, SINCE + 300   # three fights
def tell(**b): return req('POST', '/api/tables/turns', dict({'table': T3, 'from': None}, **b), tg)
def order(f, base=0, rnd=1, **b):
    return tell(turns={'since': f, 'round': rnd, 'cur': 0, 'list': [{'n': 'Pip', 't': 18, 'c': gg['id']}]}, dm={'since': f, 'round': rnd, 'cur': 0, 'list': [{'k': 'c:' + gg['id'], 'n': 'Pip', 't': 18, 'c': gg['id']}, {'k': 'm:goblin', 'n': 'Goblin', 't': 3}]}, base=base, **b)
end = lambda f, id=7, **b: tell(turns=None, ends=f, id=id, **b)
now3 = lambda: pub(th, T3)
no = lambda r: r[0] == 409 and r[1].get('code') == 'turnsMoved'
s, r = order(FA, **{'from': []}); A1 = r['turns']['at']; check('#1041: a table without a fight takes any order', s == 200 and now3().get('since') == FA, [s, r])
s, r = order(FA, A1, 2); A2 = r['turns']['at']
s, r2 = order(FA, A2, 3); check('7: the server\'s times only rise', A1 < A2 < r2['turns']['at'], [A1, A2, r2])
AHEAD = int(time.time() * 1000) + 60000; req('PATCH', '/api/collections/tables/records/' + T3, {'turns': dict(now3(), at=AHEAD)}, _su())   # as if the server's clock was set back a minute
s, r2 = order(FA, AHEAD, 3); check('7: …also when its clock goes back', s == 200 and r2['turns']['at'] == AHEAD + 1, r2)
check('7: …the DM\'s order carries the players\' time', stored(T3)[0]['turns_dm']['at'] == r2['turns']['at'], stored(T3))
r = order(FA, A1, 9); check('the same fight, an older base: 409 with the running order', no(r) and r[1]['turns']['round'] == 3 and r[1]['ended'] is None, r)
r = order(FA, 0, 9); check('…and no base at all is the oldest', no(r), r)
s, r = end(FA, 7); E1 = r.get('ended') or {}
check('1: End fight with no base ends it and leaves its note, readable at the table', s == 200 and r['turns'] is None and now3() == {'since': 0, 'of': FA, 'at': E1.get('at'), 'id': 7} and E1['at'] > r2['turns']['at'], [r, now3()])
check('1: …GET dm answers {}, the board\'s step turnsOff', dmget(tg, T3)[1] == {} and step(1, E1['at'], tg, T3)[1].get('code') == 'turnsOff')
L3 = [x for x in req('GET', '/api/tables', tok=tg)[1]['tables'] if x['id'] == T3][0]
check('8: GET /api/tables: no turns, and the note as ended', L3['turns'] is None and L3['ended'] == {'of': FA, 'at': E1['at'], 'id': 7}, L3)
r = order(FA, A2); check('2: an order for the ended fight from before its end: 409 with the note, which stays', no(r) and r[1]['turns'] is None and r[1]['ended'] == E1 and now3()['of'] == FA, r)
s, r = end(FA, 8); check('5: End fight again: 200, the note as it was', s == 200 and r['ended'] == E1 and now3()['id'] == 7, r)
r = order(FA, A2, undo=8); check('2: an Undo of another End: 409', no(r), r)
s, r = order(FA, A2, undo=7); check('2: the Undo of that End, with an old base: taken', s == 200 and now3().get('since') == FA, r)
s, r = end(FA, 9); s, r = order(FA, r['ended']['at']); check('2: a base as new as the note: taken', s == 200, r); at = r['turns']['at']
r = order(FB, at, **{'from': [FC]}); check('3: a New fight started after another fight than the running one: 409', no(r) and now3()['since'] == FA, r)
step(1, at, tg, T3); s, r = order(FB, A1, **{'from': [FA]}); BB = r.get('turns', {}).get('at'); check('3: a New fight started after the running one, which the board stepped since: taken', s == 200 and now3()['since'] == FB, r)
r = order(FA, BB + 1000); check('3: an order for the replaced fight, whatever its base: 409 with the new fight', no(r) and r[1]['turns']['since'] == FB, r)
r = end(FA); check('5: End of the replaced fight: 409, the new one stays', no(r) and now3()['since'] == FB, r)
s, r = end(FC, 10, **{'from': [FA, FB]}); check('5: End of a New fight the server never saw, started after the running one: that one ends', s == 200 and now3()['of'] == FB, r)
r1, r2 = order(FC, r['ended']['at'], **{'from': [FA]}), order(FC, r['ended']['at'])
check('4: after the note of B: a fight that doesn\'t come after B: 409', no(r1) and no(r2), [r1, r2])
s, r = order(FC, 0, **{'from': [FA, FB]}); check('4: …a New fight started after B: taken', s == 200 and now3()['since'] == FC, r)
# 6: a page from before the change (no from)
old = lambda f, base=None: req('POST', '/api/tables/turns', dict({'table': T3, 'turns': {'since': f, 'round': 1, 'cur': 0, 'list': [{'n': 'Pip', 't': 18}]}}, **({'base': base} if base else {})), tg)
r1, r2, r3 = old(FC, 1), old(FC), old(FA, 1); check('6: an old page: the same fight with an old base 409, without one taken, another fight taken', no(r1) and r2[0] == 200 and r3[0] == 200 and now3()['since'] == FA, [r1, r2, r3])
s, r = req('POST', '/api/tables/turns', {'table': T3, 'turns': None}, tg); check('6: …its End fight writes the note too, and its order is taken after', s == 200 and now3()['of'] == FA and old(FA, 1)[0] == 200, r)
# 7: the 6-hour clean-up (the cron, by hand: the superuser runs it)
def aged(v):
    req('PATCH', '/api/collections/tables/records/' + T3, {'turns': v}, _su()); s, _ = req('POST', '/api/crons/roll-cleanup', tok=_su()); time.sleep(1); return s, now3()
OLD = int(time.time() * 1000) - 7 * 3600000   # 7 hours ago
s1, v1 = aged({'since': 0, 'of': FA, 'at': OLD, 'id': 7}); s2, v2 = aged({'since': FA, 'round': 1, 'cur': 0, 'at': OLD, 'list': [{'n': 'Pip', 't': 18}]})
check('7: the clean-up keeps a 7-hour-old note and clears a 7-hour-old fight', s1 in (200, 204) and v1.get('of') == FA and s2 in (200, 204) and v2 == {}, [s1, v1, s2, v2])
# 8: a handover clears it (the DM stops being the DM)
order(FA); end(FA); req('PATCH', '/api/collections/tables/records/' + T3, {'creator': ih}, _su())   # (its maker can't leave it)
s, r = req('POST', '/api/dm/leave', {'table': T3}, tg)
check('8: the DM leaves the table: the note goes', s == 200 and now3() == {}, [s, r, now3()])

# ── #1234: a fight paused for more than 6 hours goes on only on purpose (spec: the issue, part 2) ───────────────────
(ti, ii), (tj, ij), (tk, ik), (tl, il) = [user('tsp' + x + sfx) for x in 'ijkl']
s, m = req('POST', '/api/tables', {'name': 'After the break', 'dm': True}, ti); T4 = m['table']['id']
cj, ck = mk(tj, ij, 900000002), mk(tk, ik, 900000003)
for tok, c in [(tj, cj), (tk, ck)]: req('POST', '/api/tables/join', {'code': m['code'], 'character': c['id']}, tok)
req('POST', '/api/tables/codm', {'table': T4, 'character': ck['id']}, ti)
P, Q = SINCE + 1000, SINCE + 2000
J, K, G = {'k': 'c:' + cj['id'], 'n': 'Pip', 't': 18, 'c': cj['id']}, {'k': 'c:' + ck['id'], 'n': 'Corin', 't': 9, 'c': ck['id']}, {'k': 'm:goblin', 'n': 'Goblin', 't': 12}
LONG = {'long': True}
def put4(f, rows, cur=0, rnd=3, tok=ti, dm=None, **b):
    pub4 = [dict({'n': x['n'], 't': x['t']}, **({'c': x['c']} if x.get('c') else {})) for x in rows]
    d = dict({'since': f, 'round': rnd, 'cur': cur, 'list': rows}, **(dm or {})) if dm is not LONG else LONG
    return req('POST', '/api/tables/turns', dict({'table': T4, 'from': None, 'turns': {'since': f, 'round': rnd, 'cur': cur, 'list': pub4}, 'dm': d}, **b), tok)
def end4(f, **b): return req('POST', '/api/tables/turns', dict({'table': T4, 'from': None, 'turns': None, 'ends': f, 'id': 5}, **b), ti)
so = lambda: stored(T4)[0].get('turns_dm') or None
def pause():   # a week later: both orders are old, and the clean-up runs
    w = int(time.time() * 1000) - 7 * 86400000; v, o = pub(tk, T4), so()
    req('PATCH', '/api/collections/tables/records/' + T4, {'turns': dict(v, at=w)}, _su()); req('PATCH', '/api/collections/foe_fights/records/' + stored(T4)[0]['id'], {'turns_dm': dict(o, at=w) if o.get('full') else o}, _su())
    req('POST', '/api/crons/roll-cleanup', tok=_su())
    for _ in range(50):
        if not pub(tk, T4): break
        time.sleep(.1)
    return w
over = lambda r, at: no(r) and r[1]['turns'] is None and r[1]['ended'] == {'of': P, 'at': at, 'id': 0}
s, r = put4(P, [J, G, K], 1, **{'from': []}); W = pause(); want = {'paused': {'since': P, 'round': 3, 'at': W, 'key': 'm:goblin', 'list': [J, G, K]}}
g1, g2 = dmget(ti, T4), dmget(tk, T4); check('#1234: after the clean-up the DM and the co-DM read the paused fight', s == 200 and pub(tk, T4) == {} and g1 == (200, want) and g2 == (200, want), [g1, g2])
check('…a player and a stranger don\'t (404), and nothing of it is in what players read', dmget(tj, T4)[0] == 404 and dmget(tl, T4)[0] == 404 and 'Goblin' not in json.dumps([req('GET', '/api/tables', tok=tj)[1], req('GET', '/api/collections/tables/records/' + T4, tok=tj)[1], req('GET', '/api/collections/foe_fights/records', tok=tj)[1]]))
was = so()
for what, r in (('its whole order', put4(P, [J, G, K], 1)), ('one row with a typed number', put4(P, [dict(J, y=Y)])), ('no rows', put4(P, [])), ('the same as a New fight not answered yet', put4(P, [J], **{'from': [5]})), ('goon of an older break', put4(P, [J, G, K], 1, goon=W - 1)), ('goon that is no time', put4(P, [J], goon=True))):
    check('…a device that slept sends ' + what + ': 409, it is over, and nothing changes', over(r, W) and so() == was and pub(tk, T4) == {}, [r, so()])
r1, r2, r3 = put4(Q, [J]), end4(Q), req('POST', '/api/tables/turns', {'table': T4, 'turns': None}, ti); r4 = req('POST', '/api/tables/turns', {'table': T4, 'turns': {'since': Q, 'round': 1, 'cur': 0, 'list': [{'n': 'Pip', 't': 1}]}}, ti)
check('…an order or an End of an older fight, also from an old page, leaves it alone', over(r1, W) and over(r2, W) and over(r4, W) and so() == was and pub(tk, T4) == {}, [r1, r2, r3, r4, so()])
OLD = P - 9 * 86400000; r5, r6 = put4(OLD, [J, G], 1, goon=W - 5, **{'from': [5]}), end4(Q, **{'from': [5]}); check('…nor does an unsent Go on, New fight or End of an older fight that never knew of it', over(r5, W) and over(r6, W) and so() == was and pub(tk, T4) == {}, [r5, r6, so()])
r = put4(P, [J, G, K], 1, tok=tj, goon=W); check('…a player can\'t go on with it', r[0] == 404 and so() == was, r)
s, r = put4(P, [J, G, K], 1, dm={'kept': W}, goon=W, **{'from': [P]}); A4 = r['turns']['at']; g = dmget(tk, T4)[1]
check('Go on: the same fight runs, in round 3, and the order says that it was kept', s == 200 and pub(tk, T4)['since'] == P and pub(tk, T4)['round'] == 3 and pub(tk, T4)['cur'] == 1 and g.get('kept') == W and 'paused' not in g and 'kept' not in json.dumps(pub(tk, T4)), [r, g])
r = put4(P, [J], base=A4); check('…a page from before sends it without its rows: 400, nothing changes', r[0] == 400 and len(so()['list']) == 3, [r, so()])
s, r = step(1, A4, ti, T4); A4 = r['turns']['at']; check('…the board\'s step moves it and keeps the mark', s == 200 and so().get('kept') == W and r['turns']['cur'] == 2, [r, so()])
r1 = put4(Q, [], rnd=1, **{'from': [P]}); check('New fight after Go on: taken', r1[0] == 200 and pub(tk, T4)['since'] == Q, r1)
r2 = put4(P, [J, G, K], 1, dm={'kept': W}, goon=W, **{'from': [P]}); check('Go on after a New fight on another screen: refused, the new one stays', no(r2) and r2[1]['turns']['since'] == Q and pub(tk, T4)['since'] == Q, r2)
end4(Q); check('End fight: nothing is paused', dmget(ti, T4)[1] == {} and so() is None, [dmget(ti, T4), so()])
put4(P, [J, G, K], 1, **{'from': [Q]}); W = pause(); s, r = end4(P); check('End of the paused fight itself: taken', s == 200 and pub(tk, T4).get('of') == P and dmget(ti, T4)[1] == {}, r)
put4(P, [J, G, K], dm=LONG, **{'from': [P]}, undo=5); pause(); check('an order too long to keep: nothing to go on with, and the leftover goes', dmget(ti, T4)[1] == {} and so() is None, [dmget(ti, T4), so()])
put4(P, [J, G, K], 1, **{'from': []}); pause(); N = int(time.time() * 1000); s, r = put4(N, [], rnd=1, **{'from': []})
check('a New fight pressed just now on a device that never heard of the paused one: taken', s == 200 and pub(tk, T4)['since'] == N, r); end4(N)
# who leaves goes from a paused order, never from a running one
put4(P, [J, G, K], 0, **{'from': [N]}); req('DELETE', '/api/collections/characters/records/' + cj['id'], tok=tj); check('a player leaves a running fight: its stored order is as it was', len(so()['list']) == 3, so())
pause(); g = dmget(ti, T4)[1].get('paused') or {}; check('…paused after that: that row is gone, and the turn is on the next one', [x['n'] for x in so()['list']] == ['Goblin', 'Corin'] and so()['cur'] == 0 and g.get('key') == 'm:goblin', [so(), g])
cj = mk(tj, ij, 900000002); req('POST', '/api/tables/join', {'code': m['code'], 'character': cj['id']}, tj); J = dict(J, k='c:' + cj['id'], c=cj['id'])
s, r = put4(P, [J, G, K], 0, goon=so()['at']); pause(); n0 = len((so() or {}).get('list', [])); req('DELETE', '/api/collections/characters/records/' + cj['id'], tok=tj)
check('a character is deleted while the fight is paused: its row goes at once', s == 200 and n0 == 3 and [x['n'] for x in so()['list']] == ['Goblin', 'Corin'] and cj['id'] not in json.dumps(so()), [n0, so()])

# ── the migration (1765760000), on a copy of the database: orders paused before #1234 ──
import shutil, sqlite3, subprocess, tempfile
W0 = os.environ.get('PB_WORK') or '/home/claude/pbtest'; BIN = next((b for b in (os.environ.get('PB_BIN'), W0 + '/pocketbase', '/home/claude/pbbin/pocketbase') if b and os.path.exists(b)), '')
tmp = tempfile.mkdtemp(prefix='paused')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ('auxiliary.db', 'data.db'):
        a, b = sqlite3.connect(W0 + '/pb_data/' + db), sqlite3.connect(tmp + '/pb_data/' + db); a.backup(b); a.close()
    gone = {'k': 'c:goneaway0000001', 'n': 'Gone', 't': 20, 'c': 'goneaway0000001'}; old4 = {'since': P, 'round': 2, 'cur': 1, 'at': 5, 'full': True, 'list': [gone, G, K]}
    row = lambda t: b.execute('SELECT id FROM foe_fights WHERE `table` = ?', (t,)).fetchone()[0]
    F4, F1 = row(T4), row(T); b.execute('UPDATE foe_fights SET turns_dm = ? WHERE id = ?', (json.dumps(old4), F4)); b.execute("UPDATE tables SET turns = 'null' WHERE id = ?", (T4,))
    b.execute('UPDATE foe_fights SET turns_dm = ? WHERE id = ?', (json.dumps(old4), F1)); b.execute('UPDATE tables SET turns = ? WHERE id = ?', (json.dumps({'since': P, 'round': 2, 'cur': 0, 'at': 5, 'list': []}), T)); b.commit(); b.close()
    mig = lambda *x: subprocess.run([BIN, 'migrate', *x, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + W0 + '/pb_migrations'], input='y\n', capture_output=True, text=True, timeout=120)
    b = sqlite3.connect(tmp + '/pb_data/data.db'); b.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765760000_paused_orders.js'"); b.commit(); b.close()   # (down takes the newest applied one)
    d1, u1 = mig('down', '1'), mig('up'); b = sqlite3.connect(tmp + '/pb_data/data.db'); rd = lambda i: json.loads(b.execute('SELECT turns_dm FROM foe_fights WHERE id = ?', (i,)).fetchone()[0])
    x, y = rd(F4), rd(F1); b.close()
    check('the migration: who left goes from a paused order, the turn stays on the goblin; a fight that runs is left alone', d1.returncode == 0 and u1.returncode == 0 and [i['n'] for i in x['list']] == ['Goblin', 'Corin'] and x['cur'] == 0 and x['round'] == 2 and y == old4, [d1.stdout[-300:], u1.stdout[-300:], u1.stderr[-300:], x, y])
finally: shutil.rmtree(tmp, ignore_errors=True)

sys.exit(0 if all_ok() else 1)
