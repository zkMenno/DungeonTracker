# ── Monster icon drawings (#289) ─────────────────────────────────────────────────────────────────────────────────────
# The drawings tools/art/icons.py turns into data/art/icons/: DRAW (one per family in tools/art/families.json) and
# MARKS (the small badge a variant carries: a boss's crown, a dragon's age, a lycanthrope's moon…).
# Style (tools/gen-icons.py, drawn larger for tokens): a 48 grid, round 2.4 strokes in currentColor, a soft fill in the
# accent var(--ia) at var(--iao,.35), solid currentColor for eyes and small dark parts. The token draws the icon at 80 %
# of its width, so 48 grid units are 32 px on a 40 px token: keep details at least 2 units apart and one big silhouette
# that tells the monster at a glance (head first: most read by their face, horns, ears or jaws).
# Keep the top right (around 40,8) free of key detail: a mark's badge sits there.
#   a() accent fill · s() stroke · f() solid ink · ca/cs/cf the same for circles · b() accent fill + stroke of one path
A = 'style="fill:var(--ia);fill-opacity:var(--iao,.35);stroke:none"'
F = 'fill="currentColor" stroke="none"'
HEAD = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'
def a(d): return f'<path {A} d="{d}"/>'
def s(d): return f'<path d="{d}"/>'
def f(d): return f'<path {F} d="{d}"/>'
def b(d): return a(d) + s(d)
def ca(x, y, r): return f'<circle {A} cx="{x}" cy="{y}" r="{r}"/>'
def cs(x, y, r): return f'<circle cx="{x}" cy="{y}" r="{r}"/>'
def cf(x, y, r): return f'<circle {F} cx="{x}" cy="{y}" r="{r}"/>'

DRAW = {}

# ── part 1 ──
# goblin: big pointed ears, wide grin with fangs, sly brows
g = 'M14 20C14 13 34 13 34 20L34 30C34 37 29 41 24 41C19 41 14 37 14 30Z'
DRAW['goblin'] = a(g + 'M14 22L3 15L15 28ZM34 22L45 15L33 28Z') + s(g + 'M14 22L3 15L15 28M34 22L45 15L33 28M17 21.5L22 23.5M31 21.5L26 23.5M18.5 32Q24 36.5 29.5 32M21.2 33.6l.5 1.8M26.8 33.6l-.5 1.8M23 28.5L24 30L25 28.5') + cf(19.6, 25.6, 1.8) + cf(28.4, 25.6, 1.8)
# skeleton: skull with dark sockets and a row of teeth
k = 'M12 22C12 10 36 10 36 22C36 27 33 29 32 31L32 35L16 35L16 31C15 29 12 27 12 22Z'
DRAW['skeleton'] = a(k) + s(k + 'M17 35V41H31V35M21 35V41M24 35V41M27 35V41') + cf(19, 23, 3.6) + cf(29, 23, 3.6) + f('M24 27L22 31H26Z')
# wolf: long muzzle, tall ears, narrow eyes
w = 'M24 43L16 34L11 21L9 6L18 13L24 12L30 13L39 6L37 21L32 34Z'
DRAW['wolf'] = a(w) + s(w + 'M12 10l4.5 4.5M36 10l-4.5 4.5M16 23.5L21 25M32 23.5L27 25M24 28V35M19.5 31.5L24 35L28.5 31.5') + f('M21.5 35.5Q24 33.5 26.5 35.5Q24 39 21.5 35.5Z')
# owlbear: owl face discs and beak on a bear's round head
o = 'M10 22C10 12 38 12 38 22C38 34 32 42 24 42C16 42 10 34 10 22Z'
DRAW['owlbear'] = a(o + 'M13 15L9 5L19 12ZM35 15L39 5L29 12Z') + s(o + 'M13 15L9 5L19 12M35 15L39 5L29 12M17 37.5l2 2 2-2M27 37.5l2 2 2-2') + ca(18, 24, 5.5) + ca(30, 24, 5.5) + cs(18, 24, 5.5) + cs(30, 24, 5.5) + cf(18, 24, 2.1) + cf(30, 24, 2.1) + b('M21.5 30L24 36L26.5 30Z')
# gelatinous cube: a see-through cube with a swallowed skull and bubbles
c = 'M8 16L24 8L40 16V34L24 42L8 34Z'
DRAW['gelatinous-cube'] = a(c) + s(c + 'M8 16L24 24L40 16M24 24V42M13 29l7-7M12.5 24.5l3 3M30 27a3 3 0 1 0 6 0a3 3 0 1 0-6 0M31.5 31.5v3M34.5 31.5v3M12 35.5v4M36 36v3.5M20 39v2.5')
# lich: crowned skull with glowing eyes over a robe collar
l = 'M15 21C15 13 33 13 33 21C33 25 31 27 30.5 28.5L30.5 32H17.5V28.5C17 27 15 25 15 21Z'
DRAW['lich'] = a('M14 15V7L19 11L24 5L29 11L34 7V15Z' + l) + s('M14 15V7L19 11L24 5L29 11L34 7V15ZM14 15H34' + l + 'M20.5 32V36M24 32V36M27.5 32V36M17.5 36H30.5M9 45L15 34M39 45L33 34M15 34Q24 40 33 34') + cf(20, 22, 2.6) + cf(28, 22, 2.6) + ca(20, 22, 4.2) + ca(28, 22, 4.2) + f('M24 25L22.6 28H25.4Z')
# treant: a leafy crown over a trunk with a face and branch arms
t = 'M10 20C6 18 6 10 12 9C13 4 20 3 23 6C26 2 34 3 35 8C41 8 43 15 38 19C39 23 34 25 31 23H17C13 25 9 23 10 20Z'
DRAW['treant'] = a(t + 'M18 23H30L31 44H17Z') + s(t + 'M18 23L17 44M30 23L31 44M17 44L12 46M31 44L36 46M24 44v2M18 30L10 25L7 27M10 25L9 21M30 30L38 25L41 27M38 25L39 21M20 29L23 30M28 29L25 30M21 37Q24 35 27 37')

# ── marks: a badge at the top right (centre 40,8) with a small sign ──
DISC = '<circle cx="40" cy="8.5" r="7.6" style="fill:var(--tb,Canvas)" stroke-width="1.8"/>'
def mk(inner): return DISC + f'<g stroke-width="1.8">{inner}</g>'
def dots(*xy): return ''.join(f'<circle {F} cx="{x}" cy="{y}" r="1.55"/>' for x, y in xy)
MARKS = {
    'crown': mk(b('M35 11.5L35.3 5.5L37.9 8.2L40 4.6L42.1 8.2L44.7 5.5L45 11.5Z')),
    'star': mk(b('M40 4L41.3 7.1L44.6 7.3L42.1 9.4L42.9 12.6L40 10.8L37.1 12.6L37.9 9.4L35.4 7.3L38.7 7.1Z')),
    'giant': mk(s('M36 9.5L40 5.5L44 9.5M36 13L40 9L44 13')),
    'swarm': mk(dots((37, 6.5), (43, 6.5), (40, 11.5)) + dots((36, 11.2), (44, 11.2))),
    'moon': mk(b('M41.5 3.8A5 5 0 1 0 44.6 11.3A4 4 0 0 1 41.5 3.8Z')),
    'age1': mk(dots((40, 8.5))),
    'age2': mk(dots((37.4, 8.5), (42.6, 8.5))),
    'age3': mk(dots((37.2, 10.5), (42.8, 10.5), (40, 5.8))),
    'age4': mk(dots((37.4, 5.9), (42.6, 5.9), (37.4, 11.1), (42.6, 11.1))),
    'frost': mk(s('M40 3.5V13.5M35.7 6L44.3 11M35.7 11L44.3 6')),
    'flame': mk(b('M40 3.5C42.5 6 44.5 8 44 10.5C43.5 13 41.5 13.5 40 13.5C38 13.5 36 12.5 36 10C36 8.5 37 7.5 38 7C38 8.5 39 9 39.5 8.5C39.5 7 39 5.5 40 3.5Z')),
    'drop': mk(b('M40 3.5C42 6.5 44 8.5 44 10.3A4 4 0 0 1 36 10.3C36 8.5 38 6.5 40 3.5Z')),
    'wave': mk(s('M35 7.5Q37.5 5 40 7.5T45 7.5M35 11.5Q37.5 9 40 11.5T45 11.5')),
    'stone': mk(b('M36 12L35.5 7.5L39 4.5L43.5 5.5L45 9.5L42 12.5Z')),
    'cloud': mk(b('M37 12.5A2.6 2.6 0 0 1 36.6 7.4A3.4 3.4 0 0 1 43 6.6A2.9 2.9 0 0 1 43.4 12.5Z')),
    'bolt': mk(b('M41.5 3.5L36.5 9.5H40L38.5 13.5L43.5 7.5H40Z')),
}
