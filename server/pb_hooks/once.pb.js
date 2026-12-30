/// <reference path="../pb_data/types.d.ts" />
// One-time keys (once_utils.js, #1202) go after an hour: a page sends a key again within a minute, then drops it.
cronAdd("once-keys-cleanup", "41 * * * *", () => {
  const cut = new Date(Date.now() - 3600000).toISOString().replace("T", " ");
  try { $app.db().newQuery("DELETE FROM once_keys WHERE created < {:c}").bind({ c: cut }).execute(); } catch (err) { console.log("once keys: " + err); }
});
