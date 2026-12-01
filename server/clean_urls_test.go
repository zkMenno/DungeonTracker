// Tests for clean page addresses (#526, server/pocketbase-main.go publicRoute and cleanPage): pages open at /<name>
// without ".html", an old /<name>.html link answers 301 to the clean address with its ?query, /index.html goes to /,
// /404 is a plain 404, short addresses and sheet links keep working. Runs the real catch-all route on a made-up public
// dir. Run: cd server && go test -run CleanURLs .
package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

func TestCleanURLs(t *testing.T) {
	page := func(name string) *fstest.MapFile {
		return &fstest.MapFile{Data: []byte("<!doctype html><p>" + name + "</p>")}
	}
	public := fstest.MapFS{
		"index.html": page("home"), "dm.html": page("dm"), "help.html": page("help"), "admin.html": page("admin"),
		"tablet.html": page("tablet"), "sheet.html": page("sheet"), "404.html": page("lost"), "signed-in.html": page("signed-in"),
		"home.css": &fstest.MapFile{Data: []byte("body{}")},
	}
	route := publicRoute(public, false)
	get := func(target string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", target, nil)
		r.SetPathValue("path", strings.TrimPrefix(r.URL.Path, "/"))
		w := httptest.NewRecorder()
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		if err := route(e); err != nil {
			if err == router.ErrFileNotFound {
				w.WriteHeader(http.StatusNotFound) // what PocketBase answers for it
			} else {
				t.Fatalf("%s: %v", target, err)
			}
		}
		return w
	}
	cases := []struct {
		target, status, location, body string
	}{
		{"/dm", "200", "", "<p>dm</p>"},
		{"/help", "200", "", "<p>help</p>"},
		{"/admin", "200", "", "<p>admin</p>"},
		{"/tablet", "200", "", "<p>tablet</p>"},
		{"/signed-in?failed=1", "200", "", "<p>signed-in</p>"},
		{"/", "200", "", "<p>home</p>"},
		{"/dm.html?table=x", "301", "/dm?table=x", ""},
		{"/help.html", "301", "/help", ""},
		{"/index.html", "301", "/", ""},
		{"/index.html?next=%2Fdm", "301", "/?next=%2Fdm", ""},
		{"/404.html", "301", "/404", ""},
		{"/404", "404", "", "<p>lost</p>"},
		{"/nope", "404", "", "<p>lost</p>"},
		{"/nope.html", "404", "", "<p>lost</p>"},
		{"/Dm", "404", "", "<p>lost</p>"},
		{"/dm/x", "404", "", "<p>lost</p>"},
		{"/admin/", "302", "/admin", ""},
		{"/screen", "302", "/tablet", ""},
		{"/screen?x=1", "302", "/tablet?x=1", ""},
		{"/someone/12345678", "200", "", "<p>sheet</p>"},
		{"/12345678", "200", "", "<p>sheet</p>"},
		{"/home.css", "200", "", "body{}"},
	}
	for _, c := range cases {
		w := get(c.target)
		if got := http.StatusText(w.Code); w.Code != atoi(c.status) {
			t.Errorf("%s: status %d (%s), want %s", c.target, w.Code, got, c.status)
		}
		if loc := w.Header().Get("Location"); loc != c.location {
			t.Errorf("%s: Location %q, want %q", c.target, loc, c.location)
		}
		if c.body != "" && !strings.Contains(w.Body.String(), c.body) {
			t.Errorf("%s: body %q, want it to hold %q", c.target, w.Body.String(), c.body)
		}
	}
}

func atoi(s string) int {
	n := 0
	for _, r := range s {
		n = n*10 + int(r-'0')
	}
	return n
}
