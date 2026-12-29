# Server test of a DM's homebrew items and the gifts made from them (#766 slice A: pb_migrations/1765420000_homebrew.js,
# pb_hooks/homebrew.pb.js and homebrew_utils.js, the picture route in server/item_image.go; spec: project doc
# claude/homebrew-items-spec.md rev 3, "Acceptance checks"). Why: a DM's library and their gifts are stored data with
# their own permissions (the co-DM may edit and give but not delete, O3a; a gift stays after a DM change and its new DM
# may take it back, O6a; a Hidden sheet stays hidden from the co-DM, #844), so this pins who may do what, the caps and
# the races. Each check fails on a server without #766 (no route, no collection).
#   1 the library: the DM makes "Flame Tongue Shortsword (homebrew)"; a 61-character name, a 2,001-character text 400;
#     a stale updated 409; another account and an unseated co-DM 404 on every route; a board link 403; the records API
#   2 the seated co-DM: edits and gives an item used at T; one not used there, Delete, a tables change 404; a create
#     lands with tables = [T] and by; its 21st 400; a Hidden to 400; "all" skips Hidden; no Hidden seat or gift listed
#   3 gifts: to Pip and Bree; an unseated to 400; Pip accepts, Bree refuses; Cade can't act on Pip's row (404); Take
#     back of an accepted row 404; /text: Pip reads all 2,000 characters, Bree 404; the picture (D10a): Pip may read
#     it, an outsider not
#   4 caps and races: Pip's 21st pending 400; 5 gives at once at 19 pending: one lands; 5 creates at once at 99
#     items: one lands, the 101st 400
#   5 a DM change (the DM's end, then a new DM's claim): Pip accepts a kept pending gift, Bree refuses one, the new DM
#     takes back a third and the seated co-DM a fourth (O6a); the old DM's Take back 404; the new DM can't edit or give
#     the old DM's items (404); a deleted library item takes its pending gifts, its accepted gift stays
# Accounts made by the test superuser (REVIEW.md R11). Characters from the saved D&D Beyond answers (DDB_FIXTURES), at a
# code table. Run: python3 tools/test/web/homebrewtest.py [server URL], or bash tools/verify.sh homebrewtest.
import os, random, sys, threading, urllib.parse, uuid
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, all_ok, form, jpeg
from screenjoin import screen_join
import _http
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR)
SU = _su(); q = urllib.parse.quote
sfx = '%04d' % random.randint(0, 9999)
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)[1]
U = {n: user('hb' + n + sfx) for n in ('dm', 'codm', 'pip', 'bree', 'cade', 'hid', 'out', 'dm2', 'dm3')}
tok = lambda n: U[n][0]
uid = lambda n: U[n][1]
C = {n: mk(tok(n), uid(n), d) for n, d in (('codm', 900000040), ('pip', 900000002), ('bree', 900000003), ('cade', 900000001), ('hid', 900000002), ('out', 900000001))}
s, m = req('POST', '/api/tables', {'name': 'Homebrew night', 'dm': True}, tok('dm')); T, CODE = m['table']['id'], m['code']
for n in ('codm', 'pip', 'bree', 'cade', 'hid'): req('POST', '/api/tables/join', {'code': CODE, 'character': C[n]['id']}, tok(n))
s2, _ = req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']['id']}, tok('dm'))
req('PATCH', '/api/collections/characters/records/' + C['hid']['id'], {'visibility': 'hidden'}, SU)   # Hidden (#806), as a DM's hide makes it
seats = req('GET', '/api/collections/memberships/records?perPage=50&filter=' + q('table="%s"' % T), tok=SU)[1].get('items', [])
for x in seats:
    if x['character'] == C['hid']['id']: req('PATCH', '/api/collections/memberships/records/' + x['id'], {'hidden': True}, SU)
check('(set-up: a code table with its DM, a seated co-DM, Pip, Bree, Cade and a Hidden character)', s == 200 and s2 == 200 and len(seats) == 5 and all('id' in c for c in C.values()), [s, s2, len(seats)])

FLAME = {'name': 'Flame Tongue Shortsword (homebrew)', 'filter': 'Weapon', 'base': 'Shortsword', 'rarity': 'Rare', 'attune': True, 'charges': 3, 'weight': 2 / 0.45,
         'text': 'While you hold this sword, flames burst from it. ' + 'x' * 1951, 'sheet': {'damage': '1d6', 'dmgType': 'Piercing', 'props': ['Finesse', 'Light']}}
# each request is its own (?n=): the very same one twice at once, or within a second, is a double-click, one item or gift (server/twins.go; twicetest)
new = lambda n, body, t=T: req('POST', '/api/homebrew?n=' + uuid.uuid4().hex, dict(body, table=t), tok(n))
patch = lambda n, i, body, t=T: req('PATCH', '/api/homebrew/' + i, dict(body, table=t), tok(n))
drop = lambda n, i: req('DELETE', '/api/homebrew/' + i, tok=tok(n))
give = lambda n, i, to, qty=1, t=T: req('POST', '/api/homebrew/%s/give?n=%s' % (i, uuid.uuid4().hex), {'table': t, 'to': to, 'qty': qty}, tok(n))
lib = lambda n, t=T: req('GET', '/api/homebrew?table=' + t, tok=tok(n))
act = lambda n, g, what: req('POST', '/api/dmgifts/%s/%s' % (g, what), {}, tok(n))
back = lambda n, g: req('DELETE', '/api/dmgifts/' + g, tok=tok(n))
row = lambda g: req('GET', '/api/collections/dm_gifts/records/' + g, tok=SU)
ids = lambda r: [g['id'] for g in (r[1].get('gifts') or [])] if r[0] == 200 else []

# ── 1 the library ──
r = new('dm', FLAME); F = (r[1] or {}).get('item', {}) if r[0] == 200 else {}
check('1 the DM makes "Flame Tongue Shortsword (homebrew)"', r[0] == 200 and F.get('name') == FLAME['name'] and F.get('on') is True and len(F.get('text', '')) == 2000, r)
check('1 …a 61-character name: 400', new('dm', dict(FLAME, name='n' * 61))[0] == 400)
check('1 …a 2,001-character text: 400', new('dm', dict(FLAME, text='t' * 2001))[0] == 400)
r = patch('dm', F.get('id', 'x' * 15), dict(FLAME, updated='2020-01-01 00:00:00.000Z')); check('1 a change with a stale updated: 409', r[0] == 409, r)
r = patch('dm', F.get('id', 'x' * 15), dict(FLAME, name='Flame Tongue Shortsword', updated=F.get('updated'))); F = r[1].get('item', F) if r[0] == 200 else F
check('1 …with the updated it read: 200', r[0] == 200 and F.get('name') == 'Flame Tongue Shortsword', r)
OFF = (new('dm', {'name': 'Ring of the Unused'})[1] or {}).get('item', {})
r = patch('dm', OFF.get('id', 'x' * 15), {'updated': OFF.get('updated'), 'on': False}); OFF = r[1].get('item', OFF) if r[0] == 200 else OFF
check('1 the DM switches "Use at this table" off for another item', r[0] == 200 and OFF.get('on') is False, r)
FID = F.get('id', 'x' * 15)
for n in ('out', 'cade'):
    got = [lib(n)[0], new(n, FLAME)[0], patch(n, FID, dict(FLAME, updated=F.get('updated')))[0], drop(n, FID)[0], give(n, FID, [C['pip']['id']])[0]]
    check('1 %s: 404 on every library route' % {'out': 'another account', 'cade': 'a seated player'}[n], got == [404] * 5, got)
s, L = req('POST', '/api/board/link', {'table': T}, tok('dm')); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
got = [req('GET', '/api/homebrew?table=' + T, tok=GT)[0], req('POST', '/api/homebrew', dict(FLAME, table=T), GT)[0], req('GET', '/api/dmgifts/char/' + C['pip']['id'], tok=GT)[0]]
check('1 a board link: 403', got == [403] * 3, got)
got = [req('GET', '/api/collections/%s/records' % c, tok=tok('dm'))[0] for c in ('homebrew_items', 'dm_gifts')]
check('1 the records API gives nothing (rules null)', all(x != 200 for x in got), got)

# ── 2 the seated co-DM ──
r = lib('codm'); names = [x['name'] for x in r[1].get('items', [])] if r[0] == 200 else None
check('2 the co-DM lists the items used at T (not the one switched off)', names == ['Flame Tongue Shortsword'], [r[0], names])
r = patch('codm', FID, dict(FLAME, name='Flame Tongue', updated=F.get('updated'))); F = r[1].get('item', F) if r[0] == 200 else F
check('2 …edits one', r[0] == 200 and F.get('name') == 'Flame Tongue', r)
got = [patch('codm', OFF['id'], {'name': 'x', 'updated': OFF['updated']})[0], give('codm', OFF['id'], [C['pip']['id']])[0], drop('codm', FID)[0],
       patch('codm', FID, {'updated': F.get('updated'), 'on': False})[0], patch('codm', FID, {'updated': F.get('updated'), 'tables': [T]})[0]]
check('2 …an item not used at T, Delete, "Use at this table" and a tables change: 404', got == [404] * 5, got)
r = new('codm', {'name': 'Co-DM Cloak', 'filter': 'Wondrous item'}); CO = (r[1] or {}).get('item', {}); x = req('GET', '/api/collections/homebrew_items/records/' + CO.get('id', 'x'), tok=SU)[1]
check('2 …a create lands with the DM as owner, tables = [T] and by = the co-DM', r[0] == 200 and x.get('owner') == uid('dm') and x.get('tables') == [T] and x.get('by') == uid('codm'), [r, x])
for i in range(18): req('POST', '/api/collections/homebrew_items/records', {'owner': uid('dm'), 'by': uid('codm'), 'tables': [T], 'name': 'Seed %d' % i, 'filter': 'Other Gear'}, SU)
r = new('codm', {'name': 'Twentieth'}); check('2 …its 20th: 200', r[0] == 200, r)
r = new('codm', {'name': 'Twenty-first'}); check('2 …its 21st: 400', r[0] == 400, r)
r = give('codm', FID, [C['hid']['id']]); check('2 a Hidden character as to: the same 400 as an unseated one', r[0] == 400 and r[1].get('message') == give('codm', FID, [C['out']['id']])[1].get('message'), r)
r = give('codm', FID, 'all'); got = sorted(row(g)[1].get('to') for g in ids(r))
check('2 "all" from the co-DM skips the Hidden character', r[0] == 200 and got == sorted(C[n]['id'] for n in ('codm', 'pip', 'bree', 'cade')), [r[0], got])
ALL = ids(r)
r = give('dm', FID, [C['hid']['id']]); HG = ids(r); check('2 the DM may give to the Hidden character', r[0] == 200 and len(HG) == 1, r)
r = lib('codm'); w = [g['to'] for g in r[1].get('waiting', [])]; st = [x['id'] for x in r[1].get('seats', [])]
check('2 the co-DM sees no Hidden seat or gift', C['hid']['id'] not in w and C['hid']['id'] not in st and C['pip']['id'] in w, [w, st])
r = lib('dm'); check('2 …the DM sees both', C['hid']['id'] in [g['to'] for g in r[1].get('waiting', [])] and C['hid']['id'] in [x['id'] for x in r[1].get('seats', [])])
check('2 the co-DM can\'t take back the Hidden character\'s gift (404); the DM can', back('codm', HG[0] if HG else 'x' * 15)[0] == 404 and back('dm', HG[0] if HG else 'x' * 15)[0] == 200)
for g in ALL: back('dm', g)

# ── 3 gifts ──
ODD = new('dm', {'name': 'Odd Blade', 'filter': 'Weapon', 'sheet': {'damage': '1d6', 'dmgType': {'toString': 1, 'valueOf': 1}, 'props': [1, 'Light', None]}}); r = give('dm', (ODD[1] or {}).get('item', {}).get('id', 'x' * 15), [C['pip']['id']])
check('3 an item with a number among its properties: saved and given with the texts only', r[0] == 200 and ODD[1]['item']['sheet'].get('props') == ['Light'] and ODD[1]['item']['sheet'].get('dmgType') == {} and row((ids(r) + ['x' * 15])[0])[1].get('item', {}).get('props') == ['Light'], [ODD, r])
[req('DELETE', '/api/collections/dm_gifts/records/' + g, tok=SU) for g in ids(r)]; drop('dm', (ODD[1] or {}).get('item', {}).get('id', 'x' * 15))
r = give('dm', FID, [C['pip']['id'], C['bree']['id']], 2); GP, GB = (ids(r) + ['x' * 15] * 2)[:2]
x = row(GP)[1]; it = x.get('item') or {}
check('3 the DM gives Pip and Bree 2 each: pending, the snapshot marked dm with the table, picture key and more', r[0] == 200 and x.get('state') == 'pending' and x.get('qty') == 2 and it.get('dm') is True
      and it.get('tbl') == T and it.get('pic') == 'h' + FID and it.get('more') is True and len(it.get('text', '')) == 260 and len(x.get('text', '')) == 2000 and x.get('fromName') == 'Homebrew night', x)
check('3 an unseated to: 400', give('dm', FID, [C['out']['id']])[0] == 400)
r = req('GET', '/api/dmgifts/char/' + C['pip']['id'], tok=tok('pip')); check('3 Pip lists his gift', r[0] == 200 and GP in [g['id'] for g in r[1].get('in', [])], r)
check('3 …Bree can\'t list Pip\'s (404)', req('GET', '/api/dmgifts/char/' + C['pip']['id'], tok=tok('bree'))[0] == 404)
check('3 Cade can\'t accept, refuse, take back or read Pip\'s gift (404)', [act('cade', GP, 'accept')[0], act('cade', GP, 'decline')[0], back('cade', GP)[0], req('GET', '/api/dmgifts/text/' + GP, tok=tok('cade'))[0]] == [404] * 4)
r = act('pip', GP, 'accept'); check('3 Pip accepts', r[0] == 200 and r[1]['gift']['state'] == 'accepted' and r[1]['gift']['item']['name'] == 'Flame Tongue', r)
check('3 Bree refuses: gone', act('bree', GB, 'decline')[0] == 200 and row(GB)[0] == 404)
check('3 Take back of an accepted gift: 404', back('dm', GP)[0] == 404 and row(GP)[1].get('state') == 'accepted')
r = req('GET', '/api/dmgifts/text/' + GP, tok=tok('pip')); check('3 /text: Pip reads all 2,000 characters', r[0] == 200 and len(r[1].get('text', '')) == 2000, r[0])
check('3 …Bree: 404 (not shown to the party)', req('GET', '/api/dmgifts/text/' + GP, tok=tok('bree'))[0] == 404)
body, ct = form({}, [('file', jpeg(300, 300), 'image/jpeg')])
r = req('POST', '/api/board/map/itempic/hb/' + FID, tok=tok('dm'), raw=body, ctype=ct); check('3 the DM puts up the item\'s picture', r[0] == 200, r)
pics = lambda n: req('GET', '/api/collections/item_pics/records?filter=' + q('item="h%s"' % FID), tok=tok(n))[1].get('items', [])
check('3 …Pip (seated) may read it (D10a), an outsider may not', len(pics('pip')) == 1 and len(pics('out')) == 0, [len(pics('pip')), len(pics('out'))])
check('3 …the co-DM\'s upload for the item works too, a player\'s 404', req('POST', '/api/board/map/itempic/hb/' + FID, tok=tok('codm'), raw=body, ctype=ct)[0] == 200
      and req('POST', '/api/board/map/itempic/hb/' + FID, tok=tok('pip'), raw=body, ctype=ct)[0] == 404)
# #960: an item enabled at T with no gift anywhere: only the tables clause can let a seated player read its picture
H2 = req('POST', '/api/collections/homebrew_items/records', {'owner': uid('dm'), 'tables': [T], 'name': 'Quiet lamp', 'filter': 'Other Gear'}, SU)[1].get('id', 'x' * 15)
r = req('POST', '/api/board/map/itempic/hb/' + H2, tok=tok('dm'), raw=body, ctype=ct)
pics2 = lambda n: req('GET', '/api/collections/item_pics/records?filter=' + q('item="h%s"' % H2), tok=tok(n))[1].get('items', [])
check('3 an item enabled at T, no gift: Bree (seated) reads its picture, an outsider doesn\'t (#960)', r[0] == 200 and len(pics2('bree')) == 1 and len(pics2('out')) == 0, [r[0], len(pics2('bree')), len(pics2('out'))])

# ── 4 caps and races ──
seed = lambda to, n: [req('POST', '/api/collections/dm_gifts/records', {'table': T, 'to': to, 'hb': FID, 'state': 'pending', 'qty': 1, 'item': {'name': 'Seed'}}, SU)[1].get('id') for _ in range(n)]
S19 = seed(C['pip']['id'], 19)
out = []; th = [threading.Thread(target=lambda: out.append(give('dm', FID, [C['pip']['id']]))) for _ in range(5)]
[t.start() for t in th]; [t.join() for t in th]
check('4 five gives at once to Pip at 19 pending: one lands, four 400', sorted(o[0] for o in out) == [200, 400, 400, 400, 400], [o[0] for o in out])
check('4 Pip\'s 21st pending: 400', give('dm', FID, [C['pip']['id']])[0] == 400)
for g in S19 + sum((ids(o) for o in out), []): back('dm', g)
s3, m3 = req('POST', '/api/tables', {'name': 'Big library', 'dm': True}, tok('dm3')); T3 = m3['table']['id']
for i in range(99): req('POST', '/api/collections/homebrew_items/records', {'owner': uid('dm3'), 'tables': [T3], 'name': 'Item %d' % i, 'filter': 'Other Gear'}, SU)
out = []; th = [threading.Thread(target=lambda i=i: out.append(new('dm3', {'name': 'Race %d' % i}, T3))) for i in range(5)]
[t.start() for t in th]; [t.join() for t in th]
check('4 five creates at once at 99 items: one lands (the 100th), four 400', sorted(o[0] for o in out) == [200, 400, 400, 400, 400], [o[0] for o in out])
check('4 …the 101st: 400', new('dm3', {'name': 'One more'}, T3)[0] == 400)

# ── 5 a DM change (O4b, O6a) ──
r = give('dm', FID, [C['pip']['id'], C['bree']['id'], C['cade']['id'], C['codm']['id']]); K = ids(r)
check('(set-up: four pending gifts before the DM change)', len(K) == 4, r)
s1 = req('PATCH', '/api/collections/tables/records/' + T, {'dm': ''}, SU)[0]          # the DM's end (as endDm, the re-check)
s2 = req('PATCH', '/api/collections/tables/records/' + T, {'dm': uid('dm2')}, SU)[0]   # a new DM's claim
s3 = req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']['id']}, tok('dm2'))[0]
check('(set-up: the DM ends, a new DM claims the table and names the co-DM again)', [s1, s2, s3] == [200] * 3, [s1, s2, s3])
check('5 Pip accepts a kept pending gift', act('pip', K[0], 'accept')[0] == 200 if K else False)
check('5 Bree refuses one', act('bree', K[1], 'decline')[0] == 200 if K else False)
check('5 the old DM\'s Take back: 404', back('dm', K[2])[0] == 404 if K else False)
check('5 the new DM takes back a third', back('dm2', K[2])[0] == 200 if K else False)
check('5 the seated co-DM takes back a fourth', back('codm', K[3])[0] == 200 if K else False)
got = [patch('dm2', FID, dict(FLAME, updated=F.get('updated')))[0], give('dm2', FID, [C['pip']['id']])[0], drop('dm2', FID)[0], lib('dm2')[1].get('items')]
check('5 the new DM can\'t edit, give or delete the old DM\'s items (404), nor list them', got == [404, 404, 404, []], got)
check('5 …nor the co-DM now (the items are the old DM\'s)', patch('codm', FID, dict(FLAME, updated=F.get('updated')))[0] == 404)
check('5 the old DM, no longer DM there, can\'t give at T (404)', give('dm', FID, [C['pip']['id']])[0] == 404)
# the old DM deletes the item: its pending gifts and picture go, the accepted ones stay (O5a)
PEND = seed(C['bree']['id'], 1)
r = drop('dm', FID); acc = row(GP)[1]
check('5 the old DM deletes the item: its pending gift and picture go, accepted gifts stay', r[0] == 200 and row(PEND[0])[0] == 404 and acc.get('state') == 'accepted' and acc.get('hb') == ''
      and len(req('GET', '/api/collections/item_pics/records?filter=' + q('item="h%s"' % FID), tok=SU)[1].get('items', [])) == 0, [r, acc.get('hb')])
check('5 …and Pip still reads its text', len(req('GET', '/api/dmgifts/text/' + GP, tok=tok('pip'))[1].get('text', '')) == 2000)
sys.exit(0 if all_ok() else 1)
