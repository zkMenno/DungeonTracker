#!/usr/bin/env python3
# Stress test (#217): 1,000 → 10,000 players online at once, a realistic mix, on a TEMPORARY copy of the server.
# Never staging or live: the target must be a private-network or loopback IP address (checked below), and the script
# makes thousands of invented accounts there. Not part of tools/test.sh; run by hand, two machines:
#   target     dnd's container like live (2 CPUs, 1 GB, GOMEMLIMIT 768MiB), pointed at this script's stand-in
#              D&D Beyond (DDB_URL=http://<generator>:8097), plus `stress-mix.py sampler` beside it (CPU, memory,
#              connections of the container, read from its cgroup; served on the private network)
#   generator  this script: one process per core, each holding its share of the players' live connections (asyncio)
# What a player is: one open sheet = one character, connected live like the page (its play record, its notes ping
# dt/notes/<character>, and at a table the table feed and turn order). 30 % of characters sit at code tables of 5
# (each table also has a DM screen: both feeds, the fight, the bestiary ping). Per character per minute (MIX):
#   evening  0.5 rolls (at a table shared, then the feed read), 0.2 HP saves, 0.05 notes, 0.05 home-list opens,
#            0.005 syncs (D&D Beyond read through the stand-in, then a ~90 KB sheet save; "busy" tickets retried
#            like busyRetry in web/sw-register.js); a DM saves the fight once a minute, the turn order every 2 minutes
#   night    4× the rolls and 5× the HP saves; DMs run fights (a save every 5–11 s, turn order every 25–35 s)
#   map      the evening with every table on map mode's shared board (19 Nov): players open it with its map, move
#            tokens 3 times a minute (the DM 6), undo now and then; how fast a move reaches the table is timed live
# Arriving players open their sheet (character, play, notes) spread over the first RAMP seconds of a step; earlier
# players keep playing. Each step is held HOLD seconds (300). Per step: answers per kind of request (half within,
# 95 % within, slowest), "busy" answers, errors, live connections and drops, how long a shared roll takes to reach
# the table live, and from the sampler: memory (anon = the Go heap and stacks; cgroup = with SQLite's file cache),
# CPU in cores, open connections, out-of-memory kills, container restarts.
#
# Each invented account sends its own made-up address (X-Forwarded-For, trusted by setup in the throwaway database only),
# so per-address limits (map pictures, sign-in) act as they would with real players.
# Commands (the run sheet with the exact server steps is in DungeonTracker #217):
#   on the target:    python3 stress-mix.py nomfa <pb_data dir>        (throwaway database: superuser without mailed code)
#                     python3 stress-mix.py sampler <container> <bind ip:port> [app port, 3000]
#   on the generator: B=http://<target ip>:3000 python3 stress-mix.py setup 10000
#                     B=… SAMPLER=http://<target ip>:9100 python3 stress-mix.py run 1000,2500,5000,7500,10000 evening
#                     B=… SAMPLER=… python3 stress-mix.py burst sync|roll|hp|note|home|connect|board|move 2000   (all at once)
# Env: B (target), SAMPLER, STANDIN (bind address of the stand-in D&D Beyond, default 0.0.0.0:8097), DELAY (stand-in
# answer time, 1 s), HOLD (300), RAMP (60), PROCS (cores), STATE (/root/stress-state.json), OUT (/root/stress-<cmd>.json).
import asyncio, json, os, sys, time, random, re, math, ipaddress, urllib.parse, collections, threading, subprocess
import multiprocessing as mp
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
B = os.environ.get('B', 'http://127.0.0.1:8096').rstrip('/')
STATE = os.environ.get('STATE', '/root/stress-state.json')
HOLD, RAMP, DELAY = float(os.environ.get('HOLD', '300')), float(os.environ.get('RAMP', '60')), float(os.environ.get('DELAY', '1'))
PROCS = int(os.environ.get('PROCS', str(os.cpu_count() or 2)))
SU_LOGIN = {'identity': 'admin@example.test', 'password': 'TestPass-12345'}   # the invented superuser (as tools/devserver.sh)
PW = 'Passw0rd-xx'
MIX = {'evening': {'roll': .5, 'hp': .2, 'note': .05, 'home': .05, 'sync': .005, 'dm_fight': 1, 'dm_turn': .5, 'dm_roll': .5},
       'night':   {'roll': 2, 'hp': 1, 'note': .05, 'home': .05, 'sync': .005, 'dm_fight': 7.5, 'dm_turn': 2, 'dm_roll': 2},
       # map mode (19 Nov): the evening, with every table on the shared board exploring (no turn order, so anyone moves
       # any token anywhere): each player at a table moves a token 3 times a minute, the DM 6, and an undo now and then
       'map':     {'roll': .5, 'hp': .2, 'note': .05, 'home': .05, 'sync': .005, 'dm_fight': 1, 'dm_turn': 0, 'dm_roll': .5,
                   'move': 3, 'undo': .1, 'dm_move': 6}}
MAP_JPG = os.path.join(HERE, 'fixtures', 'portrait-photo.jpg')   # a 0.3 MB photo stands in for a battle map
def multipart(data, name='map.jpg'):
    k = 'stressboundary' + str(random.randrange(10 ** 9))
    return (f'--{k}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/jpeg\r\n\r\n'.encode()
            + data + f'\r\n--{k}--\r\n'.encode(), 'multipart/form-data; boundary=' + k)
def tick_x(): return int(time.time() * 10) % 1000 - 500   # a move's x carries its send time (0.1 s steps, 100 s round)
def tick_age(x): return ((int(time.time() * 10) % 1000 - 500) - x) % 1000 / 10

def guard(url):   # only a private or loopback IP address: never a name (staging, live), never a public address
    h = urllib.parse.urlparse(url).hostname or ''
    try: ip = ipaddress.ip_address(h)
    except ValueError: sys.exit(f'refused: {url} is a name; give the target\'s private IP address')
    if not (ip.is_private or ip.is_loopback) or h == '2.31.47.59': sys.exit(f'refused: {h} is not a private address')
    if os.environ.get('LOOPBACK_ONLY') == '1' and not ip.is_loopback: sys.exit(f'refused: {h} is not loopback (LOOPBACK_ONLY, on the live server)')

# ── stand-in D&D Beyond: every character answers with the saved 1 MB test character after DELAY s (as load-sync.py)
def standin():
    fix = open(os.path.join(HERE, 'fixtures/ddb/900000003.json'), 'rb').read()
    class H(BaseHTTPRequestHandler):
        def do_GET(self):   # the asked-for id written into the answer (9 digits, like the saved one): one account holds 4
            m = re.search(r'(\d{9})(?!.*\d)', self.path); b = fix.replace(b'900000003', m.group(1).encode()) if m else fix
            time.sleep(DELAY); self.send_response(200); self.send_header('content-type', 'application/json')
            self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
        def log_message(self, *a): pass
    host, port = os.environ.get('STANDIN', '0.0.0.0:8097').rsplit(':', 1)
    ThreadingHTTPServer.daemon_threads = True; ThreadingHTTPServer.request_queue_size = 2048
    threading.Thread(target=ThreadingHTTPServer((host, int(port)), H).serve_forever, daemon=True).start()

# ── target side ──────────────────────────────────────────────────────────────
def nomfa(d):   # throwaway database only: the superuser signs in with the password alone (as load-night.py nomfa)
    import sqlite3; db = sqlite3.connect(os.path.join(d, 'data.db'))
    o = json.loads(db.execute("SELECT options FROM _collections WHERE name = '_superusers'").fetchone()[0])
    o['mfa']['enabled'] = False; db.execute("UPDATE _collections SET options = ? WHERE name = '_superusers'", (json.dumps(o),)); db.commit()
    print('superuser MFA off in', d, '(start the container again)')

def sampler(name, bind, port='3000'):   # GET / → the container's numbers now, read from its cgroup (cgroup v2, docker); port: the app's
    def insp():
        o = json.loads(subprocess.check_output(['docker', 'inspect', name]))[0]
        return o['Id'], o['State'].get('Pid', 0), o.get('RestartCount', 0), o['State'].get('Running', False)
    def read():
        cid, pid, restarts, running = insp(); cg = os.environ.get('CGROOT', '/sys/fs/cgroup/system.slice') + f'/docker-{cid}.scope'
        if not os.path.isdir(cg): cg = f'/sys/fs/cgroup/docker/{cid}'   # Docker's cgroupfs driver instead of systemd's
        st = dict(l.split() for l in open(cg + '/memory.stat')); ev = dict(l.split() for l in open(cg + '/memory.events'))
        cpu = int(dict(l.split() for l in open(cg + '/cpu.stat'))['usage_usec'])
        conns = subprocess.run(f"ss -Htn state established '( sport = :{port} )' | wc -l", shell=True, capture_output=True, text=True).stdout.strip()
        return {'t': time.time(), 'cg_mb': int(open(cg + '/memory.current').read()) >> 20, 'anon_mb': int(st['anon']) >> 20,
                'cpu_s': cpu / 1e6, 'oom_kill': int(ev.get('oom_kill', 0)), 'pid': pid, 'restarts': restarts, 'running': running, 'conns': int(conns or 0)}
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            try: b = json.dumps(read()).encode(); self.send_response(200)
            except Exception as e: b = json.dumps({'t': time.time(), 'error': str(e)[:200]}).encode(); self.send_response(200)
            self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b)
        def log_message(self, *a): pass
    host, port = bind.rsplit(':', 1); print(json.dumps(read())); print('sampler on', bind, flush=True)
    ThreadingHTTPServer((host, int(port)), H).serve_forever()

# ── generator side: a small HTTP/1.1 client on asyncio (standard library only: the test runs with `python3 -I` on a
# server where nothing is installed). Keep-alive pool per process; chunked bodies (Go streams large answers that way).
def fake_ip(tok):   # each invented account its own address, as real players have (setup trusts X-Forwarded-For in the
    import zlib       # throwaway database only), so per-address limits (pictures, sign-in) act as they would live
    h = zlib.crc32(tok.encode()); return f'10.{h >> 16 & 255}.{h >> 8 & 255}.{h & 255 or 1}'
class Http:
    def __init__(s, size):
        u = urllib.parse.urlparse(B); s.host, s.port = u.hostname, u.port or 80; s.free = []; s.sem = asyncio.Semaphore(size)
    async def head(s, r):   # status and headers of one answer
        line = await r.readline()
        if not line: raise ConnectionError('closed')
        st = int(line.split()[1]); h = {}
        while True:
            l = await r.readline()
            if l in (b'\r\n', b'\n', b''): return st, h
            k, _, v = l.decode('latin-1').partition(':'); h[k.strip().lower()] = v.strip()
    async def body(s, r, h, discard=False):   # discard: read and drop (pictures), so 1,500 at once don't sit in memory
        if discard and 'content-length' in h:
            n = int(h['content-length'])
            while n: n -= len(await r.readexactly(min(n, 65536)))
            return b''
        if 'content-length' in h: return await r.readexactly(int(h['content-length']))
        if 'chunked' in h.get('transfer-encoding', ''):
            out = b''
            while True:
                n = int((await r.readline()).split(b';')[0], 16)
                if n == 0: await r.readline(); return out
                x = await r.readexactly(n); await r.readline()
                if not discard: out += x
        return await r.read()
    def send(s, w, m, p, body, tok, extra=''):   # body: JSON, or (bytes, content type) for an upload
        if isinstance(body, tuple): b, ct = body
        else: b, ct = (json.dumps(body).encode() if body is not None else b''), 'application/json'
        w.write((f'{m} {p} HTTP/1.1\r\nHost: {s.host}:{s.port}\r\nContent-Length: {len(b)}\r\n' + (f'Content-Type: {ct}\r\n' if b else '')
                 + (f'Authorization: {tok}\r\nX-Forwarded-For: {fake_ip(tok)}\r\n' if tok else '') + extra + '\r\n').encode() + b)
    async def call(s, m, p, body, tok, discard=False):
        r, w = s.free.pop() if s.free else await asyncio.open_connection(s.host, s.port)
        try:
            s.send(w, m, p, body, tok); await w.drain(); st, h = await s.head(r); d = b'' if st in (204, 304) else await s.body(r, h, discard)
        except BaseException: w.close(); raise
        if h.get('connection', '').lower() == 'close': w.close()
        else: s.free.append((r, w))
        return st, d
    async def close(s):
        for _, w in s.free: w.close()
async def req(s, m, p, body=None, tok=None, timeout=120, discard=False):
    t0 = time.time()
    try:
        async with s.sem: st, txt = await asyncio.wait_for(s.call(m, p, body, tok, discard), timeout)
        try: d = json.loads(txt or b'null')
        except Exception: d = {'message': txt[:80].decode(errors='replace')}
        return st, d, time.time() - t0
    except asyncio.CancelledError: raise
    except Exception as e:
        return 0, {'message': type(e).__name__ + ' ' + str(e)[:60]}, time.time() - t0
async def stream(tok=None):   # the page's live connection: yields (event, data) as they arrive; tok: whose (its address)
    u = urllib.parse.urlparse(B); r, w = await asyncio.wait_for(asyncio.open_connection(u.hostname, u.port or 80), 30)
    try:
        w.write((f'GET /api/realtime HTTP/1.1\r\nHost: {u.hostname}:{u.port}\r\nAccept: text/event-stream\r\n'
                 + (f'X-Forwarded-For: {fake_ip(tok)}\r\n' if tok else '') + '\r\n').encode()); await w.drain()
        h = Http.__new__(Http); st, hd = await asyncio.wait_for(Http.head(h, r), 30)
        if st != 200: raise ConnectionError(f'HTTP {st}')
        chunked = 'chunked' in hd.get('transfer-encoding', ''); buf = b''; ev = data = None
        while True:
            if chunked:
                n = int((await r.readline()).split(b';')[0], 16)
                if n == 0: return
                buf += await r.readexactly(n); await r.readline()
            else:
                x = await r.read(65536)
                if not x: return
                buf += x
            while b'\n' in buf:
                line, buf = buf.split(b'\n', 1); line = line.decode(errors='replace').rstrip('\r')
                if line.startswith('event:'): ev = line[6:].strip()
                elif line.startswith('data:'): data = line[5:].strip()
                elif line == '' and ev: yield ev, data; ev = data = None
    finally: w.close()
def must(r, what):
    if r[0] != 200: raise SystemExit(f'{what} failed: {r[0]} {r[1]}')
    return r[1]
def sheet(name, seed):   # a ~90 KB sheet like a real one (spells and items): what a sync saves
    rnd = random.Random(seed); w = lambda n: ''.join(rnd.choice('abcdefghijklmnopqrstuvwxyz ') for _ in range(n))
    return {'id': 900000003, 'name': name, 'spells': [{'name': w(12), 'desc': w(300), 'lvl': i % 9} for i in range(200)], 'items': [{'n': w(10), 'q': i} for i in range(300)]}
SHEET = sheet('Hero', 1)
def fight(hp=None):   # the DM screen's stored fight: 4 goblins and an ogre (as load-night.py)
    hp = hp or {}
    types = {'gob1': {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}]},
             'ogr1': {'id': 'ogr1', 'name': 'Ogre', 'ac': 11, 'hp': 59, 'ib': -1, 'atk': [{'n': 'Greatclub', 'hit': 6, 'dmg': '2d8+4'}]}}
    copies = [{'id': f'g{i}aa', 't': 'gob1', 'name': f'Goblin {i}', 'max': 7, 'hp': hp.get(f'g{i}aa', 7)} for i in range(1, 5)]
    copies.append({'id': 'o1aaa', 't': 'ogr1', 'name': 'Ogre', 'max': 59, 'hp': hp.get('o1aaa', 59)})
    return {'types': types, 'copies': copies, 'num': {'gob1': 4, 'ogr1': 1}, 'init': {'goblin': [c['id'] for c in copies[:4]]}}
HOME_F = urllib.parse.quote('id,collectionId,name,owner,handle,campaign,visibility,verified,ddb_id,updated,pinned,archived,sort,portrait,data.race.name,data.classes,data.campaign,data.avatar')
async def board_open(s, t, tok):   # what opening the board costs: the board, its map list, a file token, the phone-size map
    t1 = time.time()
    x = await asyncio.gather(req(s, 'POST', '/api/board/open', {'table': t['id']}, tok, timeout=300),
                             req(s, 'GET', '/api/collections/board_maps/records?filter=' + urllib.parse.quote(f"board='{t['board']}'"), tok=tok, timeout=300),
                             req(s, 'POST', '/api/files/token', None, tok, timeout=300))
    st = max(y[0] for y in x)
    if st == 200 and t.get('small'):
        st = (await req(s, 'GET', f"/api/files/board_maps/{t['map']}/{t['small']}?thumb=&token={(x[2][1] or {}).get('token', '')}", timeout=300, discard=True))[0]
    return st, x[0][1], time.time() - t1
def at_table(i): return i % 50 < 15   # in every block of 50 characters 15 sit at 3 tables: 30 % for any step that's a multiple of 50

# ── setup: invented accounts (4 characters each), characters with a play record, tables with a DM and a fight ──
async def setup(n):
    standin()   # the target reads characters from it while they're added (DDB_URL)
    n = math.ceil(n / 50) * 50; A = max(5, math.ceil(n / 4)); T = n // 50 * 3
    s = Http(64); sem = asyncio.Semaphore(32)
    su = must(await req(s, 'POST', '/api/collections/_superusers/auth-with-password', SU_LOGIN), 'superuser (run nomfa first?)')['token']
    must(await req(s, 'PATCH', '/api/settings', {'rateLimits': {'enabled': False},   # PocketBase's own limits off; per-account
                                                 'trustedProxy': {'headers': ['X-Forwarded-For'], 'useLeftmostIP': True}}, su), 'test settings')   # addresses
    async def account(e):   # made by the superuser (no sign-up by request since #45), signed in by "impersonate": newer
        async with sem:      # builds hand out no session for a plain password sign-in (AppInfra README, 17 Nov)
            u = must(await req(s, 'POST', '/api/collections/users/records', {'email': e, 'password': PW, 'passwordConfirm': PW, 'verified': True}, su), 'account ' + e)
            d = must(await req(s, 'POST', f"/api/collections/users/impersonate/{u['id']}", {'duration': 172800}, su), 'impersonate ' + e)
            return {'tok': d['token'], 'uid': u['id']}
    t0 = time.time()
    accs = await asyncio.gather(*[account(f'stress{a}@example.test') for a in range(A)]); print(f'{A} accounts in {time.time() - t0:.0f} s', flush=True)
    dms = await asyncio.gather(*[account(f'stress-dm{t}@example.test') for t in range(T)]); print(f'{T} DM accounts', flush=True)
    async def character(i):
        a = accs[i % A]
        async with sem:   # adding a character reads D&D Beyond (the stand-in): a "busy" ticket waits its turn, as the page does
            for _ in range(30):
                r = await req(s, 'POST', '/api/collections/characters/records', {'ddb_id': 910000000 + i, 'owner': a['uid'], 'data': {'id': 910000000 + i, 'name': f'Hero {i}'}, 'visibility': 'private'}, a['tok'])
                if r[0] != 429: break
                m = re.search(r'turn in (\d+) s', str((r[1] or {}).get('message', ''))); await asyncio.sleep((int(m.group(1)) if m else 5) + random.random())
            c = must(r, f'character {i}')
            p = must(await req(s, 'POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 30, 'temp': 0}}, a['tok']), f'play {i}')
        return {'acc': i % A, 'ddb': 910000000 + i, 'id': c['id'], 'play': p['id'], 'table': None}
    chars = []
    for k in range(0, n, 500):
        chars += await asyncio.gather(*[character(i) for i in range(k, min(n, k + 500))]); print(f'  {len(chars)} characters, {time.time() - t0:.0f} s', flush=True)
    async def table(t):
        d = dms[t]; members = [i for i in range(n) if at_table(i) and (i // 50) * 3 + (i % 50) // 5 == t]
        async with sem:
            x = must(await req(s, 'POST', '/api/tables', {'name': f'Stress {t}', 'dm': True}, d['tok']), 'table')
            tid, code = x['table']['id'], x['code']
            f = must(await req(s, 'POST', '/api/foes/fight', {'table': tid, 'fight': fight()}, d['tok']), 'fight')
            for i in members:
                c = chars[i]; must(await req(s, 'POST', '/api/tables/join', {'code': code, 'character': c['id']}, accs[c['acc']]['tok']), 'join'); c['table'] = t
            mine = [y for y in must(await req(s, 'GET', '/api/tables', tok=d['tok']), 'tables')['tables'] if y['id'] == tid][0]
            dmfeed = mine.get('dm_feed') or must(await req(s, 'GET', f"/api/collections/roll_feeds/records?filter=" + urllib.parse.quote(f"table='{tid}'&&audience='dm'"), tok=su), 'dm feed')['items'][0]['id']
            board = await map_board(tid, d['tok'], [chars[i]['id'] for i in members])
        return {'id': tid, 'feed': mine['feed'], 'dm_feed': dmfeed, 'fight': f['id'], 'tok': d['tok'], 'uid': d['uid'], 'first': members[0], **board}
    jpg = open(MAP_JPG, 'rb').read(); one_pic = asyncio.Semaphore(1)
    async def map_board(tid, tok, members):   # map mode: the table's board, one map picture, the party and the fight on it
        r = await req(s, 'POST', '/api/board/open', {'table': tid}, tok)
        if r[0] == 404 and 'notThere' not in str(r[1]): return {'board': None}   # a build before map mode
        bid = must(r, 'board open')['board']['id']
        async with one_pic:   # the server makes one picture at a time (server/portrait.go) and turns the rest away
            for _ in range(60):
                r = await req(s, 'POST', f'/api/board/map/{tid}', multipart(jpg), tok, timeout=300)
                if r[0] not in (429, 503): break
                await asyncio.sleep(0.3)
        mp_ = must(r, 'map upload')
        place = [{'k': 'c', 'id': c, 'x': 2 + j, 'y': 2} for j, c in enumerate(members)] + [{'k': 'f', 'id': f, 'x': 10 + j, 'y': 8} for j, f in enumerate(['g1aa', 'g2aa', 'g3aa', 'g4aa', 'o1aaa'])]
        must(await req(s, 'POST', '/api/board/layout', {'table': tid, 'place': place}, tok), 'board layout')
        small = must(await req(s, 'GET', f'/api/collections/board_maps/records/{mp_["id"]}', tok=tok), 'map record').get('small', '')
        return {'board': bid, 'map': mp_['id'], 'small': small, 'tokens': [x['id'] for x in place]}
    tables = await asyncio.gather(*[table(t) for t in range(T)])
    await s.close()
    json.dump({'accs': accs, 'chars': chars, 'tables': tables}, open(STATE, 'w'))
    print(f'set up {n} characters on {A} accounts, {T} tables (+{T} DMs), {time.time() - t0:.0f} s')

# ── run: one worker process per core ─────────────────────────────────────────
class Stats:
    def __init__(s): s.t = collections.defaultdict(list); s.busy = collections.Counter(); s.err = collections.Counter(); s.drops = 0; s.live = 0
def worker(w, steps, t0, mix, q, endv):   # endv: shared end time; a stop moves it to now and the steps so far still report
    st = json.load(open(STATE)); accs, chars, tables = st['accs'], st['chars'], st['tables']; R = MIX[mix]
    stats = [Stats() for _ in steps]; live = [0]
    over = lambda: time.time() >= endv.value
    def step_now(): return max(0, min(len(steps) - 1, int((time.time() - t0) // HOLD)))
    def note(kind, r, busy=(503,)):
        x = stats[step_now()]
        if r[0] in (200, 204): x.t[kind].append(r[2])
        elif r[0] in busy: x.busy[kind] += 1
        else: x.err[f"{kind} {r[0]} {str((r[1] or {}).get('message', ''))[:50]}"] += 1
    async def main():
        rs = Http(400); keep = set()   # live-connection tasks: held here, or asyncio may drop them while they wait
        async def connect(tok, subs, me):   # the page's live connection: PB_CONNECT, the subscriptions; reconnects like the SDK
            first = True; seen = {}
            while not over():
                up = False
                try:
                    async for ev, data in stream(tok):
                                if ev == 'PB_CONNECT':
                                    x = await req(rs, 'POST', '/api/realtime', {'clientId': json.loads(data)['clientId'], 'subscriptions': subs}, tok)
                                    note('live connect' if first else 'live reconnect', x); first = False
                                    if x[0] == 204 or x[0] == 200: up = True; live[0] += 1
                                elif ev.startswith('dt/notes/'):   # #110 ping: the sheet loads its own notes again
                                    ch = ev[len('dt/notes/'):]
                                    note('notes reload (ping)', await req(rs, 'GET', '/api/collections/notes/records?perPage=200&filter=' + urllib.parse.quote(f"character='{ch}'&&scope='own'"), tok=tok))
                                elif ev.startswith('boards/') and me:   # a moved token's x carries when it was sent
                                    try: toks = {k['id']: k['x'] for k in json.loads(data)['record']['tokens']}
                                    except Exception: toks = {}
                                    for k, x in toks.items():
                                        if seen.get(k) not in (None, x):   # over 5 s is an undo putting an old place back, not a delay
                                            if tick_age(x) < 5: stats[step_now()].t['move reaches the table live'].append(tick_age(x))
                                    seen.update(toks)
                                elif ev.startswith('roll_feeds') and me:
                                    try: rolls = json.loads(data)['record']['rolls']
                                    except Exception: rolls = []
                                    lab = max(rolls, key=lambda x: x.get('at', 0)).get('l', '') if rolls else ''
                                    m = re.match(r'^Stress ([\d.]+) (\S+)$', lab or '')
                                    if m and m.group(2) != me: stats[step_now()].t['roll reaches the table live'].append(time.time() - float(m.group(1)))
                except asyncio.CancelledError: raise
                except Exception as e:
                    if not over(): stats[step_now()].err[f'live {type(e).__name__}'] += 1
                if up: live[0] -= 1
                if over(): return
                stats[step_now()].drops += 1; await asyncio.sleep(random.uniform(1, 5))
        async def sync(c, a):
            t1 = time.time(); r = await req(rs, 'GET', f"/api/ddb/{c['ddb']}", tok=a['tok']); n = 0
            while r[0] == 429 and n < 12:
                stats[step_now()].busy['sync (ticket)'] += 1
                m = re.search(r'turn in (\d+) s', str((r[1] or {}).get('message', ''))); await asyncio.sleep((int(m.group(1)) if m else 10) + random.random() / 2)
                n += 1; r = await req(rs, 'GET', f"/api/ddb/{c['ddb']}", tok=a['tok'])
            if r[0] == 200: r = await req(rs, 'PATCH', '/api/collections/characters/records/' + c['id'], {'data': dict(SHEET, id=c['ddb'])}, a['tok'])
            note('sync (whole, with waits)', (r[0], r[1], time.time() - t1), busy=(429,))
        async def player(i, delay):
            await asyncio.sleep(delay); c = chars[i]; a = accs[c['acc']]; tok = a['tok']; me = f'c{i}'; t = tables[c['table']] if c['table'] is not None else None
            subs = ['play/' + c['play'], 'dt/notes/' + c['id']] + (['roll_feeds/' + t['feed'], 'tables/' + t['id']] if t else [])
            board = bool(t and t.get('board') and R.get('move'))   # map mix: this player has the table's board open
            if board: subs.append('boards/' + t['board'])
            keep.add(asyncio.create_task(connect(tok, subs, me if t and i == t['first'] else '')))   # one listener per table times the rolls
            x = await asyncio.gather(req(rs, 'GET', '/api/collections/characters/records/' + c['id'], tok=tok),
                                     req(rs, 'GET', '/api/collections/play/records?filter=' + urllib.parse.quote(f"character='{c['id']}'"), tok=tok),
                                     req(rs, 'GET', '/api/collections/notes/records?perPage=200&filter=' + urllib.parse.quote(f"character='{c['id']}'&&scope='own'"), tok=tok))
            note('sheet open', (max(y[0] for y in x), x[0][1], max(y[2] for y in x)))
            if board: note('board open (with its map)', await board_open(rs, t, tok))
            rnd = random.Random(i); kinds = ['roll', 'hp', 'note', 'home', 'sync'] + (['move', 'undo'] if board else []); rate = sum(R[k] for k in kinds); hp = 30
            while True:
                await asyncio.sleep(rnd.expovariate(rate / 60)); k = rnd.choices(kinds, [R[k] for k in kinds])[0]
                if over(): return
                if k == 'roll':
                    if t:
                        r = await req(rs, 'POST', '/api/roll', {'dice': [{'n': 1, 's': 20}], 'mod': 3, 'kind': 'check', 'label': f'Stress {time.time():.3f} {me}', 'table': t['id'], 'character': c['id'], 'to': 'table'}, tok)
                        note('roll (table)', r)
                        if r[0] == 200: note('feed read', await req(rs, 'GET', '/api/tables?character=' + c['id'], tok=tok))
                    else: note('roll (own)', await req(rs, 'POST', '/api/roll', {'dice': [{'n': 1, 's': 20}], 'mod': 3, 'kind': 'check', 'label': 'Check', 'character': c['id']}, tok))
                elif k == 'hp':
                    hp = max(0, min(30, hp + rnd.choice([-7, -4, -2, 3, 5])))
                    note('HP save', await req(rs, 'PATCH', '/api/collections/play/records/' + c['play'], {'state': {'hp': hp, 'temp': 0}}, tok))
                elif k == 'note':
                    note('note write', await req(rs, 'POST', '/api/collections/notes/records', {'character': c['id'], 'author': a['uid'], 'scope': 'own', 'kind': 'story', 'text': 'Stress note ' + str(rnd.random()), 'at': int(time.time() * 1000)}, tok))
                elif k == 'home':
                    note('home list', await req(rs, 'GET', '/api/collections/characters/records?perPage=1000&skipTotal=1&sort=name&fields=' + HOME_F + '&filter=' + urllib.parse.quote(f"owner='{a['uid']}'"), tok=tok))   # web/index.js loadLists
                elif k == 'move': note('token move', await req(rs, 'POST', '/api/board/move', {'table': t['id'], 'id': rnd.choice([c['id']] * 3 + t['tokens']), 'x': tick_x(), 'y': rnd.randint(0, 20)}, tok))
                elif k == 'undo': note('undo', await req(rs, 'POST', '/api/board/undo', {'table': t['id']}, tok))
                else: await sync(c, a)
        async def dm(ti, delay):
            await asyncio.sleep(delay); t = tables[ti]; tok = t['tok']; rnd = random.Random(t['id']); hp = {}; rno = 1
            board = bool(t.get('board') and R.get('dm_move'))
            keep.add(asyncio.create_task(connect(tok, ['roll_feeds/' + t['feed'], 'roll_feeds/' + t['dm_feed'], 'foe_fights/' + t['fight'], 'dt/foes/' + t['uid']] + (['boards/' + t['board']] if board else []), '')))
            note('DM screen open', await req(rs, 'GET', '/api/foes/fight?table=' + t['id'], tok=tok))
            if board: note('board open (with its map)', await board_open(rs, t, tok))
            kinds = ['dm_fight', 'dm_turn', 'dm_roll'] + (['dm_move'] if board else []); rate = sum(R[k] for k in kinds)
            while True:
                await asyncio.sleep(rnd.expovariate(rate / 60)); k = rnd.choices(kinds, [R[k] for k in kinds])[0]
                if over(): return
                if k == 'dm_fight':
                    cc = rnd.choice(['g1aa', 'g2aa', 'g3aa', 'g4aa', 'o1aaa']); hp[cc] = rnd.randint(0, 59 if cc == 'o1aaa' else 7)
                    note('fight save (DM)', await req(rs, 'POST', '/api/foes/fight', {'table': t['id'], 'fight': fight(hp)}, tok))
                elif k == 'dm_turn':
                    rows = [{'n': f'Hero {j}', 't': rnd.randint(1, 25)} for j in range(5)] + [{'n': 'Goblins', 't': 12}, {'n': 'Ogre', 't': 6}]
                    note('turn order (DM)', await req(rs, 'POST', '/api/tables/turns', {'table': t['id'], 'turns': {'since': int(time.time() * 1000) - 60000, 'round': rno, 'cur': rnd.randrange(len(rows)), 'list': rows}}, tok)); rno = rno % 50 + 1
                elif k == 'dm_move': note('token move (DM)', await req(rs, 'POST', '/api/board/move', {'table': t['id'], 'id': rnd.choice(t['tokens'][-5:]), 'x': tick_x(), 'y': rnd.randint(0, 20)}, tok))
                else: note('roll (DM)', await req(rs, 'POST', '/api/roll', {'dice': [{'n': 1, 's': 20}], 'mod': 4, 'kind': 'attack', 'label': 'Scimitar', 'table': t['id'], 'to': 'table'}, tok))
        tasks, prev = [], 0
        for k, n in enumerate(steps):
            while time.time() < t0 + k * HOLD and not over(): await asyncio.sleep(0.5)
            if over(): break
            for i in range(prev, n):
                if i % PROCS == w: tasks.append(asyncio.create_task(player(i, random.uniform(0, RAMP))))
            for ti, t in enumerate(tables):
                if prev <= t['first'] < n and ti % PROCS == w: tasks.append(asyncio.create_task(dm(ti, random.uniform(0, RAMP))))
            prev = n
            asyncio.get_running_loop().call_at(asyncio.get_running_loop().time() + max(0, t0 + (k + 1) * HOLD - 1 - time.time()), lambda k=k: setattr(stats[k], 'live', live[0]))
        while not over(): await asyncio.sleep(1)
        for x in asyncio.all_tasks():
            if x is not asyncio.current_task(): x.cancel()
        await rs.close()
    try: asyncio.run(main())
    except Exception as e: print('worker', w, 'stopped:', e, flush=True)
    q.put([{'t': dict(x.t), 'busy': dict(x.busy), 'err': dict(x.err), 'drops': x.drops, 'live': x.live} for x in stats])

def poll_sampler(samples, stop):
    import urllib.request
    url = os.environ.get('SAMPLER')   # plus this generator's own load: above its core count, the generator is the limit
    while not stop[0]:
        samples.append({'t': time.time(), 'gen_load': os.getloadavg()[0]})
        if url:
            try: samples.append(json.loads(urllib.request.urlopen(url, timeout=3).read()))
            except Exception as e: samples.append({'t': time.time(), 'error': str(e)[:80]})
        time.sleep(1)

def server_numbers(samples, a, b):   # what the sampler saw between a and b
    gen = {'gen_load': max([x['gen_load'] for x in samples if a <= x['t'] <= b and 'gen_load' in x] or [0])}
    xs = [x for x in samples if a <= x['t'] <= b and 'anon_mb' in x]
    if len(xs) < 2: return gen
    cpu = [(y['cpu_s'] - x['cpu_s']) / (y['t'] - x['t']) for x, y in zip(xs, xs[1:]) if y['pid'] == x['pid'] and y['t'] > x['t']]
    return {'anon_peak': max(x['anon_mb'] for x in xs), 'cg_peak': max(x['cg_mb'] for x in xs), 'cpu_avg': sum(cpu) / max(1, len(cpu)),
            'cpu_peak': max(cpu or [0]), 'conns_peak': max(x['conns'] for x in xs), 'oom_kills': xs[-1]['oom_kill'] - xs[0]['oom_kill'],
            'restarts': len({x['pid'] for x in xs}) - 1, 'down_s': sum(1 for x in xs if not x['running']), **gen}

q95 = lambda a, f: sorted(a)[min(len(a) - 1, int(len(a) * f))] if a else 0
def report(steps, merged, srv, mix, out):
    rows = []
    print(f'\n# Stress test, mix "{mix}", target {B}, hold {HOLD:.0f} s per step, {PROCS} generator processes')
    for k, n in enumerate(steps):
        m, s = merged[k], srv[k]
        if not m['t'] and not m['err']: print(f'\n## {n:,} players: not reached (stopped earlier)'); rows.append((n, None, 0, '–', 0, '–', 'not reached')); continue
        print(f"\n## {n:,} players: memory {s.get('anon_peak', '?')} MB (with file cache {s.get('cg_peak', '?')} MB), CPU {s.get('cpu_avg', 0):.2f} cores on average"
              f" ({s.get('cpu_peak', 0):.2f} peak), {s.get('conns_peak', '?')} connections at most, live at the step's end {m['live']}, drops {m['drops']},"
              f" out-of-memory kills {s.get('oom_kills', '?')}, restarts {s.get('restarts', '?')}; generator load {s.get('gen_load', 0):.1f} of {os.cpu_count()} cores; one export play list: {s['export_play_s'] if isinstance(s['export_play_s'], str) else f'{s["export_play_s"]:.1f} s'}")
        print('| request | answered | half within | 95 % within | slowest | busy |'); print('|---|---|---|---|---|---|')
        for kind in sorted(set(m['t']) | set(m['busy'])):
            a = m['t'].get(kind, []); print(f"| {kind} | {len(a)} | {q95(a, .5):.2f} s | {q95(a, .95):.2f} s | {max(a or [0]):.2f} s | {m['busy'].get(kind, 0)} |")
        errs = sum(m['err'].values()); print('errors:', ', '.join(f'{v}× {e}' for e, v in sorted(m['err'].items(), key=lambda x: -x[1])[:8]) or 'none')
        req_t = [v for kind, a in m['t'].items() if not kind.startswith(('sync', 'roll reaches', 'live')) for v in a]
        tot = len(req_t) + errs; p95 = q95(req_t, .95); broke = []   # what a player would notice, worst first
        if s.get('oom_kills'): broke.append(f"out of memory ×{s['oom_kills']}")
        if s.get('restarts'): broke.append(f"restarted ×{s['restarts']}")
        if tot and errs / tot > .01: broke.append(f"{100 * errs / tot:.0f} % errors ({max(m['err'], key=m['err'].get)[:40]})")
        if p95 > 1: broke.append(f'slow (p95 {p95:.1f} s)')
        if s.get('cpu_avg', 0) > 1.8: broke.append('CPU full')
        if s.get('gen_load', 0) > (os.cpu_count() or 2) * .9: broke.append('generator overloaded (times not trustworthy)')
        rows.append((n, p95, errs, s.get('anon_peak', '?'), s.get('cpu_avg', 0), s.get('oom_kills', '?'), ', '.join(broke) or 'nothing'))
    print('\n| step | players | p95 (all requests but syncs) | errors | peak memory | CPU | what broke |'); print('|---|---|---|---|---|---|---|')
    for k, (n, p, e, mem, cpu, oom, br) in enumerate(rows): print(f"| {k + 1} | {n:,} | {'–' if p is None else f'{p:.2f} s'} | {e} | {mem} MB | {cpu:.2f} cores | {br} |")
    json.dump({'mix': mix, 'steps': steps, 'merged': merged, 'server': srv}, open(out, 'w')); print('\nall numbers:', out)

def probe(steps, t0, out):   # once per step, mid-step: the "Your data" export's play list (web/index.js exportData),
    import urllib.request          # 5–6 s on a 200-player test database (18 Nov): how it grows with the database
    a = json.load(open(STATE))['accs'][0]
    for k in range(len(steps)):
        time.sleep(max(0, t0 + (k + .5) * HOLD - time.time())); t1 = time.time()
        try: urllib.request.urlopen(urllib.request.Request(B + '/api/collections/play/records?perPage=1000&skipTotal=1&filter=' + urllib.parse.quote(f"character.owner='{a['uid']}'"), headers={'Authorization': a['tok']}), timeout=300).read(); out[k] = time.time() - t1
        except Exception as e: out[k] = 'failed: ' + str(e)[:40]

def run(steps, mix):
    standin(); samples, stop = [], [False]; threading.Thread(target=poll_sampler, args=(samples, stop), daemon=True).start()
    t0 = time.time() + 5; q = mp.Queue(); exp = {}; threading.Thread(target=probe, args=(steps, t0, exp), daemon=True).start()
    endv = mp.Value('d', t0 + len(steps) * HOLD); import signal
    def stop_now(*_):   # a stop (the safety check, or 05:00): wrap up now, report the steps so far
        if endv.value > time.time(): endv.value = time.time(); print('stopping: reporting the steps so far', flush=True)
    signal.signal(signal.SIGTERM, stop_now)
    ps = [mp.Process(target=worker, args=(w, steps, t0, mix, q, endv)) for w in range(PROCS)]
    for p in ps: p.start()
    for k, n in enumerate(steps): print(f'step {k + 1}: {n:,} players from {time.strftime("%H:%M:%S", time.localtime(t0 + k * HOLD))}', flush=True)
    res = [q.get() for _ in ps]
    for p in ps: p.join()
    stop[0] = True
    merged = []
    for k in range(len(steps)):
        m = {'t': collections.defaultdict(list), 'busy': collections.Counter(), 'err': collections.Counter(), 'drops': 0, 'live': 0}
        for r in res:
            for kind, a in r[k]['t'].items(): m['t'][kind] += a
            m['busy'].update(r[k]['busy']); m['err'].update(r[k]['err']); m['drops'] += r[k]['drops']; m['live'] += r[k]['live']
        merged.append({'t': dict(m['t']), 'busy': dict(m['busy']), 'err': dict(m['err']), 'drops': m['drops'], 'live': m['live']})
    srv = [dict(server_numbers(samples, t0 + k * HOLD, t0 + (k + 1) * HOLD), export_play_s=exp.get(k, 'not run')) for k in range(len(steps))]
    report(steps, merged, srv, mix, os.environ.get('OUT', f'/root/stress-run-{mix}.json'))

async def burst(kind, n):   # n players do the same thing in the same second; one line of results
    # sync: press Sync (D&D Beyond read with busyRetry's waits, then the sheet save; #85 / #222)
    # roll: a roll (at a table: shared, the rest their own) · hp: an HP save · note: a new note · home: the home list
    # connect: open the sheet's live connection and subscribe (the moment a table night starts)
    # board: open the table's board with its map picture · move: move your own token (map mode; players at tables)
    standin(); samples, stop = [], [False]; threading.Thread(target=poll_sampler, args=(samples, stop), daemon=True).start()
    st = json.load(open(STATE)); accs, tables = st['accs'], st['tables']
    if kind in ('board', 'move'):   # map mode: players at a table with a board
        chars = [c for c in st['chars'] if c['table'] is not None and tables[c['table']].get('board')][:n]
    else: chars = st['chars'][:n]
    if len(chars) < n: sys.exit(f'only {len(chars)} players set up for {kind}, {n} asked')
    s = Http(100000); res = collections.Counter(); times = []; held = []; ready = asyncio.Event()
    async def one(i, c):
        a = accs[c['acc']]; tok = a['tok']; t1 = time.time(); t = tables[c['table']] if c['table'] is not None else None
        if kind == 'sync':
            r = await req(s, 'GET', f"/api/ddb/{c['ddb']}", tok=tok, timeout=300); k = 0
            while r[0] == 429 and k < 12:
                m = re.search(r'turn in (\d+) s', str((r[1] or {}).get('message', ''))); await asyncio.sleep((int(m.group(1)) if m else 10) + random.random() / 2)
                k += 1; r = await req(s, 'GET', f"/api/ddb/{c['ddb']}", tok=tok, timeout=300)
            if r[0] == 200: r = await req(s, 'PATCH', '/api/collections/characters/records/' + c['id'], {'data': dict(SHEET, id=c['ddb'])}, tok, timeout=300)
        elif kind == 'roll':
            body = {'dice': [{'n': 1, 's': 20}], 'mod': 3, 'kind': 'check', 'label': 'Check', 'character': c['id']}
            if t: body.update(table=t['id'], to='table')
            r = await req(s, 'POST', '/api/roll', body, tok, timeout=300)
        elif kind == 'board': r = await board_open(s, t, tok)
        elif kind == 'move': r = await req(s, 'POST', '/api/board/move', {'table': t['id'], 'id': c['id'], 'x': random.randint(-50, 50), 'y': random.randint(0, 20)}, tok, timeout=300)
        elif kind == 'hp': r = await req(s, 'PATCH', '/api/collections/play/records/' + c['play'], {'state': {'hp': random.randint(1, 30), 'temp': 0}}, tok, timeout=300)
        elif kind == 'note': r = await req(s, 'POST', '/api/collections/notes/records', {'character': c['id'], 'author': a['uid'], 'scope': 'own', 'kind': 'story', 'text': 'Burst note', 'at': int(time.time() * 1000)}, tok, timeout=300)
        elif kind == 'home': r = await req(s, 'GET', '/api/collections/characters/records?perPage=1000&skipTotal=1&sort=name&fields=' + HOME_F + '&filter=' + urllib.parse.quote(f"owner='{a['uid']}'"), tok=tok, timeout=300)
        else:   # connect: stays open until every player has tried, so the connections add up like a full room
            subs = ['play/' + c['play'], 'dt/notes/' + c['id']] + (['roll_feeds/' + t['feed'], 'tables/' + t['id']] if t else [])
            r = (0, {'message': 'no PB_CONNECT'}, 0)
            try:
                g = stream(tok); ev, data = await asyncio.wait_for(g.__anext__(), 120)
                if ev == 'PB_CONNECT': r = await req(s, 'POST', '/api/realtime', {'clientId': json.loads(data)['clientId'], 'subscriptions': subs}, tok, timeout=120)
                held.append(g)
            except Exception as e: r = (0, {'message': type(e).__name__}, 0)
        times.append(time.time() - t1); code = r[0]
        res['ok' if code in (200, 204) else 'busy' if code in (429, 503) else f"{code} {str((r[1] or {}).get('message', ''))[:30]}"] += 1
    await asyncio.sleep(3); t0 = time.time()
    await asyncio.gather(*[one(i, c) for i, c in enumerate(chars)]); t1 = time.time()
    await asyncio.sleep(3); stop[0] = True
    for g in held: await g.aclose()
    await s.close(); sv = server_numbers(samples, t0 - 2, t1 + 2)
    print(f"{kind} {n} at once: {res.get('ok', 0)} ok, {res.get('busy', 0)} busy, all done in {t1 - t0:.1f} s (half within {q95(times, .5):.2f} s, 95 % within {q95(times, .95):.2f} s);"
          f" other answers {dict((k, v) for k, v in res.items() if k not in ('ok', 'busy')) or 'none'}; memory peak {sv.get('anon_peak', '?')} MB (with file cache {sv.get('cg_peak', '?')} MB),"
          f" CPU {sv.get('cpu_avg', 0):.2f} cores ({sv.get('cpu_peak', 0):.2f} peak), connections {sv.get('conns_peak', '?')}, OOM kills {sv.get('oom_kills', '?')}, restarts {sv.get('restarts', '?')}", flush=True)

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'nomfa': nomfa(sys.argv[2])
    elif cmd == 'sampler': sampler(*sys.argv[2:5])
    elif cmd in ('setup', 'run', 'burst'):
        guard(B); mp.set_start_method('fork', force=True)   # workers share the parent's process name, so a stop's pkill finds them
        if cmd == 'setup': asyncio.run(setup(int(sys.argv[2])))
        elif cmd == 'run': run([int(x) for x in sys.argv[2].split(',')], sys.argv[3] if len(sys.argv) > 3 else 'evening')
        else: asyncio.run(burst(sys.argv[2], int(sys.argv[3])) if not sys.argv[2].isdigit() else burst('sync', int(sys.argv[2])))
    else: print(open(__file__).read().split('\nimport')[0]); sys.exit(2)
