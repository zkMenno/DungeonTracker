/// <reference path="../pb_data/types.d.ts" />
// 26 Dec 2026: chests handed out before this day kept character names in table_chests.left.why, also of characters
// deleted since. Hand out stores the character's id and the reason only now, and the screens take a name from the seat
// (pb_hooks/chests_utils.js view), so the stored name and hid go; everything else in left stays.
// A list with anything but objects in it (the app never writes one) is left alone: it would stop the server's start.
// Raw SQL: no hooks or live pings run, and `updated` stays as it was.
// Down: nothing to do. No copy of the names is kept, and the code from before shows such a line as "A seat".
migrate((app) => {
  app.db().newQuery("UPDATE table_chests SET `left` = json_set(`left`, '$.why', json((SELECT json_group_array(json(json_remove(w.value, '$.name', '$.hid')))"
    + " FROM json_each(table_chests.`left`, '$.why') w))) WHERE json_valid(`left`) AND json_type(`left`, '$.why') = 'array'"
    + " AND NOT EXISTS (SELECT 1 FROM json_each(table_chests.`left`, '$.why') x WHERE x.type != 'object')").execute();
}, (app) => {});
