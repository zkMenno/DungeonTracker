# Server test for #171 (from the #131 security re-audit, 13 Nov 2026): a DM-screen save that changes nothing writes
# nothing (server/pb_hooks/foes.pb.js, foes_utils.js same()).
#   1. /api/foes/types: the same type sent again leaves its stored record as it was ("updated" unchanged); a real
#      change, or a newer stamp u, is still stored.
#   2. /api/foes/fight: the same fight sent again keeps v and "updated"; a changed fight is stored and v goes up.
#      The same data with its keys in another order counts as the same.
# Why: each save is a write on SQLite's single writer and a realtime round to the DM's other devices; repeated
# identical saves (a stuck client, a script) should cost a read only. The 120-a-minute cap stays as it was: the DM
# screen sends a fight change every 400 ms while the DM clicks, so a lower cap would refuse real play.
# Own accounts (fun1). Uses a code table the account makes itself, so it needs no D&D Beyond answers.
# Run: python3 tools/test/web/foesunchangedtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, urllib.request, urllib.error, urllib.parse, sys, time
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
# Makes <n>@example.test with a password (as the superuser: the API refuses sign-ups since #45) and signs in.
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# Prints PASS/FAIL for one check (with what came back when it fails) and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
q = lambda f: '?filter='+urllib.parse.quote(f)
stored = lambda col, f: req('GET','/api/collections/'+col+'/records'+q(f),tok=SU)[1].get('items',[])   # as the superuser sees it

(t, uid) = user('fun1')
gob = {'id':'gob1','name':'Goblin','ac':15,'hp':7,'ib':2,'atk':[{'n':'Scimitar','hit':4,'dmg':'1d6+2'}],'u':1000}

# ── 1. Bestiary types ──────────────────────────────────────────────
s,r = req('POST','/api/foes/types',{'put':[gob]},t); check('a new type is stored', s==200 and len(stored('foe_types','owner="%s"' % uid))==1, [s, r])
before = stored('foe_types','owner="%s"' % uid)[0]['updated']
time.sleep(1.1)   # "updated" has millisecond precision; a write a second later would show
s,r = req('POST','/api/foes/types',{'put':[gob]},t)
after = stored('foe_types','owner="%s"' % uid)[0]
check('the same type sent again writes nothing ("updated" unchanged)', s==200 and after['updated']==before, [s, before, after['updated']])
check('…and the answer still lists it', s==200 and [x['id'] for x in r['types']]==['gob1'], r)
s,r = req('POST','/api/foes/types',{'put':[dict(gob, hp=9, u=1001)]},t)
after = stored('foe_types','owner="%s"' % uid)[0]
check('a changed type is still stored', s==200 and after['data']['hp']==9 and after['updated']!=before, after)

# ── 2. The fight at a table the account is DM of ─────────────────────
s,m = req('POST','/api/tables',{'name':'Unchanged test','dm':True},t); TID = (m or {}).get('table',{}).get('id','')
check('setup: a code table with this account as DM', s==200 and TID, [s, m])
FIGHT = {'types':{'gob1':gob},'copies':[{'id':'cp01','t':'gob1','name':'Goblin 1','max':7,'hp':5}],'num':{'gob1':1},'lair':False}
s,r = req('POST','/api/foes/fight',{'table':TID,'fight':FIGHT},t); v1 = (r or {}).get('v')
check('a fight is stored (v 1)', s==200 and v1==1, [s, r])
f1 = stored('foe_fights','table="%s"' % TID)[0]['updated']
time.sleep(1.1)
s,r = req('POST','/api/foes/fight',{'table':TID,'fight':FIGHT},t)
check('the same fight sent again keeps v', s==200 and r['v']==v1, r)
check('…and writes nothing ("updated" unchanged)', stored('foe_fights','table="%s"' % TID)[0]['updated']==f1, stored('foe_fights','table="%s"' % TID))
shuffled = {'lair':False,'num':{'gob1':1},'copies':[{'hp':5,'max':7,'name':'Goblin 1','t':'gob1','id':'cp01'}],'types':{'gob1':dict(reversed(list(gob.items())))}}
s,r = req('POST','/api/foes/fight',{'table':TID,'fight':shuffled},t)
check('the same fight with its keys in another order counts as the same (v kept)', s==200 and r['v']==v1, r)
hit = json.loads(json.dumps(FIGHT)); hit['copies'][0]['hp'] = 2
s,r = req('POST','/api/foes/fight',{'table':TID,'fight':hit},t)
check('a changed fight is stored and v goes up', s==200 and r['v']==v1+1 and stored('foe_fights','table="%s"' % TID)[0]['data']['copies'][0]['hp']==2, r)
req('POST','/api/tables/delete',{'table':TID},t)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
