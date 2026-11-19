# Pilot for the monster icon set (#279 follow-up, 19 Nov 2026): 8 monsters in the app's icon style (tools/gen-icons.py:
# round strokes in currentColor + a soft accent fill in var(--ia)) on a 48 grid, drawn larger for tokens. Writes
# pilot.html (a sprite and the icons as round tokens at 40, 64 and 120 px, dark and light) next to where it runs.
# Not used by the app; the icon set job turns it into its real generator. Run: python3 tools/art/icon-pilot.py
A='style="fill:var(--ia);fill-opacity:var(--iao,.35);stroke:none"'
F='fill="currentColor" stroke="none"'
a=lambda d:f'<path {A} d="{d}"/>'; s=lambda d:f'<path d="{d}"/>'; f=lambda d:f'<path {F} d="{d}"/>'
ca=lambda x,y,r:f'<circle {A} cx="{x}" cy="{y}" r="{r}"/>'; cs=lambda x,y,r:f'<circle cx="{x}" cy="{y}" r="{r}"/>'; cf=lambda x,y,r:f'<circle {F} cx="{x}" cy="{y}" r="{r}"/>'
I={}
g='M14 20C14 13 34 13 34 20L34 30C34 37 29 41 24 41C19 41 14 37 14 30Z'
I['goblin']=a(g+'M14 22L3 15L15 28ZM34 22L45 15L33 28Z')+s(g+'M14 22L3 15L15 28M34 22L45 15L33 28M17 21.5L22 23.5M31 21.5L26 23.5M18.5 32Q24 36.5 29.5 32M21.2 33.6l.5 1.8M26.8 33.6l-.5 1.8M23 28.5L24 30L25 28.5')+cf(19.6,25.6,1.8)+cf(28.4,25.6,1.8)
k='M12 22C12 10 36 10 36 22C36 27 33 29 32 31L32 35L16 35L16 31C15 29 12 27 12 22Z'
I['skeleton']=a(k)+s(k+'M17 35V41H31V35M21 35V41M24 35V41M27 35V41')+cf(19,23,3.6)+cf(29,23,3.6)+f('M24 27L22 31H26Z')
w='M24 43L16 34L11 21L9 6L18 13L24 12L30 13L39 6L37 21L32 34Z'
I['wolf']=a(w)+s(w+'M12 10l4.5 4.5M36 10l-4.5 4.5M16 23.5L21 25M32 23.5L27 25M24 28V35M19.5 31.5L24 35L28.5 31.5')+f('M21.5 35.5Q24 33.5 26.5 35.5Q24 39 21.5 35.5Z')
o='M10 22C10 12 38 12 38 22C38 34 32 42 24 42C16 42 10 34 10 22Z'
I['owlbear']=a(o+'M13 15L9 5L19 12ZM35 15L39 5L29 12Z')+s(o+'M13 15L9 5L19 12M35 15L39 5L29 12M17 37.5l2 2 2-2M27 37.5l2 2 2-2')+ca(18,24,5.5)+ca(30,24,5.5)+cs(18,24,5.5)+cs(30,24,5.5)+cf(18,24,2.1)+cf(30,24,2.1)+a('M21.5 30L24 36L26.5 30Z')+s('M21.5 30L24 36L26.5 30Z')
d='M5 33L13 24L21 19C27 16 34 17 38 20L45 23L43 26.5L35 26.5L44 31L40 34L31 31.5C26 36 17 39 9 39Z'
I['adult-red-dragon']=a(d+'M20 19L11 5L27 16.5ZM28 17L29 5L33 17.5Z')+s(d+'M20 19L11 5L27 16.5M28 17L29 5L33 17.5M35 26.5L33 29.5M39 26.5L38 29M11 31l3 2M15 28l3 2')+cf(30.5,22,1.8)+cf(41.5,24.2,.9)
c='M8 16L24 8L40 16V34L24 42L8 34Z'
I['gelatinous-cube']=a(c)+s(c+'M8 16L24 24L40 16M24 24V42M13 29l7-7M12.5 24.5l3 3M30 27a3 3 0 1 0 6 0a3 3 0 1 0-6 0M31.5 31.5v3M34.5 31.5v3M12 35.5v4M36 36v3.5M20 39v2.5')
l='M15 21C15 13 33 13 33 21C33 25 31 27 30.5 28.5L30.5 32H17.5V28.5C17 27 15 25 15 21Z'
I['lich']=a('M14 15V7L19 11L24 5L29 11L34 7V15Z'+l)+s('M14 15V7L19 11L24 5L29 11L34 7V15ZM14 15H34'+l+'M20.5 32V36M24 32V36M27.5 32V36M17.5 36H30.5M9 45L15 34M39 45L33 34M15 34Q24 40 33 34')+cf(20,22,2.6)+cf(28,22,2.6)+ca(20,22,4.2)+ca(28,22,4.2)+f('M24 25L22.6 28H25.4Z')
t='M10 20C6 18 6 10 12 9C13 4 20 3 23 6C26 2 34 3 35 8C41 8 43 15 38 19C39 23 34 25 31 23H17C13 25 9 23 10 20Z'
I['treant']=a(t+'M18 23H30L31 44H17Z')+s(t+'M18 23L17 44M30 23L31 44M17 44L12 46M31 44L36 46M24 44v2M18 30L10 25L7 27M10 25L9 21M30 30L38 25L41 27M38 25L39 21M20 29L23 30M28 29L25 30M21 37Q24 35 27 37')
HEAD='fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'
sprite='<svg xmlns="http://www.w3.org/2000/svg" style="display:none">'+''.join(f'<symbol id="m-{k}" viewBox="0 0 48 48" {HEAD}>{v}</symbol>' for k,v in I.items())+'</svg>'
ACC={'adult-red-dragon':'#C8452F','gelatinous-cube':'#4FA88C','treant':'#5E8C3A','lich':'#7FB8D6'}
names={'goblin':'Goblin','skeleton':'Skeleton','wolf':'Wolf','owlbear':'Owlbear','adult-red-dragon':'Adult Red Dragon','gelatinous-cube':'Gelatinous Cube','lich':'Lich','treant':'Treant'}
def tok(k,px,dark):
    bg='#2A2118' if dark else '#F3E7CF'; ink='#F4E9D2' if dark else '#2B2118'
    return f'<span class="tok" style="width:{px}px;height:{px}px;background:{bg};color:{ink};--ia:{ACC.get(k,"#C99A3A")}"><svg viewBox="0 0 48 48" width="{int(px*.78)}" height="{int(px*.78)}"><use href="#m-{k}"/></svg></span>'
rows=''.join(f'<div class="row"><div class="n">{names[k]}</div>'+''.join(tok(k,p,dk) for dk in (True,False) for p in (40,64,120))+'</div>' for k in I)
html=f'''<!doctype html><meta charset=utf-8><style>body{{margin:0;padding:20px;background:#1B2430;font:15px Georgia,serif;color:#EDE3CF}}
h1{{font-size:18px;margin:0 0 4px}} p{{margin:0 0 14px;color:#B9AE98}}
.row{{display:flex;align-items:center;gap:18px;padding:8px 0;border-top:1px solid #33404F}} .n{{width:150px}}
.tok{{display:grid;place-items:center;border-radius:50%;box-shadow:0 0 0 3px #1d1712,0 0 0 4px #6B5A40}}</style>
{sprite}<h1>Monster icon pilot: 8 of 381</h1><p>Our icon style (round strokes + soft accent fill) on a 48 grid. Token sizes 40, 64 and 120 px, dark and light.</p>{rows}'''
open('pilot.html','w').write(html)
