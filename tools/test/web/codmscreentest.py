# Server test of #419 (Menno, 27 Nov): the co-DM gets the table's DM screen, not the DM journal.
# Pins: the co-DM's table list carries the DM feed; the co-DM reads the DM feed (records API), saves the fight, sends
# the turn order and rolls as the DM; the DM sees each of those. The DM journal and the party log's pins answer the
# co-DM 403. A plain player and an outsider get none of it, and a co-DM the DM takes back loses all of it at once.
# Files: server/pb_hooks/table.pb.js (GET /api/tables, /api/roll, /api/tables/turns), foes.pb.js, handouts_utils.js
# dmOf, pb_migrations/1765050000_codm_dm_feed.js. The page side: tools/test/web/e2e-codmscreen.js.
# Run against a fresh local server: python3 tools/test/web/codmscreentest.py [URL], or bash tools/verify.sh codmscreentest
import json, random, sys, time, urllib.error, urllib.parse, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ADDR = '10.251.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))

def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', 'X-Forwarded-For': ADDR, **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    req('POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + json.dumps(got, default=str)[:300]))

sfx = '%04d' % random.randint(0, 9999)
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]
(td, idd), (tc, ic), (tp, ip), (to, io_) = [user('cs' + x + sfx) for x in ('d', 'c', 'p', 'o')]
cc, cp = mk(tc, ic, 900000003), mk(tp, ip, 900000002)
s, m = req('POST', '/api/tables', {'name': 'Co-DM night', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(tc, cc), (tp, cp)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, r = req('POST', '/api/tables/codm', {'table': T, 'character': cc['id']}, td); check('the DM names a co-DM', s == 200, [s, r])

tab = lambda tok: next((t for t in req('GET', '/api/tables', tok=tok)[1].get('tables', []) if t['id'] == T), {})
mine, theirs, dmt = tab(tc), tab(tp), tab(td)
check('co-DM: the table list says co-DM and carries the DM feed', mine.get('codm') is True and mine.get('dm') is False and mine.get('dm_feed') == dmt.get('dm_feed') != '', mine)
check('player: no DM feed in the table list', theirs.get('dm_feed') == '' and theirs.get('codm') is False, theirs)
DMF = dmt.get('dm_feed')
s, _ = req('GET', '/api/collections/roll_feeds/records/' + DMF, tok=tc); check('co-DM: reads the DM feed (records API)', s == 200, s)
s, _ = req('GET', '/api/collections/roll_feeds/records/' + DMF, tok=tp); check('player: can\'t read the DM feed (404)', s == 404, s)
s, _ = req('GET', '/api/collections/roll_feeds/records/' + DMF, tok=to); check('outsider: can\'t read the DM feed (404)', s == 404, s)

# the fight: the co-DM adds a goblin; the DM's screen reads it back
gob = {'types': {'gobx': {'id': 'gobx', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [], 'u': 1000}}, 'num': {'gobx': 1}, 'lair': False,
       'copies': [{'id': 'csgob1', 't': 'gobx', 'name': 'Goblin 1', 'max': 7, 'hp': 7}], 'init': {}}
s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': gob}, tc); check('co-DM: saves the fight', s == 200, [s, r])
s, r = req('GET', '/api/foes/fight?table=' + T, tok=td); check('…the DM gets the co-DM\'s goblin', s == 200 and any(c['id'] == 'csgob1' for c in (r.get('fight') or {}).get('copies', [])), r)
s, _ = req('POST', '/api/foes/fight', {'table': T, 'fight': gob}, tp); check('player: can\'t save the fight (404)', s == 404, s)

# the turn order: Next turn from the co-DM's screen
now = int(time.time() * 1000)
turns = lambda rnd: {'since': now - 60000, 'round': rnd, 'cur': 0, 'list': [{'n': 'Goblin 1', 't': 14}, {'n': 'Brin', 't': 9}]}
s, r = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(2)}, tc); check('co-DM: sends the turn order', s == 200, [s, r])
s, r = req('GET', '/api/collections/tables/records/' + T, tok=td); check('…the DM\'s table has round 2', s == 200 and (r.get('turns') or {}).get('round') == 2, r.get('turns') if isinstance(r, dict) else r)
s, _ = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(3)}, tp); check('player: can\'t send the turn order (404)', s == 404, s)

# dice: the co-DM rolls behind the screen as the DM; the DM feed has it, the table feed only a stub
s, r = req('POST', '/api/roll', {'table': T, 'dice': [{'n': 1, 's': 20}], 'label': 'Goblin 1 hides', 'to': 'dm'}, tc)
check('co-DM: rolls behind the screen (shared)', s == 200 and r.get('shared') is True, [s, r])
rid = r.get('id') if isinstance(r, dict) else ''
s, f = req('GET', '/api/collections/roll_feeds/records/' + DMF, tok=td); check('…in full on the DM feed', any(x.get('id') == rid and x.get('l') == 'Goblin 1 hides' for x in (f.get('rolls') or [])), f)
s, f = req('GET', '/api/collections/roll_feeds/records/' + dmt.get('feed'), tok=tp); check('…a stub on the table feed, without its label', any(x.get('id') == rid and not x.get('l') for x in (f.get('rolls') or [])), f)
s, _ = req('POST', '/api/roll', {'table': T, 'dice': [{'n': 1, 's': 20}], 'to': 'dm'}, tp); check('player: can\'t roll as the DM (404)', s == 404, s)

# the DM journal stays the DM's own
s, r = req('POST', '/api/journal', {'table': T, 'op': 'add', 'text': 'The goblins serve the hag.'}, td); check('the DM writes in the journal', s == 200, [s, r])
for body, what in [({'op': 'list'}, 'read the journal'), ({'op': 'add', 'text': 'Mine now'}, 'write in the journal')]:
    s, r = req('POST', '/api/journal', dict({'table': T}, **body), tc); check('co-DM: can\'t %s (403)' % what, s == 403 and 'hag' not in json.dumps(r), [s, r])
s, _ = req('POST', '/api/journal/party', {'table': T, 'id': 'x' * 15, 'op': 'pin', 'pinned': True}, tc); check('co-DM: can\'t pin in the party log (403)', s == 403, s)
s, r = req('GET', '/api/collections/dm_journal/records', tok=tc); check('co-DM: the journal records aren\'t readable', s in (403, 404) or not (r or {}).get('items'), [s, r])
s, _ = req('POST', '/api/journal', {'table': T, 'op': 'list'}, tp); check('player: the journal is a 404', s == 404, s)
s, r = req('POST', '/api/journal', {'table': T, 'op': 'list'}, td); check('the DM still reads it', s == 200 and len(r.get('items', [])) == 1, [s, r])

# everything else stays the DM's
for path, body in [('/api/tables/kick', {'table': T, 'character': cp['id']}), ('/api/tables/code', {'table': T}), ('/api/tables/delete', {'table': T})]:
    s, _ = req('POST', path, body, tc); check('co-DM: %s refused' % path, s in (400, 403, 404), s)

# the DM takes the co-DM back: all of it goes at once
req('POST', '/api/tables/codm', {'table': T, 'character': ''}, td)
s, _ = req('GET', '/api/collections/roll_feeds/records/' + DMF, tok=tc); check('ex-co-DM: the DM feed is a 404', s == 404, s)
s, _ = req('POST', '/api/tables/turns', {'table': T, 'turns': turns(4)}, tc); check('ex-co-DM: the turn order is a 404', s == 404, s)
s, _ = req('POST', '/api/roll', {'table': T, 'dice': [{'n': 1, 's': 20}]}, tc); check('ex-co-DM: no rolls as the DM', s == 404, s)
s, _ = req('POST', '/api/journal', {'table': T, 'op': 'list'}, tc); check('ex-co-DM: the journal is a plain 404', s == 404, s)
check('ex-co-DM: the table list has no DM feed', tab(tc).get('dm_feed') == '', tab(tc))
sys.exit(0 if ok else 1)
