#!/usr/bin/env python3
# The battle map library (#662): writes web/art/maps/thumbs/<id>.webp (320 px on the long side, the picker's pictures)
# and web/art/maps/index.json (one entry per map, the picker's list) from data/art/base-maps.json (the briefs) and the
# painted maps in web/art/maps/<id>.webp (2048 px on the long side, from the art/battle-maps-webp branch).
# Size in squares: the brief's width, and the height the picture's own shape gives (round(w × px height / px width)).
# 156 of the 216 pictures came out in another shape than their brief (most "20 × 20" ones are 16:9); a door measured on
# them is one brief-width square wide, so the width is right and squares stay square. Tags (#662 B) are copied from the
# brief when it has them. Never rename an id: boards don't keep it (a picked map is an ordinary upload), but the
# picker's remembered filters and the tests do.
# Run after adding maps or changing a brief: python3 tools/art/map_library.py (tools/test/map-library.js fails when stale).
import hashlib, json, os, re, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
R = lambda p: os.path.join(ROOT, p)
GROUPS = ['classic-encounters', 'faerun', 'other-dnd-worlds', 'beyond-fantasy']   # the picker's default order
TAGS = ['size', 'world', 'env', 'inout', 'vibe', 'light']

briefs = json.load(open(R('data/art/base-maps.json'), encoding='utf-8'))['maps']
os.makedirs(R('web/art/maps/thumbs'), exist_ok=True)
out, h = [], hashlib.sha1()
for b in sorted(briefs, key=lambda b: (GROUPS.index(b['group']), b['name'].lower())):
    mid = b['id']
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,59}', mid):
        sys.exit(mid + ': not a plain id')
    src = R('web/art/maps/' + mid + '.webp')
    if not os.path.exists(src):
        sys.exit(mid + ': no picture at web/art/maps/' + mid + '.webp')
    im = Image.open(src)
    pw, ph = im.size
    w = int(b['w'])
    e = {'id': mid, 'name': b['name'], 'group': b['group'], 'setting': b.get('setting', ''), 'place': b.get('place', ''),
         'w': w, 'h': max(1, round(w * ph / pw))}
    for t in TAGS:
        if t in b:
            e[t] = b[t]
    out.append(e)
    thumb = R('web/art/maps/thumbs/' + mid + '.webp')
    if not os.path.exists(thumb) or os.path.getmtime(thumb) < os.path.getmtime(src):
        t = im.convert('RGB')
        t.thumbnail((320, 320), Image.LANCZOS)
        t.save(thumb, 'WEBP', quality=72, method=6)
    h.update(open(src, 'rb').read(65536))
extra = set(os.path.splitext(f)[0] for f in os.listdir(R('web/art/maps')) if f.endswith('.webp')) - {e['id'] for e in out}
if extra:
    sys.exit('pictures with no brief: ' + ', '.join(sorted(extra)))
h.update(json.dumps(out, sort_keys=True).encode())
idx = {'v': h.hexdigest()[:10], 'count': len(out), 'maps': out}
with open(R('web/art/maps/index.json'), 'w', encoding='utf-8') as f:
    json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    f.write('\n')
print('index.json: %d maps' % len(out))
