// Engine guards (#85), on the claude.ai sheets (the same engine as the web app's sheet). Why: a confirm box that
// deletes or overwrites must offer a plain way out whatever the look, and a viewer of someone else's shared sheet
// must not be able to write to it by any path, keys included.
//   • every confirm box (Delete note, Delete copy, Overwrite…) says "Cancel", not the look's word ("Belay that",
//     "Begone", "Nay"…): live on the pirate sheet, and no look's words in the web engine build carry a cancel word
//   • a viewer (window.SHEET.mine === false): no note box on the Notes tab, and neither Ctrl+Enter in a box filled by a
//     script nor addNote() called from code adds a note, queues one on the device or sends anything
// (The merge limits, a resource, an item and coins spent on both phones, are in tools/test/fuzz-play.js.)
// Run: node tools/test/engine-guards.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, DIST } = require('./lib');

withBrowser(async browser => {
  // ── Cancel is plain ──
  const p = await openSheet(browser, 'rogue-fighter', 390);
  const btns = await p.evaluate(async () => {
    const out = [];
    for (const [t, b, ok] of [['Delete this note?', 'It can’t be undone.', 'Delete'], ['Overwrite 2 values?', 'They’ll be gone.', 'Overwrite']]) {
      const done = confirmBox(t, b, ok); await new Promise(r => setTimeout(r, 50));
      const box = document.querySelector('.modal.confirm, .mbox');
      out.push([...(box ? box.querySelectorAll('.mbtns button') : [])].map(x => x.textContent.trim()));
      const no = box && box.querySelector('[data-m="0"]'); if (no) no.click(); await done; await new Promise(r => setTimeout(r, 300));
    }
    return { out, word: typeof WORD.cancel };
  });
  check('confirm boxes say "Cancel" next to Delete and Overwrite (not the look\'s word)', btns.out.length === 2 && btns.out.every(b => b[0] === 'Cancel'), btns);
  const web = path.join(DIST, '..', 'web', 'engine', 'main.js');
  if (fs.existsSync(web)) {
    const src = fs.readFileSync(web, 'utf8'), words = ['Belay that', 'Begone', 'Nay', 'Abort', 'Not now', 'Retreat', 'Refuse', 'Hold'];
    const left = words.filter(w => new RegExp('cancel:\\s*["\']' + w + '["\']').test(src));
    check('no look in the web engine build has its own cancel word', !left.length, left);
  } else console.log('SKIP the web engine build check (no dist/web/engine/main.js: run node tools/build.js)');
  check('no page errors (owner)', !p.errs.length, p.errs); await p.close2();

  // ── A viewer can't add notes ──
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
  const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message));
  const reqs = []; v.on('request', r => { if (r.method() !== 'GET') reqs.push(r.method() + ' ' + r.url()); });
  await v.goto('file://' + path.join(DIST, 'apptester2.html')); await v.waitForTimeout(900);
  await v.evaluate(() => showTab('notes')); await v.waitForTimeout(400);
  const r = await v.evaluate(async () => {
    const before = NOTES.length, box = !!document.querySelector('#note-text, .composer');
    // a script puts a box back and fills it, then presses Ctrl+Enter; and addNote() called from code
    let ta = document.querySelector('#note-text');
    if (!ta) { ta = document.createElement('textarea'); ta.id = 'note-text'; document.body.appendChild(ta); }
    ta.value = 'a viewer typing in someone else\'s notes';
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    ta.value = 'and once more from code'; try { await addNote(); } catch (_) {}
    await new Promise(r => setTimeout(r, 300));
    const queued = Object.keys(localStorage).filter(k => /note/.test(k) && /queue|notes-/.test(k) && localStorage.getItem(k) && localStorage.getItem(k) !== '[]');
    return { view: VIEW, box, before, after: NOTES.length, queued, said: (document.querySelector('#viewnote') || {}).textContent || '' };
  });
  check('viewer: no note box on the Notes tab', r.view && !r.box, r);
  check('viewer: Ctrl+Enter and addNote() add no note and queue none on the device', r.after === r.before && !r.queued.length, r);
  check('viewer: it says the sheet is read-only instead', /read-only|only/i.test(r.said), r.said);
  check('viewer: nothing sent', !reqs.length, reqs);
  check('viewer: no page errors', !v.errs.length, v.errs);
  await ctx.close();
});
