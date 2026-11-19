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
DK = 'fill="#1d1712"'
def dk(d): return f'<path {DK} d="{d}"/>'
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

# hobgoblin: a goblin's cousin in a soldier's helm (nasal guard), shorter swept ears, tusks
h = 'M15 22V30C15 37 20 41 24 41C28 41 33 37 33 30V22'
DRAW['hobgoblin'] = a(h + 'ZM15 25L7 21L15 30ZM33 25L41 21L33 30Z') + s(h + 'M15 25L7 21L15 30M33 25L41 21L33 30') + b('M12 22C12 10 36 10 36 22Z') + s('M24 10V22M24 22V27.5M19 33.5H29M20.5 33.5V31M27.5 33.5V31') + cf(19.6, 26.2, 1.7) + cf(28.4, 26.2, 1.7)
# bugbear: a shaggy round head, round bear ears, a big nose and heavy brows
u = 'M11 24C11 13 37 13 37 24C37 34 31 41 24 41C17 41 11 34 11 24Z'
DRAW['bugbear'] = ca(13, 13, 4.5) + ca(35, 13, 4.5) + cs(13, 13, 4.5) + cs(35, 13, 4.5) + b(u) + s('M11 27L7 30L11.5 31.5L8.5 35.5L13.5 35.5M37 27L41 30L36.5 31.5L39.5 35.5L34.5 35.5M15 20.5L21 23M33 20.5L27 23M19 35Q24 32.5 29 35M20.5 35l.6 2.2M27.5 35l-.6 2.2') + f('M21 27H27L24 31Z') + cf(18.5, 25, 1.6) + cf(29.5, 25, 1.6)
# kobold: a small scaly snout, horns swept back, slit eyes
kb = 'M24 42C21 42 19 40 18.5 37L14 25C13 17 35 17 34 25L29.5 37C29 40 27 42 24 42Z'
DRAW['kobold'] = b('M16 20.5C12.5 18 10 13.5 10.5 8.5C13 12.5 16 15 19 16.5ZM32 20.5C35.5 18 38 13.5 37.5 8.5C35 12.5 32 15 29 16.5Z') + b(kb) + s('M18.5 15.5L20 12L22 15M22.5 14.5L24 10.5L25.5 14.5M26 15L28 12L29.5 15.5M19 35L24 37.5L29 35M21 35.8l.4 1.4M27 35.8l-.4 1.4') + f('M16.8 25.2Q19.6 22.8 22.3 25.9Q19.2 27.6 16.8 25.2ZM31.2 25.2Q28.4 22.8 25.7 25.9Q28.8 27.6 31.2 25.2Z') + cf(22.2, 40, .9) + cf(25.8, 40, .9)
# orc: a broad face, big tusks from an underbite, heavy brow, a topknot
r = 'M12 20C12 11 36 11 36 20V30C36 38 30 42 24 42C18 42 12 38 12 30Z'
DRAW['orc'] = b(r + 'M12 22L6 18.5L12.5 28ZM36 22L42 18.5L35.5 28Z') + s('M15 20L22 23M33 20L26 23M22 29.5H26M16 35Q24 32 32 35M30 12.5L27.5 18') + b('M18.5 35L17 27.5L21 34.2ZM29.5 35L31 27.5L27 34.2Z') + cf(19, 25.8, 1.7) + cf(29, 25.8, 1.7)
# gnoll: a hyena's muzzle, round ears, a spiky mane and spots
n = 'M24 43L17 35L13 23C13 15 35 15 35 23L31 35Z'
DRAW['gnoll'] = b('M15 18C8 17 7 8 12 7C16 7 18 11 19 15ZM33 18C40 17 41 8 36 7C32 7 30 11 29 15Z') + b(n) + s('M17 22.5L21.5 24.5M31 22.5L26.5 24.5M24 32V37M20.5 35.5L24 38.5L27.5 35.5') + f('M21.5 31Q24 29.5 26.5 31Q24 34 21.5 31Z') + cf(19, 26.5, 1.6) + cf(29, 26.5, 1.6) + cf(16.6, 30.5, 1) + cf(31.4, 30.5, 1) + cf(15.6, 26, .9) + cf(32.4, 26, .9)
# bandit: a hood, a cloth mask over the mouth, a hard stare
hd = 'M8 42C8 22 12 7 24 7C36 7 40 22 40 42'
DRAW['bandit'] = a(hd + 'Z') + s(hd + 'M15 27C15 18 33 18 33 27V31C33 37 29 41 24 41C19 41 15 37 15 31Z') + b('M14.5 29H33.5L33 32C32.5 37 28.5 41 24 41C19.5 41 15.5 37 15 32Z') + s('M17 33.5H31M18.5 37H29.5M33.5 29L38 32.5M33 30.5L36.5 35M17 23L22 24.5M31 23L26 24.5') + cf(20, 26, 1.7) + cf(28, 26, 1.7)
# soldier: a closed helm with an eye slit, nose guard and a plume
hm = 'M13 19C13 10 35 10 35 19V35L24 42L13 35Z'
DRAW['soldier'] = b('M24 10C25 5 31 2 36 4C33 5 31 7 30 10') + b(hm) + f('M15.5 22.5H22.5V26H15.5ZM25.5 22.5H32.5V26H25.5Z') + s('M24 19V38M13 19H35') + cf(19, 31, .9) + cf(19, 34.5, .9) + cf(29, 31, .9) + cf(29, 34.5, .9)
# cultist: a deep hood with only eyes in the dark, a pendant
DRAW['cultist'] = b('M7 43C7 22 12 6 24 6C36 6 41 22 41 43Z') + dk('M15.5 27C15.5 17 32.5 17 32.5 27C32.5 34 28.5 38 24 38C19.5 38 15.5 34 15.5 27Z') + s('M15.5 27C15.5 17 32.5 17 32.5 27C32.5 34 28.5 38 24 38C19.5 38 15.5 34 15.5 27Z') + '<g style="fill:var(--ia)" stroke="none"><path d="M17 25.5L23 27L18.4 29.8Z"/><path d="M31 25.5L25 27L29.6 29.8Z"/></g>' + s('M24 38V40.5') + b('M24 40.5L27 45H21Z')
# mage: a tall bent hat with a star, a long beard
DRAW['mage'] = b('M13 21L22 5C24 2 28 3 31 6L28 7L35 21Z') + b('M5 23C5 19.5 43 19.5 43 23C43 26 5 26 5 23Z') + b('M14 26C14 35 18 44 24 44C30 44 34 35 34 26') + s('M19 34Q24 31 29 34M24 34V40M20.5 36.5L21 40M27.5 36.5L27 40') + f('M24 9.5L25 12.2L27.8 12.4L25.6 14.2L26.4 17L24 15.4L21.6 17L22.4 14.2L20.2 12.4L23 12.2Z') + cf(19.5, 29.2, 1.6) + cf(28.5, 29.2, 1.6)
# zombie: a lopsided head with stitches, one dead eye, a slack jaw
z = 'M13 19C13 10 35 9 35 19L36 30C36 38 30 42 24 42C18 42 12 37 12 30Z'
DRAW['zombie'] = b(z) + s('M16.5 15.5L31.5 13M19 13.2l.7 4.2M23.5 12.5l.7 4.2M28 11.8l.7 4.2M17 37.5Q24 32.5 31 37.5M20.5 35v2.5M24 34.2v3M27.5 35v2.5') + cf(19, 24, 2.4) + cs(29, 25, 3) + cf(29.6, 26, 1)
# ghoul: a gaunt bald head, long ears, a wide mouth full of fangs
gh = 'M15 20C15 10 33 10 33 20C33 26 31 28 31 32C31 39 27 42 24 42C21 42 17 39 17 32C17 28 15 26 15 20Z'
DRAW['ghoul'] = b(gh + 'M15.5 21L5 14L16.5 27ZM32.5 21L43 14L31.5 27Z') + s(gh + 'M18 26.5L20 29M30 26.5L28 29M19.5 32.5Q24 31 28.5 32.5Q27 39 24 39Q21 39 19.5 32.5ZM21.5 32.2l.8 2.4M24 31.8v2.6M26.5 32.2l-.8 2.4M21.8 38.4l.6-2M26.2 38.4l-.6-2') + cf(19.8, 23.2, 1.9) + cf(28.2, 23.2, 1.9)
# rat: big round ears, a pointed nose, whiskers, buck teeth
rt = 'M24 42C20 40 13 32 13 24C13 17 18 14 24 14C30 14 35 17 35 24C35 32 28 40 24 42Z'
DRAW['rat'] = ca(12, 14, 7) + ca(36, 14, 7) + s('M14 20.5A7 7 0 1 1 18.5 9.5M34 20.5A7 7 0 1 0 29.5 9.5') + b(rt) + s('M20 35L9 33M20.5 37.5L11 40M28 35L39 33M27.5 37.5L37 40') + f('M21.6 36.5H26.4L24 39.5Z') + cf(19.5, 24.5, 1.9) + cf(28.5, 24.5, 1.9)
# spider: from above: a big abdomen with a mark, eight bent legs, a cluster of eyes
DRAW['spider'] = s('M19.5 15L12 7L6 10M19 18L9 15.5L4 20M19.5 21.5L10 25L6 31M20.5 25L14 33L11 41M28.5 15L36 7L42 10M29 18L39 15.5L44 20M28.5 21.5L38 25L42 31M27.5 25L34 33L37 41') + b('M24 23C30.5 23 33.5 28 33.5 32.5C33.5 38.5 29.5 43 24 43C18.5 43 14.5 38.5 14.5 32.5C14.5 28 17.5 23 24 23Z') + b('M24 11C27.5 11 29.5 14 29.5 17.5C29.5 21 27 23.5 24 23.5C21 23.5 18.5 21 18.5 17.5C18.5 14 20.5 11 24 11Z') + f('M21 29L27 29L24 33L27 37H21L24 33Z') + cf(22, 15.5, 1.2) + cf(26, 15.5, 1.2) + cf(20.8, 18.6, .9) + cf(27.2, 18.6, .9)
# bat: wings spread wide, tall ears, little fangs
bt = 'M24 15C27 15 28.5 18 28.5 22C28.5 28 26.5 32 24 34C21.5 32 19.5 28 19.5 22C19.5 18 21 15 24 15Z'
DRAW['bat'] = b('M20 21C14 14 8 13 3 17C6 19.5 7 23 6 27.5C9 25.5 12 26.5 13 30C15.5 27.5 18 27.5 20.5 29ZM28 21C34 14 40 13 45 17C42 19.5 41 23 42 27.5C39 25.5 36 26.5 35 30C32.5 27.5 30 27.5 27.5 29Z') + b(bt) + s('M21.2 17L20 10.5L23.5 15M26.8 17L28 10.5L24.5 15M22.6 25.5l.4 1.6M25.4 25.5l-.4 1.6') + cf(22.2, 20.8, 1.2) + cf(25.8, 20.8, 1.2)
# bear: a round head, round ears, a pale muzzle and a big nose
br = 'M9 25C9 14 16 10 24 10C32 10 39 14 39 25C39 35 32 41 24 41C16 41 9 35 9 25Z'
DRAW['bear'] = ca(12.5, 12.5, 5) + ca(35.5, 12.5, 5) + cs(12.5, 12.5, 5) + cs(35.5, 12.5, 5) + b(br) + b('M17 31C17 26 31 26 31 31C31 36 28 39 24 39C20 39 17 36 17 31Z') + s('M24 32V34.5M21 35Q24 37.2 27 35') + f('M21 28.3H27L24 32Z') + cf(17.5, 22.5, 1.9) + cf(30.5, 22.5, 1.9)
# boar: a flat snout with nostrils, tusks curling up, ears out to the sides, a bristly crest
bo = 'M12 18C12 11 36 11 36 18L34.5 30C34 35 30 38 24 38C18 38 14 35 13.5 30Z'
DRAW['boar'] = b('M13.5 17L5 9.5L17 13ZM34.5 17L43 9.5L31 13Z') + b(bo) + b('M18 31C18 28 30 28 30 31V36C30 40 18 40 18 36Z') + b('M18 35C13.5 34.5 12 30.5 13 26.5C14 29.5 16 31.2 18.5 31.6ZM30 35C34.5 34.5 36 30.5 35 26.5C34 29.5 32 31.2 29.5 31.6Z') + s('M16 20L21 22M32 20L27 22') + cf(21.6, 34, 1.3) + cf(26.4, 34, 1.3) + cf(18.6, 23.6, 1.6) + cf(29.4, 23.6, 1.6)
# snake: a cobra's spread hood, slit eyes, a forked tongue
DRAW['snake'] = b('M24 5C31 5 37 11 39 19C40 25 36.5 30 30.5 32L28.5 38H19.5L17.5 32C11.5 30 8 25 9 19C11 11 17 5 24 5Z') + b('M24 8.5C27.5 8.5 29.5 11 29.5 14.5C29.5 18 27 20.5 24 20.5C21 20.5 18.5 18 18.5 14.5C18.5 11 20.5 8.5 24 8.5Z') + s('M24 20.5V25M24 25L22 28M24 25L26 28M19.5 38C12 39 10 44 16 45H32C38 44 36 39 28.5 38') + f('M20.5 13.8Q22.2 12.2 23.2 14.8Q21.6 15.8 20.5 13.8ZM27.5 13.8Q25.8 12.2 24.8 14.8Q26.4 15.8 27.5 13.8Z')
# dragon (redone after the pilot: a front-on head reads better at 40 px than the side view): long swept horns,
# frilled cheeks, slit eyes, a long snout; a stronger accent so the ten colours tell apart
AS = 'style="fill:var(--ia);fill-opacity:var(--iao,.6);stroke:none"'
dg = 'M24 44L18.5 38L16.5 30L13 24L11 15.5L17 19L24 17L31 19L37 15.5L35 24L31.5 30L29.5 38Z'
fr = 'M13 24L3.5 21.5L9.5 27.5L4.5 32.5L15.5 31ZM35 24L44.5 21.5L38.5 27.5L43.5 32.5L32.5 31Z'
hr = 'M16 18C12 13 10 8 11 2.5C14.5 8 18 11 21 16ZM32 18C36 13 38 8 37 2.5C33.5 8 30 11 27 16Z'
DRAW['dragon'] = f'<path {AS} d="{fr}{hr}{dg}"/>' + s(fr + hr + dg + 'M15 21.5L22 24.5M33 21.5L26 24.5M19.5 35.5L24 37.5L28.5 35.5M24 19.5V23') + f('M17.6 25.4L22.6 26.8L18.6 28.2ZM30.4 25.4L25.4 26.8L29.4 28.2Z') + cf(21.8, 40.2, 1) + cf(26.2, 40.2, 1)
# ogre: a huge brutish head, a unibrow, small eyes, a lumpy nose and an underbite with stubby teeth
og = 'M8 24C8 12 16 8 24 8C32 8 40 12 40 24C40 35 33 42 24 42C15 42 8 35 8 24Z'
DRAW['ogre'] = b(og + 'M8.5 22L4.5 20.5L5.5 29L9 28ZM39.5 22L43.5 20.5L42.5 29L39 28Z') + s('M14 19.5Q24 15.5 34 19.5M22 24.5V29.5H26.5M14 33Q24 37.5 34 33') + b('M17.5 34.5L17 29L20.5 35.5ZM30.5 34.5L31 29L27.5 35.5Z') + cf(18, 23.5, 1.6) + cf(30, 23.5, 1.6) + cf(33, 13.5, .9) + cf(13.5, 29, .8)
# troll: wild spiky hair, long drooping ears, a long hooked nose
tr = 'M15 18C15 10 33 10 33 18L33 31C33 38 29 42 24 42C19 42 15 38 15 31Z'
DRAW['troll'] = b('M15 16L10.5 6L18 11L20 3L24 10L28 3L30 11L37.5 6L33 16') + b(tr + 'M15 22L4 28L15.5 29ZM33 22L44 28L32.5 29Z') + s('M23.5 21C22 28 21 33 25 34C27 34 27.5 32 26 31M19 37.5Q24 39.5 29 37.5M21 38.3l.5-2M27 38.3l-.5-2M17 19.5L21 21M31 19.5L27 21') + cf(19, 23.5, 1.6) + cf(29, 23.5, 1.6)
# mimic: a chest whose lid is a mouth full of teeth, a lolling tongue and one eye on the lid
DRAW['mimic'] = b('M8 21L10 10C10.3 8.8 11 8 12.3 8H35.7C37 8 37.7 8.8 38 10L40 21Z') + b('M8 27H40V40C40 41.2 39.2 42 38 42H10C8.8 42 8 41.2 8 40Z') + s('M8 21L11 26L14 21L17 26L20 21L23 26L26 21L29 26L32 21L35 26L38 21M8 34H21M27 34H40') + b('M21 31H27V38H21Z') + f('M11.5 27C11 34.5 16.5 37 18.3 31.5C18.6 30 18.2 28.2 17.6 27Z') + cs(24, 14.5, 3) + cf(24, 14.5, 1.3)
# imp: little horns, pointed ears and chin, a wide grin, bat wings behind
DRAW['imp'] = s('M15.5 26L4 21L6.5 29.5L3 34L14 32M32.5 26L44 21L41.5 29.5L45 34L34 32') + b('M17 17C14 13 14 8 16 4.5C17 9 19 12 21.5 15ZM31 17C34 13 34 8 32 4.5C31 9 29 12 26.5 15Z') + b('M15 22C15 15 33 15 33 22C33 30 29 35 24 41C19 35 15 30 15 22ZM15.5 23L8.5 19.5L15.8 28ZM32.5 23L39.5 19.5L32.2 28Z') + s('M19 30Q24 34.5 29 30M17.5 22.5L22 24.5M30.5 22.5L26 24.5') + f('M18 25L22.2 26.2L18.8 27.6ZM30 25L25.8 26.2L29.2 27.6Z')
# stirge: a furry round body, bat wings, a long piercing beak and bent legs
DRAW['stirge'] = b('M18 19C13 12 7 11 3 14.5C6 16.5 6 19.5 5 22.5C8 21.5 11 22.5 12 25.5C14 23.5 16 23.5 18 24.5ZM30 19C35 12 41 11 45 14.5C42 16.5 42 19.5 43 22.5C40 21.5 37 22.5 36 25.5C34 23.5 32 23.5 30 24.5Z') + s('M19.5 27L14 33L14 38M28.5 27L34 33L34 38M21.5 28.5L18.5 36M26.5 28.5L29.5 36M21 15L22 12.5M24 14.5V12M27 15L26 12.5') + b('M24 15C28 15 31 18.5 31 22C31 26 28 29 24 29C20 29 17 26 17 22C17 18.5 20 15 24 15Z') + s('M24 29V44') + cf(21.2, 21, 1.8) + cf(26.8, 21, 1.8)
# vampire: a high-collared cape, slicked hair to a widow's peak, fangs
vp = 'M16 19C16 11 32 11 32 19V27C32 33 28 37 24 37C20 37 16 33 16 27Z'
DRAW['vampire'] = b('M5 44L9 25L16.5 31.5L24 27L31.5 31.5L39 25L43 44Z') + b(vp) + dk('M15 20C14 11 18 7 24 7C30 7 34 11 33 20C31 16 27.5 14 24 18C20.5 14 17 16 15 20Z') + s('M15 20C14 11 18 7 24 7C30 7 34 11 33 20C31 16 27.5 14 24 18C20.5 14 17 16 15 20Z') + s('M18.5 23.5L22 24.5M29.5 23.5L26 24.5M20.5 31H27.5M21.8 31L22.4 33.6M26.2 31L25.6 33.6') + cf(20, 26, 1.5) + cf(28, 26, 1.5)
# giant: a big bearded head under a band, heavy brow; the kind (hill, frost, fire…) by accent and mark
DRAW['giant'] = b('M13 23C10 14 14 6 24 6C34 6 38 14 35 23') + b('M12 25C12 35 17 44 24 44C31 44 36 35 36 25') + b('M15 22C15 15 33 15 33 22V29H15Z') + s('M14 16H34M16.5 22L21.5 23.5M31.5 22L26.5 23.5M23 24.5V28H25.5M17 32Q24 27.5 31 32M20 36L21 40M24 36V41M28 36L27 40') + f('M22 14L24 11.5L26 14L24 16.5Z') + cf(19.2, 25.6, 1.6) + cf(28.8, 25.6, 1.6)
# minotaur: a bull's head, great horns, a ring through the nose
mn = 'M16 18C16 13 32 13 32 18L31 30C31 33 29 34 29 36C29 40 27 42 24 42C21 42 19 40 19 36C19 34 17 33 17 30Z'
DRAW['minotaur'] = b('M16.5 18C11 18 5.5 14 4.5 6.5C9 11 13 12 17.5 12.8ZM31.5 18C37 18 42.5 14 43.5 6.5C39 11 35 12 30.5 12.8Z') + b(mn + 'M16.5 21.5L9 23L16.8 26ZM31.5 21.5L39 23L31.2 26Z') + s('M21 14.5L24 11.5L27 14.5M17.5 20.5L21.5 22M30.5 20.5L26.5 22') + cf(21.6, 37, 1.2) + cf(26.4, 37, 1.2) + cs(24, 40.5, 2.3) + cf(19.6, 24, 1.6) + cf(28.4, 24, 1.6)

# ── marks: a badge at the top right (centre 40,8) with a small sign ──
DISC = '<circle cx="40" cy="8.5" r="7.6" style="fill:var(--tb,Canvas)" stroke-width="1.8"/>'
def mk(inner): return f'<g transform="matrix(1.08 0 0 1.08 -3.2 -.7)">{DISC}<g stroke-width="1.8">{inner}</g></g>'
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
