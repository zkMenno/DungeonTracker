# Builds the Gemini gap prompts and the provider-neutral restyle pack from the art brief JSONs (read-only inputs).
import json,os,sys
S=sys.argv[2] if len(sys.argv)>2 else "/tmp/art"; O=sys.argv[1]; os.makedirs(O+"/gemini",exist_ok=True); os.makedirs(O+"/restyle",exist_ok=True)
J=lambda f: json.load(open(f'{S}/{f}'))
lib=J('lib.json'); maps=J('maps.json'); mon=J('mon.json'); td=J('tokdesc.json'); npc=J('npcs.json'); its=J('items-staging.json')
have={os.path.splitext(os.path.basename(l.strip()))[0] for l in open(f'{S}/art_items-tokens-webp.txt') if 'tokens/items/' in l}
tack=[x for x in lib['items'] if x['id'] not in have]
ISTYLE=its['style']; INEG=its['negative']; MSTYLE=maps['style']
SPELLS=[l.split('|') for l in """spiritual-weapon|Spiritual Weapon|a floating spectral mace of pale blue-white light, translucent, faint glow trails
flaming-sphere|Flaming Sphere|a rolling ball of roaring orange fire, embers spinning off it
mage-hand|Mage Hand|a ghostly translucent hand, palm open, pale green shimmer
arcane-hand|Arcane Hand|a huge clenched fist of glowing violet force, translucent
arcane-sword|Arcane Sword|a hovering longsword made of shimmering silver force, blade pointing down
arcane-eye|Arcane Eye|a small floating eye with a faint blue outline and a glinting iris
floating-disk|Floating Disk|a flat circular disk of pale blue force hovering above the ground, faint ripples
tiny-hut|Tiny Hut|a small translucent dome of shimmering force over a bedroll and campfire
secret-chest|Secret Chest|an ornate small chest with a tiny replica beside it, faint ethereal shimmer
faithful-hound|Faithful Hound|a spectral mastiff of pale light, translucent, ears pricked, sitting on guard
find-steed|Find Steed|a spectral warhorse of pale gold light, translucent, three-quarter view
find-familiar|Find Familiar|a small spectral owl of soft blue light perched on a book
unseen-servant|Unseen Servant|a floating feather duster and tray held by nothing, faint shimmer where hands would be
guardian-of-faith|Guardian of Faith|a tall spectral armoured warden with a glaive, translucent golden light
flame-blade|Flame Blade|a scimitar-shaped blade of pure fire held by a fiery hilt
produce-flame|Produce Flame|a small dancing flame cupped in an open palm, warm orange light
shillelagh|Shillelagh|a gnarled wooden club glowing with soft green nature magic, leaves sprouting
goodberry|Goodberry|a small handful of glowing red berries on a leaf
dancing-lights|Dancing Lights, Light|four floating orbs of soft golden light
continual-flame|Continual Flame|a torch with a steady cold flame that gives no smoke""".split('\n')]
HANDS={'mage-hand','arcane-hand','produce-flame'}
LAND=[('roll','a halfling rogue at a candle-lit wooden table, a phone in one hand glowing warm gold, a single twenty-sided die mid-tumble in the air beside it, clean negative space on the right'),
('rules','an elf wizard leaning over an open spellbook whose page lights up with a soft golden glow where her finger touches it, small glowing motes lifting off the page'),
('track','a still life on a tavern table: a red heart-shaped glass vial half full, three small glowing gems (two lit, one dim) and a coiled rope, lit by one lantern'),
('notes','a weathered leather journal open on a ship-deck crate, a quill, a small hand-drawn map with a dotted route, and four different hands of an adventuring party resting around it'),
('combos','a dwarf paladin whose hammer strike and a glowing golden shield spell meet in one bright flash, two arcs of light braiding together, dynamic diagonal composition'),
('dm','seen from behind a game master: a tall folding screen of dark wood, a few dice and small monster miniatures in front of it, the faces of four players softly lit on the far side of the table'),
('enemies','a pack of five goblins with crude spears charging out of a misty forest edge at dusk, each one slightly different, readable silhouettes'),
('book','a heavy bestiary open on a stone shelf, painted creature sketches on its pages (an owlbear, a wolf, a giant spider), a brass bookmark ribbon'),
('boss','a red dragon waking in a cavern full of coins, one huge eye opening, smoke curling from its nostrils, a tiny adventuring party silhouetted at the cave mouth')]
def ratio(w,h):
    r={(20,20):'1:1',(30,30):'1:1',(30,20):'3:2',(30,10):'3:1 (ask for 21:9, crop the sides to 3:1)'}; return r[(w,h)]
def noline(neg): return 'Avoid: '+neg+'.'
# ---------- Gemini files ----------
def gem(fn,title,intro,blocks):
    t=[f'# {title}','',intro,'']
    for hid,out,prompt in blocks: t+= [f'### {hid}  →  `{out}`','```',prompt,'```','']
    open(f'{O}/gemini/{fn}','w').write('\n'.join(t))
gem('1-tack-and-vehicles.md','Tack and vehicles: 16 item tokens',
 'Branch `art/items-tokens-webp`, same format as the other items: 256 × 256 WebP, ~11 KB, round token, dark rim, background removed. Cargo sled is already done.',
 [(x['id'],f"data/art/tokens/items/{x['id']}.webp",f"{x['desc']}. {ISTYLE}. {noline(INEG)}") for x in tack])
gem('2-spell-tokens.md','Spell tokens: 20 conjured things for spell tooltips',
 'Brief: `claude/spell-art-briefs.md`. Branch `art/spell-tokens-webp`, same format as item tokens. 🟡 Check each spell name is in the SRD 5.2 before you generate it.',
 [(i,f"data/art/tokens/spells/{i}.webp",f"{d}. {ISTYLE}. {noline(INEG.replace(', hands, people','') if i in HANDS else INEG)}") for i,n,d in SPELLS])
roles=npc['roles']
gem('3-npc-tokens.md','NPC role tokens: 41 townsfolk for the board and DM screen',
 'These exist only as SVG icons today (`data/art/icons-npc/`). Painted tokens in the monster style, so a DM can drop the innkeeper or the town guard captain on a map. Branch `art/npc-tokens-webp`, path `data/art/tokens/npcs/<id>.webp`, 256 × 256 WebP, background removed. Adult human by default; a builder job wires them in later.',
 [(r['i'],f"data/art/tokens/npcs/{r['i']}.webp",f"{r['desc']}. {npc['style']}. {noline(npc['negative'])}") for r in roles])
order=['classic-encounters','faerun','other-dnd-worlds','beyond-fantasy']
mp=sorted(maps['maps'],key=lambda x: order.index(x['group']))
mapintro=('Branch `art/battle-maps-webp`, path `data/art/maps/<id>.webp`. Highest resolution Gemini offers (2K if your plan has it), aspect as given, '
 'then crop exactly to the ratio so squares line up (20 × 20 squares = 1:1). Save WebP quality ~85, long side 2048 px. No grid lines: the app draws its own. '
 'Reuse your first good map as a style reference for the rest.')
cl=[x for x in mp if x['group']=='classic-encounters']; rest=[x for x in mp if x['group']!='classic-encounters']
mb=lambda x:(f"{x['id']} ({x['w']} × {x['h']} squares, aspect {ratio(x['w'],x['h'])})",f"data/art/maps/{x['id']}.webp",f"Battle map, {x['w']} × {x['h']} squares: {x['desc']}. {MSTYLE}.")
gem('4-maps-classic-40.md','Battle maps, part 1: the 40 classic encounters (do these first)',mapintro,[mb(x) for x in cl])
gem('5-maps-rest-176.md','Battle maps, part 2: the other 176 (Faerûn, other worlds, beyond fantasy)',mapintro+' Setting names are app labels only: the prompts name no setting or franchise.',[mb(x) for x in rest])
# ---------- restyle pack ----------
FRAME={
 'token':'one subject centred inside a round token with a dark rim, three-quarter view from slightly above, plain flat light-grey background (#D9D9D9) outside the circle',
 'prop':'seen straight down from directly above (orthographic), the object alone on a plain flat light-grey background (#D9D9D9), no rim, no floor',
 'effect':'seen straight down, semi-transparent where it says translucent, soft edges, on a plain flat dark-grey background (#303030)',
 'terrain':'seamless tileable floor texture seen straight down, even light, no vignette, edges tile without seams, covers 4 × 4 squares',
 'map':MSTYLE.split(', painted fantasy style')[0]+', clear walkable floor versus walls and obstacles, 1 square = 1.5 m, no grid lines, no people or creatures, the playable area follows the natural shape of the place and the outside is filled with what would really be there',
 'scene':'4:3 landscape illustration, one clear subject'}
NEG='text, letters, numbers, writing, watermark, signature, logo, UI, photo, 3D render, blurry, cropped subject'
rows=[]
def add(set_,id_,kind,subject,size,out,neg_extra=''):
    rows.append({'set':set_,'id':id_,'kind':kind,'subject':subject,'size':size,'out':out,'negative':NEG+(', '+neg_extra if neg_extra else '')})
T=td['tokens']; T=dict(T) if isinstance(T,list) else T
for p in mon['prompts']: add('monsters',p['i'],'token',f"{p['n']}: {T.get(p['i'],{}).get('desc',p['desc'])}",'1024x1024',f"tokens/enemies/{p['i']}.webp",'more than one creature, cut-off limbs')
for r in roles: add('npcs',r['i'],'token',r['desc'],'1024x1024',f"tokens/npcs/{r['i']}.webp",'more than one person')
for x in lib['items']: add('items',x['id'],'token',x['desc'],'1024x1024',f"tokens/items/{x['id']}.webp",'more than one item, hands, people')
for i,n,d in SPELLS: add('spells',i,'token',d,'1024x1024',f"tokens/spells/{i}.webp",'' if i in HANDS else 'hands, people')
for x in lib['props']: add('props',x['id'],'prop',f"{x['desc']}, filling a footprint of {x['w']} × {x['h']} squares",'1024x1024' if x['w']==x['h'] else f"{x['w']}:{x['h']}",f"tokens/props/{x['id']}.webp",'people, creatures')
for x in lib['effects']: add('effects',x['id'],'effect',f"{x['desc']}, filling {x['w']} × {x['h']} squares",'1024x1024' if x['w']==x['h'] else f"{x['w']}:{x['h']}",f"tokens/effects/{x['id']}.webp",'people, creatures')
for x in lib['terrain']: add('terrain',x['id'],'terrain',x['desc'],'1024x1024',f"tokens/terrain/{x['id']}.webp",'people, creatures, objects')
for x in mp: add('maps',x['id'],'map',f"{x['w']} × {x['h']} squares: {x['desc']}",f"{x['w']}:{x['h']}",f"maps/{x['id']}.webp",'people, creatures, tokens, grid lines, compass, border, labels')
for s,d in LAND: add('landing',s,'scene',d,'4:3',f"landing/{s}.webp",'')
with open(f'{O}/restyle/briefs.jsonl','w') as f:
    for r in rows: f.write(json.dumps(r,ensure_ascii=False)+'\n')
PILOT=[('monsters',i) for i in ['goblin','skeleton','owlbear','adult-red-dragon','gelatinous-cube','lich','wraith','treant']]+[('npcs','innkeeper'),('npcs','blacksmith'),('items','longsword'),('items','healing-potion'),('items','spellbook'),('spells','flaming-sphere'),('props','bar-counter'),('effects','fx-fire-circle'),('terrain','tile-flagstone'),('maps','tavern-generic'),('maps','cave-generic'),('maps','forest-road')]
ids={(r['set'],r['id']) for r in rows}; pil=[p for p in PILOT if p in ids]; miss=[p for p in PILOT if p not in ids]
with open(f'{O}/restyle/pilot.jsonl','w') as f:
    for r in rows:
        if (r['set'],r['id']) in pil: f.write(json.dumps(r,ensure_ascii=False)+'\n')
json.dump({'frame':FRAME},open(f'{O}/restyle/frames.json','w'),indent=1,ensure_ascii=False)
import collections; print(collections.Counter(r['set'] for r in rows), len(rows), 'pilot',len(pil),'missing pilot ids',miss, 'tack',len(tack))
