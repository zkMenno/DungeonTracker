// The press's key in Go (server/once_id.go, #1207). Why: pb_hooks/once_utils.js makes the same ids in JavaScript, so the two
// must agree on every sender, route, table and key; and an upload's key is read before the route's own reader, which must
// still get the whole body. Two presses on a real server: tools/test/web/twicetest.py.
// Run: cd server && go test -run Once .
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

func onceEvent(uid string, req *http.Request) *core.RequestEvent {
	u := core.NewRecord(core.NewAuthCollection("users"))
	u.Id = uid
	return &core.RequestEvent{Auth: u, Event: router.Event{Request: req, Response: httptest.NewRecorder()}}
}

var oncePress = strings.Repeat("a1", 10) // an invented press key

func TestOnceIdLikeJS(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node isn't installed")
	}
	// sender, route, table, key (nil: none was sent)
	in := [][]any{{"aaaaaaaaaaaaaaa", "map", "ttttttttttttttt", oncePress}, {"bbbbbbbbbbbbbbb", "map", "ttttttttttttttt", oncePress},
		{"aaaaaaaaaaaaaaa", "sticker", "", oncePress}, {"aaaaaaaaaaaaaaa", "map", "uuuuuuuuuuuuuuu", oncePress},
		{"aaaaaaaaaaaaaaa", "map", "ttttttttttttttt", "01234567890123456789"}, {"aaaaaaaaaaaaaaa", "map", "", nil},
		{"aaaaaaaaaaaaaaa", "map", "", ""}, {"aaaaaaaaaaaaaaa", "map", "", "short"}, {"aaaaaaaaaaaaaaa", "map", "", oncePress + "\n"},
		{"aaaaaaaaaaaaaaa", "map", "", "ABCDEFGHIJ0123456789"}, {"aaaaaaaaaaaaaaa", "map", "", 5}, {"aaaaaaaaaaaaaaa", "map", "", true}}
	js, _ := json.Marshal(in)
	out, err := exec.Command("node", "-e", `globalThis.$security = { sha256: s => require("crypto").createHash("sha256").update(s).digest("hex") };
globalThis.BadRequestError = class extends Error {};
const O = require("./pb_hooks/once_utils.js");
console.log(JSON.stringify(JSON.parse(process.argv[1]).map(([id, route, table, once]) => {
  const e = { auth: { id, collection: () => ({ name: "users" }) }, requestInfo: () => ({ body: { table, once } }) };
  try { return O.idOf(e, route); } catch (x) { if (x instanceof BadRequestError) return "refused"; throw x; } })))`, string(js)).Output()
	if err != nil {
		t.Fatal(err)
	}
	var want []string
	if err := json.Unmarshal(out, &want); err != nil || len(want) != len(in) {
		t.Fatal(err, string(out))
	}
	seen := map[string]bool{}
	for i, c := range in {
		got, err := onceId(onceEvent(c[0].(string), nil), c[1].(string), c[2].(string), c[3])
		if err != nil {
			got = "refused"
		}
		if got != want[i] {
			t.Errorf("%v: Go %q, JS %q", c, got, want[i])
		}
		if len(got) == 15 && seen[got] {
			t.Errorf("%v: the same id as another press", c)
		}
		seen[got] = true
	}
}

// The key is found where it may stand, and the route's reader still gets every field after it.
func TestOnceForm(t *testing.T) {
	pic := bytes.Repeat([]byte("p"), 300<<10)
	for _, c := range []struct {
		name  string
		parts []string
		key   string
		want  string // "id", "" (none) or "refused"
	}{
		{"first", []string{"once", "title", "file"}, oncePress, "id"}, {"after a text", []string{"title", "once", "file"}, oncePress, "id"},
		{"none", []string{"title", "file"}, "", ""}, {"after the file", []string{"title", "file", "once"}, oncePress, "refused"},
		{"another shape", []string{"once", "file"}, oncePress + "x", "refused"}, {"empty", []string{"once", "file"}, "", "refused"},
	} {
		var b bytes.Buffer
		w := multipart.NewWriter(&b)
		for _, p := range c.parts {
			switch p {
			case "file":
				f, _ := w.CreateFormFile("file", "a.jpg")
				f.Write(pic)
			case "once":
				w.WriteField(p, c.key)
			default:
				w.WriteField(p, "A letter")
			}
		}
		w.Close()
		req := httptest.NewRequest("POST", "/", nil)
		req.Body = &pbBody{ReadCloser: &router.RereadableReadCloser{ReadCloser: io.NopCloser(&b)}}
		req.Header.Set("Content-Type", w.FormDataContentType())
		e := onceEvent("aaaaaaaaaaaaaaa", req)
		done, err := bodyFirst(e, bigReadBy)
		if err != nil {
			t.Fatal(err)
		}
		id, err := onceForm(e, "file", "map", "t")
		if got := map[bool]string{true: "refused", false: map[bool]string{true: "id"}[len(id) == 15]}[err != nil]; got != c.want {
			t.Errorf("%s: %q (%q, %v), want %q", c.name, got, id, err, c.want)
		}
		title, file, err := readHandoutUpload(req)
		if (title == "A letter") != (c.parts[0] == "title" || c.parts[1] == "title") || !bytes.Equal(file, pic) || err != nil {
			t.Errorf("%s: the route then read title %q and %d bytes (%v)", c.name, title, len(file), err)
		}
		done()
	}
}

// pbBody: a body as PocketBase's own body limit hands it to a route (apis/middlewares_body_limit.go maxBytesReader): once
// at its end it stays there until Reread, unlike a bare RereadableReadCloser
type pbBody struct {
	io.ReadCloser
	err error
}

func (b *pbBody) Read(p []byte) (n int, err error) {
	if b.err != nil {
		return 0, b.err
	}
	n, b.err = b.ReadCloser.Read(p)
	return n, b.err
}

func (b *pbBody) Reread() {
	b.err = nil
	b.ReadCloser.(router.Rereader).Reread()
}
