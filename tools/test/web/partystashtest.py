# Server test of the party's shared items (#1241: GET /api/ddb/party/{character}, pb_hooks/ddb.pb.js, ddb_utils.js partyStash)
# and of `map` in GET /api/tables (#1240 part 2, table.pb.js). Why: the route hands out a whole campaign's stash, so this
# pins who may read it, that the campaign is the server's own, that no private character's name leaks, that a broken answer is an
# error and never an empty stash, and that a hidden map tells a player nothing.
#   1 the owner and a party member get items, coins and names; only the fields the sheet needs, no other character's id
#   (the names are worked out per asker, never kept: Pip hides himself and his name goes at once)
#   2 the same 404 for an outsider, another campaign, an unverified character, no campaign, a Hidden one asked by a
#     member, the table's DM without a character, one who left the campaign (also while the answer is still kept), a made-up id; 401 signed out; 403 board links
#   3 kept 15 s: a second ask makes no new read; a broken answer (no list, not JSON, too big, none) is a 400 and isn't kept
#   4 map: no board, a hidden map, a shown one, hidden again
# Stands in for D&D Beyond with saved answers in DDB_FIXTURES (characters 900000811-817, party-900200811 and -812), removed
# at the end. Accounts made by the test superuser (REVIEW.md R11). Run: bash tools/verify.sh partystashtest.
import copy, json, os, sys, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import req, _su, user, check, all_ok, upmap, jpeg
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
SU = _su(); q = urllib.parse.quote
BAY, FAR, DMU = 900200811, 900200812, 900100811
IDS = range(900000811, 900000818); F = lambda n: os.path.join(D, '%s.json' % n)
base = json.load(open(F(900000001)))
def answer(cid, name, camp):
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=camp, name='Stash Bay' if camp == BAY else 'Far Bay', dmUserId=DMU, description='', characters=[]) if camp else None
    json.dump(a, open(F(cid), 'w'))
item = lambda i, name, qty=1, by=None, cont=BAY, **d: {'id': i, 'entityTypeId': 1, 'quantity': qty, 'isAttuned': False, 'equipped': by is not None, 'equippedEntityId': by, 'containerEntityId': cont,
    'containerEntityTypeId': 618115330, 'limitedUse': None, 'definition': dict({'id': i + 1, 'name': name, 'type': 'Potion', 'filterType': 'Potion', 'rarity': 'Common', 'description': '<p>Text</p>', 'avatarUrl': 'https://example.test/a.png', 'sources': [{'sourceId': 1}]}, **d)}
def stash(camp, items, raw=None, **coins):
    open(F('party-%d' % camp), 'w').write(raw if raw is not None else json.dumps({'id': 0, 'success': True, 'message': 'ok', 'data': {'partyItems': items, 'sharingState': 1, 'partyValues': [], 'currency': dict({'cp': 0, 'sp': 0, 'gp': 0, 'ep': 0, 'pp': 0}, **coins)}}))
def gone_files():
    for n in list(IDS) + ['party-%d' % BAY, 'party-%d' % FAR]:
        if os.path.exists(F(n)): os.remove(F(n))
def mk(tok, owner, ddb, vis='party'):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb, 'inventory': []}, 'visibility': vis}, tok)
    return c if s == 200 else {'id': 'x' * 15, 'err': c}
get = lambda tok, c: req('GET', '/api/ddb/party/' + (c if isinstance(c, str) else c['id']), tok=tok)
names = lambda r: [i['definition'].get('name') for i in r[1]['items']] if r[0] == 200 else r[0]
patch = lambda c, b: req('PATCH', '/api/collections/characters/records/' + c['id'], b, SU)
KEEP = 16

try:
    for cid, n, camp in ((900000811, 'Corwin', BAY), (900000812, 'Pip', BAY), (900000813, 'Bree', BAY), (900000814, 'Una', BAY), (900000815, 'Oz', FAR), (900000816, 'Nim', None), (900000817, 'Hush', BAY)): answer(cid, n, camp)
    stash(BAY, [item(1, 'Potion of Healing', 8), item(3, 'Moon Lute', by=900000812), item(5, 'Dusk Cloak', by=900000813), item(7, 'Old Boots', by=123456)], gp=12, sp=-4, cp=3.7)
    stash(FAR, [item(9, 'Far Gem', cont=FAR)])
    R = str(int(time.time()))[-6:]
    (tc, ic), (tp, ip), (tb, ib), (tu, iu), (to, io), (th, ih), (td, idd), (tx, ix) = [user('stash' + x + R) for x in ('corwin', 'pip', 'bree', 'una', 'oz', 'hush', 'dm', 'out')]
    corwin, pip, bree, una, oz, nim, hush = mk(tc, ic, 900000811), mk(tp, ip, 900000812), mk(tb, ib, 900000813, 'private'), mk(tu, iu, 900000814), mk(to, io, 900000815), mk(tp, ip, 900000816), mk(th, ih, 900000817)
    for c in (corwin, pip, bree, oz, nim, hush): patch(c, {'verified': True})
    patch(bree, {'visibility': 'private'}); req('PATCH', '/api/collections/characters/records/' + hush['id'], {'visibility': 'hidden'}, th)
    T = (req('GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%d'" % BAY), tok=SU)[1].get('items') or [{}])[0].get('id', '')
    st = lambda b: req('PATCH', '/api/collections/tables/records/' + T, b, SU)
    st({'dm': idd, 'dm_ddb_user': DMU})
    check('(set-up)', all(not c.get('err') for c in (corwin, pip, bree, una, oz, nim, hush)) and corwin.get('campaign') == str(BAY) and nim.get('campaign') == '' and T, [c.get('err') for c in (corwin, pip, bree, una, oz, nim, hush)])

    # ── 1 Who may read, and what comes ──
    r = get(tc, corwin); J = r[1] if r[0] == 200 else {}
    check('1 the owner gets the shared items', names(r) == ['Potion of Healing', 'Moon Lute', 'Dusk Cloak', 'Old Boots'] and J['items'][0]['quantity'] == 8, r)
    check('1 …coins as whole numbers of 0 or more', J.get('coins') == {'cp': 3, 'sp': 0, 'ep': 0, 'gp': 12, 'pp': 0}, J.get('coins'))
    check('1 …only the fields the sheet needs', bool(J) and not any(k in json.dumps(J) for k in ('avatarUrl', 'sources', 'partyValues', 'sharingState')), J)
    check('1 …Pip\'s name behind his lute; not the Private Bree\'s, not a stranger\'s', J.get('by') == {'3': 'Pip'}, J.get('by'))
    check('1 …and no wearer\'s D&D Beyond id anywhere in the answer', bool(J) and not any(k in json.dumps(J) for k in ('900000812', '900000813', '123456', 'equippedEntityId')), J)
    check('1 …Bree\'s player does see her own', get(tb, bree)[1].get('by') == {'3': 'Pip', '5': 'Bree'}, get(tb, bree)[1])
    patch(pip, {'visibility': 'hidden'}); x = get(tc, corwin)[1].get('by'); patch(pip, {'visibility': 'party'}); check('1 Pip hides himself: his name goes at once, also from the kept answer', x == {}, x)
    check('1 a party member on another\'s sheet', names(get(tp, corwin)) == names(r)); check('1 a Hidden character\'s own player', get(th, hush)[0] == 200)
    check('1 the other campaign\'s player gets theirs, not this one', names(get(to, oz)) == ['Far Gem'])

    # ── 2 Nobody else ──
    no = get(tx, corwin); check('2 an outsider: 404', no[0] == 404, no)
    for what, tok, c in (('another campaign\'s player', to, corwin), ('an unverified character\'s own player', tu, una), ('its player on a member\'s sheet', tu, corwin), ('a character in no campaign', tp, nim), ('a Hidden one asked by a member', tc, hush), ('the table\'s DM without a character here', td, corwin), ('a made-up id', tc, 'a' * 15), ('a D&D Beyond id', tc, '900000811')):
        x = get(tok, c); check('2 ' + what + ': the same 404', x[0] == 404 and x[1].get('message') == no[1].get('message'), x)
    check('2 signed out: 401', get(None, corwin)[0] == 401)
    links = []
    for k in ('', 'spectator'):
        s, L = req('POST', '/api/board/link', dict({'table': T}, **({'kind': k} if k else {})), td); links.append(screen_join(req, _su, {'code': L.get('code')})[1].get('token'))
    check('2 a board tablet and a spectator: 403', all(links) and [get(t, corwin)[0] for t in links] == [403, 403], [get(t, corwin)[0] for t in links])
    refresh = lambda c: req('POST', '/api/ddb/campaign/' + c['id'], {}, tp)[0]
    get(tp, pip); answer(900000812, 'Pip', None); refresh(pip); x = [get(tp, corwin)[0], get(tp, pip)[0]]; answer(900000812, 'Pip', BAY); refresh(pip)
    check('2 Pip left the campaign (his next refresh): 404 at once, also while the answer is kept', x == [404, 404], x)

    # ── 3 Kept shortly; broken answers ──
    time.sleep(KEEP); a = names(get(tc, corwin)); stash(BAY, [item(1, 'New Potion')]); b = names(get(tp, corwin))
    check('3 a second ask within 15 s: the kept answer, no new read', a == b and 'New Potion' not in b, [a, b])
    time.sleep(KEEP); check('3 …after that the new one', names(get(tc, corwin)) == ['New Potion'])
    for what, raw in (('no list of items', '{"success":true,"data":{}}'), ('success false', '{"success":false,"data":{"partyItems":[]}}'), ('not JSON', '<html>no</html>'), ('over 1 MB', json.dumps({'success': True, 'data': {'partyItems': [], 'x': 'y' * 1100000}}))):
        time.sleep(KEEP if what.startswith('no list') else 0); stash(BAY, None, raw=raw); x = get(tc, corwin)
        check('3 ' + what + ': 400, not an empty stash', x[0] == 400, x)
    os.remove(F('party-%d' % BAY)); check('3 no answer: 400', get(tc, corwin)[0] == 400)
    stash(BAY, [None, 5, {'id': 1}, item(2, 'Good')]); x = get(tc, corwin); check('3 …none of them kept; odd entries left out', names(x) == ['Good'], x)
    time.sleep(KEEP); stash(BAY, [item(i, 'Bead %d' % i) for i in range(1, 402)]); check('3 at most 300 items', len(get(tc, corwin)[1].get('items', [])) == 300)

    # its own allowance: 20 reads in 10 minutes, and a sync still goes through after them
    s = 0; time.sleep(KEEP)
    for _ in range(25): stash(BAY, None, raw='{}'); s = get(tb, bree)[0]
    check('3 the 21st read in 10 minutes: 429; the player\'s own Sync still works', s == 429 and req('GET', '/api/ddb/900000813', tok=tb)[0] == 200, s)
    stash(BAY, [])

    # ── 4 A map on the table (#1240) ──
    mp = lambda tok, c=corwin: next((t.get('map') for t in req('GET', '/api/tables?character=' + c['id'], tok=tok)[1].get('tables', []) if t['id'] == T), 'none')
    check('4 no map: false', mp(tc) is False, mp(tc))
    req('POST', '/api/board/open', {'table': T}, td); s, m = upmap(T, td, jpeg(800, 600)); mid = (req('GET', '/api/collections/board_maps/records', tok=SU)[1].get('items') or [{}])
    B = req('GET', '/api/collections/boards/records?filter=' + q("table='%s'" % T), tok=SU)[1]['items'][0]['id']; mid = [x for x in mid if x.get('board') == B]
    check('4 a map lies there: true', s == 200 and mp(tc) is True, [s, m, mp(tc)])
    hide = lambda v: req('PATCH', '/api/collections/board_maps/records/' + mid[0]['id'], {'hidden': v}, SU)[0]
    hide(True); check('4 the DM hides it: false, for the DM\'s list as well', mp(tc) is False and next(t['map'] for t in req('GET', '/api/tables', tok=td)[1]['tables'] if t['id'] == T) is False)
    hide(False); check('4 shown again: true', mp(tc) is True)
finally: gone_files()
sys.exit(0 if all_ok() else 1)
