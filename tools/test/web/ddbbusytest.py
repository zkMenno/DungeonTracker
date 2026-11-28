# Server test of the D&D Beyond in-flight cap (#313, review J3 DTS-SEC-001; server/pb_hooks/ddb_utils.js ddbFetch):
# at most MAX_AT_ONCE (48) fetches to D&D Beyond run at the same moment; the rest get a 429 "ticket" at once. The count
# used to be read, then written, in two steps, so a rush of syncs starting together all read the same count and went
# past 48 (the JS gate lets 64 /api/ddb/ requests in at once, server/js_gate.go).
# 100 players press Pull in the same second. A stand-in D&D Beyond started here holds each answer 2 s and records how
# many it was answering at once; it must never pass 48, and every request is answered (a sheet or a ticket).
# Each player pulls a different character: two pulls of the same one at the same moment share one fetch (single-flight,
# #400), so only different characters can fill the 48.
# The fetch itself (#400, server/ddb_fetch.go), end to end through the hooks: ten pulls of one character at once make one
# request; a 10 MB answer is refused as too big without D&D Beyond's whole answer being read; a redirect is refused,
# never followed.
# Since #438 the route only reads a character the asking account has added, so each player first adds the characters
# it pulls (the stand-in answers those adds at once, with an ordinary sheet carrying the asked-for id; the slow, big and
# redirecting answers start after).
# Runs its OWN PocketBase (port 8094, its own fresh database in /tmp/ddbbusy, pointed at the stand-in with DDB_URL), so
# it leaves the server under test alone; the URL argument is accepted and ignored.
# Run: python3 tools/test/web/ddbbusytest.py, or bash tools/verify.sh ddbbusytest
import json, os, subprocess, sys, threading, time, urllib.error, urllib.request
import concurrent.futures as cf
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PORT, SPORT = 8094, 8097
B = 'http://127.0.0.1:%d' % PORT
CHAR = open(os.path.join(ROOT, 'tools/test/fixtures/ddb/900000002.json'), 'rb').read()
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

# ── the stand-in D&D Beyond ──
lock, now_, peak, seen = threading.Lock(), [0], [0], [0]
BIG, REDIR, SAME = '900000666', '900000777', '900000888'
hits, bigSent, setup = {}, [0], [True]
idOf = lambda p: p.split('?')[0].rstrip('/').split('/')[-1]
sheet = lambda cid: CHAR.replace(b'900000002', cid.encode()) if cid.isdigit() and len(cid) == 9 else CHAR   # the asked-for id in the answer
class StandIn(BaseHTTPRequestHandler):
    def do_GET(self):
        p = self.path
        if setup[0]:   # the adds before the test: an ordinary sheet at once
            b = sheet(idOf(p)); self.send_response(200); self.send_header('content-type', 'application/json')
            self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        with lock: hits[p.split('?')[0]] = hits.get(p.split('?')[0], 0) + 1
        if BIG in p:   # 10 MB, chunked (no length up front): only a cap on the reading can stop it
            self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers()
            try:
                for _ in range(160): self.wfile.write(b' ' * 65536); self.wfile.flush(); bigSent[0] += 65536
            except Exception: pass
            return
        if REDIR in p:
            self.send_response(302); self.send_header('location', '/elsewhere/character/v5/character/' + SAME); self.end_headers(); return
        if p.startswith('/elsewhere'):
            self.send_response(200); self.send_header('content-length', str(len(CHAR))); self.end_headers(); self.wfile.write(CHAR); return
        with lock: now_[0] += 1; seen[0] += 1; peak[0] = max(peak[0], now_[0])
        try:
            b = sheet(idOf(p)); time.sleep(2); self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b)))
            self.end_headers(); self.wfile.write(b)
        finally:
            with lock: now_[0] -= 1
    def log_message(self, *a): pass
ThreadingHTTPServer.daemon_threads = True; ThreadingHTTPServer.request_queue_size = 256
srv = ThreadingHTTPServer(('127.0.0.1', SPORT), StandIn); threading.Thread(target=srv.serve_forever, daemon=True).start()

# ── its own PocketBase ──
# made as every test server is (with DDB_FIXTURES: the password-only superuser), then started again without the saved
# answers, pointed at the stand-in (as tools/test/load-sync.py does)
env = dict(os.environ, PB_PORT=str(PORT), PB_WORK='/tmp/ddbbusy', PB_PID='/tmp/ddbbusy.pid', PB_LOG='/tmp/ddbbusy.log')
up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh'), 'reset', 'fixtures'], env=env, capture_output=True, text=True)
env.pop('DDB_FIXTURES', None); env['DDB_URL'] = 'http://127.0.0.1:%d' % SPORT
if up.returncode == 0: up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=env, capture_output=True, text=True)
check('its own server starts (port %d, D&D Beyond answered by the stand-in)' % PORT, up.returncode == 0, up.stderr[-400:])

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=120) as f: return f.status, json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except ValueError: return e.code, None
    except Exception as e: return 0, str(e)
try:
    SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    req('PATCH', '/api/settings', {'rateLimits': {'enabled': False}}, SU)   # one test address would hit the per-address limits at once
    toks, ids = [], []
    for i in range(13):   # 10 for the rush (10 characters each: an account may add 10 in 10 minutes), 3 for #400
        n = 'busy%d' % i
        req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)
        d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]
        toks.append(d['token']); ids.append(d['record']['id'])
    # each account adds what it pulls below (#438): 10 different characters each for the rush; SAME for 10-12, BIG for
    # 10, REDIR for 11, 900000002 for 12. Each add reads D&D Beyond once: 10 + 10 pulls stays under 40 in 10 minutes.
    own = [(k, 900001000 + 10 * k + j) for k in range(10) for j in range(10)] + [(k, int(SAME)) for k in (10, 11, 12)] + [(10, int(BIG)), (11, int(REDIR)), (12, 900000002)]
    made = [req('POST', '/api/collections/characters/records', {'ddb_id': c, 'owner': ids[k], 'data': {'id': c}, 'visibility': 'private'}, toks[k])[0] for k, c in own]
    check('each player first adds the characters it pulls (%d adds)' % len(own), made.count(200) == len(own), {s: made.count(s) for s in set(made)})
    setup[0] = False
    go = threading.Barrier(100)
    def pull(i):
        go.wait(); return req('GET', '/api/ddb/%d' % (900001000 + i), tok=toks[i // 10])[0]
    with cf.ThreadPoolExecutor(100) as ex: res = list(ex.map(pull, range(100)))
    got = {s: res.count(s) for s in set(res)}
    check('100 players press Pull in the same second: every one is answered, with the sheet or a "your turn in" ticket', set(res) <= {200, 429} and got.get(200, 0) >= 1, got)
    check('…and D&D Beyond never gets more than 48 at once (peak %d; it got %d in all)' % (peak[0], seen[0]), 0 < peak[0] <= 48, {'peak': peak[0], 'answers': got})
    check('…as many sheets as D&D Beyond was asked for (the count goes back down after each)', got.get(200, 0) == seen[0], {'sheets': got.get(200, 0), 'asked': seen[0]})
    s, _ = req('GET', '/api/ddb/900000002', tok=toks[12])
    check('once the rush is over, the next Pull goes straight through (nothing left counted as in flight)', s == 200, s)
    # ── #400: the fetch in Go ──
    two = threading.Barrier(10)
    def same(i):
        two.wait(); return req('GET', '/api/ddb/' + SAME, tok=toks[10 + i % 3])[0]
    with cf.ThreadPoolExecutor(10) as ex: res = list(ex.map(same, range(10)))
    n = hits.get('/character/v5/character/' + SAME, 0)
    check('ten pulls of one character at the same moment: all get the sheet, and D&D Beyond is asked once (asked %d times)' % n, res.count(200) == 10 and n == 1, {'answers': res, 'asked': n})
    s, b = req('GET', '/api/ddb/' + BIG, tok=toks[10])
    last, end = -1, time.time() + 5
    while bigSent[0] != last and time.time() < end: last = bigSent[0]; time.sleep(0.1)   # until the stand-in stops sending
    check('a 10 MB answer is refused as too big', s == 400 and 'too big' in json.dumps(b), [s, b])
    check('…without reading all of it (D&D Beyond got to send %d KB of 10,240 before we stopped reading)' % (bigSent[0] // 1024), bigSent[0] < 10 * 1024 * 1024, bigSent[0])
    s, b = req('GET', '/api/ddb/' + REDIR, tok=toks[11])
    check('a redirect is refused, not followed', s == 400 and not hits.get('/elsewhere/character/v5/character/' + SAME), [s, b, hits.get('/elsewhere/character/v5/character/' + SAME)])
    s, _ = req('GET', '/api/health')
    check('the server is fine after all three', s == 200, s)
finally:
    try: os.kill(int(open('/tmp/ddbbusy.pid').read()), 15)
    except Exception: pass
    srv.shutdown()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
