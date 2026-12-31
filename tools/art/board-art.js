// Writes server/pb_hooks/board_art.js: the art stickers on the map-mode board (#562; #538 job 5): the props
// (web/art/tokens/props/, 474) and the effects (web/art/tokens/effects/, 42), each with its name, category and size in
// squares from data/art/dm-library.json. One list for both sides: the server's sticker check (scenes_utils.js
// stickerKey) and the board's Stickers panel (tools/build.js copies the file to /board-art.js), so a sticker the
// panel offers is one the server takes, and nothing outside /art/tokens/ can be named.
// Run after adding art: node tools/art/board-art.js (tools/test/board-scenes.js fails when it's stale).
// Never rename or drop an id: a key the list no longer has is dropped from every board and scene at its next save
// (scenes_utils.js cleanStickers). Add a new id instead and leave the old picture in place.
const fs = require('fs'), path = require('path');
const R = p => path.join(__dirname, '..', '..', p);
const lib = JSON.parse(fs.readFileSync(R('data/art/dm-library.json'), 'utf8'));
const cats = [], list = [];
for (const set of ['props', 'effects']) {
  const ids = JSON.parse(fs.readFileSync(R('web/art/tokens/' + set + '/index.json'), 'utf8')).ids;
  const by = new Map(lib[set].map(e => [e.id, e]));
  for (const id of ids) {
    const e = by.get(id); if (!e) throw new Error(set + '/' + id + ': not in data/art/dm-library.json');
    if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error(set + '/' + id + ': not a plain id');
    const cat = set === 'effects' ? 'effects' : e.cat;
    if (!cats.includes(cat)) cats.push(cat);
    list.push([set + '/' + id, e.name, cats.indexOf(cat), Math.min(14, Math.max(1, e.w || 1, e.h || 1))]);
  }
}
// chips in this order: Effects, then the props' categories, biggest first
const n = c => list.filter(a => a[2] === cats.indexOf(c)).length;
const order = cats.slice().sort((a, b) => (b === 'effects') - (a === 'effects') || n(b) - n(a) || a.localeCompare(b));
for (const a of list) a[2] = order.indexOf(cats[a[2]]);
cats.splice(0, cats.length, ...order);
list.sort((a, b) => a[1].localeCompare(b[1]));
const out = `// Built by tools/art/board-art.js from web/art/tokens/{props,effects}/index.json and data/art/dm-library.json. Do not edit.
// The art stickers (#562): [key, name, category, size in squares]; a board sticker "a:<key>" draws /art/tokens/<key>.webp.
// The server checks keys with has() (scenes_utils.js); the board gets this file as /board-art.js (window.BOARD_ART).
(function (root) {
  const CATS = ${JSON.stringify(cats)};
  const LIST = [
${list.map(a => '    ' + JSON.stringify(a)).join(',\n')}
  ];
  const KEYS = new Set(LIST.map(a => a[0]));
  const A = { CATS, LIST, has: k => KEYS.has(k) };
  if (typeof module !== 'undefined' && module.exports) module.exports = A; else root.BOARD_ART = A;
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;
fs.writeFileSync(R('server/pb_hooks/board_art.js'), out);
console.log('board_art.js: ' + list.length + ' stickers, ' + cats.length + ' categories');
