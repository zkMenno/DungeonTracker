# Server test of the board's server savings (#329; found by tools/test/stress-mix.py boardcost, #265):
#   1. opening a board writes nothing when no seat changed (POST /api/board/open; board_hooks.js partyToBoard: stored
#      JSON comes back with its keys sorted, so the old "nothing changed" check never matched and every open wrote the
#      board and sent it to every screen at the table). The same for a DM's fight save that changes nothing players see
#      (foesToBoard).
#   2. the shared undo and redo lists stay on the server: no read of the board and no realtime event carries them, only
#      their summary hist {u, r, lu, lr} (pb_migrations/1764600000_board_hist.js), kept right through moves, undo and
#      redo; the routes still undo and redo from the full lists.
#   3. an HP change fills its seat from facts kept per character (board_hooks.js sheetFacts) instead of parsing the
#      sheet: the seat still follows a new tracker, and a new sync is taken in at once.
# Characters: the invented D&D Beyond sheets (tools/test/fixtures/ddb), stored through the sheet's own compact().
# Run: python3 tools/test/web/boardsavetest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import http.client, json, os, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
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

COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/'+process.argv[2]+'.json','utf8'));const c=m.compact(j.data||j);c.syncedAt=process.argv[3];process.stdout.write(JSON.stringify(c));'''
def data_of(ddb, stamp): return json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, str(ddb), str(stamp)]))
STAMP, STAMP2 = '2026-11-24T10:00:00.000Z', '2026-11-24T12:00:00.000Z'
def mk(tok, owner, ddb):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': data_of(ddb, STAMP), 'visibility': 'party'}, tok); assert s == 200, (s, c)   # Party: a Private seat shows only its name since #369
    s, p = req('POST', '/api/collections/play/records', {'character': c['id'], 'state': {'stamp': STAMP, 'hp': 30, 'temp': 0}}, tok); assert s == 200, (s, p)
    return c, p

# the board page's live connection: PB_CONNECT, then a subscription; every event's data kept
class Live:
    def __init__(s, tok, subs):
        s.events, s.ready = [], threading.Event()
        u = urllib.parse.urlparse(B); s.c = http.client.HTTPConnection(u.hostname, u.port, timeout=30)
        s.c.request('GET', '/api/realtime', headers={'Accept': 'text/event-stream'}); s.r = s.c.getresponse()
        threading.Thread(target=s.read, args=(tok, subs), daemon=True).start()
        s.ready.wait(10)
    def read(s, tok, subs):
        ev = data = None
        try:
            for raw in s.r:
                line = raw.decode(errors='replace').rstrip('\r\n')
                if line.startswith('event:'): ev = line[6:].strip()
                elif line.startswith('data:'): data = line[5:].strip()
                elif line == '' and ev:
                    if ev == 'PB_CONNECT':
                        req('POST', '/api/realtime', {'clientId': json.loads(data)['clientId'], 'subscriptions': subs}, tok); s.ready.set()
                    else: s.events.append((ev, json.loads(data)))
                    ev = data = None
        except Exception: pass
    def wait(s, n, t=5):
        end = time.time() + t
        while len(s.events) < n and time.time() < end: time.sleep(.05)
        return s.events[n - 1] if len(s.events) >= n else None

(td, idd), (ta, ia), (tb, ib) = user('bsvd'), user('bsva'), user('bsvb')
(ca, pa), (cb, pb) = mk(ta, ia, 900000002), mk(tb, ib, 900000001)
s, m = req('POST', '/api/tables', {'name': 'Savings', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
GOB = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}]}
fight = lambda hp: {'types': {'gob1': GOB}, 'copies': [{'id': 'g1aa', 't': 'gob1', 'name': 'Goblin 1', 'max': 7, 'hp': hp}], 'num': {'gob1': 1}, 'init': {}}
FIGHT = fight(7)
req('POST', '/api/foes/fight', {'table': T, 'fight': FIGHT}, td)
s, o = req('POST', '/api/board/open', {'table': T}, td); BID = o['board']['id']
req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': ca['id'], 'x': 1, 'y': 1}, {'k': 'c', 'id': cb['id'], 'x': 3, 'y': 1}]}, td)
raw = lambda: req('GET', '/api/collections/boards/records/' + BID, tok=_su())[1]   # the superuser sees every field
seat = lambda b, c: next((x for x in b.get('party') or [] if x['id'] == c['id']), {})

# ── 1. An open that changes nothing writes nothing ─────────────────────────────────────────────────
b0 = raw(); req('POST', '/api/board/open', {'table': T}, ta); req('POST', '/api/board/open', {'table': T}, tb); b1 = raw()
check('two players open the board: the record isn\'t written (same updated, same party)', b1['updated'] == b0['updated'] and b1['party'] == b0['party'], [b0['updated'], b1['updated']])
check('…and the open still answers the board with both seats', len(o['board']['party']) == 2 and req('POST', '/api/board/open', {'table': T}, ta)[1]['board']['party'][0]['hp'] > 0)
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': fight(6)}, td)   # 7 → 6 HP: players see no change
check('a DM\'s fight save that changes nothing players see doesn\'t write the board either', s == 200 and raw()['updated'] == b1['updated'], s)
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': fight(0)}, td)   # down: players see that
check('…one they see (the goblin goes down) does', s == 200 and raw()['updated'] != b1['updated'] and any(f.get('d') for f in raw()['foes']), raw()['foes'])

# ── 2. The history stays on the server ───────────────────────────────────────────────────────────
live = Live(tb, ['boards/' + BID])
s, r = req('POST', '/api/board/move', {'table': T, 'id': ca['id'], 'x': 2, 'y': 2}, ta)
ev = live.wait(1)
check('a move reaches the other screen live', s == 200 and ev is not None and ev[1]['record']['tokens'], [s, ev and ev[0]])
check('…without the undo and redo lists', ev is not None and 'undo' not in ev[1]['record'] and 'redo' not in ev[1]['record'], ev and sorted(ev[1]['record']))
h = (ev[1]['record'].get('hist') or {}) if ev else {}
check('…but with their summary: one entry to undo, none to redo, the last one Pip\'s move by its player', h.get('u') == 1 and h.get('r') == 0 and (h.get('lu') or {}).get('id') == ca['id'] and (h.get('lu') or {}).get('by') == ia and h.get('lr') is None, h)
s, rec = req('GET', '/api/collections/boards/records/' + BID, tok=ta)
check('a player reading the board record gets no lists either (hist only)', s == 200 and 'undo' not in rec and 'redo' not in rec and rec.get('hist', {}).get('u') == 1, sorted(rec) if isinstance(rec, dict) else rec)
check('…nor does a list of boards', 'undo' not in (req('GET', '/api/collections/boards/records?filter=' + urllib.parse.quote('id="%s"' % BID), tok=ta)[1]['items'] or [{}])[0])
check('the superuser still sees the full lists (the server keeps them)', len(raw().get('undo') or []) == 1)
req('POST', '/api/board/move', {'table': T, 'id': cb['id'], 'x': 4, 'y': 4}, tb)
s, r = req('POST', '/api/board/undo', {'table': T}, ta); ev = live.wait(3)
h = (ev[1]['record'].get('hist') or {}) if ev else {}
check('Pip\'s player undoes Corwin\'s move: done, Corwin back at 3,1', s == 200 and r['done']['id'] == cb['id'] and next(t for t in r['board']['tokens'] if t['id'] == cb['id'])['x'] == 3, r)
check('…the other screen hears it: 1 to undo, 1 to redo, the redo entry Corwin\'s move by its player', h.get('u') == 1 and h.get('r') == 1 and (h.get('lr') or {}).get('id') == cb['id'] and (h.get('lr') or {}).get('by') == ib, h)
check('…and the route\'s own answer carries the same summary (so a screen compares like with like)', (r['board'].get('hist') or {}).get('r') == 1 and r['board'].get('canRedo') is True, r['board'].get('hist'))
s, r = req('POST', '/api/board/redo', {'table': T}, tb); ev = live.wait(4); h = (ev[1]['record'].get('hist') or {}) if ev else {}
check('Corwin\'s player redoes it (on the server\'s lists): back at 4,4, 2 to undo, 0 to redo', s == 200 and next(t for t in r['board']['tokens'] if t['id'] == cb['id'])['x'] == 4 and h.get('u') == 2 and h.get('r') == 0 and (h.get('lu') or {}).get('id') == cb['id'], [s, h])
s, r = req('POST', '/api/board/undo', {'table': T}, td); s2, r2 = req('POST', '/api/board/undo', {'table': T}, td); s3, r3 = req('POST', '/api/board/undo', {'table': T}, td)
check('the DM undoes both moves, then there\'s nothing left (hist empty)', s == 200 and s2 == 200 and raw()['hist']['u'] == 0 and raw()['hist']['r'] == 2 and (s3 != 200 or not r3.get('done')), [s, s2, s3, raw()['hist']])

# ── 3. HP changes fill the seat without parsing the sheet; a new sync is taken in ─────────────────────
s, _ = req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': {'stamp': STAMP, 'hp': 12, 'temp': 3}}, ta)
st = seat(raw(), ca); check('Pip\'s player saves 12 HP and 3 temporary on the sheet: the seat says so', s == 200 and st.get('hp') == 12 and st.get('temp') == 3, st)
max0 = st.get('max')
s, r = req('POST', '/api/board/hp', {'table': T, 'character': ca['id'], 'delta': -5}, td)
check('the DM takes 5 from the board (temporary first: 12 HP, 0 temp… 10): the answer and the seat agree', s == 200 and r['hp'] == 10 and r['max'] == max0 and seat(raw(), ca).get('hp') == 10, [s, r, seat(raw(), ca)])
d2 = data_of(900000002, STAMP2)
s, _ = req('PATCH', '/api/collections/characters/records/' + ca['id'], {'data': d2}, ta)
st = seat(raw(), ca)
check('a new sync (a later sync time) shows on the seat at once: the kept facts are worked out again', s == 200 and st.get('st') == STAMP2 and st.get('max') == max0, st)
check('…and the tracker from before that sync no longer counts (the sheet\'s own HP)', st.get('hp') != 10 or st.get('temp') == 0, st)
s, r = req('POST', '/api/board/hp', {'table': T, 'character': ca['id'], 'delta': -1}, td)
check('…so the DM\'s HP change waits for the sheet to be opened (as before)', s == 400, [s, r])
s, _ = req('PATCH', '/api/collections/play/records/' + pa['id'], {'state': {'stamp': STAMP2, 'hp': 20, 'temp': 0}}, ta)
s, r = req('POST', '/api/board/hp', {'table': T, 'character': ca['id'], 'delta': -2}, td)
check('once the sheet is opened on the new sync, the DM\'s change goes again (20 → 18) and the seat follows', s == 200 and r['hp'] == 18 and seat(raw(), ca).get('hp') == 18, [s, r, seat(raw(), ca)])

sys.exit(0 if ok else 1)
