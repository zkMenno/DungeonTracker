// A press counts once (#1202; spec: project doc claude/once-keys-spec.md). The page sends a random key with each press,
// in the body as `once` (web/sw-register.js onceSend); when no answer came it sends the same key again. The route asks
// seen() inside its transaction, after its own checks on who may do this, and calls keep() only where it saves: a
// refused press leaves no key and can be tried again. The key is stored in the same transaction as the change
// (once_keys, UNIQUE), so there is never one without the other, also after a server restart.
// A body without `once` (a page from before this, or a script) counts every time, as it always did.
// Two real presses have two keys. Stored: a hash of the sender, the route and the key, nothing readable.
// A press that makes a record of its own (#1207) stores no key: idOf() makes the record's id from the press (sender, route,
// table and key), and made() finds that record on a repeat, also after more than an hour. The route asks made() inside its
// transaction, after its own checks on who may do this and before its limits; the primary key is the last guard. Without
// `once` the id is "", and PocketBase makes one as always. The same in Go: server/once_id.go (keep the two the same).
const SHAPE = /^[a-z0-9]{20}$/;
function hash(e, route, ...more) {
  const k = (e.requestInfo().body || {}).once;
  if (k === undefined || k === null) return "";
  if (typeof k !== "string" || !SHAPE.test(k)) throw new BadRequestError("once: 20 small letters and digits");
  return $security.sha256([e.auth.collection().name, e.auth.id, route, ...more, k].join("|"));
}
const has = (tx, k) => !!k && tx.countRecords("once_keys", $dbx.hashExp({ k })) > 0;
function put(tx, k) { if (!k) return; const r = new Record(tx.findCollectionByNameOrId("once_keys")); r.set("k", k); tx.save(r); }
const seen = (tx, e, route) => has(tx, hash(e, route)), keep = (tx, e, route) => put(tx, hash(e, route));
const idOf = (e, route) => hash(e, route, String((e.requestInfo().body || {}).table || "")).slice(0, 15);
const made = (tx, e, route, col) => { const id = idOf(e, route); if (!id) return null; try { return tx.findRecordById(col, id); } catch (_) { return null; } };
module.exports = { seen, keep, hash, idOf, made, has, put };   // (has, put: a hash of something else that must be known for an hour: scenes.pb.js, a board as a load left it)
