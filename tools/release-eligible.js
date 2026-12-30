#!/usr/bin/env node
// May what staging runs go live without Menno's "ship it"? (PIPELINE.md step 7 "Release"; Menno, 5 Dec 2026: live by
// itself only for ranges with nothing sensitive, "for now, no users"; 8 Dec: merge chats and the scheduled merge run.)
//
// "Ship it" fast-forwards main to a staging commit, so the WHOLE range between what live runs (origin/main) and that
// commit goes at once: one sensitive file anywhere in it makes the release Menno's again. Eligible only when:
//   1. no file in the range matches SENSITIVE below (README "What counts as sensitive", made into file patterns;
//      when unsure a path is listed, as the README says: treat it as sensitive),
//   2. the staging run for that commit finished green (the deploy guard in deploy.yml checks this again, fail closed),
//   3. no open issue carries the label `hold-live` (Menno's brake: label any issue to stop automatic releases),
//   4. it is 08:00 to 22:00 in Paris (ship skill "Live": never at night).
// tools/check-pages.js on staging (clean and looked at) stays the caller's step; this script only says whether the range
// may go without Menno.
//
//   node tools/release-eligible.js [--from <live sha>] [--to <staging sha>]   (defaults origin/main and origin/staging)
//   node tools/release-eligible.js --tier   the same list on this branch (origin/staging...HEAD), before the fast lane
//     (Menno, 25 Dec 2026: the diff sets the tier, not the builder's own label). It can only raise a tier: exit 0 no
//     sensitive file, 1 tier 2, 3 only files that hold sensitive code beside plain screens or rules (LOOK): tier 1 when
//     the fresh reviewer writes why. Needs only git.
// Exit 0 eligible, 1 not (reasons listed: Menno ships), 2 can't tell. Needs `gh` (REST) and both commits in git
// (`git fetch --depth=200 origin main:refs/remotes/origin/main staging:refs/remotes/origin/staging`).
const { execFileSync } = require('child_process');
const REPO = 'zkMenno/DungeonTracker';

// [pattern, why]. Order doesn't matter: every match is a reason.
const SENSITIVE = [
  [/^server\/pb_migrations\//, 'a migration (stored data)'],
  [/^server\/pb_hooks\//, 'a server hook (permissions, accounts, stored data)'],
  [/^server\/(?!.*_test\.go$)/, 'the Go server (uploads, limits, sign-in gate)'],
  [/^src\/engine\/(03-play-state|21-sync)\.js$/, 'how sheets save and sync (stored data)'],
  [/^web\/(signed-in|index(?:-[a-z0-9-]+)?|sheet-boot|admin)\.js$/, 'sign-in, saves, the account card or staff sign-in'],
  [/^src\/(signed-in|legal|admin)\.html$/, 'sign-in, staff or legal page'],
  [/^src\/site\.json$/, 'the operator and privacy contact on /legal'],
  [/^(web\/(stats|feedback|error-report)\.js|src\/head\.html)$/, 'what visit, feedback or error data leaves the device (privacy)'],
  [/^web\/pocketbase\.umd\.js$/, 'the sign-in library the site ships (dependencies)'],
  [/^web\/sw(\.template|-register)\.js$/, 'the offline copy (a broken one stays on phones after a rollback)'],
  [/^src\/text\/(legal|emails)(\.labels)?\.json$/, 'legal, privacy or email text'],
  [/^(Dockerfile|\.github\/)/, 'deploy files'],
  [/^package(-lock)?\.json$/, 'dependencies'],
  [/^(Dockerfile|\.dockerignore|tools\/deploy-wait\.sh)$/, 'deploy files'],
  // the gates and the rules that judge a change. Left out on purpose: tools/test.sh, tools/test/map.json, flaky.txt and
  // lib.js, which nearly every test job edits (they never reach players, and an edited test or a flaky.txt line already
  // goes through "Changes checks" and the review, CLAUDE.md "Verification"; review of 8 Dec, nit 4)
  [/^(\.githooks\/|tools\/(release-eligible|coverage|gates|tree-tested)\.|tools\/coverage-baseline\.json$|tools\/verify\.sh$|tools\/test\/((gates-check|tree-tested)\.js|web\/secretscan\.sh)$|REVIEW\.md$|CLAUDE\.md$|PIPELINE\.md$|\.claude\/)/, 'the gates and rules themselves'],
];

/** The reasons a list of changed files can't go live alone; empty means tier 1-2 only. */
function sensitive(files) {
  const out = [];
  for (const f of files) for (const [re, why] of SENSITIVE) if (re.test(f)) { out.push(`${f}: ${why}`); break; }
  return out;
}
// Sensitive files that also hold plain layout, or rule texts: of 111 fast-lane landings since 28 Nov, 31 touched a file on
// the list above, most of them only web/index.js for looks. The file alone can't tell; a reviewer who read the diff can.
const LOOK = /^(web\/(index(-[a-z0-9-]+)?|admin)\.js|src\/(signed-in|admin|head)\.html|(REVIEW|CLAUDE|PIPELINE)\.md|\.claude\/(agents|skills)\/.+)$/;
/** The lane a list of changed files may take: { lane: 'fast' | 'look' | 'merge', reasons }. */
function laneOf(files) {
  const reasons = sensitive(files), hard = reasons.filter(r => !LOOK.test(r.slice(0, r.indexOf(': '))));
  return hard.length ? { lane: 'merge', reasons: hard } : { lane: reasons.length ? 'look' : 'fast', reasons };
}
/** Paris hour (0-23) for a Date: the night block is 22:00-08:00. */
const parisHour = (d = new Date()) => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(d);

if (require.main === module) {
  const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  const gh = p => JSON.parse(execFileSync('gh', ['api', p], { encoding: 'utf8' }));
  const cant = m => { console.log(`Can't tell: ${m}`); process.exit(2); };
  if (process.argv.includes('--tier')) {
    let changed;
    try { changed = git('diff', '--name-only', '--no-renames', 'origin/staging...HEAD').split('\n').filter(Boolean); } catch { cant('git lacks origin/staging or its history: git fetch --depth=200 origin staging'); }
    if (!changed.length) cant('no committed change against origin/staging');
    const { lane, reasons } = laneOf(changed);
    console.log({ fast: 'No sensitive file: the fast lane is open if the job is tier 1.', merge: 'TIER 2: not in the fast lane.', look: 'LOOK: tier 1 only when the fresh reviewer writes "Tier 1 stands: <why>" for these files.' }[lane]);
    for (const x of reasons) console.log('  ' + x);
    process.exit({ fast: 0, merge: 1, look: 3 }[lane]);
  }
  let from, to, files;
  try { from = git('rev-parse', arg('--from') || 'origin/main'); to = git('rev-parse', arg('--to') || 'origin/staging'); }
  catch { cant('git lacks origin/main or origin/staging: git fetch --depth=200 origin main:refs/remotes/origin/main staging:refs/remotes/origin/staging'); }
  try { git('merge-base', '--is-ancestor', from, to); } catch { cant(`${to.slice(0, 7)} doesn't contain live's ${from.slice(0, 7)}: a fast-forward is impossible, Menno decides`); }
  files = git('diff', '--name-only', '--no-renames', `${from}..${to}`).split('\n').filter(Boolean);
  const reasons = sensitive(files);
  let runs;
  try { runs = gh(`repos/${REPO}/actions/workflows/deploy.yml/runs?branch=staging&event=push&head_sha=${to}&per_page=1`).workflow_runs; }
  catch { cant('GitHub could not be asked about the staging run'); }
  const r = runs && runs[0];
  // a docs-only staging head starts no run (paths-ignore); deploy.yml then ships the nearest earlier image, and its guard checks that run
  const docsOnly = files.length > 0 && files.every(f => /\.md$|^docs\//.test(f));
  if (!r && !docsOnly) reasons.push(`no staging run for ${to.slice(0, 7)} yet`);
  else if (r && !(r.status === 'completed' && r.conclusion === 'success')) reasons.push(`staging run for ${to.slice(0, 7)} is ${r.status} ${r.conclusion || ''} (${r.html_url})`);
  try { for (const i of gh(`repos/${REPO}/issues?labels=hold-live&state=open&per_page=20`)) reasons.push(`hold-live: #${i.number} ${i.title}`); }
  catch { cant('GitHub could not be asked about hold-live issues'); }
  const h = parisHour(); if (h < 8 || h >= 22) reasons.push(`it is ${h}:xx in Paris (no releases 22:00-08:00)`);
  console.log(`Live ${from.slice(0, 7)} → staging ${to.slice(0, 7)}: ${files.length} files changed.`);
  if (!files.length) { console.log('Nothing to release: live already runs this.'); process.exit(1); }
  if (reasons.length) { console.log('NOT eligible for an automatic release (Menno ships):'); for (const x of reasons) console.log('  ' + x); process.exit(1); }
  console.log(`Eligible: nothing sensitive. After tools/check-pages.js on staging is clean and looked at: git push origin ${to}:refs/heads/main`);
}
module.exports = { sensitive, laneOf, parisHour, SENSITIVE };
