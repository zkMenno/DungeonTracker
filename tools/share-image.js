// Makes web/media/share.png, the 1200 × 630 picture link previews show (og:image, see share() in tools/build.js):
// the front page's look (navy, brass glow, a faint d20), the stacked logo + benefit headline on the left, and a real
// phone sheet screenshot (/media/help/sheet.webp) flanked by party characters on the right. Run it again after changing
// the headline, sheet screenshot or party art:
//   node tools/share-image.js            (needs playwright + Chromium: $CHROMIUM, default /opt/pw-browsers/chromium)
// The page is drawn in a browser from the repo's own files: requests to http://share.local/ are answered from web/
// (fonts, sheet screenshot, party pictures), so nothing is fetched from the network. The screenshot is saved as a PNG
// of 256 colours when Python's Pillow is there (about a third of the size, no visible difference on this art), else as it is.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'web', 'media', 'share.png');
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
    radial-gradient(ellipse 54% 72% at 75% 52%,rgba(226,176,74,.25),transparent 72%),
    radial-gradient(ellipse 52% 50% at 8% 6%,rgba(114,180,207,.16),transparent 70%),#0C141C}
  .big{position:absolute;width:480px;height:480px;left:-110px;bottom:-150px;color:#E2B04A;opacity:.07;transform:rotate(-14deg)}
  .left{position:absolute;left:52px;top:0;bottom:24px;width:470px;display:flex;flex-direction:column;justify-content:center;gap:22px;z-index:4}
  .brand{display:flex;align-items:center;gap:18px;font-family:"Alegreya SC",serif;font-size:56px}
  .brand svg{width:98px;height:98px;color:#E2B04A;transform:rotate(-18deg);flex:none}
  .wm{display:flex;flex-direction:column;align-items:flex-end;line-height:.92;white-space:nowrap}
  .wm b{font-weight:700;color:#EDE3CC} .wm i{font-weight:500;color:#E2B04A;background:linear-gradient(165deg,#F8DE98 0,#EFC96F 30%,#D9A643 52%,#EFC96F 74%,#F8DE98 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;padding-right:.08em}
  h1{margin:6px 0 0;font-family:"Alegreya",serif;font-style:italic;font-weight:500;font-size:46px;line-height:1.12;color:#F5EBD6;text-wrap:balance}
  .sub{margin:0;font-family:"Alegreya",serif;font-size:25px;line-height:1.34;color:#CFC0A2;max-width:390px}
  .right{position:absolute;right:0;top:0;bottom:0;width:680px}
  .phone{position:absolute;right:186px;top:38px;width:278px;height:556px;border-radius:32px;padding:7px;box-sizing:border-box;z-index:3;
    background:#192431;border:2px solid rgba(226,176,74,.48);
    box-shadow:0 28px 65px rgba(0,0,0,.75),inset 0 1px 0 rgba(248,222,152,.3)}
  .screen{width:100%;height:100%;border-radius:25px;overflow:hidden;background:#0C141C;position:relative}
  .screen img{display:block;width:100%;height:100%;object-fit:cover;object-position:top center}
  .pc{position:absolute;bottom:-12px;display:block;-webkit-mask-image:linear-gradient(#000 76%,transparent 100%);filter:drop-shadow(0 14px 28px rgba(0,0,0,.65))}
  .pc-b{height:400px;right:378px;z-index:2}
  .pc-p{height:385px;right:-16px;z-index:2}
</style></head><body>
  <div class="big">${D20}</div>
  <div class="left">
    <div class="brand">${D20F}<span class="wm"><b>${esc(common.pages.brand.split(' ')[0])}</b><i>${esc(common.pages.brand.split(' ').slice(1).join(' '))}</i></span></div>
    <h1>Improved UX for your D&amp;D Beyond character.</h1>
    <p class="sub">One-tap rolls, rules explained, and a table map. Free and open-source.</p>
  </div>
  <div class="right">
    <img class="pc pc-b" src="/media/party/barbarian.webp">
    <div class="phone"><div class="screen"><img src="/media/help/sheet.webp"></div></div>
    <img class="pc pc-p" src="/media/party/pirate.webp">
  </div>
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
  // full-colour RGB PNG (no 256-colour quantization, which washes out the sheet's green HP badge), stripped + optimized
  try { execFileSync('python3', ['-I', '-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[1],optimize=True,compress_level=9)', OUT]); }
  catch (_) { console.warn('(Pillow not found: the picture stays as Chromium saved it)'); }
  console.log('wrote', path.relative(ROOT, OUT), Math.round(fs.statSync(OUT).size / 1024) + ' KB');
})();
