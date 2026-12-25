// Which routes a board session reaches (server/board_maps.go tabletOK and spectatorOK). Why: a central screen got 403
// on live drawing and pings (#389, the 26 Nov review) although board_live.go takes board_guests sessions, because the
// gate's list never named /api/board/live. A spectator board (a stream) still only reads it.
// Run: cd server && go test -run BoardGate .
package main

import (
	"net/url"
	"testing"
)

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
		{"POST /api/board/chest", true, true}, // #944: a chest on the map, read only
		{"GET /api/chests", false, false},
		{"POST /api/chests/" + tbl + "/open", false, false},
		{"POST /api/chests/" + tbl + "/pick", false, false},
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

// The spectator allow-list (#770, three review rounds): only the board page's own queries and live options get through
func TestSpectatorAllowList(t *testing.T) {
	for _, c := range []struct {
		q    string
		want bool
	}{
		{"", true}, {"filter=" + url.QueryEscape(`board = 'abcdefghijklmno'`) + "&sort=order&skipTotal=1&perPage=500", true},
		{"filter=" + url.QueryEscape(`table = 'abcdefghijklmno' && audience = "table"`) + "&fields=id&perPage=1", true},
		{"fields=character,user", true},
		{"filter=" + url.QueryEscape(`doors ~ "d001"`), false}, {"filter=" + url.QueryEscape(`board.doors ~ "d001"`), false},
		{"filter=" + url.QueryEscape(`board = 'abcdefghijklmno' || @collection.boards.doors ~ "d"`), false},
		{"sort=doors", false}, {"sort=-DOORS", false}, {"fields=id,doors", false}, {"expand=board", false},
	} {
		q, _ := url.ParseQuery(c.q)
		if got := spectatorQueryOK(q); got != c.want {
			t.Errorf("spectatorQueryOK(%q) = %v, want %v", c.q, got, c.want)
		}
	}
	opt := func(j string) string { return "boards/abcdefghijklmno?options=" + url.QueryEscape(j) }
	for _, c := range []struct {
		t    string
		want bool
	}{
		{"boards/abcdefghijklmno", true}, {opt(`{"query":{"fields":"id,tokens"}}`), true}, {opt(`{"query":{},"headers":{}}`), true},
		{opt(`{"query":{"filter":"doors ~ \"d001\""}}`), false}, {opt(`{"query":{"filter":"do\u006frs ~ \"1\""}}`), false},
		{opt(`{"query":{"filter":"doors ~ \"d001\""}}`) + "#x", false}, {opt(`{"query":{"sort":"doors"}}`), false},
		{opt(`{"query":{"expand":"board"}}`), false}, {opt(`{"query":{"fields":"doors"}}`), false}, {opt(`{"other":1}`), false}, {opt(`not json`), false},
	} {
		if got := spectatorTopicOK(c.t); got != c.want {
			t.Errorf("spectatorTopicOK(%q) = %v, want %v", c.t, got, c.want)
		}
	}
}
