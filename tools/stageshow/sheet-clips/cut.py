# Turns rec-<clip>/ frames into web/media/<name>.mp4 (603 × 1311, the iPhone's 9:19.5; 30 fps, x264 veryslow CRF 35, High@4.0, faststart, no audio, as
# 1d29355 set for the hero clip) and its .webp poster (the first frame). python3 cut.py crit crit-attack
import json, os, subprocess, sys
clip, name = sys.argv[1], sys.argv[2]
d = f'/tmp/sheet-clips/rec-{clip}/'
j = json.load(open(d + 'frames.json')); fr, m = j['frames'], j['marks']
fr = [f for f in fr if m['start'] - 0.2 <= f[1] <= m['end'] + 0.05]
with open(d + 'list.txt', 'w') as o:
    for (a, t), (_, t2) in zip(fr, fr[1:] + [(None, m['end'])]):
        o.write(f"file '{a}'\nduration {max(t2 - t, 0.001):.4f}\n")
    o.write(f"file '{fr[-1][0]}'\n")
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../web/media', name)
vf = 'scale=604:1312:flags=lanczos,setsar=1,fps=30,format=yuv420p'   # even sizes for yuv420p (603 × 1311 + 1 px)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', d + 'list.txt', '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'veryslow',
                '-crf', '35', '-profile:v', 'high', '-level', '4.0', '-movflags', '+faststart', out + '.mp4'], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', out + '.mp4', '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', out + '.webp'], check=True)
print(name, len(fr), 'frames', round(m['end'] - m['start'], 1), 's')
