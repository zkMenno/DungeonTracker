// Memory and size checks for map-mode map uploads (server/board_maps.go). Why: the independent review of 18 Nov found
// one 4898 × 4898 PNG under 1 MB took ~313 MB of heap in a 512 MB container. This pins that a map at the largest
// accepted size stays under mapPeakMax while it's made, that a bigger one is refused before decoding, and the sizes.
package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"runtime"
	"runtime/debug"
	"sync/atomic"
	"testing"
	"time"
)

const mapPeakMax = 95 << 20 // heap growth allowed while one map at the limit is made: ~75 MB measured (#981), one more 32 MB copy fails

func pngOf(w, h int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y += 97 {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.NRGBA{0x40, 0x60, 0x30, 0xFF})
		}
	}
	var b bytes.Buffer
	_ = (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&b, img)
	return b.Bytes()
}

// peak heap growth (bytes) while f runs, sampled every millisecond. HeapAlloc counts garbage not yet collected, and at
// the default GOGC=100 the heap may grow to twice the live size before a collection: the reading swung from 85 to 130 MB
// with when a GC cycle ended (a starved GC under tools/test.sh --parallel, or GOMAXPROCS=1; #981). A 10% target while
// measuring keeps the reading near the live memory makeMap needs, the same under any load.
func peakDuring(f func()) uint64 {
	defer debug.SetGCPercent(debug.SetGCPercent(10))
	runtime.GC()
	var base runtime.MemStats
	runtime.ReadMemStats(&base)
	var peak atomic.Uint64
	done := make(chan struct{})
	go func() {
		var m runtime.MemStats
		for {
			select {
			case <-done:
				return
			default:
			}
			runtime.ReadMemStats(&m)
			if m.HeapAlloc > base.HeapAlloc && m.HeapAlloc-base.HeapAlloc > peak.Load() {
				peak.Store(m.HeapAlloc - base.HeapAlloc)
			}
			time.Sleep(time.Millisecond)
		}
	}()
	f()
	close(done)
	return peak.Load()
}

func TestMapMemoryAtTheLimit(t *testing.T) {
	for _, sz := range [][2]int{{2820, 2820}, {4800, 1650}} { // ~8 MP square (fits 4096), and wide (scaled down)
		src := pngOf(sz[0], sz[1])
		var w, h int
		var err error
		peak := peakDuring(func() { _, _, w, h, err = makeMap(src) })
		if err != nil {
			t.Fatalf("%v: %v", sz, err)
		}
		t.Logf("%d×%d → %d×%d, peak heap growth %d MB", sz[0], sz[1], w, h, peak>>20)
		if peak > mapPeakMax {
			t.Errorf("%d×%d: peak heap growth %d MB, over %d MB", sz[0], sz[1], peak>>20, mapPeakMax>>20)
		}
		if w > mapBig || h > mapBig {
			t.Errorf("%d×%d stored as %d×%d, over %d px", sz[0], sz[1], w, h, mapBig)
		}
	}
}

func TestMapTooManyPixelsRefusedBeforeDecoding(t *testing.T) {
	src := pngOf(4898, 4898) // the review's picture: ~24 MP
	var err error
	peak := peakDuring(func() { _, _, _, _, err = makeMap(src) })
	if err != errPortraitBig {
		t.Fatalf("want errPortraitBig, got %v", err)
	}
	if peak > 16<<20 {
		t.Errorf("refusing took %d MB: it decoded first", peak>>20)
	}
}
