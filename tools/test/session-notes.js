// Session notes: number and/or title, the date always (Menno, 18 Nov). On a sheet without a server (notes kept on this
// device), the composer has a session title box; − below 1 gives no number ("–"); a note's heading reads
// "Session 2: The Sunken Crypt, <date>", "Session 2, <date>", "The Sunken Crypt, <date>" or just "<date>"; the title
// carries to the next note of the same numbered session; editing can clear the number and change the title; a title
// with markup shows as text; a changed title renames the whole session (25 Nov). Phone 390 px. Run: node tools/test/session-notes.js (after the build).
const { check, withBrowser, openSheet } = require('./lib');

withBrowser(async browser => {
  const p = await openSheet(browser, 'henry.html', 390, 'dark');
  await p.evaluate(() => { NOTES = []; notesReady = true; notesLocal = true; showTab('notes'); });
  await p.waitForSelector('#sesstitle');
  const today = await p.evaluate(() => noteDate(Date.now()));
  const add = (text, title) => p.evaluate(async ([text, title]) => { const t = document.querySelector('#sesstitle'); if (title != null) { t.value = title; t.dispatchEvent(new Event('input', { bubbles: true })); }
    const n0 = NOTES.length; document.querySelector('#note-text').value = text; document.querySelector('[data-act="addnote"]').click();
    while (NOTES.length === n0 || document.querySelectorAll('#notelist article').length !== NOTES.length) await new Promise(r => requestAnimationFrame(r)); }, [text, title]);
  const heads = () => p.evaluate(() => [...document.querySelectorAll('#notelist .nmeta .small.muted')].map(e => e.textContent.trim()));
  check('the composer has a session title box', await p.evaluate(() => !!document.querySelector('#sesstitle')));
  const num0 = await p.evaluate(() => document.querySelector('#sessnum').textContent);
  await add('we met the ferryman', 'The Sunken Crypt');
  let h = await heads();
  check('number and title: "Session ' + num0 + ': The Sunken Crypt, <date>"', h[0] === 'Session ' + num0 + ': The Sunken Crypt, ' + today, h);
  await add('the ferryman lied', null);
  h = await heads();
  check('the title carries to the next note of the same session', h[0] === 'Session ' + num0 + ': The Sunken Crypt, ' + today, { h, box: await p.evaluate(() => document.querySelector('#sesstitle').value) });
  // − down to no number
  await p.evaluate(() => { for (let i = 0; i < 12; i++) document.querySelector('[data-act="sessstep"][data-d="-1"]').click(); });
  check('− below 1 shows no number ("–")', await p.evaluate(() => document.querySelector('#sessnum').textContent) === '–');
  await add('a day in town', 'Market day');
  h = await heads();
  check('title only: "Market day, <date>"', h[0] === 'Market day, ' + today, h);
  await add('bought rope', '');
  h = await heads();
  check('neither: just the date', h[0] === today, h);
  await add('note', '<b>bold</b>');
  h = await heads();
  check('a title with markup shows as text', h[0] === '<b>bold</b>, ' + today && await p.evaluate(() => !document.querySelector('#notelist .nmeta b')), h);
  // edit the first note: clear its number, change its title
  const ok = await p.evaluate(async () => { const n = NOTES.find(x => x.text === 'we met the ferryman'); editing = n.id; paintNotes();
    document.querySelector('#note-sess').value = ''; document.querySelector('#note-stitle').value = 'Crypt, part one';
    document.querySelector('[data-act="notesave"]').click(); while (NOTES.find(y => y.id === n.id).stitle !== 'Crypt, part one') await new Promise(r => requestAnimationFrame(r));
    const x = NOTES.find(y => y.id === n.id); return { s: x.session, t: x.stitle }; });
  check('editing clears the number and changes the title', ok.s === 0 && ok.t === 'Crypt, part one', ok);
  // a changed title renames the whole session (Menno, 25 Nov): two notes of session 7 titled "Old pier"; editing one's
  // title to "The Drowned Bell" changes both headings, and the composer's box for session 7 offers the new title
  const rn = await p.evaluate(async () => {
    NOTES = [{ id: 'r1', text: 'first', kind: 'story', done: false, at: Date.now() - 2000, session: 7, stitle: 'Old pier' },
             { id: 'r2', text: 'second', kind: 'story', done: false, at: Date.now() - 1000, session: 7, stitle: 'Old pier' },
             { id: 'r3', text: 'other', kind: 'story', done: false, at: Date.now() - 500, session: 6, stitle: 'Old pier' }];
    pickedSession = 7; sessTitle = null; paintNotes(); paintSession();
    document.querySelector('[data-act="noteedit"][data-id="r1"]').click(); await new Promise(r => requestAnimationFrame(r));
    document.querySelector('#note-stitle').value = 'The Drowned Bell'; document.querySelector('[data-act="notesave"]').click();
    while (NOTES.find(n => n.id === 'r2').stitle !== 'The Drowned Bell') await new Promise(r => requestAnimationFrame(r));
    paintNotes(); return { heads: [...document.querySelectorAll('#notelist .nmeta .small.muted')].map(e => e.textContent.trim()), box: document.querySelector('#sesstitle').value, other: NOTES.find(n => n.id === 'r3').stitle }; });
  check('editing a title renames the session: both notes of session 7 show "The Drowned Bell"', rn.heads.filter(h => /^Session 7: The Drowned Bell, /.test(h)).length === 2, rn);
  check('…a note of another session keeps its title', rn.other === 'Old pier', rn);
  check('…and the next note of session 7 starts with the new title', rn.box === 'The Drowned Bell', rn);
  check('no page errors', !p.errs.length, p.errs); await p.close2();
});
