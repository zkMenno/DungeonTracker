# Draws the made-up dungeon map for the Help page's Map mode picture (tools/help-shots.js): 700 × 900 px, 100 px
# squares, stone floor, two rooms joined by a corridor, a door. No real map's art is used. Needs Pillow.
import sys, random
from PIL import Image, ImageDraw
random.seed(7)
W, H, S = 700, 900, 100
im = Image.new('RGB', (W, H), (24, 22, 20)); d = ImageDraw.Draw(im)
def floor(x0, y0, x1, y1):
    for x in range(x0, x1):
        for y in range(y0, y1):
            g = random.randint(92, 118); d.rectangle([x*S, y*S, x*S+S-1, y*S+S-1], fill=(g, g-6, g-14))
            for _ in range(6):
                cx, cy = x*S + random.randint(8, 92), y*S + random.randint(8, 92); r = random.randint(2, 6)
                d.ellipse([cx-r, cy-r, cx+r, cy+r], fill=(g-18, g-24, g-30))
    d.rectangle([x0*S-8, y0*S-8, x1*S+7, y1*S+7], outline=(58, 50, 44), width=16)
floor(1, 1, 6, 4)       # the hall
floor(3, 4, 4, 5)       # the corridor
floor(1, 5, 6, 8)       # the camp
d.rectangle([3*S, 4*S-8, 4*S-1, 4*S+7], fill=(100, 94, 86)); d.rectangle([3*S, 5*S-8, 4*S-1, 5*S+7], fill=(100, 94, 86))
d.rectangle([3*S+10, 5*S-10, 4*S-10, 5*S+10], fill=(120, 78, 40), outline=(70, 44, 22), width=4)   # a door
d.ellipse([2*S+30, 6*S+30, 2*S+70, 6*S+70], fill=(230, 140, 40))   # a campfire
im.save(sys.argv[1])
