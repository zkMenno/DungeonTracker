# Server test of auto-join with auto "Campaign only" (#806 slice 1; the sharing rules hook in server/pb_hooks/ddb.pb.js,
# table_utils.js syncMembership; spec: the project doc claude/ddb-campaign-join-spec.md §2 item 1, §7, decisions D1-D3).
# Why: until now a character became "Campaign only" only at the moment it was verified (#322); one that joined a
# campaign on D&D Beyond later stayed Private at its new table. Now a verified character whose campaign changes (the
# Campaigns tab's Refresh, the nightly re-check, a sync) is seated at that campaign's table and shared Campaign only,
# unless its owner chose a sharing level (vis_set). An unverified character never gets a seat or a party read (D1 A,
# REVIEW.md R5), with a campaign of its own or one it tries to write. Old records (the migration's vis_set backfill,
# D13 B) and the migration's down() are pinned in autopartyracetest.py, which has a server of its own to roll back.
# Stands in for D&D Beyond by writing answers into the saved-answers folder (DDB_FIXTURES): invented characters
# 900000084-88 in the invented campaigns Thornwick (900200082) and Saltmere Deep (900200083), removed at the end
# (.gitignore). Accounts are made by the test superuser (REVIEW.md R11).
# Run: python3 tools/test/web/autojointest.py [server URL], or bash tools/verify.sh autojointest.
import copy, json, os, sys, time, uuid, urllib.parse
from datetime import datetime, timezone, timedelta
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
RUN, SU, q = uuid.uuid4().hex[:6], _su(), urllib.parse.quote
CAMPS = {900200082: 'Thornwick', 900200083: 'Saltmere Deep'}
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name, camp=None):   # a saved D&D Beyond answer: this character, in camp (or in no campaign)
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=camp, name=CAMPS[camp], description='', characters=[]) if camp else None
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
IDS = range(900000084, 900000089)
rec = lambda cid: req('GET', '/api/collections/characters/records/' + cid, tok=SU)[1]
def mk(who, ddb):   # added the way the app adds one: Private
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': who[1], 'data': {'id': ddb}, 'visibility': 'private'}, who[0])
    assert s == 200, c
    return c
verify = lambda c: req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)   # the superuser stands in for the proof
refresh = lambda who, c: req('POST', '/api/ddb/campaign/' + c['id'], {}, who[0])
def seat(c, camp):   # its seat at that campaign's table, as the server sees it
    s, l = req('GET', '/api/collections/memberships/records?filter=' + q("character='%s' && table.campaign='%s'" % (c['id'], camp)), tok=SU)
    return s == 200 and len(l['items']) == 1
try:
    for cid in IDS: answer(cid, 'Auto ' + str(cid)[-2:])
    o, o2, mate = (user('aj' + x + RUN) for x in ('own', 'own2', 'mate'))
    A, B, U, F, R = mk(o, 900000084), mk(o, 900000085), mk(o2, 900000086), mk(o2, 900000087), mk(o, 900000088)
    for c in (A, B, R): verify(c)
    check('(set-up) verified, in no campaign yet, Private and no seat', all(rec(c['id'])['visibility'] == 'private' and not rec(c['id'])['campaign'] for c in (A, B)), [rec(c['id']).get('visibility') for c in (A, B)])
    M = mk(mate, 900000086); verify(M)   # mate: verified in Thornwick once the answers say so

    # ── Refresh: the character joined Thornwick on D&D Beyond ─────────────────────
    req('PATCH', '/api/collections/characters/records/' + B['id'], {'visibility': 'public'}, o[0])
    req('PATCH', '/api/collections/characters/records/' + B['id'], {'visibility': 'private'}, o[0])   # B's owner chose Private
    for cid in (900000084, 900000085, 900000086, 900000087): answer(cid, 'Auto ' + str(cid)[-2:], 900200082)
    s, r = refresh(o, A); a = rec(A['id'])
    check('a verified character whose campaign changes on Refresh joins it', s == 200 and r.get('changed') and a['campaign'] == '900200082', [s, r, a['campaign']])
    check('…is seated at the campaign\'s table', seat(A, '900200082'))
    check('…and becomes Campaign only (auto default, vis_set unset)', a['visibility'] == 'party' and a.get('vis_set') is False, [a['visibility'], a.get('vis_set')])
    s, r = refresh(o, B); b = rec(B['id'])
    check('one whose owner chose Private (vis_set) is seated but stays Private', s == 200 and seat(B, '900200082') and b['visibility'] == 'private' and b.get('vis_set') is True, [s, b['visibility'], b.get('vis_set')])
    refresh(mate, M)
    s, _ = req('GET', '/api/collections/characters/records/' + A['id'], tok=mate[0]); s2, _ = req('GET', '/api/collections/characters/records/' + B['id'], tok=mate[0])
    check('a verified party member reads the auto-shared one, not the Private one', s == 200 and s2 == 404, [s, s2])

    # ── unverified: no seat, no party read (D1 A, R5) ─────────────────────────────
    s, r = refresh(o2, U); u = rec(U['id'])
    check('an unverified character with a real campaign gets no seat', s == 200 and u['campaign'] == '900200082' and not seat(U, '900200082'), [s, u['campaign']])
    check('…stays Private', u['visibility'] == 'private', u['visibility'])
    req('PATCH', '/api/collections/characters/records/' + U['id'], {'visibility': 'party'}, o2[0])
    s, _ = req('GET', '/api/collections/characters/records/' + U['id'], tok=mate[0])
    check('…and shared Campaign only, the party still can\'t read it (not verified)', s == 404, s)
    answer(900000087, 'Auto 87')   # F: no campaign on D&D Beyond
    s, _ = req('PATCH', '/api/collections/characters/records/' + F['id'], {'campaign': '900200082', 'visibility': 'party'}, o2[0]); f = rec(F['id'])
    check('a campaign written by the browser is ignored (the server\'s, from D&D Beyond)', f['campaign'] == '' and not seat(F, '900200082'), [s, f['campaign']])
    s, _ = req('GET', '/api/collections/characters/records/' + F['id'], tok=mate[0]); check('…and opens nothing to that party', s == 404, s)

    # ── the nightly re-check: R moves from Thornwick to Saltmere Deep ──────────────
    answer(900000088, 'Auto 88', 900200082); refresh(o, R); r0 = rec(R['id'])
    req('PATCH', '/api/collections/characters/records/' + R['id'], {'visibility': 'private'}, SU)   # Private, never chosen by its owner
    check('(set-up) R in Thornwick, Private, its owner chose nothing', r0['campaign'] == '900200082' and rec(R['id'])['visibility'] == 'private' and rec(R['id']).get('vis_set') is False, rec(R['id']))
    answer(900000088, 'Auto 88', 900200083)
    ago = (datetime.now(timezone.utc) - timedelta(days=30)).strftime('%Y-%m-%d %H:%M:%S.000Z')
    req('PATCH', '/api/collections/characters/records/' + R['id'], {'checked': ago}, SU)
    req('POST', '/api/crons/access-recheck', {}, SU)
    end = time.time() + 60
    while time.time() < end and rec(R['id'])['campaign'] != '900200083': time.sleep(0.5)
    r1 = rec(R['id'])
    check('the re-check moves it to its new campaign\'s table', r1['campaign'] == '900200083' and seat(R, '900200083') and not seat(R, '900200082'), r1['campaign'])
    check('…and shares it Campaign only there', r1['visibility'] == 'party', r1['visibility'])
finally:
    for cid in IDS:
        try: os.remove(os.path.join(D, '%d.json' % cid))
        except OSError: pass
print('autojointest ' + ('OK' if all_ok() else 'FAILED')); sys.exit(0 if all_ok() else 1)
