# ── Dungeon Tracker: enemy token icons (#278) ─────────────────────────────────────────────────────────────────────
# Writes web/token-icons.svg: an SVG sprite with one <symbol id="t-<look>"> per creature type, drawn by the
# game-icons.net artists (CC BY 3.0, credited on the legal page: src/text/legal.json "credits.icons"). The board
# (web/board.js) shows one on an enemy token when the DM's enemy type has that look; players' boards get only the
# look's key from the server (server/pb_hooks/board_utils.js LOOKS), never the type itself.
# Run: python3 tools/gen-token-icons.py <a checkout of github.com/game-icons/icons>
# Each source icon is a white shape on a black square: the square is dropped and the shape filled with currentColor,
# so the token's CSS colours it. To change one: pick another file in that checkout, edit PICK, run, look at the board.
import os, re, sys
PICK = {   # look (creature type) → artist/file in the game-icons checkout
  'beast': 'lorc/wolf-head', 'undead': 'lorc/skull-crack', 'dragon': 'lorc/dragon-head', 'humanoid': 'lorc/cowled',
  'monstrosity': 'delapouite/horned-reptile', 'fiend': 'delapouite/devil-mask', 'elemental': 'lorc/tornado',
  'giant': 'delapouite/giant', 'swarm': 'lorc/bee', 'construct': 'delapouite/golem-head', 'plant': 'lorc/evil-tree',
  'fey': 'lorc/fairy', 'celestial': 'lorc/angel-wings', 'aberration': 'delapouite/brain-tentacle', 'ooze': 'delapouite/slime',
}
src = sys.argv[1] if len(sys.argv) > 1 else sys.exit('usage: python3 tools/gen-token-icons.py <game-icons checkout>')
out = ['<svg xmlns="http://www.w3.org/2000/svg" style="display:none">',
       '<!-- Enemy token icons from game-icons.net, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Written by tools/gen-token-icons.py. -->']
for look, f in PICK.items():
  svg = open(os.path.join(src, f + '.svg'), encoding='utf8').read()
  paths = [d for d in re.findall(r'<path[^>]*\sd="([^"]+)"', svg) if d.strip() != 'M0 0h512v512H0z']
  if not paths: sys.exit(f + ': no shape found')
  out.append('<symbol id="t-%s" viewBox="0 0 512 512"><!-- %s by %s --><path fill="currentColor" d="%s"/></symbol>'
             % (look, f.split('/')[1], f.split('/')[0].capitalize(), ' '.join(paths)))
out.append('</svg>')
open(os.path.join(os.path.dirname(__file__), '..', 'web', 'token-icons.svg'), 'w', encoding='utf8').write('\n'.join(out) + '\n')
print('web/token-icons.svg: %d looks' % len(PICK))
