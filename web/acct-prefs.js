// ── Settings on the account (#699 "Account prefs", slice A; spec: the D&D project doc claude/account-prefs-spec.md) ──
// One device copy of the signed-in account's settings, shared by every page of that account (the DM screen today; the
// sheet in slice B), kept in step with the account's own record through POST/GET /api/prefs (server/pb_hooks/prefs.pb.js).
// Why: the DM's switches (and later the sheet's looks, dice and orders) stayed on one device; now they follow the account.
// The rules every page and the server share come from server/pb_hooks/prefs_utils.js, built in as PU (tools/build.js):
// the keys (PU.KEYS) and the change time of a new value (PU.stamp: never before a time already seen, so a phone whose clock
// is behind still wins with a later change).
// Saved on this device as dt-prefs = {acct, p, at, pend, seeded, seededT}:
//   acct    the account these are (another account signed in: wiped, its unsent changes dropped, Menno 8 Dec, D6)
//   p, at   key → value, key → its change time (ms): the account's as last heard, with this device's changes over it
//   pend    keys changed here and not yet confirmed by the account (kept over a forced sign-out: web/sw-register.js unsent)
//   seeded  this device has offered its own older settings to this account once (untimed: they only fill keys the
//           account doesn't have yet), skipped when web/sw-register.js claimLocal left the "no cache seed for <id>" flag
//           (dt-prefs-noseed = <id>: the device held another account's data, so its caches aren't this account's)
//   seededT the sheet has sent an older version's timed settings once (timed() below; its own mark, so the DM screen
//           setting `seeded` first doesn't skip them)
// Every write reads dt-prefs again first, so two tabs never overwrite each other's waiting changes. Changes go after a
// 1.5 s pause (one request for a burst of taps; the server takes 60 a minute); a failed or refused-for-now send is tried
// again after 5, 10, 20… s, at most 60 s (the server's Retry-After when it gives one), and as soon as the device is
// back online or the live connection comes back. Keys the account refuses (bad, full) leave pend and are never sent
// again: this device keeps showing its own value until the account's arrives.
// Live: the server pings dt/prefs/<account id> (no content) when the record changes; the page then reads it (GET).
// Signed out: device only, no request.
// AcctPrefs({pb, seed, timed, on}) → {get, set, start}: seed() gives this page's older device caches as {key: value};
// timed() (the sheet, #699 slice B) gives {p, at}: settings an older version kept with their change times (a character's
// play record), sent once per account per device (its own mark, seededT) with their times, so the newer time wins on the account (PU.merge); not
// skipped by the "no cache seed" flag (they come from this account's own record, not from the device's caches); on(p)
// runs when the account's values changed what get() returns.
// Built in twice (tools/build.js): /acct-prefs.js for the DM screen, and inside the sheet engine (engine/main.js), each
// with PU.
/* global PU */
(() => {
  const KEY = 'dt-prefs', NOSEED = 'dt-prefs-noseed';
  const get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {} };
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const parse = () => { try { return obj(JSON.parse(get(KEY) || 'null')); } catch (_) { return {}; } };
  // the device copy for account `me` ('' signed out): another account's is never read (wiped on the next save)
  const read = me => { const c = parse(); const o = (c.acct || '') === me ? c : {};
    return { acct: me, p: obj(o.p), at: obj(o.at), pend: obj(o.pend), seeded: o.seeded === true, seededT: o.seededT === true }; };
  // signed out, a copy still holding an account's settings (kept unsent changes) is left alone
  const save = c => { if (!c.acct && parse().acct) return; put(KEY, JSON.stringify(c)); };

  window.AcctPrefs = o => {
    const pb = o.pb;
    const me = () => (pb && pb.authStore && pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id) || '';
    let started = false, busy = false, T = 0, wait = 0, until = 0, sends = 0;
    const call = async (body) => {
      const r = await fetch('/api/prefs', { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: pb.authStore.token }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
      if (!r.ok) throw { status: r.status, after: parseInt(r.headers.get('Retry-After') || '', 10) };
      return obj(await r.json());
    };
    // on(p) when the values differ from those the page last had (from the account, or from another tab of this device:
    // its change lands in the shared copy first, so comparing with the copy alone would miss it)
    let had = '';
    const told = p => { had = JSON.stringify(p); return p; };
    const fire = p => { if (JSON.stringify(p) !== had && o.on) o.on(told(p)); };
    // the account's answer laid over the device copy: every key it holds wins, except one changed here and not confirmed
    const take = (c, r) => {
      const ap = obj(r.p), aat = obj(r.at);
      for (const k of Object.keys(ap)) { if (c.pend[k]) continue; c.p[k] = ap[k]; if (aat[k]) c.at[k] = aat[k]; }
      save(c); fire(c.p);
    };
    const soon = ms => { if (!started) return; clearTimeout(T); T = setTimeout(send, Math.max(ms == null ? 1500 : ms, until - Date.now())); };
    async function send(){
      const id = me(); if (busy || !id) return;
      let c = read(id); const flag = get(NOSEED) === id, p = {}, at = {};
      for (const k of Object.keys(c.pend)) if (k in c.p) { p[k] = c.p[k]; at[k] = c.at[k]; }
      // the once-per-account offer of an older version's timed settings, then of this device's older caches, untimed
      // (the account's own values stay)
      // (timed: its own mark, seededT, so a device whose DM screen set `seeded` first still sends them once; review of B)
      if (!c.seededT && o.timed) { const t = obj(o.timed()), tp = obj(t.p), ta = obj(t.at);
        for (const k of Object.keys(tp)) if (!(k in p) && PU.KEYS.includes(k)) { p[k] = tp[k]; if (ta[k] > 0) at[k] = ta[k]; } }
      if (!c.seeded && !flag) { const s = obj(o.seed && o.seed()); for (const k of Object.keys(s)) if (!(k in p) && PU.KEYS.includes(k)) p[k] = s[k]; }
      const done = () => { c.seeded = true; if (o.timed) c.seededT = true; if (flag) put(NOSEED, null); };
      if (!Object.keys(p).length) { if (!c.seeded || (o.timed && !c.seededT)) { done(); save(c); } return; }
      busy = true; let r;
      try { r = await call({ p, at }); }
      catch (e) {
        busy = false;
        if ([400, 401, 403, 404].includes(e && e.status)) return;   // refused: trying again won't help (the next change tries)
        wait = Math.min(60000, wait ? wait * 2 : 5000);
        const ms = e && e.after > 0 ? Math.min(60000, e.after * 1000) : wait; until = Date.now() + ms; return soon(ms);
      }
      busy = false; wait = 0; until = 0; sends++;
      c = read(id);   // again: another tab, or a tap here, may have changed it meanwhile
      for (const k of Object.keys(p)) if (!(k in at) || c.at[k] === at[k]) delete c.pend[k];   // changed again since: still waiting
      for (const k of [].concat(r.bad || [], r.full || [])) if (!(k in at) || c.at[k] === at[k]) delete c.pend[k];
      done(); take(c, r);
      if (Object.keys(c.pend).length) soon();
    }
    // reads the account's record; dropped when a send finished meanwhile (its answer is newer)
    async function pull(){ const id = me(), n = sends; if (!id) return; try { const r = await call(); if (n === sends && !busy && me() === id) take(read(id), r); } catch (_) {} }
    return {
      get: () => told(read(me()).p),
      // vals: {key: value}; only keys whose value changed are stamped and sent
      set: vals => {
        const c = read(me()); let seen = Math.max(0, ...Object.values(c.at).map(Number).filter(isFinite)), any = false;
        for (const k of Object.keys(vals)) {
          if (!PU.KEYS.includes(k) || (k in c.p && same(c.p[k], vals[k]))) continue;
          c.at[k] = seen = PU.stamp(seen); c.p[k] = vals[k]; c.pend[k] = 1; any = true;
        }
        if (any) { save(c); told(c.p); soon(); }
      },
      // after the page's own start: on the DM screen claimLocal (web/dm.js "Start") runs right after this, so the first
      // send waits a tick and sees the flag it may leave
      start: () => {
        const id = me(); if (started || !id) return; started = true;
        soon(0); pull();
        let t = 0; const again = () => { wait = 0; until = 0; soon(0); pull(); };
        const sub = window.liveSub(pb, () => pb.realtime.subscribe('dt/prefs/' + id, () => { clearTimeout(t); t = setTimeout(pull, 300); }));
        window.onReconnect(pb, again, sub.ready);
        addEventListener('online', again);
        addEventListener('storage', e => { if (e.key === KEY) fire(read(id).p); });   // another tab's change, shown here at once
      }
    };
  };
})();
