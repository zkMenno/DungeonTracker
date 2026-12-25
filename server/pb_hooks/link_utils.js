// Linking a Google, Apple, Discord or Twitch login to the account you are signed in to (#1083; account.pb.js): the one-use
// permission. A right emailed "link" code gives the page a random key; the sign-in hook takes that key once, for the
// same account and the same service, within 10 minutes. Kept in the server's memory ("link-ok:<user id>" =
// "<when>|<service>|<key>"; table_utils.js sweepStore drops old ones): a restart means asking for a new code.
// Not a hook file (no .pb.js); hooks require() it. st: $app.store(); now: the time in ms (a test gives its own).
const LIFE = 10 * 60 * 1000, K = uid => "link-ok:" + uid;
const NAMES = { google: "Google", apple: "Apple", discord: "Discord", twitch: "Twitch" };
module.exports.nameOf = p => NAMES[p] || p;
module.exports.give = (st, uid, provider, key, now) => { st.set(K(uid), now + "|" + provider + "|" + key); };
// takes the permission in one atomic step, so two sign-ins at once can't both use it: what was stored, or "" when the
// key is wrong, used, too old or for another service (a wrong try leaves the real one in place)
module.exports.take = (st, uid, provider, key, now) => {
  let got = "";
  st.setFunc(K(uid), old => { const s = String(old || ""), p = s.split("|");
    if (!key || p.length !== 3 || p[1] !== provider || p[2] !== key || now - Number(p[0]) > LIFE) return s;
    got = s; return ""; });
  return got;
};
// gives a taken permission back with its first time (the wrong Google account was picked: no second mail needed), only
// into an empty slot: a newer permission wins
module.exports.putBack = (st, uid, got) => { st.setFunc(K(uid), old => String(old || "") || got); };
