# Server test of the map name migration's down() (#1039, REVIEW.md R1; server/pb_migrations/1765720000_map_name.js).
# Why: a rollback runs `migrate down 1` with the code rolled back. Only the names may go then: every map, its two files,
# its fog and walls, and the scenes the DM saved must stay, and the migration must run up again cleanly.
#   1 on the running server: a DM uploads a map with a name, fogs it and saves the board as a scene
#   2 on a copy of the database (SQLite backup of $PB_WORK/pb_data, the map's files copied too): migrate down 1: the
#     field is gone; the map's row, its files, the board's fog and the scene (its own copy of the name too) are the same
#   3 migrate up again: the field is back, hidden, at most 60; the map from before reads "" (the board says "Map n")
# Accounts made by the test superuser (REVIEW.md R11). Needs PB_WORK as tools/devserver.sh sets it (default
# /home/claude/pbtest) and its PocketBase binary ($PB_BIN, else $PB_WORK/pocketbase, else /home/claude/pbbin/pocketbase).
# Run: python3 tools/test/web/mapnamedowntest.py [server URL], or bash tools/verify.sh mapnamedowntest.
import json, os, random, shutil, sqlite3, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, user, check, all_ok, form, jpeg, enc
PB_WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
PB_BIN = next(b for b in (os.environ.get('PB_BIN'), PB_WORK + '/pocketbase', '/home/claude/pbbin/pocketbase') if b and os.path.exists(b))
FILE = '1765720000_map_name.js'

# ── 1 a named map, fogged and in a scene ──
td = user('mapdown%04d' % random.randint(0, 9999))[0]
T = req('POST', '/api/tables', {'name': 'Map rollback', 'dm': True}, td)[1]['table']['id']
body, ct = form({'name': 'Abandoned mine'}, [('file', jpeg(1000, 600), 'image/jpeg')])
s, r = req('POST', '/api/board/map/' + T, tok=td, raw=body, ctype=ct); MID = (r or {}).get('id', 'x' * 15)
s2, _ = req('POST', '/api/board/fog', {'table': T, 'fog': {MID: enc(lambda cx, cy: cx < 40, 125, 75)}}, td)
s3, r3 = req('POST', '/api/board/scene', {'table': T, 'op': 'save', 'name': 'Rollback scene'}, td); SC = ((r3 or {}).get('item') or {}).get('id', 'x' * 15)
check('(set-up: a map with a name, fogged, in a saved scene)', [s, s2, s3] == [200] * 3 and req('GET', '/api/collections/board_maps/records/' + MID, tok=td)[1].get('name') == 'Abandoned mine', [s, s2, s3, r, r3])

# ── 2 down on a copy ──
tmp = tempfile.mkdtemp(prefix='mapdown')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ('data.db', 'auxiliary.db'):
        src = os.path.join(PB_WORK, 'pb_data', db)
        if os.path.exists(src):
            x, y = sqlite3.connect(src), sqlite3.connect(os.path.join(tmp, 'pb_data', db)); x.backup(y); x.close(); y.close()
    shutil.copytree(os.path.join(PB_WORK, 'pb_migrations'), tmp + '/pb_migrations')
    def sql(s, *p):
        c = sqlite3.connect(tmp + '/pb_data/data.db')
        try: rows = c.execute(s, p).fetchall(); c.commit(); return rows
        finally: c.close()
    COL = sql("SELECT id FROM _collections WHERE name = 'board_maps'")[0][0]
    store = os.path.join(tmp, 'pb_data', 'storage', COL, MID)
    shutil.copytree(os.path.join(PB_WORK, 'pb_data', 'storage', COL, MID), store)
    field = lambda: next((f for f in json.loads(sql("SELECT fields FROM _collections WHERE name = 'board_maps'")[0][0]) if f['name'] == 'name'), None)
    KEEP = [c[1] for c in sql("PRAGMA table_info(board_maps)") if c[1] != 'name']
    state = lambda: [sql('SELECT %s FROM board_maps ORDER BY id' % ', '.join('"%s"' % c for c in KEEP)), sorted(os.listdir(store)),
                     sql('SELECT id, fog FROM boards ORDER BY id'), sql('SELECT id, data, maps FROM board_scenes ORDER BY id')]
    pb = lambda *a: subprocess.run([PB_BIN, 'migrate', *a, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + tmp + '/pb_migrations'], capture_output=True, text=True, input='y\n', timeout=120)
    before = state()
    check('(the copy has the map, its two files, the fog and the scene with the name)', len([f for f in before[1] if f.endswith('.jpg')]) == 2 and any(MID in str(f) for _, f in before[2])
          and any(i == SC and 'Abandoned mine' in d for i, d, _ in before[3]) and field(), before[1])
    # `migrate down 1` reverts the newest APPLIED migration: make this one the newest on the copy, whatever came after it
    sql("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = ?", FILE)
    r = pb('down', '1')
    check('2 migrate down 1 runs, and the name field is gone', r.returncode == 0 and field() is None and 'name' not in [c[1] for c in sql("PRAGMA table_info(board_maps)")], r.stdout + r.stderr)
    check('2 …every map, its files, the fog and the saved scenes are the same', state() == before)

    # ── 3 up again ──
    r = pb('up'); f = field() or {}
    check('3 migrate up again: the field is back, hidden, at most 60 characters', r.returncode == 0 and f.get('hidden') is True and f.get('max') == 60 and f.get('required') is False, [r.stdout + r.stderr, f])
    check('3 …a map from before has no name, and nothing else changed', sql("SELECT name FROM board_maps WHERE id = ?", MID) == [('',)] and state() == before)
finally:
    shutil.rmtree(tmp, ignore_errors=True)
req('POST', '/api/tables/delete', {'table': T}, td)
sys.exit(0 if all_ok() else 1)
