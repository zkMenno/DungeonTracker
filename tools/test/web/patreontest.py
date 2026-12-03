# Server test of Patreon supporters on a real server (#647; server/patreon.go, pb_migrations/1765120000_patreon_links.js,
# pb_hooks/scenes_utils.js quotaOf, board_handouts.go quotaFor). Why: the Go unit test (server/patreon_test.go) can't
# run the JS migration or the JS hooks, and the quota lives in both languages. Each check fails without its part:
#   • the migration makes patreon_links server-only: neither its owner nor another player reads it (REVIEW.md R5),
#     and a player can't make one for themselves
#   • an active link raises the quota on both sides: the JS storage line (handout info) and a Go map upload past 200 MB
#   • lapsed: back to 200 MB, nothing deleted (the map and the link stay), new uploads past it refused
#   • the account going takes its link with it
#   • with no Patreon client set (a dev or test server) the Patreon routes answer 404
# Links are written by the test superuser here (the real ones come from the Patreon round trip, server/patreon_test.go).
# Run: python3 tools/test/web/patreontest.py [server URL], or bash tools/verify.sh patreontest.
import json, os, random, sys, urllib.parse, uuid
import functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, check, jpeg, all_ok
import _http
ADDR = '10.252.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR, timeout=120)
RUN = uuid.uuid4().hex[:5]
MB = 1024 * 1024
SU = _su()

def user(n): return _http.user('pt' + n + RUN)
def upmap(table, tok, data):
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k)

(td, idm), (tx, idx) = user('dm'), user('other')
T = req('POST', '/api/tables', {'name': 'Patrons ' + RUN, 'dm': True}, td)[1]['table']['id']
info = lambda: req('POST', '/api/board/handout', {'table': T, 'op': 'info'}, td)[1]
check('set-up: 200 MB, nothing stored', info().get('quota') == 200 * MB, info())

# ── Server-only ────────────────────────────────────────────────────────────────────────────
pid = str(random.randint(10**8, 10**9))
s, L = req('POST', '/api/collections/patreon_links/records', {'user': idm, 'patreon_id': pid, 'tier': '111', 'active': True, 'plus_mb': 500, 'cap_mb': 1024}, SU)
check('the superuser can write a link (the migration made the collection)', s == 200 and L.get('id'), [s, L])
LID = L.get('id', 'x')
for who, tok in (('its owner', td), ('another player', tx)):
    s1, a = req('GET', '/api/collections/patreon_links/records', tok=tok)
    s2, b = req('GET', '/api/collections/patreon_links/records/' + LID, tok=tok)
    check('%s reads no link through the records API' % who, pid not in json.dumps([a, b]) and s1 != 200 and s2 != 200, [s1, a, s2, b])
s, r = req('POST', '/api/collections/patreon_links/records', {'user': idx, 'patreon_id': '1', 'active': True, 'plus_mb': 100000, 'cap_mb': 100000}, tx)
check('a player can\'t give themselves a link', s != 200, [s, r])
s, r = req('PATCH', '/api/collections/patreon_links/records/' + LID, {'plus_mb': 100000, 'cap_mb': 100000}, td)
check('…nor raise their own', s != 200, [s, r])

# ── Active: more room, on both sides ───────────────────────────────────────────────────────────────
check('active €1.99: the storage line (JS) says 700 MB', info().get('quota') == 700 * MB, info())
s, r = upmap(T, td, jpeg(1200, 800)); MID = r.get('id', '') if s == 200 else ''
check('a map upload works', bool(MID), [s, r])
req('PATCH', '/api/collections/board_maps/records/' + MID, {'bytes': 300 * MB}, SU)
s, r = upmap(T, td, jpeg(1200, 800)); M2 = r.get('id', '') if s == 200 else ''
check('…and with 300 MB stored, another one fits (Go reads the link too)', bool(M2), [s, r])
s, me = req('GET', '/api/patreon/me', tok=td)
check('with no Patreon client set, the Patreon routes answer 404', s == 404, [s, me])

# ── Lapsed: back to 200 MB, nothing deleted ─────────────────────────────────────────────────────────
req('PATCH', '/api/collections/patreon_links/records/' + LID, {'active': False, 'plus_mb': 0, 'cap_mb': 0}, SU)
check('lapsed: the storage line is back to 200 MB', info().get('quota') == 200 * MB, info())
s, r = upmap(T, td, jpeg(1200, 800))
check('…a new map past it is refused', s == 400 and 'fill your storage' in json.dumps(r), [s, r])
s1, _ = req('GET', '/api/collections/board_maps/records/' + MID, tok=SU); s2, _ = req('GET', '/api/collections/board_maps/records/' + M2, tok=SU)
s3, _ = req('GET', '/api/collections/patreon_links/records/' + LID, tok=SU)
check('…and nothing was deleted: both maps and the link stay', (s1, s2, s3) == (200, 200, 200), [s1, s2, s3])

# ── The account goes, its link with it ─────────────────────────────────────────────────────────────
for m in (MID, M2): req('DELETE', '/api/collections/board_maps/records/' + m, tok=SU)
req('DELETE', '/api/collections/users/records/' + idm, tok=SU)
s, _ = req('GET', '/api/collections/patreon_links/records/' + LID, tok=SU)
check('a deleted account\'s link is gone', s == 404, s)
req('DELETE', '/api/collections/users/records/' + idx, tok=SU)
print("ALL PASS" if all_ok() else "SOME FAILED"); sys.exit(0 if all_ok() else 1)
