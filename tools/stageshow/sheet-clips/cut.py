# Turns rec-<clip>/ frames (804 × 1748, lib.js) into the landing's web clips and a full-size master (Menno, 9 Dec):
#   web/media/<name>.webm  540 × 1174, VP9: what browsers that play WebM get
#   web/media/<name>.mp4   540 × 1174, H.264 High@4.0, faststart: the fallback for browsers without WebM
#   web/media/<name>.webp  the poster (first frame)
#   /tmp/sheet-clips/<name>-full.mp4  804 × 1748, H.264 CRF 16: the master for the Demos folder (not in the repo)
# All 30 fps, no audio, frames kept at their real timing.   python3 cut.py crit crit-attack
import json, os, subprocess, sys
clip, name = sys.argv[1], sys.argv[2]
d = f'/tmp/sheet-clips/rec-{clip}/'
j = json.load(open(d + 'frames.json')); fr, m = j['frames'], j['marks']
fr = [f for f in fr if m['start'] <= f[1] <= m['end']]
with open(d + 'list.txt', 'w') as o:
    for (a, t), (_, t2) in zip(fr, fr[1:] + [(None, m['end'])]):
        o.write(f"file '{a}'\nduration {max(t2 - t, 0.001):.4f}\n")
    o.write(f"file '{fr[-1][0]}'\n")
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../web/media', name)
src = ['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', d + 'list.txt', '-an']
web = 'scale=540:1174:flags=lanczos,setsar=1,fps=30,format=yuv420p'
run = lambda *a: subprocess.run([*a], check=True)
# VP9 constant quality 50: text and dice stay sharp (compared against CRF 42/46 and the H.264 at the same size); two-pass
# and denoising came out larger here, AV1 too (and fewer phones decode it)
run(*src, '-vf', web, '-c:v', 'libvpx-vp9', '-crf', '50', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '1', '-g', '150', out + '.webm')
run(*src, '-vf', web, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '34', '-profile:v', 'high', '-level', '4.0', '-movflags', '+faststart', out + '.mp4')
run('ffmpeg', '-v', 'error', '-y', '-i', out + '.mp4', '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', out + '.webp')
run(*src, '-vf', 'scale=804:1748:flags=lanczos,setsar=1,fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16',
    '-profile:v', 'high', '-movflags', '+faststart', f'/tmp/sheet-clips/{name}-full.mp4')
sz = lambda p: f'{os.path.getsize(p) // 1024} KB'
print(name, len(fr), 'frames', round(m['end'] - m['start'], 1), 's:', 'webm', sz(out + '.webm'), 'mp4', sz(out + '.mp4'), 'full', sz(f'/tmp/sheet-clips/{name}-full.mp4'))
