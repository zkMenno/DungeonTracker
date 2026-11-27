# Server test of a just-added character's sheet data reaching its seat (#362; server/pb_hooks/ddb.pb.js claim routes and
# the character update hook, ddb_utils.js charSet, board_hooks.js seatOf).
# Why: in a test run Pip's record kept `data: {}` after the sheet had shown and saved, so the board and the DM screen's
# Overview showed "1 of 1 HP" with no AC until the sheet was saved again. The cause: a new character in a campaign opens
# with the "Verify to join" card, which asks POST /api/claim/{id} for a code at the same moment the sheet's first open
# saves its data. The claim route read the whole record (data still {}), and saved it whole, so a data save landing in
# between was put back to {}. The same shape was in the claim check, the campaign refresh, the access re-check and the
# admin's unshare; and the other way round, the data save (which reads D&D Beyond first) could put back a claim code,
# a proof or a sharing change made meanwhile. Pinned here:
#   • the first save and the claim request sent together, many times over: the data always stays (failed before)
#   • the claim code handed out in that race is the one stored (the data save keeps it)
#   • a seat whose sheet holds no data yet is left off the board's party (never "1 of 1 HP"), and shows with its real
#     HP, max HP and AC as soon as the data arrives; the DM's board open carries that AC
# Characters: the invented D&D Beyond sheets (tools/test/fixtures/ddb), Pip (900000002, in a campaign) made into stored
# data by the sheet's own compact() (src/engine/01-model.js, through node).
# Run: python3 tools/test/web/seatdatatest.py [server URL] (default http://127.0.0.1:8090), or via tools/verify.sh.
import json, os, subprocess, sys, threading, time, urllib.error, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
RUN = str(int(time.time() * 1000))[-9:]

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
def user(n):   # made as the test superuser, never by sign-up (REVIEW.md R11)
    n = n + RUN
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
ok = True
def check(name, cond, got=None):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ')+name+('' if cond or got is None else '  → '+json.dumps(got, default=str)[:300]))

COMPACT = r'''const fs=require('fs'),r=process.argv[1];const m=new Function('PACK','CLASS_MODULES','DATA_V',fs.readFileSync(r+'/src/engine/01-model.js','utf8')+'\nreturn {compact};')({},undefined,0);
const j=JSON.parse(fs.readFileSync(r+'/tools/test/fixtures/ddb/'+process.argv[2]+'.json','utf8'));const c=m.compact(j.data||j);c.syncedAt=process.argv[3];process.stdout.write(JSON.stringify(c));'''
STAMP = '2026-11-25T10:00:00.000Z'
PIP = json.loads(subprocess.check_output(['node', '-e', COMPACT, ROOT, '900000002', STAMP]))
rec = lambda cid: req('GET', '/api/collections/characters/records/' + cid, tok=_su())[1]

# ── 1. The race: the first open's data save and the "Verify to join" card's code request, together ─────────────────
ROUNDS, lost, codes_lost = 20, [], []
for i in range(ROUNDS):
    tok, uid = user('sd%d-' % i)
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': uid, 'data': {}, 'visibility': 'private'}, tok)
    assert s == 200, (s, c)
    out = {}
    def save(): out['save'] = req('PATCH', '/api/collections/characters/records/' + c['id'], {'data': PIP}, tok)[0]
    # the code request a moment after the save started (0 to 38 ms): the two meet at every point of the save
    def claim(): time.sleep((i % 20) * 0.002); out['claim'] = req('POST', '/api/claim/' + c['id'], {}, tok)
    ts = [threading.Thread(target=save), threading.Thread(target=claim)]
    for t in ts: t.start()
    for t in ts: t.join()
    r = rec(c['id'])
    if out.get('save') != 200 or not (r.get('data') or {}).get('name'): lost.append([i, out.get('save'), (r.get('data') or {}).get('name')])
    cs, cj = out.get('claim', (0, {}))
    if cs != 200 or r.get('claim_code') != (cj or {}).get('code'): codes_lost.append([i, cs, cj, r.get('claim_code')])
check('the first save and the code request sent together, %d times: the sheet data always stays on the server' % ROUNDS, not lost, lost)
check('…and the code the card shows is the one stored (the data save doesn\'t put back an older record)', not codes_lost, codes_lost)

# ── 2. A seat whose record has no sheet data yet ───────────────────────────────────────────────────────────────────
(td, _), (ta, ia), (tb, ib) = user('sdd'), user('sda'), user('sdb')
s, ca = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': ia, 'data': {}, 'visibility': 'party'}, ta)   # Party: a Private seat shows only its name since #369
s2, cb = req('POST', '/api/collections/characters/records', {'ddb_id': 900000002, 'owner': ib, 'data': PIP, 'visibility': 'party'}, tb)
assert s == 200 and s2 == 200, (s, ca, s2, cb)
s, m = req('POST', '/api/tables', {'name': 'Seat data', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]:
    s, j = req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok); assert s == 200, (s, j)
s, r = req('POST', '/api/board/open', {'table': T}, td)
party = {x['id']: x for x in ((r.get('board') or {}).get('party') or [])} if s == 200 else {}
ref = party.get(cb['id']) or {}
check('the reference seat (data from the start) shows its real numbers: max HP 45, current 34', ref.get('max') == 45 and ref.get('hp') == 34, ref)
check('a seat whose record has no sheet data yet is left off the party: never "1 of 1 HP"', ca['id'] not in party, party.get(ca['id']))
ac = (r.get('acs') or {}).get(cb['id'])
check('…and has no AC in the DM\'s open, while the reference has one', isinstance(ac, int) and ac > 0 and ca['id'] not in (r.get('acs') or {}), r.get('acs'))
s, _ = req('PATCH', '/api/collections/characters/records/' + ca['id'], {'data': PIP}, ta)
s, r = req('POST', '/api/board/open', {'table': T}, td)
seat = next((x for x in ((r.get('board') or {}).get('party') or []) if x['id'] == ca['id']), None) if s == 200 else None
check('once its data arrives the seat shows with the real HP (34 of 45, as the reference)', seat and seat['max'] == 45 and seat['hp'] == 34, seat)
check('…and the DM\'s open carries the same AC as the reference', (r.get('acs') or {}).get(ca['id']) == ac, r.get('acs'))

print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
