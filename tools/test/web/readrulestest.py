# Server test of who may read a character, its tracker (play) and its notes (#325; pb_migrations/
# 1764500000_read_rules_backrel.js). Why: those read rules used @collection joins with no condition, so one check
# walked every character × every DM-run table (× every seat): 10 s at 400 characters, PocketBase's 30 s timeout at
# 8,000, and live updates went missing. They now read through the reader's own back-relations. This pins that the
# readers stayed exactly the same, one check per reader, and the two traps of the rewrite:
#   • the party reader needs ONE of their characters that is both verified and in that campaign (a verified character
#     elsewhere plus an unverified one in the campaign isn't enough)
#   • the campaign's DM is the DM of that campaign's table (DMing a code table that happens to carry the campaign id
#     and also another campaign's table isn't enough: one table must be both)
# and that no @collection join comes back into these rules.
# Uses its own accounts (made by the test superuser, REVIEW.md R11), a code table for the tablet, and an invented
# address in X-Forwarded-For for the board code. Run against a fresh local server:
#   python3 tools/test/web/readrulestest.py [server URL], or bash tools/verify.sh readrulestest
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
    n = 'rr' + n + RUN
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
    s, d = req('POST', '/api/collections/tables/records', {'kind': kind, 'campaign': camp, 'name': 'RR ' + kind, 'dm': dm_id, 'code': '' if kind == 'campaign' else 'TBL-RR' + RUN.upper() + kind[:1].upper()}, _su())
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
r = sees('', A, NA); check('signed out: nothing', r == {**NONE, 'note': False}, r)

# ── A table's tablet: no sheet, no tracker, no note (#381; the board's party summary has what it shows) ──────
host = user('host')
S, _ = char(host, NO_CAMP, 'party'); H, _ = char(host, NO_CAMP2, 'private'); O, _ = char(host, IN_C, 'party')   # O: Party, but not seated
s, m = req('POST', '/api/tables', {'name': 'RR tablet ' + RUN, 'dm': True}, host[0]); T = m['table']['id']
req('POST', '/api/tables/join', {'code': m['code'], 'character': S}, host[0]); req('POST', '/api/tables/join', {'code': m['code'], 'character': H}, host[0])
req('POST', '/api/board/open', {'table': T}, host[0])
s, L = req('POST', '/api/board/link', {'table': T}, host[0])
s, J = screen_join(req, _su, {'code': L.get('code')}, xff='10.233.%d.7' % (int(RUN[:2], 16)))
G = J.get('token')
check('(set-up: a tablet on the table)', s == 200 and G, J)
r = sees(G, S); check('the tablet reads neither a seated Party sheet nor its tracker (#381: the party summary has HP and conditions)', r == NONE, r)
r = sees(G, H); check('…not a seated Private one\'s', r == NONE, r)
r = sees(G, O); check('…nor an unseated Party one\'s', r == NONE, r)
r = sees(G, A); check('…nor another table\'s Party sheet', r == NONE, r)

# ── No @collection join comes back into these rules ──────────────────────────────────────────────────
left = {}
for c in ('characters', 'play', 'notes'):
    d = req('GET', '/api/collections/' + c, tok=_su())[1]
    for k in ('listRule', 'viewRule'):
        if '@collection.' in (d.get(k) or ''): left[c + '.' + k] = d[k][:120]
check('characters, play and notes read rules have no @collection join', not left, left)
print('readrulestest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
