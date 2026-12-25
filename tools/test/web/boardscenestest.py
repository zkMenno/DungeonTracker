# Server test of saved scenes and stickers (#344, map mode gap 4; server/pb_hooks/scenes.pb.js and scenes_utils.js,
# server/board_stickers.go, pb_migrations/1764800000_board_scenes.js; decided, Menno 24 Nov 21:10: a scene belongs to
# the DM, loads at any of their tables, and counts toward their 100 MB).
# Why: a scene holds the DM's prepared map, enemies and Scene Prep notes, so only that DM may see or load it, and the
# notes must never reach a player. Each check fails without its rule:
#   • only the table's DM places, moves and removes stickers (players and the tablet get 404, the records API refuses);
#     a sticker the board can't take is refused, nothing stored; everyone at the table reads them
#   • the DM saves the board as a scene: its maps (copies), grid, fog, covers, stickers, characters and enemies
#   • the scene's notes are in the DM's own list only: never on a board, a live event, or the records API; a player and
#     a tablet get 404 from the scene route
#   • another DM can't list, load, rename, edit, delete or save over my scene (the same answer as "not there")
#   • the DM loads it at another of their tables: the map, grid, fog, covers and stickers arrive, the seated character
#     stands where it stood, the enemies join that table's fight as copies and stand on the board, those under the
#     scene's fog stay off the players' boards; and removing the first board's map doesn't break the scene
#   • Undo puts the board back as it was and takes the load's enemies out of that fight again
#   • the scene counts toward the DM's 100 MB (the handouts' storage line grows), a 31st scene is refused
#   • the DM's own sticker picture: uploaded into their list, placed, served to a seated player while it lies on the
#     board and not after; another DM can't place it
#   • #806: a Hidden character's token never comes back with a scene load
#   • #698: a scene keeps the board's cards and focus; a load replaces the cards (each checked again: a handout of another
#     table, another DM's NPC, markup or a bad size stays out), Undo brings them back; a scene from before cards loads as
#     before; 12 maps (24 files) save, a scene too dense is refused and leaves the board as it was
#   • #1039: a map's name goes along with a save, a load and an Undo; a hidden map's stays with the DM; a scene from
#     before names loads, and a stored name is cleaned again
# Run: python3 tools/test/web/boardscenestest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import random
import os, sys
import io, json, sys, threading, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
from PIL import Image
import functools
from _http import B, _su, user, check, jpeg, b36, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its uploads and code tries don't share 127.0.0.1's allowances with the other board tests (#341, #351)
req = functools.partial(_http.req, xff=ADDR)

class Live:   # a minimal PocketBase realtime client (server-sent events), as boardfogtest.py's
    def __init__(self, tok, topic):
        self.events = []
        self.r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream', 'X-Forwarded-For': ADDR}), timeout=60)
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

def png(w, h):
    b = io.BytesIO(); Image.new('RGBA', (w, h), (200, 60, 60, 128)).save(b, 'PNG'); return b.getvalue()
def multipart(fields, fname, data, ctype):
    k = uuid.uuid4().hex; body = b''
    for n, v in fields.items(): body += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, n, v)).encode()
    body += ('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (k, fname, ctype)).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return body, 'multipart/form-data; boundary=' + k
def upmap(table, tok, data, name=None):
    body, ct = multipart({} if name is None else {'name': name}, 'm.jpg', data, 'image/jpeg'); return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype=ct)
def upsticker(tok, data, name='Cart'):
    body, ct = multipart({'name': name}, 's.png', data, 'image/png'); return req('POST', '/api/board/map/sticker', tok=tok, raw=body, ctype=ct)

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (to, io_) = user('bscd'), user('bsca'), user('bsco')   # the DM, a player, another DM
ca = mk(ta, ia, 900000002)
def table(name, tok=td):
    s, m = req('POST', '/api/tables', {'name': name, 'dm': True}, tok); return m['table']['id'], m['code']
T1, C1 = table('Scenes one'); T2, C2 = table('Scenes two'); TO, _ = table('Other DM', to)
for c in (C1, C2): req('POST', '/api/tables/join', {'code': c, 'character': ca['id']}, ta)
scene = lambda body, tok=td, t=T1: req('POST', '/api/board/scene', dict({'table': t}, **body), tok)
stick = lambda body, tok=td, t=T1: req('POST', '/api/board/sticker', dict({'table': t}, **body), tok)
lay = lambda body, t=T1: req('POST', '/api/board/layout', dict({'table': t}, **body), td)
s, r = lay({'grid': {'sq': 80, 'ox': 5, 'oy': 7, 'show': True}}); B1 = r['board']['id']
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, T2); B2 = r['board']['id']
upmap(T1, td, jpeg(2000, 1000))
maps = lambda bid, tok=td: req('GET', '/api/collections/board_maps/records?filter=' + urllib.request.quote('board="%s"' % bid), tok=tok)[1].get('items', [])
M1 = maps(B1)[0]['id']
s, L = req('POST', '/api/board/link', {'table': T1}, td); G = screen_join(req, _su, {'code': L['code']})[1].get('token')
board = lambda bid=B1, tok=ta: req('GET', '/api/collections/boards/records/' + bid, tok=tok)[1]
check('set-up: two tables of one DM, a seated player at both, a map on the first, a tablet', M1 and G and B2)

# ── Stickers: only the DM ────────────────────────────────────────────────────────────────────────────
s, r = stick({'op': 'put', 'st': {'s': 'b:door', 'x': 3, 'y': 4, 'w': 1}}, ta); check('a player can\'t place a sticker (404)', s == 404, [s, r])
s, r = stick({'op': 'put', 'st': {'s': 'b:door', 'x': 3, 'y': 4, 'w': 1}}, G); check('…nor the tablet', s in (401, 403, 404), [s, r])
s, r = req('PATCH', '/api/collections/boards/records/' + B1, {'stickers': [{'id': 'kaaaaaaa', 's': 'b:door', 'x': 1, 'y': 1, 'w': 1, 'r': 0}]}, ta)
check('…nor through the records API', s in (403, 404), [s, r])
for why, st in [('not one of the drawn set', {'s': 'b:dragon', 'x': 1, 'y': 1}), ('off the board', {'s': 'b:door', 'x': 9000, 'y': 1}),
                ('too big', {'s': 'b:door', 'x': 1, 'y': 1, 'w': 40}), ('not a quarter turn', {'s': 'b:door', 'x': 1, 'y': 1, 'r': 7}),
                ('markup as a name', {'s': '<img src=x>', 'x': 1, 'y': 1})]:
    s, r = stick({'op': 'put', 'st': st}); check('refused: %s, nothing stored' % why, s == 400 and not (board().get('stickers') or []), [s, r])
s, r = stick({'op': 'put', 'st': {'s': 'b:chest', 'x': 2.25, 'y': 3, 'w': 1.5, 'r': 1}})
SK = (r.get('board') or {}).get('stickers', [{}])[0].get('id', '')
check('the DM places a chest (tenths of a square, a quarter turn)', s == 200 and r['board']['stickers'][0]['x'] == 2.3 and r['board']['stickers'][0]['r'] == 1, r)
s, r = stick({'op': 'put', 'st': {'id': SK, 's': 'b:chest', 'x': 5, 'y': 6, 'w': 2}}); check('…moves and resizes it', s == 200 and r['board']['stickers'][0]['x'] == 5 and r['board']['stickers'][0]['w'] == 2, r)
stick({'op': 'put', 'st': {'s': 'b:campfire', 'x': 8, 'y': 2}})
s, r = stick({'op': 'del', 'id': SK}); check('…and removes it', s == 200 and [x['s'] for x in r['board']['stickers']] == ['b:campfire'], r)
SK = r['board']['stickers'][0]['id']; stick({'op': 'put', 'st': {'s': 'b:chest', 'x': 5, 'y': 6, 'w': 2}})
for who, tok in [('the seated player', ta), ('the tablet', G)]:
    check('%s reads the stickers on the board' % who, len(board(tok=tok).get('stickers') or []) == 2, board(tok=tok))

# ── The DM's own sticker picture ─────────────────────────────────────────────────────────────────────
s, r = upsticker(td, png(900, 600)); OWN = r.get('id', '') if isinstance(r, dict) else ''
check('the DM uploads a sticker picture of their own', s == 200 and OWN, [s, r])
s, r = stick({'op': 'own'}); check('…it is in their own list', s == 200 and [x['id'] for x in r['items']] == [OWN], r)
s, r = stick({'op': 'own'}, to, TO); check('…and not in another DM\'s', s == 200 and r['items'] == [], r)
s, r = stick({'op': 'put', 'st': {'s': 'u:' + OWN, 'x': 1, 'y': 1}}, to, TO); check('another DM can\'t place it on their board', s == 400, [s, r])
ftok = lambda tok: req('POST', '/api/files/token', tok=tok)[1]['token']
pic = lambda tok, t=T1: urllib.request.urlopen(B + '/api/board/sticker/%s/%s?token=%s' % (t, OWN, ftok(tok))).status if True else 0
def pic_status(tok, t=T1):
    try: return pic(tok, t)
    except urllib.error.HTTPError as e: return e.code
check('a seated player can\'t fetch it while it isn\'t on the board', pic_status(ta) == 404)
check('the DM can (their list)', pic_status(td) == 200)
s, r = stick({'op': 'put', 'st': {'s': 'u:' + OWN, 'x': 10, 'y': 3, 'w': 2}}); OWNK = next((x['id'] for x in r['board']['stickers'] if x['s'] == 'u:' + OWN), '')
check('the DM places it', s == 200 and OWNK, r)
check('…now the seated player gets the picture', pic_status(ta) == 200)
check('…and a stranger to the table doesn\'t', pic_status(to) == 404)
got = Image.open(io.BytesIO(urllib.request.urlopen(B + '/api/board/sticker/%s/%s?token=%s' % (T1, OWN, ftok(ta))).read()))
check('…a new PNG, at most 512 px, see-through kept', got.format == 'PNG' and max(got.size) <= 512 and got.mode == 'RGBA', [got.format, got.size, got.mode])

# ── Save a scene, with fog, a cover, a character and enemies ───────────────────────────────────────────
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False,
         'copies': [{'id': 'scboss', 't': 'gob1', 'name': 'Boss', 'max': 7, 'hp': 5}, {'id': 'sclurk', 't': 'gob1', 'name': 'Lurker', 'max': 7, 'hp': 7}], 'init': {}}
check('the DM\'s fight at the first table', req('POST', '/api/foes/fight', {'table': T1, 'fight': fight}, td)[0] == 200)
lay({'place': [{'k': 'f', 'id': 'scboss', 'x': 13, 'y': 4, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'sclurk', 'x': 2, 'y': 2, 'sz': 1, 'sp': 6},
               {'k': 'c', 'id': ca['id'], 'x': 15, 'y': 6, 'sz': 1, 'sp': 6}]})
LEFT = None
cells = lambda: (125, 63)   # a 2000 × 1000 map: 16 px cells
def enc(f):
    runs, on, k = [], 0, 0
    for cy in range(63):
        for cx in range(125):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(x) for x in runs)
LEFT = enc(lambda cx, cy: cx * 16 < 640)   # squares 0–7 at 80 px a square fogged: the lurker stands under it
s, r = req('POST', '/api/board/fog', {'table': T1, 'fog': {M1: LEFT}}, td); check('the DM fogs the left part (the lurker under it)', s == 200 and 'sclurk' not in json.dumps(board()), [s, board().get('tokens')])
s, r = req('POST', '/api/board/cover', {'table': T1, 'op': 'place', 'cover': {'sh': 'rect', 'x': 9, 'y': 1, 'w': 2, 'h': 1, 'col': 'stone'}}, td)
check('…and lays a cover', s == 200, [s, r])
NOTES = 'Secret: the boss carries the vault key. Trapdoor under the chest.'
s, r = scene({'op': 'save', 'name': 'Goblin den', 'notes': NOTES}); SC = (r.get('item') or {}).get('id', '')
check('the DM saves the board as "Goblin den" with Scene Prep notes', s == 200 and SC and r['item']['notes'] == NOTES and r['item']['maps'] == 1 and r['item']['stickers'] == 3, r)
check('…it counts toward the 200 MB (its map copies and data; #369)', r['item']['bytes'] > 20000 and r.get('used', 0) >= r['item']['bytes'] and r.get('quota') == 200 * 1024 * 1024, r)
s, h = req('POST', '/api/board/handout', {'table': T1, 'op': 'info'}, td)
check('…the handouts\' storage line counts it too (one 100 MB)', s == 200 and h['used'] == r['used'], [h, r.get('used')])
s, r = scene({'op': 'save', 'name': ''}); check('a scene needs a name', s == 400, [s, r])
s, r = scene({'op': 'save', 'name': 'x', 'notes': 'n' * 4001}); check('notes over 4,000 characters are refused', s == 400, [s, r])

# ── Notes and scenes never reach anyone else ───────────────────────────────────────────────────────────
live = Live(ta, 'boards/' + B1)
s, r = scene({'op': 'edit', 'id': SC, 'notes': NOTES + ' Edited.'}); check('the DM edits the notes', s == 200 and r['item']['notes'].endswith('Edited.'), r)
time.sleep(0.6)
for who, tok in [('a seated player', ta), ('the tablet', G)]:
    s, r = scene({'op': 'list'}, tok); check('%s gets 404 from the scene list' % who, s in (401, 403, 404), [s, r])
    s, r = scene({'op': 'load', 'id': SC}, tok); check('…and can\'t load it', s in (401, 403, 404), [s, r])
    check('…and the board they read has no scene notes', 'vault key' not in json.dumps(board(tok=tok)))
check('no live event a player got holds the notes', not any('vault key' in ev for ev in live.events), live.events[-3:])
for path in ['/api/collections/board_scenes/records', '/api/collections/board_scenes/records/' + SC, '/api/collections/board_stickers/records']:
    for who, tok in [('the player', ta), ('the other DM', to), ('even the DM', td)]:
        s, r = req('GET', path, tok=tok); check('the records API gives %s nothing of %s' % (who, path.split('/')[3]), s in (403, 404) or (s == 200 and not r.get('items')), [s, r])
s, r = req('POST', '/api/collections/board_scenes/records', {'dm': ia, 'kind': 'scene', 'name': 'x'}, ta); check('…and nobody makes one through it', s in (400, 403, 404), [s, r])

# ── Another DM can't touch my scene ────────────────────────────────────────────────────────────────────
s, r = scene({'op': 'list'}, to, TO); check('another DM\'s list doesn\'t have it', s == 200 and r['items'] == [], r)
for op in [{'op': 'load', 'id': SC}, {'op': 'edit', 'id': SC, 'notes': 'mine now'}, {'op': 'delete', 'id': SC}, {'op': 'save', 'id': SC, 'name': 'Overwritten'}]:
    s, r = scene(op, to, TO); check('another DM can\'t %s my scene ("not there")' % op['op'], s == 400 and 'vault' not in json.dumps(r), [s, r])
s, r = scene({'op': 'load', 'id': SC}, td, TO); check('…nor can I load it onto a table I don\'t run', s == 404, [s, r])
s, r = scene({'op': 'list'}); check('…and it\'s still mine, unchanged', s == 200 and [x['name'] for x in r['items']] == ['Goblin den'] and r['items'][0]['notes'].endswith('Edited.'), r)

# ── Load at another of my tables ───────────────────────────────────────────────────────────────────────
req('POST', '/api/foes/fight', {'table': T2, 'fight': {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'copies': [{'id': 'scboss', 't': 'gob1', 'name': 'Old boss', 'max': 7, 'hp': 7}], 'init': {}}}, td)
upmap(T2, td, jpeg(600, 400)); lay({'place': [{'k': 'f', 'id': 'scboss', 'x': 1, 'y': 1, 'sz': 1, 'sp': 6}]}, T2)
before = board(B2, td)
s, r = req('DELETE', '/api/board/map/' + M1, tok=td)
check('the first board\'s map is removed (the scene keeps its own copy)', s == 200 and not maps(B1), [s, r])
live2 = Live(ta, 'boards/' + B2)
s, r = scene({'op': 'load', 'id': SC}, td, T2); nb = r.get('board') or {}
check('the DM loads "Goblin den" at the second table', s == 200 and r.get('undo') is True, [s, r])
m2 = maps(B2)
check('…its map arrives (one map, 2000 × 1000, a new copy)', len(m2) == 1 and m2[0]['w'] == 2000 and m2[0]['id'] != M1, m2)
# (the chest lies under the scene's fog: since #352 it's only on the DM's board, in fogged, like the lurker)
check('…the grid, the cover and the stickers', nb.get('grid', {}).get('sq') == 80 and len(nb.get('covers', [])) == 1 and sorted(x['s'] for x in nb.get('stickers', [])) == ['b:campfire', 'u:' + OWN]
      and [x['s'] for x in (r.get('fogged') or {}).get('s', [])] == ['b:chest'], [nb, r.get('fogged')])
check('…the fog, on the new map', list((nb.get('fog') or {}).keys()) == [m2[0]['id'] if m2 else ''] and nb['fog'][m2[0]['id']] == LEFT, nb.get('fog'))
check('…the character on its square', any(t['id'] == ca['id'] and t['x'] == 15 and t['y'] == 6 for t in nb.get('tokens', [])), nb.get('tokens'))
f2 = req('GET', '/api/foes/fight?table=' + T2, tok=td)[1]['fight']
names = sorted(c['name'] for c in f2['copies'])
check('…the enemies joined this table\'s fight (the old boss stays, the scene\'s come as new copies)', names == ['Boss', 'Lurker', 'Old boss'] and len({c['id'] for c in f2['copies']}) == 3, f2['copies'])
newboss = next((c['id'] for c in f2['copies'] if c['name'] == 'Boss'), '')
check('…the scene\'s boss stands on its square, with its HP', any(t['id'] == newboss and t['x'] == 13 for t in nb.get('tokens', [])) and next(c for c in f2['copies'] if c['name'] == 'Boss')['hp'] == 5, nb.get('tokens'))
pb2 = board(B2, ta)
check('…the lurker, under the scene\'s fog, is on no player\'s board', 'Lurker' not in json.dumps(pb2) and len([t for t in pb2['tokens'] if t['k'] == 'f']) == 1, pb2['tokens'])
check('…the old board\'s enemy waits off the board (in the fight)', 'scboss' not in [t['id'] for t in pb2['tokens']], pb2['tokens'])
check('…and no scene notes in it, nor in the live events', 'vault key' not in json.dumps(pb2) and not any('vault key' in ev for ev in live2.events))
check('the first board still works after its map went (the scene loads from its own copy)', s == 200 and len(m2) == 1)

# ── Undo ───────────────────────────────────────────────────────────────────────────────────────────────
s, r = scene({'op': 'list'}, td, T2); check('the second table now has an Undo', s == 200 and r['undo'] is True, r)
s, r = scene({'op': 'list'}, td, T1); check('…the first table doesn\'t', s == 200 and r['undo'] is False, r)
# the scene's boss rolled for initiative; DM Tools is closed when the Undo takes it out again (#1127)
f2['init'] = {'boss': [newboss]}; req('POST', '/api/foes/fight', {'table': T2, 'fight': f2}, td)
SINCE = int(time.time() * 1000) - 60000; rows = [{'n': 'Bandits', 't': 15}, {'n': 'Boss', 't': 12}]
s, r = req('POST', '/api/tables/turns', {'table': T2, 'turns': {'since': SINCE, 'round': 1, 'cur': 0, 'list': rows}, 'dm': {'since': SINCE, 'round': 1, 'cur': 0, 'list': [dict(x, k='m:' + x['n'].lower()) for x in rows]}}, td)
strip = lambda: [x['n'] for x in (req('GET', '/api/collections/tables/records/' + T2, tok=td)[1].get('turns') or {}).get('list', [])]
check('(set-up) a fight runs with the scene\'s boss and a name the DM typed', s == 200 and strip() == ['Bandits', 'Boss'], [s, r, strip()])
s, r = scene({'op': 'undo'}, td, T2); ub = r.get('board') or {}
check('…and the boss leaves the players\' turn order; the typed name stays (#1127)', strip() == ['Bandits'], strip())
check('Undo puts the board back: its own map, grid and the old boss on its square', s == 200 and len(maps(B2)) == 1 and maps(B2)[0]['w'] == 600 and ub['grid']['sq'] == 100
      and [(t['id'], t['x']) for t in ub['tokens'] if t['k'] == 'f'] == [('scboss', 1)] and not ub.get('stickers') and not ub.get('fog'), [s, ub, maps(B2)])
f2 = req('GET', '/api/foes/fight?table=' + T2, tok=td)[1]['fight']
check('…and takes the scene\'s enemies out of that fight again', [c['name'] for c in f2['copies']] == ['Old boss'], f2['copies'])
s, r = scene({'op': 'undo'}, td, T2); check('a second Undo: nothing to undo', s == 400, [s, r])

# ── A load over a board with an enemy under fog (independent review, 24 Nov) ─────────────────────────────
upmap(T1, td, jpeg(2000, 1000)); M3 = maps(B1)[0]['id']
lay({'place': [{'k': 'f', 'id': 'sclurk', 'x': 2, 'y': 2, 'sz': 1, 'sp': 6}]})
s, r = req('POST', '/api/board/fog', {'table': T1, 'fog': {M3: LEFT}}, td)
check('set-up: the first table\'s lurker stands under fog again (a new map)', s == 200 and 'Lurker' not in json.dumps(board(B1, ta)) and [t['id'] for t in r['fogged']['t']] == ['sclurk'], r.get('fogged'))
s, r = scene({'op': 'load', 'id': SC}, td, T1)
pb1 = board(B1, ta)
f1 = req('GET', '/api/foes/fight?table=' + T1, tok=td)[1]['fight']
old = next((c for c in f1['copies'] if c['id'] == 'sclurk'), {})
check('loading over a board whose lurker stood under fog: no player learns of either lurker', s == 200 and 'Lurker' not in json.dumps(pb1), pb1.get('foes'))
check('…the old lurker waits in the fight, Hidden', old.get('vis') == 'h', old)
s, r = scene({'op': 'undo'}, td, T1)
f1 = req('GET', '/api/foes/fight?table=' + T1, tok=td)[1]
old = next((c for c in f1['fight']['copies'] if c['id'] == 'sclurk'), {})
check('Undo: the old lurker is back under the fog (not Hidden), still on no player\'s board', s == 200 and 'vis' not in old and [t['id'] for t in f1.get('fogged', {}).get('t', [])] == ['sclurk'] and 'Lurker' not in json.dumps(board(B1, ta)), [old, f1.get('fogged')])

# ── A Hidden character stays off the board when a scene is loaded (#806, D9 A; security review 10 Dec) ──
s, r = req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'hidden'}, ta)
check('#806: the player hides their character', s == 200 and r.get('visibility') == 'hidden', [s, r])
s, r = scene({'op': 'load', 'id': SC}, td, T2)
check('…a scene saved with it on a square loads without its token (no fog lifts around it)', s == 200 and ca['id'] not in [t['id'] for t in (r.get('board') or {}).get('tokens', [])], [s, (r.get('board') or {}).get('tokens')])
check('…and the seated player\'s board has no token of it either', ca['id'] not in [t['id'] for t in board(B2, ta).get('tokens', [])])
req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'private'}, ta); scene({'op': 'undo'}, td, T2)

# ── Limits ───────────────────────────────────────────────────────────────────────────────────────────
n0 = scene({'op': 'list'})[1]['n']
for i in range(30 - n0): scene({'op': 'save', 'name': 'Filler %d' % i}, td, T2)
s, r = scene({'op': 'save', 'name': 'One too many'}, td, T2); check('a 31st scene is refused', s == 400 and scene({'op': 'list'})[1]['n'] == 30, [s, r])
s, r = scene({'op': 'delete', 'id': SC}); check('the DM deletes a scene', s == 200 and r['n'] == 29, r)
s, r = stick({'op': 'forget', 'id': OWN}); check('the DM deletes their sticker picture: off their boards too', s == 200 and r['items'] == [] and not any(x['s'].startswith('u:') for x in board().get('stickers', [])), [r, board().get('stickers')])
check('…and nobody gets the picture any more', pic_status(ta) == 404 and pic_status(td) == 404)

# ── What a scene keeps (#393): Hide Bloodied, "Reveal around heroes" (a shown and a hidden map), Tiny tokens ──────
T3, C3 = table('Scenes three'); T4, C4 = table('Scenes four')
for c in (C3, C4): req('POST', '/api/tables/join', {'code': c, 'character': ca['id']}, ta)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, T3); B3 = r['board']['id']
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, T4); B4 = r['board']['id']
upmap(T3, td, jpeg(800, 600)); upmap(T3, td, jpeg(640, 480))
MS = sorted(maps(B3), key=lambda m: m['order']); MA, MB = MS[0]['id'], MS[1]['id']
req('POST', '/api/foes/fight', {'table': T3, 'fight': {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'hb': True, 'init': {},
    'copies': [{'id': 'hbboss', 't': 'gob1', 'name': 'Bloody', 'max': 7, 'hp': 2, 'hb': True}]}}, td)
s, r = lay({'place': [{'k': 'f', 'id': 'hbboss', 'x': 2, 'y': 2, 'sz': 1, 'sp': 6, 'ti': True}, {'k': 'c', 'id': ca['id'], 'x': 4, 'y': 2, 'sz': 1, 'sp': 6, 'ti': True}]}, T3)
s1, _ = req('POST', '/api/board/fog', {'table': T3, 'reveal': {MA: {'m': 12, 'dv': True}, MB: {'m': 6, 'dv': False}}}, td)
s2, _ = lay({'maps': [{'id': MB, 'hidden': True}]}, T3)
check('set-up: Hide Bloodied on, reveal on two maps (the second then hidden), a Tiny enemy and a Tiny hero', s == 200 and s1 == 200 and s2 == 200
      and all(t.get('ti') for t in r['board']['tokens']), [s, s1, s2, r.get('board', {}).get('tokens')])
f1, _ = req('POST', '/api/board/flip', {'table': T3, 'id': 'hbboss'}, td); f2, _ = req('POST', '/api/board/flip', {'table': T3, 'id': ca['id']}, td)
check('…both mirrored (#444)', f1 == 200 and f2 == 200, [f1, f2])
s, r = scene({'op': 'save', 'name': 'Bloody den'}, td, T3); SC3 = (r.get('item') or {}).get('id', '')
check('the DM saves it as a scene', s == 200 and SC3, [s, r])
req('POST', '/api/foes/fight', {'table': T4, 'fight': {'types': {}, 'num': {}, 'lair': False, 'init': {}, 'copies': []}}, td)
lay({'place': [{'k': 'c', 'id': ca['id'], 'x': 7, 'y': 7, 'sz': 1, 'sp': 6}]}, T4); f3, _ = req('POST', '/api/board/flip', {'table': T4, 'id': ca['id']}, td)
check('set-up: the hero stands mirrored on the other table\'s own board too', f3 == 200 and any(t.get('fl') for t in board(B4).get('tokens', [])), board(B4).get('tokens'))
s, r = scene({'op': 'load', 'id': SC3}, td, T4); nb = r.get('board') or {}
m4 = sorted(maps(B4), key=lambda m: m['order']); f4 = req('GET', '/api/foes/fight?table=' + T4, tok=td)[1]
check('…and loads it at a table without Hide Bloodied: the fight has it on now', s == 200 and f4['fight'].get('hb') is True, [s, f4.get('fight')])
check('…the boss still hides its own Bloodied', any(c.get('hb') is True for c in f4['fight']['copies']), f4['fight']['copies'])
rv = dict((f4.get('fogged') or {}).get('mr') or {}); rv.update(nb.get('reveal') or {})
check('…"Reveal around heroes" on both new maps, at their radius', len(m4) == 2 and rv.get(m4[0]['id']) == {'m': 12, 'dv': True} and rv.get(m4[1]['id']) == {'m': 6, 'dv': False}, [rv, [m['id'] for m in m4]])
check('…players read only the shown map\'s (the hidden one\'s stays the DM\'s)', len(m4) == 2 and (board(B4).get('reveal') or {}) == {m4[0]['id']: {'m': 12, 'dv': True}}, board(B4).get('reveal'))
check('…the enemy and the hero are still Tiny', len([t for t in nb.get('tokens', []) if t.get('ti') is True]) == 2, nb.get('tokens'))
check('…and still mirrored (#444)', len([t for t in nb.get('tokens', []) if t.get('fl') is True]) == 2, nb.get('tokens'))
s, r = scene({'op': 'undo'}, td, T4); ub4 = r.get('board') or {}; f4 = req('GET', '/api/foes/fight?table=' + T4, tok=td)[1]['fight']
check('Undo: the table\'s own fight is back, Hide Bloodied off again', s == 200 and not f4.get('hb') and f4['copies'] == [], f4)
check('…and the hero is back on its own square, still mirrored (#444)', [(t['x'], t['y'], t.get('fl')) for t in ub4.get('tokens', []) if t['id'] == ca['id']] == [(7, 7, True)], ub4.get('tokens'))

# ── The co-DM sees a sticker picture under fog (#393), the Undo copies go every day ─────────────────────────────
s, r = upsticker(td, png(64, 64), 'Altar'); OWN3 = r.get('id', '')
lay({'maps': [{'id': MB, 'hidden': False}]}, T3)
s, r = stick({'op': 'put', 'st': {'s': 'u:' + OWN3, 'x': 1, 'y': 1}}, td, T3)
def allfog(w, h, MAXC=128):   # every cell of a w × h map fogged (board_fog.js cells and its run lengths)
    c = max(1, -(-max(w, h) // MAXC)); return '0.' + b36(-(-w // c) * -(-h // c))
s2, r2 = req('POST', '/api/board/fog', {'table': T3, 'fog': {MA: allfog(800, 600)}}, td)
s3, _ = req('POST', '/api/tables/codm', {'table': T3, 'character': ca['id']}, td)
check('set-up: the DM\'s own sticker lies under fog, the seated player is co-DM', s == 200 and s2 == 200 and s3 == 200 and 'u:' + OWN3 in json.dumps(r2.get('fogged')), [s, s2, s3, r2.get('fogged')])
def pic3(tok):
    try: return urllib.request.urlopen(B + '/api/board/sticker/%s/%s?token=%s' % (T3, OWN3, ftok(tok))).status
    except urllib.error.HTTPError as e: return e.code
check('…the co-DM gets its picture (they see what\'s under fog)', pic3(ta) == 200, pic3(ta))
s, r = req('GET', '/api/crons', tok=_su())
check('a daily clean-up of the scene Undo copies is set up', s == 200 and any(c.get('id') == 'board-scene-undo-cleanup' for c in (r or [])), [s, r])
scene({'op': 'load', 'id': SC3}, td, T4)
s, _ = req('POST', '/api/crons/board-scene-undo-cleanup', tok=_su())
check('…it runs, and keeps an Undo under a day old', s in (200, 204) and scene({'op': 'list'}, td, T4)[1].get('undo') is True, s)

# ── Scenes keep cards and focus (#698 slice 2; the spec "Scenes"): a load replaces the board's cards, Undo brings them back ──
SU = _su(); q = urllib.request.quote
for x in [i for i in scene({'op': 'list'})[1]['items'] if i['name'].startswith('Filler')][:8]: scene({'op': 'delete', 'id': x['id']})   # room for this part's scenes
card = lambda t, **kw: req('POST', '/api/board/cards', dict({'table': t}, **kw), td)
cardsOf = lambda bid, tok=td: req('GET', '/api/collections/board_cards/records?perPage=100&sort=created&filter=' + q('board="%s"' % bid), tok=tok)[1].get('items', [])
byOrder = lambda bid: sorted(maps(bid), key=lambda m: m['order'])
def tbl(name):
    t, c = table(name); req('POST', '/api/tables/join', {'code': c, 'character': ca['id']}, ta)
    return t, lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, t)[1]['board']['id']
(T5, B5), (T6, B6) = tbl('Cards here'), tbl('Cards there')
upmap(T5, td, jpeg(800, 600)); upmap(T5, td, jpeg(640, 480)); M5 = byOrder(B5)
NPC = (req('POST', '/api/npcs', {'name': 'Mara', 'shown': 'A stout dwarf', 'notes': 'SECRET-698 the vault', 'art': 'tok:npcs/innkeeper'}, td)[1] or {}).get('npc', {})
NPO = (req('POST', '/api/npcs', {'name': 'Theirs', 'shown': 'Not yours'}, to)[1] or {}).get('npc', {})
HO = (req('POST', '/api/board/handout', {'table': T5, 'op': 'note', 'title': 'Letter', 'note': 'x'}, td)[1].get('item') or {}).get('id', '')
s1, _ = card(T5, op='add', kind='note', text='Trap under the rug', x=100, y=200, w=300)
s2, r2 = card(T5, op='add', kind='npc', ref=NPC.get('id'), x=400, y=-50, w=240); s3, _ = card(T5, op='show', id=(r2.get('card') or {}).get('id'))
s4, _ = card(T5, op='add', kind='handout', ref=HO, x=0, y=0, w=200)
s5, _ = req('POST', '/api/board/focus', {'table': T5, 'map': M5[1]['id']}, td)
s6, _ = card(T6, op='add', kind='note', text='Old note', x=5, y=5, w=100)
check('set-up: a board with a note, a shown NPC card, a handout card and the table brought to its second map; another board with a note of its own',
      [s1, s2, s3, s4, s5, s6] == [200] * 6 and len(M5) == 2 and NPO.get('id'), [s1, s2, s3, s4, s5, s6, NPO])
s, r = scene({'op': 'save', 'name': 'Card den'}, td, T5); SC5 = (r.get('item') or {}).get('id', '')
check('the DM saves it as a scene', s == 200 and SC5, [s, r])
s, r = scene({'op': 'load', 'id': SC5}, td, T6); M6 = byOrder(B6); C6 = cardsOf(B6)
check('loading it at the other table: the note and the NPC card come back, the old note goes (a load replaces the cards)', s == 200 and sorted(c['kind'] for c in C6) == ['note', 'npc']
      and not any(c['text'] == 'Old note' for c in C6), [s, C6])
note = next((c for c in C6 if c['kind'] == 'note'), {}); np_ = next((c for c in C6 if c['kind'] == 'npc'), {})
check('…the note where it was, hidden', (note.get('text'), note.get('x'), note.get('y'), note.get('w'), note.get('shown')) == ('Trap under the rug', 100, 200, 300, False), note)
check('…the NPC card shown, its copy and nothing of the notes', (np_.get('ref'), np_.get('title'), np_.get('text'), np_.get('art'), np_.get('shown'), np_.get('x')) == (NPC.get('id'), 'Mara', 'A stout dwarf', 'tok:npcs/innkeeper', True, 400)
      and 'SECRET-698' not in json.dumps(C6), np_)
check('…the handout card of the other table is dropped', not any(c['kind'] == 'handout' for c in C6), C6)
fc = (r.get('board') or {}).get('focus') or {}
check('…and the table is brought to the second map, on its new id', len(M6) == 2 and fc.get('map') == M6[1]['id'] and M6[1]['id'] != M5[1]['id'] and fc.get('at', 0) > 0, [fc, [m['id'] for m in M6]])
pc = cardsOf(B6, ta)
check('…a seated player reads only the shown NPC card, without the notes', [c['kind'] for c in pc] == ['npc'] and 'SECRET-698' not in json.dumps(pc), pc)
s, r = scene({'op': 'undo'}, td, T6); C6 = cardsOf(B6)
check('Undo of the load brings back the board\'s own note, and only it', s == 200 and [(c['kind'], c['text'], c['x']) for c in C6] == [('note', 'Old note', 5)], [s, C6])
check('…and no focus on a map that is gone', not (r.get('board') or {}).get('focus'), (r.get('board') or {}).get('focus'))

# a scene whose stored cards don't hold up (never trusted): another DM's NPC, this table's handout gone, markup, a
# note too long, a bad width; its focus on a map that wasn't laid
d = req('GET', '/api/collections/board_scenes/records/' + SC5, tok=SU)[1]['data']
d['cards'] += [{'kind': 'npc', 'ref': NPO['id'], 'title': 'Theirs', 'text': 'Not yours', 'art': '', 'x': 1, 'y': 1, 'w': 100, 'shown': True},
               {'kind': 'note', 'ref': '', 'title': '', 'text': '<img src=x onerror=alert(1)>', 'art': '', 'x': 1, 'y': 1, 'w': 100, 'shown': True},
               {'kind': 'note', 'ref': '', 'title': '', 'text': 'x' * 2001, 'art': '', 'x': 1, 'y': 1, 'w': 100, 'shown': True},
               {'kind': 'note', 'ref': '', 'title': '', 'text': 'Too narrow', 'art': '', 'x': 1, 'y': 1, 'w': 5, 'shown': True},
               {'kind': 'npc', 'ref': NPC['id'], 'title': '<b>Forged</b>', 'text': 'SECRET-698', 'art': 'https://evil.test/x.png', 'x': 2, 'y': 2, 'w': 100, 'shown': False}]
d['focus'] = 9
s, _ = req('PATCH', '/api/collections/board_scenes/records/' + SC5, {'data': d}, SU)
s2, r = scene({'op': 'load', 'id': SC5}, td, T5); C5 = cardsOf(B5)
check('a scene with another DM\'s NPC, a tag, a note too long and a bad width: loads without those cards', s == 200 and s2 == 200 and sorted(c['kind'] for c in C5) == ['handout', 'note', 'npc', 'npc']
      and not any(c.get('ref') == NPO['id'] or c['text'] in ('Too narrow', 'x' * 2001) or '<' in c['text'] for c in C5), [s, s2, C5])
check('…its own table\'s handout card comes back; an NPC card is copied from the NPC again, never from the stored scene', any(c['kind'] == 'handout' and c['ref'] == HO and c['title'] == 'Letter' for c in C5)
      and all((c['title'], c['text'], c['art']) == ('Mara', 'A stout dwarf', 'tok:npcs/innkeeper') for c in C5 if c['kind'] == 'npc'), C5)
check('…and focus on a map it didn\'t lay sets none', not (r.get('board') or {}).get('focus'), (r.get('board') or {}).get('focus'))
s, r = scene({'op': 'undo'}, td, T5); C5 = cardsOf(B5)
check('…Undo brings back the old cards, the handout card too', s == 200 and sorted(c['kind'] for c in C5) == ['handout', 'note', 'npc'], [s, C5])

# a scene saved before cards (no cards or focus key), with exactly 10 map files: same maps, fog and tokens, no cards
T7, B7 = tbl('Old scene')
for w in (800, 700, 600, 500, 400): upmap(T7, td, jpeg(w, 300))
M7 = byOrder(B7); FOG7 = allfog(800, 300)
lay({'place': [{'k': 'c', 'id': ca['id'], 'x': 3, 'y': 2, 'sz': 1, 'sp': 6}]}, T7)
s1, _ = req('POST', '/api/board/fog', {'table': T7, 'fog': {M7[0]['id']: FOG7}}, td)
s, r = scene({'op': 'save', 'name': 'Before cards'}, td, T7); SC7 = (r.get('item') or {}).get('id', '')
rec = req('GET', '/api/collections/board_scenes/records/' + SC7, tok=SU)[1]; d = rec['data']
d.pop('cards', None); d.pop('focus', None)
s2, _ = req('PATCH', '/api/collections/board_scenes/records/' + SC7, {'data': d}, SU)
check('set-up: a 5-map scene (10 files) stored as a scene from before cards', s == 200 and s1 == 200 and s2 == 200 and len(rec['maps']) == 10 and len(M7) == 5, [s, s1, s2, len(rec.get('maps', []))])
card(T6, op='add', kind='note', text='Another note', x=9, y=9, w=100); before6 = sorted(c['text'] for c in cardsOf(B6))
s, r = scene({'op': 'load', 'id': SC7}, td, T6); nb = r.get('board') or {}; M6 = byOrder(B6)
check('…it loads: the same five maps', s == 200 and [(m['w'], m['h']) for m in M6] == [(m['w'], m['h']) for m in M7], [s, r if s != 200 else [(m['w'], m['h']) for m in M6]])
fogs = dict(((r.get('fogged') or {}).get('mf') or {})); fogs.update(nb.get('fog') or {})
check('…the fog on its new first map', len(M6) == 5 and fogs.get(M6[0]['id']) == FOG7 and len(fogs) == 1, fogs)
check('…the character on its square', [(t['x'], t['y']) for t in nb.get('tokens', []) if t['id'] == ca['id']] == [(3, 2)], nb.get('tokens'))
check('…and no cards (the board\'s own went, as with any load)', cardsOf(B6) == [] and not nb.get('focus'), cardsOf(B6))
s, r = scene({'op': 'undo'}, td, T6)
check('…Undo brings the board\'s cards back', s == 200 and sorted(c['text'] for c in cardsOf(B6)) == before6 and len(before6) == 2, [s, cardsOf(B6), before6])

# map names (#1039): saved, loaded at another table, undone; a hidden map's stays with the DM
(T9, B9), (T10, B10) = tbl('Named maps'), tbl('Named maps there')
upmap(T9, td, jpeg(800, 600), 'Abandoned mine'); upmap(T9, td, jpeg(640, 480), 'Gothic crypt'); upmap(T9, td, jpeg(500, 400)); upmap(T10, td, jpeg(300, 300), 'Village tavern')
lay({'maps': [{'id': byOrder(B9)[1]['id'], 'hidden': True}]}, T9)
names = lambda bid, tok=td: [m.get('name') for m in sorted(maps(bid, tok), key=lambda m: m['order'])]
s, r = scene({'op': 'save', 'name': 'Named'}, td, T9); SC9 = (r.get('item') or {}).get('id', '')
s2, r2 = scene({'op': 'load', 'id': SC9}, td, T10)
check('#1039: a scene loaded at a second table brings the maps\' names, none for a map without one', s == 200 and s2 == 200 and names(B10) == ['Abandoned mine', 'Gothic crypt', ''], [s, s2, names(B10)])
check('…a hidden map\'s name stays with the DM', names(B10, ta) == ['Abandoned mine', ''] and 'crypt' not in json.dumps(maps(B10, ta)), names(B10, ta))
s, r = scene({'op': 'undo'}, td, T10); check('…Undo brings back the table\'s own map, name and all', s == 200 and names(B10) == ['Village tavern'], [s, names(B10)])
d = req('GET', '/api/collections/board_scenes/records/' + SC9, tok=SU)[1]['data']
d['maps'][0]['name'] = ' <img src=x>\n' + 'x' * 80; d['maps'][1]['name'] = {'a': 1}; d['maps'][2]['name'] = None
s, _ = req('PATCH', '/api/collections/board_scenes/records/' + SC9, {'data': d}, SU); s2, _ = scene({'op': 'load', 'id': SC9}, td, T10)
check('…a stored name is cleaned again on a load: no markup, 60 characters', s == 200 and s2 == 200 and names(B10)[0] == '‹img src=x> ' + 'x' * 48 and names(B10)[2] == '' and '<' not in json.dumps(names(B10)), [s, s2, names(B10)])
for m in d['maps']: m.pop('name', None)
s, _ = req('PATCH', '/api/collections/board_scenes/records/' + SC9, {'data': d}, SU); s2, _ = scene({'op': 'load', 'id': SC9}, td, T10)
check('…and a scene saved before names loads, its maps without one', s == 200 and s2 == 200 and names(B10) == ['', '', ''], [s, s2, names(B10)])
scene({'op': 'delete', 'id': SC9})

# 12 maps: the scene keeps 24 files; a dense one (walls on every map) is too big, and leaves the board as it was
T8, B8 = tbl('Twelve maps')
for i in range(12): upmap(T8, td, jpeg(2000, 1500))
M8 = byOrder(B8)
s, r = scene({'op': 'save', 'name': 'Twelve'}, td, T8); SC8 = (r.get('item') or {}).get('id', '')
rec = req('GET', '/api/collections/board_scenes/records/' + SC8, tok=SU)[1] if SC8 else {}
check('a 12-map scene saves, with 24 files', len(M8) == 12 and s == 200 and r['item']['maps'] == 12 and len(rec.get('maps', [])) == 24, [len(M8), s, r if s != 200 else len(rec.get('maps', []))])
segs = [{'i': 'w%06d' % j, 'a': [1000 + j, 1000 + j % 400, 1999 - j, 1499 - j % 300], 'k': 'w'} for j in range(400)]
pw = [req('PATCH', '/api/collections/board_maps/records/' + m['id'], {'walls': segs}, SU)[0] for m in M8]
n8 = scene({'op': 'list'}, td, T8)[1]['n']
s, r = scene({'op': 'save', 'name': 'Too dense'}, td, T8)
check('a dense 12-map scene (400 walls a map) is refused: sceneBig, nothing saved', pw == [200] * 12 and s == 400 and 'too much' in json.dumps(r) and scene({'op': 'list'}, td, T8)[1]['n'] == n8, [pw, s, r])
wallsSU = lambda bid: [(m['id'], len(m.get('walls') or [])) for m in sorted(maps(bid, SU), key=lambda m: m['order'])]   # walls are hidden fields since #770: read as the superuser
before8 = wallsSU(B8)
s, r = scene({'op': 'load', 'id': SC7}, td, T8)
check('…and a load over that board (its Undo too big) is refused the same way, the board untouched', s == 400 and 'too much' in json.dumps(r) and wallsSU(B8) == before8 and sum(n for _, n in before8) == 12 * 400
      and scene({'op': 'list'}, td, T8)[1]['undo'] is False, [s, r])

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
