# Server test of Public sheets without sign-in (#548, Menno 1 Dec 2026; migration 1765100000_public_without_signin.js,
# server/public_read.go, server/record_hooks.go, web/robots.txt). Pins:
#   • signed out: a Public sheet opens by its link (and only by its link: no list without ?h=&d=), its tracker by ?c=;
#     the answer carries no owner or campaign id
#   • signed out: a Private and a Campaign only (party) sheet answer 404, so does their tracker
#   • nobody but the owner reads a Public sheet's notes through Public (signed out or a signed-in stranger); its party
#     still does
#   • nobody but the owner writes: a signed-in stranger can't change the sheet or its tracker, a signed-out visitor
#     can't either
#   • a sheet link sends X-Robots-Tag noindex and the noindex meta; robots.txt disallows sheet links and no file the
#     site serves (dist/web)
#   • a Public sheet its owner hides (#806 slice 3) answers 404 by its link, and its preview no longer names it
# The 429 for many signed-out reads is in limits.py (it needs the limits on). No D&D Beyond fetch from a signed-out
# sheet: e2e-publicsheet.js watches the browser. Accounts made by the test superuser (REVIEW.md R11).
# Run against a fresh local server: python3 tools/test/web/publicsharetest.py [server URL], or bash tools/verify.sh publicsharetest
import json, os, re, sys, uuid, urllib.error, urllib.parse, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:5]
q = urllib.parse.quote
DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'dist', 'web')

def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: s, b, hd = f.status, f.read(), f.headers
    except urllib.error.HTTPError as e: s, b, hd = e.code, e.read(), e.headers
    try: return s, json.loads(b or b'null'), hd
    except ValueError: return s, b.decode('utf8', 'replace'), hd
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = 'ps' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, _su())
    s, d, _ = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + json.dumps(got, default=str)[:300]))
IN_C, IN_C2, NO_CAMP = 900000001, 900000002, 900000003   # saved D&D Beyond answers: the first two share one campaign

def char(who, ddb, vis, verified=False):   # a character with its tracker and an own-scope note
    tok, uid = who
    s, c, _ = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': uid, 'data': {'id': ddb}, 'visibility': vis}, tok)
    assert s == 200, c
    s, c, _ = req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': verified}, _su())
    s, p, _ = req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 9}}, tok)
    s, n, _ = req('POST', '/api/collections/notes/records', {'character': c['id'], 'author': uid, 'scope': 'own', 'text': 'secret plan'}, tok)
    return c, p['id'], n['id']
def opens(tok, c):   # what the sheet page asks: the sheet by its link (list with h and d), then its tracker by ?c=
    s, l, _ = req('GET', '/api/collections/characters/records?h=%s&d=%d&filter=%s' % (q(c['handle']), c['ddb_id'], q("handle='%s' && ddb_id=%d" % (c['handle'], c['ddb_id']))), tok=tok)
    sheet = s == 200 and len(l.get('items', [])) == 1
    s, l, _ = req('GET', '/api/collections/play/records?c=%s&filter=%s' % (c['id'], q("character='%s'" % c['id'])), tok=tok)
    return {'sheet': sheet, 'tracker': s == 200 and len(l.get('items', [])) == 1}

owner, mate, stranger = user('own'), user('mate'), user('str')
U, UP, UN = char(owner, IN_C, 'public', True)     # Public, verified in campaign C
P, PP, _ = char(owner, NO_CAMP, 'private')        # Private
C, CP, _ = char(owner, IN_C2, 'party', True)      # Campaign only, verified in C
char(mate, IN_C, 'private', True)                 # mate: a verified character in C (the party)

# ── Reading signed out ─────────────────────────────────────────────────────────────────────────────────
r = opens('', U); check('signed out: a Public sheet opens by its link, with its tracker', r == {'sheet': True, 'tracker': True}, r)
s, x, _ = req('GET', '/api/collections/characters/records/' + U['id'])
check('…by its id too, without the owner\'s account id or the campaign id', s == 200 and 'owner' not in x and 'campaign' not in x and x.get('handle'), {k: x.get(k) for k in ('owner', 'campaign', 'handle')} if isinstance(x, dict) else x)
s, l, _ = req('GET', '/api/collections/characters/records?filter=' + q('visibility="public"'))
check('…but Public sheets can\'t be listed without their link', s == 200 and l.get('items') == [], l)
s, l, _ = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % U['id']))
check('…nor their trackers without ?c=', s == 200 and l.get('items') == [], l)
for name, c, pid in (('Private', P, PP), ('Campaign only', C, CP)):
    s1 = req('GET', '/api/collections/characters/records/' + c['id'])[0]; s2 = req('GET', '/api/collections/play/records/' + pid)[0]
    check('signed out: a %s sheet and its tracker answer 404' % name, s1 == 404 and s2 == 404 and opens('', c) == {'sheet': False, 'tracker': False}, [s1, s2])
s, x, _ = req('GET', '/api/collections/characters/records/' + U['id'], tok=stranger[0])
check('signed in, a stranger still sees the owner field as before', s == 200 and 'owner' in x, x if s != 200 else None)

# ── Notes stay hidden ────────────────────────────────────────────────────────────────────────────────────
s0 = req('GET', '/api/collections/notes/records/' + UN)[0]
s1 = req('GET', '/api/collections/notes/records/' + UN, tok=stranger[0])[0]
s, l, _ = req('GET', '/api/collections/notes/records?c=%s&filter=%s' % (U['id'], q("character='%s'" % U['id'])), tok=stranger[0])
check('a Public sheet\'s notes: not signed out, not for a signed-in stranger (view or list)', s0 == 404 and s1 == 404 and s == 200 and l.get('items') == [], [s0, s1, l])
check('…the owner still reads them', req('GET', '/api/collections/notes/records/' + UN, tok=owner[0])[0] == 200)
check('…and so does a verified player in its campaign', req('GET', '/api/collections/notes/records/' + UN, tok=mate[0])[0] == 200)

# ── Only the owner writes ───────────────────────────────────────────────────────────────────────────────
for who, tok in (('a signed-in stranger', stranger[0]), ('a signed-out visitor', '')):
    a = req('PATCH', '/api/collections/characters/records/' + U['id'], {'visibility': 'private'}, tok)[0]
    b = req('PATCH', '/api/collections/play/records/' + UP, {'state': {'hp': 1}}, tok)[0]
    c = req('POST', '/api/collections/play/records', {'character': U['id'], 'state': {'hp': 1}}, tok)[0]
    d = req('POST', '/api/collections/notes/records', {'character': U['id'], 'author': stranger[1], 'scope': 'own', 'text': 'x'}, tok)[0]
    e = req('DELETE', '/api/collections/play/records/' + UP, tok=tok)[0]
    check('%s can\'t change a Public sheet, its tracker or its notes' % who, all(x >= 400 for x in (a, b, c, d, e)), [a, b, c, d, e])
s, x, _ = req('GET', '/api/collections/play/records/' + UP, tok=owner[0])
check('…the tracker is as the owner left it', s == 200 and x['state'].get('hp') == 9, x)
s, x, _ = req('PATCH', '/api/collections/play/records/' + UP, {'state': {'hp': 7}}, owner[0])
check('…and the owner still plays it', s == 200 and x['state'].get('hp') == 7, x)

# ── Crawlers ─────────────────────────────────────────────────────────────────────────────────────────────
s, page, hd = req('GET', '/%s/%d' % (U['handle'], U['ddb_id']))
check('a sheet link sends X-Robots-Tag noindex, nofollow and the noindex meta', s == 200 and 'noindex' in (hd.get('X-Robots-Tag') or '') and 'nofollow' in (hd.get('X-Robots-Tag') or '') and '<meta name="robots" content="noindex">' in page, [s, hd.get('X-Robots-Tag')])
s, home, hd = req('GET', '/help')
check('…other pages don\'t get the header', s == 200 and not hd.get('X-Robots-Tag'), hd.get('X-Robots-Tag'))
s, robots, _ = req('GET', '/robots.txt')
# Google's matching: the longest matching rule wins, Allow on a tie; * is anything, $ the end
rules = [(m.group(1).lower(), m.group(2).strip()) for m in re.finditer(r'^(Allow|Disallow):\s*(\S*)', robots, re.M)]
def allowed(path):
    best = ('allow', -1)
    for kind, pat in rules:
        if pat and re.match(re.escape(pat).replace(r'\*', '.*').replace(r'\$', '$'), path):
            if len(pat) > best[1] or (len(pat) == best[1] and kind == 'allow'): best = (kind, len(pat))
    return best[0] == 'allow'
check('robots.txt disallows sheet links (/<username>/<id>)', not allowed('/%s/%d' % (U['handle'], U['ddb_id'])) and not allowed('/ab_c/900000001'))
served = ['/' + os.path.relpath(os.path.join(d, f), DIST).replace(os.sep, '/') for d, _, fs in os.walk(DIST) for f in fs]
blocked = [p for p in served if not allowed(p)]
check('…and no file the site serves (%d in dist/web)' % len(served), served and not blocked, blocked[:10])
check('…nor the public pages', all(allowed(p) for p in ('/', '/help', '/legal', '/map', '/try')))
# ── Hidden (#806 slice 3): a Public sheet its owner hides leaves its Public link at once ──────────────────────────
s0, page0, _ = req('GET', '/%s/%d' % (U['handle'], U['ddb_id']))
check('(set-up) the Public sheet\'s link preview names it', s0 == 200 and U['name'] and U['name'] in page0, U['name'])
check('(set-up) the owner hides it', req('PATCH', '/api/collections/characters/records/' + U['id'], {'visibility': 'hidden'}, owner[0])[0] == 200)
s1 = req('GET', '/api/collections/characters/records/' + U['id'])[0]; s2 = req('GET', '/api/collections/play/records/' + UP)[0]
check('signed out: the Hidden sheet and its tracker answer 404, by id and by its link', s1 == 404 and s2 == 404 and opens('', U) == {'sheet': False, 'tracker': False}, [s1, s2, opens('', U)])
check('…for a signed-in stranger too', req('GET', '/api/collections/characters/records/' + U['id'], tok=stranger[0])[0] == 404 and opens(stranger[0], U) == {'sheet': False, 'tracker': False})
s, page, _ = req('GET', '/%s/%d' % (U['handle'], U['ddb_id']))
check('…and its link preview no longer names it', U['name'] not in page)
print('publicsharetest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
