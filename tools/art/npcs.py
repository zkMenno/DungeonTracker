# Builds data/art/npcs.json, the art library's NPC set (#293; spec in the project doc claude/art-library.md), and the
# "npcs" block at the end of tools/art/families.json (part 5 of the icon set, one family per everyday role).
# Two kinds of NPC:
#   - the SRD's own NPC stat blocks (Bandit, Guard, Mage…): already monsters in data/monsters-*.json with a family in
#     families.json (parts 1–3, people already); listed here by id so the painted pack draws them as people, with a
#     person prompt that the generation job uses in place of their monster prompt;
#   - the everyday roles with no stat block (Innkeeper, Blacksmith…, Menno's list in #293): each borrows a stat block
#     per book (Innkeeper uses Commoner) and gets its own family, drawn once; the species, age and accent colour are
#     marks layered on that one drawing, never a drawing per combination.
# A role's prompt is its template with {who} and {with} filled in ("an adult human" by default); the species and age
# texts below say how a mark changes it ("an old, grey-haired stout dwarf innkeeper with a braided beard"). The DM screen's monster book finds the roles by
# name (web/dm-foes-book.js, from dist/web/npc-roles.json, which tools/build.js writes from this file).
# Grounded in D&D's own world (claude/map-mode-parity.md): SRD names only, no Wizards' named characters; the 10
# species are the 2024 SRD's. Checked by tools/test/art-prompts.js (every NPC has a family and a prompt, banned words).
# usage (from the repo root): python3 tools/art/npcs.py   → writes data/art/npcs.json and the npcs block of families.json
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'art', 'npcs.json')
FAMILIES = os.path.join(ROOT, 'tools', 'art', 'families.json')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prompts import STYLE as MONSTER_STYLE, NEGATIVE, SIZE, FRAMING
# the base pack's one style, worded for a person ("character" for "creature"), so NPCs sit next to the monsters
STYLE = MONSTER_STYLE.replace('creature', 'character')

# The 2024 SRD species, as a mark on the drawing and as words in the prompt.
SPECIES = {
    'aasimar':    {'n': 'Aasimar',    'mark': 'a faint halo',             'noun': 'aasimar',          'with': ' with softly glowing eyes and a faint halo'},
    'dragonborn': {'n': 'Dragonborn', 'mark': 'scales and a snout',       'noun': 'dragonborn',       'with': ' with a scaled draconic head and no tail'},
    'dwarf':      {'n': 'Dwarf',      'mark': 'a braided beard',          'noun': 'stout dwarf',      'with': ' with a braided beard'},
    'elf':        {'n': 'Elf',        'mark': 'long pointed ears',        'noun': 'slender elf',      'with': ' with long pointed ears'},
    'gnome':      {'n': 'Gnome',      'mark': 'a big nose, small build',  'noun': 'small gnome',      'with': ' with a large nose and bright eyes'},
    'goliath':    {'n': 'Goliath',    'mark': 'stone-grey skin markings', 'noun': 'towering goliath', 'with': ' with grey skin and dark markings'},
    'halfling':   {'n': 'Halfling',   'mark': 'curly hair, small build',  'noun': 'small halfling',   'with': ' with curly hair and bare feet'},
    'human':      {'n': 'Human',      'mark': 'none',                     'noun': 'human',            'with': ''},
    'orc':        {'n': 'Orc',        'mark': 'small tusks',              'noun': 'orc',              'with': ' with green-grey skin and small tusks'},
    'tiefling':   {'n': 'Tiefling',   'mark': 'curved horns and a tail',  'noun': 'tiefling',         'with': ' with curved horns and a thin tail'},
}
AGES = {
    'young': {'n': 'young', 'mark': 'one small dot', 'who': 'young'},
    'adult': {'n': 'adult', 'mark': 'none',          'who': 'adult'},
    'old':   {'n': 'old',   'mark': 'grey hair',     'who': 'old, grey-haired'},
}
# The DM's accent colour for a token: the ring and the clothes' trim (the role's own accent until one is picked).
ACCENTS = {'red': '#B5443A', 'orange': '#C97B2E', 'gold': '#C9A63A', 'green': '#5E8F4A', 'teal': '#3F8F88',
           'blue': '#4569A8', 'purple': '#7A4E9A', 'grey': '#8A8F96'}

# {who}: article, age and species ("an old, grey-haired stout dwarf"); {with}: the species' features (" with a braided
# beard", empty for a human). A role's template puts its own noun between them: "{who} innkeeper{with}".
def who(species='human', age='adult'):
    w = AGES[age]['who'] + ' ' + SPECIES[species]['noun']
    return ('an ' if w[:1] in 'aeiou' else 'a ') + w

def fill(tpl, species='human', age='adult'):
    return tpl.replace('{who}', who(species, age)).replace('{with}', SPECIES[species]['with'])

# The SRD NPC stat blocks (ids in data/monsters-*.json): how they look as a person.
SRD = {
    'acolyte':          'a temple acolyte in simple vestments, holding a holy symbol',
    'archmage':         'a powerful archmage in rich layered robes, arcane light around one hand',
    'assassin':         'a hooded assassin in dark leathers, a poisoned dagger held low',
    'bandit':           'a scruffy bandit in patched leathers, holding a scimitar',
    'bandit-captain':   'a swaggering bandit captain in a long coat, holding a scimitar and a dagger',
    'berserker':        'a wild berserker in furs, bare-armed, holding a greataxe',
    'commoner':         'a plain villager in homespun clothes, holding a walking stick',
    'cult-fanatic':     'a cult fanatic in a dark hooded robe, a ritual dagger raised',
    'cultist':          'a cultist in a plain dark hooded robe, holding a curved dagger',
    'cultist-fanatic':  'a cult fanatic in a dark hooded robe, a ritual dagger raised',
    'druid':            'a druid in robes of leaves and hide, holding a gnarled wooden staff',
    'gladiator':        'a muscular gladiator with one armoured shoulder, holding a spear and shield',
    'guard':            'a town guard in chain shirt and helmet, holding a spear',
    'guard-captain':    'a guard captain in polished breastplate and plumed helmet, holding a longsword',
    'knight':           'a knight in full plate armour with a tabard, holding a greatsword',
    'mage':             'a mage in travelling robes, holding a staff, a spell glowing in one hand',
    'noble':            'a noble in fine embroidered clothes and a short cape, holding a rapier',
    'pirate':           'a pirate with a headscarf and an open shirt, holding a cutlass',
    'pirate-captain':   'a pirate captain in a long coat and tricorne hat, holding a cutlass and a pistol',
    'priest':           'a priest in ornate vestments, holding a mace and a glowing holy symbol',
    'priest-acolyte':   'a temple acolyte in simple vestments, holding a holy symbol',
    'scout':            'a scout in a green hooded cloak, holding a longbow',
    'spy':              'a spy in a plain dark coat, a hidden dagger in one hand',
    'thug':             'a burly thug in a leather jerkin, holding a heavy club',
    'tough':            'a burly tough in a leather jerkin, holding a heavy club',
    'tough-boss':       'a scarred gang boss in a studded coat, holding a mace',
    'tribal-warrior':   'a tribal warrior in hide and bone ornaments, holding a spear',
    'veteran':          'a grizzled veteran soldier in worn chainmail, holding a longsword',
    'warrior-infantry': 'a foot soldier in a padded jacket and helmet, holding a spear and shield',
    'warrior-veteran':  'a grizzled veteran soldier in worn chainmail, holding a longsword',
}

# The everyday roles (Menno's list in #293). stats: the stat block per book (2024 first); look: clothes and what
# they hold; ages: the ages it comes in (default all three); acc: the family accent.
C = {'2024': 'commoner', '2014': 'commoner'}
N = {'2024': 'noble', '2014': 'noble'}
G = {'2024': 'guard', '2014': 'guard'}
V = {'2024': 'warrior-veteran', '2014': 'veteran'}
A = {'2024': 'priest-acolyte', '2014': 'acolyte'}
ROLES = [
    ('innkeeper',        'Innkeeper',          C, 'in an apron over warm clothes, holding a tankard and a cloth', '#C08A4A'),
    ('barkeep',          'Barkeep',            C, 'with rolled sleeves behind a short bar top, pouring from a jug', '#B0703A'),
    ('cook',             'Cook',               C, 'in a stained apron and cap, holding a ladle and a pot', '#C9A56A'),
    ('blacksmith',       'Blacksmith',         G, 'in a leather apron, muscular, holding a hammer and tongs', '#7A5A44'),
    ('merchant',         'Merchant',           N, 'in a fur-trimmed coat, holding a ledger and a coin purse', '#A8823A'),
    ('shopkeeper',       'Shopkeeper',         C, 'in a waistcoat with spectacles, holding a small box of wares', '#9A7A50'),
    ('alchemist',        'Alchemist',          C, 'in goggles and a singed apron, holding a bubbling flask', '#5E9A6A'),
    ('apothecary',       'Apothecary',         C, 'in a plain smock with herbs at the belt, holding a mortar and pestle', '#6F8F55'),
    ('healer',           'Healer',             A, 'in a pale robe with a satchel of bandages, hands glowing softly', '#D8C9A0'),
    ('sage',             'Sage',               C, 'in scholar\'s robes, holding an open old tome', '#6A6FA0'),
    ('librarian',        'Librarian',          C, 'in a long buttoned coat, carrying a stack of books', '#7A6A8A'),
    ('scribe',           'Scribe',             C, 'in ink-stained sleeves, holding a quill and a scroll', '#8A7A5A'),
    ('wizards-apprentice', 'Wizard\'s apprentice', C, 'in a too-large robe, holding a small wand and a spellbook', '#5A6AB0', ('young', 'adult')),
    ('bard',             'Bard',               C, 'in a feathered cap and bright doublet, playing a lute', '#B0507A'),
    ('entertainer',      'Entertainer',        C, 'in a colourful patched costume, juggling three balls', '#C0603A'),
    ('farmer',           'Farmer',             C, 'in a straw hat and work clothes, holding a pitchfork', '#8A9A4A'),
    ('miner',            'Miner',              C, 'in a dusty jerkin and a lantern helmet, holding a pickaxe', '#7A6A5A'),
    ('fisher',           'Fisher',             C, 'in an oilskin coat, holding a fishing rod and a net', '#4A7A9A'),
    ('hunter',           'Hunter',             {'2024': 'scout', '2014': 'scout'}, 'in a hooded leather cloak, holding a longbow, a hare at the belt', '#5A7A44'),
    ('woodcutter',       'Woodcutter',         C, 'in a plaid shirt and heavy boots, holding a woodcutter\'s axe', '#7A5A3A'),
    ('sailor',           'Sailor',             C, 'in a striped shirt and a knit cap, holding a coil of rope', '#3F6A8F'),
    ('ship-captain',     'Ship captain',       V, 'in a long navy coat and a captain\'s hat, holding a spyglass', '#2F4F7A', ('adult', 'old')),
    ('stable-hand',      'Stable hand',        C, 'in plain work clothes, holding a horse bridle and a brush', '#9A7A4A', ('young', 'adult')),
    ('messenger',        'Messenger',          C, 'in a short travelling cloak, holding a sealed letter, a satchel on the hip', '#B09A4A', ('young', 'adult')),
    ('beggar',           'Beggar',             C, 'in ragged layered clothes, holding out a wooden bowl', '#7A7066'),
    ('street-urchin',    'Street urchin',      C, 'in torn oversized clothes and bare feet, grinning, an apple in hand', '#8A7A6A', ('young',)),
    ('child',            'Child',              C, 'in simple clothes, holding a wooden toy sword', '#C9A06A', ('young',)),
    ('elder',            'Elder',              C, 'in a heavy shawl, leaning on a carved walking stick', '#8A8070', ('old',)),
    ('town-crier',       'Town crier',         C, 'in a bright tabard and tricorne hat, ringing a hand bell, a scroll in the other hand', '#B04A3A'),
    ('mayor',            'Mayor',              N, 'in a fine coat with a chain of office, holding a rolled charter', '#A8863A', ('adult', 'old')),
    ('magistrate',       'Magistrate',         N, 'in dark judge\'s robes and a square cap, holding a gavel', '#3F3F5A', ('adult', 'old')),
    ('tax-collector',    'Tax collector',      N, 'in a sober dark coat, holding a ledger and a coin box', '#5A5A44'),
    ('royal',            'Royal',              N, 'in regal robes with an ermine collar and a simple crown, holding a sceptre', '#7A3A8A'),
    ('courtier',         'Courtier',           N, 'in elegant silks with a lace collar, holding a folding fan', '#A0507A'),
    ('servant',          'Servant',            C, 'in a plain livery uniform, carrying a silver tray', '#8A8A80'),
    ('monk',             'Monk',               A, 'in simple wrapped robes and sandals, hands clasped, prayer beads', '#C08A3A'),
    ('hermit',           'Hermit',             A, 'in a patched hooded cloak, holding a rough staff, wild hair', '#6A7A5A', ('adult', 'old')),
    ('fortune-teller',   'Fortune teller',     C, 'in shawls and jangling jewellery, holding a glowing crystal ball', '#8A3A8A'),
    ('smuggler',         'Smuggler',           {'2024': 'bandit', '2014': 'bandit'}, 'in a dark coat with many pockets, holding a small crate and a dagger', '#4A5A4A'),
    ('fence',            'Fence',              {'2024': 'spy', '2014': 'spy'}, 'in a sly hooded coat, holding up a stolen necklace', '#5A4A6A'),
    ('caravan-master',   'Caravan master',     V, 'in a dusty travelling coat and wide hat, holding a whip and a map', '#9A6A3A', ('adult', 'old')),
]

def mons(year):
    return {m['i']: m for m in json.load(open(os.path.join(ROOT, 'data', 'monsters-%s.json' % year)))['m']}

def family_of_monster():
    fam = json.load(open(FAMILIES))['families']
    return {i: f for f, v in fam.items() for i in v['ids']}

def main():
    books = {y: mons(y) for y in ('2024', '2014')}
    famOf = family_of_monster()
    srd = []
    for i, look in SRD.items():
        b = [y for y in ('2014', '2024') if i in books[y]]
        if not b: sys.exit('not an SRD monster: ' + i)
        m = books['2024'].get(i) or books['2014'][i]
        tpl = '%s, {who}{with}, %s' % (m['n'], look); desc = fill(tpl)
        srd.append({'i': i, 'n': m['n'], 'books': b, 'cr': m.get('cr', ''), 'family': famOf[i], 'tpl': tpl, 'desc': desc, 'prompt': desc + '. ' + STYLE})
    roles = []
    for r in ROLES:
        i, n, stats, look, acc = r[:5]
        ages = list(r[5]) if len(r) > 5 else ['young', 'adult', 'old']
        for y, sid in stats.items():
            if sid not in books[y]: sys.exit('%s: no %s in the %s book' % (i, sid, y))
        age = 'adult' if 'adult' in ages else ages[0]
        tpl = '%s, {who} %s{with}, %s' % (n, n.lower(), look); desc = fill(tpl, 'human', age)
        roles.append({'i': i, 'n': n, 'stats': stats, 'ages': ages, 'acc': acc, 'family': i, 'tpl': tpl, 'desc': desc, 'prompt': desc + '. ' + STYLE})
    out = {
        'about': ('The art library\'s NPCs (#293, tools/art/npcs.py writes this file): the SRD NPC stat blocks (srd: '
                  'monsters already, drawn as people) and the everyday roles (roles: each borrows a stat block per book '
                  'and has its own icon family, part 5 in tools/art/families.json). A prompt is its tpl with {who} '
                  '(article, age, species noun: "an old, grey-haired stout dwarf") and {with} (the species\' features, '
                  'empty for a human) filled in; "an adult human" by default. Marks layer on the one drawing.'),
        'lic': ('Prompts written for Dungeon Tracker from the System Reference Document 5.2 and 5.1 by Wizards of the '
                'Coast LLC, licensed CC-BY-4.0 (creativecommons.org/licenses/by/4.0).'),
        'pack': 'base', 'style': STYLE, 'negative': NEGATIVE, 'size': SIZE, 'framing': FRAMING,
        'species': SPECIES, 'ages': AGES, 'accents': ACCENTS,
        'count': {'srd': len(srd), 'roles': len(roles)}, 'srd': srd, 'roles': roles,
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=0); f.write('\n')
    write_families(roles)
    print('wrote', OUT, len(srd), 'SRD NPCs,', len(roles), 'roles')

# The npcs block at the end of families.json: only that tail is rewritten, so the monster rows above (and a parallel
# chat's edits to them) stay byte for byte as they are.
def write_families(roles):
    src = open(FAMILIES).read()
    head = re.sub(r',\n "npcs": \{.*\}\n\}\n?$', '\n}\n', src, flags=re.S)
    lines = [' "npcs": {',
             '  "about": "Everyday NPC roles (#293): part 5 of the icon set, one drawing per role; the species, age and accent marks in data/art/npcs.json layer on it. Written by tools/art/npcs.py.",',
             '  "families": {']
    for k, r in enumerate(roles):
        lines.append('   "%s": {"part": 5, "acc": "%s", "ids": {"%s": {}}}%s' % (r['i'], r['acc'], r['i'], ',' if k < len(roles) - 1 else ''))
    lines += ['  }', ' }']
    body = head.rstrip()
    assert body.endswith('}')
    body = body[:-1].rstrip() + ',\n' + '\n'.join(lines) + '\n}\n'
    json.loads(body)
    open(FAMILIES, 'w').write(body)

# python3 tools/art/npcs.py samples → 20 prompts with mixed roles, species and ages, to look at before a batch
def samples():
    d = json.load(open(OUT)); sp = list(SPECIES); ages = list(AGES)
    pick = [r for k, r in enumerate(d['roles']) if k % 2 == 0][:16] + d['srd'][::8][:4]
    for k, r in enumerate(pick):
        s = sp[(k * 3) % len(sp)]; a = r.get('ages', ages)[k % len(r.get('ages', ages))]
        print('%2d. %s (%s, %s): %s' % (k + 1, r['n'], SPECIES[s]['n'], a, fill(r['tpl'], s, a)))

if __name__ == '__main__':
    samples() if sys.argv[1:] == ['samples'] else main()
