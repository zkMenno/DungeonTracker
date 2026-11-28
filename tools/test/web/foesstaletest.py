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
#   • a new fight record at the same table (a DM change) never gets the old fight's notes
# Own account (fst1), a code table it makes itself: no D&D Beyond answers.
# Run: python3 tools/test/web/foesstaletest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import json, urllib.request, urllib.error, sys
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:400]))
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

# a stranger's src can't reach another table's notes: a second DM's stale save at its own table merges only its own
t2, _ = user('fst2')
s,m = req('POST','/api/tables',{'name':'Other table','dm':True},t2); T2 = m['table']['id']
s,r = req('POST','/api/foes/fight',{'table':T2,'fight':START},t2)
s,r = req('POST','/api/foes/fight',{'table':T2,'fight':START,'v':0},t2)
check('another DM\'s table: a save on version 0 lays nothing from this table', s==200 and all(c['hp']==20 and c['cond']==[] for c in r['fight']['copies']) and 'merged' not in r, r)

for tk, tb in [(t, T), (t2, T2)]: req('POST','/api/tables/delete',{'table':tb},tk)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
