# Server test of vision memory (#939 G6; server/pb_hooks/board_fog.js nextSeen, keepSeen, board_hooks.js revealStep and
# syncFoes, pb_migrations/1765330000_board_seen.js; the project doc claude/vtt-gaps-spec.md, Menno 17 Dec Q5 A).
# Why: on maps with "Reveal around heroes" on, cells the heroes saw before but don't see now go dim, and an enemy
# there is hidden from players like under fog. So the dim cells must follow the heroes (a walk, a door closed and
# opened), an enemy in one must leave every player's board but stay on the DM's, a hero standing still must keep what
# it sees clear, a scene must keep them, fog painted back wins, and switching reveal off ends them. Each check fails
# without its rule.
# Run: python3 tools/test/web/boardseentest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys, json, subprocess, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
from _http import B, req, _su, user, check, jpeg, all_ok   # the shared test helpers (#534)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))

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
(td, idd), (ta, ia), (tb, ib) = user('bsnd'), user('bsna'), user('bsnb')
ka, cb = mk(ta, ia, 900000003), mk(tb, ib, 900000001)   # Kestra, Corwin (darkvision off on the map, so only the radius counts)
s, m = req('POST', '/api/tables', {'name': 'Vision test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ka), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
fogs = lambda body, tok=td: req('POST', '/api/board/fog', {'table': T, 'fog': body}, tok)
rev = lambda body, tok=td: req('POST', '/api/board/fog', {'table': T, 'reveal': body}, tok)
move = lambda tok, tid, x, y: req('POST', '/api/board/move', {'table': T, 'id': tid, 'x': x, 'y': y}, tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td, jpeg(W, H))
MAPS = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items']
MID = MAPS[0]['id'] if MAPS else ''
board = lambda tok=tb: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1]
def dim_at(seen, sx, sy):   # whether the cell under the middle of square (sx, sy) is dim (seen before, not now)
    s = (seen or {}).get(MID)
    return bool(s) and decode(s)[int((sy + .5) * 100 // C) * CW + int((sx + .5) * 100 // C)] == 1
foes = lambda tok=tb: {t['id'] for t in board(tok)['tokens'] if t['k'] == 'f'}
dm_fogged = lambda: {t['id'] for t in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged']['t']}
check('set-up: a board with a 3000 × 1500 map, Kestra and Corwin seated', BID and MID and MAPS[0]['w'] == W, [BID, MAPS])
check('a board from before holds no dim cells (seen empty)', not (board().get('seen') or {}), board().get('seen'))

gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'init': {},
         'copies': [{'id': 'snnear', 't': 'gob1', 'name': 'Nearby', 'max': 7, 'hp': 7}, {'id': 'snroom', 't': 'gob1', 'name': 'Roomy', 'max': 7, 'hp': 7}]}
check('the DM saves the fight', req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)[0] == 200)
s, r = lay({'place': [{'k': 'c', 'id': ka['id'], 'x': 1, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 28, 'y': 13, 'sz': 1, 'sp': 6},
                      {'k': 'f', 'id': 'snnear', 'x': 4, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'snroom', 'x': 12, 'y': 5, 'sz': 1, 'sp': 6}]})
check('…places Kestra at 1,1, Corwin at 28,13, a goblin at 4,1 and one at 12,5', s == 200, r)
fogs({MID: '*'})
s, r = rev({MID: {'m': 9, 'dv': False}})
check('fog all over, "Reveal around heroes" on (9 m): the goblin 3 squares from Kestra shows, nothing is dim', s == 200 and 'snnear' in foes() and not (board().get('seen') or {}), [foes(), board().get('seen')])

# ── A hero walks away: what she saw is remembered, dim; the enemy there leaves the players' boards ─────────────
s, r = move(ta, ka['id'], 1, 12)
b = board()
check('Kestra walks south to 1,12: where she stood is dim, where she stands is not', s == 200 and dim_at(b.get('seen'), 1, 1) and not dim_at(b.get('seen'), 1, 12), b.get('seen'))
check('…the explored cells stay clear (not fog)', not fogged_at(b['fog'], 1, 1) and not fogged_at(b['fog'], 4, 1), b['fog'])
check('…the goblin in the dim cell is gone from Corwin\'s board', 'snnear' not in foes(), b['tokens'])
check('…and from Kestra\'s', 'snnear' not in foes(ta))
check('…the DM still has it (shown dimmed, from the fight record)', 'snnear' in dm_fogged(), dm_fogged())
s, r = move(ta, ka['id'], 1, 2)
check('Kestra comes back to 1,2: the goblin is back, its cell no longer dim', s == 200 and 'snnear' in foes() and not dim_at(board().get('seen'), 4, 1), [foes(), board().get('seen')])
s, r = move(tb, cb['id'], 27, 13)
check('Corwin steps on the far side: Kestra stood still, so what she sees stays clear', s == 200 and 'snnear' in foes() and not dim_at(board().get('seen'), 4, 1))

# ── A door: open, the room beyond shows; closed, it is remembered ────────────────────────────────────────
walls = lambda body: req('POST', '/api/board/walls', dict({'table': T, 'map': MID}, **body), td)
s, r = walls({'walls': {'add': [{'i': 'w001', 'a': [1000, 0, 1000, 500], 'k': 'w'}, {'i': 'd001', 'a': [1000, 500, 1000, 600], 'k': 'd', 's': 'o'},
                                {'i': 'w002', 'a': [1000, 600, 1000, 1500], 'k': 'w'}]}})
check('the DM draws a wall at x 10 with an open door at y 5', s == 200, r)
s, r = move(ta, ka['id'], 8, 5)
check('Kestra walks to 8,5: through the open door she sees the goblin at 12,5', s == 200 and 'snroom' in foes(), foes())
s, r = req('POST', '/api/board/door', {'table': T, 'map': MID, 'id': 'd001', 's': 'c'}, ta)
b = board()
check('Kestra closes the door: the room beyond is dim, the goblin there gone from players\' boards', s == 200 and dim_at(b.get('seen'), 12, 5) and 'snroom' not in foes(), [s, r, b.get('seen'), foes()])
check('…her side of the door stays clear', not dim_at(b.get('seen'), 6, 5))
s, r = req('POST', '/api/board/door', {'table': T, 'map': MID, 'id': 'd001', 's': 'o'}, ta)
check('…opened again: the goblin is back', s == 200 and 'snroom' in foes() and not dim_at(board().get('seen'), 12, 5))
req('POST', '/api/board/door', {'table': T, 'map': MID, 'id': 'd001', 's': 'c'}, ta)   # closed again

# ── A light: a torch shows lit cells beyond her sight; put out, they are remembered ─────────────────────────
tlight = lambda l: req('POST', '/api/board/tlight', {'table': T, 'id': ka['id'], 'l': l}, td)
check('before the torch: 1,5 (7 squares west of Kestra, past her 6.5) is dim', dim_at(board().get('seen'), 1, 5), board().get('seen'))
s, r = tlight({'b': 6, 'd': 12})
check('Kestra lights a 12 m torch: 1,5 is seen now, not dim', s == 200 and not dim_at(board().get('seen'), 1, 5), [s, r])
s, r = tlight(None)
check('…put out: 1,5 is dim again', s == 200 and dim_at(board().get('seen'), 1, 5), [s, r])

# ── A scene keeps it ─────────────────────────────────────────────────────────────────────────────────────
S0 = sorted((board().get('seen') or {}).values())
scene = lambda body: req('POST', '/api/board/scene', dict({'table': T}, **body), td)
s, r = scene({'op': 'save', 'name': 'Vision'}); SC = (r.get('item') or {}).get('id', '')
s2, r2 = scene({'op': 'load', 'id': SC})
check('a scene saved and loaded again keeps the dim cells', s == 200 and s2 == 200 and S0 and sorted((board().get('seen') or {}).values()) == S0, [s, s2, S0, board().get('seen')])
MAPS = req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % BID), tok=td)[1]['items']; MID = MAPS[0]['id']

# ── A hidden map's dim cells leave the board players read (#398: its id and shape), and come back ────────────
S1 = (board().get('seen') or {}).get(MID)
s, r = lay({'maps': [{'id': MID, 'hidden': True}]})
fr_ms = lambda: req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fogged'].get('ms') or {}
check('the DM hides the map: its dim cells leave the board players read', s == 200 and S1 and MID not in (board().get('seen') or {}) and MID not in json.dumps(board(ta)), [s, board().get('seen')])
check('…and wait in the DM\'s fight record', fr_ms().get(MID) == S1, fr_ms())
s, r = lay({'maps': [{'id': MID, 'hidden': False}]})
check('shown again: they come back to the board', s == 200 and (board().get('seen') or {}).get(MID) == S1 and not fr_ms().get(MID), [board().get('seen'), fr_ms()])

# ── Fog wins, and off means off ────────────────────────────────────────────────────────────────────────
fogs({MID: '*'})
check('the DM fogs the whole map again: no dim cells left', not (board().get('seen') or {}).get(MID), board().get('seen'))
fogs({MID: ''})
move(ta, ka['id'], 8, 4); move(ta, ka['id'], 1, 12)
check('cleared by hand, then Kestra walks: what she no longer sees is dim again', dim_at(board().get('seen'), 8, 4), board().get('seen'))
fogs({MID: '*'})
s, r = walls({'walls': {'add': [{'i': 'w009', 'a': [2900, 1400, 2950, 1450], 'k': 'w'}]}})
check('fog painted back over standing Kestra stays when the DM adds a wall (less to see lifts no fog)', s == 200 and fogged_at(board()['fog'], 1, 12), board()['fog'])
s, r = rev({MID: None})
check('"Reveal around heroes" switched off: the dim cells go (a hand-cleared map stays clear)', s == 200 and not (board().get('seen') or {}), board().get('seen'))
s, r = req('PATCH', '/api/collections/boards/records/' + BID, {'seen': {}}, ta); check('players can\'t write it through the records API', s in (403, 404), r)

print('\nall vision checks passed' if all_ok() else '\nSOME VISION CHECKS FAILED')
sys.exit(0 if all_ok() else 1)
