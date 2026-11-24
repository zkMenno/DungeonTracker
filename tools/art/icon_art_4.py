# ── Monster icon drawings, part 4 and four redraws (#331) ────────────────────────────────────────────────────────────
# The last 40 families of tools/art/families.json (part 4: the rarer beasts, sea creatures, dinosaurs and big
# monsters), so every one of the 381 book monsters has its own icon, plus new drawings for the four weakest reads of
# part 3 (#319: chimera, grick, doppelganger, theropod), which replace the old ones (REDO). Same style and helpers as
# tools/art/icon_art.py (a 48 grid, round 2.4 strokes in currentColor, a soft accent fill, solid ink for eyes, one
# big silhouette, head first). Families with a marked variant keep the top right (around 40,8) free for the badge.
# tools/art/icons.py merges these into DRAW; tools/test/monster-icons.js checks the output.
from icon_art import a, s, f, b, ca, cs, cf, dk
from icon_art_2 import glow, hole

DRAW = {}

def tb(d): return f'<path style="fill:var(--tb,Canvas)" stroke="none" d="{d}"/>'   # a patch in the token's colour
def zig(x0, y0, x1, y1, n, h):
    # a row of n teeth from (x0,y0) to (x1,y1), each pointing h units to the left of the direction of travel
    import math
    dx, dy = (x1 - x0) / n, (y1 - y0) / n
    L = math.hypot(dx, dy) or 1
    nx, ny = dy / L * h, -dx / L * h
    p = f'M{x0:g} {y0:g}'
    for i in range(n):
        mx, my = x0 + dx * (i + .5) + nx, y0 + dy * (i + .5) + ny
        p += f'L{mx:.1f} {my:.1f}L{x0 + dx * (i + 1):.1f} {y0 + dy * (i + 1):.1f}'
    return p

# ── part 4 ──
# elephant: big fan ears, a trunk hanging down the middle, tusks (the mammoth: frost mark)
e = 'M16 16C16 8 32 8 32 16L31 26C29 28 28 30 28 34L28.5 40C29 42 31 42 31.5 40.5M20 34C20 30 19 28 17 26Z'
DRAW['elephant'] = (b('M17 13C9 8 3 13 3 22C3 30 8 33 15 29ZM31 13C39 8 45 13 45 22C45 30 40 33 33 29Z')
    + b('M16 16C16 8 32 8 32 16L31 26C29 28 28 31 28 35L28.5 40.5C29 43 31.5 43.5 32 41.5L30.5 43.5C27.5 46 24 44 23.5 40L23 33C22 30 19 28 17 26Z')
    + s('M20 29C18 33 15.5 35 13 35M28.5 29.5C31 33 33.5 35 36 35') + cf(20.5, 20, 1.9) + cf(27.5, 20, 1.9) + s('M24.5 34.5H28M24.5 38.5H28.5'))
# octopus: a round mantle, two big eyes, eight curling arms (the giant octopus: giant mark)
DRAW['octopus'] = (b('M11 21C11 8 37 8 37 21C37 26 33 29 24 29C15 29 11 26 11 21Z')
    + s('M13 25C8 28 4 33 6 38C7.5 41 11 40 10 37M17 28C15 34 12 39 14 43C15.5 45.5 18.5 44 17.5 41.5M22 29C21.5 35 21 40 23 44'
        'M26 29C26.5 35 27 40 25 44M31 28C33 34 36 39 34 43C32.5 45.5 29.5 44 30.5 41.5M35 25C40 28 44 33 42 38C40.5 41 37 40 38 37')
    + cs(18.5, 19, 3.6) + cs(29.5, 19, 3.6) + cf(18.5, 19.8, 1.9) + cf(29.5, 19.8, 1.9))
# sphinx: a calm human face framed by a striped headcloth, wings behind
DRAW['sphinx'] = (b('M10 26C5 22 3 15 5 9C9 13 12 16 14 20ZM38 26C43 22 45 15 43 9C39 13 36 16 34 20Z')
    + b('M24 5C14 5 11 12 11 20L9 40H17L18 31H30L31 40H39L37 20C37 12 34 5 24 5Z')
    + tb('M17 17C17 12 31 12 31 17V27C31 32 28 35 24 35C20 35 17 32 17 27Z') + s('M17 17C17 12 31 12 31 17V27C31 32 28 35 24 35C20 35 17 32 17 27Z')
    + s('M10.5 29H16.5M10 34.5H16.8M37.5 29H31.5M38 34.5H31.2M13 14Q24 9 35 14M24 22.5V27L22.5 28M21.5 30.5H26.5M24 35V40')
    + cf(21, 21.5, 1.5) + cf(27, 21.5, 1.5))
# shield guardian: a blocky stone-and-iron head with a lit visor, the amulet on its chest
DRAW['shield-guardian'] = (b('M8 46V38C8 34 13 31 18 31H30C35 31 40 34 40 38V46Z') + b('M15 6H33L36 11V24L31 29H17L12 24V11Z')
    + dk('M16 14H32V19H16Z') + glow(20, 16.5, 1.5) + glow(28, 16.5, 1.5) + s('M17 24H31M24 6V10M12 11H36')
    + b('M24 33L29 35V39C29 41.5 26.5 43 24 44C21.5 43 19 41.5 19 39V35Z') + cf(24, 38.3, 1.4))
# purple worm: a huge round maw ringed with teeth, rising on a segmented body
DRAW['purple-worm'] = (b('M9 46C7 36 7 25 11 17C15 9 33 9 37 17C41 25 41 36 39 46Z') + s('M8.5 37Q24 41 39.5 37M8.3 43Q24 47 39.7 43')
    + dk('M24 13C30.5 13 34 17 34 22C34 27 30.5 31 24 31C17.5 31 14 27 14 22C14 17 17.5 13 24 13Z')
    + s('M24 13C30.5 13 34 17 34 22C34 27 30.5 31 24 31C17.5 31 14 27 14 22C14 17 17.5 13 24 13Z')
    + s('M16 17L19.5 19M20.5 14L22 18M27.5 14L26 18M32 17L28.5 19M33.5 25L29.5 24.5M28.5 30L26.5 26.5M19.5 30L21.5 26.5M14.5 25L18.5 24.5'))
# aboleth: a fish-like head with three eyes in a row up its brow, fins and four mouth tentacles
DRAW['aboleth'] = (b('M13 20L4 15L6 26L13 26ZM35 20L44 15L42 26L35 26Z') + b('M24 4C31 4 35 12 35 22C35 28 31 32 24 32C17 32 13 28 13 22C13 12 17 4 24 4Z')
    + s('M17.5 30C14 35 12 40 15 44.5M21 31.5C20 37 19 41 21.5 45M27 31.5C28 37 29 41 26.5 45M30.5 30C34 35 36 40 33 44.5')
    + glow(24, 10.5, 2.2) + glow(24, 17.5, 2.2) + glow(24, 24.5, 2.2) + cf(24, 10.5, 1) + cf(24, 17.5, 1) + cf(24, 24.5, 1))
# turtle: from above: a shell with plates, head and four flippers (the dragon turtle: wave mark)
DRAW['turtle'] = (b('M11 20L3 18L5 26L11 25ZM37 20L45 18L43 26L37 25ZM13 37L7 44L16 42ZM35 37L41 44L32 42Z')
    + b('M19 11C19 4 29 4 29 11') + cf(21.8, 7.5, 1.3) + cf(26.2, 7.5, 1.3)
    + b('M24 10C33 10 38 17 38 26C38 35 33 42 24 42C15 42 10 35 10 26C10 17 15 10 24 10Z')
    + s('M24 18L30 22V30L24 34L18 30V22ZM24 10V18M30 22L37.5 19M30 30L37 34M24 34V42M18 30L11 34M18 22L10.5 19'))
# badger: a broad head with a pale stripe down the middle, dark bands over the eyes, small round ears (giant: mark)
bd = 'M9 25C9 15 15 9 24 9C33 9 39 15 39 25C39 34 32 41 24 41C16 41 9 34 9 25Z'
DRAW['badger'] = (ca(12, 13, 4) + cs(12, 13, 4) + ca(36, 13, 4) + cs(36, 13, 4) + b(bd)
    + dk('M14.5 12.5C17 18 19.5 25 21.5 33C20 35 18 34 17 32C14 26 12 19 12.5 14.5Z') + dk('M33.5 12.5C31 18 28.5 25 26.5 33C28 35 30 34 31 32C34 26 36 19 35.5 14.5Z')
    + s(bd) + f('M21.5 35.5Q24 33.5 26.5 35.5Q24 39 21.5 35.5Z') + hole(17, 23, 1.5) + hole(31, 23, 1.5))
# vulture: a bald head on a long neck, a hooked beak, a ruff of feathers (giant: mark)
DRAW['vulture'] = (b('M6 46C6 37 13 31 21 31C29 31 36 36 38 46Z') + s('M11 37L14 40M17 34L19 38M24 33L25 37M30 35L30 39M34 39L33.5 42')
    + s('M17 31C14 25 14 19 18 15') + b('M15 17C15 10 21 7 26 8C30 9 32 12 32 14L37 15.5C40 16.5 40 20.5 38 22.5C37.5 20.5 36.5 19.5 34.5 19.5L30.5 20C28.5 23.5 25 25 22 24C18 23 15 21 15 17Z')
    + cf(24.5, 13.8, 1.7) + s('M30.5 15C31 17 30.5 19 30 21'))
# camel: side on, facing left: two humps, a long curved neck, long legs
DRAW['camel'] = (b('M13 25C16 19 21 15 24 19C26 13 32 12 34 19C38 20 41 23 41 28C41 31 38 32 35 32H17C14 31 13 29 14 27Z')
    + b('M15 26C11 22 10 17 11 12L9 10C6 10 4 12 4 14C4 16 6 17 8 16.5L10 17C10 21 11 26 14 29Z')
    + s('M18 32V44M23 32V44M32 32V44M37 31V44M41 27L44 33') + cf(8.5, 12.5, 1.1))
# goat: horns sweeping back, ears out, slot pupils, a beard (giant: mark)
DRAW['goat'] = (b('M18 13C14 7 8 7 5 12C9 11 12 13 14 17ZM30 13C34 7 39 6 42 9C38 10 36 13 34 17Z') + b('M17 19L7 21L16 25ZM31 19L41 21L32 25Z')
    + b('M18 13C18 9 30 9 30 13L31 30C31 36 27 39 24 39C21 39 17 36 17 30Z') + b('M21 37.5L24 46L27 37.5')
    + f('M18.8 20.2H23.2V22.4H18.8ZM24.8 20.2H29.2V22.4H24.8Z') + cf(22.3, 32.5, 1.1) + cf(25.7, 32.5, 1.1))
# seahorse: side on, facing left: a horse-like head with a tube snout, a crest, a curled tail (giant: mark)
DRAW['seahorse'] = (b('M27 7C31 7 33 10 32 14C35 18 36 23 34 28C32 33 27 34 26 38C25 42 28 45 31 43C33 41.5 31.5 39 29.5 40'
                      'C29 37 31 35 32.5 33.5C30 35 26.5 34.5 25 31C23 27 24 23 26 20L23 18L14 21C11 22 10 19 12 18L21 14C22 10 24 7 27 7Z')
    + s('M27 7L30 3M31 10L34.5 8M33 15L36.5 14.5M34 21L37.5 22M33 27L36.5 29M25 23.5H30M25.5 27.5H31.5') + cf(26.5, 12.5, 1.6))
# fish: a piranha side on: deep body, an underbite full of teeth, a forked tail (swarms: swarm mark)
DRAW['fish'] = (b('M43 25C40 15 28 11 18 16L9 10L8 25L9 40L18 34C28 39 40 35 43 25Z') + b('M23 13.5L28 7L32 13ZM24 36L28 41L31 36.5Z')
    + s(zig(43, 25, 32, 25.5, 4, -2.2)) + s('M43 25L36 31') + cf(35, 19.5, 2.3) + s('M20 22Q23 25 20 28'))
# whale: a killer whale side on: tall fin, eye patch and pale belly, flukes (the eye patch in the token's colour)
DRAW['whale'] = (b('M3 23L7 27L3 32M7 27C11 19 22 15 33 17C39 18 44 22 44 27C44 31 39 33 31 33H17Z') + b('M21 17L24 5L29 17.5')
    + tb('M33 20.5C36 19.5 39 20.5 39 22.5C36 23.5 34 23 33 20.5Z') + tb('M20 32.5C25 29 32 29 38 32Z')
    + s('M44 27.5L36 29M22 30L26 36L29 32') + cf(36.5, 24, 1.1))
# kraken: a huge squid: pointed mantle, big eyes, arms rising round it
DRAW['kraken'] = (b('M24 3C30 8 33 15 32 24C31 28 28 31 24 31C20 31 17 28 16 24C15 15 18 8 24 3Z')
    + s('M17 27C10 30 4 25 5 17C5.5 13 9.5 12 10 15.5M31 27C38 30 43 26 43 21C43 18 40 18 40 20.5M19 30C16 36 11 40 6 41.5'
        'M29 30C32 36 37 40 42 41.5M22 31C21 37 20 41 17 45M26 31C27 37 28 41 31 45')
    + cs(20.3, 22, 3) + cs(27.7, 22, 3) + cf(20.3, 22.5, 1.6) + cf(27.7, 22.5, 1.6))
# ceratops: a triceratops head on: the frill, two brow horns and a nose horn, a beak
DRAW['ceratops'] = (b('M24 6C35 6 42 13 42 22C42 26 38 28 34 27L32 31H16L14 27C10 28 6 26 6 22C6 13 13 6 24 6Z')
    + cf(11, 14, 1.2) + cf(17, 9.5, 1.2) + cf(24, 8, 1.2) + cf(31, 9.5, 1.2) + cf(37, 14, 1.2)
    + b('M16 21C16 18 32 18 32 21L30.5 37C29.5 42 26.5 44.5 24 44.5C21.5 44.5 18.5 42 17.5 37Z')
    + b('M18.5 22L12 9L22 19.5ZM29.5 22L36 9L26 19.5Z') + b('M21.5 33L24 25.5L26.5 33Z') + cf(20.3, 27, 1.6) + cf(27.7, 27, 1.6) + s('M21 40L24 44.5L27 40'))
# plesiosaurus: a long neck rising out of the water, a small head, flippers
DRAW['plesiosaurus'] = (b('M12 35C14 29 23 27 32 29C38 30 42 33 42 36C42 39 36 40 28 40H17C13 40 11 38 12 35Z')
    + b('M15 31C11 24 10 15 14 10L18 12C16 17 17 23 20 30Z') + b('M12 11C12 6 19 5 23 7L30 10L23 13C18 14 13 14 12 11Z')
    + cf(17.5, 9.2, 1.3) + s('M23 11L28 10.2M21 39L16 44M33 39L38 44M3 44Q7 41 11 44T19 44M29 44Q33 41 37 44T45 44'))
# pteranodon: wings spread wide, a long beak forward and a crest back
DRAW['pteranodon'] = (b('M24 20L45 26L37 28.5L29 26L26 36H22L19 26L11 28.5L3 26Z') + s('M24 20V30M13 26.5L19 26M35 26.5L29 26')
    + b('M18 17L22 13.5C24 12 26 12.5 27 14L38 18L26 19.5C22 20 19 19.5 18 17Z') + b('M21 14L10 8L19 17') + cf(23, 15.8, 1.3))
# rhino: a big horn on the nose and a small one behind, small eyes, wrinkled skin (the hippo shares it)
DRAW['rhino'] = (b('M15 15L10 7L19 12ZM33 15L36 7.5L29 12Z') + b('M14 15C14 10 34 10 34 15L33 32C33 38 29 42 24 42C19 42 15 38 15 32Z')
    + b('M19.5 33C20.5 26 22.5 20 26 15C26 22 27 28 28.5 33Z') + b('M22.5 21.5L24 16.5L25.5 21.5') + cf(18.5, 24, 1.6) + cf(29.5, 24, 1.6)
    + s('M19 38H29M17 29.5L15.5 31M31 29.5L32.5 31'))
# couatl: a feathered serpent: feathered wings spread, a crested head, the body coiling below
DRAW['couatl'] = (b('M21 22C15 13 8 11 3 13C5 17 8 20 13 22C8 23 5 26 4 29C10 29 15 28 19 26ZM27 22C33 13 40 13 45 16C43 19 40 21 35 22C40 23 43 26 44 29C38 29 33 28 29 26Z')
    + s('M9 16L14 20M7 25L13 25.5M39 18L34 21M41 26L35 25.5')
    + b('M24 26C31 28 33 33 28 36C20 39 15 41 20 44.5C24 46.5 32 45 36 43') + b('M20 17C20 12 28 12 28 17L27 23C26 26 22 26 21 23Z')
    + b('M21 13L19 7L23 11.5L24 6L25 11.5L29 7L27 13') + cf(22, 18.5, 1.2) + cf(26, 18.5, 1.2))
# naga: a serpent's coiled body under a human face with long hair, a forked tongue (spirit naga: moon mark)
DRAW['naga'] = (b('M16 33C10 36 9 41 14 43.5C20 46 32 46 37 42C41 38.5 37 34 31 33.5') + s('M17 38Q24 41 33 38')
    + s('M16 11C12 16 11 23 12 31M32 11C36 16 37 23 36 31') + b('M16 14C16 7 32 7 32 14V22C32 28 28 31 24 31C20 31 16 28 16 22Z')
    + s('M16 14C19 11 23 10 24 13C25 10 29 11 32 14') + f('M19.5 19.5L22.5 21L19.5 22ZM28.5 19.5L25.5 21L28.5 22Z')
    + s('M24 31V35M24 35L22 37.5M24 35L26 37.5M21.5 26.5Q24 28 26.5 26.5'))
# rug of smothering: a rippling patterned rug with fringes, one corner lifting like a hand
DRAW['rug'] = (b('M7 17Q16 11 25 16T41 15L40 37Q31 33 22 38T8 37Z') + s('M24 19L31 26.5L24 34L17 26.5ZM24 23.5L27 26.5L24 29.5L21 26.5Z')
    + s('M7.3 21L3 22M7.6 27L3 28M7.9 33L3.5 34.5M40.7 19L45 18.5M40.4 25L45 25M40.2 31L44.5 32'))
# gorgon: an iron bull's head of overlapping plates, horns, steam from the nostrils
DRAW['gorgon'] = (b('M14 16C9 14 5 9 6 4C9 7 12 9 16 10ZM34 16C39 14 43 9 42 4C39 7 36 9 32 10Z')
    + b('M14 13C14 9 34 9 34 13L33 31C33 37 29 40 24 40C19 40 15 37 15 31Z') + s('M15 19Q24 23 33 19M15.5 25Q24 29 32.5 25M24 10V20')
    + dk('M17.5 15.5L22 18.5L17.5 19.5Z') + dk('M30.5 15.5L26 18.5L30.5 19.5Z') + cf(21, 34.5, 1.3) + cf(27, 34.5, 1.3)
    + s('M19 41C17 43 18 45 16 47M29 41C31 43 30 45 32 47'))
# homunculus: a tiny bald figure with pointed ears, leathery wings and a long tail
DRAW['homunculus'] = (b('M18 26C12 18 6 18 3 21C6 22 7 25 7 28C10 26 13 27 15 30ZM30 26C36 18 42 18 45 21C42 22 41 25 41 28C38 26 35 27 33 30Z')
    + b('M18 26C18 23 30 23 30 26L29 37H19Z') + s('M20 37L19 43M28 37L29 43M29 34C35 36 37 40 34 44L37 44.5')
    + b('M17 15L10 10L16.5 19ZM31 15L38 10L31.5 19Z') + b('M24 6C29.5 6 32 10 32 15C32 20 28.5 23 24 23C19.5 23 16 20 16 15C16 10 18.5 6 24 6Z')
    + cf(20.5, 14.5, 1.7) + cf(27.5, 14.5, 1.7) + s('M21 19Q24 21 27 19'))
# pseudodragon: a little dragon with big round eyes, stubby horns, small wings and a sting on its tail
DRAW['pseudodragon'] = (b('M15 22C9 15 5 15 3 17C6 18 7 21 7 24C9 22 12 23 13 26ZM33 22C39 15 43 15 45 17C42 18 41 21 41 24C39 22 36 23 35 26Z')
    + b('M17 31C14 37 16 43 24 43C32 43 34 37 31 31Z') + s('M31 39C37 41 40 38 41 34L44 33L41.5 30.5') + b('M17 11L16 5L21 9ZM31 11L32 5L27 9Z')
    + b('M24 8C31 8 35 13 35 20C35 27 30 31 24 31C18 31 13 27 13 20C13 13 17 8 24 8Z') + hole(19.2, 18.5, 3.2) + hole(28.8, 18.5, 3.2)
    + cs(19.2, 18.5, 3.2) + cs(28.8, 18.5, 3.2) + cf(19.6, 19, 1.7) + cf(29.2, 19, 1.7) + s('M20.5 25.5Q24 28 27.5 25.5'))
# azer: a dwarf of bronze with hair and beard of flame
DRAW['azer'] = (b('M14 18C12 12 15 8 17 3C18.5 7 20 8 21 5C23 8 25 8 26.5 3.5C28 7.5 29.5 8 31 5C33.5 9 35 13 34 18Z')
    + b('M15 26C14 34 18 41 24 46C30 41 34 34 33 26C30 30 27 29 24 30C21 29 18 30 15 26Z')
    + b('M15 17H33V27C33 30 30 31 24 31C18 31 15 30 15 27Z') + s('M18 20.5L22 21.5M30 20.5L26 21.5M24 23V26.5M24 34L22 38M24 34L26 38')
    + cf(20.3, 24, 1.5) + cf(27.7, 24, 1.5))
# magmin: a round lump of magma with a flame tuft, big eyes and cracks
DRAW['magmin'] = (b('M18 17C17 12 19 8 21 5C22 8 23 9.5 24.5 7.5C26 10.5 28 11 28.5 8.5C31 12 31 15 30 17Z')
    + b('M11 30C11 20 16 16 24 16C32 16 37 20 37 30C37 38 32 43 24 43C16 43 11 38 11 30Z') + s('M11.5 31L6 28M36.5 31L42 28')
    + s('M15 35L19 36.5L18 40M33 34L29.5 35.5L30.5 39.5M24 37V43') + cf(19.5, 26, 2.4) + cf(28.5, 26, 2.4) + s('M21 32Q24 34.5 27 32'))
# xorn: a stony barrel body, a wide mouth on top ringed with teeth, three eyes, three arms
DRAW['xorn'] = (b('M12 18C12 12 36 12 36 18L38 36C38 42 30 45 24 45C18 45 10 42 10 36Z')
    + dk('M17 15.5C17 11.5 31 11.5 31 15.5C31 19 17 19 17 15.5Z') + s('M19 13.5L20 16M24 12.5V16M29 13.5L28 16')
    + cf(17, 25, 2.2) + cf(24, 26.5, 2.2) + cf(31, 25, 2.2) + s('M12 28C7 28 4 24 4 19M36 28C41 28 44 24 44 20M24 31V37')
    + cf(16, 36, .9) + cf(31, 37.5, .9) + cf(20, 41, .9))
# marilith: a woman's face with long hair over a serpent's coil, six arms holding blades
DRAW['marilith'] = (s('M15 22L5 14M15 27L3 27M16 32L6 40M33 22L41 17M33 27L45 27M32 32L42 40')
    + s('M3 12L8 16M2 27H6M4 42L8 38M44 23.5L39 19M46 27H42M44 42L40 38')
    + b('M15 33C10 37 11 43 17 44.5C24 46 32 45 35 41C37 37 34 34 31 33') + b('M17 13C17 7 31 7 31 13V21C31 26 28 29 24 29C20 29 17 26 17 21Z')
    + s('M17 13C15 19 15 26 16 32M31 13C33 19 33 26 32 32') + f('M20 18L23 19.5L20 20.5ZM28 18L25 19.5L28 20.5Z') + s('M22 25Q24 26 26 25'))
# lamia: a lion's mane around a calm woman's face, a simple crown (#332: fewer parts, was busy at 40 px)
DRAW['lamia'] = (b('M24 3C35 3 43 11 43 23C43 30 41 35 38 39C35 43 30 45 24 45C18 45 13 43 10 39C7 35 5 30 5 23C5 11 13 3 24 3Z')
    + tb('M15 21C15 14 33 14 33 21V28C33 35 29 39 24 39C19 39 15 35 15 28Z') + s('M15 21C15 14 33 14 33 21V28C33 35 29 39 24 39C19 39 15 35 15 28Z')
    + b('M15.5 16L17 8.5L21 12.5L24 6.5L27 12.5L31 8.5L32.5 16C27 14 21 14 15.5 16Z')
    + f('M18 24L22.5 25.5L18 27ZM30 24L25.5 25.5L30 27Z') + s('M21.5 33Q24 34.5 26.5 33'))
# rakshasa: a big tiger's face, bold stripes, under a domed turban with one jewel (#332: fewer, bolder parts)
DRAW['rakshasa'] = (b('M8 27C8 21 14 18 24 18C34 18 40 21 40 27C40 37 33 45 24 45C15 45 8 37 8 27Z')
    + b('M9 22C7 12 14 4 24 4C34 4 41 12 39 22C34 18.5 29 17.5 24 17.5C19 17.5 14 18.5 9 22Z') + b('M24 7.5L27.5 11L24 14.5L20.5 11Z')
    + s('M8.5 30L14.5 31M10 37L15.5 35.5M39.5 30L33.5 31M38 37L32.5 35.5M24 20.5V24.5')
    + f('M16 26.5L21.5 28.5L16 30.5ZM32 26.5L26.5 28.5L32 30.5Z') + f('M20.5 34Q24 32 27.5 34Q24 38 20.5 34Z') + s('M24 37.5V39.5M19.5 41Q24 43.5 28.5 41'))
# axe beak: a tall bird's head with a huge hatchet-shaped beak on a long neck
DRAW['axe-beak'] = (b('M17 46C15 38 15 32 17 26L23 27C22 33 22 39 24 46Z') + b('M10 20C10 13 15 9 21 10C24 10.5 26 12 27 14L41 11C43 16 43 24 41 29L27 25C25 28 22 29 18 29C13 29 10 25 10 20Z')
    + s('M27 14V25M27 19.5H40') + cf(19, 17.5, 1.9) + s('M13 12L9 8M16 10.5L14 6'))
# behir: one long thick body in a big S under a horned crocodile head, short legs along it, a spark at the jaws
# (#332: the old body was too small to read at 40 px)
BEHIR = 'M17 21C9 25 6 33 10 39C14 44 22 43 25 37C28 31 33 29 38 32C42 35 42 40 38 43'
def band(p, w=9.6):
    # a thick body as one path: an ink outline, then the token's colour and the accent inside it (#332)
    return (f'<path d="{p}" stroke-width="{w}"/>' + f'<path d="{p}" style="stroke:var(--tb,Canvas)" stroke-width="{w-4.8}"/>'
            + f'<path d="{p}" style="stroke:var(--ia);stroke-opacity:var(--iao,.35)" stroke-width="{w-4.8}"/>')
DRAW['behir'] = (s('M5.5 28L1.8 26.5M4.5 35L1 36M8.5 42L6.5 45.5M17 45L17 48M27 41.5L30 44M33.5 26L33 22.5M42 31L45.5 29M44 39L47 40.5') + band(BEHIR)
    + b('M8 18C6 12 11 7 18 7L32 8.5C36.5 9 37.5 12.5 35 14L31 15L35 17C35 20 31 21 28.5 20L20 20C15 23 10 22.5 8 18Z')
    + b('M11.5 9.5L5 2.5L14 7.5ZM17 7.2L14.5 0.5L20.5 7Z') + cf(17.5, 12.5, 1.8) + s('M21 17L33 16.5') + b('M37 15.5L42.5 12.5L41 16.5L45.5 16.5L39.5 20Z'))
# merrow: a brutish face with fin ears, a fanged underbite and weedy hair
DRAW['merrow'] = (b('M14 20L4 16L6 30L14 28ZM34 20L44 16L42 30L34 28Z') + s('M7 20.5L13 22.5M8 25.5L13.5 25.5M41 20.5L35 22.5M40 25.5L34.5 25.5')
    + b('M14 16C14 9 34 9 34 16V30C34 37 30 41 24 41C18 41 14 37 14 30Z') + s('M15 13C16 9 18 8 19 10C20 7 23 7 24 9C25 7 28 7 29 10C30 8 32 9 33 13')
    + s('M17 21.5L22 23M31 21.5L26 23M18 32Q24 35.5 30 32') + b('M19.5 33L20.5 29L22 33.5ZM28.5 33L27.5 29L26 33.5Z') + cf(20, 25.5, 1.7) + cf(28, 25.5, 1.7))
# remorhaz: a wide insect head with mandibles, a fan of glowing back plates behind it
DRAW['remorhaz'] = (b('M8 26L3 15L13 20ZM13 19L11 7L19 16ZM24 15L24 4L29 15ZM35 19L37 9L31 16ZM40 26L45 17L37 21Z')
    + b('M10 30C10 22 16 18 24 18C32 18 38 22 38 30C38 37 32 41 24 41C16 41 10 37 10 30Z')
    + b('M17 38C13 41 13 45 17 46L20 41ZM31 38C35 41 35 45 31 46L28 41Z') + glow(18, 27, 2.6) + glow(30, 27, 2.6) + cf(18, 27, 1.1) + cf(30, 27, 1.1)
    + s(zig(18, 35, 30, 35, 4, -2)))
# tarrasque: a vast armoured head: two horns thrust forward, a crest of spikes, jaws full of teeth
DRAW['tarrasque'] = (b('M8 22L3 9L12 17ZM14 15L13 4L20 13ZM34 15L35 5L28 13ZM40 22L45 10L36 17Z')
    + b('M10 22C10 15 17 12 24 12C31 12 38 15 38 22L37 33C35 40 30 44 24 44C18 44 13 40 11 33Z')
    + b('M15 21L5 14L13 25ZM33 21L43 14L35 25Z') + dk('M15 29H33L30 38H18Z') + s('M15 29H33L30 38H18Z') + s(zig(15.5, 29, 32.5, 29, 5, 2.5) + zig(18.5, 38, 29.5, 38, 4, -2.3))
    + glow(19, 23.5, 1.8) + glow(29, 23.5, 1.8) + s('M17 19L22 21M31 19L26 21'))
# crawling claw: a severed hand crawling on its fingertips (the swarm: swarm mark)
DRAW['crawling-claw'] = (b('M17 22C17 17 31 17 31 22V32C31 37 27 40 24 40C21 40 17 37 17 32Z')
    + b('M17 22C15 17 13 13 10 11C8.5 10 7 11.5 8 13L11 18L12 25ZM22 18L20 9C19.5 6.5 22 6 22.8 8L25 17ZM26 17.5L28 9.5C28.6 7.5 31 8 30.6 10L29.5 18.5'
        'M31 22C33 17 35 14.5 37 13.5C38.8 12.8 39.8 14.6 38.6 16L33.5 22.5Z')
    + b('M17 30L11 33C9.5 34 10 36 11.5 35.7L17.5 34') + s('M20 40L21 45M24 40V45.5M28 40L27 45M20 29Q24 31 28 29'))
# chuul: a crustacean's armoured head with two big pincers raised and tentacles round the mouth
DRAW['chuul'] = (b('M12 29C6 27 3 21 4 15C7 15 9 17 10 19L13 13C15 16 15 20 14 24ZM36 29C42 27 45 21 44 15C41 15 39 17 38 19L35 13C33 16 33 20 34 24Z')
    + b('M14 28C14 21 18 17 24 17C30 17 34 21 34 28L33 34C31 38 28 40 24 40C20 40 17 38 15 34Z') + s('M15 24H33M16 31H32')
    + s('M21 39C20 42 18 44 16 45M24 40V46M27 39C28 42 30 44 32 45') + glow(20, 21, 1.7) + glow(28, 21, 1.7))
# grimlock: a bald, eyeless grey head with ridged brow, pointed ears and a wide toothy grin
DRAW['grimlock'] = (b('M14 22L5 17L13 28ZM34 22L43 17L35 28Z') + b('M14 18C14 10 34 10 34 18V29C34 36 30 41 24 41C18 41 14 36 14 29Z')
    + s('M17 22Q20.5 19.5 23 22.5M31 22Q27.5 19.5 25 22.5M18 25Q20.5 26 22.5 25M30 25Q27.5 26 25.5 25M24 24V28.5')
    + dk('M17 31Q24 38 31 31Q24 34 17 31Z') + s('M17 31Q24 38 31 31Q24 34 17 31Z') + s('M20 33L21 35M24 34V36.5M28 33L27 35'))
# roper: a stalagmite-like cone with one big eye, a fanged mouth and tendrils reaching out
DRAW['roper'] = (b('M24 4C27 4 29 9 31 16L36 40C37 44 33 46 24 46C15 46 11 44 12 40L17 16C19 9 21 4 24 4Z')
    + s('M17.5 24C12 22 7 23 4 27C3 29 5 31 7 29.5M30.5 24C36 22 41 23 44 27C45 29 43 31 41 29.5M16.5 31C11 32 7 35 6 39M31.5 31C37 32 41 35 42 39')
    + glow(24, 18, 3.6) + cf(24, 18, 1.8) + dk('M17.5 33C20 36 28 36 30.5 33C28 39 20 39 17.5 33Z') + s(zig(18.5, 33.8, 29.5, 33.8, 4, -1.8)))

# ── redraws of #319's four weakest reads (bolder, fewer parts) ──
REDO = {}
# chimera: three heads on one neck, each a clear shape: a maned lion in front, a horned goat behind left, a dragon right
REDO['chimera'] = (b('M4 19C5 13 10 11 14 13L20 17L18 25C14 26 10 25 7 23C5 22 3.5 21 4 19Z') + b('M8 13C5 9 5 5 8 3.5C8.5 7 10.5 9 13 11ZM13 12C12.5 8 14 5 17 4.5C16.5 8 17 10 18.5 13.5Z')
    + cf(11.5, 18, 1.6) + b('M30 17L39 14.5L44 17L40 20L45 23L38 25.5L30 25Z') + s('M33 16L35 10.5L37 15.5M39 22.5H44') + cf(36.5, 18.6, 1.4)
    + b('M24 17L27.5 20.5L32.5 20L32 25L36.5 27.5L33 31.5L35.5 36L30.5 37L29.5 42.5L24 40L18.5 42.5L17.5 37L12.5 36L15 31.5L11.5 27.5L16 25L15.5 20L20.5 20.5Z')
    + tb('M24 23.5C28.5 23.5 30.5 27 30.5 30.5C30.5 35 28 38 24 38C20 38 17.5 35 17.5 30.5C17.5 27 19.5 23.5 24 23.5Z') + s('M24 23.5C28.5 23.5 30.5 27 30.5 30.5C30.5 35 28 38 24 38C20 38 17.5 35 17.5 30.5C17.5 27 19.5 23.5 24 23.5Z')
    + cf(21.3, 29.5, 1.5) + cf(26.7, 29.5, 1.5) + f('M22.3 33H25.7L24 35.2Z') + s('M24 35.2V36.5'))
# grick: head on: a hooked beak in the middle of four thick tentacles splayed like an X, the worm body below
REDO['grick'] = (b('M17 32C15 38 13 42 10 46H38C35 42 33 38 31 32Z') + s('M15.5 38.5Q24 41 32.5 38.5')
    + b('M20 22C14 19 9 14 7 7C6 4 9 3 10.5 5.5C13 11 17 15 23 17ZM28 22C34 19 39 14 41 7C42 4 39 3 37.5 5.5C35 11 31 15 25 17Z'
        'M19 26C13 27 8 30 5 35C3.5 37.5 6 39.5 8 37.5C11 34 15 31.5 21 30.5ZM29 26C35 27 40 30 43 35C44.5 37.5 42 39.5 40 37.5C37 34 33 31.5 27 30.5Z')
    + b('M17 25C17 20 20 17 24 17C28 17 31 20 31 25C31 30 28 33 24 33C20 33 17 30 17 25Z') + dk('M20.5 22H27.5L24 30Z') + s('M20.5 22H27.5L24 30Z'))
# doppelganger: a bald grey head with huge blank eyes, no nose and a thin mouth, and the face it's wearing lifted off
REDO['doppelganger'] = (b('M17 13C17 7 34 6 37 13C39 18 38 28 35 34C33 38 30 40 27 40C24 40 21 38 19.5 34C17 28 16 18 17 13Z')
    + hole(22.6, 21, 3.2) + hole(32, 21, 3.2) + s('M19.5 19.5Q22.5 16.5 25.8 20.5Q22.5 24.5 19.5 21.5ZM35 19.5Q32 16.5 28.8 20.5Q32 24.5 35 21.5Z')
    + cf(22.8, 20.8, .9) + cf(31.8, 20.8, .9) + s('M24 33Q27 34 30.5 33')
    + tb('M5 20C5 14 16 13 17 19L17 32C16 38 12 40 9 39C6 38 5 34 5 30Z') + s('M5 20C5 14 16 13 17 19L17 32C16 38 12 40 9 39C6 38 5 34 5 30Z')
    + f('M7.5 22.5H10.5V24H7.5ZM12.5 22.5H15V24H12.5Z') + s('M11 25.5V29L10 30M8.5 33Q11 34.5 14 33M17 21C19 22 20 24 20 27'))
# theropod: a tyrannosaur's head side on, facing left: heavy brow, small eye, jaws wide open on two rows of teeth (T-rex: crown)
REDO['theropod'] = ('<g transform="translate(-2 4)">' + b('M30 8C35 9 38 13 38 18L39 28C39 32 37 35 33 36L30 30L18 22L4 23C3 20 4 17 6 16L16 11C21 8 26 7 30 8Z')
    + b('M30 31L33 37C30 42 24 45 17 44L6 41C4 40 4 37 6 37L17 34Z') + dk('M5 23L18 22.5L30 30.5L17 34L6 37C4 33 4 27 5 23Z')
    + s(zig(6, 23.3, 26, 26.5, 7, -2.2) + zig(7.5, 36.5, 28, 32, 7, 2)) + s('M27 13.5L32 12') + cf(29.5, 16, 1.8) + s('M9 18L10 18.5M35 36L36 44L33 41') + '</g>')
