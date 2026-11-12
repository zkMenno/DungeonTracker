// Makes the site's icons from the brand's d20 (brand board "Dungeon Tracker brand", Menno 9 Nov): the d20 outline,
// tilted −18°, lantern gold #E2B04A on night sea #0C141C, all its lines at every size, a thicker stroke when small.
// Writes into web/: favicon.png (96) and favicon.ico (16/32/48, PNG-in-ICO): the d20 alone on transparent, apple-touch-icon.png (180, full
// square: iOS rounds it), icon-192.png / icon-512.png (full square, the d20 inside the maskable safe zone) and
// mail-logo.png (the horizontal logo for emails, drawn at 4× the 225 × 44 it is shown at, for sharp screens, on its
// own night-sea panel so it stays readable when a mail app lightens the email). After a change: bump ?v= in
// tools/build.js, manifest.webmanifest, feedback.js (and mail_utils.js for mail-logo.png).
// Run: node tools/make-icons.js (needs Playwright's Chromium, like the tests; fonts from web/fonts).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const W = path.join(__dirname, '..', 'web');
const GOLD = '#E2B04A', SEA = '#0C141C', PARCH = '#EDE3CC';
const INNER = 'M50 4 50 25M9 27 50 25 91 27M9 27 26 66M91 27 74 66M9 73 26 66M91 73 74 66M50 96 26 66M50 96 74 66';
// the d20 at px pixels with stroke sw (on its 100-unit grid), tilted −18°
const d20 = (px, sw) => `<svg width="${px}" height="${px}" viewBox="-4 -4 108 108" style="display:block;transform:rotate(-18deg)"><g fill="none" stroke="${GOLD}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"><polygon points="50,4 91,27 91,73 50,96 9,73 9,27"/><polygon points="50,25 74,66 26,66"/><path d="${INNER}"/></g></svg>`;
// the same with the doubloon foil (Menno, 10 Nov: option A), on every icon: home screen, install,
// favicon and email logo too (Menno, 10 Nov: every logo gets the foil)
const d20f = (px, sw) => d20(px, sw).replace('<g fill="none" stroke="' + GOLD + '"', '<defs><linearGradient id="foil" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#F8DE98"/><stop offset=".42" stop-color="#E2B04A"/><stop offset=".55" stop-color="#A9781F"/><stop offset=".72" stop-color="#E2B04A"/><stop offset="1" stop-color="#F8DE98"/></linearGradient></defs><g fill="none" stroke="url(#foil)"');
// the d20 alone on a transparent square, for the browser-tab favicon (Menno, 12 Nov: the transparent logo as favicon)
const baref = (size, frac, sw) => `<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center">${d20f(Math.round(size * frac), sw)}</div>`;
const tilef = (size, frac, sw, r) => tile(size, frac, sw, r).replace(d20(Math.round(size * frac), sw), d20f(Math.round(size * frac), sw));
// a square tile: size px, the d20 at frac of it, radius r (0 = full square)
const tile = (size, frac, sw, r) => `<div style="width:${size}px;height:${size}px;background:${SEA};border-radius:${r}px;display:flex;align-items:center;justify-content:center">${d20(Math.round(size * frac), sw)}</div>`;
const fontsCss = fs.readFileSync(path.join(W, 'fonts/fonts.css'), 'utf8').replace(/url\(\/fonts\//g, 'url(file://' + W + '/fonts/');
// the email logo: the horizontal lockup with the doubloon foil (Menno, 10 Nov: the horizontal logo gets it too)
const mailLogo = () => `<div style="display:inline-flex;align-items:center;gap:14px;background:${SEA};border-radius:16px;padding:14px 22px">${d20f(60, 5)}
  <span style="font-size:42px;line-height:1;white-space:nowrap;font-family:'Alegreya SC',Georgia,serif"><span style="font-weight:700;color:${PARCH}">Dungeon</span> <span style="font-weight:500;font-style:italic;color:${GOLD};background:linear-gradient(165deg,#F8DE98 0,#EFC96F 30%,#D9A643 52%,#EFC96F 74%,#F8DE98 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;padding-right:.06em">Tracker</span></span></div>`;

// an .ico holding PNG images (every browser since 2008 reads these)
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(([size, buf], i) => { const o = 6 + 16 * i;
    head.writeUInt8(size % 256, o); head.writeUInt8(size % 256, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(buf.length, o + 8); head.writeUInt32LE(off, o + 12); off += buf.length; });
  return Buffer.concat([head, ...pngs.map(p => p[1])]);
}

(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  // pages load from a file:// address so the file:// font URLs are allowed (setContent's about:blank can't use them)
  const TMP = path.join(require('os').tmpdir(), 'dt-make-icons.html');
  const load = async (pg, html) => { fs.writeFileSync(TMP, `<!doctype html><meta charset="utf-8"><style>${fontsCss} body{margin:0;background:transparent} #t{display:inline-block}</style><div id="t">${html}</div>`);
    await pg.goto('file://' + TMP);
    await pg.evaluate(() => Promise.all([document.fonts.load('700 40px "Alegreya SC"'), document.fonts.load('italic 500 40px "Alegreya SC"')]));
    if (!(await pg.evaluate(() => document.fonts.check('700 40px "Alegreya SC"') && document.fonts.check('italic 500 40px "Alegreya SC"')))) throw new Error('Alegreya SC did not load'); };
  const shot = async html => { await p.setViewportSize({ width: 1200, height: 400 }); await load(p, html);
    return p.locator('#t > *').screenshot({ omitBackground: true }); };
  const out = (f, buf) => { fs.writeFileSync(path.join(W, f), buf); console.log('wrote web/' + f, buf.length, 'bytes'); };
  out('favicon.png', await shot(baref(96, 1, 6)));
  const small = [[16, 1.06, 9], [32, 1.04, 7.5], [48, 1.02, 6.5]];
  const icoPngs = []; for (const [s, f, sw] of small) icoPngs.push([s, await shot(baref(s, f, sw))]);
  out('favicon.ico', ico(icoPngs));
  out('apple-touch-icon.png', await shot(tilef(180, 0.66, 4.6, 0)));
  out('icon-192.png', await shot(tilef(192, 0.6, 4.6, 0)));
  out('icon-512.png', await shot(tilef(512, 0.6, 3.6, 0)));
  // the email logo at 2× (shown at half size in mails)
  const ctx = await b.newContext({ deviceScaleFactor: 2 }); const p2 = await ctx.newPage();
  await load(p2, mailLogo());
  out('mail-logo.png', await p2.locator('#t > *').screenshot({ omitBackground: true }));
  console.log('mail-logo size (css px):', await p2.locator('#t > *').evaluate(e => [e.offsetWidth, e.offsetHeight]));
  await b.close();
})();
