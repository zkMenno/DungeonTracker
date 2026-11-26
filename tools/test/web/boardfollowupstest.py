# Server test of the map-mode follow-ups of 25 Nov (#352 items 1, 3, 4 and 6, #290 item 2; server/pb_hooks/
# board_hooks.js saves, endAsk, splitStickers and syncFoes, scenes.pb.js and scenes_utils.js, table_utils.js
# checkTurns, board_utils.js turnsSeen). Each check fails without its fix:
#   • "Ask for saves" names its asker as "dm" or the caster's character id, never an account id (the whole table reads
#     boards.ask); the one who asked may still end it, another player may not (#352 item 6)
#   • loading a scene ends an open "Ask for saves": off the board and off the players' sheets (#352 item 1)
#   • a sticker under fog is on no player's or tablet's board, nor in what they hear live; the DM's board has it (in
#     fogged.s), may move it, and it comes back when it leaves the fog; also at a table with no fight yet (#352 item 3;
#     Menno, 25 Nov: hidden from players like enemies)
#   • a scene load's Undo copy counts toward the DM's 100 MB for its day, and Undo gives the space back (#352 item 4)
#   • a turn-order row of an enemy that is down may say so (d: true, a yes/no only; the DM screen sends it for a Name
#     only enemy at 0 HP: #290 item 2; Menno, 25 Nov: it stays in the order as Down)
# Run: python3 tools/test/web/boardfollowupstest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import io, json, os, sys, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'

def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})})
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
                if line.startswith('data:'): self.events.append(line[5:])
        except Exception: pass

def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
def b36(n):
    s = ''
    while True:
        n, r = divmod(n, 36); s = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + s
        if n == 0: return s
def enc(f):   # a 2000 × 1000 map: 125 × 63 cells of 16 px
    runs, on, k = [], 0, 0
    for cy in range(63):
        for cx in range(125):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(x) for x in runs)
LEFT = enc(lambda cx, cy: cx * 16 < 1000)   # at 100 px a square: squares 0–9 fogged

# the suite's earlier board tests use up this address's board calls a minute: saving the rate limits unchanged resets
# PocketBase's per-IP counters (as boardfogtest does)
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib) = user('bfud'), user('bfua'), user('bfub')   # the DM, Pip's player, Corwin's player
ca, cb = mk(ta, ia, 900000002), mk(tb, ib, 900000001)
def table(name):
    s, m = req('POST', '/api/tables', {'name': name, 'dm': True}, td); return m['table']['id'], m['code']
T, CODE = table('Follow-ups'); T2, CODE2 = table('No fight yet')
for c in (CODE, CODE2):
    for tok, ch in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': c, 'character': ch['id']}, tok)
lay = lambda body, t=T: req('POST', '/api/board/layout', dict({'table': t}, **body), td)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, T2); BID2 = r['board']['id']
upmap(T, td, jpeg(2000, 1000)); upmap(T2, td, jpeg(2000, 1000))
maps = lambda bid: req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % bid), tok=td)[1].get('items', [])
M, M2 = maps(BID)[0]['id'], maps(BID2)[0]['id']
s, L = req('POST', '/api/board/link', {'table': T}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda bid=BID, tok=ta: req('GET', '/api/collections/boards/records/' + bid, tok=tok)[1]
play = {}
for tok, ch in [(ta, ca), (tb, cb)]: play[ch['id']] = req('POST', '/api/collections/play/records', {'character': ch['id'], 'state': {'hp': 10}}, tok)[1]['id']
askOn = lambda cid, tok: (req('GET', '/api/collections/play/records/' + play[cid], tok=tok)[1].get('state') or {}).get('ask')
lay({'place': [{'k': 'c', 'id': ca['id'], 'x': 12, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 13, 'y': 2, 'sz': 1, 'sp': 6}]})
check('set-up: two tables of one DM with a map each, Pip and Corwin seated (with trackers), a tablet', M and M2 and G and len(play) == 2)
saves = lambda body, tok=td: req('POST', '/api/board/saves', dict({'table': T}, **body), tok)
fx = lambda body, tok=td: req('POST', '/api/board/fx', dict({'table': T, 'op': 'place'}, fx=body), tok)

# ── #352 item 6: who asked, without an account id ──────────────────────────────────────────────────────
s, r = fx({'sp': 'Fireball', 'by': 'dm', 'sh': 'sphere', 'a': 2, 'x': 12.5, 'y': 2.5}); FX = next((f['id'] for f in r['board']['fx'] if f['sp'] == 'Fireball'), '')
s, r = saves({'op': 'ask', 'fx': FX, 'ab': 'dex', 'dc': 14}); A = r.get('ask') or {}
check('the DM asks for saves on their Fireball (Pip and Corwin inside)', s == 200 and sorted(A.get('c', [])) == sorted([ca['id'], cb['id']]), [s, r])
pa = board().get('ask') or {}
check('…the ask the table reads says "dm", not the DM\'s account id', pa.get('by') == 'dm' and idd not in json.dumps(pa), pa)
s, r = saves({'op': 'end', 'ask': A.get('id')}); check('…the DM ends it', s == 200 and r.get('ask') is None, [s, r])
s, r = fx({'sp': 'Thunderwave', 'by': ca['id'], 'sh': 'cube', 'a': 3, 'x': 12, 'y': 2}, ta); PFX = next((f['id'] for f in (r.get('board') or {}).get('fx', []) if f.get('by') == ca['id']), '')
s, r = saves({'op': 'ask', 'fx': PFX, 'ab': 'con', 'dc': 13}, ta); A = r.get('ask') or {}
check('Pip\'s player asks for saves on Pip\'s own Thunderwave', s == 200 and A.get('id'), [s, r])
pa = board(tok=tb).get('ask') or {}
check('…the ask the table reads names Pip (the character), not the player\'s account', pa.get('by') == ca['id'] and ia not in json.dumps(pa), pa)
s, r = saves({'op': 'end', 'ask': A.get('id')}, tb); check('…Corwin\'s player can\'t end it', s == 400, [s, r])
s, r = saves({'op': 'ask', 'fx': PFX, 'ab': 'con', 'dc': 15}, tb); check('…nor replace it', s == 400, [s, r])
s, r = saves({'op': 'ask', 'fx': PFX, 'ab': 'con', 'dc': 12}, ta); A = r.get('ask') or {}
check('…Pip\'s player may ask again over it (still theirs)', s == 200 and A.get('dc') == 12, [s, r])
s, r = saves({'op': 'end', 'ask': A.get('id')}, ta); check('…and end it', s == 200 and r.get('ask') is None, [s, r])

# ── #352 item 1: a scene load ends an open "Ask for saves" ──────────────────────────────────────────────
scene = lambda body, t=T: req('POST', '/api/board/scene', dict({'table': t}, **body), td)
s, r = scene({'op': 'save', 'name': 'Bridge'}); SC = (r.get('item') or {}).get('id', '')
check('set-up: the DM saves the board as a scene', s == 200 and SC, [s, r])
s, r = saves({'op': 'ask', 'fx': FX, 'ab': 'dex', 'dc': 14}); A = r.get('ask') or {}
check('the DM asks for saves again: Pip\'s sheet has the prompt', s == 200 and (askOn(ca['id'], ta) or {}).get('id') == A.get('id'), askOn(ca['id'], ta))
s, r = scene({'op': 'load', 'id': SC})
check('the DM loads a scene: the board has no open ask', s == 200 and r['board'].get('ask') is None and board().get('ask') is None, [s, board().get('ask')])
check('…and the prompt has left Pip\'s and Corwin\'s sheets', not askOn(ca['id'], ta) and not askOn(cb['id'], tb), [askOn(ca['id'], ta), askOn(cb['id'], tb)])
s, r = saves({'op': 'answer', 'ask': A.get('id'), 'character': ca['id'], 'total': 15}, ta); check('…an answer to it now is refused', s == 400, [s, r])

# ── #352 item 4: the Undo copy counts toward the 100 MB ────────────────────────────────────────────────
used = lambda: scene({'op': 'list'})[1].get('used', -1)
s, r = scene({'op': 'undo'}); u0 = used()
check('set-up: the load is undone (no Undo copy kept now)', s == 200 and not scene({'op': 'list'})[1].get('undo'), r)
s, r = scene({'op': 'load', 'id': SC}); u1 = used()
check('a scene load keeps the board as an Undo copy: the DM\'s used space grows by it', s == 200 and u1 > u0 + 20000, [u0, u1])
s, h = req('POST', '/api/board/handout', {'table': T, 'op': 'info'}, td)
check('…the handouts\' storage line counts it too (one 100 MB)', s == 200 and h.get('used') == u1, [h, u1])
s, r = scene({'op': 'undo'}); check('…Undo gives that space back', s == 200 and used() == u0, [u0, used()])

# ── #352 item 3: stickers under fog ────────────────────────────────────────────────────────────────────
stick = lambda body, t=T: req('POST', '/api/board/sticker', dict({'table': t}, **body), td)
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'copies': [{'id': 'fuwolf', 't': 'gob1', 'name': 'Wolf', 'max': 7, 'hp': 7, 'vis': 'n'}], 'init': {'wolf': ['fuwolf']}}
check('set-up: a fight at the first table', req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)[0] == 200)
s, r = stick({'op': 'put', 'st': {'s': 'b:chest', 'x': 3, 'y': 4, 'w': 1}}); CH = next((k['id'] for k in r['board']['stickers'] if k['s'] == 'b:chest'), '')
s, r = stick({'op': 'put', 'st': {'s': 'b:campfire', 'x': 14, 'y': 4, 'w': 1}})
check('set-up: a chest in the left half, a campfire in the right; both on Pip\'s board', s == 200 and len(board().get('stickers') or []) == 2, board().get('stickers'))
live = Live(ta, 'boards/' + BID)
M = maps(BID)[0]['id']   # (the scene load and its Undo above gave the board new map records)
s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {M: LEFT}}, td)
names = lambda b: sorted(k['s'] for k in (b.get('stickers') or []))
check('the DM fogs the left half: the chest leaves Pip\'s board, the campfire stays', s == 200 and names(board()) == ['b:campfire'], [s, names(board()), r])
check('…and the tablet\'s', names(board(tok=G)) == ['b:campfire'], names(board(tok=G)))
check('…the DM\'s answer keeps it for the DM\'s board (fogged)', [k['id'] for k in (r.get('fogged') or {}).get('s', [])] == [CH] and names(r['board']) == ['b:campfire'], r.get('fogged'))
s, f = req('GET', '/api/foes/fight?table=' + T, tok=td)
check('…so does the fight record the DM\'s board listens to', [k['id'] for k in (f.get('fogged') or {}).get('s', [])] == [CH], f.get('fogged'))
s, r = stick({'op': 'put', 'st': {'id': CH, 's': 'b:chest', 'x': 5, 'y': 4, 'w': 1}})
check('the DM moves the chest under the fog: still on no player\'s board, moved in the DM\'s list', s == 200 and names(board()) == ['b:campfire'] and [k['x'] for k in r['fogged']['s']] == [5], [names(board()), r.get('fogged')])
s, r = stick({'op': 'put', 'st': {'s': 'b:trap', 'x': 2, 'y': 2, 'w': 1}})
check('…a trap placed under the fog never reaches the players', s == 200 and names(board()) == ['b:campfire'] and sorted(k['s'] for k in r['fogged']['s']) == ['b:chest', 'b:trap'], r.get('fogged'))
TR = next((k['id'] for k in r['fogged']['s'] if k['s'] == 'b:trap'), '')
s, r = stick({'op': 'del', 'id': TR}); check('…the DM removes the trap from under the fog', s == 200 and [k['s'] for k in r['fogged']['s']] == ['b:chest'], r.get('fogged'))
s, r = scene({'op': 'save', 'name': 'Chest room'}); check('a scene saved now keeps the hidden chest too (2 stickers)', s == 200 and r['item']['stickers'] == 2, r.get('item'))
SC2 = (r.get('item') or {}).get('id', '')
s, r = stick({'op': 'put', 'st': {'id': CH, 's': 'b:chest', 'x': 14, 'y': 6, 'w': 1}})
check('the DM moves the chest out of the fog: back on Pip\'s board', s == 200 and names(board()) == ['b:campfire', 'b:chest'] and not r['fogged']['s'], [names(board()), r.get('fogged')])
s, f = req('GET', '/api/foes/fight?table=' + T, tok=td)
check('…and the stored fight record lets it go too (batch l review: the last one out of fog stayed stored)', not (f.get('fogged') or {}).get('s'), f.get('fogged'))
s, r = stick({'op': 'put', 'st': {'s': 'b:trap', 'x': 2, 'y': 2, 'w': 1}}); TR2 = next((k['id'] for k in (r.get('fogged') or {}).get('s', []) if k['s'] == 'b:trap'), '')
s, r = stick({'op': 'del', 'id': TR2}); s2, f = req('GET', '/api/foes/fight?table=' + T, tok=td)
check('…deleting the only sticker under fog sticks: gone from the stored fight record', s == 200 and TR2 and not (f.get('fogged') or {}).get('s'), [TR2, f.get('fogged')])
s, r = stick({'op': 'put', 'st': {'id': CH, 's': 'b:chest', 'x': 3, 'y': 4, 'w': 1}}); req('POST', '/api/board/fog', {'table': T, 'fog': {M: ''}}, td)
check('…and when the fog is cleared, a sticker under it comes back', names(board()) == ['b:campfire', 'b:chest'], names(board()))
# (waits for the live event of the board as it is now, the newest Pip can have heard: a state, not a fixed wait)
vnow, end = board().get('v'), time.time() + 5
while time.time() < end and not any('"v":%d' % vnow in e.replace(' ', '') for e in live.events): time.sleep(0.05)
hid = [e for e in live.events if 'b:trap' in e]
check('no live event Pip heard held the trap placed under fog', not hid, hid[:2])
req('POST', '/api/board/fog', {'table': T, 'fog': {M: LEFT}}, td)
s, r = scene({'op': 'load', 'id': SC2})
check('loading the scene: its chest is under the scene\'s fog again, on no player\'s board', s == 200 and names(board()) == ['b:campfire'] and [k['s'] for k in r['fogged']['s']] == ['b:chest'], [names(board()), r.get('fogged')])
scene({'op': 'undo'})
# a table with no fight yet: the DM's board still keeps the hidden sticker
s, r = stick({'op': 'put', 'st': {'s': 'b:altar', 'x': 3, 'y': 3, 'w': 2}}, T2)
s, r = req('POST', '/api/board/fog', {'table': T2, 'fog': {M2: LEFT}}, td)
check('a table without a fight: an altar under fog leaves the players\' board, the DM\'s keeps it', s == 200 and names(board(BID2)) == [] and [k['s'] for k in (r.get('fogged') or {}).get('s', [])] == ['b:altar'], [names(board(BID2)), r.get('fogged')])
s, f = req('GET', '/api/foes/fight?table=' + T2, tok=td)
check('…kept in an (empty) fight record for the DM\'s board', s == 200 and [k['s'] for k in (f.get('fogged') or {}).get('s', [])] == ['b:altar'] and not (f.get('fight') or {}).get('copies'), f)
s, r = req('GET', '/api/foes/fight?table=' + T2, tok=ta); check('…which a player can\'t read', s in (403, 404) or not (r or {}).get('fogged', {}).get('s'), [s, r])

# ── #290 item 2: a down enemy's row may say Down ───────────────────────────────────────────────────────
since = int(time.time() * 1000) - 60000
turns = lambda d: {'since': since, 'round': 1, 'cur': 0, 'list': [{'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Wolf', 't': 12, 'd': d}]}
tab = lambda: req('GET', '/api/collections/tables/records/' + T, tok=ta)[1].get('turns') or {}
fight['copies'][0]['hp'] = 0
req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(True)}, td)
row = next((x for x in tab().get('list', []) if x.get('n') == 'Wolf'), {})
check('the wolf (Name only) at 0 HP: its row stays in the players\' order, marked down', s == 200 and row.get('d') is True and 't' in row, tab())
check('…a yes/no only: nothing else about it', set(row) <= {'n', 't', 'd'}, row)
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(3)}, td); check('"down" that isn\'t true or false is refused', s == 400, [s, r])

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
