
/* ============================================================================
   CHARACTER SHEET ENGINE
   A live D&D play sheet (2024 rules, and the 2014 rest rules where a class differs) built from D&D Beyond data, for one character at a time. It runs in two places:
   as a standalone claude.ai artifact (everything in one HTML page) and in the web app (web/sheet-boot.js sets
   window.SHEET, then loads the same engine as /engine/main.js). This file holds no code: it is the map.

   FILE MAP of a claude.ai page (one self-republishing file; buildDoc() in §21 writes these parts back in this order)
     <style id="theme-css">   theme tokens: colours, fonts, textures (swap to reskin)
     <style id="css">         engine styles, theme-agnostic
     <div id="app">           render() fills it
     <script id="<id>-data">  compact D&D Beyond JSON (written by Sync; <id> = PACK.id)
     <script id="items-data"> SRD 5.2 item list for Gear → ➕ Add item (the web app fetches items.json instead)
     <script id="themes">     THEMES: wording, dice sets, fonts per theme
     <script id="classes">    CLASS_MODULES: class / species rules (resources, derived numbers, roll-sheet rows)
     <script id="pack">       PACK: everything about this character + campaign
     <script id="main">       this engine

   DATA FLOW
     D&D Beyond JSON ──compact()──▶ DATA (stored in the page) ──derive()──▶ D (read-only sheet numbers)
     S  = play state at the table (HP, uses, ammo, coins…): this device's localStorage + the db doc
          play/<PACK.id> (the artifact's db, or PocketBase in the web app), so phone and laptop stay in step.
          Resets to D&D Beyond's numbers after each sync. A sync can bring in only some parts (the player unticks the
          rest, §21 syncPart): DATA keeps its syncedAt (DATA.partAt marks it) and S only takes the parts brought in.
          S.addm = items added in the app, one entry each (removed ones leave a tombstone), merged item by item across
          devices and kept through a sync; they join DATA.inventory (ADDED) until D&D Beyond has them. S.added is
          their mirror (a list, without descriptions) for older pages, party viewers and the change list (§2 addSettle).
          DATA also keeps the player's custom items (in DATA.inventory, custom: true, id "custom-<id>", a container's
          contents by cont) and custom actions (DATA.customActions); derive() turns those and damage-dealing D&D Beyond
          actions (Breath Weapon) into D.featActs, the Combat tab's "Other actions" (§10).
          S.gear = D&D Beyond's items dropped, (un)equipped or (un)attuned here, by inventory id (Gear tab, §2 / §11): laid over
          its items in DATA.inventory (DDB_INV keeps them as D&D Beyond has them); kept through a sync until D&D
          Beyond changes that item too.
          S.plan = the player's plan on the Grow tab (§11b, §3 keepPlan): the ★ pathway and per-level picks, plain
          text, merged entry by entry across devices and kept through a sync (like S.addm).
     ui = this device's view prefs (tab, roll mode, dice set, card and section order).
     The Notes tab lists every difference between S and the synced numbers, to type into D&D Beyond.
     Wild Magic surge-table rows from the owner's own D&D Beyond sheet: this device only, key <PACK.id>-surge-<id>
     (SURGE_KEY, §2), written on the owner's sync, never in DATA (DATA reaches shared and copied sheets).

   RENDERING AND EVENTS
     Panels are HTML strings (render() / paint*()). Text is passed through linkify() (glossary terms become
     tappable) and decorate() (dice, DCs, distances get type styling), both in one walk: markText(). One delegated
     click handler (§20) dispatches on data-act and a few other data-* attributes. Roll results show in #dock as cards.

   EXTENDING
     New character: a pack (packs/<name>.js, see bare.js's header) + that character's data. Most characters need no
     pack of their own (packs/bare.js). New class or species rules: a CLASS_MODULES entry (src/classes.js) can add
       derive(x)      numbers merged into D (attacksPerAction takes the highest, so Extra Attack never stacks)
       resources(D)   trackers: pips (default), a points pool, an on/off toggle (Rage) and quick buttons (Focus)
       riders(w, c)   extra damage on a hit (Sneak Attack, Rage, Divine Smite…): auto, optional, or paid from a resource
       checkRows(k)   extra rows on a check or save sheet
     and the engine builds rests, the change list, glossary hooks and combos from them. New theme: a THEMES entry +
     #theme-css tokens. A new core feature belongs here; anything that names one character's weapon, feat or
     campaign belongs in its pack.

   CONVENTIONS
     Built in metric (1.5 m per 5 ft, 0.45 kg per lb); feet and pounds are a display pass on request (§3b). sgn(n) formats +n/−n. esc() everything that came from data.
     Action buttons sit on the right. Hit rolls are blue (--sea), damage red (--hp). Motion is skipped when
     the OS asks for reduced motion.

   SOURCE FILES (src/engine/, joined in name order by tools/build.js into this one script; themes.js, classes.js
   and the pack load before it, and every file shares one global scope)
      00-header             this map                         11-gear-and-traits    gear (+ Add item, item tooltips), traits panels
      01-model              compact() and derive()           11b-grow              📈 Grow: next levels, pathways, dips, the plan
                                                             12-header             vitals tiles and their drawers
      02-boot               DATA, D, modules, resources      13-render             the page, built once
      03-play-state         S, ui, save                      14-jump-and-order     ↕ Sections and card order
      03b-units             metric or imperial (unitPass)
      04-dice               rolls, the roll dock             15-tabs               tabs, arrows, keys, swipes
      05-action-animations  bursts before a roll lands       16-glossary           terms and their bubbles
      06-3d-dice            three.js dice and dice sets      17-dialog-and-notes   confirm dialog, notes, party log
      06b-throw-dice        Throw it yourself (FEATURES)
      06c-own-dice          My own dice: typed-in real dice
      06d-sounds            sounds: dice, actions, nat 20/1, uploads
      07-boosts             inspiration and blessings        18-menu               ☰ menu, look picker, dice sets
                                                             18b-dice-maker        ☰ → Dice sets → Make your own
                                                             18c-drawers           drag, box sizing, scroll trap
                                                             18d-quickroll         🎲 Quick roll, free roll
                                                             18e-rests             short and long rests
      08-roll-flow          hit → damage, riders, checks     19-ammo-coins-touch   arrows, coins, touch, keys
      08b-spells            Spells tab and casting           20-events             one delegated click handler
      08c-class-flows       surges, Wild Surge, give Bardic Insp.
      09-combos             combo recipes (pack or auto)     21-sync               D&D Beyond sync
      10-panels             stats, combat, resources        22-move               📦/📥 claude.ai → web app
      12b-conditions        conditions, roll effects         23-shared-rolls       rolling with the table (web app)
      12c-companions        🐾 companion cards               23b-turns             the DM's turn order on the sheet
                                                             23c-handouts          the DM's handouts on the sheet
                                                             98-pref-stats         which settings players pick (web app)
                                                             99-start              start-up: runs last, starts the page
     Order matters: top-level code runs as each file loads, and constants are used by later files, so new code
     goes in the section it belongs to. Functions can call ones defined in later files (they run after load).
   ============================================================================ */
