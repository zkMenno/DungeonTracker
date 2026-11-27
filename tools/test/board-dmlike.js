// Who counts as the DM on the board's server side (server/pb_hooks/board_hooks.js dmLike; #292, #410 item 1).
// Why: the co-DM acts like the DM only while seated at the table, as server/board_maps.go dmLike and the read rules
// already say. If the clean-up when a co-DM leaves (board.pb.js codmOnLeave) ever failed, tables.codm would still name
// them, and before #410 the JS side trusted that name alone. Each check fails without its rule.
// Run: node tools/test/board-dmlike.js (plain node, no server).
const B = require('../../server/pb_hooks/board_hooks.js');
let ok = true;
const check = (n, c, got) => { ok = ok && !!c; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || got === undefined ? '' : '  → ' + JSON.stringify(got))); };
const T = { id: 'tbl000000000001', getString: k => ({ dm: 'usrdm0000000001', codm: 'usrco0000000001' })[k] || '' };
const app = seatedIds => ({ findFirstRecordByFilter: (c, f, p) => { if (c === 'memberships' && p.t === T.id && seatedIds.includes(p.me)) return {}; throw new Error('not found'); } });
check('the DM is DM-like, seated or not', B.dmLike(T, 'usrdm0000000001', app([])) === true);
check('the co-DM seated at the table is DM-like', B.dmLike(T, 'usrco0000000001', app(['usrco0000000001'])) === true);
check('the co-DM no longer seated is not (the leave clean-up failed)', B.dmLike(T, 'usrco0000000001', app([])) === false);
check('a seated player who isn\'t the co-DM is not', B.dmLike(T, 'usrpl0000000001', app(['usrpl0000000001'])) === false);
check('nobody is DM-like at a table without a DM', B.dmLike({ id: T.id, getString: k => k === 'codm' ? 'usrco0000000001' : '' }, 'usrco0000000001', app(['usrco0000000001'])) === false);
console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
