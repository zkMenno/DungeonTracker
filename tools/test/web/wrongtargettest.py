# Server test of a wrong target changed (#1216; server/pb_hooks/table.pb.js /target and /land, table_utils.js atk…).
# Why: an attack's target can change once, and only before its damage has landed (Menno, 30 Dec 2026). So this pins:
#   • the same enemy again gives the same answer; another one moves the attack, HIT or MISS decided again; a third is refused
#   • after damage has landed (0 too) the target stays; an enemy that is hidden, down or unknown is refused in the same
#     words and doesn't use the change up; another player can't change it; no answer holds an AC
#   • the attack's row says what it was first aimed at, in the DM's feed too; without the row no change
#   • requests at the same moment (aim and damage, change and land, change and reroll): the damage is on one enemy, once
#   • damage "of" a damage roll counts when the aim comes later (a sheet from before #1216 sends riders so)
# Uses eight code tables with one player each (wt0… and their DMs), for the 15 shared rolls a minute of each player.
# Run: python3 tools/test/web/wrongtargettest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh wrongtargettest.
import os, json, sys, threading, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import B, check, all_ok   # the shared test helpers (#534)

def req(method, path, body=None, tok=None):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    for _ in range(3):   # the roll limit (20 in 10 s per account) is the server's rule, not a flake: wait it out
        try:
            with urllib.request.urlopen(r) as f: return f.status, json.loads(f.read() or 'null')
        except urllib.error.HTTPError as e:
            s, b = e.code, json.loads(e.read() or 'null')
            if s != 429 or path.startswith('/api/collections'): return s, b
            time.sleep(10.5)
    return s, b
def _su(_c={}):
    if 'tok' not in _c: _c['tok'] = req('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    return _c['tok']
def user(n):
    req('POST', '/api/collections/users/records', {'email': n+'@example.test', 'password': 'Passw0rd-'+n, 'passwordConfirm': 'Passw0rd-'+n}, _su())
    s, d = req('POST', '/api/collections/users/auth-with-password', {'identity': n+'@example.test', 'password': 'Passw0rd-'+n}); return d['token'], d['record']['id']
# no answer to a player may name the enemy's AC or HP
def secret_free(x):
    t = json.dumps(x)
    return '"ac"' not in t and '"hp"' not in t and '"max"' not in t

mk = lambda tok, owner, ddb: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': {'id': ddb}, 'visibility': 'private'}, tok)[1]

gob = lambda i, ac: {'id': i, 'name': i, 'ac': ac, 'hp': 50, 'ib': 0, 'atk': [], 'u': 1000}
COPIES = [('cp01', 'low1', 'Goblin 1'), ('cp02', 'high1', 'Knight'), ('cp03', 'low1', 'Goblin 3')]   # AC 5 and AC 18
class Seat:
    def __init__(self, n):
        self.dm, _ = user('wtdm%d' % n); self.tok, me = user('wt%d' % n); self.c = mk(self.tok, me, 900000001 + n % 3)['id']
        t = req('POST', '/api/tables', {'name': 'Wrong target', 'dm': True}, self.dm)[1]; self.T = t['table']['id']
        req('POST', '/api/tables/join', {'code': t['code'], 'character': self.c}, self.tok); self.fight()
        self.feeds = [f['id'] for f in req('GET', '/api/collections/roll_feeds/records?filter=' + urllib.parse.quote('table="%s"' % self.T), tok=_su())[1]['items']]
    def fight(self, **ch):   # ch: {copy id: its other fields}
        cs = [dict({'id': i, 't': t, 'name': n, 'max': 500, 'hp': 500}, **ch.get(i, {})) for i, t, n in COPIES]
        return req('POST', '/api/foes/fight', {'table': self.T, 'fight': {'types': {'low1': gob('low1', 5), 'high1': gob('high1', 18)}, 'copies': cs, 'num': {}, 'init': {}}}, self.dm)
    def lost(self): return {c['id']: 500 - c['hp'] for c in req('GET', '/api/foes/fight?table=' + self.T, tok=self.dm)[1]['fight']['copies']}
    def roll(self, v, **kw): return req('POST', '/api/roll', dict({'table': self.T, 'character': self.c, 'dice': [{'n': 1, 's': 20}], 'mod': 0, 'kind': 'attack', 'to': 'table', 'label': 'Longsword', 'own': {'vals': [[v]]}}, **kw), self.tok)[1]
    def dmg(self, of, v): return self.roll(v, kind='damage', dice=[{'n': 1, 's': 12}], of=of, label='Damage')
    def aim(self, a, t, tok=None, c=None, change=True): return req('POST', '/api/roll/%s/target' % a, {'table': self.T, 'character': c or self.c, 'target': t, 'change': change}, tok or self.tok)
    def land(self, a, n, q=None): return req('POST', '/api/roll/%s/land' % a, dict({'table': self.T, 'character': self.c, 'dmg': n}, **({'n': q} if q else {})), self.tok)
    def rows(self): return [x for f in self.feeds for x in (req('GET', '/api/collections/roll_feeds/records/' + f, tok=_su())[1].get('rolls') or [])]
    def row(self, i): return next((x for x in self.rows() if x.get('id') == i and not x.get('h')), None)
P = [Seat(n) for n in range(8)]; A, H, F = P[0], P[1], P[2]
def both(*fns):   # at the same moment; their answers in order
    out = [None] * len(fns); go = threading.Barrier(len(fns))
    def run(i): go.wait(); out[i] = fns[i]()
    ts = [threading.Thread(target=run, args=(i,)) for i in range(len(fns))]; [t.start() for t in ts]; [t.join() for t in ts]; return out

# ── One change, before the damage lands ────────────────────────────────────────────────────────────────
a = A.roll(12)['id']; s, r = A.aim(a, 'cp01'); check('12 hits Goblin 1 (AC 5)', s == 200 and r == {'hit': True, 'tn': 'Goblin 1', 'tg': 'cp01'}, r)
s, r = A.aim(a, 'cp01'); check('the same enemy again: the same answer', s == 200 and r == {'hit': True, 'tn': 'Goblin 1', 'tg': 'cp01'}, r)
s, r = A.aim(a, 'cp02', change=False); check('a first aim at another enemy that comes in late changes nothing: the answer is the target it has', s == 200 and r == {'hit': True, 'tn': 'Goblin 1', 'tg': 'cp01'}, r)
s, r1 = A.aim(a, 'zz99'); A.fight(cp02={'vis': 'h'}); s2, r2 = A.aim(a, 'cp02'); A.fight(cp02={'hp': 0}); s3, r3 = A.aim(a, 'cp02'); A.fight()
check('an unknown, a hidden and a downed enemy: refused in the same words', (s, s2, s3) == (400, 400, 400) and r1.get('message') == r2.get('message') == r3.get('message'), [r1, r2, r3])
s, r = A.aim(a, 'cp02', P[3].tok, P[3].c); check('another player can\'t change it', s in (400, 404), r)
s, r = A.aim(a, 'cp02'); check('none of that used the change up: moved to the Knight, a miss, and no AC in the answer', s == 200 and r == {'hit': False, 'tn': 'Knight', 'tg': 'cp02', 'moved': True}, r)
e = A.row(a); check('…the row says what it was first aimed at', e['l'] == 'Longsword (first aimed at Goblin 1: HIT)' and e['tg'] == 'cp02' and e['tn'] == 'Knight' and e['hit'] is False and secret_free(e), e)
s, r = A.aim(a, 'cp02'); check('the new enemy again: the same answer', s == 200 and r == {'hit': False, 'tn': 'Knight', 'tg': 'cp02', 'moved': True}, r)
s, r = A.aim(a, 'cp03'); check('a second change is refused', s == 400, r)
s, r = A.aim(a, 'cp01'); check('…back to the first too', s == 400, r)
a = A.roll(12)['id']; d = A.dmg(a, 7)['id']; s, r = A.aim(a, 'cp02'); check('damage rolled first, then aimed at the Knight: a miss', s == 200 and r['hit'] is False, r)
s, r = A.aim(a, 'cp01'); check('…changed to Goblin 1: a hit', s == 200 and r['hit'] is True, r)
e = A.row(d); check('…the damage roll\'s row names Goblin 1 too', e['tn'] == 'Goblin 1' and e['tg'] == 'cp01', e)
s, r = A.land(a, 7); check('…its 7 land on Goblin 1 only', s == 200 and A.lost() == {'cp01': 7, 'cp02': 0, 'cp03': 0}, A.lost())
a = A.roll(12)['id']; A.aim(a, 'cp01'); A.dmg(a, 4); A.land(a, 0); s, r = A.aim(a, 'cp03'); check('once damage has landed (0 too) the target stays', s == 400, r)

a = A.roll(12)['id']; A.aim(a, 'cp03'); A.dmg(a, 5); A.dmg(a, 4); b4 = A.lost()['cp03']
s, r = A.land(a, 9, 2); check('landing number 2 (9): it lands, and says on whom', s == 200 and r == {'dealt': 9, 'tn': 'Goblin 3'} and A.lost()['cp03'] == b4 + 9, r)
s, r = A.land(a, 5, 1); check('…number 1 (5) comes in later: nothing is undone', s == 200 and r == {'dealt': 9, 'tn': 'Goblin 3'} and A.lost()['cp03'] == b4 + 9, [r, A.lost()])

a = P[4].roll(12)['id']; [P[4].dmg(a, 2) for _ in range(7)]; P[4].aim(a, 'cp03'); b4 = P[4].lost()['cp03']
s, r = P[4].land(a, 14, 1); check('seven damage rolls of 2: the six that count land, and it says 12', s == 200 and r['dealt'] == 12 and P[4].lost()['cp03'] == b4 + 12, r)
P[4].fight()

# ── The hidden and the fogged landing; a roll to the DM; old rows; riders of a damage roll ──────────────
a = H.roll(12)['id']; H.aim(a, 'cp01'); H.dmg(a, 6); H.fight(cp01={'vis': 'h'}); s, r = H.land(a, 6)
s2, r2 = H.aim(a, 'cp03'); s3, r3 = H.land(a, 6); check('a landing refused because the enemy is hidden doesn\'t count: the target can change, and the 6 land there', s in (400, 404) and s2 == 200 and s3 == 200 and H.lost() == {'cp01': 0, 'cp02': 0, 'cp03': 6}, [r, r2, r3, H.lost()])
H.fight(); a = H.roll(12, to='dm')['id']; H.aim(a, 'cp01'); H.aim(a, 'cp02'); e = H.row(a); check('a roll to the DM: the DM\'s row keeps the first aim', 'first aimed at Goblin 1: HIT' in e['l'], e)
stub = [x for x in H.rows() if x.get('h')]; check('…and the table\'s stub says nothing of it', 'Goblin' not in json.dumps(stub) and 'Knight' not in json.dumps(stub), stub)
a = H.roll(12)['id']; d = H.dmg(a, 5)['id']; H.dmg(d, 6); H.aim(a, 'cp03'); s, r = H.land(a, 11); check('a rider "of" the damage roll counts when the aim comes later', s == 200, r)
H.dmg(d, 3); s, r = H.land(a, 14); check('…and one rolled after the aim', s == 200, r)
a = H.roll(12)['id']; H.aim(a, 'cp01')
for f in H.feeds: req('PATCH', '/api/collections/roll_feeds/records/' + f, {'rolls': []}, _su())
s, r = H.aim(a, 'cp02'); check('the feed no longer has the row: no change (it couldn\'t say so)', s == 400, r)

# ── At the same moment ─────────────────────────────────────────────────────────────────────────────────
P[4] = Seat(8)   # (P[4] has used its rolls of this minute)
for q in P[2:]: q.fight()
bad = []
for i in range(18):   # aim and damage: the whole total can land
    q = P[2 + i % 6]; a = q.roll(12)['id']; both(lambda: q.aim(a, 'cp01'), lambda: q.dmg(a, 9)); s, r = q.land(a, 9)
    if s != 200: bad.append(r)
check('aim and damage at the same moment, 18 times: the damage always counts', not bad, bad)
bad = []
for i in range(12):   # change and land: on one enemy
    q = P[2 + i % 6]; a = q.roll(12)['id']; q.aim(a, 'cp01'); q.dmg(a, 8); b4 = q.lost(); (s1, r1), (s2, r2) = both(lambda: q.aim(a, 'cp03'), lambda: q.land(a, 8)); q.land(a, 8); af = q.lost()
    on = 'cp03' if s1 == 200 else 'cp01'
    if {k: af[k] - b4[k] for k in af} != {k: 8 if k == on else 0 for k in af}: bad.append([s1, s2, b4, af])
check('change and land at the same moment, 12 times: the damage is on one enemy, once', not bad, bad)
bad = []
for i in range(12):   # a reroll to 19 and a change to the Knight (AC 18): always a hit in the end
    q = P[2 + i % 6]; a = q.roll(6)['id']; q.aim(a, 'cp01'); both(lambda: q.aim(a, 'cp02'), lambda: q.roll(19, of=a, again='adv')); s, r = q.aim(a, 'cp02'); e = q.row(a)
    if s != 200 or r.get('hit') is not True or r.get('tn') != 'Knight': bad.append([r, e])
check('a reroll at the moment of a change, 12 times: judged against the new enemy', not bad, bad)
rr = both(*[lambda: A.aim(AA, 'cp01')] * 4) if (AA := A.roll(12)['id']) else []; check('the first aim four times at once: one answer for all', all(s == 200 and r == {'hit': True, 'tn': 'Goblin 1', 'tg': 'cp01'} for s, r in rr), rr)
rr = both(*[lambda: A.aim(AA, 'cp03')] * 4); check('…and the change four times at once', all(s == 200 and r.get('moved') for s, r in rr) and A.row(AA)['l'].count('first aimed') == 1, rr)
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
