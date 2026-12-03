// The plain-text pages (#650, project doc claude/agent-landing-spec.md), all built from src/text/agents.json by
// tools/build.js: /agents is plain HTML with no scripts and under 30 KB, one h1, the site's schema.org data and the
// Fan Content Policy notice; /agents.md and /index.md are the same markdown, served as text/markdown; /llms.txt points
// at them; /faq has every question as a heading and in its FAQPage data; the front page links the markdown version
// and carries the site's data; every page's footer has the "Plain-text version" link; /agents and /faq are in the
// sitemap. Screens of /agents and /faq at 390 px go to $OUT for the contact sheet.
// Run: node tools/test/web/e2e-agents.js [server URL], or as part of bash tools/test.sh web.
const { chromium } = require('playwright'), watch = require('./watch'), path = require('path');
const B = watch.B, A = require(path.join(__dirname, '..', '..', '..', 'src', 'text', 'agents.json'));
(async () => {
  const { ok } = watch;
  const get = async u => { const r = await fetch(B + u); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };
  const ld = h => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const ag = await get('/agents');
  ok('/agents answers 200 as HTML, under 30 KB', ag.status === 200 && /text\/html/.test(ag.type) && Buffer.byteLength(ag.text) < 30000, [ag.status, ag.type, ag.text.length]);
  ok('…with no scripts to run (only data blocks)', !/<script(?![^>]*application\/ld\+json)/.test(ag.text));
  ok('…one h1, the name in full, and a heading per section', (ag.text.match(/<h1/g) || []).length === 1 && ag.text.includes('Dungeon Tracker (dungeontracker.com)') && (ag.text.match(/<h2/g) || []).length >= 10);
  ok('…the site as SoftwareApplication and Organization, canonical to itself, the markdown as its alternate',
    ld(ag.text).some(d => (d['@graph'] || []).some(x => x['@type'] === 'SoftwareApplication') && d['@graph'].some(x => x['@type'] === 'Organization'))
    && ag.text.includes('<link rel="canonical" href="https://dungeontracker.com/agents">') && ag.text.includes('href="/agents.md"'));
  { const t = ag.text.replace(/&nbsp;|\u00a0/g, ' '); ok('…the Fan Content Policy notice and "not affiliated"', /Fan Content Policy/.test(t) && /not affiliated/.test(t)); }
  ok('…never "syncs" or "integrates"', !/\b(syncs|integrates)\b/i.test(ag.text));
  const md = await get('/agents.md'), im = await get('/index.md');
  ok('/agents.md is markdown with the same facts; /index.md is the same text', md.status === 200 && /text\/markdown/.test(md.type) && /^# Dungeon Tracker/.test(md.text) && md.text.includes(A.faq.partyHpQ) && im.text === md.text, [md.status, md.type, im.status]);
  const lt = await get('/llms.txt');
  ok('/llms.txt names the site and points at /agents.md', lt.status === 200 && /^# Dungeon Tracker \(dungeontracker\.com\)/.test(lt.text) && lt.text.includes('https://dungeontracker.com/agents.md'), lt.text.slice(0, 200));
  const qs = Object.keys(A.faq).filter(k => /Q$/.test(k));
  const sm = (await get('/sitemap.xml')).text;
  ok('/agents and /faq are in the sitemap', sm.includes('https://dungeontracker.com/agents<') && sm.includes('https://dungeontracker.com/faq<'));

  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' })).newPage(); p.errs = []; watch(p, p.errs); p.setDefaultTimeout(30000);
  await p.goto(B + '/faq'); await p.waitForSelector('main h1');
  const F = await p.evaluate(() => ({ h2: [...document.querySelectorAll('main h2')].map(h => h.textContent.replace(/ /g, ' ')),
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent)), robots: !!document.querySelector('meta[name=robots]') }));
  const fq = F.ld.find(d => d['@type'] === 'FAQPage');
  ok('/faq: every question as a heading, the DM party-HP question first, and all of them in its FAQPage data',
    qs.every(q => F.h2.includes(A.faq[q])) && F.h2[0] === A.faq.partyHpQ && fq && fq.mainEntity.length === qs.length, { h2: F.h2.length, qs: qs.length, ld: fq && fq.mainEntity.length });
  ok('…and the two how-tos; indexable', F.h2.includes(A.howto.h) && !F.robots);
  await p.screenshot({ path: watch.shot('agents-faq-390-dark.png'), fullPage: false });
  ok('/faq: the footer has the Plain-text version link to /agents', (await p.textContent('footer a[href="/agents"]')).trim() === A.page.plainLink);
  await p.goto(B + '/'); await p.waitForSelector('#landing');
  const H = await p.evaluate(() => ({ alt: !!document.querySelector('link[rel=alternate][type="text/markdown"][href="/index.md"]'),
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent)), plain: !!document.querySelector('footer a[href="/agents"]') }));
  ok('front page: the markdown version linked in its head, the site data next to the FAQ data, the footer link',
    H.alt && H.plain && H.ld.some(d => d['@type'] === 'FAQPage') && H.ld.some(d => (d['@graph'] || []).some(x => x['@type'] === 'SoftwareApplication')));
  await p.goto(B + '/agents'); await p.waitForSelector('h1');
  await p.screenshot({ path: watch.shot('agents-page-390-dark.png'), fullPage: false });
  ok('no script errors on the way', p.errs.length === 0, p.errs);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
