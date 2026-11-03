// The Dungeon Tracker server: PocketBase v0.40 with JS hooks and JS migrations, plus routes for sheet links and short
// addresses (/admin), our own page after a Google/Apple/Discord sign-in (instead of PocketBase's dashboard page),
// and database and JS-engine pool settings sized for a small container (see main).
// Built by the Dockerfile (go build, CGO off), run as `pocketbase serve --hooksDir … --migrationsDir … --publicDir …`;
// tools/devserver.sh runs the same flags locally. Relies on server/pb_hooks (routes, checks, email codes),
// server/pb_migrations (collections, access rules, settings) and the built web app (dist/web) as the public dir.
// Order: the flags must be parsed before jsvm and migratecmd are registered, because both read the directories.
// Pending migrations run when the server starts. Automigrate is off: dashboard changes never write migration files.
package main

import (
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
)

// ── Sheet links ────────────────────────────────────────────────────────────────────────────────────────────

// Sheet links: /<username>/<D&D Beyond id> (someone's sheet) and /<D&D Beyond id> (your own copy).
// They are pages, not files: both get sheet.html, which works out which sheet from the address.
// The username part is the same rule as NAME in pb_hooks/ddb_utils.js (and the users.username pattern).
var sheetPath = regexp.MustCompile(`^/(?:[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]/)?\d{4,12}/?$`)

// ── Long-lived caching for content-hashed files ────────────────────────────────────────────────────────────

// The build (tools/build.js, stamp) gives every script and stylesheet a ?v=<first 10 hex of its sha1> address, so a
// file at such an address never changes: browsers may keep it a year without asking again ("immutable"), which saves
// a round trip per file on every page load. The header is only sent when the file on disk really has that hash, so a
// wrong or old ?v= (a stale page, someone typing one) never gets pinned in a browser for a year. Pages and untagged
// files get their Cache-Control from pb_hooks/ddb.pb.js (pages no-cache, other files a day).
var taggedV = regexp.MustCompile(`^[0-9a-f]{10}$`)

// contentHashes: public-dir path → content hash, worked out on first request. The public dir is fixed for the life
// of the process (the image's read-only filesystem); after a rebuild under tools/devserver.sh, restart the server.
// Only files that exist are remembered, so random addresses can't grow it.
var contentHashes sync.Map

// contentHash returns the first 10 hex digits of the sha1 of name in fsys ("" when it can't be read).
func contentHash(fsys fs.FS, name string) string {
	if h, ok := contentHashes.Load(name); ok {
		return h.(string)
	}
	b, err := fs.ReadFile(fsys, name)
	if err != nil {
		return ""
	}
	sum := sha1.Sum(b)
	h := hex.EncodeToString(sum[:])[:10]
	contentHashes.Store(name, h)
	return h
}

// ── Page not found ─────────────────────────────────────────────────────────────────────────────────────────

// An address that is no file in the public dir (and no sheet link, which never gets this far) gets the site's own
// "page not found" page (404.html, built from src/404.html) with status 404, instead of PocketBase's JSON error.
// Not under /api/ or /_/: API clients and the dashboard keep PocketBase's own JSON answer (those paths normally have
// their own routes; this is for the unknown ones that fall through to the catch-all).
func notFoundPage(urlPath string) bool {
	return !strings.HasPrefix(urlPath, "/api/") && urlPath != "/api" && !strings.HasPrefix(urlPath, "/_/") && urlPath != "/_"
}

// serveNotFound answers with 404.html and status 404; without that file (an older build), PocketBase's own 404.
// Never cached for long: the page is small, and a wrong address may exist after the next deploy.
func serveNotFound(e *core.RequestEvent, public fs.FS) error {
	b, err := fs.ReadFile(public, "404.html")
	if err != nil {
		return router.ErrFileNotFound
	}
	e.Response.Header().Set("Cache-Control", "no-cache")
	return e.HTML(http.StatusNotFound, string(b))
}

// ── Short addresses ───────────────────────────────────────────────────────────────────────────────────────

// Short addresses for pages that are files: /admin opens the staff page (admin.html). A redirect rather than serving
// the file here, so the page's own address stays admin.html (its relative links, the service worker's cache key).
// 302, not permanent: browsers don't remember it, so the short address can change later without stale redirects.
var shortPaths = map[string]string{"/admin": "/admin.html", "/admin/": "/admin.html"}

// ── After a Google / Apple / Discord sign-in ──────────────────────────────────────────────────────────────

// Social sign-in opens the provider in a pop-up (on phones: a new tab). The provider sends that tab back to
// /api/oauth2-redirect, which hands the result to the waiting app tab and then redirects the pop-up to PocketBase's own
// "done" page in the admin dashboard (../_/#/auth/oauth2-redirect-success, or …-failure). On the live site the
// dashboard (/_/) sits behind Caddy's password prompt, so a player saw a browser "Sign in: username and password" box
// right after signing in (Brave on Android, 3 Nov 2026). The sign-in itself had worked. So that redirect is pointed at
// our own page instead: signed-in.html (src/signed-in.html + web/signed-in.js) closes the tab or goes home.
// Only the Location of that one redirect changes: the status code, the realtime message and everything else stay
// PocketBase's. Checked by tools/test/web/oauthtest.py; check again when upgrading PocketBase (the paths are constants
// in apis/record_auth_with_oauth2_redirect.go, v0.40.5).
const (
	signedInPage = "/signed-in.html"
	signInFailed = "/signed-in.html?failed=1"
)

// oauthRedirectWriter passes everything through to the real response writer, except that a redirect to PocketBase's
// dashboard "done" pages gets our page's address instead. Nothing is buffered.
type oauthRedirectWriter struct{ http.ResponseWriter }

// WriteHeader swaps the Location of a 3xx to the dashboard's oauth2-redirect pages, then writes the status as it was.
func (w *oauthRedirectWriter) WriteHeader(code int) {
	if code >= 300 && code < 400 {
		h := w.Header()
		switch loc := h.Get("Location"); {
		case strings.Contains(loc, "oauth2-redirect-success"):
			h.Set("Location", signedInPage)
		case strings.Contains(loc, "oauth2-redirect-failure"):
			h.Set("Location", signInFailed)
		}
	}
	w.ResponseWriter.WriteHeader(code)
}

// Unwrap gives PocketBase (its Written/Status checks) and http.ResponseController the writer underneath.
func (w *oauthRedirectWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// ── Server ─────────────────────────────────────────────────────────────────────────────────────────────────

// main starts PocketBase with JS hooks/migrations and a static public dir: the same flags as the official binary.
// The catch-all GET route serves the public dir, except that sheet links get sheet.html, /admin and /admin/ redirect (302) to admin.html, content-hashed files get
// a year-long Cache-Control, and addresses that aren't there get 404.html with status 404 (all above). It is only added when no hook has claimed "/{path...}" already.
// maxBody: the largest request body the API takes (see the body limit in main)
const maxBody int64 = 2 << 20

func main() {
	app := pocketbase.NewWithConfig(pocketbase.Config{
		// The data database's connection pool. PocketBase's default allows 120 open connections, each with its own
		// 32 MB page cache: far more memory than this 512 MB container has. 30 is plenty for one CPU (SQLite writes
		// one at a time anyway); idle ones are closed down to 4. Scale review, 27 Oct 2026.
		DataMaxOpenConns: 30,
		DataMaxIdleConns: 4,
		DBConnect:        dbConnect,
	})
	var hooksDir, migrationsDir, publicDir string
	app.RootCmd.PersistentFlags().StringVar(&hooksDir, "hooksDir", "", "the directory with the JS app hooks")
	app.RootCmd.PersistentFlags().StringVar(&migrationsDir, "migrationsDir", "", "the directory with the JS migrations")
	app.RootCmd.PersistentFlags().StringVar(&publicDir, "publicDir", defaultPublicDir(), "the directory to serve static files")
	app.RootCmd.ParseFlags(os.Args[1:])

	// HooksPoolSize: JS engines kept ready for hooks and routes, like the official binary (its --hooksPool flag,
	// default 15). Without it every request built a fresh JS engine and reloaded the hook helpers.
	jsvm.MustRegister(app, jsvm.Config{HooksDir: hooksDir, MigrationsDir: migrationsDir, HooksPoolSize: 15})
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{Dir: migrationsDir, Automigrate: false})

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		// Request bodies: at most 2 MB (a sheet's data is a few hundred KB). PocketBase's own limit is 32 MB, and its
		// record routes raise it per collection, so a few parallel 30 MB posts could run the 512 MB container out of
		// memory (security review 29 Oct 2026). This runs before those route limits; the smaller one wins. Backup
		// uploads (superusers, dashboard) keep PocketBase's own limit.
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{
			Id:       "dtBodyLimit",
			Priority: apis.DefaultBodyLimitMiddlewarePriority - 1,
			Func: func(e *core.RequestEvent) error {
				if strings.HasPrefix(e.Request.URL.Path, "/api/backups") {
					return e.Next()
				}
				if e.Request.ContentLength > maxBody {
					return apis.ErrRequestEntityTooLarge
				}
				if e.Request.Body != nil {
					// rereadable again (PocketBase's hooks read a body more than once; a plain limited reader gave EOF)
					e.Request.Body = &router.RereadableReadCloser{ReadCloser: http.MaxBytesReader(e.Response, e.Request.Body, maxBody)}
				}
				return e.Next()
			},
		})
		// After a social sign-in: PocketBase's redirect to its dashboard becomes one to signed-in.html (above).
		// GET for most providers, POST for Apple (it answers with a form post).
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{
			Id: "dtOAuth2Landing",
			Func: func(e *core.RequestEvent) error {
				if e.Request.URL.Path == "/api/oauth2-redirect" {
					e.Response = &oauthRedirectWriter{e.Response}
				}
				return e.Next()
			},
		})
		if !se.Router.HasRoute("GET", "/{path...}") {
			public := os.DirFS(publicDir)
			static := apis.Static(public, false)
			se.Router.GET("/{path...}", func(e *core.RequestEvent) error {
				if to, ok := shortPaths[e.Request.URL.Path]; ok {
					if q := e.Request.URL.RawQuery; q != "" {
						to += "?" + q // keep ?… (the fragment, #…, the browser keeps by itself)
					}
					return e.Redirect(http.StatusFound, to)
				}
				if sheetPath.MatchString(e.Request.URL.Path) {
					return e.FileFS(public, "sheet.html")
				}
				if v := e.Request.URL.Query().Get("v"); taggedV.MatchString(v) {
					name := strings.TrimPrefix(path.Clean(e.Request.URL.Path), "/")
					if !strings.HasSuffix(name, ".html") && fs.ValidPath(name) && contentHash(public, name) == v {
						e.Response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
					}
				}
				err := static(e)
				if errors.Is(err, router.ErrFileNotFound) && notFoundPage(e.Request.URL.Path) {
					return serveNotFound(e, public)
				}
				return err
			})
		}
		return se.Next()
	})
	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}

// dbConnect opens a SQLite database the way PocketBase's DefaultDBConnect does (same pragmas, same order), except
// for a smaller page cache: 8 MB per connection instead of 32 MB, so the pool above can't outgrow the container.
// Copied from core/db_connect.go (v0.40.5): check it again when upgrading PocketBase.
func dbConnect(dbPath string) (*dbx.DB, error) {
	pragmas := "?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=journal_size_limit(200000000)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=temp_store(MEMORY)&_pragma=cache_size(-8000)&_defensive=1"
	return dbx.Open("sqlite", dbPath+pragmas)
}

// defaultPublicDir is pb_public next to the binary, or ./pb_public under `go run` (the binary then sits in the
// temp dir), the same default as the official PocketBase binary.
func defaultPublicDir() string {
	if strings.HasPrefix(os.Args[0], os.TempDir()) {
		return "./pb_public"
	}
	return filepath.Join(os.Args[0], "../pb_public")
}
