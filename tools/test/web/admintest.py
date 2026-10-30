# Site admin routes (server/pb_hooks/admin.pb.js): only an account with users.admin ticked gets in, only after an
# emailed code, and the admin tick can't be set from the browser.
# Run: python3 tools/test/web/admintest.py [server URL], or via bash tools/test.sh web (after the mail sink starts).
# Reads codes from the mail sink file ($MAILSINK, default /tmp/mailsink.txt); needs the test superuser.
import json, os, re, time, urllib.request, urllib.error, sys
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None, hdr=None):
    h = {'content-type':'application/json', **({'Authorization':tok} if tok else {}), **(hdr or {})}
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name)
# The newest 6-digit admin code mailed to addr (waits up to 5 s).
def code(addr):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr) and 'admin code' in p]
        if parts:
            m = re.search(r'admin code: (\d{6})', parts[-1])
            if m: return m.group(1)
        time.sleep(0.2)
    return None
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
mp = int(os.environ.get('MAILSINK_PORT', '2525'))
req('PATCH','/api/settings',{'meta':{'senderName':'Dungeon Tracker','senderAddress':'sheets@example.test'},'smtp':{'enabled':True,'host':'127.0.0.1','port':mp}},SU)
# two accounts: the owner-to-be and someone else
def user(n):
    req('POST','/api/collections/users/records',{'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n})
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
(to,io),(tx,ix) = user('owner'), user('mallory')

s,d = req('GET','/api/admin/me',tok=tx); check('a normal account is not an admin', s==200 and d['admin'] is False)
s,_ = req('PATCH','/api/collections/users/records/'+ix,{'admin':True},tx)
s,d = req('GET','/api/admin/me',tok=tx); check('an account can’t tick admin on itself', d['admin'] is False)
s,d = req('GET','/api/collections/users/records/'+ix,tok=tx); check('the admin field is never sent to the browser', 'admin' not in (d or {}))
s,_ = req('POST','/api/admin/code',tok=tx); check('a non-admin can’t ask for an admin code (looks like no such route)', s==404)
s,_ = req('GET','/api/admin/overview',tok=tx); check('a non-admin can’t read the overview', s==404)
s,_ = req('GET','/api/admin/me'); check('signed out: refused', s==401)

req('PATCH','/api/collections/users/records/'+io,{'admin':True},SU)
s,d = req('GET','/api/admin/me',tok=to); check('the superuser can make an account admin', d['admin'] is True)
s,_ = req('GET','/api/admin/overview',tok=to); check('an admin without the code is locked out', s==403)
s,_ = req('GET','/api/admin/overview',tok=to,hdr={'X-Admin-Token':'guess'}); check('a made-up unlock token doesn’t work', s==403)
s,d = req('POST','/api/admin/code',tok=to); check('an admin gets a code by email', s==200 and d['sent']=='owner@example.test')
s,_ = req('POST','/api/admin/code',tok=to); check('one code a minute', s==400)
c = code('owner@example.test'); check('the code arrives', c)
s,_ = req('POST','/api/admin/unlock',{'code':'000000' if c!='000000' else '111111'},tok=to); check('a wrong code is refused', s==400)
s,_ = req('POST','/api/admin/unlock',{'code':c},tok=tx); check('someone else can’t use the admin’s code', s==404)
s,u = req('POST','/api/admin/unlock',{'code':c},tok=to); check('the right code unlocks for 30 minutes', s==200 and u.get('token') and u['until'] > time.time()*1000 + 29*60000)
s,_ = req('POST','/api/admin/unlock',{'code':c},tok=to); check('a code works once', s==400)
T = {'X-Admin-Token': u['token']}
s,_ = req('GET','/api/admin/overview',tok=tx,hdr=T); check('the token is useless on another account', s==404)
req('POST','/api/collections/feedback/records',{'kind':'idea','text':'A test idea for the inbox','page':'/'})
s,o = req('GET','/api/admin/overview',tok=to,hdr=T); check('unlocked: numbers and feedback', s==200 and o['counts']['users']>=2 and any(f['text']=='A test idea for the inbox' for f in o['feedback']))
fid = next(f['id'] for f in o['feedback'] if f['text']=='A test idea for the inbox')
s,_ = req('DELETE','/api/admin/feedback/'+fid,tok=to,hdr=T); check('Done removes a feedback note', s==200)
s,o = req('GET','/api/admin/overview',tok=to,hdr=T); check('…and it’s gone', not any(f['id']==fid for f in o['feedback']))
# ── Players, roles and the admin log (30 Oct) ──
(tb,ib) = user('bobby')
s,d = req('GET','/api/admin/users?q=bobby',tok=to,hdr=T); check('search finds a player by name, with email and character count', s==200 and len(d['items'])==1 and d['items'][0]['email']=='bobby@example.test' and d['items'][0]['characters']==0)
s,d = req('GET','/api/admin/users?q=example.test',tok=to,hdr=T); check('…and by email', s==200 and len(d['items'])>=3)
s,d = req('GET','/api/admin/users/'+ib,tok=to,hdr=T); check('one player: facts and sign-in ways', s==200 and d['pw'] is True and d['role']=='' and d['characters']==[])
s,_ = req('GET','/api/admin/users?q=bobby',tok=to); check('the player list needs the unlock', s==403)
s,_ = req('POST','/api/admin/users/'+io+'/role',{'role':''},tok=to,hdr=T); check('an admin can’t change their own role', s==400)
s,_ = req('POST','/api/admin/users/'+ix+'/role',{'role':'moderator'},tok=to,hdr=T); check('a role needs a confirmed email', s==400)
req('PATCH','/api/collections/users/records/'+ix,{'verified':True},SU)
s,_ = req('POST','/api/admin/users/'+ix+'/role',{'role':'boss'},tok=to,hdr=T); check('an unknown role is refused', s==400)
s,_ = req('POST','/api/admin/users/'+ix+'/role',{'role':'moderator'},tok=to,hdr=T); check('an admin makes someone a moderator', s==200)
s,d = req('GET','/api/admin/me',tok=tx); check('…who now gets the tab, as moderator', d['admin'] is True and d['role']=='moderator')
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'moderator':True},tb)
s,d = req('GET','/api/admin/me',tok=tb); check('an account can’t tick moderator on itself', d['role']=='')
s,d = req('GET','/api/collections/users/records/'+ix,tok=tx); check('the moderator field is never sent to the browser', 'moderator' not in (d or {}))
s,_ = req('GET','/api/admin/users',tok=tx,hdr=T); check('the admin’s unlock token doesn’t work for the moderator', s==403)
time.sleep(1.1); s,_ = req('POST','/api/admin/code',tok=tx); c = code('mallory@example.test')
s,m = req('POST','/api/admin/unlock',{'code':c},tok=tx); M = {'X-Admin-Token': m.get('token','')}
check('a moderator unlocks with their own code', s==200)
s,d = req('GET','/api/admin/users?q=bobby',tok=tx,hdr=M); check('a moderator can search players', s==200 and len(d['items'])==1)
s,_ = req('POST','/api/admin/users/'+ib+'/limits',tok=tx,hdr=M); check('a moderator can let a new code through', s==200)
s,_ = req('POST','/api/admin/users/'+ib+'/logout',tok=tx,hdr=M); check('a moderator can sign a player out everywhere', s==200)
s,_ = req('GET','/api/collections/users/records/'+ib,tok=tb); check('…and the player’s old session is gone', s in (401,403,404))
for a,b in [('remove-password',{}),('email',{'email':'x@example.test'}),('role',{'role':'admin'})]:
    s,_ = req('POST','/api/admin/users/'+ib+'/'+a,b,tok=tx,hdr=M); check('a moderator can’t '+a, s==404)
s,_ = req('POST','/api/admin/users/'+io+'/logout',tok=tx,hdr=M); check('a moderator can’t act on an admin', s==400)
s,_ = req('GET','/api/admin/log',tok=tx,hdr=M); check('a moderator can’t read the admin log', s==404)
s,_ = req('POST','/api/admin/users/'+ib+'/nuke',tok=to,hdr=T); check('an unknown action is refused', s==404)
s,_ = req('POST','/api/admin/users/'+ib+'/remove-password',tok=to,hdr=T); check('an admin removes a password', s==200)
s,_ = req('POST','/api/collections/users/auth-with-password',{'identity':'bobby@example.test','password':'Passw0rd-bobby'}); check('…the old password no longer works', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/remove-password',tok=to,hdr=T); check('…and there’s none left to remove', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'not an email'},tok=to,hdr=T); check('moving to a bad address is refused', s==400)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'Owner@example.test'},tok=to,hdr=T); check('moving to an address in use is refused', s==400)
s,_ = req('POST','/api/admin/users/'+ix+'/email',{'email':'m2@example.test'},tok=to,hdr=T); check('a moderator’s email can’t be moved (take the role away first)', s==400)
s,_ = req('POST','/api/admin/users/'+ix+'/remove-password',tok=to,hdr=T); check('…nor their password removed', s==400)
s,o = req('POST','/api/collections/users/request-otp',{'email':'bobby@example.test'}); oldc = None
for _ in range(25):
    t = open(SINK, encoding='utf8', errors='replace').read(); parts = [p for p in t.split('=== TO ') if p.startswith('bobby@example.test')]
    m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
    if m: oldc = m.group(1); break
    time.sleep(0.2)
s,_ = req('POST','/api/admin/users/'+ib+'/email',{'email':'bobby2@example.test'},tok=to,hdr=T); check('an admin moves an account to a new email', s==200)
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o.get('otpId',''),'password':oldc or '000000'}); check('…a code sent to the old address before the move no longer works', oldc and s in (400,404))
time.sleep(0.5); t = open(SINK, encoding='utf8', errors='replace').read()
check('…and the old address gets a notice', any(p.startswith('bobby@example.test') and 'moved to a new email' in p for p in t.split('=== TO ')))
s,d = req('GET','/api/admin/users/'+ib,tok=to,hdr=T); check('…unconfirmed until they sign in there', d['email']=='bobby2@example.test' and d['verified'] is False)
s,d = req('GET','/api/admin/log',tok=to,hdr=T); acts = [x['action'] for x in d['items']]; ch = [x for x in d['items'] if x['action'] not in ('unlock','feedback')]
check('the admin log has every action, newest first', s==200 and [x['action'] for x in ch][:5]==['email','remove-password','logout','limits','role'] and ch[0]['detail']=='bobby@example.test → bobby2@example.test' and ch[4]['actor'] and ch[4]['target'])
check('…and unlocks and cleared feedback too', acts.count('unlock')>=2 and 'feedback' in acts)
s,_ = req('POST','/api/admin/users/'+ix+'/role',{'role':''},tok=to,hdr=T); check('an admin takes a role away', s==200)
s,_ = req('GET','/api/admin/users',tok=tx,hdr=M); check('…and their open unlock stops working', s==404)
req('POST','/api/admin/lock',tok=to)
s,_ = req('GET','/api/admin/overview',tok=to,hdr=T); check('Lock now ends the unlock', s==403)
req('PATCH','/api/collections/users/records/'+io,{'admin':False},SU)

# ── Sign-in codes: 10 minutes, three tries, one use (users.otp + the routerUse guard in account.pb.js) ──
def otpcode(addr, old=None):
    for _ in range(25):
        try: t = open(SINK, encoding='utf8', errors='replace').read()
        except FileNotFoundError: t = ''
        parts = [p for p in t.split('=== TO ') if p.startswith(addr)]
        m = parts and re.search(r'Subject: (\d{6}) is your', parts[-1])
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
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':bad}); s2,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':c2})
check('a new code works after one wrong try', s==400 and s2==200)
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':o['otpId'],'password':c2}); check('a code works only once', s in (400,404))
sys.exit(0 if ok else 1)
