// A player's settings on the account (#699 Account prefs; spec: the project doc claude/account-prefs-spec.md, D1–D8
// Menno 8 Dec): which keys follow the account, how each is checked, how two copies merge, and how a change is timed.
// One source for three places: the server's /api/prefs route (prefs.pb.js require()s it inside its handlers; not a hook
// file, no .pb.js), and the sheet engine and the DM page (tools/build.js puts this file in as PU, the way foes_utils.js
// is shared, #535), so a device and the account never disagree on what a setting may hold or which copy wins.
// Pure (no PocketBase globals, no TextEncoder: the server's script engine has none), so tools/test/prefs-utils.js
// tests it with plain node.
//
// Stored shape (user_prefs.data, pb_migrations/1765130000_user_prefs.js): {p: {key: value}, at: {key: change time ms}}.
// A key with no time is a seed (a device's old cache, sent once): it only fills a key the record doesn't have yet.

const MAX = { list: 300, text: 160, keys: 60, entry: 8000, all: 32000 };   // as the engine's PREF_MAX (03-play-state.js)
const AHEAD = 60000;   // a change time more than a minute past the server's clock is stored as now

// the checkers, verbatim from the engine (src/engine/03-play-state.js PREF_UI / PREF_SPEC): a value → its clean form,
// or undefined when it can't be one
const prefText = re => v => (typeof v === "string" && re.test(v) ? v : undefined);
const prefBool = v => (typeof v === "boolean" ? v : undefined);
const prefList = v => (Array.isArray(v) ? v.slice(0, MAX.list).filter(x => typeof x === "string" && x.length <= MAX.text && !x.includes("<")) : undefined);
const prefKey = prefText(/^[a-z][a-z0-9_-]{0,40}$/);
const prefMap = f => v => { if (!v || typeof v !== "object" || Array.isArray(v)) return undefined; const o = {};
  Object.keys(v).slice(0, MAX.keys).forEach(k => { const x = k.length <= 60 && !/^__|</.test(k) ? f(v[k]) : undefined; if (x !== undefined) o[k] = x; });
  return Object.keys(o).length ? o : undefined; };
const prefWord = prefText(/^[a-z]{1,12}$/);

// The keys that live on the account (D3 a): the look, sounds, dice, rolling and sorting choices, and the DM screen's
// three enemy switches (until now device-only, dm-foes-prefs {hid, each, rollHp}). The other PREF_SPEC keys (orders,
// pins, favourites) stay per character in the play record.
const SPEC = {
  skin: prefKey, theme: prefText(/^(light|dark|auto)$/), lookDice: prefMap(prefKey), asked: prefBool,
  snd: v => (v && typeof v === "object" ? { on: v.on === true, vol: Number.isFinite(+v.vol) && v.vol !== null && v.vol !== "" ? Math.max(0, Math.min(100, Math.round(+v.vol))) : 50 } : undefined),
  myDice: v => { if (!Array.isArray(v)) return undefined; return v.slice(0, 10).filter(e => e && typeof e === "object" && typeof e.id === "string" && /^[a-z0-9]{6}$/.test(e.id)
    && JSON.stringify(e).length <= 600 && !JSON.stringify(e).includes("<")).map(e => JSON.parse(JSON.stringify(e))); },
  dice: prefKey, diceAuto: prefBool, dicePrompted: prefBool, diceBySkin: prefMap(prefKey), diceOrder: prefList, diceGroupOrder: prefList,
  rolling: prefText(/^(auto|throw|own)$/), askAdv: prefBool, rollSpeed: prefWord, othersDice: prefBool,
  growN: v => (Number.isInteger(v) && v >= 1 && v <= 10 ? v : undefined), qrSort: prefWord, skSort: prefWord,
  foeHid: prefBool, foeEach: prefBool, foeRollHp: prefBool,
};
const KEYS = Object.keys(SPEC);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// UTF-8 bytes of v as JSON (as the JSON field counts them), counted by hand
function bytes(v) {
  const s = JSON.stringify(v); let n = 0;
  if (s === undefined) return 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

// a sent map checked: {p: the clean values, bad: the keys refused}. Refused: an unknown key, a value its checker can't
// clean, a "<" anywhere in a key or a value (the engine's rule: no markup in what a page shows back), over MAX.entry
function check(p) {
  const out = {}, bad = [];
  if (!p || typeof p !== "object" || Array.isArray(p)) return { p: out, bad };
  Object.keys(p).forEach(k => {
    const v = has(SPEC, k) && !k.includes("<") && !String(JSON.stringify(p[k])).includes("<") ? SPEC[k](p[k]) : undefined;
    if (v === undefined || bytes(v) > MAX.entry) bad.push(k); else out[k] = v;
  });
  return { p: out, bad };
}

const time = t => (typeof t === "number" && isFinite(t) && t > 0 ? t : 0);   // 0: untimed (a seed)

// incoming {p, at} merged into stored {p, at} at server time now, key by key, whole values only: the newer change time
// wins, an equal time keeps the stored one, an untimed key only fills a key the record doesn't have (the first seed
// stands), a time over a minute ahead counts as now. A key that would take the map past MAX.all (or is over
// MAX.entry) isn't taken and comes back in full; stored values are never dropped to make room.
function merge(stored, incoming, now) {
  const sp = (stored && stored.p) || {}, sa = (stored && stored.at) || {}, ip = (incoming && incoming.p) || {}, ia = (incoming && incoming.at) || {};
  let p = {}; const at = {}, full = [];
  Object.keys(sp).forEach(k => { p[k] = sp[k]; if (time(sa[k])) at[k] = time(sa[k]); });
  Object.keys(ip).sort().forEach(k => {
    let t = time(ia[k]); if (t > now + AHEAD) t = now;
    if (has(p, k) && !(t > (at[k] || 0))) return;
    const next = Object.assign({}, p, { [k]: ip[k] });
    if (bytes(ip[k]) > MAX.entry || bytes(next) > MAX.all) { full.push(k); return; }
    p = next; if (t) at[k] = t; else delete at[k];
  });
  return { p, at, full };
}

// a change time for now: the clock, but past the newest time this copy has seen (the engine's tick(), 03-play-state.js),
// so a phone whose clock runs behind still beats a change it has already seen
const stamp = seen => Math.max(Date.now(), (Number(seen) || 0) + 1);

module.exports = { KEYS, MAX, check, bytes, merge, stamp };
