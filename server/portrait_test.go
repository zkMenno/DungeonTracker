// Tests for makePortrait (server/portrait.go): what an uploaded picture turns into. Run: cd server && go test .
// (bash tools/test.sh server runs it too). The routes, access and deletion are tested against a running server in
// tools/test/web/portraittest.py.
//   - a phone-style JPEG with a location and camera tag comes out with no metadata at all, upright, 512 × 512
//   - a transparent PNG gets the parchment colour, a small picture keeps its size, a WebP (testdata/portrait.webp,
//     from golang.org/x/image's own test files) is read
//   - a small file that unpacks into a huge picture, a GIF and something that isn't a picture are refused
//   - a progressive JPEG counts its decoder's working memory (testdata/progressive.jpg: 1024 × 1024, made with Pillow,
//     as Go can't write progressive JPEGs): a small one is read, one at the 12 MP cap is refused before decoding
package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"runtime"
	"testing"
)

// exifJPEG: a w × h JPEG, left half red and right half blue as stored, with an EXIF block saying "rotate 90° to show"
// (orientation 6) and a made-up GPS/camera string in it.
func exifJPEG(t *testing.T, w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if x < w/2 {
				img.Set(x, y, color.RGBA{220, 20, 20, 255})
			} else {
				img.Set(x, y, color.RGBA{20, 20, 220, 255})
			}
		}
	}
	var j bytes.Buffer
	if err := jpeg.Encode(&j, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	// TIFF, little-endian: one entry, Orientation (0x0112) = 6, then the secret text after the directory
	tiff := []byte("II*\x00\x08\x00\x00\x00\x01\x00\x12\x01\x03\x00\x01\x00\x00\x00\x06\x00\x00\x00\x00\x00\x00\x00")
	tiff = append(tiff, []byte("GPS 45.3N 0.2E Pixel-9-Pro SECRET-TAG")...)
	app1 := append([]byte("Exif\x00\x00"), tiff...)
	seg := []byte{0xFF, 0xE1, 0, 0}
	binary.BigEndian.PutUint16(seg[2:], uint16(len(app1)+2))
	seg = append(seg, app1...)
	b := j.Bytes()
	out := append([]byte{}, b[:2]...) // SOI
	out = append(out, seg...)
	return append(out, b[2:]...)
}

func decode(t *testing.T, b []byte) image.Image {
	img, format, err := image.Decode(bytes.NewReader(b))
	if err != nil || format != "jpeg" {
		t.Fatalf("not a JPEG: %v %s", err, format)
	}
	return img
}

func near(c color.Color, r, g, b uint8) bool {
	R, G, B, _ := c.RGBA()
	d := func(a uint32, x uint8) bool { v := int(a>>8) - int(x); return v > -40 && v < 40 }
	return d(R, r) && d(G, g) && d(B, b)
}

func TestPhotoLosesMetadataAndStandsUp(t *testing.T) {
	src := exifJPEG(t, 1600, 1200)
	if !bytes.Contains(src, []byte("SECRET-TAG")) {
		t.Fatal("test picture has no metadata to strip")
	}
	out, err := makePortrait(src)
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range [][]byte{[]byte("SECRET-TAG"), []byte("Exif"), []byte("GPS"), {0xFF, 0xE1}} {
		if bytes.Contains(out, bad) {
			t.Errorf("output still contains %q", bad)
		}
	}
	// no APPn segment at all between SOI and the first table
	for i := 2; i+1 < len(out) && out[i] == 0xFF && out[i+1] != 0xDB && out[i+1] != 0xC0; {
		if out[i+1] >= 0xE0 && out[i+1] <= 0xEF {
			t.Errorf("APP%d segment in output", out[i+1]-0xE0)
		}
		i += 2 + int(binary.BigEndian.Uint16(out[i+2:]))
	}
	img := decode(t, out)
	if b := img.Bounds(); b.Dx() != 512 || b.Dy() != 512 {
		t.Fatalf("size %v, want 512 × 512", b)
	}
	// stored left = red becomes the top once turned (orientation 6), so: red above, blue below
	if !near(img.At(256, 20), 220, 20, 20) || !near(img.At(256, 490), 20, 20, 220) {
		t.Errorf("not turned upright: top %v, bottom %v", img.At(256, 20), img.At(256, 490))
	}
	if len(out) > 120<<10 {
		t.Errorf("stored picture is %d bytes", len(out))
	}
}

func TestTransparentPNGAndSmallPicture(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 300, 200)) // all transparent
	var b bytes.Buffer
	png.Encode(&b, img)
	out, err := makePortrait(b.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	got := decode(t, out)
	if s := got.Bounds(); s.Dx() != 200 || s.Dy() != 200 {
		t.Errorf("size %v, want 200 × 200 (smaller pictures aren't blown up)", s)
	}
	if !near(got.At(100, 100), parchment.R, parchment.G, parchment.B) {
		t.Errorf("transparent part is %v, want parchment", got.At(100, 100))
	}
}

func TestWebP(t *testing.T) {
	src, err := os.ReadFile("testdata/portrait.webp")
	if err != nil {
		t.Fatal(err)
	}
	out, err := makePortrait(src)
	if err != nil {
		t.Fatal(err)
	}
	decode(t, out)
}

func TestRefused(t *testing.T) {
	// 4000 × 4000 colour = 64 MB once unpacked: a few KB as a file
	var bomb bytes.Buffer
	png.Encode(&bomb, image.NewNRGBA(image.Rect(0, 0, 4000, 4000)))
	if bomb.Len() > 1<<20 {
		t.Fatalf("bomb is %d bytes", bomb.Len())
	}
	if _, err := makePortrait(bomb.Bytes()); err != errPortraitBig {
		t.Errorf("16 MP colour picture: %v, want errPortraitBig", err)
	}
	// 16 bits per channel take twice as much: 3000 × 3000 is 72 MB (review, 12 Nov)
	var deep bytes.Buffer
	png.Encode(&deep, image.NewNRGBA64(image.Rect(0, 0, 3000, 3000)))
	if _, err := makePortrait(deep.Bytes()); err != errPortraitBig {
		t.Errorf("9 MP 16-bit picture: %v, want errPortraitBig", err)
	}
	var strip bytes.Buffer
	png.Encode(&strip, image.NewGray(image.Rect(0, 0, 20000, 1)))
	if _, err := makePortrait(strip.Bytes()); err != errPortraitBig {
		t.Errorf("20,000 px strip: %v, want errPortraitBig", err)
	}
	var g bytes.Buffer
	gif.Encode(&g, image.NewPaletted(image.Rect(0, 0, 10, 10), color.Palette{color.Black}), nil)
	if _, err := makePortrait(g.Bytes()); err != errPortraitType {
		t.Errorf("GIF: %v, want errPortraitType", err)
	}
	for _, s := range []string{"", "not a picture", "<svg xmlns='http://www.w3.org/2000/svg'/>"} {
		if _, err := makePortrait([]byte(s)); err != errPortraitType {
			t.Errorf("%q: %v, want errPortraitType", s, err)
		}
	}
}

// The largest pictures allowed stay small in memory (the review measured ~380 MB for one upload before the fix):
// everything allocated while making the portrait, not just the peak, stays under 110 MB.
func TestMemory(t *testing.T) {
	var big bytes.Buffer
	img := image.NewNRGBA(image.Rect(0, 0, 4000, 3000)) // 12 MP: 48 MB decoded, the limit
	for i := range img.Pix {
		img.Pix[i] = uint8(i * 7)
	}
	png.Encode(&big, img)
	cases := map[string][]byte{"12 MP PNG": big.Bytes(), "rotated photo": exifJPEG(t, 4000, 3000)}
	for name, src := range cases {
		runtime.GC()
		var a, b runtime.MemStats
		runtime.ReadMemStats(&a)
		if _, err := makePortrait(src); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		runtime.ReadMemStats(&b)
		if mb := (b.TotalAlloc - a.TotalAlloc) >> 20; mb > 110 {
			t.Errorf("%s: %d MB allocated", name, mb)
		} else {
			t.Logf("%s: %d MB allocated", name, mb)
		}
	}
}

// jpegOrientation never reads outside a broken EXIF block
func TestOrientationBroken(t *testing.T) {
	good := exifJPEG(t, 40, 30)
	if o := jpegOrientation(good); o != 6 {
		t.Fatalf("orientation %d, want 6", o)
	}
	for cut := 0; cut < 120 && cut < len(good); cut++ {
		_ = jpegOrientation(good[:cut])
	}
	bad := append([]byte{}, good...)
	bad[2+4+6+4] = 0xFF // IFD offset far out of range
	if o := jpegOrientation(bad); o != 1 {
		t.Errorf("broken offset: %d, want 1", o)
	}
}

// progressive JPEGs (#69 review): the decoder keeps 4 bytes a pixel per colour channel until the last scan, so the
// size check counts it. A 1 MP one is read; a 12 MP one (a baseline JPEG with its frame marker made progressive, so
// the header says so) is refused before any decoding.
func TestProgressive(t *testing.T) {
	src, err := os.ReadFile("testdata/progressive.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if w := jpegWorkPerPixel(src, "jpeg"); w != 12 {
		t.Errorf("progressive RGB: %d bytes a pixel, want 12", w)
	}
	runtime.GC()
	var a, b runtime.MemStats
	runtime.ReadMemStats(&a)
	if _, err := makePortrait(src); err != nil {
		t.Fatalf("1 MP progressive JPEG refused: %v", err)
	}
	runtime.ReadMemStats(&b)
	if mb := (b.TotalAlloc - a.TotalAlloc) >> 20; mb > 110 {
		t.Errorf("1 MP progressive: %d MB allocated", mb)
	}
	big := exifJPEG(t, 4000, 3000)
	if w := jpegWorkPerPixel(big, "jpeg"); w != 0 {
		t.Errorf("baseline JPEG: %d extra bytes a pixel, want 0", w)
	}
	i := bytes.Index(big, []byte{0xFF, 0xC0})
	if i < 0 {
		t.Fatal("no SOF0 in the test JPEG")
	}
	big[i+1] = 0xC2
	if _, err := makePortrait(big); err != errPortraitBig {
		t.Errorf("12 MP progressive: %v, want errPortraitBig", err)
	}
	for cut := 0; cut < i; cut++ { // a cut-off header never reads past the end, and counts as the worst case
		if w := jpegWorkPerPixel(big[:cut], "jpeg"); w != 16 {
			t.Fatalf("cut at %d: %d, want 16", cut, w)
		}
	}
	// what Go's decoder steps over before the frame header (a stray byte, FF 00, RST0) can't hide a progressive one
	for _, junk := range [][]byte{{0x00}, {0x42}, {0xFF, 0x00}, {0xFF, 0xD0}, {0xFF, 0xFF}} {
		hid := append(append(append([]byte{}, big[:i]...), junk...), big[i:]...)
		if w := jpegWorkPerPixel(hid, "jpeg"); w != 12 {
			t.Errorf("% x before the frame header: %d bytes a pixel, want 12", junk, w)
		}
		if _, err := makePortrait(hid); err != errPortraitBig {
			t.Errorf("% x before the frame header: %v, want errPortraitBig", junk, err)
		}
	}
}
