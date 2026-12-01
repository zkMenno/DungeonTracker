# Server test: deleting an account that is a DM and a table's maker, and has rolled, kept enemies, written notes and
# sent feedback (sweep #70, 12 Nov 2026: this path had no test anywhere).
# Why: the privacy page promises that deleting the account removes everything that is the player's, straight away
# (src/text/legal.json), and the other players at that table must keep a working table list. This pins that after
# DELETE users/<id> no characters, trackers, notes, feedback, enemy types or fights of the account are left, the
# table's DM seat is empty, and the other player's own character, tracker and table list are untouched.
# Since #381 (DTF-PRIV-001, Menno 26 Nov): her board's map pictures go too, files included, and the table forgets
# her D&D Beyond account (dm_ddb_user); since #536 the table's campaign picture too. The file check looks in the local
# server's storage (PB_WORK, tools/devserver.sh).
# Invented accounts (dora, eli) on the same fresh database as the other server tests.
# Lines marked KNOWN are known gaps, each with the Job issue that fixes it: they print but don't fail the run.
# Run: python3 tools/test/web/deletetest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, os, urllib.request, urllib.error, urllib.parse, uuid, sys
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
q = lambda f: '?perPage=200&filter='+urllib.parse.quote(f)
count = lambda coll, f: (lambda s, d: d['totalItems'] if s == 200 else -1)(*req('GET','/api/collections/'+coll+'/records'+q(f),tok=SU))
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},tok)[1]

(td,idd),(te,ie) = user('deldora'), user('deleli')
cd, ce = mk(td,idd,900000002), mk(te,ie,900000040)
check('setup: both players add a character', cd and ce and cd.get('id') and ce.get('id'), [cd, ce])
s,_ = req('POST','/api/collections/play/records',{'character':cd['id'],'state':{'hp':9}},td); check('setup: Dora saves a tracker', s==200)
s,_ = req('POST','/api/collections/play/records',{'character':ce['id'],'state':{'hp':4}},te); check('setup: Eli saves a tracker', s==200)
s,_ = req('POST','/api/collections/notes/records',{'character':cd['id'],'author':idd,'scope':'own','text':'my secret plan','at':1},td); check('setup: Dora writes a note', s==200, _)
s,m = req('POST','/api/tables',{'name':'Delete test','dm':True},td); check('setup: Dora makes a code table and runs it as DM', s==200, m)
T, CODE = m['table']['id'], m['code']
s,_ = req('POST','/api/tables/join',{'code':CODE,'character':ce['id']},te); check('setup: Eli joins with the code', s==200, _)
s,_ = req('POST','/api/tables/join',{'code':CODE,'character':cd['id']},td)
s,r = req('POST','/api/roll',{'table':T,'character':cd['id'],'dice':[{'n':1,'s':20}],'kind':'check','to':'table'},td); check('setup: Dora rolls at the table', s==200, r)
gob = {'id':'delgob','name':'Goblin','ac':15,'hp':7,'ib':2,'atk':[{'n':'Scimitar','hit':4,'dmg':'1d6+2'}],'la':0,'u':1000}
s,_ = req('POST','/api/foes/types',{'put':[gob]},td); check('setup: Dora keeps an enemy type', s==200, _)
s,_ = req('POST','/api/foes/fight',{'table':T,'fight':{'types':{'delgob':gob},'copies':[{'id':'c1','t':'delgob','name':'Goblin 1','max':7,'hp':7}],'num':{'delgob':1}}},td)
check('setup: Dora saves a fight at her table', s==200, _)
s,_ = req('POST','/api/collections/feedback/records',{'kind':'idea','text':'more goblins please','author':idd},td); check('setup: Dora sends feedback', s==200, _)
# her table's board with a map picture (#381), and the D&D Beyond account she proved DM status with (set here: a code
# table never asks for one, a campaign table does; the field is the same)
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()
def upmap(table, tok):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + PHOTO + ('\r\n--%s--\r\n' % k).encode()
    r = urllib.request.Request(B+'/api/board/map/'+table, method='POST', data=body, headers={'content-type':'multipart/form-data; boundary='+k, 'Authorization':tok})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, e.read()[:200]
s,bo = req('POST','/api/board/open',{'table':T},td); BID = (bo or {}).get('board',{}).get('id') if s == 200 else None
s,um = upmap(T, td); check('setup: Dora opens the map board and adds a map', BID and s == 200, [s, um])
maps = req('GET','/api/collections/board_maps/records'+q('board="%s"' % BID),tok=SU)[1].get('items', [])
MAPDIR = [os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'storage', m['collectionId'], m['id']) for m in maps]
check('setup: …its picture is stored', len(maps) == 1 and (not os.path.isdir(os.path.dirname(os.path.dirname(MAPDIR[0]))) or os.path.isdir(MAPDIR[0])), maps)
# and the table's campaign picture (#536): it shows to everyone still at the table, so it must go with her too
s,up = upmap('campimg/'+T, td); check('setup: Dora puts up a campaign picture', s == 200, [s, up])
pics = req('GET','/api/collections/table_pics/records'+q('table="%s"' % T),tok=SU)[1].get('items', [])
PICDIR = [os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'storage', x['collectionId'], x['id']) for x in pics]
check('setup: …it is stored', len(pics) == 1, pics)
s,_ = req('PATCH','/api/collections/tables/records/'+T,{'dm_ddb_user':4242},SU); check('setup: the table holds her D&D Beyond account', s==200, _)
before = {c: count(c, f) for c, f in [('characters','owner="%s"' % idd), ('notes','author="%s"' % idd), ('feedback','author="%s"' % idd),
          ('foe_types','owner="%s"' % idd), ('foe_fights','table="%s"' % T)]}
check('setup: the superuser sees each of them before the delete', all(v >= 1 for v in before.values()), before)

# ── The delete ──────────────────────────────────────────────────────────
# her own delete needs an emailed code since #453 (accountdeletetest.py checks that path, after the mail sink starts);
# the clean-up below is the same whoever deletes, so the superuser does it here
s,d = req('DELETE','/api/collections/users/records/'+idd,tok=td); check('Dora\'s own delete without an emailed code: refused (400), nothing gone', s == 400 and req('GET','/api/collections/users/records/'+idd,tok=SU)[0] == 200, [s, d])
s,d = req('DELETE','/api/collections/users/records/'+idd,tok=SU); check('her account is deleted (2xx)', 200 <= s < 300, d)
s,_ = req('GET','/api/collections/users/records/'+idd,tok=SU); check('…the account is gone', s==404)
for c, f in [('characters','owner="%s"' % idd), ('play','character="%s"' % cd['id']), ('notes','author="%s"' % idd),
             ('feedback','author="%s"' % idd), ('foe_types','owner="%s"' % idd), ('memberships','character="%s"' % cd['id']),
             ('dm_claims','user="%s"' % idd)]:
    n = count(c, f); check('…no %s of hers left' % c, n == 0, {c: n})
s,t = req('GET','/api/collections/tables/records/'+T,tok=SU)
if s == 200:
    check('…the table no longer names her as its DM', t.get('dm') in ('', None), {'dm': t.get('dm')})
    n = count('foe_fights','table="%s"' % T); check('…her fight at that table is gone (the DM\'s HP and AC stay behind the screen)', n == 0, {'foe_fights': n})
    t2 = req('GET','/api/collections/tables/records/'+T+'?fields=dm_ddb_user',tok=SU)[1] or {}
    check('…and no longer holds her D&D Beyond account (#381)', t2.get('dm_ddb_user') in (0, None), t2)
else:
    check('…or the table went with its maker', s == 404, t)

n = count('board_maps','board="%s"' % BID); check('…no map of her board left (#381)', n == 0, {'board_maps': n})
left = [d for d in MAPDIR if os.path.isdir(d) and os.listdir(d)]
check('…nor its picture files in storage (#381)', not left, left)
n = count('table_pics','table="%s"' % T); check('…no campaign picture of her table left (#536)', n == 0, {'table_pics': n})
left = [d for d in PICDIR if os.path.isdir(d) and os.listdir(d)]
check('…nor its files in storage (#536)', not left, left)

# ── The other player ──────────────────────────────────────────────────────────
s,l = req('GET','/api/tables?character='+ce['id'],tok=te); check('Eli\'s table list still answers (not 500)', s==200, l)
s,c = req('GET','/api/collections/characters/records/'+ce['id'],tok=te); check('…his character is untouched', s==200 and c['owner']==ie, c)
s,p = req('GET','/api/collections/play/records'+q('character="%s"' % ce['id']),tok=te)
check('…and so is his tracker', s==200 and p['totalItems']==1 and p['items'][0]['state'].get('hp')==4, p)
if s == 200:
    s,r = req('POST','/api/tables/leave',{'table':T,'character':ce['id']},te); check('…and he can still leave the orphaned table', s in (200, 204), r)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
