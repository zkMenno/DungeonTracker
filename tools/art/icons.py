# ── Monster icons (#289) ──────────────────────────────────────────────────────────────────────────────────────────────
# Builds the monster icon set, our own base art for every SRD monster (both books, data/art/base-prompts.json ids):
# one drawing per family (tools/art/families.json says which monster belongs to which family, its accent colour and
# small mark, and which part of #289 draws it). The drawings and marks live in tools/art/icon_art.py, in the style of
# tools/gen-icons.py (round strokes in currentColor + a soft accent fill in var(--ia)) on a 48 grid, drawn for tokens.
# Writes into data/art/icons/ (tools/build.js copies it to /monster-icons/):
#   <family>.svg  one file per drawn family, a single <symbol id="m">: the board <use>s it by URL, so a phone loads
#                 only the families on its board (never all of them at once), and the browser caches each one
#   marks.svg     the small marks (crown, age pips, moon…) as <symbol id="k-<mark>">, one small file
#   index.json    {v, drawn: [families], ids: {monster id: [family, accent, mark]}}: v is a hash of the set, so a
#                 changed drawing reaches phones (URLs carry ?v=)
# A monster whose family isn't drawn yet keeps #284's creature-type icon (the board falls back to it).
# Run: python3 tools/art/icons.py [--sheet out.html]   (--sheet also writes a contact sheet of the drawn families as
# round tokens at 40, 64 and 120 px, dark and light, to look at; tools/test/monster-icons.js checks the output)
import hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from icon_art import DRAW, MARKS, HEAD

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'data', 'art', 'icons')
FAM = json.load(open(os.path.join(ROOT, 'tools', 'art', 'families.json')))['families']

def main():
    os.makedirs(OUT, exist_ok=True)
    unknown = [k for k in DRAW if k not in FAM]
    if unknown: sys.exit('drawn but not in families.json: ' + ', '.join(unknown))
    h = hashlib.sha256()
    keep = set()
    for k in sorted(DRAW):
        svg = f'<svg xmlns="http://www.w3.org/2000/svg"><symbol id="m" viewBox="0 0 48 48" {HEAD}>{DRAW[k]}</symbol></svg>\n'
        open(os.path.join(OUT, k + '.svg'), 'w').write(svg); keep.add(k + '.svg'); h.update(svg.encode())
    marks = ('<svg xmlns="http://www.w3.org/2000/svg">' + ''.join(
        f'<symbol id="k-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in MARKS.items()) + '</svg>\n')
    open(os.path.join(OUT, 'marks.svg'), 'w').write(marks); keep.add('marks.svg'); h.update(marks.encode())
    ids = {}
    for f, v in FAM.items():
        for i, o in v['ids'].items(): ids[i] = [f, o.get('acc', v['acc']), o.get('mark', '')]
    body = {'drawn': sorted(DRAW), 'ids': dict(sorted(ids.items()))}
    h.update(json.dumps(body, sort_keys=True).encode())
    idx = {'v': h.hexdigest()[:10], **body}
    s = json.dumps(idx, separators=(',', ':'), ensure_ascii=False)
    s = s.replace('"ids":{', '"ids":{\n').replace('],"', '],\n"') + '\n'   # one monster a line: readable diffs
    open(os.path.join(OUT, 'index.json'), 'w').write(s); keep.add('index.json')
    for n in os.listdir(OUT):   # a family taken out of DRAW leaves no stale file behind
        if n not in keep: os.remove(os.path.join(OUT, n))
    print(len(DRAW), 'of', len(FAM), 'families drawn,', sum(1 for v in ids.values() if v[0] in DRAW), 'of', len(ids), 'monsters')
    if '--sheet' in sys.argv: sheet(sys.argv[sys.argv.index('--sheet') + 1], ids)

def sheet(path, ids):
    # every drawn family's members as tokens (the family's own look first, then each variant), dark and light
    sprite = ('<svg xmlns="http://www.w3.org/2000/svg" style="display:none">' + ''.join(
        f'<symbol id="m-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in DRAW.items()) + ''.join(
        f'<symbol id="k-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in MARKS.items()) + '</svg>')
    def tok(f, acc, mark, px, dark):
        bg, ink = ('#2A2118', '#F4E9D2') if dark else ('#F3E7CF', '#2B2118')
        mk = f'<use href="#k-{mark}"/>' if mark else ''
        return (f'<span class="tok" style="width:{px}px;height:{px}px;background:{bg};color:{ink};--ia:{acc};--tb:{bg}">'
                f'<svg viewBox="0 0 48 48" width="{round(px * .8)}" height="{round(px * .8)}"><use href="#m-{f}"/>{mk}</svg></span>')
    rows = []
    for f in sorted(DRAW, key=lambda k: (FAM[k]['part'], k)):
        mem = [(i, v) for i, v in ids.items() if v[0] == f]
        # one row per family: its plain look big and small, then each distinct accent+mark small
        seen, var = set(), []
        for i, (_, acc, mark) in mem:
            if (acc, mark) not in seen: seen.add((acc, mark)); var.append((i, acc, mark))
        base = var[0]
        cells = ''.join(tok(f, base[1], base[2], p, d) for d in (True, False) for p in (120, 64, 40))
        vs = ''.join(f'<span class="v" title="{i}">' + tok(f, a, m, 40, True) + tok(f, a, m, 40, False) + f'<small>{i}</small></span>' for i, a, m in var[1:])
        rows.append(f'<div class="row"><div class="n">{f}<small>part {FAM[f]["part"]}, {len(mem)} monsters</small></div>{cells}<div class="vs">{vs}</div></div>')
    html = f'''<!doctype html><meta charset=utf-8><title>Monster icons</title><style>body{{margin:0;padding:16px;background:#1B2430;font:14px Georgia,serif;color:#EDE3CF}}
h1{{font-size:18px;margin:0 0 4px}} p{{margin:0 0 10px;color:#B9AE98}} small{{display:block;color:#B9AE98;font-size:11px}}
.row{{display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid #33404F}} .n{{width:130px;flex:none}}
.vs{{display:flex;flex-wrap:wrap;gap:10px}} .v{{display:flex;flex-direction:column;align-items:center;gap:3px;width:96px}} .v .tok{{display:inline-grid}}
.v{{display:grid;grid-template-columns:44px 44px;justify-items:center}} .v small{{grid-column:1/3;text-align:center}}
.tok{{display:grid;place-items:center;border-radius:50%;box-shadow:0 0 0 2px #1d1712,0 0 0 3px #6B5A40;flex:none}}</style>
{sprite}<h1>Monster icons: {len(DRAW)} of {len(FAM)} families drawn</h1><p>Tokens at 120, 64 and 40 px, dark then light; then each variant at 40 px.</p>{''.join(rows)}'''
    open(path, 'w').write(html)

if __name__ == '__main__': main()
