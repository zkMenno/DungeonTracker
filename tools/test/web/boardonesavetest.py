# Server test of #302: ending concentration on the sheet reaches a board as ONE update. One tracker save (play) used
# to write the board twice, the party summary (board.pb.js, partyToBoard) and the spell area's end
# (board_fx_hooks.pb.js), so a DM's board could hear "the Fog Cloud went" while its caster still showed as
# concentrating, and said "Fog Cloud ended" without "(concentration)" (web/board-fx.js noticeEnded; e2e-boardfx's
# check failed 2 runs in 5 with #277's fix on top). Now partyToBoard ends the spell areas in the same board save.
# Listens to the board live, as a DM's board does (PocketBase realtime, GET /api/realtime), and checks the first
# update after the save already has both: the fog gone and the caster no longer concentrating.
# Run against a fresh local server only: python3 tools/test/web/boardonesavetest.py [server URL], or
#   bash tools/verify.sh boardonesavetest
import os, json, queue, sys, threading, uuid, urllib.error, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, req, check, all_ok, _su   # the shared test helpers (#534)
import _http
RUN = uuid.uuid4().hex[:5]

SU = _su()
def user(n): return _http.user('os' + n + RUN)   # the shared helper, with this test's own names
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

print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
