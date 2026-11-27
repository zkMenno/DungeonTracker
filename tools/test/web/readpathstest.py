# Server test of #149: the three ways to read someone's character one at a time (#44's review), each against the rule
# (claude/security-audit-2026-11.md; the campaign's DM reads Party and Public sheets, not Private ones; the party reads
# shared sheets; a Public sheet anyone signed in who has its link). Why: #44 hid other players' sheet data from lists
# and expands, which left these three one-record paths; each must give exactly the readers the view rule gives:
#   1. opening the sheet itself (GET characters/<id>)
#   2. a characters list that holds one record (?filter=id=…, or paging with perPage=1): the list hook hides data
#      only when there are two or more, so a one-record list must follow the list rule (Public sheets need their link)
#   3. live updates: characters/<id> is no topic at all (server/realtime_guard.go), and play/<id> (the tracker) sends
#      its events only to readers of that tracker
# Readers as readrulestest.py's (same set-up, its own accounts made by the test superuser, REVIEW.md R11).
# Run: python3 tools/test/web/readpathstest.py [server URL], or bash tools/verify.sh readpathstest
import os, sys
import json, sys, uuid, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:5]
q = urllib.parse.quote

def req(method, path, body=None, tok=None, xff=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {}), **({'X-Forwarded-For': xff} if xff else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = 'rp' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
IN_C, IN_C2, NO_CAMP, NO_CAMP2 = 900000001, 900000002, 900000003, 900000040   # saved D&D Beyond answers: the first two are in one campaign
def char(who, ddb, vis='party', verified=False):   # a character with its tracker; verified set as the server would
    tok, uid = who
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': uid, 'data': {'id': ddb}, 'visibility': vis}, tok)
    assert s == 200, c
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': verified, 'handle': 'h' + RUN}, _su())
    req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 9}}, tok)
    return c['id'], c.get('campaign', '')
def note(who, cid, scope='own', camp=''):
    s, d = req('POST', '/api/collections/notes/records', {'character': cid, 'author': who[1], 'scope': 'own', 'text': 'n'}, who[0])
    if scope == 'party': req('PATCH', '/api/collections/notes/records/' + d['id'], {'scope': 'party', 'campaign': camp}, _su())
    return d.get('id')
def table(dm_id, kind, camp):   # a campaign's table is unique: the one the server already made gets this DM
    s, d = req('POST', '/api/collections/tables/records', {'kind': kind, 'campaign': camp, 'name': 'RP ' + kind, 'dm': dm_id, 'code': '' if kind == 'campaign' else 'TBL-RP' + RUN.upper() + kind[:1].upper()}, _su())
    if s != 200 and kind == 'campaign':
        d = req('GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%s'" % camp), tok=_su())[1]['items'][0]
        s, d = req('PATCH', '/api/collections/tables/records/' + d['id'], {'dm': dm_id}, _su())
    assert s == 200, d
    return d['id']
def sees(tok, cid, note_id=None):   # what a reader gets: the sheet (view), the tracker (the sheet's own list query, then view)
    out = {'sheet': req('GET', '/api/collections/characters/records/' + cid, tok=tok)[0] == 200}
    s, l = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % cid), tok=tok)
    out['tracker'] = s == 200 and len(l.get('items', [])) == 1
    if note_id: out['note'] = req('GET', '/api/collections/notes/records/' + note_id, tok=tok)[0] == 200
    return out
ALL, NONE = {'sheet': True, 'tracker': True}, {'sheet': False, 'tracker': False}

owner, mate, near, dm, codedm, otherdm, stranger = (user(x) for x in ('own', 'mate', 'near', 'dm', 'cdm', 'odm', 'str'))
A, C = char(owner, IN_C, 'party', True)    # the sheet everyone asks about: Party, verified in campaign C
P, PC = char(owner, IN_C2, 'private', True) # a Private one in the same campaign
U, _ = char(owner, NO_CAMP, 'public')      # a Public one
check('(set-up: two sheets in one campaign)', C and PC == C, [C, PC])
char(mate, IN_C, 'private', True)          # mate: a verified character in C (Private itself: being verified in C is what counts)
char(near, NO_CAMP, 'party', True); char(near, IN_C, 'party', False)   # near: one verified (no campaign), one in C unverified (same-row trap)
table(dm[1], 'campaign', C)                # dm: DMs campaign C's table
table(codedm[1], 'code', C); table(codedm[1], 'campaign', 'more' + RUN)   # codedm: a code table carrying C's id + another campaign's table (same-row trap)
table(otherdm[1], 'campaign', 'other' + RUN)   # otherdm: DMs another campaign's table
NA = note(owner, A); NP = note(owner, A, 'party', C)

r = sees(owner[0], A, NA); check('the owner reads their sheet, tracker and note', r == {**ALL, 'note': True}, r)
r = sees(owner[0], P); check('…and their Private one', r == ALL, r)
r = sees(mate[0], A, NA); check('a player with a verified character in the campaign reads a Party sheet, its tracker and its own-scope note', r == {**ALL, 'note': True}, r)
r = sees(mate[0], P); check('…not a Private one', r == NONE, r)
r = sees(mate[0], A, NP); check('…and the campaign\'s party note', r.get('note') is True, r)
r = sees(near[0], A, NA); check('verified elsewhere and unverified in the campaign isn\'t enough (one character must be both)', r == {**NONE, 'note': False}, r)
r = sees(near[0], A, NP); check('…not for the party note either', r.get('note') is False, r)
r = sees(dm[0], A, NA); check('the campaign\'s DM reads a Party sheet, its tracker and note', r == {**ALL, 'note': True}, r)
r = sees(dm[0], A, NP); check('…and the party note', r.get('note') is True, r)
r = sees(dm[0], P); check('…not a Private one', r == NONE, r)
r = sees(codedm[0], A, NA); check('DMing a code table that carries the campaign\'s id, plus another campaign\'s table, isn\'t enough (one table must be both)', r == {**NONE, 'note': False}, r)
r = sees(otherdm[0], A, NA); check('…nor DMing another campaign\'s table', r == {**NONE, 'note': False}, r)
r = sees(stranger[0], A, NA); check('a stranger reads nothing of a Party sheet', r == {**NONE, 'note': False}, r)
r = sees(stranger[0], U); check('a Public sheet: a stranger opens it by its link', r['sheet'] is True, r)
s, l = req('GET', '/api/collections/characters/records?filter=' + q("owner='%s'" % owner[1]), tok=stranger[0])
check('…but can\'t list someone\'s sheets', s == 200 and l.get('items') == [], l)
s, l = req('GET', '/api/collections/play/records?c=' + U + '&filter=' + q("character='%s'" % U), tok=stranger[0])
check('…and reads its tracker the way the public sheet asks (?c=)', s == 200 and len(l.get('items', [])) == 1, l)

import http.client, threading, time
def one_list(tok, cid):
    s, l = req('GET', '/api/collections/characters/records?filter=' + q("id='%s'" % cid), tok=tok)
    it = (l.get('items') or []) if s == 200 else []
    return 'data' if it and 'data' in it[0] else ('row' if it else '-')
def paged(tok):   # the reader's whole list, one record a page: the ids that came with their data
    seen = set()
    for p in range(1, 80):
        s, l = req('GET', '/api/collections/characters/records?perPage=1&page=%d' % p, tok=tok)
        it = l.get('items') or []
        if not it: break
        if 'data' in it[0]: seen.add(it[0]['id'])
    return seen
def live(tok, topic, poke):   # → (subscribe status, events of that topic seen)
    u = urllib.parse.urlparse(B); c = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=10)
    c.request('GET', '/api/realtime'); r = c.getresponse(); buf = b''
    while b'clientId' not in buf: buf += r.fp.read1(4096)
    cid = json.loads(buf.split(b'data:')[1].split(b'\n')[0])['clientId']
    s, _ = req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': [topic]}, tok)
    if s != 204: return s, 0
    got = [0]
    def rd():
        b = b''
        try:
            while True:
                x = r.fp.read1(4096)
                if not x: break
                b += x; got[0] = b.count(('event:' + topic).encode())
        except Exception: pass
    threading.Thread(target=rd, daemon=True).start(); time.sleep(0.5); poke(); time.sleep(2)
    return s, got[0]

# (the readers and sheets above: readrulestest.py's set-up)
R = {'owner': owner, 'mate': mate, 'near': near, 'dm': dm, 'codedm': codedm, 'otherdm': otherdm, 'stranger': stranger}
# who may, by the rule: the view rule for 1, the list rule (a Public sheet only with its link) for 2
VIEW = {'Party': {'owner', 'mate', 'dm'}, 'Private': {'owner'}, 'Public': set(R)}
LIST = {'Party': {'owner', 'mate', 'dm'}, 'Private': {'owner'}, 'Public': {'owner'}}
for sn, cid in (('Party', A), ('Private', P), ('Public', U)):
    v = {rn for rn, rd in R.items() if req('GET', '/api/collections/characters/records/' + cid, tok=rd[0])[0] == 200}
    check('1. opening the %s sheet: exactly %s' % (sn, sorted(VIEW[sn])), v == VIEW[sn], sorted(v))
    l = {rn: one_list(rd[0], cid) for rn, rd in R.items()}
    check('2. a one-record list of the %s sheet: its data for exactly %s, nothing for the rest' % (sn, sorted(LIST[sn])),
          {rn for rn, x in l.items() if x == 'data'} == LIST[sn] and all(x == '-' for rn, x in l.items() if rn not in LIST[sn]), l)
mine = {A, P, U}
for rn, rd in R.items():
    got = paged(rd[0]) & mine
    want = {'owner': mine, 'mate': {A}, 'dm': {A}}.get(rn, set())
    check('2. paging one record at a time (%s): the data of exactly the sheets it may read' % rn, got == want, sorted(got))
pid = lambda cid: req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % cid), tok=_su())[1]['items'][0]['id']
for sn, cid, readers in (('Party', A, {'mate', 'dm'}), ('Private', P, set())):
    tp = pid(cid)
    poke = lambda tp=tp: req('PATCH', '/api/collections/play/records/' + tp, {'state': {'hp': int(time.time() * 1000) % 50}}, _su())
    for rn in ('mate', 'dm', 'stranger'):
        s, n = live(R[rn][0], 'play/' + tp, poke)
        check('3. live tracker of the %s sheet, %s: %s' % (sn, rn, 'gets the change' if rn in readers else 'gets nothing'), s == 204 and (n >= 1) == (rn in readers), [s, n])
    s, n = live(mate[0], 'characters/' + cid, lambda: None)
    check('3. characters/<id> of the %s sheet is no live topic (403)' % sn, s == 403, s)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
