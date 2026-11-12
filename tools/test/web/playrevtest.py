# Server test: the tracker's version number (play.rev, #29; pb_migrations/1763800000_play_rev.js, playRevSave in
# pb_hooks/ddb_utils.js). Why: two phones saving the same tracker in the same second used to write over each other. Pins:
# a new record starts at 0 whatever the request says; each accepted save adds 1; a save on the rev it read wins once and
# the second one on that rev is refused with 409; a rev in the body never sets the stored value; an older page (no rev)
# is still accepted and still moves rev on; a bad rev is refused; and many truly parallel saves on one rev let exactly
# one through each round (the check and the write are one locked step). Also: two first-ever creates for one character:
# one is refused (unique character), so the page can find the record and continue as an update.
# Uses the saved D&D Beyond answers for Corwin (900000001) and Pip (900000002). Own accounts (prv*): runs on the same fresh database as the
# other server tests.
# Run: python3 tools/test/web/playrevtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import json, urllib.request, urllib.error, sys, threading
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=20) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
# Accounts are made by the superuser: the API refuses sign-up requests since #45 (the test superuser from tools/devserver.sh).
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
# Signs up <n>@example.test and signs in: (token, user id).
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, _su())
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got)[:300]))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
mk = lambda tok, owner, ddb=900000001: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'pack':'bare','data':{'id':900000001},'visibility':'private'},tok)[1]
P = '/api/collections/play/records'
get = lambda rid, tok: req('GET', P+'/'+rid, tok=tok)[1]
patch = lambda rid, body, tok: req('PATCH', P+'/'+rid, body, tok)

(ta,ia),(tb,ib) = user('prva'), user('prvb')
A = mk(ta, ia)
s, r = req('POST', P, {'character':A['id'],'state':{'hp':10},'rev':41}, ta)
check('a new tracker starts at rev 0, whatever the request says', s == 200 and r.get('rev') == 0, [s, r])
rid = r['id']
s, r = patch(rid, {'state':{'hp':9},'rev':0}, ta)
check('a save on the rev it read is stored, and rev goes to 1', s == 200 and r.get('rev') == 1 and r['state']['hp'] == 9, [s, r])
s, r = patch(rid, {'state':{'hp':1},'rev':0}, ta)
check('a second save on that same rev (0) is refused with 409', s == 409, [s, r])
check('…and the stored tracker is the first one, rev 1', get(rid, ta).get('rev') == 1 and get(rid, ta)['state']['hp'] == 9, get(rid, ta))
s, r = patch(rid, {'state':{'hp':8},'rev':1}, ta)
check('re-read, merged and sent again on rev 1: stored, rev 2', s == 200 and r.get('rev') == 2, [s, r])
s, r = patch(rid, {'state':{'hp':7}}, ta)
check('an older page (no rev): accepted as before, and rev still goes up (3)', s == 200 and r.get('rev') == 3 and r['state']['hp'] == 7, [s, r])
s, r = patch(rid, {'state':{'hp':6},'rev':3}, ta)
check('the next save on rev 3: stored, rev 4', s == 200 and r.get('rev') == 4, [s, r])
s, r = patch(rid, {'rev':999}, ta)
check('a rev in the body never sets the stored value (999 → refused, stays 4)', s == 409 and get(rid, ta).get('rev') == 4, [s, get(rid, ta)])
# (PocketBase casts a body value to the field's type first: null or 'x' arrive as 0, a stale rev here, refused too)
for bad in [-1, 1.5]:
    s, r = patch(rid, {'state':{'hp':5},'rev':bad}, ta)
    check('a bad rev (%r) is refused, nothing stored' % (bad,), s == 400 and get(rid, ta).get('rev') == 4, [s, r])
s, r = patch(rid, {'state':{'hp':5},'rev':4}, SU)
check('the dashboard (superuser) goes through the same check: rev 5', s == 200 and r.get('rev') == 5, [s, r])
s, r = patch(rid, {'state':{'hp':4},'rev':5}, tb)
check('another player still can\'t save it (rev or not)', s in (403, 404) and get(rid, ta).get('rev') == 5, [s, r])

# Parallel: N saves on the same rev, released at once, 12 rounds. Each round exactly one wins; rev = rounds won.
N, ROUNDS, base = 6, 12, get(rid, ta)['rev']
bad_rounds = []
for rnd in range(ROUNDS):
    cur, res, go = get(rid, ta)['rev'], [None]*N, threading.Barrier(N)
    def one(i):
        go.wait(); res[i] = patch(rid, {'state':{'hp':100+rnd,'who':i},'rev':cur}, ta)[0]
    th = [threading.Thread(target=one, args=(i,)) for i in range(N)]
    [t.start() for t in th]; [t.join() for t in th]
    if sorted(res) != [200] + [409]*(N-1): bad_rounds.append(res)
end = get(rid, ta)
check('%d saves on one rev at the same moment, %d rounds: exactly one wins each round' % (N, ROUNDS), not bad_rounds, bad_rounds)
check('…and rev went up by exactly one per round (%d)' % ROUNDS, end['rev'] == base + ROUNDS and end['state']['hp'] == 100 + ROUNDS - 1, end)

# Two first-ever creates for one character at the same moment: one is stored, the other refused (unique character),
# so the page finds the record and goes on as a versioned update (web/sheet-boot.js play.set).
C = mk(ta, ia, 900000002); res = [None, None]; go = threading.Barrier(2)
def mkplay(i):
    go.wait(); res[i] = req('POST', P, {'character':C['id'],'state':{'n':i}}, ta)
th = [threading.Thread(target=mkplay, args=(i,)) for i in range(2)]; [t.start() for t in th]; [t.join() for t in th]
check('two first-ever creates at once: one stored, one refused', sorted(x[0] for x in res) == [200, 400], [x[0] for x in res])
s, lst = req('GET', P+'?filter='+urllib.request.quote("character='%s'" % C['id']), tok=ta)
check('…and there is one tracker for that character, rev 0', s == 200 and lst['totalItems'] == 1 and lst['items'][0]['rev'] == 0, lst)
sys.exit(0 if ok else 1)
