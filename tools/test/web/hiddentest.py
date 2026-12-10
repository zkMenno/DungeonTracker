# Server test of Hidden, the fourth sharing level (#806 slice 1; pb_migrations/1765260000_hidden_sharing.js and the
# sharing rules hook in server/pb_hooks/ddb.pb.js; spec: the project doc claude/ddb-campaign-join-spec.md §4, §7).
# Why: Hidden narrows who reads a sheet inside a campaign, and the old party clause (`visibility != "private"`) would
# have opened it to the whole party. This pins who reads a Hidden sheet, its tracker, its character log, its item
# picture and its seat row: the owner and the campaign table's proven DM; never the party, the co-DM (D12 A), the DM of
# another campaign, a stranger, a signed-out visitor or a board tablet. And the writes: the owner picks Hidden (not
# Private); hidden_by and vis_set never come from the browser; a DM's hide can't be shared again by the owner while the
# table has a DM (Private stays possible, also as a way round: refused); a Hidden character posts nothing new to the
# party log. Slice 2 adds the DM's hide route: here the test superuser stands in for it (hidden + hidden_by "dm").
# Its own invented D&D Beyond answers 900000081-83 in the invented campaign Veilmoor (900200081), written here and
# removed at the end (.gitignore keeps them out of git), so no other test's campaign is touched. Accounts are made by the
# test superuser (REVIEW.md R11). Run: python3 tools/test/web/hiddentest.py [server URL], or bash tools/verify.sh
# hiddentest (needs a server with DDB_FIXTURES).
import copy, json, os, sys, uuid, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
from screenjoin import screen_join
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
RUN, SU, CAMP = uuid.uuid4().hex[:6], _su(), '900200081'
OTHER = str(900300000 + int(RUN[:4], 16))   # another campaign, new each run
q = urllib.parse.quote
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name):   # a saved D&D Beyond answer: this character, in Veilmoor
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=int(CAMP), name='Veilmoor', description='', characters=[])
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
IDS = (900000081, 900000082, 900000083)
def mk(who, ddb, vis, extra=None):
    s, c = req('POST', '/api/collections/characters/records', dict({'ddb_id': ddb, 'owner': who[1], 'data': {'id': ddb}, 'visibility': vis}, **(extra or {})), who[0])
    assert s == 200, c
    return c
rec = lambda cid: req('GET', '/api/collections/characters/records/' + cid, tok=SU)[1]
setvis = lambda who, cid, v: req('PATCH', '/api/collections/characters/records/' + cid, {'visibility': v}, who[0])
try:
    for cid, n in zip(IDS, ('Ysolde Gravemoss', 'Brannoc Teel', 'Quill Ashdown')): answer(cid, n)
    o, mate, dm, codm, exdm, stranger = (user('hd' + x + RUN) for x in ('own', 'mate', 'dm', 'codm', 'exdm', 'str'))
    H, M, CD = mk(o, IDS[0], 'party'), mk(mate, IDS[1], 'party'), mk(codm, IDS[1], 'party')
    for c in (H, M, CD): req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)
    check('(set-up) three verified characters in Veilmoor', all(rec(c['id']).get('campaign') == CAMP for c in (H, M, CD)), [rec(c['id']).get('campaign') for c in (H, M, CD)])
    T = req('GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%s'" % CAMP), tok=SU)[1]['items'][0]['id']
    req('PATCH', '/api/collections/tables/records/' + T, {'dm': dm[1]}, SU)   # a DM change clears the co-DM: two steps
    s, t = req('PATCH', '/api/collections/tables/records/' + T, {'codm': codm[1]}, SU); s = s if t.get('codm') == codm[1] else t
    s2, _ = req('POST', '/api/collections/tables/records', {'kind': 'campaign', 'campaign': OTHER, 'name': 'Elsewhere', 'dm': exdm[1]}, SU)
    check('(set-up) Veilmoor\'s table has a DM and a seated co-DM; another campaign has its own DM', s == 200 and s2 == 200, [s, s2])
    play = req('POST', '/api/collections/play/records', {'character': H['id'], 'state': {'hp': 7}}, o[0])[1]['id']
    own = req('POST', '/api/collections/notes/records', {'character': H['id'], 'author': o[1], 'scope': 'own', 'text': 'secret', 'at': 1}, o[0])[1]['id']
    old = req('POST', '/api/collections/notes/records', {'character': H['id'], 'author': o[1], 'scope': 'party', 'campaign': CAMP, 'text': 'before', 'at': 1}, o[0])[1].get('id')
    s, P = req('POST', '/api/collections/item_pics/records', {'character': H['id'], 'item': 'custom-1'}, SU)
    pic = P.get('id') if s == 200 else ''
    check('(set-up) a tracker, a character log note, an older party post and an item picture', bool(play and own and old and pic), P)

    def reads(tok):   # what an account gets of H: sheet, tracker (the sheet's own list query), log note, item picture, seat row
        s, l = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % H['id']), tok=tok)
        s2, m = req('GET', '/api/collections/memberships/records?filter=' + q("table='%s'" % T), tok=tok)
        return {'sheet': req('GET', '/api/collections/characters/records/' + H['id'], tok=tok)[0] == 200,
                'tracker': s == 200 and len(l.get('items', [])) == 1,
                'note': req('GET', '/api/collections/notes/records/' + own, tok=tok)[0] == 200,
                'pic': req('GET', '/api/collections/item_pics/records/' + pic, tok=tok)[0] == 200,
                'seat': s2 == 200 and any(x['character'] == H['id'] for x in m.get('items', []))}
    ALL = {'sheet': True, 'tracker': True, 'note': True, 'pic': True, 'seat': True}
    NONE = {k: False for k in ALL}
    r = reads(mate[0]); check('(before) a party member reads the Campaign only sheet, tracker, log, picture and seat', r == ALL, r)

    # ── the owner picks Hidden ─────────────────────────────────────────────────
    s, v = setvis(o, H['id'], 'hidden')
    check('an owner picking Hidden gets Hidden (not Private)', s == 200 and v.get('visibility') == 'hidden', [s, v.get('visibility') if isinstance(v, dict) else v])
    h = rec(H['id']); check('…hidden_by "owner", and vis_set (the owner chose)', h.get('hidden_by') == 'owner' and h.get('vis_set') is True, [h.get('hidden_by'), h.get('vis_set')])
    s, m = req('GET', '/api/collections/memberships/records?filter=' + q("character='%s'" % H['id']), tok=SU)
    check('…its seat row is marked hidden', s == 200 and m['items'] and all(x.get('hidden') is True for x in m['items']), m)
    r = reads(o[0]); check('the owner reads all of it', r == ALL, r)
    r = reads(mate[0]); check('a second verified player in the campaign: nothing (sheet, tracker, log, picture, seat row)', r == NONE, r)
    s, _ = req('GET', '/api/collections/characters/records/' + H['id'], tok=mate[0]); check('…the sheet is a plain 404', s == 404, s)
    r = reads(dm[0]); check('the campaign\'s DM reads the sheet, tracker, log, picture and seat row', r == ALL, r)
    r = reads(codm[0]); check('the seated co-DM sees the seat row but reads no sheet, tracker, log or picture (D12 A)', r == {**NONE, 'seat': True}, r)
    r = reads(exdm[0]); check('the DM of another campaign: nothing', r == NONE, r)
    r = reads(stranger[0]); check('a stranger: nothing', r == NONE, r)
    r = reads(''); check('signed out (a Public link visitor): nothing', r == NONE, r)
    s, l = req('GET', '/api/collections/characters/records?filter=' + q("campaign='%s'" % CAMP), tok=mate[0])
    check('…and the party\'s list of the campaign leaves it out', s == 200 and H['id'] not in [x['id'] for x in l['items']] and M['id'] in [x['id'] for x in l['items']], l)
    s, n = req('GET', '/api/collections/notes/records/' + old, tok=mate[0]); check('older party posts stay (D8 A)', s == 200, s)

    # a board tablet on the table
    req('POST', '/api/board/open', {'table': T}, dm[0]); s, L = req('POST', '/api/board/link', {'table': T}, dm[0])
    s, J = screen_join(req, _su, {'code': (L or {}).get('code')}, xff='10.234.%d.9' % int(RUN[:2], 16))
    G = (J or {}).get('token')
    r = reads(G) if G else None; check('a board tablet: nothing, not even the seat row', r == NONE, [r, J])

    # the co-DM leaves the table
    req('PATCH', '/api/collections/tables/records/' + T, {'codm': ''}, SU)
    for x in req('GET', '/api/collections/memberships/records?filter=' + q("character='%s'" % CD['id']), tok=SU)[1]['items']: req('DELETE', '/api/collections/memberships/records/' + x['id'], tok=SU)
    r = reads(codm[0]); check('a co-DM who left the table: nothing', r == NONE, r)

    # ── the rules: the party clause no longer matches Hidden ───────────────────
    left = {}
    for c in ('characters', 'play', 'notes', 'item_pics'):
        d = req('GET', '/api/collections/' + c, tok=SU)[1]
        for k in ('listRule', 'viewRule'):
            if '!= "private"' in (d.get(k) or '') or 'visibility = "public" || ' not in (d.get(k) or ''): left[c + '.' + k] = d[k][:160]
    check('characters, play, notes and item_pics: the party clause names Campaign only and Public, never "not private"', not left, left)

    # ── writes ────────────────────────────────────────────────────────────────
    s, _ = req('PATCH', '/api/collections/characters/records/' + H['id'], {'visibility': 'party'}, mate[0]); check('another player can\'t change its sharing', s in (400, 403, 404) and rec(H['id'])['visibility'] == 'hidden', s)
    for f, v in (('hidden_by', ''), ('hidden_by', 'dm'), ('vis_set', False)):
        s, _ = req('PATCH', '/api/collections/characters/records/' + H['id'], {f: v}, o[0])
        check('the owner can\'t write %s=%s from the browser' % (f, json.dumps(v)), s in (400, 403, 404) and rec(H['id']).get(f) == {'hidden_by': 'owner', 'vis_set': True}[f], [s, rec(H['id']).get(f)])
    N = mk(o, IDS[2], 'hidden', {'hidden_by': 'dm', 'vis_set': True})
    check('a new character can\'t bring hidden_by or vis_set: Hidden by its owner, no choice made', N.get('visibility') == 'hidden' and N.get('hidden_by') == 'owner' and N.get('vis_set') is False, [N.get(k) for k in ('visibility', 'hidden_by', 'vis_set')])
    s, d = req('POST', '/api/collections/notes/records', {'character': H['id'], 'author': o[1], 'scope': 'party', 'campaign': CAMP, 'text': 'now', 'at': 2}, o[0])
    check('a Hidden character can\'t post to the party log (D8 A)', s == 400 and 'party log' in json.dumps(d), [s, d])
    s, _ = req('POST', '/api/collections/notes/records', {'character': H['id'], 'author': o[1], 'scope': 'own', 'text': 'still mine', 'at': 2}, o[0])
    check('…its own log still takes notes', s == 200, s)
    s, v = setvis(o, H['id'], 'party'); h = rec(H['id'])
    check('the owner undoes their own hide', s == 200 and h['visibility'] == 'party' and h.get('hidden_by') == '', [s, h['visibility'], h.get('hidden_by')])
    s, m = req('GET', '/api/collections/memberships/records?filter=' + q("character='%s'" % H['id']), tok=SU)
    check('…and the seat row is no longer hidden', all(x.get('hidden') is False for x in m['items']), m)

    # ── a DM's hide (the superuser stands in for slice 2's hide route) ─────────
    s, _ = req('PATCH', '/api/collections/characters/records/' + H['id'], {'visibility': 'hidden', 'hidden_by': 'dm'}, SU)
    check('(set-up) the DM hides it', s == 200 and rec(H['id']).get('hidden_by') == 'dm', s)
    for v in ('party', 'public'):
        s, d = setvis(o, H['id'], v); check('the owner can\'t share a DM\'s hide again as %s while the table has a DM' % v, s == 400 and rec(H['id'])['visibility'] == 'hidden' and 'DM' in json.dumps(d), [s, d])
    s, _ = setvis(o, H['id'], 'private'); h = rec(H['id'])
    check('…but can go Private (the DM\'s hide is still recorded)', s == 200 and h['visibility'] == 'private' and h.get('hidden_by') == 'dm', [s, h['visibility'], h.get('hidden_by')])
    s, _ = setvis(o, H['id'], 'party'); check('…and Private then Campaign only is refused too', s == 400 and rec(H['id'])['visibility'] == 'private', s)
    s, _ = setvis(o, H['id'], 'hidden'); h = rec(H['id'])
    check('…back to Hidden keeps it the DM\'s hide', s == 200 and h['visibility'] == 'hidden' and h.get('hidden_by') == 'dm', [s, h['visibility'], h.get('hidden_by')])
    req('PATCH', '/api/collections/tables/records/' + T, {'dm': ''}, SU)
    s, _ = setvis(o, H['id'], 'party'); h = rec(H['id'])
    check('with no DM at the table the owner may share it again (D6 A)', s == 200 and h['visibility'] == 'party' and h.get('hidden_by') == '', [s, h['visibility'], h.get('hidden_by')])
finally:
    for cid in IDS:
        try: os.remove(os.path.join(D, '%d.json' % cid))
        except OSError: pass
print('hiddentest ' + ('OK' if all_ok() else 'FAILED')); sys.exit(0 if all_ok() else 1)
