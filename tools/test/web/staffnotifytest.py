# Server test: staff notification emails, the core (#160 slice S1; server/pb_hooks/notify_utils.js, notify.pb.js,
# pb_migrations/1765500000_staff_notify.js; spec claude/staff-notify-spec.md, Menno's decisions D1–D9, 17 Dec).
# Why: these mails reach staff inboxes, so the test pins who gets what:
#   • the routes are staff only (404 for a player, a DM, a board tablet, signed out); each sets only their own choices;
#     a moderator can't choose admin-only events, an admin can't switch a security event off (400); a change is logged
#   • no settings: the defaults (security events to every admin, the actor and the account it was about)
#   • nobody is mailed about their own action (D5), except security events
#   • the 11th instant mail in an hour becomes one "1 more" mail; the test mail past the cap is refused (429)
#   • a staff member removed before the flush gets no one else's events, but their own removal mail still goes; a
#     demoted admin gets no admin-only mail
#   • the daily summary has counts only (no player name or email), comes once however often it runs, and not on a
#     quiet day
#   • the migration goes down and up again on a copy (REVIEW.md R1)
# Runs its OWN PocketBase on port 8098 (NOTIFY_HOUR=10; never at the same time as staffnotifybudgettest, which uses
# that port too), with one extra test-only hook added to its copy of the hooks: POST /api/test/notify (superuser only)
# queues events as the slice S2 senders will (admin_utils.js log(), feedback.pb.js), since in S1 nothing calls
# notify() yet. Crons are run through POST /api/crons/<id> (they run in the background: the test waits for mails, no
# fixed waits, R13). Accounts are made by the test superuser (R11). The URL argument is accepted and ignored.
# Run: python3 tools/test/web/staffnotifytest.py, or bash tools/verify.sh staffnotifytest
import email, email.header, json, os, re, shutil, sqlite3, subprocess, sys, tempfile, time, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _http
from _http import req, check, all_ok
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PORT = int(os.environ.get('STAFFNOTIFY_PORT', '8098'))   # a run in another worktree passes its own
WORK = '/tmp/staffnotify-%d' % PORT
_http.B = 'http://127.0.0.1:%d' % PORT
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
R = uuid.uuid4().hex[:6]
HOOK = '''routerAdd("POST", "/api/test/notify", (e) => {
  const b = e.requestInfo().body || {}, n = require(`${__hooks}/notify_utils.js`);
  for (let i = 0; i < (b.count || 1); i++) n.notify(b.event, b.data || {});
  return e.json(200, { ok: true });
}, $apis.requireSuperuserAuth());
'''

# Starts the test's own server: a copy of the built hooks plus the test hook, the rest of this checkout as it is.
def start(**env):
    app = tempfile.mkdtemp(prefix='staffnotify-app')
    for d in ('server', 'tools'): os.symlink(os.path.join(ROOT, d), os.path.join(app, d))
    os.makedirs(os.path.join(app, 'dist'))
    os.symlink(os.path.join(ROOT, 'dist', 'web'), os.path.join(app, 'dist', 'web'))
    shutil.copytree(os.path.join(ROOT, 'dist', 'pb_hooks'), os.path.join(app, 'dist', 'pb_hooks'))
    open(os.path.join(app, 'dist', 'pb_hooks', 'zz_notifytest.pb.js'), 'w').write(HOOK)
    # the every-minute flush never runs by itself here (31 February), only when a test calls FLUSH(): on a whole minute it
    # fell between two steps of a test and took the queue (#1198). That it is every minute in the app is checked here too.
    nf = os.path.join(app, 'dist', 'pb_hooks', 'notify.pb.js'); js = open(nf).read(); off = re.sub(r'(cronAdd\("staff-notify-flush",\s*)"\* \* \* \* \*"', r'\1"0 0 31 2 *"', js)
    if off == js: return False, 'notify.pb.js: no every-minute staff-notify-flush cron found'
    open(nf, 'w').write(off)
    e = dict(os.environ, APP_DIR=app, PB_PORT=str(PORT), PB_WORK=WORK, PB_PID=WORK + '.pid', PB_LOG=WORK + '.log',
             DT_TEST_NO_LIMITS='1', DDB_FIXTURES=os.path.join(ROOT, 'tools/test/fixtures/ddb'), **env)
    subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh'), 'mail'], env=e)
    r = subprocess.run(['bash', os.path.join(ROOT, 'tools/devserver.sh'), 'reset'], env=e, capture_output=True, text=True)
    return r.returncode == 0, r.stderr[-400:]
def stop():
    try: os.kill(int(open(WORK + '.pid').read()), 15)
    except (OSError, ValueError): pass

# Every mail to addr: [{subject, html}]
def mails(addr):
    try: t = open(SINK, encoding='utf8', errors='replace').read()
    except FileNotFoundError: return []
    out = []
    for part in t.split('=== TO ')[1:]:
        if part.split('\n', 1)[0].strip().lower() != addr.lower(): continue
        m = email.message_from_string(part.split('\n', 1)[1])
        body = ''.join((p.get_payload(decode=True) or b'').decode('utf8', 'replace') for p in m.walk() if p.get_content_type() == 'text/html')
        out.append({'subject': str(email.header.make_header(email.header.decode_header(m['Subject'] or ''))), 'html': body})
    return out
def subj(addr, s): return len([m for m in mails(addr) if s in m['subject']])
# Waits (up to 60 s) until addr has n mails whose subject holds s; returns how many it has
def wait(addr, s, n=1):
    for _ in range(600):
        if subj(addr, s) >= n: break
        time.sleep(0.1)
    return subj(addr, s)
EV = lambda event, data=None, count=1: req('POST', '/api/test/notify', {'event': event, 'data': data or {}, 'count': count}, SU)[0]
FLUSH = lambda: req('POST', '/api/crons/staff-notify-flush', {}, SU)[0]
TEST = 'Test email'
SU = None
# A test mail to each of toks, a flush, and a wait for them: everything queued before is sent by then (one flush
# sends in queue order)
def settle(*people):
    for p in people: req('POST', '/api/admin/notify/test', {}, p['tok'])
    n0 = {p['email']: subj(p['email'], TEST) for p in people}; FLUSH()
    return all(wait(p['email'], TEST, n0[p['email']] + 1) > n0[p['email']] for p in people)

# The test superuser's token (module-wide, for the helpers) and the sink as the server's mail server
def login():
    global SU
    SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test', 'appURL': 'http://127.0.0.1:%d' % PORT},
        'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)
# A staff account made by the superuser, signed in by impersonation (the two-step sign-in has its own test, admintest)
def staff(n, role):
    addr = 'sn%s-%s@example.test' % (n.lower(), R)
    s, st = req('POST', '/api/collections/staff/records', {'email': addr, 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
        'role': role, 'name': n + R, 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
    tok = req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
    return {'tok': tok, 'id': st['id'], 'email': addr, 'name': n + R}

# (staffnotifybudgettest.py imports the helpers above)
if __name__ == '__main__':
    ok, err = start(NOTIFY_HOUR='10')
    check('its own server starts (port %d, NOTIFY_HOUR=10)' % PORT, ok, err)
    try:
        login()
        ADA, BO, MO = staff('Ada', 'admin'), staff('Bo', 'admin'), staff('Mo', 'moderator')

        # ── Who may use the routes ──
        (tp, ip), (td, idm) = _http.user('snp' + R), _http.user('sndm' + R)
        T = req('POST', '/api/tables', {'name': 'Notify ' + R, 'dm': True}, td)[1]['table']['id']
        req('POST', '/api/board/open', {'table': T}, td); req('POST', '/api/board/link', {'table': T}, td)
        lk = req('GET', '/api/collections/board_links/records?filter=' + __import__('urllib.parse').parse.quote('table="%s"' % T), tok=SU)[1]['items']
        g = req('POST', '/api/collections/board_guests/records', {'table': T, 'link': lk[0]['id'] if lk else '', 'allowed': True, 'email': 'sntab%s@board.invalid' % R,
            'password': 'Tablet-pass-12345', 'passwordConfirm': 'Tablet-pass-12345'}, SU)[1]
        tab = req('POST', '/api/collections/board_guests/impersonate/' + g.get('id', 'x'), {'duration': 600}, SU)[1].get('token')
        check('set-up: a player, a DM and a board tablet', tp and td and tab, g)
        codes = [req(m, p, b, t)[0] for t in (tp, td, None) for m, p, b in (('GET', '/api/admin/notify', None), ('POST', '/api/admin/notify', {'ev': {'signin': 'now'}}), ('POST', '/api/admin/notify/test', {}))]
        check('the three routes are 404 for a player, a DM and signed out', codes == [404] * 9, codes)
        # a board tablet: the board-only guard (server/, before any hook) answers it on every admin route alike
        tcodes = [req(m, p, b, tab)[0] for m, p, b in (('GET', '/api/admin/notify', None), ('POST', '/api/admin/notify', {'ev': {'signin': 'now'}}), ('POST', '/api/admin/notify/test', {}), ('GET', '/api/admin/overview', None))]
        check('…and refused for a board tablet, as the other admin routes are', len(set(tcodes)) == 1 and tcodes[0] in (403, 404), tcodes)

        # ── Settings ──
        s, a = req('GET', '/api/admin/notify', tok=ADA['tok'])
        check('an admin with no settings: security events at once, the rest off', s == 200 and a['ev']['staff-add'] == 'now' and a['ev']['wrong-code'] == 'now'
              and a['ev']['signin'] == 'off' and 'staff-remove' in a['floor'] and 'signin' in a['allowed'] and 'signin' not in a['floor'], a)
        s, m = req('GET', '/api/admin/notify', tok=MO['tok'])
        check('a moderator may choose only feedback and reports (and gets the wrong-code warning, always)', s == 200 and m['allowed'] == ['wrong-code', 'feedback-new', 'report']
              and m['floor'] == ['wrong-code'] and set(m['ev']) == set(m['allowed']), m)
        s, _ = req('POST', '/api/admin/notify', {'ev': {'signin': 'now'}}, MO['tok']); check('a moderator choosing an admin-only event: 400', s == 400, _)
        s1, _ = req('POST', '/api/admin/notify', {'ev': {'staff-add': 'off'}}, ADA['tok'])
        s2, _ = req('POST', '/api/admin/notify', {'ev': {'staff-remove': 'day'}}, ADA['tok'])
        s3, _ = req('POST', '/api/admin/notify', {'ev': {'signin': 'loud'}}, ADA['tok'])
        check('an admin switching a security event off or to the summary: 400; an unknown choice: 400', [s1, s2, s3] == [400, 400, 400], [s1, s2, s3])
        s, b = req('POST', '/api/admin/notify', {'ev': {'signin': 'now', 'feedback-new': 'now'}}, BO['tok'])
        check('an admin chooses instant mails for sign-ins and new feedback', s == 200 and b['ev']['signin'] == 'now' and b['ev']['feedback-new'] == 'now', b)
        req('POST', '/api/admin/notify', {'ev': {'feedback-new': 'now'}}, MO['tok'])
        s, l = req('GET', '/api/collections/admin_log/records?perPage=20&filter=' + __import__('urllib.parse').parse.quote("action='notify-set'"), tok=SU)
        rows = [(r['actor'], r['detail']) for r in l.get('items', [])]
        check('…one admin_log row "notify-set" per change, with who and what', any(a == 'Bo' + R and sorted(d.split(', ')) == ['feedback-new: now', 'signin: now'] for a, d in rows) and ('Mo' + R, 'feedback-new: now') in rows and len(rows) == 2, rows)
        check('…and the settings are the staff member\'s own: Ada\'s stay the defaults', req('GET', '/api/admin/notify', tok=ADA['tok'])[1]['ev']['signin'] == 'off')

        # ── Default mails, own actions ──
        NEW = 'snnew-%s@example.test' % R
        EV('staff-add', {'actor': ADA['name'], 'target': NEW, 'detail': 'moderator'})
        EV('signin', {'actor': MO['name']}); EV('signin', {'actor': BO['name']})
        check('…(the queue flushes)', settle(ADA, BO, MO))
        ADD = 'A staff account was added'
        check('staff-add with no settings: every admin and the actor get it at once (D2 b), and the account it was about', subj(ADA['email'], ADD) == 1 and subj(BO['email'], ADD) == 1 and subj(NEW, ADD) == 1, [subj(x, ADD) for x in (ADA['email'], BO['email'], NEW)])
        check('…a moderator doesn\'t (D3)', subj(MO['email'], ADD) == 0)
        h = (mails(BO['email']) or [{'html': ''}])[0]['html']
        check('…the mail says who, when (UTC and Paris) and links to Site admin', ('Ada' + R) in h and 'UTC' in h and 'Paris' in h and '/admin' in h, h[:300])
        SIG = 'A staff member signed in'
        check('a sign-in: to the admin who chose it, not to the one with the defaults, and not about their own (D5)', subj(BO['email'], SIG) == 1 and subj(ADA['email'], SIG) == 0, [subj(BO['email'], SIG), subj(ADA['email'], SIG)])
        EV('staff-add', {'actor': ADA['name'], 'target': NEW, 'detail': 'moderator'})
        check('…(the queue flushes)', settle(ADA))
        check('the same security event about the same account within 10 minutes: once', subj(ADA['email'], ADD) == 1)

        # ── Removed and demoted staff ──
        CY = staff('Cy', 'admin'); req('POST', '/api/admin/notify', {'ev': {'signin': 'now'}}, CY['tok'])
        req('PATCH', '/api/collections/staff/records/' + CY['id'], {'role': 'moderator'}, SU)
        EV('staff-remove', {'actor': ADA['name'], 'target': {'id': MO['id'], 'email': MO['email'], 'name': MO['name']}})
        EV('feedback-new', {}); EV('signin', {'actor': ADA['name']})
        req('DELETE', '/api/collections/staff/records/' + MO['id'], tok=SU)
        check('…(the queue flushes)', settle(BO, CY))
        REM, FB = 'A staff account was removed', 'New feedback arrived'
        check('removed before the flush: their own removal mail still goes', subj(MO['email'], REM) == 1)
        check('…but no one else\'s events (the new feedback they chose)', subj(MO['email'], FB) == 0 and subj(BO['email'], FB) == 1, [subj(MO['email'], FB), subj(BO['email'], FB)])
        check('a demoted admin gets no admin-only mail (sign-ins they chose as admin)', subj(CY['email'], SIG) == 0 and subj(CY['email'], REM) == 0)
        check('…and sees only what a moderator may choose', req('GET', '/api/admin/notify', tok=CY['tok'])[1]['allowed'] == ['wrong-code', 'feedback-new', 'report'])

        # ── The hourly cap ──
        DI = staff('Di', 'admin'); req('POST', '/api/admin/notify', {'ev': {'report': 'now'}}, DI['tok'])
        EV('report', {}, 11); FLUSH()
        MORE = '1 more events'
        check('11 instant mails in an hour: 10 mails, then one "1 more" mail', wait(DI['email'], MORE) == 1 and subj(DI['email'], 'A picture was reported') == 10, [subj(DI['email'], 'A picture was reported'), subj(DI['email'], MORE)])
        s, _ = req('POST', '/api/admin/notify/test', {}, DI['tok']); check('…and the test mail past the cap is refused (429)', s == 429, s)

        # ── The daily summary ──
        req('POST', '/api/admin/notify', {'ev': {'unshare': 'day'}}, ADA['tok'])
        EM = staff('Em', 'moderator'); req('POST', '/api/admin/notify', {'ev': {'report': 'day'}}, EM['tok'])
        for _i in range(2): req('POST', '/api/collections/admin_log/records', {'actor': BO['name'], 'action': 'unshare', 'target': 'snplayer' + R, 'detail': 'Pip (D&D Beyond 1), was party', 'player': ip}, SU)
        req('POST', '/api/crons/staff-digest', {}, SU); req('POST', '/api/crons/staff-digest', {}, SU)
        DG = 'your daily summary'
        check('the daily summary comes to the admin who chose one', wait(ADA['email'], DG) >= 1)
        d = [m for m in mails(ADA['email']) if DG in m['subject']][0]['html']
        check('…with counts (2 unshares), sign-in code and staff mail counts', 'A character was unshared: 2' in d and 'Sign-in code emails' in d and 'Staff emails' in d, d[:600])
        check('…and no player\'s name or email', ('snplayer' + R) not in d and 'snp' + R + '@' not in d and 'Pip' not in d)
        check('…(a later flush)', settle(ADA))
        check('two runs: one summary', subj(ADA['email'], DG) == 1, subj(ADA['email'], DG))
        check('a quiet day (no reports for the moderator who chose them): no summary', subj(EM['email'], DG) == 0)
        BO_DG = subj(BO['email'], DG); check('…and nothing for staff with the summary off', BO_DG == 0, BO_DG)

        # ── The migration: down and up again on a copy (R1) ──
        PB = os.environ.get('PB_BIN', '/home/claude/pbbin/pocketbase'); MIG = os.path.join(WORK, 'pb_migrations')
        tmp = tempfile.mkdtemp(prefix='snmig'); os.makedirs(os.path.join(tmp, 'pb_data'))
        for f in ('data.db', 'auxiliary.db'):
            src = sqlite3.connect(os.path.join(WORK, 'pb_data', f)); dst = sqlite3.connect(os.path.join(tmp, 'pb_data', f)); src.backup(dst); dst.close(); src.close()
        def fields():
            c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db')); f = [x['name'] for x in json.loads(c.execute("SELECT fields FROM _collections WHERE name = 'staff'").fetchone()[0])]; c.close(); return f
        c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db'))
        c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765500000_staff_notify.js'"); c.commit(); c.close()
        dn = subprocess.run([PB, 'migrate', 'down', '1', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MIG], capture_output=True, text=True, input='y\n')
        f_down = fields()
        check('migration down: notify and notify_digest_at go from staff', dn.returncode == 0 and 'notify' not in f_down and 'notify_digest_at' not in f_down and 'totp_secret' in f_down, [dn.returncode, dn.stderr[-300:], f_down])
        upm = subprocess.run([PB, 'migrate', 'up', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MIG], capture_output=True, text=True)
        check('…and up again: both back', upm.returncode == 0 and {'notify', 'notify_digest_at'} <= set(fields()), [upm.returncode, upm.stderr[-300:]])
        shutil.rmtree(tmp, ignore_errors=True)
    finally:
        stop()
    sys.exit(0 if all_ok() else 1)
