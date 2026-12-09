# Server test of cards on the map (#697 slice 1: pb_migrations/1765220000_board_cards.js, server/pb_hooks/board_cards.pb.js
# and board_cards.js, server/live_pings.go, server/realtime_guard.go, server/board_maps.go tabletOK and spectatorOK,
# table_utils.js forgetDm; the project doc claude/canvas-cards-spec.md).
# Why: a card copies part of the DM's own NPC (owner-only, notes and all) onto a board that players, the central screen
# and a stream read, and a hidden card is the DM's prep. So this pins what leaves the NPC and who sees what, when:
#   1 the NPC's notes hold SECRET-697, its role and stat block markers too: a seated player, the central screen and the
#     spectator list and view only shown cards, and none of the markers is in anything they read
#   2 hidden cards are absent from their lists and 404 by id; a card made without the route (the superuser) stays hidden
#   3 the NPC picture route: 404 for a hidden card, another table, a reader not at the table; 200 once shown
#   4 who writes: the DM; the co-DM like the DM (decision D3) but never an NPC card; a player 404 on every op, a screen and
#     a spectator refused; another DM's NPC and a handout of another table 404; the 41st card and a note over 2,000
#     characters 400
#   5 live: a player and the tablet subscribe to dt/cards/<board> (no 403); a Show pings the player and the list then has
#     the card; a Hide pings the player who could see it and the card leaves their list
#   6 the copy: the co-DM's Show re-copies the DM's NPC; after /api/dm/leave the next DM's Show keeps the old copy and the
#     card has no picture (decision D5: cards stay)
#   7 clean-up: a removed handout, a deleted NPC and a deleted DM account take their cards along
# Fails on a server without #697 (no collection, no route). Accounts made by the test superuser (REVIEW.md R11).
# Run: python3 tools/test/web/boardcardstest.py [server URL], or bash tools/verify.sh boardcardstest.
import functools, io, json, os, random, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import B, _su, user, check, all_ok, form   # the shared test helpers (#534)
import _http
from PIL import Image
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address for the per-address limits
req = functools.partial(_http.req, xff=ADDR)
SU = _su()
R = uuid.uuid4().hex[:6]
MARKS = ('SECRET-697', 'rolesecret697', 'foesecret697')   # in the NPC's notes, role and stat block
q = urllib.parse.quote

class Live:   # a minimal PocketBase realtime client (server-sent events), as boardrolestest.py's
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
    def got(self, pred, secs=2):
        t = time.time()
        while time.time() - t < secs:
            if any(pred(e) for e in self.events): return True
            time.sleep(0.05)
        return False

def png():
    im = Image.new('RGBA', (64, 64), (200, 30, 30, 255)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
def raw(path):
    try:
        with urllib.request.urlopen(urllib.request.Request(B + path, headers={'X-Forwarded-For': ADDR})) as f: return f.status, f.read()
    except urllib.error.HTTPError as e: return e.code, b''
ftok = lambda tok: (req('POST', '/api/files/token', tok=tok)[1] or {}).get('token', '')
op = lambda tok, t, **kw: req('POST', '/api/board/cards', dict({'table': t}, **kw), tok)
cid = lambda r: ((r or {}).get('card') or {}).get('id', 'x')
cards = lambda tok, b: req('GET', '/api/collections/board_cards/records?perPage=100&filter=' + q("board='%s'" % b), tok=tok)
ids = lambda r: [c['id'] for c in (r[1] or {}).get('items', [])] if r[0] == 200 else []
cpic = lambda tok, t, c: raw('/api/board/card/%s/%s?token=%s' % (t, c, ftok(tok)))[0]
NPCF = {'notes': MARKS[0] + ' knows where the map is', 'role': MARKS[1], 'foe': 'book:2014:' + MARKS[2], 'art': 'tok:npcs/innkeeper'}
def npc(tok, **kw):
    return (req('POST', '/api/npcs', dict(NPCF, **kw), tok)[1] or {}).get('npc', {})
def upic(n, tok):
    body, ct = form({}, [('file', png(), 'image/png')])
    return req('POST', '/api/board/map/npcpic/%s?updated=%s' % (n['id'], q(n['updated'])), tok=tok, raw=body, ctype=ct)[0]
seen = []   # everything a player, the screen and the spectator read: no marker may be in it
def look(r): seen.append(json.dumps(r)); return r

req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=SU)[1]['rateLimits']}, SU)   # earlier tests' counters
for c in req('GET', '/api/collections/characters/records?perPage=50&filter=' + q('ddb_id>=900000001 && ddb_id<=900000003 && verified=true'), tok=SU)[1].get('items', []):
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': False}, SU)

# ── Set-up: a DM's table with a seated player, a co-DM, a tablet and a spectator; a second DM's table; an outsider ──
(td, idd), (tp, ip), (tc, ic), (t2, i2), (to, io_), (tn, inn), (tk, ik) = [user('bk' + x + R) for x in 'dpceonk']
mkc = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
cp, cc, ck = mkc(tp, ip, 900000001), mkc(tc, ic, 900000002), mkc(tk, ik, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Cards test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(tp, cp), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td)
s, L = req('POST', '/api/board/link', {'table': T}, td); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
s, L = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
BID = req('POST', '/api/board/open', {'table': T}, td)[1].get('board', {}).get('id', 'x')
T2 = req('POST', '/api/tables', {'name': 'Theirs', 'dm': True}, t2)[1]['table']['id']
B2 = req('POST', '/api/board/open', {'table': T2}, t2)[1].get('board', {}).get('id', 'x')
NP = npc(td, name='Mara the innkeeper', shown='A stout dwarf behind the bar'); spic = upic(NP, td)
NO = npc(t2, name='Their NPC', shown='Not yours')
NC = npc(tc, name='Co-DM NPC', shown='Mine')
s, h = req('POST', '/api/board/handout', {'table': T, 'op': 'note', 'title': 'H' * 70, 'note': 'A letter'}, td); HID = (h.get('item') or {}).get('id', 'x')
s, h = req('POST', '/api/board/handout', {'table': T2, 'op': 'note', 'title': 'Theirs', 'note': 'Not yours'}, t2); H2 = (h.get('item') or {}).get('id', 'x')
check('(set-up: a table with a player, a co-DM, a screen and a spectator; NPCs, one with a picture; two handouts)',
      all([T, GT, SP, BID != 'x', B2 != 'x', NP.get('id'), NO.get('id'), NC.get('id'), spic == 200, HID != 'x', H2 != 'x']), [T, BID, NP.get('id'), spic, HID, H2])

# ── 4 Who writes ───────────────────────────────────────────────────────────────────────────────────────────
s, r = op(td, T, op='add', kind='note', text='Trap under the rug', x=100, y=200, w=300); NOTE = cid(r)
check('4 the DM adds a note card: hidden', s == 200 and r['card'].get('shown') is False and r['card'].get('text') == 'Trap under the rug', [s, r])
s, r = op(td, T, op='add', kind='npc', ref=NP['id'], x=400, y=200, w=240); CARD = cid(r)
check('6 an NPC card copies the name, the shown line and the art key', s == 200 and r['card'].get('title') == 'Mara the innkeeper'
      and r['card'].get('text') == 'A stout dwarf behind the bar' and r['card'].get('art') == 'tok:npcs/innkeeper' and r['card'].get('kind') == 'npc', [s, r])
check('1 …and holds none of the markers', not any(k in json.dumps(r) for k in MARKS), r)
s, r = op(td, T, op='add', kind='handout', ref=HID, x=0, y=0, w=200); HCARD = cid(r)
check('4 a handout card of this table: its title cut to 60', s == 200 and r['card'].get('title') == 'H' * 60, [s, r])
s, r = op(tc, T, op='add', kind='note', text='Co-DM note', x=1, y=1, w=100)
check('4 the co-DM adds a note card (D3)', s == 200, [s, r])
for what, tok, body in [('the co-DM, the DM\'s NPC', tc, {'ref': NP['id']}), ('the co-DM, their own NPC', tc, {'ref': NC['id']}),
                        ('the DM, another DM\'s NPC', td, {'ref': NO['id']})]:
    s, r = op(tok, T, op='add', kind='npc', x=0, y=0, w=100, **body); check('4 %s: 404' % what, s == 404, [s, r])
s, r = op(td, T, op='add', kind='handout', ref=H2, x=0, y=0, w=100); check('4 a handout of another table: 404', s == 404, [s, r])
s, r = op(td, T2, op='add', kind='npc', ref=NP['id'], x=0, y=0, w=100); check('4 a table not yours: 404', s == 404, [s, r])
s, r = op(td, T, op='add', kind='note', text='x' * 2001, x=0, y=0, w=100); check('4 a note over 2,000 characters: 400', s == 400, [s, r])
s, r = op(td, T, op='add', kind='note', text='<img src=x onerror=alert(1)>', x=0, y=0, w=100); check('4 a note with a tag: 400', s == 400, [s, r])
for w in (59, 2001, 100.5):
    s, r = op(td, T, op='size', id=NOTE, w=w); check('4 width %s: 400' % w, s == 400, [s, r])
s, r = op(td, T, op='size', id=NOTE, w=320); check('4 the DM sizes a card', s == 200 and r['card'].get('w') == 320, [s, r])
s, r = op(tc, T, op='move', id=NOTE, x=150.5, y=-20); check('4 the co-DM moves a card', s == 200 and r['card'].get('x') == 150.5, [s, r])
for o, extra in [('add', {'kind': 'note', 'text': 'Mine', 'x': 0, 'y': 0, 'w': 100}), ('move', {'id': NOTE, 'x': 1, 'y': 1}), ('size', {'id': NOTE, 'w': 100}),
                 ('show', {'id': NOTE}), ('hide', {'id': NOTE}), ('remove', {'id': NOTE})]:
    s, r = op(tp, T, op=o, **extra); check('4 a seated player: %s is 404' % o, s == 404, [s, r])
    s1, _ = op(GT, T, op=o, **extra); s2, _ = op(SP, T, op=o, **extra)
    check('4 the screen and the spectator: %s refused' % o, s1 in (403, 404) and s2 in (403, 404), [s1, s2])
s, r = op(to, T, op='add', kind='note', text='x', x=0, y=0, w=100); check('4 an outsider: 404', s == 404, [s, r])
s, r = op(t2, T, op='hide', id=NOTE); check('4 another table\'s DM: 404', s == 404, [s, r])
s, r = op(td, T, op='show', id='abcdefghij12345'); check('4 a card that isn\'t there: 404', s == 404, [s, r])
s, r = req('POST', '/api/collections/board_cards/records', {'board': BID, 'kind': 'note', 'text': 'x', 'shown': True, 'w': 100}, td)
check('4 nobody writes through the records API (the DM either)', s in (400, 403), [s, r])
s, r = req('PATCH', '/api/collections/board_cards/records/' + NOTE, {'shown': True}, td); check('…nor changes one there', s in (403, 404), [s, r])

# ── 2 Hidden cards ─────────────────────────────────────────────────────────────────────────────────────────
s, r = req('POST', '/api/collections/board_cards/records', {'board': BID, 'kind': 'note', 'text': 'Made aside', 'w': 100}, SU); ASIDE = r.get('id', 'x')
check('2 (a card made without the route: unshown by default)', s == 200 and r.get('shown') is False, [s, r])
for who, tok in [('a seated player', tp), ('the screen', GT), ('the spectator', SP), ('a second DM', t2), ('an outsider', to)]:
    got = ids(look(cards(tok, BID)))
    check('2 %s lists no hidden card' % who, got == [], got)
    s, r = look(req('GET', '/api/collections/board_cards/records/' + CARD, tok=tok)); check('2 %s: a hidden card by id 404' % who, s == 404, s)
    s, r = look(req('GET', '/api/collections/board_cards/records/' + ASIDE, tok=tok)); check('2 %s: the card made aside 404' % who, s == 404, s)
check('2 the DM lists all five', len(ids(cards(td, BID))) == 5, ids(cards(td, BID)))
check('2 the co-DM lists the hidden ones too (D3)', CARD in ids(cards(tc, BID)) and ASIDE in ids(cards(tc, BID)), ids(cards(tc, BID)))
for who, tok in [('a seated player', tp), ('the screen', GT), ('the spectator', SP)]:
    check('3 %s: a hidden card\'s picture 404' % who, cpic(tok, T, CARD) == 404)
check('3 the DM sees a hidden card\'s picture (200)', cpic(td, T, CARD) == 200)
check('3 the co-DM too', cpic(tc, T, CARD) == 200)

# ── 5 Live: subscribe, Show ────────────────────────────────────────────────────────────────────────────────
TOPIC = 'dt/cards/' + BID
lp, lg, ls, lo = Live(tp, [TOPIC]), Live(GT, [TOPIC]), Live(SP, [TOPIC]), Live(to, [TOPIC])
check('5 a player, the screen and the spectator subscribe to dt/cards/<board> (no 403)', lp.sub == 204 and lg.sub == 204 and ls.sub == 204, [lp.sub, lg.sub, ls.sub])
ping = lambda e: e.get('ping') == TOPIC
s, r = op(td, T, op='show', id=CARD); check('5 the DM shows the NPC card', s == 200 and r['card'].get('shown') is True, [s, r])
check('5 …the player gets the ping', lp.got(ping))
check('5 …the screen too', lg.got(ping))
check('5 …an outsider on the topic never does', not lo.got(ping, 0.5))
for who, tok in [('a seated player', tp), ('the screen', GT), ('the spectator', SP)]:
    got = look(cards(tok, BID))
    check('1 %s lists only the shown card' % who, ids(got) == [CARD], ids(got))
    item = ((got[1] or {}).get('items') or [{}])[0]
    check('1 %s: no notes, role or foe field' % who, not ({'notes', 'role', 'foe', 'pic'} & set(item)), sorted(item))
    s, r = look(req('GET', '/api/collections/board_cards/records/' + CARD, tok=tok)); check('1 %s views it by id' % who, s == 200, s)
    check('3 %s fetches its picture (200)' % who, cpic(tok, T, CARD) == 200)
check('3 another table in the path: 404', cpic(td, T2, CARD) == 404 and cpic(t2, T2, CARD) == 404)
check('3 a reader not at the table: 404', cpic(to, T, CARD) == 404)
check('3 a note card has no picture: 404', cpic(td, T, NOTE) == 404)
check('3 no file token: 404', raw('/api/board/card/%s/%s' % (T, CARD))[0] == 404)

# ── 5 Hide ─────────────────────────────────────────────────────────────────────────────────────────────────
lp.events.clear(); lo.events.clear()
s, r = op(tc, T, op='hide', id=CARD); check('5 the co-DM hides it', s == 200 and r['card'].get('shown') is False, [s, r])
check('5 …the player who could see it gets the ping', lp.got(ping))
check('5 …and it leaves their list', ids(look(cards(tp, BID))) == [], ids(cards(tp, BID)))
check('5 …the outsider still never gets one', not lo.got(ping, 0.5))
check('3 hidden again: the player\'s picture 404', cpic(tp, T, CARD) == 404)

# ── 6 The copy ─────────────────────────────────────────────────────────────────────────────────────────────
cur = req('GET', '/api/collections/npcs/records/' + NP['id'], tok=SU)[1]
s, r = req('POST', '/api/npcs', dict(NPCF, id=NP['id'], updated=cur.get('updated'), name='Mara Ironfoot', shown='Wipes a mug'), td)
s, r = op(tc, T, op='show', id=CARD)
check('6 the co-DM\'s Show re-copies the DM\'s NPC (no 404)', s == 200 and r['card'].get('title') == 'Mara Ironfoot' and r['card'].get('text') == 'Wipes a mug', [s, r])
check('1 …still none of the markers', not any(k in json.dumps(r) for k in MARKS), r)
# D5 on a table the DM didn't make (a maker can't step down): Kit makes it, the test superuser stands in for the DM checks
s, m = req('POST', '/api/tables', {'name': 'Leave test', 'character': ck['id']}, tk); T3 = (m.get('table') or {}).get('id', 'x')
req('PATCH', '/api/collections/tables/records/' + T3, {'dm': idd}, SU)
B3 = req('POST', '/api/board/open', {'table': T3}, td)[1].get('board', {}).get('id', 'x')
s, r = op(td, T3, op='add', kind='npc', ref=NP['id'], x=0, y=0, w=200); C3 = cid(r); op(td, T3, op='show', id=C3)
s, r = req('POST', '/api/dm/leave', {'table': T3}, td); check('6 (the DM steps down from the third table)', s == 200, [s, r])
check('6 the card stays (D5)', C3 in ids(cards(SU, B3)), ids(cards(SU, B3)))
req('PATCH', '/api/collections/tables/records/' + T3, {'dm': inn}, SU)
cur = req('GET', '/api/collections/npcs/records/' + NP['id'], tok=SU)[1]
req('POST', '/api/npcs', dict(NPCF, id=NP['id'], updated=cur.get('updated'), name='Renamed later', shown='Changed later'), td)
s, r = op(tn, T3, op='show', id=C3)
check('6 the next DM\'s Show keeps the old copy', s == 200 and r['card'].get('title') == 'Mara Ironfoot' and r['card'].get('text') == 'Wipes a mug', [s, r])
check('6 …and the card has no picture (404)', cpic(tn, T3, C3) == 404 and cpic(tk, T3, C3) == 404)
s, r = op(tn, T3, op='add', kind='npc', ref=NP['id'], x=0, y=0, w=200); check('6 the next DM can\'t add the old DM\'s NPC (404)', s == 404, [s, r])

# ── 4 The cap ──────────────────────────────────────────────────────────────────────────────────────────────
n = len(ids(cards(SU, BID)))
for i in range(40 - n): op(td, T, op='add', kind='note', text='Filler %d' % i, x=i, y=i, w=100)
check('4 (40 cards on the board)', len(ids(cards(SU, BID))) == 40, len(ids(cards(SU, BID))))
s, r = op(td, T, op='add', kind='note', text='One too many', x=0, y=0, w=100); check('4 the 41st card: 400', s == 400 and '40' in json.dumps(r), [s, r])

# ── 7 Clean-up ─────────────────────────────────────────────────────────────────────────────────────────────
req('POST', '/api/board/handout', {'table': T, 'op': 'remove', 'id': HID}, td)
check('7 a removed handout takes its card along', HCARD not in ids(cards(SU, BID)), HCARD)
NX = npc(td, name='Gone soon', shown='Bye'); s, r = op(td, T, op='remove', id=NOTE)
s, r = op(td, T, op='add', kind='npc', ref=NX['id'], x=0, y=0, w=100); CX = cid(r)
req('DELETE', '/api/npcs/' + NX['id'], tok=td)
check('7 a deleted NPC takes its card along', s == 200 and CX not in ids(cards(SU, BID)), [s, CX])
s, r = op(td, T, op='remove', id=CARD); check('4 the DM removes a card', s == 200 and CARD not in ids(cards(SU, BID)), [s, r])

check('1 the markers are nowhere in what the player, the screen and the spectator read', not any(k in x for x in seen for k in MARKS), [k for x in seen for k in MARKS if k in x])

req('DELETE', '/api/collections/users/records/' + idd, tok=SU)
check('7 the DM\'s account deleted: their board\'s cards go, and the card of their NPC on the other table', ids(cards(SU, BID)) == [] and ids(cards(SU, B3)) == [], [ids(cards(SU, BID)), ids(cards(SU, B3))])

for i in (ip, ic, i2, io_, inn, ik): req('DELETE', '/api/collections/users/records/' + i, tok=SU)
sys.exit(0 if all_ok() else 1)
