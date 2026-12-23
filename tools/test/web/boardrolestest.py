# Server test of map mode roles (#292): the co-DM, the central screen ("DM light") and the spectator board. The roles
# table is decided (the project doc claude/map-mode-parity.md, "Roles", Menno 19 Nov 16:47); this pins each of its rules
# against the routes and the records API (server/pb_hooks/board_hooks.js dmLike, access, makeLink, join, joinWait,
# allowScreen; board.pb.js; foes.pb.js; table.pb.js /api/tables/codm; server/board_maps.go tabletGate;
# server/realtime_guard.go; pb_migrations/1764900000_board_roles.js).
# Why: a central screen sits face up on the table and a spectator board goes out on a stream, so neither may ever
# show what players shouldn't see (a Hidden enemy, fog, enemy numbers, the DM's journal, scene notes, hidden maps), and
# a leaked code alone must get nobody in. The co-DM runs the board with the DM but can't remove the DM.
# Uses a code table and its own accounts (brd, bra, brb, brc, bro). The page side (the Allow card, the spectator
# layout): tools/test/web/e2e-boardroles.js.
# Run against a fresh local server: python3 tools/test/web/boardrolestest.py [server URL], or bash tools/verify.sh boardrolestest
import os, random
import json, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, _su, user, check, jpeg, b36, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its uploads and code tries don't share 127.0.0.1's allowances with the other board tests (#341, #351)
req = functools.partial(_http.req, xff=ADDR)

def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(1000, 600) + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
class Live:   # a minimal PocketBase realtime client (server-sent events)
    def __init__(self, tok, topics):
        self.events = []
        self.r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream', 'X-Forwarded-For': ADDR}), timeout=60)
        cid = None
        while cid is None:
            line = self.r.readline().decode()
            if line.startswith('data:'): cid = json.loads(line[5:])['clientId']
        self.sub = req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': topics}, tok)[0]
        threading.Thread(target=self._read, daemon=True).start()
    def _read(self):
        try:
            for line in self.r:
                line = line.decode()
                if line.startswith('data:'): self.events.append(json.loads(line[5:]))
        except Exception: pass
    def got(self, pred, secs=1.5):
        t = time.time()
        while time.time() - t < secs:
            if any(pred(e) for e in self.events): return True
            time.sleep(0.05)
        return False

# the suite's earlier board tests use this address's board calls: saving the rate limits unchanged resets the counters
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
mk = lambda tok, owner, ddb, vis='private': req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': vis}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (tc, ic), (to, io_) = [user('br' + x) for x in ('d', 'a', 'b', 'c', 'o')]
ca, cb, cc = mk(ta, ia, 900000002), mk(tb, ib, 900000001, 'party'), mk(tc, ic, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Roles night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
s1, _ = upmap(T, td); s2, _ = upmap(T, td)
MAPS = req('GET', '/api/collections/board_maps/records?sort=order&filter=' + urllib.parse.quote('board="%s"' % BID), tok=td)[1]['items']
MID, HIDDEN_MAP = (MAPS[0]['id'], MAPS[1]['id']) if len(MAPS) == 2 else ('', '')
lay({'maps': [{'id': HIDDEN_MAP, 'hidden': True}]})
# the fight: a goblin everyone sees, an ogre the DM has Hidden, a lurker that will stand under fog
fight = {'types': {'gob1': {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}}, 'num': {}, 'lair': False,
         'copies': [{'id': 'rlgob', 't': 'gob1', 'name': 'Goblin 1', 'max': 20, 'hp': 20},
                    {'id': 'rlogre', 't': 'gob1', 'name': 'Secret Ogre', 'max': 59, 'hp': 59, 'vis': 'h'},
                    {'id': 'rllurk', 't': 'gob1', 'name': 'Lurker', 'max': 30, 'hp': 30}],
         'init': {}}
s, FR = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td); FID = (FR or {}).get('id', '')
lay({'place': [{'k': 'f', 'id': 'rlgob', 'x': 7, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'rllurk', 'x': 1, 'y': 1, 'sz': 1, 'sp': 6},
               {'k': 'c', 'id': ca['id'], 'x': 5, 'y': 3}, {'k': 'c', 'id': cb['id'], 'x': 6, 'y': 3}]})
# fog over the left 300 px of the map, where the lurker stands (cells of 8 px: 125 × 75 on a 1000 × 600 map, board_fog.js)
CW, CH, C = 125, 75, 8
def enc(f):
    runs, on, k = [], 0, 0
    for cy in range(CH):
        for cx in range(CW):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(r) for r in runs)
s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {MID: enc(lambda cx, cy: cx * C < 300)}}, td)
check('set-up: a code table, a DM, three seated players, two maps (one hidden), a fight (one Hidden enemy, one under fog)',
      BID and MID and HIDDEN_MAP and FID and s == 200 and 'rllurk' in json.dumps(r.get('fogged')), [BID, MAPS, FID, s, r.get('fogged')])
# what never reaches a screen: a DM journal note and a scene's DM notes
req('POST', '/api/journal', {'table': T, 'op': 'add', 'text': 'JOURNAL-SECRET the ogre is the mayor'}, td)
req('POST', '/api/board/scene', {'table': T, 'op': 'save', 'name': 'Cellar', 'notes': 'SCENE-SECRET trapdoor under the rug'}, td)
s, r = req('POST', '/api/board/handout', {'table': T, 'op': 'note', 'title': 'Map of the cellar', 'note': 'A trapdoor'}, td)
HO = ((req('GET', '/api/collections/board_handouts/records?filter=' + urllib.parse.quote('table="%s"' % T), tok=_su())[1] or {}).get('items') or [{}])[0].get('id', '')
SECRETS = ['rlogre', 'Secret Ogre', 'rllurk', 'Lurker', 'JOURNAL-SECRET', 'SCENE-SECRET', HIDDEN_MAP, '"hp": 20', '"max": 20', '"ac"']

def wait_for(ticket, tok=None):
    return req('POST', '/api/board/join/wait', {'wait': ticket})
def waiting_ids(tok):
    r = req('POST', '/api/board/link/status', {'table': T}, tok)[1] or {}
    return [w['id'] for l in r.get('links', []) for w in l.get('waiting', [])] + [w['id'] for w in r.get('waiting', [])]

# ── Central screen sign-in: the code plus Allow ─────────────────────────────────────────────────────────────────
s, LA = req('POST', '/api/board/link', {'table': T}, ta); check('a seated player opens a board link for a screen', s == 200 and len(LA.get('code', '')) == 8, LA)
s, J = req('POST', '/api/board/join', {'code': LA['code']})
check('the right code alone gives no session: the screen waits (a leaked code gets nothing)', s == 200 and J.get('wait') and 'token' not in J, J)
check('…and asking again: still waiting', wait_for(J['wait'])[1] == {'waiting': True})
W1 = waiting_ids(ta); check('the host sees the waiting screen (its id, nothing about it)', len(W1) == 1, W1)
for who, tok in [('an outsider', to), ('another seated player who isn\'t its host', tb)]:
    s, _ = req('POST', '/api/board/link/allow', {'table': T, 'screen': W1[0], 'ok': True}, tok); check('%s can\'t Allow it (404)' % who, s == 404, s)
s, _ = req('POST', '/api/board/link/allow', {'table': T, 'screen': W1[0], 'ok': False}, ta); check('the host taps Deny', s == 200, s)
s, d = wait_for(J['wait']); check('…the screen is turned away (400) with no session', s == 400 and 'token' not in json.dumps(d), d)
s, J = req('POST', '/api/board/join', {'code': LA['code']}); W1 = waiting_ids(td)
check('the DM sees a player\'s waiting screen too', len(W1) == 1, W1)
s, _ = req('POST', '/api/board/link/allow', {'table': T, 'screen': W1[0], 'ok': True}, td); check('…and taps Allow', s == 200, s)
s, JS = wait_for(J['wait']); SCR = JS.get('token') if isinstance(JS, dict) else None
check('the screen gets its session (12 h at most), kind: a central screen', s == 200 and SCR and JS.get('kind') == '', JS)
check('…once: the ticket doesn\'t fetch a second session', wait_for(J['wait'])[0] == 400)
s, _ = req('POST', '/api/board/join', {'code': LA['code']}); check('one screen a link: the code lets no second screen in', s == 400, s)
s, r = req('POST', '/api/board/open', {'table': T}, SCR); check('the screen opens the board, its role "screen"', s == 200 and r.get('role') == 'screen', [s, r.get('role')])

# several screens: one link each, ended one by one
s, LD = req('POST', '/api/board/link', {'table': T}, td); s, J2 = req('POST', '/api/board/join', {'code': LD['code']})
req('POST', '/api/board/link/allow', {'table': T, 'screen': waiting_ids(td)[0], 'ok': True}, td); SCR2 = wait_for(J2['wait'])[1].get('token')
s, LD2 = req('POST', '/api/board/link', {'table': T}, td); s, J3 = req('POST', '/api/board/join', {'code': LD2['code']})
req('POST', '/api/board/link/allow', {'table': T, 'screen': waiting_ids(td)[0], 'ok': True}, td); SCR3 = wait_for(J3['wait'])[1].get('token')
board = lambda tok: req('GET', '/api/collections/boards/records/' + BID, tok=tok)
check('the DM sets up two screens of their own, one link each', SCR2 and SCR3 and board(SCR2)[0] == 200 and board(SCR3)[0] == 200)
s, _ = req('POST', '/api/board/link/end', {'table': T, 'link': LD['id']}, td)
check('…ending one link ends that screen only', s == 200 and board(SCR2)[0] in (401, 403, 404) and board(SCR3)[0] == 200, [s, board(SCR2)[0], board(SCR3)[0]])

# ── What the central screen may do (the roles table) ────────────────────────────────────────────────────────────
S = SCR
s, r = req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 6, 'y': 4}, S); check('screen: moves any token', s == 200, r)
s, r = req('POST', '/api/board/name', {'table': T, 'id': ca['id'], 'n': 'Pip the Bold'}, S); check('screen: renames a character token', s == 200, r)
s, r = req('POST', '/api/board/name', {'table': T, 'id': 'rlgob', 'n': 'Gobbo'}, S); check('screen: …not an enemy (the DM\'s names, 400)', s == 400, r)
s, r = req('POST', '/api/board/cover', {'table': T, 'op': 'place', 'cover': {'sh': 'rect', 'x': 2, 'y': 2, 'w': 2, 'h': 1, 'col': 'night'}}, S)
CV = ((r or {}).get('board') or {}).get('covers', [{}])[-1].get('id', '') if s == 200 else ''
check('screen: places a cover shape', s == 200 and CV, r)
s, r = req('POST', '/api/board/cover', {'table': T, 'op': 'move', 'id': CV, 'x': 3, 'y': 2}, S); check('screen: …moves it', s == 200, r)
s, r = req('POST', '/api/board/cover', {'table': T, 'op': 'remove', 'id': CV}, S); check('screen: …removes it', s == 200, r)
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': {'sp': 'Web', 'by': 'dm', 'sh': 'cube', 'a': 2, 'x': 8, 'y': 4}}, td)
FX = ((r or {}).get('board') or {}).get('fx', [{}])[-1].get('id', '') if s == 200 else ''
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'remove', 'id': FX}, S); check('screen: removes any spell area', s == 200 and not any(f.get('id') == FX for f in r['board']['fx']), r)
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': {'sp': 'Web', 'by': ca['id'], 'sh': 'cube', 'a': 2, 'x': 8, 'y': 4}}, S); check('screen: …casts none (400)', s == 400, r)
# while a shown map has fog the screen moves neither grid nor maps: either slides the fog off the lurker (#389)
s, r = lay({'grid': {'sq': 90, 'ox': 0, 'oy': 0, 'show': True}}, S); check('screen: fog on, its grid change is refused (#389)', s == 400, [s, r])
s, r = lay({'maps': [{'id': MID, 'x': 10, 'y': 0}]}, S); check('screen: fog on, …and its map move', s == 400, [s, r])
FOG = enc(lambda cx, cy: cx * C < 300); req('POST', '/api/board/fog', {'table': T, 'fog': {MID: ''}}, td)   # the DM clears it for a moment
s, r = lay({'grid': {'sq': 90, 'ox': 0, 'oy': 0, 'show': True}}, S); check('screen: changes the grid', s == 200 and r['board']['grid']['sq'] == 90, r)
check('screen: …its answer has no fog list and no hidden map', s == 200 and 'fogged' not in r and HIDDEN_MAP not in json.dumps(r), r)
s, r = lay({'maps': [{'id': MID, 'x': 10, 'y': 0}]}, S); check('screen: moves a map it sees', s == 200, r)
s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {MID: FOG}}, td)
check('…the DM paints the fog back: the lurker is under it again', s == 200 and 'rllurk' in json.dumps(r.get('fogged')), r.get('fogged'))
for what, body in [('hide a map', {'maps': [{'id': MID, 'hidden': True}]}), ('move the hidden map', {'maps': [{'id': HIDDEN_MAP, 'x': 5}]}),
                   ('lock the board', {'locked': True}), ('place an enemy', {'place': [{'k': 'f', 'id': 'rlgob', 'x': 2, 'y': 2}]})]:
    s, r = lay(body, S); check('screen: can\'t %s' % what, s in (400, 404), [s, r])
s, r = req('POST', '/api/board/foehp', {'table': T, 'id': 'rlgob', 'delta': 6}, S)
check('screen: damages a seen enemy, and the answer carries no numbers', s == 200 and r == {'ok': True}, [s, r])
gob = next((c for c in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fight']['copies'] if c['id'] == 'rlgob'), {})
check('…the DM\'s fight has it (20 → 14)', gob.get('hp') == 14, gob)
s, r = req('POST', '/api/board/foehp', {'table': T, 'id': 'rlgob', 'delta': -3}, S); check('screen: …and heals it', s == 200, r)
for what, cid in [('the Hidden ogre', 'rlogre'), ('the lurker under fog', 'rllurk'), ('an enemy that isn\'t there', 'nobody')]:
    s, r = req('POST', '/api/board/foehp', {'table': T, 'id': cid, 'delta': 5}, S); check('screen: can\'t touch %s (400, as a gone one)' % what, s == 400, [s, r])
ogre = next((c for c in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fight']['copies'] if c['id'] == 'rlogre'), {})
check('…the ogre\'s HP is untouched', ogre.get('hp') == 59, ogre)
for what, method, path, body in [
        ('a character\'s HP', 'POST', '/api/board/hp', {'table': T, 'character': ca['id'], 'delta': -1}),
        ('enemy visibility (the fight)', 'POST', '/api/foes/fight', {'table': T, 'fight': fight}),
        ('fog', 'POST', '/api/board/fog', {'table': T, 'fog': {MID: ''}}),
        ('the DM\'s fight', 'GET', '/api/foes/fight?table=' + T, None),
        ('a new board link', 'POST', '/api/board/link', {'table': T}),
        ('ending links', 'POST', '/api/board/link/end', {'table': T}),
        ('Allow', 'POST', '/api/board/link/allow', {'table': T, 'screen': 'x', 'ok': True}),
        ('the seats', 'POST', '/api/tables/kick', {'table': T, 'character': cb['id']}),
        ('naming a co-DM', 'POST', '/api/tables/codm', {'table': T, 'character': cb['id']}),
        ('a roll', 'POST', '/api/roll', {'table': T, 'dice': [{'s': 20, 'n': 1}]})]:
    s, _ = req(method, path, body, S); check('screen: no %s (refused)' % what, s in (401, 403, 404), s)
req('POST', '/api/board/layout', {'table': T, 'locked': True}, td)
s, _ = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 4, 'y': 4}, S); check('screen: locked, it moves nothing', s == 400, s)
s, _ = req('POST', '/api/board/cover', {'table': T, 'op': 'place', 'cover': {'sh': 'rect', 'x': 2, 'y': 2, 'w': 1, 'h': 1, 'col': 'night'}}, S); check('screen: …nor places cover', s == 400, s)
req('POST', '/api/board/layout', {'table': T, 'locked': False}, td)

def no_secrets(who, tok):
    s, r = req('POST', '/api/board/open', {'table': T}, tok); raw = json.dumps(r)
    check('%s: the board it opens holds no Hidden enemy, fogged enemy, enemy numbers, hidden map, journal or scene note' % who,
          s == 200 and 'fogged' not in r and not [x for x in SECRETS if x in raw], [s, [x for x in SECRETS if x in raw]])
    s, r = board(tok); check('%s: …nor the board record' % who, s == 200 and not [x for x in SECRETS if x in json.dumps(r)], [x for x in SECRETS if x in json.dumps(r)])
    s, r = req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=tok)
    check('%s: …sees the shown map only' % who, s == 200 and [x['id'] for x in r['items']] == [MID], r)
    for coll in ['foe_fights', 'dm_journal', 'board_scenes', 'characters', 'notes', 'foe_types']:
        s, r = req('GET', '/api/collections/%s/records' % coll, tok=tok); check('%s: no %s (403)' % (who, coll), s == 403 or (s == 200 and not r.get('items')), [s, r])
    if FID:
        s, _ = req('GET', '/api/collections/foe_fights/records/' + FID, tok=tok); check('%s: …not the fight by its id' % who, s in (403, 404), s)
    s, r = req('POST', '/api/journal', {'table': T, 'op': 'list'}, tok); check('%s: …not the journal route' % who, s in (401, 403, 404), s)
    s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'list'}, tok); check('%s: …nor the scenes route' % who, s in (401, 403, 404), s)
no_secrets('screen', S)

# ── Spectator: a view-only board for a stream ─────────────────────────────────────────────────────────────────
s, _ = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, ta); check('a player can\'t open a spectator board (404)', s == 404, s)
s, LS = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); check('the DM opens one', s == 200 and LS.get('kind') == 'spectator', LS)
s, JW = req('POST', '/api/board/join', {'code': LS['code']}); check('…it waits for Allow like a screen', s == 200 and JW.get('wait') and JW.get('kind') == 'spectator', JW)
req('POST', '/api/board/link/allow', {'table': T, 'screen': waiting_ids(td)[0], 'ok': True}, td)
s, JS = wait_for(JW['wait']); SP = JS.get('token') if isinstance(JS, dict) else None
check('…and comes in as a spectator', s == 200 and SP and JS.get('kind') == 'spectator', JS)
s, r = req('POST', '/api/board/open', {'table': T}, SP); check('spectator: opens the board, its role "spectator"', s == 200 and r.get('role') == 'spectator', [s, r.get('role')])
# #1050: a device without an account reads distances in the units of whoever opened its link; empty counts as imperial (#969)
check('spectator: its host\'s units (the DM), imperial when none is chosen', r.get('units') == 'imperial', r.get('units'))
req('PATCH', '/api/collections/users/records/' + idd, {'units': 'metric'}, td)
s, r = req('POST', '/api/board/open', {'table': T}, SP); check('…metric once the DM\'s account is', r.get('units') == 'metric', r.get('units'))
check('…and nothing else of the DM\'s account', not any(k in json.dumps(r) for k in ('email', 'username')), sorted(r))
s, r = req('POST', '/api/board/open', {'table': T}, SCR); check('…the central screen a player opened keeps that player\'s units: imperial, not the DM\'s', s == 200 and r.get('units') == 'imperial', [s, r.get('units') if isinstance(r, dict) else r])
s, r = req('POST', '/api/board/open', {'table': T}, ta); check('a player\'s answer has no units (their own account says)', s == 200 and 'units' not in r, sorted(r))
req('PATCH', '/api/collections/users/records/' + idd, {'units': 'imperial'}, td)
for what, body, path in [('move', {'id': ca['id'], 'x': 2, 'y': 2}, '/api/board/move'), ('undo', {}, '/api/board/undo'), ('redo', {}, '/api/board/redo'),
                         ('cover', {'op': 'place', 'cover': {'sh': 'rect', 'x': 2, 'y': 2, 'w': 1, 'h': 1, 'col': 'night'}}, '/api/board/cover'),
                         ('rename', {'id': ca['id'], 'n': 'X'}, '/api/board/name'), ('spell areas', {'op': 'remove', 'id': 'x'}, '/api/board/fx'),
                         ('grid', {'grid': {'sq': 80, 'ox': 0, 'oy': 0, 'show': True}}, '/api/board/layout'), ('enemy HP', {'id': 'rlgob', 'delta': 1}, '/api/board/foehp'),
                         ('ping', {'k': 'ping', 'x': 1, 'y': 1}, '/api/board/live'), ('saves', {'op': 'end'}, '/api/board/saves')]:
    s, _ = req('POST', path, dict({'table': T}, **body), SP); check('spectator: no %s (refused)' % what, s in (401, 403, 404), s)
no_secrets('spectator', SP)
# live updates: the board's own topics only, never the fight or a sheet (dropped by server/realtime_guard.go)
lv = Live(SP, ['boards/' + BID, 'foe_fights/' + FID])
lvd = Live(td, ['foe_fights/' + FID])   # (both are subscribed once Live returns: its POST /api/realtime answered)
fight['copies'][0]['hp'] = 13; req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 7, 'y': 4}, td)   # and a token moves: the board changes
check('the DM\'s own page gets the fight\'s live update', lvd.got(lambda e: (e.get('record') or {}).get('id') == FID))
check('spectator: the board\'s live update arrives', lv.got(lambda e: (e.get('record') or {}).get('id') == BID))
check('spectator: …the fight\'s never does', not lv.got(lambda e: (e.get('record') or {}).get('id') == FID, 0.8))

# ── The co-DM ──────────────────────────────────────────────────────────────────────────────────────────────
for who, tok, body, want in [('a player', tb, {'character': cc['id']}, 404), ('an outsider', to, {'character': cc['id']}, 404),
                             ('the DM, an unseated character', td, {'character': 'nosuchcharact1'}, 400)]:
    s, _ = req('POST', '/api/tables/codm', dict({'table': T}, **body), tok); check('%s can\'t name a co-DM (%d)' % (who, want), s == want, s)
s, r = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td); check('the DM names Brin\'s player co-DM', s == 200, r)
mine = next((t for t in req('GET', '/api/tables', tok=tc)[1]['tables'] if t['id'] == T), {})
check('…the co-DM\'s table list says so', mine.get('codm') is True, mine)
check('…and everyone sees who it is (the seat marked co)', any(m.get('co') and m['character'] == cc['id'] for m in next(t for t in req('GET', '/api/tables', tok=ta)[1]['tables'] if t['id'] == T)['members']))
s, r = req('POST', '/api/board/open', {'table': T}, tc); check('co-DM: opens the board as the DM does (role codm, the fogged enemies too)', s == 200 and r.get('role') == 'codm' and 'rllurk' in json.dumps(r.get('fogged')), [s, r.get('role')])
# a stale party summary (#777, #545's nit): only the DM's or co-DM's open puts it right, and an open with nothing stale writes nothing
def brec(): return req('GET', '/api/collections/boards/records/' + BID, tok=_su())[1]
def spoil(): req('PATCH', '/api/collections/boards/records/' + BID, {'party': [{'id': ca['id'], 'n': 'Stale', 'hp': 999, 'max': 999}]}, _su())
spoil()
for who, tok in [('a player', ta), ('the screen', SCR), ('the spectator', SP)]:
    req('POST', '/api/board/open', {'table': T}, tok); check('%s\'s open leaves a stale party as it is (only reads)' % who, brec()['party'][0].get('hp') == 999)
s, r = req('POST', '/api/board/open', {'table': T}, tc); b1 = brec()
check('the co-DM\'s open puts a stale party right (the answer too)', s == 200 and all(x.get('hp') != 999 for x in b1['party']) and len(b1['party']) >= 2 and all(x.get('hp') != 999 for x in r['board']['party']), b1['party'])
req('POST', '/api/board/open', {'table': T}, td)   # updated has milliseconds: any write shows
check('…the DM\'s open after it, nothing stale: no write', brec()['updated'] == b1['updated'])
spoil(); req('POST', '/api/board/open', {'table': T}, td); check('the DM\'s open puts it right too', all(x.get('hp') != 999 for x in brec()['party']))
s, r = req('GET', '/api/foes/fight?table=' + T, tok=tc); check('co-DM: reads the fight, numbers and all', s == 200 and any(c['id'] == 'rlogre' and c['hp'] == 59 for c in r['fight']['copies']), [s, r])
s, r = req('GET', '/api/collections/foe_fights/records/' + FID, tok=tc); check('co-DM: …through the records API too (its live updates)', s == 200, s)
s, r = req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=tc); check('co-DM: sees the hidden map', s == 200 and HIDDEN_MAP in [x['id'] for x in r['items']], r)
s, r = lay({'locked': True}, tc); check('co-DM: locks the board', s == 200 and r['board']['locked'], r)
s, r = req('POST', '/api/board/move', {'table': T, 'id': 'rlgob', 'x': 8, 'y': 2}, tc); check('co-DM: moves anything while locked', s == 200, r)
s, r = lay({'locked': False}, tc)
fight['copies'][0]['vis'] = 'n'; s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, tc)
check('co-DM: sets an enemy\'s visibility (the fight)', s == 200, r)
check('…the fight record stays the DM\'s', req('GET', '/api/collections/foe_fights/records/' + FID, tok=td)[1].get('dm') == idd)
s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {MID: enc(lambda cx, cy: cx * C < 300)}}, tc); check('co-DM: paints fog', s == 200, [s, r])
s, _ = upmap(T, tc); check('co-DM: uploads a map', s == 200, s)
s, r = req('POST', '/api/board/hp', {'table': T, 'character': ca['id'], 'delta': -1}, tc); check('co-DM: changes a player\'s HP from the board', s in (200, 400) and s != 404, [s, r])
s, LCO = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, tc); check('co-DM: opens a spectator board', s == 200, LCO)
s, _ = req('POST', '/api/board/link/end', {'table': T, 'link': LA['id']}, tc); check('co-DM: ends a player\'s screen link', s == 200 and board(SCR)[0] in (401, 403, 404), s)
for who, body in [('unname themself', {'character': ''}), ('name another co-DM', {'character': cb['id']})]:
    s, _ = req('POST', '/api/tables/codm', dict({'table': T}, **body), tc); check('co-DM: can\'t %s (404)' % who, s == 404, s)
s, _ = req('POST', '/api/dm/leave', {'table': T}, tc)
tab = req('GET', '/api/collections/tables/records/' + T, tok=_su())[1]
check('co-DM: can\'t remove the DM (404, the DM stays)', s == 404 and tab.get('dm') == idd and tab.get('codm') == ic, [s, tab.get('dm'), tab.get('codm')])
s, r = req('POST', '/api/journal', {'table': T, 'op': 'list'}, tc); check('co-DM: not the DM\'s journal', s == 404 or 'JOURNAL-SECRET' not in json.dumps(r), [s, r])
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'list'}, tc); check('co-DM: …nor the DM\'s scenes', s == 404 or 'SCENE-SECRET' not in json.dumps(r), [s, r])
s, r = req('POST', '/api/board/handout', {'table': T, 'op': 'remove', 'id': HO or 'x' * 15}, tc); check('co-DM: can\'t remove the DM\'s handout (404, the handouts set-up stays the DM\'s)', s == 404, [s, r])
s, r = req('POST', '/api/board/sticker', {'table': T, 'op': 'list'}, tc); check('co-DM: …nor reach the DM\'s stickers (404)', s == 404, [s, r])
s, r = req('POST', '/api/board/layout', {'table': T, 'locked': True}, tb); check('a plain player still can\'t lock (404)', s == 404, s)

# the co-DM leaves the table: no longer co-DM. A new DM: no co-DM.
mem = req('GET', '/api/collections/memberships/records?filter=' + urllib.parse.quote('character="%s"' % cc['id']), tok=_su())[1]['items'][0]
req('DELETE', '/api/collections/memberships/records/' + mem['id'], tok=_su())
check('the co-DM leaves the table: the table has no co-DM', not req('GET', '/api/collections/tables/records/' + T, tok=_su())[1].get('codm'))
s, _ = req('POST', '/api/board/layout', {'table': T, 'locked': True}, tc); check('…and they can\'t lock the board any more (404)', s == 404, s)
# even if the table still named them (the hook failed): the read rules and the map routes ask for a seat too
req('PATCH', '/api/collections/tables/records/' + T, {'codm': ic}, _su())
s, _ = req('GET', '/api/collections/foe_fights/records/' + FID, tok=tc); check('a co-DM with no seat (named, but gone): no fight (404)', s == 404, s)
s, r = req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=tc); check('…no hidden map', s == 200 and HIDDEN_MAP not in json.dumps(r), r)
s, _ = upmap(T, tc); check('…no map upload (404)', s == 404, s)
s, _ = req('POST', '/api/board/open', {'table': T}, tc); check('…no board (404)', s == 404, s)
req('PATCH', '/api/collections/tables/records/' + T, {'codm': ''}, _su())
req('POST', '/api/tables/codm', {'table': T, 'character': cb['id']}, td)
check('(the DM names Corwin\'s player)', req('GET', '/api/collections/tables/records/' + T, tok=_su())[1].get('codm') == ib)
req('PATCH', '/api/collections/tables/records/' + T, {'dm': io_}, _su())
check('the table gets a new DM: the old co-DM is no co-DM', not req('GET', '/api/collections/tables/records/' + T, tok=_su())[1].get('codm'))
s, _ = req('POST', '/api/board/layout', {'table': T, 'locked': True}, tb); check('…and can\'t lock the board (404)', s == 404, s)

print('\nALL PASS' if all_ok() else '\nSOME FAILED'); sys.exit(0 if all_ok() else 1)
