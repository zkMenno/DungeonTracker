// Test helpers for the Sync window's three sections (src/engine/21-sync.js syncPickBox, #95): each section has a
// switch for all its rows and a fold, shut when the window opens. Used by partial-sync.js and web/e2e-sync.js.
// pkNone(p): every section switched off. pkAll(p): every row ticked. pkTick(p, key): opens the row's section if it
// is shut, then clicks the row's tick box (data-pk). pkOpen(p, sec): opens a section's fold.
const pkNone = p => p.evaluate(() => document.querySelectorAll('.pkbox [data-ps][aria-checked="true"]').forEach(s => s.click()));
const pkAll = p => p.evaluate(() => document.querySelectorAll('.pkbox [data-sec]').forEach(sec => {
  const t = [...sec.querySelectorAll('[data-pk]')], sw = sec.querySelector('[data-ps]');
  if (t.every(c => c.checked)) return;
  if (t.some(c => c.checked)) sw.click();   // (a switch with some rows on turns them all off first)
  sw.click(); }));
async function pkOpen(p, sec){
  const hb = await p.$('.pkbox [data-pf="' + sec + '"]');
  if (hb && await hb.getAttribute('aria-expanded') !== 'true') { await hb.click(); await p.waitForTimeout(250); }
}
async function pkTick(p, key){
  const sec = await p.evaluate(k => { const c = document.querySelector('.pkbox [data-pk="' + CSS.escape(k) + '"]'); return c && c.closest('[data-sec]').dataset.sec; }, key);
  if (!sec) throw new Error('pkTick: no row ' + key);
  await pkOpen(p, sec);
  await p.click('.pkbox [data-pk="' + key + '"]');
}
module.exports = { pkNone, pkAll, pkTick, pkOpen };
