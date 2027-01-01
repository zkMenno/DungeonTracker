# Server test of map mode's dice (#248; server/pb_hooks/table.pb.js, table_utils.js; spec: the project doc
# claude/map-mode-spec.md, "Dice", decisions 1 and 5).
# Why: typed rolls now reach the whole table, and an attack can be aimed at the DM's enemies. So this pins:
#   • rolls typed from real dice (own) go to the table marked o (🎲), each number checked against its die (a 21 or a 0
#     on a d20 refused in words), the total worked out by the server
#   • an attack with a target answers hit or miss against the enemy's AC; no answer a player gets holds the AC or HP
#   • rerolls of the attack (again) change the hit; a target can be named after the roll
#   • a hit's damage lands on that enemy in the DM's fight (never more than was rolled; changes land as differences),
#     and the board's summary turns bloodied at half; a miss lands nothing
#   • a player at another table can't see, aim at or hurt this fight; a roll "just for me" can't aim, an aimed one
#     can't be withdrawn; a DM's save from before a player's damage keeps that damage; a flat bonus may land too
# Uses a code table and its own accounts (rodd, roda, rodb, rodo). Run after the other server tests on a fresh database.
# Run: python3 tools/test/web/rollowntest.py [server URL] (default http://127.0.0.1:8090), or bash tools/verify.sh rollowntest.
import os, json, sys, time, urllib.error, urllib.request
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
(td, idd), (ta, ia), (tb, ib), (to, io_) = user('rodd'), user('roda'), user('rodb'), user('rodo')
ca, cb, co = mk(ta, ia, 900000002), mk(tb, ib, 900000001), mk(to, io_, 900000003)
s, m = req('POST', '/api/tables', {'name': 'Dice test', 'dm': True}, td); T, CODE = m['table']['id'], m['code']
for tok, c in [(ta, ca), (tb, cb)]: req('POST', '/api/tables/join', {'code': CODE, 'character': c['id']}, tok)
s, m2 = req('POST', '/api/tables', {'name': 'Other table', 'dm': True}, to); T2, CODE2 = m2['table']['id'], m2['code']
req('POST', '/api/tables/join', {'code': CODE2, 'character': co['id']}, to)
s, tl = req('GET', '/api/tables?character=' + ca['id'], tok=ta); FEED = [x for x in tl['tables'] if x['id'] == T][0]['feed']
feed = lambda tok=tb: req('GET', '/api/collections/roll_feeds/records/' + FEED, tok=tok)[1].get('rolls') or []
entry = lambda rid, tok=tb: next((x for x in feed(tok) if x.get('id') == rid), None)
roll = lambda tok, c, **kw: req('POST', '/api/roll', dict({'table': T, 'character': c, 'dice': [{'n': 1, 's': 20}], 'mod': 0, 'kind': 'attack', 'to': 'table'}, **kw), tok)

# ── My own dice to the table (decision 5) ──────────────────────────────────────────────────────────────
s, r = roll(ta, ca['id'], mod=3, own={'vals': [[17]]}, label='Shortsword')
check('a typed 17 on a d20 goes to the table: total 20 from the server, marked own', s == 200 and r['total'] == 20 and r['vals'] == [[17]] and r['shared'] is True and r.get('own') is True, r)
e = entry(r.get('id')); check('…the other player\'s feed shows it with the 🎲 mark and the right total', e and e.get('o') == 1 and e['t'] == 20 and e['g'][0]['v'] == [17], e)
s, r = roll(ta, ca['id'], own={'vals': [[21]]}); check('21 on a d20 is refused, in words', s == 400 and 'd20' in json.dumps(r) and '21' in r.get('message', ''), r)
s, r = roll(ta, ca['id'], own={'vals': [[0]]}); check('0 on a d20 is refused', s == 400 and '0' in r.get('message', ''), r)
s, r = roll(ta, ca['id'], own={'vals': [[2.5]]}); check('half a pip is refused', s == 400, r)
s, r = roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6}], own={'vals': [[3]]}); check('too few numbers for 2d6 are refused', s == 400, r)
s, r = roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6}], own={'vals': [[3, 7]]}); check('a 7 on a d6 is refused', s == 400 and 'd6' in r.get('message', ''), r)
s, r = roll(ta, ca['id'], mode='adv', mod=1, own={'vals': [[5]], 'd20': [5, 18]}); check('typed advantage: the higher of the two counts (18 + 1)', s == 200 and r['total'] == 19 and r['d20']['pick'] == 18, r)
s, r = roll(ta, ca['id'], mode='adv', own={'vals': [[5]], 'd20': [6, 18]}); check('typed advantage whose first die doesn\'t match is refused', s == 400, r)
s, r = roll(ta, ca['id'], kind='damage', dice=[{'n': 2, 's': 6, 'min': 3}], mod=2, own={'vals': [[1, 6]]}); check('Great Weapon Fighting counts a typed 1 as 3 (3 + 6 + 2)', s == 200 and r['total'] == 11, r)

# ── The DM's fight; what players may know of it ──────────────────────────────────────────────────────────
gob = {'id': 'gob1', 'name': 'Goblin', 'ac': 15, 'hp': 7, 'ib': 2, 'atk': [{'n': 'Scimitar', 'hit': 4, 'dmg': '1d6+2'}], 'u': 1000}
fight = {'types': {'gob1': gob}, 'copies': [{'id': 'cp01', 't': 'gob1', 'name': 'Goblin boss', 'max': 14, 'hp': 14}, {'id': 'cp02', 't': 'gob1', 'name': 'Goblin', 'max': 7, 'hp': 0}], 'num': {}, 'init': {}}
s, f0 = req('POST', '/api/foes/fight', {'table': T, 'fight': fight}, td); check('the DM saves a fight', s == 200)
req('POST', '/api/foes/fight', {'table': T2, 'fight': {'types': {'gob1': gob}, 'copies': [{'id': 'zz09', 't': 'gob1', 'name': 'Wolf', 'max': 11, 'hp': 11}], 'num': {}, 'init': {}}}, to)
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id']), tok=ta)
check('a player gets the fight\'s living enemies by name, nothing else', s == 200 and r['targets'] == [{'id': 'cp01', 'n': 'Goblin boss'}] and secret_free(r), r)
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, co['id']), tok=to); check('a player from another table can\'t list this fight', s == 404, r)
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id']), tok=tb); check('…nor with someone else\'s character', s == 404, r)
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id'])); check('…nor signed out', s == 401, r)
s, r = req('GET', '/api/collections/foe_fights/records', tok=ta); check('players still can\'t read the fight records', s != 200 or not r.get('items'), r)

# ── An attack at a target: hit or miss, never the AC ────────────────────────────────────────────────────
s, r = roll(ta, ca['id'], mod=5, target='cp01', own={'vals': [[9]]}); check('9 + 5 against the goblin boss misses', s == 200 and r.get('hit') is False and r.get('tn') == 'Goblin boss' and secret_free(r), r)
e = entry(r.get('id')); check('…and the whole table sees MISS against it, no AC', e and e.get('hit') is False and e.get('tn') == 'Goblin boss' and e.get('tg') == 'cp01' and secret_free(e), e)
MISS = r.get('id')
s, r = roll(ta, ca['id'], mod=5, target='cp01', own={'vals': [[10]]}); check('10 + 5 meets AC and hits', s == 200 and r.get('hit') is True and secret_free(r), r)
HIT = r.get('id')
s, r = roll(ta, ca['id'], mod=50, target='cp01', own={'vals': [[1]]}); check('a natural 1 always misses', s == 200 and r.get('hit') is False, r)
s, r = roll(ta, ca['id'], mod=-10, target='cp01', own={'vals': [[20]]}); check('a natural 20 always hits', s == 200 and r.get('hit') is True, r)
s, r = roll(ta, ca['id'], mod=40, target='cp01'); check('a fair roll with a target answers too', s == 200 and isinstance(r.get('hit'), bool) and secret_free(r), r)
s, r = roll(ta, ca['id'], target='cp02', own={'vals': [[20]]}); check('a goblin already down can\'t be aimed at', s == 400, r)
s, r = roll(ta, ca['id'], target='cp01', to='self'); check('a roll just for me can\'t aim (it would show the AC in private)', s == 400, r)
s, r = roll(ta, ca['id'], target='cp01', kind='damage', dice=[{'n': 1, 's': 6}]); check('only an attack can aim', s == 400, r)
s, r = roll(to, co['id'], table=T2, target='cp01', own={'vals': [[20]]}); check('a player at another table can\'t aim at this fight\'s enemy', s == 400 and secret_free(r), r)
s, r = roll(to, co['id'], target='cp01'); check('…nor roll to this table', s == 404, r)

# rerolls of the attack (of + again) decide the hit again on the server
# (by the second player: one player shares at most 15 rolls a minute at a table, table_utils allowShare)
s, r = roll(tb, cb['id'], mod=5, target='cp01', own={'vals': [[3]]}); A2 = r.get('id'); check('3 + 5 misses', r.get('hit') is False, r)
s, r = roll(tb, cb['id'], mod=0, of=A2, again='adv', own={'vals': [[8]]}); check('rolled again with advantage: 8 is kept, 8 + 5 still misses', s == 200 and r.get('hit') is False and r.get('tn') == 'Goblin boss', r)
s, r = roll(tb, cb['id'], mod=0, of=A2, again='low', own={'vals': [[18]]}); check('Heroic Inspiration rerolls the lowest (3) to 18: 18 + 5 hits', s == 200 and r.get('hit') is True, r)
s, r = roll(tb, cb['id'], mod=0, of=A2, again='luck', own={'vals': [[1]]}); check('…a Luck reroll of that 18 to 1 leaves the 8 to count: 8 + 5 misses', s == 200 and r.get('hit') is False, r)
s, r = roll(tb, cb['id'], kind='attack', dice=[{'n': 1, 's': 4}], of=A2, again='add', own={'vals': [[4]]}); check('…and a d4 boost of 4 (again: add) makes 8 + 9 a hit', s == 200 and r.get('tn') == 'Goblin boss' and r.get('hit') is True, r)
s, r = roll(tb, cb['id'], kind='attack', dice=[{'n': 1, 's': 4}], again='adv', own={'vals': [[4]]}); check('again without of is refused', s == 400, r)
s, r = roll(ta, ca['id'], mod=0, of=A2, again='luck', own={'vals': [[20]]}); check('another player\'s reroll doesn\'t touch this attack', s == 200 and 'hit' not in r, r)

# naming the target after the roll, once
s, r = roll(ta, ca['id'], mod=4); B1 = r.get('id')
s, r = req('POST', '/api/roll/%s/target' % B1, {'table': T, 'character': ca['id'], 'target': 'cp01'}, ta)
check('an attack rolled without a target can be aimed afterwards: hit or miss, no AC', s == 200 and isinstance(r.get('hit'), bool) and r.get('tn') == 'Goblin boss' and secret_free(r), r)
e = entry(B1); check('…the feed entry gets it too', e and e.get('tn') == 'Goblin boss' and e.get('hit') == r.get('hit'), e)
s, r = req('POST', '/api/roll/%s/target' % B1, {'table': T, 'character': ca['id'], 'target': 'cp01'}, ta); check('…the same enemy again gives the same answer (a double tap; a wrong target: wrongtargettest.py)', s == 200 and r.get('tn') == 'Goblin boss', r)
s, r = roll(tb, cb['id'], mod=4); B2 = r.get('id')
s, r = req('POST', '/api/roll/%s/target' % B2, {'table': T, 'character': ca['id'], 'target': 'cp01'}, ta); check('someone else\'s attack can\'t be aimed', s == 400, r)
s, r = roll(ta, ca['id'], mod=4, to='self'); B3 = r.get('id')
s, r = req('POST', '/api/roll/%s/target' % B3, {'table': T, 'character': ca['id'], 'target': 'cp01'}, ta); check('a roll just for me can\'t be aimed afterwards either', s == 400, r)

# ── Damage lands on a hit ───────────────────────────────────────────────────────────────────────
fightv = lambda: req('GET', '/api/foes/fight?table=' + T, tok=td)[1]
boss = lambda: next(c for c in fightv()['fight']['copies'] if c['id'] == 'cp01')
board = lambda: next((x for x in (req('POST', '/api/board/open', {'table': T}, ta)[1].get('board') or {}).get('foes', []) if x['id'] == 'cp01'), None)
v0 = fightv()['v']
s, d1 = roll(ta, ca['id'], kind='damage', dice=[{'n': 1, 's': 6}], mod=2, of=HIT, own={'vals': [[6]]})
check('the damage roll of a hit is linked to its target', s == 200 and d1.get('tn') == 'Goblin boss' and secret_free(d1), d1)
land = lambda rid, n, tok=ta, c=ca['id']: req('POST', '/api/roll/%s/land' % rid, {'table': T, 'character': c, 'dmg': n}, tok)
s, r = land(HIT, 9); check('more damage than was rolled (8) doesn\'t land', s == 400, r)
s, r = land(HIT, 8); check('8 damage lands', s == 200 and r == {'dealt': 8, 'tn': 'Goblin boss'}, r)
check('…the goblin boss has 6 of 14 HP in the DM\'s fight, a new version for the DM\'s devices', boss()['hp'] == 6 and fightv()['v'] > v0, boss())
b = board(); check('…and the board shows it bloodied to players, no numbers', b and b['b'] is True and b['d'] is False and secret_free(b), b)
s, r = roll(ta, ca['id'], kind='damage', dice=[{'n': 1, 's': 8}], of=d1['id'], own={'vals': [[3]]}); check('a rider rolled of the damage roll still finds the attack', s == 200 and r.get('tn') == 'Goblin boss', r)
s, r = land(HIT, 11); check('the card\'s total with the rider (11) lands the difference', s == 200 and boss()['hp'] == 3, boss())
s, r = land(HIT, 5); check('a lower total puts the difference back', s == 200 and boss()['hp'] == 9, boss())
b = board(); check('…no longer bloodied', b and b['b'] is False, b)
# a flat bonus tapped after the roll (Sacred Weapon, Rage) goes as a roll of no dice of the attack, so it may land too
s, r = land(HIT, 13); check('13 is more than the 11 rolled so far: refused', s == 400, r)
s, r = roll(ta, ca['id'], kind='damage', dice=[], mod=3, of=HIT, label='Rage'); check('a flat +3 of the attack is taken (no dice)', s == 200 and r['total'] == 3 and r.get('tn') == 'Goblin boss', r)
s, r = land(HIT, 13); check('…and then 13 lands', s == 200 and boss()['hp'] == 1, boss())
s, r = roll(ta, ca['id'], kind='damage', dice=[], mod=3); check('no dice without an attack to add to is refused', s == 400, r)
s, r = land(HIT, 5); check('back to 5 landed', s == 200 and boss()['hp'] == 9, boss())
# the DM's device saves a fight it read before a player's damage landed: the damage stays (review #248)
vb = fightv()['v']
s, r = land(HIT, 8); check('8 lands while the DM is editing', s == 200 and boss()['hp'] == 6, boss())
stale = json.loads(json.dumps(fight)); stale['copies'][0]['hp'] = 9; stale['copies'][0]['cond'] = ['Prone']
s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': stale, 'v': vb}, td)
cp = next(c for c in r['fight']['copies'] if c['id'] == 'cp01') if s == 200 else {}
check('the DM\'s save from before keeps its own change (Prone) and the player\'s damage (6 HP), and says it merged', s == 200 and r.get('merged') is True and cp.get('hp') == 6 and cp.get('cond') == ['Prone'], r)
stale['copies'][0]['hp'] = 9
s, r = req('POST', '/api/foes/fight', {'table': T, 'fight': stale, 'v': r.get('v')}, td)
check('a DM who has seen the damage can still put the HP back by hand', s == 200 and not r.get('merged') and boss()['hp'] == 9, boss())
s, r = land(HIT, 5); check('…and a lower total landed later heals the difference on top of that (9 + 3)', s == 200 and boss()['hp'] == 12, boss())

# withdrawing an aimed attack: it stays in the feed (its HIT or MISS was answered; taking it back would hide an AC probe)
s, r = roll(ta, ca['id'], mod=0, target='cp01', own={'vals': [[5]]}); W = r.get('id')
s, r = req('POST', '/api/roll/%s/withdraw' % W, {'table': T, 'character': ca['id']}, ta)
check('an aimed attack can\'t be withdrawn: it stays in the table\'s feed', s == 200 and r.get('removed') is False and entry(W) is not None, r)
s, r = land(MISS, 0); check('a miss lands nothing', s == 400, r)
s, r = land(HIT, 5, tb, cb['id']); check('another player can\'t land someone else\'s hit', s == 400, r)
s, r = req('POST', '/api/roll/%s/land' % HIT, {'table': T2, 'character': co['id'], 'dmg': 5}, to); check('a player at another table can\'t land it', s == 400 or s == 404, r)
s, d2 = roll(ta, ca['id'], kind='damage', dice=[{'n': 4, 's': 12}], mod=20, of=HIT, own={'vals': [[12, 12, 12, 12]]})
s, r = land(HIT, 5 + 68); check('a big hit takes it to 0, never below', s == 200 and boss()['hp'] == 0, boss())
b = board(); check('…and the board shows it down', b and b['d'] is True, b)
s, r = roll(ta, ca['id'], target='cp01', own={'vals': [[20]]}); check('a downed enemy can\'t be aimed at any more', s == 400, r)
s, r = req('GET', '/api/roll/targets?table=%s&character=%s' % (T, ca['id']), tok=ta); check('…nor is it listed', s == 200 and r['targets'] == [], r)
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
