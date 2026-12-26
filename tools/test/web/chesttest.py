# Server test of treasure chests (#297 slice 1: pb_migrations/1765700000_chests.js, pb_hooks/chests.pb.js and
# chests_utils.js, table_utils.js forgetDm, server/account_export.go, tools/srd-names.js; spec: project doc
# claude/treasure-chests-spec.md rev 3, "Acceptance checks", chesttest.py). Why: a chest is stored data with its own
# permissions, and Hand out writes into other players' sheets (dm_gifts rows, the play record's added items and coins),
# so this pins who may do what, what each player sees and when, the races, and exactly what lands on which sheet.
# Each check fails on a server without #297 (no route, no collection).
#   1 who: the DM and the seated co-DM fill and place; a seated player, an unseated one and another table's DM get 404
#     on every route; a board link 403; drafts and the hidden fields never come through the records API; contents only
#     once open; a 21st entry, an oversized items list, a 21st chest: 400; every data/items.json name saves
#   2 picks: the last one picked twice at once (200, 409); One each; Choose N; Hidden: who is null for another player
#     and the co-DM
#   3 Hand out: the DM and co-DM at once (one 200, one 409), one row per pick, coins once; rows accepted, dm, tbl, no
#     chest field; the addm entry with its at and by; coins split with the remainder kept, rev + 1, "dmboard", the
#     coin log at 20 lines; no play row and a stale stamp: the item row only, the share kept, "notOpened"; Private:
#     items, coins kept; Hidden: coins given; unseated before Hand out: nothing; 50 added items with 2 picks at 49 and
#     a play state near 256,000 bytes: the picks stay ("full"); a pick after Hand out 409
#   3b the "not given" names: an id and a reason stored; a name only from a seat that is there now, none to the co-DM once
#     Hidden, none after the character or account is deleted, also for a chest stored with names (26 Dec 2026)
#   4 homebrew links: deleted, not used at the table, another DM's (a new DM): "No longer here", the picks dropped
#   5 the DM's account deleted: drafts go, placed and done chests stay; the DM's data download lists its chests
#   6 down(): on a copy of the database, migrate down 1 drops table_chests and leaves play records as they were
# Accounts made by the test superuser (REVIEW.md R11). Needs PB_WORK and PB_BIN as tools/devserver.sh sets them (for 6).
# Run: python3 tools/test/web/chesttest.py [server URL], or bash tools/verify.sh chesttest.
import functools, json, os, random, shutil, sqlite3, subprocess, sys, tempfile, threading, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, all_ok
from screenjoin import screen_join
import _http
ADDR = '10.253.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
SU = _su(); q = urllib.parse.quote
sfx = '%04d' % random.randint(0, 9999)
STAMP, OLD = '2026-12-18T10:00:00.000Z', '2026-12-01T10:00:00.000Z'
U = {}
tok = lambda n: U[n][0]
uid = lambda n: U[n][1]
C = {}

def person(n, vis='party', play='ready', state=None):
    """An account n with one character (its sheet synced at STAMP) and, unless play is None, a play record: 'ready'
    (stamp = the sheet's sync), 'stale' (an older stamp). state: more of the tracker."""
    U[n] = user('ch' + n + sfx)
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': uid(n), 'name': n.capitalize(),
              'data': {'id': 900000002, 'name': n.capitalize(), 'syncedAt': STAMP, 'inventory': [{'id': 1, 'name': 'Rope, Hempen (50 feet)', 'qty': 1}]}, 'visibility': vis}, tok(n))
    assert s == 200, (n, s, c)
    C[n] = c
    if play:
        st = dict({'stamp': STAMP if play == 'ready' else OLD, 'hp': 9, 'coins': {'gp': 5}, 'at': {'hp': 1000}, 'by': {'hp': 'phone1'}}, **(state or {}))
        s, p = req('POST', '/api/collections/play/records', {'character': c['id'], 'state': st}, tok(n))
        assert s == 200, (n, s, str(p)[:200])
    return c

def table(dm, name, seated):
    U.setdefault(dm, None) or U.__setitem__(dm, user('ch' + dm + sfx))
    s, m = req('POST', '/api/tables', {'name': name, 'dm': True}, tok(dm))
    for n in seated: req('POST', '/api/tables/join', {'code': m['code'], 'character': C[n]['id']}, tok(n))
    # each seat named after its player (the invented sheet gives every character the same name)
    for x in req('GET', '/api/collections/memberships/records?perPage=50&filter=' + q('table="%s"' % m['table']['id']), tok=SU)[1].get('items', []):
        req('PATCH', '/api/collections/memberships/records/' + x['id'], {'name': next(n.capitalize() for n in seated if C[n]['id'] == x['character'])}, SU)
    return m['table']['id']

def seat_hidden(T, n):
    req('PATCH', '/api/collections/characters/records/' + C[n]['id'], {'visibility': 'hidden'}, SU)
    for x in req('GET', '/api/collections/memberships/records?perPage=50&filter=' + q('table="%s"' % T), tok=SU)[1].get('items', []):
        if x['character'] == C[n]['id']: req('PATCH', '/api/collections/memberships/records/' + x['id'], {'hidden': True}, SU)

op = lambda who, T, o, **b: req('POST', '/api/chests', dict(b, table=T, op=o), tok(who))
get = lambda n, T: req('GET', '/api/chests?table=' + T, tok=tok(n))
opn = lambda n, i, ch=None: req('POST', '/api/chests/%s/open' % i, {'char': C[ch or n]['id']} if (ch or n) in C else {}, tok(n))
pick = lambda n, i, k, on=True, ch=None: req('POST', '/api/chests/%s/pick' % i, {'char': C[ch or n]['id'], 'i': k, 'on': on}, tok(n))
chest = lambda r: (r[1] or {}).get('chest', {}) if r[0] == 200 else {}
one = lambda n, T, i: next((c for c in (get(n, T)[1] or {}).get('chests', []) if c['id'] == i), None)
item = lambda name, qty=1: {'k': 'srd', 'item': {'name': name, 'filter': 'Other Gear'}, 'qty': qty}
play = lambda n: req('GET', '/api/collections/play/records?filter=' + q('character="%s"' % C[n]['id']), tok=SU)[1].get('items', [{}])[0]
rows = lambda n: req('GET', '/api/collections/dm_gifts/records?perPage=200&filter=' + q('to="%s"' % C[n]['id']), tok=SU)[1].get('items', [])
row = lambda i: req('GET', '/api/collections/table_chests/records/' + i, tok=SU)[1]

# ── set-up: table T ("Chest night") with its DM, a seated co-DM and eight more seats ──
LOG20 = ['-1 gp line %d' % i for i in range(20)]
ADDM49 = {'add-s%d' % i: {'inv': {'id': 'add-s%d' % i, 'name': 'Seed %d' % i, 'qty': 1, 'props': [], 'added': True}, 'had': 0, 'at': 1000 + i} for i in range(49)}
for n in ('codm', 'cade', 'bree'): person(n)
person('pip', state={'coinLog': LOG20})
person('hid'); person('priv', vis='private'); person('stale', play='stale'); person('noplay', play=None)
person('full', state={'addm': ADDM49})
person('big', state={'pad': 'x' * 255800})
person('out'); person('other')
SEATED = ['codm', 'pip', 'cade', 'bree', 'hid', 'priv', 'stale', 'noplay', 'full', 'big']
T = table('dm', 'Chest night', SEATED)
s1 = req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']['id']}, tok('dm'))[0]
seat_hidden(T, 'hid')
T2 = table('dm2', 'Other table', ['other'])
seats = req('GET', '/api/collections/memberships/records?perPage=50&filter=' + q('table="%s"' % T), tok=SU)[1].get('items', [])
check('(set-up: a table with its DM, a seated co-DM, nine more seats (one Hidden, one Private, one stale, one without a tracker), another table)',
      s1 == 200 and len(seats) == 10 and len(play('big').get('state', {}).get('pad', '')) == 255800, [s1, len(seats)])

# ── 1 who ──
r = op('dm', T, 'save', name='Dragon hoard', mode='party', items=[item('Rope, Hempen (50 feet)', 5), item('Potion of Healing', 2), item('Longsword')], coins={'gp': 92, 'sp': 5})
HO = chest(r).get('id', 'x' * 15)
check('1 the DM fills a chest: a draft', r[0] == 200 and chest(r).get('state') == 'draft' and len(chest(r).get('items', [])) == 3 and chest(r).get('coins') == {'gp': 92, 'sp': 5}, r)
r = op('codm', T, 'save', name='Co-DM cache', mode='each', items=[item('Torch', 2)])
CO = chest(r).get('id', 'x' * 15)
check('1 the seated co-DM fills one too (by = the co-DM, hidden)', r[0] == 200 and row(CO).get('by') == uid('codm'), r)
r = op('codm', T, 'save', id=CO, name='Co-DM cache', mode='each', items=[item('Torch', 2), item('Lantern, Hooded')])
check('1 …and changes it while a draft', r[0] == 200 and len(chest(r).get('items', [])) == 2, r)
recs = lambda n: [x['id'] for x in req('GET', '/api/collections/table_chests/records?perPage=50&filter=' + q('table="%s"' % T), tok=tok(n))[1].get('items', [])]
check('1 drafts: the DM and co-DM read them through the records API, a seated player doesn\'t', HO in recs('dm') and HO in recs('codm') and HO not in recs('pip'), [recs('pip')])
pl = get('pip', T); check('1 …nor through GET /api/chests', pl[0] == 200 and pl[1].get('chests') == [] and pl[1].get('dm') is False, pl)
r = op('dm', T, 'place', id=HO); check('1 the DM places the hoard', r[0] == 200 and chest(r).get('state') == 'placed', r)
r = op('codm', T, 'place', id=CO); check('1 the co-DM places theirs', r[0] == 200 and chest(r).get('state') == 'placed', r)
check('1 …a placed chest can\'t change (400)', op('dm', T, 'save', id=HO, name='x', items=[])[0] == 400)
x = req('GET', '/api/collections/table_chests/records/' + HO, tok=tok('pip'))
check('1 a seated player reads the placed chest through the records API without items, coins, picks, left or by',
      x[0] == 200 and not any(k in x[1] for k in ('items', 'coins', 'picks', 'left', 'by')) and x[1].get('name') == 'Dragon hoard', x)
check('1 …an outsider and another table\'s DM: not at all', HO not in recs('out') and HO not in recs('dm2'))
h = one('pip', T, HO)
check('1 a seated player sees the closed chest by name only (no contents, no coins)', h and h['state'] == 'placed' and 'items' not in h and 'coins' not in h, h)
DMR = lambda n, i: [get(n, T)[0], op(n, T, 'save', name='x')[0], op(n, T, 'place', id=i)[0], op(n, T, 'handout', id=i)[0], op(n, T, 'remove', id=i)[0]]
check('1 a seated player: 404 on every DM route (the list is theirs: 200)', DMR('cade', HO) == [200, 404, 404, 404, 404], DMR('cade', HO))
for n, what in (('out', 'an unseated player'), ('dm2', 'another table\'s DM')):
    got = DMR(n, HO) + [opn(n, HO, 'other' if n == 'dm2' else n)[0], pick(n, HO, 0, ch='other' if n == 'dm2' else n)[0]]
    check('1 %s: 404 on every route' % what, got == [404] * 7, got)
check('1 a player can\'t open or pick as another player\'s character (404)', [opn('cade', HO, 'pip')[0], pick('cade', HO, 0, ch='pip')[0]] == [404, 404])
s, L = req('POST', '/api/board/link', {'table': T}, tok('dm')); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
got = [req('GET', '/api/chests?table=' + T, tok=GT)[0], req('POST', '/api/chests', {'table': T, 'op': 'save', 'name': 'x'}, GT)[0],
       req('POST', '/api/chests/%s/open' % HO, {}, GT)[0], req('POST', '/api/chests/%s/pick' % HO, {'char': C['pip']['id'], 'i': 0, 'on': True}, GT)[0],
       req('GET', '/api/collections/table_chests/records', tok=GT)[0]]
check('1 a board link: 403 on every route and the records API', got == [403] * 5, got)
check('1 a 21st entry: 400', op('dm', T, 'save', name='Too many', items=[item('Torch')] * 21)[0] == 400)
huge = [{'k': 'srd', 'item': {'name': 'Rope, Hempen (50 feet)', 'props': ['p' * 120] * 12, 'text': 't' * 260}, 'qty': 1}] * 20
check('1 a %d-byte items list (over 32,000; each entry over 1,500): 400' % len(json.dumps(huge)), len(json.dumps(huge)) > 32001 and op('dm', T, 'save', name='Huge', items=huge)[0] == 400)
check('1 a name that isn\'t a book item: 400', op('dm', T, 'save', name='Fake', items=[item('Vorpal Spoon of Doom')])[0] == 400)
check('1 coins over 100,000 or not whole: 400', [op('dm', T, 'save', name='Rich', coins={'gp': 100001})[0], op('dm', T, 'save', name='Rich', coins={'gp': 1.5})[0]] == [400, 400])
names = [x['n'] for x in json.load(open(os.path.join(ROOT, 'data', 'items.json')))['items']]
TN = table('dmn', 'Book night', [])
d = chest(op('dmn', TN, 'save', name='Book', items=[])).get('id', 'x' * 15); bad = []
for k in range(0, len(names), 20):
    r = op('dmn', TN, 'save', id=d, name='Book', items=[item(x) for x in names[k:k + 20]])
    if r[0] != 200: bad.append([names[k:k + 20], r[1]])
check('1 every data/items.json name (%d) saves' % len(names), names and not bad, bad[:1])
for k in range(18): req('POST', '/api/collections/table_chests/records', {'table': TN, 'name': 'Seed %d' % k, 'mode': 'party', 'state': 'draft'}, SU)
check('1 …its 20th chest: 200, the 21st: 400', [op('dmn', TN, 'save', name='Twentieth')[0], op('dmn', TN, 'save', name='Twenty-first')[0]] == [200, 400])

# ── 2 picks ──
check('2 a pick before it is open: 400', pick('pip', HO, 0)[0] == 400)
r = opn('pip', HO); check('2 Pip opens the hoard', r[0] == 200 and chest(r).get('state') == 'open', r)
check('2 …again: no change (200)', opn('cade', HO)[0] == 200 and one('dm', T, HO)['state'] == 'open')
h = one('cade', T, HO)
check('2 now every seated player sees the contents and coins', h and [x['item']['name'] for x in h.get('items', [])] == ['Rope, Hempen (50 feet)', 'Potion of Healing', 'Longsword'] and h.get('coins') == {'gp': 92, 'sp': 5}, h)
got = [pick(n, HO, k)[0] for n, k in (('pip', 0), ('pip', 1), ('priv', 0), ('stale', 1), ('noplay', 2), ('hid', 0), ('bree', 0), ('big', 0), ('full', 0))]
check('2 nine picks in Party loot, one of a stack each (Rope ×5, Potion ×2, Longsword): the sixth Rope 409', got == [200] * 8 + [409], got)
r = pick('full', HO, 1); check('2 …the Potion is all taken: 409 "Someone just took that"', r[0] == 409 and r[1].get('message', '').startswith('Someone just took that'), r)
check('2 Pip puts a Potion back and takes it again', pick('pip', HO, 1, on=False)[0] == 200 and pick('full', HO, 1)[0] == 200 and pick('full', HO, 1, on=False)[0] == 200 and pick('pip', HO, 1)[0] == 200)
w = lambda n: [p['who'] for p in (one(n, T, HO) or {}).get('picks', [])]
check('2 a Hidden character\'s pick: who is null for another player and the co-DM ("Taken")', None in w('cade') and 'Hid' not in w('cade') and None in w('codm') and 'Hid' not in w('codm'), [w('cade'), w('codm')])
check('2 …its owner and the DM see the name', 'Hid' in w('hid') and 'Hid' in w('dm'), [w('hid'), w('dm')])
mine = [p for p in one('pip', T, HO)['picks'] if p['mine']]
check('2 a pick is {i, who, mine}: no character id leaves', len(mine) == 2 and all(set(p) == {'i', 'who', 'mine'} for p in one('dm', T, HO)['picks']), mine)
LAST = chest(op('dm', T, 'save', name='Last potion', mode='party', items=[item('Potion of Healing')])).get('id', 'x' * 15)
op('dm', T, 'place', id=LAST); opn('dm', LAST)
out = []; th = [threading.Thread(target=lambda n=n: out.append(pick(n, LAST, 0))) for n in ('pip', 'cade')]
[t.start() for t in th]; [t.join() for t in th]
check('2 the last item picked twice at once: 200 and 409 "Someone just took that"', sorted(o[0] for o in out) == [200, 409] and any(str(o[1].get('message')).startswith('Someone just took that') for o in out), [o[0] for o in out])
EACH = chest(op('dm', T, 'save', name='One each', mode='each', items=[item('Torch', 3), item('Lantern, Hooded')])).get('id', 'x' * 15)
op('dm', T, 'place', id=EACH); opn('pip', EACH)
got = [pick('pip', EACH, 0)[0], pick('pip', EACH, 1)[0], pick('pip', EACH, 0, on=False)[0], pick('pip', EACH, 1)[0], pick('cade', EACH, 0)[0]]
check('2 One each: a second pick 400; put back, another 200', got == [200, 400, 200, 200, 200], got)
CH = chest(op('dm', T, 'save', name='Choose two', mode='choose', n=2, items=[item('Torch', 5)])).get('id', 'x' * 15)
op('dm', T, 'place', id=CH); opn('cade', CH)
got = [pick('pip', CH, 0)[0], pick('cade', CH, 0)[0], pick('codm', CH, 0)[0]]
check('2 Choose N (2): the third pick 409', got == [200, 200, 409], got)
check('2 remove: an open chest 400, a placed one 200', op('dm', T, 'remove', id=CH)[0] == 400 and op('codm', T, 'remove', id=CO)[0] == 200 and row(CO).get('id') is None)

# one player, two characters at a table (#1069): each sheet asks with its own char, so each gets its own One each
TP = table('dmp', 'Pair night', ['cade'])
s, c2 = req('POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': uid('cade'), 'name': 'Second', 'data': {'id': 900000003, 'name': 'Second', 'syncedAt': STAMP, 'inventory': []}, 'visibility': 'party'}, tok('cade'))
code = req('GET', '/api/collections/tables/records/' + TP, tok=SU)[1].get('code')
sj = req('POST', '/api/tables/join', {'code': code, 'character': c2['id']}, tok('cade'))[0]
PR = chest(op('dmp', TP, 'save', name='Pair', mode='each', items=[item('Torch', 3), item('Longsword')])).get('id', 'x' * 15)
op('dmp', TP, 'place', id=PR); opn('cade', PR)
one_ = pick('cade', PR, 0)
mine = lambda ch: [p['mine'] for p in next(c for c in req('GET', '/api/chests?table=' + TP + ch, tok=tok('cade'))[1]['chests'] if c['id'] == PR)['picks']]
check('2 two characters of one player: the first one\'s pick is mine on its own sheet, not on the second\'s; a sheet from before (no char): mine', sj == 200 and one_[0] == 200 and [p['mine'] for p in chest(one_)['picks']] == [True]
      and [mine('&char=' + C['cade']['id']), mine('&char=' + c2['id']), mine('')] == [[True], [False], [True]], [sj, one_, mine('&char=' + c2['id'])])
r = req('POST', '/api/chests/%s/pick' % PR, {'char': c2['id'], 'i': 1, 'on': True}, tok('cade'))
check('2 …the second takes one too, and its answer says which pick is its own', r[0] == 200 and [p['mine'] for p in chest(r)['picks']] == [False, True], r)
check('2 …open again with the second\'s char marks only its own pick', [p['mine'] for p in chest(req('POST', '/api/chests/%s/open' % PR, {'char': c2['id']}, tok('cade')))['picks']] == [False, True])
check('2 …another player\'s character as char makes nothing mine that isn\'t', all(not p['mine'] for c in req('GET', '/api/chests?table=' + T + '&char=' + C['pip']['id'], tok=tok('cade'))[1]['chests'] for p in c.get('picks', [])))

# ── 3 Hand out ──
r = req('DELETE', '/api/collections/memberships/records/' + next(x['id'] for x in seats if x['character'] == C['bree']['id']), tok=SU)
check('(set-up: Bree leaves the table before Hand out)', r[0] == 204, r)
before = {n: play(n) for n in ('pip', 'cade', 'hid', 'codm', 'priv', 'stale', 'full', 'big')}
r = op('dm', T, 'handout', id=HO); H = chest(r)
check('3 the DM hands out the hoard', r[0] == 200 and H.get('state') == 'done', r)
P = {n: rows(n) for n in ('pip', 'priv', 'stale', 'noplay', 'hid', 'bree', 'full', 'big', 'cade')}
check('3 one dm_gifts row per pick (Pip 2, Private 1, Stale 1, No-tracker 1, Hidden 1)', [len(P[n]) for n in ('pip', 'priv', 'stale', 'noplay', 'hid')] == [2, 1, 1, 1, 1], {n: len(v) for n, v in P.items()})
check('3 unseated before Hand out (Bree): nothing', P['bree'] == [] and 'gp' not in str(play('bree').get('state', {}).get('coinLog')), P['bree'])
g = P['pip'][0] if P['pip'] else {}
check('3 rows are accepted, qty 1, from the table, item dm:true with tbl = T, no chest field', all(x['state'] == 'accepted' and x['qty'] == 1 and x['fromName'] == 'Chest night'
      and x['item'].get('dm') is True and x['item'].get('tbl') == T and x['item'].get('pic') == '' and 'chest' not in x for x in sum(P.values(), [])) and len(sum(P.values(), [])) == 6, g)
after = play('pip'); st = after.get('state', {})
ents = {k: v for k, v in st.get('addm', {}).items() if k.startswith('add-g')}
e = ents.get('add-g' + g.get('id', ''), {})
check('3 Pip\'s tracker: an addm entry per row, as giftsSettle builds it', sorted(ents) == sorted('add-g' + x['id'] for x in P['pip']) and e.get('inv', {}).get('id') == 'add-g' + g.get('id', '')
      and e['inv'].get('added') is True and e['inv'].get('from') == 'Chest night' and e['inv'].get('qty') == 1 and e['inv'].get('equipped') is False and e['inv'].get('dm') is True
      and e.get('had') == (1 if g.get('item', {}).get('name') == 'Rope, Hempen (50 feet)' else 0) and e.get('at', 0) > 1700000000000, e)
check('3 …with its at and by ("dmboard")', all(st['at'].get('addm.' + k, 0) > 1700000000000 and st['by'].get('addm.' + k) == 'dmboard' for k in ents), [st.get('at'), st.get('by')])
check('3 coins: 92 gp over 9 seats is 10 each (rest 2): Pip 5 → 15 gp; sp 5 stays whole (rest)', st.get('coins', {}).get('gp') == 15 and not st['coins'].get('sp'), st.get('coins'))
check('3 …coins.gp and coinLog with a later time and "dmboard"', st['at'].get('coins.gp', 0) > 1700000000000 and st['by'].get('coins.gp') == 'dmboard' and st['by'].get('coinLog') == 'dmboard', st.get('by'))
check('3 …the coin log stays at 20 lines, the newest "+10 gp: Dragon hoard"', len(st.get('coinLog', [])) == 20 and st['coinLog'][-1] == '+10 gp: Dragon hoard' and st['coinLog'][0] == '-1 gp line 1', st.get('coinLog'))
check('3 …rev + 1 (one save)', after.get('rev') == before['pip'].get('rev') + 1, [before['pip'].get('rev'), after.get('rev')])
for n in ('cade', 'codm', 'hid', 'full'):
    s2 = play(n).get('state', {})
    check('3 %s (Ready, %s) gets 10 gp' % (n, 'Hidden' if n == 'hid' else 'party'), s2.get('coins', {}).get('gp') == 15 and play(n).get('rev') == before[n].get('rev') + 1, s2.get('coins'))
s2 = play('priv'); pg = 'add-g' + (P['priv'][0]['id'] if P['priv'] else '')
check('3 Private sheet: its item yes (row and addm), its coins kept', s2['state'].get('coins', {}).get('gp') == 5 and pg in s2['state'].get('addm', {}), s2['state'].get('coins'))
s2 = play('stale')
check('3 stale stamp: the item row only (no addm, no coins), the tracker untouched', s2['state'].get('coins', {}).get('gp') == 5 and not s2['state'].get('addm') and s2.get('rev') == before['stale'].get('rev'), s2)
check('3 no play row: the item row only, still no play row', len(P['noplay']) == 1 and req('GET', '/api/collections/play/records?filter=' + q('character="%s"' % C['noplay']['id']), tok=SU)[1].get('totalItems') == 0)
s2 = play('big')
check('3 a play state near 256,000 bytes: the pick stays, nothing written', P['big'] == [] and s2.get('rev') == before['big'].get('rev') and s2['state'].get('coins', {}).get('gp') == 5, [len(P['big']), s2.get('rev')])
why = {x['who']: x['k'] for x in (one('dm', T, HO) or {}).get('left', {}).get('why', [])}
check('3 the DM\'s "not given" lines: Private "private", Stale and No-tracker "notOpened", Big "full"', why == {'Priv': 'private', 'Stale': 'notOpened', 'Noplay': 'notOpened', 'Big': 'full'}, why)
L = one('dm', T, HO) or {}
check('3 left: the coins kept (rest 2 gp and 5 sp, plus four shares of 10 gp)', L.get('left', {}).get('coins') == {'gp': 42, 'sp': 5}, L.get('left'))
check('3 …the items left: Big\'s Rope (its pick stayed) and Bree\'s (she left)', [(x['i'], x['left']) for x in L.get('items', []) if x['left']] == [(0, 2)], [(x['i'], x['left']) for x in L.get('items', [])])
check('3 a player sees the done chest without left', 'left' not in (one('pip', T, HO) or {'left': 1}))
r = pick('cade', HO, 0); check('3 a pick after Hand out: 409 "The loot has been handed out"', r[0] == 409 and r[1].get('message', '').startswith('The loot has been handed out'), r)
# the 50-item cap: two picks at 49 added items
FC = chest(op('dm', T, 'save', name='Full chest', mode='party', items=[item('Torch', 2), item('Lantern, Hooded')])).get('id', 'x' * 15)
op('dm', T, 'place', id=FC); opn('dm', FC); pick('full', FC, 0); pick('full', FC, 0); pick('cade', FC, 1)
pf = play('full'); op('dm', T, 'handout', id=FC)
why = {x['who']: x['k'] for x in (one('dm', T, FC) or {}).get('left', {}).get('why', [])}
check('3 49 added items and 2 picks: both stay in the chest, "full"; nothing written', rows('full') == [] and why == {'Full': 'full'} and play('full').get('rev') == pf.get('rev')
      and [(x['i'], x['left']) for x in one('dm', T, FC)['items']] == [(0, 2), (1, 0)] and len(rows('cade')) == 1, [why, len(rows('full'))])
# the DM and the co-DM hand out at once
X = chest(op('dm', T, 'save', name='Race chest', mode='party', items=[item('Torch')], coins={'gp': 9})).get('id', 'x' * 15)
op('dm', T, 'place', id=X); opn('pip', X); pick('pip', X, 0)
gp0 = play('pip')['state']['coins']['gp']; n0 = len(rows('pip'))
out = []; th = [threading.Thread(target=lambda n=n: out.append(op(n, T, 'handout', id=X))) for n in ('dm', 'codm')]
[t.start() for t in th]; [t.join() for t in th]
check('3 the DM and co-DM hand out at once: 200 and 409', sorted(o[0] for o in out) == [200, 409], [o[0] for o in out])
check('3 …one row for the pick, coins once (9 gp over 9 seats: +1)', len(rows('pip')) == n0 + 1 and play('pip')['state']['coins']['gp'] == gp0 + 1, [len(rows('pip')) - n0, play('pip')['state']['coins']['gp'] - gp0])

# an item with properties that aren't texts (sent past the form): the texts only, in the chest, the gift and the tracker
r = op('dm', T, 'save', name='Odd chest', mode='party', items=[{'k': 'srd', 'item': {'name': 'Longsword', 'filter': 'Weapon', 'damage': '1d8', 'dmgType': {'toString': 1, 'valueOf': 1}, 'props': [1, 'Versatile (1d10)', None]}, 'qty': 1}]); OD = chest(r).get('id', 'x' * 15)
op('dm', T, 'place', id=OD); opn('pip', OD); pick('pip', OD, 0); had = {x['id'] for x in rows('pip')}; op('dm', T, 'handout', id=OD)
g = next((x for x in rows('pip') if x['id'] not in had), {}); e = play('pip')['state'].get('addm', {}).get('add-g' + g.get('id', ''), {})
check('3 an item with a number among its properties: chest, gift and tracker keep the texts only', [(row(OD).get('items') or [{}])[0].get('item', {}).get('props'), g.get('item', {}).get('props'), e.get('inv', {}).get('props')] == [['Versatile (1d10)']] * 3 and g['item'].get('dmgType') == e['inv'].get('dmgType') == {}, [r, g, e])

# ── 3b names in "not given": from the seats as they are now, never stored (26 Dec 2026) ──
st = (row(HO).get('left') or {}).get('why', [])
check('3b Hand out stores the character\'s id and the reason, no name', len(st) == 5 and all(set(w) == {'c', 'k'} for w in st), st)
# a chest handed out before: the same, with the names and Hidden marks of that evening
req('PATCH', '/api/collections/table_chests/records/' + HO, {'left': dict(row(HO)['left'], why=[dict(w, name='Oldname', hid=False) for w in st])}, SU)
whys = lambda n: [(w['who'], w.get('gone')) for w in (one(n, T, HO) or {}).get('left', {}).get('why', [])]
NOW = [('Priv', False), ('Stale', False), ('Noplay', False)] + [('Big', False)] * 2   # (Big: its picks and its coins)
check('3b an old chest: the names come from the seats, for the DM and the co-DM', sorted(whys('dm')) == sorted(whys('codm')) == sorted(NOW), [whys('dm'), whys('codm')])
seat_hidden(T, 'stale')
check('3b Stale becomes Hidden: the co-DM reads no name any more, the DM still does', (None, False) in whys('codm') and 'Stale' not in str(whys('codm')) and ('Stale', False) in whys('dm'), [whys('codm'), whys('dm')])
s = [req('DELETE', '/api/collections/characters/records/' + C['noplay']['id'], tok=tok('noplay'))[0], req('DELETE', '/api/collections/users/records/' + uid('priv'), tok=SU)[0]]
got = [whys('dm'), whys('codm')]
check('3b a deleted character and a deleted account: no name, "gone", for the DM and the co-DM', all(200 <= x < 300 for x in s) and all(sum(w == (None, True) for w in g) == 2 and 'Noplay' not in str(g) and 'Priv' not in str(g) for g in got), [s, got])
ex = next((x for x in (req('GET', '/api/account/dm-data', tok=tok('dm'))[1] or {}).get('chests', []) if x['id'] == HO), {}).get('left') or {}
check('3b …the DM\'s data download holds the ids and reasons, no name', len(ex.get('why', [])) == 5 and all(set(w) == {'c', 'k'} for w in ex['why']) and ex.get('coins'), ex)
check('3b …no player reads the lines', 'left' not in (one('pip', T, HO) or {'left': 1}))

# ── 4 homebrew links ──
person('pip3')
T3 = table('dmh', 'Homebrew chest night', ['pip3'])
mkhb = lambda name: (req('POST', '/api/homebrew', {'table': T3, 'name': name, 'filter': 'Wondrous item', 'text': 'Shiny.'}, tok('dmh'))[1] or {}).get('item', {})
A, Bh, Ch = mkhb('Gone Gem'), mkhb('Unused Orb'), mkhb('Old DM Crown')
HC = chest(op('dmh', T3, 'save', name='Brew chest', mode='party', items=[{'k': 'h', 'id': x.get('id', 'x' * 15), 'qty': 1} for x in (A, Bh, Ch)] + [item('Torch')])).get('id', 'x' * 15)
op('dmh', T3, 'place', id=HC); opn('pip3', HC)
got = [pick('pip3', HC, k)[0] for k in range(4)]
h = one('pip3', T3, HC) or {}
check('4 a chest with three homebrew links and a Torch: Pip3 picks all four, the links show their items', got == [200] * 4 and [x['item']['name'] for x in h.get('items', [])] == ['Gone Gem', 'Unused Orb', 'Old DM Crown', 'Torch'], [got, h.get('items')])
req('DELETE', '/api/homebrew/' + A.get('id', 'x'), tok=tok('dmh'))
req('PATCH', '/api/homebrew/' + Bh.get('id', 'x'), {'table': T3, 'updated': Bh.get('updated'), 'on': False}, tok('dmh'))
gone = lambda: [x['gone'] for x in (one('dmh', T3, HC) or {}).get('items', [])]
check('4 a deleted item and one not used at the table: "No longer here" (gone)', gone() == [True, True, False, False], gone())
check('4 …not pickable (400)', pick('pip3', HC, 0, on=False)[0] == 200 and pick('pip3', HC, 0)[0] == 400)
U['dmh2'] = user('chdmh2' + sfx)
s = [req('PATCH', '/api/collections/tables/records/' + T3, {'dm': ''}, SU)[0], req('PATCH', '/api/collections/tables/records/' + T3, {'dm': uid('dmh2')}, SU)[0]]
check('4 a new DM: the old DM\'s item is gone too (hb.owner isn\'t the table\'s DM)', s == [200, 200] and [x['gone'] for x in (one('dmh2', T3, HC) or {}).get('items', [])] == [True, True, True, False], s)
r = op('dmh2', T3, 'handout', id=HC); got = sorted(x['item']['name'] for x in rows('pip3'))
check('4 the new DM hands out: the links\' picks are dropped, only the Torch lands', r[0] == 200 and got == ['Torch'], [r[0], got])

# ── 5 the DM's account deleted; the data download ──
person('pip5'); T5 = table('dmd', 'Doomed DM night', ['pip5'])
D = chest(op('dmd', T5, 'save', name='Draft', items=[item('Torch')])).get('id', 'x' * 15)
PL = chest(op('dmd', T5, 'save', name='Placed', items=[item('Torch')])).get('id', 'x' * 15); op('dmd', T5, 'place', id=PL)
DN = chest(op('dmd', T5, 'save', name='Done', items=[item('Torch')])).get('id', 'x' * 15); op('dmd', T5, 'place', id=DN); opn('pip5', DN); op('dmd', T5, 'handout', id=DN)
ex = req('GET', '/api/account/dm-data', tok=tok('dmd'))[1] or {}
check('5 the DM\'s data download lists its three chests with their contents, without by', sorted(x['id'] for x in ex.get('chests', [])) == sorted([D, PL, DN])
      and all('by' not in x and x.get('items') for x in ex['chests']), [x.get('id') for x in ex.get('chests', [])])
check('5 …a player\'s lists none of them', [x['id'] for x in (req('GET', '/api/account/dm-data', tok=tok('pip5'))[1] or {}).get('chests', [])] == [])
s = req('DELETE', '/api/collections/users/records/' + uid('dmd'), tok=SU)[0]
check('5 the DM\'s account is deleted: the draft goes, the placed and done chests stay', 200 <= s < 300 and row(D).get('id') is None and row(PL).get('id') == PL and row(DN).get('id') == DN, [s, row(D).get('id')])

# ── 6 down() on a copy ──
PB_WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
PB_BIN = next((b for b in (os.environ.get('PB_BIN'), PB_WORK + '/pocketbase', '/home/claude/pbbin/pocketbase') if b and os.path.exists(b)), None)
tmp = tempfile.mkdtemp(prefix='chestdown')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ('data.db', 'auxiliary.db'):
        src = os.path.join(PB_WORK, 'pb_data', db)
        if os.path.exists(src):
            a, b = sqlite3.connect(src), sqlite3.connect(os.path.join(tmp, 'pb_data', db)); a.backup(b); a.close(); b.close()
    shutil.copytree(os.path.join(PB_WORK, 'pb_migrations'), tmp + '/pb_migrations')
    sql = lambda s, *p: sqlite3.connect(tmp + '/pb_data/data.db').execute(s, p).fetchall()
    has = lambda: bool(sql("SELECT 1 FROM _collections WHERE name = 'table_chests'"))
    plays = lambda: sql("SELECT id, state FROM play ORDER BY id")
    pb = lambda *a: subprocess.run([PB_BIN, 'migrate', *a, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + tmp + '/pb_migrations'], capture_output=True, text=True, input='y\n', timeout=120)
    c = sqlite3.connect(tmp + '/pb_data/data.db')
    c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765700000_chests.js'"); c.commit(); c.close()
    # 1765740000_chest_why_ids.js: a chest handed out with names, taken through it again
    WHY = '1765740000_chest_why_ids.js'; c = sqlite3.connect(tmp + '/pb_data/data.db')
    c.execute("UPDATE table_chests SET `left` = ? WHERE id = ?", (json.dumps({'items': [{'i': 0, 'qty': 1}], 'coins': {'gp': 3}, 'why': [{'c': 'x' * 15, 'name': 'Oldname <&"', 'hid': True, 'k': 'full'}, {'c': 'y' * 15, 'name': 'B', 'k': 'private'}]}), HO))
    c.execute("UPDATE table_chests SET `left` = ? WHERE id = ?", ('null', PR))
    # odd ones, only by hand: left alone, and the server still starts
    ODDL = ['{"why":["abc",{"c":"x","name":"N"}]}', '{"why":[""]}', '{"why":[null,1,[{"name":"N"}]]}', '{"why":[]}', '{"why":"x"}', '[]', '', 'not json']
    odd = [i for i, in c.execute("SELECT id FROM table_chests WHERE id NOT IN (?, ?) ORDER BY id LIMIT ?", (HO, PR, len(ODDL)))]
    [c.execute("UPDATE table_chests SET `left` = ? WHERE id = ?", (l, i)) for l, i in zip(ODDL, odd)]
    c.execute("DELETE FROM _migrations WHERE file = ?", (WHY,)); c.commit(); c.close()
    others = lambda: sql("SELECT id, `left`, updated FROM table_chests WHERE id != ? ORDER BY id", HO); o0, u0 = others(), sql("SELECT updated FROM table_chests WHERE id = ?", HO); r = pb('up')
    check('6 the names go from a chest handed out before, ids and reasons, items and coins stay; every other chest as it was', r.returncode == 0 and json.loads(sql("SELECT `left` FROM table_chests WHERE id = ?", HO)[0][0]) ==
          {'items': [{'i': 0, 'qty': 1}], 'coins': {'gp': 3}, 'why': [{'c': 'x' * 15, 'k': 'full'}, {'c': 'y' * 15, 'k': 'private'}]} and [x for x in others() if x[0] in odd] == [x for x in o0 if x[0] in odd] and len(odd) == len(ODDL)
          and [(i, json.loads(l or 'null'), u) for i, l, u in others() if i not in odd] == [(i, json.loads(l or 'null'), u) for i, l, u in o0 if i not in odd]
          and sql("SELECT updated FROM table_chests WHERE id = ?", HO) == u0 and len(o0) > 5, [r.stdout + r.stderr, sql("SELECT `left` FROM table_chests WHERE id = ?", HO)])
    c = sqlite3.connect(tmp + '/pb_data/data.db'); c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765700000_chests.js'"); c.commit(); c.close()
    p0 = plays(); r = pb('down', '1')
    check('6 migrate down 1 drops table_chests; the play records (handed-out items and coins) stay as they were', r.returncode == 0 and not has() and plays() == p0 and len(p0) > 5, r.stdout + r.stderr)
    r = pb('up'); check('6 …and up again brings it back', r.returncode == 0 and has(), r.stdout + r.stderr)
finally:
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(0 if all_ok() else 1)
