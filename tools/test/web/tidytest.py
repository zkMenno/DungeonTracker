# Server test of the server tidy (#88, 12 Nov 2026), for what no other test pinned:
#   • notes refuse a tag a browser would read even when it isn't closed (<img src=x onerror=…, <svg/onload=…), on a new
#     note and an edited one, while a plain "<" stays possible ("goblins<orcs", "<3", "a<b"): ddb_utils.js assertPlainNote
#   • the one-a-minute limit on account codes (account.pb.js /api/account/code) holds when 10 requests arrive at once:
#     it is read and counted in one atomic step now (it was a read, then a write)
#   • the hourly clean-up now also drops pending account codes (acct:<user>) once they're past their 10 minutes: one
#     that's still live survives a clean-up run (the expired side isn't visible through the API: see the Ready issue)
# What #88 moved into Go (server/record_hooks.go) is pinned by the tests that already covered it: expandtest.py (the
# characters enrich guard) and signintest.py (the sign-in log). The shared rate limiter (guard_utils.js) by limits.py,
# apitest.py, rolltest.py, admintest.py and foeshardtest.py.
# Invented accounts (tda, tdb). Needs the mail sink (tools/mailsink.py) like the other account tests.
# Run: python3 tools/test/web/tidytest.py [server URL], or via bash tools/test.sh server.
import json, os, urllib.request, urllib.error, sys, threading
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
def user(n):   # accounts are made by the superuser: the API refuses sign-up requests since #45
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok
    ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
(ta,ia),(tb,ib) = user('tda'), user('tdb')
# code mails go to the mail sink, as in accounttest.py
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'}, 'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)

# ── Notes: unclosed tags with an attribute are refused, a plain "<" isn't ────────────────────────────────────
c = req('POST','/api/collections/characters/records',{'ddb_id':900000002,'owner':ia,'data':{'id':900000002},'visibility':'private'},ta)[1]
note = lambda text: req('POST','/api/collections/notes/records',{'character':c['id'],'author':ia,'scope':'own','text':text,'at':1},ta)
for bad in ['an unclosed <img src=x onerror=alert(1) tag', 'see <svg/onload=alert(1)', 'a <a href="javascript:x" link', 'closed <b>bold</b>', '<IMG\tSRC=x ONERROR=y', '<x.y onmouseover=alert(1)>hi', '<a:b onclick=1']:
    s,v = note(bad); check('a new note is refused: '+bad, s==400, v)
for fine in ['goblins<orcs, and <3', 'a<b and HP < 10', '<- back to camp', 'x<y=z? no tag', 'if a < b > c']:
    s,v = note(fine); check('a plain "<" is fine: '+fine, s==200, v)
s,n = note('a clean note'); nid = (n or {}).get('id','x')
s,v = req('PATCH','/api/collections/notes/records/'+nid,{'text':'edited to <img src=x onerror=alert(1)'},ta); check('…an edit to an unclosed tag is refused too', s==400, v)
s,v = req('PATCH','/api/collections/notes/records/'+nid,{'text':'edited, goblins<orcs'},ta); check('…an edit with a plain "<" is fine', s==200, v)

# ── Account codes: one a minute, even when asked for all at once ──────────────────────────────────────────
got = []
def ask(): got.append(req('POST','/api/account/code',{'purpose':'password'},tb)[0])
th = [threading.Thread(target=ask) for _ in range(10)]
for t in th: t.start()
for t in th: t.join()
check('10 account-code requests at once: exactly one goes out, the others wait a minute', got.count(200)==1 and got.count(400)==9, sorted(got))

# ── The hourly clean-up keeps a live account code ─────────────────────────────────────────────────────────
s,_ = req('POST','/api/crons/hourly-cleanup',{},SU); check('the hourly clean-up runs', s==204, s)
s,v = req('POST','/api/account/confirm',{'code':'000000','password':'x'},tb)
check('…and a code asked for a moment ago is still there afterwards (not "ask for a code first")', s==400 and '8 to 72' in json.dumps(v), v)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
