# Stress and edge tests of the server under load, on a local PocketBase (opt-in: bash tools/test.sh stress, about
# 2 minutes). Why: at a real table several phones save, roll and edit at the same moment, and D&D Beyond is sometimes
# slow or broken; the server must answer every one of them with a result or a clear refusal, never a 5xx, and never
# lose a roll or a tracker. What it checks:
#   • 5 devices create the same character's tracker at once: exactly one record, the others refused cleanly; then
#     5 devices × 20 saves at once on it: all stored (the last write wins on the server, the sheets merge, see
#     tools/test/fuzz-play.js), one record, and what's stored is one of the saves
#   • 25 parallel shared rolls on one table from 5 accounts: every one in the feed (no lost update); 50 more: past
#     24 at once a roll is refused at once with 503 "busy" (by design: the sheet rolls on the device then), the
#     feed keeps the newest 30, no doubles
#   • the DM's turn-order edits racing with rolls: no errors, the stored order is one that was sent
#   • notes at the 10,000-character limit (letters and emoji); characters.data at 511 and 513 KB
#   • the per-account roll limit is hit (429, with a message) and lets rolls through again 10 s later
#   • the D&D Beyond proxy against a stand-in started here: slow (past the 8 s timeout), 500, 404, invalid JSON, an
#     answer over 3 MB, and a 429 (which pauses fetches for everyone: last): each a 400 or 429 with a message, and the
#     server keeps answering meanwhile. Needs PocketBase started with DDB_URL=http://127.0.0.1:<DDB_STUB_PORT> and no
#     DDB_FIXTURES (tools/test.sh stress does that); the stand-in serves the invented fixtures for their ids.
# Its own accounts (stress-*@example.test); a fresh database each run (test.sh stress resets it).
# Run: python3 tools/test/web/stress.py [server URL] (default http://127.0.0.1:8090).
import json, os, sys, time, threading, http.server, socketserver, urllib.request, urllib.error, urllib.parse
from concurrent.futures import ThreadPoolExecutor
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, '..', 'fixtures', 'ddb')
STUB_PORT = int(os.environ.get('DDB_STUB_PORT', '8097'))

# One JSON request: (status, parsed answer or None). HTTP errors are returned, not raised; a dropped connection is 0.
def req(method, path, body=None, tok=None, timeout=30):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or 'null')
        except ValueError: return e.code, None
    except Exception as e: return 0, str(e)
ok = True
# Prints PASS/FAIL for one check (with what came back when it fails) and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
# Signs up stress-<n>@example.test with a password and signs in: (token, user id).
def user(n):
    e = 'stress-'+n+'@example.test'
    req('POST', '/api/collections/users/records', {'email':e,'password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, _su())
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':e,'password':'Passw0rd-'+n}); return d['token'], d['record']['id']
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},tok)
# runs fn over items on n threads at once (all start together); → the results in order
def burst(fn, items, n=None):
    go = threading.Barrier(n or len(items))
    def run(x):
        try: go.wait(10)
        except threading.BrokenBarrierError: pass
        return fn(x)
    with ThreadPoolExecutor(n or len(items)) as ex: return list(ex.map(run, items))
no5xx = lambda codes: all(c and c < 500 for c in codes)

# ── The D&D Beyond stand-in ────────────────────────────────────────────────────────────────────────────────
# /character/v5/character/<id>: the invented fixtures for 900000001-3; special ids for the bad answers.
class Stub(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype='application/json'):
        self.send_response(code); self.send_header('content-type', ctype); self.send_header('content-length', str(len(body))); self.end_headers()
        try: self.wfile.write(body)
        except Exception: pass
    def do_GET(self):
        cid = self.path.split('?')[0].rstrip('/').split('/')[-1]
        f = os.path.join(FIX, cid + '.json')
        if os.path.exists(f): return self.send(200, open(f, 'rb').read())
        if cid == '910000500': return self.send(500, b'{"success":false}')
        if cid == '910000001': return self.send(200, b'{"success":true,"data":{"id":910000001,"name":"Half')   # cut off
        if cid == '910000002': return self.send(200, b'<html>not json</html>', 'text/html')
        if cid == '910000003':   # 3.1 MB of valid JSON
            return self.send(200, json.dumps({'success': True, 'data': {'id': 910000003, 'name': 'Bulky Invented', 'notes': {'otherNotes': 'x' * 3100000}}}).encode())
        if cid == '910000008': time.sleep(9.5); return self.send(200, open(os.path.join(FIX, '900000002.json'), 'rb').read())
        if cid == '910000429': return self.send(429, b'{"success":false}')
        return self.send(404, b'{"success":false}')
class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
stub = ThreadingServer(('127.0.0.1', STUB_PORT), Stub)
threading.Thread(target=stub.serve_forever, daemon=True).start()

t0 = time.time()
U = [user('u%d' % i) for i in range(6)]          # U[0] owns the tracker; U[0..4] roll; U[5] is the DM
(t_own, i_own) = U[0]
s, ch = mk(t_own, i_own, 900000002)
check('a character can be made (the D&D Beyond stand-in answers for the fixtures)', s == 200 and ch and ch.get('id'), [s, ch])
if not (s == 200 and ch and ch.get('id')):
    print('(is PocketBase running with DDB_URL=http://127.0.0.1:%d and without DDB_FIXTURES? tools/test.sh stress does that)' % STUB_PORT); sys.exit(1)
CID = ch['id']

# ── Trackers: 5 devices at once ─────────────────────────────────────────────────────────────────────────────
res = burst(lambda k: req('POST','/api/collections/play/records',{'character':CID,'state':{'hp':10+k,'dev':k}},t_own), list(range(5)))
codes = [r[0] for r in res]
s, lst = req('GET','/api/collections/play/records?filter=' + urllib.parse.quote("character='%s'" % CID), tok=t_own)
check('5 devices create the tracker at once: exactly one record, the others refused cleanly (no 5xx)',
      codes.count(200) == 1 and no5xx(codes) and lst and lst.get('totalItems') == 1, [codes, lst and lst.get('totalItems')])
PID = next(r[1]['id'] for r in res if r[0] == 200)
sent = [{'hp': 100*d + j, 'dev': d, 'n': j, 'spent': {'Arrows': j}, 'pad': 'z' * 2000} for d in range(5) for j in range(20)]
res = burst(lambda st: req('PATCH','/api/collections/play/records/'+PID,{'state':st},t_own), sent, 25)
codes = [r[0] for r in res]
s, rec = req('GET','/api/collections/play/records/'+PID, tok=t_own)
check('5 devices × 20 saves at once on one tracker: every save answered, no 5xx', no5xx(codes), {c: codes.count(c) for c in set(codes)})
check('…all of them stored (no limit hit at this rate)', codes.count(200) == 100, {c: codes.count(c) for c in set(codes)})
check('…one record, holding one of the saves whole (no mixed or torn state)', s == 200 and rec['state'] in sent, rec and {k: rec['state'].get(k) for k in ('hp', 'dev', 'n')})

# ── Shared rolls: one table, 5 players ───────────────────────────────────────────────────────────────────────
(t_dm, i_dm) = U[5]
s, m = req('POST','/api/tables',{'name':'Stress table','dm':True},t_dm); T, CODE = m['table']['id'], m['code']
chars = [CID] + [mk(t, i, 900000001 + (k % 3))[1]['id'] for k, (t, i) in enumerate(U[1:5])]
for (t, _), c in zip(U[:5], chars): req('POST','/api/tables/join',{'code':CODE,'character':c},t)
s, tl = req('GET','/api/tables?character='+CID, tok=t_own); FEED = tl['tables'][0]['feed']
roll = lambda k: req('POST','/api/roll',{'table':T,'character':chars[k % 5],'dice':[{'n':1,'s':20}],'mod':k % 7,'label':'Stress %d' % k,'kind':'check','to':'table'},U[k % 5][0])
res = burst(roll, list(range(25)))
codes, ids = [r[0] for r in res], [r[1]['id'] for r in res if r[0] == 200]
s, f = req('GET','/api/collections/roll_feeds/records/'+FEED, tok=t_own); fid = [x['id'] for x in f['rolls']]
check('25 rolls at once on one table (5 accounts): all accepted', codes.count(200) == 25, {c: codes.count(c) for c in set(codes)})
check('…every one of them in the table feed (no roll lost to a race)', set(ids) <= set(fid) and len(fid) == len(set(fid)), [len(ids), len(fid), len(set(ids) - set(fid))])
time.sleep(10.5)   # the per-account roll allowance (20 in 10 s) starts over
res = burst(roll, list(range(100, 150)))
codes, ids = [r[0] for r in res], [r[1]['id'] for r in res if r[0] == 200]
s, f = req('GET','/api/collections/roll_feeds/records/'+FEED, tok=t_own); fid = [x['id'] for x in f['rolls']]
busy = [r for r in res if r[0] == 503]
check('50 rolls at once: at least 24 worked on (ROLL_AT_ONCE), the rest a quick 503 "busy" with a message (the sheet then rolls on the device), nothing else',
      set(codes) <= {200, 503} and codes.count(200) >= 24 and all(r[1] and r[1].get('message') for r in busy), {c: codes.count(c) for c in set(codes)})
check('…the feed keeps the newest 30, no doubles, every accepted roll of this burst in it', len(fid) == 30 and len(set(fid)) == 30 and (set(ids) <= set(fid) if len(ids) <= 30 else set(fid) <= set(ids)), [len(ids), len(fid)])

# ── Turn order racing with rolls ─────────────────────────────────────────────────────────────────────────────
time.sleep(10.5)
now = int(time.time() * 1000)
orders = [{'since': now, 'round': r, 'cur': r % 3, 'list': [{'n': 'Pip Mossbottom', 't': 10 + r, 'c': chars[0]}, {'n': 'Ogre', 't': None}, {'n': 'Goblin %d' % r, 't': r}]} for r in range(1, 21)]
jobs = [('t', o) for o in orders] + [('r', k) for k in range(200, 220)]
res = burst(lambda j: req('POST','/api/tables/turns',{'table':T,'turns':j[1]},t_dm) if j[0] == 't' else roll(j[1]), jobs)
codes = [r[0] for r in res]
s, tv = req('GET','/api/collections/tables/records/'+T, tok=t_own)
check('20 turn-order edits racing with 20 rolls: all answered, no 5xx, all accepted', no5xx(codes) and codes.count(200) == 40, {c: codes.count(c) for c in set(codes)})
check('…the stored turn order is one the DM sent (round and list together)', s == 200 and tv.get('turns') and any(tv['turns']['round'] == o['round'] and tv['turns']['list'][2]['n'] == o['list'][2]['n'] for o in orders), tv.get('turns'))

# ── Rate limit hit and recovered (rolls: 20 per 10 s per account) ────────────────────────────────────────────
time.sleep(10.5)
codes = [roll(5 * k)[0] for k in range(24)]
s, r429 = roll(0)
check('the roll limit is hit after 20 quick rolls: 429 with a message', codes[:20].count(200) == 20 and 429 in codes[20:] and s == 429 and r429 and r429.get('message'), [codes, r429])
time.sleep(10.5)
check('…and 10 s later rolling works again', roll(0)[0] == 200)

# ── Notes at the limit ───────────────────────────────────────────────────────────────────────────────────────
note = lambda text: req('POST','/api/collections/notes/records',{'character':CID,'author':i_own,'scope':'own','text':text,'kind':'note','at':1},t_own)
s1, n1 = note('a' * 10000); s2, _ = note('a' * 10001); s3, _ = note('🐉' * 5000); s4, _ = note('🐉' * 5001)
check('a note of exactly 10,000 characters is kept, 10,001 refused (400, not 5xx)', s1 == 200 and s2 == 400, [s1, s2])
check('…emoji count as the sheet\'s text box counts them (two each): 5,000 kept, 5,001 refused', s3 == 200 and s4 == 400, [s3, s4])
s5, _ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'text':'b' * 10001},t_own)
s6, _ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'text':'b' * 9999 + 'é'},t_own)
check('…an edit to 10,001 is refused, one back to 10,000 kept', s5 == 400 and s6 == 200, [s5, s6])

# ── characters.data at the 512 KB line ───────────────────────────────────────────────────────────────────────
def sized(n):   # a JSON object of exactly n bytes
    base = {'id': 900000002, 'pad': ''}; return dict(base, pad='x' * (n - len(json.dumps(base, separators=(',', ':')))))
s1, _ = req('PATCH','/api/collections/characters/records/'+CID,{'data':sized(511 * 1024)},t_own)
s2, r2 = req('PATCH','/api/collections/characters/records/'+CID,{'data':sized(513 * 1024)},t_own)
s3, r3 = req('GET','/api/collections/characters/records/'+CID, tok=t_own)
check('characters.data of 511 KB is stored, 513 KB refused with 400 (not 5xx)', s1 == 200 and s2 == 400, [s1, s2, r2])
check('…and the 511 KB one is still there after the refused save', s3 == 200 and len(r3['data'].get('pad', '')) > 500000)

# ── D&D Beyond slow and broken ───────────────────────────────────────────────────────────────────────────────
(t_d, _) = U[1]
# the proxy reads only a character the account has added (#438): U[0]'s Pip (900000002) through it; the failing
# answers through adding a character (U[1]), the other route that reads D&D Beyond, with the same guards (ddbGet)
mk(t_own, i_own, 900000003)   # the 1 MB character, read through the proxy below while D&D Beyond is slow
ddb = lambda cid: req('GET','/api/ddb/%d' % cid, tok=t_own, timeout=40) if cid in (900000002, 900000003) else \
    req('POST','/api/collections/characters/records',{'ddb_id':cid,'owner':U[1][1],'data':{'id':cid},'visibility':'private'},t_d,timeout=40)
holder = {}
th = threading.Thread(target=lambda: holder.update(slow=(time.time(), ddb(910000008), time.time())))
th.start(); time.sleep(0.5)
h0 = time.time(); hs, _ = req('GET','/api/health'); h1 = time.time()
other = ddb(900000003)
th.join()
st, sr, en = holder['slow']
check('D&D Beyond slower than 8 s: a 400 with a message after the timeout, not a hang', sr[0] == 400 and sr[1] and sr[1].get('message') and en - st < 12, [sr, round(en - st, 1)])
check('…meanwhile the server answers health at once and serves another character', hs == 200 and h1 - h0 < 2 and other[0] == 200, [hs, round(h1 - h0, 2), other[0]])
for cid, what in [(910000500, 'a 500'), (910000404, 'a 404'), (910000001, 'cut-off JSON'), (910000002, 'HTML, not JSON'), (910000003, 'over 3 MB')]:
    s, r = ddb(cid)
    check('D&D Beyond answering %s: 400 with a message for the player (not 5xx)' % what, s == 400 and r and r.get('message'), [s, r])
s, r = mk(t_d, U[1][1], 910000500)
check('…adding a character D&D Beyond fails on is refused the same way, nothing stored', s == 400 and r and r.get('message'), [s, r])
s, r = ddb(910000429)
s2, r2 = ddb(900000002)
check('D&D Beyond saying "slow down" (429): fetches pause for everyone, with a "your turn" message', s == 400 and s2 == 429 and 'turn in' in (r2 or {}).get('message', ''), [s, r, s2, r2])
print('(%.0f s)' % (time.time() - t0))
stub.shutdown()
sys.exit(0 if ok else 1)
