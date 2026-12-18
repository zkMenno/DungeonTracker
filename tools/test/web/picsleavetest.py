# Server test of the campaign and item pictures of someone who stops being DM-like at a table (#771; server/
# board_handouts.go handoutBytes, server/pb_hooks/scenes_utils.js storedBytes, table_utils.js forgetDm; spec: the
# project doc claude/walls-privacy-spec.md "#771 nits"; Menno 9 Dec: keep the pictures, stop counting them).
# Why: removing a campaign or item picture needs the DM or the co-DM, so one who stepped down (or was taken over, or
# unset as co-DM) can't remove theirs; they kept paying storage for it, and the file outlived their account.
# Each check fails without its rule:
#   • while the DM: the picture counts against them (the storage the scenes list shows)
#   • after a takeover (tables.dm set to another, as /api/dm/leave, a claim and the nightly re-check all do): it
#     no longer counts, and the picture stays on the table for the players
#   • deleting the old DM's account removes it, though they no longer run that table
# The same rule for a co-DM and the Go side's sum: server/campaign_image_test.go TestCampImgCountsOnlyWhileDmLike.
# Run: python3 tools/test/web/picsleavetest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import os, sys, uuid, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, user, check, jpeg, all_ok
SU = _su(); n = uuid.uuid4().hex[:6]
(td, idd), (tp, ip) = user('plvd' + n), user('plvp' + n)
T1 = req('POST', '/api/tables', {'name': 'Leave test', 'dm': True}, td)[1]['table']['id']
T2 = req('POST', '/api/tables', {'name': 'Still mine', 'dm': True}, td)[1]['table']['id']
req('POST', '/api/board/open', {'table': T2}, td)
k = uuid.uuid4().hex
body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="c.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + jpeg(800, 500) + ('\r\n--%s--\r\n' % k).encode()
s, up = req('POST', '/api/board/map/campimg/' + T1, tok=td, raw=body, ctype='multipart/form-data; boundary=' + k)
pics = lambda: req('GET', '/api/collections/table_pics/records?filter=' + urllib.parse.quote('table="%s"' % T1), tok=SU)[1].get('items', [])
used = lambda: req('POST', '/api/board/scene', {'table': T2, 'op': 'list'}, td)[1].get('used')
P = (pics() or [{}])[0]
check('set-up: the DM puts up a campaign picture on their table', s == 200 and P.get('bytes', 0) > 0, [s, up])
u0 = used(); check('while they run the table, it counts against them', isinstance(u0, int) and u0 >= P.get('bytes', 0) > 0, [u0, P.get('bytes')])
s, _ = req('PATCH', '/api/collections/tables/records/' + T1, {'dm': ip}, SU)
u1 = used(); check('taken over (another DM now): it no longer counts against them', s == 200 and u1 == u0 - P['bytes'], [s, u0, u1, P.get('bytes')])
check('…and the picture stays on the table for the players', [x['id'] for x in pics()] == [P.get('id')], pics())
s, _ = req('DELETE', '/api/collections/users/records/' + idd, tok=SU)
check('their account deleted: the picture goes, though they no longer ran that table', s == 204 and pics() == [], [s, pics()])
print('\nall pictures-leave checks passed' if all_ok() else '\nSOME PICTURES-LEAVE CHECKS FAILED')
sys.exit(0 if all_ok() else 1)
