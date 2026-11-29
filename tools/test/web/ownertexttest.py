# Server test of #32 (server/rules_text.go, from enrichCharacter in server/record_hooks.go): a shared sheet's rules
# text from paid books reaches its owner only. Anyone else (another player opening a public sheet, a link's list of
# one, a signed-out visitor) gets "Rules text shows only to the sheet's owner." in its place, while SRD
# text and the player's own texts stay. Checked in the API's answers, not on screen. (A live update of a sheet
# can't be subscribed to at all, #216: checked below.) Also: the owner and the
# superuser get the sheet as stored, the stored copy never changes, and a list of several sheets still carries no
# one else's data (unchanged, pb_hooks/ddb.pb.js).
# Players in the sheet's own D&D Beyond campaign (a verified character in it, or its proven DM) get the full text
# (Menno, 27 Nov). Own accounts (otp1, otq1, otr1, otd1), invented D&D Beyond ids 900000001 and 900000003 (saved answers, tools/test/fixtures/ddb).
# Run: python3 tools/test/web/ownertexttest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, urllib.request, urllib.error, urllib.parse, sys, threading, queue
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
NOTE = 'Rules text shows only to the sheet’s owner.'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
# Accounts are made by the superuser (sign-up requests are refused since #45): (token, user id).
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# Prints PASS/FAIL for one check (with what came back when it fails) and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:400]))

# An invented stored sheet (the shape of src/engine/01-model.js compact): one SRD and one paid text of each kind,
# and the player's own item.
def sheet(ddb, mark):
    return {'id':ddb, 'name':'Testa', 'mark':mark,
        'classes':[{'name':'Fighter','ed':2024,'level':3,'sub':'Battle Master','features':[{'name':'Second Wind','text':'SRD-WIND'},{'name':'Combat Superiority','text':'PAID-SUPERIORITY'}],'next':[]}],
        'spells':[{'name':'Fireball','text':'SRD-FIREBALL'},{'name':'Booming Blade','text':'PAID-BOOMING'}],
        'inventory':[{'name':'Potion of Healing','desc':'SRD-POTION','text':''},{'name':"Harkon's Bite",'desc':'PAID-HARKON','text':''},{'name':'My pipe','custom':True,'desc':'OWN-PIPE'}],
        'race':{'name':'Dwarf','traits':[{'name':'Darkvision','text':'SRD-DARK'},{'name':'Gift of the Svirfneblin','text':'PAID-TRAIT'}]},
        'feats':[{'name':'Sharpshooter','text':'PAID-FEAT'}]}
paid = lambda d: 'PAID-' in json.dumps(d)
stripped = lambda d: isinstance(d, dict) and not paid(d) and NOTE in json.dumps(d, ensure_ascii=False) and all(w in json.dumps(d) for w in ['SRD-WIND','SRD-FIREBALL','SRD-POTION','SRD-DARK','OWN-PIPE']) and d.get('rulesHidden') is True

(tp,ip),(tq,iq) = user('otp1'), user('otq1')
s,cp = req('POST','/api/collections/characters/records',{'ddb_id':900000001,'owner':ip,'data':sheet(900000001,'P'),'visibility':'public'},tp)
check('setup: P adds a public sheet with paid rules text', s==200 and cp.get('id'), cp)
s,cq = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':iq,'data':sheet(900000003,'Q'),'visibility':'public'},tq)
check('setup: Q adds a public sheet too', s==200 and cq.get('id'), cq)
C = '/api/collections/characters/records/'

s,v = req('GET',C+cp['id'],tok=tp); check('the owner opens their own sheet: every text as stored', s==200 and paid(v.get('data')) and NOTE not in json.dumps(v.get('data'), ensure_ascii=False), v)
s,v = req('GET',C+cp['id'],tok=tq); check('another player opens the public sheet: paid text replaced by the note, SRD and own text kept', s==200 and stripped(v.get('data')), v)
check('…the names and numbers stay', s==200 and [x['name'] for x in v['data']['spells']]==['Fireball','Booming Blade'] and v['data']['classes'][0]['level']==3, v)
# (a public sheet is listed only with its link's two parts in the query, h and d, as web/sheet-boot.js findSheet asks)
HD = 'h='+urllib.parse.quote(cp.get('handle',''))+'&d=900000001'
link = urllib.parse.quote('handle = "'+cp.get('handle','')+'" && ddb_id = 900000001')
s,l = req('GET','/api/collections/characters/records?'+HD+'&filter='+link,tok=tq)
check('…and by its link (a list of one, how the sheet page finds it): the same', s==200 and len(l.get('items',[]))==1 and stripped(l['items'][0].get('data')), l)
s,l = req('GET','/api/collections/characters/records?'+HD+'&filter='+urllib.parse.quote('id = "'+cp['id']+'" || id = "'+cq['id']+'"')+'&sort=created',tok=tq)
its = {i['id']: i for i in l.get('items',[])} if s==200 else {}
check('a list of several: someone else\'s sheet still has no data at all, my own keeps all of it', len(its)==2 and 'data' not in its[cp['id']] and paid(its[cq['id']].get('data')), l)
s,v = req('GET',C+cp['id'])
check('signed out: no paid text either way', not paid(v), [s, v])
s,v = req('GET',C+cp['id'],tok=SU); check('the superuser gets the sheet as stored', s==200 and paid(v.get('data')), v)
s,v = req('GET',C+cp['id'],tok=tp); check('the stored sheet didn\'t change from being viewed', s==200 and v['data'] == sheet(900000001,'P'), v)

# ── The sheet's own D&D Beyond campaign (Menno, 27 Nov: option 2) ─────────────────────
# P's character 900000001 is in campaign 900200001 (Saltreach Crossing, the saved answer); so is 900000002. A player
# whose own VERIFIED character is in it, and the campaign table's DM, get the full text; an unverified one doesn't.
req('PATCH',C+cp['id'],{'verified':True},SU)
(tr,ir) = user('otr1')
s,cr = req('POST','/api/collections/characters/records',{'ddb_id':900000002,'owner':ir,'data':{'id':900000002},'visibility':'private'},tr)
check('setup: R adds 900000002, in the same campaign', s==200 and cr.get('campaign')=='900200001', cr)
s,v = req('GET',C+cp['id'],tok=tr); check('R, not verified yet: still the note (anyone can add a public D&D Beyond sheet)', s==200 and stripped(v.get('data')), v)
req('PATCH',C+cr['id'],{'verified':True},SU)
s,v = req('GET',C+cp['id'],tok=tr); check('R verified in the same campaign: the full text, as D&D Beyond\'s content sharing shows it', s==200 and paid(v.get('data')) and NOTE not in json.dumps(v.get('data'), ensure_ascii=False), v)
req('PATCH',C+cq['id'],{'verified':True},SU)
s,v = req('GET',C+cp['id'],tok=tq); check('Q, verified but not in this campaign, still gets the note', s==200 and stripped(v.get('data')), v)
(td,idm) = user('otd1')
# D first sits as DM of another campaign's table: that gives nothing here
s,o = req('POST','/api/collections/tables/records',{'kind':'campaign','campaign':'900200777','name':'Elsewhere','dm':idm},SU)
s,v = req('GET',C+cp['id'],tok=td); check('the DM of another campaign: still the note', s==200 and stripped(v.get('data')), v)
if o.get('id'): req('DELETE','/api/collections/tables/records/'+o['id'],tok=SU)
# then takes the DM seat of the sheet's campaign table (verifying P made it, syncMembership); handed back after,
# whatever happens in between
s,l = req('GET','/api/collections/tables/records?filter='+urllib.parse.quote('kind = "campaign" && campaign = "900200001"'),tok=SU)
had = l['items'][0] if s==200 and l.get('items') else None
check('setup: the campaign\'s table exists', had, l)
if had:
    m = ce = None
    try:
        s,t = req('PATCH','/api/collections/tables/records/'+had['id'],{'dm':idm},SU); check('setup: D is the campaign table\'s DM', s==200, t)
        s,v = req('GET',C+cp['id'],tok=td); check('the campaign\'s DM: the full text', s==200 and paid(v.get('data')), v)
        # the DM seat changes hands (#501 item 6, review of batch w): the new DM reads the full text, the old one is
        # back to the note at once (nothing about D is kept from when D held the seat)
        (td2,idm2) = user('otd2')
        s,t = req('PATCH','/api/collections/tables/records/'+had['id'],{'dm':idm2},SU); check('setup: the DM seat goes from D to D2', s==200 and t.get('dm')==idm2, t)
        s,v = req('GET',C+cp['id'],tok=td2); check('the new DM: the full text', s==200 and paid(v.get('data')), v)
        s,v = req('GET',C+cp['id'],tok=td); check('the old DM: back to the note, no paid text', s==200 and stripped(v.get('data')) and not paid(v.get('data')), v)
        s,t = req('PATCH','/api/collections/tables/records/'+had['id'],{'dm':idm},SU); check('setup: D takes the seat back', s==200 and t.get('dm')==idm, t)
        # The co-DM (#471, Menno 28 Nov: "like the DM"): E, with a character of their own outside the campaign
        # (900000003, unverified), reads as the DM only while named co-DM and seated at the campaign's table (as
        # dmLike, #292/#410); a plain seated player keeps the note, and losing the role takes the text away again.
        (te,ie) = user('otc1')
        s,ce = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':ie,'data':{'id':900000003},'visibility':'private'},te)
        check('setup: E adds a character outside the campaign', s==200 and ce.get('id') and ce.get('campaign')!='900200001', ce)
        T = '/api/collections/tables/records/'+had['id']
        s,t = req('PATCH',T,{'codm':ie},SU); check('setup: E named co-DM before sitting', s==200 and t.get('codm')==ie, t)
        s,v = req('GET',C+cp['id'],tok=te); check('co-DM named but not seated at the table: still the note', s==200 and stripped(v.get('data')), [t, v])
        s,m = req('POST','/api/collections/memberships/records',{'table':had['id'],'character':ce.get('id'),'user':ie,'name':'Testa E'},SU)
        check('setup: E sits at the campaign\'s table', s==200 and m.get('id'), m)
        s,t = req('PATCH',T,{'codm':''},SU)
        s,v = req('GET',C+cp['id'],tok=te); check('a plain seated player (not co-DM): still the note', s==200 and stripped(v.get('data')), v)
        s,t = req('PATCH',T,{'codm':ie},SU); check('setup: the DM names E co-DM', s==200 and t.get('codm')==ie, t)
        s,v = req('GET',C+cp['id'],tok=te); check('the seated co-DM: the full text, like the DM', s==200 and paid(v.get('data')) and NOTE not in json.dumps(v.get('data'), ensure_ascii=False), v)
        s,t = req('PATCH',T,{'codm':''},SU)
        s,v = req('GET',C+cp['id'],tok=te); check('co-DM role removed: back to the note', s==200 and stripped(v.get('data')), v)
        # (the DM goes first, in its own save: a change of DM clears the co-DM, board.pb.js; then E is named again)
        s,t = req('PATCH',T,{'dm':''},SU)
        s,t = req('PATCH',T,{'codm':ie},SU); check('setup: E co-DM of a table with no DM', s==200 and t.get('codm')==ie and not t.get('dm'), t)
        s,v = req('GET',C+cp['id'],tok=te); check('a co-DM at a table with no DM counts for nothing: the note', s==200 and stripped(v.get('data')), [t, v])
    finally:
        # handed back whatever happened: the DM first (that save clears codm), then the co-DM; E's seat and character go
        req('PATCH','/api/collections/tables/records/'+had['id'],{'dm':had.get('dm','')},SU)
        req('PATCH','/api/collections/tables/records/'+had['id'],{'codm':had.get('codm','')},SU)
        for path,r in (('/api/collections/memberships/records/',m),(C,ce)):
            if isinstance(r, dict) and r.get('id'): req('DELETE',path+r['id'],tok=SU)
req('PATCH',C+cr['id'],{'verified':False},SU)
s,v = req('GET',C+cp['id'],tok=tr); check('R un-verified again: back to the note', s==200 and stripped(v.get('data')), v)
req('DELETE',C+cr['id'],tok=SU)

# ── Live updates ──────────────────────────────────────────────────────────────
# No page may subscribe to a character (server/realtime_guard.go, #216), so no live update of a sheet reaches anyone.
# Pinned here because enrichCharacter would strip a live update too (it runs for every way a record goes out), but
# that path can't be reached from outside today.
def subscribe(tok):
    out = queue.Queue()
    def run():
        try:
            with urllib.request.urlopen(urllib.request.Request(B+'/api/realtime'), timeout=10) as f:
                name = None
                for raw in f:
                    line = raw.decode().rstrip('\n')
                    if line.startswith('event:'): name = line[6:].strip()
                    elif line.startswith('data:') and name == 'PB_CONNECT':
                        out.put(req('POST','/api/realtime',{'clientId':json.loads(line[5:])['clientId'],'subscriptions':[TOPIC]},tok)[0]); return
        except Exception as err: out.put(str(err))
    threading.Thread(target=run, daemon=True).start()
    return out.get(timeout=10)
TOPIC = 'characters/'+cp['id']+'?options='+urllib.parse.quote(json.dumps({'query':{'h':cp.get('handle',''),'d':900000001}}))
sq = subscribe(tq); check('another player can\'t subscribe to the sheet\'s live updates (#216)', sq == 403, sq)

for c in (cp, cq): req('DELETE',C+c['id'],tok=SU)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
