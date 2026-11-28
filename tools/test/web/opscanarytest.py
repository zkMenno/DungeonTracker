# Server test of the restore canary (#461, from AppInfra #154; server/pb_migrations/1765060000_ops_canary.js).
# Why: AppInfra's Restore check (AppInfra PR #159) counts a restored backup as complete only when the record
# restorecanary01 is in the collection ops_canary. So the record must always be there, exactly once, and nobody but a
# superuser may ever read or change it.
#   1. On the running server: the collection's five rules are all null and it has no fields beyond its id; it holds
#      exactly one record, restorecanary01. A signed-out visitor and a signed-in player get nothing from the list or
#      the record by id, and can't create, change or delete one; the superuser reads it.
#   2. On a copy of the server's database ($PB_WORK/pb_data, copied with SQLite's backup): the migration run a second
#      time (its row in _migrations removed, then migrate up) still leaves one record; migrate down removes the
#      collection; migrate up brings it back with its record.
# Own account (opc1). Run: python3 tools/test/web/opscanarytest.py [server URL], or via tools/verify.sh opscanarytest
# (it needs PB_BIN and PB_WORK as tools/devserver.sh sets them; defaults /home/claude/pbbin/pocketbase, /home/claude/pbtest).
import json, os, shutil, sqlite3, subprocess, sys, tempfile, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
PB_BIN = os.environ.get('PB_BIN') or '/home/claude/pbbin/pocketbase'
PB_WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
MIG = '1765060000_ops_canary.js'
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e:
        b = e.read()
        try: return e.code, json.loads(b or b'null')
        except ValueError: return e.code, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))

# ── 1. The running server ──────────────────────────────────────────────────────
s, col = req('GET', '/api/collections/ops_canary', tok=SU)
check('the collection ops_canary exists', s == 200, [s, col])
rules = {k: (col or {}).get(k, 'missing') for k in ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']}
check('…with all five rules null (superusers only)', all(v is None for v in rules.values()), rules)
fields = [f['name'] for f in (col or {}).get('fields', [])]
check('…and no field beyond its id', fields == ['id'], fields)
s, lst = req('GET', '/api/collections/ops_canary/records', tok=SU)
check('the superuser reads exactly one record, restorecanary01', s == 200 and [r['id'] for r in lst['items']] == ['restorecanary01'], [s, lst])
check('…by id too', req('GET', '/api/collections/ops_canary/records/restorecanary01', tok=SU)[0] == 200)
tp = user('opc1')
for who, tok in [('a signed-out visitor', None), ('a signed-in player', tp)]:
    s, r = req('GET', '/api/collections/ops_canary/records', tok=tok)
    check(who + ' gets nothing from the list', s in (403, 404) or (s == 200 and not r.get('items')), [s, r])
    s, r = req('GET', '/api/collections/ops_canary/records/restorecanary01', tok=tok)
    check('…nor the record by id', s in (403, 404), [s, r])
    s, r = req('POST', '/api/collections/ops_canary/records', {'id': 'fakecanary0001x'}, tok)
    check('…can\'t make one', s in (400, 403, 404), [s, r])
    s, r = req('PATCH', '/api/collections/ops_canary/records/restorecanary01', {}, tok)
    check('…can\'t change it', s in (400, 403, 404), [s, r])
    s, r = req('DELETE', '/api/collections/ops_canary/records/restorecanary01', tok=tok)
    check('…nor delete it', s in (400, 403, 404), [s, r])
check('the record is still there, alone', [r['id'] for r in req('GET', '/api/collections/ops_canary/records', tok=SU)[1]['items']] == ['restorecanary01'])

# ── 2. A copy of the database: run twice, down, up ───────────────────────────────
tmp = tempfile.mkdtemp(prefix='opscanary-')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ['data.db', 'auxiliary.db']:
        src = os.path.join(PB_WORK, 'pb_data', db)
        if os.path.exists(src):
            a, b = sqlite3.connect(src), sqlite3.connect(os.path.join(tmp, 'pb_data', db)); a.backup(b); a.close(); b.close()
    shutil.copytree(os.path.join(PB_WORK, 'pb_migrations'), tmp + '/pb_migrations')
    pb = lambda *a: subprocess.run([PB_BIN, 'migrate', *a, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + tmp + '/pb_migrations'], capture_output=True, text=True, input='y\n', timeout=120)
    q = lambda sql: sqlite3.connect(tmp + '/pb_data/data.db').execute(sql).fetchall()
    has = lambda: bool(q("SELECT 1 FROM _collections WHERE name = 'ops_canary'"))
    rows = lambda: [r[0] for r in q('SELECT id FROM ops_canary')] if has() else None
    check('(the copy has the collection and its record)', rows() == ['restorecanary01'], rows())
    c = sqlite3.connect(tmp + '/pb_data/data.db'); c.execute('DELETE FROM _migrations WHERE file = ?', (MIG,)); c.commit(); c.close()
    r = pb('up')
    check('the migration run a second time succeeds', r.returncode == 0 and bool(q("SELECT 1 FROM _migrations WHERE file = '%s'" % MIG)), r.stdout + r.stderr)
    check('…and still leaves exactly one record', rows() == ['restorecanary01'], rows())
    r = pb('down', '1')
    check('migrate down removes the collection (REVIEW.md R1)', r.returncode == 0 and not has() and not q("SELECT 1 FROM _migrations WHERE file = '%s'" % MIG), [r.stdout + r.stderr, has()])
    r = pb('up')
    check('migrate up brings it back with its one record', r.returncode == 0 and rows() == ['restorecanary01'], [r.stdout + r.stderr, rows()])
    check('…superuser-only again', q("SELECT listRule, viewRule, createRule, updateRule, deleteRule FROM _collections WHERE name = 'ops_canary'") == [(None,) * 5])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
