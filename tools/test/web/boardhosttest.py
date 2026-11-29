# Server test: any seated player hosts the board link (#266, Menno 19 Nov; board_hooks.js makeLink, endLink, linkStatus,
# linksOnLeave, guestLive; the routes in board.pb.js). Why: sessions are in person, online or hybrid, and the DM isn't
# always the one with the tablet, so a seated player may now show the board on a tablet. A link lets a device with no
# account see the table, so this pins who may open one, who may end it, and that it never outlives its host's seat:
#   • the DM and seated players each open their own link (one per host: a new code ends that host's older one, never
#     someone else's); at most 4 hosts a table, the DM always (#290); an outsider, a tablet and someone signed out can't open one
#   • a host ends their own; another player can't end it (404); the DM sees every host's link (never a code) and ends any
#   • a host who leaves the table takes their links along: their tablets read nothing more
# Its own server: each tablet join counts against the address for 15 minutes (boardlinktest counts its tries too).
# Run: python3 tools/test/web/boardhosttest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys
import json, sys, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# the suite's earlier board tests use up most of this address's 240 board calls a minute just before this one: saving
# the rate limits unchanged resets PocketBase's per-IP counters (as jointest and feedbacktest do)
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=_su())[1]['rateLimits']}, _su())
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]

(td, idd), (ta, ia), (tb, ib), (tc, ic), (te, ie), (to, io_) = [user('bh' + x) for x in ('d', 'a', 'b', 'c', 'e', 'o')]
ca, cb, cc, ce = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(tc, ic, 900000003), mk(te, ie, 900000040)
s, m = req('POST', '/api/tables', {'name': 'Host test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb), (tc, cc), (te, ce)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, r = req('POST', '/api/board/open', {'table': T}, td); BID = r['board']['id']
link = lambda tok, path='', body=None: req('POST', '/api/board/link' + path, dict({'table': T}, **(body or {})), tok)
board = lambda tok: req('GET', '/api/collections/boards/records/' + BID, tok=tok)[0]

# ── Opening ──────────────────────────────────────────────────────────────────────────────────────
s, LA = link(ta); check('a seated player opens a board link (an 8-letter code, #320)', s == 200 and len(LA.get('code', '')) == 8, [s, LA])
s, J = screen_join(req, _su, {'code': LA['code']}); GA = J.get('token')
check('…a tablet joins with it and reads the board', s == 200 and board(GA) == 200, [s, J])
s, LD = link(td); check('the DM opens one too', s == 200, s)
check('…and the player\'s link stays on (the DM\'s code ends only the DM\'s own older link)', board(GA) == 200)
s, LB = link(tb); check('a second player opens one', s == 200, s)
s, LA2 = link(ta); check('the first player asks for a new code', s == 200 and LA2['code'] != LA['code'], s)
# (#292: one link a screen, so a new code no longer ends an older link whose screen is in; its host ends it by its id)
check('…their older link stays while its screen is in', board(GA) == 200, board(GA))
s, _ = link(ta, '/end', {'link': LA.get('id', '')}); check('…and ending it by its id: its tablet reads nothing more', s == 200 and board(GA) in (401, 403, 404), board(GA))
s, J = screen_join(req, _su, {'code': LA2['code']}); GA = J.get('token'); check('(a tablet joins the new code)', s == 200 and board(GA) == 200, s)
s, LC = link(tc); check('a third player opens one: 4 hosts', s == 200, s)
s, r = link(te); check('a 5th host at the table is refused (400: at most 4)', s == 400, [s, r])
# four players hosting never lock the DM out (#290 item 4): the cap is for players
s, _ = link(td, '/end', {'link': LD.get('id', '')}); s2, LE = link(te)
check('the DM ends theirs, a fourth player opens one: four players host', s == 200 and s2 == 200, [s, s2])
s, LD = link(td); check('…and the DM may still open one (#290)', s == 200 and LD.get('code'), [s, LD])
s, _ = link(te, '/end', {'link': LE.get('id', '')}); check('(the fourth player ends theirs again)', s == 200, s)
s, _ = link(to); check('an outsider can\'t open one (404)', s == 404, s)
s, _ = link(None); check('…nor someone signed out (401)', s == 401, s)
s, _ = link(GA); check('…nor a tablet (refused)', s in (401, 403, 404), s)

# ── Seeing and ending ────────────────────────────────────────────────────────────────────────────
s, st = link(ta, '/status'); check('a host sees their own link (on, till when, screens), never a code', s == 200 and st.get('active') is True and st.get('tablets') == 1 and 'code' not in json.dumps(st) and 'others' not in st, st)
s, st = link(tb, '/status'); check('…another host sees only theirs', s == 200 and st.get('active') is True and 'others' not in st, st)
s, st = link(te, '/status'); check('a seated player without one: off', s == 200 and st.get('active') is False, st)
s, st = link(td, '/status'); others = st.get('others', [])
check('the DM sees their own and the other hosts\' links, with the hosts\' character names', s == 200 and st.get('active') and len(others) == 3
      and {o.get('by') for o in others} == {ca.get('name'), cb.get('name'), cc.get('name')} and all('code' not in o for o in others), st)
idA = next((o['id'] for o in others if o.get('by') == ca.get('name')), ''); idC = next((o['id'] for o in others if o.get('by') == cc.get('name')), '')
s, _ = link(tb, '/end', {'link': idA}); check('another player can\'t end it (404)', s == 404, s)
check('…and it\'s still on', board(GA) == 200)
s, _ = link(to, '/end', {'link': idA}); check('…nor an outsider (404)', s == 404, s)
s, _ = link(to, '/status'); check('an outsider can\'t ask about links (404)', s == 404, s)
s, _ = link(tb, '/end'); check('a host ends their own (End board link)', s == 200 and link(tb, '/status')[1].get('active') is False, s)
check('…which leaves the others\' on', board(GA) == 200)
s, _ = link(td, '/end', {'link': idC}); check('the DM ends another host\'s link', s == 200 and link(tc, '/status')[1].get('active') is False, s)
s, _ = req('POST', '/api/board/link/end', {'table': T, 'link': 'nosuchlink00001'}, td); check('a link that isn\'t there: 404', s == 404, s)

# ── A player seated with two characters keeps their link when one of them leaves (review, 19 Nov) ─────────────
cb2 = mk(tb, ib, 900000003); s, _ = req('POST', '/api/tables/join', {'code': CODE, 'character': cb2['id']}, tb)
check('(Corwin\'s player seats a second character)', s == 200, s)
s, LB2 = link(tb); check('(and opens a link)', s == 200, s)
memb = req('GET', '/api/collections/memberships/records?filter=' + urllib.parse.quote('character="%s"' % cb2['id']), tok=_su())[1]['items'][0]
req('DELETE', '/api/collections/memberships/records/' + memb['id'], tok=_su())
check('one of their characters leaves: the link stays on (they\'re still seated)', link(tb, '/status')[1].get('active') is True, link(tb, '/status')[1])

# ── A host who leaves takes their link along ─────────────────────────────────────────────────────────
mem = req('GET', '/api/collections/memberships/records?filter=' + urllib.parse.quote('character="%s"' % ca['id']), tok=_su())[1]['items'][0]
req('DELETE', '/api/collections/memberships/records/' + mem['id'], tok=_su())
check('the first player leaves the table: their tablet reads the board no more', board(GA) in (401, 403, 404), board(GA))
s, _ = req('POST', '/api/board/open', {'table': T}, GA); check('…nor opens it through the route', s in (401, 403, 404), s)
check('…and the link is gone from the DM\'s list', all(o['id'] != idA for o in link(td, '/status')[1].get('others', [])))
s, _ = link(ta); check('…and they can\'t open a new one there (404)', s == 404, s)
sys.exit(0 if ok else 1)
