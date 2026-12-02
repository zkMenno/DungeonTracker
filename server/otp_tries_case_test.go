// Tests for reading the sign-in code's id (server/pocketbase-main.go otpIDFrom, #230 from the #216 pentest): the
// three-wrong-codes count must see the id however its key is spelled ("otpId", "OtpId", "OTPID"), because PocketBase's
// own JSON reading ignores key case; a body with two spellings is refused, as it could count one id and try another.
// Run: cd server && go test -run OtpID .
package main

import "testing"

func TestOtpIDFrom(t *testing.T) {
	for _, c := range []struct {
		body map[string]any
		id   string
		ok   bool
	}{
		{map[string]any{"otpId": "abc", "password": "1"}, "abc", true},
		{map[string]any{"OtpId": "abc"}, "abc", true},
		{map[string]any{"OTPID": "abc"}, "abc", true},
		{map[string]any{"password": "1"}, "", true},
		{map[string]any{"otpId": nil}, "", true},
		{map[string]any{"otpId": "abc", "OTPID": "xyz"}, "", false},
	} {
		if id, ok := otpIDFrom(c.body); id != c.id || ok != c.ok {
			t.Errorf("otpIDFrom(%v) = %q, %v; want %q, %v", c.body, id, ok, c.id, c.ok)
		}
	}
}
