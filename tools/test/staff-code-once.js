// The emailed staff code signs in once (#1207): server/pb_hooks/admin.pb.js, POST /api/admin/login/verify. Two requests
// with one ticket that both pass the code check before either has used the ticket up are a gap of microseconds: a real
// server hit it 5 times in 100. So here the second request runs in the middle of the first one's code check.
// Run: node tools/test/staff-code-once.js (part of bash tools/test.sh lint). Prints PASS/FAIL, exits non-zero on a failure.
const fs = require('fs'), path = require('path');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const HOOKS = path.join(__dirname, '../../server/pb_hooks'), ID = 'T'.repeat(40), mem = new Map(), routes = {};
let middle = null, sessions = 0;   // middle: what happens inside the next code check
const staff = { id: 'staff0000000001', tokenKey: () => 'key', getString: k => k === 'totp_secret' ? '' : 'x', email: () => 'x@example.test', newAuthToken: () => 'session' + (++sessions) };
global.__hooks = HOOKS;
global.BadRequestError = class extends Error {};
global.$security = { equal: (a, b) => { const m = middle; middle = null; if (m) m(); return a === b; } };
global.$app = { findRecordById: () => staff,
  store: () => ({ get: k => mem.get(k), set: (k, v) => mem.set(k, v), setFunc: (k, f) => mem.set(k, f(mem.get(k))), remove: k => mem.delete(k) }) };
const U = require(path.join(HOOKS, 'admin_utils.js')); U.log = () => {}; U.failed = () => {};   // (the log and the staff mails aren't this test's)
const src = fs.readFileSync(path.join(HOOKS, 'admin.pb.js'), 'utf8'), at = src.indexOf('routerAdd("POST", "/api/admin/login/verify"');   // this one route
new Function('routerAdd', 'require', src.slice(at, src.indexOf('\n});', at) + 4))((m, p, f) => { routes[m + ' ' + p] = f; }, require);
const verify = code => { try { return routes['POST /api/admin/login/verify']({ requestInfo: () => ({ body: { ticket: ID, method: 'email', code } }), json: (s, b) => b.token }); } catch (e) { return e instanceof BadRequestError ? 'refused' : 'threw ' + e.message; } };
const fresh = () => { mem.clear(); sessions = 0; U.ticketSet(ID, { staff: staff.id, key: 'key', exp: Date.now() + 600000, bad: 0, code: '123456', codeAt: Date.now() }); };

fresh(); check('a right code signs in', verify('123456') === 'session1');
check('…and not again', verify('123456') === 'refused' && sessions === 1, sessions);
fresh(); let second = null; middle = () => { second = verify('123456'); };
const first = verify('123456');
check('the same code in the middle of the first one’s check: one sign-in', sessions === 1 && [first, second].filter(x => x === 'refused').length === 1, [first, second]);
fresh(); check('a wrong code is refused and leaves the ticket for the right one', verify('000000') === 'refused' && verify('123456') === 'session1');
console.log(failed ? 'SOME FAILED' : 'ALL PASS'); process.exit(failed ? 1 : 0);
