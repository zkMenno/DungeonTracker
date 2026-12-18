# Server test of imperial by default (#969 item 3; Menno, 18 Dec: "all accounts switch to imperial", sheet overrides
# cleared; server/pb_migrations/1765600000_units_imperial.js).
# Why: the migration rewrites every account and every character, so this pins that a metric account becomes imperial,
# every character's own units choice is cleared, nothing else on the records changes, a second run changes nothing,
# and down() puts the accounts back to empty (metric under the old code).
# How it runs the migration on data that exists: as clearnamestest.py (forget it ran, restart with tools/devserver.sh,
# which applies it again; the test server's own data, never a real server). down() runs on a copy of the data with
# `pocketbase migrate down 1`, as uploadreporttest.py does.
# Invented accounts (unt<x><n>).
# Run: python3 tools/test/web/unitsdefaulttest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh unitsdefaulttest
import os, random, shutil, sqlite3, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok, _su   # the shared test helpers (#534)

MIG = '1765600000_units_imperial.js'
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
WORK = os.environ.get('PB_WORK', '/home/claude/pbtest')
PIDF = os.environ.get('PB_PID', '/tmp/pb.pid')
DATA = os.path.join(WORK, 'pb_data')

def rerun():
    """Forget the migration ran, then restart the server: devserver.sh applies it again (migrate up) before serving."""
    env = dict(os.environ)
    try:   # the same per-address limits switch as the server running now
        with open('/proc/%s/environ' % open(PIDF).read().strip(), 'rb') as f:
            for kv in f.read().split(b'\0'):
                if kv.startswith(b'DT_TEST_NO_LIMITS='): env['DT_TEST_NO_LIMITS'] = kv.split(b'=', 1)[1].decode()
    except OSError: pass
    db = sqlite3.connect(os.path.join(DATA, 'data.db'), timeout=30)
    with db: db.execute('DELETE FROM _migrations WHERE file = ?', (MIG,))
    db.close()
    up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=env, capture_output=True, text=True)
    check('the server starts again with the migration applied', up.returncode == 0, up.stderr[-400:])
    global SU; _su.__defaults__[0].clear(); SU = _su()

SU = _su()
sfx = '%04d' % random.randint(0, 9999)
(ta, a), (tb, b) = user('unta' + sfx), user('untb' + sfx)
U, C = '/api/collections/users/records/', '/api/collections/characters/records'
# A picked metric for the account and for one sheet; B never picked (empty) and set imperial on one sheet
check('set-up: A picks metric for the account', req('PATCH', U + a, {'units': 'metric'}, ta)[1].get('units') == 'metric')
mk = lambda tok, owner, ddb, u: req('POST', C, {'ddb_id': ddb, 'owner': owner, 'pack': 'bare', 'data': {'id': ddb}, 'visibility': 'private', 'units': u}, tok)[1]
# (characters from the saved D&D Beyond answers, tools/test/fixtures/ddb)
ca, cb, cc = mk(ta, a, 900000002, 'metric'), mk(tb, b, 900000002, 'imperial'), mk(ta, a, 900000003, '')
check('set-up: three sheets, own units metric, imperial and none', [x.get('units') for x in (ca, cb, cc)] == ['metric', 'imperial', ''], [ca, cb, cc])
gu = lambda i: req('GET', U + i, tok=SU)[1]
gc = lambda i: req('GET', C + '/' + i, tok=SU)[1]
before = {i: gu(i) for i in (a, b)}; cbefore = {x['id']: gc(x['id']) for x in (ca, cb, cc)}

rerun()
after = {i: gu(i) for i in (a, b)}; cafter = {i: gc(i) for i in cbefore}
check('#969 A (metric) and B (empty) are both imperial after the migration', [after[a].get('units'), after[b].get('units')] == ['imperial', 'imperial'], after)
check('#969 every sheet\'s own units choice is cleared', all(c.get('units') == '' for c in cafter.values()), cafter)
rest = lambda d: {k: v for k, v in d.items() if k != 'units'}
check('every other field of the accounts and sheets is as it was (updated too)', all(rest(after[i]) == rest(before[i]) for i in after)
      and all(rest(cafter[i]) == rest(cbefore[i]) for i in cafter), [before, after])
check('a player can still pick metric afterwards', req('PATCH', U + a, {'units': 'metric'}, ta)[1].get('units') == 'metric')
req('PATCH', U + a, {'units': 'imperial'}, ta)
mid = ({i: gu(i) for i in (a, b)}, {i: gc(i) for i in cbefore})
rerun()
check('a second run changes nothing', ({i: gu(i) for i in (a, b)}, {i: gc(i) for i in cbefore}) == mid)

# down() and up() on a copy of the data (the newest applied migration on the copy is made this one first)
PB = os.environ.get('PB_BIN', '/home/claude/pbbin/pocketbase'); MDIR = os.path.join(WORK, 'pb_migrations')
tmp = tempfile.mkdtemp(prefix='untmig'); os.makedirs(os.path.join(tmp, 'pb_data'))
for f in ('data.db', 'auxiliary.db'):
    src = sqlite3.connect(os.path.join(DATA, f)); dst = sqlite3.connect(os.path.join(tmp, 'pb_data', f)); src.backup(dst); dst.close(); src.close()
def units(i):
    c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db')); v = c.execute('SELECT units FROM users WHERE id = ?', (i,)).fetchone()[0]; c.close(); return v
c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db'))
c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = ?", (MIG,)); c.commit(); c.close()
dn = subprocess.run([PB, 'migrate', 'down', '1', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MDIR], capture_output=True, text=True, input='y\n')
check('migration down: accounts back to empty (metric under the old code)', dn.returncode == 0 and units(a) == '' and units(b) == '', [dn.returncode, dn.stderr[-300:], units(a)])
upm = subprocess.run([PB, 'migrate', 'up', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MDIR], capture_output=True, text=True)
check('…and up again: imperial', upm.returncode == 0 and units(a) == 'imperial', [upm.returncode, upm.stderr[-300:], units(a)])
shutil.rmtree(tmp, ignore_errors=True)

for x in (ca, cb, cc): req('DELETE', C + '/' + x['id'], tok=SU)
sys.exit(0 if all_ok() else 1)
