# Builds data/monsters-2024.json and data/monsters-2014.json: the monster book on the DM screen (web/dm-foes.js), compact.
# Source: the SRD monster lists of 5e-bits (github.com/5e-bits/5e-database, src/<year>/en/5e-SRD-Monsters.json, MIT for
# the files; their copyright notice is served as web/licences/5e-database.txt), holding material from the System Reference Document 5.2 (2024 rules) and 5.1 (2014 rules) by Wizards of
# the Coast LLC, both licensed CC-BY-4.0 (the licence line is written into each file; Privacy & terms credits both).
# usage: python3 tools/monsters.py [monsters-2024.json monsters-2014.json]   (fetched from GitHub when not given)
# Run it from the repo root: it writes into data/. Then node tools/build.js copies them to dist/web. Checked by
# tools/test/monsters-check.js (shapes, limits, every attack formula rollable by the DM screen).
# Short keys: i id, n name, s size, t type, cr challenge rating ('1/4'), ac, hp (average), hf hit point dice
# ('2d6+2', left out when the DM screen can't roll them), ib initiative bonus (the Dexterity modifier), a attacks
# [name, to-hit, damage] (damage '' when it can't be rolled as dice) and, for an action that recharges on a d6,
# [name, to-hit or null, damage, lowest roll that recharges it (4, 5 or 6)] (null: no attack roll, like a breath
# weapon the players save against), ab the six ability scores [STR, DEX, CON, INT, WIS, CHA], sv the saving throws it
# is proficient in ({'dex': 6}; the others use the score's modifier), la legendary actions a round (3, the SRD rule
# for every monster that has them; the source has no count, the DM can change it on their copy; left out when none),
# x the rest of the stat block as plain text (lines separated by \n; cut at about 2,400 characters), src is added by
# the DM screen when it takes one in. (Phase 4, 11 Nov: ab, sv, la and the recharge entries.)
import json, re, sys, urllib.request

RAW = 'https://raw.githubusercontent.com/5e-bits/5e-database/main/src/%s/en/5e-SRD-Monsters.json'
LIC = ('System Reference Document %s by Wizards of the Coast LLC, licensed CC-BY-4.0 '
       '(creativecommons.org/licenses/by/4.0). Compiled, reformatted and shortened from github.com/5e-bits/5e-database, '
       'copyright 2018-2020 Adrian Padua and Christopher Ward, MIT licence (notice: /licences/5e-database.txt).')
SIDES = (4, 6, 8, 10, 12, 20, 100)
XMAX = 2400

def load(year, path):
    if path: return json.load(open(path))
    return json.load(urllib.request.urlopen(RAW % year, timeout=60))

# The same rules as parseDmg in web/dm-foes.js. Damage goes to the server's dice: sides we have a die for, at most 20
# of a kind and 40 in all, at most 6 kinds, a modifier within 50. Hit point dice are rolled on the device: up to 99 of
# a kind, 300 in all, a modifier within 999 (hp=True). Returns the formula without spaces, or '' when it can't be rolled.
def rollable(f, hp=False):
    maxn, maxall, maxkinds, maxmod = (99, 300, 7, 999) if hp else (20, 40, 6, 50)
    s = re.sub(r'\s+', '', str(f or '')).replace('−', '-').lower()
    if not s or len(s) > 40 or not re.fullmatch(r'[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*', s): return ''
    by, mod, total = {}, 0, 0
    for m in re.finditer(r'([+-]?)(?:(\d*)d(\d+)|(\d+))', s):
        neg = m.group(1) == '-'
        if m.group(3):
            n, sd = (1 if m.group(2) == '' else int(m.group(2))), int(m.group(3))
            if neg or sd not in SIDES or n < 1 or n > maxn: return ''
            by[sd] = by.get(sd, 0) + n; total += n
            if by[sd] > maxn or total > maxall: return ''
        else: mod += -int(m.group(4)) if neg else int(m.group(4))
    if len(by) > maxkinds or abs(mod) > maxmod or (not by and not mod): return ''
    return s

def cr(v):
    return {0.125: '1/8', 0.25: '1/4', 0.5: '1/2'}.get(v, str(int(v)) if float(v).is_integer() else str(v))

def line(a): return (a.get('name', '') + '. ' + re.sub(r'\s+', ' ', a.get('desc', '')).strip()).strip()

def speed(m):
    sp = m.get('speed') or {}
    parts = []
    for k, v in sp.items():
        if k == 'hover': continue
        parts.append(('' if k == 'walk' else k + ' ') + str(v).rstrip('.'))
    if sp.get('hover'): parts.append('hover')
    return ', '.join(parts)

def names(lst):
    return ', '.join((c['name'] if isinstance(c, dict) else str(c)) for c in lst)

def senses(m):
    s = m.get('senses') or {}
    return ', '.join(k.replace('_', ' ') + ' ' + str(v) for k, v in s.items())

def statblock(m):
    L = []
    L.append('Speed ' + speed(m) + '. STR %d DEX %d CON %d INT %d WIS %d CHA %d.' % tuple(m[k] for k in ('strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma')))
    saves = [p for p in m.get('proficiencies', []) if p['proficiency']['name'].startswith('Saving Throw')]
    skills = [p for p in m.get('proficiencies', []) if p['proficiency']['name'].startswith('Skill')]
    if saves: L.append('Saves ' + ', '.join('%s %+d' % (p['proficiency']['name'].split(': ')[1][:3], p['value']) for p in saves) + '.')
    if skills: L.append('Skills ' + ', '.join('%s %+d' % (p['proficiency']['name'].split(': ')[1], p['value']) for p in skills) + '.')
    for k, lab in (('damage_vulnerabilities', 'Vulnerable'), ('damage_resistances', 'Resist'), ('damage_immunities', 'Immune')):
        if m.get(k): L.append(lab + ' ' + ', '.join(m[k]) + '.')
    if m.get('condition_immunities'): L.append('Condition immune ' + names(m['condition_immunities']) + '.')
    L.append(('Senses ' + senses(m) + '. ' if senses(m) else '') + 'Languages ' + (m.get('languages') or '-') + '.')
    for key, head in (('special_abilities', 'Traits'), ('actions', 'Actions'), ('bonus_actions', 'Bonus actions'), ('reactions', 'Reactions'), ('legendary_actions', 'Legendary actions')):
        items = m.get(key) or []
        if not items: continue
        L.append(head.upper())
        if key == 'legendary_actions' and m.get('legendary_desc'): L.append(re.sub(r'\s+', ' ', m['legendary_desc']))
        L.extend(line(a) for a in items)
    t = '\n'.join(L)
    if len(t) > XMAX:   # cut at a line end, say so
        cut = t[:XMAX].rsplit('\n', 1)[0]
        t = cut + '\n…'
    return t

# The damage the Hit line always deals. The structured damage list can't tell "plus 5 (2d4) poison damage" (always)
# from "plus 2 (1d4) damage if the attack roll had Advantage" or "or 2 (1d4) if the swarm is Bloodied", so the
# sentence after "Hit:" decides: the first (dice) always counts; each later one only when it follows a plain
# " plus " and nothing in its own clause (up to the next comma, semicolon or " and ") makes it depend on something
# ("if", "must", "DC", "or"): "plus 10 (3d6) fire damage, and the target must succeed …" counts (#128; it used to
# look at the whole rest of the sentence). Flat damage with no dice ("Hit: 1 Piercing damage.", 2024) gives "1".
def hit_damage(desc):
    d = re.sub(r'\s+', ' ', desc or '')
    i = d.find('Hit:')
    if i < 0: return ''
    sent = re.split(r'(?<=[a-z)])\. ', d[i + 4:], maxsplit=1)[0]
    terms = list(re.finditer(r'\(([0-9d+\- ]+)\) ?[A-Za-z]* damage', sent))
    out = []
    for k, t in enumerate(terms):
        if k == 0: out.append(t.group(1)); continue
        before = sent[terms[k - 1].end():t.start()]
        after = re.split(r'[,;]| and ', sent[t.end():], maxsplit=1)[0]   # this term's own clause
        if re.fullmatch(r'[ ,]*plus \d+ ?', before) and not re.search(r'\b(if|must|DC|or|when|while|against|unless)\b', after) and not re.search(r'\b(if|must|DC|when|while)\b', before):
            out.append(t.group(1))
    if not terms:
        flat = re.match(r'\s*(\d+) [A-Za-z]+ damage', sent)
        if flat: out.append(flat.group(1))
    return rollable('+'.join(re.sub(r'\s+', '', x) for x in out))

# The first listed damage, if it can be rolled. Without a structured damage list (the 2014 metallic dragons' "Breath
# Weapons", Air Elemental Whirlwind, 2024 Half-Dragon Dragon's Breath; #128) and only for actions without an attack
# roll (text=True), the first "(dice) … damage" in the text, unless that damage comes later ("at the start of each of
# its turns", Vrock Spores): rolling it when the action is used would be wrong.
def first_dice(a, text=False):
    dice = [d.get('damage_dice') for d in (a.get('damage') or []) if d.get('damage_dice')]
    if not dice and text:
        m = re.search(r'\(([0-9d+\- ]+)\) ?[A-Za-z]* damage( at the (start|end) of)?', re.sub(r'\s+', ' ', a.get('desc') or ''))
        dice = [m.group(1)] if m and 'd' in m.group(1) and not m.group(2) else []
    return rollable(re.sub(r'\s+', '', dice[0])) if dice else ''

def recharge(a):   # 'recharge on roll' with a d6: the lowest roll that brings it back (4, 5 or 6), else 0
    u = a.get('usage') or {}
    return u.get('min_value') if u.get('type') == 'recharge on roll' and u.get('dice') == '1d6' and u.get('min_value') in (4, 5, 6) else 0

# The attacks first (as before), then the actions without an attack roll that recharge (breath weapons and the like),
# at most 6 in all: the DM screen marks a recharging one "spent" once used and rolls a d6 at the start of its turn.
def attacks(m):
    out, extra = [], []
    for a in (m.get('actions') or []) + (m.get('bonus_actions') or []):
        rc = recharge(a)
        # attack_bonus 0 on an action whose text has no attack (2014 Octopus Ink Cloud) is no attack at all (#128)
        no_roll = a.get('attack_bonus') is None or (a.get('attack_bonus') == 0 and 'Attack' not in (a.get('desc') or ''))
        if no_roll:
            if rc: extra.append([a['name'][:40], None, first_dice(a, True), rc])
            continue
        if a not in (m.get('actions') or []) and not rc: continue   # bonus actions only when they recharge
        dmg = hit_damage(a.get('desc')) or first_dice(a)
        out.append([a['name'][:40], int(a['attack_bonus']), dmg] + ([rc] if rc else []))
    return (out + extra)[:6]

ABS = ('strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma')
def saves(m):   # the proficient saving throws, {'dex': 6}
    out = {}
    for p in m.get('proficiencies', []):
        n = p['proficiency']['name']
        if n.startswith('Saving Throw: '): out[n.split(': ')[1][:3].lower()] = int(p['value'])
    return out

def one(m):
    ac = (m.get('armor_class') or [{}])[0].get('value', 10)
    t = m['type'] + (' (' + m['subtype'] + ')' if m.get('subtype') else '')
    hf = rollable(m.get('hit_points_roll') or m.get('hit_dice'), True)
    e = {'i': m.get('index') or re.sub(r'[^a-z0-9]+', '-', m['name'].lower()).strip('-'), 'n': m['name'], 's': m['size'], 't': t,
         'cr': cr(m['challenge_rating']), 'ac': ac, 'hp': m['hit_points'], 'ib': (m['dexterity'] - 10) // 2, 'a': attacks(m),
         'ab': [int(m[k]) for k in ABS], 'x': statblock(m)}
    if hf: e['hf'] = hf
    if saves(m): e['sv'] = saves(m)
    if m.get('legendary_actions'): e['la'] = 3
    return e

def build(year, path):
    d = load(year, path)
    ed = {'2024': '5.2', '2014': '5.1'}[year]
    out = {'lic': LIC % ed, 'ed': year, 'm': sorted((one(m) for m in d), key=lambda e: e['n'].lower())}
    f = 'data/monsters-%s.json' % year
    s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(f, 'w', encoding='utf-8').write(s + '\n')
    n_atk = sum(1 for e in out['m'] if e['a'])
    print('%s: %d monsters, %d with attack rolls, %d KB' % (f, len(out['m']), n_atk, len(s.encode()) // 1024))

build('2024', sys.argv[1] if len(sys.argv) > 2 else None)
build('2014', sys.argv[2] if len(sys.argv) > 2 else None)
