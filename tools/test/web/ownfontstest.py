# Test: the web app loads three.js and its fonts from its own server, never from cdnjs or Google Fonts (#381, DTE-SEC-002
# and DTE-PRIV-001 of the Gemini review, Menno 26 Nov: no visitor's browser contacts Google, and no script comes from a
# server we don't run). Pins, on the built web app (dist/web, tools/build.js) and the local server:
#   • no web page and no engine file names fonts.googleapis.com, fonts.gstatic.com or cdnjs.cloudflare.com as an
#     address; every page with the shared head links /fonts/fonts.css, and the engine loads /three.min.js;
#   • the server sends every font file fonts.css names, with Access-Control-Allow-Origin, and three.min.js: the
#     claude.ai sheets made before #397 (retired 27 Nov 2026, still opened by their players, no longer updated) load
#     both from https://dungeontracker.com, and a browser uses a font from another site only when it says it may.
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
web = sorted(glob.glob(os.path.join(ROOT, 'dist', 'web', '*.html')) + glob.glob(os.path.join(ROOT, 'dist', 'web', 'engine', '*.js')))
check('(set-up: the built web pages are there)', web, len(web))
bad = [os.path.basename(f) for f in web if OUTSIDE.search(open(f, encoding='utf8').read())]
check('no web page or engine file loads from Google Fonts or cdnjs', not bad, bad)
heads = [f for f in web if f.endswith('.html') and '<meta name="apple-mobile-web-app-title"' in open(f, encoding='utf8').read()]
nolink = [os.path.basename(f) for f in heads if not re.search(r'<link rel="stylesheet" href="/fonts/fonts\.css(\?v=[0-9a-f]+)?">', open(f, encoding='utf8').read())]
check('…each page with the shared head links our own /fonts/fonts.css', heads and not nolink, [len(heads), nolink])
main = open(os.path.join(ROOT, 'dist', 'web', 'engine', 'main.js'), encoding='utf8').read()
check('…and the engine loads our own /three.min.js', '"/three.min.js"' in main and 'dungeontracker.com/three.min.js' not in main)

s, h, css = get('/fonts/fonts.css')
files = sorted(set(re.findall(rb'url\((/fonts/[^)]+\.woff2)\)', css)))
check('fonts.css is served and names font files', s == 200 and len(files) > 20, [s, len(files)])
missing = []
for f in files:
    s, h, body = get(f.decode())
    if s != 200 or h.get('Access-Control-Allow-Origin') != '*' or body[:4] != b'wOF2': missing.append([f.decode(), s, h.get('Access-Control-Allow-Origin')])
check('…every font file comes, as woff2, with Access-Control-Allow-Origin: * (the claude.ai sheets made before #397 load it from here)', not missing, missing[:5])
s, h, body = get('/three.min.js')
check('three.min.js is served (r128, the one the sheets were made for)', s == 200 and b'"128"' in body, s)
print('ownfontstest ' + ('OK' if ok else 'FAILED')); sys.exit(0 if ok else 1)
