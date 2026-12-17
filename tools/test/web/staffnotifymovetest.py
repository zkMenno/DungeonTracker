# Server test: the existing staff mails, moved onto the staff mail queue (#160 slice S2; server/pb_hooks/admin_utils.js
# log() and failed(), admin.pb.js, mail_utils.js budgetAlert, feedback.pb.js; spec claude/staff-notify-spec.md,
# Menno's decisions 17 Dec: D2 (b) security mails to every admin AND the actor, D8 mails never name players).
# Why: these mails were sent inline by each route before; now the real routes only queue them, so the test pins that
# the same people still hear of the same things, through the routes themselves (not a test hook):
#   • adding staff mails the other admins, the admin who did it and the new account; not a moderator
#   • a promotion, a demotion, a removal and a step-up lockout (10 wrong app codes) mail every admin and the account
#     it was about (read before the delete, so a removed member still hears of it)
#   • the first wrong sign-in code mails the account itself, once an hour
#   • the support mailbox still gets the feedback and report mails; a staff member set to "feedback-new: now" gets one
#     mail, which never names the player who sent it
#   • the code mail that reaches 80 % of MAIL_DAY is in the sink before the budget alert (the code request never waits
#     on staff mail), and the alert goes to the admins once in 24 hours
# Runs its OWN PocketBase on port 8098 (MAIL_DAY=10), with staffnotifytest.py's helpers and test hook plus one more
# test-only route that calls budgetAlert again; never at the same time as staffnotifytest or staffnotifybudgettest
# (same port). Crons run through POST /api/crons/<id>; the test waits for mails, no fixed waits (R13). Accounts are made
# by the test superuser (R11). The URL argument is accepted and ignored.
# Run: python3 tools/test/web/staffnotifymovetest.py, or bash tools/verify.sh staffnotifymovetest
import base64, hashlib, hmac, os, struct, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _http
import staffnotifytest as sn
from _http import req, check, all_ok
R = sn.R
sn.HOOK += '''routerAdd("POST", "/api/test/budget-alert", (e) => {
  require(`${__hooks}/mail_utils.js`).budgetAlert(8);
  return e.json(200, { ok: true });
}, $apis.requireSuperuserAuth());
'''
SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'   # sn.staff()'s app secret
def totp(step):
    h = hmac.new(base64.b32decode(SECRET), struct.pack('>Q', step), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 1000000)
# A step-up code for p: the superuser clears its last used step first (each code works once, #388), as admintest does
def fresh(p):
    req('PATCH', '/api/collections/staff/records/' + p['id'], {'totp_last': 0}, sn.SU)
    return totp(int(time.time() // 30))
def act(p, action, body=None):
    b = dict(body or {}); b['code'] = fresh(AD)
    return req('POST', '/api/admin/staff/' + p['id'] + '/' + action, b, AD['tok'])[0]
ADD, ROLE, REM, LOCK = 'A staff account was added', 'A staff role was changed', 'A staff account was removed', 'A staff account was locked'
WARN, BUDGET, FB, REP = 'staff password', 'close to its daily email limit', 'New feedback arrived', 'A picture was reported'
SUPPORT = 'support@dungeontracker.com'
def sink():
    try: return open(sn.SINK, encoding='utf8', errors='replace').read()
    except FileNotFoundError: return ''

try:
    ok, err = sn.start(MAIL_DAY='10'); check('its own server starts (port %d, MAIL_DAY=10)' % sn.PORT, ok, err)
    sn.login()
    AD, BO, MO = sn.staff('Ad', 'admin'), sn.staff('Bo', 'admin'), sn.staff('Mo', 'moderator')
    PM, DM, RM, LO = sn.staff('Pm', 'moderator'), sn.staff('Dm', 'admin'), sn.staff('Rm', 'moderator'), sn.staff('Lo', 'admin')

    # ── Staff changes through the real routes ──
    NEW = 'snmnew-%s@example.test' % R
    s = req('POST', '/api/admin/staff', {'email': NEW, 'name': 'New' + R, 'role': 'moderator', 'code': fresh(AD)}, AD['tok'])[0]
    check('set-up: an admin adds a moderator', s == 200)
    sn.FLUSH()
    check('staff-add mails the other admins, the admin who did it (D2 b) and the new account',
          all(sn.wait(p, ADD) == 1 for p in (BO['email'], AD['email'], NEW)), [sn.subj(p, ADD) for p in (BO['email'], AD['email'], NEW)])
    got = [act(PM, 'role', {'role': 'admin'}), act(DM, 'role', {'role': 'moderator'}), act(RM, 'remove')]
    check('set-up: a promotion, a demotion and a removal', got == [200] * 3, got)
    sn.FLUSH()
    for name, p, subject in (('promotion', PM, ROLE), ('demotion', DM, ROLE), ('removal', RM, REM)):
        check('a %s mails every admin and the account it was about' % name,
              sn.wait(p['email'], subject) == 1 and sn.wait(BO['email'], subject, 2 if subject == ROLE else 1) >= 1 and sn.wait(AD['email'], subject) >= 1,
              [sn.subj(x['email'], subject) for x in (p, BO, AD)])
    check('…both role changes reach the other admin, and a moderator hears of none of it',
          sn.subj(BO['email'], ROLE) == 2 and sn.subj(MO['email'], ADD) + sn.subj(MO['email'], ROLE) + sn.subj(MO['email'], REM) == 0)
    # promoted and then demoted again within 10 minutes: both changes mail the account (security review nit, #160)
    got = act(PM, 'role', {'role': 'moderator'})
    sn.FLUSH()
    check('a promotion undone within 10 minutes mails the account a second time', got == 200 and sn.wait(PM['email'], ROLE, 2) == 2,
          [got, sn.subj(PM['email'], ROLE)])
    bad = '000000' if totp(int(time.time() // 30)) != '000000' else '111111'
    got = [req('POST', '/api/admin/staff', {'email': 'snmx-%s@example.test' % R, 'role': 'moderator', 'code': bad}, LO['tok'])[0] for _ in range(11)]
    check('set-up: 10 wrong step-up codes, then the 11th is refused (locked)', got[:10] == [400] * 10 and got[10] == 429, got)
    sn.FLUSH()
    check('the lockout mails every admin and the locked account',
          all(sn.wait(p['email'], LOCK) == 1 for p in (AD, BO, LO)), [sn.subj(p['email'], LOCK) for p in (AD, BO, LO)])

    # ── The first wrong sign-in code ──
    def wrong():
        t = req('POST', '/api/admin/login', {'email': MO['email'], 'password': 'Staff-Pass-1234'})[1]
        return req('POST', '/api/admin/login/verify', {'ticket': t.get('ticket'), 'method': 'app', 'code': bad})[0]
    w = wrong(); sn.FLUSH()
    check('the first wrong sign-in code mails the account itself', w == 400 and sn.wait(MO['email'], WARN) == 1, sn.subj(MO['email'], WARN))
    wrong(); wrong()
    check('…once an hour (two more wrong codes, then a flush: still one)', sn.settle(MO) and sn.subj(MO['email'], WARN) == 1, sn.subj(MO['email'], WARN))
    check('…and no one else gets it', sn.subj(AD['email'], WARN) == 0 and sn.subj(BO['email'], WARN) == 0)

    # ── Feedback and reports ──
    req('POST', '/api/admin/notify', {'ev': {'feedback-new': 'now'}}, MO['tok'])
    tp, ip = _http.user('snmplayer' + R)
    uname = req('GET', '/api/collections/users/records/' + ip, tok=sn.SU)[1].get('username') or 'snmplayer' + R
    sup0 = len(sn.mails(SUPPORT))
    s1 = req('POST', '/api/collections/feedback/records', {'kind': 'idea', 'text': 'Move test idea', 'author': ip}, tp)[0]
    s2 = req('POST', '/api/collections/feedback/records', {'kind': 'report', 'text': 'Move test report', 'page': 'report:nothing-' + R, 'author': ip}, tp)[0]
    check('set-up: a player sends a feedback note and a picture report', s1 == 200 and s2 == 200, [s1, s2])
    check('the support mailbox still gets both mails', sn.wait(SUPPORT, '', sup0 + 2) == sup0 + 2, len(sn.mails(SUPPORT)) - sup0)
    sn.FLUSH()
    check('a moderator set to "feedback-new: now" gets one mail', sn.wait(MO['email'], FB) == 1 and sn.settle(MO) and sn.subj(MO['email'], FB) == 1, sn.subj(MO['email'], FB))
    fb = [m['html'] for m in sn.mails(MO['email']) if FB in m['subject']]
    check('…which never names the player (no username, email or note text)',
          fb and not any(x in fb[0] for x in (uname, 'snmplayer' + R, 'Move test idea')), fb[:1])
    check('…and staff with the defaults get no feedback or report mail', sn.subj(AD['email'], FB) + sn.subj(AD['email'], REP) + sn.subj(MO['email'], REP) == 0)

    # ── The mail budget alert ──
    n0 = len(sink().split('=== TO '))   # the sink is shared: only what comes after this counts below
    P1, P2 = ('snmp%d-%s@example.test' % (i, R) for i in (1, 2))
    for a in (P1, P2): req('POST', '/api/collections/users/records', {'email': a, 'password': 'Passw0rd-snm', 'passwordConfirm': 'Passw0rd-snm', 'verified': True}, sn.SU)
    got = [req('POST', '/api/collections/users/request-otp', {'email': a})[0] for a in (P1,) * 4 + (P2,) * 4]
    check('set-up: 8 sign-in codes go out (80 % of MAIL_DAY)', got == [200] * 8 and sn.wait(P2, 'is your Dungeon Tracker code', 4) == 4, got)
    sn.FLUSH()
    check('the budget alert reaches every admin', sn.wait(AD['email'], BUDGET) == 1 and sn.wait(BO['email'], BUDGET) == 1)
    parts = sink().split('=== TO ')
    last_code = max(i for i, x in enumerate(parts) if x.startswith(P2) and 'is your Dungeon Tracker code' in x)
    first_alert = min([i for i, x in enumerate(parts) if i >= n0 and BUDGET in x] or [-1])
    check('…after the code mail that reached 80 % (the code request never waits on it)', last_code < first_alert, [last_code, first_alert])
    req('POST', '/api/test/budget-alert', {}, sn.SU); req('POST', '/api/test/budget-alert', {}, sn.SU)
    # past 80 % of the code mails a test mail waits for the summary, so a floor mail to a marker address settles the
    # queue instead (as in staffnotifybudgettest): once it is in, everything queued before it is sent
    MARK = 'snmmark-%s@example.test' % R
    mark = lambda: (sn.EV('wrong-code', {'target': MARK}), sn.FLUSH(), sn.wait(MARK, WARN) == 1)[2]
    check('…once in 24 hours (asked twice more: still one), and not to a moderator',
          mark() and sn.subj(AD['email'], BUDGET) == 1 and sn.subj(BO['email'], BUDGET) == 1 and sn.subj(MO['email'], BUDGET) == 0, [sn.subj(x['email'], BUDGET) for x in (AD, BO, MO)])
finally:
    sn.stop()
sys.exit(0 if all_ok() else 1)
