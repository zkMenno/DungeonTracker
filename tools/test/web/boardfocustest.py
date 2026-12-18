# Server test of "Bring the table here" (#696, from #679 decision 3; Menno 8 Dec: the DM and the co-DM bring it).
# POST /api/board/focus {table, map} sets boards.focus {map, at}; every open board fits that map once. Pins who may
# (the DM and a seated co-DM; a player, a central screen, a spectator, another table's DM, a co-DM who left: 404), what
# may be brought (one of this board's shown maps: another board's map and a hidden one are 400), and when focus goes
# back to {} (its map hidden, deleted, or swapped out by a scene load), so no hidden map's id ever sits in focus.
# Also: the bring raises v and a move made just after still lands; a board saved without focus opens with {}.
# Code: server/pb_hooks/board.pb.js (/api/board/focus, layout's hide, the board_maps delete hook), board_hooks.js
# (out), pb_migrations/1765210000_board_focus.js. The page side (live, the fit): tools/test/web/e2e-boardfocus.js.
# Uses two code tables and their own accounts (bfd, bfa, bfb, bfc, bfo).
# Run against a fresh local server: python3 tools/test/web/boardfocustest.py [server URL], or bash tools/verify.sh boardfocustest
import os, random, sys, json, time, urllib.parse, uuid
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, jpeg, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address: its uploads and code tries don't share 127.0.0.1's allowances
req = functools.partial(_http.req, xff=ADDR)

def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(1000, 600) + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (tc, ic), (to, io_) = [user('bf' + x) for x in ('d', 'a', 'b', 'c', 'o')]
ca, cb, cc = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(tc, ic, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Focus night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td); upmap(T, td); upmap(T, td)
maps = lambda: req('GET', '/api/collections/board_maps/records?sort=order&filter=' + urllib.parse.quote('board="%s"' % BID), tok=_su())[1]['items']
M1, M2, M3 = [x['id'] for x in maps()] + [''] * (3 - len(maps()))
# another table, its own DM and map: its map is never this board's
s, m2 = req('POST', '/api/tables', {'name': 'Other night', 'dm': True}, to); T2 = m2['table']['id']
s, r2 = req('POST', '/api/board/layout', {'table': T2, 'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}, to); upmap(T2, to)
OTHER = (req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % r2['board']['id']), tok=_su())[1]['items'] or [{}])[0].get('id', '')
lay({'place': [{'k': 'c', 'id': ca['id'], 'x': 2, 'y': 2}]})
check('set-up: a table with a DM, three seated players, three maps; another table with its own map', BID and M1 and M2 and M3 and OTHER, [BID, M1, M2, M3, OTHER])

focus = lambda body, tok=td: req('POST', '/api/board/focus', dict({'table': T}, **body), tok)
board = lambda: req('GET', '/api/collections/boards/records/' + BID, tok=_su())[1]

s, r = req('POST', '/api/board/open', {'table': T}, ta)
check('a board from before has focus {} (open)', s == 200 and r['board'].get('focus') == {}, r.get('board', {}).get('focus'))
# a board saved with no focus at all (as every board was before the migration) opens with {} too
req('PATCH', '/api/collections/boards/records/' + BID, {'focus': None}, _su())
s, r = req('POST', '/api/board/open', {'table': T}, ta); check('…and with the field empty', s == 200 and r['board'].get('focus') == {}, r.get('board', {}).get('focus'))

# ── The DM brings the table ──
v0 = board()['v']; t0 = int(time.time() * 1000)
s, r = focus({'map': M2})
f = (r.get('board') or {}).get('focus') or {}
check('the DM brings the table to map 2: focus {map, at: now}', s == 200 and f.get('map') == M2 and abs(f.get('at', 0) - t0) < 5000, [s, r if s != 200 else f])
check('…and v goes up', board()['v'] == v0 + 1, [v0, board()['v']])
s, r = req('POST', '/api/board/open', {'table': T}, ta); check('a seated player\'s board carries it', s == 200 and r['board']['focus'].get('map') == M2, r.get('board', {}).get('focus'))
s, r = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 3, 'y': 2}, ta)
check('a token move made with the board from before the bring still lands', s == 200 and any(t['id'] == ca['id'] and t['x'] == 3 for t in r['board']['tokens']), [s, r])
check('…and keeps the focus', board()['focus'].get('map') == M2, board()['focus'])

# ── Who may ──
check('a seated player can\'t bring the table (404)', focus({'map': M1}, ta)[0] == 404)
check('another table\'s DM can\'t (404)', focus({'map': M1}, to)[0] == 404)
check('a player passing another table\'s id can\'t (404)', req('POST', '/api/board/focus', {'table': T2, 'map': OTHER}, ta)[0] == 404)
check('nobody signed in can\'t (401 or 404)', req('POST', '/api/board/focus', {'table': T, 'map': M1})[0] in (401, 404))

def screen(kind):
    s, L = req('POST', '/api/board/link', dict({'table': T}, **({'kind': kind} if kind else {})), td)
    s, J = req('POST', '/api/board/join', {'code': L.get('code', '')})
    r = req('POST', '/api/board/link/status', {'table': T}, td)[1] or {}
    w = [x['id'] for l in r.get('links', []) for x in l.get('waiting', [])] + [x['id'] for x in r.get('waiting', [])]
    if w: req('POST', '/api/board/link/allow', {'table': T, 'screen': w[0], 'ok': True}, td)
    return (req('POST', '/api/board/join/wait', {'wait': J.get('wait', '')})[1] or {}).get('token')
SCR, SPC = screen(''), screen('spectator')
check('set-up: a central screen and a spectator board', SCR and SPC and req('POST', '/api/board/open', {'table': T}, SPC)[0] == 200)
# (refused before the route: server/board_maps.go tabletGate answers 403 for any route not on a board link's list)
s, r = focus({'map': M1}, SCR); check('a central screen can\'t bring the table (refused)', s in (403, 404), [s, r])
s, r = focus({'map': M1}, SPC); check('a spectator can\'t (refused)', s in (403, 404), [s, r])
s, r = req('POST', '/api/board/open', {'table': T}, SPC); check('…but its board carries the focus', s == 200 and r['board']['focus'].get('map') == M2, r.get('board', {}).get('focus'))

s, _ = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td)
s, r = focus({'map': M1}, tc); check('the co-DM brings the table to map 1 (Decision 1)', s == 200 and r['board']['focus'].get('map') == M1, [s, r])
check('…their answer has the DM\'s fogged list too', 'fogged' in r, list(r))
# a co-DM who left (the table still names them: the leave hook failed) is nobody here
mem = req('GET', '/api/collections/memberships/records?filter=' + urllib.parse.quote('character="%s"' % cc['id']), tok=_su())[1]['items'][0]
req('DELETE', '/api/collections/memberships/records/' + mem['id'], tok=_su()); req('PATCH', '/api/collections/tables/records/' + T, {'codm': ic}, _su())
check('a co-DM who has left can\'t bring the table (404)', focus({'map': M2}, tc)[0] == 404 and board()['focus'].get('map') == M1)

# ── What may be brought ──
check('a map of another table\'s board: 400', focus({'map': OTHER})[0] == 400)
check('no map, or not an id: 400', focus({})[0] == 400 and focus({'map': 5})[0] == 400 and focus({'map': 'nope'})[0] == 400)
lay({'maps': [{'id': M3, 'hidden': True}]})
s, r = focus({'map': M3}); check('a hidden map: 400 with its own text, focus unchanged', s == 400 and 'Show this map' in json.dumps(r) and board()['focus'].get('map') == M1, [s, r, board()['focus']])

# ── When focus clears ──
lay({'maps': [{'id': M3, 'hidden': False}]}); focus({'map': M3}); v1 = board()['v']
lay({'maps': [{'id': M3, 'hidden': True}]})
check('hiding the brought map clears focus to {} (v up, so every page hears it)', board()['focus'] == {} and board()['v'] > v1, [board()['focus'], v1, board()['v']])
lay({'maps': [{'id': M3, 'hidden': False}]})
check('showing it again leaves focus {}', board()['focus'] == {}, board()['focus'])
focus({'map': M1}); lay({'maps': [{'id': M3, 'hidden': True}]})
check('hiding another map keeps the focus', board()['focus'].get('map') == M1, board()['focus'])
focus({'map': M2}); v2 = board()['v']
s, _ = req('DELETE', '/api/board/map/' + M2, tok=td)
check('deleting the brought map works and clears focus to {} (v up)', s in (200, 204) and board()['focus'] == {} and board()['v'] > v2, [s, board()['focus']])
focus({'map': M1}); s, _ = req('DELETE', '/api/board/map/' + M3, tok=td)
check('deleting another map keeps the focus', s in (200, 204) and board()['focus'].get('map') == M1, [s, board()['focus']])

# a scene load swaps the board's maps: the brought map is gone, and a hidden map's id never sits in focus
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'save', 'name': 'Crypt'}, td); SC = (r.get('item') or {}).get('id', '')
focus({'map': M1})
s, r = req('POST', '/api/board/scene', {'table': T, 'op': 'load', 'id': SC}, td)
ids = [x['id'] for x in maps()]; f = board()['focus']
check('a scene load: the old map is gone and focus holds no map that isn\'t a shown one of this board', s == 200 and M1 not in ids and (f == {} or f.get('map') in [x['id'] for x in maps() if not x['hidden']]), [s, ids, f])

print('\nALL PASS' if all_ok() else '\nSOME FAILED'); sys.exit(0 if all_ok() else 1)
