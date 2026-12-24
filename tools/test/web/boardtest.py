# Server test of the map-mode board (phase 1 job 1; server/pb_hooks/board.pb.js, board_utils.js, board_hooks.js,
# server/board_maps.go, pb_migrations/1764100000_board.js; spec: the project doc claude/map-mode-spec.md).
# Why: every board at a table reads this record live, and it carries where everyone stands and what players may know
# of the DM's enemies. So this pins Menno's decisions of 18 Nov:
#   • who reads a board: the table's DM and the players seated at it; nobody else, nobody signed out
#   • nobody writes it through the records API; the routes check who: anyone at the table moves any token (decision 3
#     as changed 23:13); in a fight only the active token, within its speed (twice with Dash); undo and redo for
#     everyone, one shared history; the DM's lock stops everyone else; only the DM places and locks
#   • enemies on the board: names, bloodied, down and conditions only, never HP or AC (decision 1)
#   • map pictures: only the DM uploads or removes; stored as fresh JPEGs without metadata, at most 4096 px (2048 px
#     for phones); a hidden map isn't readable by players; at most 5; a decompression bomb is refused; files leave the disk
#   • a map's name (#1039, 23 Dec): stored clean at the upload, read by whoever may read the map (a list, a view, an
#     expand, a live update), so never a hidden map's by a player; no filter or sort on it, or it would tell them anyway
# Uses a code table (no D&D Beyond campaign needed) and its own accounts (brdd, brda, brdb, brdo).
# Needs the server's data folder to look on disk: PB_DATA (default /home/claude/pbtest/pb_data, tools/devserver.sh).
# Run: python3 tools/test/web/boardtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import random
import json, os, struct, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid, zlib
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its uploads and code tries don't share 127.0.0.1's allowances with the other board tests (#341, #351)
req = functools.partial(_http.req, xff=ADDR)
DATA = os.environ.get('PB_DATA') or os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data')
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()   # carries GPS and camera tags

def form(data, fname='m.jpg', ftype='image/jpeg', name=None):   # name: the map's own name (#1039), sent before the picture
    k = uuid.uuid4().hex
    out = b'' if name is None else ('--%s\r\nContent-Disposition: form-data; name="name"\r\n\r\n' % k).encode() + (name if isinstance(name, bytes) else name.encode()) + b'\r\n'
    out += ('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (k, fname, ftype)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k
def upmap(table, tok, data=PHOTO, **kw):
    for _ in range(2):
        body, ct = form(data, **kw); s, d = req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype=ct)
        if s != 429: return s, d
        time.sleep(61)
    return s, d
def png_bomb(w, h):
    row = b'\x00' + b'\x00' * (3 * w); z = zlib.compressobj(9); body = b''.join(z.compress(row) for _ in range(h)) + z.flush()
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', body) + chunk(b'IEND', b'')
def jpeg_size(b):   # (w, h) from the first SOFn, and whether any APPn (EXIF, XMP…) besides JFIF is there
    i, app = 2, False
    while i < len(b):
        m = b[i+1]; ln = struct.unpack('>H', b[i+2:i+4])[0]
        if 0xe1 <= m <= 0xef: app = True
        if m in (0xc0, 0xc1, 0xc2): return (struct.unpack('>H', b[i+7:i+9])[0], struct.unpack('>H', b[i+5:i+7])[0]), app
        i += 2 + ln
    return None, app

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (to, io_) = user('brdd'), user('brda'), user('brdb'), user('brdo')
ca, cb, co = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(to, io_, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Board test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)

# ── Opening and reading ──────────────────────────────────────────────────────────
s, r = req('POST', '/api/board/open', {'table': T}, ta); check('a seated player opens the table\'s board (made the first time)', s == 200 and r['board']['id'] and r['board']['grid']['sq'] == 100, r)
BID = r['board']['id'] if s == 200 else ''
s, r = req('POST', '/api/board/open', {'table': T}, td); check('…the DM gets the same board', s == 200 and r['board']['id'] == BID, r)
s, _ = req('POST', '/api/board/open', {'table': T}, to); check('someone not at the table: 404', s == 404)
s, _ = req('POST', '/api/board/open', {'table': 'nosuchtable0001'}, td); check('…a table that doesn\'t exist: the same 404', s == 404)
s, _ = req('POST', '/api/board/open', {'table': T}); check('signed out: 401', s == 401)
view = lambda tok: req('GET', '/api/collections/boards/records/' + BID, tok=tok)
check('players and the DM read it through the records API (what the board listens to live)', view(ta)[0] == 200 and view(tb)[0] == 200 and view(td)[0] == 200)
s, l = req('GET', '/api/collections/boards/records', tok=to); check('an outsider can\'t read it or find it in a list', view(to)[0] == 404 and s == 200 and l['items'] == [], l)
check('signed out can\'t read it', view(None)[0] in (401, 403, 404))
for tok, who in [(ta, 'a player'), (td, 'the DM')]:
    s1, _ = req('PATCH', '/api/collections/boards/records/' + BID, {'locked': True, 'tokens': []}, tok)
    s2, _ = req('POST', '/api/collections/boards/records', {'table': T}, tok)
    s3, _ = req('DELETE', '/api/collections/boards/records/' + BID, tok=tok)
    check(who + ' can\'t write, make or delete it through the records API', s1 >= 400 and s2 >= 400 and s3 >= 400, [s1, s2, s3])

# ── The DM's layout ─────────────────────────────────────────────────────────────
lay = lambda tok, b: req('POST', '/api/board/layout', dict(b, table=T), tok)
s, _ = lay(ta, {'locked': True}); check('a player can\'t change the layout (404)', s == 404)
s, r = lay(td, {'grid': {'sq': 70, 'ox': 3, 'oy': 4}, 'place': [{'k': 'c', 'id': ca['id'], 'x': 1, 'y': 1, 'sp': 6}, {'k': 'c', 'id': cb['id'], 'x': 3, 'y': 1, 'sp': 6}]})
check('the DM sets the grid and places the party', s == 200 and r['board']['grid']['sq'] == 70 and len(r['board']['tokens']) == 2, r)
s, r = lay(td, {'place': [{'k': 'c', 'id': co['id'], 'x': 0, 'y': 0}]}); check('…but not a character from outside the table (400)', s == 400, r)
s, r = lay(td, {'place': [{'k': 'f', 'id': 'gob1', 'x': 0, 'y': 0}]}); check('…nor an enemy that isn\'t in the fight', s == 400, r)
s, r = lay(td, {'grid': {'sq': 5}}); check('…and a bad grid is refused', s == 400, r)
s, r = lay(td, {'grid': {'sq': 55}, 'maps': [{'id': 'nosuchmap000001'}]}); s2, v = view(td)
check('a change with one bad part saves nothing of it (the grid stays 70)', s == 400 and v['grid']['sq'] == 70, [s, v.get('grid')])

# ── Moving in free mode ──────────────────────────────────────────────────────────
mv = lambda tok, cid, x, y, **kw: req('POST', '/api/board/move', dict({'table': T, 'id': cid, 'x': x, 'y': y}, **kw), tok)
s, r = mv(ta, ca['id'], 9, 9); check('free mode: a player moves their own token anywhere', s == 200 and [t for t in r['board']['tokens'] if t['id'] == ca['id']][0]['x'] == 9, r)
s, r = mv(ta, cb['id'], 4, 4); check('…and anyone else\'s too (decision 3, 23:13)', s == 200, r)
s, _ = mv(to, ca['id'], 0, 0); check('…an outsider: 404', s == 404)
lay(td, {'locked': True})
s, r = mv(ta, ca['id'], 8, 8); check('the DM\'s lock stops players', s == 400, r)
s, r = mv(td, cb['id'], 5, 5); check('…not the DM', s == 200, r)
lay(td, {'locked': False})
s, r = mv(ta, ca['id'], 9.5, 1); check('half squares are refused', s == 400, r)

# ── Enemies: what players may know (decision 1) ─────────────────────────────────────────
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'copies': [{'id': 'cp01', 't': 'gob1', 'name': 'Goblin boss', 'max': 21, 'hp': 9, 'cond': ['Prone']}, {'id': 'cp02', 't': 'gob1', 'name': 'Goblin', 'max': 7, 'hp': 0}], 'num': {}, 'init': {}}
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td); check('the DM saves a fight', s == 200)
s, v = view(ta); foes = v.get('foes') or []
check('players see each enemy\'s name, bloodied, down and conditions', s == 200 and len(foes) == 2 and foes[0]['b'] is True and foes[1]['d'] is True and foes[0]['cond'] == ['Prone'], v)
# the whole record but the party summary, which carries the seated characters' own HP on purpose (#252, Menno 19 Nov);
# the summary holds those characters only, never an enemy
raw = json.dumps({k: x for k, x in v.items() if k != 'party'})
check('…the party summary holds seated characters only, no enemy', all(p.get('id') in (ca['id'], cb['id']) for p in v.get('party') or []), v.get('party'))
check('…never HP, AC, attacks or the type (nothing of 21, 15, Scimitar in the record)', 'Scimitar' not in raw and '"hp"' not in raw and '"ac"' not in raw and '"max"' not in raw, foes)
s, r = lay(td, {'place': [{'k': 'f', 'id': 'cp01', 'x': 6, 'y': 2, 'sz': 2}]}); check('the DM places an enemy from the fight', s == 200, r)
s, r = mv(ta, 'cp01', 7, 2); check('a player may move an enemy outside a fight', s == 200, r)
fight['copies'] = fight['copies'][1:]; req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
s, v = view(ta); check('an enemy that leaves the fight leaves the board, token and all', all(t['id'] != 'cp01' for t in v['tokens']) and all(f['id'] != 'cp01' for f in v['foes']), v)

big_fight = {'types': {'gob1': gob}, 'copies': [{'id': 'cx%02d' % i, 't': 'gob1', 'name': '🐉' * 60, 'max': 9, 'hp': 3, 'cond': ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious']} for i in range(40)], 'num': {}, 'init': {}}
s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': big_fight}, td); s2, v = view(ta)
check('the largest fight (40 copies, 60-emoji names, every condition) still saves and reaches the board', s == 200 and len(v.get('foes') or []) == 40, [s, r if s != 200 else ''])
req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)

# ── Turn mode: the active token only, within its speed ─────────────────────────────────────
now = int(time.time() * 1000)
req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': now, 'round': 1, 'cur': 0, 'list': [{'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Corwin', 't': 10, 'c': cb['id']}]}}, td)
lay(td, {'place': [{'k': 'c', 'id': ca['id'], 'x': 0, 'y': 0, 'sp': 6}]})
s, r = mv(tb, cb['id'], 6, 6); check('turn mode: a token can\'t move before its turn', s == 400, r)
s, r = mv(ta, ca['id'], 4, 0); check('…the active player moves within their speed (4 of 6 squares)', s == 200 and r['board']['turn']['used'][ca['id']] == 4, r)
s, r = mv(ta, ca['id'], 7, 0); check('…3 more is past their speed (400)', s == 400, r)
s, r = mv(ta, ca['id'], 7, 3, dash=True); check('…with Dash, up to twice (7 of 12)', s == 200, r)
s, r = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 14, 'y': 3, 'dash': True, 'over': True}, ta)
rec = req('GET', '/api/collections/boards/records/' + r['board']['id'], None, ta)[1] if s == 200 else {}
check('…past even that once the player confirms ("Move anyway?"): it goes and the history says 2 squares past', s == 200 and ((rec.get('hist') or {}).get('lu') or {}).get('o') == 2, [s, r, rec.get('hist')])   # the history's last entry (#329)
s, r = req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 6, 'y': 6, 'over': True}, tb)
check('…but over never moves a token out of its turn (400)', s == 400, r)
s, r = mv(td, cb['id'], 30, 30); check('…the DM moves anyone, however far', s == 200, r)
req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': now, 'round': 1, 'cur': 1, 'list': [{'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Corwin', 't': 10, 'c': cb['id']}]}}, td)
s, r = mv(ta, cb['id'], 31, 31); check('the next turn: the active token moves, here by another player for them', s == 200, r)
s, r = mv(ta, ca['id'], 7, 4); check('…and the last one can\'t any more', s == 400, r)

# ── Undo and redo: one shared history; in a fight the DM and the turn's player only (#389) ───────────────────────────────────
hist = lambda tok, d: req('POST', '/api/board/' + d, {'table': T}, tok)
pos = lambda r, cid: [(t['x'], t['y']) for t in r['board']['tokens'] if t['id'] == cid][0]
s, r = hist(tb, 'undo'); check('a player undoes the last move of this turn (Corwin back to where he was)', s == 200 and pos(r, cb['id']) == (30, 30) and r['done']['by'] == ia, r)
s, r = hist(ta, 'redo'); check('in a fight another player can\'t redo it (403: only the DM and the player whose turn it is, Menno 26 Nov, #389)', s == 403, r)
s, r = hist(tb, 'redo'); check('…the player whose turn it is redoes it', s == 200 and pos(r, cb['id']) == (31, 31), r)
s, r = hist(tb, 'undo'); s2, r2 = hist(tb, 'undo'); check('in a fight a player can\'t undo a move from an earlier turn (400)', s == 200 and s2 == 400, [s, s2, r2])
hist(tb, 'redo')
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)   # the fight ends: free mode again
s, r = hist(tb, 'undo'); check('outside a fight anyone undoes any move', s == 200, r)
hist(tb, 'redo')
s, r = hist(to, 'undo'); check('an outsider can\'t undo (404)', s == 404)
lay(td, {'locked': True})
s, r = hist(ta, 'undo'); check('locked: players can\'t undo', s == 400, r)
s, r = hist(td, 'undo'); check('…the DM can', s == 200 and pos(r, cb['id']) == (30, 30), r)
lay(td, {'locked': False})
s, r = mv(td, cb['id'], 32, 32); s2, r2 = hist(ta, 'redo'); check('a new move clears redo', s == 200 and s2 == 200 and pos(r2, cb['id']) == (32, 32) and not r2['board']['canRedo'], r2)

# ── Map pictures ──────────────────────────────────────────────────────────────────
s, _ = upmap(T, ta); check('a player can\'t upload a map (404)', s == 404)
s, d = upmap(T, td); check('the DM uploads a map (a photo with GPS and camera tags)', s == 200 and d.get('id'), d)
MID = d.get('id', '')
s, mrec = req('GET', '/api/collections/board_maps/records/' + MID, tok=ta); check('a seated player reads the map record', s == 200, mrec)
ftok = req('POST', '/api/files/token', tok=td)[1]['token']   # the DM: a player reads the masked copy instead (#398, boardmasktest)
s, img = req('GET', '/api/files/board_maps/%s/%s?token=%s' % (MID, mrec.get('file', ''), ftok))
size, app = jpeg_size(img) if s == 200 else (None, True)
check('…and its file, a fresh JPEG without EXIF or other metadata', s == 200 and img[:2] == b'\xff\xd8' and not app and b'Exif' not in img, [s, size])
s, img2 = req('GET', '/api/files/board_maps/%s/%s' % (MID, mrec.get('file', '')))
check('…not without a file token', s in (401, 403, 404))
otok = req('POST', '/api/files/token', tok=to)[1]['token']
s, _ = req('GET', '/api/files/board_maps/%s/%s?token=%s' % (MID, mrec.get('file', ''), otok)); check('…nor with an outsider\'s token', s in (403, 404))
big = png_bomb(4800, 1650)
s, d = upmap(T, td, data=big, fname='big.png', ftype='image/png'); check('a 4800 × 1650 map is made at most 4096 px, 2048 for phones', s == 200 and d['w'] == 4096 and abs(d['h'] - 1408) <= 1, d)
if s == 200:
    r2 = req('GET', '/api/collections/board_maps/records/' + d['id'], tok=td)[1]
    sm = req('GET', '/api/files/board_maps/%s/%s?token=%s' % (d['id'], r2['small'], req('POST', '/api/files/token', tok=td)[1]['token']))[1]
    check('…the phone copy is 2048 px on its long side', jpeg_size(sm)[0][0] == 2048 and abs(jpeg_size(sm)[0][1] - 704) <= 1, jpeg_size(sm)[0])
s, d = upmap(T, td, data=png_bomb(4898, 4898), fname='bomb.png', ftype='image/png'); check('a small file that unpacks into 24 MP is refused (400; the review\'s 313 MB picture)', s == 400, d)
s, d = upmap(T, td, data=b'not a picture', fname='x.jpg'); check('not a picture: 400', s == 400, d)
s, r = lay(td, {'maps': [{'id': MID, 'hidden': True, 'x': 100, 'scale': 2}]}); check('the DM hides and places a map', s == 200 and [m for m in r['maps'] if m['id'] == MID][0]['hidden'] is True, r)
s, _ = req('GET', '/api/collections/board_maps/records/' + MID, tok=ta); check('…a hidden map isn\'t readable by players', s == 404)
s, _ = req('GET', '/api/files/board_maps/%s/%s?token=%s' % (MID, mrec.get('file', ''), req('POST', '/api/files/token', tok=ta)[1]['token'])); check('…nor its file', s in (403, 404))
s, _ = req('POST', '/api/collections/board_maps/records', {'board': BID}, td); check('nobody makes a map through the records API', s >= 400)
ups = [upmap(T, td)[0] for _ in range(10)]; check('the 12th map is accepted', ups == [200] * 10, ups)
s, d = upmap(T, td); check('at most 12 maps a board (400, mapFull)', s == 400 and 'has 12 maps already' in json.dumps(d), d)
s, _ = req('DELETE', '/api/board/map/' + MID, tok=ta); check('a player can\'t remove a map (404)', s == 404)
path = os.path.join(DATA, 'storage', mrec.get('collectionId', ''), MID)
def jpgs():
    # PocketBase deletes the folder in the background, so it can vanish between looking and listing (#749): no files
    try: return [f for f in os.listdir(path) if f.endswith('.jpg')]
    except FileNotFoundError: return []
had = len(jpgs()) == 2
s, _ = req('DELETE', '/api/board/map/' + MID, tok=td)
# PocketBase removes a deleted record's files in the background (core/base.go, routine.FireAndForget), so the answer can
# arrive before the files are gone. Wait for that state, up to 3 s (REVIEW.md R13), instead of checking once (#251).
gone_by = time.time() + 3
while jpgs() and time.time() < gone_by: time.sleep(0.05)
check('the DM removes a map, and both its files leave the disk', s == 200 and had and not jpgs(), [s, had])

# ── Map names (#1039): a table of their own, so the 12 maps above don't count ─────────────────────────────────
class Live:   # a minimal PocketBase realtime client (server-sent events), as boardrolestest.py's
    def __init__(self, tok, topics):
        self.events = []
        self.r = urllib.request.urlopen(urllib.request.Request(_http.B + '/api/realtime', headers={'Accept': 'text/event-stream', 'X-Forwarded-For': ADDR}), timeout=60)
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
    def got(self, pred, secs=5):
        t = time.time()
        while time.time() - t < secs:
            if any(pred(e.get('record') or {}) for e in list(self.events)): return True
            time.sleep(0.05)
        return False

s, m = req('POST', '/api/tables', {'name': 'Map names', 'dm': True}, td); TN = m['table']['id']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': m['code'], 'character': c['id']}, tok)
s, _ = req('POST', '/api/tables/codm', {'table': TN, 'character': cb['id']}, td)
BN = req('POST', '/api/board/open', {'table': TN}, td)[1]['board']['id']
named = lambda name, tok=td: (lambda r: r[1].get('id', '') if r[0] == 200 else 'refused %d' % r[0])(upmap(TN, tok, name=name))
mapv = lambda mid, tok: req('GET', '/api/collections/board_maps/records/' + mid, tok=tok)
mapl = lambda tok, more='': req('GET', '/api/collections/board_maps/records?perPage=50&filter=' + urllib.parse.quote('board="%s"' % BN) + more, tok=tok)[1].get('items', [])
MINE = named('Abandoned mine')
check('1 an upload with a name keeps it: the DM, the co-DM and a seated player read it', s == 200 and [mapv(MINE, t)[1].get('name') for t in (td, tb, ta)] == ['Abandoned mine'] * 3, [s, MINE, mapv(MINE, ta)])
check('1 …in a list too', [[x.get('name') for x in mapl(t)] for t in (td, tb, ta)] == [['Abandoned mine']] * 3, mapl(ta))
s, r = mapv(MINE, to); check('1 …someone not at the table doesn\'t', s == 404 and mapl(to) == [] and mapv(MINE, None)[0] in (401, 403, 404), [s, r])
CRYPT = named('Gothic crypt', tb); check('1 …the co-DM\'s upload keeps its name as well', mapv(CRYPT, ta)[1].get('name') == 'Gothic crypt', CRYPT)
for why, sent, want in [('no name', None, ''), ('only spaces', '  \t \u00a0 ', ''), ('markup', '<b>x</b>', '‹b>x‹/b>'),
                        ('line breaks and control characters', ' Old\r\nmine\t\tlevel\x002 ', 'Old mine level 2'), ('emoji and accents', 'Café 🐉 forêt', 'Café 🐉 forêt'),
                        ('61 characters', 'a' * 61, 'a' * 60), ('70 four-byte emoji, cut in the middle of the 61st', '🐉' * 70, '🐉' * 60),
                        ('a cut in the middle of a letter that would show', 'Ab' + ' ' * 200 + '🐉' * 30, 'Ab ' + '🐉' * 9), ('bytes that are no text', b'Mi\xffne\xc3', 'Mine')]:
    mid = named(sent); got = mapv(mid, td)[1].get('name'); check('2 %s: stored as %r' % (why, want[:20]), got == want, [mid, got])
    req('DELETE', '/api/board/map/' + mid, tok=td)
check('2 a player\'s upload with a name is refused (404)', named('Player map', ta) == 'refused 404' and len(mapl(td)) == 2)
res = [req('PATCH', '/api/collections/board_maps/records/' + MINE, {'name': 'Renamed'}, t)[0] for t in (ta, tb, td)]
check('2 nobody renames a map through the records API, the DM neither', all(x in (403, 404) for x in res) and mapv(MINE, td)[1].get('name') == 'Abandoned mine', res)

# live: nobody may follow board_maps itself (realtime_guard.go recordTopic), so a map comes live as the board's expand.
# First that a shown map's name does come, or the hidden map's part below would pass with nothing working.
place = lambda mid, **kw: (lambda r: (r[0], ((r[1] or {}).get('board') or {}).get('v', 0)))(req('POST', '/api/board/layout', {'table': TN, 'maps': [dict({'id': mid}, **kw)]}, td))
onb = lambda r, mid: next((x for x in (r.get('expand') or {}).get('board_maps_via_board') or [] if x['id'] == mid), {})
lv = Live(ta, ['boards/' + BN + '?options=' + urllib.parse.quote(json.dumps({'query': {'expand': 'board_maps_via_board'}}))])
s, _ = place(MINE, x=40)
check('3 a player\'s live update carries a shown map\'s name', lv.sub == 204 and s == 200 and lv.got(lambda r: onb(r, MINE).get('x') == 40 and onb(r, MINE).get('name') == 'Abandoned mine'), [lv.sub, s, lv.events])
s, v = place(MINE, hidden=True); s2, _ = place(MINE, x=41); s3, _ = place(CRYPT, x=70)
seen = lv.got(lambda r: onb(r, CRYPT).get('x') == 70 and onb(r, CRYPT).get('name') == 'Gothic crypt')   # the last change has come, so what the hiding sent has too
after = [e for e in lv.events if (e.get('record') or {}).get('v', 0) >= v]
check('3 the DM hides it, and moves it while hidden: no live update tells the player its name', [s, s2, s3] == [200] * 3 and v and seen and after and 'Abandoned' not in json.dumps(after), [s, s2, s3, v, seen, after])
s, r = mapv(MINE, ta); check('3 …no view', s == 404 and 'Abandoned' not in json.dumps(r), [s, r])
check('3 …no list, which still names the shown map', [x.get('name') for x in mapl(ta)] == ['Gothic crypt'], mapl(ta))
s, r = req('GET', '/api/collections/boards/records/%s?expand=board_maps_via_board' % BN, tok=ta)
exp = (r.get('expand') or {}).get('board_maps_via_board') or []
check('3 …no expand of the board, which names the shown map too', s == 200 and [x.get('name') for x in exp] == ['Gothic crypt'] and 'Abandoned' not in json.dumps(r), [s, exp])
check('3 …the DM and the co-DM still read it', [mapv(MINE, t)[1].get('name') for t in (td, tb)] == ['Abandoned mine'] * 2)

# a filter or a sort would tell a hidden map's name one question at a time. Each has a twin on "order", which isn't
# hidden and is answered: so the 400 is about the name, not about how the question is spelled
for coll, key, tpl in [('board_maps', 'filter', '%s ~ "Aband"'), ('board_maps', 'filter', '%s !~ "Aband"'), ('board_maps', 'sort', '%s'), ('board_maps', 'sort', '-%s'),
                       ('boards', 'filter', 'board_maps_via_board.%s ~ "Aband"'), ('boards', 'filter', 'board_maps_via_board.%s !~ "Aband"'), ('boards', 'sort', 'board_maps_via_board.%s'),
                       ('boards', 'filter', '@collection.board_maps.%s ~ "Aband"'), ('board_maps', 'filter', '@collection.board_maps.%s !~ "Aband"')]:
    ask = lambda f: req('GET', '/api/collections/%s/records?%s=%s' % (coll, key, urllib.parse.quote(tpl % f)), tok=ta)
    s, r = ask('name'); s2, _ = ask('order')
    check('4 a player\'s %s %s on %s is refused' % (key, tpl % 'name', coll), (s, s2) == ((403, 403) if '@collection' in tpl else (400, 200)), [s, s2, r])   # PocketBase keeps @collection in a query for superusers
req('POST', '/api/tables/delete', {'table': TN}, td)

# ── Gone with the table ────────────────────────────────────────────────────────────
s, _ = req('POST', '/api/tables/delete', {'table': T}, td)
s2, l = req('GET', '/api/collections/boards/records?filter=' + urllib.parse.quote('id="%s"' % BID), tok=_su())
s3, l3 = req('GET', '/api/collections/board_maps/records', tok=_su())
check('deleting the table deletes its board and maps', s == 200 and s2 == 200 and l['items'] == [] and all(m['board'] != BID for m in l3['items']), [s, l, l3])
sys.exit(0 if all_ok() else 1)
