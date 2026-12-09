# Security headers and CSP on every page (#121, task 3). READ-ONLY: plain GETs (and one HEAD over http) against a
# real server, default staging; no sign-in, no writes, a few dozen requests in all.
# For each address it records the security headers and checks them against what the site promises (server/
# pocketbase-main.go sets them, Caddy adds HSTS): pages get the strict CSP (scripts only from the site and its stats
# host, no inline or eval, no framing, no plugins, no <base>, forms only to the site), nosniff everywhere, framing
# refused, a referrer policy, COOP, no version banner; the API answers JSON with nosniff; http goes to https.
# Run: python3 tools/test/polish/headers.py [URL] (default https://staging.dungeontracker.com) [--md]. Only when named:
# bash tools/test/polish.sh headers. Prints a table and PASS/FAIL lines; exits 1 if any check failed. Notes (NOTE
# lines) are things worth knowing that aren't failures.
import sys, urllib.request, urllib.error, http.client, urllib.parse, ssl
args = [a for a in sys.argv[1:] if not a.startswith('--')]
B = (args[0] if args else 'https://staging.dungeontracker.com').rstrip('/')
MD = '--md' in sys.argv
ok = True; notes = []
def check(name, cond, detail=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or detail is None else '  → '+str(detail)[:300]))
# GET without following redirects: (status, headers as a lower-case dict, body start). origin: an Origin header to send.
def get(path, origin=None, method='GET', base=None):
    u = urllib.parse.urlsplit(base or B)
    C = http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection
    c = C(u.hostname, u.port, timeout=30); h = {'User-Agent': 'DungeonTracker-headers-check (#121, read-only)'}
    if origin: h['Origin'] = origin
    c.request(method, path, headers=h); r = c.getresponse(); body = r.read(2048) if method == 'GET' else b''
    hd = {}
    for k, v in r.getheaders(): hd[k.lower()] = (hd[k.lower()] + ', ' + v) if k.lower() in hd else v
    c.close(); return r.status, hd, body
def csp_parts(v):
    out = {}
    for d in (v or '').split(';'):
        d = d.strip().split()
        if d: out[d[0]] = d[1:]
    return out
PAGES = ['/', '/sheet', '/dm', '/help', '/legal', '/faq', '/signed-in', '/try', '/admin', '/404', '/nope-%s' % 'x',
         '/someone/12345678']
OLD = {'/index.html': '/', '/help.html': '/help', '/dm.html?table=x': '/dm?table=x'}   # old links: 301 to the clean address
OTHER = ['/sw.js', '/sw-register.js', '/manifest.webmanifest', '/api/health', '/api/collections/characters/records', '/api/nope', '/_/']
rows = []
for p in PAGES + OTHER:
    s, h, body = get(p)
    csp = csp_parts(h.get('content-security-policy'))
    rows.append((p, s, h))
    is_page = p in PAGES and s not in (301, 302)
    if is_page:
        sc = csp.get('script-src', [])
        check('%s (%s): a CSP is sent' % (p, s), bool(csp), h.get('content-security-policy'))
        check('%s: scripts only from the site (+ its stats host), no inline, no eval' % p, "'self'" in sc and not any(x in sc for x in ("'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'data:')), sc)
        check('%s: no framing (frame-ancestors none, X-Frame-Options DENY)' % p, csp.get('frame-ancestors') == ["'none'"] and h.get('x-frame-options', '').upper() == 'DENY')
        check('%s: no plugins, no <base>, forms only to the site' % p, csp.get('object-src') == ["'none'"] and csp.get('base-uri') == ["'none'"] and csp.get('form-action') == ["'self'"])
        check('%s: a default-src fallback of the site only' % p, csp.get('default-src') == ["'self'"])
        check('%s: pages are not cached as immutable' % p, 'immutable' not in h.get('cache-control', ''))
    check('%s (%s): nosniff' % (p, s), h.get('x-content-type-options') == 'nosniff')
    if B.startswith('https'):
        hs = h.get('strict-transport-security', '')
        age = int((hs.split('max-age=')[1].split(';')[0].strip() if 'max-age=' in hs else '0') or 0)
        check('%s: HSTS for at least 6 months (%s)' % (p, age), age >= 15552000)
    check('%s: no server version banner' % p, not any(k in h for k in ('x-powered-by',)) and not any(ch.isdigit() for ch in h.get('server', '')), h.get('server'))
    if p.startswith('/api/') and s != 404 or p == '/api/nope':
        check('%s: the API answers JSON' % p, h.get('content-type', '').startswith('application/json'), h.get('content-type'))
for p, to in OLD.items():
    s, h, _ = get(p)
    check('%s answers 301 to %s (%s → %s)' % (p, to, s, h.get('location')), s == 301 and h.get('location') == to)
# The referrer and opener policies, and the permissions policy, on the front page
s, h, _ = get('/')
check('the front page sends a referrer policy that keeps paths private (strict-origin-when-cross-origin or stricter)', h.get('referrer-policy') in ('strict-origin-when-cross-origin', 'same-origin', 'no-referrer', 'strict-origin'))
check('…an opener policy (same-origin)', h.get('cross-origin-opener-policy') == 'same-origin')
check('…and a permissions policy that turns off camera, microphone and location', all(x + '=()' in h.get('permissions-policy', '') for x in ('camera', 'microphone', 'geolocation')))
# http → https
if B.startswith('https'):
    s, h, _ = get('/', method='HEAD', base=B.replace('https://', 'http://', 1))
    check('http:// is sent to https:// (%s → %s)' % (s, h.get('location')), s in (301, 302, 307, 308) and h.get('location', '').startswith('https://'))
# The PocketBase dashboard is not open to the internet
s, h, _ = get('/_/')
check('the PocketBase dashboard (/_/) is not open (%s)' % s, s in (401, 403, 404))
# Cross-site reads of the API: sign-in travels in a header, not a cookie, so a permissive CORS answer can't read
# anyone's data; noted, not failed.
s, h, _ = get('/api/health', origin='https://evil.example')
acao = h.get('access-control-allow-origin')
if acao in ('*', 'https://evil.example'): notes.append('the API allows cross-site reads (Access-Control-Allow-Origin: %s); harmless while sign-in is a header token, never a cookie' % acao)
# Things worth knowing
csp = csp_parts(get('/')[1].get('content-security-policy'))
if "'unsafe-inline'" in csp.get('style-src', []): notes.append("style-src allows 'unsafe-inline': an injected style attribute would apply (the audit's open lead on unescaped sheet text in some engine builders)")
if 'https:' in csp.get('img-src', []): notes.append('img-src allows any https: image: a picture in shared text could ping another site (text is escaped and tags refused, so only if markup ever gets through)')
xx = get('/')[1].get('x-xss-protection')
if xx and xx.strip() != '0': notes.append('X-XSS-Protection is "%s": browsers ignore it now and the advice is "0" or leave it out; harmless' % xx)
cols = ('Address', 'Status', 'CSP', 'nosniff', 'Frame', 'HSTS', 'Referrer', 'COOP', 'Cache-Control')
short = lambda h, k, n=28: (h.get(k) or '—')[:n]
if MD:
    print('| ' + ' | '.join(cols) + ' |'); print('|' + '---|' * len(cols))
for p, s, h in rows:
    r = (p, s, 'yes' if h.get('content-security-policy') else '—', short(h, 'x-content-type-options'), short(h, 'x-frame-options'),
         short(h, 'strict-transport-security'), short(h, 'referrer-policy', 32), short(h, 'cross-origin-opener-policy'), short(h, 'cache-control', 40))
    print(('| ' + ' | '.join(map(str, r)) + ' |') if MD else '  '.join(map(str, r)))
print('\nThe CSP on pages: ' + (get('/')[1].get('content-security-policy') or '—'))
for n in notes: print('NOTE ' + n)
print('ALL PASS' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
