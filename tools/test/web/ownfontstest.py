# Test: the claude.ai sheets load three.js and their fonts from dungeontracker.com, never from cdnjs or Google Fonts
# (#381, DTE-SEC-002 and DTE-PRIV-001 of the Gemini review, Menno 26 Nov: no visitor's browser contacts Google, and
# no script comes from a server we don't run). Pins, on the built sheets (dist/claude, tools/build.js) and the local
# server:
#   • no built claude.ai sheet, no web page and no engine file names fonts.googleapis.com, fonts.gstatic.com or
#     cdnjs.cloudflare.com as an address;
#   • each sheet links https://dungeontracker.com/fonts/fonts.css and loads https://dungeontracker.com/three.min.js;
#   • the server sends every font file fonts.css names, with Access-Control-Allow-Origin (a browser uses a font from
#     another site only then), and three.min.js.
# Run after a build: python3 tools/test/web/ownfontstest.py [server URL] (default http://127.0.0.1:8090), or via
# bash tools/verify.sh ownfontstest.
import glob, os, re, sys, urllib.request, urllib.error
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8090'
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..')
ok = True
def check(name, cond, got=None):
    global ok
    ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or got is None else '  → ' + str(got)[:300]))
def get(path):
    try:
        with urllib.request.urlopen(B + path, timeout=30) as f: return f.status, dict(f.headers), f.read()
    except urllib.error.HTTPError as e: return e.code, dict(e.headers), e.read()

OUTSIDE = re.compile(r'https?://(?:fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)')
sheets = sorted(glob.glob(os.path.join(ROOT, 'dist', 'claude', '*.html')))
web = sorted(glob.glob(os.path.join(ROOT, 'dist', 'web', '*.html')) + glob.glob(os.path.join(ROOT, 'dist', 'web', 'engine', '*.js')))
check('(set-up: built claude.ai sheets and web pages are there)', sheets and web, [len(sheets), len(web)])
bad = [os.path.basename(f) for f in sheets + web if OUTSIDE.search(open(f, encoding='utf8').read())]
check('no claude.ai sheet, web page or engine file loads from Google Fonts or cdnjs', not bad, bad)
nolink = [os.path.basename(f) for f in sheets if 'href="https://dungeontracker.com/fonts/fonts.css"' not in open(f, encoding='utf8').read()]
check('…each claude.ai sheet links our fonts.css', not nolink, nolink)
nothree = [os.path.basename(f) for f in sheets if "'https://dungeontracker.com/three.min.js'" not in open(f, encoding='utf8').read()]
check('…and loads our three.min.js', not nothree, nothree)

s, h, css = get('/fonts/fonts.css')
files = sorted(set(re.findall(rb'url\((/fonts/[^)]+\.woff2)\)', css)))
check('fonts.css is served and names font files', s == 200 and len(files) > 20, [s, len(files)])
missing = []
for f in files:
    s, h, body = get(f.decode())
    if s != 200 or h.get('Access-Control-Allow-Origin') != '*' or body[:4] != b'wOF2': missing.append([f.decode(), s, h.get('Access-Control-Allow-Origin')])
check('…every font file comes, as woff2, with Access-Control-Allow-Origin: * (so a claude.ai sheet may use it)', not missing, missing[:5])
s, h, body = get('/three.min.js')
check('three.min.js is served (r128, the one the sheets were made for)', s == 200 and b'"128"' in body, s)
print('ownfontstest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
