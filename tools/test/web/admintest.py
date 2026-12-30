# Site admin routes (server/pb_hooks/admin.pb.js): staff accounts apart from players, the two-step sign-in (password,
# then the authenticator app, an emailed code or a recovery code), invites, roles, the player actions and the log.
# Run: python3 tools/test/web/admintest.py [server URL], or via bash tools/test.sh web (after the mail sink starts).
# Reads codes from the mail sink file ($MAILSINK, default /tmp/mailsink.txt); needs the test superuser.
import os, re, time, urllib.request, urllib.error, urllib.parse, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
try: START = len(open(SINK, encoding='utf8', errors='replace').read())   # invite() and otpcode() read only this run's mails:
except FileNotFoundError: START = 0                                         # they take the newest match, and the sink keeps earlier runs' mails
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
mp = int(os.environ.get('MAILSINK_PORT', '2525'))
req('PATCH','/api/settings',{'meta':{'senderName':'Dungeon Tracker','senderAddress':'sheets@example.test'},'smtp':{'enabled':True,'host':'127.0.0.1','port':mp}},SU)
# ── TOTP, worked out here the way authenticator apps do (RFC 6238), to check the server's own SHA-1 ──
import hmac, hashlib, base64, struct
def totp(secret, step=None):
    step = int(time.time()//30) if step is None else step
    h = hmac.new(base64.b32decode(secret), struct.pack('>Q', step), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000)
check('the test’s own TOTP matches RFC 6238’s example (59 s → 287082)', totp(base64.b32encode(b'12345678901234567890').decode(), 1) == '287082')
# the newest admin code mailed to addr (any 6-digit code in an "admin code" mail)
def acode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr) and 'admin code' in p]
        m = parts and re.search(r'admin code: (\d{6})', parts[-1])
        if m and m.group(1) != old: return m.group(1)
        time.sleep(0.2)
    return None
# the newest invite link mailed to addr → (id, token)
def invite(addr):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()[START:]
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        ms = [re.search(r'#invite=([a-z0-9]{15})\.([A-Za-z0-9]{40})', p.replace('=\n','').replace('=3D','=')) for p in parts]
        m = ([x for x in ms if x] or [None])[-1]   # the newest invite mail: queued staff mails (#160) may come after it
        if m: return m.group(1), m.group(2)
        time.sleep(0.2)
    return None, None
# Full two-step sign-in with an emailed code (first time) → token
def emailSignin(email, pw):
    s,t = req('POST','/api/admin/login',{'email':email,'password':pw})
    req('POST','/api/admin/login/email',{'ticket':t['ticket']}); c = acode(email)
    s,v = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'email','code':c}); return v.get('token'), v

(to,io),(tx,ix),(tb,ib) = user('owner'), user('mallory'), user('bobby')
H = lambda tok: {'Authorization': tok}

# ── Staff accounts: separate from players ──
s,st = req('POST','/api/collections/staff/records',{'email':'owner@example.test','password':'Staff-Pass-1234','passwordConfirm':'Staff-Pass-1234','role':'admin','name':'Owner'},SU)
check('the superuser makes the first admin (same email as a player account is fine)', s==200)
s,_ = req('GET','/api/admin/me',tok=to); check('a player login gets nothing from the admin routes', s in (401,403,404))
s,_ = req('GET','/api/admin/overview',tok=to); check('…not the overview either', s in (401,403,404))
s,_ = req('GET','/api/collections/staff/records',tok=to); check('players can’t list staff', s==200 and _['items']==[] or s in (403,404))
s,_ = req('POST','/api/collections/staff/auth-with-password',{'identity':'owner@example.test','password':'Staff-Pass-1234'}); check('PocketBase’s own password sign-in is off for staff', s in (400,403))
s,_ = req('POST','/api/collections/users/auth-with-password',{'identity':'owner@example.test','password':'Staff-Pass-1234'}); check('the staff password doesn’t open the player account', s==400)
s,_ = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Passw0rd-owner'}); check('the player password doesn’t open the staff account', s==400)
s,e1 = req('POST','/api/admin/login',{'email':'nobody@example.test','password':'x'}); check('unknown email: the same answer as a wrong password', s==400 and e1['message']==_['message'])
# …and about the same time: an unknown address also costs a password check (security review 8 Nov 2026). Medians of
# 4 tries each, from their own network (X-Forwarded-For), so the lock tests below start from zero.
def _took(email):
    ts = []
    for _i in range(4):
        t0 = time.time(); req('POST','/api/admin/login',{'email':email,'password':'wrong-guess'},headers={'X-Forwarded-For':'10.77.0.1'}); ts.append(time.time()-t0)
    return sorted(ts)[2]
known, unknown = _took('owner@example.test'), _took('nobody-timing@example.test')
check('unknown email takes about as long as a wrong password (%.0f ms vs %.0f ms)' % (unknown*1000, known*1000), unknown > known * 0.5)
s,t = req('POST','/api/admin/login',{'email':'OWNER@example.test','password':'Staff-Pass-1234'}); check('a right password gives a ticket; no app yet', s==200 and t['setup'] is True and t['app'] is False)
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':'123456'}); check('no app yet: an app code can’t be used', s==400)
s,_ = req('POST','/api/admin/login/email',{'ticket':t['ticket']}); c = acode('owner@example.test'); check('step 2 by email: a code arrives', s==200 and c)
s,_ = req('POST','/api/admin/login/email',{'ticket':t['ticket']}); check('one emailed code a minute', s==400)
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'email','code':'000000' if c!='000000' else '111111'}); check('a wrong code is refused', s==400)
s,v = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'email','code':c}); TO = v.get('token')
check('the right code signs in as admin, with the app still to set up', s==200 and TO and v['record']['role']=='admin' and v['record']['setup'] is True)
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'email','code':c}); check('a ticket works once', s==400)
s,_ = req('GET','/api/admin/users',tok=TO); check('until the app is set up nothing else opens', s==403)
s,_ = req('POST','/api/collections/staff/auth-refresh',tok=TO); check('a staff session can’t be refreshed past its 2 hours', s==404)
s,n = req('GET','/api/admin/totp/new',tok=TO); check('a new app secret with its QR address', s==200 and len(n['secret'])==32 and n['uri'].startswith('otpauth://totp/'))
s,_ = req('POST','/api/admin/totp/enable',{'code':'000000' if totp(n['secret'])!='000000' else '111111'},TO); check('a wrong app code doesn’t turn it on', s==400)
s,r = req('POST','/api/admin/totp/enable',{'code':totp(n['secret'])},TO); RC = r.get('codes') or []
TO = r.get('token') or TO   # turning the app on ends every session and hands this one a new token (#388)
check('a right app code turns it on and gives 10 recovery codes', s==200 and len(RC)==10 and all(re.match(r'^[a-z0-9]{4}-[a-z0-9]{4}$',x) for x in RC))
s,_ = req('GET','/api/admin/totp/new',tok=TO); check('a session can’t swap the app once it’s set', s==400)
s,_ = req('GET','/api/admin/overview',tok=TO); check('now the admin routes open', s==200)
SEC = n['secret']; now = int(time.time()//30)
# Each app code works once since #388 (sign-in and step-up alike), and the step-ups below would otherwise wait 30 s
# each: fresh() lets the owner's next step-up use the current code again (the superuser clears its last used step).
# signinhardentest.py checks the once-only rule itself.
fresh = lambda: (req('PATCH','/api/collections/staff/records/'+st['id'],{'totp_last':0},SU), totp(SEC))[1]
s,t = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'}); check('signing in again: the app is the second step', t['app'] is True and t['setup'] is False)
s,_ = req('POST','/api/admin/login/email',{'ticket':t['ticket']}); check('once the app is set up, no emailed code is sent', s==400)
s,e = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'email','code':'123456'}); check('…nor accepted', s==400 and 'authenticator app' in e['message'])
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':totp(SEC, now)}); check('the code just used to turn the app on doesn’t work twice', s==400)
s,v = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':totp(SEC, now+1)}); check('the next app code signs in', s==200 and v.get('token'))
TO = v['token']
s,t = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'})
s,v = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'recovery','code':RC[0].upper().replace('-',' ')})
check('a recovery code signs in (any case, space or dash)', s==200 and v['record']['recoveryLeft']==9)
s,t = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'})
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'recovery','code':RC[0]}); check('…once', s==400)
for _i in range(4): req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':'000000'})
s,_ = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'recovery','code':RC[1]}); check('five wrong second steps end the ticket', s==400)
warns = lambda: len([p for p in open(SINK, encoding='utf8', errors='replace').read().split('=== TO ') if p.startswith('owner@example.test') and 'staff password' in p])
# the warning is queued (#160, notify_utils.js) and goes at the next flush of the staff mail queue: run it now and
# wait for it (the sink may hold earlier runs' mails; if the minute's own flush sent it already, the wait ends at 10 s)
flush = lambda: req('POST','/api/crons/staff-notify-flush',{},SU)
wb = warns(); flush()
for _i in range(50):
    if warns() > wb: break
    time.sleep(0.2)
w0 = warns()
for _i in range(2):
    s,t = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'})
    for _j in range(4): req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':'000000'})
flush()
for _i in range(15):   # the flush runs in the background: watch 3 s for a second warning (a duplicate shows up well inside that)
    if warns() > w0: break
    time.sleep(0.2)
check('a wrong code after a right password emails the staff member (the first one in an hour only)', w0 >= 1 and warns() == w0)
s,t = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'})
s,e = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':totp(SEC, int(time.time()//30)+1)})
check('after 10 wrong codes (over several tickets) even the right app code is refused for an hour', s==400 and 'Wait an hour' in e['message'])
for _i in range(10): req('POST','/api/admin/login',{'email':'owner@example.test','password':'wrong-guess'})
s,_ = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'}); check('ten wrong passwords lock the address for 15 minutes', s==429)
# …only from that network: another one still gets in, and a right password clears that network's count
X2 = {'X-Forwarded-For': '203.0.113.9'}
s,t2 = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'},headers=X2); check('…but from another network the right password still works', s==200 and t2.get('ticket'))
for _i in range(9): req('POST','/api/admin/login',{'email':'owner@example.test','password':'wrong-guess'},headers=X2)
s,_ = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'},headers=X2)
for _i in range(9): req('POST','/api/admin/login',{'email':'owner@example.test','password':'wrong-guess'},headers=X2)
s2,_ = req('POST','/api/admin/login',{'email':'owner@example.test','password':'Staff-Pass-1234'},headers=X2)
check('…and a right password there starts that network\'s count over (9 wrong, right, 9 wrong, right: both work)', s==200 and s2==200)

# ── Staff management (admins) ──
s,_ = req('POST','/api/admin/staff',{'email':'mod@example.test','name':'Mo','role':'boss','code':fresh()},TO); check('an unknown role is refused', s==400)
s,_ = req('POST','/api/admin/staff',{'email':'mod@example.test','name':'Mo','role':'moderator'},TO); check('adding staff needs a fresh app code', s==400)
s,_ = req('POST','/api/admin/staff',{'email':'mod@example.test','name':'Mo','role':'moderator','code':fresh()},TO); check('an admin invites a moderator', s==200)
s,_ = req('POST','/api/admin/staff',{'email':'mod@example.test','role':'moderator','code':fresh()},TO); check('…once per email', s==400)
iid, itok = invite('mod@example.test'); check('the invite email has a link', iid and itok)
s,_ = req('POST','/api/admin/invite',{'id':iid,'token':itok,'password':'short'}); check('the new password needs 12+ characters', s==400)
s,_ = req('POST','/api/admin/invite',{'id':iid,'token':'x'*40,'password':'Mod-Pass-123456'}); check('a made-up invite token fails', s==400)
s,_ = req('POST','/api/admin/invite',{'id':iid,'token':itok,'password':'Mod-Pass-123456'}); check('the invite sets their password', s==200)
s,_ = req('POST','/api/admin/invite',{'id':iid,'token':itok,'password':'Mod-Pass-999999'}); check('…once', s==400)
TM, v = emailSignin('mod@example.test','Mod-Pass-123456'); check('the moderator signs in (emailed code, first time)', TM and v['record']['role']=='moderator')
s,n2 = req('GET','/api/admin/totp/new',tok=TM); TM = (req('POST','/api/admin/totp/enable',{'code':totp(n2['secret'])},TM)[1] or {}).get('token') or TM
s,d = req('GET','/api/admin/users?q=bobby',tok=TM); check('a moderator can search players', s==200 and len(d['items'])==1 and d['items'][0]['email']=='bobby@example.test')
s,_ = req('POST','/api/admin/users/'+ib+'/limits',tok=TM); check('a moderator can let a new code through', s==200)
s,_ = req('POST','/api/admin/users/'+ib+'/logout',tok=TM); check('a moderator can sign a player out everywhere', s==200)
s,l = req('GET','/api/collections/admin_log/records?perPage=10&sort=-created&filter='+urllib.parse.quote("action='logout' || action='limits'"),tok=SU)
check('…the staff log rows name the player account they were about (so deleting it can blank them, #84)', s==200 and {r['action'] for r in l['items'] if r.get('player')==ib}=={'logout','limits'})
s,_ = req('GET','/api/collections/users/records/'+ib,tok=tb); check('…and the player’s old session is gone', s in (401,403,404))
for a,b in [('remove-password',{}),('email',{'email':'x@example.test'})]:
    s,_ = req('POST','/api/admin/users/'+ib+'/'+a,b,tok=TM); check('a moderator can’t '+a, s==404)
for path in ['/api/admin/log','/api/admin/staff']:
    s,_ = req('GET',path,tok=TM); check('a moderator can’t open '+path, s==404)
# an account's upload allowance (#369, Menno 26 Nov: more space for friends, 200 MB for everyone else): admins only
s,_ = req('POST','/api/admin/users/'+ib+'/storage',{'mb':500},tok=TM); check('a moderator can’t set an upload allowance', s==404)
s,d = req('GET','/api/admin/users/'+ib,tok=TO); check('a player starts at the default 200 MB', s==200 and d['storage']['mb']==0 and d['storage']['quota']==200*1024*1024, )
for bad in (-1, 2.5, 'lots', 100001, None, True, '500'):
    s,_ = req('POST','/api/admin/users/'+ib+'/storage',{'mb':bad},tok=TO); check('an allowance of %r is refused' % (bad,), s==400)
s,d = req('POST','/api/admin/users/'+ib+'/storage',{'mb':500},tok=TO); check('an admin gives a player 500 MB', s==200 and d.get('mb')==500)
s,d = req('GET','/api/admin/users/'+ib,tok=TO); check('…the player page shows it', s==200 and d['storage']['mb']==500 and d['storage']['quota']==500*1024*1024)
s,l = req('GET','/api/collections/admin_log/records?perPage=5&sort=-created&filter='+urllib.parse.quote("action='storage'"),tok=SU)
check('…and the staff log has it', s==200 and any(r.get('player')==ib and '500 MB' in r.get('detail','') for r in l['items']))
tb2 = req('POST','/api/collections/users/auth-with-password',{'identity':'bobby@example.test','password':'Passw0rd-bobby'})[1].get('token')
s,me = req('GET','/api/collections/users/records/'+ib,tok=tb2); check('the player can’t read their allowance field', s==200 and 'storage_mb' not in me)
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'storage_mb':99999},tok=tb2)
s,raw = req('GET','/api/collections/users/records/'+ib,tok=SU); check('…nor raise it themselves', raw.get('storage_mb')==500)
s,d = req('POST','/api/admin/users/'+ib+'/storage',{'mb':0},tok=TO); check('0 puts them back on the default', s==200 and req('GET','/api/admin/users/'+ib,tok=TO)[1]['storage']['quota']==200*1024*1024)
s,_ = req('POST','/api/admin/staff',{'email':'x@example.test','role':'admin'},TM); check('a moderator can’t add staff', s==404)
# someone else's copy (#30; other tests add 900000003 too, so the checks look for this copy among the results): mallory adds a character that isn't hers and shares it with everyone signed in; staff find
# it by its D&D Beyond number and make it private. Nothing is deleted, and only staff get these routes.
s,mc = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':ix,'data':{'id':900000003},'visibility':'public'},tx)
mcid = mc.get('id','')
s,_ = req('GET','/api/collections/characters/records/'+mcid,tok=to); check('copies: a public copy is open to anyone signed in (before)', s==200)
s,d = req('GET','/api/admin/characters?ddb=900000003',tok=TM); it = d.get('items',[]) if isinstance(d,dict) else []
it = [x for x in it if x['id']==mcid]
check('copies: a moderator finds the copies by D&D Beyond number', s==200 and len(it)==1 and it[0]['visibility']=='public' and it[0]['ownerId']==ix and it[0]['verified'] is False)
s,d = req('GET','/api/admin/characters?ddb=https%3A%2F%2Fwww.dndbeyond.com%2Fcharacters%2F900000003',tok=TM); check('copies: …or by the whole link', s==200 and len([x for x in d.get('items',[]) if x['id']==mcid])==1)
s,d = req('GET','/api/admin/characters?ddb=https%3A%2F%2Fwww.dndbeyond.com%2Fcharacters%2F900000003%2FkLuX1j',tok=TM); check('copies: …or by a share link ending in a code', s==200 and len([x for x in d.get('items',[]) if x['id']==mcid])==1)
s,_ = req('GET','/api/admin/characters?ddb=abc',tok=TM); check('copies: no number is refused', s==400)
s,d = req('GET','/api/admin/characters?ddb=123456789012',tok=TM); check('copies: a number nobody added finds nothing', s==200 and d.get('items')==[])
s,_ = req('GET','/api/admin/characters?ddb=900000003',tok=tx); check('copies: a player can’t look copies up', s in (401,403,404))
s,_ = req('POST','/api/admin/characters/'+mcid+'/unshare',tok=tx); check('copies: a player can’t unshare', s in (401,403,404))
s,_ = req('POST','/api/admin/characters/nosuchrecord00/unshare',tok=TM); check('copies: an unknown copy is a 404', s==404)
s,_ = req('POST','/api/admin/characters/'+mcid+'/unshare',tok=TM); check('copies: a moderator makes it private', s==200)
s,_ = req('GET','/api/collections/characters/records/'+mcid,tok=to); check('copies: …others no longer see it', s==404)
s,c = req('GET','/api/collections/characters/records/'+mcid,tok=tx); check('copies: …it is kept for the account that added it, now private', s==200 and c.get('visibility')=='private' and str(c.get('data',{}).get('id'))=='900000003')
s,_ = req('POST','/api/admin/characters/'+mcid+'/unshare',tok=TM); check('copies: making it private twice is harmless', s==200)
# Hidden (#806 slice 3): staff's make-Private counts as a sharing choice (vis_set, so a later campaign change doesn't share
# it again), and a Hidden copy shows as Hidden, counted apart in the sharing chart
s,c = req('GET','/api/collections/characters/records/'+mcid,tok=SU); check('copies: staff\'s make-Private marks the sharing as chosen (vis_set)', c.get('vis_set') is True, c.get('vis_set'))
req('PATCH','/api/collections/characters/records/'+mcid,{'visibility':'hidden'},tx)
s,d = req('GET','/api/admin/characters?ddb=900000003',tok=TM); it = [x for x in d.get('items',[]) if x['id']==mcid]
check('copies: a Hidden copy is listed as hidden', it and it[0]['visibility']=='hidden', it)
s,o = req('GET','/api/admin/overview',tok=TO); sh = (o.get('charts') or {}).get('sharing') or {}
check('the sharing chart counts Hidden apart, not as shared', s==200 and sh.get('hidden',0)>=1 and set(sh)=={'private','party','public','hidden'}, sh)
s,_ = req('POST','/api/admin/characters/'+mcid+'/unshare',tok=TM); s2,c = req('GET','/api/collections/characters/records/'+mcid,tok=SU)
check('copies: staff make a Hidden copy private too', s==200 and c.get('visibility')=='private', c.get('visibility'))
s,ls = req('GET','/api/admin/staff',tok=TO); mid = next(x['id'] for x in ls['items'] if x['email']=='mod@example.test'); oid = next(x['id'] for x in ls['items'] if x['self'])
check('the staff list: both, with app state', s==200 and len(ls['items'])==2 and all(x['app'] for x in ls['items']))
s,_ = req('POST','/api/admin/staff/'+oid+'/role',{'role':'moderator','code':fresh()},TO); check('nobody changes their own role', s==400)
s,_ = req('POST','/api/admin/staff/'+mid+'/role',{'role':'admin'},TO); check('changing staff needs a fresh app code', s==400)
s,_ = req('POST','/api/admin/staff/'+mid+'/role',{'role':'admin','code':fresh()},TO); check('an admin promotes the moderator', s==200)
s,d = req('GET','/api/admin/me',tok=TM); check('…which works straight away', d['role']=='admin')
# step-up codes can't be guessed with a stolen session: wrong ones count (also sent all at once), the 11th signs the account out
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(15) as ex: r15 = list(ex.map(lambda _i: req('POST','/api/admin/recovery/new',{'code':'000000'},TM), range(15)))
# refused: the lock's own answer, or 401 once the lock has ended the session (tries still in flight)
refused = [x for x in r15 if (x[0]==429 and 'wrong app codes' in str(x[1])) or x[0]==401]
check('15 wrong step-up codes at once: at most 10 are even checked, the rest refused', len([x for x in r15 if x[0]==400]) <= 10 and len(refused) >= 5 and any(x[0]==429 for x in r15))
s,_ = req('GET','/api/admin/me',tok=TM); check('…and that session is signed out', s==401)
s,t = req('POST','/api/admin/login',{'email':'mod@example.test','password':'Mod-Pass-123456'})
s,v = req('POST','/api/admin/login/verify',{'ticket':t['ticket'],'method':'app','code':totp(n2['secret'], int(time.time()//30)+1)}); TM = v.get('token')
s,_ = req('POST','/api/admin/recovery/new',{'code':'000000'},TM)
check('…a fresh sign-in with the app works and ends the step-up lock (a wrong code is just wrong again, not locked)', TM and s==400)
req('POST','/api/admin/staff/'+mid+'/role',{'role':'moderator','code':fresh()},TO)
s,_ = req('POST','/api/admin/staff/'+mid+'/reset-app',{'code':fresh()},TO); check('an admin resets the app of a helper who lost their phone', s==200)
s,_ = req('GET','/api/admin/me',tok=TM); check('…which signs them out', s==401)
s,t = req('POST','/api/admin/login',{'email':'mod@example.test','password':'Mod-Pass-123456'}); check('…and their next sign-in sets the app up again', t.get('setup') is True)
s,_ = req('POST','/api/admin/staff/'+mid+'/reinvite',{'code':fresh()},TO); s,_ = req('POST','/api/admin/login/email',{'ticket':t['ticket']})
check('a sign-in started before a reinvite is ended by it', s==400)
iid, itok = invite('mod@example.test'); req('POST','/api/admin/invite',{'id':iid,'token':itok,'password':'Mod-Pass-123456'})
# emailed codes count per account too (security review 1 Nov): before the app is set up, new tickets don't reset the count
bad = []
for _ in range(3):
    s,t = req('POST','/api/admin/login',{'email':'mod@example.test','password':'Mod-Pass-123456'})
    for _ in range(4): s,e = req('POST','/api/admin/login/verify',{'ticket':t.get('ticket'),'method':'email','code':'000000'}); bad.append(e.get('message',''))
check('emailed codes: after 10 wrong ones (over several sign-ins) the account waits an hour', 'Wait an hour, then sign in again' in bad[10] and not any('Wait an hour' in m for m in bad[:10]))
# an admin's "reset app" lifts that wait (the helper asked for help; the admin vouched with their own app code)
s,_ = req('POST','/api/admin/staff/'+mid+'/reset-app',{'code':fresh()},TO)
s,t = req('POST','/api/admin/login',{'email':'mod@example.test','password':'Mod-Pass-123456'})
s,e = req('POST','/api/admin/login/verify',{'ticket':t.get('ticket'),'method':'email','code':'000000'})
check('…until an admin resets their app: then a wrong code is just wrong again, not "wait an hour"', s==400 and 'Wait an hour' not in e.get('message',''))

# ── Players (admin) ──
s,d = req('GET','/api/admin/users?q=example.test',tok=TO); check('search by email', s==200 and len(d['items'])>=3)
# the filters: "No characters yet" must leave out a player who has one (security review 1 Nov: the first version,
# `?!=`, listed almost everyone), and "Has characters" must include them
req('POST','/api/collections/characters/records',{'ddb_id':900000002,'owner':io,'data':{'id':900000002},'visibility':'private'},to)
s,d = req('GET','/api/admin/users?q=example.test&show=nochars',tok=TO); em = [x['email'] for x in d.get('items',[])]
check('filter "No characters yet": a player with a character is left out, one without is in', s==200 and 'owner@example.test' not in em and 'bobby@example.test' in em)
s,d = req('GET','/api/admin/users?q=example.test&show=chars',tok=TO); em = [x['email'] for x in d.get('items',[])]
check('filter "Has characters": the player with a character is in, one without is not', s==200 and 'owner@example.test' in em and 'bobby@example.test' not in em)
# the order (Menno, 8 Nov): joined / last active / most characters, only from a fixed list; each row has "active"
s,d = req('GET','/api/admin/users?q=example.test&sort=chars',tok=TO); n = [x['characters'] for x in d.get('items',[])]
check('sort "Most characters": most first', s==200 and d.get('sort')=='chars' and n and n==sorted(n, reverse=True) and n[0]>=1)
s,d = req('GET','/api/admin/users?q=example.test&sort=active',tok=TO); a = [x.get('active') for x in d.get('items',[])]
check('sort "Last active": most recent first, every row a date or "" (never)', s==200 and d.get('sort')=='active' and a and all(isinstance(x,str) for x in a) and a==sorted(a, reverse=True))
s,d = req('GET','/api/admin/users?q=owner@example.test&sort=active',tok=TO); it = d.get('items',[])
check('…the player who just added a character was active today', s==200 and len(it)==1 and it[0]['active'][:10]==time.strftime('%Y-%m-%d', time.gmtime()))
s,d = req('GET','/api/admin/users?q=bobby@example.test',tok=TO); it = d.get('items',[])
check('…one who never signed in with a code or played: "" (not active yet)', s==200 and len(it)==1 and it[0]['active']=='')
s,_ = req('GET','/api/admin/users?sort=active',tok=to); check('the ordered list is still staff-only (a player login gets nothing)', s in (401,403,404))
s,d = req('GET','/api/admin/users?q=example.test&sort=created%20DESC%3B--',tok=TO)
check('an unknown order falls back to newest first (never used as SQL)', s==200 and d.get('sort')=='joined' and len(d['items'])>=3)
s,d = req('GET','/api/admin/users?q=%25',tok=TO); check('a % in the search is taken as typed (matches nobody here)', s==200 and d['items']==[])
s,d = req('GET','/api/admin/users?q=example.test&sort=active&page=1',tok=TO); check('paging still works with an order', s==200 and isinstance(d.get('items'),list) and d.get('page')==1)
s,d = req('GET','/api/admin/users/'+ib,tok=TO); check('one player: facts and sign-in ways', s==200 and d['pw'] is True and d['characters']==[])
s,_ = req('POST','/api/admin/users/'+ib+'/nuke',tok=TO); check('an unknown action is refused', s==404)
s,_ = req('POST','/api/admin/users/'+ib+'/remove-password',tok=TO); check('an admin removes a password', s==200)
s,_ = req('POST','/api/collections/users/auth-with-password',{'identity':'bobby@example.test','password':'Passw0rd-bobby'}); check('…the old password no longer works', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/remove-password',tok=TO); check('…and there’s none left to remove', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'not an email','code':fresh()},TO); check('moving to a bad address is refused', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'bobby2@example.test'},TO); check('moving a player needs a fresh app code', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'Owner@example.test','code':fresh()},TO); check('moving to an address in use is refused', s==400)
s,o = req('POST','/api/collections/users/request-otp',{'email':'bobby@example.test'}); oldc = None
for _ in range(25):
    t = open(SINK, encoding='utf8', errors='replace').read(); parts = [p for p in t.split('=== TO ') if p.startswith('bobby@example.test')]
    m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
    if m: oldc = m.group(1); break
    time.sleep(0.2)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'bobby2@example.test','code':fresh()},TO); check('an admin moves an account to a new email', s==200)
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o.get('otpId',''),'password':oldc or '000000'}); check('…a code sent to the old address before the move no longer works', oldc and s in (400,404))
time.sleep(0.5); t = open(SINK, encoding='utf8', errors='replace').read()
check('…and the old address gets a notice', any(p.startswith('bobby@example.test') and 'moved to a new email' in p for p in t.split('=== TO ')))
s,d = req('GET','/api/admin/users/'+ib,tok=TO); check('…unconfirmed until they sign in there', d['email']=='bobby2@example.test' and d['verified'] is False)
s,d = req('GET','/api/admin/log',tok=TO); un = [x for x in d.get('items',[]) if x.get('action')=='unshare']
check('copies: unsharing is in the admin log, with the character and what it was', len(un)>=1 and 'was public' in str(un[-1]))
req('POST','/api/collections/feedback/records',{'kind':'idea','text':'A test idea for the inbox','page':'/'})
s,o = req('GET','/api/admin/overview',tok=TO); check('numbers, with today’s code emails against the budget', s==200 and re.match(r'^\d+ / \d+$', o['counts'].get('mailToday','')) and o['counts']['users']>=3 and o['counts']['feedback']>=1)
# ── "Tables played this week" (#1220): seats made by the superuser with set times. The count covers the whole site, so
# each case is the number with the table minus the number before it; the table goes again after each case
import datetime as dt
CH = {}
for k, owner, ddb in (('x1',ix,900000001),('x2',ix,900000002),('b',ib,900000002),('o',io,900000001)):
    f = '/api/collections/characters/records?filter=' + urllib.parse.quote('owner="%s" && ddb_id=%d' % (owner, ddb)); had = req('GET',f,tok=SU)[1].get('items')
    CH[k] = (had[0] if had else req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},SU)[1]).get('id'), owner
played = lambda: req('GET','/api/admin/overview',tok=TO)[1]['counts'].get('tablesPlayed7d')
# seats: {character: how long ago its last shared roll was} (a timedelta; None: never rolled)
def table(name, want, seats, dm=io):
    base, now = played(), dt.datetime.now(dt.timezone.utc)
    s,t = req('POST','/api/collections/tables/records',{'kind':'code','code':'TP'+os.urandom(4).hex(),'name':'Played','dm':dm},SU); made = [s==200]
    for k, ago in seats.items():
        last = '' if ago is None else (now-ago).strftime('%Y-%m-%d %H:%M:%S.')+'%03dZ' % ((now-ago).microsecond//1000)
        s,m = req('POST','/api/collections/memberships/records',{'table':t.get('id'),'character':CH[k][0],'user':CH[k][1],'name':k,'last':last},SU); made.append(s==200 and m.get('last')==last)
    got = played(); check('tables played: ' + name, all(made) and type(got) is int and type(base) is int and got-base==want, {'before':base,'with it':got,'made':made})
    req('DELETE','/api/collections/tables/records/'+str(t.get('id')),tok=SU)
h, D, M, ms = dt.timedelta(hours=1), dt.timedelta(days=1), dt.timedelta(minutes=1), dt.timedelta(milliseconds=1)
table('nobody at it: 0', 0, {})
table('one player: 0', 0, {'x1':h})
table('two players: 1', 1, {'x1':h,'b':2*h})
table('two characters of one user: 0', 0, {'x1':h,'x2':2*h})
table('5 hours apart: 1', 1, {'x1':h,'b':6*h})
table('exactly 6 hours apart: 1', 1, {'b':h,'x1':7*h})
table('6 hours and 1 ms apart: 0', 0, {'x1':h,'b':7*h+ms})
table('7 hours apart: 0', 0, {'x1':h,'b':8*h})
table('both just inside 7 days: 1', 1, {'x1':7*D-M,'b':7*D-2*M})
table('one just outside 7 days, the other an hour later: 0', 0, {'x1':7*D+M,'b':7*D+M-h})
table('8 days old: 0', 0, {'x1':8*D,'b':8*D+h})
table('three players, only the last two close together: 1', 1, {'x1':3*D,'b':20*h,'o':16*h}, dm=ib)
table('three players, all close together: still 1', 1, {'x1':h,'b':2*h,'o':3*h})
table('the DM\'s own character and one player: 1', 1, {'o':h,'x1':2*h})
table('without a DM: 0', 0, {'x1':h,'b':2*h}, dm='')
table('one who never rolled: 0', 0, {'x1':h,'b':None})
# two tables with one player each: never a pair across tables
s,t1 = req('POST','/api/collections/tables/records',{'kind':'code','code':'TQ'+os.urandom(4).hex(),'name':'One','dm':io},SU)
req('POST','/api/collections/memberships/records',{'table':t1['id'],'character':CH['b'][0],'user':ib,'name':'b','last':dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d %H:%M:%S.000Z')},SU)
table('one player at each of two tables: 0', 0, {'x1':M}); req('DELETE','/api/collections/tables/records/'+t1['id'],tok=SU)
s,o = req('GET','/api/admin/overview',tok=TO); check('…and staff get the number alone, no table, name or id', set(o)=={'counts','charts'} and type(o['counts']['tablesPlayed7d']) is int, list(o))
s,o = req('GET','/api/admin/overview',tok=tx); check('…a player gets no number', s in (401,403,404) and 'tablesPlayed7d' not in str(o), s)
s,o = req('GET','/api/admin/feedback',tok=TO); check('the feedback inbox lists it (the workbench itself: feedbacktest.py)', s==200 and any(f['text']=='A test idea for the inbox' for f in o['items']))
fid = next(f['id'] for f in o['items'] if f['text']=='A test idea for the inbox')
s,_ = req('DELETE','/api/admin/feedback/'+fid,tok=TO); check('Delete removes a feedback note', s==200)
s,d = req('GET','/api/admin/log',tok=TO); acts = [x['action'] for x in d['items']]
check('the admin log has the actions, newest first', s==200 and acts[:3]==['feedback','email','remove-password'] and d['items'][1]['detail']=='bobby@example.test → bobby2@example.test' and d['items'][1]['actor']=='Owner')
check('…and sign-ins, staff changes and moderator actions', all(a in acts for a in ['signin','app-on','staff-add','invite-used','staff-role','staff-reset-app','limits','logout']))
s,_ = req('POST','/api/admin/staff/'+mid+'/remove',{'code':fresh()},TO); check('an admin removes a staff account', s==200)
s,_ = req('POST','/api/admin/login',{'email':'mod@example.test','password':'Mod-Pass-123456'}); check('…who can’t sign in any more', s==400)
s,_ = req('POST','/api/admin/logout',tok=TO); s,_ = req('GET','/api/admin/me',tok=TO); check('Sign out ends the session', s==401)

# ── Sign-in codes: 10 minutes, three tries, one use (users.otp + the routerUse guard in account.pb.js) ──
def otpcode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()[START:]
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        ms = [re.search(r'Subject: (\d{6}) is your', p) for p in parts]
        m = ([x for x in ms if x] or [None])[-1]   # the newest code mail, not a queued staff mail (#160)
        if m and m.group(1) != old: return m.group(1)
        time.sleep(0.2)
    return None
s,o = req('POST','/api/collections/users/request-otp',{'email':'owner@example.test'}); c = otpcode('owner@example.test')
check('a sign-in code arrives', s==200 and c)
bad = '000000' if c != '000000' else '111111'
codes = [req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':bad})[0] for _ in range(3)]
check('three wrong tries are refused', all(x==400 for x in codes))
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':c}); check('after three wrong tries even the right code stops working', s==400)
time.sleep(1.1)
s,o = req('POST','/api/collections/users/request-otp',{'email':'owner@example.test'}); c2 = otpcode('owner@example.test', c)
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':bad}); s2,ua = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':c2})
check('a new code works after one wrong try', s==400 and s2==200)
# the account-change code (new password): three tries, counted before the check, also when sent all at once (account.pb.js)
UT = (ua or {}).get('token')
s,_ = req('POST','/api/account/code',{'purpose':'password'},UT); check('a signed-in player asks for a password code', s==200)
from concurrent.futures import ThreadPoolExecutor as _TP
with _TP(10) as ex: r10 = list(ex.map(lambda _i: req('POST','/api/account/confirm',{'code':'000000','password':'New-Pass-12345'},UT), range(10)))
wrong = [x for x in r10 if 'isn’t right' in str(x[1])]
check('10 wrong account codes at once: at most 2 get “isn’t right”, the rest end the code', len(wrong) <= 2 and all(x[0]==400 for x in r10))
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':c2}); check('a code works only once', s in (400,404))

# ── The dashboard's superusers: a cap of their own on emailed sign-in codes (admin.pb.js) ──
# On the live site superusers sign in with a password and an emailed code (migration 1762500000; off in test runs, so
# switched on here for the check, and off again in finally). Anyone could ask for such a code without the password:
# at most 10 mails an hour per superuser now, on their own counter, and the answer stays the same past that (security
# review 8 Nov). PocketBase itself stops mailing after 10 live codes, so each code is deleted after its ask: 14 asks
# would then send 14 mails without the cap.
sumails = lambda: len([p for p in open(SINK, encoding='utf8', errors='replace').read().split('=== TO ') if p.startswith('admin@example.test')])
try:
    req('PATCH','/api/collections/_superusers',{'otp':{'enabled':True,'duration':300,'length':8}},SU)
    before, asks = sumails(), []
    for _i in range(14):
        asks.append(req('POST','/api/collections/_superusers/request-otp',{'email':'admin@example.test'}))
        time.sleep(0.3)   # PocketBase makes the code and sends its mail in the background
        for o in (req('GET','/api/collections/_otps/records?perPage=50',tok=SU)[1] or {}).get('items', []): req('DELETE','/api/collections/_otps/records/'+o['id'],tok=SU)
    time.sleep(2)
    sent = sumails() - before
    check('superuser codes: every ask gets the usual answer', all(x[0]==200 and x[1].get('otpId') for x in asks))
    check('…but at most 10 mails go out in an hour (%d went)' % sent, sent == 10)
    s,x = req('POST','/api/collections/_superusers/request-otp',{'email':'not-a-superuser@example.test'}); check('…and an unknown address still gets the same answer', s==200 and x.get('otpId'))
    # a player account with the superuser's address still gets its sign-in codes: the cap is the superuser's own
    req('POST', '/api/collections/users/records', {'email':'admin@example.test','password':'Passw0rd-su','passwordConfirm':'Passw0rd-su'}, _su())
    b2 = sumails(); s,_ = req('POST','/api/collections/users/request-otp',{'email':'admin@example.test'}); time.sleep(1.5)
    check('…and a player account with the same address still gets its code', s==200 and sumails() == b2 + 1)
finally:
    # off again; PocketBase switched two-step sign-in (mfa) on with the codes, so that goes off too, else the tests
    # after this one couldn't sign in as superuser with the password alone
    s,_ = req('PATCH','/api/collections/_superusers',{'otp':{'enabled':False},'mfa':{'enabled':False}},SU)
    s2,d = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})
    check('…and the test superuser signs in with the password alone again', s==200 and s2==200 and d.get('token'))
sys.exit(0 if all_ok() else 1)
