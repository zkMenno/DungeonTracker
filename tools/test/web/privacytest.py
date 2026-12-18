# The Privacy page's promises about what is kept and for how long, checked on the server (#84, 12 Nov):
#   • feedback keeps at most 12 months: the daily clean-up (feedback.pb.js feedback-cleanup) deletes older notes
#   • deleting an account blanks its name, emails and characters in the staff log (admin_utils.js forgetPlayer) on the
#     rows that carry its id; staff rows, rows without its id and other players' rows stay as they are (older rows were
#     filled in or blanked once by pb_migrations/1763900001_admin_log_player.js)
#   • a player downloads their own feedback (GET /api/account/feedback, for "Download my data"), and only their own
#   • outside logins map no display name (also in sweeptest.py) and no stored account has one
# Why: each is a sentence on the Privacy page that only held by reading the code.
# Backdates and seeds rows straight in the test server's database file ($PB_WORK/pb_data/data.db), as signintest.py
# does. Invented accounts (pva, pvb). Run: python3 tools/test/web/privacytest.py [server URL], or via bash tools/test.sh web.
import json, os, sqlite3, sys, time, urllib.request, urllib.error, urllib.parse
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
DB = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as x: t = x.read(); return x.status, (json.loads(t) if t else {})
    except urllib.error.HTTPError as e:
        t = e.read();
        try: return e.code, json.loads(t)
        except Exception: return e.code, {}
failed = 0
def check(name, cond, got=None):
    global failed
    if not cond: failed += 1
    print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
def db(): return sqlite3.connect(DB, timeout=10)
def user(n):
    s,l = req('GET','/api/collections/users/records?filter='+urllib.parse.quote("email='"+n+"@example.test'"),tok=SU)
    for u in (l or {}).get('items', []): req('DELETE','/api/collections/users/records/'+u['id'],tok=SU)
    s,u = req('POST','/api/collections/users/records',{'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n,'username':n+'player'},SU)
    return u['id']
ia, ib = user('pva'), user('pvb')
ta = req('POST','/api/collections/users/auth-with-password',{'identity':'pva@example.test','password':'Passw0rd-pva'})[1]['token']

# ── Your own feedback, for Download my data ──
req('POST','/api/collections/feedback/records',{'kind':'bug','text':'privacy test: mine','author':ia},SU)   # (as the superuser: no per-IP limit, other tests send feedback too)
req('POST','/api/collections/feedback/records',{'kind':'idea','text':'privacy test: someone else’s','author':ib},SU)
s,mine = req('GET','/api/account/feedback',tok=ta)
check('a player gets their own feedback for the download', s==200 and [x['text'] for x in mine.get('items',[])]==['privacy test: mine'], mine)
s,_ = req('GET','/api/account/feedback'); check('…and signed out, nobody does', s in (401,403), s)

# ── Feedback: 12 months at most ──
ids = []
for t in ('thirteen months old', 'eleven months old', 'from today'):
    s,f = req('POST','/api/collections/feedback/records',{'kind':'idea','text':'privacy test: '+t},SU); ids.append(f.get('id'))
check('three feedback notes sent', all(ids), ids)
try:
    c = db()
    c.execute("UPDATE feedback SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-396 days') WHERE id = ?", (ids[0],))
    c.execute("UPDATE feedback SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-335 days') WHERE id = ?", (ids[1],))
    c.commit(); c.close(); dated = True
except Exception as e: dated = False; print('(could not backdate rows in '+DB+': '+str(e)+')')
check('two notes backdated in the test database (13 and 11 months)', dated)
s,_ = req('POST','/api/crons/feedback-cleanup',{},SU); check('the daily feedback clean-up runs', s==204, s)
for _ in range(50):   # the cron route runs the job in the background (since #188 it deletes note by note): wait up to 5 s
    if req('GET','/api/collections/feedback/records/'+str(ids[0]),tok=SU)[0] == 404: break
    time.sleep(0.1)
left = [i for i in ids if req('GET','/api/collections/feedback/records/'+str(i),tok=SU)[0]==200]
check('feedback older than 12 months is deleted', ids[0] not in left, left)
check('…11 months old and today’s stay', ids[1] in left and ids[2] in left, left)
for i in left: req('DELETE','/api/collections/feedback/records/'+i,tok=SU)

# ── Staff log: a deleted account leaves no name, email or character ──
rows = [  # (player, action, target, detail): what the log would hold
    (ia, 'email', 'pvaplayer', 'pva@example.test → pva2@example.test'),           # a new row, with the account's id
    (ia, 'unshare', 'pvaplayer', 'Pip (D&D Beyond 900000002), was public'),
    ('', 'logout', 'pvaplayer', ''),                                               # no id: left alone (a reused name)
    ('', 'limits', 'pva@example.test', ''),
    ('', 'staff-add', 'pva@example.test', 'moderator'),                            # a staff action with the same address: stays
    (ib, 'logout', 'pvbplayer', ''),                                               # another player's: stays
]
try:
    c = db()
    for i, (pl, a, t, d) in enumerate(rows):
        c.execute("INSERT INTO admin_log (id, actor, action, target, detail, player, created) VALUES (?, 'privacy test', ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%fZ','now'))",
                  ('pvtest%09d' % i, a, t, d, pl))
    c.commit(); c.close(); seeded = True
except Exception as e: seeded = False; print('(could not seed admin_log: '+str(e)+')')
check('six staff log rows seeded', seeded)
s,_ = req('DELETE','/api/collections/users/records/'+ia,tok=SU); check('the first account is deleted', s==204, s)
c = db(); got = {r[0]: r[1:] for r in c.execute("SELECT id, target, detail FROM admin_log WHERE id LIKE 'pvtest%'")}; c.close()
gone = lambda i: got.get('pvtest%09d' % i)
check('rows with the account’s id: no username, email or character left', all(gone(i) == ('(deleted account)', '') for i in (0, 1)), got)
check('rows without its id are left alone (a username can be taken again by someone else)', gone(2) == ('pvaplayer', '') and gone(3) == ('pva@example.test', ''), got)
check('…a staff action on the same address and another player’s row stay as they were', gone(4) == ('pva@example.test', 'moderator') and gone(5) == ('pvbplayer', ''), got)
check('the rows themselves stay (who did what, and when)', len(got) == 6, got)
c = db(); c.execute("DELETE FROM admin_log WHERE id LIKE 'pvtest%'"); c.commit(); c.close()

# ── Outside logins: no display name kept ──
s,u = req('GET','/api/collections/users',tok=SU)
check('outside logins map no display name', s==200 and not (((u or {}).get('oauth2') or {}).get('mappedFields') or {}).get('name'), (u or {}).get('oauth2'))
c = db(); n = c.execute("SELECT count(*) FROM users WHERE name != ''").fetchone()[0]; c.close()
check('no account has a stored display name', n == 0, n)
req('DELETE','/api/collections/users/records/'+ib,tok=SU)
# ── Who sees a roll "to the DM": the co-DM gets the DM's feed (#419, server/pb_hooks/table.pb.js; codmscreentest), so
# every text that tells a player who sees such a roll names the co-DM too (#449, Menno 28 Nov) ──
TXT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'src', 'text')
def text(f, *ks):
    with open(os.path.join(TXT, f + '.json'), encoding='utf-8') as fh: v = json.load(fh)
    for k in ks: v = v[k]
    return v
for f, ks in [('sheet', ('shared', 'toDm')), ('sheet', ('shared', 'toDmOnly')), ('sheet', ('turns', 'hiddenNum')), ('rolls', ('own', 'toDm')), ('legal', ('stored', 'rollsWhyDmOnly'))]:
    try: t = text(f, *ks)
    except (KeyError, OSError) as e: t = 'missing: ' + str(e)
    check(f + '.' + '.'.join(ks) + ' says the co-DM sees rolls to the DM too', 'co-DM' in t, t)
print('ALL PASS' if not failed else str(failed)+' FAILED'); sys.exit(1 if failed else 0)
