# Server test for #460: a DM's save based on an older version of the fight no longer undoes what the DM changed from
# another copy of it (server/pb_hooks/foes.pb.js POST /api/foes/fight, table_utils.js noteChanges / keepChanges).
# Two DM devices on one fight, played through the API as the pages do it:
#   • the board (web/board.js fightChange) reads the fight and saves Goblin 1 at 17 of 20, then Poisoned on it
#   • the DM screen (web/dm-foes.js fightSend), which had version 1 and an unsent change on Goblin 2, saves with v 1
# Each check fails without the fix:
#   • Goblin 1 keeps the board's 3 damage and its condition, and Goblin 2 keeps the screen's own change; merged: true
#   • a field both changed keeps the screen's (it changed it itself), a copy the screen removed stays removed
#   • a save sent again after a lost answer (same src, same v) never lays its own change twice
#   • a save based on the stored version merges nothing; a save without v is the last save winning, as before
#   • a hit from the table screen in the same instant as a DM's save is never lost (#1181): HITS collisions (default 200),
#     the save up to 8 ms after the hit, and rounds with the DM, the co-DM and two screens at once. The forced case, which
#     fails every time without the fix, is tools/test/hurt-note.js
#   • a new fight record at the same table (a DM change) never gets the old fight's notes
# Own account (fst1), a code table it makes itself: no D&D Beyond answers.
# Run: python3 tools/test/web/foesstaletest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import json, os, random, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok, _su   # the shared test helpers (#534)
SU = _su()
cp = lambda f, i: next((c for c in f['copies'] if c['id'] == i), None)
clone = lambda o: json.loads(json.dumps(o))

t, uid = user('fst1')
gob = {'id':'gob1','name':'Goblin','ac':15,'hp':20,'ib':2,'atk':[],'u':1000}
s,m = req('POST','/api/tables',{'name':'Stale saves','dm':True},t); T = (m or {}).get('table',{}).get('id','')
check('setup: a code table with this account as DM', s==200 and T, [s, m])
START = {'types':{'gob1':gob},'copies':[{'id':'gobc1','t':'gob1','name':'Goblin 1','max':20,'hp':20,'cond':[]},
    {'id':'gobc2','t':'gob1','name':'Goblin 2','max':20,'hp':20,'cond':[]},{'id':'gobc3','t':'gob1','name':'Goblin 3','max':20,'hp':20,'cond':[]}],'num':{'gob1':3},'lair':False}
s,r = req('POST','/api/foes/fight',{'table':T,'fight':START},t)
check('setup: the fight is stored (v 1)', s==200 and r['v']==1, [s, r])
screen = clone(r['fight']); sv = r['v']   # the DM screen holds version 1

def board(fn):   # the board: read, change one copy, save with the version it read
    s,g = req('GET','/api/foes/fight?table='+T,tok=t); f = g['fight']; fn(f)
    return req('POST','/api/foes/fight',{'table':T,'fight':f,'v':g['v']},t)
s,r = board(lambda f: cp(f,'gobc1').update(hp=17))
check('the board hits Goblin 1 for 3 (17 of 20)', s==200 and cp(r['fight'],'gobc1')['hp']==17 and 'merged' not in r, r)
s,r = board(lambda f: cp(f,'gobc1').update(cond=['Poisoned']))
check('…and makes it Poisoned', s==200 and cp(r['fight'],'gobc1')['cond']==['Poisoned'], r)
s,r = board(lambda f: cp(f,'gobc2').update(name='Board name'))
check('…and renames Goblin 2 from the board', s==200 and cp(r['fight'],'gobc2')['name']=='Board name', r)

# the DM screen's unsent change, made on version 1: Goblin 2 hit for 5 and renamed, Goblin 3 taken away
screen['copies'] = [c for c in screen['copies'] if c['id'] != 'gobc3']; num = dict(screen['num'], gob1=2); screen['num'] = num
cp(screen,'gobc2').update(hp=15, name='Screen name')
s,r = req('POST','/api/foes/fight',{'table':T,'fight':screen,'v':sv,'src':'scr1abc'},t)
f = (r or {}).get('fight') or {'copies':[]}
check('the screen\'s save on version 1 lands', s==200, [s, r])
check('…Goblin 1 keeps the board\'s 3 damage (17, not 20)', cp(f,'gobc1') and cp(f,'gobc1')['hp']==17, cp(f,'gobc1'))
check('…and the board\'s Poisoned', cp(f,'gobc1') and cp(f,'gobc1')['cond']==['Poisoned'], cp(f,'gobc1'))
check('…Goblin 2 has the screen\'s own 5 damage', cp(f,'gobc2') and cp(f,'gobc2')['hp']==15, cp(f,'gobc2'))
check('…a name both changed keeps the screen\'s (it changed it itself)', cp(f,'gobc2') and cp(f,'gobc2')['name']=='Screen name', cp(f,'gobc2'))
check('…Goblin 3, which the screen took away, stays away', cp(f,'gobc3') is None, [c['id'] for c in f['copies']])
check('…and the answer says merged, so the screen takes it', r.get('merged') is True, r)
s,g = req('GET','/api/foes/fight?table='+T,tok=t)
check('…the stored fight is the same', g['fight']==f and g['v']==r['v'], g)
after_v = r['v']

# a lost answer: the screen sends the same thing again, still on version 1, with its own src
s,r = req('POST','/api/foes/fight',{'table':T,'fight':screen,'v':sv,'src':'scr1abc'},t)
f = r['fight']
check('a save sent again after a lost answer doesn\'t lay its own 5 damage twice (Goblin 2 at 15)', s==200 and cp(f,'gobc2')['hp']==15, cp(f,'gobc2'))
check('…and Goblin 1 still at 17, Poisoned', cp(f,'gobc1')['hp']==17 and cp(f,'gobc1')['cond']==['Poisoned'], cp(f,'gobc1'))

# the board heals Goblin 1 by 2 (19); the screen's next save is based on the version it got back: nothing laid twice
s,g = req('GET','/api/foes/fight?table='+T,tok=t); now_v = g['v']
mine = clone(g['fight']); cp(mine,'gobc2').update(hp=12)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':mine,'v':now_v,'src':'scr1abc'},t)
check('a save on the stored version merges nothing (Goblin 1 as sent)', s==200 and 'merged' not in r and cp(r['fight'],'gobc1')['hp']==17 and cp(r['fight'],'gobc2')['hp']==12, r)

# a save without v (an old page, or the first send of a device that never met the account's fight): last save wins
s,r = board(lambda f: cp(f,'gobc1').update(hp=10))
old = clone(r['fight']); cp(old,'gobc1')['hp'] = 17
s,r = req('POST','/api/foes/fight',{'table':T,'fight':old},t)
check('a save without v is stored as sent (as before #460: the page sends v whenever it has one)', s==200 and cp(r['fight'],'gobc1')['hp']==17 and 'merged' not in r, r)

# a new fight at the same table (the old record gone, as dropFoes does on a DM change; v starts again at 0): the
# old fight's notes are never laid on it (review of #460)
s,g = req('GET','/api/foes/fight?table='+T,tok=t)
req('DELETE','/api/collections/foe_fights/records/'+g['id'],tok=SU)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':START},t)
nv = r['v']; mine = clone(r['fight']); cp(mine,'gobc3')['hp'] = 19
s,r = req('POST','/api/foes/fight',{'table':T,'fight':mine,'v':nv,'src':'new1abc'},t)
check('a new fight at the table, saved on its own version, gets nothing from the old fight\'s notes', s==200 and all(c['hp']==(19 if c['id']=='gobc3' else 20) and c['cond']==[] and c['name'].startswith('Goblin') for c in r['fight']['copies']) and 'merged' not in r, r)

# two screens roll initiative at the same moment, one a row for each enemy, the other a row for the group: each save keeps
# the other's links between rows and enemies (26 Dec 2026); a New fight on one takes the links away, also from an older save
s,g = req('GET','/api/foes/fight?table='+T,tok=t); v0 = g['v']; a, b2 = clone(g['fight']), clone(g['fight'])
a['init'] = {'goblin 1':['gobc1'],'both':['gobc1']}; b2['init'] = {'goblin ×2 (hidden)':['gobc1','gobc2'],'both':['gobc2']}
req('POST','/api/foes/fight',{'table':T,'fight':a,'v':v0,'src':'lap1abc'},t); s,r = req('POST','/api/foes/fight',{'table':T,'fight':b2,'v':v0,'src':'tab1abc'},t)
BOTH = {'goblin 1':['gobc1'],'goblin ×2 (hidden)':['gobc1','gobc2'],'both':['gobc1','gobc2']}
norm = lambda i: {k: sorted(x) for k, x in (i or {}).items()}
check('two screens link rows to enemies at once: both screens\' links stay, merged: true', s==200 and norm(r['fight'].get('init'))==BOTH and r.get('merged') is True, r)
# …and eight times in the very same instant
import threading
lost = []
for k in range(8):
    s,g = req('GET','/api/foes/fight?table='+T,tok=t); f0 = clone(g['fight']); f0['init'] = {}; s,g = req('POST','/api/foes/fight',{'table':T,'fight':f0,'v':g['v'],'src':'set1abc'},t)
    one, two = clone(g['fight']), clone(g['fight']); one['init'] = {'goblin 1':['gobc1'],'both':['gobc1']}; two['init'] = {'goblin ×2 (hidden)':['gobc1','gobc2'],'both':['gobc2']}
    th = [threading.Thread(target=req, args=('POST','/api/foes/fight',{'table':T,'fight':x,'v':g['v'],'src':n},t)) for x, n in ((one,'lap%dabc'%k),(two,'tab%dabc'%k))]; [x.start() for x in th]; [x.join() for x in th]
    s,r = req('GET','/api/foes/fight?table='+T,tok=t)
    if norm(r['fight'].get('init')) != BOTH: lost.append(r['fight'].get('init'))
check('…in the very same instant, eight times: no link lost', not lost, lost)
v1 = r['v']; stale = clone(r['fight']); stale['copies'] = [c for c in stale['copies'] if c['id']!='gobc2']; stale['num'] = {'gob1':2}
nf = clone(r['fight']); nf['init'] = {}; req('POST','/api/foes/fight',{'table':T,'fight':nf,'v':v1,'src':'lap1abc'},t)
s,r = req('POST','/api/foes/fight',{'table':T,'fight':stale,'v':v1,'src':'tab1abc'},t)
check('…a New fight on one screen: an older save from the other brings back only rows it changed itself', s==200 and 'goblin 1' not in r['fight']['init'] and cp(r['fight'],'gobc2') is None, r)

# a stranger's src can't reach another table's notes: a second DM's stale save at its own table merges only its own
t2, _ = user('fst2')
s,m = req('POST','/api/tables',{'name':'Other table','dm':True},t2); T2 = m['table']['id']
s,r = req('POST','/api/foes/fight',{'table':T2,'fight':START},t2)
s,r = req('POST','/api/foes/fight',{'table':T2,'fight':START,'v':0},t2)
check('another DM\'s table: a save on version 0 lays nothing from this table', s==200 and all(c['hp']==20 and c['cond']==[] for c in r['fight']['copies']) and 'merged' not in r, r)

# #1181: hits and the DM's saves in the same instant. A new DM and table every 100 rounds (120 fight saves a minute an account)
from screenjoin import screen_join
def at_once(*fs):
    go, out = threading.Barrier(len(fs)), [None] * len(fs)
    def run(i): go.wait(); out[i] = fs[i]()
    th = [threading.Thread(target=run, args=(i,)) for i in range(len(fs))]; [x.start() for x in th]; [x.join() for x in th]; return out
BIG = {'types':{'gob1':gob},'copies':[{'id':i,'t':'gob1','name':i,'max':9999,'hp':9999,'cond':[]} for i in ('gobc1','gobc2')],'num':{'gob1':2},'init':{},'lair':False}
HITS, lost, bad, rounds, made = int(os.environ.get('HITS', '200')), 0, [], 0, []
while rounds < HITS:
    k = len(made); d, _ = user('fsh%d' % k); m = req('POST','/api/tables',{'name':'Hits','dm':True},d)[1]['table']['id']; made.append((d, m))
    v = req('POST','/api/foes/fight',{'table':m,'fight':BIG},d)[1]['v']; req('POST','/api/board/open',{'table':m},d)
    req('POST','/api/board/layout',{'table':m,'place':[{'k':'f','id':'gobc1','x':1,'y':1,'sz':1,'sp':6}]},d)
    g = [screen_join(req, SU, {'code':req('POST','/api/board/link',{'table':m},d)[1]['code']})[1]['token'] for _ in range(1)]
    hp, fight = 9999, req('GET','/api/foes/fight?table='+m,tok=d)[1]['fight']
    for n in range(min(100, HITS - rounds)):
        f = clone(fight); cp(f,'gobc2')['hp'] = 9998 if cp(f,'gobc2')['hp'] == 9999 else 9999; wait = random.random() * .008
        def save(): time.sleep(wait); return req('POST','/api/foes/fight',{'table':m,'fight':f,'v':v,'src':'lap%dabc' % k},d)
        a, b = at_once(lambda: req('POST','/api/board/foehp',{'table':m,'id':'gobc1','delta':1},g[0]), save)
        x = req('GET','/api/foes/fight?table='+m,tok=d)[1]; fight, v, now = x['fight'], x['v'], cp(x['fight'],'gobc1')['hp']; rounds += 1
        if a[0] != 200 or b[0] != 200: bad.append([a, b[0]])
        elif now != hp - 1: lost += 1
        hp = now
check('%d hits in the same instant as a DM save: none lost, none counted twice' % rounds, not lost and not bad, [lost, bad[:3]])
for tk, tb in made: req('POST','/api/tables/delete',{'table':tb},tk)

for tk, tb in [(t, T), (t2, T2)]: req('POST','/api/tables/delete',{'table':tb},tk)
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
