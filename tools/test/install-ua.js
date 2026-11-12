// "Add to home screen" picks its steps by browser (#98): installWhich() in web/sw-register.js reads the user agent
// (plus navigator.brave and the touch-point count), and web/feedback.js shows that browser's note and steps. This feeds
// it real user-agent strings for every common browser and checks the pick, then checks that every pick has its texts
// in src/text/common.json and that the "opens without the address bar" promise only goes where it's true.
// No browser and no build needed. Run: node tools/test/install-ua.js, or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
let fail = 0; const check = (n, c, d) => { if (!c) fail = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

const src = R('web/sw-register.js'), m = src.match(/\/\/ <install-which>\n([\s\S]*?)\/\/ <\/install-which>/);
check('installWhich sits between its markers in web/sw-register.js', !!m);
const installWhich = new Function(m[1] + '\nreturn installWhich;')();

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  iphoneSafari26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.7390.96 Mobile/15E148 Safari/604.1',
  iphoneEdge: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/141.3537.71 Mobile/15E148 Safari/605.1.15',
  iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/144.0 Mobile/15E148 Safari/605.1.15',
  iphoneChromeOld: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/112.0.5615.46 Mobile/15E148 Safari/604.1',
  androidChrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  androidEdge: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 EdgA/141.0.3537.71',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0',
  androidOpera: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 OPR/91.0.4516.77',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
  macSafari16: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.3537.71',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:144.0) Gecko/20100101 Firefox/144.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0',
};
const cases = [
  ['Safari on iPhone', UA.iphoneSafari, {}, 'ios'],
  ['Safari 26 on iPhone', UA.iphoneSafari26, {}, 'ios'],
  ['Safari on iPad (asks for the desktop site, has touch)', UA.ipadDesktop, { touch: 5 }, 'ios'],
  ['Chrome on iPhone (Share in the address bar)', UA.iphoneChrome, {}, 'iosChrome'],
  ['Edge on iPhone', UA.iphoneEdge, {}, 'iosOther'],
  ['Firefox on iPhone', UA.iphoneFirefox, {}, 'iosOther'],
  ['Chrome on iOS 16.3 (before third-party Add to Home Screen)', UA.iphoneChromeOld, {}, 'iosOld'],
  ['Brave on iPhone (Safari\'s user agent + navigator.brave)', UA.iphoneSafari, { brave: true }, 'iosBrave'],
  ['Chrome on Android', UA.androidChrome, {}, 'androidChrome'],
  ['Edge on Android', UA.androidEdge, {}, 'androidEdge'],
  ['Samsung Internet', UA.samsung, {}, 'samsung'],
  ['Firefox on Android', UA.androidFirefox, {}, 'androidFirefox'],
  ['Brave on Android (Chrome\'s user agent + navigator.brave)', UA.androidChrome, { brave: true }, 'androidBrave'],
  ['Opera on Android: the general Android steps', UA.androidOpera, {}, 'android'],
  ['an app\'s built-in browser on Android: the general steps', UA.androidWebView, {}, 'android'],
  ['Safari 18 on a Mac (Add to Dock)', UA.macSafari, { touch: 0 }, 'macSafari'],
  ['Safari 16 on a Mac (no Add to Dock): the general steps', UA.macSafari16, { touch: 0 }, 'desktop'],
  ['Chrome on a Mac', UA.macChrome, {}, 'desktop'],
  ['Edge on Windows', UA.winEdge, {}, 'desktop'],
  ['Firefox on Windows', UA.winFirefox, {}, 'desktopFirefox'],
  ['Firefox on Linux', UA.linuxFirefox, {}, 'desktopFirefox'],
];
for (const [name, ua, o, want] of cases) { const got = installWhich(ua, o); check(name + ' → ' + want, got === want, got); }

// every pick has its texts, and the address-bar promise only where it holds
const fb = R('web/feedback.js'), texts = JSON.parse(R('src/text/common.json')).install;
const T = fb.match(/const T = \{[\s\S]*?\};/)[0], only = new RegExp(fb.match(/const ONLY_SHORTCUT = \/(.*?)\/;/)[1]);
const kinds = [...new Set(cases.map(c => c[3]))];
for (const k of kinds) {
  const row = T.match(new RegExp('\\n\\s+' + k + ': (\\[.*?\\]\\])'));
  const keys = row ? [...row[1].matchAll(/common\.install\.(\w+)/g)].map(x => x[1]) : [];
  check(k + ': has a row of steps, every text exists', row && keys.length && keys.every(x => texts[x]), { row: !!row, missing: keys.filter(x => !texts[x]) });
}
for (const k of ['iosBrave', 'iosOld', 'desktopFirefox', 'android']) check(k + ': no "opens without the address bar" promise', only.test(k));
for (const k of ['ios', 'iosChrome', 'androidChrome', 'androidBrave', 'samsung', 'androidFirefox', 'macSafari', 'desktop']) check(k + ': promises the app window', !only.test(k));
check('the intro itself no longer promises "full screen"', !/full screen/i.test(texts.text + texts.textApp), texts.text);
check('Brave on Android is Chromium: Chrome\'s steps, no warning note', /androidBrave: \['', \['\{\{common\.install\.chrome1\}\}', '\{\{common\.install\.chrome2\}\}'\]\]/.test(T));
check('the browser\'s own install box opens first, Brave included', /if \(window\.installEvt\) \{/.test(fb));
const MAN = R('web/manifest.webmanifest');
check('manifest keeps display: standalone (the clock stays visible during a session)', /"display": "standalone"/.test(MAN));
check('manifest has id and scope (Chrome, Edge and Samsung Internet recognise the installed app across updates)', /"id": "\/"/.test(MAN) && /"scope": "\/"/.test(MAN));
// the built pages (if built): the manifest link, icons and theme-color sit in <head>, where browsers read them. They
// used to land in <body> (src/head.html closes the head early), so Chrome said "This app cannot be installed".
const DIST = path.join(__dirname, '..', '..', 'dist', 'web');
if (fs.existsSync(path.join(DIST, 'index.html'))) for (const f of fs.readdirSync(DIST).filter(f => /\.html$/.test(f))) {
  const h = fs.readFileSync(path.join(DIST, f), 'utf8'), body = h.search(/<body[\s>]/), close = h.indexOf('</head>');
  const inHead = re => { const i = h.search(re); return i > 0 && i < body && (close < 0 || i < close); };
  check(f + ': manifest, apple-touch-icon, apple-mobile-web-app-title and theme-color in <head>, one <body>',
    inHead(/rel="manifest"/) && inHead(/rel="apple-touch-icon"/) && inHead(/name="theme-color"/) && inHead(/name="apple-mobile-web-app-title"/) && (h.match(/<body[\s>]/g) || []).length === 1);
}
process.exit(fail);
