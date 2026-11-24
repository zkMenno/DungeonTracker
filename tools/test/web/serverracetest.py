# Server test of the memory and race fixes from the 20 Nov review (#313, J3). Pins:
#   • The admin Overview's per-day charts are counted by the database (one GROUP BY), not by loading every record of
#     the last 30 days: with 5,000 characters the Overview answers in under 100 ms, and the counts are right
#     (admin.pb.js, GET /api/admin/overview; DTS-PERF-002).
#   • Removing a token through the DM's layout (POST /api/board/layout) also ends the spell area riding on it, with its
#     summons, as hiding an enemy already did (board.pb.js, board_fx.onGone; DTS-DATA-002).
#   • Two seats saved at the same moment both reach the board's party summary: partyToBoard reads the board and the
#     seats inside the transaction that writes them, so one save can't put back the other's old numbers
#     (board_hooks.js; DT-DATA-001).
#   • The indexes on tables (dm) and feedback (author) exist (DTF-DATA-001; migration 1764500000_dm_author_indexes.js).
# The store clean-up (DTS-DATA-001) is tools/test/store-clean.js; the D&D Beyond in-flight cap (DTS-SEC-001) is
# ddbbusytest.py (it runs its own server).
# The 5,000 characters are written straight into the test server's database file ($PB_WORK/pb_data/data.db, as
# signintest.py backdates rows): the API allows 10 new characters per account in 10 minutes. They are removed at the end.
# Run against a fresh local server only: python3 tools/test/web/serverracetest.py [server URL], or
#   bash tools/verify.sh serverracetest
import json, os, random, re, sqlite3, string, sys, time, uuid, urllib.error, urllib.request
import concurrent.futures as cf
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:5]
DB = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')

def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = 'sr' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)[1]
def wait(cond, secs=5):   # hooks run after the save: wait for the state, not a fixed time (REVIEW.md R13)
    end = time.time() + secs
    while time.time() < end:
        if cond(): return True
        time.sleep(0.1)
    return cond()

# ── The Overview's charts with 5,000 characters ───────────────────────────────────────────────────────────
t0, i0 = user('seed')
base = mk(t0, i0, 900000002)
s, st = req('POST', '/api/collections/staff/records', {'email': 'sr' + RUN + '@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
    'role': 'admin', 'name': 'SR', 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
STAFF = req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
s, before = req('GET', '/api/admin/overview', tok=STAFF)
had = sum(before['charts']['characters']) if s == 200 else 0
N, seeded = 5000, []
try:
    db = sqlite3.connect(DB, timeout=20); db.row_factory = sqlite3.Row
    row = dict(db.execute('SELECT * FROM characters WHERE id = ?', (base['id'],)).fetchone())
    pad = json.dumps({'id': 1, 'notes': 'x' * 6000, 'spells': [{'n': 'Fog Cloud', 't': 'y' * 120}] * 20})   # ~9 KB, like a small synced sheet
    rows, days = [], [0] * 30
    for k in range(N):
        r = dict(row); r['id'] = ''.join(random.choices(string.ascii_lowercase + string.digits, k=15)); r['ddb_id'] = 700000000 + k; r['data'] = pad
        ago = k % 35   # 5 of every 35 lie before the chart's 30 days
        r['created'] = r['updated'] = time.strftime('%Y-%m-%d %H:%M:%S.000Z', time.gmtime(time.time() - ago * 86400 - 60))
        if ago < 30: days[29 - ago] += 1
        rows.append(r); seeded.append(r['id'])
    cols = list(row.keys())
    db.executemany('INSERT INTO characters (%s) VALUES (%s)' % (','.join('"%s"' % c for c in cols), ','.join('?' * len(cols))), [tuple(r[c] for c in cols) for r in rows])
    db.commit(); db.close(); put = True
except Exception as e: put = False; print('(could not write the test characters into ' + DB + ': ' + str(e) + ')')
check('5,000 characters written into the test database, spread over 35 days', put)
times = []
for _ in range(7):
    t = time.time(); s, d = req('GET', '/api/admin/overview', tok=STAFF); times.append((time.time() - t) * 1000)
times.sort(); med = times[3]
got = d['charts']['characters'] if s == 200 else None
want = list(days); want[29] += had   # the characters made through the API this run are today's
check('the Overview\'s characters-per-day chart counts them right (the last 30 days, oldest first)', got == want, {'got': got, 'want': want})
check('the Overview answers in under 100 ms with 5,000 characters (median of 7: %d ms)' % med, med < 100, [round(x) for x in times])
check('…and its signups-per-day chart still counts today\'s new players', s == 200 and d['charts']['signups'][29] >= 1, d.get('charts', {}).get('signups') if s == 200 else d)
try:
    db = sqlite3.connect(DB, timeout=20); db.executemany('DELETE FROM characters WHERE id = ?', [(x,) for x in seeded]); db.commit(); db.close()
except Exception as e: print('(could not remove the test characters: ' + str(e) + ')')
req('DELETE', '/api/collections/staff/records/' + st['id'], tok=SU)   # other tests count the staff list

# ── The layout's removal ends the spell area riding on the token ───────────────────────────────────────────
(td, idd), (ta, ia) = user('dm'), user('pa')
ca = mk(ta, ia, 900000001); A = ca['id']
s, m = req('POST', '/api/tables', {'name': 'Race test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': A}, ta)
BID = req('POST', '/api/board/open', {'table': T}, td)[1]['board']['id']
view = lambda: req('GET', '/api/collections/boards/records/' + BID, tok=td)[1]
req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': A, 'x': 5, 'y': 5}]}, td)
FAM = {'sp': 'Find Familiar', 'by': A, 'sh': 'emanation', 'a': 1, 'x': 5, 'y': 5, 'on': A}
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': FAM, 'summons': [{'n': 'Owl', 'ic': 'owl', 'x': 6, 'y': 5}]}, ta)
check('setup: an aura rides on Pip\'s token, with an owl', s == 200 and len(r['board']['fx']) == 1 and any(t['k'] == 's' for t in r['board']['tokens']), r)
s, r = req('POST', '/api/board/layout', {'table': T, 'remove': [A]}, td)
v = view()
check('the DM takes Pip\'s token off the board: the aura riding on it ends, its owl with it',
      s == 200 and v.get('fx') == [] and not [t for t in v.get('tokens', []) if t['k'] in ('c', 's')], [s, v.get('fx'), v.get('tokens')])
check('…and the layout\'s own answer says so', s == 200 and r['board']['fx'] == [] and not [t for t in r['board']['tokens'] if t['k'] == 's'], r)
s, r = req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': A, 'x': 5, 'y': 5}]}, td)
req('POST', '/api/board/move', {'table': T, 'id': A, 'x': 7, 'y': 5}, td)
req('POST', '/api/board/layout', {'table': T, 'remove': [A]}, td)
s, r = req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': A, 'x': 2, 'y': 2}]}, td)
s, u = req('POST', '/api/board/undo', {'table': T}, td)
pip = [t for t in (u.get('board') or {}).get('tokens', []) if t.get('id') == A] if s == 200 else []
check('…its moves leave the history with it: placed again, an Undo can\'t jump it back to where it was before', s == 400 or (pip and (pip[0]['x'], pip[0]['y']) == (2, 2)), [s, pip])

# ── Two seats saved at once both reach the party summary ───────────────────────────────────────────────────
(tb, ib), (tc, ic) = user('pb'), user('pc')
cb, cc = mk(tb, ib, 900000002), mk(tc, ic, 900000003)
for tok, c in [(tb, cb), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
P = '/api/collections/play/records'
pid = {c['id']: req('POST', P, {'character': c['id'], 'state': {'hp': 0, 'temp': 0}}, tok)[1]['id'] for tok, c in [(tb, cb), (tc, cc)]}
party = lambda: {x['id']: x.get('temp') for x in (view().get('party') or [])}
lost = 0
with cf.ThreadPoolExecutor(2) as ex:
    for n in range(1, 21):   # temp hit points: kept whatever the sheet's max HP
        list(ex.map(lambda a: req('PATCH', P + '/' + pid[a[1]['id']], {'state': {'hp': 0, 'temp': n * 10 + a[2]}}, a[0]), [(tb, cb, 1), (tc, cc, 2)]))
        if not wait(lambda: party().get(cb['id']) == n * 10 + 1 and party().get(cc['id']) == n * 10 + 2, 2): lost += 1
check('20 rounds of two players saving at the same moment: the board\'s party summary ends with both numbers every time', lost == 0, {'rounds lost': lost, 'party': party()})

# ── The two indexes ──────────────────────────────────────────────────────────────────────────────────
idx = lambda col: ' '.join(req('GET', '/api/collections/' + col, tok=SU)[1].get('indexes') or [])
check('tables has an index on dm (the DM\'s own tables, every DM screen and nightly re-check)', re.search(r'\(`?dm`?\)', idx('tables')), idx('tables'))
check('feedback has an index on author (a player\'s own notes)', re.search(r'\(`?author`?\)', idx('feedback')), idx('feedback'))

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
