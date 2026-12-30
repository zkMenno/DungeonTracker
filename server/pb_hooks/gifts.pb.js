/// <reference path="../pb_data/types.d.ts" />
// Giving and taking items between characters of one D&D Beyond campaign (#801; spec: project doc
// claude/give-items-spec.md; data model: pb_migrations/1765320000_item_gifts.js; checks and the one count, giftsLeft:
// gifts_utils.js). Menno, 9 Dec: "give items to party members … steal items and give them to my party members".
//   • GET    /api/gifts/char/{char}           → {in, out, asks}: the character's gifts received, given (accepted take
//       requests count as gifts) and open take requests, each with left (what is left of it, gifts only). The owner
//       sees all its rows; the campaign table's DM and seated co-DM (D13a) and the owner of another verified character
//       in the same campaign (D16a) only rows of its current campaign, and a row with a private sheet on either side
//       only when they own a side or are the table's DM (D17a; a Hidden or unknown sharing counts as private, #844). A
//       Hidden character's gifts: its owner and the table's DM only, everyone else the 404 (#806 D12 A, #844). Deletes the character's pending rows whose two sides
//       no longer share the row's campaign (lazy: no hook on the D&D Beyond sync).
//   • POST   /api/gifts {from, src, qty, to}   → {gift}: from is the caller's own, qty at most what is left to give
//   • POST   /api/gifts/take {by, from, src, qty} → {gift}: by (the caller's own) asks from's owner for an item
//   • POST   /api/gifts/{id}/accept            → {gift}: a gift by to's owner, a take request (Give) by from's owner
//   • POST   /api/gifts/{id}/decline           → {ok}: the same people; deletes it
//   • DELETE /api/gifts/{id}                   → {ok}: pending only; a gift by from's owner, a take request by its asker
// Same campaign: both characters verified with the same non-empty characters.campaign (set only by the server from
// D&D Beyond's answer), read inside the write's transaction at give, ask, accept and Give. A campaign id anywhere in a
// request, a play record or a stored sheet is never used. Anyone not allowed, and anything missing: the same 404.
// A DM's gift its player hasn't shown to the party (gifts_utils secret): giving or accepting it 400, asking for it the 404,
// and only its two sides and its table's DM side see its rows.
// Board links never get here (server/board_maps.go tabletGate: 403). Rate: allowSave("gifts"), 120 writes a minute
// an account (D19a), with the caps of D15 (gifts_utils.js MAX) as the spam guard. Each handler require()s its helpers.

routerAdd("GET", "/api/gifts/char/{char}", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id, id = e.request.pathValue("char");
  const nope = () => new NotFoundError("{{plain:server.gift.notThere}}");
  const ch = G.side($app, id); if (!ch) throw nope();
  const own = ch.getString("owner") === me, camp = ch.getBool("verified") ? ch.getString("campaign") : "";
  let isDm = false, dmLike = false;
  if (!own && camp) {
    let T = null; try { T = $app.findFirstRecordByFilter("tables", "kind = 'campaign' && campaign = {:c}", { c: camp }); } catch (_) {}
    isDm = !!T && T.getString("dm") === me;
    dmLike = isDm || (!!T && require(`${__hooks}/board_hooks.js`).dmLike(T, me));
  }
  let member = false;
  if (!own && !dmLike && camp) { try { $app.findFirstRecordByFilter("characters", "owner = {:me} && verified = true && campaign = {:c}", { me, c: camp }); member = true; } catch (_) {} }
  if (!own && !dmLike && !member) throw nope();
  if (!own && !isDm && G.hidden(ch)) throw nope();   // #844: a Hidden sheet isn't there for the party or the co-DM
  // stale pending rows go (D14a, "Left the campaign"): accepted ones stay and keep subtracting from the giver
  const sides = {}, sideOf = c => (c in sides ? sides[c] : (sides[c] = G.side($app, c)));
  let rows = $app.findRecordsByFilter("item_gifts", "from = {:c} || to = {:c}", "created", 0, 0, { c: id });
  rows = rows.filter(r => {
    if (r.getString("state") !== "pending" || G.sameCampaign(sideOf(r.getString("from")), sideOf(r.getString("to")), r.getString("campaign"))) return true;
    // settled, read again in its own transaction (#872 attack: a plain delete let another gift take its removal again)
    try { $app.runInTransaction(tx => { const x = tx.findRecordById("item_gifts", r.id);
      if (x.getString("state") === "pending" && !G.sameCampaign(G.side(tx, x.getString("from")), G.side(tx, x.getString("to")), x.getString("campaign"))) G.dropRow(tx, x); }); } catch (_) {}
    return false;
  });
  const fromMyTable = t => { try { return require(`${__hooks}/board_hooks.js`).dmLike($app.findRecordById("tables", t), me); } catch (_) { return false; } };
  const sheets = {}, sheet = c => sheets[c] || (sheets[c] = G.sheetOf($app, c));
  if (!own) rows = rows.filter(r => {
    if (r.getString("campaign") !== camp) return false;
    const a = sideOf(r.getString("from")), b = sideOf(r.getString("to"));
    // a DM's gift hidden from the party (again): only its two sides see its row, and the DM side of the table it came
    // from, as on the sheet (gifts_utils secret). One no longer on the giver's sheet can't say: hidden too
    if (![a, b].some(s => s && s.getString("owner") === me)) {
      const sh = sheet(r.getString("from")), src = r.getString("src"), it = G.itemOn(sh.data, sh.state, src);
      if (!it && src.slice(0, 5) === "add-g") return false;
      if (G.secret(it) && !fromMyTable(String(it.inv.tbl || ""))) return false;
    }
    const priv = ![a, b].every(G.shared);
    return !priv || isDm || [a, b].some(s => s && s.getString("owner") === me);
  });
  const left = G.leftOf($app, rows.filter(r => !r.getBool("ask") || r.getString("state") === "accepted"), sheets);
  // pending gifts at 0 go (no sheet shows them, yet they count toward the caps: #846 review)
  const used = G.dropAllUsedUp($app, rows, left); rows = rows.filter(r => !used[r.id]);
  const out = { in: [], out: [], asks: [] };
  rows.forEach(r => {
    const open = r.getBool("ask") && r.getString("state") === "pending";
    const o = { id: r.id, campaign: r.getString("campaign"), from: r.getString("from"), to: r.getString("to"), fromName: r.getString("fromName"),
      ask: r.getBool("ask"), state: r.getString("state"), src: r.getString("src"), qty: r.getInt("qty"), fromBase: r.getInt("fromBase"),
      item: (() => { try { return JSON.parse(r.getString("item") || "null"); } catch (_) { return null; } })(), created: r.getString("created") };
    if (open) out.asks.push(o);
    else { o.left = left[r.id] || 0; (r.getString("to") === id ? out.in : out.out).push(o); }
  });
  return e.json(200, out);
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/gifts", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id;
  let b; try { b = G.checkGive(e.requestInfo().body); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  if (!require(`${__hooks}/table_utils.js`).allowSave("gifts", me)) throw new TooManyRequestsError("{{plain:server.gift.slowDown}}");
  const O = require(`${__hooks}/once_utils.js`);
  let out = null, no = "";
  $app.runInTransaction(tx => {
    const from = G.side(tx, b.from), to = G.side(tx, b.to);
    if (!from || from.getString("owner") !== me || !from.getBool("verified")) { no = "404"; return; }
    const camp = from.getString("campaign");
    if (!camp) { no = "camp"; return; }
    // a Hidden receiver isn't there for anyone else (#844); giving to your own Hidden character is fine
    if (!G.sameCampaign(from, to, camp) || (G.hidden(to) && to.getString("owner") !== me)) { no = "404"; return; }
    if (O.seen(tx, e, "give")) { no = "again"; return; }   // the same press again (#1202)
    const sh = G.sheetOf(tx, b.from), it = G.itemOn(sh.data, sh.state, b.src);
    if (!it) { no = "404"; return; }
    if (G.secret(it)) { no = "secret"; return; }
    if (it.full) { no = "full"; return; }
    const rows = tx.findRecordsByFilter("item_gifts", "from = {:f} && src = {:s}", "", 0, 0, { f: b.from, s: b.src }).map(G.plainRow);
    if (b.qty > G.giftsLeft(rows, it.qty).left - it.lost) { no = "more"; return; }
    if (G.overCap(tx, "by = {:me} && ask = false && state = 'pending'", { me }, G.MAX.give)) { no = "capGive"; return; }
    if (G.overCap(tx, "to.owner = {:o} && ask = false && state = 'pending'", { o: to.getString("owner") }, G.MAX.take)) { no = "capTake"; return; }
    const item = G.giftItem(it.inv, b.qty); if (!item) { no = "big"; return; }
    const r = new Record(tx.findCollectionByNameOrId("item_gifts"));
    r.set("campaign", camp); r.set("from", b.from); r.set("to", b.to); r.set("fromName", from.getString("name").slice(0, 80)); r.set("ask", false);
    r.set("state", "pending"); r.set("src", b.src); r.set("qty", b.qty); r.set("fromBase", it.qty - it.lost); r.set("item", item); r.set("by", me);   // (below the drops, #872)
    tx.save(r); out = r; O.keep(tx, e, "give");
  });
  if (no === "404") throw new NotFoundError("{{plain:server.gift.notThere}}");
  if (no === "camp") throw new BadRequestError("{{plain:server.gift.noCampaign}}");
  if (no === "secret") throw new BadRequestError("{{plain:server.gift.secret}}");
  if (no === "full") throw new BadRequestError("{{plain:server.gift.fullContainer}}");
  if (no === "more") throw new BadRequestError("{{plain:server.gift.notThatMany}}");
  if (no === "capGive") throw new BadRequestError("{{plain:server.gift.capGive}}");
  if (no === "capTake") throw new BadRequestError("{{plain:server.gift.capTake}}");
  if (no === "big") throw new BadRequestError("{{plain:server.gift.tooBig}}");
  if (no === "again") return e.json(200, { again: true });
  return e.json(200, { gift: { id: out.id, state: "pending", qty: out.getInt("qty"), src: out.getString("src"), to: out.getString("to") } });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/gifts/take", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id;
  let b; try { b = G.checkTake(e.requestInfo().body); } catch (err) { throw new BadRequestError(String(err.message || err)); }
  if (!require(`${__hooks}/table_utils.js`).allowSave("gifts", me)) throw new TooManyRequestsError("{{plain:server.gift.slowDown}}");
  const O = require(`${__hooks}/once_utils.js`);
  let out = null, no = "";
  $app.runInTransaction(tx => {
    const by = G.side(tx, b.by), from = G.side(tx, b.from);
    if (!by || by.getString("owner") !== me || !by.getBool("verified")) { no = "404"; return; }
    const camp = by.getString("campaign");
    if (!camp) { no = "camp"; return; }
    // the owner's sheet must be one the asker may read under the party rule (D17a): party or public (#844: Hidden too
    // is closed, else a take request tells, item by item, what a Hidden sheet carries)
    if (!G.sameCampaign(by, from, camp) || !G.shared(from)) { no = "404"; return; }
    if (O.seen(tx, e, "take")) { no = "again"; return; }   // the same press again (#1202)
    const sh = G.sheetOf(tx, b.from), it = G.itemOn(sh.data, sh.state, b.src);
    if (!it || G.unseen(it)) { no = "404"; return; }   // (not there for the asker, as on the sheet they see)
    if (it.full) { no = "full"; return; }
    if (G.overCap(tx, "by = {:me} && ask = true && state = 'pending'", { me }, G.MAX.ask)) { no = "capAsk"; return; }
    const item = G.giftItem(it.inv, b.qty); if (!item) { no = "big"; return; }
    const r = new Record(tx.findCollectionByNameOrId("item_gifts"));
    r.set("campaign", camp); r.set("from", b.from); r.set("to", b.by); r.set("fromName", from.getString("name").slice(0, 80)); r.set("ask", true);
    r.set("state", "pending"); r.set("src", b.src); r.set("qty", b.qty); r.set("fromBase", it.qty); r.set("item", item); r.set("by", me);
    tx.save(r); out = r; O.keep(tx, e, "take");
  });
  if (no === "404") throw new NotFoundError("{{plain:server.gift.notThere}}");
  if (no === "camp") throw new BadRequestError("{{plain:server.gift.noCampaign}}");
  if (no === "full") throw new BadRequestError("{{plain:server.gift.fullContainer}}");
  if (no === "capAsk") throw new BadRequestError("{{plain:server.gift.capAsk}}");
  if (no === "big") throw new BadRequestError("{{plain:server.gift.tooBig}}");
  if (no === "again") return e.json(200, { again: true });
  return e.json(200, { gift: { id: out.id, state: "pending", ask: true, qty: out.getInt("qty"), src: out.getString("src"), from: out.getString("from") } });
}, $apis.requireAuth("users"));

// accept: a gift by its receiver, a take request (Give) by the item's owner. Both sides are checked again; a pending
// row whose sides left the campaign goes (404). A gift the giver used up meanwhile goes (400), one partly used up is
// accepted with what is left (its qty stored lower); a Give of an item that a sync removed goes (400), of fewer than
// asked hands over what is left. Accepting counts toward the receiver's 50 added items. An item too big for the
// receiver's sheet (a row from before #942): 400, the row stays pending.
routerAdd("POST", "/api/gifts/{id}/accept", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id, id = e.request.pathValue("id");
  if (!require(`${__hooks}/table_utils.js`).allowSave("gifts", me)) throw new TooManyRequestsError("{{plain:server.gift.slowDown}}");
  let out = null, no = "", name = "";
  $app.runInTransaction(tx => {
    let r; try { r = tx.findRecordById("item_gifts", id); } catch (_) { no = "404"; return; }
    const ask = r.getBool("ask"), from = G.side(tx, r.getString("from")), to = G.side(tx, r.getString("to"));
    const who = ask ? from : to;
    if (r.getString("state") !== "pending" || !who || who.getString("owner") !== me) { no = "404"; return; }
    if (!G.sameCampaign(from, to, r.getString("campaign"))) { G.dropRow(tx, r); no = "404"; return; }
    // a row stored before #942 whose item the receiver's sheet would drop: refused before anything else is written
    // (after the campaign check, whose drop is meant) and kept pending (the giver can withdraw it)
    let item = null; try { item = JSON.parse(r.getString("item") || "null"); } catch (_) {}
    if (G.size(item) > G.MAX.item) { no = "big"; return; }
    const sh = G.sheetOf(tx, r.getString("from")), it = G.itemOn(sh.data, sh.state, r.getString("src"));
    const rows = tx.findRecordsByFilter("item_gifts", "from = {:f} && src = {:s}", "", 0, 0, { f: r.getString("from"), s: r.getString("src") }).map(G.plainRow);
    // hidden again since it was asked for or offered: it waits (the receiver's copy would be open to the party)
    if (G.secret(it)) { name = r.getString("fromName"); no = ask ? "secret" : "hidden"; return; }
    const left = ask && it ? G.giftsLeft(rows, it.qty).left - it.lost : 0;
    // Give: the owner's consent; what is left is checked now (a pending ask took nothing off). None left: the request goes
    if (ask && left <= 0) { tx.delete(r); no = "youNoLonger"; return; }
    if (!ask && (!it || !(G.handOver(rows, r.id, it.qty, it.lost) > 0))) { name = r.getString("fromName"); G.dropUsedUp(tx, r, rows, it ? it.qty : 0); no = "noLonger"; return; }
    // the receiver's 50 added items, checked before anything below is written (#872: a refused Accept used to save the
    // other rows' new fromBase, and each press made the next gift worth one more)
    let st = {}; try { st = JSON.parse(tx.findFirstRecordByFilter("play", "character = {:c}", { c: r.getString("to") }).getString("state") || "{}") || {}; } catch (_) {}
    const addm = st.addm && typeof st.addm === "object" && !Array.isArray(st.addm) ? st.addm : {};
    if (Object.keys(addm).filter(k => addm[k] && typeof addm[k] === "object" && !("gone" in addm[k])).length >= G.MAX.added) { no = "added"; return; }
    if (ask) {
      // fewer than asked: Give hands over what is left
      if (left < r.getInt("qty")) r.set("qty", left);
      r.set("fromBase", it.qty - it.lost);   // (the drops: below the base, so recording them on D&D Beyond isn't taken off this gift too)
    } else {
      // partly used up since it was given: only what is left goes, and the removal that cut it is used up (gifts_utils
      // shrinkTo and settle), so the other rows keep what they had
      const sh2 = G.shrinkTo(rows, r.id, it.qty, it.lost);
      if (sh2) {
        r.set("qty", sh2.qty);
        for (const k in sh2.bases) { if (k === r.id) { r.set("fromBase", sh2.bases[k]); continue; } const o = tx.findRecordById("item_gifts", k); o.set("fromBase", sh2.bases[k]); tx.save(o); }
      }
      // the giver's drops sit below the accepted gift's base: recording them on D&D Beyond later isn't a removal from
      // this gift (#872 attack: else a drop cut at Accept counted again, and the giver got items back)
      if (it.lost > 0) r.set("fromBase", Math.min(r.getInt("fromBase"), it.qty - it.lost));
    }
    r.set("state", "accepted"); tx.save(r); out = r;
  });
  if (no === "404") throw new NotFoundError("{{plain:server.gift.gone}}");
  if (no === "secret") throw new BadRequestError("{{plain:server.gift.secret}}");
  if (no === "hidden") throw new BadRequestError("{{plain:server.gift.hidden name=" + name + "}}");
  if (no === "youNoLonger") throw new BadRequestError("{{plain:server.gift.youNoLonger}}");
  if (no === "noLonger") throw new BadRequestError("{{plain:server.gift.noLonger name=" + name + "}}");
  if (no === "added") throw new BadRequestError("{{plain:server.gift.addedFull}}");
  if (no === "big") throw new BadRequestError("{{plain:server.gift.tooBig}}");
  return e.json(200, { gift: { id: out.id, state: "accepted", ask: out.getBool("ask"), qty: out.getInt("qty"), src: out.getString("src"), from: out.getString("from"), to: out.getString("to") } });
}, $apis.requireAuth("users"));

// decline (by whoever may accept it) and cancel (DELETE, by whoever made it): pending rows only, deleted. Read, checked
// and deleted in one transaction (#845): an Accept landing in between would otherwise be deleted after it counted, and
// the item would exist twice (on the receiver's sheet, and back on the giver's).
routerAdd("POST", "/api/gifts/{id}/decline", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id;
  if (!require(`${__hooks}/table_utils.js`).allowSave("gifts", me)) throw new TooManyRequestsError("{{plain:server.gift.slowDown}}");
  if (!G.dropPending($app, e.request.pathValue("id"), me, false)) throw new NotFoundError("{{plain:server.gift.gone}}");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/gifts/{id}", (e) => {
  const G = require(`${__hooks}/gifts_utils.js`), me = e.auth.id;
  if (!require(`${__hooks}/table_utils.js`).allowSave("gifts", me)) throw new TooManyRequestsError("{{plain:server.gift.slowDown}}");
  if (!G.dropPending($app, e.request.pathValue("id"), me, true)) throw new NotFoundError("{{plain:server.gift.gone}}");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));
