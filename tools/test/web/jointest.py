# Server test of joining a table by its Join QR or code (#287; server/pb_hooks/table.pb.js POST /api/tables/join,
# web/map.js). Why: the QR and /map/<code> are shown around a table, on a tablet and on screens, so what they open
# must stay exactly what Menno decided on 19 Nov:
#   • the code only finds the table: nothing works signed out (no code ever signs anyone in)
#   • without a character the answer says whether you're at the table already and which characters of yours may sit:
#     a code table takes any of yours, a campaign table only those in its D&D Beyond campaign
#   • a campaign table you have nothing to do with doesn't give its name away
#   • a table can't be joined by its id (a removed player knows the id; only the new code lets anyone in); a campaign
#     table gets a join code for its QR, and its DM removes the seats the QR gave (not verified ones) and changes the code
#   • a wrong code and a code that was changed get the same plain answer
#   • a character in the campaign sits at its table even unverified ("seat it anyway"), keeps that seat through its
#     own saves, and loses it when a proof is taken from it; its rolls still need verifying (a campaign change can't be
#     made from here: the server writes `campaign` from D&D Beyond)
# Accounts (jnd, jna, jnb, jnc, jne, jnf, jng, jni) and their characters are made here; run against a fresh local server:
#   python3 tools/test/web/jointest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh jointest
import urllib.parse, json, sys, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'

def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'pack': 'bare', 'data': {'id': ddb}, 'visibility': 'party'}, tok)[1]
verify = lambda rid: req('PATCH', '/api/collections/characters/records/'+rid, {'verified': True}, SU)
ok = True
# this server is shared with earlier tests, some of which leave a proof on Pip (900000002): clear it, since a copy of a
# character another account has verified can't sit at a table (#287)
for c in req('GET', '/api/collections/characters/records?perPage=50&filter=' + urllib.parse.quote('ddb_id=900000002 && verified=true'), tok=SU)[1].get('items', []):
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': False}, SU)
# the suite's earlier tests join tables from this same address within the minute: saving the rate limits unchanged
# resets PocketBase's per-IP counters (as feedbacktest does), so they don't count against this test's joins
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=SU)[1]['rateLimits']}, SU)
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))
join = lambda tok, code, ch=None: req('POST', '/api/tables/join', {'code': code, **({'character': ch} if ch else {})}, tok)
seats = lambda tid: {m['character'] for m in req('GET', '/api/collections/memberships/records?perPage=50&filter=' + urllib.request.quote("table='%s'" % tid), tok=SU)[1].get('items', [])}

(td, idd), (ta, ia), (tb, ib), (tc, ic), (te, ie), (tf, i_f) = [user('jn' + x) for x in 'dabcef']
# Corwin and Pip are in one D&D Beyond campaign (the saved answers in tools/test/fixtures/ddb); Kestra and Odessa in none
corA = mk(ta, ia, 900000001); kesA = mk(ta, ia, 900000003)     # jna: Corwin (verified below) and Kestra
pipB = mk(tb, ib, 900000002); odeB = mk(tb, ib, 900000040)     # jnb: Pip (not verified) and Odessa
kesC = mk(tc, ic, 900000003)                                   # jnc: Kestra only
C1 = corA.get('campaign'); check('Corwin and Pip are in one campaign, Kestra and Odessa in none', C1 and pipB.get('campaign') == C1 and not kesA.get('campaign') and not odeB.get('campaign'), [corA, pipB])
verify(corA['id'])

# ── A code table (the DM jnd makes it, running it, nobody seated) ──
s, T = req('POST', '/api/tables', {'name': 'Join night', 'dm': True}, td); code, tid = T['code'], T['table']['id']
check('the DM makes a code table', s == 200 and code.startswith('TBL-'), T)
s, r = join(None, code); check('signed out, the code does nothing (401): it never signs anyone in', s == 401, r)
s, r = join(None, code, kesA['id']); check('signed out with a character: refused too', s == 401 and kesA['id'] not in seats(tid), r)
s, r = join(ta, code)
check('a code finds its table: name, kind, not seated yet', s == 200 and r['table'] == {'id': tid, 'name': 'Join night', 'kind': 'code'} and r['seated'] is False, r)
check('a code table offers every character of yours (Corwin and Kestra)', s == 200 and {c['id'] for c in r['pick']} == {corA['id'], kesA['id']}, r)
check('finding the table seats nobody', not seats(tid))
s, r = join(ta, code.replace('TBL-', '').lower()); check('the code works typed in lower case without TBL-', s == 200 and r['table']['id'] == tid, r)
s, r = join(ta, code, kesA['id']); check('joining with Kestra seats Kestra only', s == 200 and r['table']['id'] == tid and seats(tid) == {kesA['id']}, r)
s, r = join(ta, code); check('afterwards jna is seated (straight to the board)', s == 200 and r['seated'] is True, r)
s, r = join(td, code); check('the DM counts as at the table', s == 200 and r['seated'] is True, r)
s, r = join(tb, tid); check('a code table can\'t be found by its id', s == 400, r)
s, r = join(tb, tid, odeB['id']); check('nor joined by its id', s == 400 and odeB['id'] not in seats(tid), r)
s, r = join(tb, 'TBL-ZZZZZZZZ'); check('a wrong code: a plain 400 saying so', s == 400 and 'table code' in r.get('message', ''), r)
s, r = join(tb, 'not a code'); check('something that isn\'t a code: the same answer', s == 400 and 'table code' in r.get('message', ''), r)
s, n = req('POST', '/api/tables/code', {'table': tid}, td); check('the DM makes a new code', s == 200 and n['code'] != code, n)
s, r = join(tb, code); check('the old code then says it doesn\'t work', s == 400 and 'table code' in r.get('message', ''), r)
s, r = join(tb, n['code'], kesA['id']); check('someone else\'s character can\'t be seated', s == 404 and kesA['id'] in seats(tid) and len(seats(tid)) == 1, r)

# ── A campaign table (Corwin's verification made it) and its join code (#287: its QR carries it, Menno 19 Nov) ──
s, l = req('GET', '/api/collections/tables/records?filter=' + urllib.request.quote("kind='campaign' && campaign='%s'" % C1), tok=SU)
CT = l['items'][0]['id'] if s == 200 and l['items'] else None
check('Corwin\'s verification made the campaign\'s table and seated him', CT and corA['id'] in seats(CT), l)
s, l = req('GET', '/api/tables', tok=ta); CC = next((t['code'] for t in (l or {}).get('tables', []) if t['id'] == CT), '')
check('someone at a campaign table gets its join code from GET /api/tables', s == 200 and CC.startswith('TBL-'), l)
s, l2 = req('GET', '/api/tables', tok=ta); check('… the same one next time (made once)', next((t['code'] for t in l2['tables'] if t['id'] == CT), '') == CC, l2)
s, r = join(ta, CC); check('a campaign table is found by its code; Corwin\'s player is seated already', s == 200 and r['seated'] is True and r['table']['kind'] == 'campaign', r)
s, r = join(tc, CT); check('a campaign table can\'t be found by its id (a removed player knows it)', s == 400, r)
s, r = join(tb, CC)
check('a campaign table offers only the characters in its campaign (Pip, not Odessa), not seated', s == 200 and r['seated'] is False and [c['id'] for c in r['pick']] == [pipB['id']] and r['pick'][0]['verified'] is False, r)
s, r = join(tb, CC, odeB['id']); check('a character outside the campaign can\'t sit there', s == 400 and 'campaign' in r.get('message', '') and odeB['id'] not in seats(CT), r)
s, r = join(tc, CC); check('no character in the campaign: an empty list, and the table\'s name stays hidden', s == 200 and r['pick'] == [] and r['seated'] is False and r['table']['name'] == '', r)
s, r = join(tc, CC, kesC['id']); check('… and nothing to seat', s == 400 and kesC['id'] not in seats(CT), r)
# Menno, 19 Nov ("seat it anyway"): a character in the campaign sits down even before it's verified
s, r = join(tb, CC, pipB['id']); check('unverified Pip, in the campaign, sits at its table', s == 200 and r['table']['id'] == CT and pipB['id'] in seats(CT), r)
s, r = join(tb, CC); check('… and jnb is then at the table', s == 200 and r['seated'] is True, r)
s, l = req('GET', '/api/tables', tok=ta); mem = {m['character']: m for t in l['tables'] if t['id'] == CT for m in t['members']}
check('GET /api/tables marks Pip\'s seat as not verified, Corwin\'s not', mem.get(pipB['id'], {}).get('unv') is True and 'unv' not in mem.get(corA['id'], {'unv': 1}), mem)
s, r = req('POST', '/api/roll', {'table': CT, 'character': pipB['id'], 'dice': [{'n': 1, 's': 20}]}, tb)
check('… but its rolls to the table still need it verified', s == 404, r)
s, _ = req('PATCH', '/api/collections/characters/records/' + pipB['id'], {'visibility': 'public'}, tb)
check('a save of the unverified character keeps its seat', s == 200 and pipB['id'] in seats(CT))
s, _ = req('PATCH', '/api/collections/characters/records/' + pipB['id'], {'data': {'id': 900000002, 'pulled': 1}}, tb)
check('a new copy of the sheet (Pull: D&D Beyond read again, same campaign) keeps it too', s == 200 and pipB['id'] in seats(CT))
# ── The campaign's DM removes a seat the QR gave (#287, Menno 19 Nov) ──
s, r = req('POST', '/api/tables/kick', {'table': CT, 'character': pipB['id']}, ta); check('a player can\'t remove a seat at a campaign table', s == 404 and pipB['id'] in seats(CT), r)
s, r = req('POST', '/api/tables/code', {'table': CT}, ta); check('… nor change its code', s == 404, r)
req('PATCH', '/api/collections/tables/records/' + CT, {'dm': ie}, SU)
s, r = join(te, CC); check('the campaign\'s DM (no characters) counts as at the table', s == 200 and r['seated'] is True, r)
s, r = req('POST', '/api/tables/kick', {'table': CT, 'character': corA['id']}, te); check('the DM can\'t remove a verified player of the campaign (D&D Beyond decides), with a plain reason', s == 400 and 'verified' in r.get('message', '') and corA['id'] in seats(CT), r)
s, r = req('POST', '/api/tables/kick', {'table': CT, 'character': pipB['id']}, te); CC2 = (r or {}).get('code', '')
check('the DM removes the unverified seat: gone, and the table gets a new code', s == 200 and pipB['id'] not in seats(CT) and CC2.startswith('TBL-') and CC2 != CC, r)
ti, ii = user('jni'); pipI = mk(ti, ii, 900000002)
s, r = join(ti, CC, pipI['id']); check('the old QR (old code) no longer lets anyone in', s == 400 and 'table code' in r.get('message', '') and pipI['id'] not in seats(CT), r)
s, r = req('POST', '/api/tables/code', {'table': CT}, te); check('the DM can also just make a new code', s == 200 and r['code'] not in (CC, CC2), r)
CC3 = r.get('code', '')
s, r = join(ti, CC3, pipI['id']); check('… which works for the next unverified player of the campaign', s == 200 and pipI['id'] in seats(CT), r)
verify(pipI['id']); check('verified, it is seated as always', pipI['id'] in seats(CT))
req('PATCH', '/api/collections/characters/records/' + pipI['id'], {'verified': False}, SU)
check('losing its proof takes the seat away, even though unverified seats are kept otherwise', pipI['id'] not in seats(CT))
# another account proves the same D&D Beyond character: the old copy can't scan its way back in (review, #287)
tg, ig = user('jng'); pipG = mk(tg, ig, 900000002); verify(pipG['id'])
s, r = join(ti, CC3, pipI['id']); check('an unverified copy of a character another account has verified can\'t sit there', s == 400 and 'Another account' in r.get('message', '') and pipI['id'] not in seats(CT), r)
# later tests share this server: the campaign's table without a DM again, and nobody's proof on Pip (e2e-join seats an unverified Pip)
req('PATCH', '/api/collections/tables/records/' + CT, {'dm': ''}, SU); req('PATCH', '/api/collections/characters/records/' + pipG['id'], {'verified': False}, SU)

# ── Tries per account: 10 in 10 minutes, finding and joining alike ──
rl = [r for r in req('GET', '/api/settings', tok=SU)[1]['rateLimits']['rules'] if r['label'] == '/api/tables/join']
check('one Wi-Fi: a table\'s players joining in the same minute get past the per-IP limit (60 a minute, 1764300100)', rl and rl[0]['maxRequests'] >= 60, rl)
codes = [join(tf, 'TBL-QQQQQQQ' + c)[0] for c in 'ABCDEFGHJK']
s, r = join(tf, n['code']); check('the 11th try in 10 minutes is refused, even with the right code', codes.count(400) == 10 and s == 429, [codes, s])

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
