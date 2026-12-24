// "Download my data" holds everything the account has (#84: the Privacy page and the Your data tab say "everything"):
// the account with its units, characters, trackers, notes, table seats and tables, DM enemies and fights, feedback,
// linked outside sign-ins and recent sign-ins, and nothing of another account. Feedback screenshots too (#381), and the
// DM's journal, scenes, stickers, handouts and board maps with their pictures (#396), campaign pictures (#536), item
// pictures (#714) and the board cards, never in a seated player's or the co-DM's file (#698), and the account's
// settings record (user_prefs, #699), never another account's; its DM homebrew library and the DM gifts it gave and got
// (#766), without any account id. Pattern: e2e-legal.js.
// Run: node tools/test/web/e2e-export.js [server URL], or as part of bash tools/test.sh web. Default server:
// http://127.0.0.1:8090 (tools/devserver.sh, with fixtures). Prints PASS/FAIL per check, exits non-zero on a failure.
// Invented accounts (exporter@example.test, and a second one made straight on the server); both deleted at the end.
const { chromium } = require('playwright'), fs = require('fs'), watch = require('./watch');
const B = watch.B;
(async () => {
  const { ok } = watch;   // the shared set-up (#534)
  const su = (await (await fetch(B + '/api/collections/_superusers/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identity: 'admin@example.test', password: 'TestPass-12345' }) })).json()).token;
  // one call as the superuser: the parsed answer (or {} when it has none)
  const api = async (method, path, body) => { const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', Authorization: su },
    body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (_) {} return Object.assign(j, { _status: r.status }); };
  const first = async (col, filter) => ((await api('GET', `/api/collections/${col}/records?perPage=1&filter=${encodeURIComponent(filter)}`)).items || [])[0];
  for (const e of ['exporter@example.test', 'exporter-other@example.test']) { const u = await first('users', `email='${e}'`); if (u) await api('DELETE', '/api/collections/users/records/' + u.id); }

  const b = await chromium.launch({ executablePath: watch.CHROMIUM }), errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); watch(p, errs); p.setDefaultTimeout(30000);

  // Sign up, add Pip (a saved D&D Beyond answer), as e2e-legal.js does.
  await p.goto(B + '/');
  await p.click('.hero .btn.cta'); await p.fill('input[name=email]', 'exporter@example.test'); await p.evaluate(() => { document.querySelector('.pwbox').open = true; }); await p.fill('input[name=password]', 'Passw0rd-export');
  await p.evaluate(watch.makeAccount); await p.click('#pwgo'); await p.waitForSelector('#add');   // the account is made by the test superuser: no password sign-up since #45
  await p.fill('#add input[name=url]', 'https://www.dndbeyond.com/characters/900000002'); await p.click('#add button'); await watch.onboard(p);
  await p.waitForSelector('#vitals'); await p.evaluate(() => window.SHEET.saved);
  await p.goto(B + '/'); await p.waitForSelector('[data-hometab=data]');
  const uid = await p.evaluate(() => pb.authStore.record.id);
  const char = await first('characters', `owner='${uid}'`);

  // The rest is made straight on the server: a units choice, a seat at a table this account runs, an enemy type, a
  // fight, a linked Google sign-in. A second account gets its own enemy type, which must stay out of the file.
  const users = await api('GET', '/api/collections/users');
  await api('PATCH', '/api/collections/users/records/' + uid, { units: 'imperial' });
  const table = await api('POST', '/api/collections/tables/records', { name: 'Export test table', kind: 'code', code: 'X' + Date.now().toString(36).toUpperCase().slice(-7), dm: uid, creator: uid, used: new Date().toISOString().replace('T', ' ') });
  const seat = await api('POST', '/api/collections/memberships/records', { table: table.id, character: char && char.id, user: uid, name: 'Pip' });
  const foe = await api('POST', '/api/collections/foe_types/records', { owner: uid, eid: 'expfoe1', data: { name: 'Export goblin' } });
  const fight = await api('POST', '/api/collections/foe_fights/records', { table: table.id, dm: uid, data: { foes: [] }, v: 1 });
  // (its feedback note is the one with a screenshot, sent below: one note, as before #381, because the server mails
  // at most 20 notes a day and feedbacktest, later in the full suite, checks its own mail)
  const link = await api('POST', '/api/collections/_externalAuths/records', { collectionRef: users.id, recordRef: uid, provider: 'google', providerId: 'export-test-1234' });
  const other = await api('POST', '/api/collections/users/records', { email: 'exporter-other@example.test', password: 'Passw0rd-other', passwordConfirm: 'Passw0rd-other', username: 'exporterother' });
  const otherFoe = await api('POST', '/api/collections/foe_types/records', { owner: other.id, eid: 'otherfoe', data: { name: 'Someone else’s ogre' } });
  // the account's settings (#699, user_prefs: one record per account, written only through /api/prefs, so made here as
  // the superuser), and the other account's, which must stay out. Since slice B (#831) the app may already have made
  // the account's one record (its dice and sounds), so the set-up writes into that record when there is one.
  const prefsData = { data: { p: { skin: 'expskin', foeHid: true }, at: { skin: 1765300000000 } } };
  const ownPrefs = await first('user_prefs', `owner='${uid}'`);
  const prefs = ownPrefs ? await api('PATCH', '/api/collections/user_prefs/records/' + ownPrefs.id, prefsData)
    : await api('POST', '/api/collections/user_prefs/records', Object.assign({ owner: uid }, prefsData));
  const otherPrefs = await api('POST', '/api/collections/user_prefs/records', { owner: other.id, data: { p: { skin: 'otherskin' }, at: {} } });
  ok('set-up: table, seat, enemy, fight, linked sign-in and a second account made', [table, seat, foe, fight, link, other, otherFoe, prefs, otherPrefs].every(x => x._status === 200),
    [table, seat, foe, fight, link, other, otherFoe, prefs, otherPrefs].map(x => x._status));

  // the DM's own token picture for the enemy type (#278 job 2), uploaded by the account itself
  const jpg = fs.readFileSync(require('path').join(__dirname, '..', 'fixtures', 'portrait-photo.jpg')).toString('base64');
  const picUp = await p.evaluate(async b64 => { const fd = new FormData(); fd.append('file', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch('/api/foe-pic/expfoe1', { method: 'POST', body: fd, headers: { Authorization: pb.authStore.token } }); return r.status; }, jpg);
  ok('set-up: a token picture for the enemy type', picUp === 200, picUp);
  // a feedback note with a screenshot (#381, DT-PRIV-001): the picture goes in the file too, as a JPEG
  const shotUp = await p.evaluate(async b64 => { const fd = new FormData(); for (const [k, v] of [['kind', 'bug'], ['text', 'Export test shot'], ['page', '/x']]) fd.append(k, v);
    fd.append('shot', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 's.jpg');
    const r = await fetch('/api/feedback/shots', { method: 'POST', body: fd, headers: { Authorization: pb.authStore.token } }); return r.status; }, jpg);
  ok('set-up: a feedback note with a screenshot', shotUp === 200, shotUp);
  // the DM's board data (#396): a journal entry, a saved scene with a map, a sticker, a handout and a board map, made
  // straight on the server (superuser; these collections have no player create rule), plus an undo snapshot, which is
  // the board's own working copy and stays out. The other account gets a journal entry of its own, which must stay out.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const jpgBuf = Buffer.from(jpg, 'base64');
  const form = async (col, fields, files) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    for (const [k, buf, type, n] of files) fd.append(k, new Blob([buf], { type }), n);
    const r = await fetch(B + '/api/collections/' + col + '/records', { method: 'POST', headers: { Authorization: su }, body: fd }); const j = await r.json().catch(() => ({})); return Object.assign(j, { _status: r.status }); };
  const board = await api('POST', '/api/collections/boards/records', { table: table.id });
  const journal = await api('POST', '/api/collections/dm_journal/records', { table: table.id, dm: uid, text: 'Export journal: the vault key is under the anvil' });
  const scene = await form('board_scenes', { dm: uid, kind: 'scene', name: 'Export scene', data: { v: 1 } }, [['maps', jpgBuf, 'image/jpeg', 'm.jpg']]);
  const undo = await api('POST', '/api/collections/board_scenes/records', { dm: uid, kind: 'undo', table: table.id, name: 'Export undo copy', data: { v: 1 } });
  const sticker = await form('board_stickers', { dm: uid, name: 'Export sticker' }, [['file', png, 'image/png', 's.png']]);
  const handout = await form('board_handouts', { table: table.id, dm: uid, kind: 'image', title: 'Export handout', w: 10, h: 10 }, [['file', jpgBuf, 'image/jpeg', 'h.jpg']]);
  const mapWalls = [{ i: 'w1', a: [10, 10, 90, 10], k: 'w' }], mapLights = [{ i: 'l1', x: 50, y: 50, b: 6, d: 12 }];
  const bmap = await form('board_maps', { board: board.id, w: 100, h: 100, x: 0, y: 0, scale: 1, order: 0, by: uid, walls: mapWalls, lights: mapLights }, [['file', jpgBuf, 'image/jpeg', 'b.jpg']]);   // by: its uploader, as every upload sets it (#771 picks maps by it)
  const cpic = await form('table_pics', { table: table.id, by: uid, bytes: 100 }, [['file', jpgBuf, 'image/jpeg', 'c.jpg']]);   // the campaign picture (#536)
  const npc = await form('npcs', { owner: uid, name: 'Export NPC', notes: 'Export NPC notes', bytes: 100 }, [['pic', png, 'image/png', 'n.png']]);   // an NPC with its picture (#693)
  const otherJournal = await api('POST', '/api/collections/dm_journal/records', { table: table.id, dm: other.id, text: 'Someone else’s journal' });
  const bcard = await api('POST', '/api/collections/board_cards/records', { board: board.id, kind: 'note', text: 'Export card: the door is a mimic', x: 10, y: 20, w: 200 });   // a card on the board (#698)
  // the other account sits at this table as a player (and below as its co-DM): the DM's board cards are not theirs to export
  const otherChar = await api('POST', '/api/collections/characters/records', { ddb_id: 900000003, owner: other.id, data: { id: 900000003 }, visibility: 'private' });
  const otherSeat = await api('POST', '/api/collections/memberships/records', { table: table.id, character: otherChar.id, user: other.id, name: 'Other' });
  // item pictures (#714): one this account put up (with its small copy, the photo's first 100 KB: under small's 256 KB), and a co-DM's on this account's table, which
  // goes in the co-DM's file, not this one
  const ipic = await form('item_pics', { table: table.id, item: 'd714001', by: uid, bytes: 100 }, [['file', jpgBuf, 'image/jpeg', 'i.jpg'], ['small', jpgBuf.subarray(0, 100000), 'image/jpeg', 'is.jpg']]);
  const otherIpic = await form('item_pics', { table: table.id, item: 'd714002', by: other.id, bytes: 100 }, [['file', jpgBuf, 'image/jpeg', 'o.jpg']]);
  // and a map the co-DM put on this account's board (#771): it goes in the co-DM's file, not this one (walls/lights only while still DM or seated co-DM, #847)
  // a homebrew library item (#766), a DM gift of it to the other account's character, and one this account's character got
  const hb = await api('POST', '/api/collections/homebrew_items/records', { owner: uid, name: 'Export homebrew blade', filter: 'Weapon', text: 'Export homebrew text', tables: [table.id] });
  const hbOut = await api('POST', '/api/collections/dm_gifts/records', { table: table.id, to: otherChar.id, hb: hb.id, by: uid, state: 'pending', qty: 1, item: { name: 'Export homebrew blade', dm: true } });
  const hbIn = await api('POST', '/api/collections/dm_gifts/records', { to: char.id, by: other.id, state: 'accepted', qty: 1, item: { name: 'Export gift received', dm: true } });
  const otherMap = await form('board_maps', { board: board.id, w: 100, h: 100, x: 0, y: 0, scale: 1, order: 1, by: other.id, walls: mapWalls, lights: mapLights }, [['file', jpgBuf, 'image/jpeg', 'om.jpg']]);
  // a map this account uploads itself, with a name (#1039): the route's own multipart request, name before the picture
  const named = await p.evaluate(async ([b64, t]) => { const fd = new FormData(); fd.append('name', 'Export named mine'); fd.append('file', new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 'n.jpg');
    const r = await fetch('/api/board/map/' + t, { method: 'POST', body: fd, headers: { Authorization: pb.authStore.token } }); return Object.assign(await r.json(), { _status: r.status }); }, [jpg, table.id]);
  ok('set-up: a map uploaded with a name', named._status === 200 && !!named.id, named);
  ok('set-up: the DM\'s journal, scene, undo copy, sticker, handout, board map and card; the other account seated', [board, journal, scene, undo, sticker, handout, bmap, otherMap, cpic, npc, otherJournal, ipic, otherIpic, bcard, otherChar, otherSeat, hb, hbOut, hbIn].every(x => x._status === 200),
    [board, journal, scene, undo, sticker, handout, bmap, otherMap, cpic, npc, otherJournal, ipic, otherIpic, bcard, otherChar, otherSeat, hb, hbOut, hbIn].map(x => x._status + ' ' + (x.message || '')));
  // Download my data.
  await p.goto(B + '/'); await p.click('[data-hometab=data]'); await p.waitForSelector('#export');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')), js = JSON.stringify(data);
  ok('the file holds the account with its units choice', data.account && data.account.email === 'exporter@example.test' && data.account.units === 'imperial', data.account);
  ok('…the character, its tracker and the sign-ins', (data.characters || []).length === 1 && Array.isArray(data.trackers) && (data.signins || []).length >= 1);
  ok('…the seat at the table, and the table itself (run by this account)', (data.tableSeats || []).some(s => s.table === table.id) && (data.tables || []).some(t => t.id === table.id), { seats: data.tableSeats, tables: data.tables });
  ok('…the feedback it sent', (data.feedback || []).some(f => f.text === 'Export test shot'), data.feedback);
  ok('…with its screenshots inside the file, as JPEGs (#381)', (data.feedback || []).some(f => f.text === 'Export test shot' && f.screenshots === 1 && (f.pictures || []).length === 1 && /^data:image\/jpeg;base64,.{100}/.test(f.pictures[0])),
    (data.feedback || []).map(f => [f.text, f.screenshots, (f.pictures || []).map(x => String(x).slice(0, 30))]));
  ok('…the DM enemy type and the fight', (data.enemyTypes || []).some(f => f.eid === 'expfoe1') && (data.fights || []).some(f => f.id === fight.id), { enemyTypes: data.enemyTypes, fights: data.fights });
  ok('…the enemy type\'s token picture, as a PNG inside the file', (data.enemyPictures || []).some(x => x.eid === 'expfoe1' && /^data:image\/png;base64,/.test(x.picture || '')), (data.enemyPictures || []).map(x => [x.eid, (x.picture || '').slice(0, 30)]));
  ok('…the linked Google sign-in: the service and its account number', (data.linkedSignIns || []).some(l => l.service === 'google' && l.accountNumber === 'export-test-1234'), data.linkedSignIns);
  const pic = (rows, name, key, re) => (rows || []).some(x => x[key] === name && (x.pictures || []).length === 1 && re.test(x.pictures[0]));
  ok('…the DM journal (#396)', (data.dmJournal || []).some(j => /vault key/.test(j.text)), data.dmJournal);
  ok('…the saved scene with its map, as a JPEG, but not the board\'s undo copy', pic(data.boardScenes, 'Export scene', 'name', /^data:image\/jpeg;base64,.{100}/) && !js.includes('Export undo copy'),
    (data.boardScenes || []).map(x => [x.name, (x.pictures || []).map(y => String(y).slice(0, 30))]));
  ok('…the sticker, as a PNG', pic(data.boardStickers, 'Export sticker', 'name', /^data:image\/png;base64,/), (data.boardStickers || []).map(x => [x.name, (x.pictures || []).map(y => String(y).slice(0, 30))]));
  ok('…the handout, as a JPEG', pic(data.boardHandouts, 'Export handout', 'title', /^data:image\/jpeg;base64,.{100}/), (data.boardHandouts || []).map(x => [x.title, (x.pictures || []).map(y => String(y).slice(0, 30))]));
  ok('…the board map at full size, as a JPEG', (data.boardMaps || []).some(x => x.id === bmap.id && (x.pictures || []).length === 1 && x.pictures[0].length > jpg.length * 0.9),
    (data.boardMaps || []).map(x => [x.id, (x.pictures || []).map(y => String(y).length)]));
  ok('…the campaign picture it put up, as a JPEG (#536)', (data.campaignPictures || []).some(x => x.id === cpic.id && (x.pictures || []).length === 1 && /^data:image\/jpeg;base64,.{100}/.test(x.pictures[0])),
    (data.campaignPictures || []).map(x => [x.id, (x.pictures || []).map(y => String(y).slice(0, 30))]));
  ok('…the NPC with its notes and its picture, as a PNG (#693)', (data.npcs || []).some(x => x.id === npc.id && x.notes === 'Export NPC notes' && (x.pictures || []).length === 1 && /^data:image\/png;base64,/.test(x.pictures[0]) && !('bytes' in x)),
    (data.npcs || []).map(x => [x.id, x.notes, (x.pictures || []).map(y => String(y).slice(0, 30))]));
  ok('…the board\'s card (#698)', (data.cards || []).some(x => x.id === bcard.id && x.text === 'Export card: the door is a mimic' && x.board === board.id && x.w === 200), data.cards);
  {   // item pictures (#714): its own, as a JPEG, without its file names; not the co-DM's
    const ip = (data.itemPictures || []).find(x => x.id === ipic.id) || {}, ijs = JSON.stringify(data.itemPictures || []);
    ok('…the item picture it put up, as a JPEG (#714)', (ip.pictures || []).length === 1 && /^data:image\/jpeg;base64,.{100}/.test(ip.pictures[0]),
      (data.itemPictures || []).map(x => [x.id, (x.pictures || []).map(y => String(y).slice(0, 30))]));
    ok('…without its file names (neither file nor small, as a key or a value)', !('file' in ip) && !('small' in ip) && ipic.file && ipic.small && !ijs.includes(ipic.file) && !ijs.includes(ipic.small), Object.keys(ip));
    ok('…and every picture came: no “couldn’t be fetched” after a clean export', !/couldn’t be fetched/.test(await p.evaluate(() => document.querySelector('#msg').textContent)));
    ok('…and not a co-DM\'s item picture on its table', !(data.itemPictures || []).some(x => x.id === otherIpic.id) && !js.includes(otherIpic.id || 'none'));
  }
  {   // DM homebrew items (#766): the library, the gift given and the gift received, without owner, by or the other account's id
    const rows = [...(data.homebrewItems || []), ...(data.homebrewGiven || []), ...(data.homebrewReceived || [])];
    ok('…its homebrew library item with its text (#766)', (data.homebrewItems || []).some(x => x.id === hb.id && x.name === 'Export homebrew blade' && x.text === 'Export homebrew text'), data.homebrewItems);
    ok('…the DM gift it gave and the one its character got', (data.homebrewGiven || []).some(x => x.id === hbOut.id && x.state === 'pending') && (data.homebrewReceived || []).some(x => x.id === hbIn.id && x.item.name === 'Export gift received'),
      { given: data.homebrewGiven, received: data.homebrewReceived });
    ok('…without owner, by or the other account\'s id', rows.length === 3 && rows.every(x => !('owner' in x) && !('by' in x)) && !JSON.stringify(rows).includes(other.id), rows);
  }
  ok('…and not another account\'s journal', !js.includes('Someone else’s journal'));
  ok('…the account\'s settings, with when each was changed (#699)', data.settings && data.settings.values.skin === 'expskin' && data.settings.values.foeHid === true
    && data.settings.changed.skin === 1765300000000 && !!data.settings.updated, data.settings);
  ok('…and not another account\'s settings', !js.includes('otherskin') && !js.includes(otherPrefs.id || 'none'));
  // the file route serves only the account's own files: the other account gets a 404 for the DM's map
  const otherTok = (await (await fetch(B + '/api/collections/users/auth-with-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: 'exporter-other@example.test', password: 'Passw0rd-other' }) })).json()).token;
  const fname = (bmap.file || '');
  const mine = await p.evaluate(async u => (await fetch(u, { headers: { Authorization: pb.authStore.token } })).status, '/api/account/files/board_maps/' + bmap.id + '/' + fname);
  const theirs = (await fetch(B + '/api/account/files/board_maps/' + bmap.id + '/' + fname, { headers: { Authorization: otherTok } })).status;
  const otherData = await (await fetch(B + '/api/account/dm-data', { headers: { Authorization: otherTok } })).json();
  ok('the account\'s own file route: the DM gets the map (200), another account 404, and its own list holds only its own journal', mine === 200 && theirs === 404
    && (otherData.journal || []).length === 1 && (otherData.maps || []).map(m => m.id).join() === otherMap.id && !(otherData.scenes || []).length, { mine, theirs, otherData: JSON.stringify(otherData).slice(0, 300) });
  // a map the co-DM uploaded (#771): in their list and their file route, not in the DM's
  const omU = '/api/account/files/board_maps/' + otherMap.id + '/' + (otherMap.file || '');
  const omDm = await p.evaluate(async u => (await fetch(u, { headers: { Authorization: pb.authStore.token } })).status, omU);
  const omThem = (await fetch(B + omU, { headers: { Authorization: otherTok } })).status;
  ok('a co-DM\'s map is in the co-DM\'s download (list and file), not the DM\'s (#771)', omThem === 200 && omDm === 404 && !(data.boardMaps || []).some(m => m.id === otherMap.id) && (data.boardMaps || []).some(m => m.id === bmap.id), { omThem, omDm, dm: (data.boardMaps || []).map(m => m.id) });
  ok('…the name of the map it uploaded (#1039); the other member\'s download holds neither the map nor its name', (data.boardMaps || []).some(m => m.id === named.id && m.name === 'Export named mine')
    && !JSON.stringify(otherData).includes(named.id) && !JSON.stringify(otherData).includes('Export named mine'), { dm: (data.boardMaps || []).map(m => [m.id, m.name]), other: (otherData.maps || []).map(m => [m.id, m.name]) });
  ok('…a player seated at the table exports none of the DM\'s board cards (#698)', Array.isArray(otherData.cards) && !otherData.cards.length && !JSON.stringify(otherData).includes('mimic'), otherData.cards);
  const codm = await api('PATCH', '/api/collections/tables/records/' + table.id, { codm: other.id });
  const codmData = await (await fetch(B + '/api/account/dm-data', { headers: { Authorization: otherTok } })).json();
  ok('…nor does the table\'s co-DM', codm._status === 200 && codm.codm === other.id && Array.isArray(codmData.cards) && !codmData.cards.length && !JSON.stringify(codmData).includes('mimic'), [codm._status, codmData.cards]);
  // walls and lights stay with the table's DM (#847, Menno 11 Dec): present for DM and seated co-DM, absent for a
  // regular player or a co-DM who left the table — even for maps they uploaded themselves
  {
    const dmMap = (data.boardMaps || []).find(m => m.id === bmap.id) || {};
    const asPlayer = (otherData.maps || []).find(m => m.id === otherMap.id) || {};
    const asCodm = (codmData.maps || []).find(m => m.id === otherMap.id) || {};
    const left = await api('DELETE', '/api/collections/memberships/records/' + otherSeat.id);
    const leftData = await (await fetch(B + '/api/account/dm-data', { headers: { Authorization: otherTok } })).json();
    const asLeft = (leftData.maps || []).find(m => m.id === otherMap.id) || {};
    ok('walls and lights stay with the DM: present for DM and seated co-DM, absent once a co-DM leaves (#847)',
      Array.isArray(dmMap.walls) && dmMap.walls.length === 1 && Array.isArray(dmMap.lights) && dmMap.lights.length === 1
      && !('walls' in asPlayer) && !('lights' in asPlayer)
      && Array.isArray(asCodm.walls) && asCodm.walls.length === 1 && Array.isArray(asCodm.lights) && asCodm.lights.length === 1
      && left._status === 204 && asLeft.id === otherMap.id && !('walls' in asLeft) && !('lights' in asLeft),
      { dm: [!!dmMap.walls, !!dmMap.lights], player: ['walls' in asPlayer, 'lights' in asPlayer], codm: [!!asCodm.walls, !!asCodm.lights], left: [left._status, asLeft.id, 'walls' in asLeft, 'lights' in asLeft] });
  }
  // …and the same for a scene's picture and a sticker, the two kinds that check ownership by their own dm field
  const st = async (u, tok) => (await fetch(B + u, { headers: { Authorization: tok } })).status;
  const sceneU = '/api/account/files/board_scenes/' + scene.id + '/' + [].concat(scene.maps || [])[0], stickU = '/api/account/files/board_stickers/' + sticker.id + '/' + (sticker.file || '');
  const picU = '/api/account/files/table_pics/' + cpic.id + '/' + (cpic.file || '');   // a campaign picture: owned by its uploader (#536)
  const own2 = await p.evaluate(async us => Promise.all(us.map(async u => (await fetch(u, { headers: { Authorization: pb.authStore.token } })).status)), [sceneU, stickU, picU]);
  const their2 = [await st(sceneU, otherTok), await st(stickU, otherTok), await st(picU, otherTok)];
  ok('…a scene\'s picture, a sticker and a campaign picture too: the DM 200, another account 404', own2.every(x => x === 200) && their2.every(x => x === 404), { own2, their2 });
  ok('…and nothing of the other account', !js.includes('otherfoe') && !js.includes('ogre') && !js.includes(other.id || 'none'));
  {   // the per-address limit mid-export (#462): a 429 waits and tries again, a picture that never comes is counted
    let mapTries = 0;
    await p.route(/\/api\/account\/files\/board_maps\//, r => mapTries++ ? r.continue() : r.fulfill({ status: 429, headers: { 'Retry-After': '1' }, contentType: 'application/json', body: '{"message":"Too Many Requests."}' }));
    await p.route(/\/api\/account\/files\/board_stickers\//, r => r.fulfill({ status: 429, headers: { 'Retry-After': '1' }, contentType: 'application/json', body: '{"message":"Too Many Requests."}' }));
    await p.evaluate(() => { window.__msgs = []; new MutationObserver(() => window.__msgs.push(document.querySelector('#msg').textContent)).observe(document.querySelector('#msg'), { childList: true, characterData: true, subtree: true }); });
    const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#export')]);
    const d2 = JSON.parse(fs.readFileSync(await dl2.path(), 'utf8'));
    await watch.until(p, () => /couldn’t be fetched/.test(document.querySelector('#msg').textContent));
    const msgs = await p.evaluate(() => window.__msgs.concat(document.querySelector('#msg').textContent));
    ok('a picture refused once for the limit (429) is fetched again and is in the file', mapTries >= 2 && (d2.boardMaps || []).some(x => x.id === bmap.id && (x.pictures || [])[0] && x.pictures[0].length > jpg.length * 0.9), { mapTries });
    ok('…the page says it’s still collecting while it waits', msgs.some(m => /Still collecting your pictures/.test(m)), msgs);
    ok('…and a picture that never comes is counted: “1 picture couldn’t be fetched”', msgs.some(m => /1 picture couldn’t be fetched/.test(m)), msgs);
    await p.unroute(/\/api\/account\/files\/board_maps\//); await p.unroute(/\/api\/account\/files\/board_stickers\//);
  }
  ok('the Your data tab says what the file holds', /enemies/.test(await p.evaluate(() => document.querySelector('#export').closest('section').textContent)));
  ok('no page errors', !errs.length, errs);

  if (table.id) await api('DELETE', '/api/collections/tables/records/' + table.id);   // (a table outlives its DM's account)
  for (const id of [uid, other.id]) if (id) await api('DELETE', '/api/collections/users/records/' + id);
  await b.close();
})().catch(e => { console.log('FAIL e2e-export crashed: ' + e.message); process.exitCode = 1; });
