#!/usr/bin/env python3
# Turns raw Gemini art (flat background, no alpha) into board art: the cutout, the board WebP, a QA report and contact
# sheets. Why: Gemini can't paint transparency, so the alpha is made here (project doc claude/art-pipeline.md, #850, #852).
#   props and solid effects (flat #D9D9D9): flood fill from the frame edge, so pale parts inside a darker outline stay;
#     big grey pockets fully inside the object open up as see-through holes and are listed for a look
#   translucent effects (glows on dark grey, shadows on light grey): unmultiply from the measured background colour,
#     exact on that colour, a translucent overlay on any other
#   terrain tiles: no alpha, a seam and evenness check; maps: copied, checked by eye
# Then trim to the art, fit it into the footprint from data/art/dm-library.json (256 px per square, the long side at most
# 256 x 8 px since the board draws nothing bigger than 8 squares), never upscale past the art's own pixels.
# Usage: python3 tools/art/process.py <raw folder> <out folder>   (raw: one PNG per id, subfolders allowed)
# Out: webp/{props,effects,terrain}/<id>.webp, masters/{...}/<id>.png (full-res RGBA), qa.tsv, sheets/*.jpg
import sys, os, glob, json
import numpy as np, cv2
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
LIB = json.load(open(os.path.join(ROOT, 'data/art/dm-library.json')))
FOOT = {e['id']: (e.get('w', 1), e.get('h', 1)) for s in ('props', 'effects') for e in LIB[s]}
EFFECTS = {e['id'] for e in LIB['effects']}
SOLID_FX = {'fx-earthquake', 'fx-grease', 'fx-spike-growth', 'fx-entangle', 'fx-wall-of-stone', 'fx-wall-of-thorns'}
# art with thin ropes or hair and no pale grey parts of its own: every neutral grey pocket is background, small and soft ones
# too (the 4K ships kept white triangles between the rigging and the hull, #1217)
OPEN = {'ship-galleon', 'airship', 'corpse-goblin'}
PX, MAXSQ = 256, 8
# dark effects vanish on a dark map: a faint coloured rim at the alpha edge keeps their outline readable (#852)
RIM = {'fx-darkness': (150, 100, 230)}

def rim(col, a, rgb, strength=0.75):
    """Faint glow along the outer outline only (not the swirls inside): tints the edge, lifts the alpha just outside."""
    sil = cv2.morphologyEx((a > 0.15).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    ff = sil.copy(); cv2.floodFill(ff, np.zeros((a.shape[0] + 2, a.shape[1] + 2), np.uint8), (0, 0), 1)
    sil = sil | (1 - ff)                                                  # fill holes inside the outline
    g = cv2.GaussianBlur(sil.astype(np.float32), (0, 0), max(2.0, a.shape[1] / 110))
    edge = np.clip(g * (1 - g) * 4, 0, 1) * strength
    col = col * (1 - edge[..., None]) + np.array(rgb, np.float32) * edge[..., None]
    return col, np.maximum(a, edge * 0.85)

def border(img, n=3):
    return np.concatenate([img[:n].reshape(-1, 3), img[-n:].reshape(-1, 3), img[:, :n].reshape(-1, 3), img[:, -n:].reshape(-1, 3)])

def bg_noise(rgb):
    """Background colour and noise from the frame edge, ignoring art that reaches the edge."""
    b = border(rgb).astype(np.float32); bg = np.median(b, 0)
    near = b[np.abs(b - bg).max(1) < 20]
    return np.median(near, 0), float(np.std(near - np.median(near, 0)))

def flood_cut(rgb, every=False):
    """Alpha by flood fill from the frame edge over background-coloured pixels."""
    bg, sd = bg_noise(rgb)
    d = np.abs(rgb.astype(np.float32) - bg).max(2)
    t = max(14.0 if every else 7.0, 4 * sd)
    bgish = (d <= t).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(bgish, connectivity=4)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    out = np.isin(lab, list(edge))
    holes = []
    for k in range(1, n):   # a flat grey pocket fully inside: see-through (between legs, inside a ring)
        if k in edge or st[k, 4] < (60 if every else 0.0006 * rgb.shape[0] * rgb.shape[1]): continue
        if every:
            if d[lab == k].mean() <= t: out |= lab == k; holes.append(int(st[k, 4]))
            continue
        p = d[lab == k]   # only the flat painted grey opens; textured pale glass, marble or snow stays
        ring = (cv2.dilate((lab == k).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (lab != k)
        if np.median(d[ring]) < 40: continue   # framed by pale paint: a highlight inside glass, snow or marble, keep
        if p.mean() <= max(3.0, 1.5 * sd) and p.std() <= max(2.5, 1.5 * sd): out |= lab == k; holes.append(int(st[k, 4]))
    a = np.where(out, 0.0, 1.0)
    band = (cv2.dilate(out.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0) & ~out
    a[band] = np.clip((d[band] - t) / 45.0, 0, 1)       # anti-aliased rim: partial alpha by distance from grey
    return a, bg, holes, t, d

def unmultiply(rgb, bg, noise):
    """alpha and colour so that colour over bg gives back the painted pixel."""
    f = rgb.astype(np.float32); diff = f - bg
    span = np.where(diff >= 0, 255 - bg, bg); span = np.maximum(span, 1)
    a = (np.abs(diff) / span).max(2)
    floor = min(0.2, noise)
    a2 = np.clip((a - floor) / (1 - floor), 0, 1)
    col = bg + diff / np.maximum(a, 1e-3)[..., None]
    return a2, np.clip(col, 0, 255)

def defringe(rgb, a, bg):
    f = rgb.astype(np.float32); m = (a > 0) & (a < 1)
    f[m] = np.clip(bg + (f[m] - bg) / a[m][:, None], 0, 255)
    return f

def trim_fit(rgba, foot, fill):
    a = rgba[..., 3]
    m = cv2.morphologyEx((a > 25).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    ys, xs = np.where(m)
    if not len(xs): return None, 0
    crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    w, h = foot; sq = min(1.0, MAXSQ / max(w, h))                 # px per square cap for >8-square art
    W, H = round(w * PX * sq), round(h * PX * sq)
    s = min(W * fill / crop.shape[1], H * fill / crop.shape[0])
    native = max(crop.shape[1] / (w * fill), crop.shape[0] / (h * fill))   # art px per square before any resize
    if s > 1:   # not enough pixels for 256/sq: smaller canvas, no upscale
        W, H = round(W / s), round(H / s); s = 1
    im = Image.fromarray(crop, 'RGBA')
    if s < 1: im = im.resize((max(1, round(crop.shape[1] * s)), max(1, round(crop.shape[0] * s))), Image.LANCZOS)
    can = Image.new('RGBA', (W, H)); can.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
    return can, native

def edge_touch(a):
    return bool((a[:2] > 0.3).any() or (a[-2:] > 0.3).any() or (a[:, :2] > 0.3).any() or (a[:, -2:] > 0.3).any())

def tile_check(rgb):
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    inner = (np.abs(g[:, 1:] - g[:, :-1]).mean() + np.abs(g[1:] - g[:-1]).mean()) / 2
    wrap = (np.abs(g[:, 0] - g[:, -1]).mean() + np.abs(g[0] - g[-1]).mean()) / 2
    h, w = g.shape; c = g[h // 4:3 * h // 4, w // 4:3 * w // 4].mean()
    e = np.concatenate([g[:h // 8].ravel(), g[-h // 8:].ravel(), g[:, :w // 8].ravel(), g[:, -w // 8:].ravel()]).mean()
    return wrap / max(inner, 1e-3), c - e

def flatten(rgb):
    """Even out large-scale light on a tile (a bright centre tiles as a grid), keeping its fine detail; wraps."""
    f = rgb.astype(np.float32); h, w = f.shape[:2]
    big = cv2.GaussianBlur(np.tile(f, (3, 3, 1)), (0, 0), w / 6)[h:2 * h, w:2 * w]
    return np.clip(f * (f.reshape(-1, 3).mean(0) / np.maximum(big, 1)), 0, 255).astype(np.uint8)

def kind(id_):
    if id_.startswith('tile-'): return 'terrain'
    if id_ not in FOOT: return 'map'
    if id_ in EFFECTS and id_ not in SOLID_FX: return 'fx'
    return 'cut'

def main(raw, out):
    rows, cells, seen = [], {}, set()
    for f in sorted(glob.glob(os.path.join(raw, '**', '*.png'), recursive=True)):
        id_ = os.path.basename(f)[:-4]
        if id_ in seen: print('skipped, same id twice:', f); continue
        seen.add(id_); rgb = np.asarray(Image.open(f).convert('RGB')); k = kind(id_); notes = []
        if k == 'map':
            rows.append([id_, k, f'{rgb.shape[1]}x{rgb.shape[0]}', '', 'not a prop or effect id: a map? look: scale, walkable floor']); continue
        if k == 'terrain':
            seam, vig = tile_check(rgb)
            if seam > 1.8: notes.append(f'seam {seam:.1f}x')
            if abs(vig) > 8: notes.append(f'centre {vig:+.0f} vs edges')
            if abs(vig) > 12: rgb = flatten(rgb); notes.append('light evened out by script')
            os.makedirs(f'{out}/webp/terrain', exist_ok=True)
            Image.fromarray(rgb).resize((512, 512), Image.LANCZOS).save(f'{out}/webp/terrain/{id_}.webp', quality=86, method=6)
            t3 = np.tile(rgb, (3, 3, 1)); os.makedirs(f'{out}/sheets', exist_ok=True)
            Image.fromarray(t3).resize((768, 768), Image.LANCZOS).save(f'{out}/sheets/tile3x3-{id_}.jpg', quality=82)
            rows.append([id_, k, f'seam {seam:.2f}, centre-edge {vig:+.1f}', '', '; '.join(notes) or 'ok']); continue
        set_ = 'effects' if id_ in EFFECTS else 'props'
        bg, sd = bg_noise(rgb)
        if k == 'fx':
            a, col = unmultiply(rgb, bg, (3 * sd + 2) / max(1, min(bg.min(), 255 - bg.max())))
            way = f'unmultiply from {"#%02X%02X%02X" % tuple(int(v) for v in bg)}'
            if id_ in RIM: col, a = rim(col, a, RIM[id_]); way += ', violet rim'
        else:
            a, bg, holes, t, d = flood_cut(rgb, id_ in OPEN); col = defringe(rgb, a, bg); way = 'flood cut'
            if holes: notes.append(f'{len(holes)} flat grey pocket(s) opened as see-through, biggest {max(holes)} px')
            left = ((a > 0.9) & (d <= t)).astype(np.uint8)   # grey left inside the object
            n, _, st, _ = cv2.connectedComponentsWithStats(left, connectivity=4)
            big = [int(s) for s in st[1:, 4] if s > 0.0004 * a.size]
            if big: notes.append(f'grey patch(es) kept inside, biggest {max(big)} px: look (pale part or leftover)')
        if edge_touch(a): notes.append('art touches the frame edge (cut off?)')
        rgba = np.dstack([col, a * 255]).round().astype(np.uint8)
        os.makedirs(f'{out}/masters/{set_}', exist_ok=True); os.makedirs(f'{out}/webp/{set_}', exist_ok=True)
        Image.fromarray(rgba, 'RGBA').save(f'{out}/masters/{set_}/{id_}.png')
        # art that runs off the frame (walls, rivers) joins its neighbours: fill the footprint edge to edge
        im, native = trim_fit(rgba, FOOT[id_], 1.0 if edge_touch(a) else 0.96 if set_ == 'effects' else 0.9)
        if im is None: rows.append([id_, k, way, '', 'EMPTY after cutout']); continue
        if native < PX * 0.85 * min(1.0, MAXSQ / max(FOOT[id_])): notes.append(f'{native:.0f} px/sq of art: upscale?')
        im.save(f'{out}/webp/{set_}/{id_}.webp', quality=88, alpha_quality=95, method=6)
        rows.append([id_, k, way, f'{im.width}x{im.height} ({native:.0f} art px/sq)', '; '.join(notes) or 'ok'])
        cells.setdefault(set_, []).append((id_, im, bool(notes)))
    with open(f'{out}/qa.tsv', 'w') as fh:
        fh.write('id\tkind\tmethod\tboard webp\tqa\n' + ''.join('\t'.join(map(str, r)) + '\n' for r in rows))
    sheets(cells, out)
    bad = [r for r in rows if r[4] not in ('ok',)]
    print(f'{len(rows)} files, {len(bad)} to look at (qa.tsv)')

def sheets(cells, out):
    """One row per asset: navy, parchment, checker, magenta (holes show pink)."""
    C, per = 120, 40
    bgs = [(27, 38, 51), (232, 220, 192), None, (255, 0, 255)]
    chk = np.indices((C, C)).sum(0) // 10 % 2; chk = np.dstack([np.where(chk, 200, 150)] * 3).astype(np.uint8)
    os.makedirs(f'{out}/sheets', exist_ok=True)
    for set_, lst in cells.items():
        for p in range(0, len(lst), per):
            chunk = lst[p:p + per]; cols = 2
            sheet = Image.new('RGB', (cols * (4 * C + 150), ((len(chunk) + cols - 1) // cols) * (C + 4)), (255, 255, 255))
            dr = ImageDraw.Draw(sheet)
            for i, (id_, im, flag) in enumerate(chunk):
                x0, y0 = (i % cols) * (4 * C + 150), (i // cols) * (C + 4)
                t = im.copy(); t.thumbnail((C - 6, C - 6))
                for j, bgc in enumerate(bgs):
                    cell = Image.fromarray(chk) if bgc is None else Image.new('RGB', (C, C), bgc)
                    cell.paste(t, ((C - t.width) // 2, (C - t.height) // 2), t); sheet.paste(cell, (x0 + j * C, y0))
                dr.text((x0 + 4 * C + 6, y0 + 50), ('! ' if flag else '') + id_, fill=(200, 0, 0) if flag else (0, 0, 0))
            sheet.save(f'{out}/sheets/{set_}-{p // per + 1:02d}.jpg', quality=80)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
