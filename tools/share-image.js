// Makes web/media/share.png, the 1200 × 630 picture link previews show (og:image, see share() in tools/build.js):
// the front page's look (navy, brass glow, a faint d20), the stacked logo (brand board, Menno 9 Nov), the tagline
// (landing.hero.title, Alegreya italic) and the
// five party characters from web/media/party. Run it again after changing the headline or the party art:
//   node tools/share-image.js            (needs playwright + Chromium: $CHROMIUM, default /opt/pw-browsers/chromium)
// The page is drawn in a browser from the repo's own files: requests to http://share.local/ are answered from web/
// (fonts, party pictures), so nothing is fetched from the network. The screenshot is saved as a PNG of 256 colours
// when Python's Pillow is there (about a third of the size, no visible difference on this art), else as it is.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'web', 'media', 'share.png');
const text = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'text', 'landing.json'), 'utf8'));
const common = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'text', 'common.json'), 'utf8'));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// the d20 outline of src/landing.html (#d20)
const D20 = '<svg viewBox="0 0 100 100"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"><polygon points="50,4 91,27 91,73 50,96 9,73 9,27"/>'
  + '<polygon points="50,25 74,66 26,66"/><path d="M50 4 50 25M9 27 50 25 91 27M9 27 26 66M91 27 74 66M9 73 26 66M91 73 74 66M50 96 26 66M50 96 74 66"/></g></svg>';
// the logo's d20 with the doubloon foil (Menno, 10 Nov: option A), for the big logo only (the faint background d20 stays flat)
const D20F = D20.replace('<svg viewBox="0 0 100 100">', '<svg viewBox="0 0 100 100"><defs><linearGradient id="foil" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#F8DE98"/><stop offset=".42" stop-color="#E2B04A"/><stop offset=".55" stop-color="#A9781F"/><stop offset=".72" stop-color="#E2B04A"/><stop offset="1" stop-color="#F8DE98"/></linearGradient></defs>').replace('stroke="currentColor"', 'stroke="url(#foil)"');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/fonts/fonts.css"><style>
  html,body{margin:0;width:1200px;height:630px;overflow:hidden}
  body{position:relative;font-family:"Alegreya",serif;color:#EDE3CC;background:
    radial-gradient(ellipse 70% 60% at 80% 10%,rgba(226,176,74,.22),transparent 70%),
    radial-gradient(ellipse 60% 50% at 5% 0%,rgba(114,180,207,.16),transparent 70%),#0C141C}
  .big{position:absolute;width:520px;height:520px;right:-110px;top:-150px;color:#E2B04A;opacity:.09;transform:rotate(-12deg)}
  .top{position:absolute;left:0;right:0;top:44px;display:grid;justify-items:center;gap:18px;text-align:center}
  .brand{display:flex;align-items:center;gap:22px;font-family:"Alegreya SC",serif;font-size:64px}
  .brand svg{width:118px;height:118px;color:#E2B04A;transform:rotate(-18deg)}
  .wm{display:flex;flex-direction:column;align-items:flex-end;line-height:.92;white-space:nowrap}
  .wm b{font-weight:700;color:#EDE3CC} .wm i{font-weight:500;color:#E2B04A;background:linear-gradient(165deg,#F8DE98 0,#E2B04A 42%,#A9781F 55%,#E2B04A 72%,#F8DE98 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;padding-right:.08em}
  h1{margin:0;width:1000px;font-family:"Alegreya",serif;font-style:italic;font-weight:500;font-size:44px;line-height:1.15;color:#CFC0A2;text-wrap:balance}
  .party{position:absolute;left:0;right:0;bottom:-4px;height:330px;display:flex;justify-content:center;align-items:flex-end}
  .party img{display:block;margin:0 -30px;-webkit-mask-image:linear-gradient(#000 70%,transparent 100%)}
  .party .b{height:330px;position:relative;z-index:3} .party .p,.party .d{height:300px;position:relative;z-index:2} .party .w{height:286px} .party .r{height:272px}
</style></head><body>
  <div class="big">${D20}</div>
  <div class="top"><div class="brand">${D20F}<span class="wm"><b>${esc(common.pages.brand.split(' ')[0])}</b><i>${esc(common.pages.brand.split(' ').slice(1).join(' '))}</i></span></div><h1>${esc(text.hero.title)}</h1></div>
  <div class="party"><img class="w" src="/media/party/wizard.webp"><img class="d" src="/media/party/bard.webp"><img class="b" src="/media/party/barbarian.webp"><img class="p" src="/media/party/pirate.webp"><img class="r" src="/media/party/ranger.webp"></div>
</body></html>`;
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  // http://share.local/ → the page above, everything else from web/
  await page.route('http://share.local/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: PAGE });
    const f = path.join(ROOT, 'web', path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
    return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://share.local/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: OUT });
  await browser.close();
  // 256 colours (Pillow), if it's there
  try { execFileSync('python3', ['-I', '-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGB");im.quantize(256,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.FLOYDSTEINBERG).save(sys.argv[1],optimize=True)', OUT]); }
  catch (_) { console.warn('(Pillow not found: the picture stays full colour)'); }
  console.log('wrote', path.relative(ROOT, OUT), Math.round(fs.statSync(OUT).size / 1024) + ' KB');
})();
