# ── Monster icons (#289) ──────────────────────────────────────────────────────────────────────────────────────────────
# Builds the monster icon set, our own base art for every SRD monster (both books, data/art/base-prompts.json ids):
# one drawing per family (tools/art/families.json says which monster belongs to which family, its accent colour and
# small mark, and which part of #289 draws it). The drawings and marks live in tools/art/icon_art.py (part 1) and
# icon_art_2.py (parts 2–3, #319), in the style of
# tools/gen-icons.py (round strokes in currentColor + a soft accent fill in var(--ia)) on a 48 grid, drawn for tokens.
# Writes into data/art/icons/ (tools/build.js copies it to /monster-icons/):
#   <family>.svg  one file per drawn family, a single <symbol id="m">: the board <use>s it by URL, so a phone loads
#                 only the families on its board (never all of them at once), and the browser caches each one
#   marks.svg     the small marks (crown, age pips, moon…) as <symbol id="k-<mark>">, one small file
#   index.json    {v, drawn: [families], ids: {monster id: [family, accent, mark]}}: v is a hash of the set, so a
#                 changed drawing reaches phones (URLs carry ?v=)
# A monster whose family isn't drawn yet keeps #284's creature-type icon (the board falls back to it).
# Also the NPC roles (icon_art_npc.py, part 5) into data/art/icons-npc/ and the item families (icon_art_items.py) into
# data/art/icons-items/, the same shape (one file per drawing, marks.svg, index.json), for the board and inventory to use later (#331).
# Run: python3 tools/art/icons.py [--sheet out.html [--only goblin,orc]] [--grid out.html [--parts 2,3]] [--contact out.html]   (--sheet writes a contact sheet of every variant, --grid the compact one sent to Menno;
# both show the drawn families as round tokens at 40, 64 and 120 px, dark and light, to look at; tools/test/monster-icons.js checks the output)
import hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from icon_art import DRAW, MARKS, HEAD
from icon_art_2 import DRAW as DRAW_2   # parts 2–3 (#319)
from icon_art_4 import DRAW as DRAW_4, REDO   # part 4 and the redrawn weak reads (#331)
DRAW.update(DRAW_2); DRAW.update(DRAW_4); DRAW.update(REDO)
import icon_art_npc, icon_art_items   # NPC roles (part 5) and item families (#331)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'data', 'art', 'icons')
FAMS = json.load(open(os.path.join(ROOT, 'tools', 'art', 'families.json')))
FAM = FAMS['families']
OUT_NPC = os.path.join(ROOT, 'data', 'art', 'icons-npc')
OUT_ITEM = os.path.join(ROOT, 'data', 'art', 'icons-items')
ITEMS = json.load(open(os.path.join(ROOT, 'data', 'art', 'items.json')))
OLD_TACK = {'Barding': ('plate-armor', 'barding'), 'Bit and Bridle': ('saddle', 'bit-and-bridle'), 'Saddlebags': ('saddle', 'saddlebags'),
            'Feed (per day)': ('bag', 'feed')}   # (#667, item_set)
NPCS = json.load(open(os.path.join(ROOT, 'data', 'art', 'npcs.json')))

def write_set(out, draw, marks, body):
    # one <symbol id="m"> file per drawing, marks.svg and index.json ({v, drawn, ...body}), no stale files left
    os.makedirs(out, exist_ok=True)
    h, keep = hashlib.sha256(), set()
    for k in sorted(draw):
        svg = f'<svg xmlns="http://www.w3.org/2000/svg"><symbol id="m" viewBox="0 0 48 48" {HEAD}>{draw[k]}</symbol></svg>\n'
        open(os.path.join(out, k + '.svg'), 'w').write(svg); keep.add(k + '.svg'); h.update(svg.encode())
    mk = ('<svg xmlns="http://www.w3.org/2000/svg">' + ''.join(
        f'<symbol id="k-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in marks.items()) + '</svg>\n')
    open(os.path.join(out, 'marks.svg'), 'w').write(mk); keep.add('marks.svg'); h.update(mk.encode())
    body = {'drawn': sorted(draw), **body}
    h.update(json.dumps(body, sort_keys=True).encode())
    s = json.dumps({'v': h.hexdigest()[:10], **body}, separators=(',', ':'), ensure_ascii=False)
    s = s.replace('"ids":{', '"ids":{\n').replace('],"', '],\n"') + '\n'
    open(os.path.join(out, 'index.json'), 'w').write(s); keep.add('index.json')
    for n in os.listdir(out):
        if n not in keep: os.remove(os.path.join(out, n))

def npc_set():
    # part 5: every everyday role (families.json "npcs"), its accent; species and age are marks (sp-<species>, age-<age>)
    roles = FAMS['npcs']['families']
    unknown = [k for k in icon_art_npc.DRAW if k not in roles]
    if unknown: sys.exit('NPC drawn but not in families.json: ' + ', '.join(unknown))
    ids = {r: [r, v['acc'], ''] for r, v in sorted(roles.items())}
    write_set(OUT_NPC, icon_art_npc.DRAW, icon_art_npc.MARKS, {
        'species': {k: ('sp-' + k if 'sp-' + k in icon_art_npc.MARKS else '') for k in NPCS['species']},
        'ages': {k: ('age-' + k if 'age-' + k in icon_art_npc.MARKS else '') for k in NPCS['ages']}, 'ids': ids})
    # the server sends a role to players only when its drawing exists (board_utils.js npcOf, #332), as monster_drawn.js
    open(os.path.join(ROOT, 'server', 'pb_hooks', 'npc_drawn.js'), 'w').write(
        '// Generated by tools/art/icons.py (#332): the NPC role ids whose icon is drawn (data/art/icons-npc/). Don\'t edit by hand.\n'
        '// Not a hook file: server/pb_hooks/board_utils.js npcOf requires it.\nmodule.exports = ' + json.dumps(sorted(icon_art_npc.DRAW)).replace('", "', '","') + ';\n')
    return ids

def item_set():
    # every item by name: [family, accent (a potion's own colour, else the family's material), mark, rarity ring colour]
    fams = ITEMS['families']
    unknown = [k for k in icon_art_items.DRAW if k not in fams]
    if unknown: sys.exit('item drawn but not in items.json: ' + ', '.join(unknown))
    # #506: a fifth entry, the item's own painted token in web/item-art/ (items.json a) when it has one apart from its
    # family's; "unpainted" lists the families with no painting yet, and "art" hashes the paintings, so a repainted
    # token gets a new address (the tooltip's ?v=, §11 itemArtOf)
    art = os.path.join(ROOT, 'web', 'item-art')
    painted = {f[:-5] for f in os.listdir(art) if f.endswith('.webp')}
    ah = hashlib.sha256()
    for f in sorted(painted): ah.update(f.encode()); ah.update(open(os.path.join(art, f + '.webp'), 'rb').read())
    ids = {}
    for n, it in sorted(ITEMS['items'].items()):
        m = it.get('m', '')
        ids[n] = [it['f'], it.get('c') or icon_art_items.ACC.get(it['f'], '#A8865A'), ('it-' + m) if m else '', ITEMS['rarity'][it['r']]['col'] or '']
        if it.get('a') in painted: ids[n].append(it['a'])
    # #667: four tack paintings cover items the 2024 rules dropped (tools/items.py: barding is any armour, feed a
    # service; bit and bridle come with a saddle), so data/items.json hasn't them. Older D&D Beyond characters still
    # carry them, under these names: the index lists them so their tooltips show the painting.
    for n, (f, a) in OLD_TACK.items():
        if a in painted and n not in ids: ids[n] = [f, icon_art_items.ACC.get(f, '#A8865A'), '', ITEMS['rarity']['mundane']['col'] or '', a]
    write_set(OUT_ITEM, icon_art_items.DRAW, icon_art_items.MARKS, {'ids': ids, 'art': ah.hexdigest()[:10], 'unpainted': sorted(set(ITEMS['families']) - painted)})
    return ids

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
    # the server sends a monster's id to players only when its drawing exists (board_utils.js monsterOf): an undrawn
    # monster shows the type icon, so its id would tell players more than their screen does
    drawn_ids = sorted(i for i, v in ids.items() if v[0] in DRAW)
    open(os.path.join(ROOT, 'server', 'pb_hooks', 'monster_drawn.js'), 'w').write(
        '// Generated by tools/art/icons.py (#289): the SRD monster ids whose icon is drawn (data/art/icons/). Don\'t edit by hand.\n'
        '// Not a hook file: server/pb_hooks/board_utils.js monsterOf requires it.\nmodule.exports = ' + json.dumps(drawn_ids).replace('", "', '","') + ';\n')
    for n in os.listdir(OUT):   # a family taken out of DRAW leaves no stale file behind
        if n not in keep: os.remove(os.path.join(OUT, n))
    print(len(DRAW), 'of', len(FAM), 'families drawn,', sum(1 for v in ids.values() if v[0] in DRAW), 'of', len(ids), 'monsters')
    nids, iids = npc_set(), item_set()
    print(len(icon_art_npc.DRAW), 'of', len(nids), 'NPC roles drawn;', len(icon_art_items.DRAW), 'of', len(ITEMS['families']), 'item families drawn,',
          sum(1 for v in iids.values() if v[0] in icon_art_items.DRAW), 'of', len(iids), 'items')
    if '--contact' in sys.argv: contact(sys.argv[sys.argv.index('--contact') + 1], ids, nids, iids)
    if '--sheet' in sys.argv: sheet(sys.argv[sys.argv.index('--sheet') + 1], ids)
    if '--grid' in sys.argv: grid(sys.argv[sys.argv.index('--grid') + 1], ids)

def contact(path, ids, nids, iids):
    # the one sheet for #331: part 4 and the four redraws, the NPC roles with their marks, the items with rarity rings
    # and magic marks; every drawing at 120 and 40 px, dark and light
    syms = ''.join(f'<symbol id="m-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in DRAW.items())
    syms += ''.join(f'<symbol id="n-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in icon_art_npc.DRAW.items())
    syms += ''.join(f'<symbol id="i-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in icon_art_items.DRAW.items())
    allm = {**MARKS, **icon_art_npc.MARKS, **icon_art_items.MARKS}
    syms += ''.join(f'<symbol id="k-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in allm.items())
    def tok(ref, acc, marks, px, dark, ring=''):
        bg, ink = ('#2A2118', '#F4E9D2') if dark else ('#F3E7CF', '#2B2118')
        mk = ''.join(f'<use href="#k-{m}"/>' for m in marks if m)
        rs = f'0 0 0 2px #1d1712,0 0 0 {3.5 if px < 60 else 5}px {ring}' if ring else '0 0 0 2px #1d1712,0 0 0 3px #6B5A40'
        return (f'<span class="tok" style="width:{px}px;height:{px}px;background:{bg};color:{ink};--ia:{acc};--tb:{bg};box-shadow:{rs}">'
                f'<svg viewBox="0 0 48 48" width="{round(px * .8)}" height="{round(px * .8)}"><use href="#{ref}"/>{mk}</svg></span>')
    def cell(ref, acc, name, marks=(), ring=''):
        return (f'<div class="c"><div class="r">{tok(ref, acc, marks, 120, True, ring)}{tok(ref, acc, marks, 120, False, ring)}</div>'
                f'<div class="r">{tok(ref, acc, marks, 40, True, ring)}{tok(ref, acc, marks, 40, False, ring)}<b>{name}</b></div></div>')
    def strip(items):
        return '<div class="row">' + ''.join(f'<span class="d">{tok(*t, 40, True, ring)}{tok(*t, 40, False, ring)}<small>{n}</small></span>' for n, t, ring in items) + '</div>'
    first = {}
    for i, v in ids.items():
        if v[0] not in first or (first[v[0]][2] and not v[2]): first[v[0]] = v
    mon = [cell('m-' + f, first[f][1], f + (' (redrawn)' if f in REDO else '')) for f in sorted(DRAW, key=lambda k: (k not in REDO, FAM[k]['part'], k)) if FAM[f]['part'] == 4 or f in REDO]
    mvar = strip([(i, ('m-' + v[0], v[1], [v[2]]), '') for i, v in ids.items() if FAM[v[0]]['part'] == 4 and v[2]] + [('tyrannosaurus-rex', ('m-theropod', ids['tyrannosaurus-rex'][1], ['crown']), '')])
    npc = [cell('n-' + r, nids[r][1], r) for r in sorted(icon_art_npc.DRAW)]
    sp = strip([(k, ('n-innkeeper', nids['innkeeper'][1], [m]), '') for k, m in [('human', '')] + [(k, 'sp-' + k) for k in NPCS['species'] if 'sp-' + k in icon_art_npc.MARKS]]
               + [('young', ('n-innkeeper', nids['innkeeper'][1], ['age-young']), ''), ('old dwarf', ('n-innkeeper', nids['innkeeper'][1], ['age-old', 'sp-dwarf']), '')])
    plain = {}
    for n, v in iids.items():
        if v[0] not in plain or (not v[3] and plain[v[0]][1][3]): plain[v[0]] = (n, v)
    order = sorted(icon_art_items.DRAW, key=lambda k: (icon_art_items.ORDER.index(ITEMS['families'][k]['kind']) if ITEMS['families'][k]['kind'] in icon_art_items.ORDER else 99, -ITEMS['families'][k]['n'], k))
    itm = [cell('i-' + k, plain[k][1][1], f'{k} ({ITEMS["families"][k]["n"]})') for k in order]
    rar = strip([(ITEMS['rarity'][r]['n'], ('i-sword', icon_art_items.ACC['sword'], [m]), ITEMS['rarity'][r]['col'] or '')
                 for r, m in [('mundane', ''), ('common', ''), ('uncommon', 'it-plus1'), ('rare', 'it-plus2'), ('very-rare', 'it-plus3'), ('legendary', 'it-flame'), ('artifact', 'it-holy')]]
                + [(k[3:], ('i-ring', icon_art_items.ACC['ring'], [k]), ITEMS['rarity']['rare']['col']) for k in icon_art_items.MARKS if not k.startswith('it-plus')]
                + [(n.replace('Potion of ', ''), ('i-potion', v[1], [v[2]]), v[3]) for n, v in iids.items() if v[0] == 'potion'][:8])
    html = f'''<!doctype html><meta charset=utf-8><title>Icons #331</title><style>body{{margin:0;padding:16px;background:#1B2430;font:13px Georgia,serif;color:#EDE3CF;width:1880px}}
h1{{font-size:20px;margin:0 0 2px}} h2{{font-size:17px;margin:22px 0 2px}} p{{margin:0 0 10px;color:#B9AE98}} .g{{display:grid;grid-template-columns:repeat(7,1fr);gap:12px 8px}}
.c{{display:flex;flex-direction:column;gap:5px}} .r{{display:flex;gap:7px;align-items:center}} b{{font-weight:normal;margin-left:4px;font-size:12px}}
.tok{{display:grid;place-items:center;border-radius:50%;flex:none}} .row{{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 0}}
.d{{display:flex;flex-wrap:wrap;justify-content:center;gap:5px;width:100px}} small{{width:100%;text-align:center;color:#B9AE98;font-size:11px}}</style>
<svg xmlns="http://www.w3.org/2000/svg" style="display:none">{syms}</svg>
<h1>The rest of the icons (#331): all {len(DRAW)} monster families ({len(ids)} monsters), {len(icon_art_npc.DRAW)} NPC roles, {len(icon_art_items.DRAW)} of {len(ITEMS['families'])} item families</h1>
<p>Each drawing as a round token at 120 and 40 px, dark and light theme.</p>
<h2>Monsters: the four redrawn weak reads, then part 4 ({sum(1 for f in DRAW if FAM[f]['part'] == 4)} families)</h2><div class="g">{''.join(mon)}</div>{mvar}
<h2>NPC roles ({len(npc)})</h2><p>Below: the species badge (top right) and age badge (bottom left) on one role, at 40 px.</p><div class="g">{''.join(npc)}</div>{sp}
<h2>Items ({len(itm)} families, most-used first; the count is how many items share the drawing)</h2><p>Below: the rarity ring on a sword with magic marks, every magic mark on a ring, and potions in their own colours, at 40 px.</p><div class="g">{''.join(itm)}</div>{rar}'''
    open(path, 'w').write(html)

def grid(path, ids):
    # the compact one to send round: each drawn family at 120 and 40 px, dark and light, and the dragon colours at 40
    sp = ('<svg xmlns="http://www.w3.org/2000/svg" style="display:none">' + ''.join(
        f'<symbol id="m-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in DRAW.items()) + ''.join(
        f'<symbol id="k-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k, v in MARKS.items()) + '</svg>')
    def tok(f, acc, mark, px, dark):
        bg, ink = ('#2A2118', '#F4E9D2') if dark else ('#F3E7CF', '#2B2118')
        mk = f'<use href="#k-{mark}"/>' if mark else ''
        return (f'<span class="tok" style="width:{px}px;height:{px}px;background:{bg};color:{ink};--ia:{acc};--tb:{bg}">'
                f'<svg viewBox="0 0 48 48" width="{round(px * .8)}" height="{round(px * .8)}"><use href="#m-{f}"/>{mk}</svg></span>')
    cells = []
    parts = [int(x) for x in sys.argv[sys.argv.index('--parts') + 1].split(',')] if '--parts' in sys.argv else None
    for f in sorted(DRAW, key=lambda k: (FAM[k]['part'], k)):
        if parts and FAM[f]['part'] not in parts: continue
        i, (_, acc, mark) = next((i, v) for i, v in ids.items() if v[0] == f and not v[2]) if any(v[0] == f and not v[2] for v in ids.values()) else next((i, v) for i, v in ids.items() if v[0] == f)
        cells.append(f'<div class="c"><div class="big">{tok(f, acc, mark, 120, True)}{tok(f, acc, mark, 120, False)}</div>'
                     f'<div class="sm">{tok(f, acc, mark, 40, True)}{tok(f, acc, mark, 40, False)}<b>{f}</b></div></div>')
    dr = ''.join(f'<span class="d">{tok("dragon", v[1], v[2], 40, True)}<small>{i.replace("-dragon", "")}</small></span>'
                 for i, v in ids.items() if v[0] == 'dragon' and i.startswith('adult-'))
    vs = ''.join(f'<span class="d">{tok(*ids[i], 40, True)}<small>{i}</small></span>' for i in
                 ['goblin-boss', 'dire-wolf', 'swarm-of-rats', 'werewolf-wolf', 'red-dragon-wyrmling', 'young-red-dragon', 'ancient-red-dragon', 'frost-giant', 'fire-giant', 'archmage'] if ids[i][0] in DRAW)
    if parts:   # the new families' variants (their own accent or mark) instead of part 1's dragons
        dr = ''
        vs = ''.join(f'<span class="d">{tok(*v, 40, True)}{tok(*v, 40, False)}<small>{i}</small></span>' for i, v in ids.items()
                     if v[0] in DRAW and FAM[v[0]]['part'] in parts and (v[2] or v[1] != FAM[v[0]]['acc']))
    html = f'''<!doctype html><meta charset=utf-8><title>Monster icons</title><style>body{{margin:0;padding:16px;background:#1B2430;font:13px Georgia,serif;color:#EDE3CF;width:{1560 if parts else 1180}px}}
h1{{font-size:18px;margin:0 0 2px}} p{{margin:0 0 12px;color:#B9AE98}} .g{{display:grid;grid-template-columns:repeat({6 if parts else 4},1fr);gap:14px 10px}}
.c{{display:flex;flex-direction:column;gap:6px}} .big,.sm{{display:flex;gap:8px;align-items:center}} b{{font-weight:normal;margin-left:6px}}
.tok{{display:grid;place-items:center;border-radius:50%;box-shadow:0 0 0 2px #1d1712,0 0 0 3px #6B5A40;flex:none}}
.row{{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0 0}} .d{{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px;width:{100 if parts else 92}px}} .d small{{width:100%}} small{{color:#B9AE98;font-size:11px;text-align:center}}</style>
{sp}<h1>Monster icons{', parts ' + ' and '.join(map(str, parts)) + ': ' + str(len(cells)) + ' new' if parts else ''}: {len(DRAW)} families drawn, {sum(1 for v in ids.values() if v[0] in DRAW)} of {len(ids)} monsters</h1>
<p>Each family as a round token at 120 and 40 px, dark and light theme. Below: {'every variant with its own colour or mark, at 40 px, dark and light' if parts else 'the ten dragon colours (adult) and some variants with their marks, at 40 px'}.</p>
<div class="g">{''.join(cells)}</div><div class="row">{dr}</div><div class="row">{vs}</div>'''
    open(path, 'w').write(html)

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
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else None
    for f in sorted(DRAW, key=lambda k: (FAM[k]['part'], k)):
        if only and f not in only: continue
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
