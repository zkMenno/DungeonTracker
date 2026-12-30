# Server test for job #87 (from the overnight sweep #70): a DM's seat follows a still-valid proof, one account can't
# flood saves, and GET /api/tables answers the same in three queries instead of four per table.
#   1. DM proof: the DM check takes the code only (30 Dec 2026). A DM stored as "account" (from before that day) loses the
#      seat at the nightly re-check once a newer proof by another account un-verifies their character; a DM proven by code keeps it without a character; an older DM (no dm_how stored)
#      who owns such a character is stored as "account"; /api/dm/leave clears what endDm clears.
#      The DM check counts against the account's 40 D&D Beyond reads in 10 minutes (#400).
#   2. Save limits per account: play 150 a minute, characters 200, notes 120 (pb_hooks/_limits.pb.js), and the per-IP
#      labels play:update and notes:update are set (migration 1763900000).
#   3. The table list: 50 code tables with 3 players each come back whole (members sorted by name, the right feeds, the
#      DM feed only for its DM), and the time it takes is printed (TIME line: before/after number for #87).
# Stands in for D&D Beyond with saved answers it writes into DDB_FIXTURES (invented characters 900000095-96 in the
# invented campaign Proof Hollow 900200095, DM account 900100095), removed at the end.
# Run: python3 tools/test/web/dmprooftest.py [server URL] (a server started with DDB_FIXTURES: tools/devserver.sh reset
# fixtures), or via bash tools/test.sh. Prints PASS/FAIL per check, exits 1 if any failed.
import json, os, sys, copy, time, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone, timedelta
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, user, check, all_ok   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
ago = lambda days: (datetime.now(timezone.utc) - timedelta(days=days)).strftime('%Y-%m-%d %H:%M:%S.000Z')
CAMP, DMU = 900200095, 900100095
base = json.load(open(os.path.join(D, '900000001.json')))
# a saved D&D Beyond answer: character cid in Proof Hollow, on D&D Beyond account `owner`
def answer(cid, name, owner):
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = owner
    d['campaign'] = dict(d['campaign'] or {}, id=CAMP, name='Proof Hollow', dmUserId=DMU, description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
IDS = (900000095, 900000096)
def tidy():
    for cid in IDS:
        f = os.path.join(D, '%d.json' % cid)
        if os.path.exists(f): os.remove(f)
run = lambda: req('POST','/api/crons/access-recheck',{},SU)[0]
def until(fn, secs=40):
    end = time.time() + secs
    while time.time() < end:
        v = fn()
        if v: return v
        time.sleep(0.5)
    return fn()
mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'party'},tok)[1]
tbl = lambda tid: req('GET','/api/collections/tables/records/'+tid,tok=SU)[1]
try:
    # ── 1. DM proof ──────────────────────────────────────────────────────────────────────────────────────────────
    answer(900000095, 'Vell the Keeper', DMU)       # the DM's own character, on the campaign's DM account
    answer(900000096, 'Pip Reedwhistle', 900100096)  # a player
    (td1,d1),(td2,d2),(tp,pl),(td3,d3) = user('proof-dm1'), user('proof-dm2'), user('proof-player'), user('proof-dm3')
    v1, pip = mk(td1,d1,900000095), mk(tp,pl,900000096)
    req('PATCH','/api/collections/characters/records/'+v1['id'],{'verified':True,'ddb_user':DMU},SU)
    req('PATCH','/api/collections/characters/records/'+pip['id'],{'verified':True,'ddb_user':900100096},SU)
    s,tb = req('GET','/api/collections/tables/records?filter='+urllib.parse.quote("kind='campaign' && campaign='%d'" % CAMP),tok=SU)
    T = (tb.get('items') or [{}])[0]; tid = T.get('id','')
    check('Proof Hollow has its campaign table', tid)
    # the DM check takes the code only
    s,x = req('POST','/api/dm/check',{'campaign':str(CAMP)},td1)
    check('no code asked for: not the DM, and nothing is read', s==200 and x.get('dm') is False and x.get('claim')=='gone' and tbl(tid).get('dm')=='', [s,x,tbl(tid).get('dm')])
    req('PATCH','/api/collections/tables/records/'+tid,{'dm':d3,'dm_ddb_user':DMU,'dm_how':'code','dm_checked':ago(0)},SU)
    s,f = req('POST','/api/foes/fight',{'table':tid,'fight':{'types':{},'num':{},'init':{},'lair':False,'copies':[]}},td3)
    s,x = req('POST','/api/dm/check',{'campaign':str(CAMP)},td1)
    s2,c = req('POST','/api/dm/claim',{'campaign':str(CAMP)},td1)
    s3,y = req('POST','/api/dm/check',{'campaign':str(CAMP)},td1)
    check('…the same at a table with a DM, also with a code that isn\'t in the description', s==200 and x.get('dm') is False and s2==200 and s3==200 and y.get('dm') is False and y.get('claim')=='yours' and tbl(tid).get('dm')==d3, [s,x,s2,s3,y,tbl(tid).get('dm')])
    s,g = req('GET','/api/foes/fight?table='+tid,tok=td3)
    check('…who keeps the fight', f.get('v') and s==200 and (g or {}).get('fight') is not None and g.get('v')==f.get('v'), [f,s,g])
    # a seat from before 30 Dec 2026, proven "by account"
    req('PATCH','/api/collections/tables/records/'+tid,{'dm':d1,'dm_ddb_user':DMU,'dm_how':'account','dm_checked':ago(1)},SU)
    # a newer proof of that character by another account: theirs is verified, the first one's un-verified
    v2 = mk(td2,d2,900000095)
    s,c = req('POST','/api/claim/'+v2['id'],{},td2); code = (c or {}).get('code','')
    a = json.load(open(os.path.join(D,'900000095.json'))); a['data']['notes'] = dict(a['data'].get('notes') or {}, otherNotes='claim '+code)
    json.dump(a, open(os.path.join(D,'900000095.json'),'w'))
    s,x = req('POST','/api/claim/'+v2['id']+'/check',{},td2)
    check('another account proves the same character (newest proof wins)', s==200 and x.get('verified'), [s,x])
    s,x = req('GET','/api/collections/characters/records/'+v1['id'],tok=SU)
    check('…so the first account\'s character is no longer verified', s==200 and x.get('verified') is False, x.get('verified'))
    req('PATCH','/api/collections/tables/records/'+tid,{'dm_checked':ago(15)},SU)
    check('the re-check runs (superuser, now)', run()==204)
    until(lambda: tbl(tid).get('dm')=='' or tbl(tid).get('dm_checked','')[:10]==ago(0)[:10])
    x = tbl(tid)
    check('the first account loses the DM seat: its proof moved to someone else', x.get('dm')=='' and x.get('dm_how')=='' and not x.get('dm_ddb_user'), [x.get('dm'), x.get('dm_how'), x.get('dm_ddb_user')])
    # a DM proven by code (no character needed) keeps the seat
    req('PATCH','/api/collections/tables/records/'+tid,{'dm':d3,'dm_ddb_user':DMU,'dm_how':'code','dm_checked':ago(15)},SU)
    run(); until(lambda: tbl(tid).get('dm_checked','')[:10]==ago(0)[:10] or tbl(tid).get('dm')=='')
    x = tbl(tid)
    check('a DM proven by code, with no character, keeps the seat (proven again)', x.get('dm')==d3 and x.get('dm_how')=='code' and x.get('dm_checked','')[:10]==ago(0)[:10], [x.get('dm'), x.get('dm_how'), x.get('dm_checked')])
    # an older DM (from before dm_how): owning the verified character makes it "account" from now on
    req('PATCH','/api/collections/tables/records/'+tid,{'dm':d2,'dm_ddb_user':DMU,'dm_how':'','dm_checked':ago(15)},SU)
    run(); until(lambda: tbl(tid).get('dm_checked','')[:10]==ago(0)[:10] or tbl(tid).get('dm')=='')
    x = tbl(tid)
    check('an older DM who owns the verified character keeps the seat, now stored as "account"', x.get('dm')==d2 and x.get('dm_how')=='account', [x.get('dm'), x.get('dm_how')])
    s,x = req('POST','/api/dm/leave',{'table':tid},td2)
    if s==429: time.sleep(61); s,x = req('POST','/api/dm/leave',{'table':tid},td2)   # the per-IP limit, used up by the tests before this one in the full suite (all from 127.0.0.1)
    x2 = tbl(tid)
    check('stepping down clears the DM\'s D&D Beyond account, proof and date, as the re-check does', s==200 and x2.get('dm')=='' and not x2.get('dm_ddb_user') and x2.get('dm_how')=='' and x2.get('dm_checked')=='', [s, x2.get('dm_ddb_user'), x2.get('dm_how'), x2.get('dm_checked')])

    # the DM check reads D&D Beyond, so it counts against the account's allowance like every other read (#400): an
    # account that used up its 40 reads in 10 minutes gets "slow down", not another fetch
    tl, ul = user('proof-limit')
    lim = mk(tl, ul, 900000096)
    req('PATCH','/api/collections/characters/records/'+lim['id'],{'verified':True,'ddb_user':900100097},SU)
    s,x = req('POST','/api/dm/claim',{'campaign':str(CAMP)},tl)
    check('…a waiting code (without one the check reads nothing)', s==200 and x.get('code','').startswith('DM-'), [s,x])
    for _ in range(45):
        if req('GET','/api/ddb/900000096',tok=tl)[0] == 429: break
    s,x = req('POST','/api/dm/check',{'campaign':str(CAMP)},tl)
    check('the DM check counts against the account\'s D&D Beyond reads: past 40, "slow down" instead of a fetch', s==429 and 'slow down' in json.dumps(x), [s,x])

    # ── 2. Save limits per account ───────────────────────────────────────────────────────────────────────────────
    (ts,us) = user('proof-saver')
    ch = mk(ts,us,900000001)   # any sheet: the saved answer 900000001
    s,p = req('POST','/api/collections/play/records',{'character':ch['id'],'state':{'hp':10}},ts)
    s,n = req('POST','/api/collections/notes/records',{'character':ch['id'],'author':us,'scope':'own','text':'first','at':1},ts)
    check('a tracker and a note to save', p.get('id') and (n or {}).get('id'), [p, n])
    def burst(path, body, k):
        codes = [req('PATCH', path, body(i), ts)[0] for i in range(k)]
        return codes.count(200), codes.count(429)
    good, bad = burst('/api/collections/play/records/'+p['id'], lambda i: {'state':{'hp':i}}, 155)
    check('tracker saves: 150 in a minute go through, the rest of the minute gets 429', good==150 and bad==5, [good, bad])
    st_ = req('GET','/api/collections/play/records/'+p['id'],tok=ts)[1].get('state',{})
    check('…and a refused save changes nothing (the tracker holds the 150th save)', st_.get('hp')==149, st_)
    good, bad = burst('/api/collections/characters/records/'+ch['id'], lambda i: {'sort':i}, 205)
    check('character saves: 200 in a minute (a few reorders of 50), then 429', good==200 and bad==5, [good, bad])
    srt = req('GET','/api/collections/characters/records/'+ch['id'],tok=ts)[1].get('sort')
    check('…and a refused save changes nothing', srt==199, srt)
    good, bad = burst('/api/collections/notes/records/'+(n or {}).get('id',''), lambda i: {'text':'note %d' % i}, 125)
    check('note saves: 120 in a minute, then 429', good==120 and bad==5, [good, bad])
    tx_ = req('GET','/api/collections/notes/records/'+(n or {}).get('id',''),tok=ts)[1].get('text')
    check('…and a refused save changes nothing', tx_=='note 119', tx_)
    (to,uo) = user('proof-other'); ch2 = mk(to,uo,900000001)
    s,_ = req('PATCH','/api/collections/characters/records/'+ch2['id'],{'sort':1},to)
    check('…counted per account: another player on the same address still saves', s==200, s)
    s,st = req('GET','/api/settings',tok=SU)
    rules = {r['label']: r['maxRequests'] for r in st['rateLimits']['rules']}
    check('per-IP limits for play:update and notes:update are set (a club Wi-Fi still fits)', rules.get('play:update')==1500 and rules.get('notes:update')==600, rules)

    # ── 3. The table list ────────────────────────────────────────────────────────────────────────────────────────
    (tl,ul) = user('proof-lister'); me = mk(tl,ul,900000001)
    seats = []
    for k, nm in enumerate(('Zed Ashfall','Ana Brook')):
        t_, u_ = user('proof-seat%d' % k); c_ = mk(t_,u_,900000001); seats.append((c_['id'], u_, nm))
    made = []
    for i in range(50):
        s,t = req('POST','/api/collections/tables/records',{'kind':'code','name':'Proof table %02d' % i,'code':'TBL-PRF%05d' % i,'creator':ul,'dm':ul if i % 2 == 0 else ''},SU)
        if s != 200: check('make test table %d' % i, False, t); break
        fd = {}
        for a in ('table','dm'): fd[a] = req('POST','/api/collections/roll_feeds/records',{'table':t['id'],'audience':a,'rolls':[]},SU)[1].get('id')
        for cid, uid, nm in [(me['id'], ul, 'Mid Wren')] + seats:
            req('POST','/api/collections/memberships/records',{'table':t['id'],'character':cid,'user':uid,'name':nm},SU)
        made.append((t['id'], fd, i % 2 == 0))
    t0 = time.time(); s,x = req('GET','/api/tables',tok=tl); ms = (time.time()-t0)*1000
    for _ in range(4): t0 = time.time(); req('GET','/api/tables',tok=tl); ms = min(ms, (time.time()-t0)*1000)
    got = {t['id']: t for t in (x or {}).get('tables',[])}
    check('the list has all 50 tables', s==200 and all(tid in got for tid,_,_ in made), [s, len(got)])
    check('…each with its three players, sorted by name', all([m['name'] for m in got.get(tid,{}).get('members',[])]==['Ana Brook','Mid Wren','Zed Ashfall'] for tid,_,_ in made),
          got.get(made[0][0],{}).get('members') if made else None)
    check('…its own table feed', all(got.get(tid,{}).get('feed')==fd['table'] for tid,fd,_ in made))
    check('…and the DM feed only where this player is the DM', all(got.get(tid,{}).get('dm_feed')==(fd['dm'] if dm else '') and got.get(tid,{}).get('dm')==dm for tid,fd,dm in made))
    print('TIME GET /api/tables, 50 tables of 3: %.0f ms (best of 5)' % ms)
finally:
    tidy()
sys.exit(0 if all_ok() else 1)
