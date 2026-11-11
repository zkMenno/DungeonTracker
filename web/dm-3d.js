// The DM screen's 3D dice (#52, 11 Nov 2026): every roll the DM makes (Your dice, ⚔️ Initiative, enemy initiative,
// attacks and damage) throws the sheet's own 3D dice, landing on the numbers the server rolled. dm.js hands each
// answer from POST /api/roll to window.DMThrow(request, answer); this file loads the dice and throws them.
// Rolls behind the screen throw too: only on the DM's own screen, which the players never see (Planner, 11 Nov).
//   Loading: three.js (600 KB, 150 KB zipped) and web/dm-dice.js (the sheet's §6 dice with the theme's sets, built by
//     tools/build.js) load at the first tap or key on the page, not with it: the DM screen opens light (perf budget
//     "dm cold"), and a DM who never rolls never downloads them. A roll always follows a tap (the dice, the count, the
//     button), so they're usually here by then; until they are, a roll just shows its number, as it always has.
//   Never in the way (DESIGN.md §3): the numbers show at once, as before, and the dice land on them over the page
//     (the quick throw, about 1 s); a tap ends the throw. One throw at a time: a roll that comes in while dice are
//     still rolling (several enemy groups' initiative in a row) just shows its number. More than 12 dice (3 rows of
//     4 on a phone) show only the number, never a part of the dice.
//   Reduced motion: no throw, and nothing is downloaded for it.
// Loaded (defer) by dm.html after dm.js; no globals besides window.DMThrow.
(() => {
  const ASSET_V = /*__ASSET_V__*/{};   // path → content hash of the dice files, filled in by tools/build.js (as in web/dm-foes.js)
  const withV = p => ASSET_V[p] ? p + '?v=' + ASSET_V[p] : p;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MAX_DICE = 12;
  // one script from this site (the page's security policy allows no other source); resolves true once it ran
  const script = src => new Promise(res => { const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
  let loading = null;
  const load = () => loading || (loading = Promise.all([window.THREE ? true : script(withV('/three.min.js')), script(withV('/dm-dice.js'))])
    .then(ok => ok.every(Boolean) && !!window.DMDice));
  // the first tap or key with motion allowed starts the download (with reduced motion, the listeners stay: the
  // setting can be turned off while the page is open)
  const OPT = { capture: true, passive: true };
  const kick = () => { if (still()) return; ['pointerdown', 'keydown'].forEach(t => removeEventListener(t, kick, OPT)); load(); };
  ['pointerdown', 'keydown'].forEach(t => addEventListener(t, kick, OPT));

  let busy = false;
  window.DMThrow = (req, r) => {
    try {
      if (busy || still() || !r || !req || !window.DMDice || !window.DMDice.ready()) return;
      const dice = window.DMDice.diceOf(req.dice, r);
      if (!dice.length || dice.length > MAX_DICE) return;
      busy = true;
      window.DMDice.fonts().then(() => window.DMDice.roll(dice, () => { busy = false; }), () => { busy = false; });
    } catch (e) { busy = false; console.warn('3D dice skipped', e); }
  };
})();
