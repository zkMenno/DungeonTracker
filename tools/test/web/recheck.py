# Server test of the nightly access re-check (table_utils.js recheckAccess, job #43): party and table access, and DM
# status, follow D&D Beyond over time, from the server's own fetch. Runs the job now through PocketBase's own
# POST /api/crons/access-recheck (superuser) instead of waiting for night, and stands in for D&D Beyond by writing
# answers into the saved-answers folder the server reads (DDB_FIXTURES, default tools/test/fixtures/ddb): three invented
# characters 900000091-93 in the invented campaign Recheck Hollow (900200091, DM account 900100091). Those three files
# are made here and removed at the end (.gitignore keeps them out of git if a run is cut short).
# Run: python3 tools/test/web/recheck.py [server URL], or via bash tools/test.sh. Needs a server started with
# DDB_FIXTURES set (tools/devserver.sh reset fixtures). Prints PASS/FAIL per check, exits 1 if any failed.
import json, os, sys, copy, time, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone, timedelta
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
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
def user(n):
    req('POST', '/api/collections/users/records', {'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, _su())
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, detail=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+json.dumps(detail)))
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
ago = lambda days: (datetime.now(timezone.utc) - timedelta(days=days)).strftime('%Y-%m-%d %H:%M:%S.000Z')
CAMP, DMU = 900200091, 900100091
base = json.load(open(os.path.join(D, '900000001.json')))
# One saved D&D Beyond answer: character id, name, in Recheck Hollow (or no campaign), with the campaign's DM account.
def answer(cid, name, camp=True, dm=DMU):
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=CAMP, name='Recheck Hollow', dmUserId=dm, description='', characters=[]) if camp else None
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
gone = lambda cid: os.path.exists(os.path.join(D, '%d.json' % cid)) and os.remove(os.path.join(D, '%d.json' % cid))
# PocketBase runs a cron started over the API in the background: each run is followed by a wait for what it should
# change (until), or a fixed wait where it should change nothing. A run pauses 1 s between D&D Beyond reads.
run = lambda: req('POST','/api/crons/access-recheck',{},SU)[0]
def until(fn, secs=30):
    end = time.time() + secs
    while time.time() < end:
        v = fn()
        if v: return v
        time.sleep(0.5)
    return fn()
camp_of = lambda c: req('GET','/api/collections/characters/records/'+c['id'],tok=SU)[1].get('campaign')
try:
    for cid, n in ((900000091,'Mara Shiftwell'),(900000092,'Tobin Stayfast'),(900000093,'Wisp Faderow')): answer(cid, n)
    (t1,i1),(t2,i2),(t3,i3) = user('recheck-mara'), user('recheck-tobin'), user('recheck-wisp')
    mk = lambda tok, owner, ddb: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':owner,'data':{'id':ddb},'visibility':'party'},tok)[1]
    mara, tobin, wisp = mk(t1,i1,900000091), mk(t2,i2,900000092), mk(t3,i3,900000093)
    check('three characters in Recheck Hollow, campaign from D&D Beyond', all(c.get('campaign')==str(CAMP) for c in (mara,tobin,wisp)), [c.get('campaign') for c in (mara,tobin,wisp)])
    for c in (mara,tobin,wisp): req('PATCH','/api/collections/characters/records/'+c['id'],{'verified':True},SU)
    s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=SU)
    check('the server keeps when it last read the campaign (hidden, set on add)', s==200 and x.get('checked'), x.get('checked'))
    s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=t1); check('…and never sends it to the player', s==200 and 'checked' not in x)
    s,_ = req('PATCH','/api/collections/characters/records/'+mara['id'],{'checked':ago(1)},t1)
    s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=SU); check('…nor lets the player set it', x.get('checked','')[:10] != ago(1)[:10])
    s,x = req('GET','/api/collections/characters/records/'+tobin['id'],tok=t1); check('before: Mara reads Tobin\'s party sheet', s==200)
    s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=t2); check('before: Tobin reads Mara\'s party sheet', s==200)
    s,tb = req('GET','/api/collections/tables/records?filter='+urllib.parse.quote("kind='campaign' && campaign='%d'" % CAMP),tok=SU)
    T = (tb.get('items') or [{}])[0]; check('Recheck Hollow has its campaign table', T.get('id'))
    # the table's DM, as /api/dm/check would leave it (proven on D&D Beyond account 900100091), last proven 15 days ago
    # nothing due yet: a run reads nobody
    run(); time.sleep(4); s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=SU); check('a fresh character is left alone by the run', s==200 and x['campaign']==str(CAMP))
    req('PATCH','/api/collections/tables/records/'+T.get('id',''),{'dm':i3,'dm_ddb_user':DMU,'dm_checked':ago(15)},SU)
    # 15 days on: Mara left the campaign on D&D Beyond, Tobin didn't, Wisp's sheet went private (no answer)
    for c in (mara,tobin): req('PATCH','/api/collections/characters/records/'+c['id'],{'checked':ago(15)},SU)
    req('PATCH','/api/collections/characters/records/'+wisp['id'],{'checked':ago(20)},SU)
    answer(900000091, 'Mara Shiftwell', camp=False); gone(900000093)
    check('the re-check runs (superuser, now)', run()==204)
    until(lambda: req('GET','/api/collections/tables/records/'+T.get('id',''),tok=SU)[1].get('dm_checked','')[:10]==ago(0)[:10], 60)   # the DMs come last
    s,x = req('GET','/api/collections/characters/records/'+mara['id'],tok=SU); check('Mara\'s campaign now follows D&D Beyond (none)', x.get('campaign')=='', x.get('campaign'))
    s,x = req('GET','/api/collections/characters/records/'+tobin['id'],tok=t1); check('…so Mara can\'t read Tobin\'s party sheet any more', s==404)
    s,l = req('GET','/api/collections/notes/records?filter='+urllib.parse.quote("scope='party' && campaign='%d'" % CAMP),tok=t1); check('…nor the party log', s==200 and l['items']==[])
    s,x = req('GET','/api/tables?character='+mara['id'],tok=t1); check('…and she is at no campaign table', s==200 and not any(t['id']==T.get('id') for t in x.get('tables',[])), x)
    s,x = req('GET','/api/collections/characters/records/'+tobin['id'],tok=SU); check('Tobin, unchanged, is read again (clock restarted)', x.get('campaign')==str(CAMP) and x.get('checked','')[:10]==ago(0)[:10], x.get('checked'))
    s,x = req('GET','/api/collections/characters/records/'+wisp['id'],tok=t2); check('…and keeps reading the party (Wisp, unreadable for 20 days, is still there)', s==200)
    s,x = req('GET','/api/collections/tables/records/'+T.get('id',''),tok=SU); check('the DM, still named by D&D Beyond, keeps the seat (proven again)', x.get('dm')==i3 and x.get('dm_checked','')[:10]==ago(0)[:10], [x.get('dm'), x.get('dm_checked')])
    # 30 days without a good read: Wisp leaves the party
    req('PATCH','/api/collections/characters/records/'+wisp['id'],{'checked':ago(30)},SU); run(); until(lambda: camp_of(wisp)=='')
    s,x = req('GET','/api/collections/characters/records/'+wisp['id'],tok=SU); check('an unreadable sheet 28+ days past its last good read leaves the party', x.get('campaign')=='', x.get('campaign'))
    s,x = req('GET','/api/collections/characters/records/'+wisp['id'],tok=t2); check('…so Tobin no longer reads it', s==404)
    s,x = req('GET','/api/collections/characters/records/'+tobin['id'],tok=t2); check('…while Tobin\'s own sheet is untouched', s==200 and 'data' in x)
    # the campaign changes hands on D&D Beyond: the DM's seat ends at the next due re-check
    answer(900000092, 'Tobin Stayfast', dm=900100099)
    req('PATCH','/api/collections/tables/records/'+T.get('id',''),{'dm_checked':ago(15)},SU); run()
    until(lambda: req('GET','/api/collections/tables/records/'+T.get('id',''),tok=SU)[1].get('dm')=='')
    s,x = req('GET','/api/collections/tables/records/'+T.get('id',''),tok=SU); check('a DM D&D Beyond no longer names loses the seat', x.get('dm')=='' and not x.get('dm_ddb_user'), [x.get('dm'), x.get('dm_ddb_user')])
    # a returning player: Mara joins Recheck Hollow again on D&D Beyond and pulls
    answer(900000091, 'Mara Shiftwell')
    req('GET','/api/ddb/900000091',tok=t1)   # ☰ Pull reads the sheet through the server first, as the browser does
    s,x = req('PATCH','/api/collections/characters/records/'+mara['id'],{'data':{'id':900000091,'n':1}},t1)
    s2,y = req('GET','/api/collections/characters/records/'+tobin['id'],tok=t1); check('pulling again after rejoining puts her back in the party', s==200 and x.get('campaign')==str(CAMP) and s2==200)
    # #390, D&D Beyond changing its answer's shape (still 200): a campaign without dmUserId, or a sheet without its
    # id, must change no table and no character. The server logs each answer it skipped.
    # (the server keeps warnings only: the run's drift stop is one, "... in an unknown shape ...")
    def drift_said(after, what):
        s,l = req('GET','/api/logs?perPage=5&sort=-created&filter='+urllib.parse.quote("message~'%s' && created > '%s'" % (what, after)),tok=SU)
        return bool((l or {}).get('items'))
    def drift(cid, name, what):
        a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name
        d['campaign'] = dict(d['campaign'], id=CAMP, name='Recheck Hollow', dmUserId=DMU, description='', characters=[])
        if what == 'dm': del d['campaign']['dmUserId']
        else: d['characterId'] = d.pop('id')   # a renamed field: the answer no longer says whose sheet it is
        json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
    fight = {'since': int(time.time()*1000), 'at': int(time.time()*1000), 'order': [], 'i': 0, 'round': 1}
    req('PATCH','/api/collections/tables/records/'+T.get('id',''),{'dm':i3,'dm_ddb_user':DMU,'dm_how':'account','dm_checked':ago(15),'turns':fight},SU)
    for cid, n in ((900000091,'Mara Shiftwell'),(900000092,'Tobin Stayfast')): drift(cid, n, 'dm')
    t0 = ago(0); run(); r = until(lambda: drift_said(t0, 'campaign answer in an unknown shape'), 60)
    s,x = req('GET','/api/collections/tables/records/'+T.get('id',''),tok=SU)
    check('#390: a campaign answer without dmUserId is skipped (logged)', r)
    check('…and changes no table: the DM, the proof\'s date and the fight stay', x.get('dm')==i3 and x.get('dm_ddb_user')==DMU and x.get('dm_checked','')[:10]==ago(15)[:10] and (x.get('turns') or {}).get('since')==fight['since'],
        [x.get('dm'), x.get('dm_ddb_user'), x.get('dm_checked'), x.get('turns')])
    for c in (mara,tobin): req('PATCH','/api/collections/characters/records/'+c['id'],{'checked':ago(15)},SU)
    for cid, n in ((900000091,'Mara Shiftwell'),(900000092,'Tobin Stayfast')): drift(cid, n, 'char')
    t0 = ago(0); run(); r = until(lambda: drift_said(t0, 'D&D Beyond answer in an unknown shape'), 60)
    check('#390: a sheet answer without its id is skipped (logged)', r)
    check('…and no character leaves the party', camp_of(mara)==str(CAMP) and camp_of(tobin)==str(CAMP), [camp_of(mara), camp_of(tobin)])
    s,x = req('GET','/api/collections/characters/records/'+tobin['id'],tok=t1); check('…so Mara still reads Tobin\'s party sheet', s==200)
    # #405 item 6: one sheet that only ever answers in an odd shape, 30 days past its last good read, while the others
    # read fine: treated as unreadable, so it leaves the party (before: skipped every night, in the party for good)
    answer(900000091, 'Mara Shiftwell'); drift(900000092, 'Tobin Stayfast', 'char')
    req('PATCH','/api/collections/characters/records/'+tobin['id'],{'checked':ago(30)},SU); req('PATCH','/api/collections/characters/records/'+mara['id'],{'checked':ago(15)},SU)
    run(); until(lambda: camp_of(tobin)=='', 60)
    check('#405: a sheet answering in an odd shape 28+ days past its last good read leaves the party', camp_of(tobin)=='', camp_of(tobin))
    check('…while Mara, read fine, stays', camp_of(mara)==str(CAMP), camp_of(mara))
finally:
    for cid in (900000091,900000092,900000093): gone(cid)
print('ALL PASS' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
