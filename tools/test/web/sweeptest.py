# Server test of the gaps found by the overnight sweep (#70, 12 Nov 2026) that no other test covered:
#   • sign-in codes asked for in parallel: the 5-an-hour cap per address must hold when 20 requests arrive at once
#     (server/pb_hooks/mail_utils.js allowMail reads and writes its counter in two steps; held at 12, 20 and 40 at once
#     on 12 Nov; 12 here, so limits.py's per-IP allowance later in the run isn't used up, so this pins it)
#   • outside logins: the privacy page says we keep only the address, the service and its account number, so the
#     users collection must map no display name and no picture from Google/Apple/Discord (src/text/legal.json
#     where.oauthText; pb_migrations/1763200000_drop_user_avatar.js cleared the picture only)
#   • feedback: anyone may send it, nobody but the superuser reads it, and nobody sends it in someone else's name
#   • notes refuse markup as strictly as every other stored text (an unclosed tag too; ddb.pb.js's notes check)
# Why: each is a promise (a cap, a privacy sentence, a read rule) that only held by reading the code.
# Lines marked KNOWN are known gaps, each with the Job issue that fixes it: they print but don't fail the run; when
# the fix lands, the line passes and its KNOWN mark should be dropped.
# Invented accounts (swa, swb). Run: python3 tools/test/web/sweeptest.py [server URL], or via bash tools/test.sh web.
import json, urllib.request, urllib.error, urllib.parse, sys, threading
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, _su())
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None, known=None):
    global ok
    if known and not cond: print('KNOWN '+name+' ('+known+')'+('' if got is None else '  → '+json.dumps(got)[:200])); return
    ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
(ta,ia),(tb,ib) = user('swa'), user('swb')

# ── Sign-in codes in parallel ──────────────────────────────────────────────────────────
got = []
def ask(): got.append(req('POST','/api/collections/users/request-otp',{'email':'swa@example.test'})[0])
th = [threading.Thread(target=ask) for _ in range(12)]
for t in th: t.start()
for t in th: t.join()
sent = got.count(200)
check('12 code requests at once for one address: at most 5 go out (the hourly cap)', sent <= 5, {'answered 200': sent, 'answers': sorted(set(got))})

# ── Outside logins keep no name or picture ──────────────────────────────────────────────────────────
s,u = req('GET','/api/collections/users',tok=SU)
mf = ((u or {}).get('oauth2') or {}).get('mappedFields') or {}
check('outside logins map no picture into the account', s==200 and not mf.get('avatarURL'), mf)
check('outside logins map no display name into the account (privacy page: address, service, account number only)', s==200 and not mf.get('name'), mf, known='#84')

# ── Feedback ──────────────────────────────────────────────────────────
s,f = req('POST','/api/collections/feedback/records',{'kind':'bug','text':'signed-out note from the sweep test'}); check('feedback can be sent signed out', s==200, f)
fid = (f or {}).get('id', 'x')
s,l = req('GET','/api/collections/feedback/records'); check('…signed out, nobody lists it', s in (200,403) and not (l or {}).get('items'), l)
s,l = req('GET','/api/collections/feedback/records',tok=ta); check('…nor does a player', s in (200,403) and not (l or {}).get('items'), l)
s,v = req('GET','/api/collections/feedback/records/'+fid,tok=ta); check('…nor opens it by its id', s in (403,404), v)
s,v = req('PATCH','/api/collections/feedback/records/'+fid,{'text':'changed'},ta); check('…nor changes it', s in (403,404), v)
s,v = req('POST','/api/collections/feedback/records',{'kind':'idea','text':'sent in someone else\'s name','author':ib},ta); check('a player can\'t send feedback in another player\'s name', s in (400,403), v)
s,v = req('GET','/api/collections/feedback/records/'+fid,tok=SU); check('the superuser reads it', s==200 and v.get('text','').startswith('signed-out note'), v)
req('DELETE','/api/collections/feedback/records/'+fid,tok=SU)

# ── Notes refuse markup like everything else ──────────────────────────────────────────────────────────
c = req('POST','/api/collections/characters/records',{'ddb_id':900000002,'owner':ia,'data':{'id':900000002},'visibility':'private'},ta)[1]
note = lambda text: req('POST','/api/collections/notes/records',{'character':c['id'],'author':ia,'scope':'own','text':text,'at':1},ta)
s,v = note('a <b>bold</b> note'); check('a note with a whole tag is refused', s==400, v)
s,v = note('an unclosed <img src=x onerror=alert(1) tag'); check('…and one with an unclosed tag too (as every other stored text)', s==400, v, known='#88')
s,v = note('a plain note with 3 < 5 in it'); check('…but a plain "<" in a sentence is fine', s==200, v)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
