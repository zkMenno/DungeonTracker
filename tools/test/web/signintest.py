# Server test of the player sign-in log (job #63; pb_migrations/1763800000_signins.js, pb_hooks/signins.pb.js).
# Why: it's account data, so it pins who can see it and that only the server writes it. A password sign-in and an
# emailed-code sign-in each add exactly one row (time and method), for that player only; staying signed in (token
# refresh) and a wrong password add none; another player and a signed-out visitor see none of them; nobody writes,
# changes or deletes a row through the API; the nightly clean-up drops rows older than 90 days and keeps newer ones;
# staff read the last 20 on the player's admin page and players can't; deleting the account takes its rows with it.
# The clean-up test backdates two rows straight in the test server's database file ($PB_WORK/pb_data/data.db,
# default /home/claude/pbtest, as tools/devserver.sh makes it): the API can't set a "created" date, on purpose.
# Reads codes from the mail sink ($MAILSINK, default /tmp/mailsink.txt; tools/test.sh starts it). Own accounts (sin*).
# Run: python3 tools/test/web/signintest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, os, re, sqlite3, sys, time, urllib.request, urllib.error, urllib.parse
import hmac, hashlib, base64, struct
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
DB = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
req('PATCH','/api/settings',{'meta':{'senderName':'Dungeon Tracker','senderAddress':'sheets@example.test'},
    'smtp':{'enabled':True,'host':'127.0.0.1','port':int(os.environ.get('MAILSINK_PORT','2525'))}},SU)
pw = lambda n: 'Passw0rd-'+n
signin = lambda n: req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':pw(n)})
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
# Signs up <n>@example.test and signs in with the password: (token, user id).
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':pw(n),'passwordConfirm':pw(n)}, _su())
    s,d = signin(n); return d['token'], d['record']['id']
# The newest sign-in code mailed to addr that isn't old.
def otpcode(addr, old=None, tries=25):
    for _ in range(tries):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
        if m and m.group(1) != old: return m.group(1)
        time.sleep(0.2)
    return None
# What a token may list of the log (all of it, newest first): [(id, user, method)].
def rows(tok, f=None):
    s,d = req('GET','/api/collections/signins/records?perPage=200&sort=-created'+('&filter='+urllib.parse.quote(f) if f else ''),tok=tok)
    return [(x['id'], x['user'], x['method']) for x in (d or {}).get('items',[])] if s==200 else None
# Every row of one player, as the superuser sees it.
allof = lambda uid: rows(SU, "user='"+uid+"'")

(ta,ia),(tb,ib) = user('sina'), user('sinb')
check('signing up and in with a password logs one sign-in, "password"', [r[2] for r in allof(ia)]==['password'], allof(ia))

# ── What counts ──
s,d = signin('sina'); ta = d['token']
check('a password sign-in adds one row for that player', [r[2] for r in allof(ia)]==['password','password'], allof(ia))
s,_ = req('POST','/api/collections/users/auth-refresh',{},ta)
check('staying signed in (token refresh) is not a sign-in', s==200 and len(allof(ia))==2, [s, allof(ia)])
s,_ = req('POST','/api/collections/users/auth-with-password',{'identity':'sina@example.test','password':'wrong-guess'})
check('a wrong password adds nothing', s==400 and len(allof(ia))==2)
before = otpcode('sina@example.test', tries=1)   # a code left in the mail file by an earlier run doesn't count
s,o = req('POST','/api/collections/users/request-otp',{'email':'sina@example.test'}); c = otpcode('sina@example.test', before)
s,d = req('POST','/api/collections/users/auth-with-otp',{'otpId':(o or {}).get('otpId',''),'password':c or '000000'})
check('an emailed-code sign-in adds one row, "code"', s==200 and [r[2] for r in allof(ia)][:1]==['code'] and len(allof(ia))==3, [s, allof(ia)])
ta = (d or {}).get('token', ta)   # the first code proves the address and ends older sessions (ddb.pb.js): use this one
check('…and nothing for the other player', [r[2] for r in allof(ib)]==['password'], allof(ib))

# ── Who sees them ──
mine_a, mine_b = rows(ta), rows(tb)
check('a player lists their own sign-ins, newest first', [r[2] for r in mine_a]==['code','password','password'] and all(r[1]==ia for r in mine_a), mine_a)
check('another player lists none of them', mine_b is not None and all(r[1]==ib for r in mine_b) and len(mine_b)==1, mine_b)
check('…not even by asking for them by player', rows(tb, "user='"+ia+"'")==[])
s,_ = req('GET','/api/collections/signins/records/'+mine_a[0][0],tok=tb); check('…nor by opening one', s==404, s)
check('a signed-out visitor lists none', rows(None)==[])
s,x = req('GET','/api/collections/signins/records/'+mine_a[0][0],tok=ta)
check('a row holds the time and method only (no IP, no device)', s==200 and set(x)-{'collectionId','collectionName','id'}=={'user','method','created'}, x)

# ── Nobody writes through the API (only the hook) ──
s,_ = req('POST','/api/collections/signins/records',{'user':ia,'method':'password'},ta); check('a player can’t add a row for themselves', s in (400,403), s)
s,_ = req('POST','/api/collections/signins/records',{'user':ib,'method':'google'},ta); check('…or for someone else', s in (400,403), s)
s,_ = req('POST','/api/collections/signins/records',{'user':ia,'method':'password'}); check('…nor can a visitor', s in (400,403), s)
s,_ = req('PATCH','/api/collections/signins/records/'+mine_a[0][0],{'method':'google'},ta); check('a player can’t change their own row', s in (403,404), s)
s,_ = req('DELETE','/api/collections/signins/records/'+mine_a[0][0],tok=ta); check('…or delete it', s in (403,404), s)
s,_ = req('DELETE','/api/collections/signins/records/'+mine_a[0][0],tok=tb); check('…and another player can’t either', s in (403,404), s)
check('…so the log is unchanged', [r[2] for r in allof(ia)]==['code','password','password'])
s,col = req('GET','/api/collections/signins',tok=SU)
check('the collection has no create, update or delete rule', s==200 and col['createRule'] is None and col['updateRule'] is None and col['deleteRule'] is None, col)
meth = next((f for f in (col.get('fields') or []) if f.get('name')=='method'), {})
check('each social sign-in has its own method, Twitch included (#571), and the rest is "other"', meth.get('values')==['password','code','google','apple','discord','twitch','other'], meth.get('values'))

# ── 90 days, then the nightly clean-up ──
old, edge = mine_a[2][0], mine_a[1][0]
try:
    db = sqlite3.connect(DB, timeout=10)
    db.execute("UPDATE signins SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-91 days') WHERE id = ?", (old,))
    db.execute("UPDATE signins SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-89 days') WHERE id = ?", (edge,))
    db.commit(); db.close(); dated = True
except Exception as e: dated = False; print('(could not backdate rows in '+DB+': '+str(e)+')')
check('two rows backdated in the test database (91 and 89 days)', dated)
s,_ = req('POST','/api/crons/signin-log-cleanup',{},SU); check('the nightly clean-up runs', s==204, s)
# PocketBase's cron route starts the job in the background and answers 204 at once (apis/cron.go, FireAndForget), so
# wait for the job's result, up to 5 s, before checking what is left (#440; the same race privacytest fixed in #206).
for _ in range(50):
    left = [r[0] for r in allof(ia)]
    if old not in left: break
    time.sleep(0.1)
check('a row older than 90 days is deleted', old not in left, left)
check('…a row of 89 days stays, and so does today’s', edge in left and mine_a[0][0] in left, left)

# ── Staff read them; players can't ──
SEC = base64.b32encode(os.urandom(20)).decode().rstrip('=')
# The authenticator code for SEC now (RFC 6238, as admintest.py checks).
def totp(secret):
    h = hmac.new(base64.b32decode(secret + '=' * (-len(secret) % 8)), struct.pack('>Q', int(time.time()//30)), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000)
mail = 'sin-staff-'+os.urandom(3).hex()+'@example.test'
s,st = req('POST','/api/collections/staff/records',{'email':mail,'password':'Staff-Pass-1234','passwordConfirm':'Staff-Pass-1234','role':'moderator','name':'Sin Mod','totp_secret':SEC},SU)
s,t = req('POST','/api/admin/login',{'email':mail,'password':'Staff-Pass-1234'})
s,v = req('POST','/api/admin/login/verify',{'ticket':(t or {}).get('ticket',''),'method':'app','code':totp(SEC)})
TS = (v or {}).get('token'); check('a moderator signs in to the site admin (test setup)', s==200 and TS, v)
s,d = req('GET','/api/admin/users/'+ia+'/signins',tok=TS)
check('staff see the player’s sign-ins on their page: time and method, newest first', s==200 and [x['method'] for x in d['items']]==['code','password']
      and all(set(x)=={'method','created'} for x in d['items']), d)
s,d = req('GET','/api/admin/users/'+ia+'/signins',tok=ta); check('a player gets nothing from that admin route', s in (401,403,404), s)
s,d = req('GET','/api/admin/users/'+ia+'/signins'); check('…nor does a visitor', s in (401,403,404), s)
req('DELETE','/api/collections/staff/records/'+(st or {}).get('id',''),tok=SU)

# ── Deleting the account takes its sign-ins along ──
s,_ = req('DELETE','/api/collections/users/records/'+ib,tok=SU)   # (the superuser: a player's own delete needs an emailed code since #453)
check('a deleted account leaves no sign-ins behind', s==204 and allof(ib)==[], [s, allof(ib)])
sys.exit(0 if ok else 1)
