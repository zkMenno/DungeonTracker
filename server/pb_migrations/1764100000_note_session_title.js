/// <reference path="../pb_data/types.d.ts" />
// 18 Nov 2026 (Menno): a session can have a title as well as, or instead of, a number ("Session 4: The Sunken Crypt",
// or just "The Sunken Crypt"); the date is always shown (the note's own `at`).
//   stitle   the session's title, plain text, at most 80 characters; empty for every note from before. The same tag
//            check as the note's text on create and edit (pb_hooks/ddb.pb.js). The session number stays as it was and
//            becomes optional in the app (0: no number).
// The notes rules don't change: the author writes it like the other fields, a party note's title shows to the party
// like its text.
migrate((app) => {
  const c = app.findCollectionByNameOrId("notes");
  c.fields.add(new TextField({ name: "stitle", max: 80 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("notes");
  c.fields.removeByName("stitle");
  app.save(c);
});
