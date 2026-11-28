// Tests for the sign-in email step (server/email_case.go, #451): the address is trimmed and lowercased in JSON and
// form bodies, a username identity keeps its letters, and anything else passes unchanged. The whole route (a code and
// a password sign-in typed with capitals) is checked against a real server by tools/test/web/emailcasetest.py.
// Run: cd server && go test -run EmailCase .
package main

import (
	"encoding/json"
	"testing"
)

func TestEmailCase(t *testing.T) {
	get := func(b []byte, k string) string {
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		s, _ := m[k].(string)
		return s
	}
	out := normaliseSignIn("application/json", []byte(`{"email":"  Cap.Letters@Example.TEST "}`), "email")
	if got := get(out, "email"); got != "cap.letters@example.test" {
		t.Errorf("json email: %q", got)
	}
	out = normaliseSignIn("application/json; charset=utf-8", []byte(`{"identity":" Me@X.Test","password":"Keep-Case-123"}`), "identity")
	if get(out, "identity") != "me@x.test" || get(out, "password") != "Keep-Case-123" {
		t.Errorf("json identity: %s", out)
	}
	out = normaliseSignIn("application/json", []byte(`{"identity":" UserName ","password":"p"}`), "identity")
	if get(out, "identity") != "UserName" {
		t.Errorf("a username keeps its letters (trimmed only): %s", out)
	}
	if got := lowerAddr("email", "Élise@X.Test"); got != "Élise@x.test" {
		t.Errorf("only A to Z are lowercased, as SQLite's lower(): %q", got)
	}
	out = normaliseSignIn("application/x-www-form-urlencoded", []byte(`email=+A%40B.Test&x=1`), "email")
	if string(out) != "email=a%40b.test&x=1" {
		t.Errorf("form: %s", out)
	}
	for _, c := range []struct{ ct, body string }{
		{"application/json", `not json`},
		{"application/json", `{"email":5}`},
		{"application/json", `{"other":"X@Y"}`},
		{"multipart/form-data; boundary=x", `--x--`},
	} {
		if out := normaliseSignIn(c.ct, []byte(c.body), "email"); string(out) != c.body {
			t.Errorf("unchanged %q: got %s", c.body, out)
		}
	}
	for p, want := range map[string]bool{
		"/api/collections/users/request-otp": true, "/api/collections/USERS/Auth-With-Password": true,
		"/api/collections/_pb_users_auth_/request-otp": true, "/api/collections/_superusers/auth-with-password": false,
		"/api/collections/users/auth-with-otp": false,
	} {
		if signInPath.MatchString(p) != want {
			t.Errorf("path %s: want %v", p, want)
		}
	}
}
