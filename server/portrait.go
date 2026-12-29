// Own portraits (#83, 12 Nov 2026): a player can upload a picture for a character instead of its D&D Beyond portrait,
// and switch back. Lives in Go, not in the JS hooks, because the picture has to be decoded and drawn again, and Go's
// image packages (plus disintegration/imaging, which PocketBase already uses for thumbnails) can do that without
// holding a JS engine or adding a library.
//
//	POST   /api/portrait/{id}   multipart, one file "file" (JPEG, PNG or WebP, at most 5 MB): the owner's new picture
//	DELETE /api/portrait/{id}   back to the D&D Beyond portrait (the uploaded picture is deleted)
//
// What happens to an upload, built to stay small in a 512 MB container (independent review, 12 Nov: the first version
// could take ~380 MB for one 200 KB file):
//   - At most 1+portraitQueue uploads are in the line (more: "busy" at once), one per account and one per address
//     (an IPv6 address counts as its /64).
//     Each reads its body first, with 20 s for it to arrive (at most ~10 MB each), then waits for the single working
//     slot: only one picture is decoded at a time, and a sender that stalls never holds that slot.
//   - At most portraitPerMin uploads a minute per address, an IPv6 /64 counted as one (PocketBase's own per-IP rule
//     counts each IPv6 address; #170).
//   - A JPEG with more scans than a real one has (progressive: portraitMaxScans; baseline: one per colour channel) is
//     refused before decoding: each scan is a full pass over the picture, so a file of many cheap scans would hold the
//     working slot for seconds to minutes (#170).
//   - The pixel size is read from the header first: an image that would take more than portraitMaxMem once decoded
//     (12 MP at 8 bits per channel, 6 MP at 16) is refused before decoding, so a tiny file that unpacks into a huge
//     picture can't run the server out of memory.
//   - Decoded once, then the middle square is cut out without copying (SubImage), scaled down to at most 512 × 512 px,
//     turned upright by the photo's orientation tag (read here from its EXIF, on the small picture), laid on a
//     parchment colour (transparent parts), and saved as a brand-new JPEG. Nothing of the original file survives: Go's
//     JPEG writer writes no metadata at all, so no location, camera, date or comments (tested).
//   - The browser shrinks big photos before sending them (web/sheet-boot.js), so normally the server gets well under 1 MB.
//
// Writing it: in a transaction that reads the character again and changes only the picture, so an upload can never
// put back an older copy of the rest of the record (a visibility change made meanwhile: review, 12 Nov). The other
// way round, keepPortrait makes every other save of a character keep the picture that's stored at that moment, so a
// records-API save that started before an upload can't put the old file name back (and leave the new file on disk
// with nothing pointing at it: the 3 Nov lesson, pb_migrations/1763200000_drop_user_avatar.js).
//
// Who sees it: the field is protected, so PocketBase only serves the file with a short-lived file token and checks the
// character's own view rule (whoever can see the sheet sees the picture). portraitCache tells browsers to keep it at
// most 10 minutes and shared caches not at all. PocketBase deletes the file (and any thumbnail) when the picture is
// replaced or removed and when the character goes, which includes deleting the account (characters.owner cascades).
// Tested on disk.
//
// The field (characters.portrait, pb_migrations/1763800000_own_portrait.js) can only be written here: guardPortrait
// refuses any create or update through the records API that touches it, so nobody can put an unprocessed file there.
// Superusers (the dashboard) may still clear it.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png" // decoders, registered for image.DecodeConfig and image.Decode
	"io"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/disintegration/imaging"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/router"
	_ "golang.org/x/image/webp"
)

const (
	portraitField    = "portrait"
	portraitSide     = 512      // stored size, px (Menno, 12 Nov)
	portraitMaxBytes = 5 << 20  // largest upload (Menno, 12 Nov)
	portraitMaxMem   = 48 << 20 // largest decoded picture in memory: 12 MP at 4 bytes a pixel, 6 MP at 8
	portraitMaxEdge  = 12000    // and no side longer than this
	portraitQuality  = 82
	portraitQueue    = 5  // uploads that may wait for the one being worked on
	portraitMaxScans = 64 // scans in one JPEG: a camera or browser writes 1 to ~12 (#170)
	portraitPerMin   = 20 // uploads a minute per address, an IPv6 address counted as its /64 (#170)
)

// parchment: what transparent parts of a picture are laid on (JPEG has no transparency)
var parchment = color.NRGBA{0xEE, 0xE4, 0xCF, 0xFF}

var (
	portraitSlot    = make(chan struct{}, 1)               // the upload being worked on
	portraitLine    = make(chan struct{}, 1+portraitQueue) // it and the ones waiting
	portraitInLine  sync.Map                               // "u:<user id>" and "ip:<address or IPv6 /64>" with an upload in the line
	errPortraitType = errors.New("type")
	errPortraitBig  = errors.New("big")
)

// bytesPerPixel of a decoded picture in this colour model (16-bit ones take twice as much)
func bytesPerPixel(m color.Model) int {
	switch m {
	case color.RGBA64Model, color.NRGBA64Model:
		return 8
	case color.Gray16Model:
		return 2
	case color.GrayModel, color.AlphaModel:
		return 1
	}
	return 4
}

// jpegWorkPerPixel: the bytes a pixel costs while Go decodes a JPEG, on top of the picture itself. A progressive JPEG
// (SOF2, SOF6, SOF10, SOF14) keeps every block's coefficients until the last scan: 64 int32s per 8×8 block, so 4 bytes
// a pixel for each colour channel (image/jpeg/scan.go). Counted at full size for every channel, so a 4-channel
// (CMYK) progressive picture costs 4×4 more (#69 review, 12 Nov: a 188 KB progressive CMYK JPEG at the 12 MP cap
// peaked at 331 MB, beside 45 MB for a baseline one). Baseline JPEGs, PNG and WebP: 0. Reads only the segment
// headers before the image data, stepping over what Go's decoder steps over (stray bytes, FF 00, fill bytes, RSTn:
// image/jpeg/reader.go), and checks every length. Fails closed: a JPEG whose frame header it can't find or read
// counts as the worst case, 16 (a progressive CMYK picture), so a header trick can't hide a progressive one.
func jpegWorkPerPixel(b []byte, format string) int {
	const worst = 16
	if format != "jpeg" {
		return 0
	}
	if len(b) < 4 || b[0] != 0xFF || b[1] != 0xD8 {
		return worst
	}
	for i := 2; i+1 < len(b); {
		if b[i] != 0xFF { // a stray byte between segments: Go skips it
			i++
			continue
		}
		m := b[i+1]
		if m == 0xFF { // fill byte
			i++
			continue
		}
		if m == 0x00 || (m >= 0xD0 && m <= 0xD7) { // FF 00 and RST0–7 carry no length: Go skips them
			i += 2
			continue
		}
		if m == 0xD9 || m == 0xDA || i+4 > len(b) { // end of image or image data before any frame header, or cut off
			return worst
		}
		n := int(b[i+2])<<8 | int(b[i+3])
		if n < 2 || i+2+n > len(b) {
			return worst
		}
		if m >= 0xC0 && m <= 0xCF && m != 0xC4 && m != 0xC8 && m != 0xCC { // a frame header (SOFn)
			if n < 8 {
				return worst
			}
			if m&0x03 != 0x02 { // not progressive (SOF2, 6, 10, 14)
				return 0
			}
			return 4 * int(b[i+9]) // 4 bytes a pixel for each colour channel
		}
		i += 2 + n
	}
	return worst
}

// jpegOrientation reads the EXIF orientation (1–8) of a JPEG, or 1 when there's none. Only looks at the segments
// before the image data and checks every offset, so a broken or hostile EXIF block just gives 1.
func jpegOrientation(b []byte) int {
	if len(b) < 4 || b[0] != 0xFF || b[1] != 0xD8 {
		return 1
	}
	for i := 2; i+4 <= len(b) && b[i] == 0xFF; {
		m, n := b[i+1], int(binary.BigEndian.Uint16(b[i+2:]))
		if m == 0xDA || n < 2 || i+2+n > len(b) {
			return 1
		}
		seg := b[i+4 : i+2+n]
		if m == 0xE1 && len(seg) > 14 && string(seg[:6]) == "Exif\x00\x00" {
			t := seg[6:]
			var bo binary.ByteOrder
			switch string(t[:2]) {
			case "II":
				bo = binary.LittleEndian
			case "MM":
				bo = binary.BigEndian
			default:
				return 1
			}
			off := int(bo.Uint32(t[4:]))
			if off < 8 || off+2 > len(t) {
				return 1
			}
			cnt := int(bo.Uint16(t[off:]))
			for k := 0; k < cnt; k++ {
				e := off + 2 + 12*k
				if e+12 > len(t) {
					return 1
				}
				if bo.Uint16(t[e:]) == 0x0112 {
					if o := int(bo.Uint16(t[e+8:])); o >= 1 && o <= 8 {
						return o
					}
					return 1
				}
			}
			return 1
		}
		i += 2 + n
	}
	return 1
}

// upright turns a picture by its EXIF orientation (the same mapping as imaging's own AutoOrientation)
func upright(img image.Image, o int) image.Image {
	switch o {
	case 2:
		return imaging.FlipH(img)
	case 3:
		return imaging.Rotate180(img)
	case 4:
		return imaging.FlipV(img)
	case 5:
		return imaging.Transpose(img)
	case 6:
		return imaging.Rotate270(img)
	case 7:
		return imaging.Transverse(img)
	case 8:
		return imaging.Rotate90(img)
	}
	return img
}

// decodeUpload checks an uploaded picture and decodes it: JPEG, PNG or WebP by its content (errPortraitType
// otherwise), and refused before decoding (errPortraitBig) when it would be too big in memory or is a JPEG with too
// many scans. Shared by own portraits and feedback screenshots (server/feedback_shots.go).
func decodeUpload(src []byte) (image.Image, string, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil || (format != "jpeg" && format != "png" && format != "webp") {
		return nil, "", errPortraitType
	}
	if cfg.Width < 1 || cfg.Height < 1 || cfg.Width > portraitMaxEdge || cfg.Height > portraitMaxEdge ||
		int64(cfg.Width)*int64(cfg.Height)*int64(bytesPerPixel(cfg.ColorModel)+jpegWorkPerPixel(src, format)) > portraitMaxMem ||
		(format == "jpeg" && tooManyScans(src)) {
		return nil, "", errPortraitBig
	}
	img, _, err := image.Decode(bytes.NewReader(src))
	if err != nil {
		return nil, "", errPortraitType
	}
	return img, format, nil
}

// makePortrait turns an upload into the stored JPEG. The format is read from the content, not the file name.
func makePortrait(src []byte) ([]byte, error) {
	img, format, err := decodeUpload(src)
	if err != nil {
		return nil, err
	}
	// the middle square, without a copy (a centred square is the same whichever way the photo is turned)
	b := img.Bounds()
	side := min(b.Dx(), b.Dy())
	at := image.Pt(b.Min.X+(b.Dx()-side)/2, b.Min.Y+(b.Dy()-side)/2)
	var sq image.Image = img
	if s, ok := img.(interface {
		SubImage(image.Rectangle) image.Image
	}); ok {
		sq = s.SubImage(image.Rectangle{Min: at, Max: at.Add(image.Pt(side, side))})
	} else {
		sq = imaging.Crop(img, image.Rectangle{Min: at, Max: at.Add(image.Pt(side, side))})
	}
	out := min(side, portraitSide)
	small := imaging.Resize(sq, out, out, imaging.Lanczos) // a new out × out picture; the big one can go
	img, sq = nil, nil
	if format == "jpeg" {
		small = imaging.Clone(upright(small, jpegOrientation(src)))
	}
	flat := image.NewNRGBA(small.Bounds())
	draw.Draw(flat, flat.Bounds(), &image.Uniform{parchment}, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), small, small.Bounds().Min, draw.Over)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, flat, &jpeg.Options{Quality: portraitQuality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ownCharacter checks that the signed-in player owns the character in the path. Someone else's character and one that
// doesn't exist get the same 404, so the route can't be used to find out which ids exist. The record is read again
// when it's written (setPortrait), so this copy is only for the check.
func ownCharacter(e *core.RequestEvent) (string, error) {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return "", e.UnauthorizedError("", nil)
	}
	id := e.Request.PathValue("id")
	rec, err := e.App.FindRecordById("characters", id)
	if err != nil || rec.GetString("owner") != e.Auth.Id {
		return "", e.NotFoundError("", nil)
	}
	return id, nil
}

// setPortrait writes the picture (a file, or "" to remove it) on a fresh read of the character, inside a transaction,
// so nothing else in the record changes. PocketBase deletes the file it replaces once this is saved.
func setPortrait(e *core.RequestEvent, id string, v any) (string, error) {
	name := ""
	err := e.App.RunInTransaction(func(tx core.App) error {
		rec, err := tx.FindRecordById("characters", id)
		if err != nil || rec.GetString("owner") != e.Auth.Id {
			return errNotYours
		}
		if v == "" && rec.GetString(portraitField) == "" {
			return nil // nothing to remove: no save, so no realtime event or enrich run for the sheet's viewers (#69 review)
		}
		rec.Set(portraitField, v)
		if err := tx.Save(rec); err != nil {
			return err
		}
		name = rec.GetString(portraitField)
		return nil
	})
	return name, err
}

var errNotYours = errors.New("not yours")

// readUpload reads the "file" part of the multipart body, at most portraitMaxBytes (+1 to tell when it's more).
// Streamed: nothing else in the body is kept.
func readUpload(r *http.Request) ([]byte, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, err
	}
	for {
		p, err := mr.NextPart()
		if err != nil {
			return nil, err
		}
		if p.FormName() == "file" {
			b, err := io.ReadAll(io.LimitReader(p, portraitMaxBytes+1))
			p.Close()
			return b, err
		}
		p.Close()
	}
}

// uploadPortrait: POST /api/portrait/{id}
func uploadPortrait(e *core.RequestEvent) error {
	id, err := ownCharacter(e)
	if err != nil {
		return err
	}
	// at most portraitPerMin a minute per address (an IPv6 /64 as one), then one at a time per account and address,
	// so one sender can't fill the line
	if !rateOK(lineKeys(e.Auth.Id, e.RealIP())[1], time.Now()) {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	leave, ok := joinLine(e.Auth.Id, e.RealIP())
	if !ok {
		return e.Error(http.StatusTooManyRequests, serverTexts["portraitBusy"], nil)
	}
	defer leave()
	done, err := bodyFirst(e, 20*time.Second) // the whole body before a place in the line (#227)
	defer done()
	if err != nil {
		return err
	}
	// a place in the line, or "busy" at once
	select {
	case portraitLine <- struct{}{}:
		defer func() { <-portraitLine }()
	default:
		return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	// the body arrived in full before the place (bodyFirst, #227), so this reads it from memory; a sender that stalls
	// holds no place and never the slot (re-review, 12 Nov: four stalled uploads from one address blocked everyone's)
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(20 * time.Second))
	src, err := readUpload(e.Request)
	_ = rc.SetReadDeadline(time.Time{})
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig) || len(src) > portraitMaxBytes:
		err = errUploadTooBig
	case err != nil || len(src) == 0:
		err = errNoUpload
	}
	var out []byte
	if err == nil {
		ctx, cancel := context.WithTimeout(e.Request.Context(), 20*time.Second)
		defer cancel()
		select {
		case portraitSlot <- struct{}{}:
		case <-ctx.Done():
			return e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
		}
		out, err = func() ([]byte, error) {
			defer func() { <-portraitSlot }() // freed even if a decoder panics (PocketBase recovers the panic)
			return makePortrait(src)
		}()
		src = nil
	}
	switch {
	case errors.Is(err, errUploadTooBig):
		return e.Error(http.StatusRequestEntityTooLarge, serverTexts["portraitTooBig"], nil)
	case errors.Is(err, errNoUpload):
		return e.BadRequestError(serverTexts["portraitNoFile"], nil)
	case errors.Is(err, errPortraitType):
		return e.BadRequestError(serverTexts["portraitType"], nil)
	case errors.Is(err, errPortraitBig):
		return e.BadRequestError(serverTexts["portraitPixels"], nil)
	case err != nil:
		return e.InternalServerError("", err)
	}
	file, err := filesystem.NewFileFromBytes(out, "portrait.jpg")
	if err != nil {
		return e.InternalServerError("", err)
	}
	name, err := setPortrait(e, id, file)
	if errors.Is(err, errNotYours) {
		return e.NotFoundError("", nil) // removed or handed over while the picture was being made
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"portrait": name})
}

// jpegScans counts the scans (SOS markers) in a JPEG, over the whole file, and says how many it may have. Go's decoder
// has no limit on them, and each scan is a full pass over the picture however few bytes it takes: a 72 KB progressive
// file of 3,000 empty scans at 9 MP kept the decoder busy 7.8 s, and 5 MB of them would hold the one working slot for
// about ten minutes (#131 re-audit, #170). A baseline scan is dearer still (every block is turned back into pixels),
// so the review of the fix found 26 scans of a 48 MP greyscale baseline file in 4.76 MB taking 6 s. Allowed: a
// progressive file (SOF2, 6, 10, 14) up to portraitMaxScans (cameras and libjpeg/mozjpeg write 6 to 10); any other
// one scan per colour channel (real files have one interleaved scan, or one per channel), except a 4-channel (CMYK)
// one: a single scan, as Adobe and libjpeg write them. No frame header before the
// first scan: 1 (Go's decoder refuses such a file anyway).
// Steps over segments by their length, and over the image data after each SOS the way Go's decoder does (FF 00 is a
// data byte, RST0–7 and fill bytes carry nothing). A cut-off or broken file just stops the count: the decoder refuses
// those itself.
func jpegScans(b []byte) (scans, allowed int) {
	allowed = 1
	for i := 2; i+3 < len(b); {
		if b[i] != 0xFF {
			i++
			continue
		}
		m := b[i+1]
		if m == 0xFF { // a fill byte: the next one may start the marker
			i++
			continue
		}
		if m == 0x00 || m == 0x01 || (m >= 0xD0 && m <= 0xD7) { // FF 00, TEM and RST0–7 carry no length
			i += 2
			continue
		}
		if m == 0xD9 { // end of image
			break
		}
		n := int(b[i+2])<<8 | int(b[i+3])
		if n < 2 {
			break
		}
		if scans == 0 && m >= 0xC0 && m <= 0xCF && m != 0xC4 && m != 0xC8 && m != 0xCC && i+9 < len(b) { // a frame header
			if m&0x03 == 0x02 {
				allowed = portraitMaxScans
			} else if c := int(b[i+9]); c == 4 {
				allowed = 1 // 4 channels (CMYK): real files write one interleaved scan, and four full ones are the dearest case (review, #170)
			} else {
				allowed = max(1, c)
			}
		}
		i += 2 + n
		if m == 0xDA { // the image data follows: walk it to the next real marker
			scans++
			for i+1 < len(b) && !(b[i] == 0xFF && b[i+1] != 0x00 && !(b[i+1] >= 0xD0 && b[i+1] <= 0xD7) && b[i+1] != 0xFF) {
				i++
			}
		}
	}
	return scans, allowed
}

// tooManyScans: more scans than jpegScans allows
func tooManyScans(b []byte) bool {
	n, allowed := jpegScans(b)
	return n > allowed
}

// limiter: the Go routes' one rate limiter (#532; before, portraitRate, shotRate and clientErrRate were three copies).
// The request times per key in the last window, in memory. ok counts one request for every key when each is under
// its limit, and nothing when one is over. Idle keys are forgotten once a window, or every 5 s once there are many
// (review, #170).
type limiter struct {
	sync.Mutex
	window time.Duration
	at     map[string][]time.Time
	swept  time.Time
}

func newLimiter(window time.Duration) *limiter {
	return &limiter{window: window, at: map[string][]time.Time{}}
}

func (l *limiter) ok(now time.Time, keys []string, limits []int) bool {
	l.Lock()
	defer l.Unlock()
	if since := now.Sub(l.swept); since > l.window || (len(l.at) > 10000 && since > 5*time.Second) {
		l.swept = now
		for k, ts := range l.at {
			if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= l.window {
				delete(l.at, k)
			}
		}
	}
	kept := make([][]time.Time, len(keys))
	for i, k := range keys {
		for _, t := range l.at[k] {
			if now.Sub(t) < l.window {
				kept[i] = append(kept[i], t)
			}
		}
		if len(kept[i]) >= limits[i] {
			return false
		}
	}
	for i, k := range keys {
		l.at[k] = append(kept[i], now)
	}
	return true
}

// portraitRate: the uploads each address started in the last minute (an IPv6 address as its /64, from lineKeys).
// PocketBase's own per-IP rule ("POST /api/portrait/", 20 a minute) counts every IPv6 address on its own, so a /64
// (2^64 addresses) could walk past it (#170).
var portraitRate = newLimiter(time.Minute)

// rateOK counts one upload for the address key and says whether it's within portraitPerMin a minute (always yes on a
// local test server that turned the limits off, limitsOff).
func rateOK(key string, now time.Time) bool {
	if limitsOff.Load() { // a local test server with DT_TEST_NO_LIMITS (server/limits_switch.go, #365)
		return true
	}
	return portraitRate.ok(now, []string{key}, []int{portraitPerMin})
}

// lineKeys: what one upload holds while it's in the line, its account and its address. An IPv6 address counts as its
// whole /64: a home or a server gets one, so six addresses from it could otherwise hold every place (#111). IPv4,
// also written as IPv6 (::ffff:a.b.c.d), stays per address.
func lineKeys(user, ip string) []string {
	addr := ip
	if a, err := netip.ParseAddr(ip); err == nil {
		a = a.Unmap().WithZone("")
		if a.Is6() {
			p, _ := a.Prefix(64)
			addr = p.String()
		} else {
			addr = a.String()
		}
	}
	return []string{"u:" + user, "ip:" + addr}
}

// joinLine takes the account's and the address's place in the line: false (nothing taken) if either already has an
// upload there. leave gives them back.
func joinLine(user, ip string) (leave func(), ok bool) {
	keys := lineKeys(user, ip)
	for i, k := range keys {
		if _, taken := portraitInLine.LoadOrStore(k, true); taken {
			for _, prev := range keys[:i] {
				portraitInLine.Delete(prev)
			}
			return nil, false
		}
	}
	return func() {
		for _, k := range keys {
			portraitInLine.Delete(k)
		}
	}, true
}

// uploadBudget: upload bodies held in memory while they arrive, before their place in portraitLine, all together
// (#227). joinLine lets an account and an address have one upload at a time and dtBodyLimit caps each at 10 MB, so
// filling it takes seven senders on separate addresses at full size; past it an upload is "busy" at once. Kept apart
// from the JS gate's bodyBudget, so slow uploads never make sheet saves busy. A variable only for the tests.
var uploadBudget int64 = 64 << 20

// uploadBytes: the upload body bytes counted against uploadBudget right now.
var uploadBytes atomic.Int64

// uploadCounter counts one upload's bytes against uploadBudget as they arrive (n: its share, given back when done).
type uploadCounter struct{ n int64 }

func (w *uploadCounter) Write(p []byte) (int, error) {
	w.n += int64(len(p))
	if uploadBytes.Add(int64(len(p))) > uploadBudget {
		return 0, errBodyBudget
	}
	return len(p), nil
}

// failedBody hands a read error on to the route's own reader, so it answers as it always has (too big, too slow).
type failedBody struct{ err error }

func (f failedBody) Read([]byte) (int, error) { return 0, f.err }

// bodyFirst reads an upload's whole body into memory within by, before the route asks for a place in portraitLine
// (#227, the JS gate's #216 fix): a sender that trickles its body holds only its joinLine turn and its bytes, never one
// of the line's places, so six slow senders can no longer stop everyone's portraits, screenshots and board pictures.
// The route then reads the body as before, from memory. A body over the route's limit, too slow or broken is handed
// on as a body that fails the same way at once; past uploadBudget the answer is "busy". done gives the bytes back.
func bodyFirst(e *core.RequestEvent, by time.Duration) (done func(), err error) {
	r := e.Request
	if r.Body == nil || r.Body == http.NoBody {
		return func() {}, nil
	}
	if _, ok := r.Body.(router.Rereader); !ok {
		r.Body = &router.RereadableReadCloser{ReadCloser: r.Body}
	}
	rc := http.NewResponseController(e.Response)
	_ = rc.SetReadDeadline(time.Now().Add(by)) // best effort: a writer that can't set deadlines (tests) runs without
	w, h := &uploadCounter{}, sha256.New()
	_, err = io.Copy(io.MultiWriter(w, h), r.Body)
	done = func() { uploadBytes.Add(-w.n) }
	switch {
	case err == nil:
		_ = rc.SetReadDeadline(time.Time{})
		r.Body.(router.Rereader).Reread()
		return done, twinBody(e, h.Sum(nil)) // the same request again, right after the first (server/twins.go)
	case errors.Is(err, errBodyBudget):
		return done, e.Error(http.StatusServiceUnavailable, serverTexts["portraitBusy"], nil)
	}
	r.Body = io.NopCloser(failedBody{err}) // a failed read keeps its deadline (js_gate.go readBody)
	return done, nil
}

var (
	errUploadTooBig = errors.New("too big")
	errNoUpload     = errors.New("no file")
)

// dropPortrait: DELETE /api/portrait/{id}. Already none: fine (200), so a second tap or a retry does no harm.
func dropPortrait(e *core.RequestEvent) error {
	id, err := ownCharacter(e)
	if err != nil {
		return err
	}
	if _, err := setPortrait(e, id, ""); errors.Is(err, errNotYours) {
		return e.NotFoundError("", nil)
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"portrait": ""})
}

// guardPortrait refuses a create or update through the records API that sets, replaces or removes the picture
// (a file upload, "portrait+", "portrait-", or a changed name), so only the routes above write it. Sending the same
// name back unchanged (a client that posts the whole record) is fine. Superusers may clear it.
func guardPortrait(e *core.RecordRequestEvent) error {
	touched := len(e.Record.GetUnsavedFiles(portraitField)) > 0
	before := ""
	if o := e.Record.Original(); o != nil && !e.Record.IsNew() {
		before = o.GetString(portraitField)
	}
	if e.Record.GetString(portraitField) != before {
		touched = true
	}
	if touched && !(e.HasSuperuserAuth() && e.Record.GetString(portraitField) == "" && !e.Record.IsNew()) {
		return e.BadRequestError(serverTexts["portraitOnlyHere"], nil)
	}
	return e.Next()
}

// keepPortrait: a save of a character that doesn't mean to change the picture keeps the one stored right now, read
// just before the write (a save that loaded the record before an upload finished would otherwise put the old name
// back). The read, PocketBase's own checks and the write run in one transaction, as playRevSave does (ddb_utils.js):
// the records API saves without one, and an upload committing in between used to put the old name back (the record
// pointing at a deleted file, the new one orphaned) or get the save refused ("invalid file"; #111, from the #69
// review). Writes go one at a time (PocketBase's single writer connection), so setPortrait's transaction waits.
// setPortrait's own saves change the picture, so they pass straight through.
func keepPortrait(e *core.RecordEvent) error {
	o := e.Record.Original()
	if o == nil || e.Record.IsNew() || e.Record.GetString(portraitField) != o.GetString(portraitField) {
		return e.Next()
	}
	return e.App.RunInTransaction(func(tx core.App) error {
		var now string
		if err := tx.DB().NewQuery("SELECT portrait FROM characters WHERE id = {:id}").
			Bind(map[string]any{"id": e.Record.Id}).Row(&now); err == nil && now != o.GetString(portraitField) {
			e.Record.Set(portraitField, now) // (the old name's file went with the upload: nothing left to delete)
		}
		// the checks and the write below (e.Next) run inside this transaction; afterwards the event gets its own app
		// back, because PocketBase hands it on to what runs after the save (realtime's broadcast to the sheet's viewers,
		// after-success hooks), which would otherwise get this finished transaction (independent review, #111)
		orig := e.App
		e.App = tx
		defer func() { e.App = orig }()
		return e.Next()
	})
}

// portraitCache: the picture's file response may stay in the viewer's own browser 10 minutes at most, and in no
// shared cache (PocketBase's default is a public 30 days, which would outlive a switch back or a deletion).
func portraitCache(e *core.FileDownloadRequestEvent) error {
	if e.FileField != nil && e.FileField.Name == portraitField {
		e.Response.Header().Set("Cache-Control", "private, max-age=600")
	}
	return e.Next()
}

// registerPortrait adds the guard, keepPortrait and the cache header (main, before the server starts);
// portraitRoutes adds the routes (main's OnServe).
func registerPortrait(app core.App) {
	app.OnRecordCreateRequest("characters").BindFunc(guardPortrait)
	app.OnRecordUpdateRequest("characters").BindFunc(guardPortrait)
	app.OnRecordUpdate("characters").BindFunc(keepPortrait)
	app.OnFileDownloadRequest("characters").BindFunc(portraitCache)
}

func portraitRoutes(r *router.Router[*core.RequestEvent]) {
	// main's body limit gives the upload portraitBody instead of 2 MB (portraitPath)
	r.POST("/api/portrait/{id}", uploadPortrait).Bind(apis.RequireAuth("users"))
	r.DELETE("/api/portrait/{id}", dropPortrait).Bind(apis.RequireAuth("users"))
}

// portraitPath: requests that get the larger body limit portraitBody (main's dtBodyLimit): an upload, the picture
// plus room for the multipart wrapping
func portraitPath(method, p string) bool {
	return method == http.MethodPost && strings.HasPrefix(p, "/api/portrait/")
}

const portraitBody int64 = portraitMaxBytes + 64<<10
