# Server test: the campaign's proven DM reads the party's shared sheets (#38; rules from
# pb_migrations/1763700000_dm_read.js; spec: the project doc claude/spec-dm-party-access.md, Q1 option A).
# Why: this widens who reads a player's sheet, tracker and notes, so it pins the edges. The DM of a campaign table sees
# Party and Public sheets of that campaign (sheet, tracker, character log, party log) and never a Private one; being the
# DM of campaign X while Y has its own table opens nothing of Y (the one-alias rule); making a code table opens
# nothing; the access ends the moment the DM seat moves; and the DM can write none of it.
# Uses the saved D&D Beyond answers: Corwin (900000001) and Pip (900000002) are in the invented campaign Saltreach
# Crossing. A superuser stands in for "the D&D Beyond proof worked": it marks characters verified and sets tables.dm
# (in the app only the DM claim route in table.pb.js sets it). Own accounts (dmr*): runs on the same fresh database
# as the other server tests.
# Hidden (#806, pb_migrations/1765240000_hidden_sharing.js): the campaign's DM also reads a Hidden sheet, its tracker and
# its character log (the party doesn't: tools/test/web/hiddentest.py), and loses them with the seat like the rest.
# Run: python3 tools/test/web/dmreadtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import os, urllib.request, urllib.error, urllib.parse, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok   # the shared test helpers (#534)
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
q = lambda f: '?perPage=500'+('&filter='+urllib.parse.quote(f) if f else '')
mk = lambda tok, owner, ddb, vis: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'pack':'bare','data':{'id':ddb},'visibility':vis},tok)[1]
verify = lambda rid: req('PATCH','/api/collections/characters/records/'+rid,{'verified':True},SU)
ids = lambda coll, tok, f: [x['id'] for x in (req('GET','/api/collections/'+coll+'/records'+q(f),tok=tok)[1] or {}).get('items',[])]
see = lambda coll, rid, tok: req('GET','/api/collections/'+coll+'/records/'+rid,tok=tok)[0] == 200

(ta,ia),(tb,ib),(tc,ic),(td,idd),(te,ie),(tk,ik),(to,io) = [user('dmr'+x) for x in 'abcdeko']
A = mk(ta,ia,900000001,'party')      # shared with the party
P = mk(tb,ib,900000002,'public')     # shared with everyone signed in
X = mk(tc,ic,900000001,'private')    # private, same campaign
th, ih = user('dmrh')
Hd = mk(th,ih,900000002,'hidden')    # Hidden (#806): the owner and the DM only
verify(Hd['id'])
hplay = req('POST','/api/collections/play/records',{'character':Hd['id'],'state':{'hp':3}},th)[1]['id']
hnote = req('POST','/api/collections/notes/records',{'character':Hd['id'],'author':ih,'scope':'own','text':'H secret','at':1},th)[1]['id']
hreads = lambda tok: {'sheet': see('characters', Hd['id'], tok), 'play': see('play', hplay, tok), 'own': see('notes', hnote, tok)}
HNONE = {'sheet': False, 'play': False, 'own': False}
C1 = A.get('campaign'); check('the three sheets are in one campaign', C1 and P.get('campaign')==C1 and X.get('campaign')==C1, [A,P,X])
for c in (A,P,X): verify(c['id'])
play = {k: req('POST','/api/collections/play/records',{'character':c['id'],'state':{'hp':20}},t)[1]['id'] for k,c,t in (('A',A,ta),('P',P,tb),('X',X,tc))}
note = lambda c, t, i, scope, text: req('POST','/api/collections/notes/records',{'character':c['id'],'author':i,'scope':scope,'campaign':C1 if scope=='party' else '','text':text,'at':1},t)[1]['id']
own = {'A': note(A,ta,ia,'own','A log'), 'P': note(P,tb,ib,'own','P log'), 'X': note(X,tc,ic,'own','X secret')}
party = {'A': note(A,ta,ia,'party','A to party'), 'X': note(X,tc,ic,'party','X to party')}

# The campaign table for C1 (made when its characters were verified, or made here) and a second campaign's table.
s,l = req('GET','/api/collections/tables/records'+q("kind='campaign' && campaign='"+C1+"'"),tok=SU)
T1 = l['items'][0]['id'] if s==200 and l['items'] else req('POST','/api/collections/tables/records',{'kind':'campaign','campaign':C1,'name':'Saltreach Crossing'},SU)[1]['id']
setdm = lambda tid, uid: req('PATCH','/api/collections/tables/records/'+tid,{'dm':uid},SU)[0]
check('C1\'s table seats dmre as DM', setdm(T1, ie)==200)
s,TY = req('POST','/api/collections/tables/records',{'kind':'campaign','campaign':'900299999','name':'Other campaign','dm':idd},SU)
check('dmrd is the DM of another campaign\'s table (Y)', s==200, TY)

# Shows, for one account, what it can read of this test's records: (sheets listed, sheets opened, trackers, character
# logs, party logs). Lists are unfiltered (everything the account may list), then narrowed to this test's records;
# stray() below checks the rest.
MINE = {'characters': {A['id'],P['id'],X['id']}, 'play': set(play.values()), 'notes': set(own.values())|set(party.values())}
def reads(tok):
    return {
        'list': set(ids('characters', tok, '')) & MINE['characters'],
        'view': {k for k,c in (('A',A),('P',P),('X',X)) if see('characters', c['id'], tok)},
        'play': {k for k,r in play.items() if see('play', r, tok)},
        'playlist': set(ids('play', tok, '')) & MINE['play'],
        'own': {k for k,r in own.items() if see('notes', r, tok)},
        'party': {k for k,r in party.items() if see('notes', r, tok)},
        'notelist': set(ids('notes', tok, '')) & MINE['notes'],
    }
# Everything else an account may list (other tests share this database): each must be a verified, shared sheet of
# campaign C1 (or its tracker or character log), or a C1 party-log note. Returns what breaks that.
def stray(tok):
    bad = []
    shared = lambda c: c['verified'] and c['visibility'] in ('party','public','hidden') and c['campaign']==C1   # Hidden: the DM's (#806)
    for c in req('GET','/api/collections/characters/records?perPage=500',tok=tok)[1]['items']:
        if not shared(c): bad.append(('sheet', c['id']))
    for coll in ('play','notes'):
        for x in req('GET','/api/collections/'+coll+'/records?perPage=500',tok=tok)[1]['items']:
            if coll=='notes' and x['scope']=='party':
                if x['campaign']!=C1: bad.append(('party note', x['id']))
                continue
            c = req('GET','/api/collections/characters/records/'+x['character'],tok=SU)[1]
            if not shared(c): bad.append((coll, x['id']))
    return bad

# What any signed-in stranger can read: only the Public sheet and its tracker, each opened by its id (the link), never
# found by a list, and never its log (#548, Menno 1 Dec 2026: a Public sheet's notes stay hidden). "Nothing new" below
# means exactly this.
NONE = reads(to)
check('a stranger reads nothing of the Hidden sheet', hreads(to)==HNONE, hreads(to))
check('a stranger reads only the Public sheet, by its link', NONE=={'list':set(),'view':{'P'},'play':{'P'},'playlist':set(),'own':set(),'party':set(),'notelist':set()}, {k:sorted(v) for k,v in NONE.items()})

# ── The DM of another campaign (the one-alias rule) ─────────────────────────────────────
check('the DM of campaign Y reads nothing of the Hidden sheet', hreads(td)==HNONE, hreads(td))
check('a party member (Party sheet in C1) reads nothing of the Hidden sheet', hreads(ta)==HNONE, hreads(ta))
r = reads(td); check('the DM of campaign Y gets nothing new in C1, though C1 has a table and dmrd is a campaign DM', r==NONE, {k:sorted(v) for k,v in r.items()})

# ── The DM of C1 ─────────────────────────────────────────────────────────────────────
check('the seat moves to dmrd', setdm(T1, idd)==200)
r = reads(td)
check('the DM lists the Party and Public sheets, not the Private one', r['list']=={A['id'],P['id']}, sorted(r['list']))
check('…opens them, but not the Private one', r['view']=={'A','P'}, sorted(r['view']))
check('…reads their trackers, not the Private one\'s', r['play']=={'A','P'} and r['playlist']=={play['A'],play['P']}, {k:sorted(r[k]) for k in ('play','playlist')})
check('…reads their character logs, not the Private one\'s', r['own']=={'A','P'}, sorted(r['own']))
check('…reads the Hidden sheet, its tracker and its character log (#806)', hreads(td)=={'sheet':True,'play':True,'own':True}, hreads(td))
check('…reads the whole party log, as a party member does', r['party']=={'A','X'}, sorted(r['party']))
check('…and listing notes shows exactly those', r['notelist']=={own['A'],own['P'],party['A'],party['X']}, sorted(r['notelist']))
check('everything else the DM can list is a shared sheet of this campaign (or its tracker, log or party log)', stray(td)==[], stray(td))
s,v = req('GET','/api/collections/characters/records/'+A['id'],tok=td); check('the sheet comes with its data (read-only view)', s==200 and v.get('data',{}).get('id')==900000001, v)
s,v = req('GET','/api/collections/characters/records/'+X['id'],tok=td); check('the Private sheet is a plain 404', s==404, v)

# ── The DM writes nothing ─────────────────────────────────────────────────────────────
for what, coll, rid, body in [('sheet', 'characters', A['id'], {'visibility':'private'}), ('public sheet', 'characters', P['id'], {'data':{'id':900000002,'x':1}}),
                              ('tracker', 'play', play['A'], {'state':{'hp':0}}), ('character log note', 'notes', own['A'], {'text':'hacked'}),
                              ('party log note', 'notes', party['A'], {'text':'hacked'}),
                              ('Hidden sheet', 'characters', Hd['id'], {'visibility':'party'}), ('Hidden tracker', 'play', hplay, {'state':{'hp':0}})]:
    s,_ = req('PATCH','/api/collections/'+coll+'/records/'+rid, body, td); check('the DM can\'t change a '+what, s in (400,403,404), s)
    s,_ = req('DELETE','/api/collections/'+coll+'/records/'+rid, tok=td); check('…nor delete it', s in (400,403,404), s)
s,_ = req('POST','/api/collections/play/records',{'character':A['id'],'state':{'hp':1}},td); check('the DM can\'t make a tracker for a player\'s sheet', s in (400,403), s)
s,_ = req('POST','/api/collections/notes/records',{'character':A['id'],'author':idd,'scope':'own','text':'x','at':2},td); check('…nor write in its character log', s in (400,403), s)
s,_ = req('POST','/api/collections/notes/records',{'character':A['id'],'author':idd,'scope':'party','campaign':C1,'text':'x','at':2},td); check('…nor post to the party log through it', s in (400,403), s)
s,v = req('GET','/api/collections/play/records/'+play['A'],tok=ta); check('the tracker is as its owner left it', s==200 and v['state'].get('hp')==20, v)
s,v = req('GET','/api/collections/characters/records/'+A['id'],tok=ta); check('…and the sheet still shared with the party', s==200 and v['visibility']=='party', v.get('visibility'))

# ── Code tables give nothing new ──────────────────────────────────────────────────────
s,m = req('POST','/api/tables',{'name':'Code test','dm':True},tk); check('dmrk makes a code table and is its DM', s==200, m)
if s==200: s,j = req('POST','/api/tables/join',{'code':m['code'],'character':A['id']},ta); check('the party sheet joins it', s==200, j)
r = reads(tk); check('the code table\'s maker gets nothing new from the sheets at it', r==NONE, {k:sorted(v) for k,v in r.items()})

# ── The seat moves on ────────────────────────────────────────────────────────────────
check('the seat moves to dmre', setdm(T1, ie)==200)
check('the old DM loses the Hidden sheet too', hreads(td)==HNONE, hreads(td))
check('the new DM reads it', hreads(te)=={'sheet':True,'play':True,'own':True}, hreads(te))
r = reads(td); check('the old DM loses every DM read at once', r==NONE, {k:sorted(v) for k,v in r.items()})
check('…and the old DM lists nothing at all', stray(td)==[] and not ids('characters', td, ''), ids('characters', td, ''))
r = reads(te); check('the new DM gets them (and still not the Private sheet)', r['view']=={'A','P'} and r['play']=={'A','P'} and r['own']=={'A','P'} and r['party']=={'A','X'}, {k:sorted(v) for k,v in r.items()})
check('the seat is left empty', setdm(T1, '')==200)
r = reads(te); check('nobody in the seat: dmre loses them too', r==NONE, {k:sorted(v) for k,v in r.items()})

# ── The sheet goes private, or loses its proof ───────────────────────────────────────
setdm(T1, idd)
req('PATCH','/api/collections/characters/records/'+A['id'],{'visibility':'private'},ta)
r = reads(td); check('set to Private, the sheet closes to the DM (tracker and log too)', 'A' not in r['view'] and 'A' not in r['play'] and 'A' not in r['own'] and A['id'] not in r['list'] and r['party']=={'A','X'}, {k:sorted(v) for k,v in r.items()})
req('PATCH','/api/collections/characters/records/'+P['id'],{'verified':False},SU)
r = reads(td); check('an unverified sheet is no longer listed to the DM (only its public link still opens it, as for anyone)', P['id'] not in r['list'] and play['P'] not in r['playlist'] and own['P'] not in r['notelist'], {k:sorted(v) for k,v in r.items()})
s,_ = req('GET','/api/collections/characters/records/'+P['id']); s2,_ = req('GET','/api/collections/characters/records/'+A['id'])
check('signed out: only the Public sheet, by its link (#548); the Private one stays closed', s == 200 and s2 in (403,404), [s, s2])

# ── Leave the shared campaign as found ─────────────────────────────────────────────
# Saltreach Crossing (Pip's and Corwin's campaign) is shared with the other server tests on this database: rolltest
# rolls "to the DM while the table has none" there, and found dmrd still in the seat when it ran after this test (#328).
# So the seat is emptied again.
check('cleanup: Saltreach Crossing\'s DM seat is empty again for the next test', setdm(T1, '')==200 and not req('GET','/api/collections/tables/records/'+T1,tok=SU)[1].get('dm'))
sys.exit(0 if all_ok() else 1)
