# Server test of three hardening points on the DM's stored fight (#58, from the post-batch review #57):
#   1. /api/foes/fight counts a call against the 120-a-minute limit before it checks the fight's size and shape
#      (server/pb_hooks/foes.pb.js), so refused saves count too and a script can't make the server walk big bodies
#      without limit. Proof: 120 broken saves, then a good one is refused (it would be stored if they weren't counted).
#   2. When the DM seat of a campaign table changes hands (/api/dm/check), the old DM's stored fight is deleted.
#   3. When the DM steps down (/api/dm/leave), their stored fight is deleted.
#   (2 and 3: server/pb_hooks/table.pb.js calls table_utils dropFoes; foestest.py covers only a table deleted.)
# Why: the fight holds what the DM keeps behind the screen; a new DM, or none, never inherits the last one's.
# Uses the saved D&D Beyond answers: the fixture campaign Saltreach Crossing (900200001) holds the code DM-FIXT01 in its
# description, so a superuser setting an account's waiting DM code to it stands in for "the DM pasted it". Own accounts
# (fhr, fha, fhb, fhp). Runs on the same fresh database as the other server tests, after rolltest.py (whose campaign
# table it reuses; on a database without one it seats a verified Pip of its own to make it).
# Run: python3 tools/test/web/foeshardtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, urllib.request, urllib.error, urllib.parse, sys, time
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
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
# Signs up <n>@example.test with a password and signs in: (token, user id).
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, _su())
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# Prints PASS/FAIL for one check (with what came back when it fails) and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
q = lambda f: '?filter='+urllib.parse.quote(f)
fights = lambda tid: req('GET','/api/collections/foe_fights/records'+q('table="'+tid+'"'),tok=SU)[1].get('items',[])   # what's stored, as the superuser sees it
gob = {'id':'gob1','name':'Goblin','ac':15,'hp':7,'ib':2,'atk':[{'n':'Scimitar','hit':4,'dmg':'1d6+2'}],'u':1000}
FIGHT = {'types':{'gob1':gob},'copies':[{'id':'cp01','t':'gob1','name':'Goblin 1','max':7,'hp':5}],'num':{'gob1':1}}
# A DM route: the /api/dm/ routes allow 10 a minute per address, shared with the tests before this one, so one 429
# waits out the minute and tries again.
def dm(path, body, tok):
    s,r = req('POST','/api/dm/'+path,body,tok)
    if s == 429: time.sleep(61); s,r = req('POST','/api/dm/'+path,body,tok)
    return s,r

# ── 1. The rate limit comes before the size and shape check ─────────────────────
(tr,ir) = user('fhr')
s,m = req('POST','/api/tables',{'name':'Rate test','dm':True},tr); RT = m['table']['id']
codes = [req('POST','/api/foes/fight',{'table':RT,'fight':[1,2]},tr)[0] for _ in range(120)]
check('120 broken fights from the DM are each refused (400)', codes==[400]*120, sorted(set(codes)))
s,r = req('POST','/api/foes/fight',{'table':RT,'fight':FIGHT},tr)
check('…and they counted: a good fight right after is refused for now (429), not stored', s==429 and fights(RT)==[], [s, r])
req('POST','/api/tables/delete',{'table':RT},tr)

# ── 2 and 3. A DM seat changing hands on a campaign table ──────────────────────
CAMP = 'https://www.dndbeyond.com/campaigns/900200001'
camp = lambda: req('GET','/api/collections/tables/records'+q("campaign='900200001'"),tok=SU)[1].get('items',[])
if not camp():   # run on its own: seat a verified Pip (900000002, in the campaign) so the campaign table exists
    (tp,ip) = user('fhp')
    pip = req('POST','/api/collections/characters/records',{'ddb_id':900000002,'owner':ip,'data':{'id':900000002},'visibility':'private'},tp)[1]
    req('PATCH','/api/collections/characters/records/'+pip['id'],{'verified':True},SU); req('GET','/api/tables?character='+pip['id'],tok=tp)
CT = (camp() or [{}])[0].get('id','')
check('setup: the campaign table is there', CT)
# becomes the DM by code: asks for one, the superuser sets it to the one in the fixture's description, checks
def become_dm(tok, uid):
    dm('claim',{'campaign':CAMP},tok)
    c = req('GET','/api/collections/dm_claims/records'+q("table='%s' && user='%s'" % (CT, uid)),tok=SU)[1]['items']
    if c: req('PATCH','/api/collections/dm_claims/records/'+c[0]['id'],{'code':'DM-FIXT01'},SU)
    return dm('check',{'campaign':CAMP},tok)
(ta,ia),(tb,ib) = user('fha'), user('fhb')
s,r = become_dm(ta, ia); check('setup: A becomes the campaign table\'s DM by code', s==200 and r.get('dm') is True and r.get('how')=='code', [s, r])
s,r = req('POST','/api/foes/fight',{'table':CT,'fight':FIGHT},ta)
check('A stores a fight there', s==200 and [x['dm'] for x in fights(CT)]==[ia], [s, r])
s,r = become_dm(tb, ib); check('B proves they are the DM: the seat changes hands (/api/dm/check)', s==200 and r.get('dm') is True and r.get('how')=='code', [s, r])
check('…and A\'s stored fight is deleted with the handover, before B saves anything', fights(CT)==[], fights(CT))
s,r = req('GET','/api/foes/fight?table='+CT,tok=ta); check('…A can\'t read it any more (404)', s==404, r)
s,r = req('GET','/api/foes/fight?table='+CT,tok=tb); check('…and B starts with no fight', s==200 and r['fight'] is None and r['v']==0, r)
s,r = req('POST','/api/foes/fight',{'table':CT,'fight':FIGHT},tb)
check('B stores a fight of their own', s==200 and [x['dm'] for x in fights(CT)]==[ib], [s, r])
s,r = dm('leave',{'table':CT},tb); check('B steps down (/api/dm/leave): the table stays, without a DM', s==200 and camp() and camp()[0]['dm']=='', [s, r])
check('…and B\'s stored fight is deleted with it', fights(CT)==[], fights(CT))

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
