// Tests for reading the sign-in code's id (server/pocketbase-main.go otpIDFrom, #230 from the #216 pentest): the
// three-wrong-codes count must see the id however its key is spelled ("otpId", "OtpId", "otp_id", "OTP-ID"), because
// PocketBase's JSON reading ignores key case, "_" and "-"; a body with two spellings, or an id that isn't one string
// (a form field sent twice), is refused, as it could count one id while PocketBase tries another.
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
		// PocketBase's binding (encoding/json/v2, case-insensitive names) also ignores "_" and "-" (review of #230)
		{map[string]any{"otp_id": "abc"}, "abc", true},
		{map[string]any{"OTP-ID": "abc"}, "abc", true},
		{map[string]any{"o_t_p_i_d": "abc"}, "abc", true},
		{map[string]any{"otpId": "abc", "otp_id": "xyz"}, "", false},
		// a form field sent twice comes as a list (PocketBase uses its first): refused, not skipped
		{map[string]any{"otpId": []any{"abc", "abc"}}, "", false},
		{map[string]any{"otpId": 12}, "", false},
	} {
		if id, ok := otpIDFrom(c.body); id != c.id || ok != c.ok {
			t.Errorf("otpIDFrom(%v) = %q, %v; want %q, %v", c.body, id, ok, c.id, c.ok)
		}
	}
}
