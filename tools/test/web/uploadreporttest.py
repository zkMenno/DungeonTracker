# Server test of reported uploads (#934, slice S1; spec v2 on the issue; pb_hooks/admin_uploads.pb.js and
# admin_uploads_utils.js, feedback.pb.js, scenes_utils.js forgetSticker, pb_migrations/1765400000_feedback_report_kind.js).
# Why: a player reports someone else's picture through 🐞 Feedback (kind "report"), and only an admin takes it away,
# with the owner told why and never by whom (Menno, 17 Dec). Each check fails without its part:
#   • a report of each of the 8 kinds is stamped with the file and its owner in the staff note, its file name on the
#     page, and no file token anywhere; the sender's answer leaves both out (found and not found look the same)
#   • a forged or unknown ref (a hidden map, another table's sticker, a private sheet's portrait, garbage) and a signed
#     out report of a sheet only the party reads: "not found", no file name
#   • "Download my data" has no staff note and no file name
#   • the staff preview: admins and moderators (small copy, no-store), 404 for players and the DM
#   • remove: 404 for a moderator, a player, the DM, the co-DM and signed out; a reason is required (400) and at most
#     500 characters; a moderator's edit of the staff note doesn't change what goes; a portrait replaced since the
#     report gives 409 and nothing goes
#   • each kind goes: the record or field, the file on disk, the DM's storage, the focused map ({}), the sticker off the
#     board and the fog; the note Done with `closed`; one admin_log row; one owner email with the escaped reason,
#     Reply-To copyright@, never the reporter; again: 404 and no email
#   • the owner's sixth email in the hour (mail_utils.js allowMail) and a deleted owner: removed, "email not sent"
#   • 25 reports in a day leave the bug mail to support untouched (their own cap)
#   • the migration's down() turns report rows into "other" and drops the value; up() puts it back (on a copy)
# Accounts made by the test superuser (REVIEW.md R11). Needs PB_WORK (the server's data), MAILSINK and MAILSINK_PORT
# (the fake mail server), PB_BIN for the migration check. Run: bash tools/verify.sh uploadreporttest.
import email, functools, io, json, os, random, shutil, sqlite3, subprocess, sys, tempfile, time, urllib.parse, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import _su, check, all_ok, form, jpeg
import _http
from screenjoin import screen_join
ADDR = '10.249.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address for the upload limits
req = functools.partial(_http.req, xff=ADDR, timeout=120)
R = uuid.uuid4().hex[:5]
WORK = os.environ.get('PB_WORK', '/home/claude/pbtest'); DATA = os.path.join(WORK, 'pb_data')
SINK = os.environ.get('MAILSINK', '/tmp/mailsink.txt')
SU = _su()
q = urllib.parse.quote
from PIL import Image
def png(c=(200, 30, 30, 255)):
    b = io.BytesIO(); Image.new('RGBA', (64, 64), c).save(b, 'PNG'); return b.getvalue()
def user(n): return _http.user('ur' + n + R)
def get(col, rid): return req('GET', '/api/collections/%s/records/%s' % (col, rid), tok=SU)[1]
def disk(col, rid, name): return bool(name) and os.path.exists(os.path.join(DATA, 'storage', req('GET', '/api/collections/' + col, tok=SU)[1]['id'], rid, name))
def gone(col, rid, name):   # PocketBase removes the file just after the commit
    for _ in range(30):
        if not disk(col, rid, name): return True
        time.sleep(0.1)
    return False
def mails(addr):
    try: t = open(SINK, encoding='utf8', errors='replace').read()
    except OSError: return []
    out = []
    for part in t.split('=== TO ')[1:]:
        if not part.startswith(addr): continue
        m = email.message_from_string(part.split('\n', 1)[1])
        body = ''.join((p.get_payload(decode=True) or b'').decode('utf8', 'replace') for p in m.walk() if p.get_content_type() == 'text/html')
        out.append({'subject': str(email.header.make_header(email.header.decode_header(m['Subject'] or ''))), 'reply': m['Reply-To'] or '', 'html': body})
    return out
def wait_mails(addr, n):
    for _ in range(50):
        if len(mails(addr)) >= n: break
        time.sleep(0.1)
    return mails(addr)

req('PATCH', '/api/settings', {'meta': {'senderName': 'Dungeon Tracker', 'senderAddress': 'sheets@example.test'},
    'smtp': {'enabled': True, 'host': '127.0.0.1', 'port': int(os.environ.get('MAILSINK_PORT', '2525'))}}, SU)
RL = req('GET', '/api/settings', tok=SU)[1]['rateLimits']   # the records API's 5 notes per 10 minutes, raised while this runs
req('PATCH', '/api/settings', {'rateLimits': {**RL, 'rules': [dict(r, maxRequests=500) if r['label'] == 'feedback:create' else r for r in RL['rules']]}}, SU)

STAFF = []   # removed at the end: admintest counts the staff accounts it sees
def staff(n, role):
    s, st = req('POST', '/api/collections/staff/records', {'email': n + R + '@example.test', 'password': 'Staff-Pass-1234', 'passwordConfirm': 'Staff-Pass-1234',
        'role': role, 'name': n, 'totp_secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, SU)
    STAFF.append(st['id']); return req('POST', '/api/collections/staff/impersonate/' + st['id'], {'duration': 3600}, SU)[1]['token']
ADM, MOD = staff('uradmin', 'admin'), staff('urmod', 'moderator')

# ── Set-up: a DM's table with players A and B (the reporter) and co-DM C; an outsider DM with a table of their own ──
(td, idm), (ta, ia), (tb, ib), (tc, ic), (to, io_), (tx, ix) = [user(x) for x in ('dm', 'a', 'b', 'c', 'o', 'x')]
mkc = lambda tok, owner, ddb, vis, data=None: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'pack': 'bare', 'data': data or {'id': ddb}, 'visibility': vis}, tok)[1]
CA = mkc(ta, ia, 900000001, 'public', {'id': 900000001, 'name': 'Pip', 'inventory': [{'id': 'custom-1', 'custom': True, 'name': 'Lucky coin'}]})
CP = mkc(ta, ia, 900000002, 'private'); CPARTY = mkc(tx, ix, 900000003, 'party')
CB, CC = mkc(tb, ib, 900000003, 'private'), mkc(tc, ic, 900000002, 'private')
s, m = req('POST', '/api/tables', {'name': 'Report keep ' + R, 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, CA), (tb, CB), (tc, CC), (tx, CPARTY)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
req('POST', '/api/tables/codm', {'table': T, 'character': CC['id']}, td)
T2 = req('POST', '/api/tables', {'name': 'Elsewhere', 'dm': True}, to)[1]['table']['id']
BID = req('POST', '/api/board/open', {'table': T}, td)[1].get('board', {}).get('id', 'x'); req('POST', '/api/board/open', {'table': T2}, to)
upmap = lambda tok, t=T: req('POST', '/api/board/map/' + t, None, tok, *form({}, [('file', jpeg(900, 600), 'image/jpeg')]))
MAP = upmap(td)[1].get('id', 'x'); MHID = upmap(td)[1].get('id', 'x'); MX = upmap(tc)[1].get('id', 'x')   # MX: put up by the co-DM, later the "deleted owner"
req('PATCH', '/api/collections/board_maps/records/' + MHID, {'hidden': True}, SU)
HO = (req('POST', '/api/board/handout-pic/' + T, None, td, *form({'title': 'A letter'}, [('file', jpeg(400, 300), 'image/jpeg')]))[1] or {})
HO = (HO.get('item') or HO).get('id', 'x')
stk = lambda tok: req('POST', '/api/board/map/sticker', None, tok, *form({'name': 'Cart'}, [('file', png(), 'image/png')]))[1].get('id', 'x')
SK, SK2 = stk(td), stk(to)
req('POST', '/api/board/sticker', {'table': T, 'op': 'put', 'st': {'s': 'u:' + SK, 'x': 2, 'y': 2, 'w': 1}}, td)
req('POST', '/api/board/sticker', {'table': T2, 'op': 'put', 'st': {'s': 'u:' + SK2, 'x': 2, 'y': 2, 'w': 1}}, to)
req('POST', '/api/board/map/campimg/' + T, None, td, *form({}, [('file', jpeg(800, 400), 'image/jpeg')]))
up_portrait = lambda cid: req('POST', '/api/portrait/' + cid, None, ta, *form({}, [('file', jpeg(300, 300), 'image/jpeg')]))
up_portrait(CA['id']); up_portrait(CP['id'])
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}
req('POST', '/api/foes/types', {'put': [gob]}, td)
req('POST', '/api/foe-pic/gob1', None, td, *form({}, [('file', png(), 'image/png')]))
req('POST', '/api/foes/fight', {'table': T, 'fight': {'types': {'gob1': gob}, 'copies': [{'id': 'cp01', 't': 'gob1', 'name': 'Goblin 1', 'max': 7, 'hp': 7}], 'num': {}, 'init': {}}}, td)
NPC = (req('POST', '/api/npcs', {'name': 'Mara', 'shown': 'An innkeeper'}, td)[1] or {}).get('npc', {})
req('POST', '/api/board/map/npcpic/%s?updated=%s' % (NPC.get('id'), q(NPC.get('updated', ''))), None, td, *form({}, [('file', png(), 'image/png')]))
CARD = ((req('POST', '/api/board/cards', {'table': T, 'op': 'add', 'kind': 'npc', 'ref': NPC.get('id'), 'x': 0, 'y': 0, 'w': 200}, td)[1] or {}).get('card') or {}).get('id', 'x')
req('POST', '/api/board/cards', {'table': T, 'op': 'show', 'id': CARD}, td)
s, IP = req('POST', '/api/collections/item_pics/records', None, SU, *form({'character': CA['id'], 'item': 'custom-1', 'by': ia, 'bytes': '5000'},
    [('file', jpeg(200, 200), 'image/jpeg'), ('small', jpeg(64, 64), 'image/jpeg')]))
IP = IP.get('id', 'x') if s == 200 else 'x'
req('POST', '/api/board/focus', {'table': T, 'map': MAP}, td)
board = lambda: (req('GET', '/api/collections/boards/records/' + BID, tok=SU)[1] or {})
fightrec = lambda: (req('GET', '/api/collections/foe_fights/records?filter=' + q("table='%s'" % T), tok=SU)[1].get('items') or [{}])[0]
foes_on = [f for f in (board().get('foes') or []) if f.get('id') == 'cp01' and f.get('pv')]
camp = (req('GET', '/api/collections/table_pics/records?filter=' + q("table='%s'" % T), tok=SU)[1].get('items') or [{}])[0]
check('(set-up: maps, a handout, stickers, a campaign picture, portraits, an enemy picture on the board, an NPC card, an item picture, the focus)',
      all(x != 'x' for x in (MAP, MHID, MX, HO, SK, SK2, CARD, IP)) and camp.get('file') and get('characters', CA['id']).get('portrait') and foes_on
      and (board().get('focus') or {}).get('map') == MAP, [MAP, MHID, MX, HO, SK, SK2, CARD, IP, camp, foes_on, board().get('focus')])

# ── Reports ──────────────────────────────────────────────────────────────────────────
AUTHOR = {tb: ib, ta: ia}
def report(ref, tok=tb, page=None):
    s, d = req('POST', '/api/collections/feedback/records', {'kind': 'report', 'text': 'Not theirs to share', 'page': page or 'report:' + ref, **({'author': AUTHOR[tok]} if tok in AUTHOR else {})}, tok)
    return s, d
REFS = {'map': 'map:' + MAP, 'handout': 'handout:' + HO, 'sticker': 'sticker:%s/%s' % (T, SK), 'campimg': 'campimg:' + T,
        'portrait': 'portrait:' + CA['id'], 'foe': 'foe:%s/cp01' % T, 'card': 'card:' + CARD, 'itempic': 'itempic:%s/custom-1' % CA['id']}
WANT = {'map': ('board_maps', MAP, 'file'), 'handout': ('board_handouts', HO, 'file'), 'sticker': ('board_stickers', SK, 'file'),
        'campimg': ('table_pics', camp.get('id'), 'file'), 'portrait': ('characters', CA['id'], 'portrait'), 'card': ('npcs', NPC.get('id'), 'pic'),
        'itempic': ('item_pics', IP, 'file')}
NOTE, ANS = {}, {}
FP0 = (req('GET', '/api/collections/foe_pics/records?filter=' + q("owner='%s'" % idm), tok=SU)[1].get('items') or [{}])[0].get('id', 'x')
# an enemy, NPC or sticker picture is kept by its own record, not by the fight or board that showed it (review, 17 Dec)
SAVED = dict(REFS, foe='foepic:' + FP0, card='npcpic:' + NPC.get('id', 'x'), sticker='stickpic:' + SK)
for k, ref in REFS.items():
    s, d = report(ref); NOTE[k] = d.get('id', 'x') if s == 200 else 'x'; ANS[k] = d
    n = get('feedback', NOTE[k]); col = WANT.get(k)
    f = get(col[0], col[1]).get(col[2], '') if col else ''
    fine = n.get('page', '').startswith('report:' + SAVED[k] + '@') and n.get('staff_note', '').startswith('Picture: ')
    if col: fine = fine and n['staff_note'].startswith('Picture: %s/%s/%s/%s' % (col[0], col[1], col[2], f)) and n['page'] == 'report:%s@%s' % (SAVED[k], f)
    who = get('users', ia if k in ('portrait', 'itempic') else idm).get('username', '?')
    check('a report of the %s: the file and its owner in the staff note, its name on the page' % k, s == 200 and fine and n.get('staff_note', '').endswith(', owner @' + who), [s, n.get('page'), n.get('staff_note')])
    check('…no file token in any field', 'token=' not in json.dumps(n), n)
check('the sender\'s answer leaves out the page and the staff note', all('page' not in a and 'staff_note' not in a for a in ANS.values()), ANS.get('map'))
for why, ref, tok in [('a hidden map', 'map:' + MHID, tb), ('another table\'s sticker', 'sticker:%s/%s' % (T2, SK2), tb), ('a private sheet\'s portrait', 'portrait:' + CP['id'], tb),
                      ('a map id that isn\'t there', 'map:abcdefghij12345', tb), ('signed out, a party sheet\'s portrait', 'portrait:' + CPARTY['id'], None)]:
    s, d = report(ref, tok); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
    check('a forged report of %s: saved, "not found", no file name' % why, s == 200 and n.get('page') == 'report:' + ref and 'not found' in n.get('staff_note', ''), [s, n.get('page'), n.get('staff_note')])
    check('…and the sender\'s answer has the same fields as a found one', s == 200 and sorted(d) == sorted(ANS['map']), [sorted(d), sorted(ANS['map'])])
for kind in ('foepic:' + FP0, 'npcpic:' + NPC.get('id', 'x'), 'stickpic:' + SK):
    s, d = report(kind, ta); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
    check('a sender can\'t name a picture record directly (%s): "not found"' % kind.split(':')[0], s == 200 and 'not found' in n.get('staff_note', '') and '@' not in n.get('page', ''), [s, n.get('page')])
# a handout shown on a card is kept by the handout itself: the DM may take the card away after the report (review 2)
HC = ((req('POST', '/api/board/cards', {'table': T, 'op': 'add', 'kind': 'handout', 'ref': HO, 'x': 0, 'y': 0, 'w': 200}, td)[1] or {}).get('card') or {}).get('id', 'x')
req('POST', '/api/board/cards', {'table': T, 'op': 'show', 'id': HC}, td)
s, d = report('card:' + HC); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
check('a report of a handout card names the handout, not the card', s == 200 and n.get('page', '').startswith('report:handout:%s@' % HO), [s, n.get('page')])
s2, _ = req('POST', '/api/board/cards', {'table': T, 'op': 'remove', 'id': HC}, td)
s, b, h = req('GET', '/api/admin/uploads/pic?feedback=' + d.get('id', 'x'), tok=ADM, hdrs=True)
check('…and staff still find it after the DM took the card away', s2 == 200 and s == 200, [s2, s])
# a sticker is kept by the DM's sticker library: the table it lay on may go after the report (review 3)
(tz, iz) = user('z'); m3 = req('POST', '/api/tables', {'name': 'Gone soon', 'dm': True}, tz)[1]; T3 = m3['table']['id']
req('POST', '/api/tables/join', {'code': m3['code'], 'character': CB['id']}, tb); req('POST', '/api/board/open', {'table': T3}, tz)
SK3 = stk(tz); req('POST', '/api/board/sticker', {'table': T3, 'op': 'put', 'st': {'s': 'u:' + SK3, 'x': 1, 'y': 1, 'w': 1}}, tz)
s, d = report('sticker:%s/%s' % (T3, SK3)); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
check('a report of a sticker names the sticker, not the table', s == 200 and n.get('page', '').startswith('report:stickpic:%s@' % SK3) and n.get('staff_note', '').endswith(', owner @' + get('users', iz).get('username', '?')), [s, n.get('page'), n.get('staff_note')])
s2, _ = req('POST', '/api/tables/delete', {'table': T3}, tz)
s, b, h = req('GET', '/api/admin/uploads/pic?feedback=' + d.get('id', 'x'), tok=ADM, hdrs=True)
check('…and staff still find it after the DM deleted the table', s2 in (200, 204) and s == 200 and b[:4] == b'\x89PNG', [s2, s])
# a DM library item's picture (#766: key "h<id>", no character or table on the row) resolves for the player who holds its gift
# (batch 2026-12-17-c review: #934's ☰ Report offered it, but the ref didn't parse)
HB = req('POST', '/api/collections/homebrew_items/records', {'owner': idm, 'tables': [T], 'name': 'Moon blade', 'filter': 'Weapon'}, SU)[1].get('id', 'x')
s, HP = req('POST', '/api/collections/item_pics/records', None, SU, *form({'homebrew': HB, 'item': 'h' + HB, 'by': idm, 'bytes': '5000'},
    [('file', jpeg(200, 200), 'image/jpeg'), ('small', jpeg(64, 64), 'image/jpeg')]))
HP = HP.get('id', 'x') if s == 200 else 'x'
req('POST', '/api/collections/dm_gifts/records', {'table': T, 'to': CB['id'], 'hb': HB, 'by': idm, 'state': 'accepted', 'qty': 1, 'item': {'name': 'Moon blade'}}, SU)   # B holds the gift
s, d = report('itempic:%s/h%s' % (CB['id'], HB)); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
f = get('item_pics', HP).get('file', '')
check('a report of a DM library item\'s picture: the file and the DM in the staff note', HP != 'x' and s == 200 and f
      and n.get('page') == 'report:itempic:%s/h%s@%s' % (CB['id'], HB, f) and n.get('staff_note', '').startswith('Picture: item_pics/%s/file/%s' % (HP, f))
      and n.get('staff_note', '').endswith(', owner @' + get('users', idm).get('username', '?')), [HP, s, n.get('page'), n.get('staff_note')])
s, b, h = req('GET', '/api/admin/uploads/pic?feedback=' + d.get('id', 'x'), tok=MOD, hdrs=True)
check('…and a moderator sees it', s == 200 and b[:2] == b'\xff\xd8', s)
s, d = report('itempic:%s/h%s' % (CB['id'], HB), None); n = get('feedback', d.get('id', 'x')) if s == 200 else {}
check('…signed out, the same ref: "not found"', s == 200 and 'not found' in n.get('staff_note', '') and '@' not in n.get('page', ''), [s, n.get('page')])
s, d = report('', page='report:nothing@../../etc/passwd'); n = get('feedback', d.get('id', 'x'))
check('garbage after report: "not found", what was sent after @ is not kept', s == 200 and n.get('page') == 'report:' and 'not found' in n.get('staff_note', ''), n)
s, d = report('', tb, 'report:map:%s@evil.jpg' % MHID); n = get('feedback', d.get('id', 'x'))
check('a file name the sender adds is never trusted', 'evil' not in n.get('page', '') and 'not found' in n.get('staff_note', ''), n)
s, d = report('portrait:' + CA['id'], None); n = get('feedback', d.get('id', 'x'))
check('signed out, a public sheet\'s portrait resolves', s == 200 and n.get('page', '').startswith('report:portrait:%s@' % CA['id']), n)
s, ex = req('GET', '/api/account/feedback', tok=tb); items = ex.get('items') or []
check('"Download my data": the reports, without the staff note, ref or file name', items and all('staff_note' not in i and 'note' not in i and (i.get('kind') != 'report' or i.get('page') == 'report') for i in items)
      and any(i.get('kind') == 'report' for i in items), items[:2])

# ── The staff preview ──────────────────────────────────────────────────────────────
pic = lambda tok, nid: req('GET', '/api/admin/uploads/pic?feedback=' + nid, tok=tok, hdrs=True)
s, b, h = pic(MOD, NOTE['map'])
check('a moderator sees the reported map: its small copy, never cached', s == 200 and b[:2] == b'\xff\xd8' and h.get('Cache-Control') == 'no-store'
      and len(b) == os.path.getsize(os.path.join(DATA, 'storage', req('GET', '/api/collections/board_maps', tok=SU)[1]['id'], MAP, get('board_maps', MAP)['small'])), [s, h.get('Cache-Control')])
s, b, h = pic(ADM, NOTE['sticker']); check('an admin sees a sticker (no small copy: the file itself)', s == 200 and b[:4] == b'\x89PNG', s)
for who, tok in [('the reporter', tb), ('the DM', td), ('signed out', None)]:
    s, b, h = pic(tok, NOTE['map']); check('…%s gets 404' % who, s == 404, s)

# ── Who may remove ──────────────────────────────────────────────────────────────────
rm = lambda nid, reason='Copyright: from <b>a published book</b>', tok=ADM: req('POST', '/api/admin/uploads/remove', {'feedback': nid, 'reason': reason}, tok)
for who, tok in [('a moderator', MOD), ('the reporter', tb), ('the DM', td), ('the co-DM', tc), ('signed out', None)]:
    s, d = rm(NOTE['map'], tok=tok); check('%s can\'t remove: 404' % who, s == 404, [s, d])
s, d = rm(NOTE['map'], ''); check('no reason: 400', s == 400, [s, d])
s, d = rm(NOTE['map'], 'x' * 501); check('a reason over 500 characters: 400', s == 400, [s, d])
check('…and the map is still there after all of those', get('board_maps', MAP).get('id') == MAP, MAP)

# a portrait replaced since its report: 409, nothing goes
s, d = report('portrait:' + CP['id'], ta); OLD = d.get('id', 'x')   # A reports their own private one: they can read it
check('(a report of a private portrait by its owner, who can read it, resolves)', '@' in get('feedback', OLD).get('page', ''), get('feedback', OLD))
up_portrait(CP['id']); now = get('characters', CP['id']).get('portrait')
s, d = rm(OLD); check('a portrait replaced since the report: 409', s == 409, [s, d])
check('…nothing removed, no email to the owner', get('characters', CP['id']).get('portrait') == now and not mails('ura' + R), [now, len(mails('ura' + R))])

# a moderator's staff note doesn't steer the removal
req('POST', '/api/admin/feedback/' + NOTE['map'], {'note': 'Picture: board_maps/%s/file/x.jpg' % MHID}, MOD)

# ── Each kind goes ─────────────────────────────────────────────────────────────────────
used = lambda: req('POST', '/api/board/handout', {'table': T, 'op': 'info'}, td)[1].get('used', -1)
logs = lambda: [r for r in req('GET', '/api/admin/log', tok=ADM)[1].get('items', []) if r.get('action') == 'remove-upload']
DMMAIL, AMAIL = 'urdm' + R + '@example.test', 'ura' + R + '@example.test'
def removed(k, owner_mail, n_mail, mailed=True, storage=True):
    col = WANT.get(k); rec0 = get(col[0], col[1]) if col else {}; f0 = rec0.get(col[2], '') if col else ''
    u0, l0 = used(), len(logs())
    s, d = rm(NOTE[k])
    check('the admin removes the reported %s' % k, s == 200 and d.get('ok') and d.get('mailed') is mailed and '10 minutes' in d.get('message', ''), [s, d])
    if col:
        after = get(col[0], col[1])
        field_gone = not after.get('id') if k not in ('portrait', 'card') else not after.get(col[2])
        check('…its record or picture field is gone, and the file left the disk', field_gone and gone(col[0], col[1], f0), [after.get('id'), after.get(col[2])])
    if storage: check('…the DM\'s storage went down', used() < u0, [u0, used()])
    n = get('feedback', NOTE[k])
    check('…the note is Done, with its closed date', n.get('status') == 'done' and n.get('closed'), [n.get('status'), n.get('closed')])
    L = logs(); check('…one admin_log row, about the owner', len(L) == l0 + 1 and (L[0].get('detail', '').endswith('email not sent') != mailed), L[:1])
    M = wait_mails(owner_mail, n_mail) if mailed else mails(owner_mail)
    check('…%s to the owner' % ('one email' if mailed else 'no email'), len(M) == n_mail, len(M))
    return M
M = removed('map', DMMAIL, 1)
check('…the map that went is the reported one, not what the staff note was changed to', get('board_maps', MHID).get('id') == MHID and not get('board_maps', MAP).get('id'), MHID)
check('…the focused map is reset to {}', board().get('focus') in ({}, None), board().get('focus'))
m = M[-1] if M else {'subject': '', 'reply': '', 'html': ''}
check('…the email: fixed subject, Reply-To copyright@, the escaped reason, never the reporter', m['subject'] == 'An upload of yours was removed from Dungeon Tracker'
      and m['reply'] == 'copyright@dungeontracker.com' and '&lt;b&gt;a published book&lt;/b&gt;' in m['html'] and '<b>a published book' not in m['html']
      and get('users', ib).get('username', '?') not in m['html'] and 'urb' + R not in m['html'] and 'Not theirs to share' not in m['html'] and 'a map' in m['html'], m)
removed('handout', DMMAIL, 2)
removed('sticker', DMMAIL, 3)
st = [x for x in (board().get('stickers') or []) if x.get('s') == 'u:' + SK]; fg = [x for x in ((fightrec().get('fogged') or {}).get('s') or []) if x.get('s') == 'u:' + SK]
check('…the sticker is off the board and the fog list', not st and not fg, [st, fg])
fp = (req('GET', '/api/collections/foe_pics/records?filter=' + q("owner='%s'" % idm), tok=SU)[1].get('items') or [{}])[0]
WANT['foe'] = ('foe_pics', fp.get('id', 'x'), 'file')
removed('foe', DMMAIL, 4)
check('…the enemy on the board lost its picture', not [f for f in (board().get('foes') or []) if f.get('pv')], board().get('foes'))
removed('campimg', DMMAIL, 5)
# the DM takes the NPC card off the board after the report: the picture is still found and removed
s, d = req('POST', '/api/board/cards', {'table': T, 'op': 'remove', 'id': CARD}, td)
check('(the DM took the reported NPC card off the board)', s == 200, [s, d])
removed('card', DMMAIL, 5, mailed=False)   # the owner's sixth mail in the hour: the budget says no (allowMail), removed all the same
check('…the NPC keeps no bytes', get('npcs', NPC.get('id')).get('bytes', 0) == 0, get('npcs', NPC.get('id')))
removed('portrait', AMAIL, 1, storage=False)
removed('itempic', AMAIL, 2, storage=False)
s, d = rm(NOTE['map']); check('the same report again: 404', s == 404, [s, d])
check('…and no second email', len(mails(DMMAIL)) == 5, len(mails(DMMAIL)))

# an owner whose account is gone: removed, no email
s, d = report('map:' + MX); NX = d.get('id', 'x')
s, d = req('DELETE', '/api/collections/users/records/' + ic, tok=SU)
s, d = rm(NX); check('an owner whose account is gone: removed, "email not sent"', s == 200 and d.get('mailed') is False and not get('board_maps', MX).get('id'), [s, d])
check('…no email to the old address', not mails('urc' + R), len(mails('urc' + R)))

# ── Report mail has its own cap: 25 reports leave the bug mail untouched ──────────────────────────
SUP = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'src', 'site.json')))['support']
n0 = len(mails(SUP))
for i in range(25): report('map:abcdefghij%05d' % i)
s, d = req('POST', '/api/collections/feedback/records', {'kind': 'bug', 'text': 'A bug after many reports ' + R}, tb)
for _ in range(50):
    if any('A bug after many reports ' + R in x['html'] for x in mails(SUP)): break
    time.sleep(0.1)
check('25 reports in a day, then a bug: the bug still mails support', any('A bug after many reports ' + R in x['html'] for x in mails(SUP)), len(mails(SUP)) - n0)

# ── The migration: down() and up() on a copy with report rows ────────────────────────────────────
PB = os.environ.get('PB_BIN', '/home/claude/pbbin/pocketbase'); MIG = os.path.join(WORK, 'pb_migrations')
tmp = tempfile.mkdtemp(prefix='urmig'); os.makedirs(os.path.join(tmp, 'pb_data'))
for f in ('data.db', 'auxiliary.db'):
    src = sqlite3.connect(os.path.join(DATA, f)); dst = sqlite3.connect(os.path.join(tmp, 'pb_data', f)); src.backup(dst); dst.close(); src.close()
def kinds():
    c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db'))
    n = c.execute("SELECT COUNT(*) FROM feedback WHERE kind = 'report'").fetchone()[0]
    f = [x for x in json.loads(c.execute("SELECT fields FROM _collections WHERE name = 'feedback'").fetchone()[0]) if x['name'] == 'kind'][0]['values']
    c.close(); return n, f
n_before = kinds()[0]
# `migrate down 1` reverts the newest applied migration; in a full run another test (prefsstriptest) re-applies its own
# later, so this one is made the newest on the copy first
c = sqlite3.connect(os.path.join(tmp, 'pb_data', 'data.db'))
c.execute("UPDATE _migrations SET applied = (SELECT MAX(applied) FROM _migrations) + 1 WHERE file = '1765400000_feedback_report_kind.js'"); c.commit(); c.close()
dn = subprocess.run([PB, 'migrate', 'down', '1', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MIG], capture_output=True, text=True, input='y\n')
n_down, v_down = kinds()
check('migration down: report rows become "other", the value goes', n_before > 0 and dn.returncode == 0 and n_down == 0 and 'report' not in v_down, [n_before, dn.returncode, dn.stderr[-300:], n_down, v_down])
upm = subprocess.run([PB, 'migrate', 'up', '--dir=' + os.path.join(tmp, 'pb_data'), '--migrationsDir=' + MIG], capture_output=True, text=True)
check('…and up again: the value is back', upm.returncode == 0 and 'report' in kinds()[1], [upm.returncode, upm.stderr[-300:], kinds()])
shutil.rmtree(tmp, ignore_errors=True)

req('PATCH', '/api/settings', {'rateLimits': RL}, SU)
for sid in STAFF: req('DELETE', '/api/collections/staff/records/' + sid, tok=SU)
sys.exit(0 if all_ok() else 1)
