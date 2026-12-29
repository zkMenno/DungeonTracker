// The Dungeon Tracker server: PocketBase v0.40 with JS hooks and JS migrations, plus routes for sheet links and short
// addresses (/admin), our own page after a Google/Apple/Discord/Twitch sign-in (instead of PocketBase's dashboard page),
// the security and caching headers and the sign-in code tries (Go middlewares, so no request holds a JS engine),
// two hot record hooks (record_hooks.go), live pings per character instead of collection-wide (live_pings.go),
// and database and JS-engine pool settings sized for a small container (see main).
// Pages open at clean addresses (/dm, not /dm.html; cleanPage).
// Built by the Dockerfile (go build, CGO off), run as `pocketbase serve --hooksDir … --migrationsDir … --publicDir …`;
// tools/devserver.sh runs the same flags locally. Relies on server/pb_hooks (routes, checks, email codes),
// server/pb_migrations (collections, access rules, settings) and the built web app (dist/web) as the public dir.
// Order: the flags must be parsed before jsvm and migratecmd are registered, because both read the directories.
// Pending migrations run when the server starts. Automigrate is off: dashboard changes never write migration files.
package main

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dop251/goja"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/spf13/cast"
)

// ── Sheet links ────────────────────────────────────────────────────────────────────────────────────────────

// Sheet links: /<username>/<D&D Beyond id> (someone's sheet) and /<D&D Beyond id> (your own copy).
// They are pages, not files: both get sheet.html, which works out which sheet from the address.
// The username part is the same rule as NAME in pb_hooks/ddb_utils.js (and the users.username pattern).
var sheetPath = regexp.MustCompile(`^/(?:[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]/)?\d{4,12}/?$`)

// Board links (map mode, #238): /board/<table id> is the table's board, board.html (web/board.js reads the id from the
// address; the board's own checks are the routes in pb_hooks/board.pb.js).
var boardPath = regexp.MustCompile(`^/board/[a-z0-9]{15}/?$`)

// Joining a table (#287): /map (a box for the table code), /map?code=<code> (the Join QR) and /map/<code> (typed by
// the party) all get map.html (web/map.js reads the code from the address). A page, not a redirect, so /map/<code>
// stays what the player typed. The code is a code table's ("TBL-7KQ3MX2A", any case, dash optional) or a campaign
// table's id; the page itself decides nothing (POST /api/tables/join does).
var mapPath = regexp.MustCompile(`^/map(?:/[A-Za-z0-9-]{1,20})?/?$`)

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

// ── Brotli copies ──────────────────────────────────────────────────────────────────────────────────────────

// The build writes <file>.br next to each text file of 1 KB or more (precompress in tools/build.js: brotli at its best
// setting, about a fifth smaller than what the live site's Caddy makes on the fly). A browser that takes brotli gets
// that copy, marked Content-Encoding: br; Caddy passes an answer that's already compressed through as it is. Anything
// else (no .br, a browser without brotli, a Range request) is served as before. Speed review, 8 Nov 2026.
var mimeExtra = map[string]string{".webmanifest": "application/manifest+json", ".json": "application/json", ".svg": "image/svg+xml"}

// .md: the plain-text pages /agents.md and /index.md (#650). Registered with Go's own table, not mimeExtra, because
// .md files get no brotli copy and so take the plain file path; Go knows no .md and the live image has no mime.types.
func init() { _ = mime.AddExtensionType(".md", "text/markdown; charset=utf-8") }

// acceptsBrotli: the Accept-Encoding header lists br (without q=0).
func acceptsBrotli(h string) bool {
	for _, part := range strings.Split(h, ",") {
		name, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if strings.EqualFold(strings.TrimSpace(name), "br") {
			q := strings.ReplaceAll(strings.TrimSpace(params), " ", "")
			return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
		}
	}
	return false
}

// serveBrotli answers with name's .br copy when there is one and the browser takes it; false when it didn't answer
// (then the caller serves the file as usual). Headers set before (Cache-Control, security headers) stay.
func serveBrotli(e *core.RequestEvent, fsys fs.FS, name string) bool {
	if name == "" || !fs.ValidPath(name) {
		return false
	}
	f, err := fsys.Open(name + ".br")
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	rs, ok := f.(io.ReadSeeker)
	if err != nil || st.IsDir() || !ok {
		return false
	}
	// a file with a brotli copy answers differently by Accept-Encoding, plain or not: caches must keep them apart
	// (review L4, 8 Nov 2026)
	h := e.Response.Header()
	h.Add("Vary", "Accept-Encoding")
	// the plain file for a browser without brotli, a Range request, and the conditional requests ServeContent would
	// answer with a 412 or a partial body, where a compressed length would be wrong (review L2)
	r := e.Request.Header
	if r.Get("Range") != "" || r.Get("If-Match") != "" || r.Get("If-Unmodified-Since") != "" || r.Get("If-Range") != "" || !acceptsBrotli(r.Get("Accept-Encoding")) {
		return false
	}
	ctype := mimeExtra[path.Ext(name)]
	if ctype == "" {
		ctype = mime.TypeByExtension(path.Ext(name))
	}
	if ctype == "" {
		return false
	}
	h.Set("Content-Type", ctype)
	h.Set("Content-Encoding", "br")
	// the .br's own time and size: a 304 still works (If-Modified-Since), and the length is the compressed one (Go
	// leaves Content-Length out when Content-Encoding is set, so it's set here: phones can show download progress)
	h.Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	http.ServeContent(e.Response, e.Request, name, st.ModTime(), rs)
	return true
}

// brotliName is the public-dir file whose .br copy may answer GET urlPath: "/" is index.html; "" (no copy) for any
// other path ending in "/", which PocketBase's static handler redirects.
func brotliName(urlPath string) string {
	if urlPath == "/" {
		return "index.html"
	}
	if strings.HasSuffix(urlPath, "/") {
		return ""
	}
	return strings.TrimPrefix(path.Clean(urlPath), "/")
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

// Short addresses: /admin/ and /screen, other names for a page that opens at its clean address (cleanPage below).
// 302, not permanent: browsers don't remember it, so the short address can change later without stale redirects.
// /admin/ goes to /admin (not served there, so the page's relative links resolve as at /admin).
var shortPaths = map[string]string{"/admin/": "/admin",
	// the shared tablet of a table (map mode #240; Menno 19 Nov: both names); the code after # survives the redirect
	"/screen": "/tablet"}

// ── Clean page addresses ──────────────────────────────────────────────────────────────────────────────────

// Pages open at /<name>, never /<name>.html (#526, Menno 1 Dec: ".html" in an address looks amateur). The files on
// disk stay <name>.html (tools/build.js). cleanPage decides for one GET path, given which public-dir files exist:
//
//	/<name>       → page "<name>.html" when that file exists; for /404 that is the 404 page with status 404;
//	/<name>.html  → redirect (301) to /<name>, or / for index.html, when the file exists; ?query kept by the caller
//	                (the browser keeps #fragment). Old links, bookmarks and emails keep working.
//
// One path segment, lower case only; anything else ("" for both) goes on to the usual static files and 404.
var cleanName, htmlName = regexp.MustCompile(`^/([a-z0-9][a-z0-9-]*)$`), regexp.MustCompile(`^/([a-z0-9][a-z0-9-]*)\.html$`)

func cleanPage(urlPath string, exists func(string) bool) (redirect, page string) {
	if m := htmlName.FindStringSubmatch(urlPath); m != nil && exists(m[1]+".html") {
		if m[1] == "index" {
			return "/", ""
		}
		return "/" + m[1], ""
	}
	if m := cleanName.FindStringSubmatch(urlPath); m != nil && m[1] != "index" && exists(m[1]+".html") {
		return "", m[1] + ".html"
	}
	return "", ""
}

// ── Staging stays out of search engines ───────────────────────────────────────────────────────────────

// Staging (APP_URL or ORIGIN starting https://staging.) answers /robots.txt with "disallow everything" instead of the
// public file, so no crawler reads staging at all (#433, Menno 27 Nov). Caddy's X-Robots-Tag noindex header (AppInfra)
// stays as the second lock. Live serves web/robots.txt unchanged.
var stagingURL = regexp.MustCompile(`(?i)^https?://staging\.`)

const stagingRobots = "# staging.dungeontracker.com: not for search engines (#433). The real site is https://dungeontracker.com\nUser-agent: *\nDisallow: /\n"

func stagingSite(getenv func(string) string) bool {
	u := getenv("APP_URL")
	if u == "" {
		u = getenv("ORIGIN")
	}
	return stagingURL.MatchString(u)
}

// ── After a Google / Apple / Discord / Twitch sign-in ──────────────────────────────────────────────────────────────

// Social sign-in opens the provider in a pop-up (on phones: a new tab). The provider sends that tab back to
// /api/oauth2-redirect, which hands the result to the waiting app tab and then redirects the pop-up to PocketBase's own
// "done" page in the admin dashboard (../_/#/auth/oauth2-redirect-success, or …-failure). On the live site the
// dashboard (/_/) sits behind Caddy's password prompt, so a player saw a browser "Sign in: username and password" box
// right after signing in (Brave on Android, 3 Nov 2026). The sign-in itself had worked. So that redirect is pointed at
// our own page instead: /signed-in (src/signed-in.html + web/signed-in.js) closes the tab or goes home.
// Only the Location of that one redirect changes: the status code, the realtime message and everything else stay
// PocketBase's. Checked by tools/test/web/oauthtest.py; check again when upgrading PocketBase (the paths are constants
// in apis/record_auth_with_oauth2_redirect.go, v0.40.5; unchanged in v0.40.6).
const (
	signedInPage = "/signed-in"
	signInFailed = "/signed-in?failed=1"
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

// ── Middlewares in Go, not in the JS hooks ─────────────────────────────────────────────────────────────────

// Why these three live here (speed review, 8 Nov 2026): a JS hook middleware (routerUse in pb_hooks) runs inside one
// of the pooled JS engines and keeps it for as long as the rest of the request runs, because it calls e.next() from
// inside that engine. Three of them ran on every request: every file, every API call, and every open realtime
// connection (each open sheet keeps one), which then held three engines for as long as the sheet stayed open. Past
// five open sheets the pool of 15 was used up, and every request after that built three fresh engines. Measured on
// the dev machine with 60 open realtime connections: the server's memory grew 82 MB (1.4 MB per open sheet; with
// these in Go: 3 MB), and every request took 2-3 times as long. At a convention with a few hundred open sheets that
// is most of the container's memory. The same rules and texts, so nothing a player sees changes:
//   • dtHeaders: the security and caching headers (was the routerUse in pb_hooks/ddb.pb.js)
//   • dtOtpTries: three wrong tries end a sign-in code (was the second routerUse in pb_hooks/account.pb.js)
// The password-tries limit (the first routerUse in account.pb.js) is now a JS hook on password sign-ins only
// (onRecordAuthWithPasswordRequest), which runs before the password is checked, so it could stay in JS.
// Checked by tools/test/web/limits.py (headers), e2e-codes.js and apitest.py (wrong codes), and tools/perf.js.

// cspHeader: scripts only from this server and our own statistics server (stats.dungeontracker.com, web/stats.js),
// no inline scripts, no inline event handlers, so even a string that slipped past every other check can't run as
// code. Fonts are self-hosted (web/fonts): nothing loads from Google, nor from cdnjs (the claude.ai sheets load
// three.js and the fonts from this server too since #381), so there is nothing here to narrow for them.
var cspHeader = strings.Join([]string{
	"default-src 'self'", "script-src 'self' https://stats.dungeontracker.com", "connect-src 'self' https://stats.dungeontracker.com", "img-src 'self' data: https:",
	"style-src 'self' 'unsafe-inline'", "font-src 'self'",
	"object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
	// the app never shows a page inside a frame, and its only worker is the service worker (sw.js, same site):
	// nothing may be framed, not even one of our own pages (security review 8 Nov 2026)
	"frame-src 'none'", "worker-src 'self'",
}, "; ")

var (
	taggedQuery = regexp.MustCompile(`(^|&)v=[0-9a-f]{10}(&|$)`)         // a ?v=<content hash> address (tools/build.js stamp)
	alwaysCheck = regexp.MustCompile(`\.html$|^/sw\.js$|\.webmanifest$`) // clean page addresses (/dm, #526) have no extension: hasExt below

	hasExt = regexp.MustCompile(`(?i)\.[a-z0-9]+$`)
)

// securityHeaders sets the headers every response gets. The dashboard (/_/) has its own needs, so it gets only the
// two harmless ones. Browser caching (1 Nov 2026): a file at its content-hash address (?v=<10 hex>) is left to the
// catch-all route in main, which sends "a year, immutable" only when the file really has that hash. Here: pages,
// the service worker and the manifest are always checked (without a header browsers may guess and keep a page for
// a while after a deploy); other untagged files (the front page's media, icons with a hand-set ?v=4) for a day. The
// API: nothing (not cached).
func securityHeaders(e *core.RequestEvent) error {
	h, p := e.Response.Header(), e.Request.URL.Path
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
	if !strings.HasPrefix(p, "/_/") {
		h.Set("Content-Security-Policy", cspHeader)
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		// the claude.ai sheets load our fonts from this server (#381, DTE-PRIV-001: no Google Fonts), and a browser
		// uses a font from another site only when it says it may. Fonts only: they hold nothing about anyone.
		if strings.HasPrefix(p, "/fonts/") {
			h.Set("Access-Control-Allow-Origin", "*")
		}
		if !strings.HasPrefix(p, "/api/") && !taggedQuery.MatchString(e.Request.URL.RawQuery) {
			if p == "/" || alwaysCheck.MatchString(p) || !hasExt.MatchString(p) {
				h.Set("Cache-Control", "no-cache")
			} else {
				h.Set("Cache-Control", "public, max-age=86400")
			}
		}
	}
	return e.Next()
}

// PocketBase's emailed sign-in code (users.otp: 10 minutes, one use, deleted once it works). On top of that, three
// wrong tries end it: the code record is deleted and the player asks for a new one. Counted in memory (the app
// store, which the JS hooks see as $app.store(): key "otp-try:<otp id>", value "<tries>|<ms>", so the memory
// clean-up, pb_hooks/table_utils.js sweepStore, drops old entries), which is fine because a restart only gives back a few tries on a
// 10-minute code. Each try is counted before the code is checked, in one atomic step (SetFunc), so tries sent all at
// once can't slip past (review 30 Oct): the 4th try is refused even with the right code. The path is matched by
// pattern, not exact text: PocketBase also answers the same route under the collection's id ("_pb_users_auth_") or
// another letter case, and those must not skip the count (security review, 27 Oct 2026).
var otpPath = regexp.MustCompile(`(?i)^/api/collections/[^/]+/auth-with-otp$`)
var otpIdShape = regexp.MustCompile(`^[a-z0-9]{15}$`)

// serverTexts: the few texts players see from the Go side, from src/text/server.json via the build
// (dist/pb_hooks/go-texts.json, tools/build.js), so the text editor changes them like every other text. Read once at
// start; these English ones stand in when the file is missing (an older build).
var serverTexts = map[string]string{
	"codeGone":          "That code has run out. Ask for a new one.",
	"tooManyWrongCodes": "Too many wrong codes. Ask for a new one.",
	// the realtime guard (server/realtime_guard.go, #230): pages never ask for these, so players shouldn't see them
	"liveTooMany": "Too many live topics.",
	"liveNotHere": "That live topic isn’t available.",
	// own portraits (server/portrait.go)
	"portraitTooBig":   "That picture is over 5 MB. Try a smaller one.",
	"portraitNoFile":   "No picture came through. Try again.",
	"portraitType":     "That isn’t a picture we can use. Try a JPEG, PNG or WebP.",
	"portraitPixels":   "That picture is too large to work with. Try a smaller one.",
	"portraitBusy":     "Lots of pictures arriving at once. Try again in a moment.",
	"portraitOnlyHere": "A character’s own picture can only be changed from its sheet.",
	// map-mode board maps (server/board_maps.go)
	"mapTooBig":    "That map is over 10 MB. Try a smaller one.",
	"mapFull":      "This board has 12 maps already. Remove one first.",
	"vttBad":       "That map file can’t be read. Export it again as Universal VTT (.dd2vtt, .uvtt or .df2vtt).",
	"vttBig":       "That map file has too much in it to read: over 50,000 wall points, or over 2 MB besides its picture. Simplify its walls and lights and export it again.",
	"handoutFull":  "This table has 12 handouts already. Remove one first.",
	"handoutQuota": "Your uploads fill your storage. Delete a map, scene, handout or sticker, or an enemy, NPC, campaign or item picture first.",
	"stickerFull":  "You have 40 stickers of your own already. Remove one first.",
	// an NPC shown to the table (board_handouts.go showNpc, #695)
	"npcGone":  "That NPC isn’t there any more. Reload to see your NPCs.",
	"noteTags": "Notes can’t contain angle brackets (the less-than and greater-than signs).",
	// an enemy type's own token picture (server/foe_pics.go)
	"foePicTooBig": "That picture is over 10 MB. Try a smaller one.",
	// an NPC's picture (server/npc_pics.go, #693): another tab or device saved the NPC since it was read
	"npcChanged": "This NPC was changed on another device or tab. Load it again, then make your change.",
	// feedback screenshots (server/feedback_shots.go)
	"shotTooBig":   "Those screenshots are too big: 5 MB each and 8 MB together at most.",
	"shotMany":     "Three screenshots at most.",
	"shotRate":     "That’s a lot of screenshots. Wait a few minutes and try again.",
	"shotSlow":     "The screenshots took too long to arrive. Try again on a better connection.",
	"shotOnlyHere": "Screenshots can only be sent from the 🐞 Feedback box.",
	// art library candidates (server/art_library.go, #279; admins only)
	"artTooBig":   "That picture is over 10 MB. Try a smaller one.",
	"artFull":     "This monster has 8 pictures already. Reject one first.",
	"artOnlyHere": "Art pictures can only be added from the Site admin’s 🎨 Art tab.",
	// a request that waited too long at the JS gate (server/js_gate.go)
	"busy": "Lots of players are syncing right now.",
	// a shared sheet's rules text from a paid book, for anyone but its owner (server/rules_text.go, #32)
	"rulesOwnerOnly": "Rules text shows only to the sheet’s owner.",
}

// loadServerTexts fills serverTexts from <hooksDir>/go-texts.json (keys it doesn't know are ignored).
func loadServerTexts(hooksDir string) {
	b, err := os.ReadFile(filepath.Join(hooksDir, "go-texts.json"))
	if err != nil {
		log.Printf("go-texts.json: %v (using the built-in English texts)", err)
		return
	}
	var t map[string]string
	if err := json.Unmarshal(b, &t); err != nil {
		log.Printf("go-texts.json: %v (using the built-in English texts)", err)
		return
	}
	for k := range serverTexts {
		if v := strings.TrimSpace(t[k]); v != "" {
			serverTexts[k] = v
		}
	}
}

// otpIDFrom finds the code's id in a sign-in body under any spelling of "otpId": PocketBase's JSON reading ignores key
// case, "_" and "-" (encoding/json/v2, MatchCaseInsensitiveNames), so "OtpId" or "otp_id" reached the code untouched by
// our count (#216 pentest, #230; PocketBase's own limit still held). Not ok: two spellings at once, or an id that isn't
// one string (a form field sent twice is a list, of which PocketBase uses the first), as we could count one id while
// PocketBase tries another.
func otpIDFrom(body map[string]any) (id string, ok bool) {
	n := 0
	for k, v := range body {
		if !strings.EqualFold(strings.NewReplacer("_", "", "-", "").Replace(k), "otpid") {
			continue
		}
		if n++; n > 1 {
			return "", false
		}
		switch v := v.(type) {
		case nil:
		case string:
			id = v
		default:
			return "", false
		}
	}
	return id, true
}

// otpTries counts a sign-in code try and refuses the 4th; the 3rd wrong one deletes the code.
func otpTries(e *core.RequestEvent) error {
	if e.Request.Method != http.MethodPost || !otpPath.MatchString(e.Request.URL.Path) {
		return e.Next()
	}
	id := ""
	if info, err := e.RequestInfo(); err == nil && info.Body != nil {
		var ok bool
		if id, ok = otpIDFrom(info.Body); !ok {
			return e.BadRequestError(serverTexts["codeGone"], nil)
		}
	}
	if id == "" {
		return e.Next() // a missing field: PocketBase's own 400
	}
	// only an id of a record id's shape is counted: a huge made-up one would otherwise sit in memory for an hour
	// (review 29 Oct). Not looked up: PocketBase makes the code a moment after it answers (so timing can't tell who
	// has an account), so a quick wrong try could find nothing yet; a 15-character key costs next to nothing anyway.
	if !otpIdShape.MatchString(id) {
		return e.BadRequestError(serverTexts["codeGone"], nil)
	}
	n := 0
	e.App.Store().SetFunc("otp-try:"+id, func(old any) any {
		prev, _ := strconv.Atoi(strings.SplitN(cast.ToString(old), "|", 2)[0])
		n = prev + 1
		return strconv.Itoa(n) + "|" + strconv.FormatInt(time.Now().UnixMilli(), 10)
	})
	if n > 3 {
		return e.BadRequestError(serverTexts["tooManyWrongCodes"], nil)
	}
	err := e.Next()
	if err != nil && n >= 3 {
		if otp, ferr := e.App.FindOTPById(id); ferr == nil {
			_ = e.App.Delete(otp)
		}
		return e.BadRequestError(serverTexts["tooManyWrongCodes"], nil)
	}
	if err != nil && codeGone(e.App, id) {
		return e.BadRequestError(serverTexts["codeGone"], map[string]router.SafeErrorItem{"otpId": codeErr{"code_gone", serverTexts["codeGone"]}})
	}
	return err
}

// codeErr: an error with a fixed code a page can test for (PocketBase puts it in the answer's data)
type codeErr struct{ code, msg string }

func (c codeErr) Code() string  { return c.code }
func (c codeErr) Error() string { return c.msg }

// codeGone: a refused try whose code isn't there any more (used on another device: PocketBase deletes it once it
// works) or has run out (10 minutes). Those say "used or ran out" (data.otpId.code "code_gone", web/index.js), not
// the same "didn't work" as a typo (#454, break-it A7 on #436). Looked up only after PocketBase refused the try, so
// a code that works costs nothing extra, and it shows nothing new: the one asking already holds this code's id.
func codeGone(app core.App, id string) bool {
	otp, err := app.FindOTPById(id)
	if err != nil {
		return true
	}
	col, err := app.FindCachedCollectionByNameOrId(otp.CollectionRef())
	return err == nil && otp.HasExpired(col.OTP.DurationTime())
}

// ── Server ─────────────────────────────────────────────────────────────────────────────────────────────────

// main starts PocketBase with JS hooks/migrations and a static public dir: the same flags as the official binary.
// The catch-all GET route serves the public dir, except that sheet links get sheet.html, board links board.html, pages open at /<name> (/<name>.html answers 301 there), content-hashed files get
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

	// HooksPoolSize: JS engines kept ready for hooks and routes (the official binary's --hooksPool, default 15).
	// Beyond it every request builds a fresh JS engine and reloads the hook helpers. Sized to the JS gate
	// (server/js_gate.go) plus room for what runs outside it (cron jobs, hooks fired by Go code), so a rush never builds
	// fresh ones (#213: those took a 1,000-player rush past 1 GB).
	// OnInit: $dtDdb.get, the D&D Beyond fetcher in Go (server/ddb_fetch.go, #400), for server/pb_hooks/ddb_utils.js.
	jsvm.MustRegister(app, jsvm.Config{HooksDir: hooksDir, MigrationsDir: migrationsDir, HooksPoolSize: jsAtOnce + ddbAtOnce + 8,
		OnInit: func(vm *goja.Runtime) { _ = vm.Set("$dtDdb", map[string]any{"get": ddbGet}) }})
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{Dir: migrationsDir, Automigrate: false})

	registerKeepStored(app)    // a character save keeps what it didn't mean to change (server/char_keep.go, #362)
	registerPortrait(app)      // only server/portrait.go writes characters.portrait
	registerBoardMaps(app)     // map-mode board maps: private cache header (server/board_maps.go)
	registerCampImg(app)       // a table's campaign picture: private cache header (server/campaign_image.go, #536)
	registerItemPic(app)       // custom and homebrew items' own pictures: the same (server/item_image.go, #637)
	registerBoardHandouts(app) // handout pictures: the same private cache header (server/board_handouts.go, #339)
	registerFeedback(app)      // only server/feedback_shots.go writes feedback screenshots (#188)
	registerArt(app)           // only server/art_library.go adds art library pictures (#279)
	registerRecordHooks(app)   // the characters enrich guard and the sign-in log (server/record_hooks.go, #88)
	registerLivePings(app)     // notes and bestiary changes ping only their own topic (server/live_pings.go, #110)
	registerBoardLive(app)     // map board pings and drawings, live only (server/board_live.go, #343)
	registerLinkPreviews(app)  // link preview settings and sheets: forget kept tags on a change (server/link_previews.go, #546)
	registerPatreon(app)       // Patreon supporters: the daily membership check (server/patreon.go, #647)
	registerRealtimeGuard(app) // live topics only for single records and the app's own pings (server/realtime_guard.go, #216)

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		if c, err := se.App.FindCollectionByNameOrId("characters"); err == nil {
			charsCollId.Store(c.Id) // the JS gate's D&D Beyond queue knows the collection by id too (server/js_gate.go ddbReader, #400)
		}
		// Request bodies: at most 2 MB (a sheet's data is a few hundred KB; own portraits 5 MB, server/portrait.go). PocketBase's own limit is 32 MB, and its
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
				limit := maxBody
				if portraitPath(e.Request.Method, e.Request.URL.Path) {
					limit = portraitBody // an own portrait (server/portrait.go): up to 5 MB
				} else if boardMapPath(e.Request.Method, e.Request.URL.Path) || foePicPath(e.Request.Method, e.Request.URL.Path) {
					limit = mapBody // a map-mode board map (server/board_maps.go): up to 10 MB
				} else if feedbackShotsPath(e.Request.Method, e.Request.URL.Path) {
					limit = shotBody // feedback screenshots (server/feedback_shots.go): up to 8 MB together
				} else if artPath(e.Request.Method, e.Request.URL.Path) {
					limit = artBody // an art library candidate (server/art_library.go): up to 10 MB
				}
				if e.Request.ContentLength > limit {
					return apis.ErrRequestEntityTooLarge
				}
				if e.Request.Body != nil {
					// rereadable again (PocketBase's hooks read a body more than once; a plain limited reader gave EOF)
					e.Request.Body = &router.RereadableReadCloser{ReadCloser: http.MaxBytesReader(e.Response, e.Request.Body, limit)}
				}
				return e.Next()
			},
		})
		// signed-out reads of Public sheets: their own per-address limit (server/public_read.go, #548)
		registerPublicRead(se)
		applyLimitSwitch(se) // test servers only: per-address limits off when every guard holds (server/limits_switch.go, #365)
		// Headers and the sign-in code tries, in Go so no request holds a JS engine for its whole life (above).
		loadServerTexts(hooksDir)
		loadSRDNames(hooksDir)         // which rules text a shared sheet's viewers still get (server/rules_text.go, #32)
		portraitRoutes(se.Router)      // own portraits (server/portrait.go)
		boardMapRoutes(se.Router)      // map-mode board maps (server/board_maps.go)
		boardMapMaskRoutes(se.Router)  // the fogged copy players get (server/board_mapmask.go, #398)
		boardHandoutRoutes(se.Router)  // handout pictures (server/board_handouts.go, #339)
		boardStickerRoutes(se.Router)  // the DM's own sticker pictures (server/board_stickers.go, #344)
		campImgRoutes(se.Router)       // a table's campaign picture (server/campaign_image.go, #536)
		itemPicRoutes(se.Router)       // custom and homebrew items' own pictures (server/item_image.go, #637)
		foePicRoutes(se.Router)        // enemy types' own token pictures (server/foe_pics.go)
		npcPicRoutes(se.Router)        // the DM's own NPCs' pictures (server/npc_pics.go, #693)
		feedbackRoutes(se.Router)      // feedback screenshots (server/feedback_shots.go)
		accountExportRoutes(se.Router) // the DM's board data for Download my data (server/account_export.go, #396)
		artRoutes(se.Router)           // art library pictures (server/art_library.go, #279)
		boardLiveRoutes(se.Router)     // map board pings and drawings (server/board_live.go, #343)
		linkPreviewRoutes(se.Router)   // link previews set by staff (server/link_previews.go, #546)
		patreonRoutes(se.Router)       // Patreon supporters: link, webhook, your own storage (server/patreon.go, #647)
		storageRoutes(se.Router)       // your own storage line: used and quota (server/storage_usage.go, #294)
		clientErrorRoutes(se.Router)   // script errors from players' devices into the log (server/client_errors.go, #459)
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtHeaders", Func: securityHeaders})
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtJsGate", Func: jsGate})           // a rush waits here (server/js_gate.go)
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtTwinUploads", Func: twinUploads}) // a picture sent twice (server/twins.go)
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtOtpTries", Func: otpTries})
		se.Router.Bind(&hook.Handler[*core.RequestEvent]{Id: "dtEmailCase", Func: emailCase}) // sign-in emails in any case (server/email_case.go, #451)
		// After a social sign-in: PocketBase's redirect to its dashboard becomes one to /signed-in (above).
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
			previewPublic = os.DirFS(publicDir) // the staff routes read the built tags (server/link_previews.go)
			se.Router.GET("/{path...}", publicRoute(previewPublic, stagingSite(os.Getenv)))
		}
		return se.Next()
	})
	startModules(app) // optional private modules (server/modules.go, #651): none in the public build
	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}

// publicRoute is the catch-all GET route over the public dir (see main and the sections above): staging's robots.txt,
// short addresses, sheet, map and board links, clean page addresses (cleanPage), content-hashed files, brotli copies,
// and the 404 page. A function of its own so server/clean_urls_test.go can run it on a made-up public dir.
func publicRoute(public fs.FS, onStaging bool) func(e *core.RequestEvent) error {
	static := apis.Static(public, false)
	return func(e *core.RequestEvent) error {
		if onStaging && e.Request.URL.Path == "/robots.txt" {
			e.Response.Header().Set("Cache-Control", "no-cache")
			return e.String(http.StatusOK, stagingRobots)
		}
		if to, ok := shortPaths[e.Request.URL.Path]; ok {
			if q := e.Request.URL.RawQuery; q != "" {
				to += "?" + q // keep ?… (the fragment, #…, the browser keeps by itself)
			}
			return e.Redirect(http.StatusFound, to)
		}
		if sheetPath.MatchString(e.Request.URL.Path) {
			// a sheet link is never for search engines, Public ones included (#548): the header for crawlers that skip
			// the page's own <meta name="robots" content="noindex">, and robots.txt disallows the links as well
			e.Response.Header().Set("X-Robots-Tag", "noindex, nofollow")
			if servePreviewPage(e, public, "sheet.html") { // link preview tags from the settings (server/link_previews.go, #546)
				return nil
			}
			if serveBrotli(e, public, "sheet.html") {
				return nil
			}
			return e.FileFS(public, "sheet.html")
		}
		if mapPath.MatchString(e.Request.URL.Path) {
			if servePreviewPage(e, public, "map.html") {
				return nil
			}
			if serveBrotli(e, public, "map.html") {
				return nil
			}
			return e.FileFS(public, "map.html")
		}
		if boardPath.MatchString(e.Request.URL.Path) {
			if serveBrotli(e, public, "board.html") {
				return nil
			}
			return e.FileFS(public, "board.html")
		}
		to, page := cleanPage(e.Request.URL.Path, func(name string) bool { st, err := fs.Stat(public, name); return err == nil && !st.IsDir() })
		if to != "" {
			if q := e.Request.URL.RawQuery; q != "" {
				to += "?" + q
			}
			return e.Redirect(http.StatusMovedPermanently, to)
		}
		if page == "404.html" {
			return serveNotFound(e, public)
		}
		if page != "" {
			if servePreviewPage(e, public, page) {
				return nil
			}
			if serveBrotli(e, public, page) {
				return nil
			}
			return e.FileFS(public, page)
		}
		if v := e.Request.URL.Query().Get("v"); taggedV.MatchString(v) {
			name := strings.TrimPrefix(path.Clean(e.Request.URL.Path), "/")
			if !strings.HasSuffix(name, ".html") && fs.ValidPath(name) && contentHash(public, name) == v {
				e.Response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
		}
		if servePreviewPage(e, public, brotliName(e.Request.URL.Path)) { // the home page (/)
			return nil
		}
		if (e.Request.Method == http.MethodGet || e.Request.Method == http.MethodHead) && serveBrotli(e, public, brotliName(e.Request.URL.Path)) {
			return nil
		}
		err := static(e)
		if errors.Is(err, router.ErrFileNotFound) && notFoundPage(e.Request.URL.Path) {
			return serveNotFound(e, public)
		}
		return err
	}
}

// dbConnect opens a SQLite database the way PocketBase's DefaultDBConnect does (same pragmas, same order), except
// for a smaller page cache: 8 MB per connection instead of 32 MB, so the pool above can't outgrow the container.
// Copied from core/db_connect.go (v0.40.5; unchanged in v0.40.6): check it again when upgrading PocketBase.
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
