# Builds data/art/items.json, the art library's item set (#295; spec in the project doc claude/art-library.md): the 440
# SRD 5.2 items in data/items.json grouped into families, one drawing each (one longsword for every longsword, magic
# or not), with the rarity as a ring colour and small marks (flame, frost, +1…) layered on, like the monster families
# (#289). Potions share one bottle drawing in their own liquid colour. Each family gets one painted-pack prompt in the
# base style, worded for an object; a later part draws the icons (the "families" index below is its list).
# Look-alikes share a drawing (MERGE): every crossbow is one crossbow, every chain armour one mail coat.
# Every item must land in a family: an item this file doesn't place stops the script, and tools/test/art-prompts.js
# fails on one left out. Grounded in D&D's own world: SRD item names only, no Wizards' named artifacts beyond the SRD.
# usage (from the repo root): python3 tools/art/items.py           → writes data/art/items.json
#                             python3 tools/art/items.py samples   → prints 20 sample prompts
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'art', 'items.json')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prompts import STYLE as MONSTER_STYLE, NEGATIVE as MONSTER_NEGATIVE, SIZE
# the base pack's one style, worded for an object, so items sit next to the monsters and NPCs
STYLE = MONSTER_STYLE.replace('creature', 'item')
NEGATIVE = MONSTER_NEGATIVE.replace('more than one creature', 'more than one item') + ', hands, people'
FRAMING = 'round token, a single object at a slight angle from above, centred, plain light-grey background'

# Rarity: the ring colour (the usual green, blue, purple, orange ladder players know); mundane gear has no ring.
RARITY = {
    'mundane':   {'n': 'Mundane',   'col': None,      'words': ''},
    'common':    {'n': 'Common',    'col': '#B8BEC6', 'words': 'a faint magical shimmer'},
    'uncommon':  {'n': 'Uncommon',  'col': '#4FA34A', 'words': 'a soft green magical glow'},
    'rare':      {'n': 'Rare',      'col': '#3F7FD0', 'words': 'a clear blue magical glow'},
    'very-rare': {'n': 'Very rare', 'col': '#9A55C8', 'words': 'a strong violet magical glow'},
    'legendary': {'n': 'Legendary', 'col': '#E08A2E', 'words': 'a brilliant golden-orange magical aura'},
    'artifact':  {'n': 'Artifact',  'col': '#C8443A', 'words': 'an overwhelming deep-red magical aura'},
    'varies':    {'n': 'Rarity varies', 'col': '#C9A63A', 'words': 'a magical glow'},
}
# Small marks on the drawing (and words in a prompt): what the item does that you can see.
MARKS = {
    'plus1': {'n': '+1', 'words': 'one small glowing stud'},
    'plus2': {'n': '+2', 'words': 'two small glowing studs'},
    'plus3': {'n': '+3', 'words': 'three small glowing studs'},
    'flame': {'n': 'fire', 'words': 'licking flames'},
    'frost': {'n': 'cold', 'words': 'frost and rime'},
    'bolt':  {'n': 'lightning or thunder', 'words': 'crackling lightning'},
    'venom': {'n': 'poison', 'words': 'dripping green venom'},
    'holy':  {'n': 'radiant', 'words': 'radiant golden light'},
    'shadow': {'n': 'necrotic or fiendish', 'words': 'curling dark smoke'},
    'wave':  {'n': 'water', 'words': 'swirling water'},
    'wind':  {'n': 'air or flight', 'words': 'swirling wind'},
    'stone': {'n': 'earth', 'words': 'floating stone chips'},
    'star':  {'n': 'stars', 'words': 'tiny glinting stars'},
    'eye':   {'n': 'sight or the mind', 'words': 'a glowing eye motif'},
}
MARK_WORDS = [  # first match in the item's name wins
    (r'\+3\b', 'plus3'), (r'\+2\b', 'plus2'), (r'\+1\b', 'plus1'),
    (r'flame|fire|efreeti|brazier', 'flame'), (r'frost|winterlands|warmth', 'frost'),
    (r'lightning|thunder|shooting stars', 'bolt'), (r'venom|poison', 'venom'),
    (r'holy|sun blade|pure good|defender|disruption|prayer', 'holy'),
    (r'life stealing|nine lives|withering|ultimate evil|demon|terror|vulnerability|devouring|haunting', 'shadow'),
    (r'water|fish|manta|swimming', 'wave'), (r'\bair\b|wind|zephyr|flying|levitation|feather', 'wind'),
    (r'earth|stone of', 'stone'), (r'stars', 'star'),
    (r'seeing|eyes|eagle|mind|telepathy|clairvoyance|detection|revealing|true', 'eye'),
]

# Families: id → (kind, what it looks like). Kinds: weapon, armour, ammunition, potion, ring, wand, staff, rod, scroll,
# wondrous, tool, gear, pack. The weapon and armour families are the SRD's own names.
WEAPONS = {
    'battleaxe': 'a single-bladed battleaxe', 'blowgun': 'a long thin blowgun tube', 'club': 'a rough wooden club',
    'dagger': 'a straight dagger', 'dart': 'a set of throwing darts', 'flail': 'a flail with a spiked ball on a chain',
    'glaive': 'a glaive, a long pole with a curved blade', 'greataxe': 'a huge double-bladed greataxe',
    'greatclub': 'a massive knotted greatclub', 'greatsword': 'a long two-handed greatsword',
    'halberd': 'a halberd, an axe blade and spike on a long pole', 'hand-crossbow': 'a small one-handed crossbow',
    'handaxe': 'a small throwing handaxe', 'heavy-crossbow': 'a big heavy crossbow with a crank',
    'javelin': 'a light throwing javelin', 'lance': 'a long tapered jousting lance',
    'light-crossbow': 'a light crossbow', 'light-hammer': 'a small light hammer', 'longbow': 'a tall longbow',
    'longsword': 'a longsword with a cross guard', 'mace': 'a flanged mace', 'maul': 'a huge two-handed maul',
    'morningstar': 'a spiked morningstar', 'musket': 'a long musket', 'pike': 'a very long pike',
    'pistol': 'a flintlock pistol', 'quarterstaff': 'a plain wooden quarterstaff', 'rapier': 'a slim rapier with a swept hilt',
    'scimitar': 'a curved scimitar', 'shortbow': 'a short curved bow', 'shortsword': 'a short sword',
    'sickle': 'a sickle with a curved blade', 'sling': 'a leather sling', 'spear': 'a spear', 'trident': 'a three-pronged trident',
    'war-pick': 'a war pick with a spiked head', 'warhammer': 'a warhammer', 'whip': 'a coiled leather whip',
}
ARMOUR = {
    'padded-armor': 'quilted padded armour', 'leather-armor': 'a boiled leather cuirass', 'studded-leather-armor': 'studded leather armour',
    'hide-armor': 'rough hide armour with fur', 'chain-shirt': 'a chain shirt', 'scale-mail': 'a coat of scale mail',
    'breastplate': 'a polished steel breastplate', 'half-plate-armor': 'half plate armour', 'ring-mail': 'ring mail armour',
    'chain-mail': 'a full suit of chain mail', 'splint-armor': 'splint armour of metal strips', 'plate-armor': 'a full suit of plate armour',
    'shield': 'a round-topped shield',
}
OTHER = {
    # ammunition
    'arrows': ('ammunition', 'a bundle of arrows'), 'bolts': ('ammunition', 'a bundle of crossbow bolts'),
    'sling-bullets': ('ammunition', 'a pile of round sling bullets'), 'firearm-bullets': ('ammunition', 'lead musket balls and a powder horn'),
    'needles': ('ammunition', 'a few blowgun needles'),
    # potions and the like
    'potion': ('potion', 'a round glass potion bottle with a cork'),
    'flask': ('potion', 'a small stoppered flask'),
    'oil': ('potion', 'a slim glass vial of oil'),
    # magic by type
    'ring': ('ring', 'a ring with a set stone'), 'wand': ('wand', 'a slender wand'), 'staff': ('staff', 'a tall carved staff with a topped head'),
    'rod': ('rod', 'a short metal rod with a decorated head'), 'scroll': ('scroll', 'a rolled scroll tied with a ribbon'),
    # wondrous items, by what they are
    'amulet': ('wondrous', 'an amulet on a chain'), 'necklace': ('wondrous', 'a necklace of beads'), 'belt': ('wondrous', 'a wide belt with a buckle'),
    'boots': ('wondrous', 'a pair of boots'), 'bracers': ('wondrous', 'a pair of bracers'), 'gloves': ('wondrous', 'a pair of gloves'),
    'cloak': ('wondrous', 'a hooded cloak'), 'robe': ('wondrous', 'a long robe'), 'helm': ('wondrous', 'a helm'),
    'hat': ('wondrous', 'a wide-brimmed hat'), 'circlet': ('wondrous', 'a thin circlet'), 'goggles': ('wondrous', 'a pair of goggles with round lenses'),
    'bag': ('wondrous', 'a cloth bag tied at the top'), 'dust': ('wondrous', 'a small packet of glittering dust'),
    'horn': ('wondrous', 'a curved horn'), 'crystal-ball': ('wondrous', 'a crystal ball on a small stand'),
    'book': ('wondrous', 'a thick leather-bound book'), 'deck': ('wondrous', 'a fanned deck of cards'),
    'gem': ('wondrous', 'a faceted gem'), 'figurine': ('wondrous', 'a small carved animal figurine'),
    'carpet': ('wondrous', 'a rolled-out patterned carpet'), 'broom': ('wondrous', 'a broom'),
    'bottle': ('wondrous', 'a stoppered bottle'), 'cube': ('wondrous', 'a small carved cube'), 'rope': ('wondrous', 'a coil of rope'),
    'horseshoes': ('wondrous', 'a pair of horseshoes'), 'pipes': ('wondrous', 'a set of pipes'),
    'candle': ('wondrous', 'a candle in a holder'), 'lantern': ('wondrous', 'a lantern'), 'feather': ('wondrous', 'a single feather'),
    'fan': ('wondrous', 'a folding fan'), 'wings': ('wondrous', 'a folded pair of feathered wings'), 'boat': ('wondrous', 'a small wooden boat'),
    'fortress': ('wondrous', 'a tiny metal cube shaped like a tower'), 'mirror': ('wondrous', 'a framed mirror'),
    'crab-apparatus': ('wondrous', 'a sealed iron barrel with crab-like legs and claws'),
    'elemental-vessel': ('wondrous', 'a carved ceremonial bowl'), 'bell': ('wondrous', 'a small bell'),
    'shackles': ('wondrous', 'a pair of iron shackles'), 'jar': ('wondrous', 'a small stoppered jar'),
    'portable-hole': ('wondrous', 'a folded cloth of deep black'), 'sphere': ('wondrous', 'a floating sphere of pure darkness'),
    'stone': ('wondrous', 'a smooth polished stone'), 'eyes': ('wondrous', 'a pair of crystal lenses'),
    # tools
    'string-instrument': ('tool', 'a stringed instrument'), 'wind-instrument': ('tool', 'a wooden flute'), 'drum': ('tool', 'a hand drum'),
    'gaming-set': ('tool', 'dice and game pieces'), 'artisan-tools': ('tool', 'a hammer, chisel and tongs in a leather roll'),
    'alchemy-set': ('tool', 'glass alembics and flasks'), 'quill': ('tool', 'a quill and an inkwell'), 'paints': ('tool', 'brushes and paint pots'),
    'cookware': ('tool', 'an iron pot and a ladle'), 'map': ('tool', 'an unrolled map with a compass'), 'kit': ('tool', 'a small leather kit with pouches'),
    'lockpicks': ('tool', 'a ring of lockpicks'),
    # gear
    'backpack': ('pack', 'a full adventurer\'s backpack with a bedroll strapped on'),
    'torch': ('gear', 'a burning torch'), 'rations': ('gear', 'travel rations in a cloth'), 'waterskin': ('gear', 'a leather waterskin'),
    'bedroll': ('gear', 'a rolled bedroll'), 'tent': ('gear', 'a small two-person tent'), 'crowbar': ('gear', 'an iron crowbar'),
    'climbing-gear': ('gear', 'a grappling hook with rope'), 'chest': ('gear', 'a wooden chest with iron bands'),
    'barrel': ('gear', 'a wooden barrel'), 'caltrops': ('gear', 'a scatter of spiky caltrops'), 'trap': ('gear', 'an iron hunting trap'),
    'lock': ('gear', 'a heavy padlock'), 'spyglass': ('gear', 'a brass spyglass'), 'vial': ('gear', 'a small glass vial'),
    'tinderbox': ('gear', 'a tinderbox with flint and steel'), 'holy-symbol': ('gear', 'a holy symbol'), 'chain': ('gear', 'a length of chain'),
    'quiver': ('gear', 'a leather quiver'), 'scroll-case': ('gear', 'a leather scroll case'), 'clothes': ('gear', 'a folded set of clothes'),
    'shovel': ('gear', 'a shovel'), 'pole': ('gear', 'a ten-foot pole'), 'bucket': ('gear', 'a wooden bucket'), 'net': ('gear', 'a weighted net'),
    'mistletoe': ('gear', 'a sprig of mistletoe'), 'whistle': ('gear', 'a small signal whistle'),
    # tack and drawn vehicles (#506): one saddle, one wooden cart for every wheeled or runner vehicle
    'saddle': ('gear', 'a leather riding saddle with stirrups'), 'cart': ('gear', 'a wooden cart with two spoked wheels'),
}

# Look-alikes share one drawing, since a token is read at 40 px (the size differs, the silhouette doesn't): the old
# family → the one it joins, with that one's look. Keeps the set near 100 drawings instead of ~150.
MERGE = {
    'hand-crossbow': 'crossbow', 'light-crossbow': 'crossbow', 'heavy-crossbow': 'crossbow', 'shortbow': 'bow', 'longbow': 'bow',
    'handaxe': 'axe', 'battleaxe': 'axe', 'club': 'club', 'greatclub': 'club', 'light-hammer': 'hammer', 'warhammer': 'hammer',
    'glaive': 'polearm', 'halberd': 'polearm', 'spear': 'spear', 'pike': 'spear', 'javelin': 'spear', 'shortsword': 'sword', 'longsword': 'sword',
    'padded-armor': 'leather-armor', 'studded-leather-armor': 'leather-armor', 'chain-shirt': 'mail', 'ring-mail': 'mail',
    'chain-mail': 'mail', 'half-plate-armor': 'breastplate', 'splint-armor': 'plate-armor',
    'bolts': 'arrows', 'sling-bullets': 'shot', 'firearm-bullets': 'shot', 'needles': 'dart',
    'oil': 'flask', 'vial': 'flask', 'necklace': 'amulet', 'eyes': 'goggles', 'stone': 'gem', 'fortress': 'cube', 'sphere': 'crystal-ball',
    'chain': 'shackles', 'net': 'trap', 'whistle': 'horn', 'mistletoe': 'holy-symbol', 'bucket': 'barrel', 'shovel': 'crowbar',
    'scroll-case': 'quiver', 'lock': 'chest', 'tinderbox': 'kit', 'clothes': 'robe',
}
MERGED_LOOK = {
    'crossbow': ('weapon', 'a crossbow'), 'bow': ('weapon', 'a curved bow'), 'axe': ('weapon', 'a single-bladed axe'),
    'club': ('weapon', 'a knotted wooden club'), 'hammer': ('weapon', 'a war hammer'), 'polearm': ('weapon', 'a polearm with a broad blade on a long shaft'),
    'spear': ('weapon', 'a spear'), 'sword': ('weapon', 'a straight sword with a cross guard'),
    'leather-armor': ('armour', 'a leather cuirass'), 'mail': ('armour', 'a coat of chain mail'), 'breastplate': ('armour', 'a polished steel breastplate'),
    'plate-armor': ('armour', 'a full suit of plate armour'), 'arrows': ('ammunition', 'a bundle of arrows'),
    'shot': ('ammunition', 'a small pile of round lead shot'), 'dart': ('weapon', 'a set of throwing darts'),
    'flask': ('potion', 'a small stoppered glass flask'), 'amulet': ('wondrous', 'an amulet on a chain'), 'goggles': ('wondrous', 'a pair of goggles with round lenses'),
    'gem': ('wondrous', 'a faceted gem'), 'cube': ('wondrous', 'a small carved cube'), 'crystal-ball': ('wondrous', 'a crystal ball on a small stand'),
    'shackles': ('wondrous', 'a pair of iron shackles on a chain'), 'trap': ('gear', 'an iron hunting trap'), 'horn': ('wondrous', 'a curved horn'),
    'holy-symbol': ('gear', 'a holy symbol on a cord'), 'barrel': ('gear', 'a wooden barrel'), 'crowbar': ('gear', 'an iron crowbar'),
    'quiver': ('gear', 'a leather quiver'), 'chest': ('gear', 'a wooden chest with iron bands and a lock'), 'kit': ('tool', 'a small leather kit with pouches'),
    'robe': ('wondrous', 'a long robe'),
}

# Where an item goes when its kind and name don't say it by themselves (exact SRD names).
PLACE = {
    # ammunition and magic weapons
    'Arrows': 'arrows', 'Bolts': 'bolts', 'Needles': 'needles', 'Bullets, Firearm': 'firearm-bullets', 'Bullets, Sling': 'sling-bullets',
    'Ammunition of Slaying': 'arrows', 'Ammunition, +1': 'arrows', 'Ammunition, +2': 'arrows', 'Ammunition, +3': 'arrows',
    'Berserker Axe': 'greataxe', 'Dagger of Venom': 'dagger', 'Dancing Sword': 'longsword', 'Defender': 'longsword',
    'Dragon Slayer': 'longsword', 'Dwarven Thrower': 'warhammer', 'Flame Tongue': 'longsword', 'Frost Brand': 'longsword',
    'Giant Slayer': 'greataxe', 'Hammer of Thunderbolts': 'maul', 'Holy Avenger': 'longsword', 'Javelin of Lightning': 'javelin',
    'Luck Blade': 'longsword', 'Mace of Disruption': 'mace', 'Mace of Smiting': 'mace', 'Mace of Terror': 'mace',
    'Nine Lives Stealer': 'longsword', 'Oathbow': 'longbow', 'Scimitar of Speed': 'scimitar', 'Sun Blade': 'longsword',
    'Sword of Life Stealing': 'longsword', 'Sword of Sharpness': 'longsword', 'Sword of Wounding': 'longsword',
    'Trident of Fish Command': 'trident', 'Vicious Weapon': 'longsword', 'Vorpal Sword': 'longsword', 'Weapon +1': 'longsword',
    'Weapon +2': 'longsword', 'Weapon +3': 'longsword', 'Weapon of Warning': 'longsword',
    # magic armour
    'Adamantine Armor': 'plate-armor', 'Animated Shield': 'shield', 'Armor +1': 'plate-armor', 'Armor +2': 'plate-armor',
    'Armor +3': 'plate-armor', 'Armor of Invulnerability': 'plate-armor', 'Armor of Resistance': 'chain-mail',
    'Armor of Vulnerability': 'plate-armor', 'Arrow-Catching Shield': 'shield', 'Demon Armor': 'plate-armor',
    'Dragon Scale Mail': 'scale-mail', 'Dwarven Plate': 'plate-armor', 'Elven Chain': 'chain-shirt',
    'Glamoured Studded Leather': 'studded-leather-armor', 'Mithral Armor': 'chain-mail', 'Plate Armor of Etherealness': 'plate-armor',
    'Shield +1': 'shield', 'Shield +2': 'shield', 'Shield +3': 'shield', 'Shield of Missile Attraction': 'shield', 'Spellguard Shield': 'shield',
    # potions
    'Acid': 'flask', "Alchemist's Fire": 'flask', 'Antitoxin': 'flask', 'Oil of Etherealness': 'oil', 'Oil of Sharpness': 'oil',
    'Oil of Slipperiness': 'oil',
    # wondrous items that aren't named for their kind
    'Apparatus of the Crab': 'crab-apparatus', 'Bead of Force': 'gem', 'Bowl of Commanding Water Elementals': 'elemental-vessel',
    'Brazier of Commanding Fire Elementals': 'elemental-vessel', 'Censer of Controlling Air Elementals': 'elemental-vessel',
    'Stone of Controlling Earth Elementals': 'elemental-vessel', 'Brooch of Shielding': 'amulet', 'Cape of the Mountebank': 'cloak',
    'Mantle of Spell Resistance': 'cloak', 'Chime of Opening': 'bell', 'Cubic Gate': 'cube', 'Cube of Force': 'cube',
    'Decanter of Endless Water': 'bottle', 'Efreeti Bottle': 'bottle', 'Eversmoking Bottle': 'bottle', 'Iron Flask': 'bottle',
    'Deck of Illusions': 'deck', 'Mysterious Deck': 'deck', 'Dimensional Shackles': 'shackles', 'Iron Bands': 'shackles',
    'Dragon Orb': 'crystal-ball', 'Elemental Gem': 'gem', 'Gem of Brightness': 'gem', 'Gem of Seeing': 'gem', 'Ioun Stone': 'gem',
    'Pearl of Power': 'gem', 'Stone of Good Luck (Luckstone)': 'stone', 'Efficient Quiver': 'quiver', 'Eyes of Charming': 'eyes',
    'Eyes of Minute Seeing': 'eyes', 'Eyes of the Eagle': 'eyes', 'Feather Token': 'feather', 'Figurine of Wondrous Power': 'figurine',
    'Folding Boat': 'boat', 'Gauntlets of Ogre Power': 'gloves', 'Goggles of Night': 'goggles', 'Handy Haversack': 'bag',
    'Headband of Intellect': 'circlet', 'Circlet of Blasting': 'circlet', 'Horseshoes of a Zephyr': 'horseshoes', 'Horseshoes of Speed': 'horseshoes',
    'Immovable Rod': 'rod', 'Instant Fortress': 'fortress', 'Lantern of Revealing': 'lantern', 'Manual of Bodily Health': 'book',
    'Manual of Gainful Exercise': 'book', 'Manual of Golems': 'book', 'Manual of Quickness of Action': 'book', 'Tome of Clear Thought': 'book',
    'Tome of Leadership and Influence': 'book', 'Tome of Understanding': 'book', 'Marvelous Pigments': 'jar', 'Sovereign Glue': 'jar',
    'Universal Solvent': 'jar', 'Medallion of Thoughts': 'amulet', 'Periapt of Health': 'amulet', 'Periapt of Proof against Poison': 'amulet',
    'Periapt of Wound Closure': 'amulet', 'Scarab of Protection': 'amulet', 'Talisman of Pure Good': 'amulet', 'Talisman of the Sphere': 'amulet',
    'Talisman of Ultimate Evil': 'amulet', 'Portable Hole': 'portable-hole', 'Well of Many Worlds': 'portable-hole',
    'Slippers of Spider Climbing': 'boots', 'Winged Boots': 'boots', 'Sphere of Annihilation': 'sphere', 'Spell Scroll': 'scroll',
    'Wind Fan': 'fan', 'Wings of Flying': 'wings', 'Bag of Beans': 'bag', 'Bag of Devouring': 'bag', 'Bag of Holding': 'bag', 'Bag of Tricks': 'bag',
    'Broom of Flying': 'broom', 'Carpet of Flying': 'carpet', 'Candle of Invocation': 'candle', 'Mirror of Life Trapping': 'mirror',
    'Pipes of Haunting': 'pipes', 'Pipes of the Sewers': 'pipes', 'Crystal Ball': 'crystal-ball',
    # tools
    "Alchemist's Supplies": 'alchemy-set', "Brewer's Supplies": 'alchemy-set', "Glassblower's Tools": 'alchemy-set',
    'Bagpipes': 'wind-instrument', 'Flute': 'wind-instrument', 'Pan flute': 'wind-instrument', 'Shawm': 'wind-instrument',
    'Horn': 'horn', 'Drum': 'drum', 'Dulcimer': 'string-instrument', 'Lute': 'string-instrument', 'Lyre': 'string-instrument', 'Viol': 'string-instrument',
    'Dice': 'gaming-set', 'Dragonchess': 'gaming-set', 'Three-Dragon Ante': 'deck', 'Playing Cards': 'deck',
    "Calligrapher's Supplies": 'quill', "Painter's Supplies": 'paints', "Cook's Utensils": 'cookware',
    "Cartographer's Tools": 'map', "Navigator's Tools": 'map', 'Forgery Kit': 'kit', 'Herbalism Kit': 'kit', "Poisoner's Kit": 'kit',
    "Thieves' Tools": 'lockpicks',
    # gear
    'Amulet': 'holy-symbol', 'Emblem': 'holy-symbol', 'Reliquary': 'holy-symbol', 'Backpack': 'backpack', 'Ball bearings': 'caltrops',
    'Caltrops': 'caltrops', 'Spikes, Iron': 'caltrops', 'Barrel': 'barrel', 'Basket': 'bucket', 'Bucket': 'bucket', 'Jug': 'bucket',
    'Pot, Iron': 'cookware', 'Bedroll': 'bedroll', 'Blanket': 'bedroll', 'Bell': 'bell', 'Block and tackle': 'climbing-gear',
    'Grappling Hook': 'climbing-gear', "Climber's Kit": 'climbing-gear', 'Ladder': 'pole', 'Pole': 'pole', 'Rope': 'rope', 'String': 'rope',
    'Book': 'book', 'Spellbook': 'book', 'Bottle, Glass': 'bottle', 'Case, Crossbow Bolt': 'quiver', 'Quiver': 'quiver',
    'Case, Map or Scroll': 'scroll-case', 'Chain': 'chain', 'Manacles': 'shackles', 'Chest': 'chest', 'Lock': 'lock',
    'Clothes, Fine': 'clothes', "Clothes, Traveler's": 'clothes', 'Costume': 'clothes', 'Robe': 'robe', 'Component Pouch': 'bag',
    'Pouch': 'bag', 'Sack': 'bag', 'Crowbar': 'crowbar', 'Ram, Portable': 'crowbar', 'Shovel': 'shovel', 'Crystal': 'crystal-ball',
    'Orb': 'crystal-ball', 'Disguise Kit': 'kit', "Healer's Kit": 'kit', 'Flask': 'vial', 'Vial': 'vial', 'Holy Water': 'vial',
    'Perfume': 'vial', 'Oil': 'vial', 'Poison, Basic': 'vial', 'Ink': 'quill', 'Ink Pen': 'quill', 'Paper': 'scroll', 'Parchment': 'scroll',
    'Map': 'map', 'Hunting Trap': 'trap', 'Net': 'net', 'Lamp': 'lantern', 'Lantern, Bullseye': 'lantern', 'Lantern, Hooded': 'lantern',
    'Candle': 'candle', 'Torch': 'torch', 'Tinderbox': 'tinderbox', 'Magnifying Glass': 'spyglass', 'Spyglass': 'spyglass',
    'Mirror': 'mirror', 'Rations': 'rations', 'Waterskin': 'waterskin', 'Tent': 'tent', 'Rod': 'rod', 'Staff': 'staff', 'Wand': 'wand',
    'Yew Wand': 'wand', 'Signal Whistle': 'whistle', 'Sprig of Mistletoe': 'mistletoe', 'Spell Scroll, Cantrip': 'scroll',
    'Spell Scroll, Level 1': 'scroll',
    # SRD tack, vehicles and higher scrolls (#506)
    **{'Spell Scroll, Level %d' % n: 'scroll' for n in range(2, 10)},
    'Saddle, Exotic': 'saddle', 'Saddle, Military': 'saddle', 'Saddle, Riding': 'saddle',
    'Carriage': 'cart', 'Cart': 'cart', 'Chariot': 'cart', 'Sled': 'cart', 'Wagon': 'cart',
    'Airship': 'boat', 'Galley': 'boat', 'Keelboat': 'boat', 'Longship': 'boat', 'Rowboat': 'boat', 'Sailing Ship': 'boat', 'Warship': 'boat',
}
# By the first word of a wondrous item's name, when PLACE doesn't name it.
FIRST = {'amulet': 'amulet', 'necklace': 'necklace', 'belt': 'belt', 'boots': 'boots', 'bracers': 'bracers', 'gloves': 'gloves',
         'cloak': 'cloak', 'robe': 'robe', 'helm': 'helm', 'hat': 'hat', 'horn': 'horn', 'brass': 'horn', 'bronze': 'horn', 'iron': 'horn',
         'silver': 'horn', 'crystal': 'crystal-ball', 'dust': 'dust', 'rope': 'rope', 'rod': 'rod', 'staff': 'staff', 'wand': 'wand', 'ring': 'ring'}
# Potion colours: the liquid, so a potion reads at a glance (healing red, as at every table).
POTION = {
    'Potion of Healing': ('#C8302C', 'red'), 'Potion of Greater Healing': ('#C8302C', 'red'), 'Potion of Superior Healing': ('#C8302C', 'red'),
    'Potion of Supreme Healing': ('#C8302C', 'red'), 'Potion of Animal Friendship': ('#8A6A3A', 'brown'),
    'Potion of Clairvoyance': ('#4A8FC8', 'sky-blue'), 'Potion of Climbing': ('#9A8A6A', 'brown and white swirled'),
    'Potion of Diminution': ('#7AC8C0', 'pale teal'), 'Potion of Flying': ('#E8E8F0', 'cloudy white'),
    'Potion of Gaseous Form': ('#B8C0C8', 'misty grey'), 'Potion of Giant Strength': ('#B0702A', 'amber'),
    'Potion of Growth': ('#D86A2A', 'orange'), 'Potion of Heroism': ('#3F6AC8', 'bright blue'),
    'Potion of Invisibility': ('#D8E8F0', 'nearly clear'), 'Potion of Mind Reading': ('#9A55C8', 'purple'),
    'Potion of Poison': ('#5E9A3A', 'murky green'), 'Potion of Resistance': ('#8A8A8A', 'silvery grey'),
    'Potion of Speed': ('#E8C83A', 'bright yellow'), 'Potion of Water Breathing': ('#3A8AA8', 'sea-green'),
    'Philter of Love': ('#E07AA8', 'rose-pink'),
}
# Potion of Healing has no rarity in data/items.json (it's sold as gear); the SRD makes it common.
RARITY_FIX = {'Potion of Healing': 'common'}

def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def rarity_of(it):
    if it['n'] in RARITY_FIX: return RARITY_FIX[it['n']]
    r = (it.get('rar') or '').lower()
    if not r: return 'mundane'
    if 'varies' in r: return 'varies'
    for k in ('very rare', 'uncommon', 'common', 'rare', 'legendary', 'artifact'):
        if r.startswith(k): return k.replace(' ', '-')
    sys.exit('unknown rarity: %s (%s)' % (r, it['n']))

def family_of(it):
    f = family_raw(it)
    return MERGE.get(f, f)

def family_raw(it):
    n = it['n']
    if n in PLACE: return PLACE[n]
    if it['k'] == 'weapon': return slug(n)
    if it['k'] == 'armor': return slug(n)
    if it['k'] == 'pack': return 'backpack'
    if it['k'] == 'potion': return 'potion'
    if it['k'] == 'tool' and re.search(r"tools$", n, re.I): return 'artisan-tools'
    if it['k'] == 'magic':
        w = n.split()[0].lower()
        if w in FIRST: return FIRST[w]
    return None

def mark_of(it):
    n = it['n'].lower()
    for rx, mk in MARK_WORDS:
        if re.search(rx, n): return mk
    return ''

def families():
    f = {k: ('weapon', v) for k, v in WEAPONS.items()}
    f.update({k: ('armour', v) for k, v in ARMOUR.items()})
    f.update(OTHER)
    for k in MERGE: f.pop(k, None)
    f.update(MERGED_LOOK)
    return f

def main():
    src = json.load(open(os.path.join(ROOT, 'data', 'items.json')))['items']
    FAM = families()
    # #506: an item a split-family brief names in its covers (data/art/dm-library.json) gets that painting (a); the
    # rest, magic variants included, keep their family's
    OWN = {c.lower(): b['id'] for b in json.load(open(os.path.join(ROOT, 'data', 'art', 'dm-library.json')))['items'] for c in b.get('covers', [])}
    rows, miss = {}, []
    for it in src:
        fam = family_of(it)
        if fam not in FAM: miss.append('%s → %s' % (it['n'], fam)); continue
        row = {'f': fam, 'r': rarity_of(it)}
        mk = mark_of(it) if (it['k'] == 'magic' or it.get('rar') or it['n'] in RARITY_FIX) else ''
        if mk: row['m'] = mk
        if it['n'] in POTION: row['c'] = POTION[it['n']][0]
        if it['n'].lower() in OWN: row['a'] = OWN[it['n'].lower()]
        rows[it['n']] = row
    if miss: sys.exit('items with no family:\n  ' + '\n  '.join(miss))
    used = {r['f'] for r in rows.values()}
    unused = sorted(set(FAM) - used)
    if unused: sys.exit('families with no item: ' + ', '.join(unused))
    fams = {}
    for k in sorted(FAM):
        kind, look = FAM[k]
        members = sorted(n for n, r in rows.items() if r['f'] == k)
        desc = '%s, %s' % (k.replace('-', ' ').capitalize(), look)
        fams[k] = {'kind': kind, 'n': len(members), 'desc': desc, 'tpl': desc + '{rarity}{mark}', 'prompt': desc + '. ' + STYLE}
    out = {
        'about': ('The art library\'s items (#295, tools/art/items.py writes this file): every item in data/items.json '
                  '(items: name → f family, r rarity, m mark, c potion colour, a its own painting when a brief in dm-library.json covers it) and the families a later part draws, one '
                  'drawing each (families: kind, member count, prompt). A prompt for one item is its family\'s tpl with '
                  '{rarity} and {mark} filled from the words below (", with a soft green magical glow"); a mundane item '
                  'uses the family prompt as it is.'),
        'lic': ('Prompts written for Dungeon Tracker from the System Reference Document 5.2 by Wizards of the Coast LLC, '
                'licensed CC-BY-4.0 (creativecommons.org/licenses/by/4.0).'),
        'pack': 'base', 'style': STYLE, 'negative': NEGATIVE, 'size': SIZE, 'framing': FRAMING,
        'rarity': RARITY, 'marks': MARKS, 'count': {'items': len(rows), 'families': len(fams)},
        'families': fams, 'items': rows,
    }
    with open(OUT, 'w') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=0); fh.write('\n')
    print('wrote', OUT, len(rows), 'items in', len(fams), 'families')

def prompt_for(d, name):
    r = d['items'][name]; f = d['families'][r['f']]
    rar = d['rarity'][r['r']]['words']; mk = d['marks'][r['m']]['words'] if r.get('m') else ''
    extra = ''
    if r.get('c'): extra = ', filled with %s liquid' % POTION[name][1]
    s = f['tpl'].replace('{rarity}', extra + (', with ' + rar if rar else '')).replace('{mark}', (' and ' if rar else ', with ') + mk if mk else '')
    return s + '. ' + d['style']

def samples():
    d = json.load(open(OUT))
    pick = ['Longsword', 'Flame Tongue', 'Frost Brand', 'Weapon +2', 'Holy Avenger', 'Potion of Healing', 'Potion of Speed',
            'Oil of Sharpness', 'Ring of Invisibility', 'Wand of Fireballs', 'Staff of Frost', 'Spell Scroll', 'Bag of Holding',
            'Cloak of the Bat', 'Boots of Speed', 'Plate Armor', 'Shield +1', "Thieves' Tools", 'Lute', 'Torch']
    for k, n in enumerate(pick):
        r = d['items'][n]
        print('%2d. %s [%s, %s%s]: %s' % (k + 1, n, r['f'], d['rarity'][r['r']]['n'], ', ' + r['m'] if r.get('m') else '', prompt_for(d, n)[:-len(d['style']) - 2]))

if __name__ == '__main__':
    samples() if sys.argv[1:] == ['samples'] else main()
