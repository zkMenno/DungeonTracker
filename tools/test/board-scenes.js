// Unit test of saved scenes' and stickers' pure checks (#344; server/pb_hooks/scenes_utils.js), plain node, no server.
// Why: stickers are on the board every seat reads, so a sticker the server lets through must be one every board can
// draw (a known name or the DM's own picture, on the board, a sane size); and loading a scene joins its enemies onto
// another table's fight, which must never overwrite or duplicate an enemy already in it, nor bring a type it can't use.
// Server-side rules (who may, what players get): tools/test/web/boardscenestest.py; the page: e2e-boardscenes.js.
// Run: node tools/test/board-scenes.js (or bash tools/verify.sh board-scenes).
const S = require('../../server/pb_hooks/scenes_utils.js');
const bu = require('../../server/pb_hooks/board_utils.js');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d))); };
const throws = f => { try { f(); return false; } catch (_) { return true; } };

// stickers
ok('a drawn sticker is checked and rounded to tenths', JSON.stringify(S.checkSticker({ s: 'b:door', x: 1.26, y: -2, w: 1.5, r: 3 }, 'kabcdefg')) === JSON.stringify({ id: 'kabcdefg', s: 'b:door', x: 1.3, y: -2, w: 1.5, r: 3 }));
ok('the DM\'s own picture: "u:" and a record id', !throws(() => S.checkSticker({ s: 'u:abcdefghij12345', x: 0, y: 0 }, 'kabcdefg')));
// the art stickers (#562): a key board_art.js lists, nothing else (no paths out of /art/tokens/, no made-up names)
ok('an art prop and an art effect are stickers', S.stickerKey('a:props/barrel') && S.stickerKey('a:effects/fx-fire-circle'));
ok('an art key not in the list, or a path, is refused', ['a:props/nope', 'a:props/../../api/x', 'a:barrel', 'a:', 'a:props/', 'a:enemies/aboleth', 'a:props/barrel.webp']
  .every(k => throws(() => S.checkSticker({ s: k, x: 0, y: 0 }, 'kabcdefg'))));
ok('a stored list keeps art stickers', S.cleanStickers([{ id: 'kaaaaaaa', s: 'a:props/barrel', x: 0, y: 0 }, { id: 'kbbbbbbb', s: 'a:props/nope', x: 0, y: 0 }]).map(s => s.s).join() === 'a:props/barrel');
{ // board_art.js is tools/art/board-art.js's output for the art on disk: every listed key has its picture, every picture is listed
  const fs = require('fs'), path = require('path'), A = require('../../server/pb_hooks/board_art.js'), dir = path.join(__dirname, '../../web/art/tokens');
  const files = ['props', 'effects'].flatMap(s => fs.readdirSync(path.join(dir, s)).filter(f => f.endsWith('.webp')).map(f => s + '/' + f.slice(0, -5)));
  ok('board_art.js lists exactly the props and effects pictures (else: node tools/art/board-art.js)', files.length === A.LIST.length && files.every(k => A.has(k)), files.length + ' files, ' + A.LIST.length + ' listed');
  ok('every art sticker has a name, a category and a size', A.LIST.every(a => a[1] && A.CATS[a[2]] && a[3] >= 1 && a[3] <= 14));
  ok('the ships start at the size they are drawn for (#1230)', ['ship-galleon', 'airship', 'airship-deck', 'longship'].map(k => A.LIST.find(a => a[0] === 'props/' + k)[3]).join() === '14,12,12,10');
}
for (const [why, raw] of [['an unknown name', { s: 'b:dragon', x: 0, y: 0 }], ['markup', { s: '<img>', x: 0, y: 0 }], ['a short record id', { s: 'u:abc', x: 0, y: 0 }],
  ['off the board', { s: 'b:door', x: 501, y: 0 }], ['too small', { s: 'b:door', x: 0, y: 0, w: 0.2 }], ['too big', { s: 'b:door', x: 0, y: 0, w: 14.1 }],
  ['half a turn as 2.5', { s: 'b:door', x: 0, y: 0, r: 2.5 }], ['a number as text', { s: 'b:door', x: '', y: 0 }], ['not an object', 'b:door']])
  ok('refused: ' + why, throws(() => S.checkSticker(raw, 'kabcdefg')));
let r = S.putSticker([], { s: 'b:chest', x: 1, y: 1 }, 'kaaaaaaa');
ok('put adds a new one', r.stickers.length === 1 && r.stickers[0].id === 'kaaaaaaa');
r = S.putSticker(r.stickers, { id: 'kaaaaaaa', s: 'b:chest', x: 4, y: 1, w: 2 }, 'kbbbbbbb');
ok('put with its id moves and resizes it (the new id unused)', r.stickers.length === 1 && r.stickers[0].x === 4 && r.stickers[0].w === 2 && r.stickers[0].id === 'kaaaaaaa');
ok('put with an id that isn\'t there: "gone", nothing added', S.putSticker(r.stickers, { id: 'kzzzzzzz', s: 'b:chest', x: 1, y: 1 }, 'kccccccc').err === 'stickerGone');
const full = Array.from({ length: 60 }, (_, i) => ({ id: 'k' + String(i).padStart(7, '0'), s: 'b:rock', x: i, y: 0, w: 1, r: 0 }));
ok('a 61st is refused', S.putSticker(full, { s: 'b:rock', x: 0, y: 1 }, 'kxxxxxxx').err === 'stickerFull');
ok('a stored list: broken entries and twins dropped', S.cleanStickers([{ id: 'kaaaaaaa', s: 'b:door', x: 0, y: 0 }, { id: 'kaaaaaaa', s: 'b:door', x: 1, y: 0 }, { id: 'x', s: 'b:door', x: 0, y: 0 }, null]).length === 1);
ok('the DM\'s own ones it uses', JSON.stringify(S.ownIds([{ id: 'kaaaaaaa', s: 'u:abcdefghij12345', x: 0, y: 0 }, { id: 'kbbbbbbb', s: 'b:door', x: 0, y: 0 }])) === '["abcdefghij12345"]');
ok('a ship of 14 squares is taken, and a stored one stays through the next change (#1230)', S.checkSticker({ s: 'b:door', x: -500, y: 3, w: 14 }, 'k0000001').w === 14
  && S.putSticker([{ id: 'k0000001', s: 'b:door', x: 0, y: 0, w: 14, r: 1 }], { s: 'b:door', x: 2, y: 2 }, 'k0000002').stickers.map(s => s.w).join() === '14,1');
ok('delete', S.delSticker(full, 'k0000003').length === 59);

// plain text
ok('names: one line, no markup, at most 60', S.plain('  The <b>den</b>\n\tof doom ' + 'x'.repeat(80), 60) === 'The ‹b>den‹/b> of doom ' + 'x'.repeat(37));
ok('notes keep their lines', S.plain('a\nb\u0007c', 100, true) === 'a\nb c');

// enemies
const gob = { id: 'gob1', name: 'Goblin' }, ogre = { id: 'ogre', name: 'Ogre' };
const fight = { types: { gob1: gob, ogre }, copies: [{ id: 'aaaa', t: 'gob1', name: 'Boss', hp: 5 }, { id: 'bbbb', t: 'ogre', name: 'Brute' }, { id: 'cccc', t: 'gob1', name: 'Off board' }] };
const e = S.enemiesOf(fight, [{ k: 'f', id: 'aaaa', x: 1, y: 2, sz: 1, sp: 6 }, { k: 'c', id: 'abcdefghij12345', x: 0, y: 0 }, { k: 'f', id: 'bbbb', x: 3, y: 3, sz: 2, sp: 8 }, { k: 'f', id: 'zzzz', x: 0, y: 0 }]);
ok('a scene keeps the enemies on the board, their copies and types (not the ones off it)', e.copies.map(c => c.id).join() === 'aaaa,bbbb' && Object.keys(e.types).sort().join() === 'gob1,ogre' && e.tok.length === 2, e);
const other = { types: { gob1: { id: 'gob1', name: 'My goblin' } }, copies: [{ id: 'aaaa', t: 'gob1', name: 'Theirs' }], init: { x: ['aaaa'] } };
let n = 0;
const j = S.joinEnemies(other, e, 40, false, k => 'q' + String(++n).padStart(k - 1, '0'));
ok('joined: the copy already there stays as it was', j.fight.copies[0].name === 'Theirs' && j.fight.copies[0].id === 'aaaa');
ok('…the scene\'s twin gets a new id, the other keeps its own', j.ids.aaaa !== 'aaaa' && /^s/.test(j.ids.aaaa) && j.ids.bbbb === 'bbbb' && j.added.length === 2, j);
ok('…a type the fight has keeps the fight\'s, a missing one is added', j.fight.types.gob1.name === 'My goblin' && j.fight.types.ogre.name === 'Ogre');
ok('…at most the fight\'s copies cap', S.joinEnemies(other, e, 2, false, k => 'r' + 'x'.repeat(k - 1)).added.length === 1);
const re = S.joinEnemies({ types: { gob1: gob }, copies: [{ id: 'aaaa', t: 'gob1', name: 'Boss' }] }, e, 40, true, () => 'nnnn');
ok('the Undo reuses a copy still in the fight, adds back one that went', re.ids.aaaa === 'aaaa' && re.added.join() === 'bbbb' && re.fight.copies.length === 2, re);
const d = S.dropCopies(j.fight, j.added);
ok('the Undo takes the load\'s copies out again (and their initiative entries)', d.copies.length === 1 && d.copies[0].name === 'Theirs' && JSON.stringify(d.init) === '{"x":["aaaa"]}', d);
const g = S.dropCopies({ copies: [{ id: 'aaaa' }, { id: 'bbbb' }], init: { boss: ['bbbb'], x: ['aaaa', 'bbbb'] } }, ['bbbb']);
ok('…a row whose enemies all went keeps an empty entry, so it gets no more turns (#1127)', JSON.stringify(g.init) === '{"boss":[],"x":["aaaa"]}', g.init);

// tokens a load puts down
const data = { chars: [{ id: 'abcdefghij12345', x: 3, y: 4, sz: 1, sp: 6, n: 'Pip <3' }, { id: 'zzzzzzzzzzzzzzz', x: 1, y: 1 }], foes: { tok: [{ id: 'aaaa', x: 1, y: 2, sz: 1, sp: 6 }, { id: 'bbbb', x: 9999, y: 0 }] } };
const t = S.tokensFor(data, ['abcdefghij12345'], { aaaa: 'snew123', bbbb: 'bbbb' }, bu.checkToken);
ok('only characters seated here, enemies by their new ids, broken squares dropped', t.map(x => x.id).join() === 'abcdefghij12345,snew123' && t[0].n === 'Pip ‹3', t);

// a token's flip (#411) comes back with a scene and its Undo (#444)
const fe = S.enemiesOf({ types: { gob1: { id: 'gob1', name: 'Goblin' } }, copies: [{ id: 'aaaa', t: 'gob1' }, { id: 'bbbb', t: 'gob1' }] },
  [{ k: 'f', id: 'aaaa', x: 1, y: 1, sz: 1, sp: 6, fl: true }, { k: 'f', id: 'bbbb', x: 2, y: 1, sz: 1, sp: 6 }]);
ok('a saved scene keeps a mirrored enemy mirrored, the other as drawn', fe.tok[0].fl === true && !('fl' in fe.tok[1]), fe.tok);
const ft = S.tokensFor({ chars: [{ id: 'abcdefghij12345', x: 3, y: 4, sz: 1, sp: 6, fl: true }], foes: fe }, ['abcdefghij12345'], { aaaa: 'snew123', bbbb: 'bbbb' }, bu.checkToken);
ok('…and loading it puts the mirrored hero and enemy down mirrored', ft.length === 3 && ft[0].fl === true && ft[1].fl === true && !('fl' in ft[2]), ft);

console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
