# Flood tests (#121, task 2): for each endpoint a script could hammer (sign-in codes, notes, rolls, monster and fight
# saves, portraits, feedback, tracker saves), send more than the cap allows, sequentially and all at once, and check
#   • the cap holds: no more get through than the number in the code (the numbers are quoted next to each check),
#   • the refusal is plain: HTTP 429 (or 503 for "the portrait line is full") with one of the site's own sentences,
#     no stack trace, no leftover {{placeholder}}.
# Each section sends from its own made-up client address (X-Forwarded-For, as Caddy sends it) and with fresh accounts,
# so one section's per-IP counts never spill into the next. Mail isn't sent locally; the per-address code cap is
# counted before sending, so it still shows.
# Run: python3 tools/test/polish/flood.py [server URL] on a server started with bash tools/devserver.sh reset fixtures
# (or via bash tools/test/polish.sh, which restarts it first). Prints PASS/FAIL per check and a table of numbers
# (--md: as Markdown); exits 1 if any check failed.
import json, sys, time, socket, threading, urllib.request, urllib.error, urllib.parse, struct, zlib, uuid
from concurrent.futures import ThreadPoolExecutor
args = [a for a in sys.argv[1:] if not a.startswith('--')]
B = args[0] if args else 'http://127.0.0.1:8090'
MD = '--md' in sys.argv
HOST = urllib.parse.urlsplit(B)
ok = True; rows = []
def check(name, cond, detail=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+str(detail)[:300]))
# One request: (status, parsed answer or text). ip: the client address the server should see.
def req(method, path, body=None, tok=None, ip=None, raw=None, ctype='application/json'):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype, **({'Authorization': tok} if tok else {}), **({'X-Forwarded-For': ip} if ip else {})}
    r = urllib.request.Request(B+path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: t = f.read(); s = f.status
    except urllib.error.HTTPError as e: t = e.read(); s = e.code
    try: return s, json.loads(t or b'null')
    except ValueError: return s, t.decode(errors='replace')
def user(n, ip):
    req('POST','/api/collections/users/records',{'email':n+'@example.test','password':'Passw0rd-'+n,'passwordConfirm':'Passw0rd-'+n}, ip=ip, tok=SU)
    s,d = req('POST','/api/collections/users/auth-with-password',{'identity':n+'@example.test','password':'Passw0rd-'+n}, ip=ip)
    return d['token'], d['record']['id']
RUN = uuid.uuid4().hex[:6]   # fresh names per run: the server keeps day counters in memory
# A refusal is "plain" when it's a short sentence of the site's own, not an error dump or a placeholder.
def plain(d):
    m = d.get('message', '') if isinstance(d, dict) else str(d)
    return bool(m) and '{{' not in m and 'Error' not in m.split(':')[0] and 'stack' not in m.lower() and 'goja' not in m.lower() and len(m) < 300, m
# Sends fn(i) for i in range(n) one after another; returns the statuses and the first refusal's answer.
def seq(fn, n):
    st, first = [], None
    for i in range(n):
        s, d = fn(i); st.append(s)
        if s in (429, 503) and first is None: first = d
    return st, first
def burst(fn, n, width=None):
    with ThreadPoolExecutor(width or n) as ex: return [s for s, _ in ex.map(fn, range(n))]
# One row of the numbers table, plus the checks: at most `cap` got through, the refusals are 429 and plain.
def report(what, cap, st, first, how, refused=429):
    passed = sum(1 for s in st if s in (200, 204)); n429 = sum(1 for s in st if s == refused)
    other = sorted({s for s in st if s not in (200, 204, refused)})
    first_no = next((i+1 for i, s in enumerate(st) if s == refused), None)
    pl, msg = plain(first) if first is not None else (n429 == 0, '')
    rows.append((what, how, cap, len(st), passed, n429, first_no or '-', ','.join(map(str, other)) or '-', msg))
    check('%s, %s: at most %s get through (%d of %d did)' % (what, how, cap, passed, len(st)), passed <= cap and n429 > 0, st)
    check('…the refusal is a plain %d with the site\'s own sentence' % refused, pl, msg)
    return passed
# The per-IP caps, read from the server's settings (they change with migrations; the per-account ones live in hooks
# and are quoted where they're tested).
SU = req('POST','/api/collections/_superusers/auth-with-password',{'identity':'admin@example.test','password':'TestPass-12345'})[1]['token']
CAP = {r['label']: r['maxRequests'] for r in req('GET','/api/settings',tok=SU)[1]['rateLimits']['rules']}
IP = iter('198.51.100.%d' % i for i in range(1, 250))

# ── Sign-in codes ───────────────────────────────────────────────────────────────────────────────────────────────
# Per address: 5 code mails an hour (mail_utils.js allowMail, "address"), whatever the IP. Per IP: 150 code requests
# in 10 minutes (migration 1762800000, "*:requestOTP"). Code guesses: 30 a minute per IP ("*:authWithOTP").
addr = 'flood-%s@example.test' % RUN
req('POST','/api/collections/users/records',{'email':addr,'password':'Passw0rd-x1','passwordConfirm':'Passw0rd-x1'}, ip=next(IP), tok=SU)
st, first = seq(lambda i: req('POST','/api/collections/users/request-otp',{'email':addr}, ip=next(IP)), 8)
report('Sign-in codes for one address', 5, st, first, 'one a time, each from another address')
ip = next(IP); n = CAP['*:requestOTP']; st, first = seq(lambda i: req('POST','/api/collections/users/request-otp',{'email':'hall-%s-%d@example.test' % (RUN, i)}, ip=ip), n + 10)
report('Sign-in codes from one IP', n, st, first, 'one a time, all different addresses')
# Code guesses: each code dies after 3 wrong tries (server/pocketbase-main.go), so a guesser needs many codes; the
# per-IP "*:authWithOTP" limit (100 a minute since 1762800000) caps the guesses across them. That many codes plus 5,
# asked from other addresses, then one wrong guess at each from one address.
G = CAP['*:authWithOTP'] + 5; otps = []
for i in range(G):
    if i % 140 == 0: ipq = next(IP)
    s, d = req('POST','/api/collections/users/request-otp',{'email':'guess-%s-%d@example.test' % (RUN, i)}, ip=ipq)
    otps.append((d or {}).get('otpId', '') if isinstance(d, dict) else '')
ip = next(IP); st, first = seq(lambda i: req('POST','/api/collections/users/auth-with-otp',{'otpId':otps[i],'password':'000000'}, ip=ip), G)
check('Code guesses: every guess had a real code to aim at (%d of %d)' % (sum(1 for o in otps if o), G), all(otps))
report('Code guesses from one IP (wrong codes)', G - 5, [200 if s == 400 else s for s in st], first, 'one a time, one guess per code')
# Account code mails (password or email change): one a minute per account, answered 400 "A code is on its way"
# (account.pb.js; the first one fails locally only because no mail is sent here, and it still counts).
ip = next(IP); tok, me = user('flood-acct-'+RUN, ip)
res = [req('POST','/api/account/code',{'purpose':'password'}, tok, ip=next(IP)) for i in range(4)]
on = [d for s, d in res if s == 400 and isinstance(d, dict) and d.get('message','').startswith('A code is on its way')]
rows.append(('Account code mails (/api/account/code)', 'one a time', 1, 4, 4 - len(on), len(on), 2 if len(on) == 3 else '-', '400', on[0]['message'] if on else ''))
check('Account code mails: one a minute per account (the next 3 told "a code is on its way")', len(on) == 3, res)
check('…a plain sentence (a 400, not a 429: a design choice)', bool(on) and plain(on[0])[0], on[:1])

# ── Notes ───────────────────────────────────────────────────────────────────────────────────────────────────────
# New notes: 30 a minute and 300 a day per account (ddb.pb.js). Note saves: 120 a minute per account (_limits.pb.js).
ip = next(IP); tok, me = user('flood-notes-'+RUN, ip)
s, ch = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':me,'pack':'bare','data':{'id':900000003},'visibility':'private'}, tok, ip=ip)
note = lambda i: req('POST','/api/collections/notes/records',{'character':ch['id'],'author':me,'scope':'own','text':'flood %d' % i}, tok, ip=ip)
st, first = seq(note, 35); report('New notes, one account', 30, st, first, 'one a time')
tok2, me2 = user('flood-notes2-'+RUN, ip)
s, ch2 = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':me2,'pack':'bare','data':{'id':900000003},'visibility':'private'}, tok2, ip=ip)
first = None
def note2(i):
    return req('POST','/api/collections/notes/records',{'character':ch2['id'],'author':me2,'scope':'own','text':'burst %d' % i}, tok2, ip=ip)
res = []
with ThreadPoolExecutor(40) as ex: res = list(ex.map(note2, range(40)))
report('New notes, one account', 30, [s for s,_ in res], next((d for s,d in res if s==429), None), '40 at once')
tok3, me3 = user('flood-notes3-'+RUN, ip)
s, ch3 = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':me3,'pack':'bare','data':{'id':900000003},'visibility':'private'}, tok3, ip=ip)
s, n1 = req('POST','/api/collections/notes/records',{'character':ch3['id'],'author':me3,'scope':'own','text':'edit me'}, tok3, ip=ip)
st, first = seq(lambda i: req('PATCH','/api/collections/notes/records/'+n1['id'],{'text':'edit %d' % i}, tok3, ip=ip), 125)
report('Note saves, one account', 120, st, first, 'one a time')

# ── Tracker saves ───────────────────────────────────────────────────────────────────────────────────────────────
# 150 a minute per account (_limits.pb.js); the per-IP "play:update" allows 1,500.
ip = next(IP); tok, me = user('flood-play-'+RUN, ip)
s, ch = req('POST','/api/collections/characters/records',{'ddb_id':900000003,'owner':me,'pack':'bare','data':{'id':900000003},'visibility':'private'}, tok, ip=ip)
s, pl = req('POST','/api/collections/play/records',{'character':ch['id'],'state':{'hp':1}}, tok, ip=ip)
st, first = seq(lambda i: req('PATCH','/api/collections/play/records/'+pl['id'],{'state':{'hp':i}}, tok, ip=ip), 155)
report('Tracker saves, one account', 150, st, first, 'one a time')
# New characters: 10 in 10 minutes per account (ddb.pb.js), each a D&D Beyond read.
ip = next(IP); tok, me = user('flood-chars-'+RUN, ip)
ids = [900000001, 900000002, 900000003, 900000040]
st, first = [], None
for i in range(12):
    s, d = req('POST','/api/collections/characters/records',{'ddb_id':ids[i % 4],'owner':me,'pack':'bare','data':{'id':ids[i % 4]},'visibility':'private'}, tok, ip=ip)
    st.append(s); first = first or (d if s == 429 else None)
    if s == 200: req('DELETE','/api/collections/characters/records/'+d['id'], tok=tok, ip=ip)
report('New characters, one account', 10, st, first, 'add and remove, one a time')
m = plain(first)[1] if first else ''
check('…its sentence is about adding characters, not D&D Beyond (Job #130)', 'D&D Beyond' not in m and 'characters' in m, m)

# ── Rolls ───────────────────────────────────────────────────────────────────────────────────────────────────────
# 20 in 10 seconds and 600 an hour per account (table_utils.js allowRoll).
ip = next(IP); tok, me = user('flood-roll-'+RUN, ip)
roll = lambda i: req('POST','/api/roll',{'dice':[{'n':1,'s':20}]}, tok, ip=ip)
st, first = seq(roll, 25); report('Rolls, one account', 20, st, first, 'one a time, within 10 s')
tok, me = user('flood-roll2-'+RUN, ip)
roll2 = lambda i: req('POST','/api/roll',{'dice':[{'n':1,'s':20}]}, tok, ip=ip)
with ThreadPoolExecutor(30) as ex: res = list(ex.map(roll2, range(30)))
report('Rolls, one account', 20, [s for s,_ in res], next((d for s,d in res if s==429), None), '30 at once')

# ── Monster and fight saves (DM screen) ─────────────────────────────────────────────────────────────────────────
# 120 a minute per account across /api/foes/types and /api/foes/fight (table_utils.js allowFoes), counted before
# the size check, so refused saves count too.
ip = next(IP); tok, me = user('flood-foes-'+RUN, ip)
st, first = seq(lambda i: req('POST','/api/foes/types',{'put':[],'del':[]}, tok, ip=ip), 125)
report('Monster saves, one account', 120, st, first, 'one a time (empty saves)')
m = plain(first)[1] if first else ''
check('…its sentence is about DM-screen saves, not rolls (Job #130)', 'roll' not in m.lower() and 'DM screen' in m, m)

# ── Feedback ────────────────────────────────────────────────────────────────────────────────────────────────────
# 5 in 10 minutes per IP (migration 1761800000, "feedback:create"); signed in or not.
ip = next(IP); st, first = seq(lambda i: req('POST','/api/collections/feedback/records',{'kind':'bug','text':'flood %d' % i}, ip=ip), 8)
report('Feedback from one IP', 5, st, first, 'one a time, signed out')
ip = next(IP)
with ThreadPoolExecutor(12) as ex: res = list(ex.map(lambda i: req('POST','/api/collections/feedback/records',{'kind':'bug','text':'burst %d' % i}, ip=ip), range(12)))
report('Feedback from one IP', 5, [s for s,_ in res], next((d for s,d in res if s==429), None), '12 at once')

# ── Portraits ───────────────────────────────────────────────────────────────────────────────────────────────────
# server/portrait.go: one upload at a time per account and per address (429); 1 being worked on + 5 waiting (503
# once full); a body over 5 MB refused (413). A slow upload is held open by sending only half its body.
def png(w=64, h=64):
    raw = b''.join(b'\x00' + b''.join(bytes([(x*7) % 256, (y*5) % 256, 90]) for x in range(w)) for y in range(h))
    c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw)) + c(b'IEND', b'')
def multipart(data):
    bd = 'flood' + uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n' % bd).encode() + data + ('\r\n--%s--\r\n' % bd).encode()
    return body, 'multipart/form-data; boundary=' + bd
# Opens an upload and sends only part of its body: the server holds this account's and address's place meanwhile.
def slow_upload(tok, cid, ip, body, ctype):
    s = socket.create_connection((HOST.hostname, HOST.port or 80))
    head = 'POST /api/portrait/%s HTTP/1.1\r\nHost: %s\r\nAuthorization: %s\r\nX-Forwarded-For: %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n\r\n' % (cid, HOST.netloc, tok, ip, ctype, len(body))
    s.sendall(head.encode() + body[:len(body)//2]); return s
def owner_of_char(n, ip, ddb=900000003):
    t, u = user(n, ip)
    s, c = req('POST','/api/collections/characters/records',{'ddb_id':ddb,'owner':u,'pack':'bare','data':{'id':ddb},'visibility':'private'}, t, ip=ip)
    return t, c['id']
img = png(); body, ctype = multipart(img)
ipA = next(IP); tA, cA = owner_of_char('flood-pa-'+RUN, ipA)
s, d = req('POST','/api/portrait/'+cA, tok=tA, ip=ipA, raw=body, ctype=ctype)
check('Portraits: a normal upload works (%s)' % s, s == 200, d)
held = slow_upload(tA, cA, ipA, body, ctype); time.sleep(0.5)
s1, d1 = req('POST','/api/portrait/'+cA, tok=tA, ip=next(IP), raw=body, ctype=ctype)
ipB_tok, cB = owner_of_char('flood-pb-'+RUN, ipA)
s2, d2 = req('POST','/api/portrait/'+cB, tok=ipB_tok, ip=ipA, raw=body, ctype=ctype)
held.close(); time.sleep(0.5)
rows.append(('Portrait uploads, same account', 'while one is still arriving', 1, 1, int(s1 == 200), int(s1 == 429), 1 if s1 == 429 else '-', '-' if s1 in (200, 429) else str(s1), plain(d1)[1]))
rows.append(('Portrait uploads, same address', 'while one is still arriving', 1, 1, int(s2 == 200), int(s2 == 429), 1 if s2 == 429 else '-', '-' if s2 in (200, 429) else str(s2), plain(d2)[1]))
check('Portraits: a second upload from the same account waits its turn (429, plain): %s' % s1, s1 == 429 and plain(d1)[0], d1)
check('Portraits: a second upload from the same address waits its turn (429, plain): %s' % s2, s2 == 429 and plain(d2)[0], d2)
# The line: 7 slow senders from 7 accounts and addresses. The body is read before the working slot, so each holds
# only a place in the line: 6 places (1 + 5 waiting), the 7th and later are told "busy" (503) at once.
holders = []
for i in range(6):
    ipx = next(IP); t, c = owner_of_char('flood-line%d-%s' % (i, RUN), ipx); holders.append(slow_upload(t, c, ipx, body, ctype))
time.sleep(0.5)
ipx = next(IP); t, c = owner_of_char('flood-line9-'+RUN, ipx)
s3, d3 = req('POST','/api/portrait/'+c, tok=t, ip=ipx, raw=body, ctype=ctype)
for h in holders: h.close()
time.sleep(1)
s4, d4 = req('POST','/api/portrait/'+c, tok=t, ip=ipx, raw=body, ctype=ctype)
rows.append(('Portrait line (1 working + 5 waiting)', '6 slow senders, then one more', 6, 7, 6 if s3 == 503 else 7, 0, '-', str(s3), plain(d3)[1]))
check('Portraits: with 6 slow uploads in the line, a 7th is told "busy" (503, plain): %s' % s3, s3 == 503 and plain(d3)[0], d3)
check('Portraits: once they hang up, the line is free again: %s' % s4, s4 == 200, d4)
big, bct = multipart(b'\xff\xd8\xff' + b'\x00' * (6 << 20))
try: s5, d5 = req('POST','/api/portrait/'+c, tok=t, ip=ipx, raw=big, ctype=bct)
except Exception as e: s5, d5 = ('reset' if 'reset' in str(e).lower() or 'broken pipe' in str(e).lower() else str(e)), ''
check('Portraits: a 6 MB upload is refused (413, or cut off while sending): %s' % s5, s5 in (413, 'reset'), d5)

# ── Numbers ─────────────────────────────────────────────────────────────────────────────────────────────────────
print()
cols = ('What', 'How sent', 'Cap', 'Sent', 'Got through', 'Refused', 'First refused', 'Other answers', 'Refusal text')
if MD:
    print('| ' + ' | '.join(cols) + ' |'); print('|' + '---|' * len(cols))
    for r in rows: print('| ' + ' | '.join(str(x).replace('|', '/') for x in r) + ' |')
else:
    for r in rows: print('  '.join(str(x) for x in r))
print('ALL PASS' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
