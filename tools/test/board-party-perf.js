// Regression test and micro-benchmark for board_hooks.js party sync (partySafe / partyFor / partyToBoard / partyOf /
// seatOf) and scenes_utils.js storedBytes.
// Why: saving a play record is the hottest server write path; without passing cached sheetFacts and the already-parsed
// play.state through partyFor -> partyToBoard -> partyOf -> seatOf, each save ran 3 sheetFacts queries + store JSON
// parses and re-read + re-parsed up to 256 KB of play.state inside the SQLite write transaction. Similarly, storedBytes
// ran 8 sequential SQLite queries instead of 1.
// Run: node tools/test/board-party-perf.js [--bench]
const B = require('../../server/pb_hooks/board_hooks.js');
const S = require('../../server/pb_hooks/scenes_utils.js');

let ok = true;
const check = (name, cond, got) => {
  ok = ok && !!cond;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || got === undefined ? '' : '  → ' + JSON.stringify(got)));
};

// Mock PocketBase globals used by sheetFacts and storedBytes
global.DynamicModel = function DynamicModel(shape) { Object.assign(this, shape); };
const storeMap = new Map();
const store = {
  get: k => storeMap.get(k) || '',
  set: (k, v) => { storeMap.set(k, v); },
};
global.$app = { store: () => store, logger: () => ({ warn: () => {} }) };

const CHAR_A = 'chra00000000001';
const CHAR_B = 'chrb00000000002';
const CHAR_C = 'chrc00000000003';
const TBL_1 = 'tbl100000000001';
const STAMP = '2026-12-13T10:00:00.000Z';

// Pre-warm store cache for CHAR_A, CHAR_B, CHAR_C so sheetFacts hits the store cache (realistic hot path)
const makeFacts = (id, name, hpMax) => ({
  u: '2026-12-13 09:00:00.000Z', none: false, sy: STAMP, st: STAMP,
  n: name, av: '', mx: hpMax, cur: hpMax, ac: 16, dv: 18, temp: 0, cond: [], at: Date.now(),
});
store.set('seat-facts:' + CHAR_A, JSON.stringify(makeFacts(CHAR_A, 'Aelar', 45)));
store.set('seat-facts:' + CHAR_B, JSON.stringify(makeFacts(CHAR_B, 'Bryn', 38)));
store.set('seat-facts:' + CHAR_C, JSON.stringify(makeFacts(CHAR_C, 'Cora', 32)));

// Build a ~200 KB play.state payload (realistic tracker state with notes/log/spells)
const pad = 'x'.repeat(2000);
const bigStateObj = {
  stamp: STAMP, hp: 31, temp: 5, cond: { Poisoned: true }, conc: 'Bless',
  notes: Array.from({ length: 100 }, (_, i) => ({ id: i, text: pad })),
};
const bigStateJson = JSON.stringify(bigStateObj);
const otherStateJson = JSON.stringify({ stamp: STAMP, hp: 20, temp: 0, cond: {}, conc: null });

// Instrument JSON.parse to count parses of the large play.state string
const origParse = JSON.parse;
let bigStateParses = 0;
let storeParses = 0;
JSON.parse = function wrappedParse(s, ...rest) {
  if (typeof s === 'string') {
    if (s.length > 100000) bigStateParses++;
    else if (s.indexOf('"sy":') >= 0) storeParses++;
  }
  return origParse.call(JSON, s, ...rest);
};

function mkRec(id, data) {
  const map = Object.assign({}, data);
  return {
    id,
    _map: map,
    getString: k => {
      const v = map[k];
      if (v == null) return '';
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    getInt: k => Number(map[k]) || 0,
    set: (k, v) => { map[k] = v; },
  };
}

function makeEnv(seatIds, initialParty, hooks) {
  const counts = { charSql: 0, playMetaSql: 0, playReads: 0, saves: 0, queries: 0 };
  const boardRec = mkRec('brd100000000001', {
    table: TBL_1, party: initialParty, fx: [], tokens: [{ id: CHAR_A, k: 'c', x: 1, y: 1 }], v: 1,
  });
  const charMeta = {
    [CHAR_A]: { updated: '2026-12-13 09:00:00.000Z', name: 'Aelar', portrait: 'p.jpg', visibility: 'party' },
    [CHAR_B]: { updated: '2026-12-13 09:00:00.000Z', name: 'Bryn', portrait: '', visibility: 'party' },
    [CHAR_C]: { updated: '2026-12-13 09:00:00.000Z', name: 'Cora', portrait: '', visibility: 'party' },
  };
  const playMeta = {
    [CHAR_A]: { rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson },
    [CHAR_B]: { rev: 1, updated: '2026-12-13 10:00:00.000Z', state: otherStateJson },
    [CHAR_C]: { rev: 1, updated: '2026-12-13 10:00:00.000Z', state: otherStateJson },
  };
  const app = {
    logger: () => ({ warn: () => {} }),
    db: () => ({
      newQuery: sql => ({
        bind: params => ({
          one: row => {
            counts.queries++;
            if (sql.indexOf('FROM characters') >= 0) {
              counts.charSql++;
              const m = charMeta[params.id];
              if (!m) throw new Error('not found');
              Object.assign(row, m);
            } else if (sql.indexOf('FROM play') >= 0) {
              counts.playMetaSql++;
              const p = playMeta[params.c];
              if (!p) throw new Error('not found');
              row.rev = p.rev;
              row.updated = p.updated;
            }
          },
        }),
      }),
    }),
    findRecordsByFilter: (col, filter, sort, limit, offset, params) => {
      if (col === 'memberships') {
        if (params && params.c) return [mkRec('mem1', { table: TBL_1, character: params.c })];
        if (params && params.t === TBL_1) return seatIds.map((c, i) => mkRec('m' + i, { table: TBL_1, character: c }));
      }
      return [];
    },
    findFirstRecordByFilter: (col, filter, params) => {
      if (col === 'boards' && params && params.t === TBL_1) return boardRec;
      if (col === 'play' && params && params.c) {
        counts.playReads++;
        const p = playMeta[params.c];
        if (!p) throw new Error('not found');
        return mkRec('ply_' + params.c, { character: params.c, rev: p.rev, updated: p.updated, state: p.state });
      }
      throw new Error('not found');
    },
    runInTransaction: fn => { if (hooks && hooks.beforeTx) hooks.beforeTx({ charMeta, playMeta, boardRec }); return fn(app); },
    save: () => { counts.saves++; },
  };
  return { app, boardRec, counts, charMeta, playMeta };
}

// 1. Hot path: play-update with 200 KB state
{
  const keptB = { id: CHAR_B, n: 'Bryn', pic: false, av: '', hp: 38, max: 38, temp: 0, cond: [], conc: null, st: STAMP };
  const { app, boardRec, counts } = makeEnv([CHAR_A, CHAR_B], [keptB]);
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  bigStateParses = 0; storeParses = 0;
  B.partySafe(app, 'play-update', playRec);

  const party = boardRec._map.party;
  const seatA = party.find(x => x.id === CHAR_A);
  const seatB = party.find(x => x.id === CHAR_B);
  check('play-update writes correct seat A values', seatA && seatA.hp === 31 && seatA.temp === 5 && seatA.conc === 'Bless' && seatA.cond.includes('Poisoned'), seatA);
  check('play-update preserves kept seat B', seatB && seatB.hp === 38, seatB);
  check('play-update runs sheetFacts SQL 2x (1 pre-warm + 1 fresh in tx, not 3x)', counts.charSql === 2, counts.charSql);
  check('play-update parses store sheetFacts 2x (not 3x)', storeParses === 2, storeParses);
  check('play-update checks play rev/updated via lightweight SQL and skips full 200 KB read inside tx', counts.playMetaSql === 1 && counts.playReads === 0, counts);
  check('play-update parses 200 KB play.state only once (not 2x)', bigStateParses === 1, bigStateParses);
}

// 2. play create: also avoids re-reading/re-parsing play.state when rev/updated match
{
  const { app, boardRec, counts } = makeEnv([CHAR_A], []);
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  bigStateParses = 0; storeParses = 0;
  B.partySafe(app, 'play', playRec);
  const seatA = boardRec._map.party.find(x => x.id === CHAR_A);
  check('play create writes correct seat A', seatA && seatA.hp === 31 && seatA.conc === 'Bless', seatA);
  check('play create runs 2 sheetFacts SQL, 1 lightweight play meta SQL, 0 full play DB reads', counts.charSql === 2 && counts.playMetaSql === 1 && counts.playReads === 0 && bigStateParses === 1, { counts, bigStateParses });
}

// 3. Multi-seat edge case: seat C not in byId yet must NOT get seat A's facts or playState
{
  const keptB = { id: CHAR_B, n: 'Bryn', pic: false, av: '', hp: 38, max: 38, temp: 0, cond: [], conc: null, st: STAMP };
  const { app, boardRec, counts } = makeEnv([CHAR_A, CHAR_B, CHAR_C], [keptB]);
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  bigStateParses = 0;
  B.partySafe(app, 'play-update', playRec);
  const seatC = boardRec._map.party.find(x => x.id === CHAR_C);
  check('unkept seat C gets its own name and HP (not A\'s)', seatC && seatC.n === 'Cora' && seatC.hp === 20 && seatC.conc === null, seatC);
  check('unkept seat C triggers 1 sheetFacts SQL + 1 full play read (total: 3 charSql, 1 playMetaSql, 1 playRead)', counts.charSql === 3 && counts.playMetaSql === 1 && counts.playReads === 1, counts);
}

// 4. char update: still reads play from DB (playHint is undefined), 1 pre-warm + 1 fresh sheetFacts in tx
{
  const { app, boardRec, counts } = makeEnv([CHAR_A], []);
  const charRec = mkRec(CHAR_A, {});
  bigStateParses = 0;
  B.partySafe(app, 'char', charRec);
  const seatA = boardRec._map.party.find(x => x.id === CHAR_A);
  check('char update reads play from DB and writes seat A', seatA && seatA.hp === 31 && counts.playReads === 1 && counts.charSql === 2, { seatA, counts });
}

// 5. Direct partyToBoard(app, tableId) fallback (no optional params): works and calls sheetFacts once per seat inside tx
{
  const { app, boardRec, counts } = makeEnv([CHAR_A, CHAR_B], []);
  B.partyToBoard(app, TBL_1);
  // 2 pre-warm outside tx + 2 inside tx (1 per seat, not 2 per seat) = 4 total
  check('partyToBoard full rebuild writes both seats with 1 sheetFacts per seat inside tx', boardRec._map.party.length === 2 && counts.charSql === 4, { len: boardRec._map.party.length, charSql: counts.charSql });
}

// 6. R5 concurrency regression: character switches to Private before play-update enters tx -> board NEVER leaks HP/conditions/portrait
{
  const { app, boardRec } = makeEnv([CHAR_A], [], {
    beforeTx: ({ charMeta }) => { charMeta[CHAR_A].visibility = 'private'; },
  });
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  B.partySafe(app, 'play-update', playRec);
  const seatA = boardRec._map.party.find(x => x.id === CHAR_A);
  check('R5: concurrent switch to Private keeps HP/cond/pic off the board', seatA && seatA.priv === true && seatA.hp === undefined && seatA.cond === undefined && seatA.pic === undefined, seatA);
}

// 7. R5 concurrency regression: character switches to Hidden before play-update enters tx -> seat omitted and token removed
{
  const { app, boardRec } = makeEnv([CHAR_A], [], {
    beforeTx: ({ charMeta }) => { charMeta[CHAR_A].visibility = 'hidden'; },
  });
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  B.partySafe(app, 'play-update', playRec);
  const seatA = boardRec._map.party.find(x => x.id === CHAR_A);
  check('R5: concurrent switch to Hidden removes seat and token from board', !seatA && boardRec._map.tokens.length === 0, { party: boardRec._map.party, tokens: boardRec._map.tokens });
}

// 8. Stale play.rev regression: newer play save commits before older play-update enters tx -> board gets newer HP, not stale cached state
{
  const newerStateJson = JSON.stringify({ stamp: STAMP, hp: 12, temp: 0, cond: {}, conc: null });
  const { app, boardRec, counts } = makeEnv([CHAR_A], [], {
    beforeTx: ({ playMeta }) => { playMeta[CHAR_A] = { rev: 6, updated: '2026-12-13 10:00:01.000Z', state: newerStateJson }; },
  });
  const olderPlayRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  B.partySafe(app, 'play-update', olderPlayRec);
  const seatA = boardRec._map.party.find(x => x.id === CHAR_A);
  check('stale play.rev falls back to DB read inside tx and writes newer HP (12, not 31)', seatA && seatA.hp === 12 && seatA.conc === null && counts.playReads === 1, { seatA, counts });
}

// 9. scenes_utils.js storedBytes runs a single SQL query instead of 8
{
  let qCount = 0;
  let lastSql = '';
  const mockApp = {
    db: () => ({
      newQuery: sql => {
        qCount++;
        lastSql = sql;
        return {
          bind: () => ({
            one: row => { row.n = 1745; },
          }),
        };
      },
    }),
  };
  const total = S.storedBytes(mockApp, 'usrdm0000000001');
  check('storedBytes runs exactly 1 SQL query and returns total', qCount === 1 && total === 1745, { qCount, total });
  check('storedBytes query includes all 8 tables',
    ['board_handouts', 'board_scenes', 'board_stickers', 'board_maps', 'foe_pics', 'table_pics', 'item_pics', 'npcs'].every(t => lastSql.includes(t)),
    lastSql);
}

if (process.argv.includes('--bench')) {
  JSON.parse = origParse; // remove instrumentation overhead for timing
  const keptB = { id: CHAR_B, n: 'Bryn', pic: false, av: '', hp: 38, max: 38, temp: 0, cond: [], conc: null, st: STAMP };
  const { app } = makeEnv([CHAR_A, CHAR_B], [keptB]);
  const playRec = mkRec('plyA', { character: CHAR_A, rev: 5, updated: '2026-12-13 10:00:00.000Z', state: bigStateJson });
  // Warmup
  for (let i = 0; i < 20; i++) B.partySafe(app, 'play-update', playRec);
  const N = 500;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) B.partySafe(app, 'play-update', playRec);
  const dtNs = Number(process.hrtime.bigint() - t0);
  console.log(`BENCH partySafe(play-update, 200KB): ${(dtNs / N / 1000).toFixed(1)} us/op (${N} ops)`);
}

console.log(ok ? 'ALL PASS' : 'SOME FAILED');
process.exit(ok ? 0 : 1);
