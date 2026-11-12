# API rule matrix (#121, task 1): every collection × role × action, checked against ONE table of expected answers
# (EXPECT below), so a rule change that opens (or shuts) a door fails here with the exact cell.
# Roles: owner (alice, whose sheets they are), member (bob, a verified player in the same D&D Beyond campaign), dm
# (dave, the campaign table's DM), viewer (erin, signed in, holding the link to alice's public sheet), stranger (frank,
# signed in, no link, no campaign), anon (signed out).
# Actions: list (the record shows up in a list, with the link's query where the app sends one), view (GET by id),
# create (a new record aimed at alice's things), update (a harmless change), delete. "Y" = allowed, "N" = refused.
# Deletes run last, non-owners first, so the owner's delete is the final word on each record.
# Stands in for D&D Beyond with saved answers it writes into DDB_FIXTURES (invented characters 900000121-125 in the
# invented campaign Matrix Keep 900200121, DM account 900100121), removed at the end. A superuser stands in for "the
# code was found" and for records only the server's hooks write (feeds, claims, foes, staff, the admin log).
# Run: python3 tools/test/polish/rulematrix.py [server URL] on a fresh server started with fixtures
# (bash tools/devserver.sh reset fixtures), or via bash tools/test/polish.sh. Prints the matrix (expected vs got, with
# the HTTP status), a PASS/FAIL line per cell that differs, and exits 1 if any did. --md prints it as a Markdown table.
import json, os, sys, copy, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone
args = [a for a in sys.argv[1:] if not a.startswith('--')]
B = args[0] if args else 'http://127.0.0.1:8090'
MD = '--md' in sys.argv
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
ROLES = ['owner', 'member', 'dm', 'viewer', 'stranger', 'anon']
ACTIONS = ['list', 'view', 'create', 'update', 'delete']

# ── The expected answers ────────────────────────────────────────────────────────────────────────────────────────
# One line per target: (collection, target, {action: six letters in ROLES order}). Why each line is what it is:
#   party sheet:   shared with the party, so the party and the campaign's DM read it; only the owner changes it.
#   public sheet:  anyone signed in with the link reads it; listing needs the link's handle and D&D Beyond id
#                  (a stranger without them gets nothing), a GET by its random 15-letter id is allowed by design.
#   create:        each role tries to make something in alice's name (her character, a tracker or note on her sheet,
#                  a feedback with her as author): only alice may. Signing up by request (users create) is refused for everyone since #45 (codes and outside logins make accounts).
#   hook-only collections (tables, memberships, feeds, claims, foes, staff, log, sign-ins): never written through
#                  the record API by anyone; read only by the people they belong to.
EXPECT = [
  ('users',       'alice\'s account',       dict(list='YNNNNN', view='YNNNNN', create='NNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('characters',  'party sheet',            dict(list='YYYNNN', view='YYYNNN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('characters',  'public sheet',           dict(list='YYYYNN', view='YYYYYN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('play',        'party sheet\'s tracker', dict(list='YYYNNN', view='YYYNNN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('play',        'public sheet\'s tracker',dict(list='YYYYNN', view='YYYYYN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('notes',       'story note, party sheet',dict(list='YYYNNN', view='YYYNNN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('notes',       'story note, public sheet',dict(list='YYYYNN',view='YYYYYN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('notes',       'party log note',         dict(list='YYYNNN', view='YYYNNN', create='YNNNNN', update='YNNNNN', delete='YNNNNN')),
  ('feedback',    'a feedback',             dict(list='NNNNNN', view='NNNNNN', create='YNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('tables',      'campaign table',         dict(list='YYYNNN', view='YYYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('memberships', 'bob\'s seat',            dict(list='YYYNNN', view='YYYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('roll_feeds',  'table feed',             dict(list='YYYNNN', view='YYYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('roll_feeds',  'DM feed',                dict(list='NNYNNN', view='NNYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('dm_claims',   'a DM claim',             dict(list='NNNNNN', view='NNNNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('foe_types',   'dave\'s monster',        dict(list='NNYNNN', view='NNYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('foe_fights',  'dave\'s fight',          dict(list='NNYNNN', view='NNYNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('signins',     'alice\'s sign-in',       dict(list='YNNNNN', view='YNNNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('staff',       'a staff account',        dict(list='NNNNNN', view='NNNNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
  ('admin_log',   'a log line',             dict(list='NNNNNN', view='NNNNNN', create='NNNNNN', update='NNNNNN', delete='NNNNNN')),
]
# Cells that differ from EXPECT for a reason already filed: (collection, target, action, role) → issue. They still
# print, marked "known", but don't fail the run. Empty means every difference fails.
KNOWN = {}

# ── Plumbing ────────────────────────────────────────────────────────────────────────────────────────────────────
# One JSON request: (status, parsed answer). ip: the client address, sent as Caddy would (X-Forwarded-For, the last
# entry is the client), so each role counts as its own visitor for the per-IP limits (feedback allows 5 per 10 minutes).
def req(method, path, body=None, tok=None, ip=None):
    r = urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type':'application/json', **({'Authorization':tok} if tok else {}), **({'X-Forwarded-For':ip} if ip else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or 'null')
        except ValueError: return e.code, None
def user(n):
    req('POST','/api/collections/users/records',{'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, tok=SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n})
    return d['token'], d['record']['id']
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
su = lambda m, p, b=None: req(m, p, b, SU)
CAMP, DMU = 900200121, 900100121
IDS = [900000121, 900000122, 900000123, 900000124, 900000125]
base = json.load(open(os.path.join(D, '900000001.json')))
# a saved D&D Beyond answer: character cid in Matrix Keep, on D&D Beyond account `owner`
def answer(cid, name, owner):
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = owner
    d['campaign'] = dict(d['campaign'] or {}, id=CAMP, name='Matrix Keep', dmUserId=DMU, description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
def tidy():
    for cid in IDS:
        f = os.path.join(D, '%d.json' % cid)
        if os.path.exists(f): os.remove(f)
def one(col, flt):   # the first record matching a filter, read as the superuser ({} if none)
    d = su('GET','/api/collections/%s/records?perPage=1&filter=%s' % (col, urllib.parse.quote(flt)))[1] or {}
    return (d.get('items') or [{}])[0]
now = lambda: datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S.000Z')

try:
    # ── Setup: five people, three sheets in one campaign, a DM, and one record in every collection ─────────────
    answer(900000121, 'Matrix Party', 900100122); answer(900000122, 'Matrix Member', 900100123)
    answer(900000123, 'Matrix Public', 900100122); answer(900000124, 'Matrix Spare', 900100122)
    answer(900000125, 'Matrix New', 900100122)
    T = {r: user('mx-'+r) for r in ROLES if r != 'anon'}; T['anon'] = (None, '')
    tok = {r: T[r][0] for r in ROLES}; uid = {r: T[r][1] for r in ROLES}
    mk = lambda r, ddb, vis: req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':uid[r],'pack':'bare','data':{'id':ddb},'visibility':vis},tok[r])[1]
    A, M, P, S = mk('owner',900000121,'party'), mk('member',900000122,'party'), mk('owner',900000123,'public'), mk('owner',900000124,'party')
    for c, u in ((A,900100122),(M,900100123),(P,900100122),(S,900100122)): su('PATCH','/api/collections/characters/records/'+c['id'],{'verified':True,'ddb_user':u})
    P = su('GET','/api/collections/characters/records/'+P['id'])[1]
    table = one('tables', "kind='campaign' && campaign='%d'" % CAMP)
    assert table, 'no campaign table for Matrix Keep (the verify hook should make it)'
    su('PATCH','/api/collections/tables/records/'+table['id'],{'dm':uid['dm'],'dm_ddb_user':DMU,'dm_how':'code','dm_checked':now()})
    pa = req('POST','/api/collections/play/records',{'character':A['id'],'state':{'hp':1}},tok['owner'])[1]
    pp = req('POST','/api/collections/play/records',{'character':P['id'],'state':{'hp':1}},tok['owner'])[1]
    na = req('POST','/api/collections/notes/records',{'character':A['id'],'author':uid['owner'],'scope':'own','text':'own A'},tok['owner'])[1]
    np_ = req('POST','/api/collections/notes/records',{'character':P['id'],'author':uid['owner'],'scope':'own','text':'own P'},tok['owner'])[1]
    nl = req('POST','/api/collections/notes/records',{'character':A['id'],'author':uid['owner'],'scope':'party','campaign':A.get('campaign') or str(CAMP),'text':'party'},tok['owner'])[1]
    fb = su('POST','/api/collections/feedback/records',{'kind':'bug','text':'matrix'})[1]
    seat = one('memberships', "table='%s' && user='%s'" % (table['id'], uid['member']))
    feeds = {a: one('roll_feeds', "table='%s' && audience='%s'" % (table['id'], a)) for a in ('table','dm')}
    for a in feeds:
        if not feeds[a]: feeds[a] = su('POST','/api/collections/roll_feeds/records',{'table':table['id'],'audience':a,'rolls':[]})[1]
    claim = su('POST','/api/collections/dm_claims/records',{'table':table['id'],'user':uid['dm'],'code':'DM-MATRIX'})[1]
    ftype = su('POST','/api/collections/foe_types/records',{'owner':uid['dm'],'eid':'mx01','data':{'name':'Rat'}})[1]
    fight = su('POST','/api/collections/foe_fights/records',{'table':table['id'],'dm':uid['dm'],'data':{},'v':1})[1]
    signin = one('signins', "user='%s'" % uid['owner'])
    staff = su('POST','/api/collections/staff/records',{'email':'mx-staff@example.test','role':'moderator','password':'Staff-pass-123','passwordConfirm':'Staff-pass-123'})[1]
    log = su('POST','/api/collections/admin_log/records',{'actor':'matrix','action':'test'})[1]
    setup = dict(A=A, M=M, P=P, S=S, table=table, pa=pa, pp=pp, na=na, np=np_, nl=nl, fb=fb, seat=seat, claim=claim, ftype=ftype, fight=fight, signin=signin, staff=staff, log=log, **{'feed_'+k: v for k,v in feeds.items()})
    missing = [k for k,v in setup.items() if not (v or {}).get('id')]
    if missing: print('SETUP FAILED, no record for: ' + ', '.join(missing)); [print('  ', k, json.dumps(setup[k])[:300]) for k in missing]; sys.exit(1)

    # ── What each cell does: (method, path, body) per action, per target ────────────────────────────────────────
    hq = lambda c: '&h=%s&d=%s' % (urllib.parse.quote(c.get('handle') or ''), c['ddb_id'])   # the public link's query
    def cell(col, rec, viewer_q, create_body, update_body):
        return dict(rec=rec, q=viewer_q, create=create_body, update=update_body)
    S_id = S['id']
    TARGETS = {
      ('users','alice\'s account'):        cell('users', uid['owner'], '', lambda r: {'email':'mx-new-%s@example.test' % r,'password':'Passw0rd-new','passwordConfirm':'Passw0rd-new'}, {'units':'metric'}),
      ('characters','party sheet'):        cell('characters', A['id'], '', lambda r: {'ddb_id':900000125,'owner':uid['owner'],'pack':'bare','data':{'id':900000125},'visibility':'private'}, {'units':'metric'}),
      ('characters','public sheet'):       cell('characters', P['id'], hq(P), lambda r: {'ddb_id':900000125,'owner':uid['owner'],'pack':'bare','data':{'id':900000125},'visibility':'private'}, {'units':'metric'}),
      ('play','party sheet\'s tracker'):   cell('play', pa['id'], '', lambda r: {'character':S_id,'state':{'hp':2}}, {'state':{'hp':3}}),
      ('play','public sheet\'s tracker'):  cell('play', pp['id'], '&c='+P['id'], lambda r: {'character':S_id,'state':{'hp':2}}, {'state':{'hp':3}}),
      ('notes','story note, party sheet'): cell('notes', na['id'], '', lambda r: {'character':S_id,'author':uid['owner'],'scope':'own','text':'by '+r}, {'text':'changed'}),
      ('notes','story note, public sheet'):cell('notes', np_['id'], '&c='+P['id'], lambda r: {'character':S_id,'author':uid['owner'],'scope':'own','text':'by '+r}, {'text':'changed'}),
      ('notes','party log note'):          cell('notes', nl['id'], '', lambda r: {'character':S_id,'author':uid['owner'],'scope':'party','campaign':A.get('campaign') or str(CAMP),'text':'by '+r}, {'text':'changed'}),
      ('feedback','a feedback'):           cell('feedback', fb['id'], '', lambda r: {'kind':'bug','text':'by '+r,'author':uid['owner']}, {'text':'changed'}),
      ('tables','campaign table'):         cell('tables', table['id'], '', lambda r: {'kind':'code','name':'by '+r,'dm':uid['owner']}, {'name':'Renamed'}),
      ('memberships','bob\'s seat'):       cell('memberships', seat['id'], '', lambda r: {'table':table['id'],'character':S_id,'user':uid['owner']}, {'name':'Renamed'}),
      ('roll_feeds','table feed'):         cell('roll_feeds', feeds['table']['id'], '', lambda r: {'table':table['id'],'audience':'table','rolls':[]}, {'rolls':[]}),
      ('roll_feeds','DM feed'):            cell('roll_feeds', feeds['dm']['id'], '', lambda r: {'table':table['id'],'audience':'dm','rolls':[]}, {'rolls':[]}),
      ('dm_claims','a DM claim'):          cell('dm_claims', claim['id'], '', lambda r: {'table':table['id'],'user':uid['owner'],'code':'DM-X'}, {'code':'DM-Y'}),
      ('foe_types','dave\'s monster'):     cell('foe_types', ftype['id'], '', lambda r: {'owner':uid['dm'],'eid':'mx'+r[:6],'data':{}}, {'data':{'name':'Cat'}}),
      ('foe_fights','dave\'s fight'):      cell('foe_fights', fight['id'], '', lambda r: {'table':table['id'],'dm':uid['dm'],'data':{}}, {'data':{}}),
      ('signins','alice\'s sign-in'):      cell('signins', signin['id'], '', lambda r: {'user':uid['owner'],'method':'password'}, {'method':'code'}),
      ('staff','a staff account'):         cell('staff', staff['id'], '', lambda r: {'email':'mx-st-%s@example.test' % r,'role':'admin','password':'Staff-pass-123','passwordConfirm':'Staff-pass-123'}, {'role':'admin'}),
      ('admin_log','a log line'):          cell('admin_log', log['id'], '', lambda r: {'actor':r,'action':'forged'}, {'action':'changed'}),
    }
    base_path = lambda col: '/api/collections/%s/records' % col
    # Runs one cell: (allowed?, status). A 429 is neither: it means the test hit a rate limit, and is reported as such.
    def run(col, tgt, action, role):
        t = TARGETS[(col, tgt)]; tk = tok[role]; ip = '203.0.113.%d' % (ROLES.index(role) + 1)
        if action == 'list':
            s, d = req('GET', base_path(col) + '?perPage=200&filter=' + urllib.parse.quote("id='%s'" % t['rec']) + (t['q'] if role == 'viewer' else ''), tok=tk)
            return (s == 200 and any(i.get('id') == t['rec'] for i in (d or {}).get('items', []))), s
        if action == 'view':
            s, d = req('GET', base_path(col) + '/' + t['rec'], tok=tk); return s == 200, s
        if action == 'create':
            s, d = req('POST', base_path(col), t['create'](role), tok=tk, ip=ip)
            if s == 200 and col not in ('users',):   # tidy what got through, so the owner's own try isn't a duplicate
                su('DELETE', base_path(col) + '/' + d['id'])
            return s == 200, s
        if action == 'update':
            s, d = req('PATCH', base_path(col) + '/' + t['rec'], t['update'], tok=tk); return s == 200, s
        if action == 'delete':
            s, d = req('DELETE', base_path(col) + '/' + t['rec'], tok=tk); return s == 204, s

    # ── Run: everything but deletes, then deletes (non-owners first; owner last; children before parents) ──────
    got = {}
    order = [(c, t, a) for (c, t, _) in EXPECT for a in ACTIONS if a != 'delete']
    del_order = ['play','notes','feedback','memberships','roll_feeds','dm_claims','foe_fights','foe_types','signins','admin_log','staff','tables','characters','users']
    dels = sorted([(c, t, 'delete') for (c, t, _) in EXPECT], key=lambda x: del_order.index(x[0]))
    for (c, t, a) in order:
        for i, r in enumerate(ROLES):
            # the owner creates first only for users (sign-up); elsewhere non-owners try first, then the owner
            got[(c, t, a, r)] = run(c, t, a, r)
    for (c, t, a) in dels:
        for r in ROLES[1:]: got[(c, t, a, r)] = run(c, t, a, r)
    for (c, t, a) in dels:
        got[(c, t, a, 'owner')] = run(c, t, a, 'owner')

    # ── Report ─────────────────────────────────────────────────────────────────────────────────────────────────
    ok = True; fails = []; rate = []
    yn = lambda b: 'Y' if b else 'N'
    if MD:
        print('| collection | target | action | ' + ' | '.join(ROLES) + ' |'); print('|' + '---|' * (3 + len(ROLES)))
    for (c, t, exp) in EXPECT:
        for a in ACTIONS:
            row = []
            for i, r in enumerate(ROLES):
                allowed, s = got[(c, t, a, r)]; e = exp[a][i]
                k = (c, t, a, r)
                if s == 429: rate.append(k); row.append('429!'); ok = False; continue
                if yn(allowed) == e: row.append(e)
                elif k in KNOWN: row.append('%s→%s (known %s)' % (e, yn(allowed), KNOWN[k]))
                else: row.append('**%s→%s** (%s)' % (e, yn(allowed), s)); fails.append((k, e, yn(allowed), s)); ok = False
            if MD: print('| %s | %s | %s | %s |' % (c, t, a, ' | '.join(row)))
    if not MD:
        print('Rule matrix: %d cells (%d collections/targets × %d actions × %d roles)' % (len(got), len(EXPECT), len(ACTIONS), len(ROLES)))
    for (k, e, g, s) in fails: print('FAIL %s / %s / %s / %s: expected %s, got %s (HTTP %s)' % (k[0], k[1], k[2], k[3], e, g, s))
    for k in rate: print('FAIL %s / %s / %s / %s: hit a rate limit (429), cell not decided' % k)
    print('ALL PASS' if ok else 'SOME FAILED')
    sys.exit(0 if ok else 1)
finally:
    tidy()
