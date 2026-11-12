// Runs an existing web e2e test (tools/test/web/*.js) unchanged in another browser engine (#119 task 1).
// Those tests ask Playwright for `chromium` and launch it from $CHROMIUM; this preload answers that request with
// Firefox or WebKit instead, so the test files themselves never change (they belong to other chats).
// Usage: ENGINE=firefox|webkit|chromium node -r ./tools/test/polish/engine.js tools/test/web/e2e-rolls.js [server]
// What it changes, and why:
//   - chromium.launch(): the chosen engine, without Chromium's executablePath and command-line flags.
//   - newContext({isMobile}): Firefox has no mobile mode, so isMobile is dropped there (hasTouch stays). The test
//     still runs at a phone's size with touch; only the mobile viewport meta handling is Chromium/WebKit's.
//   - page.reload() in Firefox: done as the page's own location.reload(), the way a player's refresh works. While a
//     service worker controls a page that has just saved, Playwright's own reload never returns in Firefox (#119
//     finding: the page itself reloads fine; an automation limit, not app behaviour).
//   - SW=block in the environment turns the service worker off in every new context, for a second run that tells
//     service-worker failures from the rest (in WebKit, Playwright's request stand-ins never see what the service
//     worker fetches, so tests that stand in for D&D Beyond's pictures need it there).
//   - context.grantPermissions(): permissions an engine doesn't know (Firefox: clipboard) are left out one by one
//     instead of failing the whole test on a browser difference.
// Everything else (pages, routes, offline mode) is Playwright's own, the same in all three engines.
const Module = require('module');
const ENGINE = process.env.ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(ENGINE)) throw new Error('ENGINE must be chromium, firefox or webkit');
const load = Module._load;
let wrapped = null;
Module._load = function (req, parent, isMain) {
  const real = load.apply(this, arguments);
  if (req !== 'playwright' || ENGINE === 'chromium') return real;
  if (wrapped) return wrapped;
  const target = real[ENGINE];
  // Wraps a browser context so the calls one engine can't take are softened, as listed above.
  // Firefox: page.reload() becomes the page's own location.reload() (see the header), waited on like a reload.
  const fixPage = pg => {
    if (ENGINE !== 'firefox' || pg.__fixed) return pg; pg.__fixed = true;
    pg.reload = async (o = {}) => {
      const nav = pg.waitForNavigation({ timeout: o.timeout, waitUntil: o.waitUntil || 'load' });
      pg.evaluate(() => location.reload()).catch(() => {});
      return nav;
    };
    return pg;
  };
  const fixCtx = ctx => {
    const ncp = ctx.newPage.bind(ctx); ctx.newPage = async () => fixPage(await ncp());
    ctx.on('page', fixPage);
    const grant = ctx.grantPermissions.bind(ctx);
    ctx.grantPermissions = async (perms, opts) => {
      for (const p of perms || []) await grant([p], opts).catch(e => console.log(`   (${ENGINE}: permission ${p} not supported: ${String(e.message).split('\n')[0]})`));
    };
    return ctx;
  };
  const ctxOpts = o => {
    const c = { ...(o || {}) };
    if (ENGINE === 'firefox') delete c.isMobile;
    if (!('serviceWorkers' in c) && process.env.SW === 'block') c.serviceWorkers = 'block';
    return c;
  };
  const fixBrowser = b => {
    const nc = b.newContext.bind(b), np = b.newPage.bind(b);
    b.newContext = async o => fixCtx(await nc(ctxOpts(o)));
    b.newPage = async o => fixPage(await np(ctxOpts(o)));
    return b;
  };
  const launcher = {
    ...target,
    name: () => ENGINE,
    executablePath: () => target.executablePath(),
    launch: async o => { const c = { ...(o || {}) }; delete c.executablePath; delete c.args; delete c.channel; return fixBrowser(await target.launch(c)); },
    launchPersistentContext: async (dir, o) => { const c = ctxOpts(o); delete c.executablePath; delete c.args; delete c.channel; return fixCtx(await target.launchPersistentContext(dir, c)); },
  };
  wrapped = new Proxy(real, { get: (t, k) => (k === 'chromium' ? launcher : t[k]) });
  return wrapped;
};
