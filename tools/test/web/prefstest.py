# Server test of a player's settings on the account (#699 Account prefs; server/pb_hooks/prefs.pb.js, prefs_utils.js,
# pb_migrations/1765130000_user_prefs.js; spec: the project doc claude/account-prefs-spec.md, D1 and D8 by Menno 8 Dec).
# Why: the record follows a player to every device, so this pins that it is only ever theirs (nobody else reads it, not
# another player, a co-DM, a board screen or someone signed out; nobody writes it but /api/prefs, the owner taken from
# the sign-in), that a stale device never overwrites a newer change, that two devices seeding at once leave one record
# with the first seed, that a refused or too-big key never takes the others down with it, and the 60-a-minute cap.
# Invented accounts (pf<x><n>), as the other server tests.
# Run: python3 tools/test/web/prefstest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh prefstest
import os, json, random, sys, time, threading, functools, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import user, check, all_ok, _su   # the shared test helpers (#534)
from screenjoin import screen_join
import _http
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR)   # this test's own address, so the per-address limits are its own

sfx = '%04d' % random.randint(0, 9999)
(td, idd), (tc, ic), (tp, ip_), (tr, ir), (t2, i2) = [user('pf' + x + sfx) for x in ('d', 'c', 'p', 'r', 's')]
now = lambda: int(time.time() * 1000)
post = lambda tok, p, at=None: req('POST', '/api/prefs', {'p': p, 'at': at or {}}, tok)
get = lambda tok: req('GET', '/api/prefs', tok=tok)
SU = _su()
count = lambda owner: req('GET', '/api/collections/user_prefs/records?filter=' + urllib.parse.quote('owner="%s"' % owner), tok=SU)[1].get('totalItems', -1)

# ── The owner's round trip ──────────────────────────────────────────────────────────────────────────────────
s, r = get(td); check('no record yet: GET gives an empty one', s == 200 and r == {'id': '', 'p': {}, 'at': {}}, [s, r])
T0 = now()
s, r = post(td, {'theme': 'dark', 'foeHid': True, 'snd': {'on': True, 'vol': 40}}, {'theme': T0, 'foeHid': T0, 'snd': T0})
check('the DM stores three settings', s == 200 and r.get('id') and r['p'] == {'theme': 'dark', 'foeHid': True, 'snd': {'on': True, 'vol': 40}} and r['bad'] == [] and r['full'] == [], [s, r])
RID = (r or {}).get('id', '')
s, g = get(td); check('…and gets them back, with their times', s == 200 and g['id'] == RID and g['p']['theme'] == 'dark' and g['at']['theme'] == T0, g)
s, r = post(td, {'owner': ic, 'theme': 'light'}, {'theme': T0 + 5}); check('an "owner" in the body is refused as a key; the record stays the caller\'s', s == 200 and 'owner' in r['bad'] and count(idd) == 1 and count(ic) == 0, [s, r])

# ── Times decide, key by key ───────────────────────────────────────────────────────────────────────────────
s, r = post(td, {'theme': 'auto'}, {'theme': T0 - 1000}); check('a stale change (older time) doesn\'t overwrite', s == 200 and r['p']['theme'] == 'light', r)
s, r = post(td, {'theme': 'dark'}, {'theme': T0 + 5}); check('…nor one with the same time: the stored value stays', s == 200 and r['p']['theme'] == 'light', r)
s, r = post(td, {'foeHid': False}); check('an untimed key (a seed) doesn\'t overwrite a stored one', s == 200 and r['p']['foeHid'] is True, r)
s, r = post(td, {'foeEach': True}); check('…but fills a key the record doesn\'t have, untimed', s == 200 and r['p']['foeEach'] is True and 'foeEach' not in r['at'], r)
s, r = post(td, {'foeEach': False}, {'foeEach': now() + 600000}); check('a time 10 minutes ahead is stored as the server\'s now', s == 200 and r['p']['foeEach'] is False and r['at']['foeEach'] <= now() + 1000, r)

# ── Refused and too-big keys leave the rest stored ─────────────────────────────────────────────────────────
s, r = post(td, {'skin': '<img src=x>', 'nope': 1, 'growN': 'x', 'diceOrder': ['a<b'], 'askAdv': True}, {'askAdv': now()})
check('unknown key, wrong type and "<" come back in bad; the good key is stored', s == 200 and sorted(r['bad']) == ['diceOrder', 'growN', 'nope', 'skin'] and r['p'].get('askAdv') is True and 'skin' not in r['p'], r)
big = lambda n: ['x' * 150 + '%03d' % i for i in range(n)]
P = {'diceOrder': big(48), 'diceGroupOrder': big(48), 'lookDice': {'k%02d' % i + 'x' * 50: 'r' + 'v' * 40 for i in range(60)},
     'diceBySkin': {'s%02d' % i + 'x' * 50: 'r' + 'v' * 40 for i in range(60)}, 'myDice': [{'id': 'set%03d' % i, 'n': 'y' * 560} for i in range(10)]}
t = now(); s, r = post(tr, P, {k: t for k in P})
check('a put past 32 KB: what doesn\'t fit comes back in full, the rest is stored', s == 200 and r['full'] == ['myDice'] and all(k in r['p'] for k in ('diceOrder', 'diceGroupOrder', 'lookDice', 'diceBySkin')), [s, {k: r.get(k) for k in ('full', 'bad')} if isinstance(r, dict) else r])
s, r = post(tr, {'diceOrder': big(52)}, {'diceOrder': now() + 1}); check('an entry over 8 KB is refused, the stored one stays', s == 200 and r['bad'] == ['diceOrder'] and len(r['p']['diceOrder']) == 48, [s, r.get('bad') if isinstance(r, dict) else r])
s, r = post(tr, {'theme': 'dark'}, {'theme': now()}); check('…a small key still fits next to them', s == 200 and r['full'] == [] and r['p']['theme'] == 'dark', [s, r.get('full') if isinstance(r, dict) else r])

# ── Two seeds at once: one record, the first stands ────────────────────────────────────────────────────────
out = {}
def seed(name, theme): out[name] = post(t2, {'theme': theme, 'rolling': 'auto'})
ths = [threading.Thread(target=seed, args=(n, th)) for n, th in (('a', 'dark'), ('b', 'light'))]
for x in ths: x.start()
for x in ths: x.join()
s, g = get(t2)
check('two seeds at once: both answered 200, one record', out['a'][0] == 200 and out['b'][0] == 200 and count(i2) == 1, [out, count(i2)])
check('…the first seed stands, and both answers show it', g['p']['theme'] in ('dark', 'light') and out['a'][1]['p']['theme'] == out['b'][1]['p']['theme'] == g['p']['theme'], [out, g])

# ── Nobody else, and no other way in ───────────────────────────────────────────────────────────────────────
s, m = req('POST', '/api/tables', {'name': 'Prefs night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
cc, cp = mk(tc, ic, 900000003), mk(tp, ip_, 900000002)
for tok, c in [(tc, cc), (tp, cp)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, _ = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td); check('setup: a table with a co-DM and a player', s == 200, s)
for who, tok in [('another player at the DM\'s table', tp), ('the co-DM of the DM\'s table', tc)]:
    s, l = req('GET', '/api/collections/user_prefs/records', tok=tok); s2, v = req('GET', '/api/collections/user_prefs/records/' + RID, tok=tok)
    check(who + ': lists nothing of the DM\'s, viewing it is 404', s == 200 and l['items'] == [] and s2 == 404, [s, l, s2])
    s, g = get(tok); check('…and /api/prefs gives them only their own (none)', s == 200 and g['id'] == '' and g['p'] == {}, g)
s, l = req('GET', '/api/collections/user_prefs/records', tok=td); check('the DM lists exactly her own record', s == 200 and [x['id'] for x in l['items']] == [RID], l)
s, _ = req('POST', '/api/collections/user_prefs/records', {'owner': idd, 'data': {'p': {'theme': 'dark'}, 'at': {}}}, td); check('records API create: refused, owner included', s in (400, 403), s)
s, _ = req('PATCH', '/api/collections/user_prefs/records/' + RID, {'data': {'p': {}, 'at': {}}}, td); check('records API update: refused, owner included', s in (403, 404), s)
s, _ = req('DELETE', '/api/collections/user_prefs/records/' + RID, tok=td); check('records API delete: refused, owner included', s in (403, 404) and count(idd) == 1, s)
s, _ = req('PATCH', '/api/collections/user_prefs/records/' + RID, {'owner': ic}, tc); check('…and for another account', s in (403, 404), s)

# a board screen (board_guests) for the DM's table
s, L = req('POST', '/api/board/open', {'table': T}, td); s, L = req('POST', '/api/board/link', {'table': T}, td)
s, J = screen_join(req, _su, {'code': (L or {}).get('code', '')}); G = (J or {}).get('token')
check('setup: a board screen signed in for the table', s == 200 and G, [s, J])
s, _ = get(G); s2, _ = post(G, {'theme': 'dark'}); check('a board screen: /api/prefs GET and POST refused (401/403)', s in (401, 403) and s2 in (401, 403), [s, s2])
s, l = req('GET', '/api/collections/user_prefs/records', tok=G); s2, _ = req('GET', '/api/collections/user_prefs/records/' + RID, tok=G)
check('…reads no record', s2 in (403, 404) and (s >= 400 or l.get('items') == []), [s, s2])
s, _ = get(None); s2, _ = post(None, {'theme': 'dark'}); s3, l = req('GET', '/api/collections/user_prefs/records')
check('signed out: 401, and the records API lists nothing', s == 401 and s2 == 401 and s3 == 200 and l['items'] == [], [s, s2, s3])

# ── 60 saves a minute per account ──────────────────────────────────────────────────────────────────────────
codes = [post(tc, {'rollSpeed': 'fast'}, {'rollSpeed': now()})[0] for _ in range(61)]
check('60 POSTs in a minute pass, the 61st is 429', codes[:60] == [200] * 60 and codes[60] == 429, codes)
check('…and another account is not held up', post(tp, {'rollSpeed': 'slow'})[0] == 200)

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
