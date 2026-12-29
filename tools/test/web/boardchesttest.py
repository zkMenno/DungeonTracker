# Server test of treasure chests on the map (#944; spec on the issue: pb_migrations/1765730000_chest_cards.js,
# pb_hooks/board_cards.js and board_cards.pb.js, chests_utils.js view, server/board_maps.go tabletOK and spectatorOK).
# Why: a chest card puts the DM's prep on a board that players, the table screen and a stream read, and opens a new read
# path for board links. So this pins who sees what, and when:
#   1 who puts one there: the DM and the seated co-DM; a player 404, a link refused; another table's chest 404; one card
#     a chest; it lands hidden, with the chest's name and state
#   2 hidden: a player, the screen and the stream neither list it nor read its chest; an outsider never
#   3 Show places a draft and the card says so; Place (DM Tools) shows a hidden card; a new name reaches the card
#   4 closed: no item, coin or count in anything a player, the screen or the stream reads
#   5 open: a player reads it as on the sheet; a link gets names, counts and coins, no ids, and a Hidden character's
#     pick without its name (also at a table with no DM); a link can't open or pick; open, pick and Hide ping the screen
#   6 scenes: the card comes back with the chest as it is now, a hidden one hidden, none for a deleted chest
#   7 a deleted chest takes its card along; an ended link reads nothing
#   8 down(): on a copy, the chest cards and the rate rule go, the note cards and the chests stay; up again works
# Fails on a server without #944. Accounts made by the test superuser (REVIEW.md R11). Needs PB_WORK (for 8).
# Run: python3 tools/test/web/boardchesttest.py [server URL], or bash tools/verify.sh boardchesttest.
import functools, json, os, random, re, shutil, sqlite3, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import B, _su, user, check, all_ok
import _http
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR)
SU = _su(); q = urllib.parse.quote; R = '%05d' % random.randint(0, 99999)

class Live:   # a minimal PocketBase realtime client (server-sent events), as boardcardstest.py's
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
    def got(self, pred, secs=3):
        t = time.time()
        while time.time() - t < secs:
            if any(pred(e) for e in self.events): return True
            time.sleep(0.05)
        return False

# ── Set-up: a DM's table with a co-DM, Pip and a Hidden character; a screen and a stream; a second DM; an outsider ──
N = {n: user('bch' + n + R) for n in ('dm', 'codm', 'pip', 'hid', 'dm2', 'out')}
tok = lambda n: N[n][0]
C = {}
for n in ('codm', 'pip', 'hid'):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': N[n][1], 'name': n.capitalize(), 'data': {'id': 900000002, 'name': n.capitalize()}, 'visibility': 'party'}, tok(n))
    assert s == 200, c
    C[n] = c['id']
s, m = req('POST', '/api/tables', {'name': 'Chest map', 'dm': True}, tok('dm')); T = m['table']['id']
for n in C: req('POST', '/api/tables/join', {'code': m['code'], 'character': C[n]}, tok(n))
for x in req('GET', '/api/collections/memberships/records?perPage=50&filter=' + q('table="%s"' % T), tok=SU)[1]['items']:
    req('PATCH', '/api/collections/memberships/records/' + x['id'], {'name': next(n.capitalize() for n in C if C[n] == x['character'])}, SU)
req('PATCH', '/api/collections/characters/records/' + C['hid'], {'visibility': 'hidden'}, SU)
req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']}, tok('dm'))
s, L = req('POST', '/api/board/link', {'table': T}, tok('dm')); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
s, L = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, tok('dm')); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
BID = req('POST', '/api/board/open', {'table': T}, tok('dm'))[1]['board']['id']
T2 = req('POST', '/api/tables', {'name': 'Theirs', 'dm': True}, tok('dm2'))[1]['table']['id']; req('POST', '/api/board/open', {'table': T2}, tok('dm2'))
item = lambda name, qty=1: {'k': 'srd', 'item': {'name': name, 'filter': 'Other Gear'}, 'qty': qty}
op = lambda n, o, t=T, **b: req('POST', '/api/chests', dict(b, table=t, op=o), tok(n))
new = lambda name, n='dm', t=T, **b: ((op(n, 'save', t, name=name, items=[item('Torch', 3), item('Rope')], coins={'gp': 77}, mode='party', **b)[1] or {}).get('chest') or {}).get('id', 'x' * 15)
card = lambda k, o, **b: req('POST', '/api/board/cards', dict(b, table=T, op=o), k)
put = lambda k, ref, **b: card(k, 'add', **dict({'kind': 'chest', 'ref': ref, 'x': 10, 'y': 20, 'w': 210}, **b))
cid = lambda r: ((r[1] or {}).get('card') or {}).get('id', 'x' * 15)
read = lambda k, c, t=T, **b: req('POST', '/api/board/chest', dict(b, table=t, card=c), k)
rows = lambda k: (req('GET', '/api/collections/board_cards/records?perPage=100&filter=' + q('board="%s"' % BID), tok=k)[1] or {}).get('items', [])
row = lambda k, c: next((x for x in rows(k) if x['id'] == c), None)
state = lambda i: req('GET', '/api/collections/table_chests/records/' + i, tok=SU)[1].get('state')
LINKS = [('the screen', GT), ('the stream', SP)]
READERS = [('a player', tok('pip'))] + LINKS
check('(set-up: a table with a co-DM, two players, a screen and a stream)', all([GT, SP, len(C) == 3]), [GT, SP])

# ── 1 who puts one there ──
A, A2, X = new('Old chest'), new('Second'), new('Not here', 'dm2', T2)
r = put(tok('dm'), A); CA = cid(r); got = (r[1] or {}).get('card', {})
check('1 the DM puts a chest on the map: hidden, with its name and state', r[0] == 200 and got.get('shown') is False and (got['kind'], got['ref'], got['title'], got['text']) == ('chest', A, 'Old chest', 'draft'), r)
r = put(tok('codm'), A2); CA2 = cid(r); check('1 the seated co-DM too', r[0] == 200, r)
r = put(tok('dm'), A, x=11); check('1 a second card of one chest: 400', r[0] == 400 and 'already on the map' in json.dumps(r[1]), r)
r = put(tok('dm'), X); check('1 another table\'s chest: 404', r[0] == 404, r)
r = put(tok('dm'), 'nope'); check('1 no such chest: 404', r[0] == 404, r)
r = put(tok('pip'), A); check('1 a player: 404', r[0] == 404, r)
for w, k in LINKS: r = put(k, A); check('1 %s: 403' % w, r[0] == 403, r)
r = put(tok('dm'), new('Named'), title='Sneaky', text='open', shown=True); got = (r[1] or {}).get('card', {})
check('1 name, state and shown are the server\'s, never the page\'s', got.get('title') == 'Named' and got.get('text') == 'draft' and got.get('shown') is False, r); card(tok('dm'), 'remove', id=cid(r))

# ── 2 hidden ──
for w, k in READERS + [('an outsider', tok('out')), ('another DM', tok('dm2'))]:
    check('2 %s neither lists nor reads a hidden one' % w, row(k, CA) is None and read(k, CA, char=C['pip'])[0] == 404, read(k, CA))
for n in ('dm', 'codm'):
    r = read(tok(n), CA); check('2 the %s reads the draft with its contents' % n, r[0] == 200 and len(r[1]['chest'].get('items', [])) == 2, r)

# ── 3 Show, Place, a new name ──
op('dm', 'save', id=A, name='Iron chest', items=[item('Torch', 3), item('Rope')], coins={'gp': 77}, mode='party')
check('3 a draft\'s new name reaches its card, still hidden', (row(SU, CA) or {}).get('title') == 'Iron chest' and row(SU, CA)['shown'] is False, row(SU, CA))
r = card(tok('dm'), 'show', id=CA); got = (r[1] or {}).get('card', {}); kept = row(SU, CA) or {}
check('3 Show places the draft: the chest, the answer and the stored card all say so', r[0] == 200 and state(A) == 'placed' and got.get('text') == kept.get('text') == 'placed' and got.get('shown') is kept.get('shown') is True, [r, state(A), kept])
mine = next((c for c in req('GET', '/api/chests?table=' + T, tok=tok('pip'))[1]['chests'] if c['id'] == A), {})
check('3 …and it is on the seated sheets', mine.get('state') == 'placed', mine)
op('codm', 'place', id=A2)
check('3 Place in DM Tools shows the chest\'s card', (row(tok('pip'), CA2) or {}).get('text') == 'placed', row(SU, CA2))

# ── 4 closed ──
LOOT = re.compile(r'Torch|Rope|\b77\b')   # (the coins as a number of their own: a random id or a time can hold "77" too, #1139)
for w, k in READERS:
    r = read(k, CA, char=C['pip']); a = json.dumps([r[1], [x for x in rows(k) if x['kind'] == 'chest']])
    check('4 %s reads the closed chest: its name, nothing in it' % w, r[0] == 200 and r[1]['chest']['name'] == 'Iron chest' and not r[1]['chest'].get('items') and not r[1]['chest'].get('coins') and not LOOT.search(a), a)
for w, k in LINKS:
    s = [req('GET', '/api/chests?table=' + T, tok=k)[0], req('POST', '/api/chests/%s/open' % A, {'char': C['pip']}, k)[0], req('POST', '/api/chests/%s/pick' % A, {'char': C['pip'], 'i': 0, 'on': True}, k)[0], req('GET', '/api/collections/table_chests/records', tok=k)[0]]
    check('4 %s can\'t list, open or pick, nor read table_chests: 403' % w, s == [403] * 4 and state(A) == 'placed', s)

# ── 5 open ──
TOPIC = 'dt/cards/' + BID; ping = lambda e: e.get('ping') == TOPIC
lg = Live(GT, [TOPIC]); check('5 (the screen listens)', lg.sub == 204, lg.sub)
r = req('POST', '/api/chests/%s/open' % A, {'char': C['pip']}, tok('pip')); check('5 a player opens it: the screen gets the ping and the card says open', r[0] == 200 and lg.got(ping) and (row(GT, CA) or {}).get('text') == 'open', [r[0], row(GT, CA)])
time.sleep(0.5); lg.events.clear()
pk = lambda n, i, on=True: req('POST', '/api/chests/%s/pick' % A, {'char': C[n], 'i': i, 'on': on}, tok(n))[0]
check('5 a pick pings the screen too', pk('hid', 1) == 200 and lg.got(ping)); pk('pip', 0)
r = read(tok('pip'), CA, char=C['pip']); ch = r[1].get('chest', {})
check('5 the player reads it as on the sheet: own pick mine, the Hidden one\'s without a name', r[0] == 200 and ch.get('id') == A and sorted((p['i'], p['who'], p['mine']) for p in ch['picks'])[0] == (0, 'Pip', True) and [p['who'] for p in ch['picks'] if p['i'] == 1] == [None], ch.get('picks'))
WANT = {'name': 'Iron chest', 'mode': 'party', 'n': 1, 'state': 'open', 'coins': {'gp': 77}, 'items': [{'i': 0, 'qty': 3, 'left': 2, 'gone': False, 'item': {'name': 'Torch'}}, {'i': 1, 'qty': 1, 'left': 0, 'gone': False, 'item': {'name': 'Rope'}}],
        'picks': [{'i': 1, 'who': None}, {'i': 0, 'who': 'Pip'}]}
for w, k in LINKS: r = read(k, CA); check('5 %s gets names, counts and coins, no ids, the Hidden pick without a name' % w, r[0] == 200 and r[1]['chest'] == WANT, r)
# a table with no DM (a player's link lives on): the Hidden name stays away there too; then the DM is back, with new links
s, L = req('POST', '/api/board/link', {'table': T}, tok('pip')); GP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
req('PATCH', '/api/collections/tables/records/' + T, {'dm': ''}, SU)
r = read(GP, CA); check('5 at a table with no DM a link gets the same', r[0] == 200 and r[1]['chest'] == WANT, r)
req('PATCH', '/api/collections/tables/records/' + T, {'dm': N['dm'][1]}, SU); req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']}, tok('dm'))
s, L = req('POST', '/api/board/link', {'table': T}, tok('dm')); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
s, L = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, tok('dm')); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
r = card(tok('dm'), 'hide', id=CA); check('5 Hide takes it from every reader; the chest stays open', r[0] == 200 and all(row(k, CA) is None and read(k, CA)[0] == 404 for k in (tok('pip'), GT, SP)) and state(A) == 'open', r)
card(tok('dm'), 'show', id=CA); check('5 Show again: still open', (row(tok('pip'), CA) or {}).get('text') == 'open', row(SU, CA))
r = read(tok('dm2'), CA); r2 = read(tok('dm2'), CA, T2); check('5 another table\'s DM: 404, through their own table too', r[0] == r2[0] == 404, [r, r2])

# ── 6 scenes ──
H, G = new('Hidden one'), new('Gone soon'); CH, CG = cid(put(tok('dm'), H)), cid(put(tok('dm'), G)); card(tok('dm'), 'show', id=CG)
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'save', 'name': 'Vault'}, tok('dm')); SC = ((r or {}).get('item') or {}).get('id', 'x')
op('dm', 'handout', id=A); op('dm', 'remove', id=G); op('dm', 'place', id=H)
check('7 a deleted chest takes its card along', row(SU, CG) is None and row(SU, CH) is not None, [CG, CH])
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'load', 'id': SC}, tok('dm'))
back = {x['ref']: x for x in rows(SU) if x['kind'] == 'chest'}
check('6 a loaded scene brings the cards back with the chest as it is now', s == 200 and A in back and back[A]['text'] == 'done' and back[A]['shown'] is True and back[A]['id'] != CA, [s, back.get(A)])
check('6 …one saved hidden stays hidden, though its chest is placed now', back.get(H, {}).get('shown') is False and back[H]['text'] == 'placed', back.get(H))
check('6 …and none for the deleted chest', G not in back and len(back) == 3, list(back))
r = read(GT, back[A]['id']) if A in back else [0]; check('6 the screen reads the handed-out chest', r[0] == 200 and r[1]['chest']['state'] == 'done', r)

# ── 7 an ended link ──
req('POST', '/api/board/link/end', {'table': T}, tok('dm'))
s = [read(k, back.get(A, {}).get('id', 'x'))[0] for k in (GT, SP)]; check('7 an ended link reads nothing', all(x in (401, 403, 404) for x in s), s)

# ── 8 down() on a copy ──
card(tok('dm'), 'add', kind='note', text='Stays', x=0, y=0, w=100)
PB_WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
PB_BIN = next(b for b in (os.environ.get('PB_BIN'), PB_WORK + '/pocketbase', '/home/claude/pbbin/pocketbase') if b and os.path.exists(b))
tmp = tempfile.mkdtemp(prefix='chestcards')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ('data.db', 'auxiliary.db'):
        src = os.path.join(PB_WORK, 'pb_data', db)
        if os.path.exists(src): a, b = sqlite3.connect(src), sqlite3.connect(os.path.join(tmp, 'pb_data', db)); a.backup(b); a.close(); b.close()
    shutil.copytree(os.path.join(PB_WORK, 'pb_migrations'), tmp + '/pb_migrations')
    def sql(s):
        c = sqlite3.connect(tmp + '/pb_data/data.db')
        try: x = c.execute(s).fetchall(); c.commit(); return x
        finally: c.close()
    pb = lambda *a: subprocess.run([PB_BIN, 'migrate', *a, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + tmp + '/pb_migrations'], capture_output=True, text=True, input='y\n', timeout=120)
    keep = lambda: [sql("SELECT * FROM board_cards WHERE kind != 'chest' ORDER BY id"), sql('SELECT * FROM table_chests ORDER BY id')]
    kinds = lambda: next(f['values'] for f in json.loads(sql("SELECT fields FROM _collections WHERE name = 'board_cards'")[0][0]) if f['name'] == 'kind')
    rule = lambda: 'POST /api/board/chest' in str(sql("SELECT value FROM _params WHERE id = 'settings'"))
    sql("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765730000_chest_cards.js'")
    k0 = keep(); had = sql("SELECT COUNT(*) FROM board_cards WHERE kind = 'chest'")[0][0]; r = pb('down', '1')
    check('8 down 1: the chest cards, the kind and the rate rule go; every other card and every chest stays', r.returncode == 0 and had >= 3 and not sql("SELECT 1 FROM board_cards WHERE kind = 'chest'") and 'chest' not in kinds() and not rule() and keep() == k0 and len(k0[0]) and len(k0[1]), r.stdout + r.stderr)
    r = pb('up'); check('8 …and up again brings kind and rule back', r.returncode == 0 and 'chest' in kinds() and rule() and keep() == k0, r.stdout + r.stderr)
finally: shutil.rmtree(tmp, ignore_errors=True)
for n, t in (('dm', T), ('dm2', T2)): req('POST', '/api/tables/delete', {'table': t}, tok(n))
sys.exit(0 if all_ok() else 1)
