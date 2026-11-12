// Runs an existing Chromium test in Firefox or WebKit without changing it (#119 task 1). Loaded before the test with
// node's -r flag: node -r ./tools/test/polish/engine.js tools/test/web/e2e.js <server>, with ENGINE=firefox|webkit.
// Why: every web and sheet test asks require('playwright').chromium for its browser; this hands it the other engine
// instead, so the same checks run in the browsers our players use on iPhones (WebKit) and in Firefox, and the test
// files stay as they are (other chats edit them). With ENGINE unset or 'chromium' it changes nothing.
// What it smooths over, because the other engines refuse these options outright (they are browser settings, not app
// behaviour): Chromium's executablePath and command-line args, isMobile in Firefox, and permissions an engine doesn't
// know. Everything a test checks still runs as written; a Chromium-only call (a CDP session) fails loudly, and
// tools/test/polish/matrix.js reports such a failure as "automation limit", not as an app bug.
const ENGINE = (process.env.ENGINE || 'chromium').toLowerCase();
if (ENGINE !== 'chromium') {
  const pw = require('playwright');
  if (!pw[ENGINE]) throw new Error('engine.js: unknown ENGINE ' + ENGINE + ' (chromium, firefox or webkit)');
  const target = pw[ENGINE];
  // permissions each engine accepts (Playwright 1.56); others are dropped with a note on stderr
  const KNOWN = { firefox: ['geolocation', 'notifications', 'persistent-storage', 'push'],
    webkit: ['geolocation', 'notifications', 'clipboard-read', 'clipboard-write'] }[ENGINE] || [];
  const fixOpts = o => {
    if (!o) return o;
    o = { ...o };
    if (ENGINE === 'firefox' && 'isMobile' in o) delete o.isMobile;
    // NO_SW=1: no service worker. In WebKit, Playwright can't stub what the service worker fetches (page.route never
    // sees it), so a test's stand-in D&D Beyond portrait goes to the real network instead (found 12 Nov, #119). The
    // matrix sets it for WebKit's e2e.js only: other tests wait for the service worker and would hang without it.
    if (process.env.NO_SW === '1' && !('serviceWorkers' in o)) o.serviceWorkers = 'block';
    if (o.permissions) o.permissions = o.permissions.filter(x => KNOWN.includes(x) || (console.error('engine.js: drops permission ' + x), false));
    return o;
  };
  const wrapContext = ctx => {
    const grant = ctx.grantPermissions.bind(ctx);
    ctx.grantPermissions = (list, o) => grant(list.filter(x => KNOWN.includes(x)), o);
    return ctx;
  };
  const wrapBrowser = b => {
    const nc = b.newContext.bind(b), np = b.newPage.bind(b);
    b.newContext = async o => wrapContext(await nc(fixOpts(o)));
    b.newPage = async o => np(fixOpts(o));
    return b;
  };
  const shim = Object.create(target);
  // Chromium-only launch options dropped: its binary path, command-line switches and channel
  const bare = o => { o = { ...o }; delete o.executablePath; delete o.args; delete o.channel; return o; };
  shim.launch = async (o = {}) => wrapBrowser(await target.launch(bare(o)));
  shim.launchPersistentContext = async (dir, o = {}) => wrapContext(await target.launchPersistentContext(dir, fixOpts(bare(o))));
  shim.name = () => ENGINE;
  pw.chromium = shim;
}
