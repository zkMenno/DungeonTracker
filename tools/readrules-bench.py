# Measures the read checks of #325 (characters, play) at a given database size, for the before/after numbers in the
# Ready issue. Not part of the test suite (it fills a local database with tens of thousands of invented rows).
#   python3 tools/readrules-bench.py setup URL           three real accounts through the API: an owner with a verified
#                                                        Party sheet, a party mate, the campaign's DM (/tmp/rrbench.json)
#   python3 tools/readrules-bench.py fill DB C T S       with the server stopped: C characters (20 KB sheets, a tracker
#                                                        each), T code tables with a DM, S seats, straight into SQLite
#   python3 tools/readrules-bench.py time URL            the median of 3 for each check (timeout 60 s)
#   python3 tools/readrules-bench.py setupseats URL      #330's checks: a DM's code table with a seated player, its board
#                                                        and roll feed (/tmp/srbench.json); then fill as above
#   python3 tools/readrules-bench.py timeseats URL       the median of 3 for each seat check (tables, memberships,
#                                                        roll_feeds, boards, board_maps)
import json, os, random, sqlite3, statistics, string, sys, time, urllib.error, urllib.parse, urllib.request
q = urllib.parse.quote
def req(B, method, path, body=None, tok=None, timeout=60):
    r = urllib.request.Request(B + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={'content-type': 'application/json', **({'Authorization': tok} if tok else {})})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as f: return f.status, json.loads(f.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, None
    except Exception: return 'timeout', None
def setup(B):
    su = req(B, 'POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    def user(n):
        req(B, 'POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, su)
        d = req(B, 'POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]; return d['token'], d['record']['id']
    def char(who, ddb):
        c = req(B, 'POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': who[1], 'data': {'id': ddb}, 'visibility': 'party'}, who[0])[1]
        req(B, 'PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, su)
        p = req(B, 'POST', '/api/collections/play/records', {'character': c['id'], 'state': {'hp': 9}}, who[0])[1]
        return c, p
    owner, mate, dm = user('benchown'), user('benchmate'), user('benchdm')
    (a, pa), _ = char(owner, 900000001), char(mate, 900000002)
    t = req(B, 'GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%s'" % a['campaign']), tok=su)[1]['items'][0]
    req(B, 'PATCH', '/api/collections/tables/records/' + t['id'], {'dm': dm[1]}, su)
    json.dump({'owner': owner[0], 'mate': mate[0], 'dm': dm[0], 'A': a['id'], 'PA': pa['id']}, open('/tmp/rrbench.json', 'w'))
def fill(db, nc, nt, ns):
    rid = lambda: 'r' + ''.join(random.choices(string.ascii_lowercase + string.digits, k=14))
    blob = json.dumps({'id': 1, 'pad': 'x' * 20000})
    c = sqlite3.connect(db); now = '2026-11-24 12:00:00.000Z'
    users = [rid() for _ in range(max(1, nc // 2))]
    c.executemany('insert into users (id, email, tokenKey, created, updated) values (?,?,?,?,?)', [(u, u + '@fill.invalid', rid(), now, now) for u in users])
    chars = [(rid(), random.choice(users)) for _ in range(nc)]
    camps = ['9%07d' % i for i in range(max(1, nc // 6))]
    c.executemany('insert into characters (id, owner, ddb_id, data, visibility, campaign, verified, name, created, updated) values (?,?,?,?,?,?,?,?,?,?)',
                  [(i, o, 10000000 + k, blob, random.choice(['party', 'private', 'public']), random.choice(camps), random.random() < .7, 'Filler', now, now) for k, (i, o) in enumerate(chars)])
    c.executemany('insert into play (id, character, state, updated) values (?,?,?,?)', [(rid(), i, '{"hp":5}', now) for i, _ in chars])
    tabs = [(rid(), 'code', '', 'TBL-F%07d' % k, random.choice(users)) for k in range(nt)]
    c.executemany('insert into tables (id, kind, campaign, code, dm, name, created) values (?,?,?,?,?,"Filler",?)', [t + (now,) for t in tabs])
    seats = set()
    while len(seats) < ns: seats.add((random.choice(tabs)[0], random.randrange(nc)))
    c.executemany('insert into memberships (id, "table", character, user, name) values (?,?,?,?,"Filler")', [(rid(), t, chars[k][0], chars[k][1]) for t, k in seats])
    c.commit(); print('filled', nc, nt, ns)
def timing(B):
    s = json.load(open('/tmp/rrbench.json'))
    checks = {
        "the owner's own tracker (the sheet's lookup)": ('owner', '/api/collections/play/records?filter=' + q("character='%s'" % s['A'])),
        "a party mate opens the sheet": ('mate', '/api/collections/characters/records/' + s['A']),
        "a party mate's tracker lookup": ('mate', '/api/collections/play/records?filter=' + q("character='%s'" % s['A'])),
        "the campaign's DM reads the tracker": ('dm', '/api/collections/play/records/' + s['PA']),
    }
    for name, (who, path) in checks.items():
        ts, st = [], None
        for _ in range(3):
            t0 = time.time(); st, _d = req(B, 'GET', path, tok=s[who]); ts.append(time.time() - t0)
            if st == 'timeout': break
        print('%-48s %s  %s' % (name, ('%.3f s' % statistics.median(ts)) if st != 'timeout' else '> 60 s (no answer)', st))
def setupseats(B):   # #330: what a seated player reads of their table
    su = req(B, 'POST', '/api/collections/_superusers/auth-with-password', {'identity': 'admin@example.test', 'password': 'TestPass-12345'})[1]['token']
    def user(n):
        req(B, 'POST', '/api/collections/users/records', {'email': n + '@example.test', 'password': 'Passw0rd-' + n, 'passwordConfirm': 'Passw0rd-' + n}, su)
        d = req(B, 'POST', '/api/collections/users/auth-with-password', {'identity': n + '@example.test', 'password': 'Passw0rd-' + n})[1]; return d['token'], d['record']['id']
    dm, pl = user('seatbdm'), user('seatbpl')
    c = req(B, 'POST', '/api/collections/characters/records', {'ddb_id': 900000003, 'owner': pl[1], 'data': {'id': 900000003}, 'visibility': 'private'}, pl[0])[1]
    t = req(B, 'POST', '/api/tables', {'name': 'Bench', 'dm': True}, dm[0])[1]
    req(B, 'POST', '/api/tables/join', {'code': t['code'], 'character': c['id']}, pl[0])
    b = req(B, 'POST', '/api/board/open', {'table': t['table']['id']}, dm[0])[1]['board']
    json.dump({'player': pl[0], 'dm': dm[0], 'T': t['table']['id'], 'BID': b['id']}, open('/tmp/srbench.json', 'w'))
def timeseats(B):
    s = json.load(open('/tmp/srbench.json')); T, BID = s['T'], s['BID']
    checks = {
        "a seated player opens the table": ('player', '/api/collections/tables/records/' + T),
        "…lists the table's seats": ('player', '/api/collections/memberships/records?filter=' + q("table='%s'" % T)),
        "…reads the table's roll feed": ('player', '/api/collections/roll_feeds/records?filter=' + q("table='%s' && audience='table'" % T)),
        "…reads the board": ('player', '/api/collections/boards/records/' + BID),
        "…lists the board's maps": ('player', '/api/collections/board_maps/records?filter=' + q("board='%s'" % BID)),
        "a player's home: all their tables": ('player', '/api/collections/tables/records?perPage=50'),
    }
    for name, (who, path) in checks.items():
        ts, st = [], None
        for _ in range(3):
            t0 = time.time(); st, _d = req(B, 'GET', path, tok=s[who]); ts.append(time.time() - t0)
            if st == 'timeout': break
        print('%-48s %s  %s' % (name, ('%.3f s' % statistics.median(ts)) if st != 'timeout' else '> 60 s (no answer)', st))

if __name__ == '__main__':
    {'setup': lambda: setup(sys.argv[2]), 'fill': lambda: fill(sys.argv[2], *map(int, sys.argv[3:6])), 'time': lambda: timing(sys.argv[2]), 'setupseats': lambda: setupseats(sys.argv[2]), 'timeseats': lambda: timeseats(sys.argv[2])}[sys.argv[1]]()
