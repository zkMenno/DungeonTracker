// ── After a Google / Apple / Discord / Twitch sign-in (/signed-in) ─────────────────────────────────────────────
// The provider's pop-up, or on phones a new tab, ends here (server/pocketbase-main.go sends PocketBase's own
// "done" redirect to this page instead of the dashboard, which asks for the dashboard password). The sign-in itself
// happens in the tab that opened this one (web/index.js, authWithOAuth2), which saves it in localStorage
// ("pocketbase_auth", the PocketBase SDK's key) a moment later. So this page:
//   both       try to close the tab at once (works for a pop-up or a tab a script opened). The page has to do it
//              itself: PocketBase sends Cross-Origin-Opener-Policy: same-origin, so after the hop through the
//              provider's site the app tab loses its handle on the pop-up and the SDK can't close it (review, 3 Nov);
//   ?failed=1  if the tab stays open: the "didn't work" card (button back to the sign-in), nothing else;
//   otherwise  if the tab stays open: watches for the sign-in to land in this browser (storage event, plus a poll
//              for 15 s, and a look each time the tab is shown again) and then goes home, signed in. The button home is always there.
// After linking a login under Settings (#1083) the tab that opened this one is signed in already, so a token says
// nothing. That tab leaves a mark ("dt-link": { at, done }, web/index-account.js), good for 10 minutes: then the cards
// have link words, which never claim it worked (this page can load before the server decided), and this page goes home
// once the mark says done.
// Reads only whether a token is there, never the account; changes nothing. No inline script on the page (CSP).
(function () {
  try { window.close(); } catch (_) {}
  const mark = () => { try { const m = JSON.parse(localStorage.getItem('dt-link') || 'null'); return m && Date.now() - m.at < 600000 ? m : null; } catch (_) { return null; } };
  const linking = !!mark(), failed = new URLSearchParams(location.search).has('failed');
  document.getElementById('signedok').hidden = true;
  document.getElementById((linking ? 'link' : 'signed') + (failed ? 'fail' : 'ok')).hidden = false;
  if (failed) return;
  // true once the opening tab has saved the new sign-in (a token in the SDK's localStorage entry), or is done linking
  const signedIn = () => { if (linking) { const m = mark(); return !!m && !!m.done; }
    try { const a = JSON.parse(localStorage.getItem('pocketbase_auth') || 'null'); return !!(a && a.token); } catch (_) { return false; } };
  let done = false, poll = 0;
  // home, signed in; replace(), so Back doesn't come back to this page
  const home = () => { if (done) return; done = true; clearInterval(poll); location.replace('/'); };
  // still here (a tab the browser won't let a script close): go home once the sign-in is in
  window.addEventListener('storage', e => { if ((e.key === 'pocketbase_auth' || e.key === 'dt-link' || e.key === null) && signedIn()) home(); });
  const start = Date.now();
  poll = setInterval(() => { if (signedIn()) home(); else if (Date.now() - start > 15000) clearInterval(poll); }, 500);
  // after the 15 s poll only the storage event was left, and a phone that froze this tab or the other one can miss it
  // (#396): coming back to this tab looks again
  const back = () => { if (document.visibilityState !== 'hidden' && signedIn()) home(); };
  document.addEventListener('visibilitychange', back); window.addEventListener('focus', back); window.addEventListener('pageshow', back);
  if (signedIn()) setTimeout(home, 300);   // already there: a moment for close() to win in a pop-up
})();
