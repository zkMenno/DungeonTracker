/// <reference path="../pb_data/types.d.ts" />
// 1 Jan 2027 (#1234): a fight untouched for 6 hours keeps the DM's whole order (foe_fights.turns_dm), so the DM can go on
// with it. From now on a character that leaves goes from such a paused order (pb_hooks/table_utils.js pausedSeats). This
// does the same once for the orders paused before: rows of characters without a seat at the table go, and a leftover that
// isn't a whole order is emptied. A table with a fight on is left alone.
// Down: nothing. The rows are of characters that left; no code needs them back.
migrate((app) => {
  const rows = arrayOf(new DynamicModel({ id: "" }));
  app.db().newQuery("SELECT f.id FROM foe_fights f JOIN tables t ON t.id = f.`table` WHERE f.turns_dm IS NOT NULL AND f.turns_dm NOT IN ('', 'null')"
    + " AND (t.turns IS NULL OR t.turns IN ('', 'null'))").all(rows);
  for (const r of rows) {
    const f = app.findRecordById("foe_fights", r.id); let o = null; try { o = JSON.parse(f.getString("turns_dm") || "null"); } catch (_) {}
    let now = null;
    if (o && o.full && Array.isArray(o.list)) {
      const seats = new Set(app.findRecordsByFilter("memberships", "table = {:t}", "", 0, 0, { t: f.getString("table") }).map(m => m.getString("character")));
      const stays = x => !x.c || seats.has(x.c), list = o.list.filter(stays); if (list.length === o.list.length) continue;
      now = Object.assign({}, o, { cur: o.list.slice(0, o.cur).filter(stays).length % (list.length || 1), list });
    }
    f.set("turns_dm", now); app.save(f);
  }
}, (app) => {});
