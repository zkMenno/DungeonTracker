# ── NPC role icons (#331, part 5 of the icon set) ────────────────────────────────────────────────────────────────────
# One drawing per everyday NPC role in tools/art/families.json's "npcs" block (Innkeeper, Blacksmith…; the roles and
# their prompts come from data/art/npcs.json, #293), in the monster icons' style (tools/art/icon_art.py: a 48 grid,
# round 2.4 strokes in currentColor, a soft accent fill, solid ink for eyes). Every role is the same head and
# shoulders, face in the token's own colour and clothes in the role's accent, told apart by what they wear on their head and
# what they hold (on the right, big enough to read at 40 px). The SRD's own NPC stat blocks (Bandit, Guard…) are
# monsters and keep their monster family's icon.
# Species and age are marks layered on the one drawing, never a drawing per combination: the species badge sits at
# the top right like a monster's mark (MARKS['sp-<species>'], none for human), the age badge at the bottom
# left (MARKS['age-young'], MARKS['age-old']; none for adult), over the shoulder, so a hat stays in view. Props keep
# the top right clear.
# tools/art/icons.py writes them to data/art/icons-npc/; tools/test/npc-item-icons.js checks the output.
from icon_art import a, s, f, b, ca, cs, cf, dk, mk, dots

DRAW = {}

def tb(d): return f'<path style="fill:var(--tb,Canvas)" stroke="none" d="{d}"/>'
HEAD = 'M15 18A7 7 0 1 0 29 18A7 7 0 1 0 15 18Z'
BODY = 'M8 46C8 37 14 31 22 31C30 31 36 37 36 46Z'
def person(hat='', body='', prop='', face=True, head=HEAD, mouth='M19.8 22Q22 23.6 24.2 22'):
    # shoulders in the accent, then the face in the token's colour, then what's on the head, then the held prop
    # the head is drawn on a 7-unit circle and scaled up 1.2× (strokes kept at 2.4) so the face and hat read at 40 px
    top = tb(head) + s(head)
    if face: top += cf(19.4, 18, 1.25) + cf(24.6, 18, 1.25) + (s(mouth) if mouth else '')
    return b(BODY) + body + '<g transform="matrix(1.2 0 0 1.2 -4.4 -4.6)" stroke-width="2">' + top + hat + '</g>' + prop

# innkeeper: an apron over the clothes, a foaming tankard
DRAW['innkeeper'] = person(body=tb('M15 33H29V46H15Z') + s('M15 33H29V46M15 33V46M15 33L13 30.5M29 33L31 30.5'),
    prop=b('M31 29H41V44H31Z') + s('M41 32H44C45.5 32 45.5 40 44 40H41M33.5 32.5V41M36.5 32.5V41') + b('M30.5 29C30 26 33 25 34.5 26.5C35.5 24.5 39 24.5 39.5 26.5C41.5 26 42.5 28 41.5 29Z'))
# barkeep: rolled sleeves behind a bar top, pouring from a jug
DRAW['barkeep'] = person(prop=b('M3 38H45V46H3Z') + s('M3 42H45') + b('M33 22C30 22 30 26 31 28L30 35H40L39 28C40 26 40 22 37 22Z') + s('M39.5 25C43 25 43 31 39.6 31M31 22.5L28.5 20.5M35 35.5V37.5'))
# cook: a tall puffed cap, a ladle
DRAW['cook'] = person(hat=b('M15 13.5C12 13 11 9 13.5 7.5C14 4 18 3 20 5C21.5 2.5 26 2.5 27 5C29.5 3.5 33 5.5 32 8.5C34 10 32.5 13.5 29 13.5Z') + s('M15.5 11.5H28.5'),
    prop=s('M37 20V36') + b('M32 36C32 42 42 42 42 36Z'))
# blacksmith: a leather apron, a big hammer raised
DRAW['blacksmith'] = person(body=b('M15 32H29V46H15Z') + s('M17 32L15.5 29M27 32L28.5 29'),
    prop=s('M35 44L38 24') + b('M31.5 17L44 19L43 26L30.5 24Z'), mouth='M20 22.5H24')
# merchant: a fur collar, a fat coin purse
DRAW['merchant'] = person(body=s('M12 33C15 31 18 32 22 34C26 32 29 31 32 33') + cf(22, 39, 1.2) + cf(22, 43.5, 1.2),
    prop=b('M34 28L37 31L40 28C43 31 45 35 44 39C43 43 31 43 30 39C29 35 31 31 34 28Z') + s('M33 30.5H41') + s('M34.5 36.5H39.5'))
# shopkeeper: spectacles, a small box of wares
DRAW['shopkeeper'] = person(hat='<g stroke-width="1.5">' + cs(19.4, 18, 2.5) + cs(24.6, 18, 2.5) + '</g>', body=s('M18 31V46M26 31V46') + cf(22, 36, 1) + cf(22, 41, 1),
    prop=b('M30 30H44V43H30Z') + b('M30 30L33 25H41L44 30') + s('M37 30V43'))
# alchemist: goggles pushed up on the brow, a bubbling round flask
DRAW['alchemist'] = person(hat=s('M15 13Q22 10 29 13') + '<g stroke-width="1.6">' + ca(19, 11.8, 2.4) + cs(19, 11.8, 2.4) + ca(25, 11.8, 2.4) + cs(25, 11.8, 2.4) + '</g>',
    prop=b('M35 22H39V27C43 28 45 32 45 36C45 41 41 44 37 44C33 44 29 41 29 36C29 32 31 28 35 27Z') + s('M34 22H40M30 36H44') + cs(37, 18, 1.4) + cs(40, 14.5, 1))
# apothecary: herbs at the belt, a mortar and pestle
DRAW['apothecary'] = person(body=s('M12 40H32') + s('M15 40L13 45M18 40V45.5'),
    prop=b('M30 32H45C45 39 42 43 37.5 43C33 43 30 39 30 32Z') + s('M33 43.5H42M38 32L43 21') + cf(43.5, 20, 1.6))
# healer: a hood, a roll of bandage, one hand glowing
DRAW['healer'] = person(hat=s('M13.5 22C12 14 15 8 22 8C29 8 32 14 30.5 22'),
    prop=ca(38, 28, 5.5) + cs(38, 28, 3) + s('M38 25V31M35 28H41') + b('M30 36H44V43H30Z') + s('M33 36V43M41 36V43'))
# sage: a long beard and an open old tome
DRAW['sage'] = person(hat=s('M15 15C15 9 29 9 29 15'), mouth='', body=b('M17 21C16 28 19 34 22 36C25 34 28 28 27 21C25 24 19 24 17 21Z'),
    prop=b('M28 33L36 31L44 33V43L36 41L28 43Z') + s('M36 31V41M30.5 35.5L34 34.8M30.5 38.5L34 37.8M38 34.8L41.5 35.5M38 37.8L41.5 38.5'))
# librarian: a buttoned coat, a tall stack of books
DRAW['librarian'] = person(body=cf(22, 35, 1) + cf(22, 39.5, 1) + cf(22, 44, 1) + s('M17 31L22 34L27 31'),
    prop=b('M30 39H44V45H30Z') + b('M31 33H43V39H31Z') + b('M29.5 27H42.5V33H29.5Z') + b('M31 21H43V27H31Z') + s('M33 39V45M40 33V39M33 27V33'))
# scribe: a quill and a long scroll
DRAW['scribe'] = person(prop=b('M29 30H43V44H29Z') + s('M29 30C27 30 27 34 29 34M43 44C45 44 45 40 43 40M31.5 35H40M31.5 38.5H38') + b('M36 31C38 24 41 20 46 17C44 22 41 27 37.5 31Z') + s('M36 31L34 34'))
# wizard's apprentice: a too-big floppy pointed hat, a small wand with a spark
DRAW['wizards-apprentice'] = person(hat=b('M11 14.5C14 13 30 13 33 14.5L29 13C27 8 24 5 20 3C19 7 17 10 15 13Z') + s('M11 14.5C14 13 30 13 33 14.5'),
    prop=s('M32 40L41 27') + b('M42 21.5L43 24.5L46 25L43.5 27L44 30L42 28.4L39.5 30L40.3 27L38 25L41 24.5Z'))
# bard: a feathered cap, a lute
DRAW['bard'] = person(hat=b('M14 13C15 9 29 9 30 13Z') + b('M28 11C32 7 36 6 40 6.5C37 8 33 10 30 12.5'),
    prop=b('M30 33C30 28 35 26 38 29C41 28 45 31 44 36C43 42 38 45 34 44C30 43 29 38 30 33Z') + cs(37, 36, 2) + s('M38 31L44 20M42.5 19L46 21'))
# entertainer: a two-pointed jester's cap with bells, three balls in the air
DRAW['entertainer'] = person(hat=b('M14 13C13 8 10 5 6 5C8 8 9 10 9 13ZM30 13C31 8 34 5 38 5C36 8 35 10 35 13ZM9 13C14 10 30 10 35 13L33 15H11Z') + cf(6, 5, 1.6) + cf(38, 5, 1.6),
    prop=ca(32, 27, 2.6) + cs(32, 27, 2.6) + ca(41, 22, 2.6) + cs(41, 22, 2.6) + ca(42, 32, 2.6) + cs(42, 32, 2.6))
# farmer: a wide straw hat, a pitchfork
DRAW['farmer'] = person(hat=b('M7 14C11 12 33 12 37 14C35 16 9 16 7 14Z') + b('M15 13C15 8 29 8 29 13') + s('M17 10.5H27'),
    prop=s('M37 46V22M33 22V16M37 22V15M41 22V16M33 22H41'))
# miner: a helmet with a lamp, a pickaxe
DRAW['miner'] = person(hat=b('M13.5 15C13.5 8 30.5 8 30.5 15Z') + s('M12 15H32') + b('M20 6.5H24V9.5H20Z'),
    prop=s('M37 45L39 23') + b('M30 25C34 21 42 20 46 24C42 23 34 24 30 25Z'))
# fisher: a rain hat with a brim down at the back, a rod with a fish on the line
DRAW['fisher'] = person(hat=b('M13 15C12.5 8 31.5 8 31 15L35 17.5C30 16 14 16 9 17.5Z'),
    prop=s('M32 44L44 21M44 21C46 25 45 30 43 33') + b('M43 33C46 35 46 39 43 40C40 39 40 35 43 33ZM43 40L41 43H45Z'))
# hunter: a hood pulled up, a longbow
DRAW['hunter'] = person(hat=b('M13.5 22C11 14 15 7 22 7C29 7 33 14 30.5 22C29 15 26 12 22 12C18 12 15 15 13.5 22Z'),
    prop=s('M34 18C42 24 42 38 34 44M34 18V44') + s('M30 31H44') + b('M42 28L45.5 31L42 34Z'))
# woodcutter: a plaid shirt, an axe on the shoulder
DRAW['woodcutter'] = person(body=s('M12 37H33M11 42H34M17 31V46M27 31V46'),
    prop=s('M30 44L42 20') + b('M38 21C38 16 42 14 46 15L45 25C42 25 40 23 38 21Z'))
# sailor: a knit cap, a coil of rope
DRAW['sailor'] = person(hat=b('M15 14C15 8 29 8 29 14Z') + s('M14 14H30') + cf(22, 6.6, 1.8), body=s('M12 37H33M10.5 42H34'),
    prop=ca(38, 36, 7) + cs(38, 36, 7) + cs(38, 36, 3.8) + s('M38 29C35 25 36 22 39 21'))
# ship captain: a broad captain's hat, a brass spyglass
DRAW['ship-captain'] = person(hat=b('M9 13C12 6 32 6 35 13C30 11 14 11 9 13Z') + cf(22, 9.5, 1.3), body=s('M22 31V46') + cf(18, 36, 1) + cf(26, 36, 1) + cf(18, 41, 1) + cf(26, 41, 1),
    prop=b('M30 35L42 25L44.5 28L32.5 38Z') + s('M37 29.5L39.5 32.5'))
# stable hand: a cap, and a horse's head beside them (#332: the horseshoe read as a magnet)
DRAW['stable-hand'] = person(hat=b('M15 13.5C15 9 29 9 29 13.5L33 14.5H15Z'),
    prop=b('M45.5 46V34C45.5 27 42 22.5 37.5 21.5L36.5 17.5L34 21.5C31 23 29.5 26.5 29.5 30L29.8 34.5C30.2 37 33 37.5 34.5 35.5L37 33.5L38 46Z')
       + s('M38 22C41 21 43.5 23 44.5 26M41 23L46 27') + cf(36, 26.5, 1.4) + s('M31.5 33.5L33.2 33'))
# messenger: a short cap, a sealed letter
DRAW['messenger'] = person(hat=b('M15 13C15 8 29 8 29 13L33 14H15Z'),
    prop=b('M29 30H45V42H29Z') + s('M29 30L37 36L45 30') + ca(37, 37, 2.6) + cs(37, 37, 2.6))
# beggar: a ragged hood, a wooden bowl held out
DRAW['beggar'] = person(hat=s('M13.5 22C12 14 15 8 22 8C29 8 32 14 30.5 22M14 21L12.5 24M30 21L31.5 24'), body=s('M12 38L14 41L16 38M27 41L29 44L31 41'),
    prop=b('M30 33H45C45 39 42 42 37.5 42C33 42 30 39 30 33Z') + s('M31 33L28 37'), mouth='M20 23Q22 21.8 24 23')
# street urchin: a cap askew over messy hair, an apple, a cheeky grin
DRAW['street-urchin'] = person(hat=b('M14 13C14 7 28 6 30 11L34 13Z') + s('M14 13C15 14 16 15 15 16.5M29 12.5L28 15.5'),
    prop=b('M38 26C41 24 45 26 45 31C45 37 41 39 38 37.5C35 39 31 37 31 31C31 26 35 24 38 26Z') + s('M38 26C38 23 39 21 41 20'),
    mouth='M19.5 21.5Q22 24.5 24.5 21.5')
# child: a smaller figure, a wooden toy sword
DRAW['child'] = (b('M10 46C10 38 15 34 22 34C29 34 34 38 34 46Z') + tb('M15.5 24A6.5 6.5 0 1 0 28.5 24A6.5 6.5 0 1 0 15.5 24Z') + s('M15.5 24A6.5 6.5 0 1 0 28.5 24A6.5 6.5 0 1 0 15.5 24Z')
    + cf(19.7, 24, 1.15) + cf(24.3, 24, 1.15) + s('M20 27.5Q22 29 24 27.5M16 21C17 17.5 20 16.5 22 17.5C24 16.5 27 17.5 28 21')
    + b('M37 18L39 16L41 18V36H37Z') + s('M34 36H44M39 36V41'))
# elder: a heavy shawl, a carved walking stick
DRAW['elder'] = person(hat=s('M15 20.5L13.2 22M29 20.5L30.8 22'), body=b('M8 40C10 33 16 30 22 34C28 30 34 33 36 40C30 37 26 38 22 41C18 38 14 37 8 40Z'),
    prop=s('M38 46V22') + b('M38 22C38 17 44 16 44 21C44 23 42 24 41 23'), mouth='M20 22.5H24')
# town crier: a tricorne, a hand bell
DRAW['town-crier'] = person(hat=b('M12 13C14 9 18 8 22 10C26 8 30 9 32 13C28 11.5 16 11.5 12 13Z'),
    prop=b('M33 34C33 27 35 24 38 24C41 24 43 27 43 34L45 37H31Z') + s('M38 24V18') + cf(38, 40, 1.7), mouth='M20 21.5Q22 25 24 21.5')
# mayor: a chain of office with a big medallion, a rolled charter
DRAW['mayor'] = person(body=s('M13 32C15 38 19 40 22 40C25 40 29 38 31 32') + ca(22, 40, 3) + cs(22, 40, 3),
    prop=b('M30 40L40 22L44.5 24.5L34.5 42.5Z') + s('M30 40C28.5 43 32.5 45.5 34.5 42.5M40 22C41.5 19.5 45.5 21.5 44.5 24.5') + s('M35.5 31L39 33M37 37L36 40'))
# magistrate: a square cap, a gavel
DRAW['magistrate'] = person(hat=b('M12 9L22 5L32 9L22 13Z') + s('M16 11V14M28 11V14') + cf(31, 13, 1.1),
    prop=s('M34 44L40 30') + b('M33 24L45 29L43 34L31 29Z'), mouth='M20 22.5H24')
# tax collector: a sober coat, a locked coin box
DRAW['tax-collector'] = person(body=s('M17 31L22 37L27 31M22 37V46'),
    prop=b('M30 29H45V43H30Z') + s('M30 34H45M35 26H40') + cf(37.5, 38.5, 1.4) + ca(37.5, 22, 3) + cs(37.5, 22, 3), mouth='M20 22.5H24')
# royal: a crown, an ermine collar, a sceptre
DRAW['royal'] = person(hat=b('M14.5 12L14 4.5L18.5 8.5L22 3L25.5 8.5L30 4.5L29.5 12Z'), body=b('M10 36C14 32 18 31 22 33C26 31 30 32 34 36C30 37 26 37 22 35C18 37 14 37 10 36Z') + cf(15, 34.5, .9) + cf(29, 34.5, .9),
    prop=s('M37 46V22') + b('M37 22C34 22 33 19 34 17C35 15 37 14 37 12C37 14 39 15 40 17C41 19 40 22 37 22Z'))
# courtier: a ruffled lace collar, an open fan
DRAW['courtier'] = person(body=b('M12 31.5C14 28 17 30 18 31C19 28.5 21 28.5 22 30.5C23 28.5 25 28.5 26 31C27 30 30 28 32 31.5C29 34 15 34 12 31.5Z'),
    prop=b('M36 42L29 27C33 24 41 22 45 25Z') + s('M36 42L33 25.5M36 42L37.5 23.5M36 42L42 23.5'))
# servant: a plain livery, a domed tray held up
DRAW['servant'] = person(body=s('M18 31V46M26 31V46'),
    prop=s('M29 30H45') + b('M31 30C31 24 43 24 43 30Z') + cf(37, 23, 1.3) + s('M36 30V34L33 36'), mouth='M20 22H24')
# monk: a shaved head, hands clasped, prayer beads
DRAW['monk'] = person(body=b('M17 36L22 30L27 36L22 41Z') + s('M14 31C14 36 16 40 19 42M30 31C30 36 28 40 25 42') + cf(19.5, 43.5, 1.3) + cf(22, 44.5, 1.3) + cf(24.5, 43.5, 1.3),
    mouth='M20 22.5H24')
# hermit: wild hair under a patched hood, a rough staff
DRAW['hermit'] = person(hat=b('M12.5 24C10 14 14 6 22 6C30 6 34 14 31.5 24C30 16 26.5 12.5 22 12.5C17.5 12.5 14 16 12.5 24Z') + s('M15 24L13 28M29 24L31 28M18.5 26L17 29M25.5 26L27 29'),
    prop=s('M39 46L36 16M36 16C34 14 33 12 34 10M36 16C38 14.5 40 14.5 41 13'), mouth='')
# fortune teller: a headscarf with a coin fringe, a glowing crystal ball
DRAW['fortune-teller'] = person(hat=b('M14 16C13 9 31 9 30 16C26 13 18 13 14 16Z') + cf(16, 16.5, .9) + cf(19, 15, .9) + cf(25, 15, .9) + cf(28, 16.5, .9),
    prop=ca(37.5, 30, 6.5) + cs(37.5, 30, 6.5) + s('M35 27.5Q36.5 26 38 26.5') + b('M31.5 37H43.5L45 42H30Z'))
# smuggler: a bandana knotted at the side, a small crate
DRAW['smuggler'] = person(hat=b('M14.5 14C14.5 8 29.5 8 29.5 14Z') + s('M29.5 13L33 11M29.5 13L33 16'), body=s('M14 35L17 38M30 35L27 38'),
    prop=b('M30 30H45V44H30Z') + s('M30 30L45 44M45 30L30 44'), mouth='M20 22.5Q22.5 22 24 21.5')
# fence: a sly hood, a stolen necklace held up
DRAW['fence'] = person(hat=b('M13.5 22C11 14 15 7 22 7C29 7 33 14 30.5 22C29 15 26 12 22 12C18 12 15 15 13.5 22Z'),
    prop=s('M36 18V22M36 22C30 26 31 34 37 36C43 34 43 26 36 22') + b('M37 36L39.5 39.5L37 43L34.5 39.5Z'), mouth='M20 22.5Q22.5 22 24 21.5')
# caravan master: a wide-brimmed travelling hat, a map
DRAW['caravan-master'] = person(hat=b('M8 14.5C11 12.5 33 12.5 36 14.5C33 16.5 11 16.5 8 14.5Z') + b('M15.5 13.5C15.5 8 28.5 8 28.5 13.5'),
    prop=b('M29 28L34 30L39 28L45 30V44L39 42L34 44L29 42Z') + s('M34 30V44M39 28V42M31 35L33 33.5M36 37L37.5 35.5L41 38'))

# ── marks: the species badge at the top right, the age badge at the bottom left ──
def low_left(m): return f'<g transform="translate(-32 31)">{m}</g>'   # the age badge sits at the bottom left, clear of the hat
MARKS = {
    'sp-aasimar': mk(s('M35 7.5A5 2.6 0 1 0 45 7.5A5 2.6 0 1 0 35 7.5Z') + s('M40 11V13.5M36.5 10.5L35.5 12.5M43.5 10.5L44.5 12.5')),
    'sp-dragonborn': mk(b('M35.5 12.5L36 6.5L40.5 4L45 6L42.5 8L44.5 10.5L40 11Z') + f('M38.5 6.6h1.8v1.8h-1.8z')),
    'sp-dwarf': mk(b('M35 4.5C36 6.5 38 7 40 6C42 7 44 6.5 45 4.5C45 9 43 11 41.3 11.8L40 14.5L38.7 11.8C37 11 35 9 35 4.5Z') + s('M38.8 12.5H41.2')),
    'sp-elf': mk(b('M37 13C35.5 10 36 7 38.5 6L45 3L42.5 9.5C41.8 11.8 39.5 13.6 37 13Z')),
    'sp-gnome': mk(b('M35.5 13L40 3L44.5 13Z')),
    'sp-goliath': mk(s('M35.5 5L38.5 8L36.5 11.5M42 3.8L41 7.5L44.5 10M38.5 13.5L42 11.5')),
    'sp-halfling': mk(s('M40 8.5a1.6 1.6 0 1 1 1.6 1.6a3 3 0 1 1 -3 -3a4.3 4.3 0 1 1 4.3 4.3')),
    'sp-orc': mk(b('M36.5 11C36 8 36.5 5.5 38 4.5C38.5 7 39 9 39.5 11ZM43.5 11C44 8 43.5 5.5 42 4.5C41.5 7 41 9 40.5 11Z') + s('M35.5 12H44.5')),
    'sp-tiefling': mk(b('M38 12.5C35 10.5 35 6 37 3.5C37.3 6 38.5 8 40 9.2ZM42 12.5C45 10.5 45 6 43 3.5C42.7 6 41.5 8 40 9.2Z')),
    'age-young': low_left(mk(dots((40, 8.5)))),
    'age-old': low_left(mk(s('M35 6Q37.5 3.5 40 6T45 6M35 10Q37.5 7.5 40 10T45 10M36.5 13.5Q39 11.5 41.5 13.5'))),
}
