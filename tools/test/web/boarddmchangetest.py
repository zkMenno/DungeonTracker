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
import copy, io, json, os, sys, time, urllib.error, urllib.parse, urllib.request, uuid
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))
CAMP, DMU, IDS = 900200093, 900100093, (900000093, 900000094)
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name, owner):   # a saved D&D Beyond answer: character cid in Fog Hollow, on D&D Beyond account owner
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = owner
    d['campaign'] = dict(d['campaign'] or {}, id=CAMP, name='Fog Hollow', dmUserId=DMU, description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
def jpeg(w, h):
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()
def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(2000, 1000) + ('\r\n--%s--\r\n' % k).encode()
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
def mk(tok, owner, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)
    if s != 200: print('set-up: character not made', s, c)
    return c or {}
try:
    answer(IDS[0], 'Vell the Keeper', DMU); answer(IDS[1], 'Pip Reedwhistle', 900100094)
    (t1, d1), (t2, d2), (tp, pl) = user('bdmc-dm1'), user('bdmc-dm2'), user('bdmc-pl')
    for tok, me in [(t1, d1), (t2, d2)]:   # both DM accounts own a verified character on the campaign's DM account
        c = mk(tok, me, IDS[0]); req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True, 'ddb_user': DMU}, SU)
    pip = mk(tp, pl, IDS[1]); req('PATCH', '/api/collections/characters/records/' + pip['id'], {'verified': True, 'ddb_user': 900100094}, SU)
    s, tb = req('GET', '/api/collections/tables/records?filter=' + urllib.parse.quote("kind='campaign' && campaign='%d'" % CAMP), tok=SU)
    T = ((tb or {}).get('items') or [{}])[0].get('id', '')
    s, x = req('POST', '/api/dm/check', {'campaign': str(CAMP)}, t1)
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

    s, x = req('POST', '/api/dm/check', {'campaign': str(CAMP)}, t2)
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
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
