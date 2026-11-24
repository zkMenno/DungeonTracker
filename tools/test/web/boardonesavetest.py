# Server test of #302: ending concentration on the sheet reaches a board as ONE update. One tracker save (play) used
# to write the board twice, the party summary (board.pb.js, partyToBoard) and the spell area's end
# (board_fx_hooks.pb.js), so a DM's board could hear "the Fog Cloud went" while its caster still showed as
# concentrating, and said "Fog Cloud ended" without "(concentration)" (web/board-fx.js noticeEnded; e2e-boardfx's
# check failed 2 runs in 5 with #277's fix on top). Now partyToBoard ends the spell areas in the same board save.
# Listens to the board live, as a DM's board does (PocketBase realtime, GET /api/realtime), and checks the first
# update after the save already has both: the fog gone and the caster no longer concentrating.
# Run against a fresh local server only: python3 tools/test/web/boardonesavetest.py [server URL], or
#   bash tools/verify.sh boardonesavetest
import json, queue, sys, threading, time, uuid, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
RUN = uuid.uuid4().hex[:5]

def req(method, path, body=None, tok=None):
    h = {'content-type': 'application/json', **({'Authorization': tok} if tok else {})}
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f: s, b = f.status, f.read()
    except urllib.error.HTTPError as e: s, b = e.code, e.read()
    try: return s, json.loads(b or b'null')
    except ValueError: return s, b
SU = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
def user(n):   # made by the test superuser, never by sign-up (REVIEW.md R11)
    n = 'os' + n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, SU)
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:400]))
mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'party'}, tok)[1]

# The board's live updates, as the DM's board gets them: every event lands in a queue
class Live:
    def __init__(self, tok, topic):
        self.q, self.tok, self.topic, self.cid = queue.Queue(), tok, topic, queue.Queue()
        threading.Thread(target=self.run, daemon=True).start()
        cid = self.cid.get(timeout=10)
        s, _ = req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': [topic]}, tok)
        assert s == 204, s
    def run(self):
        r = urllib.request.urlopen(urllib.request.Request(B + '/api/realtime', headers={'Accept': 'text/event-stream'}), timeout=120)
        ev, data = '', ''
        for raw in r:
            line = raw.decode().rstrip('\n').rstrip('\r')
            if line.startswith('event:'): ev = line[6:].strip()
            elif line.startswith('data:'): data += line[5:].strip()
            elif line == '':
                if ev == 'PB_CONNECT': self.cid.put(json.loads(data)['clientId'])
                elif ev == self.topic: self.q.put(json.loads(data).get('record') or {})
                ev, data = '', ''
    def next(self, secs=5):
        try: return self.q.get(timeout=secs)
        except queue.Empty: return None
    def drain(self):   # take what's arrived until the board has been quiet for a moment (setup only)
        while self.next(0.7) is not None: pass

(td, idd), (ta, ia) = user('dm'), user('pa')
A = mk(ta, ia, 900000001)['id']
s, m = req('POST', '/api/tables', {'name': 'One save', 'dm': True}, td); T = m['table']['id']
req('POST', '/api/tables/join', {'code': m['code'], 'character': A}, ta)
BID = req('POST', '/api/board/open', {'table': T}, td)[1]['board']['id']
req('POST', '/api/board/layout', {'table': T, 'place': [{'k': 'c', 'id': A, 'x': 5, 'y': 5}]}, td)
P = '/api/collections/play/records'
PID = req('POST', P, {'character': A, 'state': {'hp': 0, 'temp': 3, 'conc': 'Fog Cloud'}}, ta)[1]['id']
FOG = {'sp': 'Fog Cloud', 'by': A, 'sh': 'sphere', 'a': 4, 'x': 10, 'y': 10, 'conc': True, 'ob': True}
seat = lambda rec: ([x for x in (rec.get('party') or []) if x.get('id') == A] or [{}])[0]
rounds, bad = 5, []
live = Live(td, 'boards/' + BID)
for n in range(rounds):
    s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': FOG}, ta)
    if n == 0: check('setup: Pip concentrates on Fog Cloud, placed on the board', s == 200 and len(r['board']['fx']) == 1 and seat(r['board']).get('conc') == 'Fog Cloud', r)
    live.drain()
    req('PATCH', P + '/' + PID, {'state': {'hp': 0, 'temp': 3, 'conc': None}}, ta)   # concentration ends on the sheet
    first = live.next()
    if not (first and first.get('fx') == [] and seat(first).get('conc') is None): bad.append({'fx': (first or {}).get('fx'), 'conc': seat(first or {}).get('conc')})
    live.drain()
    req('PATCH', P + '/' + PID, {'state': {'hp': 0, 'temp': 3, 'conc': 'Fog Cloud'}}, ta)   # and starts again, for the next round
check('ending concentration reaches the DM\'s board as one update: the fog gone and Pip no longer concentrating, together (%d rounds)' % rounds,
      not bad, bad)
live.drain()
s, r = req('POST', '/api/board/fx', {'table': T, 'op': 'place', 'fx': dict(FOG, sp='Silence', conc=False)}, ta); live.drain()
req('PATCH', P + '/' + PID, {'state': {'hp': 0, 'temp': 9, 'conc': 'Fog Cloud'}}, ta)
first = live.next()
check('a tracker save that changes only HP: one update, the party summary only (the spell areas stay)',
      first is not None and seat(first).get('temp') == 9 and [f['sp'] for f in first.get('fx') or []] == ['Silence'] and live.next(1) is None, first)

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
