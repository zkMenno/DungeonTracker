# Server test of the one-off name clear (#922; Menno, 15 Dec: "clear them now"; server/pb_migrations/1765330000_clear_user_names.js).
# Why: the migration deletes data and can't be undone, so this pins that it empties every users.name (superuser-set
# ones included), touches no other field of any account, and that a second run changes nothing.
# How it runs the migration on data that exists: it forgets the migration was applied (its row in _migrations, in the
# test server's own data.db, $PB_WORK/pb_data, tools/devserver.sh: never a real server) and restarts the server with
# tools/devserver.sh, which applies it again before serving (as prefsstriptest.py does).
# Invented accounts (cln<x><n>).
# Run: python3 tools/test/web/clearnamestest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh clearnamestest
import os, random, sqlite3, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok, _su   # the shared test helpers (#534)

MIG = '1765330000_clear_user_names.js'
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
WORK = os.environ.get('PB_WORK', '/home/claude/pbtest')
PIDF = os.environ.get('PB_PID', '/tmp/pb.pid')

def rerun():
    """Forget the migration ran, then restart the server: devserver.sh applies it again (migrate up) before serving."""
    env = dict(os.environ)
    try:   # the same per-address limits switch as the server running now (verify.sh and test.sh start it with it off)
        with open('/proc/%s/environ' % open(PIDF).read().strip(), 'rb') as f:
            for kv in f.read().split(b'\0'):
                if kv.startswith(b'DT_TEST_NO_LIMITS='): env['DT_TEST_NO_LIMITS'] = kv.split(b'=', 1)[1].decode()
    except OSError: pass
    db = sqlite3.connect(os.path.join(WORK, 'pb_data', 'data.db'), timeout=30)
    with db: db.execute('DELETE FROM _migrations WHERE file = ?', (MIG,))
    db.close()
    up = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh')], env=env, capture_output=True, text=True)
    check('the server starts again with the migration applied', up.returncode == 0, up.stderr[-400:])
    global SU; _su.__defaults__[0].clear(); SU = _su()   # (devserver.sh upserts the test superuser: its old token is void)

SU = _su()
sfx = '%04d' % random.randint(0, 9999)
ids = [user('cln%s%s' % (x, sfx))[1] for x in 'abc']
U = '/api/collections/users/records/'
get = lambda i: req('GET', U + i, tok=SU)[1]

# A and B get a name the way one could still be there: set by a superuser (a player's own change is blanked since #602).
for i, nm in zip(ids[:2], ['Kept Name A', 'A Very Long Kept Name That Someone Typed In Through The API ✨']):
    s, d = req('PATCH', U + i, {'name': nm}, SU)
    check('set-up: the superuser gives %s a name' % i, s == 200 and d.get('name') == nm, [s, d])
before = {i: get(i) for i in ids}
check('set-up: C has no name', not before[ids[2]].get('name'), before[ids[2]])

rerun()
after = {i: get(i) for i in ids}
for i in ids:
    check('%s: name is empty after the migration' % i, after[i].get('name') == '', after[i].get('name'))
    rest = lambda d: {k: v for k, v in d.items() if k != 'name'}
    check('%s: every other field is as it was (email, username, units, verified, updated, …)' % i, rest(after[i]) == rest(before[i]),
          [rest(before[i]), rest(after[i])])

rerun()
again = {i: get(i) for i in ids}
check('a second run changes nothing', again == after, [after, again])

sys.exit(0 if all_ok() else 1)
