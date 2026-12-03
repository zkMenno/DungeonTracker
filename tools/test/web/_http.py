# Shared helpers for the Python server tests (tools/test/web/*test.py; #531, Ponytail audit batch 2). 77 tests each
# carried their own copy of req(), _su(), user() and check(), in 34 slightly different versions; this is the one copy.
# A test does: sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, req, _su, user, check, all_ok
# and ends with sys.exit(0 if all_ok() else 1). The server is the test's first argument (B), as before.
# A test that starts its own server sets _http.B to it after the import.
# Not a test itself: map.json "notTests", with its own rule (a change here runs the server tests).
import io, json, sys, urllib.error, urllib.request, uuid

B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'

def req(method, path, body=None, tok=None, raw=None, ctype=None, xff=None, headers=None, timeout=60, hdrs=False):
    """One request: (status, answer), or (status, answer, headers) with hdrs=True. HTTP errors are returned, not raised.
    body is sent as JSON, raw as bytes (ctype names their type, e.g. a multipart boundary from form()); xff sets
    X-Forwarded-For (a test's own address for the per-address limits); headers adds any others. The answer is parsed
    JSON, or the raw bytes when it isn't JSON. A server that cuts the request off (a too-big body) or doesn't answer
    within timeout seconds gives status 0 and 'cut off': a hung test server costs 60 s, not the run's 30 minutes."""
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {'content-type': ctype or 'application/json', **({'Authorization': tok} if tok else {}),
         **({'X-Forwarded-For': xff} if xff else {}), **(headers or {})}
    r = urllib.request.Request(B + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as f: s, b, hd = f.status, f.read(), f.headers
    except urllib.error.HTTPError as e: s, b, hd = e.code, e.read(), e.headers
    except (urllib.error.URLError, ConnectionError, TimeoutError): return (0, 'cut off', {}) if hdrs else (0, 'cut off')
    try: d = json.loads(b or b'null')
    except ValueError: d = b
    return (s, d, hd) if hdrs else (s, d)

def _su(_c={}):
    """The test superuser's token (made by tools/devserver.sh), fetched once."""
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']

def user(n):
    """A player n@example.test made by the test superuser, never by sign-up (REVIEW.md R11): (token, id)."""
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n}); return d['token'], d['record']['id']

_failed = []
def check(name, cond, got=None):
    """Prints PASS or FAIL for one check (with what came back when it fails) and remembers a failure."""
    if not cond: _failed.append(name)
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + json.dumps(got, default=str)[:300]))
def all_ok(): return not _failed

def form(fields, files):
    """A multipart body: (bytes, its content type) for req(raw=…, ctype=…). files: (field name, bytes, type) each."""
    k = uuid.uuid4().hex; out = b''
    for f, v in fields.items(): out += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, f, v)).encode()
    for i, (name, data, t) in enumerate(files):
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="a%d"\r\nContent-Type: %s\r\n\r\n' % (k, name, i, t)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k

def jpeg(w, h):
    """A plain w × h JPEG (needs Pillow, which tools/verify.sh installs)."""
    from PIL import Image
    b = io.BytesIO(); Image.new('RGB', (w, h), (120, 140, 90)).save(b, 'JPEG', quality=60); return b.getvalue()

def upmap(table, tok, data, xff=None):
    """Uploads data as the table's board map (POST /api/board/map/<table>)."""
    k = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + data + ('\r\n--%s--\r\n' % k).encode()
    return req('POST', '/api/board/map/' + table, tok=tok, raw=body, ctype='multipart/form-data; boundary=' + k, xff=xff)

def b36(n):
    """n in base 36, as the board's fog runs are written."""
    s = ''
    while True:
        n, r = divmod(n, 36); s = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + s
        if n == 0: return s

def enc(f, cw=125, ch=63):
    """A fog mask as the board stores it: run lengths in base 36 over cw × ch cells, f(cx, cy) true for a lit cell
    (default: a 2000 × 1000 map, 125 × 63 cells of 16 px)."""
    runs, on, k = [], 0, 0
    for cy in range(ch):
        for cx in range(cw):
            b = 1 if f(cx, cy) else 0
            if b == on: k += 1
            else: runs.append(k); on = b; k = 1
    runs.append(k); return '.'.join(b36(r) for r in runs)
