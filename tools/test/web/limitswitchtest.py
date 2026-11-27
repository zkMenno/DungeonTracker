# Server test of the test-only rate-limit switch (#365, server/limits_switch.go): DT_TEST_NO_LIMITS=1 turns the
# per-address limits off only on a local test server (saved D&D Beyond answers, a loopback address, no outside ORIGIN
# or APP_URL). Each way staging and live differ keeps every limit on, and nothing sent to a running server (headers,
# query values, a superuser's settings change) can turn them off.
# The probe: wrong passwords for as many different invented accounts from one address, 10 more than PocketBase's own
# per-IP rule allows in a minute ("*:authWithPassword", 100, read from the settings): with the limits on the tries past
# it get 429; with them off all get 400. (Different accounts, so the per-account lock-out in the hooks never fires.)
# Runs its OWN PocketBase (port 8095, its own database in /tmp/limitswitch), started again for each case, so it leaves
# the server under test alone; the URL argument is accepted and ignored.
# Run: python3 tools/test/web/limitswitchtest.py, or bash tools/verify.sh limitswitchtest
import json, os, sqlite3, subprocess, sys, urllib.error, urllib.request, uuid
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PORT = 8095
B = 'http://127.0.0.1:%d' % PORT
FIX = os.path.join(ROOT, 'tools/test/fixtures/ddb')
LOG = '/tmp/limitswitch.log'
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

def req(method, path, body=None, tok=None, hdr=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {}), **(hdr or {})})
    try:
        with urllib.request.urlopen(r, timeout=30) as f: return f.status, dict(f.headers), json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, dict(e.headers), json.loads(e.read() or b'null')
        except ValueError: return e.code, dict(e.headers), None
    except Exception as e: return 0, {}, str(e)

# Starts this test's server with the given environment (None removes a variable); True when it answers.
def start(host='127.0.0.1', **env):
    e = dict(os.environ, PB_PORT=str(PORT), PB_HOST=host, PB_WORK='/tmp/limitswitch', PB_PID='/tmp/limitswitch.pid', PB_LOG=LOG)
    for k in ('DT_TEST_NO_LIMITS', 'DDB_FIXTURES', 'ORIGIN', 'APP_URL'): e.pop(k, None)
    for k, v in env.items():
        if v is not None: e[k] = v
    return subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh'), 'reset'], env=e, capture_output=True, text=True)

# The per-IP password rule's allowance, read as the superuser (whose own sign-in is the first try counted).
def allowance():
    su = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[2]['token']
    return su, {r['label']: r['maxRequests'] for r in req('GET', '/api/settings', tok=su)[2]['rateLimits']['rules']}['*:authWithPassword']
# Wrong passwords for new invented accounts, 10 more than the allowance; the answers' codes and whether any carried
# X-Test-Limits. limited(): the allowance's tries answered 400 (one fewer: the superuser's sign-in counted), then 429s.
# (A server without DDB_FIXTURES has no password sign-in for the test superuser: the last allowance read stands.)
def probe(hdr=None, query=''):
    global N
    try: _, N = allowance()
    except (KeyError, TypeError): pass
    codes, marked = [], False
    for i in range(N + 10):
        s, h, _ = req('POST', '/api/collections/users/auth-with-password' + query, {'identity': 'nobody-%s@example.test' % uuid.uuid4().hex[:10], 'password': 'Wrong-guess-1'}, hdr=hdr)
        codes.append(s); marked |= any(k.lower() == 'x-test-limits' for k in h)
    return codes, marked

def limited(codes): return codes[:N - 1].count(400) == N - 1 and 429 in codes
def log_says(text):
    try: return text in open(LOG).read()
    except OSError: return False

try:
    # 1. a local test server with every guard: the limits are off, and every answer says so
    up = start(DT_TEST_NO_LIMITS='1', DDB_FIXTURES=FIX)
    check('its own server starts (port %d, every guard holds)' % PORT, up.returncode == 0, up.stderr[-400:])
    codes, marked = probe()
    check('every guard holds: %d password tries from one address, none refused for the address (all 400)' % len(codes), codes == [400] * len(codes), codes)
    check('…every answer carries X-Test-Limits: off, and the log says the limits are off', marked and log_says('per-address rate limits are OFF'), [marked])
    # #377: PocketBase's record routes check the per-collection rules themselves (not in the middleware the switch
    # unbinds), so "users:create", "characters:create" and "*:requestOTP" stayed on and a full run used them up.
    # Sign-ups past the users:create allowance: refused as every sign-up is (400), never for the address (429).
    def creates(n): return [req('POST', '/api/collections/users/records', {'email': 'nobody-%s@example.test' % uuid.uuid4().hex[:10], 'password': 'Passw0rd-x1', 'passwordConfirm': 'Passw0rd-x1'})[0] for _ in range(n)]
    SU, _ = allowance(); st = req('GET', '/api/settings', tok=SU)[2]
    NC = {r['label']: r['maxRequests'] for r in st['rateLimits']['rules']}['users:create']
    codes = creates(NC + 5)
    check('…the per-collection rules too: %d sign-ups past users:create\'s %d, none refused for the address (all 400, #377)' % (len(codes), NC), codes == [400] * len(codes), sorted(set(codes)))
    # a settings save (as the mail tests do) reloads the settings: the limits stay off, and the database keeps them on
    s, _, _ = req('PATCH', '/api/settings', {'meta': {**st['meta'], 'senderName': 'Limit switch test'}}, SU)
    # (what the database holds, read from its file: the API shows the running server's settings, which say off)
    db = sqlite3.connect('/tmp/limitswitch/pb_data/data.db'); stored = json.loads(db.execute("SELECT value FROM _params WHERE id='settings'").fetchone()[0])['rateLimits']['enabled']; db.close()
    codes = creates(NC + 5)   # past the allowance again: a reload that put the limit back would show 429s here
    check('…after a settings save: still off, and the saved settings keep rate limits on', s == 200 and stored is True and codes == [400] * len(codes), [s, stored, sorted(set(codes))])
    # the same database started again without the switch (as limits.py runs, last): the rule is back
    e = dict(os.environ, PB_PORT=str(PORT), PB_HOST='127.0.0.1', PB_WORK='/tmp/limitswitch', PB_PID='/tmp/limitswitch.pid', PB_LOG=LOG, DDB_FIXTURES=FIX)
    e.pop('DT_TEST_NO_LIMITS', None)
    subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=e, capture_output=True, text=True)
    codes = creates(NC + 5)
    check('…the same database without the switch: sign-ups past the allowance are refused for the address (429)', codes[:NC].count(400) == NC and 429 in codes[NC:], [codes.count(400), codes.count(429)])

    # 2. without the switch (the same as staging and live): the limits are on
    start(DDB_FIXTURES=FIX)
    codes, marked = probe()
    check('no DT_TEST_NO_LIMITS: the per-IP limit refuses the tries past its %d (429)' % N, limited(codes) and not marked, codes)

    # 3. each guard on its own keeps the limits on, and the log says why (DDB_FIXTURES naming no folder: devserver.sh
    # won't even start; limits_switch_test.go covers it)
    for name, host, env, why in [
        ('no DDB_FIXTURES (no saved D&D Beyond answers)', '127.0.0.1', {}, 'DDB_FIXTURES'),
        ('listening on every address, as staging and live do (0.0.0.0)', '0.0.0.0', {'DDB_FIXTURES': FIX}, 'not on a loopback'),
        ('ORIGIN of staging', '127.0.0.1', {'DDB_FIXTURES': FIX, 'ORIGIN': 'https://staging.dungeontracker.com'}, 'ORIGIN points'),
        ('APP_URL of live', '127.0.0.1', {'DDB_FIXTURES': FIX, 'APP_URL': 'https://dungeontracker.com'}, 'APP_URL points'),
    ]:
        up = start(host, DT_TEST_NO_LIMITS='1', **env)
        codes, marked = probe()
        check('DT_TEST_NO_LIMITS=1 but %s: refused, the limit still refuses past its allowance (429), no X-Test-Limits' % name,
              up.returncode == 0 and limited(codes) and not marked, [up.returncode, codes, marked])
        check('…and the log says it was refused and why', log_says('DT_TEST_NO_LIMITS refused') and log_says(why))

    # 4. nothing sent to a running server turns them off: on the last refused server (APP_URL of live), a superuser
    # points the site's own address at this machine and opens the limits' settings as they are (which starts the
    # counts over), then the tries come with every switch-like header and query value
    up = start(DT_TEST_NO_LIMITS='1', DDB_FIXTURES=FIX, ORIGIN='https://staging.dungeontracker.com')
    SU, _ = allowance(); st = req('GET', '/api/settings', tok=SU)[2]
    s, _, _ = req('PATCH', '/api/settings', {'meta': {**st['meta'], 'appURL': B}, 'rateLimits': st['rateLimits']}, SU)
    codes, marked = probe(hdr={'X-Test-Limits': 'off', 'DT_TEST_NO_LIMITS': '1', 'X-DT-Test-No-Limits': '1', 'X-Forwarded-For': '127.0.0.1'},
                          query='?DT_TEST_NO_LIMITS=1&limits=off')
    check('a refused server stays refused: a superuser\'s settings change, switch headers and query values don\'t turn the limits off (429 past the allowance)',
          s == 200 and limited(codes) and not marked, [s, codes, marked])
finally:
    try: os.kill(int(open('/tmp/limitswitch.pid').read()), 15)
    except Exception: pass

print('\n' + ('ALL GREEN' if ok else 'SOMETHING FAILED'))
sys.exit(0 if ok else 1)
