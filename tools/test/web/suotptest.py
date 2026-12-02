# The PocketBase dashboard's sign-in code email (#412, Menno 27 Nov): the _superusers collection's OTP mail gets the
# Dungeon Tracker layout at boot (server/pb_hooks/ddb.pb.js "Email templates", mail_utils.js suOtpTemplate) instead of
# PocketBase's plain default. Checks the stored template after boot: the code placeholder, the plain subject and title,
# "staff only", the 5 minutes, the what-if-it-wasn't-you line, and the site's layout around it.
# Run: python3 tools/test/web/suotptest.py [server URL] (bash tools/verify.sh suotptest); needs the test superuser.
import json, sys, urllib.request, urllib.error
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
# One JSON request: (status, parsed answer). HTTP errors are returned, not raised.
def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or 'null')
ok = True
# Prints PASS/FAIL for one check and remembers a failure.
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + repr(got)[:300]))
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
s, col = req('GET', '/api/collections/_superusers', tok=SU)
t = (col or {}).get('otp', {}).get('emailTemplate', {})
subj, body = t.get('subject', ''), t.get('body', '')
check('the dashboard code mail: subject "{OTP} is your code for the PocketBase dashboard"', subj == '{OTP} is your code for the PocketBase dashboard', subj)
check('…its body holds the code placeholder {OTP}', '{OTP}' in body)
check('…the heading "Your PocketBase dashboard code"', 'Your PocketBase dashboard code' in body)
check('…says it is the admin back end, for staff only', 'PocketBase dashboard of Dungeon Tracker' in body and 'staff only' in body)
# (the 5 minutes are the MFA migration's 300 s; a test server leaves MFA off, so its default duration says nothing)
otp = col.get('otp') or {}
check('…the code works for 5 minutes (and where the dashboard code is on, it lasts 300 s)', '5 minutes' in body and (not otp.get('enabled') or otp.get('duration') == 300), otp.get('duration'))
check('…"Didn\'t try to sign in? Someone has your dashboard password: change it."', 'Someone has your dashboard password: change it.' in body)
check('…in the Dungeon Tracker layout (not PocketBase\'s default)', '<!doctype html>' in body and '#0C141C' in body and 'Thanks,' not in body)
check('…not the players\' sign-in mail (that one is unchanged)', req('GET', '/api/collections/users', tok=SU)[1]['otp']['emailTemplate']['subject'] == '{OTP} is your Dungeon Tracker code')
# The staging copy names its site (staging.dungeontracker.com): it has to be our own gold link, not left bare, or Gmail
# makes it a bright blue link of its own (Menno, 2 Dec). Rendered from the built mail_utils.js, as the staging server would.
import os, re, subprocess
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
st = subprocess.run(['node', '-e', 'global.$os={getenv:()=>"https://staging.dungeontracker.com"};process.stdout.write(require(process.argv[1]).suOtpTemplate(true).body)',
    os.path.join(root, 'dist', 'pb_hooks', 'mail_utils.js')], capture_output=True, text=True).stdout
bare = re.findall(r'[\w.@-]*dungeontracker\.com', re.sub(r'(src|href)="[^"]*"', '', re.sub(r'<a [^>]*>[^<]*</a>', '', st)))
check('…the staging copy\'s site address is a gold link of ours, nothing left bare for a mail app to turn blue',
    'staging.dungeontracker.com' in st and not bare and '#E2B04A">staging.dungeontracker.com</a>' in st, bare or st[:200])
sys.exit(0 if ok else 1)
