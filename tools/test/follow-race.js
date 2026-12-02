// follow() (web/sw-register.js) reads a live record only once its subscription is live (#528). It used to read first
// and subscribe at the same moment: a change that landed after the read but before the server had the subscription
// reached neither, so the sheet missed a roll to the DM made right after it opened (e2e-verifyparty under load), until
// the next reconnect. Here a fake PocketBase holds the subscription back, a change lands in that gap, and the record
// the callback ends with must be the changed one. No server, no browser.
// Run: node tools/test/follow-race.js (or bash tools/verify.sh follow-race).
'use strict';
const fs = require('fs'), path = require('path');
let fails = 0;
const check = (name, ok, got) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || got === undefined ? '' : '  → ' + JSON.stringify(got))); };
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'sw-register.js'), 'utf8');
const m = src.match(/\/\/ <follow>\n([\s\S]*?)\/\/ <\/follow>/);
check('follow() sits between its markers in web/sw-register.js', !!m);
if (!m) process.exit(1);
const win = {}; new Function('window', m[1])(win);
const tick = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // The fake: one record; a change is sent to the subscribers registered at that moment; subscribe() is acknowledged
  // only when the test lets it (the POST /api/realtime round trip).
  let rec = { v: 1 }, subs = [], ack;
  const pb = {
    realtime: { isConnected: true, subscribe: () => Promise.resolve(() => Promise.resolve()) },
    collection: () => ({ subscribe: (id, fn) => new Promise(res => { ack = () => { subs.push(fn); res(() => Promise.resolve()); }; }) }),
  };
  const change = v => { rec = { v }; subs.forEach(fn => fn({ record: rec })); };
  let seen = null;
  win.follow(pb, 'roll_feeds', 'f1', { read: alive => Promise.resolve().then(() => { if (alive()) seen = rec.v; }), on: e => { seen = e.record.v; } });
  await tick(10);
  change(2);            // lands while the subscription isn't live yet
  ack(); await tick(10);
  check('a change between opening and the live subscription still reaches the page', seen === 2, { seen });
  change(3); await tick(10);
  check('…and later changes come through the subscription', seen === 3, { seen });
  process.exit(fails ? 1 : 0);
})();
