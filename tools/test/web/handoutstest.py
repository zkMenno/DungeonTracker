# Server test of handouts and the DM journal (#339, map mode gap 3; server/pb_hooks/handouts.pb.js and handouts_utils.js,
# server/board_handouts.go, server/live_pings.go, pb_migrations/1764700200_handouts_journal.js).
# Why: handouts reach every seated phone and the tablet, the DM journal must reach nobody but its DM, and both store
# data. So this pins who sees and does what:
#   • the DM shows a note, an uploaded picture or an approved art-library picture; a seated player and the table's
#     tablet read it (the records API the pages use) and fetch its picture; an outsider and the signed out get nothing
#   • nobody but the DM adds, shows again or removes one (players, outsiders, the tablet; the records API is closed)
#   • limits: 12 a table, a note's 1,000 characters, no tags, 200 MB of uploads a DM (#369); the stored size is hidden
#   • Remove: gone for everyone, its files too
#   • the DM journal: add, edit, pin, remove for the DM; a player, an outsider, the tablet and even the DM through the
#     records API get nothing, and a new DM of the table doesn't see the old DM's entries
#   • the party log: the campaign DM pins and corrects an entry (marked as the DM's), a player can't set either flag,
#     and another campaign's DM can't touch it
#   (who gets the live ping, and within 1 s: tools/test/web/e2e-handouts.js)
# Uses its own accounts (hod, hoa, hoo, hon, hoc, hox), a code table, a campaign of its own (900239901) and a pack "hotest".
# Run: python3 tools/test/web/handoutstest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh handoutstest.
import os, sys
import io, json, queue, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
from PIL import Image
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)

def req(method, path, body=None, tok=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(B + path, method=method, data=data, headers={'content-type': ctype or 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def form(fields, files):
    k = uuid.uuid4().hex; out = b''
    for f, v in fields.items(): out += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (k, f, v)).encode()
    for name, data, t in files:
        out += ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="a.bin"\r\nContent-Type: %s\r\n\r\n' % (k, name, t)).encode() + data + b'\r\n'
    return out + ('--%s--\r\n' % k).encode(), 'multipart/form-data; boundary=' + k
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + json.dumps(got, default=str)[:400]))
def jpeg(w, h, exif=False):
    im = Image.new('RGB', (w, h), (120, 80, 40)); im.paste((240, 220, 180), (w // 4, h // 4, w * 3 // 4, h * 3 // 4)); b = io.BytesIO()
    if exif:
        ex = Image.Exif(); ex[0x010f] = 'SecretCam'; ex[0x0110] = 'Model X'; im.save(b, 'JPEG', exif=ex.tobytes())
    else: im.save(b, 'JPEG')
    return b.getvalue()
def png(w, h):
    im = Image.new('RGBA', (w, h), (40, 90, 160, 0)); im.paste((200, 30, 30, 255), (w // 4, h // 4, w * 3 // 4, h * 3 // 4)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()

# A realtime client (as livepingtest.py): an SSE stream gives a clientId, a POST sets its topics.
class Client:
    def __init__(self, tok, topics):
        self.q, self.at = queue.Queue(), []; threading.Thread(target=self._read, daemon=True).start()
        name, d = self.q.get(timeout=10); self.cid = (d or {}).get('clientId')
        self.sub = req('POST', '/api/realtime', {'clientId': self.cid, 'subscriptions': topics}, tok)[0]
    def _read(self):
        try:
            with urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'X-Forwarded-For': ADDR}), timeout=60) as f:
                name = None
                for raw in f:
                    line = raw.decode().rstrip('\n')
                    if line.startswith('event:'): name = line[6:].strip()
                    elif line.startswith('data:'): self.at.append(time.time()); self.q.put((name, json.loads(line[5:] or 'null')))
        except Exception as err: self.q.put(('error', str(err)))
    def got(self, wait=1.0, n=0):   # what arrived within `wait` seconds (or once n came): [(topic, data)]; self.at: when each came
        out, end = [], time.time() + wait
        while time.time() < end and not (n and len(out) >= n):
            try: out.append(self.q.get(timeout=max(0.05, end - time.time())))
            except queue.Empty: pass
        return out

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (ta, ia), (to, io_), (tn, inn) = user('hod'), user('hoa'), user('hoo'), user('hon')
ca = mk(ta, ia, 900000002)
s, m = req('POST', '/api/tables', {'name': 'Handout test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
req('POST', '/api/tables/join', {'code': CODE, 'character': ca['id']}, ta)
s, L = req('POST', '/api/board/link', {'table': T}, td)
s, G = screen_join(req, SU, {'code': L.get('code', '')}); TB = G.get('token', '') if s == 200 else ''
check('set-up: a code table with a seated player and a board tablet', s == 200 and TB, G)

ho = lambda tok, op, **kw: req('POST', '/api/board/handout', dict({'table': T, 'op': op}, **kw), tok)
lst = lambda tok, t=T: req('GET', '/api/collections/board_handouts/records?perPage=50&sort=-shown&filter=' + urllib.parse.quote("table='%s'" % t), tok=tok)
items = lambda tok: (lst(tok)[1] or {}).get('items', []) if lst(tok)[0] == 200 else []
up = lambda tok, data, t='image/jpeg', title='A letter': req('POST', '/api/board/handout-pic/' + T, None, tok, *form({'title': title}, [('file', data, t)]))

# ── A note ─────────────────────────────────────────────────────────────────────────
s, r = ho(td, 'note', title='The innkeeper’s letter', note='Meet me at the old mill.\nCome alone.')
N1 = (r.get('item') or {}).get('id', '') if s == 200 else ''
check('the DM shows a note; it comes back with its time shown', s == 200 and N1 and r['item']['kind'] == 'note' and r['item']['shown'] > 0 and r['n'] == 1 and r['max'] == 12, r)
got = items(ta)
check('a seated player reads it, line breaks kept', [x['id'] for x in got] == [N1] and got[0]['note'] == 'Meet me at the old mill.\nCome alone.', got)
check('…and the board tablet does (the board link)', [x['id'] for x in items(TB)] == [N1], lst(TB))
check('the stored size and its DM are hidden from readers', got and 'bytes' not in got[0] and 'dm' not in got[0], got)
check('an outsider reads none', items(to) == [], lst(to))
s, r = lst(None); check('…nor the signed out', s != 200 or not r.get('items'), r)
for who, t in [('a seated player', ta), ('an outsider', to)]:
    s, r = ho(t, 'note', note='Hi'); check('%s can\'t show a handout (404)' % who, s == 404, r)
s, r = ho(TB, 'note', note='Hi'); check('…nor the tablet (403: a board link only opens the board)', s == 403, r)
s, r = ho(None, 'note', note='Hi'); check('…nor the signed out (401)', s == 401, r)
s, r = req('POST', '/api/collections/board_handouts/records', {'table': T, 'kind': 'note', 'note': 'x'}, td)
check('the records API takes no handout, not even from the DM', s in (400, 403), r)
s, r = req('PATCH', '/api/collections/board_handouts/records/' + N1, {'note': 'changed'}, td); check('…and changes none', s in (400, 403, 404), r)
s, r = req('DELETE', '/api/collections/board_handouts/records/' + N1, None, ta); check('…and removes none', s in (400, 403, 404), r)
s, r = ho(td, 'note', note='   '); check('an empty note is refused', s == 400, r)
s, r = ho(td, 'note', note='x' * 1001); check('a note over 1,000 characters is refused', s == 400, r)
s, r = ho(td, 'note', note='<img src=x onerror=alert(1)>'); check('a note with a tag is refused', s == 400, r)
s, r = ho(td, 'note', title='<b>hi</b>', note='ok'); check('…a title with one too', s == 400, r)
s, r = ho(td, 'jump'); check('an unknown op is refused', s == 400, r)

# ── Show again ────────────────────────────────────────────────────────────────────
before = items(ta)[0]['shown']
s, r = ho(td, 'show', id=N1); check('Show again moves its time on (every screen opens it again)', s == 200 and r['item']['shown'] > before and items(ta)[0]['shown'] == r['item']['shown'], r)
s, r = ho(ta, 'show', id=N1); check('a player can\'t show it again (404)', s == 404, r)
s, r = ho(td, 'show', id='nope'); check('a bad id is refused', s == 400, r)

# ── A picture ─────────────────────────────────────────────────────────────────────
s, r = up(td, jpeg(3000, 1500, exif=True)); P1 = r.get('id', '') if s == 200 else ''
check('the DM uploads a picture; it is shrunk to 2048 px', s == 200 and P1 and r['w'] == 2048 and r['h'] == 1024, r)
got = [x for x in items(ta) if x['id'] == P1]
check('a seated player reads it, newest shown first, with its title', got and got[0]['kind'] == 'image' and got[0]['title'] == 'A letter' and items(ta)[0]['id'] == P1, items(ta))
def fetch(tok, rec, f):
    s, ft = req('POST', '/api/files/token', {}, tok); k = (ft or {}).get('token', '') if s == 200 else ''
    u = B + '/api/files/board_handouts/%s/%s?token=%s' % (rec['id'], rec[f], k)
    try:
        with urllib.request.urlopen(u) as x: return x.status, x.read()
    except urllib.error.HTTPError as e: return e.code, b''
if got:
    s, b = fetch(ta, got[0], 'small'); im = Image.open(io.BytesIO(b)) if s == 200 else None
    check('…and fetches the phone copy (1024 px, a new JPEG with no camera data)', im and max(im.size) == 1024 and im.format == 'JPEG' and b'SecretCam' not in b, s)
    s, b = fetch(TB, got[0], 'file'); check('the tablet fetches the big one', s == 200 and Image.open(io.BytesIO(b)).size == (2048, 1024), s)
    s, b = fetch(to, got[0], 'small'); check('an outsider can\'t fetch it, even with a file token', s in (403, 404), s)
s, r = up(ta, jpeg(200, 200)); check('a player can\'t upload one (404)', s == 404, r)
s, r = up(TB, jpeg(200, 200)); check('…nor the tablet (403)', s == 403, r)
s, r = up(td, b'not an image at all', 'image/png'); check('a file that isn\'t a picture is refused', s == 400, r)
s, r = up(td, png(300, 200), 'image/png', title='x' * 200 + '\u0007'); P2 = r.get('id', '') if s == 200 else ''
got = [x for x in items(td) if x['id'] == P2]
check('a PNG becomes a JPEG; a long title is cut to 80 characters, a control character dropped', s == 200 and got and len(got[0]['title']) == 80 and '\u0007' not in got[0]['title'], got or r)

# ── The DM's storage quota ───────────────────────────────────────────────────────────
s, r = ho(td, 'info'); used0 = r.get('used', 0) if s == 200 else 0
check('info: the DM\'s stored uploads, of 200 MB (#369: every upload counts, 200 MB a DM)', s == 200 and used0 > 0 and r['quota'] == 200 * 1024 * 1024, r)
s, sr = req('GET', '/api/collections/board_handouts/records/' + P1, tok=SU)
check('the stored size is the two files together', s == 200 and sr.get('bytes', 0) > 0, sr)
req('PATCH', '/api/collections/board_handouts/records/' + P1, {'bytes': 200 * 1024 * 1024 - 1000}, SU)
s, r = up(td, jpeg(800, 600)); check('an upload past the DM\'s 200 MB is refused, and nothing is stored', s == 400 and 'fill your storage' in json.dumps(r) and len(items(td)) == 3, r)
s, r = ho(td, 'note', note='Notes take no storage'); N2 = (r.get('item') or {}).get('id', '') if s == 200 else ''
check('…a note still goes', s == 200 and N2, r)
# the quota is the DM's over all their tables: a second table of theirs is full too
s, m2 = req('POST', '/api/tables', {'name': 'Second table', 'dm': True}, td); T2 = m2['table']['id']
s, r = req('POST', '/api/board/handout-pic/' + T2, None, td, *form({}, [('file', jpeg(400, 300), 'image/jpeg')]))
check('…and the quota counts all the DM\'s tables', s == 400 and 'fill your storage' in json.dumps(r), r)
req('PATCH', '/api/collections/board_handouts/records/' + P1, {'bytes': sr.get('bytes', 1)}, SU)

# ── The live ping: a show, a Show again and a Remove reach the table's screens, nobody else ────────────
TOP = 'dt/handouts/' + T
cl = {k: Client(t, [TOP]) for k, t in [('dm', td), ('player', ta), ('tablet', TB), ('outsider', to)]}
check('the table\'s screens may listen on dt/handouts/<table> (204)', all(c.sub == 204 for c in cl.values()), {k: c.sub for k, c in cl.items()})
for c in cl.values(): c.got(0.3)
t0 = time.time(); s, r = ho(td, 'note', note='Live one'); NL = (r.get('item') or {}).get('id', '')
heard = {k: [x for x in c.got(3.0 if k != 'outsider' else 0.5, 0 if k == 'outsider' else 1) if x[0] == TOP] for k, c in cl.items()}
late = {k: round(cl[k].at[-1] - t0, 3) if cl[k].at else None for k in ('dm', 'player', 'tablet')}
check('a new handout pings the DM, the seated player and the tablet within 1 s; the ping carries no content',
      all(len(heard[k]) == 1 and heard[k][0][1] == {'ping': TOP} for k in ('dm', 'player', 'tablet')) and all(v is not None and v < 1 for v in late.values()), [heard, late])
check('…and never the outsider', heard['outsider'] == [], heard['outsider'])
ho(td, 'show', id=NL); heard = {k: [x for x in c.got(3.0 if k != 'outsider' else 0.5, 0 if k == 'outsider' else 1) if x[0] == TOP] for k, c in cl.items()}
check('Show again pings them again (not the outsider)', [len(heard[k]) for k in ('player', 'tablet', 'outsider')] == [1, 1, 0], heard)
ho(td, 'remove', id=NL); heard = {k: [x for x in c.got(3.0 if k != 'outsider' else 0.5, 0 if k == 'outsider' else 1) if x[0] == TOP] for k, c in cl.items()}
check('Remove pings them too', [len(heard[k]) for k in ('player', 'tablet', 'outsider')] == [1, 1, 0], heard)
jr0 = Client(ta, ['dm_journal/*']); check('nobody may listen to the journal\'s collection (403)', jr0.sub == 403, jr0.sub)

# ── Art-library handouts ─────────────────────────────────────────────────────────────
s, st = req('POST', '/api/collections/staff/records', {'email': 'hoart@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
    'role': 'admin', 'name': 'hoart', 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
TA = req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
s, p = req('POST', '/api/admin/art/packs', {'name': 'Handout test pack', 'slug': 'hotest'}, TA); PK = (p or {}).get('item', {}).get('id', '')
s, c = req('POST', '/api/admin/art/candidate', None, TA, *form({'pack': PK, 'monster': 'goblin'}, [('file', png(128, 128), 'image/png')]))
s, a = req('POST', '/api/admin/art/variant/%s/goblin/approve' % PK, {'name': (c or {}).get('name', '')}, TA)
s, r = ho(td, 'art', pack='hotest', monster='goblin'); check('a draft pack\'s picture can\'t be shown', s == 400, r)
HOT = {'pack': 'hotest', 'name': 'Handout test pack', 'monster': 'goblin'}
inlib = lambda: HOT in (req('GET', '/api/art-library', tok=td)[1] or {}).get('items', [])
check('(the library, cached since #399, lists no draft pack)', not inlib())
req('POST', '/api/admin/art/packs/' + PK, {'status': 'live'}, TA)
s, lib = req('GET', '/api/art-library', tok=td)
check('the DM lists the live library\'s approved pictures', s == 200 and {'pack': 'hotest', 'name': 'Handout test pack', 'monster': 'goblin'} in lib['items'], lib)
s, r = req('GET', '/api/art-library'); check('…signed out: 401', s == 401, r)
req('POST', '/api/admin/art/packs/' + PK, {'status': 'draft'}, TA)
check('the cached list drops a pack the moment it goes back to draft (#399)', not inlib())
req('POST', '/api/admin/art/packs/' + PK, {'status': 'live'}, TA)
check('…and lists it again once it\'s live', inlib())
s, r = ho(td, 'art', pack='hotest', monster='goblin', title='What you see'); A1 = (r.get('item') or {}).get('id', '') if s == 200 else ''
check('the DM shows an approved picture (by reference: no storage used)', s == 200 and r['item']['art'] == 'hotest/goblin' and r['used'] == used0, r)
s, r = ho(td, 'art', pack='hotest', monster='orc'); check('…a monster with no approved picture is refused', s == 400, r)
s, r = ho(td, 'art', pack='hotest', monster='../x'); check('…a bad name too', s == 400, r)
try:
    with urllib.request.urlopen(urllib.request.Request(B + '/api/art/hotest/goblin', headers={'Authorization': TB, 'X-Forwarded-For': ADDR})) as x: s = x.status
except urllib.error.HTTPError as e: s = e.code
check('the tablet fetches the art picture', s == 200, s)

# ── At most 12 a table ───────────────────────────────────────────────────────────────
n = len(items(td))
for i in range(12 - n): ho(td, 'note', note='Filler %d' % i)
check('the table now holds 12', len(items(td)) == 12, len(items(td)))
s, r = ho(td, 'note', note='One too many'); check('a 13th note is refused', s == 400 and '12' in json.dumps(r), r)
s, r = up(td, jpeg(300, 300)); check('…and a 13th picture', s == 400 and '12' in json.dumps(r), r)

# ── Remove ────────────────────────────────────────────────────────────────────────
rec = [x for x in items(td) if x['id'] == P1][0]
s, r = ho(ta, 'remove', id=P1); check('a player can\'t remove one (404)', s == 404 and P1 in [x['id'] for x in items(td)], r)
s, r = ho(td, 'remove', id=P1); check('the DM removes the picture: gone for the player and the tablet', s == 200 and P1 not in [x['id'] for x in items(ta)] and P1 not in [x['id'] for x in items(TB)], r)
s, b = fetch(td, rec, 'small'); check('…and its file is gone too', s == 404, s)
check('…and its storage is given back', ho(td, 'info')[1]['used'] < used0, ho(td, 'info')[1])
s, r = ho(td, 'remove', id=P1); check('removing it again: "isn\'t there any more"', s == 400, r)
s, r = req('POST', '/api/board/handout', {'table': T2, 'op': 'show', 'id': N1}, td); check('another table\'s handout can\'t be shown from this one', s == 400, r)

# ── The DM journal ─────────────────────────────────────────────────────────────────
jr = lambda tok, op, t=T, **kw: req('POST', '/api/journal', dict({'table': t, 'op': op}, **kw), tok)
s, r = jr(td, 'add', text='The innkeeper is the cult leader.\nDon\'t tell.'); J1 = r['items'][0]['id'] if s == 200 and r.get('items') else ''
check('the DM writes a journal entry', s == 200 and J1 and r['items'][0]['text'].endswith('Don\'t tell.'), r)
pl = Client(ta, [TOP, 'tables/' + T, 'boards/' + req('POST', '/api/board/open', {'table': T}, ta)[1]['board']['id']]); pl.got(0.3)
jr(td, 'add', text='Secret: the mill is a trap.'); heard = pl.got(1.0)
check('a journal entry sends the seated player nothing live (handouts, table or board)', pl.sub == 204 and heard == [], heard)
s, r = jr(td, 'list'); J3 = [x['id'] for x in r['items'] if x['text'].startswith('Secret')][0]; jr(td, 'remove', id=J3)
s, r = jr(td, 'add', text='Session 5: the mill.'); J2 = [x['id'] for x in r.get('items', []) if x['id'] != J1][0] if s == 200 else ''
check('…and another; the newest comes first', s == 200 and [x['id'] for x in r['items']] == [J2, J1], r)
s, r = jr(td, 'pin', id=J1, pinned=True); check('a pinned entry comes first', s == 200 and [x['id'] for x in r['items']] == [J1, J2] and r['items'][0]['pinned'], r)
s, r = jr(td, 'edit', id=J2, text='Session 5: the old mill.'); check('the DM edits one', s == 200 and [x for x in r['items'] if x['id'] == J2][0]['text'] == 'Session 5: the old mill.', r)
for who, t in [('a seated player', ta), ('an outsider', to)]:
    got = [jr(t, op, id=J1, text='x')[0] for op in ('list', 'add', 'edit', 'pin', 'remove')]
    check('%s gets 404 for every journal call' % who, got == [404] * 5, got)
s, r = jr(TB, 'list'); check('…the tablet 403', s == 403, r)
s, r = jr(None, 'list'); check('…the signed out 401', s == 401, r)
for who, t in [('the DM', td), ('a seated player', ta), ('the tablet', TB), ('an outsider', to)]:
    s, r = req('GET', '/api/collections/dm_journal/records', tok=t)
    check('the records API lists no journal entry to %s' % who, s in (403, 404) or not (r or {}).get('items'), r)
    s, r = req('GET', '/api/collections/dm_journal/records/' + J1, tok=t); check('…nor opens one', s in (403, 404), r)
s, r = jr(td, 'add', text=''); check('an empty entry is refused', s == 400, r)
s, r = jr(td, 'add', text='x' * 4001); check('an entry over 4,000 characters is refused', s == 400, r)
s, r = jr(td, 'add', text='<script>alert(1)</script>'); check('an entry with a tag is refused', s == 400, r)
s, r = jr(td, 'edit', t=T2, id=J1, text='moved'); check('an entry can\'t be edited through another table', s == 400, r)
s, r = jr(td, 'remove', id=J2); check('the DM removes one', s == 200 and [x['id'] for x in r['items']] == [J1], r)
# a new DM of the table starts with an empty journal; the old one loses theirs with the seat
req('PATCH', '/api/collections/tables/records/' + T, {'dm': inn}, SU)
s, r = jr(tn, 'list'); check('a new DM of the table doesn\'t see the old DM\'s entries', s == 200 and r['items'] == [], r)
s, r = jr(td, 'list'); check('…and the old DM can\'t read them any more (404)', s == 404, r)
req('PATCH', '/api/collections/tables/records/' + T, {'dm': idd}, SU)
s, r = jr(td, 'list'); check('…until the seat comes back', s == 200 and [x['id'] for x in r['items']] == [J1], r)

# ── The party log: the campaign DM pins and corrects ─────────────────────────────────────
(tc, ic), (tx, ix) = user('hoc'), user('hox')
cc = mk(tc, ic, 900000001); CAMP = cc.get('campaign', '')   # Corwin's invented campaign, Saltreach Crossing
req('PATCH', '/api/collections/characters/records/' + cc['id'], {'verified': True}, SU)
# its table (made when a character was verified, or made here), with hod as its DM for now (put back at the end)
s, l = req('GET', '/api/collections/tables/records?filter=' + urllib.parse.quote("kind='campaign' && campaign='%s'" % CAMP), tok=SU)
CT = l['items'][0] if s == 200 and l['items'] else req('POST', '/api/collections/tables/records', {'kind': 'campaign', 'campaign': CAMP, 'name': 'Saltreach Crossing'}, SU)[1]
OLD_DM = CT.get('dm', ''); req('PATCH', '/api/collections/tables/records/' + CT['id'], {'dm': idd}, SU)
s, XT = req('POST', '/api/collections/tables/records', {'kind': 'campaign', 'campaign': '900239902', 'name': 'Other campaign', 'dm': ix}, SU)
s, pn = req('POST', '/api/collections/notes/records', {'character': cc['id'], 'author': ic, 'scope': 'party', 'campaign': CAMP, 'text': 'We met a goblim.', 'at': 1, 'pinned': True, 'dm_edit': True}, tc)
PN = (pn or {}).get('id', '')
check('a player posts to the party log; the pin and "edited by the DM" can\'t be set by them', s == 200 and PN and pn.get('pinned') is False and pn.get('dm_edit') is False, pn)
pt = lambda tok, op, t=CT.get('id', ''), **kw: req('POST', '/api/journal/party', dict({'table': t, 'id': PN, 'op': op}, **kw), tok)
s, r = pt(td, 'pin', pinned=True); check('the campaign DM pins it', s == 200 and r['note']['pinned'] is True, r)
s, r = pt(td, 'edit', text='We met a goblin.'); check('…and corrects it, marked as edited by the DM', s == 200 and r['note']['text'] == 'We met a goblin.' and r['note']['dm_edit'] is True, r)
s, n = req('GET', '/api/collections/notes/records/' + PN, tok=tc)
check('the player reads the correction and both marks', s == 200 and n['text'] == 'We met a goblin.' and n['pinned'] and n['dm_edit'], n)
s, n = req('PATCH', '/api/collections/notes/records/' + PN, {'pinned': False, 'dm_edit': False}, tc)
check('the author can\'t unpin their entry or drop the DM\'s mark without rewriting it', s == 200 and n['pinned'] and n['dm_edit'], n)
s, n = req('PATCH', '/api/collections/notes/records/' + PN, {'text': 'We met a goblin. It ran.', 'pinned': False, 'dm_edit': True}, tc)
# #410 item 3: once the author rewrites it, the words are theirs again, so "edited by the DM" goes (the pin stays)
check('the author rewrites their entry: the pin stays, "edited by the DM" goes', s == 200 and n['pinned'] and n['dm_edit'] is False and n['text'].endswith('It ran.'), n)
s, r = pt(tx, 'pin', t=XT.get('id', ''), pinned=False); check('another campaign\'s DM can\'t touch it', s == 400 and req('GET', '/api/collections/notes/records/' + PN, tok=tc)[1]['pinned'], r)
s, r = pt(tc, 'pin', pinned=False); check('…nor a player of the campaign (404: not their table to DM)', s == 404, r)
s, r = pt(td, 'pin', t=T, pinned=False); check('…nor the DM through a code table', s == 400, r)
s, r = pt(td, 'edit', text='<img src=x>'); check('a correction with a tag is refused', s == 400, r)

req('PATCH', '/api/collections/tables/records/' + CT['id'], {'dm': OLD_DM}, SU)
req('DELETE', '/api/collections/staff/records/' + st['id'], tok=SU)   # admintest counts the staff list (as serverracetest)
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
