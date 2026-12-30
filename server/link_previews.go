// Link previews (#546, 1 Dec 2026, Menno): the Open Graph and Twitter card tags chat apps and social media read when
// someone shares a link, set by staff (admins and moderators) in the Site admin's "Link previews" tab
// (web/admin-previews.js) and used at once, without a build or a ship.
//
// The build still writes its own tags into every page (share() in tools/build.js). When the server sends one of the
// pages below, servePreviewPage swaps those tags for ones made from the settings (pb_migrations/
// 1765080000_link_previews.js): each field from the page's own row, else the "default" row, else what the build wrote.
// With no settings at all, and for any page not listed, the built file goes out unchanged (and its .br copy), so an
// empty or unreadable settings table can never break a page.
//
//	page      what it covers
//	default   any page below whose own field is empty
//	home      / (index.html)          help  help.html      dm   dm.html     legal  legal.html
//	try       try.html                map   /map (map.html)   support  support.html
//	sheet     sheet links (sheet.html): private sheets, and public ones for the fields a character doesn't fill in
//
// Public sheets (/<username>/<D&D Beyond id>, visibility "public": Menno, 1 Dec) get the character's own preview: its
// name as the title, species, classes and levels as the description, and its D&D Beyond portrait (a small square
// card). A character with an own uploaded portrait (server/portrait.go) shows no portrait: that file is protected and
// the player chose not to show the D&D Beyond one. Only stored fields are read (never a D&D Beyond fetch), and the
// answer is kept 10 minutes, forgotten at once when any character or setting changes. Private, party-only and unknown
// sheets get the "sheet" row, exactly as before for a visitor: nothing about them is told.
//
// Addresses in the tags are absolute and use the address the page was asked for (staging previews point at staging).
// Each filled-in page carries a weak ETag of what it shows, so a repeat fetch of an unchanged page is a 304 with no body
// (#779: chat apps and returning visitors fetch these pages often; Cache-Control stays no-cache).
//
//	GET    /api/admin/previews          staff: every page's settings, plus what the build wrote (the fallbacks)
//	POST   /api/admin/previews/{page}   staff, multipart: title, description, alt, and either a file "image" (JPEG or
//	                                    PNG, at most 2 MB; the browser crops it to 1200 × 630 first) or noImage=1
//	DELETE /api/admin/previews/{page}   staff: back to the default (the row goes)
//	GET    /og-image/{page}-{v}.jpg     anyone: the page's picture (chat apps fetch it), v only busts caches
//
// Every change goes in admin_log ("preview", "preview-reset"). A picture gets the checks of an own portrait
// (decodeUpload: format by content, pixel size and JPEG scans before decoding), is cut to fill 1200 × 630 from the
// middle, laid on white and saved as a new JPEG: no metadata survives. Decoded in the same single working slot as
// portraits and screenshots.
package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"html"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
)

const (
	previewColl      = "link_previews"
	previewTitleMax  = 70  // characters; most apps cut a title around 60–70
	previewDescMax   = 200 // characters; most apps show two lines
	previewAltMax    = 200
	previewW         = 1200 // the picture, px: the 1.91 : 1 every big card uses
	previewH         = 630
	previewImgMax    = 2 << 20 // the upload and the stored JPEG
	previewFieldMax  = 4 << 10 // one text part of the form
	previewSheetTTL  = 10 * time.Minute
	previewSheetKeep = 2000 // sheet answers kept at most (then all forgotten)
)

// previewPages: the pages with settings, in the admin tab's order; previewFile: the built file of each
var previewPages = []string{"default", "home", "help", "dm", "legal", "support", "try", "map", "sheet"}
var previewFile = map[string]string{"home": "index.html", "help": "help.html", "dm": "dm.html", "legal": "legal.html",
	"support": "support.html", "try": "try.html", "map": "map.html", "sheet": "sheet.html"}

// previewTag: one tag the build's share() writes (property= for og:…, name= for twitter:… and the description)
var previewTag = regexp.MustCompile(`<meta (?:property|name)="(og:[a-z:_]+|twitter:[a-z:_]+|description)" content="([^"]*)">`)

// a sheet link with a username: /<username>/<D&D Beyond id> (the same rule as sheetPath in pocketbase-main.go)
var previewSheetLink = regexp.MustCompile(`^/([a-z0-9][a-z0-9_-]{1,18}[a-z0-9])/(\d{4,12})/?$`)

var previewImgName = regexp.MustCompile(`^([a-z]+)-(\d{1,20})\.jpg$`)

// a host the tags may name: letters, digits, dots and dashes, maybe a port
var previewHost = regexp.MustCompile(`^[a-z0-9.-]{1,253}(:\d{1,5})?$`)

// the live site's own address in the built tags, swapped for the address asked for
const previewBuiltSite = "https://dungeontracker.com"

type previewRow struct {
	Page, Title, Desc, Alt, Image string
	Updated                       int64 // ms, for the picture's address
}

type charPreview struct {
	Name, Species, Classes, Avatar string
}

// ── The settings, kept in memory ──────────────────────────────────────────────────────────────────────────

type sheetAnswer struct {
	c  *charPreview // nil: not a public sheet
	at time.Time
}

var previewMem = struct {
	sync.Mutex
	gen    uint64                 // goes up on every forget: an answer read before it isn't kept (review: no stale public sheet)
	rows   map[string]*previewRow // nil: not read yet
	pages  map[string][]byte      // rendered page (raw), by file and base address
	gz     map[string][]byte      // the same, gzipped
	sheets map[string]sheetAnswer // by "<username>/<id>"
}{}

// previewForget drops everything kept: called after any change to the settings
func previewForget() {
	previewMem.Lock()
	previewMem.rows, previewMem.pages, previewMem.gz, previewMem.sheets = nil, nil, nil, nil
	previewMem.gen++
	previewMem.Unlock()
}

// previewForgetSheet drops the kept answer of the changed character's link, and of its old link after a rename (a
// sheet going private stops showing its preview at once)
func previewForgetSheet(e *core.RecordEvent) error {
	previewMem.Lock()
	for _, r := range []*core.Record{e.Record, e.Record.Original()} {
		if r != nil {
			delete(previewMem.sheets, r.GetString("handle")+"/"+strconv.FormatInt(int64(r.GetInt("ddb_id")), 10))
		}
	}
	previewMem.gen++
	previewMem.Unlock()
	return e.Next()
}

func rowOf(r *core.Record) *previewRow {
	return &previewRow{Page: r.GetString("page"), Title: r.GetString("title"), Desc: r.GetString("description"),
		Alt: r.GetString("image_alt"), Image: r.GetString("image"), Updated: r.GetDateTime("updated").Time().UnixMilli()}
}

// previewRows: the settings by page (read once, then from memory). Unreadable: none (the built tags stay).
func previewRows(app core.App) map[string]*previewRow {
	previewMem.Lock()
	defer previewMem.Unlock()
	if previewMem.rows != nil {
		return previewMem.rows
	}
	rows := map[string]*previewRow{}
	recs, err := app.FindAllRecords(previewColl)
	if err != nil {
		return rows // not kept: tried again next time (the collection may come with a migration)
	}
	for _, r := range recs {
		rows[r.GetString("page")] = rowOf(r)
	}
	previewMem.rows = rows
	return rows
}

func registerLinkPreviews(app core.App) {
	app.OnRecordAfterCreateSuccess(previewColl).BindFunc(func(e *core.RecordEvent) error { previewForget(); return e.Next() })
	app.OnRecordAfterUpdateSuccess(previewColl).BindFunc(func(e *core.RecordEvent) error { previewForget(); return e.Next() })
	app.OnRecordAfterDeleteSuccess(previewColl).BindFunc(func(e *core.RecordEvent) error { previewForget(); return e.Next() })
	app.OnRecordAfterUpdateSuccess("characters").BindFunc(previewForgetSheet)
	app.OnRecordAfterDeleteSuccess("characters").BindFunc(previewForgetSheet)
}

// ── A public sheet's preview ──────────────────────────────────────────────────────────────────────────────

// sheetPreview: the preview of the public sheet at urlPath, or nil (no username in the link, not public, not there)
func sheetPreview(app core.App, urlPath string) *charPreview {
	m := previewSheetLink.FindStringSubmatch(urlPath)
	if m == nil {
		return nil
	}
	key := m[1] + "/" + m[2]
	now := time.Now()
	previewMem.Lock()
	if a, ok := previewMem.sheets[key]; ok && now.Sub(a.at) < previewSheetTTL {
		previewMem.Unlock()
		return a.c
	}
	gen := previewMem.gen
	previewMem.Unlock()
	c := readSheetPreview(app, m[1], m[2])
	previewMem.Lock()
	if previewMem.gen != gen { // changed meanwhile: answer this once, keep nothing
		previewMem.Unlock()
		return c
	}
	if previewMem.sheets == nil || len(previewMem.sheets) >= previewSheetKeep {
		previewMem.sheets = map[string]sheetAnswer{}
	}
	previewMem.sheets[key] = sheetAnswer{c, now}
	previewMem.Unlock()
	return c
}

func readSheetPreview(app core.App, handle, ddb string) *charPreview {
	id, err := strconv.ParseInt(ddb, 10, 64)
	if err != nil {
		return nil
	}
	var r struct {
		Name     string `db:"name"`
		Portrait string `db:"portrait"`
		Avatar   string `db:"avatar"`
		Species  string `db:"species"`
		Classes  string `db:"classes"`
		Count    int    `db:"n"`
		Level    int    `db:"lvl"`
	}
	err = app.DB().NewQuery(`SELECT c.name AS name, c.portrait AS portrait,
		COALESCE(json_extract(c.data, '$.avatar'), '') AS avatar, COALESCE(json_extract(c.data, '$.race.name'), '') AS species,
		COALESCE((SELECT group_concat(json_extract(value, '$.name') || ' ' || json_extract(value, '$.level'), ' / ') FROM json_each(c.data, '$.classes')), '') AS classes,
		(SELECT count(*) FROM json_each(c.data, '$.classes')) AS n,
		COALESCE((SELECT sum(json_extract(value, '$.level')) FROM json_each(c.data, '$.classes')), 0) AS lvl
		FROM characters c WHERE c.handle = {:h} AND c.ddb_id = {:d} AND c.visibility = 'public' LIMIT 1`).
		Bind(dbx.Params{"h": handle, "d": id}).One(&r)
	if err != nil || strings.TrimSpace(r.Name) == "" {
		return nil
	}
	c := &charPreview{Name: clip(oneLine(r.Name), 120), Species: clip(oneLine(r.Species), 60), Classes: clip(oneLine(r.Classes), 120)}
	if r.Count > 1 && r.Level > 0 { // several classes: "Wizard 5 / Rogue 2, level 7"
		c.Classes += ", level " + strconv.Itoa(r.Level)
	}
	if r.Portrait == "" {
		c.Avatar = ddbAvatar(r.Avatar)
	}
	return c
}

// ddbAvatar: the D&D Beyond portrait address, only an https one on dndbeyond.com (as avatarSrc in web/index.js)
func ddbAvatar(s string) string {
	u, err := url.Parse(strings.TrimSpace(s))
	if err != nil || u.Scheme != "https" || u.User != nil {
		return ""
	}
	h := strings.ToLower(u.Hostname())
	if h != "dndbeyond.com" && !strings.HasSuffix(h, ".dndbeyond.com") {
		return ""
	}
	return u.String()
}

// ── Writing the tags ──────────────────────────────────────────────────────────────────────────────────────

// builtTags: what the build wrote into a page, by tag name (unescaped)
func builtTags(src []byte) map[string]string {
	out := map[string]string{}
	for _, m := range previewTag.FindAllSubmatch(src, -1) {
		out[string(m[1])] = html.UnescapeString(string(m[2]))
	}
	return out
}

// renderPreview swaps the page's built tags for ones from the settings. base: "https://<host>" the page was asked
// for ("" keeps the built addresses); urlPath: its path, for og:url; page and def: the page's and the default row
// (either may be nil); c: a public sheet's character (nil otherwise). A page without built tags comes back unchanged.
func renderPreview(src []byte, base, urlPath string, page, def *previewRow, c *charPreview) []byte {
	locs := previewTag.FindAllIndex(src, -1)
	if len(locs) == 0 {
		return src
	}
	built := builtTags(src)
	pick := func(get func(*previewRow) string, tag string) string {
		for _, r := range []*previewRow{page, def} {
			if r != nil && get(r) != "" {
				return get(r)
			}
		}
		return built[tag]
	}
	site := func(u string) string { // a built address on the live site → the address asked for
		if base != "" && strings.HasPrefix(u, previewBuiltSite+"/") {
			return base + strings.TrimPrefix(u, previewBuiltSite)
		}
		return u
	}
	title := pick(func(r *previewRow) string { return r.Title }, "og:title")
	desc := pick(func(r *previewRow) string { return r.Desc }, "og:description")
	alt := pick(func(r *previewRow) string { return r.Alt }, "og:image:alt")
	img, imgType, big := site(built["og:image"]), built["og:image:type"], true
	for _, r := range []*previewRow{page, def} {
		if r != nil && r.Image != "" {
			img = previewOrigin(base) + "/og-image/" + r.Page + "-" + strconv.FormatInt(r.Updated, 10) + ".jpg"
			imgType = "image/jpeg"
			break
		}
	}
	ourSize := built["og:image:width"] != "" // the built picture is 1200 × 630, and so is every uploaded one
	// og:url: the built address (on the host asked for); the request's own path only for a public sheet, whose
	// answer is never kept (a kept /map/<code> page would hand one table's join code to every later visitor: review)
	pageURL := site(built["og:url"])
	if c != nil && base != "" {
		pageURL = base + urlPath
	}
	if c != nil {
		title = c.Name
		if d := strings.TrimSpace(c.Species + " " + c.Classes); d != "" {
			desc = d
		}
		if c.Avatar != "" { // a portrait: the small square card
			img, imgType, big, ourSize, alt = c.Avatar, "", false, false, c.Name
		}
	}
	a := html.EscapeString
	var b strings.Builder
	if _, ok := built["description"]; ok {
		b.WriteString(`<meta name="description" content="` + a(desc) + `">`)
	}
	b.WriteString(`<meta property="og:type" content="` + a(built["og:type"]) + `">`)
	b.WriteString(`<meta property="og:site_name" content="` + a(built["og:site_name"]) + `">`)
	b.WriteString(`<meta property="og:title" content="` + a(title) + `">`)
	b.WriteString(`<meta property="og:description" content="` + a(desc) + `">`)
	if pageURL != "" {
		b.WriteString(`<meta property="og:url" content="` + a(pageURL) + `">`)
	}
	if img != "" {
		b.WriteString(`<meta property="og:image" content="` + a(img) + `">`)
		if imgType != "" {
			b.WriteString(`<meta property="og:image:type" content="` + a(imgType) + `">`)
		}
		if ourSize {
			b.WriteString(`<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`)
		}
		b.WriteString(`<meta property="og:image:alt" content="` + a(alt) + `">`)
	}
	card := "summary_large_image"
	if !big || img == "" {
		card = "summary"
	}
	b.WriteString(`<meta name="twitter:card" content="` + card + `">`)
	b.WriteString(`<meta name="twitter:title" content="` + a(title) + `">`)
	b.WriteString(`<meta name="twitter:description" content="` + a(desc) + `">`)
	if img != "" {
		b.WriteString(`<meta name="twitter:image" content="` + a(img) + `">`)
		b.WriteString(`<meta name="twitter:image:alt" content="` + a(alt) + `">`)
	}
	// the new block where the first built tag was; every built tag goes
	var out bytes.Buffer
	out.Grow(len(src) + b.Len())
	last := 0
	for i, l := range locs {
		out.Write(src[last:l[0]])
		if i == 0 {
			out.WriteString(b.String())
		}
		last = l[1]
	}
	out.Write(src[last:])
	return out.Bytes()
}

// previewOrigin: base, or the live site when the host asked for isn't one to name (chat apps ignore relative addresses)
func previewOrigin(base string) string {
	if base == "" {
		return previewBuiltSite
	}
	return base
}

// previewBase: "https://<host>" of the request (http:// for a local test server), "" for a host it can't trust
func previewBase(r *http.Request) string {
	h := strings.ToLower(r.Host)
	if !previewHost.MatchString(h) {
		return ""
	}
	if hn := strings.Split(h, ":")[0]; hn == "localhost" || hn == "127.0.0.1" {
		return "http://" + h
	}
	return "https://" + h
}

// servePreviewPage answers GET name (one of previewFile's files) with its tags filled in. False: nothing to fill in
// (no settings and no public sheet), and the caller sends the built file as before.
func servePreviewPage(e *core.RequestEvent, public fs.FS, name string) bool {
	if e.App == nil || (e.Request.Method != http.MethodGet && e.Request.Method != http.MethodHead) {
		return false // no app: a route test on a made-up public dir (clean_urls_test.go)
	}
	page := ""
	for p, f := range previewFile {
		if f == name {
			page = p
		}
	}
	if page == "" {
		return false
	}
	rows := previewRows(e.App)
	var c *charPreview
	if page == "sheet" {
		c = sheetPreview(e.App, e.Request.URL.Path)
	}
	if len(rows) == 0 && c == nil {
		return false
	}
	base := previewBase(e.Request)
	key := name + " " + base
	var raw, gz []byte
	previewMem.Lock()
	gen := previewMem.gen
	if c == nil {
		raw, gz = previewMem.pages[key], previewMem.gz[key]
	}
	previewMem.Unlock()
	if raw == nil {
		src, err := fs.ReadFile(public, name)
		if err != nil {
			return false
		}
		urlPath := e.Request.URL.Path
		if page == "home" {
			urlPath = "/"
		}
		raw = renderPreview(src, base, urlPath, rows[page], rows["default"], c)
		var buf bytes.Buffer
		lvl := gzip.BestCompression // kept pages: once
		if c != nil {
			lvl = gzip.DefaultCompression // a public sheet, made each time
		}
		w, _ := gzip.NewWriterLevel(&buf, lvl)
		_, _ = w.Write(raw)
		_ = w.Close()
		gz = buf.Bytes()
		if c == nil {
			previewMem.Lock()
			if previewMem.pages == nil {
				previewMem.pages, previewMem.gz = map[string][]byte{}, map[string][]byte{}
			}
			if len(previewMem.pages) < 64 && previewMem.gen == gen { // a few pages × a few hosts; not if settings changed meanwhile
				previewMem.pages[key], previewMem.gz[key] = raw, gz
			}
			previewMem.Unlock()
		}
	}
	h := e.Response.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-cache")
	h.Add("Vary", "Accept-Encoding")
	tag := pageETag(raw)
	h.Set("ETag", tag)
	if tagMatches(e.Request.Header.Get("If-None-Match"), tag) { // unchanged since this visitor's copy (#779): no body
		e.Response.WriteHeader(http.StatusNotModified)
		return true
	}
	body := raw
	if acceptsGzip(e.Request.Header.Get("Accept-Encoding")) {
		h.Set("Content-Encoding", "gzip")
		body = gz
	}
	h.Set("Content-Length", strconv.Itoa(len(body)))
	e.Response.WriteHeader(http.StatusOK)
	if e.Request.Method == http.MethodGet {
		_, _ = e.Response.Write(body)
	}
	return true
}

// pageETag: a weak ETag of the page as rendered (#779), the same for its gzip and plain copies (hence weak). It
// changes with anything the page shows: a setting saved or reset, a public sheet's own fields, a new build.
func pageETag(raw []byte) string {
	f := fnv.New64a()
	_, _ = f.Write(raw)
	return fmt.Sprintf(`W/"%x"`, f.Sum64())
}

// tagMatches: If-None-Match (a list, "*", tags with or without W/) holds tag, compared weakly as RFC 9110 says.
func tagMatches(inm, tag string) bool {
	if inm == "" {
		return false
	}
	bare := strings.TrimPrefix(tag, "W/")
	for _, t := range strings.Split(inm, ",") {
		if t = strings.TrimSpace(t); t == "*" || strings.TrimPrefix(t, "W/") == bare {
			return true
		}
	}
	return false
}

// acceptsGzip: the Accept-Encoding header takes gzip (not "gzip;q=0"), as acceptsBrotli in pocketbase-main.go
func acceptsGzip(h string) bool {
	for _, part := range strings.Split(h, ",") {
		name, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if strings.EqualFold(strings.TrimSpace(name), "gzip") {
			q := strings.ReplaceAll(strings.TrimSpace(params), " ", "")
			return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
		}
	}
	return false
}

// ── The staff routes ──────────────────────────────────────────────────────────────────────────────────────

// previewSavePath: a picture upload, outside the JS gate like the other Go upload routes (server/js_gate.go gateFor)
func previewSavePath(method, p string) bool {
	return method == http.MethodPost && strings.HasPrefix(p, "/api/admin/previews/")
}

func linkPreviewRoutes(r *router.Router[*core.RequestEvent]) {
	r.GET("/api/admin/previews", listPreviews)
	r.POST("/api/admin/previews/{page}", savePreview)
	r.DELETE("/api/admin/previews/{page}", resetPreview)
	r.GET("/og-image/{name}", servePreviewImage)
}

type previewJSON struct {
	Page        string            `json:"page"`
	Title       string            `json:"title"`
	Description string            `json:"description"`
	Alt         string            `json:"alt"`
	Image       string            `json:"image"` // its address, "" for none
	Built       map[string]string `json:"built"` // what the build wrote: title, description, alt, image
}

func previewOut(app core.App, public fs.FS, page string, r *previewRow) previewJSON {
	out := previewJSON{Page: page}
	if r != nil {
		out.Title, out.Description, out.Alt = r.Title, r.Desc, r.Alt
		if r.Image != "" {
			out.Image = "/og-image/" + page + "-" + strconv.FormatInt(r.Updated, 10) + ".jpg"
		}
	}
	f := previewFile[page]
	if f == "" {
		f = "index.html" // the default's fallbacks: what the home page was built with
	}
	b := map[string]string{}
	if src, err := fs.ReadFile(public, f); err == nil {
		t := builtTags(src)
		b = map[string]string{"title": t["og:title"], "description": t["og:description"], "alt": t["og:image:alt"],
			"image": strings.TrimPrefix(t["og:image"], previewBuiltSite)}
	}
	out.Built = b
	return out
}

// previewPublic: the built pages' directory (set in main, read by the staff routes)
var previewPublic fs.FS

func listPreviews(e *core.RequestEvent) error {
	if !signedInStaff(e) {
		return e.NotFoundError("", nil)
	}
	previewForget() // read fresh for staff
	rows := previewRows(e.App)
	list := make([]previewJSON, 0, len(previewPages))
	for _, p := range previewPages {
		list = append(list, previewOut(e.App, previewPublic, p, rows[p]))
	}
	return e.JSON(http.StatusOK, map[string]any{"pages": list,
		"max": map[string]int{"title": previewTitleMax, "description": previewDescMax, "alt": previewAltMax}})
}

func knownPage(p string) bool {
	for _, x := range previewPages {
		if x == p {
			return true
		}
	}
	return false
}

// oneLine: text for a tag: no control characters, spaces squeezed, trimmed
func oneLine(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == ' ' || r == ' ' {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

var errPreviewField = errors.New("field too long")

// readPreviewForm: the text parts (previewFieldMax each) and at most one file "image" (previewImgMax)
func readPreviewForm(r *http.Request) (map[string]string, []byte, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, nil, errNoUpload
	}
	fields := map[string]string{}
	var img []byte
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			return fields, img, nil
		} else if err != nil {
			return nil, nil, err
		}
		switch name := p.FormName(); name {
		case "image":
			b, err := io.ReadAll(io.LimitReader(p, previewImgMax+1))
			p.Close()
			if err != nil {
				return nil, nil, err
			}
			if len(b) > previewImgMax {
				return nil, nil, errUploadTooBig
			}
			if img != nil || len(b) == 0 {
				return nil, nil, errNoUpload
			}
			img = b
		case "title", "description", "alt", "noImage":
			b, err := io.ReadAll(io.LimitReader(p, previewFieldMax+1))
			p.Close()
			if err != nil {
				return nil, nil, err
			}
			if len(b) > previewFieldMax {
				return nil, nil, errPreviewField
			}
			fields[name] = string(b)
		default:
			p.Close()
		}
	}
}

// makePreviewImage: the stored 1200 × 630 JPEG from an upload (see the header)
func makePreviewImage(src []byte) ([]byte, error) {
	img, format, err := decodeUpload(src)
	if err != nil {
		return nil, err
	}
	if format != "jpeg" && format != "png" {
		return nil, errPortraitType
	}
	// cut and shrink first, then turn the small result (as makePortrait: no second full-size copy, review): a picture
	// stored on its side (orientation 5–8) is cut to 630 × 1200 and comes out 1200 × 630 once turned
	o := 1
	if format == "jpeg" {
		o = jpegOrientation(src)
	}
	w, h := previewW, previewH
	if o >= 5 {
		w, h = h, w
	}
	var fit image.Image = imaging.Fill(img, w, h, imaging.Center, imaging.Lanczos) // a new picture
	img = nil
	if o > 1 {
		fit = imaging.Clone(upright(fit, o))
	}
	flat := image.NewNRGBA(fit.Bounds())
	draw.Draw(flat, flat.Bounds(), &image.Uniform{color.White}, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), fit, fit.Bounds().Min, draw.Over)
	for _, q := range []int{85, 70, 55} {
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, flat, &jpeg.Options{Quality: q}); err != nil {
			return nil, err
		}
		if buf.Len() <= previewImgMax {
			return buf.Bytes(), nil
		}
	}
	return nil, errUploadTooBig
}

func previewStaff(e *core.RequestEvent) string {
	if s, err := e.App.FindRecordById("staff", e.Auth.Id); err == nil {
		if n := s.GetString("name"); n != "" {
			return n
		}
		return s.Email()
	}
	return ""
}

// previewLog: one admin_log row (never fails the change: like log() in pb_hooks/admin_utils.js)
func previewLog(e *core.RequestEvent, action, page, detail string) {
	col, err := e.App.FindCachedCollectionByNameOrId("admin_log")
	if err != nil {
		return
	}
	r := core.NewRecord(col)
	r.Set("actor", clip(previewStaff(e), 200))
	r.Set("action", action)
	r.Set("target", page)
	r.Set("detail", clip(detail, 300))
	if err := e.App.Save(r); err != nil {
		e.App.Logger().Warn("admin_log write failed", "action", action, "error", err.Error())
	}
}

// changed: "title “old” → “new”" for the log, "" when the same
func changed(what, was, now string) string {
	if was == now {
		return ""
	}
	q := func(s string) string {
		if s == "" {
			return "(empty)"
		}
		return "“" + clip(s, 40) + "”"
	}
	return what + " " + q(was) + " → " + q(now)
}

func savePreview(e *core.RequestEvent) error {
	if !signedInStaff(e) {
		return e.NotFoundError("", nil)
	}
	page := e.Request.PathValue("page")
	if !knownPage(page) {
		return e.NotFoundError("", nil)
	}
	fields, raw, err := readPreviewForm(e.Request)
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, "Picture too big: 2 MB at most.", nil)
	case err != nil:
		return e.BadRequestError("Couldn't read the form.", nil)
	case !signedInStaff(e): // logged out while the form came in (#1207)
		return e.NotFoundError("", nil)
	}
	title, desc, alt := oneLine(fields["title"]), oneLine(fields["description"]), oneLine(fields["alt"])
	for _, f := range []struct {
		v string
		n int
		w string
	}{{title, previewTitleMax, "title"}, {desc, previewDescMax, "description"}, {alt, previewAltMax, "alt"}} {
		if utf8.RuneCountInString(f.v) > f.n {
			return e.BadRequestError(fmt.Sprintf("The %s is over %d characters.", f.w, f.n), nil)
		}
	}
	var pic []byte
	if raw != nil {
		ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
		select {
		case portraitSlot <- struct{}{}:
		case <-ctx.Done():
			cancel()
			return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
		}
		cancel()
		pic, err = func() ([]byte, error) {
			defer func() { <-portraitSlot }()
			return makePreviewImage(raw)
		}()
		raw = nil
		switch {
		case errors.Is(err, errPortraitType):
			return e.BadRequestError("Use a JPEG or PNG picture.", nil)
		case errors.Is(err, errPortraitBig):
			return e.BadRequestError(serverTexts["portraitPixels"], nil)
		case errors.Is(err, errUploadTooBig):
			return e.Error(http.StatusRequestEntityTooLarge, "Picture too big: 2 MB at most.", nil)
		case err != nil:
			return e.InternalServerError("", err)
		}
	}
	col, err := e.App.FindCachedCollectionByNameOrId(previewColl)
	if err != nil {
		return e.InternalServerError("", err)
	}
	rec, err := e.App.FindFirstRecordByData(previewColl, "page", page)
	if err != nil {
		rec = core.NewRecord(col)
		rec.Set("page", page)
	}
	was := rowOf(rec)
	rec.Set("title", title)
	rec.Set("description", desc)
	rec.Set("image_alt", alt)
	picNote := ""
	switch {
	case pic != nil:
		f, err := filesystem.NewFileFromBytes(pic, "preview.jpg")
		if err != nil {
			return e.InternalServerError("", err)
		}
		rec.Set("image", f)
		picNote = "new picture"
	case fields["noImage"] == "1" && was.Image != "":
		rec.Set("image", "")
		picNote = "picture removed"
	}
	notes := []string{}
	for _, s := range []string{changed("title", was.Title, title), changed("description", was.Desc, desc), changed("alt", was.Alt, alt), picNote} {
		if s != "" {
			notes = append(notes, s)
		}
	}
	empty := title == "" && desc == "" && alt == "" && (rec.GetString("image") == "" || fields["noImage"] == "1") && pic == nil
	if empty { // nothing left of its own: the row goes, so the page is exactly the default again
		if !rec.IsNew() {
			if err := e.App.Delete(rec); err != nil {
				return e.InternalServerError("", err)
			}
			previewLog(e, "preview-reset", page, "")
		}
		previewForget()
		return e.JSON(http.StatusOK, previewOut(e.App, previewPublic, page, nil))
	}
	if err := e.App.Save(rec); err != nil {
		return e.BadRequestError("", err)
	}
	if len(notes) > 0 {
		previewLog(e, "preview", page, strings.Join(notes, "; "))
	}
	previewForget()
	return e.JSON(http.StatusOK, previewOut(e.App, previewPublic, page, rowOf(rec)))
}

func resetPreview(e *core.RequestEvent) error {
	if !signedInStaff(e) {
		return e.NotFoundError("", nil)
	}
	page := e.Request.PathValue("page")
	if !knownPage(page) {
		return e.NotFoundError("", nil)
	}
	if rec, err := e.App.FindFirstRecordByData(previewColl, "page", page); err == nil {
		if err := e.App.Delete(rec); err != nil {
			return e.InternalServerError("", err)
		}
		previewLog(e, "preview-reset", page, "")
	}
	previewForget()
	return e.JSON(http.StatusOK, previewOut(e.App, previewPublic, page, nil))
}

// servePreviewImage: GET /og-image/{page}-{v}.jpg, the page's stored picture (the v is ignored: a new one gets a new
// address). Public: chat apps fetch it. Kept 5 minutes by browsers and shared caches.
func servePreviewImage(e *core.RequestEvent) error {
	m := previewImgName.FindStringSubmatch(e.Request.PathValue("name"))
	if m == nil || !knownPage(m[1]) {
		return e.NotFoundError("", nil)
	}
	rec, err := e.App.FindFirstRecordByData(previewColl, "page", m[1])
	if err != nil || rec.GetString("image") == "" {
		return e.NotFoundError("", nil)
	}
	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("", err)
	}
	defer fsys.Close()
	rd, err := fsys.GetReader(rec.BaseFilesPath() + "/" + rec.GetString("image"))
	if err != nil {
		return e.NotFoundError("", nil)
	}
	defer rd.Close()
	b, err := io.ReadAll(io.LimitReader(rd, previewImgMax+1))
	if err != nil {
		return e.InternalServerError("", err)
	}
	h := e.Response.Header()
	h.Set("Cache-Control", "public, max-age=300")
	h.Set("Cross-Origin-Resource-Policy", "cross-origin")
	return e.Blob(http.StatusOK, "image/jpeg", b)
}
