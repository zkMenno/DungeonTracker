# Builds one loop from stepped frames (frame 0 to the second start of the script) and lays the app's real 3D dice over
# it at the throw marks. usage: python3 compose2.py <frames dir> <first mark> <out.mp4> [<mark>=<dice dir> ...]
import json, subprocess, sys
d, first, out = sys.argv[1], sys.argv[2], sys.argv[3]
m = json.load(open(d + '.json'))
at = lambda n, k=0: [f for a, f in m if a == n][k]
P = at(first, 1) - at(first, 0)
inputs = ['-framerate', '30', '-start_number', '0', '-i', d + '/%04d.png']
fl = ['[0:v]trim=end_frame=%d,setpts=PTS-STARTPTS[v0]' % P]; cur = 'v0'
for i, a in enumerate(sys.argv[4:]):
    mk, dd = a.split('='); t = at(mk) / 30
    inputs += ['-framerate', '30', '-i', dd + '/%03d.png']
    fl.append(f'[{i+1}:v]tpad=stop_mode=clone:stop_duration=2,trim=duration=1.45,setpts=PTS-STARTPTS+{t:.4f}/TB,format=rgba[d{i}]')
    fl.append(f"[{cur}][d{i}]overlay=0:0:eof_action=pass:enable='between(t,{t:.4f},{t+1.45:.4f})'[v{i+1}]"); cur = f'v{i+1}'
fl.append(f'[{cur}]format=yuv420p[o]')
subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(fl), '-map', '[o]', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-profile:v', 'high', '-movflags', '+faststart', '-an', out], check=True)
print(out, 'loop', P / 30, 's')
