// Unit test of the pure parts of server/pb_hooks/table_utils.js (shared rolling): input checks, fair dice, the 24 h /
// 30-entry feed trim and the DM-only stub. Plain node, no server. Run: node tools/test/table-utils.js
// (part of bash tools/test.sh lint). Prints PASS/FAIL per check and exits non-zero on a failure.
const u = require('../../server/pb_hooks/table_utils.js'), { randomInt } = require('crypto');
let failed = 0;
const check = (n, c, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = b => { try { u.checkRoll(b); return false; } catch (_) { return true; } };
const rnd = k => Array.from({ length: k }, () => randomInt(10)).join('');

// ── input checks ──
const ok = u.checkRoll({ table: 'abcdefghij12345', dice: [{ n: 1, s: 20 }, { n: 2, s: 6, min: 2 }], mode: 'adv', mod: 5, label: 'Longsword\nattack', kind: 'attack' });
check('a good roll passes, cleaned (label on one line, defaults filled)', ok.to === 'table' && ok.label === 'Longsword attack' && ok.dice[1].min === 2 && ok.character === '');
check('refused: no dice, 7 groups, more than 40 dice', throws({ dice: [] }) && throws({ dice: Array(7).fill({ n: 1, s: 6 }) }) && throws({ dice: [{ n: 20, s: 6 }, { n: 20, s: 6 }, { n: 1, s: 6 }] }));
check('refused: odd sides, n of 0 or 21, a min of 0 or s', throws({ dice: [{ n: 1, s: 7 }] }) && throws({ dice: [{ n: 0, s: 6 }] }) && throws({ dice: [{ n: 21, s: 6 }] })
  && throws({ dice: [{ n: 1, s: 6, min: 0 }] }) && throws({ dice: [{ n: 1, s: 6, min: 6 }] }));
check('refused: advantage without 1d20 first, a modifier past ±50 or not whole', throws({ dice: [{ n: 2, s: 6 }], mode: 'adv' }) && throws({ dice: [{ n: 1, s: 20 }], mod: 51 })
  && throws({ dice: [{ n: 1, s: 20 }], mod: 1.5 }) && throws({ dice: [{ n: 1, s: 20 }], mode: 'super' }));
check('refused: an HTML tag or 81 characters in the label, an unknown kind, to or key', throws({ dice: [{ n: 1, s: 6 }], label: 'x<img src=x>' }) && throws({ dice: [{ n: 1, s: 6 }], label: 'x'.repeat(81) })
  && throws({ dice: [{ n: 1, s: 6 }], label: '<img/src=x onerror=alert(1)>' }) && throws({ dice: [{ n: 1, s: 6 }], label: 'a</b>' }) && throws({ dice: [{ n: 1, s: 6 }], kind: 'evil' }) && throws({ dice: [{ n: 1, s: 6 }], to: 'everyone' }) && throws({ dice: [{ n: 1, s: 6 }], look: 'BAD KEY' }) && throws({ dice: [{ n: 1, s: 6 }], table: '../x' }));
check('a plain "<" in a label is fine', !throws({ dice: [{ n: 1, s: 6 }], label: 'HP < 10' }));

// ── fair dice ──
const counts = Array(7).fill(0);
for (let i = 0; i < 60000; i++) counts[u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 6 }] }), rnd).vals[0][0]]++;
check('d6: only 1–6, each face close to a sixth (60,000 rolls)', counts[0] === 0 && counts.slice(1).every(c => Math.abs(c - 10000) < 600), counts.slice(1));
const big = u.rollGroups(u.checkRoll({ dice: [{ n: 20, s: 100 }] }), rnd).vals[0];
check('d100: values 1–100', big.every(v => v >= 1 && v <= 100));
let advOk = true, disOk = true;
for (let i = 0; i < 500; i++) {
  const a = u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 20 }], mode: 'adv', mod: 2 }), rnd);
  advOk = advOk && a.d20.dice.length === 2 && a.d20.pick === Math.max(...a.d20.dice) && a.total === a.d20.pick + 2;
  const d = u.rollGroups(u.checkRoll({ dice: [{ n: 1, s: 20 }], mode: 'dis' }), rnd);
  disOk = disOk && d.d20.pick === Math.min(...d.d20.dice) && d.total === d.d20.pick;
}
check('advantage keeps the higher d20, disadvantage the lower, total = pick + mod', advOk && disOk);
const fixed = u.rollGroups(u.checkRoll({ dice: [{ n: 4, s: 6, min: 3 }], mod: -1 }), () => '0000');   // every face 1
check('min counts low faces as min, the faces stay as thrown: 4×(1→3) − 1 = 11', fixed.total === 11 && fixed.vals[0].every(v => v === 1), fixed);

// ── feed trim and stub ──
const now = 10 * u.DAY, e = i => ({ id: 'r' + i, at: now - i * 1000 });
const old = [{ id: 'x', at: now - u.DAY - 1 }, ...Array.from({ length: 35 }, (_, i) => e(35 - i))];
const t = u.trimFeed(old, { id: 'new', at: now }, now);
check('trim: older than 24 h gone, the newest 30 kept, the new one last', t.length === u.KEEP && t[t.length - 1].id === 'new' && !t.some(x => x.id === 'x'));
check('trim without a new entry only drops old ones', u.trimFeed([{ at: now - u.DAY - 5 }, { at: now - 5 }], null, now).length === 1);
{ const big = Array.from({ length: 30 }, (_, k) => ({ id: 'b' + k, at: now - k, l: 'x'.repeat(1500) })), tb = u.trimFeed(big, { id: 'nb', at: now, l: 'y' }, now);
  check('trim keeps the feed under 25 000 bytes, dropping the oldest first', JSON.stringify(tb).length <= 25000 && tb[tb.length - 1].id === 'nb' && tb.length < 30); }
{ const c = u.cleanCd({ col: ['#AABBCC', '#112233', '#ffffff'], finish: 'nope', font: 'mono', size: 9, base: 'bone', extra: '<x>' });
  check('a dice set travelling with a roll is cleaned (lower-case hex, known finish, size clamped, nothing extra)', c && c.col[0] === '#aabbcc' && c.finish === 'glossy' && c.size === 1.3 && c.base === 'bone' && !('extra' in c));
  check('…and dropped when its colours aren\'t hex', u.cleanCd({ col: ['red', '#000000', '#ffffff'] }) === undefined && u.cleanCd({ col: ['#000000'] }) === undefined); }
const s = u.stub({ id: 'a', at: 1, by: 'Pip', c: 'c1', k: 'check', l: 'Stealth', g: [{ n: 1, s: 20, v: [17] }], t: 21, mod: 4 });
check('the DM-only stub has who and kind, no label, no numbers', s.h === true && s.by === 'Pip' && !('l' in s) && !('g' in s) && !('t' in s) && !('mod' in s));

// ── turn order (POST /api/tables/turns): checkTurns ──
{ const NOW = Date.UTC(2026, 10, 3), T = b => { try { return u.checkTurns(b, NOW); } catch (_) { return 'refused'; } };
  const good = T({ since: NOW - 60000, round: 2, cur: 1, extra: 'x', list: [{ n: ' Pip\nMossbottom ', t: 17, c: 'abcdefghij12345', z: 1 }, { n: 'Ogre', t: null }] });
  check('turns: a good order passes, cleaned (one-line name, only known keys, at = the server\'s time)', good !== 'refused' && good.list[0].n === 'Pip Mossbottom' && !('z' in good.list[0]) && !('extra' in good) && good.at === NOW && good.list[1].t === null && !('c' in good.list[1]), good);
  check('turns: null, {} or since 0 mean "no fight"', T(null) === null && T({}) === null && T({ since: 0 }) === null);
  check('turns: an empty list is fine (a fight before anyone rolled)', T({ since: NOW, round: 1, cur: 0, list: [] }) !== 'refused');
  const row = { n: 'A', t: 10 }, base = { since: NOW, round: 1, cur: 0, list: [row] };
  const refused = [ 'x', [], { since: 'soon', round: 1, cur: 0, list: [] }, { since: NOW + 2 * u.DAY, round: 1, cur: 0, list: [] }, Object.assign({}, base, { round: 0 }), Object.assign({}, base, { round: 1000 }),
    Object.assign({}, base, { cur: 1 }), Object.assign({}, base, { cur: -1 }), Object.assign({}, base, { list: 'x' }), Object.assign({}, base, { list: Array(31).fill(row) }),
    Object.assign({}, base, { list: [{ n: '', t: 1 }] }), Object.assign({}, base, { list: [{ n: 'x'.repeat(401), t: 1 }] }), Object.assign({}, base, { list: [{ n: '<img src=x onerror=alert(1)>', t: 1 }] }),
    Object.assign({}, base, { list: [{ n: 'A', t: 100 }] }), Object.assign({}, base, { list: [{ n: 'A', t: 1.5 }] }), Object.assign({}, base, { list: [{ n: 'A', t: 1, c: '../x' }] }), Object.assign({}, base, { list: [null] }) ];
  const which = refused.map(T).map((r, i) => r === 'refused' ? -1 : i).filter(i => i >= 0);
  check('turns: refused: not an object, a bad since, round 0 or 1000, cur off the list, 31 rows, an empty / 401-character / tagged name, a bad total or id', !which.length, which);
  // names (review 3 Nov 2026): cut by code points, half an emoji and format characters dropped, '?' if nothing's left
  const N = n => (T(Object.assign({}, base, { list: [{ n, t: 1 }] })) || { list: [{}] }).list[0].n;
  check('turns: a long name is cut to 60 characters, not refused', N('x'.repeat(61)) === 'x'.repeat(60));
  check('turns: 60 emoji stay 60 whole emoji (cut by code points, never in half)', N('🐉'.repeat(70)) === '🐉'.repeat(60));
  check('turns: half an emoji (a lone surrogate) and the broken-character sign are dropped', N('Ogre 🐉'.slice(0, -1)) === 'Ogre' && N('Ogre\ufffd') === 'Ogre' && N('\udc09Imp') === 'Imp');
  check('turns: zero-width and right-to-left characters are taken out', N('Gob\u200blin\u202e') === 'Goblin' && N('\ufeffBoss') === 'Boss');
  check('turns: a name of only zero-width characters becomes "?"', N('\u200b\u200c\u200d') === '?');
  // the clean-up's test (table_utils turnsStale, used by clearStaleTurns in the 15-minute cron)
  check('turns: the clean-up clears a fight untouched for 6 hours, or one without a time, and keeps a recent one',
    u.turnsStale({ since: 1, at: NOW - 6 * 3600000 - 1 }, NOW) && u.turnsStale({ since: 1 }, NOW) && u.turnsStale(null, NOW) && !u.turnsStale({ since: 1, at: NOW - 3600000 }, NOW));
  check('turns: 30 rows of the longest names still fit the field', T(Object.assign({}, base, { list: Array(30).fill({ n: 'x'.repeat(60), t: -50, c: 'abcdefghij12345' }) })) !== 'refused');
  check('…but not 30 rows of 60 emoji (past the field\'s 4,000 bytes): refused, not cut', T(Object.assign({}, base, { list: Array(30).fill({ n: '🐉'.repeat(30), t: 1 }) })) === 'refused'); }

// ── the rate limits (one shared limiter since 1 Nov 2026): the same numbers as before ──
// a stand-in for PocketBase's $app.store() (get / set / setFunc), so the limiter runs in plain node
{ const mem = new Map(); global.$app = { store: () => ({ get: k => mem.get(k), set: (k, v) => mem.set(k, v), setFunc: (k, f) => { const v = f(mem.get(k)); mem.set(k, v); return v; } }) };
  const runs = (f, n) => Array.from({ length: n }, () => f()).filter(Boolean).length;
  check('codes: 10 tries in 10 minutes per account, the 11th refused', runs(() => u.allowJoin('j1'), 11) === 10);
  check('code tables: 10 a day per account', runs(() => u.allowMake('m1'), 12) === 10);
  check('DM routes: 6 in 10 minutes per account', runs(() => u.allowDm('d1'), 8) === 6);
  check('turn order: 60 updates a minute per account', runs(() => u.allowTurns('tu1'), 65) === 60);
  check('rolls: 20 in 10 seconds per account (the hour\'s 600 not reached)', runs(() => u.allowRoll('r1'), 25) === 20);
  check('sharing: 15 a minute per player at a table', runs(() => u.allowShare('t1', 'p1'), 20) === 15);
  check('…and 60 a minute for the whole table, over all its players', runs(() => u.allowShare('t2', 'p' + Math.floor(Math.random() * 1e9)), 70) === 60);
  check('…a refused try isn\'t counted (the per-player list stays at 15)', String(mem.get('roll-tbl:t1:p1')).split(',').length === 15);
  delete global.$app; }

console.log(failed ? failed + ' failed' : 'all table-utils checks passed');
process.exit(failed ? 1 : 0);
