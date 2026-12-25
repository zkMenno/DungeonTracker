# Server test: a DM's gift stays private to its sheet (#766 slice B: server/play_dm_strip.go, bound in
# server/record_hooks.go; the text route in pb_hooks/homebrew.pb.js; spec: project doc claude/homebrew-items-spec.md
# rev 3, "The strip", "Search guard" and "Acceptance checks"). Why: an accepted gift is an added item in the player's
# tracker, which the party (and on a Public sheet anyone) may read, so the server must take it out for everyone but the
# owner and its table's DM side until "Show to party" (D2, O7a), and no search may ask about it one question at a time.
#   1 Pip's private gift (Pip's sheet is Public and sits at T and at U): Pip, T's DM, T's seated co-DM and a superuser
#     read it whole; Bree (seated at T), U's DM, a signed-out visitor, characters?expand=play_via_character and
#     Bree's live update get no addm entry, added row, charges key, at or by key and no word of it; the rest stays
#   2 the search guard: 400 for state~, sort=state, @collection.play.state, play_via_character, dm_gifts_via_to,
#     item_pics homebrew.name and a live subscription with such a filter; the app's own filters pass
#   3 /text: Pip reads all 2,000 characters, Bree 404; "Show to party" on: Bree, U's DM and a visitor see the entry,
#     Bree reads the text, a signed-out visitor 401; the co-DM on a Hidden character's gift 404, the DM 200
#   5 passing it on: while it is private, giving it is refused with why and asking for it is the 404 of an item that isn't
#     there (also for its own DM); nothing of it in anyone's gift list; shown to the party both work; hidden again, an
#     open ask waits. An ordinary added item is given and asked for as before
#   6 removed: a used gift that its player took off the sheet leaves no word of its name (uses, charges, the change
#     list's snapshot, their times and makers) for Bree, U's DM, a visitor, an expand, a live update and the live message
#     when the character is deleted; Pip and T's DM side read the tracker whole. The same without the removal's marker (it
#     goes after 30 days). A name D&D Beyond lists keeps its count
#   4 only the sheet's owner may change play (the strip writes nothing back; play's updateRule)
# Accounts made by the test superuser (REVIEW.md R11); characters from the saved D&D Beyond answers (DDB_FIXTURES).
# Run: python3 tools/test/web/homebrewstriptest.py [server URL], or bash tools/verify.sh homebrewstriptest.
import os, sys, json, queue, random, threading, time, urllib.parse, urllib.request, functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from _http import _su, user, check, all_ok, B
import _http
ADDR = '10.253.%d.%d' % tuple(random.randint(1, 250) for _ in range(2))
req = functools.partial(_http.req, xff=ADDR)
SU = _su(); q = urllib.parse.quote
sfx = '%04d' % random.randint(0, 9999)
U = {n: user('hs' + n + sfx) for n in ('dm', 'codm', 'pip', 'bree', 'udm', 'hid')}
tok = lambda n: U[n][0]
mk = lambda n, ddb, vis: req('POST', '/api/collections/characters/records', {'ddb_id': ddb, 'owner': U[n][1], 'data': {'id': ddb}, 'visibility': vis}, tok(n))[1]
C = {n: mk(n, d, v) for n, d, v in (('pip', 900000002, 'public'), ('bree', 900000003, 'party'), ('codm', 900000040, 'party'), ('hid', 900000001, 'party'))}
s, m = req('POST', '/api/tables', {'name': 'Strip night', 'dm': True}, tok('dm')); T, CODE = m['table']['id'], m['code']
for n in ('codm', 'pip', 'bree', 'hid'): req('POST', '/api/tables/join', {'code': CODE, 'character': C[n]['id']}, tok(n))
s2, _ = req('POST', '/api/tables/codm', {'table': T, 'character': C['codm']['id']}, tok('dm'))
s3, m = req('POST', '/api/tables', {'name': 'Other night', 'dm': True}, tok('udm')); UT, UCODE = m['table']['id'], m['code']
s4, _ = req('POST', '/api/tables/join', {'code': m['code'], 'character': C['pip']['id']}, tok('pip'))
req('PATCH', '/api/collections/characters/records/' + C['hid']['id'], {'visibility': 'hidden'}, SU)   # Hidden (#806)
check('(set-up: Pip (Public) at T with Bree, a co-DM and a Hidden character; Pip at U too)', [s, s2, s3, s4] == [200] * 4, [s, s2, s3, s4])

NAME, TEXT = 'Flame Tongue Shortsword (homebrew)', 'Flames burst from the blade. ' + 'x' * 1971
s, m = req('POST', '/api/homebrew', {'table': T, 'name': NAME, 'filter': 'Weapon', 'rarity': 'Rare', 'charges': 3, 'text': TEXT}, tok('dm')); HB = (m or {}).get('item', {}).get('id', 'x' * 15)
gifts = (req('POST', '/api/homebrew/%s/give' % HB, {'table': T, 'to': [C['pip']['id'], C['hid']['id']]}, tok('dm'))[1] or {}).get('gifts', [])
G = next((g['id'] for g in gifts if g['to'] == C['pip']['id']), 'x' * 15); GH = next((g['id'] for g in gifts if g['to'] == C['hid']['id']), 'x' * 15)
s, a = req('POST', '/api/dmgifts/%s/accept' % G, {}, tok('pip'))
check('(set-up: the DM gives Pip "%s"; Pip accepts)' % NAME, s == 200 and a['gift']['item'].get('dm') is True and a['gift']['item'].get('tbl') == T, [s, a])

# Pip's tracker as the sheet saves it after accepting (engine §11 giftsSettle, §2 addSlim, §3 stampChanges)
now = int(time.time() * 1000); K = 'add-g' + G; USE = 'i_flame-tongue-shortsword-homebrew'
inv = dict(a['gift']['item'], id=K, qty=1, **{'from': 'Strip night'}, equipped=False, attuned=False, added=True)
rope = {'id': 'add-ropeaaaa0001', 'name': 'Rope', 'qty': 1, 'filter': 'Other Gear', 'added': True}
def state(party=False, **more):
    i = dict(inv, party=True, **more) if party else dict(inv, **more)
    return {'hp': 9, USE: 1, 'addm': {K: {'inv': i, 'had': 0, 'at': now, 't': now + 1}, rope['id']: {'inv': rope, 'had': 0, 'at': now - 5, 't': now - 4}},
            'added': [{'inv': {k: i[k] for k in ('id', 'name', 'qty', 'equipped', 'filter', 'added')}, 'had': 0, 'at': now},
                      {'inv': rope, 'had': 0, 'at': now - 5}],
            'pref': {'favs': ['Dagger', NAME], 'gearFav': ['a' + K]},   # the player's own settings: the owner's alone
            'at': {'addm.' + K: now + 1, USE: now + 2, 'hp': now}, 'by': {USE: 'dev1', 'hp': 'dev1'}}
s, P = req('POST', '/api/collections/play/records', {'character': C['pip']['id'], 'state': state()}, tok('pip')); PID = (P or {}).get('id', 'x' * 15)
check('(set-up: Pip\'s tracker holds the gift)', s == 200, [s, P])

def leaks(st):
    st = st or {}
    out = [k for k in (st.get('addm') or {}) if k == K] + [r['inv']['id'] for r in st.get('added') or [] if r.get('inv', {}).get('id') == K]
    out += [k for k in st if k == USE] + [k for k in (st.get('at') or {}) if K in k or k == USE] + [k for k in (st.get('by') or {}) if K in k or k == USE]
    if st.get('pref'): out.append('pref')
    return out + (['the name'] if 'Flame' in json.dumps(st) else [])
view = lambda t: req('GET', '/api/collections/play/records/' + PID, tok=t)
rest = lambda st: (st or {}).get('hp') == 9 and 'add-ropeaaaa0001' in ((st or {}).get('addm') or {}) and len((st or {}).get('added') or []) == 1

# ── 1 who reads it ──
for n, t in (('Pip', tok('pip')), ('T\'s DM', tok('dm')), ('T\'s seated co-DM', tok('codm')), ('a superuser', SU)):
    s, r = view(t); check('1 %s reads the gift whole' % n, s == 200 and K in r['state'].get('addm', {}) and r['state'].get(USE) == 1 and r['state']['at'].get(USE), [s, (r or {}).get('state')])
for n, t in (('Bree (seated at T)', tok('bree')), ('U\'s DM (Pip sits there too)', tok('udm')), ('a signed-out visitor', None)):
    s, r = view(t); st = (r or {}).get('state')
    check('1 %s gets no entry, row, charges, times, makers or name of it; the rest stays' % n, s == 200 and not leaks(st) and rest(st), [s, leaks(st), st])
s, r = req('GET', '/api/collections/characters/records/%s?expand=play_via_character&c=%s' % (C['pip']['id'], C['pip']['id']), tok=tok('bree'))
ex = ((r or {}).get('expand') or {}).get('play_via_character') or {}   # (one record: play's character is unique)
ex = ex[0] if isinstance(ex, list) and ex else ex
check('1 Bree: characters?expand=play_via_character carries no word of it', s == 200 and rest(ex.get('state')) and not leaks(ex.get('state')) and 'Flame' not in json.dumps(r), [s, ex])
s, r = req('GET', '/api/collections/play/records?c=%s&filter=%s' % (C['pip']['id'], q('character = "%s"' % C['pip']['id'])), tok=tok('bree'))
it = (r or {}).get('items') or [{}]
check('1 Bree: a list of Pip\'s tracker carries no word of it', s == 200 and not leaks(it[0].get('state')) and rest(it[0].get('state')), [s, it[:1]])

events = queue.Queue()
def listen():
    try:
        with urllib.request.urlopen(urllib.request.Request(B + '/api/realtime'), timeout=20) as f:
            name = None
            for raw in f:
                line = raw.decode().rstrip('\n')
                if line.startswith('event:'): name = line[6:].strip()
                elif line.startswith('data:'): events.put((name, json.loads(line[5:] or 'null')))
    except Exception as err: events.put(('error', str(err)))
def live(t, topic):
    threading.Thread(target=listen, daemon=True).start()
    name, d = events.get(timeout=10); cid = d.get('clientId') if name == 'PB_CONNECT' else None
    return cid, _http.req('POST', '/api/realtime', {'clientId': cid, 'subscriptions': [topic]}, t)[0]   # (from the stream's own address)
cid, s = live(tok('bree'), 'play/' + PID)
req('PATCH', '/api/collections/play/records/' + PID, {'state': dict(state(), hp=8)}, tok('pip'))
got = None; end = time.time() + 5
while time.time() < end and got is None:
    try: name, d = events.get(timeout=1)
    except queue.Empty: continue
    if name and name.startswith('play') and d: got = (d.get('record') or {}).get('state')
check('1 Bree\'s live update of Pip\'s tracker carries no word of it', s == 204 and got is not None and got.get('hp') == 8 and not leaks(got), [s, got and leaks(got)])

pref = lambda t: (view(t)[1].get('state') or {}).get('pref')
check('1 the player\'s own settings: whole for Pip and a superuser, empty for the DM, the co-DM and Bree', [bool(pref(tok('pip'))), bool(pref(SU))] == [True, True] and [pref(tok(n)) for n in ('dm', 'codm', 'bree')] == [{}, {}, {}],
      [pref(tok(n)) for n in ('pip', 'dm', 'codm', 'bree')])

# ── 2 the search guard ──
bad = [('play', 'filter=' + q('state~"Flame"')), ('play', 'sort=state'), ('characters', 'filter=' + q('@collection.play.state~"Flame"')),
       ('characters', 'filter=' + q('play_via_character.state~"Flame"')), ('characters', 'filter=' + q('dm_gifts_via_to.id!=""')),
       ('item_pics', 'filter=' + q('homebrew.name~"Flame"'))]
for c, qs in bad:   # (@collection: PocketBase's own 403 comes first)
    s, r = req('GET', '/api/collections/%s/records?%s' % (c, qs), tok=tok('bree'))
    check('2 %s?%s: refused' % (c, urllib.parse.unquote(qs)), s == 400 or (s == 403 and '@collection' in urllib.parse.unquote(qs)), [s, r])
cid2, s = live(tok('bree'), 'play/%s?options=%s' % (PID, q(json.dumps({'query': {'filter': 'state~"Flame"'}}))))
check('2 a live subscription with such a filter: 400', s == 400, s)
pc = C['pip']['id']
own = [('item_pics', 'character = "%s" || table.memberships_via_table.character ?= "%s" || homebrew != \'\'' % (pc, pc), '-updated'),
       ('play', 'character.campaign = "c" && character.verified = true && character != "%s"' % pc, ''),
       ('characters', 'campaign = "c" && verified = true && id != "%s"' % pc, ''), ('memberships', 'table = "%s"' % T, ''), ('board_handouts', 'table = "%s"' % T, '-shown')]
for c, f, srt in own:
    s, r = req('GET', '/api/collections/%s/records?filter=%s%s' % (c, q(f), '&sort=' + srt if srt else ''), tok=tok('pip'))
    check('2 the app\'s own %s filter passes' % c, s == 200, [s, r])
s, r = req('GET', '/api/collections/play/records?filter=' + q('state~"Flame"'), tok=SU)
check('2 a superuser may still search (the dashboard)', s == 200, s)

# ── 3 the whole text, and "Show to party" ──
text = lambda t, g=G: req('GET', '/api/dmgifts/text/' + g, tok=t)
s, r = text(tok('pip')); check('3 /text: Pip reads all 2,000 characters', s == 200 and len(r.get('text', '')) == 2000, [s, len((r or {}).get('text', ''))])
check('3 /text: Bree 404 while it is private', text(tok('bree'))[0] == 404)
s, _ = req('PATCH', '/api/collections/play/records/' + PID, {'state': state(party=True)}, tok('pip'))
for n, t in (('Bree', tok('bree')), ('U\'s DM', tok('udm')), ('a signed-out visitor', None)):
    s2, r = view(t); st = (r or {}).get('state') or {}
    check('3 "Show to party" on: %s sees the gift' % n, s == 200 and s2 == 200 and K in st.get('addm', {}) and st.get(USE) == 1, [s, s2, leaks(st)])
s, r = text(tok('bree')); check('3 …Bree reads all 2,000 characters', s == 200 and len(r.get('text', '')) == 2000, [s, r if s != 200 else ''])
check('3 …a signed-out visitor: 401', text(None)[0] == 401)
check('3 /text of a Hidden character\'s gift: the co-DM 404, the DM 200', [text(tok('codm'), GH)[0], text(tok('dm'), GH)[0]] == [404, 200])

# ── 5 passing it on, and asking for it (one D&D Beyond campaign: gifts.pb.js) ──
# (the campaign is the server's own, from the saved D&D Beyond answers: Pip and a Corwin of Bree's, of the DM's and of a third member's, all in Saltreach Crossing)
W = {'pip': C['pip'], 'bree': mk('bree', 900000001, 'party'), 'dm': mk('dm', 900000001, 'party'), 'udm': mk('udm', 900000001, 'party')}
camps = [req('PATCH', '/api/collections/characters/records/' + c['id'], {'verified': True}, SU)[1].get('campaign') for c in W.values()]
check('(set-up: the four verified in one campaign)', len(set(camps)) == 1 and bool(camps[0]), camps)
save = lambda party: req('PATCH', '/api/collections/play/records/' + PID, {'state': state(party=party)}, tok('pip'))[0]
handOn = lambda src: req('POST', '/api/gifts', {'from': W['pip']['id'], 'to': W['bree']['id'], 'src': src, 'qty': 1}, tok('pip'))
askFor = lambda n, src: req('POST', '/api/gifts/take', {'by': W[n]['id'], 'from': W['pip']['id'], 'src': src, 'qty': 1}, tok(n))
lists = lambda: json.dumps([req('GET', '/api/gifts/char/' + W[x]['id'], tok=tok(n))[1] for n in ('bree', 'dm') for x in W])
s = save(False); r = handOn(K); check('5 private: Pip can\'t pass it on, and hears why (400)', s == 200 and r[0] == 400 and 'Show to party' in json.dumps(r[1]), [s, r])
none = askFor('bree', 'add-nosuchitem01')
for n in ('bree', 'dm'): r = askFor(n, K); check('5 private: %s asks for it by its id: the same 404 as an item that isn\'t there' % n, r == none and r[0] == 404, [r, none])
check('5 private: no word of it in any gift list', 'Flame' not in lists() and K not in lists(), lists())
r = handOn(rope['id']); r2 = askFor('bree', rope['id']); check('5 an ordinary added item: given and asked for as before', r[0] == r2[0] == 200, [r, r2])
s = save(True); r = askFor('bree', K); ASK = ((r[1] or {}).get('gift') or {}).get('id', 'x' * 15); check('5 shown to the party: Bree may ask for it', s == 200 and r[0] == 200, r)
save(False); r = req('POST', '/api/gifts/%s/accept' % ASK, {}, tok('pip')); check('5 …hidden again: Give on her ask says why, and the ask waits', r[0] == 400 and 'Show to party' in json.dumps(r[1]) and ASK in lists(), r)
third = lambda: json.dumps([req('GET', '/api/gifts/char/' + W[x]['id'], tok=tok('udm')) for x in ('pip', 'bree')])
check('5 …and a third member sees no word of the waiting ask', 'Flame' not in third() and ASK not in third() and '[200' in third(), third())
check('5 …while the DM of its table still sees the row, as the item on the sheet', ASK in json.dumps(req('GET', '/api/gifts/char/' + W['pip']['id'], tok=tok('dm'))))
gone = state(); del gone['addm'][K]; gone['added'] = gone['added'][1:]
req('PATCH', '/api/collections/play/records/' + PID, {'state': gone}, tok('pip')); check('5 …nor when Pip removed the item with the ask still open', 'Flame' not in third() and ASK not in third() and '[200' in third(), third())
save(True); check('5 …who sees it while it is shown', ASK in third(), third())
r = handOn(K); check('5 …(all of it asked for is still Pip\'s to give)', r[0] == 200, r); GV = ((r[1] or {}).get('gift') or {}).get('id', 'x' * 15)
save(False); r = req('POST', '/api/gifts/%s/accept' % GV, {}, tok('bree')); check('5 …an offer hidden again: Bree\'s Accept says so, nothing changes hands', r[0] == 400 and 'keeping this item private' in json.dumps(r[1]) and GV not in third(), r)
req('DELETE', '/api/gifts/' + GV, tok=tok('pip'))
save(True); r = req('POST', '/api/gifts/%s/accept' % ASK, {}, tok('pip')); check('5 …shown: Give works', r[0] == 200, r)

save(False); req('PATCH', '/api/collections/play/records/' + PID, {'state': state(pic='', qty=3)}, tok('pip'))   # a treasure chest's book item (chests_utils srdGift)
r = askFor('bree', K); r2 = handOn(K); check('5 a book item from a chest, not shown: Bree can\'t ask for it (404), Pip can give it', r[0] == 404 and r2[0] == 200, [r, r2])

# ── 6 removed: no word of the name is left ──
U['rem'] = user('hsrem' + sfx); C['rem'] = mk('rem', 900000002, 'public')
for code in (CODE, UCODE): req('POST', '/api/tables/join', {'code': code, 'character': C['rem']['id']}, tok('rem'))
s, r = req('PATCH', '/api/collections/characters/records/' + C['rem']['id'], {'data': {'id': 900000002, 'inventory': [{'id': 1, 'name': 'Rope, Hempen (50 feet)', 'qty': 3}]}}, SU)
RG = {}
for n in ('Flame Tongue', 'Rope'):
    h = req('POST', '/api/homebrew', {'table': T, 'name': n, 'filter': 'Weapon', 'charges': 3, 'text': 'x'}, tok('dm'))[1]['item']['id']
    g = req('POST', '/api/homebrew/%s/give' % h, {'table': T, 'to': [C['rem']['id']]}, tok('dm'))[1]['gifts'][0]['id']
    RG[n] = (g, req('POST', '/api/dmgifts/%s/accept' % g, {}, tok('rem'))[0])
check('(set-up: a player accepts two gifts, uses both and removes them)', s == 200 and all(x[1] == 200 for x in RG.values()), [s, r, RG])
def left(marker=True):
    return {'hp': 9, 'addm': dict({'add-g' + g: {'gone': now} for g, _ in RG.values()} if marker else {}, **{rope['id']: {'inv': dict(rope, name='Lamp'), 'had': 0, 'at': now}}),
            'added': [{'inv': dict(rope, name='Lamp'), 'had': 0, 'at': now}], 'spent': {'Flame Tongue': 1, 'Rope': 2, 'Arrows': 3}, 'i_flame-tongue': 2,
            'base': {'hp': 9, 'i_flame-tongue': 1, 'spent': {'Flame Tongue': 1}}, 'at': {'i_flame-tongue': now, 'spent.Flame Tongue': now, 'spent.Arrows': now}, 'by': {'spent.Flame Tongue': 'd1'}}
s, r = req('POST', '/api/collections/play/records', {'character': C['rem']['id'], 'state': left()}, tok('rem')); PID2 = (r or {}).get('id', 'x' * 15)
word = lambda x: 'flame' in json.dumps(x).lower()
seen = lambda t: req('GET', '/api/collections/play/records/' + PID2, tok=t)
for marker in (True, False):
    if not marker: req('PATCH', '/api/collections/play/records/' + PID2, {'state': left(False)}, tok('rem'))
    w = '6 removed' + ('' if marker else ', its marker gone too')
    for n, t in (('Bree', tok('bree')), ('U\'s DM', tok('udm')), ('a signed-out visitor', None)):
        s, r = seen(t); st = (r or {}).get('state') or {}
        check('%s: %s gets no word of its name; the other counts stay' % (w, n), s == 200 and not word(st) and st.get('spent') == {'Rope': 2, 'Arrows': 3} and st.get('at', {}).get('spent.Arrows') == now and st.get('hp') == 9, [s, st])
    for n, t in (('its player', tok('rem')), ('T\'s DM', tok('dm')), ('T\'s seated co-DM', tok('codm'))):
        s, r = seen(t); check('%s: %s reads the tracker whole' % (w, n), s == 200 and r['state'].get('spent') == left()['spent'] and r['state'].get('i_flame-tongue') == 2, [s, r])
s, r = req('GET', '/api/collections/characters/records/%s?expand=play_via_character' % C['rem']['id'], tok=tok('bree'))
check('6 …nor through characters?expand=play_via_character', s == 200 and '"Arrows"' in json.dumps(r) and not word(r), [s, r])
while not events.empty(): events.get()
cid3, s = live(tok('bree'), 'play/' + PID2)
def heard(action):
    end = time.time() + 6
    while time.time() < end:
        try: name, d = events.get(timeout=1)
        except queue.Empty: continue
        if name and name.startswith('play/' + PID2) and d and d.get('action') == action: return d
req('PATCH', '/api/collections/play/records/' + PID2, {'state': dict(left(), hp=8)}, tok('rem')); d = heard('update')
check('6 …nor in Bree\'s live update', s == 204 and d and d['record']['state'].get('hp') == 8 and not word(d), [s, d])
s, r = req('DELETE', '/api/collections/characters/records/' + C['rem']['id'], tok=SU); d = heard('delete')
check('6 …nor in the live message when the character is deleted', s == 204 and d and not word(d), [s, r, d])

# ── 4 only the owner writes play ──
s, col = req('GET', '/api/collections/play', tok=SU)
check('4 play\'s updateRule: the character\'s owner only', s == 200 and str(col.get('updateRule', '')).startswith('character.owner = @request.auth.id &&'), col.get('updateRule') if s == 200 else s)
check('4 …Bree can\'t write Pip\'s tracker', req('PATCH', '/api/collections/play/records/' + PID, {'state': {'hp': 1}}, tok('bree'))[0] == 404)

for t, n in ((T, 'dm'), (UT, 'udm')): req('POST', '/api/tables/delete', {'table': t}, tok(n))
print('ALL PASS' if all_ok() else 'SOME FAILED'); sys.exit(0 if all_ok() else 1)
