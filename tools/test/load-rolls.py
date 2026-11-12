# Load test: shared rolls at many tables at once. Not part of tools/test.sh (it takes minutes); run it by hand after
# changing the roll path (server/pb_hooks/table.pb.js /api/roll, table_utils.js).
#
# T code tables of P players each (default 200 × 5 = 1,000 players). In the burst every player rolls R times
# (default 3), all players at once, a short random pause between their own rolls (like a fight: attack, damage,
# a save), and after each roll reads their table's feed (GET /api/tables?character=…), as the sheet does when a roll
# arrives. Every roll is shared, so each one rewrites two feed records in a transaction (the busy part). Reports:
# rolls answered, time per roll (half within / 95 % within / slowest), errors, the server's peak memory (RSS).
#
# Run, from the repo root (Linux; the PocketBase process must run on this machine so its memory can be read):
#   1. a fresh server with saved D&D Beyond answers:
#        PB_PORT=8096 DDB_FIXTURES=$PWD/tools/test/fixtures/ddb bash tools/devserver.sh reset
#      For numbers like the live server: run PocketBase as `taskset -c 0 env GOMAXPROCS=1 GOMEMLIMIT=768MiB pocketbase`.
#   2. python3 tools/test/load-rolls.py setup 200 5      (200 tables × 5 players, each with the test character)
#   3. python3 tools/test/load-rolls.py burst 200 5 3    (each player rolls 3 times)
# SPREAD=10 starts the players over 10 seconds instead of all in the same instant (closer to a real evening).
# The script switches PocketBase's per-IP rate limits off (one test IP); the per-account roll limit (20 in 10 s)
# stays on and the burst keeps under it.
import json, urllib.request, urllib.error, threading, time, sys, random, subprocess, collections, os
B = os.environ.get('B', 'http://127.0.0.1:' + os.environ.get('PB_PORT', '8096'))
mode, T, P = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); R = int(sys.argv[4]) if len(sys.argv) > 4 else 3
STATE = os.environ.get('LOAD_STATE', '/tmp/load-rolls-players.json')
# One JSON request: (status, parsed answer, seconds); errors are returned, never raised.
def req(m, p, b=None, t=None):
    r = urllib.request.Request(B + p, method=m, data=json.dumps(b).encode() if b is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': t} if t else {})})
    t0 = time.time()
    try:
        with urllib.request.urlopen(r, timeout=120) as f: return f.status, json.loads(f.read() or 'null'), time.time() - t0
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null'), time.time() - t0
    except Exception as e: return 0, {'message': str(e)}, time.time() - t0
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
if mode == 'setup':
    SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    req('PATCH', '/api/settings', {'rateLimits': {'enabled': False}}, SU)
    players = []
    for t in range(T):
        code, table = None, None
        for k in range(P):
            e = f'roll{t}-{k}@example.test'; req('POST', '/api/collections/users/records', {'email': e, 'password': 'Passw0rd-xx', 'passwordConfirm': 'Passw0rd-xx'}, _su())
            s, d, _ = req('POST', '/api/collections/users/auth-with-password', {'identity': e, 'password': 'Passw0rd-xx'}); tok = d['token']
            s, c, _ = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': d['record']['id'], 'data': {'id': 900000002}, 'visibility': 'private'}, tok)
            if k == 0: s, x, _ = req('POST', '/api/tables', {'name': f'Table {t}', 'character': c['id']}, tok); code, table = x['code'], x['table']['id']
            else: s, x, _ = req('POST', '/api/tables/join', {'code': code, 'character': c['id']}, tok)
            if s != 200: print('setup failed:', s, x); sys.exit(1)
            players.append((tok, c['id'], table))
        if t % 20 == 19: print(' ', t + 1, 'tables', flush=True)
    json.dump(players, open(STATE, 'w')); print('set up', len(players), 'players at', T, 'tables'); sys.exit()
players = json.load(open(STATE))[:T * P]
PID = int(subprocess.check_output(['pgrep', '-f', 'serve --http=127.0.0.1:' + B.rsplit(':', 1)[1]]).split()[-1])
rss = lambda: int([l for l in open(f'/proc/{PID}/status') if l.startswith('VmRSS')][0].split()[1]) // 1024
peak, stop = [rss()], [False]
def watch():
    while not stop[0]: peak[0] = max(peak[0], rss()); time.sleep(0.02)
threading.Thread(target=watch, daemon=True).start()
rolls, feeds, errs = [], [], collections.Counter()
SPREAD = float(os.environ.get('SPREAD', '0'))   # seconds over which players start (0: all in the same instant)
def play(u):
    rnd = random.Random(u[1]); time.sleep(rnd.uniform(0, SPREAD))
    for i in range(R):
        s, d, dt = req('POST', '/api/roll', {'dice': [{'n': 1, 's': 20}], 'mod': 3, 'kind': 'check', 'label': 'Load test', 'table': u[2], 'character': u[1], 'to': 'table'}, u[0])
        rolls.append(dt) if s == 200 else errs.update([(s, (d or {}).get('message', '')[:50])])
        s, d, dt = req('GET', '/api/tables?character=' + u[1], t=u[0])
        feeds.append(dt) if s == 200 else errs.update([('feed', s)])
        time.sleep(rnd.uniform(0.5, 2.0))
base = rss(); th = [threading.Thread(target=play, args=(u,)) for u in players]; t0 = time.time()
for x in th: x.start()
for x in th: x.join()
stop[0] = True
q = lambda a, f: (sorted(a)[min(len(a) - 1, int(len(a) * f))] if a else 0)
print(f'{len(players)} players at {T} tables, {R} rolls each: {len(rolls)}/{len(players) * R} rolls answered in {time.time() - t0:.0f} s · '
      f'memory {base} → peak {peak[0]} MB')
print(f'  per roll: half within {q(rolls, .5):.2f} s, 95 % within {q(rolls, .95):.2f} s, slowest {max(rolls or [0]):.2f} s')
print(f'  feed read after it: half within {q(feeds, .5):.2f} s, 95 % within {q(feeds, .95):.2f} s')
print('  errors:', dict(errs) or 'none')

# RESULTS (31 Oct 2026, 01:50; PocketBase on 1 CPU with GOMEMLIMIT=768MiB; the load generator on the other CPU):
#   100 players (20 tables × 5), 3 rolls each, all at once: 300/300 in 6 s; per roll half 0.01 s, 95 % 0.25 s; peak 63 MB
#   1,000 players (200 × 5), 3 rolls each, all at once:     3,000/3,000 in 29 s; half 2.7 s, 95 % 14 s; peak 1,023 MB
#   1,000 players started over 10 s (SPREAD=10):            3,000/3,000 in 35 s; half 0.5 s, 95 % 18 s; peak 1,080 MB
# No errors anywhere. A convention room (~100) is easy. At ~100+ rolls a second on one CPU the requests queue and
# each waiting request holds its own script engine, so memory climbs past the live container's 1 GB: the fix, when
# it's needed, is a cap on rolls in flight that answers "busy" quickly (the sheet already rolls locally when the
# server doesn't answer within 4 s, SR_WAIT in engine §23).
# 31 Oct 2026, 10:00, with that cap (ROLL_AT_ONCE 24, table_utils.js rollGate), same machine:
#   1,000 players, all at once:   1,605 shared, 1,395 answered "busy" (the sheet rolls those on the device); 95 % of the
#                                 shared within 5.7 s; peak 170 MB (was 1,023 MB)
#   1,000 players over 10 s:      2,672 shared (89 %), 328 busy; 95 % within 2.3 s; peak 164 MB (was 1,080 MB)
#   Memory now stays far under the container's 1 GB. Live has 2 CPUs, so it shares more of them.
