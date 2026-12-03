// The break-it pass's nits on the signed-in home (#224, findings in #215; the sheet's side is tools/test/breakit-nits.js):
//   • a character with no name is "Unnamed character" on its row, like the sheet, with the plain crest (no initials)
//   • initials come from letters, digits or emoji only: "ˋ<img src=x>`Mallory" never shows "<"
//   • "Not synced yet" only while D&D Beyond hasn't answered: a synced sheet with no race or class says nothing there
// Run: node tools/test/web/e2e-homepolish.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh). Prints PASS/FAIL per check and exits non-zero on a failure.
const { chromium } = require('playwright'), watch = require('./watch');
const B = watch.B, { ok } = watch;
(async () => {
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', extraHTTPHeaders: watch.OWN });
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); const errs = []; watch(p, errs);
  await watch.signUp(p, B, 'homepolish' + Date.now() + '@example.test');
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000001'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.goto(B + '/'); await p.waitForFunction(() => loadLists.drawn && document.querySelector('#mine .ch'));
  // draws the home list with this one character changed (the server always fills a name from D&D Beyond, so the odd
  // shapes are drawn straight through the list's own drawLists); returns the row's parts
  const row = patch => p.evaluate(patch => { const me = pb.authStore.record.id, c = Object.assign({}, loadLists.list.find(x => x.owner === me), patch);
    drawLists([c], me); const n = document.querySelector('#mine .ch');
    return { name: n.querySelector('.open b').firstChild.textContent, ini: n.querySelector('.chpic').dataset.i, line: n.querySelector('.open .small').textContent.trim() }; }, patch);
  let r = await row({ name: '' });
  ok('no name: the row says "Unnamed character"', r.name === 'Unnamed character', r);
  ok('…with the plain crest (no initials)', r.ini === '', r);
  r = await row({ name: 'ˋ<img src=x>`Mallory' });
  ok('initials skip symbols: no "<" from "ˋ<img src=x>`Mallory"', !/[<>`ˋ=]/.test(r.ini) && r.ini.length === 2, r);
  r = await row({ data: { classes: [] } });
  ok('synced with no race or class: no "Not synced yet"', !/Not synced yet/.test(r.line), r);
  r = await row({ data: {} });
  ok('not synced (no classes list at all): "Not synced yet"', /Not synced yet/.test(r.line), r);
  ok('no page errors', !errs.length, errs.join(' | '));
  await b.close();
})().catch(e => { console.error('FAIL crashed', e); process.exit(1); });
