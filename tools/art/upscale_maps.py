#!/usr/bin/env python3
# Sharpens the battle-map library and the front page banners with a local AI upscaler (Real-ESRGAN general x4v3,
# BSD-3), instead of a Gemini redraw: the layout stays pixel-exact. Why: the 2048 px maps hold ~1,000 px of real
# detail and were the softest layer on the board (project docs claude/art-pipeline.md Job C, claude/gemini-fix-2026-12-10.md §4).
# Size: as big as a board map may be, 4,096 px a side and under 8 MP (web/board.js PIC_EDGE, PIC_PIXELS), so a pick
# from the library is stored without a redraw. Existing boards hold their own copy, so they don't change.
# Usage: python3 tools/art/upscale_maps.py <weights.pth> <in.webp>... --out <folder> [--mp 7.9] [--src-scale 0.5]
#   --src-scale: the source is shrunk to this much of the output size before the 4x model (0.5 = model at 2x, then
#   halved; 0.25 = model output used as is). Needs: pip install torch (CPU wheel).
import sys, os, argparse, math
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from PIL import Image

class SRVGGNetCompact(nn.Module):   # the x4v3 network, as in Real-ESRGAN's archs/srvgg_arch.py
    def __init__(s, feat=64, conv=32, up=4):
        super().__init__(); s.up = up
        s.body = nn.ModuleList([nn.Conv2d(3, feat, 3, 1, 1), nn.PReLU(num_parameters=feat)])
        for _ in range(conv): s.body += [nn.Conv2d(feat, feat, 3, 1, 1), nn.PReLU(num_parameters=feat)]
        s.body.append(nn.Conv2d(feat, 3 * up * up, 3, 1, 1)); s.ps = nn.PixelShuffle(up)
    def forward(s, x):
        o = x
        for m in s.body: o = m(o)
        return s.ps(o) + F.interpolate(x, scale_factor=s.up, mode='nearest')

def load(w):
    m = SRVGGNetCompact(); sd = torch.load(w, map_location='cpu'); m.load_state_dict(sd.get('params', sd)); return m.eval()

def target(w, h, mp, edge=4096):
    k = min(edge / max(w, h), math.sqrt(mp * 1e6 / (w * h)))
    return round(w * k), round(h * k)

@torch.no_grad()
def run(m, img, tile=256, pad=12):
    x = torch.from_numpy(np.asarray(img, np.float32) / 255).permute(2, 0, 1)[None]
    _, _, H, W = x.shape; out = torch.zeros(1, 3, H * 4, W * 4)
    for y in range(0, H, tile):
        for xx in range(0, W, tile):
            y0, x0, y1, x1 = max(0, y - pad), max(0, xx - pad), min(H, y + tile + pad), min(W, xx + tile + pad)
            o = m(x[:, :, y0:y1, x0:x1])
            ty, tx = (y - y0) * 4, (xx - x0) * 4; th, tw = (min(H, y + tile) - y) * 4, (min(W, xx + tile) - xx) * 4
            out[:, :, y * 4:y * 4 + th, xx * 4:xx * 4 + tw] = o[:, :, ty:ty + th, tx:tx + tw]
    return Image.fromarray((out[0].clamp(0, 1).permute(1, 2, 0).numpy() * 255 + 0.5).astype(np.uint8))

def main():
    a = argparse.ArgumentParser(); a.add_argument('weights'); a.add_argument('src', nargs='+'); a.add_argument('--out', required=True)
    a.add_argument('--mp', type=float, default=7.9); a.add_argument('--src-scale', type=float, default=0.5); a.add_argument('--q', type=int, default=82)
    o = a.parse_args(); torch.set_num_threads(os.cpu_count() or 2); m = load(o.weights); os.makedirs(o.out, exist_ok=True)
    for f in o.src:
        dst = os.path.join(o.out, os.path.basename(f))
        if os.path.exists(dst): continue                       # resumable
        im = Image.open(f).convert('RGB'); W, H = target(*im.size, o.mp)
        src = im.resize((round(W * o.src_scale), round(H * o.src_scale)), Image.LANCZOS)
        big = run(m, src)
        if big.size != (W, H): big = big.resize((W, H), Image.LANCZOS)
        big.save(dst + '.tmp.webp', quality=o.q, method=4); os.replace(dst + '.tmp.webp', dst)
        print(os.path.basename(f), im.size, '->', big.size, flush=True)

if __name__ == '__main__':
    main()
