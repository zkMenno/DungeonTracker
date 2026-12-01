// Shared guards for the server hooks (#88, 12 Nov 2026): the one rate limiter and the markup tests. Before this, the
// limiter loop was written out in ddb.pb.js (twice), ddb_utils.js, admin.pb.js and table_utils.js, and TAG in two
// files. Not a hook file (no .pb.js): hooks and the other *_utils.js files require() it. No PocketBase globals at the
// top level, so tools/test/table-utils.js can still load table_utils.js (which requires this) with plain node (there
// __hooks isn't set, and the require is relative to the file).

// A "<" that starts a tag, comment or doctype. A plain "<" in text ("HP < 10", "<3") is fine. Used for stored JSON
// (sheets, trackers: ddb_utils.js assertNoMarkup) and roll and turn labels (table_utils.js).
const TAG = /<\s*[a-zA-Z!/?]/;

// Notes are plain text a player types, so they get a looser test than stored JSON: "goblins<orcs" stays possible
// (apitest.py), but anything a browser would read as a tag is refused: a closed tag (<b>, </i>, <img …>) and an
// unclosed one that carries an attribute (<img src=x onerror=…, <svg/onload=…), which turns into a live tag as soon
// as other markup follows it (sweep #70, sweeptest.py). A tag name runs up to a space, "/" or ">", as a
// browser reads it, so <x.y onmouseover=…> counts too; "< b" isn't a tag to a browser, so "if a < b > c" is fine
// (independent review of #88). Linear time in PocketBase (goja runs this pattern on Go's RE2 engine).
// The sheet escapes notes anyway; this is the second lock.
const NOTE_TAG = /<\/?[a-zA-Z][^\s/>]*(?:>|[\s/][^<>]*?(?:>|[^\s/>=]\s*=))/;

// The one rate limiter (code review 1 Nov 2026, #88): the times of the requests in the last `windowMs` under `key` in
// the server's memory ($app.store(), read and written in one atomic setFunc, so requests sent all at once can't slip
// past). True, and this request counted, while fewer than `max` are there; false, nothing counted, once `max` are.
// `alsoOk(times, now)` can add a second condition on the same list (allowRoll's 20 in 10 seconds). Stale keys are
// dropped by one clean-up (table_utils.js sweepStore, every 15 minutes), which needs a row for each new key prefix.
function recent(key, max, windowMs, alsoOk) {
  const now = Date.now(); let ok = true;
  $app.store().setFunc(key, old => {
    const times = String(old || "").split(",").map(Number).filter(t => t && now - t < windowMs);
    if (times.length >= max || (alsoOk && !alsoOk(times, now))) { ok = false; return times.join(","); }
    times.push(now); return times.join(",");
  });
  return ok;
}

module.exports = { TAG, NOTE_TAG, recent };
