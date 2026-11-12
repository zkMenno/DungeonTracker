# Load test: a busy game night. Not part of tools/test.sh (it takes about 15 minutes); run it by hand before a big
# evening, or after changing the roll, fight, turn-order or D&D Beyond paths (server/pb_hooks/table.pb.js, foes.pb.js,
# ddb_utils.js) or the server's limits (server/pocketbase-main.go, the container's CPUs and memory).
#
# T code tables (default 50), each with 5 players and 1 DM screen. Every table has a running fight (4 goblins and an
# ogre, DM tools phase 3). Like a real evening, for STEP seconds per step (default 180):
#   • each player rolls every 20–40 s (shared with the table, POST /api/roll), then reads the table's feed once
#     (GET /api/tables?character=…), changes their HP about once a minute (their `play` record, as the sheet saves it),
#     and stays connected live (realtime: their table's feed, the table's turn order, their own play record)
#   • 1 player in 10 syncs once from D&D Beyond (GET /api/ddb/…, then saves a ~90 KB sheet), retrying "busy" tickets
#     the way busyRetry in web/sw-register.js does. A stand-in D&D Beyond started by this script answers in DELAY s (1)
#   • with NOTE_EVERY=s (default 0: off, as the 11 Nov run), each player also writes an own note about every s
#     seconds; its sheet, listening to dt/notes/<character> (#110), loads the note list again on the ping
#   • each DM saves the fight every 5–11 s (an enemy's HP, POST /api/foes/fight), posts the turn order every 25–35 s
#     (POST /api/tables/turns) and stays connected live (both feeds, the fight, the bestiary)
# The tables come in a ramp (default 10, then 25, then 50 at once: the earlier ones keep playing), then everyone at
# every table rolls initiative: once in the same instant, once within 3 s (INIT_SPREAD). Per step it reports: answer times (half within, 95 % within) per
# kind of request, "busy" answers (503 rolls the sheet then rolls on the device; 429 sync tickets), errors, how long
# a shared roll takes to reach the others at the table live, the server's peak memory (RSS) and CPU used.
#
# Reuses req() from load-rolls.py (read from that file, not copied; that script runs its test when imported).
#
# Run, from the repo root (Linux; the PocketBase process must run on this machine so its memory and CPU can be read):
#   1. node tools/build.js, then a fresh server pointed at this script's stand-in D&D Beyond (port 8097), pinned to
#      live's limits (2 CPUs, GOMAXPROCS=2, GOMEMLIMIT=768MiB), e.g. with a wrapper as the binary:
#        printf '#!/bin/sh\nexec taskset -c 0,1 env GOMAXPROCS=2 GOMEMLIMIT=768MiB /path/to/pocketbase "$@"\n' > /tmp/pb2
#        chmod +x /tmp/pb2
#        PB_BIN=/tmp/pb2 APP_DIR=$PWD PB_PORT=8096 DDB_URL=http://127.0.0.1:8097 bash tools/devserver.sh reset
#      (devserver.sh rebuilds the binary when it's older than server/; build it first, PB_BIN must be newer.)
#   2. the local superuser needs a mailed code since migration 1762500000_superuser_mfa (no mail here), so switch that
#      off in this throwaway database only, then restart without reset (same command as step 1, without "reset"):
#        python3 tools/test/load-night.py nomfa /home/claude/pbtest/pb_data      (PB_WORK's pb_data)
#   3. python3 tools/test/load-night.py setup 50        (50 tables: 300 invented accounts on 127.0.0.1, ~2 minutes)
#   4. python3 tools/test/load-night.py run 10,25,50    (STEP=180 s per step; about 10 minutes plus the initiative;
#      the busy rows in an initiative step count the rolls the server didn't share: the sheet rolls those on the device)
# The script switches PocketBase's per-IP rate limits off (one test IP); the per-account limits stay on, and the
# pace above keeps under them. Accounts are made only on the local server named by B / PB_PORT.
import ast, json, os, sys, time, random, threading, collections, subprocess, re, socket, base64, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__))
B = os.environ.get('B', 'http://127.0.0.1:' + os.environ.get('PB_PORT', '8096'))
STATE = os.environ.get('LOAD_STATE', '/tmp/load-night.json')
STEP, DELAY = float(os.environ.get('STEP', '180')), float(os.environ.get('DELAY', '1'))
NOTE_EVERY = float(os.environ.get('NOTE_EVERY', '0'))
assert re.match(r'^http://(127\.0\.0\.1|localhost):\d+$', B), 'local servers only: never staging or live'

# req(method, path, body=None, token=None) → (status, answer, seconds): load-rolls.py's, taken from its source
_src = open(os.path.join(HERE, 'load-rolls.py')).read()
_ns = {'B': B}; exec('import json, urllib.request, urllib.error, time', _ns)
exec(compile(ast.Module([n for n in ast.parse(_src).body if isinstance(n, ast.FunctionDef) and n.name == 'req'], []), 'load-rolls.py', 'exec'), _ns)
req = _ns['req']

def uid_of(tok):   # the account id inside a PocketBase token (its middle part is JSON)
    b = tok.split('.')[1]; return json.loads(base64.urlsafe_b64decode(b + '=' * (-len(b) % 4)))['id']
def must(r, what):
    if r[0] != 200: print(what, 'failed:', r[0], r[1]); sys.exit(1)
    return r[1]

# A fight like the DM screen stores it: one goblin type with 4 copies and an ogre (foes_utils.js checkFight)
def fight(hp=None):
    hp = hp or {}
    types = {'gob1': {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}]},
             'ogr1': {'id': 'ogr1', 'name': 'Ogre', 'ac': 11, 'hp': 59, 'ib': -1, 'atk': [{'n': 'Greatclub', 'hit': 6, 'dmg': '2d8+4'}]}}
    copies = [{'id': f'g{i}aa', 't': 'gob1', 'name': f'Goblin {i}', 'max': 7, 'hp': hp.get(f'g{i}aa', 7)} for i in range(1, 5)]
    copies.append({'id': 'o1aaa', 't': 'ogr1', 'name': 'Ogre', 'max': 59, 'hp': hp.get('o1aaa', 59)})
    return {'types': types, 'copies': copies, 'num': {'gob1': 4, 'ogr1': 1}, 'init': {'goblin': [c['id'] for c in copies[:4]]}}

# The stand-in D&D Beyond (as load-sync.py): every character answers with the 1 MB test character after DELAY s
FIX = open(os.path.join(HERE, 'fixtures/ddb/900000003.json'), 'rb').read()
class StandIn(BaseHTTPRequestHandler):
    def do_GET(self):
        time.sleep(DELAY); self.send_response(200); self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(FIX))); self.end_headers(); self.wfile.write(FIX)
    def log_message(self, *a): pass
ThreadingHTTPServer.daemon_threads = True; ThreadingHTTPServer.request_queue_size = 2048
threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', 8097), StandIn).serve_forever, daemon=True).start()
if sys.argv[1] == 'nomfa':   # local test database only: superuser sign-in with the password alone
    import sqlite3; db = sqlite3.connect(os.path.join(sys.argv[2], 'data.db'))
    o = json.loads(db.execute("SELECT options FROM _collections WHERE name = '_superusers'").fetchone()[0])
    o['mfa']['enabled'] = False; db.execute("UPDATE _collections SET options = ? WHERE name = '_superusers'", (json.dumps(o),)); db.commit()
    print('superuser MFA off in', sys.argv[2], '(restart the server without reset)'); sys.exit()
if sys.argv[1] == 'setup':
    T = int(sys.argv[2])
    SU = must(req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'}), 'superuser')['token']
    req('PATCH', '/api/settings', {'rateLimits': {'enabled': False}}, SU)
    def account(e):
        req('POST', '/api/collections/users/records', {'email': e, 'password': 'Passw0rd-xx', 'passwordConfirm': 'Passw0rd-xx'}, SU)   # no sign-up by request since #45
        d = must(req('POST', '/api/collections/users/auth-with-password', {'identity': e, 'password': 'Passw0rd-xx'}), 'sign-in ' + e)
        return d['token'], d['record']['id']
    tables = []
    for t in range(T):
        dtok, _ = account(f'night{t}-dm@example.test')
        x = must(req('POST', '/api/tables', {'name': f'Night {t}', 'dm': True}, dtok), 'table')
        tid, code = x['table']['id'], x['code']
        f = must(req('POST', '/api/foes/fight', {'table': tid, 'fight': fight()}, dtok), 'fight')
        players = []
        for k in range(5):
            tok, uid = account(f'night{t}-{k}@example.test')
            c = must(req('POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': uid, 'data': {'id': 900000003, 'name': f'Hero {t}-{k}'}, 'visibility': 'private'}, tok), 'character')
            must(req('POST', '/api/tables/join', {'code': code, 'character': c['id']}, tok), 'join')
            p = must(req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 30, 'temp': 0}}, tok), 'play')
            players.append({'tok': tok, 'char': c['id'], 'play': p['id']})
        mine = [x for x in must(req('GET', '/api/tables', t=dtok), 'tables')['tables'] if x['id'] == tid][0]
        dmfeed = mine.get('dm_feed') or ''
        if not dmfeed:   # older answers don't carry it: the DM's own feed is the one that isn't the table's
            dmfeed = must(req('GET', f'/api/collections/roll_feeds/records?filter=(table%3D%27{tid}%27%26%26audience%3D%27dm%27)', t=SU), 'dm feed')['items'][0]['id']
        tables.append({'id': tid, 'feed': mine['feed'], 'dm_feed': dmfeed, 'fight': f['id'], 'dm': dtok, 'players': players})
        if t % 10 == 9: print(' ', t + 1, 'tables', flush=True)
    json.dump(tables, open(STATE, 'w')); print('set up', T, 'tables:', T * 6, 'accounts'); sys.exit()

# ── run ─────────────────────────────────────────────────────────────────────────────────────────────────
steps = [int(s) for s in sys.argv[2].split(',')]
tables = json.load(open(STATE))[:max(steps)]
PID = int(subprocess.check_output(['pgrep', '-f', 'serve --http=127.0.0.1:' + B.rsplit(':', 1)[1]]).split()[-1])
TICK = os.sysconf('SC_CLK_TCK')
rss = lambda: int([l for l in open(f'/proc/{PID}/status') if l.startswith('VmRSS')][0].split()[1]) // 1024
cpu = lambda: sum(int(v) for v in open(f'/proc/{PID}/stat').read().rsplit(')', 1)[1].split()[11:13]) / TICK
lock = threading.Lock()
class Stage:   # what one step measured
    def __init__(s, name): s.name, s.t = name, collections.defaultdict(list); s.busy, s.err = collections.Counter(), collections.Counter(); s.peak = 0; s.live = 0
cur = [Stage('warm-up')]; done = []; stop = [False]
def note(kind, r, busy=(503,)):
    with lock:
        st = cur[0]
        if r[0] in (200, 204): st.t[kind].append(r[2])
        elif r[0] in busy: st.busy[kind] += 1
        else: st.err[(kind, r[0], str((r[1] or {}).get('message', ''))[:50])] += 1
def watch():
    while not stop[0]:
        m = rss()
        with lock: cur[0].peak = max(cur[0].peak, m)
        time.sleep(0.05)
threading.Thread(target=watch, daemon=True).start()

rnd0 = random.Random(7); w = lambda n: ''.join(rnd0.choice('abcdefghijklmnopqrstuvwxyz ') for _ in range(n))
SHEET = {'id': 900000003, 'spells': [{'name': w(12), 'desc': w(300), 'lvl': i % 9} for i in range(200)], 'items': [{'n': w(10), 'q': i} for i in range(300)]}

# Live updates: one realtime connection per screen, like the browser's (PB_CONNECT, then the subscriptions)
sent = {}   # roll label → when its request started, to time how long it takes to reach the others live
sockets = []
def live(tok, subs, me):
    host, port = B.split('//')[1].split(':')
    try:
        s = socket.create_connection((host, int(port)), timeout=600); sockets.append(s)
        s.sendall(f'GET /api/realtime HTTP/1.0\r\nHost: {host}\r\nAccept: text/event-stream\r\n\r\n'.encode())
        f = s.makefile('rb'); ev = data = None
        while not stop[0]:
            line = f.readline()
            if not line: break
            line = line.decode().rstrip('\r\n')
            if line.startswith('event:'): ev = line[6:].strip()
            elif line.startswith('data:'): data = line[5:].strip()
            elif line == '' and ev:
                if ev == 'PB_CONNECT':
                    note('live connect', req('POST', '/api/realtime', {'clientId': json.loads(data)['clientId'], 'subscriptions': subs}, tok))
                    with lock: cur[0].live += 1
                elif ev.startswith('dt/notes/'):   # the #110 ping: the sheet loads its own note list again
                    ch = ev[len('dt/notes/'):]
                    note('notes reload (on ping)', req('GET', '/api/collections/notes/records?perPage=200&filter=' + urllib.parse.quote(f"character='{ch}'&&scope='own'"), t=tok))
                elif ev.startswith('roll_feeds'):
                    try: rolls = json.loads(data)['record']['rolls']
                    except Exception: rolls = []
                    lab = max(rolls, key=lambda x: x.get('at', 0)).get('l', '') if rolls else ''   # the newest roll
                    if lab in sent and not lab.endswith(' ' + me):
                        with lock: cur[0].t['roll reaches the table live'].append(time.time() - sent[lab])
                ev = data = None
    except Exception as e:
        if not stop[0]:
            with lock: cur[0].err[('live', 0, str(e)[:50])] += 1

seq = [0]
def roll(t, p, k, tag='Attack'):
    with lock: seq[0] += 1; lab = f'{tag} {seq[0]} p{k}'
    sent[lab] = time.time()
    r = req('POST', '/api/roll', {'dice': [{'n': 1, 's': 20}], 'mod': 3, 'kind': 'check', 'label': lab, 'table': t['id'], 'character': p['char'], 'to': 'table'}, p['tok'])
    note('roll', r)
    return r
def player(t, p, k, syncs):
    rnd = random.Random(p['char']); hp = 30; time.sleep(rnd.uniform(0, 30)); nexthp = time.time() + rnd.uniform(20, 80)
    sync_at = time.time() + rnd.uniform(0, STEP) if syncs else None
    nextnote = time.time() + rnd.uniform(0, NOTE_EVERY) if NOTE_EVERY else None
    while not stop[0]:
        if roll(t, p, k)[0] == 200: note('feed read', req('GET', '/api/tables?character=' + p['char'], t=p['tok']))
        if time.time() > nexthp:
            hp = max(0, min(30, hp + rnd.choice([-7, -4, -2, 3, 5]))); nexthp = time.time() + rnd.uniform(40, 80)
            note('HP change', req('PATCH', '/api/collections/play/records/' + p['play'], {'state': {'hp': hp, 'temp': 0}}, p['tok']))
        if nextnote and time.time() > nextnote:
            nextnote = time.time() + rnd.uniform(.5, 1.5) * NOTE_EVERY
            note('note write', req('POST', '/api/collections/notes/records', {'character': p['char'], 'author': uid_of(p['tok']), 'scope': 'own', 'kind': 'story', 'text': 'Night note ' + w(40), 'at': int(time.time() * 1000)}, p['tok']))
        if sync_at and time.time() > sync_at:
            sync_at = None; t0 = time.time(); r = req('GET', '/api/ddb/900000003', t=p['tok']); n = 0
            while r[0] == 429 and n < 12:
                with lock: cur[0].busy['sync (ticket)'] += 1
                m = re.search(r'turn in (\d+) s', str((r[1] or {}).get('message', ''))); time.sleep((int(m.group(1)) if m else 10) + rnd.random() * 0.5)
                n += 1; r = req('GET', '/api/ddb/900000003', t=p['tok'])
            if r[0] == 200: r = req('PATCH', '/api/collections/characters/records/' + p['char'], {'data': SHEET}, p['tok'])
            note('sync (whole, with waits)', (r[0], r[1], time.time() - t0), busy=(429,))
        time.sleep(rnd.uniform(20, 40))
def dm(t, i):
    rnd = random.Random(t['id']); hp = {}; time.sleep(rnd.uniform(0, 10))
    note('fight open', req('GET', '/api/foes/fight?table=' + t['id'], t=t['dm'])); nextturn = time.time() + rnd.uniform(5, 30); rnd_no = 1
    while not stop[0]:
        c = rnd.choice(['g1aa', 'g2aa', 'g3aa', 'g4aa', 'o1aaa']); hp[c] = rnd.randint(0, 59 if c == 'o1aaa' else 7)
        note('fight save', req('POST', '/api/foes/fight', {'table': t['id'], 'fight': fight(hp)}, t['dm']))
        if time.time() > nextturn:
            rows = [{'n': f'Hero {i}-{k}', 't': rnd.randint(1, 25), 'c': p['char']} for k, p in enumerate(t['players'])] + [{'n': 'Goblins', 't': 12}, {'n': 'Ogre', 't': 6, 'b': rnd.random() < .5}]
            note('turn order', req('POST', '/api/tables/turns', {'table': t['id'], 'turns': {'since': int(time.time() * 1000) - 60000, 'round': rnd_no, 'cur': rnd.randrange(len(rows)), 'list': rows}}, t['dm']))
            rnd_no = rnd_no % 50 + 1; nextturn = time.time() + rnd.uniform(25, 35)
        time.sleep(rnd.uniform(5, 11))
def start(i):
    t = tables[i]
    # the subscriptions the pages make since #110 (12 Nov): the DM screen hears its bestiary on dt/foes/<user> instead of
    # foe_types/*, and a sheet hears its own notes on dt/notes/<character> (web/dm-foes.js, web/sheet-boot.js liveNotes)
    threading.Thread(target=live, args=(t['dm'], ['roll_feeds/' + t['feed'], 'roll_feeds/' + t['dm_feed'], 'foe_fights/' + t['fight'], 'dt/foes/' + uid_of(t['dm'])], 'dm'), daemon=True).start()
    threading.Thread(target=dm, args=(t, i), daemon=True).start()
    for k, p in enumerate(t['players']):
        threading.Thread(target=live, args=(p['tok'], ['roll_feeds/' + t['feed'], 'tables/' + t['id'], 'play/' + p['play'], 'dt/notes/' + p['char']], 'p' + str(k)), daemon=True).start()
        threading.Thread(target=player, args=(t, p, k, (i * 5 + k) % 10 == 3), daemon=True).start()

running, began = 0, time.time()
for n in steps:
    st = Stage(f'{n} tables'); st.cpu0, st.t0 = cpu(), time.time(); st.peak = rss()
    with lock: done.append(cur[0]); cur[0] = st
    while running < n: start(running); running += 1
    print(f'{n} tables ({n * 6} screens) for {STEP:.0f} s …', flush=True); time.sleep(STEP); st.cpu1, st.t1 = cpu(), time.time()
# everyone rolls initiative: all in the same instant, then (INIT_SPREAD="0,3") started over 3 s, as a table really does
def initroll(t, p, k, over):
    time.sleep(random.uniform(0, over)); roll(t, p, k, 'Initiative')
for over in [float(x) for x in os.environ.get('INIT_SPREAD', '0,3').split(',')]:
    st = Stage(f'initiative: {running * 5} rolls ' + ('in the same instant' if not over else f'within {over:.0f} s')); st.cpu0, st.t0 = cpu(), time.time(); st.peak = rss()
    with lock: done.append(cur[0]); cur[0] = st
    ini = [threading.Thread(target=initroll, args=(t, p, k, over)) for t in tables[:running] for k, p in enumerate(t['players'])]
    for x in ini: x.start()
    for x in ini: x.join()
    time.sleep(10); st.cpu1, st.t1 = cpu(), time.time()
with lock: done.append(cur[0]); cur[0] = Stage('end')
stop[0] = True
for s in sockets:
    try: s.close()
    except Exception: pass

q = lambda a, f: sorted(a)[min(len(a) - 1, int(len(a) * f))] if a else 0
print(f'\n{running} tables, PocketBase pid {PID}, stand-in D&D Beyond {DELAY:.0f} s, {time.time() - began:.0f} s in all')
for st in done[1:]:
    print(f'\n## {st.name}: peak memory {st.peak} MB, CPU {(st.cpu1 - st.cpu0) / (st.t1 - st.t0):.2f} cores on average, {st.live} new live connections')
    print('| request | answered | half within | 95 % within | slowest | busy |')
    print('|---|---|---|---|---|---|')
    for k in sorted(set(st.t) | set(st.busy)):
        a = st.t.get(k, [])
        print(f'| {k} | {len(a)} | {q(a, .5):.2f} s | {q(a, .95):.2f} s | {max(a or [0]):.2f} s | {st.busy.get(k, 0)} |')
    print('errors:', dict(st.err) or 'none')

# RESULTS (11 Nov 2026, staging 46d593e; 50 tables = 300 screens; stand-in D&D Beyond 1 s; a 2-core machine, 8 GB):
# A. PocketBase on both cores (GOMAXPROCS=2, GOMEMLIMIT=768MiB) like live, the load generator sharing them:
#   10 tables: 0.03 cores, peak 73 MB · 25: 0.08 cores, 85 MB · 50: 0.17 cores, 98 MB. Every kind of request: 95 %
#   within 0.02 s (fight saves 0.01 s, a shared roll reaches the others live within 0.01 s); no busy, no errors.
#   Initiative, 250 rolls in the same instant: 218–230 answered "busy" (ROLL_AT_ONCE 24; the sheet rolls them on the
#   device, not shared); peak 186–262 MB. Within 3 s: all shared, 95 % within 0.07 s. Within 10 s: 0.02 s.
# B. PocketBase on 1 core (GOMAXPROCS=1), the generator on the other (worst case):
#   50 tables: 0.18 cores, peak 94 MB, 95 % within 0.02 s. Initiative in the same instant: all 250 shared, but 95 %
#   within 1.8 s; within 3 s: 95 % within 0.19 s. No errors anywhere.
# RESULTS (12 Nov 2026, staging 8f87a21: the Go hooks of #88 and the notes topic of #110; same machine and pinning as A
# above; the subscriptions as today's pages make them):
#   10 tables: 0.03 cores, peak 78 MB · 25: 0.07 cores, 82 MB · 50: 0.15 cores, 99 MB. Every kind of request: 95 %
#   within 0.01 s; no busy, no errors. Initiative in the same instant: 213 of 250 "busy" (ROLL_AT_ONCE), peak 167 MB;
#   within 3 s: all shared, 95 % within 0.02 s.
#   With NOTE_EVERY=120 (every player writes a note about every 2 minutes; 311 notes in 3 minutes at 50 tables):
#   0.18 cores, peak 100 MB; each note made exactly one reload on its own sheet, 95 % within 0.02 s; no errors.
