// The Help page's search (/help.html, src/help.html): type a word ("sync", "verify", "d100") and only the sections
// that mention it stay, with the contents list narrowed to match; empty shows everything again. Plain text matching
// on what the page already shows (no index to keep up to date), accents and case ignored. Without this script the
// page simply shows every section. Loaded by tools/build.js on help.html only.
(() => {
  const box = document.getElementById('helpq'), none = document.getElementById('helpnone'), count = document.getElementById('helpcount');
  if (!box) return;
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const secs = [...document.querySelectorAll('.helpsec')].map(s => ({ s, text: fold(s.textContent),
    toc: document.querySelector('.helptoc a[href="#' + s.id + '"]') }));
  box.closest('.helpfind').hidden = false;   // shown only when the script runs
  const run = () => {
    const words = fold(box.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    secs.forEach(x => { const hit = words.every(w => x.text.includes(w)); x.s.hidden = !hit; if (x.toc) x.toc.parentElement.hidden = !hit; if (hit) shown++; });
    none.hidden = shown > 0;
    count.textContent = words.length ? shown + ' ' + count.dataset[shown === 1 ? 'one' : 'many'] : '';
  };
  box.addEventListener('input', run);
  // Enter: jump to the first section that matches
  box.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault();
    const first = secs.find(x => !x.s.hidden); if (first) { first.s.scrollIntoView({ block: 'start' }); first.s.focus({ preventScroll: true }); } });
  if (box.value) run();   // a value the browser kept after going back
})();
