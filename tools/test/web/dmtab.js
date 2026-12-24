// Shows one tab of the DM screen (#357: Overview, Party, Combat, Rolls, Settings) the way a DM does, with a tap on the
// tab bar, and waits for its panel; the tests that drive the DM screen call it before using a tab's cards.
// usage: const dmTab = require('./dmtab'); await dmTab(page, 'combat')
module.exports = async (p, k) => {
  await p.click('[data-dmtab="' + k + '"]');
  await p.waitForSelector('#dmp-' + k + ':not([hidden])');
};
// one of the fight's switches (#foehid, #foeeach, #foelair, #foehb): they sit under Fight options, closed until tapped (#1077 D8)
module.exports.sw = async (p, sel) => { if (!await p.$('#foeopts[open]')) await p.click('#foeopts > summary'); await p.click(sel); };
