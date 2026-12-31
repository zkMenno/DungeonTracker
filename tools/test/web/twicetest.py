# Server test: every write, webhook and job fired twice (29 Dec 2026, Menno: "double-click, retry, webhook replay").
# Each case runs two ways on fresh data:
#   • at once: two connections send everything but their last byte, then both last bytes go out back to back (tens of
#     microseconds apart), so the server starts both in the same millisecond;
#   • again: the same request once more, right after the first one's answer (a retry whose answer got lost). Left out
#     here ("once" below): asking for a new code, and staff actions; pressed again after the answer, they are meant, done
#     again and logged again.
# What must hold, both ways:
#   • the rows of every table in the database change as one request would change them (rows below), the mails sent too;
#   • no 5xx and no cut-off answer, and at least one of the two succeeds; the other may be a clear 4xx;
#   • whatever a success answer says is true: its token signs in, its code opens, its id exists (the case's after()).
# One press makes one record (#1207; spec: the issue): the routes that make something new, a table code and a screen link
# take the page's random key with each press (`once`, server/pb_hooks/once_utils.js). Their cases ("press …", further
# down) send it, SAME pairs at the same moment and LATER pairs 3 seconds apart (one shared pause), and check that two real
# presses still make two, that another account's same key is its own, that the last free place answers a repeat, and that
# someone who lost the right gets a new press's refusal. #1202's routes (gifts, HP, chest picks) send it here too.
# A picture carries the key as its form's first field (server/once_id.go); of two at one moment the server refuses one (429:
# one upload at a time for an account), so one record there too. Feedback without pictures has no key: the page gives the
# record its id, and the second is refused.
# Left out by #1207's spec: a staff action sent twice at one moment does its work once but may write two lines in the staff
# log, and the test mail may go twice (OUT_OF_SCOPE, each one named); a picture for the art review counts each time.
# Not every twin is a mistake: a roll, one more damage, Undo, a mirror tap count each press ("each" below), and for
# those the check is that both presses count, exactly once each.
# The routes come from the source (routerAdd, r.POST…, cronAdd, MustAdd) and the records API's open rules: one without a
# case here (or a reason in NOT) fails the test, so a new write route can't be forgotten.
# Patreon (start, finish, webhook, unlink, the daily check) needs its keys and a fake Patreon: server/patreon_test.go
# TestPatreonTwice does the same there.
# Run against a fresh local server only: bash tools/verify.sh twicetest, or python3 tools/test/web/twicetest.py [server URL]
# [part of a case's name…]. Reads the mail sink ($MAILSINK) and the test database ($PB_WORK/pb_data/data.db).
import base64, glob, hashlib, hmac, io, json, os, random, re, socket, sqlite3, struct, subprocess, sys, time, urllib.parse, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _http
from _http import B, req, _su, check, all_ok, form, jpeg
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
DB = os.path.join(os.environ.get('PB_WORK', '/home/claude/pbtest'), 'pb_data', 'data.db')
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
HOST, PORT = urllib.parse.urlsplit(B).hostname, urllib.parse.urlsplit(B).port or 80
RUN, ONLY, q = uuid.uuid4().hex[:5], sys.argv[2:], urllib.parse.quote
SU = _su()
req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'},
    'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)

# ── Two at once ──────────────────────────────────────────────────────────────────────────────────────────────
GAPS = []   # microseconds between the two last bytes, every pair
def R(method, path, body=None, tok=None, raw=None, ctype=None): return dict(method=method, path=path, body=body, tok=tok, raw=raw, ctype=ctype)
def F(path, fields, files, tok): raw, ct = form(fields, files); return dict(R('POST', path, None, tok, raw, ct), form=(fields, files), xff='10.%d.%d.%d' % tuple(random.randrange(1, 250) for _ in range(3)))   # an upload, kept so that a key can go in front; from an address of its own (20 notes with pictures in 10 minutes)
def wire(r):
    data = r['raw'] if r['raw'] is not None else json.dumps(r['body'] if r['body'] is not None else {}).encode()
    h = ['%s %s HTTP/1.1' % (r['method'], r['path']), 'Host: %s:%d' % (HOST, PORT), 'Connection: close', 'Content-Type: ' + (r['ctype'] or 'application/json'), 'Content-Length: %d' % len(data)]
    if r['tok']: h.append('Authorization: ' + r['tok'])
    if r.get('xff'): h.append('X-Forwarded-For: ' + r['xff'])
    return ('\r\n'.join(h) + '\r\n\r\n').encode() + data
def read(s):
    b = b''
    try:
        while True:
            p = s.recv(65536)
            if not p: break
            b += p
    except OSError: pass
    head, _, body = b.partition(b'\r\n\r\n')
    if not head: return 0, 'cut off'
    if b'chunked' in head.lower():
        out, rest = b'', body
        while rest:
            n, _, rest = rest.partition(b'\r\n'); n = int(n or b'0', 16)
            if not n: break
            out += rest[:n]; rest = rest[n + 2:]
        body = out
    try: return int(head.split()[1]), json.loads(body or b'null')
    except ValueError: return int(head.split()[1]), body[:200].decode('utf8', 'replace')
def at_once(a, b):
    socks = []
    for r in (a, b):
        s = socket.create_connection((HOST, PORT), timeout=60); s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        w = wire(r); s.sendall(w[:-1]); socks.append((s, w[-1:]))
    time.sleep(0.03)
    t = time.perf_counter(); socks[0][0].send(socks[0][1]); socks[1][0].send(socks[1][1]); GAPS.append((time.perf_counter() - t) * 1e6)
    out = [read(s) for s, _ in socks]
    for s, _ in socks: s.close()
    return out
def again(a, b): return [req(r['method'], r['path'], r['body'] if r['raw'] is None else None, r['tok'], r['raw'], r['ctype']) for r in (a, b)]

# ── What changed ─────────────────────────────────────────────────────────────────────────────────────────────
_ro = sqlite3.connect('file:%s?mode=ro' % DB, uri=True, timeout=20)
TABLES = [r[0] for r in _ro.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'") if r[0] not in ('_authOrigins', '_params', '_migrations')]
def rows(): return {t: _ro.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0] for t in TABLES}
def sql(s, *a): return _ro.execute(s, a).fetchall()
def put(s, *a):   # back-dating a row, as accounttest does: the API won't
    db = sqlite3.connect(DB, timeout=20)
    with db: db.execute(s, a)
    db.close()
def sink():
    try: return open(SINK, encoding='utf8', errors='replace').read().split('=== TO ')[1:]
    except FileNotFoundError: return []
# the staff's own notices leave through a queue, every minute, for all the staff made here: only the cases about them count them
NOTICE = re.compile(r'^Subject: (Dungeon Tracker staff: |Someone used your Dungeon)', re.M)
def mails(staff=False): return [m for m in sink() if staff or not NOTICE.search(m)]
def settle(quiet=0.12):   # a job answers before it has run, and the mail sink writes a moment later: wait until nothing moves for this long
    was, since, end = None, time.time(), time.time() + 60
    while time.time() < end:
        now = (rows(), len(sink()))
        if now != was: was, since = now, time.time()
        elif time.time() - since > quiet: return
        time.sleep(0.05)

# ── People, tables, boards ───────────────────────────────────────────────────────────────────────────────────
_n = [0]
def person():   # (token, id, email); signed in without a password check, which costs the most
    _n[0] += 1; mail = 'tw%s%d@example.test' % (RUN, _n[0])
    s, u = req('POST', '/api/collections/users/records', {'email': mail, 'password': 'Passw0rd-tw', 'passwordConfirm': 'Passw0rd-tw', 'verified': True}, SU)
    return req('POST', '/api/collections/users/impersonate/' + u['id'], {'duration': 7200}, SU)[1]['token'], u['id'], mail
STAMP = '2026-12-18T10:00:00.000Z'
# Pip's sheet as the sheet itself stores it (its own compact(), as boardhptest does): the DM's HP route reads the max from it
COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/900000002.json','utf8'));const c=m.compact(j.data||j);c.syncedAt=process.argv[2];process.stdout.write(JSON.stringify(c));'''
def real_sheet(w): assert req('PATCH', '/api/collections/characters/records/' + w.ca, {'data': json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, STAMP]))}, w.a)[0] == 200
ARROWS = {'id': 501, 'name': 'Arrows', 'qty': 60, 'filter': 'Weapon', 'type': 'Ammunition', 'weight': 0.05}
def char(tok, owner, ddb, vis='party', state=None):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb, 'syncedAt': STAMP, 'inventory': [ARROWS]}, 'visibility': vis}, tok)
    assert s == 200, (s, c)
    if state is not None: req('POST', '/api/collections/play/records', {'character': c['id'], 'state': state}, tok)
    return c['id']
GOB = {'id': 'gob1', 'name': 'Goblin', 'ac': 1, 'hp': 70, 'ib': 2, 'atk': [], 'u': 1000}
FIGHT = {'types': {'gob1': GOB}, 'num': {}, 'lair': False, 'init': {}, 'copies': [{'id': 'cp01', 't': 'gob1', 'name': 'Goblin 1', 'max': 70, 'hp': 70}]}
class World:
    """A DM with a code table, two players seated with a character each, a board with a map, a fight."""
    def __init__(w, board=False):
        w.dm, w.dmid, w.dmmail = person(); w.a, w.aid, w.amail = person(); w.b, w.bid, w.bmail = person()
        w.ca, w.cb = char(w.a, w.aid, 900000002, state={'stamp': STAMP, 'hp': 9}), char(w.b, w.bid, 900000001, state={'stamp': STAMP, 'hp': 9})
        w.t, w.code = w.table()
        for tok, c in ((w.a, w.ca), (w.b, w.cb)): assert req('POST', '/api/tables/join', {'code': w.code, 'character': c}, tok)[0] == 200
        if board: w.board()
    def table(w, name='Twice'):
        m = req('POST', '/api/tables', {'name': name + ' ' + uuid.uuid4().hex[:6], 'dm': True}, w.dm)[1]; return m['table']['id'], m['code']
    def board(w):
        w.bd = req('POST', '/api/board/open', {'table': w.t}, w.dm)[1]['board']['id']
        w.map = req('POST', '/api/board/map/' + w.t, None, w.dm, *form({}, [('file', jpeg(1000, 800), 'image/jpeg')]))[1]['id']
        req('POST', '/api/foes/types', {'put': [GOB]}, w.dm); req('POST', '/api/foes/fight', {'table': w.t, 'fight': FIGHT}, w.dm)
        s, r = w.lay({'grid': {'sq': 100, 'ox': 0, 'oy': 0, 'show': True}, 'place': [{'k': 'c', 'id': w.ca, 'x': 2, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'c', 'id': w.cb, 'x': 3, 'y': 2, 'sz': 1, 'sp': 6}, {'k': 'f', 'id': 'cp01', 'x': 6, 'y': 6, 'sz': 1, 'sp': 6}]})
        assert s == 200, (s, r)
    def lay(w, b): return req('POST', '/api/board/layout', dict(b, table=w.t), w.dm)
    def post(w, path, b, tok=None): return req('POST', path, dict(b, table=w.t), tok or w.dm)
    def rec(w): return req('GET', '/api/collections/boards/records/' + w.bd, tok=SU)[1]
    def tok(w, i): return next((x for x in w.rec()['tokens'] if x['id'] == i), {})
    def campaign(w):
        """Both characters verified in one campaign (its table has w.dm as DM): the campaign id and that table."""
        cid = '9%08d' % (uuid.uuid4().int % 10**8)
        for c in (w.ca, w.cb): req('PATCH', '/api/collections/characters/records/' + c, {'campaign': cid, 'verified': True, 'visibility': 'party'}, SU); put('UPDATE characters SET campaign = ?, verified = 1 WHERE id = ?', cid, c); req('GET', '/api/tables?character=' + c, tok=w.a if c == w.ca else w.b)
        t = sql("SELECT id FROM tables WHERE kind = 'campaign' AND campaign = ?", cid)
        if not t: raise AssertionError('no campaign table')
        req('PATCH', '/api/collections/tables/records/' + t[0][0], {'dm': w.dmid}, SU); return cid, t[0][0]
_w = {}
def W(board=False, uses=8):   # shared by a few cases that don't get in each other's way (accounts have per-minute limits)
    w, n = _w.get(board, (None, 0))
    if not w or n >= uses: w, n = World(board), 0
    _w[board] = (w, n + 1); return w

# ── Staff ────────────────────────────────────────────────────────────────────────────────────────────────────
SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'; STAFF = []
def totp(secret=SECRET, ahead=0):
    h = hmac.new(base64.b32decode(secret), struct.pack('>Q', int(time.time() // 30) + ahead), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 1000000)
def staff(role='admin', app=True, **kw):
    _n[0] += 1; mail = 'st%s%d@example.test' % (RUN, _n[0])
    s, r = req('POST', '/api/collections/staff/records', dict({'email': mail, 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234', 'role': role, 'name': mail[:12]}, **({'totp_secret': SECRET} if app else {}), **kw), SU)
    assert s == 200, (s, r); STAFF.append(r['id'])
    return req('POST', '/api/collections/staff/impersonate/' + r['id'], {'duration': 3600}, SU)[1]['token'], r['id'], mail
_adm = []
def ADM():
    if not _adm: _adm.append(staff()); STAFF.insert(0, STAFF.pop())   # the one that stays to the end
    return _adm[0][0]
def flush():   # the staff mail queue emptied, so its mails don't count toward a case
    n = -1
    while n != len(sink()): n = len(sink()); req('POST', '/api/crons/staff-notify-flush', {}, SU); settle(1.5)   # (30 mails a run, 1 s apart)

# ── The cases ────────────────────────────────────────────────────────────────────────────────────────────────
CASES = []   # (route, name, set-up, rows, mails, each, rounds, notices, once)
def case(route, name=None, rows=None, mails=0, each=False, rounds=1, notices=False, once=False, key=False, per_ok=None):
    """key: the request carries a press's key, so it counts once. per_ok: a table with one more
    row for each answer that worked. The set-up under it returns the request (or a list of two), then what must be true after: a function of the two
    answers that returns what's wrong, or nothing."""
    def keep(f): CASES.append((route, name or route, f, rows or {}, mails, each, rounds, notices, once, key, per_ok)); return f
    return keep
def newkey(): return ''.join(random.choice('abcdefghijklmnopqrstuvwxyz0123456789') for _ in range(20))
def alive(tok, col='users'): return req('POST', '/api/collections/%s/auth-refresh' % col, {}, tok)[0] == 200 if col == 'users' else req('GET', '/api/admin/me', tok=tok)[0] == 200
def tokens_true(ans):   # every success answer's token signs in
    dead = [i + 1 for i, (s, d) in enumerate(ans) if s == 200 and isinstance(d, dict) and d.get('token') and not alive(d['token'])]
    return 'answer %s said it worked, but its sign-in is already dead' % dead if dead else ''
oks = lambda ans: [d for s, d in ans if 200 <= s < 300]
def one(ans): return '' if len(oks(ans)) == 1 else '%d of 2 worked; only one may' % len(oks(ans))

# account
@case('POST /api/account/code', mails=1)
def _():
    t, i, m = person(); return R('POST', '/api/account/code', {'purpose': 'password'}, t), one
def codes(addr, n=1): settle(); return [re.search(r'Subject: .*?(\d{6})', m).group(1) for m in mails() if m.startswith(addr)][-n:]
@case('POST /api/account/confirm', 'POST /api/account/confirm (a new password)')
def _():
    t, i, m = person(); req('POST', '/api/account/code', {'purpose': 'password'}, t)
    return R('POST', '/api/account/confirm', {'code': codes(m)[0], 'password': 'Another-pass-1'}, t), tokens_true
@case('POST /api/account/confirm', 'POST /api/account/confirm (a new email)', mails=1)
def _():
    t, i, m = person(); new = 'new' + m; req('POST', '/api/account/code', {'purpose': 'email', 'email': new}, t)
    return R('POST', '/api/account/confirm', {'code': codes(new)[0], 'code2': codes(m)[0]}, t), tokens_true
@case('POST /api/account/confirm', 'POST /api/account/confirm (allow a delete)')
def _():
    t, i, m = person(); req('POST', '/api/account/code', {'purpose': 'delete'}, t)
    return R('POST', '/api/account/confirm', {'code': codes(m)[0]}, t), None
def refused_first():   # a password the save refuses (40 letters of two bytes: bcrypt takes 72 bytes) leaves the code usable (review, 29 Dec 2026)
    t, i, m = person(); req('POST', '/api/account/code', {'purpose': 'password'}, t); c = codes(m)[0]
    a = req('POST', '/api/account/confirm', {'code': c, 'password': 'é' * 40}, t)[0]; b = req('POST', '/api/account/confirm', {'code': c, 'password': 'A-good-pass-1'}, t)
    check('a refused password does not use up the emailed code', (a, b[0]) == (400, 200), [a, b[0], b[1] if b[0] != 200 else ''])
if not ONLY: refused_first()
@case('POST /api/account/keep')
def _(): return R('POST', '/api/account/keep', {}, person()[0]), None
@case('POST /api/account/first-password')
def _():
    t, i, m = person(); put('UPDATE users SET otp_at = ? WHERE id = ?', time.strftime('%Y-%m-%d %H:%M:%S.000Z', time.gmtime()), i)
    return R('POST', '/api/account/first-password', {'password': 'First-pass-12'}, t), tokens_true
@case('POST /api/account/signout-all')
def _(): return R('POST', '/api/account/signout-all', {}, person()[0]), tokens_true
@case('POST /api/account/remove-password')
def _(): return R('POST', '/api/account/remove-password', {}, person()[0]), tokens_true

# staff: signing in
@case('POST /api/admin/login')
def _():
    m = staff()[2]; return R('POST', '/api/admin/login', {'email': m, 'password': 'Staff-Pass-1234'}), None
def ticket(m): return req('POST', '/api/admin/login', {'email': m, 'password': 'Staff-Pass-1234'})[1]['ticket']
@case('POST /api/admin/login/email', mails=1)
def _():
    m = staff(app=False)[2]; return R('POST', '/api/admin/login/email', {'ticket': ticket(m)}), one
@case('POST /api/admin/login/verify', 'POST /api/admin/login/verify (an app code)', rows={'admin_log': 1})
def _():
    m = staff()[2]; return R('POST', '/api/admin/login/verify', {'ticket': ticket(m), 'method': 'app', 'code': totp()}), one
@case('POST /api/admin/login/verify', 'POST /api/admin/login/verify (an emailed code)', rows={'admin_log': 1})
def _():
    m = staff(app=False)[2]; t = ticket(m); req('POST', '/api/admin/login/email', {'ticket': t}); settle()
    c = re.search(r'admin code: (\d{6})', [x for x in mails() if x.startswith(m)][-1]).group(1)
    return R('POST', '/api/admin/login/verify', {'ticket': t, 'method': 'email', 'code': c}), one
@case('POST /api/admin/login/verify', 'POST /api/admin/login/verify (a recovery code)', rows={'admin_log': 1})
def _():
    m = staff(recovery=[hashlib.sha256(b'abcd-efgh').hexdigest()])[2]; return R('POST', '/api/admin/login/verify', {'ticket': ticket(m), 'method': 'recovery', 'code': 'abcd-efgh'}), one
@case('POST /api/admin/logout')
def _(): return R('POST', '/api/admin/logout', {}, staff()[0]), None
@case('POST /api/admin/totp/enable', rows={'admin_log': 1})
def _():
    t = staff(app=False)[0]; s = req('GET', '/api/admin/totp/new', tok=t)[1]['secret']
    return R('POST', '/api/admin/totp/enable', {'code': totp(s)}, t), one
@case('POST /api/admin/recovery/new', rows={'admin_log': 1})
def _(): return R('POST', '/api/admin/recovery/new', {'code': totp()}, staff()[0]), one
@case('POST /api/admin/invite', rows={'admin_log': 1})
def _():
    t = 'a' * 40; i = staff(invite_hash=hashlib.sha256(t.encode()).hexdigest(), invite_until=int(time.time() * 1000) + 3600000)[1]
    return [R('POST', '/api/admin/invite', {'id': i, 'token': t, 'password': 'First-Password-1'}), R('POST', '/api/admin/invite', {'id': i, 'token': t, 'password': 'Second-Password-2'})], one
@case('POST /api/admin/staff', rows={'staff': 1, 'admin_log': 1}, mails=1)
def _():
    m = 'new%s%s@example.test' % (RUN, uuid.uuid4().hex[:8])
    return R('POST', '/api/admin/staff', {'email': m, 'name': 'New', 'role': 'moderator', 'code': totp()}, staff()[0]), one
def staff_do(action, want, sent=0, **b):
    @case('POST /api/admin/staff/{id}/{action}', 'POST /api/admin/staff/{id}/' + action, rows=want, mails=sent)
    def _():
        i = staff('moderator')[1]; return R('POST', '/api/admin/staff/%s/%s' % (i, action), dict(b, code=totp()), staff()[0]), one
staff_do('role', {'admin_log': 1}, role='admin'); staff_do('reset-app', {'admin_log': 1}); staff_do('reinvite', {'admin_log': 1}, 1); staff_do('remove', {'staff': -1, 'admin_log': 1})
def note(kind='bug', **kw): return req('POST', '/api/collections/feedback/records', dict({'kind': kind, 'text': 'Twice ' + uuid.uuid4().hex, 'page': '/x'}, **kw), SU)[1]['id']
@case('POST /api/admin/feedback/{id}', rows={'admin_log': 1})
def _(): return R('POST', '/api/admin/feedback/' + note(), {'status': 'done', 'note': 'Fixed'}, ADM()), None
@case('DELETE /api/admin/feedback/{id}', rows={'feedback': -1, 'admin_log': 1})
def _(): return R('DELETE', '/api/admin/feedback/' + note(), None, ADM()), None
def user_do(action, want, sent=0, body=None):
    @case('POST /api/admin/users/{id}/{action}', 'POST /api/admin/users/{id}/' + action, rows=want, mails=sent, once=True)
    def _():
        return R('POST', '/api/admin/users/%s/%s' % (person()[1], action), body() if body else {}, staff()[0]), None
for a in ('logout', 'limits', 'remove-password'): user_do(a, {'admin_log': 1})
user_do('storage', {'admin_log': 1}, body=lambda: {'mb': 500}); user_do('email', {'admin_log': 1}, 1, lambda: {'email': 'moved%s@example.test' % uuid.uuid4().hex[:8], 'code': totp()})
@case('POST /api/admin/characters/{id}/unshare', rows={'admin_log': 1}, once=True)
def _():
    t, i, m = person(); return R('POST', '/api/admin/characters/%s/unshare' % char(t, i, 900000003), {}, ADM()), None
@case('POST /api/admin/notify', rows={'admin_log': 1}, once=True)
def _(): return R('POST', '/api/admin/notify', {'ev': {'feedback-new': 'day'}}, staff()[0]), None
@case('POST /api/admin/notify/test', mails=1, notices=True, once=True)
def _():
    flush(); return R('POST', '/api/admin/notify/test', {}, staff()[0]), lambda ans: flush()
@case('POST /api/admin/uploads/remove', rows={'board_maps': -1, 'admin_log': 1}, mails=1)
def _():
    w = World(True); f = note('report', page='report:map:' + w.map, author=w.aid); flush()
    return R('POST', '/api/admin/uploads/remove', {'feedback': f, 'reason': 'From a published book'}, ADM()), one
# staff: art and link previews
def png(w=64, h=64, c=(200, 30, 30, 255)):
    from PIL import Image
    b = io.BytesIO(); Image.new('RGBA', (w, h), c).save(b, 'PNG'); return b.getvalue()
def pack(): s = 'tw-' + uuid.uuid4().hex[:8]; return req('POST', '/api/admin/art/packs', {'name': s, 'slug': s}, ADM())[1]['item']['id']
def art(p): return req('POST', '/api/admin/art/candidate', None, ADM(), *form({'pack': p, 'monster': 'goblin'}, [('file', png(), 'image/png')]))[1]
@case('POST /api/admin/art/packs', rows={'art_packs': 1, 'admin_log': 1})
def _(): s = 'tw-' + uuid.uuid4().hex[:8]; return R('POST', '/api/admin/art/packs', {'name': s, 'slug': s}, ADM()), None
@case('POST /api/admin/art/packs/{id}', rows={'admin_log': 1})
def _(): return R('POST', '/api/admin/art/packs/' + pack(), {'name': 'Renamed'}, ADM()), None
@case('POST /api/admin/art/variant/{pack}/{monster}', rows={'art_variants': 1, 'admin_log': 1})
def _(): return R('POST', '/api/admin/art/variant/%s/goblin' % pack(), {'prompt': 'A goblin'}, ADM()), None
def art_do(a):
    @case('POST /api/admin/art/variant/{pack}/{monster}/{action}', 'POST /api/admin/art/variant/{pack}/{monster}/' + a, rows={'admin_log': 1}, once=True)
    def _(): p = pack(); return R('POST', '/api/admin/art/variant/%s/goblin/%s' % (p, a), {'name': art(p)['name']}, ADM()), None
art_do('approve'); art_do('reject')
@case('POST /api/admin/art/candidate', rows={'art_variants': 1, 'admin_log': 1}, once=True)   # (again: a second candidate, out of #1207's scope)
def _():
    p = pack(); raw, ct = form({'pack': p, 'monster': 'goblin'}, [('file', png(), 'image/png')])
    return R('POST', '/api/admin/art/candidate', None, ADM(), raw, ct), lambda ans: '' if len(json.loads(sql('SELECT candidates FROM art_variants WHERE pack = ?', p)[0][0])) == 1 else 'the same picture is in the list twice'
@case('POST /api/admin/previews/{page}', rows={'link_previews': 1, 'admin_log': 1})
def _():
    req('DELETE', '/api/admin/previews/home', tok=ADM()); raw, ct = form({'title': 'Twice', 'description': 'Words', 'alt': ''}, [])
    return R('POST', '/api/admin/previews/home', None, ADM(), raw, ct), None
@case('DELETE /api/admin/previews/{page}', rows={'link_previews': -1, 'admin_log': 1})
def _():
    req('POST', '/api/admin/previews/help', None, ADM(), *form({'title': 'Twice'}, [])); return R('DELETE', '/api/admin/previews/help', None, ADM()), None

# tables
@case('POST /api/tables/join', rows={'memberships': 1})
def _(): w = W(); t, i, m = person(); return R('POST', '/api/tables/join', {'code': w.code, 'character': char(t, i, 900000003)}, t), None
@case('POST /api/tables/leave', rows={'memberships': -1})
def _(): w = World(); return R('POST', '/api/tables/leave', {'table': w.t, 'character': w.ca}, w.a), None
@case('POST /api/tables/kick', rows={'memberships': -1})
def _():
    w = World(); return R('POST', '/api/tables/kick', {'table': w.t, 'character': w.ca}, w.dm), lambda ans: code_true(w.t, ans)
def code_true(t, ans):
    now = sql('SELECT code FROM tables WHERE id = ?', t)[0][0]; bad = [d['code'] for d in oks(ans) if d.get('code') != now]
    return 'the DM was shown a table code that already stopped working' if bad else ''
@case('POST /api/tables/codm')
def _(): w = W(); return R('POST', '/api/tables/codm', {'table': w.t, 'character': w.ca}, w.dm), lambda ans: req('POST', '/api/tables/codm', {'table': w.t, 'character': ''}, w.dm) and ''
@case('POST /api/tables/hide')
def _(): w = World(); cid, t = w.campaign(); return R('POST', '/api/tables/hide', {'table': t, 'character': w.ca, 'hidden': True}, w.dm), None
@case('POST /api/tables/delete', rows={'tables': -1, 'roll_feeds': -2})
def _(): w = W(); return R('POST', '/api/tables/delete', {'table': w.table()[0]}, w.dm), None
def order(w): return {'since': int(time.time() * 1000) - 5000, 'round': 1, 'cur': 0, 'list': [{'k': 'c:' + w.ca, 'n': 'Pip', 't': 18, 'c': w.ca}, {'k': 'c:' + w.cb, 'n': 'Cor', 't': 12, 'c': w.cb}, {'k': 'm:third', 'n': 'Third', 't': 5}]}
def turns(w, dm=True):
    o = order(w); return dict({'table': w.t, 'turns': dict(o, list=[{k: v for k, v in x.items() if k != 'k'} for x in o['list']])}, **({'dm': o} if dm else {}))
@case('POST /api/tables/turns', rows={'foe_fights': 1})
def _(): w = World(); return R('POST', '/api/tables/turns', turns(w), w.dm), None
@case('POST /api/tables/turns/step')
def _():
    w = World(); at = req('POST', '/api/tables/turns', turns(w), w.dm)[1]['turns']['at']
    cur = lambda ans: '' if json.loads(sql('SELECT turns FROM tables WHERE id = ?', w.t)[0][0])['cur'] == 1 else 'one press of Next turn skipped a player'
    return R('POST', '/api/tables/turns/step', {'table': w.t, 'dir': 1, 'at': at}, w.dm), cur
@case('POST /api/dm/claim', rows={'dm_claims': 1})
def _(): w = World(); cid, t = w.campaign(); return R('POST', '/api/dm/claim', {'campaign': cid}, w.a), lambda ans: '' if len({d['code'] for d in oks(ans)}) == 1 else 'two different codes'
@case('POST /api/dm/check')
def _(): w = World(); cid, t = w.campaign(); return R('POST', '/api/dm/check', {'campaign': cid}, w.a), None
@case('POST /api/dm/leave')
def _(): w = World(); cid, t = w.campaign(); return R('POST', '/api/dm/leave', {'table': t}, w.dm), None

# rolls
feed = lambda t: json.loads(sql("SELECT rolls FROM roll_feeds WHERE \"table\" = ? AND audience = 'table'", t)[0][0] or '[]')
D20 = [{'n': 1, 's': 20}]
@case('POST /api/roll', each=True)
def _(): w = World(); return R('POST', '/api/roll', {'table': w.t, 'character': w.ca, 'dice': D20, 'label': 'Stealth', 'kind': 'check'}, w.a), lambda ans: '' if len(feed(w.t)) == 2 else '%d of 2 rolls in the feed' % len(feed(w.t))
@case('POST /api/roll/{id}/withdraw')
def _():
    w = World(); i = req('POST', '/api/roll', {'table': w.t, 'character': w.ca, 'dice': D20, 'kind': 'check'}, w.a)[1]['id']
    return R('POST', '/api/roll/%s/withdraw' % i, {'table': w.t, 'character': w.ca}, w.a), lambda ans: '' if not feed(w.t) else 'still in the feed'
def attack(w, **b):   # a real-dice 15 against AC 1: always a hit
    req('POST', '/api/foes/fight', {'table': w.t, 'fight': FIGHT}, w.dm)
    s, r = req('POST', '/api/roll', dict({'table': w.t, 'character': w.ca, 'dice': [{'n': 1, 's': 20}], 'own': {'vals': [[15]]}, 'mod': 5, 'label': 'Bow', 'kind': 'attack'}, **b), w.a); assert s == 200, (s, r); return r['id']
@case('POST /api/roll/{id}/target')
def _(): w = World(); i = attack(w); return R('POST', '/api/roll/%s/target' % i, {'table': w.t, 'character': w.ca, 'target': 'cp01'}, w.a), None
hp_of = lambda w: json.loads(sql('SELECT data FROM foe_fights WHERE "table" = ?', w.t)[0][0])['copies'][0]['hp']
@case('POST /api/roll/{id}/land', rounds=3)
def _():
    w = World(); i = attack(w, target='cp01')
    s, r = req('POST', '/api/roll', {'table': w.t, 'character': w.ca, 'dice': [{'n': 1, 's': 8}], 'own': {'vals': [[6]]}, 'mod': 1, 'label': 'Bow', 'kind': 'damage', 'of': i}, w.a); assert s == 200, (s, r)
    return R('POST', '/api/roll/%s/land' % i, {'table': w.t, 'character': w.ca, 'dmg': 7}, w.a), lambda ans: '' if hp_of(w) == 63 else 'the goblin lost %d HP, not 7' % (70 - hp_of(w))

# enemies, NPCs, settings, journal
@case('POST /api/foes/types', rows={'foe_types': 1})
def _(): return R('POST', '/api/foes/types', {'put': [GOB]}, person()[0]), None
@case('POST /api/foes/fight', rows={'foe_fights': 1})
def _(): w = World(); return R('POST', '/api/foes/fight', {'table': w.t, 'fight': FIGHT, 'v': 0, 'src': 'lap1abc'}, w.dm), lambda ans: '' if hp_of(w) == 70 else 'the fight changed'
npc = lambda t: req('POST', '/api/npcs', {'name': 'Mara ' + uuid.uuid4().hex[:6], 'shown': 'An innkeeper'}, t)[1]['npc']
@case('POST /api/npcs', 'POST /api/npcs (a change)')
def _(): t = person()[0]; n = npc(t); return R('POST', '/api/npcs', {'id': n['id'], 'updated': n['updated'], 'name': 'Mara II'}, t), None
@case('DELETE /api/npcs/{id}', rows={'npcs': -1})
def _(): t = person()[0]; return R('DELETE', '/api/npcs/' + npc(t)['id'], None, t), None
@case('POST /api/prefs', rows={'user_prefs': 1})
def _(): return R('POST', '/api/prefs', {'p': {'theme': 'dark'}, 'at': {'theme': int(time.time() * 1000)}}, person()[0]), None
def jot(w): x = uuid.uuid4().hex; return next(i['id'] for i in w.post('/api/journal', {'op': 'add', 'text': x})[1]['items'] if i['text'] == x)
for o, b, d in (('edit', {'text': 'New words'}, {}), ('pin', {'pinned': True}, {}), ('remove', {}, {'dm_journal': -1})):
    @case('POST /api/journal', 'POST /api/journal (%s)' % o, rows=d)
    def _(o=o, b=b): w = W(); return R('POST', '/api/journal', dict(b, table=w.t, op=o, id=jot(w)), w.dm), None
def log(w, cid):
    s, n = req('POST', '/api/collections/notes/records', {'character': w.ca, 'author': w.aid, 'scope': 'party', 'kind': 'story', 'text': 'We met', 'at': 1, 'campaign': cid}, w.a); assert s == 200, (s, n); return n['id']
@case('POST /api/journal/party')
def _(): w = World(); cid, t = w.campaign(); return R('POST', '/api/journal/party', {'table': t, 'id': log(w, cid), 'op': 'pin', 'pinned': True}, w.dm), None

# gifts between players (give 5 arrows; the giver has 60, so a second gift would go through)
def gift(w): s, r = req('POST', '/api/gifts', {'from': w.ca, 'to': w.cb, 'src': '501', 'qty': 5}, w.a); assert s == 200, (s, r); return r['gift']['id']
def party(): w = World(); w.campaign(); return w
@case('POST /api/gifts', rows={'item_gifts': 1, 'once_keys': 1}, key=True)
def _(): w = party(); return R('POST', '/api/gifts', {'from': w.ca, 'to': w.cb, 'src': '501', 'qty': 5}, w.a), None
@case('POST /api/gifts/take', rows={'item_gifts': 1, 'once_keys': 1}, key=True)
def _(): w = party(); return R('POST', '/api/gifts/take', {'by': w.cb, 'from': w.ca, 'src': '501', 'qty': 5}, w.b), None
@case('POST /api/gifts/{id}/accept')
def _(): w = party(); return R('POST', '/api/gifts/%s/accept' % gift(w), {}, w.b), None
@case('POST /api/gifts/{id}/decline', rows={'item_gifts': -1})
def _(): w = party(); return R('POST', '/api/gifts/%s/decline' % gift(w), {}, w.b), None
@case('DELETE /api/gifts/{id}', rows={'item_gifts': -1})
def _(): w = party(); return R('DELETE', '/api/gifts/' + gift(w), None, w.a), None

# the DM's items, and chests
def item(w): s, r = w.post('/api/homebrew', {'name': 'Sword ' + uuid.uuid4().hex[:6]}); assert s == 200, (s, r); return r['item']
def given(w): s, r = w.post('/api/homebrew/%s/give' % item(w)['id'], {'to': [w.ca], 'qty': 1}); assert s == 200, (s, r); return r['gifts'][0]['id']
@case('PATCH /api/homebrew/{id}')
def _(): w = W(); i = item(w); return R('PATCH', '/api/homebrew/' + i['id'], {'table': w.t, 'updated': i['updated'], 'on': False}, w.dm), None
@case('DELETE /api/homebrew/{id}', rows={'homebrew_items': -1})
def _(): w = W(); return R('DELETE', '/api/homebrew/' + item(w)['id'], None, w.dm), None
@case('POST /api/homebrew/{id}/give', rows={'dm_gifts': 2, 'once_keys': 1}, key=True)
def _(): w = W(); return R('POST', '/api/homebrew/%s/give' % item(w)['id'], {'table': w.t, 'to': [w.ca, w.cb], 'qty': 1}, w.dm), None
@case('POST /api/dmgifts/{id}/accept')
def _(): w = W(); return R('POST', '/api/dmgifts/%s/accept' % given(w), {}, w.a), None
@case('POST /api/dmgifts/{id}/decline', rows={'dm_gifts': -1})
def _(): w = W(); return R('POST', '/api/dmgifts/%s/decline' % given(w), {}, w.a), None
@case('DELETE /api/dmgifts/{id}', rows={'dm_gifts': -1})
def _(): w = W(); return R('DELETE', '/api/dmgifts/' + given(w), None, w.dm), None
CHEST = {'op': 'save', 'name': 'Old chest', 'mode': 'party', 'n': 1, 'items': [{'k': 'srd', 'item': {'name': 'Rope, Hempen (50 feet)', 'filter': 'Other Gear'}, 'qty': 3}], 'coins': {'gp': 10}}
def chest(w, upto='draft'):
    s, r = w.post('/api/chests', dict(CHEST, name='Chest ' + uuid.uuid4().hex[:6])); assert s == 200, (s, r); i = r['chest']['id']
    if upto != 'draft': w.post('/api/chests', {'op': 'place', 'id': i})
    if upto == 'open': req('POST', '/api/chests/%s/open' % i, {'char': w.ca}, w.a)
    return i
@case('POST /api/chests', 'POST /api/chests (place)')
def _(): w = W(); return R('POST', '/api/chests', {'table': w.t, 'op': 'place', 'id': chest(w)}, w.dm), None
@case('POST /api/chests', 'POST /api/chests (remove)', rows={'table_chests': -1})
def _(): w = W(); return R('POST', '/api/chests', {'table': w.t, 'op': 'remove', 'id': chest(w)}, w.dm), None
@case('POST /api/chests', 'POST /api/chests (hand out)', rows={'dm_gifts': 1})
def _():
    w = World(); i = chest(w, 'open'); s, r = req('POST', '/api/chests/%s/pick' % i, {'char': w.ca, 'i': 0, 'on': True}, w.a); assert s == 200, (s, r)
    return R('POST', '/api/chests', {'table': w.t, 'op': 'handout', 'id': i}, w.dm), one
@case('POST /api/chests/{id}/open')
def _(): w = World(); return R('POST', '/api/chests/%s/open' % chest(w, 'placed'), {'char': w.ca}, w.a), None
@case('POST /api/chests/{id}/pick', rows={'once_keys': 1}, key=True)
def _():
    w = World(); i = chest(w, 'open'); n = lambda: len(json.loads(sql('SELECT picks FROM table_chests WHERE id = ?', i)[0][0]))
    return R('POST', '/api/chests/%s/pick' % i, {'char': w.ca, 'i': 0, 'on': True}, w.a), lambda ans: '' if n() == 1 else '%d picks stored for one press' % n()

# the board
def bd(path, body, name=None, tok='dm', after=None, **kw):
    @case('POST /api/board/' + path, 'POST /api/board/' + path + (' (%s)' % name if name else ''), **kw)
    def _(): w = W(True, 6); b = body(w) if callable(body) else body; return R('POST', '/api/board/' + path, dict(b, table=w.t), getattr(w, tok)), (lambda ans: after(w, ans)) if after else None
@case('POST /api/board/open', rows={'boards': 1})
def _(): w = World(); return R('POST', '/api/board/open', {'table': w.t}, w.dm), None
bd('move', lambda w: {'id': w.ca, 'x': 8, 'y': 8}, tok='a', after=lambda w, a: '' if (w.tok(w.ca)['x'], w.tok(w.ca)['y']) == (8, 8) else 'not where it was put')
bd('layout', lambda w: {'place': [{'k': 'c', 'id': w.cb, 'x': 5, 'y': 1, 'sz': 1, 'sp': 6}]}, after=lambda w, a: '' if [t['id'] for t in w.rec()['tokens']].count(w.cb) == 1 else 'two tokens for one hero')
def hist(w, n):
    w.board_ = req('POST', '/api/board/move', {'table': w.t, 'id': w.cb, 'x': 1, 'y': 1}, w.dm)
    for x in range(2, 2 + n): assert req('POST', '/api/board/move', {'table': w.t, 'id': w.cb, 'x': x, 'y': 1}, w.dm)[0] == 200
    return {}
bd('undo', lambda w: hist(w, 3), each=True, after=lambda w, a: '' if w.tok(w.cb)['x'] == 2 else 'two presses of Undo ended at %s' % w.tok(w.cb)['x'])
def redo(w): hist(w, 3); [w.post('/api/board/undo', {}) for _ in range(2)]; return {}
bd('redo', redo, each=True, after=lambda w, a: '' if w.tok(w.cb)['x'] == 4 else 'two presses of Redo ended at %s' % w.tok(w.cb)['x'])
DOOR = {'i': 'd001', 'a': [200, 0, 200, 100], 'k': 'd', 's': 'c'}
segs = lambda w: (json.loads(sql('SELECT walls FROM board_maps WHERE id = ?', w.map)[0][0] or '[]') or [])
bd('walls', lambda w: {'map': w.map, 'walls': {'add': [{'i': 'w%03d' % len(segs(w)), 'a': [0, 0, 0, 100]}]}}, after=lambda w, a: '' if len({x['i'] for x in segs(w)}) == len(segs(w)) else 'the same wall twice')
def door(w): s, r = w.post('/api/board/walls', {'map': w.map, 'walls': {'add': [DOOR]}}); w.undo0 = len(w.rec()['undo']); return {'map': w.map, 'id': 'd001', 's': 'o'}
bd('door', door, after=lambda w, a: '' if [x['s'] for x in segs(w) if x['i'] == 'd001'] == ['o'] else 'the door is not open')
bd('tlight', lambda w: {'id': w.ca, 'l': {'b': 6, 'd': 12}}); bd('size', lambda w: {'id': w.ca, 'sz': 2})
bd('flip', lambda w: {'id': w.cb}, each=True, after=lambda w, a: '' if not w.tok(w.cb).get('fl') else 'two mirror taps left it mirrored')
hp_pc = lambda w: json.loads(sql('SELECT state FROM play WHERE character = ?', w.ca)[0][0])['hp']
@case('POST /api/board/hp', rows={'once_keys': 1}, key=True, rounds=3)
def _(): w = World(True); real_sheet(w); return R('POST', '/api/board/hp', {'table': w.t, 'character': w.ca, 'delta': -1}, w.dm), lambda ans: '' if hp_pc(w) == 8 else 'Pip has %s HP after one tap of -1 from 9' % hp_pc(w)
def fire(w): s, r = w.post('/api/board/fx', {'op': 'place', 'fx': {'sp': 'Fireball', 'by': 'dm', 'sh': 'sphere', 'a': 2, 'x': 2.5, 'y': 2.5}}); assert s == 200, (s, r); return r['board']['fx'][-1]['id']
bd('saves', lambda w: {'op': 'ask', 'fx': fire(w), 'ab': 'dex', 'dc': 14}, 'ask', after=lambda w, a: '' if len({json.loads(sql('SELECT state FROM play WHERE character = ?', c)[0][0]).get('ask', {}).get('id') for c in (w.ca, w.cb)}) == 1 else 'the players got two different asks')
def asked(w): return w.post('/api/board/saves', {'op': 'ask', 'fx': fire(w), 'ab': 'dex', 'dc': 14})[1]['ask']['id']
@case('POST /api/board/saves', 'POST /api/board/saves (answer)')
def _(): w = World(True); return R('POST', '/api/board/saves', {'table': w.t, 'op': 'answer', 'ask': asked(w), 'character': w.ca, 'total': 17}, w.a), None
@case('POST /api/board/saves', 'POST /api/board/saves (end)')
def _(): w = World(True); return R('POST', '/api/board/saves', {'table': w.t, 'op': 'end', 'ask': asked(w)}, w.dm), None
@case('POST /api/board/link/end')
def _(): w = World(); w.post('/api/board/link', {}); return R('POST', '/api/board/link/end', {'table': w.t}, w.dm), None
@case('POST /api/board/link/status')
def _(): w = W(); return R('POST', '/api/board/link/status', {'table': w.t}, w.dm), None
@case('POST /api/board/join', rows={'board_guests': 2}, each=True, once=True)   # no account behind it: two tablets wait, the DM lets one in
def _(): w = World(); c = w.post('/api/board/link', {})[1]['code']; return R('POST', '/api/board/join', {'code': c}), None
def screen(w): k, g = waiting(w); w.post('/api/board/link/allow', {'screen': g, 'ok': True}); return req('POST', '/api/board/join/wait', {'wait': k})[1]['token']
def waiting(w): c = w.post('/api/board/link', {})[1]['code']; k = req('POST', '/api/board/join', {'code': c})[1]['wait']; return k, w.post('/api/board/link/status', {})[1]['links'][-1]['waiting'][0]['id']
@case('POST /api/board/join/wait')
def _(): w = World(); k, g = waiting(w); w.post('/api/board/link/allow', {'screen': g, 'ok': True}); return R('POST', '/api/board/join/wait', {'wait': k}), one
@case('POST /api/board/link/allow')
def _(): w = World(); k, g = waiting(w); return R('POST', '/api/board/link/allow', {'table': w.t, 'screen': g, 'ok': True}, w.dm), None
@case('POST /api/board/foehp', rows={'once_keys': 1}, key=True, rounds=3)
def _(): w = World(True); return R('POST', '/api/board/foehp', {'table': w.t, 'id': 'cp01', 'delta': 3}, screen(w)), lambda ans: '' if hp_of(w) == 67 else 'the goblin has %d HP after one tap of 3 damage from 70' % hp_of(w)
near = lambda w, k: len(w.rec().get(k) or [])
def count(k, d, w0={}):   # one more (or one fewer) thing in a list on the board
    def body(b):
        def f(w): x = b(w) if callable(b) else b; w0[k] = near(w, k); return x
        return f
    return body, lambda w, a: '' if near(w, k) - w0[k] == d else '%d instead of %d in %s' % (near(w, k) - w0[k], d, k)
fxm, fxm1 = count('fx', -1); cvm, cvm1 = count('covers', -1); skm, skm1 = count('stickers', -1)
bd('fx', fxm(lambda w: {'op': 'remove', 'id': fire(w)}), 'remove', after=fxm1)
COVER = {'op': 'place', 'cover': {'sh': 'rect', 'x': 4, 'y': 4, 'w': 2, 'h': 1, 'col': 'night'}}
bd('cover', cvm(lambda w: {'op': 'remove', 'id': w.post('/api/board/cover', COVER)[1]['board']['covers'][-1]['id']}), 'remove', after=cvm1)
bd('fog', lambda w: {'fog': {w.map: ''}}); bd('focus', lambda w: {'map': w.map}); bd('name', lambda w: {'id': w.ca, 'n': 'Pip the Bold'}, tok='a')
CARD = {'op': 'add', 'kind': 'note', 'text': 'Trap under the rug', 'x': 10, 'y': 20, 'w': 300}
bd('cards', lambda w: {'op': 'remove', 'id': w.post('/api/board/cards', CARD)[1]['card']['id']}, 'remove', rows={'board_cards': -1})
bd('cards', lambda w: {'op': 'show', 'id': w.post('/api/board/cards', CARD)[1]['card']['id']}, 'show')
def chest_card(w): c = w.post('/api/board/cards', {'op': 'add', 'kind': 'chest', 'ref': chest(w), 'x': 1, 'y': 1, 'w': 100})[1]['card']['id']; w.post('/api/board/cards', {'op': 'show', 'id': c}); return {'card': c}
bd('chest', chest_card)
HAND = {'op': 'note', 'title': 'A letter', 'note': 'Come alone'}
for o, d in (('show', {}), ('remove', {'board_handouts': -1})): bd('handout', lambda w, o=o: {'op': o, 'id': w.post('/api/board/handout', HAND)[1]['item']['id']}, o, rows=d)
def scene(w): s, r = w.post('/api/board/scene', {'op': 'save', 'name': 'Crypt ' + uuid.uuid4().hex[:5]}); assert s == 200, (s, r); return r['item']['id']
bd('scene', lambda w: {'op': 'delete', 'id': scene(w)}, 'delete', rows={'board_scenes': -1})
@case('POST /api/board/scene', 'POST /api/board/scene (load)', rows={'board_scenes': 1, 'once_keys': 2}, key=True)   # (its second key: the board as the load left it)
def _():
    w = World(True); i = scene(w); n = sql('SELECT COUNT(*) FROM board_maps WHERE board = ?', w.bd)[0][0]
    return R('POST', '/api/board/scene', {'table': w.t, 'op': 'load', 'id': i}, w.dm), lambda ans: '' if sql('SELECT COUNT(*) FROM board_maps WHERE board = ?', w.bd)[0][0] == n else 'the scene\'s maps are on the board twice'
@case('POST /api/board/scene', 'POST /api/board/scene (undo a load)', rows={'board_scenes': -1})
def _(): w = World(True); w.post('/api/board/scene', {'op': 'load', 'id': scene(w)}); return R('POST', '/api/board/scene', {'table': w.t, 'op': 'undo'}, w.dm), None
bd('sticker', skm(lambda w: {'op': 'del', 'id': w.post('/api/board/sticker', {'op': 'put', 'st': {'s': 'b:chest', 'x': 6, 'y': 4, 'w': 1}})[1]['board']['stickers'][-1]['id']}), 'del', after=skm1)
bd('live', {'k': 'ping', 'x': 2, 'y': 2}, each=True)

# uploads (a map, a handout, a sticker, an NPC shown, feedback with pictures: the presses below)
pic = lambda: jpeg(400, 300)
@case('DELETE /api/board/map/{id}', rows={'board_maps': -1})
def _(): w = World(True); return R('DELETE', '/api/board/map/' + w.map, None, w.dm), None
def fresh_pic(route, path, make, want, tok='dm', kind='image/jpeg'):   # an upload on a world of its own, and its removal
    f = lambda w: path(w)
    @case('POST ' + route, rows=want)
    def _(): w = World(True); raw, ct = form({}, [('file', make(), kind)]); return R('POST', f(w), None, getattr(w, tok), raw, ct), None
    @case('DELETE ' + route, rows={k: -v for k, v in want.items()})
    def _():
        w = World(True); p = f(w); s, r = req('POST', p, None, getattr(w, tok), *form({}, [('file', make(), kind)])); assert s == 200, (s, r)
        return R('DELETE', p.split('?')[0] + ('?updated=' + q(sql('SELECT updated FROM npcs WHERE owner = ?', w.dmid)[0][0]) if 'npcpic' in p else ''), None, getattr(w, tok)), None
fresh_pic('/api/board/map/campimg/{table}', lambda w: '/api/board/map/campimg/' + w.t, pic, {'table_pics': 1})
fresh_pic('/api/foe-pic/{eid}', lambda w: '/api/foe-pic/gob1', png, {'foe_pics': 1}, kind='image/png')
fresh_pic('/api/board/map/itempic/hb/{id}', lambda w: '/api/board/map/itempic/hb/' + item(w)['id'], pic, {'item_pics': 1})
def custom(w): req('PATCH', '/api/collections/characters/records/' + w.ca, {'data': {'id': 900000002, 'syncedAt': STAMP, 'inventory': [{'id': 'custom-1', 'custom': True, 'name': 'Lucky coin'}]}}, w.a); return '/api/board/map/itempic/%s/custom-1' % w.ca
fresh_pic('/api/board/map/itempic/{char}/{item}', custom, pic, {'item_pics': 1}, tok='a')
def npcpic(w): n = npc(w.dm); return '/api/board/map/npcpic/%s?updated=%s' % (n['id'], q(n['updated']))
fresh_pic('/api/board/map/npcpic/{id}', npcpic, png, {}, kind='image/png')
fresh_pic('/api/portrait/{id}', lambda w: '/api/portrait/' + w.ca, pic, {}, tok='a')
@case('POST /api/client-error', each=True)
def _(): return R('POST', '/api/client-error', {'m': 'TypeError: x is undefined', 'w': 'board.js:1:2'}), None

# D&D Beyond: verify, campaign
@case('POST /api/claim/{id}')
def _(): t, i, m = person(); return R('POST', '/api/claim/' + char(t, i, 900000003), {}, t), lambda ans: '' if len({d['code'] for d in oks(ans)}) == 1 else 'two different codes, only one is stored'
@case('POST /api/claim/{id}/check')
def _(): t, i, m = person(); c = char(t, i, 900000003); req('POST', '/api/claim/' + c, {}, t); return R('POST', '/api/claim/%s/check' % c, {}, t), None
@case('POST /api/ddb/campaign/{id}')
def _(): t, i, m = person(); return R('POST', '/api/ddb/campaign/' + char(t, i, 900000003), {}, t), None

# the records API (what the pages write straight)
rec = lambda c, i='': '/api/collections/%s/records%s' % (c, '/' + i if i else '')
@case('create characters', rows={'characters': 1})
def _(): t, i, m = person(); return R('POST', rec('characters'), {'ddb_id': 900000003, 'owner': i, 'data': {'id': 900000003}, 'visibility': 'private'}, t), None
@case('update characters')
def _(): w = W(); return R('PATCH', rec('characters', w.ca), {'data': {'id': 900000002, 'syncedAt': STAMP, 'inventory': []}}, w.a), None
@case('delete characters', rows={'characters': -1, 'play': -1})
def _(): t, i, m = person(); return R('DELETE', rec('characters', char(t, i, 900000003, state={'hp': 1})), None, t), None
@case('create play', rows={'play': 1})
def _(): t, i, m = person(); return R('POST', rec('play'), {'character': char(t, i, 900000003), 'state': {'hp': 5}}, t), None
def play_of(t, i): c = char(t, i, 900000003, state={'hp': 5}); return sql('SELECT id FROM play WHERE character = ?', c)[0][0]
@case('update play')
def _(): t, i, m = person(); p = play_of(t, i); return R('PATCH', rec('play', p), {'state': {'hp': 4}, 'rev': 0}, t), lambda ans: '' if sql('SELECT rev FROM play WHERE id = ?', p)[0][0] == len(oks(ans)) else 'the version does not count the saves'
@case('delete play', rows={'play': -1})
def _(): t, i, m = person(); return R('DELETE', rec('play', play_of(t, i)), None, t), None
NOTE = lambda w, **kw: dict({'character': w.ca, 'author': w.aid, 'scope': 'own', 'kind': 'story', 'text': 'We met', 'at': 1}, **kw)
@case('create notes', rows={'notes': 1})   # with the id the page gives it (web/sheet-boot.js), so a retry finds it there
def _(): w = W(); return R('POST', rec('notes'), NOTE(w, id=(uuid.uuid4().hex)[:15]), w.a), None
def jotted(w): return req('POST', rec('notes'), NOTE(w), w.a)[1]['id']
@case('update notes')
def _(): w = W(); return R('PATCH', rec('notes', jotted(w)), {'text': 'We met again'}, w.a), None
@case('delete notes', rows={'notes': -1})
def _(): w = W(); return R('DELETE', rec('notes', jotted(w)), None, w.a), None
@case('create feedback', rows={'feedback': 1}, mails=1, rounds=8)   # with the id the page gives it (#1207), so a retry is refused: one note, one mail
def _(): t, i, m = person(); return R('POST', rec('feedback'), {'id': uuid.uuid4().hex[:15], 'kind': 'idea', 'text': 'More dragons ' + uuid.uuid4().hex, 'page': '/x', 'author': i}, t), one
@case('update users')
def _(): t, i, m = person(); return R('PATCH', rec('users', i), {'username': 'tw' + uuid.uuid4().hex[:8]}, t), None
@case('delete users', rows={'users': -1})
def _():
    t, i, m = person(); req('POST', '/api/account/code', {'purpose': 'delete'}, t); req('POST', '/api/account/confirm', {'code': codes(m)[0]}, t); return R('DELETE', rec('users', i), None, t), None
@case('users request-otp', rows={'users': 1, '_otps': 1}, mails=1, once=True)
def _():
    m = 'fresh%s@example.test' % uuid.uuid4().hex[:8]; return R('POST', '/api/collections/users/request-otp', {'email': m}), None
@case('users auth-with-otp', rows={'_otps': -1}, per_ok='signins')   # both may sign in, each with a session that lives (signintwicetest A5): a log line each
def _():
    t, i, m = person(); o = req('POST', '/api/collections/users/request-otp', {'email': m})[1]['otpId']
    return R('POST', '/api/collections/users/auth-with-otp', {'otpId': o, 'password': codes(m)[0]}), tokens_true

# ── The jobs ─────────────────────────────────────────────────────────────────────────────────────────────────
OLD = '2024-01-01 00:00:00.000Z'
def cron(i, rows=None, mails=0, notices=False):
    def keep(f):
        @case('cron ' + i, rows=rows, mails=mails, notices=notices)
        def _(): after = f(); return R('POST', '/api/crons/' + i, {}, SU), (lambda ans: after()) if after else None
        return f
    return keep
@cron('access-recheck')
def _(): t, i, m = person(); c = char(t, i, 900000003); put("UPDATE characters SET verified = 1, checked = ? WHERE id = ?", OLD, c)
@cron('admin-log-cleanup', {'admin_log': -1})
def _(): req('POST', '/api/admin/characters/%s/unshare' % W().ca, {}, ADM()); put("UPDATE admin_log SET created = ? WHERE id = (SELECT id FROM admin_log ORDER BY created DESC LIMIT 1)", OLD)
@cron('board-fx-aim')
def _(): fire(W(True, 6))
@cron('board-links-cleanup', {'board_links': -1})
def _(): req('POST', '/api/crons/board-links-cleanup', {}, SU); settle(); w = World(); w.post('/api/board/link', {}); put('UPDATE board_links SET expires = ?, created = ? WHERE "table" = ?', OLD, OLD, w.t)
@cron('board-scene-undo-cleanup', {'board_scenes': -1})
def _(): w = World(True); w.post('/api/board/scene', {'op': 'load', 'id': scene(w)}); put("UPDATE board_scenes SET updated = ? WHERE kind = 'undo' AND dm = ?", OLD, w.dmid)
@cron('once-keys-cleanup', {'once_keys': -1})
def _(): put('DELETE FROM once_keys'); put("INSERT INTO once_keys (id, k, created) VALUES ('twiceoldkey0001', ?, ?)", 'a' * 64, OLD)
@cron('feedback-cleanup', {'feedback': -1})
def _(): put('UPDATE feedback SET created = ? WHERE id = ?', OLD, note())
@cron('hourly-cleanup', {'users': -1})
def _(): i = person()[1]; put('UPDATE users SET verified = 0, pw_set = 0, created = ? WHERE id = ?', OLD, i)
@cron('roll-cleanup', {'tables': -1, 'roll_feeds': -2})
def _(): req('POST', '/api/crons/roll-cleanup', {}, SU); settle(); put('UPDATE tables SET used = ? WHERE id = ?', OLD, W().table()[0])
@cron('signin-log-cleanup', {'signins': -1})
def _():
    t, i, m = person(); req('POST', '/api/collections/users/auth-with-password', {'identity': m, 'password': 'Passw0rd-tw'}); settle(); put('UPDATE signins SET created = ? WHERE user = ?', OLD, i)
@cron('staff-notify-flush', mails=1, notices=True)
def _(): flush(); req('POST', '/api/admin/notify/test', {}, staff()[0])
@cron('staff-digest', mails=1, notices=True)
def _(): flush(); put("UPDATE staff SET notify_digest_at = ?", int(time.time() * 1000)); s = staff(); req('POST', '/api/admin/notify', {'ev': {'feedback-new': 'day'}}, s[0]); note(); flush()


# ── One press, one record (#1207) ────────────────────────────────────────────────────────────────────────────
SAME, LATER = int(os.environ.get('SAME', '8')), int(os.environ.get('LATER', '2'))
PRESSES = []   # (route, name, the world a press needs, the request, the rows one press makes, what tells two answers apart, options)
def press(route, name, world, body, want, ident, tok='dm', **opt):
    """world: makes or shares a World. body(w): the request's body, the table added. opt: gain (w → a number that goes up by 1 with one
    press, for what lies inside the board), other (w → another account that may press this at the same table), out(w): takes the
    right to press this away, true(w, answers): what's wrong with what the answers say, twice=False: a second real press is refused,
    line=True: one at a time for an account, so of two at one moment one may be told "busy" (429). whole=True: body(w) gives the whole request (F)."""
    PRESSES.append((route, 'press ' + route + (' (%s)' % name if name else ''), world, lambda w: body(w) if opt.get('whole') else R('POST', route.split(' ')[1], dict(body(w), table=w.t), getattr(w, tok)), want, ident, opt))
class Solo:   # someone without a table yet
    def __init__(w): w.dm, w.dmid, w.dmmail = person(); w.t = ''; w.ca = char(w.dm, w.dmid, 900000003)
_solo = []
def solo():   # (a new one every 4 presses: 10 tables a day)
    if not _solo or _solo[0][1] >= 4: _solo[:] = [[Solo(), 0]]
    _solo[0][1] += 1; return _solo[0][0]
MAPPED = lambda: W(True, 4)
def codm(w):
    if not getattr(w, 'co', 0): w.co = req('POST', '/api/tables/codm', {'table': w.t, 'character': w.cb}, w.dm)[0]; assert w.co == 200
    return w.b
def undm(w): assert req('PATCH', '/api/collections/tables/records/' + w.t, {'dm': w.bid, 'creator': w.bid}, SU)[0] == 200
def leave(w): assert req('POST', '/api/tables/leave', {'table': w.t, 'character': w.ca}, w.a)[0] == 200
def opens(w, ans):   # each code shown finds the table (joining it: only a look, nobody sits down)
    t = person()[0]; return '' if all(req('POST', '/api/tables/join', {'code': d['code']}, t)[0] == 200 for d in oks(ans)) else 'a table code that opens nothing'
sat = lambda w, ans: opens(w, ans) or ('' if sql('SELECT COUNT(*) FROM memberships WHERE "table" = ? AND character = ?', oks(ans)[0]['table']['id'], w.ca)[0][0] == 1 else 'the character is not at the table')
made_table = lambda d: (d['table']['id'], d['code'])
press('POST /api/tables', '', solo, lambda w: {'name': 'Friday night', 'dm': True}, {'tables': 1, 'roll_feeds': 2}, made_table, true=opens)
press('POST /api/tables', 'with a character', solo, lambda w: {'name': 'Friday night', 'character': w.ca}, {'tables': 1, 'roll_feeds': 2, 'memberships': 1}, made_table, true=sat)
press('POST /api/tables/code', '', World, lambda w: {}, {'once_keys': 1}, lambda d: d['code'], out=undm, true=lambda w, ans: code_true(w.t, ans) or opens(w, ans))
press('POST /api/npcs', '', W, lambda w: {'name': 'Mara', 'shown': 'An innkeeper'}, {'npcs': 1}, lambda d: d['npc']['id'])
press('POST /api/homebrew', '', W, lambda w: {'name': 'Flame Tongue'}, {'homebrew_items': 1}, lambda d: d['item']['id'], other=codm, out=undm)
press('POST /api/chests', 'a new one', W, lambda w: CHEST, {'table_chests': 1}, lambda d: d['chest']['id'], other=codm, out=undm)
press('POST /api/journal', 'add', W, lambda w: {'op': 'add', 'text': 'The ogre is the mayor'}, {'dm_journal': 1}, lambda d: sorted(i['id'] for i in d['items']), out=undm)
press('POST /api/board/cards', 'add', MAPPED, lambda w: CARD, {'board_cards': 1}, lambda d: d['card']['id'], other=codm, out=undm)
press('POST /api/board/cards', 'add a chest', MAPPED, lambda w: {'op': 'add', 'kind': 'chest', 'ref': chest(w), 'x': 1, 'y': 1, 'w': 100}, {'board_cards': 1}, lambda d: d['card']['id'], twice=False)
press('POST /api/board/scene', 'save', MAPPED, lambda w: {'op': 'save', 'name': 'Vault'}, {'board_scenes': 1}, lambda d: d['item']['id'], out=undm)
press('POST /api/board/handout', 'note', MAPPED, lambda w: HAND, {'board_handouts': 1}, lambda d: d['item']['id'], out=undm)
press('POST /api/board/handout', 'npc', MAPPED, lambda w: {'op': 'npc', 'npc': npc(w.dm)['id']}, {'board_handouts': 1}, lambda d: d['item']['id'])
def live_art():   # an approved picture of a live pack, once
    if not _art: p = pack(); n = art(p)['name']; req('POST', '/api/admin/art/variant/%s/goblin/approve' % p, {'name': n}, ADM()); req('POST', '/api/admin/art/packs/' + p, {'status': 'live'}, ADM()); _art.append(sql('SELECT slug FROM art_packs WHERE id = ?', p)[0][0])
    return _art[0]
_art = []
press('POST /api/board/handout', 'art', MAPPED, lambda w: {'op': 'art', 'pack': live_art(), 'monster': 'goblin'}, {'board_handouts': 1}, lambda d: d['item']['id'])
last = lambda k: lambda d: d['board'][k][-1]['id']
WEB = {'sp': 'Web', 'by': 'dm', 'sh': 'cube', 'a': 4, 'x': 9, 'y': 9}
owls = lambda w: sum(t['k'] == 's' for t in w.rec()['tokens'])
press('POST /api/board/fx', 'place', MAPPED, lambda w: {'op': 'place', 'fx': WEB}, {'once_keys': 1}, last('fx'), gain=lambda w: near(w, 'fx'), other=codm, out=undm)
press('POST /api/board/fx', 'place a summon', MAPPED, lambda w: {'op': 'place', 'fx': WEB, 'summons': [{'n': 'Owl', 'x': 9, 'y': 9}]}, {'once_keys': 1}, last('fx'), gain=owls)
press('POST /api/board/fx', 'place, a player', lambda: World(True), lambda w: {'op': 'place', 'fx': dict(WEB, by=w.ca)}, {'once_keys': 1}, last('fx'), tok='a', gain=lambda w: near(w, 'fx'), out=leave)
press('POST /api/board/cover', 'place', MAPPED, lambda w: COVER, {'once_keys': 1}, last('covers'), gain=lambda w: near(w, 'covers'), other=codm, out=undm)
press('POST /api/board/sticker', 'put', MAPPED, lambda w: {'op': 'put', 'st': {'s': 'b:chest', 'x': 3, 'y': 4, 'w': 1}}, {'once_keys': 1}, last('stickers'), gain=lambda w: near(w, 'stickers'), out=undm)
def linked():   # the DM has a link with its screen in, and one nobody came in by
    w = World(); screen(w); w.post('/api/board/link', {}); return w
def link_true(w, ans):   # the code lets a screen in; the asker's other links are as after one press: the one with a screen stays, the other ended
    n = sql('SELECT COUNT(*) FROM board_links WHERE "table" = ? AND revoked = 0', w.t)[0][0]
    if n != 2: return '%d live links, not 2' % n
    bad = [d['code'] for d in oks(ans) if req('POST', '/api/board/join', {'code': d['code']})[0] != 200]
    return 'the DM was shown a screen code that already stopped working' if bad else ''
press('POST /api/board/link', '', linked, lambda w: {}, {'board_links': 1}, lambda d: (d['id'], d['code']), other=lambda w: w.a, out=undm, true=link_true)
def picture(route, name, body, want, ident=lambda d: d['id'], **opt):   # body(w): (path, fields, files); a file before the key is refused too, below
    press(route, name, MAPPED, lambda w: F(*body(w), w.dm), want, ident, line=True, whole=True, **opt)
other_dm = lambda w: person()[0]
picture('POST /api/board/map/{table}', '', lambda w: ('/api/board/map/' + w.t, {'name': 'Crypt'}, [('file', pic(), 'image/jpeg')]), {'board_maps': 1}, other=codm, out=undm)
VTT = json.dumps({'format': 0.3, 'resolution': {'map_origin': {'x': 0, 'y': 0}, 'map_size': {'x': 4, 'y': 3}, 'pixels_per_grid': 100}, 'line_of_sight': [[{'x': 1, 'y': 0}, {'x': 1, 'y': 2}]], 'portals': [], 'lights': []})
picture('POST /api/board/map/{table}', 'with walls', lambda w: ('/api/board/map/' + w.t, {'vtt': VTT}, [('file', pic(), 'image/jpeg')]), {'board_maps': 1}, ident=lambda d: (d['id'], json.dumps(d['vtt'], sort_keys=True)))
picture('POST /api/board/handout-pic/{table}', '', lambda w: ('/api/board/handout-pic/' + w.t, {'title': 'A letter'}, [('file', pic(), 'image/jpeg')]), {'board_handouts': 1}, out=undm)
picture('POST /api/board/map/sticker', '', lambda w: ('/api/board/map/sticker', {'name': 'Cart'}, [('file', png(), 'image/png')]), {'board_stickers': 1}, other=other_dm)
picture('POST /api/feedback/shots', '', lambda w: ('/api/feedback/shots', {'kind': 'bug', 'text': 'Screen is torn', 'page': '/x'}, [('shot', pic(), 'image/jpeg')]), {'feedback': 1}, gain=lambda w: len(mails()), other=other_dm)   # (gain: one mail)
def drawn(w):   # the DM's NPC with a picture
    if not getattr(w, 'npc', ''):
        p = npcpic(w); assert req('POST', p, None, w.dm, *form({}, [('file', png(), 'image/png')]))[0] == 200; w.npc = p.split('/')[5].split('?')[0]
    return {'npc': w.npc}
press('POST /api/board/handout-npc', '', MAPPED, drawn, {'board_handouts': 1}, lambda d: d['id'], line=True, out=undm)
def try_ident(f, d):
    try: return f(d)
    except (KeyError, TypeError, IndexError): return None

# ── Nothing forgotten ────────────────────────────────────────────────────────────────────────────────────────
NOT = {   # writes without a case here, and why
    'POST /api/patreon/start': 'server/patreon_test.go TestPatreonTwice', 'POST /api/patreon/finish': 'server/patreon_test.go TestPatreonTwice',
    'POST /api/patreon/unlink': 'server/patreon_test.go TestPatreonTwice', 'POST /api/patreon/webhook': 'server/patreon_test.go TestPatreonTwice',
    'cron patreonDaily': 'server/patreon_test.go TestPatreonTwice'}
found = set()
for f in glob.glob(ROOT + '/server/pb_hooks/*.js') + [x for x in glob.glob(ROOT + '/server/*.go') if not x.endswith('_test.go')]:
    src = open(f, encoding='utf8').read()
    src = '\n'.join(l for l in src.split('\n') if not l.lstrip().startswith('//'))
    found |= {'%s %s' % (m, p) for m, p in re.findall(r'routerAdd\(\s*"(\w+)",\s*"([^"]+)"', src) if m != 'GET'}
    found |= {'%s %s' % (m, p) for m, p in re.findall(r'\.(POST|PUT|PATCH|DELETE)\("([^"]+)"', src)}
    found |= {'cron ' + i for i in re.findall(r'(?:cronAdd|MustAdd)\(\s*"([^"]+)"', src)}
    if 'r.POST(clientErrPath' in src: found.add('POST /api/client-error')
for c in req('GET', '/api/collections?perPage=200', tok=SU)[1]['items']:
    if c['name'].startswith('_'): continue
    for k in ('create', 'update', 'delete'):
        if c.get(k + 'Rule') is not None and not (c['name'] == 'users' and k == 'create'): found.add('%s %s' % (k, c['name']))   # (nobody signs up with a create: ddb.pb.js refuses it)
have = {c[0] for c in CASES + PRESSES} | set(NOT)
check('every write route, job and open collection in the source (%d) has a case here' % len(found), found <= have and len(found) > 120, sorted(found - have))
check('…and no case is for a route that is gone', have - found <= {'users request-otp', 'users auth-with-otp'}, sorted(have - found))

# the clock runs the same jobs: a case near a minute one of them starts in (the hourly and quarter-hourly ones, the nightly ones) waits until it has run
MINUTES = set()
for f in glob.glob(ROOT + '/server/pb_hooks/*.js') + glob.glob(ROOT + '/server/*.go'):
    for m in re.findall(r'(?:cronAdd|MustAdd)\(\s*"[^"]+",\s*"(\S+) ', open(f, encoding='utf8').read()):
        MINUTES |= set(range(0, 60, int(m[2:]))) if m.startswith('*/') else {int(m)} if m.isdigit() else set()   # (every minute's two change nothing a case counts)
def clear_of_jobs():
    t = time.time() % 3600; m, sec = int(t // 60), t % 60
    if sec > 50 and (m + 1) % 60 in MINUTES: time.sleep(63 - sec)
    elif sec < 3 and m in MINUTES: time.sleep(3 - sec)

# ── Run ──────────────────────────────────────────────────────────────────────────────────────────────────────
# Known, and left as it is: "repeated staff log lines" and "the test mail for staff" are out of #1207's scope (its spec,
# "Scope"). The action itself happens once; only these cases, only at one moment, only one line or mail more.
OUT_OF_SCOPE = dict({'POST /api/admin/' + x: 'log' for x in ('feedback/{id}', 'users/{id}/logout', 'users/{id}/limits', 'users/{id}/remove-password', 'users/{id}/storage',
    'characters/{id}/unshare', 'notify', 'art/packs/{id}', 'art/variant/{pack}/{monster}/approve', 'art/variant/{pack}/{monster}/reject')},
    **{'DELETE /api/admin/feedback/{id}': 'log', 'DELETE /api/admin/previews/{page}': 'log', 'POST /api/admin/notify/test': 'mail'})
bad, two_lines = [], []
for route, name, setup, want, sent, each, rounds, notices, once, key, per_ok in CASES:
    if ONLY and not any(o in name for o in ONLY): continue
    for how, send in (('at once', at_once), ('again', again))[:1 if once else 2]:
        why, ans = [], []
        for _ in range(rounds if how == 'at once' else 1):
            try: r, after = setup()
            except Exception as e: why.append('set-up failed: %s: %s' % (type(e).__name__, str(e)[:300])); break
            if key: r['body'] = dict(r['body'], once=newkey())
            clear_of_jobs(); settle(); r0, m0 = rows(), len(mails(notices))
            ans = send(*(r if isinstance(r, list) else [r, r])); settle(1.5 if notices else 0.5 if route.startswith('cron') else 0.12)
            if any(not 0 < s < 500 for s, _ in ans): why.append('a server error')
            if not oks(ans): why.append('neither worked')
            r1 = rows(); got = {t: r1[t] - r0[t] for t in TABLES if r1[t] != r0[t]}
            if per_ok: want = dict(want, **{per_ok: len(oks(ans))})
            more = OUT_OF_SCOPE.get(name) if how == 'at once' else None
            if more == 'log' and got == dict(want, admin_log=2): two_lines.append(name)
            elif got != want: why.append('rows changed %s, one request makes %s' % (got, want))
            w = after(ans) if after else ''
            if w: why.append(w)
            settle(); n = len(mails(notices)) - m0
            if more == 'mail' and n == sent + 1: two_lines.append(name)
            elif n != sent: why.append('%d mails, one request sends %d' % (n, sent))
            if why: break
        if why: bad.append((name, how))
        while STAFF[1:]: req('DELETE', '/api/collections/staff/records/' + STAFF.pop(), tok=SU)   # (each admin gets every notice)
        check('%s, %s%s' % (name, how, ': each press counts once' if each else ''), not why, {'why': why, 'answers': [[s, (d if s != 200 else '')] for s, d in ans]})
if two_lines: print('(known, out of scope of #1207: one staff log line or test mail too many: %s)' % '; '.join(two_lines))
# ── Run: the presses ─────────────────────────────────────────────────────────────────────────────────────────
def with_key(r, k):
    if not r.get('form'): return dict(r, body=dict(r['body'], once=k))
    return F(r['path'], dict({'once': k}, **r['form'][0]), r['form'][1], r['tok'])   # the first field
def go(w, gain, f):   # sends f() → (its answers, the rows that changed, how much the count on the board went up)
    settle(); r0, g0 = rows(), gain(w) if gain else 0
    ans = f(); settle(); r1 = rows()
    return ans, {t: r1[t] - r0[t] for t in TABLES if r1[t] != r0[t]}, (gain(w) if gain else 0) - g0
def told(ident, ans, w, opt):   # what's wrong with two answers to one press
    ids = [try_ident(ident, d) if s == 200 else None for s, d in ans]
    if opt.get('line') and [s for s, _ in ans].count(200) == 1 and any(s == 429 for s, _ in ans): return opt['true'](w, ans) if 'true' in opt else ''
    if [s for s, _ in ans] != [200, 200]: return 'answers %s' % [[s, '' if s == 200 else d] for s, d in ans]
    if None in ids or ids[0] != ids[1]: return 'two different answers: %s' % ids
    return opt['true'](w, ans) if 'true' in opt else ''
one1 = lambda r: req('POST', r['path'], r['body'], r['tok'], r['raw'], r['ctype'], r.get('xff'))
fresh = lambda world: {MAPPED: lambda: World(True), W: World, solo: Solo}.get(world, world)()   # one that no other press shares
later, times = [], lambda want, n: {k: v * n for k, v in want.items()}
MINE = [p for p in PRESSES if not ONLY or any(o in p[1] for o in ONLY)]
for route, name, world, body, want, ident, opt in MINE:
    gain, why, t = opt.get('gain'), [], time.time(); up1 = 1 if gain else 0; nokey = {k: v for k, v in want.items() if k != 'once_keys'}
    for _ in range(SAME):
        w = world(); r = with_key(body(w), newkey()); clear_of_jobs(); ans, got, up = go(w, gain, lambda: at_once(r, r))
        if (got, up) != (want, up1): why.append('rows %s, on the board %d; one press makes %s, %d' % (got, up, want, up1))
        why += [x for x in [told(ident, ans, w, opt)] if x]
    check('%s: the same press twice at one moment counts once (%d pairs)' % (name, SAME), not why, why[:3])
    for _ in range(LATER):   # the second one goes out below, 3 seconds later
        w = fresh(world); r = with_key(body(w), newkey()); ans, got, up = go(w, gain, lambda: [one1(r)]); later.append((name, w, r, ans, (got, up) == (want, up1), time.time()))
    if opt.get('twice', True):
        w = world(); r = body(w); two = [with_key(r, newkey()), with_key(r, newkey())]
        ans, got, up = go(w, gain, lambda: [one1(x) for x in two] if opt.get('line') else at_once(*two))
        n = [try_ident(ident, d) for _, d in ans]
        check('%s: (guard) two real presses make two' % name, [s for s, _ in ans] == [200, 200] and (got, up) == (times(want, 2), 2 * up1) and n[0] != n[1], [got, up, ans])
        w = world(); r = body(w); ans, got, up = go(w, gain, lambda: [one1(r), one1(r)])
        check('%s: (guard) without a key each counts, as before' % name, [s for s, _ in ans] == [200, 200] and (got, up) == (times(nokey, 2), 2 * up1), [got, up, ans])
        k = newkey(); w = world(); r = with_key(body(w), k); a = one1(r); w2 = w if opt.get('other') else fresh(world)
        r2 = with_key(dict(r, tok=opt['other'](w)), k) if opt.get('other') else with_key(body(w2), k)
        ans, got, up = go(w2, gain, lambda: [one1(r2)])
        check('%s: (guard) another account with the same key makes its own' % name, a[0] == ans[0][0] == 200 and (got, up) == (want, up1) and try_ident(ident, a[1]) != try_ident(ident, ans[0][1]), [got, up, a[0], ans])
    w = world(); r = body(w); ans, got, up = go(w, gain, lambda: [one1(with_key(r, x)) for x in ('short', 'A' * 20, 5, '')])
    check('%s: a key of another shape is refused, nothing saved' % name, [s for s, _ in ans] == [400] * 4 and not got and not up, [ans, got, up])
    if r.get('form'):
        w = world(); r = body(w); line = b'--' + r['ctype'].split('=')[1].encode(); cut = r['raw'].rindex(line)
        late = dict(r, raw=r['raw'][:cut] + line + b'\r\nContent-Disposition: form-data; name="once"\r\n\r\n' + newkey().encode() + b'\r\n' + r['raw'][cut:])
        ans, got, up = go(w, gain, lambda: [one1(late)])
        check('%s: a file before the key is refused, nothing saved' % name, ans[0][0] == 400 and 'nce' in ans[0][1]['message'] and not got and not up, [ans, got, up])
    if opt.get('out'):
        w = fresh(world); r = with_key(body(w), newkey()); a = one1(r); opt['out'](w); b, c = one1(r), one1(with_key(r, newkey()))
        check('%s: (guard) who lost the right gets the refusal of a new press' % name, a[0] == 200 and b == c and b[0] in (403, 404), [a[0], b, c])
    print('(%s: %.0f s)' % (name, time.time() - t))
for name, w, r, first, ok1, at in later:
    time.sleep(max(0, 3 - (time.time() - at)))   # one pause for them all: by the second case it is long over
    _, _, _, _, want, ident, opt = next(p for p in PRESSES if p[1] == name)
    ans, got, up = go(w, opt.get('gain'), lambda: [one1(r)]); wrong = told(ident, first + ans, w, opt)
    check('%s: sent again 3 seconds later, still once' % name, ok1 and not got and not up and not wrong, [ok1, got, up, wrong])
def last_place(name, r, more):   # r: the press that takes the last place; more: what a press after it is told
    at = at_once(r, r); b, c = one1(r), one1(with_key(r, newkey()))
    check('press %s: the last place, sent twice at once and again: each time an answer, and a new press is refused' % name, [x[0] for x in at] + [b[0]] == [200] * 3 and c[0] == more, [at, b, c])
if not ONLY or any('press' in o for o in ONLY):
    p = Solo(); [req('POST', '/api/collections/tables/records', {'kind': 'code', 'code': 'TBL-' + uuid.uuid4().hex[:8].upper(), 'name': 'Old', 'creator': p.dmid, 'dm': p.dmid}, SU) for _ in range(19)]
    last_place('the 20th table', R('POST', '/api/tables', {'name': 'Twenty', 'dm': True, 'once': newkey()}, p.dm), 400)
    p = Solo(); [req('POST', '/api/tables', {'name': 'Today', 'dm': True}, p.dm) for _ in range(9)]
    last_place('the 10th table of the day', R('POST', '/api/tables', {'name': 'Ten', 'dm': True, 'once': newkey()}, p.dm), 400)
    w = World(True); [w.post('/api/board/handout', HAND) for _ in range(11)]
    last_place('the 12th handout', R('POST', '/api/board/handout', dict(HAND, table=w.t, once=newkey()), w.dm), 400)
    w = World(); [w.post('/api/board/link', {}) for _ in range(9)]
    last_place('the 10th screen code in a minute', R('POST', '/api/board/link', {'table': w.t, 'once': newkey()}, w.dm), 429)
    w = World(); b = {'once': newkey()}; a = w.post('/api/board/link', b); w.post('/api/board/link/end', {}); c = w.post('/api/board/link', b)
    check('press a screen link that has ended: a repeat is refused, no new link', a[0] == 200 and c[0] == 400 and sql('SELECT COUNT(*) FROM board_links WHERE "table" = ?', w.t)[0][0] == 1, [a, c])
    w = World(); b = {'once': newkey()}; a = w.post('/api/board/link', b); req('PATCH', '/api/collections/board_links/records/' + a[1]['id'], {'made_by': w.bid}, SU); c, d = w.post('/api/board/link', b), w.post('/api/board/link', b)
    check('press a screen link whose code another host has: the next code, and a repeat finds that one', a[0] == c[0] == 200 and c == d and c[1]['code'] != a[1]['code'], [a, c, d])
    p = Solo(); b = {'name': 'Seat', 'character': p.ca, 'once': newkey()}; a = req('POST', '/api/tables', b, p.dm); put('DELETE FROM memberships WHERE character = ?', p.ca); c = req('POST', '/api/tables', b, p.dm)
    check('press a table whose first try stopped before the seat: the repeat seats the character', a[0] == c[0] == 200 and a[1] == c[1] and sql('SELECT COUNT(*) FROM memberships WHERE character = ?', p.ca)[0][0] == 1, [a, c])
for i in STAFF + [x[0] for x in sql('SELECT id FROM staff WHERE email LIKE ?', 'new%s%%' % RUN)]: req('DELETE', '/api/collections/staff/records/' + i, tok=SU)   # admintest counts the staff list
for x in sql("SELECT id FROM admin_log WHERE actor LIKE ?", 'st%s%%' % RUN): req('DELETE', '/api/collections/admin_log/records/' + x[0], tok=SU)   # …and reads the log
if GAPS:
    g = sorted(GAPS); print('(%d pairs sent at once: half within %.0f µs of each other, the slowest %.0f µs)' % (len(g), g[len(g) // 2], g[-1]))
    check('the pairs really went out in the same millisecond (median under 1,000 µs)', g[len(g) // 2] < 1000, g[-5:])
if bad: print('%d broke: %s' % (len(bad), '; '.join('%s (%s)' % b for b in bad)))
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
