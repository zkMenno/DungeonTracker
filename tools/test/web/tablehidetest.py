# Server test of the DM's Hide (#806 slice 2): POST /api/tables/hide and what a Hidden seat leaves out of
# GET /api/tables (server/pb_hooks/table.pb.js; spec: the project doc claude/ddb-campaign-join-spec.md §4, §7, D5, D6,
# D11, D12 A). Why: the route lets someone other than the owner change a sheet's sharing, so who may, for which
# character and from which level is a permission: a player can't hide another player's character; the DM of campaign A
# can't hide a character of campaign B, also when one player has a character in each; the seated co-DM can hide but
# still can't read the sheet; a Private sheet is refused (Hidden would open it to the DM); the owner can't share a DM's
# hide again while the table has a DM (also not by going Private first); a hide during an owner's save or share stays;
# only the DM side undoes a DM's hide and only the owner their own. And the other players lose the seat from their
# table list, at a campaign table and at a code table (joined or made with a Hidden character).
# Its own invented D&D Beyond answers 900000046-49 in the invented campaigns Shroudfen (900200046) and Gloamreach
# (900200047), written here and removed at the end (.gitignore keeps them out of git). Accounts are made by the test
# superuser (REVIEW.md R11). Run: python3 tools/test/web/tablehidetest.py [server URL], or bash tools/verify.sh
# tablehidetest (needs a server with DDB_FIXTURES).
import copy, json, os, sys, threading, uuid, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
RUN, SU, A, B2 = uuid.uuid4().hex[:6], _su(), '900200046', '900200047'
q = urllib.parse.quote
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name, camp, cname):   # a saved D&D Beyond answer: this character, in this campaign
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=int(camp), name=cname, description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
IDS = (900000046, 900000047, 900000048, 900000049)
def mk(who, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': who[1], 'data': {'id': ddb}, 'visibility': 'party'}, who[0])
    assert s == 200, c
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)
    return c
rec = lambda cid: req('GET', '/api/collections/characters/records/' + cid, tok=SU)[1]
setvis = lambda who, cid, v: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': v}, who[0])
hide = lambda who, t, cid, h=True: req('POST', '/api/tables/hide', {'table': t, 'character': cid, 'hidden': h}, who[0] if who else None)
table_of = lambda camp: req('GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%s'" % camp), tok=SU)[1]['items'][0]['id']
def members(who, tid, cid=''):   # the character ids GET /api/tables lists at that table for this account
    s, t = req('GET', '/api/tables' + ('?character=' + cid if cid else ''), tok=who[0])
    return [m['character'] for x in (t.get('tables') or []) if x['id'] == tid for m in x['members']]
try:
    answer(IDS[0], 'Ottiline Marsh', A, 'Shroudfen'); answer(IDS[1], 'Ottiline Fen', B2, 'Gloamreach')
    answer(IDS[2], 'Harl Dunmere', A, 'Shroudfen'); answer(IDS[3], 'Sabre Quillon', A, 'Shroudfen')
    pl, mate, dmA, dmB, codm, stranger = (user('th' + x + RUN) for x in ('pl', 'mate', 'dma', 'dmb', 'codm', 'str'))
    X, Y, M, CD = mk(pl, IDS[0]), mk(pl, IDS[1]), mk(mate, IDS[2]), mk(codm, IDS[3])
    check('(set-up) one player with a character in each campaign, a second player and the co-DM in Shroudfen',
          [rec(c['id']).get('campaign') for c in (X, Y, M, CD)] == [A, B2, A, A], [rec(c['id']).get('campaign') for c in (X, Y, M, CD)])
    TA, TB = table_of(A), table_of(B2)
    req('PATCH', '/api/collections/tables/records/' + TA, {'dm': dmA[1]}, SU)   # a DM change clears the co-DM: two steps
    s, t = req('PATCH', '/api/collections/tables/records/' + TA, {'codm': codm[1]}, SU)
    s2, _ = req('PATCH', '/api/collections/tables/records/' + TB, {'dm': dmB[1]}, SU)
    check('(set-up) both tables have a DM, Shroudfen a seated co-DM', s == 200 and t.get('codm') == codm[1] and s2 == 200, [s, s2])

    # ── who may hide whom (D5) ──────────────────────────────────────────────
    s, _ = hide(None, TA, X['id']); check('signed out: refused', s == 401, s)
    s, _ = hide(mate, TA, X['id']); check('a player can\'t hide another player\'s character', s == 404 and rec(X['id'])['visibility'] == 'party', s)
    s, _ = hide(pl, TA, X['id']); check('…nor the owner through the DM\'s route', s == 404, s)
    s, _ = hide(stranger, TA, X['id']); check('…nor a stranger', s == 404, s)
    s, _ = hide(dmA, TA, Y['id']); check('the DM of Shroudfen can\'t hide the same player\'s Gloamreach character at their table', s == 404 and rec(Y['id'])['visibility'] == 'party', s)
    s, _ = hide(dmA, TB, Y['id']); check('…nor at Gloamreach\'s table', s == 404 and rec(Y['id'])['visibility'] == 'party', s)
    s, _ = hide(dmB, TB, X['id']); check('the DM of Gloamreach can\'t hide the Shroudfen character', s == 404 and rec(X['id'])['visibility'] == 'party', s)
    s, _ = hide(dmB, TA, X['id']); check('…nor by naming Shroudfen\'s table', s == 404, s)
    s, _ = req('POST', '/api/tables/hide', {'table': TA, 'character': X['id']}, dmA[0]); check('hidden must say true or false', s == 400 and rec(X['id'])['visibility'] == 'party', s)
    setvis(mate, M['id'], 'private')
    s, d = hide(dmA, TA, M['id']); check('a Private sheet can\'t be hidden by the DM (400, saying why)', s == 400 and 'Private' in json.dumps(d) and rec(M['id'])['visibility'] == 'private', [s, d])
    setvis(mate, M['id'], 'party')

    # ── the co-DM hides; reading stays the DM's (D12 A) ─────────────────────
    s, h = hide(codm, TA, X['id']); r = rec(X['id'])
    check('the seated co-DM hides it: Hidden, by the DM side', s == 200 and r['visibility'] == 'hidden' and r.get('hidden_by') == 'dm' and h.get('visibility') == 'hidden', [s, h, r['visibility'], r.get('hidden_by')])
    s, _ = req('GET', '/api/collections/characters/records/' + X['id'], tok=codm[0]); check('…and still gets 404 reading the sheet', s == 404, s)
    s, _ = req('GET', '/api/collections/characters/records/' + X['id'], tok=dmA[0]); check('the DM reads it', s == 200, s)
    s, _ = req('GET', '/api/collections/characters/records/' + X['id'], tok=mate[0]); check('the other player doesn\'t', s == 404, s)
    s, m = req('GET', '/api/collections/memberships/records?filter=' + q("character='%s'" % X['id']), tok=SU)
    check('its seat row is marked hidden', s == 200 and m['items'] and all(x.get('hidden') is True for x in m['items']), m)
    check('GET /api/tables: the other player\'s list of the table leaves the seat out', X['id'] not in members(mate, TA) and M['id'] in members(mate, TA), members(mate, TA))
    check('…the DM, the co-DM and the owner still see it', all(X['id'] in members(w, TA) for w in (dmA, codm)) and X['id'] in members(pl, TA, X['id']), [members(dmA, TA), members(codm, TA)])
    s, h = hide(dmA, TA, X['id']); check('hiding again changes nothing', s == 200 and rec(X['id']).get('hidden_by') == 'dm', [s, h])

    # ── the owner can't undo a DM's hide while the table has a DM (D6 A) ────
    for v in ('party', 'public'):
        s, _ = setvis(pl, X['id'], v); check('the owner can\'t share it again as %s' % v, s == 400 and rec(X['id'])['visibility'] == 'hidden', s)
    s, _ = setvis(pl, X['id'], 'private'); check('…can go Private', s == 200 and rec(X['id'])['visibility'] == 'private', s)
    s, _ = setvis(pl, X['id'], 'party'); check('…but not Private then Campaign only', s == 400 and rec(X['id'])['visibility'] == 'private', s)
    s, _ = setvis(pl, X['id'], 'hidden'); check('…and back to Hidden it is still the DM\'s hide', s == 200 and rec(X['id']).get('hidden_by') == 'dm', s)

    # ── unhide ─────────────────────────────────────────────────────────────
    s, _ = hide(mate, TA, X['id'], False); check('a player can\'t unhide it', s == 404 and rec(X['id'])['visibility'] == 'hidden', s)
    s, h = hide(dmA, TA, X['id'], False); r = rec(X['id'])
    check('the DM unhides it: back to Campaign only, the hide gone', s == 200 and r['visibility'] == 'party' and r.get('hidden_by') == '', [s, h, r['visibility'], r.get('hidden_by')])
    check('…and the other player sees the seat again', X['id'] in members(mate, TA), members(mate, TA))
    setvis(pl, X['id'], 'hidden')
    s, d = hide(dmA, TA, X['id'], False); check('a player\'s own hide: the DM can\'t undo it (400)', s == 400 and rec(X['id'])['visibility'] == 'hidden' and rec(X['id']).get('hidden_by') == 'owner', [s, d])
    s, h = hide(codm, TA, X['id']); check('…nor make it a DM\'s hide by hiding again', s == 200 and rec(X['id']).get('hidden_by') == 'owner', [s, h])
    setvis(pl, X['id'], 'party')

    # ── a hide racing the owner's save or share stays hidden ────────────────
    def race(owner_body):
        out = {}
        def own(i): out[i] = req('PATCH', '/api/collections/characters/records/' + X['id'], owner_body(i), pl[0])[0]
        def dm(): out['hide'] = hide(dmA, TA, X['id'])[0]
        ts = [threading.Thread(target=own, args=(i,)) for i in range(4)] + [threading.Thread(target=dm)]
        for t in ts: t.start()
        for t in ts: t.join()
        return out
    out = race(lambda i: {'data': {'id': IDS[0], 'n': i}}); r = rec(X['id'])
    check('a DM hide during the owner\'s sheet saves: still hidden', out.get('hide') == 200 and r['visibility'] == 'hidden' and r.get('hidden_by') == 'dm', [out, r['visibility'], r.get('hidden_by')])
    hide(dmA, TA, X['id'], False)
    out = race(lambda i: {'visibility': 'public'}); r = rec(X['id'])
    check('a DM hide during the owner\'s share: still hidden', out.get('hide') == 200 and r['visibility'] == 'hidden' and r.get('hidden_by') == 'dm', [out, r['visibility'], r.get('hidden_by')])

    # ── code tables (D11): the seat mirrors Hidden, no Hide there ───────────
    s, ct = req('POST', '/api/tables', {'name': 'Fogwatch ' + RUN, 'character': M['id']}, mate[0])
    s2, _ = req('POST', '/api/tables/join', {'code': ct['code'], 'character': X['id']}, pl[0])
    CT = ct['table']['id']
    s3, m = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s' && character='%s'" % (CT, X['id'])), tok=SU)
    check('joining a code table with a Hidden character: the seat is hidden', s == 200 and s2 == 200 and m['items'] and m['items'][0].get('hidden') is True, [s, s2, m])
    check('…the other player\'s list of that table leaves it out', X['id'] not in members(mate, CT) and X['id'] in members(pl, CT), members(mate, CT))
    s, mt = req('POST', '/api/tables', {'name': 'Mistmoor ' + RUN, 'character': X['id'], 'dm': True}, pl[0])
    s2, m = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s'" % mt['table']['id']), tok=SU)
    check('making a code table with a Hidden character: its seat is hidden too', s == 200 and m['items'] and m['items'][0].get('hidden') is True, m)
    s, _ = hide(pl, mt['table']['id'], X['id'], False); check('no Hide at a code table, not even for its DM', s == 404 and rec(X['id'])['visibility'] == 'hidden', s)
finally:
    for cid in IDS:
        try: os.remove(os.path.join(D, '%d.json' % cid))
        except OSError: pass
print('tablehidetest ' + ('OK' if all_ok() else 'FAILED')); sys.exit(0 if all_ok() else 1)
