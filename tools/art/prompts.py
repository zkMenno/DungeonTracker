# Builds data/art/base-prompts.json: one image prompt per SRD monster for the art library's base pack (#279; spec in the
# project doc claude/art-library.md). Each prompt is a short visual description written from the monster's SRD stat
# block (name, size, type, how it moves, its weapons and natural attacks, a few traits that change how it looks), then
# the base pack's shared style text. A negative prompt, the image size and the token framing go alongside.
# Source: data/monsters-2024.json and data/monsters-2014.json (tools/monsters.py), merged by id; the 2024 stat block
# wins where both books have the monster, and "books" says which ones do.
# Never names or imitates Wizards of the Coast's art, any artist or product-identity creatures: only SRD names (CC BY
# 4.0) and words from the fixed lists below reach a prompt, so text from a stat block can't slip in a banned name.
# Checked by tools/test/art-prompts.js (every monster has one, lengths, banned words).
# usage (from the repo root): python3 tools/art/prompts.py   → writes data/art/base-prompts.json
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'art', 'base-prompts.json')

# Menno, 19 Nov: painted, dark round rim; three-quarter view, head and body. The light-grey background is for removal.
STYLE = ('painted fantasy creature token, rich painterly brushwork, warm rim light, strong readable silhouette, '
         'three-quarter view from slightly above, the whole creature centred and filling the circle, '
         'a dark round rim, plain flat light-grey background')
NEGATIVE = ('text, letters, numbers, watermark, signature, logo, frame other than the rim, border pattern, '
            'more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry, busy background')
SIZE = {'w': 1024, 'h': 1024}
FRAMING = 'round token, three-quarter view from slightly above, centred, plain light-grey background'

# How big it looks: the prompt says so, since a Tiny and a Gargantuan token are drawn at the same size.
SCALE = {
    'Tiny': 'a tiny', 'Small': 'a small', 'Medium': 'a', 'Medium or small': 'a', 'Large': 'a large',
    'Huge': 'a huge, towering', 'Gargantuan': 'a colossal, gargantuan',
}
# What its type looks like, in a few words (the subtype in brackets is kept when it is one of these).
TYPE = {
    'aberration': 'otherworldly aberration with alien features',
    'beast': 'beast',
    'celestial': 'radiant celestial being with a soft golden glow',
    'construct': 'magical construct of worked stone and metal',
    'dragon': 'dragon with scales, horns and a long tail',
    'elemental': 'elemental creature made of raw elemental matter',
    'fey': 'fey creature with an uncanny, enchanted air',
    'fiend': 'fiend with an infernal, menacing look',
    'giant': 'giant',
    'humanoid': 'humanoid figure',
    'monstrosity': 'monstrous creature',
    'ooze': 'ooze, a glistening translucent blob',
    'plant': 'living plant creature of bark, leaves and vines',
    'undead': 'undead creature with a pale ghostly sheen',
}
SUBTYPES = {'goblinoid', 'gnome', 'elf', 'dwarf', 'gnoll', 'human', 'kobold', 'lizardfolk', 'merfolk', 'orc',
            'sahuagin', 'demon', 'devil', 'shapechanger', 'titan', 'grimlock'}

# Weapons it holds: only these words, from its attack names.
WEAPONS = ['greatsword', 'longsword', 'shortsword', 'scimitar', 'rapier', 'dagger', 'greataxe', 'battleaxe', 'handaxe',
           'warhammer', 'light hammer', 'mace', 'morningstar', 'war pick', 'club', 'greatclub', 'spear', 'javelin', 'pike',
           'glaive', 'trident', 'harpoon', 'sickle', 'longbow', 'shortbow', 'heavy crossbow', 'light crossbow',
           'hand crossbow', 'sling', 'pistol', 'whip', 'staff', 'shield']
# Its natural weapons, from its attack names: the word in the name → the words in the prompt.
NATURAL = {
    'bite': 'fanged jaws', 'bites': 'fanged jaws', 'claw': 'sharp claws', 'claws': 'sharp claws', 'rend': 'sharp claws',
    'talons': 'talons', 'beak': 'a hooked beak', 'gore': 'horns', 'horn': 'a horn', 'tusk': 'tusks', 'tentacle': 'tentacles',
    'tentacles': 'tentacles', 'sting': 'a stinger', 'stinger': 'a stinger', 'pincer': 'pincers', 'hooves': 'hooves',
    'tail': 'a heavy tail', 'pseudopod': 'reaching pseudopods', 'slam': 'massive fists', 'fist': 'heavy fists',
}
BREATH = {'fire': 'flames curling from its jaws', 'cold': 'frost on its breath', 'lightning': 'crackling lightning',
          'acid': 'dripping acid', 'poison': 'poisonous green vapour', 'steam': 'hissing steam'}
# Traits that change how it looks: the trait's name → the words in the prompt.
TRAITS = {
    'amphibious': 'glistening wet skin', 'water breathing': 'aquatic features', 'spider climb': 'clinging, spidery stance',
    'web walker': 'strands of web', 'incorporeal movement': 'translucent, ghostly body', 'fire aura': 'wreathed in flame',
    'illumination': 'shedding its own light', 'amorphous': 'shifting, shapeless body', 'air form': 'a body of swirling wind',
    'fire form': 'a body of living fire', 'transparent': 'nearly transparent body', 'false appearance': 'disguised as an object',
    'multiple heads': 'many heads', 'heated body': 'glowing hot skin', 'stench': 'a foul, grimy look',
    'regeneration': 'knitting flesh', 'barbed hide': 'barbed hide', 'stone camouflage': 'stone-coloured skin',
    'sunlight sensitivity': 'pale, light-shy eyes', 'siege monster': 'massive bulk', 'swarm': 'a dense swarm',
}

def load(year):
    with open(os.path.join(ROOT, 'data', 'monsters-%s.json' % year)) as f:
        return json.load(f)['m']

def words(s): return re.sub(r'\s*\(.*?\)', '', s).strip().lower()

def describe(m):
    size, t = m['s'], m['t']
    base = t.split(' (')[0]
    sub = re.search(r'\((\w+)\)', t)
    sub = sub.group(1).lower() if sub and sub.group(1).lower() in SUBTYPES else ''
    name = m['n']
    if base.startswith('swarm'):
        what = re.sub(r'^swarm of (tiny )?', '', base, flags=re.I)
        kind = 'swarm of many tiny ' + what
    else:
        kind = TYPE.get(base, base)
        if sub: kind = sub + ' ' + kind
    bits = []
    speed = (m['x'].split('\n')[0] if m['x'].startswith('Speed') else '').lower()
    if 'fly' in speed and base not in ('dragon',): bits.append('airborne')
    if 'swim' in speed and 'fly' not in speed: bits.append('built for swimming')
    if 'burrow' in speed: bits.append('a burrowing digger')
    held, nat, breath = [], [], []
    for a in m.get('a') or []:
        w = words(a[0])
        for wp in WEAPONS:
            if re.search(r'\b' + wp + r'\b', w) and wp not in held and not any(wp in h for h in held): held.append(wp)
        for k, v in NATURAL.items():
            if re.search(r'\b' + k + r'\b', w) and v not in nat: nat.append(v)
        bm = re.match(r'(\w+) breath', w)
        if bm and bm.group(1) in BREATH and BREATH[bm.group(1)] not in breath: breath.append(BREATH[bm.group(1)])
    if held: bits.append('holding a ' + ' and a '.join(held[:2]))
    if nat and base != 'humanoid': bits.append('with ' + ' and '.join(nat[:2]))
    bits += breath[:1]
    tr = m['x'].split('TRAITS\n')[1].split('\nACTIONS')[0] if 'TRAITS\n' in m['x'] else ''
    for line in tr.split('\n'):
        k = words(line.split('.')[0])
        if k in TRAITS and TRAITS[k] not in bits: bits.append(TRAITS[k])
    bits = bits[:4]
    sc = SCALE.get(size, 'a')
    if sc == 'a' and kind[:1] in 'aeiou': sc = 'an'
    desc = '%s, %s %s' % (name, sc, kind)
    if bits: desc += ', ' + ', '.join(bits)
    return desc

def main():
    by = {}
    for year in ('2014', '2024'):
        for m in load(year):
            e = by.setdefault(m['i'], {'m': m, 'books': []})
            e['m'] = m if year == '2024' else e['m']
            e['books'].append(year)
    rows = []
    for i in sorted(by):
        m, books = by[i]['m'], by[i]['books']
        d = describe(m)
        rows.append({'i': i, 'n': m['n'], 's': m['s'], 't': m['t'], 'cr': m.get('cr', ''), 'books': books,
                     'desc': d, 'prompt': d + '. ' + STYLE})
    out = {
        'lic': ('Prompts written for Dungeon Tracker from the System Reference Document 5.2 and 5.1 by Wizards of the '
                'Coast LLC, licensed CC-BY-4.0 (creativecommons.org/licenses/by/4.0).'),
        'pack': 'base', 'style': STYLE, 'negative': NEGATIVE, 'size': SIZE, 'framing': FRAMING,
        'count': len(rows), 'prompts': rows,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
        f.write('\n')
    print('wrote', OUT, len(rows), 'prompts')

if __name__ == '__main__':
    main()
