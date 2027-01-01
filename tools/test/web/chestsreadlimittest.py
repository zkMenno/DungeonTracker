# Server test: GET /api/chests has its own per-account read limit (security audit 1 Jan 2027, finding 1). Before the
# fix the GET route had no allowSave call, so a signed-in table member could read the chest list as fast as the
# network allowed (only the per-IP limit slowed it). Now it spends a 120-reads-a-minute budget on its own
# "chests-read" key, separate from the 120-writes budget the POST/open/pick routes share.
# This check FAILS on a server without the fix: 150 reads all come back 200, no 429.
# The server runs with per-IP limits off (tools/verify.sh default), so only the new per-account read limit can trip.
# Accounts made by the test superuser (REVIEW.md R11).
# Run: python3 tools/test/web/chestsreadlimittest.py [server URL], or bash tools/verify.sh chestsreadlimittest
import os, sys, uuid, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, user, check, all_ok
q = urllib.parse.quote
RUN = uuid.uuid4().hex[:5]

dm = user('crl' + RUN)                       # (token, id)
# the DM's own campaign table: dmLike passes, so GET /api/chests answers 200 with an empty list
s, t = req('POST', '/api/collections/tables/records',
           {'kind': 'campaign', 'campaign': 'crl' + RUN, 'name': 'CRL', 'dm': dm[1], 'code': ''}, _su())
check('set-up: a campaign table for the DM', s == 200, [s, t])
T = t['id']

# one read works
s, d = req('GET', '/api/chests?table=' + T, tok=dm[0])
check('a read returns the chest list', s == 200 and d.get('chests') == [], [s, d])

# hammer the read: with the 120/min budget the 121st is refused (429); without the fix every read is 200
codes = []
for i in range(150):
    s, _ = req('GET', '/api/chests?table=' + T, tok=dm[0])
    codes.append(s)
n429 = codes.count(429)
n200 = codes.count(200)
check('reads are limited per account (a 429 appears within 150 reads)', n429 > 0, {'200': n200, '429': n429})
check('the limit lets about a minute of normal use through first (>=100 reads before refusing)', n200 >= 100, {'200': n200, '429': n429})

# the write budget is separate: a write is not refused with 429 by the spent read budget (its own "chests" key).
# (the payload need not be valid here; a validation 400 still proves the read limiter didn't block the write)
s, d = req('POST', '/api/chests', {'table': T, 'op': 'save', 'name': 'Box', 'mode': 'each', 'n': 1, 'items': [], 'coins': {}}, dm[0])
check('a write is not blocked by the spent read budget (separate budget, not 429)', s != 429, [s, d])

sys.exit(0 if all_ok() else 1)
