// Record hooks in Go that run on hot paths (#88, from the overnight sweep #70 and the #69 review, 12 Nov 2026).
// A JS hook takes one of the 15 pooled JS engines for every call. The first two ran often enough for that to matter:
//
//   - enrichCharacter runs for every character record PocketBase sends: N engines for a list of N, and once per
//     subscriber for a live update. It was the onRecordEnrich guard in pb_hooks/ddb.pb.js (#44). Since #32 it also
//     replaces the paid-book rules text of a sheet going to anyone but its owner (server/rules_text.go).
//
//   - logSignIn runs for every auth answer, including the token refresh on every sheet, home and DM page load. It was
//     the onRecordAuthRequest hook in pb_hooks/signins.pb.js (#63).
//
//   - keepUserName (#230) keeps users.name as it was on a player's own account change.
//
//   - saveChangedOnly (#1207) keeps one save of an account from undoing another.
//
//   - enrichPlay, guardListQuery and guardSubQuery (#766): a DM's gift stays private to its sheet, and no search can
//     name it (server/play_dm_strip.go).
//
// Same behaviour as the JS versions, pinned by tools/test/web/expandtest.py (enrich) and signintest.py (sign-in log).
package main

import (
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/spf13/cast"
)

func registerRecordHooks(app core.App) {
	app.OnRecordEnrich("characters").BindFunc(enrichCharacter)
	app.OnRecordAuthRequest("users").BindFunc(logSignIn)
	app.OnRecordUpdateRequest("users").BindFunc(keepUserName)
	app.OnRecordUpdate("users", "staff").BindFunc(saveChangedOnly)
	app.OnRecordEnrich("play").BindFunc(func(e *core.RecordEnrichEvent) error { return enrichPlay(app, e) })
	app.OnRecordsListRequest().BindFunc(guardListQuery)
	app.OnRealtimeSubscribeRequest().BindFunc(guardSubQuery)
}

// saveChangedOnly: a save of a player or staff account writes only the fields it changed. PocketBase writes every field by
// default, so a save that had read the account just before "Sign out everywhere" and landed just after it put the old
// token key back: the ended sessions worked again and the new one didn't (#1207, tools/test/web/signintwicetest.py).
// A route that sets a field to a value it may already have reads the account in the same transaction.
func saveChangedOnly(e *core.RecordEvent) error {
	e.Record.IgnoreUnchangedFields(true)
	return e.Next()
}

// keepUserName: a player's own change to their account leaves users.name empty (empty since #84), so the Privacy
// page's "no name kept" also holds for a name typed through the API (#216 pentest, #230), and a name kept from before
// #230 goes at the next change (#602: it used to keep the old value). Nothing shows the field; PocketBase's dashboard
// (a superuser) may still edit it.
func keepUserName(e *core.RecordRequestEvent) error {
	if !e.HasSuperuserAuth() && e.Record.Collection().Fields.GetByName("name") != nil {
		e.Record.Set("name", "")
	}
	return e.Next()
}

// enrichCharacter: a character pulled into another answer by ?expand= (notes, play or memberships → character) never
// carries the full sheet of someone else's character, in a list or a single record (security audit 11 Nov 2026, #44).
// Opening a sheet itself (context "default") and live updates ("realtime", one record at a time) get it as the access
// rules allow, but without the rules text from paid books when the requester isn't the owner or in the sheet's
// D&D Beyond campaign (#32, server/rules_text.go). The superuser gets everything. The app itself never asks for an expand.
// A visitor who isn't signed in (a Public sheet, #548) also gets no owner or campaign id.
func enrichCharacter(e *core.RecordEnrichEvent) error {
	info := e.RequestInfo
	if info != nil && info.HasSuperuserAuth() {
		return e.Next()
	}
	me := ""
	if info != nil && info.Auth != nil {
		me = info.Auth.Id
	}
	// a signed-out visitor of a Public sheet (#548): no account or campaign ids in the answer. Tidiness, not a lock: a
	// filter on them still works, and anyone signed in sees both anyway (review of #548).
	if me == "" {
		e.Record.Hide("owner", "campaign")
	}
	if e.Record.GetString("owner") != me || me == "" {
		if info != nil && info.Context == core.RequestInfoContextExpand {
			e.Record.Hide("data")
		} else {
			stripRulesFor(e.App, me, e.Record)
		}
	}
	return e.Next()
}

// signInMethods maps PocketBase's auth methods to the log's methods. A token refresh ("still signed in") and a
// superuser's impersonation both come as "" and aren't sign-ins.
var signInMethods = map[string]string{"password": "password", "otp": "code", "oauth2": "oauth2"}

// logSignIn writes one row (time and method only, Menno 11 Nov: no IP, no device; kept 90 days by the clean-up in
// pb_hooks/signins.pb.js) per player sign-in that works. The row is written after e.Next(), so a sign-in that fails
// or still needs a second step (MFA) leaves no row. A failed write never undoes the sign-in; it's only logged.
func logSignIn(e *core.RecordAuthRequestEvent) error {
	if err := e.Next(); err != nil {
		return err
	}
	method, ok := signInMethods[e.AuthMethod]
	if !ok || e.Record == nil {
		return nil
	}
	if method == "oauth2" {
		p := ""
		if info, err := e.RequestInfo(); err == nil && info.Body != nil {
			p = cast.ToString(info.Body["provider"])
		}
		method = signInProvider(p)
	}
	col, err := e.App.FindCachedCollectionByNameOrId("signins")
	if err == nil {
		r := core.NewRecord(col)
		r.Set("user", e.Record.Id)
		r.Set("method", method)
		err = e.App.Save(r)
	}
	if err != nil {
		e.App.Logger().Warn("signin log write failed", "error", err.Error())
	}
	return nil
}

// signInProvider names an outside sign-in for the log: the social logins we offer (Google, Apple, Discord, Twitch;
// signins.method's choices) by name, any other provider as "other".
func signInProvider(p string) string {
	switch p = strings.ToLower(p); p {
	case "google", "apple", "discord", "twitch":
		return p
	}
	return "other"
}
