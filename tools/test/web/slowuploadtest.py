# Big uploads on a slow phone line arrive whole (#311, review 20 Nov 2026). A board map, an enemy picture, an NPC's
# picture (#693) and an art library candidate are each a ~10 MB file sent at 3 Mbit/s (a weak phone line: about 27 s each). Before the fix they
# went through the JS gate, which gives a body 15 s (server/js_gate.go jsReadBy), and their own routes gave it 20 s,
# so each one failed with a 400 part way through. Now the gate lets them past and the routes give a 10 MB file 45 s
# (server/board_maps.go bigReadBy).
# The file is a real JPEG made bigger with comment blocks (the decoder skips them), so the decode itself stays cheap.
# Sent straight to PocketBase: Caddy's own upload timeouts on the live server are AppInfra's (handoff #317).
# Run: python3 tools/test/web/slowuploadtest.py [server URL] (default http://127.0.0.1:8090), or via bash tools/verify.sh
# slowuploadtest. Needs the test superuser from tools/devserver.sh and Pillow. Takes about 90 s. Prints PASS/FAIL per
# check, exits 1 if any failed. Also two feedback screenshots at 8 MB together (#396).
import io, json, os, socket, sys, time, urllib.error, urllib.parse, urllib.request, uuid
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, check, all_ok, _su   # the shared test helpers (#534)
U = urllib.parse.urlsplit(B)
RATE = 3_000_000 // 8   # bytes a second: 3 Mbit/s
def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, e.read()[:300]
SU = _su()
R = uuid.uuid4().hex[:6]   # fresh accounts on every run
def user(n):
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)
    return req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]['token']
def staff(n):
    s, st = req('POST', '/api/collections/staff/records', {'email': n + '@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
        'role': 'admin', 'name': n, 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
    return st['id'], req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']

# A 1600 × 1200 photo-like JPEG, padded with comment blocks (each at most 64 KB) to just under 10 MB.
im = Image.frombytes('RGB', (1600, 1200), os.urandom(1600 * 1200 * 3)); b = io.BytesIO(); im.save(b, 'JPEG', quality=90); jpg = b.getvalue()
pad, block = b'', b'\xff\xfe' + (65535).to_bytes(2, 'big') + b'x' * 65533
while len(jpg) + len(pad) + len(block) < 10 * 1024 * 1024 - 200 * 1024: pad += block
BIG = jpg[:2] + pad + jpg[2:]
MB = len(BIG) / 1024 / 1024

# Sends one multipart upload over a raw socket at RATE; returns (status, answer, seconds).
# files: (form name, bytes) pairs; data alone is one "file".
def slow_post(path, tok, fields, data, files=None):
    k = uuid.uuid4().hex
    body = b''.join(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, n, v)).encode() for n, v in fields.items())
    for part, d in (files or [('file', data)]):
        body += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="big.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % (k, part)).encode() + d + b'\r\n'
    body += ('--%s--\r\n' % k).encode()
    head = ('POST %s HTTP/1.1\r\nHost: %s\r\nAuthorization: %s\r\nContent-Type: multipart/form-data; boundary=%s\r\nContent-Length: %d\r\nConnection: close\r\n\r\n'
            % (path, U.netloc, tok, k, len(body))).encode()
    c = socket.create_connection((U.hostname, U.port or 80)); c.settimeout(90)
    t = time.time(); c.sendall(head)
    try:
        for i in range(0, len(body), 16384):
            c.sendall(body[i:i + 16384])
            time.sleep(max(0, t + (i + 16384) / RATE - time.time()))
    except OSError as e:
        return 0, 'cut off while sending after %.0f s: %s' % (time.time() - t, e), time.time() - t
    resp = b''
    while True:
        try: chunk = c.recv(65536)
        except OSError: break
        if not chunk: break
        resp += chunk
    c.close()
    took = time.time() - t
    status = int(resp.split(b' ', 2)[1]) if resp.startswith(b'HTTP/') else 0
    return status, resp.split(b'\r\n\r\n', 1)[-1][:300], took

# the earlier tests on a shared server use the per-address rate limits: saving them unchanged resets the counters
req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=SU)[1]['rateLimits']}, SU)
td = user('slowup' + R)
s, m = req('POST', '/api/tables', {'name': 'Slow upload test', 'dm': True}, td); T = m['table']['id']
s, _ = req('POST', '/api/foes/types', {'put': [{'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}]}, td)
NPCR = req('POST', '/api/npcs', {'name': 'Slow upload NPC'}, td)[1].get('npc') or {}   # an NPC's picture (#693), sent with the updated it read
NPC = NPCR.get('id', 'none') + '?updated=' + urllib.parse.quote(NPCR.get('updated', ''))
sid, ta = staff('slowupart' + R)
sp, pack = req('POST', '/api/admin/art/packs', {'name': 'Slow upload ' + R, 'slug': 'slowup' + R}, ta)   # its own pack: arttest counts the base pack's
pack = (pack.get('item') or pack) if isinstance(pack, dict) else {}
check('(set-up: a table, an enemy type and an art pack)', T and s == 200 and pack.get('id'), (s, sp, pack))

for name, path, fields in [('a board map', '/api/board/map/' + T, {}), ('an enemy picture', '/api/foe-pic/gob1', {}),
                           ('an NPC picture', '/api/board/map/npcpic/' + NPC, {}),
                           ('an art candidate', '/api/admin/art/candidate', {'pack': pack.get('id', ''), 'monster': 'goblin'})]:
    tok = ta if 'art' in path else td
    s, d, took = slow_post(path, tok, fields, BIG)
    check('%s of %.1f MB at 3 Mbit/s arrives whole and is saved (%d after %.0f s; the old limits cut it at 15 s)' % (name, MB, s, took), s == 200 and took > 20, d)

# Feedback screenshots (#396): two of ~3.9 MB (8 MB together is the most) take ~21 s at 3 Mbit/s. The route used to
# give them 20 s (server/feedback_shots.go) and answered 400; now it has two minutes, like Caddy.
SHOT = jpg[:2] + block * max(0, (int(3.9 * 1024 * 1024) - len(jpg)) // len(block)) + jpg[2:]
s, d, took = slow_post('/api/feedback/shots', td, {'kind': 'bug', 'text': 'Slow upload test ' + R, 'page': '/'}, None, [('shot', SHOT), ('shot', SHOT)])
check('two feedback screenshots of %.1f MB together at 3 Mbit/s arrive and are saved (%d after %.0f s; the old limit cut them at 20 s)' % (2 * len(SHOT) / 1024 / 1024, s, took),
      s == 200 and took > 20, d)
for f in req('GET', '/api/collections/feedback/records?perPage=10&filter=' + urllib.parse.quote("text~'Slow upload test %s'" % R), tok=SU)[1].get('items', []):
    req('DELETE', '/api/collections/feedback/records/' + f['id'], tok=SU)

req('POST', '/api/tables/delete', {'table': T}, td)
# leave nothing behind on a shared server: the pack (and its picture), the staff account and the player (with their enemy type)
for v in req('GET', '/api/collections/art_variants/records?perPage=50&filter=' + urllib.parse.quote("pack='%s'" % pack.get('id', '')), tok=SU)[1].get('items', []):
    req('DELETE', '/api/collections/art_variants/records/' + v['id'], tok=SU)
req('DELETE', '/api/collections/art_packs/records/' + pack.get('id', 'x'), tok=SU)
req('DELETE', '/api/collections/staff/records/' + sid, tok=SU)
me = req('GET', '/api/collections/users/records?filter=' + urllib.parse.quote("email='slowup%s@example.test'" % R), tok=SU)[1].get('items', [])
for u in me: req('DELETE', '/api/collections/users/records/' + u['id'], tok=SU)
sys.exit(0 if all_ok() else 1)
