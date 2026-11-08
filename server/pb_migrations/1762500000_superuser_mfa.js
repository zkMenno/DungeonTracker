/// <reference path="../pb_data/types.d.ts" />
// 30 Oct 2026: two steps for the PocketBase dashboard (pre-launch review). Caddy already asks for a password before
// /_/ (AppInfra caddy/Caddyfile, DND_ADMIN_*), but the superuser login itself can be tried straight against the API.
// With MFA on, a superuser signs in with the password AND a code mailed to their address (PocketBase's OTP), so a
// leaked or guessed password alone gets nobody in. Locked out (mail down, or the code cap in pb_hooks/admin.pb.js
// used up by someone else)? On the server: `pocketbase superuser otp <email>` makes a code without any mail; a restart
// of the dnd container also resets the cap. (`superuser upsert` only sets the password: with MFA on it isn't enough.)
// (Comment corrected 8 Nov 2026; the migration itself is unchanged.)
// Not in test runs (DDB_FIXTURES set: tools/devserver.sh, CI): the tests sign in as superuser with a password.
// Down: back to the password alone.
migrate((app) => {
  if ($os.getenv("DDB_FIXTURES")) return;
  const su = app.findCollectionByNameOrId("_superusers");
  su.otp.enabled = true; su.otp.duration = 300; su.otp.length = 8;
  su.mfa.enabled = true; su.mfa.duration = 600;
  app.save(su);
}, (app) => {
  const su = app.findCollectionByNameOrId("_superusers");
  su.mfa.enabled = false; su.otp.enabled = false;
  app.save(su);
});
