// Tests for #170 (from the #131 security re-audit, 13 Nov 2026): a picture can't hold the one portrait working slot
// for minutes, and an IPv6 /64 can't walk past the per-address upload rate.
// Run: cd server && go test . (bash tools/test.sh server runs it too).
//   - a crafted progressive JPEG made of thousands of empty scans (each a full pass over a 9 MP picture, ~24 bytes of
//     file each) passes every size check; before the fix 3,000 of them (72 KB) kept the decoder busy ~8 s, so a
//     5 MB one would take ~10 minutes. Now it's refused before decoding, in well under a second.
//   - real files still go through: a baseline photo (1 scan), the progressive test photo, and stuffed FF 00 bytes in
//     the image data aren't counted as markers.
//   - rateOK: 20 uploads a minute per address, a whole IPv6 /64 as one address; a minute later there's room again.
package main

import (
	"bytes"
	"os"
	"testing"
	"time"
)

// scanBomb builds a 3000 × 3000 greyscale progressive JPEG of `scans` AC scans whose data is one long EOB run, so
// each costs a pass over every block and almost no bytes (the re-audit's generator, #170's first comment).
func scanBomb(scans int) []byte {
	W, H := 3000, 3000
	var b bytes.Buffer
	b.Write([]byte{0xFF, 0xD8})
	b.Write([]byte{0xFF, 0xDB, 0x00, 67, 0x00})
	for i := 0; i < 64; i++ {
		b.WriteByte(1)
	}
	b.Write([]byte{0xFF, 0xC2, 0x00, 11, 8, byte(H >> 8), byte(H), byte(W >> 8), byte(W), 1, 1, 0x11, 0})
	b.Write([]byte{0xFF, 0xC4, 0x00, 3 + 16 + 1, 0x00, 1}) // DC table 0: one code, symbol 0
	b.Write(make([]byte, 15))
	b.WriteByte(0)
	b.Write([]byte{0xFF, 0xC4, 0x00, 3 + 16 + 1, 0x10, 1}) // AC table 0: one code, symbol 0xE0 (an EOB run)
	b.Write(make([]byte, 15))
	b.WriteByte(0xE0)
	var bits []byte
	v := 0x3FFE
	for k := 0; k < 5; k++ {
		bits = append(bits, 0)
		for j := 13; j >= 0; j-- {
			bits = append(bits, byte((v>>uint(j))&1))
		}
	}
	for len(bits)%8 != 0 {
		bits = append(bits, 1)
	}
	var data []byte
	for i := 0; i < len(bits); i += 8 {
		var c byte
		for j := 0; j < 8; j++ {
			c = c<<1 | bits[i+j]
		}
		data = append(data, c)
		if c == 0xFF {
			data = append(data, 0)
		}
	}
	for s := 0; s < scans; s++ {
		b.Write([]byte{0xFF, 0xDA, 0x00, 8, 1, 1, 0x00, 1, 63, 0x00})
		b.Write(data)
	}
	b.Write([]byte{0xFF, 0xD9})
	return b.Bytes()
}

func TestManyScansRefusedFast(t *testing.T) {
	src := scanBomb(3000)
	if n := jpegScans(src); n != 3000 {
		t.Errorf("counted %d scans, want 3000", n)
	}
	start := time.Now()
	_, err := makePortrait(src)
	took := time.Since(start)
	if err != errPortraitBig {
		t.Errorf("3,000-scan JPEG: %v, want errPortraitBig", err)
	}
	if took > time.Second {
		t.Errorf("3,000-scan JPEG took %v to refuse, want under 1 s", took)
	}
	t.Logf("3,000-scan JPEG (%d KB) refused in %v", len(src)>>10, took)
	// at the limit it's still read (the cap is on the count, not on progressive pictures)
	if n := jpegScans(scanBomb(portraitMaxScans)); n != portraitMaxScans {
		t.Errorf("counted %d scans, want %d", n, portraitMaxScans)
	}
	if _, err := makePortrait(scanBomb(portraitMaxScans)); err != nil {
		t.Errorf("%d-scan JPEG refused: %v", portraitMaxScans, err)
	}
}

func TestRealJPEGScans(t *testing.T) {
	if n := jpegScans(exifJPEG(t, 800, 600)); n != 1 {
		t.Errorf("baseline photo: %d scans, want 1", n)
	}
	prog, err := os.ReadFile("testdata/progressive.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if n := jpegScans(prog); n < 2 || n > 16 {
		t.Errorf("progressive photo: %d scans, want 2 to 16", n)
	}
	if _, err := makePortrait(prog); err != nil {
		t.Errorf("progressive photo refused: %v", err)
	}
	// stuffed bytes in the image data (FF 00) and restart markers aren't scans
	b := scanBomb(2)
	i := bytes.LastIndex(b, []byte{0xFF, 0xD9})
	odd := append(append(append([]byte{}, b[:i]...), 0xFF, 0x00, 0x12, 0xFF, 0xD0, 0x34), b[i:]...)
	if n := jpegScans(odd); n != 2 {
		t.Errorf("FF 00 and RST0 in the data: %d scans, want 2", n)
	}
	for cut := 0; cut < len(b); cut += 7 { // a cut-off file never reads past the end
		_ = jpegScans(b[:cut])
	}
}

func TestUploadRatePerSlash64(t *testing.T) {
	now := time.Now()
	a := lineKeys("u1", "2001:db8:1:2::1")[1]
	b := lineKeys("u2", "2001:db8:1:2:ffff::9")[1] // same /64, another account
	if a != b {
		t.Fatalf("same /64 gave two keys: %q %q", a, b)
	}
	for i := 0; i < portraitPerMin; i++ {
		if !rateOK(a, now) {
			t.Fatalf("upload %d refused, want %d a minute", i+1, portraitPerMin)
		}
	}
	if rateOK(b, now) {
		t.Errorf("upload %d from the same /64 let through", portraitPerMin+1)
	}
	if !rateOK(lineKeys("u3", "2001:db8:1:3::1")[1], now) {
		t.Errorf("another /64 refused")
	}
	if !rateOK(lineKeys("u4", "192.0.2.7")[1], now) {
		t.Errorf("an IPv4 address refused")
	}
	if !rateOK(a, now.Add(61*time.Second)) {
		t.Errorf("still refused a minute later")
	}
}
