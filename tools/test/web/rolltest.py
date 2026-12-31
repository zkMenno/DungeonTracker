# End-to-end test of shared rolling on the server (phase 1a: server/pb_hooks/table.pb.js, table_utils.js,
# pb_migrations/1762100000_shared_rolls.js). Talks to the API directly, with its own accounts (dave, erin, frank, gus),
# so it runs after apitest.py on the same fresh database (a second run needs a fresh one too). Uses the saved D&D Beyond answers: Pip (900000002) and
# Corwin (900000001) share the invented campaign Saltreach Crossing, Kestra (900000003) is in none. A superuser stands
# in for "the D&D Beyond code was found" (verify).
# Run: python3 tools/test/web/rolltest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import os, urllib.request, urllib.error, urllib.parse, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, req, user, check, all_ok   # the shared test helpers (#534)
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
verify = lambda rid, v=True: req('PATCH','/api/collections/characters/records/'+rid,{'verified':v},SU)
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'private'},tok)[1]
roll = lambda tok, body: req('POST','/api/roll',body,tok)
feed = lambda fid, tok: req('GET','/api/collections/roll_feeds/records/'+fid,tok=tok)
tables = lambda tok, cid='': req('GET','/api/tables'+('?character='+cid if cid else ''),tok=tok)

(td,idd),(te,ie),(tf,iff),(tg,ig) = user('dave'), user('erin'), user('frank'), user('gus')
pip, corwin = mk(td,idd,900000002), mk(te,ie,900000001)
kestra, fpip = mk(tf,iff,900000003), mk(tf,iff,900000002)
# ── Joining by verifying ────────────────────────────────────────────────────────────────────────────────────
s,t = tables(td, pip['id']); check('before verifying: Pip is at no table', s==200 and t['tables']==[], t)
verify(pip['id']); verify(corwin['id'])
s,t = tables(td, pip['id']); s2,t2 = tables(te, corwin['id'])
T = t['tables'][0] if t.get('tables') else {}
# its own start (#229): the campaign table is the invented D&D Beyond campaign every test's Pip and Corwin join, and an
# earlier test on the same server may have left someone in its DM seat (portraittest did: then a roll "to the DM"
# came back shared). Nobody holds the seat here until this test claims it below (what the nightly re-check writes).
if T.get('id'): req('PATCH','/api/collections/tables/records/'+T['id'],{'dm':'','dm_how':'','dm_ddb_user':0},SU)
check('verified: Pip and Corwin are at the same campaign table, with both names', s==200 and len(t['tables'])==1 and t2['tables'] and t2['tables'][0]['id']==T.get('id')
    and {pip['id'],corwin['id']} <= {m['character'] for m in T['members']} and T['kind']=='campaign', t)   # (apitest's verified characters in the campaign are there too)
# A campaign table's name comes from the server's D&D Beyond fetch, never from a player's stored sheet (audit 11 Nov, #46)
check('the campaign table is named from D&D Beyond', T.get('name')=='Saltreach Crossing', T.get('name'))
req('PATCH','/api/collections/tables/records/'+T.get('id',''),{'name':''},SU)
s,_ = req('PATCH','/api/collections/characters/records/'+pip['id'],{'data':{'id':900000002,'campaign':'Forged Hall'}},td)
s2,t = tables(td, pip['id']); nm = (t.get('tables') or [{}])[0].get('name')
check('a nameless campaign table ignores a sheet\'s forged campaign name and takes D&D Beyond\'s', s==200 and nm=='Saltreach Crossing', nm)
check('a player gets the table feed, not the DM feed (nobody is DM yet)', T.get('feed') and not T.get('dm_feed') and T.get('dm') is False, T)
s,t = tables(td); check('without ?character: every table of yours', s==200 and [x['id'] for x in t['tables']]==[T.get('id')], t)
s,_ = tables(tf, pip['id']); check('someone else\'s character: refused', s==404)
s,_ = req('GET','/api/tables'); check('signed out: refused', s==401)

# ── Rolling ─────────────────────────────────────────────────────────────────────────────────────────────────
body = {'table':T['id'],'character':pip['id'],'dice':[{'n':1,'s':20}],'mode':'adv','mod':3,'label':'Shortsword attack','kind':'attack','to':'table','by':'Someone else','look':'pirate'}
s,r = roll(td, body)
check('an advantage roll: two d20s, the higher kept, total = pick + 3, shared', s==200 and len(r['d20']['dice'])==2 and r['d20']['pick']==max(r['d20']['dice'])
    and r['total']==r['d20']['pick']+3 and r['shared'] is True and all(1<=v<=20 for v in r['d20']['dice']), r)
s,f = feed(T['feed'], te); e = (f.get('rolls') or [{}])[-1]
check('Corwin\'s player sees it in the table feed: same id and total, name from the server, label, look', s==200 and e.get('id')==r['id'] and e.get('t')==r['total']
    and e.get('by')==pip['name'] and e.get('l')=='Shortsword attack' and e.get('look')=='pirate' and e.get('d20')==r['d20'], e)
s,r2 = roll(te, {'table':T['id'],'character':corwin['id'],'dice':[{'n':8,'s':6},{'n':2,'s':4,'min':2}],'mod':-1,'kind':'damage'})
check('a damage roll: faces in range, total = counted faces − 1', s==200 and all(1<=v<=6 for v in r2['vals'][0]) and r2['total']==sum(r2['vals'][0])+sum(max(v,2) for v in r2['vals'][1])-1, r2)
s,r3 = roll(td, {'dice':[{'n':1,'s':20}],'kind':'check'}); check('a roll without a table: fair, for yourself, not shared', s==200 and r3['shared'] is False and 1<=r3['total']<=20, r3)
s,f = feed(T['feed'], te); check('…and it stays out of the feed', s==200 and all(x['id']!=r3['id'] for x in f['rolls']))
# bad input, refused with 400
bad = [{'dice':[{'n':1,'s':6}],'label':'<img/src=x onerror=alert(1)>'}, {'dice':[{'n':1,'s':7}]}, {'dice':[{'n':0,'s':6}]}, {'dice':[{'n':20,'s':6},{'n':20,'s':6},{'n':1,'s':6}]}, {'dice':[{'n':1,'s':20}],'mod':51},
       {'dice':[{'n':2,'s':6}],'mode':'adv'}, {'dice':[{'n':1,'s':6}],'label':'<img src=x onerror=alert(1)>'}, {'dice':[{'n':1,'s':6}],'kind':'evil'}, {'dice':[{'n':1,'s':6}],'look':'NOT OK'}]
check('bad rolls are refused (odd sides, 0 dice, 41 dice, mod 51, adv on 2d6, a tag in the label, an unknown kind, a bad key)', all(roll(td, dict(b, table=T['id'], character=pip['id']))[0]==400 for b in bad))

# ── Outsiders ───────────────────────────────────────────────────────────────────────────────────────────────
s,_ = roll(None, dict(body)); check('signed out: no rolls', s==401)
s,_ = roll(tf, dict(body, character=fpip['id'])); check('frank\'s unverified Pip can\'t roll to the campaign table', s==404)
s,_ = roll(tf, dict(body)); check('…nor with dave\'s Pip', s==404)
s,_ = roll(tf, dict(body, character=kestra['id'])); check('…nor with a character from no campaign (even verified)', verify(kestra['id']) and s==404)
s,_ = roll(tf, {'table':T['id'],'dice':[{'n':1,'s':20}]}); check('…nor without a character (only a DM could)', s==404)
s,_ = feed(T['feed'], tf); check('an outsider can\'t read the feed', s==404)
s,_ = req('GET','/api/collections/tables/records/'+T['id'],tok=tf); check('…nor the table', s==404)
for coll, flt in [('tables','id!=""'),('memberships','id!=""'),('roll_feeds','id!=""'),('roll_feeds','table="'+T['id']+'"')]:
    s,l = req('GET','/api/collections/'+coll+'/records?filter='+urllib.parse.quote(flt),tok=tf)
    check('an outsider lists no '+coll+' (filter '+flt+')', s==200 and l['items']==[], l)
s,l = req('GET','/api/collections/memberships/records',tok=td); check('a member lists the memberships at their table (names for the feed)', s==200 and {pip['id'],corwin['id']} <= {i['character'] for i in l['items']} and all(i['table']==T['id'] for i in l['items']))
for coll in ['tables','memberships','roll_feeds']:
    s,_ = req('POST','/api/collections/'+coll+'/records',{'kind':'campaign','campaign':'X','table':T['id'],'audience':'table','character':pip['id'],'user':idd},td)
    check('nobody writes '+coll+' directly', s>=400)
s,_ = req('PATCH','/api/collections/roll_feeds/records/'+T['feed'],{'rolls':[]},td); check('nobody empties a feed directly', s>=400)
# frank at his own campaign-less table? Kestra has no campaign: no table at all
s,t = tables(tf, kestra['id']); check('a verified character in no campaign is at no table', s==200 and t['tables']==[], t)

# ── Withdrawing a roll that came too late ───────────────────────────────────────────────────────────────────
s,rw = roll(td, body)
s,x = req('POST','/api/roll/'+rw['id']+'/withdraw',{'table':T['id'],'character':corwin['id']},te); s2,f = feed(T['feed'], te)
check('nobody withdraws someone else\'s roll (nothing removed, still in the feed)', s==200 and x['removed'] is False and any(e['id']==rw['id'] for e in f['rolls']), x)
s,_ = req('POST','/api/roll/'+rw['id']+'/withdraw',{'table':T['id'],'character':pip['id']},te); check('…nor through someone else\'s character', s==404)
s,x = req('POST','/api/roll/'+rw['id']+'/withdraw',{'table':T['id'],'character':pip['id']},td)
s2,f = feed(T['feed'], te); check('the roller can withdraw it: gone from the feed', s==200 and x['removed'] is True and all(e['id']!=rw['id'] for e in f['rolls']), x)
s,x = req('POST','/api/roll/'+rw['id']+'/withdraw',{'table':T['id'],'character':pip['id']},td); check('…once (then nothing to remove)', s==200 and x['removed'] is False)

# ── To the DM only, and the Share switch ────────────────────────────────────────────────────────────────────
s,r4 = roll(td, dict(body, mode='', to='dm', label='Insight on the duke', kind='skill'))
s,f = feed(T['feed'], te); st = [x for x in f['rolls'] if x['id']==r4['id']]
check('a roll to the DM while the table has none: rolled, not shared, nothing in the table feed (stubs: the DM part below)', s==200 and r4['shared'] is False and not st, {'r': r4, 'st': st})
s,t = tables(te, corwin['id']); check('players get no DM feed id', not t['tables'][0]['dm_feed'])
s,dmf = req('GET','/api/collections/roll_feeds/records?filter='+urllib.parse.quote('audience="dm"'),tok=te); check('…and can\'t list the DM feed', s==200 and dmf['items']==[])
s,x = req('PATCH','/api/collections/characters/records/'+pip['id'],{'hide_rolls':True},td); check('the owner can switch sharing off (hide_rolls)', s==200 and x['hide_rolls'] is True)
n0 = len(feed(T['feed'], te)[1]['rolls'])
s,r5 = roll(td, body); check('with sharing off: rolled, not shared, the feed unchanged', s==200 and r5['shared'] is False and len(feed(T['feed'], te)[1]['rolls'])==n0, r5)
req('PATCH','/api/collections/characters/records/'+pip['id'],{'hide_rolls':False},td)
# PocketBase drops hidden fields from a player's request (the save goes through, the field doesn't change)
req('PATCH','/api/collections/characters/records/'+pip['id'],{'ddb_user':12345},td)
s,x = req('GET','/api/collections/characters/records/'+pip['id'],tok=SU); check('ddb_user is the server\'s: the owner can\'t set it', s==200 and x.get('ddb_user')!=12345, x.get('ddb_user'))
s,x = req('GET','/api/collections/characters/records/'+pip['id'],tok=td); check('…and it\'s never sent to the browser', s==200 and 'ddb_user' not in x)

# ── Leaving by losing verification ──────────────────────────────────────────────────────────────────────────
verify(pip['id'], False)
s,t = tables(td, pip['id']); check('un-verified: Pip leaves the table', s==200 and t['tables']==[], t)
s,_ = roll(td, body); check('…and can\'t roll to it', s==404)
s,_ = feed(T['feed'], td); check('…nor read its feed (dave has no other character there)', s==404)
s,_ = feed(T['feed'], te); check('Corwin is still there', s==200)
verify(pip['id'])
s,t = tables(td, pip['id']); check('verified again: back at the same table', s==200 and t['tables'] and t['tables'][0]['id']==T['id'], t)
# newest proof wins: gus verifies his own Pip, which un-verifies dave's (the claim flow does this; the superuser
# stands in for both steps here)
gpip = mk(tg,ig,900000002); verify(pip['id'], False); verify(gpip['id'])
s,t = tables(tg, gpip['id']); s2,t2 = tables(td, pip['id']); check('when another account verifies the same character, the table follows the proof', t['tables'] and t['tables'][0]['id']==T['id'] and t2['tables']==[])

# ── The DM (phase 1c) ───────────────────────────────────────────────────────────────────────────────────────
# The fixture campaign Saltreach Crossing (900200001): its DM on D&D Beyond is user 900100003, and its description
# holds the code DM-FIXT01 (tools/test/fixtures/ddb). Both DMs prove it by code: (tw,iw), who steps down, then (tx,ix).
(tw,iw),(tx,ix) = user('wren'), user('xan')
CAMP = 'https://www.dndbeyond.com/campaigns/900200001'
s,_ = req('POST','/api/dm/check',{'campaign':'not a link'},tw); check('DM check: a link that isn\'t one is refused', s==400)
s,_ = req('POST','/api/dm/check',{'campaign':'https://www.dndbeyond.com/campaigns/900209999'},tw); check('…a campaign nobody plays here yet: 404', s==404)
s,r = req('POST','/api/dm/check',{'campaign':CAMP},tw); check('…without proof: not the DM', s==200 and r['dm'] is False, r)
# (a) wren, with a verified character of their own (Kestra, another campaign): the DM check takes the code only
def by_code(tok, uid):   # as if they pasted their code into the description (the fixture's holds DM-FIXT01)
    req('POST','/api/dm/claim',{'campaign':CAMP},tok)
    c = req('GET','/api/collections/dm_claims/records?filter='+urllib.parse.quote("table='%s' && user='%s'" % (T['id'], uid)),tok=SU)[1]['items'][0]
    req('PATCH','/api/collections/dm_claims/records/'+c['id'],{'code':'DM-FIXT01'},SU); return req('POST','/api/dm/check',{'campaign':CAMP},tok)
wk = mk(tw,iw,900000003); verify(wk['id']); req('PATCH','/api/collections/characters/records/'+wk['id'],{'ddb_user':900100003},SU)
s,r = req('POST','/api/dm/check',{'campaign':CAMP},tw); check('(a) no code asked for: not the DM', s==200 and r['dm'] is False, r)
s,r = by_code(tw,iw); check('…the code in the description does, and the server stores how', s==200 and r['dm'] is True and r['how']=='code' and req('GET','/api/collections/tables/records/'+T['id'],tok=SU)[1].get('dm_how')=='code', r)
s,t = tables(tw); D1 = [x for x in t['tables'] if x['id']==T['id']]
check('the DM gets the table, with its DM feed, without a character there', D1 and D1[0]['dm'] is True and D1[0]['dm_feed'] and D1[0]['feed'], t)
s,r = roll(tw, {'table':T['id'],'dice':[{'n':1,'s':20}],'mod':2,'label':'Goblin stealth','kind':'check','to':'dm'})
s2,f = feed(T['feed'], te); st = [x for x in f['rolls'] if x['id']==r['id']]
s3,df = feed(D1[0]['dm_feed'], tw); full = [x for x in df['rolls'] if x['id']==r['id']]
check('a hidden DM roll: the players see only "the DM rolled", the DM feed has it in full', s==200 and r['shared'] and st and st[0].get('h') is True and st[0]['by']=='DM' and 'l' not in st[0]
    and full and full[0]['l']=='Goblin stealth' and full[0]['t']==r['total'], {'stub': st, 'full': full})
s,r = roll(tw, {'table':T['id'],'dice':[{'n':2,'s':6}],'label':'Falling rocks','kind':'damage','to':'table'})
s2,f = feed(T['feed'], te); check('a DM roll to the table: everyone sees it, signed DM', s==200 and any(x['id']==r['id'] and x['by']=='DM' and x['l']=='Falling rocks' for x in f['rolls']))
# a player's roll to the DM: in full in the DM feed
s,r = roll(te, {'table':T['id'],'character':corwin['id'],'dice':[{'n':1,'s':20}],'mod':3,'to':'dm','label':'Sleight of Hand','kind':'skill'})   # (dave's Pip lost its proof to gus above)
s2,df = feed(D1[0]['dm_feed'], tw); check('a player\'s roll to the DM reaches the DM in full', any(x['id']==r['id'] and x['l']=='Sleight of Hand' for x in df['rolls']))
s2,f = feed(T['feed'], te); st = [x for x in f['rolls'] if x['id']==r['id']]
check('…and the table feed has only a stub (who, kind), no label and no numbers', st and st[0].get('h') is True and st[0]['by']==corwin['name'] and not any(k in st[0] for k in ('l','g','t','mod','d20')), st)
s,_ = req('POST','/api/dm/leave',{'table':T['id']},tx); check('only the DM can step down', s==404)
s,_ = req('POST','/api/dm/leave',{'table':T['id']},tw); s2,t = tables(tw); check('the DM steps down: no longer DM', s==200 and not any(x['id']==T['id'] and x['dm'] for x in t['tables']))
s,_ = roll(tw, {'table':T['id'],'dice':[{'n':1,'s':20}],'to':'dm'}); check('…and can\'t roll there any more', s==404)
s,df = feed(D1[0]['dm_feed'], SU); check('…and the DM feed is emptied (the next DM never sees rolls meant for this one)', s==200 and df['rolls']==[], df)
s,r = roll(te, {'table':T['id'],'character':corwin['id'],'dice':[{'n':1,'s':20}],'to':'dm','kind':'skill'})
s2,df = feed(D1[0]['dm_feed'], SU); check('a roll "to the DM" at a table without one: rolled, not shared, nothing kept', s==200 and r['shared'] is False and df['rolls']==[], r)
# the DM routes allow 10 a minute per address (PocketBase's own rule, server/pb_migrations/1762200000_dm.js; each
# check reads D&D Beyond): a fresh minute for the code steps, unless
# this test server runs with the per-address limits off (X-Test-Limits: off, server/limits_switch.go, #365)
if urllib.request.urlopen(B + '/api/health').headers.get('X-Test-Limits') != 'off': time.sleep(61)
# (b) by code: xan asks for a code; the code in the description (the superuser sets xan's to the fixture's DM-FIXT01)
s,r = req('POST','/api/dm/claim',{'campaign':CAMP},tx); check('(b) a code to put in the campaign description', s==200 and r['code'].startswith('DM-'), r)
s,r2 = req('POST','/api/dm/claim',{'campaign':CAMP},tx); check('…the same code when asked again', r2['code']==r['code'])
s,r3 = req('POST','/api/dm/claim',{'campaign':CAMP},te); check('…another account gets its own code, and xan\'s stays (nobody can block the real DM)', s==200 and r3['code']!=r['code'] and req('POST','/api/dm/claim',{'campaign':CAMP},tx)[1]['code']==r['code'], r3)
# at most 5 waiting codes per account, across campaigns, not per table (security audit 1 Nov: 20 throwaway accounts
# could fill a table's slots and keep the real DM from getting a code). gus gets 5 codes on other tables first.
for k in range(5):
    s,ot = req('POST','/api/collections/tables/records',{'kind':'code','name':'Other %d' % k,'code':'OTHR%d%d' % (k, int(time.time()) % 1000)},SU)
    req('POST','/api/collections/dm_claims/records',{'table':ot['id'],'user':ig,'code':'DM-OTH%02d' % k},SU)
s,r = req('POST','/api/dm/claim',{'campaign':CAMP},tg); check('a 6th waiting DM code for one account is refused, saying why', s==429 and '5 campaigns' in r.get('message',''), [s, r])
s,r = req('POST','/api/dm/check',{'campaign':CAMP},tx); check('…not the DM while the description doesn\'t hold it (the code is still theirs)', r['dm'] is False and r['claim']=='yours', r)
xc = req('GET','/api/collections/dm_claims/records?filter='+urllib.parse.quote("table='%s' && user='%s'" % (T['id'], ix)),tok=SU)[1]['items'][0]
req('PATCH','/api/collections/dm_claims/records/'+xc['id'],{'code':'DM-FIXT01'},SU)   # as if xan pasted their code into the description
s,r = req('POST','/api/dm/check',{'campaign':CAMP},te); check('a player who reads the code in the description can\'t use it (their own code is another one)', r['dm'] is False, r)
s,r = req('POST','/api/dm/check',{'campaign':CAMP},tx); check('…the one who asked for it becomes the DM, and every code for the table is used up', r['dm'] is True and r['how']=='code' and req('GET','/api/collections/dm_claims/records?filter='+urllib.parse.quote("table='%s'" % T['id']),tok=SU)[1]['totalItems']==0, r)
s,x = req('GET','/api/collections/tables/records/'+T['id'],tok=tx); check('the code is never sent to anyone', s==200 and 'dm_code' not in x and 'dm_claim' not in x and req('GET','/api/collections/dm_claims/records',tok=tx)[0]==403)
s,x = req('GET','/api/collections/tables/records/'+T['id'],tok=te); check('players can see the table, not its codes', s==200 and 'dm_code' not in x)

# ── A Hidden character's rolls and turn (#806 D7 A) ─────────────────────────────────────────────────────────────
# gus hides his Pip (Hidden: only he and the DM read it). Its rolls to the table go to the DM only, with no stub in the
# table feed (a stub carries its name); its row in the turn order the players read goes too.
s,_ = req('PATCH','/api/collections/characters/records/'+gpip['id'],{'visibility':'hidden'},tg); check('(set-up) gus hides his Pip', s==200)
for to in ('table','dm'):
    s,r = roll(tg, {'table':T['id'],'character':gpip['id'],'dice':[{'n':1,'s':20}],'label':'Hide in the reeds','kind':'skill','to':to})
    s2,f = feed(T['feed'], te); s3,df = feed(D1[0]['dm_feed'], tx)
    check('a Hidden character\'s roll to the %s: shared with the DM only, in full' % to, s==200 and r['shared'] is True and r['to']=='dm' and any(x['id']==r['id'] and x['l']=='Hide in the reeds' for x in df['rolls']), r)
    check('…and nothing in the table feed, not even a stub', s2==200 and all(x['id']!=r['id'] for x in f['rolls']), f['rolls'][-3:])
now = int(time.time()*1000)
order = {'since':now,'at':now,'round':1,'cur':0,'list':[{'n':gpip['name'],'t':18,'c':gpip['id']},{'n':corwin['name'],'t':12,'c':corwin['id']}]}
s,a = req('POST','/api/tables/turns',{'table':T['id'],'turns':order},tx)
s2,x = req('GET','/api/collections/tables/records/'+T['id'],tok=te); L = ((x.get('turns') or {}).get('list') or [])
check('the turn order the players read leaves the Hidden character\'s row out (its turn shows as a hidden row)', s==200 and s2==200 and corwin['id'] in [y.get('c') for y in L]
    and gpip['id'] not in [y.get('c') for y in L] and all(y.get('n')!=gpip['name'] for y in L) and len(L)==2 and L[x['turns']['cur']].get('t') is None, [a, L])
req('POST','/api/tables/turns',{'table':T['id'],'turns':None},tx); req('PATCH','/api/collections/characters/records/'+gpip['id'],{'visibility':'private'},tg)

# ── Code tables (phase 2b) ──────────────────────────────────────────────────────────────────────────────────
# yara makes a table with her character; zed joins with the code (no verification needed); quinn is an outsider.
(ty,iy),(tz,iz),(tq,iq) = user('yara'), user('zed'), user('quinn')
cy, cz, cq = mk(ty,iy,900000003), mk(tz,iz,900000001), mk(tq,iq,900000002)
s,_ = req('POST','/api/tables',{'name':'','character':cy['id']},ty); check('code table: a name is needed', s==400)
s,_ = req('POST','/api/tables',{'name':'<b>x</b>','character':cy['id']},ty); check('…without tags', s==400)
s,_ = req('POST','/api/tables',{'name':'Tuesday group'},ty); check('…and a character or "I\'m running it"', s==400)
s,_ = req('POST','/api/tables',{'name':'Tuesday group','character':cz['id']},ty); check('…with your own character only', s==404)
s,mt = req('POST','/api/tables',{'name':'Tuesday group','character':cy['id']},ty)
check('made: a TBL- code, the maker\'s character seated', s==200 and mt['code'].startswith('TBL-') and len(mt['code'])==12, mt)
CT, CODE = mt['table']['id'], mt['code']
s,t = tables(ty, cy['id']); Y = [x for x in t['tables'] if x['id']==CT]
check('the maker sees it with its code, and may manage it', Y and Y[0]['kind']=='code' and Y[0]['code']==CODE and Y[0]['manage'] is True, t)
s,_ = req('GET','/api/collections/tables/records/'+CT,tok=tq); check('an outsider can\'t see the table', s==404)
s,_ = req('POST','/api/tables/join',{'code':'TBL-AAAAAAAA','character':cz['id']},tz); check('a wrong code: refused', s==400)
s,_ = req('POST','/api/tables/join',{'code':CODE,'character':cy['id']},tz); check('joining with someone else\'s character: refused', s==404)
s,j = req('POST','/api/tables/join',{'code':CODE.replace('TBL-','').lower(),'character':cz['id']},tz)
check('joining with the code (any case, without TBL-): seated, no verification needed', s==200 and j['table']['id']==CT, j)
s,t = tables(tz, cz['id']); Z = [x for x in t['tables'] if x['id']==CT]
check('the joiner sees the table, its code and both names, but can\'t manage it', Z and Z[0]['code']==CODE and Z[0]['manage'] is False and {m['character'] for m in Z[0]['members']}=={cy['id'],cz['id']}, t)
s,r = roll(tz, {'table':CT,'character':cz['id'],'dice':[{'n':1,'s':20}],'mod':1,'label':'Perception','kind':'skill'})
s2,f = feed(Z[0]['feed'], ty); check('a roll at a code table: shared, the maker sees it', s==200 and r['shared'] and any(x['id']==r['id'] for x in f['rolls']), r)
s,f = feed(Z[0]['feed'], tq); check('an outsider can\'t read its feed', s==404)
s,r = roll(tq, {'table':CT,'character':cq['id'],'dice':[{'n':1,'s':20}]}); check('…or roll to it', s==404)
s,_ = req('POST','/api/tables/kick',{'table':CT,'character':cy['id']},tz); check('a player can\'t remove anyone', s==404)
s,_ = req('POST','/api/tables/code',{'table':CT},tz); check('…or change the code', s==404)
s,k = req('POST','/api/tables/kick',{'table':CT,'character':cz['id']},ty)
check('the maker removes zed: the table gets a new code', s==200 and k['code']!=CODE and k['code'].startswith('TBL-'), k)
s,_ = roll(tz, {'table':CT,'character':cz['id'],'dice':[{'n':1,'s':20}]}); check('…zed can\'t roll there any more', s==404)
s,_ = req('POST','/api/tables/join',{'code':CODE,'character':cz['id']},tz); check('…and the old code doesn\'t let him back', s==400)
s,_ = req('POST','/api/tables/join',{'code':k['code'],'character':cq['id']},tq); s2,_ = req('POST','/api/tables/leave',{'table':CT,'character':cq['id']},tq)
s3,t = tables(tq, cq['id']); check('leaving: your character gets up', s==200 and s2==200 and not any(x['id']==CT for x in t['tables']))
# one character at two tables, and a DM-run code table without a character
s,m2 = req('POST','/api/tables',{'name':'One-shot','dm':True},tz); T2 = m2['table']['id']
s2,_ = req('POST','/api/tables/join',{'code':m2['code'],'character':cy['id']},ty)
s3,t = tables(ty, cy['id']); check('one character at two tables', s==200 and s2==200 and {CT,T2} <= {x['id'] for x in t['tables']}, t)
s,t = tables(tz); D2 = [x for x in t['tables'] if x['id']==T2]
check('"I\'m running it": the maker is the DM, sees the DM feed, without a character there', D2 and D2[0]['dm'] is True and D2[0]['dm_feed'] and D2[0]['manage'], t)
s,r = roll(ty, {'table':T2,'character':cy['id'],'dice':[{'n':1,'s':20}],'to':'dm','label':'Secret check','kind':'check'})
s2,df = feed(D2[0]['dm_feed'], tz); check('…a roll to its DM reaches them', r['shared'] and any(x['id']==r['id'] and x['l']=='Secret check' for x in df['rolls']), r)
s,_ = req('POST','/api/dm/leave',{'table':T2},tz); check('the maker can\'t just step down from their code table (delete it instead)', s==400)
s,m3 = req('POST','/api/tables',{'name':'Solo','character':cq['id']},tq); s2,_ = req('POST','/api/tables/leave',{'table':m3['table']['id'],'character':cq['id']},tq)
s3,_ = req('GET','/api/collections/tables/records/'+m3['table']['id'],tok=SU); check('the last one out of a code table without a DM: the table goes', s==200 and s2==200 and s3==404)
s,_ = req('POST','/api/tables/delete',{'table':T2},ty); check('only the maker deletes a table', s==404)
s,_ = req('POST','/api/tables/delete',{'table':T2},tz); s2,_ = req('GET','/api/collections/tables/records/'+T2,tok=tz)
s3,t = tables(ty, cy['id']); check('deleted: gone, with its seats', s==200 and s2==404 and not any(x['id']==T2 for x in t['tables']))
s,_ = req('POST','/api/tables/join',{'code':'TBL-BBBBBBBB','character':cq['id']},tq)
codes = [req('POST','/api/tables/join',{'code':'TBL-CCCCCCC'+str(i),'character':cq['id']},tq)[0] for i in range(10)]
check('at most 10 code tries in 10 minutes per account', codes.count(429) >= 1, codes)

# ── Limits and the clean-up ─────────────────────────────────────────────────────────────────────────────────
time.sleep(10)   # a fresh 10 s for erin
rs = [roll(te, {'table':T['id'],'character':corwin['id'],'dice':[{'n':1,'s':6}],'kind':'other'}) for _ in range(24)]
codes = [s for s,_ in rs]
check('at most 20 rolls in 10 s per account (then 429)', codes.count(429) >= 3 and codes[:15].count(200) == 15, codes)
sh = [r['shared'] for s,r in rs if s==200]
check('one player shares at most 15 a minute at a table (the rest still roll, unshared)', sh[:15].count(True) <= 15 and False in sh, sh)
s,f = feed(T['feed'], te); check('the feed keeps the last 30', s==200 and len(f['rolls'])<=30 and f['oldest']==f['rolls'][0]['at'])
s,_ = req('POST','/api/crons/roll-cleanup',{},SU); check('the clean-up runs', s==204); time.sleep(1.5)   # it runs in the background
s,f = feed(T['feed'], te); check('…and leaves today\'s rolls alone', s==200 and len(f['rolls'])>=10)
# #1234: while a fight runs, both feeds keep each creature's newest initiative roll beside the 30 others, the clean-up job too
# (it looks only at a feed with a roll over 24 hours old); without a fight, 30 as before
def cleaned(fight):
    now = int(time.time()*1000); at = lambda i: now - 3600000 + i*1000
    req('PATCH','/api/collections/tables/records/'+T['id'],{'turns':{'since':at(-10),'round':1,'cur':0,'at':now,'list':[]} if fight else None},SU); out = []
    for aud in ('table','dm'):
        F = req('GET','/api/collections/roll_feeds/records?filter='+urllib.parse.quote('table="%s" && audience="%s"' % (T['id'], aud)),tok=SU)[1]['items'][0]['id']
        rolls = [{'id':'dayold','at':now-25*3600000,'k':'check'},{'id':'last','at':at(-20),'k':'init','c':corwin['id']},{'id':'mine','at':at(1),'k':'init','c':corwin['id']},{'id':'foe','at':at(2),'k':'init','c':'','l':'Initiative Ogre'},
                 {'id':'left','at':at(3),'k':'init','c':'nobodyhere12345'}] + [{'id':'r%d' % i,'at':at(10+i),'k':'attack','c':corwin['id'],'l':'Bow'} for i in range(32)]
        req('PATCH','/api/collections/roll_feeds/records/'+F,{'rolls':rolls,'oldest':rolls[0]['at']},SU); out.append(F)
    req('POST','/api/crons/roll-cleanup',{},SU); end = time.time()+15; ids = lambda F: [x['id'] for x in req('GET','/api/collections/roll_feeds/records/'+F,tok=SU)[1]['rolls']]
    while time.time() < end and any('dayold' in ids(F) for F in out): time.sleep(0.3)
    return [ids(F) for F in out]
got = cleaned(True); check('#1234 a fight runs: the clean-up keeps its initiative rolls in both feeds, with 30 others; not the last fight\'s, nor of someone who left', all(g[:3]==['mine','foe','r2'] and len(g)==32 for g in got), [g[:5] for g in got])
got = cleaned(False); check('…no fight: the newest 30, as before', all(g[0]=='r2' and len(g)==30 for g in got), [g[:5] for g in got])
print('ALL PASS' if all_ok() else 'SOME FAILED')
sys.exit(0 if all_ok() else 1)
