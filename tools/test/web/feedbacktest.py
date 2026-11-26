# Server test: feedback screenshots and the staff feedback workbench (#188; server/feedback_shots.go,
# pb_hooks/feedback.pb.js, pb_hooks/admin.pb.js, pb_migrations/1764000000_feedback_workbench.js).
# Why: a screenshot is personal data from a player's screen, so this pins what Menno decided on 14 Nov and the
# Privacy page promises:
#   • only signed-in players attach (signed out 401), up to 3, JPEG/PNG/WebP, 5 MB each and 8 MB together
#   • each is stored as a new JPEG, at most 2,000 px on its longest side, upright, with no metadata (the fixture photo
#     carries GPS, camera and a rotate tag)
#   • nobody but staff (with the authenticator app set up) and the superuser reads them: not the sender, not another
#     player, not signed out, not through PocketBase's own file route; the records API can't upload them or set a
#     status, staff note, issue or closed date
#   • staff list and filter notes, change the status (Done and Won't do set `closed`, reopening clears it), the staff
#     note and the issue number; logged without any text
#   • the files leave the disk with the note: Delete, 90 days after closing (open notes stay), the account going
#   • "Download my data" gets each note's status and screenshot count, not the staff note; the mail gets the count
#   • tries at a note with screenshots are limited: 10 per account and 20 per address in 10 minutes
#   • a busy screenshot that comes out over 2 MB is saved at a lower quality, not refused (independent review)
# Runs after the browser tests in tools/test.sh (it uses up much of this address's 20 tries in 10 minutes).
# Needs the server's data folder (PB_DATA, default /home/claude/pbtest/pb_data) and, for the mail check, the fake mail
# server's file (MAILSINK, default /tmp/mailsink.txt).
# Run: python3 tools/test/web/feedbacktest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/test.sh web.
import io, json, os, sqlite3, sys, time, urllib.error, urllib.request, uuid
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
DATA = os.environ.get('PB_DATA') or os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data')
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()

# One request: (status, parsed JSON or raw bytes, headers). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b, hd = f.status, f.read(), f.headers
    except urllib.error.HTTPError as e: s, b, hd = e.code, e.read(), e.headers
    except (urllib.error.URLError, ConnectionError): return 0, 'cut off', {}
    try: return s, json.loads(b or b'null'), hd
    except ValueError: return s, b, hd
# A multipart body: text fields, then files [(name, bytes, type)]: (bytes, content type)
def form(fields, files):
    k = uuid.uuid4().hex; out = b''
    for f, v in fields.items(): out += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, f, v)).encode()
    for i, (name, data, t) in enumerate(files):
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="s%d"\r\nContent-Type: %s\r\n\r\n' % (k, name, i, t)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k
TRIES = [0]   # player A's tries at POST /api/feedback/shots that reach the route (each counts towards the account's 10 in 10 minutes)
def send(tok, files, fields=None, counted=True):
    TRIES[0] += counted and tok == ta
    return req('POST', '/api/feedback/shots', None, tok, *form(fields or {'kind': 'bug', 'text': 'Screenshot test', 'page': '/x'}, files))
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + str(got)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)
    d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]; return d['token'], d['record']['id']
# A staff account (made by the superuser, signed in by impersonation: the two-step sign-in has its own test,
# admintest.py); app=False: one that hasn't set up the authenticator app yet
STAFF = []
def staff(n, app=True):
    s, st, _ = req('POST', '/api/collections/staff/records', {'email': n + '@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
        'role': 'moderator', 'name': n, **({'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'} if app else {})}, SU)
    STAFF.append(st['id']); return req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
png = lambda w, h, mode='RGBA': (lambda b: (Image.new(mode, (w, h), (40, 90, 160, 120) if mode == 'RGBA' else (40, 90, 160)).save(b, 'PNG'), b.getvalue())[1])(io.BytesIO())
FB = req('GET', '/api/collections/feedback', tok=SU)[1]['id']
disk = lambda rid, name: os.path.join(DATA, 'storage', FB, rid, name)
def rec(rid): return req('GET', '/api/collections/feedback/records/' + rid, tok=SU)[1]
# PocketBase removes a deleted record's files just after the delete: wait up to 3 s for them to go
def gone(paths):
    for _ in range(30):
        if not any(os.path.exists(p) for p in paths): return True
        time.sleep(0.1)
    return False
def db(sql, args=()):
    c = sqlite3.connect(os.path.join(DATA, 'data.db')); c.execute(sql, args); c.commit(); c.close()

# The records API's own limit on feedback (5 per 10 minutes per address, 1761800000_feedback.js) is raised while this
# runs: the checks below send more than that, and the browser tests before it send some too. Put back at the end.
RL = req('GET', '/api/settings', tok=SU)[1]['rateLimits']
req('PATCH', '/api/settings', {'rateLimits': {**RL, 'rules': [dict(r, maxRequests=200) if r['label'] == 'feedback:create' else r for r in RL['rules']]}}, SU)
# mail to the fake mail server (tools/mailsink.py, started by tools/test.sh), as admintest.py does
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'},
    'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)
ta, ia = user('fbshotA'); tb, ib = user('fbshotB'); tc, ic = user('fbshotC')
TS, TN = staff('fbstaff'), staff('fbstaffnoapp', app=False)

# ── Who may attach, and what ──
s, d, _ = send(None, [('shot', PHOTO, 'image/jpeg')], counted=False); check('signed out, a note with screenshots is refused', s == 401, s)
s, d, _ = send(TS, [('shot', PHOTO, 'image/jpeg')], counted=False); check('…and so is staff (only players send feedback)', s in (401, 403), s)
s, d, _ = req('POST', '/api/collections/feedback/records', {'kind': 'bug', 'text': 'signed out, no screenshots'}); check('signed out, a note without screenshots still goes in (records API)', s == 200, d)
s, d, _ = send(ta, []); check('no screenshot: refused (that note goes through the records API)', s == 400, d)
s, d, _ = send(ta, [('shot', PHOTO, 'image/jpeg')] * 4); check('four screenshots: refused', s == 400 and 'Three' in str(d), d)
s, d, _ = send(ta, [('shot', b'just some text, not a picture', 'image/jpeg')]); check('not a picture: refused', s == 400, d)
s, d, _ = send(ta, [('shot', b'\xff\xd8' + os.urandom(5 * 2**20 + 10), 'image/jpeg')]); check('one over 5 MB: refused', s == 413, s)
s, d, _ = send(ta, [('shot', os.urandom(3 * 2**20), 'image/png')] * 3, counted=False); check('over 8 MB together: refused', s in (413, 0), s)
bomb = io.BytesIO(); Image.new('L', (12000, 12000)).save(bomb, 'PNG', optimize=True)
s, d, _ = send(ta, [('shot', bomb.getvalue(), 'image/png')]); check('a small file that unpacks into a huge picture: refused', s == 400, (s, d, len(bomb.getvalue())))

# ── A good one: the photo (GPS, camera, rotate tag) and a wide PNG with see-through parts ──
s, d, _ = send(ta, [('shot', PHOTO, 'image/jpeg'), ('shot', png(3000, 1000), 'image/png')],
    {'kind': 'bug', 'text': 'The roll card overlaps', 'page': '/1234', 'device': 'test', 'author': ib, 'status': 'done', 'staff_note': 'x'})
check('a signed-in player sends a note with two screenshots', s == 200 and d.get('shots') == 2, d)
fid = d.get('id', ''); r1 = rec(fid)
check('…the author is the sender, whatever the form says', r1.get('author') == ia, r1.get('author'))
check('…status New, no staff note: form fields for those are ignored', r1.get('status') == 'new' and not r1.get('staff_note') and not r1.get('closed'), r1)
names = r1.get('shots') or []
files = [open(disk(fid, n), 'rb').read() if os.path.exists(disk(fid, n)) else b'' for n in names]
check('…both are on the disk', len(files) == 2 and all(files), names)
ims = [Image.open(io.BytesIO(f)) for f in files if f]
check('…both stored as JPEG', len(ims) == 2 and all(i.format == 'JPEG' for i in ims), [i.format for i in ims])
check('…the photo turned upright, its size kept (1600 × 1200 with a rotate tag → 1200 × 1600)', ims and ims[0].size == (1200, 1600), ims and ims[0].size)
check('…the wide one scaled to 2,000 px on its longest side (3000 × 1000 → 2000 × 666)', len(ims) > 1 and ims[1].size[0] == 2000 and ims[1].size[1] in (666, 667), len(ims) > 1 and ims[1].size)
check('…no metadata left: no EXIF, no GPS, no camera, no comment', all(not i.getexif() and b'Exif' not in f and b'GPS' not in f and 'comment' not in i.info for i, f in zip(ims, files)),
      [(dict(i.getexif()), list(i.info)) for i in ims])
check('…see-through parts laid on white', len(ims) > 1 and min(ims[1].convert('RGB').getpixel((10, 10))) > 100, len(ims) > 1 and ims[1].convert('RGB').getpixel((10, 10)))

noise = io.BytesIO(); Image.frombytes('RGB', (1900, 1900), os.urandom(1900 * 1900 * 3)).save(noise, 'JPEG', quality=92)
s, dn, _ = send(ta, [('shot', noise.getvalue(), 'image/jpeg')]); nn = rec(dn.get('id', '')).get('shots', []) if s == 200 else []
check('a busy screenshot (pure noise) still fits: saved at a lower quality, at most 2 MB', s == 200 and nn and os.path.getsize(disk(dn['id'], nn[0])) <= 2 << 20, (s, dn))
if s == 200: req('DELETE', '/api/collections/feedback/records/' + dn['id'], tok=SU)
# ── Nobody but staff and the superuser writes or reads them ──
body, ct = form({'kind': 'bug', 'text': 'through the records API', 'author': ia}, [('shots', PHOTO, 'image/jpeg')])
s, d, _ = req('POST', '/api/collections/feedback/records', None, ta, body, ct); check('the records API refuses screenshots from a player', s == 400, d)
s, d, _ = req('POST', '/api/collections/feedback/records', None, SU, body, ct); check('…and from the superuser (only processed pictures are stored)', s == 400, d)
for f, v in [('status', 'done'), ('staff_note', 'mine'), ('issue', 7), ('closed', '2026-01-01 00:00:00.000Z')]:
    s, d, _ = req('POST', '/api/collections/feedback/records', {'kind': 'bug', 'text': 'sets ' + f, 'author': ia, f: v}, ta)
    check('the records API refuses a player setting ' + f, s == 400, d)
shot = '/api/admin/feedback/%s/shots/%s' % (fid, names[0] if names else 'x')
for who, t in [('signed out', None), ('the sender', ta), ('another player', tb), ('staff without the authenticator app', TN)]:
    s, d, _ = req('GET', shot, tok=t); check('a screenshot isn’t served to ' + who, s == 404, s)
s, d, h = req('GET', shot, tok=TS)
check('staff get the screenshot, as a JPEG, never cached', s == 200 and isinstance(d, bytes) and d[:2] == b'\xff\xd8' and 'no-store' in (h.get('Cache-Control') or ''), (s, h.get('Cache-Control')))
s, d, _ = req('GET', '/api/admin/feedback/%s/shots/%s' % (fid, 'other.jpg'), tok=TS); check('…only a name the note really has', s == 404, s)
s, ft, _ = req('POST', '/api/files/token', {}, ta)
s, d, _ = req('GET', '/api/files/%s/%s/%s?token=%s' % (FB, fid, names[0] if names else 'x', (ft or {}).get('token', '')))
check('PocketBase’s own file route doesn’t serve it to the sender', s in (403, 404), s)
s, d, _ = req('GET', '/api/collections/feedback/records/' + fid, tok=ta); check('…nor the note itself', s in (403, 404), s)
# the sender's own copy, for "Download my data" (#381, DT-PRIV-001): their own note's names only, never anyone else's
own = '/api/account/feedback/%s/shots/%s' % (fid, names[0] if names else 'x')
s, d, h = req('GET', own, tok=ta)
check('the sender gets their own screenshot back for Download my data, as a JPEG, never cached (#381)', s == 200 and isinstance(d, bytes) and d[:2] == b'\xff\xd8' and 'no-store' in (h.get('Cache-Control') or ''), (s, h.get('Cache-Control')))
for who, t in [('signed out', None), ('another player', tb), ('staff (they have their own route)', TS)]:
    s, d, _ = req('GET', own, tok=t); check('…not to ' + who, s in (401, 403, 404), s)
s, d, _ = req('GET', '/api/account/feedback/%s/shots/%s' % (fid, 'other.jpg'), tok=ta); check('…only a name the note really has', s == 404, s)
s, d, _ = req('GET', '/api/account/feedback', tok=ta); it = next((x for x in (d or {}).get('items', []) if x.get('id') == fid), {})
check('…and the list for the file names them', it.get('shots') == names and it.get('screenshots') == len(names), it)

# ── The workbench ──
s, d, _ = req('GET', '/api/admin/feedback', tok=ta); check('players don’t get the feedback list', s in (403, 404), s)
s, d, _ = req('GET', '/api/admin/feedback', tok=TN); check('…nor staff without the authenticator app', s in (403, 404), s)
s, d, _ = req('GET', '/api/admin/feedback', tok=TS); it = next((x for x in (d or {}).get('items', []) if x['id'] == fid), None)
check('staff list open notes, with status, sender and screenshot names', s == 200 and it and it['status'] == 'new' and it['by'] and it['shots'] == names and 'note' in it, it)
ids = lambda q: [x['id'] for x in req('GET', '/api/admin/feedback?' + q, tok=TS)[1].get('items', [])]
check('…filtered by kind (idea hides the bug)', fid in ids('kind=bug') and fid not in ids('kind=idea'), None)
upd = lambda b, t=TS: req('POST', '/api/admin/feedback/' + fid, b, t)
s, d, _ = upd({'status': 'seen'}); check('staff set Seen', s == 200 and d['item']['status'] == 'seen' and not d['item']['closed'], d)
check('…the Seen filter shows it, New doesn’t', fid in ids('status=seen') and fid not in ids('status=new'), None)
s, d, _ = upd({'status': 'done'}); closed = (d or {}).get('item', {}).get('closed')
check('Done keeps the note and dates it closed', s == 200 and d['item']['status'] == 'done' and closed and os.path.exists(disk(fid, names[0])), d)
check('…the Done filter shows it, the open list doesn’t', fid in ids('status=done') and fid not in ids('') and fid in ids('status=all'), None)
s, d, _ = upd({'status': 'wontdo'}); check('Done → Won’t do keeps the closing date', s == 200 and d['item']['closed'] == closed, d)
s, d, _ = upd({'status': 'planned'}); check('reopening (Planned) clears it', s == 200 and not d['item']['closed'], d)
s, d, _ = upd({'status': 'archived'}); check('an unknown status is refused', s == 400, d)
s, d, _ = upd({'note': '  Repro on iPhone SE, see #188  '}); check('staff write a note', s == 200 and d['item']['note'] == 'Repro on iPhone SE, see #188', d)
s, d, _ = upd({'note': 'x' * 2001}); check('…at most 2,000 characters', s == 400, d)
s, d, _ = upd({'issue': '#188'}); check('staff link the GitHub issue (“#188” → 188)', s == 200 and d['item']['issue'] == 188, d)
s, d, _ = upd({'issue': 'abc'}); check('…digits only', s == 400, d)
s, d, _ = upd({'issue': '1234567'}); check('…six at most', s == 400, d)
s, d, _ = upd({'status': 'done'}, ta); check('players can’t change a note', s in (403, 404), s)
s, lg, _ = req('GET', '/api/collections/admin_log/records?filter=' + urllib.request.quote('action="feedback-edit"') + '&perPage=50', tok=SU)
rows = (lg or {}).get('items', [])
check('the changes are in the staff log, without any text', len(rows) >= 5 and not any('iPhone' in (x.get('detail') or '') or 'overlaps' in (x.get('detail') or '') for x in rows), [x.get('detail') for x in rows])

s, d, _ = req('PATCH', '/api/collections/feedback/records/' + fid, {'status': 'wontdo'}, SU)
check('a status set by the superuser (dashboard) dates it closed too, for the 90-day clean-up', s == 200 and d.get('closed'), d)
s, d, _ = req('PATCH', '/api/collections/feedback/records/' + fid, {'status': 'planned'}, SU)
check('…and reopening there clears it', s == 200 and not d.get('closed'), d)
# ── What the sender gets back ──
s, d, _ = req('GET', '/api/account/feedback', tok=ta); mine = next((x for x in (d or {}).get('items', []) if x['text'] == 'The roll card overlaps'), None)
check('“Download my data” has the status and the screenshot count, not the staff note (the pictures come from the sender\'s own route, #381)', mine and mine.get('status') == 'planned' and mine.get('screenshots') == 2 and 'iPhone' not in json.dumps(mine), mine)
if os.path.exists(SINK):
    mail = [p for p in open(SINK, encoding='utf8', errors='replace').read().split('=== TO ') if 'The roll card overlaps' in p]
    check('the support mail says how many screenshots came with it', mail and 'Screenshots:' in mail[-1] and '2 (in the Site admin' in mail[-1], mail[-1][:600] if mail else None)

# ── The files go with the note ──
s, d, _ = req('DELETE', '/api/admin/feedback/' + fid, tok=TS)
check('staff Delete removes the note and its screenshots from the disk', s == 200 and names and gone([disk(fid, n) for n in names]) and req('GET', '/api/collections/feedback/records/' + fid, tok=SU)[0] == 404, s)
s, d2, _ = send(tb, [('shot', PHOTO, 'image/jpeg')]); f2 = d2.get('id', ''); n2 = rec(f2).get('shots', [])
req('POST', '/api/admin/feedback/' + f2, {'status': 'done'}, TS)
s, d3, _ = req('POST', '/api/collections/feedback/records', {'kind': 'idea', 'text': 'closed 89 days ago'}, SU); f3 = d3['id']
s, d4, _ = req('POST', '/api/collections/feedback/records', {'kind': 'idea', 'text': 'open, 100 days old'}, SU); f4 = d4['id']
db("UPDATE feedback SET closed = strftime('%Y-%m-%d %H:%M:%fZ','now','-91 days') WHERE id = ?", (f2,))
db("UPDATE feedback SET status = 'done', closed = strftime('%Y-%m-%d %H:%M:%fZ','now','-89 days') WHERE id = ?", (f3,))
db("UPDATE feedback SET created = strftime('%Y-%m-%d %H:%M:%fZ','now','-100 days') WHERE id = ?", (f4,))
s, _, _ = req('POST', '/api/crons/feedback-cleanup', {}, SU); check('the daily feedback clean-up runs', s == 204, s)
for _ in range(50):   # the cron route runs the job in the background: wait up to 5 s for it
    if req('GET', '/api/collections/feedback/records/' + f2, tok=SU)[0] == 404: break
    time.sleep(0.1)
check('a note closed 91 days ago is deleted, with its screenshot', req('GET', '/api/collections/feedback/records/' + f2, tok=SU)[0] == 404 and n2 and gone([disk(f2, n2[0])]), n2)
check('…one closed 89 days ago stays, and so does an open one of 100 days', all(req('GET', '/api/collections/feedback/records/' + i, tok=SU)[0] == 200 for i in (f3, f4)), None)
for i in (f3, f4): req('DELETE', '/api/collections/feedback/records/' + i, tok=SU)
s, d5, _ = send(tc, [('shot', PHOTO, 'image/jpeg')]); f5 = d5.get('id', ''); n5 = rec(f5).get('shots', [])
s, _, _ = req('DELETE', '/api/collections/users/records/' + ic, tok=SU)
check('deleting the account deletes the note and its screenshot', s == 204 and n5 and gone([disk(f5, n5[0])]) and req('GET', '/api/collections/feedback/records/' + f5, tok=SU)[0] == 404, (s, n5))

# ── The limit: 10 tries in 10 minutes per account and per address ──
# (player A's own limit; the address's 20 leaves room for the browser tests before this one)
left, got = 10 - TRIES[0], []
while len(got) <= left and 429 not in got: got.append(send(ta, [('shot', png(20, 20, 'RGB'), 'image/png')])[0])
check('tries at a note with screenshots are limited (10 in 10 minutes per account)', len(got) == left + 1 and got[-1] == 429 and set(got[:-1]) <= {200}, (TRIES[0], got))
for x in req('GET', '/api/admin/feedback?status=all', tok=TS)[1].get('items', []):
    if x['text'] == 'Screenshot test': req('DELETE', '/api/admin/feedback/' + x['id'], tok=TS)
req('PATCH', '/api/settings', {'rateLimits': RL}, SU)
for i in STAFF: req('DELETE', '/api/collections/staff/records/' + i, tok=SU)   # (other tests count the staff accounts)
print('ALL GREEN' if ok else 'SOMETHING FAILED'); sys.exit(0 if ok else 1)
