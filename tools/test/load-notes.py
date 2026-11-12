# Load test: what one note costs the server while many sheets are open (#110; the method of the architecture review
# #109). Not part of tools/test.sh (about 2 minutes); run it by hand after changing the notes or live-update paths
# (server/live_pings.go, web/sheet-boot.js liveNotes, the notes rules in server/pb_migrations).
#
# N open sheets (default 300): N/4 invented accounts with 4 characters each (the saved D&D Beyond sheets in
# tools/test/fixtures/ddb), one live connection per character, each listening to its own character's notes in one of
# two ways, so the old and the new way are measured on the same server:
#   collection  notes/* with the sheet's filter, as pages did until 12 Nov: PocketBase checks every note against
#               every such connection's access rule (one database query each)
#   topic       dt/notes/<character>, the ping of server/live_pings.go; a ping makes that client load its list again
#               (one GET through the list rule, as web/sheet-boot.js does)
# Then one account writes K notes (default 25) on its own character, one at a time, and the script reads the server's
# CPU time (/proc/<pid>/stat) before and after: CPU per note = the difference / K. The same with no sheets open is
# the base line.
#
# Run, from the repo root, on a fresh local server (the PocketBase process must run on this machine):
#   export APP_DIR=$PWD DDB_FIXTURES=$PWD/tools/test/fixtures/ddb; node tools/build.js; bash tools/devserver.sh reset fixtures
#   python3 tools/test/load-notes.py [N] [K] [MODE]   (N a multiple of 4; K at most 30, the notes limit per account and
#                                                     minute; MODE topic or collection: one per fresh server, because
#                                                     an open connection stays subscribed until the script ends)
# Prints a table: mode, open sheets, CPU per note, the write's own answer time (median). The script switches
# PocketBase's per-IP rate limits off (one test IP) and makes accounts only on the local server named by B.
import json, os, sys, time, threading, statistics, urllib.request, urllib.error, urllib.parse
B = os.environ.get('B', 'http://127.0.0.1:' + os.environ.get('PB_PORT', '8090'))
PID = int(open(os.environ.get('PB_PID', '/tmp/pb.pid')).read().strip())
N = int(sys.argv[1]) if len(sys.argv) > 1 else 300
K = int(sys.argv[2]) if len(sys.argv) > 2 else 25
MODES = sys.argv[3].split(',') if len(sys.argv) > 3 else ['topic']
IDS = [900000001, 900000002, 900000003, 900000040]   # the invented fixture sheets
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=60) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
def cpu():   # the server's user + system CPU time, in seconds
    f = open('/proc/%d/stat' % PID).read().rsplit(')', 1)[1].split()
    return (int(f[11]) + int(f[12])) / os.sysconf('SC_CLK_TCK')
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
req('PATCH','/api/settings',{'rateLimits':{'enabled':False}},SU)

# accounts and characters (tokens by impersonation: no sign-in limit to run into)
sheets = []   # (token, user id, character id)
run = str(int(time.time()))[-6:]
for u in range(N // 4):
    n = 'ln%s-%d' % (run, u)
    s, d = req('POST','/api/collections/users/records',{'email':n+'@example.test','password':'Passw0rd-x','passwordConfirm':'Passw0rd-x'},SU)
    uid = d['id']; tok = req('POST','/api/collections/users/impersonate/'+uid,{'duration':3600},SU)[1]['token']
    for ddb in IDS:
        s, c = req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':uid,'pack':'bare','data':{'id':ddb},'visibility':'private'},tok)
        if s != 200: sys.exit('setup failed: %s %s' % (s, c))
        sheets.append((tok, uid, c['id']))
print('setup: %d accounts, %d characters' % (N // 4, len(sheets)))

# one live connection per sheet
class Conn:
    def __init__(self, tok, ch, mode):
        self.tok, self.ch, self.mode, self.cid, self.stop = tok, ch, mode, None, False
        self.ready = threading.Event(); threading.Thread(target=self.read, daemon=True).start(); self.ready.wait(15)
        filt = 'character = "%s" && scope = "own"' % ch
        topic = 'notes/*?options=' + urllib.parse.quote(json.dumps({'query':{'filter':filt,'c':ch}})) if mode == 'collection' else 'dt/notes/' + ch
        self.sub = req('POST','/api/realtime',{'clientId':self.cid,'subscriptions':[topic]},tok)[0]
        self.got = 0
    def read(self):
        try:
            with urllib.request.urlopen(urllib.request.Request(B+'/api/realtime'), timeout=600) as f:
                name = None
                for raw in f:
                    if self.stop: return
                    line = raw.decode().rstrip('\n')
                    if line.startswith('event:'): name = line[6:].strip()
                    elif line.startswith('data:'):
                        d = json.loads(line[5:] or 'null')
                        if name == 'PB_CONNECT': self.cid = d['clientId']; self.ready.set(); continue
                        self.got += 1
                        if name.startswith('dt/notes/'):   # the page loads its list again (web/sheet-boot.js liveNotes)
                            q = urllib.parse.urlencode({'filter':'character = "%s" && scope = "own"' % self.ch,'sort':'at','c':self.ch,'perPage':500})
                            req('GET','/api/collections/notes/records?'+q,tok=self.tok)
        except Exception: pass

writer = [0]
def measure(mode, n):
    conns = [Conn(t, c, mode) for t, _, c in sheets[:n]]
    time.sleep(2)
    subs = sum(1 for c in conns if c.sub == 204)
    if subs < n: print('%s: only %d of %d connections subscribed' % (mode, subs, n))
    # each run writes from another account (the per-account limit is 30 notes a minute) whose character is open
    tok, uid, ch = sheets[4 * writer[0]]; writer[0] += 1
    waits = []; c0 = cpu()
    for i in range(K):
        t = time.time()
        s, _ = req('POST','/api/collections/notes/records',{'character':ch,'author':uid,'scope':'own','text':'load note %d' % i,'at':i},tok)
        waits.append(time.time() - t)
        if s != 200: print('write failed', s)
    time.sleep(1.5)   # the pings' reloads and the broadcast finish
    per = (cpu() - c0 - 1.5 * idle) / K
    got = sum(c.got for c in conns)
    for c in conns: c.stop = True
    print('%s, %d open: %d live messages arrived' % (mode, n, got))
    return per, statistics.median(waits)

# the server's own idle CPU per second (timers, realtime keep-alives), taken off each measurement
c0 = cpu(); time.sleep(3); idle = (cpu() - c0) / 3
rows = [('none', 0) + measure('topic', 0)]
for mode in MODES:
    rows.append((mode, N) + measure(mode, N))
    time.sleep(3)
print('\n| How the sheets listen | Open sheets | CPU per note | The write\'s own wait (median) |\n|---|---|---|---|')
for mode, n, per, w in rows: print('| %s | %d | %.1f ms | %.1f ms |' % (mode, n, per * 1000, w * 1000))
