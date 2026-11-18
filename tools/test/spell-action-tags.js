// Casting-time tags on spells and cantrips (Menno, 18 Nov): every spell cast with a bonus action shows a highlighted
// "⚡ Bonus action" tag beside its name, one cast with an action an "Action" tag, a reaction "↩️ Reaction"; longer
// casting times (1 minute, 10 minutes, 1 hour) show none. Each tag opens its glossary entry. The Sorcerer / Warlock /
// Bard fixture has all three kinds. Phone 390 px. Run: node tools/test/spell-action-tags.js (after the build).
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'sorc-warlock-bard', 390, 'dark');
  await p.evaluate(() => showTab('spells')); await p.waitForSelector('.panel.on .spell');
  const rows = await p.evaluate(() => [...document.querySelectorAll('.panel.on .spell')].map(r => {
    const t = r.querySelector('.ctag'); return { sk: r.dataset.sk, tag: t ? t.textContent.trim() : '', term: t ? t.dataset.term : '', kind: t ? t.className : '' }; }));
  const want = sk => /\b1 bonus action\b/.test(sk) ? 'Bonus action' : /\b1 reaction\b/.test(sk) ? 'Reaction' : /\b1 action\b/.test(sk) ? 'Action' : '';
  const kinds = new Set(rows.map(r => want(r.sk)));
  check('the fixture has bonus action, action and reaction spells', kinds.has('Bonus action') && kinds.has('Action') && kinds.has('Reaction'), [...kinds]);
  const bad = rows.filter(r => { const w = want(r.sk); return w ? !(r.tag.endsWith(w) && r.term === w) : !!r.tag; });
  check('every spell shows the tag for its casting time (and none for longer ones), opening its glossary term', rows.length > 5 && !bad.length, bad.slice(0, 3).map(r => ({ tag: r.tag, term: r.term, sk: r.sk.slice(0, 80) })));
  check('the bonus action tag is highlighted, the action tag plain', await p.evaluate(() => {
    const b = document.querySelector('.panel.on .ctag.bonus'), a = document.querySelector('.panel.on .ctag.act');
    return !!(b && a) && getComputedStyle(b).backgroundColor !== getComputedStyle(a).backgroundColor; }));
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
