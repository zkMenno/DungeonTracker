// Which routes a board session reaches (server/board_maps.go tabletOK and spectatorOK). Why: a central screen got 403
// on live drawing and pings (#389, the 26 Nov review) although board_live.go takes board_guests sessions, because the
// gate's list never named /api/board/live. A spectator board (a stream) still only reads it.
// Run: cd server && go test -run BoardGate .
package main

import "testing"

func TestBoardGateLiveDrawing(t *testing.T) {
	const tbl = "abcdefghij12345"
	cases := []struct {
		req           string
		tablet, specs bool
	}{
		{"POST /api/board/live", true, false},
		{"GET /api/board/live/" + tbl, true, true},
		{"POST /api/board/move", true, false},
		{"POST /api/board/open", true, true},
		{"POST /api/board/hp", false, false},
		{"POST /api/board/fog", false, false},
		{"GET /api/board/live/" + tbl + "/x", false, false},
		{"POST /api/board/livex", false, false},
		{"POST /api/board/door", true, false},   // #481: the table's screen opens and closes doors, a stream never
		{"POST /api/board/walls", false, false}, // the DM's walls and lights
		{"POST /api/board/tlight", false, false},
		{"POST /api/board/doorx", false, false},
		{"GET /api/board/card/" + tbl + "/" + tbl, true, true}, // #697: a shown NPC card's picture
		{"GET /api/collections/board_cards/records", true, true},
		{"POST /api/board/cards", false, false}, // the DM-like's own
	}
	for _, c := range cases {
		if got := tabletOK.MatchString(c.req); got != c.tablet {
			t.Errorf("central screen, %s: allowed %v, want %v", c.req, got, c.tablet)
		}
		if got := spectatorOK.MatchString(c.req); got != c.specs {
			t.Errorf("spectator, %s: allowed %v, want %v", c.req, got, c.specs)
		}
	}
}
