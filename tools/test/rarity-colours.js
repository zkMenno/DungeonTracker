// ── Rarity colours (#621): every rarity's name colour reads at 4.5:1 in every look, light and dark ─────────────────
// src/app.css gives an item's name D&D Beyond's colour for its rarity, mixed with the look's ink (--rar-<k>:
// color-mix(in srgb, var(--rr-<k>) N%, var(--ink)), one share for light and one for dark). Why: orange and green on
// the cream pages read at under 2:1 raw (DESIGN.md §7: text 4.5:1). This works out every mix the way the browser does
// (sRGB, per channel) against each look's bg, surface and raised colours (pirate's from src/theme.css, the others from
// src/looks/), and fails when a share or a new look would drop a name under 4.5:1. Also: the two dark rules match.
// Run: node tools/test/rarity-colours.js
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..'), { loadLooks, contrast } = require('../looks.js');
let fails = 0;
const ok = (m, c) => { if (c) console.log('PASS ' + m); else { fails++; console.log('FAIL ' + m); } };
const css = fs.readFileSync(path.join(R, 'src/app.css'), 'utf8'), theme = fs.readFileSync(path.join(R, 'src/theme.css'), 'utf8');
const toks = s => { const o = {}; for (const m of s.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)) o[m[1]] = m[2]; return o; };
const shares = s => { const o = {}; for (const m of s.matchAll(/--rar-([a-z-]+):color-mix\(in srgb,var\(--rr-\1\) (\d+)%,var\(--ink\)\)/g)) o[m[1]] = +m[2] / 100; return o; };
const rule = re => (css.match(re) || [, ''])[1];
const ring = toks(rule(/:root\{(--roll-hit[^}]*)\}/)), light = shares(rule(/:root\{(--roll-hit[^}]*)\}/));
const darkOs = shares(rule(/:root:not\(\[data-theme="light"\]\)\{(--roll-hit[^}]*)\}/)), dark = shares(rule(/:root\[data-theme="dark"\]\{(--roll-hit[^}]*)\}/));
const KEYS = ['uncommon', 'rare', 'very-rare', 'legendary', 'artifact'];
ok('every rarity has a ring colour and a light and a dark share', KEYS.every(k => ring['rr-' + k] && light[k] != null && dark[k] != null));
ok('the two dark rules (device setting, chosen) give the same shares', JSON.stringify(darkOs) === JSON.stringify(dark));
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, p) => '#' + hex(a).map((v, i) => Math.round(v * p + hex(b)[i] * (1 - p)).toString(16).padStart(2, '0')).join('');
const pl = toks((theme.match(/:root\{([\s\S]*?)\n\}/) || [, ''])[1]), pd = toks((theme.match(/:root\[data-theme="dark"\]\{([^}]*)\}/) || [, ''])[1]);
const bad = [];
for (const l of loadLooks(R)) for (const [mode, t, sh] of [['light', l.base ? pl : l.light, light], ['dark', l.base ? pd : l.dark, dark]]) {
  if (!t || !t.ink) continue;
  for (const k of KEYS) for (const bg of ['bg', 'surface', 'raised']) {
    const c = mix(ring['rr-' + k] || '#000000', t.ink, sh[k]), r = contrast(c, t[bg]);
    if (r < 4.5) bad.push(l.key + ' ' + mode + ' ' + k + ' on ' + bg + ': ' + r.toFixed(2) + ':1');
  }
}
ok('every rarity name reads at 4.5:1 on every page colour of every look, light and dark', !bad.length);
if (bad.length) console.log('  ' + bad.join('\n  '));
process.exit(fails ? 1 : 0);
