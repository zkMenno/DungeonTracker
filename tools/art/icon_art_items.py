# ── Item icons (#331) ────────────────────────────────────────────────────────────────────────────────────────────────
# One drawing per item family in data/art/items.json (#295: every longsword shares the sword, every potion the bottle),
# in the monster icons' style (tools/art/icon_art.py: a 48 grid, round 2.4 strokes in currentColor, a soft fill in the
# accent var(--ia)). An item's rarity is the token's ring colour (items.json "rarity", none for mundane gear), its
# magic a mark in the top-right badge (MARKS: +1 to +3 as pips, flame, frost…), and a potion's liquid its own colour
# (items.json "c", as the accent). So the drawings keep the top right clear. Long things (swords, spears, staffs) are
# drawn upright and turned 45° (rot) to lie from the top left to the bottom right, which keeps them clear of the badge.
# ORDER is the drawing order (most-used first: weapons, armour, potions, rings, scrolls, then the rest); a family not in
# DRAW yet shows the plain item look until a later part draws it. ACC is each family's material colour.
# tools/art/icons.py writes them to data/art/icons-items/; tools/test/npc-item-icons.js checks the output.
from icon_art import a, s, f, b, ca, cs, cf, dk, mk, dots, MARKS as MONSTER_MARKS

DRAW = {}

def tb(d): return f'<path style="fill:var(--tb,Canvas)" stroke="none" d="{d}"/>'
def liq(d): return f'<path style="fill:var(--ia);fill-opacity:.85;stroke:none" d="{d}"/>'   # a potion's liquid
def rot(x, deg=-45): return f'<g transform="rotate({deg} 24 24)">{x}</g>'

# material colours (the accent when the item has no colour of its own)
STEEL, WOOD, LEATHER, CLOTH, GLASS, GOLD, PAPER, IRON, BONE = '#8FA3B8', '#A8865A', '#8A6A4A', '#7A6A9A', '#5FA8B8', '#C9A63A', '#D8C9A0', '#6F7780', '#C9B48A'

# ── weapons: blade up, then turned ──
DRAW['sword'] = rot(b('M24 2L27 7V31H21V7Z') + s('M24 8V29') + b('M14 31H34V34.5H14Z') + b('M22 34.5H26V42H22Z') + ca(24, 44.5, 2.6) + cs(24, 44.5, 2.6))
DRAW['greatsword'] = rot(b('M24 0L28 5V30H20V5Z') + s('M24 6V28') + b('M12 30L16 33H32L36 30Z') + b('M22 33H26V43H22Z') + ca(24, 45.5, 2.4) + cs(24, 45.5, 2.4))
DRAW['dagger'] = rot(b('M24 9L27.5 14V30H20.5V14Z') + s('M24 15V28') + b('M16 30H32V33.5H16Z') + b('M22 33.5H26V40H22Z') + ca(24, 42.5, 2.4) + cs(24, 42.5, 2.4))
DRAW['rapier'] = rot(b('M24 1L25.6 3V31H22.4V3Z') + b('M16 31H32V33.5H16Z') + s('M21.5 33.5C17 34 15 37 16 40C17 43 21 43 22.5 41') + b('M22.5 33.5H25.5V41H22.5Z') + ca(24, 43.5, 2.2) + cs(24, 43.5, 2.2))
DRAW['scimitar'] = rot(b('M22 31V14C22 9 25 5 30 3C27 8 27 12 27 17V31Z') + b('M15 31H34V34.5H15Z') + b('M22.5 34.5H26.5V42H22.5Z') + s('M22.5 42C21 44 22 46 24.5 46'))
DRAW['axe'] = rot(s('M24 6V45') + b('M24 9C30 6 35 7 38 9C36 13 36 18 38 22C35 24 30 25 24 22Z'))
DRAW['greataxe'] = rot(s('M24 3V46') + b('M24 8C30 4 37 4 41 7C38 12 38 18 41 23C37 26 30 26 24 22C18 26 11 26 7 23C10 18 10 12 7 7C11 4 18 4 24 8Z'))
DRAW['hammer'] = rot(s('M24 10V46') + b('M15 8H33V18H15Z') + b('M33 10L39 13L33 16Z') + s('M15 13H11'))
DRAW['maul'] = rot(s('M24 16V46') + b('M12 5H36V17H12Z') + s('M16 5V17M32 5V17'))
DRAW['mace'] = rot(s('M24 18V45') + b('M24 3L29 7L33 6L32 11L35 15L31 18H17L13 15L16 11L15 6L19 7Z') + s('M24 7V16M19 9.5L20.5 16M29 9.5L27.5 16') + ca(24, 45, 2) + cs(24, 45, 2))
DRAW['morningstar'] = rot(s('M24 21V46') + b('M24 6C29 6 32 9.5 32 14C32 18.5 29 21 24 21C19 21 16 18.5 16 14C16 9.5 19 6 24 6Z') + s('M24 6V1.5M32 14H36.5M16 14H11.5M29.5 8.5L32.5 5.5M18.5 8.5L15.5 5.5M29.5 19.5L32.5 22.5M18.5 19.5L15.5 22.5'))
DRAW['flail'] = (b('M27 37L31 33L44 43L41 47Z') + s('M29 35C25 31 24 29 23 26M22 24L21 22.5') + b('M15 6C20 6 23 9 23 14C23 19 20 22 15 22C10 22 7 19 7 14C7 9 10 6 15 6Z') + s('M15 6V2M23 14H27M7 14H3M15 22V26M20.5 8.5L23.5 5.5M9.5 8.5L6.5 5.5M9.5 19.5L6.5 22.5'))
DRAW['club'] = rot(b('M21 46L20 26C18 18 18 10 20 6C22 3 26 3 28 6C30 10 30 18 28 26L27 46Z') + s('M21 15.5L23.5 15M25 10L27.5 11M24.5 21L27 20.5'))
DRAW['quarterstaff'] = rot(b('M22 1H26V47H22Z') + s('M22 9H26M22 39H26'))
DRAW['spear'] = rot(s('M24 14V47') + b('M24 1C27.5 5 28.5 10 27 15H21C19.5 10 20.5 5 24 1Z') + s('M21 17.5H27'))
DRAW['lance'] = rot(b('M24 1L27 30H21Z') + b('M17 30C17 33 31 33 31 30L29 37H19Z') + b('M22 37H26V46H22Z'))
DRAW['polearm'] = rot(s('M24 16V47') + b('M22 2C29 5 32 11 31 17C28 19 25 19 22 18Z') + s('M22 6L17 9L22 11'))
DRAW['trident'] = rot(s('M24 16V47M15 4V12C15 15 18 16 24 16C30 16 33 15 33 12V4M24 1V16') + b('M15 4L13 7.5L17 7.5ZM33 4L31 7.5L35 7.5ZM24 1L22 4.5H26Z'))
DRAW['war-pick'] = rot(s('M24 10V46') + b('M10 14C15 9 20 8 24 8C28 8 33 9 38 14C33 13 28 14 24 16C20 14 15 13 10 14Z') + s('M24 8V5'))
DRAW['sickle'] = (b('M33 25C30 13 19 8 9 12C17 11 24 15 26 25Z') + b('M26 25H33V30H26Z') + b('M27 30H32L33 45H26Z'))
DRAW['dart'] = rot(b('M24 3L27 9V30H21V9Z') + s('M24 10V28') + b('M24 29L32 41L24 38L16 41Z') + s('M24 29V38'))
DRAW['bow'] = (b('M13 4C26 10 30 18 30 24C30 30 26 38 13 44L15 46C30 40 34 30 34 24C34 18 30 8 15 2Z') + s('M14 3.5V44.5') + s('M14 24H38') + b('M38 21L43 24L38 27Z') + s('M14 21L11 19M14 27L11 29'))
DRAW['crossbow'] = (b('M21 9H27V45H21Z') + b('M5 18C13 12 35 12 43 18L41 22C33 17 15 17 7 22Z') + s('M7 20L24 31L41 20') + s('M24 3V30') + b('M24 1L26.5 5H21.5Z') + cf(24, 36, 1.4))
DRAW['whip'] = (b('M34 30L44 44L40 46L31 33Z') + s('M33 30C26 24 14 26 12 32C10 38 18 41 24 37C30 33 30 24 22 20C14 16 6 20 5 12C4.5 9 6 7 8 6'))
DRAW['sling'] = (s('M8 4C12 12 16 20 20 26M40 4C36 12 32 20 28 26') + b('M18 25C20 30 22 34 24 34C26 34 28 30 30 25C28 27 20 27 18 25Z') + ca(24, 31, 2.6) + cs(24, 31, 2.6))
DRAW['blowgun'] = rot(b('M21.5 2H26.5V46H21.5Z') + s('M21.5 8H26.5M21.5 40H26.5M21.5 26H26.5'))
DRAW['pistol'] = (b('M6 14H36V21H6Z') + s('M6 17.5H31') + b('M30 21H36L41 37C42 40 38 42 36 39L31 28H26L25 21Z') + s('M24 21V25C24 28 28 28 29 26M33 14L35 10'))
DRAW['musket'] = (b('M3 17H34V22H3Z') + s('M3 19.5H30') + b('M27 22H34L44 34C45.5 37 43 40 40 38L30 30H26Z') + s('M25 22V26C25 29 29 29 30 27M31 17L33 13'))

# ── armour ──
DRAW['shield'] = (b('M24 4C30 6 36 6 41 6C41 24 36 37 24 44C12 37 7 24 7 6C12 6 18 6 24 4Z') + s('M24 8V40M10 18H38') + ca(24, 18, 3.4) + cs(24, 18, 3.4))
DRAW['plate-armor'] = (b('M8 12C10 8 14 7 18 8C20 10 28 10 30 8C34 7 38 8 40 12L38 21L34 20V26L30 43H18L14 26V20L10 21Z')
    + s('M18 8C19 13 22 15 24 15C26 15 29 13 30 8M14 26H34M16 33H32M17.5 39.5H30.5M24 15V43') + s('M8 12L14 20M40 12L34 20'))
DRAW['breastplate'] = (b('M11 10C13 7 17 7 19 9C20 12 28 12 29 9C31 7 35 7 37 10L39 18L35 20V34C35 40 30 44 24 44C18 44 13 40 13 34V20L9 18Z') + s('M19 9C20 13 28 13 29 9M24 13V43M18 19C17 25 17 32 19 37') + s('M13 28Q24 32 35 28'))
DRAW['mail'] = (b('M10 10C13 7 17 7 19 8L24 12L29 8C31 7 35 7 38 10L42 22L37 24L35 18V42H13V18L11 24L6 22Z')
    + s('M15.5 22Q17.5 24 19.5 22T23.5 22T27.5 22T31.5 22M15.5 28Q17.5 30 19.5 28T23.5 28T27.5 28T31.5 28M15.5 34Q17.5 36 19.5 34T23.5 34T27.5 34T31.5 34'))
DRAW['scale-mail'] = (b('M10 10C13 7 17 7 19 8L24 12L29 8C31 7 35 7 38 10L42 22L37 24L35 18V42H13V18L11 24L6 22Z')
    + s('M14 20Q16 24 18 20Q20 24 22 20Q24 24 26 20Q28 24 30 20Q32 24 34 20M14 27Q16 31 18 27Q20 31 22 27Q24 31 26 27Q28 31 30 27Q32 31 34 27M14 34Q16 38 18 34Q20 38 22 34Q24 38 26 34Q28 38 30 34Q32 38 34 34'))
DRAW['leather-armor'] = (b('M13 8C15 7 18 7 19 9C20 12 28 12 29 9C30 7 33 7 35 8L37 18L34 19V42H14V19L11 18Z') + s('M19 9C20 13 28 13 29 9')
    + s('M17 20V40M31 20V40M14 30H34') + s('M21 16.5H27M21 22H27', ) + cf(24, 36, 1.3))
DRAW['hide-armor'] = (b('M13 10C15 8 18 8 19 10C20 13 28 13 29 10C30 8 33 8 35 10L37 18L34 19V40L31 43L28 41L24 44L20 41L17 43L14 40V19L11 18Z')
    + s('M11 18L9 15M13 10L11 7M35 10L37 7M37 18L39 15M19 10L18 6.5M29 10L30 6.5M18 24Q24 28 30 24M18 32Q24 36 30 32'))

# ── potions and flasks: the liquid in the potion's own colour ──
DRAW['potion'] = (liq('M14 30C14 34 18 40 24 40C30 40 34 34 34 30C34 28 33 27 32 27H16C15 27 14 28 14 30Z')
    + s('M21 7H27V15C33 17 37 22 37 29C37 37 31 43 24 43C17 43 11 37 11 29C11 22 15 17 21 15Z') + b('M20 3H28V8H20Z') + s('M16.5 24Q15.5 27 16 29'))
DRAW['flask'] = (liq('M17 27H31V39C31 41 30 42 28 42H20C18 42 17 41 17 39Z') + s('M21 10H27V18L32 23V39C32 42 30 44 27 44H21C18 44 16 42 16 39V23L21 18Z')
    + b('M20 4H28V10H20Z') + s('M19.5 30V36'))

# ── rings, scrolls, wands, staffs, rods ──
DRAW['ring'] = (s('M24 21C33 21 38 26 38 32C38 39 32 44 24 44C16 44 10 39 10 32C10 26 15 21 24 21Z') + s('M24 25.5C30 25.5 33.5 28.5 33.5 32.5C33.5 37 29.5 39.5 24 39.5C18.5 39.5 14.5 37 14.5 32.5C14.5 28.5 18 25.5 24 25.5Z')
    + b('M17 21L20 14H28L31 21Z') + b('M20 14L24 6L28 14Z') + s('M17 21H31'))
DRAW['scroll'] = (b('M11 12H35V38H11Z') + b('M7 12C7 8 15 8 15 12C15 16 7 16 7 12ZM33 38C33 34 41 34 41 38C41 42 33 42 33 38Z') + s('M7 12V38C7 42 15 42 15 38M11 38H33')
    + s('M18 19H30M18 24H30M18 29H26') + b('M21 35L24 40L27 35Z'))
DRAW['wand'] = rot(b('M21.5 9H26.5L25.5 46H22.5Z') + s('M22 32H26M22.1 37H25.9') + ca(24, 6, 4) + cs(24, 6, 4) + cf(24, 6, 1.6))
DRAW['staff'] = rot(b('M22.5 13H25.5L25 47H23Z') + s('M18 13C14 9 15 3 19 2M30 13C34 9 33 3 29 2M18 13H30') + ca(24, 7, 4.5) + cs(24, 7, 4.5))
DRAW['rod'] = rot(b('M22 15H26V44H22Z') + s('M22 22H26M22 37H26') + b('M24 3L31 9L24 15L17 9Z') + cf(24, 9, 1.6) + cs(24, 46, 2.2))

# ── ammunition ──
DRAW['arrows'] = (s('M35 44L15 8M29 46L11 12M40 40L20 4') + b('M15 8L14 2.5L9.5 5.5ZM11 12L8.5 6.5L5.5 11ZM20 4L20.5 -1L16 1.5Z') + b('M35 44L40.5 42L37 38L32.5 40ZM29 46L34.5 44.5L31.5 40.5L26.5 42ZM40 40L45 38L41.5 34L37 36Z'))
DRAW['shot'] = (ca(15, 37, 5) + cs(15, 37, 5) + ca(27, 38, 5) + cs(27, 38, 5) + ca(38, 36, 5) + cs(38, 36, 5) + ca(21, 28, 5) + cs(21, 28, 5) + ca(32, 27, 5) + cs(32, 27, 5)
    + s('M13 35L14.5 34M25 36L26.5 35M19 26L20.5 25'))

# ── wondrous ──
DRAW['amulet'] = (s('M10 4C10 16 16 24 24 26C32 24 38 16 38 4') + b('M24 24L32 31L24 44L16 31Z') + cs(24, 32, 3) + cf(24, 32, 1.2))
DRAW['book'] = (b('M10 8H34C36 8 38 10 38 12V42H14C12 42 10 40 10 38Z') + s('M10 38C10 35 12 34 14 34H38M15 8V34') + b('M20 15H32V23H20Z'))
DRAW['robe'] = (b('M18 5H30L33 10L42 22L38 26L34 21L37 45H11L14 21L10 26L6 22L15 10Z') + s('M18 5L24 14L30 5M24 14V45M13 37H35'))
DRAW['bag'] = (b('M19 12C11 17 8 26 9 34C10 41 16 45 24 45C32 45 38 41 39 34C40 26 37 17 29 12Z') + s('M18 12H30') + b('M19 12L15 4C19 6 22 7 24 6C26 7 29 6 33 4L29 12Z') + s('M18 16C21 18 27 18 30 16'))
DRAW['cloak'] = (b('M18 6C14 6 12 10 12 14L6 44C14 46 34 46 42 44L36 14C36 10 34 6 30 6Z') + s('M18 6C19 13 29 13 30 6M17 18L14 44M31 18L34 44M24 20V45') + ca(24, 14, 2.6) + cs(24, 14, 2.6))
DRAW['crystal-ball'] = (ca(24, 20, 13) + cs(24, 20, 13) + s('M17 14Q19 10 23 9.5') + b('M13 33H35L38 42H10Z') + s('M14 37.5H34'))
DRAW['boots'] = (b('M8 6H18V32L26 36C28 37 28 42 25 42H7C5 42 5 40 6 39L8 34Z') + b('M24 6H34V32L42 36C44 37 44 42 41 42H23C22 42 22 41 23 40L24 34Z') + s('M8 12H18M24 12H34'))
DRAW['gem'] = (b('M14 10H34L42 20L24 42L6 20Z') + s('M6 20H42M14 10L19 20L24 10L29 20L34 10M19 20L24 42L29 20'))
DRAW['horn'] = (b('M6 34C4 28 7 25 10 25C16 25 22 20 26 14C29 10 33 7 38 7C36 11 34 15 34 20C34 28 28 36 20 39C14 41 8 40 6 34Z') + s('M10 25C9 30 10 34 13 36M22 21C21 26 22 30 25 33M30 12C29 17 30 21 32 23'))
DRAW['bottle'] = (b('M20 4H28V9H20Z') + s('M21 9V16C16 18 14 22 14 27V40C14 43 16 45 19 45H29C32 45 34 43 34 40V27C34 22 32 18 27 16V9') + a('M15 28H33V40C33 42 31 44 29 44H19C17 44 15 42 15 40Z') + s('M15 28H33'))
DRAW['deck'] = (b('M8 16L20 10L30 34L18 40Z') + b('M16 12L29 9L35 35L22 38Z') + b('M24 9H37V36H24Z') + b('M30.5 17L34 22.5L30.5 28L27 22.5Z'))
DRAW['elemental-vessel'] = (b('M8 20H40C40 30 33 37 24 37C15 37 8 30 8 20Z') + b('M17 37H31L33 43H15Z') + s('M8 20H40M13 26H35') + s('M18 15C17 11 20 9 19 5M24 15C23 11 26 9 25 5M30 15C29 11 32 9 31 5'))
DRAW['goggles'] = (s('M4 24C6 18 10 18 12 18M44 24C42 18 38 18 36 18') + ca(16, 26, 7) + cs(16, 26, 7) + ca(32, 26, 7) + cs(32, 26, 7) + s('M23 24C23 22 25 22 25 24') + s('M12 23Q14 21 16 21.5M28 23Q30 21 32 21.5'))
DRAW['helm'] = (b('M10 26C10 14 16 8 24 8C32 8 38 14 38 26V40H30V30H18V40H10Z') + s('M14 22H34M24 8V22') + dk('M15 24H33V28H15Z'))
DRAW['lantern'] = (s('M18 9C18 3 30 3 30 9') + b('M15 9H33L31 13H17Z') + s('M17 13V38M31 13V38') + a('M17 13H31V38H17Z') + b('M14 38H34V43H14Z') + b('M24 18C27 22 27 26 24 30C21 26 21 22 24 18Z'))
DRAW['rope'] = (ca(24, 26, 15) + cs(24, 26, 15) + cs(24, 26, 10) + cs(24, 26, 5) + s('M39 26C40 32 42 37 45 39M24 21V26'))
DRAW['shackles'] = (cs(13, 30, 8) + cs(35, 30, 8) + cs(13, 30, 4) + cs(35, 30, 4) + s('M19 24L22 20M29 24L26 20') + cs(24, 17, 2.6) + b('M9 22H17V26H9ZM31 22H39V26H31Z'))
DRAW['cube'] = (b('M8 16L24 8L40 16V34L24 42L8 34Z') + s('M8 16L24 24L40 16M24 24V42') + cs(16, 26.5, 2) + cs(32, 26.5, 2) + cs(24, 15.5, 2.2))
DRAW['dust'] = (b('M12 22C12 18 16 16 20 18L28 18C32 16 36 18 36 22L34 40C33 43 15 43 14 40Z') + s('M15 18L19 12M33 18L29 12M19 12H29') + cf(22, 7, 1.1) + cf(27, 9, 1) + cf(16, 8, 1) + cf(31, 5, .9))
DRAW['jar'] = (b('M17 6H31V11H17Z') + s('M18 11C12 13 10 18 10 24V38C10 42 13 44 17 44H31C35 44 38 42 38 38V24C38 18 36 13 30 11') + a('M11 26H37V38C37 41 35 43 31 43H17C13 43 11 41 11 38Z') + s('M11 26H37'))
DRAW['gloves'] = (b('M10 44V30L6 22C5 20 7 18 9 20L12 24V12C12 10 15 10 15 12V22V9C15 7 18 7 18 9V22V10C18 8 21 8 21 10V24V14C21 12 24 12 24 14V30L22 44Z')
    + b('M26 44V30L24 22V14C24 12 27 12 27 14V22V10C27 8 30 8 30 10V22V9C30 7 33 7 33 9V22V12C33 10 36 10 36 12V24L39 20C41 18 43 20 42 22L38 30V44Z') + s('M10 38H22M26 38H38'))
DRAW['bell'] = (s('M24 4V8') + cs(24, 4.5, 2) + b('M24 8C17 8 14 14 14 22V32L10 37H38L34 32V22C34 14 31 8 24 8Z') + ca(24, 41, 3) + cs(24, 41, 3))
DRAW['belt'] = (b('M3 20H45V30H3Z') + b('M16 16H30V34H16Z') + tb('M20 20H26V30H20Z') + s('M20 20H26V30H20Z') + s('M23 25H33') + cf(38, 25, 1.2) + cf(42, 25, 1.2))
DRAW['bracers'] = (b('M8 12L20 10L22 38L10 40Z') + b('M28 10L40 12L38 40L26 38Z') + s('M9 20L21 18.5M10 30L21.5 28.5M27 18.5L39 20M26.5 28.5L38 30'))
DRAW['candle'] = (b('M10 40C10 36 38 36 38 40C38 44 10 44 10 40Z') + b('M18 18H30V38H18Z') + s('M24 18V14M30 22C31 24 31 26 30 27') + b('M24 3C27 7 27 10 24 12C21 10 21 7 24 3Z'))
DRAW['circlet'] = (s('M5 26C5 18 43 18 43 26C43 34 5 34 5 26Z') + s('M5 26C10 30 38 30 43 26') + b('M24 15L28 21L24 27L20 21Z') + cf(14, 30, 1.2) + cf(34, 30, 1.2))
DRAW['horseshoes'] = (b('M7 40V24C7 14 23 14 23 24V40H18V24C18 21 12 21 12 24V40Z') + b('M25 40V24C25 14 41 14 41 24V40H36V24C36 21 30 21 30 24V40Z') + cf(9.5, 30, .9) + cf(20.5, 30, .9) + cf(27.5, 30, .9) + cf(38.5, 30, .9))
DRAW['mirror'] = (b('M24 4C32 4 37 10 37 18C37 26 32 32 24 32C16 32 11 26 11 18C11 10 16 4 24 4Z') + tb('M24 8C29.5 8 33 12.5 33 18C33 23.5 29.5 28 24 28C18.5 28 15 23.5 15 18C15 12.5 18.5 8 24 8Z')
    + s('M24 8C29.5 8 33 12.5 33 18C33 23.5 29.5 28 24 28C18.5 28 15 23.5 15 18C15 12.5 18.5 8 24 8ZM19 15L23 11M19.5 20.5L27 13') + b('M22 32H26V44H22Z'))
DRAW['pipes'] = (b('M6 10H12V40H6ZM12 10H18V34H12ZM18 10H24V29H18ZM24 10H30V24H24ZM30 10H36V20H30Z') + s('M6 15H36'))
DRAW['portable-hole'] = (dk('M24 8C35 8 43 15 43 24C43 33 35 40 24 40C13 40 5 33 5 24C5 15 13 8 24 8Z') + s('M24 8C35 8 43 15 43 24C43 33 35 40 24 40C13 40 5 33 5 24C5 15 13 8 24 8Z') + b('M36 34C40 36 42 40 40 44C36 42 33 40 33 37Z'))
DRAW['boat'] = (b('M4 28H44L38 40H10Z') + s('M24 28V6') + b('M24 8L36 24H24Z') + s('M4 44Q8 41 12 44T20 44T28 44T36 44T44 44'))
DRAW['broom'] = rot(s('M24 2V28') + b('M20 28H28L33 46H15Z') + s('M20.5 32H27.5M19 37L20 46M24 37V46M29 37L28 46'))
DRAW['carpet'] = (b('M6 16L38 12L42 32L10 36Z') + s('M11 20L35 17L37.5 29L13.5 32Z') + b('M24 20L28 24.5L24 29L20 24.5Z') + s('M6 16L2 15M7 21.5L3 21M8 27L4 27M9 32.5L5 33M10 36L6 37'))
DRAW['crab-apparatus'] = (b('M12 16H36C38 16 40 18 40 20V32C40 34 38 36 36 36H12C10 36 8 34 8 32V20C8 18 10 16 12 16Z') + s('M8 22H40M8 30H40') + cf(20, 26, 1.6) + cf(28, 26, 1.6)
    + s('M12 36L8 43M18 36L16 44M30 36L32 44M36 36L40 43') + b('M8 20C4 18 2 14 4 10C6 12 8 12 9 11L11 16Z'))
DRAW['fan'] = (b('M24 42L5 22C10 12 18 8 24 8C30 8 38 12 43 22Z') + s('M24 42L12 13.5M24 42L24 8M24 42L36 13.5') + ca(24, 41, 2.5) + cs(24, 41, 2.5))
DRAW['feather'] = rot(b('M24 2C31 9 31 24 24 38C17 24 17 9 24 2Z') + s('M24 6V46M24 16L28.5 12M24 24L29 20M24 16L19.5 12M24 24L19 20'), -40)
DRAW['figurine'] = (b('M10 42H38V46H10Z') + b('M13 42V32C13 26 18 24 24 24H30C33 24 34 21 34 18C34 13 38 11 41 13L43 18L38 19C38 24 36 28 33 30V42H29V33H18V42Z') + cf(38.3, 15, 1.1))
DRAW['hat'] = (b('M5 32C9 28 39 28 43 32C39 36 9 36 5 32Z') + b('M15 31C15 24 17 10 24 8C31 10 33 24 33 31') + s('M15.5 26H32.5'))
DRAW['wings'] = (b('M22 24C16 14 8 10 3 12C5 16 7 19 11 21C6 22 4 25 4 28C9 28 13 28 17 26C13 30 12 33 13 36C17 34 20 31 22 28Z') + b('M26 24C32 14 40 13 45 16C43 19 41 21 37 22C42 23 44 26 44 29C39 29 35 28 31 26C35 30 36 33 35 36C31 34 28 31 26 28Z'))

# ── gear, packs and tools ──
DRAW['backpack'] = (b('M13 14C13 9 17 6 24 6C31 6 35 9 35 14V42C35 44 33 45 31 45H17C15 45 13 44 13 42Z') + b('M16 18H32V28H16Z') + s('M16 18L24 24L32 18') + b('M10 34H38V40H10Z') + s('M20 6V3H28V6'))
DRAW['barrel'] = (b('M13 6H35C38 14 38 34 35 42H13C10 34 10 14 13 6Z') + s('M11.5 14H36.5M11 34H37M18 6C17 18 17 30 18 42M30 6C31 18 31 30 30 42'))
DRAW['holy-symbol'] = (s('M16 4C16 10 19 14 24 15C29 14 32 10 32 4M24 15V17') + ca(24, 30, 6) + cs(24, 30, 6) + s('M24 19.5V21.5M24 38.5V40.5M13.5 30H15.5M32.5 30H34.5M16.6 22.6L18 24M30 36L31.4 37.4M31.4 22.6L30 24M18 36L16.6 37.4'))
DRAW['quiver'] = (b('M15 14L29 10L35 40C35 43 31 44 29 44L23 45C20 45 18 43 18 40Z') + s('M16 22L31 18') + s('M18 13L14 3M22 12L20 2M26 11L28 2') + b('M14 3L11 1.5L13 6ZM20 2L18.5 0L21 4.5Z'))
DRAW['caltrops'] = (b('M14 22L9 34L19 30ZM14 22L19 30L24 20ZM34 24L29 36L39 32ZM34 24L39 32L42 21ZM22 36L17 46L27 43ZM22 36L27 43L30 34Z'))
DRAW['climbing-gear'] = (s('M24 30V8M24 8C24 4 30 4 30 8M24 8C24 4 18 4 18 8') + b('M14 14C14 21 19 24 24 24C29 24 34 21 34 14L30 16C30 19 28 20 24 20C20 20 18 19 18 16Z') + s('M24 30C20 34 22 38 26 38C30 38 30 42 26 44C22 46 16 44 14 41'))
DRAW['crowbar'] = rot(s('M24 6V44M24 6C24 2 30 1 31 5') + b('M22.5 43H25.5L26 46H22Z'), -45)
DRAW['bedroll'] = (b('M6 18C6 14 10 12 14 12H38C41 12 43 16 43 22C43 28 41 32 38 32H14C10 32 6 30 6 26Z') + s('M14 12C10 12 10 32 14 32M14 12C18 12 18 32 14 32M24 11V33M32 11V33') + cs(14, 22, 2.5))
DRAW['chest'] = (b('M6 22H42V42H6Z') + b('M6 22C6 12 42 12 42 22Z') + s('M14 14V42M34 14V42M6 22H42') + b('M20 22H28V30H20Z') + cf(24, 26, 1.3))
DRAW['pole'] = rot(b('M22.5 1H25.5V47H22.5Z') + s('M22.5 12H25.5M22.5 24H25.5M22.5 36H25.5'))
DRAW['spyglass'] = rot(b('M20 6H28V18H20Z') + b('M21 18H27V30H21Z') + b('M22 30H26V42H22Z') + s('M20 10H28M21 22H27'))
DRAW['trap'] = (b('M6 36C6 28 14 24 24 24C34 24 42 28 42 36Z') + s('M6 36H42M9 32L12 28L15 32L18 27L21 32L24 26.5L27 32L30 27L33 32L36 28L39 32') + s('M15 36V40M33 36V40M10 40H38'))
DRAW['rations'] = (b('M8 26L24 18L40 26L24 34Z') + b('M8 26V36L24 44L40 36V26') + s('M24 34V44M14 23L30 31'))
DRAW['tent'] = (b('M24 6L44 40H4Z') + dk('M24 18L32 40H16Z') + s('M24 18L32 40H16ZM24 6V2M2 40H46'))
DRAW['torch'] = rot(b('M21 18H27L26 46H22Z') + s('M21 22H27M21 25H27') + b('M24 1C29 5 31 10 29 15C28 17 26 18 24 18C22 18 20 17 19 15C17 10 19 5 24 1Z') + s('M24 8C26 10 26 13 24 15'))
DRAW['waterskin'] = (b('M18 10H30V14C37 17 40 24 39 32C38 40 33 45 24 45C15 45 10 40 9 32C8 24 11 17 18 14Z') + b('M20 4H28V10H20Z') + s('M18 14C14 10 9 10 6 14M30 14C34 10 39 10 42 14'))
DRAW['artisan-tools'] = (rot(s('M24 14V46') + b('M17 6H31V14H17Z'), -35) + rot(b('M22.5 4H25.5V32H22.5Z') + b('M23 32H25L24 40Z'), 35))
DRAW['kit'] = (b('M6 18H42V40H6Z') + b('M18 18V12C18 10 20 9 22 9H26C28 9 30 10 30 12V18') + s('M6 26H42') + b('M20 26H28V31H20Z'))
DRAW['string-instrument'] = (b('M10 32C10 24 18 21 22 25C26 22 34 26 32 34C30 42 22 46 16 44C11 42 10 37 10 32Z') + cs(20, 34, 3) + s('M22 30L37 9M36 6L41 9M23.5 32.5L38 12'))
DRAW['wind-instrument'] = rot(b('M21.5 2H26.5V46H21.5Z') + cf(24, 14, 1.2) + cf(24, 20, 1.2) + cf(24, 26, 1.2) + cf(24, 32, 1.2) + s('M21.5 8H26.5'), -45)
DRAW['alchemy-set'] = (b('M6 40H42V45H6Z') + s('M14 40V30C10 28 9 22 12 19C15 16 21 17 22 21C23 25 20 29 17 30V40') + a('M10.5 23H23V27C21 29 18 30 15 30C12 29 10.5 27 10.5 23Z')
    + s('M22 21L33 14L35 17') + s('M31 40V28L28 24H38L35 28V40') + a('M31 32H35V40H31Z'))
DRAW['map'] = (b('M4 10L16 6L32 10L44 6V38L32 42L16 38L4 42Z') + s('M16 6V38M32 10V42') + s('M8 18L12 22M12 18L8 22') + s('M20 30Q24 22 28 26T38 18'))
DRAW['quill'] = (b('M10 32H24L26 42H8Z') + s('M10 32C10 28 24 28 24 32') + b('M18 30C20 18 28 8 40 4C38 14 30 24 20 30Z') + s('M18 30L31 13'))
DRAW['cookware'] = (b('M8 22H36V34C36 40 32 43 22 43C12 43 8 40 8 34Z') + s('M6 22H38M36 26H43') + s('M28 4L22 26') + b('M30 2C34 2 35 6 32 8C29 10 26 7 28 4Z'))
DRAW['gaming-set'] = (b('M6 22L18 16L30 22V36L18 42L6 36Z') + s('M6 22L18 28L30 22M18 28V42') + cf(18, 22, 1.4) + cf(12, 32, 1.3) + cf(24, 35, 1.3) + b('M34 26C34 22 42 22 42 26C42 28 40 29 40 31L43 42H33L36 31C36 29 34 28 34 26Z'))
DRAW['drum'] = (b('M8 18C8 12 40 12 40 18V36C40 42 8 42 8 36Z') + s('M8 18C8 24 40 24 40 18M12 22L18 38L24 23L30 38L36 22') + s('M30 4L22 14M18 4L26 14'))
DRAW['lockpicks'] = (cs(16, 16, 8) + s('M22 21L40 39M18 23L32 42M24 19L42 31') + s('M40 39L42 36M32 42L35 42.5M42 31L40 29'))
DRAW['paints'] = (b('M6 36C6 26 14 20 24 20C36 20 42 26 42 32C42 36 38 36 34 35C30 34 28 37 30 40C31 42 28 44 24 44C14 44 6 42 6 36Z') + ca(15, 30, 2.6) + cs(15, 30, 2.6) + ca(23, 27, 2.6) + cs(23, 27, 2.6) + ca(32, 28, 2.6) + cs(32, 28, 2.6)
    + s('M33 18L41 4') + b('M30 22L33 18L35.5 19.5L33 23Z'))

# the drawing order by kind, most-used first (the contact sheet and any later part follow it)
ORDER = ['weapon', 'armour', 'potion', 'ring', 'scroll', 'wand', 'staff', 'rod', 'ammunition', 'wondrous', 'gear', 'pack', 'tool']

ACC = {}
for k in ['sword', 'greatsword', 'dagger', 'rapier', 'scimitar', 'axe', 'greataxe', 'hammer', 'maul', 'mace', 'morningstar', 'flail', 'polearm', 'trident', 'war-pick', 'sickle',
          'dart', 'lance', 'shield', 'plate-armor', 'breastplate', 'mail', 'scale-mail', 'helm', 'shackles', 'crowbar', 'climbing-gear', 'caltrops', 'trap', 'lockpicks', 'artisan-tools', 'cookware']:
    ACC[k] = STEEL
for k in ['club', 'quarterstaff', 'spear', 'bow', 'crossbow', 'blowgun', 'pole', 'barrel', 'chest', 'staff', 'wind-instrument', 'string-instrument', 'drum', 'broom', 'boat', 'figurine', 'musket', 'pistol', 'torch']:
    ACC[k] = WOOD
for k in ['leather-armor', 'hide-armor', 'whip', 'sling', 'quiver', 'backpack', 'waterskin', 'boots', 'gloves', 'belt', 'bracers', 'kit', 'bag', 'horseshoes', 'bedroll', 'rations', 'saddle']:
    ACC[k] = LEATHER
for k in ['robe', 'cloak', 'carpet', 'hat', 'tent', 'rope', 'deck', 'fan', 'portable-hole']:
    ACC[k] = CLOTH
for k in ['potion', 'flask', 'bottle', 'crystal-ball', 'jar', 'goggles', 'lantern', 'mirror', 'alchemy-set', 'gem', 'cube']:
    ACC[k] = GLASS
for k in ['ring', 'amulet', 'circlet', 'bell', 'holy-symbol', 'rod', 'horn', 'candle', 'elemental-vessel', 'crab-apparatus', 'spyglass', 'pipes']:
    ACC[k] = GOLD
for k in ['scroll', 'book', 'map', 'quill', 'paints', 'dust', 'feather', 'wings', 'wand', 'arrows', 'shot', 'gaming-set']:
    ACC[k] = PAPER if k in ('scroll', 'map') else BONE

# ── marks: the item's magic, in the top-right badge (the monster marks where they mean the same) ──
plus = s('M37 8.5H43M40 5.5V11.5')
MARKS = {
    'it-plus1': mk(s('M36.5 8.5H41.5M39 6V11') + dots((43.5, 8.5))),
    'it-plus2': mk(s('M35.5 8.5H40.5M38 6V11') + dots((43, 6.5), (43, 10.5))),
    'it-plus3': mk(s('M35.5 8.5H40M37.75 6.25V10.75') + dots((43, 5), (43, 8.5), (43, 12))),
    'it-flame': MONSTER_MARKS['flame'], 'it-frost': MONSTER_MARKS['frost'], 'it-bolt': MONSTER_MARKS['bolt'], 'it-wave': MONSTER_MARKS['wave'],
    'it-stone': MONSTER_MARKS['stone'], 'it-star': MONSTER_MARKS['star'], 'it-venom': MONSTER_MARKS['drop'],
    'it-holy': mk(cs(40, 8.5, 2.2) + s('M40 3.5V4.8M40 12.2V13.5M35 8.5H36.3M43.7 8.5H45M36.5 5L37.4 5.9M42.6 11.1L43.5 12M43.5 5L42.6 5.9M37.4 11.1L36.5 12')),
    'it-shadow': mk(s('M36 12C36 9 39 9 39 7C39 5 37 5 37 6.5M41 13C41 10 44 10 44 7.5C44 5.5 42 5 42 6.5')),
    'it-wind': mk(s('M35 6.5H41C43 6.5 43 3.8 41.5 3.8M35 10.5H43C45 10.5 45 13.2 43.5 13.2M36.5 8.5H39')),
    'it-eye': mk(s('M35 8.5Q40 3 45 8.5Q40 14 35 8.5Z') + dots((40, 8.5))),
}
