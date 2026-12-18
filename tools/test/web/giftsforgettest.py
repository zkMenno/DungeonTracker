# Server test of given items in "Download my data" and in account deletion (#801: server/account_export.go;
# spec: project doc claude/give-items-spec.md, "Export and deletion").
# Why: the export promises everything the account has, and an item_gifts row also names another player's account (by,
# the account that made it). This pins that the export holds the account's gifts in, out and asks without that, and
# that deleting the giver's account takes its rows along while the receiver keeps what they accepted. Fails on a
# server without #801's export (no itemGifts in /api/account/dm-data).
#   1 export: Corwin's holds his gift out (accepted and pending), the gift he got from Bree and Pip's ask of him; Pip's
#     and Bree's hold only their own rows; an outsider's none; no row holds by or any account id
#   2 deletion: Corwin's account deleted, every row to or from Corwin goes; Pip's accepted potion stays on Pip's play
#     record (an ordinary addm entry, as his sheet writes it on accept)
# Stands in for D&D Beyond with saved answers written into DDB_FIXTURES (characters 900000811-813, the invented
# campaign Gift Glen), removed at the end. Accounts made by the test superuser (REVIEW.md R11).
# Run: python3 tools/test/web/giftsforgettest.py [server URL], or bash tools/verify.sh giftsforgettest. Needs a server
# started with DDB_FIXTURES set (tools/devserver.sh).
import copy, json, os, sys, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
SU = _su()
GLEN, DMU = 900200811, 900100811
base = json.load(open(os.path.join(D, '900000001.json')))
IDS = (900000811, 900000812, 900000813)
def answer(cid, name):   # one saved D&D Beyond answer: a character in Gift Glen
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=GLEN, name='Gift Glen', dmUserId=DMU, description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
gone_files = lambda: [os.remove(os.path.join(D, '%d.json' % c)) for c in IDS if os.path.exists(os.path.join(D, '%d.json' % c))]

ARROWS = {'id': 511, 'name': 'Arrows', 'qty': 60, 'filter': 'Weapon', 'type': 'Ammunition'}
POTION = {'id': 512, 'name': 'Potion of Healing', 'qty': 1, 'filter': 'Potion'}
def mk(tok, owner, ddb, *items):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb, 'inventory': list(items)}, 'visibility': 'party'}, tok)
    return c if s == 200 else {'id': 'x' * 15, 'err': c}
def gid(r): return (r[1].get('gift') or {}).get('id', 'none') if r[0] == 200 and isinstance(r[1], dict) else 'none'
give = lambda tok, frm, to, src, qty: gid(req('POST', '/api/gifts', {'from': frm['id'], 'to': to['id'], 'src': str(src), 'qty': qty}, tok))
def exported(tok):
    s, d = req('GET', '/api/account/dm-data', tok=tok)
    return (d.get('itemGifts') if s == 200 and isinstance(d, dict) else None), s
rows_of = lambda c: req('GET', '/api/collections/item_gifts/records?perPage=100&filter=' + urllib.parse.quote("to='%s' || from='%s'" % (c['id'], c['id'])), tok=SU)[1].get('items', [])

made = []
try:
    for cid, n in zip(IDS, ('Corwin', 'Pip', 'Bree')): answer(cid, n)
    R = str(int(time.time()))[-6:]
    (tc, ic), (tp, ip), (tb, ib), (tx, ix) = [user('forget' + x + R) for x in ('corwin', 'pip', 'bree', 'out')]
    corwin = mk(tc, ic, 900000811, ARROWS, POTION); pip = mk(tp, ip, 900000812); bree = mk(tb, ib, 900000813, dict(ARROWS, id=611, qty=30))
    for c in (corwin, pip, bree): req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)
    GP = give(tc, corwin, pip, 512, 1); sp = req('POST', '/api/gifts/%s/accept' % GP, {}, tp)[0]   # out, accepted
    GA = give(tc, corwin, pip, 511, 2)                                                                 # out, pending
    s, a = req('POST', '/api/gifts/take', {'by': pip['id'], 'from': corwin['id'], 'src': '511', 'qty': 3}, tp); GK = gid((s, a))   # Pip asks Corwin
    GB = give(tb, bree, corwin, 611, 1)                                                                # in, from Bree
    made = [GP, GA, GK, GB]
    check('(set-up: three characters in Gift Glen, a potion given and accepted, arrows given, an ask, a gift from Bree)',
          all(not c.get('err') for c in (corwin, pip, bree)) and corwin.get('campaign') == str(GLEN) and sp == 200 and 'none' not in made,
          [corwin.get('err'), corwin.get('campaign'), sp, made, a])

    # ── 1 Export ──
    g, s = exported(tc); got = [x.get('id') for x in g or []]
    check('1 Corwin\'s export lists his gifts out (accepted and pending), the ask of him and Bree\'s gift in', g is not None and sorted(got) == sorted(made), [s, got, made])
    x = next((x for x in g or [] if x.get('id') == GP), {})
    check('1 …each row as stored (to, from, the item, its state)', x.get('to') == pip['id'] and x.get('from') == corwin['id'] and x.get('state') == 'accepted' and (x.get('item') or {}).get('name') == 'Potion of Healing', x)
    txt = json.dumps(g)
    check('1 …without by, nor any account\'s id', g is not None and all('by' not in r for r in g) and not any(i in txt for i in (ic, ip, ib)), txt[:300])
    g, s = exported(tp); check('1 Pip\'s export: the potion, the arrows and his ask, not Bree\'s gift to Corwin', g is not None and sorted(x['id'] for x in g) == sorted([GP, GA, GK]), [s, g])
    g, s = exported(tb); check('1 Bree\'s export: only her gift to Corwin', g is not None and [x['id'] for x in g] == [GB], [s, g])
    g, s = exported(tx); check('1 an outsider\'s export: none', g == [], [s, g])

    # ── 2 Deletion ──
    # Pip's sheet, on accept, writes the potion into his play record as an ordinary added item (add-g<id>; slice B)
    s1, play = req('POST', '/api/collections/play/records', {'character': pip['id'], 'state': {'addm': {'add-g' + GP: {'inv': {'name': 'Potion of Healing', 'qty': 1, 'added': True, 'from': 'Corwin'}, 'had': 0, 'at': 1, 't': 1}}}}, tp)
    s = req('DELETE', '/api/collections/users/records/' + ic, tok=SU)[0]
    check('2 Corwin\'s account is deleted', s1 == 200 and 200 <= s < 300, [s1, s])
    check('2 …his character and every gift row to or from him go', req('GET', '/api/collections/characters/records/' + corwin['id'], tok=SU)[0] == 404 and rows_of(corwin) == []
          and all(req('GET', '/api/collections/item_gifts/records/' + i, tok=SU)[0] == 404 for i in made), rows_of(corwin))
    s, p = req('GET', '/api/collections/play/records/' + (play.get('id') or 'none'), tok=tp)
    check('2 …Pip keeps the potion he accepted, on his own play record', s == 200 and ((p.get('state') or {}).get('addm') or {}).get('add-g' + GP, {}).get('inv', {}).get('name') == 'Potion of Healing', [s, p])
    g, s = exported(tp); check('2 …and Pip\'s export no longer lists Corwin\'s rows', g == [], [s, g])
finally:
    for i in made: req('DELETE', '/api/collections/item_gifts/records/' + i, tok=SU)
    gone_files()
sys.exit(0 if all_ok() else 1)
