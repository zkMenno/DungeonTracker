# Server test of giving and taking items (#801: pb_migrations/1765320000_item_gifts.js, pb_hooks/gifts.pb.js and
# gifts_utils.js; spec: project doc claude/give-items-spec.md, "Acceptance checks").
# Why: a gift moves an item between two players' sheets, so this pins who may give, ask, accept and read, that the
# campaign is the server's own (characters.campaign, never a request's or a sheet's), the one count (nothing given
# twice, also two gives at once) and the caps. Each check fails on a server without #801 (no route, no collection).
#   1 gifts: give, accept, decline, cancel pending only; an added item; a container holding items 400; more than is left
#     400, also two at once; a potion used up on D&D Beyond: accept 400 and the row goes
#   2 campaign: another campaign or none 404, your own without one 400, unverified 404, a campaign id in the body, the
#     play record or the stored sheet ignored
#   3 take requests: ask, Give, Refuse, cancel; who gets 404; an item not there or on a private sheet 404; the item
#     removed before Give 400 and the row goes; the 6th open ask 400
#   4 caps: the 21st open gift of a sender and to a receiver 400; rows at 0 count too (#846: the giver's count can't
#     lower the cap), and go when a list is read (no sheet shows them), their removal not taken twice
#   H a Hidden sheet (#844): its gifts 404 for a member and the co-DM, its rows gone from others' lists, no take
#     request (no oracle for what it carries), no gift to it; its owner and the DM still see it
#   R races (#845): Accept against Take back, and Give against Refuse, at the same moment: never both 200, and every
#     200 Accept leaves an accepted row
#   K the one count (#872): a removal counts once (the potion case: Accept hands over 3, not 6); a refused Accept (50
#     added items) saves nothing; a decline keeps the other gifts' counts; two Accepts of one item at once
#   S size (#942): a gift whose sheet entry is too big for the receiver's sheet (1500 characters): give and ask 400 with
#     server.gift.tooBig and no row; such a row stored before the fix: Accept 400, stays pending, nothing else changes;
#     an &-padded item just under the item column's 4096 bytes and 1400 characters gives and stores
#   5 reads: members, a private sheet's rows (D17a), outsiders, another campaign, signed out, the DM, the board links
#     403, the records API nothing
#   6 Pip leaves the campaign on D&D Beyond (the access re-check): his pending gift's accept 404 and gone, a GET deletes
#     his other stale rows, his accepted gift stays and still subtracts, the old campaign no longer sees his rows
# Stands in for D&D Beyond with saved answers written into DDB_FIXTURES (characters 900000801-807, the invented
# campaigns Gift Hollow and Far Shore), removed at the end (.gitignore keeps them out of git if a run is cut short).
# Accounts made by the test superuser (REVIEW.md R11). Run: python3 tools/test/web/giftstest.py [server URL], or
# bash tools/verify.sh giftstest. Needs a server started with DDB_FIXTURES set (tools/devserver.sh). Run it once per
# server start: the server remembers D&D Beyond's answers for 5 minutes, so a second run soon after finds Pip out of
# the campaign (the set-up check then fails).
import copy, json, os, sys, threading, time, urllib.parse, uuid
from datetime import datetime, timezone, timedelta
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from screenjoin import screen_join
from _http import req, _su, user, check, all_ok   # the shared test helpers (#534)
D = os.environ.get('DDB_FIXTURES') or os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'ddb')
SU = _su(); q = urllib.parse.quote
ago = lambda days: (datetime.now(timezone.utc) - timedelta(days=days)).strftime('%Y-%m-%d %H:%M:%S.000Z')
HOLLOW, FAR, DMU = 900200801, 900200802, 900100801
base = json.load(open(os.path.join(D, '900000001.json')))
def answer(cid, name, camp):   # one saved D&D Beyond answer: a character in a campaign (or none)
    a = copy.deepcopy(base); d = a['data']; d['id'] = cid; d['name'] = name; d['userId'] = 900100000 + cid % 1000
    d['campaign'] = dict(d['campaign'], id=camp, name='Gift Hollow' if camp == HOLLOW else 'Far Shore', dmUserId=DMU, description='', characters=[]) if camp else None
    json.dump(a, open(os.path.join(D, '%d.json' % cid), 'w'))
IDS = range(900000801, 900000808)
gone_files = lambda: [os.remove(os.path.join(D, '%d.json' % c)) for c in IDS if os.path.exists(os.path.join(D, '%d.json' % c))]

ARROWS = {'id': 501, 'name': 'Arrows', 'qty': 60, 'filter': 'Weapon', 'type': 'Ammunition', 'weight': 0.05}
POTION = {'id': 502, 'name': 'Potion of Healing', 'qty': 1, 'filter': 'Potion', 'desc': 'You regain 2d4 + 2 Hit Points.'}
PACK = [{'id': 503, 'name': 'Backpack', 'qty': 1, 'isContainer': True}, {'id': 504, 'name': 'Rope', 'qty': 1, 'cont': 503}, {'id': 505, 'name': 'Pouch', 'qty': 1, 'isContainer': True},
        {'id': 506, 'name': 'Ring of Protection', 'qty': 1, 'attune': True, 'attuned': True, 'equipped': True, 'magic': True}]
ROPE = 'add-mabc1234wxyz'
def sheet(ddb, *items, **extra): return dict({'id': ddb, 'inventory': list(items)}, **extra)

def mk(tok, owner, ddb, data, vis='party'):
    s, c = req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': owner, 'data': data, 'visibility': vis}, tok)
    return c if s == 200 else {'id': 'x' * 15, 'err': c}
setdata = lambda tok, c, data: req('PATCH', '/api/collections/characters/records/' + c['id'], {'data': data}, tok)[0]
# each request is its own (?n=): the very same one twice at once, or within a second, is a double-click, one gift (server/twins.go; twicetest)
give = lambda tok, frm, to, src, qty, **kw: req('POST', '/api/gifts?n=' + uuid.uuid4().hex, dict({'from': frm['id'], 'to': to['id'], 'src': str(src), 'qty': qty}, **kw), tok)
take = lambda tok, by, frm, src, qty: req('POST', '/api/gifts/take?n=' + uuid.uuid4().hex, {'by': by['id'], 'from': frm['id'], 'src': str(src), 'qty': qty}, tok)
act = lambda tok, gid, what: req('POST', '/api/gifts/%s/%s' % (gid, what), {}, tok)
cancel = lambda tok, gid: req('DELETE', '/api/gifts/' + gid, tok=tok)
listed = lambda tok, c: req('GET', '/api/gifts/char/' + c['id'], tok=tok)
row = lambda gid: req('GET', '/api/collections/item_gifts/records/' + gid, tok=SU)
gid = lambda r: (r[1].get('gift') or {}).get('id', 'none') if r[0] == 200 and isinstance(r[1], dict) else 'none'
def ids(tok, c, part=None):
    s, r = listed(tok, c)
    if s != 200: return None
    return [x['id'] for k in ([part] if part else ['in', 'out', 'asks']) for x in r.get(k, [])]
def wipe():
    for x in req('GET', '/api/collections/item_gifts/records?perPage=500', tok=SU)[1].get('items', []): req('DELETE', '/api/collections/item_gifts/records/' + x['id'], tok=SU)

try:
    for cid, n, camp in ((900000801, 'Corwin', HOLLOW), (900000802, 'Pip', HOLLOW), (900000803, 'Bree', HOLLOW), (900000804, 'Bob', HOLLOW),
                         (900000805, 'Oz', FAR), (900000806, 'Nim', None), (900000807, 'Una', HOLLOW)): answer(cid, n, camp)
    R = str(int(time.time()))[-6:]
    (tc, ic), (tp, ip), (tb, ib), (tbo, ibo), (to, io), (tu, iu), (td, idd), (tx, ix) = [user('gift' + x + R) for x in ('corwin', 'pip', 'bree', 'bob', 'oz', 'una', 'dm', 'out')]
    corwin = mk(tc, ic, 900000801, sheet(900000801, ARROWS, POTION, *PACK, campaign='Far Shore'))
    pip = mk(tp, ip, 900000802, sheet(900000802))
    bree = mk(tb, ib, 900000803, sheet(900000803, dict(ARROWS, id=601, qty=30)))
    bob = mk(tbo, ibo, 900000804, sheet(900000804, dict(POTION, id=701, qty=5)), vis='private')
    oz = mk(to, io, 900000805, sheet(900000805))
    nim = mk(tp, ip, 900000806, sheet(900000806, dict(ARROWS, id=801)))   # Pip's player's second character, in no campaign
    una = mk(tu, iu, 900000807, sheet(900000807, dict(ARROWS, id=901)))   # never verified
    for c in (corwin, pip, bree, bob, oz, nim): req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)
    # Corwin's tracker: a rope added in the app, and a campaign id that must not count
    s1, _ = req('POST', '/api/collections/play/records', {'character': corwin['id'], 'state': {'campaign': str(FAR), 'addm': {ROPE: {'inv': {'name': 'Rope, hempen', 'qty': 3, 'added': True}, 'had': 0, 'at': 1, 't': 1}}}}, tc)
    s2, tb_ = req('GET', '/api/collections/tables/records?filter=' + q("kind='campaign' && campaign='%d'" % HOLLOW), tok=SU)
    T = ((tb_.get('items') or [{}])[0]).get('id', '')
    req('PATCH', '/api/collections/tables/records/' + T, {'dm': idd, 'dm_ddb_user': DMU, 'dm_checked': ago(0)}, SU)
    check('(set-up: six characters from D&D Beyond in their campaigns, Corwin\'s tracker, the campaign table with its DM)',
          all(not c.get('err') for c in (corwin, pip, bree, bob, oz, nim, una)) and corwin.get('campaign') == pip.get('campaign') == str(HOLLOW) and oz.get('campaign') == str(FAR) and nim.get('campaign') == '' and s1 == 200 and T,
          [corwin.get('campaign'), pip.get('campaign'), oz.get('campaign'), nim.get('campaign'), s1, T, corwin.get('err')])

    # ── 1 Gifts ──
    r = give(tc, corwin, pip, 501, 2); G1 = gid(r)
    check('1 Corwin gives Pip 2 arrows: pending', r[0] == 200 and r[1]['gift']['state'] == 'pending', r)
    s, l = listed(tp, pip); g = next((x for x in l.get('in', []) if x['id'] == G1), {}) if s == 200 else {}
    check('1 …Pip sees it, with the item copied (no description) and 2 left', g.get('qty') == 2 and g.get('left') == 2 and g.get('item', {}).get('name') == 'Arrows' and 'desc' not in g.get('item', {}) and g.get('fromName') == 'Corwin' and 'by' not in g, g or [s, l])
    x = row(G1)[1]; check('1 …stored with the server\'s campaign (not the one in Corwin\'s sheet or tracker), fromBase 60, by Corwin\'s account', x.get('campaign') == str(HOLLOW) and x.get('fromBase') == 60 and x.get('by') == ic, x)
    r = act(tp, G1, 'accept'); check('1 Pip accepts', r[0] == 200 and r[1]['gift']['state'] == 'accepted', r)
    check('1 …an accepted gift can\'t be withdrawn (404)', cancel(tc, G1)[0] == 404)
    G2 = gid(give(tc, corwin, pip, 501, 1)); s = act(tp, G2, 'decline')[0]
    check('1 Pip refuses another: gone', s == 200 and row(G2)[0] == 404, s)
    G3 = gid(give(tc, corwin, pip, 501, 1))
    check('1 …Pip can\'t withdraw Corwin\'s gift (404); Corwin can', cancel(tp, G3)[0] == 404 and cancel(tc, G3)[0] == 200 and row(G3)[0] == 404)
    r = give(tc, corwin, pip, ROPE, 2); GR = gid(r)
    check('1 an item added in the app (a rope) can be given', r[0] == 200 and row(GR)[1].get('fromBase') == 3, r)
    check('1 …but not more than the 3 there are', give(tc, corwin, bree, ROPE, 2)[0] == 400)
    r = give(tc, corwin, pip, 506, 1); it = row(gid(r))[1].get('item') or {}
    check('1 an attuned, worn ring arrives unattuned and unequipped, still needing attunement (D10)', r[0] == 200 and it.get('attune') is True and 'attuned' not in it and it.get('equipped') is False, [r, it])
    cancel(tc, gid(r))
    r = give(tc, corwin, pip, 503, 1); check('1 a container holding items: 400', r[0] == 400, r)
    r = give(tc, corwin, pip, 505, 1); check('1 an empty pouch: fine', r[0] == 200, r); cancel(tc, gid(r))
    r = give(tc, corwin, pip, 501, 59); check('1 59 arrows of 60 with 2 given: 400', r[0] == 400 and 'that many' in json.dumps(r[1]), r)
    out = []
    th = [threading.Thread(target=lambda: out.append(give(tc, corwin, pip, 501, 30))) for _ in range(2)]
    [t.start() for t in th]; [t.join() for t in th]
    check('1 two gives of 30 of the 58 left at the same moment: one goes through, the other 400', sorted(o[0] for o in out) == [200, 400], [o[0] for o in out])
    for o in out: o[0] == 200 and cancel(tc, gid(o))
    GP = gid(give(tc, corwin, pip, 502, 1))
    setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))   # Corwin drinks the potion on D&D Beyond and syncs
    r = act(tp, GP, 'accept'); check('1 Corwin used up the potion on D&D Beyond: Pip\'s accept 400 with Corwin\'s name, and the row goes', r[0] == 400 and 'Corwin no longer has it' in json.dumps(r[1]) and row(GP)[0] == 404, r)

    setdata(tc, corwin, sheet(900000801, ARROWS, dict(POTION, qty=2), *PACK)); GQ = gid(give(tc, corwin, pip, 502, 2))
    setdata(tc, corwin, sheet(900000801, ARROWS, dict(POTION, qty=1), *PACK))   # Corwin drinks one of the two on D&D Beyond
    r = act(tp, GQ, 'accept'); x = row(GQ)[1]
    check('1 2 potions given, 1 drunk on D&D Beyond: Pip\'s accept gets 1 (the row stored with qty 1)', r[0] == 200 and r[1]['gift']['qty'] == 1 and x.get('qty') == 1 and x.get('state') == 'accepted', [r, x])
    check('1 …and Corwin has none left to give', give(tc, corwin, bree, 502, 1)[0] == 400)

    # an added item's uses at the table, taken into its count at a sync (play.state addm entry spent, engine §2
    # addSpend), are play, not a removal: the gift counts from before them, as the sheet does
    ROPE5 = 'add-mrope5uses01'
    def setaddm(entry):
        pr = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % corwin['id']), tok=SU)[1]['items'][0]
        st = pr['state']; st.setdefault('addm', {})[ROPE5] = entry
        return req('PATCH', '/api/collections/play/records/' + pr['id'], {'state': st}, SU)[0]
    s5 = setaddm({'inv': {'name': 'Silk rope', 'qty': 5, 'added': True}, 'had': 0, 'at': 2, 't': 2})
    r = give(tc, corwin, pip, ROPE5, 2); G5 = gid(r)
    check('1 5 added silk rope, 2 given (fromBase 5)', s5 == 200 and r[0] == 200 and row(G5)[1].get('fromBase') == 5, r)
    setaddm({'inv': {'name': 'Silk rope', 'qty': 3, 'added': True}, 'had': 0, 'at': 2, 't': 3, 'spent': 2})   # 2 used, taken in at a sync
    r = give(tc, corwin, bree, ROPE5, 1); G6 = gid(r)
    check('1 …2 used at the table and taken in at a sync: a further give of 1 is allowed', r[0] == 200, r)
    check('1 …but not one more (5 − 2 given − 2 used − 1 given)', give(tc, corwin, bree, ROPE5, 1)[0] == 400)
    r = act(tp, G5, 'accept')
    check('1 …and Pip\'s accept of the 2 isn\'t refused (still 2)', r[0] == 200 and r[1]['gift']['qty'] == 2, r)
    cancel(tc, G6)

    # ── 2 Campaign ──
    check('2 a receiver in another campaign: 404', give(tc, corwin, oz, 501, 1)[0] == 404)
    check('2 …also with that campaign sent in the body: 404', give(tc, corwin, oz, 501, 1, campaign=str(FAR))[0] == 404)
    check('2 a receiver in no campaign: 404', give(tc, corwin, nim, 501, 1)[0] == 404)
    r = give(tp, nim, pip, 801, 1); check('2 your own character in no campaign: 400 "Join a D&D Beyond campaign"', r[0] == 400 and 'Join a D&D Beyond campaign' in json.dumps(r[1]), r)
    check('2 an unverified character giving, or receiving: 404', give(tu, una, pip, 901, 1)[0] == 404 and give(tc, corwin, una, 501, 1)[0] == 404)
    check('2 giving from someone else\'s character: 404', give(tp, corwin, pip, 501, 1)[0] == 404)
    check('2 Pip opening Oz\'s gifts (another campaign): 404', listed(tp, oz)[0] == 404)

    # ── 3 Take requests ──
    r = take(tp, pip, corwin, 501, 2); A1 = gid(r)
    check('3 Pip asks Corwin for 2 arrows: a pending request', r[0] == 200 and r[1]['gift'].get('ask') is True, r)
    s, l = listed(tc, corwin); check('3 …Corwin sees it among his requests', s == 200 and A1 in [x['id'] for x in l.get('asks', [])], l)
    check('3 …Pip\'s own accept on it 404, Bree\'s 404, Corwin\'s cancel 404', act(tp, A1, 'accept')[0] == 404 and act(tb, A1, 'accept')[0] == 404 and cancel(tc, A1)[0] == 404)
    r = act(tc, A1, 'accept'); check('3 Corwin gives: accepted, and it now counts as given', r[0] == 200 and A1 in (ids(tp, pip, 'in') or []), r)
    AB = gid(take(tp, pip, bree, 601, 40)); r = act(tb, AB, 'accept')
    check('3 Pip asks Bree for 40 of her 30 arrows: Give hands over 30 (stored qty 30)', r[0] == 200 and r[1]['gift']['qty'] == 30 and row(AB)[1].get('qty') == 30, r)
    cancel(tp, AB); req('DELETE', '/api/collections/item_gifts/records/' + AB, tok=SU)
    A2 = gid(take(tp, pip, corwin, 501, 1)); check('3 Corwin refuses one: gone', act(tc, A2, 'decline')[0] == 200 and row(A2)[0] == 404)
    A3 = gid(take(tp, pip, corwin, 501, 1)); check('3 Pip cancels his own: gone', cancel(tp, A3)[0] == 200 and row(A3)[0] == 404)
    check('3 asking for an item not on Corwin\'s sheet: 404', take(tp, pip, corwin, 999, 1)[0] == 404)
    check('3 asking Bob (a private sheet) for his potion: 404', take(tp, pip, bob, 701, 1)[0] == 404)
    check('3 asking with someone else\'s character: 404', take(tp, bree, corwin, 501, 1)[0] == 404)
    asks = [take(tp, pip, corwin, 501, 1) for _ in range(5)]; r = take(tp, pip, corwin, 501, 1)
    check('3 five open requests are fine, the 6th: 400', all(a[0] == 200 for a in asks) and r[0] == 400, [a[0] for a in asks] + [r])
    for a in asks[1:]: cancel(tp, gid(a))
    setdata(tc, corwin, sheet(900000801, *PACK))   # Corwin loses his arrows on D&D Beyond and syncs
    r = act(tc, gid(asks[0]), 'accept'); check('3 the arrows removed on D&D Beyond before Give: 400 "You no longer have it", the request goes', r[0] == 400 and 'no longer have it' in json.dumps(r[1]) and row(gid(asks[0]))[0] == 404, r)
    setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))

    # ── 4 Caps ──
    wipe()
    sent = [give(tc, corwin, bree if i % 2 else bob, 501, 1)[0] for i in range(20)]; r = give(tc, corwin, pip, 501, 1)
    check('4 twenty open gifts from one account are fine, the 21st: 400', sent == [200] * 20 and r[0] == 400 and '20 gifts' in json.dumps(r[1]), [sent, r])
    setdata(tc, corwin, sheet(900000801, dict(ARROWS, qty=0), *PACK))   # Corwin sets his arrows to 0: all 20 gifts are at 0
    r = give(tc, corwin, pip, 505, 1); check('4 …his count set to 0 (every gift at 0): the 21st still 400 (#846)', r[0] == 400 and '20 gifts' in json.dumps(r[1]), r)
    setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))
    r = give(tc, corwin, pip, 501, 1); check('4 …and with the count back: still 400', r[0] == 400, r)
    setdata(tc, corwin, sheet(900000801, dict(ARROWS, qty=0), *PACK)); listed(tc, corwin)
    left0 = [x for x in req('GET', '/api/collections/item_gifts/records?perPage=500', tok=SU)[1].get('items', []) if x.get('from') == corwin['id']]
    r = give(tc, corwin, pip, 505, 1)
    check('4 …gifts at 0 (which no sheet shows) go when the list is read, so the slots free up', not left0 and r[0] == 200, [len(left0), r])
    wipe(); setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))
    GA0, GB0 = gid(give(tc, corwin, pip, 501, 2)), gid(give(tc, corwin, bree, 501, 2))
    setdata(tc, corwin, sheet(900000801, dict(ARROWS, qty=58), *PACK))   # Corwin records the gift to Pip on D&D Beyond
    ids(tp, pip); s, l = listed(tb, bree); b = next((x for x in l.get('in', []) if x['id'] == GB0), {}) if s == 200 else {}
    check('4 …a gift recorded on D&D Beyond goes, and its removal isn\'t taken again from the next gift (Bree\'s 2 still 2)', row(GA0)[0] == 404 and b.get('left') == 2 and act(tb, GB0, 'accept')[1].get('gift', {}).get('qty') == 2, [row(GA0)[0], b])
    setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))
    wipe(); setdata(tc, corwin, sheet(900000801, ARROWS, *PACK))
    s1 = [give(tc, corwin, pip, 501, 1)[0] for _ in range(15)] + [give(tb, bree, pip, 601, 1)[0] for _ in range(5)]
    r = give(tb, bree, pip, 601, 1)
    check('4 twenty open gifts to one account are fine, the 21st: 400', s1 == [200] * 20 and r[0] == 400 and 'That player has 20' in json.dumps(r[1]), [s1, r])
    wipe()

    # ── H A Hidden sheet (#844): Bree goes Hidden with a gift from Corwin; Bob is a fellow member, Pip's player the co-DM ──
    GH = gid(give(tc, corwin, bree, 501, 3))
    sv, bv = req('PATCH', '/api/collections/characters/records/' + bree['id'], {'visibility': 'hidden'}, tb)
    sc, tv = req('PATCH', '/api/collections/tables/records/' + T, {'codm': ip}, SU)
    check('(set-up H: Bree Hidden with a gift from Corwin; Pip\'s player seated co-DM)', GH != 'none' and bv.get('visibility') == 'hidden' and tv.get('codm') == ip, [GH, sv, bv.get('visibility'), sc, tv.get('codm')])
    check('H Bree\'s gifts: 404 for Bob (a member) and the co-DM', listed(tbo, bree)[0] == 404 and listed(tp, bree)[0] == 404, [listed(tbo, bree)[0], listed(tp, bree)[0]])
    check('H …Bree herself and the DM still see her gift', GH in (ids(tb, bree, 'in') or []) and GH in (ids(td, bree, 'in') or []))
    lb, lp = ids(tbo, corwin), ids(tp, corwin)
    check('H Corwin\'s list: the gift to Bree gone for Bob and the co-DM, there for Corwin and the DM', lb is not None and lp is not None and GH not in lb + lp and GH in (ids(tc, corwin, 'out') or []) and GH in (ids(td, corwin, 'out') or []), [GH, lb, lp])
    t1, t2 = take(tp, pip, bree, 601, 1)[0], take(tp, pip, bree, 999, 1)[0]
    check('H a take request to Hidden Bree: 404 for an item she has and one she hasn\'t (no oracle)', t1 == t2 == 404, [t1, t2])
    check('H a gift to Hidden Bree: 404', give(tc, corwin, bree, 501, 1)[0] == 404)
    req('PATCH', '/api/collections/characters/records/' + bree['id'], {'visibility': 'party'}, tb); req('PATCH', '/api/collections/tables/records/' + T, {'codm': ''}, SU)
    check('H …back to Party: Bob sees her gift again', GH in (ids(tbo, bree, 'in') or []))
    wipe()

    # ── R Races (#845): Accept and Take back, Give and Refuse, fired together ──
    def race(a, b):
        out = {}
        th = [threading.Thread(target=lambda k=k, f=f: out.__setitem__(k, f())) for k, f in (('a', a), ('b', b))]
        [t.start() for t in th]; [t.join() for t in th]
        return out['a'][0], out['b'][0]
    bad = []
    for i in range(10):
        g = gid(give(tb, bree, pip, 601, 1)); sa, sd = race(lambda: act(tp, g, 'accept'), lambda: cancel(tb, g))
        x = row(g); acc = x[0] == 200 and x[1].get('state') == 'accepted'
        if (sa == 200 and sd == 200) or (sa == 200) != acc or g == 'none': bad.append(('gift', i, g, sa, sd, x[0]))
    for i in range(5):
        g = gid(take(tp, pip, bree, 601, 1)); sa, sd = race(lambda: act(tb, g, 'accept'), lambda: act(tb, g, 'decline'))
        x = row(g); acc = x[0] == 200 and x[1].get('state') == 'accepted'
        if (sa == 200 and sd == 200) or (sa == 200) != acc or g == 'none': bad.append(('ask', i, g, sa, sd, x[0]))
    check('R 10 Accepts against Take back and 5 Gives against Refuse: never both 200, every 200 Accept leaves its row accepted', not bad, bad)
    wipe()

    # ── K The one count (#872): a removal counts once, a refused Accept saves nothing, a decline keeps the rest ──
    POT = lambda n: setdata(tc, corwin, sheet(900000801, ARROWS, dict(POTION, qty=n), *PACK))
    left_of = lambda tok, c, g, part: next((x.get('left') for x in (listed(tok, c)[1] or {}).get(part, []) if x['id'] == g), None)
    POT(9); K1 = gid(give(tc, corwin, pip, 502, 3)); a1 = act(tp, K1, 'accept')[0]
    POT(6)   # Corwin records the gift to Pip on D&D Beyond
    K2 = gid(give(tc, corwin, bree, 502, 6)); POT(3)   # gives Bree the other 6, then drinks 3
    lk = left_of(tb, bree, K2, 'in'); r = act(tb, K2, 'accept')
    check('K 9 potions, 3 to Pip (recorded on D&D Beyond: 6), the other 6 to Bree, 3 drunk: Bree\'s gift shows 3 and her Accept hands over 3, not 6',
          a1 == 200 and lk == 3 and r[0] == 200 and r[1]['gift']['qty'] == 3, [a1, lk, r])
    check('K …and Corwin has none left to give', give(tc, corwin, pip, 502, 1)[0] == 400)
    wipe()
    # Pip's tracker at 50 added items: his Accept is refused, three times, and nothing it touched is saved
    POT(5); KR = gid(give(tc, corwin, pip, 502, 3)); POT(8); KX = gid(give(tc, corwin, bree, 502, 4)); POT(4)
    snap = lambda: [(row(g)[1].get('qty'), row(g)[1].get('fromBase'), row(g)[1].get('state')) for g in (KR, KX)] + [left_of(tc, corwin, g, 'out') for g in (KR, KX)]
    before = snap()
    full = {'add-k%011d' % i: {'inv': {'name': 'Pebble %d' % i, 'qty': 1, 'added': True}, 'had': 0, 'at': 1, 't': 1} for i in range(50)}
    pl = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % pip['id']), tok=SU)[1].get('items', [])
    sp = req('PATCH', '/api/collections/play/records/' + pl[0]['id'], {'state': {'addm': full}}, SU)[0] if pl else req('POST', '/api/collections/play/records', {'character': pip['id'], 'state': {'addm': full}}, SU)[0]
    tries = [act(tp, KR, 'accept') for _ in range(3)]
    check('K Pip at 50 added items presses Accept three times on a partly used gift: 400 each time, and both gifts stay as they were (no rebase saved)',
          sp == 200 and before == [(3, 5, 'pending'), (4, 8, 'pending'), 2, 1] and all(t[0] == 400 and 'added' in json.dumps(t[1]).lower() for t in tries) and snap() == before, [sp, before, [t[0] for t in tries], snap()])
    pl = req('GET', '/api/collections/play/records?filter=' + q("character='%s'" % pip['id']), tok=SU)[1].get('items', [])
    pl and req('PATCH', '/api/collections/play/records/' + pl[0]['id'], {'state': {}}, SU)
    wipe()
    # a decline of a partly used gift: the removal it took stays used, so the accepted gift keeps counting whole
    POT(10); KB = gid(give(tc, corwin, bree, 502, 4)); KA = gid(give(tc, corwin, pip, 502, 4)); act(tp, KA, 'accept'); POT(7)
    lb, la = left_of(tc, corwin, KB, 'out'), left_of(tc, corwin, KA, 'out'); d = act(tb, KB, 'decline')[0]
    check('K 10 potions, 4 to Bree (pending) and 4 to Pip (accepted), 3 drunk: Bree declines, Pip\'s gift still takes 4 off (Corwin has 3 to give, not 6)',
          (lb, la) == (1, 4) and d == 200 and left_of(tc, corwin, KA, 'out') == 4 and give(tc, corwin, bree, 502, 4)[0] == 400 and give(tc, corwin, bree, 502, 3)[0] == 200, [lb, la, d, left_of(tc, corwin, KA, 'out')])
    wipe()
    # two Accepts of two gifts of one item at the same moment
    bad = []
    for i in range(5):
        POT(6); g1, g2 = gid(give(tc, corwin, pip, 502, 3)), gid(give(tc, corwin, bree, 502, 3)); POT(4)
        out = {}
        th = [threading.Thread(target=lambda k=k, t=t, g=g: out.__setitem__(k, act(t, g, 'accept'))) for k, t, g in (('p', tp, g1), ('b', tb, g2))]
        [t.start() for t in th]; [t.join() for t in th]
        got = sum(o[1]['gift']['qty'] for o in out.values() if o[0] == 200)
        lefts = [x.get('left', 0) for x in (listed(tc, corwin)[1] or {}).get('out', [])]
        if got > 4 or sum(lefts) > 4: bad.append((i, [o[0] for o in out.values()], got, lefts))
        wipe()
    check('K two Accepts of two gifts of one item at once (6 potions, 3 and 3, then 2 drunk): never more than 4 handed over or still given', not bad, bad)
    POT(1)

    # ── S How big a gift may be (#942) ──
    rows_n = lambda: len(req('GET', '/api/collections/item_gifts/records?perPage=500', tok=SU)[1].get('items', []))
    pad = lambda c, k: [c * 100] * (k // 100) + ([c * (k % 100)] if k % 100 else [])
    BIG = {'id': 510, 'name': 'Padded Sword', 'qty': 1, 'filter': 'Weapon', 'props': pad('p', 1500)}   # ~1,600 characters: under 4096, over the sheet's 1500
    # the stored copy as giftItem makes it, in PocketBase's bytes (UTF-8, & as a 6-byte \u0026): just under 4096
    amp = lambda k: {'name': 'Amp Charm', 'props': pad('&', k), 'qty': 1, 'equipped': False, 'isContainer': False}
    abytes = lambda it: len(json.dumps(it, separators=(',', ':'), ensure_ascii=False).encode()) + 5 * json.dumps(it).count('&')
    k = max(k for k in range(1, 700) if abytes(amp(k)) <= 4096)
    AMP = {'id': 511, 'name': 'Amp Charm', 'qty': 1, 'props': pad('&', k)}
    setdata(tc, corwin, sheet(900000801, ARROWS, dict(POTION, qty=5), *PACK, BIG, AMP))
    n0 = rows_n(); rg, ra = give(tc, corwin, pip, 510, 1), take(tp, pip, corwin, 510, 1)
    check('S a gift too big for the receiver\'s sheet: give and ask 400 with the tooBig text, and no row stored',
          rg[0] == ra[0] == 400 and all('too many details' in json.dumps(r[1], ensure_ascii=False) for r in (rg, ra)) and rows_n() == n0, [rg, ra, n0, rows_n()])
    r = give(tc, corwin, pip, 511, 1); x = row(gid(r))[1].get('item') or {}
    check('S an &-padded item just under 4096 bytes and 1400 characters: gives (200) and stores whole', r[0] == 200 and x.get('props') == AMP['props'] and 4090 < abytes(x) <= 4096, [r[0], abytes(x), k])
    cancel(tc, gid(r))
    # an item with properties that aren't texts (sent past the form): the gift keeps the texts only (26 Dec 2026)
    setdata(tc, corwin, sheet(900000801, ARROWS, dict(POTION, qty=5), *PACK, BIG, AMP, {'id': 512, 'name': 'Odd Blade', 'qty': 1, 'filter': 'Weapon', 'damage': '1d6', 'dmgType': {'toString': 1, 'valueOf': 1}, 'props': [1, 'Finesse', None, {'a': 1}]}))
    r = give(tc, corwin, pip, 512, 1); x = row(gid(r))[1].get('item') or {}
    check('S an item with a number among its properties: the gift keeps the texts only', r[0] == 200 and x.get('props') == ['Finesse'] and x.get('dmgType') == {}, [r, x])
    cancel(tc, gid(r))
    # a row stored before the fix: 3 potions to Pip carrying the big sword (given at 4), beside a gift of 2 to Bree; 2 drunk:
    # without the check its Accept would hand over 2 and move Bree's fromBase (#872's rebase)
    KS = gid(give(tc, corwin, bree, 502, 2))
    so, old = req('POST', '/api/collections/item_gifts/records', {'campaign': str(HOLLOW), 'from': corwin['id'], 'to': pip['id'], 'fromName': 'Corwin', 'state': 'pending', 'src': '502', 'qty': 3, 'fromBase': 4,
        'item': dict({k: v for k, v in BIG.items() if k != 'id'}, qty=3, equipped=False, isContainer=False), 'by': ic}, SU)
    POT(3); sheet0 = req('GET', '/api/collections/characters/records/' + corwin['id'], tok=SU)[1].get('data')
    snap = lambda: [(row(g)[1].get('qty'), row(g)[1].get('fromBase'), row(g)[1].get('state')) for g in (old.get('id', 'none'), KS)]
    before = snap(); r = act(tp, old.get('id', 'none'), 'accept')
    check('S …Pip\'s Accept of it: 400 with the same text; it stays pending, Bree\'s gift and Corwin\'s sheet unchanged',
          so == 200 and before == [(3, 4, 'pending'), (2, 5, 'pending')] and r[0] == 400 and 'too many details' in json.dumps(r[1], ensure_ascii=False)
          and snap() == before and req('GET', '/api/collections/characters/records/' + corwin['id'], tok=SU)[1].get('data') == sheet0, [so, before, r, snap()])
    check('S …Corwin can still withdraw it', cancel(tc, old.get('id', 'none'))[0] == 200)
    wipe(); POT(1)

    # ── 5 Reads ──
    GA = gid(give(tc, corwin, pip, 501, 2)); GB = gid(give(tbo, bob, corwin, 701, 1)); GC = gid(give(tb, bree, pip, 601, 1))
    check('5 Bree (same campaign) sees Corwin\'s gift to Pip', GA in (ids(tb, corwin, 'out') or []))
    check('5 Bob (private sheet) gives to Corwin: Pip\'s view of Corwin doesn\'t show it', GB not in (ids(tp, corwin) or [GB]) and GA in (ids(tp, corwin) or []))
    check('5 …Corwin\'s own view and the DM\'s do', GB in (ids(tc, corwin, 'in') or []) and GB in (ids(td, corwin, 'in') or []))
    check('5 the DM sees every row on each sheet', set(ids(td, pip) or []) == {GA, GC} and set(ids(td, corwin) or []) == {GA, GB})
    check('5 an outsider and a player of another campaign: 404', listed(tx, corwin)[0] == 404 and listed(to, corwin)[0] == 404)
    req('PATCH', '/api/collections/characters/records/' + corwin['id'], {'visibility': 'public'}, tc)
    check('5 Corwin\'s sheet public: a signed-in outsider still 404, signed out 401', listed(tx, corwin)[0] == 404 and listed(None, corwin)[0] == 401)
    req('PATCH', '/api/collections/characters/records/' + corwin['id'], {'visibility': 'party'}, tc)
    s, m = req('POST', '/api/tables', {'name': 'Gift board', 'dm': True}, td); BT = (m.get('table') or {}).get('id', '')
    s, L = req('POST', '/api/board/link', {'table': BT}, td); GT = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
    s, L = req('POST', '/api/board/link', {'table': BT, 'kind': 'spectator'}, td); SP = screen_join(req, _su, {'code': L.get('code')})[1].get('token')
    for who, tok in (('a tablet', GT), ('a spectator', SP)):
        got = [listed(tok, corwin)[0], give(tok, corwin, pip, 501, 1)[0], take(tok, pip, corwin, 501, 1)[0], act(tok, GA, 'accept')[0], act(tok, GA, 'decline')[0], cancel(tok, GA)[0]]
        check('5 %s board link: 403 on every route' % who, tok and got == [403] * 6, [bool(tok), got])
    s, l = req('GET', '/api/collections/item_gifts/records', tok=tp); s2, _ = req('GET', '/api/collections/item_gifts/records/' + GA, tok=tp)
    s3, _ = req('POST', '/api/collections/item_gifts/records', {'campaign': str(HOLLOW), 'from': corwin['id'], 'to': pip['id'], 'src': '501', 'qty': 1, 'state': 'accepted'}, tp)
    s4, _ = req('PATCH', '/api/collections/item_gifts/records/' + GA, {'state': 'accepted'}, tc)
    check('5 the records API gives nothing: list, view, create, change', s in (200, 403) and GA not in json.dumps(l) and s2 in (403, 404) and s3 in (400, 403) and s4 in (403, 404), [s, s2, s3, s4])

    # ── 6 Pip leaves the campaign (the access re-check reads D&D Beyond again) ──
    check('6 (before: an accepted gift to Pip)', act(tp, GA, 'accept')[0] == 200)
    # partly used pending gifts to Pip, each beside an accepted gift of the same item (#872: the two deletes below settle,
    # so the accepted gift keeps its count): Corwin 60 → 59, 3 to Pip, 57; Bree 2 to Corwin (accepted), 29, 3 to Pip, 27
    setdata(tc, corwin, sheet(900000801, dict(ARROWS, qty=59), *PACK)); GD = gid(give(tc, corwin, pip, 501, 3))
    setdata(tc, corwin, sheet(900000801, dict(ARROWS, qty=57), *PACK))
    cancel(tb, GC); BC = gid(give(tb, bree, corwin, 601, 2)); act(tc, BC, 'accept')
    setdata(tb, bree, sheet(900000803, dict(ARROWS, id=601, qty=29))); GE = gid(give(tb, bree, pip, 601, 3))
    setdata(tb, bree, sheet(900000803, dict(ARROWS, id=601, qty=27)))
    left_out = lambda tok, c, g: next((x.get('left') for x in (listed(tok, c)[1] or {}).get('out', []) if x['id'] == g), None)
    ga0, bc0 = left_out(tc, corwin, GA), left_out(tb, bree, BC)
    check('6 (before: Corwin\'s accepted 2 now count 1, Bree\'s accepted 2 count 1; the pending gifts to Pip 1 each)', (ga0, bc0) == (1, 1), [ga0, bc0])
    answer(900000802, 'Pip', None)
    req('PATCH', '/api/collections/characters/records/' + pip['id'], {'checked': ago(15)}, SU)
    req('POST', '/api/crons/access-recheck', {}, SU)
    end = time.time() + 60
    while time.time() < end and req('GET', '/api/collections/characters/records/' + pip['id'], tok=SU)[1].get('campaign') != '': time.sleep(0.5)
    check('6 (the re-check moves Pip out of Gift Hollow)', req('GET', '/api/collections/characters/records/' + pip['id'], tok=SU)[1].get('campaign') == '')
    check('6 Pip\'s accept of a gift from before: 404, and the row goes', act(tp, GD, 'accept')[0] == 404 and row(GD)[0] == 404)
    check('6 …a GET on Pip deletes his other stale pending rows', ids(tp, pip) is not None and row(GE)[0] == 404)
    check('6 …both deletes settle (#872): Bree\'s accepted gift to Corwin still counts 1', left_out(tb, bree, BC) == 1, left_out(tb, bree, BC))
    s, l = listed(tc, corwin); g = next((x for x in l.get('out', []) if x['id'] == GA), {}) if s == 200 else {}
    check('6 his accepted gift stays and still takes off what it did (1 arrow)', g.get('state') == 'accepted' and g.get('left') == ga0 == 1 and row(GA)[0] == 200, g or l)
    check('6 the DM and Bree no longer see Pip\'s rows (404); Pip\'s owner still does', listed(td, pip)[0] == 404 and listed(tb, pip)[0] == 404 and GA in (ids(tp, pip) or []))
finally:
    wipe(); gone_files()
sys.exit(0 if all_ok() else 1)
