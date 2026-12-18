// Tests for the sign-in log's method names (server/record_hooks.go signInProvider, #571): each social sign-in we
// offer (Google, Apple, Discord, Twitch) is logged under its own name, whatever its case, and any other provider as
// "other". The whole route (an outside sign-in logged as one row) is checked against a real server by
// tools/test/web/oauthtest.py; the signins.method choices by tools/test/web/signintest.py.
// Run: cd server && go test -run SignInProvider .
package main

import "testing"

func TestSignInProvider(t *testing.T) {
	for in, want := range map[string]string{
		"google": "google", "apple": "apple", "discord": "discord", "twitch": "twitch", "Twitch": "twitch",
		"oidc": "other", "github": "other", "": "other",
	} {
		if got := signInProvider(in); got != want {
			t.Errorf("signInProvider(%q) = %q, want %q", in, got, want)
		}
	}
}
