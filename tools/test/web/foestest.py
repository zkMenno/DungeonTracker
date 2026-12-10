# Server test of the DM's enemies on the account (DM tools phase 3: server/pb_hooks/foes.pb.js, shape checks
# foes_utils.js, collections from pb_migrations/1763600000_dm_foes.js) and the players' "bloodied" yes/no on the turn
# order (table_utils.js checkTurns).
# Why: the bestiary and the running fight hold what the DM keeps behind the screen (HP, AC, attacks). This pins that
# only the owner reads their bestiary, only the table's DM reads its fight (not the players at the table, not a
# stranger, not after the seat changes hands), that the caps hold, that a newer copy is never overwritten by an
# older one, and that players get a bare true/false and nothing more. Own accounts (foed, foea, foeo), a code table:
# runs on the same fresh database as the other server tests.
# Run: python3 tools/test/web/foestest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import os, json, urllib.request, urllib.error, urllib.parse, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok   # the shared test helpers (#534)
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},tok)[1]
q = lambda f: '?filter='+urllib.parse.quote(f)

(td,idd),(ta,ia),(to,io) = user('foed'), user('foea'), user('foeo')
ca = mk(ta,ia,900000040)
s,m = req('POST','/api/tables',{'name':'Foe test','dm':True},td); T, CODE = m['table']['id'], m['code']
req('POST','/api/tables/join',{'code':CODE,'character':ca['id']},ta)

gob = {'id':'gob1','name':'Goblin','ac':15,'hp':7,'hpf':'2d6','ib':2,'atk':[{'n':'Scimitar','hit':4,'dmg':'1d6+2','rc':0},{'n':'Fire breath','hit':None,'dmg':'2d6','rc':5}],
       'notes':'Nimble Escape','la':0,'ab':[8,14,10,10,8,8],'sv':[None,None,None,None,None,None],'u':1000}
ogre = {'id':'ogre1','name':'Ogre <b>','ac':11,'hp':59,'ib':-1,'atk':[{'n':'Club','hit':6,'dmg':'2d8+4'}],'la':2,'u':1000,'evil':'x'}

# ── The bestiary ──────────────────────────────────────────────────────────
s,r = req('POST','/api/foes/types',{'put':[gob,ogre]},td)
check('the DM stores two enemy types', s==200 and sorted(x['id'] for x in r['types'])==['gob1','ogre1'] and r['full']==[], r)
o = [x for x in r['types'] if x['id']=='ogre1'][0] if s==200 else {}
check('…cleaned like the DM screen does: "<" replaced, unknown keys dropped', o.get('name')=='Ogre ‹b>' and 'evil' not in o, o)
g = [x for x in r['types'] if x['id']=='gob1'][0] if s==200 else {}
check('…the phase 4 fields kept (recharge, legendary actions, scores)', g.get('atk',[{}]*2)[1].get('rc')==5 and g['atk'][1]['hit'] is None and o.get('la')==2 and g.get('ab')==[8,14,10,10,8,8], g)
s,r = req('GET','/api/foes/types',tok=td); check('the DM reads them back (the other device)', s==200 and len(r['types'])==2, r)
s,l = req('GET','/api/collections/foe_types/records',tok=td); check('…and may list them directly (what live updates use)', s==200 and l['totalItems']==2, l)
rid = l['items'][0]['id'] if s==200 and l['items'] else 'x'
for who, tok in [('a player at the DM\'s table', ta), ('a stranger', to)]:
    s,r = req('GET','/api/foes/types',tok=tok); check(who+' gets only their own bestiary (empty)', s==200 and r['types']==[], r)
    s,l = req('GET','/api/collections/foe_types/records',tok=tok); check('…can\'t list the DM\'s', s==200 and l['items']==[], l)
    s,v = req('GET','/api/collections/foe_types/records/'+rid,tok=tok); check('…nor open one by its id (404)', s==404, v)
    s,v = req('PATCH','/api/collections/foe_types/records/'+rid,{'data':{'id':'gob1','name':'Hacked'}},tok); check('…nor change one directly', s in (403,404), v)
s,v = req('POST','/api/collections/foe_types/records',{'owner':idd,'eid':'evil1','data':{}},to); check('nobody creates a type directly, not even for the DM', s in (400,403), v)
s,v = req('PATCH','/api/collections/foe_types/records/'+rid,{'data':{'id':'gob1','name':'Mine'}},td); check('…and the DM can\'t write around the checks either', s in (403,404), v)
s,_ = req('GET','/api/foes/types'); check('signed out: nothing', s==401)

s,r = req('POST','/api/foes/types',{'put':[dict(gob, name='Old goblin', u=500)]},td)
check('an older copy (u smaller) never overwrites a newer one', s==200 and [x for x in r['types'] if x['id']=='gob1'][0]['name']=='Goblin', r)
s,r = req('POST','/api/foes/types',{'put':[dict(gob, name='Goblin boss', u=2000)]},td)
check('…a newer one does', s==200 and [x for x in r['types'] if x['id']=='gob1'][0]['name']=='Goblin boss', r)
s,r = req('POST','/api/foes/types',{'put':[dict(gob, id='big1', x='🐉'*2600, notes='🐉'*400, kind='🐉'*60, src='🐉'*50)]},td)
check('a type over 12 KB is refused on its own, not cut (it comes back in "bad")', s==200 and r['bad']==['big1'] and all(x['id']!='big1' for x in r['types']), r)
s,r = req('POST','/api/foes/types',{'put':[dict(gob, id='BAD id'), dict(gob, id='fine1', u=1)]},td); check('…and one with a bad id, while the good one beside it is stored', s==200 and r['bad']==[''] and any(x['id']=='fine1' for x in r['types']), r)
req('POST','/api/foes/types',{'del':['fine1']},td)
s,r = req('POST','/api/foes/types',{'put':[dict(gob, id='t%03d' % i, u=1) for i in range(60)]},td)
check('the bestiary holds 60: of 60 new ones, the 2 past the cap come back as "full"', s==200 and len(r['types'])==60 and len(r['full'])==2, {k: (len(v) if isinstance(v,list) else v) for k,v in (r or {}).items()})
s,r = req('POST','/api/foes/types',{'del':['t000','t001','nope']},td); check('deleting frees room', s==200 and len(r['types'])==58, len(r.get('types',[])))

# ── The fight ──────────────────────────────────────────────────────────
fight = {'types':{'gob1':gob,'ogre1':ogre},'copies':[{'id':'cp%02d' % i,'t':'gob1','name':'Goblin %d' % i,'max':7,'hp':7-i%8,'cond':['Prone','Nope','Prone'],'lu':0,'sp':[1,0]} for i in range(45)],
         'num':{'gob1':45},'init':{'goblins':['cp00','cp04']},'lair':True}
s,r = req('POST','/api/foes/fight',{'table':T,'fight':fight},td)
check('the DM stores the fight at their table', s==200 and r['v']==1 and r['id'], r)
f = r.get('fight',{}) if s==200 else {}
check('…at most 40 copies', len(f.get('copies',[]))==40, len(f.get('copies',[])))
check('…conditions only known ones, each once; spent only actions that recharge', f.get('copies',[{}])[0].get('cond')==['Prone'] and f['copies'][0].get('sp')==[1], f.get('copies',[{}])[0])
FID = r.get('id','x')
s,r = req('POST','/api/foes/fight',{'table':T,'fight':dict(fight, lair=False)},td); check('a second save counts up', s==200 and r['v']==2 and r['id']==FID, r)
s,r = req('GET','/api/foes/fight?table='+T,tok=td); check('the DM\'s other device reads the same fight', s==200 and r['v']==2 and r['fight']['lair'] is False and len(r['fight']['copies'])==40, r)
s,v = req('GET','/api/collections/foe_fights/records/'+FID,tok=td); check('…and may open it directly (what live updates use)', s==200 and v['v']==2, v)
for who, tok in [('a player seated at the table', ta), ('a stranger', to)]:
    s,r = req('GET','/api/foes/fight?table='+T,tok=tok); check(who+' can\'t read the fight (404)', s==404, r)
    s,v = req('GET','/api/collections/foe_fights/records/'+FID,tok=tok); check('…nor open its record', s==404, v)
    s,l = req('GET','/api/collections/foe_fights/records'+q('table="'+T+'"'),tok=tok); check('…nor find it in a list', s==200 and l['items']==[], l)
    s,r = req('POST','/api/foes/fight',{'table':T,'fight':{}},tok); check('…nor write it (404)', s==404, r)
for f_ in ['foe_fights_via_table.data ~ "Scimitar"', 'foe_fights_via_table.v > 0', 'foe_fights_via_table.id != ""']:
    s,l = req('GET','/api/collections/tables/records'+q('id="'+T+'" && '+f_),tok=ta)
    check('a player can\'t probe the fight through their own table ('+f_+')', s in (200,400) and (s==400 or l['items']==[]), l)
s,l = req('GET','/api/collections/tables/records'+q('id="'+T+'" && foe_fights_via_table.data ~ "Scimitar"'),tok=td)
check('…while the same filter does find it for the DM (so the probe above is a real one)', s==200 and len(l['items'])==1, l)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':{'types':{('ty%02d' % i): dict(gob, x='🐉'*2600) for i in range(60)}}},td)
check('a fight over 200 KB is refused (400)', s==400, r)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':[1,2]},td); check('…and one that isn\'t an object', s==400, r)

# ── Bloodied on the players' turn order ─────────────────────────────────────
# (since #263 the server keeps a row's "bloodied" only when a copy it stands for really is: the Goblins row stands for
# cp00 at 7/7 and cp04 at 3/7, bloodied; before #263 it stood for cp00 and cp01, neither bloodied)
now = int(time.time()*1000)
turns = lambda b: req('POST','/api/tables/turns',{'table':T,'turns':{'since':now-1000,'round':1,'cur':0,'list':[{'n':'Pip','t':15,'c':ca['id']},{'n':'Goblins','t':None,'b':b}]}},td)
s,r = turns('12/18'); check('bloodied must be true or false: "12/18" is refused', s==400, r)
s,r = turns(5); check('…so is a number', s==400, r)
s,r = turns({'hp':3}); check('…and an object', s==400, r)
s,r = turns(True); check('the DM sends "bloodied" on an enemy row', s==200 and r['turns']['list'][1]=={'n':'Goblins','t':None,'b':True}, r)
s,v = req('GET','/api/collections/tables/records/'+T,tok=ta)
rows = v.get('turns',{}).get('list',[]) if s==200 else []
check('a player reads the turn order: the enemy row has exactly a name, no number and the yes/no', s==200 and rows[1]=={'n':'Goblins','t':None,'b':True}, rows)
check('…and nothing on the table record carries HP or AC', s==200 and all(k not in json.dumps(v) for k in ['"hp"','"ac"','"max"','Scimitar']), v)
s,r = turns(False); check('not bloodied: the row has no b at all', s==200 and r['turns']['list'][1]=={'n':'Goblins','t':None}, r)
# #711: a hurt sends both the turn order and the fight. When the order lands first, the stored fight still says unhurt
# and "bloodied" goes; the fight landing a moment later must bring it back (from the DM's whole order, turns_dm)
cur = req('GET','/api/foes/fight?table='+T,tok=td)[1]['fight']
unhurt = json.loads(json.dumps(cur)); [c.update(hp=c['max']) for c in unhurt['copies'] if c['id'] in cur['init']['goblins']]
check('setup: the goblins back to full HP', req('POST','/api/foes/fight',{'table':T,'fight':unhurt},td)[0]==200)
s,r = turns(True); check('#711: the order (bloodied) lands before the fight that hurts: "bloodied" goes for now', s==200 and r['turns']['list'][1]=={'n':'Goblins','t':None}, r)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':cur},td)
s2,v = req('GET','/api/collections/tables/records/'+T,tok=ta)
check('…and the fight landing next brings it back on the players\' turn order', s==200 and s2==200 and v['turns']['list'][1]=={'n':'Goblins','t':None,'b':True}, [s, v.get('turns')])
# …but an enemy that left the strip (Hidden) and that the DM then deletes never comes back from the DM's order
# (the security review of #711: its copies gone, nothing marks it Hidden any more)
hid = json.loads(json.dumps(cur)); og = [c for c in hid['copies'] if c['id'] not in cur['init']['goblins']][-1]   # (40 copies: the most there may be)
og.update(vis='h'); hid['init']['ogre'] = [og['id']]
req('POST','/api/foes/fight',{'table':T,'fight':hid},td)
s,r = req('POST','/api/tables/turns',{'table':T,'turns':{'since':now-1000,'round':1,'cur':0,'list':[{'n':'Pip','t':15,'c':ca['id']},{'n':'Goblins','t':None,'b':True},{'n':'Ogre','t':12}]}},td)
check('setup: the Hidden ogre is not on the players\' turn order', s==200 and [x['n'] for x in r['turns']['list']]==['Pip','Goblins'], r)
gone = json.loads(json.dumps(hid)); gone['copies'] = [c for c in gone['copies'] if c['id'] != og['id']]; del gone['init']['ogre']
s,r = req('POST','/api/foes/fight',{'table':T,'fight':gone},td)
s2,v = req('GET','/api/collections/tables/records/'+T,tok=ta)
check('…and once the DM deletes it, its name and initiative still never reach the players', s==200 and s2==200 and 'Ogre' not in json.dumps(v.get('turns')) and [x['n'] for x in v['turns']['list']]==['Pip','Goblins'], [s, v.get('turns')])
# …nor a Hidden impostor named like a seated character, deleted by the DM (round 2 of the review)
dop = json.loads(json.dumps(gone)); dg = [c for c in dop['copies'] if c['id'] not in cur['init']['goblins']][-1]; dg.update(vis='h'); dop['init']['pip'] = [dg['id']]
req('POST','/api/foes/fight',{'table':T,'fight':dop},td)
s,r = req('POST','/api/tables/turns',{'table':T,'turns':{'since':now-1000,'round':1,'cur':1,'list':[{'n':'Pip','t':18,'b':True},{'n':'Pip','t':15,'c':ca['id']},{'n':'Goblins','t':None,'b':True}]}},td)
check('setup: the Hidden impostor "Pip" is not on the players\' turn order', s==200 and r['turns']['list']==[{'n':'Pip','t':15,'c':ca['id']},{'n':'Goblins','t':None,'b':True}], r)
nod = json.loads(json.dumps(dop)); nod['copies'] = [c for c in nod['copies'] if c['id'] != dg['id']]; del nod['init']['pip']
s,r = req('POST','/api/foes/fight',{'table':T,'fight':nod},td)
s2,v = req('GET','/api/collections/tables/records/'+T,tok=ta)
check('…and once the DM deletes it, it still never reaches the players (no row at 18)', s==200 and s2==200 and '18' not in json.dumps([x.get('t') for x in v['turns']['list']]) and v['turns']['list'][-2:]==[{'n':'Pip','t':15,'c':ca['id']},{'n':'Goblins','t':None,'b':True}], [s, v.get('turns')])

# ── The fight goes with the table ─────────────────────────────────────────
# (A DM seat changing hands deletes it too: table.pb.js /api/dm/check and /api/dm/leave call dropFoes, and the read
# rule asks that the reader is still the table's DM. A code table's own DM can't step down, so that path is the
# campaign tables' and is checked in the review; here the table itself goes.)
s,_ = req('POST','/api/tables/delete',{'table':T},td)
s2,l = req('GET','/api/collections/foe_fights/records'+q('table="'+T+'"'),tok=td)
check('the DM deletes the table: the stored fight is gone with it', s==200 and s2==200 and l['items']==[], [s,l])
s,r = req('GET','/api/foes/fight?table='+T,tok=td); check('…and asking for it is a 404', s==404, r)
s,r = req('GET','/api/foes/types',tok=td); check('…their bestiary stays with them', s==200 and len(r['types'])==58, len(r.get('types',[])))

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
