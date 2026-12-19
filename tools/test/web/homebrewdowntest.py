# Server test of the homebrew migration's down() (#766 slice C, REVIEW.md R1; server/pb_migrations/1765420000_homebrew.js;
# spec: project doc claude/homebrew-items-spec.md rev 3, "Old records, old tabs, migration, down()").
# Why: a rollback runs `migrate down 1` with the code rolled back. The players' accepted gifts must then stay on their
# sheets as plain added items, the h… item pictures (and their files) must go with the collections, and the migration
# must run up again cleanly.
#   1 on the running server: Pip accepts a DM gift whose sheet entry is the largest a gift can make (1,400 bytes), his
#     tracker holds it; the item has a picture
#   2 on a copy of the database (SQLite backup of $PB_WORK/pb_data, the item pictures' files copied too):
#     migrate down 1: homebrew_items and dm_gifts are gone, the h… picture rows and files are gone, item_pics has its
#     old pattern and no homebrew field; Pip's play record is byte for byte the same, and the sheet engine's addBody
#     (src/engine/02-boot.js, which #766 doesn't change: the old code's) keeps the gift whole
#   3 migrate up again: the collections and the new pattern are back, the play record still the same
# Accounts made by the test superuser (REVIEW.md R11). Needs PB_WORK as tools/devserver.sh sets it (default
# /home/claude/pbtest) and its PocketBase binary ($PB_BIN, else $PB_WORK/pocketbase, else /home/claude/pbbin/pocketbase).
# Run: python3 tools/test/web/homebrewdowntest.py [server URL], or bash tools/verify.sh homebrewdowntest.
import json, os, random, shutil, sqlite3, subprocess, sys, tempfile, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, user, check, all_ok, form, jpeg
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
PB_WORK = os.environ.get('PB_WORK') or '/home/claude/pbtest'
PB_BIN = next(b for b in (os.environ.get('PB_BIN'), PB_WORK + '/pocketbase', '/home/claude/pbbin/pocketbase') if b and os.path.exists(b))
SU = _su(); q = urllib.parse.quote
sfx = '%04d' % random.randint(0, 9999)
U = {n: user('hd' + n + sfx) for n in ('dm', 'pip')}
tok = lambda n: U[n][0]
pip = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': U['pip'][1], 'data': {'id': 900000002}, 'visibility': 'party'}, tok('pip'))[1]
s, m = req('POST', '/api/tables', {'name': 'Rollback night', 'dm': True}, tok('dm')); T = m['table']['id']
req('POST', '/api/tables/join', {'code': m['code'], 'character': pip['id']}, tok('pip'))

# ── 1 the largest gift, accepted ──
# the item whose gift entry is exactly 1,400 bytes (homebrew_utils.js entry and size), found as tools/test/homebrew-utils.js does
NODE = r'''
const H = require(process.argv[1]);
const base = { name: 'Flame Tongue Shortsword (homebrew)', filter: 'Weapon', base: 'Shortsword', rarity: 'Rare', attune: true, charges: 50, weight: 2, cost: 5000,
  text: 'Burns. '.repeat(60), sheet: { damage: '1d6', dmgType: 'Piercing', props: ['Finesse', 'Light'], range: 5, attackType: 1, category: 1, bonus: 0 } };
const body = k => { const pad = []; for (let r = k; r > 0; r -= 100) pad.push('p'.repeat(Math.min(100, r)));
  return Object.assign({}, base, { sheet: Object.assign({}, base.sheet, { props: base.sheet.props.concat(pad) }) }); };
const at = k => { try { return H.size(H.entry(H.checkItem(body(k)), { hb: 'x'.repeat(15), tbl: 'x'.repeat(15) })); } catch (_) { return Infinity; } };
let k = 0; while (k < 1500 && at(k) < 1400) k++;
process.stdout.write(JSON.stringify({ size: at(k), body: body(k) }));
'''
big = json.loads(subprocess.run(['node', '-e', NODE, os.path.join(ROOT, 'server', 'pb_hooks', 'homebrew_utils.js')], capture_output=True, text=True, timeout=60).stdout or '{}')
s, r = req('POST', '/api/homebrew', dict(big.get('body') or {}, table=T), tok('dm')); HB = (r or {}).get('item', {}).get('id', 'x' * 15)
body, ct = form({}, [('file', jpeg(64, 64), 'image/jpeg')])
sp = req('POST', '/api/board/map/itempic/hb/' + HB, tok=tok('dm'), raw=body, ctype=ct)[0]
g = ((req('POST', '/api/homebrew/%s/give' % HB, {'table': T, 'to': [pip['id']]}, tok('dm'))[1] or {}).get('gifts') or [{}])[0].get('id', 'x' * 15)
s2, a = req('POST', '/api/dmgifts/%s/accept' % g, {}, tok('pip'))
check('(set-up: an item whose gift entry is 1,400 bytes, with a picture, given to Pip and accepted)', big.get('size') == 1400 and s == 200 and sp == 200 and s2 == 200, [big.get('size'), s, sp, s2])
# Pip's tracker as the sheet saves it after accepting (engine §11 giftsSettle)
now = int(time.time() * 1000); K = 'add-g' + g
inv = dict((a or {}).get('gift', {}).get('item') or {}, id=K, qty=1, **{'from': 'Rollback night'}, equipped=False, attuned=False, added=True)
st = {'hp': 9, 'addm': {K: {'inv': inv, 'had': 0, 'at': now, 't': now + 1}},
      'added': [{'inv': {k: inv.get(k) for k in ('id', 'name', 'qty', 'equipped', 'filter', 'added')}, 'had': 0, 'at': now}], 'at': {'addm.' + K: now + 1}}
s, P = req('POST', '/api/collections/play/records', {'character': pip['id'], 'state': st}, tok('pip')); PID = (P or {}).get('id', 'x' * 15)
check('1 Pip\'s tracker holds the gift (an entry of %d bytes)' % len(json.dumps(st['addm'][K], separators=(',', ':'))), s == 200 and K in (P.get('state') or {}).get('addm', {}), [s, P])

# ── 2 down on a copy ──
tmp = tempfile.mkdtemp(prefix='hbdown')
try:
    os.makedirs(tmp + '/pb_data')
    for db in ('data.db', 'auxiliary.db'):
        src = os.path.join(PB_WORK, 'pb_data', db)
        if os.path.exists(src):
            x, y = sqlite3.connect(src), sqlite3.connect(os.path.join(tmp, 'pb_data', db)); x.backup(y); x.close(); y.close()
    shutil.copytree(os.path.join(PB_WORK, 'pb_migrations'), tmp + '/pb_migrations')
    sql = lambda s, *p: sqlite3.connect(tmp + '/pb_data/data.db').execute(s, p).fetchall()
    PICS = sql("SELECT id FROM _collections WHERE name = 'item_pics'")[0][0]
    pic_ids = [r[0] for r in sql("SELECT id FROM item_pics WHERE homebrew = ?", HB)]
    for i in pic_ids: shutil.copytree(os.path.join(PB_WORK, 'pb_data', 'storage', PICS, i), os.path.join(tmp, 'pb_data', 'storage', PICS, i))
    files = lambda: [i for i in pic_ids if os.path.isdir(os.path.join(tmp, 'pb_data', 'storage', PICS, i)) and os.listdir(os.path.join(tmp, 'pb_data', 'storage', PICS, i))]
    play = lambda: sql("SELECT state FROM play WHERE id = ?", PID)
    before = play()
    check('(the copy has the gift, its picture row and file)', before and K in json.loads(before[0][0]).get('addm', {}) and len(pic_ids) == 1 and files() == pic_ids, [len(before), pic_ids, files()])
    pb = lambda *a: subprocess.run([PB_BIN, 'migrate', *a, '--dir=' + tmp + '/pb_data', '--migrationsDir=' + tmp + '/pb_migrations'], capture_output=True, text=True, input='y\n', timeout=120)
    has = lambda n: bool(sql("SELECT 1 FROM _collections WHERE name = ?", n))
    pattern = lambda: next((f.get('pattern') for f in json.loads(sql("SELECT fields FROM _collections WHERE name = 'item_pics'")[0][0]) if f.get('name') == 'item'), None)
    # `migrate down 1` reverts the newest APPLIED migration: make the homebrew one the newest on the copy first, as
    # uploadreporttest does (later migrations, e.g. #160's 1765500000_staff_notify.js, were applied after it)
    # A rollback takes the newer migrations that edit its rule down first, newest first: #960's 1765710000_hb_pics_tables.js
    newest = lambda f: (lambda c: (c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = ?", (f,)), c.commit(), c.close()))(sqlite3.connect(tmp + '/pb_data/data.db'))
    newest('1765710000_hb_pics_tables.js'); r0 = pb('down', '1')
    check('2 #960\'s rule change goes down first', r0.returncode == 0, r0.stdout + r0.stderr)
    newest('1765420000_homebrew.js')
    r = pb('down', '1')
    check('2 migrate down 1 runs', r.returncode == 0, r.stdout + r.stderr)
    check('2 …homebrew_items and dm_gifts are gone', not has('homebrew_items') and not has('dm_gifts'))
    check('2 …the h… picture rows and their files are gone', not sql("SELECT 1 FROM item_pics WHERE item LIKE 'h%'") and files() == [], files())
    check('2 …item_pics has its old pattern and no homebrew field', pattern() == '^(d[0-9]{1,12}|custom-[0-9]{1,15})$'
          and 'homebrew' not in sql("SELECT fields FROM _collections WHERE name = 'item_pics'")[0][0], pattern())
    after = play()
    check('2 …Pip\'s play record is unchanged', after == before)
    BOOT = r'''
const fs = require('fs'), src = fs.readFileSync(process.argv[1], 'utf8');
const E = new Function(src.slice(src.indexOf('const ADD_MAX'), src.indexOf("// a value's own change time")) + '; return { addBody };')();
const st = JSON.parse(process.argv[2]), id = process.argv[3], b = E.addBody(st.addm[id], id);
process.stdout.write(JSON.stringify(b ? b.inv : null));
'''
    kept = json.loads(subprocess.run(['node', '-e', BOOT, os.path.join(ROOT, 'src', 'engine', '02-boot.js'), after[0][0] if after else '{}', K], capture_output=True, text=True, timeout=60).stdout or 'null')
    check('2 …and the sheet engine (old code) keeps the gift whole as an added item', bool(kept) and kept.get('name') == inv.get('name') and kept.get('text') == inv.get('text')
          and kept.get('props') == inv.get('props'), kept and {k: kept[k] for k in ('name', 'qty')})

    # ── 3 up again ──
    r = pb('up')
    check('3 migrate up again runs: the collections and the new pattern are back, the play record still the same', r.returncode == 0 and has('homebrew_items') and has('dm_gifts')
          and pattern() == '^(d[0-9]{1,12}|custom-[0-9]{1,15}|h[a-z0-9]{15})$' and play() == before, r.stdout + r.stderr)
finally:
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(0 if all_ok() else 1)
