// Link previews (#546): the tags written from the settings (renderPreview), the D&D Beyond portrait check and the
// picture made from an upload. The routes and the served pages: tools/test/web/previewtest.py.
package main

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"
)

// the tags as tools/build.js share() writes them for a page with an address
const builtPage = `<html><head><style>x</style><meta name="description" content="Built desc"><meta property="og:type" content="website">` +
	`<meta property="og:site_name" content="Dungeon Tracker"><meta property="og:title" content="Built title"><meta property="og:description" content="Built desc">` +
	`<meta property="og:url" content="https://dungeontracker.com/help.html"><meta property="og:image" content="https://dungeontracker.com/media/share.png">` +
	`<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Built alt">` +
	`<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image:alt" content="Built alt">` +
	"\n<title>T</title></head><body></body></html>"

func tags(t *testing.T, b []byte) map[string]string {
	t.Helper()
	if n := strings.Count(string(b), `property="og:title"`); n != 1 {
		t.Fatalf("og:title %d times in %s", n, b)
	}
	return builtTags(b)
}

func TestPreviewNoSettingsKeepsBuilt(t *testing.T) {
	got := tags(t, renderPreview([]byte(builtPage), "", "/help.html", nil, nil, nil))
	for k, v := range map[string]string{"og:title": "Built title", "og:image": "https://dungeontracker.com/media/share.png",
		"og:url": "https://dungeontracker.com/help.html", "description": "Built desc", "twitter:card": "summary_large_image"} {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestPreviewPageThenDefaultThenBuilt(t *testing.T) {
	page := &previewRow{Page: "help", Title: "Help title"}
	def := &previewRow{Page: "default", Title: "Default title", Desc: "Default desc", Image: "x.jpg", Updated: 42}
	got := tags(t, renderPreview([]byte(builtPage), "https://staging.dungeontracker.com", "/help.html", page, def, nil))
	want := map[string]string{"og:title": "Help title", "og:description": "Default desc", "description": "Default desc",
		"og:image:alt": "Built alt", "og:image": "https://staging.dungeontracker.com/og-image/default-42.jpg",
		"og:url": "https://staging.dungeontracker.com/help.html", "og:image:width": "1200"}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestPreviewEscapes(t *testing.T) {
	page := &previewRow{Title: `"><script>alert(1)</script>`, Desc: "a & b"}
	out := string(renderPreview([]byte(builtPage), "", "/", page, nil, nil))
	if strings.Contains(out, "<script>") || !strings.Contains(out, `content="&#34;&gt;&lt;script&gt;`) || !strings.Contains(out, "a &amp; b") {
		t.Fatalf("not escaped: %s", out)
	}
}

func TestPreviewPublicSheet(t *testing.T) {
	c := &charPreview{Name: "Brindle", Species: "Halfling", Classes: "Rogue 3", Avatar: "https://www.dndbeyond.com/avatars/1.png"}
	got := tags(t, renderPreview([]byte(builtPage), "https://dungeontracker.com", "/sam/12345", &previewRow{Title: "Sheet"}, nil, c))
	want := map[string]string{"og:title": "Brindle", "og:description": "Halfling Rogue 3", "og:image": c.Avatar,
		"twitter:card": "summary", "og:url": "https://dungeontracker.com/sam/12345", "og:image:alt": "Brindle"}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
	if got["og:image:width"] != "" {
		t.Error("a portrait is no 1200 × 630 picture")
	}
	// no portrait: the page's picture, the big card
	c.Avatar = ""
	got = tags(t, renderPreview([]byte(builtPage), "", "/sam/12345", nil, nil, c))
	if got["og:image"] != "https://dungeontracker.com/media/share.png" || got["twitter:card"] != "summary_large_image" {
		t.Errorf("no portrait: %v", got)
	}
}

func TestPreviewPageWithoutTags(t *testing.T) {
	src := []byte("<html><head></head></html>")
	if out := renderPreview(src, "", "/", &previewRow{Title: "x"}, nil, nil); !bytes.Equal(out, src) {
		t.Fatal("changed a page without built tags")
	}
}

func TestDdbAvatar(t *testing.T) {
	for in, want := range map[string]string{
		"https://www.dndbeyond.com/avatars/1/2.jpeg": "https://www.dndbeyond.com/avatars/1/2.jpeg",
		"http://www.dndbeyond.com/a.png":             "",
		"https://evil.com/dndbeyond.com/a.png":       "",
		"https://dndbeyond.com.evil.com/a.png":       "",
		"javascript:alert(1)":                        "",
		"":                                           "",
	} {
		if got := ddbAvatar(in); got != want {
			t.Errorf("ddbAvatar(%q) = %q", in, got)
		}
	}
}

func TestOneLine(t *testing.T) {
	if got := oneLine("  a\n\tb c  "); got != "a b c" {
		t.Fatalf("%q", got)
	}
}

func TestMakePreviewImage(t *testing.T) {
	for _, size := range [][2]int{{600, 1200}, {3000, 400}, {100, 100}} {
		img := image.NewNRGBA(image.Rect(0, 0, size[0], size[1]))
		for i := range img.Pix {
			img.Pix[i] = 200
		}
		img.Set(0, 0, color.NRGBA{0, 0, 0, 0}) // a transparent pixel
		var buf bytes.Buffer
		_ = png.Encode(&buf, img)
		out, err := makePreviewImage(buf.Bytes())
		if err != nil {
			t.Fatal(size, err)
		}
		cfg, format, err := image.DecodeConfig(bytes.NewReader(out))
		if err != nil || format != "jpeg" || cfg.Width != 1200 || cfg.Height != 630 {
			t.Fatalf("%v: %s %dx%d %v", size, format, cfg.Width, cfg.Height, err)
		}
		if bytes.Contains(out, []byte("Exif")) {
			t.Fatal("metadata kept")
		}
	}
	if _, err := makePreviewImage([]byte("<svg></svg>")); err == nil {
		t.Fatal("took a non-picture")
	}
	// a PNG renamed .jpg is still read by content; a JPEG works too
	var j bytes.Buffer
	_ = jpeg.Encode(&j, image.NewGray(image.Rect(0, 0, 1200, 630)), nil)
	if _, err := makePreviewImage(j.Bytes()); err != nil {
		t.Fatal(err)
	}
}
