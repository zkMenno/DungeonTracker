// Emails in any letter case (#451, break-it A1 on #436): the address a player types for a sign-in code or a password
// sign-in is trimmed and lowercased before PocketBase reads it. PocketBase finds the account by the exact text, and
// its users email index isn't case-blind, so "Cap@…" for the account "cap@…" found nothing: the code hook then tried
// to make a second account and clashed ("Couldn't send the email right now"), and the right password got "Email or
// password not right". A leading or trailing space failed PocketBase's email check before any JS hook ran, which is
// why this is a Go step and not a hook (like otpTries in pocketbase-main.go). Every account the app makes is saved in
// lowercase (the code sign-up in pb_hooks/ddb.pb.js), so a lowercase address finds it; an account saved with capitals
// (an outside login or the superuser) is found case-blind by the two sign-in hooks (findAnyCase in
// pb_hooks/mail_utils.js). Only the users collection's request-otp and auth-with-password, matched by pattern (the
// collection's id and any letter case reach the same routes, as for otpTries). A password sign-in's identity is
// lowercased only when it holds an "@": usernames are left as typed. JSON and form bodies; anything else goes on as
// it came (PocketBase answers it as before). A JSON key in another letter case ("Email") is renamed to the exact one,
// so the mail budget counts it (#501 item 3). Checked by server/email_case_test.go and tools/test/web/emailcasetest.py.
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

var signInPath = regexp.MustCompile(`(?i)^/api/collections/(users|_pb_users_auth_)/(request-otp|auth-with-password)$`)

// emailCase rewrites the address in a sign-in request (above), then passes the request on.
func emailCase(e *core.RequestEvent) error {
	m := signInPath.FindStringSubmatch(e.Request.URL.Path)
	if e.Request.Method != http.MethodPost || m == nil || e.Request.Body == nil {
		return e.Next()
	}
	field := "email"
	if strings.EqualFold(m[2], "auth-with-password") {
		field = "identity"
	}
	raw, err := io.ReadAll(e.Request.Body) // already capped by dtBodyLimit
	if err != nil {
		return e.Next() // too big or cut off: PocketBase's own answer
	}
	out := normaliseSignIn(e.Request.Header.Get("Content-Type"), raw, field)
	if out == nil {
		return e.BadRequestError("Send the address once.", nil)
	}
	e.Request.Body = &router.RereadableReadCloser{ReadCloser: io.NopCloser(bytes.NewReader(out))}
	e.Request.ContentLength = int64(len(out))
	e.Request.Header.Set("Content-Length", strconv.Itoa(len(out)))
	return e.Next()
}

// lowerAddr: the address trimmed, and lowercased when it is an email (an "@" in it; "identity" may be a username).
// A to Z only, as SQLite's lower() does (the case-blind lookup in mail_utils.js): an account saved as "Élise@…" by an
// outside login is then still found as typed (review of #451).
func lowerAddr(field, v string) string {
	v = strings.TrimSpace(v)
	if field == "email" || strings.Contains(v, "@") {
		v = strings.Map(func(r rune) rune {
			if r >= 'A' && r <= 'Z' {
				return r + ('a' - 'A')
			}
			return r
		}, v)
	}
	return v
}

// normaliseSignIn returns the body with field's text value trimmed and lowercased (lowerAddr), under the exact key
// field even when it came as "Email" or "IDENTITY" (JSON only: PocketBase reads form keys exactly). A body it can't
// read, or without that field as text, comes back unchanged; a JSON body with the field twice in different case, nil.
func normaliseSignIn(contentType string, body []byte, field string) []byte {
	mt, _, _ := mime.ParseMediaType(contentType)
	switch mt {
	case "application/json", "":
		var obj map[string]json.RawMessage
		if json.Unmarshal(body, &obj) != nil {
			return body
		}
		// the key in any letter case, as PocketBase's own reading takes it ("Email" fills its email): renamed to the exact
		// key, so the hooks that read body.email (the mail budget in pb_hooks/ddb.pb.js) see the same address PocketBase
		// mails (#501 item 3). Two such keys ("email" and "EMAIL") are refused: which one PocketBase takes is a guess.
		key, n := "", 0
		for k := range obj {
			if strings.EqualFold(k, field) {
				key, n = k, n+1
			}
		}
		if n > 1 {
			return nil
		}
		var s string
		if n == 0 || json.Unmarshal(obj[key], &s) != nil {
			return body
		}
		enc, _ := json.Marshal(lowerAddr(field, s))
		delete(obj, key)
		obj[field] = enc
		out, err := json.Marshal(obj)
		if err != nil {
			return body
		}
		return out
	case "application/x-www-form-urlencoded":
		vals, err := url.ParseQuery(string(body))
		if err != nil || !vals.Has(field) {
			return body
		}
		vals.Set(field, lowerAddr(field, vals.Get(field)))
		return []byte(vals.Encode())
	}
	return body
}
