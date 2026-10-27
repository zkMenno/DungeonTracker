/// <reference path="../pb_data/types.d.ts" />
// 27 Oct 2026: fixes from the code, security and scale reviews (claude/code-review-27oct.md in the project).
//
// 1. Link-only public sheets. "Anyone signed in who has the link" is what the app promises, but a public sheet could
//    be found by simply listing every public character (and their trackers and story notes). Now a list only returns
//    someone else's public character when the request names it: query h=<handle> and d=<D&D Beyond id>, which is the
//    sheet link itself. Its tracker and "own" notes need query c=<character record id>, which only someone who
//    opened the sheet knows. Viewing one record by its id (and realtime on play/<id>) stays as it was: the 15-character
//    id is the key. Owners and party members are unaffected.
// 2. Party = verified characters in the same campaign, and that now includes characters shared with everyone
//    (visibility "public" is more open than "party", so it shouldn't hide a sheet from the party list).
// 3. Party notes need a real campaign: before, every verified character without a campaign shared one empty "" log.
// 4. Size limits that fit real use: sheets are 30–120 KB (limit 300 KB, was 4 MB), trackers about 2 KB (limit 100 KB,
//    was 1 MB). Huge records could run the 512 MB server out of memory.
// 5. Indexes for the queries that would otherwise read the whole table: the home page's party list (campaign), the
//    verify flow (ddb_id) and the data export (notes by author). Measured: 258 ms → 1 ms at 10,000 characters.
// 6. Request logs keep only warnings and errors (refused or failed requests, still with IP, still 5 days, as on
//    /legal.html), not every page and file served: at 1,000 players online that was 1.5–3 GB a day.
// 7. Backups: 3 kept instead of 7 (each is a full copy on the same disk), made at 10:00 UTC instead of 03:15, which
//    is evening game time in the US.
// Up: applies all of the above. Down: puts back the rules, limits and settings of 1761000000_schema.js.
const RULES = (pub, cpub, partyVis) => {
  const OWN = 'owner = @request.auth.id';
  const PARTY = `(${partyVis("visibility")} && verified = true && campaign != "" && @collection.characters.owner ?= @request.auth.id`
    + ' && @collection.characters.verified ?= true && @collection.characters.campaign ?= campaign)';
  const C_OWN = 'character.owner = @request.auth.id';
  const C_PARTY = `(${partyVis("character.visibility")} && character.verified = true && character.campaign != "" && @collection.characters.owner ?= @request.auth.id`
    + ' && @collection.characters.verified ?= true && @collection.characters.campaign ?= character.campaign)';
  const PUB_VIEW = '(visibility = "public" && @request.auth.id != "")', C_PUB_VIEW = '(character.visibility = "public" && @request.auth.id != "")';
  return { OWN, PARTY, C_OWN, C_PARTY, PUB_VIEW, C_PUB_VIEW, PUB_LIST: pub, C_PUB_LIST: cpub };
};
migrate((app) => {
  const R = RULES(
    '(visibility = "public" && @request.auth.id != "" && @request.query.h = handle && @request.query.d = ddb_id)',
    '(character.visibility = "public" && @request.auth.id != "" && @request.query.c = character)',
    f => `${f} != "private"`);
  const ch = app.findCollectionByNameOrId("characters");
  ch.listRule = `${R.OWN} || ${R.PARTY} || ${R.PUB_LIST}`;
  ch.viewRule = `${R.OWN} || ${R.PARTY} || ${R.PUB_VIEW}`;
  ch.fields.getByName("data").maxSize = 300000;
  ch.indexes = ch.indexes.filter(i => !/idx_characters_(campaign|ddb)\b/.test(i)).concat([
    "CREATE INDEX idx_characters_campaign ON characters (campaign)",
    "CREATE INDEX idx_characters_ddb ON characters (ddb_id)",
  ]);
  app.save(ch);

  const play = app.findCollectionByNameOrId("play");
  play.listRule = `${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_LIST}`;
  play.viewRule = `${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_VIEW}`;
  play.fields.getByName("state").maxSize = 100000;
  app.save(play);

  const PARTY_MEMBER = 'campaign != "" && @collection.characters.owner ?= @request.auth.id && @collection.characters.verified ?= true && @collection.characters.campaign ?= campaign';
  const notes = app.findCollectionByNameOrId("notes");
  notes.listRule = `(scope = "own" && (${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_LIST})) || (scope = "party" && ${PARTY_MEMBER})`;
  notes.viewRule = `(scope = "own" && (${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_VIEW})) || (scope = "party" && ${PARTY_MEMBER})`;
  notes.createRule = `author = @request.auth.id && ((scope = "own" && ${R.C_OWN}) || (scope = "party" && ${R.C_OWN} && character.verified = true && character.campaign != "" && campaign = character.campaign))`;
  notes.indexes = notes.indexes.filter(i => !/idx_notes_author\b/.test(i)).concat(["CREATE INDEX idx_notes_author ON notes (author)"]);
  app.save(notes);

  const s = app.settings();
  s.logs.minLevel = 4;                                        // warnings and errors only (slog: info 0, warn 4, error 8)
  s.backups.cron = "0 10 * * *"; s.backups.cronMaxKeep = 3;
  app.save(s);
}, (app) => {
  const R = RULES('(visibility = "public" && @request.auth.id != "")', '(character.visibility = "public" && @request.auth.id != "")', f => `${f} = "party"`);
  const ch = app.findCollectionByNameOrId("characters");
  ch.listRule = ch.viewRule = `${R.OWN} || ${R.PARTY} || ${R.PUB_LIST}`;
  ch.fields.getByName("data").maxSize = 4000000;
  ch.indexes = ch.indexes.filter(i => !/idx_characters_(campaign|ddb)\b/.test(i));
  app.save(ch);
  const play = app.findCollectionByNameOrId("play");
  play.listRule = play.viewRule = `${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_LIST}`;
  play.fields.getByName("state").maxSize = 1000000;
  app.save(play);
  const PM = '@collection.characters.owner ?= @request.auth.id && @collection.characters.verified ?= true && @collection.characters.campaign ?= campaign';
  const notes = app.findCollectionByNameOrId("notes");
  notes.listRule = notes.viewRule = `(scope = "own" && (${R.C_OWN} || ${R.C_PARTY} || ${R.C_PUB_LIST})) || (scope = "party" && ${PM})`;
  notes.createRule = `author = @request.auth.id && ((scope = "own" && ${R.C_OWN}) || (scope = "party" && ${R.C_OWN} && character.verified = true && campaign = character.campaign))`;
  notes.indexes = notes.indexes.filter(i => !/idx_notes_author\b/.test(i));
  app.save(notes);
  const s = app.settings();
  s.logs.minLevel = 0; s.backups.cron = "15 3 * * *"; s.backups.cronMaxKeep = 7;
  app.save(s);
});
