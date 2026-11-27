# Load test: N players press Pull (sync from D&D Beyond) in the same second. Not part of tools/test.sh (it takes
# minutes and wants a 1-CPU server); run it by hand after changing the D&D Beyond limits in server/pb_hooks/ddb_utils.js.
#
# Each player: GET /api/ddb/<id> (the 1 MB test character 900000003), then PATCH their character with a ~90 KB sheet.
# A 429 ("busy") is tried again the way busyRetry in web/sw-register.js does it (the server's "Your turn in <n> s"),
# so the numbers show what players would see. Reports: how many got their sheet, the server's peak memory (RSS), and
# how long it took. The burst goes through PocketBase's real D&D Beyond path (server/ddb_fetch.go since #400; $http.send before): a stand-in D&D Beyond,
# started by this script, answers with the saved test character after DELAY seconds (default 1, like the real one).
#
# Run, from the repo root (Linux; the PocketBase process must run on this machine so its memory can be read):
#   1. a fresh server with saved D&D Beyond answers (this script switches the rate limits off: one test IP):
#        PB_PORT=8096 DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/devserver.sh reset
#      For numbers like the live server: run PocketBase as `taskset -c 0 env GOMAXPROCS=1 GOMEMLIMIT=384MiB pocketbase`.
#   2. python3 tools/test/load-sync.py setup 200          (makes 200 accounts, each with the test character)
#   3. restart it WITHOUT reset, pointed at the stand-in (port 8097):
#        PB_PORT=8096 DDB_URL=http://127.0.0.1:8097 bash tools/devserver.sh
#   4. python3 tools/test/load-sync.py burst 200          (DELAY=1 by default; starts the stand-in itself)
#      add --fetch-only or --save-only to run one step alone (which one holds the memory), --no-retry to skip retries.
#   Restart PocketBase (step 3) before each burst: the per-account D&D Beyond allowance (40 reads in 10 minutes)
#   and the ticket queue live in its memory.
import json, urllib.request, urllib.error, threading, time, sys, random, string, subprocess, collections, os, re
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
B = os.environ.get('B', 'http://127.0.0.1:' + os.environ.get('PB_PORT', '8096'))
mode, N = sys.argv[1], int(sys.argv[2]); STATE = os.environ.get('LOAD_STATE', '/tmp/load-sync-users.json')
# One JSON request: (status, parsed answer); errors are returned, never raised.
def req(m, p, b=None, t=None):
    r = urllib.request.Request(B + p, method=m, data=json.dumps(b).encode() if b is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': t} if t else {})})
    try:
        with urllib.request.urlopen(r, timeout=180) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
    except Exception as e: return 0, {'message': str(e)}
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
if mode == 'setup':
    SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    req('PATCH', '/api/settings', {'rateLimits': {'enabled': False}}, SU)   # one test IP would hit the per-IP limits at once
    users = []
    for i in range(N):
        e = f'load{i}@example.test'; req('POST', '/api/collections/users/records', {'email': e, 'password': 'Passw0rd-xx', 'passwordConfirm': 'Passw0rd-xx'}, _su())
        s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': e, 'password': 'Passw0rd-xx'})
        s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': d['record']['id'], 'data': {'id': 900000003}, 'visibility': 'private'}, d['token'])
        users.append((d['token'], c['id']))
    json.dump(users, open(STATE, 'w')); print('set up', len(users), 'players'); sys.exit()
users = json.load(open(STATE))[:N]
PID = int(subprocess.check_output(['pgrep', '-f', 'serve --http=127.0.0.1:' + B.rsplit(':', 1)[1]]).split()[-1])
rnd = random.Random(1); w = lambda n: ''.join(rnd.choice(string.ascii_lowercase + ' ') for _ in range(n))
sheet = {'id': 900000003, 'spells': [{'name': w(12), 'desc': w(300), 'lvl': i % 9, 'tags': [w(6) for _ in range(4)]} for i in range(200)],
         'items': [{'n': w(10), 'q': i, 'w': 1.5} for i in range(300)]}
rss = lambda: int([l for l in open(f'/proc/{PID}/status') if l.startswith('VmRSS')][0].split()[1]) // 1024
peak, stop, res, tries = [rss()], [False], [], collections.Counter()
def watch():
    while not stop[0]: peak[0] = max(peak[0], rss()); time.sleep(0.02)
threading.Thread(target=watch, daemon=True).start()
# The stand-in D&D Beyond: every character id answers with the saved 1 MB test character, after DELAY seconds.
FIX = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures/ddb/900000003.json'), 'rb').read()
class StandIn(BaseHTTPRequestHandler):
    def do_GET(self):
        time.sleep(float(os.environ.get('DELAY', '1'))); self.send_response(200)
        self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(FIX))); self.end_headers(); self.wfile.write(FIX)
    def log_message(self, *a): pass
ThreadingHTTPServer.daemon_threads = True; ThreadingHTTPServer.request_queue_size = 2048
threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', 8097), StandIn).serve_forever, daemon=True).start()
# One player's Pull, retrying 429s like busyRetry (web/sw-register.js): the server's "turn in <n> s", up to 12 times.
def pull(u):
    t0 = time.time(); k = 0
    if '--save-only' in sys.argv: a, d = 200, None   # --save-only / --fetch-only: one step alone, to see which holds the memory
    else: a, d = req('GET', '/api/ddb/900000003', t=u[0])
    while a == 429 and k < 12 and '--no-retry' not in sys.argv:
        m = re.search(r'turn in (\d+) s', (d or {}).get('message', '')); time.sleep((int(m.group(1)) if m else random.uniform(5, 15)) + random.random() * 0.5)
        k += 1; a, d = req('GET', '/api/ddb/900000003', t=u[0])
    b = (200 if '--fetch-only' in sys.argv else req('PATCH', '/api/collections/characters/records/' + u[1], {'data': sheet}, u[0])[0]) if a == 200 else None
    tries[k] += 1; res.append((a, b, time.time() - t0, '' if a == 200 else (d or {}).get('message', '')[:60]))
base = rss(); th = [threading.Thread(target=pull, args=(u,)) for u in users]; t0 = time.time()
for x in th: x.start()
for x in th: x.join()
stop[0] = True; ok = [r for r in res if r[0] == 200 and r[1] == 200]; ts = sorted(r[2] for r in ok) or [0]
print(f'{N} players: {len(ok)} synced · memory {base} → peak {peak[0]} MB · all done in {time.time() - t0:.0f} s · '
      f'half within {ts[len(ts) // 2]:.0f} s, last at {ts[-1]:.0f} s')
print('  retries needed:', dict(sorted(tries.items())))
print('  not synced:', dict(collections.Counter((r[0], r[1], r[3]) for r in res if r not in ok)) or 'none')

# RESULTS (28 Oct 2026; PocketBase on 1 CPU with GOMEMLIMIT=384MiB, D&D Beyond stand-in answering in 1 s; the load
# generator on the other CPU). Settings in server/pb_hooks/ddb_utils.js: MAX_AT_ONCE slots, tickets at RATE a second.
#   before (8 slots, a 10 s server-side wait, random browser retries):   200 → 40 s · 1,000 → 149 s, peak 242 MB
#   24 slots, tickets at 40/s:                                          1,000 → 70 s, peak 264 MB
#   32 slots, 35/s:  200 → 13 s, peak 235 MB · 1,000 → 65 s, peak 377 MB  (too close to the 512 MB container)
#   64 slots, 40/s:  1,000 → 51 s, peak 428 MB (too much memory)
# One sync costs about 32 ms of server CPU (23 ms for PocketBase reading D&D Beyond's 1 MB answer, 10 ms for saving
# the sheet), so one CPU can't do 1,000 in much under 35–45 s whatever the settings; under 30 s needs 2 CPUs.
# Live runs dnd at 2 CPUs / 1 GB, GOMEMLIMIT 768 MiB (AppInfra PR #22), so the limits were raised:
#   48 slots, 50/s (chosen), 1 CPU with GOMEMLIMIT 768 MiB: 1,000 → 51 s, peak 418 MB. At 2 CPUs: not measured yet
#   (this machine had 2 cores, one needed by the load generator); expect clearly faster.
# 30 Oct 2026 (after the pre-launch fixes: 2 MB body limit, per-account D&D Beyond limit): 1 CPU, GOMEMLIMIT 768 MiB,
#   48 slots, 50/s: 1,000 → 65 s, peak 488 MB, all synced; the 28 Oct binary on the same machine that day: 1,000 → 67 s,
#   peak 555 MB (so the fixes cost nothing; the machine was slower than on the 28th). 2 CPUs: still not measured (this
#   machine has 2 cores and the generator needs one).
# 18 Nov 2026 (#213, after AppInfra #85: at 2 CPUs / 1 GB, 1,000 at once ran PocketBase out of memory, peak 929–991 MB).
#   Here: PocketBase on both CPUs of a 2-core machine (shared with this script), GOMEMLIMIT unset as on live, no
#   container limit (so the peak can go past 1 GB instead of being killed; the kill is read off the peak).
#   Where the memory went: every request beyond the 15 pooled JS engines built a fresh one and held a few MB in it.
#   One step alone, 1,000 at once: --save-only peak 5,755 MB, --fetch-only 3,327 MB; 200 --save-only 504 MB.
#   before (staging 2f85706):  200 → 6–8 s, peak 326–1,159 MB · 500 → 15–17 s, peak 1,536–1,552 MB ·
#                              1,000 → 17–38 s, peak 656–4,999 MB, 457–1,000 synced (two runs of three past 1 GB)
#   after (server/js_gate.go: 32 hook requests at once, 64 /api/ddb/ ones, the rest wait in Go; 104 pooled engines):
#                              200 → 6–10 s (mostly 6–8), peak 289–499 MB · 500 → 17–20 s, peak 358–410 MB ·
#                              1,000 → 30–41 s, peak 379–517 MB, all 1,000 synced in every run (6 runs)
#   Tried: one shared gate of 32/48/64 (1,000 fine, but 200 took 7–11 s: saves queued behind the reads' tickets);
#   MAX_AT_ONCE 24–40 with a gate (less memory, slower); the split gate with MAX_AT_ONCE 48 and RATE 50 unchanged won.
