// ── §6b Throw it yourself: the player flicks the 3D dice ───────────────────────────────────────────────────────
// A second way to roll, next to the automatic throw (dice3d, §6). With ☰ → Customise → Dice rolling → "Throw it yourself", the dice
// a roll needs appear resting near the bottom of the screen and wait. The player grabs them (touch or mouse), drags
// and lets go: the release speed and direction set the throw. A tap without a drag gives a gentle toss, and Enter or
// Space throws from the keyboard. "Roll for me" (or Escape) throws them for the player: the same throw from where
// they rest, a little livelier than a tap.
// The numbers are still rolled first, by the roll flows (§8, §8b, §18d, §18e), exactly as before. The throw is worked out
// in full the moment the dice leave the hand (a small 2D table with walls, friction, bounces and dice knocking into
// each other), and the dice's turning is then wound back from the face they must show, so each die rolls naturally
// along its own path and comes to rest showing the value the roll already uses.
// Feature switch: FEATURES.throwDice (below). Off, nothing here runs: the menu row is empty, throwWanted() is false
// and fx() (§5) plays dice3d() as it always did.
// The throw itself (TH, the flight and throwDice) is src/engine/lazy/06b-throw.js, in /engine/dice3d.js with §6's drawing
// (throwWanted checks d3Ready, so it is always there when a throw is wanted).
// Defines: FEATURES, throwOn, throwWanted, rollStyleRow, askAdvRow, rollSpeedRow, setRollSpeed, setRollStyle; throwDice (lazy file).
// Uses: D3, d3Ready, d3Can, DICE_PREVIEW (§6); ui, saveUi (§3); reduceMotion (§4);
//   paintMenu, dicePromptMaybe (§18); dicePromptAfterRoll (§4). Styles: the "Throw it yourself" block at the end of
//   src/app.css.
// Also built into the front page's dice (tools/build.js → web/home-dice.js, after §6, with lazy/06b-throw.js), where only throwDice() is
// called (the dice tray's test rolls; styles in web/home.css). The rest of this file (the menu row, the setting) is
// never called there, and the dice prompt is checked with typeof first, so it needs no other part of the sheet.

// ── Feature switch ─────────────────────────────────────────────────────────────────────────────────────────
// "Throw it yourself" was a staging-only preview and was released everywhere in the web app on 23 Oct 2026. (The
// staging-and-local switch for the next preview, previewHost, was read by nothing and went: Ponytail audit, 1 Dec 2026.)
// Tests may switch a feature on directly: FEATURES.throwDice = true.
const FEATURES = {
  throwDice: !!window.SHEET,   // every sheet; off where this file is built into the front page's dice (no window.SHEET)
};

// ── The setting ────────────────────────────────────────────────────────────────────────────────────────────
// ui.rolling (this device): 'throw' (the default since 23 Oct 2026, also when unset), 'auto', or 'own' (My own dice,
// §6c: the player types what real dice show; nothing is thrown on screen for those rolls).
// ARCHIVED, KEPT UNTIL ABOUT 22 DEC 2026 (see CLEANUP.md): the 'auto' choice ("🎲 Automatic" in the menu), the old
// way where every roll throws itself. The automatic throw itself (dice3d, §6) is NOT dead code and stays: reduced
// motion, devices without 3D and the dice-set previews all use it ("Roll for me" no longer does since 27 Oct 2026:
// it throws the waiting dice from where they rest). What may go after that date is only
// the menu choice and the ui.rolling === 'auto' branch, if nobody missed it. Ask Menno before deleting.
// True when this device throws its own dice: the feature is on here and the setting isn't 'auto'.
const throwOn = () => !!FEATURES.throwDice && ui.rolling !== 'auto' && ui.rolling !== 'own';
// True when the next dice animation should wait for the player: the setting is on, it isn't a dice-set preview from
// the menu (those always roll by themselves), motion is allowed and the 3D dice can run. Otherwise fx() uses dice3d().
const throwWanted = () => throwOn() && !DICE_PREVIEW && !reduceMotion() && d3Ready();
// The ☰ menu row "Dice rolling" (under Customise, after Dice sets), styled like Theme and Dice sets: the current choice and a line on
// what it means (or, #323, why there are no 3D dice here: d3Off); open, the three choices (Throw it yourself, Automatic, My own dice §6c) and the "Ask about advantage
// every time" switch. Empty where the feature is off. open: this row is the open one (menuView 'rolling'); chev: the menu's open/closed chevron.
// d3Off (#323): why this device sees no 3D dice, as the row's line: '' when they can play, else reduced motion (the
// device's own setting) or no WebGL (the browser can't draw 3D: off, or a blocked video driver). Rolls still work,
// with the flat dice.
const d3Off = () => reduceMotion() ? '{{plain:rolls.rolling.off3dMotion}}' : d3Can() ? '' : '{{plain:rolls.rolling.off3dWebgl}}';
function rollStyleRow(open, chev){
  if (!FEATURES.throwDice) return '';
  const own = ownOn(), on = throwOn(), off = d3Off(), b = (m, t, pressed) => '<button data-act="rollstyle" data-m="'+m+'" aria-pressed="'+pressed+'">'+t+'</button>';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="rolling" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">🎲</span>'
    + '<span class="dst"><b>{{rolls.rolling.diceRolling}}</b><span>'+(own ? '{{rolls.rolling.ownDiceType}}' : off ? esc(off) : on ? '{{rolls.rolling.throwItYourselfFlick}}' : '{{rolls.rolling.automaticTheDiceRoll}}')+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub rollstyle"><div class="skinmode" role="group" aria-label="{{attr:rolls.rolling.diceRollingGroup}}">'+b('throw', '{{rolls.rolling.throwItYourself}}', on)+b('auto', '{{rolls.rolling.automatic}}', !on && !own)+b('own', '{{rolls.rolling.ownDice}}', own)+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">'+(own ? '{{rolls.rolling.ownDiceNote}}' : on ? '{{rolls.rolling.theDiceWaitFor}}' : '{{rolls.rolling.everyRollThrowsIts}}')+' {{rolls.rolling.savedOnThisDevice}}</p>'
      + askAdvRow() + '</div>' : '');
}
// "Ask about advantage every time" (Menno, 8 Nov; off by default, this device): on, Attack first asks Advantage /
// Normal / Disadvantage as before; off, it rolls at once and the hit card offers to roll again (§8 attackGo, rollAgain).
// Since 11 Nov (#51) checks, saves and initiative follow it too (rollCheck, checkAgain); before, they always asked.
// The same switch as the Shared rolls rows (.srmenu .sw).
const askAdvRow = () => '<div class="menulink srmenu static askadv"><span class="dst"><b id="askadvl">{{rolls.rolling.askAdv}}</b><span>{{rolls.rolling.askAdvSub}}</span></span>'
  + '<button class="sw" role="switch" data-act="askadv" aria-checked="'+!!ui.askAdv+'" aria-labelledby="askadvl"><span></span></button></div>';
// The ☰ menu row "Roll animations" (Menno, 11 Nov, #51; replaces the 10 Nov "Long roll animations" switch), under
// Dice rolling and styled like it: closed, the speed this device uses and what it means; open, Slow, Normal and Quick
// (§5 SPEEDS; normal by default). open: this row is the open one (menuView 'speed'); chev: the open/closed chevron.
function rollSpeedRow(open, chev){
  const now = rollSpeed(), b = (m, t) => '<button data-act="rollspeed" data-m="'+m+'" aria-pressed="'+(now === m)+'">'+t+'</button>';
  const sub = now === 'slow' ? '{{rolls.rolling.speedSlowSub}}' : now === 'quick' ? '{{rolls.rolling.speedQuickSub}}' : '{{rolls.rolling.speedNormalSub}}';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="speed" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">⏱️</span>'
    + '<span class="dst"><b>{{rolls.rolling.speed}}</b><span>'+sub+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub rollspeed"><div class="skinmode" role="group" aria-label="{{attr:rolls.rolling.speed}}">'+b('slow', '{{rolls.rolling.speedSlow}}')+b('normal', '{{rolls.rolling.speedNormal}}')+b('quick', '{{rolls.rolling.speedQuick}}')+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">{{rolls.rolling.speedNote}} {{rolls.rolling.savedOnThisDevice}}</p></div>' : '');
}
// pick the speed (the old switch's value goes: this choice replaces it), saved on this device
function setRollSpeed(m){
  if (!SPEEDS[m]) return;
  ui.rollSpeed = m; delete ui.longRolls; saveUi(); paintMenu(); document.body.classList.toggle('longrolls', m === 'slow');
  if (typeof settingSaved === 'function') settingSaved(m === 'slow' ? '{{plain:rolls.rolling.speedSavedSlow}}' : m === 'quick' ? '{{plain:rolls.rolling.speedSavedQuick}}' : '{{plain:rolls.rolling.speedSavedNormal}}');
}
function setRollStyle(m){
  if (!FEATURES.throwDice) return;
  ui.rolling = m === 'throw' || m === 'own' ? m : 'auto'; saveUi(); paintMenu();
  if (typeof settingSaved === 'function') settingSaved(ui.rolling === 'throw' ? '{{plain:rolls.rolling.diceRollingThrowIt}}' : ui.rolling === 'own' ? '{{plain:rolls.rolling.diceRollingOwn}}' : '{{plain:rolls.rolling.diceRollingAutomatic}}');
}
