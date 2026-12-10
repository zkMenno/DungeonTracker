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
// a fake clock for follow()'s 2 s wait (#782: the test used to sleep through it); tick lets promises settle
let now = 0; const timers = [];
const clock = { setTimeout: (f, ms) => { timers.push({ at: now + (ms || 0), f }); return timers.length; },
  advance(ms) { now += ms; for (const t of timers.splice(0).sort((a, b) => a.at - b.at)) if (t.at <= now) t.f(); else timers.push(t); } };
const win = {}; new Function('window', 'setTimeout', m[1])(win, clock.setTimeout);
const tick = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // The fake: one record; a change is sent to the subscribers registered at that moment; subscribe() is acknowledged
  // only when the test lets it (the POST /api/realtime round trip).
  let rec = { v: 1 }, subs = [], ack;
  const pb = {
    realtime: { isConnected: true, conns: [], fire() { this.conns.forEach(f => f()); }, subscribe(t, fn) { if (t === 'PB_CONNECT') this.conns.push(fn); return Promise.resolve(() => Promise.resolve()); } },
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

  // A stalled connection (the review of #528): the first read comes after 2 s, not the SDK's 15 s, and once the late
  // subscription is live a second read picks up what changed meanwhile.
  rec = { v: 10 }; subs = []; seen = null;
  win.follow(pb, 'roll_feeds', 'f2', { read: alive => Promise.resolve().then(() => { if (alive()) seen = rec.v; }), on: e => { seen = e.record.v; } });
  clock.advance(1500); await tick(10);
  check('a stalled subscription: no read before 2 s yet', seen === null, { seen });
  clock.advance(500); await tick(10);
  check('…the first read by 2 s', seen === 10, { seen });
  change(11); ack(); await tick(10);
  check('…and a change before the late subscription went live still arrives', seen === 11, { seen });

  // A subscription that fails: the record is still read once.
  const pbFail = { realtime: pb.realtime, collection: () => ({ subscribe: () => Promise.reject(new Error('no realtime')) }) };
  let reads = 0; const stop = win.follow(pbFail, 'roll_feeds', 'f3', { read: () => { reads++; return Promise.resolve(); }, on: () => {} });
  await tick(20); stop();
  check('a subscription that fails still gets its read', reads === 1, { reads });
  // have: the record came with the page: no start read.
  let hreads = 0; win.follow(pb, 'tables', 't1', { have: true, read: () => { hreads++; return Promise.resolve(); }, on: () => {} });
  clock.advance(2200); await tick(10); ack();
  check('with have, nothing is read at the start', hreads === 0, { hreads });
  // A read whose answer comes back after a live event (review of #663: a reconnect's read, then a roll right after):
  // the older answer must not replace what the event brought.
  rec = { v: 20 }; subs = []; seen = null; let late;
  win.follow(pb, 'roll_feeds', 'f4', { have: true, read: alive => new Promise(r => { const v = rec.v; late = () => { if (alive()) seen = v; r(); }; }), on: e => { seen = e.record.v; } });
  ack(); await tick(10);
  pb.realtime.fire(); await tick(10);
  change(21); await tick(10); if (late) { late(); await tick(10); }
  check('a read answered after a newer event is dropped', seen === 21, { seen });
  // Two reads that cross on a slow line (#782): the newer one's answer is shown first, then the older one's comes back
  // and must not put the older record back
  { rec = { v: 30 }; subs = []; seen = null; const answers = [];
    win.follow(pb, 'roll_feeds', 'f5', { have: true, read: alive => new Promise(r => { const v = rec.v; answers.push(() => { if (alive()) seen = v; r(); }); }), on: e => { seen = e.record.v; } });
    ack(); await tick(10);
    pb.realtime.fire(); await tick(10);      // a reconnect: read 1, sent while the record is 30
    rec = { v: 31 };                          // a change the subscription missed while the line was down
    pb.realtime.fire(); await tick(10);      // a second reconnect: read 2, sent while it is 31
    answers[1](); await tick(10); answers[0](); await tick(10);
    check('two crossed reads: the older answer arriving last is dropped', seen === 31 && answers.length === 2, { seen, reads: answers.length }); }
  // …the other way round both apply, in order; and a newer read that fails leaves the older answer standing
  { rec = { v: 40 }; subs = []; seen = null; const got = [], answers = [];
    win.follow(pb, 'roll_feeds', 'f6', { have: true, read: alive => new Promise(r => { const v = rec.v; answers.push(ok => { if (ok && alive()) got.push(v); r(); }); }), on: () => {} });
    ack(); await tick(10);
    pb.realtime.fire(); await tick(10); rec = { v: 41 }; pb.realtime.fire(); await tick(10); rec = { v: 42 }; pb.realtime.fire(); await tick(10);
    answers[0](true); await tick(10); answers[1](true); await tick(10);
    check('two reads answered in order: both apply, older then newer', got.join() === '40,41', got);
    answers[2](false); await tick(10);
    check('…a later read that fails takes nothing away', got.join() === '40,41', got); }

  // keepLive's "paused" line (Menno, 9 Dec): time with the page hidden (a locked phone) doesn't count toward the 15 s,
  // so unlocking after minutes doesn't show it while the connection comes back. Fake clock, timers and page.
  { let now = 1e6, look = null; const said = [], ls = {}, doc = { hidden: false }, w2 = {};
    new Function('window', 'setInterval', 'addEventListener', 'dispatchEvent', 'document', 'navigator', 'Date', 'CustomEvent', m[1])(
      w2, f => { look = f; }, (t, f) => { ls[t] = f; }, e => said.push(e.detail.on), doc, { onLine: true }, { now: () => now }, function (t, o) { this.detail = o.detail; });
    const rt = { isConnected: true, hasSubscriptionListeners: () => true, eventSource: {}, reconnectAttempts: 1, pendingConnects: [], connect: () => Promise.resolve() };
    w2.keepLive({ realtime: rt });
    rt.isConnected = false; look();                        // the connection drops as the phone locks
    doc.hidden = true; ls.visibilitychange();
    for (let i = 0; i < 4; i++) { now += 60000; look(); }  // four minutes locked (a browser that still runs timers)
    doc.hidden = false; ls.visibilitychange(); now += 2500; look();
    check('unlocking after minutes: no paused line in the first seconds', !said.includes(false), said);
    now += 16000; look();
    check('…but still missing 15 s after unlocking: the paused line shows', said.includes(false), said); }
  process.exit(fails ? 1 : 0);
})();
