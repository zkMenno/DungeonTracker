# Server test: staff notification emails against the mail budgets (#160 slice S1; server/pb_hooks/notify_utils.js;
# spec claude/staff-notify-spec.md D7, Menno 17 Dec: a budget of its own, codes always win).
# Why: staff mails share Scaleway's monthly pool with the players' sign-in codes, and a feedback flood mustn't silence
# a security mail:
#   • while the code mails (mail-day) are at 80 %, a non-floor instant waits for the daily summary instead
#   • with mail-day used up, a floor (security) mail still goes
#   • the queue keeps a floor item past 500 queued events (the oldest non-floor ones go)
#   • a feedback flood stops at the floor reserve (70 % of NOTIFY_DAY), and a staff-add mail still goes after it
#   • with NOTIFY_DAY used up, a sign-in code still goes
#   • codes to new addresses have caps of their own (MAIL_NEW an hour, 60 % of MAIL_DAY a day): one alert to every admin
#     at 80 % of each (#1048), also when the count passed 80 % while the last alert was under 24 hours old
# Runs its OWN PocketBase on port 8098, three times (MAIL_DAY=10, then with NOTIFY_DAY=10, then with MAIL_NEW=5), with the test-only hook
# of staffnotifytest.py (whose helpers it imports); never at the same time as staffnotifytest. Not checked here (slice
# S2, which moves the senders onto notify()): the code that hits 80 % reaching the sink before the alert; the hourly
# cap's "N more" mail is in staffnotifytest. The URL argument is accepted and ignored.
# Run: python3 tools/test/web/staffnotifybudgettest.py, or bash tools/verify.sh staffnotifybudgettest
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import staffnotifytest as sn
from _http import req, check, all_ok
R = sn.R
# Test-only: put a value in the server's memory (counts and alert times are only there), a list of n times "ago" ms back
sn.HOOK += '''
routerAdd("POST", "/api/test/seed", (e) => {
  const b = e.requestInfo().body || {}, t = String(Date.now() - (b.ago || 0));
  $app.store().set(b.key, Array(b.n || 1).fill(t).join(",")); return e.json(200, { ok: true });
}, $apis.requireSuperuserAuth());
'''
CODE = 'is your Dungeon Tracker code'
# A verified player made by the superuser (R11), who can ask for sign-in codes
def player(n):
    addr = 'snb%s-%s@example.test' % (n, R)
    req('POST', '/api/collections/users/records', {'email': addr, 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n, 'verified': True}, sn.SU)
    return addr
def code(addr): return req('POST', '/api/collections/users/request-otp', {'email': addr})[0]
# A floor mail to a marker address, flushed: once it arrives, everything queued before it is sent (floor mails pass
# every cap but NOTIFY_DAY)
MK = [0]
def settle():
    MK[0] += 1; addr = 'snmark%d-%s@example.test' % (MK[0], R)
    sn.EV('wrong-code', {'target': addr}); sn.FLUSH()
    return sn.wait(addr, 'staff password') == 1

try:
    # ── 1. MAIL_DAY=10: the code budget ──
    ok, err = sn.start(MAIL_DAY='10'); check('its own server starts (port %d, MAIL_DAY=10)' % sn.PORT, ok, err)
    sn.login()
    AD = sn.staff('Ad', 'admin'); req('POST', '/api/admin/notify', {'ev': {'feedback-new': 'now'}}, AD['tok'])
    P1, P2 = player('p1'), player('p2')
    got = [code(P1) for _ in range(4)] + [code(P2) for _ in range(4)]
    check('8 sign-in codes go out (80 % of MAIL_DAY)', got == [200] * 8 and sn.wait(P1, CODE, 4) == 4 and sn.wait(P2, CODE, 4) == 4, got)
    req('POST', '/api/collections/feedback/records', {'kind': 'idea', 'text': 'Budget test idea'}, sn.SU)
    sn.EV('feedback-new', {})
    check('…(the queue flushes)', settle())
    FB = 'New feedback arrived'
    check('at 80 % of the code mails, a non-floor instant waits for the summary', sn.subj(AD['email'], FB) == 0)
    req('POST', '/api/crons/staff-digest', {}, sn.SU)
    check('…and the summary comes, even with it off, counting it', sn.wait(AD['email'], 'your daily summary') == 1
          and 'New feedback arrived: 1' in [m for m in sn.mails(AD['email']) if 'summary' in m['subject']][0]['html'])
    got = [code(P1), code(P2), code(P2)]
    check('the code budget runs out (2 more go, the 11th is refused)', got[:2] == [200, 200] and got[2] == 429, got)
    NEW = 'snbnew1-%s@example.test' % R
    sn.EV('staff-add', {'actor': 'Somebody', 'target': NEW})
    check('…and a staff-add mail still goes (floor), to the admin and the new account', settle() and sn.subj(AD['email'], 'A staff account was added') == 1 and sn.subj(NEW, 'A staff account was added') == 1)
    NEW2 = 'snbnew2-%s@example.test' % R
    sn.EV('staff-add', {'actor': 'Somebody', 'target': NEW2}); sn.EV('signin', {'actor': 'Somebody'}, 600)
    sn.FLUSH()
    check('a floor item queued before 600 others: kept, its mail goes', sn.wait(NEW2, 'A staff account was added') == 1)
    sn.stop()

    # ── 2. NOTIFY_DAY=10: the floor reserve ──
    ok, err = sn.start(MAIL_DAY='10', NOTIFY_DAY='10'); check('its own server again (MAIL_DAY=10, NOTIFY_DAY=10)', ok, err)
    sn.login()
    AD = sn.staff('Ad2', 'admin'); req('POST', '/api/admin/notify', {'ev': {'feedback-new': 'now'}}, AD['tok'])
    sn.EV('feedback-new', {}, 9)
    check('…(the queue flushes)', settle())
    check('a flood of 9 feedback mails stops at 7 (the last 30 % of NOTIFY_DAY kept for security mails)', sn.subj(AD['email'], FB) == 7, sn.subj(AD['email'], FB))
    NEW3 = 'snbnew3-%s@example.test' % R
    sn.EV('staff-add', {'actor': 'Somebody', 'target': NEW3}); sn.FLUSH()
    check('…and a staff-add mail still goes after it', sn.wait(AD['email'], 'A staff account was added') == 1 and sn.wait(NEW3, 'A staff account was added') == 1)
    P3 = player('p3')
    check('NOTIFY_DAY used up (10 of 10): a sign-in code still goes', code(P3) == 200 and sn.wait(P3, CODE) == 1)
    sn.stop()

    # ── 3. MAIL_NEW=5, MAIL_DAY=10: new addresses' own caps, 5 an hour and 6 a day (#1048) ──
    ok, err = sn.start(MAIL_DAY='10', MAIL_NEW='5'); check('its own server again (MAIL_DAY=10, MAIL_NEW=5)', ok, err)
    sn.login()
    AD, MO = sn.staff('Ad3', 'admin'), sn.staff('Mo3', 'moderator')
    NEWS, HOUR, DAY = 'Many new sign-ups', '4 of at most 5 sign-in codes an hour', '5 of at most 6 sign-in codes a day'
    new = lambda n: code('snbfresh%s-%s@example.test' % (n, R))
    alerts = lambda s, a=AD: sum(NEWS in m['subject'] and s in m['html'] for m in sn.mails(a['email']))
    seed = lambda key, n, ago: req('POST', '/api/test/seed', {'key': key, 'n': n, 'ago': ago}, sn.SU)
    P4 = player('p4')
    got = [code(P4) for _ in range(5)]
    check('5 codes to a verified player: no new sign-ups alert', got == [200] * 5 and settle() and alerts('') == 0, got)
    seed('mail-day', 1, 90000000)   # those five no longer count: only new addresses below
    got = [new(i) for i in range(3)]
    check('3 new addresses: no alert yet', got == [200] * 3 and settle() and alerts('') == 0, got)
    got = [new(3), new(4)]
    check("the 4th and 5th: an alert for the hour's cap (4 of 5) and one for the day's (5 of 6), both in one flush",
          got == [200, 200] and settle() and alerts(HOUR) == 1 and alerts(DAY) == 1 and alerts('') == 2, [got, alerts(''), alerts(HOUR), alerts(DAY)])
    check('…naming no address', not any('snbfresh' in m['html'] for m in sn.mails(AD['email'])))
    check('…and none to a moderator', alerts('', MO) == 0)
    check('the 6th in the hour is refused, and no second alert', new(5) == 429 and settle() and alerts('') == 2, alerts(''))
    # the count is past 80 % already: only the time of the last alert decides
    def again(ago):
        seed('mail-new', 4, 60000); seed('mail-newday', 1, 60000); seed('mail-day', 1, 60000)
        seed('mail-alert-hour', 1, ago); return new('again%d' % ago)
    check('past 80 % with the last alert 23 hours old: none', again(82800000) == 200 and settle() and alerts('') == 2, alerts(''))
    check('…25 hours old: a new one, although the count never stood at exactly 80 % again', again(90000000) == 200)
    # the same alert within 10 minutes is dropped by flush: that rule's own time has to pass too
    seed('notify-fl:mail-budget::hour', 1, 700000)
    check('……which arrives', settle() and alerts('5 of at most 5 sign-in codes an hour') == 1 and alerts('') == 3, alerts(''))
    # the day's total: the same "80 % or more" rule (a verified player's code, the 9th of 10)
    P5 = player('p5'); seed('mail-day', 8, 60000); seed('mail-alert', 1, 90000000)
    check("the day's total past 80 % with an old alert: its own alert comes", code(P5) == 200 and settle()
          and sn.subj(AD['email'], 'close to its daily email limit') == 1 and alerts('') == 3, alerts(''))
    # the day's cap for new addresses still refuses
    seed('mail-new', 1, 7200000); seed('mail-newday', 6, 60000)
    check("the day's cap for new addresses still refuses the 7th", new('seven') == 429)
finally:
    sn.stop()
sys.exit(0 if all_ok() else 1)
