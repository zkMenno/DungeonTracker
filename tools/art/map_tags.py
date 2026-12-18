#!/usr/bin/env python3
# The battle map library's tags (#662 B): writes size, world, env, inout, vibe and light into each map of
# data/art/base-maps.json, then run tools/art/map_library.py to copy them into web/art/maps/index.json.
# size and world come from the data: size from the map's size in squares as the picker lays it (brief width, height
# from the picture's shape; see map_library.py): small fits 20 × 10, large is 30 squares or more on a side, the rest
# standard. world from the brief's group. env, inout, vibe and light are tagged by hand below, one line a map, read
# from its desc, place and setting (Claude, 8 Dec 2026, every row checked against its brief).
# Codes: env T tavern & inn, S town & street, D dungeon & crypt, C cave & underground, F forest & wilds, O coast,
# W ship & water (ships, airships, starships and trains: the vehicles), K temple & castle, P planar & strange;
# inout i indoor, o outdoor, b both; vibe (one or two) c cozy/social, t tense, e eerie, g grand, w wild, r ruined;
# light b bright, d dim, k dark. The allowed values live in VALUES (tools/test/map-library.js checks them).
import json, os, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
R = lambda p: os.path.join(ROOT, p)
VALUES = {
    'size': ['small', 'standard', 'large'],
    'world': ['Faerûn', 'other D&D worlds', 'beyond fantasy', 'generic'],
    'env': ['tavern & inn', 'town & street', 'dungeon & crypt', 'cave & underground', 'forest & wilds', 'coast',
            'ship & water', 'temple & castle', 'planar & strange'],
    'inout': ['indoor', 'outdoor', 'both'],
    'vibe': ['cozy/social', 'tense', 'eerie', 'grand', 'wild', 'ruined'],
    'light': ['bright', 'dim', 'dark'],
}
ENV = dict(zip('TSDCFOWKP', VALUES['env']))
INOUT = {'i': 'indoor', 'o': 'outdoor', 'b': 'both'}
VIBE = dict(zip('ctegwr', VALUES['vibe']))
LIGHT = {'b': 'bright', 'd': 'dim', 'k': 'dark'}
WORLD = {'faerun': 'Faerûn', 'other-dnd-worlds': 'other D&D worlds', 'beyond-fantasy': 'beyond fantasy', 'classic-encounters': 'generic'}
HAND = """
yawning-portal-taproom T i c d
waterdeep-dock-ward O o c b
waterdeep-sea-ward-villa S o g b
waterdeep-castle-ward K o g b
waterdeep-sewers D i te k
waterdeep-city-of-dead D o eg d
waterdeep-market S o c b
waterdeep-trollskull-manor T b c d
undermountain-entry D i te k
undermountain-crossroads D i t k
skullport-docks C i te d
neverwinter-river-district S o r b
neverwinter-wood-clearing F o e d
neverwinter-blacklake O o e d
baldurs-gate-lower-city S o t d
baldurs-gate-elfsong T i c d
baldurs-gate-docks O o c b
baldurs-gate-upper-city S o g b
baldurs-gate-outer-city S o c b
baldurs-gate-undercellar D i t k
candlekeep-library K i g d
candlekeep-courtyard K o g b
phandalin-inn T i c d
phandalin-town S o c b
phandalin-manor-cellar D i te k
cragmaw-hideout C i t k
wave-echo-cave C i ge k
thundertree-ruins S o re d
triboar-crossroads S o c b
daggerford-castle K o g b
high-road-ambush O o t b
trade-way-camp F o c d
dragonspear-castle K o rt b
luskan-docks O o t d
luskan-host-tower K o re d
icewind-ten-towns S o c b
icewind-bryn-shander S o c b
icewind-tundra F o w b
icewind-glacier-cave C i e d
icewind-frozen-ship W o ew b
gauntlgrym-forge K i g d
mithral-hall K i g d
menzoberranzan-street C i e d
menzoberranzan-temple K i e k
blingdenstone C i c d
underdark-tunnels C i e d
underdark-lake C i e d
silverymoon-bridge S o g b
everlund-walls S o c b
high-forest-glade F o wr b
kryptgarden-forest F o e d
red-larch-village S o c b
dessarin-river-barge W o c b
longsaddle-ranch S o c b
hellgate-keep-ruins K o re d
myth-drannor-ruins F o rg b
shadowdale-tower S o c b
cormyr-suzail-harbour O o g b
cormyr-king-forest F o w b
mulmaster-docks O o t b
zhentil-keep-ruins K o re d
elturel-cathedral K i g b
avernus-wasteland P o wr d
avernus-war-camp P o t d
chult-port-nyanzaru O o c b
chult-jungle-river F o w b
chult-ruined-temple K o re b
chult-camp-vengeance K o t b
calimport-bazaar S o c b
calimport-palace-garden K o g b
anauroch-desert-ruin F o r b
athkatla-street S o g b
tethyr-vineyard S o c b
thay-zulkir-tower K o et d
rashemen-forest F o e d
vaasa-castle K o e d
westgate-night-market S o tc d
sword-coast-lighthouse O o w b
sword-coast-smugglers-cove O b t d
mere-of-dead-men F o e d
misty-forest F o e d
greycloak-hills F o w b
evermoors F o we d
sea-of-swords-wreck O o r b
moonshae-stone-circle F o e b
dales-farmstead S o c b
spine-of-the-world-pass F o w b
hillsfar-arena S o tg b
sembia-merchant-house S i g b
waterdeep-temple-district K o g b
waterdeep-wizard-tower K i g d
yawning-portal-cellar T i t d
dwarven-mine-sword-mountains C i t k
lizardfolk-lair F o wt d
orc-war-camp F o t b
gnoll-den F o wt d
eberron-sharn-bridge S o tg d
eberron-lightning-rail W o t b
eberron-airship-deck W o tg b
eberron-mournland P o er d
eberron-construct-forge S i t d
ravenloft-village S o e d
ravenloft-castle-hall K i eg d
ravenloft-crypt D i e k
ravenloft-misty-road F o et d
ravenloft-windmill S i e d
spelljammer-ship-deck W o gw b
spelljammer-asteroid-port P o c d
spelljammer-astral-sea P o eg d
planescape-sigil-street P o e d
planescape-hive P o rt d
dark-sun-arena S o t b
dark-sun-desert F o w b
dark-sun-oasis F o c b
dragonlance-citadel K o g b
dragonlance-tree-town S o c b
greyhawk-castle-ruins K o r b
greyhawk-city-market S o c b
feywild-glade P o w b
feywild-court P o g b
shadowfell-ruin P o er d
nine-hells-throne P i gt d
abyss-pit P o we d
elemental-fire-plane P o w b
elemental-water-plane P o g d
elemental-air-plane P o w b
elemental-earth-plane P i e d
celestial-mount P o g b
tavern-generic T i c d
tavern-two-floor T i c d
cave-generic C i e k
forest-road F o t b
dungeon-room D i t k
ship-deck-generic W o w b
crypt-generic D i e k
temple-ruins K o r b
bandit-camp F o t b
goblin-warren C i t k
dragon-lair C i gt d
wizard-tower K i g d
castle-courtyard K o g b
throne-room K i g b
prison-cells D i t k
sewer D i te k
mine C i t k
graveyard D o e d
farm S o c b
village-square S o c b
city-street S o c b
docks O o c b
bridge-ravine F o tw b
river-crossing F o w b
mountain-pass F o w b
desert-ruins F o r b
swamp F o e d
snowy-forest F o w b
beach O o w b
jungle-clearing F o wr b
volcano-rim F o wt d
library K i g d
manor-house S i e d
alchemist-shop S i c d
blacksmith S i c d
market S o c b
arena S o t b
stone-circle-hill F o e d
watchtower K o rt b
elven-ruins F o rg b
scifi-cantina T i c d
scifi-desert-spaceport S o c b
scifi-starship-bridge W i g b
scifi-starship-corridor W i t d
scifi-hangar W i g b
scifi-asteroid-mine C i t d
scifi-ice-planet-base S o w b
scifi-jungle-temple K o g b
scifi-city-rooftops S o t k
scifi-derelict W i er k
scifi-mars-colony S o c b
scifi-solarpunk-city S o c b
scifi-cyberpunk-alley S o t k
scifi-space-station-ring S i c b
scifi-alien-hive C i e k
epic-elven-city S o g b
epic-dwarven-halls K i g d
epic-halfling-village S o c b
epic-fortress-city K o g b
epic-obsidian-fortress K o tr d
epic-ancient-forest F o gw b
grim-border-wall K o t d
grim-castle-feast K i c d
grim-throne-hall K i g d
grim-dragon-island K o gw b
grim-raider-camp F o t b
grim-river-ambush F o tr b
pirate-tropical-port O o c b
pirate-island-treasure O o w b
pirate-ghost-ship W o e k
pirate-sea-battle W o t b
pirate-cave-treasure C i e d
pirate-tavern T i c d
steampunk-airdock S o c b
steampunk-factory S i t d
steampunk-train W b c b
wild-west-town S o c b
wild-west-saloon T i c d
gothic-victorian-street S o e d
gothic-asylum D i e k
modern-subway C i te k
modern-forest-cabin F b c b
eastern-temple K o g b
eastern-castle K o g b
eastern-village S o c b
nordic-longhall T i c d
nordic-fjord O o w b
desert-pyramid D i te k
"""


def size_of(w, h):
    a, b = max(w, h), min(w, h)
    return 'small' if a <= 20 and b <= 10 else 'large' if a >= 30 else 'standard'


def main():
    path = R('data/art/base-maps.json')
    data = json.load(open(path, encoding='utf-8'))
    hand = {}
    for line in HAND.strip().splitlines():
        mid, env, io, vibe, light = line.split()
        if mid in hand or len(vibe) > 2:
            sys.exit(mid + ': twice, or more than two vibes')
        hand[mid] = {'env': ENV[env], 'inout': INOUT[io], 'vibe': [VIBE[v] for v in vibe], 'light': LIGHT[light]}
    ids = {m['id'] for m in data['maps']}
    if set(hand) != ids:
        sys.exit('hand tags and briefs differ: ' + ', '.join(sorted(set(hand) ^ ids)))
    for m in data['maps']:
        pw, ph = Image.open(R('web/art/maps/' + m['id'] + '.webp')).size
        w = int(m['w'])
        m['size'] = size_of(w, max(1, round(w * ph / pw)))
        m['world'] = WORLD[m['group']]
        m.update(hand[m['id']])
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('tagged %d maps' % len(data['maps']))


if __name__ == '__main__':
    main()
