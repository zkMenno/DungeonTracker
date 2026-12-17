# Server test of DM homebrew items in "Download my data" and in deletion (#766 slice C: server/account_export.go,
# pb_hooks/table_utils.js forgetDm, the DELETE route in pb_hooks/homebrew.pb.js; spec: project doc
# claude/homebrew-items-spec.md rev 3, "Deletion and DM change" and "Acceptance checks").
# Why: the export promises everything the account has, and Menno's D6a and O5a say what a deletion takes: the library
# and its offers go, what a player accepted stays on their sheet. Fails on a server without slice C (no homebrew keys in
# /api/account/dm-data; an account deletion leaves the pending offers of its items behind).
#   1 export: the DM's lists the library and the gifts given, Pip's the gifts received; no row holds an account id
#   2 a library item deleted: its pending gift and picture go; Pip's accepted copy and its /text stay (the sheet then
#     shows the kind picture: no h… picture is left)
#   3 the DM's account deleted: the library, its pending gifts and pictures go; Pip's accepted item and /text stay
# Accounts made by the test superuser (REVIEW.md R11); characters from the saved D&D Beyond answers (DDB_FIXTURES).
# Run: python3 tools/test/web/homebrewforgettest.py [server URL], or bash tools/verify.sh homebrewforgettest.
import json, os, random, sys, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, user, check, all_ok, form, jpeg
SU = _su(); q = urllib.parse.quote
sfx = '%04d' % random.randint(0, 9999)
U = {n: user('hf' + n + sfx) for n in ('dm', 'pip', 'bree')}
tok = lambda n: U[n][0]
mk = lambda n, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': U[n][1], 'data': {'id': ddb}, 'visibility': 'party'}, tok(n))[1]
C = {n: mk(n, d) for n, d in (('pip', 900000002), ('bree', 900000003))}
s, m = req('POST', '/api/tables', {'name': 'Forget night', 'dm': True}, tok('dm')); T, CODE = m['table']['id'], m['code']
for n in ('pip', 'bree'): req('POST', '/api/tables/join', {'code': CODE, 'character': C[n]['id']}, tok(n))
TEXT = 'A blade that remembers. ' + 'x' * 1976
def item(name):
    r = req('POST', '/api/homebrew', {'table': T, 'name': name, 'filter': 'Weapon', 'text': TEXT}, tok('dm'))
    i = (r[1] or {}).get('item', {}).get('id', 'x' * 15)
    body, ct = form({}, [('file', jpeg(64, 64), 'image/jpeg')])
    return i, req('POST', '/api/board/map/itempic/hb/' + i, tok=tok('dm'), raw=body, ctype=ct)[0]
def give(i):
    g = (req('POST', '/api/homebrew/%s/give' % i, {'table': T, 'to': [C['pip']['id'], C['bree']['id']]}, tok('dm'))[1] or {}).get('gifts', [])
    p = next((x['id'] for x in g if x['to'] == C['pip']['id']), 'x' * 15); b = next((x['id'] for x in g if x['to'] == C['bree']['id']), 'x' * 15)
    return p, b, req('POST', '/api/dmgifts/%s/accept' % p, {}, tok('pip'))[0]
A, sa = item('Sword of Remembering'); B, sb = item('Shield of Forgetting')
PA, BA, aa = give(A); PB, BB, ab = give(B)
check('(set-up: two library items with pictures, each given to Pip (accepted) and Bree (pending))', [sa, sb, aa, ab] == [200] * 4, [sa, sb, aa, ab])
row = lambda g: req('GET', '/api/collections/dm_gifts/records/' + g, tok=SU)
pics = lambda i: req('GET', '/api/collections/item_pics/records?filter=' + q('item="h%s"' % i), tok=SU)[1].get('items', [])
text = lambda g: req('GET', '/api/dmgifts/text/' + g, tok=tok('pip'))
def export(n):
    s, d = req('GET', '/api/account/dm-data', tok=tok(n)); d = d if s == 200 and isinstance(d, dict) else {}
    K = ('homebrew', 'homebrewGiven', 'homebrewReceived')
    return {k: sorted(x.get('id') for x in d.get(k) or []) for k in K}, json.dumps([d.get(k) for k in K])

# ── 1 Export ──
e, raw = export('dm')
check('1 the DM\'s export lists the library and the four gifts given, none received', e == {'homebrew': sorted([A, B]), 'homebrewGiven': sorted([PA, BA, PB, BB]), 'homebrewReceived': []}, e)
check('1 …with each item\'s name and whole text', 'Sword of Remembering' in raw and TEXT in raw, raw[:200])
e, raw2 = export('pip')
check('1 Pip\'s export lists the two gifts he received, no library and none given', e == {'homebrew': [], 'homebrewGiven': [], 'homebrewReceived': sorted([PA, PB])}, e)
check('1 …no homebrew row holds an account id', raw != '[null, null, null]' and not any(U[n][1] in raw + raw2 for n in ('dm', 'pip', 'bree')))

# ── 2 a library item deleted (O5a) ──
s = req('DELETE', '/api/homebrew/' + B, tok=tok('dm'))[0]
check('2 the DM deletes the shield', s == 200, s)
check('2 …Bree\'s pending shield and its picture go', row(BB)[0] == 404 and pics(B) == [], [row(BB)[0], len(pics(B))])
r = row(PB)[1]
check('2 …Pip\'s accepted copy stays (no library item, so the sheet shows the kind picture)', r.get('state') == 'accepted' and r.get('hb') == '' and (r.get('item') or {}).get('name') == 'Shield of Forgetting', r)
r = text(PB); check('2 …and Pip still reads its whole text', r[0] == 200 and len(r[1].get('text', '')) == 2000, r[0])

# ── 3 the DM's account deleted (D6a) ──
s = req('DELETE', '/api/collections/users/records/' + U['dm'][1], tok=SU)[0]
check('3 the DM\'s account is deleted', 200 <= s < 300, s)
check('3 …the library goes', req('GET', '/api/collections/homebrew_items/records/' + A, tok=SU)[0] == 404)
check('3 …Bree\'s pending sword goes', row(BA)[0] == 404, row(BA))
check('3 …the sword\'s picture goes', pics(A) == [], len(pics(A)))
r = row(PA)[1]
check('3 …Pip\'s accepted sword stays', r.get('state') == 'accepted' and (r.get('item') or {}).get('name') == 'Sword of Remembering', r)
r = text(PA); check('3 …and Pip still reads its whole text', r[0] == 200 and len(r[1].get('text', '')) == 2000, r[0])
e, _ = export('pip'); check('3 …Pip\'s export still lists both accepted gifts', e['homebrewReceived'] == sorted([PA, PB]), e)
sys.exit(0 if all_ok() else 1)
