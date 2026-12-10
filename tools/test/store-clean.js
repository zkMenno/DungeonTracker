// Unit test of the server's memory clean-up (#313, review J3 DTS-DATA-001): the short-lived counters the hooks keep in
// $app.store() must all be dropped by one of the clean-up crons once they've run out, or the server's memory grows
// until a restart. Before #313 four kinds stayed for good: "hurt:" (players' damage kept for the DM's next save,
// table_utils hurtFoe), "board-rl:", "board-pic:" and "board-link-make:" (the board's per-account limits).
// Loads every hook file (server/pb_hooks/*.pb.js) with stand-ins for PocketBase's globals, keeps the crons they
// register, fills a stand-in store with counters as the hooks write them, then runs every clean-up cron at "now" and
// again 2 hours later. Checks that fresh counters stay and old ones go. Plain node, no server.
// Run: node tools/test/store-clean.js (part of bash tools/test.sh lint). Prints PASS/FAIL per check, exits non-zero on a failure.
const fs = require('fs'), path = require('path');
const HOOKS = path.join(__dirname, '../../server/pb_hooks');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };

// ── stand-ins ──
const mem = new Map();
const store = { get: k => mem.get(k), set: (k, v) => mem.set(k, v), remove: k => mem.delete(k), has: k => mem.has(k),
  getAll: () => Object.fromEntries(mem), setFunc: (k, f) => { const v = f(mem.get(k)); mem.set(k, v); return v; } };
const none = () => [];
// raw queries ($app.db().newQuery(…).bind(…).all(rows)) chain to nothing: rows stays empty
const chain = new Proxy(function () {}, { get: () => chain, apply: () => chain });
const app = new Proxy({ store: () => store, db: () => chain }, { get: (o, k) => k in o ? o[k] : none });   // every query finds nothing
const crons = {};
const noop = () => {};
Object.assign(global, {
  __hooks: HOOKS, $app: app, $os: { getenv: () => '' }, $apis: new Proxy({}, { get: () => noop }), $dbx: new Proxy({}, { get: () => noop }),
  $security: new Proxy({}, { get: () => noop }), routerAdd: noop, routerUse: noop, migrate: noop,
  cronAdd: (id, _when, fn) => { crons[id] = fn; }, arrayOf: () => [], DynamicModel: function () {},
  BadRequestError: Error, NotFoundError: Error, ForbiddenError: Error, TooManyRequestsError: Error, UnauthorizedError: Error, ApiError: Error,
});
for (const ev of ['onRecordAfterCreateSuccess', 'onRecordAfterUpdateSuccess', 'onRecordAfterDeleteSuccess', 'onRecordCreate', 'onRecordUpdate', 'onRecordUpdateExecute',
  'onRecordDelete', 'onRecordCreateRequest', 'onRecordUpdateRequest', 'onRecordDeleteRequest', 'onRecordAuthRequest', 'onRecordAuthWithPasswordRequest',
  'onRecordAuthWithOTPRequest', 'onRecordRequestOTPRequest', 'onRecordsListRequest', 'onRecordViewRequest', 'onRecordEnrich', 'onBootstrap',
  'onServe', 'onTerminate', 'onRealtimeSubscribeRequest', 'onRealtimeMessageSend', 'onMailerSend', 'onRecordValidate', 'onRecordAuthWithOAuth2Request',
  'onRecordRequestPasswordResetRequest', 'onRecordConfirmPasswordResetRequest', 'onRecordRequestVerificationRequest', 'onRecordConfirmVerificationRequest',
  'onRecordRequestEmailChangeRequest', 'onRecordConfirmEmailChangeRequest', 'onFileDownloadRequest', 'onSettingsUpdateRequest', 'onCollectionUpdateRequest',
  'onBatchRequest', 'onRecordAuthRefreshRequest'])
  global[ev] = noop;
const deleted = [];   // the record-delete hooks, kept so the test can delete a character (#389)
global.onRecordAfterDeleteSuccess = (fn, ...cols) => deleted.push({ fn, cols });
const T0 = 1795500000000, realNow = Date.now;
Date.now = () => T0;
for (const f of fs.readdirSync(HOOKS).filter(f => f.endsWith('.pb.js')).sort()) {
  try { new Function('require', fs.readFileSync(path.join(HOOKS, f), 'utf8'))(require); }
  catch (err) { check('loads ' + f, false, String(err)); }
}
const CLEAN = ['hourly-cleanup', 'roll-cleanup', 'board-links-cleanup'];   // staff-store-cleanup went into roll-cleanup's one table (#532)
check('the clean-up crons are there', CLEAN.every(c => typeof crons[c] === 'function'), Object.keys(crons));
const runAll = at => { Date.now = () => at; for (const c of CLEAN) try { crons[c](); } catch (err) { console.log('  (' + c + ': ' + err + ')'); } Date.now = () => T0; };

// ── counters as the hooks write them, made a few seconds before T0 ──
const t = T0 - 5000;
const keys = {
  'hurt:tbl000000000001': JSON.stringify([{ c: 'x', d: 3, v: 2, at: t }]),   // table_utils hurtFoe
  'board-rl:usr000000000001': String(t),                                    // guard_utils recent(): times, comma-separated
  'board-pic:usr000000000001': [t - 1000, t].join(','),
  'board-link-make:usr000000000001': String(t),
  // already cleaned before #313 (a sample, so the test sees nothing else changed)
  'roll-rl:usr000000000001': String(t), 'join-rl:10.0.0.1': String(t), 'char-new:usr000000000001': String(t), 'blink:10.0.0.1': String(t),
  'stepfail:stf000000000001': JSON.stringify({ n: 1, at: t }),                // admin.pb.js staff sign-in: its own cron before #532
  // never dropped before #389 (the 26 Nov review): the board link's code waits, the DM's ask, co-DM and journal limits,
  // and the seats' sheet facts (board_hooks.js sheetFacts: JSON with the time it was worked out)
  'blink-wait:10.0.0.1': String(t), 'board-ask:usr000000000001': String(t), 'codm-rl:usr000000000001': String(t),
  'journal-rl:usr000000000001': String(t), 'seat-facts:chr000000000001': JSON.stringify({ u: '2026-11-26', mx: 20, at: t }),
};
for (const [k, v] of Object.entries(keys)) mem.set(k, v);
runAll(T0);
check('fresh counters stay through a clean-up run (each limit still counts)', Object.keys(keys).every(k => mem.has(k)), Object.keys(keys).filter(k => !mem.has(k)));
runAll(T0 + 2 * 3600000);
const left = [...mem.keys()];
for (const k of ['hurt:', 'board-rl:', 'board-pic:', 'board-link-make:'])
  check('"' + k + '" counters are gone 2 hours later (memory doesn\'t grow until a restart)', !left.some(x => x.startsWith(k)), left);
for (const k of ['blink-wait:', 'board-ask:', 'codm-rl:', 'journal-rl:'])
  check('"' + k + '" counters are gone 2 hours later too (#389: kept until a restart before)', !left.some(x => x.startsWith(k)), left);
check('…a seat\'s sheet facts stay through 2 hours (worked out again only after 6)', left.join() === 'seat-facts:chr000000000001', left);
runAll(T0 + 7 * 3600000);
const left7 = [...mem.keys()];
check('…and go after 6 hours (#389), so the store is empty: nothing outlives its clean-up', left7.length === 0, left7);
mem.set('seat-facts:chr000000000002', JSON.stringify({ u: 'x', mx: 9 }));
runAll(T0);
check('sheet facts saved before #389 (no time) go on the first clean-up', !mem.has('seat-facts:chr000000000002'), [...mem.keys()]);

// ── a deleted character's sheet facts go with it (#389) ──
mem.clear();
mem.set('seat-facts:chr000000000003', JSON.stringify({ u: 'x', mx: 9, at: T0 })); mem.set('seat-facts:chr000000000004', JSON.stringify({ u: 'x', mx: 9, at: T0 }));
for (const h of deleted.filter(h => h.cols.indexOf('characters') >= 0)) try { h.fn({ next: () => {}, app, record: { id: 'chr000000000003', getString: () => '' } }); } catch (_) {}
check('deleting a character drops its sheet facts, and only its own', !mem.has('seat-facts:chr000000000003') && mem.has('seat-facts:chr000000000004'), [...mem.keys()]);

// ── players' damage: kept while one entry is younger than 15 minutes ──
mem.clear();
mem.set('hurt:tbl000000000002', JSON.stringify([{ c: 'x', d: 1, v: 1, at: T0 - 20 * 60000 }, { c: 'y', d: 2, v: 2, at: T0 - 60000 }]));
mem.set('hurt:tbl000000000003', JSON.stringify([{ c: 'x', d: 1, v: 1, at: T0 - 16 * 60000 }]));
mem.set('hurt:tbl000000000004', 'not json');
runAll(T0);
check('damage with an entry from the last 15 minutes stays; one with only older entries, or unreadable, goes',
  mem.has('hurt:tbl000000000002') && !mem.has('hurt:tbl000000000003') && !mem.has('hurt:tbl000000000004'), [...mem.keys()]);

Date.now = realNow;
process.exit(failed ? 1 : 0);
