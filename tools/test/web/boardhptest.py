# Server test of the DM's HP route on the map board (#252; POST /api/board/hp in server/pb_hooks/board.pb.js,
# board_hooks.js dmHp, board_utils.js applyHp; max HP from dist/pb_hooks/sheet_model.js, the sheet's own model).
# Why: decision 2 of 18 Nov (HP and conditions from the board: the DM anyone, players only their own character) lets
# the DM change another player's tracker. That is a write to someone else's data, so this pins who may and how:
#   • only the table's DM, only for a character seated at that table; a player (owner or not), a tablet, the DM of
#     another table, a character not seated there and someone signed out are refused
#   • the change lands in the play record the way a device of the owner would make it: rev + 1, a later change time per
#     field (state.at) and "dmboard" as its maker (state.by), so the owner's sheet merges it (a save on the old rev: 409)
#   • the arithmetic is the sheet's: temporary HP first, never below 0 or above the sheet's max HP, 0 HP ends
#     concentration, a hit at 0 is a failed death save, healing clears them; conditions on and off by name
#   • a tracker from before the last sync (the owner hasn't opened the sheet since) is refused, not overwritten
# And the party summary on the board (#252 part 1; Menno 19 Nov: everyone at the table, the board tablet included,
# sees every seated character's HP and conditions; since #369, Menno 26 Nov, a Private sheet shows only its name):
#   • the board carries per seat its name, HP, max HP, temporary HP, conditions and concentration, nothing more
#   • a seated player and a live tablet read it; an outsider, a tablet whose link ended and someone signed out don't
#   • a change on a sheet (the owner's tracker) and a seat leaving show on the board
#   • an uploaded portrait comes through GET /api/board/pic for those readers only, and only for a seated character
# Characters: the invented D&D Beyond sheets (tools/test/fixtures/ddb), turned into stored data by the sheet's own
# compact() (src/engine/01-model.js, through node), so max HP is the real one (Pip 45, Corwin 48).
# Run: python3 tools/test/web/boardhptest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import json, os, subprocess, sys, time, urllib.error, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join   # #292: a screen comes in after Allow
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
import random
ADDR = '10.250.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))   # this run's own address (X-Forwarded-For, trusted by the local server): its board calls, uploads and code tries don't share 127.0.0.1's allowances with the other tests' (#361, as #351)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

# the sheet's stored data for an invented D&D Beyond character, made by the sheet's own compact()
COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/'+process.argv[2]+'.json','utf8'));const c=m.compact(j.data||j);c.syncedAt=process.argv[3];process.stdout.write(JSON.stringify(c));'''
def data_of(ddb, stamp): return json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, str(ddb), str(stamp)]))
STAMP, STAMP_OLD, STAMP_NEW = '2026-11-18T10:00:00.000Z', '2026-11-17T09:00:00.000Z', '2026-11-19T08:00:00.000Z'   # ISO dates, as the sheet stores syncedAt
def mk(tok, owner, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': data_of(ddb, STAMP), 'visibility': 'party'}, tok)   # Party, not verified: no other player opens it (#369: a Private one shows only its name, at the end)
    assert s == 200, (s, c)
    s, p = req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'stamp': STAMP, 'hp': 34, 'temp': 0, 'at': {'hp': 1000}, 'by': {'hp': 'phone1'}}}, tok)
    assert s == 200, (s, p)
    return c, p
P = lambda c, tok: req('GET', '/api/collections/play/records?filter=' + urllib.request.quote('character="%s"' % c['id']), tok=tok)[1]['items'][0]

(td, idd), (ta, ia), (tb, ib), (to, io_), (t2, i2) = user('bhpd'), user('bhpa'), user('bhpb'), user('bhpo'), user('bhpd2')
(ca, pa), (cb, pb), (co, po) = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(to, io_, 900000003)
s, m = req('POST', '/api/tables', {'name': 'HP test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, m2 = req('POST', '/api/tables', {'name': 'Other table', 'dm': True}, t2); T2, CODE2 = m2['table']['id'], m2['code']
req('POST', '/api/tables/join', {'code': CODE2, 'character': co['id']}, to)   # Oren sits at the other table only
hp = lambda body, tok=td, table=T, ch=None: req('POST', '/api/board/hp', dict({'table': table, 'character': (ch or ca)['id']}, **body), tok)

# ── The DM changes a seated player's HP ─────────────────────────────────────────────────────────────
before = P(ca, ta)
s, r = hp({'delta': -7})
after = P(ca, ta)
check('the DM drops a seated player\'s HP by 7 from the board (34 → 27)', s == 200 and r['hp'] == 27 and after['state']['hp'] == 27, [s, r])
check('…the answer carries the sheet\'s own max HP (Pip: 45)', s == 200 and r['max'] == 45, r)
check('…stored as a device of the owner would: rev + 1', after['rev'] == before['rev'] + 1, [before['rev'], after['rev']])
check('…with a later change time for hp and "dmboard" as its maker', after['state']['at']['hp'] > 1000 and after['state']['by']['hp'] == 'dmboard', after['state'])
s, r = req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(before['state'], hp=34), 'rev': before['rev']}, ta)
check('the owner\'s sheet saving on the rev it had is refused (409), so it reads again and merges', s == 409, [s, r])
check('…and the DM\'s 27 is still stored', P(ca, ta)['state']['hp'] == 27)

# ── The sheet's arithmetic ────────────────────────────────────────────────────────────────────────
s, r = hp({'temp': 5}); check('the DM sets 5 temporary HP', s == 200 and r['temp'] == 5, r)
s, r = hp({'delta': -7}); check('…7 damage takes the 5 temporary first (27 → 25, temp 0)', s == 200 and r['hp'] == 25 and r['temp'] == 0, r)
s, r = hp({'delta': 999}); check('healing stops at the sheet\'s max HP (45)', s == 200 and r['hp'] == 45, r)
s, r = hp({'cond': {'n': 'Poisoned', 'on': True}}); check('the DM puts Poisoned on', s == 200 and r['cond'] == ['Poisoned'] and P(ca, ta)['state']['by']['cond.Poisoned'] == 'dmboard', r)
s, r = hp({'cond': {'n': 'Poisoned', 'on': False}}); check('…and takes it off', s == 200 and r['cond'] == [], r)
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], conc='Bless'), 'rev': st['rev']}, ta)
s, r = hp({'conc': None}); check('the DM ends concentration', s == 200 and r['conc'] is None and P(ca, ta)['state'].get('conc') is None, r)
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], conc='Bless'), 'rev': st['rev']}, ta)
s, r = hp({'delta': -999}); st = P(ca, ta)['state']
check('a blow to 0 HP: down, never below 0, and concentration ends', s == 200 and r['hp'] == 0 and r['conc'] is None, r)
s, r = hp({'delta': -3}); st = P(ca, ta)['state']; check('…a hit at 0 is a failed death save', s == 200 and st.get('dsF') == 1, st.get('dsF'))
s, r = hp({'delta': 4}); st = P(ca, ta)['state']; check('…healing from 0 clears the death saves', s == 200 and r['hp'] == 4 and not st.get('dsF'), st.get('dsF'))
for bad, why in [({'delta': 0}, 'no change'), ({'delta': 'lots'}, 'not a number'), ({'delta': 1000}, 'over 999'), ({'temp': -1}, 'negative temp'),
                 ({'cond': {'n': 'Sleepy', 'on': True}}, 'not a condition'), ({'cond': {'n': 'Prone'}}, 'no on/off'), ({'conc': 'Haste'}, 'conc other than null'),
                 ({'delta': -1, 'temp': 2}, 'two changes at once'), ({'delta': '5'}, 'a number as text'), ({'delta': True}, 'true as a number'), ({}, 'no change at all')]:
    s, _ = hp(bad); check('refused (400): ' + why, s == 400, s)
s, _ = req('POST', '/api/board/hp', {'table': T, 'character': 'nope', 'delta': -1}, td); check('refused (400): not a character id', s == 400, s)
check('…and none of those changed the tracker', P(ca, ta)['state']['hp'] == 4)

# ── Who may ─────────────────────────────────────────────────────────────────────────────────────
check('the DM changes the other seated player too', hp({'delta': -1}, ch=cb)[0] == 200)
n0 = P(ca, ta)['rev']
s, _ = hp({'delta': -5}, tok=ta); check('the player themselves: 404 (their own changes go through their tracker)', s == 404, s)
s, _ = hp({'delta': -5}, tok=tb); check('another seated player: 404', s == 404, s)
s, _ = hp({'delta': -5}, tok=to); check('an outsider: 404', s == 404, s)
s, _ = hp({'delta': -5}, tok=t2); check('the DM of another table: 404', s == 404, s)
s, _ = hp({'delta': -5}, tok=t2, table=T2); check('…even naming their own table, for a character seated at ours', s == 404, s)
s, _ = hp({'delta': -5}, ch=co); check('our DM, for a character not seated at this table: 404', s == 404, s)
s, _ = hp({'delta': -5}, tok=None); check('signed out: 401', s == 401, s)
# one tablet for the whole test: every try at a board code counts against this address for 15 minutes, right or not
# (board_hooks.js join), so on a shared server run this after boardlinktest, which counts its own tries
s, L = req('POST', '/api/board/link', {'table': T}, td)
s, J = screen_join(req, _su, {'code': L['code']}) if s == 200 else (s, {})
GT = J.get('token')
check('(a tablet joins this table\'s board)', s == 200 and GT, [s, J])
s, _ = hp({'delta': -5}, tok=J.get('token')); check('the board tablet: refused (403 or 404)', s in (403, 404), s)
check('…and none of them changed the tracker', P(ca, ta)['rev'] == n0 and P(ca, ta)['state']['hp'] == 4)

# ── A sheet the model can't read: refused, never a guessed max HP (review, 19 Nov) ─────────────────────────────────
s, bc = req('PATCH', '/api/collections/characters/records/' + cb['id'], {'data': {'syncedAt': STAMP}}, _su())
hp_b = P(cb, tb)['state']['hp']
s, r = hp({'delta': 3}, ch=cb); check('a sheet whose max HP can\'t be worked out: refused (400), not healed against a guessed max', s == 400, [s, r])
check('…and its HP left as it was', P(cb, tb)['state']['hp'] == hp_b, P(cb, tb)['state']['hp'])

# ── A tracker from before the last sync ──────────────────────────────────────────────────────────────
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], stamp=STAMP_OLD), 'rev': st['rev']}, ta)
s, r = hp({'delta': -2}); check('a tracker older than the sheet\'s last sync: refused (400, "open their sheet once")', s == 400 and 'open their sheet' in str(r), [s, r])
check('…and left as it was', P(ca, ta)['state']['hp'] == 4)

# ── The party summary on the board (#252 part 1) ──────────────────────────────────────────────────────────────
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], stamp=STAMP, hp=30, temp=2, cond={'Prone': True}, conc='Bless'), 'rev': st['rev']}, ta)
s, r = req('POST', '/api/board/open', {'table': T}, tb); BID = r['board']['id'] if s == 200 else ''
party = {x['id']: x for x in r['board'].get('party', [])} if s == 200 else {}
check('the board carries a seat per seated character (Pip and Corwin, not Oren)', set(party) == {ca['id'], cb['id']}, list(party))
pip = party.get(ca['id'], {})
check('…Pip\'s seat: name, HP, the sheet\'s max HP, temporary HP, conditions, concentration', pip.get('n') == 'Pip Mossbottom' and pip.get('hp') == 30 and pip.get('max') == 45
      and pip.get('temp') == 2 and pip.get('cond') == ['Prone'] and pip.get('conc') == 'Bless', pip)
check('…and nothing more of the sheet', set(pip) <= {'id', 'n', 'pic', 'av', 'hp', 'max', 'temp', 'cond', 'conc', 'st'}, sorted(pip))
check('Pip\'s sheet is shared but not verified, so Corwin\'s player can\'t open it, yet reads Pip\'s seat on the board (Menno, 19 Nov)', ca.get('visibility') == 'party' and pip.get('hp') == 30)
s, _ = req('GET', '/api/collections/characters/records/' + ca['id'], tok=tb); check('…while Pip\'s sheet itself stays closed to Corwin\'s player (404)', s == 404, s)
s, _ = req('GET', '/api/collections/play/records/' + pa['id'], tok=tb); check('…and so does Pip\'s tracker (404)', s == 404, s)
s, r = req('GET', '/api/collections/boards/records/' + BID, tok=GT)
check('the board tablet reads every seat too', s == 200 and any(x['id'] == ca['id'] and x['hp'] == 30 for x in r.get('party', [])), [s, r.get('party') if isinstance(r, dict) else r])
s, _ = req('GET', '/api/collections/boards/records/' + BID, tok=to); check('an outsider can\'t read the board or its summary (404)', s == 404, s)
s, _ = req('GET', '/api/collections/boards/records/' + BID); check('…nor someone signed out', s in (401, 403, 404), s)
s, r = hp({'delta': -5}); seat = lambda: {x['id']: x for x in req('GET', '/api/collections/boards/records/' + BID, tok=tb)[1].get('party', [])}
check('the DM\'s 5 damage shows in the summary (2 temporary first: 30 → 27, temp 0)', s == 200 and seat()[ca['id']]['hp'] == 27 and seat()[ca['id']]['temp'] == 0, seat().get(ca['id']))
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], hp=40, cond={}), 'rev': st['rev']}, ta)
check('Pip\'s player heals on the sheet: the summary follows (40, no conditions)', seat()[ca['id']]['hp'] == 40 and seat()[ca['id']]['cond'] == [], seat().get(ca['id']))
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], stamp=STAMP_OLD, hp=1), 'rev': st['rev']}, ta)
check('a tracker from before the sheet\'s last sync counts as the sheet\'s own HP (34 of 45), as on the sheet', seat()[ca['id']]['hp'] == 34 and seat()[ca['id']]['max'] == 45, seat().get(ca['id']))

# a sync that changes max HP (a level up): the summary takes the new max, not the one kept from before (review, 19 Nov)
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], stamp=STAMP, hp=40), 'rev': st['rev']}, ta)
# (the tracker of the new sync arrives first, then the sheet: either order happens across two devices)
st = P(ca, ta); req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': dict(st['state'], stamp=STAMP_NEW, hp=50), 'rev': st['rev']}, ta)
d2 = data_of(900000002, STAMP_NEW); d2['hp'] = dict(d2.get('hp') or {}, override=52)
req('PATCH', '/api/collections/characters/records/' + ca['id'], {'data': d2}, _su())
check('after a sync that raises max HP to 52, the summary shows 50 of 52 (not cut to the old 45)', seat()[ca['id']]['max'] == 52 and seat()[ca['id']]['hp'] == 50, seat().get(ca['id']))

# the uploaded portrait, through the board
k = uuid.uuid4().hex; PHOTO = open(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'portrait-photo.jpg'), 'rb').read()
body = ('--%s\r\nContent-Disposition: form-data; name="file"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n' % k).encode() + PHOTO + ('\r\n--%s--\r\n' % k).encode()
rq = urllib.request.Request(B + '/api/portrait/' + ca['id'], method='POST', data=body, headers={'content-type': 'multipart/form-data; boundary=' + k, 'X-Forwarded-For': ADDR, 'Authorization': ta})
try: up = urllib.request.urlopen(rq).status
except urllib.error.HTTPError as e: up = e.code
check('(Pip\'s player uploads a portrait)', up == 200, up)
check('…the seat says it has one', seat()[ca['id']].get('pic') is True, seat().get(ca['id']))
ftok = lambda tok: req('POST', '/api/files/token', tok=tok)[1]['token']
def getpic(tok, table=T, ch=None):
    try:
        with urllib.request.urlopen(B + '/api/board/pic/%s/%s?token=%s' % (table, (ch or ca)['id'], tok)) as f: return f.status, f.read()
    except urllib.error.HTTPError as e: return e.code, b''
s, img = getpic(ftok(tb)); check('Corwin\'s player gets Pip\'s portrait through the board (a JPEG)', s == 200 and img[:2] == b'\xff\xd8', s)
s, img = getpic(ftok(GT)); check('…so does the tablet', s == 200 and img[:2] == b'\xff\xd8', s)
s, img = getpic(ftok(td)); check('…and the DM', s == 200, s)
s, _ = getpic(ftok(to)); check('an outsider: 404', s == 404, s)
s, _ = getpic('nonsense'); check('no valid token: 404', s == 404, s)
s, _ = getpic(ftok(tb), table=T2); check('another table\'s address: 404', s == 404, s)
s, _ = getpic(ftok(to), table=T2); check('Oren\'s player, naming their own table, for Pip (not seated there): 404', s == 404, s)
# #532: the three board picture routes count 240 a minute per reader before any read, refused tries included (this one
# used to read the table and the seats first, so an outsider's tries were never counted)
ot, seen = ftok(to), []
for _ in range(245):
    seen.append(getpic(ot)[0])
    if seen[-1] == 429: break
check('…an outsider\'s tries count toward the 240 a minute too: 429 by the 241st (2 above)', seen[-1] == 429 and len(seen) <= 239 and set(seen[:-1]) == {404}, [len(seen), sorted(set(seen))])
req('POST', '/api/board/link/end', {'table': T}, td)
s, _ = req('GET', '/api/collections/boards/records/' + BID, tok=GT); check('a tablet whose link ended reads nothing any more', s in (401, 403, 404), s)

# a seat leaving
mem = req('GET', '/api/collections/memberships/records?filter=' + urllib.request.quote('character="%s"' % cb['id']), tok=_su())[1]['items'][0]
req('DELETE', '/api/collections/memberships/records/' + mem['id'], tok=_su())
left = [x['id'] for x in req('GET', '/api/collections/boards/records/' + BID, tok=td)[1].get('party', [])]
check('Corwin leaves the table: his seat leaves the summary (the DM\'s read)', left == [ca['id']], left)

# ── A Private sheet shows only its name (#369, Menno 26 Nov; it used to show everything, Menno 19 Nov) ────────────────
s, _ = req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'private'}, ta)
pv = {x['id']: x for x in req('GET', '/api/collections/boards/records/' + BID, tok=td)[1].get('party', [])}.get(ca['id'], {})
check('Pip goes Private: the board keeps only the seat\'s name for everyone, the DM too', s == 200 and pv.get('n') == 'Pip Mossbottom' and pv.get('priv') is True
      and not ({'hp', 'max', 'temp', 'cond', 'conc', 'pic', 'av', 'tm'} & set(pv)), pv)
s, r = hp({'delta': -2}); check('…the DM can\'t change a Private sheet\'s HP from the board (400)', s == 400 and 'Private' in json.dumps(r), [s, r])
s, r = req('POST', '/api/board/open', {'table': T}, td); check('…nor reads its AC', s == 200 and ca['id'] not in (r.get('acs') or {}), r.get('acs'))
s, _ = getpic(ftok(td)); check('…its portrait through the board: 404 for the DM', s == 404, s)
s, img = getpic(ftok(ta)); check('…while its owner still gets it', s == 200 and img[:2] == b'\xff\xd8', s)
s, _ = req('PATCH', '/api/collections/characters/records/' + ca['id'], {'visibility': 'party'}, ta)
check('shared again: the seat has its HP back', s == 200 and +({x['id']: x for x in req('GET', '/api/collections/boards/records/' + BID, tok=td)[1].get('party', [])}.get(ca['id'], {}).get('max') or 0) > 0)
sys.exit(0 if ok else 1)
