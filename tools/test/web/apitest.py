# End-to-end test of the server rules: per-account trackers, verification, privacy, party log.
# Uses saved D&D Beyond answers (tools/test/fixtures/ddb): the invented characters Corwin (900000001) and Pip
# (900000002) are both in the invented campaign Saltreach Crossing, the invented Kestra Galeborn (900000003) is in none.
# A superuser stands in for "the D&D Beyond code was found".
# Run: python3 tools/test/web/apitest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
# Talks to the API directly (no browser). Needs a fresh database (fixed accounts alice, bob, carol) and the test
# superuser from tools/devserver.sh. Prints PASS/FAIL per check, exits 1 if any failed.
import json, urllib.request, urllib.error, urllib.parse, sys, time, base64 as _b64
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
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name)
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
# Marks a character record verified, as the superuser.
verify = lambda rid: req('PATCH','/api/collections/characters/records/'+rid,{'verified':True},SU)

# ── Characters ──────────────────────────────────────────────────────────────────────────────────────────────
# The D&D Beyond proxy needs a signed-in user. Each account adds its own copy of a character; the server sets the
# campaign and refuses doubles, trackers for someone else and self-verification.
(ta,ia),(tb,ib),(tc,ic) = user('alice'), user('bob'), user('carol')
# #438: only for an account with a character record of that id (the id is in every share link, and the raw answer
# holds the paid rules text a shared sheet hides). Checked before any fetch.
s,_ = req('GET','/api/ddb/900000002',tok=ta); check('proxy refuses a signed-in user who hasn\'t added that character (403)', s==403)
s,_ = req('GET','/api/ddb/900000002'); check('proxy refuses anonymous', s==401)
# A subclass's always-prepared spells (ddb_utils.js alwaysPrepared): the invented Life Domain answer (fixtures/ddb/
# always-prepared/1103-3.json); only digits and a level 1-20, nothing else reaches D&D Beyond; a missing answer fails.
s,d = req('GET','/api/ddb/spells/1103/3',tok=ta); check('always-prepared spells: the saved answer for a signed-in user', s==200 and [x['definition']['name'] for x in d['data']][:2] == ['Aid','Bless'])
s,d2 = req('GET','/api/ddb/spells/1103/3',tok=tb); check('always-prepared spells: the same answer again (kept)', s==200 and d2 == d)
s,_ = req('GET','/api/ddb/spells/1103/3'); check('always-prepared spells: anonymous refused', s==401)
check('always-prepared spells: odd ids and levels refused', all(req('GET','/api/ddb/spells/'+p,tok=ta)[0] == 400 for p in
  ['abc/3', '1103/0', '1103/21', '1103/3a', '01103/3', '12345678901/3', '-1/3', '1103/%2e%2e', '1103%3F/3']))
check('always-prepared spells: other paths are not routes', all(req('GET',p,tok=ta)[0] == 404 for p in
  ['/api/ddb/spells/1103/3/x', '/api/ddb/spells/1103', '/api/ddb/game-data/1103/3']))
s,_ = req('GET','/api/ddb/spells/2190995/6',tok=ta); check('always-prepared spells: a failing D&D Beyond answer is an error (the sheet keeps what it had)', s==400)
s,d = req('GET','/api/ddb/spells/1103/4',tok=ta); check('always-prepared spells: D&D Beyond\'s 404 (no saved answer) is an empty list', s==200 and d['data'] == [])
s,d = req('GET','/api/ddb/spells/1103/4',tok=ta); check('…and asked again, still an empty list', s==200 and d['data'] == [])
# Adds a character record (the browser's "campaign": "FAKE" must be replaced by the server's).
mk = lambda tok, owner, ddb, vis, extra={}: req('POST','/api/collections/characters/records',dict({'ddb_id':ddb,'owner':owner,'pack':'bare','data':{'id':ddb},'visibility':vis,'campaign':'FAKE'},**extra),tok)

s,wa = mk(ta,ia,900000002,'private'); check('alice adds Pip', s==200)
s,d = req('GET','/api/ddb/900000002',tok=ta); check('proxy fetches D&D Beyond for the owner of that character', s==200 and d['data']['name'])
C1 = wa.get('campaign'); check('server sets the campaign from D&D Beyond, not the browser', C1 and C1 != 'FAKE')
s,wb = mk(tb,ib,900000002,'private'); check('bob adds Pip too: his own, separate tracker', s==200 and wb['id'] != wa['id'])
s,_  = mk(ta,ia,900000002,'private'); check('alice can\'t add the same character twice', s>=400)
s,_  = mk(tb,ia,900000001,'private'); check('bob can\'t create a tracker for alice', s>=400)
s,_  = mk(ta,ia,900000001,'party',{'verified':True}); check('nobody can mark themselves verified', s>=400)
s,hb = mk(tb,ib,900000001,'party'); check('bob adds Corwin, shared with the party', s==200 and hb.get('campaign')==C1)
s,_ = req('GET','/api/ddb/900000001',tok=ta); check('alice, in the same party, still can\'t read Corwin\'s D&D Beyond answer (403)', s==403)
s,_ = req('GET','/api/ddb/900000001',tok=tb); check('…bob, who added him, can', s==200)
s,_ = req('GET','/api/ddb/900000001',tok=SU); check('…a superuser can\'t either (no character record of its own)', s==403)
s,tc_ = mk(tc,ic,900000003,'party'); check('carol adds Kestra (not in Saltreach Crossing)', s==200 and tc_.get('campaign')!=C1)
# units (metric / imperial, pb_migrations/1763100000_units.js): the account's default and one character's own choice,
# each set by its owner only, and only to the two known values
s,d = req('PATCH','/api/collections/users/records/'+ia,{'units':'imperial'},ta); check('a player sets imperial for their account', s==200 and d.get('units')=='imperial')
s,_ = req('PATCH','/api/collections/users/records/'+ia,{'units':'furlongs'},ta); check('…only metric or imperial', s==400)
s,d = req('PATCH','/api/collections/users/records/'+ia,{'name':'Typed Name','units':'metric'},ta)
s2,d2 = req('GET','/api/collections/users/records/'+ia,tok=SU)
check('a player can’t keep a name in users.name (Privacy page: no name kept, #230); the rest of the change saves', s==200 and d.get('units')=='metric' and not d.get('name') and not (d2 or {}).get('name'))
s,_ = req('PATCH','/api/collections/users/records/'+ia,{'units':'metric'},tb); check('…and only on their own account', s>=400)
s,d = req('PATCH','/api/collections/characters/records/'+wa['id'],{'units':'imperial'},ta); check('the owner sets units for one character', s==200 and d.get('units')=='imperial')
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'units':'metric'},tb); check('…nobody else can', s>=400)
req('PATCH','/api/collections/characters/records/'+wa['id'],{'units':''},ta); req('PATCH','/api/collections/users/records/'+ia,{'units':''},ta)
s,ch = mk(tc,ic,900000002,'private'); check('carol adds Pip too (unverified)', s==200)

# ── Trackers ────────────────────────────────────────────────────────────────────────────────────────────────
# Trackers are per account: alice's and bob's Pip are separate, and bob can't read alice's private one.
s,pa = req('POST','/api/collections/play/records',{'character':wa['id'],'state':{'hp':20}},ta); check('alice saves her Pip tracker', s==200)
s,pb = req('POST','/api/collections/play/records',{'character':wb['id'],'state':{'hp':5}},tb);  check('bob saves his own Pip tracker', s==200)
s,x  = req('GET','/api/collections/play/records/'+pa['id'],tok=ta); check('alice\'s Pip is untouched by bob', x['state']['hp']==20)
s,_  = req('GET','/api/collections/play/records/'+pa['id'],tok=tb); check('bob can\'t read alice\'s private tracker', s==404)

# ── Verify (claim codes) ────────────────────────────────────────────────────────────────────────────────────
# Claim flow: code issued, not found on D&D Beyond → not verified; the code never reaches the browser.
s,c = req('POST','/api/claim/'+wa['id'],{},ta); check('alice gets a claim code', s==200 and c['code'].startswith('SHEET-'))
s,_ = req('POST','/api/claim/'+wa['id'],{},tb); check('bob can\'t ask a code for alice\'s tracker', s>=400)
s,r = req('POST','/api/claim/'+wa['id']+'/check',{},ta); check('without the code on D&D Beyond it stays unverified', s==200 and r['verified'] is False)
s,x = req('GET','/api/collections/characters/records/'+wa['id'],tok=ta); check('the claim code is never sent to the browser', 'claim_code' not in x)

# ── Party sharing and the party log ─────────────────────────────────────────────────────────────────────────
# Party features need verified characters on both sides, in the same campaign; party notes likewise.
s,ph = req('POST','/api/collections/play/records',{'character':hb['id'],'state':{'hp':30}},tb)
s,_ = req('GET','/api/collections/play/records/'+ph['id'],tok=ta); check('unverified alice can\'t see bob\'s party tracker', s==404)
verify(wa['id']); verify(hb['id'])
s,_ = req('GET','/api/collections/play/records/'+ph['id'],tok=ta); check('verified alice (Saltreach Crossing) sees bob\'s verified party tracker', s==200)
s,_ = req('GET','/api/collections/play/records/'+ph['id'],tok=tc); check('carol (other campaign) can\'t', s==404)
s,_ = req('PATCH','/api/collections/play/records/'+ph['id'],{'state':{'hp':0}},ta); check('alice can\'t change bob\'s tracker', s>=400)
s,n2 = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'party','campaign':C1,'text':'we found a map','at':2},ta); check('verified alice posts to Saltreach Crossing party log', s==200)
s,_ = req('GET','/api/collections/notes/records/'+n2['id'],tok=tb); check('verified bob reads it', s==200)
s,_ = req('GET','/api/collections/notes/records/'+n2['id'],tok=tc); check('carol, with only an unverified Pip, can\'t read it', s==404)
s,_ = req('POST','/api/collections/notes/records',{'character':ch['id'],'author':ic,'scope':'party','campaign':C1,'text':'spam','at':3},tc); check('carol can\'t post into Saltreach Crossing with an unverified copy', s>=400)
s,n1 = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'secret','at':1},ta)
s,_ = req('GET','/api/collections/notes/records/'+n1['id'],tok=tb); check('alice\'s private notes stay private', s==404)
s,_ = req('PATCH','/api/collections/notes/records/'+n2['id'],{'text':'edited'},tb); check('bob can\'t edit alice\'s party note', s>=400)
# ── Hardening ───────────────────────────────────────────────────────────────────────────────────────────────
# Hardening (schema migration, hooks): nothing moves, nothing chosen by the browser, no markup stored.
s,_ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'scope':'party','campaign':C1},ta); check('a private note can\'t be moved into a party log', s>=400)
s,_ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'character':hb['id']},ta); check('a note can\'t be moved to someone else\'s character', s>=400)
s,_ = req('PATCH','/api/collections/play/records/'+pa['id'],{'character':ch['id']},ta); check('a tracker can\'t be moved to another character', s>=400)
s,x = req('GET','/api/collections/notes/records/'+n2['id'],tok=ta); check('party note campaign comes from the character', x['campaign']==C1)
# session title (18 Nov): saved and read back, markup refused like the text, at most 80 characters
s,x = req('PATCH','/api/collections/notes/records/'+n1['id'],{'stitle':'The Sunken Crypt','session':0},ta); check('a note takes a session title and no number', s==200 and x.get('stitle')=='The Sunken Crypt' and not x.get('session'))
s,_ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'stitle':'<script>x</script>'},ta); check('a session title with a tag is refused', s>=400)
s,_ = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'ok','at':4,'stitle':'<img src=x onerror=1>'},ta); check('a new note with a tag in its session title is refused', s>=400)
s,_ = req('PATCH','/api/collections/notes/records/'+n1['id'],{'stitle':'x'*81},ta); check('a session title over 80 characters is refused', s>=400)
s,_ = req('PATCH','/api/collections/notes/records/'+n2['id'],{'stitle':'hijack'},tb); check('bob can\'t set the title on alice\'s party note', s>=400)
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'data':{'id':900000002,'hp':{'override':'<img src=x onerror=alert(1)>'}}},ta); check('character data with HTML is refused', s==400)
s,_ = req('PATCH','/api/collections/play/records/'+pa['id'],{'state':{'hp':'<svg onload=alert(1)>'}},ta); check('a tracker with HTML is refused', s==400)
# Item descriptions (sheet format v5, engine compact(): plain text, 20,000 characters each (1,400 until 25 Nov) until
# a 200,000-character budget is spent, 300 after; a sheet over 460 KB gets them cut): a ~480 KB sheet of invented item texts is stored
# (the field holds 524,288 bytes since migration 1763400000), and a tag inside one is refused.
s,orig = req('GET','/api/collections/characters/records/'+wa['id'],tok=ta)
inv = [{'id':900300000+k,'defId':900400000+k,'name':'Invented Trinket %d' % k,'qty':1,'equipped':False,'text':'A made-up trinket.',
        'desc':('An invented trinket for tests only.\n• It hums when HP < 10 and the moon is out. ' * 30)[:1400]} for k in range(400)]
big = dict(orig.get('data') or {}, v=5, inventory=inv)
while len(json.dumps(big)) > 480000: inv.pop()   # (about 480 KB: over the old 300 KB limit, under the new one)
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'data':big},ta); check('a sheet with long plain-text item descriptions (%d KB) is stored' % (len(json.dumps(big)) // 1000), s==200)
inv[7] = dict(inv[7], desc=inv[7]['desc'] + ' <b>bold</b>')
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'data':big},ta); check('…and refused with a tag in an item description', s==400)
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'data':orig.get('data')},ta); check('…(put back as it was)', s==200)
s,_ = req('PATCH','/api/collections/play/records/'+pa['id'],{'state':{'hp':12,'note':'HP < 10 is bad'}},ta); check('a plain "<" in text is fine', s==200)
# the check reads the saved text, so "<" spelled as a JSON escape (\u003c) must be refused as well
r = urllib.request.Request(B+'/api/collections/play/records/'+pa['id'], method='PATCH', data=b'{"state":{"hp":"\\u003cimg src=x onerror=alert(1)>"}}', headers={'content-type':'application/json','Authorization':ta})
try: urllib.request.urlopen(r); s=200
except urllib.error.HTTPError as e: s=e.code
check('a tag spelled with \\u003c is refused too', s==400)
s,x = req('PATCH','/api/collections/characters/records/'+wa['id'],{'pack':'henry'},ta); check('the pack is the server\'s choice', s==200 and x['pack']=='bare')
# The same when a character is added: whatever pack the browser sends, the server stores its own (bare for the
# invented characters; PACKS in ddb_utils.js).
s,x = mk(tc,ic,900000001,'private',{'pack':'henry'}); check('a new character gets the server\'s pack, whatever the browser sends', s==200 and x['pack']=='bare')
s,x = req('PATCH','/api/collections/characters/records/'+wa['id'],{'visibility':'public'},ta); check('a sharing change still works', s==200 and x['visibility']=='public')
# ── Verify reads only the player's own text ─────────────────────────────────────────────────────────────────
# Verify reads only the player's own text (Notes, Backstory, traits), never the campaign block, where other
# people's character names and the DM's text appear. The saved D&D Beyond answer stands in for "the code was pasted":
# a superuser sets the claim code to a piece of text that is already there.
s,raw = req('GET','/api/ddb/900000002',tok=ta); own = ((raw['data'].get('notes') or {}).get('backstory') or '')
if len(own) >= 20:
    piece = own[5:25]
    req('PATCH','/api/collections/characters/records/'+wb['id'],{'claim_code':piece},SU)
    s,r = req('POST','/api/claim/'+wb['id']+'/check',{},tb); check('a code in the character\'s own Backstory verifies it', s==200 and r['verified'] is True)
    s,x = req('GET','/api/collections/characters/records/'+wa['id'],tok=ta); check('newest proof wins: alice\'s Pip is no longer verified', x['verified'] is False)
else: print('SKIP Pip has no backstory to stand in for a code')
roster = [c['characterName'] for c in (raw['data'].get('campaign') or {}).get('characters', []) if c.get('characterName') and c['characterName'] not in own]
if roster:
    req('PATCH','/api/collections/characters/records/'+hb['id'],{'claim_code':roster[0]},SU)
    s,r = req('POST','/api/claim/'+hb['id']+'/check',{},tb); check('text from the campaign roster (other players\' names) doesn\'t verify', s==200 and r['verified'] is False)
# ── Usernames and links ─────────────────────────────────────────────────────────────────────────────────────
# Usernames and sheet links (/<username>/<D&D Beyond id>): defaults, lowercasing, uniqueness, reserved and bad names,
# handles that follow a rename, and links that find only sheets you may see.
_exp = json.loads(_b64.urlsafe_b64decode(ta.split('.')[1] + '==')).get('exp', 0)
check('a player stays signed in for 30 days (renewed on every visit)', 29*86400 < _exp - time.time() <= 30*86400 + 60)
s,me = req('GET','/api/collections/users/records/'+ia,tok=ta); check('every new account gets a player-xxxxx username', me['username'].startswith('player-'))
s,_ = req('PATCH','/api/collections/users/records/'+ia,{'username':'Alice-Plays'},ta); check('usernames are lowercased', s==200 and _['username']=='alice-plays')
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'username':'alice-plays'},tb); check('a username can\'t be taken twice', s==400)
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'username':'admin'},tb); check('reserved names are refused', s==400)
bad = [req('PATCH','/api/collections/users/records/'+ib,{'username':n},tb)[0] for n in ['webadmin','administrator','sysadmin','adm1n','team_support','staff-bob','m0derator','dungeontracker-help','official_dm']]
check('names that contain a staff or official word are refused too (webadmin, adm1n, team_support…)', all(x==400 for x in bad))
was = req('GET','/api/collections/users/records/'+ib,tok=tb)[1]['username']
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'username':'adamant-mind'},tb); check('…while an ordinary name still works', s==200)
req('PATCH','/api/collections/users/records/'+ib,{'username':was},tb)
s,_ = req('PATCH','/api/collections/users/records/'+ib,{'username':'-x'},tb); check('bad usernames are refused', s==400)
s,x = req('GET','/api/collections/characters/records/'+wa['id'],tok=ta); check('characters follow their owner\'s new username', x['handle']=='alice-plays')
s,x = req('PATCH','/api/collections/characters/records/'+wa['id'],{'handle':'bob'},ta); check('the handle is the server\'s, not the browser\'s', s==200 and x['handle']=='alice-plays')
# Public sheets are link-only (review, 27 Oct): a list needs the link's handle and id as query h and d.
q = '/api/collections/characters/records?h=alice-plays&d=900000002&filter=' + urllib.parse.quote("handle='alice-plays' && ddb_id=900000002")
s,l = req('GET',q,tok=tc); check('a link finds the sheet for someone it\'s shared with (public)', s==200 and len(l['items'])==1)
s,l = req('GET','/api/collections/characters/records?filter='+urllib.parse.quote('visibility="public"'),tok=tc)
check('public sheets can\'t be listed without their link', s==200 and all(i['owner']==ic for i in l['items']))
s,l = req('GET','/api/collections/play/records?filter='+urllib.parse.quote("character='"+wa['id']+"'"),tok=tc); check('…nor their trackers', s==200 and len(l['items'])==0)
s,l = req('GET','/api/collections/play/records?c='+wa['id']+'&filter='+urllib.parse.quote("character='"+wa['id']+"'"),tok=tc); check('the tracker of an opened public sheet is readable (query c)', s==200 and len(l['items'])==1)
s,l = req('GET','/api/collections/notes/records?filter='+urllib.parse.quote('scope="own"'),tok=tc); check('story notes of public sheets can\'t be listed', s==200 and all(i['author']==ic for i in l['items']))
req('PATCH','/api/collections/characters/records/'+wa['id'],{'visibility':'private'},ta)
s,l = req('GET',q,tok=tc); check('…and not once it\'s private again', s==200 and len(l['items'])==0)
# ── Security review ─────────────────────────────────────────────────────────────────────────────────────────
# Security review, 23 Oct: name and campaign are the server's on update too (the campaign decides who is your party).
s,x = req('PATCH','/api/collections/characters/records/'+wa['id'],{'campaign':'SOMEONE-ELSES','name':'Not Pip'},ta)
check('a player can\'t write another campaign or name into their character', s==200 and x['campaign']==C1 and x['name']!='Not Pip')
# filters can't reach fields of other people's accounts
s,l = req('GET','/api/collections/characters/records?filter='+urllib.parse.quote("owner.pw_set=true"),tok=tc)
check('no filtering characters by their owner\'s account fields', s>=400 or all(i['owner']==ic for i in l.get('items',[])))
s,_ = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'<img src=x onerror=alert(1)>','at':3},ta); check('notes with HTML tags are refused', s==400)
s,_ = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'goblins<orcs, and <3','at':4},ta); check('…but a < in normal text is fine', s==200)
# note length (security audit 1 Nov: a note can't be a 20 KB disk filler): 10,000 characters is the most
s,_ = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'x'*10001,'at':5},ta); check('a note over 10,000 characters is refused', s==400 and '10,000' in _.get('message',''))
s,nl = req('POST','/api/collections/notes/records',{'character':wa['id'],'author':ia,'scope':'own','text':'y'*10000,'at':6},ta); check('…10,000 is fine', s==200)
s,_ = req('PATCH','/api/collections/notes/records/'+nl['id'],{'text':'y'*10001},ta); check('…and an edit can\'t make it longer', s==400)
# ── Review, 27 Oct 2026 ─────────────────────────────────────────────────────────────────────────────────────
# PocketBase's own account mails are off (they could drain the email quota and skip the two-code email change).
# The two "request" routes answer 204 for every address (known or not), so they can't reveal who has an account.
for path in ['request-password-reset','request-verification']:
    s1,_ = req('POST','/api/collections/users/'+path,{'email':'alice@example.test'}); s2,_ = req('POST','/api/collections/users/'+path,{'email':'nobody-here@example.test'})
    check('built-in '+path+' is off and answers the same for any address', s1==204 and s2==204)
s,_ = req('POST','/api/collections/users/request-email-change',{'newEmail':'x@example.test'},ta); check('built-in request-email-change is off', s==404)
s,_ = req('POST','/api/collections/users/confirm-email-change',{'token':'x','password':'y'}); check('built-in confirm-email-change is off', s in (400,404))
# The three-tries guard on sign-in codes can't be dodged by naming the collection by id or in capitals.
s,o = req('POST','/api/collections/users/request-otp',{'email':'bob@example.test'})
for _ in range(3): req('POST','/api/collections/_pb_users_auth_/auth-with-otp',{'otpId':o['otpId'],'password':'000000'})
s,r = req('POST','/api/collections/USERS/auth-with-otp',{'otpId':o['otpId'],'password':'000000'}); check('three wrong codes end it, by any path', s==400 and 'Too many' in r.get('message',''))
# At most 5 codes an hour per email address (that was the 1st for bob).
for _ in range(4): req('POST','/api/collections/users/request-otp',{'email':'bob@example.test'})
s,_ = req('POST','/api/collections/users/request-otp',{'email':'bob@example.test'}); check('a 6th code within the hour for one email is refused', s==429)
s,_ = req('POST','/api/collections/users/request-otp',{'email':'Bob+again@example.test'}); check('…also with a +tag or capitals (one inbox)', s==429)
s,_ = req('POST','/api/collections/users/auth-with-otp',{'otpId':'x'*5000,'password':'000000'}); check('a made-up code id is refused before anything is stored', s==400)
# Size limits that fit real sheets: a sheet over 512 KB (524,288 bytes, migration 1763400000) is refused.
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'data':{'id':900000002,'pad':'x'*530000}},ta); check('a sheet over 512 KB is refused', s==400)
s,_ = req('PATCH','/api/collections/play/records/'+pa['id'],{'state':{'pad':'x'*300000}},ta); check('a tracker over 256 KB is refused', s==400)
s,_ = req('PATCH','/api/collections/play/records/'+pa['id'],{'state':{'pad':'x'*150000}},ta); check('a tracker of 150 KB is kept (limit 256 KB since 10 Nov: added items one by one, 1763500000_bigger_play.js)', s==200)
# Party logs need a real campaign: a verified character without one can't post a party note.
verify(tc_['id'])
s,_ = req('POST','/api/collections/notes/records',{'character':tc_['id'],'author':ic,'scope':'party','campaign':'','text':'hi','at':5},tc); check('no party notes without a campaign', s>=400)
# Lists of more than one character leave out other players' full sheets.
verify(wa['id']); req('PATCH','/api/collections/characters/records/'+wa['id'],{'visibility':'party'},ta)
s,l = req('GET','/api/collections/characters/records?filter='+urllib.parse.quote("campaign='"+C1+"'"),tok=tb)
others = [i for i in l.get('items',[]) if i['owner']!=ib]
check('a party list shows the party\'s sheets without their data', s==200 and others and all('data' not in i for i in others) and any('data' in i for i in l['items'] if i['owner']==ib))
# …and neither do lists of other collections that pull the character in with ?expand=character (audit 11 Nov, #44).
xc = lambda i: (i.get('expand') or {}).get('character') or {}
F = lambda col, f: '/api/collections/'+col+'/records?expand=character&filter='+urllib.parse.quote(f)
s,l = req('GET',F('play',"character='"+wa['id']+"'"),tok=tb)
check('an expanded tracker list shows a party sheet without its data', s==200 and l['items'] and all(xc(i).get('id')==wa['id'] and 'data' not in xc(i) for i in l['items']))
s,l = req('GET',F('notes',"character='"+wa['id']+"' && scope='own'"),tok=tb)
check('…and an expanded notes list too', s==200 and l['items'] and all(xc(i).get('id')==wa['id'] and 'data' not in xc(i) for i in l['items']))
s,x = req('GET','/api/collections/notes/records/'+l['items'][0]['id']+'?expand=character',tok=tb) if l.get('items') else (0,{})
check('…and one note opened with its character expanded', s==200 and xc(x).get('id')==wa['id'] and 'data' not in xc(x))
s,x = req('GET','/api/collections/characters/records/'+wa['id'],tok=tb); check('opening that one shared sheet still gets its data', s==200 and 'data' in x)
s,l = req('GET',F('play',"character='"+wa['id']+"'"),tok=ta); check('the owner\'s own expanded list keeps the data', s==200 and l['items'] and all('data' in xc(i) for i in l['items']))
s,l = req('GET',F('play',"character='"+wb['id']+"'"),tok=tb); check('…for bob\'s own character as well', s==200 and l['items'] and all('data' in xc(i) for i in l['items']))
s,l = req('GET',F('play',"character='"+wa['id']+"'"),tok=SU); check('the superuser still sees everything', s==200 and l['items'] and all('data' in xc(i) for i in l['items']))
# The hourly clean-up (run now, as the superuser) keeps password accounts, even unverified ones without characters.
s,_ = req('POST','/api/crons/hourly-cleanup',{},SU); check('the hourly clean-up runs', s==204)
s,x = req('GET','/api/collections/users/records/'+ib,tok=tb); check('…and keeps password accounts', s==200)
s,_ = req('PATCH','/api/collections/characters/records/'+wa['id'],{'visibility':''},ta)
s,x = req('GET','/api/collections/characters/records/'+wa['id'],tok=ta); check('an empty sharing choice means private', x['visibility']=='private')
# ── #458: a D&D Beyond answer without the character in it is refused, never saved ─────────────────────────────
# D&D Beyond answering 200 with no character (data missing, empty, or another character's) is written into the
# saved-answers folder the server reads (DDB_FIXTURES), as tools/test/web/recheck.py does; the files go at the end.
import os, copy
FX = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
good = json.load(open(os.path.join(FX, '900000002.json')))
def answer(cid, a): json.dump(a, open(os.path.join(FX, '%d.json' % cid), 'w'))
def pip(cid): a = copy.deepcopy(good); a['data']['id'] = cid; return a
EMPTY = [{'id':0,'success':True,'message':'','data':None}, {'success':True}, {'success':True,'data':{}}, pip(900000001)]
td, idd = user('dana')
try:
    for n, a in enumerate(EMPTY):
        answer(900000051 + n, a)
        s,x = mk(td, idd, 900000051 + n, 'private')
        s2,l = req('GET','/api/collections/characters/records?filter='+urllib.parse.quote('ddb_id=%d' % (900000051 + n)),tok=SU)
        check('#458: adding a character D&D Beyond answers without it (%s) is refused with a message, nothing stored'
              % ['data null','no data','data empty','another character'][n], s==400 and x.get('message') and s2==200 and l['totalItems']==0)
    # a character added while D&D Beyond answered normally, then the answer comes back empty
    answer(900000055, pip(900000055)); s,dc = mk(td, idd, 900000055, 'private'); check('#458: dana adds a character', s==200)
    camp = dc.get('campaign')
    answer(900000055, EMPTY[0])
    s,x = req('GET','/api/ddb/900000055',tok=td); check('#458: the first open or Sync gets a 400 with a message, not an empty sheet', s==400 and x.get('message'))
    s,x = req('POST','/api/ddb/campaign/'+dc.get('id',''),{},td)
    s2,y = req('GET','/api/collections/characters/records/'+dc.get('id',''),tok=SU)
    check('#458: the home page\'s campaign refresh is refused too, and keeps the stored campaign and name', s==400 and y.get('campaign')==camp and y.get('name')==dc.get('name'))
finally:
    for n in range(5): os.path.exists(os.path.join(FX, '%d.json' % (900000051 + n))) and os.remove(os.path.join(FX, '%d.json' % (900000051 + n)))
with urllib.request.urlopen(B+'/health') as f: check('/health answers (it asks the database)', f.status==200 and f.read()==b'ok')
print('ALL PASS' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
