# Server test of the live pings per character (#110, server/live_pings.go): a note or bestiary change pings only the
# clients on its own topic (dt/notes/<character>, dt/party/<campaign>, dt/foes/<account>, dt/prefs/<account> since
# #699) that may list the changed
# record, and the ping carries no content. The page then reloads through the normal list rule (web/sheet-boot.js
# liveNotes, web/dm-foes.js), which apitest.py and dmreadtest.py already pin.
# Why: the ping replaces notes/* (every note checked against every open sheet, #109), so this pins that nobody who
# couldn't read a note learns even that it changed: a private sheet's log, someone else's party log (a campaign
# number is easy to guess), someone else's bestiary, a guest. A public sheet's log pings nobody outside its owner and
# campaign either: its notes stay hidden from link visitors, signed in or not (#548, Menno 1 Dec 2026; until then a
# signed-in viewer was pinged, through the rule's ?c=<character>, which the server fills in from the topic).
# Invented accounts (lpa, lpb, lpo); A's Corwin (900000001) and B's Pip (900000002) are both in the invented campaign
# Saltreach Crossing, O's Kestra (900000003) is in none (tools/test/fixtures/ddb).
# Run: python3 tools/test/web/livepingtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh server.
import os, json, urllib.request, urllib.error, sys, threading, time, queue
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, req, user, check, all_ok   # the shared test helpers (#534)
from screenjoin import screen_join
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
# A realtime client: an SSE stream gives a clientId, a POST sets its topics (with the auth header, or none for a guest).
class Client:
    def __init__(self, tok, topics):
        self.q = queue.Queue(); threading.Thread(target=self._read, daemon=True).start()
        name, d = self.q.get(timeout=10); self.cid = (d or {}).get('clientId')
        self.ok = req('POST','/api/realtime',{'clientId':self.cid,'subscriptions':topics},tok)[0] == 204
    def _read(self):
        try:
            with urllib.request.urlopen(urllib.request.Request(B+'/api/realtime'), timeout=60) as f:
                name = None
                for raw in f:
                    line = raw.decode().rstrip('\n')
                    if line.startswith('event:'): name = line[6:].strip()
                    elif line.startswith('data:'): self.q.put((name, json.loads(line[5:] or 'null')))
        except Exception as err: self.q.put(('error', str(err)))
    def got(self, wait=1.5):   # the pings that arrived within `wait` seconds: [(topic, data)]
        out, end = [], time.time() + wait
        while time.time() < end:
            try: out.append(self.q.get(timeout=max(0.05, end - time.time())))
            except queue.Empty: pass
        return out

(ta,ia),(tb,ib),(to,io) = user('lpa'), user('lpb'), user('lpo')
mk = lambda tok, owner, ddb, vis: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'pack':'bare','data':{'id':ddb},'visibility':vis},tok)[1]
ca, cb, co = mk(ta,ia,900000001,'private'), mk(tb,ib,900000002,'party'), mk(to,io,900000003,'private')
for c in (ca, cb): req('PATCH','/api/collections/characters/records/'+c['id'],{'verified':True},SU)
camp = ca.get('campaign'); check('setup: A and B are in the same campaign', camp and camp == cb.get('campaign'), [ca.get('campaign'), cb.get('campaign')])
own, party, foes = 'dt/notes/'+ca['id'], 'dt/party/'+str(camp), 'dt/foes/'+ia

a1, o1, g1 = Client(ta,[own]), Client(to,[own]), Client(None,[own])
a2, b2, o2 = Client(ta,[party]), Client(tb,[party]), Client(to,[party])
a3, o3 = Client(ta,[foes]), Client(to,[foes])
check('setup: seven clients subscribed to their topics (one a guest)', all(c.ok for c in (a1,o1,g1,a2,b2,o2,a3,o3)))
for c in (a1,o1,g1,a2,b2,o2,a3,o3): c.got(0.3)   # drop anything from the setup

# ── The own log of a private sheet ─────────────────────────────────────────────────────────────────────────
note = lambda tok, ch, scope, text: req('POST','/api/collections/notes/records',dict({'character':ch,'author':ia if tok==ta else ib,'scope':scope,'text':text,'at':int(time.time())},**({'campaign':camp} if scope=='party' else {})),tok)
s,n = note(ta, ca['id'], 'own', 'the owner writes a note'); nid = (n or {}).get('id','x')
g = a1.got(); check('a new note on a private sheet pings the owner on dt/notes/<character>', s==200 and [x[0] for x in g]==[own], g)
check('…and the ping carries no note, only its topic', g and g[0][1]=={'ping': own}, g)
check('…an outsider on the same topic gets nothing', o1.got(0.5)==[])
check('…nor does a guest', g1.got(0.5)==[])
check('…nor the party log\'s clients (an own note isn\'t a party note)', a2.got(0.3)==[] and b2.got(0.3)==[])
s,_ = req('PATCH','/api/collections/notes/records/'+nid,{'text':'edited','done':True},ta)
check('an edited note pings the owner again', s==200 and [x[0] for x in a1.got()]==[own])
check('…not the outsider', o1.got(0.5)==[])
s,_ = req('DELETE','/api/collections/notes/records/'+nid,tok=ta)
check('a deleted note pings the owner too (checked just before the row goes)', s==204 and [x[0] for x in a1.got()]==[own])
check('…not the outsider', o1.got(0.5)==[])

# ── The same log once the sheet is public: still the owner's and the campaign's only (#548) ──
req('PATCH','/api/collections/characters/records/'+ca['id'],{'visibility':'public'},ta)
s,_ = note(ta, ca['id'], 'own', 'now for everyone signed in')
check('a public sheet\'s note doesn\'t ping a signed-in outsider (#548: its notes stay hidden)', s==200 and o1.got(0.5)==[])
check('…nor a guest', g1.got(0.5)==[])
check('…while the owner still gets it', [x[0] for x in a1.got()]==[own])

# ── The party log ────────────────────────────────────────────────────────────────────────────────────────
s,_ = note(tb, cb['id'], 'party', 'B posts to the party log')
check('a party note pings both party members on dt/party/<campaign>', s==200 and [x[0] for x in a2.got()]==[party] and [x[0] for x in b2.got(0.3)]==[party])
check('…but not an outsider who subscribed to that campaign\'s number', o2.got(0.5)==[])
check('…nor the own log\'s clients', a1.got(0.3)==[] and o1.got(0.3)==[])

# ── A DM's bestiary ──────────────────────────────────────────────────────────────────────────────────────
gob = {'id':'gob1','name':'Goblin','ac':15,'hp':7,'ib':2,'atk':[],'la':0,'u':1000}
s,_ = req('POST','/api/foes/types',{'put':[gob]},ta)
check('a new enemy type pings the DM\'s own topic dt/foes/<account>', s==200 and [x[0] for x in a3.got()]==[foes])
check('…not another account that subscribed to it', o3.got(0.5)==[])
s,_ = req('POST','/api/foes/types',{'del':['gob1']},ta)
check('a deleted enemy type pings the DM too', s==200 and [x[0] for x in a3.got()]==[foes])
check('…not the other account', o3.got(0.5)==[])

# ── A player's settings on the account (#699): only that account's own pages ─────────────────────────────────
# A runs a table with B as co-DM and a board screen for it; O is a player with no part in it
prefs = 'dt/prefs/'+ia
s,m = req('POST','/api/tables',{'name':'Ping night','dm':True},ta); T, CODE = m['table']['id'], m['code']
req('POST','/api/tables/join',{'code':CODE,'character':cb['id']},tb)
s,_ = req('POST','/api/tables/codm',{'table':T,'character':cb['id']},ta); check('setup: B is co-DM at A\'s table', s==200, _)
req('POST','/api/board/open',{'table':T},ta); L = req('POST','/api/board/link',{'table':T},ta)[1] or {}
s,J = screen_join(req, lambda: SU, {'code': L.get('code','')}); G = (J or {}).get('token')
check('setup: a board screen for that table', s==200 and G, J)
p1, p2, pb, po = Client(ta,[prefs]), Client(ta,[prefs]), Client(tb,[prefs]), Client(to,[prefs])
pg = Client(G,[prefs])
check('setup: A\'s two pages, the co-DM and the outsider subscribed to dt/prefs/<A>', all(c.ok for c in (p1,p2,pb,po)))
for c in (p1,p2,pb,po,pg,a3): c.got(0.3)
s,_ = req('POST','/api/prefs',{'p':{'foeHid':True},'at':{'foeHid':int(time.time()*1000)}},ta)
g = p1.got()
check('a settings change pings both of the owner\'s pages on dt/prefs/<account>, no content', s==200 and g==[(prefs,{'ping':prefs})] and [x[0] for x in p2.got(0.3)]==[prefs], g)
check('…not the co-DM of the owner\'s table', pb.got(0.5)==[])
check('…not another player who subscribed to it', po.got(0.5)==[])
check('…nor a board screen (the server drops the topic from its list, realtime_guard.go guestTopic)', pg.got(0.5)==[])
check('…nor the bestiary topic', a3.got(0.3)==[])
s,_ = req('POST','/api/prefs',{'p':{'foeHid':True},'at':{'foeHid':1}},ta)
check('a save that changes nothing pings nobody', s==200 and p1.got(0.5)==[])

# ── A seat that goes (#1265): the table's people hear it on the chests' topic ───────────────────────────────
seat = 'dt/chests/'+T
q1, q2, qo = Client(ta,[seat]), Client(tb,[seat]), Client(to,[seat]); check('setup: the DM, the seated player and an outsider on dt/chests/<table>', all(c.ok for c in (q1,q2,qo)))
for c in (q1,q2,qo): c.got(0.3)
own2 = mk(ta,ia,900000003,'private'); s,_ = req('POST','/api/tables/join',{'code':CODE,'character':own2['id']},ta)
check('a new seat pings nobody', s==200 and q1.got(0.7)==[] and q2.got(0.3)==[], s)
s,_ = req('POST','/api/roll',{'table':T,'character':own2['id'],'dice':[{'n':1,'s':20}],'label':'Longsword','kind':'attack','to':'table'},ta)
check('…nor a roll, which saves the seat', s==200 and q1.got(0.7)==[] and q2.got(0.3)==[], s)
s,_ = req('POST','/api/tables/leave',{'table':T,'character':own2['id']},ta); g = q1.got()
check('a seat that goes pings the DM and the seated player, no content', s==200 and g==[(seat,{'ping':seat})] and [x[0] for x in q2.got(0.3)]==[seat], [s,g])
check('…not an outsider on that topic', qo.got(0.5)==[])
code = lambda who, ch: req('GET','/api/chests?table='+T+'&char='+ch,None,who)[0]
check('the chests\' list: 404 for the DM\'s own character that left, 200 without one, and for a seated one', [code(ta,own2['id']), code(ta,''), code(tb,cb['id'])]==[404,200,200])
check('…somebody else\'s character that doesn\'t sit there tells nothing: 200', code(tb,co['id'])==200)

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
