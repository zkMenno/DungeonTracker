# Server test of #44's enrich guard (server/pb_hooks/ddb.pb.js, onRecordEnrich on "characters"): a character pulled
# into another answer by ?expand= never carries the full sheet (`data`) of someone else's character.
# Why: apitest.py covers play and notes → character. The guard rests on PocketBase marking expanded records with the
# "expand" request context, so this pins the other ways in: a memberships list and one membership, a back-relation
# chain from your own user record (users → your memberships → the table → everyone's memberships → their characters),
# and a live (realtime) update subscribed with ?expand=. Each also checks that your own character keeps its data, so a
# pass means "hidden", not "nothing came back". Own accounts (xpo, xpq), a code table: runs on the same fresh database
# as the other server tests (#58).
# Run: python3 tools/test/web/expandtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, urllib.request, urllib.error, urllib.parse, sys, threading, time, queue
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
mk = lambda tok, owner, ddb, mark, vis: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb,'mark':mark},'visibility':vis},tok)[1]
xc = lambda rec: (rec.get('expand') or {}).get('character') or {}

# P owns a public sheet (anyone signed in may open it, so an expand of it really comes back), Q sits at P's table
(tp,ip),(tq,iq) = user('xpo'), user('xpq')
cp, cq = mk(tp,ip,900000001,'P-SHEET','public'), mk(tq,iq,900000003,'Q-SHEET','private')
s,m = req('POST','/api/tables',{'name':'Expand test','character':cp['id']},tp); T, CODE = m['table']['id'], m['code']
s,_ = req('POST','/api/tables/join',{'code':CODE,'character':cq['id']},tq); check('setup: Q joins P\'s code table', s==200)
s,v = req('GET','/api/collections/characters/records/'+cp['id'],tok=tq)
check('setup: Q may open P\'s public sheet itself (context "default": the data is there, as the rules allow)', s==200 and v.get('data',{}).get('mark')=='P-SHEET', v)

# ── Memberships → character ───────────────────────────────────────────────
s,l = req('GET','/api/collections/memberships/records?expand=character&filter='+urllib.parse.quote('table="'+T+'"'),tok=tq)
byc = {xc(i).get('id'): xc(i) for i in l.get('items',[])} if s==200 else {}
check('a memberships list with ?expand=character: P\'s character comes back without its data', cp['id'] in byc and 'data' not in byc[cp['id']], l)
check('…while Q\'s own character keeps its data', cq['id'] in byc and byc[cq['id']].get('data',{}).get('mark')=='Q-SHEET', l)
mp = [i for i in l.get('items',[]) if i.get('character')==cp['id']]
s,v = req('GET','/api/collections/memberships/records/'+(mp[0]['id'] if mp else 'x')+'?expand=character',tok=tq)
check('…and one membership opened with ?expand=character (a single record, not a list)', s==200 and xc(v).get('id')==cp['id'] and 'data' not in xc(v), v)

# ── Back-relations from your own user record ─────────────────────────────────
EX = 'memberships_via_user.table.memberships_via_table.character'
s,v = req('GET','/api/collections/users/records/'+iq+'?expand='+EX,tok=tq)
chars = {}
for mm in (v.get('expand') or {}).get('memberships_via_user', []) if s==200 else []:
    for m2 in ((mm.get('expand') or {}).get('table') or {}).get('expand', {}).get('memberships_via_table', []):
        c = xc(m2); chars[c.get('id')] = c
check('users → my memberships → the table → its memberships → characters: P\'s comes back without its data', cp['id'] in chars and 'data' not in chars[cp['id']], v)
check('…and Q\'s own keeps it', cq['id'] in chars and chars[cq['id']].get('data',{}).get('mark')=='Q-SHEET', v)
s,v = req('GET','/api/collections/users/records/'+iq+'?expand=characters_via_owner',tok=tq)
own = (v.get('expand') or {}).get('characters_via_owner', []) if s==200 else []
check('users → characters_via_owner on my own record: my sheet keeps its data', own and own[0].get('data',{}).get('mark')=='Q-SHEET', v)

# ── A live update subscribed with ?expand= ───────────────────────────────────
# PocketBase's realtime: an SSE stream gives a clientId, a POST sets the subscriptions (with the auth header), and
# each change to a record the subscriber may list arrives as one event, enriched like an API answer.
events = queue.Queue()
def listen():
    try:
        with urllib.request.urlopen(urllib.request.Request(B+'/api/realtime'), timeout=20) as f:
            name = None
            for raw in f:
                line = raw.decode().rstrip('\n')
                if line.startswith('event:'): name = line[6:].strip()
                elif line.startswith('data:'): events.put((name, json.loads(line[5:] or 'null')))
    except Exception as err: events.put(('error', str(err)))
threading.Thread(target=listen, daemon=True).start()
name, d = events.get(timeout=10)
cid = d.get('clientId') if name == 'PB_CONNECT' else None
topic = 'memberships/*?options='+urllib.parse.quote(json.dumps({'query':{'expand':'character'}}))
# since #216 (server/realtime_guard.go) no page may watch a whole collection: the subscription itself is refused, and
# so no membership update (expanded or not) reaches Q at all
s,_ = req('POST','/api/realtime',{'clientId':cid,'subscriptions':[topic]},tq); check('Q can\'t subscribe to all memberships with ?expand=character (#216)', cid and s==403, [name, d, s])
time.sleep(0.5)
for who, mid in [('P\'s', mp[0]['id'] if mp else 'x'), ('Q\'s', next((i['id'] for i in l.get('items',[]) if i.get('character')==cq['id']), 'x'))]:
    req('PATCH','/api/collections/memberships/records/'+mid,{'name':'Renamed %d' % time.time()},SU)   # a change as the server makes one
got = {}
end = time.time() + 3
while time.time() < end and len(got) < 2:
    try: name, d = events.get(timeout=1)
    except queue.Empty: continue
    if name and name.startswith('memberships') and d: rec = d.get('record') or {}; got[rec.get('character')] = xc(rec)
check('…so no live update of P\'s membership, expanded or not, reaches Q', cp['id'] not in got and 'P-SHEET' not in json.dumps(got), got)

req('POST','/api/tables/delete',{'table':T},tp)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
