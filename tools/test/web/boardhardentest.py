# Server test of the map mode hardening (#264, the map mode security audit; #272). Pins two fixes:
#   • A board link ends with its host's place at the table (#272). A tablet's link was made by the DM or a seated player;
#     once that person is neither (the DM steps down, hands over or loses the role in the nightly re-check; a seat moves
#     to someone else), the tablet reads nothing of the table any more: not the board, the table, the seats, the
#     trackers or the roll feed, through the records API as well as the board routes. Before, the routes refused it
#     (#266) but the records API kept answering for up to 12 hours, and nobody could end the link.
#     Server: pb_migrations/1764400000_board_links_host.js (the read rules), pb_hooks/board.pb.js (the tables hook)
#     and board_hooks.js linksOnDmChange (the links end and their tablets go, in the same save).
#   • Wrong board codes can't stall the site (board_hooks.js join): from the 6th wrong try an answer waits 2 s more, and
#     those waits used to sit in the JS gate's slots, so 8 addresses guessing at once held up every player's request.
#     Now at most 4 answers wait at a time; the rest get "too many tries" at once.
# Uses code tables (no D&D Beyond campaign needed), its own accounts, and invented addresses in X-Forwarded-For (the
# server trusts that header, as behind Caddy), so it doesn't use up 127.0.0.1's code tries.
# Run against a fresh local server only: python3 tools/test/web/boardhardentest.py [server URL], or
#   bash tools/verify.sh boardhardentest
import os, sys
import json, sys, time, uuid, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
import concurrent.futures as cf
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:5]

def req(method, path, body=None, tok=None, xff=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {}), **({'X-Forwarded-For': xff} if xff else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = 'bh' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
q = urllib.parse.quote
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)[1]
def n_items(s_d): s, d = s_d; return len(d.get('items', [])) if s == 200 and isinstance(d, dict) else 0

# A table with a seated party sheet and a tablet whose link `host_tok` made; returns what the probes need
def table_with_tablet(label, host='dm'):
    (tc, ic), (tp, ip_) = user('c' + label), user('p' + label)
    c = mk(tp, ip_, 900000002); req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 7}}, tp)
    s, m = req('POST', '/api/tables', {'name': 'Harden ' + label, 'dm': True}, tc); T = m['table']['id']
    req('POST', '/api/tables/join', {'code': m['code'], 'character': c['id']}, tp)
    w = {'T': T, 'creator': (tc, ic), 'player': (tp, ip_), 'char': c['id']}
    if host == 'dm':   # the DM role with another account than the table's maker (as a campaign DM holds it)
        td, idd = user('d' + label); req('PATCH', '/api/collections/tables/records/' + T, {'dm': idd}, _su()); w['dm'] = (td, idd); htok = td
    else: htok = tp; w['dm'] = (tc, ic)
    w['BID'] = req('POST', '/api/board/open', {'table': T}, w['dm'][0])[1]['board']['id']
    s, l = req('POST', '/api/board/link', {'table': T}, htok)
    s, j = screen_join(req, _su, {'code': l.get('code')}, xff='10.200.%d.1' % (len(label) * 7 % 250))
    w['G'] = j.get('token'); w['GID'] = (j.get('record') or {}).get('id')
    return w
def reads(w):   # what the tablet reads of its table, through the records API and the board route
    G, T = w['G'], w['T']
    return {'board': req('GET', '/api/collections/boards/records/' + w['BID'], tok=G)[0],
            'table': req('GET', '/api/collections/tables/records/' + T, tok=G)[0],
            'seats': n_items(req('GET', '/api/collections/memberships/records?filter=' + q("table='%s'" % T), tok=G)),
            'tracker': n_items(req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % w['char']), tok=G)),
            'feed': n_items(req('GET', '/api/collections/roll_feeds/records?filter=' + q("table='%s'" % T), tok=G)),
            'route': req('POST', '/api/board/open', {'table': T}, G)[0]}
GONE = {'board': 404, 'table': 404, 'seats': 0, 'tracker': 0, 'feed': 0}
def gone(r): return all(r[k] == v for k, v in GONE.items()) and r['route'] in (401, 404)
def links_left(T):
    s, d = req('GET', '/api/collections/board_links/records?filter=' + q("table='%s' && revoked=false" % T), tok=_su())
    g = req('GET', '/api/collections/board_guests/records?filter=' + q("table='%s'" % T), tok=_su())[1]
    return len(d.get('items', [])), len(g.get('items', []))

# ── #272: the DM's tablet ends with the DM role ───────────────────────────────────────────────────────
w = table_with_tablet('leave')
r0 = reads(w)
check('setup: the DM\'s tablet reads its table (board, table, seats, the party sheet\'s tracker, the table feed)',
      r0['board'] == 200 and r0['table'] == 200 and r0['seats'] == 1 and r0['tracker'] == 1 and r0['feed'] == 1 and r0['route'] == 200, r0)
s, _ = req('POST', '/api/dm/leave', {'table': w['T']}, w['dm'][0])
r = reads(w)
check('the DM steps down (/api/dm/leave): their tablet reads nothing of the table any more', s == 200 and gone(r), [s, r])
check('…their link is ended and its tablet session gone (nobody else could end it)', links_left(w['T']) == (0, 0), links_left(w['T']))

w = table_with_tablet('handover')
nt, nid = user('newdm')
req('PATCH', '/api/collections/tables/records/' + w['T'], {'dm': nid}, _su())   # the role passes to another account (as /api/dm/check does)
r = reads(w)
check('the DM role passes to someone else: the old DM\'s tablet reads nothing', gone(r), r)
check('…and the old DM\'s link is ended', links_left(w['T']) == (0, 0), links_left(w['T']))

w = table_with_tablet('nightly')
req('PATCH', '/api/collections/tables/records/' + w['T'], {'dm': '', 'dm_how': '', 'dm_ddb_user': 0}, _su())   # what the nightly re-check's endDm writes
r = reads(w)
check('the nightly re-check clears the DM: their tablet reads nothing', gone(r), r)
check('…and their link is ended', links_left(w['T']) == (0, 0), links_left(w['T']))

# a DM who also sits at the table with a character of their own stays a host: their tablet goes on
w = table_with_tablet('seated')
own = mk(w['dm'][0], w['dm'][1], 900000003)
s, m = req('GET', '/api/collections/tables/records/' + w['T'], tok=_su())
req('POST', '/api/tables/join', {'code': m.get('code'), 'character': own['id']}, w['dm'][0])
req('PATCH', '/api/collections/tables/records/' + w['T'], {'dm': ''}, _su())
r = reads(w)
check('a DM who is also seated at the table keeps their tablet after stepping down (still a host, as #266)', r['board'] == 200 and r['route'] == 200, r)

# The read rules on their own (no hook runs): a seated host's place passes to another account by a plain edit of the
# seat. The leaving hook doesn't fire, so only the rule stands between the tablet and the table (#272's second part:
# #266 ends a leaving player's links after the save, and a failure there was only logged).
w = table_with_tablet('rule', host='player')
s, ms = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s'" % w['T']), tok=_su())
r0 = reads(w)
someone = user('someone')[1]
req('PATCH', '/api/collections/memberships/records/' + ms['items'][0]['id'], {'user': someone}, _su())
r = reads(w)
check('setup: a seated player\'s tablet reads the table, the party sheet\'s tracker too', r0['board'] == 200 and r0['seats'] == 1 and r0['tracker'] == 1, r0)
check('once its host is no longer seated (and not the DM), the records API refuses the tablet too, even with no hook run',
      gone(r) and links_left(w['T'])[0] == 1, [r, links_left(w['T'])])

# ── Wrong codes can't hold the site's request slots ──────────────────────────────────────────────────
pt, pid = user('reader')
def wrong(addr):
    t0 = time.time(); s, _ = req('POST', '/api/board/join', {'code': 'AAAAAA'}, xff=addr); return s, time.time() - t0
lat = []
with cf.ThreadPoolExecutor(90) as ex:
    futs = [ex.submit(wrong, '10.%d.%d.9' % (210 + int(RUN[:2], 16) % 40, a)) for a in range(8) for _ in range(10)]
    # wait for a state, not a time (REVIEW.md R13): the first five tries of each address (answered at once) are back,
    # so the sixth to tenth are now waiting their 2 to 10 s (before the fix, inside the request slots)
    end = time.time() + 20
    while sum(f.done() for f in futs) < 40 and time.time() < end: time.sleep(0.05)
    for _ in range(4):
        t0 = time.time(); s, _ = req('GET', '/api/collections/tables/records', tok=pt); lat.append((s, round(time.time() - t0, 2)))
    res = [f.result() for f in futs]
check('80 wrong codes from 8 addresses at once: a player\'s request meanwhile is answered within a second', all(s == 200 and t < 1.0 for s, t in lat), lat)
slow = sum(1 for s, t in res if s == 400 and t >= 1.5)
check('…at most 4 wrong answers wait at a time; the rest get "too many tries" at once', slow <= 8 and sum(1 for s, _ in res if s == 429) >= 20,
      {'waited': slow, '429': sum(1 for s, _ in res if s == 429), '400': sum(1 for s, _ in res if s == 400)})
print('boardhardentest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
