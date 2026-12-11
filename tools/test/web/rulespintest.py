# Server test: every collection's API rules, pinned (security audit 2026-12, claude/security-audit-2026-12.md).
# Why: the rule matrix (polish.sh rulematrix, 570 cells) went in the 9 Dec Lean pass, and readrulestest, seatrulestest
# and boardpermstest cover sheets, seats and the board only. A rule loosened on any other collection (gifts, npcs,
# prefs, item_pics, board_cards, patron_art …) had no test to stop it. This one reads the rules every collection has
# after all migrations ran and compares them, word for word, with tools/test/rules-pinned.json. Any change fails:
# a new collection, a dropped one, or one rule's text (list, view, create, update, delete; and for an auth collection
# its auth and manage rules). A change on purpose updates the pinned file in the same branch (--write), which then
# shows in the diff for the reviewer (REVIEW.md: a change can't loosen its own checks unseen).
# PocketBase's own system collections (_superusers, _mfas, _otps, _externalAuths, _authOrigins) are pinned too: their
# rules come from PocketBase, so an upgrade that changes them shows here.
#   python3 tools/test/web/rulespintest.py [server URL]           check (bash tools/verify.sh rulespintest)
#   python3 tools/test/web/rulespintest.py <server URL> --write   rewrite the pinned file from that server (URL needed)
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _http import req, _su, check, all_ok   # the shared test helpers (#534)

PIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rules-pinned.json')
KEYS = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']
AUTH_KEYS = ['authRule', 'manageRule']

s, d = req('GET', '/api/collections?perPage=500&sort=name', tok=_su())
assert s == 200, (s, d)
now = {}
for c in d['items']:
    keys = KEYS + (AUTH_KEYS if c.get('type') == 'auth' else [])
    now[c['name']] = {k: c.get(k) for k in keys}   # None = superusers only, "" = anyone

if '--write' in sys.argv:
    with open(PIN, 'w') as f: json.dump(now, f, indent=1, sort_keys=True); f.write('\n')
    print('wrote %s: %d collections' % (os.path.relpath(PIN), len(now))); sys.exit(0)

with open(PIN) as f: pinned = json.load(f)
check('no collection appeared without a pinned entry', not (set(now) - set(pinned)), sorted(set(now) - set(pinned)))
check('no pinned collection disappeared', not (set(pinned) - set(now)), sorted(set(pinned) - set(now)))
for name in sorted(set(now) & set(pinned)):
    for k in sorted(set(now[name]) | set(pinned[name])):
        a, b = pinned[name].get(k, '<missing>'), now[name].get(k, '<missing>')
        if a != b: check('%s.%s is as pinned' % (name, k), False, 'pinned %r, now %r' % (a, b))
check('%d collections, every rule as pinned' % len(now), all_ok())
sys.exit(0 if all_ok() else 1)
