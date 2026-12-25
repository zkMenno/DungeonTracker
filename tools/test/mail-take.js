// Unit test of the mail caps' shared counter (#1151, server/pb_hooks/mail_utils.js take and allowMail; notify_utils.js
// counts with the same one), without a server. Why: a code mail that one cap refuses must give back the places it took in
// the others. If it didn't, a rush of refused new addresses would use up the day's mails and players with an account
// would get no sign-in code.
//   • a new address past the hour's cap for new addresses: "new", and the day's count and that address's own count are as
//     before, also when the clock moves during the call
//   • past the day's cap: "day", and the address's count is as before; a sixth code to one address in an hour: "address"
//   • the staff mails' take is the same counter: at most max within ms, 0 past it
// Run: node tools/test/mail-take.js (bash tools/test.sh lint). Prints PASS/FAIL per check, exits 1 on a failure.
const path = require('path'), HOOKS = path.join(__dirname, '../../server/pb_hooks');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
// stand-ins for PocketBase's store and environment, and a clock that moves 1 ms each time it is read
const store = new Map(); let clock = 1.8e12;
Date.now = () => ++clock;
global.__hooks = HOOKS;
global.$os = { getenv: k => ({ MAIL_DAY: '10', MAIL_NEW: '2' })[k] || '' };
global.$app = { store: () => ({ get: k => store.get(k), setFunc: (k, f) => store.set(k, f(store.get(k))) }), logger: () => ({ warn() {} }) };
const M = require(HOOKS + '/mail_utils.js'), N = require(HOOKS + '/notify_utils.js');
M.budgetAlert = () => {};   // (the alert at 80 %: staffnotifybudgettest)
const n = k => String(store.get(k) || '').split(',').filter(Boolean).length;

check('two new addresses in an hour: both go out', M.allowMail('a@example.test') === '' && M.allowMail('b@example.test') === '' && n('mail-day') === 2);
check('the third: refused as new', M.allowMail('c@example.test') === 'new');
check('…and it counts nowhere: the day, the address, the new addresses', n('mail-day') === 2 && n('mail-to:c@example.test') === 0 && n('mail-new') === 2 && n('mail-newday') === 2, [...store]);
check('a player with an account still gets a code', M.allowMail('p@example.test', true) === '' && n('mail-day') === 3);
for (let i = 0; i < 4; i++) M.allowMail('p@example.test', true);
check('a sixth code to one address within the hour: refused, the day\'s count as before', M.allowMail('p@example.test', true) === 'address' && n('mail-day') === 7, n('mail-day'));
for (let i = 0; i < 3; i++) M.allowMail('q' + i + '@example.test', true);
check('past the day\'s cap: refused, the address\'s count as before', M.allowMail('r@example.test', true) === 'day' && n('mail-day') === 10 && n('mail-to:r@example.test') === 0);
check('the staff mails\' take: 1, 2, then 0 with nothing counted', [N.take('x', 3600000, 2), N.take('x', 3600000, 2), N.take('x', 3600000, 2)].join() === '1,2,0' && n('x') === 2);
clock += 3600000;
check('…and room again an hour later', N.take('x', 3600000, 2) === 1);
process.exit(failed ? 1 : 0);
