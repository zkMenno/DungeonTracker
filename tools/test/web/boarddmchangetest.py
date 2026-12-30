# Server test: a campaign table changes DM while a sticker lies under the board's fog (#352 item 3, reviewer's finding;
# server/pb_hooks/table_utils.js dropFoes, table.pb.js POST /api/dm/check). Stickers under fog are kept for the DM in
# the fight record (foe_fights.fogged.s), and a new DM's handover deletes the last DM's fight. Each check fails without
# the fix:
#   • after the handover the sticker is still on the board for the new DM (their fight record has it), still on no
#     player's board, and comes back for the players when the new DM clears the fog
#   • the old DM can't read it any more; a table left without a DM shows it to nobody
# Stands in for D&D Beyond with saved answers it writes into DDB_FIXTURES (invented characters 900000093-94 in the
# invented campaign Fog Hollow 900200093, DM account 900100093), removed at the end.
# Run: python3 tools/test/web/boarddmchangetest.py [server URL] (a server started with DDB_FIXTURES), or via tools/verify.sh.
import copy, json, os, sys, urllib.error, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, jpeg, b36, all_ok, _su   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
SU = _su()
CAMP, DMU, IDS = 900200093, 900100093, (900000093, 900000094)
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name, owner, desc=''):   # a saved D&D Beyond answer: character cid in Fog Hollow, on D&D Beyond account owner
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = owner
    d['campaign'] = dict(d['campaign'] or {}, id=CAMP, name='Fog Hollow', dmUserId=DMU, description=desc, characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
def become(tok):   # the DM by code: asks for one, it goes into the campaign's description, checks
    code = (req('POST', '/api/dm/claim', {'campaign': str(CAMP)}, tok)[1] or {}).get('code', '')
    answer(IDS[0], 'Vell the Keeper', DMU, code); answer(IDS[1], 'Pip Reedwhistle', 900100094, code)
    return req('POST', '/api/dm/check', {'campaign': str(CAMP)}, tok)
def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(2000, 1000) + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
def enc(f):   # a 2000 × 1000 map: 125 × 63 cells of 16 px
    runs, on, k = [], 0, 0
    for cy in range(63):
        for cx in range(125):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(x) for x in runs)
LEFT = enc(lambda cx, cy: cx * 16 < 1000)   # at 100 px a square: squares 0–9 fogged
def mk(tok, owner, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)
    if s != 200: print('set-up: character not made', s, c)
    return c or {}
try:
    answer(IDS[0], 'Vell the Keeper', DMU); answer(IDS[1], 'Pip Reedwhistle', 900100094)
    (t1, d1), (t2, d2), (tp, pl) = user('bdmc-dm1'), user('bdmc-dm2'), user('bdmc-pl')
    pip = mk(tp, pl, IDS[1]); req('PATCH', '/api/collections/characters/records/' + pip['id'], {'verified': True, 'ddb_user': 900100094}, SU)
    s, tb = req('GET', '/api/collections/tables/records?filter=' + urllib.parse.quote("kind='campaign' && campaign='%d'" % CAMP), tok=SU)
    T = ((tb or {}).get('items') or [{}])[0].get('id', '')
    s, x = become(t1)
    check('set-up: Fog Hollow\'s table, its first DM, Pip seated', T and s == 200 and x.get('dm'), [T, s, x])
    s, r = req('POST', '/api/board/layout', {'table': T, 'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, t1); BID = r['board']['id']
    upmap(T, t1)
    M = req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=t1)[1]['items'][0]['id']
    req('POST', '/api/board/sticker', {'table': T, 'op': 'put', 'st': {'s': 'b:chest', 'x': 3, 'y': 4, 'w': 1}}, t1)
    s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {M: LEFT}}, t1)
    board = lambda tok=tp: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1] or {}
    names = lambda b: [k['s'] for k in (b.get('stickers') or [])]
    hidden = lambda tok: [k['s'] for k in ((req('GET', '/api/foes/fight?table=' + T, tok=tok)[1] or {}).get('fogged') or {}).get('s', [])]
    # #398 (review): a hidden map's fog waits in the DM's fight record, and must survive the handover too
    upmap(T, t1); M2 = [m['id'] for m in req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=t1)[1]['items'] if m['id'] != M][0]
    req('POST', '/api/board/layout', {'table': T, 'maps': [{'id': M2, 'x': 3000, 'hidden': True}]}, t1)
    req('POST', '/api/board/fog', {'table': T, 'fog': {M2: '*'}}, t1)
    mf = lambda tok: ((req('GET', '/api/foes/fight?table=' + T, tok=tok)[1] or {}).get('fogged') or {}).get('mf', {})
    check('set-up (#398): the first DM fogs a hidden map; its fog is the DM\'s, not on the board', M2 in mf(t1) and M2 not in (board().get('fog') or {}), [mf(t1), board().get('fog')])
    check('set-up: a chest under the first DM\'s fog, on no player\'s board', s == 200 and names(board()) == [] and hidden(t1) == ['b:chest'], [names(board()), hidden(t1)])

    s, x = become(t2)
    check('a second account takes the DM seat', s == 200 and x.get('dm') and req('GET', '/api/collections/tables/records/' + T, tok=SU)[1].get('dm') == d2, [s, x])
    check('…the chest is still on the board for the new DM (under the fog)', hidden(t2) == ['b:chest'], hidden(t2))
    check('…and still on no player\'s board', names(board()) == [], names(board()))
    check('#398: the hidden map\'s fog moved to the new DM, still off the players\' board', M2 in mf(t2) and M2 not in (board().get('fog') or {}), [mf(t2), board().get('fog')])
    s, r = req('GET', '/api/foes/fight?table=' + T, tok=t1); check('…the old DM reads nothing of it any more', s in (403, 404) or not ((r or {}).get('fogged') or {}).get('s'), [s, r])
    s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {M: ''}}, t2)
    check('the new DM clears the fog: the chest is on Pip\'s board again', s == 200 and names(board()) == ['b:chest'], [s, names(board())])
    req('POST', '/api/board/fog', {'table': T, 'fog': {M: LEFT}}, t2)
    s, x = req('POST', '/api/dm/leave', {'table': T}, t2)
    check('the new DM steps down: the table has no DM, and the hidden chest shows to nobody', s == 200 and names(board()) == [], [s, names(board())])
    check('#398: …and the hidden map keeps its fog (back on the board: no DM record to keep it in)', M2 in (req('GET', '/api/collections/boards/records/' + BID, tok=SU)[1].get('fog') or {}), req('GET', '/api/collections/boards/records/' + BID, tok=SU)[1].get('fog'))
finally:
    for cid in IDS:
        f = os.path.join(D, '%d.json' % cid)
        if os.path.exists(f): os.remove(f)
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
