# Security: what we protect, and from whom

For specs, reviews and anyone who finds a problem. It says what matters here, so a reviewer is strict where it counts and
relaxed where it doesn't. The measures themselves are in `README.md` "Security". No open problem is ever described here:
this repository is public.

**Found a problem?** Write to support@dungeontracker.com. Please don't open a public issue for it.

## What we protect, most important first
1. **Accounts:** sign-ins, email addresses, staff access.
2. **What a player keeps private:** a Private or Hidden sheet, notes, rolls to the DM only, a secret item from the DM.
3. **What the DM hasn't shown yet:** hidden enemies and maps, what is under fog, drafts.
4. **Saves:** nobody else changes a sheet, and nothing a player did gets lost.
5. **The service:** one small server and a daily email limit that everybody shares.

## From whom
- **A curious player at the same table.** The likeliest one: signed in, seated, reading the network answers. What the
  screen hides, the server must not send.
- **A signed-out visitor or a script:** public sheets and sign-in pages only, within the rate limits.
- **A former member:** someone who left the table, the campaign or the DM's chair loses access with it.
- **Text from outside:** names, notes and D&D Beyond data are never trusted as markup.

Not our fight: someone who holds the player's unlocked phone, or a DM who cheats at their own table.

## Public on purpose
- A sheet its owner set to Public, without the notes.
- At a table: a seated character's name (not a Hidden one's), the HP and conditions of a shared sheet, and the enemies the DM
  shows.
- This code and its history. The characters and accounts in the tests are invented, for a local server.

## Rules of thumb
- Check on the server, by who is asking, for every record and every copy of it (lists, live updates, exports, settings).
- Not allowed and not there give the same answer.
- When unsure who may see something, the smaller group may.
- Our scale is a few tables at a time: a guard for thousands of requests a second is not needed, a guard against one person
  using up the email limit is.
