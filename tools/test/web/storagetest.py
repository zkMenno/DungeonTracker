# Server test of the storage line's numbers (#294; server/storage_usage.go GET /api/storage, board_handouts.go
# handoutBytes and quotaFor). Why: it reads stored sizes for the signed-in account, so it must never show anyone else's
# and must say the same as the upload routes check. Each check fails without its part:
#   • signed out: 401, no numbers
#   • a new account: 0 of 200 MB; an id in the address changes nothing (only the caller's own numbers)
#   • used is the sum of the account's uploads (a map, an enemy picture), as boardquotatest sums them
#   • another player's line doesn't move when the DM uploads
#   • an admin's storage_mb and an active Patreon link raise quota
#   • an account over its quota (D5: old uploads kept) gets used > quota, no error
#   • a co-DM's campaign picture counts on the co-DM's own line, not the DM's
# Accounts made by the test superuser (REVIEW.md R11). Run: python3 tools/test/web/storagetest.py [server URL], or
# bash tools/verify.sh storagetest.
import os, random, sys, uuid, functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, check, jpeg, form, upmap, all_ok   # the shared test helpers (#534)
import _http
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address
req = functools.partial(_http.req, xff=ADDR, timeout=120)
RUN = uuid.uuid4().hex[:5]
MB = 1024 * 1024
SU = _su()
(td, idm), (tp, ip) = (_http.user('st' + n + RUN) for n in ('dm', 'pl'))
mine = lambda tok, q='': req('GET', '/api/storage' + q, tok=tok)

s, r = req('GET', '/api/storage')
check('signed out: 401, no numbers', s == 401 and 'used' not in r, [s, r])
s, r = mine(td)
check('a new account: 0 of 200 MB', s == 200 and r == {'used': 0, 'quota': 200 * MB}, [s, r])

made = req('POST', '/api/tables', {'name': 'Storage ' + RUN, 'dm': True}, td)[1]; T = made['table']['id']
s, m = upmap(T, td, jpeg(1200, 800), xff=ADDR)
s, raw = req('GET', '/api/collections/board_maps/records/' + m.get('id', 'x'), tok=SU)
check('a map counts: used is its stored size', mine(td)[1].get('used') == raw.get('bytes', -1) > 0, [mine(td)[1], raw.get('bytes')])
s, fp = req('POST', '/api/collections/foe_pics/records', {'owner': idm, 'eid': 'st' + RUN[:4], 'bytes': 3 * MB}, SU)
used = mine(td)[1].get('used')
check('…an enemy picture too: the sum of every upload', used == raw.get('bytes', 0) + 3 * MB, [used, raw.get('bytes')])
s, r = mine(tp, '?id=' + idm + '&user=' + idm)
check('only the caller\'s own numbers: another player asking with the DM\'s id gets their own 0', s == 200 and r.get('used') == 0, [s, r])

req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 300}, SU)
check('an admin\'s storage_mb raises quota', mine(td)[1].get('quota') == 300 * MB, mine(td)[1])
req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 0}, SU)
s, L = req('POST', '/api/collections/patreon_links/records', {'user': idm, 'patreon_id': str(random.randint(10**9, 10**10)), 'tier': '1', 'active': True, 'plus_mb': 500, 'cap_mb': 1024}, SU)
check('an active Patreon link raises quota (200 + 500 MB)', s == 200 and mine(td)[1].get('quota') == 700 * MB, [s, mine(td)[1]])
req('DELETE', '/api/collections/patreon_links/records/' + L.get('id', 'x'), tok=SU)

req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 1}, SU)
s, r = mine(td)
check('over its quota (old uploads kept): used > quota, no error', s == 200 and r.get('used', 0) > r.get('quota', 0) == 1 * MB, [s, r])
req('PATCH', '/api/collections/users/records/' + idm, {'storage_mb': 0}, SU)
req('DELETE', '/api/collections/foe_pics/records/' + fp.get('id', 'x'), tok=SU)

# ── A co-DM's campaign picture counts on the co-DM's own line ──────────────────────────────
s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': ip, 'data': {'id': 900000003}, 'visibility': 'party'}, tp)
req('POST', '/api/tables/join', {'code': made['code'], 'character': c.get('id', '')}, tp)
s, _ = req('POST', '/api/tables/codm', {'table': T, 'character': c.get('id', '')}, td)
dm0 = mine(td)[1].get('used')
body, ct = form({}, [('file', jpeg(1400, 900), 'image/jpeg')])
s, up = req('POST', '/api/board/map/campimg/' + T, tok=tp, raw=body, ctype=ct)
s2, pic = req('GET', '/api/collections/table_pics/records/' + up.get('id', 'x'), tok=SU)
check('a co-DM\'s campaign picture counts on the co-DM\'s line, not the DM\'s', s == 200 and mine(tp)[1].get('used') == pic.get('bytes', -1) > 0 and mine(td)[1].get('used') == dm0,
      [s, up, mine(tp)[1], pic.get('bytes'), mine(td)[1], dm0])

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
