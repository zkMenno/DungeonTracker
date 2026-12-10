# Server test of the account-keys strip (#699 Account prefs, slice B2, D2 (c), Menno 8 Dec;
# server/pb_migrations/1765300000_prefs_strip.js; spec: the project doc claude/account-prefs-spec.md, "Migration").
# Why: the migration rewrites every play record and can't be undone, so this pins what it copies and what it removes:
# per account, the newest timed look across all its characters lands on user_prefs; an untimed key only comes from the
# most recently saved record and only fills a key the account doesn't have; a newer value already on the account stays;
# a bad value is never stored; every play record loses the account keys and their change times (and its rev goes up, so
# an open page re-reads instead of saving over it); per-character keys (gearOrd) stay; another account gets only its
# own keys; a second run changes nothing.
# How it runs the migration on data that exists: it forgets the migration was applied (its row in _migrations, in the
# test server's own data.db, $PB_WORK/pb_data, tools/devserver.sh: never a real server) and restarts the server with
# tools/devserver.sh, which applies it again before serving (keeping the per-address limits switch the server had).
# Invented accounts (pst<x><n>), the saved D&D Beyond answers for 900000001 and 900000002.
# Run: python3 tools/test/web/prefsstriptest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh prefsstriptest
import os, json, random, sqlite3, subprocess, sys, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok, _su   # the shared test helpers (#534)

MIG = '1765300000_prefs_strip.js'
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
WORK = os.environ.get('PB_WORK', '/home/claude/pbtest')
PIDF = os.environ.get('PB_PID', '/tmp/pb.pid')
ACCOUNT = ['skin', 'theme', 'lookDice', 'asked', 'snd', 'myDice', 'dice', 'diceAuto', 'dicePrompted', 'diceBySkin', 'diceOrder',
           'diceGroupOrder', 'rolling', 'askAdv', 'rollSpeed', 'othersDice', 'growN', 'qrSort', 'skSort']   # prefs_utils KEYS minus foe*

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
(ta, ia), (tb, ib) = user('psta' + sfx), user('pstb' + sfx)
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'pack': 'bare', 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
P = '/api/collections/play/records'
play = lambda tok, ch, state: req('POST', P, {'character': ch['id'], 'state': state}, tok)[1]
getp = lambda rid: req('GET', P + '/' + rid, tok=SU)[1]
prefs = lambda owner: (req('GET', '/api/collections/user_prefs/records?filter=' + urllib.parse.quote('owner="%s"' % owner), tok=SU)[1].get('items') or [{}])[0]
T = int(time.time() * 1000) - 3600000

# Account A: two characters. X saved first (older), Y saved last (the most recent record).
X, Y, Z = mk(ta, ia, 900000001), mk(ta, ia, 900000002), mk(tb, ib, 900000001)
px = play(ta, X, {'hp': 7, 'pref': {'skin': 'forest', 'theme': 'dark', 'growN': 99, 'skSort': 'lvl', 'gearOrd': {'w': ['a', 'b']}},
                  'at': {'pref.skin': T + 10, 'pref.theme': T + 1, 'pref.growN': T + 5, 'pref.gearOrd': T, 'hp': T},
                  'by': {'pref.skin': 'devx', 'hp': 'devx'}})
py = play(ta, Y, {'pref': {'skin': 'night', 'theme': 'light', 'qrSort': 'name', 'rolling': 'auto', 'gearOrd': {'w': ['c']}},
                  'at': {'pref.skin': T + 5, 'pref.theme': T + 20, 'pref.gearOrd': T}})
# Account B: one character, its own look.
pz = play(tb, Z, {'pref': {'skin': 'ember', 'diceAuto': True, 'gearOrd': {'w': ['z']}}, 'at': {'pref.skin': T + 50, 'pref.gearOrd': T}})
# A's account already holds a newer theme and a rolling choice (set on another device since).
s, r = req('POST', '/api/prefs', {'p': {'theme': 'auto', 'rolling': 'own'}, 'at': {'theme': T + 100, 'rolling': T + 100}}, ta)
check('set-up: A\'s account holds a newer theme and a rolling choice', s == 200 and r['p'] == {'theme': 'auto', 'rolling': 'own'}, [s, r])
check('set-up: three play records, Y saved after X', all(isinstance(p, dict) and p.get('id') for p in (px, py, pz)) and py['updated'] > px['updated'], [px, py, pz])
rev0 = {k: getp(p['id'])['rev'] for k, p in (('x', px), ('y', py), ('z', pz))}

rerun()

a, b = prefs(ia), prefs(ib)
ap, aat = (a.get('data') or {}).get('p', {}), (a.get('data') or {}).get('at', {})
check('the newer timed look across A\'s characters lands on the account (X\'s skin, with its time)', ap.get('skin') == 'forest' and aat.get('skin') == T + 10, a)
check('a newer value already on the account is not overwritten (theme stays auto)', ap.get('theme') == 'auto' and aat.get('theme') == T + 100, a)
check('an untimed key from the newest record fills a key the account lacked (qrSort, untimed)', ap.get('qrSort') == 'name' and 'qrSort' not in aat, a)
check('…but never one the account has (rolling stays own)', ap.get('rolling') == 'own', a)
check('an untimed key from an older record is not taken (skSort)', 'skSort' not in ap, a)
check('a bad value is not stored (growN 99)', 'growN' not in ap, a)
check('per-character keys never reach the account (gearOrd)', 'gearOrd' not in ap, a)
check('B gets its own record with only its own keys', b.get('owner') == ib and (b.get('data') or {}).get('p') == {'skin': 'ember', 'diceAuto': True}
      and (b.get('data') or {}).get('at') == {'skin': T + 50}, b)

after = {k: getp(p['id']) for k, p in (('x', px), ('y', py), ('z', pz))}
for k, g in after.items():
    S = g.get('state') or {}
    check('record %s: no account keys left in S.pref, nor their change times in S.at' % k,
          not any(n in S.get('pref', {}) for n in ACCOUNT) and not any(('pref.' + n) in S.get('at', {}) for n in ACCOUNT), S)
    check('record %s: gearOrd and its time stay' % k, 'gearOrd' in S.get('pref', {}) and S.get('at', {}).get('pref.gearOrd') == T, S)
    check('record %s: rev went up by one (an open page re-reads before saving)' % k, g.get('rev') == rev0[k] + 1, [rev0[k], g.get('rev')])
Sx = after['x']['state']
check('record x: the rest of the tracker is as it was (hp, its time and maker; the skin\'s maker gone)',
      Sx.get('hp') == 7 and Sx['at'].get('hp') == T and Sx.get('by') == {'hp': 'devx'}, Sx)
check('record z: B\'s gearOrd is still B\'s', after['z']['state']['pref']['gearOrd'] == {'w': ['z']}, after['z']['state'])

# A second run changes nothing
before2 = (prefs(ia), prefs(ib), [getp(p['id']) for p in (px, py, pz)])
rerun()
after2 = (prefs(ia), prefs(ib), [getp(p['id']) for p in (px, py, pz)])
check('a second run changes nothing (both accounts\' settings, the three records, their rev and updated)', before2 == after2, [before2, after2])

sys.exit(0 if all_ok() else 1)
