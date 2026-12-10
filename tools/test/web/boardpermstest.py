# Server test of the board permissions and server memory fixes (#389; the 26 Nov Gemini review, batch 4, project doc
# claude/review-gemini-2026-11-26.md):
#   • a central screen honours the DM's lock on POST /api/board/layout (grid and map moves too), and while a map has fog
#     it moves neither grid nor maps: either would slide the fog off an enemy it hides (board.pb.js layout)
#   • a board tablet draws and pings live (POST /api/board/live): another phone at the table sees its line
#     (server/board_maps.go tabletOK)
#   • board_handouts' read rule asks the tablet's link host to still belong at the table, as the board's other
#     collections do (pb_migrations/1765030000_handouts_host.js)
#   • landing an attack's damage re-checks its enemy: one Hidden or under fog since the roll answers 404 and keeps its HP
#     (table.pb.js /api/roll/{id}/land)
#   • typed own dice (Menno, 26 Nov): what an attack may land is capped at what its dice could show at most
#     (9,999 damage after a 2d6 is refused, however many rolls are typed; table_utils.js atkFollow)
#   • Turn mode (Menno, 26 Nov): only the DM and the player whose turn it is Undo or Redo (403 for anyone else;
#     board_hooks.js history)
#   • a Hidden seat (#806 slice 3, D9 A): no seat, token, fog opening, picture, AC or HP on the board for a player,
#     the central screen or a spectator; the DM's open answer lists it apart, name only (board_hooks.js partyToBoard)
# The memory sweeps are tools/test/store-clean.js (plain node). Uses a code table and its own accounts (bpd, bpa, bpb, bpc).
# Run against a fresh local server: python3 tools/test/web/boardpermstest.py [server URL], or bash tools/verify.sh boardpermstest
import os, random, json, sys, time, urllib.error, urllib.parse, urllib.request, uuid
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, jpeg, b36, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For)
req = functools.partial(_http.req, xff=ADDR)

def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(1000, 600) + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)
CW, CH, C = 125, 75, 8   # a 1000 × 600 map: cells of 8 px (board_fog.js)
def enc(f):
    runs, on, k = [], 0, 0
    for cy in range(CH):
        for cx in range(CW):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(r) for r in runs)

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (tb, ib), (tc, ic) = [user('bp' + x) for x in ('d', 'a', 'b', 'c')]
ca, cb, cc = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(tc, ic, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Permissions night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
lay = lambda body, tok=td: req('POST', '/api/board/layout', dict({'table': T}, **body), tok)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); BID = r['board']['id']
upmap(T, td)
MID = (req('GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote('board="%s"' % BID), tok=td)[1]['items'] or [{}])[0].get('id', '')
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 5, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
fight = {'types': {'gob1': gob}, 'num': {}, 'lair': False, 'init': {},
         'copies': [{'id': 'bpgob', 't': 'gob1', 'name': 'Goblin 1', 'max': 400, 'hp': 400}, {'id': 'bplurk', 't': 'gob1', 'name': 'Lurker', 'max': 30, 'hp': 30},
                    {'id': 'bpsneak', 't': 'gob1', 'name': 'Sneak', 'max': 30, 'hp': 30}]}
s, FR = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)
lay({'place': [{'k': 'f', 'id': 'bpgob', 'x': 7, 'y': 1, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'bplurk', 'x': 1, 'y': 1, 'sz': 1, 'sp': 6},
               {'k': 'f', 'id': 'bpsneak', 'x': 6, 'y': 4, 'sz': 1, 'sp': 6},
               {'k': 'c', 'id': ca['id'], 'x': 5, 'y': 3}, {'k': 'c', 'id': cb['id'], 'x': 6, 'y': 3}]})
check('set-up: a code table, a DM, two seated players, a map, a fight of three enemies on the board', BID and MID and s == 200, [BID, MID, s])

# a central screen, allowed in by the DM (the code plus Allow, as boardrolestest)
s, L = req('POST', '/api/board/link', {'table': T}, td); s, J = req('POST', '/api/board/join', {'code': L['code']})
st = req('POST', '/api/board/link/status', {'table': T}, td)[1] or {}
wid = [w['id'] for l in st.get('links', []) for w in l.get('waiting', [])] + [w['id'] for w in st.get('waiting', [])]
req('POST', '/api/board/link/allow', {'table': T, 'screen': wid[0], 'ok': True}, td)
S = (req('POST', '/api/board/join/wait', {'wait': J['wait']})[1] or {}).get('token')
check('set-up: the DM\'s central screen is in', bool(S), J)

# ── Layout from a central screen: the lock, then fog ──────────────────────────────────────────────────────────
s, r = lay({'grid': {'sq': 90, 'ox': 0, 'oy': 0, 'show': True}}, S); check('unlocked: the screen changes the grid (as before)', s == 200, [s, r])
lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}})
lay({'locked': True})
s, r = lay({'grid': {'sq': 80, 'ox': 0, 'oy': 0, 'show': True}}, S); check('locked: the screen\'s grid change is refused', s in (400, 404), [s, r])
s, r = lay({'maps': [{'id': MID, 'x': 40, 'y': 0}]}, S); check('locked: …and its map move', s in (400, 404), [s, r])
g = (req('GET', '/api/collections/boards/records/' + BID, tok=td)[1] or {}).get('grid') or {}
check('locked: …and the board kept its grid', g.get('sq') == 100, g)
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); check('locked: the DM still changes the grid', s == 200, [s, r])
lay({'locked': False})
# fog over the map's left 300 px: the lurker (square 1, 100–200 px) stands under it
s, r = req('POST', '/api/board/fog', {'table': T, 'fog': {MID: enc(lambda cx, cy: cx * C < 300)}}, td)
check('set-up: the lurker is under fog', s == 200 and 'bplurk' in json.dumps(r.get('fogged')), r.get('fogged'))
seen = lambda tok=ta: [t['id'] for t in (req('GET', '/api/collections/boards/records/' + BID, tok=tok)[1] or {}).get('tokens', [])]
s, r = lay({'grid': {'sq': 300, 'ox': 0, 'oy': 0, 'show': True}}, S)
check('fog on: the screen\'s grid change is refused (it would slide the lurker out of the fog)', s in (400, 404), [s, r])
check('…and the players still don\'t see the lurker', 'bplurk' not in seen(), seen())
s, r = lay({'maps': [{'id': MID, 'x': 300, 'y': 0}]}, S); check('fog on: the screen\'s map move is refused', s in (400, 404), [s, r])
check('…the lurker stays hidden', 'bplurk' not in seen(), seen())
s, r = lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}}); check('fog on: the DM still sets the grid', s == 200, [s, r])

# ── A tablet draws live ───────────────────────────────────────────────────────────────────────────────────
s, r = req('POST', '/api/board/live', {'table': T, 'k': 'line', 'pts': [1, 1, 2, 2, 3, 2]}, S)
check('the screen draws a line (POST /api/board/live: 200, not the gate\'s 403)', s == 200, [s, r])
s, r = req('GET', '/api/board/live/' + T, tok=ta)
check('…and a player\'s phone gets it from the live list', s == 200 and 'line' in json.dumps(r), [s, r])
s, r = req('POST', '/api/board/live', {'table': T, 'k': 'ping', 'x': 2, 'y': 2}, S); check('…and pings', s == 200, [s, r])

# ── board_handouts: the host check the board's other collections have ───────────────────────────────────────
rules = lambda n: req('GET', '/api/collections/' + n, tok=_su())[1] or {}
HOST = '@request.auth.link.made_by = @request.auth.table.dm'
ho, bo = rules('board_handouts'), rules('boards')
check('the boards rule has the host check (the reference)', HOST in (bo.get('listRule') or ''), bo.get('listRule'))
check('board_handouts\' list and view rules ask the link host to still be the DM or seated, as boards does',
      HOST in (ho.get('listRule') or '') and HOST in (ho.get('viewRule') or ''), [ho.get('listRule'), ho.get('viewRule')])
req('POST', '/api/board/handout', {'table': T, 'op': 'note', 'title': 'Cellar', 'note': 'A trapdoor'}, td)
s, r = req('GET', '/api/collections/board_handouts/records', tok=S)
check('…the DM\'s screen still lists the handout', s == 200 and len(r.get('items', [])) == 1, [s, r])

# ── Landing damage on an enemy hidden since the roll ─────────────────────────────────────────────────────────
roll = lambda tok, c, **kw: req('POST', '/api/roll', dict({'table': T, 'character': c, 'dice': [{'n': 1, 's': 20}], 'mod': 0, 'kind': 'attack', 'to': 'table'}, **kw), tok)
copy = lambda cid: next((c for c in req('GET', '/api/foes/fight?table=' + T, tok=td)[1]['fight']['copies'] if c['id'] == cid), {})
s, a = roll(ta, ca['id'], target='bpsneak', own={'vals': [[20]]}); A = a.get('id')
s2, d = roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6}], of=A, own={'vals': [[3, 4]]})
check('set-up: Pip hits the Sneak and rolls 7 damage', a.get('hit') is True and s2 == 200 and d.get('total') == 7, [a, d])
f2 = json.loads(json.dumps(fight)); f2['copies'][2]['vis'] = 'h'
req('POST', '/api/foes/fight', {'table': T, 'fight': f2}, td)   # the DM hides it before the damage lands
s, r = req('POST', '/api/roll/%s/land' % A, {'table': T, 'character': ca['id'], 'dmg': 7}, ta)
check('the land on a since-Hidden enemy answers 404', s == 404, [s, r])
check('…and its HP is untouched (30)', copy('bpsneak').get('hp') == 30, copy('bpsneak'))
req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td)

# ── Typed own dice: an attack lands at most what its dice could show ─────────────────────────────────────────
s, a = roll(tb, cb['id'], target='bpgob', own={'vals': [[20]]}); A2 = a.get('id')
roll(tb, cb['id'], kind='damage', dice=[{'n': 2, 's': 6}], of=A2, own={'vals': [[6, 6]]})
# (a player shares at most 15 rolls a minute at a table, table_utils allowShare; an attack stays open 15 minutes, so
# about 225 rolls could stack on one before. These stay under the minute's 15)
fl = [roll(tb, cb['id'], kind='damage', dice=[], mod=50, of=A2) for _ in range(12)]   # flat bonuses, tapped again and again
check('set-up: 12 flat +50 bonuses rolled and shared on that attack', all(x[0] == 200 and x[1].get('shared') for x in fl), [x[0] for x in fl])
s, r = req('POST', '/api/roll/%s/land' % A2, {'table': T, 'character': cb['id'], 'dmg': 9999}, tb)
check('9,999 damage after a 2d6 is refused', s == 400, [s, r])
s, r = req('POST', '/api/roll/%s/land' % A2, {'table': T, 'character': cb['id'], 'dmg': 612}, tb)
check('…so are the 612 of a 12 plus 12 flat +50s (flat bonuses count +50 in all)', s == 400, [s, r])
s, r = req('POST', '/api/roll/%s/land' % A2, {'table': T, 'character': cb['id'], 'dmg': 62}, tb)
check('…62 (the 12 and +50) lands', s == 200 and r.get('dealt') == 62, [s, r])
check('…the goblin is down to 338 (400 − 62), not below', copy('bpgob').get('hp') == 338, copy('bpgob'))
s, a = roll(tc, cc['id'], target='bpgob', own={'vals': [[20]]}); A3 = a.get('id')
dr = [roll(tc, cc['id'], kind='damage', dice=[{'n': 4, 's': 12}], of=A3, own={'vals': [[12, 12, 12, 12]]}) for _ in range(13)]
check('set-up: 13 typed 4d12 damage rolls (all 12s) shared on one attack', all(x[0] == 200 and x[1].get('shared') for x in dr), [x[0] for x in dr])
s, r = req('POST', '/api/roll/%s/land' % A3, {'table': T, 'character': cc['id'], 'dmg': 624}, tc)
check('…don\'t add up to 624 (the first 6 damage rolls count)', s == 400, [s, r])
s, r = req('POST', '/api/roll/%s/land' % A3, {'table': T, 'character': cc['id'], 'dmg': 288}, tc)
check('…6 of them (288) land', s == 200 and r.get('dealt') == 288, [s, r])
check('…the goblin is at 50', copy('bpgob').get('hp') == 50, copy('bpgob'))
s, a = roll(ta, ca['id'], target='bpgob', own={'vals': [[20]]}); A4 = a.get('id')
roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6}], mod=3, of=A4, own={'vals': [[5, 6]]})
roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6}], of=A4, own={'vals': [[4, 4]]})   # a smite rider
roll(ta, ca['id'], kind='damage', dice=[], mod=2, of=A4)                                   # a flat bonus tapped after
s, r = req('POST', '/api/roll/%s/land' % A4, {'table': T, 'character': ca['id'], 'dmg': 24}, ta)
check('a real attack still lands in full: 2d6+3, a 2d6 rider and a +2 (24)', s == 200 and r.get('dealt') == 24, [s, r])

# ── Turn mode: Undo and Redo for the DM and the player whose turn it is ─────────────────────────────────────
hist = lambda tok, d: req('POST', '/api/board/' + d, {'table': T}, tok)
now = int(time.time() * 1000)
req('POST', '/api/tables/turns', {'table': T, 'turns': {'since': now, 'round': 1, 'cur': 0, 'list': [{'n': 'Pip', 't': 18, 'c': ca['id']}, {'n': 'Corwin', 't': 10, 'c': cb['id']}]}}, td)
s, r = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 5, 'y': 5}, tb)
check('Turn mode: Corwin\'s player moves Pip for Pip\'s player (still allowed, decision 3)', s == 200, [s, r])
s, r = hist(tb, 'undo'); check('…but Corwin\'s player can\'t Undo it (403)', s == 403, [s, r])
s, r = hist(S, 'undo'); check('…nor the central screen (403)', s == 403, [s, r])
s, r = hist(ta, 'undo'); check('Pip\'s player, whose turn it is, Undoes it', s == 200, [s, r])
s, r = hist(tb, 'redo'); check('…Corwin\'s player can\'t Redo it (403)', s == 403, [s, r])
s, r = hist(td, 'redo'); check('…the DM can', s == 200, [s, r])
req('POST', '/api/tables/turns', {'table': T, 'turns': None}, td)
s, r = hist(tb, 'undo'); check('the fight over (free mode): anyone at the table Undoes again', s == 200, [s, r])

# ── A Hidden seat (#806 slice 3, decision D9 A): no seat, token, fog opening, picture, AC or HP for anyone at the board;
# the DM's own answer lists it (name only, D11: a code table's DM doesn't read the sheet) ───────────────────────────
def screen(kind):
    s, L = req('POST', '/api/board/link', dict({'table': T}, **({'kind': kind} if kind else {})), td)
    s, J = req('POST', '/api/board/join', {'code': L.get('code', '')})
    r = req('POST', '/api/board/link/status', {'table': T}, td)[1] or {}
    w = [x['id'] for l in r.get('links', []) for x in l.get('waiting', [])] + [x['id'] for x in r.get('waiting', [])]
    if w: req('POST', '/api/board/link/allow', {'table': T, 'screen': w[0], 'ok': True}, td)
    return (req('POST', '/api/board/join/wait', {'wait': J.get('wait', '')})[1] or {}).get('token')
SPC = screen('spectator')
P = ca['id']
req('PATCH', '/api/collections/characters/records/' + P, {'visibility': 'party'}, ta)
k = uuid.uuid4().hex; PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()
up = req('POST', '/api/portrait/' + P, tok=ta, raw=('--%s\r\nContent-Disposition: form-data; name="file"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + PHOTO + ('\r\n--%s--\r\n' % k).encode(), ctype='multipart/form-data; boundary=' + k)[0]
ftok = lambda tok: req('POST', '/api/files/token', tok=tok)[1]['token']
def getpic(tok):
    try:
        with urllib.request.urlopen(_http.B + '/api/board/pic/%s/%s?token=%s' % (T, P, tok)) as f: return f.status
    except urllib.error.HTTPError as e: return e.code
opened = lambda tok: req('POST', '/api/board/open', {'table': T}, tok)[1] or {}
lay({'place': [{'k': 'c', 'id': P, 'x': 2, 'y': 2}]})
req('POST', '/api/board/fog', {'table': T, 'fog': {MID: '*'}, 'reveal': {MID: {'m': 9, 'dv': True}}}, td)
o = opened(tb)
check('set-up: Pip is shared Campaign only, with a portrait, a token and a seat everyone at the board sees',
      up == 200 and getpic(ftok(tb)) == 200 and any(x['id'] == P for x in o['board']['tokens']) and any(x['id'] == P for x in o['board']['party']), [up, o.get('board', {}).get('party')])
check('(set-up) Pip\'s player hides Pip', req('PATCH', '/api/collections/characters/records/' + P, {'visibility': 'hidden'}, ta)[0] == 200)
for who, tok in (('a player', tb), ('the central screen', S), ('a spectator', SPC)):
    o = opened(tok)
    check('Hidden: %s\'s board open holds no trace of Pip (no seat, token, HP or AC)' % who, o.get('board') and P not in json.dumps(o), [x for x in o.get('board', {}).get('party', []) if x.get('id') == P])
rec = req('GET', '/api/collections/boards/records/' + BID, tok=tb)[1] or {}
check('Hidden: …nor the board record a player\'s page hears live', rec.get('id') == BID and P not in json.dumps(rec), [t for t in rec.get('tokens', []) if t.get('id') == P])
check('Hidden: Pip\'s portrait is 404 for the other player, the screen and the DM; its owner still gets it',
      [getpic(ftok(tb)), getpic(ftok(S)), getpic(ftok(td)), getpic(ftok(ta))] == [404, 404, 404, 200], [getpic(ftok(tb)), getpic(ftok(S)), getpic(ftok(td)), getpic(ftok(ta))])
o = opened(td)
check('Hidden: the DM\'s board open lists Pip apart, by name only, off the board, with no AC', [x.get('id') for x in o.get('hidden', [])] == [P]
      and set(o['hidden'][0]) == {'id', 'n'} and P not in json.dumps(o.get('board')) and P not in (o.get('acs') or {}), o.get('hidden'))
fog0 = (opened(td).get('board') or {}).get('fog')
s, r = lay({'place': [{'k': 'c', 'id': P, 'x': 2, 'y': 2}]})
check('Hidden: the DM can\'t put Pip back on the board (400), so no fog lifts around it', s == 400 and (opened(td).get('board') or {}).get('fog') == fog0, [s, r])
s, r = lay({'place': [{'k': 'c', 'id': P, 'x': 2, 'y': 2}]}, S)
check('Hidden: …nor the central screen', s in (400, 404) and P not in json.dumps(opened(td).get('board')), [s, r])
req('PATCH', '/api/collections/characters/records/' + P, {'visibility': 'party'}, ta)
check('shared again: Pip\'s seat is back for the other player (the DM places the token again)', any(x['id'] == P for x in opened(tb)['board']['party']) and not opened(td).get('hidden'))

print('ALL PASS' if all_ok() else 'SOME FAILED')
sys.exit(0 if all_ok() else 1)
