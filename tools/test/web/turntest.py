# Server test of the turn order on the players' sheets (POST /api/tables/turns in server/pb_hooks/table.pb.js, the
# shape check table_utils.js checkTurns, field tables.turns from pb_migrations/1763300000_turn_order.js).
# Why: the turn order sits on the table record, which everyone at the table reads, so this pins who may write it
# (only the table's DM), who may read it (its DM and the players seated there, nobody else), and that a bad shape
# never gets stored. Uses a code table (no D&D Beyond campaign needed) and its own accounts (turnd, turna, turnb,
# turno), so it runs on the same fresh database after rolltest.py.
# Run: python3 tools/test/web/turntest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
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
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},tok)[1]
turns = lambda tok, table, t: req('POST','/api/tables/turns',{'table':table,'turns':t},tok)
view = lambda tok, table: req('GET','/api/collections/tables/records/'+table,tok=tok)

(td,idd),(ta,ia),(tb,ib),(to,io) = user('turnd'), user('turna'), user('turnb'), user('turno')
ca, cb, co = mk(ta,ia,900000002), mk(tb,ib,900000001), mk(to,io,900000003)
# the DM makes a code table and runs it; two players sit down with the code
s,m = req('POST','/api/tables',{'name':'Turn test','dm':True},td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta,ca),(tb,cb)]: req('POST','/api/tables/join',{'code':CODE,'character':c['id']},tok)
s,v = view(ta, T); check('before any fight: the table has no turn order', s==200 and not v.get('turns'), v)

# ── The DM sets it ──────────────────────────────────────────────────────────────────────────────────────────
now = int(time.time()*1000)
fight = {'since': now-5000, 'round': 2, 'cur': 1, 'list': [
    {'n':'Pip Mossbottom','t':18,'c':ca['id']}, {'n':'Corwin Tidewell','t':12,'c':cb['id']}, {'n':'Ogre','t':None},
    {'n':'Spy','t':7,'c':co['id']}]}   # the last one names a character that isn't seated here
s,r = turns(td, T, fight)
check('the DM sets the turn order', s==200 and r['ok'] is True and r['turns']['round']==2 and r['turns']['cur']==1, r)
check('…the server stamps the time it got it', s==200 and abs(r['turns']['at']-now) < 60000, r)
check('…a character that isn\'t seated keeps its name but loses its id', s==200 and r['turns']['list'][3]=={'n':'Spy','t':7}, r)
check('…a roll behind the screen stays without a number (t: null)', s==200 and r['turns']['list'][2]=={'n':'Ogre','t':None}, r)

# ── Who reads it ────────────────────────────────────────────────────────────────────────────────────────────
s,v = view(ta, T); check('a seated player reads it on the table record (what the sheet listens to)', s==200 and v.get('turns',{}).get('list',[{}])[0].get('n')=='Pip Mossbottom' and v['turns']['cur']==1, v)
s,l = req('GET','/api/tables?character='+cb['id'],tok=tb)
check('…and the other player gets it with the table list (GET /api/tables)', s==200 and l['tables'] and l['tables'][0].get('turns',{}).get('round')==2, l)
s,v = view(td, T); check('the DM reads it too', s==200 and v['turns']['round']==2)
s,v = view(to, T); check('someone not at the table can\'t read the table (404)', s==404, v)
s,l = req('GET','/api/collections/tables/records?filter='+urllib.parse.quote('id="'+T+'"'),tok=to); check('…nor find it in a list', s==200 and l['items']==[], l)
s,l = req('GET','/api/collections/tables/records?filter='+urllib.parse.quote('turns!=null'),tok=to); check('…nor in a list filtered on turns', s==200 and l['items']==[], l)
s,l = req('GET','/api/tables',tok=to); check('…and their own table list doesn\'t have it', s==200 and all(x['id']!=T for x in l['tables']), l)
s,_ = view(None, T); check('signed out: nothing', s in (401,403,404))

# ── Who writes it ───────────────────────────────────────────────────────────────────────────────────────────
evil = dict(fight, round=9, list=[{'n':'Hacked','t':1}], cur=0)
s,_ = turns(ta, T, evil); check('a player at the table can\'t write it (404, like a table that doesn\'t exist)', s==404)
s,_ = turns(to, T, evil); check('…nor someone from outside', s==404)
s,_ = turns(None, T, evil); check('…nor anyone signed out', s==401)
s,_ = turns(td, 'nosuchtable0001', evil); check('…and a table that doesn\'t exist: 404', s==404)
s,_ = req('PATCH','/api/collections/tables/records/'+T,{'turns':evil},ta); check('a player can\'t write the record directly', s>=400)
s,_ = req('PATCH','/api/collections/tables/records/'+T,{'turns':evil},td); check('…nor can the DM (only through the checked route)', s>=400)
s,v = view(ta, T); check('…the order is still the DM\'s', v.get('turns',{}).get('round')==2 and v['turns']['list'][0]['n']=='Pip Mossbottom', v)

# ── Bad shapes ──────────────────────────────────────────────────────────────────────────────────────────────
base = {'since': now, 'round': 1, 'cur': 0, 'list': [{'n':'A','t':10}]}
bad = ['a string', [1,2], {'since':'soon','round':1,'cur':0,'list':[]}, dict(base, since=now+3*86400000), dict(base, round=0), dict(base, round=1000),
       dict(base, cur=1), dict(base, cur=-1), dict(base, list='x'), dict(base, list=[{'n':'A','t':1}]*31), dict(base, list=[{'n':'','t':1}]),
       dict(base, list=[{'n':'x'*401,'t':1}]), dict(base, list=[{'n':'<img src=x onerror=alert(1)>','t':1}]), dict(base, list=[{'n':'A','t':100}]),
       dict(base, list=[{'n':'A','t':'ten'}]), dict(base, list=[{'n':'A','t':1,'c':'../../x'}]), dict(base, list=[None]), dict(base, list=[{'n':'🐉'*30,'t':1}]*30)]
codes = [turns(td, T, b)[0] for b in bad]
check('bad shapes are refused with 400 (not an object, bad time, round 0/1000, cur off the list, 31 rows, empty/401-character/tagged name, bad total or id, past 4,000 bytes)', all(c==400 for c in codes), codes)
s,v = view(ta, T); check('…and none of them changed what the players see', v.get('turns',{}).get('round')==2, v)

# ── Names (review 3 Nov 2026): half an emoji, zero-width characters, too long ───────────────────────────────
name = lambda n: (lambda r: r[1]['turns']['list'][0]['n'] if r[0]==200 else r)(turns(td, T, dict(fight, cur=0, list=[{'n':n,'t':5}])))
# half an emoji (a lone surrogate): PocketBase refuses the whole request body before the route runs (so the DM screen
# cuts names by code points and drops broken halves before sending, web/dm.js cut60); what's stored stays as it was
half = 'Ogre \U0001F409'.encode('utf-16-le', 'surrogatepass')[:-2].decode('utf-16-le', 'surrogatepass')
s,_ = turns(td, T, dict(fight, list=[{'n':half,'t':5}])); s2,v = view(ta, T)
check('a name cut in the middle of an emoji: refused (400), and the stored order is untouched', s==400 and v.get('turns',{}).get('list',[{}])[0].get('n')=='Pip Mossbottom', (s, v))
check('a name of only zero-width characters is stored as "?" (the order still goes through)', name('\u200b\u200d\u2060')=='?')
check('zero-width and right-to-left characters are taken out of a name', name('Gob\u200blin\u202e')=='Goblin')
check('a name of 61 characters is cut to 60', name('x'*61)=='x'*60)
check('70 emoji: cut to 60 whole ones', name('\U0001F409'*70)=='\U0001F409'*60)
turns(td, T, fight)

# ── Next turn, the end of the fight, a player who's removed ─────────────────────────────────────────────────
s,_ = turns(td, T, dict(fight, cur=2)); s2,v = view(tb, T); check('Next turn: the players read the new turn', s==200 and v['turns']['cur']==2, v)
s,_ = req('POST','/api/tables/kick',{'table':T,'character':cb['id']},td); s2,v = view(tb, T)
check('a player taken off the table can\'t read it any more', s==200 and s2==404, v)
s,r = turns(td, T, None); s2,v = view(ta, T)
check('End fight (null): stored as no turn order, the players read none', s==200 and r['turns'] is None and not v.get('turns'), v)
s,r = turns(td, T, {}); check('…{} means the same', s==200 and r['turns'] is None)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
