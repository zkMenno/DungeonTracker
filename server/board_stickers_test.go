// The sticker upload (#344, server/board_stickers.go) rides on the map uploads' path so it gets their body limit, no
// JS-gate slot and Caddy's upload rules (REVIEW.md R14). If someone moves it off /api/board/map/, this fails.
package main

import "testing"

func TestStickerUploadIsAMapUpload(t *testing.T) {
	if !boardMapPath("POST", "/api/board/map/sticker") {
		t.Fatal("POST /api/board/map/sticker must get the map body limit (boardMapPath)")
	}
	if gateFor("POST", "/api/board/map/sticker") != nil {
		t.Fatal("POST /api/board/map/sticker must not wait for a JS gate slot (gateFor)")
	}
}
