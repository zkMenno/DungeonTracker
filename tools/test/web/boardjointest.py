# Server test of joining a board by its code (#320 and #290, Menno 24 Nov; server/pb_hooks/board_hooks.js join,
# board_utils.js cleanCode). Why: a shared tablet gets onto a table's board with the code the DM's screen shows, and
# two things went wrong with how tries were counted:
#   • #320: 200 wrong codes from everyone together refused every try on the site for 15 minutes, so about 20 addresses
#     could keep every table's tablet out. Now codes are 8 letters (23^8, about 78 billion, shown "ABCD EFGH", typed
#     with or without the space) and there's no site-wide refusal for them. Links made before (6 letters) keep working
#     until they run out; only those still stop at the old site-wide cap.
#   • #290 item 1: every join counted against the address, right or wrong, so one venue's wifi with several tablets
#     re-joining ran out of tries. Now only wrong codes count: slowed after 5, refused after 10 in 15 minutes.
# Uses a code table, its own accounts, and invented addresses in X-Forwarded-For (the server trusts that header, as
# behind Caddy), so it doesn't use up 127.0.0.1's code tries.
# Run against a fresh local server only: python3 tools/test/web/boardjointest.py [server URL], or
#   bash tools/verify.sh boardjointest
import os, hashlib, sys, time, uuid, urllib.error, urllib.parse, urllib.request
import concurrent.futures as cf
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, check, all_ok   # the shared test helpers (#534)
import _http
RUN = uuid.uuid4().hex[:5]
NET = 60 + int(RUN[:2], 16) % 120   # this run's invented addresses: 10.NET.*.*
ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ'

def user(n): return _http.user('bj' + n + RUN)   # the shared helper, with this test's own names
q = urllib.parse.quote
addr = lambda a, b: '10.%d.%d.%d' % (NET, a, b)
def join(code, xff):
    t0 = time.time(); s, d = req('POST', '/api/board/join', {'code': code}, xff=xff); return s, round(time.time() - t0, 1)
def clear_tablets(T):   # the link allows 5 tablets; the superuser takes them off between joins
    for g in req('GET', '/api/collections/board_guests/records?perPage=50&filter=' + q("table='%s'" % T), tok=_su())[1].get('items', []):
        req('DELETE', '/api/collections/board_guests/records/' + g['id'], tok=_su())

# ── Set-up: a code table, its board and the DM's link ───────────────────────────────────────────
td, idd = user('dm')
s, m = req('POST', '/api/tables', {'name': 'Join ' + RUN, 'dm': True}, td); T = m['table']['id']
req('POST', '/api/board/open', {'table': T}, td)
s, L = req('POST', '/api/board/link', {'table': T}, td); code = L.get('code', '')
check('a new board code is 8 letters, without I, L and O', s == 200 and len(code) == 8 and all(c in ABC for c in code), L)
other = next(w for w in ('ZZZZZZZZ', 'YYYYYYYY') if w != code)
# a link made before the change: 6 letters (made by the superuser the way POST /api/board/link stored them)
OLD = ''.join(ABC[int(c, 16) % 23] for c in uuid.uuid4().hex[:6])   # a new one each run
until = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime('%Y-%m-%d %H:%M:%S.000Z')
s, _ = req('POST', '/api/collections/board_links/records', {'table': T, 'code_hash': hashlib.sha256(('board-link:' + OLD).encode()).hexdigest(),
           'made_by': idd, 'expires': until, 'revoked': False}, _su())
check('(set-up: an older 6-letter link)', s == 200, s)

# ── Typing it ───────────────────────────────────────────────────────────────────────────────────────
s, _ = join(code[:4] + ' ' + code[4:], addr(1, 1)); check('the code typed as shown, "ABCD EFGH", opens the board', s == 200, s)
s, _ = join(code.lower(), addr(1, 2)); check('…and without the space, in small letters', s == 200, s)
s, _ = join(OLD.lower(), addr(1, 3)); check('an older 6-letter link keeps working until it runs out', s == 200, s)
s, _ = join(code[:7], addr(1, 4)); check('7 letters: a wrong code (400)', s == 400, s)
clear_tablets(T)

# ── #290: only wrong codes count against an address ───────────────────────────────────────────────
# (POST /api/board/join also takes at most 20 requests a minute from one address, PocketBase's own limit, so the
# refusal after 10 wrong tries is shown from a second address)
one, got = addr(2, 1), []
for i in range(12):
    got.append(join(code, one)[0]); clear_tablets(T)
check('12 right joins from one address in 15 minutes all get in', got == [200] * 12, got)
wrong = [join(other, one) for _ in range(6)]
check('…then its wrong tries 1 to 5 are answered at once and the 6th waits 2 s: the right ones used up none',
      all(s == 400 for s, _ in wrong) and all(t < 1.5 for _, t in wrong[:5]) and wrong[5][1] >= 1.9, wrong)
two = addr(2, 2)
wrong = [join(other, two) for _ in range(10)]
check('wrong tries 1 to 10 from an address are refused as wrong, 6 to 10 each slower than the last',
      all(s == 400 for s, _ in wrong) and wrong[5][1] >= 1.9 and all(b[1] > a[1] for a, b in zip(wrong[5:], wrong[6:])), wrong)
s, _ = join(other, two); check('…the 11th wrong one is refused outright (429)', s == 429, s)
s, _ = join(code, two); check('…and so is the right code from that address, until the 15 minutes are over', s == 429, s)

# ── #320: 20 addresses flooding wrong codes don't lock anyone else out ────────────────────────────────
flood = [addr(3 + a // 200, a % 200 + 1) for a in range(20)]
with cf.ThreadPoolExecutor(40) as ex:
    # 6-letter ones: the strongest flood, as they still count site-wide (10 counted per address: the 200 of the old cap)
    res = list(ex.map(lambda f: join('AAAAAA', f)[0], [f for f in flood for _ in range(11)]))
check('(set-up: 220 wrong codes from 20 addresses; each address ends up refused)', len(res) == 220 and res.count(429) >= 20,
      {'400': res.count(400), '429': res.count(429)})
s, _ = join(code, flood[0]); check('a flooding address stays refused, even with the right code', s == 429, s)
s, _ = join(code, addr(9, 9)); check('the right code from any other address still gets in', s == 200, s)
s, _ = join(code[:4] + ' ' + code[4:], addr(9, 10)); check('…typed as shown, too', s == 200, s)
s, _ = join(OLD, addr(9, 11)); check('an older 6-letter link waits out the flood (the old site-wide cap; links run out within 12 h)', s == 429, s)
print('boardjointest ' + ('OK' if all_ok() else 'FAILED')); sys.exit(0 if all_ok() else 1)
