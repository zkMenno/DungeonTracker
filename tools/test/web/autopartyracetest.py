# Server test of auto Party during a slow D&D Beyond check (#352 item 2; server/pb_hooks/ddb.pb.js
# POST /api/claim/{id}/check). Verifying a private sheet in a campaign shares it with the party (#322). The check used
# the character as it was BEFORE asking D&D Beyond, so a sharing change the player made while D&D Beyond answered
# (here: "Anyone signed in") was overwritten with "party". Now the route reads the character again after the fetch.
# A stand-in D&D Beyond holds its answer 2 s; meanwhile the owner switches the sheet to "public".
# Since #806 (slice 1) auto Party is decided inside the save (the sharing rules hook in ddb.pb.js), on the stored
# sharing: a Hidden picked, or a DM's hide made, while D&D Beyond answers stays; a share and a DM's hide at the same
# moment end Hidden. And, because this test has a server of its own to roll back, the migration
# 1765260000_hidden_sharing.js: down() turns Hidden into Private and puts the old rules back (REVIEW.md R1), up() again
# marks an old verified Private character in a campaign as chosen (vis_set, D13 B), so it stays Private when its
# campaign changes later, and old records still open.
# Runs its OWN PocketBase (port 8093, fresh database in /tmp/autoparty, pointed at the stand-in with DDB_URL), so it
# leaves the server under test alone; the URL argument is accepted and ignored.
# Run: python3 tools/test/web/autopartyracetest.py, or bash tools/verify.sh autopartyracetest
import json, os, sqlite3, subprocess, sys, threading, time, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PORT, SPORT, DDB = 8093, 8099, 900000001   # 900000001: a sheet in a campaign (Saltreach Crossing)
B = 'http://127.0.0.1:%d' % PORT
BASE = json.load(open(os.path.join(ROOT, 'tools/test/fixtures/ddb/%d.json' % DDB)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, check, all_ok, _su   # the shared test helpers (#534)
import _http
_http.B = B   # its own server, not the one under test
# ── the stand-in D&D Beyond: the sheet with the verify code in its Notes, answered after `slow` seconds ──
code, slow, asked, camp = [''], [0.0], threading.Event(), [None]   # camp: another campaign id to answer with
class StandIn(BaseHTTPRequestHandler):
    def do_GET(self):
        asked.set(); time.sleep(slow[0])
        j = json.loads(json.dumps(BASE)); j['data']['notes'] = dict(j['data']['notes'], otherNotes='proof: ' + code[0])
        if camp[0]: j['data']['campaign'] = dict(j['data']['campaign'], id=camp[0], name='Driftmark')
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

try:
    SU = _su()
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

    rec = lambda cid: req('GET', '/api/collections/characters/records/' + cid, None, SU)[1]
    def during_check(tok, cid, meanwhile):   # runs meanwhile() while D&D Beyond holds the verify check's answer
        slow[0] = 2.0; asked.clear(); out = {}
        th = threading.Thread(target=lambda: out.update(r=req('POST', '/api/claim/%s/check' % cid, {}, tok))); th.start()
        asked.wait(10); m = meanwhile(); th.join(30); return out.get('r', (0, None)), m
    # 3. the owner picks Hidden while D&D Beyond answers: the auto default doesn't override it
    tok, cid, code[0] = sheet('ap3')
    (s, a), s2 = during_check(tok, cid, lambda: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'hidden'}, tok)[0])
    c = rec(cid)
    check('3. Hidden picked during the check stays Hidden (verified, not Campaign only)', s2 == 200 and s == 200 and a.get('verified') and c['visibility'] == 'hidden' and c.get('hidden_by') == 'owner', [s2, s, a, c.get('visibility')])
    # 4. the DM hides it while D&D Beyond answers (the superuser stands in for the hide route, slice 2)
    tok, cid, code[0] = sheet('ap4'); req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'party'}, tok)
    (s, a), s2 = during_check(tok, cid, lambda: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'hidden', 'hidden_by': 'dm'}, SU)[0])
    c = rec(cid)
    check('4. a DM\'s hide made during the check stays', s2 == 200 and s == 200 and c['visibility'] == 'hidden' and c.get('hidden_by') == 'dm', [s2, s, c.get('visibility'), c.get('hidden_by')])
    # 5. the owner shares while the DM hides, at the same moment: whichever lands first, it ends Hidden by the DM
    T = req('GET', '/api/collections/tables/records?filter=' + urllib.parse.quote("kind='campaign' && campaign='%s'" % c['campaign']), None, SU)[1]['items'][0]['id']
    req('PATCH', '/api/collections/tables/records/' + T, {'dm': acct('apdm')[0]['id']}, SU)
    ends = []
    for i in range(4):
        req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'hidden', 'hidden_by': ''}, SU); req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'party'}, tok)
        ths = [threading.Thread(target=lambda: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'public'}, tok)),
               threading.Thread(target=lambda: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': 'hidden', 'hidden_by': 'dm'}, SU))]
        for th in (ths if i % 2 else ths[::-1]): th.start()
        for th in ths: th.join(30)
        c = rec(cid); ends.append((c['visibility'], c.get('hidden_by')))
    check('5. a share and a DM\'s hide at the same moment: Hidden by the DM every time', all(e == ('hidden', 'dm') for e in ends), ends)
    slow[0] = 0

    # 6. the migration: down() and up() again on records saved before (REVIEW.md R1)
    tok, PV, code[0] = sheet('ap6'); req('POST', '/api/claim/%s/check' % PV, {}, tok)
    req('PATCH', '/api/collections/characters/records/' + PV, {'visibility': 'private'}, SU)   # verified, in a campaign, Private (as before #806: no vis_set)
    tok7, PP, _ = sheet('ap7'); req('PATCH', '/api/collections/characters/records/' + PP, {'verified': True, 'visibility': 'party'}, SU)
    tok8, HD, _ = sheet('ap8'); req('PATCH', '/api/collections/characters/records/' + HD, {'visibility': 'hidden'}, tok8)
    check('6. (set-up) a verified Private character in a campaign with no vis_set, a Campaign only one, a Hidden one',
          rec(PV)['visibility'] == 'private' and rec(PV).get('vis_set') is False and rec(PV)['campaign'] and rec(HD)['visibility'] == 'hidden', [rec(PV), rec(HD).get('visibility')])
    pid = int(open('/tmp/autoparty.pid').read())
    exe = os.readlink('/proc/%d/exe' % pid); os.kill(pid, 15); time.sleep(1.5)
    # revert down to and including this migration, in PocketBase's own order (core/migrations_runner.go: applied, newest first, then file): later ones
    # (e.g. 1765300000_prefs_strip.js, #831) sit on top of it
    applied = [f for (f,) in sqlite3.connect('/tmp/autoparty/pb_data/data.db').execute("SELECT file FROM _migrations ORDER BY substr(applied||'0000000000000000', 0, 17) DESC, file DESC")]
    down = subprocess.run([exe, 'migrate', 'down', str(applied.index('1765260000_hidden_sharing.js') + 1), '--dir=./pb_data', '--migrationsDir=./pb_migrations'], cwd='/tmp/autoparty', input='y\n', capture_output=True, text=True)
    check('…down() reverts 1765260000_hidden_sharing.js', down.returncode == 0 and '1765260000_hidden_sharing' in down.stdout + down.stderr, (down.stdout + down.stderr)[-400:])
    db = sqlite3.connect('/tmp/autoparty/pb_data/data.db')
    cols = lambda t: [r[1] for r in db.execute('PRAGMA table_info(%s)' % t)]
    check('…the three fields are gone', not {'hidden_by', 'vis_set'} & set(cols('characters')) and 'hidden' not in cols('memberships'), [cols('characters'), cols('memberships')])
    check('…Hidden became Private (fail closed)', db.execute('SELECT visibility FROM characters WHERE id = ?', (HD,)).fetchone() == ('private',))
    rules = dict(db.execute("SELECT name, listRule FROM _collections WHERE name IN ('characters', 'play', 'notes', 'item_pics', 'memberships')").fetchall())
    check('…the old rules are back (party clause "not private", no Hidden read, no hidden seat gate)', all('visibility != "private"' in rules[n] and '"hidden"' not in rules[n] for n in ('characters', 'play', 'notes', 'item_pics')) and 'hidden' not in rules['memberships'], rules)
    db.close()
    up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=env, capture_output=True, text=True)
    check('…and the server starts again, migrating up', up.returncode == 0, up.stderr[-400:])
    SU = _su({})   # the restart's superuser upsert ends the old superuser token
    c = rec(PV)
    check('…an old record opens', c.get('id') == PV and c.get('data') is not None, c)
    check('…the old verified Private one in a campaign is marked as chosen (D13 B), the Campaign only one is not', c.get('vis_set') is True and rec(PP).get('vis_set') is False, [c.get('vis_set'), rec(PP).get('vis_set')])
    camp[0] = 900200099
    s, r = req('POST', '/api/ddb/campaign/' + PV, {}, tok); c = rec(PV)
    check('…and stays Private when its campaign changes later (D2 A)', s == 200 and c['campaign'] == '900200099' and c['visibility'] == 'private', [s, r, c.get('campaign'), c.get('visibility')])
finally:
    try: os.kill(int(open('/tmp/autoparty.pid').read()), 15)
    except Exception: pass
    srv.shutdown()
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
