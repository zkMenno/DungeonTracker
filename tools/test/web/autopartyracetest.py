# Server test of auto Party during a slow D&D Beyond check (#352 item 2; server/pb_hooks/ddb.pb.js
# POST /api/claim/{id}/check). Verifying a private sheet in a campaign shares it with the party (#322). The check used
# the character as it was BEFORE asking D&D Beyond, so a sharing change the player made while D&D Beyond answered
# (here: "Anyone signed in") was overwritten with "party". Now the route reads the character again after the fetch.
# A stand-in D&D Beyond holds its answer 2 s; meanwhile the owner switches the sheet to "public".
# Runs its OWN PocketBase (port 8093, fresh database in /tmp/autoparty, pointed at the stand-in with DDB_URL), so it
# leaves the server under test alone; the URL argument is accepted and ignored.
# Run: python3 tools/test/web/autopartyracetest.py, or bash tools/verify.sh autopartyracetest
import json, os, subprocess, sys, threading, time, urllib.error, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PORT, SPORT, DDB = 8093, 8099, 900000001   # 900000001: a sheet in a campaign (Saltreach Crossing)
B = 'http://127.0.0.1:%d' % PORT
BASE = json.load(open(os.path.join(ROOT, 'tools/test/fixtures/ddb/%d.json' % DDB)))
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

# ── the stand-in D&D Beyond: the sheet with the verify code in its Notes, answered after `slow` seconds ──
code, slow, asked = [''], [0.0], threading.Event()
class StandIn(BaseHTTPRequestHandler):
    def do_GET(self):
        asked.set(); time.sleep(slow[0])
        j = json.loads(json.dumps(BASE)); j['data']['notes'] = dict(j['data']['notes'], otherNotes='proof: ' + code[0])
        body = json.dumps(j).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(body)))
        self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
ThreadingHTTPServer.daemon_threads = True
srv = ThreadingHTTPServer(('127.0.0.1', SPORT), StandIn); threading.Thread(target=srv.serve_forever, daemon=True).start()

# ── its own PocketBase (made with the saved answers for the superuser, then started against the stand-in) ──
env = dict(os.environ, PB_PORT=str(PORT), PB_WORK='/tmp/autoparty', PB_PID='/tmp/autoparty.pid', PB_LOG='/tmp/autoparty.log')
up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh'), 'reset', 'fixtures'], env=env, capture_output=True, text=True)
env.pop('DDB_FIXTURES', None); env['DDB_URL'] = 'http://127.0.0.1:%d' % SPORT
if up.returncode == 0: up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=env, capture_output=True, text=True)
check('its own server starts (port %d, D&D Beyond answered by the stand-in)' % PORT, up.returncode == 0, up.stderr[-400:])

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=60) as f: return f.status, json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except ValueError: return e.code, None
    except Exception as e: return 0, str(e)
try:
    SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    acct = lambda n: (req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)[1],
                      req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]['token'])
    def sheet(n):   # an account (made by the superuser, REVIEW.md R11) with the campaign sheet, private, its code asked for
        u, tok = acct(n)
        c = req('POST', '/api/collections/characters/records', {'ddb_id': DDB, 'owner': u['id'], 'pack': 'bare', 'data': {}, 'visibility': 'private'}, SU)[1]
        return tok, c['id'], req('POST', '/api/claim/%s' % c['id'], {}, tok)[1]['code']
    vis = lambda cid: req('GET', '/api/collections/characters/records/' + cid, None, SU)[1].get('visibility')

    # 1. nothing changes meanwhile: auto Party shares it (the #322 behaviour stays)
    tok, cid, code[0] = sheet('ap1'); slow[0] = 0
    s, a = req('POST', '/api/claim/%s/check' % cid, {}, tok)
    check('1. verifying a private sheet in a campaign shares it with the party', s == 200 and a and a.get('verified') and vis(cid) == 'party' and a.get('was') == 'private', [s, a, vis(cid)])

    # 2. the player switches it to "Anyone signed in" while D&D Beyond answers: that stays
    tok, cid, code[0] = sheet('ap2'); slow[0] = 2.0; asked.clear(); out = {}
    th = threading.Thread(target=lambda: out.update(r=req('POST', '/api/claim/%s/check' % cid, {}, tok))); th.start()
    asked.wait(10); s2, _ = req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'public'}, tok)
    th.join(30); s, a = out.get('r', (0, None))
    check('2. a sharing change made during the D&D Beyond check is kept (verified, still "Anyone signed in")',
          s2 == 200 and s == 200 and a and a.get('verified') and vis(cid) == 'public' and a.get('visibility') == 'public', [s2, s, a, vis(cid)])
    check('…and the answer says it was "public", so the browser offers no Undo to "private"', a and a.get('was') == 'public', a)
finally:
    try: os.kill(int(open('/tmp/autoparty.pid').read()), 15)
    except Exception: pass
    srv.shutdown()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
