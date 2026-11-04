/// <reference path="../pb_data/types.d.ts" />
// 4 Nov 2026: a stored character (characters.data) may be up to 512 KB (524,288 bytes), was 300 KB (Menno, 13:45).
// Why: since sheet format v5 the engine also keeps every item's own D&D Beyond description (plain text, for the item
// tooltips on the Gear tab), and the Grow tab keeps the next levels' features. Most sheets stay at 30–150 KB, but a
// homebrew-heavy inventory on a multiclass caster could pass 300 KB, and then the server refused the whole sync. At
// 512 KB the engine never needs to cut a normal sheet; only a freak one gets its item texts shortened first (engine
// §1 fitData, aiming under 460 KB), and one still too big gets a plain "too big to store" message (web/sheet-boot.js).
// Memory stays fine on the 512 MB server: a record is read one at a time, and 50 characters per account (ddb.pb.js)
// still bounds what one account can store.
// The applied 1762000000_review_hardening.js (which set 300 KB) is left as it was; this one moves the limit on.
// Down: back to 300,000 bytes.
migrate((app) => {
  const ch = app.findCollectionByNameOrId("characters");
  ch.fields.getByName("data").maxSize = 524288;
  app.save(ch);
}, (app) => {
  const ch = app.findCollectionByNameOrId("characters");
  ch.fields.getByName("data").maxSize = 300000;
  app.save(ch);
});
