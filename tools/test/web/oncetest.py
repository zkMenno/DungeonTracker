# Server test for one-time keys (#1202; spec: project doc claude/once-keys-spec.md; server/pb_hooks/once_utils.js): a press
# that reaches the server twice counts once. Eight changes: the DM's HP on a character, an enemy's HP from the table
# screen, a scene load, a gift, a request, the DM's item, a chest pick and a put-back. Each check fails without the keys,
# except those marked (guard).
#   1 the same body and key, SAME pairs at one moment (two open connections, the last byte of both sent together) and
#     LATER pairs 3 seconds apart: one change, both answers 200
#   2 (guard) two keys, and no key at all, count twice
#     (a scene load excepted: its Undo stays the board from before while nothing changed, 4)
#   3 one press on a character at 0 HP: one failed death save. 4 Undo after a doubled load: the board from before it
#   5 (guard) a refused press leaves no key; a key of another shape is refused
#   6 (guard) another account's same key is its own; who lost the right gets the refusal of a new press, no numbers
#   10 (guard; the forced case is hurt-note.js) the DM, the co-DM and two table screens at once: no hit lost (#1181)
#   7 nobody reads or writes once_keys. 8 the hourly clean-up, down() and up again. 9 a restart between the two
# Checks 8 and 9 run on a copy of the database with a server of its own (port PB_PORT + 5).
# Run: bash tools/verify.sh oncetest, or python3 tools/test/web/oncetest.py [server URL]. SAME=20 for the long run.
import http.client, json, os, random, shutil, socket, sqlite3, subprocess, sys, tempfile, threading, time, urllib.parse, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, _su, user, check, all_ok, upmap, jpeg
import _http
from screenjoin import screen_join
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
SAME, LATER = int(os.environ.get('SAME', '6')), int(os.environ.get('LATER', '1'))
WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
R = uuid.uuid4().hex[:5]; ADDR = '10.249.%d.%d' % (random.randint(1, 250), random.randint(1, 250)); N = [0]
q = urllib.parse.quote; SU = _su()
def req(*a, **k): return _http.req(*a, **dict({'xff': ADDR}, **k))
def ok(r): assert r[0] == 200, r; return r[1]
def rows(col, f): return ok(req('GET', '/api/collections/%s/records?perPage=500&filter=%s' % (col, q(f)), tok=SU))['items']
def rec(col, i): return ok(req('GET', '/api/collections/%s/records/%s' % (col, i), tok=SU))
def patch(col, i, b): return ok(req('PATCH', '/api/collections/%s/records/%s' % (col, i), b, SU))
def drop(col, f): [req('DELETE', '/api/collections/%s/records/%s' % (col, x['id']), tok=SU) for x in rows(col, f)]
def key(): return ''.join(random.choice('abcdefghijklmnopqrstuvwxyz0123456789') for _ in range(20))
def acc(n): N[0] += 1; return user('on%s%s%d' % (n, R, N[0]))

def pair(r):
    """The request r = (path, body, token) twice at the same moment → both (status, answer)."""
    path, body, tok = r; data = json.dumps(body).encode(); h = urllib.parse.urlparse(_http.B)
    head = 'POST %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nX-Forwarded-For: %s\r\nContent-Type: application/json\r\nContent-Length: %d\r\nAuthorization: %s\r\n\r\n' % (path, h.netloc, ADDR, len(data), tok)
    socks = [socket.create_connection((h.hostname, h.port), 60) for _ in range(2)]
    for s in socks: s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1); s.sendall(head.encode() + data[:-1])
    go, out = threading.Barrier(2), [None, None]
    def fire(i):
        go.wait(); socks[i].sendall(data[-1:]); a = http.client.HTTPResponse(socks[i], method='POST'); a.begin(); out[i] = (a.status, json.loads(a.read() or b'null')); socks[i].close()
    th = [threading.Thread(target=fire, args=(i,)) for i in range(2)]; [t.start() for t in th]; [t.join() for t in th]
    return out
send = lambda r: req('POST', r[0], r[1], r[2])
once = lambda r, k: (r[0], dict(r[1], once=k), r[2])

STAMP = '2026-11-18T10:00:00.000Z'
COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/900000002.json','utf8'));const c=m.compact(j.data||j);c.syncedAt=process.argv[2];process.stdout.write(JSON.stringify(c));'''
DATA = json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, STAMP]))
POTION = {'id': 502, 'name': 'Potion of Healing', 'qty': 5, 'filter': 'Potion'}
class World:
    """A code table: its DM, Pip and Bree seated with a tracker (together() puts them in one campaign), a goblin at 20 of 20, a map, a table screen."""
    def __init__(w):
        (w.dm, w.dmid), (w.pip, w.pipid), (w.bree, w.breeid) = acc('dm'), acc('pip'), acc('bree'); w.camp = str(random.randint(960000000, 969999999))
        w.ca, w.pa = w.char(w.pip, w.pipid, 900000002); w.cb, w.pb = w.char(w.bree, w.breeid, 900000003)
        m = ok(req('POST', '/api/tables', {'name': 'Once ' + R, 'dm': True}, w.dm)); w.T, w.code = m['table']['id'], m['code']
        for t, c in ((w.pip, w.ca), (w.bree, w.cb)): ok(req('POST', '/api/tables/join', {'code': w.code, 'character': c}, t))
        w.bid = ok(req('POST', '/api/board/open', {'table': w.T}, w.dm))['board']['id']; ok(upmap(w.T, w.dm, jpeg(2000, 1000), ADDR)); w.fight()
        ok(req('POST', '/api/board/layout', {'table': w.T, 'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}, 'place': [
            {'k': 'c', 'id': w.ca, 'x': 2, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'gobc1', 'x': 8, 'y': 2, 'sz': 1, 'sp': 6}]}, w.dm))
        L = ok(req('POST', '/api/board/link', {'table': w.T}, w.dm)); w.screen = ok(screen_join(req, SU, {'code': L['code']}))['token']
        w.scene = ok(req('POST', '/api/board/scene', {'table': w.T, 'op': 'save', 'name': 'Cave'}, w.dm))['item']['id']
        w.item = ok(req('POST', '/api/homebrew', {'table': w.T, 'name': 'Lamp', 'filter': 'Other Gear'}, w.dm))['item']['id']
    def char(w, tok, uid, ddb):
        c = ok(req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': uid, 'data': dict(DATA, id=ddb, inventory=[POTION]), 'visibility': 'party'}, tok))['id']
        return c, ok(req('POST', '/api/collections/play/records', {'character': c, 'state': {'stamp': STAMP, 'hp': 40, 'temp': 0, 'at': {'hp': 1000}, 'by': {'hp': 'phone1'}}}, tok))['id']
    def together(w):   # both verified in one campaign (the server sets that from D&D Beyond's answer only, so past it, and before each gift)
        d = sqlite3.connect(os.path.join(WORK, 'pb_data', 'data.db'), timeout=20); d.execute('UPDATE characters SET campaign = ?, verified = 1 WHERE id IN (?, ?)', (w.camp, w.ca, w.cb)); d.commit(); d.close()
        drop('item_gifts', 'campaign="%s"' % w.camp)
    def fight(w, hp=20):
        f = {'types': {'gob1': {'id': 'gob1', 'name': 'Goblin', 'ac': 10, 'hp': 20, 'ib': 2, 'atk': [], 'u': 1000}}, 'copies': [{'id': 'gobc1', 't': 'gob1', 'name': 'Goblin 1', 'max': 20, 'hp': hp, 'cond': []}], 'num': {}, 'init': {}, 'lair': False}
        return ok(req('POST', '/api/foes/fight', {'table': w.T, 'fight': f}, w.dm))
    def play(w): return rec('play', w.pa)['state']
    def hp(w, **s): patch('play', w.pa, {'state': dict(w.play(), **dict({'hp': 40, 'temp': 0}, **s))})
    def foehp(w): return rows('foe_fights', 'table="%s"' % w.T)[0]['data']['copies'][0]['hp']
    def at(w): return next(([t['x'], t['y']] for t in rec('boards', w.bid)['tokens'] if t['id'] == w.ca), None)
    def chest(w, n=0, qty=5):
        drop('table_chests', 'table="%s"' % w.T)
        c = ok(req('POST', '/api/chests', {'table': w.T, 'op': 'save', 'name': 'Hoard', 'mode': 'party', 'items': [{'k': 'srd', 'item': {'name': 'Potion of Healing', 'filter': 'Other Gear'}, 'qty': qty}], 'coins': {}}, w.dm))['chest']['id']
        ok(req('POST', '/api/chests', {'table': w.T, 'op': 'place', 'id': c}, w.dm)); ok(req('POST', '/api/chests/%s/open' % c, {'char': w.ca}, w.pip))
        for _ in range(n): ok(send(('/api/chests/%s/pick' % c, {'char': w.ca, 'i': 0, 'on': True}, w.pip)))
        w.c = c; return c
picks = lambda w: len(rec('table_chests', w.c)['picks'] or [])

# Each: the world made ready → (the request, what to read after it, one press gives, two presses give)
def hp(w): w.hp(); return ('/api/board/hp', {'table': w.T, 'character': w.ca, 'delta': -5}, w.dm), lambda: w.play()['hp'], 35, 30
def foehp(w): w.fight(); return ('/api/board/foehp', {'table': w.T, 'id': 'gobc1', 'delta': 4}, w.screen), w.foehp, 16, 12
def load(w):
    ok(req('POST', '/api/board/scene', {'table': w.T, 'op': 'load', 'id': w.scene}, w.dm)); ok(req('POST', '/api/board/move', {'table': w.T, 'id': w.ca, 'x': 9, 'y': 9}, w.dm))
    def undone(): ok(req('POST', '/api/board/scene', {'table': w.T, 'op': 'undo'}, w.dm)); return w.at()
    return ('/api/board/scene', {'table': w.T, 'op': 'load', 'id': w.scene}, w.dm), undone, [9, 9], [9, 9]
def give(w): w.together(); return ('/api/gifts', {'from': w.ca, 'to': w.cb, 'src': '502', 'qty': 1}, w.pip), lambda: len(rows('item_gifts', 'from="%s"' % w.ca)), 1, 2
def ask(w): w.together(); return ('/api/gifts/take', {'by': w.cb, 'from': w.ca, 'src': '502', 'qty': 1}, w.bree), lambda: len(rows('item_gifts', 'from="%s" && ask=true' % w.ca)), 1, 2
def dmgive(w): drop('dm_gifts', 'table="%s"' % w.T); return ('/api/homebrew/%s/give' % w.item, {'table': w.T, 'to': [w.ca, w.cb], 'qty': 1}, w.dm), lambda: len(rows('dm_gifts', 'table="%s"' % w.T)), 2, 4
def pick(w): c = w.chest(); return ('/api/chests/%s/pick' % c, {'char': w.ca, 'i': 0, 'on': True}, w.pip), lambda: picks(w), 1, 2
def putback(w): c = w.chest(2); return ('/api/chests/%s/pick' % c, {'char': w.ca, 'i': 0, 'on': False}, w.pip), lambda: picks(w), 1, 0
CASES = [('the DM\'s 5 damage', hp), ('the table screen\'s 4 damage to an enemy', foehp), ('a scene load (Undo gives the board from before it)', load), ('a gift', give),
         ('a request', ask), ('the DM\'s item to two players', dmgive), ('a chest pick', pick), ('a put-back', putback)]
uses = [None, 0]
def table():   # a new one every few uses: the limits per account (saves a minute) stay on in a test server
    if not uses[0] or uses[1] >= 7: uses[:] = [World(), 0]
    uses[1] += 1; return uses[0]
def main():
    for name, f in CASES:
        got = []
        for _ in range(SAME):
            r, read, want, two = f(table()); a = pair(once(r, key())); got.append((read(), [x[0] for x in a]))
        check('1 %s, the same press twice at one moment: once, both answered 200 (%d pairs)' % (name, SAME), all(g == (want, [200, 200]) for g in got), got)
        got = []
        for _ in range(LATER):
            r, read, want, two = f(table()); r = once(r, key()); a = send(r); time.sleep(3); b = send(r); got.append((read(), [a[0], b[0]]))
        check('1 …and sent again 3 seconds later', all(g == (want, [200, 200]) for g in got), got)
        r, read, want, two = f(table()); a = [send(once(r, key())) for _ in range(2)]; g = read()
        r, read, want, two = f(table()); b = [send(r) for _ in range(2)]; g2 = read()
        check('2 (guard) …two presses, and two without a key, count twice', g == two and g2 == two and all(x[0] == 200 for x in a + b), [g, g2, a, b])

    # 3 at 0 HP
    w = World(); w.hp(hp=0, dsF=0, dsS=0); r = once(hp_req(w), key()); pair(r); check('3 a hit at 0 HP that arrives twice: one failed death save', w.play().get('dsF') == 1, w.play().get('dsF'))
    # 4 the answers of a repeated load
    r, read, want, two = load(w); r = once(r, key()); a, b = send(r), send(r)
    check('4 a repeated load answers with the board as it is, Undo still there', b[0] == 200 and b[1]['undo'] is True and b[1]['board']['id'] == a[1]['board']['id'] and b[1]['dropped'] == 0, b)
    ok(req('POST', '/api/board/scene', {'table': w.T, 'op': 'undo'}, w.dm)); b = send(r); check('4 …after that Undo it says there is none, and the board stays', b[0] == 200 and b[1]['undo'] is False and w.at() == [9, 9], [b[1].get('undo'), w.at()])
    # the scene loaded again by a real press (another key, or none): the Undo stays the board from before the first load
    # while nothing changed; once something did, Undo gives that back, as always
    undo = lambda: ok(req('POST', '/api/board/scene', {'table': w.T, 'op': 'undo'}, w.dm)); mv = lambda x, y: ok(req('POST', '/api/board/move', {'table': w.T, 'id': w.ca, 'x': x, 'y': y}, w.dm))
    n = lambda: len(rows('foe_fights', 'table="%s"' % w.T)[0]['data']['copies']); r, read, want, two = load(w); had = n()
    for _ in range(3): ok(send(once(r, key())))
    undo(); check('4 the scene loaded three times by three presses: Undo gives the board from before the first, and no goblin too many', w.at() == [9, 9] and n() == had, [w.at(), had, n()])
    r, read, want, two = load(w); ok(send(once(r, key()))); w.hp(hp=11); ok(send(hp_req(w))); ok(send(once(r, key()))); undo(); check('4 …also when a player\'s HP changed in between', w.at() == [9, 9], w.at())
    sc = lambda op, **k: ok(req('POST', '/api/board/scene', dict({'table': w.T, 'op': op, 'id': w.scene}, **k), w.dm))
    r, read, want, two = load(w); ok(send(once(r, key()))); sc('edit', notes='The bridge falls'); ok(send(once(r, key()))); undo(); check('4 …also when only the scene\'s notes changed in between', w.at() == [9, 9], w.at())
    # the scene saved over from the DM's second table: this board stays as loaded, yet it's another scene now
    other = ok(req('POST', '/api/tables', {'name': 'Second', 'dm': True}, w.dm))['table']['id']; ok(req('POST', '/api/board/open', {'table': other}, w.dm))
    r, read, want, two = load(w); ok(send(once(r, key()))); sc('save', name='Cave', table=other); ok(send(once(r, key()))); undo(); check('4 (guard) …a scene saved over in between is a new load: Undo gives the board it replaced', w.at() == [2, 2], w.at())
    sc('save', name='Cave')
    r, read, want, two = load(w); ok(send(once(r, key()))); mv(5, 5); ok(send(once(r, key()))); at = w.at(); undo(); check('4 (guard) …a token moved in between: the load puts it back, and Undo gives the move back', at == [2, 2] and w.at() == [5, 5], [at, w.at()])
    r, read, want, two = load(w); ok(send(once(r, key()))); ok(upmap(w.T, w.dm, jpeg(900, 600), ADDR)); nm = len(rows('board_maps', 'board="%s"' % w.bid)); ok(send(once(r, key()))); undo()
    check('4 (guard) …a map added in between: Undo brings that map back', nm == 2 and len(rows('board_maps', 'board="%s"' % w.bid)) == 2, [nm, len(rows('board_maps', 'board="%s"' % w.bid))])
    # the answer of a repeated HP change is today's numbers
    w.hp(); r = once(hp_req(w), key()); send(r); w.hp(hp=22); b = send(r); check('4 a repeated HP change answers with the HP of now', b[0] == 200 and b[1]['hp'] == 22 and w.play()['hp'] == 22, b)

    # 5 refused, then possible, with the same key
    c = w.chest(1, qty=1); k = key(); p = ('/api/chests/%s/pick' % c, {'char': w.cb, 'i': 0, 'on': True, 'once': k}, w.bree); a = send(p)
    ok(send(('/api/chests/%s/pick' % c, {'char': w.ca, 'i': 0, 'on': False}, w.pip))); b = send(p)
    check('5 (guard) a pick with nothing left is refused, and works with the same key once there is', a[0] == 409 and b[0] == 200 and picks(w) == 1 and rec('table_chests', c)['picks'][0]['c'] == w.cb, [a, b])
    w.hp(); bad = [send(once(hp_req(w), x))[0] for x in ('short', 'A' * 20, 'a' * 21, 5, {}, '')]
    check('5 a key of any other shape is refused, and nothing changes', bad == [400] * 6 and w.play()['hp'] == 40, [bad, w.play()['hp']])

    # 6 who
    k = key(); c = w.chest(); a, b = (send(('/api/chests/%s/pick' % c, {'char': ch, 'i': 0, 'on': True, 'once': k}, t)) for ch, t in ((w.ca, w.pip), (w.cb, w.bree)))
    check('6 (guard) two players with the same key: each their own pick', a[0] == b[0] == 200 and picks(w) == 2, [a[0], b[0], picks(w)])
    r = once(hp_req(w), key()); send(r); patch('characters', w.ca, {'visibility': 'private'}); a, b = send(r), send(hp_req(w)); patch('characters', w.ca, {'visibility': 'party'})
    check('6 (guard) the sheet made Private since: a repeated press is refused like a new one, without numbers', a == b and a[0] == 400 and '"hp"' not in json.dumps(a[1]), [a, b])
    c = w.chest(); r = once(('/api/chests/%s/pick' % c, {'char': w.ca, 'i': 0, 'on': True}, w.pip), key()); send(r); d = once(hp_req(w), key()); send(d)
    s = once(('/api/board/foehp', {'table': w.T, 'id': 'gobc1', 'delta': 1}, w.screen), key()); x = send(s); check('6 a table screen\'s answer holds no numbers, the second time neither', x == send(s) == (200, {'ok': True}), x)
    ok(req('POST', '/api/tables/leave', {'table': w.T, 'character': w.ca}, w.pip)); a = send(r); check('6 (guard) a player who left the table: 404 for a repeated pick', a[0] == 404, a)
    ok(req('POST', '/api/board/link/end', {'table': w.T}, w.dm)); a = send(s); check('6 (guard) a table screen whose link ended: refused', a[0] in (401, 403, 404), a)
    patch('tables', w.T, {'dm': w.breeid}); a = send(d); check('6 (guard) a former DM: 404 for a repeated HP change', a[0] == 404, a)

    # 10 everybody at once: two screens hit the goblin while the DM and the co-DM each save a change of their own
    w = World(); ok(req('POST', '/api/tables/codm', {'table': w.T, 'character': w.cb}, w.dm)); L = ok(req('POST', '/api/board/link', {'table': w.T}, w.dm)); two = ok(screen_join(req, SU, {'code': L['code']}))['token']
    f = w.fight()['fight']; f['copies'][0].update(max=999, hp=999); f['copies'] += [dict(f['copies'][0], id='gobc%d' % i, name='Goblin %d' % i, max=999, hp=999) for i in (2, 3)]
    x = ok(req('POST', '/api/foes/fight', {'table': w.T, 'fight': f}, w.dm)); bad, hps = [], [999, 999, 999]
    for n in range(40):
        def save(tok, i, src): g = json.loads(json.dumps(x['fight'])); g['copies'][i]['hp'] -= 1; return req('POST', '/api/foes/fight', {'table': w.T, 'fight': g, 'v': x['v'], 'src': src}, tok)
        hit = lambda t: send(('/api/board/foehp', {'table': w.T, 'id': 'gobc1', 'delta': 1, 'once': key()}, t))
        go, out = threading.Barrier(4), []
        def run(fn): go.wait(); out.append(fn()[0])
        th = [threading.Thread(target=run, args=(fn,)) for fn in (lambda: hit(w.screen), lambda: hit(two), lambda: save(w.dm, 1, 'dm%dabcd' % n), lambda: save(w.bree, 2, 'co%dabcd' % n))]; [t.start() for t in th]; [t.join() for t in th]
        x = ok(req('GET', '/api/foes/fight?table=' + w.T, tok=w.dm)); now = [c['hp'] for c in x['fight']['copies']]; hps = [hps[0] - 2, hps[1] - 1, hps[2] - 1]
        if out != [200] * 4 or now != hps: bad.append([n, out, now, hps]); hps = now
    check('10 (guard) the DM, the co-DM and two table screens at once, 40 rounds: every hit and both saves stay', not bad, bad[:3])

    # 7 closed
    ks = req('GET', '/api/collections/once_keys/records?perPage=1', tok=SU); check('7 once_keys exists and holds keys', ks[0] == 200 and ks[1]['totalItems'] > 0, ks)
    i = ks[1]['items'][0]['id'] if ks[0] == 200 and ks[1]['items'] else 'x' * 15; got = []
    for t in (w.pip, w.dm, World().screen, None):
        for m, p, b in (('GET', '', None), ('GET', '/' + i, None), ('POST', '', {'k': 'a' * 64}), ('PATCH', '/' + i, {'k': 'b' * 64}), ('DELETE', '/' + i, None)): got.append(req(m, '/api/collections/once_keys/records' + p, b, t)[0])
    check('7 …and a player, the DM, a table screen and a visitor can\'t list, read, make, change or delete one', all(s in (400, 401, 403, 404) for s in got), got)
    stored = json.dumps(rows('once_keys', 'k != ""')[:50]); check('7 …nothing readable in it: no account, no table', not any(x in stored for x in (w.T, w.dmid, w.pipid)))
    own()
def hp_req(w): return ('/api/board/hp', {'table': w.T, 'character': w.ca, 'delta': -5}, w.dm)

def own():   # 8 and 9 on a copy, with a server of its own
    binary = next((b for b in (WORK + '/pocketbase', os.environ.get('PB_BIN'), '/home/claude/pbbin/pocketbase') if b and os.path.exists(b)), None)
    tmp = tempfile.mkdtemp(prefix='once'); port = urllib.parse.urlparse(B).port + 5; proc = []; db = tmp + '/pb_data/data.db'
    def sql(s, *p):
        c = sqlite3.connect(db, timeout=20); x = c.execute(s, p).fetchall(); c.commit(); c.close(); return x
    def start():
        proc.append(subprocess.Popen([binary, 'serve', '--http=127.0.0.1:%d' % port, '--dir=./pb_data', '--hooksDir=./pb_hooks', '--migrationsDir=./pb_migrations', '--publicDir=' + tmp], cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        for _ in range(100):
            if _http.req('GET', '/api/health')[0] == 200: return
            time.sleep(0.1)
        raise AssertionError('own server did not start')
    def stop(): p = proc.pop(); p.terminate(); p.wait(20)
    w = World(); w.hp(); r = once(hp_req(w), key())
    try:
        os.makedirs(tmp + '/pb_data')
        for d in ('data.db', 'auxiliary.db'):
            a, b = sqlite3.connect(os.path.join(WORK, 'pb_data', d)), sqlite3.connect(os.path.join(tmp, 'pb_data', d)); a.backup(b); a.close(); b.close()
        for d in ('pb_migrations', 'pb_hooks'): shutil.copytree(os.path.join(WORK, d), tmp + '/' + d)
        _http.B = 'http://127.0.0.1:%d' % port; start(); a = send(r); stop(); start(); b = send(r)
        check('9 a server restart between the two: still one change', a[0] == b[0] == 200 and w.play()['hp'] == 35, [a, b, w.play()['hp']])
        t = lambda m: time.strftime('%Y-%m-%d %H:%M:%S.000Z', time.gmtime(time.time() - m * 60)); sql('DELETE FROM once_keys')
        for i, m in (('old', 61), ('new', 50)): sql('INSERT INTO once_keys (id, k, created) VALUES (?, ?, ?)', (i * 5)[:15], i[0] * 64, t(m))
        c = req('POST', '/api/crons/once-keys-cleanup', tok=SU)
        for _ in range(50):
            left = [x[0][0] for x in sql('SELECT k FROM once_keys')]
            if left == ['n']: break
            time.sleep(0.1)
        check('8 the clean-up takes a key of 61 minutes and leaves one of 50', left == ['n'], [c, left])
        stop(); plays = lambda: sql('SELECT id, state FROM play ORDER BY id'); had = plays(); has = lambda: bool(sql("SELECT 1 FROM _collections WHERE name = 'once_keys'"))
        run = lambda *a: subprocess.run([binary, 'migrate', *a, '--dir=./pb_data', '--migrationsDir=./pb_migrations'], cwd=tmp, capture_output=True, text=True, input='y\n', timeout=120)
        last = sql("SELECT COUNT(*) FROM _migrations WHERE file >= '1765750000_once_keys.js'"); run('down', str(last[0][0])); gone = not has(); run('up')
        check('8 down() takes the collection away and leaves the trackers; up makes it again', gone and has() and plays() == had, [gone, has(), last])
    finally:
        for p in proc: p.kill()
        _http.B = B; shutil.rmtree(tmp, ignore_errors=True)
main()
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
