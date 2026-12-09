# Server test of "Show the table" for an NPC (#695: server/board_handouts.go POST /api/board/handout-npc for an NPC with an
# uploaded picture, server/pb_hooks/handouts_utils.js op "npc" for the rest; the NPCs: #693, pb_migrations/1765200000_npcs.js).
# Why: the routes read the owner-only npcs collection and copy part of an NPC to everyone at the table, so this pins
# what leaves it and who may send it:
#   1 the NPC's notes hold SECRET-695; after showing it, a seated player, the spectator board, the tablet and a second
#     DM read the handout records and both files: the marker is nowhere, and every read of the npcs record or its
#     picture is 403 or 404
#   2 the copy: the uploaded picture as two JPEGs, the name as the title, the shown line as the note; an art-library NPC
#     as kind art; a role-drawing NPC as a name-and-line note; "<img src=x onerror=…>" in the line stays plain text
#   3 refused with 404: another DM's NPC, a deleted one ("That NPC isn't there"), a table not yours, the co-DM
#   4 the 13th handout gets the "12 handouts" line; a full storage the quota line
# Each check of 1 and 2 fails on a server without #695 (no route, no op). Accounts made by the test superuser
# (REVIEW.md R11). Run: python3 tools/test/web/npchandouttest.py [server URL], or bash tools/verify.sh npchandouttest.
import functools, io, json, os, random, sys, urllib.error, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import B, _su, user, check, all_ok, form   # the shared test helpers (#534)
import _http
from PIL import Image
ADDR = '10.253.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address for the per-address limits
req = functools.partial(_http.req, xff=ADDR)
SU = _su()
R = uuid.uuid4().hex[:6]
MB = 1024 * 1024
MARK = 'SECRET-695'
q = urllib.parse.quote

def pic(w, h):   # an RGBA PNG, its left half see-through
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); im.paste((200, 30, 30, 255), (w // 2, 0, w, h)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
def up(nid, tok):
    body, ct = form({}, [('file', pic(300, 200), 'image/png')])
    seen = req('GET', '/api/collections/npcs/records/' + nid, tok=SU)[1].get('updated', '')   # the updated it read (#693)
    return req('POST', '/api/board/map/npcpic/%s?updated=%s' % (nid, q(seen)), tok=tok, raw=body, ctype=ct)
def raw(path):
    try:
        with urllib.request.urlopen(urllib.request.Request(B + path, headers={'X-Forwarded-For': ADDR})) as f: return f.status, f.read()
    except urllib.error.HTTPError as e: return e.code, b''
ftok = lambda tok: (req('POST', '/api/files/token', tok=tok)[1] or {}).get('token', '')
save = lambda tok, body: req('POST', '/api/npcs', body, tok)
show_pic = lambda tok, npc, t: req('POST', '/api/board/handout-npc', {'table': t, 'npc': npc}, tok)
show = lambda tok, npc, t: req('POST', '/api/board/handout', {'table': t, 'op': 'npc', 'npc': npc}, tok)
items = lambda tok, t: req('GET', '/api/collections/board_handouts/records?perPage=50&filter=' + q("table='%s'" % t), tok=tok)

req('PATCH', '/api/settings', {'rateLimits': req('GET', '/api/settings', tok=SU)[1]['rateLimits']}, SU)   # earlier tests' counters
for c in req('GET', '/api/collections/characters/records?perPage=50&filter=' + q('ddb_id>=900000002 && ddb_id<=900000003 && verified=true'), tok=SU)[1].get('items', []):
    req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': False}, SU)

# ── Set-up: a DM's table with a seated player, a co-DM, a tablet and a spectator board; a second DM with a table ──
(td, idd), (tp, ip), (tc, ic), (t2, i2) = [user('nh' + x + R) for x in ('d', 'p', 'c', 'e')]
mkc = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
cp, cc = mkc(tp, ip, 900000002), mkc(tc, ic, 900000003)
s, m = req('POST', '/api/tables', {'name': 'NPC show test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(tp, cp), (tc, cc)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, r = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td)
s, L = req('POST', '/api/board/link', {'table': T}, td); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
s, L = req('POST', '/api/board/link', {'table': T, 'kind': 'spectator'}, td); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
T2 = req('POST', '/api/tables', {'name': 'Theirs', 'dm': True}, t2)[1]['table']['id']
# an approved picture of a live art-library pack, made by a staff admin (as handoutstest.py: candidates come only by its route)
PS = 'nh' + R
s, st = req('POST', '/api/collections/staff/records', {'email': 'nhart%s@example.test' % R, 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
    'role': 'admin', 'name': 'nhart' + R, 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
TA = req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
s, p = req('POST', '/api/admin/art/packs', {'name': 'NPC show ' + R, 'slug': PS}, TA); pk = (p or {}).get('item', {})
s, c = req('POST', '/api/admin/art/candidate', None, TA, *form({'pack': pk.get('id', ''), 'monster': 'goblin'}, [('file', pic(128, 128), 'image/png')]))
s, v = req('POST', '/api/admin/art/variant/%s/goblin/approve' % pk.get('id', ''), {'name': (c or {}).get('name', '')}, TA)
s, v = req('POST', '/api/admin/art/packs/' + pk.get('id', ''), {'status': 'live'}, TA)
npc = lambda tok, **kw: (save(tok, dict({'notes': MARK + ' knows where the map is'}, **kw))[1] or {}).get('npc', {}).get('id', 'x')
NP = npc(td, name='Mara the innkeeper', shown='A stout dwarf behind the bar'); s, r = up(NP, td)
NR = npc(td, name='Old Tom', art='tok:npcs/innkeeper', role='innkeeper', shown='Sweeps the floor')
NL = npc(td, name='Grik', art='lib:%s/goblin' % PS, shown='Grins at you')
NX = npc(td, name='Trickster', shown='<img src=x onerror=alert(1)>')
NO = npc(t2, name='Their NPC', shown='Not yours'); up(NO, t2)
NC = npc(tc, name='Co-DM NPC', shown='Mine')
check('(set-up: a table with a player, a co-DM, a tablet and a spectator; NPCs with a picture, a role, art, a tag; a live art pack)',
      T and GT and SP and s == 200 and 'x' not in (NP, NR, NL, NX, NO, NC) and s == 200, [T, bool(GT), bool(SP), s, NP, NR, NL, NX, NO, NC, v])

# ── 2 The copies ──────────────────────────────────────────────────────────────────────────────────────
s, r = show_pic(td, NP, T); HP = r.get('id', '') if s == 200 else ''
check('2 the DM shows the NPC with a picture (Go route): {id, w, h}', s == 200 and HP and r.get('w') == 300, [s, r])
check('1 …the answer holds no notes', MARK not in json.dumps(r), r)
s, r = show(td, NR, T); HR = (r.get('item') or {})
check('2 a role-drawing NPC: kind note, the name as title, the line as note', s == 200 and HR.get('kind') == 'note' and HR.get('title') == 'Old Tom' and HR.get('note') == 'Sweeps the floor', [s, r])
s, r = show(td, NL, T); HL = (r.get('item') or {})
check('2 an art-library NPC: kind art, the key without lib:, its line', s == 200 and HL.get('kind') == 'art' and HL.get('art') == PS + '/goblin' and HL.get('note') == 'Grins at you', [s, r])
s, r = show(td, NX, T); HX = (r.get('item') or {})
check('2 a line with <img src=x onerror=…> is stored as plain text (no "<")', s == 200 and HX.get('kind') == 'note' and '<' not in HX.get('note', '<') and 'onerror' in HX.get('note', ''), [s, r])
check('1 …and the JS answers hold no notes', MARK not in json.dumps([HR, HL, HX]), [HR, HL, HX])
s, r = req('GET', '/api/collections/board_handouts/records/' + HP, tok=SU)
check('2 the picture copy: kind image, title the name, note the line, two files', s == 200 and r.get('kind') == 'image' and r.get('title') == 'Mara the innkeeper'
      and r.get('note') == 'A stout dwarf behind the bar' and r.get('file') and r.get('small'), [s, r])
s, all_h = req('GET', '/api/collections/board_handouts/records?perPage=50&filter=' + q("table='%s'" % T), tok=SU)
check('1 no stored handout holds the notes (as the superuser reads them)', s == 200 and len(all_h.get('items', [])) == 4 and MARK not in json.dumps(all_h), s)

# ── 1 Who reads what ──────────────────────────────────────────────────────────────────────────────────
PICN = req('GET', '/api/collections/npcs/records/' + NP, tok=SU)[1].get('pic', 'x')
for who, tok, sees in [('a seated player', tp, True), ('the tablet', GT, True), ('the spectator board', SP, None), ('a second DM', t2, False)]:
    s, r = items(tok, T); got = r.get('items', []) if s == 200 else []
    if sees: check('1 %s reads the four handouts' % who, len(got) == 4, [s, len(got)])
    elif sees is False: check('1 %s reads none of them' % who, got == [], [s, got])
    seen = json.dumps(r)
    for h in got if got else [x for x in all_h.get('items', []) if x['id'] == HP]:
        for f in ('file', 'small'):
            if h.get(f):
                fs, b = raw('/api/files/board_handouts/%s/%s?token=%s' % (h['id'], h[f], ftok(tok)))
                seen += b.decode('latin-1')
                if sees and h['id'] == HP: check('1 %s fetches the picture copy\'s %s (a JPEG)' % (who, f), fs == 200 and b[:2] == b'\xff\xd8', fs)
    check('1 %s: the marker is nowhere in what they read' % who, MARK not in seen, who)
    s1, r1 = req('GET', '/api/collections/npcs/records/' + NP, tok=tok)
    s2, _ = raw('/api/files/npcs/%s/%s?token=%s' % (NP, PICN, ftok(tok)))
    s3, r3 = req('GET', '/api/collections/npcs/records?filter=' + q("id='%s'" % NP), tok=tok)
    check('1 %s: the npcs record 403/404, its picture 404, the list shows nothing' % who,
          s1 in (403, 404) and s2 == 404 and (s3 in (403, 404) or (s3 == 200 and r3.get('items') == [])) and MARK not in json.dumps([r1, r3]), [s1, s2, s3])

# ── 3 Refused ─────────────────────────────────────────────────────────────────────────────────────────
n0 = len(all_h.get('items', []))
for what, (tok, nid, t) in [('another DM\'s NPC', (td, NO, T)), ('a table not yours', (td, NP, T2)), ('the co-DM, the DM\'s NPC', (tc, NP, T)),
                            ('the co-DM, their own NPC', (tc, NC, T)), ('a seated player', (tp, NP, T)), ('the tablet', (GT, NP, T))]:
    s1, r1 = show_pic(tok, nid, t); s2, r2 = show(tok, nid, t)
    want = (403, 404) if tok == GT else (404,)
    check('3 %s: 404 on both routes' % what, s1 in want and s2 in want and MARK not in json.dumps([r1, r2]), [s1, r1, s2, r2])
s, r = show(td, NO, T); check('3 another DM\'s NPC says "That NPC isn\'t there"', 'NPC isn' in json.dumps(r), r)
gone = npc(td, name='Gone soon', shown='Bye'); up(gone, td); req('DELETE', '/api/npcs/' + gone, tok=td)
s1, r1 = show_pic(td, gone, T); s2, r2 = show(td, gone, T)
check('3 a deleted NPC: 404 "That NPC isn\'t there" on both routes', s1 == 404 and s2 == 404 and 'NPC isn' in json.dumps(r1) and 'NPC isn' in json.dumps(r2), [s1, r1, s2, r2])
s, r = req('GET', '/api/collections/board_handouts/records?perPage=50&filter=' + q("table='%s' || table='%s'" % (T, T2)), tok=SU)
check('3 …and none of them stored anything', len(r.get('items', [])) == n0, len(r.get('items', [])))

# ── 4 Limits ──────────────────────────────────────────────────────────────────────────────────────────
for i in range(12 - n0): req('POST', '/api/board/handout', {'table': T, 'op': 'note', 'note': 'Filler %d' % i}, td)
s1, r1 = show_pic(td, NP, T); s2, r2 = show(td, NR, T)
check('4 a 13th: 400 with the "12 handouts" line on both routes', s1 == 400 and s2 == 400 and '12 handouts' in json.dumps(r1) and '12 handouts' in json.dumps(r2), [s1, r1, s2, r2])
req('POST', '/api/board/handout', {'table': T, 'op': 'remove', 'id': HR.get('id', 'x')}, td)
req('PATCH', '/api/collections/users/records/' + idd, {'storage_mb': 1}, SU)
s, fp = req('POST', '/api/collections/foe_pics/records', {'owner': idd, 'eid': 'full1', 'bytes': MB}, SU)
s, r = show_pic(td, NP, T); check('4 storage full: 400 with the quota line', s == 400 and 'storage' in json.dumps(r), [s, r])
req('DELETE', '/api/collections/foe_pics/records/' + fp.get('id', 'x'), tok=SU); req('PATCH', '/api/collections/users/records/' + idd, {'storage_mb': 0}, SU)
s, r = show_pic(td, NP, T); check('4 room again: the same NPC shows again (a second slot)', s == 200, [s, r])

req('DELETE', '/api/collections/art_packs/records/' + pk.get('id', 'x'), tok=SU); req('DELETE', '/api/collections/staff/records/' + st['id'], tok=SU)   # admintest counts the staff list
for i in (idd, ip, ic, i2): req('DELETE', '/api/collections/users/records/' + i, tok=SU)
sys.exit(0 if all_ok() else 1)
