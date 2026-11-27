// Checks for the board server fixes of #393 (the 26 Nov Gemini review, wave 2): each failed before its fix.
//   - makeSized keeps both stored JPEGs under the field's size limit: a big noisy picture used to make a file the
//     record refused on save, so the upload answered 500 (board_maps.go, board_handouts.go)
//   - liveSweep can't drop a table between a sender's look-up and its lock: the sender sees the table went and takes
//     a fresh one, so its line isn't drawn into a table nobody reads (board_live.go)
//   - a realtime subscription with ?options= still gets the server's own messages (live_pings.go, board_live.go)
//   - a handout's title or a sticker's name is read whatever the order of the form's parts, and a long title cut
//     in the middle of a letter keeps what came before instead of turning blank (board_handouts.go, board_stickers.go)
package main

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"math/rand"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

func noisyJPEG(w, h int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	rnd := rand.New(rand.NewSource(7))
	for i := range img.Pix {
		img.Pix[i] = byte(rnd.Intn(256))
	}
	for i := 3; i < len(img.Pix); i += 4 {
		img.Pix[i] = 0xFF
	}
	var b bytes.Buffer
	_ = jpeg.Encode(&b, img, &jpeg.Options{Quality: 95})
	return b.Bytes()
}

func TestMakeSizedKeepsUnderTheFieldLimit(t *testing.T) {
	src := noisyJPEG(1024, 1024)
	const bigMax, smallMax = 500 << 10, 140 << 10 // under what quality 82 makes of this noise (~745 KB and ~190 KB)
	big, small, w, h, err := makeSized(src, 1024, 512, bigMax, smallMax)
	if err != nil {
		t.Fatalf("a noisy picture should still be stored (smaller), got %v", err)
	}
	if len(big) > bigMax || len(small) > smallMax {
		t.Errorf("big %d (max %d), small %d (max %d): the record would refuse them", len(big), bigMax, len(small), smallMax)
	}
	if w != 1024 || h != 1024 {
		t.Errorf("size changed: %d × %d", w, h)
	}
	// a limit no quality can reach: refused as a picture we can't take (400), never a 500
	if _, _, _, _, err := makeSized(src, 1024, 512, 1<<10, 1<<10); err != errPortraitBig {
		t.Errorf("want errPortraitBig, got %v", err)
	}
	// a plain picture keeps the full quality (no change for the usual map)
	plain := pngOf(800, 600)
	b1, _, _, _, _ := makeSized(plain, 1024, 512, 8<<20, 3<<20)
	img, _ := jpeg.Decode(bytes.NewReader(b1))
	if img == nil {
		t.Fatal("not a JPEG")
	}
}

func TestLiveSweepWhileASenderHoldsTheTable(t *testing.T) {
	const id = "aaaaaaaaaaaa393"
	now := time.Now()
	lt := liveOf(id) // a sender has looked the table up (livePost) and is about to lock it…
	lt.used = now.Add(-liveIdle - time.Minute)
	liveSweep(now) // …when the sweep drops it
	lt.mu.Lock()
	dead := lt.dead
	lt.mu.Unlock()
	if !dead {
		t.Fatal("a swept table should say so to a sender still holding it")
	}
	got := liveHeld(id) // what the senders use: a live table, locked
	if got == lt || got.dead {
		t.Error("liveHeld gave back the swept table")
	}
	got.lines = append(got.lines, liveLine{ID: "l1", At: now.UnixMilli()})
	got.used = now
	got.mu.Unlock()
	again := liveHeld(id)
	n := len(again.lines)
	again.mu.Unlock()
	if n != 1 {
		t.Errorf("the line drawn after the sweep is gone (%d lines)", n)
	}
	liveTables.Delete(id)
}

func TestSubscribedWithOptions(t *testing.T) {
	c := subscriptions.NewDefaultClient()
	c.Subscribe(`dt/draw/aaaaaaaaaaaaaaa?options={"query":{"x":"1"}}`, "dt/notes/bbbbbbbbbbbbbbb", "dt/draw/aaaaaaaaaaaaaaab")
	if got := subscribedAs(c, "dt/draw/aaaaaaaaaaaaaaa"); len(got) != 1 || !strings.HasPrefix(got[0], "dt/draw/aaaaaaaaaaaaaaa?options=") {
		t.Errorf("a subscription with options should match its topic, got %q", got)
	}
	if got := subscribedAs(c, "dt/notes/bbbbbbbbbbbbbbb"); len(got) != 1 || got[0] != "dt/notes/bbbbbbbbbbbbbbb" {
		t.Errorf("the plain subscription, got %q", got)
	}
	if got := subscribedAs(c, "dt/draw/aaaaaaaaaaaaaa"); len(got) != 0 {
		t.Errorf("a longer topic isn't this one, got %q", got)
	}
}

func uploadReq(t *testing.T, parts [][2]string) *http.Request {
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	for _, p := range parts {
		if p[0] == "file" {
			fw, _ := w.CreateFormFile("file", "x.png")
			fw.Write([]byte(p[1]))
		} else {
			w.WriteField(p[0], p[1])
		}
	}
	w.Close()
	r, _ := http.NewRequest("POST", "/x", &b)
	r.Header.Set("Content-Type", w.FormDataContentType())
	return r
}

func TestUploadTitleAfterTheFile(t *testing.T) {
	title, file, err := readHandoutUpload(uploadReq(t, [][2]string{{"file", "PICTURE"}, {"title", "Old map"}}))
	if err != nil || string(file) != "PICTURE" || title != "Old map" {
		t.Errorf("handout: title %q file %q err %v", title, file, err)
	}
	name, file, err := readStickerUpload(uploadReq(t, [][2]string{{"file", "PICTURE"}, {"name", "Cart"}}))
	if err != nil || string(file) != "PICTURE" || name != "Cart" {
		t.Errorf("sticker: name %q file %q err %v", name, file, err)
	}
}

func TestUploadTitleCutInALetter(t *testing.T) {
	long := strings.Repeat("😀", handoutTitle+20) + "é" // longer than the read limit: the cut lands inside a letter
	title, _, _ := readHandoutUpload(uploadReq(t, [][2]string{{"title", "xy" + long}, {"file", "P"}}))
	got := handoutTitleOf(title)
	if got == "" || !utf8.ValidString(got) || utf8.RuneCountInString(got) != handoutTitle {
		t.Errorf("a long title should keep its first %d letters, got %d: %q", handoutTitle, utf8.RuneCountInString(got), got)
	}
	name, _, _ := readStickerUpload(uploadReq(t, [][2]string{{"name", "xy" + strings.Repeat("😀", stickerName+5)}, {"file", "P"}}))
	if n := stickerNameOf(name); n == "" || utf8.RuneCountInString(n) != stickerName {
		t.Errorf("a long sticker name should keep its first %d letters, got %q", stickerName, n)
	}
}

var _ = color.NRGBA{}
