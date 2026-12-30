// The request's own session, checked against the database (#1207). PocketBase checks a token once, when a request
// arrives; the body can come in much later, and another request can end every session of the account meanwhile. A route
// that answers with a new token, or changes the account, asks live() first, and again inside the transaction that saves:
// the account as stored now, or a 401 when the session the request came with is over.
// Not a hook file (no .pb.js); each handler require()s it, because handlers run in their own JS VMs.
module.exports.live = function live(app, e) {
  let r = null; try { r = app.findRecordById(e.auth.collection().name, e.auth.id); } catch (_) {}
  if (!r || r.tokenKey() !== e.auth.tokenKey()) throw new UnauthorizedError("{{plain:server.account.sessionOver}}");
  return r;
};
